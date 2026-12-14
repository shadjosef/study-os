/* Official Exam Grades, HK-dir DBH National Distributions & Anonymous Cohort Standing
 * Zero-dependency ES2020+ module exposing window.StudyGradesMetrics.
 * Lazy-loads ./emnebase.json ONLY on mount() or openModalForCourse() (never on initial page load).
 */
'use strict';

window.StudyGradesMetrics = (() => {
  const DATA_URL = './emnebase.json';
  const API_BASE = (
    document.documentElement.dataset.communityApi ||
    'https://shadjosef-study-os.shadjosef-study-os.workers.dev'
  ).replace(/\/+$/, '');
  const ANON_SEED_KEY = 'studyos-anon-grade-seed-v1';
  const MY_GRADES_KEY = 'studyos-my-logged-grades-v1';
  const WEB_STATE_KEY = 'study-os-web-state-v1';

  const GRADE_POINTS = { A: 5, B: 4, C: 3, D: 2, E: 1, F: 0 };
  const GRADE_COLORS = {
    A: '#10b981',
    B: '#14b8a6',
    C: '#3b82f6',
    D: '#f59e0b',
    E: '#f97316',
    F: '#ef4444',
    PASS: '#10b981',
    FAIL: '#ef4444',
  };
  const VALID_GRADES = new Set(['A', 'B', 'C', 'D', 'E', 'F', 'PASS', 'FAIL']);

  function isLocalDesktopMode() {
    try {
      const h = window.location?.hostname || '';
      return document.documentElement?.dataset?.studyMode === 'local'
        || h === '127.0.0.1'
        || h === 'localhost';
    } catch {
      return false;
    }
  }

  function resolveEmnebaseHref(query = '') {
    const base = isLocalDesktopMode() ? 'https://studyos.no/emnebase.html' : './emnebase.html';
    return `${base}${query}`;
  }

  function buildEmnebaseCourseHref(dbh, courseObj) {
    const id = String(dbh?.id || '').trim();
    if (id) return resolveEmnebaseHref(`?course=${encodeURIComponent(id)}`);
    const code = String(dbh?.code || courseObj?.code || '').trim();
    if (code) return resolveEmnebaseHref(`?q=${encodeURIComponent(code)}`);
    return resolveEmnebaseHref('');
  }
  const INST_RE = /^[0-9]{3,6}$/;
  const COURSE_CODE_RE = /^[A-ZÆØÅ0-9-]{2,20}$/;
  const KEY_RE = /^[0-9]{3,6}:[A-ZÆØÅ0-9-]{2,20}$/;
  const TERM_RE = /^20[2-3][0-9]-(?:H|V)$/;
  const TOKEN_RE = /^soc1_[0-9a-f]{64}$/;
  const SEED_RE = /^[A-Za-z0-9_-]{16,96}$/;
  const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const MAX_LOGGED_RECORDS = 80;
  const INITIAL_VISIBLE_ROWS = 10;

  const INST_SHORT_NAMES = {
    '8241': 'BI Oslo',
    '1150': 'NTNU',
    '1110': 'UiO',
    '1120': 'UiB',
    '1171': 'UiA',
    '1240': 'NHH',
    '1175': 'OsloMet',
    '1130': 'UiT',
  };

  const SCHOOL_HOST_TO_INST = [
    ['canvas.bi.no', '8241'],
    ['bi.instructure.com', '8241'],
    ['portal.bi.no', '8241'],
    ['ntnu.instructure.com', '1150'],
    ['canvas.ntnu.no', '1150'],
    ['uio.instructure.com', '1110'],
    ['canvas.uio.no', '1110'],
    ['mitt.uib.no', '1120'],
    ['uib.instructure.com', '1120'],
    ['uia.instructure.com', '1171'],
    ['canvas.uia.no', '1171'],
    ['nhh.instructure.com', '1240'],
    ['canvas.nhh.no', '1240'],
    ['oslomet.instructure.com', '1175'],
    ['canvas.oslomet.no', '1175'],
    ['uit.instructure.com', '1130'],
    ['canvas.uit.no', '1130'],
  ];

  const SCHOOL_NAME_TO_INST = [
    ['bi oslo', '8241'],
    ['handelshøyskolen bi', '8241'],
    ['bi norwegian', '8241'],
    ['ntnu', '1150'],
    ['teknisk-naturvitenskapelige', '1150'],
    ['uio', '1110'],
    ['universitetet i oslo', '1110'],
    ['university of oslo', '1110'],
    ['uib', '1120'],
    ['universitetet i bergen', '1120'],
    ['university of bergen', '1120'],
    ['uia', '1171'],
    ['universitetet i agder', '1171'],
    ['university of agder', '1171'],
    ['nhh', '1240'],
    ['norges handelshøyskole', '1240'],
    ['norwegian school of economics', '1240'],
    ['oslomet', '1175'],
    ['oslo metropolitan', '1175'],
    ['uit', '1130'],
    ['universitetet i tromsø', '1130'],
    ['arktiske universitet', '1130'],
  ];

  // Fast synchronous aliases so Study-OS catalog courses resolve even before emnebase.json loads
  const COURSE_ID_KEY_ALIASES = {
    'math-2588': ['8241:EBA1180', '8241:EBA1181'],
    'econ-2522': ['8241:EXC3420', '8241:SØK3420'],
    'acct-2527': ['8241:EXC3430', '8241:BØK3430'],
    'ob-2537': ['8241:EXC3460'],
    'prog-3021': ['8241:EBA3400'],
  };

  const CODE_KEY_ALIASES = {
    '8241:EBA1181': '8241:EBA1180',
  };

  let dbhPayload = null;
  let dbhLoadPromise = null;
  let instByCode = new Map();
  let byInstCode = new Map();
  let byCodeOnly = new Map();
  let byPracticeCourseId = new Map();
  let byId = new Map();

  let liveSummary = {};
  let liveSummaryPromise = null;
  let liveSummaryLoadedAt = 0;

  let mountedSlot = null;
  let lastCtx = null;
  let mountSeq = 0;
  let modalFetchSeq = 0;
  let pickerOpen = false;
  let pickerQuery = '';
  let showAllRows = false;
  let renderedCourseMap = new Map();

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const normCode = (raw) => String(raw || '').trim().toUpperCase().replace(/[\s-]+/g, '');

  const isDevSandbox = () => Boolean(window.StudyUI?.devMode?.isActive?.());

  const showToast = (msg) => {
    try { window.StudyUI?.toast?.(msg); } catch {}
  };

  const isSafeKey = (k) => typeof k === 'string' && !UNSAFE_KEYS.has(k) && KEY_RE.test(k);

  function getSavedCommunityToken() {
    let raw = '';
    try {
      raw = localStorage.getItem('study-os-community-profile') || '';
    } catch {}
    if (!raw) {
      try {
        raw = window.StudyCommunity?.getToken?.() || '';
      } catch {}
    }
    const tok = typeof raw === 'string' ? raw.trim() : '';
    return TOKEN_RE.test(tok) ? tok : '';
  }

  function getOrCreateAnonSeed() {
    try {
      const existing = localStorage.getItem(ANON_SEED_KEY);
      if (existing && SEED_RE.test(existing)) return existing;
    } catch {}
    let seed = '';
    try {
      const bytes = new Uint8Array(24);
      crypto.getRandomValues(bytes);
      seed = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      seed = `ephem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
    }
    if (!isDevSandbox()) {
      try { localStorage.setItem(ANON_SEED_KEY, seed); } catch {}
    }
    return seed;
  }

  function defaultTermForDate(todayIso) {
    let year = 2026;
    let month = 1;
    const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(todayIso || '').trim());
    if (m) {
      year = Number(m[1]);
      month = Number(m[2]);
    } else {
      const now = new Date();
      year = now.getFullYear();
      month = now.getMonth() + 1;
    }
    if (!Number.isFinite(year) || year < 2020 || year > 2039) year = 2026;
    return `${year}-${month <= 6 ? 'V' : 'H'}`;
  }

  function formatTermLong(term) {
    const m = /^(\d{4})-(H|V)$/.exec(String(term || '').toUpperCase());
    if (!m) return String(term || '');
    return `${m[2] === 'H' ? 'Autumn' : 'Spring'} ${m[1]} (${m[1]}-${m[2]})`;
  }

  function formatTermCohort(term) {
    const m = /^(\d{4})-(H|V)$/.exec(String(term || '').toUpperCase());
    if (!m) return String(term || '');
    return `${m[2] === 'H' ? 'Autumn' : 'Spring'} ${m[1]}`;
  }

  function letterFromAvg(avg) {
    if (avg == null || !Number.isFinite(Number(avg))) return 'B/IB';
    const v = Number(avg);
    if (v >= 4.5) return 'A';
    if (v >= 3.5) return 'B';
    if (v >= 2.5) return 'C';
    if (v >= 1.5) return 'D';
    if (v >= 0.5) return 'E';
    return 'F';
  }

  function formatGradeShort(grade) {
    const g = String(grade || '').toUpperCase();
    if (g === 'PASS') return 'Pass';
    if (g === 'FAIL') return 'Fail';
    return g;
  }

  function cleanGradeRecord(raw, fallbackTerm) {
    if (!raw || typeof raw !== 'object') return null;
    const parsedAt = typeof raw.updatedAt === 'string' ? Date.parse(raw.updatedAt) : NaN;
    const updatedAt = Number.isFinite(parsedAt) ? new Date(parsedAt).toISOString() : '';
    if (raw.deleted === true) {
      return { deleted: true, updatedAt: updatedAt || new Date(0).toISOString() };
    }
    const grade = typeof raw.grade === 'string' ? raw.grade.trim().toUpperCase() : '';
    if (!VALID_GRADES.has(grade)) return null;
    const rawTerm = typeof raw.term === 'string' ? raw.term.trim().toUpperCase() : '';
    const term = TERM_RE.test(rawTerm) ? rawTerm : (fallbackTerm || defaultTermForDate(lastCtx?.todayIso));
    const rawScore = raw.scorePct != null && raw.scorePct !== '' ? Number(raw.scorePct) : NaN;
    const scorePct = Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 100
      ? Math.round(rawScore * 10) / 10
      : null;
    const rawCredits = raw.credits != null && raw.credits !== '' ? Number(raw.credits) : NaN;
    const credits = Number.isFinite(rawCredits) && rawCredits >= 0.5 && rawCredits <= 60
      ? Math.round(rawCredits * 10) / 10
      : null;
    const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 120) : '';
    const school = typeof raw.school === 'string' ? raw.school.trim().slice(0, 40) : '';

    const out = { grade, term };
    if (scorePct !== null) out.scorePct = scorePct;
    if (credits !== null) out.credits = credits;
    if (title) out.title = title;
    if (school) out.school = school;
    if (updatedAt) out.updatedAt = updatedAt;
    return out;
  }

  function getAllLoggedGrades(opts = {}) {
    const includeDeleted = Boolean(opts && opts.includeDeleted);
    const out = {};
    try {
      const parsed = JSON.parse(localStorage.getItem(MY_GRADES_KEY) || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out;
      let count = 0;
      for (const [k, v] of Object.entries(parsed)) {
        if (!isSafeKey(k)) continue;
        const clean = cleanGradeRecord(v);
        if (!clean) continue;
        if (clean.deleted && !includeDeleted) continue;
        out[k] = clean;
        if (++count >= MAX_LOGGED_RECORDS) break;
      }
    } catch {}
    return out;
  }

  function writeAllLoggedGrades(map) {
    if (isDevSandbox()) return false;
    try {
      localStorage.setItem(MY_GRADES_KEY, JSON.stringify(map));
      return true;
    } catch {
      return false;
    }
  }

  function saveLocalGradeRecord(key, rec) {
    if (isDevSandbox()) {
      showToast('Dev Mode ON — grade reporting is paused.');
      return false;
    }
    if (!isSafeKey(key)) return false;
    const clean = cleanGradeRecord(rec);
    if (!clean || clean.deleted) return false;
    const all = getAllLoggedGrades({ includeDeleted: true });
    all[key] = clean;
    const entries = Object.entries(all);
    if (entries.length > MAX_LOGGED_RECORDS) {
      entries.sort((a, b) => (Date.parse(b[1].updatedAt || '') || 0) - (Date.parse(a[1].updatedAt || '') || 0));
      return writeAllLoggedGrades(Object.fromEntries(entries.slice(0, MAX_LOGGED_RECORDS)));
    }
    return writeAllLoggedGrades(all);
  }

  function removeLocalGradeRecord(key) {
    if (isDevSandbox()) {
      showToast('Dev Mode ON — grade reporting is paused.');
      return false;
    }
    if (!isSafeKey(key)) return false;
    const all = getAllLoggedGrades({ includeDeleted: true });
    if (!(key in all) || all[key]?.deleted) return false;
    all[key] = { deleted: true, updatedAt: new Date().toISOString() };
    return writeAllLoggedGrades(all);
  }

  function recordsEqual(a, b) {
    if (Boolean(a.deleted) !== Boolean(b.deleted)) return false;
    if (a.deleted && b.deleted) return true;
    return a.grade === b.grade
      && a.term === b.term
      && (a.scorePct ?? null) === (b.scorePct ?? null)
      && (a.credits ?? null) === (b.credits ?? null)
      && (a.title || '') === (b.title || '')
      && (a.school || '') === (b.school || '');
  }

  function mergeLoggedGrades(incomingMap) {
    if (isDevSandbox()) return 0;
    if (!incomingMap || typeof incomingMap !== 'object' || Array.isArray(incomingMap)) return 0;
    const current = getAllLoggedGrades({ includeDeleted: true });
    let changed = 0;
    let mutatedStorage = false;
    for (const [k, raw] of Object.entries(incomingMap)) {
      if (!isSafeKey(k)) continue;
      const inc = cleanGradeRecord(raw);
      if (!inc) continue;
      const cur = current[k];
      if (!cur) {
        current[k] = inc;
        mutatedStorage = true;
        if (!inc.deleted) changed += 1;
        continue;
      }
      const curAt = Date.parse(cur.updatedAt || '') || 0;
      const incAt = Date.parse(inc.updatedAt || '') || 0;
      if (incAt > curAt && !recordsEqual(cur, inc)) {
        current[k] = inc;
        mutatedStorage = true;
        changed += 1;
      } else if (incAt === curAt && !cur.deleted && !inc.deleted && !recordsEqual(cur, inc)) {
        // Fill missing metadata without overwriting an existing grade
        const enriched = {
          ...cur,
          ...(cur.credits == null && inc.credits != null ? { credits: inc.credits } : {}),
          ...(!cur.title && inc.title ? { title: inc.title } : {}),
          ...(!cur.school && inc.school ? { school: inc.school } : {}),
          ...(cur.scorePct == null && inc.scorePct != null ? { scorePct: inc.scorePct } : {}),
        };
        if (!recordsEqual(cur, enriched)) {
          current[k] = enriched;
          mutatedStorage = true;
          changed += 1;
        }
      }
    }
    if (mutatedStorage) {
      const entries = Object.entries(current);
      if (entries.length > MAX_LOGGED_RECORDS) {
        entries.sort((a, b) => (Date.parse(b[1].updatedAt || '') || 0) - (Date.parse(a[1].updatedAt || '') || 0));
      }
      writeAllLoggedGrades(Object.fromEntries(entries.slice(0, MAX_LOGGED_RECORDS)));
      if (changed > 0 && mountedSlot && mountedSlot.isConnected) {
        refreshMountedContent();
      }
    }
    return changed;
  }

  function indexDbhPayload(data) {
    dbhPayload = data;
    instByCode = new Map((data.institutions || []).map((i) => [String(i.code), i]));
    byInstCode = new Map();
    byCodeOnly = new Map();
    byPracticeCourseId = new Map();
    byId = new Map();

    for (const c of (data.courses || [])) {
      if (!c || !c.inst || !c.code) continue;
      const inst = String(c.inst);
      const nc = normCode(c.code);
      const key = `${inst}:${nc}`;
      byInstCode.set(key, c);
      if (c.id) byId.set(String(c.id), c);

      let listByCode = byCodeOnly.get(nc);
      if (!listByCode) {
        listByCode = [];
        byCodeOnly.set(nc, listByCode);
      }
      listByCode.push(c);

      const pcid = c.practice?.courseId;
      if (pcid) {
        let pList = byPracticeCourseId.get(pcid);
        if (!pList) {
          pList = [];
          byPracticeCourseId.set(pcid, pList);
        }
        pList.push(c);
      }
    }

    for (const arr of byCodeOnly.values()) {
      arr.sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0));
    }
    for (const arr of byPracticeCourseId.values()) {
      arr.sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0));
    }
  }

  let dbhLoadFailed = false;

  function ensureDbhLoaded() {
    if (dbhPayload) return Promise.resolve(dbhPayload);
    if (!dbhLoadPromise) {
      dbhLoadFailed = false;
      dbhLoadPromise = fetch(DATA_URL, { credentials: 'same-origin' })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((data) => {
          if (!data || !Array.isArray(data.courses)) {
            throw new Error('Invalid emnebase dataset');
          }
          dbhLoadFailed = false;
          indexDbhPayload(data);
          return data;
        })
        .catch((err) => {
          dbhLoadFailed = true;
          dbhLoadPromise = null;
          throw err;
        });
    }
    return dbhLoadPromise;
  }

  function ensureLiveSummaryLoaded(force = false) {
    const fresh = !force && liveSummaryLoadedAt > 0 && (Date.now() - liveSummaryLoadedAt) < 60_000;
    if (fresh) return Promise.resolve(liveSummary);
    if (!liveSummaryPromise) {
      liveSummaryPromise = fetch(`${API_BASE}/grades/summary`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.courses && typeof data.courses === 'object') {
            liveSummary = data.courses;
            liveSummaryLoadedAt = Date.now();
          }
          return liveSummary;
        })
        .catch(() => liveSummary)
        .finally(() => {
          liveSummaryPromise = null;
        });
    }
    return liveSummaryPromise;
  }

  function resolveInstFromHint(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (INST_RE.test(s)) return s;
    const low = s.toLowerCase();

    // Try URL hostname match first
    if (low.includes('://') || low.includes('.')) {
      let host = '';
      try {
        host = new URL(low.includes('://') ? s : `https://${s}`).hostname.toLowerCase();
      } catch {}
      if (host) {
        for (const [domain, code] of SCHOOL_HOST_TO_INST) {
          if (host === domain || host.endsWith(`.${domain}`)) return code;
        }
      }
      for (const [domain, code] of SCHOOL_HOST_TO_INST) {
        if (low.includes(domain)) return code;
      }
    }

    if (low === 'bi') return '8241';
    for (const [needle, code] of SCHOOL_NAME_TO_INST) {
      if (low === needle || low.includes(needle)) return code;
    }
    return '';
  }

  function getDefaultUserInst(ctx) {
    const hints = [
      ctx?.schoolInfo?.origin,
      ctx?.schoolInfo?.school,
      ctx?.userSchool?.canvasOrigin,
      ctx?.userSchool?.name,
      ctx?.canvasSnapshot?.canvasOrigin,
      ctx?.canvasSnapshot?.origin,
      ctx?.canvasSnapshot?.school,
      ctx?.canvasSnapshot?.courses?.[0]?.url,
    ];
    for (const h of hints) {
      const hit = resolveInstFromHint(h);
      if (hit) return hit;
    }
    try {
      const prof = window.StudyCommunity?.getCurrentProfile?.();
      const hit = resolveInstFromHint(prof?.canvasOrigin) || resolveInstFromHint(prof?.school);
      if (hit) return hit;
    } catch {}
    try {
      const loc = window.StudyCommunity?.readLocalSchool?.();
      const hit = resolveInstFromHint(loc?.canvasOrigin) || resolveInstFromHint(loc?.school);
      if (hit) return hit;
    } catch {}
    return '';
  }

  function extractCandidateCodes(rawCode, rawName) {
    const out = [];
    const seen = new Set();
    const push = (val) => {
      const n = normCode(val);
      if (!n || n.length < 3 || !COURSE_CODE_RE.test(n)) return;
      if (/^[HV]\d{2,4}$/.test(n) || /^\d+$/.test(n)) return;
      if (!seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    };

    const addVariantsFromToken = (tok) => {
      const clean = String(tok || '').trim().toUpperCase();
      if (!clean) return;
      // Strip trailing Canvas section/exam-instance suffix like -1, -2, -01 (e.g. BE-111-1 -> BE-111)
      const noTrailNum = clean.replace(/-\d{1,2}$/, '');
      const baseNorm = normCode(noTrailNum);
      // BI 5th exam-variant digit: e.g. EXC 34301 -> EXC3430
      const bi5 = /^([A-ZÆØÅ]{2,5})(\d{4})\d$/.exec(baseNorm);
      if (bi5) {
        push(`${bi5[1]}${bi5[2]}`);
      }
      if (noTrailNum !== clean) {
        push(noTrailNum);
      }
      push(clean);
      const noTrailSuffix = clean.replace(/-[A-ZÆØÅ0-9]{1,2}$/, '');
      if (noTrailSuffix !== clean && noTrailSuffix !== noTrailNum) {
        push(noTrailSuffix);
      }
    };

    const scanText = (text) => {
      const s = String(text || '').trim().toUpperCase();
      if (!s) return;
      if (/^[A-ZÆØÅ][A-ZÆØÅ0-9]{0,9}[\s-]?\d{1,5}(?:-[A-ZÆØÅ0-9]{1,3})?$/.test(s)) {
        addVariantsFromToken(s);
      } else if (!/\s/.test(s) && /^[A-ZÆØÅ]{4,14}$/.test(s)) {
        push(s);
      }
      const re = /(?:^|[\s([,/|·:–—])([A-ZÆØÅ][A-ZÆØÅ0-9]{0,9}(?:[\s-]\d{1,5}|\d{1,5})(?:-[A-ZÆØÅ0-9]{1,3})?)(?=$|[\s)\],/|·:–—])/g;
      let m;
      while ((m = re.exec(s)) !== null) {
        addVariantsFromToken(m[1]);
      }
    };

    scanText(rawCode);
    if (rawName && out.length < 3) {
      scanText(rawName);
    }
    return out;
  }

  function cleanDisplayCode(rawCode, rawName) {
    const candidates = extractCandidateCodes(rawCode, rawName);
    if (candidates.length) return candidates[0];
    const fallback = normCode(rawCode).slice(0, 20);
    return COURSE_CODE_RE.test(fallback) ? fallback : '';
  }

  function matchDbhForCourse({ courseId = '', code = '', name = '', inst = '', allowCrossInst = false }) {
    if (!dbhPayload) return null;
    const candidates = extractCandidateCodes(code, name);

    // 1. Match Study-OS practice.courseId first: prefer exact normCode match (e.g. EXC3420 over SØK3420),
    //    then fall back to highest total (e.g. math-2588 / EBA 1181 -> 8241:EBA1180).
    if (courseId) {
      const practiceMatches = byPracticeCourseId.get(String(courseId)) || [];
      if (practiceMatches.length) {
        for (const cand of candidates) {
          const exact = practiceMatches.find((c) => normCode(c.code) === cand);
          if (exact) return exact;
        }
        return practiceMatches[0];
      }
    }

    // 2. Try inst + candidate code (including known aliases like 8241:EBA1181 -> 8241:EBA1180)
    if (inst) {
      for (const cand of candidates) {
        const direct = byInstCode.get(`${inst}:${cand}`);
        if (direct) return direct;
        const aliasedKey = CODE_KEY_ALIASES[`${inst}:${cand}`];
        if (aliasedKey && byInstCode.has(aliasedKey)) {
          return byInstCode.get(aliasedKey);
        }
      }
    }

    // 3. Cross-institution code match when institution wasn't strictly pinned by origin URL
    if (allowCrossInst || !inst) {
      for (const cand of candidates) {
        const list = byCodeOnly.get(cand);
        if (list && list.length) {
          if (inst) {
            const sameInst = list.find((c) => c.inst === inst);
            if (sameInst) return sameInst;
          }
          return list[0];
        }
      }
    }
    return null;
  }

  function computeOfficialPercentile(dbhCourse, grade) {
    if (!dbhCourse) return null;
    const g = String(grade || '').toUpperCase();
    if (dbhCourse.scale === 'A-F' && Array.isArray(dbhCourse.dist) && dbhCourse.dist.length === 6) {
      const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
      const idx = labels.indexOf(g);
      if (idx < 0) return null;
      const total = dbhCourse.dist.reduce((a, b) => a + Number(b || 0), 0);
      if (total <= 0) return null;
      const strictlyBetter = dbhCourse.dist.slice(0, idx).reduce((a, b) => a + Number(b || 0), 0);
      const same = Number(dbhCourse.dist[idx] || 0);
      const strictlyWorse = dbhCourse.dist.slice(idx + 1).reduce((a, b) => a + Number(b || 0), 0);
      const topPct = Math.max(1, Math.min(100, Math.round(((strictlyBetter + same * 0.5) / total) * 100)));
      const beatPct = Math.max(0, Math.min(99, Math.round((strictlyWorse / total) * 100)));
      const samePct = Math.round((same / total) * 100);
      const totalStr = total.toLocaleString('en-US');
      return {
        total,
        topPct,
        beatPct,
        samePct,
        grade: g,
        shortLabel: g === 'F' ? `Fail (${samePct}%)` : `Top ${topPct}%`,
        headline: g === 'F'
          ? `Fail (F) · ${samePct}% of ${totalStr} candidates in ${dbhCourse.code}`
          : `Top ${topPct}% · beat ${beatPct}% of ${totalStr} candidates`,
        detail: `${samePct}% also earned ${g}. Official HK-dir DBH avg: ${dbhCourse.grade}${dbhCourse.avg != null ? ` (${Number(dbhCourse.avg).toFixed(2)})` : ''} · Fail ${Number(dbhCourse.failPct || 0).toFixed(1)}%.`,
      };
    }

    if (g !== 'PASS' && g !== 'FAIL') return null;
    const pass = Number(dbhCourse.dist?.[0] || 0);
    const fail = Number(dbhCourse.dist?.[1] || 0);
    const total = pass + fail;
    if (total <= 0) return null;
    const passPct = Math.round((pass / total) * 100);
    const failPct = 100 - passPct;
    const totalStr = total.toLocaleString('en-US');
    return {
      total,
      passPct,
      failPct,
      grade: g,
      shortLabel: g === 'PASS' ? `${passPct}% passed` : `${failPct}% failed`,
      headline: g === 'PASS'
        ? `Passed · ${passPct}% of ${totalStr} candidates passed ${dbhCourse.code}`
        : `Failed · ${failPct}% of ${totalStr} candidates failed ${dbhCourse.code}`,
      detail: 'Official HK-dir DBH pass/fail distribution.',
    };
  }

  function computePersonalGpa(records, dbhByKey) {
    let weightedSum = 0;
    let afCredits = 0;
    let totalCredits = 0;
    let afCount = 0;
    let loggedCount = 0;
    let topPctSum = 0;
    let topPctCount = 0;

    for (const [key, rec] of Object.entries(records || {})) {
      if (!rec || typeof rec !== 'object') continue;
      const g = String(rec.grade || '').toUpperCase();
      if (!VALID_GRADES.has(g)) continue;
      const dbhCourse = dbhByKey && typeof dbhByKey.get === 'function' ? dbhByKey.get(key) : null;
      const rawCredits = Number(dbhCourse?.credits || rec.credits || 7.5);
      const credits = Number.isFinite(rawCredits) && rawCredits > 0 ? rawCredits : 7.5;

      loggedCount += 1;
      totalCredits += credits;

      if (g in GRADE_POINTS) {
        afCount += 1;
        afCredits += credits;
        weightedSum += GRADE_POINTS[g] * credits;
        if (dbhCourse) {
          const perc = computeOfficialPercentile(dbhCourse, g);
          if (perc && Number.isFinite(perc.topPct)) {
            topPctSum += perc.topPct;
            topPctCount += 1;
          }
        }
      }
    }

    const gpa = afCredits > 0 ? Math.round((weightedSum / afCredits) * 100) / 100 : null;
    const letter = gpa != null ? letterFromAvg(gpa) : null;
    const avgTopPct = topPctCount > 0 ? Math.round(topPctSum / topPctCount) : null;

    return {
      gpa,
      letter,
      totalCredits: Math.round(totalCredits * 10) / 10,
      afCredits: Math.round(afCredits * 10) / 10,
      afCount,
      loggedCount,
      avgTopPct,
      topPctCount,
    };
  }

  function getStudyOsSolvedCount(courseId, ctx) {
    if (!courseId) return 0;
    const cp = ctx?.analytics?.courseProgress?.[courseId];
    const done = Number(cp?.done || 0);
    const byC = Number(ctx?.analytics?.subgroups?.byCourse?.[courseId]?.count || 0);
    if (done > 0) return done;
    if (byC > 0) return byC;
    const recs = ctx?.records;
    if (recs && typeof recs === 'object') {
      const prefix = `${courseId}:`;
      let cnt = 0;
      for (const [qid, r] of Object.entries(recs)) {
        if (qid.startsWith(prefix) && r?.status === 'done') cnt += 1;
      }
      if (cnt > 0) return cnt;
    }
    return 0;
  }

  function loadFallbackWebSnapshots() {
    try {
      const ws = JSON.parse(localStorage.getItem(WEB_STATE_KEY) || 'null');
      return {
        canvasSnapshot: ws?.canvasSnapshot || null,
        portalSnapshot: ws?.portalSnapshot || null,
      };
    } catch {
      return { canvasSnapshot: null, portalSnapshot: null };
    }
  }

  function getLoggedGradeForCourse(courseId, code, inst = '8241') {
    const all = getAllLoggedGrades();
    if (!Object.keys(all).length) return null;

    const instCode = resolveInstFromHint(inst) || '8241';
    const candidates = extractCandidateCodes(code, '');
    const keysToTry = [];
    const seen = new Set();
    const pushKey = (k) => {
      if (k && !seen.has(k)) {
        seen.add(k);
        keysToTry.push(k);
      }
    };

    if (courseId) {
      const practiceList = byPracticeCourseId.get(String(courseId)) || [];
      for (const cand of candidates) {
        const exact = practiceList.find((c) => normCode(c.code) === cand);
        if (exact) pushKey(`${exact.inst}:${normCode(exact.code)}`);
      }
      for (const c of practiceList) {
        pushKey(`${c.inst}:${normCode(c.code)}`);
      }
      for (const aliasKey of (COURSE_ID_KEY_ALIASES[courseId] || [])) {
        pushKey(aliasKey);
      }
    }

    for (const cand of candidates) {
      const k = `${instCode}:${cand}`;
      pushKey(k);
      if (CODE_KEY_ALIASES[k]) pushKey(CODE_KEY_ALIASES[k]);
    }
    const rawNorm = normCode(code);
    if (rawNorm) {
      const k = `${instCode}:${rawNorm}`;
      pushKey(k);
      if (CODE_KEY_ALIASES[k]) pushKey(CODE_KEY_ALIASES[k]);
    }

    for (const key of keysToTry) {
      const rec = all[key];
      if (!rec) continue;
      const dbhCourse = byInstCode.get(key) || null;
      const percentile = dbhCourse ? computeOfficialPercentile(dbhCourse, rec.grade) : null;
      return {
        grade: rec.grade,
        term: rec.term,
        scorePct: rec.scorePct ?? null,
        credits: rec.credits ?? dbhCourse?.credits ?? null,
        updatedAt: rec.updatedAt || '',
        key,
        dbhCourse,
        percentile,
      };
    }
    return null;
  }

  function buildUnifiedCourses(ctx) {
    const loggedMap = getAllLoggedGrades();
    const userInst = getDefaultUserInst(ctx);
    const byKey = new Map();
    const fallbackSnaps = (ctx?.canvasSnapshot === undefined || ctx?.portalSnapshot === undefined)
      ? loadFallbackWebSnapshots()
      : null;

    const upsert = (entry) => {
      if (!entry || !isSafeKey(entry.key)) return;
      const existing = byKey.get(entry.key);
      if (!existing) {
        byKey.set(entry.key, entry);
        return;
      }
      if (!existing.dbhCourse && entry.dbhCourse) existing.dbhCourse = entry.dbhCourse;
      if (!existing.studyosCourseId && entry.studyosCourseId) existing.studyosCourseId = entry.studyosCourseId;
      if (!existing.logged && entry.logged) existing.logged = entry.logged;
      if (entry.studyosQuestions > existing.studyosQuestions) existing.studyosQuestions = entry.studyosQuestions;
      if (!existing.name || existing.name === existing.code) {
        if (entry.name) existing.name = entry.name;
      }
      if (!existing.credits && entry.credits) existing.credits = entry.credits;
      if (entry.priority < existing.priority) existing.priority = entry.priority;
    };

    // 1. User's already-logged courses (highest priority, sorted by most recent update / term)
    const loggedEntries = Object.entries(loggedMap).sort((a, b) => {
      const tb = Date.parse(b[1].updatedAt || '') || 0;
      const ta = Date.parse(a[1].updatedAt || '') || 0;
      if (tb !== ta) return tb - ta;
      return String(b[1].term || '').localeCompare(String(a[1].term || ''));
    });

    for (const [key, rec] of loggedEntries) {
      const [inst, codeNorm] = key.split(':');
      const dbh = byInstCode.get(key) || null;
      const pcid = dbh?.practice?.courseId || '';
      const qCount = getStudyOsSolvedCount(pcid, ctx);
      upsert({
        key,
        inst,
        norm: codeNorm,
        code: dbh?.code || codeNorm,
        name: dbh?.name || rec.title || codeNorm,
        school: dbh?.school || rec.school || INST_SHORT_NAMES[inst] || inst,
        credits: dbh?.credits ?? rec.credits ?? 7.5,
        scale: dbh?.scale || (rec.grade === 'PASS' || rec.grade === 'FAIL' ? 'B/IB' : 'A-F'),
        dbhCourse: dbh,
        logged: rec,
        studyosCourseId: pcid,
        studyosQuestions: qCount,
        priority: 0,
      });
    }

    // 2. Active Study-OS boot.catalog courses
    const catalog = Array.isArray(ctx?.catalog) ? ctx.catalog : [];
    for (const c of catalog) {
      if (!c) continue;
      const explicitInst = resolveInstFromHint(c.inst) || resolveInstFromHint(c.school) || resolveInstFromHint(c.canvasUrl);
      const instGuess = explicitInst || '8241';
      const dbh = matchDbhForCourse({
        courseId: c.courseId,
        code: c.code,
        name: c.title || c.shortTitle,
        inst: instGuess,
        allowCrossInst: false,
      });

      let inst = dbh?.inst || instGuess;
      let codeNorm = dbh ? normCode(dbh.code) : (cleanDisplayCode(c.code, c.title) || normCode(c.code));
      if (!codeNorm) continue;

      // Apply known alias (e.g. math-2588 / EBA1181 -> 8241:EBA1180) even before emnebase.json finishes loading
      let key = `${inst}:${codeNorm}`;
      if (!dbh && CODE_KEY_ALIASES[key]) {
        key = CODE_KEY_ALIASES[key];
        const parts = key.split(':');
        inst = parts[0];
        codeNorm = parts[1];
      }
      if (!isSafeKey(key)) continue;

      const logged = loggedMap[key] || null;
      const qCount = getStudyOsSolvedCount(c.courseId, ctx);
      upsert({
        key,
        inst,
        norm: codeNorm,
        code: dbh?.code || (c.code ? String(c.code).trim() : codeNorm),
        name: c.title || dbh?.name || c.shortTitle || codeNorm,
        school: dbh?.school || INST_SHORT_NAMES[inst] || 'BI Oslo',
        credits: dbh?.credits ?? Number(c.credits || 7.5),
        scale: dbh?.scale || 'A-F',
        dbhCourse: dbh,
        logged,
        studyosCourseId: c.courseId || '',
        studyosQuestions: qCount,
        priority: logged ? 0 : 1,
      });
    }

    // 3. Synced Canvas Snapshot, Desktop Canvas Archive, and BI Portal courses
    const canvasSnap = ctx?.canvasSnapshot !== undefined ? ctx.canvasSnapshot : fallbackSnaps?.canvasSnapshot;
    const portalSnap = ctx?.portalSnapshot !== undefined ? ctx.portalSnapshot : fallbackSnaps?.portalSnapshot;
    const canvasArchive = ctx?.canvasArchive || null;

    const syncedBatches = [
      {
        courses: Array.isArray(canvasSnap?.courses) ? canvasSnap.courses : [],
        batchInst: resolveInstFromHint(canvasSnap?.canvasOrigin || canvasSnap?.origin || canvasSnap?.school) || userInst,
        source: 'canvas',
      },
      {
        courses: Array.isArray(canvasArchive?.courses) ? canvasArchive.courses : [],
        batchInst: resolveInstFromHint(canvasArchive?.origin || canvasArchive?.school) || userInst || '8241',
        source: 'archive',
      },
      {
        courses: Array.isArray(portalSnap?.courses) ? portalSnap.courses : [],
        batchInst: '8241',
        source: 'portal',
      },
    ];

    for (const batch of syncedBatches) {
      for (const sc of batch.courses) {
        if (!sc || typeof sc !== 'object') continue;
        const rawCode = sc.code || sc.courseCode || sc.course_code || '';
        const rawName = sc.name || sc.title || '';
        const courseOriginInst = resolveInstFromHint(sc.inst)
          || resolveInstFromHint(sc.url)
          || resolveInstFromHint(sc.canvasUrl)
          || resolveInstFromHint(sc.school);
        const instGuess = courseOriginInst || batch.batchInst || '';
        const dbh = matchDbhForCourse({
          code: rawCode,
          name: rawName,
          inst: instGuess,
          allowCrossInst: !courseOriginInst,
        });

        let inst = dbh?.inst || instGuess || userInst || '8241';
        let codeNorm = dbh ? normCode(dbh.code) : cleanDisplayCode(rawCode, rawName);
        if (!codeNorm || !COURSE_CODE_RE.test(codeNorm)) continue;

        let key = `${inst}:${codeNorm}`;
        if (!dbh && CODE_KEY_ALIASES[key]) {
          key = CODE_KEY_ALIASES[key];
          const parts = key.split(':');
          inst = parts[0];
          codeNorm = parts[1];
        }
        if (!isSafeKey(key)) continue;

        const logged = loggedMap[key] || null;
        const pcid = dbh?.practice?.courseId || '';
        const qCount = getStudyOsSolvedCount(pcid, ctx);
        upsert({
          key,
          inst,
          norm: codeNorm,
          code: dbh?.code || codeNorm,
          name: dbh?.name || String(rawName || codeNorm).trim().slice(0, 120),
          school: dbh?.school || INST_SHORT_NAMES[inst] || 'University',
          credits: dbh?.credits ?? (Number(sc.credits) || 7.5),
          scale: dbh?.scale || 'A-F',
          dbhCourse: dbh,
          logged,
          studyosCourseId: pcid,
          studyosQuestions: qCount,
          priority: logged ? 0 : 2,
        });
      }
    }

    const list = [...byKey.values()];
    list.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      if (a.priority === 0 && b.priority === 0) {
        const tb = Date.parse(b.logged?.updatedAt || '') || 0;
        const ta = Date.parse(a.logged?.updatedAt || '') || 0;
        if (tb !== ta) return tb - ta;
        return String(b.logged?.term || '').localeCompare(String(a.logged?.term || ''));
      }
      return (b.studyosQuestions - a.studyosQuestions)
        || ((Number(b.dbhCourse?.total) || 0) - (Number(a.dbhCourse?.total) || 0))
        || a.code.localeCompare(b.code);
    });
    return list;
  }

  function buildHistogramHtml(dbhCourse, loggedGrade = '', customDist = null) {
    const mine = String(loggedGrade || '').toUpperCase();

    if (customDist && !Array.isArray(customDist)) {
      if ('A' in customDist) {
        const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
        const vals = labels.map((l) => Number(customDist[l] || 0));
        const total = Math.max(1, vals.reduce((a, b) => a + b, 0));
        const maxVal = Math.max(1, ...vals);
        return `<div class="mc-og-hist" aria-label="Grade distribution A to F">
          ${vals.map((cnt, i) => {
            const lbl = labels[i];
            const pct = Math.round((cnt / total) * 100);
            const hPct = cnt > 0 ? Math.max(10, Math.round((cnt / maxVal) * 100)) : 4;
            const cls = `mc-og-bar${i === 5 ? ' is-f' : ''}${mine === lbl ? ' is-mine' : ''}`;
            return `<div class="mc-og-bar-col" title="${lbl}: ${cnt} (${pct}%)">
              <div class="mc-og-bar-track"><div class="${cls}" style="height:${hPct}%"></div></div>
              <span>${lbl}</span>
            </div>`;
          }).join('')}
        </div>`;
      }
      const pass = Number(customDist.PASS || 0);
      const fail = Number(customDist.FAIL || 0);
      const tot = Math.max(1, pass + fail);
      const maxVal = Math.max(1, pass, fail);
      const passH = pass > 0 ? Math.max(10, Math.round((pass / maxVal) * 100)) : 4;
      const failH = fail > 0 ? Math.max(10, Math.round((fail / maxVal) * 100)) : 4;
      return `<div class="mc-og-hist" aria-label="Pass and fail distribution">
        <div class="mc-og-bar-col" title="Pass: ${pass} (${Math.round((pass / tot) * 100)}%)">
          <div class="mc-og-bar-track"><div class="mc-og-bar${mine === 'PASS' ? ' is-mine' : ''}" style="height:${passH}%"></div></div>
          <span>P</span>
        </div>
        <div class="mc-og-bar-col" title="Fail: ${fail} (${Math.round((fail / tot) * 100)}%)">
          <div class="mc-og-bar-track"><div class="mc-og-bar is-f${mine === 'FAIL' ? ' is-mine' : ''}" style="height:${failH}%"></div></div>
          <span>F</span>
        </div>
      </div>`;
    }

    if (!dbhCourse || !Array.isArray(dbhCourse.dist) || !dbhCourse.dist.length) {
      return `<div class="mc-og-hist" aria-label="No historical DBH data" style="justify-content:center;align-items:center;min-width:128px">
        <span class="muted" style="font-size:11px;white-space:nowrap">No DBH stats</span>
      </div>`;
    }

    if (dbhCourse.scale === 'A-F' && dbhCourse.dist.length === 6) {
      const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
      const vals = dbhCourse.dist.map((v) => Number(v || 0));
      const total = Math.max(1, vals.reduce((a, b) => a + b, 0));
      const maxVal = Math.max(1, ...vals);
      return `<div class="mc-og-hist" aria-label="Official HK-dir DBH grade distribution A to F">
        ${vals.map((cnt, i) => {
          const lbl = labels[i];
          const pct = Math.round((cnt / total) * 100);
          const hPct = cnt > 0 ? Math.max(10, Math.round((cnt / maxVal) * 100)) : 4;
          const cls = `mc-og-bar${i === 5 ? ' is-f' : ''}${mine === lbl ? ' is-mine' : ''}`;
          return `<div class="mc-og-bar-col" title="${lbl}: ${cnt.toLocaleString('en-US')} (${pct}%)">
            <div class="mc-og-bar-track"><div class="${cls}" style="height:${hPct}%"></div></div>
            <span>${lbl}</span>
          </div>`;
        }).join('')}
      </div>`;
    }

    const pass = Number(dbhCourse.dist[0] || 0);
    const fail = Number(dbhCourse.dist[1] || 0);
    const tot = Math.max(1, pass + fail);
    const maxVal = Math.max(1, pass, fail);
    const passH = pass > 0 ? Math.max(10, Math.round((pass / maxVal) * 100)) : 4;
    const failH = fail > 0 ? Math.max(10, Math.round((fail / maxVal) * 100)) : 4;
    return `<div class="mc-og-hist" aria-label="Official HK-dir DBH pass and fail distribution">
      <div class="mc-og-bar-col" title="Pass: ${pass.toLocaleString('en-US')} (${Math.round((pass / tot) * 100)}%)">
        <div class="mc-og-bar-track"><div class="mc-og-bar${mine === 'PASS' ? ' is-mine' : ''}" style="height:${passH}%"></div></div>
        <span>B</span>
      </div>
      <div class="mc-og-bar-col" title="Fail: ${fail.toLocaleString('en-US')} (${Math.round((fail / tot) * 100)}%)">
        <div class="mc-og-bar-track"><div class="mc-og-bar is-f${mine === 'FAIL' ? ' is-mine' : ''}" style="height:${failH}%"></div></div>
        <span>IB</span>
      </div>
    </div>`;
  }

  function renderKpiStripHtml(loggedMap) {
    const stats = computePersonalGpa(loggedMap, byInstCode);
    if (!stats.loggedCount) return '';

    const gpaVal = stats.gpa != null ? `${stats.gpa.toFixed(2)} · ${stats.letter}` : 'Pass/Fail';
    const gpaSub = stats.afCount > 0
      ? `${stats.afCount} graded · ${stats.afCredits} ECTS`
      : `${stats.loggedCount} pass/fail course${stats.loggedCount === 1 ? '' : 's'}`;
    const standVal = stats.avgTopPct != null ? `Top ${stats.avgTopPct}%` : '—';
    const standSub = stats.topPctCount > 0
      ? `across ${stats.topPctCount} DBH course${stats.topPctCount === 1 ? '' : 's'}`
      : 'Log an A–F DBH course';

    return `<div class="mc-og-kpi-strip" aria-label="Personal ECTS GPA and standing summary">
      <div class="mc-og-kpi-tile">
        <small>ECTS GPA</small>
        <b>${esc(gpaVal)}</b>
        <span>${esc(gpaSub)}</span>
      </div>
      <div class="mc-og-kpi-tile">
        <small>Avg Standing</small>
        <b>${esc(standVal)}</b>
        <span>${esc(standSub)}</span>
      </div>
      <div class="mc-og-kpi-tile">
        <small>Logged Exams</small>
        <b>${stats.loggedCount} course${stats.loggedCount === 1 ? '' : 's'}</b>
        <span>${esc(String(stats.totalCredits))} ECTS</span>
      </div>
      <div class="mc-og-kpi-tile">
        <small>Privacy</small>
        <b>HMAC-SHA-256</b>
        <span>Unlinkable · k ≥ 5</span>
      </div>
    </div>`;
  }

  function renderCourseRowHtml(item) {
    const dbh = item.dbhCourse;
    const live = liveSummary[item.key] || null;
    const logged = item.logged;
    const loggedGrade = logged?.grade || '';
    const perc = logged && dbh ? computeOfficialPercentile(dbh, loggedGrade) : null;

    let dbhLine = '';
    if (dbh) {
      const candStr = Number(dbh.total || 0).toLocaleString('en-US');
      const ds = computeDbhDistSummary(dbh);
      if (dbh.scale === 'A-F' && ds && ds.medianLetter) {
        const passPart = ds.passAvg != null ? ` · Pass avg ${ds.passAvg.toFixed(2)}` : '';
        dbhLine = `Median ${ds.medianLetter} · Avg ${dbh.grade} (${Number(dbh.avg || 0).toFixed(2)})${passPart} · Fail ${Number(dbh.failPct || 0).toFixed(1)}% · ${candStr} cand.`;
      } else if (dbh.scale === 'A-F' && dbh.avg != null) {
        dbhLine = `Avg ${dbh.grade} (${Number(dbh.avg).toFixed(2)}) · Fail ${Number(dbh.failPct || 0).toFixed(1)}% · ${candStr} cand.`;
      } else {
        dbhLine = `Pass/Fail · Fail ${Number(dbh.failPct || 0).toFixed(1)}% · ${candStr} cand.`;
      }
    } else if (!dbhPayload && !dbhLoadFailed) {
      dbhLine = 'Loading HK-dir DBH stats…';
    } else if (!dbhPayload && dbhLoadFailed) {
      dbhLine = `${item.credits || 7.5} ECTS · HK-dir DBH offline`;
    } else {
      dbhLine = `${item.credits || 7.5} ECTS · No HK-dir DBH stats`;
    }

    const liveChip = live?.totalReports > 0
      ? `<span class="mc-og-live-chip">Live: ${Number(live.totalReports)} anon</span>`
      : '';
    const studyosChip = item.studyosQuestions > 0
      ? `<span class="mc-og-school">${item.studyosQuestions} Qs solved in Study-OS</span>`
      : '';

    let actionBlock = '';
    if (logged) {
      const gLower = loggedGrade.toLowerCase();
      const gLabel = formatGradeShort(loggedGrade);
      const standingParts = [];
      if (perc?.shortLabel) standingParts.push(perc.shortLabel);
      else if (logged.scorePct != null) standingParts.push(`${logged.scorePct}%`);
      if (logged.term) standingParts.push(logged.term);
      actionBlock = `
        <div class="mc-og-row-actions">
          <span class="mc-ef-grade-pill grade-${esc(gLower)}">Official ${esc(gLabel)}</span>
          <span class="muted" style="font-size:11.5px;font-variant-numeric:tabular-nums">${esc(standingParts.join(' · '))}</span>
          <button type="button" class="ghost-btn mc-og-log-btn" data-og-open-key="${esc(item.key)}" style="padding:4px 10px;font-size:12px">Edit</button>
        </div>`;
    } else {
      actionBlock = `
        <div class="mc-og-row-actions">
          <button type="button" class="ghost-btn mc-og-log-btn" data-og-open-key="${esc(item.key)}" style="padding:6px 10px;font-size:12.5px">Log grade →</button>
        </div>`;
    }

    return `<div class="mc-og-row">
      <div class="mc-og-row-main">
        <div class="mc-og-row-head">
          <span class="mc-ef-code">${esc(item.code)}</span>
          <span class="mc-og-school">${esc(item.school)}</span>
          <strong class="mc-og-row-title">${esc(item.name)}</strong>
        </div>
        <div class="mc-og-row-meta">
          <span>${esc(dbhLine)}</span>
          ${liveChip}
          ${studyosChip}
        </div>
      </div>
      <div data-og-open-key="${esc(item.key)}" style="cursor:pointer" title="View HK-dir DBH trends &amp; log official grade">
        ${buildHistogramHtml(dbh, loggedGrade)}
      </div>
      ${actionBlock}
    </div>`;
  }

  function renderSearchResults(resultsEl, rawQuery) {
    if (!resultsEl) return;
    const q = String(rawQuery || '').trim();
    if (!q) {
      if (!dbhPayload && !dbhLoadFailed) {
        resultsEl.innerHTML = '<div class="muted" style="padding:6px 10px;font-size:12px">Loading 1,600 Norwegian university courses…</div>';
        return;
      }
      if (!dbhPayload && dbhLoadFailed) {
        resultsEl.innerHTML = '<div class="muted" style="padding:6px 10px;font-size:12px">HK-dir DBH catalog offline — type any course code (e.g. EXC3430, TDT4110) to log directly.</div>';
        return;
      }
      resultsEl.innerHTML = '';
      return;
    }
    if (!dbhPayload && !dbhLoadFailed) {
      resultsEl.innerHTML = '<div class="muted" style="padding:6px 10px;font-size:12px">Loading 1,600 Norwegian university courses…</div>';
      return;
    }

    const qLow = q.toLowerCase();
    const qNorm = normCode(q);
    const scored = [];
    for (const c of (dbhPayload?.courses || [])) {
      const codeNorm = normCode(c.code);
      const codeLow = String(c.code || '').toLowerCase();
      const nameLow = String(c.name || '').toLowerCase();
      const schoolLow = String(c.school || '').toLowerCase();
      const deptLow = String(c.dept || '').toLowerCase();

      let score = 0;
      if (qNorm && codeNorm === qNorm) score = 1000;
      else if (qNorm && codeNorm.startsWith(qNorm)) score = 700;
      else if (codeLow.includes(qLow) || (qNorm && codeNorm.includes(qNorm))) score = 450;
      else if (nameLow.startsWith(qLow)) score = 350;
      else if (nameLow.includes(qLow)) score = 200;
      else if (`${codeLow} ${nameLow} ${schoolLow} ${deptLow}`.includes(qLow)) score = 100;
      if (score > 0) {
        scored.push({ c, score });
      }
    }

    scored.sort((a, b) => (b.score - a.score) || ((Number(b.c.total) || 0) - (Number(a.c.total) || 0)));
    const top = scored.slice(0, 8).map((x) => x.c);

    if (!top.length) {
      const customCode = cleanDisplayCode(q, '');
      const fallbackInst = getDefaultUserInst(lastCtx) || '8241';
      const fallbackSchool = INST_SHORT_NAMES[fallbackInst] || 'BI Oslo';
      resultsEl.innerHTML = customCode
        ? `<button type="button" class="mc-og-search-item" data-og-custom-code="${esc(customCode)}" data-og-custom-inst="${esc(fallbackInst)}">
             <span><span class="mc-ef-code">${esc(customCode)}</span> <span class="mc-og-school">${esc(fallbackSchool)}</span> Not in DBH top 1,600 — log custom course</span>
             <span style="color:var(--accent);font-weight:700;white-space:nowrap">Log grade →</span>
           </button>`
        : '<div class="muted" style="padding:6px 10px;font-size:12px">No matching courses found. Try a course code like TDT4110, BBAN4001, BE-111, or EXC3430.</div>';
    } else {
      resultsEl.innerHTML = top.map((c) => {
        const ds = c.scale === 'A-F' ? computeDbhDistSummary(c) : null;
        const meta = c.scale === 'A-F' && c.avg != null
          ? `${ds?.medianLetter ? `Median ${ds.medianLetter} · ` : ''}Avg ${c.grade} (${Number(c.avg).toFixed(2)}) · Fail ${Number(c.failPct || 0).toFixed(1)}%`
          : `Pass/Fail · Fail ${Number(c.failPct || 0).toFixed(1)}%`;
        return `<button type="button" class="mc-og-search-item" data-og-pick-id="${esc(c.id)}">
          <span style="display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap">
            <span class="mc-ef-code">${esc(c.code)}</span>
            <span class="mc-og-school">${esc(c.school)}</span>
            <strong style="overflow-wrap:anywhere">${esc(c.name)}</strong>
            <span class="muted" style="font-size:11px">${esc(meta)}</span>
          </span>
          <span style="color:var(--accent);font-weight:700;white-space:nowrap">Log grade</span>
        </button>`;
      }).join('');
    }

    resultsEl.querySelectorAll('[data-og-pick-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = byId.get(btn.dataset.ogPickId || '');
        if (!c) return;
        openModalForCourse({
          courseId: c.practice?.courseId || '',
          code: c.code,
          inst: c.inst,
          name: c.name,
          school: c.school,
        });
      });
    });

    resultsEl.querySelectorAll('[data-og-custom-code]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openModalForCourse({
          code: btn.dataset.ogCustomCode || '',
          inst: btn.dataset.ogCustomInst || '8241',
          name: btn.dataset.ogCustomCode || '',
        });
      });
    });
  }

  function refreshMountedContent() {
    if (!mountedSlot || !mountedSlot.isConnected) return;
    const kpiSlot = mountedSlot.querySelector('#mc-og-kpi-slot');
    const listSlot = mountedSlot.querySelector('#mc-og-list-slot');
    if (!kpiSlot || !listSlot) return;

    const loggedMap = getAllLoggedGrades();
    kpiSlot.innerHTML = renderKpiStripHtml(loggedMap);

    const courses = buildUnifiedCourses(lastCtx || {});
    renderedCourseMap = new Map(courses.map((c) => [c.key, c]));

    if (!courses.length) {
      listSlot.innerHTML = `<p class="muted" style="margin:8px 0 0;font-size:12.5px">No courses detected yet. Click <strong>+ Log any course</strong> above to search all 1,600 Norwegian university courses and log an official exam grade.</p>`;
      return;
    }

    const visible = showAllRows ? courses : courses.slice(0, INITIAL_VISIBLE_ROWS);
    const toggleBtn = courses.length > INITIAL_VISIBLE_ROWS
      ? `<div style="display:flex;justify-content:center;margin-top:8px">
           <button type="button" class="ghost-btn" id="mc-og-toggle-all" style="font-size:12px;padding:5px 12px">
             ${showAllRows ? 'Show fewer' : `Show all (${courses.length})`}
           </button>
         </div>`
      : '';

    listSlot.innerHTML = `<div class="mc-og-list">${visible.map(renderCourseRowHtml).join('')}</div>${toggleBtn}`;

    listSlot.querySelectorAll('[data-og-open-key]').forEach((el) => {
      el.addEventListener('click', () => {
        const item = renderedCourseMap.get(el.dataset.ogOpenKey || '');
        if (!item) return;
        openModalForCourse({
          courseId: item.studyosCourseId,
          code: item.code,
          inst: item.inst,
          name: item.name,
          school: item.school,
        });
      });
    });

    listSlot.querySelector('#mc-og-toggle-all')?.addEventListener('click', () => {
      showAllRows = !showAllRows;
      refreshMountedContent();
    });

    // If search picker is open with an active query and DBH just finished loading, update results
    if (pickerOpen && pickerQuery) {
      renderSearchResults(mountedSlot.querySelector('#mc-og-search-results'), pickerQuery);
    }
  }

  function renderCardShell(slotEl) {
    slotEl.hidden = false;
    slotEl.innerHTML = `
      <div class="mc-card-head">
        <div>
          <div class="mc-ef-title-line">
            <h3 class="mc-card-title">Official Exam Grades &amp; Cohort Standing</h3>
            <span class="badge">HK-dir DBH · k≥5 Anonymous</span>
          </div>
          <p class="mc-card-sub">Log official exam grades anonymously to see your ECTS GPA, exact national percentile, and live cohort distribution before DBH publishes.</p>
        </div>
        <div class="mc-controls">
          <button type="button" class="ghost-btn" id="mc-og-add-btn">+ Log any course</button>
          <a class="ghost-btn" href="${esc(resolveEmnebaseHref(''))}"${isLocalDesktopMode() ? ' target="_blank"' : ''} rel="noopener">All 1,600 courses ↗</a>
        </div>
      </div>
      <div id="mc-og-kpi-slot"></div>
      <div class="mc-og-picker" id="mc-og-picker" ${pickerOpen ? '' : 'hidden'}>
        <input type="search" id="mc-og-search" class="mc-og-search-input" value="${esc(pickerQuery)}" placeholder="Search any Norwegian course (e.g. TDT4110, BBAN4001, BE-111, EXC3430)…" aria-label="Search Norwegian courses">
        <div class="mc-og-search-results" id="mc-og-search-results"></div>
      </div>
      <div id="mc-og-list-slot"></div>
    `;

    const addBtn = slotEl.querySelector('#mc-og-add-btn');
    const pickerEl = slotEl.querySelector('#mc-og-picker');
    const searchEl = slotEl.querySelector('#mc-og-search');
    const resultsEl = slotEl.querySelector('#mc-og-search-results');

    addBtn?.addEventListener('click', () => {
      pickerOpen = !pickerOpen;
      if (pickerEl) pickerEl.hidden = !pickerOpen;
      if (pickerOpen) {
        ensureDbhLoaded().then(() => {
          if (pickerOpen && pickerQuery) renderSearchResults(resultsEl, pickerQuery);
        }).catch(() => {});
        searchEl?.focus();
        if (pickerQuery) renderSearchResults(resultsEl, pickerQuery);
      }
    });

    let searchTimer = null;
    searchEl?.addEventListener('input', () => {
      pickerQuery = searchEl.value || '';
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        renderSearchResults(resultsEl, pickerQuery);
      }, 75);
    });

    if (pickerOpen && pickerQuery) {
      renderSearchResults(resultsEl, pickerQuery);
    }
  }

  function mount(slotEl, ctx) {
    if (!slotEl) return;
    mountedSlot = slotEl;
    lastCtx = ctx || {};
    const seq = ++mountSeq;
    const hadDbhBefore = Boolean(dbhPayload);

    renderCardShell(slotEl);
    refreshMountedContent();

    ensureDbhLoaded()
      .then(() => {
        if (seq !== mountSeq || !mountedSlot || !mountedSlot.isConnected) return;
        refreshMountedContent();
        if (!hadDbhBefore && Object.keys(getAllLoggedGrades()).length > 0) {
          lastCtx?.onForecastRefresh?.();
        }
      })
      .catch(() => {
        if (seq !== mountSeq || !mountedSlot || !mountedSlot.isConnected) return;
        refreshMountedContent();
      });

    ensureLiveSummaryLoaded()
      .then(() => {
        if (seq !== mountSeq || !mountedSlot || !mountedSlot.isConnected) return;
        refreshMountedContent();
      })
      .catch(() => {});
  }

  function renderLiveCohortBlock(courseObj, stats, mySaved) {
    if (!stats) {
      return '<p class="muted" style="margin:0;font-size:12px">Loading anonymous cohort stats…</p>';
    }
    const terms = Array.isArray(stats.terms) ? stats.terms : [];
    const kMin = Number(stats.kThreshold || 5);
    const ratings = stats.ratings || {};

    const ratingHtml = ratings.unlocked
      ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
           ${ratings.difficulty != null ? `<span class="mc-og-school">Difficulty <strong>${Number(ratings.difficulty).toFixed(1)}/5</strong></span>` : ''}
           ${ratings.workload != null ? `<span class="mc-og-school">Workload <strong>${Number(ratings.workload).toFixed(1)}/5</strong></span>` : ''}
           ${ratings.relevance != null ? `<span class="mc-og-school">Relevance <strong>${Number(ratings.relevance).toFixed(1)}/5</strong></span>` : ''}
           <span class="mc-og-school">${Number(ratings.count || 0)} rating${Number(ratings.count || 0) === 1 ? '' : 's'}</span>
         </div>`
      : '';

    if (!terms.length) {
      return `<p class="muted" style="margin:0;font-size:12px">No anonymous student grades logged for ${esc(courseObj.code)} yet. Be among the first ${kMin} to unlock the live cohort distribution before HK-dir DBH publishes.</p>`;
    }

    const rowsHtml = terms.slice(0, 3).map((t) => {
      const termLbl = formatTermCohort(t.term);
      if (!t.unlocked) {
        const pct = Math.min(100, Math.round((Number(t.total || 0) / kMin) * 100));
        return `<div style="display:flex;flex-direction:column;gap:4px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px">
            <strong>${esc(termLbl)}</strong>
            <span class="muted">${Number(t.total || 0)} / ${kMin} anonymous reports (unlocks at k ≥ ${kMin})</span>
          </div>
          <div class="mc-og-k-track"><div class="mc-og-k-fill" style="width:${pct}%"></div></div>
        </div>`;
      }
      const myTermGrade = mySaved?.term === t.term ? (mySaved.grade || '') : '';
      return `<div style="display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <div>
            <strong style="font-size:12.5px">${esc(termLbl)} · Live from ${Number(t.total || 0)} students</strong>
            <div class="muted" style="font-size:11.5px">
              Avg <strong>${esc(t.grade)}</strong>${t.avg != null ? ` (${Number(t.avg).toFixed(2)})` : ''} · Fail <strong>${Number(t.failPct || 0).toFixed(1)}%</strong>${t.avgScorePct != null ? ` · Avg score ${Number(t.avgScorePct)}%` : ''}
            </div>
          </div>
          <span class="mc-og-live-chip">k ≥ ${kMin} Unlocked</span>
        </div>
        ${buildHistogramHtml(courseObj.dbhCourse, myTermGrade, t.dist)}
      </div>`;
    }).join('<hr style="border:0;border-top:1px solid var(--line);margin:8px 0">');

    return `${rowsHtml}${ratingHtml}`;
  }

  async function resolveCourseForModal(opts) {
    await ensureDbhLoaded().catch(() => null);
    const o = opts || {};
    const explicitInst = resolveInstFromHint(o.inst) || resolveInstFromHint(o.school);
    const userInst = getDefaultUserInst(lastCtx);
    const instGuess = explicitInst || (o.courseId ? '8241' : userInst || '8241');

    const dbh = matchDbhForCourse({
      courseId: o.courseId || '',
      code: o.code || '',
      name: o.name || '',
      inst: instGuess,
      allowCrossInst: !explicitInst && !o.courseId,
    });

    let inst = dbh?.inst || instGuess || '8241';
    let codeNorm = dbh ? normCode(dbh.code) : (cleanDisplayCode(o.code, o.name) || normCode(o.code));
    if (!codeNorm || !COURSE_CODE_RE.test(codeNorm)) {
      const cleaned = normCode(o.code || o.courseId || '').replace(/[^A-ZÆØÅ0-9-]/g, '').slice(0, 20);
      codeNorm = COURSE_CODE_RE.test(cleaned) ? cleaned : 'COURSE';
    }

    let key = `${inst}:${codeNorm}`;
    if (!dbh && CODE_KEY_ALIASES[key]) {
      key = CODE_KEY_ALIASES[key];
      const parts = key.split(':');
      inst = parts[0];
      codeNorm = parts[1];
    }

    const studyosCourseId = o.courseId || dbh?.practice?.courseId || '';
    return {
      key,
      inst,
      norm: codeNorm,
      code: dbh?.code || (o.code ? String(o.code).trim() : codeNorm),
      name: dbh?.name || String(o.name || '').trim() || codeNorm,
      school: dbh?.school || String(o.school || '').trim() || INST_SHORT_NAMES[inst] || 'University',
      credits: dbh?.credits ?? 7.5,
      scale: dbh?.scale || 'A-F',
      dbhCourse: dbh || null,
      studyosCourseId,
      studyosQuestions: getStudyOsSolvedCount(studyosCourseId, lastCtx),
    };
  }

  function computeDbhDistSummary(dbh) {
    if (!dbh) return null;
    const isAf = dbh.scale === 'A-F' && Array.isArray(dbh.dist) && dbh.dist.length === 6;
    if (!isAf) {
      const pass = Math.max(0, Number(dbh.dist?.[0] || 0));
      const fail = Math.max(0, Number(dbh.dist?.[1] || 0));
      const total = pass + fail || Math.max(0, Number(dbh.total || 0));
      const failPct = Math.max(0, Math.min(100, Number(dbh.failPct ?? (total ? (fail / total) * 100 : 0))));
      return {
        isAf: false,
        total,
        failPct,
        passPct: Math.max(0, Math.min(100, 100 - failPct)),
        medianLetter: pass >= fail ? 'Pass' : 'Fail',
        medianPoints: null,
        medianBarKey: pass >= fail ? 'PASS' : 'FAIL',
        passAvg: null,
        passAvgLetter: '',
        modeLetter: pass >= fail ? 'Pass' : 'Fail',
        modePct: total > 0 ? (Math.max(pass, fail) / total) * 100 : 100 - failPct,
        aPct: 0,
        bPct: 0,
        abPct: Math.max(0, Math.min(100, 100 - failPct)),
      };
    }

    const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
    const pts = [5, 4, 3, 2, 1, 0];
    const vals = dbh.dist.map((n) => Math.max(0, Number(n || 0)));
    const total = vals.reduce((a, b) => a + b, 0);
    if (!total) return null;

    // Exact discrete median (handles both odd and even candidate counts cleanly)
    const posLow = Math.ceil(total / 2);
    const posHigh = Math.floor(total / 2) + 1;
    let cum = 0;
    let idxLow = 5;
    let idxHigh = 5;
    let foundLow = false;
    let foundHigh = false;
    for (let i = 0; i < 6; i++) {
      cum += vals[i];
      if (!foundLow && cum >= posLow) { idxLow = i; foundLow = true; }
      if (!foundHigh && cum >= posHigh) { idxHigh = i; foundHigh = true; }
    }
    const medianPoints = +((pts[idxLow] + pts[idxHigh]) / 2).toFixed(1);
    const medianLetter = idxLow === idxHigh ? labels[idxLow] : `${labels[idxLow]}/${labels[idxHigh]}`;
    const medianBarKey = labels[idxLow];

    // Passing Mean GPA (A–E only, excluding F=0 — matches Norwegian/BI diploma GPA!)
    const passTotal = vals[0] + vals[1] + vals[2] + vals[3] + vals[4];
    const passWeighted = vals[0] * 5 + vals[1] * 4 + vals[2] * 3 + vals[3] * 2 + vals[4] * 1;
    const passAvg = passTotal > 0 ? +(passWeighted / passTotal).toFixed(2) : null;
    const passAvgLetter = passAvg != null ? letterFromAvg(passAvg) : '';

    // Mode (most frequent grade)
    let modeIdx = 0;
    for (let i = 1; i < 6; i++) {
      if (vals[i] > vals[modeIdx]) modeIdx = i;
    }

    const failPct = Math.max(0, Math.min(100, Number(dbh.failPct ?? ((vals[5] / total) * 100))));
    return {
      isAf: true,
      total,
      failPct,
      passPct: Math.max(0, Math.min(100, 100 - failPct)),
      medianLetter,
      medianPoints,
      medianBarKey,
      passAvg,
      passAvgLetter,
      modeLetter: labels[modeIdx],
      modePct: (vals[modeIdx] / total) * 100,
      aPct: (vals[0] / total) * 100,
      bPct: (vals[1] / total) * 100,
      abPct: ((vals[0] + vals[1]) / total) * 100,
    };
  }

  function buildModalMetricsStripHtml(dbh) {
    if (!dbh) return '';
    const ds = computeDbhDistSummary(dbh);
    const total = Math.max(0, Number(ds?.total || dbh.total || 0));
    const failPct = Math.max(0, Math.min(100, Number(ds?.failPct ?? dbh.failPct ?? 0)));
    const passPct = Math.max(0, Math.min(100, 100 - failPct));
    const isAf = Boolean(ds?.isAf);
    const hist = Array.isArray(dbh.hist) ? dbh.hist : [];
    const sortedHist = [...hist]
      .filter((r) => Array.isArray(r) && Number.isFinite(Number(r[0])))
      .sort((a, b) => Number(a[0]) - Number(b[0]));

    const yearSpan = sortedHist.length >= 2
      ? `${sortedHist[0][0]}–${sortedHist[sortedHist.length - 1][0]} DBH`
      : sortedHist.length === 1
        ? `${sortedHist[0][0]} DBH`
        : 'HK-dir DBH';

    if (isAf && ds) {
      const medColor = GRADE_COLORS[ds.medianBarKey] || GRADE_COLORS.C;
      const passColor = GRADE_COLORS[ds.passAvgLetter] || GRADE_COLORS.C;
      const allAvgNum = dbh.avg != null ? Number(dbh.avg).toFixed(2) : '';
      const allAvgLetter = dbh.grade || (dbh.avg != null ? letterFromAvg(dbh.avg) : '');
      return `<div class="mc-og-modal-kpis" aria-label="Official HK-dir DBH course metrics">
        <div class="mc-og-modal-kpi" title="50th-percentile student grade (immune to left-skewed fail tails)">
          <small>Median Grade</small>
          <b><span style="color:${medColor}">${esc(ds.medianLetter)}</span> <small class="muted" style="font-size:13px;font-weight:700">(${ds.medianPoints.toFixed(1)})</small></b>
          <span>Mode ${esc(ds.modeLetter)} · A–B ${Math.round(ds.abPct)}%</span>
        </div>
        <div class="mc-og-modal-kpi" title="Mean GPA of passing grades A–E (Norwegian diploma GPA excludes F=0)">
          <small>Pass Avg (A–E)</small>
          <b>${ds.passAvg != null ? `<span style="color:${passColor}">${esc(ds.passAvgLetter)}</span> <small class="muted" style="font-size:13px;font-weight:700">(${ds.passAvg.toFixed(2)})</small>` : '—'}</b>
          <span>${allAvgNum ? `All avg ${esc(allAvgLetter)} (${allAvgNum})` : 'Excludes F (0)'}</span>
        </div>
        <div class="mc-og-modal-kpi${failPct >= 15 ? ' is-warn' : ''}">
          <small>Fail Rate</small>
          <b class="${failPct >= 15 ? 'is-fail-num' : ''}">${failPct.toFixed(1)}%</b>
          <span>Pass ${passPct.toFixed(1)}%</span>
        </div>
        <div class="mc-og-modal-kpi">
          <small>Candidates</small>
          <b>${total.toLocaleString('en-US')}</b>
          <span>${esc(yearSpan)}</span>
        </div>
      </div>`;
    }

    return `<div class="mc-og-modal-kpis" aria-label="Official HK-dir DBH course metrics">
      <div class="mc-og-modal-kpi">
        <small>Pass Rate</small>
        <b><span style="color:${GRADE_COLORS.PASS}">${passPct.toFixed(1)}%</span></b>
        <span>B / IB scale</span>
      </div>
      <div class="mc-og-modal-kpi${failPct >= 15 ? ' is-warn' : ''}">
        <small>Fail Rate</small>
        <b class="${failPct >= 15 ? 'is-fail-num' : ''}">${failPct.toFixed(1)}%</b>
        <span>${Math.round(total * failPct / 100).toLocaleString('en-US')} failed</span>
      </div>
      <div class="mc-og-modal-kpi">
        <small>Grading Scale</small>
        <b>Pass/Fail</b>
        <span>B / IB</span>
      </div>
      <div class="mc-og-modal-kpi">
        <small>Candidates</small>
        <b>${total.toLocaleString('en-US')}</b>
        <span>${esc(yearSpan)}</span>
      </div>
    </div>`;
  }

  function buildModalDistSvgChartHtml(dbh, myGrade = '') {
    if (!dbh || !Array.isArray(dbh.dist) || !dbh.dist.length) return '';
    const isAf = dbh.scale === 'A-F' && dbh.dist.length === 6;
    const items = isAf
      ? ['A', 'B', 'C', 'D', 'E', 'F'].map((lbl, idx) => ({
          key: lbl,
          label: lbl,
          count: Math.max(0, Number(dbh.dist[idx] || 0)),
          color: GRADE_COLORS[lbl],
        }))
      : [
          { key: 'PASS', label: 'Pass', count: Math.max(0, Number(dbh.dist[0] || 0)), color: GRADE_COLORS.PASS },
          { key: 'FAIL', label: 'Fail', count: Math.max(0, Number(dbh.dist[1] || 0)), color: GRADE_COLORS.FAIL },
        ];

    const total = items.reduce((s, it) => s + it.count, 0);
    if (!total) return '';

    let cumBetter = 0;
    const enriched = items.map((it) => {
      const pct = (it.count / total) * 100;
      const strictlyWorse = total - cumBetter - it.count;
      const topPct = Math.max(1, Math.min(100, Math.round(((cumBetter + it.count * 0.5) / total) * 100)));
      const beatPct = Math.max(0, Math.min(99, Math.round((strictlyWorse / total) * 100)));
      cumBetter += it.count;
      return { ...it, pct, topPct, beatPct };
    });

    const maxPct = Math.max(...enriched.map((x) => x.pct), 10);
    const axisMax = maxPct <= 35 ? 40 : maxPct <= 55 ? 60 : maxPct <= 75 ? 80 : 100;
    const ticks = axisMax === 40 ? [0, 20, 40] : axisMax === 60 ? [0, 30, 60] : axisMax === 80 ? [0, 40, 80] : [0, 25, 50, 75, 100];

    const W = 560;
    const H = 194;
    const padL = 40;
    const padR = 14;
    const padT = 36;
    const padB = 38;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const baseY = padT + plotH;

    const distSummary = computeDbhDistSummary(dbh);
    const medianKey = isAf ? (distSummary?.medianBarKey || '') : '';
    const myNorm = String(myGrade || '').toUpperCase();
    let defaultActive = 0;
    if (myNorm) {
      const myIdx = enriched.findIndex((it) => it.key === myNorm);
      if (myIdx >= 0) defaultActive = myIdx;
    } else if (medianKey) {
      const medIdx = enriched.findIndex((it) => it.key === medianKey);
      if (medIdx >= 0) defaultActive = medIdx;
    } else {
      for (let i = 1; i < enriched.length; i++) {
        if (enriched[i].count > enriched[defaultActive].count) defaultActive = i;
      }
    }

    const formatReadout = (it) => {
      const base = `${it.label}: ${it.count.toLocaleString('en-US')} candidates (${it.pct.toFixed(1)}%)`;
      const medTag = medianKey && medianKey === it.key ? ' · Median' : '';
      if (isAf) {
        const extra = it.key === 'F'
          ? 'Fail share in course'
          : `Top ${it.topPct}% · higher than ${it.beatPct}%`;
        return `${base} · ${extra}${medTag}${myNorm === it.key ? ' · Your grade' : ''}`;
      }
      return `${base}${myNorm === it.key ? ' · Your grade' : ''}`;
    };

    const gridSvg = ticks.map((tick) => {
      const y = +(baseY - (tick / axisMax) * plotH).toFixed(1);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="mc-og-svg-grid${tick === 0 ? ' is-base' : ''}" />`
        + `<text x="${padL - 7}" y="${y + 3.5}" text-anchor="end" class="mc-og-svg-axis">${tick}%</text>`;
    }).join('');

    const slotW = plotW / enriched.length;
    const barW = Math.min(isAf ? 52 : 104, slotW * 0.62);

    const barsSvg = enriched.map((it, idx) => {
      const cx = padL + slotW * (idx + 0.5);
      const bx = +(cx - barW / 2).toFixed(1);
      const bh = Math.max(it.count > 0 ? 4 : 2, +((it.pct / axisMax) * plotH).toFixed(1));
      const by = +(baseY - bh).toFixed(1);
      const isMine = Boolean(myNorm && myNorm === it.key);
      const isMed = Boolean(medianKey && medianKey === it.key);
      const pctText = `${it.pct < 1 && it.pct > 0 ? it.pct.toFixed(1) : Math.round(it.pct)}%`;
      const readoutStr = formatReadout(it);
      const badgePill = isMine && isMed
        ? `<rect class="mc-og-svg-mine-pill" x="${(cx - 27).toFixed(1)}" y="${Math.max(2, by - 33).toFixed(1)}" width="54" height="15" rx="7.5" /><text x="${cx.toFixed(1)}" y="${Math.max(12.5, by - 22.5).toFixed(1)}" text-anchor="middle" class="mc-og-svg-mine-txt">YOU · MED</text>`
        : isMine
          ? `<rect class="mc-og-svg-mine-pill" x="${(cx - 17).toFixed(1)}" y="${Math.max(2, by - 33).toFixed(1)}" width="34" height="15" rx="7.5" /><text x="${cx.toFixed(1)}" y="${Math.max(12.5, by - 22.5).toFixed(1)}" text-anchor="middle" class="mc-og-svg-mine-txt">YOU</text>`
          : isMed
            ? `<rect class="mc-og-svg-med-pill" x="${(cx - 19).toFixed(1)}" y="${Math.max(2, by - 33).toFixed(1)}" width="38" height="15" rx="7.5" /><text x="${cx.toFixed(1)}" y="${Math.max(12.5, by - 22.5).toFixed(1)}" text-anchor="middle" class="mc-og-svg-med-txt">MED</text>`
            : '';

      return `<g class="mc-og-svg-bar-grp${idx === defaultActive ? ' is-active' : ''}${isMine ? ' is-mine' : ''}${isMed ? ' is-median' : ''}" tabindex="0" role="button" aria-label="${esc(readoutStr)}" data-og-bar-idx="${idx}" data-og-readout="${esc(readoutStr)}">`
        + `<rect x="${(cx - slotW / 2 + 2).toFixed(1)}" y="${padT - 12}" width="${Math.max(10, slotW - 4).toFixed(1)}" height="${plotH + padB + 8}" fill="transparent" />`
        + (isMine ? `<rect x="${(bx - 3.5).toFixed(1)}" y="${(by - 3.5).toFixed(1)}" width="${(barW + 7).toFixed(1)}" height="${(bh + 5).toFixed(1)}" rx="9" fill="none" stroke="${it.color}" stroke-width="2" stroke-dasharray="4 2" />` : '')
        + `<rect class="mc-og-svg-bar" x="${bx}" y="${by}" width="${barW.toFixed(1)}" height="${bh}" rx="6.5" fill="${it.color}" />`
        + badgePill
        + `<text x="${cx.toFixed(1)}" y="${Math.max(13, by - 5).toFixed(1)}" text-anchor="middle" class="mc-og-svg-pct">${esc(pctText)}</text>`
        + `<text x="${cx.toFixed(1)}" y="${(baseY + 16).toFixed(1)}" text-anchor="middle" class="mc-og-svg-grade">${esc(it.label)}</text>`
        + `<text x="${cx.toFixed(1)}" y="${(baseY + 31).toFixed(1)}" text-anchor="middle" class="mc-og-svg-cnt">${esc(it.count.toLocaleString('en-US'))}</text>`
        + `</g>`;
    }).join('');

    return `<div class="mc-og-chart-card" data-og-dist-chart>
      <div class="mc-og-chart-head">
        <strong>Official Grade Distribution (${isAf ? 'A–F' : 'Pass/Fail'})</strong>
        <span class="muted" style="font-size:11px">Hover or click a bar</span>
      </div>
      <div class="mc-og-chart-readout" data-og-dist-readout>${esc(formatReadout(enriched[defaultActive]))}</div>
      <svg class="mc-og-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Official HK-dir DBH grade distribution for ${esc(dbh.code)}">
        ${gridSvg}
        ${barsSvg}
      </svg>
    </div>`;
  }

  function buildModalTrendSvgChartHtml(dbh) {
    const rawHist = Array.isArray(dbh?.hist) ? dbh.hist : [];
    const rows = rawHist
      .filter((r) => Array.isArray(r) && Number.isFinite(Number(r[0])))
      .map(([yr, avg, fail, tot]) => ({
        yr: Number(yr),
        avg: avg != null && Number.isFinite(Number(avg)) ? Number(avg) : null,
        fail: Math.max(0, Math.min(100, Number(fail || 0))),
        tot: Math.max(0, Number(tot || 0)),
      }))
      .sort((a, b) => a.yr - b.yr);

    if (!rows.length) return '';

    const isAfMode = dbh.scale === 'A-F' && rows.some((r) => r.avg !== null);
    const defaultIdx = rows.length - 1;
    const readoutForRow = (r) => {
      if (r.avg !== null) {
        const passFrac = 1 - (r.fail / 100);
        const passAvg = r.avg > 0 && passFrac > 0.01 ? Math.min(5, Math.max(1, r.avg / passFrac)) : null;
        const passPart = passAvg != null ? ` · Pass avg ${letterFromAvg(passAvg)} (${passAvg.toFixed(2)})` : '';
        return `${r.yr}: All avg ${letterFromAvg(r.avg)} (${r.avg.toFixed(2)})${passPart} · Fail ${r.fail.toFixed(1)}% · ${r.tot.toLocaleString('en-US')} candidates`;
      }
      return `${r.yr}: Pass ${Math.max(0, 100 - r.fail).toFixed(1)}% · Fail ${r.fail.toFixed(1)}% · ${r.tot.toLocaleString('en-US')} candidates`;
    };

    let svgHtml = '';
    if (rows.length >= 2) {
      const W = 560;
      const H = 178;
      const padL = 40;
      const padR = 44;
      const padT = 18;
      const padB = 30;
      const plotW = W - padL - padR;
      const plotH = H - padT - padB;
      const baseY = padT + plotH;

      const maxFail = Math.max(...rows.map((r) => r.fail), 0);
      const failAxisMax = isAfMode
        ? Math.max(20, Math.min(100, Math.ceil((maxFail + 4) / 10) * 10))
        : 100;

      const barW = Math.min(34, (plotW / rows.length) * 0.38);
      const xPad = Math.min(plotW * 0.24, Math.max(18, barW / 2 + 6));
      const innerW = Math.max(1, plotW - xPad * 2);
      const xForIdx = (i) => +(padL + xPad + (i / (rows.length - 1)) * innerW).toFixed(1);
      const yForAf = (val) => +(baseY - (Math.max(0, Math.min(5, val)) / 5) * plotH).toFixed(1);
      const yForPct = (val, maxScale) => +(baseY - (Math.max(0, Math.min(maxScale, val)) / maxScale) * plotH).toFixed(1);

      let gridSvg = '';
      if (isAfMode) {
        [[0, 'F'], [1, 'E'], [2, 'D'], [3, 'C'], [4, 'B'], [5, 'A']].forEach(([val, lbl]) => {
          const y = yForAf(val);
          gridSvg += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="mc-og-svg-grid${val === 0 ? ' is-base' : ''}" />`
            + `<text x="${padL - 8}" y="${y + 3.5}" text-anchor="end" class="mc-og-svg-axis is-strong">${lbl}</text>`;
        });
        [0, Math.round(failAxisMax / 2), failAxisMax].forEach((tick) => {
          const y = yForPct(tick, failAxisMax);
          gridSvg += `<text x="${W - padR + 7}" y="${y + 3.5}" text-anchor="start" class="mc-og-svg-axis is-fail">${tick}%</text>`;
        });
      } else {
        [0, 25, 50, 75, 100].forEach((tick) => {
          const y = yForPct(tick, 100);
          gridSvg += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="mc-og-svg-grid${tick === 0 ? ' is-base' : ''}" />`
            + `<text x="${padL - 7}" y="${y + 3.5}" text-anchor="end" class="mc-og-svg-axis">${tick}%</text>`;
        });
      }

      const xs = rows.map((_, i) => xForIdx(i));
      const failBarsSvg = rows.map((r, i) => {
        const bh = Math.max(r.fail > 0 ? 3 : 0, +((r.fail / failAxisMax) * plotH).toFixed(1));
        if (bh <= 0) return '';
        const by = +(baseY - bh).toFixed(1);
        return `<rect x="${(xs[i] - barW / 2).toFixed(1)}" y="${by}" width="${barW.toFixed(1)}" height="${bh}" rx="5" class="mc-og-svg-fail-bar" />`;
      }).join('');

      const linePts = [];
      rows.forEach((r, i) => {
        if (isAfMode) {
          if (r.avg !== null) linePts.push({ x: xs[i], y: yForAf(r.avg) });
        } else {
          linePts.push({ x: xs[i], y: yForPct(Math.max(0, 100 - r.fail), 100) });
        }
      });
      const strokePath = linePts.length >= 2
        ? linePts.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ')
        : '';
      const areaPath = strokePath
        ? `${strokePath} L ${linePts[linePts.length - 1].x} ${baseY} L ${linePts[0].x} ${baseY} Z`
        : '';

      const dotsSvg = rows.map((r, i) => {
        const cx = xs[i];
        const rawLeft = i === 0 ? padL : (xs[i - 1] + xs[i]) / 2;
        const rawRight = i === rows.length - 1 ? (W - padR) : (xs[i] + xs[i + 1]) / 2;
        const hitX = Math.max(padL, Math.min(W - padR, rawLeft));
        const hitW = Math.max(1, Math.max(hitX, Math.min(W - padR, rawRight)) - hitX);
        const cy = isAfMode
          ? (r.avg !== null ? yForAf(r.avg) : yForPct(r.fail, failAxisMax))
          : yForPct(Math.max(0, 100 - r.fail), 100);
        const tip = readoutForRow(r);
        return `<g class="mc-og-svg-yr-pt${i === defaultIdx ? ' is-active' : ''}" tabindex="0" role="button" aria-label="${esc(tip)}" data-og-yr-idx="${i}" data-og-readout="${esc(tip)}">`
          + `<rect x="${hitX.toFixed(1)}" y="${padT - 8}" width="${hitW.toFixed(1)}" height="${plotH + padB + 4}" fill="transparent" />`
          + `<line x1="${cx}" y1="${padT}" x2="${cx}" y2="${baseY}" class="mc-og-svg-guide" />`
          + `<circle cx="${cx}" cy="${cy}" r="5.5" class="mc-og-svg-dot" />`
          + `<text x="${cx}" y="${(baseY + 19).toFixed(1)}" text-anchor="middle" class="mc-og-svg-yr-lbl">${r.yr}</text>`
          + `</g>`;
      }).join('');

      svgHtml = `<svg class="mc-og-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="5-year official HK-dir DBH trend for ${esc(dbh.code)}">
        <defs>
          <linearGradient id="mc-og-trend-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10b981" stop-opacity="0.28" />
            <stop offset="100%" stop-color="#10b981" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridSvg}
        ${failBarsSvg}
        ${areaPath ? `<path d="${areaPath}" fill="url(#mc-og-trend-grad)" />` : ''}
        ${strokePath ? `<path d="${strokePath}" fill="none" stroke="#10b981" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />` : ''}
        ${dotsSvg}
      </svg>`;
    }

    const cardsHtml = rows.map((r, i) => {
      const prev = i > 0 ? rows[i - 1] : null;
      let deltaHtml = '';
      if (isAfMode && r.avg !== null && prev && prev.avg !== null) {
        const d = r.avg - prev.avg;
        const cls = d >= 0.05 ? 'is-up' : d <= -0.05 ? 'is-down' : 'is-flat';
        deltaHtml = `<span class="mc-og-delta ${cls}">${d >= 0 ? '+' : ''}${d.toFixed(2)}</span>`;
      } else if (!isAfMode && prev) {
        const d = (100 - r.fail) - (100 - prev.fail);
        const cls = d >= 0.5 ? 'is-up' : d <= -0.5 ? 'is-down' : 'is-flat';
        deltaHtml = `<span class="mc-og-delta ${cls}">${d >= 0 ? '+' : ''}${d.toFixed(1)}%</span>`;
      }
      const letter = r.avg != null ? letterFromAvg(r.avg) : 'B/IB';
      const col = GRADE_COLORS[letter] || GRADE_COLORS.PASS;
      return `<div class="mc-og-trend-card${i === defaultIdx ? ' is-active' : ''}" data-og-yr-card="${i}" tabindex="0">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:4px">
          <small class="muted" style="font-size:11px;font-weight:700">${r.yr}</small>
          ${deltaHtml}
        </div>
        <strong style="font-size:16px;line-height:1.15;color:${col}">${esc(letter)}</strong>
        <span class="muted" style="font-size:10.5px;line-height:1.3">${r.avg != null ? `Avg ${r.avg.toFixed(2)}` : `Pass ${Math.max(0, 100 - r.fail).toFixed(1)}%`}<br>Fail ${r.fail.toFixed(1)}% · ${r.tot.toLocaleString('en-US')}</span>
      </div>`;
    }).join('');

    return `<div class="mc-og-chart-card" data-og-trend-chart>
      <div class="mc-og-chart-head">
        <strong>5-Year Official HK-dir DBH Trend</strong>
        <div class="mc-og-chart-legend" aria-hidden="true">
          <span><i class="mc-og-leg-dot is-avg"></i>${isAfMode ? 'Avg Grade' : 'Pass %'}</span>
          <span><i class="mc-og-leg-dot is-fail"></i>Fail %</span>
        </div>
      </div>
      <div class="mc-og-chart-readout" data-og-trend-readout>${esc(readoutForRow(rows[defaultIdx]))}</div>
      ${svgHtml}
      <div class="mc-og-trend-grid">${cardsHtml}</div>
    </div>`;
  }

  function wireModalCharts(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('[data-og-dist-chart]').forEach((wrap) => {
      const readout = wrap.querySelector('[data-og-dist-readout]');
      const groups = [...wrap.querySelectorAll('.mc-og-svg-bar-grp')];
      const activate = (g) => {
        groups.forEach((x) => x.classList.toggle('is-active', x === g));
        if (readout && g.dataset.ogReadout) readout.textContent = g.dataset.ogReadout;
      };
      groups.forEach((g) => {
        g.addEventListener('mouseenter', () => activate(g));
        g.addEventListener('focus', () => activate(g));
        g.addEventListener('click', () => activate(g));
      });
    });
    rootEl.querySelectorAll('[data-og-trend-chart]').forEach((wrap) => {
      const readout = wrap.querySelector('[data-og-trend-readout]');
      const pts = [...wrap.querySelectorAll('.mc-og-svg-yr-pt')];
      const cards = [...wrap.querySelectorAll('[data-og-yr-card]')];
      const activateIdx = (idx) => {
        pts.forEach((p) => {
          const on = Number(p.dataset.ogYrIdx) === idx;
          p.classList.toggle('is-active', on);
          if (on && readout && p.dataset.ogReadout) readout.textContent = p.dataset.ogReadout;
        });
        cards.forEach((c) => c.classList.toggle('is-active', Number(c.dataset.ogYrCard) === idx));
      };
      pts.forEach((p) => {
        const idx = Number(p.dataset.ogYrIdx);
        p.addEventListener('mouseenter', () => activateIdx(idx));
        p.addEventListener('focus', () => activateIdx(idx));
        p.addEventListener('click', () => activateIdx(idx));
      });
      cards.forEach((c) => {
        const idx = Number(c.dataset.ogYrCard);
        c.addEventListener('mouseenter', () => activateIdx(idx));
        c.addEventListener('focus', () => activateIdx(idx));
        c.addEventListener('click', () => activateIdx(idx));
      });
    });
  }

  async function openModalForCourse(opts) {
    const reqId = ++modalFetchSeq;
    const courseObj = await resolveCourseForModal(opts);
    if (reqId !== modalFetchSeq) return;
    const dbh = courseObj.dbhCourse;

    let dlg = document.getElementById('mc-og-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'mc-og-dialog';
      dlg.className = 'member-dialog mc-og-dialog';
      dlg.addEventListener('click', (ev) => {
        if (ev.target === dlg) dlg.close();
      });
      document.body.appendChild(dlg);
    }

    const allSaved = getAllLoggedGrades();
    let saved = allSaved[courseObj.key] || null;
    let chosenGrade = saved?.grade || '';
    let activeScale = dbh ? dbh.scale : (chosenGrade === 'PASS' || chosenGrade === 'FAIL' ? 'B/IB' : 'A-F');

    const defaultTerm = saved?.term || defaultTermForDate(lastCtx?.todayIso);
    const termOptions = ['2026-H', '2026-V', '2025-H', '2025-V', '2024-H'];
    if (TERM_RE.test(defaultTerm) && !termOptions.includes(defaultTerm)) {
      termOptions.unshift(defaultTerm);
      termOptions.sort((a, b) => b.localeCompare(a));
    }

    const emnebaseHref = buildEmnebaseCourseHref(dbh, courseObj);
    const emnebaseTargetAttr = isLocalDesktopMode() ? ' target="_blank" rel="noopener"' : ' rel="noopener"';
    const metaSubParts = [dbh?.dept, dbh?.sem].filter(Boolean);
    const examFormatChip = dbh?.examFormat?.shortLabel
      ? `<span class="mc-og-school">${esc(dbh.examFormat.shortLabel)}</span>`
      : '';
    const metricsStripHtml = buildModalMetricsStripHtml(dbh);
    const distChartHtml = buildModalDistSvgChartHtml(dbh, chosenGrade);
    const trendSectionHtml = buildModalTrendSvgChartHtml(dbh);

    const renderGradePillsHtml = (scale, selected) => {
      const optsList = scale === 'A-F'
        ? ['A', 'B', 'C', 'D', 'E', 'F'].map((g) => ({ value: g, label: g, fail: g === 'F' }))
        : [{ value: 'PASS', label: 'Pass', fail: false }, { value: 'FAIL', label: 'Fail', fail: true }];
      return optsList.map((o) =>
        `<button type="button" class="mc-og-grade-choice${o.fail ? ' is-fail' : ''}${selected === o.value ? ' active' : ''}" data-og-grade="${esc(o.value)}" aria-pressed="${selected === o.value ? 'true' : 'false'}">${esc(o.label)}</button>`
      ).join('');
    };

    dlg.innerHTML = `
      <div class="mc-og-dialog-head">
        <div style="min-width:0">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px">
            <span class="mc-og-school">${esc(courseObj.school)}</span>
            <span class="mc-ef-code">${esc(courseObj.code)}</span>
            ${courseObj.credits ? `<span class="mc-og-school">${esc(String(courseObj.credits))} ECTS</span>` : ''}
            ${examFormatChip}
            ${courseObj.studyosQuestions > 0 ? `<span class="mc-og-live-chip">${courseObj.studyosQuestions} Qs solved in Study-OS</span>` : ''}
          </div>
          <h2 style="margin:0;font-size:16.5px;line-height:1.3">${esc(courseObj.name)}</h2>
          ${metaSubParts.length ? `<div class="muted" style="font-size:11.5px;margin-top:2px">${esc(metaSubParts.join(' · '))}</div>` : ''}
        </div>
        <div class="mc-og-head-actions">
          <a class="ghost-btn mc-og-emnebase-btn" id="mc-og-emnebase-link" href="${esc(emnebaseHref)}"${emnebaseTargetAttr} title="Open full course analytics, pensum & comparisons in Emnebase">Emnebase ↗</a>
          <button type="button" class="ghost-btn" id="mc-og-close" aria-label="Close">Close</button>
        </div>
      </div>

      <div class="mc-og-dialog-body">
        ${metricsStripHtml}
        <div id="mc-og-dist-slot">${distChartHtml}</div>
        ${trendSectionHtml}

        <section style="display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:12px;border:1px solid var(--border,var(--line));background:var(--panel-alt,#f4f7f8)">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <strong style="font-size:13px">Live Anonymous Cohort</strong>
            <span class="badge">k ≥ 5 Anonymity</span>
          </div>
          <div id="mc-og-live-slot"><p class="muted" style="margin:0;font-size:12px">Loading anonymous cohort stats…</p></div>
        </section>

        <form id="mc-og-grade-form" style="display:flex;flex-direction:column;gap:12px">
          <div class="mc-og-field-row">
            <label class="mc-og-field">
              <span>Exam Term</span>
              <select id="mc-og-term">
                ${termOptions.map((t) => `<option value="${esc(t)}"${defaultTerm === t ? ' selected' : ''}>${esc(formatTermLong(t))}</option>`).join('')}
              </select>
            </label>
            <label class="mc-og-field">
              <span>Score % (optional)</span>
              <input type="number" id="mc-og-score" min="0" max="100" step="0.5" placeholder="0–100" value="${saved?.scorePct != null ? esc(saved.scorePct) : ''}">
            </label>
          </div>

          <div style="display:flex;flex-direction:column;gap:6px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
              <span style="font-size:12px;font-weight:600;color:var(--muted)">Official Exam Grade</span>
              ${!dbh ? `<div class="mc-seg" role="group" aria-label="Grading scale">
                <button type="button" class="mc-seg-btn${activeScale === 'A-F' ? ' active' : ''}" data-og-scale="A-F">A–F</button>
                <button type="button" class="mc-seg-btn${activeScale === 'B/IB' ? ' active' : ''}" data-og-scale="B/IB">Pass/Fail</button>
              </div>` : ''}
            </div>
            <div class="mc-og-grade-pills" id="mc-og-grade-pills" role="group" aria-label="Choose your official exam grade">
              ${renderGradePillsHtml(activeScale, chosenGrade)}
            </div>
          </div>

          <div id="mc-og-percentile-slot"></div>

          <div class="mc-og-rate-grid">
            <label class="mc-og-field">
              <span>Difficulty (optional)</span>
              <select id="mc-og-diff">
                <option value="">Skip</option>
                <option value="1">1 · Very easy</option>
                <option value="2">2 · Easy</option>
                <option value="3">3 · Balanced</option>
                <option value="4">4 · Challenging</option>
                <option value="5">5 · Very hard</option>
              </select>
            </label>
            <label class="mc-og-field">
              <span>Workload (optional)</span>
              <select id="mc-og-work">
                <option value="">Skip</option>
                <option value="1">1 · Light</option>
                <option value="2">2 · Moderate-light</option>
                <option value="3">3 · Balanced</option>
                <option value="4">4 · Heavy</option>
                <option value="5">5 · Very heavy</option>
              </select>
            </label>
            <label class="mc-og-field">
              <span>Relevance (optional)</span>
              <select id="mc-og-rel">
                <option value="">Skip</option>
                <option value="1">1 · Low</option>
                <option value="2">2 · Fair</option>
                <option value="3">3 · Moderate</option>
                <option value="4">4 · Strong</option>
                <option value="5">5 · Essential</option>
              </select>
            </label>
          </div>

          <p class="mc-og-privacy-note" style="margin:0">
            Stored anonymously with a one-way HMAC-SHA-256 hash — zero profile ID, name, email, or IP in the grade table. Cohort distributions unlock at k ≥ 5 reports.
          </p>
        </form>
      </div>

      <div class="mc-og-dialog-foot" style="justify-content:space-between">
        <span id="mc-og-status" class="muted" style="font-size:12px"></span>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <button type="button" class="ghost-btn" id="mc-og-remove" ${saved?.grade ? '' : 'hidden'} style="font-size:12px">Remove local record</button>
          <button type="submit" form="mc-og-grade-form" class="primary-btn" id="mc-og-submit">${saved?.grade ? 'Update anonymous grade' : 'Save anonymous grade'}</button>
        </div>
      </div>
    `;

    const pillsSlot = dlg.querySelector('#mc-og-grade-pills');
    const distSlot = dlg.querySelector('#mc-og-dist-slot');
    const percSlot = dlg.querySelector('#mc-og-percentile-slot');
    const liveSlot = dlg.querySelector('#mc-og-live-slot');
    const statusEl = dlg.querySelector('#mc-og-status');
    const submitBtn = dlg.querySelector('#mc-og-submit');
    const removeBtn = dlg.querySelector('#mc-og-remove');

    wireModalCharts(dlg);

    const updatePercentilePreview = (g) => {
      if (distSlot && dbh) {
        distSlot.innerHTML = buildModalDistSvgChartHtml(dbh, g);
        wireModalCharts(distSlot);
      }
      if (!percSlot) return;
      if (!g) {
        percSlot.innerHTML = '';
        return;
      }
      const res = dbh ? computeOfficialPercentile(dbh, g) : null;
      if (res) {
        percSlot.innerHTML = `<div class="mc-og-percentile">
          <strong>${esc(res.headline)}</strong>
          <span class="muted">${esc(res.detail)}</span>
        </div>`;
      } else {
        percSlot.innerHTML = `<div class="mc-og-percentile">
          <strong>Selected: ${esc(formatGradeShort(g))}</strong>
          <span class="muted">No HK-dir DBH historical stats for ${esc(courseObj.code)} yet — your anonymous report helps build the live cohort distribution (unlocks at k ≥ 5).</span>
        </div>`;
      }
    };

    const bindGradePills = () => {
      pillsSlot?.querySelectorAll('[data-og-grade]').forEach((btn) => {
        btn.addEventListener('click', () => {
          chosenGrade = btn.dataset.ogGrade || '';
          pillsSlot.querySelectorAll('[data-og-grade]').forEach((b) => {
            const active = b === btn;
            b.classList.toggle('active', active);
            b.setAttribute('aria-pressed', active ? 'true' : 'false');
          });
          updatePercentilePreview(chosenGrade);
          if (statusEl && statusEl.textContent === 'Select a grade first.') {
            statusEl.textContent = '';
          }
        });
      });
    };

    bindGradePills();
    if (chosenGrade) updatePercentilePreview(chosenGrade);

    dlg.querySelector('#mc-og-close')?.addEventListener('click', () => dlg.close());

    dlg.querySelectorAll('[data-og-scale]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextScale = btn.dataset.ogScale === 'B/IB' ? 'B/IB' : 'A-F';
        if (nextScale === activeScale) return;
        activeScale = nextScale;
        chosenGrade = '';
        dlg.querySelectorAll('[data-og-scale]').forEach((b) => b.classList.toggle('active', b === btn));
        if (pillsSlot) {
          pillsSlot.innerHTML = renderGradePillsHtml(activeScale, chosenGrade);
          bindGradePills();
        }
        updatePercentilePreview('');
      });
    });

    removeBtn?.addEventListener('click', () => {
      if (isDevSandbox()) {
        showToast('Dev Mode ON — grade reporting is paused.');
        if (statusEl) statusEl.textContent = 'Dev Mode ON — grade reporting is paused.';
        return;
      }
      if (!removeLocalGradeRecord(courseObj.key)) return;
      saved = null;
      chosenGrade = '';
      pillsSlot?.querySelectorAll('[data-og-grade]').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      updatePercentilePreview('');
      if (removeBtn) removeBtn.hidden = true;
      if (submitBtn) submitBtn.textContent = 'Save anonymous grade';
      if (statusEl) statusEl.textContent = 'Removed locally (anonymous aggregate stays private).';
      showToast('Removed local grade record.');
      lastCtx?.onOfficialGradesChanged?.();
      refreshMountedContent();
      lastCtx?.onForecastRefresh?.();
    });

    dlg.querySelector('#mc-og-grade-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (isDevSandbox()) {
        showToast('Dev Mode ON — grade reporting is paused.');
        if (statusEl) statusEl.textContent = 'Dev Mode ON — grade reporting is paused.';
        return;
      }
      if (!chosenGrade || !VALID_GRADES.has(chosenGrade)) {
        if (statusEl) statusEl.textContent = 'Select a grade first.';
        return;
      }
      const term = String(dlg.querySelector('#mc-og-term')?.value || defaultTerm).trim().toUpperCase();
      if (!TERM_RE.test(term)) {
        if (statusEl) statusEl.textContent = 'Select a valid exam term.';
        return;
      }
      const rawScore = String(dlg.querySelector('#mc-og-score')?.value || '').trim();
      let scorePct = null;
      if (rawScore !== '') {
        const parsed = Number(rawScore);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
          if (statusEl) statusEl.textContent = 'Score must be between 0 and 100.';
          return;
        }
        scorePct = Math.round(parsed * 10) / 10;
      }

      const diffVal = dlg.querySelector('#mc-og-diff')?.value || '';
      const workVal = dlg.querySelector('#mc-og-work')?.value || '';
      const relVal = dlg.querySelector('#mc-og-rel')?.value || '';

      const body = {
        inst: courseObj.inst,
        courseCode: courseObj.norm,
        term,
        grade: chosenGrade,
        clientSeed: getOrCreateAnonSeed(),
        studyosQuestions: courseObj.studyosQuestions || 0,
      };
      if (scorePct !== null) body.scorePct = scorePct;
      if (diffVal) body.difficulty = Number(diffVal);
      if (workVal) body.workload = Number(workVal);
      if (relVal) body.relevance = Number(relVal);

      if (submitBtn) submitBtn.disabled = true;
      if (statusEl) statusEl.textContent = 'Saving anonymously…';

      try {
        const headers = { 'Content-Type': 'application/json' };
        const tok = getSavedCommunityToken();
        if (tok) headers.Authorization = `Bearer ${tok}`;
        const res = await fetch(`${API_BASE}/grades/report`, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);

        const localRec = {
          grade: chosenGrade,
          term,
          ...(scorePct !== null ? { scorePct } : {}),
          credits: dbh?.credits || courseObj.credits || 7.5,
          title: courseObj.name,
          school: courseObj.school,
          updatedAt: new Date().toISOString(),
        };
        saveLocalGradeRecord(courseObj.key, localRec);
        saved = localRec;
        modalFetchSeq += 1; // prevent any in-flight initial GET /grades/course from clobbering fresh submit stats

        if (out.stats) {
          if (liveSlot) liveSlot.innerHTML = renderLiveCohortBlock(courseObj, out.stats, saved);
          liveSummary[courseObj.key] = {
            totalReports: Number(out.stats.totalReports || 1),
            difficulty: out.stats.ratings?.difficulty ?? null,
            workload: out.stats.ratings?.workload ?? null,
            relevance: out.stats.ratings?.relevance ?? null,
          };
        }

        if (submitBtn) submitBtn.textContent = 'Update anonymous grade';
        if (removeBtn) removeBtn.hidden = false;
        if (statusEl) statusEl.textContent = 'Saved anonymously ✓ (update anytime if regraded)';
        showToast('Official grade saved anonymously.');

        lastCtx?.onOfficialGradesChanged?.();
        refreshMountedContent();
        lastCtx?.onForecastRefresh?.();
      } catch (err) {
        if (statusEl) statusEl.textContent = err?.message || 'Could not save right now. Try again.';
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    if (!dlg.open) dlg.showModal();

    // Live anonymous cohort fetch (protected against rapid modal switches and concurrent POST submit)
    try {
      const res = await fetch(
        `${API_BASE}/grades/course?inst=${encodeURIComponent(courseObj.inst)}&code=${encodeURIComponent(courseObj.norm)}`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const stats = await res.json();
      if (reqId === modalFetchSeq && liveSlot && dlg.open) {
        liveSlot.innerHTML = renderLiveCohortBlock(courseObj, stats, saved);
      }
    } catch {
      if (reqId === modalFetchSeq && liveSlot && dlg.open) {
        liveSlot.innerHTML = '<p class="muted" style="margin:0;font-size:12px">Live cohort stats unavailable right now — official HK-dir DBH percentile still works immediately below.</p>';
      }
    }
  }

  return {
    mount,
    openModalForCourse,
    getLoggedGradeForCourse,
    getAllLoggedGrades,
    mergeLoggedGrades,
    normCode,
    computeOfficialPercentile,
    computePersonalGpa,
    computeDbhDistSummary,
  };
})();
