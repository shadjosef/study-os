import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadStudyUI() {
  const renderSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'app/public/js/render.js'),
    'utf8'
  );
  const store = new Map();
  const sandbox = {
    console,
    Math,
    Date,
    RegExp,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    Promise,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => fn(),
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    },
    location: { origin: 'https://studyos.no', href: 'https://studyos.no/', pathname: '/', search: '' },
    document: {
      documentElement: { dataset: {}, style: {} },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
    },
    window: null,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(renderSrc, sandbox, { filename: 'render.js' });
  return sandbox.window.StudyUI;
}

const StudyUI = loadStudyUI();

test('word-start boundary search eliminates "re[moving]" false positives for "moving away"', () => {
  const toc = [
    { level: 2, title: '4. Lesson 4: Groups and Teams', line: 1 },
    { level: 3, title: '4.4 Group Decision-Making Traps: Groupthink vs. Groupshift', line: 2 },
    { level: 2, title: '6. Lesson 6: Leadership Part 2 — Charisma, Followership & Dark Side', line: 5 },
    { level: 3, title: '6.5 Destructive Leadership (Einarsen), Dark Triad & The Toxic Triangle', line: 6 },
    { level: 2, title: '8. Lesson 8: Communication and Organizational Change', line: 10 },
    { level: 3, title: '8.6 Four Approaches to Managing Planned Change', line: 11 },
    { level: 2, title: '12. Lesson 12: Motivation, Job Design & Organizational Justice', line: 15 },
    { level: 3, title: '12.6 Self-Leadership & Learned Helplessness', line: 16 },
  ];
  const mdLines = [
    '# EXC 3460',
    '## 4. Lesson 4: Groups and Teams',
    '### 4.4 Group Decision-Making Traps: Groupthink vs. Groupshift',
    'Groupshift pushes members away from moderation, moving toward a more extreme position.',
    '',
    '## 6. Lesson 6: Leadership Part 2 — Charisma, Followership & Dark Side',
    '### 6.5 Destructive Leadership (Einarsen), Dark Triad & The Toxic Triangle',
    'HDS groups derailers into Moving Away (Excitable, Sceptical, Cautious), Moving Against, and Moving Towards.',
    '',
    '',
    '## 8. Lesson 8: Communication and Organizational Change',
    '### 8.6 Four Approaches to Managing Planned Change',
    'Empower employees to act on the vision by removing obstacles and stepping away from rigid silos.',
    '',
    '',
    '## 12. Lesson 12: Motivation, Job Design & Organizational Justice',
    '### 12.6 Self-Leadership & Learned Helplessness',
    'Negative reinforcement strengthens behavior by removing an aversive stimulus right away.',
  ].join('\n');

  const idx = StudyUI.referenceIndex(mdLines, toc);
  const matchesByChapter = StudyUI.collectOutlineSearchMatches(toc, {
    filter: 'moving away',
    bodyIndex: idx,
    primaryHeading: '6.5 Destructive Leadership (Einarsen), Dark Triad & The Toxic Triangle',
    sortMode: 'chapter',
  });

  // 8.6 ("removing obstacles ... away") and 12.6 ("removing ... away") MUST NOT match "moving away"!
  const titles = matchesByChapter.map((m) => m.title);
  assert.equal(titles.includes('8.6 Four Approaches to Managing Planned Change'), false);
  assert.equal(titles.includes('12.6 Self-Leadership & Learned Helplessness'), false);
  assert.equal(titles.includes('6.5 Destructive Leadership (Einarsen), Dark Triad & The Toxic Triangle'), true);

  // In "Most hits" sort mode, exact phrase + highest hit count (6.5) MUST be ranked #1
  const matchesByHits = StudyUI.collectOutlineSearchMatches(toc, {
    filter: 'moving away',
    bodyIndex: idx,
    primaryHeading: '6.5 Destructive Leadership (Einarsen), Dark Triad & The Toxic Triangle',
    sortMode: 'hits',
  });
  assert.equal(matchesByHits[0].title, '6.5 Destructive Leadership (Einarsen), Dark Triad & The Toxic Triangle');
  assert.equal(matchesByHits[0].exactPhrase, true);
  assert.ok(matchesByHits[0].hitCount >= 4);
});

