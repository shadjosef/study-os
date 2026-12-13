import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { validateReferenceMarkdown } from '../../tools/course_factory.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function loadRenderWithMarked() {
  const markedSrc = fs.readFileSync(path.join(REPO, 'app/public/vendor/marked.min.js'), 'utf8');
  const renderSrc = fs.readFileSync(path.join(REPO, 'app/public/js/render.js'), 'utf8');
  const makeEl = () => ({
    innerHTML: '',
    textContent: '',
    style: {},
    dataset: {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    setAttribute: () => {},
    getAttribute: () => '',
    appendChild: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
    content: { querySelectorAll: () => [] },
  });
  const sb = {
    console, Math, Date, JSON, Set, Map, Array, Object, Number, String, Boolean, RegExp, Error, Promise,
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    navigator: { userAgent: 'node-test' },
    location: { hostname: 'studyos.no', search: '', pathname: '/', origin: 'https://studyos.no', href: 'https://studyos.no/' },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: {
      documentElement: { dataset: {} },
      body: { classList: { toggle: () => {}, contains: () => false } },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: () => makeEl(),
    },
    addEventListener: () => {},
  };
  sb.window = sb;
  sb.self = sb;
  sb.globalThis = sb;
  vm.runInNewContext(markedSrc, sb);
  vm.runInNewContext(renderSrc, sb);
  return sb.window.StudyUI;
}

test('Report 4c0182b2: body-aware Needed matcher promotes Glass Cliff (5.3) and works on generic Norwegian chapters', () => {
  const ui = loadRenderWithMarked();
  const ref = JSON.parse(
    fs.readFileSync(path.join(REPO, 'site-pack/static-data/references/exc3460-obsidian-exc3460-organizational-behavior-and-leadership.json'), 'utf8')
  );
  const idx = ui.referenceIndex(ref.markdown, ref.toc);

  // Even with a stale 5.1 obsidianLink, body-aware matching promotes 5.3 because 'glass cliff' lives exclusively in 5.3
  const rel = ui.findRelevantReferenceHeadings({
    id: 'ob-2537:M167',
    topicId: '5',
    title: 'WISEflow Mock #4 · Question 17',
    promptMarkdown: "What workplace leadership phenomenon is described by the term 'glass cliff'?",
    obsidianLink: { heading: '5.1 Leadership vs. Management & Emergent vs. Assigned Leadership' },
    tags: ['lesson-5'],
  }, { courseId: 'ob-2537' }, ref.toc, null, idx);

  assert.match(rel.primaryHeading, /^5\.3 Contingency Models/);
  assert.ok(rel.coreHeadings.some((h) => /^5\.3 Contingency Models/.test(h)));

  // Transferable Norwegian test with generic headings (zero manual links!)
  const noMd = [
    '# SE-112 Grunnleggende samfunnsøkonomi',
    '',
    '## Kapittel 1: Markedslikevekt',
    '### Del 1.1',
    'Tilbud og etterspørsel bestemmer likevektspris og omsatt mengde i et frikonkurransemarked.',
    '',
    '## Kapittel 2: Elastisitet og skatt',
    '### Del 2.1',
    'Krysspriselastisitet måler prosentvis endring i etterspørselen etter gode A når prisen på gode B øker med 1 prosent. Substitutter har positiv krysspriselastisitet.',
  ].join('\n');
  const noToc = [
    { level: 2, title: 'Kapittel 1: Markedslikevekt', line: 2 },
    { level: 3, title: 'Del 1.1', line: 3 },
    { level: 2, title: 'Kapittel 2: Elastisitet og skatt', line: 6 },
    { level: 3, title: 'Del 2.1', line: 7 },
  ];
  const noIdx = ui.referenceIndex(noMd, noToc);
  const noRel = ui.findRelevantReferenceHeadings({
    id: 'se112:q1',
    topicId: '1',
    title: 'Oppgave 1',
    promptMarkdown: "Hva innebærer positiv 'krysspriselastisitet' mellom to goder?",
  }, { courseId: 'se112' }, noToc, null, noIdx);

  assert.equal(noRel.primaryHeading, 'Del 2.1');
  assert.deepEqual([...noRel.coreHeadings], ['Del 2.1']);

  // Verify site-pack (always in git/CI) and local data/ bank (when present) OB link fixes for M167, M168, M224
  for (const relPath of ['site-pack/static-data/courses/ob-2537.json', 'data/courses/ob-2537/bank.json']) {
    const absPath = path.join(REPO, relPath);
    if (relPath.startsWith('data/') && !fs.existsSync(absPath)) continue;
    const bank = JSON.parse(fs.readFileSync(absPath, 'utf8'));
    const byId = new Map(bank.questions.map((q) => [q.id, q]));
    assert.match(byId.get('ob-2537:M167').obsidianLink.heading, /^5\.3 Contingency Models/);
    assert.equal(byId.get('ob-2537:M168').topicId, '12');
    assert.match(byId.get('ob-2537:M168').obsidianLink.heading, /^12\.5 Job Characteristics Model/);
    assert.match(byId.get('ob-2537:M224').obsidianLink.heading, /^5\.6 Positive Ethics-Anchored/);
  }
});

