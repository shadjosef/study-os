import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const wa = require('../app/public/js/core/written_audit.js');

test('written_audit populates globalThis.StudyCore and validates queue entries', () => {
  assert.equal(globalThis.StudyCore?.writtenAudit, wa);

  // Rejects trivial drafts or missing rubrics/solutions
  assert.equal(wa.buildAuditQueueEntry({ questionId: 'q1', writtenAnswer: 'short', solution: 'sol', rubricChecks: ['Step 1'] }), null);
  assert.equal(wa.buildAuditQueueEntry({ questionId: 'q1', writtenAnswer: 'A long enough written explanation here', solution: '', rubricChecks: ['Step 1'] }), null);
  assert.equal(wa.buildAuditQueueEntry({ questionId: 'q1', writtenAnswer: 'A long enough written explanation here', solution: 'sol', rubricChecks: [] }), null);

  // Accepts short calculation/coding/outsourced subjective answers (>= 2 chars)
  const shortCalc = wa.buildAuditQueueEntry({
    questionId: 'math:q9',
    kind: 'calculation',
    writtenAnswer: 'x = 4',
    solution: 'Solve 2x = 8 -> x = 4.',
    rubricChecks: ['Set up equation', 'Solve for x = 4'],
  });
  assert.ok(shortCalc);
  assert.equal(shortCalc.kind, 'calculation');
  const shortOutsourced = wa.buildAuditQueueEntry({
    questionId: 'econ:q7',
    outsourced: true,
    writtenAnswer: 'MC=MR',
    solution: 'Profit maximization requires MC = MR.',
    rubricChecks: ['State MC = MR'],
  });
  assert.ok(shortOutsourced);
  assert.equal(shortOutsourced.outsourced, true);

  const entry = wa.buildAuditQueueEntry({
    questionId: 'econ-2522:E-THOMAS-206601-2-1',
    courseId: 'econ-2522',
    courseCode: 'EXC 3420',
    questionTitle: 'Autumn 2025 G2 · Part 2 · Q1',
    prompt: 'Explain fiscal expansion in the IS-LM model.',
    solution: 'IS shifts right, raising Y and i, crowding out private investment I.',
    rubricChecks: ['Identify IS rightward shift', 'State higher equilibrium Y and i', 'Explain crowding-out of private investment'],
    writtenAnswer: 'Government spending shifts IS right so output Y rises and interest rate i rises.',
    selfCheckedIndices: [0, 1, 2, 99, -1],
    selfAccuracy: 1.0,
    selfStatus: 'done',
  });
  assert.ok(entry);
  assert.deepEqual(entry.selfCheckedIndices, [0, 1, 2]);
  assert.equal(entry.selfStatus, 'done');
  assert.ok(entry.fingerprint.startsWith('wa_'));

  // Same normalized answer + self checks yields identical fingerprint
  const fp2 = wa.buildAuditFingerprint(
    'econ-2522:E-THOMAS-206601-2-1',
    '  Government   spending shifts IS right so output Y rises and interest rate i rises. ',
    [2, 0, 1]
  );
  assert.equal(entry.fingerprint, fp2);
});

test('packAuditBatches & buildBatchAuditPrompt stay safely inside Worker /ai/tutor limits', () => {
  const items = Array.from({ length: 6 }, (_, i) =>
    wa.buildAuditQueueEntry({
      questionId: `econ-2522:Q${i + 1}`,
      courseCode: 'EXC 3420',
      questionTitle: `Written Task ${i + 1}`,
      prompt: 'Analyze the macroeconomic shock '.repeat(12),
      solution: 'Step-by-step official solution text '.repeat(18),
      rubricChecks: ['State condition', 'Show derivation', 'Interpret intuition'],
      writtenAnswer: 'My written exam answer paragraph '.repeat(20),
      selfCheckedIndices: [0, 1, 2],
      selfAccuracy: 1.0,
      selfStatus: 'done',
    })
  );
  const batches = wa.packAuditBatches(items);
  assert.ok(batches.length >= 2, '6 large written items should split into >=2 compact batches');
  for (const batch of batches) {
    assert.ok(batch.length <= wa.DEFAULT_MAX_BATCH_ITEMS);
    const { message, context } = wa.buildBatchAuditPrompt(batch);
    assert.ok(message.length <= 1800, `message ${message.length} must stay safely under 2000-char Worker cap`);
    assert.ok(context.length <= 9200, `context ${context.length} must stay safely under 9500-char Worker cap`);
  }
});

