import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import worker from '../../community/worker.mjs';
import {
  INST_META,
  BI_VERIFIED_SEEDS,
  resolveInstMeta,
  cleanExamCourseCode,
  lookupVerifiedSeed,
  htmlToLines,
  readBoundedHtml,
  fetchAllowlistedHtml,
  parseAssessmentText,
  parseNtnuExamHtml,
  parseUibExamHtml,
  parseOsloMetExamHtml,
  extractOsloMetTermUrl,
  extractUioCourseUrl,
  parseUioExamHtml,
  buildExamFormatCacheKey,
  fetchExamFormat,
} from '../../community/exam_format.mjs';
import {
  cleanExamFormat,
  mergeExamFormat,
  ensureCommunityCourseColumns,
} from '../../community/courses.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const SCHEMA_SQL = await fs.readFile(path.join(REPO_ROOT, 'community/schema.sql'), 'utf8');
const BG_JS_PATH = path.join(REPO_ROOT, 'canvas-sync-extension/background.js');

const ALLOWED_ORIGIN = 'https://studyos.no';
const ALT_ORIGIN = 'https://shadjosef.github.io';
const DESKTOP_ORIGIN = 'http://127.0.0.1:8765';
const WORKER_URL = 'https://study-os-community.example.workers.dev';

async function sha256Hex(str) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function createSqliteD1(schemaSql = SCHEMA_SQL) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schemaSql);

  function wrapStatement(sql, bound = []) {
    return {
      _sql: sql,
      _bound: bound,
      bind(...args) {
        return wrapStatement(sql, args);
      },
      async first() {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...bound);
        return row === undefined ? null : { ...row };
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const rows = stmt.all(...bound).map((r) => ({ ...r }));
        return { results: rows };
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const res = stmt.run(...bound);
        return { meta: { changes: Number(res?.changes || 0) } };
      },
    };
  }

  return {
    sqlite,
    prepare(sql) {
      return wrapStatement(sql, []);
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) {
        if (/^\s*SELECT\b/i.test(s._sql)) {
          out.push(await s.all());
        } else {
          out.push(await s.run());
        }
      }
      return out;
    },
  };
}

function makeMockCache() {
  const store = new Map();
  const savedKeys = [];
  const savedResponses = new Map();
  return {
    store,
    savedKeys,
    savedResponses,
    async match(req) {
      const key = typeof req === 'string' ? req : req.url;
      const entry = store.get(key);
      return entry ? entry.clone() : undefined;
    },
    async put(req, res) {
      const key = typeof req === 'string' ? req : req.url;
      savedKeys.push(key);
      savedResponses.set(key, res.clone());
      store.set(key, res.clone());
    },
  };
}