test('Report 1922a175: Session Debrief computes time- & closed-book-adjusted Wave UPI and dual-series trajectory', () => {
  const ui = loadRenderWithMarked();
  const now = Date.now();
  // Wave #4: 67% acc (2/3), fast (-12s vs par: 144s active vs 180s par), 100% closed-book -> UPI 94 (beats 7d 83!)
  // Wave #3: 100% acc (1/1), slow (+140s vs par: 195s active vs 55s par), 0% closed-book -> UPI 55
  const html = ui.renderBreakPerformanceHtml({
    current: { end: now, seconds: 552, count: 3, score: 2, beatAi: 1, clean: 3, hints: 0, refs: 0, activeSec: 144, parSec: 180, courseCode: 'EXC 3460' },
    rows: [
      { end: now, seconds: 552, count: 3, score: 2, beatAi: 1, clean: 3, hints: 0, refs: 0, activeSec: 144, parSec: 180 },
      { end: now - 3600_000, seconds: 451, count: 1, score: 1, beatAi: 0, clean: 0, hints: 0, refs: 1, activeSec: 195, parSec: 55 },
    ],
    todayFocusMin: 130,
    todayBreakMin: 177,
    todayWaves: 4,
    benchmark: { last7: { count: 500, accPct: 73, beatAiPct: 43, upi: 83 }, today: { activeMin: 400, targetMin: 270 }, overall: { streakDays: 5 } },
  });
  assert.match(html, /Strong pace-adj\. UPI 94/);
  assert.match(html, /UPI 94 \(\+11 vs 7d 83\)/);
  assert.match(html, /break-spark-upi-line/);
  assert.match(html, /130m .*270m/); // honest in-app focus, not inflated 400m ext overlap
  assert.match(html, /0\.7:1/);
});

