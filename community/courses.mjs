// Collaborative, deduplicated Community Course Catalog + Personal Canvas/Ed Sync.
// Copyright safety: stores ONLY course codes, titles, Canvas/Ed IDs, and module/syllabus
// topic headings (never copyrighted PDFs, slides, or private student posts).
// Personal assignment deadlines stay strictly private inside the student's own study_backups.

const numericId = /^[1-9][0-9]{0,19}$/;
const codeExtract3to6 = /(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})(?:\s*[-_]\s*|\s?)(\d{3,6})(?!\d)/;
const codeExtract2 = /(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})[-_]?(\d{2})(?![A-Za-z0-9ÆØÅæøå])/;
const skipCode2Prefix = new Set(['WEEK', 'UKE', 'KAP', 'DEL', 'PART', 'MOD', 'SEM', 'DAG', 'DAY', 'TEMA', 'LEC', 'LAB', 'SET', 'CH', 'NO', 'NR', 'VG', 'H2', 'V2']);
const validEdHosts = new Set(['edstem.org', 'eu.edstem.org', 'us.edstem.org', 'au.edstem.org']);

const DEFAULT_CANVAS_ORIGIN = 'https://canvas.bi.no';
const KNOWN_CANVAS_SCHOOLS = {
  'canvas.bi.no': { school: 'BI Oslo', slug: 'BI' },
  'bi.instructure.com': { school: 'BI Oslo', slug: 'BI' },
  'uia.instructure.com': { school: 'UiA', slug: 'UIA' },
  'canvas.uia.no': { school: 'UiA', slug: 'UIA' },
  'mitt.uib.no': { school: 'UiB', slug: 'UIB' },
  'uib.instructure.com': { school: 'UiB', slug: 'UIB' },
  'uio.instructure.com': { school: 'UiO', slug: 'UIO' },
  'canvas.uio.no': { school: 'UiO', slug: 'UIO' },
  'ntnu.instructure.com': { school: 'NTNU', slug: 'NTNU' },
  'canvas.ntnu.no': { school: 'NTNU', slug: 'NTNU' },
  'oslomet.instructure.com': { school: 'OsloMet', slug: 'OSLOMET' },
  'canvas.oslomet.no': { school: 'OsloMet', slug: 'OSLOMET' },
  'nhh.instructure.com': { school: 'NHH', slug: 'NHH' },
  'canvas.nhh.no': { school: 'NHH', slug: 'NHH' },
  'uis.instructure.com': { school: 'UiS', slug: 'UIS' },
  'canvas.uis.no': { school: 'UiS', slug: 'UIS' },
  'uit.instructure.com': { school: 'UiT', slug: 'UIT' },
  'canvas.uit.no': { school: 'UiT', slug: 'UIT' },
  'usn.instructure.com': { school: 'USN', slug: 'USN' },
  'canvas.usn.no': { school: 'USN', slug: 'USN' },
  'nmbu.instructure.com': { school: 'NMBU', slug: 'NMBU' },
  'canvas.nmbu.no': { school: 'NMBU', slug: 'NMBU' },
  'hvl.instructure.com': { school: 'HVL', slug: 'HVL' },
  'canvas.hvl.no': { school: 'HVL', slug: 'HVL' },
  'kristiania.instructure.com': { school: 'Kristiania', slug: 'HK' },
  'canvas.kristiania.no': { school: 'Kristiania', slug: 'HK' },
};
const INSTRUCTURE_SKIP_SUBS = new Set(['login', 'sso', 'sso-login', 'cdn', 'canvas-cdn', 'community', 'www', 'status']);

export function cleanCanvasOrigin(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return DEFAULT_CANVAS_ORIGIN;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' || u.username || u.password) return DEFAULT_CANVAS_ORIGIN;
    const host = u.hostname.toLowerCase();
    if (KNOWN_CANVAS_SCHOOLS[host]) return `https://${host}`;
    if (/^canvas\.[a-z0-9-]+\.no$/.test(host)) return `https://${host}`;
    const m = host.match(/^([a-z0-9-]+)\.instructure\.com$/);
    if (m && !INSTRUCTURE_SKIP_SUBS.has(m[1])) return `https://${host}`;
  } catch {}
  return DEFAULT_CANVAS_ORIGIN;
}

