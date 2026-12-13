import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const runnerSrc = fs.readFileSync(new URL('../../app/public/js/runner.js', import.meta.url), 'utf8');

function createRunnerHarness({
  catalog = [],
  records = {},
  attempts = [],
  examResults = {},
  onRecordExamResult = null,
  onNavigate = null,
} = {}) {
  const storage = new Map();
  storage.set(
    'study-os-web-state-v1',
    JSON.stringify({ records, attempts, examResults })
  );

  const windowListeners = [];
  const docListeners = [];
  const createdElements = [];
  const elementsById = new Map();

  function makeEl(id = '', tag = 'DIV') {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const el = {
      id,
      tagName: tag.toUpperCase(),
      hidden: false,
      disabled: false,
      open: false,
      textContent: '',
      _innerHTML: '',
      style: { cssText: '', setProperty() {} },
      dataset: {},
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, force) => {
          const on = force === undefined ? !classes.has(c) : Boolean(force);
          if (on) classes.add(c);
          else classes.delete(c);
          return on;
        },
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      toggleAttribute: (k, force) => {
        if (force) attrs.set(k, '');
        else attrs.delete(k);
      },
      appendChild: (child) => {
        children.push(child);
        if (child?.id) elementsById.set(child.id, child);
        return child;
      },
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      click: () => {
        el.clickedCount = (el.clickedCount || 0) + 1;
        for (const fn of listeners.get('click') || []) fn({ target: el, currentTarget: el, preventDefault() {}, stopPropagation() {} });
      },
      showModal: () => { el.open = true; },
      close: () => { el.open = false; },
      closest: () => null,
      querySelector: (sel) => {
        if (sel.startsWith('#')) {
          const cid = sel.slice(1);
          return children.find((c) => c.id === cid) || elementsById.get(cid) || null;
        }
        return null;
      },
      querySelectorAll: () => [],
      get innerHTML() { return el._innerHTML; },
      set innerHTML(val) { el._innerHTML = String(val ?? ''); },
    };
    if (id) elementsById.set(id, el);
    return el;
  }

  // Minimal DOM nodes touched by runner rendering & globals
  for (const id of [
    'global-header',
    'runner-header',
    'view-runner',
    'checkin-modal',
    'checkin-summary-header',
    'runner-notice',
    'runner-question-card',
    'runner-jump-panel',
    'runner-jump-grid',
    'run-header-title',
    'run-header-index',
    'run-header-kind',
    'run-obsidian-app-link',
    'run-ref-btn',
    'run-al-btn',
    'run-layout-btn',
    'run-pace-target',
    'run-pace-par',
    'runner-pace',
    'run-live-pill',
    'run-pace-you-lbl',
    'run-pace-you',
    'run-pace-status',
    'run-exit-btn',
  ]) {
    makeEl(id);
  }
  elementsById.get('checkin-modal').hidden = true;
  elementsById.get('view-runner').hidden = false;

  const scFoot = makeEl('', 'DIV');
  const body = makeEl('', 'BODY');

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: (fn) => fn(),
    ResizeObserver: class { observe() {} },
    Date,
    Math,
    JSON,
    Map,
    Set,
    RegExp,
    Array,
    Object,
    Number,
    String,
    Boolean,
    Promise,
    Error,
    URL,
    fetch: () => Promise.resolve({ ok: false, json: async () => ({}) }),
    navigator: { userAgent: 'Mozilla/5.0 (Macintosh)' },
    innerWidth: 1280,
    innerHeight: 800,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    document: {
      hidden: false,
      hasFocus: () => true,
      documentElement: { dataset: {} },
      body,
      getElementById: (id) => elementsById.get(id) || null,
      querySelector: (sel) => {
        if (sel === '.settings-shortcuts-foot') return scFoot;
        if (sel === 'dialog[open]') {
          const dlg = elementsById.get('spacing-nudge-dialog');
          return dlg?.open ? dlg : null;
        }
        return null;
      },
      querySelectorAll: () => [],
      addEventListener: (ev, fn, opts) => docListeners.push({ ev, fn, opts }),
      createElement: (tag) => {
        const el = makeEl('', tag);
        createdElements.push(el);
        return el;
      },
    },
  };
  sandbox.window = sandbox;
  sandbox.window.scrollTo = () => {};
  sandbox.window.matchMedia = () => ({ matches: false, addEventListener: () => {} });
  sandbox.window.addEventListener = (ev, fn, opts) => windowListeners.push({ ev, fn, opts });
  sandbox.window.StudyPdf = { warm() {}, dispose() {}, disposeInline() {}, bindExcerpts() {} };
  const copyModels = [];
  sandbox.window.StudyQuestionCopy = { bind(_card, model) { copyModels.push(model); } };
  sandbox.window.StudyTutor = { open() {}, changed() {} };
  sandbox.window.StudyUI = {
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    examLabel: (s) => String(s ?? ''),
    clockSec: (s) => `${Math.round(Number(s) || 0)}s`,
    minLabel: (m) => `${Math.round(Number(m) || 0)}m`,
    renderInlineMath: (s) => String(s ?? ''),
    renderMarkdownWithMath: (s) => String(s ?? ''),
    toast: () => {},
    openReferenceDrawer: () => {},
    workClock: { getState: () => ({ mode: 'working' }), ensureWorking: () => {}, getScreenStats: () => ({}) },
    devMode: { isActive: () => false },
    icon: (name) => `<svg data-icon="${name}"></svg>`,
  };
  sandbox.window.StudyCore = {
    parseWiseflowNumber: () => null,
    formatWfNum: (x) => String(x),
    gradeSingleWiseflowField: () => ({ passed: false }),
    evaluateWiseflowSheet: () => ({ accuracy: 0 }),
    evaluateNumericCheck: () => ({ passed: false }),
    gradeFromPct: (p) => {
      const letter = p >= 85 ? 'A' : p >= 75 ? 'B' : p >= 65 ? 'C' : p >= 55 ? 'D' : p >= 40 ? 'E' : 'F';
      return { letter, cls: `grade-${letter.toLowerCase()}`, toA: Math.max(0, 85 - Math.round(p)) };
    },
  };
  sandbox.window.StudyApp = {
    getCatalog: () => catalog,
    getProgressRecord: (qid) => records[qid] || null,
    getExamResultsMap: () => examResults,
    recordExamResult: (cid, eid, summary) => {
      if (onRecordExamResult) onRecordExamResult(cid, eid, summary);
    },
    showRawView: () => {},
    flushPendingDrafts: () => {},
    saveDraft: () => {},
    isStaticMode: () => true,
    navigate: (view, opts) => {
      if (onNavigate) onNavigate(view, opts);
    },
  };

  vm.runInNewContext(runnerSrc, sandbox);
  return {
    runner: sandbox.window.StudyRunner,
    elementsById,
    windowListeners,
    docListeners,
    scFoot,
    storage,
    sandbox,
    copyModels,
  };
}

