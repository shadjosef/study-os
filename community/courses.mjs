// Collaborative, deduplicated Community Course Catalog + Personal Canvas/Ed Sync.
// Copyright safety: stores ONLY course codes, titles, Canvas/Ed IDs, and module/syllabus
// topic headings (never copyrighted PDFs, slides, or private student posts).
// Personal assignment deadlines stay strictly private inside the student's own study_backups.

import { recordCourseSyncLineage } from './lineage.mjs';

const numericId = /^[1-9][0-9]{0,19}$/;
const codeExtract3to6 = /(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})(?:\s*[-_]\s*|\s?)(\d{3,6})(?!\d)/;
const codeExtract2 = /(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})[-_]?(\d{2})(?![A-Za-z0-9ÆØÅæøå])/;
const skipCode2Prefix = new Set(['WEEK', 'UKE', 'KAP', 'DEL', 'PART', 'MOD', 'SEM', 'DAG', 'DAY', 'TEMA', 'LEC', 'LAB', 'SET', 'CH', 'NO', 'NR', 'VG', 'H2', 'V2']);
const validEdHosts = new Set(['edstem.org', 'eu.edstem.org', 'us.edstem.org', 'au.edstem.org']);

const DEFAULT_CANVAS_ORIGIN = 'https://canvas.bi.no';

export const SCHOOL_META = Object.freeze([
  { school: 'BI Oslo', slug: 'BI', primaryOrigin: 'https://canvas.bi.no', hosts: ['canvas.bi.no', 'bi.instructure.com'], aliases: ['bi', 'bi oslo', 'bi norwegian business school', 'handelshøyskolen bi'] },
  { school: 'NTNU', slug: 'NTNU', primaryOrigin: 'https://canvas.ntnu.no', hosts: ['canvas.ntnu.no', 'ntnu.instructure.com'], aliases: ['ntnu'] },
  { school: 'UiO', slug: 'UIO', primaryOrigin: 'https://canvas.uio.no', hosts: ['canvas.uio.no', 'uio.instructure.com'], aliases: ['uio', 'universitetet i oslo'] },
  { school: 'UiB', slug: 'UIB', primaryOrigin: 'https://mitt.uib.no', hosts: ['mitt.uib.no', 'uib.instructure.com', 'canvas.uib.no'], aliases: ['uib', 'universitetet i bergen'] },
  { school: 'UiA', slug: 'UIA', primaryOrigin: 'https://uia.instructure.com', hosts: ['canvas.uia.no', 'uia.instructure.com'], aliases: ['uia', 'universitetet i agder'] },
  { school: 'NHH', slug: 'NHH', primaryOrigin: 'https://canvas.nhh.no', hosts: ['canvas.nhh.no', 'nhh.instructure.com'], aliases: ['nhh', 'norges handelshøyskole'] },
  { school: 'OsloMet', slug: 'OSLOMET', primaryOrigin: 'https://oslomet.instructure.com', hosts: ['canvas.oslomet.no', 'oslomet.instructure.com', 'hioa.instructure.com'], aliases: ['oslomet', 'hioa'] },
  { school: 'UiT', slug: 'UIT', primaryOrigin: 'https://uit.instructure.com', hosts: ['canvas.uit.no', 'uit.instructure.com'], aliases: ['uit', 'norges arktiske universitet'] },
  { school: 'NMBU', slug: 'NMBU', primaryOrigin: 'https://nmbu.instructure.com', hosts: ['canvas.nmbu.no', 'nmbu.instructure.com'], aliases: ['nmbu'] },
  { school: 'UiS', slug: 'UIS', primaryOrigin: 'https://stavanger.instructure.com', hosts: ['canvas.uis.no', 'uis.instructure.com', 'stavanger.instructure.com'], aliases: ['uis', 'stavanger', 'universitetet i stavanger'] },
  { school: 'USN', slug: 'USN', primaryOrigin: 'https://usn.instructure.com', hosts: ['canvas.usn.no', 'usn.instructure.com'], aliases: ['usn', 'universitetet i sørøst-norge'] },
  { school: 'HVL', slug: 'HVL', primaryOrigin: 'https://hvl.instructure.com', hosts: ['canvas.hvl.no', 'hvl.instructure.com'], aliases: ['hvl', 'høgskulen på vestlandet'] },
  { school: 'Kristiania', slug: 'HK', primaryOrigin: 'https://kristiania.instructure.com', hosts: ['canvas.kristiania.no', 'kristiania.instructure.com', 'hk.instructure.com'], aliases: ['kristiania', 'hk', 'høyskolen kristiania', 'høyskole kristiania'] },
  { school: 'Nord', slug: 'NORD', primaryOrigin: 'https://canvas.nord.no', hosts: ['canvas.nord.no', 'nord.instructure.com'], aliases: ['nord', 'nord universitet'] },
  { school: 'INN', slug: 'INN', primaryOrigin: 'https://canvas.inn.no', hosts: ['canvas.inn.no', 'inn.instructure.com', 'hinn.instructure.com'], aliases: ['inn', 'hinn', 'universitetet i innlandet', 'høgskolen i innlandet'] },
  { school: 'HiØ', slug: 'HIOF', primaryOrigin: 'https://canvas.hiof.no', hosts: ['canvas.hiof.no', 'hiof.instructure.com'], aliases: ['hiø', 'hiof', 'hio', 'høgskolen i østfold'] },
  { school: 'MF', slug: 'MF', primaryOrigin: 'https://canvas.mf.no', hosts: ['canvas.mf.no', 'mf.instructure.com'], aliases: ['mf', 'mf vitenskapelig høyskole'] },
  { school: 'VID', slug: 'VID', primaryOrigin: 'https://canvas.vid.no', hosts: ['canvas.vid.no', 'vid.instructure.com'], aliases: ['vid', 'vid vitenskapelige høgskole'] },
  { school: 'AHO', slug: 'AHO', primaryOrigin: 'https://canvas.aho.no', hosts: ['canvas.aho.no', 'aho.instructure.com'], aliases: ['aho'] },
  { school: 'NIH', slug: 'NIH', primaryOrigin: 'https://canvas.nih.no', hosts: ['canvas.nih.no', 'nih.instructure.com'], aliases: ['nih', 'norges idrettshøgskole'] },
  { school: 'KHiO', slug: 'KHIO', primaryOrigin: 'https://canvas.khio.no', hosts: ['canvas.khio.no', 'khio.instructure.com'], aliases: ['khio', 'khiø', 'kunsthøgskolen i oslo'] },
]);

const KNOWN_CANVAS_SCHOOLS = Object.create(null);
const SCHOOL_ALIAS_MAP = new Map();
const SCHOOL_SLUG_MAP = new Map();
for (const entry of SCHOOL_META) {
  for (const h of entry.hosts) {
    KNOWN_CANVAS_SCHOOLS[h] = { school: entry.school, slug: entry.slug };
  }
  SCHOOL_ALIAS_MAP.set(entry.school.toLowerCase(), entry);
  SCHOOL_ALIAS_MAP.set(entry.slug.toLowerCase(), entry);
  for (const a of entry.aliases) {
    SCHOOL_ALIAS_MAP.set(a.toLowerCase(), entry);
  }
  SCHOOL_SLUG_MAP.set(entry.school.toLowerCase(), entry.slug);
}

const INSTRUCTURE_SKIP_SUBS = new Set(['login', 'sso', 'sso-login', 'cdn', 'canvas-cdn', 'community', 'www', 'status']);

const OFFICIAL_ACADEMIC_SUFFIXES = [
  'bi.no', 'ntnu.no', 'uio.no', 'uib.no', 'uia.no', 'nhh.no', 'oslomet.no',
  'uit.no', 'uis.no', 'nmbu.no', 'usn.no', 'hvl.no', 'kristiania.no',
  'nord.no', 'inn.no', 'hiof.no', 'mf.no', 'vid.no', 'aho.no', 'nih.no', 'khio.no',
  'instructure.com', 'oria.no', 'leganto.exlibrisgroup.com', 'talis.com',
];

export function normalizeSchoolName(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  const cleaned = raw.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim();
  const hit = SCHOOL_ALIAS_MAP.get(cleaned.toLowerCase());
  return hit ? hit.school : cleaned.slice(0, 48);
}

export function schoolSlugForName(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  const cleaned = raw.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim();
  const hit = SCHOOL_ALIAS_MAP.get(cleaned.toLowerCase());
  if (hit) return hit.slug;
  const fallback = cleaned.toUpperCase()
    .replace(/Æ/g, 'AE').replace(/Ø/g, 'O').replace(/Å/g, 'AA')
    .replace(/[^A-Z0-9]/g, '').slice(0, 10);
  return fallback;
}

export function cleanOfficialAcademicUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 420 || /[\u0000-\u001f\u007f\s]/.test(trimmed)) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return '';
    const host = u.hostname.toLowerCase();
    if (host === 'mitt.uib.no') return u.toString().slice(0, 420);
    const instMatch = host.match(/^([a-z0-9-]+)\.instructure\.com$/);
    if (instMatch) {
      if (INSTRUCTURE_SKIP_SUBS.has(instMatch[1])) return '';
      return u.toString().slice(0, 420);
    }
    if (host === 'instructure.com') return '';
    for (const suffix of OFFICIAL_ACADEMIC_SUFFIXES) {
      if (suffix === 'instructure.com') continue;
      if (host === suffix || host.endsWith('.' + suffix)) {
        return u.toString().slice(0, 420);
      }
    }
  } catch {}
  return '';
}

function canonicalLinkKey(url) {
  return String(url || '').trim().replace(/\/$/, '').toLowerCase();
}

export function cleanExamLinks(rawLinks, maxLinks = 12) {
  if (!Array.isArray(rawLinks)) return [];
  const out = [];
  const seen = new Set();
  const limit = Math.max(1, Math.min(20, Number(maxLinks) || 12));
  for (const item of rawLinks.slice(0, 80)) {
    if (!item || typeof item !== 'object') continue;
    const url = cleanOfficialAcademicUrl(item.url);
    if (!url) continue;
    const key = canonicalLinkKey(url);
    if (seen.has(key)) continue;
    seen.add(key);
    const label = cleanText(item.label || item.title || '', 140) || new URL(url).hostname;
    const rawKind = String(item.kind || '').toLowerCase();
    const kind = rawKind === 'guide' ? 'guide' : rawKind === 'syllabus' ? 'syllabus' : 'exam';
    const rawYear = String(item.year || '').trim();
    const year = /^20[12]\d$/.test(rawYear) ? rawYear : '';
    const semester = cleanText(item.semester || '', 24);
    out.push({ label, url, kind, year, semester });
    if (out.length >= limit) break;
  }
  return out;
}

export function mergeExamLinks(existingJsonOrArray, incomingLinks, maxLinks = 20) {
  let existingRaw = [];
  if (Array.isArray(existingJsonOrArray)) {
    existingRaw = existingJsonOrArray;
  } else if (typeof existingJsonOrArray === 'string' && existingJsonOrArray.trim()) {
    try {
      const parsed = JSON.parse(existingJsonOrArray);
      if (Array.isArray(parsed)) existingRaw = parsed;
    } catch {}
  }
  const limit = Math.max(1, Math.min(20, Number(maxLinks) || 20));
  const out = cleanExamLinks(existingRaw, limit);
  const byKey = new Map(out.map((l, idx) => [canonicalLinkKey(l.url), idx]));
  for (const inc of cleanExamLinks(incomingLinks || [], limit)) {
    const k = canonicalLinkKey(inc.url);
    if (byKey.has(k)) {
      const idx = byKey.get(k);
      const cur = out[idx];
      out[idx] = {
        label: inc.label.length > cur.label.length ? inc.label : cur.label,
        url: cur.url,
        kind: cur.kind === 'exam' && inc.kind !== 'exam' ? inc.kind : cur.kind,
        year: cur.year || inc.year,
        semester: cur.semester || inc.semester,
      };
      continue;
    }
    if (out.length < limit) {
      byKey.set(k, out.length);
      out.push(inc);
    }
  }
  return out;
}

const EXAM_PART_TYPES = new Set(['school', 'home', 'portfolio', 'oral', 'assignment']);
const EXAM_PRIMARY_TYPES = new Set(['school', 'home', 'portfolio', 'oral', 'assignment', 'mixed']);
const EXAM_TYPE_LABELS = Object.assign(Object.create(null), {
  school: 'School Exam',
  home: 'Home Exam',
  portfolio: 'Portfolio',
  oral: 'Oral Exam',
  assignment: 'Assignment',
});

function formatShortExamLabel(parts) {
  if (!Array.isArray(parts) || !parts.length) return '';
  if (parts.length === 1) {
    const p = parts[0];
    const name = Object.hasOwn(EXAM_TYPE_LABELS, p.type) ? EXAM_TYPE_LABELS[p.type] : 'Exam';
    const dur = p.duration ? ` ${p.duration}` : '';
    const wt = p.weightPct !== null ? ` · ${p.weightPct}%` : '';
    return `${name}${dur}${wt}`.slice(0, 120);
  }
  return parts.slice(0, 3).map((p) => {
    const name = Object.hasOwn(EXAM_TYPE_LABELS, p.type) ? EXAM_TYPE_LABELS[p.type] : 'Exam';
    const dur = p.duration ? ` ${p.duration}` : '';
    const wt = p.weightPct !== null ? (p.duration ? ` · ${p.weightPct}%` : ` ${p.weightPct}%`) : '';
    return `${name}${dur}${wt}`;
  }).join(' + ').slice(0, 120);
}

