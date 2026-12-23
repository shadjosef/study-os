import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import worker from '../../community/worker.mjs';
import {
  SCHOOL_META,
  cleanCanvasOrigin,
  schoolForOrigin,
  schoolSlugForOrigin,
  normalizeSchoolName,
  schoolSlugForName,
  cleanOfficialAcademicUrl,
  cleanExamLinks,
  mergeExamLinks,
  ensureCommunityCourseColumns,
} from '../../community/courses.mjs';
import {
  SCHOOL_DOMAIN_HINTS,
  detectSchoolFromEmail,
  cleanProfileCanvasOrigin,
} from '../../community/auth.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const SCHEMA_SQL = await fs.readFile(path.join(REPO_ROOT, 'community/schema.sql'), 'utf8');
const EXT_DIR = path.join(REPO_ROOT, 'canvas-sync-extension');

const ALLOWED_ORIGIN = 'https://studyos.no';
const WORKER_URL = 'https://study-os-community.example.workers.dev';

async function sha256Hex(str) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Real in-memory SQLite D1 adapter matching Cloudflare D1's prepare/bind/first/all/run/batch API.
 */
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

async function seedProfile(db, { id, token, nickname, school = '', major = '', canvasOrigin = '' }) {
  const tokenHash = await sha256Hex(token);
  await db.prepare(`
    INSERT INTO profiles(id, token_hash, nickname, school, major, canvas_origin, tos_accepted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(id, tokenHash, nickname, school, major, canvasOrigin, Date.now()).run();
  return tokenHash;
}

function makeEnv(db, overrides = {}) {
  return {
    WEB_ORIGIN: ALLOWED_ORIGIN,
    WEB_ADDITIONAL_ORIGIN: 'https://shadjosef.github.io',
    DB: db,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. All 21 Norwegian Universities: courses.mjs, auth.mjs & background.js
// ---------------------------------------------------------------------------
test('all 21 Norwegian institutions map consistently across courses.mjs, auth.mjs, and stavanger -> UiS', () => {
  assert.equal(SCHOOL_META.length, 21);
  assert.equal(SCHOOL_DOMAIN_HINTS.length, 21);

  // Critical fix: stavanger.instructure.com -> UiS (slug UIS)
  assert.equal(cleanCanvasOrigin('https://stavanger.instructure.com'), 'https://stavanger.instructure.com');
  assert.equal(schoolForOrigin('https://stavanger.instructure.com'), 'UiS');
  assert.equal(schoolSlugForOrigin('https://stavanger.instructure.com'), 'UIS');
  assert.equal(normalizeSchoolName('stavanger'), 'UiS');
  assert.equal(normalizeSchoolName('uis'), 'UiS');
  assert.equal(schoolSlugForName('UiS'), 'UIS');

  // Every host in SCHOOL_META resolves back to its canonical school & slug
  for (const meta of SCHOOL_META) {
    assert.equal(normalizeSchoolName(meta.school), meta.school);
    assert.equal(normalizeSchoolName(meta.slug), meta.school);
    assert.equal(schoolSlugForName(meta.school), meta.slug);
    for (const host of meta.hosts) {
      const origin = `https://${host}`;
      assert.equal(cleanCanvasOrigin(origin), origin, `cleanCanvasOrigin failed for ${origin}`);
      assert.equal(schoolForOrigin(origin), meta.school, `schoolForOrigin mismatch for ${origin}`);
      assert.equal(schoolSlugForOrigin(origin), meta.slug, `schoolSlugForOrigin mismatch for ${origin}`);
      assert.equal(cleanProfileCanvasOrigin(origin), origin, `cleanProfileCanvasOrigin failed for ${origin}`);
    }
  }

  // Primary Canvas origins in auth.mjs + all 9 newly added Norwegian university email domains
  const expectedHints = [
    ['student@bi.no', 'BI Oslo', 'https://canvas.bi.no'],
    ['student@stud.ntnu.no', 'NTNU', 'https://canvas.ntnu.no'],
    ['student@uio.no', 'UiO', 'https://canvas.uio.no'],
    ['student@student.uib.no', 'UiB', 'https://mitt.uib.no'],
    ['student@uia.no', 'UiA', 'https://uia.instructure.com'],
    ['student@student.nhh.no', 'NHH', 'https://canvas.nhh.no'],
    ['student@oslomet.no', 'OsloMet', 'https://oslomet.instructure.com'],
    ['student@uit.no', 'UiT', 'https://uit.instructure.com'],
    ['student@nmbu.no', 'NMBU', 'https://nmbu.instructure.com'],
    ['student@stud.uis.no', 'UiS', 'https://stavanger.instructure.com'],
    ['student@usn.no', 'USN', 'https://usn.instructure.com'],
    ['student@hvl.no', 'HVL', 'https://hvl.instructure.com'],
    ['student@student.kristiania.no', 'Kristiania', 'https://kristiania.instructure.com'],
    ['student@student.nord.no', 'Nord', 'https://canvas.nord.no'],
    ['student@inn.no', 'INN', 'https://canvas.inn.no'],
    ['student@hiof.no', 'HiØ', 'https://canvas.hiof.no'],
    ['student@mf.no', 'MF', 'https://canvas.mf.no'],
    ['student@vid.no', 'VID', 'https://canvas.vid.no'],
    ['student@aho.no', 'AHO', 'https://canvas.aho.no'],
    ['student@nih.no', 'NIH', 'https://canvas.nih.no'],
    ['student@khio.no', 'KHiO', 'https://canvas.khio.no'],
  ];

  for (const [email, expectedSchool, expectedOrigin] of expectedHints) {
    const hit = detectSchoolFromEmail(email);
    assert.ok(hit, `Expected school detection for ${email}`);
    assert.equal(hit.school, expectedSchool, `Wrong school for ${email}`);
    assert.equal(hit.canvasOrigin, expectedOrigin, `Wrong canvasOrigin for ${email}`);
  }
  assert.equal(detectSchoolFromEmail('someone@gmail.com'), null);
});