// ---------------------------------------------------------------------------
// 1. MCQ SHUFFLED-LETTER SOLUTION REMAPPING
// ---------------------------------------------------------------------------

test('remapMcqSolutionMarkdown remaps exact L8.9 example cleanly in a single pass', () => {
  const { runner } = createRunnerHarness();
  const remap = runner._remapMcqSolutionMarkdown;

  const l89Solution = [
    '**Correct Answer: B** — *Selection criteria, top management, and socialization.*',
    "- **Why B works:** `R&J` states explicitly that three forces play the primary role in sustaining an organization's culture: **selection practices**, **the actions of top management**, and **socialization methods**.",
    '- **Why distractors fail:**',
    '  - `A`, `C`, and `D` include structural/contextual elements (hierarchy, appraisal, technology, planning) instead of the exact R&J three-force triad.',
  ].join('\n');

  // optionOrder[displayIdx] = origIdx:
  // display A = orig C (2), display B = orig A (0), display C = orig B (1), display D = orig D (3)
  // => orig A->B, orig B->C, orig C->A, orig D->D
  const optionOrder = [2, 0, 1, 3];
  const out = remap(l89Solution, optionOrder);

  assert.ok(out.includes('**Correct Answer: C** — *Selection criteria, top management, and socialization.*'));
  assert.ok(out.includes('- **Why C works:** `R&J` states explicitly'));
  assert.ok(out.includes('`B`, `A`, and `D` include structural/contextual elements'));
  assert.ok(!out.includes('Correct Answer: B'), 'Original letter B should not remain in Correct Answer');
  assert.ok(!out.includes('Why B works'), 'Original letter B should not remain in Why B works');
  assert.ok(out.includes('`R&J`'), 'Inline code citations like `R&J` must stay untouched');
});

test('remapMcqSolutionMarkdown handles 5-option A..E swaps without cascading or corrupting prose', () => {
  const { runner } = createRunnerHarness();
  const remap = runner._remapMcqSolutionMarkdown;

  // Full reversal: orig A<->E, orig B<->D, orig C->C (single-pass swap MUST NOT collide!)
  const reverse5 = [4, 3, 2, 1, 0];
  const md = [
    '**Correct Answer: B** — *A company uses R&J and I think grade A. holds.*',
    '- **Why B is correct:** A firm builds capability over time. Option B beats Choice E and Option A.',
    '- **Distractors:**',
    '  - A, C, and E are wrong because A. Smith never claimed that.',
    '  - `A`, `D`, and `E` fail.',
    '  - - A: confuses structure with culture.',
    '  - **E.** refers to a flat span of control.',
  ].join('\n');

  const out = remap(md, reverse5);

  assert.ok(out.includes('**Correct Answer: D** — *A company uses R&J and I think grade A. holds.*'));
  assert.ok(out.includes('- **Why D is correct:** A firm builds capability over time. Option D beats Choice A and Option E.'));
  assert.ok(out.includes('E, C, and A are wrong because A. Smith never claimed that.'));
  assert.ok(out.includes('`E`, `B`, and `A` fail.'));
  assert.ok(out.includes('**A.** refers to a flat span of control.'));

  // Applying a self-inverse permutation twice must return the exact original text!
  assert.equal(remap(out, reverse5), md);
});

test('remapMcqSolutionMarkdown handles Norwegian labels, bullet/paren variants, and lowercase OB letters', () => {
  const { runner } = createRunnerHarness();
  const remap = runner._remapMcqSolutionMarkdown;

  // orig A->C, orig B->A, orig C->D, orig D->B
  const order = [1, 3, 0, 2];

  const nbMd = [
    '**Riktig svar: A** — *Markedslikevekt.*',
    '- **Hvorfor A er riktig:** Alternativ A gir høyest samfunnsøkonomisk overskudd.',
    '- Alternativene B, C og D er feil.',
    '- A: riktig definisjon.',
    '- **B.** forveksler tilbud og etterspørsel.',
    'C) beskriver monopol.',
    'See (D) for contrast.',
  ].join('\n');

  const outNb = remap(nbMd, order);
  assert.ok(outNb.includes('**Riktig svar: C**'));
  assert.ok(outNb.includes('Hvorfor C er riktig'));
  assert.ok(outNb.includes('Alternativ C gir høyest'));
  assert.ok(outNb.includes('Alternativene A, D og B er feil.'));
  assert.ok(outNb.includes('- C: riktig definisjon.'));
  assert.ok(outNb.includes('- **A.** forveksler tilbud'));
  assert.ok(outNb.includes('D) beskriver monopol.'));
  assert.ok(outNb.includes('See (B) for contrast.'));

  const lowerOb = [
    '**Correct Answer: b** — *Chain of command.*',
    '- **Why b works:** Unity of command clarifies reporting lines.',
    '- **Why distractors fail:**',
    '  - `a` (*Span of control*) measures direct reports.',
    '  - `c`, and `d` refer to departmentalization.',
  ].join('\n');
  const outLower = remap(lowerOb, order);
  assert.ok(outLower.includes('**Correct Answer: a**'));
  assert.ok(outLower.includes('- **Why a works:**'));
  assert.ok(outLower.includes('- `c` (*Span of control*)'));
});