test('Markdown renderer fixes CommonMark nested bold+italic (**... (*italic!*)**: and *(... **bold** ...)*) without breaking code blocks', () => {
  const ui = loadRenderWithMarked();
  const sample = '- **The Romance of Leadership (Meindl, Ehrlich & Dukerich, 1985, ASQ — *Lesson 5 Core Study!*)**: People over-attribute.\n- Stereotyping: Judging by **group**. *(R&J Ch. 6 p. 211 **Myth or Science?**: **Positive stereotypes** hurt performance via **choking under pressure**!)*\n\n```python\nx = a ** 2 + b ** 2\n```';
  const html = ui.renderMarkdownWithMath(sample, { skipCache: true });
  assert.match(html, /<strong>The Romance of Leadership .*<em>Lesson 5 Core Study!<\/em>\)<\/strong>: People/);
  assert.doesNotMatch(html, /\*\*The Romance/);
  assert.match(html, /<em>\(R&amp;J Ch\. 6 p\. 211 <strong>Myth or Science\?<\/strong>: <strong>Positive stereotypes<\/strong>/);
  assert.doesNotMatch(html, /\*\(R&amp;J/);
  assert.match(html, /a \*\* 2 \+ b \*\* 2/);
});

test('Report e865d163: Cmd+F / Ctrl+F routes to Study-OS Reference Search, Notes Search, or Quick Jump', () => {
  const appSrc = fs.readFileSync(path.join(REPO, 'app/public/js/app.js'), 'utf8');
  const runnerSrc = fs.readFileSync(path.join(REPO, 'app/public/js/runner.js'), 'utf8');
  const renderSrc = fs.readFileSync(path.join(REPO, 'app/public/js/render.js'), 'utf8');

  assert.match(renderSrc, /function focusReferenceDrawerSearch\(\)/);
  assert.match(runnerSrc, /openReferenceSearch:\s*\(\)\s*=>/);
  assert.match(appSrc, /ev\.key\.toLowerCase\(\) === 'f'/);
  assert.match(appSrc, /window\.StudyUI\.focusReferenceDrawerSearch\?\.\(\)/);
  assert.match(appSrc, /window\.StudyRunner\?\.openReferenceSearch\?\.\(\)/);
  assert.match(appSrc, /document\.getElementById\('ref-outline-search'\)/);
});

test('Report a1d9fac2: Transferable Norwegian Community Reference tech, Course Sync/ISBN Intake & Course Factory CLI', () => {
  const appSrc = fs.readFileSync(path.join(REPO, 'app/public/js/app.js'), 'utf8');
  const setsSrc = fs.readFileSync(path.join(REPO, 'app/public/js/study-sets.js'), 'utf8');
  const conceptsSrc = fs.readFileSync(path.join(REPO, 'app/public/js/ref-concepts.js'), 'utf8');
  const commSrc = fs.readFileSync(path.join(REPO, 'app/public/js/community.js'), 'utf8');
  const lineageSrc = fs.readFileSync(path.join(REPO, 'community/lineage.mjs'), 'utf8');
  const adminSrc = fs.readFileSync(path.join(REPO, 'community/admin.mjs'), 'utf8');
  const workerSrc = fs.readFileSync(path.join(REPO, 'community/worker.mjs'), 'utf8');

  // Community sheets resolve via comm:<courseKey> in both single & multi-section fetchers + wire Concept Bridges
  assert.match(appSrc, /String\(relFile \|\| ''\)\.startsWith\('comm:'\)/);
  assert.match(appSrc, /conceptFile:\s*`comm:\$\{sheetMeta\.courseKey\}`/);
  assert.match(appSrc, /resolveReferenceForCourseCode:/);
  assert.match(appSrc, /openMaterialsUploadForCourse:/);
  assert.match(setsSrc, /resolveReferenceForCourseCode\?\.\(/);

  // Unicode Norwegian word boundaries & chapter prefixes in ref-concepts.js
  assert.match(conceptsSrc, /kapittel\|kap/);
  assert.match(conceptsSrc, /\\\\p\{L\}\\\\p\{N\}/);

  // Admin Course Sync Intake & ISBN Queue backend + UI
  assert.match(lineageSrc, /export async function buildCourseIntakeSummary/);
  assert.match(lineageSrc, /path === '\/admin\/course-intake'/);
  assert.match(adminSrc, /buildCourseIntakeSummary/);
  assert.match(workerSrc, /path === '\/admin\/course-intake'/);
  assert.match(commSrc, /id="admin-course-intake-section"/);
  assert.match(commSrc, /data-intake-check-isbn/);
  assert.match(commSrc, /data-intake-drop-pdf/);
  assert.match(commSrc, /data-intake-copy-pack/);

  // Course Factory markdown validator
  const good = validateReferenceMarkdown('# BE111\n\n## 1. Regnskapsloven\n### 1.1 Grunnleggende prinsipper\n' + 'Detaljert forklaring av regnskapsprinsipper og periodisering. '.repeat(12) + '\n\n## 2. Balanse og resultat\n### 2.1 Egenkapital\nMer innhold her.');
  assert.equal(good.ok, true);
  assert.equal(good.h2Count, 2);
  assert.equal(good.h3Count, 2);

  const bad = validateReferenceMarkdown('Too short');
  assert.equal(bad.ok, false);
});

test('Report 3dfcda37: Post-answer Task collapse & Horizontal Side-by-Side Reference Connection Peek with breadcrumb trail', () => {
  const runnerSrc = fs.readFileSync(path.join(REPO, 'app/public/js/runner.js'), 'utf8');
  const conceptsSrc = fs.readFileSync(path.join(REPO, 'app/public/js/ref-concepts.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(REPO, 'app/public/styles.css'), 'utf8');

  // Post-answer Task collapses below Worked Solution when Reference is open, with 1-click restore
  assert.match(runnerSrc, /const isReviewRefLayout = Boolean\(/);
  assert.match(runnerSrc, /runner-split-grid is-tri-pane is-review-ref/);
  assert.match(runnerSrc, /class="runner-collapsed-task" id="runner-collapsed-task"/);
  assert.match(runnerSrc, /data-restore-task-pane="task"/);
  assert.match(runnerSrc, /id="btn-collapse-task-pane"/);

  // Side-by-side connection peek + trail + promote/back/close + Esc
  assert.match(runnerSrc, /async function openInlineRefPeek\(/);
  assert.match(runnerSrc, /id="inline-ref-peek-pane"/);
  assert.match(runnerSrc, /id="btn-inline-peek-promote"/);
  assert.match(runnerSrc, /id="btn-inline-peek-close"/);
  assert.match(runnerSrc, /onPeek:\s*handleInlineConceptPeek/);

  // Concept links wire onPeek cleanly (and refresh callbacks on retained DOM nodes)
  assert.match(conceptsSrc, /sectionBodyEl\._conceptPeekCb = onPeek/);
  assert.match(conceptsSrc, /data-concept-peek=/);
  assert.match(conceptsSrc, /Side peek ◫/);

  // Every curated OB_GRAPH node heading resolves cleanly in the real EXC 3460 reference TOC
  const refJson = JSON.parse(fs.readFileSync(path.join(REPO, 'site-pack/static-data/references/exc3460-obsidian-exc3460-organizational-behavior-and-leadership.json'), 'utf8'));
  const tocTitles = new Set((refJson.toc || []).map((t) => String(t.title || '').toLowerCase()));
  const box = { window: {} };
  vm.runInNewContext(conceptsSrc, box);
  const graph = box.window.StudyRefConcepts.OB_GRAPH;
  assert.ok(graph.length >= 25);
  for (const node of graph) {
    assert.ok(tocTitles.has(node.heading.toLowerCase()), `OB_GRAPH node ${node.id} heading must exist in EXC 3460 TOC: ${node.heading}`);
  }

  // Container-responsive horizontal split CSS
  assert.match(cssSrc, /container-name:\s*refpane/);
  assert.match(cssSrc, /@container refpane \(min-width:\s*580px\)/);
  assert.match(cssSrc, /\.runner-split-grid\.is-tri-pane\.is-review-ref/);
  assert.match(cssSrc, /\.runner-collapsed-task/);
});

test('Reports e9515af1, 5ea1da9a, b044f39c & 6aead5cf: Hydrogen TTFT fix, fullscreen, Gemini Notes inbox, unread bubbles & targeted nudges', () => {
  const aiMjs = fs.readFileSync(path.join(REPO, 'community/ai.mjs'), 'utf8');
  const workerSrc = fs.readFileSync(path.join(REPO, 'community/worker.mjs'), 'utf8');
  const tutorSrc = fs.readFileSync(path.join(REPO, 'app/public/js/ai-tutor.js'), 'utf8');
  const commSrc = fs.readFileSync(path.join(REPO, 'app/public/js/community.js'), 'utf8');
  const runnerSrc = fs.readFileSync(path.join(REPO, 'app/public/js/runner.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(REPO, 'app/public/index.html'), 'utf8');

  // e9515af1: Hydrogen TTFT-only stream abort + single retry before fallback
  assert.match(aiMjs, /const isStream = String\(endpoint \|\| ''\)\.includes\('streamGenerateContent'\)/);
  assert.match(aiMjs, /clearTimeout\(timer\)/);
  assert.match(aiMjs, /if \(modelId === 'gemini-4-hydrogen'\)/);

  // 5ea1da9a: Fullscreen toggle button + Shift+F + Gemini Notes inbox endpoints & UI
  assert.match(htmlSrc, /id="run-fullscreen-btn"/);
  assert.match(runnerSrc, /function toggleRunnerFullscreen\(\)/);
  assert.match(workerSrc, /path === '\/admin\/agent-note'/);
  assert.match(workerSrc, /path === '\/inbox\/agent-notes\/read'/);
  assert.match(tutorSrc, /id="sc-open-agent-notes"/);
  assert.match(tutorSrc, /chatView === 'agent_notes'/);

  // b044f39c: Unread notification bubbles on Adamlite, Chat tab, and runner/header triggers
  assert.match(htmlSrc, /id="hdr-al-dot"/);
  assert.match(htmlSrc, /id="run-al-dot"/);
  assert.match(tutorSrc, /function totalChatUnreadCount\(\)/);
  assert.match(tutorSrc, /function unreadAgentNotesCount\(\)/);
  assert.match(tutorSrc, /scheduleBgInboxPoll/);

  // 6aead5cf: Admin targeted one-time dismissible pop-up nudge
  assert.match(workerSrc, /path === '\/admin\/nudge'/);
  assert.match(commSrc, /const isNudge = d\.kind === 'nudge'/);
  assert.match(commSrc, /id="admin-nudge-form"/);
});