export function cleanExamFormat(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 4096) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;

  const parts = [];
  if (Array.isArray(obj.parts)) {
    for (const item of obj.parts.slice(0, 6)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const type = String(item.type || '').trim().toLowerCase();
      if (!EXAM_PART_TYPES.has(type)) continue;
      const fallbackLabel = Object.hasOwn(EXAM_TYPE_LABELS, type) ? EXAM_TYPE_LABELS[type] : 'Exam';
      const label = cleanText(item.label || '', 100) || fallbackLabel;
      let weightPct = null;
      if (item.weightPct !== null && item.weightPct !== undefined && item.weightPct !== '') {
        const n = Math.round(Number(item.weightPct));
        if (Number.isFinite(n) && n >= 0 && n <= 100) weightPct = n;
      }
      const duration = cleanText(item.duration || '', 40);
      parts.push({ type, label, weightPct, duration });
    }
  }

  let primaryType = String(obj.primaryType || '').trim().toLowerCase();
  if (!EXAM_PRIMARY_TYPES.has(primaryType)) {
    if (parts.length) {
      const distinct = new Set(parts.map((p) => p.type));
      primaryType = distinct.size === 1 ? [...distinct][0] : 'mixed';
    } else {
      return null;
    }
  }

  const shortLabel = cleanText(obj.shortLabel || '', 120) || formatShortExamLabel(parts);
  if (!shortLabel || shortLabel.length < 2) return null;

  const isHomeExam = Boolean(obj.isHomeExam || primaryType === 'home' || parts.some((p) => p.type === 'home'));
  let homeExamPct = null;
  if (isHomeExam) {
    if (obj.homeExamPct !== null && obj.homeExamPct !== undefined && obj.homeExamPct !== '') {
      const n = Math.round(Number(obj.homeExamPct));
      if (Number.isFinite(n) && n >= 0 && n <= 100) homeExamPct = n;
    } else {
      const homeParts = parts.filter((p) => p.type === 'home' && p.weightPct !== null);
      if (homeParts.length) {
        homeExamPct = Math.min(100, homeParts.reduce((sum, p) => sum + p.weightPct, 0));
      }
    }
  }

  const duration = cleanText(obj.duration || '', 40) || (parts.find((p) => p.duration)?.duration || '');
  const aids = cleanText(obj.aids || '', 140);
  const summary = cleanText(obj.summary || '', 280);

  const cleaned = {
    shortLabel,
    primaryType,
    isHomeExam,
    homeExamPct,
    duration,
    aids,
    parts,
    summary,
  };
  if (JSON.stringify(cleaned).length > 2400) return null;
  return cleaned;
}

function examFormatRichness(fmt) {
  if (!fmt) return 0;
  return (
    fmt.parts.length * 10
    + fmt.parts.filter((p) => p.weightPct !== null).length * 8
    + fmt.parts.filter((p) => Boolean(p.duration)).length * 4
    + (fmt.aids ? 6 : 0)
    + (fmt.duration ? 4 : 0)
    + (fmt.summary.length >= 16 ? 3 : 0)
    + (fmt.homeExamPct !== null ? 3 : 0)
    + (fmt.shortLabel ? 1 : 0)
  );
}

export function mergeExamFormat(existingJsonOrObj, incomingRaw) {
  const existing = cleanExamFormat(existingJsonOrObj);
  const incoming = cleanExamFormat(incomingRaw);
  if (!incoming) return existing;
  if (!existing) return incoming;
  const exScore = examFormatRichness(existing);
  const inScore = examFormatRichness(incoming);
  if (inScore >= exScore) {
    return {
      ...incoming,
      duration: incoming.duration || existing.duration,
      aids: incoming.aids || existing.aids,
      summary: incoming.summary || existing.summary,
    };
  }
  return {
    ...existing,
    duration: existing.duration || incoming.duration,
    aids: existing.aids || incoming.aids,
    summary: existing.summary || incoming.summary,
  };
}

export function cleanExamBlueprint(raw) {
  let obj = raw;
  if (typeof obj === 'string') {
    const trimmed = obj.trim();
    if (!trimmed) return null;
    try { obj = JSON.parse(trimmed); } catch { return null; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;

  const durationMin = Math.max(30, Math.min(720, Math.round(Number(obj.durationMin) || 180)));
  const questionCount = Math.max(1, Math.min(60, Math.round(Number(obj.questionCount) || 0)));
  if (!questionCount) return null;

  const rawMcq = Math.max(0, Math.min(100, Math.round(Number(obj.mcqPct) || 0)));
  const writtenPct = Math.max(0, Math.min(100, 100 - rawMcq));
  const language = obj.language === 'nb' ? 'nb' : 'en';
  const examFormat = cleanText(obj.examFormat || '', 64);
  const sampleCount = Math.max(1, Math.min(500, Math.round(Number(obj.sampleCount) || 1)));

  const rawSems = Array.isArray(obj.semesters)
    ? obj.semesters
    : (obj.semester ? [obj.semester] : []);
  const semesters = [...new Set(
    rawSems
      .map((s) => cleanText(String(s || ''), 28))
      .filter((s) => /^(?:Høst|Vår|Autumn|Fall|Spring|Kont(?:inuasjon)?)\s+20[12]\d$/i.test(s))
  )].slice(0, 8);

  const rawTopics = Array.isArray(obj.topics) ? obj.topics : [];
  const topicMap = new Map();
  for (const t of rawTopics.slice(0, 16)) {
    if (!t || typeof t !== 'object') continue;
    const name = cleanText(t.name || '', 72);
    if (!name || name.length < 2) continue;
    const key = name.toLowerCase();
    const weightPct = Math.max(1, Math.min(100, Math.round(Number(t.weightPct) || 10)));
    const examHits = Math.max(1, Math.min(500, Math.round(Number(t.examHits) || 1)));
    const prev = topicMap.get(key);
    if (!prev || weightPct > prev.weightPct) {
      topicMap.set(key, { name, weightPct, examHits });
    }
  }
  const topics = [...topicMap.values()]
    .sort((a, b) => b.weightPct - a.weightPct)
    .slice(0, 10);

  if (!topics.length) return null;

  return {
    schemaVersion: 1,
    examFormat: examFormat || (language === 'nb' ? `Skoleeksamen ${Math.round(durationMin / 60)}t` : `Written Exam ${Math.round(durationMin / 60)}h`),
    durationMin,
    language,
    questionCount,
    mcqPct: rawMcq,
    writtenPct,
    sampleCount,
    semesters,
    topics,
    updatedAt: Number(obj.updatedAt) || 0,
  };
}

export function mergeExamBlueprints(existingRaw, incomingRaw, now = Date.now()) {
  const existing = cleanExamBlueprint(existingRaw);
  const incoming = cleanExamBlueprint(incomingRaw);
  if (!incoming) return existing;
  if (!existing) return { ...incoming, sampleCount: 1, updatedAt: now };

  const prevN = Math.max(1, Number(existing.sampleCount) || 1);
  const nextN = Math.min(500, prevN + 1);
  const blend = (a, b) => Math.round(((a * prevN) + b) / nextN);

  const topicMap = new Map();
  for (const t of existing.topics) {
    topicMap.set(t.name.toLowerCase(), {
      name: t.name,
      weightSum: t.weightPct * prevN,
      examHits: Math.min(nextN, Math.max(1, t.examHits || prevN)),
    });
  }
  for (const t of incoming.topics) {
    const k = t.name.toLowerCase();
    const cur = topicMap.get(k);
    if (cur) {
      cur.weightSum += t.weightPct;
      cur.examHits = Math.min(nextN, cur.examHits + 1);
    } else {
      topicMap.set(k, { name: t.name, weightSum: t.weightPct, examHits: 1 });
    }
  }
  const mergedTopics = [...topicMap.values()]
    .map((t) => ({
      name: t.name,
      weightPct: Math.max(1, Math.min(100, Math.round(t.weightSum / nextN))),
      examHits: t.examHits,
    }))
    .sort((a, b) => (b.examHits - a.examHits) || (b.weightPct - a.weightPct))
    .slice(0, 10);

  const semesters = [...new Set([...(existing.semesters || []), ...(incoming.semesters || [])])].slice(0, 8);
  const mcqPct = Math.max(0, Math.min(100, blend(existing.mcqPct, incoming.mcqPct)));

  return {
    schemaVersion: 1,
    examFormat: incoming.examFormat || existing.examFormat,
    durationMin: blend(existing.durationMin, incoming.durationMin),
    language: incoming.language || existing.language,
    questionCount: Math.max(1, blend(existing.questionCount, incoming.questionCount)),
    mcqPct,
    writtenPct: 100 - mcqPct,
    sampleCount: nextN,
    semesters,
    topics: mergedTopics,
    updatedAt: now,
  };
}

const migratedCourseDbs = new WeakSet();

export async function ensureCommunityCourseColumns(db) {
  if (!db || typeof db.prepare !== 'function') return;
  if (typeof db === 'object' && migratedCourseDbs.has(db)) return;
  try {
    await db.prepare("ALTER TABLE community_courses ADD COLUMN official_exam_url TEXT NOT NULL DEFAULT ''").run();
  } catch {}
  try {
    await db.prepare("ALTER TABLE community_courses ADD COLUMN exam_links_json TEXT NOT NULL DEFAULT '[]'").run();
  } catch {}
  try {
    await db.prepare("ALTER TABLE community_courses ADD COLUMN syllabus_url TEXT NOT NULL DEFAULT ''").run();
  } catch {}
  try {
    await db.prepare("ALTER TABLE community_courses ADD COLUMN exam_format_json TEXT NOT NULL DEFAULT ''").run();
  } catch {}
  try {
    await db.prepare("ALTER TABLE community_courses ADD COLUMN exam_blueprint_json TEXT NOT NULL DEFAULT ''").run();
  } catch {}
  if (typeof db === 'object') migratedCourseDbs.add(db);
}

export function cleanCanvasOrigin(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return DEFAULT_CANVAS_ORIGIN;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' || u.username || u.password) return DEFAULT_CANVAS_ORIGIN;
    const host = u.hostname.toLowerCase();
    if (Object.hasOwn(KNOWN_CANVAS_SCHOOLS, host)) return `https://${host}`;
    if (/^canvas\.[a-z0-9-]+\.no$/.test(host)) return `https://${host}`;
    const m = host.match(/^([a-z0-9-]+)\.instructure\.com$/);
    if (m && !INSTRUCTURE_SKIP_SUBS.has(m[1])) return `https://${host}`;
  } catch {}
  return DEFAULT_CANVAS_ORIGIN;
}

export function schoolForOrigin(origin) {
  try {
    const host = new URL(cleanCanvasOrigin(origin)).hostname.toLowerCase();
    if (Object.hasOwn(KNOWN_CANVAS_SCHOOLS, host)) return KNOWN_CANVAS_SCHOOLS[host].school;
    const mNo = host.match(/^canvas\.([a-z0-9-]+)\.no$/);
    if (mNo) return mNo[1].toUpperCase();
    const m = host.match(/^([a-z0-9-]+)\.instructure\.com$/);
    if (m) {
      const sub = m[1];
      return sub.length <= 4 ? sub.toUpperCase() : sub.charAt(0).toUpperCase() + sub.slice(1);
    }
  } catch {}
  return 'BI Oslo';
}

export function schoolSlugForOrigin(origin) {
  try {
    const host = new URL(cleanCanvasOrigin(origin)).hostname.toLowerCase();
    if (Object.hasOwn(KNOWN_CANVAS_SCHOOLS, host)) return KNOWN_CANVAS_SCHOOLS[host].slug;
    const m = host.match(/^(?:canvas\.)?([a-z0-9-]+)\.(?:instructure\.com|no)$/);
    if (m) return m[1].replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 10) || 'CVS';
  } catch {}
  return 'BI';
}

function cleanText(value, maxLen = 160) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').slice(0, maxLen);
}

export function normalizeCourseCode(rawCode, rawName = '') {
  for (const candidate of [rawCode, rawName]) {
    if (typeof candidate !== 'string') continue;
    const match = candidate.match(codeExtract3to6);
    if (match) return `${match[1].toUpperCase()}${match[2]}`;
  }
  for (const candidate of [rawCode, rawName]) {
    if (typeof candidate !== 'string') continue;
    const match = candidate.match(codeExtract2);
    if (match && !skipCode2Prefix.has(match[1].toUpperCase())) {
      return `${match[1].toUpperCase()}${match[2]}`;
    }
  }
  return '';
}

const TOPIC_FILE_EXT_RE = /\.(?:pdf|pptx?|docx?|xlsx?|csv|zip|md|txt)\b/gi;
const TOPIC_LEAD_NOISE_RE = /^(?:(?:week|uke|module|modul|lecture|forelesning|session|tema|topic|chapter|kapittel|kap|part|del|unit|section|øving|seminar|lab|class|dag|day|fagdag)(?:\s+\d+(?:\.\d+)*\s*[:.\-–—)]*\s*|\s*[:.\-–—)]+\s*)|\d{1,2}(?:\.\d{1,2})*(?:\s*[:.\-–—)]+\s*|\s+))+/i;
const TOPIC_YEAR_TERM_RE = /\b(?:20\d{2}|(?:høst|vår|fall|autumn|spring|sommer|summer)\s*(?:20)?\d{2}|(?:20)?\d{2}[hv])\b/gi;
const TOPIC_PAREN_META_RE = /\(\s*(?:updated|rev(?:ised)?|v\d+|ny|new|draft|final|slides?|notes?|handout|forelesning|pdf|20\d{2}|[hv]\d{2}|\d{2}[hv])\s*\)/gi;
const TOPIC_TRAIL_NOISE_RE = /\b(?:slides?|notes?|handout|forelesning|pdf|pptx?|v\d+)\s*$/i;

