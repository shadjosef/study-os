/**
 * Study-OS Course Source Lineage, Sync Changelog & Sheet/Exam-Priority Freshness Engine.
 *
 * Records copyright-safe structural metadata (never file bytes or personal student data):
 *  - `course_artifacts`: timestamped ledger (`first_seen_at`, `last_seen_at`, `published_at`,
 *    `unlocked_at`, `is_exam_relevant`, `covered_in_sheet_at`, `covered_in_bank_at`) for every
 *    discovered topic, file, exam link, announcement, locked module, syllabus, and blueprint.
 *  - `course_sync_events`: append-only changelog written ONLY when real deltas occur
 *    (new topics/files/links, unlocked modules, or content hash changes).
 *  - `community_courses.first_seen_at / last_changed_at / content_hash`
 *  - `community_reference_sheets.source_content_hash / source_synced_at / covered_topics_json / version`
 */

const EXAM_RELEVANT_RE = /\b(?:exam|eksamen|mock|sample|oppgave|examiner|guideline|sensorveiledning|prøveeksamen|proveeksamen|rubric|solution|løsningsforslag|losningsforslag|syllabus|pensum|curriculum|blueprint|formula\s*sheet|formelark|q&a)\b/i;

const migratedLineageDbs = new WeakSet();

function fnv1a32(str) {
  let h = 0x811c9dc5;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36).padStart(7, '0');
}

function normKeyText(raw, maxLen = 96) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b20\d{2}\b/g, ' ')
    .replace(/[^a-z0-9æøå]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function parseMs(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw < 1e12 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw.trim());
    if (Number.isFinite(ms) && ms > 0) return Math.round(ms);
  }
  return 0;
}

export function isExamRelevantArtifact(title, kind = '') {
  if (kind === 'exam_link' || kind === 'syllabus' || kind === 'blueprint') return true;
  return EXAM_RELEVANT_RE.test(String(title || ''));
}

export function computeCourseContentHash({
  topics = [],
  examLinks = [],
  syllabusUrl = '',
  examFormat = null,
  examBlueprint = null,
  artifactKeys = [],
} = {}) {
  const normTopics = [...new Set((topics || []).map((t) => normKeyText(t, 80)).filter(Boolean))].sort();
  const normLinks = [...new Set((examLinks || []).map((l) => String(l?.url || l || '').trim().toLowerCase()).filter(Boolean))].sort();
  const normArtifacts = [...new Set((artifactKeys || []).map((k) => String(k || '').trim()).filter(Boolean))].sort();
  const fmtStr = examFormat ? JSON.stringify(examFormat) : '';
  const bpStr = examBlueprint ? JSON.stringify(examBlueprint) : '';
  const payload = [
    `t:${normTopics.join('|')}`,
    `l:${normLinks.join('|')}`,
    `s:${String(syllabusUrl || '').trim().toLowerCase()}`,
    `f:${fmtStr}`,
    `b:${bpStr}`,
    `a:${normArtifacts.join('|')}`,
  ].join('\n');
  return `ch_${fnv1a32(payload)}_${fnv1a32(payload.split('').reverse().join(''))}`;
}

export async function ensureLineageSchema(db) {
  if (!db || typeof db.prepare !== 'function') return false;
  if (typeof db === 'object' && migratedLineageDbs.has(db)) return true;

  const alters = [
    "ALTER TABLE community_courses ADD COLUMN first_seen_at INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE community_courses ADD COLUMN last_changed_at INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE community_courses ADD COLUMN content_hash TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE community_reference_sheets ADD COLUMN source_content_hash TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE community_reference_sheets ADD COLUMN source_synced_at INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE community_reference_sheets ADD COLUMN covered_topics_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE community_reference_sheets ADD COLUMN version INTEGER NOT NULL DEFAULT 1",
  ];
  for (const sql of alters) {
    try { await db.prepare(sql).run(); } catch {}
  }

  const ddls = [
    `CREATE TABLE IF NOT EXISTS course_artifacts (
      course_key TEXT NOT NULL,
      artifact_key TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('topic', 'file', 'exam_link', 'announcement', 'locked_item', 'syllabus', 'blueprint', 'other')),
      title TEXT NOT NULL,
      external_id TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'canvas',
      published_at INTEGER NOT NULL DEFAULT 0,
      first_seen_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      unlocked_at INTEGER NOT NULL DEFAULT 0,
      is_locked INTEGER NOT NULL DEFAULT 0,
      is_exam_relevant INTEGER NOT NULL DEFAULT 0,
      content_fingerprint TEXT NOT NULL DEFAULT '',
      covered_in_sheet_at INTEGER NOT NULL DEFAULT 0,
      covered_in_bank_at INTEGER NOT NULL DEFAULT 0,
      meta_json TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (course_key, artifact_key)
    )`,
    'CREATE INDEX IF NOT EXISTS idx_course_artifacts_first_seen ON course_artifacts(course_key, first_seen_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_course_artifacts_uncovered ON course_artifacts(course_key, is_exam_relevant, covered_in_sheet_at, covered_in_bank_at)',
    'CREATE INDEX IF NOT EXISTS idx_course_artifacts_global_new ON course_artifacts(first_seen_at DESC)',
    `CREATE TABLE IF NOT EXISTS course_sync_events (
      id TEXT PRIMARY KEY,
      course_key TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'canvas',
      event_kind TEXT NOT NULL DEFAULT 'sync_delta' CHECK (event_kind IN ('course_created', 'sync_delta', 'sheet_published', 'bank_audited')),
      added_topics_count INTEGER NOT NULL DEFAULT 0,
      added_files_count INTEGER NOT NULL DEFAULT 0,
      added_links_count INTEGER NOT NULL DEFAULT 0,
      unlocked_count INTEGER NOT NULL DEFAULT 0,
      delta_pct REAL NOT NULL DEFAULT 0,
      summary TEXT NOT NULL DEFAULT '',
      diff_json TEXT NOT NULL DEFAULT '{}',
      prev_hash TEXT NOT NULL DEFAULT '',
      next_hash TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    )`,
    'CREATE INDEX IF NOT EXISTS idx_course_sync_events_course ON course_sync_events(course_key, created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_course_sync_events_recent ON course_sync_events(created_at DESC)',
  ];
  let createdOk = true;
  for (const sql of ddls) {
    try { await db.prepare(sql).run(); } catch { createdOk = false; }
  }
  if (typeof db === 'object' && createdOk) migratedLineageDbs.add(db);
  return createdOk;
}

