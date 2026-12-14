import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const refSkeleton = require(path.join(ROOT, 'app', 'public', 'js', 'ref-skeleton.js'));

const REFS_DIR = path.join(ROOT, 'site-pack', 'static-data', 'references');

test('Curated EXC 3460 skeleton has 62 verified frameworks across Lessons 1–14 with 100% matching TOC headings', () => {
  const obJson = JSON.parse(
    fs.readFileSync(
      path.join(REFS_DIR, 'exc3460-obsidian-exc3460-organizational-behavior-and-leadership.json'),
      'utf8',
    ),
  );
  const tocTitles = new Set((obJson.toc || []).map((h) => h.title));

  const res = refSkeleton.resolveSkeleton({
    docKey: obJson.file,
    courseId: 'ob-2537',
    code: 'EXC 3460',
    title: 'Organizational Behavior and Leadership',
    markdown: obJson.markdown,
    toc: obJson.toc,
    weakSections: [6, 13],
  });

  assert.equal(res.mode, 'curated');
  assert.equal(res.frameworks.length, 62);

  const ids = new Set();
  const lessons = new Set();
  for (const fw of res.frameworks) {
    assert.ok(fw.id && !ids.has(fw.id), `Duplicate or missing id: ${fw.id}`);
    ids.add(fw.id);
    assert.ok(fw.title && fw.title.length >= 6, `Invalid title on ${fw.id}`);
    assert.ok(fw.count && fw.count.length >= 1, `Missing count badge on ${fw.id}`);
    assert.ok(Array.isArray(fw.items) && fw.items.length >= 2, `Expected >=2 items on ${fw.id}`);
    assert.ok(fw.trap && fw.trap.length >= 12, `Expected exam trap on ${fw.id}`);
    assert.ok(tocTitles.has(fw.heading), `Curated heading not found verbatim in OB TOC: "${fw.heading}" (${fw.id})`);
    lessons.add(fw.sectionNum);
  }

  for (let l = 1; l <= 14; l++) {
    assert.ok(lessons.has(l), `Missing Lesson ${l} in curated OB skeleton`);
  }

  // Dynamic weak topic tagging (only L6 & L13 flagged when weakSections = [6, 13])
  const weakLessons = new Set(res.frameworks.filter((f) => f.weak).map((f) => f.sectionNum));
  assert.deepEqual([...weakLessons].sort((a, b) => a - b), [6, 13]);
  assert.equal(res.weakCount, res.frameworks.filter((f) => f.sectionNum === 6 || f.sectionNum === 13).length);

  // When weakSections is empty, zero frameworks are marked weak
  const neutral = refSkeleton.resolveSkeleton({
    docKey: obJson.file,
    markdown: obJson.markdown,
    toc: obJson.toc,
    weakSections: [],
  });
  assert.equal(neutral.weakCount, 0);
});