export function normalizeTopicFingerprint(raw) {
  const base = cleanText(typeof raw === 'string' ? raw : raw?.name, 120);
  if (!base) return '';
  const fallback = base.toLowerCase().replace(/[^a-z0-9æøå]+/g, ' ').trim();
  let s = base
    .replace(TOPIC_FILE_EXT_RE, ' ')
    .replace(TOPIC_PAREN_META_RE, ' ')
    .replace(/[_/]+/g, ' ')
    .replace(TOPIC_LEAD_NOISE_RE, '')
    .replace(TOPIC_YEAR_TERM_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const withoutTrail = s.replace(TOPIC_TRAIL_NOISE_RE, '').trim();
  if (withoutTrail.length >= 3) s = withoutTrail;
  const fp = s.toLowerCase().replace(/[^a-z0-9æøå]+/g, ' ').trim();
  return fp.length >= 2 ? fp : fallback;
}

function isFilenameLikeTopic(label) {
  return /\.(?:pdf|pptx?|docx?|xlsx?)$/i.test(label) || /_/.test(label);
}

function cleanTopics(raw) {
  if (!Array.isArray(raw)) return [];
  const fpToIdx = new Map();
  const out = [];
  for (const entry of raw.slice(0, 50)) {
    const t = cleanText(typeof entry === 'string' ? entry : entry?.name, 100);
    if (!t || t.length < 2) continue;
    const fp = normalizeTopicFingerprint(t);
    if (!fp) continue;
    if (fpToIdx.has(fp)) {
      const idx = fpToIdx.get(fp);
      if (isFilenameLikeTopic(out[idx]) && !isFilenameLikeTopic(t)) {
        out[idx] = t;
      }
      continue;
    }
    fpToIdx.set(fp, out.length);
    out.push(t);
    if (out.length >= 35) break;
  }
  return out;
}

export function mergeTopicsWithDiff(existingJsonOrArray, incomingList) {
  let existingRaw = [];
  if (Array.isArray(existingJsonOrArray)) {
    existingRaw = existingJsonOrArray;
  } else {
    try {
      const parsed = JSON.parse(existingJsonOrArray || '[]');
      if (Array.isArray(parsed)) existingRaw = parsed;
    } catch {}
  }
  const out = cleanTopics(existingRaw);
  const existingCount = out.length;
  const fpToIdx = new Map();
  out.forEach((t, idx) => {
    const fp = normalizeTopicFingerprint(t);
    if (fp) fpToIdx.set(fp, idx);
  });

  const addedTopics = [];
  for (const t of cleanTopics(incomingList || [])) {
    const fp = normalizeTopicFingerprint(t);
    if (!fp) continue;
    if (fpToIdx.has(fp)) {
      const idx = fpToIdx.get(fp);
      if (isFilenameLikeTopic(out[idx]) && !isFilenameLikeTopic(t)) {
        out[idx] = t;
      }
      continue;
    }
    if (out.length < 35) {
      fpToIdx.set(fp, out.length);
      out.push(t);
      addedTopics.push(t);
    }
  }
  const deltaPct = existingCount > 0
    ? Number((addedTopics.length / existingCount).toFixed(3))
    : (addedTopics.length > 0 ? 1 : 0);
  return { topics: out, addedTopics, deltaPct };
}

function mergeTopics(existingJson, incomingList) {
  return mergeTopicsWithDiff(existingJson, incomingList).topics;
}

const PROGRAM_SHELL_RE = /^(?:bachelor|master|msc|bsc|bba|mba|phd|executive|studieprogram|programrom|studentinformasjon|studieinformasjon|fagside|canvas\s*(?:guide|sandbox|intro|hjelp)|onboarding|bibliotek|library|student\s*(?:portal|union|guide|handbook)|velkommen\s+til|welcome\s+to|sandbox|test\s*course|informasjonsside)\b/i;
const FILLER_TITLE_RE = /\b(?:bachelor\s+(?:in|i)\b|master\s+(?:in|i)\b|degree\s+programme|studieprogram|programrom|student\s+information|canvas\s+sandbox|studentforening|fadderuke|karriereservice|career\s+services)\b/i;
const PROGRAM_ROOM_TOPIC_PATTERNS = [
  /generell\s+informasjon/i,
  /studie-?\s*og\s*timeplan/i,
  /læringsstøtte\s+og\s+ressurser/i,
  /linjestyret/i,
  /studentinformasjon/i,
  /programrom/i,
  /studieprogram/i,
];

function hasProgramRoomTopics(topics) {
  if (!Array.isArray(topics) || topics.length < 2) return false;
  const matched = new Set();
  for (const entry of topics) {
    const label = cleanText(typeof entry === 'string' ? entry : entry?.name, 120);
    if (!label) continue;
    for (let i = 0; i < PROGRAM_ROOM_TOPIC_PATTERNS.length; i++) {
      if (PROGRAM_ROOM_TOPIC_PATTERNS[i].test(label)) {
        matched.add(i);
        if (matched.size >= 2) return true;
      }
    }
  }
  return false;
}

export function isNonCourseShell(code, name, topics = []) {
  const cleanCode = String(code || '').trim();
  const cleanName = String(name || '').trim();
  if (!cleanName) return true;
  if (PROGRAM_SHELL_RE.test(cleanName)) return true;
  if (!cleanCode && FILLER_TITLE_RE.test(cleanName)) return true;
  if (!cleanCode && hasProgramRoomTopics(topics)) return true;
  return false;
}

const MAJOR_DETECTION_RULES = [
  { re: /data\s+science\s+for\s+business|business\s+analytics/i, major: 'Data Science for Business' },
  { re: /\bbba\b|business\s+administration/i, major: 'BBA (Business Administration)' },
  { re: /eiendomsmegl/i, major: 'Eiendomsmegling' },
  { re: /forretningsjus/i, major: 'Jus / Forretningsjus' },
  { re: /regnskap\s*(?:og|&)\s*revisjon|revisjon/i, major: 'Regnskap og revisjon' },
  { re: /siviløkonom|sivilokonom/i, major: 'Siviløkonom' },
  { re: /økonomi\s+og\s+administrasjon|(?:^|[^a-z0-9æøå])økad(?=$|[^a-z0-9æøå])/i, major: 'Økonomi og administrasjon (ØkAd)' },
  { re: /industriell\s+økonomi|(?:^|[^a-z0-9æøå])indøk(?=$|[^a-z0-9æøå])/i, major: 'Indøk (Industriell økonomi)' },
  { re: /datateknologi|informatikk|computer\s+science/i, major: 'Datateknologi / Informatikk' },
  { re: /\bfinans\b|\bfinance\b/i, major: 'Finans' },
  { re: /markedsfør|marketing/i, major: 'Markedsføring / Marketing' },
  { re: /rettsvitenskap|\bjus\b|\blaw\b/i, major: 'Rettsvitenskap / Jus' },
];
const GENERIC_DEGREE_SHELL_RE = /^(?:bachelor|master|bsc|msc)\s+(?:in|of|i)\s+(.{3,52})/i;

function matchCanonicalMajor(title) {
  for (const rule of MAJOR_DETECTION_RULES) {
    if (rule.re.test(title)) return rule.major;
  }
  return '';
}

export function detectMajorFromCourseList(courses) {
  if (!Array.isArray(courses) || !courses.length) return '';
  const shells = [];
  const codeless = [];
  for (const item of courses.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const rawName = cleanText(item.name || item.title, 160);
    if (!rawName) continue;
    const code = normalizeCourseCode(item.code || '', rawName);
    const topics = cleanTopics(item.topics || item.modules || []);
    if (isNonCourseShell(code, rawName, topics)) {
      shells.push(rawName);
    } else if (!code) {
      codeless.push(rawName);
    }
  }
  for (const rawName of shells) {
    const hit = matchCanonicalMajor(rawName);
    if (hit) return hit;
  }
  for (const rawName of codeless) {
    const hit = matchCanonicalMajor(rawName);
    if (hit) return hit;
  }
  for (const rawName of shells) {
    const cleaned = cleanDisplayCourseTitle(rawName, '');
    const m = cleaned.match(GENERIC_DEGREE_SHELL_RE);
    if (m) {
      const sliced = cleanText(m[1], 60).replace(/[\s\-–—,:;|]+$/, '').trim();
      if (sliced.length >= 3) return sliced.slice(0, 60);
    }
  }
  return '';
}

export function cleanDisplayCourseTitle(rawTitle, code = '') {
  let t = cleanText(rawTitle, 160);
  // Strip redundant Canvas semester/section prefixes like "BE-111-1 26H " or campus suffix "- Oslo 2"
  t = t.replace(/^[A-Za-zÆØÅæøå]{2,6}[-_\s]?\d{2,6}(?:-\d+)?\s+(?:\d{2}[HVhv]\s+)?/i, '');
  t = t.replace(/\s*[-–]\s*(?:Oslo|Bergen|Trondheim|Stavanger|Nettstudier|Campus\s+\w+)(?:\s+\d+)?\s*$/i, '');
  t = t.trim();
  return t.length >= 3 ? t : cleanText(rawTitle, 160);
}

export function courseMetadata(item) {
  if (!item || !numericId.test(String(item.id || ''))) return null;
  const rawName = cleanText(item.name || item.title, 160);
  if (!rawName) return null;
  const code = normalizeCourseCode(item.code || '', rawName);
  const name = cleanDisplayCourseTitle(rawName, code);
  const topics = cleanTopics(item.topics || item.modules || []);
  const examLinks = cleanExamLinks(item.examLinks, 12);
  const officialExamUrl = cleanOfficialAcademicUrl(item.officialExamUrl)
    || (examLinks.find((l) => l.kind === 'exam' || l.kind === 'guide')?.url || '');
  const syllabusUrl = cleanOfficialAcademicUrl(item.syllabusUrl)
    || (examLinks.find((l) => l.kind === 'syllabus')?.url || '');
  const examFormat = cleanExamFormat(item.examFormat);
  const recentFeed = Array.isArray(item.recentFeed)
    ? item.recentFeed.slice(0, 20).map((f) => ({
        kind: f?.kind === 'announcement' ? 'announcement' : f?.kind === 'file' ? 'file' : '',
        id: cleanText(String(f?.id || ''), 32),
        title: cleanText(f?.title, 160),
        publishedAt: cleanIsoOrNull(f?.publishedAt),
        updatedAt: cleanIsoOrNull(f?.updatedAt),
      })).filter((f) => f.kind && f.title)
    : [];
  const lockedItems = Array.isArray(item.lockedItems)
    ? item.lockedItems.slice(0, 20).map((l) => ({
        kind: ['module', 'assignment', 'file'].includes(l?.kind) ? l.kind : '',
        id: cleanText(String(l?.id || ''), 32),
        title: cleanText(l?.title, 140),
        unlockAt: cleanIsoOrNull(l?.unlockAt),
        itemsCount: Number.isFinite(Number(l?.itemsCount)) && Number(l.itemsCount) > 0 ? Math.min(999, Math.round(Number(l.itemsCount))) : null,
      })).filter((l) => l.kind && l.title)
    : [];
  return {
    id: String(item.id),
    name,
    rawName,
    code,
    isFiller: isNonCourseShell(code, rawName, topics),
    topics,
    examLinks,
    officialExamUrl,
    syllabusUrl,
    examFormat,
    recentFeed,
    lockedItems,
  };
}

function edCourseMetadata(item) {
  if (!item || !numericId.test(String(item.id || ''))) return null;
  const name = cleanText(item.name || item.title, 160);
  if (!name) return null;
  const code = normalizeCourseCode(item.code || '', name);
  const rawHost = typeof item.host === 'string' ? item.host.trim().toLowerCase() : 'eu.edstem.org';
  const host = validEdHosts.has(rawHost) ? rawHost : 'eu.edstem.org';
  return {
    id: String(item.id),
    name,
    code,
    host,
    topics: cleanTopics(item.topics || item.categories || []),
  };
}

function cleanMultilineText(value, max) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

export function cleanEdSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!Number.isFinite(Date.parse(raw.syncedAt))) return null;
  const syncedAt = new Date(raw.syncedAt).toISOString();
  const courses = [];
  const courseMap = new Map();
  for (const item of (Array.isArray(raw.courses) ? raw.courses : []).slice(0, 60)) {
    const meta = edCourseMetadata(item);
    if (!meta) continue;
    courses.push({
      id: meta.id,
      name: meta.name,
      code: meta.code,
      host: meta.host,
      topics: meta.topics.slice(0, 20),
    });
    courseMap.set(meta.id, meta);
  }
  const threads = [];
  const seen = new Set();
  for (const t of (Array.isArray(raw.threads) ? raw.threads : []).slice(0, 80)) {
    if (!t || typeof t !== 'object') continue;
    const id = String(t.id || '').trim();
    const courseId = String(t.courseId || '').trim();
    if (!numericId.test(id) || !numericId.test(courseId)) continue;
    const key = `${courseId}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cm = courseMap.get(courseId);
    const rawHost = typeof t.host === 'string' ? t.host.trim().toLowerCase() : (cm?.host || 'eu.edstem.org');
    const host = validEdHosts.has(rawHost) ? rawHost : 'eu.edstem.org';
    const title = cleanText(t.title, 180);
    if (!title) continue;
    const snippet = cleanMultilineText(t.snippet || t.text || '', 1200);
    const createdAt = Number.isFinite(Date.parse(t.createdAt)) ? new Date(t.createdAt).toISOString() : syncedAt;
    const updatedAt = Number.isFinite(Date.parse(t.updatedAt)) ? new Date(t.updatedAt).toISOString() : createdAt;
    const num = Number(t.number);
    const type = ['announcement', 'question', 'post'].includes(t.type) ? t.type : 'post';
    const rawReplies = Array.isArray(t.replies) ? t.replies.slice(0, 10) : [];
    const replies = [];
    for (const r of rawReplies) {
      if (!r || typeof r !== 'object') continue;
      const rText = cleanMultilineText(r.text || r.body || r.snippet || '', 950);
      if (!rText) continue;
      const rCreated = Number.isFinite(Date.parse(r.createdAt)) ? new Date(r.createdAt).toISOString() : createdAt;
      const rVotes = Number(r.votes);
      replies.push({
        id: cleanText(String(r.id || ''), 32),
        author: cleanText(r.author || '', 60),
        isStaff: Boolean(r.isStaff),
        isEndorsed: Boolean(r.isEndorsed),
        isAnswer: Boolean(r.isAnswer),
        isNested: Boolean(r.isNested),
        votes: Number.isFinite(rVotes) && rVotes > 0 ? Math.min(9999, Math.floor(rVotes)) : 0,
        text: rText,
        createdAt: rCreated,
      });
    }
    threads.push({
      id,
      courseId,
      courseCode: cleanText(t.courseCode || cm?.code || '', 24),
      courseName: cleanText(t.courseName || cm?.name || '', 120),
      host,
      number: Number.isInteger(num) && num > 0 && num < 1_000_000 ? num : 0,
      title,
      snippet,
      category: cleanText(t.category || '', 60),
      type,
      isPinned: Boolean(t.isPinned),
      isAnswered: Boolean(t.isAnswered),
      isStaff: Boolean(t.isStaff),
      author: cleanText(t.author || '', 60),
      replyCount: Math.max(replies.length, Math.min(9999, Math.floor(Number(t.replyCount) || 0))),
      replies,
      createdAt,
      updatedAt,
      url: `https://${host}/courses/${courseId}/discussion/${id}`,
    });
    if (threads.length >= 60) break;
  }
  if (!courses.length && !threads.length) return null;
  return { syncedAt, courses, threads };
}

const MAX_BACKUP_PAYLOAD_BYTES = 900_000;

