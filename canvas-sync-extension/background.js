const DEFAULT_CANVAS_ORIGIN = 'https://canvas.bi.no';
const PORTAL_ORIGINS = new Set([
  'https://portal.bi.no',
  'https://fsweb.no',
  'https://studentweb.uio.no',
  'https://europe.wiseflow.net',
  'https://inspera.oslomet.no',
]);
const OPTIONAL_PORTAL_PATTERNS = [
  'https://fsweb.no/*',
  'https://studentweb.uio.no/*',
  'https://europe.wiseflow.net/*',
  'https://*.wiseflow.net/*',
  'https://*.inspera.no/*',
  'https://inspera.oslomet.no/*',
];
const WISEFLOW_URL_PATTERNS = [
  'https://europe.wiseflow.net/*',
  'https://*.wiseflow.net/*',
];
const WISEFLOW_LOGIN_URL = 'https://europe.wiseflow.net/';
const TIMETABLE_ORIGINS = new Set([
  'https://cloud.timeedit.net',
  'https://tp.educloud.no',
  'https://tp.uio.no',
]);

function isStudentwebOrigin(originStr) {
  try {
    const h = new URL(originStr).hostname.toLowerCase();
    return h === 'fsweb.no' || h === 'studentweb.uio.no';
  } catch { return false; }
}

function isWiseflowOrigin(originStr) {
  if (typeof originStr !== 'string' || !originStr) return false;
  try {
    const u = new URL(originStr);
    const h = u.hostname.toLowerCase();
    return u.protocol === 'https:' && (h === 'europe.wiseflow.net' || /^[a-z0-9-]+\.wiseflow\.net$/i.test(h));
  } catch { return false; }
}

function isExamPortalOrigin(originStr) {
  try {
    if (isWiseflowOrigin(originStr)) return true;
    const h = new URL(originStr).hostname.toLowerCase();
    return h === 'inspera.oslomet.no' || /^[a-z0-9-]+\.inspera\.no$/i.test(h);
  } catch { return false; }
}

function isPortalOrigin(originStr) {
  if (typeof originStr !== 'string' || !originStr) return false;
  try {
    const u = new URL(originStr);
    if (u.protocol !== 'https:') return false;
    return PORTAL_ORIGINS.has(u.origin) || isStudentwebOrigin(u.origin) || isExamPortalOrigin(u.origin);
  } catch { return false; }
}

function portalUrlForSchool(school) {
  if (school === 'BI Oslo') return 'https://portal.bi.no/';
  if (school === 'UiO') return 'https://studentweb.uio.no/studentweb/';
  return 'https://fsweb.no/studentweb/';
}

function portalTitleForOrigin(originStr, school) {
  if (isStudentwebOrigin(originStr)) return 'Studentweb';
  if (isExamPortalOrigin(originStr)) {
    return /wiseflow/i.test(originStr) ? 'WISEflow' : 'Inspera';
  }
  if (originStr === 'https://portal.bi.no' || school === 'BI Oslo') return 'BI Portal';
  return 'Studentweb';
}

function examPortalUrlForSchool(school) {
  const insperaMap = {
    UiO: 'https://uio.inspera.no/',
    NTNU: 'https://ntnu.inspera.no/',
    UiB: 'https://uib.inspera.no/',
    NHH: 'https://nhh.inspera.no/',
    OsloMet: 'https://inspera.oslomet.no/',
    UiS: 'https://uis.inspera.no/',
    UiT: 'https://uit.inspera.no/',
    NMBU: 'https://nmbu.inspera.no/',
    USN: 'https://usn.inspera.no/',
    HVL: 'https://hvl.inspera.no/',
  };
  if (Object.hasOwn(insperaMap, school)) return insperaMap[school];
  return 'https://europe.wiseflow.net/';
}
const ED_ORIGINS = new Set(['https://edstem.org', 'https://eu.edstem.org', 'https://us.edstem.org', 'https://au.edstem.org']);
const CLOUD_API = 'https://shadjosef-study-os.shadjosef-study-os.workers.dev';
const DESKTOP = 'http://127.0.0.1:8765';
const VAULT_MIRROR_API = `${DESKTOP}/api/vault-mirror`;
const STUDY_OS_ORIGIN = 'https://studyos.no';
const STUDY_OS_CONNECT_URL = `${STUDY_OS_ORIGIN}/?connect_extension=1`;

const KNOWN_CANVAS_SCHOOLS = Object.assign(Object.create(null), {
  'canvas.bi.no': 'BI Oslo',
  'bi.instructure.com': 'BI Oslo',
  'canvas.ntnu.no': 'NTNU',
  'ntnu.instructure.com': 'NTNU',
  'canvas.uio.no': 'UiO',
  'uio.instructure.com': 'UiO',
  'mitt.uib.no': 'UiB',
  'uib.instructure.com': 'UiB',
  'canvas.uib.no': 'UiB',
  'canvas.uia.no': 'UiA',
  'uia.instructure.com': 'UiA',
  'canvas.nhh.no': 'NHH',
  'nhh.instructure.com': 'NHH',
  'canvas.oslomet.no': 'OsloMet',
  'oslomet.instructure.com': 'OsloMet',
  'hioa.instructure.com': 'OsloMet',
  'canvas.uit.no': 'UiT',
  'uit.instructure.com': 'UiT',
  'canvas.nmbu.no': 'NMBU',
  'nmbu.instructure.com': 'NMBU',
  'canvas.uis.no': 'UiS',
  'uis.instructure.com': 'UiS',
  'stavanger.instructure.com': 'UiS',
  'canvas.usn.no': 'USN',
  'usn.instructure.com': 'USN',
  'canvas.hvl.no': 'HVL',
  'hvl.instructure.com': 'HVL',
  'canvas.kristiania.no': 'Kristiania',
  'kristiania.instructure.com': 'Kristiania',
  'hk.instructure.com': 'Kristiania',
  'canvas.nord.no': 'Nord',
  'nord.instructure.com': 'Nord',
  'canvas.inn.no': 'INN',
  'inn.instructure.com': 'INN',
  'hinn.instructure.com': 'INN',
  'canvas.hiof.no': 'HiØ',
  'hiof.instructure.com': 'HiØ',
  'canvas.mf.no': 'MF',
  'mf.instructure.com': 'MF',
  'canvas.vid.no': 'VID',
  'vid.instructure.com': 'VID',
  'canvas.aho.no': 'AHO',
  'aho.instructure.com': 'AHO',
  'canvas.nih.no': 'NIH',
  'nih.instructure.com': 'NIH',
  'canvas.khio.no': 'KHiO',
  'khio.instructure.com': 'KHiO',
});

const TIMETABLE_URL_BY_SCHOOL = Object.assign(Object.create(null), {
  'BI Oslo': 'https://cloud.timeedit.net/bi/web/public/',
  NTNU: 'https://tp.educloud.no/ntnu/',
  UiO: 'https://tp.uio.no/',
  UiB: 'https://tp.educloud.no/uib/',
  UiA: 'https://tp.educloud.no/uia/',
  NHH: 'https://cloud.timeedit.net/nhh/web/public/',
  OsloMet: 'https://tp.educloud.no/oslomet/',
  UiT: 'https://tp.educloud.no/uit/',
  NMBU: 'https://tp.educloud.no/nmbu/',
  UiS: 'https://tp.educloud.no/uis/',
  USN: 'https://tp.educloud.no/usn/',
  HVL: 'https://tp.educloud.no/hvl/',
  Kristiania: 'https://cloud.timeedit.net/kristiania/web/public/',
  Nord: 'https://tp.educloud.no/nord/',
  INN: 'https://tp.educloud.no/inn/',
  'HiØ': 'https://tp.educloud.no/hiof/',
  NIH: 'https://tp.educloud.no/nih/',
});

const INSTRUCTURE_SKIP_SUBS = new Set(['login', 'sso', 'sso-login', 'cdn', 'canvas-cdn', 'community', 'www', 'status']);

function isCanvasOrigin(originStr) {
  if (typeof originStr !== 'string' || !originStr) return false;
  try {
    const u = new URL(originStr);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (Object.hasOwn(KNOWN_CANVAS_SCHOOLS, host)) return true;
    if (/^canvas\.[a-z0-9-]+\.no$/.test(host)) return true;
    const m = host.match(/^([a-z0-9-]+)\.instructure\.com$/);
    if (m && !INSTRUCTURE_SKIP_SUBS.has(m[1])) return true;
  } catch {}
  return false;
}

function schoolLabelForOrigin(originStr) {
  try {
    const host = new URL(originStr).hostname.toLowerCase();
    if (Object.hasOwn(KNOWN_CANVAS_SCHOOLS, host)) return KNOWN_CANVAS_SCHOOLS[host];
    const mNo = host.match(/^canvas\.([a-z0-9-]+)\.no$/);
    if (mNo) return mNo[1].toUpperCase();
    const m = host.match(/^([a-z0-9-]+)\.instructure\.com$/);
    if (m) {
      const sub = m[1];
      return sub.length <= 4 ? sub.toUpperCase() : sub.charAt(0).toUpperCase() + sub.slice(1);
    }
  } catch {}
  return 'Canvas';
}

const TARGET_URL_PATTERNS = [
  'https://canvas.bi.no/*',
  'https://portal.bi.no/*',
  'https://fsweb.no/*',
  'https://studentweb.uio.no/*',
  'https://europe.wiseflow.net/*',
  'https://*.wiseflow.net/*',
  'https://*.inspera.no/*',
  'https://inspera.oslomet.no/*',
  'https://*.instructure.com/*',
  'https://canvas.uia.no/*',
  'https://mitt.uib.no/*',
  'https://canvas.uio.no/*',
  'https://canvas.ntnu.no/*',
  'https://canvas.oslomet.no/*',
  'https://canvas.nhh.no/*',
  'https://canvas.uis.no/*',
  'https://canvas.uit.no/*',
  'https://canvas.usn.no/*',
  'https://canvas.nmbu.no/*',
  'https://canvas.hvl.no/*',
  'https://canvas.kristiania.no/*',
  'https://canvas.nord.no/*',
  'https://canvas.inn.no/*',
  'https://canvas.hiof.no/*',
  'https://canvas.vid.no/*',
  'https://canvas.mf.no/*',
  'https://canvas.aho.no/*',
  'https://canvas.nih.no/*',
  'https://canvas.khio.no/*',
  'https://cloud.timeedit.net/*',
  'https://tp.educloud.no/*',
  'https://tp.uio.no/*',
  'https://edstem.org/*',
  'https://eu.edstem.org/*',
  'https://us.edstem.org/*',
  'https://au.edstem.org/*',
];
const AUTO_SYNC_COOLDOWN_MS = {
  canvas: 12 * 60 * 60 * 1000,   // 12 hours
  portal: 12 * 60 * 60 * 1000,   // 12 hours
  ed: 12 * 60 * 60 * 1000,       // 12 hours
  timeedit: 72 * 60 * 60 * 1000, // 3 days
};
let syncJob = null;
let cloudLinkJob = null;
const autoSyncTimers = new Map();
const autoSyncInFlight = new Set();

