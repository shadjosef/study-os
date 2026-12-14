import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadOfficialGradesApi() {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/official-grades.js'), 'utf8');
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
    setItem: (k, v) => store.set(String(k), String(v)),
    removeItem: (k) => store.delete(String(k)),
  };
  const document = {
    documentElement: { dataset: { communityApi: 'https://community.studyos.example' } },
    getElementById: () => null,
    createElement: () => ({ addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }),
    body: { appendChild() {} },
  };
  const window = { document, localStorage, crypto: globalThis.crypto, URL };
  window.window = window;
  const sandbox = vm.createContext({ window, document, localStorage, crypto: globalThis.crypto, URL, setTimeout, clearTimeout, console });
  vm.runInContext(src, sandbox, { filename: 'official-grades.js' });
  return window.StudyGradesMetrics;
}

test('Official Grades course modal renders Median + Pass Avg KPI metrics, interactive A-F distribution & 5-year dual-axis SVG charts, MED pill, and Emnebase deep link', () => {
  const js = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/official-grades.js'), 'utf8');
  assert.match(js, /function buildEmnebaseCourseHref\(dbh, courseObj\)/);
  assert.match(js, /function resolveEmnebaseHref\(query = ''\)/);
  assert.match(js, /https:\/\/studyos\.no\/emnebase\.html/);
  assert.match(js, /id="mc-og-emnebase-link"/);
  assert.match(js, /function computeDbhDistSummary\(dbh\)/);
  assert.match(js, /function buildModalMetricsStripHtml\(dbh\)/);
  assert.match(js, /<small>Median Grade<\/small>/);
  assert.match(js, /<small>Pass Avg \(A–E\)<\/small>/);
  assert.match(js, /function buildModalDistSvgChartHtml\(dbh, myGrade = ''\)/);
  assert.match(js, /YOU · MED/);
  assert.match(js, />MED<\/text>/);
  assert.match(js, /function buildModalTrendSvgChartHtml\(dbh\)/);
  assert.match(js, /function wireModalCharts\(rootEl\)/);
  assert.match(js, /distSlot\.innerHTML = buildModalDistSvgChartHtml\(dbh, g\)/);

  const css = fs.readFileSync(path.resolve(process.cwd(), 'app/public/styles.css'), 'utf8');
  assert.match(css, /\.mc-og-emnebase-btn\s*\{/);
  assert.match(css, /\.mc-og-modal-kpis\s*\{/);
  assert.match(css, /\.mc-og-chart-card\s*\{/);
  assert.match(css, /\.mc-og-svg-chart\s*\{/);
  assert.match(css, /\.mc-og-svg-fail-bar\s*\{/);
  assert.match(css, /\.mc-og-svg-bar-grp:focus-visible[\s\S]*outline:\s*none\s*!important/);
  assert.match(css, /\.mc-og-svg-med-pill\s*\{/);
});

test('computeDbhDistSummary calculates exact discrete Median, Passing Mean GPA (A-E), Mode, and Pass/Fail stats', () => {
  const api = loadOfficialGradesApi();
  assert.equal(typeof api.computeDbhDistSummary, 'function');

  // EXC 3460: skewed left by F=0 — Mean incl. F is C (3.30), but Median is B (4.0) and Pass Avg (A-E) is B (3.53)
  const exc3460 = api.computeDbhDistSummary({
    code: 'EXC3460',
    scale: 'A-F',
    avg: 3.30,
    grade: 'C',
    failPct: 6.4,
    total: 1233,
    dist: [302, 343, 257, 169, 83, 79],
  });
  assert.equal(exc3460.isAf, true);
  assert.equal(exc3460.total, 1233);
  assert.equal(exc3460.medianLetter, 'B');
  assert.equal(exc3460.medianPoints, 4);
  assert.equal(exc3460.medianBarKey, 'B');
  assert.equal(exc3460.passAvg, 3.53);
  assert.equal(exc3460.passAvgLetter, 'B');
  assert.equal(exc3460.modeLetter, 'B');
  assert.ok(Math.abs(exc3460.abPct - 52.31) < 0.1);

  // EXC 3430: heavy fail tail (24%) — Mean incl. F is D (1.97), Median is D (2.0), Pass Avg (A-E) is 2058/793 = C (2.60)
  const exc3430 = api.computeDbhDistSummary({
    code: 'EXC3430',
    scale: 'A-F',
    avg: 1.97,
    grade: 'D',
    failPct: 24.0,
    total: 1044,
    dist: [79, 111, 203, 210, 190, 251],
  });
  assert.equal(exc3430.medianLetter, 'D');
  assert.equal(exc3430.medianPoints, 2);
  assert.equal(exc3430.medianBarKey, 'D');
  assert.equal(exc3430.passAvg, 2.6);
  assert.equal(exc3430.passAvgLetter, 'C');
  assert.equal(exc3430.modeLetter, 'F');

  // Even total straddling B and C -> exact half-point median B/C (3.5)
  const straddle = api.computeDbhDistSummary({
    code: 'TEST101',
    scale: 'A-F',
    dist: [0, 50, 50, 0, 0, 0],
  });
  assert.equal(straddle.medianLetter, 'B/C');
  assert.equal(straddle.medianPoints, 3.5);
  assert.equal(straddle.medianBarKey, 'B');
  assert.equal(straddle.passAvg, 3.5);
  assert.equal(straddle.passAvgLetter, 'B');

  // Pass/Fail course
  const pf = api.computeDbhDistSummary({
    code: 'PF101',
    scale: 'B/IB',
    failPct: 10.0,
    total: 200,
    dist: [180, 20],
  });
  assert.equal(pf.isAf, false);
  assert.equal(pf.medianLetter, 'Pass');
  assert.equal(pf.passAvg, null);
  assert.equal(pf.failPct, 10);
});

test('Emnebase mirrors Median Grade, Pass Avg (A-E), MED SVG pill, and focus-outline suppression', () => {
  const ebJs = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/emnebase.js'), 'utf8');
  assert.match(ebJs, /medianLabel/);
  assert.match(ebJs, /medianPoints/);
  assert.match(ebJs, /passAvgLetter/);
  assert.match(ebJs, /t\('Mediankarakter', 'Median Grade'\)/);
  assert.match(ebJs, /t\('Bestått-snitt \(A–E\)', 'Pass Avg \(A–E\)'\)/);
  assert.match(ebJs, /t\('DIN · MED', 'YOU · MED'\)/);
  assert.match(ebJs, /class="eb-svg-med-pill"/);

  const ebCss = fs.readFileSync(path.resolve(process.cwd(), 'app/public/emnebase.css'), 'utf8');
  assert.match(ebCss, /\.eb-svg-bar-group:focus-visible[\s\S]*outline:\s*none\s*!important/);
  assert.match(ebCss, /\.eb-svg-med-pill\s*\{/);
  assert.match(ebCss, /\.eb-grade-subnum\s*\{/);
});
