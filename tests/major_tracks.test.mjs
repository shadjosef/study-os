import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import {
  isNonCourseShell,
  detectMajorFromCourseList,
} from '../community/courses.mjs';

const MAJOR_TRACKS_SRC = readFileSync(
  new URL('../app/public/js/major-tracks.js', import.meta.url),
  'utf8'
);
const COMMUNITY_COURSES_SRC = readFileSync(
  new URL('../community/courses.mjs', import.meta.url),
  'utf8'
);
const EMNEBASE_RAW = readFileSync(
  new URL('../app/public/emnebase.json', import.meta.url),
  'utf8'
);
const EMNEBASE_DATA = JSON.parse(EMNEBASE_RAW);

function loadMajorTracks({ fetchImpl = null } = {}) {
  const fetchCalls = [];
  const fetch = async (url, options) => {
    fetchCalls.push({ url: String(url), options });
    if (fetchImpl) return fetchImpl(url, options);
    throw new Error(`Unexpected fetch during test: ${url}`);
  };

  const window = { fetch };
  window.window = window;

  const sandbox = vm.createContext({
    window,
    fetch,
    console,
  });

  vm.runInContext(MAJOR_TRACKS_SRC, sandbox, { filename: 'major-tracks.js' });

  return {
    api: window.StudyMajorTracks,
    window,
    sandbox,
    fetchCalls,
  };
}

test('major-tracks.js performs zero network fetches on script load and exposes expected API + all 17 curated tracks', () => {
  const { api, fetchCalls } = loadMajorTracks();
  assert.ok(api, 'Expected window.StudyMajorTracks to be registered');
  assert.ok(Array.isArray(api.MAJOR_TRACKS) && api.MAJOR_TRACKS.length === 17, `Expected 17 tracks, got ${api.MAJOR_TRACKS?.length}`);
  const expectedIds = [
    'bi-ds', 'bi-bba', 'bi-okad',
    'bi-eiendomsmegling', 'bi-forretningsjus', 'bi-regnskap', 'bi-finans', 'bi-markedsforing', 'bi-sivilokonom',
    'uia-okad', 'ntnu-data', 'ntnu-indok', 'nhh-okad', 'uio-inf',
    'uio-jus', 'uib-jus', 'uit-jus',
  ];
  const actualIds = api.MAJOR_TRACKS.map((t) => t.id);
  assert.equal(new Set(actualIds).size, 17, 'Track IDs must be unique');
  for (const id of expectedIds) {
    const tr = api.MAJOR_TRACKS.find((t) => t.id === id);
    assert.ok(tr, `Missing expected curated track: ${id}`);
    assert.ok(typeof tr.discipline === 'string' && tr.discipline.length > 0, `Track ${id} must define discipline`);
    assert.ok(Array.isArray(tr.current) && tr.current.length >= 3, `Track ${id} must have current courses`);
    assert.ok(Array.isArray(tr.future) && tr.future.length >= 3, `Track ${id} must have future courses`);
  }
  assert.equal(typeof api.normCode, 'function');
  assert.equal(typeof api.isProgramShellCourse, 'function');
  assert.equal(typeof api.detectMajorFromCourses, 'function');
  assert.equal(typeof api.getMajorTrack, 'function');
  assert.equal(typeof api.ensureDbhIndex, 'function');
  assert.equal(typeof api.getDbhEntry, 'function');
  assert.equal(typeof api.getSyncFreshness, 'function');
  assert.equal(fetchCalls.length, 0, 'Must perform zero network fetches on script load');
  assert.equal(api.getDbhEntry('EXC3430', '8241'), null, 'getDbhEntry returns null before index is loaded');
  assert.equal(fetchCalls.length, 0, 'getDbhEntry must not trigger implicit fetches');
});