test('extension background.js maps all 21 schools, stavanger->UiS, TP timetables, and Study Focus Telemetry', async () => {
  const bgSource = await fs.readFile(path.join(EXT_DIR, 'background.js'), 'utf8');
  const ignore = { addListener() {} };
  const sandbox = {
    chrome: {
      alarms: { onAlarm: ignore, create() {}, clear() {} },
      tabs: { onUpdated: ignore, query: async () => [] },
      runtime: {
        onStartup: ignore,
        onInstalled: ignore,
        onMessage: ignore,
        onMessageExternal: ignore,
        getURL: (p) => `chrome-extension://test/${p}`,
      },
      storage: {
        local: { get: async () => ({}), set: async () => {}, remove: async () => {} },
        session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
      },
      action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
      permissions: { contains: async () => false },
    },
    fetch: async () => Response.json({}),
    AbortSignal,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(bgSource, ctx);

  // Verify stavanger.instructure.com + all 21 institutions in background.js
  assert.equal(vm.runInContext("schoolLabelForOrigin('https://stavanger.instructure.com')", ctx), 'UiS');
  assert.equal(vm.runInContext("isCanvasOrigin('https://stavanger.instructure.com')", ctx), true);
  assert.equal(vm.runInContext("schoolLabelForOrigin('https://canvas.nord.no')", ctx), 'Nord');
  assert.equal(vm.runInContext("schoolLabelForOrigin('https://canvas.inn.no')", ctx), 'INN');
  assert.equal(vm.runInContext("schoolLabelForOrigin('https://canvas.hiof.no')", ctx), 'HiØ');
  assert.equal(vm.runInContext("schoolLabelForOrigin('https://canvas.vid.no')", ctx), 'VID');
  assert.equal(vm.runInContext("schoolLabelForOrigin('https://canvas.mf.no')", ctx), 'MF');
  assert.equal(vm.runInContext("schoolLabelForOrigin('https://canvas.aho.no')", ctx), 'AHO');
  assert.equal(vm.runInContext("schoolLabelForOrigin('https://canvas.nih.no')", ctx), 'NIH');
  assert.equal(vm.runInContext("schoolLabelForOrigin('https://canvas.khio.no')", ctx), 'KHiO');

  // Verify STUDY_HOST_RE covers all Norwegian university & exam/timetable hosts
  const studyHosts = [
    'mitt.uib.no', 'tp.uio.no', 'tp.educloud.no', 'inspera.no', 'uio.inspera.com',
    'oria.no', 'bibsys-almaprimo.hosted.exlibrisgroup.com', 'uio.no', 'www.ntnu.no',
    'uib.no', 'uia.no', 'nhh.no', 'oslomet.no', 'uit.no', 'uis.no', 'nmbu.no',
    'usn.no', 'hvl.no', 'nord.no', 'inn.no', 'hiof.no', 'kristiania.no',
    'canvas.ntnu.no', 'stavanger.instructure.com', 'portal.bi.no',
  ];
  for (const h of studyHosts) {
    if (h === 'bibsys-almaprimo.hosted.exlibrisgroup.com') continue;
    assert.equal(
      vm.runInContext(`STUDY_HOST_RE.test(${JSON.stringify(h)})`, ctx),
      true,
      `Expected ${h} to classify as Study in Focus Telemetry`
    );
  }
  assert.equal(vm.runInContext("STUDY_HOST_RE.test('youtube.com')", ctx), false);
  assert.equal(vm.runInContext("STUDY_HOST_RE.test('evil-ntnu.no')", ctx), false);

  // Verify defaultTimetableUrl for TP schools
  const expectedTp = {
    NTNU: 'https://tp.educloud.no/ntnu/',
    UiB: 'https://tp.educloud.no/uib/',
    OsloMet: 'https://tp.educloud.no/oslomet/',
    UiT: 'https://tp.educloud.no/uit/',
    HVL: 'https://tp.educloud.no/hvl/',
    UiA: 'https://tp.educloud.no/uia/',
    UiO: 'https://tp.uio.no/',
  };
  for (const [school, expectedUrl] of Object.entries(expectedTp)) {
    assert.equal(
      vm.runInContext(`TIMETABLE_URL_BY_SCHOOL[${JSON.stringify(school)}]`, ctx),
      expectedUrl,
      `Timetable URL mismatch for ${school}`
    );
  }
});

test('collectCanvas() extracts legal official syllabus/exam/guide/module pointers and falls back when modules?include[]=items is restricted', async () => {
  const bgSource = await fs.readFile(path.join(EXT_DIR, 'background.js'), 'utf8');
  const seenUrls = [];
  const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

  // Minimal DOMParser stub for <a href="..."> extraction in collectCanvas()
  class MiniDOMParser {
    parseFromString(html) {
      const anchors = [];
      const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = re.exec(html)) !== null) {
        const href = m[1];
        const text = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        anchors.push({
          getAttribute: (k) => (k === 'href' ? href : null),
          textContent: text,
          closest: () => ({ textContent: text }),
        });
      }
      return {
        querySelectorAll: (sel) => (sel === 'a[href]' ? anchors : []),
      };
    }
  }

  const sandbox = {
    location: {
      origin: 'https://stavanger.instructure.com',
      hostname: 'stavanger.instructure.com',
      protocol: 'https:',
    },
    DOMParser: MiniDOMParser,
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
    fetch: async (url) => {
      const href = String(url);
      seenUrls.push(href);
      if (href.includes('/api/v1/courses?')) {
        return jsonResponse([
          {
            id: 501,
            name: 'DAT100 Grunnleggende programmering',
            course_code: 'DAT100',
            workflow_state: 'available',
            syllabus_body: `
              <p><a href="https://www.uis.no/nb/course/DAT100">Emnebeskrivelse DAT100</a></p>
              <p><a href="https://studocu.com/no/dat100-exam">Evil Studocu</a></p>
              <p><a href="https://stavanger.instructure.com/courses/501/files/999/download">Blocked Canvas PDF</a></p>
            `,
          },
          {
            id: 502,
            name: 'DAT200 Algoritmer',
            course_code: 'DAT200',
            workflow_state: 'available',
            syllabus_body: '',
          },
        ]);
      }
      if (href.includes('/courses/501/modules') && href.includes('include%5B%5D=items')) {
        return jsonResponse([
          {
            id: 77,
            name: 'Tidligere eksamen',
            items: [
              { type: 'ExternalUrl', title: 'Eksamen 2024 Vår', external_url: 'https://www.uis.no/eksamen/dat100-v24' },
              { type: 'ExternalUrl', title: 'Sensorveiledning 2024', external_url: 'https://www.uis.no/eksamen/dat100-v24-guide' },
              { type: 'Page', title: 'Past Exams Overview', html_url: 'https://stavanger.instructure.com/courses/501/pages/past-exams' },
              { type: 'ExternalUrl', title: 'Untrusted', external_url: 'https://evil.example/exam' },
            ],
          },
        ]);
      }
      // Course 502 tenant restricts include[]=items -> returns 403 -> must gracefully fall back to plain /modules + front_page
      if (href.includes('/courses/502/modules') && href.includes('include%5B%5D=items')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (href.includes('/courses/502/modules')) {
        return jsonResponse([{ id: 88, name: 'Week 1: Sorting' }]);
      }
      if (href.includes('/courses/502/front_page')) {
        return jsonResponse({
          body: '<a href="https://bibsys.oria.no/discovery/search?query=DAT200">Pensum i Oria</a>',
        });
      }
      return jsonResponse([]);
    },
    AbortSignal,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(bgSource, ctx);

  const res = await vm.runInContext('collectCanvas()', ctx);
  assert.ok(res.snapshot, `collectCanvas failed: ${res.error}`);
  assert.equal(res.snapshot.canvasOrigin, 'https://stavanger.instructure.com');
  assert.ok(seenUrls.some((u) => u.includes('include%5B%5D=syllabus_body')), 'Must request include[]=syllabus_body');
  assert.ok(seenUrls.some((u) => u.includes('/courses/501/modules') && u.includes('per_page=50') && u.includes('include%5B%5D=items')), 'Must request modules?include[]=items&per_page=50');

  const c501 = res.snapshot.courses.find((c) => c.id === '501');
  assert.equal(c501.syllabusUrl, 'https://www.uis.no/nb/course/DAT100');
  assert.ok(c501.examLinks.some((l) => l.url === 'https://stavanger.instructure.com/courses/501/modules#module_77' && l.kind === 'exam'));
  assert.ok(c501.examLinks.some((l) => l.url === 'https://www.uis.no/eksamen/dat100-v24' && l.kind === 'exam' && l.year === '2024' && l.semester === 'Vår'));
  assert.ok(c501.examLinks.some((l) => l.url === 'https://www.uis.no/eksamen/dat100-v24-guide' && l.kind === 'guide'));
  assert.ok(c501.examLinks.some((l) => l.url === 'https://stavanger.instructure.com/courses/501/pages/past-exams' && l.kind === 'exam'));
  assert.equal(c501.examLinks.some((l) => l.url.includes('studocu.com') || l.url.includes('evil.example') || l.url.includes('/files/')), false);

  const c502 = res.snapshot.courses.find((c) => c.id === '502');
  assert.deepEqual([...c502.topics], ['Week 1: Sorting']);
  assert.equal(c502.syllabusUrl, 'https://bibsys.oria.no/discovery/search?query=DAT200');
});

test('security regression: prototype-key lookups in courses.mjs/background.js and strict isOfficialAcademicUrl validation', async () => {
  // 1) courses.mjs + auth.mjs reject Object.prototype keys instead of treating them as known Canvas hosts
  for (const protoKey of ['constructor', 'toString', '__proto__', 'valueOf', 'hasOwnProperty']) {
    const origin = `https://${protoKey}`;
    assert.equal(cleanCanvasOrigin(origin), 'https://canvas.bi.no', `cleanCanvasOrigin must fall back to default for ${origin}`);
    assert.equal(cleanProfileCanvasOrigin(origin), '', `cleanProfileCanvasOrigin must return empty string for ${origin}`);
    assert.equal(schoolForOrigin(origin), 'BI Oslo', `schoolForOrigin must not return undefined for ${origin}`);
    assert.equal(schoolSlugForOrigin(origin), 'BI', `schoolSlugForOrigin must not return undefined for ${origin}`);
  }

  // 2) background.js guards KNOWN_CANVAS_SCHOOLS and TIMETABLE_URL_BY_SCHOOL against prototype keys
  const bgSource = await fs.readFile(path.join(EXT_DIR, 'background.js'), 'utf8');
  let storedMock = {};
  const ignore = { addListener() {} };
  const sandbox = {
    chrome: {
      alarms: { onAlarm: ignore, create() {}, clear() {} },
      tabs: { onUpdated: ignore, query: async () => [] },
      runtime: {
        onStartup: ignore,
        onInstalled: ignore,
        onMessage: ignore,
        onMessageExternal: ignore,
        getURL: (p) => `chrome-extension://test/${p}`,
      },
      storage: {
        local: { get: async () => storedMock, set: async () => {}, remove: async () => {} },
        session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
      },
      action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
      permissions: { contains: async () => false },
    },
    fetch: async () => Response.json({}),
    AbortSignal,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(bgSource, ctx);

  for (const protoKey of ['constructor', 'toString', '__proto__', 'valueOf']) {
    const origin = `https://${protoKey}`;
    assert.equal(vm.runInContext(`isCanvasOrigin(${JSON.stringify(origin)})`, ctx), false);
    assert.equal(vm.runInContext(`schoolLabelForOrigin(${JSON.stringify(origin)})`, ctx), 'Canvas');
    storedMock = { lastCanvasSchool: protoKey };
    const status = await vm.runInContext("handle({ action: 'status' })", ctx);
    assert.equal(status.timeeditUrl, 'https://cloud.timeedit.net/', `TIMETABLE_URL_BY_SCHOOL must guard ${protoKey}`);
  }

  // 3) collectCanvas() is self-contained (like chrome.scripting.executeScript) and rejects ports,
  //    bare instructure.com, multi-level instructure subdomains, and INSTRUCTURE_SKIP_SUBS
  const collectCanvasSource = vm.runInContext('collectCanvas.toString()', ctx);
  class MiniDOMParser {
    parseFromString(html) {
      const anchors = [];
      const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = re.exec(html)) !== null) {
        const href = m[1];
        const text = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        anchors.push({
          getAttribute: (k) => (k === 'href' ? href : null),
          textContent: text,
          closest: () => ({ textContent: text }),
        });
      }
      return { querySelectorAll: (sel) => (sel === 'a[href]' ? anchors : []) };
    }
  }
  const jsonResponse = (body) => new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  const tabCtx = vm.createContext({
    location: { origin: 'https://canvas.ntnu.no', hostname: 'canvas.ntnu.no', protocol: 'https:' },
    DOMParser: MiniDOMParser,
    fetch: async (url) => {
      const href = String(url);
      if (href.includes('/api/v1/courses?')) {
        return jsonResponse([{
          id: 701,
          name: 'TDT4100 Objektorientert programmering',
          course_code: 'TDT4100',
          workflow_state: 'available',
          syllabus_body: `
            <p><a href="https://www.ntnu.no:8443/oppgaver">Tidligere eksamen med port</a></p>
            <p><a href="https://login.instructure.com/courses/1">Eksamen login sub</a></p>
            <p><a href="https://instructure.com/courses/1">Eksamen bare instructure</a></p>
            <p><a href="https://a.b.instructure.com/courses/1">Eksamen multi-level instructure</a></p>
            <p><a href="https://www.ntnu.no/studier/emner/TDT4100/eksamen">Tidligere eksamen TDT4100</a></p>
          `,
        }]);
      }
      if (href.includes('/courses/701/modules')) {
        return jsonResponse([{
          id: 11,
          name: 'Eksamen',
          items: [
            { type: 'ExternalUrl', title: 'Eksamen port', external_url: 'https://www.ntnu.no:8443/oppgaver' },
            { type: 'ExternalUrl', title: 'Eksamen login', external_url: 'https://login.instructure.com/courses/1' },
            { type: 'ExternalUrl', title: 'Eksamen bare', external_url: 'https://instructure.com/courses/1' },
            { type: 'ExternalUrl', title: 'Past Exams', external_url: 'https://ntnu.instructure.com/courses/701/pages/past-exams' },
          ],
        }]);
      }
      return jsonResponse([]);
    },
    AbortSignal,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
  });

  const tabRes = await vm.runInContext(`(${collectCanvasSource})()`, tabCtx);
  assert.ok(tabRes.snapshot, `isolated collectCanvas failed: ${tabRes.error}`);
  const c701 = tabRes.snapshot.courses.find((c) => c.id === '701');
  const urls = c701.examLinks.map((l) => l.url);
  assert.equal(urls.includes('https://www.ntnu.no:8443/oppgaver'), false, 'isOfficialAcademicUrl must reject non-empty port');
  assert.equal(urls.includes('https://login.instructure.com/courses/1'), false, 'isOfficialAcademicUrl must reject INSTRUCTURE_SKIP_SUBS');
  assert.equal(urls.includes('https://instructure.com/courses/1'), false, 'isOfficialAcademicUrl must reject bare instructure.com');
  assert.equal(urls.includes('https://a.b.instructure.com/courses/1'), false, 'isOfficialAcademicUrl must reject multi-level instructure.com');
  assert.ok(urls.includes('https://www.ntnu.no/studier/emner/TDT4100/eksamen'));
  assert.ok(urls.includes('https://ntnu.instructure.com/courses/701/pages/past-exams'));
});