test('infix fallback still works when a query only exists inside a token (e.g. "3460" in "EXC3460")', () => {
  const toc = [
    { level: 2, title: 'Course Overview', line: 1 },
    { level: 3, title: 'Exam Logistics', line: 2 },
  ];
  const md = '# Ref\n## Course Overview\n### Exam Logistics\nOfficial BI exam code EXC3460 runs 3 hours on WISEflow.';
  const idx = StudyUI.referenceIndex(md, toc);
  const matches = StudyUI.collectOutlineSearchMatches(toc, { filter: '3460', bodyIndex: idx });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].title, 'Exam Logistics');
});

test('buildOutlineTreeHtml emits search metadata, Exact tag, and flat Most hits markup', () => {
  const toc = [
    { level: 2, title: '4. Lesson 4: Groups', line: 1 },
    { level: 3, title: '4.4 Groupshift', line: 2 },
    { level: 2, title: '6. Lesson 6: Leadership', line: 5 },
    { level: 3, title: '6.5 Destructive Leadership', line: 6 },
  ];
  const md = [
    '# Ref',
    '## 4. Lesson 4: Groups',
    '### 4.4 Groupshift',
    'Members moving toward extremes away from center.',
    '',
    '## 6. Lesson 6: Leadership',
    '### 6.5 Destructive Leadership',
    'Moving Away, Moving Against, and Moving Towards clusters.',
  ].join('\n');
  const idx = StudyUI.referenceIndex(md, toc);

  const chapterHtml = StudyUI.buildOutlineTreeHtml(toc, {
    filter: 'moving away',
    bodyIndex: idx,
    primaryHeading: '6.5 Destructive Leadership',
    sortMode: 'chapter',
  });
  assert.match(chapterHtml, /data-search-match="1"/);
  assert.match(chapterHtml, /data-exact-phrase="1"/);
  assert.match(chapterHtml, /obs-outline-exact-tag/);
  assert.match(chapterHtml, /data-search-match="0"/); // container chapter wrapper

  const hitsHtml = StudyUI.buildOutlineTreeHtml(toc, {
    filter: 'moving away',
    bodyIndex: idx,
    primaryHeading: '6.5 Destructive Leadership',
    sortMode: 'hits',
  });
  const pos65 = hitsHtml.indexOf('6.5 Destructive Leadership');
  const pos44 = hitsHtml.indexOf('4.4 Groupshift');
  assert.ok(pos65 >= 0 && pos44 > pos65, '6.5 exact-phrase match must appear before 4.4 in Most hits mode');
  assert.match(hitsHtml, /obs-outline-ch-kicker/);
});

