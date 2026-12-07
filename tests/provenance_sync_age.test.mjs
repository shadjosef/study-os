import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function loadStudyProvenance() {
  const code = fs.readFileSync(new URL('../app/public/js/local-sources.js', import.meta.url), 'utf8');
  const ctx = {
    window: {},
    console,
    Date,
    Intl,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    JSON,
    RegExp,
    Error,
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(code, ctx);
  return ctx.window.StudyProvenance;
}

function loadFormatSyncAge() {
  const code = fs.readFileSync(new URL('../app/public/js/render.js', import.meta.url), 'utf8');
  const match = code.match(/function formatSyncAge\(rawTs, nowMs = Date\.now\(\)\) \{[\s\S]*?\n  \}/);
  assert.ok(match, 'formatSyncAge function should exist in render.js');
  const ctx = { Date, Intl, Math, Number, String };
  vm.runInNewContext(`${match[0]}\nthis.formatSyncAge = formatSyncAge;`, ctx);
  return ctx.formatSyncAge;
}

test('StudyProvenance.classifyModelTier separates flagship, non-flagship, and unlogged models', () => {
  const sp = loadStudyProvenance();
  assert.equal(sp.classifyModelTier('Gemini 4 Neon XHigh').tier, 'flagship');
  assert.equal(sp.classifyModelTier('4 Neon XHigh').isFlagship, true);
  assert.equal(sp.classifyModelTier('Gemini 4 Pro').tier, 'flagship');
  assert.equal(sp.classifyModelTier('Claude Opus 4.5').tier, 'flagship');

  assert.equal(sp.classifyModelTier('Gemini 4 Hydrogen').tier, 'standard');
  assert.equal(sp.classifyModelTier('Gemini 4 Hydrogen').isFlagship, false);
  assert.equal(sp.classifyModelTier('Hydrogen 4').tier, 'standard');
  assert.equal(sp.classifyModelTier('AI Builder + Gemini (Antigravity format)').tier, 'standard');
  assert.equal(sp.classifyModelTier('Gemini (Antigravity)').tier, 'standard');

  assert.equal(sp.classifyModelTier('LLM-generated (legacy — model unlogged)').tier, 'unlogged');
  assert.equal(sp.classifyModelTier('').tier, 'unlogged');
  assert.equal(sp.classifyModelTier('Custom Label', 'flagship').tier, 'flagship');
});

test('StudyProvenance.summarizeCollection tracks mock model and underlying mixed synthetic tasks', () => {
  const sp = loadStudyProvenance();
  const col = {
    id: 'mock-mixed',
    title: 'Mixed AI Mock',
    kind: 'mock_exam',
    generatedBy: 'Gemini 4 Neon XHigh',
  };
  const qs = [
    { id: 'q1', collectionId: 'mock-mixed', origin: 'original_exam' },
    { id: 'q2', collectionId: 'mock-mixed', origin: 'original_exam' },
    { id: 'q3', collectionId: 'mock-mixed', origin: 'mock_exam', generatedBy: 'Gemini 4 Neon XHigh', llmModelId: 'gemini-4-neon-xhigh' },
    { id: 'q4', collectionId: 'mock-mixed', origin: 'mock_exam', generatedBy: 'Gemini 4 Neon XHigh', llmModelId: 'gemini-4-neon-xhigh' },
    { id: 'q5', collectionId: 'mock-mixed', origin: 'synthetic_drill', generatedBy: 'Gemini 4 Hydrogen', llmModelId: 'gemini-4-hydrogen' },
    { id: 'q6', collectionId: 'mock-mixed', origin: 'synthetic_drill', generatedBy: 'Gemini 4 Hydrogen', llmModelId: 'gemini-4-hydrogen' },
    { id: 'q7', collectionId: 'mock-mixed', origin: 'synthetic_drill' },
  ];
  const sum = sp.summarizeCollection(col, qs);
  assert.equal(sum.synthetic, true);
  assert.equal(sum.llmModel, 'Gemini 4 Neon XHigh');
  assert.equal(sum.modelTier, 'flagship');
  assert.equal(sum.totalTasks, 7);
  assert.equal(sum.officialTasks, 2);
  assert.equal(sum.syntheticTasks, 5);
  assert.equal(sum.hasNonFlagship, true);
  assert.equal(sum.nonFlagshipCount, 3);
  assert.equal(sum.taskModels.length, 3);

  // Pure flagship mock should report hasNonFlagship = false
  const pureFlagship = sp.summarizeCollection(
    { id: 'mock-flag', kind: 'mock_exam', generatedBy: 'Gemini 4 Neon XHigh' },
    [
      { id: 'f1', collectionId: 'mock-flag', origin: 'mock_exam', generatedBy: 'Gemini 4 Neon XHigh' },
      { id: 'f2', collectionId: 'mock-flag', origin: 'mock_exam', generatedBy: 'Gemini 4 Neon XHigh' },
    ]
  );
  assert.equal(pureFlagship.hasNonFlagship, false);
  assert.equal(pureFlagship.nonFlagshipCount, 0);
});

test('StudyProvenance.auditCourse identifies non-flagship synthetic question IDs for upgrade', () => {
  const sp = loadStudyProvenance();
  const audit = sp.auditCourse({
    courseId: 'acct-2527',
    collections: [],
    questions: [
      { id: 'official-1', origin: 'original_exam' },
      { id: 'flag-1', origin: 'mock_exam', generatedBy: 'Gemini 4 Neon XHigh' },
      { id: 'std-1', origin: 'synthetic_drill', generatedBy: 'Gemini 4 Hydrogen' },
      { id: 'legacy-1', origin: 'synthetic_drill' },
    ],
  });
  assert.equal(audit.totalQuestions, 4);
  assert.equal(audit.totalSynthetic, 3);
  assert.equal(audit.flagshipCount, 1);
  assert.equal(audit.nonFlagshipCount, 2);
  assert.equal(audit.unloggedCount, 1);
  assert.deepEqual([...audit.nonFlagshipIds], ['std-1', 'legacy-1']);
});

test('StudyUI.formatSyncAge formats subtle ...h and ...d ...h sync timestamps cleanly', () => {
  const fmt = loadFormatSyncAge();
  const now = Date.UTC(2026, 11, 1, 20, 0, 0);
  assert.equal(fmt(0, now), null);
  assert.equal(fmt(null, now), null);
  assert.equal(fmt(now - 30_000, now).short, 'just now');
  assert.equal(fmt(now - 18 * 60_000, now).short, '18m ago');
  assert.equal(fmt(now - 5 * 3600_000, now).short, '5h ago');
  assert.equal(fmt(now - (2 * 24 + 5) * 3600_000, now).short, '2d 5h ago');
  assert.equal(fmt(now - 3 * 24 * 3600_000, now).short, '3d ago');
  assert.equal(fmt(now - 75 * 24 * 3600_000, now).short, '75d ago');
  assert.match(fmt(now - 5 * 3600_000, now).full, /^Last synced .+ Oslo$/);
});

test('StudyProvenance.describeReferenceSheet resolves LLM, timestamps, and grounding context for built-in, community & private sheets', () => {
  const sp = loadStudyProvenance();
  const nowMs = Date.parse('2026-12-07T18:00:00Z');

  // 1. Built-in Spring 2027 reference sheet (Gemini 4 Neon XHigh)
  const math2 = sp.describeReferenceSheet(
    { courseId: 'math2-1182', code: 'EBA 1182', title: 'Mathematics for Data Science II', file: 'eba1182-spring-starter.md', semester: 'Spring 2027', updatedAt: '2026-12-07' },
    { kind: 'builtin', markdown: '# EBA 1182\n\nSome content words here.', toc: [{ level: 2, title: '1. Integrals' }, { level: 2, title: '2. Linear Systems' }], nowMs }
  );
  assert.equal(math2.llmModel, 'Gemini 4 Neon XHigh');
  assert.equal(math2.llmModelId, 'gemini-4-neon-xhigh');
  assert.equal(math2.tierBadge, 'Flagship');
  assert.ok(math2.sources.some((s) => /dr-eriksen\.no/i.test(s)));
  assert.equal(math2.sectionCount, 2);

  // 2. Community sheet (FORK2910) with Coverage line, Canvas topics & created/updated timestamps
  const fork = sp.describeReferenceSheet(
    {
      courseKey: 'FORK2910',
      code: 'FORK2910',
      school: 'BI Oslo',
      title: 'Preliminary Course in Mathematics',
      status: 'verified',
      modelLabel: 'Study-OS Verified',
      topics: ['Graphs', 'Numbers & Symbols', 'Algebraic Expressions'],
      requestCount: 4,
      createdAt: nowMs - 6 * 3600_000,
      updatedAt: nowMs - 2 * 3600_000,
    },
    {
      kind: 'community',
      markdown: '# FORK 2910\n\n> **Coverage:** Official BI Oslo Canvas syllabus (Topics 1–12) · Bridges directly into EBA 1181.\n\n## 1. Graphs\nDetails here.',
      toc: [{ level: 2, title: '1. Graphs' }],
      nowMs,
    }
  );
  assert.equal(fork.llmModel, 'Study-OS Verified');
  assert.equal(fork.tierBadge, 'Verified');
  assert.equal(fork.showSeparateUpdated, true);
  assert.equal(fork.updatedRelative, '2h ago');
  assert.ok(fork.sources.some((s) => /Official BI Oslo Canvas syllabus/i.test(s)));
  assert.equal(fork.topics.length, 3);
  const popHtml = sp.renderSheetDetailsPopoverHtml(fork);
  assert.match(popHtml, /Generated \/ authored by/);
  assert.match(popHtml, /Context &amp; grounding sources/);
  assert.match(popHtml, /Last updated/);
  assert.match(popHtml, /Graphs/);

  // 3. Private local sheet
  const priv = sp.describeReferenceSheet(
    { id: 'priv-1', code: 'MY101', title: 'Custom Notes', modelLabel: 'Gemini 4 Hydrogen', sourceSummary: 'Uploaded PDF syllabus', createdAt: nowMs - 15 * 60_000 },
    { kind: 'private', markdown: '# Custom Notes\n\n## Intro\nHello world.', toc: [{ level: 2, title: 'Intro' }], nowMs }
  );
  assert.equal(priv.tierBadge, 'Private · Local');
  assert.equal(priv.llmModel, 'Gemini 4 Hydrogen');
  assert.equal(priv.llmModelId, 'gemini-4-hydrogen');
  assert.ok(priv.sources.includes('Uploaded PDF syllabus'));
});
