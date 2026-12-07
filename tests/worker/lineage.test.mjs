import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  ensureLineageSchema,
  recordCourseSyncLineage,
  recordSheetPublishedLineage,
  handleAdminLineage,
  computeCourseContentHash,
} from '../../community/lineage.mjs';

function makeD1FromSqlite() {
  const sqlite = new DatabaseSync(':memory:');
  const schemaPath = path.resolve(new URL('../../community/schema.sql', import.meta.url).pathname);
  sqlite.exec(fs.readFileSync(schemaPath, 'utf8'));

  const makeStmt = (sql, boundArgs = []) => ({
    bind(...args) {
      return makeStmt(sql, args);
    },
    async run() {
      const info = sqlite.prepare(sql).run(...boundArgs);
      return { success: true, meta: { changes: info.changes } };
    },
    async first() {
      const row = sqlite.prepare(sql).get(...boundArgs);
      return row === undefined ? null : row;
    },
    async all() {
      const results = sqlite.prepare(sql).all(...boundArgs);
      return { success: true, results };
    },
  });

  return {
    sqlite,
    prepare(sql) {
      return makeStmt(sql, []);
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  };
}

function makeReply() {
  let result = null;
  const reply = (body, status = 200) => {
    result = { status, body };
    return result;
  };
  return { reply, get: () => result };
}

test('Course lineage tracks first_seen_at, no-op syncs, new files, unlocked modules & sheet staleness', async () => {
  const db = makeD1FromSqlite();
  await ensureLineageSchema(db);

  const t1 = Date.parse('2027-01-15T10:00:00Z');
  const t2 = Date.parse('2027-01-16T10:00:00Z');
  const t3 = Date.parse('2027-02-01T09:00:00Z');
  const t4 = Date.parse('2027-02-10T12:00:00Z');
  const t5 = Date.parse('2027-03-05T14:00:00Z');

  // Seed initial course row in community_courses
  await db.prepare(`
    INSERT INTO community_courses(course_key, code, title, school, status, last_seen_at, topics_json)
    VALUES ('EBA1182', 'EBA1182', 'Mathematics for Data Science II', 'BI Oslo', 'approved', ?, ?)
  `).bind(t1, JSON.stringify(['Integration', 'Linear Systems'])).run();

  // 1. First sync records course_created, first_seen_at, locked module, and initial file
  const r1 = await recordCourseSyncLineage(db, {
    courseKey: 'EBA1182',
    source: 'canvas',
    topics: ['Integration', 'Linear Systems'],
    recentFeed: [
      { kind: 'file', id: '9001', title: 'Lecture 25 Integration Slides.pdf', publishedAt: '2027-01-14T08:00:00Z' },
    ],
    lockedItems: [
      { kind: 'module', id: '501', title: 'Lagrange Multipliers', unlockAt: '2027-02-01T08:00:00Z' },
    ],
    examLinks: [{ kind: 'exam', label: 'May 2026 Exam', url: 'https://www.dr-eriksen.no/teaching/EBA1180/Exams/EBA11806-2026-05.pdf' }],
    isNewCourse: true,
    now: t1,
  });
  assert.equal(r1.changed, true);
  assert.equal(r1.addedTopics.length, 2);
  assert.equal(r1.addedFiles.length, 1);

  // 2. Identical routine re-sync at t2 must NOT bump last_changed_at or append a duplicate event
  const r2 = await recordCourseSyncLineage(db, {
    courseKey: 'EBA1182',
    source: 'canvas',
    topics: ['Integration', 'Linear Systems'],
    recentFeed: [
      { kind: 'file', id: '9001', title: 'Lecture 25 Integration Slides.pdf', publishedAt: '2027-01-14T08:00:00Z' },
    ],
    lockedItems: [
      { kind: 'module', id: '501', title: 'Lagrange Multipliers', unlockAt: '2027-02-01T08:00:00Z' },
    ],
    examLinks: [{ kind: 'exam', label: 'May 2026 Exam', url: 'https://www.dr-eriksen.no/teaching/EBA1180/Exams/EBA11806-2026-05.pdf' }],
    isNewCourse: false,
    now: t2,
  });
  assert.equal(r2.changed, false);
  const cAfterNoop = await db.prepare('SELECT first_seen_at, last_changed_at FROM community_courses WHERE course_key = ?').bind('EBA1182').first();
  assert.equal(cAfterNoop.first_seen_at, t1);
  assert.equal(cAfterNoop.last_changed_at, t1);
  const evCountNoop = await db.prepare('SELECT COUNT(*) AS cnt FROM course_sync_events WHERE course_key = ?').bind('EBA1182').first();
  assert.equal(evCountNoop.cnt, 1);

  // 3. Publish Reference Sheet at t3 -> checkpoints covered_in_sheet_at and marks sheet fresh (not stale)
  await db.prepare(`
    INSERT INTO community_reference_sheets(course_key, school, code, title, language, markdown, topics_json, topic_count, status, model_label, created_at, updated_at)
    VALUES ('EBA1182', 'BI Oslo', 'EBA1182', 'Mathematics for Data Science II', 'en', '# EBA 1182', ?, 2, 'verified', 'Gemini 4 Neon XHigh', ?, ?)
  `).bind(JSON.stringify(['Integration', 'Linear Systems']), t3, t3).run();
  await recordSheetPublishedLineage(db, {
    courseKey: 'EBA1182',
    topics: ['Integration', 'Linear Systems'],
    modelLabel: 'Gemini 4 Neon XHigh',
    now: t3,
  });

  // Confirm sheet is NOT stale yet via GET /admin/lineage
  const freshReply = makeReply();
  await handleAdminLineage({
    path: '/admin/lineage',
    request: { method: 'GET' },
    url: new URL('https://studyos.no/admin/lineage?days=60'),
    db,
    isAdmin: true,
    data: {},
    now: t3 + 1000,
    reply: freshReply.reply,
  });
  assert.equal(freshReply.get().status, 200);
  assert.equal(freshReply.get().body.summary.staleSheets, 0);

  // 4. At t4, professor unlocks Lagrange Multipliers AND uploads a new Mock Exam PDF!
  await db.prepare('UPDATE community_courses SET topics_json = ?, last_seen_at = ? WHERE course_key = ?')
    .bind(JSON.stringify(['Integration', 'Linear Systems', 'Lagrange Multipliers']), t4, 'EBA1182').run();
  const r4 = await recordCourseSyncLineage(db, {
    courseKey: 'EBA1182',
    source: 'canvas',
    topics: ['Integration', 'Linear Systems', 'Lagrange Multipliers'],
    recentFeed: [
      { kind: 'file', id: '9001', title: 'Lecture 25 Integration Slides.pdf', publishedAt: '2027-01-14T08:00:00Z' },
      { kind: 'file', id: '9999', title: 'Spring 2027 Mock Exam & Examiner Guidelines.pdf', publishedAt: '2027-02-10T10:00:00Z' },
    ],
    lockedItems: [],
    examLinks: [{ kind: 'exam', label: 'May 2026 Exam', url: 'https://www.dr-eriksen.no/teaching/EBA1180/Exams/EBA11806-2026-05.pdf' }],
    isNewCourse: false,
    now: t4,
  });
  assert.equal(r4.changed, true);
  assert.deepEqual(r4.addedTopics, ['Lagrange Multipliers']);
  assert.equal(r4.addedFiles.length, 1);
  assert.equal(r4.addedFiles[0].examRelevant, true);
  assert.equal(r4.unlockedItems.length, 1);
  assert.equal(r4.unlockedItems[0].title, 'Lagrange Multipliers');

  // Verify original file kept t1 first_seen_at while new exam PDF got t4 first_seen_at
  const oldFile = await db.prepare("SELECT first_seen_at, last_seen_at FROM course_artifacts WHERE course_key = 'EBA1182' AND artifact_key = 'file:9001'").first();
  const newFile = await db.prepare("SELECT first_seen_at, is_exam_relevant, covered_in_sheet_at FROM course_artifacts WHERE course_key = 'EBA1182' AND artifact_key = 'file:9999'").first();
  assert.equal(oldFile.first_seen_at, t1);
  assert.equal(oldFile.last_seen_at, t4);
  assert.equal(newFile.first_seen_at, t4);
  assert.equal(newFile.is_exam_relevant, 1);
  assert.equal(newFile.covered_in_sheet_at, 0);

  // 5. GET /admin/lineage & GET /admin/lineage/EBA1182 must now flag sheetStale=true & list the exact gaps!
  const staleReply = makeReply();
  await handleAdminLineage({
    path: '/admin/lineage',
    request: { method: 'GET' },
    url: new URL('https://studyos.no/admin/lineage?days=60&staleOnly=1'),
    db,
    isAdmin: true,
    data: {},
    now: t4 + 5000,
    reply: staleReply.reply,
  });
  const staleBody = staleReply.get().body;
  assert.equal(staleBody.summary.staleSheets, 1);
  assert.equal(staleBody.courses[0].courseKey, 'EBA1182');
  assert.equal(staleBody.courses[0].sheetStale, true);
  assert.equal(staleBody.courses[0].uncoveredExamFileCount, 1);
  assert.deepEqual(staleBody.courses[0].newTopicsSinceSheet, ['Lagrange Multipliers']);

  const detailReply = makeReply();
  await handleAdminLineage({
    path: '/admin/lineage/EBA1182',
    request: { method: 'GET' },
    url: new URL('https://studyos.no/admin/lineage/EBA1182'),
    db,
    isAdmin: true,
    data: {},
    now: t4 + 5000,
    reply: detailReply.reply,
  });
  const detail = detailReply.get().body;
  assert.equal(detail.sheet.stale, true);
  assert.equal(detail.gaps.uncoveredExamFiles.length, 1);
  assert.equal(detail.gaps.uncoveredExamFiles[0].externalId, '9999');
  assert.ok(detail.events.length >= 3);

  // 6. POST /admin/lineage/mark-covered clears both sheet and bank gaps cleanly
  const markReply = makeReply();
  await handleAdminLineage({
    path: '/admin/lineage/mark-covered',
    request: { method: 'POST' },
    url: new URL('https://studyos.no/admin/lineage/mark-covered'),
    db,
    isAdmin: true,
    data: { courseKey: 'EBA1182', coveredInSheet: true, coveredInBank: true },
    now: t5,
    reply: markReply.reply,
  });
  assert.equal(markReply.get().status, 200);

  const afterMark = makeReply();
  await handleAdminLineage({
    path: '/admin/lineage/EBA1182',
    request: { method: 'GET' },
    url: new URL('https://studyos.no/admin/lineage/EBA1182'),
    db,
    isAdmin: true,
    data: {},
    now: t5 + 1000,
    reply: afterMark.reply,
  });
  assert.equal(afterMark.get().body.sheet.stale, false);
  assert.equal(afterMark.get().body.gaps.uncoveredSheetCount, 0);
  assert.equal(afterMark.get().body.gaps.uncoveredBankCount, 0);

  // 7. Non-admin gets 403
  const unauth = makeReply();
  await handleAdminLineage({
    path: '/admin/lineage',
    request: { method: 'GET' },
    url: new URL('https://studyos.no/admin/lineage'),
    db,
    isAdmin: false,
    data: {},
    now: t5,
    reply: unauth.reply,
  });
  assert.equal(unauth.get().status, 403);
});

test('computeCourseContentHash is deterministic and ignores topic order & year-label noise', () => {
  const h1 = computeCourseContentHash({ topics: ['Integration 2026', 'Lagrange'], artifactKeys: ['file:2', 'file:1'] });
  const h2 = computeCourseContentHash({ topics: ['Lagrange', 'Integration 2027'], artifactKeys: ['file:1', 'file:2'] });
  const h3 = computeCourseContentHash({ topics: ['Lagrange', 'Integration 2027', 'Determinants'], artifactKeys: ['file:1', 'file:2'] });
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
});
