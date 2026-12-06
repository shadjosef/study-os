// Live official Norwegian Exam Format & Weighting API (`GET /courses/exam-format`).
// Pure Web APIs, zero npm dependencies, prototype-safe maps, strictly allowlisted
// official Norwegian university hosts (zero SSRF), D1 community fallback across all
// 21 institutions, and 24h neutral Cloudflare Edge Cache without CORS/auth leakage.

import { cleanExamFormat, cleanOfficialAcademicUrl } from './courses.mjs';

const EXAM_FORMAT_USER_AGENT = 'StudyOS/1.0 (+https://studyos.no)';
const EXAM_FORMAT_TIMEOUT_MS = 5_000;
const MAX_REDIRECTS = 4;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_HTML_CHARS = 350_000;
const MAX_HTML_BYTES = 450_000;
const IGNORABLE_HTML_TAGS = ['script', 'style', 'noscript', 'template'];
const EDGE_CACHE_CONTROL = 'public, max-age=86400'; // 24 hours
const MAX_SUMMARY_CHARS = 260;
const MAX_AIDS_CHARS = 140;
const MAX_PARTS = 6;

const INST_RE = /^[0-9]{3,6}$/;
const COURSE_CODE_RE = /^[A-Za-z0-9ÆØÅæøå][A-Za-z0-9ÆØÅæøå _-]{1,23}$/;
const HAS_LETTER_RE = /[A-Za-zÆØÅæøå]/;

const ALLOWED_UPSTREAM_HOSTS = new Set([
  'www.ntnu.no',
  'www.uib.no',
  'student.oslomet.no',
  'www.uio.no',
  'www.uia.no',
]);

const RAW_INST_LIST = [
  { inst: '8241', school: 'BI Oslo', slug: 'BI', liveParser: null, sourceLabel: 'BI Emnebeskrivelse' },
  { inst: '1150', school: 'NTNU', slug: 'NTNU', liveParser: 'ntnu', sourceLabel: 'NTNU Emnebeskrivelse' },
  { inst: '1110', school: 'UiO', slug: 'UIO', liveParser: 'uio', sourceLabel: 'UiO Emnebeskrivelse' },
  { inst: '1120', school: 'UiB', slug: 'UIB', liveParser: 'uib', sourceLabel: 'UiB Emnebeskrivelse' },
  { inst: '1171', school: 'UiA', slug: 'UIA', liveParser: 'uia', sourceLabel: 'UiA Emnebeskrivelse' },
  { inst: '1240', school: 'NHH', slug: 'NHH', liveParser: null, sourceLabel: 'NHH Emnebeskrivelse' },
  { inst: '1175', school: 'OsloMet', slug: 'OSLOMET', liveParser: 'oslomet', sourceLabel: 'OsloMet Emnebeskrivelse' },
  { inst: '1130', school: 'UiT', slug: 'UIT', liveParser: null, sourceLabel: 'UiT Emnebeskrivelse' },
  { inst: '1173', school: 'NMBU', slug: 'NMBU', liveParser: null, sourceLabel: 'NMBU Emnebeskrivelse' },
  { inst: '1160', school: 'UiS', slug: 'UIS', liveParser: null, sourceLabel: 'UiS Emnebeskrivelse' },
  { inst: '1176', school: 'USN', slug: 'USN', liveParser: null, sourceLabel: 'USN Emnebeskrivelse' },
  { inst: '0238', school: 'HVL', slug: 'HVL', liveParser: null, sourceLabel: 'HVL Emnebeskrivelse' },
  { inst: '8253', school: 'Kristiania', slug: 'HK', liveParser: null, sourceLabel: 'Kristiania Emnebeskrivelse' },
  { inst: '1174', school: 'Nord', slug: 'NORD', liveParser: null, sourceLabel: 'Nord Emnebeskrivelse' },
  { inst: '1177', school: 'INN', slug: 'INN', liveParser: null, sourceLabel: 'INN Emnebeskrivelse' },
  { inst: '0256', school: 'HiØ', slug: 'HIOF', liveParser: null, sourceLabel: 'HiØ Emnebeskrivelse' },
  { inst: '8221', school: 'MF', slug: 'MF', liveParser: null, sourceLabel: 'MF Emnebeskrivelse' },
  { inst: '8208', school: 'VID', slug: 'VID', liveParser: null, sourceLabel: 'VID Emnebeskrivelse' },
  { inst: '1220', school: 'AHO', slug: 'AHO', liveParser: null, sourceLabel: 'AHO Emnebeskrivelse' },
  { inst: '1260', school: 'NIH', slug: 'NIH', liveParser: null, sourceLabel: 'NIH Emnebeskrivelse' },
  { inst: '6220', school: 'KHiO', slug: 'KHIO', liveParser: null, sourceLabel: 'KHiO Emnebeskrivelse' },
];

export const INST_META = Object.create(null);
for (const entry of RAW_INST_LIST) {
  INST_META[entry.inst] = Object.freeze(entry);
}
Object.freeze(INST_META);

const INST_CODE_ALIASES = Object.assign(Object.create(null), {
  '238': '0238',
  '256': '0256',
  '0260': '1177',
  '0266': '1177',
});
Object.freeze(INST_CODE_ALIASES);

const OFFICIAL_URL_BUILDERS = Object.assign(Object.create(null), {
  '8241': (enc) => `https://www.bi.no/finn/?q=${enc}`,
  '1150': (enc) => `https://www.ntnu.no/studier/emner/${enc}`,
  '1110': (enc) => `https://www.uio.no/?vrtx=searchuio&query=${enc}`,
  '1120': (_enc, encLower) => `https://www.uib.no/studier/emner/${encLower}`,
  '1171': (_enc, encLower) => `https://www.uia.no/studier/emner/2026/host/${encLower}.html`,
  '1240': (enc) => `https://www.nhh.no/sok/?q=${enc}`,
  '1175': (enc) => `https://student.oslomet.no/studier/-/studieinfo/emne/${enc}`,
  '1130': (enc) => `https://uit.no/utdanning/emner?p_searchstring=${enc}`,
  '1173': (enc) => `https://www.nmbu.no/emner/${enc}`,
  '1160': (enc) => `https://www.uis.no/nb/emne-og-studiesok?q=${enc}`,
  '1176': (enc) => `https://www.usn.no/studier/studie-og-emneplaner/?q=${enc}`,
  '0238': (enc) => `https://www.hvl.no/studier/studietilbud/emne/${enc}/`,
  '8253': (_enc, encLower) => `https://www.kristiania.no/studier/emnebeskrivelse/${encLower}/`,
  '1174': (_enc, encLower) => `https://www.nord.no/studier/emner/${encLower}`,
  '1177': (enc) => `https://www.inn.no/studier/emner/?q=${enc}`,
  '0256': (enc) => `https://www.hiof.no/studier/emner/?q=${enc}`,
  '8221': (enc) => `https://www.mf.no/studier/emner?q=${enc}`,
  '8208': (enc) => `https://www.vid.no/studier/emner/?q=${enc}`,
  '1220': (enc) => `https://www.aho.no/no/studier/emne?q=${enc}`,
  '1260': (enc) => `https://www.nih.no/studier/emner/?q=${enc}`,
  '6220': (enc) => `https://khio.no/studier?q=${enc}`,
});
Object.freeze(OFFICIAL_URL_BUILDERS);