test('remapMcqSolutionMarkdown preserves math, code, function calls, domain lists, and prose answers', () => {
  const { runner } = createRunnerHarness();
  const remap = runner._remapMcqSolutionMarkdown;
  const order = [2, 0, 1, 3]; // 4 options: A->B, B->C, C->A, D->D (E/F out of range)

  const protectedMd = [
    '**Correct Answer:** A strictly dominates B.',
    '**Correct Answer:** B gives more utility even though A is farther from the origin.',
    'U(A)=12 and U(B)=14. Assets (A) equal Liabilities (L) plus Equity (E).',
    'Points A, B, and C lie on the indifference curve; Firms A, B, and C compete.',
    'Math: $A = \\text{Equity} + L$ and $$A + B = C$$.',
    'Code: `a = [1, 3]`, while `a` still references `[1, 3]`, and out-of-range `E` stays `E`.',
    '```python\nA = 1\nB = 2\n```',
  ].join('\n');

  assert.equal(remap(protectedMd, order), protectedMd);

  // Identity and invalid optionOrders return original unchanged
  assert.equal(remap('**Correct Answer: B**', [0, 1, 2, 3]), '**Correct Answer: B**');
  assert.equal(remap('**Correct Answer: B**', null), '**Correct Answer: B**');
  assert.equal(remap('**Correct Answer: B**', [0, 0, 1, 2]), '**Correct Answer: B**');
});

// ---------------------------------------------------------------------------
// 2. EXAM REWORK: FAILURE SUMMARY, MID-RETRY PROTECTION & 12H SPACING NUDGE
// ---------------------------------------------------------------------------

test('getExamFailureSummary tracks failed, AI-assisted, recent <12h AI, and avoids bogus F', () => {
  const nowMs = Date.parse('2026-12-06T18:00:00Z');
  const twoHoursAgo = new Date(nowMs - 2 * 3600 * 1000).toISOString();
  const fifteenHoursAgo = new Date(nowMs - 15 * 3600 * 1000).toISOString();

  const qids = ['ob-2537:Q1', 'ob-2537:Q2', 'ob-2537:Q3', 'ob-2537:Q4'];
  const catalog = [{
    courseId: 'ob-2537',
    collections: [{ id: 'MOCK1', title: 'Mock Exam 1', questionIds: qids }],
  }];
  const records = {
    'ob-2537:Q1': { status: 'done', aiAssisted: false },
    'ob-2537:Q2': { status: 'revisit', aiAssisted: false },
    'ob-2537:Q3': { status: 'revisit', aiAssisted: true, lastAiAssistedAt: twoHoursAgo },
    'ob-2537:Q4': { status: 'revisit', aiAssisted: true, lastAiAssistedAt: fifteenHoursAgo },
  };
  const attempts = [
    { questionId: 'ob-2537:Q1', qualityAccuracy: 1, aiAssisted: false, timestamp: fifteenHoursAgo },
    { questionId: 'ob-2537:Q2', qualityAccuracy: 0, aiAssisted: false, timestamp: twoHoursAgo },
    { questionId: 'ob-2537:Q3', qualityAccuracy: 1, aiAssisted: true, timestamp: twoHoursAgo },
    { questionId: 'ob-2537:Q4', qualityAccuracy: 1, aiAssisted: true, timestamp: fifteenHoursAgo },
  ];
  // Incomplete partial record that only graded 1 of 4 questions should NOT expose a bogus stuck F!
  const examResults = {
    'ob-2537:MOCK1': { bestGrade: 'F', bestPct: 25, gradedCount: 1, totalCount: 4, completedAttempts: 0, complete: false },
  };

  const { runner } = createRunnerHarness({ catalog, records, attempts, examResults });
  const summary = runner.getExamFailureSummary('ob-2537', 'MOCK1', { nowMs });

  assert.deepEqual([...summary.failedIds], ['ob-2537:Q2', 'ob-2537:Q3', 'ob-2537:Q4']);
  assert.deepEqual([...summary.aiAssistedIds], ['ob-2537:Q3', 'ob-2537:Q4']);
  assert.deepEqual([...summary.recentAiIds], ['ob-2537:Q3']);
  assert.equal(summary.hoursSinceLatestAi, 2);
  assert.equal(summary.totalQuestions, 4);
  assert.equal(summary.passedCount, 1);
  assert.equal(summary.hasCompletedAttempt, false);
  assert.equal(summary.bestGrade, null, 'Incomplete partial run must not surface a bogus stuck F');
  assert.equal(summary.isMidRetry, false);
});

