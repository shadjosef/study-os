import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const OFFICIAL_GRADES_SRC = readFileSync(
  new URL('../app/public/js/official-grades.js', import.meta.url),
  'utf8'
);
const MY_GRADES_KEY = 'studyos-my-logged-grades-v1';

function loadOfficialGrades({ initialStorage = {}, devModeActive = false, fetchImpl = null } = {}) {
  const store = new Map(Object.entries(initialStorage));
  const fetchCalls = [];
  const toasts = [];
  let isDev = Boolean(devModeActive);

  const localStorage = {
    getItem(k) {
      return store.has(String(k)) ? store.get(String(k)) : null;
    },
    setItem(k, v) {
      store.set(String(k), String(v));
    },
    removeItem(k) {
      store.delete(String(k));
    },
    clear() {
      store.clear();
    },
  };

  const document = {
    documentElement: {
      dataset: {
        communityApi: 'https://community.studyos.example',
      },
    },
    getElementById: () => null,
    createElement: () => ({ addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }),
    body: { appendChild() {} },
  };

  const fetch = async (url, options) => {
    fetchCalls.push({ url: String(url), options });
    if (fetchImpl) return fetchImpl(url, options);
    throw new Error(`Unexpected fetch during test: ${url}`);
  };

  const window = {
    document,
    localStorage,
    crypto: globalThis.crypto,
    fetch,
    URL,
    StudyUI: {
      devMode: {
        isActive: () => isDev,
      },
      toast: (msg) => toasts.push(String(msg)),
    },
  };
  window.window = window;

  const sandbox = vm.createContext({
    window,
    document,
    localStorage,
    crypto: globalThis.crypto,
    fetch,
    URL,
    setTimeout,
    clearTimeout,
    console,
  });

  vm.runInContext(OFFICIAL_GRADES_SRC, sandbox, { filename: 'official-grades.js' });

  return {
    api: window.StudyGradesMetrics,
    window,
    sandbox,
    store,
    fetchCalls,
    toasts,
    setDevMode(active) {
      isDev = Boolean(active);
    },
  };
}

test('official-grades.js performs zero network fetches on script load (lazy loading verified)', () => {
  const env = loadOfficialGrades();
  assert.ok(env.api, 'Expected window.StudyGradesMetrics to be registered');
  assert.equal(typeof env.api.mount, 'function');
  assert.equal(typeof env.api.openModalForCourse, 'function');
  assert.equal(typeof env.api.getLoggedGradeForCourse, 'function');
  assert.equal(typeof env.api.getAllLoggedGrades, 'function');
  assert.equal(typeof env.api.mergeLoggedGrades, 'function');
  assert.equal(typeof env.api.normCode, 'function');
  assert.equal(typeof env.api.computeOfficialPercentile, 'function');
  assert.equal(typeof env.api.computePersonalGpa, 'function');
  assert.equal(env.fetchCalls.length, 0, 'Must not fetch emnebase.json or live summary on script load');
});

test('normCode strips spaces and hyphens, uppercases, and preserves Norwegian letters', () => {
  const { api, fetchCalls } = loadOfficialGrades();
  assert.equal(api.normCode('BE-111'), 'BE111');
  assert.equal(api.normCode('EXC 3430'), 'EXC3430');
  assert.equal(api.normCode('  søk - 3420  '), 'SØK3420');
  assert.equal(api.normCode('EBA--1180'), 'EBA1180');
  assert.equal(api.normCode(''), '');
  assert.equal(api.normCode(null), '');
  assert.equal(api.normCode(undefined), '');
  assert.equal(fetchCalls.length, 0);
});