export function cleanBiPortalUrl(rawUrl, fallback = 'https://portal.bi.no/') {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return fallback;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' || u.username || u.password) return fallback;
    const host = u.hostname.toLowerCase();
    if (host === 'portal.bi.no' || host === 'bi.no' || host === 'www.bi.no' || host === 'canvas.bi.no' || host.endsWith('.bi.no')) {
      return u.toString().slice(0, 420);
    }
  } catch {}
  return fallback;
}

const UNIVERSAL_PORTAL_HOST_RE = /^(?:(?:[a-z0-9-]+\.)?(?:bi|uio|ntnu|uib|uia|nhh|oslomet|uit|uis|nmbu|usn|hvl|kristiania|nord|inn|hiof|mf|vid|aho|nih|khio|fsweb|inspera)\.no|(?:[a-z0-9-]+\.)?wiseflow\.net|(?:[a-z0-9-]+\.)?instructure\.com)$/i;

export function cleanPortalUrl(rawUrl, fallback = 'https://portal.bi.no/') {
  if (typeof rawUrl !== 'string') return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 420 || /[\u0000-\u001f\u007f\s]/.test(trimmed)) return fallback;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return fallback;
    const host = u.hostname.toLowerCase();
    if (UNIVERSAL_PORTAL_HOST_RE.test(host)) {
      return u.toString().slice(0, 420);
    }
  } catch {}
  return fallback;
}

const EXAM_LOGISTICS_PLATFORMS = Object.assign(Object.create(null), {
  wiseflow: 'WISEflow',
  inspera: 'Inspera',
  studentweb: 'Studentweb',
  'bi portal': 'BI Portal',
  biportal: 'BI Portal',
  manual: 'Manual',
});

function normalizeLogisticsPlatform(rawPlatform, cleanedUrl = '') {
  const raw = cleanText(String(rawPlatform || ''), 24).toLowerCase();
  if (raw && Object.hasOwn(EXAM_LOGISTICS_PLATFORMS, raw)) {
    return EXAM_LOGISTICS_PLATFORMS[raw];
  }
  if (cleanedUrl) {
    if (/wiseflow\.net/i.test(cleanedUrl)) return 'WISEflow';
    if (/inspera\.no/i.test(cleanedUrl)) return 'Inspera';
    if (/(?:fsweb\.no|studentweb\.)/i.test(cleanedUrl)) return 'Studentweb';
    if (/portal\.bi\.no/i.test(cleanedUrl)) return 'BI Portal';
  }
  return 'Manual';
}

function examLogisticsKey(item) {
  const normCode = normalizeCourseCode(item?.courseCode || '', item?.title || '')
    || cleanText(item?.courseCode || '', 32).toUpperCase().replace(/[^A-Z0-9ÆØÅ]/g, '');
  if (normCode) return `code:${normCode}`;
  const normTitle = cleanText(item?.title || '', 120).toLowerCase().replace(/[^a-z0-9æøå]+/g, ' ').trim();
  return normTitle ? `title:${normTitle}` : '';
}

function cleanExamLogisticsItem(item, fallbackSyncedAt) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const rawTitle = cleanText(item.title || item.courseName || '', 120);
  const rawCode = cleanText(item.courseCode || item.code || '', 32);
  const courseCode = normalizeCourseCode(rawCode, rawTitle)
    || rawCode.toUpperCase().replace(/[^A-Z0-9ÆØÅ-]/g, '').slice(0, 24);
  const title = rawTitle ? cleanDisplayCourseTitle(rawTitle, courseCode).slice(0, 120) : '';
  if (!courseCode && !title) return null;

  const location = cleanText(item.location || '', 120);
  const seat = cleanText(item.seat || '', 40);
  const candidateNo = cleanText(item.candidateNo || '', 28);
  const timeText = cleanText(item.timeText || '', 40);
  const dateText = cleanText(item.dateText || item.date || '', 60);
  if (!location && !seat && !candidateNo && !timeText && !dateText) return null;

  const url = cleanPortalUrl(item.url, '');
  const platform = normalizeLogisticsPlatform(item.platform, url);
  const flowType = cleanText(item.flowType || '', 24);
  const aids = cleanText(item.aids || '', 120);
  const rawSyncedMs = typeof item.syncedAt === 'string' ? Date.parse(item.syncedAt) : NaN;
  const syncedAt = Number.isFinite(rawSyncedMs)
    ? new Date(rawSyncedMs).toISOString()
    : fallbackSyncedAt;

  return {
    courseCode,
    title,
    platform,
    flowType,
    dateText,
    timeText,
    location,
    seat,
    candidateNo,
    aids,
    url,
    syncedAt,
  };
}

function mergeExamLogisticsEntry(existing, incoming) {
  if (!existing) return incoming;
  if (!incoming) return existing;
  const exMs = Date.parse(existing.syncedAt) || 0;
  const inMs = Date.parse(incoming.syncedAt) || 0;
  const newer = inMs >= exMs ? incoming : existing;
  const older = inMs >= exMs ? existing : incoming;
  const pickTitle = (newer.title && newer.title !== newer.courseCode)
    ? newer.title
    : (older.title || newer.title);
  const pickPlatform = (newer.platform === 'Manual' && older.platform && older.platform !== 'Manual' && inMs === exMs)
    ? older.platform
    : (newer.platform || older.platform || 'Manual');
  return {
    courseCode: newer.courseCode || older.courseCode,
    title: pickTitle,
    platform: pickPlatform,
    flowType: newer.flowType || older.flowType,
    dateText: newer.dateText || older.dateText,
    timeText: newer.timeText || older.timeText,
    location: newer.location || older.location,
    seat: newer.seat || older.seat,
    candidateNo: newer.candidateNo || older.candidateNo,
    aids: newer.aids || older.aids,
    url: newer.url || older.url,
    syncedAt: newer.syncedAt,
  };
}

export function cleanPortalSnapshot(raw, prevSnapshot = null) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!Number.isFinite(Date.parse(raw.syncedAt))) return null;
  const syncedAt = new Date(raw.syncedAt).toISOString();
  const school = cleanText(raw.school || 'BI Oslo', 40) || 'BI Oslo';
  const portalOrigin = cleanPortalUrl(raw.portalOrigin || 'https://portal.bi.no/', 'https://portal.bi.no/');
  const isBi = school === 'BI Oslo' || /bi\.no/i.test(portalOrigin);
  const defaultExamPortalUrl = isBi ? 'https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/' : portalOrigin;

  const courses = [];
  const seenCourse = new Set();
  for (const item of (Array.isArray(raw.courses) ? raw.courses : []).slice(0, 50)) {
    if (!item || typeof item !== 'object') continue;
    const rawName = cleanText(item.name || item.title, 160);
    const code = normalizeCourseCode(item.code || '', rawName);
    if (!code && !rawName) continue;
    const key = code || rawName.toLowerCase();
    if (seenCourse.has(key)) continue;
    seenCourse.add(key);
    const canvasId = numericId.test(String(item.canvasId || '')) ? String(item.canvasId) : '';
    const canvasUrl = canvasId
      ? (isBi ? `https://canvas.bi.no/courses/${canvasId}` : cleanPortalUrl(item.canvasUrl, ''))
      : (typeof item.canvasUrl === 'string' ? cleanPortalUrl(item.canvasUrl, '') : '');
    const examFormat = cleanExamFormat(item.examFormat);
    const examPlatform = /^(?:wiseflow|inspera)$/i.test(String(item.examPlatform || '').trim())
      ? (String(item.examPlatform).toLowerCase() === 'inspera' ? 'Inspera' : 'WISEflow')
      : '';
    const grade = cleanText(item.grade || '', 24);
    courses.push({
      code,
      name: cleanDisplayCourseTitle(rawName || code, code),
      canvasId,
      canvasUrl,
      portalExamUrl: cleanPortalUrl(item.portalExamUrl, defaultExamPortalUrl),
      ...(examPlatform ? { examPlatform } : {}),
      ...(grade ? { grade } : {}),
      ...(examFormat ? { examFormat } : {}),
    });
    if (courses.length >= 40) break;
  }

  const deadlines = [];
  const seenDead = new Set();
  for (const d of (Array.isArray(raw.deadlines) ? raw.deadlines : []).slice(0, 25)) {
    if (!d || typeof d !== 'object') continue;
    const title = cleanText(d.title, 140);
    if (!title || title.length < 3) continue;
    const dateText = cleanText(d.dateText || d.date || '', 60);
    const key = `${title.toLowerCase()}|${dateText.toLowerCase()}`;
    if (seenDead.has(key)) continue;
    seenDead.add(key);
    deadlines.push({
      title,
      dateText,
      url: cleanPortalUrl(d.url, portalOrigin),
    });
    if (deadlines.length >= 20) break;
  }

  const events = [];
  const seenEvt = new Set();
  for (const ev of (Array.isArray(raw.events) ? raw.events : []).slice(0, 35)) {
    if (!ev || typeof ev !== 'object') continue;
    const title = cleanText(ev.title, 140);
    if (!title || title.length < 3) continue;
    const dateText = cleanText(ev.dateText || ev.date || '', 80);
    const location = cleanText(ev.location || '', 120);
    const key = `${title.toLowerCase()}|${dateText.toLowerCase()}`;
    if (seenEvt.has(key)) continue;
    seenEvt.add(key);
    events.push({
      title,
      dateText,
      location,
      url: cleanPortalUrl(ev.url, portalOrigin),
    });
    if (events.length >= 25) break;
  }

  const pastExamLinks = [];
  const seenLink = new Set();
  for (const lk of (Array.isArray(raw.pastExamLinks) ? raw.pastExamLinks : []).slice(0, 100)) {
    if (!lk || typeof lk !== 'object') continue;
    const url = cleanPortalUrl(lk.url, '');
    if (!url || url === 'https://portal.bi.no/') continue;
    const label = cleanText(lk.label || lk.title, 140);
    if (!label) continue;
    const courseCode = normalizeCourseCode(lk.courseCode || '', lk.courseName || label);
    const key = `${courseCode}|${url}`;
    if (seenLink.has(key)) continue;
    seenLink.add(key);
    pastExamLinks.push({
      courseCode,
      courseName: cleanText(lk.courseName || '', 120),
      year: cleanText(String(lk.year || ''), 12),
      semester: cleanText(lk.semester || '', 24),
      kind: lk.kind === 'guide' ? 'guide' : 'exam',
      label,
      url,
    });
    if (pastExamLinks.length >= 80) break;
  }

  // Merge non-empty sections from previous snapshot so Home sync, Studentweb & Exam Portal sync complement each other
  // without wiping canvasId/canvasUrl or previously discovered courses.
  const prev = prevSnapshot && typeof prevSnapshot === 'object' ? prevSnapshot : null;
  const mergedCourseMap = new Map();
  for (const pc of (Array.isArray(prev?.courses) ? prev.courses : [])) {
    if (!pc || typeof pc !== 'object') continue;
    const k = String(pc.code || pc.name || '').toUpperCase();
    if (!k) continue;
    mergedCourseMap.set(k, { ...pc });
  }
  for (const nc of courses) {
    const k = String(nc.code || nc.name || '').toUpperCase();
    if (!k) continue;
    const ex = mergedCourseMap.get(k);
    if (ex) {
      const mergedFmt = mergeExamFormat(ex.examFormat, nc.examFormat);
      mergedCourseMap.set(k, {
        code: nc.code || ex.code || '',
        name: (nc.name && nc.name !== nc.code) ? nc.name : (ex.name || nc.name),
        canvasId: nc.canvasId || ex.canvasId || '',
        canvasUrl: nc.canvasUrl || ex.canvasUrl || '',
        portalExamUrl: nc.portalExamUrl || ex.portalExamUrl || defaultExamPortalUrl,
        ...(nc.examPlatform || ex.examPlatform ? { examPlatform: nc.examPlatform || ex.examPlatform } : {}),
        ...(nc.grade || ex.grade ? { grade: nc.grade || ex.grade } : {}),
        ...(mergedFmt ? { examFormat: mergedFmt } : {}),
      });
    } else {
      mergedCourseMap.set(k, nc);
    }
  }
  const mergedCourses = [...mergedCourseMap.values()].slice(0, 40);
  const mergedDeadlines = deadlines.length ? deadlines : (Array.isArray(prev?.deadlines) ? prev.deadlines.slice(0, 20) : []);
  const mergedEvents = events.length ? events : (Array.isArray(prev?.events) ? prev.events.slice(0, 25) : []);
  const mergedExamLinks = pastExamLinks.length ? pastExamLinks : (Array.isArray(prev?.pastExamLinks) ? prev.pastExamLinks.slice(0, 80) : []);

  // Private per-student exam-day logistics (room, seat, candidate #, platform, aids) — NEVER shared publicly!
  const prevFallbackSyncedAt = (prev && typeof prev.syncedAt === 'string' && Number.isFinite(Date.parse(prev.syncedAt)))
    ? new Date(prev.syncedAt).toISOString()
    : syncedAt;
  const mergedLogisticsMap = new Map();
  for (const prevItem of (Array.isArray(prev?.examLogistics) ? prev.examLogistics : []).slice(0, 30)) {
    const cleaned = cleanExamLogisticsItem(prevItem, prevFallbackSyncedAt);
    if (!cleaned) continue;
    const key = examLogisticsKey(cleaned);
    if (!key) continue;
    mergedLogisticsMap.set(key, mergeExamLogisticsEntry(mergedLogisticsMap.get(key), cleaned));
  }
  for (const rawItem of (Array.isArray(raw.examLogistics) ? raw.examLogistics : []).slice(0, 40)) {
    const cleaned = cleanExamLogisticsItem(rawItem, syncedAt);
    if (!cleaned) continue;
    const key = examLogisticsKey(cleaned);
    if (!key) continue;
    mergedLogisticsMap.set(key, mergeExamLogisticsEntry(mergedLogisticsMap.get(key), cleaned));
  }
  const mergedLogistics = [...mergedLogisticsMap.values()]
    .sort((a, b) => (Date.parse(b.syncedAt) || 0) - (Date.parse(a.syncedAt) || 0))
    .slice(0, 15);
  let maxLogisticsMs = 0;
  for (const item of mergedLogistics) {
    const ms = Date.parse(item.syncedAt);
    if (Number.isFinite(ms) && ms > maxLogisticsMs) maxLogisticsMs = ms;
  }
  const logisticsSyncedAt = maxLogisticsMs > 0 ? new Date(maxLogisticsMs).toISOString() : '';

  if (!mergedCourses.length && !mergedDeadlines.length && !mergedEvents.length && !mergedExamLinks.length && !mergedLogistics.length) {
    return null;
  }
  return {
    syncedAt,
    school,
    portalOrigin,
    courses: mergedCourses,
    deadlines: mergedDeadlines,
    events: mergedEvents,
    pastExamLinks: mergedExamLinks,
    examLogistics: mergedLogistics,
    logisticsSyncedAt,
  };
}

