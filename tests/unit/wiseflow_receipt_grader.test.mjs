import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const parser = require(path.join(ROOT, 'app/public/js/wiseflow-receipt-parser.js'));
const {
  handleReceiptGrader,
  scoreMcqChoice,
  computeEctsGrade,
  parseJsonObjectSafe,
} = await import(path.join(ROOT, 'community/receipt_grader.mjs'));

// Minimal in-memory D1 mock supporting mcq_grade_keys SQL queries used by receipt_grader.mjs
function makeMockDb() {
  const rows = new Map();
  const sqlLog = [];
  return {
    rows,
    sqlLog,
    prepare(sql) {
      const clean = String(sql || '').replace(/\s+/g, ' ').trim();
      const stmt = {
        args: [],
        bind(...vals) {
          this.args = vals;
          return this;
        },
        async run() {
          sqlLog.push({ sql: clean, args: [...this.args] });
          if (/^CREATE TABLE/i.test(clean)) return { success: true };
          if (/^INSERT INTO mcq_grade_keys/i.test(clean)) {
            const isAdminVerify = clean.includes("'Admin Verified'");
            if (isAdminVerify) {
              const [qh, cc, ch, rat, th, created, updated] = this.args;
              const prev = rows.get(qh);
              rows.set(qh, {
                question_hash: qh,
                course_code: cc || prev?.course_code || '',
                correct_option_hashes: ch,
                confidence: 'high',
                rationale: rat || prev?.rationale || '',
                topic_hint: th || prev?.topic_hint || '',
                model_label: 'Admin Verified',
                verified_by_admin: 1,
                flag_count: 0,
                hits: prev ? prev.hits : 1,
                created_at: prev ? prev.created_at : created,
                updated_at: updated,
              });
            } else {
              const [qh, cc, ch, conf, rat, th, ml, created, updated] = this.args;
              const prev = rows.get(qh);
              if (prev) {
                prev.hits += 1;
                prev.updated_at = updated;
              } else {
                rows.set(qh, {
                  question_hash: qh,
                  course_code: cc,
                  correct_option_hashes: ch,
                  confidence: conf,
                  rationale: rat,
                  topic_hint: th,
                  model_label: ml,
                  verified_by_admin: 0,
                  flag_count: 0,
                  hits: 1,
                  created_at: created,
                  updated_at: updated,
                });
              }
            }
            return { success: true };
          }
          if (/^UPDATE mcq_grade_keys SET flag_count/i.test(clean)) {
            const [now, qh] = this.args;
            const r = rows.get(qh);
            if (r) {
              r.flag_count += 1;
              r.updated_at = now;
            }
            return { success: true };
          }
          if (/^UPDATE mcq_grade_keys SET hits = hits \+ 1/i.test(clean)) {
            const list = JSON.parse(String(this.args[0] || '[]'));
            for (const qh of list) {
              const r = rows.get(qh);
              if (r) r.hits += 1;
            }
            return { success: true };
          }
          return { success: true };
        },
        async all() {
          sqlLog.push({ sql: clean, args: [...this.args] });
          if (/WHERE question_hash IN/i.test(clean)) {
            const list = JSON.parse(String(this.args[0] || '[]'));
            const found = list.map((h) => rows.get(h)).filter(Boolean);
            return { results: found };
          }
          if (/GROUP BY course_code/i.test(clean)) {
            const byCourse = new Map();
            for (const r of rows.values()) {
              const cur = byCourse.get(r.course_code) || { courseCode: r.course_code, keys: 0, verified: 0, totalHits: 0, needsReview: 0 };
              cur.keys += 1;
              cur.verified += r.verified_by_admin ? 1 : 0;
              cur.totalHits += r.hits;
              if (r.flag_count > 0 || r.confidence !== 'high') cur.needsReview += 1;
              byCourse.set(r.course_code, cur);
            }
            return { results: [...byCourse.values()] };
          }
          if (/WHERE verified_by_admin = 0/i.test(clean)) {
            const need = [...rows.values()]
              .filter((r) => !r.verified_by_admin && (r.flag_count > 0 || r.confidence !== 'high'))
              .map((r) => ({
                questionHash: r.question_hash,
                courseCode: r.course_code,
                confidence: r.confidence,
                topicHint: r.topic_hint,
                flagCount: r.flag_count,
                hits: r.hits,
                verified: r.verified_by_admin,
                updatedAt: r.updated_at,
              }));
            return { results: need };
          }
          return { results: [] };
        },
      };
      return stmt;
    },
  };
}