test('MAJOR_DETECTION_RULES in major-tracks.js and community/courses.mjs are 100% identical in order and pattern', () => {
  const extractRules = (src, label) => {
    const m = src.match(/const MAJOR_DETECTION_RULES\s*=\s*(\[[\s\S]*?\]);/);
    assert.ok(m, `Could not find MAJOR_DETECTION_RULES in ${label}`);
    const rules = vm.runInNewContext(`(${m[1]})`);
    assert.ok(Array.isArray(rules) && rules.length >= 12, `Expected >= 12 detection rules in ${label}`);
    return Array.from(rules, (r) => ({
      source: String(r.re.source),
      flags: String(r.re.flags),
      major: String(r.major),
    }));
  };

  const clientRules = extractRules(MAJOR_TRACKS_SRC, 'app/public/js/major-tracks.js');
  const workerRules = extractRules(COMMUNITY_COURSES_SRC, 'community/courses.mjs');
  assert.deepEqual(clientRules, workerRules, 'MAJOR_DETECTION_RULES must be 100% identical between client and worker');
});

test('isProgramShellCourse and detectMajorFromCourses maintain full parity with community/courses.mjs', () => {
  const { api, fetchCalls } = loadMajorTracks();

  const dsAdminTopics = [
    'Generell informasjon',
    'Studie- og timeplan',
    'Læringsstøtte og ressurser',
    'Linjestyret',
  ];

  const shellCases = [
    { code: '', name: 'Bachelor in Data Science for Business', topics: dsAdminTopics, expected: true },
    { code: '', name: 'Bachelor in Data Science for Business', topics: [], expected: true },
    { code: '', name: 'Bachelor in Business Administration', topics: [], expected: true },
    { code: '', name: 'BI Oslo Programrom 2026', topics: dsAdminTopics, expected: true },
    { code: '', name: 'Campus Info Hub', topics: ['Generell informasjon', 'Linjestyret'], expected: true },
    { code: 'EXC3430', name: 'Fundamentals of Accounting and Finance', topics: ['Week 1', 'Week 2'], expected: false },
    { code: 'EBA3400', name: 'Programming, Data Extraction and Visualisation', topics: ['Python', 'SQL'], expected: false },
    { code: 'EXC3430', name: 'Fundamentals of Accounting and Finance', topics: dsAdminTopics, expected: false },
  ];

  for (const c of shellCases) {
    const clientRes = api.isProgramShellCourse(c);
    const workerRes = isNonCourseShell(c.code, c.name, c.topics);
    assert.equal(clientRes, c.expected, `Client isProgramShellCourse mismatch for "${c.name}" (${c.code})`);
    assert.equal(clientRes, workerRes, `Client/worker parity mismatch on isProgramShellCourse for "${c.name}"`);
  }

  const majorLists = [
    {
      label: 'BI Data Science program shell with admin modules + coded courses',
      courses: [
        { code: 'EXC3430', name: 'Fundamentals of Accounting and Finance' },
        { code: 'EBA3400', name: 'Programming, Data Extraction and Visualisation' },
        { code: '', name: 'Bachelor in Data Science for Business', topics: dsAdminTopics },
      ],
      expected: 'Data Science for Business',
    },
    {
      label: 'Bachelor in Business Administration',
      courses: [{ code: '', name: 'Bachelor in Business Administration' }],
      expected: 'BBA (Business Administration)',
    },
    {
      label: 'Økonomi og administrasjon',
      courses: [{ code: '', name: 'Økonomi og administrasjon' }],
      expected: 'Økonomi og administrasjon (ØkAd)',
    },
    {
      label: 'Indøk',
      courses: [{ code: '', name: 'Indøk' }],
      expected: 'Indøk (Industriell økonomi)',
    },
    {
      label: 'Datateknologi',
      courses: [{ code: '', name: 'Datateknologi' }],
      expected: 'Datateknologi / Informatikk',
    },
    {
      label: 'Eiendomsmegling precedes generic jus/økonomi',
      courses: [{ code: '', name: 'Bachelor i eiendomsmegling, jus og økonomi' }],
      expected: 'Eiendomsmegling',
    },
    {
      label: 'Forretningsjus precedes generic jus/rettsvitenskap',
      courses: [{ code: '', name: 'Bachelor i forretningsjus og økonomi' }],
      expected: 'Jus / Forretningsjus',
    },
    {
      label: 'Regnskap og revisjon precedes generic økonomi',
      courses: [{ code: '', name: 'Bachelor i økonomi, regnskap og revisjon' }],
      expected: 'Regnskap og revisjon',
    },
    {
      label: 'Master i revisjon',
      courses: [{ code: '', name: 'Master i revisjon' }],
      expected: 'Regnskap og revisjon',
    },
    {
      label: 'Siviløkonom (Norwegian)',
      courses: [{ code: '', name: 'Siviløkonom — BI Oslo' }],
      expected: 'Siviløkonom',
    },
    {
      label: 'Sivilokonom (ASCII)',
      courses: [{ code: '', name: 'Bachelor Sivilokonom' }],
      expected: 'Siviløkonom',
    },
    {
      label: 'Finans',
      courses: [{ code: '', name: 'Bachelor i finans' }],
      expected: 'Finans',
    },
    {
      label: 'Markedsføringsledelse -> Markedsføring / Marketing',
      courses: [{ code: '', name: 'Bachelor i markedsføringsledelse' }],
      expected: 'Markedsføring / Marketing',
    },
    {
      label: 'Marketing Management -> Markedsføring / Marketing',
      courses: [{ code: '', name: 'Bachelor in Marketing Management' }],
      expected: 'Markedsføring / Marketing',
    },
    {
      label: 'Master i rettsvitenskap -> Rettsvitenskap / Jus',
      courses: [{ code: '', name: 'Master i rettsvitenskap' }],
      expected: 'Rettsvitenskap / Jus',
    },
    {
      label: 'Real coded law/eiendomsmegling courses only (must not extract major)',
      courses: [
        { code: 'EMS3521', name: 'Eiendomsjus I' },
        { code: 'JUR3420', name: 'Forretningsjus' },
      ],
      expected: '',
    },
    {
      label: 'Real coded courses only (must not extract Finance)',
      courses: [
        { code: 'EXC3430', name: 'Fundamentals of Accounting and Finance' },
        { code: 'EBA3400', name: 'Programming, Data Extraction and Visualisation' },
      ],
      expected: '',
    },
    {
      label: 'Embedded code in title only (must not extract Finance)',
      courses: [
        { code: '', name: 'EXC 3430 Fundamentals of Accounting and Finance' },
        { code: '', name: 'EBA 3400 Programming, Data Extraction and Visualisation' },
      ],
      expected: '',
    },
    {
      label: 'Generic degree shell fallback',
      courses: [{ code: '', name: 'Bachelor in Marine Engineering' }],
      expected: 'Marine Engineering',
    },
    {
      label: 'Empty list',
      courses: [],
      expected: '',
    },
  ];

  for (const tc of majorLists) {
    const clientMajor = api.detectMajorFromCourses(tc.courses);
    const workerMajor = detectMajorFromCourseList(tc.courses);
    assert.equal(clientMajor, tc.expected, `Client detectMajorFromCourses failed for: ${tc.label}`);
    assert.equal(clientMajor, workerMajor, `Client/worker parity mismatch for: ${tc.label}`);
  }

  assert.equal(fetchCalls.length, 0);
});