async function mergePersonalPortalBackup(db, profileId, rawPortal, syncedAtIso, now) {
  const row = await db.prepare('SELECT payload FROM study_backups WHERE profile_id = ?')
    .bind(profileId).first();
  let existingPayload = null;
  if (row) {
    try { existingPayload = JSON.parse(row.payload); } catch { existingPayload = null; }
  }
  const snapshot = cleanPortalSnapshot(
    { ...rawPortal, syncedAt: syncedAtIso },
    existingPayload?.portalSnapshot || null
  );
  if (!snapshot) {
    return { syncedCourses: 0, deadlineCount: 0, eventCount: 0, examLinkCount: 0, logisticsCount: 0, overflow: false };
  }
  if (row) {
    const payload = (existingPayload && typeof existingPayload === 'object')
      ? existingPayload
      : { format: 'study-os-backup-v1', syncedAt: syncedAtIso, progress: { records: {} }, attempts: [], sessions: [], customSchedule: { enabled: false, prefs: {}, blocks: [] } };
    payload.portalSnapshot = snapshot;
    const serialized = JSON.stringify(payload);
    if (serialized.length > MAX_BACKUP_PAYLOAD_BYTES) {
      return { syncedCourses: 0, deadlineCount: 0, eventCount: 0, examLinkCount: 0, logisticsCount: 0, overflow: true };
    }
    await db.prepare('UPDATE study_backups SET payload = ?, updated_at = ? WHERE profile_id = ?')
      .bind(serialized, now, profileId).run();
  } else {
    const payload = {
      format: 'study-os-backup-v1',
      syncedAt: syncedAtIso,
      progress: { records: {} },
      attempts: [],
      sessions: [],
      customSchedule: { enabled: false, prefs: {}, blocks: [] },
      portalSnapshot: snapshot,
    };
    const serialized = JSON.stringify(payload);
    if (serialized.length > MAX_BACKUP_PAYLOAD_BYTES) {
      return { syncedCourses: 0, deadlineCount: 0, eventCount: 0, examLinkCount: 0, logisticsCount: 0, overflow: true };
    }
    await db.prepare(`
      INSERT INTO study_backups(profile_id, payload, updated_at, record_count, attempt_count, session_count)
      VALUES (?, ?, ?, 0, 0, 0)
    `).bind(profileId, serialized, now).run();
  }
  return {
    syncedCourses: snapshot.courses.length,
    deadlineCount: snapshot.deadlines.length,
    eventCount: snapshot.events.length,
    examLinkCount: snapshot.pastExamLinks.length,
    logisticsCount: snapshot.examLogistics.length,
    overflow: false,
  };
}

async function mergePersonalEdBackup(db, profileId, courses, threads, syncedAtIso, now) {
  const snapshot = cleanEdSnapshot({ syncedAt: syncedAtIso, courses, threads });
  if (!snapshot) return { syncedCourses: 0, threadCount: 0, overflow: false };
  const row = await db.prepare('SELECT payload FROM study_backups WHERE profile_id = ?')
    .bind(profileId).first();
  if (row) {
    let payload;
    try { payload = JSON.parse(row.payload); } catch { payload = null; }
    if (!payload || typeof payload !== 'object') {
      payload = { format: 'study-os-backup-v1', syncedAt: syncedAtIso, progress: { records: {} }, attempts: [], sessions: [], customSchedule: { enabled: false, prefs: {}, blocks: [] } };
    }
    payload.edSnapshot = snapshot;
    const serialized = JSON.stringify(payload);
    if (serialized.length > MAX_BACKUP_PAYLOAD_BYTES) return { syncedCourses: 0, threadCount: 0, overflow: true };
    await db.prepare('UPDATE study_backups SET payload = ?, updated_at = ? WHERE profile_id = ?')
      .bind(serialized, now, profileId).run();
  } else {
    const payload = {
      format: 'study-os-backup-v1',
      syncedAt: syncedAtIso,
      progress: { records: {} },
      attempts: [],
      sessions: [],
      customSchedule: { enabled: false, prefs: {}, blocks: [] },
      edSnapshot: snapshot,
    };
    const serialized = JSON.stringify(payload);
    if (serialized.length > MAX_BACKUP_PAYLOAD_BYTES) return { syncedCourses: 0, threadCount: 0, overflow: true };
    await db.prepare(`
      INSERT INTO study_backups(profile_id, payload, updated_at, record_count, attempt_count, session_count)
      VALUES (?, ?, ?, 0, 0, 0)
    `).bind(profileId, serialized, now).run();
  }
  return { syncedCourses: snapshot.courses.length, threadCount: snapshot.threads.length, overflow: false };
}