// Runs inside the user's already signed-in Canvas LMS tab (BI, UiA, NHH, UiO, NTNU, UiB, or any *.instructure.com).
// Uses browser same-origin cookies — never extracts, copies, or transmits raw Canvas session tokens.
async function collectCanvas() {
  const canvasOrigin = location.origin;
  const host = location.hostname.toLowerCase();
  const capturedAt = new Date().toISOString();
  const validHost = location.protocol === 'https:' && (
    host === 'canvas.bi.no' ||
    host === 'mitt.uib.no' ||
    /^canvas\.[a-z0-9-]+\.no$/.test(host) ||
    /^[a-z0-9-]+\.instructure\.com$/.test(host)
  );
  if (!validHost) return { error: 'Open your signed-in Canvas LMS tab first.' };

  const CODE_3_6 = /(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})(?:\s*[-_]\s*|\s?)(\d{3,6})(?!\d)/;
  const CODE_2 = /(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})[-_]?(\d{2})(?![A-Za-z0-9ÆØÅæøå])/;
  const SKIP_2 = new Set(['WEEK', 'UKE', 'KAP', 'DEL', 'PART', 'MOD', 'SEM', 'DAG', 'DAY', 'TEMA', 'LEC', 'LAB', 'SET', 'CH', 'NO', 'NR', 'VG', 'H2', 'V2']);

  function extractCode(courseCode, courseName) {
    for (const text of [courseCode, courseName]) {
      if (typeof text !== 'string' || !text.trim()) continue;
      const m3 = text.match(CODE_3_6);
      if (m3) return (m3[1] + m3[2]).toUpperCase();
    }
    for (const text of [courseCode, courseName]) {
      if (typeof text !== 'string' || !text.trim()) continue;
      const m2 = text.match(CODE_2);
      if (m2 && !SKIP_2.has(m2[1].toUpperCase())) return (m2[1] + m2[2]).toUpperCase();
    }
    return '';
  }

  const OFFICIAL_ACADEMIC_SUFFIXES = [
    'bi.no', 'ntnu.no', 'uio.no', 'uib.no', 'uia.no', 'nhh.no', 'oslomet.no',
    'uit.no', 'uis.no', 'nmbu.no', 'usn.no', 'hvl.no', 'kristiania.no',
    'nord.no', 'inn.no', 'hiof.no', 'mf.no', 'vid.no', 'aho.no', 'nih.no', 'khio.no',
    'instructure.com', 'oria.no', 'leganto.exlibrisgroup.com', 'talis.com',
  ];
  const INSTRUCTURE_SKIP_SUBS = new Set(['login', 'sso', 'sso-login', 'cdn', 'canvas-cdn', 'community', 'www', 'status']);
  const GUIDE_RE = /sensorveiledning|grading\s*guide|scoring\s*guide|solution\s*guide|løsningsforslag|losningsforslag|_EG\b/i;
  const EXAM_RE = /tidligere\s*eksam|eksamensoppgav|eksamensarkiv|eksamen|past\s*exam|previous\s*exam|old\s*exam|sample\s*exam|prøveeksamen|proveeksamen|mock\s*exam|exam\s*(?:archive|paper|papers|set|sets|bank)/i;
  const SYLLABUS_RE = /pensum|litteraturliste|reading\s*list|syllabus|emnebeskrivelse|emneside|course\s*(?:description|outline|catalog|catalogue|page)|studieplan|leganto|talis|oria\.no|\/emner\/|\/studier\/emner\//i;

  function isOfficialAcademicUrl(rawHref) {
    if (typeof rawHref !== 'string' || !rawHref.trim()) return null;
    try {
      const u = new URL(rawHref.trim(), canvasOrigin);
      if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
      const h = u.hostname.toLowerCase();
      if (h === 'mitt.uib.no') return u;
      const instMatch = h.match(/^([a-z0-9-]+)\.instructure\.com$/);
      if (instMatch) {
        if (INSTRUCTURE_SKIP_SUBS.has(instMatch[1])) return null;
        return u;
      }
      if (h === 'instructure.com') return null;
      for (const suffix of OFFICIAL_ACADEMIC_SUFFIXES) {
        if (suffix === 'instructure.com') continue;
        if (h === suffix || h.endsWith('.' + suffix)) return u;
      }
    } catch {}
    return null;
  }

  function classifyOfficialLink(label, urlStr, { allowCanvasModulePointer = false } = {}) {
    const combined = `${label || ''} ${urlStr || ''}`;
    if (GUIDE_RE.test(combined)) return 'guide';
    if (EXAM_RE.test(combined)) return 'exam';
    if (!allowCanvasModulePointer && SYLLABUS_RE.test(combined)) return 'syllabus';
    if (allowCanvasModulePointer && /(?:pensum|syllabus|emnebeskrivelse|reading\s*list)/i.test(label || '')) return 'syllabus';
    return '';
  }

  function extractYearAndSemester(text) {
    const str = String(text || '');
    const ym = str.match(/\b(20[12]\d)\b/);
    const sm = str.match(/\b(Vår|Høst|Spring|Fall|Autumn|Som(?:mer)?|Summer)\b/i);
    let semester = '';
    if (sm) {
      const raw = sm[1].toLowerCase();
      if (raw.startsWith('vår') || raw === 'spring') semester = 'Vår';
      else if (raw.startsWith('høst') || raw === 'fall' || raw === 'autumn') semester = 'Høst';
      else semester = 'Sommer';
    }
    return { year: ym ? ym[1] : '', semester };
  }

  function addExamLink(targetList, seenUrls, { label, url, contextText = '', allowCanvasModulePointer = false, forceKind = '' }) {
    if (targetList.length >= 12) return;
    const parsed = isOfficialAcademicUrl(url);
    if (!parsed) return;
    const href = parsed.href.slice(0, 420);
    // Avoid generic Canvas course root URLs or file download endpoints (never re-host/scrape copyrighted Canvas files)
    if (parsed.origin === canvasOrigin && /\/files\/\d+(?:\/download)?/i.test(parsed.pathname)) return;
    const cleanLabel = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    if (!cleanLabel || cleanLabel.length < 2) return;
    const kind = forceKind || classifyOfficialLink(cleanLabel, href, { allowCanvasModulePointer });
    if (!kind) return;
    const canon = href.replace(/\/$/, '').toLowerCase();
    if (seenUrls.has(canon)) return;
    seenUrls.add(canon);
    const { year, semester } = extractYearAndSemester(`${cleanLabel} ${contextText} ${href}`);
    targetList.push({
      label: cleanLabel,
      url: href,
      kind,
      year,
      semester,
    });
  }

  function extractLinksFromHtml(html, targetList, seenUrls) {
    if (typeof html !== 'string' || !html.trim() || targetList.length >= 12) return;
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      doc.querySelectorAll('a[href]').forEach((a) => {
        if (targetList.length >= 12) return;
        const href = a.getAttribute('href') || '';
        const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
        const block = a.closest('li, tr, p, div, section');
        const ctx = (block?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160);
        addExamLink(targetList, seenUrls, { label: text || href, url: href, contextText: ctx });
      });
    } catch {}
  }

  // Lightweight syllabus/front_page exam format extractor (strictly non-personal assessment lines only)
  function extractExamFormatFromHtml(html) {
    if (typeof html !== 'string' || !html.trim()) return null;
    const text = html
      .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|tr|h[1-6]|td|th|dd|dt|section)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&aelig;/g, 'æ').replace(/&oslash;/g, 'ø').replace(/&aring;/g, 'å')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
    if (!text) return null;

    const FMT_HOME = /\b(?:hjemmeeksamen(?:er)?|heimeeksamen(?:ar)?|heimeksamen(?:ar)?|home\s+exam(?:ination)?s?|take[\s-]home(?:\s+exam)?)\b/i;
    const FMT_PORTFOLIO = /\b(?:mappevurdering|mappeeksamen|portfolio(?:\s+(?:exam|assessment))?)\b/i;
    const FMT_ORAL = /\b(?:muntlig(?:\s+eksamen)?|munnleg(?:\s+eksamen)?|oral\s+(?:exam(?:ination)?|assessment))\b/i;
    const FMT_SCHOOL = /\b(?:skoleeksamen|skuleeksamen|skriftlig(?:\s+digital)?\s+eksamen|skriftleg(?:\s+digital)?\s+eksamen|written(?:\s+digital)?(?:\s+school)?\s+exam(?:ination)?|school\s+exam(?:ination)?)\b/i;
    const FMT_ASSIGN = /\b(?:semesteroppgav(?:e|er)|prosjektoppgav(?:e|er)|innlevering(?:er|ar)?|coursework|term\s+paper|assignments?)\b/i;
    const LABELS = { school: 'School Exam', home: 'Home Exam', portfolio: 'Portfolio', oral: 'Oral Exam', assignment: 'Assignment' };

    const detectType = (s) => {
      if (FMT_HOME.test(s)) return 'home';
      if (FMT_PORTFOLIO.test(s)) return 'portfolio';
      if (FMT_ORAL.test(s)) return 'oral';
      if (FMT_SCHOOL.test(s)) return 'school';
      if (FMT_ASSIGN.test(s)) return 'assignment';
      return null;
    };
    const pickWeight = (s) => {
      const pm = s.match(/(\d{1,3})\s*%/);
      if (pm) {
        const v = Number(pm[1]);
        if (v > 0 && v <= 100 && !/(?:minst|minimum|at\s+least)\s+\d{1,3}\s*%/i.test(s)) return v;
      }
      const m100 = s.match(/(?:^|[^\d/])(\d{1,3})\s*\/\s*100(?=$|[^\d/])/);
      if (m100) {
        const v = Number(m100[1]);
        if (v > 0 && v <= 100) return v;
      }
      const fm = s.match(/(?:^|[^\d/.])([1-9])\s*\/\s*([2-9])(?=$|[^\d/.])/);
      if (fm && Number(fm[1]) < Number(fm[2])) return Math.round((Number(fm[1]) / Number(fm[2])) * 100);
      return null;
    };
    const pickDur = (s) => {
      const hm = s.match(/(?<![A-Za-zÆØÅæøå0-9])(\d{1,3}(?:[.,]5)?)\s*-?\s*(?:timers?|timars?|timer|timar|hours?|hrs?)(?![A-Za-zÆØÅæøå])/i)
        || s.match(/(?<![A-Za-zÆØÅæøå0-9])(\d{1,3}(?:[.,]5)?)\s*([ht])(?![A-Za-zÆØÅæøå0-9])/i);
      if (hm) {
        const n = Number(hm[1].replace(',', '.'));
        if (n >= 0.5 && n <= 168) return `${n}h`;
      }
      const dm = s.match(/(?<![A-Za-zÆØÅæøå0-9])(\d{1,2})\s*-?\s*(?:dagers?|dager|dagar|døgn|days?)(?![A-Za-zÆØÅæøå])/i);
      if (dm) {
        const n = Number(dm[1]);
        if (n >= 1 && n <= 30) return `${n}d`;
      }
      return '';
    };

    const parts = [];
    const matchedLines = [];
    for (const rawLine of text.split(/\n+/).slice(0, 120)) {
      const line = rawLine.trim();
      if (!line || line.length < 4 || line.length > 260) continue;
      if (/@|https?:\/\/|zoom\.us|teams\.microsoft|passcode|passord|pwd=|studentnr|student\s*id|kandidatnr|fødselsnr|\bfnr\b|telefon|\btlf\b|\+47|\b\d{3}\s?\d{2}\s?\d{3}\b/i.test(line)) continue;
      if (!detectType(line)) continue;
      if (/obligatorisk.*godkjent|arbeidskrav.*godkjent|mandatory.*approved/i.test(line) && pickWeight(line) === null) continue;

      const pieces = [];
      let queue = [line];
      for (const re of [/\s+\+\s+/, /\s+\/\s+/, /\s+(?:og|and|samt)\s+/i, /,\s+/]) {
        const next = [];
        for (const q of queue) {
          const m = re.exec(q);
          if (m) {
            const l = q.slice(0, m.index).trim();
            const r = q.slice(m.index + m[0].length).trim();
            if (l && r && detectType(l) && detectType(r)) {
              next.push(l, r);
              continue;
            }
          }
          next.push(q);
        }
        queue = next;
      }
      for (const p of queue) pieces.push(p);

      let lineContributed = false;
      for (const seg of pieces) {
        const type = detectType(seg);
        if (!type) continue;
        const weightPct = pickWeight(seg);
        const duration = pickDur(seg);
        // Require explicit exam form (home/school/portfolio/oral) OR explicit weight for generic assignments
        if (type === 'assignment' && weightPct === null) continue;
        const exIdx = parts.findIndex((x) => x.type === type);
        if (exIdx >= 0) {
          const ex = parts[exIdx];
          if (!(ex.weightPct !== null && weightPct !== null && ex.weightPct + weightPct <= 100 && ex.weightPct < 100 && weightPct < 100)) {
            parts[exIdx] = { type, label: ex.label, weightPct: ex.weightPct ?? weightPct, duration: ex.duration || duration };
            lineContributed = true;
            continue;
          }
        }
        if (parts.length < 6) {
          parts.push({ type, label: LABELS[type], weightPct, duration });
          lineContributed = true;
        }
      }
      if (lineContributed) matchedLines.push(line);
    }

    if (!parts.length) return null;
    if (parts.length === 1 && parts[0].weightPct === null) parts[0].weightPct = 100;

    const types = new Set(parts.map((p) => p.type));
    const primaryType = types.size === 1 ? [...types][0] : 'mixed';
    const isHomeExam = parts.some((p) => p.type === 'home');
    const weightedHome = parts.filter((p) => p.type === 'home' && p.weightPct !== null);
    const homeExamPct = isHomeExam && weightedHome.length
      ? Math.min(100, weightedHome.reduce((s, p) => s + p.weightPct, 0))
      : null;
    const duration = parts.find((p) => p.duration)?.duration || '';
    const shortLabel = parts.length === 1
      ? `${LABELS[parts[0].type]}${parts[0].duration ? ` ${parts[0].duration}` : ''}${parts[0].weightPct !== null ? ` · ${parts[0].weightPct}%` : ''}`.slice(0, 120)
      : parts.slice(0, 3).map((p) => `${LABELS[p.type]}${p.duration ? ` ${p.duration}` : ''}${p.weightPct !== null ? (p.duration ? ` · ${p.weightPct}%` : ` ${p.weightPct}%`) : ''}`).join(' + ').slice(0, 120);

    const joined = matchedLines.slice(0, 3).join(' ');
    let aids = '';
    if (/\b(?:ingen\s+hjelpemidl|uten\s+hjelpemidl|closed[\s-]book|no\s+(?:support\s+)?(?:aids|materials))\b/i.test(joined)) aids = 'Ingen hjelpemidler';
    else if (/\b(?:alle\s+hjelpemidl|open[\s-]book|all\s+(?:support\s+)?(?:materials|aids)\s+allowed)\b/i.test(joined)) aids = 'Alle hjelpemidler';
    else if (/\b(?:kalkulator|calculator)\b/i.test(joined) && !/\b(?:ingen|no|ikke|not|uten)\s+(?:bruk\s+av\s+)?(?:kalkulator|calculator)\b/i.test(joined)) aids = 'Kalkulator tillatt';
    else if (/\blovsamling\b/i.test(joined)) aids = 'Lovsamling';

    return {
      shortLabel,
      primaryType,
      isHomeExam,
      homeExamPct,
      duration,
      aids,
      parts,
      summary: `${shortLabel}${aids ? ` · ${aids}` : ''}`.slice(0, 240),
    };
  }

  async function list(path, params, maximum) {
    let page = new URL(path, canvasOrigin);
    page.search = new URLSearchParams({ per_page: 100, ...params });
    const seen = new Set();
    const rows = [];
    while (page) {
      if (page.origin !== canvasOrigin || page.pathname !== path || seen.has(page.href) || seen.size >= 55) {
        throw new Error('Canvas returned an unexpected next page. Try syncing again.');
      }
      seen.add(page.href);
      const response = await fetch(page, {
        credentials: 'same-origin',
        redirect: 'manual',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(12_000),
      });
      if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403 ||
          (response.ok && !response.headers.get('Content-Type')?.includes('json'))) {
        throw new Error('Sign in to Canvas in that tab, then click Sync again.');
      }
      if (!response.ok) throw new Error('Canvas could not load courses or assignments.');
      const items = JSON.parse((await response.text()).replace(/^\s*while\s*\(1\)\s*;\s*/, ''));
      if (!Array.isArray(items) || rows.length + items.length > maximum) {
        throw new Error('Canvas returned an invalid list or too many items.');
      }
      rows.push(...items);
      const next = response.headers.get('Link')?.match(/<([^>]+)>\s*;\s*rel\s*=\s*"?next"?(?=\s*[,;]|\s*$)/i)?.[1];
      page = next ? new URL(next, page) : null;
    }
    return rows;
  }

  function id(value) {
    const result = String(value);
    if (!/^[1-9]\d{0,19}$/.test(result)) throw new Error('Canvas returned an invalid ID.');
    return result;
  }

  try {
    let all = [];
    try {
      all = await list('/api/v1/courses', { enrollment_type: 'student', enrollment_state: 'active', 'include[]': 'syllabus_body' }, 80);
    } catch {
      all = await list('/api/v1/courses', { enrollment_type: 'student', enrollment_state: 'active' }, 80);
    }
    if (!all.length) {
      try {
        all = await list('/api/v1/courses', { enrollment_state: 'active', 'include[]': 'syllabus_body' }, 80);
      } catch {
        all = await list('/api/v1/courses', { enrollment_state: 'active' }, 80);
      }
    }
    const syllabusByCourseId = new Map();
    const courses = all
      .filter((course) => typeof course.name === 'string' && course.name.trim() && course.workflow_state !== 'deleted')
      .map((course) => {
        const cid = id(course.id);
        if (typeof course.syllabus_body === 'string' && course.syllabus_body.trim()) {
          syllabusByCourseId.set(cid, course.syllabus_body);
        }
        return {
          id: cid,
          name: course.name.trim().slice(0, 300),
          code: extractCode(course.course_code, course.name),
          url: `${canvasOrigin}/courses/${cid}`,
          topics: [],
          assignments: [],
          recentFeed: [],
          lockedItems: [],
          examLinks: [],
          officialExamUrl: '',
          syllabusUrl: '',
        };
      });

    const cleanReason = (raw) => {
      if (typeof raw !== 'string' || !raw.trim()) return null;
      return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140) || null;
    };
    const nowMs = Date.now();
    let remaining = 4000;
    for (const course of courses) {
      const lockedItems = [];
      const recentFeed = [];
      const examLinks = [];
      const seenExamUrls = new Set();

      const rawSyllabus = syllabusByCourseId.get(course.id);
      if (rawSyllabus) {
        extractLinksFromHtml(rawSyllabus, examLinks, seenExamUrls);
        const parsedFmt = extractExamFormatFromHtml(rawSyllabus);
        if (parsedFmt) course.examFormat = parsedFmt;
      }

      try {
        const assignments = await list(`/api/v1/courses/${course.id}/assignments`, {}, remaining);
        course.assignments = assignments.map((assignment) => {
          const aid = id(assignment.id);
          const name = assignment.name?.trim().slice(0, 300) || 'Assignment';
          const locked = Boolean(assignment.locked_for_user);
          const unlockAt = assignment.unlock_at ?? null;
          const lockReason = cleanReason(assignment.lock_explanation);
          const unlockMs = unlockAt ? Date.parse(unlockAt) : NaN;
          if ((locked || (Number.isFinite(unlockMs) && unlockMs > nowMs)) && lockedItems.length < 12) {
            lockedItems.push({
              kind: 'assignment',
              id: aid,
              title: name.slice(0, 140),
              unlockAt: Number.isFinite(unlockMs) ? new Date(unlockMs).toISOString() : null,
              dueAt: assignment.due_at ?? null,
              lockReason,
              url: `${canvasOrigin}/courses/${course.id}/assignments/${aid}`,
            });
          }
          return {
            id: aid,
            name,
            dueAt: assignment.due_at ?? null,
            createdAt: assignment.created_at ?? null,
            updatedAt: assignment.updated_at ?? null,
            unlockAt,
            lockAt: assignment.lock_at ?? null,
            locked,
            lockReason,
            pointsPossible: Number.isFinite(Number(assignment.points_possible)) ? Number(assignment.points_possible) : null,
          };
        });
        remaining -= course.assignments.length;
      } catch {}

      try {
        let modules = [];
        try {
          modules = await list(`/api/v1/courses/${course.id}/modules`, { 'include[]': 'items', per_page: 50 }, 50);
        } catch {
          modules = await list(`/api/v1/courses/${course.id}/modules`, {}, 40);
        }
        course.topics = modules
          .map((m) => (typeof m?.name === 'string' ? m.name.trim().slice(0, 100) : ''))
          .filter(Boolean)
          .slice(0, 35);
        for (const m of modules) {
          if (!m) continue;
          const mName = String(m.name || '').trim();
          const mId = String(m.id || '').trim();
          // Detect Canvas "Tidligere eksamen" / "Past Exams" module pointers (link to official Canvas module URL only)
          if (mName && (EXAM_RE.test(mName) || GUIDE_RE.test(mName))) {
            const modUrl = /^\d+$/.test(mId)
              ? `${canvasOrigin}/courses/${course.id}/modules#module_${mId}`
              : `${canvasOrigin}/courses/${course.id}/modules`;
            addExamLink(examLinks, seenExamUrls, {
              label: mName,
              url: modUrl,
              allowCanvasModulePointer: true,
            });
          }
          if (Array.isArray(m.items)) {
            for (const item of m.items) {
              if (!item || examLinks.length >= 12) break;
              const iTitle = String(item.title || '').trim();
              if (item.type === 'ExternalUrl' && typeof item.external_url === 'string') {
                const modExamKind = GUIDE_RE.test(mName) ? 'guide' : EXAM_RE.test(mName) ? 'exam' : '';
                addExamLink(examLinks, seenExamUrls, {
                  label: iTitle || mName,
                  url: item.external_url,
                  contextText: mName,
                  forceKind: classifyOfficialLink(iTitle, item.external_url) || modExamKind,
                });
              } else if (item.type === 'Page' && typeof item.html_url === 'string' && item.html_url.startsWith(canvasOrigin + '/')) {
                if (EXAM_RE.test(iTitle) || GUIDE_RE.test(iTitle) || EXAM_RE.test(mName)) {
                  addExamLink(examLinks, seenExamUrls, {
                    label: iTitle || mName,
                    url: item.html_url,
                    contextText: mName,
                    allowCanvasModulePointer: true,
                  });
                }
              }
            }
          }
          if (lockedItems.length >= 12) continue;
          const mUnlock = m.unlock_at ?? null;
          const mUnlockMs = mUnlock ? Date.parse(mUnlock) : NaN;
          if (m.state === 'locked' || (Number.isFinite(mUnlockMs) && mUnlockMs > nowMs)) {
            lockedItems.push({
              kind: 'module',
              id: mId,
              title: String(m.name || 'Locked module').trim().slice(0, 140),
              unlockAt: Number.isFinite(mUnlockMs) ? new Date(mUnlockMs).toISOString() : null,
              itemsCount: Number(m.items_count || 0) || null,
              lockReason: Number.isFinite(mUnlockMs) ? null : 'Locked by schedule or prerequisite',
              url: `${canvasOrigin}/courses/${course.id}/modules`,
            });
          }
        }
      } catch {}

      // Student-visible course announcements (exact professor publish timestamp)
      try {
        const anns = await list(`/api/v1/courses/${course.id}/discussion_topics`, { only_announcements: 'true' }, 6);
        for (const a of anns) {
          if (!a || !a.title) continue;
          const publishedAt = a.posted_at || a.created_at || a.delayed_post_at || null;
          const updatedAt = a.last_reply_at || a.posted_at || a.created_at || null;
          recentFeed.push({
            kind: 'announcement',
            id: String(a.id || ''),
            title: String(a.title).trim().slice(0, 160),
            publishedAt,
            updatedAt,
            url: typeof a.html_url === 'string' && a.html_url.startsWith(canvasOrigin)
              ? a.html_url
              : `${canvasOrigin}/courses/${course.id}/announcements`,
          });
        }
      } catch {}

      // Student-visible recent files & scheduled/locked drops (official student API metadata only)
      try {
        const files = await list(`/api/v1/courses/${course.id}/files`, { sort: 'updated_at', order: 'desc' }, 8);
        for (const f of files) {
          if (!f) continue;
          const fname = String(f.display_name || f.filename || '').trim().slice(0, 160);
          if (!fname) continue;
          const fUnlock = f.unlock_at ?? null;
          const fUnlockMs = fUnlock ? Date.parse(fUnlock) : NaN;
          if (f.locked_for_user || (Number.isFinite(fUnlockMs) && fUnlockMs > nowMs)) {
            if (lockedItems.length < 12) {
              lockedItems.push({
                kind: 'file',
                id: String(f.id || ''),
                title: fname,
                unlockAt: Number.isFinite(fUnlockMs) ? new Date(fUnlockMs).toISOString() : null,
                lockReason: cleanReason(f.lock_explanation) || (Number.isFinite(fUnlockMs) ? null : 'Locked on Canvas'),
                url: `${canvasOrigin}/courses/${course.id}/files`,
              });
            }
            continue;
          }
          recentFeed.push({
            kind: 'file',
            id: String(f.id || ''),
            title: fname,
            publishedAt: f.created_at || f.updated_at || null,
            updatedAt: f.updated_at || f.created_at || null,
            url: `${canvasOrigin}/courses/${course.id}/files/${f.id}`,
          });
        }
      } catch {}

      course.recentFeed = recentFeed.slice(0, 12);
      course.lockedItems = lockedItems.slice(0, 12);

      if (!course.topics.length || !examLinks.length || !course.examFormat) {
        try {
          const fpRes = await fetch(`${canvasOrigin}/api/v1/courses/${course.id}/front_page`, {
            credentials: 'same-origin',
            redirect: 'manual',
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(8_000),
          });
          if (fpRes.ok && fpRes.headers.get('Content-Type')?.includes('json')) {
            const fp = JSON.parse((await fpRes.text()).replace(/^\s*while\s*\(1\)\s*;\s*/, ''));
            if (typeof fp?.body === 'string' && fp.body.trim()) {
              extractLinksFromHtml(fp.body, examLinks, seenExamUrls);
              if (!course.examFormat) {
                const fpFmt = extractExamFormatFromHtml(fp.body);
                if (fpFmt) course.examFormat = fpFmt;
              }
              if (!course.topics.length) {
                const doc = new DOMParser().parseFromString(fp.body, 'text/html');
                const extracted = [];
                const seen = new Set();
                doc.querySelectorAll('h2, h3, li, p').forEach((el) => {
                  if (extracted.length >= 25) return;
                  const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
                  const m = txt.match(/^(?:Lecture|Forelesning|Week|Uke|Module|Modul|Topic|Tema|Session|Øving)\s*\d+[^.!?\n]{0,75}/i);
                  const candidate = m ? m[0].replace(/\bDownload\b.*$/i, '').trim() : (el.tagName === 'H2' || el.tagName === 'H3' ? txt : '');
                  if (candidate && candidate.length >= 4 && candidate.length <= 95 && !seen.has(candidate.toLowerCase())) {
                    seen.add(candidate.toLowerCase());
                    extracted.push(candidate);
                  }
                });
                if (extracted.length) course.topics = extracted.slice(0, 25);
              }
            }
          }
        } catch {}
      }

      course.examLinks = examLinks.slice(0, 12);
      course.officialExamUrl = (course.examLinks.find((l) => l.kind === 'exam' || l.kind === 'guide')?.url) || '';
      course.syllabusUrl = (course.examLinks.find((l) => l.kind === 'syllabus')?.url) || '';
    }
    return { snapshot: { version: 2, canvasOrigin, capturedAt, courses } };
  } catch (error) {
    return {
      error: error.name === 'TimeoutError' || error instanceof TypeError || error instanceof SyntaxError
        ? 'Could not load Canvas. Make sure you are signed in.'
        : error.message,
    };
  }
}

// Runs inside the open TimeEdit (cloud.timeedit.net) or Norwegian TP (tp.educloud.no / tp.uio.no) tab
// — extracts the .ics / iCal timetable feed with the most VEVENTs.
async function collectTimeEdit() {
  const allowedOrigins = new Set([
    'https://cloud.timeedit.net',
    'https://tp.educloud.no',
    'https://tp.uio.no',
  ]);
  if (!allowedOrigins.has(location.origin)) {
    return { error: 'Open your TimeEdit or TP timetable tab first.' };
  }
  const isTimeEdit = location.origin === 'https://cloud.timeedit.net';
  const candidates = new Set();
  const addCandidate = (raw) => {
    if (typeof raw !== 'string') return;
    const clean = raw.trim().replace(/^webcal:/i, 'https:');
    if (!clean) return;
    try {
      const u = new URL(clean, location.href);
      if (u.origin !== location.origin) return;
      if (/\.ics(\?|$)/i.test(u.pathname + u.search) || /\/ical(?:\.php)?(\?|$)/i.test(u.pathname + u.search)) {
        candidates.add(u.href);
      }
    } catch {}
  };

  // 1. TimeEdit: convert exact .html schedule URL -> .ics (preserving query params)
  if (isTimeEdit && /\.html$/i.test(location.pathname)) {
    const derived = new URL(location.href);
    derived.pathname = derived.pathname.replace(/\.html$/i, '.ics');
    derived.hash = '';
    candidates.add(derived.href);
  }

  // 2. Scan links, subscription inputs, textareas, and data attributes
  document.querySelectorAll('a[href*=".ics"], a[href*="ical"], input[value*=".ics"], input[value*="ical"], textarea, [data-url*=".ics"], [data-href*=".ics"], [data-url*="ical"], [data-href*="ical"]').forEach((el) => {
    const val = el.getAttribute('href') || el.getAttribute('data-url') || el.getAttribute('data-href') || el.value || el.textContent || '';
    const matches = val.match(/(?:https?|webcal):\/\/(?:cloud\.timeedit\.net|tp\.educloud\.no|tp\.uio\.no)\/[^\s"'<>]+(?:\.ics|ical(?:\.php)?)[^\s"'<>]*/gi) || [];
    matches.forEach(addCandidate);
    if (el.tagName === 'A') addCandidate(el.getAttribute('href'));
  });

  // 3. Scan page HTML for timetable .ics / ical subscription URLs
  const htmlMatches = document.documentElement.innerHTML.match(/(?:https?|webcal):\/\/(?:cloud\.timeedit\.net|tp\.educloud\.no|tp\.uio\.no)\/[^\s"'<>\\]+(?:\.ics|ical(?:\.php)?)[^\s"'<>\\]*/gi) || [];
  htmlMatches.slice(0, 14).forEach(addCandidate);

  // 4. Relative TimeEdit /ri...ics or TP ical.php?... references
  if (isTimeEdit) {
    const riMatches = document.documentElement.innerHTML.match(/\/ri[A-Za-z0-9_-]{8,}\.ics/g) || [];
    riMatches.slice(0, 6).forEach((rel) => {
      try {
        const base = location.pathname.replace(/[^/]*$/, '');
        addCandidate(new URL(base + rel.replace(/^\//, ''), location.origin).href);
      } catch {}
    });
  } else {
    const tpRel = document.documentElement.innerHTML.match(/(?:\/[a-z0-9_-]+)*\/ical\.php\?[^\s"'<>\\]+/gi) || [];
    tpRel.slice(0, 8).forEach((rel) => addCandidate(rel.replace(/&amp;/g, '&')));
  }

  let best = null;
  let sawEmptyCalendar = false;
  for (const href of candidates) {
    try {
      const res = await fetch(href, {
        credentials: 'same-origin',
        headers: { Accept: 'text/calendar, text/plain' },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) continue;
      const text = await res.text();
      if (!/^\s*BEGIN:VCALENDAR/i.test(text)) continue;
      const count = (text.match(/BEGIN:VEVENT/gi) || []).length;
      if (count > 0 && (!best || count > best.count)) {
        best = { calendar: text, sourceUrl: href, count };
      } else if (count === 0) {
        sawEmptyCalendar = true;
      }
    } catch {}
  }

  if (best) return { calendar: best.calendar, sourceUrl: best.sourceUrl, count: best.count };

  if (sawEmptyCalendar) {
    return {
      error: isTimeEdit
        ? 'TimeEdit returned 0 classes on this view. Select your courses on TimeEdit, click "Show schedule", then click Sync again.'
        : 'TP returned 0 upcoming classes on this view. Open your personal timetable ("Min timeplan") and click Sync again.',
    };
  }
  return {
    error: isTimeEdit
      ? 'Open your TimeEdit schedule view ("Show schedule"), then click Sync again.'
      : 'Open your TP timetable (or click "Abonnér" / Subscribe to reveal the iCal link), then click Sync again.',
  };
}

// Runs inside the open Ed Discussion tab — detects region, reads ephemeral session JWT (used only in-memory
// to call Ed's regional /api/user, never saved or transmitted to Study-OS), and scrapes visible course links as fallback.
function collectEdTabContext() {
  const host = location.hostname.toLowerCase();
  const pathRegion = location.pathname.match(/^\/(eu|us|au)(?:\/|$)/i)?.[1]?.toLowerCase() || '';
  const hostRegion = host.match(/^(eu|us|au)\.edstem\.org$/)?.[1] || '';
  const region = hostRegion || pathRegion || 'eu';

  const tokens = new Set();
  const extractTokens = (storage) => {
    try {
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i) || '';
        const v = storage.getItem(k) || '';
        if (!v) continue;
        // Direct JWT or quoted JWT
        const stripped = v.trim().replace(/^"|"$/g, '');
        if (/^eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/.test(stripped)) {
          tokens.add(stripped);
          continue;
        }
        // Ed stores authToken / token inside JSON objects in localStorage
        if (/(token|auth|session|ed)/i.test(k) && stripped.length < 4000) {
          const jwtHits = stripped.match(/eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g) || [];
          jwtHits.forEach((t) => tokens.add(t));
          try {
            const parsed = JSON.parse(stripped);
            for (const cand of [parsed?.token, parsed?.authToken, parsed?.auth_token, parsed?.access_token]) {
              if (typeof cand === 'string' && cand.length >= 20 && cand.length <= 1024) tokens.add(cand);
            }
          } catch {}
        }
      }
    } catch {}
  };
  extractTokens(localStorage);
  extractTokens(sessionStorage);

  // Fallback: scrape visible course links from DOM (e.g. /eu/courses/12345)
  const domCourses = [];
  const seenIds = new Set();
  document.querySelectorAll('a[href*="/courses/"]').forEach((a) => {
    const m = (a.getAttribute('href') || '').match(/\/courses\/(\d+)/);
    if (!m || seenIds.has(m[1])) return;
    const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length < 2) return;
    seenIds.add(m[1]);
    const codeMatch = text.match(/(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})(?:\s*[-_]\s*|\s?)(\d{3,6})(?!\d)/);
    domCourses.push({
      id: m[1],
      name: text.slice(0, 160),
      code: codeMatch ? (codeMatch[1] + codeMatch[2]).toUpperCase() : '',
      host,
      topics: [],
    });
  });

  return { region, host, tokens: Array.from(tokens).slice(0, 4), domCourses };
}

function stripEdDocumentXml(docStr, fallbackText = '', maxLen = 1200) {
  const raw = typeof docStr === 'string' && docStr.trim() ? docStr : String(fallbackText || '');
  if (!raw.trim()) return '';
  let text = raw
    .replace(/<(?:paragraph|heading|pre|blockquote)\b[^>]*>/gi, '')
    .replace(/<\/(?:paragraph|heading|pre|blockquote)>/gi, '\n\n')
    .replace(/<list-item\b[^>]*>/gi, '• ')
    .replace(/<\/list-item>/gi, '\n')
    .replace(/<break\s*\/?>|<br\s*\/?>/gi, '\n')
    .replace(/<image\b[^>]*>/gi, '[image] ')
    .replace(/<file\b[^>]*filename="([^"]+)"[^>]*\/?>/gi, '[$1] ')
    .replace(/<[^>]+>/g, '');
  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.slice(0, maxLen);
}

function extractEdThreadReplies(detailPayload) {
  const th = detailPayload?.thread;
  if (!th || typeof th !== 'object') return { fullBody: '', replies: [] };
  const userMap = new Map();
  for (const u of (Array.isArray(detailPayload?.users) ? detailPayload.users : [])) {
    if (u?.id) userMap.set(String(u.id), u);
  }
  const mapEntry = (item, isAnswer, isNested) => {
    if (!item || item.is_private || item.deleted_at) return null;
    const text = stripEdDocumentXml(item.content || '', item.document || '', 920);
    if (!text) return null;
    const u = item.user_id ? userMap.get(String(item.user_id)) : null;
    const authorName = item.is_anonymous ? 'Anonymous' : (u?.name || item.user?.name || '');
    const role = String(u?.course_role || item.user?.course_role || '').toLowerCase();
    const isStaff = ['admin', 'staff', 'tutor', 'instructor'].includes(role);
    return {
      id: String(item.id || ''),
      author: String(authorName).trim().slice(0, 60),
      isStaff,
      isEndorsed: Boolean(item.is_endorsed),
      isAnswer: Boolean(isAnswer),
      isNested: Boolean(isNested),
      votes: Math.max(0, Number(item.vote_count) || 0),
      text,
      createdAt: item.created_at || th.updated_at || new Date().toISOString(),
    };
  };

  const answers = (Array.isArray(th.answers) ? th.answers : [])
    .filter((a) => a && !a.is_private && !a.deleted_at)
    .sort((a, b) => {
      const aScore = (a.is_endorsed ? 4 : 0) + (['admin', 'staff', 'tutor', 'instructor'].includes(String(userMap.get(String(a.user_id))?.course_role || '').toLowerCase()) ? 2 : 0);
      const bScore = (b.is_endorsed ? 4 : 0) + (['admin', 'staff', 'tutor', 'instructor'].includes(String(userMap.get(String(b.user_id))?.course_role || '').toLowerCase()) ? 2 : 0);
      if (bScore !== aScore) return bScore - aScore;
      return (Number(b.vote_count) || 0) - (Number(a.vote_count) || 0);
    });

  const replies = [];
  for (const ans of answers) {
    const mapped = mapEntry(ans, true, false);
    if (mapped) replies.push(mapped);
    for (const sub of (Array.isArray(ans.comments) ? ans.comments : []).slice(0, 3)) {
      const mSub = mapEntry(sub, false, true);
      if (mSub) replies.push(mSub);
      if (replies.length >= 10) break;
    }
    if (replies.length >= 10) break;
  }
  if (replies.length < 10) {
    for (const c of (Array.isArray(th.comments) ? th.comments : [])) {
      const mCom = mapEntry(c, false, false);
      if (mCom) replies.push(mCom);
      for (const sub of (Array.isArray(c.comments) ? c.comments : []).slice(0, 2)) {
        const mSub = mapEntry(sub, false, true);
        if (mSub) replies.push(mSub);
        if (replies.length >= 10) break;
      }
      if (replies.length >= 10) break;
    }
  }
  const fullBody = stripEdDocumentXml(th.content || '', th.document || '', 1200);
  return { fullBody, replies: replies.slice(0, 10) };
}

async function fetchEdThreadsForCourses(apiHost, authHeaders, courses) {
  const targets = courses.slice(0, 8);
  const all = [];
  await Promise.all(targets.map(async (course) => {
    try {
      const res = await fetch(`https://${apiHost}/api/courses/${course.id}/threads?limit=12&sort=new`, {
        credentials: 'include',
        headers: { Accept: 'application/json', ...authHeaders },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return;
      const payload = await res.json().catch(() => null);
      const rawThreads = Array.isArray(payload?.threads) ? payload.threads : [];
      const userMap = new Map();
      for (const u of (Array.isArray(payload?.users) ? payload.users : [])) {
        if (u?.id) userMap.set(String(u.id), u);
      }
      for (const t of rawThreads.slice(0, 12)) {
        if (!t || !t.id || t.is_private) continue;
        const u = t.user_id ? userMap.get(String(t.user_id)) : null;
        const authorName = t.is_anonymous ? 'Anonymous' : (u?.name || t.user?.name || '');
        const role = String(u?.course_role || t.user?.course_role || '').toLowerCase();
        const isStaff = ['admin', 'staff', 'tutor', 'instructor'].includes(role) || t.type === 'announcement';
        const snippet = stripEdDocumentXml(t.content || '', t.document || '', 1200);
        const rawType = String(t.type || '').toLowerCase();
        const type = rawType === 'announcement' ? 'announcement' : rawType === 'question' ? 'question' : 'post';
        all.push({
          id: String(t.id),
          courseId: String(course.id),
          courseCode: course.code || '',
          courseName: course.name || '',
          host: apiHost,
          number: Number(t.number) || 0,
          title: String(t.title || '').trim().slice(0, 180),
          snippet,
          category: String(t.category || '').trim().slice(0, 60),
          type,
          isPinned: Boolean(t.is_pinned),
          isAnswered: Boolean(t.is_answered || t.is_staff_answered),
          isStaff,
          author: String(authorName).trim().slice(0, 60),
          replyCount: Math.max(0, Number(t.reply_count) || 0),
          replies: [],
          createdAt: t.created_at || new Date().toISOString(),
          updatedAt: t.updated_at || t.created_at || new Date().toISOString(),
        });
      }
    } catch {}
  }));
  all.sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || '');
  });
  const top = all.slice(0, 60);

  // Hydrate full replies & staff answers for threads that have replies (batched gently to avoid throttling)
  const withReplies = top.filter((t) => t.replyCount > 0 || t.isAnswered).slice(0, 24);
  for (let i = 0; i < withReplies.length; i += 4) {
    const slice = withReplies.slice(i, i + 4);
    await Promise.all(slice.map(async (item) => {
      try {
        const res = await fetch(`https://${apiHost}/api/threads/${item.id}`, {
          credentials: 'include',
          headers: { Accept: 'application/json', ...authHeaders },
          signal: AbortSignal.timeout(6_000),
        });
        if (!res.ok) return;
        const detail = await res.json().catch(() => null);
        if (!detail?.thread) return;
        const { fullBody, replies } = extractEdThreadReplies(detail);
        if (fullBody && fullBody.length > item.snippet.length) item.snippet = fullBody;
        if (replies.length) {
          item.replies = replies;
          if (replies.length > item.replyCount) item.replyCount = replies.length;
        }
      } catch {}
    }));
  }
  return top;
}

async function fetchEdCoursesFromContext(ctx) {
  const capturedAt = new Date().toISOString();
  const regions = [...new Set([ctx?.region || 'eu', 'eu', 'us', 'au', ''])];
  const tokens = Array.isArray(ctx?.tokens) ? ctx.tokens : [];

  const parseEdPayload = (payload, host) => {
    const rawCourses = Array.isArray(payload?.courses) ? payload.courses : [];
    return rawCourses
      .map((entry) => entry?.course || entry)
      .filter((c) => c && c.id && c.name && c.status !== 'archived')
      .slice(0, 60)
      .map((c) => {
        const codeMatch = [c.code, c.name]
          .map((t) => (typeof t === 'string' ? t.match(/(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})(?:\s*[-_]\s*|\s?)(\d{3,6})(?!\d)/)?.slice(1).join('').toUpperCase() : ''))
          .find(Boolean) || '';
        const categories = Array.isArray(c?.settings?.discussion?.categories)
          ? c.settings.discussion.categories.map((cat) => cat?.name).filter(Boolean).slice(0, 25)
          : [];
        return {
          id: String(c.id),
          name: String(c.name).trim().slice(0, 160),
          code: codeMatch,
          host,
          topics: categories,
        };
      });
  };

  for (const reg of regions) {
    const apiHost = reg ? `${reg}.edstem.org` : 'edstem.org';
    const url = `https://${apiHost}/api/user`;
    const attempts = tokens.length ? [...tokens.map((t) => ({ 'x-token': t })), {}] : [{}];
    for (const authHeaders of attempts) {
      try {
        const res = await fetch(url, {
          credentials: 'include',
          headers: { Accept: 'application/json', ...authHeaders },
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) continue;
        const payload = await res.json().catch(() => null);
        const courses = parseEdPayload(payload, apiHost);
        if (courses.length) {
          const threads = await fetchEdThreadsForCourses(apiHost, authHeaders, courses);
          return { capturedAt, courses, threads };
        }
      } catch {}
    }
  }

  if (Array.isArray(ctx?.domCourses) && ctx.domCourses.length) {
    return { capturedAt, courses: ctx.domCourses, threads: [] };
  }
  return {
    error: 'Could not read Ed courses — open "My Courses" in your signed-in Ed Discussion tab, then click Sync again.',
  };
}

async function cloudRequest(path, body, token) {
  const headers = {
    'Content-Type': 'application/json',
    'X-Study-OS-Client': 'extension',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${CLOUD_API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'omit',
    signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || `Study-OS sync failed (HTTP ${response.status}).`);
    error.needsPair = response.status === 401;
    throw error;
  }
  return result;
}

async function desktopRequest(action, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${DESKTOP}/api/canvas/browser/${action}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      credentials: 'omit',
      signal: AbortSignal.timeout(6_000),
    });
  } catch {
    return null;
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || 'Desktop Study-OS connection expired.');
    error.needsDesktopPair = action === 'snapshot' && response.status === 403;
    throw error;
  }
  return result;
}