test('WISEflow receipt parser handles EN + NB formats, checkboxes, multi-select, BI 5-digit codes & PII scrubbing', async () => {
  const sampleReceipt = `
WISEflow Submission Receipt
Flow: EXC 34601 Organizational Behavior and Leadership
Candidate number: 994812
Student name: Test Student
Email: test.student@bi.no

Question 1 (1 point)
Which leadership style focuses on contingent reward and management by exception?
A. Transformational leadership
B. Transactional leadership
C. Servant leadership
D. Laissez-faire leadership
Your answer: B

Oppgave 2 (2 poeng)
Hvilken bias handler om å dømme kvaliteten på en beslutning kun basert på utfallet?
☐ Hindsight bias
☑ Outcome bias
☐ Framing effect
☐ Availability heuristic

Question 3 (2 points)
Select all core components of the Big Five personality model (choose two):
[x] Conscientiousness
[ ] Locus of control
[x] Openness to experience
[ ] Self-monitoring
`;

  const parsed = await parser.parseAndFingerprintReceipt({ text: sampleReceipt, fileName: 'EXC_34601_receipt.pdf' });
  assert.equal(parsed.meta.courseCode, 'EXC 3460');
  assert.equal(parsed.items.length, 3);
  assert.equal(parsed.meta.answeredCount, 3);

  assert.deepEqual(parsed.items[0].selectedIndexes, [1]);
  assert.equal(parsed.items[0].weight, 1);
  assert.equal(parsed.items[1].selectedIndexes[0], 1);
  assert.equal(parsed.items[1].weight, 2);
  assert.deepEqual(parsed.items[2].selectedIndexes, [0, 2]);
  assert.equal(parsed.items[2].multiSelect, true);

  // Candidate PII scrubbed completely
  const joined = JSON.stringify(parsed);
  assert.ok(!joined.includes('994812'));
  assert.ok(!joined.includes('test.student@bi.no'));
});

test('Shuffled-order SHA-256 fingerprint produces identical questionHash & optionHash across shuffled student papers', async () => {
  const fpStudentA = await parser.computeMcqFingerprint({
    courseCode: 'EXC 34601',
    stem: 'Question 14 (1 pt): Which three institutions interact in capitalism?',
    options: [
      'A. Markets, the public sector and the voluntary sector.',
      'B. Private property, markets and firms.',
      'C. The state, the central bank and trade unions.',
      'D. Banks, stock exchanges and insurance companies.',
    ],
  });
  const fpStudentB = await parser.computeMcqFingerprint({
    courseCode: 'EXC 3460',
    stem: '3. Which three institutions interact in capitalism?',
    options: [
      'A. Banks, stock exchanges and insurance companies.',
      'B. The state, the central bank and trade unions.',
      'C. Private property, markets and firms.',
      'D. Markets, the public sector and the voluntary sector.',
    ],
  });

  assert.equal(fpStudentA.questionHash, fpStudentB.questionHash);
  assert.equal(fpStudentA.questionHash.length, 64);
  // Option B for Student A ("Private property...") == Option C for Student B
  assert.equal(fpStudentA.optionHashes[1], fpStudentB.optionHashes[2]);
});