// Prototype-safe verified BI Oslo exam format seed map
export const BI_VERIFIED_SEEDS = Object.create(null);
BI_VERIFIED_SEEDS['8241:EXC3420'] = Object.freeze({
  inst: '8241',
  code: 'EXC3420',
  shortLabel: 'School Exam 3h · 100%',
  primaryType: 'school',
  isHomeExam: false,
  homeExamPct: null,
  duration: '3h',
  aids: 'BI-approved calculator',
  parts: Object.freeze([
    Object.freeze({
      type: 'school',
      label: 'WISEflow Digital School Exam (1/3 MCQ · 1/3 Short · 1/3 Case)',
      weightPct: 100,
      duration: '3h',
    }),
  ]),
  summary: '3-hour WISEflow digital school exam (100%): 1/3 MCQ, 1/3 short-answer, and 1/3 case questions.',
  officialUrl: 'https://www.bi.no/finn/?q=EXC3420',
  source: 'BI Study-OS Verified',
});
BI_VERIFIED_SEEDS['8241:EXC3430'] = Object.freeze({
  inst: '8241',
  code: 'EXC3430',
  shortLabel: 'School Exam 3h · 100%',
  primaryType: 'school',
  isHomeExam: false,
  homeExamPct: null,
  duration: '3h',
  aids: 'Closed book · no formula sheet',
  parts: Object.freeze([
    Object.freeze({
      type: 'school',
      label: 'WISEflow FLOWmulti (10 MCQs + 4 Exercises, 180 pts)',
      weightPct: 100,
      duration: '3h',
    }),
  ]),
  summary: '3-hour closed-book WISEflow FLOWmulti school exam (100%): 10 MCQs and 4 accounting exercises (180 pts).',
  officialUrl: 'https://www.bi.no/finn/?q=EXC3430',
  source: 'BI Study-OS Verified',
});
BI_VERIFIED_SEEDS['8241:EXC3460'] = Object.freeze({
  inst: '8241',
  code: 'EXC3460',
  shortLabel: 'School Exam 3h · 100% MCQ',
  primaryType: 'school',
  isHomeExam: false,
  homeExamPct: null,
  duration: '3h',
  aids: 'Closed book',
  parts: Object.freeze([
    Object.freeze({
      type: 'school',
      label: 'WISEflow Digital School Exam (50 MCQs)',
      weightPct: 100,
      duration: '3h',
    }),
  ]),
  summary: '3-hour closed-book WISEflow digital school exam (100%) consisting of 50 multiple-choice questions.',
  officialUrl: 'https://www.bi.no/finn/?q=EXC3460',
  source: 'BI Study-OS Verified',
});
BI_VERIFIED_SEEDS['8241:EBA3400'] = Object.freeze({
  inst: '8241',
  code: 'EBA3400',
  shortLabel: 'Home Exam 3h · 40%',
  primaryType: 'mixed',
  isHomeExam: true,
  homeExamPct: 40,
  duration: '3h',
  aids: '7-package Python whitelist · no AI tools',
  parts: Object.freeze([
    Object.freeze({
      type: 'home',
      label: 'Home Exam 2 (Jupyter .ipynb + Device Monitor)',
      weightPct: 40,
      duration: '3h',
    }),
    Object.freeze({
      type: 'assignment',
      label: 'Coursework / Home Exam 1',
      weightPct: 60,
      duration: '',
    }),
  ]),
  summary: '40% 3-hour Python home exam (Jupyter .ipynb + Device Monitor, 7-package whitelist, no AI tools) + 60% coursework / Home Exam 1.',
  officialUrl: 'https://www.bi.no/finn/?q=EBA3400',
  source: 'BI Study-OS Verified',
});
BI_VERIFIED_SEEDS['8241:EBA1181'] = Object.freeze({
  inst: '8241',
  code: 'EBA1181',
  shortLabel: 'School Exam 3h · 100%',
  primaryType: 'school',
  isHomeExam: false,
  homeExamPct: null,
  duration: '3h',
  aids: 'BI-approved calculator & ruler',
  parts: Object.freeze([
    Object.freeze({
      type: 'school',
      label: 'Written / Digital School Exam (12 problems)',
      weightPct: 100,
      duration: '3h',
    }),
  ]),
  summary: '3-hour written/digital school exam (100%) with 12 mathematics problems; BI-approved calculator and ruler allowed.',
  officialUrl: 'https://www.bi.no/finn/?q=EBA1181',
  source: 'BI Study-OS Verified',
});
Object.freeze(BI_VERIFIED_SEEDS);

const BI_SEED_ALIASES = Object.assign(Object.create(null), {
  '8241:EBA1180': '8241:EBA1181',
});
Object.freeze(BI_SEED_ALIASES);

const TYPE_SHORT_NAMES = Object.assign(Object.create(null), {
  school: 'School Exam',
  home: 'Home Exam',
  portfolio: 'Portfolio',
  oral: 'Oral Exam',
  assignment: 'Assignment',
});

const NTNU_AID_CODE_LABELS = Object.assign(Object.create(null), {
  A: 'Alle hjelpemidler (A)',
  B: 'Alle trykte og håndskrevne · enkel kalkulator (B)',
  C: 'Bestemte hjelpemidler · enkel kalkulator (C)',
  D: 'Ingen trykte · bestemt enkel kalkulator (D)',
  E: 'Ingen hjelpemidler (E)',
  F: 'Spesifiserte hjelpemidler (F)',
});

export function resolveInstMeta(rawInst) {
  if (typeof rawInst !== 'string') return null;
  const trimmed = rawInst.trim();
  if (!INST_RE.test(trimmed)) return null;
  const canonical = Object.hasOwn(INST_CODE_ALIASES, trimmed) ? INST_CODE_ALIASES[trimmed] : trimmed;
  return Object.hasOwn(INST_META, canonical) ? INST_META[canonical] : null;
}

export function cleanExamCourseCode(rawCode) {
  if (typeof rawCode !== 'string') return '';
  const trimmed = rawCode.trim().replace(/\s+/g, '');
  if (!COURSE_CODE_RE.test(trimmed) || !HAS_LETTER_RE.test(trimmed)) return '';
  return trimmed.toUpperCase();
}

export function compactCourseCode(code) {
  return String(code || '').toUpperCase().replace(/[\s_-]+/g, '');
}

export function officialUrlForCourse(inst, code) {
  const meta = resolveInstMeta(inst);
  if (!meta) return '';
  const enc = encodeURIComponent(code);
  const encLower = encodeURIComponent(code.toLowerCase());
  const fn = Object.hasOwn(OFFICIAL_URL_BUILDERS, meta.inst) ? OFFICIAL_URL_BUILDERS[meta.inst] : null;
  return fn ? fn(enc, encLower) : '';
}

export function lookupVerifiedSeed(inst, code) {
  const meta = resolveInstMeta(inst);
  const norm = cleanExamCourseCode(code);
  if (!meta || !norm) return null;
  const compact = compactCourseCode(norm);
  const rawKey = `${meta.inst}:${compact}`;
  const seedKey = Object.hasOwn(BI_VERIFIED_SEEDS, rawKey)
    ? rawKey
    : (Object.hasOwn(BI_SEED_ALIASES, rawKey) ? BI_SEED_ALIASES[rawKey] : '');
  if (!seedKey || !Object.hasOwn(BI_VERIFIED_SEEDS, seedKey)) return null;
  const seed = BI_VERIFIED_SEEDS[seedKey];
  return {
    ok: true,
    degraded: false,
    inst: meta.inst,
    code: norm,
    shortLabel: seed.shortLabel,
    primaryType: seed.primaryType,
    isHomeExam: seed.isHomeExam,
    homeExamPct: seed.homeExamPct,
    duration: seed.duration,
    aids: seed.aids,
    parts: seed.parts.map((p) => ({ ...p })),
    summary: seed.summary,
    officialUrl: seed.officialUrl,
    source: seed.source,
  };
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&aelig;/g, 'æ')
    .replace(/&AElig;/g, 'Æ')
    .replace(/&oslash;/g, 'ø')
    .replace(/&Oslash;/g, 'Ø')
    .replace(/&aring;/g, 'å')
    .replace(/&Aring;/g, 'Å')
    .replace(/&#(\d+);/g, (_, dec) => {
      const n = Number(dec);
      return Number.isInteger(n) && n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isInteger(n) && n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    });
}

function stripHtmlComments(html) {
  if (typeof html !== 'string' || !html.includes('<!--')) return html || '';
  const parts = [];
  let pos = 0;
  while (pos < html.length) {
    const start = html.indexOf('<!--', pos);
    if (start === -1) {
      parts.push(html.slice(pos));
      break;
    }
    parts.push(html.slice(pos, start), ' ');
    const end = html.indexOf('-->', start + 4);
    if (end === -1) break;
    pos = end + 3;
  }
  return parts.join('');
}

function stripIgnorableTagBlocks(html) {
  if (typeof html !== 'string' || !html) return '';
  const lower = html.toLowerCase();
  if (
    !lower.includes('<script') &&
    !lower.includes('<style') &&
    !lower.includes('<noscript') &&
    !lower.includes('<template')
  ) {
    return html;
  }
  const parts = [];
  let chunkStart = 0;
  let scanPos = 0;
  const len = html.length;
  while (scanPos < len) {
    const lt = lower.indexOf('<', scanPos);
    if (lt === -1) break;
    let matchedTag = '';
    for (const tag of IGNORABLE_HTML_TAGS) {
      if (lower.startsWith(tag, lt + 1)) {
        const afterNameIdx = lt + 1 + tag.length;
        const ch = afterNameIdx < len ? lower.charCodeAt(afterNameIdx) : 0;
        if (
          afterNameIdx >= len ||
          ch === 62 || // '>'
          ch === 47 || // '/'
          ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 12
        ) {
          matchedTag = tag;
          break;
        }
      }
    }
    if (!matchedTag) {
      scanPos = lt + 1;
      continue;
    }
    const openEnd = lower.indexOf('>', lt + 1 + matchedTag.length);
    if (openEnd === -1) {
      parts.push(html.slice(chunkStart, lt), ' ');
      chunkStart = len;
      break;
    }
    parts.push(html.slice(chunkStart, lt), ' ');
    if (lower.charCodeAt(openEnd - 1) === 47) {
      chunkStart = openEnd + 1;
      scanPos = chunkStart;
      continue;
    }
    const closePrefix = `</${matchedTag}`;
    let searchFrom = openEnd + 1;
    let closedAt = -1;
    while (searchFrom < len) {
      const closeStart = lower.indexOf(closePrefix, searchFrom);
      if (closeStart === -1) break;
      const afterCloseName = closeStart + closePrefix.length;
      const ch = afterCloseName < len ? lower.charCodeAt(afterCloseName) : 0;
      if (
        afterCloseName < len &&
        (ch === 62 || ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 12)
      ) {
        const closeEnd = lower.indexOf('>', afterCloseName);
        if (closeEnd !== -1) {
          closedAt = closeEnd + 1;
        }
        break;
      }
      searchFrom = afterCloseName;
    }
    if (closedAt === -1) {
      chunkStart = len;
      break;
    }
    chunkStart = closedAt;
    scanPos = closedAt;
  }
  if (chunkStart < len) {
    parts.push(html.slice(chunkStart));
  }
  return parts.join('');
}