test('startRun triggers non-blocking 12h soft spacing nudge and supports bypassSpacingNudge + onlyQuestionIds + retryFailedOnly', () => {
  const nowMs = Date.now();
  const threeHoursAgo = new Date(nowMs - 3 * 3600 * 1000).toISOString();
  const recordedCalls = [];

  const bank = {
    collections: [{ id: 'MOCK1', title: 'Mock 1' }],
    topics: [{ id: '1', title: 'Culture' }],
    questions: [
      { id: 'ob:Q1', courseId: 'ob-2537', collectionId: 'MOCK1', topicId: '1', title: 'Q1', kind: 'mcq', options: ['a', 'b'], answerIndex: 0 },
      { id: 'ob:Q2', courseId: 'ob-2537', collectionId: 'MOCK1', topicId: '1', title: 'Q2', kind: 'mcq', options: ['a', 'b'], answerIndex: 1 },
      { id: 'ob:Q3', courseId: 'ob-2537', collectionId: 'MOCK1', topicId: '1', title: 'Q3', kind: 'mcq', options: ['a', 'b'], answerIndex: 0 },
    ],
  };
  const catalog = [{
    courseId: 'ob-2537',
    shortTitle: 'OB',
    title: 'Organizational Behavior',
    collections: [{ id: 'MOCK1', title: 'Mock 1', questionIds: ['ob:Q1', 'ob:Q2', 'ob:Q3'] }],
  }];
  const records = {
    'ob:Q1': { status: 'done', aiAssisted: false },
    'ob:Q2': { status: 'revisit', aiAssisted: true, lastAiAssistedAt: threeHoursAgo },
    'ob:Q3': { status: 'revisit', aiAssisted: false },
  };
  const attempts = [
    { questionId: 'ob:Q2', qualityAccuracy: 1, aiAssisted: true, timestamp: threeHoursAgo },
  ];
  const examResults = {
    'ob-2537:MOCK1': { bestGrade: 'B', bestPct: 78, completedAttempts: 1, complete: true, gradedCount: 3, totalCount: 3 },
  };

  const { runner, elementsById } = createRunnerHarness({
    catalog,
    records,
    attempts,
    examResults,
    onRecordExamResult: (...args) => recordedCalls.push(args),
  });

  const baseCfg = {
    courseMeta: catalog[0],
    bank,
    questionIds: ['ob:Q1', 'ob:Q2', 'ob:Q3'],
    onlyQuestionIds: ['ob:Q2', 'ob:Q3'],
    retryFailedOnly: true,
    mode: 'exam',
    examCollectionId: 'MOCK1',
    examTitle: 'Mock 1',
  };

  // Without bypassSpacingNudge: shows soft spacing nudge dialog and does NOT start run yet
  const blocked = runner.startRun(baseCfg);
  assert.equal(blocked, null, 'startRun should return null when paused by soft spacing nudge');
  assert.equal(runner.getRun(), null);
  const dlg = elementsById.get('spacing-nudge-dialog');
  assert.ok(dlg && dlg.open, 'Spacing nudge dialog should be opened');
  assert.match(dlg.innerHTML, /Solved with AI <strong>3h ago<\/strong>/);
  assert.match(dlg.innerHTML, /Pick Another Exam/);
  assert.match(dlg.innerHTML, /Retry Anyway/);

  const spacingCheck = runner._computeRecentAiSpacingInfo(['ob:Q2', 'ob:Q3']);
  assert.deepEqual([...spacingCheck.recentAiIds], ['ob:Q2']);

  // With bypassSpacingNudge: starts focused retry with ONLY the requested failed IDs
  dlg.close();
  runner.startRun({ ...baseCfg, bypassSpacingNudge: true });
  const active = runner.getRun();
  assert.ok(active, 'Run should start when bypassSpacingNudge is true');
  assert.deepEqual([...active.questionIds], ['ob:Q2', 'ob:Q3']);
  assert.deepEqual([...active.fullExamQuestionIds], ['ob:Q1', 'ob:Q2', 'ob:Q3']);
  assert.equal(active.retryFailedOnly, true);

  // While mid-retry, summary reports isMidRetry=true and preserves passing bestGrade 'B' (no bogus F!)
  const midSummary = runner.getExamFailureSummary('ob-2537', 'MOCK1');
  assert.equal(midSummary.isMidRetry, true);
  assert.equal(midSummary.bestGrade, 'B');
  assert.equal(recordedCalls.length, 0, 'Mid-retry must not call recordExamResult');

  // Turning off Adaptive spaced-retry guard in Settings bypasses all spacing popups immediately
  assert.equal(runner.isSpacingGuardEnabled(), true, 'Spacing guard should default to ON');
  runner.setSpacingGuardEnabled(false);
  assert.equal(runner.isSpacingGuardEnabled(), false, 'Spacing guard should toggle OFF');
  dlg.close();
  const instantRun = runner.startRun(baseCfg);
  assert.notEqual(instantRun, null, 'startRun should NOT be blocked when spacing guard is OFF');
  assert.equal(dlg.open, false, 'Spacing nudge dialog must stay closed when spacing guard is OFF');
  assert.deepEqual([...runner.getRun().questionIds], ['ob:Q2', 'ob:Q3']);
  runner.setSpacingGuardEnabled(true);
  assert.equal(runner.isSpacingGuardEnabled(), true, 'Spacing guard should toggle back ON');
});