// ---------------------------------------------------------------------------
// 2. Legal Official Exam Link Validation, Merging & Safe Runtime Migration
// ---------------------------------------------------------------------------
test('cleanOfficialAcademicUrl and mergeExamLinks strictly validate official domains, reject untrusted URLs, and cap cleanly', () => {
  // Valid official academic URLs across Norwegian universities & official reading-list platforms
  const allowed = [
    'https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/',
    'https://www.ntnu.no/studier/emner/TDT4100/eksamen',
    'https://www.uio.no/studier/emner/matnat/ifi/IN1000/oppgaver/',
    'https://mitt.uib.no/courses/44112/modules#module_91',
    'https://stavanger.instructure.com/courses/7712/pages/tidligere-eksamen',
    'https://bibsys.oria.no/discovery/search?query=TDT4100',
    'https://eu01.alma.exlibrisgroup.com.leganto.exlibrisgroup.com/leganto/public',
    'https://bi.talis.com/lists/EBA1180',
    'https://canvas.hiof.no/courses/501/modules',
    'https://canvas.khio.no/courses/22/syllabus',
  ];
  for (const u of allowed) {
    assert.equal(cleanOfficialAcademicUrl(u), u, `Expected official academic URL to be allowed: ${u}`);
  }

  // Strictly rejected URLs: non-https, javascript:, data:, credentials, spoofed hosts, non-academic hosts, instructure skip subdomains
  const blocked = [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'http://www.ntnu.no/studier/emner/TDT4100',
    'https://user:pass@www.ntnu.no/eksamen',
    'https://www.ntnu.no:8443/eksamen',
    'https://evil.example/ntnu.no/eksamen',
    'https://ntnu.no.evil.example/eksamen',
    'https://studocu.com/no/document/ntnu/tdt4100',
    'https://coursehero.com/file/12345',
    'https://login.instructure.com/courses/1',
    'https://instructure.com/courses/1',
    'https://portal.bi.no/eksamen\nEvil: 1',
  ];
  for (const bad of blocked) {
    assert.equal(cleanOfficialAcademicUrl(bad), '', `Expected untrusted URL to be rejected: ${bad}`);
  }

  // Cap incoming at 12 and merged at 20, deduplicating canonical URLs
  const manyIncoming = Array.from({ length: 18 }, (_, i) => ({
    label: `Exam ${2010 + i}`,
    url: `https://www.ntnu.no/eksamen/tdt4100-${2010 + i}`,
    kind: i % 2 === 0 ? 'exam' : 'guide',
    year: String(2010 + (i % 15)),
    semester: 'Høst',
  }));
  assert.equal(cleanExamLinks(manyIncoming, 12).length, 12);

  const existing = Array.from({ length: 15 }, (_, i) => ({
    label: `Existing ${i}`,
    url: `https://www.ntnu.no/eksamen/old-${i}/`,
    kind: 'exam',
    year: '2024',
    semester: '',
  }));
  const incomingMore = [
    // Duplicate of existing[0] without trailing slash -> should deduplicate and enrich semester
    { label: 'Existing 0 Richer Title', url: 'https://www.ntnu.no/eksamen/old-0', kind: 'exam', year: '2024', semester: 'Vår' },
    // Untrusted -> dropped
    { label: 'Bad', url: 'https://studocu.com/exam.pdf', kind: 'exam' },
    // 10 more valid new links -> total capped at 20
    ...Array.from({ length: 10 }, (_, i) => ({
      label: `New ${i}`,
      url: `https://www.ntnu.no/eksamen/new-${i}`,
      kind: 'guide',
      year: '2025',
      semester: 'Høst',
    })),
  ];
  const merged = mergeExamLinks(JSON.stringify(existing), incomingMore, 20);
  assert.equal(merged.length, 20);
  assert.equal(merged[0].semester, 'Vår');
  assert.equal(merged[0].label, 'Existing 0 Richer Title');
  assert.equal(merged.some((l) => l.url.includes('studocu.com')), false);
});