export function htmlToLines(rawHtml) {
  if (typeof rawHtml !== 'string' || !rawHtml) return '';
  let s = stripHtmlComments(stripIgnorableTagBlocks(rawHtml))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|section|article|dd|dt|td|th|summary|blockquote)>/gi, '\n')
    .replace(/<[^<>]+>/g, ' ');
  if (s.includes('&')) s = decodeHtmlEntities(s);
  return s
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanInline(raw, maxLen = 260) {
  const s = htmlToLines(raw).replace(/\s+/g, ' ').trim();
  if (s.length <= maxLen) return s;
  const cut = s.slice(0, maxLen - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > maxLen * 0.65 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

// ---------------------------------------------------------------------------
// Norwegian + English Assessment Text Parser
// ---------------------------------------------------------------------------

const HOME_EXAM_RE = /\b(?:(?:individuell|skriftlig|skriftleg|digital|åpen|open[\s-]book|multiple[\s-]choice)\s+){0,3}(?:hjemmeeksamen(?:er)?|heimeeksamen(?:ar)?|heimeksamen(?:ar)?|hjemmeprøve|home\s+exam(?:ination)?s?|take[\s-]home(?:\s+exam(?:ination)?)?)\b|\beksamen\s+hjemme\b/i;
const PORTFOLIO_RE = /\b(?:mappevurdering(?:en|a)?|mappeeksamen(?:en)?|mappeinnlevering(?:er|ar)?|portfolio(?:\s+(?:exam(?:ination)?|assessment|evaluation))?)\b/i;
const ORAL_RE = /\b(?:muntlig(?:\s+(?:eksamen|prøve|høring|presentasjon|vurdering))?|munnleg(?:\s+(?:eksamen|prøve|vurdering))?|oral\s+(?:exam(?:ination)?|assessment|presentation|defen[cs]e))\b/i;
const SCHOOL_EXAM_RE = /\b(?:(?:avsluttende|individuell|digital|skriftlig|skriftleg|inspera|wiseflow)\s+){0,3}(?:skoleeksamen|skuleeksamen|school\s+exam(?:ination)?)\b|\b(?:(?:avsluttende|individuell|digital)\s+){0,2}(?:skriftlig|skriftleg)(?:\s+digital)?\s+(?:eksamen|prøve)\b|\b(?:written(?:\s+digital)?(?:\s+school)?\s+exam(?:ination)?|eksamen\s+under\s+tilsyn|supervised\s+(?:written\s+)?exam(?:ination)?|invigilated\s+exam(?:ination)?|digital\s+eksamen\s+på\s+campus)\b/i;
const ASSIGNMENT_RE = /\b(?:semesteroppgav(?:e|er|en|a)|semesteroppgåv(?:e|er|a)|prosjektoppgav(?:e|er|en|a)|prosjektoppgåv(?:e|er|a)|prosjektarbeid(?:et)?|prosjektrapport(?:en)?|prosjekt(?:innlevering)?|skriftlig\s+(?:arbeid|innlevering|oppgave)|skriftleg\s+(?:arbeid|innlevering|oppgåve)|innlevering(?:s?oppgav(?:e|er|en)|er|ar|en)?|øving(?:er|ar|s?opplegg)?|bacheloroppgav(?:e|en)|masteroppgav(?:e|en)|term\s+paper|coursework|group\s+(?:project|assignment|work)|case\s+(?:study|report|assignment)|project(?:\s+(?:work|report|assignment))?|assignments?|essay|thesis)\b/i;

const PREREQ_CLAUSE_RE = /(?:obligatorisk(?:e)?\s+(?:oppgav(?:e|er)|arbeidskrav|aktivitet(?:er)?|innlevering(?:er|ar)?|øving(?:er|ar)?|undervisning|oppmøte)|arbeidskrav(?:et|ene)?|mandatory\s+(?:assignments?|activities|coursework|requirements?)|compulsory\s+(?:assignments?|activities|requirements?))[^.\n;]{0,140}(?:må\s+være\s+godkjent|må\s+vere\s+godkjent|må\s+bestås|must\s+be\s+(?:approved|passed|completed)|for\s+å\s+(?:kunne\s+)?gå\s+opp\s+til\s+eksamen|to\s+(?:sit|take)\s+the\s+exam|forutsetning)|\b(?:både|alle|samtlige|both|all)\b[^.\n;]{0,120}\b(?:må\s+(?:være|vere)\s+(?:bestått|godkjent)|must\s+be\s+(?:passed|approved))\b/i;
const RESIT_SENTENCE_RE = /^(?:ny\s+(?:og\s+utsatt\s+)?eksamen|utsatt\s+eksamen|kontinuasjonseksamen|gjentak|rett\s+til\s+ny\s+vurdering|som\s+eksamensforsøk\s+i\s+dette\s+emnet|re[\s-]?sit|deferred\s+exam|new\s+exam)/i;
const PORTFOLIO_ELAB_RE = /\b(?:mappa|mappen|mappevurdering(?:en|a)?|the\s+portfolio|portfolio)\s+(?:består\s+av|inneholder|inkluderer|omfatter|consists?\s+of|includes?)\b/i;

function detectExamType(segment) {
  if (!segment) return null;
  if (HOME_EXAM_RE.test(segment)) return 'home';
  if (PORTFOLIO_RE.test(segment)) return 'portfolio';
  if (ORAL_RE.test(segment)) return 'oral';
  if (SCHOOL_EXAM_RE.test(segment)) return 'school';
  if (ASSIGNMENT_RE.test(segment)) return 'assignment';
  return null;
}

function hasAnyExamType(segment) {
  return detectExamType(segment) !== null;
}

function extractWeightPct(segment) {
  if (!segment) return null;
  // 1. Explicit percentage (e.g. 40%, 60 %, 100%) — ignore pass/attendance thresholds
  const pctRe = /(\d{1,3})\s*%/g;
  let m;
  while ((m = pctRe.exec(segment)) !== null) {
    const val = Number(m[1]);
    if (!Number.isFinite(val) || val <= 0 || val > 100) continue;
    const before = segment.slice(Math.max(0, m.index - 24), m.index).toLowerCase();
    const after = segment.slice(m.index + m[0].length, m.index + m[0].length + 32).toLowerCase();
    if (/(?:minst|minimum|at\s+least|over|under|oppmøte|attendance|krav\s+om)\s*$/.test(before)) continue;
    if (/^\s*(?:riktig|korrekt|for\s+å\s+bestå|to\s+pass|oppmøte|attendance|av\s+oppgavene\s+må)/.test(after)) continue;
    return val;
  }
  // 2. Out-of-100 fraction (NTNU style: 100/100, 40/100, 60 / 100)
  const over100 = segment.match(/(?:^|[^\d/])(\d{1,3})\s*\/\s*100(?=$|[^\d/])/);
  if (over100) {
    const val = Number(over100[1]);
    if (Number.isFinite(val) && val > 0 && val <= 100) return val;
  }
  // 3. Simple fractions (e.g. 1/3, 2/3, 1/2, 1/4, 3/4) — avoid dates like 24/09 or 1/3/2026
  const fracRe = /(?:^|[^\d/.])([1-9])\s*\/\s*([2-9]|10)(?=$|[^\d/.])/g;
  while ((m = fracRe.exec(segment)) !== null) {
    const num = Number(m[1]);
    const den = Number(m[2]);
    if (num > 0 && num < den) {
      return Math.round((num / den) * 100);
    }
  }
  return null;
}

function extractDuration(segment) {
  if (!segment) return '';
  // Hours: 3 timer, 4 timar, 48 timer, 3-hour, 72 hours, 3.5 timer, 4h, 3t
  const hrMatch = segment.match(/(?<![A-Za-zÆØÅæøå0-9])(\d{1,3}(?:[.,]5)?)\s*-?\s*(?:timers?|timars?|timer|timar|time|hours?|hrs?)(?![A-Za-zÆØÅæøå])/i);
  if (hrMatch) {
    const num = Number(hrMatch[1].replace(',', '.'));
    if (Number.isFinite(num) && num >= 0.5 && num <= 336) {
      return `${Number.isInteger(num) ? num : num}h`;
    }
  }
  const shortHr = segment.match(/(?<![A-Za-zÆØÅæøå0-9])(\d{1,3}(?:[.,]5)?)\s*([ht])(?![A-Za-zÆØÅæøå0-9])/i);
  if (shortHr) {
    const num = Number(shortHr[1].replace(',', '.'));
    if (Number.isFinite(num) && num >= 1 && num <= 168) {
      return `${Number.isInteger(num) ? num : num}h`;
    }
  }
  // Days: 3 dager, 3 dagar, 3 days, 2 døgn
  const dayMatch = segment.match(/(?<![A-Za-zÆØÅæøå0-9])(\d{1,2})\s*-?\s*(?:dagers?|dagars?|dager|dagar|dag|døgn|døger|days?)(?![A-Za-zÆØÅæøå])/i);
  if (dayMatch) {
    const num = Number(dayMatch[1]);
    if (Number.isFinite(num) && num >= 1 && num <= 30) return `${num}d`;
  }
  // Weeks: 1 uke, 2 uker, 2 weeks
  const weekMatch = segment.match(/(?<![A-Za-zÆØÅæøå0-9])(\d{1,2})\s*-?\s*(?:ukers?|vekers?|uker|veker|uke|veke|weeks?)(?![A-Za-zÆØÅæøå])/i);
  if (weekMatch) {
    const num = Number(weekMatch[1]);
    if (Number.isFinite(num) && num >= 1 && num <= 16) return `${num}w`;
  }
  // Minutes: 30 minutter, 30 min
  const minMatch = segment.match(/(?<![A-Za-zÆØÅæøå0-9])(\d{2,3})\s*-?\s*(?:minutter|minuttar|minutt|minutes?|mins?)(?![A-Za-zÆØÅæøå])/i);
  if (minMatch) {
    const num = Number(minMatch[1]);
    if (Number.isFinite(num) && num >= 10 && num <= 240) return `${num}m`;
  }
  return '';
}

function extractAidsFromText(rawText, explicitAidsText = '') {
  const dedicated = cleanInline(explicitAidsText, MAX_AIDS_CHARS);
  if (dedicated) {
    const codeM = dedicated.match(/\b(?:hjelpemiddelkode|kode)\s*:?\s*([A-F])\b/i);
    if (codeM && dedicated.length <= 16) {
      const letter = codeM[1].toUpperCase();
      return Object.hasOwn(NTNU_AID_CODE_LABELS, letter) ? NTNU_AID_CODE_LABELS[letter] : dedicated;
    }
    return dedicated;
  }
  const text = htmlToLines(rawText || '');
  if (!text) return '';

  // 1. NTNU Hjelpemiddelkode / Kode A-F
  const ntnuCode = text.match(/\b(?:hjelpemiddel(?:kode)?|examination\s+aids?\s+code)\s*:?\s*(?:kode\s*)?([A-F])\b(?:\s*[:–-]\s*([^.\n]{3,110}))?/i);
  if (ntnuCode) {
    const letter = ntnuCode[1].toUpperCase();
    const detail = ntnuCode[2] ? cleanInline(ntnuCode[2], 110) : '';
    if (detail) return cleanInline(`${detail} (${letter})`, MAX_AIDS_CHARS);
    return Object.hasOwn(NTNU_AID_CODE_LABELS, letter) ? NTNU_AID_CODE_LABELS[letter] : `Hjelpemiddelkode ${letter}`;
  }
  const bareKode = text.match(/\bKode\s+([A-F])\b(?:\s*[:–-]\s*([^.\n]{3,110}))?/);
  if (bareKode && /hjelpemiddel|eksamen|kalkulator|tillatt/i.test(text)) {
    const letter = bareKode[1].toUpperCase();
    const detail = bareKode[2] ? cleanInline(bareKode[2], 110) : '';
    if (detail) return cleanInline(`${detail} (${letter})`, MAX_AIDS_CHARS);
    return Object.hasOwn(NTNU_AID_CODE_LABELS, letter) ? NTNU_AID_CODE_LABELS[letter] : `Kode ${letter}`;
  }

  // 2. Explicit Hjelpemidler: ... line
  const explicitLine = text.match(/\b(?:tillatte\s+)?(?:hjelpemidler|hjelpemiddel|examination\s+aids?|support\s+materials?)\s*:\s*([^\n]{3,140})/i);
  if (explicitLine) {
    return cleanInline(explicitLine[1], MAX_AIDS_CHARS);
  }

  // 3. Common Norwegian / English aid phrases
  const found = [];
  if (/\b(?:ingen\s+hjelpemidl(?:er|a)|ingen\s+hjelpemiddel|uten\s+hjelpemidl(?:er|a)|uten\s+hjelpemiddel|no\s+(?:examination\s+)?(?:support\s+)?(?:aids?|materials?)(?:\s+allowed)?|closed[\s-]book)\b/i.test(text)) {
    const parenCode = text.match(/(?:ingen|uten)\s+hjelpemidl(?:er|a)\s*\(([A-F])\)/i);
    found.push(parenCode ? `Ingen hjelpemidler (${parenCode[1].toUpperCase()})` : 'Ingen hjelpemidler');
  } else if (/\b(?:alle\s+(?:skriftlige\s+|trykte\s+(?:og\s+håndskrevne\s+)?)?hjelpemidl(?:er|a)|alle\s+hjelpemiddel|alle\s+trykte\s+og\s+skrevne|all\s+(?:written\s+|printed\s+)?(?:support\s+)?(?:materials?|aids?)\s+(?:are\s+)?allowed|open[\s-]book)\b/i.test(text)) {
    found.push('Alle hjelpemidler');
  }

  if (/\b(?:lovsamling(?:en)?|norges\s+lover)\b/i.test(text)) found.push('Lovsamling');
  if (/\b(?:bi[\s-]approved\s+calculator|bi[\s-]godkjent\s+kalkulator)\b/i.test(text)) {
    found.push('BI-approved calculator');
  } else if (/\b(?:kalkulator|calculator)\b/i.test(text) && !/\b(?:ingen|no|ikke)\s+(?:bruk\s+av\s+)?(?:kalkulator|calculator)\b/i.test(text)) {
    found.push('Kalkulator tillatt');
  }
  if (/\b(?:formelsamling|formula\s+sheet)\b/i.test(text) && !/\b(?:no|ingen|uten)\s+(?:formelsamling|formula\s+sheet)\b/i.test(text)) {
    found.push('Formelsamling');
  }

  return found.length ? cleanInline([...new Set(found)].join(' · '), MAX_AIDS_CHARS) : '';
}

function splitCandidateSegments(rawText) {
  const lines = htmlToLines(rawText).split('\n');
  const segments = [];

  const splitByConnector = (str, re) => {
    const pieces = [];
    let current = str;
    for (let guard = 0; guard < 8; guard++) {
      const m = re.exec(current);
      if (!m) break;
      const left = current.slice(0, m.index).trim();
      const right = current.slice(m.index + m[0].length).trim();
      if (left && right && hasAnyExamType(left) && hasAnyExamType(right)) {
        pieces.push(left);
        current = right;
      } else {
        break;
      }
    }
    pieces.push(current);
    return pieces;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Split line into sentences / bullet items (preserving decimals like 3.5)
    const sentences = line.split(/(?:\s*[;•]\s*|(?<!\d)\.(?:\s+|$))/);
    for (let sent of sentences) {
      sent = sent.trim();
      if (!sent || sent.length < 4) continue;
      if (RESIT_SENTENCE_RE.test(sent)) continue;
      // Strip prerequisite sentences ("Alle obligatoriske oppgaver må være godkjente...")
      if (PREREQ_CLAUSE_RE.test(sent) && extractWeightPct(sent) === null) continue;
      // Strip leading bullet markers
      sent = sent.replace(/^[-–—*]\s*/, '').trim();
      if (!sent) continue;

      // Iteratively split compound descriptions only when BOTH sides name an assessment component
      let queue = [sent];
      const connectors = [
        /\s+\+\s+/,
        /\s+\/\s+/,
        /\s+(?:og|and|samt)\s+/i,
        /,\s+/,
      ];
      for (const conn of connectors) {
        const nextQueue = [];
        for (const q of queue) {
          nextQueue.push(...splitByConnector(q, conn));
        }
        queue = nextQueue;
      }
      for (const piece of queue) {
        if (piece) segments.push(piece);
      }
    }
  }
  return segments;
}

function formatPartShortLabel(parts) {
  if (!parts.length) return '';
  if (parts.length === 1) {
    const p = parts[0];
    const name = Object.hasOwn(TYPE_SHORT_NAMES, p.type) ? TYPE_SHORT_NAMES[p.type] : 'Exam';
    const dur = p.duration ? ` ${p.duration}` : '';
    const wt = p.weightPct !== null ? ` · ${p.weightPct}%` : '';
    return `${name}${dur}${wt}`.slice(0, 120);
  }
  return parts.slice(0, 3).map((p) => {
    const name = Object.hasOwn(TYPE_SHORT_NAMES, p.type) ? TYPE_SHORT_NAMES[p.type] : 'Exam';
    const dur = p.duration ? ` ${p.duration}` : '';
    const wt = p.weightPct !== null ? (p.duration ? ` · ${p.weightPct}%` : ` ${p.weightPct}%`) : '';
    return `${name}${dur}${wt}`;
  }).join(' + ').slice(0, 120);
}

function buildPartsPayload(rawParts, { summaryText = '', aidsText = '', rawText = '' } = {}) {
  const parts = [];
  for (const p of rawParts) {
    if (!p || !Object.hasOwn(TYPE_SHORT_NAMES, p.type)) continue;
    const label = cleanInline(p.label || TYPE_SHORT_NAMES[p.type], 100) || TYPE_SHORT_NAMES[p.type];
    const weightPct = (typeof p.weightPct === 'number' && Number.isFinite(p.weightPct) && p.weightPct >= 0 && p.weightPct <= 100)
      ? Math.round(p.weightPct)
      : null;
    const duration = cleanInline(p.duration || '', 40);

    // Merge duplicate same-type parts unless both carry distinct partial weights summing <= 100
    const existingIdx = parts.findIndex((x) => x.type === p.type);
    if (existingIdx >= 0) {
      const ex = parts[existingIdx];
      const bothPartial = ex.weightPct !== null && weightPct !== null && ex.weightPct < 100 && weightPct < 100 && (ex.weightPct + weightPct <= 100);
      if (!bothPartial) {
        parts[existingIdx] = {
          type: ex.type,
          label: label.length > ex.label.length ? label : ex.label,
          weightPct: ex.weightPct !== null ? ex.weightPct : weightPct,
          duration: ex.duration || duration,
        };
        continue;
      }
    }
    if (parts.length < MAX_PARTS) {
      parts.push({ type: p.type, label, weightPct, duration });
    }
  }

  if (!parts.length) return null;

  // If a single exam component was detected with no explicit percentage and no partial-exam wording, it is 100%
  if (parts.length === 1 && parts[0].weightPct === null && !/\b(?:deleksamen|delvurdering|vektinga?\s+(?:vert|blir)\s+kunngjort)\b/i.test(rawText)) {
    parts[0].weightPct = 100;
  }

  const distinctTypes = new Set(parts.map((p) => p.type));
  const primaryType = distinctTypes.size === 1 ? [...distinctTypes][0] : 'mixed';
  const isHomeExam = parts.some((p) => p.type === 'home');
  let homeExamPct = null;
  if (isHomeExam) {
    const weightedHome = parts.filter((p) => p.type === 'home' && p.weightPct !== null);
    if (weightedHome.length) {
      homeExamPct = Math.min(100, weightedHome.reduce((acc, p) => acc + p.weightPct, 0));
    }
  }

  const duration = parts.find((p) => p.duration)?.duration || extractDuration(rawText);
  const shortLabel = formatPartShortLabel(parts);
  const aids = extractAidsFromText(rawText, aidsText);

  let summary = cleanInline(summaryText, MAX_SUMMARY_CHARS);
  if (!summary) {
    summary = cleanInline(
      `${shortLabel}${aids ? ` · ${aids}` : ''}`,
      MAX_SUMMARY_CHARS
    );
  }

  return {
    shortLabel,
    primaryType,
    isHomeExam,
    homeExamPct,
    duration,
    aids,
    parts,
    summary,
  };
}

export function parseAssessmentText(text, opts = {}) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const plain = htmlToLines(text);
  if (!plain) return null;

  // Detect portfolio elaboration sentences ("Mappa består av innleveringar og skriftleg skuleeksamen (4 timar)")
  // without explicit % weights so they enrich the portfolio rather than spawning unweighted duplicate parts.
  const rawLines = plain.split('\n');
  const filteredLines = [];
  let portfolioElabDuration = '';
  let hasUnweightedPortfolio = false;
  for (const l of rawLines) {
    const sents = l.split(/(?<!\d)\.(?:\s+|$)/);
    const kept = [];
    for (const s of sents) {
      const trimmed = s.trim();
      if (!trimmed) continue;
      if (PORTFOLIO_RE.test(trimmed) && extractWeightPct(trimmed) === null) {
        hasUnweightedPortfolio = true;
      }
      if (PORTFOLIO_ELAB_RE.test(trimmed) && extractWeightPct(trimmed) === null) {
        if (!portfolioElabDuration) portfolioElabDuration = extractDuration(trimmed);
        hasUnweightedPortfolio = true;
        continue;
      }
      kept.push(trimmed);
    }
    if (kept.length) filteredLines.push(kept.join('. '));
  }

  const parseSource = filteredLines.join('\n');
  const segments = splitCandidateSegments(parseSource);
  const detectedParts = [];

  for (const seg of segments) {
    // Guard against prerequisite mentions inside compound sentences
    if (/\b(?:obligatorisk(?:e)?\s+(?:oppgav(?:e|er)|arbeidskrav|innlevering(?:er|ar)?|øving(?:er|ar)?)|arbeidskrav|mandatory\s+assignment)/i.test(seg) && extractWeightPct(seg) === null) {
      continue;
    }
    const type = detectExamType(seg);
    if (!type) continue;
    const weightPct = extractWeightPct(seg);
    const duration = extractDuration(seg);
    detectedParts.push({
      type,
      label: TYPE_SHORT_NAMES[type],
      weightPct,
      duration,
    });
  }

  if (!detectedParts.length && hasUnweightedPortfolio) {
    detectedParts.push({
      type: 'portfolio',
      label: TYPE_SHORT_NAMES.portfolio,
      weightPct: null,
      duration: portfolioElabDuration,
    });
  } else if (portfolioElabDuration) {
    const pf = detectedParts.find((p) => p.type === 'portfolio' && !p.duration);
    if (pf) pf.duration = portfolioElabDuration;
  }

  if (!detectedParts.length) return null;

  // Build concise 1-sentence summary from first relevant non-resit sentence(s)
  const summaryCandidates = plain
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l && !RESIT_SENTENCE_RE.test(l) && !/^i emnet nyttar ein følgjande vurderingsformer:?$/i.test(l));
  const summaryText = summaryCandidates.slice(0, 2).join(' ');

  return buildPartsPayload(detectedParts, {
    summaryText,
    aidsText: opts.aidsText || '',
    rawText: plain,
  });
}