// Runs strictly inside the user's already signed-in https://portal.bi.no tab.
// DOM-only reader: captures visible upcoming courses, campus events, official deadlines,
// and authenticated 1-click links to Tidligere eksamensoppgaver (never downloads or re-hosts PDFs).
function collectBiPortal() {
  if (location.origin !== 'https://portal.bi.no') {
    return { error: 'Open your signed-in BI Portal (portal.bi.no) tab first.' };
  }
  const capturedAt = new Date().toISOString();
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const CODE_RE = /(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})\s*[-_]?\s*(\d{3,5})(?!\d)/;
  const isBiHref = (href) => {
    try {
      const u = new URL(href, location.origin);
      const h = u.hostname.toLowerCase();
      return u.protocol === 'https:' && !u.username && !u.password &&
        (h === 'portal.bi.no' || h === 'bi.no' || h === 'www.bi.no' || h === 'canvas.bi.no' || h.endsWith('.bi.no'));
    } catch { return false; }
  };

  const coursesMap = new Map();
  const pastExamLinks = [];
  const seenExamLink = new Set();
  const deadlines = [];
  const seenDead = new Set();
  const events = [];
  const seenEvt = new Set();

  const addCourse = (rawCode, rawName, canvasUrl = '') => {
    const code = String(rawCode || '').replace(/[^A-Za-z0-9ÆØÅæøå]/g, '').toUpperCase();
    if (!code || code.length < 5) return;
    const parts = code.match(/^([A-ZÆØÅ]+)(\d+)$/);
    let name = norm(rawName);
    if (parts) {
      name = name.replace(new RegExp(`^${parts[1]}\\s*[-_]?\\s*${parts[2]}\\s*[:\\-–—]?\\s*`, 'i'), '').trim();
    }
    if (!name || name.toLowerCase() === 'canvas') name = code;
    const cidMatch = String(canvasUrl || '').match(/canvas\.bi\.no\/courses\/(\d{1,12})/);
    const existing = coursesMap.get(code);
    coursesMap.set(code, {
      code,
      name: (existing?.name && existing.name.length > name.length && existing.name !== code) ? existing.name : name.slice(0, 140),
      canvasId: existing?.canvasId || (cidMatch ? cidMatch[1] : ''),
      canvasUrl: existing?.canvasUrl || (cidMatch ? `https://canvas.bi.no/courses/${cidMatch[1]}` : ''),
    });
  };

  // 1. Courses + authenticated past-exam links inside <details> on /eksamen/tidligere-eksamensoppgaver/
  for (const det of document.querySelectorAll('details')) {
    const sum = det.querySelector('summary');
    const sumText = norm(sum?.innerText || sum?.textContent || '');
    const m = sumText.match(CODE_RE);
    if (!m) continue;
    const code = (m[1] + m[2]).toUpperCase();
    const title = norm(sumText.replace(new RegExp(`${m[1]}\\s*[-_]?\\s*${m[2]}`, 'i'), '')) || code;
    addCourse(code, title);

    const links = [...det.querySelectorAll('a[href]')];
    for (const a of links) {
      const href = a.href || '';
      if (!isBiHref(href)) continue;
      const label = norm(a.textContent || '');
      if (!label) continue;
      if (!/\.pdf(\?|$)|eksamen|sensor|oppgave|guide|_EG|_QP/i.test(label + ' ' + href)) continue;
      if (seenExamLink.has(href)) continue;
      seenExamLink.add(href);
      const block = a.closest('li, tr, section, article, div') || det;
      const blockTxt = norm(block.innerText || block.textContent || '');
      const yearMatch = (blockTxt + ' ' + label).match(/\b(20[12]\d)\b/);
      const semMatch = blockTxt.match(/\b(Vår|Høst|Spring|Fall|Autumn)\b/i);
      const isGuide = /sensorveiledning|guide|_EG\b|L\.pdf/i.test(label) ||
        /sensorveiledning/i.test((a.previousElementSibling?.textContent || '') + ' ' + (a.parentElement?.previousElementSibling?.textContent || ''));
      pastExamLinks.push({
        courseCode: code,
        courseName: title.slice(0, 120),
        year: yearMatch ? yearMatch[1] : '',
        semester: semMatch ? semMatch[1] : '',
        kind: isGuide ? 'guide' : 'exam',
        label: label.slice(0, 140),
        url: href.slice(0, 420),
      });
    }
  }

  // 2. Courses from "Dine kurs" cards linking to canvas.bi.no/courses/<id>
  for (const a of document.querySelectorAll('a[href*="canvas.bi.no/courses/"]')) {
    const href = a.href || '';
    if (!isBiHref(href)) continue;
    let card = a.closest('article, li, [class*="card"], [class*="course"], section');
    if (!card) {
      let cur = a.parentElement;
      for (let depth = 0; cur && depth < 4; depth += 1) {
        if (CODE_RE.test(cur.innerText || cur.textContent || '')) { card = cur; break; }
        cur = cur.parentElement;
      }
    }
    if (!card) continue;
    const lines = String(card.innerText || card.textContent || '').split('\n').map(norm).filter((l) => l && l.toLowerCase() !== 'canvas');
    const codeLine = lines.find((l) => CODE_RE.test(l));
    if (!codeLine) continue;
    const m = codeLine.match(CODE_RE);
    const code = (m[1] + m[2]).toUpperCase();
    const titleLine = lines.find((l) => l !== codeLine && !CODE_RE.test(l) && l.length >= 3) ||
      norm(codeLine.replace(new RegExp(`${m[1]}\\s*[-_]?\\s*${m[2]}`, 'i'), '')) || code;
    addCourse(code, titleLine, href);
  }

  // Helper to locate a Portal widget section by its heading text without climbing to <main>/<body>
  const findSectionByHeading = (re) => {
    for (const h of document.querySelectorAll('h1, h2, h3, h4')) {
      const txt = norm(h.textContent);
      if (!re.test(txt)) continue;
      const container = h.closest('section, aside, article, [class*="widget"], [class*="card"]');
      if (container && container.tagName !== 'MAIN' && container.tagName !== 'BODY') return container;
      if (h.parentElement && h.parentElement.tagName !== 'MAIN' && h.parentElement.tagName !== 'BODY') {
        const parentText = norm(h.parentElement.innerText || '');
        if (parentText.length > txt.length + 12) return h.parentElement;
        if (h.parentElement.parentElement && !['MAIN', 'BODY', 'HTML'].includes(h.parentElement.parentElement.tagName)) {
          return h.parentElement.parentElement;
        }
      }
    }
    return null;
  };

  // 3. Official BI Deadlines ("Frister")
  const fristerSec = findSectionByHeading(/^(?:frister|deadlines)$/i);
  if (fristerSec) {
    const DATE_RE = /\b\d{1,2}\.\d{1,2}\b|\b\d{1,2}\.\s*(?:jan|feb|mar|apr|mai|jun|jul|aug|sep|okt|nov|des|may|oct|dec)/i;
    const semanticRows = [...fristerSec.querySelectorAll('a, li, article, [role="listitem"]')];
    const candidates = (semanticRows.length ? semanticRows : [...fristerSec.querySelectorAll('div')]).filter((el) => {
      const t = norm(el.innerText || '');
      return t.length >= 6 && t.length <= 180 && (DATE_RE.test(t) || el.tagName === 'A' || el.tagName === 'LI');
    });
    for (const el of candidates) {
      const lines = String(el.innerText || '').split('\n').map(norm).filter((l) => l && !/^(?:frister|deadlines|vis alle|show all)$/i.test(l));
      if (!lines.length) continue;
      const dateIdx = lines.findIndex((l) => DATE_RE.test(l));
      const dateText = dateIdx >= 0 ? lines[dateIdx] : '';
      const title = lines.find((l, idx) => idx !== dateIdx && l.length >= 4) || (dateIdx < 0 ? lines[0] : '');
      if (!title || title.length < 4) continue;
      const titleKey = title.toLowerCase();
      if (seenDead.has(titleKey)) continue;
      seenDead.add(titleKey);
      const linkEl = el.tagName === 'A' ? el : el.querySelector('a[href]');
      deadlines.push({
        title: title.slice(0, 140),
        dateText: dateText.slice(0, 60),
        url: linkEl && isBiHref(linkEl.href) ? linkEl.href.slice(0, 420) : location.href,
      });
      if (deadlines.length >= 15) break;
    }
  }

  // 4. Campus Events ("Eventer" / "Aktiviteter og events")
  const eventsSec = findSectionByHeading(/^(?:eventer|aktiviteter og events|events|activities)$/i);
  if (eventsSec) {
    const rows = [...eventsSec.querySelectorAll('tr, li, article, a, [class*="event"]')].filter((el) => {
      const t = norm(el.innerText || '');
      return t.length >= 12 && t.length <= 320 && !/^(?:vis alle|show all)$/i.test(t);
    });
    for (const el of rows) {
      const lines = String(el.innerText || '').split('\n').map(norm).filter((l) => l && !/^(?:eventer|aktiviteter og events|vis alle|show all)$/i.test(l));
      if (lines.length < 2) continue;
      const linkEl = el.tagName === 'A' ? el : el.querySelector('a[href]');
      const locLine = lines.find((l) => /^(?:sted|location|place):/i.test(l) || /\bBI\s*-\s*campus/i.test(l)) || '';
      const dateLine = lines.find((l) => /\d{1,2}:\d{2}|\b\d{1,2}\.\d{1,2}\b|\b(?:man|tir|ons|tor|fre|lør|søn|mon|tue|wed|thu|fri|sat|sun)\b/i.test(l)) || '';
      const childLinkTitle = el.tagName !== 'A' && linkEl ? norm(linkEl.textContent || '') : '';
      const titleLine = (childLinkTitle && childLinkTitle.length >= 4 && !/^\d{1,2}\.\d{1,2}\b/.test(childLinkTitle))
        ? childLinkTitle
        : (lines.find((l) => l !== locLine && l !== dateLine && l.length >= 4 && !/^\d{1,2}$/.test(l) && !/^(?:jan|feb|mar|apr|mai|jun|jul|aug|sep|okt|nov|des|may|oct|dec)$/i.test(l)) || '');
      if (!titleLine || titleLine.length < 4 || /^(?:vis alle|show all|eventer)$/i.test(titleLine)) continue;
      const key = `${titleLine.toLowerCase()}|${dateLine.toLowerCase()}`;
      if (seenEvt.has(key)) continue;
      seenEvt.add(key);
      events.push({
        title: titleLine.slice(0, 140),
        dateText: dateLine.slice(0, 80),
        location: locLine.replace(/^(?:sted|location|place):\s*/i, '').slice(0, 120),
        url: linkEl && isBiHref(linkEl.href) ? linkEl.href.slice(0, 420) : location.href,
      });
      if (events.length >= 20) break;
    }
  }

  const courses = [...coursesMap.values()];
  if (!courses.length && !deadlines.length && !events.length && !pastExamLinks.length) {
    return { error: 'Open BI Portal Home (Dine kurs / Eventer) or Tidligere eksamensoppgaver while signed in, then click Sync.' };
  }
  return {
    capturedAt,
    pagePath: location.pathname,
    school: 'BI Oslo',
    portalOrigin: location.origin,
    courses,
    deadlines,
    events,
    pastExamLinks,
  };
}