test('computeOfficialPercentile returns accurate topPct, beatPct, samePct for A-F and passPct for B/IB', () => {
  const { api, fetchCalls } = loadOfficialGrades();

  const afCourse = {
    code: 'EXC3430',
    scale: 'A-F',
    grade: 'C',
    avg: 2.75,
    failPct: 10.0,
    dist: [100, 200, 300, 200, 100, 100], // total = 1000
  };

  const resA = api.computeOfficialPercentile(afCourse, 'A');
  assert.ok(resA);
  assert.equal(resA.total, 1000);
  assert.equal(resA.topPct, 5);
  assert.equal(resA.beatPct, 90);
  assert.equal(resA.samePct, 10);
  assert.equal(resA.grade, 'A');
  assert.equal(resA.shortLabel, 'Top 5%');
  assert.match(resA.headline, /Top 5%.*beat 90%/);

  const resB = api.computeOfficialPercentile(afCourse, 'b'); // case-insensitive
  assert.equal(resB.topPct, 20);
  assert.equal(resB.beatPct, 70);
  assert.equal(resB.samePct, 20);
  assert.equal(resB.shortLabel, 'Top 20%');

  const resC = api.computeOfficialPercentile(afCourse, 'C');
  assert.equal(resC.topPct, 45);
  assert.equal(resC.beatPct, 40);
  assert.equal(resC.samePct, 30);

  const resF = api.computeOfficialPercentile(afCourse, 'F');
  assert.equal(resF.topPct, 95);
  assert.equal(resF.beatPct, 0);
  assert.equal(resF.samePct, 10);
  assert.equal(resF.shortLabel, 'Fail (10%)');
  assert.match(resF.headline, /^Fail \(F\)/);

  // Boundary clamp: ultra-rare A clamps topPct >= 1 and beatPct <= 99
  const rareACourse = {
    code: 'MAT1100',
    scale: 'A-F',
    grade: 'B',
    avg: 4.0,
    failPct: 0,
    dist: [1, 999, 0, 0, 0, 0],
  };
  const rareA = api.computeOfficialPercentile(rareACourse, 'A');
  assert.equal(rareA.topPct, 1);
  assert.equal(rareA.beatPct, 99);

  // Invalid grade on A-F scale returns null
  assert.equal(api.computeOfficialPercentile(afCourse, 'PASS'), null);
  assert.equal(api.computeOfficialPercentile(afCourse, 'G'), null);

  // Pass/Fail (B/IB) scale
  const pfCourse = {
    code: 'EXPHIL',
    scale: 'B/IB',
    failPct: 15.0,
    dist: [850, 150],
  };
  const resPass = api.computeOfficialPercentile(pfCourse, 'PASS');
  assert.ok(resPass);
  assert.equal(resPass.total, 1000);
  assert.equal(resPass.passPct, 85);
  assert.equal(resPass.failPct, 15);
  assert.equal(resPass.shortLabel, '85% passed');
  assert.match(resPass.headline, /Passed.*85%/);

  const resFail = api.computeOfficialPercentile(pfCourse, 'FAIL');
  assert.ok(resFail);
  assert.equal(resFail.passPct, 85);
  assert.equal(resFail.failPct, 15);
  assert.equal(resFail.shortLabel, '15% failed');
  assert.match(resFail.headline, /Failed.*15%/);

  // Invalid inputs fail safely
  assert.equal(api.computeOfficialPercentile(pfCourse, 'A'), null);
  assert.equal(api.computeOfficialPercentile(null, 'A'), null);
  assert.equal(api.computeOfficialPercentile({ scale: 'A-F', dist: [0, 0, 0, 0, 0, 0] }, 'A'), null);
  assert.equal(fetchCalls.length, 0);
});

test('computePersonalGpa computes weighted ECTS GPA across mixed A-F + PASS/FAIL courses and computes avgTopPct', () => {
  const { api, fetchCalls } = loadOfficialGrades();

  const dbhByKey = new Map([
    ['8241:EXC3430', { code: 'EXC3430', scale: 'A-F', credits: 7.5, grade: 'C', avg: 2.8, failPct: 10, dist: [100, 200, 300, 200, 100, 100] }], // A -> topPct 5
    ['1150:TDT4100', { code: 'TDT4100', scale: 'A-F', credits: 15, grade: 'C', avg: 2.8, failPct: 10, dist: [100, 200, 300, 200, 100, 100] }],  // C -> topPct 45
    ['1110:EXPHIL', { code: 'EXPHIL', scale: 'B/IB', credits: 10, failPct: 10, dist: [900, 100] }], // PASS -> excluded from GPA & avgTopPct
  ]);

  const records = {
    '8241:EXC3430': { grade: 'A', term: '2026-H', credits: 5 },    // DBH credits (7.5) take precedence -> 5 * 7.5 = 37.5
    '1150:TDT4100': { grade: 'C', term: '2026-V' },                // DBH credits (15) -> 3 * 15 = 45
    '8241:CUSTOM1': { grade: 'B', term: '2026-H', credits: 7.5 },  // No DBH -> rec.credits (7.5) -> 4 * 7.5 = 30
    '1110:EXPHIL': { grade: 'PASS', term: '2025-H' },              // DBH credits (10), PASS
    '8241:SEMINAR': { grade: 'FAIL', term: '2025-V', credits: 5 }, // rec.credits (5), FAIL
  };

  // Weighted GPA = (37.5 + 45 + 30) / (7.5 + 15 + 7.5) = 112.5 / 30 = 3.75 -> B
  // avgTopPct = round((5 + 45) / 2) = 25 across 2 DBH A-F courses
  const stats = api.computePersonalGpa(records, dbhByKey);
  assert.deepEqual({ ...stats }, {
    gpa: 3.75,
    letter: 'B',
    totalCredits: 45,
    afCredits: 30,
    afCount: 3,
    loggedCount: 5,
    avgTopPct: 25,
    topPctCount: 2,
  });

  // Empty records
  assert.deepEqual({ ...api.computePersonalGpa({}, dbhByKey) }, {
    gpa: null,
    letter: null,
    totalCredits: 0,
    afCredits: 0,
    afCount: 0,
    loggedCount: 0,
    avgTopPct: null,
    topPctCount: 0,
  });

  // PASS/FAIL-only records produce null GPA & null avgTopPct while still tracking totalCredits
  const pfOnly = api.computePersonalGpa({ '1110:EXPHIL': { grade: 'PASS', term: '2025-H' } }, dbhByKey);
  assert.equal(pfOnly.gpa, null);
  assert.equal(pfOnly.letter, null);
  assert.equal(pfOnly.afCredits, 0);
  assert.equal(pfOnly.afCount, 0);
  assert.equal(pfOnly.loggedCount, 1);
  assert.equal(pfOnly.totalCredits, 10);
  assert.equal(pfOnly.avgTopPct, null);
  assert.equal(pfOnly.topPctCount, 0);

  // Default 7.5 ECTS fallback when neither DBH nor record specifies credits
  const defaultCred = api.computePersonalGpa({ '8241:FALLBACK': { grade: 'A', term: '2026-H' } }, new Map());
  assert.equal(defaultCred.gpa, 5);
  assert.equal(defaultCred.letter, 'A');
  assert.equal(defaultCred.totalCredits, 7.5);
  assert.equal(defaultCred.afCredits, 7.5);
  assert.equal(fetchCalls.length, 0);
});