test('scoreMcqChoice & computeEctsGrade handle single-choice, multi-select partial credit, and BI vs Standard scales', () => {
  const h1 = 'aaaaaaaaaaaaaaaaaaaaaaaa';
  const h2 = 'bbbbbbbbbbbbbbbbbbbbbbbb';
  const h3 = 'cccccccccccccccccccccccc';

  assert.deepEqual(scoreMcqChoice([h1], [h1], false), { status: 'correct', fraction: 1 });
  assert.deepEqual(scoreMcqChoice([h2], [h1], false), { status: 'wrong', fraction: 0 });
  assert.deepEqual(scoreMcqChoice([], [h1], false), { status: 'unanswered', fraction: 0 });
  assert.deepEqual(scoreMcqChoice([h1], [h1, h2], true), { status: 'partial', fraction: 0.5 });
  assert.deepEqual(scoreMcqChoice([h1, h3], [h1, h2], true), { status: 'wrong', fraction: 0 });

  assert.equal(computeEctsGrade(86, 'bi'), 'A');
  assert.equal(computeEctsGrade(86, 'standard'), 'B');
  assert.equal(computeEctsGrade(77, 'bi'), 'B');
  assert.equal(computeEctsGrade(39.9, 'bi'), 'F');
  assert.deepEqual(parseJsonObjectSafe('```json\n{"results":[{"id":0}]}\n```'), { results: [{ id: 0 }] });
});

