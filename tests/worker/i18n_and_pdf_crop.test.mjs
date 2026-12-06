import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const PUBLIC_DIR = path.join(REPO_ROOT, 'app', 'public');
const I18N_SRC = fs.readFileSync(path.join(PUBLIC_DIR, 'js', 'i18n.js'), 'utf8');
const PDF_READER_SRC = fs.readFileSync(path.join(PUBLIC_DIR, 'js', 'pdf-reader.js'), 'utf8');

function createMockNode(type, opts = {}) {
  const node = {
    nodeType: type,
    tagName: type === 1 ? String(opts.tagName || 'DIV').toUpperCase() : undefined,
    nodeValue: type === 3 ? String(opts.value ?? '') : null,
    parentElement: null,
    childNodes: [],
    isConnected: true,
    dataset: { ...(opts.dataset || {}) },
    _attrs: new Map(Object.entries(opts.attrs || {})),
    _classes: new Set(opts.classes || []),
    hasAttribute(name) { return this._attrs.has(name); },
    getAttribute(name) { return this._attrs.has(name) ? this._attrs.get(name) : null; },
    setAttribute(name, val) { this._attrs.set(name, String(val)); },
    removeAttribute(name) { this._attrs.delete(name); },
    appendChild(child) {
      child.parentElement = this;
      this.childNodes.push(child);
      return child;
    },
    closest(selector) {
      const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
      let cur = this;
      while (cur && cur.nodeType === 1) {
        for (const p of parts) {
          if (p.startsWith('.') && cur._classes.has(p.slice(1))) return cur;
          if (p.startsWith('[') && p.endsWith(']') && cur.hasAttribute(p.slice(1, -1))) return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    },
    get textContent() {
      if (this.nodeType === 3) return this.nodeValue;
      return this.childNodes.map((c) => c.textContent).join('');
    },
    set textContent(val) {
      if (this.nodeType === 3) {
        this.nodeValue = String(val);
        return;
      }
      this.childNodes = [];
      const t = createMockNode(3, { value: String(val) });
      this.appendChild(t);
    },
  };
  return node;
}

function loadI18nSandbox({
  sourceLang = 'en',
  userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
  languages = ['en-US'],
  search = '',
  storage = {},
} = {}) {
  const store = new Map(Object.entries(storage));
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  const body = createMockNode(1, { tagName: 'BODY' });
  const documentElement = createMockNode(1, {
    tagName: 'HTML',
    dataset: { i18nSource: sourceLang },
  });
  documentElement.lang = sourceLang;

  const dispatchedEvents = [];
  const document = {
    readyState: 'complete',
    documentElement,
    body,
    getElementById: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    createTreeWalker(root) {
      const flat = [];
      const walk = (n) => {
        for (const c of n.childNodes || []) {
          flat.push(c);
          walk(c);
        }
      };
      walk(root);
      let idx = -1;
      return {
        nextNode() {
          idx += 1;
          return idx < flat.length ? flat[idx] : null;
        },
      };
    },
  };

  class MockCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  }

  const windowObj = {
    location: { search },
    localStorage,
    document,
    navigator: { userAgent, languages, language: languages[0] || 'en' },
    CustomEvent: MockCustomEvent,
    dispatchEvent(ev) { dispatchedEvents.push(ev); return true; },
  };

  const sandbox = {
    window: windowObj,
    document,
    localStorage,
    navigator: windowObj.navigator,
    URLSearchParams,
    CustomEvent: MockCustomEvent,
    NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4 },
    setTimeout,
    clearTimeout,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(I18N_SRC, sandbox, { filename: 'app/public/js/i18n.js' });
  return {
    StudyI18n: sandbox.window.StudyI18n,
    store,
    body,
    documentElement,
    dispatchedEvents,
  };
}

function loadPdfReaderSandbox() {
  const windowObj = {
    requestIdleCallback: () => {},
    addEventListener: () => {},
  };
  const document = {
    currentScript: { src: 'https://studyos.no/js/pdf-reader.js?v=test' },
    visibilityState: 'hidden',
    addEventListener: () => {},
  };
  const sandbox = {
    window: windowObj,
    document,
    URL,
    Map,
    Set,
    WeakMap,
    Uint16Array,
    Uint8Array,
    localStorage: { getItem: () => null, setItem: () => {} },
    fetch: () => Promise.resolve({ ok: false }),
    setTimeout: () => 0,
    clearTimeout: () => {},
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(PDF_READER_SRC, sandbox, { filename: 'app/public/js/pdf-reader.js' });
  return sandbox.window.StudyPdf;
}

function makeMockPage(height = 800) {
  return {
    pageNumber: 1,
    getViewport: () => ({
      width: 600,
      height,
      // Convert standard PDF coordinates (y from bottom) to viewport coordinates (y from top)
      convertToViewportPoint: (x, pdfY) => [x, height - pdfY],
    }),
  };
}

function pdfItem(x, viewportY, str, height = 12, pageHeight = 800) {
  return {
    str,
    height,
    transform: [1, 0, 0, height, x, pageHeight - viewportY],
  };
}

test('app/public/seo.css stays under strict 25,000-byte budget and includes .seo-lang-pill styles', () => {
  const cssPath = path.join(PUBLIC_DIR, 'seo.css');
  const bytes = fs.statSync(cssPath).size;
  assert.ok(bytes < 25_000, `Expected seo.css < 25,000 bytes, got ${bytes}`);
  assert.ok(bytes < 24_000, `Expected seo.css comfortably < 24,000 bytes, got ${bytes}`);
  const css = fs.readFileSync(cssPath, 'utf8');
  assert.match(css, /\.seo-lang-pill\b/);
  assert.match(css, /\.seo-lang-pill button\.is-active\b/);
});

test('tools/seo_pages.py and tools/build_public_site.py compile cleanly with python3 -Werror -m py_compile', () => {
  execFileSync(
    'python3',
    ['-Werror', '-m', 'py_compile', 'tools/seo_pages.py', 'tools/build_public_site.py'],
    { cwd: REPO_ROOT, stdio: 'pipe' },
  );
});

test('StudyI18n bidirectional engine translates EN <-> NB, supports declarative data-i18n-*, migrates legacy GPA key, and guards bots', () => {
  // 1. English-source page switching EN -> NB -> EN (both dictionary & declarative)
  const enEnv = loadI18nSandbox({ sourceLang: 'en', languages: ['en-US'] });
  assert.equal(enEnv.StudyI18n.getSourceLang(), 'en');
  assert.equal(enEnv.StudyI18n.getLang(), 'en');

  const h1 = createMockNode(1, {
    tagName: 'H1',
    attrs: { 'data-i18n-en': 'GPA Calculator', 'data-i18n-nb': 'Karaktersnittkalkulator' },
  });
  h1.appendChild(createMockNode(3, { value: 'GPA Calculator' }));
  const btn = createMockNode(1, { tagName: 'BUTTON' });
  btn.appendChild(createMockNode(3, { value: 'Check Answer' }));
  const inp = createMockNode(1, {
    tagName: 'INPUT',
    attrs: {
      placeholder: 'e.g. -200000',
      'data-i18n-placeholder-en': 'e.g. -200000',
      'data-i18n-placeholder-nb': 'f.eks. -200000',
    },
  });
  const skipped = createMockNode(1, { tagName: 'SPAN', attrs: { 'data-no-i18n': '' } });
  skipped.appendChild(createMockNode(3, { value: 'Check Answer' }));
  enEnv.body.appendChild(h1);
  enEnv.body.appendChild(btn);
  enEnv.body.appendChild(inp);
  enEnv.body.appendChild(skipped);

  enEnv.StudyI18n.setLang('nb');
  assert.equal(enEnv.StudyI18n.getLang(), 'nb');
  assert.equal(enEnv.store.get('study-os-ui-lang-v1'), 'nb');
  assert.equal(h1.textContent, 'Karaktersnittkalkulator');
  assert.equal(btn.textContent, 'Sjekk svar');
  assert.equal(inp.getAttribute('placeholder'), 'f.eks. -200000');
  assert.equal(skipped.textContent, 'Check Answer', 'data-no-i18n content must never be rewritten');
  assert.equal(enEnv.StudyI18n.translateString('Question 3 of 12', 'nb'), 'Oppgave 3 av 12');

  enEnv.StudyI18n.setLang('en');
  assert.equal(enEnv.StudyI18n.getLang(), 'en');
  assert.equal(h1.textContent, 'GPA Calculator');
  assert.equal(btn.textContent, 'Check Answer');
  assert.equal(inp.getAttribute('placeholder'), 'e.g. -200000');

  // 2. Norwegian-source page translating NB -> EN and restoring NB
  const nbEnv = loadI18nSandbox({ sourceLang: 'nb', languages: ['nb-NO'] });
  assert.equal(nbEnv.StudyI18n.getSourceLang(), 'nb');
  assert.equal(nbEnv.StudyI18n.getLang(), 'nb');
  assert.equal(nbEnv.StudyI18n.translateString('Tidligere eksamener', 'en'), 'Past Exams');
  assert.equal(nbEnv.StudyI18n.translateString('Oppgave 2 av 8', 'en'), 'Question 2 of 8');
  assert.equal(nbEnv.StudyI18n.translateString('Stryk 18.5%', 'en'), 'Fail 18.5%');
  assert.equal(nbEnv.StudyI18n.translateString('7,5 stp', 'en'), '7,5 ECTS');

  const nbHeading = createMockNode(1, { tagName: 'H2' });
  nbHeading.appendChild(createMockNode(3, { value: 'Tidligere eksamener' }));
  nbEnv.body.appendChild(nbHeading);
  nbEnv.StudyI18n.setLang('en');
  assert.equal(nbHeading.textContent, 'Past Exams');
  nbEnv.StudyI18n.setLang('nb');
  assert.equal(nbHeading.textContent, 'Tidligere eksamener');

  // 3. Search crawler protection: Googlebot in auto mode always preserves SSR SOURCE_LANG
  const botNb = loadI18nSandbox({
    sourceLang: 'nb',
    userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    languages: ['en-US'],
  });
  assert.equal(botNb.StudyI18n.getMode(), 'auto');
  assert.equal(botNb.StudyI18n.getLang(), 'nb', 'Bot on nb SSR page must stay nb in auto mode');

  const botEn = loadI18nSandbox({
    sourceLang: 'en',
    userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    languages: ['nb-NO'],
  });
  assert.equal(botEn.StudyI18n.getLang(), 'en', 'Bot on en SSR page must stay en in auto mode');

  // 4. Legacy study-os-gpa-lang-v1 migrates to study-os-ui-lang-v1
  const migrated = loadI18nSandbox({
    sourceLang: 'nb',
    languages: ['nb-NO'],
    storage: { 'study-os-gpa-lang-v1': 'en' },
  });
  assert.equal(migrated.StudyI18n.getLang(), 'en');
  assert.equal(migrated.store.get('study-os-ui-lang-v1'), 'en');
});

test('StudyPdf Q1 auto-crop parses Q1/Part headings, tolerates baseline jitter, and disambiguates Part 1 vs Part 2', () => {
  const StudyPdf = loadPdfReaderSandbox();
  assert.equal(typeof StudyPdf.extractHeadingTarget, 'function');
  assert.equal(typeof StudyPdf.detectHeadingRange, 'function');

  // Short Q1 and Norwegian heading normalization
  assert.deepEqual({ ...StudyPdf.extractHeadingTarget({ questionTitle: 'Spring 2025 · Part 1 · Q1' }) }, {
    kind: 'question',
    number: 1,
    part: 1,
  });
  assert.deepEqual({ ...StudyPdf.extractHeadingTarget({ questionTitle: 'E24F · Del 2 · Oppgave 3' }) }, {
    kind: 'question',
    number: 3,
    part: 2,
  });
  assert.deepEqual({ ...StudyPdf.extractHeadingTarget({ label: 'Problem 4' }) }, {
    kind: 'problem',
    number: 4,
    part: null,
  });

  // Page with Part 1 -> Question 1 (with 2px vertical jitter between 'Question' and '1') -> Question 2 -> Part 2 -> Question 1
  const page = makeMockPage(800);
  const content = {
    items: [
      pdfItem(40, 80, 'Part 1: Multiple Choice'),
      pdfItem(40, 120, 'Question'),
      pdfItem(105, 122, '1'), // 2px baseline jitter on same line
      pdfItem(40, 150, 'Which curve shifts right when income rises?'),
      pdfItem(40, 320, 'Question 2'),
      pdfItem(40, 350, 'Compute elasticity of demand.'),
      pdfItem(40, 480, 'Part 2: Written Analysis'),
      pdfItem(40, 520, 'Question 1'),
      pdfItem(40, 550, 'Explain deadweight loss from a tariff.'),
    ],
  };

  // Part 1 Q1 should crop tightly between ~104/800 and ~305/800 (stopping before Question 2)
  const rPart1Q1 = StudyPdf.detectHeadingRange(
    { questionId: 'econ:q1', questionTitle: 'Spring 2025 · Part 1 · Q1' },
    page,
    content,
  );
  assert.ok(Array.isArray(rPart1Q1), 'Expected valid [top, bottom] range for Part 1 Q1');
  assert.ok(rPart1Q1[0] > 0.10 && rPart1Q1[0] < 0.16, `Unexpected top ${rPart1Q1[0]}`);
  assert.ok(rPart1Q1[1] > 0.35 && rPart1Q1[1] < 0.42, `Unexpected bottom ${rPart1Q1[1]}`);

  // Part 1 Q2 should stop at 'Part 2: Written Analysis' section break
  const rPart1Q2 = StudyPdf.detectHeadingRange(
    { questionId: 'econ:q2', questionTitle: 'Spring 2025 · Part 1 · Q2' },
    page,
    content,
  );
  assert.ok(Array.isArray(rPart1Q2), 'Expected valid range for Part 1 Q2');
  assert.ok(rPart1Q2[1] < 0.62, `Q2 should stop before Part 2 section break, got bottom=${rPart1Q2[1]}`);

  // Part 2 Q1 should disambiguate to the second Question 1 (bottom of page)
  const rPart2Q1 = StudyPdf.detectHeadingRange(
    { questionId: 'econ:p2q1', questionTitle: 'Spring 2025 · Part 2 · Q1' },
    page,
    content,
  );
  assert.ok(Array.isArray(rPart2Q1), 'Expected valid range for Part 2 Q1');
  assert.ok(rPart2Q1[0] > 0.60, `Expected Part 2 Q1 top > 0.60, got ${rPart2Q1[0]}`);
  assert.equal(rPart2Q1[1], 1);

  // Ambiguous Q1 without part hint returns null rather than mis-cropping
  const rAmbiguous = StudyPdf.detectHeadingRange(
    { questionId: 'econ:ambig', questionTitle: 'Spring 2025 · Q1' },
    page,
    content,
  );
  assert.equal(rAmbiguous, null);
});

test('Generated English SSR pages contain zero stray Norwegian leaks, Norwegian /uni/* pages are pure NB with EN toggles, and utility pages preserve noindex', () => {
  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-i18n-seo-'));
  try {
    execFileSync(
      'python3',
      ['tools/build_public_site.py', '--out', tmpDist],
      { cwd: REPO_ROOT, stdio: 'pipe' },
    );

    const englishPages = [
      'bi-oslo.html',
      'wiseflow-practice.html',
      'bi-canvas-timeedit-sync.html',
      'notes.html',
      'compare.html',
      'universities.html',
      'uni/canvas-lms.html',
      'courses/econ-2522.html',
      'courses/acct-2527.html',
      'courses/ob-2537.html',
      'courses/prog-3021.html',
      'courses/math-2588.html',
    ];
    const forbiddenLeaks = [
      'BI WISEflow Øving',
      'Øv på egen eksamens-PDF',
      'Karaktersnitt Kalkulator',
      'Emnebase &amp; Stryk %',
      'Ofte stilte spørsmål',
      'Tidligere eksamener',
      'Øv på eksamens-PDF',
    ];

    for (const rel of englishPages) {
      const raw = fs.readFileSync(path.join(tmpDist, rel), 'utf8');
      assert.match(raw, /<html[^>]*\blang="en"/, `${rel} should have lang="en"`);
      assert.match(raw, /class="seo-lang-pill"/, `${rel} must include .seo-lang-pill`);
      assert.match(raw, /js\/i18n\.js/, `${rel} must load js/i18n.js`);
      // Strip data-i18n-nb attributes & scripts so we strictly inspect visible SSR HTML
      const ssrVisible = raw
        .replace(/data-i18n-(?:[a-z-]+-)?nb="[^"]*"/g, '')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
      for (const leak of forbiddenLeaks) {
        assert.ok(!ssrVisible.includes(leak), `Stray Norwegian leak "${leak}" found in English SSR page ${rel}`);
      }
    }

    // Verify all 6 Norwegian /uni/*.html pages have pure NB SSR + data-i18n-en + pill + ../js/i18n.js
    const nbUniPages = ['uia', 'ntnu', 'uio', 'nhh', 'uib', 'oslomet'];
    const frankenLeaks = ['Quick summary:', 'Step 1:', 'Students — Canvas', 'Matched Study-OS Bank', 'Overlapping Exam Topics'];
    for (const slug of nbUniPages) {
      const rel = `uni/${slug}.html`;
      const raw = fs.readFileSync(path.join(tmpDist, rel), 'utf8');
      assert.match(raw, /<html[^>]*\blang="nb"[^>]*data-i18n-source="nb"/, `${rel} must declare lang="nb" and data-i18n-source="nb"`);
      assert.match(raw, /src="\.\.\/js\/i18n\.js/, `${rel} must load ../js/i18n.js`);
      assert.match(raw, /class="seo-lang-pill"/, `${rel} must include .seo-lang-pill`);
      assert.match(raw, /data-i18n-en="/, `${rel} must provide data-i18n-en attributes`);
      const ssrVisible = raw
        .replace(/data-i18n-(?:[a-z-]+-)?en="[^"]*"/g, '')
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
      for (const leak of frankenLeaks) {
        assert.ok(!ssrVisible.includes(leak), `English Franken-Hybrid leak "${leak}" found in Norwegian SSR page ${rel}`);
      }
    }

    // Verify GPA calculator uses unified key, legacy migration, i18n.js, and EN FAQs
    const gpaRaw = fs.readFileSync(path.join(tmpDist, 'gpa-calculator.html'), 'utf8');
    assert.match(gpaRaw, /var LANG_KEY = 'study-os-ui-lang-v1'/);
    assert.match(gpaRaw, /study-os-gpa-lang-v1/);
    assert.match(gpaRaw, /js\/i18n\.js/);
    assert.match(gpaRaw, /studyos:langchange/);
    assert.match(gpaRaw, /data-i18n-en="Course Grades &amp; Fail %"/);
    assert.match(gpaRaw, /data-i18n-en="Past Exams"/);
    assert.match(gpaRaw, /data-i18n-en="BI Oslo \(7\.5 ECTS\)"/);
    assert.match(gpaRaw, /data-i18n-en="How is university GPA calculated in Norway/);
    assert.match(gpaRaw, /data-i18n-en="Are my grades saved on a server\?"/);

    // Verify 5 utility & legal pages load i18n.js, include .seo-lang-pill, and keep noindex
    for (const utilRel of ['404.html', 'privacy.html', 'terms.html', 'canvas-connect.html', 'tutor-bridge.html']) {
      const raw = fs.readFileSync(path.join(tmpDist, utilRel), 'utf8');
      assert.match(raw, /<meta\s+name="robots"\s+content="noindex/i, `${utilRel} must keep noindex meta tag`);
      assert.match(raw, /class="seo-lang-pill"/, `${utilRel} must include .seo-lang-pill`);
      assert.match(raw, /js\/i18n\.js/, `${utilRel} must load js/i18n.js`);
      assert.match(raw, /data-i18n-nb="/, `${utilRel} must include declarative data-i18n-nb translations`);
    }
  } finally {
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});