test("getLoggedGradeForCourse('math-2588', 'EBA 1181') finds 8241:EBA1180 synchronously without fetching", () => {
  const seeded = {
    '8241:EBA1180': {
      grade: 'A',
      term: '2026-V',
      scorePct: 93.5,
      credits: 7.5,
      title: 'Mathematics for Business',
      school: 'BI Oslo',
      updatedAt: '2026-06-15T10:00:00.000Z',
    },
  };
  const { api, fetchCalls } = loadOfficialGrades({
    initialStorage: { [MY_GRADES_KEY]: JSON.stringify(seeded) },
  });

  // Synchronous lookup before emnebase.json is ever loaded
  const hit = api.getLoggedGradeForCourse('math-2588', 'EBA 1181');
  assert.ok(hit, 'Expected synchronous match for math-2588 / EBA 1181');
  assert.equal(typeof hit.then, 'undefined', 'Must return synchronously, not a Promise');
  assert.equal(hit.key, '8241:EBA1180');
  assert.equal(hit.grade, 'A');
  assert.equal(hit.term, '2026-V');
  assert.equal(hit.scorePct, 93.5);
  assert.equal(hit.credits, 7.5);
  assert.equal(hit.updatedAt, '2026-06-15T10:00:00.000Z');
  assert.equal(hit.dbhCourse, null);
  assert.equal(hit.percentile, null);

  // Code-only alias without courseId also resolves synchronously via CODE_KEY_ALIASES
  const byCodeOnly = api.getLoggedGradeForCourse('', 'EBA 1181');
  assert.ok(byCodeOnly);
  assert.equal(byCodeOnly.key, '8241:EBA1180');
  assert.equal(byCodeOnly.grade, 'A');

  // Unlogged course returns null cleanly
  assert.equal(api.getLoggedGradeForCourse('unknown-1', 'XYZ 9999'), null);
  assert.equal(fetchCalls.length, 0, 'Synchronous lookup must trigger zero network fetches');
});