function makeEnv(db = null, overrides = {}) {
  const fallbackDb = {
    prepare() {
      return {
        bind() { return this; },
        async first() { return null; },
        async all() { return { results: [] }; },
        async run() { return { meta: { changes: 1 } }; },
      };
    },
  };
  return {
    WEB_ORIGIN: ALLOWED_ORIGIN,
    WEB_ADDITIONAL_ORIGIN: ALT_ORIGIN,
    DB: db || fallbackDb,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Realistic Official University HTML Fixtures
// ---------------------------------------------------------------------------

const NTNU_SINGLE_SCHOOL_HTML = `
<!DOCTYPE html><html lang="nb-NO"><body>
<div class="course-facts">
  <div class="course-fact">
    <span class="course-fact-label">Vurderingsordning</span>
    <span class="course-fact-value">Skriftlig skoleeksamen</span>
  </div>
</div>
<h4 class="h3 course-exam-heading2">Ordinær eksamen - Vår 2027</h4>
<h5 class="h4 exam-form">Skriftlig skoleeksamen </h5>
<div class="exam-container">
  <span class="exam-item exam-fact-label">Vekting</span>
  <span class="exam-item">100/100</span>
  <span class="exam-item exam-fact-label">Hjelpemiddel</span>
  <span class="exam-item"><a href="https://i.ntnu.no/wiki/hjelpemidler" title="C: Spesifiserte trykte og håndskrevne hjelpemidler tillatt. Bestemt, enkel kalkulator tillatt.">Kode C</a></span>
  <span class="exam-item exam-fact-label">Varighet</span>
  <span class="exam-item">4 timer</span>
</div>
<h4 class="h3 course-exam-heading2">Utsatt eksamen - Sommer 2027</h4>
<h5 class="h4 exam-form">Muntlig eksamen</h5>
<div class="exam-container">
  <span class="exam-item exam-fact-label">Vekting</span>
  <span class="exam-item">100/100</span>
</div>
</body></html>`;

const NTNU_MIXED_HOME_SCHOOL_HTML = `
<!DOCTYPE html><html lang="nb-NO"><body>
<div class="course-fact">
  <span class="course-fact-label">Vurderingsordning</span>
  <span class="course-fact-value">Hjemmeeksamen og skriftlig skoleeksamen</span>
</div>
<h4 class="h3 course-exam-heading2">Ordinær eksamen - Høst 2026</h4>
<h5 class="h4 exam-form">Hjemmeeksamen</h5>
<div class="exam-container">
  <span class="exam-item exam-fact-label">Vekting</span>
  <span class="exam-item">40/100</span>
  <span class="exam-item exam-fact-label">Varighet</span>
  <span class="exam-item">48 timer</span>
</div>
<h5 class="h4 exam-form">Skriftlig skoleeksamen</h5>
<div class="exam-container">
  <span class="exam-item exam-fact-label">Vekting</span>
  <span class="exam-item">60/100</span>
  <span class="exam-item exam-fact-label">Hjelpemiddel</span>
  <span class="exam-item"><a title="D: Ingen trykte eller håndskrevne hjelpemidler tillatt. Bestemt, enkel kalkulator tillatt.">Kode D</a></span>
  <span class="exam-item exam-fact-label">Varighet</span>
  <span class="exam-item">3 timer</span>
</div>
</body></html>`;

const UIB_PORTFOLIO_HTML = `
<!DOCTYPE html><html lang="nn"><body>
<dl>
  <dt>Vurderingsordning</dt>
  <dd>Mappevurdering med skriftleg eksamen og oppgåver</dd>
  <dt>Varigheit</dt>
  <dd>4 timar</dd>
</dl>
<details>
  <summary><h2>Vurderingsformer</h2></summary>
  <div class="accordion__main">
    <p>I emnet nyttar ein følgjande vurderingsformer:</p>
    <p>Mappevurdering. Mappa består av innleveringar og skriftleg skuleeksamen (4 timar). Både innleveringar og eksamen må vere bestått.</p>
  </div>
</details>
<details>
  <summary><h2>Hjelpemiddel til eksamen</h2></summary>
  <div class="accordion__main">Bøker frå litteraturlista og opp til 6 tosidige A4 ark med eigne notat.</div>
</details>
</body></html>`;

const OSLOMET_HOME_EXAM_HTML = `
<!DOCTYPE html><html lang="nb"><body>
<ul>
  <li class="statisk-artikkel-accordion">
    <h2 tabindex="0" class="sa-t-header toggler-header"> Vurdering og eksamen </h2>
    <div class="clearfix"></div>
    <div class="sa-t-content toggler-content">
      <p>Individual multiple choice home exam over 24 hours.</p>
      <p>The exam is only given in English.</p>
    </div>
  </li>
  <li class="statisk-artikkel-accordion">
    <h2 tabindex="0" class="sa-t-header toggler-header"> Hjelpemidler ved eksamen </h2>
    <div class="clearfix"></div>
    <div class="sa-t-content toggler-content">
      <p>All support materials are allowed for the final exam.</p>
    </div>
  </li>
</ul>
</body></html>`;

const UIO_SEARCH_HTML = `
<!DOCTYPE html><html lang="no"><body>
<table>
  <tr><td><a href="https://evil.example/studier/emner/matnat/ifi/IN1000/">Spoofed SSRF Host</a></td></tr>
  <tr><td><a href="/studier/emner/sv/oekonomi/ECFIN1000/index.html">ECFIN1000 – Finans</a></td></tr>
  <tr><td><a href="/studier/emner/matnat/ifi/nedlagte-emner/IN1000/index.html">IN1000 (nedlagt)</a></td></tr>
  <tr><td><a href="/studier/emner/matnat/ifi/IN1000/index.html">IN1000 – Introduksjon til objektorientert programmering</a></td></tr>
</table>
</body></html>`;

const UIO_COURSE_HTML = `
<!DOCTYPE html><html lang="no"><body>
<h2 id="exam" class="vrtx-fs-infotype-title">Eksamen</h2>
<div class="vrtx-fs-infotype-content">
  <p>4 timers avsluttende <a href="http://www.uio.no/studier/eksamen/inspera/">skriftlig digital eksamen</a>. Alle obligatoriske oppgaver må være godkjente for å kunne gå opp til eksamen.</p>
  <p>Som eksamensforsøk i dette emnet teller også forsøk i følgende tilsvarende emner: INF1000.</p>
</div>
<h3 id="exam_allowed_resources" class="vrtx-fs-infotype-title">Hjelpemidler til eksamen</h3>
<div class="vrtx-fs-infotype-content">Alle trykte og skrevne.</div>
</body></html>`;

// ---------------------------------------------------------------------------
// 1. parseAssessmentText (Norwegian & English Exam Descriptions)
// ---------------------------------------------------------------------------
test('parseAssessmentText parses Norwegian & English home, mixed, NTNU, UiB portfolio, fractions, and rejects noise', () => {
  // 100% Home Exam (48h)
  const home100 = parseAssessmentText('100% hjemmeeksamen (48 timer). Alle hjelpemidler tillatt.');
  assert.ok(home100);
  assert.equal(home100.primaryType, 'home');
  assert.equal(home100.isHomeExam, true);
  assert.equal(home100.homeExamPct, 100);
  assert.equal(home100.duration, '48h');
  assert.equal(home100.shortLabel, 'Home Exam 48h · 100%');
  assert.equal(home100.aids, 'Alle hjelpemidler');
  assert.equal(home100.parts.length, 1);

  // 40% Home Exam + 60% Written School Exam (English)
  const mixedEn = parseAssessmentText('40% take-home exam (72 hours) and 60% written exam (3-hour). Closed book.');
  assert.ok(mixedEn);
  assert.equal(mixedEn.primaryType, 'mixed');
  assert.equal(mixedEn.isHomeExam, true);
  assert.equal(mixedEn.homeExamPct, 40);
  assert.equal(mixedEn.shortLabel, 'Home Exam 72h · 40% + School Exam 3h · 60%');
  assert.equal(mixedEn.parts.length, 2);
  assert.equal(mixedEn.parts[0].type, 'home');
  assert.equal(mixedEn.parts[0].weightPct, 40);
  assert.equal(mixedEn.parts[0].duration, '72h');
  assert.equal(mixedEn.parts[1].type, 'school');
  assert.equal(mixedEn.parts[1].weightPct, 60);
  assert.equal(mixedEn.parts[1].duration, '3h');
  assert.equal(mixedEn.aids, 'Ingen hjelpemidler');

  // NTNU prose: 4 timer + 100/100 + Hjelpemiddelkode D
  const ntnuText = parseAssessmentText('Skriftlig skoleeksamen, 4 timer. Vekting: 100/100. Hjelpemiddelkode D.');
  assert.ok(ntnuText);
  assert.equal(ntnuText.primaryType, 'school');
  assert.equal(ntnuText.isHomeExam, false);
  assert.equal(ntnuText.homeExamPct, null);
  assert.equal(ntnuText.duration, '4h');
  assert.equal(ntnuText.shortLabel, 'School Exam 4h · 100%');
  assert.ok(ntnuText.aids.includes('(D)'), `Expected NTNU aid code D, got: ${ntnuText.aids}`);

  // UiB Nynorsk Mappevurdering
  const uibText = parseAssessmentText('Mappevurdering. Mappa består av innleveringar og skriftleg skuleeksamen (4 timar).');
  assert.ok(uibText);
  assert.equal(uibText.primaryType, 'portfolio');
  assert.equal(uibText.isHomeExam, false);
  assert.equal(uibText.homeExamPct, null);
  assert.equal(uibText.duration, '4h');

  // Fractions: 1/3 + 2/3
  const frac = parseAssessmentText('Semesteroppgave (1/3) og skriftlig skoleeksamen (2/3, 4 timer). Lovsamling tillatt.');
  assert.ok(frac);
  assert.equal(frac.primaryType, 'mixed');
  assert.equal(frac.parts.length, 2);
  assert.equal(frac.parts[0].type, 'assignment');
  assert.equal(frac.parts[0].weightPct, 33);
  assert.equal(frac.parts[1].type, 'school');
  assert.equal(frac.parts[1].weightPct, 67);
  assert.equal(frac.parts[1].duration, '4h');
  assert.equal(frac.aids, 'Lovsamling');

  // 3-day Home Exam + pass-threshold % NOT misread as exam weight
  const days = parseAssessmentText('Individuell hjemmeeksamen over 3 dager. Det kreves minst 40% riktig for å bestå.');
  assert.ok(days);
  assert.equal(days.primaryType, 'home');
  assert.equal(days.isHomeExam, true);
  assert.equal(days.homeExamPct, 100);
  assert.equal(days.duration, '3d');
  assert.equal(days.shortLabel, 'Home Exam 3d · 100%');

  // Mandatory prerequisites must not become graded assignments
  const prereq = parseAssessmentText('4 timers avsluttende skriftlig digital eksamen. Alle obligatoriske oppgaver må være godkjente for å kunne gå opp til eksamen.');
  assert.ok(prereq);
  assert.equal(prereq.primaryType, 'school');
  assert.equal(prereq.parts.length, 1);
  assert.equal(prereq.shortLabel, 'School Exam 4h · 100%');

  // Generic non-assessment text returns null
  assert.equal(parseAssessmentText('Welcome to Economics 101. Lectures take place on Mondays in room B2.'), null);
  assert.equal(parseAssessmentText(''), null);
});

// ---------------------------------------------------------------------------
// 2. Verified BI Seeds & Prototype-Key Safety
// ---------------------------------------------------------------------------
test('BI verified seed map & INST_META are prototype-safe and serve all 5 verified BI courses instantly', async () => {
  assert.equal(Object.getPrototypeOf(BI_VERIFIED_SEEDS), null);
  assert.equal(Object.getPrototypeOf(INST_META), null);
  assert.equal(Object.keys(INST_META).length, 21);

  for (const protoKey of ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'prototype']) {
    assert.equal(resolveInstMeta(protoKey), null);
    assert.equal(lookupVerifiedSeed(protoKey, 'EXC3420'), null);
    assert.equal(lookupVerifiedSeed('8241', protoKey), null);
  }

  const eba3400 = lookupVerifiedSeed('8241', 'eba 3400');
  assert.ok(eba3400);
  assert.equal(eba3400.ok, true);
  assert.equal(eba3400.degraded, false);
  assert.equal(eba3400.shortLabel, 'Home Exam 3h · 40%');
  assert.equal(eba3400.isHomeExam, true);
  assert.equal(eba3400.homeExamPct, 40);
  assert.equal(eba3400.duration, '3h');
  assert.equal(eba3400.aids, '7-package Python whitelist · no AI tools');
  assert.equal(eba3400.parts.length, 2);
  assert.equal(eba3400.source, 'BI Study-OS Verified');

  const exc3420 = lookupVerifiedSeed('8241', 'EXC3420');
  assert.ok(exc3420);
  assert.equal(exc3420.shortLabel, 'School Exam 3h · 100%');
  assert.equal(exc3420.isHomeExam, false);
  assert.equal(exc3420.homeExamPct, null);
  assert.equal(exc3420.aids, 'BI-approved calculator');

  assert.equal(lookupVerifiedSeed('8241', 'EXC3430').shortLabel, 'School Exam 3h · 100%');
  assert.equal(lookupVerifiedSeed('8241', 'EXC3460').shortLabel, 'School Exam 3h · 100% MCQ');
  assert.equal(lookupVerifiedSeed('8241', 'EBA1181').shortLabel, 'School Exam 3h · 100%');

  // Verify HTTP endpoint serves verified BI seed with zero network fetch
  let fetchCalled = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { fetchCalled = true; throw new Error('Should not fetch for BI seed'); };
  try {
    const res = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=8241&code=EBA3400`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), makeEnv());
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
    assert.equal(res.headers.get('Cache-Control'), 'public, max-age=86400');
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.isHomeExam, true);
    assert.equal(body.homeExamPct, 40);
    assert.equal(fetchCalled, false);

    // Prototype keys on HTTP endpoint: bad inst -> 400; code=__proto__ -> 400; code=constructor -> safe non-seed
    const badInst = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=__proto__&code=TDT4100`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), makeEnv());
    assert.equal(badInst.status, 400);

    const badCode = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=8241&code=__proto__`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), makeEnv());
    assert.equal(badCode.status, 400);

    const ctorCode = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=8241&code=constructor`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), makeEnv());
    assert.equal(ctorCode.status, 200);
    const ctorBody = await ctorCode.json();
    assert.equal(ctorBody.ok, false);
    assert.equal(ctorBody.parts.length, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

// ---------------------------------------------------------------------------
// 3. Live Official HTML Parsers (NTNU, UiB, UiO, OsloMet) + SSRF Guard
// ---------------------------------------------------------------------------
test('Live HTML parsers extract structured exam formats for NTNU, UiB, UiO (with SSRF guard), and OsloMet', async () => {
  // Direct parser unit assertions
  const ntnuSingle = parseNtnuExamHtml(NTNU_SINGLE_SCHOOL_HTML);
  assert.ok(ntnuSingle);
  assert.equal(ntnuSingle.shortLabel, 'School Exam 4h · 100%');
  assert.equal(ntnuSingle.primaryType, 'school');
  assert.equal(ntnuSingle.isHomeExam, false);
  assert.equal(ntnuSingle.parts.length, 1, 'Utsatt eksamen resit block must not duplicate parts');
  assert.ok(ntnuSingle.aids.includes('kalkulator'), `Expected NTNU Kode C title description, got: ${ntnuSingle.aids}`);

  const ntnuMixed = parseNtnuExamHtml(NTNU_MIXED_HOME_SCHOOL_HTML);
  assert.ok(ntnuMixed);
  assert.equal(ntnuMixed.primaryType, 'mixed');
  assert.equal(ntnuMixed.isHomeExam, true);
  assert.equal(ntnuMixed.homeExamPct, 40);
  assert.equal(ntnuMixed.shortLabel, 'Home Exam 48h · 40% + School Exam 3h · 60%');
  assert.equal(ntnuMixed.parts.length, 2);

  const uibParsed = parseUibExamHtml(UIB_PORTFOLIO_HTML);
  assert.ok(uibParsed);
  assert.equal(uibParsed.primaryType, 'portfolio');
  assert.equal(uibParsed.duration, '4h');
  assert.ok(uibParsed.aids.includes('Bøker'));

  const oslometParsed = parseOsloMetExamHtml(OSLOMET_HOME_EXAM_HTML);
  assert.ok(oslometParsed);
  assert.equal(oslometParsed.primaryType, 'home');
  assert.equal(oslometParsed.isHomeExam, true);
  assert.equal(oslometParsed.homeExamPct, 100);
  assert.equal(oslometParsed.duration, '24h');
  assert.equal(oslometParsed.shortLabel, 'Home Exam 24h · 100%');
  assert.ok(oslometParsed.aids.toLowerCase().includes('all support materials'));

  // UiO link resolver must reject evil.example & ECFIN1000 & prefer active over nedlagte-emner
  assert.equal(
    extractUioCourseUrl(UIO_SEARCH_HTML, 'IN1000'),
    'https://www.uio.no/studier/emner/matnat/ifi/IN1000/'
  );
  assert.equal(
    extractUioCourseUrl('<a href="https://evil.example/studier/emner/matnat/ifi/IN1000/">Evil</a>', 'IN1000'),
    ''
  );

  const uioParsed = parseUioExamHtml(UIO_COURSE_HTML);
  assert.ok(uioParsed);
  assert.equal(uioParsed.primaryType, 'school');
  assert.equal(uioParsed.duration, '4h');
  assert.equal(uioParsed.shortLabel, 'School Exam 4h · 100%');
  assert.equal(uioParsed.aids, 'Alle trykte og skrevne.');

  // End-to-end mocked live fetch for all 4 universities
  const fetchedUrls = [];
  const mockFetch = async (url) => {
    const s = String(url);
    fetchedUrls.push(s);
    if (s === 'https://www.ntnu.no/studier/emner/TDT4100') {
      return new Response(NTNU_SINGLE_SCHOOL_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
    }
    if (s === 'https://www.uib.no/studier/emner/inf100') {
      return new Response(UIB_PORTFOLIO_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
    }
    if (s === 'https://student.oslomet.no/studier/-/studieinfo/emne/DATA1100') {
      return new Response(OSLOMET_HOME_EXAM_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
    }
    if (s === 'https://www.uio.no/studier/emner/alle/?query=IN1000') {
      return new Response(UIO_SEARCH_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
    }
    if (s === 'https://www.uio.no/studier/emner/matnat/ifi/IN1000/') {
      return new Response(UIO_COURSE_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
    }
    return new Response('Not found', { status: 404 });
  };

  const rNtnu = await fetchExamFormat('1150', 'TDT4100', { fetchImpl: mockFetch, cache: null });
  assert.equal(rNtnu.ok, true);
  assert.equal(rNtnu.source, 'NTNU Emnebeskrivelse');
  assert.equal(rNtnu.shortLabel, 'School Exam 4h · 100%');

  const rUib = await fetchExamFormat('1120', 'INF100', { fetchImpl: mockFetch, cache: null });
  assert.equal(rUib.ok, true);
  assert.equal(rUib.source, 'UiB Emnebeskrivelse');
  assert.equal(rUib.primaryType, 'portfolio');

  const rOslomet = await fetchExamFormat('1175', 'DATA1100', { fetchImpl: mockFetch, cache: null });
  assert.equal(rOslomet.ok, true);
  assert.equal(rOslomet.source, 'OsloMet Emnebeskrivelse');
  assert.equal(rOslomet.isHomeExam, true);
  assert.equal(rOslomet.homeExamPct, 100);

  const rUio = await fetchExamFormat('1110', 'IN1000', { fetchImpl: mockFetch, cache: null });
  assert.equal(rUio.ok, true);
  assert.equal(rUio.source, 'UiO Emnebeskrivelse');
  assert.equal(rUio.officialUrl, 'https://www.uio.no/studier/emner/matnat/ifi/IN1000/');
  assert.equal(rUio.shortLabel, 'School Exam 4h · 100%');
  assert.equal(fetchedUrls.some((u) => u.includes('evil.example')), false);
});

// ---------------------------------------------------------------------------
// 4. D1 Persistence via POST /courses/sync, GET /courses & D1 Fallback Lookup
// ---------------------------------------------------------------------------
test('POST /courses/sync sanitizes & merges examFormat without clobbering, exposes on GET /courses, and powers GET /courses/exam-format D1 fallback', async () => {
  const db = createSqliteD1(SCHEMA_SQL);
  const token = 'soc1_' + 'a'.repeat(64);
  const tokenHash = await sha256Hex(token);
  await db.prepare(`
    INSERT INTO profiles(id, token_hash, nickname, school, tos_accepted_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind('p-nhh-1', tokenHash, 'NhhStudent', 'NHH', Date.now()).run();

  const env = makeEnv(db);

  // Sanitizer unit checks
  assert.equal(cleanExamFormat(null), null);
  assert.equal(cleanExamFormat({}), null);
  assert.equal(cleanExamFormat({ shortLabel: 'X', primaryType: 'bogus', parts: [] }), null);
  const sanitized = cleanExamFormat({
    shortLabel: 'Home Exam 48h · 40% + School Exam 3h · 60%'.repeat(5),
    primaryType: 'mixed',
    isHomeExam: true,
    homeExamPct: 40,
    duration: '48h',
    aids: 'Alle hjelpemidler'.repeat(15),
    summary: 'Official summary text. '.repeat(25),
    evilProp: '<script>alert(1)</script>',
    parts: [
      { type: 'home', label: 'Home Exam', weightPct: 40, duration: '48h' },
      { type: 'school', label: 'School Exam', weightPct: 60, duration: '3h' },
      { type: 'invalid_type', label: 'Ignored', weightPct: 10, duration: '' },
      { type: 'oral', label: 'Oral', weightPct: 999, duration: '30m' },
    ],
  });
  assert.ok(sanitized);
  assert.ok(sanitized.shortLabel.length <= 120);
  assert.ok(sanitized.aids.length <= 140);
  assert.ok(sanitized.summary.length <= 280);
  assert.equal('evilProp' in sanitized, false);
  assert.equal(sanitized.parts.length, 3);
  assert.equal(sanitized.parts[2].weightPct, null, 'Out-of-range weightPct > 100 must become null');

  // 1) First classmate syncs NHH course BED020 with rich examFormat
  const richFormat = {
    shortLabel: 'Home Exam 48h · 40% + School Exam 3h · 60%',
    primaryType: 'mixed',
    isHomeExam: true,
    homeExamPct: 40,
    duration: '48h',
    aids: 'Lovsamling',
    parts: [
      { type: 'home', label: 'Home Exam', weightPct: 40, duration: '48h' },
      { type: 'school', label: 'School Exam', weightPct: 60, duration: '3h' },
    ],
    summary: '40% 48-hour home exam + 60% 3-hour written school exam.',
  };

  const sync1 = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      source: 'canvas',
      sharePublic: true,
      canvasOrigin: 'https://canvas.nhh.no',
      capturedAt: '2026-12-01T12:00:00Z',
      courses: [
        {
          id: '4201',
          code: 'BED020',
          name: 'BED020 Bedriftsøkonomisk analyse',
          topics: ['Mikroøkonomi', 'Markedslikevekt'],
          examFormat: richFormat,
        },
      ],
    }),
  }), env);
  assert.equal(sync1.status, 200);
  const sync1Body = await sync1.json();
  assert.equal(sync1Body.ok, true);
  assert.equal(sync1Body.createdCount, 1);

  // 2) Second classmate syncs SAME course with empty/missing examFormat -> MUST NOT clobber rich format!
  const sync2 = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      source: 'canvas',
      sharePublic: true,
      canvasOrigin: 'https://canvas.nhh.no',
      capturedAt: '2026-12-01T12:15:00Z',
      courses: [
        {
          id: '4201',
          code: 'BED020',
          name: 'BED020 Bedriftsøkonomisk analyse',
          topics: ['Makroøkonomi'],
          examFormat: null,
        },
      ],
    }),
  }), env);
  assert.equal(sync2.status, 200);

  // 3) GET /courses returns persisted examFormat intact
  const listRes = await worker.fetch(new Request(`${WORKER_URL}/courses?school=NHH`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.courses.length, 1);
  assert.equal(listBody.courses[0].examFormat.shortLabel, richFormat.shortLabel);
  assert.equal(listBody.courses[0].examFormat.isHomeExam, true);
  assert.equal(listBody.courses[0].examFormat.homeExamPct, 40);

  // 4) GET /courses/exam-format?inst=1240&code=BED020 serves D1 community fallback!
  const fmtRes = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=1240&code=BED020`, {
    method: 'GET',
    headers: { Origin: DESKTOP_ORIGIN },
  }), env);
  assert.equal(fmtRes.status, 200);
  assert.equal(fmtRes.headers.get('Access-Control-Allow-Origin'), DESKTOP_ORIGIN);
  const fmtBody = await fmtRes.json();
  assert.equal(fmtBody.ok, true);
  assert.equal(fmtBody.degraded, false);
  assert.equal(fmtBody.inst, '1240');
  assert.equal(fmtBody.code, 'BED020');
  assert.equal(fmtBody.shortLabel, richFormat.shortLabel);
  assert.equal(fmtBody.isHomeExam, true);
  assert.equal(fmtBody.homeExamPct, 40);
  assert.equal(fmtBody.source, 'Community Canvas Sync');

  // 5) Legacy DB without exam_format_json safely migrates via ensureCommunityCourseColumns
  const legacyDb = createSqliteD1(`
    CREATE TABLE community_courses (
      course_key TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      canvas_id TEXT NOT NULL DEFAULT '',
      canvas_origin TEXT NOT NULL DEFAULT '',
      school TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'approved',
      last_seen_at INTEGER NOT NULL DEFAULT 0,
      topics_json TEXT NOT NULL DEFAULT '[]',
      ed_course_id TEXT NOT NULL DEFAULT '',
      ed_host TEXT NOT NULL DEFAULT '',
      contributor_count INTEGER NOT NULL DEFAULT 1,
      sync_count INTEGER NOT NULL DEFAULT 1,
      verified INTEGER NOT NULL DEFAULT 0
    );
  `);
  await ensureCommunityCourseColumns(legacyDb);
  const cols = legacyDb.sqlite.prepare('PRAGMA table_info(community_courses)').all().map((c) => c.name);
  assert.ok(cols.includes('exam_format_json'), 'ensureCommunityCourseColumns must add exam_format_json');
});

// ---------------------------------------------------------------------------
// 5. Neutral Cloudflare Edge Cache (No CORS Leakage) + Non-Caching of Degraded Errors
// ---------------------------------------------------------------------------
test('GET /courses/exam-format uses neutral Edge Cache without CORS leakage and never caches degraded or missing results', async () => {
  const mockCache = makeMockCache();
  const fetched = [];
  const origFetch = globalThis.fetch;
  const origCaches = globalThis.caches;

  globalThis.caches = { default: mockCache };
  globalThis.fetch = async (url) => {
    const s = String(url);
    fetched.push(s);
    if (s === 'https://www.ntnu.no/studier/emner/TDT4100') {
      return new Response(NTNU_SINGLE_SCHOOL_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
    }
    if (s === 'https://www.ntnu.no/studier/emner/FAIL500') {
      return new Response('Upstream error', { status: 503 });
    }
    if (s === 'https://www.ntnu.no/studier/emner/TIMEOUT9') {
      throw new DOMException('Aborted', 'AbortError');
    }
    return new Response('<html><body>No exam section</body></html>', { status: 200 });
  };

  try {
    const env = makeEnv();

    // Forbidden origin rejected with 403
    const evil = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=1150&code=TDT4100`, {
      method: 'GET',
      headers: { Origin: 'https://evil.example' },
    }), env);
    assert.equal(evil.status, 403);

    // POST rejected with 405
    const postRes = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=1150&code=TDT4100`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }), env);
    assert.equal(postRes.status, 405);

    // Missing params -> 400
    const missing = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=1150`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(missing.status, 400);

    // 1st request from ALLOWED_ORIGIN fetches NTNU & stores neutrally in Edge Cache
    const r1 = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=1150&code=tdt4100`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
    assert.equal(r1.headers.get('Cache-Control'), 'public, max-age=86400');
    const b1 = await r1.json();
    assert.equal(b1.ok, true);
    assert.equal(b1.shortLabel, 'School Exam 4h · 100%');
    assert.equal(fetched.length, 1);

    // Inspect cached Response: canonical neutral key & ZERO CORS/auth headers
    const expectedKey = buildExamFormatCacheKey('1150', 'TDT4100').url;
    assert.equal(expectedKey, 'https://studyos.internal/exam-format/v1/1150/TDT4100');
    assert.deepEqual(mockCache.savedKeys, [expectedKey]);
    const cachedRes = mockCache.savedResponses.get(expectedKey);
    assert.ok(cachedRes);
    assert.equal(cachedRes.headers.get('Access-Control-Allow-Origin'), null, 'Edge Cache must NEVER store ACAO');
    assert.equal(cachedRes.headers.get('Authorization'), null);
    assert.equal(cachedRes.headers.get('Cache-Control'), 'public, max-age=86400');

    // 2nd request from ALT_ORIGIN hits Edge Cache (no upstream fetch!) and reflects ALT_ORIGIN
    const r2 = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=1150&code=TDT4100`, {
      method: 'GET',
      headers: { Origin: ALT_ORIGIN },
    }), env);
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get('Access-Control-Allow-Origin'), ALT_ORIGIN);
    assert.equal(fetched.length, 1, 'Expected cache hit with zero additional upstream fetches');

    // Degraded 503 & Timeout responses MUST return officialUrl, no-store, and NEVER enter Edge Cache
    const deg503 = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=1150&code=FAIL500`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(deg503.status, 200);
    assert.equal(deg503.headers.get('Cache-Control'), 'no-store');
    const deg503Body = await deg503.json();
    assert.equal(deg503Body.ok, false);
    assert.equal(deg503Body.degraded, true);
    assert.equal(deg503Body.officialUrl, 'https://www.ntnu.no/studier/emner/FAIL500');

    const degTimeout = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=1150&code=TIMEOUT9`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(degTimeout.status, 200);
    assert.equal(degTimeout.headers.get('Cache-Control'), 'no-store');
    const degTimeoutBody = await degTimeout.json();
    assert.equal(degTimeoutBody.ok, false);
    assert.equal(degTimeoutBody.degraded, true);
    assert.equal(degTimeoutBody.officialUrl, 'https://www.ntnu.no/studier/emner/TIMEOUT9');

    // Non-matching page (ok: false, degraded: false) MUST also not be cached
    const missRes = await worker.fetch(new Request(`${WORKER_URL}/courses/exam-format?inst=1150&code=EMPTY101`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    const missBody = await missRes.json();
    assert.equal(missBody.ok, false);
    assert.equal(missBody.degraded, false);

    assert.deepEqual(mockCache.savedKeys, [expectedKey], 'Degraded and ok:false responses must NEVER be cached');
  } finally {
    globalThis.fetch = origFetch;
    globalThis.caches = origCaches;
  }
});

// ---------------------------------------------------------------------------
// 6. Canvas Extension collectCanvas() Lightweight Assessment Extraction
// ---------------------------------------------------------------------------
test('collectCanvas() extracts non-personal examFormat from syllabus_body and front_page in isolated execution context', async () => {
  const bgSource = await fs.readFile(BG_JS_PATH, 'utf8');
  const extractCtx = vm.createContext({
    chrome: {
      alarms: { onAlarm: { addListener() {} }, create() {}, clear() {} },
      tabs: { onUpdated: { addListener() {} }, query: async () => [] },
      runtime: {
        onStartup: { addListener() {} },
        onInstalled: { addListener() {} },
        onMessage: { addListener() {} },
        onMessageExternal: { addListener() {} },
        getURL: (p) => `chrome-extension://test/${p}`,
      },
      storage: {
        local: { get: async () => ({}), set: async () => {}, remove: async () => {} },
        session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
      },
      action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
      permissions: { contains: async () => false },
    },
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(bgSource, extractCtx);
  const collectCanvasSource = vm.runInContext('collectCanvas.toString()', extractCtx);

  class MiniDOMParser {
    parseFromString() {
      return { querySelectorAll: () => [] };
    }
  }
  const jsonRes = (body) => new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

  const tabCtx = vm.createContext({
    location: { origin: 'https://canvas.nhh.no', hostname: 'canvas.nhh.no', protocol: 'https:' },
    DOMParser: MiniDOMParser,
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('/api/v1/courses?')) {
        return jsonRes([
          {
            id: 901,
            name: 'SAM1 Samfunnsøkonomi',
            course_code: 'SAM1',
            workflow_state: 'available',
            syllabus_body: `
              <p>Contact: teacher@nhh.no (hjemmeeksamen questions)</p>
              <p>Assessment: Home exam (40%, 48 hours) and Written school exam (60%, 3 hours). Lovsamling allowed.</p>
            `,
          },
          {
            id: 902,
            name: 'BED2 Regnskap',
            course_code: 'BED2',
            workflow_state: 'available',
            syllabus_body: '',
          },
          {
            id: 903,
            name: 'FIE400 Finance',
            course_code: 'FIE400',
            workflow_state: 'available',
            syllabus_body: '<p>Welcome to FIE400! Lectures every Tuesday.</p>',
          },
        ]);
      }
      if (s.includes('/courses/902/front_page')) {
        return jsonRes({
          body: '<h2>Vurdering</h2><p>Mappevurdering (100%)</p>',
        });
      }
      return jsonRes([]);
    },
    AbortSignal,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
  });

  const res = await vm.runInContext(`(${collectCanvasSource})()`, tabCtx);
  assert.ok(res.snapshot, `collectCanvas failed: ${res.error}`);

  const c901 = res.snapshot.courses.find((c) => c.id === '901');
  assert.ok(c901.examFormat);
  assert.equal(c901.examFormat.primaryType, 'mixed');
  assert.equal(c901.examFormat.isHomeExam, true);
  assert.equal(c901.examFormat.homeExamPct, 40);
  assert.equal(c901.examFormat.summary.includes('teacher@nhh.no'), false, 'Email lines must be excluded');

  const c902 = res.snapshot.courses.find((c) => c.id === '902');
  assert.ok(c902.examFormat);
  assert.equal(c902.examFormat.primaryType, 'portfolio');
  assert.equal(c902.examFormat.shortLabel, 'Portfolio · 100%');

  const c903 = res.snapshot.courses.find((c) => c.id === '903');
  assert.equal(c903.examFormat, undefined);
});