test('getMajorTrack maps all curated school/major tracks accurately and returns null for unknown/custom', () => {
  const { api, fetchCalls } = loadMajorTracks();

  // BI Data Science: all 5 catalog courses
  const biDs = api.getMajorTrack('BI Oslo', 'Data Science for Business');
  assert.ok(biDs);
  assert.equal(biDs.id, 'bi-ds');
  assert.equal(biDs.inst, '8241');
  assert.deepEqual(
    [...biDs.catalogCourseIds],
    ['econ-2522', 'acct-2527', 'ob-2537', 'prog-3021', 'math-2588']
  );

  // BI BBA: ONLY econ-2522, acct-2527, ob-2537 (NOT prog-3021 or math-2588)
  const biBba = api.getMajorTrack('BI Oslo', 'BBA (Business Administration)');
  assert.ok(biBba);
  assert.equal(biBba.id, 'bi-bba');
  assert.equal(biBba.inst, '8241');
  assert.deepEqual([...biBba.catalogCourseIds], ['econ-2522', 'acct-2527', 'ob-2537']);
  assert.equal(biBba.catalogCourseIds.includes('prog-3021'), false);
  assert.equal(biBba.catalogCourseIds.includes('math-2588'), false);
  assert.equal(api.getMajorTrack('BI', 'BBA')?.id, 'bi-bba');

  // BI ØkAd
  const biOkad = api.getMajorTrack('BI Oslo', 'Økonomi og administrasjon (ØkAd)');
  assert.ok(biOkad);
  assert.equal(biOkad.id, 'bi-okad');
  assert.equal(biOkad.inst, '8241');
  assert.deepEqual([...biOkad.catalogCourseIds], ['econ-2522', 'acct-2527', 'ob-2537']);

  // UiA ØkAd
  const uiaOkad = api.getMajorTrack('UiA', 'Økonomi og administrasjon (ØkAd)');
  assert.ok(uiaOkad);
  assert.equal(uiaOkad.id, 'uia-okad');
  assert.equal(uiaOkad.inst, '1171');
  assert.ok(uiaOkad.current.some((c) => c.code === 'BE-111'));

  // NTNU Datateknologi
  const ntnuData = api.getMajorTrack('NTNU', 'Datateknologi / Informatikk');
  assert.ok(ntnuData);
  assert.equal(ntnuData.id, 'ntnu-data');
  assert.equal(ntnuData.inst, '1150');
  assert.ok(ntnuData.current.some((c) => c.code === 'TDT4110'));
  assert.ok(ntnuData.future.some((c) => c.code === 'BBAN4001'));

  // NTNU Indøk
  const ntnuIndok = api.getMajorTrack('NTNU', 'Indøk (Industriell økonomi)');
  assert.ok(ntnuIndok);
  assert.equal(ntnuIndok.id, 'ntnu-indok');
  assert.equal(ntnuIndok.inst, '1150');
  assert.ok(ntnuIndok.current.some((c) => c.code === 'TIØ4105'));

  // NHH ØkAd
  const nhhOkad = api.getMajorTrack('NHH', 'Økonomi og administrasjon (ØkAd)');
  assert.ok(nhhOkad);
  assert.equal(nhhOkad.id, 'nhh-okad');
  assert.equal(nhhOkad.inst, '1240');
  assert.ok(nhhOkad.current.some((c) => c.code === 'BED1'));

  // UiO Informatikk
  const uioInf = api.getMajorTrack('UiO', 'Informatikk');
  assert.ok(uioInf);
  assert.equal(uioInf.id, 'uio-inf');
  assert.equal(uioInf.inst, '1110');
  assert.ok(uioInf.current.some((c) => c.code === 'IN1000'));
  assert.equal(api.getMajorTrack('UiO', 'Datateknologi / Informatikk')?.id, 'uio-inf');

  // BI Oslo — 6 new curated flagship tracks
  const biEmg = api.getMajorTrack('BI Oslo', 'Eiendomsmegling');
  assert.ok(biEmg);
  assert.equal(biEmg.id, 'bi-eiendomsmegling');
  assert.equal(biEmg.inst, '8241');
  assert.equal(biEmg.discipline, 'eiendomsmegling');
  assert.deepEqual([...biEmg.catalogCourseIds], ['acct-2527']);
  assert.deepEqual([...biEmg.pinnedStatutes], ['emgl', 'emgf', 'avhl', 'buofl', 'esl', 'brl', 'tingl', 'husll', 'pbl', 'avtl']);
  assert.ok(biEmg.current.some((c) => c.code === 'EMS3416'));
  assert.ok(biEmg.future.some((c) => c.code === 'EMS3670'));
  assert.equal(api.getMajorTrack('BI Oslo', 'Bachelor i eiendomsmegling, jus og økonomi')?.id, 'bi-eiendomsmegling');

  const biJur = api.getMajorTrack('BI Oslo', 'Jus / Forretningsjus');
  assert.ok(biJur);
  assert.equal(biJur.id, 'bi-forretningsjus');
  assert.equal(biJur.inst, '8241');
  assert.equal(biJur.discipline, 'law');
  assert.deepEqual([...biJur.catalogCourseIds], ['acct-2527']);
  assert.deepEqual([...biJur.pinnedStatutes], ['avtl', 'kjl', 'fkjl', 'asl', 'sktl', 'mval', 'aml', 'mfl', 'krrl', 'skl']);
  assert.ok(biJur.current.some((c) => c.code === 'JUR3480'));
  assert.ok(biJur.future.some((c) => c.code === 'JUR3608'));
  assert.equal(api.getMajorTrack('BI Oslo', 'Forretningsjus og økonomi')?.id, 'bi-forretningsjus');

  const biReg = api.getMajorTrack('BI Oslo', 'Regnskap og revisjon');
  assert.ok(biReg);
  assert.equal(biReg.id, 'bi-regnskap');
  assert.equal(biReg.inst, '8241');
  assert.equal(biReg.discipline, 'accounting');
  assert.deepEqual([...biReg.catalogCourseIds], ['acct-2527']);
  assert.deepEqual([...biReg.pinnedStatutes], ['rskl', 'bfl', 'revl', 'sktl', 'mval', 'sktfvl', 'asl']);
  assert.ok(biReg.current.some((c) => c.code === 'BØK3532'));
  assert.ok(biReg.future.some((c) => c.code === 'BØK3632'));
  assert.equal(api.getMajorTrack('BI Oslo', 'Regnskap')?.id, 'bi-regnskap');

  const biFin = api.getMajorTrack('BI Oslo', 'Finans');
  assert.ok(biFin);
  assert.equal(biFin.id, 'bi-finans');
  assert.equal(biFin.inst, '8241');
  assert.equal(biFin.discipline, 'finance');
  assert.deepEqual([...biFin.catalogCourseIds], ['econ-2522', 'acct-2527']);
  assert.deepEqual([...biFin.pinnedStatutes], ['vphl', 'fal', 'asl', 'sktl']);
  assert.ok(biFin.current.some((c) => c.code === 'FIN3400'));
  assert.ok(biFin.future.some((c) => c.code === 'FIN3621'));
  assert.equal(api.getMajorTrack('BI Oslo', 'MSc Finance / Quantitative Finance')?.id, 'bi-finans');

  const biMrk = api.getMajorTrack('BI Oslo', 'Markedsføring / Marketing');
  assert.ok(biMrk);
  assert.equal(biMrk.id, 'bi-markedsforing');
  assert.equal(biMrk.inst, '8241');
  assert.equal(biMrk.discipline, 'marketing');
  assert.deepEqual([...biMrk.catalogCourseIds], ['ob-2537']);
  assert.deepEqual([...biMrk.pinnedStatutes], ['mfl', 'krrl', 'pop', 'åvl']);
  assert.ok(biMrk.current.some((c) => c.code === 'MRK3420'));
  assert.ok(biMrk.future.some((c) => c.code === 'JUR3631'));
  assert.equal(api.getMajorTrack('BI Oslo', 'Markedsføringsledelse')?.id, 'bi-markedsforing');

  const biSiv = api.getMajorTrack('BI Oslo', 'Siviløkonom');
  assert.ok(biSiv);
  assert.equal(biSiv.id, 'bi-sivilokonom');
  assert.equal(biSiv.inst, '8241');
  assert.equal(biSiv.discipline, 'econ');
  assert.deepEqual([...biSiv.catalogCourseIds], ['econ-2522', 'acct-2527', 'ob-2537']);
  assert.deepEqual([...biSiv.pinnedStatutes], ['asl', 'rskl', 'sktl', 'avtl']);
  assert.ok(biSiv.current.some((c) => c.code === 'MET1180'));
  assert.ok(biSiv.future.some((c) => c.code === 'MET1333'));
  assert.equal(api.getMajorTrack('BI Oslo', 'MSc Business / Siviløkonom')?.id, 'bi-sivilokonom');

  // UiO / UiB / UiT Rettsvitenskap (Master)
  const uioJus = api.getMajorTrack('UiO', 'Rettsvitenskap / Jus');
  assert.ok(uioJus);
  assert.equal(uioJus.id, 'uio-jus');
  assert.equal(uioJus.inst, '1110');
  assert.equal(uioJus.discipline, 'law');
  assert.deepEqual([...uioJus.pinnedStatutes], ['grl', 'avtl', 'kjl', 'fvl', 'skl', 'strl', 'tvl', 'asl']);
  assert.ok(uioJus.current.some((c) => c.code === 'JUS1111'));
  assert.ok(uioJus.future.some((c) => c.code === 'JUS4213'));
  assert.equal(api.getMajorTrack('Universitetet i Oslo', 'Rettsvitenskap')?.id, 'uio-jus');

  const uibJus = api.getMajorTrack('UiB', 'Rettsvitenskap / Jus');
  assert.ok(uibJus);
  assert.equal(uibJus.id, 'uib-jus');
  assert.equal(uibJus.inst, '1120');
  assert.equal(uibJus.discipline, 'law');
  assert.deepEqual([...uibJus.pinnedStatutes], ['grl', 'avtl', 'kjl', 'fvl', 'skl', 'strl', 'tvl']);
  assert.ok(uibJus.current.some((c) => c.code === 'JUS215'));
  assert.ok(uibJus.future.some((c) => c.code === 'JUS345'));
  assert.equal(api.getMajorTrack('Universitetet i Bergen', 'Jus')?.id, 'uib-jus');

  const uitJus = api.getMajorTrack('UiT', 'Rettsvitenskap / Jus');
  assert.ok(uitJus);
  assert.equal(uitJus.id, 'uit-jus');
  assert.equal(uitJus.inst, '1130');
  assert.equal(uitJus.discipline, 'law');
  assert.deepEqual([...uitJus.pinnedStatutes], ['grl', 'avtl', 'kjl', 'fvl', 'skl', 'strl', 'tvl']);
  assert.ok(uitJus.current.some((c) => c.code === 'JUR-0500'));
  assert.ok(uitJus.future.some((c) => c.code === 'JUR-2513'));
  assert.equal(api.getMajorTrack('Universitetet i Tromsø', 'Master i rettsvitenskap')?.id, 'uit-jus');

  // Unknown, custom, ambiguous, mismatched school, and prefer-not-to-say return null
  assert.equal(api.getMajorTrack('', 'Rettsvitenskap / Jus'), null);
  assert.equal(api.getMajorTrack('NTNU', 'Rettsvitenskap / Jus'), null);
  assert.equal(api.getMajorTrack('UiO', 'Eiendomsmegling'), null);
  assert.equal(api.getMajorTrack('BI Oslo', 'Custom Unknown Major'), null);
  assert.equal(api.getMajorTrack('Unknown University', 'Data Science for Business'), null);
  assert.equal(api.getMajorTrack('NTNU', 'BBA (Business Administration)'), null);
  assert.equal(api.getMajorTrack('BI Oslo', 'Prefer not to say'), null);
  assert.equal(api.getMajorTrack('', ''), null);
  assert.equal(api.getMajorTrack(null, undefined), null);

  assert.equal(fetchCalls.length, 0);
});