function cleanIsoOrNull(v) {
  if (typeof v !== 'string' || !v.trim()) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function cleanCanvasItemUrl(rawUrl, origin, fallback) {
  if (typeof rawUrl === 'string' && rawUrl.startsWith(origin + '/')) {
    return rawUrl.slice(0, 320);
  }
  return fallback;
}

function cleanRecentFeed(rawFeed, courseUrl, itemOrigin) {
  if (!Array.isArray(rawFeed)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawFeed.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const kind = item.kind === 'announcement' ? 'announcement' : item.kind === 'file' ? 'file' : '';
    const title = cleanText(item.title, 160);
    if (!kind || !title) continue;
    const id = cleanText(String(item.id || ''), 32);
    const key = `${kind}:${id || title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      kind,
      id,
      title,
      publishedAt: cleanIsoOrNull(item.publishedAt),
      updatedAt: cleanIsoOrNull(item.updatedAt),
      url: cleanCanvasItemUrl(item.url, itemOrigin, `${courseUrl}/${kind === 'announcement' ? 'announcements' : 'files'}`),
    });
    if (out.length >= 12) break;
  }
  return out;
}

function cleanLockedItems(rawLocked, courseUrl, itemOrigin) {
  if (!Array.isArray(rawLocked)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawLocked.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const kind = ['module', 'assignment', 'file'].includes(item.kind) ? item.kind : '';
    const title = cleanText(item.title, 140);
    if (!kind || !title) continue;
    const id = cleanText(String(item.id || ''), 32);
    const key = `${kind}:${id || title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const itemsCount = Number.isFinite(Number(item.itemsCount)) && Number(item.itemsCount) > 0 ? Math.min(999, Math.round(Number(item.itemsCount))) : null;
    out.push({
      kind,
      id,
      title,
      unlockAt: cleanIsoOrNull(item.unlockAt),
      dueAt: cleanIsoOrNull(item.dueAt),
      itemsCount,
      lockReason: cleanText(item.lockReason, 140) || null,
      url: cleanCanvasItemUrl(item.url, itemOrigin, `${courseUrl}/${kind === 'module' ? 'modules' : kind === 'file' ? 'files' : 'assignments'}`),
    });
    if (out.length >= 12) break;
  }
  return out;
}

function computeCanvasSyncDiff(prevSnapshot, nextCourses, syncedAtIso) {
  const prevCourses = Array.isArray(prevSnapshot?.courses) ? prevSnapshot.courses : [];
  const hasPrev = prevCourses.length > 0;
  const prevById = new Map(prevCourses.map((c) => [String(c.id || ''), c]));
  const diffItems = [];

  for (const c of nextCourses) {
    const courseCode = c.code || cleanText(c.name, 28) || 'Course';
    const prev = prevById.get(String(c.id || '')) || null;
    const prevAssignMap = new Map((prev?.assignments || []).map((a) => [String(a.id || ''), a]));
    const prevTopicSet = new Set((prev?.topics || []).map((t) => normalizeTopicFingerprint(t)).filter(Boolean));
    const prevFeedMap = new Map((prev?.recentFeed || []).map((f) => [`${f.kind}:${f.id || f.title.toLowerCase()}`, f]));
    const prevLockSet = new Set((prev?.lockedItems || []).map((l) => `${l.kind}:${l.id || l.title.toLowerCase()}`));

    if (hasPrev) {
      for (const a of (c.assignments || [])) {
        const oldA = prevAssignMap.get(String(a.id || ''));
        const updatedNewer = Boolean(oldA && a.updatedAt && oldA.updatedAt && Date.parse(a.updatedAt) > Date.parse(oldA.updatedAt) + 60_000);
        if (!oldA || updatedNewer) {
          diffItems.push({
            kind: 'assignment',
            courseCode,
            title: a.name,
            publishedAt: a.createdAt || a.updatedAt || null,
            updatedAt: a.updatedAt || a.createdAt || null,
            dueAt: a.dueAt || null,
            unlockAt: a.unlockAt || null,
            locked: Boolean(a.locked),
            isUpdate: Boolean(oldA),
            url: a.url,
          });
        }
      }
      for (const f of (c.recentFeed || [])) {
        const key = `${f.kind}:${f.id || f.title.toLowerCase()}`;
        const oldF = prevFeedMap.get(key);
        const updatedNewer = Boolean(oldF && f.updatedAt && oldF.updatedAt && Date.parse(f.updatedAt) > Date.parse(oldF.updatedAt) + 60_000);
        if (!oldF || updatedNewer) {
          diffItems.push({
            kind: f.kind,
            courseCode,
            title: f.title,
            publishedAt: f.publishedAt || f.updatedAt || null,
            updatedAt: f.updatedAt || f.publishedAt || null,
            isUpdate: Boolean(oldF),
            url: f.url,
          });
        }
      }
      for (const t of (c.topics || [])) {
        const fp = normalizeTopicFingerprint(t);
        if (fp && !prevTopicSet.has(fp)) {
          diffItems.push({
            kind: 'module',
            courseCode,
            title: t,
            publishedAt: syncedAtIso,
            updatedAt: syncedAtIso,
            isUpdate: false,
            url: `${c.url}/modules`,
          });
        }
      }
      for (const l of (c.lockedItems || [])) {
        const key = `${l.kind}:${l.id || l.title.toLowerCase()}`;
        if (!prevLockSet.has(key)) {
          diffItems.push({
            kind: l.kind,
            courseCode,
            title: l.title,
            publishedAt: null,
            updatedAt: syncedAtIso,
            unlockAt: l.unlockAt || null,
            locked: true,
            isUpdate: false,
            url: l.url,
          });
        }
      }
    }
  }

  diffItems.sort((a, b) => {
    const ta = Date.parse(a.updatedAt || a.publishedAt || '') || 0;
    const tb = Date.parse(b.updatedAt || b.publishedAt || '') || 0;
    return tb - ta;
  });

  const lockedCount = nextCourses.reduce((sum, c) => sum + (c.lockedItems?.length || 0), 0);
  return {
    syncedAt: syncedAtIso,
    prevSyncedAt: cleanIsoOrNull(prevSnapshot?.syncedAt),
    firstSync: !hasPrev,
    newCount: diffItems.length,
    lockedCount,
    items: diffItems.slice(0, 20),
  };
}

async function mergePersonalCanvasBackup(db, profileId, courses, syncedAtIso, now, canvasOriginRaw = DEFAULT_CANVAS_ORIGIN) {
  const defaultOrigin = cleanCanvasOrigin(canvasOriginRaw);
  const school = schoolForOrigin(defaultOrigin);
  const detectedMajor = detectMajorFromCourseList(courses);
  let left = 1200;
  const cleanCourses = [];
  let deadlineCount = 0;
  let examLinkCount = 0;
  for (const item of courses.slice(0, 100)) {
    const meta = courseMetadata(item);
    if (!meta || meta.isFiller) continue;
    const itemOrigin = typeof item.url === 'string' && item.url.startsWith('https://')
      ? cleanCanvasOrigin(item.url)
      : defaultOrigin;
    const url = `${itemOrigin}/courses/${meta.id}`;
    const assignments = (Array.isArray(item.assignments) ? item.assignments : [])
      .filter((t) => t && typeof t === 'object' && numericId.test(String(t.id || '')) && typeof t.name === 'string' && (Number.isFinite(Date.parse(t.dueAt)) || t.locked || t.unlockAt))
      .slice(0, left)
      .map((t) => {
        const dueIso = cleanIsoOrNull(t.dueAt);
        const pts = Number(t.pointsPossible);
        return {
          id: String(t.id),
          name: cleanText(t.name, 200),
          dueAt: dueIso,
          createdAt: cleanIsoOrNull(t.createdAt),
          updatedAt: cleanIsoOrNull(t.updatedAt),
          unlockAt: cleanIsoOrNull(t.unlockAt),
          lockAt: cleanIsoOrNull(t.lockAt),
          locked: Boolean(t.locked),
          lockReason: cleanText(t.lockReason, 140) || null,
          pointsPossible: Number.isFinite(pts) && pts >= 0 ? Math.min(10000, pts) : null,
          url: `${url}/assignments/${t.id}`,
        };
      });
    left -= assignments.length;
    deadlineCount += assignments.filter((a) => Boolean(a.dueAt)).length;
    examLinkCount += meta.examLinks.length;
    cleanCourses.push({
      id: meta.id,
      name: meta.name,
      code: meta.code,
      url,
      topics: meta.topics.slice(0, 20).map((t) => t.slice(0, 80)),
      assignments,
      recentFeed: cleanRecentFeed(item.recentFeed, url, itemOrigin),
      lockedItems: cleanLockedItems(item.lockedItems, url, itemOrigin),
      ...(meta.examLinks.length ? { examLinks: meta.examLinks } : {}),
      ...(meta.officialExamUrl ? { officialExamUrl: meta.officialExamUrl } : {}),
      ...(meta.syllabusUrl ? { syllabusUrl: meta.syllabusUrl } : {}),
      ...(meta.examFormat ? { examFormat: meta.examFormat } : {}),
    });
  }
  const row = await db.prepare('SELECT payload, record_count, attempt_count, session_count FROM study_backups WHERE profile_id = ?')
    .bind(profileId).first();
  let existingPayload = null;
  if (row) {
    try { existingPayload = JSON.parse(row.payload); } catch { existingPayload = null; }
  }
  const lastSyncDiff = computeCanvasSyncDiff(existingPayload?.canvasSnapshot || null, cleanCourses, syncedAtIso);
  const snapshot = {
    syncedAt: syncedAtIso,
    canvasOrigin: defaultOrigin,
    school,
    ...(detectedMajor ? { detectedMajor } : {}),
    courses: cleanCourses,
    lastSyncDiff,
  };
  if (row) {
    const payload = (existingPayload && typeof existingPayload === 'object')
      ? existingPayload
      : { format: 'study-os-backup-v1', syncedAt: syncedAtIso, progress: { records: {} }, attempts: [], sessions: [], customSchedule: { enabled: false, prefs: {}, blocks: [] } };
    payload.canvasSnapshot = snapshot;
    const serialized = JSON.stringify(payload);
    if (serialized.length > MAX_BACKUP_PAYLOAD_BYTES) return { syncedCourses: 0, deadlineCount: 0, examLinkCount: 0, newCount: 0, lockedCount: 0, detectedMajor: '', overflow: true };
    await db.prepare('UPDATE study_backups SET payload = ?, updated_at = ? WHERE profile_id = ?')
      .bind(serialized, now, profileId).run();
  } else {
    const payload = {
      format: 'study-os-backup-v1',
      syncedAt: syncedAtIso,
      progress: { records: {} },
      attempts: [],
      sessions: [],
      customSchedule: { enabled: false, prefs: {}, blocks: [] },
      canvasSnapshot: snapshot,
    };
    const serialized = JSON.stringify(payload);
    if (serialized.length > MAX_BACKUP_PAYLOAD_BYTES) return { syncedCourses: 0, deadlineCount: 0, examLinkCount: 0, newCount: 0, lockedCount: 0, detectedMajor: '', overflow: true };
    await db.prepare(`
      INSERT INTO study_backups(profile_id, payload, updated_at, record_count, attempt_count, session_count)
      VALUES (?, ?, ?, 0, 0, 0)
    `).bind(profileId, serialized, now).run();
  }
  return {
    syncedCourses: cleanCourses.length,
    deadlineCount,
    examLinkCount,
    newCount: lastSyncDiff.newCount,
    lockedCount: lastSyncDiff.lockedCount,
    detectedMajor,
    overflow: false,
  };
}

async function resolveEdCourseKeys(db, rawCourses, edSchool, edSlug) {
  const deduped = new Map();
  const parsedList = [];
  for (const item of rawCourses) {
    const parsed = edCourseMetadata(item);
    if (!parsed || isNonCourseShell(parsed.code, parsed.name, parsed.topics)) continue;
    parsedList.push(parsed);
  }
  if (!parsedList.length) return deduped;

  // Look up existing (code, school) matches in community_courses to merge into canonical keys
  const existingKeyByCode = new Map();
  if (edSchool) {
    const uniqueCodes = [...new Set(parsedList.map((p) => p.code).filter(Boolean))];
    if (uniqueCodes.length) {
      const lookupStmts = uniqueCodes.map((code) => db.prepare(`
        SELECT course_key, code FROM community_courses
        WHERE code = ? AND LOWER(school) = LOWER(?)
        ORDER BY verified DESC, contributor_count DESC
        LIMIT 1
      `).bind(code, edSchool));
      try {
        if (typeof db.batch === 'function') {
          const resList = await db.batch(lookupStmts);
          for (const r of (resList || [])) {
            const row = r?.results?.[0];
            if (row?.code && row?.course_key) existingKeyByCode.set(row.code, row.course_key);
          }
        } else {
          const rows = await Promise.all(lookupStmts.map((s) => s.first().catch(() => null)));
          for (const row of rows) {
            if (row?.code && row?.course_key) existingKeyByCode.set(row.code, row.course_key);
          }
        }
      } catch {}
    }
  }

  for (const parsed of parsedList) {
    let key;
    if (parsed.code) {
      const matchedExisting = existingKeyByCode.get(parsed.code);
      if (matchedExisting) {
        key = matchedExisting;
      } else if (edSlug) {
        key = edSlug === 'BI' ? parsed.code : `${edSlug}-${parsed.code}`;
      } else {
        key = parsed.code;
      }
    } else {
      key = `ED-${parsed.id}`;
    }
    const prev = deduped.get(key);
    if (prev) {
      prev.topics = cleanTopics([...prev.topics, ...parsed.topics]);
    } else {
      deduped.set(key, parsed);
    }
  }
  return deduped;
}

async function fetchMatchedCommunityAssets(db, courseKeys) {
  const keys = [...new Set((courseKeys || []).filter((k) => typeof k === 'string' && k.trim()))].slice(0, 60);
  if (!keys.length) return {};

  const assets = {};
  const courseStmts = keys.map((k) => db.prepare(`
    SELECT course_key, official_exam_url, exam_links_json, exam_format_json, exam_blueprint_json, verified, contributor_count, status
    FROM community_courses WHERE course_key = ?
  `).bind(k));
  const sheetStmts = keys.map((k) => db.prepare(`
    SELECT course_key, status FROM community_reference_sheets
    WHERE course_key = ? AND status IN ('ready', 'verified')
    LIMIT 1
  `).bind(k));
  const contribStmts = keys.map((k) => db.prepare(`
    SELECT COUNT(*) AS cnt FROM community_contributions
    WHERE course_key = ? AND status = 'approved'
  `).bind(k));

  const courseRows = new Array(keys.length).fill(null);
  const sheetRows = new Array(keys.length).fill(null);
  const contribRows = new Array(keys.length).fill(null);

  try {
    if (typeof db.batch === 'function') {
      const allRes = await db.batch([...courseStmts, ...sheetStmts, ...contribStmts]);
      const n = keys.length;
      for (let i = 0; i < n; i++) {
        courseRows[i] = allRes?.[i]?.results?.[0] || null;
        sheetRows[i] = allRes?.[n + i]?.results?.[0] || null;
        contribRows[i] = allRes?.[2 * n + i]?.results?.[0] || null;
      }
    } else {
      const [cRes, sRes, kRes] = await Promise.all([
        Promise.all(courseStmts.map((s) => s.first().catch(() => null))),
        Promise.all(sheetStmts.map((s) => s.first().catch(() => null))),
        Promise.all(contribStmts.map((s) => s.first().catch(() => null))),
      ]);
      for (let i = 0; i < keys.length; i++) {
        courseRows[i] = cRes[i] || null;
        sheetRows[i] = sRes[i] || null;
        contribRows[i] = kRes[i] || null;
      }
    }
  } catch {
    return {};
  }

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const cRow = courseRows[i];
    const sRow = sheetRows[i];
    const kRow = contribRows[i];
    const isRejected = cRow?.status === 'rejected';
    let parsedLinks = [];
    if (!isRejected && cRow?.exam_links_json) {
      try {
        const raw = JSON.parse(cRow.exam_links_json);
        parsedLinks = cleanExamLinks(raw, 20);
      } catch {}
    }
    const officialExamUrl = isRejected
      ? ''
      : (cleanOfficialAcademicUrl(cRow?.official_exam_url || '')
        || (parsedLinks.find((l) => l.kind === 'exam' || l.kind === 'guide')?.url || ''));
    const hasReferenceSheet = Boolean(sRow && (sRow.status === 'ready' || sRow.status === 'verified' || sRow.course_key));
    const approvedSetCount = Math.max(0, Number(kRow?.cnt || 0));
    const examFormat = isRejected ? null : cleanExamFormat(cRow?.exam_format_json || '');
    const examBlueprint = isRejected ? null : cleanExamBlueprint(cRow?.exam_blueprint_json || '');
    assets[key] = {
      hasReferenceSheet,
      approvedSetCount,
      examLinkCount: parsedLinks.length,
      officialExamUrl,
      verified: isRejected ? false : Boolean(cRow?.verified),
      contributorCount: isRejected ? 0 : Number(cRow?.contributor_count || 0),
      ...(examFormat ? { examFormat } : {}),
      ...(examBlueprint ? { examBlueprint } : {}),
    };
  }
  return assets;
}

async function upsertCommunityCourses(db, profileId, entries, source, now, canvasOrigin = DEFAULT_CANVAS_ORIGIN, school = '') {
  await ensureCommunityCourseColumns(db);
  let createdCount = 0;
  let updatedCount = 0;
  let syllabusDeltaCourses = 0;
  let addedTopicsCount = 0;
  const resolvedOrigin = source === 'canvas' ? cleanCanvasOrigin(canvasOrigin) : '';
  const resolvedSchool = source === 'canvas'
    ? (normalizeSchoolName(school) || schoolForOrigin(resolvedOrigin))
    : normalizeSchoolName(school);
  const entryList = [...entries];
  if (!entryList.length) return { createdCount: 0, updatedCount: 0, syllabusDeltaCourses: 0, addedTopicsCount: 0 };

  // 1. Batch-fetch existing course rows in a single D1 round-trip (eliminates N+1 sequential queries)
  const readStmts = entryList.map(([key]) => db.prepare(`
    SELECT course_key, code, title, canvas_id, canvas_origin, school, status, topics_json,
      ed_course_id, ed_host, official_exam_url, exam_links_json, syllabus_url, exam_format_json, verified
    FROM community_courses WHERE course_key = ?
  `).bind(key));
  const existingByKey = new Map();
  if (typeof db.batch === 'function') {
    const readRes = await db.batch(readStmts);
    for (const r of (readRes || [])) {
      const row = r?.results?.[0];
      if (row?.course_key) existingByKey.set(row.course_key, row);
    }
  } else {
    const rows = await Promise.all(readStmts.map((s) => s.first()));
    for (const row of rows) {
      if (row?.course_key) existingByKey.set(row.course_key, row);
    }
  }

  // 2. Build all course + contributor upserts and execute in a single D1 batch
  const writeStmts = [];
  const lineageJobs = [];
  for (const [key, course] of entryList) {
    const existing = existingByKey.get(key);
    const incomingExamLinks = cleanExamLinks(course.examLinks || [], 20);
    const incomingOfficialExamUrl = cleanOfficialAcademicUrl(course.officialExamUrl || '')
      || (incomingExamLinks.find((l) => l.kind === 'exam' || l.kind === 'guide')?.url || '');
    const incomingSyllabusUrl = cleanOfficialAcademicUrl(course.syllabusUrl || '')
      || (incomingExamLinks.find((l) => l.kind === 'syllabus')?.url || '');
    const incomingExamFormat = cleanExamFormat(course.examFormat);

    if (!existing) {
      const topicsJson = JSON.stringify(course.topics || []);
      const examLinksJson = JSON.stringify(incomingExamLinks);
      const examFormatJson = incomingExamFormat ? JSON.stringify(incomingExamFormat) : '';
      writeStmts.push(db.prepare(`
        INSERT INTO community_courses(
          course_key, code, title, canvas_id, canvas_origin, school, status, last_seen_at,
          topics_json, ed_course_id, ed_host, contributor_count, sync_count, verified,
          official_exam_url, exam_links_json, syllabus_url, exam_format_json
        ) VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, 1, 1, 0, ?, ?, ?, ?)
        ON CONFLICT(course_key) DO NOTHING
      `).bind(
        key,
        course.code || '',
        course.name,
        source === 'canvas' ? (course.id || '') : '',
        resolvedOrigin,
        resolvedSchool,
        now,
        topicsJson,
        source === 'ed' ? (course.id || '') : '',
        source === 'ed' ? (course.host || 'eu.edstem.org') : '',
        incomingOfficialExamUrl,
        examLinksJson,
        incomingSyllabusUrl,
        examFormatJson
      ));
      writeStmts.push(db.prepare(`
        INSERT INTO community_course_contributors(course_key, profile_id, synced_at)
        VALUES (?, ?, ?)
        ON CONFLICT(course_key, profile_id) DO UPDATE SET synced_at = excluded.synced_at
      `).bind(key, profileId, now));
      lineageJobs.push({
        courseKey: key,
        source,
        topics: course.topics || [],
        recentFeed: course.recentFeed || [],
        lockedItems: course.lockedItems || [],
        examLinks: incomingExamLinks,
        syllabusUrl: incomingSyllabusUrl,
        examFormat: incomingExamFormat,
        isNewCourse: true,
        now,
      });
      createdCount += 1;
      continue;
    }

    // Existing course found — contribute directly without creating a duplicate. Never resurrect rejected rows.
    const topicDiff = mergeTopicsWithDiff(existing.topics_json, course.topics || []);
    const nextTopics = JSON.stringify(topicDiff.topics);
    const hasTopics = topicDiff.topics.length > 0 ? 1 : 0;
    if (topicDiff.addedTopics.length > 0) {
      addedTopicsCount += topicDiff.addedTopics.length;
      if (topicDiff.deltaPct >= 0.2 || topicDiff.addedTopics.length >= 2) {
        syllabusDeltaCourses += 1;
      }
    }
    const nextTitle = course.name.length >= (existing.title || '').length && existing.status !== 'rejected'
      ? course.name
      : existing.title;
    const nextCanvasId = source === 'canvas' ? (course.id || '') : (existing.canvas_id || '');
    const nextCanvasOrigin = source === 'canvas' ? resolvedOrigin : (existing.canvas_origin || '');
    const nextSchool = source === 'canvas'
      ? (resolvedSchool || existing.school || '')
      : (existing.school || resolvedSchool || '');
    const nextEdId = source === 'ed' ? (course.id || '') : (existing.ed_course_id || '');
    const nextEdHost = source === 'ed' ? (course.host || 'eu.edstem.org') : (existing.ed_host || '');

    const mergedLinks = existing.status === 'rejected'
      ? cleanExamLinks(mergeExamLinks(existing.exam_links_json, [], 20), 20)
      : mergeExamLinks(existing.exam_links_json, incomingExamLinks, 20);
    const nextExamLinksJson = JSON.stringify(mergedLinks);
    const existingOfficialExamUrl = cleanOfficialAcademicUrl(existing.official_exam_url || '');
    const nextOfficialExamUrl = existing.status === 'rejected'
      ? existingOfficialExamUrl
      : (existingOfficialExamUrl || incomingOfficialExamUrl || (mergedLinks.find((l) => l.kind === 'exam' || l.kind === 'guide')?.url || ''));
    const existingSyllabusUrl = cleanOfficialAcademicUrl(existing.syllabus_url || '');
    const nextSyllabusUrl = existing.status === 'rejected'
      ? existingSyllabusUrl
      : (existingSyllabusUrl || incomingSyllabusUrl || (mergedLinks.find((l) => l.kind === 'syllabus')?.url || ''));
    const mergedExamFormat = existing.status === 'rejected'
      ? cleanExamFormat(existing.exam_format_json)
      : mergeExamFormat(existing.exam_format_json, incomingExamFormat);
    const nextExamFormatJson = mergedExamFormat ? JSON.stringify(mergedExamFormat) : '';

    writeStmts.push(db.prepare(`
      INSERT INTO community_course_contributors(course_key, profile_id, synced_at)
      VALUES (?, ?, ?)
      ON CONFLICT(course_key, profile_id) DO UPDATE SET synced_at = excluded.synced_at
    `).bind(key, profileId, now));

    writeStmts.push(db.prepare(`
      UPDATE community_courses SET
        code = CASE WHEN ? <> '' THEN ? ELSE code END,
        title = ?,
        canvas_id = CASE WHEN ? <> '' THEN ? ELSE canvas_id END,
        canvas_origin = CASE WHEN ? <> '' THEN ? ELSE canvas_origin END,
        school = CASE WHEN ? <> '' THEN ? ELSE school END,
        ed_course_id = CASE WHEN ? <> '' THEN ? ELSE ed_course_id END,
        ed_host = CASE WHEN ? <> '' THEN ? ELSE ed_host END,
        topics_json = ?,
        official_exam_url = CASE WHEN ? <> '' THEN ? ELSE official_exam_url END,
        exam_links_json = ?,
        syllabus_url = CASE WHEN ? <> '' THEN ? ELSE syllabus_url END,
        exam_format_json = CASE WHEN ? <> '' THEN ? ELSE exam_format_json END,
        contributor_count = MAX(1, (SELECT COUNT(*) FROM community_course_contributors WHERE course_key = ?)),
        verified = CASE
          WHEN verified = 1 THEN 1
          WHEN status = 'approved' AND ? = 1
            AND (SELECT COUNT(*) FROM community_course_contributors WHERE course_key = ?) >= 3
          THEN 1
          ELSE verified
        END,
        sync_count = sync_count + 1,
        last_seen_at = ?
      WHERE course_key = ?
    `).bind(
      course.code || '', course.code || '',
      nextTitle,
      nextCanvasId, nextCanvasId,
      nextCanvasOrigin, nextCanvasOrigin,
      nextSchool, nextSchool,
      nextEdId, nextEdId,
      nextEdHost, nextEdHost,
      nextTopics,
      nextOfficialExamUrl, nextOfficialExamUrl,
      nextExamLinksJson,
      nextSyllabusUrl, nextSyllabusUrl,
      nextExamFormatJson, nextExamFormatJson,
      key,
      hasTopics,
      key,
      now,
      key
    ));
    if (existing.status !== 'rejected') {
      lineageJobs.push({
        courseKey: key,
        source,
        topics: topicDiff.topics,
        recentFeed: course.recentFeed || [],
        lockedItems: course.lockedItems || [],
        examLinks: mergedLinks,
        syllabusUrl: nextSyllabusUrl,
        examFormat: mergedExamFormat,
        isNewCourse: false,
        now,
      });
    }
    updatedCount += 1;
  }

  if (writeStmts.length) {
    if (typeof db.batch === 'function') {
      await db.batch(writeStmts);
    } else {
      for (const stmt of writeStmts) await stmt.run();
    }
  }

  // 3. Record timestamped artifact lineage & append-only sync changelog on real deltas
  for (const job of lineageJobs) {
    await recordCourseSyncLineage(db, job);
  }

  return { createdCount, updatedCount, syllabusDeltaCourses, addedTopicsCount };
}

function escapeSqlLike(raw) {
  return String(raw || '').toLowerCase().replace(/[\\%_]/g, '\\$&');
}

export async function handleCourses({ path, request, url, db, data, me, isAdmin, now, reply }) {
  if (path === '/courses' && request.method === 'GET') {
    await ensureCommunityCourseColumns(db);
    let parsedUrl = url;
    if (!parsedUrl) {
      try { parsedUrl = new URL(request.url); } catch { parsedUrl = null; }
    }
    const rawSchool = cleanText(parsedUrl?.searchParams?.get('school') || '', 48);
    const schoolFilter = rawSchool ? normalizeSchoolName(rawSchool) : '';
    const qFilter = cleanText(parsedUrl?.searchParams?.get('q') || '', 80);

    let results = [];
    if (schoolFilter && qFilter) {
      const like = `%${escapeSqlLike(qFilter)}%`;
      const res = await db.prepare(`
        SELECT course_key AS id, code, title, canvas_id AS canvasId,
          canvas_origin AS canvasOrigin, school,
          ed_course_id AS edCourseId, ed_host AS edHost,
          topics_json AS topicsJson, contributor_count AS contributorCount,
          sync_count AS syncCount, verified, last_seen_at AS lastSeenAt,
          official_exam_url AS officialExamUrl, exam_links_json AS examLinksJson,
          syllabus_url AS syllabusUrl, exam_format_json AS examFormatJson,
          exam_blueprint_json AS examBlueprintJson
        FROM community_courses
        WHERE status = 'approved'
          AND LOWER(school) = LOWER(?)
          AND (
            LOWER(code) LIKE ? ESCAPE '\\'
            OR LOWER(title) LIKE ? ESCAPE '\\'
            OR LOWER(topics_json) LIKE ? ESCAPE '\\'
          )
        ORDER BY verified DESC, contributor_count DESC, code ASC, title ASC
        LIMIT 300
      `).bind(schoolFilter, like, like, like).all();
      results = res?.results || [];
    } else if (schoolFilter) {
      const res = await db.prepare(`
        SELECT course_key AS id, code, title, canvas_id AS canvasId,
          canvas_origin AS canvasOrigin, school,
          ed_course_id AS edCourseId, ed_host AS edHost,
          topics_json AS topicsJson, contributor_count AS contributorCount,
          sync_count AS syncCount, verified, last_seen_at AS lastSeenAt,
          official_exam_url AS officialExamUrl, exam_links_json AS examLinksJson,
          syllabus_url AS syllabusUrl, exam_format_json AS examFormatJson,
          exam_blueprint_json AS examBlueprintJson
        FROM community_courses
        WHERE status = 'approved' AND LOWER(school) = LOWER(?)
        ORDER BY verified DESC, contributor_count DESC, code ASC, title ASC
        LIMIT 300
      `).bind(schoolFilter).all();
      results = res?.results || [];
    } else if (qFilter) {
      const like = `%${escapeSqlLike(qFilter)}%`;
      const res = await db.prepare(`
        SELECT course_key AS id, code, title, canvas_id AS canvasId,
          canvas_origin AS canvasOrigin, school,
          ed_course_id AS edCourseId, ed_host AS edHost,
          topics_json AS topicsJson, contributor_count AS contributorCount,
          sync_count AS syncCount, verified, last_seen_at AS lastSeenAt,
          official_exam_url AS officialExamUrl, exam_links_json AS examLinksJson,
          syllabus_url AS syllabusUrl, exam_format_json AS examFormatJson,
          exam_blueprint_json AS examBlueprintJson
        FROM community_courses
        WHERE status = 'approved'
          AND (
            LOWER(code) LIKE ? ESCAPE '\\'
            OR LOWER(title) LIKE ? ESCAPE '\\'
            OR LOWER(school) LIKE ? ESCAPE '\\'
            OR LOWER(topics_json) LIKE ? ESCAPE '\\'
          )
        ORDER BY verified DESC, contributor_count DESC, code ASC, title ASC
        LIMIT 300
      `).bind(like, like, like, like).all();
      results = res?.results || [];
    } else {
      const res = await db.prepare(`
        SELECT course_key AS id, code, title, canvas_id AS canvasId,
          canvas_origin AS canvasOrigin, school,
          ed_course_id AS edCourseId, ed_host AS edHost,
          topics_json AS topicsJson, contributor_count AS contributorCount,
          sync_count AS syncCount, verified, last_seen_at AS lastSeenAt,
          official_exam_url AS officialExamUrl, exam_links_json AS examLinksJson,
          syllabus_url AS syllabusUrl, exam_format_json AS examFormatJson,
          exam_blueprint_json AS examBlueprintJson
        FROM community_courses
        WHERE status = 'approved'
        ORDER BY verified DESC, contributor_count DESC, code ASC, title ASC
        LIMIT 300
      `).all();
      results = res?.results || [];
    }

    const courses = results.map((r) => {
      let topics = [];
      try { topics = JSON.parse(r.topicsJson || '[]'); } catch {}
      let rawExamLinks = [];
      try { rawExamLinks = JSON.parse(r.examLinksJson || '[]'); } catch {}
      const examLinks = cleanExamLinks(rawExamLinks, 20);
      const officialExamUrl = cleanOfficialAcademicUrl(r.officialExamUrl || '')
        || (examLinks.find((l) => l.kind === 'exam' || l.kind === 'guide')?.url || '');
      const syllabusUrl = cleanOfficialAcademicUrl(r.syllabusUrl || '')
        || (examLinks.find((l) => l.kind === 'syllabus')?.url || '');
      const examFormat = cleanExamFormat(r.examFormatJson || '');
      const examBlueprint = cleanExamBlueprint(r.examBlueprintJson || '');
      const hasCanvas = Boolean(r.canvasId);
      const origin = hasCanvas ? cleanCanvasOrigin(r.canvasOrigin || DEFAULT_CANVAS_ORIGIN) : '';
      return {
        id: r.id,
        code: r.code || '',
        title: r.title,
        canvasId: r.canvasId || '',
        canvasOrigin: origin,
        school: r.school || (origin ? schoolForOrigin(origin) : ''),
        edCourseId: r.edCourseId || '',
        edHost: r.edHost || '',
        topics: Array.isArray(topics) ? topics : [],
        officialExamUrl,
        examLinks,
        syllabusUrl,
        examFormat: examFormat || null,
        examBlueprint: examBlueprint || null,
        contributorCount: Number(r.contributorCount || 1),
        syncCount: Number(r.syncCount || 1),
        verified: Boolean(r.verified),
        lastSeenAt: Number(r.lastSeenAt || 0),
      };
    });
    return reply({ courses });
  }

  // Unified one-click browser extension sync (Canvas, BI Portal, or Ed Discussion)
  // Default: public course catalog sharing ON, personal deadlines/events/links private.
  if (path === '/courses/sync' && request.method === 'POST' && me) {
    await ensureCommunityCourseColumns(db);
    const source = data.source === 'ed'
      ? 'ed'
      : (data.source === 'portal' || data.source === 'studentweb' || data.source === 'exam_portal')
      ? 'portal'
      : 'canvas';
    const sharePublic = data.sharePublic !== false; // default TRUE!
    if (!Array.isArray(data.courses) || data.courses.length > 80) {
      return reply({ error: 'Send up to 80 courses per sync.' }, 400);
    }
    const canvasOrigin = source === 'canvas'
      ? cleanCanvasOrigin(data.canvasOrigin)
      : DEFAULT_CANVAS_ORIGIN;
    const edSchool = source === 'ed'
      ? (normalizeSchoolName(data.school || me.school || '')
        || (me.canvas_origin ? schoolForOrigin(me.canvas_origin) : ''))
      : '';
    const edSlug = source === 'ed'
      ? (edSchool ? schoolSlugForName(edSchool) : (me.canvas_origin ? schoolSlugForOrigin(me.canvas_origin) : ''))
      : '';
    const portalDefaultSchool = /bi\.no/i.test(String(data.portalOrigin || ''))
      ? 'BI Oslo'
      : (me.school || (me.canvas_origin ? schoolForOrigin(me.canvas_origin) : '') || 'BI Oslo');
    const school = source === 'canvas'
      ? schoolForOrigin(canvasOrigin)
      : source === 'portal'
      ? (normalizeSchoolName(data.school || portalDefaultSchool) || portalDefaultSchool)
      : edSchool;
    const slug = source === 'canvas'
      ? schoolSlugForOrigin(canvasOrigin)
      : source === 'portal'
      ? (schoolSlugForName(school) || 'BI')
      : (edSlug || 'ED');
    const syncedAtIso = Number.isFinite(Date.parse(data.capturedAt))
      ? new Date(data.capturedAt).toISOString()
      : new Date(now).toISOString();

    let personal = { syncedCourses: 0, deadlineCount: 0, threadCount: 0, eventCount: 0, examLinkCount: 0, logisticsCount: 0, detectedMajor: '', overflow: false };
    if (source === 'canvas') {
      personal = { ...(await mergePersonalCanvasBackup(db, me.id, data.courses, syncedAtIso, now, canvasOrigin)), threadCount: 0, eventCount: 0, logisticsCount: 0 };
      if (personal.overflow) return reply({ error: 'Synced backup exceeds storage limit.' }, 413);
      // Auto-populate profile school & Canvas origin if not chosen yet
      if (!me.school && school) {
        await db.prepare(`
          UPDATE profiles SET school = ?, canvas_origin = CASE WHEN canvas_origin = '' THEN ? ELSE canvas_origin END
          WHERE id = ? AND school = ''
        `).bind(school, canvasOrigin, me.id).run().catch(() => {});
      }
      if (personal.detectedMajor && !me.major) {
        await db.prepare(`
          UPDATE profiles SET major = ? WHERE id = ? AND (major IS NULL OR major = '')
        `).bind(personal.detectedMajor, me.id).run().catch(() => {});
      }
    } else if (source === 'portal') {
      const pRes = await mergePersonalPortalBackup(db, me.id, {
        school,
        portalOrigin: data.portalOrigin || 'https://portal.bi.no/',
        courses: data.courses,
        deadlines: Array.isArray(data.deadlines) ? data.deadlines : [],
        events: Array.isArray(data.events) ? data.events : [],
        pastExamLinks: Array.isArray(data.pastExamLinks) ? data.pastExamLinks : [],
        examLogistics: Array.isArray(data.examLogistics) ? data.examLogistics : [],
      }, syncedAtIso, now);
      if (pRes.overflow) return reply({ error: 'Synced backup exceeds storage limit.' }, 413);
      personal = { ...pRes, threadCount: 0 };
      if (!me.school && school) {
        await db.prepare(`
          UPDATE profiles SET school = ?, canvas_origin = CASE WHEN canvas_origin = '' AND ? != '' THEN ? ELSE canvas_origin END
          WHERE id = ? AND school = ''
        `).bind(school, school === 'BI Oslo' ? DEFAULT_CANVAS_ORIGIN : '', school === 'BI Oslo' ? DEFAULT_CANVAS_ORIGIN : '', me.id).run().catch(() => {});
      }
    } else if (source === 'ed') {
      const edRes = await mergePersonalEdBackup(db, me.id, data.courses, Array.isArray(data.threads) ? data.threads : [], syncedAtIso, now);
      if (edRes.overflow) return reply({ error: 'Synced backup exceeds storage limit.' }, 413);
      personal = { syncedCourses: edRes.syncedCourses, deadlineCount: 0, threadCount: edRes.threadCount, eventCount: 0, examLinkCount: 0, logisticsCount: 0, overflow: false };
    }

    let deduped = new Map();
    if (source === 'ed') {
      deduped = await resolveEdCourseKeys(db, data.courses, edSchool, edSlug);
    } else if (source === 'portal') {
      // Group sanitized official past-exam links from BI Portal by course code so they merge into community_courses
      const portalLinksByCode = new Map();
      const portalCourseNamesByCode = new Map();
      for (const lk of (Array.isArray(data.pastExamLinks) ? data.pastExamLinks : []).slice(0, 100)) {
        if (!lk || typeof lk !== 'object') continue;
        const cleanUrl = cleanOfficialAcademicUrl(lk.url);
        if (!cleanUrl || cleanUrl === 'https://portal.bi.no/') continue;
        const label = cleanText(lk.label || lk.title, 140);
        if (!label) continue;
        const cCode = normalizeCourseCode(lk.courseCode || '', lk.courseName || label);
        if (!cCode) continue;
        if (lk.courseName && !portalCourseNamesByCode.has(cCode)) {
          portalCourseNamesByCode.set(cCode, cleanDisplayCourseTitle(lk.courseName, cCode));
        }
        const list = portalLinksByCode.get(cCode) || [];
        list.push({
          label,
          url: cleanUrl,
          kind: lk.kind === 'guide' ? 'guide' : lk.kind === 'syllabus' ? 'syllabus' : 'exam',
          year: cleanText(String(lk.year || ''), 12),
          semester: cleanText(lk.semester || '', 24),
        });
        portalLinksByCode.set(cCode, list);
      }

      for (const item of data.courses) {
        const rawName = cleanText(item?.name || item?.title, 160);
        const code = normalizeCourseCode(item?.code || '', rawName);
        if (!code || isNonCourseShell(code, rawName || code)) continue;
        const name = cleanDisplayCourseTitle(rawName || code, code);
        const cid = numericId.test(String(item?.canvasId || '')) ? String(item.canvasId) : '';
        const examLinks = cleanExamLinks(portalLinksByCode.get(code) || [], 12);
        const officialExamUrl = examLinks.find((l) => l.kind === 'exam' || l.kind === 'guide')?.url || '';
        const examFormat = cleanExamFormat(item?.examFormat);
        if (!deduped.has(code)) {
          deduped.set(code, { id: cid, code, name, topics: [], examLinks, officialExamUrl, syllabusUrl: '', examFormat, isFiller: false });
        } else {
          const prev = deduped.get(code);
          if (examLinks.length) {
            prev.examLinks = mergeExamLinks(prev.examLinks, examLinks, 20);
            prev.officialExamUrl = prev.officialExamUrl || officialExamUrl;
          }
          if (examFormat) {
            prev.examFormat = mergeExamFormat(prev.examFormat, examFormat);
          }
        }
      }
      // Also merge exam links synced directly from /eksamen/tidligere-eksamensoppgaver/ when courses[] is empty
      for (const [code, links] of portalLinksByCode.entries()) {
        if (deduped.has(code)) continue;
        const cleaned = cleanExamLinks(links, 12);
        if (!cleaned.length) continue;
        const name = portalCourseNamesByCode.get(code) || code;
        if (isNonCourseShell(code, name)) continue;
        const officialExamUrl = cleaned.find((l) => l.kind === 'exam' || l.kind === 'guide')?.url || '';
        deduped.set(code, { id: '', code, name, topics: [], examLinks: cleaned, officialExamUrl, syllabusUrl: '', examFormat: null, isFiller: false });
      }
    } else {
      for (const item of data.courses) {
        const parsed = courseMetadata(item);
        if (!parsed || parsed.isFiller) continue;
        // Require an actual course code for community directory sharing so random non-course shells never pollute the catalog
        if (!parsed.code) continue;
        const key = slug === 'BI'
          ? (parsed.code || `BI-${parsed.id}`)
          : parsed.code ? `${slug}-${parsed.code}` : `${slug}-${parsed.id}`;
        const prev = deduped.get(key);
        if (prev) {
          prev.topics = cleanTopics([...prev.topics, ...parsed.topics]);
          prev.examLinks = mergeExamLinks(prev.examLinks || [], parsed.examLinks || [], 12);
          prev.officialExamUrl = prev.officialExamUrl || parsed.officialExamUrl || '';
          prev.syllabusUrl = prev.syllabusUrl || parsed.syllabusUrl || '';
          prev.examFormat = mergeExamFormat(prev.examFormat, parsed.examFormat);
          prev.recentFeed = [...(prev.recentFeed || []), ...(parsed.recentFeed || [])].slice(0, 20);
          prev.lockedItems = [...(prev.lockedItems || []), ...(parsed.lockedItems || [])].slice(0, 20);
        } else {
          deduped.set(key, parsed);
        }
      }
    }

    let communityStats = { createdCount: 0, updatedCount: 0, syllabusDeltaCourses: 0, addedTopicsCount: 0 };
    if (sharePublic && deduped.size) {
      communityStats = await upsertCommunityCourses(
        db,
        me.id,
        deduped,
        source === 'portal' ? 'canvas' : source,
        now,
        canvasOrigin,
        school
      );
    }

    const matchedCommunityAssets = await fetchMatchedCommunityAssets(db, [...deduped.keys()]);

    return reply({
      ok: true,
      source,
      school,
      detectedMajor: personal.detectedMajor || '',
      canvasOrigin: source === 'canvas' || source === 'portal' ? canvasOrigin : '',
      sharedPublic: sharePublic,
      syncedCourses: source === 'canvas' || source === 'portal' ? personal.syncedCourses : (personal.syncedCourses || deduped.size),
      deadlineCount: personal.deadlineCount,
      eventCount: personal.eventCount || 0,
      examLinkCount: personal.examLinkCount || 0,
      logisticsCount: personal.logisticsCount || 0,
      newCount: personal.newCount || 0,
      lockedCount: personal.lockedCount || 0,
      threadCount: personal.threadCount || 0,
      createdCount: communityStats.createdCount,
      updatedCount: communityStats.updatedCount,
      syllabusDeltaCourses: communityStats.syllabusDeltaCourses || 0,
      addedTopicsCount: communityStats.addedTopicsCount || 0,
      matchedCommunityAssets,
    });
  }

  // Layer 3: Copyright-safe anonymized Exam Blueprint submission & multi-semester consensus merge.
  // Accepts ONLY structural statistics (duration, format, MCQ/written mix, topic weight %) — ZERO verbatim text!
  if (path === '/courses/blueprint' && request.method === 'POST' && me) {
    await ensureCommunityCourseColumns(db);
    const rawCode = cleanText(data.code || data.courseCode || data.blueprint?.courseCode || '', 32);
    const normCode = normalizeCourseCode(rawCode, data.title || data.courseTitle || '')
      || rawCode.toUpperCase().replace(/[^A-Z0-9ÆØÅ]/g, '').slice(0, 24);
    if (!normCode || !/[A-ZÆØÅ]/.test(normCode) || !/\d/.test(normCode)) {
      return reply({ error: 'Provide a valid course code (e.g. BED-100, EBA1181, SØK1001).' }, 400);
    }
    const rawSchool = normalizeSchoolName(data.school || data.blueprint?.school || '') || 'BI Oslo';
    const slug = schoolSlugForName(rawSchool) || 'BI';
    const courseKey = slug === 'BI' ? normCode : `${slug}-${normCode}`;
    const incoming = cleanExamBlueprint(data.blueprint || data);
    if (!incoming) {
      return reply({ error: 'Invalid exam blueprint payload (needs questionCount and at least 1 topic).' }, 400);
    }
    const existing = await db.prepare(
      'SELECT course_key, title, exam_blueprint_json, topics_json, status FROM community_courses WHERE course_key = ?'
    ).bind(courseKey).first().catch(() => null);

    if (existing?.status === 'rejected') {
      return reply({ error: 'This course entry is locked by moderators.' }, 403);
    }

    const merged = mergeExamBlueprints(existing?.exam_blueprint_json || '', incoming, now);
    const mergedJson = JSON.stringify(merged);
    const courseTitle = cleanText(data.title || data.courseTitle || existing?.title || `${normCode} (${rawSchool})`, 140);

    if (!existing) {
      const initTopics = JSON.stringify(merged.topics.map((t) => t.name).slice(0, 12));
      await db.prepare(`
        INSERT INTO community_courses(
          course_key, code, title, canvas_id, canvas_origin, school, status, last_seen_at,
          topics_json, contributor_count, sync_count, verified, exam_blueprint_json
        )
        VALUES (?, ?, ?, '', '', ?, 'approved', ?, ?, 1, 1, 0, ?)
      `).bind(courseKey, normCode, courseTitle, rawSchool, now, initTopics, mergedJson).run();
    } else {
      await db.prepare(`
        UPDATE community_courses
        SET exam_blueprint_json = ?, last_seen_at = ?
        WHERE course_key = ?
      `).bind(mergedJson, now, courseKey).run();
    }

    await db.prepare(`
      INSERT OR IGNORE INTO community_course_contributors(course_key, profile_id, synced_at)
      VALUES (?, ?, ?)
    `).bind(courseKey, me.id, now).run().catch(() => {});

    await recordCourseSyncLineage(db, {
      courseKey,
      source: 'blueprint',
      topics: !existing ? merged.topics.map((t) => t.name).slice(0, 12) : [],
      examBlueprint: merged,
      isNewCourse: !existing,
      now,
    });

    return reply({ ok: true, courseKey, school: rawSchool, code: normCode, examBlueprint: merged });
  }

  // Legacy/manual propose route (now also merges & deduplicates cleanly, public by default)
  if (path === '/courses/propose' && request.method === 'POST' && me) {
    await ensureCommunityCourseColumns(db);
    if (!Array.isArray(data.courses) || data.courses.length > 60) {
      return reply({ error: 'Choose up to 60 course suggestions.' }, 400);
    }
    const canvasOrigin = cleanCanvasOrigin(data.canvasOrigin);
    const school = schoolForOrigin(canvasOrigin);
    const slug = schoolSlugForOrigin(canvasOrigin);
    const seen = new Map();
    for (const item of data.courses) {
      const course = courseMetadata(item);
      if (!course || course.isFiller || !course.code) continue;
      const key = slug === 'BI'
        ? (course.code || 'BI-' + course.id)
        : course.code ? `${slug}-${course.code}` : `${slug}-${course.id}`;
      seen.set(key, course);
    }
    const stats = seen.size ? await upsertCommunityCourses(db, me.id, seen, 'canvas', now, canvasOrigin, school) : { createdCount: 0, updatedCount: 0 };
    return reply({ accepted: seen.size, ...stats });
  }

  if (path === '/admin/courses' && isAdmin) {
    await ensureCommunityCourseColumns(db);
    if (request.method === 'GET') {
      const { results } = await db.prepare(`
        SELECT course_key AS id, code, title, canvas_id AS canvasId,
          canvas_origin AS canvasOrigin, school,
          ed_course_id AS edCourseId, ed_host AS edHost,
          topics_json AS topicsJson, contributor_count AS contributorCount,
          sync_count AS syncCount, verified, status, last_seen_at AS lastSeenAt,
          official_exam_url AS officialExamUrl, exam_links_json AS examLinksJson,
          syllabus_url AS syllabusUrl
        FROM community_courses
        ORDER BY status = 'rejected', verified DESC, last_seen_at DESC
        LIMIT 200
      `).all();
      return reply({
        courses: (results || []).map((r) => {
          let topics = [];
          try { topics = JSON.parse(r.topicsJson || '[]'); } catch {}
          let rawExamLinks = [];
          try { rawExamLinks = JSON.parse(r.examLinksJson || '[]'); } catch {}
          const examLinks = cleanExamLinks(rawExamLinks, 20);
          const hasCanvas = Boolean(r.canvasId);
          const origin = hasCanvas ? cleanCanvasOrigin(r.canvasOrigin || DEFAULT_CANVAS_ORIGIN) : '';
          return {
            id: r.id,
            code: r.code || '',
            title: r.title,
            canvasId: r.canvasId || '',
            canvasOrigin: origin,
            school: r.school || (origin ? schoolForOrigin(origin) : ''),
            edCourseId: r.edCourseId || '',
            edHost: r.edHost || '',
            topicCount: Array.isArray(topics) ? topics.length : 0,
            examLinkCount: examLinks.length,
            officialExamUrl: cleanOfficialAcademicUrl(r.officialExamUrl || ''),
            syllabusUrl: cleanOfficialAcademicUrl(r.syllabusUrl || ''),
            contributorCount: Number(r.contributorCount || 1),
            syncCount: Number(r.syncCount || 1),
            verified: Boolean(r.verified),
            status: r.status,
            lastSeenAt: Number(r.lastSeenAt || 0),
          };
        }),
      });
    }
    if (request.method === 'POST' && typeof data.id === 'string' && data.id.length <= 40) {
      if (typeof data.verified === 'boolean') {
        await db.prepare('UPDATE community_courses SET verified = ? WHERE course_key = ?')
          .bind(data.verified ? 1 : 0, data.id).run();
        return reply({ ok: true });
      }
      if (['approved', 'rejected', 'pending'].includes(data.status)) {
        await db.prepare('UPDATE community_courses SET status = ? WHERE course_key = ?')
          .bind(data.status, data.id).run();
        return reply({ ok: true });
      }
    }
  }

  return reply({ error: 'Course action unavailable.' }, 403);
}