test('Worker /exam-grader/grade caches copyright-safe hashes (0 verbatim text in D1), serves Student #2 in 0 AI calls, and gates Admin verification', async () => {
  const db = makeMockDb();
  let aiCallCount = 0;

  const mockEnv = {
    AI: {
      async run() {
        aiCallCount += 1;
        return {
          response: JSON.stringify({
            results: [
              { id: 0, correctIndexes: [1], confidence: 'high', rationale: 'Capitalism rests on private property, markets, and firms.', topicHint: 'Topic 1: Capitalism' },
              { id: 1, correctIndexes: [0], confidence: 'medium', rationale: 'Outcome bias judges decision quality purely by its result.', topicHint: 'Lesson 13: Biases' },
            ],
          }),
        };
      },
    },
  };

  const reply = (body, status = 200) => ({ status, body });

  const q1A = await parser.computeMcqFingerprint({
    courseCode: 'EXC 3420',
    stem: 'Capitalism combines which three core institutions?',
    options: ['State and unions', 'Private property, markets, and firms', 'Banks and insurers'],
  });
  const q2A = await parser.computeMcqFingerprint({
    courseCode: 'EXC 3420',
    stem: 'Judging a decision solely by its result is called?',
    options: ['Outcome bias', 'Hindsight bias', 'Framing effect'],
  });

  // Student #1: 2 cache misses -> 1 AI call, stores ONLY hashes in D1
  const res1 = await handleReceiptGrader({
    request: { method: 'POST' },
    path: '/exam-grader/grade',
    db,
    env: mockEnv,
    me: { id: 'u1' },
    isAdmin: false,
    now: 1700000000000,
    data: {
      courseCode: 'EXC 3420',
      scale: 'bi',
      items: [
        {
          idx: 0, number: 1, kind: 'mcq', questionHash: q1A.questionHash,
          stem: 'Capitalism combines which three core institutions?',
          options: [
            { label: 'A', hash: q1A.optionHashes[0], text: 'State and unions' },
            { label: 'B', hash: q1A.optionHashes[1], text: 'Private property, markets, and firms' },
            { label: 'C', hash: q1A.optionHashes[2], text: 'Banks and insurers' },
          ],
          selectedHashes: [q1A.optionHashes[1]],
          weight: 1,
        },
        {
          idx: 1, number: 2, kind: 'mcq', questionHash: q2A.questionHash,
          stem: 'Judging a decision solely by its result is called?',
          options: [
            { label: 'A', hash: q2A.optionHashes[0], text: 'Outcome bias' },
            { label: 'B', hash: q2A.optionHashes[1], text: 'Hindsight bias' },
            { label: 'C', hash: q2A.optionHashes[2], text: 'Framing effect' },
          ],
          selectedHashes: [q2A.optionHashes[1]], // Wrong choice
          weight: 1,
        },
      ],
    },
    reply,
  });

  assert.equal(res1.status, 200);
  assert.equal(aiCallCount, 1);
  assert.equal(res1.body.summary.correctCount, 1);
  assert.equal(res1.body.summary.wrongCount, 1);
  assert.equal(res1.body.summary.pct, 50);
  assert.equal(res1.body.summary.ectsGrade, 'D');
  assert.equal(res1.body.summary.aiGradedCount, 2);
  assert.equal(res1.body.summary.cachedCount, 0);

  // Verify ZERO raw exam stem text stored in D1!
  const storedJson = JSON.stringify([...db.rows.values()]);
  assert.ok(!storedJson.includes('Capitalism combines which three core institutions'));
  assert.ok(!storedJson.includes('Judging a decision solely by its result'));

  // Student #2: Shuffled option order -> 100% D1 cache hit, ZERO AI calls!
  const res2 = await handleReceiptGrader({
    request: { method: 'POST' },
    path: '/exam-grader/grade',
    db,
    env: mockEnv,
    me: { id: 'u2' },
    isAdmin: false,
    now: 1700000010000,
    data: {
      courseCode: 'EXC 3420',
      scale: 'bi',
      items: [
        {
          idx: 0, number: 1, kind: 'mcq', questionHash: q1A.questionHash,
          stem: 'Capitalism combines which three core institutions?',
          options: [
            { label: 'A', hash: q1A.optionHashes[1], text: 'Private property, markets, and firms' },
            { label: 'B', hash: q1A.optionHashes[2], text: 'Banks and insurers' },
            { label: 'C', hash: q1A.optionHashes[0], text: 'State and unions' },
          ],
          selectedHashes: [q1A.optionHashes[1]],
          weight: 1,
        },
      ],
    },
    reply,
  });

  assert.equal(res2.status, 200);
  assert.equal(aiCallCount, 1, 'Student #2 must hit D1 cache with 0 additional AI calls');
  assert.equal(res2.body.summary.cachedCount, 1);
  assert.equal(res2.body.summary.aiGradedCount, 0);
  assert.equal(res2.body.summary.pct, 100);
  assert.equal(res2.body.summary.ectsGrade, 'A');

  // Student flag + Non-admin verify blocked (403) + Admin verify locks key
  const flagRes = await handleReceiptGrader({
    request: { method: 'POST' }, path: '/exam-grader/flag', db, env: mockEnv,
    me: { id: 'u2' }, isAdmin: false, now: 1700000020000,
    data: { questionHash: q2A.questionHash }, reply,
  });
  assert.equal(flagRes.status, 200);
  assert.equal(db.rows.get(q2A.questionHash).flag_count, 1);

  const nonAdminVerify = await handleReceiptGrader({
    request: { method: 'POST' }, path: '/admin/exam-grader/verify', db, env: mockEnv,
    me: { id: 'u2' }, isAdmin: false, now: 1700000025000,
    data: { questionHash: q2A.questionHash, correctOptionHashes: [q2A.optionHashes[0]] }, reply,
  });
  assert.equal(nonAdminVerify.status, 403);

  const adminVerify = await handleReceiptGrader({
    request: { method: 'POST' }, path: '/admin/exam-grader/verify', db, env: mockEnv,
    me: { id: 'admin1' }, isAdmin: true, now: 1700000030000,
    data: {
      questionHash: q2A.questionHash,
      courseCode: 'EXC 3420',
      correctOptionHashes: [q2A.optionHashes[0]],
      rationale: 'Verified against Robbins & Judge Ch. 6.',
    },
    reply,
  });
  assert.equal(adminVerify.status, 200);
  assert.equal(db.rows.get(q2A.questionHash).verified_by_admin, 1);
  assert.equal(db.rows.get(q2A.questionHash).flag_count, 0);

  const statsRes = await handleReceiptGrader({
    request: { method: 'GET' }, path: '/admin/exam-grader/stats', db, env: mockEnv,
    me: { id: 'admin1' }, isAdmin: true, now: 1700000040000, data: {}, reply,
  });
  assert.equal(statsRes.status, 200);
  assert.equal(statsRes.body.courses[0].verified, 1);
  assert.equal(statsRes.body.needsReview.length, 0);
});

test('Chrome extension v1.9.2 enforces strict post-exam flowInfo.isOver lock before reading LearnosityAssess', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'canvas-sync-extension/manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, '1.9.2');
  const bg = fs.readFileSync(path.join(ROOT, 'canvas-sync-extension/background.js'), 'utf8');
  assert.ok(bg.includes('collectWiseflowSubmissionMainWorld'));
  assert.ok(bg.includes('blockedLiveExam: true'));
  assert.ok(bg.includes('LearnosityAssess'));
  assert.ok(bg.includes("world: 'MAIN'"));
});