test('getSyncFreshness accurately flags > 14 days stale, <= 14 days fresh, and handles 0/null cleanly', () => {
  const { api, fetchCalls } = loadMajorTracks();
  const DAY_MS = 86_400_000;
  const now = Date.now();

  // Today (0 days)
  const today = api.getSyncFreshness(now - 60_000);
  assert.equal(today.stale, false);
  assert.equal(today.ageDays, 0);
  assert.equal(today.label, 'Synced today');

  // Yesterday (1 day)
  const yesterday = api.getSyncFreshness(now - (1 * DAY_MS + 60_000));
  assert.equal(yesterday.stale, false);
  assert.equal(yesterday.ageDays, 1);
  assert.equal(yesterday.label, 'Synced yesterday');

  // Exactly 14 days old -> NOT stale (<= 14 days)
  const day14 = api.getSyncFreshness(now - (14 * DAY_MS + 60_000));
  assert.equal(day14.stale, false);
  assert.equal(day14.ageDays, 14);
  assert.equal(day14.label, 'Synced 14d ago');

  // 15 days old -> stale (> 14 days)
  const day15 = api.getSyncFreshness(now - (15 * DAY_MS + 60_000));
  assert.equal(day15.stale, true);
  assert.equal(day15.ageDays, 15);
  assert.equal(day15.label, 'Synced 15d ago');

  // 45 days old -> stale with month label, also supports ISO strings
  const day45 = api.getSyncFreshness(new Date(now - (45 * DAY_MS + 60_000)).toISOString());
  assert.equal(day45.stale, true);
  assert.equal(day45.ageDays, 45);
  assert.equal(day45.label, 'Synced 1mo ago');

  // 0 / null / undefined / invalid inputs handled cleanly
  for (const invalid of [0, null, undefined, '', -5000, Number.NaN]) {
    const res = api.getSyncFreshness(invalid);
    assert.deepEqual({ ...res }, { stale: false, ageDays: null, label: '' });
  }

  assert.equal(fetchCalls.length, 0);
});