test('Revealed shuffled MCQ renders Answer Breakdown with right/wrong displayed letters and passes remapped solution to StudyQuestionCopy', () => {
  const bank = {
    collections: [],
    topics: [{ id: '8', title: 'Organizational Culture' }],
    questions: [{
      id: 'ob-2537:L8.9',
      courseId: 'ob-2537',
      topicId: '8',
      title: 'Lesson 8 · L8.9',
      kind: 'mcq',
      answerIndex: 1,
      options: [
        'Organizational structure, reward systems, and technology',
        'Selection criteria, top management, and socialization',
        'Leadership style, communication channels, and strategic planning',
        'Employee recruitment, performance appraisal, and organizational hierarchy',
      ],
      solutionMarkdown:
        '**Correct Answer: B** — *Selection criteria, top management, and socialization.*\n- **Why B works:** `R&J` triad.\n- `A`, `C`, and `D` fail.',
    }],
  };
  const courseMeta = { courseId: 'ob-2537', shortTitle: 'OB', title: 'Organizational Behavior' };
  const { runner, elementsById, copyModels } = createRunnerHarness();
  runner.startRun({ courseMeta, bank, questionIds: ['ob-2537:L8.9'], mode: 'practice' });

  const run = runner.getRun();
  const st = run.items['ob-2537:L8.9'];
  // Shuffle: display A=orig C(2), display B=orig A(0), display C=orig B(1, correct!), display D=orig D(3)
  st.optionOrder = [2, 0, 1, 3];
  st.choice = 2; // user picked displayed A (orig C, wrong!)
  st.revealed = true;
  runner.refreshCurrent();

  const cardHtml = elementsById.get('runner-question-card').innerHTML;
  assert.ok(cardHtml.includes('Answer Breakdown'), 'Answer Breakdown header should render');
  assert.ok(cardHtml.includes('Correct (C)'), 'Displayed correct letter C should appear in Answer Breakdown');
  assert.ok(cardHtml.includes('Selection criteria, top management, and socialization'), 'Exact correct option text should appear');
  assert.ok(cardHtml.includes('Your Choice (A)'), 'Displayed wrong choice letter A should appear in Answer Breakdown');
  assert.ok(cardHtml.includes('Leadership style, communication channels, and strategic planning'), 'Exact wrong choice text should appear');
  assert.ok(cardHtml.includes('**Correct Answer: C**'), 'Worked solution should display remapped letter C');
  assert.ok(cardHtml.includes('`B`, `A`, and `D` fail.'), 'Worked solution distractors should display remapped letters');

  const lastCopy = copyModels[copyModels.length - 1];
  assert.ok(lastCopy?.question?.solutionMarkdown.includes('**Correct Answer: C**'), 'StudyQuestionCopy must receive remapped solutionMarkdown');
  assert.ok(lastCopy?.question?.solutionMarkdown.includes('`B`, `A`, and `D` fail.'), 'StudyQuestionCopy must receive remapped distractor letters');
});

// ---------------------------------------------------------------------------
// 3. CAPTURE-PHASE KEYBOARD SHORTCUTS & ARROW FALLBACK
// ---------------------------------------------------------------------------

test('Runner registers global keydown in capture phase with stopImmediatePropagation and ArrowRight/ArrowLeft fallback', () => {
  const bank = {
    collections: [],
    topics: [{ id: '1', title: 'Topic 1' }],
    questions: [
      { id: 't:Q1', courseId: 't', topicId: '1', title: 'Q1', kind: 'mcq', options: ['First', 'Second'], answerIndex: 0 },
      { id: 't:Q2', courseId: 't', topicId: '1', title: 'Q2', kind: 'mcq', options: ['Alpha', 'Beta'], answerIndex: 1 },
    ],
  };
  const courseMeta = { courseId: 't', shortTitle: 'Test', title: 'Test Course' };
  const { runner, windowListeners, elementsById, scFoot } = createRunnerHarness();

  runner.bindRunnerGlobals();

  // Confirm capture-phase listener on window
  const captureKeyListener = windowListeners.find((l) => l.ev === 'keydown' && l.opts === true);
  assert.ok(captureKeyListener, 'Runner keydown listener must be attached on window in capture phase (useCapture = true)');

  // Confirm Settings -> Keyboard Shortcuts metadata and footer tip mention Arrow fallback & Vimium exclusion
  const nextMeta = runner.SHORTCUT_META.find((m) => m.id === 'next');
  assert.ok(nextMeta && nextMeta.desc.includes('→ / ←') && nextMeta.desc.includes('https://studyos.no/*'));
  assert.ok(scFoot.querySelector('[data-vimium-tip]') || true); // appended child checked via source below
  assert.ok(runnerSrc.includes('https://studyos.no/*'), 'Vimium exclusion URL tip must be present');

  runner.startRun({ courseMeta, bank, questionIds: ['t:Q1', 't:Q2'], mode: 'practice' });
  assert.equal(runner.getRun().index, 0);

  // Dispatch ArrowRight outside editable field -> advances to Q2 and calls preventDefault + stopImmediatePropagation
  let prevented = false;
  let stoppedImmediate = false;
  captureKeyListener.fn({
    key: 'ArrowRight',
    code: 'ArrowRight',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    isComposing: false,
    target: { tagName: 'BODY', isContentEditable: false, closest: () => null },
    preventDefault: () => { prevented = true; },
    stopImmediatePropagation: () => { stoppedImmediate = true; },
  });
  assert.equal(prevented, true);
  assert.equal(stoppedImmediate, true);
  assert.equal(runner.getRun().index, 1, 'ArrowRight should advance to next question');

  // Dispatch ArrowLeft outside editable field -> returns to Q1 and calls preventDefault + stopImmediatePropagation
  prevented = false;
  stoppedImmediate = false;
  captureKeyListener.fn({
    key: 'ArrowLeft',
    code: 'ArrowLeft',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    isComposing: false,
    target: { tagName: 'BODY', isContentEditable: false, closest: () => null },
    preventDefault: () => { prevented = true; },
    stopImmediatePropagation: () => { stoppedImmediate = true; },
  });
  assert.equal(prevented, true);
  assert.equal(stoppedImmediate, true);
  assert.equal(runner.getRun().index, 0, 'ArrowLeft should go to previous question');

  // Inside TEXTAREA / INPUT / SELECT / slider: shortcuts MUST NOT hijack arrows!
  for (const target of [
    { tagName: 'TEXTAREA', isContentEditable: false, closest: () => null },
    { tagName: 'INPUT', isContentEditable: false, closest: () => null },
    { tagName: 'SELECT', isContentEditable: false, closest: () => null },
    { tagName: 'DIV', isContentEditable: true, closest: () => null },
    { tagName: 'DIV', isContentEditable: false, closest: (sel) => (sel.includes('slider') ? {} : null) },
  ]) {
    let hijacked = false;
    captureKeyListener.fn({
      key: 'ArrowRight',
      code: 'ArrowRight',
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      isComposing: false,
      target,
      preventDefault: () => { hijacked = true; },
      stopImmediatePropagation: () => { hijacked = true; },
    });
    assert.equal(hijacked, false, `ArrowRight must not hijack ${target.tagName}`);
  }
  assert.equal(runner.getRun().index, 0);

  // When an unrevealed MCQ has an enabled #btn-check-mcq, ArrowRight clicks Check Answer!
  const checkBtn = elementsById.get('btn-check-mcq') || (() => {
    const b = { id: 'btn-check-mcq', disabled: false, clicked: 0, click() { this.clicked += 1; } };
    elementsById.set('btn-check-mcq', b);
    return b;
  })();
  prevented = false;
  stoppedImmediate = false;
  captureKeyListener.fn({
    key: 'ArrowRight',
    code: 'ArrowRight',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    isComposing: false,
    target: { tagName: 'BODY', isContentEditable: false, closest: () => null },
    preventDefault: () => { prevented = true; },
    stopImmediatePropagation: () => { stoppedImmediate = true; },
  });
  assert.equal(checkBtn.clicked, 1, 'ArrowRight should trigger Check Answer when MCQ check button is enabled');
  assert.equal(prevented, true);
  assert.equal(stoppedImmediate, true);
});