// ---------------------------------------------------------------------------
// 7. Adversarial Audit Regression Tests (Findings #1, #2, #3)
// ---------------------------------------------------------------------------
test('Finding #1: fetchAllowlistedHtml blocks off-origin 302 before issuing a second fetch and extractOsloMetTermUrl blocks path traversal', async () => {
  // 1a. Off-origin 302 Location: https://evil.example/ must be rejected BEFORE any second fetch
  let fetchCalls = 0;
  let canceled = false;
  const mockOffOriginFetch = async (url, init) => {
    fetchCalls += 1;
    assert.equal(init.redirect, 'manual', 'fetchAllowlistedHtml must use redirect: manual');
    return {
      ok: false,
      status: 302,
      url: String(url),
      headers: new Headers({ Location: 'https://evil.example/internal' }),
      body: {
        cancel() {
          canceled = true;
          return Promise.resolve();
        },
      },
    };
  };

  await assert.rejects(
    () => fetchAllowlistedHtml(mockOffOriginFetch, 'https://www.ntnu.no/studier/emner/TDT4100', 'www.ntnu.no'),
    /Blocked off-host upstream redirect/
  );
  assert.equal(fetchCalls, 1, 'Off-origin redirect must fail before issuing a second fetch');
  assert.equal(canceled, true, 'Redirect response body must be canceled');

  // 1b. Same-origin allowlisted redirect succeeds within MAX_REDIRECTS and infinite loops stop at 4 hops
  let hopCalls = 0;
  const mockSameHostRedirect = async (url) => {
    hopCalls += 1;
    if (String(url) === 'https://www.ntnu.no/studier/emner/TDT4100') {
      return new Response(null, {
        status: 302,
        headers: { Location: '/studier/emner/TDT4100/2026' },
      });
    }
    return new Response(NTNU_SINGLE_SCHOOL_HTML, { status: 200 });
  };
  const okRes = await fetchAllowlistedHtml(mockSameHostRedirect, 'https://www.ntnu.no/studier/emner/TDT4100', 'www.ntnu.no');
  assert.equal(okRes.status, 200);
  assert.equal(hopCalls, 2);

  let loopCalls = 0;
  const mockLoopFetch = async () => {
    loopCalls += 1;
    return new Response(null, {
      status: 302,
      headers: { Location: `/studier/emner/TDT4100?hop=${loopCalls}` },
    });
  };
  await assert.rejects(
    () => fetchAllowlistedHtml(mockLoopFetch, 'https://www.ntnu.no/studier/emner/TDT4100', 'www.ntnu.no'),
    /Too many upstream redirects/
  );
  assert.equal(loopCalls, 5, 'Should stop after initial request + MAX_REDIRECTS (4)');

  // 1c. extractOsloMetTermUrl rejects path traversal and strips query strings on valid paths
  const traversalHtml = `
    <a href="/studier/-/studieinfo/emne/DATA1100/2026/../../../../../other">Traversal</a>
    <a href="https://student.oslomet.no/studier/-/studieinfo/emne/DATA1100/2026/H%C3%98ST/extra">Extra Segment</a>
  `;
  assert.equal(extractOsloMetTermUrl(traversalHtml, 'DATA1100'), '');

  const validOsloMetHtml = `
    <a href="/studier/-/studieinfo/emne/DATA1100/2026/H%C3%98ST?foo=bar">Valid</a>
  `;
  assert.equal(
    extractOsloMetTermUrl(validOsloMetHtml, 'DATA1100'),
    'https://student.oslomet.no/studier/-/studieinfo/emne/DATA1100/2026/H%C3%98ST'
  );
});