test('parseBatchAuditResponse catches over-scoring (demotes to revisit) and under-scoring (upgrades to done)', () => {
  const overScored = wa.buildAuditQueueEntry({
    questionId: 'econ-2522:Q-OVER',
    courseCode: 'EXC 3420',
    questionTitle: 'IS-LM Crowding Out',
    solution: 'IS shifts right, Y and i increase, investment falls.',
    rubricChecks: ['Shift IS right', 'Higher Y and i', 'Crowding-out of I'],
    writtenAnswer: 'IS shifts right so GDP goes up.',
    selfCheckedIndices: [0, 1, 2],
    selfAccuracy: 1.0,
    selfStatus: 'done',
  });
  const underScored = wa.buildAuditQueueEntry({
    questionId: 'econ-2522:Q-UNDER',
    courseCode: 'EXC 3420',
    questionTitle: 'WS-PS Equilibrium',
    solution: 'Higher markup shifts PS down, lowering real wage and raising natural unemployment.',
    rubricChecks: ['Shift PS down', 'Lower real wage', 'Higher natural unemployment u_n'],
    writtenAnswer: 'Higher markup reduces the real wage W/P = 1/(1+m), shifting PS down and raising structural unemployment u_n.',
    selfCheckedIndices: [],
    selfAccuracy: 0.0,
    selfStatus: 'revisit',
  });

  const fencedReply = [
    'Here is the calibrated JSON:',
    '```json',
    JSON.stringify({
      audits: [
        {
          id: 'econ-2522:Q-OVER',
          checkedIndices: [0, 99],
          missed: [
            { index: 1, reason: 'Did not state the rise in equilibrium interest rate i.' },
            { index: 2, reason: 'Omitted crowding-out effect on private investment I.' },
          ],
          summary: 'Only 1/3 met — omitted interest rate rise and crowding out.',
        },
        {
          id: 'econ-2522:Q-UNDER',
          checkedIndices: [0, 1, 2],
          missed: [],
          summary: 'All 3/3 criteria clearly demonstrated — upgraded to Done.',
        },
      ],
    }),
    '```',
  ].join('\n');

  const res = wa.parseBatchAuditResponse(fencedReply, [overScored, underScored], {
    provider: 'hydrogen',
    modelLabel: 'Gemini 4 Hydrogen',
    auditedAt: '2026-12-07T16:50:00Z',
  });
  assert.equal(res.ok, true);
  assert.equal(res.entries.length, 2);

  const eOver = res.entries[0];
  assert.equal(eOver.verdict, 'demoted');
  assert.equal(eOver.prevStatus, 'done');
  assert.equal(eOver.newStatus, 'revisit');
  assert.deepEqual(eOver.auditedCheckedIndices, [0]);
  assert.deepEqual(eOver.removedIndices, [1, 2]);
  assert.equal(eOver.missedChecks.length, 2);
  assert.equal(eOver.missedChecks[0].index, 1);
  assert.match(eOver.missedChecks[1].reason, /crowding-out/i);

  const eUnder = res.entries[1];
  assert.equal(eUnder.verdict, 'upgraded');
  assert.equal(eUnder.prevStatus, 'revisit');
  assert.equal(eUnder.newStatus, 'done');
  assert.deepEqual(eUnder.auditedCheckedIndices, [0, 1, 2]);
  assert.deepEqual(eUnder.addedIndices, [0, 1, 2]);
  assert.equal(eUnder.missedChecks.length, 0);

  const histSummary = wa.summarizeFailedHistoryForQuestion([eOver]);
  assert.equal(histSummary.hasFailedHistory, true);
  assert.equal(histSummary.demotedCount, 1);
  assert.deepEqual(histSummary.previouslyMissedIndices, [1, 2]);
});

test('shouldTriggerAutoAudit enforces 30m study window, instant break check, blind-exam block & Hydrogen quota reserve', () => {
  const t0 = Date.parse('2026-12-07T16:00:00Z');
  const t31m = t0 + 31 * 60 * 1000;

  // Blocked in manual mode or blind exam
  assert.equal(wa.shouldTriggerAutoAudit({
    queueLength: 3, oldestQueuedAtMs: t0, lastAutoRunAtMs: 0, nowMs: t31m,
    mode: 'manual', isBreak: true, isBlindExam: false, remainingQuota: 20, hasByok: false,
  }).shouldRun, false);

  assert.equal(wa.shouldTriggerAutoAudit({
    queueLength: 3, oldestQueuedAtMs: t0, lastAutoRunAtMs: 0, nowMs: t31m,
    mode: 'auto', isBreak: false, isBlindExam: true, remainingQuota: 20, hasByok: false,
  }).shouldRun, false);

  // Protects last 2 Hydrogen turns when no BYOK key, but BYOK runs freely
  assert.equal(wa.shouldTriggerAutoAudit({
    queueLength: 3, oldestQueuedAtMs: t0, lastAutoRunAtMs: 0, nowMs: t31m,
    mode: 'auto', isBreak: true, isBlindExam: false, remainingQuota: 2, hasByok: false,
  }).reason, 'quota_reserve');

  assert.equal(wa.shouldTriggerAutoAudit({
    queueLength: 3, oldestQueuedAtMs: t0, lastAutoRunAtMs: 0, nowMs: t31m,
    mode: 'auto', isBreak: true, isBlindExam: false, remainingQuota: 0, hasByok: true,
  }).shouldRun, true);

  // Triggers immediately on break even with 1 queued item
  assert.deepEqual(wa.shouldTriggerAutoAudit({
    queueLength: 1, oldestQueuedAtMs: t31m - 60_000, lastAutoRunAtMs: t0, nowMs: t31m,
    mode: 'auto', isBreak: true, isBlindExam: false, remainingQuota: 15, hasByok: false,
  }), { shouldRun: true, reason: 'break_batch' });

  // Triggers every 30m during active study with >=2 items
  assert.deepEqual(wa.shouldTriggerAutoAudit({
    queueLength: 2, oldestQueuedAtMs: t31m - 120_000, lastAutoRunAtMs: t0, nowMs: t31m,
    mode: 'auto', isBreak: false, isBlindExam: false, remainingQuota: 15, hasByok: false,
  }), { shouldRun: true, reason: 'interval_30m' });

  // Does not spam before 30m during active study
  assert.equal(wa.shouldTriggerAutoAudit({
    queueLength: 2, oldestQueuedAtMs: t0 + 60_000, lastAutoRunAtMs: t0 + 10 * 60_000, nowMs: t0 + 25 * 60_000,
    mode: 'auto', isBreak: false, isBlindExam: false, remainingQuota: 15, hasByok: false,
  }).shouldRun, false);
});