test('Strict anti-hallucination extractor pulls real models/tables and NEVER invents frameworks from plain prose or code', () => {
  // 1) Pure prose essay + fenced code + course index table => MUST return 0 frameworks!
  const proseAndNoise = [
    '# Sample Course',
    '## Course Index',
    '| Ch. | Topic | Link |',
    '| --- | --- | --- |',
    '| 1 | Intro | [Ch 1](obsidian://open?file=foo) |',
    '| 2 | Methods | [Ch 2](obsidian://open?file=bar) |',
    '',
    '## 1. Narrative Background',
    'Organizations operate inside competitive environments shaped by regulation and strategy.',
    'Managers must balance exploration and exploitation over time while responding to stakeholder feedback.',
    '',
    '```python',
    '# 1. Not a markdown list',
    '# 2. Inside a code fence',
    'x = [1, 2, 3]',
    '```',
    '',
    '### 1.1 Worked Exam Example: Score Table',
    '| University | Score |',
    '| --- | --- |',
    '| 1 | 3.90 |',
    '| 2 | 3.70 |',
  ].join('\n');

  const noiseResult = refSkeleton.extractFrameworksFromMarkdown(proseAndNoise);
  assert.equal(noiseResult.length, 0, `Expected 0 frameworks from prose/index/code noise, got: ${JSON.stringify(noiseResult)}`);

  // 2) Real structured frameworks => MUST extract exact counts + nearby Exam Trap!
  const realNotes = [
    '## 2. Core Governance Frameworks',
    '### 2.1 Four-Tier Risk Pyramid',
    '1. **Unacceptable Risk:** Prohibited systems.',
    '2. **High-Risk AI:** Pre-market compliance and human oversight.',
    '3. **Limited Risk:** Transparency disclosure.',
    '4. **Minimal Risk:** Voluntary codes.',
    '',
    '> [!warning] Exam Trap: High-Risk vs Limited Risk',
    '> Chatbots without decision impact are Limited Risk, NOT High-Risk AI.',
    '',
    '### 2.2 Three Pillars of Data Governance',
    '- **Accountability:** Clear named owner.',
    '- **Transparency:** Documented lineage and logic.',
    '- **Security:** Encryption and least-privilege access.',
    '',
    '### 2.3 Key Financial Statements',
    '| Statement | Purpose |',
    '| --- | --- |',
    '| Income Statement | Profit and loss over a period |',
    '| Balance Sheet | Assets, liabilities and equity at a point in time |',
    '| Cash Flow Statement | Cash inflows and outflows across 3 activities |',
  ].join('\n');

  const extracted = refSkeleton.extractFrameworksFromMarkdown(realNotes);
  assert.equal(extracted.length, 3);
  assert.equal(extracted[0].count, '4');
  assert.equal(extracted[0].title, 'Four-Tier Risk Pyramid');
  assert.match(extracted[0].trap, /Chatbots without decision impact/i);
  assert.equal(extracted[1].count, '3');
  assert.equal(extracted[1].title, 'Three Pillars of Data Governance');
  assert.equal(extracted[2].count, '3');
  assert.equal(extracted[2].title, 'Key Financial Statements');
});

test('Extractor handles all 17 bundled reference sheets cleanly and quickly without hanging or fabricating on sparse stubs', () => {
  const files = fs.readdirSync(REFS_DIR).filter((f) => f.endsWith('.json')).sort();
  assert.ok(files.length >= 10, 'Expected bundled reference JSONs');

  const start = Date.now();
  const counts = {};
  for (const f of files) {
    const d = JSON.parse(fs.readFileSync(path.join(REFS_DIR, f), 'utf8'));
    const res = refSkeleton.resolveSkeleton({ docKey: d.file, title: d.file, markdown: d.markdown, toc: d.toc });
    counts[f] = { mode: res.mode, count: res.frameworks.length };
    for (const fw of res.frameworks) {
      assert.ok(fw.items.length >= 2, `Framework in ${f} has <2 items: ${fw.title}`);
      assert.ok(fw.title.length >= 4, `Framework in ${f} has empty/short title`);
    }
  }
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 1000, `Extraction across all sheets should finish <1s, took ${elapsed}ms`);

  // Major Autumn 2026 notes should yield high-signal auto frameworks
  assert.ok(counts['exc3420-obsidian-exc3420-economics-i.json'].count >= 15);
  assert.ok(counts['exc3430-obsidian-exc3430-accounting-and-finance.json'].count >= 15);
  assert.ok(counts['math-reference-mathematics-for-data-science-semester-reference.json'].count >= 15);
  assert.ok(counts['eba3400-semester-reference.json'].count >= 15);
  // Spring 2027 starters extract real ACID / GDPR / Risk Pyramid frameworks without fluff
  assert.ok(counts['eba3420-spring-starter.json'].count >= 3);
  assert.ok(counts['eba3520-spring-starter.json'].count >= 3);
  // Practice/exam-prep companion files without conceptual frameworks must stay honestly empty (zero fabrication!)
  assert.equal(counts['math-reference-autumn-2026-exam-preparation.json'].mode, 'empty');
  assert.equal(counts['math-reference-autumn-2026-exam-preparation.json'].count, 0);
  assert.equal(counts['exc3460-obsidian-exc3460-support-practice.json'].mode, 'empty');
  assert.equal(counts['exc3460-obsidian-exc3460-support-practice.json'].count, 0);
});