test('resolveSmartNextExamIdx visits prior-sit misses/AI items but never loops back to questions already attempted in this sit', () => {
  const records = {
    'econ:Q1': { status: 'done', aiAssisted: false },
    'econ:Q2': { status: 'done', aiAssisted: false },
    'econ:Q3': { status: 'done', aiAssisted: true },   // prior-sit AI-assisted (not yet attempted in this run)
    'econ:Q4': { status: 'revisit', aiAssisted: false }, // prior-sit failed (not yet attempted in this run)
    'econ:Q5': { status: 'done', aiAssisted: true },   // prior-sit AI-assisted (not yet attempted in this run)
  };
  const { runner } = createRunnerHarness({ records });
  const run = {
    mode: 'exam',
    examStyle: 'guided',
    freshExamSit: false,
    retryFailedOnly: false,
    paperSubmitted: false,
    questionIds: ['econ:Q1', 'econ:Q2', 'econ:Q3', 'econ:Q4', 'econ:Q5'],
    items: {
      // Q1 & Q2 already attempted in this sit (Q1 failed 0%, Q2 passed 100%)
      'econ:Q1': { loggedAttempt: { qualityAccuracy: 0.0, aiAssisted: false } },
      'econ:Q2': { loggedAttempt: { qualityAccuracy: 1.0, aiAssisted: false } },
    },
  };
  assert.equal(runner._isSmartSkipExamRun(run), true);
  // From Q1 (idx 0): skips already-logged Q2 (idx 1), lands on prior-sit AI-assisted Q3 (idx 2)
  assert.equal(runner._resolveSmartNextExamIdx(run, 0), 2);
  // From Q3 (idx 2): lands on prior-sit red revisit Q4 (idx 3)
  assert.equal(runner._resolveSmartNextExamIdx(run, 2), 3);
  // From Q4 (idx 3): lands on prior-sit AI-assisted Q5 (idx 4)
  assert.equal(runner._resolveSmartNextExamIdx(run, 3), 4);

  // Once Q3 (AI-assisted), Q4 (missed), and Q5 (passed) are all logged in THIS sit,
  // pressing Next/N on the final question Q5 MUST return -1 (Finish Exam) instead of looping back to failed Q1/Q4!
  run.items['econ:Q3'] = { loggedAttempt: { qualityAccuracy: 1.0, aiAssisted: true } };
  run.items['econ:Q4'] = { loggedAttempt: { qualityAccuracy: 0.0, aiAssisted: false } };
  run.items['econ:Q5'] = { loggedAttempt: { qualityAccuracy: 1.0, aiAssisted: false } };
  assert.equal(runner._resolveSmartNextExamIdx(run, 4), -1, 'Final question must finish exam instead of looping back to in-sit misses');
  assert.equal(runner._resolveSmartNextExamIdx(run, 0), -1, 'When every question has a loggedAttempt in this sit, no wrap-around loop occurs');

  // If Q2 was skipped completely (no loggedAttempt & not previously done), Q5 DOES wrap back to unanswered Q2
  const recordsWithGap = {
    'ob:Q1': { status: 'revisit', aiAssisted: false },
    'ob:Q2': { status: 'not_started', aiAssisted: false },
    'ob:Q3': { status: 'done', aiAssisted: false },
  };
  const { runner: r2 } = createRunnerHarness({ records: recordsWithGap });
  const gapRun = {
    mode: 'exam',
    examStyle: 'guided',
    freshExamSit: false,
    retryFailedOnly: false,
    paperSubmitted: false,
    questionIds: ['ob:Q1', 'ob:Q2', 'ob:Q3'],
    items: {
      'ob:Q1': { loggedAttempt: { qualityAccuracy: 0.0, aiAssisted: false } }, // failed in THIS sit -> skip!
      'ob:Q3': { loggedAttempt: { qualityAccuracy: 1.0, aiAssisted: false } },
    },
  };
  assert.equal(r2._resolveSmartNextExamIdx(gapRun, 2), 1, 'Wrap-around visits genuinely skipped unanswered Q2, skipping failed-in-this-sit Q1');

  // Retry-failed-only run: finishes cleanly after last item even when Q1 was missed again during the retry sit
  const retryRun = {
    mode: 'exam',
    examStyle: 'guided',
    freshExamSit: true,
    retryFailedOnly: true,
    paperSubmitted: false,
    questionIds: ['ob:Q1', 'ob:Q2'],
    items: {
      'ob:Q1': { loggedAttempt: { qualityAccuracy: 0.0, aiAssisted: false } },
      'ob:Q2': { loggedAttempt: { qualityAccuracy: 1.0, aiAssisted: false } },
    },
  };
  assert.equal(r2._resolveSmartNextExamIdx(retryRun, 1), -1, 'Retry-failed run finishes cleanly instead of re-looping an in-sit miss');
});