test('ensureCommunityCourseColumns safely migrates legacy D1 schema idempotently', async () => {
  // Legacy schema WITHOUT official_exam_url, exam_links_json, syllabus_url
  const legacySql = `
    CREATE TABLE community_courses (
      course_key TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      canvas_id TEXT NOT NULL DEFAULT '',
      canvas_origin TEXT NOT NULL DEFAULT 'https://canvas.bi.no',
      school TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
      last_seen_at INTEGER NOT NULL,
      topics_json TEXT NOT NULL DEFAULT '[]',
      ed_course_id TEXT NOT NULL DEFAULT '',
      ed_host TEXT NOT NULL DEFAULT '',
      contributor_count INTEGER NOT NULL DEFAULT 1,
      sync_count INTEGER NOT NULL DEFAULT 1,
      verified INTEGER NOT NULL DEFAULT 0
    );
  `;
  const db = createSqliteD1(legacySql);
  await ensureCommunityCourseColumns(db);
  // Second call is memoized and safe
  await ensureCommunityCourseColumns(db);

  const cols = db.sqlite.prepare('PRAGMA table_info(community_courses)').all().map((c) => c.name);
  assert.ok(cols.includes('official_exam_url'));
  assert.ok(cols.includes('exam_links_json'));
  assert.ok(cols.includes('syllabus_url'));
});

// ---------------------------------------------------------------------------
// 3. End-to-End Collaborative Sync: Canvas + BI Portal Exam Link Merging,
//    Auto-Consensus Verification at 3 Contributors, Ed Collision Fix,
//    GET /courses?school=&q= Filtering, and matchedCommunityAssets
// ---------------------------------------------------------------------------
test('Canvas + BI Portal merge official exam links into community_courses while rejecting untrusted URLs and keeping private items private', async () => {
  const db = createSqliteD1();
  const env = makeEnv(db);
  const tokA = 'soc1_' + '1'.repeat(64);
  await seedProfile(db, { id: '11111111-1111-4111-8111-111111111111', token: tokA, nickname: 'AnnaBI', school: 'BI Oslo' });

  // 1) Canvas sync contributes syllabusUrl + official Canvas module exam link + untrusted URL (must be stripped)
  const canvasRes = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${tokA}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'canvas',
      sharePublic: true,
      canvasOrigin: 'https://canvas.bi.no',
      capturedAt: '2026-12-01T10:00:00Z',
      courses: [{
        id: '2527',
        code: 'EXC 3430',
        name: 'EXC 3430 Financial Accounting',
        url: 'https://canvas.bi.no/courses/2527',
        topics: ['Balance Sheet', 'Cash Flow Statement'],
        examLinks: [
          { label: 'Tidligere eksamen', url: 'https://canvas.bi.no/courses/2527/modules#module_42', kind: 'exam', year: '', semester: '' },
          { label: 'BI Pensumliste', url: 'https://bi.talis.com/lists/EXC3430', kind: 'syllabus', year: '2026', semester: 'Høst' },
          { label: 'Evil XSS', url: 'javascript:alert(1)', kind: 'exam' },
          { label: 'Untrusted dump', url: 'https://studocu.com/no/exc3430', kind: 'exam' },
        ],
      }],
    }),
  }), env);
  assert.equal(canvasRes.status, 200);
  const cBody = await canvasRes.json();
  assert.equal(cBody.examLinkCount, 2);

  // 2) BI Portal sync merges official past-exam & guide links into the same EXC3430 community_courses row
  const portalRes = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${tokA}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'portal',
      sharePublic: true,
      school: 'BI Oslo',
      portalOrigin: 'https://portal.bi.no/',
      capturedAt: '2026-12-01T10:05:00Z',
      courses: [{ code: 'EXC 3430', name: 'EXC 3430 Financial Accounting', canvasId: '2527' }],
      events: [{ title: 'SECRET_CAMPUS_EVENT', dateText: '2026-12-10', location: 'A2', url: 'https://portal.bi.no/event' }],
      deadlines: [{ title: 'SECRET_PERSONAL_DEADLINE', dateText: '2026-12-12', url: 'https://portal.bi.no/frister' }],
      pastExamLinks: [
        { courseCode: 'EXC3430', label: 'EXC 3430 Høst 2025 Eksamen', year: '2025', semester: 'Høst', kind: 'exam', url: 'https://portal.bi.no/eksamen/exc3430-h25.pdf' },
        { courseCode: 'EXC3430', label: 'EXC 3430 Sensorveiledning H25', year: '2025', semester: 'Høst', kind: 'guide', url: 'https://portal.bi.no/eksamen/exc3430-h25-eg.pdf' },
        { courseCode: 'EXC3430', label: 'Blocked Link', url: 'https://evil.example/portal.bi.no/bad.pdf', kind: 'exam' },
      ],
    }),
  }), env);
  assert.equal(portalRes.status, 200);

  // 3) GET /courses returns merged legal official exam links (2 from Canvas + 2 from BI Portal = 4), zero untrusted URLs, zero private events/deadlines
  const getRes = await worker.fetch(new Request(`${WORKER_URL}/courses?school=BI`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(getRes.status, 200);
  const { courses } = await getRes.json();
  assert.equal(courses.length, 1);
  const exc = courses[0];
  assert.equal(exc.id, 'EXC3430');
  assert.equal(exc.school, 'BI Oslo');
  assert.equal(exc.syllabusUrl, 'https://bi.talis.com/lists/EXC3430');
  assert.equal(exc.officialExamUrl, 'https://canvas.bi.no/courses/2527/modules#module_42');
  assert.equal(exc.examLinks.length, 4);
  assert.ok(exc.examLinks.some((l) => l.url === 'https://portal.bi.no/eksamen/exc3430-h25.pdf' && l.kind === 'exam'));
  assert.ok(exc.examLinks.some((l) => l.url === 'https://portal.bi.no/eksamen/exc3430-h25-eg.pdf' && l.kind === 'guide'));
  assert.equal(JSON.stringify(exc).includes('SECRET_CAMPUS_EVENT'), false);
  assert.equal(JSON.stringify(exc).includes('SECRET_PERSONAL_DEADLINE'), false);
  assert.equal(JSON.stringify(exc).includes('studocu.com'), false);
  assert.equal(JSON.stringify(exc).includes('evil.example'), false);
});

test('auto-consensus sets verified = 1 at 3 contributors with non-empty topics while preserving manual admin verification', async () => {
  const db = createSqliteD1();
  const env = makeEnv(db);

  const tokens = ['1', '2', '3'].map((d) => 'soc1_' + d.repeat(64));
  for (let i = 0; i < 3; i++) {
    await seedProfile(db, {
      id: `${i + 1}1111111-1111-4111-8111-111111111111`,
      token: tokens[i],
      nickname: `NTNUStudent${i + 1}`,
      school: 'NTNU',
      canvasOrigin: 'https://canvas.ntnu.no',
    });
  }

  const syncFor = async (token, courses) => {
    const res = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'canvas',
        sharePublic: true,
        canvasOrigin: 'https://canvas.ntnu.no',
        capturedAt: '2026-12-01T11:00:00Z',
        courses,
      }),
    }), env);
    assert.equal(res.status, 200);
    return res.json();
  };

  // Course with topics (TDT4100) + course WITHOUT topics (TDT4120)
  const payload = [
    { id: '1001', code: 'TDT4100', name: 'TDT4100 Objektorientert programmering', topics: ['Klasser og objekter', 'Arv og polymorfi'] },
    { id: '1002', code: 'TDT4120', name: 'TDT4120 Algoritmer og datastrukturer', topics: [] },
  ];

  // Contributor 1 -> verified = false
  await syncFor(tokens[0], payload);
  let row1 = await db.prepare('SELECT contributor_count, verified FROM community_courses WHERE course_key = ?').bind('NTNU-TDT4100').first();
  assert.equal(row1.contributor_count, 1);
  assert.equal(row1.verified, 0);

  // Contributor 2 -> verified = false
  await syncFor(tokens[1], payload);
  row1 = await db.prepare('SELECT contributor_count, verified FROM community_courses WHERE course_key = ?').bind('NTNU-TDT4100').first();
  assert.equal(row1.contributor_count, 2);
  assert.equal(row1.verified, 0);

  // Contributor 3 -> TDT4100 (has topics) flips to verified = 1; TDT4120 (empty topics) stays verified = 0!
  await syncFor(tokens[2], payload);
  row1 = await db.prepare('SELECT contributor_count, verified FROM community_courses WHERE course_key = ?').bind('NTNU-TDT4100').first();
  const row2 = await db.prepare('SELECT contributor_count, verified FROM community_courses WHERE course_key = ?').bind('NTNU-TDT4120').first();
  assert.equal(row1.contributor_count, 3);
  assert.equal(row1.verified, 1, 'Expected auto-consensus verified = 1 at 3 contributors with topics');
  assert.equal(row2.contributor_count, 3);
  assert.equal(row2.verified, 0, 'Course with empty topics_json must NOT auto-verify');

  // Manual admin verified = 1 on a 1-contributor course must be preserved after another sync
  await db.prepare('UPDATE community_courses SET verified = 1 WHERE course_key = ?').bind('NTNU-TDT4120').run();
  await syncFor(tokens[0], [{ id: '1002', code: 'TDT4120', name: 'TDT4120 Algoritmer og datastrukturer', topics: [] }]);
  const row2After = await db.prepare('SELECT verified FROM community_courses WHERE course_key = ?').bind('NTNU-TDT4120').first();
  assert.equal(row2After.verified, 1, 'Manual admin verified = 1 must be preserved');
});