// ---------------------------------------------------------------------------
// Live Official University HTML Parsers (Allowlisted Hosts Only — Zero SSRF)
// ---------------------------------------------------------------------------

function isAllowlistedUpstreamUrl(rawUrl, requiredHost = '') {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    const host = u.hostname.toLowerCase();
    if (requiredHost) {
      return host === requiredHost.toLowerCase() ? u : null;
    }
    return ALLOWED_UPSTREAM_HOSTS.has(host) ? u : null;
  } catch {
    return null;
  }
}

export async function readBoundedHtml(res, maxChars = MAX_HTML_CHARS) {
  if (!res) return '';
  const maxBytes = Math.max(maxChars, Math.min(MAX_HTML_BYTES, Math.ceil(maxChars * (MAX_HTML_BYTES / MAX_HTML_CHARS))));
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: false });
    let totalBytes = 0;
    let out = '';
    let finished = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          finished = true;
          break;
        }
        if (!value || !value.byteLength) continue;
        const remaining = maxBytes - totalBytes;
        if (remaining <= 0) break;
        const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
        totalBytes += slice.byteLength;
        out += decoder.decode(slice, { stream: true });
        if (out.length >= maxChars || totalBytes >= maxBytes) break;
      }
      out += decoder.decode();
    } finally {
      if (!finished) {
        try { await reader.cancel(); } catch {}
      }
      try { reader.releaseLock(); } catch {}
    }
    return out.length > maxChars ? out.slice(0, maxChars) : out;
  }
  if (typeof res.text === 'function') {
    const txt = await res.text();
    return typeof txt === 'string' && txt.length > maxChars ? txt.slice(0, maxChars) : (txt || '');
  }
  return '';
}