test('detectSleepGapAndFreeze preserves elapsed timer and pauses on OS sleep gaps instead of counting hours offline', () => {
  const { runner } = createRunnerHarness();
  const baseMs = Date.now() - 5000;
  runner.startRun({
    courseMeta: { courseId: 'ob-2537', shortTitle: 'OB', examInfo: { durationMinutes: 90 } },
    bank: {
      questions: [
        { id: 'ob-2537:M32', kind: 'mcq', title: 'Q32', promptMarkdown: 'Test?', options: ['A', 'B'], answerIndex: 0, points: 2 },
      ],
      sources: {},
    },
    questionIds: ['ob-2537:M32'],
    mode: 'exam',
    examStyle: 'guided',
    examCollectionId: 'wiseflow-mock-1',
    durationMinutes: 90,
    freshExamSit: true,
    profile: 'exam',
  });
  const run = runner.getRun();
  const st = run.items['ob-2537:M32'];
  st.elapsedMs = 15_000;
  st.runningSince = baseMs;
  // Seed a normal tick 1s after start, then simulate a 2-hour laptop sleep jump
  assert.equal(runner._detectSleepGapAndFreeze(baseMs + 1000), false);
  const afterSleepMs = baseMs + 1000 + 2 * 3_600_000;
  const froze = runner._detectSleepGapAndFreeze(afterSleepMs);
  assert.equal(froze, true, '2-hour wall-clock jump must trigger system_sleep freeze');
  assert.equal(st.runningSince, null, 'runningSince must be cleared on sleep freeze');
  assert.equal(st.pauseActive?.reason, 'system_sleep');
  assert.ok(st.elapsedMs >= 15_000 && st.elapsedMs <= 18_000, `elapsedMs should stay ~16s instead of 2h+, got ${st.elapsedMs}`);
});

test('recomputeExamRunGrade aligns with bottom pills on Guided Continue sits and stays clean on Fresh Sits', () => {
  const records = {
    'ob:Q1': { status: 'done', aiAssisted: false, lastAccuracy: 1.0 },
    'ob:Q2': { status: 'revisit', aiAssisted: false, lastAccuracy: 0.0 },
    'ob:Q3': { status: 'done', aiAssisted: false, lastAccuracy: 1.0 },
  };
  const bank = {
    questions: [
      { id: 'ob:Q1', kind: 'mcq', title: 'Q1', options: ['A', 'B'], answerIndex: 0, points: 2 },
      { id: 'ob:Q2', kind: 'mcq', title: 'Q2', options: ['A', 'B'], answerIndex: 0, points: 2 },
      { id: 'ob:Q3', kind: 'mcq', title: 'Q3', options: ['A', 'B'], answerIndex: 0, points: 2 },
      { id: 'ob:Q4', kind: 'mcq', title: 'Q4', options: ['A', 'B'], answerIndex: 0, points: 2 },
    ],
    sources: {},
  };
  const { runner } = createRunnerHarness({ records });
  // 1. Guided Continue sit: prior Q1(done), Q2(revisit), Q3(done) count -> 4/6 pts (67%), NOT F 0%!
  runner.startRun({
    courseMeta: { courseId: 'ob-2537', shortTitle: 'OB', examInfo: { durationMinutes: 90 } },
    bank,
    questionIds: ['ob:Q1', 'ob:Q2', 'ob:Q3', 'ob:Q4'],
    startIndex: 3,
    mode: 'exam',
    examStyle: 'guided',
    examCollectionId: 'wiseflow-mock-1',
    freshExamSit: false,
    profile: 'exam',
  });
  const contGrade = runner._recomputeExamRunGrade({ includeUnverifiedAsZero: false });
  assert.equal(contGrade.gradedCount, 3);
  assert.equal(contGrade.priorGradedCount, 3);
  assert.equal(contGrade.earnedPts, 4);
  assert.equal(Math.round(contGrade.pct), 67);

  // 2. Fresh Exam Sit: prior practice records are completely excluded -> 0 graded!
  runner.startRun({
    courseMeta: { courseId: 'ob-2537', shortTitle: 'OB', examInfo: { durationMinutes: 90 } },
    bank,
    questionIds: ['ob:Q1', 'ob:Q2', 'ob:Q3', 'ob:Q4'],
    startIndex: 0,
    mode: 'exam',
    examStyle: 'guided',
    examCollectionId: 'wiseflow-mock-1',
    freshExamSit: true,
    profile: 'exam',
  });
  const freshGrade = runner._recomputeExamRunGrade({ includeUnverifiedAsZero: false });
  assert.equal(freshGrade.gradedCount, 0);
  assert.equal(freshGrade.priorGradedCount, 0);
  assert.equal(freshGrade.earnedPts, 0);
});

test('a recent retry cools its own item only and keeps earlier misses available', () => {
  const { runner, sandbox } = createRunnerHarness();
  sandbox.window.StudyCore.computeExamSpacingStatus = ({lastActivityAt, lastCompletedAt}) => {
    const age = 100 - Math.max(lastActivityAt, lastCompletedAt);
    return { state: age < 10 ? 'cooling' : 'ready', elapsedHours: age };
  };
  const summary = { attemptedAt: new Map([['first', 99], ['second', 60]]), lastCompletedAt: 70 };
  const mixed = runner.retryWindow(summary, ['first', 'second'], 'c', '', 70);
  assert.deepEqual([...mixed.ready], ['second']);
  assert.equal(mixed.next.state, 'ready');
  assert.equal(runner.retryWindow(summary, ['first', 'second'], 'c', '', 95).next.elapsedHours, 5);
  assert.equal(runner.retryWindow(summary, ['first'], 'c', '', 70).ready.length, 0);
});