test('Ed Discussion sync merges into canonical ${slug}-${code} row without creating bare ${code} duplicate', async () => {
  const db = createSqliteD1();
  const env = makeEnv(db);
  const tok = 'soc1_' + '4'.repeat(64);
  await seedProfile(db, {
    id: '44444444-4444-4444-8444-444444444444',
    token: tok,
    nickname: 'StavangerStudent',
    school: 'UiS',
    canvasOrigin: 'https://stavanger.instructure.com',
  });

  // 1) Canvas sync on stavanger.instructure.com creates canonical UIS-DAT100
  const cRes = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'canvas',
      sharePublic: true,
      canvasOrigin: 'https://stavanger.instructure.com',
      capturedAt: '2026-12-01T12:00:00Z',
      courses: [{ id: '8801', code: 'DAT100', name: 'DAT100 Grunnleggende programmering', topics: ['Variabler', 'Løkker'] }],
    }),
  }), env);
  assert.equal(cRes.status, 200);
  const cJson = await cRes.json();
  assert.equal(cJson.school, 'UiS');

  // 2) Ed Discussion sync with DAT100 (existing) and DAT200 (Ed-first)
  const edRes = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'ed',
      sharePublic: true,
      capturedAt: '2026-12-01T12:05:00Z',
      courses: [
        { id: '91001', code: 'DAT100', name: 'DAT100 Programming', host: 'eu.edstem.org', topics: ['Funksjoner'] },
        { id: '91002', code: 'DAT200', name: 'DAT200 Algorithms', host: 'eu.edstem.org', topics: ['Graphs'] },
      ],
      threads: [],
    }),
  }), env);
  assert.equal(edRes.status, 200);

  const allRows = db.sqlite.prepare('SELECT course_key, school, canvas_id, ed_course_id, topics_json FROM community_courses ORDER BY course_key').all();
  const keys = allRows.map((r) => r.course_key);
  assert.deepEqual(keys, ['UIS-DAT100', 'UIS-DAT200'], 'Must merge into UIS-DAT100 and create UIS-DAT200 with zero bare orphan duplicates');
  assert.equal(allRows[0].canvas_id, '8801');
  assert.equal(allRows[0].ed_course_id, '91001');
  assert.equal(allRows[0].school, 'UiS');
  assert.ok(JSON.parse(allRows[0].topics_json).includes('Funksjoner'));
  assert.equal(allRows[1].school, 'UiS');
});

test('GET /courses?school=...&q=... filters with parameterized SQL and blocks SQL injection', async () => {
  const db = createSqliteD1();
  const env = makeEnv(db);
  const now = Date.now();

  const seed = [
    ['EXC3430', 'EXC3430', 'Financial Accounting', 'BI Oslo', '["IFRS", "Balance Sheet"]', 'https://portal.bi.no/eksamen/exc3430', '[]', 'https://bi.talis.com/exc3430', 1, 5],
    ['NTNU-TDT4100', 'TDT4100', 'Objektorientert programmering', 'NTNU', '["Java", "Klasser"]', 'https://www.ntnu.no/eksamen/tdt4100', '[{"label":"H25","url":"https://www.ntnu.no/eksamen/tdt4100","kind":"exam","year":"2025","semester":"Høst"}]', 'https://www.ntnu.no/studier/emner/TDT4100', 1, 4],
    ['UIS-DAT100', 'DAT100', 'Grunnleggende programmering', 'UiS', '["Python", "Løkker"]', '', '[]', '', 0, 2],
    ['HIOF-ITF10219', 'ITF10219', 'Programmering 1', 'HiØ', '["Python"]', '', '[]', '', 0, 1],
  ];
  for (const [k, code, title, school, topics, examUrl, links, syl, ver, cnt] of seed) {
    await db.prepare(`
      INSERT INTO community_courses(
        course_key, code, title, canvas_id, canvas_origin, school, status, last_seen_at,
        topics_json, ed_course_id, ed_host, contributor_count, sync_count, verified,
        official_exam_url, exam_links_json, syllabus_url
      ) VALUES (?, ?, ?, '1', 'https://canvas.bi.no', ?, 'approved', ?, ?, '', '', ?, ?, ?, ?, ?, ?)
    `).bind(k, code, title, school, now, topics, cnt, cnt, ver, examUrl, links, syl).run();
  }

  // Filter by ?school= alias ("stavanger" -> UiS, "hiof" -> HiØ)
  const uisRes = await worker.fetch(new Request(`${WORKER_URL}/courses?school=stavanger`, { headers: { Origin: ALLOWED_ORIGIN } }), env);
  assert.equal(uisRes.status, 200);
  const uisBody = await uisRes.json();
  assert.deepEqual(uisBody.courses.map((c) => c.id), ['UIS-DAT100']);

  const hiofRes = await worker.fetch(new Request(`${WORKER_URL}/courses?school=hiof`, { headers: { Origin: ALLOWED_ORIGIN } }), env);
  assert.equal(hiofRes.status, 200);
  const hiofBody = await hiofRes.json();
  assert.deepEqual(hiofBody.courses.map((c) => c.id), ['HIOF-ITF10219']);

  // Filter by ?q= matching topics_json across schools
  const pyRes = await worker.fetch(new Request(`${WORKER_URL}/courses?q=python`, { headers: { Origin: ALLOWED_ORIGIN } }), env);
  const pyBody = await pyRes.json();
  assert.deepEqual(pyBody.courses.map((c) => c.id).sort(), ['HIOF-ITF10219', 'UIS-DAT100']);

  // Combined ?school=NTNU&q=objekt
  const combRes = await worker.fetch(new Request(`${WORKER_URL}/courses?school=NTNU&q=objekt`, { headers: { Origin: ALLOWED_ORIGIN } }), env);
  const combBody = await combRes.json();
  assert.equal(combBody.courses.length, 1);
  assert.equal(combBody.courses[0].id, 'NTNU-TDT4100');
  assert.equal(combBody.courses[0].officialExamUrl, 'https://www.ntnu.no/eksamen/tdt4100');
  assert.equal(combBody.courses[0].syllabusUrl, 'https://www.ntnu.no/studier/emner/TDT4100');
  assert.equal(combBody.courses[0].examLinks.length, 1);

  // SQL injection attempts safely return empty array
  const sqli1 = await worker.fetch(new Request(`${WORKER_URL}/courses?school=${encodeURIComponent("NTNU' OR '1'='1")}`, { headers: { Origin: ALLOWED_ORIGIN } }), env);
  assert.equal(sqli1.status, 200);
  assert.equal((await sqli1.json()).courses.length, 0);

  const sqli2 = await worker.fetch(new Request(`${WORKER_URL}/courses?q=${encodeURIComponent("%' OR 1=1 --")}`, { headers: { Origin: ALLOWED_ORIGIN } }), env);
  assert.equal(sqli2.status, 200);
  assert.equal((await sqli2.json()).courses.length, 0);
});