/**
 * Extract copyright-safe structural artifacts from a normalized synced course payload.
 * Never retains file bytes, announcement bodies, or personal student URLs.
 */
export function buildIncomingArtifacts({
  topics = [],
  recentFeed = [],
  lockedItems = [],
  examLinks = [],
  syllabusUrl = '',
  examBlueprint = null,
  source = 'canvas',
} = {}) {
  const map = new Map();
  const put = (art) => {
    if (!art || !art.artifactKey || !art.title) return;
    if (!map.has(art.artifactKey)) map.set(art.artifactKey, art);
  };

  for (const t of topics || []) {
    const title = String(t || '').trim().slice(0, 140);
    const norm = normKeyText(title, 80);
    if (!title || !norm) continue;
    put({
      artifactKey: `topic:${fnv1a32(norm)}`,
      kind: 'topic',
      title,
      externalId: '',
      source,
      publishedAt: 0,
      isLocked: 0,
      isExamRelevant: isExamRelevantArtifact(title, 'topic') ? 1 : 0,
      fingerprint: fnv1a32(norm),
      meta: {},
    });
  }

  for (const item of recentFeed || []) {
    if (!item || typeof item !== 'object') continue;
    const kind = item.kind === 'announcement' ? 'announcement' : item.kind === 'file' ? 'file' : '';
    const title = String(item.title || '').trim().slice(0, 160);
    if (!kind || !title) continue;
    const extId = String(item.id || '').trim().slice(0, 32);
    const norm = normKeyText(title, 80);
    const key = extId ? `${kind}:${extId}` : `${kind}:t_${fnv1a32(norm)}`;
    const pubMs = parseMs(item.publishedAt || item.updatedAt);
    const updMs = parseMs(item.updatedAt);
    put({
      artifactKey: key,
      kind,
      title,
      externalId: extId,
      source,
      publishedAt: pubMs,
      isLocked: 0,
      isExamRelevant: isExamRelevantArtifact(title, kind) ? 1 : 0,
      fingerprint: fnv1a32(`${kind}|${extId}|${norm}|${updMs}`),
      meta: updMs && updMs !== pubMs ? { updatedAt: updMs } : {},
    });
  }

  for (const item of lockedItems || []) {
    if (!item || typeof item !== 'object') continue;
    const subKind = ['module', 'assignment', 'file'].includes(item.kind) ? item.kind : 'module';
    const title = String(item.title || '').trim().slice(0, 140);
    if (!title) continue;
    const extId = String(item.id || '').trim().slice(0, 32);
    const norm = normKeyText(title, 80);
    const key = extId ? `locked:${subKind}:${extId}` : `locked:${subKind}:t_${fnv1a32(norm)}`;
    const unlockMs = parseMs(item.unlockAt);
    put({
      artifactKey: key,
      kind: 'locked_item',
      title,
      externalId: extId,
      source,
      publishedAt: unlockMs,
      isLocked: 1,
      isExamRelevant: isExamRelevantArtifact(title, 'locked_item') ? 1 : 0,
      fingerprint: fnv1a32(`locked|${subKind}|${extId}|${norm}|${unlockMs}`),
      meta: { subKind, ...(unlockMs ? { unlockAt: unlockMs } : {}), ...(item.itemsCount ? { itemsCount: Number(item.itemsCount) } : {}) },
    });
  }

  for (const link of examLinks || []) {
    const url = String(link?.url || '').trim();
    if (!url) continue;
    const title = String(link?.label || link?.title || url).trim().slice(0, 140);
    const linkKind = String(link?.kind || 'exam');
    put({
      artifactKey: `exam_link:${fnv1a32(url.toLowerCase())}`,
      kind: linkKind === 'syllabus' ? 'syllabus' : 'exam_link',
      title,
      externalId: '',
      source,
      publishedAt: 0,
      isLocked: 0,
      isExamRelevant: 1,
      fingerprint: fnv1a32(`${linkKind}|${url.toLowerCase()}`),
      meta: { url: url.slice(0, 260), linkKind },
    });
  }

  if (syllabusUrl && String(syllabusUrl).trim()) {
    const sUrl = String(syllabusUrl).trim();
    put({
      artifactKey: `syllabus:${fnv1a32(sUrl.toLowerCase())}`,
      kind: 'syllabus',
      title: 'Official Course Syllabus',
      externalId: '',
      source,
      publishedAt: 0,
      isLocked: 0,
      isExamRelevant: 1,
      fingerprint: fnv1a32(sUrl.toLowerCase()),
      meta: { url: sUrl.slice(0, 260) },
    });
  }

  if (examBlueprint && typeof examBlueprint === 'object' && Array.isArray(examBlueprint.topics) && examBlueprint.topics.length) {
    const bpSig = JSON.stringify(examBlueprint.topics.map((t) => [t.name, t.weightPct]));
    put({
      artifactKey: 'blueprint:canonical',
      kind: 'blueprint',
      title: `Exam Blueprint (${examBlueprint.sampleCount || 1} paper${Number(examBlueprint.sampleCount || 1) === 1 ? '' : 's'})`,
      externalId: '',
      source,
      publishedAt: parseMs(examBlueprint.updatedAt),
      isLocked: 0,
      isExamRelevant: 1,
      fingerprint: fnv1a32(bpSig),
      meta: { sampleCount: Number(examBlueprint.sampleCount || 1), durationMin: Number(examBlueprint.durationMin || 0), topicCount: examBlueprint.topics.length },
    });
  }

  return [...map.values()];
}