export function schoolForOrigin(origin) {
  try {
    const host = new URL(cleanCanvasOrigin(origin)).hostname.toLowerCase();
    if (KNOWN_CANVAS_SCHOOLS[host]) return KNOWN_CANVAS_SCHOOLS[host].school;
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
    if (KNOWN_CANVAS_SCHOOLS[host]) return KNOWN_CANVAS_SCHOOLS[host].slug;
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
  { re: /økonomi\s+og\s+administrasjon|(?:^|[^a-z0-9æøå])økad(?=$|[^a-z0-9æøå])|siviløkonom/i, major: 'Økonomi og administrasjon (ØkAd)' },
  { re: /industriell\s+økonomi|(?:^|[^a-z0-9æøå])indøk(?=$|[^a-z0-9æøå])/i, major: 'Indøk (Industriell økonomi)' },
  { re: /datateknologi|informatikk|computer\s+science/i, major: 'Datateknologi / Informatikk' },
  { re: /\bfinans\b|\bfinance\b/i, major: 'Finans' },
  { re: /markedsføring|marketing/i, major: 'Markedsføringsledelse' },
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
  return {
    id: String(item.id),
    name,
    rawName,
    code,
    isFiller: isNonCourseShell(code, rawName, topics),
    topics,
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

export function cleanPortalSnapshot(raw, prevSnapshot = null) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!Number.isFinite(Date.parse(raw.syncedAt))) return null;
  const syncedAt = new Date(raw.syncedAt).toISOString();
  const school = cleanText(raw.school || 'BI Oslo', 40) || 'BI Oslo';
  const portalOrigin = cleanBiPortalUrl(raw.portalOrigin || 'https://portal.bi.no/', 'https://portal.bi.no/');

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
      ? `https://canvas.bi.no/courses/${canvasId}`
      : (typeof item.canvasUrl === 'string' && item.canvasUrl.startsWith('https://canvas.bi.no/')
          ? cleanBiPortalUrl(item.canvasUrl, '')
          : '');
    courses.push({
      code,
      name: cleanDisplayCourseTitle(rawName || code, code),
      canvasId,
      canvasUrl,
      portalExamUrl: 'https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/',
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
      url: cleanBiPortalUrl(d.url, 'https://portal.bi.no/'),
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
      url: cleanBiPortalUrl(ev.url, 'https://portal.bi.no/'),
    });
    if (events.length >= 25) break;
  }

  const pastExamLinks = [];
  const seenLink = new Set();
  for (const lk of (Array.isArray(raw.pastExamLinks) ? raw.pastExamLinks : []).slice(0, 100)) {
    if (!lk || typeof lk !== 'object') continue;
    const url = cleanBiPortalUrl(lk.url, '');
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

  // Merge non-empty sections from previous snapshot so Home sync & Past-Exams sync complement each other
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
      mergedCourseMap.set(k, {
        code: nc.code || ex.code || '',
        name: (nc.name && nc.name !== nc.code) ? nc.name : (ex.name || nc.name),
        canvasId: nc.canvasId || ex.canvasId || '',
        canvasUrl: nc.canvasUrl || ex.canvasUrl || '',
        portalExamUrl: nc.portalExamUrl || ex.portalExamUrl || 'https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/',
      });
    } else {
      mergedCourseMap.set(k, nc);
    }
  }
  const mergedCourses = [...mergedCourseMap.values()].slice(0, 40);
  const mergedDeadlines = deadlines.length ? deadlines : (Array.isArray(prev?.deadlines) ? prev.deadlines.slice(0, 20) : []);
  const mergedEvents = events.length ? events : (Array.isArray(prev?.events) ? prev.events.slice(0, 25) : []);
  const mergedExamLinks = pastExamLinks.length ? pastExamLinks : (Array.isArray(prev?.pastExamLinks) ? prev.pastExamLinks.slice(0, 80) : []);

  if (!mergedCourses.length && !mergedDeadlines.length && !mergedEvents.length && !mergedExamLinks.length) {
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
    return { syncedCourses: 0, deadlineCount: 0, eventCount: 0, examLinkCount: 0, overflow: false };
  }
  if (row) {
    const payload = (existingPayload && typeof existingPayload === 'object')
      ? existingPayload
      : { format: 'study-os-backup-v1', syncedAt: syncedAtIso, progress: { records: {} }, attempts: [], sessions: [], customSchedule: { enabled: false, prefs: {}, blocks: [] } };
    payload.portalSnapshot = snapshot;
    const serialized = JSON.stringify(payload);
    if (serialized.length > MAX_BACKUP_PAYLOAD_BYTES) {
      return { syncedCourses: 0, deadlineCount: 0, eventCount: 0, examLinkCount: 0, overflow: true };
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
      return { syncedCourses: 0, deadlineCount: 0, eventCount: 0, examLinkCount: 0, overflow: true };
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
    cleanCourses.push({
      id: meta.id,
      name: meta.name,
      code: meta.code,
      url,
      topics: meta.topics.slice(0, 20).map((t) => t.slice(0, 80)),
      assignments,
      recentFeed: cleanRecentFeed(item.recentFeed, url, itemOrigin),
      lockedItems: cleanLockedItems(item.lockedItems, url, itemOrigin),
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
    if (serialized.length > MAX_BACKUP_PAYLOAD_BYTES) return { syncedCourses: 0, deadlineCount: 0, newCount: 0, lockedCount: 0, detectedMajor: '', overflow: true };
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
    if (serialized.length > MAX_BACKUP_PAYLOAD_BYTES) return { syncedCourses: 0, deadlineCount: 0, newCount: 0, lockedCount: 0, detectedMajor: '', overflow: true };
    await db.prepare(`
      INSERT INTO study_backups(profile_id, payload, updated_at, record_count, attempt_count, session_count)
      VALUES (?, ?, ?, 0, 0, 0)
    `).bind(profileId, serialized, now).run();
  }
  return {
    syncedCourses: cleanCourses.length,
    deadlineCount,
    newCount: lastSyncDiff.newCount,
    lockedCount: lastSyncDiff.lockedCount,
    detectedMajor,
    overflow: false,
  };
}

async function upsertCommunityCourses(db, profileId, entries, source, now, canvasOrigin = DEFAULT_CANVAS_ORIGIN, school = '') {
  let createdCount = 0;
  let updatedCount = 0;
  let syllabusDeltaCourses = 0;
  let addedTopicsCount = 0;
  const resolvedOrigin = source === 'canvas' ? cleanCanvasOrigin(canvasOrigin) : '';
  const resolvedSchool = source === 'canvas' ? (cleanText(school, 40) || schoolForOrigin(resolvedOrigin)) : '';
  const entryList = [...entries];
  if (!entryList.length) return { createdCount: 0, updatedCount: 0, syllabusDeltaCourses: 0, addedTopicsCount: 0 };

  // 1. Batch-fetch existing course rows in a single D1 round-trip (eliminates N+1 sequential queries)
  const readStmts = entryList.map(([key]) => db.prepare(`
    SELECT course_key, code, title, canvas_id, canvas_origin, school, status, topics_json, ed_course_id, ed_host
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
  for (const [key, course] of entryList) {
    const existing = existingByKey.get(key);
    if (!existing) {
      const topicsJson = JSON.stringify(course.topics || []);
      writeStmts.push(db.prepare(`
        INSERT INTO community_courses(
          course_key, code, title, canvas_id, canvas_origin, school, status, last_seen_at,
          topics_json, ed_course_id, ed_host, contributor_count, sync_count, verified
        ) VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, 1, 1, 0)
        ON CONFLICT(course_key) DO NOTHING
      `).bind(
        key,
        course.code || '',
        course.name,
        source === 'canvas' ? course.id : '',
        resolvedOrigin,
        resolvedSchool,
        now,
        topicsJson,
        source === 'ed' ? course.id : '',
        source === 'ed' ? (course.host || 'eu.edstem.org') : ''
      ));
      writeStmts.push(db.prepare(`
        INSERT INTO community_course_contributors(course_key, profile_id, synced_at)
        VALUES (?, ?, ?)
        ON CONFLICT(course_key, profile_id) DO UPDATE SET synced_at = excluded.synced_at
      `).bind(key, profileId, now));
      createdCount += 1;
      continue;
    }

    // Existing course found — contribute directly without creating a duplicate. Never resurrect rejected rows.
    const topicDiff = mergeTopicsWithDiff(existing.topics_json, course.topics || []);
    const nextTopics = JSON.stringify(topicDiff.topics);
    if (topicDiff.addedTopics.length > 0) {
      addedTopicsCount += topicDiff.addedTopics.length;
      if (topicDiff.deltaPct >= 0.2 || topicDiff.addedTopics.length >= 2) {
        syllabusDeltaCourses += 1;
      }
    }
    const nextTitle = course.name.length >= (existing.title || '').length && existing.status !== 'rejected'
      ? course.name
      : existing.title;
    const nextCanvasId = source === 'canvas' ? course.id : (existing.canvas_id || '');
    const nextCanvasOrigin = source === 'canvas' ? resolvedOrigin : (existing.canvas_origin || '');
    const nextSchool = source === 'canvas' ? resolvedSchool : (existing.school || '');
    const nextEdId = source === 'ed' ? course.id : (existing.ed_course_id || '');
    const nextEdHost = source === 'ed' ? (course.host || 'eu.edstem.org') : (existing.ed_host || '');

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
        contributor_count = MAX(1, (SELECT COUNT(*) FROM community_course_contributors WHERE course_key = ?)),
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
      key,
      now,
      key
    ));
    updatedCount += 1;
  }

  if (writeStmts.length) {
    if (typeof db.batch === 'function') {
      await db.batch(writeStmts);
    } else {
      for (const stmt of writeStmts) await stmt.run();
    }
  }

  return { createdCount, updatedCount, syllabusDeltaCourses, addedTopicsCount };
}

export async function handleCourses({ path, request, db, data, me, isAdmin, now, reply }) {
  if (path === '/courses' && request.method === 'GET') {
    const { results } = await db.prepare(`
      SELECT course_key AS id, code, title, canvas_id AS canvasId,
        canvas_origin AS canvasOrigin, school,
        ed_course_id AS edCourseId, ed_host AS edHost,
        topics_json AS topicsJson, contributor_count AS contributorCount,
        sync_count AS syncCount, verified, last_seen_at AS lastSeenAt
      FROM community_courses
      WHERE status = 'approved'
      ORDER BY verified DESC, contributor_count DESC, code ASC, title ASC
      LIMIT 300
    `).all();
    const courses = (results || []).map((r) => {
      let topics = [];
      try { topics = JSON.parse(r.topicsJson || '[]'); } catch {}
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
    const source = data.source === 'ed' ? 'ed' : data.source === 'portal' ? 'portal' : 'canvas';
    const sharePublic = data.sharePublic !== false; // default TRUE!
    if (!Array.isArray(data.courses) || data.courses.length > 80) {
      return reply({ error: 'Send up to 80 courses per sync.' }, 400);
    }
    const canvasOrigin = source === 'canvas'
      ? cleanCanvasOrigin(data.canvasOrigin)
      : source === 'portal'
      ? DEFAULT_CANVAS_ORIGIN
      : DEFAULT_CANVAS_ORIGIN;
    const school = source === 'canvas'
      ? schoolForOrigin(canvasOrigin)
      : source === 'portal'
      ? (cleanText(data.school || 'BI Oslo', 40) || 'BI Oslo')
      : '';
    const slug = source === 'canvas' ? schoolSlugForOrigin(canvasOrigin) : source === 'portal' ? 'BI' : 'ED';
    const syncedAtIso = Number.isFinite(Date.parse(data.capturedAt))
      ? new Date(data.capturedAt).toISOString()
      : new Date(now).toISOString();

    let personal = { syncedCourses: 0, deadlineCount: 0, threadCount: 0, eventCount: 0, examLinkCount: 0, detectedMajor: '', overflow: false };
    if (source === 'canvas') {
      personal = { ...(await mergePersonalCanvasBackup(db, me.id, data.courses, syncedAtIso, now, canvasOrigin)), threadCount: 0, eventCount: 0, examLinkCount: 0 };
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
      }, syncedAtIso, now);
      if (pRes.overflow) return reply({ error: 'Synced backup exceeds storage limit.' }, 413);
      personal = { ...pRes, threadCount: 0 };
      if (!me.school && school) {
        await db.prepare(`
          UPDATE profiles SET school = ?, canvas_origin = CASE WHEN canvas_origin = '' THEN ? ELSE canvas_origin END
          WHERE id = ? AND school = ''
        `).bind(school, DEFAULT_CANVAS_ORIGIN, me.id).run().catch(() => {});
      }
    } else if (source === 'ed') {
      const edRes = await mergePersonalEdBackup(db, me.id, data.courses, Array.isArray(data.threads) ? data.threads : [], syncedAtIso, now);
      if (edRes.overflow) return reply({ error: 'Synced backup exceeds storage limit.' }, 413);
      personal = { syncedCourses: edRes.syncedCourses, deadlineCount: 0, threadCount: edRes.threadCount, eventCount: 0, examLinkCount: 0, overflow: false };
    }

    const deduped = new Map();
    for (const item of data.courses) {
      if (source === 'portal') {
        const rawName = cleanText(item?.name || item?.title, 160);
        const code = normalizeCourseCode(item?.code || '', rawName);
        if (!code || isNonCourseShell(code, rawName || code)) continue;
        const name = cleanDisplayCourseTitle(rawName || code, code);
        const cid = numericId.test(String(item?.canvasId || '')) ? String(item.canvasId) : '';
        if (!deduped.has(code)) {
          deduped.set(code, { id: cid, code, name, topics: [], isFiller: false });
        }
        continue;
      }
      const parsed = source === 'ed' ? edCourseMetadata(item) : courseMetadata(item);
      if (!parsed || parsed.isFiller) continue;
      // Require an actual course code for community directory sharing so random non-course shells never pollute the catalog
      if (source === 'canvas' && !parsed.code) continue;
      const key = source === 'ed'
        ? (parsed.code || `ED-${parsed.id}`)
        : slug === 'BI'
        ? (parsed.code || `BI-${parsed.id}`)
        : parsed.code ? `${slug}-${parsed.code}` : `${slug}-${parsed.id}`;
      const prev = deduped.get(key);
      if (prev) {
        prev.topics = cleanTopics([...prev.topics, ...parsed.topics]);
      } else {
        deduped.set(key, parsed);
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
      newCount: personal.newCount || 0,
      lockedCount: personal.lockedCount || 0,
      threadCount: personal.threadCount || 0,
      createdCount: communityStats.createdCount,
      updatedCount: communityStats.updatedCount,
      syllabusDeltaCourses: communityStats.syllabusDeltaCourses || 0,
      addedTopicsCount: communityStats.addedTopicsCount || 0,
    });
  }

  // Legacy/manual propose route (now also merges & deduplicates cleanly, public by default)
  if (path === '/courses/propose' && request.method === 'POST' && me) {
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
    if (request.method === 'GET') {
      const { results } = await db.prepare(`
        SELECT course_key AS id, code, title, canvas_id AS canvasId,
          canvas_origin AS canvasOrigin, school,
          ed_course_id AS edCourseId, ed_host AS edHost,
          topics_json AS topicsJson, contributor_count AS contributorCount,
          sync_count AS syncCount, verified, status, last_seen_at AS lastSeenAt
        FROM community_courses
        ORDER BY status = 'rejected', verified DESC, last_seen_at DESC
        LIMIT 200
      `).all();
      return reply({
        courses: (results || []).map((r) => {
          let topics = [];
          try { topics = JSON.parse(r.topicsJson || '[]'); } catch {}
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