test('POST /courses/sync returns matchedCommunityAssets for Student B immediately after syncing', async () => {
  const db = createSqliteD1();
  const env = makeEnv(db);
  const now = Date.now();
  const tokB = 'soc1_' + '9'.repeat(64);
  await seedProfile(db, {
    id: '99999999-9999-4999-8999-999999999999',
    token: tokB,
    nickname: 'StudentB',
    school: 'NTNU',
    canvasOrigin: 'https://canvas.ntnu.no',
  });

  // Pre-seed verified community assets created by earlier classmates for NTNU-TDT4100
  await db.prepare(`
    INSERT INTO community_courses(
      course_key, code, title, canvas_id, canvas_origin, school, status, last_seen_at,
      topics_json, ed_course_id, ed_host, contributor_count, sync_count, verified,
      official_exam_url, exam_links_json, syllabus_url
    ) VALUES ('NTNU-TDT4100', 'TDT4100', 'Objektorientert programmering', '42', 'https://canvas.ntnu.no', 'NTNU', 'approved', ?, '["Java","Arv"]', '', '', 5, 11, 1,
      'https://www.ntnu.no/eksamen/tdt4100',
      '[{"label":"V25","url":"https://www.ntnu.no/eksamen/tdt4100-v25","kind":"exam","year":"2025","semester":"Vår"},{"label":"H24","url":"https://www.ntnu.no/eksamen/tdt4100-h24","kind":"guide","year":"2024","semester":"Høst"}]',
      'https://www.ntnu.no/studier/emner/TDT4100')
  `).bind(now).run();

  await db.prepare(`
    INSERT INTO community_reference_sheets(course_key, school, code, title, markdown, status, created_at, updated_at)
    VALUES ('NTNU-TDT4100', 'NTNU', 'TDT4100', 'OOP Cheat Sheet', '# OOP', 'verified', ?, ?)
  `).bind(now, now).run();

  await db.prepare(`
    INSERT INTO community_contributions(id, course_key, school, code, course_title, kind, title, input_hash, payload_json, status, created_at, updated_at)
    VALUES
      ('c1', 'NTNU-TDT4100', 'NTNU', 'TDT4100', 'OOP', 'study_set', 'Java Generics Set', 'h1', '{}', 'approved', ?, ?),
      ('c2', 'NTNU-TDT4100', 'NTNU', 'TDT4100', 'OOP', 'study_set', 'Streams & Lambdas', 'h2', '{}', 'approved', ?, ?),
      ('c3', 'NTNU-TDT4100', 'NTNU', 'TDT4100', 'OOP', 'study_set', 'Unapproved Draft', 'h3', '{}', 'pending', ?, ?)
  `).bind(now, now, now, now, now, now).run();

  // Student B syncs privately (sharePublic: false) — must STILL receive matchedCommunityAssets!
  const syncRes = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${tokB}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'canvas',
      sharePublic: false,
      canvasOrigin: 'https://canvas.ntnu.no',
      capturedAt: '2026-12-01T14:00:00Z',
      courses: [
        { id: '42', code: 'TDT4100', name: 'TDT4100 Objektorientert programmering', topics: ['Java'] },
        { id: '43', code: 'TMA4100', name: 'TMA4100 Matematikk 1', topics: ['Grenseverdier'] },
      ],
    }),
  }), env);
  assert.equal(syncRes.status, 200);
  const body = await syncRes.json();
  assert.ok(body.matchedCommunityAssets);
  assert.deepEqual(body.matchedCommunityAssets['NTNU-TDT4100'], {
    hasReferenceSheet: true,
    approvedSetCount: 2,
    examLinkCount: 2,
    officialExamUrl: 'https://www.ntnu.no/eksamen/tdt4100',
    verified: true,
    contributorCount: 5,
  });
  assert.deepEqual(body.matchedCommunityAssets['NTNU-TMA4100'], {
    hasReferenceSheet: false,
    approvedSetCount: 0,
    examLinkCount: 0,
    officialExamUrl: '',
    verified: false,
    contributorCount: 0,
  });
});

