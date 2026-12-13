import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const REPO = path.resolve(import.meta.dirname, '../..');

function loadStudyUI() {
  const code = fs.readFileSync(path.join(REPO, 'app/public/js/render.js'), 'utf8');
  const noop = () => {};
  const makeClassList = () => {
    const set = new Set();
    return {
      add: (...c) => c.forEach((x) => set.add(x)),
      remove: (...c) => c.forEach((x) => set.delete(x)),
      contains: (x) => set.has(x),
      toggle: (x, force) => (force === undefined ? (set.has(x) ? (set.delete(x), false) : (set.add(x), true)) : (force ? (set.add(x), true) : (set.delete(x), false))),
    };
  };
  const doc = {
    documentElement: { dataset: {}, toggleAttribute: noop },
    body: { classList: makeClassList() },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: noop,
    createElement: () => ({
      style: {},
      innerHTML: '',
      content: { querySelectorAll: () => [] },
      classList: makeClassList(),
      setAttribute: noop,
      appendChild: noop,
    }),
  };
  const sandbox = {
    window: {
      matchMedia: () => ({ matches: false, addEventListener: noop }),
      addEventListener: noop,
      location: { origin: 'https://studyos.no', href: 'https://studyos.no/', pathname: '/' },
      StudyI18n: { t: (s) => s },
    },
    document: doc,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    CSS: { escape: (s) => String(s).replace(/["\\]/g, '\\$&') },
    console,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => fn(),
  };
  sandbox.window.window = sandbox.window;
  sandbox.window.document = doc;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: 'render.js' });
  return sandbox.window.StudyUI;
}

test('Report 2 (6f02d350): Runner scroll containers avoid live GPU backdrop blur and use CSS containment + passive scroll listeners', () => {
  const css = fs.readFileSync(path.join(REPO, 'app/public/styles.css'), 'utf8');
  const localSources = fs.readFileSync(path.join(REPO, 'app/public/js/local-sources.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(REPO, 'app/public/js/app.js'), 'utf8');
  const runnerJs = fs.readFileSync(path.join(REPO, 'app/public/js/runner.js'), 'utf8');

  // Verify hot scrolling chrome blocks do NOT apply blur()
  const railBlock = css.slice(css.indexOf('.runner-rail {'), css.indexOf('.runner-rail {') + 450);
  assert.doesNotMatch(railBlock, /backdrop-filter:\s*blur/i, '.runner-rail must not use live backdrop-filter blur');

  const zoomPillBlock = css.slice(css.indexOf('.ref-text-zoom-pill {'), css.indexOf('.ref-text-zoom-pill {') + 500);
  assert.doesNotMatch(zoomPillBlock, /backdrop-filter:\s*blur/i, '.ref-text-zoom-pill must not use live backdrop-filter blur');

  const refScrollBlock = css.slice(css.indexOf('.runner-pane-ref-scroll {'), css.indexOf('.runner-pane-ref-scroll {') + 350);
  assert.match(refScrollBlock, /contain:\s*layout style/i);
  assert.doesNotMatch(refScrollBlock, /will-change:\s*scroll-position/i, 'Avoid pinning huge multi-MB GPU backing textures');

  const streamSecBlock = css.slice(css.indexOf('.ref-stream-section {'), css.indexOf('.ref-stream-section {') + 120);
  assert.doesNotMatch(streamSecBlock, /content-visibility:\s*auto/i, 'Avoid scroll-reveal pauses on short Needed stream sections');

  // Passive capture scroll listeners
  assert.match(localSources, /document\.addEventListener\('scroll',[\s\S]*?\{\s*capture:\s*true,\s*passive:\s*true\s*\}/);
  assert.match(appJs, /document\.addEventListener\('scroll',[\s\S]*?\{\s*capture:\s*true,\s*passive:\s*true\s*\}/);
  // rAF-throttled scroll recorder in runner.js
  assert.match(runnerJs, /refScrollSavePending/);
});

test('Report 9 (6332c222): Reference search debouncing, memoized O(N) outline filter, ref-sources mark skip, and 500ms dirty-checked clock tick', () => {
  const renderSrc = fs.readFileSync(path.join(REPO, 'app/public/js/render.js'), 'utf8');
  const runnerSrc = fs.readFileSync(path.join(REPO, 'app/public/js/runner.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(REPO, 'app/public/js/app.js'), 'utf8');
  const refSourcesSrc = fs.readFileSync(path.join(REPO, 'app/public/js/ref-sources.js'), 'utf8');

  assert.match(renderSrc, /const filterMemo = new Map\(\);/, 'buildOutlineTreeHtml should memoize matchesFilter');
  assert.match(renderSrc, /drawerFilterTimer = setTimeout\(\(\) => renderDrawerOutline\(\), 65\)/);
  assert.match(runnerSrc, /inlineFilterTimer = setTimeout\(renderInlineOutlineFilter, 65\)/);
  assert.match(appSrc, /outlineFilterTimer = setTimeout\(applyOutlineFilter, 65\)/);
  assert.match(refSourcesSrc, /n\.tagName !== 'MARK'/);
  assert.match(runnerSrc, /pace\.dataset\.lastPaceKey === paceKey/);
  assert.doesNotMatch(runnerSrc, /setInterval\(tickLiveClocks, 250\)/);
  assert.match(runnerSrc, /setInterval\(tickLiveClocks, 500\)/);
});

test('Report 10 (e3a5139a): Flagship first-login Spotlight Tour includes O Reference guide, Voiceover + Auto-Play mode, all login triggers, and Runner O coachmark', () => {
  const tourCode = fs.readFileSync(path.join(REPO, 'app/public/js/spotlight-tour.js'), 'utf8');
  const communitySrc = fs.readFileSync(path.join(REPO, 'app/public/js/community.js'), 'utf8');
  const runnerSrc = fs.readFileSync(path.join(REPO, 'app/public/js/runner.js'), 'utf8');

  const sandbox = {
    window: {
      StudyUI: { esc: (s) => String(s ?? '') },
      StudyI18n: { getLang: () => 'en' },
    },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console,
    setTimeout,
    clearTimeout,
  };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(tourCode, sandbox, { filename: 'spotlight-tour.js' });

  const tour = sandbox.window.StudySpotlightTour;
  const steps = tour.getSteps();
  assert.equal(steps.length, 8);
  const refStep = steps.find((s) => s.id === 'reference-o');
  assert.ok(refStep, 'Tour must include dedicated Press O Reference step');
  assert.equal(refStep.visualDemo, 'runner-ref-o');
  assert.ok(refStep.shortcuts.some((sc) => sc.key === 'O' && sc.highlight));
  for (const s of steps) {
    assert.ok(typeof s.voiceScript === 'string' && s.voiceScript.length > 40, `Step ${s.id} must have a calm voiceover script`);
  }

  // Voiceover controls & Auto-play support
  assert.match(tourCode, /study-tour-voice-btn/);
  assert.match(tourCode, /study-tour-autoplay-btn/);
  assert.match(tourCode, /study-tour-speed-btn/);
  assert.match(tourCode, /pickBestSpeechVoice/);

  // All login & signup paths trigger maybeStartAfterSignup (guarded by hasSeen & desktop_auth)
  assert.match(communitySrc, /StudySpotlightTour\?\.maybeStartAfterSignup\?\.\(/);
  const triggerCount = (communitySrc.match(/(?:StudySpotlightTour\?\.maybeStartAfterSignup\?\.\(|maybeStartTour\()/g) || []).length;
  assert.ok(triggerCount >= 5, `Expected >=5 login/signup tour hooks in community.js, got ${triggerCount}`);

  // Live first-time Runner O coachmark
  assert.match(runnerSrc, /runner-ref-o-tip/);
  assert.match(runnerSrc, /study-os-ref-o-tip-v1/);
});

test('Reports 3 & 4 (70e371dd + a4199428): Reference Needed stream renders chapter hierarchy breadcrumbs, sibling concept rail, cross-chapter bridge, and Concept Map', () => {
  const ui = loadStudyUI();
  const toc = [
    { level: 2, title: '5. Lesson 5: Leadership Part 1', line: 500 },
    { level: 3, title: '5.1 Trait Theories', line: 510 },
    { level: 3, title: '5.2 Behavioral Theories', line: 540 },
    { level: 3, title: '5.5 Full-Range Leadership', line: 600 },
    { level: 3, title: '5.6 Positive Ethics-Anchored Leadership', line: 640 },
    { level: 2, title: '12. Lesson 12: Motivation', line: 1200 },
    { level: 3, title: '12.1 Self-Determination Theory', line: 1210 },
    { level: 3, title: '12.3 Expectancy Theory', line: 1260 },
  ];

  const tree = ui.buildTocChapterTree(toc);
  assert.equal(tree.length, 2);
  assert.equal(tree[0].subtopics.length, 4);

  const ctx = ui.lookupSectionHierarchy(toc, '5.5 Full-Range Leadership');
  assert.ok(ctx);
  assert.equal(ctx.chapter.title, '5. Lesson 5: Leadership Part 1');
  assert.equal(ctx.subIdx, 2);
  assert.equal(ctx.prevSibling.title, '5.2 Behavioral Theories');
  assert.equal(ctx.nextSibling.title, '5.6 Positive Ethics-Anchored Leadership');

  const html = ui.renderContinuousNeededSectionsHtml(
    [
      {
        heading: '5.5 Full-Range Leadership',
        title: '5.5 Full-Range Leadership',
        chapterHeading: '5. Lesson 5: Leadership Part 1',
        markdown: 'Bass & Avolio effectiveness x activity.',
      },
      {
        heading: '12.3 Expectancy Theory',
        title: '12.3 Expectancy Theory',
        chapterHeading: '12. Lesson 12: Motivation',
        markdown: 'Vroom E x I x V.',
      },
    ],
    {
      primaryHeading: '5.5 Full-Range Leadership',
      toc,
    }
  );

  assert.match(html, /Connects 2 chapters/, 'Should show cross-chapter bridge banner');
  assert.match(html, /ref-stream-parent-btn/, 'Should render clickable parent chapter breadcrumb');
  assert.match(html, /3\/4/, 'Should show subsection position (3/4)');
  assert.match(html, /ref-sibling-rail/, 'Should render sibling concept rail');
  assert.match(html, /ref-sibling-pill is-current/, 'Should mark active sibling');
  assert.match(html, /data-inline-open-map/, 'Should include Map trigger');

  const mapHtml = ui.renderConceptMapHtml(toc, {
    primaryHeading: '5.5 Full-Range Leadership',
    relatedHeadings: new Set(['5.5 Full-Range Leadership', '12.3 Expectancy Theory']),
  });
  assert.match(mapHtml, /Active question connects 2 chapters/);
  assert.match(mapHtml, /ref-map-card is-primary/);
  assert.match(mapHtml, /ref-map-chip is-primary/);
  assert.match(mapHtml, /ref-map-chip is-needed/);
});

test('Report 5 (d1f12efb): bindOutlineSearchKeyboard cycles visible search results with ArrowDown/ArrowUp, selects on Enter, and respects collapsed details', () => {
  const ui = loadStudyUI();
  const makeLink = (heading, { inClosedDetails = false } = {}) => {
    const cls = new Set();
    const attrs = new Map();
    let clicked = 0;
    let scrolled = 0;
    const summaryEl = { tagName: 'SUMMARY', contains: () => false };
    const closedDet = inClosedDetails ? { open: false, firstElementChild: summaryEl, parentElement: null } : null;
    return {
      heading,
      hidden: false,
      disabled: false,
      get clicked() { return clicked; },
      get scrolled() { return scrolled; },
      classList: {
        add: (c) => cls.add(c),
        remove: (c) => cls.delete(c),
        contains: (c) => cls.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: (k) => attrs.delete(k),
      closest: (sel) => (sel === 'details.obs-outline-branch' ? closedDet : null),
      scrollIntoView: () => { scrolled += 1; },
      click: () => { clicked += 1; },
    };
  };

  const linkA = makeLink('4.2 Psychological Safety');
  const linkHidden = makeLink('Hidden Child', { inClosedDetails: true });
  const linkB = makeLink('9.3 Psychological Safety & Innovation');
  const links = [linkA, linkHidden, linkB];

  const listeners = new Map();
  const inputEl = {
    value: 'psychological safety',
    addEventListener: (ev, fn) => listeners.set(ev, fn),
    removeEventListener: (ev) => listeners.delete(ev),
  };
  const treeEl = {
    contains: () => true,
    querySelectorAll: () => links,
  };

  let escaped = 0;
  ui.bindOutlineSearchKeyboard(inputEl, treeEl, { onEscape: () => { escaped += 1; } });

  // Non-empty query auto-selects first visible link
  assert.equal(linkA.classList.contains('is-kbd-active'), true);
  assert.equal(linkHidden.classList.contains('is-kbd-active'), false);

  const fire = (key) => {
    let prevented = false;
    let stopped = false;
    listeners.get('keydown')({
      key,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      preventDefault: () => { prevented = true; },
      stopPropagation: () => { stopped = true; },
    });
    return { prevented, stopped };
  };

  // ArrowDown skips collapsed hidden child and highlights linkB
  const down = fire('ArrowDown');
  assert.equal(down.prevented, true);
  assert.equal(down.stopped, true);
  assert.equal(linkA.classList.contains('is-kbd-active'), false);
  assert.equal(linkB.classList.contains('is-kbd-active'), true);
  assert.equal(linkB.scrolled, 1);

  // ArrowDown wraps back to linkA
  fire('ArrowDown');
  assert.equal(linkA.classList.contains('is-kbd-active'), true);

  // ArrowUp wraps to linkB
  fire('ArrowUp');
  assert.equal(linkB.classList.contains('is-kbd-active'), true);

  // Enter activates linkB
  fire('Enter');
  assert.equal(linkB.clicked, 1);

  // Escape calls onEscape
  fire('Escape');
  assert.equal(escaped, 1);
});

test('Report 6 (312f823e): End-of-exam modal removes subjective Focus/Energy/Start Inertia sliders and saves pure metrics', () => {
  const html = fs.readFileSync(path.join(REPO, 'app/public/index.html'), 'utf8');
  const modalStart = html.indexOf('id="checkin-modal"');
  const modalEnd = html.indexOf('id="break-modal"');
  assert.ok(modalStart > 0 && modalEnd > modalStart);
  const modalHtml = html.slice(modalStart, modalEnd);

  assert.doesNotMatch(modalHtml, /rating-pills/);
  assert.doesNotMatch(modalHtml, /startInertia/);
  assert.doesNotMatch(modalHtml, /checkin-tags/);
  assert.doesNotMatch(modalHtml, /checkin-note/);
  assert.match(modalHtml, /id="checkin-summary-header"/);
  assert.match(modalHtml, /id="checkin-save-btn"/);

  const runnerJs = fs.readFileSync(path.join(REPO, 'app/public/js/runner.js'), 'utf8');
  assert.match(runnerJs, /getElementById\('checkin-save-btn'\)\?\.addEventListener\('click',\s*\(\)\s*=>\s*finalizeSession\(false\)\)/);
});

test('Report 7 (dbb96c64): Exams view displays permitted aids + BI WISEflow dictionary guidance, and EXC 3460 reference includes English-Norwegian exam vocabulary', () => {
  const appJs = fs.readFileSync(path.join(REPO, 'app/public/js/app.js'), 'utf8');
  assert.match(appJs, /exam-aids-strip/);
  assert.match(appJs, /Dictionary rule \(WISEflow\)/);
  assert.match(appJs, /portal\.bi\.no/);

  const obRef = JSON.parse(
    fs.readFileSync(
      path.join(REPO, 'site-pack/static-data/references/exc3460-obsidian-exc3460-organizational-behavior-and-leadership.json'),
      'utf8'
    )
  );
  assert.match(obRef.markdown, /### 15\.5 High-Yield Academic English ↔ Norwegian OB Exam Vocabulary/);
  assert.match(obRef.markdown, /\*\*Coercive\*\*/);
  assert.match(obRef.markdown, /\*\*Discretionary\*\*/);
  assert.match(obRef.markdown, /\*\*Ostracism\*\*/);
  const tocEntry = obRef.toc.find((t) => t.title === '15.5 High-Yield Academic English ↔ Norwegian OB Exam Vocabulary');
  assert.ok(tocEntry, 'TOC must contain section 15.5');
  const lines = obRef.markdown.split(/\r?\n/);
  assert.equal(lines[tocEntry.line], '### 15.5 High-Yield Academic English ↔ Norwegian OB Exam Vocabulary');
});

test('Report 8 (dc336a8c): Visual Break Debrief renders SVG accuracy ring + 7d benchmark deltas + bullet bars + wave sparkline and fixes Work:Break double-counting', () => {
  const ui = loadStudyUI();
  const renderSrc = fs.readFileSync(path.join(REPO, 'app/public/js/render.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(REPO, 'app/public/js/app.js'), 'utf8');

  // Ensure double-counted (dayBreakSec + breakBankedSec) bug is gone and computeBreakStats() is used
  assert.doesNotMatch(renderSrc, /\(workState\.dayBreakSec \|\| 0\) \+ \(workState\.breakBankedSec \|\| 0\)/);
  assert.match(renderSrc, /computeBreakStats\(\)/);
  assert.match(appSrc, /getBreakBenchmark,/);

  const now = Date.now();
  const html = ui.renderBreakPerformanceHtml({
    current: {
      end: now,
      seconds: 1618,
      count: 7,
      score: 6,
      beatAi: 1,
      clean: 7,
      hints: 0,
      refs: 0,
      activeSec: 840,
      parSec: 700,
      courseCode: 'EXC 3460',
    },
    rows: [
      { end: now, seconds: 1618, count: 7, score: 6, beatAi: 1, clean: 7, hints: 0, refs: 0 },
      { end: now - 3600_000, seconds: 1848, count: 14, score: 9, beatAi: 7, clean: 13, hints: 0, refs: 1 },
      { end: now - 7200_000, seconds: 1200, count: 10, score: 7, beatAi: 4, clean: 10, hints: 0, refs: 0 },
    ],
    todayFocusMin: 61,
    todayBreakMin: 6,
    todayWaves: 4,
    benchmark: {
      last7: { count: 502, accPct: 72, beatAiPct: 42, upi: 80, avgDailyMinutes: 158 },
      today: { count: 22, accPct: 68, activeMin: 33, targetMin: 270 },
      overall: { count: 971, accPct: 75, beatAiPct: 45, upi: 81, streakDays: 5 },
    },
  });

  // Hero visual ring + 7d benchmark notch + dual deltas (vs prev and vs 7d)
  assert.match(html, /break-ring-svg is-good/);
  assert.match(html, /break-ring-bench-tick/);
  assert.match(html, /\+22% ↑ vs prev/);
  assert.match(html, /\+14% ↑ vs 7d \(72%\)/);
  assert.match(html, /Above 7d avg/);
  assert.match(html, /EXC 3460/);
  assert.match(html, /preserveAspectRatio="xMidYMid meet"/);
  assert.match(html, /break-spark-val/);

  // 100% accuracy adds is-three-digit class so text fits cleanly inside ring
  const html100 = ui.renderBreakPerformanceHtml({
    current: { end: now, seconds: 451, count: 1, score: 1, beatAi: 0, clean: 0, hints: 0, refs: 1, activeSec: 195, parSec: 55, courseCode: 'EXC 3460' },
    rows: [
      { end: now, seconds: 451, count: 1, score: 1, beatAi: 0, clean: 0, hints: 0, refs: 1 },
      { end: now - 3600_000, seconds: 600, count: 4, score: 1, beatAi: 1, clean: 4, hints: 0, refs: 0 },
    ],
    todayFocusMin: 130,
    todayBreakMin: 177,
    todayWaves: 3,
    benchmark: { last7: { count: 500, accPct: 73, beatAiPct: 43, upi: 83 }, today: { activeMin: 130, targetMin: 270 }, overall: { streakDays: 5 } },
  });
  assert.match(html100, /class="is-three-digit">100%</);
  assert.match(html100, /0\.7:1/);

  // Cross-origin telemetry deduplication: extStudySec/extDistractSec take Math.max across origins, never sum
  ui.workClock.mergeTelemetryByDevice({
    dev_desktop: { '2026-12-13': { solvingSec: 6374, breakSec: 9274, extStudySec: 13140, extDistractSec: 2100 } },
    dev_website: { '2026-12-13': { solvingSec: 1440, breakSec: 1359, extStudySec: 16350, extDistractSec: 2340 } },
  });
  const agg = ui.workClock.exportTelemetryJson().aggregatedByDay['2026-12-13'];
  assert.equal(agg.solvingSec, 6374 + 1440);
  assert.equal(agg.breakSec, 9274 + 1359);
  assert.equal(agg.extStudySec, 16350);
  assert.equal(agg.extDistractSec, 2340);

  // Wave history merges cleanly across origins & deduplicates timestamps within 5s
  ui.workClock.mergeWaveHistory([
    { end: now - 10_000, seconds: 451, count: 1, score: 1, courseCode: 'EXC 3460' },
    { end: now - 3_600_000, seconds: 1200, count: 5, score: 4, courseCode: 'EXC 3460' },
  ]);
  ui.workClock.mergeWaveHistory([
    { end: now - 12_000, seconds: 451, count: 2, score: 2, courseCode: 'EXC 3460' }, // dedup within 5s -> richer count wins
  ]);
  const waves = ui.workClock.getWaveHistory();
  assert.equal(waves.length, 2);
  assert.equal(waves[0].count, 2);

  // Extension skips self-hosts (studyos.no, localhost, 127.0.0.1) so extStudySec never double-counts Study-OS
  const extBg = fs.readFileSync(path.join(REPO, 'canvas-sync-extension/background.js'), 'utf8');
  assert.match(extBg, /if \(STUDY_OS_SELF_HOST_RE\.test\(host\)\) return;/);

  // Beat-AI bullet bar + 7d benchmark tick + Closed-Book bar
  assert.match(html, /1\/7 \(14%\)/);
  assert.match(html, /-28% ↓ vs 7d 42%/);
  assert.match(html, /break-bullet-bench/);
  assert.match(html, /100%/);

  // Exact Work:Break + 3-col strip + wave trajectory SVG sparkline + 7-day benchmark table row
  assert.match(html, /10\.2:1/);
  assert.match(html, /61m .*270m/);
  assert.match(html, /break-spark-svg/);
  assert.match(html, /break-spark-bench/);
  assert.match(html, /break-bench-row/);
  assert.match(html, /7d benchmark/);
});

test('Report 11 (a909aa10): Closed-book exam navigation auto-closes Reference on unrevealed next question and bumps passive grace to 8s', () => {
  const runnerSrc = fs.readFileSync(path.join(REPO, 'app/public/js/runner.js'), 'utf8');
  assert.match(runnerSrc, /function maybeAutoCloseRefForClosedBookExam\(/);
  assert.match(runnerSrc, /maybeAutoCloseRefForClosedBookExam\(curQ, \{ notify: !isInitial \}\);/);
  assert.match(runnerSrc, /saveRunnerUiPrefs\(\{ dockRefPane: false \}\);/);
  assert.match(runnerSrc, /window\.StudyUI\.closeReferenceDrawer\?\.\(\);/);
  assert.match(runnerSrc, /if \(!st\.refUsed && st\.refSec >= 8\)/);
});

test('Report 12 (73f4c665): StudyRefConcepts builds curated OB cross-chapter concept bridges, dynamic TOC links for other courses, and OB Section 15.6 Concept Web', () => {
  const code = fs.readFileSync(path.join(REPO, 'app/public/js/ref-concepts.js'), 'utf8');
  const sandbox = { window: {}, console };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(code, sandbox, { filename: 'ref-concepts.js' });
  const rc = sandbox.window.StudyRefConcepts;

  assert.ok(Array.isArray(rc.OB_GRAPH) && rc.OB_GRAPH.length >= 20, 'Curated OB concept graph should have >=20 cross-linked nodes');

  // Leadership (Ch. 5.5) connects to Traits (Ch. 3.4), Behavioral (Ch. 5.2), Power (Ch. 14.3), Motivation (Ch. 12.1), Culture (Ch. 2)
  const { connections } = rc.getConnectedNodesForSection(
    '5.5 Full-Range Leadership Model (Laissez-Faire, Transactional, Transformational)',
    'Bass & Avolio leadership connects traits, charismatic influence, and expectancy rewards.',
    { file: 'EXC3460-Obsidian/EXC3460 - Organizational Behavior and Leadership.md' }
  );
  const connIds = connections.map((c) => c.node.id);
  assert.ok(connIds.includes('big-five'), 'Full-Range Leadership should connect to Big Five traits (Ch. 3.4)');
  assert.ok(connIds.includes('behavioral-leadership'), 'Full-Range Leadership should connect to Behavioral Leadership (Ch. 5.2)');
  assert.ok(connIds.includes('power-bases'), 'Full-Range Leadership should connect to Power Bases (Ch. 14.3)');
  assert.ok(connections.every((c) => c.why && c.why.length > 20), 'Every curated link should carry a domain explanation');

  // Dynamic TOC graph for non-OB courses
  const econGraph = rc.resolveGraph('EXC3420-Economics.md', [
    { level: 2, title: '4. Monopoly and Price Discrimination', line: 400 },
    { level: 3, title: '4.2 Deadweight Loss and Consumer Surplus', line: 420 },
    { level: 2, title: '6. Unemployment and WS-PS Model', line: 600 },
  ]);
  assert.equal(econGraph.isCurated, false);
  assert.ok(econGraph.nodes.length >= 2);

  // Verify OB reference JSON contains Section 15.6 with exact TOC line match
  const obRef = JSON.parse(
    fs.readFileSync(
      path.join(REPO, 'site-pack/static-data/references/exc3460-obsidian-exc3460-organizational-behavior-and-leadership.json'),
      'utf8'
    )
  );
  const webHeading = '15.6 Master Cross-Chapter Concept Web (How All 14 OB Lessons Connect)';
  const tocEntry = obRef.toc.find((t) => t.title === webHeading);
  assert.ok(tocEntry, 'EXC 3460 TOC must include section 15.6');
  const lines = obRef.markdown.split(/\r?\n/);
  assert.equal(lines[tocEntry.line], `### ${webHeading}`);
});