test('Finding #2: htmlToLines handles 200 KB of unclosed <!-- and <script> in linear time (< 100ms) and readBoundedHtml caps stream reads', async () => {
  const unclosedComments = '<p>Home exam 48h (100%)</p>' + '<!--'.repeat(50_000);
  const unclosedScripts = '<p>School exam 4h (100%)</p>' + '<script>'.repeat(25_000);
  const mixedPayload = '<p>Oral exam 30 min</p>' + '<!--'.repeat(25_000) + '<script>'.repeat(12_500);

  const t0 = performance.now();
  const outComments = htmlToLines(unclosedComments);
  const outScripts = htmlToLines(unclosedScripts);
  const outMixed = htmlToLines(mixedPayload);
  const elapsedMs = performance.now() - t0;

  assert.equal(outComments, 'Home exam 48h (100%)');
  assert.equal(outScripts, 'School exam 4h (100%)');
  assert.equal(outMixed, 'Oral exam 30 min');
  assert.ok(elapsedMs < 100, `Expected linear-time stripping < 100ms on 200 KB inputs, took ${elapsedMs.toFixed(2)}ms`);

  // Verify readBoundedHtml caps oversized streamed bodies and cancels remaining stream cleanly
  let streamCanceled = false;
  let chunksPulled = 0;
  const encoder = new TextEncoder();
  const chunk = encoder.encode('x'.repeat(32_768));
  const oversizedStream = new ReadableStream({
    pull(controller) {
      chunksPulled += 1;
      if (chunksPulled > 100) {
        controller.close();
        return;
      }
      controller.enqueue(chunk);
    },
    cancel() {
      streamCanceled = true;
    },
  });
  const bounded = await readBoundedHtml(new Response(oversizedStream), 350_000);
  assert.equal(bounded.length, 350_000);
  assert.equal(streamCanceled, true, 'Oversized stream must be canceled once cap is reached');
  assert.ok(chunksPulled < 20, `Stream should stop early after cap (pulled ${chunksPulled} chunks)`);
});