// ---------------------------------------------------------------------------
// 4. Extension Manifest, RGBA Icons, Popup Polish & CHROMEWEBSTORE.md Sync
// ---------------------------------------------------------------------------
test('manifest.json v1.9.2, optional Studentweb/WISEflow/Inspera/localhost hosts, all 5 RGBA icons (16/24/32/48/128), popup added-files drawer & zero-emoji/SVG polish, and CHROMEWEBSTORE.md', async () => {
  const manifest = JSON.parse(await fs.readFile(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
  const cwsDoc = await fs.readFile(path.join(EXT_DIR, 'CHROMEWEBSTORE.md'), 'utf8');
  const popupHtml = await fs.readFile(path.join(EXT_DIR, 'popup.html'), 'utf8');
  const popupJs = await fs.readFile(path.join(EXT_DIR, 'popup.js'), 'utf8');
  const bgJs = await fs.readFile(path.join(EXT_DIR, 'background.js'), 'utf8');

  assert.equal(manifest.version, '1.9.2');
  assert.ok(manifest.description.length > 0 && manifest.description.length <= 132, `Description too long (${manifest.description.length})`);
  assert.ok(cwsDoc.includes(manifest.description), 'CHROMEWEBSTORE.md Short Description must match manifest.json verbatim');
  assert.ok(cwsDoc.includes('v1.9.2'));
  assert.ok(popupHtml.includes('id="vault-changes-box"'), 'popup.html must include expandable added/updated files list');
  assert.ok(popupJs.includes('renderVaultChanges'), 'popup.js must render itemized added/updated Vault files');
  assert.ok(bgJs.includes('lastVaultSyncChanges'), 'background.js must persist itemized Vault sync changes');
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://studyos.no/*'], 'content_scripts must only match studyos.no so localhost stays strictly optional');
  assert.ok(manifest.optional_host_permissions.includes('https://fsweb.no/*'));
  assert.ok(manifest.optional_host_permissions.includes('https://studentweb.uio.no/*'));
  assert.ok(manifest.optional_host_permissions.includes('https://europe.wiseflow.net/*'));
  assert.ok(manifest.optional_host_permissions.includes('https://*.inspera.no/*'));
  assert.ok(bgJs.includes('function collectStudentweb()'));
  assert.ok(bgJs.includes('function collectExamPortal()'));
  assert.ok(cwsDoc.includes('https://portal.bi.no/*'));
  assert.ok(cwsDoc.includes('https://instructure-uploads-fra.s3.eu-central-1.amazonaws.com/*'));

  // Required new Norwegian custom hosts + Frankfurt S3 in host_permissions
  const requiredHosts = [
    'https://canvas.nord.no/*',
    'https://canvas.inn.no/*',
    'https://canvas.hiof.no/*',
    'https://canvas.vid.no/*',
    'https://canvas.mf.no/*',
    'https://canvas.aho.no/*',
    'https://canvas.nih.no/*',
    'https://canvas.khio.no/*',
    'https://instructure-uploads-fra.s3.eu-central-1.amazonaws.com/*',
  ];
  for (const h of requiredHosts) {
    assert.ok(manifest.host_permissions.includes(h), `Missing host_permission: ${h}`);
    assert.ok(cwsDoc.includes(h), `Missing host justification in CHROMEWEBSTORE.md: ${h}`);
  }

  // All 5 icons declared in BOTH icons & action.default_icon and verified as valid 32-bit RGBA non-interlaced PNGs
  const sizes = ['16', '24', '32', '48', '128'];
  for (const sz of sizes) {
    assert.equal(manifest.icons[sz], `icons/icon-${sz}.png`);
    assert.equal(manifest.action.default_icon[sz], `icons/icon-${sz}.png`);
    const buf = await fs.readFile(path.join(EXT_DIR, `icons/icon-${sz}.png`));
    // PNG signature
    assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `icon-${sz}.png bad PNG header`);
    // IHDR chunk at offset 16
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    const bitDepth = buf[24];
    const colorType = buf[25];
    const interlace = buf[28];
    assert.equal(width, Number(sz), `icon-${sz}.png width mismatch`);
    assert.equal(height, Number(sz), `icon-${sz}.png height mismatch`);
    assert.equal(bitDepth, 8, `icon-${sz}.png expected 8-bit channels`);
    assert.equal(colorType, 6, `icon-${sz}.png expected RGBA colortype=6, got ${colorType}`);
    assert.equal(interlace, 0, `icon-${sz}.png expected non-interlaced`);
  }

  // Popup zero raw ● / ✕ / ✓ / emojis + CSS .live-dot + SVG icons
  for (const forbidden of ['●', '✕', '✓', '↗']) {
    assert.equal(popupHtml.includes(forbidden), false, `popup.html must not contain raw ${forbidden}`);
    assert.equal(popupJs.includes(forbidden), false, `popup.js must not contain raw ${forbidden}`);
  }
  assert.equal(/\p{Extended_Pictographic}/u.test(popupHtml), false, 'popup.html must contain zero emojis');
  assert.equal(/\p{Extended_Pictographic}/u.test(popupJs), false, 'popup.js must contain zero emojis');
  assert.ok(popupHtml.includes('.live-dot'), 'popup.html must style .live-dot');
  assert.ok(popupJs.includes('live-dot'), 'popup.js must render .live-dot');
  assert.ok(popupJs.includes('http://www.w3.org/2000/svg'), 'popup.js must render inline SVG icons');
});

test('Universal Norwegian portal sync: Studentweb, WISEflow & Inspera URLs pass while untrusted origins are rejected', async () => {
  const { cleanPortalUrl, cleanPortalSnapshot } = await import('../../community/courses.mjs');
  assert.equal(cleanPortalUrl('https://fsweb.no/studentweb/studieplan.jsf'), 'https://fsweb.no/studentweb/studieplan.jsf');
  assert.equal(cleanPortalUrl('https://studentweb.uio.no/studentweb/resultater.jsf'), 'https://studentweb.uio.no/studentweb/resultater.jsf');
  assert.equal(cleanPortalUrl('https://europe.wiseflow.net/participant/archive'), 'https://europe.wiseflow.net/participant/archive');
  assert.equal(cleanPortalUrl('https://uio.inspera.no/player/?assessmentRunId=123'), 'https://uio.inspera.no/player/?assessmentRunId=123');
  assert.equal(cleanPortalUrl('https://evil.example/fsweb.no', ''), '');
  assert.equal(cleanPortalUrl('javascript:alert(1)', ''), '');

  const snap = cleanPortalSnapshot({
    syncedAt: '2026-12-03T15:30:00.000Z',
    school: 'UiA',
    portalOrigin: 'https://fsweb.no/studentweb/',
    courses: [{ code: 'BE-111', name: 'Innføring i finansregnskap', examPlatform: 'WISEflow', grade: 'A' }],
    deadlines: [{ title: 'BE111 Eksamen (WISEflow)', dateText: '12.12.2026', url: 'https://fsweb.no/studentweb/vurdering.jsf' }],
    pastExamLinks: [{ courseCode: 'BE-111', label: 'WISEflow Archive', url: 'https://europe.wiseflow.net/participant/flow/42' }],
  });
  assert.equal(snap.school, 'UiA');
  assert.equal(snap.portalOrigin, 'https://fsweb.no/studentweb/');
  assert.equal(snap.courses[0].examPlatform, 'WISEflow');
  assert.equal(snap.courses[0].grade, 'A');
  assert.equal(snap.pastExamLinks[0].url, 'https://europe.wiseflow.net/participant/flow/42');
});

test('examLogistics: strict sanitization, newest-wins merging, URL validation, cap at 15, and strictly private storage (zero leak to community_courses)', async () => {
  const { cleanPortalSnapshot } = await import('../../community/courses.mjs');

  // 1) Sanitization: rejects incomplete rows, rejects untrusted URLs, accepts valid logistics-only snapshot
  const firstSnap = cleanPortalSnapshot({
    syncedAt: '2026-12-06T09:00:00.000Z',
    school: 'BI Oslo',
    portalOrigin: 'https://europe.wiseflow.net/',
    courses: [],
    deadlines: [],
    events: [],
    pastExamLinks: [],
    examLogistics: [
      // Valid WISEflow row with trusted URL
      {
        courseCode: 'EXC 3420',
        title: 'EXC 3420 Economics I',
        platform: 'wiseflow',
        flowType: 'FLOWlock',
        dateText: '08.12.2026',
        timeText: '09:00-12:00',
        location: 'Silurveien 2 · Hall 3A',
        seat: 'B-14',
        candidateNo: '4821',
        aids: 'Non-programmable calculator',
        url: 'https://europe.wiseflow.net/participant/flow/9988',
        syncedAt: '2026-12-06T09:00:00.000Z',
      },
      // Valid title-only row with untrusted phishing URL -> URL must be stripped to ''
      {
        courseCode: '',
        title: 'Final Written Exam',
        platform: 'Inspera',
        location: 'Blindern · Silurveien',
        url: 'https://evil.example/europe.wiseflow.net/phish',
        syncedAt: '2026-12-06T08:30:00.000Z',
      },
      // Valid course with javascript: URL -> URL must be stripped to ''
      {
        courseCode: 'EXC 3460',
        title: 'Organizational Behavior',
        platform: 'WISEflow',
        dateText: '14.12.2026',
        url: 'javascript:alert(1)',
        syncedAt: '2026-12-06T08:00:00.000Z',
      },
      // Invalid: missing both courseCode and title -> dropped
      {
        courseCode: '',
        title: '',
        location: 'Room 101',
        seat: 'A1',
      },
      // Invalid: has courseCode & title but NONE of location/seat/candidateNo/timeText/dateText -> dropped
      {
        courseCode: 'EBA 1181',
        title: 'Mathematics for Data Science',
        platform: 'WISEflow',
        aids: 'Calculator',
      },
    ],
  });

  assert.ok(firstSnap, 'Logistics-only portalSnapshot must not be dropped as null');
  assert.equal(firstSnap.examLogistics.length, 3);
  assert.equal(firstSnap.logisticsSyncedAt, '2026-12-06T09:00:00.000Z');

  const exc3420 = firstSnap.examLogistics.find((x) => x.courseCode === 'EXC3420');
  assert.ok(exc3420);
  assert.equal(exc3420.platform, 'WISEflow');
  assert.equal(exc3420.title, 'Economics I');
  assert.equal(exc3420.location, 'Silurveien 2 · Hall 3A');
  assert.equal(exc3420.seat, 'B-14');
  assert.equal(exc3420.candidateNo, '4821');
  assert.equal(exc3420.aids, 'Non-programmable calculator');
  assert.equal(exc3420.url, 'https://europe.wiseflow.net/participant/flow/9988');

  const finalWritten = firstSnap.examLogistics.find((x) => x.title === 'Final Written Exam');
  assert.ok(finalWritten);
  assert.equal(finalWritten.url, '', 'Untrusted host URL must be stripped');

  const exc3460 = firstSnap.examLogistics.find((x) => x.courseCode === 'EXC3460');
  assert.ok(exc3460);
  assert.equal(exc3460.url, '', 'javascript: URL must be stripped');

  // 2) Newest-wins merging with prevSnapshot: newer location updates while preserving non-empty seat/candidateNo/aids;
  //    stale older sync must NOT overwrite newer room/seat!
  const mergedSnap = cleanPortalSnapshot({
    syncedAt: '2026-12-06T12:00:00.000Z',
    school: 'BI Oslo',
    portalOrigin: 'https://fsweb.no/studentweb/',
    examLogistics: [
      // Newer Studentweb sync updates EXC3420 location & time, omits seat/candidateNo/aids -> old non-empty fields preserved!
      {
        courseCode: 'EXC3420',
        title: 'EXC 3420 Economics I',
        platform: 'Studentweb',
        location: 'Silurveien 2 · Hall 3B (Updated)',
        timeText: '09:00-12:30',
        url: 'https://evil.example/hijack',
        syncedAt: '2026-12-06T12:00:00.000Z',
      },
      // Older stale sync for EXC3460 must NOT overwrite newer dateText/syncedAt, but CAN backfill empty seat
      {
        courseCode: 'EXC 3460',
        platform: 'Manual',
        dateText: '01.01.2020',
        seat: 'C-09',
        url: 'https://europe.wiseflow.net/participant/flow/3460',
        syncedAt: '2026-12-05T10:00:00.000Z',
      },
    ],
  }, firstSnap);

  assert.equal(mergedSnap.logisticsSyncedAt, '2026-12-06T12:00:00.000Z');
  const merged3420 = mergedSnap.examLogistics.find((x) => x.courseCode === 'EXC3420');
  assert.equal(merged3420.location, 'Silurveien 2 · Hall 3B (Updated)', 'Newer syncedAt location must win');
  assert.equal(merged3420.timeText, '09:00-12:30', 'Newer timeText must win');
  assert.equal(merged3420.seat, 'B-14', 'Previous non-empty seat must be preserved');
  assert.equal(merged3420.candidateNo, '4821', 'Previous non-empty candidateNo must be preserved');
  assert.equal(merged3420.aids, 'Non-programmable calculator', 'Previous non-empty aids must be preserved');
  assert.equal(merged3420.flowType, 'FLOWlock', 'Previous non-empty flowType must be preserved');
  assert.equal(merged3420.url, 'https://europe.wiseflow.net/participant/flow/9988', 'Previous trusted URL must survive rejected untrusted incoming URL');
  assert.equal(merged3420.syncedAt, '2026-12-06T12:00:00.000Z');

  const merged3460 = mergedSnap.examLogistics.find((x) => x.courseCode === 'EXC3460');
  assert.equal(merged3460.dateText, '14.12.2026', 'Older sync must not overwrite newer dateText');
  assert.equal(merged3460.syncedAt, '2026-12-06T08:00:00.000Z', 'Newer syncedAt must be kept');
  assert.equal(merged3460.seat, 'C-09', 'Empty field on newer record can be backfilled from older record');
  assert.equal(merged3460.url, 'https://europe.wiseflow.net/participant/flow/3460');

  // 3) Cap at 15 entries
  const capSnap = cleanPortalSnapshot({
    syncedAt: '2026-12-06T13:00:00.000Z',
    school: 'BI Oslo',
    examLogistics: Array.from({ length: 20 }, (_, i) => ({
      courseCode: `TST${1000 + i}`,
      location: `Hall ${i + 1}`,
      syncedAt: new Date(Date.parse('2026-12-06T10:00:00.000Z') + i * 60_000).toISOString(),
    })),
  });
  assert.equal(capSnap.examLogistics.length, 15, 'examLogistics must cap at 15 items');

  // 4) End-to-end POST /courses/sync (exam_portal + studentweb): stores privately in study_backups,
  //    returns logisticsCount, and NEVER leaks location/seat/candidateNo into public community_courses!
  const db = createSqliteD1();
  const env = makeEnv(db);
  const tok = 'soc1_' + '7'.repeat(64);
  await seedProfile(db, {
    id: '77777777-7777-4777-8777-777777777777',
    token: tok,
    nickname: 'ExamStudent',
    school: 'BI Oslo',
  });

  const syncRes = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'exam_portal',
      sharePublic: true,
      school: 'BI Oslo',
      portalOrigin: 'https://europe.wiseflow.net/',
      capturedAt: '2026-12-06T10:00:00.000Z',
      courses: [{ code: 'EXC 3420', name: 'EXC 3420 Economics I', examPlatform: 'WISEflow' }],
      examLogistics: [
        {
          courseCode: 'EXC 3420',
          title: 'Economics I',
          platform: 'WISEflow',
          flowType: 'FLOWlock',
          dateText: '08.12.2026',
          timeText: '09:00-12:00',
          location: 'SECRET_HALL_SILURVEIEN_3B',
          seat: 'SECRET_SEAT_B14',
          candidateNo: 'SECRET_CAND_994821',
          aids: 'Simple calculator',
          url: 'https://europe.wiseflow.net/participant/flow/3420',
          syncedAt: '2026-12-06T10:00:00.000Z',
        },
        {
          courseCode: 'EXC 3460',
          title: 'Organizational Behavior',
          platform: 'WISEflow',
          location: 'SECRET_HALL_NYDALEN_A1',
          seat: 'SECRET_SEAT_C08',
          url: 'https://evil.example/steal-seat',
          syncedAt: '2026-12-06T09:50:00.000Z',
        },
      ],
    }),
  }), env);

  assert.equal(syncRes.status, 200);
  const syncJson = await syncRes.json();
  assert.equal(syncJson.ok, true);
  assert.equal(syncJson.logisticsCount, 2);

  // Private backup contains full sanitized examLogistics with untrusted URL stripped
  const backupRow = db.sqlite.prepare('SELECT payload FROM study_backups WHERE profile_id = ?')
    .get('77777777-7777-4777-8777-777777777777');
  assert.ok(backupRow, 'Expected private study_backups row');
  const backupPayload = JSON.parse(backupRow.payload);
  assert.equal(backupPayload.portalSnapshot.examLogistics.length, 2);
  assert.equal(backupPayload.portalSnapshot.logisticsSyncedAt, '2026-12-06T10:00:00.000Z');
  const saved3420 = backupPayload.portalSnapshot.examLogistics.find((x) => x.courseCode === 'EXC3420');
  assert.equal(saved3420.seat, 'SECRET_SEAT_B14');
  assert.equal(saved3420.candidateNo, 'SECRET_CAND_994821');
  const saved3460 = backupPayload.portalSnapshot.examLogistics.find((x) => x.courseCode === 'EXC3460');
  assert.equal(saved3460.url, '', 'Untrusted URL must not be saved in study_backups');

  // Public community_courses & GET /courses must NEVER contain private exam logistics!
  const publicRows = db.sqlite.prepare('SELECT * FROM community_courses').all();
  const publicDbDump = JSON.stringify(publicRows);
  for (const secret of ['SECRET_HALL_SILURVEIEN_3B', 'SECRET_SEAT_B14', 'SECRET_CAND_994821', 'SECRET_HALL_NYDALEN_A1', 'SECRET_SEAT_C08', 'examLogistics', 'candidateNo']) {
    assert.equal(publicDbDump.includes(secret), false, `Public community_courses must NEVER contain ${secret}`);
  }

  const publicGetRes = await worker.fetch(new Request(`${WORKER_URL}/courses?school=BI`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(publicGetRes.status, 200);
  const publicGetDump = JSON.stringify(await publicGetRes.json());
  for (const secret of ['SECRET_HALL_SILURVEIEN_3B', 'SECRET_SEAT_B14', 'SECRET_CAND_994821', 'SECRET_HALL_NYDALEN_A1', 'SECRET_SEAT_C08']) {
    assert.equal(publicGetDump.includes(secret), false, `GET /courses must NEVER leak ${secret}`);
  }
});