test('parseAndValidateFrameworkImport strictly enforces >=2 items and builds anti-hallucination AI prompt', () => {
  const goodFenced = '```json\n[{"section":"Topic 1","count":"3","title":"Three Pillars","items":["1. A","2. B","3. C"],"trap":"Watch B vs C"}]\n```';
  const ok = refSkeleton.parseAndValidateFrameworkImport(goodFenced);
  assert.equal(ok.error, '');
  assert.equal(ok.valid.length, 1);
  assert.equal(ok.valid[0].count, '3');
  assert.equal(ok.valid[0].origin, 'custom');

  // Reject single-item fake prose cards and malformed entries
  const mixed = refSkeleton.parseAndValidateFrameworkImport([
    { title: 'Fake Prose Card', items: ['Only one line'] },
    { title: '', items: ['1. A', '2. B'] },
    { title: 'Real Pair', items: ['1. Surface', '2. Deep'] },
  ]);
  assert.equal(mixed.valid.length, 1);
  assert.equal(mixed.rejected.length, 2);

  // Reject broken JSON cleanly
  const bad = refSkeleton.parseAndValidateFrameworkImport('{not valid json');
  assert.equal(bad.valid.length, 0);
  assert.match(bad.error, /Invalid JSON/i);

  // Anti-hallucination prompt check
  const prompt = refSkeleton.buildStrictExtractionPrompt({
    code: 'EBA 2904',
    title: 'Statistics with Programming',
    toc: [{ level: 2, title: '1. Probability Foundations' }],
  });
  assert.match(prompt, /ANTI-HALLUCINATION/i);
  assert.match(prompt, /EBA 2904/);
  assert.match(prompt, /Probability Foundations/);
});

test('Notes-only wiring is intact across index.html, app.js, ref-skeleton.css, and build_public_site.py', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'app', 'public', 'index.html'), 'utf8');
  assert.match(indexHtml, /href="\.\/ref-skeleton\.css"/);
  assert.match(indexHtml, /src="\.\/js\/ref-skeleton\.js"/);

  const appJs = fs.readFileSync(path.join(ROOT, 'app', 'public', 'js', 'app.js'), 'utf8');
  assert.match(appJs, /id="ref-skeleton-btn"/);
  assert.match(appJs, /id="ref-skeleton-body"/);
  assert.match(appJs, /id="ref-reader-stage"/);
  assert.match(appJs, /id="rsk-split-divider"/);
  assert.match(appJs, /id="rsk-split-notes-bar"/);
  assert.match(appJs, /has-skeleton-split/);
  assert.match(appJs, /StudyRefSkeleton\?\.createController/);
  assert.match(appJs, /getWeakSectionsForCourse/);

  const css = fs.readFileSync(path.join(ROOT, 'app', 'public', 'ref-skeleton.css'), 'utf8');
  assert.match(css, /top:\s*calc\(var\(--notes-header-height/);
  assert.match(css, /body\.in-references main\.container/);
  assert.match(css, /\.rsk-split-divider/);

  const renderJs = fs.readFileSync(path.join(ROOT, 'app', 'public', 'js', 'render.js'), 'utf8');
  assert.match(renderJs, /jumpToHeading\s*=\s*\(headingStr,\s*smooth\s*=\s*true,\s*scrollOverride\s*=\s*null\)/);

  // Strictly Notes-tab only (should NOT leak into runner.js)
  const runnerJs = fs.readFileSync(path.join(ROOT, 'app', 'public', 'js', 'runner.js'), 'utf8');
  assert.doesNotMatch(runnerJs, /StudyRefSkeleton|ref-skeleton/);

  const buildPy = fs.readFileSync(path.join(ROOT, 'tools', 'build_public_site.py'), 'utf8');
  assert.match(buildPy, /"ref-skeleton\.css"/);
  assert.match(buildPy, /"js\/ref-skeleton\.js"/);
});