/**
 * Record timestamped artifact lineage and append-only change events for one synced course.
 * Safe no-op if the DB mock does not support lineage tables.
 */
export async function recordCourseSyncLineage(db, {
  courseKey,
  source = 'canvas',
  topics = [],
  recentFeed = [],
  lockedItems = [],
  examLinks = [],
  syllabusUrl = '',
  examFormat = null,
  examBlueprint = null,
  isNewCourse = false,
  now = Date.now(),
} = {}) {
  const key = String(courseKey || '').trim();
  if (!db || !key) return { changed: false, addedTopics: [], addedFiles: [], addedLinks: [], unlockedItems: [] };

  try {
    await ensureLineageSchema(db);

    const existingArtsRes = await db.prepare(
      'SELECT artifact_key, kind, title, external_id, first_seen_at, is_locked, content_fingerprint FROM course_artifacts WHERE course_key = ?'
    ).bind(key).all();
    const existingRows = existingArtsRes?.results || [];
    const existingByKey = new Map(existingRows.map((r) => [r.artifact_key, r]));

    const courseRow = await db.prepare(
      'SELECT first_seen_at, last_changed_at, content_hash FROM community_courses WHERE course_key = ?'
    ).bind(key).first();
    const prevHash = String(courseRow?.content_hash || '');
    const existingTopicCount = existingRows.filter((r) => r.kind === 'topic').length;

    const incoming = buildIncomingArtifacts({
      topics,
      recentFeed,
      lockedItems,
      examLinks,
      syllabusUrl,
      examBlueprint,
      source,
    });

    const addedTopics = [];
    const addedFiles = [];
    const addedLinks = [];
    const unlockedItems = [];
    const incomingTopicNorms = new Set((topics || []).map((t) => normKeyText(t, 80)).filter(Boolean));
    const incomingFileIds = new Set((recentFeed || []).map((f) => String(f?.id || '').trim()).filter(Boolean));
    const incomingLockedKeys = new Set(incoming.filter((a) => a.isLocked).map((a) => a.artifactKey));

    const stmts = [];
    let artifactChanged = false;

    for (const art of incoming) {
      const prev = existingByKey.get(art.artifactKey);
      if (!prev) {
        artifactChanged = true;
        if (art.kind === 'topic') addedTopics.push(art.title);
        else if (art.kind === 'file' || art.kind === 'announcement') addedFiles.push({ kind: art.kind, id: art.externalId, title: art.title, examRelevant: Boolean(art.isExamRelevant) });
        else if (art.kind === 'exam_link' || art.kind === 'syllabus' || art.kind === 'blueprint') addedLinks.push({ kind: art.kind, title: art.title });

        stmts.push(db.prepare(`
          INSERT INTO course_artifacts(
            course_key, artifact_key, kind, title, external_id, source,
            published_at, first_seen_at, last_seen_at, unlocked_at,
            is_locked, is_exam_relevant, content_fingerprint, meta_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
          ON CONFLICT(course_key, artifact_key) DO UPDATE SET
            last_seen_at = excluded.last_seen_at,
            title = excluded.title,
            content_fingerprint = excluded.content_fingerprint,
            meta_json = excluded.meta_json
        `).bind(
          key,
          art.artifactKey,
          art.kind,
          art.title,
          art.externalId,
          art.source,
          art.publishedAt,
          now,
          now,
          art.isLocked,
          art.isExamRelevant,
          art.fingerprint,
          Object.keys(art.meta || {}).length ? JSON.stringify(art.meta) : ''
        ));
      } else {
        if (prev.content_fingerprint !== art.fingerprint || prev.title !== art.title) {
          artifactChanged = true;
        }
        stmts.push(db.prepare(`
          UPDATE course_artifacts
          SET last_seen_at = ?,
              title = ?,
              published_at = CASE WHEN ? > 0 AND published_at = 0 THEN ? ELSE published_at END,
              content_fingerprint = ?,
              meta_json = CASE WHEN ? <> '' THEN ? ELSE meta_json END
          WHERE course_key = ? AND artifact_key = ?
        `).bind(
          now,
          art.title,
          art.publishedAt,
          art.publishedAt,
          art.fingerprint,
          Object.keys(art.meta || {}).length ? JSON.stringify(art.meta) : '',
          Object.keys(art.meta || {}).length ? JSON.stringify(art.meta) : '',
          key,
          art.artifactKey
        ));
      }
    }

    // Detect previously locked modules/files that just unlocked in Canvas!
    if (source === 'canvas' && (topics.length > 0 || recentFeed.length > 0 || lockedItems.length >= 0)) {
      for (const prev of existingRows) {
        if (Number(prev.is_locked) !== 1) continue;
        if (incomingLockedKeys.has(prev.artifact_key)) continue;
        const matchedUnlocked = (prev.external_id && incomingFileIds.has(prev.external_id))
          || incomingTopicNorms.has(normKeyText(prev.title, 80));
        if (matchedUnlocked || (topics.length > 0 && Array.isArray(lockedItems))) {
          artifactChanged = true;
          unlockedItems.push({ artifactKey: prev.artifact_key, title: prev.title, id: prev.external_id || '' });
          stmts.push(db.prepare(`
            UPDATE course_artifacts
            SET is_locked = 0, unlocked_at = ?, last_seen_at = ?
            WHERE course_key = ? AND artifact_key = ?
          `).bind(now, now, key, prev.artifact_key));
        }
      }
    }

    const allArtifactKeys = new Set([...existingByKey.keys(), ...incoming.map((a) => a.artifactKey)]);
    const nextHash = computeCourseContentHash({
      topics,
      examLinks,
      syllabusUrl,
      examFormat,
      examBlueprint,
      artifactKeys: [...allArtifactKeys],
    });
    const hashChanged = Boolean(nextHash && nextHash !== prevHash);
    const hasRealDelta = Boolean(
      isNewCourse
      || addedTopics.length > 0
      || addedFiles.length > 0
      || addedLinks.length > 0
      || unlockedItems.length > 0
      || (prevHash && hashChanged)
      || (!prevHash && artifactChanged)
    );

    if (hasRealDelta || !Number(courseRow?.first_seen_at || 0)) {
      stmts.push(db.prepare(`
        UPDATE community_courses
        SET first_seen_at = CASE WHEN first_seen_at = 0 THEN ? ELSE first_seen_at END,
            last_changed_at = CASE WHEN ? = 1 THEN ? ELSE (CASE WHEN last_changed_at = 0 THEN ? ELSE last_changed_at END) END,
            content_hash = ?
        WHERE course_key = ?
      `).bind(now, hasRealDelta ? 1 : 0, now, now, nextHash, key));
    }

    if (hasRealDelta) {
      const eventKind = isNewCourse ? 'course_created' : 'sync_delta';
      const deltaPct = existingTopicCount > 0
        ? Number((addedTopics.length / existingTopicCount).toFixed(3))
        : (addedTopics.length > 0 ? 1 : 0);
      const summaryParts = [];
      if (isNewCourse) summaryParts.push('Course first synced');
      if (addedTopics.length) summaryParts.push(`+${addedTopics.length} topic${addedTopics.length === 1 ? '' : 's'}`);
      if (addedFiles.length) summaryParts.push(`+${addedFiles.length} file/update${addedFiles.length === 1 ? '' : 's'}`);
      if (addedLinks.length) summaryParts.push(`+${addedLinks.length} exam/syllabus link${addedLinks.length === 1 ? '' : 's'}`);
      if (unlockedItems.length) summaryParts.push(`${unlockedItems.length} unlocked`);
      if (!summaryParts.length && hashChanged) summaryParts.push('Course metadata updated');
      const eventId = `ev_${now.toString(36)}_${fnv1a32(`${key}|${now}|${nextHash}`)}`;
      const diffPayload = {
        addedTopics: addedTopics.slice(0, 25),
        addedFiles: addedFiles.slice(0, 20),
        addedLinks: addedLinks.slice(0, 15),
        unlockedItems: unlockedItems.slice(0, 15),
      };
      stmts.push(db.prepare(`
        INSERT OR IGNORE INTO course_sync_events(
          id, course_key, source, event_kind,
          added_topics_count, added_files_count, added_links_count, unlocked_count,
          delta_pct, summary, diff_json, prev_hash, next_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        eventId,
        key,
        source,
        eventKind,
        addedTopics.length,
        addedFiles.length,
        addedLinks.length,
        unlockedItems.length,
        deltaPct,
        summaryParts.join(' · ').slice(0, 240),
        JSON.stringify(diffPayload),
        prevHash,
        nextHash,
        now
      ));
    }

    if (stmts.length) {
      if (typeof db.batch === 'function') {
        await db.batch(stmts);
      } else {
        for (const s of stmts) await s.run();
      }
    }

    return {
      changed: hasRealDelta,
      addedTopics,
      addedFiles,
      addedLinks,
      unlockedItems,
      prevHash,
      nextHash,
    };
  } catch {
    return { changed: false, addedTopics: [], addedFiles: [], addedLinks: [], unlockedItems: [] };
  }
}

/**
 * Snapshot the course's current content hash & topics onto `community_reference_sheets`
 * and stamp existing artifacts as `covered_in_sheet_at = now` so future syncs immediately
 * highlight what arrived AFTER this reference sheet revision.
 */
export async function recordSheetPublishedLineage(db, {
  courseKey,
  topics = [],
  modelLabel = '',
  now = Date.now(),
} = {}) {
  const key = String(courseKey || '').trim().toUpperCase();
  if (!db || !key) return;
  try {
    await ensureLineageSchema(db);
    const courseRow = await db.prepare(
      'SELECT content_hash, last_changed_at, last_seen_at FROM community_courses WHERE course_key = ?'
    ).bind(key).first();
    const sheetRow = await db.prepare(
      'SELECT version FROM community_reference_sheets WHERE course_key = ?'
    ).bind(key).first();
    const sourceHash = String(courseRow?.content_hash || '');
    const sourceSyncedAt = Number(courseRow?.last_changed_at || courseRow?.last_seen_at || now);
    const nextVersion = Math.max(1, Number(sheetRow?.version || 0) + (sheetRow ? 1 : 0));
    const coveredTopicsJson = JSON.stringify((topics || []).slice(0, 60));
    const eventId = `sh_${now.toString(36)}_${fnv1a32(`${key}|${now}|v${nextVersion}`)}`;

    const stmts = [
      db.prepare(`
        UPDATE community_reference_sheets
        SET source_content_hash = ?,
            source_synced_at = ?,
            covered_topics_json = ?,
            version = ?
        WHERE course_key = ?
      `).bind(sourceHash, sourceSyncedAt, coveredTopicsJson, nextVersion, key),
      db.prepare(`
        UPDATE course_artifacts
        SET covered_in_sheet_at = ?
        WHERE course_key = ? AND first_seen_at <= ? AND is_locked = 0
      `).bind(now, key, now),
      db.prepare(`
        INSERT OR IGNORE INTO course_sync_events(
          id, course_key, source, event_kind, summary, diff_json, prev_hash, next_hash, created_at
        ) VALUES (?, ?, 'sheet', 'sheet_published', ?, ?, ?, ?, ?)
      `).bind(
        eventId,
        key,
        `Reference sheet v${nextVersion} published (${modelLabel || 'Study-OS'}) · ${(topics || []).length} topics covered`,
        JSON.stringify({ version: nextVersion, modelLabel: String(modelLabel || ''), coveredTopicsCount: (topics || []).length }),
        sourceHash,
        sourceHash,
        now
      ),
    ];
    if (typeof db.batch === 'function') {
      await db.batch(stmts);
    } else {
      for (const s of stmts) await s.run();
    }
  } catch {}
}

function parseJsonSafe(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

/**
 * Admin-only backtracking & freshness API:
 *  - GET /admin/lineage?days=30&staleOnly=1
 *  - GET /admin/lineage/:courseKey
 *  - POST /admin/lineage/mark-covered
 */
export async function handleAdminLineage({ path, request, url, db, isAdmin, data, now, reply }) {
  if (!isAdmin) return reply({ error: 'Admin access required.' }, 403);
  await ensureLineageSchema(db);

  // POST /admin/lineage/mark-covered
  if (path === '/admin/lineage/mark-covered') {
    if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
    const courseKey = String(data?.courseKey || '').trim().toUpperCase();
    if (!courseKey) return reply({ error: 'Missing courseKey.' }, 400);
    const markSheet = Boolean(data?.coveredInSheet);
    const markBank = Boolean(data?.coveredInBank);
    if (!markSheet && !markBank) return reply({ error: 'Set coveredInSheet and/or coveredInBank.' }, 400);
    const keys = Array.isArray(data?.artifactKeys)
      ? data.artifactKeys.map((k) => String(k || '').trim()).filter(Boolean).slice(0, 200)
      : [];
    const upToMs = Number(data?.upToMs) > 0 ? Number(data.upToMs) : now;
    const stmts = [];

    if (keys.length) {
      for (const ak of keys) {
        stmts.push(db.prepare(`
          UPDATE course_artifacts
          SET covered_in_sheet_at = CASE WHEN ? = 1 THEN ? ELSE covered_in_sheet_at END,
              covered_in_bank_at  = CASE WHEN ? = 1 THEN ? ELSE covered_in_bank_at END
          WHERE course_key = ? AND artifact_key = ?
        `).bind(markSheet ? 1 : 0, now, markBank ? 1 : 0, now, courseKey, ak));
      }
    } else {
      stmts.push(db.prepare(`
        UPDATE course_artifacts
        SET covered_in_sheet_at = CASE WHEN ? = 1 THEN ? ELSE covered_in_sheet_at END,
            covered_in_bank_at  = CASE WHEN ? = 1 THEN ? ELSE covered_in_bank_at END
        WHERE course_key = ? AND first_seen_at <= ?
      `).bind(markSheet ? 1 : 0, now, markBank ? 1 : 0, now, courseKey, upToMs));
    }

    if (markSheet) {
      const cRow = await db.prepare('SELECT content_hash, topics_json FROM community_courses WHERE course_key = ?').bind(courseKey).first();
      if (cRow) {
        stmts.push(db.prepare(`
          UPDATE community_reference_sheets
          SET source_content_hash = ?, source_synced_at = ?, covered_topics_json = ?
          WHERE course_key = ?
        `).bind(cRow.content_hash || '', now, cRow.topics_json || '[]', courseKey));
      }
    }

    const evId = `aud_${now.toString(36)}_${fnv1a32(`${courseKey}|${now}|${markSheet}|${markBank}`)}`;
    stmts.push(db.prepare(`
      INSERT OR IGNORE INTO course_sync_events(
        id, course_key, source, event_kind, summary, diff_json, created_at
      ) VALUES (?, ?, 'admin', 'bank_audited', ?, ?, ?)
    `).bind(
      evId,
      courseKey,
      `Marked covered (${[markSheet ? 'sheet' : '', markBank ? 'bank' : ''].filter(Boolean).join(' + ')})${keys.length ? ` · ${keys.length} item(s)` : ''}`,
      JSON.stringify({ markSheet, markBank, artifactKeys: keys, upToMs }),
      now
    ));

    if (typeof db.batch === 'function') await db.batch(stmts);
    else for (const s of stmts) await s.run();
    return reply({ ok: true, courseKey, markedSheet: markSheet, markedBank: markBank, count: keys.length || 'all' });
  }

  if (request.method !== 'GET') return reply({ error: 'Method not allowed.' }, 405);

  // GET /admin/lineage/:courseKey — detailed artifact + event timeline for one course
  if (path.startsWith('/admin/lineage/')) {
    const courseKey = decodeURIComponent(path.slice('/admin/lineage/'.length)).trim().toUpperCase();
    if (!courseKey) return reply({ error: 'Missing courseKey.' }, 400);
    const course = await db.prepare(`
      SELECT course_key, code, title, school, status, sync_count, contributor_count,
             first_seen_at, last_seen_at, last_changed_at, content_hash, topics_json
      FROM community_courses WHERE course_key = ?
    `).bind(courseKey).first();
    const sheet = await db.prepare(`
      SELECT course_key, status, model_label, version, created_at, updated_at,
             source_content_hash, source_synced_at, covered_topics_json, topics_json
      FROM community_reference_sheets WHERE course_key = ?
    `).bind(courseKey).first();
    const artsRes = await db.prepare(`
      SELECT artifact_key, kind, title, external_id, source, published_at,
             first_seen_at, last_seen_at, unlocked_at, is_locked, is_exam_relevant,
             covered_in_sheet_at, covered_in_bank_at, meta_json
      FROM course_artifacts
      WHERE course_key = ?
      ORDER BY first_seen_at DESC
      LIMIT 300
    `).bind(courseKey).all();
    const evsRes = await db.prepare(`
      SELECT id, source, event_kind, added_topics_count, added_files_count, added_links_count,
             unlocked_count, delta_pct, summary, diff_json, prev_hash, next_hash, created_at
      FROM course_sync_events
      WHERE course_key = ?
      ORDER BY created_at DESC
      LIMIT 80
    `).bind(courseKey).all();

    const artifacts = (artsRes?.results || []).map((a) => ({
      artifactKey: a.artifact_key,
      kind: a.kind,
      title: a.title,
      externalId: a.external_id || '',
      source: a.source,
      publishedAt: Number(a.published_at || 0),
      firstSeenAt: Number(a.first_seen_at || 0),
      lastSeenAt: Number(a.last_seen_at || 0),
      unlockedAt: Number(a.unlocked_at || 0),
      isLocked: Boolean(a.is_locked),
      isExamRelevant: Boolean(a.is_exam_relevant),
      coveredInSheetAt: Number(a.covered_in_sheet_at || 0),
      coveredInBankAt: Number(a.covered_in_bank_at || 0),
      meta: parseJsonSafe(a.meta_json, {}),
    }));

    const sheetBaselineMs = Number(sheet?.source_synced_at || sheet?.updated_at || 0);
    const uncoveredSheet = artifacts.filter((a) => !a.isLocked && a.coveredInSheetAt === 0 && (sheetBaselineMs === 0 || a.firstSeenAt > sheetBaselineMs || a.unlockedAt > sheetBaselineMs));
    const uncoveredBank = artifacts.filter((a) => !a.isLocked && a.coveredInBankAt === 0);
    const courseTopics = parseJsonSafe(course?.topics_json, []);
    const sheetTopics = parseJsonSafe(sheet?.covered_topics_json || sheet?.topics_json, []);
    const sheetTopicSet = new Set(sheetTopics.map((t) => normKeyText(t, 80)));
    const newTopicsSinceSheet = courseTopics.filter((t) => !sheetTopicSet.has(normKeyText(t, 80)));

    return reply({
      ok: true,
      courseKey,
      course: course ? {
        courseKey: course.course_key,
        code: course.code,
        title: course.title,
        school: course.school,
        status: course.status,
        syncCount: Number(course.sync_count || 0),
        contributorCount: Number(course.contributor_count || 0),
        firstSeenAt: Number(course.first_seen_at || 0),
        lastSeenAt: Number(course.last_seen_at || 0),
        lastChangedAt: Number(course.last_changed_at || 0),
        contentHash: course.content_hash || '',
        topicCount: courseTopics.length,
      } : null,
      sheet: sheet ? {
        status: sheet.status,
        modelLabel: sheet.model_label,
        version: Number(sheet.version || 1),
        createdAt: Number(sheet.created_at || 0),
        updatedAt: Number(sheet.updated_at || 0),
        sourceSyncedAt: Number(sheet.source_synced_at || 0),
        sourceContentHash: sheet.source_content_hash || '',
        stale: Boolean(
          (course?.content_hash && sheet.source_content_hash && course.content_hash !== sheet.source_content_hash)
          || (Number(course?.last_changed_at || 0) > sheetBaselineMs && sheetBaselineMs > 0)
          || newTopicsSinceSheet.length > 0
          || uncoveredSheet.some((a) => a.isExamRelevant || a.kind === 'file')
        ),
      } : null,
      gaps: {
        newTopicsSinceSheet,
        uncoveredSheetCount: uncoveredSheet.length,
        uncoveredExamFiles: uncoveredSheet.filter((a) => a.isExamRelevant),
        uncoveredBankCount: uncoveredBank.length,
      },
      artifacts,
      events: (evsRes?.results || []).map((e) => ({
        id: e.id,
        source: e.source,
        eventKind: e.event_kind,
        addedTopicsCount: Number(e.added_topics_count || 0),
        addedFilesCount: Number(e.added_files_count || 0),
        addedLinksCount: Number(e.added_links_count || 0),
        unlockedCount: Number(e.unlocked_count || 0),
        deltaPct: Number(e.delta_pct || 0),
        summary: e.summary,
        diff: parseJsonSafe(e.diff_json, {}),
        prevHash: e.prev_hash || '',
        nextHash: e.next_hash || '',
        createdAt: Number(e.created_at || 0),
      })),
    });
  }

  // GET /admin/lineage — global backtracking & freshness overview
  const days = Math.max(1, Math.min(365, Number(url.searchParams.get('days') || 30)));
  const staleOnly = url.searchParams.get('staleOnly') === '1';
  const sinceMs = now - days * 86_400_000;

  const coursesRes = await db.prepare(`
    SELECT c.course_key, c.code, c.title, c.school, c.status, c.sync_count, c.contributor_count,
           c.first_seen_at, c.last_seen_at, c.last_changed_at, c.content_hash, c.topics_json,
           s.status AS sheet_status, s.model_label AS sheet_model, s.version AS sheet_version,
           s.updated_at AS sheet_updated_at, s.source_synced_at AS sheet_source_synced_at,
           s.source_content_hash AS sheet_source_hash, s.covered_topics_json AS sheet_covered_topics,
           s.topics_json AS sheet_topics_json
    FROM community_courses c
    LEFT JOIN community_reference_sheets s ON s.course_key = c.course_key
    WHERE c.status <> 'rejected'
    ORDER BY MAX(c.last_changed_at, c.last_seen_at) DESC
    LIMIT 150
  `).all();

  const artStatsRes = await db.prepare(`
    SELECT course_key,
           COUNT(*) AS total_artifacts,
           SUM(CASE WHEN is_locked = 0 AND covered_in_sheet_at = 0 THEN 1 ELSE 0 END) AS uncovered_sheet,
           SUM(CASE WHEN is_locked = 0 AND is_exam_relevant = 1 AND covered_in_sheet_at = 0 THEN 1 ELSE 0 END) AS uncovered_exam_sheet,
           SUM(CASE WHEN is_locked = 0 AND covered_in_bank_at = 0 THEN 1 ELSE 0 END) AS uncovered_bank,
           SUM(CASE WHEN unlocked_at >= ? THEN 1 ELSE 0 END) AS recent_unlocked,
           MAX(first_seen_at) AS latest_artifact_at
    FROM course_artifacts
    GROUP BY course_key
  `).bind(sinceMs).all();
  const statsByCourse = new Map((artStatsRes?.results || []).map((r) => [r.course_key, r]));

  const recentEvsRes = await db.prepare(`
    SELECT id, course_key, source, event_kind, added_topics_count, added_files_count,
           added_links_count, unlocked_count, delta_pct, summary, diff_json, created_at
    FROM course_sync_events
    WHERE created_at >= ?
    ORDER BY created_at DESC
    LIMIT 60
  `).bind(sinceMs).all();

  let courses = (coursesRes?.results || []).map((r) => {
    const st = statsByCourse.get(r.course_key) || {};
    const cTopics = parseJsonSafe(r.topics_json, []);
    const sTopics = parseJsonSafe(r.sheet_covered_topics || r.sheet_topics_json, []);
    const sSet = new Set(sTopics.map((t) => normKeyText(t, 80)));
    const newTopicsSinceSheet = r.sheet_status ? cTopics.filter((t) => !sSet.has(normKeyText(t, 80))) : [];
    const sheetBaselineMs = Number(r.sheet_source_synced_at || r.sheet_updated_at || 0);
    const hashMismatch = Boolean(r.sheet_status && r.content_hash && r.sheet_source_hash && r.content_hash !== r.sheet_source_hash);
    const changedAfterSheet = Boolean(r.sheet_status && sheetBaselineMs > 0 && Number(r.last_changed_at || 0) > sheetBaselineMs);
    const sheetStale = Boolean(
      r.sheet_status && (
        hashMismatch
        || changedAfterSheet
        || newTopicsSinceSheet.length > 0
        || Number(st.uncovered_exam_sheet || 0) > 0
      )
    );
    return {
      courseKey: r.course_key,
      code: r.code,
      title: r.title,
      school: r.school,
      syncCount: Number(r.sync_count || 0),
      contributorCount: Number(r.contributor_count || 0),
      firstSeenAt: Number(r.first_seen_at || 0),
      lastSeenAt: Number(r.last_seen_at || 0),
      lastChangedAt: Number(r.last_changed_at || 0),
      latestArtifactAt: Number(st.latest_artifact_at || 0),
      topicCount: cTopics.length,
      totalArtifacts: Number(st.total_artifacts || 0),
      sheetStatus: r.sheet_status || 'missing',
      sheetModel: r.sheet_model || '',
      sheetVersion: Number(r.sheet_version || 0),
      sheetUpdatedAt: Number(r.sheet_updated_at || 0),
      sheetStale,
      newTopicsSinceSheetCount: newTopicsSinceSheet.length,
      newTopicsSinceSheet: newTopicsSinceSheet.slice(0, 8),
      uncoveredSheetCount: Number(st.uncovered_sheet || 0),
      uncoveredExamFileCount: Number(st.uncovered_exam_sheet || 0),
      uncoveredBankCount: Number(st.uncovered_bank || 0),
      recentUnlockedCount: Number(st.recent_unlocked || 0),
    };
  });

  if (staleOnly) {
    courses = courses.filter((c) => c.sheetStale || c.uncoveredExamFileCount > 0 || c.recentUnlockedCount > 0);
  }

  return reply({
    ok: true,
    windowDays: days,
    generatedAt: now,
    summary: {
      totalCourses: courses.length,
      staleSheets: courses.filter((c) => c.sheetStale).length,
      missingSheets: courses.filter((c) => c.sheetStatus === 'missing').length,
      coursesWithUncoveredExamFiles: courses.filter((c) => c.uncoveredExamFileCount > 0).length,
      recentEventCount: (recentEvsRes?.results || []).length,
    },
    courses,
    recentEvents: (recentEvsRes?.results || []).map((e) => ({
      id: e.id,
      courseKey: e.course_key,
      source: e.source,
      eventKind: e.event_kind,
      addedTopicsCount: Number(e.added_topics_count || 0),
      addedFilesCount: Number(e.added_files_count || 0),
      addedLinksCount: Number(e.added_links_count || 0),
      unlockedCount: Number(e.unlocked_count || 0),
      deltaPct: Number(e.delta_pct || 0),
      summary: e.summary,
      diff: parseJsonSafe(e.diff_json, {}),
      createdAt: Number(e.created_at || 0),
    })),
  });
}