async function isolatedSync(t) {
  const db = createSqliteD1();
  t.after(() => db.sqlite.close());
  const token = 'soc1_' + 'c'.repeat(64);
  const id = '55555555-5555-4555-8555-555555555555';
  await seedProfile(db, { id, token, nickname: 'BackupTest' });
  const env = makeEnv(db, { ADMIN_PROFILE_IDS: id });
  const call = (route, data) => worker.fetch(new Request(WORKER_URL + route, {
    headers: { Origin: ALLOWED_ORIGIN, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(data ? { method: 'POST', body: JSON.stringify(data) } : {}),
  }), env);
  return { db, call, id, env };
}

test('real SQLite sync handles a large semester, merges two devices and counts UTF-8 bytes', async t => {
  const { call, db } = await isolatedSync(t);
  const now = '2026-12-12T08:00:00Z';
  const records = Object.fromEntries(Array.from({ length: 630 }, (_, i) =>
    ['exam:q' + i, { updatedAt: now, savedDraft: 'ø'.repeat(840), status: 'done' }]));
  const attempts = Array.from({ length: 886 }, (_, i) =>
    ({ questionId: 'exam:q' + i % 630, timestamp: new Date(1750000000000 + 1000 * i).toISOString(), sessionId: String(i % 107) }));
  const sessions = Array.from({ length: 107 }, (_, i) => ({ sessionId: String(i), endedAt: attempts[i].timestamp }));
  const first = await call('/sync', { progress: { records }, attempts, sessions });
  assert.equal(first.status, 200);
  const second = await call('/sync', { records: {
    'exam:q0': { updatedAt: '2026-12-01T03:00:00Z', status: 'revisit' }, 'exam:overflow': { status: 'done' },
  }, attempts: [attempts[0]], sessions: [sessions[0]] });
  assert.equal(second.status, 200);
  const get = async () => (await call('/sync')).json();
  const backup = await get();
  assert.equal(backup.recordCount, 631);
  assert.equal(backup.attemptCount, 886);
  assert.equal(backup.sessionCount, 107);
  assert.deepEqual(backup.data.progress.records['exam:q0'], records['exam:q0']);
  assert.equal((await call('/sync', { records: { 'exam:more': { savedDraft: 'ø'.repeat(440000) } } })).status, 413);
  assert.deepEqual(await get(), backup);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM study_backups').get().n, 1);
});

test('unreadable backups and concurrent writes are preserved', async t => {
  const { db, call, id } = await isolatedSync(t);
  const { saveSnapshot } = await import('../../community/backup.mjs');
  const input = { records: { 'exam:test': { status: 'done' } } };
  assert.equal((await call('/sync', input)).status, 200);
  const row = () => db.sqlite.prepare('SELECT * FROM study_backups').get();
  const before = row();
  assert.equal((await call('/sync', { records: { 'exam:later': { status: 'done' } } })).status, 200);
  const current = row();
  assert.equal(await saveSnapshot(db, id, before, JSON.parse(before.payload), Date.now()), 'conflict');
  assert.equal(await saveSnapshot(db, id, null, JSON.parse(before.payload), Date.now()), 'conflict');
  assert.equal(row().payload, current.payload);
  db.sqlite.exec("UPDATE study_backups SET payload = '{'");
  assert.equal((await call('/sync')).status, 503);
  assert.equal((await call('/sync', input)).status, 503);
  assert.equal((await call('/courses/sync', { source: 'canvas', courses: [{ id: '2527', name: 'EXC 3430', code: 'EXC 3430' }] })).status, 503);
  assert.equal(row().payload, '{');
});

test('admin triage reads open reports without screenshots and retrieves a single attachment on demand', async t => {
  const { call, env } = await isolatedSync(t);
  const screenshot = 'data:image/png;base64,' + 'a'.repeat(3000);
  const send = async (message) => (await (await call('/feedback', { category: 'bug', message, screenshot })).json()).item;
  const a = await send('first'), b = await send('second');
  assert.equal((await call('/admin/feedback', { id: b.id, action: 'done' })).status, 200);
  const open = await (await call('/feedback?status=open&attachments=none')).json();
  assert.equal(open.items.length, 1);
  assert.equal(open.items[0].id, a.id);
  assert.equal(open.items[0].hasScreenshot, true);
  assert.ok(!JSON.stringify(open).includes(screenshot));
  const full = await (await call('/feedback?id=' + b.id)).json();
  assert.equal(full.items.length, 1);
  assert.deepEqual(full.items[0].screenshots, [screenshot]);
  assert.equal((await call('/feedback?status=invalid')).status, 400);
  env.ADMIN_PROFILE_IDS = '';
  const own = await (await call('/feedback?id=' + b.id)).json();
  assert.equal(own.isAdmin, false);
  assert.ok(!JSON.stringify(own).includes(screenshot));
});