// Universal Norwegian Studentweb DOM reader (Sikt/FS: fsweb.no/studentweb & studentweb.uio.no).
// Runs strictly inside the user's already signed-in tab; reads active courses, exam dates/rooms,
// exam platform badges (WISEflow/Inspera), and optional private grades without copying Feide/ID-porten tokens.
function collectStudentweb() {
  const host = location.hostname.toLowerCase();
  if (host !== 'fsweb.no' && host !== 'studentweb.uio.no') {
    return { error: 'Open your signed-in Studentweb (fsweb.no/studentweb) tab first.' };
  }
  const capturedAt = new Date().toISOString();
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const bodyText = norm(document.body?.innerText || '');
  if (/velg\s+institusjon|choose\s+institution|logg\s+inn\s+med\s+feide|sign\s+in\s+with\s+feide/i.test(bodyText)
    && !/(?:aktive\s+emner|resultater|vurderinger|studieplan|active\s+courses|results|assessments)/i.test(bodyText)) {
    return { error: 'Sign in to Studentweb (Feide/ID-porten) and open Aktive emner or Resultater, then click Sync.' };
  }

  // Detect Norwegian university from Studentweb header/title/host
  const headerTxt = norm((document.title || '') + ' ' + (document.querySelector('header, .inst-name, .institution, #header, h1')?.innerText || '') + ' ' + bodyText.slice(0, 600));
  const SCHOOL_RULES = [
    [/\bUiO\b|Universitetet i Oslo/i, 'UiO'],
    [/\bNTNU\b|teknisk-naturvitenskapelige/i, 'NTNU'],
    [/\bUiB\b|Universitetet i Bergen/i, 'UiB'],
    [/\bUiA\b|Universitetet i Agder/i, 'UiA'],
    [/\bNHH\b|Norges Handelshøyskole|Norwegian School of Economics/i, 'NHH'],
    [/OsloMet|storbyuniversitetet/i, 'OsloMet'],
    [/\bUiT\b|Arktiske Universitet|Arctic University/i, 'UiT'],
    [/\bNMBU\b|miljø- og biovitenskap/i, 'NMBU'],
    [/\bUiS\b|Universitetet i Stavanger/i, 'UiS'],
    [/\bUSN\b|Sørøst-Norge|South-Eastern Norway/i, 'USN'],
    [/\bHVL\b|Høgskulen på Vestlandet|Western Norway University/i, 'HVL'],
    [/Kristiania/i, 'Kristiania'],
    [/Nord universitet|Nord University/i, 'Nord'],
    [/Innlandet|Inland Norway|\bINN\b/i, 'INN'],
    [/Østfold|\bHiØ\b/i, 'HiØ'],
    [/\bMF\b|vitenskapelig høyskole/i, 'MF'],
    [/\bVID\b/i, 'VID'],
    [/\bAHO\b|Arkitektur- og designhøgskolen/i, 'AHO'],
    [/\bNIH\b|Idrettshøgskole/i, 'NIH'],
    [/\bKHiO\b|Kunsthøgskolen/i, 'KHiO'],
  ];
  let school = host === 'studentweb.uio.no' ? 'UiO' : '';
  for (const [re, label] of SCHOOL_RULES) {
    if (re.test(headerTxt)) { school = label; break; }
  }

  const CODE_RE = /\b([A-ZÆØÅ]{2,6})\s*[-]?\s*(\d{3,5}[A-Z]?)\b/;
  const DATE_RE = /\b(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}\.\s*(?:jan|feb|mar|apr|mai|jun|jul|aug|sep|okt|nov|des|may|oct|dec)[a-z]*\s*\d{2,4}?)\b/i;
  const GRADE_RE = /\b([A-F]|Bestått|Ikke bestått|Passed|Failed|Godkjent)\b/;

  const coursesMap = new Map();
  const deadlines = [];
  const seenDead = new Set();
  const examLogistics = [];
  const seenLog = new Set();
  const TIME_RE = /\b(\d{1,2}[:.]\d{2}\s*[-–—]\s*\d{1,2}[:.]\d{2}|\bkl\.?\s*\d{1,2}[:.]\d{2}|\d{1,2}:\d{2})\b/i;
  const LOC_RE = /(?:sted|rom|sal|bygg|lokale|eksamenssted|eksamenslokale|campus|location|room|hall|venue|building)\s*[: ]+\s*([^\n|;,]{2,90})/i;
  const SEAT_RE = /(?:plass(?:nr)?|bord|pult|sete|seat(?:\s*(?:no|#|number))?|desk|table)\s*[:# ]+\s*([A-Za-z0-9ÆØÅæøå._ -]{1,36})/i;
  const CAND_RE = /(?:kandidat(?:nr|nummer)|candidate(?:\s*(?:no|number|id|#))?)\s*[:# ]+\s*([A-Za-z0-9-]{2,24})/i;

  const rows = [...document.querySelectorAll('table tr, .ui-datatable tr, .panel, [class*="emne"], [class*="course"], [class*="vurdering"], [class*="resultat"], li')];
  for (const row of rows) {
    const txt = norm(row.innerText || '');
    if (txt.length < 6 || txt.length > 520) continue;
    const m = txt.match(CODE_RE);
    if (!m) continue;
    const code = (m[1] + m[2]).toUpperCase();
    if (/^(?:FS|ID|NO|KL|ST|SP|ECTS)\d+$/.test(code)) continue;

    // Extract clean title from cells or sibling text
    const cells = [...row.querySelectorAll('td, th, span, a, strong, h2, h3, h4')].map((el) => norm(el.textContent)).filter(Boolean);
    const titleCell = cells.find((c) => c.length >= 4 && c.length <= 120 && !CODE_RE.test(c) && !/^(?:[A-F]|\d{1,2}[.,]\d|\d{1,2}\.\d{1,2}\.\d{2,4}|Bestått|Passed|WISEflow|Inspera|Vår|Høst|Spring|Autumn)$/i.test(c));
    const fallbackTitle = norm(txt.replace(m[0], '').split(/\b(?:\d{1,2}\.\d{1,2}\.\d{2,4}|WISEflow|Inspera|Studiepoeng|ECTS|Karakter|Grade)\b/i)[0]).slice(0, 120);
    const name = titleCell || fallbackTitle || code;
    const examPlatform = /\bwiseflow\b/i.test(txt) ? 'WISEflow' : /\binspera\b/i.test(txt) ? 'Inspera' : '';
    const isResultRow = /(?:karakter|grade|resultat|bestått|passed|studiepoeng|ects)/i.test(txt) || /resultat/i.test(location.pathname);
    const gradeMatch = isResultRow ? cells.find((c) => /^(?:[A-F]|Bestått|Ikke bestått|Passed|Failed)$/i.test(c)) || (txt.match(/(?:karakter|grade)\s*[: ]+\s*([A-F]|Bestått|Passed)/i)?.[1] || '') : '';

    const prev = coursesMap.get(code);
    coursesMap.set(code, {
      code,
      name: (prev?.name && prev.name.length > name.length && prev.name !== code) ? prev.name : name,
      portalExamUrl: location.href.slice(0, 420),
      ...(examPlatform || prev?.examPlatform ? { examPlatform: examPlatform || prev?.examPlatform } : {}),
      ...(gradeMatch || prev?.grade ? { grade: gradeMatch || prev?.grade } : {}),
    });

    // Extract upcoming exam date/time/room/seat as private deadline + examLogistics
    const dm = txt.match(DATE_RE);
    const locM = txt.match(LOC_RE);
    const seatM = txt.match(SEAT_RE);
    const candM = txt.match(CAND_RE);
    const timeM = txt.match(TIME_RE);
    if (dm && /(?:eksamen|vurdering|prøve|exam|assessment|skoleeksamen|hjemmeeksamen|mappe|muntlig|wiseflow|inspera)/i.test(txt)) {
      const dateText = dm[1];
      const key = `${code}|${dateText}`;
      if (!seenDead.has(key)) {
        seenDead.add(key);
        const platTag = examPlatform ? ` (${examPlatform})` : '';
        deadlines.push({
          title: `${code} Eksamen${platTag} · ${name}`.slice(0, 140),
          dateText: dateText.slice(0, 60),
          url: location.href.slice(0, 420),
        });
      }
    }
    if ((locM || seatM || candM || (dm && timeM)) && !seenLog.has(code)) {
      seenLog.add(code);
      examLogistics.push({
        courseCode: code,
        title: name.slice(0, 120),
        platform: examPlatform || 'Studentweb',
        dateText: dm ? dm[1].slice(0, 60) : '',
        timeText: timeM ? norm(timeM[1]).slice(0, 40) : '',
        location: locM ? norm(locM[1]).slice(0, 110) : '',
        seat: seatM ? norm(seatM[1]).slice(0, 40) : '',
        candidateNo: candM ? norm(candM[1]).slice(0, 28) : '',
        url: location.href.slice(0, 420),
        syncedAt: capturedAt,
      });
    }
    if (coursesMap.size >= 40) break;
  }

  const courses = [...coursesMap.values()];
  if (!courses.length && !deadlines.length && !examLogistics.length) {
    return { error: 'Open Studentweb -> Aktive emner (or Resultater / Vurderinger) while signed in, then click Sync.' };
  }
  return {
    capturedAt,
    pagePath: location.pathname,
    school: school || 'Studentweb',
    portalOrigin: location.origin,
    portalLabel: 'Studentweb',
    courses,
    deadlines: deadlines.slice(0, 20),
    events: [],
    pastExamLinks: [],
    examLogistics: examLogistics.slice(0, 15),
  };
}

// Universal WISEflow (europe.wiseflow.net) & Inspera (*.inspera.no) DOM reader.
// Captures upcoming/completed exam titles, course codes, exam platform/format clues (FLOWlock/FLOWmulti/Inspera),
// and authenticated review links to the student's own completed exam archive (zero PDF downloads).
function collectExamPortal() {
  const host = location.hostname.toLowerCase();
  const isWiseflow = host === 'europe.wiseflow.net' || /^[a-z0-9-]+\.wiseflow\.net$/i.test(host);
  const isInspera = host === 'inspera.oslomet.no' || /^[a-z0-9-]+\.inspera\.no$/i.test(host);
  if (!isWiseflow && !isInspera) {
    return { error: 'Open your signed-in WISEflow (europe.wiseflow.net) or Inspera (*.inspera.no) tab first.' };
  }
  const capturedAt = new Date().toISOString();
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const platformName = isWiseflow ? 'WISEflow' : 'Inspera';
  const CODE_RE = /\b([A-ZÆØÅ]{2,6})\s*[-]?\s*(\d{3,5}[A-Z]?)\b/;
  const DATE_RE = /\b(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}\s+(?:jan|feb|mar|apr|mai|jun|jul|aug|sep|okt|nov|des|may|oct|dec)[a-z]*\s+\d{4})\b/i;

  // Infer school from Inspera subdomain when possible (e.g. uio.inspera.no -> UiO)
  const SUB_SCHOOL = {
    uio: 'UiO', ntnu: 'NTNU', uib: 'UiB', uia: 'UiA', nhh: 'NHH', oslomet: 'OsloMet',
    uit: 'UiT', nmbu: 'NMBU', uis: 'UiS', usn: 'USN', hvl: 'HVL', nord: 'Nord',
    inn: 'INN', hiof: 'HiØ', bi: 'BI Oslo', kristiania: 'Kristiania',
  };
  let school = '';
  if (isInspera) {
    const sub = host === 'inspera.oslomet.no' ? 'oslomet' : host.split('.')[0];
    if (Object.hasOwn(SUB_SCHOOL, sub)) school = SUB_SCHOOL[sub];
  }

  const coursesMap = new Map();
  const deadlines = [];
  const pastExamLinks = [];
  const examLogistics = [];
  const seenDead = new Set();
  const seenLink = new Set();
  const seenLog = new Set();

  const TIME_RE = /\b(\d{1,2}[:.]\d{2}\s*[-–—]\s*\d{1,2}[:.]\d{2}|\bkl\.?\s*\d{1,2}[:.]\d{2}|\d{1,2}:\d{2})\b/i;
  const LOC_RE = /(?:location|venue|room|hall|building|campus|sted|rom|sal|bygg|lokale|eksamenssted|eksamenslokale)\s*[: ]+\s*([^\n|;]{2,110})/i;
  const VENUE_FALLBACK_RE = /\b((?:Silurveien|Nydalen|Sluppen|Gløshaugen|Dragvoll|Blindern|Pilestredet|Kronstad|Gimlemoen|Ullandhaug|Aud(?:itorium)?\.?\s*[A-Z0-9-]+|Sal\s+[A-Z0-9-]+|Rom\s+[A-Z0-9-]+)[^\n|;]{0,60})/i;
  const SEAT_RE = /(?:seat(?:\s*(?:no|#|number))?|desk|table|place|plass(?:nr)?|bord|pult|sete)\s*[:# ]+\s*([A-Za-z0-9ÆØÅæøå._ -]{1,36})/i;
  const CAND_RE = /(?:candidate(?:\s*(?:no|number|id|#))?|kandidat(?:nr|nummer))\s*[:# ]+\s*([A-Za-z0-9-]{2,24})/i;
  const AIDS_RE = /(?:allowed\s+aids|aids|hjelpemidler|tillatte\s+hjelpemidler)\s*[: ]+\s*([^\n|;]{2,100})/i;

  const extractLogisticsFromText = (rawText, fallbackCode, fallbackTitle, fallbackFlow, href) => {
    const raw = String(rawText || '');
    const t = norm(raw);
    const m = t.match(CODE_RE);
    const code = fallbackCode || (m ? (m[1] + m[2]).toUpperCase() : '');
    if (!code) return null;
    const locM = raw.match(LOC_RE) || t.match(VENUE_FALLBACK_RE);
    const seatM = raw.match(SEAT_RE);
    const candM = raw.match(CAND_RE);
    const aidsM = raw.match(AIDS_RE);
    const dm = t.match(DATE_RE);
    const tm = t.match(TIME_RE);
    const flowM = t.match(/\b(FLOWlock|FLOWmulti|FLOWassign|FLOWoral|FLOWflo)\b/i);
    if (!locM && !seatM && !candM && !(dm && tm)) return null;
    return {
      courseCode: code,
      title: (fallbackTitle || code).slice(0, 120),
      platform: platformName,
      flowType: (flowM?.[1] || fallbackFlow || '').slice(0, 24),
      dateText: dm ? dm[1].slice(0, 60) : '',
      timeText: tm ? norm(tm[1]).slice(0, 40) : '',
      location: locM ? norm(locM[1]).slice(0, 110) : '',
      seat: seatM ? norm(seatM[1]).slice(0, 40) : '',
      candidateNo: candM ? norm(candM[1]).slice(0, 28) : '',
      aids: aidsM ? norm(aidsM[1]).slice(0, 100) : '',
      url: href,
      syncedAt: capturedAt,
    };
  };

  // 1. Check if the student is currently inside a single WISEflow / Inspera exam detail page!
  const pageRawText = String(document.body?.innerText || '');
  const h1Text = norm(document.querySelector('h1, h2, [class*="flow-title"], [class*="exam-title"]')?.innerText || document.title || '');
  const h1CodeM = (h1Text + ' ' + pageRawText.slice(0, 600)).match(CODE_RE);
  if (h1CodeM) {
    const pageCode = (h1CodeM[1] + h1CodeM[2]).toUpperCase();
    const detailLog = extractLogisticsFromText(pageRawText.slice(0, 6000), pageCode, h1Text || pageCode, '', location.href.slice(0, 420));
    if (detailLog && (detailLog.location || detailLog.seat || detailLog.candidateNo)) {
      seenLog.add(pageCode);
      examLogistics.push(detailLog);
      coursesMap.set(pageCode, {
        code: pageCode,
        name: (h1Text || pageCode).slice(0, 140),
        examPlatform: platformName,
        portalExamUrl: location.href.slice(0, 420),
      });
    }
  }

  // 2. Scan dashboard / flow / archive cards & rows
  const cards = [...document.querySelectorAll('article, tr, [class*="flow"], [class*="test"], [class*="exam"], [class*="card"], [role="row"], li')];
  for (const el of cards) {
    const rawElText = String(el.innerText || '');
    const txt = norm(rawElText);
    if (txt.length < 8 || txt.length > 620) continue;
    const m = txt.match(CODE_RE);
    if (!m) continue;
    const code = (m[1] + m[2]).toUpperCase();
    const lines = rawElText.split('\n').map(norm).filter(Boolean);
    const titleLine = lines.find((l) => l.length >= 4 && !/^(?:FLOW\w+|open|closed|archived|completed|submitted|aktiv|fullført|levert)$/i.test(l)) || code;
    const flowType = (txt.match(/\b(FLOWlock|FLOWmulti|FLOWassign|FLOWoral|FLOWflo)\b/i)?.[1] || '');
    const isArchive = /(?:archive|arkiv|tidligere|completed|levert|sensur|graded|feedback|begrunnelse)/i.test(txt + ' ' + location.pathname);
    const linkEl = el.tagName === 'A' ? el : el.querySelector('a[href]');
    const href = (linkEl?.href && linkEl.href.startsWith(location.origin)) ? linkEl.href.slice(0, 420) : location.href.slice(0, 420);

    if (!coursesMap.has(code)) {
      coursesMap.set(code, {
        code,
        name: titleLine.slice(0, 140),
        examPlatform: platformName,
        portalExamUrl: href,
      });
    }
    if (!isArchive && !seenLog.has(code)) {
      const cardLog = extractLogisticsFromText(rawElText, code, titleLine, flowType, href);
      if (cardLog) {
        seenLog.add(code);
        examLogistics.push(cardLog);
      }
    }
    const dm = txt.match(DATE_RE);
    if (dm && !isArchive) {
      const k = `${code}|${dm[1]}`;
      if (!seenDead.has(k)) {
        seenDead.add(k);
        deadlines.push({
          title: `${code} (${platformName}${flowType ? ` · ${flowType}` : ''}) · ${titleLine}`.slice(0, 140),
          dateText: dm[1].slice(0, 60),
          url: href,
        });
      }
    }
    if (isArchive && href !== `${location.origin}/`) {
      const lkKey = `${code}|${href}`;
      if (!seenLink.has(lkKey)) {
        seenLink.add(lkKey);
        const yearM = txt.match(/\b(20[12]\d)\b/);
        pastExamLinks.push({
          courseCode: code,
          courseName: titleLine.slice(0, 120),
          year: yearM ? yearM[1] : '',
          semester: '',
          kind: 'exam',
          label: `${platformName}: ${titleLine}`.slice(0, 140),
          url: href,
        });
      }
    }
    if (coursesMap.size >= 40) break;
  }

  const courses = [...coursesMap.values()];
  if (!courses.length && !deadlines.length && !pastExamLinks.length && !examLogistics.length) {
    return { error: `Open your signed-in ${platformName} dashboard or exam detail page, then click Sync.` };
  }
  return {
    capturedAt,
    pagePath: location.pathname,
    school,
    portalOrigin: location.origin,
    portalLabel: platformName,
    courses,
    deadlines: deadlines.slice(0, 20),
    events: [],
    pastExamLinks: pastExamLinks.slice(0, 40),
    examLogistics: examLogistics.slice(0, 15),
  };
}

// Self-contained read-only WISEflow extractor injected into the user's already signed-in
// https://*.wiseflow.net/* tab (zero credentials/passwords touched; same-origin read-only only).
// Extracts upcoming/enrolled exams from /participant/ overview + /participant/display.php?id=<id>
// embedded flow JSON ("rooms", "title", "subtitle", "startDate", "endDate", "FlowLockBrowser", "gradeType"),
// with structured same-origin JSON + DOM card fallback for any WISEflow layout.
async function collectWiseflowLogistics() {
  const host = location.hostname.toLowerCase();
  if (location.protocol !== 'https:' || (host !== 'europe.wiseflow.net' && !/^[a-z0-9-]+\.wiseflow\.net$/i.test(host))) {
    return { ok: false, error: 'Open your signed-in WISEflow (europe.wiseflow.net) tab first.', loginUrl: 'https://europe.wiseflow.net/' };
  }

  const capturedAt = new Date().toISOString();
  const origin = location.origin;
  const norm = (s) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  const bodyText = norm(document.body?.innerText || '');

  // Detect signed-out / institution-picker / Feide SSO pages without touching any inputs or credentials
  const hasFlowLinksOnDom = Boolean(document.querySelector('a[href*="display.php?id="], a[href*="/participant/flow/"]'));
  const isDisplayPage = /\/display\.php$/i.test(location.pathname) && /[?&]id=\d+/i.test(location.search);
  if (
    !hasFlowLinksOnDom &&
    !isDisplayPage &&
    (
      /\/(?:login|sso|feide|saml|auth)\b/i.test(location.pathname) ||
      (/(?:choose\s+(?:your\s+)?institution|select\s+(?:your\s+)?institution|velg\s+institusjon|log\s+in\s+with\s+feide|logg\s+inn\s+med\s+feide|sign\s+in\s+to\s+wiseflow)/i.test(bodyText) &&
        !/(?:enrolled\s+on\s+flow|active\s+flows|upcoming\s+flows|aktuelle\s+flows|kommende\s+prøver)/i.test(bodyText))
    )
  ) {
    return {
      ok: false,
      needsLogin: true,
      loginUrl: `${origin}/`,
      error: 'Sign in to WISEflow via Feide in your open tab, then click Pull again.',
    };
  }

  const BI_ASSESSMENT_PREFIXES = new Set([
    'EXC', 'EBA', 'BØK', 'BOK', 'GRA', 'MET', 'SBM', 'BIE', 'ELE', 'MRK', 'LED', 'FIN',
    'JUR', 'ORG', 'INT', 'QTM', 'REG', 'REV', 'SKT', 'VØA', 'EIE', 'ADM', 'BUS', 'DIG',
    'ENT', 'HRM', 'LOG', 'MAC', 'MIC', 'OPS', 'PRM', 'PUB', 'REA', 'SHI', 'STA', 'STR', 'SUS',
  ]);
  const SKIP_CODE_PREFIXES = new Set([
    'FLOW', 'ROOM', 'HALL', 'DESK', 'SEAT', 'SETE', 'BORD', 'PULT', 'PLASS', 'CAND', 'KAND',
    'AUD', 'SAL', 'ROM', 'ID', 'FS', 'NO', 'KL', 'ST', 'SP', 'ECTS', 'PDF', 'HTTP', 'HTTPS',
    'HTML', 'PHP', 'UTF', 'JSON', 'DATE', 'TIME', 'START', 'END', 'CODE',
  ]);

  function extractCodeAndCleanTitle(rawTitle, rawFallback = '', buildingHint = '') {
    const codeRe = /(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})(\s*[-_]\s*|\s?)(\d{3,5}[A-Za-z]?)(?![A-Za-z0-9ÆØÅæøå])/g;
    const isBiBuilding = /handelshøyskolen\s+bi|\bbi\s+(?:i\s+oslo|norwegian|oslo|bergen|stavanger|trondheim)\b/i.test(buildingHint || '');
    let courseCode = '';
    let assessmentCode = '';
    let matchedRaw = '';

    for (const src of [rawTitle, rawFallback]) {
      const str = norm(src);
      if (!str) continue;
      codeRe.lastIndex = 0;
      let m;
      while ((m = codeRe.exec(str)) !== null) {
        const pfx = m[1].toUpperCase();
        const sep = m[2] || '';
        const digits = m[3].toUpperCase();
        if (SKIP_CODE_PREFIXES.has(pfx)) continue;
        // Skip room codes like W1-B6Y-160 if prefix contains digits or is 2-char building prefix followed by hyphenated hall
        if (pfx.length === 3 && /^\d{5}$/.test(digits) && (BI_ASSESSMENT_PREFIXES.has(pfx) || isBiBuilding)) {
          assessmentCode = `${pfx} ${digits}`;
          courseCode = `${pfx} ${digits.slice(0, 4)}`;
        } else if (sep.includes('-')) {
          courseCode = `${pfx}-${digits}`;
        } else if (pfx.length === 3 && /^\d{4}$/.test(digits)) {
          courseCode = `${pfx} ${digits}`;
        } else {
          courseCode = `${pfx}${digits}`;
        }
        matchedRaw = m[0].replace(/^[^A-Za-z0-9ÆØÅæøå]+/, '');
        break;
      }
      if (courseCode) break;
    }

    let title = norm(rawTitle);
    if (title && matchedRaw) {
      const escaped = matchedRaw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const stripped = norm(title.replace(new RegExp(`^${escaped}\\s*[:\\-–—]?\\s*`, 'i'), ''));
      if (stripped.length >= 2) title = stripped;
    }
    return { courseCode, assessmentCode, title: title.slice(0, 120) };
  }

  function formatOsloFromUnix(rawTs) {
    const n = Number(rawTs);
    if (!Number.isFinite(n) || n <= 0) return null;
    const ms = n < 1e11 ? n * 1000 : n;
    if (ms < Date.UTC(2015, 0, 1) || ms > Date.UTC(2040, 0, 1)) return null;
    const d = new Date(ms);
    try {
      const examDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo' }).format(d);
      const time = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Oslo',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(d);
      return { examDate, time, ms };
    } catch {
      const pad = (x) => String(x).padStart(2, '0');
      return {
        examDate: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
        ms,
      };
    }
  }

  function parseHumanDateTime(str) {
    const s = norm(str);
    if (!s) return null;
    const pad = (x) => String(x).padStart(2, '0');
    // ISO YYYY-MM-DD (optional HH:MM)
    let m = s.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2})[:.](\d{2}))?\b/);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      const hh = m[4] !== undefined ? pad(Number(m[4])) : '';
      const mm = m[5] !== undefined ? pad(Number(m[5])) : '';
      const examDate = `${y}-${pad(mo)}-${pad(d)}`;
      const ms = Date.parse(`${examDate}T${hh || '09'}:${mm || '00'}:00Z`);
      return { examDate, time: hh ? `${hh}:${mm}` : '', ms: Number.isFinite(ms) ? ms : 0 };
    }
    // European D/M/YYYY or DD.MM.YYYY (optional HH:MM) — matches WISEflow "8/12/2026 09:00" & "14/12/2026 14:00"
    m = s.match(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})(?:[\s,]+(?:kl\.?\s*)?(\d{1,2})[:.](\d{2}))?\b/i);
    if (m) {
      let d = Number(m[1]), mo = Number(m[2]);
      const y = Number(m[3]);
      if (mo > 12 && d <= 12) { const tmp = d; d = mo; mo = tmp; }
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        const hh = m[4] !== undefined ? pad(Number(m[4])) : '';
        const mm = m[5] !== undefined ? pad(Number(m[5])) : '';
        const examDate = `${y}-${pad(mo)}-${pad(d)}`;
        const ms = Date.parse(`${examDate}T${hh || '09'}:${mm || '00'}:00Z`);
        return { examDate, time: hh ? `${hh}:${mm}` : '', ms: Number.isFinite(ms) ? ms : 0 };
      }
    }
    // Named month e.g. "8 Dec 2026 09:00" / "14. desember 2026 14:00"
    const months = {
      jan: 1, feb: 2, mar: 3, apr: 4, mai: 5, may: 5, jun: 6,
      jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12,
    };
    m = s.match(/\b(\d{1,2})\.?\s+(jan|feb|mar|apr|mai|may|jun|jul|aug|sep|okt|oct|nov|des|dec)[a-z]*\s+(20\d{2})(?:[\s,]+(?:kl\.?\s*)?(\d{1,2})[:.](\d{2}))?\b/i);
    if (m) {
      const d = Number(m[1]), mo = months[m[2].toLowerCase().slice(0, 3)], y = Number(m[3]);
      if (mo && d >= 1 && d <= 31) {
        const hh = m[4] !== undefined ? pad(Number(m[4])) : '';
        const mm = m[5] !== undefined ? pad(Number(m[5])) : '';
        const examDate = `${y}-${pad(mo)}-${pad(d)}`;
        const ms = Date.parse(`${examDate}T${hh || '09'}:${mm || '00'}:00Z`);
        return { examDate, time: hh ? `${hh}:${mm}` : '', ms: Number.isFinite(ms) ? ms : 0 };
      }
    }
    return null;
  }

  function decodeJsonStringLiteral(raw) {
    if (typeof raw !== 'string') return '';
    try {
      return JSON.parse(`"${raw}"`);
    } catch {
      return raw.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
  }

  function extractBalancedSegment(str, startIdx, openCh, closeCh, maxLen = 45000) {
    if (startIdx < 0 || startIdx >= str.length || str[startIdx] !== openCh) return '';
    let depth = 0;
    let inStr = false;
    let escaped = false;
    const end = Math.min(str.length, startIdx + maxLen);
    for (let i = startIdx; i < end; i += 1) {
      const ch = str[i];
      if (inStr) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inStr = false;
        }
        continue;
      }
      if (ch === '"') {
        inStr = true;
      } else if (ch === openCh) {
        depth += 1;
      } else if (ch === closeCh) {
        depth -= 1;
        if (depth === 0) return str.slice(startIdx, i + 1);
      }
    }
    return '';
  }

  function findEnclosingJsonObject(src, anchorIdx) {
    if (anchorIdx < 0) return null;
    const scanStart = Math.max(0, anchorIdx - 60000);
    const candidates = [];
    for (let i = anchorIdx - 1; i >= scanStart; i -= 1) {
      if (src[i] !== '{') continue;
      const prev = i > 0 ? src[i - 1] : '';
      if (!prev || /[\s=([:,>]/.test(prev)) {
        candidates.push(i);
        if (candidates.length >= 40) break;
      }
    }
    let fallbackObj = null;
    for (const start of candidates) {
      const seg = extractBalancedSegment(src, start, '{', '}', 180000);
      if (!seg || start + seg.length <= anchorIdx) continue;
      try {
        const obj = JSON.parse(seg);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          if ((obj.title || obj.startDate || obj.endDate) && (obj.rooms || obj.FlowLockBrowser !== undefined || obj.subtitle !== undefined)) {
            return obj;
          }
          if (!fallbackObj && (obj.title || obj.rooms || obj.startDate || obj.endDate)) {
            fallbackObj = obj;
          }
        }
      } catch {}
    }
    return fallbackObj;
  }

  const SEAT_RE = /(?:seat(?:\s*(?:no\.?|number|#|nr\.?))?|desk(?:\s*(?:no\.?|#))?|table(?:\s*(?:no\.?|#))?|placement|plass(?:nr\.?|nummer)?|bord(?:nr\.?)?|pult(?:nr\.?)?|sete)\s*(?:[:#][ \t]*|[ \t]*\n[ \t]*|[ \t]+#?)([A-Za-z0-9ÆØÅæøå._-]{1,24}(?:[ \t]+[A-Za-z0-9ÆØÅæøå._-]{1,10})?)/i;
  const CAND_RE = /(?:candidate(?:\s*(?:no\.?|number|id|#))?|exam(?:\s*number)?|kandidat(?:nr\.?|nummer)?)\s*(?:[:#][ \t]*|[ \t]*\n[ \t]*|[ \t]+#?)([A-Za-z0-9-]{2,24})/i;
  const AIDS_RE = /(?:allowed\s+aids|permitted\s+aids|tillatte\s+hjelpemidler|hjelpemidler)\s*(?::[ \t]*|[ \t]*\n[ \t]*)([^\n|;]{2,110})/i;
  const ROOM_CODE_FALLBACK_RE = /\b((?:W\d-[A-Z0-9]{2,5}-\d{2,4}(?:\s+[A-Z])?|[A-Z]\d-\d{3}(?:\s*[A-Z])?|Aud(?:itorium)?\.?\s*[A-Z0-9-]+|Sal\s+[A-Z0-9-]+|Hall\s+[A-Z0-9-]+|Rom\s+[A-Z0-9-]+|Room\s+[A-Z0-9-]+|C[1-9]\b|B[1-9]-\d{2,3}|A[1-9]-\d{2,3}))/i;
  const BUILDING_FALLBACK_RE = /\b((?:Handelshøyskolen\s+BI[^\n|;]{0,55}|Campus\s+Nydalen|Silurveien(?:\s+\d+)?|Nydalen|Sluppen(?:vegen)?|Gløshaugen|Dragvoll|Blindern|Pilestredet|Kronstad|Gimlemoen|Ullandhaug)[^\n|;]{0,40})/i;

  function cleanSeatValue(raw) {
    const val = norm(raw).split(/\s*(?:\||;|·|,|\b(?:candidate|kandidat|room|building|location|start|end|status|aids)\b)/i)[0].trim().slice(0, 40);
    if (!val || /^(?:no|number|nr|id|none|null|n\/a|tba|unknown|not\s+assigned)$/i.test(val)) return '';
    return val;
  }

  function buildLogisticsRecord(fields) {
    const room = norm(fields.room || '').slice(0, 64);
    const building = norm(fields.building || '').slice(0, 90);
    const location = norm(fields.location || [room, building].filter(Boolean).join(' · ')).slice(0, 120);
    const seat = cleanSeatValue(fields.seat || '');
    const candidateNo = norm(fields.candidateNo || '').slice(0, 28);
    const aids = norm(fields.aids || '').slice(0, 120);
    const examDate = norm(fields.examDate || '').slice(0, 20);
    const startTime = norm(fields.startTime || '').slice(0, 10);
    const endTime = norm(fields.endTime || '').slice(0, 10);
    const timeText = norm(fields.timeText || (startTime && endTime ? `${startTime}–${endTime}` : startTime)).slice(0, 40);
    const dateText = norm(fields.dateText || examDate).slice(0, 60);
    const { courseCode, assessmentCode, title } = extractCodeAndCleanTitle(
      fields.rawTitle || fields.title || '',
      fields.subtitle || '',
      building || location
    );
    const finalTitle = title || courseCode;
    if (!courseCode && !finalTitle) return null;
    if (!location && !seat && !candidateNo && !dateText && !timeText) return null;

    const lockdownBrowser = Boolean(fields.lockdownBrowser);
    let flowType = norm(fields.flowType || '').slice(0, 24);
    if (!flowType) {
      const ftM = `${fields.rawTitle || ''} ${fields.subtitle || ''}`.match(/\b(FLOWlock|FLOWmulti|FLOWassign|FLOWoral|FLOWflo)\b/i);
      if (ftM) flowType = 'FLOW' + ftM[1].slice(4).toLowerCase();
      else if (lockdownBrowser) flowType = 'FLOWlock';
    }
    const wiseflowUrl = String(fields.wiseflowUrl || location.href || '').slice(0, 420);
    const flowId = norm(String(fields.flowId || '')).slice(0, 40);

    return {
      courseCode,
      ...(assessmentCode ? { assessmentCode } : {}),
      title: finalTitle.slice(0, 120),
      platform: 'WISEflow',
      flowType,
      examDate,
      dateText,
      startTime,
      endTime,
      timeText,
      room,
      building,
      location,
      seat,
      candidateNo,
      aids,
      ...(fields.gradeType ? { gradeType: norm(fields.gradeType).slice(0, 64) } : {}),
      lockdownBrowser,
      flowId,
      wiseflowUrl,
      url: wiseflowUrl,
      source: 'wiseflow-extension',
      verifiedAt: capturedAt,
      syncedAt: capturedAt,
      _startMs: Number(fields.startMs || 0),
      _endMs: Number(fields.endMs || 0),
      _ended: Boolean(fields.isEnded),
    };
  }

  function parseDisplayPageHtml(html, flowUrl, fallbackCard = null) {
    const rawHtml = String(html || '');
    if (!rawHtml) return null;
    const unescaped = rawHtml.includes('"rooms"') || rawHtml.includes('"startDate"')
      ? rawHtml
      : rawHtml.replace(/&quot;/g, '"');

    let flowObj = null;
    let rooms = [];

    // 1. Locate embedded "rooms":[...] array & enclosing JSON object
    const roomsRe = /"rooms"\s*:\s*\[/g;
    let rmMatch;
    while ((rmMatch = roomsRe.exec(unescaped)) !== null) {
      const bracketIdx = unescaped.indexOf('[', rmMatch.index);
      const arrStr = extractBalancedSegment(unescaped, bracketIdx, '[', ']', 25000);
      if (arrStr) {
        try {
          const parsedArr = JSON.parse(arrStr);
          if (Array.isArray(parsedArr)) {
            if (!rooms.length || parsedArr.length > rooms.length) rooms = parsedArr;
            if (!flowObj) flowObj = findEnclosingJsonObject(unescaped, rmMatch.index);
          }
        } catch {}
      }
    }

    // 2. If no enclosing object via "rooms", try anchoring on "startDate":<unix>
    const startDateMatch = unescaped.match(/"startDate"\s*:\s*(\d{9,13})/);
    if (!flowObj && startDateMatch) {
      flowObj = findEnclosingJsonObject(unescaped, startDateMatch.index);
    }

    // 3. Extract scalar fields from enclosing JSON object, or local window around startDate/rooms
    const anchorIdx = Math.max(
      unescaped.indexOf('"rooms"'),
      startDateMatch ? startDateMatch.index : -1
    );
    const localWin = anchorIdx >= 0
      ? unescaped.slice(Math.max(0, anchorIdx - 6000), Math.min(unescaped.length, anchorIdx + 8000))
      : '';
    const pickJsonStr = (key) => {
      if (flowObj && typeof flowObj[key] === 'string' && flowObj[key].trim()) return flowObj[key].trim();
      if (!localWin) return '';
      const m = localWin.match(new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`));
      return m ? decodeJsonStringLiteral(m[1]).trim() : '';
    };
    const pickJsonNum = (key) => {
      if (flowObj && flowObj[key] !== undefined && flowObj[key] !== null && flowObj[key] !== '') {
        const n = Number(flowObj[key]);
        if (Number.isFinite(n)) return n;
      }
      if (!localWin) return null;
      const m = localWin.match(new RegExp(`"${key}"\\s*:\\s*(\\d{1,13})`));
      return m ? Number(m[1]) : null;
    };
    const pickJsonBool = (key) => {
      if (flowObj && flowObj[key] !== undefined && flowObj[key] !== null) {
        return flowObj[key] === true || flowObj[key] === 1 || flowObj[key] === '1';
      }
      if (!localWin) return false;
      const m = localWin.match(new RegExp(`"${key}"\\s*:\\s*(true|false|1|0|"1")`, 'i'));
      return Boolean(m && /^(?:true|1|"1")$/i.test(m[1]));
    };

    if (!rooms.length && Array.isArray(flowObj?.rooms)) {
      rooms = flowObj.rooms;
    }

    // Pull room / building / seat from rooms[]
    let room = '';
    let building = '';
    let seat = '';
    if (rooms.length) {
      const roomNames = [];
      for (const r of rooms.slice(0, 3)) {
        if (!r || typeof r !== 'object') continue;
        const rn = norm(r.identifier || r.name || r.roomName || '');
        if (rn && !roomNames.includes(rn)) roomNames.push(rn);
        if (!building) {
          building = norm([r.building, r.campus].filter(Boolean).join(', '));
        }
        if (!seat) {
          seat = cleanSeatValue(r.seat || r.seatNumber || r.desk || r.table || r.placement || '');
        }
        if (!seat && typeof r.description === 'string' && r.description.trim()) {
          const dm = r.description.match(SEAT_RE);
          if (dm) seat = cleanSeatValue(dm[1]);
        }
      }
      room = roomNames.join(', ');
    }

    // Parse visible text from detail HTML for seat / candidateNo / aids / room fallbacks
    let detailText = '';
    try {
      const spacedHtml = rawHtml
        .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:td|th|tr|div|p|li|dd|dt|section|article|h[1-6])>/gi, '\n');
      const doc = new DOMParser().parseFromString(spacedHtml, 'text/html');
      detailText = String(doc.body?.textContent || '').replace(/\r\n?/g, '\n');
    } catch {}

    if (!seat) {
      seat = cleanSeatValue(
        pickJsonStr('seat') || pickJsonStr('seatNumber') || pickJsonStr('desk') || pickJsonStr('table') || pickJsonStr('placement')
        || (detailText.match(SEAT_RE)?.[1] || '')
      );
    }
    const candidateNo = norm(
      pickJsonStr('candidateNumber') || pickJsonStr('examNumber') || pickJsonStr('anonymizationCode')
      || (detailText.match(CAND_RE)?.[1] || '')
    );
    const aids = norm(
      pickJsonStr('aids') || pickJsonStr('allowedAids') || (detailText.match(AIDS_RE)?.[1] || '')
    );
    if (!room) {
      const rmFb = detailText.match(ROOM_CODE_FALLBACK_RE);
      if (rmFb) room = norm(rmFb[1]);
    }
    if (!building) {
      const bFb = detailText.match(BUILDING_FALLBACK_RE);
      if (bFb) building = norm(bFb[1]);
    }

    const startTs = pickJsonNum('startDate');
    const endTs = pickJsonNum('endDate');
    const startFmt = startTs ? formatOsloFromUnix(startTs) : null;
    const endFmt = endTs ? formatOsloFromUnix(endTs) : null;

    const rawTitle = pickJsonStr('title') || fallbackCard?.rawTitle || '';
    const subtitle = pickJsonStr('subtitle') || fallbackCard?.subtitle || '';
    const lockdownBrowser = pickJsonBool('FlowLockBrowser') || pickJsonBool('flowLockBrowser') || /\bFLOWlock\b/i.test(`${rawTitle} ${subtitle}`);
    const gradeType = pickJsonStr('gradeType');
    const flowType = pickJsonStr('flowType') || pickJsonStr('typeName') || '';
    const flowId = String(
      fallbackCard?.flowId ||
      (flowUrl.match(/[?&]id=(\d+)/i)?.[1] || '') ||
      (flowUrl.match(/\/flow\/(\d+)/i)?.[1] || '') ||
      (pickJsonNum('id') || '')
    );

    const examDate = startFmt?.examDate || fallbackCard?.examDate || '';
    const startTime = startFmt?.time || fallbackCard?.startTime || '';
    const endTime = endFmt?.time || fallbackCard?.endTime || '';
    const startMs = startFmt?.ms || fallbackCard?.startMs || 0;
    const endMs = endFmt?.ms || fallbackCard?.endMs || 0;

    return buildLogisticsRecord({
      rawTitle,
      subtitle,
      room,
      building,
      seat,
      candidateNo,
      aids,
      examDate,
      startTime,
      endTime,
      startMs,
      endMs,
      flowType,
      lockdownBrowser,
      gradeType,
      flowId,
      wiseflowUrl: flowUrl,
      isEnded: fallbackCard?.isEnded || (endMs > 0 && endMs < Date.now() - 24 * 60 * 60 * 1000),
    });
  }

  function extractOverviewFlowCards(rootDoc, baseHref) {
    const cardsById = new Map();
    const anchors = [...rootDoc.querySelectorAll('a[href*="display.php?id="], a[href*="/participant/flow/"]')];
    for (const a of anchors) {
      const rawHref = a.getAttribute('href') || '';
      let absUrl = '';
      try {
        const u = new URL(rawHref, baseHref);
        if (u.origin !== origin) continue;
        absUrl = u.href;
      } catch {
        continue;
      }
      const idM = absUrl.match(/[?&]id=(\d+)/i) || absUrl.match(/\/flow\/(\d+)/i);
      const flowId = idM ? idM[1] : '';
      if (!flowId) continue;

      const anchorText = String(a.innerText || a.textContent || '').replace(/\r\n?/g, '\n');
      const container = anchorText.trim().length >= 24 ? a : (a.closest('article, tr, li, [class*="flow"], [class*="card"], [role="row"]') || a);
      const rawText = String(container.innerText || container.textContent || anchorText).replace(/\r\n?/g, '\n');
      const lines = rawText.split('\n').map(norm).filter(Boolean);
      const flat = norm(rawText);

      const startLineM = rawText.match(/(?:start\s*date|startdato|starttidspunkt|starts?)\s*:?\s*\n?\s*([^\n]{6,40})/i);
      const endLineM = rawText.match(/(?:end\s*date|sluttdato|sluttidspunkt|ends?)\s*:?\s*\n?\s*([^\n]{6,40})/i);
      const statusM = rawText.match(/(?:status)\s*:?\s*\n?\s*([^\n]{2,45})/i);

      const startParsed = startLineM ? parseHumanDateTime(startLineM[1]) : parseHumanDateTime(flat);
      const endParsed = endLineM ? parseHumanDateTime(endLineM[1]) : null;
      const statusText = statusM ? norm(statusM[1]) : '';
      const isEnrolled = /(?:enrolled|påmeldt|open|active|in\s+progress|ready|åpen|aktiv)/i.test(statusText || flat);
      const isEnded = /(?:ended|closed|archived|completed|finished|avsluttet|lukket|arkivert)/i.test(statusText) ||
        (!isEnrolled && /\b(?:ended|closed|archived|avsluttet)\b/i.test(flat));

      const rawTitle = lines.find((l) => l.length >= 4 && !/^(?:start\s*date|end\s*date|status|enrolled|ended|closed)/i.test(l)) || '';
      const subtitle = lines.find((l) => l !== rawTitle && l.length >= 4 && !/^(?:start\s*date|end\s*date|status|\d{1,2}[./-]\d{1,2}[./-]20\d{2})/i.test(l)) || '';

      const existing = cardsById.get(flowId);
      if (!existing || flat.length > (existing._rawLen || 0)) {
        cardsById.set(flowId, {
          flowId,
          url: absUrl,
          rawTitle,
          subtitle,
          examDate: startParsed?.examDate || '',
          startTime: startParsed?.time || '',
          endTime: endParsed?.time || '',
          startMs: startParsed?.ms || 0,
          endMs: endParsed?.ms || 0,
          statusText,
          isEnrolled,
          isEnded,
          _rawLen: flat.length,
        });
      }
    }
    return [...cardsById.values()];
  }

  const resultsByFlowId = new Map();
  const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;

  // Step 1: If already on /participant/display.php?id=<id>, parse current page immediately
  let currentFlowId = '';
  if (isDisplayPage) {
    currentFlowId = location.search.match(/[?&]id=(\d+)/i)?.[1] || '';
    const currentItem = parseDisplayPageHtml(document.documentElement?.outerHTML || '', location.href);
    if (currentItem && (currentItem.flowId || currentFlowId)) {
      resultsByFlowId.set(currentItem.flowId || currentFlowId, currentItem);
    }
  }

  // Step 2: Gather flow links from current page (if overview) AND/OR fetch /participant/
  let flowCards = extractOverviewFlowCards(document, location.href);
  if (!flowCards.length || isDisplayPage) {
    try {
      const ovRes = await fetch(`${origin}/participant/`, {
        credentials: 'include',
        redirect: 'manual',
        signal: AbortSignal.timeout(8_000),
      });
      if (ovRes.ok) {
        const ovHtml = await ovRes.text();
        if (ovHtml && /display\.php\?id=|\/participant\/flow\//i.test(ovHtml)) {
          const ovDoc = new DOMParser().parseFromString(ovHtml, 'text/html');
          const fetchedCards = extractOverviewFlowCards(ovDoc, `${origin}/participant/`);
          if (fetchedCards.length) flowCards = fetchedCards;
        }
      }
    } catch {}
  }

  // Step 3: Prioritize active/upcoming/enrolled flows (skip clearly ended past flows when upcoming exist, cap at 8 fetches)
  if (flowCards.length) {
    const activeUpcoming = flowCards.filter((c) => {
      if (c.isEnded && c.endMs > 0 && c.endMs < cutoffMs) return false;
      if (c.startMs >= cutoffMs || c.endMs >= cutoffMs) return true;
      return c.isEnrolled && !c.isEnded;
    });
    const toFetchPool = activeUpcoming.length ? activeUpcoming : flowCards.filter((c) => !c.isEnded).slice(0, 6);
    toFetchPool.sort((a, b) => {
      if (a.isEnrolled !== b.isEnrolled) return a.isEnrolled ? -1 : 1;
      const aFuture = a.startMs >= cutoffMs ? 1 : 0;
      const bFuture = b.startMs >= cutoffMs ? 1 : 0;
      if (aFuture !== bFuture) return bFuture - aFuture;
      if (a.startMs && b.startMs) return a.startMs - b.startMs;
      return 0;
    });

    const fetchTargets = toFetchPool
      .filter((c) => c.flowId !== currentFlowId)
      .slice(0, 8);

    // Fetch display.php?id=<id> in polite batches of 3 (same-origin cookies only)
    for (let i = 0; i < fetchTargets.length; i += 3) {
      const batch = fetchTargets.slice(i, i + 3);
      await Promise.all(batch.map(async (card) => {
        try {
          const res = await fetch(card.url, {
            credentials: 'include',
            redirect: 'manual',
            signal: AbortSignal.timeout(10_000),
          });
          if (!res.ok) {
            const fbItem = buildLogisticsRecord({ ...card, wiseflowUrl: card.url });
            if (fbItem) resultsByFlowId.set(card.flowId, fbItem);
            return;
          }
          const html = await res.text();
          const parsed = parseDisplayPageHtml(html, card.url, card) || buildLogisticsRecord({ ...card, wiseflowUrl: card.url });
          if (parsed) resultsByFlowId.set(card.flowId, parsed);
        } catch {
          const fbItem = buildLogisticsRecord({ ...card, wiseflowUrl: card.url });
          if (fbItem) resultsByFlowId.set(card.flowId, fbItem);
        }
      }));
    }
  }

  // Step 4: Same-origin JSON overview fallback ONLY if zero display.php flows were discovered
  if (!resultsByFlowId.size) {
    for (const apiPath of ['/api/participant/flows', '/api/v1/participant/flows']) {
      try {
        const res = await fetch(`${origin}${apiPath}`, {
          credentials: 'same-origin',
          redirect: 'manual',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(4_500),
        });
        if (!res.ok || !res.headers.get('Content-Type')?.includes('json')) continue;
        const json = await res.json().catch(() => null);
        const list = Array.isArray(json) ? json : (Array.isArray(json?.data) ? json.data : (Array.isArray(json?.flows) ? json.flows : []));
        for (const f of list.slice(0, 15)) {
          if (!f || typeof f !== 'object') continue;
          const fid = String(f.id || f.flowId || '');
          const startFmt = formatOsloFromUnix(f.startDate || f.start_date || f.participationStart);
          const endFmt = formatOsloFromUnix(f.endDate || f.end_date || f.participationEnd);
          const r0 = Array.isArray(f.rooms) && f.rooms[0] ? f.rooms[0] : null;
          const item = buildLogisticsRecord({
            rawTitle: f.title || f.name || '',
            subtitle: f.subtitle || '',
            room: r0?.identifier || r0?.name || f.room || '',
            building: r0?.building || f.building || '',
            seat: r0?.seat || f.seat || f.desk || '',
            candidateNo: f.candidateNumber || f.examNumber || '',
            examDate: startFmt?.examDate || '',
            startTime: startFmt?.time || '',
            endTime: endFmt?.time || '',
            startMs: startFmt?.ms || 0,
            endMs: endFmt?.ms || 0,
            lockdownBrowser: Boolean(f.FlowLockBrowser || f.flowLockBrowser),
            gradeType: f.gradeType || '',
            flowId: fid,
            wiseflowUrl: fid ? `${origin}/participant/display.php?id=${fid}` : location.href,
          });
          if (item) resultsByFlowId.set(fid || item.courseCode || item.title, item);
        }
        if (resultsByFlowId.size) break;
      } catch {}
    }
  }

  // Step 5: Structured DOM text extraction fallback (handles non-display.php WISEflow layouts)
  if (!resultsByFlowId.size) {
    const domCards = [...document.querySelectorAll('article, tr, [class*="flow"], [class*="exam"], [class*="card"], [role="row"], li')];
    for (const el of domCards) {
      const rawElText = String(el.innerText || '');
      const flat = norm(rawElText);
      if (flat.length < 10 || flat.length > 680) continue;
      if (/(?:ended|closed|archived|avsluttet)\b/i.test(flat) && !/(?:enrolled|påmeldt|upcoming)/i.test(flat)) continue;
      const lines = rawElText.split('\n').map(norm).filter(Boolean);
      const startM = rawElText.match(/(?:start\s*date|startdato|starts?)\s*:?\s*\n?\s*([^\n]{6,40})/i);
      const endM = rawElText.match(/(?:end\s*date|sluttdato|ends?)\s*:?\s*\n?\s*([^\n]{6,40})/i);
      const startParsed = startM ? parseHumanDateTime(startM[1]) : parseHumanDateTime(flat);
      const endParsed = endM ? parseHumanDateTime(endM[1]) : null;
      const roomM = rawElText.match(/(?:room|rom|sal|hall|lokale|eksamensrom)\s*[: ]+\s*([^\n|;]{2,64})/i) || rawElText.match(ROOM_CODE_FALLBACK_RE);
      const buildM = rawElText.match(/(?:building|campus|venue|location|bygg|sted|eksamenssted)\s*[: ]+\s*([^\n|;]{2,90})/i) || rawElText.match(BUILDING_FALLBACK_RE);
      const seatM = rawElText.match(SEAT_RE);
      const candM = rawElText.match(CAND_RE);
      const aidsM = rawElText.match(AIDS_RE);
      const linkEl = el.tagName === 'A' ? el : el.querySelector('a[href]');
      const href = (linkEl?.href && linkEl.href.startsWith(origin)) ? linkEl.href : location.href;
      const idM = href.match(/[?&]id=(\d+)/i) || href.match(/\/flow\/(\d+)/i);
      const item = buildLogisticsRecord({
        rawTitle: lines[0] || '',
        subtitle: lines[1] || '',
        room: roomM ? roomM[1] : '',
        building: buildM ? buildM[1] : '',
        seat: seatM ? seatM[1] : '',
        candidateNo: candM ? candM[1] : '',
        aids: aidsM ? aidsM[1] : '',
        examDate: startParsed?.examDate || '',
        startTime: startParsed?.time || '',
        endTime: endParsed?.time || '',
        startMs: startParsed?.ms || 0,
        endMs: endParsed?.ms || 0,
        flowId: idM ? idM[1] : '',
        wiseflowUrl: href,
      });
      if (item && (item.courseCode || item.room || item.seat)) {
        const key = item.flowId || item.courseCode || item.title;
        if (!resultsByFlowId.has(key)) resultsByFlowId.set(key, item);
      }
      if (resultsByFlowId.size >= 15) break;
    }
  }

  // Deduplicate cleanly by course code (preferring upcoming + richer room/seat info)
  const dedupedByCourse = new Map();
  const richness = (it) =>
    (it._ended ? 0 : 100) +
    (it.room ? 30 : 0) +
    (it.building ? 20 : 0) +
    (it.seat ? 25 : 0) +
    (it.examDate ? 10 : 0) +
    (it.startTime ? 5 : 0) +
    (it.lockdownBrowser ? 3 : 0);

  for (const item of resultsByFlowId.values()) {
    const courseKey = item.courseCode
      ? item.courseCode.replace(/[^A-Z0-9ÆØÅ]/gi, '').toUpperCase()
      : `flow:${item.flowId || item.title.toLowerCase()}`;
    const prev = dedupedByCourse.get(courseKey);
    if (!prev || richness(item) > richness(prev)) {
      dedupedByCourse.set(courseKey, item);
    }
  }

  const items = [...dedupedByCourse.values()]
    .sort((a, b) => {
      if (a._startMs && b._startMs) return a._startMs - b._startMs;
      if (a._startMs) return -1;
      if (b._startMs) return 1;
      return (a.courseCode || a.title).localeCompare(b.courseCode || b.title);
    })
    .slice(0, 15)
    .map(({ _startMs, _endMs, _ended, ...clean }) => clean);

  return {
    ok: true,
    capturedAt,
    origin,
    count: items.length,
    items,
  };
}

function detectSite(urlStr) {
  if (!urlStr) return 'other';
  try {
    const u = new URL(urlStr);
    if (isCanvasOrigin(u.origin)) return 'canvas';
    if (isPortalOrigin(u.origin)) return 'portal';
    if (TIMETABLE_ORIGINS.has(u.origin)) return 'timeedit';
    if (ED_ORIGINS.has(u.origin)) return 'ed';
  } catch {}
  return 'other';
}

async function findOpenStudyTabs() {
  const tabs = await chrome.tabs.query({ url: TARGET_URL_PATTERNS }).catch(() => []);
  const found = { canvas: null, portal: null, timeedit: null, ed: null, wiseflow: null, examPortal: null };
  // Prefer active tab in current window, then most recently accessed / schedule-view timetable tabs
  const sorted = [...tabs].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (a.lastAccessed && b.lastAccessed) return b.lastAccessed - a.lastAccessed;
    return 0;
  });
  for (const tab of sorted) {
    const urlStr = tab.url || '';
    const site = detectSite(urlStr);
    if (!site || site === 'other') continue;
    if (!found[site]) {
      found[site] = tab;
    } else if (site === 'timeedit' && /\.html(\?|$)/i.test(urlStr) && !/\.html(\?|$)/i.test(found[site].url || '')) {
      found[site] = tab;
    }
    if (isWiseflowOrigin(urlStr)) {
      if (!found.wiseflow || (/\/participant\//i.test(urlStr) && !/\/participant\//i.test(found.wiseflow.url || ''))) {
        found.wiseflow = tab;
      }
    }
    if (isExamPortalOrigin(urlStr) && !found.examPortal) {
      found.examPortal = tab;
    }
  }
  return found;
}

// ─── Localhost-Only AI Study Vault Mirror (Study-OS Desktop / OneDrive) ───────
// Strictly opt-in and localhost-only (`127.0.0.1:8765`). Never uploads course PDFs
// or personal textbooks to Cloudflare or any remote server.

async function hasLocalDesktopPermission() {
  if (!chrome.permissions?.contains) return true;
  return await chrome.permissions.contains({ origins: ['http://127.0.0.1/*'] }).catch(() => false);
}

async function fetchVaultMirrorStatus(timeoutMs = 2200) {
  if (!(await hasLocalDesktopPermission())) return { available: false, needsPermission: true };
  try {
    const res = await fetch(`${VAULT_MIRROR_API}/status`, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { available: false };
    const data = await res.json().catch(() => null);
    return data && typeof data === 'object' ? { available: true, ...data } : { available: false };
  } catch {
    return { available: false };
  }
}

async function pairVaultMirror() {
  const res = await fetch(`${VAULT_MIRROR_API}/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(4000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.token) {
    throw new Error(data?.error || 'Enable Local Study-OS Vault Auto-Sync in Study-OS Desktop Settings first.');
  }
  await chrome.storage.local.set({
    vaultMirrorToken: data.token,
    vaultMirrorPath: data.vaultPath || '',
  }).catch(() => {});
  return data;
}

async function ensureVaultMirrorToken(forceRepair = false) {
  if (!forceRepair) {
    const { vaultMirrorToken = '' } = await chrome.storage.local.get(['vaultMirrorToken']).catch(() => ({}));
    if (vaultMirrorToken) return vaultMirrorToken;
  }
  const paired = await pairVaultMirror();
  return paired.token;
}

async function vaultMirrorJson(action, payload, retry = true) {
  const token = await ensureVaultMirrorToken(false);
  const res = await fetch(`${VAULT_MIRROR_API}/${action}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25_000),
  });
  if (res.status === 403 && retry) {
    await ensureVaultMirrorToken(true);
    return vaultMirrorJson(action, payload, false);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Local Vault Mirror returned HTTP ${res.status}`);
  return data;
}

function parseBasicIcsEvents(icsText) {
  if (typeof icsText !== 'string' || !icsText.includes('BEGIN:VEVENT')) return [];
  const unfolded = icsText.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
  const blocks = unfolded.split('BEGIN:VEVENT').slice(1);
  const out = [];
  const fmtDt = (raw) => {
    const m = String(raw || '').match(/(\d{4})(\d{2})(\d{2})T?(\d{2})?(\d{2})?/);
    if (!m) return String(raw || '').trim();
    return m[4] ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` : `${m[1]}-${m[2]}-${m[3]}`;
  };
  for (const blk of blocks.slice(0, 250)) {
    const body = blk.split('END:VEVENT')[0] || '';
    const pick = (key) => {
      const m = body.match(new RegExp(`^${key}(?:;[^:]*)?:(.*)$`, 'mi'));
      return m ? m[1].replace(/\\n/g, ' ').replace(/\\,/g, ',').trim() : '';
    };
    const summary = pick('SUMMARY');
    const start = fmtDt(pick('DTSTART'));
    const end = fmtDt(pick('DTEND'));
    const location = pick('LOCATION');
    if (summary || start) out.push({ summary, start, end, location });
  }
  return out;
}

const ALLOWED_CANVAS_FILE_S3_HOSTS = new Set([
  'instructure-uploads-fra.s3.eu-central-1.amazonaws.com',
  'instructure-uploads-eu.s3.eu-west-1.amazonaws.com',
  'instructure-uploads-eu.s3.amazonaws.com',
  'instructure-uploads.s3.amazonaws.com',
]);

async function parseCanvasJsonResponse(res) {
  const txt = await res.text().catch(() => '');
  if (!txt) return null;
  try {
    return JSON.parse(txt.replace(/^\s*while\s*\(1\)\s*;\s*/, ''));
  } catch {
    return null;
  }
}

function isAllowedCanvasFileDownloadUrl(rawUrl, canvasOrigin) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    if (u.origin === canvasOrigin) return true;
    return ALLOWED_CANVAS_FILE_S3_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function collectRichCanvasCourseForVault(canvasOrigin, course) {
  const cid = String(course?.id || '').trim();
  if (!/^\d{1,12}$/.test(cid)) return null;
  const apiGet = async (path, timeoutMs = 10_000) => {
    try {
      const res = await fetch(`${canvasOrigin}${path}`, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return null;
      return await parseCanvasJsonResponse(res);
    } catch {
      return null;
    }
  };

  const [detail, annsRaw, pagesList, filesRaw] = await Promise.all([
    apiGet(`/api/v1/courses/${cid}?include[]=syllabus_body&include[]=term`),
    apiGet(`/api/v1/courses/${cid}/discussion_topics?only_announcements=true&per_page=15`),
    apiGet(`/api/v1/courses/${cid}/pages?per_page=40&sort=updated_at&order=desc`),
    apiGet(`/api/v1/courses/${cid}/files?per_page=100&sort=updated_at&order=desc`),
  ]);

  const announcements = Array.isArray(annsRaw)
    ? annsRaw.slice(0, 15).map((a) => ({
        title: String(a?.title || 'Announcement').slice(0, 180),
        postedAt: String(a?.posted_at || a?.created_at || ''),
        url: String(a?.html_url || ''),
        messageHtml: String(a?.message || '').slice(0, 40_000),
      }))
    : [];

  const pages = [];
  if (Array.isArray(pagesList)) {
    const candidates = pagesList.filter((p) => p?.url && p?.published !== false).slice(0, 22);
    for (let i = 0; i < candidates.length; i += 4) {
      const batch = candidates.slice(i, i + 4);
      const fetched = await Promise.all(
        batch.map((p) => apiGet(`/api/v1/courses/${cid}/pages/${encodeURIComponent(p.url)}`, 8000)),
      );
      for (let j = 0; j < batch.length; j += 1) {
        const full = fetched[j];
        if (!full || !full.body) continue;
        pages.push({
          title: String(full.title || batch[j].title || batch[j].url).slice(0, 180),
          urlSlug: String(full.url || batch[j].url),
          url: String(full.html_url || `${canvasOrigin}/courses/${cid}/pages/${batch[j].url}`),
          updatedAt: String(full.updated_at || batch[j].updated_at || ''),
          bodyHtml: String(full.body || '').slice(0, 80_000),
        });
      }
    }
  }

  const files = Array.isArray(filesRaw)
    ? filesRaw.slice(0, 100).map((f) => ({
        id: String(f?.id || ''),
        name: String(f?.display_name || f?.filename || ''),
        size: Number(f?.size || 0),
        updatedAt: String(f?.updated_at || f?.modified_at || ''),
        downloadUrl: String(f?.url || ''),
      })).filter((f) => /^\d{1,12}$/.test(f.id) && f.name)
    : [];

  return {
    id: cid,
    code: String(course.code || detail?.course_code || ''),
    name: String(course.name || detail?.name || `Course ${cid}`),
    term: String(detail?.term?.name || course.term || ''),
    url: `${canvasOrigin}/courses/${cid}`,
    syllabusHtml: String(detail?.syllabus_body || '').slice(0, 80_000),
    topics: Array.isArray(course.topics) ? course.topics : [],
    assignments: Array.isArray(course.assignments) ? course.assignments : [],
    examLinks: Array.isArray(course.examLinks) ? course.examLinks : [],
    announcements,
    pages,
    files,
  };
}

async function mirrorSingleCanvasFileToVault(canvasOrigin, fileSpec, token, maxBytes) {
  const cid = String(fileSpec.courseId || '');
  const fid = String(fileSpec.fileId || '');
  const filename = String(fileSpec.filename || `file-${fid}`);
  let targetUrl = String(fileSpec.downloadUrl || '');
  if (!isAllowedCanvasFileDownloadUrl(targetUrl, canvasOrigin)) {
    targetUrl = `${canvasOrigin}/courses/${cid}/files/${fid}/download?download_frd=1`;
  }
  const isSameOrigin = (() => { try { return new URL(targetUrl).origin === canvasOrigin; } catch { return false; } })();
  const res = await fetch(targetUrl, {
    credentials: isSameOrigin ? 'include' : 'omit',
    redirect: 'follow',
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok || /login|saml|microsoftonline|feide/i.test(res.url || '')) return false;
  const ctype = (res.headers.get('Content-Type') || '').toLowerCase();
  const isHtmlExpected = /\.(html?|htm)$/i.test(filename);
  if (!isHtmlExpected && ctype.includes('text/html')) return false;
  const buf = await res.arrayBuffer();
  if (!buf.byteLength || buf.byteLength > maxBytes) return false;

  const uploadRes = await fetch(`${VAULT_MIRROR_API}/file`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
      'X-StudyOS-Course-Id': cid,
      'X-StudyOS-File-Id': fid,
      'X-StudyOS-Filename': encodeURIComponent(filename),
      'X-StudyOS-Updated-At': String(fileSpec.updatedAt || ''),
    },
    body: buf,
    signal: AbortSignal.timeout(35_000),
  });
  if (!uploadRes.ok) return null;
  const saved = await uploadRes.json().catch(() => ({}));
  return {
    courseCode: String(saved.courseCode || fileSpec.courseCode || cid),
    name: String(saved.filename || filename),
    action: saved.action === 'updated' ? 'updated' : 'added',
    kind: 'file',
    size: Number(saved.size || buf.byteLength || 0),
    relPath: String(saved.relPath || ''),
  };
}

async function maybeMirrorCanvasToVault(snapshot, canvasOrigin, school) {
  const { vaultMirrorEnabled = false } = await chrome.storage.local.get(['vaultMirrorEnabled']).catch(() => ({}));
  if (!vaultMirrorEnabled) return null;
  if (!(await hasLocalDesktopPermission())) return null;
  const status = await fetchVaultMirrorStatus(2000);
  if (!status.available || !status.enabled) return null;

  const rawCourses = Array.isArray(snapshot?.courses) ? snapshot.courses.slice(0, 24) : [];
  if (!rawCourses.length) return null;

  const richCourses = [];
  for (let i = 0; i < rawCourses.length; i += 3) {
    const batch = rawCourses.slice(i, i + 3);
    const collected = await Promise.all(batch.map((c) => collectRichCanvasCourseForVault(canvasOrigin, c)));
    for (const item of collected) {
      if (item) richCourses.push(item);
    }
  }
  if (!richCourses.length) return null;

  const syncRes = await vaultMirrorJson('sync', {
    canvasOrigin,
    school,
    capturedAt: snapshot.capturedAt || new Date().toISOString(),
    courses: richCourses,
  });

  const needed = Array.isArray(syncRes?.neededFiles) ? syncRes.neededFiles : [];
  const mirroredItems = [];
  if (needed.length && status.downloadFiles !== false) {
    const token = await ensureVaultMirrorToken(false);
    const maxBytes = Math.min(Number(status.maxFileMb || 50), 150) * 1024 * 1024;
    // Polite concurrency = 2 to stay gentle on Canvas servers
    for (let i = 0; i < needed.length; i += 2) {
      const pair = needed.slice(i, i + 2);
      const outcomes = await Promise.all(
        pair.map((f) => mirrorSingleCanvasFileToVault(canvasOrigin, f, token, maxBytes).catch(() => null)),
      );
      for (const item of outcomes) {
        if (item) mirroredItems.push(item);
      }
      if (i + 2 < needed.length) {
        await new Promise((r) => setTimeout(r, 140));
      }
    }
  }
  const docChanges = Array.isArray(syncRes?.changedItems)
    ? syncRes.changedItems.map((it) => ({
        courseCode: String(it.courseCode || it.courseId || ''),
        name: String(it.name || ''),
        action: it.action === 'updated' ? 'updated' : 'added',
        kind: String(it.kind || 'page'),
        size: Number(it.size || 0),
        relPath: String(it.relPath || ''),
      }))
    : [];
  const changedItems = [...mirroredItems, ...docChanges].slice(0, 40);
  const resolvedVaultPath = syncRes?.vaultPath || status.vaultPath || '';
  const storageUpdates = {
    lastVaultSyncChanges: {
      at: Date.now(),
      vaultPath: resolvedVaultPath,
      items: changedItems,
    },
  };
  if (syncRes?.vaultPath) {
    storageUpdates.vaultMirrorPath = syncRes.vaultPath;
  }
  await chrome.storage.local.set(storageUpdates).catch(() => {});
  return {
    mirrored: true,
    vaultPath: resolvedVaultPath,
    coursesWritten: syncRes?.coursesWritten || richCourses.length,
    pagesWritten: syncRes?.pagesWritten || 0,
    filesMirrored: mirroredItems.length,
    changedItems,
    totalNeededFiles: syncRes?.totalNeededFiles || 0,
  };
}

async function maybeMirrorAuxiliaryToVault(action, payload) {
  const { vaultMirrorEnabled = false } = await chrome.storage.local.get(['vaultMirrorEnabled']).catch(() => ({}));
  if (!vaultMirrorEnabled) return null;
  if (!(await hasLocalDesktopPermission())) return null;
  const status = await fetchVaultMirrorStatus(1500);
  if (!status.available || !status.enabled) return null;
  return await vaultMirrorJson(action, payload).catch(() => null);
}

async function syncSingleSite(tabId, site, sharePublic, cloudToken, desktopToken) {
  if (site === 'canvas') {
    const [{ result } = {}] = await chrome.scripting.executeScript({ target: { tabId }, func: collectCanvas });
    if (!result || result.error) throw new Error(result?.error || 'Canvas tab closed during sync.');

    const canvasOrigin = isCanvasOrigin(result.snapshot?.canvasOrigin)
      ? result.snapshot.canvasOrigin
      : DEFAULT_CANVAS_ORIGIN;
    const school = schoolLabelForOrigin(canvasOrigin);

    let cloudSummary = null;
    if (cloudToken) {
      cloudSummary = await cloudRequest('/courses/sync', {
        source: 'canvas',
        sharePublic,
        canvasOrigin,
        school,
        capturedAt: result.snapshot.capturedAt,
        courses: result.snapshot.courses,
      }, cloudToken);
    }
    let desktopSummary = null;
    if (desktopToken) {
      desktopSummary = await desktopRequest('snapshot', result.snapshot, desktopToken).catch(() => null);
    }
    const vaultSummary = await maybeMirrorCanvasToVault(result.snapshot, canvasOrigin, school).catch(() => null);
    if (!cloudSummary && !desktopSummary && !vaultSummary) {
      throw new Error('Pair your Study-OS account first (paste a 6-char code from studyos.no).');
    }
    const discoveredExamLinks = (Array.isArray(result.snapshot?.courses) ? result.snapshot.courses : [])
      .reduce((acc, c) => acc + (Array.isArray(c?.examLinks) ? c.examLinks.length : 0), 0);
    await chrome.storage.local.set({ lastCanvasOrigin: canvasOrigin, lastCanvasSchool: school }).catch(() => {});
    return {
      site: 'canvas',
      school,
      canvasOrigin,
      courses: cloudSummary?.syncedCourses ?? desktopSummary?.courses ?? result.snapshot.courses.length,
      deadlines: cloudSummary?.deadlineCount ?? desktopSummary?.assignments ?? 0,
      examLinks: cloudSummary?.examLinkCount ?? discoveredExamLinks,
      newCount: cloudSummary?.newCount ?? 0,
      lockedCount: cloudSummary?.lockedCount ?? 0,
      createdCount: cloudSummary?.createdCount ?? 0,
      updatedCount: cloudSummary?.updatedCount ?? 0,
      sharedPublic: Boolean(cloudSummary?.sharedPublic),
      matchedCommunityAssets: cloudSummary?.matchedCommunityAssets || {},
      syncedDesktop: Boolean(desktopSummary),
      vaultMirrored: Boolean(vaultSummary?.mirrored),
      vaultMirroredFiles: Number(vaultSummary?.filesMirrored || 0),
      vaultMirroredPages: Number(vaultSummary?.pagesWritten || 0),
      vaultChangedItems: Array.isArray(vaultSummary?.changedItems) ? vaultSummary.changedItems : [],
    };
  }

  if (site === 'portal') {
    if (!cloudToken) {
      throw new Error('Link your studyos.no profile (6-char code) to sync your student/exam portal.');
    }
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const tabOrigin = tab?.url ? new URL(tab.url).origin : 'https://portal.bi.no';
    const storedSchool = (await chrome.storage.local.get('lastCanvasSchool').catch(() => ({}))).lastCanvasSchool || '';
    let result = null;
    if (isWiseflowOrigin(tabOrigin)) {
      const [{ result: wfRes } = {}] = await chrome.scripting.executeScript({ target: { tabId }, func: collectWiseflowLogistics });
      if (!wfRes || !wfRes.ok) {
        throw new Error(wfRes?.error || 'Could not read WISEflow tab. Open your signed-in WISEflow dashboard and try again.');
      }
      const wfItems = Array.isArray(wfRes.items) ? wfRes.items : [];
      result = {
        capturedAt: wfRes.capturedAt || new Date().toISOString(),
        school: storedSchool || (wfItems.some((x) => /handelshøyskolen\s+bi/i.test(x.building || x.location || '')) ? 'BI Oslo' : ''),
        portalOrigin: wfRes.origin || tabOrigin,
        portalLabel: 'WISEflow',
        courses: wfItems.filter((x) => x.courseCode).map((x) => ({
          code: x.courseCode,
          name: x.title || x.courseCode,
          examPlatform: 'WISEflow',
          portalExamUrl: x.wiseflowUrl || x.url || tabOrigin,
        })),
        deadlines: wfItems.filter((x) => x.examDate || x.dateText).map((x) => ({
          title: `${x.courseCode || x.title} (WISEflow${x.flowType ? ` · ${x.flowType}` : ''})`.slice(0, 140),
          dateText: x.examDate || x.dateText,
          url: x.wiseflowUrl || x.url || tabOrigin,
        })),
        events: [],
        pastExamLinks: [],
        examLogistics: wfItems,
      };
      if (wfItems.length) {
        const batchId = `wf-${Date.now()}`;
        await chrome.storage.local.set({
          pendingWiseflowLogistics: { batchId, syncedAt: result.capturedAt, origin: result.portalOrigin, items: wfItems },
          lastWiseflowLogistics: { batchId, syncedAt: result.capturedAt, origin: result.portalOrigin, items: wfItems },
        }).catch(() => {});
        await notifyStudyOsWiseflowLogistics({
          ok: true,
          batchId,
          syncedAt: result.capturedAt,
          origin: result.portalOrigin,
          count: wfItems.length,
          items: wfItems,
        });
      }
    } else {
      const collector = isStudentwebOrigin(tabOrigin)
        ? collectStudentweb
        : isExamPortalOrigin(tabOrigin)
        ? collectExamPortal
        : collectBiPortal;
      const [{ result: collected } = {}] = await chrome.scripting.executeScript({ target: { tabId }, func: collector });
      result = collected;
    }
    if (!result || result.error) throw new Error(result?.error || `Could not read ${portalTitleForOrigin(tabOrigin, storedSchool)} tab.`);
    const resolvedSchool = result.school || storedSchool || (tabOrigin === 'https://portal.bi.no' ? 'BI Oslo' : '');
    const portalLabel = result.portalLabel || portalTitleForOrigin(tabOrigin, resolvedSchool);
    const pushed = await cloudRequest('/courses/sync', {
      source: isStudentwebOrigin(tabOrigin) ? 'studentweb' : isExamPortalOrigin(tabOrigin) ? 'exam_portal' : 'portal',
      sharePublic,
      school: resolvedSchool || 'BI Oslo',
      portalOrigin: result.portalOrigin || tabOrigin,
      capturedAt: result.capturedAt,
      courses: result.courses || [],
      deadlines: result.deadlines || [],
      events: result.events || [],
      pastExamLinks: result.pastExamLinks || [],
      examLogistics: Array.isArray(result.examLogistics) ? result.examLogistics : [],
    }, cloudToken);
    const logCount = pushed.logisticsCount ?? (Array.isArray(result.examLogistics) ? result.examLogistics.length : 0);
    const saveMeta = { lastPortalOrigin: tabOrigin, lastPortalLabel: portalLabel };
    if (logCount > 0 || isExamPortalOrigin(tabOrigin)) {
      saveMeta.lastExamLogisticsAt = Date.now();
      saveMeta.lastExamLogisticsCount = logCount;
      saveMeta.lastExamLogisticsPlatform = portalLabel;
    }
    await chrome.storage.local.set(saveMeta).catch(() => {});
    await maybeMirrorAuxiliaryToVault('portal', {
      examLogistics: Array.isArray(result.examLogistics) ? result.examLogistics : [],
      deadlines: result.deadlines || [],
      events: result.events || [],
    });
    return {
      site: 'portal',
      portalLabel,
      school: resolvedSchool || 'BI Oslo',
      courses: pushed.syncedCourses ?? (result.courses?.length || 0),
      deadlines: pushed.deadlineCount ?? (result.deadlines?.length || 0),
      events: pushed.eventCount ?? (result.events?.length || 0),
      examLinks: pushed.examLinkCount ?? (result.pastExamLinks?.length || 0),
      logisticsCount: logCount,
      createdCount: pushed.createdCount || 0,
      updatedCount: pushed.updatedCount || 0,
      sharedPublic: Boolean(pushed.sharedPublic),
      matchedCommunityAssets: pushed.matchedCommunityAssets || {},
    };
  }

  if (site === 'timeedit') {
    if (!cloudToken) {
      throw new Error('Link your studyos.no profile (6-char code) to sync your timetable.');
    }
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const [{ result } = {}] = await chrome.scripting.executeScript({ target: { tabId }, func: collectTimeEdit });
    if (!result || result.error) throw new Error(result?.error || 'Could not read timetable.');
    const pushed = await cloudRequest('/schedule/timeedit-push', {
      calendar: result.calendar,
      sourceUrl: result.sourceUrl || '',
    }, cloudToken);
    if (tab?.url && /^https:\/\//i.test(tab.url)) {
      await chrome.storage.local.set({ lastTimeEditUrl: tab.url }).catch(() => {});
    }
    const vaultEvents = parseBasicIcsEvents(result.calendar || '');
    if (vaultEvents.length) {
      await maybeMirrorAuxiliaryToVault('schedule', { events: vaultEvents });
    }
    return {
      site: 'timeedit',
      eventCount: pushed.eventCount || 0,
    };
  }

  if (site === 'ed') {
    if (!cloudToken) {
      throw new Error('Link your studyos.no profile (6-char code) to sync Ed Discussion.');
    }
    const [{ result: ctx } = {}] = await chrome.scripting.executeScript({ target: { tabId }, func: collectEdTabContext });
    const result = await fetchEdCoursesFromContext(ctx || {});
    if (!result || result.error) throw new Error(result?.error || 'Could not read Ed Discussion.');
    const pushed = await cloudRequest('/courses/sync', {
      source: 'ed',
      sharePublic,
      capturedAt: result.capturedAt,
      courses: result.courses,
      threads: Array.isArray(result.threads) ? result.threads : [],
    }, cloudToken);
    if (Array.isArray(result.threads) && result.threads.length) {
      await maybeMirrorAuxiliaryToVault('ed', { threads: result.threads });
    }
    return {
      site: 'ed',
      courses: pushed.syncedCourses || result.courses.length,
      threads: pushed.threadCount ?? (result.threads?.length || 0),
      createdCount: pushed.createdCount || 0,
      updatedCount: pushed.updatedCount || 0,
      sharedPublic: Boolean(pushed.sharedPublic),
      matchedCommunityAssets: pushed.matchedCommunityAssets || {},
    };
  }

  throw new Error('Unsupported tab.');
}

async function recordSiteSync(site) {
  const { lastSiteSyncAt = {} } = await chrome.storage.local.get(['lastSiteSyncAt']);
  const next = { ...lastSiteSyncAt, [site]: Date.now() };
  await chrome.storage.local.set({ lastSiteSyncAt: next });
  return next;
}

const STUDY_OS_TAB_PATTERNS = [
  'https://studyos.no/*',
  'https://shadjosef.github.io/*',
  'http://127.0.0.1/*',
  'http://localhost/*',
];

async function queryStudyOsBridgeTabs() {
  const matched = await chrome.tabs.query({ url: STUDY_OS_TAB_PATTERNS }).catch(() => []);
  if (matched.length) return matched;
  // Without optional "tabs" permission, url-filtered queries skip content-script-only origins.
  // chrome.tabs.sendMessage delivers strictly to tabs running our own studyos-bridge.js content script.
  return await chrome.tabs.query({}).catch(() => []);
}

async function notifyStudyOsTabs(results = []) {
  try {
    const tabs = await queryStudyOsBridgeTabs();
    for (const tab of tabs) {
      if (tab.id) chrome.tabs.sendMessage(tab.id, { type: 'syncComplete', results }).catch(() => {});
    }
  } catch {}
}

async function notifyStudyOsWiseflowLogistics(payload) {
  let delivered = 0;
  try {
    const tabs = await queryStudyOsBridgeTabs();
    await Promise.all(tabs.map(async (tab) => {
      if (!tab?.id) return;
      try {
        const ack = await chrome.tabs.sendMessage(tab.id, { type: 'wiseflowLogistics', ...payload });
        if (ack?.received) delivered += 1;
      } catch {}
    }));
  } catch {}
  return delivered;
}

async function hasWiseflowPermission() {
  if (!chrome.permissions?.contains) return true;
  const [hasWildcard, hasEurope] = await Promise.all([
    chrome.permissions.contains({ origins: ['https://*.wiseflow.net/*'] }).catch(() => false),
    chrome.permissions.contains({ origins: ['https://europe.wiseflow.net/*'] }).catch(() => false),
  ]);
  return Boolean(hasWildcard || hasEurope);
}

async function findOpenWiseflowTab() {
  const tabs = await chrome.tabs.query({ url: WISEFLOW_URL_PATTERNS }).catch(() => []);
  const wfTabs = tabs.filter((t) => t?.id && isWiseflowOrigin(t.url || ''));
  if (!wfTabs.length) return null;
  wfTabs.sort((a, b) => {
    const aPart = /\/participant\//i.test(a.url || '') ? 1 : 0;
    const bPart = /\/participant\//i.test(b.url || '') ? 1 : 0;
    if (aPart !== bPart) return bPart - aPart;
    if (a.active !== b.active) return a.active ? -1 : 1;
    return (b.lastAccessed || 0) - (a.lastAccessed || 0);
  });
  return wfTabs[0];
}

async function syncWiseflowLogistics() {
  const granted = await hasWiseflowPermission();
  if (!granted) {
    return {
      ok: false,
      needsPermission: true,
      loginUrl: WISEFLOW_LOGIN_URL,
      error: 'Click "Pull WISEflow Exam Seats" in the Study-OS Sync extension popup once to grant read-only WISEflow access.',
    };
  }

  const wfTab = await findOpenWiseflowTab();
  if (!wfTab?.id) {
    return {
      ok: false,
      needsWiseflowTab: true,
      loginUrl: WISEFLOW_LOGIN_URL,
      error: 'No open WISEflow tab found. Open WISEflow (europe.wiseflow.net) and sign in via Feide, then try again.',
    };
  }

  let result;
  try {
    const [{ result: extracted } = {}] = await chrome.scripting.executeScript({
      target: { tabId: wfTab.id },
      func: collectWiseflowLogistics,
    });
    result = extracted;
  } catch (err) {
    return {
      ok: false,
      loginUrl: WISEFLOW_LOGIN_URL,
      error: err?.message || 'Could not inspect the open WISEflow tab. Reload WISEflow and try again.',
    };
  }

  if (!result || !result.ok) {
    return {
      ok: false,
      needsLogin: Boolean(result?.needsLogin),
      loginUrl: result?.loginUrl || WISEFLOW_LOGIN_URL,
      error: result?.error || 'Could not extract exam rooms or seats from WISEflow.',
    };
  }

  const items = Array.isArray(result.items) ? result.items : [];
  const syncedAt = result.capturedAt || new Date().toISOString();
  const origin = result.origin || 'https://europe.wiseflow.net';
  const batchId = `wf-${Date.now()}`;

  const saveObj = {
    lastExamLogisticsAt: Date.now(),
    lastExamLogisticsCount: items.length,
    lastExamLogisticsPlatform: 'WISEflow',
  };
  if (items.length > 0) {
    saveObj.pendingWiseflowLogistics = { batchId, syncedAt, origin, items };
    saveObj.lastWiseflowLogistics = { batchId, syncedAt, origin, items };
  }
  await chrome.storage.local.set(saveObj).catch(() => {});

  // Best-effort private cloud backup when paired (never blocks immediate local Study-OS delivery)
  if (items.length > 0) {
    const stored = await chrome.storage.local.get(['cloudToken', 'lastCanvasSchool']).catch(() => ({}));
    if (stored.cloudToken) {
      const detectedSchool = stored.lastCanvasSchool
        || (items.some((x) => /handelshøyskolen\s+bi/i.test(x.building || x.location || '')) ? 'BI Oslo' : '');
      cloudRequest('/courses/sync', {
        source: 'exam_portal',
        sharePublic: false,
        school: detectedSchool,
        portalOrigin: origin,
        capturedAt: syncedAt,
        courses: items.filter((x) => x.courseCode).map((x) => ({
          code: x.courseCode,
          name: x.title || x.courseCode,
          examPlatform: 'WISEflow',
          portalExamUrl: x.wiseflowUrl || x.url || origin,
        })),
        deadlines: [],
        events: [],
        pastExamLinks: [],
        examLogistics: items,
      }, stored.cloudToken).catch(() => {});
    }

    const delivered = await notifyStudyOsWiseflowLogistics({
      ok: true,
      batchId,
      syncedAt,
      origin,
      count: items.length,
      items,
    });
    if (delivered > 0) {
      await chrome.storage.local.remove('pendingWiseflowLogistics').catch(() => {});
    }
    await maybeMirrorAuxiliaryToVault('portal', { examLogistics: items });
    await flashSuccessBadge();
  }

  return {
    ok: true,
    batchId,
    syncedAt,
    origin,
    count: items.length,
    items,
  };
}

// Ephemeral in-memory handoff for post-exam WISEflow receipts (never written to disk).
let pendingWiseflowReceiptMem = null;

// Runs in MAIN world on an ALREADY ENDED/SUBMITTED WISEflow display.php page.
// Strictly read-only & hardware-blocked on active/live exams (`flowInfo.isOver` required).
async function collectWiseflowSubmissionMainWorld() {
  const host = location.hostname.toLowerCase();
  if (location.protocol !== 'https:' || (host !== 'europe.wiseflow.net' && !/^[a-z0-9-]+\.wiseflow\.net$/i.test(host))) {
    return { ok: false, error: 'Open your ended WISEflow exam tab (europe.wiseflow.net) first.' };
  }

  const fi = window.flowInfo || {};
  const bodyTxt = String(document.body?.innerText || '');
  const isDisplayPage = /\/display\.php$/i.test(location.pathname) && /[?&]id=\d+/i.test(location.search);
  if (!isDisplayPage) {
    return {
      ok: false,
      needsFlowPage: true,
      error: 'Open a specific completed exam on WISEflow (click the exam card so "My paper" is visible), then try again.',
    };
  }

  const isEnded = Boolean(
    fi.isOver === true
    || window.flowEnded === true
    || (/participation\s+ended|deltakelse\s+avsluttet/i.test(bodyTxt) && /\b(?:submitted|levert)\b/i.test(bodyTxt))
  );
  if (!isEnded) {
    return {
      ok: false,
      blockedLiveExam: true,
      error: 'Post-exam grading is strictly disabled during live or upcoming exams. Open an ended, submitted exam instead.',
    };
  }

  const htmlToCleanText = (rawHtml) => {
    const tmp = document.createElement('div');
    tmp.innerHTML = String(rawHtml || '');
    tmp.querySelectorAll('script, style, noscript').forEach((n) => n.remove());
    tmp.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
    tmp.querySelectorAll('p, div, li, tr').forEach((el) => {
      if (el.lastChild && el.lastChild.nodeType === 3) el.appendChild(document.createTextNode('\n'));
    });
    return String(tmp.textContent || '')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  };

  const extractImgUrls = (rawHtml) => {
    const tmp = document.createElement('div');
    tmp.innerHTML = String(rawHtml || '');
    const urls = [];
    tmp.querySelectorAll('img[src]').forEach((img) => {
      const s = img.getAttribute('src') || '';
      if (/^https:\/\//i.test(s) && !urls.includes(s)) urls.push(s);
    });
    return urls.slice(0, 2);
  };

  const tryReadLearnosity = () => {
    try {
      const la = window.LearnosityAssess;
      if (!la || typeof la.getQuestions !== 'function') return null;
      const qs = la.getQuestions() || {};
      if (!Object.keys(qs).length) return null;
      return {
        qs,
        rs: typeof la.getResponses === 'function' ? (la.getResponses() || {}) : {},
        items: typeof la.getItems === 'function' ? (la.getItems() || {}) : {},
        feats: typeof la.getFeatures === 'function' ? (la.getFeatures() || {}) : {},
      };
    } catch {
      return null;
    }
  };

  let autoOpened = false;
  let lrn = tryReadLearnosity();
  if (!lrn) {
    const openBtn = document.querySelector('button[ng-click="vm.openSessionModal()"]')
      || [...document.querySelectorAll('button, a')].find((b) => /my paper|min besvarelse/i.test((b.closest('.fs-list-item, .fs-row, div')?.innerText || '').trim()) && b.querySelector('i, svg'));
    if (openBtn) {
      autoOpened = true;
      openBtn.click();
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 200));
        lrn = tryReadLearnosity();
        if (lrn) break;
      }
      if (lrn) await new Promise((r) => setTimeout(r, 250));
    }
  }

  if (!lrn) {
    return {
      ok: false,
      error: 'Could not read "My paper" from this WISEflow page. Click the eye icon next to "My paper" once to open your submitted review, then click Grade again.',
    };
  }

  const { qs, rs, items, feats } = lrn;
  const orderedQids = [];
  const passageByQid = new Map();
  const seenQid = new Set();

  for (const it of Object.values(items || {})) {
    const fIds = Array.isArray(it?.feature_ids) ? it.feature_ids : [];
    const passageParts = [];
    for (const fid of fIds) {
      const f = feats[fid];
      if (f && f.content) {
        const cleanP = htmlToCleanText(f.content);
        if (cleanP) passageParts.push(cleanP);
      }
    }
    const passageText = passageParts.join('\n\n').slice(0, 1800);
    const rIds = Array.isArray(it?.response_ids) ? it.response_ids : [];
    for (const qid of rIds) {
      if (qs[qid] && !seenQid.has(qid)) {
        seenQid.add(qid);
        orderedQids.push(qid);
        if (passageText) passageByQid.set(qid, passageText);
      }
    }
  }
  for (const qid of Object.keys(qs)) {
    if (!seenQid.has(qid)) {
      seenQid.add(qid);
      orderedQids.push(qid);
    }
  }

  const LETTERS = 'ABCDEFGHIJ';
  const outItems = [];
  const imageUrlsByIdx = {};

  for (let i = 0; i < orderedQids.length; i++) {
    const qid = orderedQids[i];
    const q = qs[qid];
    if (!q || typeof q !== 'object') continue;
    const resp = rs[qid] || {};
    const stem = htmlToCleanText(q.stimulus || '');
    if (!stem) continue;
    const qImgs = extractImgUrls(q.stimulus || '');
    const passageContext = passageByQid.get(qid) || '';
    const weight = Number(q?.validation?.valid_response?.score ?? q?.metadata?.max_score ?? 1) || 1;
    const idx = outItems.length;

    if (q.type === 'mcq' && Array.isArray(q.options) && q.options.length >= 2) {
      const options = q.options.map((o, oi) => ({
        label: LETTERS[oi] || String(oi + 1),
        value: String(o?.value ?? oi),
        text: htmlToCleanText(o?.label || ''),
      })).filter((o) => o.text.length > 0);
      if (options.length < 2) continue;

      const rawVals = Array.isArray(resp.value)
        ? resp.value.map((v) => String(v))
        : (resp.value != null && String(resp.value).trim() !== '' ? [String(resp.value)] : []);
      const selectedIndexes = [];
      for (const rv of rawVals) {
        const hitIdx = options.findIndex((o) => o.value === rv);
        if (hitIdx >= 0 && !selectedIndexes.includes(hitIdx)) selectedIndexes.push(hitIdx);
      }
      outItems.push({
        idx,
        number: idx + 1,
        kind: 'mcq',
        weight,
        stem,
        passageContext,
        options: options.map((o) => ({ label: o.label, text: o.text })),
        selectedIndexes: selectedIndexes.sort((a, b) => a - b),
        multiSelect: Boolean(q.multiple_responses || selectedIndexes.length > 1),
      });
      if (qImgs.length) imageUrlsByIdx[idx] = qImgs;
    } else if (/^(?:longtext|shorttext|clozetext|formula|plaintext)/i.test(String(q.type || ''))) {
      const rawVal = Array.isArray(resp.value) ? resp.value.join('\n') : String(resp.value || '');
      const studentAnswer = htmlToCleanText(rawVal);
      const wordCount = Number(resp.wordCount || 0) || (studentAnswer ? studentAnswer.split(/\s+/).filter(Boolean).length : 0);
      outItems.push({
        idx,
        number: idx + 1,
        kind: 'written',
        weight,
        stem,
        passageContext,
        studentAnswer,
        wordCount,
      });
      if (qImgs.length) imageUrlsByIdx[idx] = qImgs;
    }
  }

  if (autoOpened) {
    const closeBtn = document.querySelector('#sessionModal button.fs-dialog__close, #sessionModal .fs-dialog__header button, #sessionModal [ng-click*="close"]');
    if (closeBtn) closeBtn.click();
  }

  return {
    ok: outItems.length > 0,
    platform: 'WISEflow',
    flowTitle: String(fi.title || document.title || '').trim().slice(0, 120),
    subtitle: String(fi.subtitle || '').trim().slice(0, 120),
    courseCode: String(fi.title || document.title || '').trim(),
    items: outItems,
    imageUrlsByIdx,
    capturedAt: new Date().toISOString(),
    error: outItems.length ? '' : 'No gradable MCQ or written questions found inside My paper.',
  };
}

async function fetchWiseflowGraphImageB64(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname !== 'api.eu.wiseflow.io' && !parsed.hostname.endsWith('.wiseflow.net') && !parsed.hostname.endsWith('.amazonaws.com')) {
      return null;
    }
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || 'image/png').split(';')[0].trim().toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(ct)) return null;
    const buf = await res.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > 340_000) return null;
    return { mimeType: ct, base64: bytesToBase64(new Uint8Array(buf)) };
  } catch {
    return null;
  }
}

async function captureWiseflowSubmission({ pushToStudyOs = false } = {}) {
  const granted = await hasWiseflowPermission();
  if (!granted) {
    return {
      ok: false,
      needsPermission: true,
      loginUrl: WISEFLOW_LOGIN_URL,
      error: 'Click "Grade Submitted WISEflow Paper" in the Study-OS Sync extension popup once to grant read-only WISEflow access.',
    };
  }

  const tabs = await chrome.tabs.query({ url: WISEFLOW_URL_PATTERNS }).catch(() => []);
  const wfTabs = tabs.filter((t) => t?.id && isWiseflowOrigin(t.url || ''));
  if (!wfTabs.length) {
    return {
      ok: false,
      needsWiseflowTab: true,
      loginUrl: WISEFLOW_LOGIN_URL,
      error: 'Open your completed exam on europe.wiseflow.net first, then click Grade again.',
    };
  }
  // Prefer an open display.php?id=... page over overview
  wfTabs.sort((a, b) => {
    const aDisp = /\/display\.php\?.*id=\d+/i.test(a.url || '') ? 2 : (/\/participant\//i.test(a.url || '') ? 1 : 0);
    const bDisp = /\/display\.php\?.*id=\d+/i.test(b.url || '') ? 2 : (/\/participant\//i.test(b.url || '') ? 1 : 0);
    if (aDisp !== bDisp) return bDisp - aDisp;
    if (a.active !== b.active) return a.active ? -1 : 1;
    return (b.lastAccessed || 0) - (a.lastAccessed || 0);
  });
  const wfTab = wfTabs[0];

  let injected;
  try {
    injected = await chrome.scripting.executeScript({
      target: { tabId: wfTab.id },
      world: 'MAIN',
      func: collectWiseflowSubmissionMainWorld,
    });
  } catch (err) {
    return { ok: false, error: `Could not read WISEflow tab (${err?.message || 'permission needed'}).` };
  }

  const res = injected?.[0]?.result;
  if (!res || !res.ok) {
    return {
      ok: false,
      blockedLiveExam: Boolean(res?.blockedLiveExam),
      needsFlowPage: Boolean(res?.needsFlowPage),
      error: res?.error || 'Could not extract submitted paper from WISEflow.',
    };
  }

  // Best-effort fetch of up to 8 embedded exam graph figures (for multimodal Gemini grading!)
  const items = Array.isArray(res.items) ? res.items : [];
  const imgMap = res.imageUrlsByIdx && typeof res.imageUrlsByIdx === 'object' ? res.imageUrlsByIdx : {};
  let attachedImages = 0;
  for (const [idxStr, urls] of Object.entries(imgMap)) {
    if (attachedImages >= 8) break;
    const targetItem = items.find((it) => String(it.idx) === String(idxStr));
    if (!targetItem || !Array.isArray(urls)) continue;
    const imgs = [];
    for (const u of urls.slice(0, 2)) {
      if (attachedImages >= 8) break;
      const fetched = await fetchWiseflowGraphImageB64(u);
      if (fetched) {
        imgs.push(fetched);
        attachedImages += 1;
      }
    }
    if (imgs.length) targetItem.images = imgs;
  }

  const payload = {
    ok: true,
    batchId: `rcpt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    platform: res.platform || 'WISEflow',
    flowTitle: res.flowTitle || '',
    subtitle: res.subtitle || '',
    courseCode: res.courseCode || '',
    capturedAt: res.capturedAt || new Date().toISOString(),
    items,
    imageCount: attachedImages,
  };

  if (pushToStudyOs) {
    pendingWiseflowReceiptMem = { ...payload, expiresAt: Date.now() + 5 * 60_000 };
    let delivered = 0;
    try {
      const studyTabs = await queryStudyOsBridgeTabs();
      for (const st of studyTabs) {
        if (!st?.id) continue;
        try {
          const ack = await chrome.tabs.sendMessage(st.id, { type: 'wiseflowReceipt', ...payload });
          if (ack?.received) {
            delivered += 1;
            await chrome.tabs.update(st.id, { active: true }).catch(() => {});
            break;
          }
        } catch {}
      }
    } catch {}
    if (delivered > 0) {
      pendingWiseflowReceiptMem = null;
    } else {
      await chrome.tabs.create({ url: 'https://studyos.no/?view=exams' }).catch(() => {});
    }
  }

  return payload;
}

function bytesToBase64(bytes) {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

// Fetches a Canvas PDF directly using the student's own signed-in Chrome session.
// Bytes return strictly to the student's local studyos.no tab (never uploaded to any server).
async function fetchCanvasFileDirect(courseId, fileId, originOverride = '') {
  if (!/^\d{1,12}$/.test(String(courseId)) || !/^\d{1,12}$/.test(String(fileId))) {
    throw new Error('Invalid Canvas file reference.');
  }
  const stored = await chrome.storage.local.get(['lastCanvasOrigin']).catch(() => ({}));
  const canvasOrigin = isCanvasOrigin(originOverride)
    ? new URL(originOverride).origin
    : isCanvasOrigin(stored.lastCanvasOrigin)
    ? new URL(stored.lastCanvasOrigin).origin
    : DEFAULT_CANVAS_ORIGIN;
  const hostLabel = new URL(canvasOrigin).hostname;
  const schoolName = schoolLabelForOrigin(canvasOrigin);

  let signedUrl = '';
  let apiFilename = '';
  try {
    const metaRes = await fetch(`${canvasOrigin}/api/v1/courses/${courseId}/files/${fileId}`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (metaRes.status === 401 || metaRes.status === 403) {
      throw new Error(`Sign in to ${schoolName} Canvas (${hostLabel}) in Chrome first, then click Retry inline.`);
    }
    if (metaRes.ok) {
      const meta = await parseCanvasJsonResponse(metaRes);
      if (meta?.url && isAllowedCanvasFileDownloadUrl(String(meta.url), canvasOrigin)) signedUrl = String(meta.url);
      if (meta?.display_name || meta?.filename) apiFilename = String(meta.display_name || meta.filename);
    }
  } catch (err) {
    if (/sign in to .* canvas/i.test(String(err?.message || ''))) throw err;
  }

  const targetUrl = signedUrl || `${canvasOrigin}/courses/${courseId}/files/${fileId}/download?download_frd=1`;
  const isSameOrigin = (() => { try { return new URL(targetUrl).origin === canvasOrigin; } catch { return false; } })();
  const res = await fetch(targetUrl, {
    credentials: isSameOrigin ? 'include' : 'omit',
    redirect: 'follow',
    signal: AbortSignal.timeout(25_000),
  });
  if (res.status === 401 || res.status === 403 || /login|saml|microsoftonline|feide/i.test(res.url || '')) {
    throw new Error(`Sign in to ${schoolName} Canvas (${hostLabel}) in Chrome first, then click Retry inline.`);
  }
  if (!res.ok) throw new Error(`${schoolName} Canvas returned HTTP ${res.status}. Open Canvas to refresh your login.`);
  const buf = await res.arrayBuffer();
  if (buf.byteLength > 60 * 1024 * 1024) throw new Error('PDF exceeds 60 MB direct-fetch limit. Download and drop it locally instead.');
  const bytes = new Uint8Array(buf);
  const sig = String.fromCharCode(...bytes.subarray(0, 5));
  if (sig !== '%PDF-') {
    throw new Error(`${schoolName} Canvas returned a login or preview page instead of a PDF. Sign in to ${hostLabel} in Chrome first.`);
  }
  const disp = res.headers.get('Content-Disposition') || '';
  const nameMatch = disp.match(/filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i);
  const filename = apiFilename || (nameMatch ? decodeURIComponent(nameMatch[1] || nameMatch[2] || '') : `canvas-${fileId}.pdf`);
  return { ok: true, filename, dataBase64: bytesToBase64(bytes) };
}

const LOCK_TTL_MS = 60 * 1000;
const BADGE_TTL_MS = 5000;

async function acquireSessionLock(key) {
  try {
    const now = Date.now();
    const { syncLocks = {} } = await chrome.storage.session.get('syncLocks');
    const existing = Number(syncLocks[key] || 0);
    if (existing && now - existing < LOCK_TTL_MS) return false;
    await chrome.storage.session.set({ syncLocks: { ...syncLocks, [key]: now } });
    return true;
  } catch {
    return true;
  }
}

async function releaseSessionLock(key) {
  try {
    const { syncLocks = {} } = await chrome.storage.session.get('syncLocks');
    if (key in syncLocks) {
      delete syncLocks[key];
      await chrome.storage.session.set({ syncLocks });
    }
  } catch {}
}

async function clearStaleBadgeIfNeeded() {
  try {
    const { badgeClearAt = 0 } = await chrome.storage.session.get('badgeClearAt');
    if (badgeClearAt && Date.now() >= badgeClearAt) {
      await chrome.action.setBadgeText({ text: '' });
      await chrome.storage.session.remove('badgeClearAt');
    }
  } catch {}
}

async function flashSuccessBadge() {
  try {
    const clearAt = Date.now() + BADGE_TTL_MS;
    await chrome.storage.session.set({ badgeClearAt: clearAt });
    await chrome.action.setBadgeBackgroundColor({ color: '#10b981' });
    await chrome.action.setBadgeText({ text: '✓' });
    chrome.alarms?.create?.('studyOsClearBadge', { delayInMinutes: 0.5 });
    setTimeout(() => {
      clearStaleBadgeIfNeeded().catch(() => {});
    }, BADGE_TTL_MS + 100);
  } catch {}
}

chrome.runtime.onStartup.addListener(() => { clearStaleBadgeIfNeeded(); });
chrome.runtime.onInstalled.addListener(({ reason }) => {
  clearStaleBadgeIfNeeded().catch(() => {});
  if (reason === 'install') chrome.tabs.create({ url: STUDY_OS_CONNECT_URL }).catch(() => {});
});

async function maybeAutoSyncTab(tabId, urlStr) {
  await clearStaleBadgeIfNeeded();
  const site = detectSite(urlStr);
  if (!site || site === 'other') return;
  // Skip login / auth redirect URLs on BI Canvas or Ed
  if (/\/(login|oauth|saml|sso|auth)\b/i.test(urlStr)) return;
  if (autoSyncInFlight.has(site) || syncJob) return;

  const stored = await chrome.storage.local.get([
    'cloudToken',
    'token',
    'sharePublic',
    'autoSyncEnabled',
    'lastSiteSyncAt',
  ]);
  if (stored.autoSyncEnabled === false) return;
  const cloudToken = stored.cloudToken || '';
  const desktopToken = stored.token || '';
  if (!cloudToken && !(site === 'canvas' && desktopToken)) return;

  const lastAt = Number(stored.lastSiteSyncAt?.[site] || 0);
  const cooldown = AUTO_SYNC_COOLDOWN_MS[site] || (12 * 60 * 60 * 1000);
  if (Date.now() - lastAt < cooldown) return;

  if (!(await acquireSessionLock(`auto:${site}`))) return;
  autoSyncInFlight.add(site);
  try {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || detectSite(tab.url || '') !== site) return;
    const sharePublic = stored.sharePublic !== false;
    const summary = await syncSingleSite(tabId, site, sharePublic, cloudToken, desktopToken);
    await recordSiteSync(site);
    await flashSuccessBadge();
    await notifyStudyOsTabs([{ site, ok: true, summary }]);
  } catch (err) {
    if (err?.needsPair) {
      await chrome.storage.local.remove(['cloudToken', 'cloudNickname']).catch(() => {});
    }
    // Fail silently in background if user isn't logged in on that BI tab yet
  } finally {
    autoSyncInFlight.delete(site);
    await releaseSessionLock(`auto:${site}`);
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete') return;
  const urlStr = tab?.url || changeInfo.url || '';
  const site = detectSite(urlStr);
  if (!site || site === 'other') return;
  if (autoSyncTimers.has(site)) clearTimeout(autoSyncTimers.get(site));
  const timer = setTimeout(() => {
    autoSyncTimers.delete(site);
    maybeAutoSyncTab(tabId, urlStr);
  }, 2500);
  autoSyncTimers.set(site, timer);
});

async function runSyncAll(sharePublic) {
  const stored = await chrome.storage.local.get(['cloudToken', 'token']);
  const cloudToken = stored.cloudToken || '';
  const desktopToken = stored.token || '';
  if (!cloudToken && !desktopToken) return { state: 'pair' };

  const openTabs = await findOpenStudyTabs();
  const targets = ['canvas', 'portal', 'timeedit', 'ed'].filter((k) => Boolean(openTabs[k]?.id));
  if (!targets.length) return { state: 'openSite' };

  const results = [];
  for (const site of targets) {
    try {
      const summary = await syncSingleSite(openTabs[site].id, site, sharePublic, cloudToken, desktopToken);
      await recordSiteSync(site);
      results.push({ site, ok: true, summary });
    } catch (err) {
      if (err.needsPair) throw err;
      results.push({ site, ok: false, error: err.message || 'Sync failed.' });
    }
  }
  if (results.some((r) => r.ok)) {
    await flashSuccessBadge();
    await notifyStudyOsTabs(results);
  }
  return { state: 'synced', results };
}

async function linkCloud(code, { fromStudyOs = false } = {}) {
  if (cloudLinkJob) throw new Error('A connection is already in progress. Try again in a moment.');
  cloudLinkJob = (async () => {
    if (fromStudyOs) {
      const { cloudToken } = await chrome.storage.local.get('cloudToken');
      if (cloudToken) return { state: 'linked', mode: 'cloud' };
    }
    const res = await cloudRequest('/auth/extension-link', {
      code,
      label: 'Study-OS Sync Extension',
    });
    if (!/^soc1_[0-9a-f]{64}$/.test(res.token || '')) {
      throw new Error('Study-OS did not return a valid connection. Try again.');
    }
    await chrome.storage.local.set({
      cloudToken: res.token,
      cloudNickname: res.nickname || 'Study-OS',
    });
    return { state: 'linked', mode: 'cloud', nickname: res.nickname || '' };
  })();
  try {
    return await cloudLinkJob;
  } finally {
    cloudLinkJob = null;
  }
}

async function handle(message) {
  if (message.action === 'status') {
    const stored = await chrome.storage.local.get([
      'cloudToken',
      'cloudNickname',
      'token',
      'sharePublic',
      'autoSyncEnabled',
      'lastSiteSyncAt',
      'lastCanvasOrigin',
      'lastCanvasSchool',
      'lastPortalOrigin',
      'lastPortalLabel',
      'lastExamLogisticsAt',
      'lastExamLogisticsCount',
      'lastExamLogisticsPlatform',
      'lastTimeEditUrl',
      'focusTelemetryEnabled',
      'vaultMirrorEnabled',
      'vaultMirrorPath',
      'lastVaultSyncChanges',
    ]);
    const openTabs = await findOpenStudyTabs();
    const vaultMirrorStatus = (stored.vaultMirrorEnabled && await hasLocalDesktopPermission())
      ? await fetchVaultMirrorStatus(1400)
      : { available: false };
    const activeCanvasOrigin = openTabs.canvas?.url ? new URL(openTabs.canvas.url).origin : '';
    const canvasOrigin = isCanvasOrigin(activeCanvasOrigin)
      ? activeCanvasOrigin
      : isCanvasOrigin(stored.lastCanvasOrigin)
      ? stored.lastCanvasOrigin
      : DEFAULT_CANVAS_ORIGIN;
    const canvasSchool = isCanvasOrigin(activeCanvasOrigin)
      ? schoolLabelForOrigin(activeCanvasOrigin)
      : (stored.lastCanvasSchool || '');
    const activePortalOrigin = openTabs.portal?.url ? new URL(openTabs.portal.url).origin : '';
    const portalLabel = activePortalOrigin
      ? portalTitleForOrigin(activePortalOrigin, canvasSchool)
      : (canvasSchool === 'BI Oslo' ? 'BI Portal' : (stored.lastPortalLabel || 'Studentweb'));
    const portalUrl = openTabs.portal?.url || portalUrlForSchool(canvasSchool);
    const activeExamPortalTab = openTabs.examPortal || (isExamPortalOrigin(activePortalOrigin) ? openTabs.portal : null);
    const examPortalUrl = activeExamPortalTab?.url || examPortalUrlForSchool(canvasSchool);
    const defaultTimetableUrl = Object.hasOwn(TIMETABLE_URL_BY_SCHOOL, canvasSchool)
      ? TIMETABLE_URL_BY_SCHOOL[canvasSchool]
      : 'https://cloud.timeedit.net/';
    return {
      connectedCloud: Boolean(stored.cloudToken),
      nickname: stored.cloudNickname || '',
      connectedDesktop: Boolean(stored.token),
      sharePublic: stored.sharePublic !== false,
      autoSyncEnabled: stored.autoSyncEnabled !== false,
      lastSiteSyncAt: stored.lastSiteSyncAt || {},
      canvasOrigin,
      canvasSchool,
      portalLabel,
      portalUrl,
      examPortalUrl,
      lastExamLogisticsAt: Number(stored.lastExamLogisticsAt || 0),
      lastExamLogisticsCount: Number(stored.lastExamLogisticsCount || 0),
      lastExamLogisticsPlatform: stored.lastExamLogisticsPlatform || (/inspera/i.test(examPortalUrl) ? 'Inspera' : 'WISEflow'),
      examPortalTabOpen: Boolean(activeExamPortalTab),
      wiseflowTabOpen: Boolean(openTabs.wiseflow),
      timeeditUrl: openTabs.timeedit?.url || stored.lastTimeEditUrl || defaultTimetableUrl,
      focusTelemetryEnabled: Boolean(stored.focusTelemetryEnabled),
      vaultMirrorEnabled: Boolean(stored.vaultMirrorEnabled),
      vaultMirrorPath: vaultMirrorStatus?.vaultPath || stored.vaultMirrorPath || '',
      vaultMirrorStatus,
      lastVaultSyncChanges: stored.lastVaultSyncChanges || null,
      extensionVersion: chrome.runtime?.getManifest?.()?.version || '1.9.1',
      openSites: {
        canvas: Boolean(openTabs.canvas),
        portal: Boolean(openTabs.portal),
        timeedit: Boolean(openTabs.timeedit),
        ed: Boolean(openTabs.ed),
      },
    };
  }

  if (message.action === 'setFocusTelemetry') {
    const enabled = Boolean(message.enabled);
    await chrome.storage.local.set({ focusTelemetryEnabled: enabled });
    if (enabled) {
      chrome.alarms.create('studyOsFocusSample', { periodInMinutes: 0.5 });
      sampleActiveTabCategory().catch(() => {});
    } else {
      chrome.alarms.clear('studyOsFocusSample');
    }
    return { ok: true, enabled };
  }

  if (message.action === 'setSharePublic') {
    await chrome.storage.local.set({ sharePublic: Boolean(message.sharePublic) });
    return { ok: true };
  }

  if (message.action === 'setAutoSync') {
    await chrome.storage.local.set({ autoSyncEnabled: Boolean(message.autoSyncEnabled) });
    return { ok: true };
  }

  if (message.action === 'setVaultMirror') {
    const enabled = Boolean(message.enabled);
    if (!enabled) {
      await chrome.storage.local.set({ vaultMirrorEnabled: false });
      return { ok: true, enabled: false };
    }
    if (!(await hasLocalDesktopPermission())) {
      return { ok: false, error: 'Grant local Desktop (127.0.0.1) access in Chrome to enable Vault Auto-Sync.' };
    }
    const status = await fetchVaultMirrorStatus(2500);
    if (!status.available) {
      return { ok: false, error: 'Study-OS Desktop is not running on 127.0.0.1:8765. Launch Study-OS Desktop first.' };
    }
    if (!status.enabled) {
      return { ok: false, error: 'Turn on Local AI Vault Mirror in Study-OS Desktop Settings first.' };
    }
    try {
      const paired = await pairVaultMirror();
      await chrome.storage.local.set({
        vaultMirrorEnabled: true,
        vaultMirrorPath: paired.vaultPath || status.vaultPath || '',
      });
      return { ok: true, enabled: true, vaultPath: paired.vaultPath || status.vaultPath || '', status };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not pair with Study-OS Desktop Vault.' };
    }
  }

  if (message.action === 'disconnect') {
    await cloudLinkJob?.catch(() => {});
    await chrome.storage.local.remove([
      'cloudToken',
      'cloudNickname',
      'token',
      'vaultMirrorToken',
      'vaultMirrorEnabled',
      'vaultMirrorPath',
      'lastVaultSyncChanges',
      'pendingWiseflowLogistics',
      'lastWiseflowLogistics',
    ]);
    return { ok: true };
  }

  if (message.action === 'link') {
    const raw = String(message.code || '').trim();
    const compact = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (/^[A-Z2-9]{6}$/.test(compact)) {
      return linkCloud(compact);
    }
    if (/^[A-Za-z0-9_-]{20,64}$/.test(raw)) {
      const linked = await desktopRequest('link', { code: raw });
      if (!linked || !/^[A-Za-z0-9_-]{43}$/.test(linked.token)) {
        throw new Error('Open desktop Study-OS (127.0.0.1:8765) or use a 6-char device code from studyos.no.');
      }
      await chrome.storage.local.set({ token: linked.token });
      return { state: 'linked', mode: 'desktop' };
    }
    throw new Error('Enter a 6-character Study-OS pairing code (e.g. K7M-9P2).');
  }

  if (message.action === 'syncWiseflowLogistics') {
    return await syncWiseflowLogistics();
  }

  if (message.action === 'captureWiseflowSubmission') {
    return await captureWiseflowSubmission({ pushToStudyOs: Boolean(message.pushToStudyOs) });
  }

  if (message.action === 'syncAll' || message.action === 'sync') {
    const stored = await chrome.storage.local.get(['cloudToken', 'token', 'sharePublic']);
    if (!stored.cloudToken && !stored.token) return { state: 'pair' };
    const sharePublic = typeof message.sharePublic === 'boolean' ? message.sharePublic : stored.sharePublic !== false;
    if (!syncJob) syncJob = runSyncAll(sharePublic).finally(() => { syncJob = null; });
    return await syncJob;
  }

  return { error: 'Unknown action.' };
}

async function getRichConnectionStatus() {
  const info = await handle({ action: 'status' });
  return {
    connected: Boolean(info.connectedCloud || info.connectedDesktop),
    connectedCloud: Boolean(info.connectedCloud),
    nickname: info.nickname || '',
    autoSyncEnabled: Boolean(info.autoSyncEnabled),
    lastSiteSyncAt: info.lastSiteSyncAt || {},
    openSites: info.openSites || { canvas: false, portal: false, timeedit: false, ed: false },
    canvasSchool: info.canvasSchool || '',
    canvasOrigin: info.canvasOrigin || '',
  };
}

async function runSyncFromWeb(message = {}) {
  const stored = await chrome.storage.local.get(['cloudToken', 'token', 'sharePublic']);
  if (!stored.cloudToken && !stored.token) return { ok: false, state: 'pair', error: 'Extension is not connected yet.' };
  const sharePublic = typeof message.sharePublic === 'boolean' ? message.sharePublic : stored.sharePublic !== false;
  if (!syncJob) syncJob = runSyncAll(sharePublic).finally(() => { syncJob = null; });
  const res = await syncJob;
  const fresh = await getRichConnectionStatus();
  return { ok: res?.state === 'synced', ...res, status: fresh };
}

chrome.runtime.onMessageExternal.addListener((message, sender, respond) => {
  if (sender.id || sender.origin !== STUDY_OS_ORIGIN || sender.frameId !== 0) return false;
  if (!['connectionStatus', 'syncStatus', 'connectStudyOs', 'syncNow'].includes(message?.action)) return false;
  (async () => {
    try {
      if (message.action === 'connectStudyOs') {
        if (typeof message.code !== 'string' || !/^[A-Z2-9]{3}-[A-Z2-9]{3}$/.test(message.code)) {
          respond({ error: 'Invalid Study-OS pairing code.' });
          return;
        }
        await linkCloud(message.code.replace('-', ''), { fromStudyOs: true });
        if (message.syncAfter) {
          const syncResult = await runSyncFromWeb(message).catch((err) => ({ ok: false, error: err?.message || 'Sync failed.' }));
          respond({ connected: true, syncResult });
          return;
        }
        respond({ connected: true });
        return;
      }
      if (message.action === 'syncNow') {
        respond(await runSyncFromWeb(message));
        return;
      }
      if (message.action === 'syncStatus') {
        respond(await getRichConnectionStatus());
        return;
      }
      const { cloudToken } = await chrome.storage.local.get('cloudToken');
      respond({ connected: Boolean(cloudToken) });
    } catch (error) {
      respond({ error: error?.message || 'Could not connect Study-OS Sync.' });
    }
  })();
  return true;
});

const BRIDGE_ORIGINS = new Set([
  STUDY_OS_ORIGIN,
  'http://127.0.0.1:8765',
  'http://localhost:8765',
]);

function isTrustedBridgeSender(sender) {
  try {
    if (sender?.frameId !== undefined && sender.frameId !== 0) return false;
    const u = new URL(sender?.url || '');
    return BRIDGE_ORIGINS.has(u.origin);
  } catch {
    return false;
  }
}

// Tier 2 Opt-In On-Device Browser Focus Telemetry (strictly domain category totals — zero URLs/titles stored)
// Exclude Study-OS itself (studyos.no, localhost, 127.0.0.1) so in-app solvingSec/readingSec is never double-counted.
const STUDY_OS_SELF_HOST_RE = /^(?:(?:[a-z0-9-]+\.)*studyos\.no|localhost|127\.0\.0\.1)$/i;
const STUDY_HOST_RE = /^(?:canvas\.[a-z0-9-]+\.no|(?:[a-z0-9-]+\.)*(?:instructure\.com|mitt\.uib\.no|wiseflow\.net|inspera\.no|inspera\.com|oria\.no|leganto\.exlibrisgroup\.com|talis\.com|bi\.no|ntnu\.no|uio\.no|uib\.no|uia\.no|nhh\.no|oslomet\.no|uit\.no|uis\.no|nmbu\.no|usn\.no|hvl\.no|kristiania\.no|nord\.no|inn\.no|hiof\.no|mf\.no|vid\.no|aho\.no|nih\.no|khio\.no|edstem\.org|timeedit\.net|tp\.educloud\.no|tp\.uio\.no|colab\.research\.google\.com|github\.com|docs\.python\.org|pandas\.pydata\.org|matplotlib\.org|seaborn\.pydata\.org|dr-eriksen\.no|core-econ\.org))$/i;
const DISTRACT_HOST_RE = /(?:^|\.)(?:youtube\.com|youtu\.be|tiktok\.com|instagram\.com|x\.com|twitter\.com|reddit\.com|twitch\.tv|netflix\.com|facebook\.com|snapchat\.com|9gag\.com|vg\.no|dagbladet\.no)$/i;

function osloDateKeyExt(now = Date.now()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo' }).format(new Date(now));
  } catch {
    return new Date(now).toISOString().slice(0, 10);
  }
}

async function sampleActiveTabCategory() {
  const { focusTelemetryEnabled, focusTelemetryDaily } = await chrome.storage.local.get([
    'focusTelemetryEnabled',
    'focusTelemetryDaily',
  ]);
  if (!focusTelemetryEnabled) return;
  const hasTabsPerm = await chrome.permissions.contains({ permissions: ['tabs'] }).catch(() => false);
  if (!hasTabsPerm) return;
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
  const urlStr = tabs?.[0]?.url || '';
  if (!/^https?:/i.test(urlStr)) return;
  let host = '';
  try { host = new URL(urlStr).hostname.toLowerCase(); } catch { return; }
  if (STUDY_OS_SELF_HOST_RE.test(host)) return;
  const bucket = STUDY_HOST_RE.test(host) ? 'studySec' : DISTRACT_HOST_RE.test(host) ? 'distractSec' : 'otherSec';
  const day = osloDateKeyExt();
  const daily = (focusTelemetryDaily && typeof focusTelemetryDaily === 'object') ? { ...focusTelemetryDaily } : {};
  const row = daily[day] ? { ...daily[day] } : { studySec: 0, distractSec: 0, otherSec: 0 };
  row[bucket] = Math.min(86400, (Number(row[bucket]) || 0) + 30);
  daily[day] = row;
  const keys = Object.keys(daily).sort();
  while (keys.length > 30) delete daily[keys.shift()];
  await chrome.storage.local.set({ focusTelemetryDaily: daily });
}

chrome.alarms?.onAlarm?.addListener((alarm) => {
  if (alarm?.name === 'studyOsFocusSample') {
    sampleActiveTabCategory().catch(() => {});
  } else if (alarm?.name === 'studyOsClearBadge') {
    clearStaleBadgeIfNeeded().catch(() => {});
  }
});

(async () => {
  try {
    const { focusTelemetryEnabled } = await chrome.storage.local.get(['focusTelemetryEnabled']);
    if (focusTelemetryEnabled) {
      const existing = await chrome.alarms?.get?.('studyOsFocusSample').catch(() => null);
      if (!existing) {
        chrome.alarms?.create?.('studyOsFocusSample', { periodInMinutes: 0.5 });
      }
    }
    await clearStaleBadgeIfNeeded();
  } catch {}
})();

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.action === 'getSyncStatus' && isTrustedBridgeSender(sender)) {
    (async () => {
      try {
        respond({ ok: true, ...(await getRichConnectionStatus()) });
      } catch {
        respond({ ok: false });
      }
    })();
    return true;
  }
  if (message?.action === 'bridgeConnectAndSync' && isTrustedBridgeSender(sender)) {
    (async () => {
      try {
        if (message.code) {
          if (typeof message.code !== 'string' || !/^[A-Z2-9]{3}-[A-Z2-9]{3}$/.test(message.code)) {
            respond({ ok: false, error: 'Invalid Study-OS pairing code.' });
            return;
          }
          await linkCloud(message.code.replace('-', ''), { fromStudyOs: true });
        }
        const syncResult = message.syncAfter !== false ? await runSyncFromWeb(message) : null;
        respond({ ok: true, connected: true, status: await getRichConnectionStatus(), syncResult });
      } catch (error) {
        respond({ ok: false, error: error?.message || 'Could not connect or sync.' });
      }
    })();
    return true;
  }
  if (message?.action === 'bridgeSyncNow' && isTrustedBridgeSender(sender)) {
    (async () => {
      try {
        respond(await runSyncFromWeb(message));
      } catch (error) {
        if (error?.needsPair) {
          await chrome.storage.local.remove(['cloudToken', 'cloudNickname']).catch(() => {});
        }
        respond({ ok: false, needsPair: Boolean(error?.needsPair), error: error?.message || 'Sync failed.' });
      }
    })();
    return true;
  }
  if (message?.action === 'getFocusTelemetry' && isTrustedBridgeSender(sender)) {
    (async () => {
      try {
        const d = await chrome.storage.local.get(['focusTelemetryEnabled', 'focusTelemetryDaily']);
        respond({ ok: true, enabled: Boolean(d.focusTelemetryEnabled), daily: d.focusTelemetryDaily || {} });
      } catch {
        respond({ ok: false, daily: {} });
      }
    })();
    return true;
  }
  if (message?.action === 'captureWiseflowSubmission' && isTrustedBridgeSender(sender)) {
    (async () => {
      try {
        await clearStaleBadgeIfNeeded();
        const result = await captureWiseflowSubmission({ pushToStudyOs: false });
        respond(result);
      } catch (error) {
        respond({ ok: false, error: error?.message || 'Could not capture submitted WISEflow paper.' });
      }
    })();
    return true;
  }
  if (message?.action === 'getPendingWiseflowReceipt' && isTrustedBridgeSender(sender)) {
    const p = pendingWiseflowReceiptMem && pendingWiseflowReceiptMem.expiresAt > Date.now() ? pendingWiseflowReceiptMem : null;
    if (!p) pendingWiseflowReceiptMem = null;
    respond({ ok: true, pending: p });
    return false;
  }
  if (message?.action === 'ackWiseflowReceipt' && isTrustedBridgeSender(sender)) {
    if (pendingWiseflowReceiptMem && (!message.batchId || pendingWiseflowReceiptMem.batchId === message.batchId)) {
      pendingWiseflowReceiptMem = null;
    }
    respond({ ok: true });
    return false;
  }
  if (message?.action === 'syncWiseflowLogistics' && isTrustedBridgeSender(sender)) {
    (async () => {
      try {
        await clearStaleBadgeIfNeeded();
        const result = await syncWiseflowLogistics();
        respond(result);
      } catch (error) {
        respond({ ok: false, loginUrl: WISEFLOW_LOGIN_URL, error: error?.message || 'Could not pull WISEflow exam seats.' });
      }
    })();
    return true;
  }
  if (message?.action === 'getPendingWiseflowLogistics' && isTrustedBridgeSender(sender)) {
    (async () => {
      try {
        const { pendingWiseflowLogistics = null } = await chrome.storage.local.get('pendingWiseflowLogistics');
        if (pendingWiseflowLogistics && Array.isArray(pendingWiseflowLogistics.items) && pendingWiseflowLogistics.items.length) {
          respond({ ok: true, pending: pendingWiseflowLogistics });
        } else {
          respond({ ok: true, pending: null });
        }
      } catch {
        respond({ ok: false, pending: null });
      }
    })();
    return true;
  }
  if (message?.action === 'ackWiseflowLogistics' && isTrustedBridgeSender(sender)) {
    (async () => {
      try {
        const { pendingWiseflowLogistics = null } = await chrome.storage.local.get('pendingWiseflowLogistics');
        if (pendingWiseflowLogistics && (!message.batchId || pendingWiseflowLogistics.batchId === message.batchId)) {
          await chrome.storage.local.remove('pendingWiseflowLogistics');
        }
        respond({ ok: true });
      } catch {
        respond({ ok: false });
      }
    })();
    return true;
  }
  if (message?.action === 'fetchCanvasFile' && isTrustedBridgeSender(sender)) {
    (async () => {
      try {
        await clearStaleBadgeIfNeeded();
        const result = await fetchCanvasFileDirect(message.courseId, message.fileId, message.canvasOrigin || '');
        respond(result);
      } catch (error) {
        respond({ ok: false, error: error?.message || 'Could not load PDF from Canvas.' });
      }
    })();
    return true;
  }
  if (sender.url !== chrome.runtime.getURL('popup.html')) return false;
  (async () => {
    try {
      await clearStaleBadgeIfNeeded();
      const result = await handle(message);
      respond(result);
    } catch (error) {
      if (error?.needsPair && (message?.action === 'syncAll' || message?.action === 'sync')) {
        await chrome.storage.local.remove(['cloudToken', 'cloudNickname']).catch(() => {});
      }
      if (error?.needsDesktopPair) await chrome.storage.local.remove('token').catch(() => {});
      respond({ error: error?.message || 'Sync failed.', needsPair: Boolean(error?.needsPair) });
    }
  })();
  return true;
});