test('ensureDbhIndex fetches real emnebase.json once and getDbhEntry resolves target courses and fallbacks cleanly', async () => {
  const { api, fetchCalls } = loadMajorTracks({
    fetchImpl: async (url) => {
      assert.equal(String(url), './emnebase.json');
      return {
        ok: true,
        status: 200,
        async json() {
          return EMNEBASE_DATA;
        },
      };
    },
  });

  // Concurrent + sequential calls must only invoke fetch ONCE
  const [r1, r2] = await Promise.all([api.ensureDbhIndex(), api.ensureDbhIndex()]);
  const r3 = await api.ensureDbhIndex();
  assert.equal(r1, true);
  assert.equal(r2, true);
  assert.equal(r3, true);
  assert.equal(fetchCalls.length, 1, 'ensureDbhIndex must fetch emnebase.json exactly once');

  // EXC3430 (BI Oslo / 8241)
  const exc3430 = api.getDbhEntry('EXC3430', '8241');
  assert.ok(exc3430, 'Expected EXC3430 in emnebase.json');
  assert.equal(exc3430.code, 'EXC3430');
  assert.equal(exc3430.inst, '8241');
  assert.equal(typeof exc3430.avg, 'number');
  assert.ok(exc3430.total > 0);
  assert.ok(exc3430.grade.length > 0);

  // EBA1181 auto-aliases to EBA1180 for BI Oslo (8241); bogus codes still return null
  const eba1181Auto = api.getDbhEntry('EBA1181', '8241');
  assert.ok(eba1181Auto, 'Expected EBA1181 to auto-resolve to EBA1180 for BI (8241)');
  assert.equal(eba1181Auto.code, 'EBA1180');
  assert.equal(eba1181Auto.inst, '8241');
  assert.ok(eba1181Auto.total > 0);
  assert.equal(api.getDbhEntry('EBA9999', '8241'), null, 'Unknown BI code should still return null');
  const eba1181 = api.getDbhEntry('EBA1181', '8241', 'EBA1180');
  assert.ok(eba1181, 'Expected EBA1181 to resolve via explicit fallback EBA1180');
  assert.equal(eba1181.code, 'EBA1180');
  assert.equal(eba1181.inst, '8241');
  assert.ok(eba1181.total > 0);

  // BE-111 (UiA 1171) — both hyphenated and normalized forms
  const be111 = api.getDbhEntry('BE-111', '1171');
  assert.ok(be111, 'Expected BE-111 for UiA (1171)');
  assert.equal(be111.code, 'BE-111');
  assert.equal(be111.inst, '1171');
  assert.ok(be111.total > 0);
  assert.equal(api.getDbhEntry('BE111', 'UiA')?.code, 'BE-111');

  // TDT4110 (NTNU 1150)
  const tdt4110 = api.getDbhEntry('TDT4110', '1150');
  assert.ok(tdt4110, 'Expected TDT4110 for NTNU (1150)');
  assert.equal(tdt4110.code, 'TDT4110');
  assert.equal(tdt4110.inst, '1150');
  assert.ok(tdt4110.total > 0);

  // BBAN4001 (NTNU 1150)
  const bban4001 = api.getDbhEntry('BBAN4001', '1150');
  assert.ok(bban4001, 'Expected BBAN4001 for NTNU (1150)');
  assert.equal(bban4001.code, 'BBAN4001');
  assert.equal(bban4001.inst, '1150');
  assert.ok(bban4001.total > 0);

  // BED1 (NHH 1240)
  const bed1 = api.getDbhEntry('BED1', '1240');
  assert.ok(bed1, 'Expected BED1 for NHH (1240)');
  assert.equal(bed1.code, 'BED1');
  assert.equal(bed1.inst, '1240');
  assert.ok(bed1.total > 0);

  // IN1000 (UiO 1110)
  const in1000 = api.getDbhEntry('IN1000', '1110');
  assert.ok(in1000, 'Expected IN1000 for UiO (1110)');
  assert.equal(in1000.code, 'IN1000');
  assert.equal(in1000.inst, '1110');
  assert.ok(in1000.total > 0);

  // Verify EVERY course in all 9 new curated tracks resolves against real HK-dir DBH emnebase.json
  const newTrackIds = [
    'bi-eiendomsmegling',
    'bi-forretningsjus',
    'bi-regnskap',
    'bi-finans',
    'bi-markedsforing',
    'bi-sivilokonom',
    'uio-jus',
    'uib-jus',
    'uit-jus',
  ];
  for (const id of newTrackIds) {
    const tr = api.MAJOR_TRACKS.find((t) => t.id === id);
    assert.ok(tr, `Expected track ${id}`);
    for (const item of [...tr.current, ...tr.future]) {
      const hit = api.getDbhEntry(item.code, tr.inst, item.dbhCode || '');
      assert.ok(hit, `Expected DBH entry in emnebase.json for ${id} course ${item.code} (inst ${tr.inst})`);
      assert.equal(hit.inst, tr.inst);
      assert.ok(hit.total > 0, `Expected positive student total for ${item.code} (inst ${tr.inst})`);
    }
  }

  // Cross-institution isolation & unknown codes
  assert.equal(api.getDbhEntry('EXC3430', '1150'), null);
  assert.equal(api.getDbhEntry('NONEXISTENT9999', '8241'), null);

  // Repeated ensureDbhIndex() after lookups still triggers zero extra fetches
  assert.equal(await api.ensureDbhIndex(), true);
  assert.equal(fetchCalls.length, 1);
});