export async function fetchAllowlistedHtml(fetchImpl, rawUrl, requiredHost = '', timeoutMs = EXAM_FORMAT_TIMEOUT_MS) {
  let currentUrl = isAllowlistedUpstreamUrl(rawUrl, requiredHost)?.toString() || '';
  if (!currentUrl) {
    throw new Error('Blocked non-allowlisted upstream URL.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const validUrl = isAllowlistedUpstreamUrl(currentUrl, requiredHost);
      if (!validUrl) {
        throw new Error('Blocked non-allowlisted upstream URL.');
      }
      const res = await fetchImpl(validUrl.toString(), {
        method: 'GET',
        headers: {
          'User-Agent': EXAM_FORMAT_USER_AGENT,
          'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
        redirect: 'manual',
        signal: controller.signal,
      });
      if (res && typeof res.url === 'string' && res.url) {
        const finalUrl = isAllowlistedUpstreamUrl(res.url, requiredHost);
        if (!finalUrl) {
          try { res.body?.cancel?.()?.catch?.(() => {}); } catch {}
          throw new Error('Blocked off-host upstream redirect.');
        }
      }
      const status = res?.status ?? 0;
      if (REDIRECT_STATUSES.has(status)) {
        const loc = res.headers?.get?.('Location') || res.headers?.get?.('location') || '';
        try { res.body?.cancel?.()?.catch?.(() => {}); } catch {}
        if (!loc) {
          throw new Error('Upstream redirect missing Location header.');
        }
        if (hop >= MAX_REDIRECTS) {
          throw new Error('Too many upstream redirects.');
        }
        let nextUrl;
        try {
          nextUrl = new URL(loc, validUrl.toString()).toString();
        } catch {
          throw new Error('Blocked invalid upstream redirect URL.');
        }
        if (!isAllowlistedUpstreamUrl(nextUrl, requiredHost)) {
          throw new Error('Blocked off-host upstream redirect.');
        }
        currentUrl = nextUrl;
        continue;
      }
      if (res && !res.ok) {
        try { res.body?.cancel?.()?.catch?.(() => {}); } catch {}
      }
      return res;
    }
    throw new Error('Too many upstream redirects.');
  } finally {
    clearTimeout(timer);
  }
}

// 1. NTNU (1150): https://www.ntnu.no/studier/emner/${code}
export function parseNtnuExamHtml(html) {
  if (typeof html !== 'string' || !html.trim()) return null;

  // Extract "Vurderingsordning" summary fact
  let vurderingsordning = '';
  const factMatch = html.match(/<span[^>]*course-fact-label[^>]*>\s*Vurderingsordning\s*<\/span>\s*<span[^>]*course-fact-value[^>]*>([\s\S]{0,400}?)<\/span>/i)
    || html.match(/<(?:dt|th)[^>]*>\s*Vurderingsordning\s*<\/(?:dt|th)>\s*<(?:dd|td)[^>]*>([\s\S]{0,400}?)<\/(?:dd|td)>/i);
  if (factMatch) {
    vurderingsordning = cleanInline(factMatch[1], 200);
  }

  // Isolate the primary ("Ordinær eksamen") block so "Utsatt eksamen" does not duplicate parts
  let examScope = html;
  const headingRe = /<h[34][^>]*course-exam-heading2[^>]*>([\s\S]{0,400}?)<\/h[34]>/gi;
  const headings = [...html.matchAll(headingRe)];
  if (headings.length) {
    const ordinaryIdx = headings.findIndex((h) => !/utsatt|kontinuasjon|ny\s+eksamen/i.test(h[1]));
    const picked = ordinaryIdx >= 0 ? ordinaryIdx : 0;
    const start = headings[picked].index;
    const end = picked + 1 < headings.length ? headings[picked + 1].index : Math.min(html.length, start + 12_000);
    examScope = html.slice(start, end);
  }

  // Parse structured NTNU <h5 class="h4 exam-form"> + <div class="exam-container"> blocks
  const blockRe = /<h[45][^>]*exam-form[^>]*>([\s\S]{0,300}?)<\/h[45]>\s*<div[^>]*exam-container[^>]*>([\s\S]{0,6000}?)<\/div>/gi;
  const structuredParts = [];
  const aidsList = [];
  const summaryBits = [];

  let bm;
  while ((bm = blockRe.exec(examScope)) !== null) {
    const formName = cleanInline(bm[1], 120);
    const bodyHtml = bm[2];
    const type = detectExamType(formName);
    if (!type) continue;

    let weightPct = null;
    let duration = '';
    const itemRe = /<span[^>]*exam-fact-label[^>]*>([\s\S]{0,200}?)<\/span>\s*<span[^>]*exam-item[^>]*>([\s\S]{0,600}?)<\/span>/gi;
    let im;
    while ((im = itemRe.exec(bodyHtml)) !== null) {
      const label = cleanInline(im[1], 60).toLowerCase();
      const valHtml = im[2];
      const valText = cleanInline(valHtml, 140);
      if (/vekting|weight/.test(label)) {
        const w = extractWeightPct(valText);
        if (w !== null) weightPct = w;
      } else if (/varighet|duration/.test(label)) {
        const d = extractDuration(valText);
        if (d) duration = d;
      } else if (/hjelpemiddel|aid/.test(label)) {
        const titleAttr = valHtml.match(/\btitle=["']([^"']{3,200})["']/i);
        const codeM = valText.match(/\b(?:kode\s*)?([A-F])\b/i);
        if (titleAttr) {
          const decodedTitle = cleanInline(decodeHtmlEntities(titleAttr[1]), MAX_AIDS_CHARS);
          aidsList.push(decodedTitle);
        } else if (codeM) {
          const letter = codeM[1].toUpperCase();
          aidsList.push(Object.hasOwn(NTNU_AID_CODE_LABELS, letter) ? NTNU_AID_CODE_LABELS[letter] : valText);
        } else if (valText) {
          aidsList.push(valText);
        }
      }
    }

    structuredParts.push({
      type,
      label: formName || TYPE_SHORT_NAMES[type],
      weightPct,
      duration,
    });
    summaryBits.push(`${formName}${duration ? ` (${duration})` : ''}${weightPct !== null ? ` ${weightPct}%` : ''}`);
  }

  if (structuredParts.length) {
    const aidsText = aidsList[0] || '';
    const summaryText = summaryBits.join(' + ') + (aidsText ? `. ${aidsText}` : '');
    return buildPartsPayload(structuredParts, {
      summaryText,
      aidsText,
      rawText: `${vurderingsordning}\n${summaryText}`,
    });
  }

  // Fallback: semantic heading or Vurderingsordning prose
  const sectionMatch = html.match(/<h[234][^>]*>\s*(?:Vurdering(?:sordning)?|Eksamen|Assessment)\s*<\/h[234]>([\s\S]{10,2500}?)(?=<h[23]\b|<\/section>|$)/i);
  const combined = [vurderingsordning, sectionMatch ? sectionMatch[1] : ''].filter(Boolean).join('\n');
  return combined ? parseAssessmentText(combined) : null;
}

// 2. UiB (1120): https://www.uib.no/studier/emner/${code.toLowerCase()}
export function parseUibExamHtml(html) {
  if (typeof html !== 'string' || !html.trim()) return null;

  const vurderingMatch = html.match(/<summary[^>]*>\s*<h[234][^>]*>[^<]*(?:Vurderingsformer|Assessment\s+Methods)[^<]*<\/h[234]>\s*<\/summary>\s*<div[^>]*>([\s\S]{0,4000}?)<\/div>/i)
    || html.match(/<h[234][^>]*>[^<]*(?:Vurderingsformer|Assessment\s+Methods)[^<]*<\/h[234]>([\s\S]{10,2500}?)(?=<h[234]\b|<\/details>|<\/section>|$)/i);

  const aidsMatch = html.match(/<summary[^>]*>\s*<h[234][^>]*>[^<]*(?:Hjelpemiddel(?:er)?\s+til\s+eksamen|Examination\s+support\s+material)[^<]*<\/h[234]>\s*<\/summary>\s*<div[^>]*>([\s\S]{0,2000}?)<\/div>/i)
    || html.match(/<h[234][^>]*>[^<]*(?:Hjelpemiddel(?:er)?\s+til\s+eksamen|Examination\s+support\s+material)[^<]*<\/h[234]>([\s\S]{4,1200}?)(?=<h[234]\b|<\/details>|<\/section>|$)/i);

  const dtOrdning = html.match(/<dt[^>]*>\s*Vurderingsordning\s*<\/dt>\s*<dd[^>]*>([\s\S]{0,400}?)<\/dd>/i);
  const dtDuration = html.match(/<dt[^>]*>\s*Varighei?t\s*<\/dt>\s*<dd[^>]*>([\s\S]{0,200}?)<\/dd>/i);

  const mainText = vurderingMatch ? htmlToLines(vurderingMatch[1]) : (dtOrdning ? htmlToLines(dtOrdning[1]) : '');
  if (!mainText) return null;

  const aidsText = aidsMatch ? cleanInline(aidsMatch[1], MAX_AIDS_CHARS) : '';
  const extraDur = dtDuration ? extractDuration(htmlToLines(dtDuration[1])) : '';
  const parsed = parseAssessmentText(mainText, { aidsText });
  if (!parsed) return null;

  if (!parsed.duration && extraDur) {
    parsed.duration = extraDur;
    if (parsed.parts.length === 1 && !parsed.parts[0].duration) {
      parsed.parts[0].duration = extraDur;
      parsed.shortLabel = formatPartShortLabel(parsed.parts);
    }
  }
  return parsed;
}

// 3. OsloMet (1175): https://student.oslomet.no/studier/-/studieinfo/emne/${code}
export function parseOsloMetExamHtml(html) {
  if (typeof html !== 'string' || !html.trim()) return null;

  let examHtml = '';
  const headingRe = /<h([234])[^>]*>([\s\S]{0,400}?)<\/h\1>/gi;
  let m;
  while ((m = headingRe.exec(html)) !== null) {
    const title = cleanInline(m[2], 80);
    if (/^(?:vurdering\s+og\s+eksamen|eksamen\s+og\s+vurdering|eksamen|vurdering(?:sformer|sordning)?|exam(?:ination)?|assessment(?:\s+and\s+exam)?)$/i.test(title)) {
      const tail = html.slice(m.index + m[0].length, m.index + m[0].length + 3500);
      const toggler = tail.match(/<div[^>]*toggler-content[^>]*>([\s\S]{0,3500}?)<\/div>/i);
      if (toggler) {
        examHtml = toggler[1];
      } else {
        const untilNext = tail.split(/<h[234]\b|<\/section>|<\/li>/i)[0];
        examHtml = untilNext;
      }
      if (htmlToLines(examHtml).length >= 6) break;
    }
  }
  if (!examHtml) return null;

  let aidsText = '';
  headingRe.lastIndex = 0;
  while ((m = headingRe.exec(html)) !== null) {
    const title = cleanInline(m[2], 80);
    if (/^(?:hjelpemidler(?:\s+ved\s+eksamen)?|tillatte\s+hjelpemidler|support\s+materials?|examination\s+aids?)$/i.test(title)) {
      const tail = html.slice(m.index + m[0].length, m.index + m[0].length + 1500);
      const toggler = tail.match(/<div[^>]*toggler-content[^>]*>([\s\S]{0,1500}?)<\/div>/i);
      const rawAids = toggler ? toggler[1] : tail.split(/<h[234]\b|<\/section>|<\/li>/i)[0];
      aidsText = cleanInline(rawAids, MAX_AIDS_CHARS);
      if (aidsText) break;
    }
  }

  return parseAssessmentText(examHtml, { aidsText });
}

export function extractOsloMetTermUrl(html, code) {
  if (typeof html !== 'string' || !html || typeof code !== 'string' || !code) return '';
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const termRe = new RegExp(`href=["']([^"']*\\/studier\\/-\\/studieinfo\\/emne\\/${escaped}\\/20\\d{2}\\/[^"'#\\s]+)["']`, 'gi');
  const pathRe = new RegExp(`^\\/studier\\/-\\/studieinfo\\/emne\\/${escaped}\\/20\\d{2}\\/[^/]+$`, 'i');
  const candidates = [];
  let m;
  while ((m = termRe.exec(html)) !== null) {
    try {
      const u = new URL(decodeHtmlEntities(m[1]), 'https://student.oslomet.no');
      if (
        u.protocol === 'https:' &&
        u.hostname === 'student.oslomet.no' &&
        !u.username &&
        !u.password &&
        !u.port &&
        pathRe.test(u.pathname)
      ) {
        candidates.push(`https://student.oslomet.no${u.pathname}`);
      }
    } catch {}
  }
  if (!candidates.length) return '';
  candidates.sort().reverse();
  return candidates[0];
}

// 4. UiO (1110): search https://www.uio.no/studier/emner/alle/?query=${code} -> strict www.uio.no course page -> <h2 id="exam">
export function extractUioCourseUrl(searchHtml, code) {
  if (typeof searchHtml !== 'string' || !searchHtml.trim() || !code) return '';
  const norm = cleanExamCourseCode(code);
  if (!norm) return '';
  const escaped = norm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pathRe = new RegExp(`^\\/studier\\/emner\\/(?!alle\\/)(?:[a-z0-9_-]+\\/)+${escaped}(?:\\/(?:index\\.html)?)?$`, 'i');

  const hrefRe = /href=["']([^"']+)["']/gi;
  const activeMatches = [];
  const legacyMatches = [];
  let m;
  while ((m = hrefRe.exec(searchHtml)) !== null) {
    const rawHref = decodeHtmlEntities(m[1]).trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;
    try {
      const u = new URL(rawHref, 'https://www.uio.no');
      if (u.protocol !== 'https:' || u.hostname !== 'www.uio.no' || u.username || u.password || u.port) continue;
      if (!pathRe.test(u.pathname)) continue;
      const cleanPath = u.pathname.replace(/\/index\.html$/i, '/').replace(/([^/])$/, '$1/');
      const canonical = `https://www.uio.no${cleanPath}`;
      if (/\/nedlagte-emner\//i.test(cleanPath)) {
        if (!legacyMatches.includes(canonical)) legacyMatches.push(canonical);
      } else if (!activeMatches.includes(canonical)) {
        activeMatches.push(canonical);
      }
    } catch {}
  }
  return activeMatches[0] || legacyMatches[0] || '';
}

export function parseUioExamHtml(html) {
  if (typeof html !== 'string' || !html.trim()) return null;

  const examMatch = html.match(/<h2[^>]*\bid=["']exam["'][^>]*>[\s\S]{0,400}?<\/h2>\s*(?:<div[^>]*>([\s\S]{0,4000}?)<\/div>|([\s\S]{10,2500}?)(?=<h[23]\b|$))/i);
  if (!examMatch) return null;
  const examBody = examMatch[1] || examMatch[2] || '';

  const aidsMatch = html.match(/<h[23][^>]*\bid=["']exam_allowed_resources["'][^>]*>[\s\S]{0,400}?<\/h[23]>\s*(?:<div[^>]*>([\s\S]{0,2000}?)<\/div>|([\s\S]{2,1200}?)(?=<h[23]\b|$))/i);
  const aidsText = aidsMatch ? cleanInline(aidsMatch[1] || aidsMatch[2] || '', MAX_AIDS_CHARS) : '';

  return parseAssessmentText(examBody, { aidsText });
}

// 5. UiA (1171): https://www.uia.no/studier/emner/{year}/{term}/{code_lower}.html
export function parseUiaExamHtml(html) {
  if (typeof html !== 'string' || !html.trim()) return null;
  const headingRe = /<h([234])[^>]*>([\s\S]{0,260}?)<\/h\1>/gi;
  let examHtml = '';
  let aidsText = '';
  let m;
  while ((m = headingRe.exec(html)) !== null) {
    const title = cleanInline(m[2], 80);
    if (!examHtml && /^(?:eksamen|vurdering(?:sform|sformer)?|examination|assessment)$/i.test(title)) {
      const tail = html.slice(m.index + m[0].length, m.index + m[0].length + 2800);
      const body = tail.split(/<h[234]\b|<\/section>/i)[0];
      if (htmlToLines(body).length >= 6) {
        examHtml = body;
      }
    } else if (!aidsText && /^(?:hjelpemidler(?:\s+til\s+eksamen)?|tillatte\s+hjelpemidler|examination\s+aids?|permitted\s+aids?)$/i.test(title)) {
      const tail = html.slice(m.index + m[0].length, m.index + m[0].length + 1200);
      aidsText = cleanInline(tail.split(/<h[234]\b|<\/section>/i)[0], MAX_AIDS_CHARS);
    }
  }
  if (!examHtml) return null;
  return parseAssessmentText(examHtml, { aidsText });
}

async function fetchLiveUniversityFormat(instMeta, normCode, fetchImpl) {
  const defaultUrl = officialUrlForCourse(instMeta.inst, normCode);

  if (instMeta.liveParser === 'ntnu') {
    const url = `https://www.ntnu.no/studier/emner/${encodeURIComponent(normCode)}`;
    try {
      const res = await fetchAllowlistedHtml(fetchImpl, url, 'www.ntnu.no');
      if (!res || !res.ok) {
        return { parsed: null, degraded: res?.status !== 404, officialUrl: url };
      }
      const html = await readBoundedHtml(res);
      return { parsed: parseNtnuExamHtml(html), degraded: false, officialUrl: url };
    } catch {
      return { parsed: null, degraded: true, officialUrl: url };
    }
  }

  if (instMeta.liveParser === 'uib') {
    const url = `https://www.uib.no/studier/emner/${encodeURIComponent(normCode.toLowerCase())}`;
    try {
      const res = await fetchAllowlistedHtml(fetchImpl, url, 'www.uib.no');
      if (!res || !res.ok) {
        return { parsed: null, degraded: res?.status !== 404, officialUrl: url };
      }
      const html = await readBoundedHtml(res);
      return { parsed: parseUibExamHtml(html), degraded: false, officialUrl: url };
    } catch {
      return { parsed: null, degraded: true, officialUrl: url };
    }
  }

  if (instMeta.liveParser === 'oslomet') {
    const enc = encodeURIComponent(normCode);
    const url = `https://student.oslomet.no/studier/-/studieinfo/emne/${enc}`;
    try {
      const res = await fetchAllowlistedHtml(fetchImpl, url, 'student.oslomet.no');
      let termUrl = '';
      if (res && res.ok) {
        const html = await readBoundedHtml(res);
        const parsed = parseOsloMetExamHtml(html);
        if (parsed) return { parsed, degraded: false, officialUrl: url };
        termUrl = extractOsloMetTermUrl(html, normCode);
      }
      const fallbacks = [
        ...(termUrl ? [termUrl] : []),
        `https://student.oslomet.no/studier/-/studieinfo/emne/${enc}/2025/H%C3%98ST`,
        `https://student.oslomet.no/studier/-/studieinfo/emne/${enc}/2026/V%C3%85R`,
        `https://student.oslomet.no/studier/-/studieinfo/emne/${enc}/2025/V%C3%85R`,
      ];
      const seen = new Set();
      for (const candidateUrl of fallbacks) {
        if (!candidateUrl || seen.has(candidateUrl)) continue;
        seen.add(candidateUrl);
        try {
          const termRes = await fetchAllowlistedHtml(fetchImpl, candidateUrl, 'student.oslomet.no');
          if (termRes && termRes.ok) {
            const termParsed = parseOsloMetExamHtml(await readBoundedHtml(termRes));
            if (termParsed) return { parsed: termParsed, degraded: false, officialUrl: candidateUrl };
          }
        } catch {}
      }
      return { parsed: null, degraded: false, officialUrl: url };
    } catch {
      return { parsed: null, degraded: true, officialUrl: url };
    }
  }

  if (instMeta.liveParser === 'uia') {
    const slug = encodeURIComponent(normCode.toLowerCase());
    const candidates = [
      `https://www.uia.no/studier/emner/2026/host/${slug}.html`,
      `https://www.uia.no/studier/emner/2026/var/${slug}.html`,
      `https://www.uia.no/studier/emner/2025/host/${slug}.html`,
      `https://www.uia.no/studier/emner/2025/var/${slug}.html`,
      `https://www.uia.no/studier/emner/2024/host/${slug}.html`,
    ];
    let anyNetworkErr = false;
    for (const candidateUrl of candidates) {
      try {
        const res = await fetchAllowlistedHtml(fetchImpl, candidateUrl, 'www.uia.no');
        if (!res || !res.ok) continue;
        const parsed = parseUiaExamHtml(await readBoundedHtml(res));
        if (parsed) return { parsed, degraded: false, officialUrl: candidateUrl };
      } catch {
        anyNetworkErr = true;
      }
    }
    return { parsed: null, degraded: anyNetworkErr, officialUrl: defaultUrl };
  }

  if (instMeta.liveParser === 'uio') {
    const searchUrl = `https://www.uio.no/studier/emner/alle/?query=${encodeURIComponent(normCode)}`;
    try {
      const searchRes = await fetchAllowlistedHtml(fetchImpl, searchUrl, 'www.uio.no');
      if (!searchRes || !searchRes.ok) {
        return { parsed: null, degraded: searchRes?.status !== 404, officialUrl: searchUrl };
      }
      const searchHtml = await readBoundedHtml(searchRes);
      let courseUrl = extractUioCourseUrl(searchHtml, normCode);
      if (!courseUrl) {
        const siteSearchUrl = `https://www.uio.no/?vrtx=searchuio&query=${encodeURIComponent(normCode)}`;
        try {
          const siteRes = await fetchAllowlistedHtml(fetchImpl, siteSearchUrl, 'www.uio.no');
          if (siteRes && siteRes.ok) {
            courseUrl = extractUioCourseUrl(await readBoundedHtml(siteRes), normCode);
          }
        } catch {}
      }
      if (!courseUrl) {
        return { parsed: null, degraded: false, officialUrl: searchUrl };
      }
      const pageRes = await fetchAllowlistedHtml(fetchImpl, courseUrl, 'www.uio.no');
      if (!pageRes || !pageRes.ok) {
        return { parsed: null, degraded: pageRes?.status !== 404, officialUrl: courseUrl };
      }
      const pageHtml = await readBoundedHtml(pageRes);
      return { parsed: parseUioExamHtml(pageHtml), degraded: false, officialUrl: courseUrl };
    } catch {
      return { parsed: null, degraded: true, officialUrl: searchUrl };
    }
  }

  return { parsed: null, degraded: false, officialUrl: defaultUrl };
}

// ---------------------------------------------------------------------------
// D1 Community Fallback (All 21 Norwegian Institutions)
// ---------------------------------------------------------------------------

async function lookupCommunityExamFormat(db, instMeta, normCode, compactCode) {
  if (!db || typeof db.prepare !== 'function') return null;
  try {
    const row = await db.prepare(`
      SELECT course_key, code, title, school, official_exam_url, syllabus_url, exam_format_json
      FROM community_courses
      WHERE status = 'approved'
        AND LOWER(school) = LOWER(?)
        AND exam_format_json <> ''
        AND (
          UPPER(code) = ?
          OR REPLACE(REPLACE(UPPER(code), '-', ''), ' ', '') = ?
        )
      ORDER BY verified DESC, contributor_count DESC, last_seen_at DESC
      LIMIT 1
    `).bind(instMeta.school, normCode, compactCode).first();
    if (!row || !row.exam_format_json) return null;
    const cleaned = cleanExamFormat(row.exam_format_json);
    if (!cleaned) return null;
    const officialUrl = cleanOfficialAcademicUrl(row.official_exam_url || '')
      || cleanOfficialAcademicUrl(row.syllabus_url || '')
      || officialUrlForCourse(instMeta.inst, normCode);
    return {
      ok: true,
      degraded: false,
      inst: instMeta.inst,
      code: normCode,
      ...cleaned,
      officialUrl,
      source: 'Community Canvas Sync',
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Cloudflare Edge Cache (Neutral Internal Keys — Zero CORS/Auth Leakage)
// ---------------------------------------------------------------------------

function getEdgeCache() {
  try {
    return typeof caches !== 'undefined' && caches?.default ? caches.default : null;
  } catch {
    return null;
  }
}

export function buildExamFormatCacheKey(inst, normCode) {
  return new Request(
    `https://studyos.internal/exam-format/v1/${encodeURIComponent(inst)}/${encodeURIComponent(normCode)}`,
    { method: 'GET' }
  );
}

async function writeEdgeCache(cache, cacheKey, payload, ctx) {
  if (!cache || !cacheKey || !payload || payload.ok !== true || payload.degraded) return;
  try {
    const cacheResponse = new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': EDGE_CACHE_CONTROL,
      },
    });
    const putPromise = cache.put(cacheKey, cacheResponse).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(putPromise);
    } else {
      await putPromise;
    }
  } catch {}
}

export async function fetchExamFormat(inst, code, opts = {}) {
  const instMeta = resolveInstMeta(inst);
  const normCode = cleanExamCourseCode(code);
  if (!instMeta || !normCode) {
    return {
      ok: false,
      degraded: false,
      error: 'Provide a valid institution code (inst) and course code (code).',
      errorNb: 'Oppgi gyldig institusjonskode (inst) og emnekode (code).',
    };
  }

  // 1. Verified built-in BI Oslo seeds (O(1), prototype-safe)
  const verifiedSeed = lookupVerifiedSeed(instMeta.inst, normCode);
  if (verifiedSeed) return verifiedSeed;

  const compact = compactCourseCode(normCode);
  const fetchImpl = opts.fetchImpl || fetch;
  const db = opts.db || null;
  const ctx = opts.ctx || null;
  const cache = 'cache' in opts ? opts.cache : getEdgeCache();
  const cacheKey = cache ? buildExamFormatCacheKey(instMeta.inst, normCode) : null;

  // 2. Neutral Cloudflare Edge Cache (never stores CORS/auth headers or degraded payloads)
  if (cache && cacheKey) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const cachedPayload = await hit.json();
        if (cachedPayload && typeof cachedPayload === 'object' && cachedPayload.ok === true && !cachedPayload.degraded) {
          return cachedPayload;
        }
      }
    } catch {}
  }

  // 3. Live official Norwegian university HTML parsers (NTNU, UiB, OsloMet, UiO)
  let officialUrl = officialUrlForCourse(instMeta.inst, normCode);
  let upstreamDegraded = false;
  if (instMeta.liveParser) {
    const live = await fetchLiveUniversityFormat(instMeta, normCode, fetchImpl);
    officialUrl = live.officialUrl || officialUrl;
    upstreamDegraded = Boolean(live.degraded);
    if (live.parsed) {
      const payload = {
        ok: true,
        degraded: false,
        inst: instMeta.inst,
        code: normCode,
        ...live.parsed,
        officialUrl,
        source: instMeta.sourceLabel,
      };
      await writeEdgeCache(cache, cacheKey, payload, ctx);
      return payload;
    }
  }

  // 4. Collaborative D1 Community fallback across all 21 Norwegian institutions
  const communityHit = await lookupCommunityExamFormat(db, instMeta, normCode, compact);
  if (communityHit) {
    await writeEdgeCache(cache, cacheKey, communityHit, ctx);
    return communityHit;
  }

  // 5. Graceful non-cached degraded / not-found fallback
  if (upstreamDegraded) {
    return {
      ok: false,
      degraded: true,
      inst: instMeta.inst,
      code: normCode,
      shortLabel: '',
      primaryType: null,
      isHomeExam: false,
      homeExamPct: null,
      duration: '',
      aids: '',
      parts: [],
      summary: '',
      officialUrl,
      source: instMeta.sourceLabel,
      error: 'Official exam info is temporarily unavailable — open the course page directly.',
      errorNb: 'Offisiell eksamensinfo er midlertidig utilgjengelig — åpne emnesiden direkte.',
    };
  }

  return {
    ok: false,
    degraded: false,
    inst: instMeta.inst,
    code: normCode,
    shortLabel: '',
    primaryType: null,
    isHomeExam: false,
    homeExamPct: null,
    duration: '',
    aids: '',
    parts: [],
    summary: '',
    officialUrl,
    source: instMeta.sourceLabel,
    error: 'No registered exam format found yet — open the course page or sync from Canvas.',
    errorNb: 'Ingen registrert eksamensform funnet ennå — åpne emnesiden eller synk fra Canvas.',
  };
}

function buildJsonResponse(reply, data, status = 200, cacheControl = null) {
  const base = reply(data, status);
  if (!cacheControl) return base;
  const nextHeaders = new Headers(base.headers);
  nextHeaders.set('Cache-Control', cacheControl);
  return new Response(base.body, { status: base.status, headers: nextHeaders });
}

export async function handlePublicExamFormat(request, env, ctx, reply, opts = {}) {
  if (request.method !== 'GET') {
    return reply({ error: 'Method not allowed.' }, 405);
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return reply({ error: 'Invalid request URL.' }, 400);
  }

  const inst = (url.searchParams.get('inst') || '').trim();
  const code = (url.searchParams.get('code') || '').trim();
  const instMeta = resolveInstMeta(inst);
  const normCode = cleanExamCourseCode(code);
  if (!instMeta || !normCode) {
    return reply(
      {
        error: 'Provide a valid institution code (inst) and course code (code), e.g. ?inst=1150&code=TDT4100.',
        errorNb: 'Oppgi gyldig institusjonskode (inst) og emnekode (code), f.eks. ?inst=1150&code=TDT4100.',
      },
      400
    );
  }

  const fetchOpts = {
    db: env?.DB || null,
    ctx,
    fetchImpl: opts.fetchImpl || fetch,
  };
  if ('cache' in opts) fetchOpts.cache = opts.cache;

  const data = await fetchExamFormat(instMeta.inst, normCode, fetchOpts);
  if (data.ok === true && !data.degraded) {
    return buildJsonResponse(reply, data, 200, EDGE_CACHE_CONTROL);
  }
  return reply(data, 200);
}