test('mergeLoggedGrades merges newest-wins, ignores malformed/prototype-pollution keys, and respects Dev Mode guard', () => {
  const initial = {
    '8241:EXC3430': {
      grade: 'B',
      term: '2026-H',
      scorePct: 81,
      credits: 7.5,
      title: 'Accounting',
      school: 'BI Oslo',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    '8241:EBA1180': {
      grade: 'A',
      term: '2026-V',
      scorePct: 94,
      credits: 7.5,
      title: 'Mathematics',
      school: 'BI Oslo',
      updatedAt: '2026-12-01T12:00:00.000Z',
    },
    '1150:TMA4100': {
      grade: 'B',
      term: '2026-H',
      updatedAt: '2026-12-01T08:00:00.000Z',
    },
  };

  const env = loadOfficialGrades({
    initialStorage: { [MY_GRADES_KEY]: JSON.stringify(initial) },
  });
  const { api, sandbox, store, fetchCalls, setDevMode } = env;

  // Build incoming map with genuine own "__proto__" key + malformed keys + newer/older/same timestamps
  const incoming = JSON.parse(`{
    "8241:EXC3430": {
      "grade": "A",
      "term": "2026-H",
      "scorePct": 92,
      "credits": 7.5,
      "title": "Financial Accounting",
      "school": "BI Oslo",
      "updatedAt": "2026-12-02T09:00:00.000Z"
    },
    "8241:EBA1180": {
      "grade": "C",
      "term": "2026-V",
      "scorePct": 70,
      "updatedAt": "2026-11-01T09:00:00.000Z"
    },
    "1150:TMA4100": {
      "grade": "D",
      "term": "2026-H",
      "credits": 7.5,
      "title": "Calculus 1",
      "school": "NTNU",
      "scorePct": 82,
      "updatedAt": "2026-12-01T08:00:00.000Z"
    },
    "1110:IN1000": {
      "grade": "A",
      "term": "2026-H",
      "credits": 10,
      "title": "Intro Programming",
      "school": "UiO",
      "updatedAt": "2026-12-02T11:00:00.000Z"
    },
    "__proto__": { "grade": "A", "term": "2026-H", "polluted": true, "updatedAt": "2026-12-05T00:00:00.000Z" },
    "constructor": { "grade": "A", "term": "2026-H", "updatedAt": "2026-12-05T00:00:00.000Z" },
    "prototype": { "grade": "A", "term": "2026-H", "updatedAt": "2026-12-05T00:00:00.000Z" },
    "bad": { "grade": "A", "term": "2026-H", "updatedAt": "2026-12-05T00:00:00.000Z" },
    "8241:BAD KEY!": { "grade": "A", "term": "2026-H", "updatedAt": "2026-12-05T00:00:00.000Z" },
    "8241:EXC9999": { "grade": "G", "term": "2026-H", "updatedAt": "2026-12-05T00:00:00.000Z" }
  }`);

  const changed = api.mergeLoggedGrades(incoming);
  assert.equal(changed, 3, 'Expected 3 changes: newer EXC3430, enriched TMA4100, and new IN1000');

  const merged = api.getAllLoggedGrades();
  assert.deepEqual(
    Object.keys(merged).sort(),
    ['1110:IN1000', '1150:TMA4100', '8241:EBA1180', '8241:EXC3430']
  );

  // Newer timestamp won
  assert.equal(merged['8241:EXC3430'].grade, 'A');
  assert.equal(merged['8241:EXC3430'].scorePct, 92);
  assert.equal(merged['8241:EXC3430'].updatedAt, '2026-12-02T09:00:00.000Z');

  // Older timestamp did NOT overwrite
  assert.equal(merged['8241:EBA1180'].grade, 'A');
  assert.equal(merged['8241:EBA1180'].scorePct, 94);
  assert.equal(merged['8241:EBA1180'].updatedAt, '2026-12-01T12:00:00.000Z');

  // Equal timestamp enriched missing metadata without overwriting existing grade
  assert.equal(merged['1150:TMA4100'].grade, 'B');
  assert.equal(merged['1150:TMA4100'].credits, 7.5);
  assert.equal(merged['1150:TMA4100'].title, 'Calculus 1');
  assert.equal(merged['1150:TMA4100'].school, 'NTNU');
  assert.equal(merged['1150:TMA4100'].scorePct, 82);

  // New course added
  assert.equal(merged['1110:IN1000'].grade, 'A');
  assert.equal(merged['1110:IN1000'].credits, 10);

  // No prototype pollution in either host or VM realm, and malformed keys absent from persisted JSON
  assert.equal(({}).polluted, undefined);
  assert.equal(vm.runInContext('({}).polluted', sandbox), undefined);
  const rawStored = store.get(MY_GRADES_KEY) || '';
  assert.equal(rawStored.includes('__proto__'), false);
  assert.equal(rawStored.includes('constructor'), false);
  assert.equal(rawStored.includes('BAD KEY!'), false);

  // Non-object inputs fail safely
  assert.equal(api.mergeLoggedGrades(null), 0);
  assert.equal(api.mergeLoggedGrades([]), 0);

  // Dev Mode sandbox guard blocks all writes and returns 0
  setDevMode(true);
  const beforeDevModeRaw = store.get(MY_GRADES_KEY);
  const devChanged = api.mergeLoggedGrades({
    '1240:BED1': {
      grade: 'A',
      term: '2026-H',
      credits: 7.5,
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
    '8241:EXC3430': {
      grade: 'F',
      term: '2026-H',
      updatedAt: '2026-12-10T00:00:00.000Z',
    },
  });
  assert.equal(devChanged, 0, 'Dev Mode ON must block mergeLoggedGrades and return 0');
  assert.equal(store.get(MY_GRADES_KEY), beforeDevModeRaw, 'Dev Mode ON must not mutate localStorage');
  assert.equal(api.getAllLoggedGrades()['1240:BED1'], undefined);
  assert.equal(api.getAllLoggedGrades()['8241:EXC3430'].grade, 'A');
  assert.equal(fetchCalls.length, 0);
});