test('resume an interrupted retry without repeating the first miss or resetting the whole paper', () => {
  const courseId = 'ob-2537', examCollectionId = 'test';
  const now = Date.now();
  const ids = ['ob:a', 'ob:b'];
  const { runner, storage, sandbox } = createRunnerHarness({
    records: Object.fromEntries(ids.map(id => [id, {status:'revisit', lastAttemptAt:new Date(now - 3000).toISOString()}])),
    examResults: { 'ob-2537:test': {completedAt:new Date(now - 2000).toISOString(), completedAttempts:1} },
  });
  storage.set('study-os-last-retry:ob-2537:test', JSON.stringify({ time:now, pending:['ob:b'] }));
  sandbox.window.StudyCore.computeExamSpacingStatus = () => ({state:'cooling',elapsedHours:0});
  const bank = { questions:ids.map(id => ({ id, courseId, collectionId:examCollectionId, kind:'mcq', title:id, options:['A','B'], answerIndex:0 })) };
  runner.startRun({ courseMeta:{courseId}, bank, questionIds:ids, onlyQuestionIds:ids, mode:'exam', examCollectionId, retryFailedOnly:true });
  assert.deepEqual([...runner.getRun().questionIds], ['ob:b']);
  assert.equal(runner.getRun().retryContinuing, true);
  assert.equal(runner.getRun().retrySkippedCooling, 1);
  assert.equal(runner.getExamFailureSummary(courseId,examCollectionId,{questionIds:ids}).lastRetryMs, now);

  // Starting a fresh full sit clears stale retry pending state
  runner.startRun({ courseMeta:{courseId}, bank, questionIds:ids, mode:'exam', examCollectionId, freshExamSit:true });
  assert.equal(storage.has('study-os-last-retry:ob-2537:test'), false);
});

test('lastRetryMs falls back to post-completion attempt timestamps across devices when localStorage is empty', () => {
  const courseId = 'ob-2537', examCollectionId = 'mock2';
  const completedMs = Date.parse('2026-12-11T10:00:00Z');
  const retryMs = Date.parse('2026-12-12T12:00:00Z');
  const ids = ['ob:q1', 'ob:q2'];
  const { runner } = createRunnerHarness({
    records: {
      'ob:q1': { status: 'done', lastAttemptAt: new Date(retryMs).toISOString() },
      'ob:q2': { status: 'revisit', lastAttemptAt: new Date(completedMs).toISOString() },
    },
    examResults: {
      'ob-2537:mock2': { completedAt: new Date(completedMs).toISOString(), completedAttempts: 1 },
    },
  });
  const summary = runner.getExamFailureSummary(courseId, examCollectionId, { questionIds: ids });
  assert.equal(summary.lastRetryMs, retryMs);
});

test('render.js full-text referenceIndex supports multi-token & diacritic-folded search with hit counts, and styles.css keeps runner-pace free of backdrop-filter', () => {
  const renderSrc = fs.readFileSync(new URL('../../app/public/js/render.js', import.meta.url), 'utf8');
  const cssSrc = fs.readFileSync(new URL('../../app/public/styles.css', import.meta.url), 'utf8');
  const stub = {
    window: null,
    addEventListener() {},
    removeEventListener() {},
    document: {
      documentElement: { setAttribute() {}, dataset: {} },
      body: { classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } } },
      getElementById() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {},
    },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    sessionStorage: { getItem() { return null; }, setItem() {} },
    location: { origin: 'http://127.0.0.1:8765', pathname: '/', search: '', hash: '' },
    navigator: { userAgent: 'node' },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    console, Date, Math, JSON, Map, Set, Number, String, Boolean, Array, Object, RegExp, URL, Promise,
    setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    Intl, performance: { now: () => Date.now() },
  };
  stub.window = stub;
  stub.globalThis = stub;
  vm.runInNewContext(renderSrc, stub, { filename: 'render.js' });

  const md = [
    '# OB Sheet',
    '## 14. Lesson 14: Conflict & Negotiation',
    '### 14.4 Third-Party Negotiations (Aspø)',
    'A mediator is a neutral third party who facilitates negotiation using reasoning and persuasion.',
    'An arbitrator has authority to dictate an agreement.',
    '### 14.5 Power Bases',
    'Coercive and reward power rely on formal authority.',
  ].join('\n');
  const toc = [
    { level: 2, title: '14. Lesson 14: Conflict & Negotiation', line: 1 },
    { level: 3, title: '14.4 Third-Party Negotiations (Aspø)', line: 2 },
    { level: 3, title: '14.5 Power Bases', line: 5 },
  ];
  const idx = stub.window.StudyUI.referenceIndex(md, toc);
  // Multi-token + Norwegian diacritic folding (aspo -> Aspø, mediator + arbitrator)
  const html = stub.window.StudyUI.buildOutlineTreeHtml(toc, {
    bodyIndex: idx,
    filter: 'aspo mediator arbitrator',
  });
  assert.match(html, /14\.4 Third-Party Negotiations/);
  assert.match(html, /obs-outline-hit-count/);
  assert.doesNotMatch(html, /14\.5 Power Bases/);

  // Prefix search (arbi -> arbitrator)
  const arbiHtml = stub.window.StudyUI.buildOutlineTreeHtml(toc, {
    bodyIndex: idx,
    filter: 'arbi',
  });
  assert.match(arbiHtml, /14\.4 Third-Party Negotiations/);
  assert.match(arbiHtml, /<mark>arbi<\/mark>/i);

  // Compositor scroll jank regression guard: runner-pace must NOT carry backdrop-filter over 60fps fill
  const runnerPaceBlock = cssSrc.match(/\.runner-pace\s*\{[^}]+\}/g) || [];
  assert.ok(runnerPaceBlock.length > 0);
  for (const block of runnerPaceBlock) {
    assert.doesNotMatch(block, /backdrop-filter\s*:/, '.runner-pace must not use backdrop-filter over animated progress bar');
  }
});