test('Finding #3: collectCanvas() never leaks Zoom URLs, passcodes, phone numbers, or raw prose into summary, and never misclassifies negated calculator rules', async () => {
  const bgSource = await fs.readFile(BG_JS_PATH, 'utf8');
  const extractCtx = vm.createContext({
    chrome: {
      alarms: { onAlarm: { addListener() {} }, create() {}, clear() {} },
      tabs: { onUpdated: { addListener() {} }, query: async () => [] },
      runtime: {
        onStartup: { addListener() {} },
        onInstalled: { addListener() {} },
        onMessage: { addListener() {} },
        onMessageExternal: { addListener() {} },
        getURL: (p) => `chrome-extension://test/${p}`,
      },
      storage: {
        local: { get: async () => ({}), set: async () => {}, remove: async () => {} },
        session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
      },
      action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
      permissions: { contains: async () => false },
    },
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(bgSource, extractCtx);
  const collectCanvasSource = vm.runInContext('collectCanvas.toString()', extractCtx);

  class MiniDOMParser {
    parseFromString() {
      return { querySelectorAll: () => [] };
    }
  }
  const jsonRes = (body) => new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

  const tabCtx = vm.createContext({
    location: { origin: 'https://canvas.nhh.no', hostname: 'canvas.nhh.no', protocol: 'https:' },
    DOMParser: MiniDOMParser,
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('/api/v1/courses?')) {
        return jsonRes([
          {
            id: 951,
            name: 'MAT101 Mathematics',
            course_code: 'MAT101',
            workflow_state: 'available',
            syllabus_body: `
              <p>Home exam briefing on https://us02web.zoom.us/j/123456789?pwd=secret call +47 912 34 567</p>
              <p>Weekly assignment practice with calculator is optional.</p>
              <p>Meet lecturer Ola Nordmann in office B204 before Written school exam (3 hours, 100%). No calculator allowed.</p>
            `,
          },
          {
            id: 952,
            name: 'SEC202 Private Only',
            course_code: 'SEC202',
            workflow_state: 'available',
            syllabus_body: `
              <p>Written school exam info at https://teams.microsoft.com/l/meetup-join?pwd=secret passcode 998877</p>
              <p>Home exam hotline: 912 34 567</p>
            `,
          },
        ]);
      }
      return jsonRes([]);
    },
    AbortSignal,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
  });

  const res = await vm.runInContext(`(${collectCanvasSource})()`, tabCtx);
  assert.ok(res.snapshot, `collectCanvas failed: ${res.error}`);

  const c951 = res.snapshot.courses.find((c) => c.id === '951');
  assert.ok(c951.examFormat);
  assert.equal(c951.examFormat.primaryType, 'school');
  assert.equal(c951.examFormat.shortLabel, 'School Exam 3h · 100%');
  assert.equal(c951.examFormat.aids, '', 'No calculator allowed must NOT be classified as Kalkulator tillatt');
  assert.equal(c951.examFormat.summary, 'School Exam 3h · 100%', 'Summary must be synthesized purely from structured metadata');
  assert.equal(/zoom\.us|pwd=secret|912\s*34\s*567|Ola Nordmann|B204/i.test(c951.examFormat.summary), false);

  const c952 = res.snapshot.courses.find((c) => c.id === '952');
  assert.equal(c952.examFormat, undefined, 'Lines with URLs, passcodes, or phone numbers must be excluded');
});