test('bindOutlineSearchKeyboard starts from best-highlighted match on search and remembers active section on Cmd+F', () => {
  const makeBtn = ({ heading, match = '1', exact = '0', score = '2', hits = '1', primary = false, active = false }) => {
    const classes = new Set(['obs-outline-link']);
    if (primary) classes.add('is-primary');
    if (active) classes.add('is-active');
    let clicked = 0;
    return {
      hidden: false,
      disabled: false,
      dataset: {
        outlineHeading: heading,
        searchMatch: match,
        exactPhrase: exact,
        searchScore: score,
        hitCount: hits,
      },
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
      },
      setAttribute: () => {},
      removeAttribute: () => {},
      closest: () => null,
      scrollIntoView: () => {},
      click: () => { clicked++; },
      get clicked() { return clicked; },
    };
  };

  const bCh4 = makeBtn({ heading: '4. Lesson 4', match: '0', score: '0', hits: '0' });
  const b44 = makeBtn({ heading: '4.4 Groupshift', match: '1', exact: '0', score: '4', hits: '2' });
  const b65 = makeBtn({ heading: '6.5 Destructive Leadership', match: '1', exact: '1', score: '32', hits: '4', primary: true });
  const b91 = makeBtn({ heading: '9.1 Diversity', match: '1', exact: '0', score: '2', hits: '1', active: true });
  const allBtns = [bCh4, b44, b65, b91];

  const listeners = new Map();
  const inputEl = {
    value: 'moving away',
    addEventListener: (t, fn) => listeners.set(t, fn),
    removeEventListener: (t) => listeners.delete(t),
  };
  const treeEl = {
    contains: () => true,
    querySelectorAll: (sel) => (sel.includes('is-kbd-active') ? allBtns.filter((b) => b.classList.contains('is-kbd-active')) : allBtns),
  };

  let allHitsCalled = 0;
  const kbd = StudyUI.bindOutlineSearchKeyboard(inputEl, treeEl, { onAllHits: () => { allHitsCalled++; } });

  // Fresh typing (preferActive: false) -> anchors right on 6.5 (Exact + 4x + Needed), skipping container bCh4!
  kbd.sync({ preferActive: false });
  assert.equal(b65.classList.contains('is-kbd-active'), true);

  // ArrowUp from 6.5 moves up to 4.4 (skips container bCh4)
  listeners.get('keydown')({ key: 'ArrowUp', preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(b44.classList.contains('is-kbd-active'), true);

  // ArrowDown from 4.4 returns to 6.5, then ArrowDown again moves to 9.1
  listeners.get('keydown')({ key: 'ArrowDown', preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(b65.classList.contains('is-kbd-active'), true);
  listeners.get('keydown')({ key: 'ArrowDown', preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(b91.classList.contains('is-kbd-active'), true);

  // Re-opening via Cmd+F (preferActive: true) while currently reading 9.1 -> starts right on 9.1!
  kbd.sync({ preferActive: true });
  assert.equal(b91.classList.contains('is-kbd-active'), true);

  // Shift+Enter triggers continuous All hits stream
  listeners.get('keydown')({ key: 'Enter', shiftKey: true, preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(allHitsCalled, 1);

  // Plain Enter clicks active row
  listeners.get('keydown')({ key: 'Enter', shiftKey: false, preventDefault: () => {}, stopPropagation: () => {} });
  assert.equal(b91.clicked, 1);
});

test('real EXC 3460 reference sheet: "moving away" skips "removing", HDS wording clarified, and new Nano Banana diagrams exist', () => {
  const refPath = path.resolve(
    process.cwd(),
    'site-pack/static-data/references/exc3460-obsidian-exc3460-organizational-behavior-and-leadership.json'
  );
  const ref = JSON.parse(fs.readFileSync(refPath, 'utf8'));
  const idx = StudyUI.referenceIndex(ref.markdown, ref.toc);
  const hits = StudyUI.collectOutlineSearchMatches(ref.toc, {
    filter: 'moving away',
    bodyIndex: idx,
    sortMode: 'hits',
  });
  assert.ok(hits.length >= 1, 'should find Moving Away in real EXC 3460 reference');
  assert.match(hits[0].title, /6\.5 Destructive Leadership/);
  assert.equal(hits[0].exactPhrase, true);
  assert.equal(hits.some((h) => /^8\.6\b/.test(h.title)), false, '8.6 "removing obstacles" must NOT match "moving away"');
  assert.equal(hits.some((h) => /^12\.6\b/.test(h.title)), false, '12.6 "removing an aversive stimulus" must NOT match "moving away"');

  assert.equal(ref.markdown.includes('HDS (168 items)'), false);
  assert.equal(ref.markdown.includes('168-question dark-side inventory'), true);
  assert.equal(ref.markdown.includes('ob-destructive-leadership.webp'), true);
  assert.equal(ref.markdown.includes('ob-power-negotiation.webp'), true);
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'site-pack/static-data/vault-assets/EXC3460-Obsidian/diagrams/ob-destructive-leadership.webp')),
    true
  );
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'site-pack/static-data/vault-assets/EXC3460-Obsidian/diagrams/ob-power-negotiation.webp')),
    true
  );
});
