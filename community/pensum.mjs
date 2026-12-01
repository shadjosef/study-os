// Live official Norwegian multi-year Pensum & Curriculum backend (`GET /books/pensum`).
// Official public sources:
//   - BI Oslo (8241): BI Talis Aspire (https://binorway.rl.talis.com/)
//   - NTNU, UiO, UiB, UiA, NHH, OsloMet, UiT: Sikt Open Leganto API (https://gw-sikt.intark.uh-it.no/leganto-open-api)
// Zero npm dependencies; edge-cached for 24h under canonical internal keys.

const TALIS_BASE = 'https://binorway.rl.talis.com';
const LEGANTO_BASE = 'https://gw-sikt.intark.uh-it.no/leganto-open-api';

const UPSTREAM_TIMEOUT_MS = 7_500;
const EDGE_CACHE_CONTROL = 'public, max-age=86400'; // 24 hours
const MAX_BOOKS_PER_TERM = 12;
const MAX_TERMS = 2;
const MAX_LEGANTO_CANDIDATES = 6;
const DEFAULT_CURRENT_YEAR = 2026;
const DEFAULT_PREVIOUS_YEAR = 2025;

const NTNU_FALLBACK_NOTE = 'NTNU publiserer pensum direkte i emnebeskrivelsen / ved semesterstart.';

export const INST_META = Object.freeze({
  '8241': Object.freeze({ inst: '8241', school: 'BI Oslo', source: 'talis', sourceLabel: 'BI Talis Aspire', slug: 'bi' }),
  '1150': Object.freeze({ inst: '1150', school: 'NTNU', source: 'leganto', sourceLabel: 'Sikt Leganto (NTNU)', slug: 'ntnu' }),
  '1110': Object.freeze({ inst: '1110', school: 'UiO', source: 'leganto', sourceLabel: 'Sikt Leganto (UiO)', slug: 'uio' }),
  '1120': Object.freeze({ inst: '1120', school: 'UiB', source: 'leganto', sourceLabel: 'Sikt Leganto (UiB)', slug: 'uib' }),
  '1171': Object.freeze({ inst: '1171', school: 'UiA', source: 'leganto', sourceLabel: 'Sikt Leganto (UiA)', slug: 'uia' }),
  '1240': Object.freeze({ inst: '1240', school: 'NHH', source: 'leganto', sourceLabel: 'Sikt Leganto (NHH)', slug: 'nhh' }),
  '1175': Object.freeze({ inst: '1175', school: 'OsloMet', source: 'leganto', sourceLabel: 'Sikt Leganto (OsloMet)', slug: 'oslomet' }),
  '1130': Object.freeze({ inst: '1130', school: 'UiT', source: 'leganto', sourceLabel: 'Sikt Leganto (UiT)', slug: 'uit' }),
});

const BI_SLUG_ALIASES = Object.freeze({
  eba1181: ['eba1180'],
  eba1182: ['eba1180'],
  eba2904: ['exc2904'],
});

const COURSE_CODE_RE = /^[A-Za-z0-9ÆØÅæøå _-]{2,20}$/;
const HAS_ALNUM_RE = /[A-Za-z0-9ÆØÅæøå]/;
const ISBN13_RE = /^97[89]\d{10}$/;
const REQUIRED_RE = /\b(?:obligatorisk|compulsory|essential|required|kjernepensum|hovedpensum)\b/i;
const RECOMMENDED_RE = /\b(?:anbefalt|recommended|optional|valgfri(?:tt|e)?|tillegg(?:slitteratur)?|støttelitteratur|supplementary|background|videre\s+lesning)\b/i;
const PLACEHOLDER_TITLE_RE = /^(?:the\s+syllabus|syllabus\s+(?:in|for)\s+this\s+course|pensum\s+(?:for|i)\s+dette\s+(?:kurset|emnet)|pensum\s+(?:vil\s+bli|blir|publiseres|legges\s+ut)|pensumliste\s+(?:vil\s+bli|blir|publiseres)|litteratur(?:liste)?\s+(?:vil\s+bli|blir|publiseres)|ingen\s+fast(?:e)?\s+pensumb|see\s+canvas|se\s+canvas|det\s+er\s+ikke\s+satt\s+opp)/i;
const PLACEHOLDER_BODY_RE = /(?:available\s+digitally\s+in\s+canvas|tilgjengelig\s+digitalt\s+i\s+canvas|made\s+available\s+(?:digitally|throughout\s+the\s+semester)|gjort\s+tilgjengelig\s+(?:digitalt|underveis)|publiseres\s+i\s+canvas|legges\s+ut\s+i\s+canvas)/i;
const CORPORATE_AUTHOR_RE = /\b(?:as|asa|ltd|inc|llc|gmbh|university|universitet|institutt|institute|departement|ministry|forlag|press|publishing|foundation|organization|organisation|committee|association|society|core\s+econ)\b/i;

const RDF_USES_LIST = 'http://purl.org/vocab/resourcelist/schema#usesList';
const RDF_LAST_UPDATED = 'http://purl.org/vocab/resourcelist/schema#lastUpdated';
const RDF_LAST_PUBLISHED = 'http://purl.org/vocab/resourcelist/schema#lastPublished';
const RDF_SIOC_NAME = 'http://rdfs.org/sioc/spec/name';
const RDF_HAS_TIME_PERIOD = 'http://lists.talis.com/schema/temp#hasTimePeriod';
const RDF_DCTERMS_TITLE = 'http://purl.org/dc/terms/title';
const RDF_TP_START_DATE = 'http://lists.talis.com/schema/temp#startDate';

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isInteger(n) && n >= 32 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    });
}

function cleanText(raw, maxLen = 200) {
  if (raw === null || raw === undefined) return '';
  let s = String(raw);
  if (s.includes('<') && s.includes('>')) {
    s = s.replace(/<[^>]*>/g, ' ');
  }
  if (s.includes('&')) {
    s = decodeHtmlEntities(s);
  }
  return s
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, maxLen)
    .trim();
}

function sanitizeSafeHttpsUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f\s]/.test(trimmed)) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' || u.username || u.password) return '';
    if (u.port && u.port !== '443') return '';
    return u.toString();
  } catch {
    return '';
  }
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function cleanCourseCodeParam(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!COURSE_CODE_RE.test(cleaned) || !HAS_ALNUM_RE.test(cleaned)) return '';
  return cleaned.toUpperCase();
}

export function toBiCourseSlug(code) {
  return String(code || '')
    .trim()
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/å/g, 'a')
    .replace(/[^a-z0-9]/g, '');
}

export function getBiSlugCandidates(code) {
  const primary = toBiCourseSlug(code);
  if (!primary) return [];
  const out = [primary];
  const aliases = Object.hasOwn(BI_SLUG_ALIASES, primary) ? BI_SLUG_ALIASES[primary] : null;
  if (aliases) {
    for (const a of aliases) {
      if (!out.includes(a)) out.push(a);
    }
  }
  return out;
}

export function extractIsbn13(raw) {
  if (raw === null || raw === undefined) return '';
  const parts = Array.isArray(raw) ? raw : String(raw).split(/[;,|]+/);
  for (const part of parts) {
    const str = String(part || '').trim();
    if (!str) continue;
    const compact = str.replace(/[\s-]+/g, '');
    const m = compact.match(/(?:^|\D)(97[89]\d{10})(?=$|\D)/);
    if (m && ISBN13_RE.test(m[1])) return m[1];
  }
  return '';
}

export function cleanPubYear(raw) {
  if (raw === null || raw === undefined) return '';
  const m = String(raw).match(/\b((?:19|20)\d{2})\b/);
  return m ? m[1] : '';
}

function formatSingleAuthor(raw) {
  const cleaned = cleanText(raw, 80).replace(/[,;:\s]+$/, '').trim();
  if (!cleaned) return '';
  const commaParts = cleaned.split(',');
  if (commaParts.length === 2 && !CORPORATE_AUTHOR_RE.test(cleaned)) {
    const last = commaParts[0].trim();
    const first = commaParts[1].trim();
    if (last && first && !/\d/.test(first) && first.length <= 40) {
      return `${first} ${last}`.replace(/\s+/g, ' ').trim();
    }
  }
  return cleaned;
}

function formatAuthorList(rawList) {
  const seen = new Set();
  const authors = [];
  for (const raw of rawList) {
    if (!raw) continue;
    for (const piece of String(raw).split(/\s*;\s*/)) {
      const formatted = formatSingleAuthor(piece);
      if (!formatted) continue;
      const key = formatted.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      authors.push(formatted);
      if (authors.length >= 2) break;
    }
    if (authors.length >= 2) break;
  }
  return authors.join(' & ').slice(0, 120);
}

export function normalizeTitleStem(title) {
  const cleaned = cleanText(title, 200).toLowerCase().normalize('NFC');
  if (!cleaned) return '';
  const colonIdx = cleaned.indexOf(':');
  let base = cleaned;
  if (colonIdx > 0) {
    const before = cleaned.slice(0, colonIdx).replace(/[^a-z0-9æøå]/g, '');
    if (before.length >= 6) {
      base = cleaned.slice(0, colonIdx);
    }
  }
  return base.replace(/[^a-z0-9æøå]/g, '');
}

function normalizeEditionKey(edition) {
  const s = cleanText(edition, 60).toLowerCase();
  if (!s) return '';
  const numMatch = s.match(/\b(\d{1,2})(?:st|nd|rd|th|\.|\/e)?\b/);
  if (numMatch) return numMatch[1];
  const wordMap = {
    first: '1', second: '2', third: '3', fourth: '4', fifth: '5',
    sixth: '6', seventh: '7', eighth: '8', ninth: '9', tenth: '10',
    eleventh: '11', twelfth: '12', thirteenth: '13', fourteenth: '14', fifteenth: '15',
    første: '1', andre: '2', tredje: '3', fjerde: '4', femte: '5',
    sjette: '6', sjuende: '7', syvende: '7', åttende: '8', niende: '9', tiende: '10',
  };
  for (const [word, num] of Object.entries(wordMap)) {
    if (new RegExp(`\\b${word}\\b`, 'i').test(s)) return num;
  }
  return s.replace(/[^a-z0-9æøå]/g, '');
}

function isPlaceholderSyllabusEntry(title, isbn, author) {
  if (!title) return true;
  if (PLACEHOLDER_TITLE_RE.test(title)) return true;
  if (!isbn && !author && title.length >= 90 && PLACEHOLDER_BODY_RE.test(title)) return true;
  return false;
}

export function parseCsv(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) rows.push(row);

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  const records = [];
  for (let r = 1; r < rows.length; r++) {
    const obj = Object.create(null);
    for (let c = 0; c < headers.length; c++) {
      if (headers[c]) obj[headers[c]] = rows[r][c] ?? '';
    }
    records.push(obj);
  }
  return records;
}

export function parseRis(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = src.split(/\r?\n/);
  const records = [];
  let cur = null;
  let lastTag = '';
  const multiTags = new Set(['AU', 'A1', 'SN', 'N1', 'UR']);

  const flush = () => {
    if (!cur) return;
    const title = cleanText(cur.TI || cur.T1 || '', 220);
    const partOf = cleanText(cur.T2 || cur.BT || '', 180);
    const isbn = extractIsbn13(cur.SN || []);
    const author = formatAuthorList([...(cur.AU || []), ...(cur.A1 || [])]);
    const publisher = cleanText(cur.PB || '', 120);
    const pubYear = cleanPubYear(cur.PY || cur.Y1 || '');
    const edition = cleanText(cur.ET || '', 60);
    const importanceRaw = cleanText(cur.U1 || '', 80);
    const localControlNumber = cleanText(cur.U3 || '', 64);
    const note = cleanText((cur.N1 || []).join(' '), 160);
    const type = cleanText(cur.TY || '', 20).toUpperCase();
    if (title || isbn) {
      records.push({
        type,
        title,
        partOf,
        author,
        isbn,
        edition,
        pubYear,
        publisher,
        importanceRaw,
        localControlNumber,
        note,
      });
    }
    cur = null;
    lastTag = '';
  };

  for (const rawLine of lines) {
    const tagMatch = rawLine.match(/^([A-Z0-9]{2})\s{1,2}-\s?(.*)$/);
    if (tagMatch) {
      const tag = tagMatch[1];
      const val = tagMatch[2].trim();
      if (tag === 'ER') {
        flush();
        continue;
      }
      if (!cur) cur = Object.create(null);
      if (tag === 'TY' && cur.TY) {
        flush();
        cur = Object.create(null);
      }
      if (multiTags.has(tag)) {
        if (!cur[tag]) cur[tag] = [];
        if (val) cur[tag].push(val);
      } else if (!cur[tag] && val) {
        cur[tag] = val;
      }
      lastTag = tag;
    } else if (cur && lastTag && rawLine.trim()) {
      const cont = rawLine.trim();
      if (multiTags.has(lastTag) && cur[lastTag]?.length) {
        cur[lastTag][cur[lastTag].length - 1] += ` ${cont}`;
      } else if (typeof cur[lastTag] === 'string') {
        cur[lastTag] += ` ${cont}`;
      }
    }
  }
  flush();
  return records;
}

function classifyBiImportance(raw) {
  const s = cleanText(raw, 80);
  if (REQUIRED_RE.test(s)) return { required: true, importance: 'Obligatorisk' };
  if (RECOMMENDED_RE.test(s)) return { required: false, importance: 'Anbefalt' };
  return { required: false, importance: 'Pensum' };
}

function classifyLegantoImportance(sectionName, tags) {
  const parts = [];
  if (sectionName) parts.push(cleanText(sectionName, 120));
  if (Array.isArray(tags)) {
    for (const t of tags) {
      const val = typeof t === 'string' ? t : (t?.value || t?.desc || '');
      if (val) parts.push(cleanText(val, 80));
    }
  } else if (tags && typeof tags === 'object') {
    const arr = Array.isArray(tags.citation_tag) ? tags.citation_tag : [];
    for (const t of arr) {
      const val = typeof t === 'string' ? t : (t?.value || t?.desc || '');
      if (val) parts.push(cleanText(val, 80));
    }
  }
  const combined = parts.join(' ');
  if (RECOMMENDED_RE.test(combined)) return { required: false, importance: 'Anbefalt' };
  if (REQUIRED_RE.test(combined)) return { required: true, importance: 'Obligatorisk' };
  return { required: true, importance: 'Pensum' };
}

function dedupeAndSortBooks(books) {
  const seen = new Set();
  const deduped = [];
  for (const b of books) {
    if (!b || !b.title) continue;
    const key = b.isbn
      ? `isbn:${b.isbn}`
      : `title:${normalizeTitleStem(b.title)}|ed:${normalizeEditionKey(b.edition)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(b);
  }
  return deduped
    .map((book, idx) => ({ book, idx }))
    .sort((a, b) => (
      ((b.book.required ? 1 : 0) - (a.book.required ? 1 : 0)) ||
      ((b.book.isbn ? 1 : 0) - (a.book.isbn ? 1 : 0)) ||
      (a.idx - b.idx)
    ))
    .slice(0, MAX_BOOKS_PER_TERM)
    .map((entry) => entry.book);
}

export function mergeBiCsvAndRis(csvText, risText) {
  const csvRows = parseCsv(csvText);
  const risRows = parseRis(risText);
  const usedRis = new Set();
  const rawBooks = [];
  let listNote = '';

  const findMatchingRis = (csvRow, csvIsbn, csvStem, lcn) => {
    // 1. Exact Local Control Number (U3)
    if (lcn) {
      const idx = risRows.findIndex((r, i) => !usedRis.has(i) && r.localControlNumber && r.localControlNumber === lcn);
      if (idx >= 0) return idx;
    }
    // 2. Exact ISBN-13
    if (csvIsbn) {
      const idx = risRows.findIndex((r, i) => !usedRis.has(i) && r.isbn && r.isbn === csvIsbn);
      if (idx >= 0) return idx;
    }
    // 3. Normalized title stem
    if (csvStem) {
      const idx = risRows.findIndex((r, i) => !usedRis.has(i) && normalizeTitleStem(r.title) === csvStem);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  for (const row of csvRows) {
    const title = cleanText(row.Title || '', 220);
    const csvIsbn = extractIsbn13([row.ISBN13 || '', row.ISBN10 || '']);
    const lcn = cleanText(row['Local Control Number'] || '', 64);
    const stem = normalizeTitleStem(title);
    const risIdx = findMatchingRis(row, csvIsbn, stem, lcn);
    const ris = risIdx >= 0 ? risRows[risIdx] : null;
    if (risIdx >= 0) usedRis.add(risIdx);

    const finalTitle = title || ris?.title || '';
    const isbn = csvIsbn || ris?.isbn || '';
    const author = ris?.author || '';
    if (!finalTitle) continue;
    if (isPlaceholderSyllabusEntry(finalTitle, isbn, author)) {
      if (!listNote) listNote = cleanText(finalTitle, 220);
      continue;
    }

    const impRaw = cleanText(row.Importance || ris?.importanceRaw || '', 80);
    const { required, importance } = classifyBiImportance(impRaw);
    const partOf = cleanText(row['Part of'] || ris?.partOf || '', 140);
    let note = cleanText(row['Note for Student'] || ris?.note || '', 160);
    if (!note && partOf && normalizeTitleStem(partOf) !== normalizeTitleStem(finalTitle)) {
      note = cleanText(`Fra: ${partOf}`, 160);
    }

    rawBooks.push({
      title: finalTitle,
      author,
      isbn,
      edition: ris?.edition || '',
      pubYear: ris?.pubYear || '',
      publisher: ris?.publisher || '',
      required,
      importance,
      note,
    });
  }

  for (let i = 0; i < risRows.length; i++) {
    if (usedRis.has(i)) continue;
    const ris = risRows[i];
    if (!ris.title) continue;
    if (isPlaceholderSyllabusEntry(ris.title, ris.isbn, ris.author)) {
      if (!listNote) listNote = cleanText(ris.title, 220);
      continue;
    }
    const { required, importance } = classifyBiImportance(ris.importanceRaw);
    let note = ris.note || '';
    if (!note && ris.partOf && normalizeTitleStem(ris.partOf) !== normalizeTitleStem(ris.title)) {
      note = cleanText(`Fra: ${ris.partOf}`, 160);
    }
    rawBooks.push({
      title: ris.title,
      author: ris.author || '',
      isbn: ris.isbn || '',
      edition: ris.edition || '',
      pubYear: ris.pubYear || '',
      publisher: ris.publisher || '',
      required,
      importance,
      note,
    });
  }

  return { books: dedupeAndSortBooks(rawBooks), note: listNote };
}

function parseBiTimePeriod(timePeriodTitle, fallbackIso = '') {
  const tp = cleanText(timePeriodTitle, 80);
  const rangeMatch = tp.match(/\b(20\d{2})\s*[-–/]\s*(20\d{2})\b/);
  if (rangeMatch) {
    return {
      label: `${rangeMatch[1]}–${rangeMatch[2]}`,
      year: Number(rangeMatch[1]),
      semester: 'HØST/VÅR',
    };
  }
  const singleMatch = tp.match(/\b(20\d{2})\b/);
  if (singleMatch) {
    const sem = /vår|spring/i.test(tp) ? 'VÅR' : /høst|autumn|fall/i.test(tp) ? 'HØST' : 'HØST/VÅR';
    return {
      label: sem === 'HØST/VÅR' ? singleMatch[1] : `${singleMatch[1]} ${sem}`,
      year: Number(singleMatch[1]),
      semester: sem,
    };
  }
  const isoYear = cleanPubYear(fallbackIso);
  if (isoYear) {
    return { label: isoYear, year: Number(isoYear), semester: 'HØST/VÅR' };
  }
  return { label: `${DEFAULT_CURRENT_YEAR}–${DEFAULT_CURRENT_YEAR + 1}`, year: DEFAULT_CURRENT_YEAR, semester: 'HØST/VÅR' };
}

function extractTalisListUuid(uri) {
  if (typeof uri !== 'string') return '';
  const m = uri.match(/\/lists\/([0-9A-Fa-f-]{36})(?:\.[a-z]+)?(?:[?#]|$)/);
  return m ? m[1] : '';
}

function firstRdfVal(node, predicate) {
  const arr = node?.[predicate];
  return Array.isArray(arr) && arr[0] && typeof arr[0].value === 'string' ? arr[0].value : '';
}

export function parseBiCourseRdf(rdf, slug = '') {
  if (!rdf || typeof rdf !== 'object' || Array.isArray(rdf)) return [];
  const listUris = new Set();
  const slugLower = String(slug || '').toLowerCase();

  for (const [subject, node] of Object.entries(rdf)) {
    if (!node || typeof node !== 'object') continue;
    const uses = node[RDF_USES_LIST];
    if (!Array.isArray(uses) || !uses.length) continue;
    if (slugLower && !subject.toLowerCase().endsWith(`/courses/${slugLower}`) && !subject.toLowerCase().includes('/courses/')) {
      continue;
    }
    for (const item of uses) {
      if (item && typeof item.value === 'string') listUris.add(item.value);
    }
  }

  const lists = [];
  for (const listUri of listUris) {
    const uuid = extractTalisListUuid(listUri);
    if (!uuid) continue;
    const listNode = rdf[listUri] || Object.entries(rdf).find(([k]) => k.toLowerCase().includes(`/lists/${uuid.toLowerCase()}`))?.[1] || {};
    const lastPublished = firstRdfVal(listNode, RDF_LAST_PUBLISHED);
    const lastUpdated = firstRdfVal(listNode, RDF_LAST_UPDATED);
    const tpUri = firstRdfVal(listNode, RDF_HAS_TIME_PERIOD);
    const tpNode = tpUri ? rdf[tpUri] : null;
    const tpTitle = firstRdfVal(tpNode, RDF_DCTERMS_TITLE);
    const tpStart = firstRdfVal(tpNode, RDF_TP_START_DATE);
    const period = parseBiTimePeriod(tpTitle, tpStart || lastPublished || lastUpdated);
    lists.push({
      uuid,
      name: cleanText(firstRdfVal(listNode, RDF_SIOC_NAME), 160),
      label: period.label,
      year: period.year,
      semester: period.semester,
      publishedAt: lastPublished || lastUpdated || '',
      readingListUrl: `${TALIS_BASE}/lists/${uuid}.html`,
    });
  }

  lists.sort((a, b) => (b.year - a.year) || b.publishedAt.localeCompare(a.publishedAt));

  // Keep up to MAX_TERMS distinct academic years/lists
  const selected = [];
  const seenLabels = new Set();
  for (const item of lists) {
    const key = item.label || item.uuid;
    if (seenLabels.has(key)) continue;
    seenLabels.add(key);
    selected.push(item);
    if (selected.length >= MAX_TERMS) break;
  }
  return selected;
}

function matchesBiSearchTitle(title, targetSlug) {
  if (!title || !targetSlug) return false;
  const normalizedTitle = String(title)
    .trim()
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/å/g, 'a');
  const m = normalizedTitle.match(/^([a-z]{2,6})\s*[-_]?\s*(\d{3,5}[a-z]?)(?=$|[^a-z0-9])/);
  if (!m) return false;
  return `${m[1]}${m[2]}` === targetSlug;
}

export function parseBiSearchResults(searchJson, slugCandidates) {
  const results = Array.isArray(searchJson?.lists?.results) ? searchJson.lists.results : [];
  const slugSet = new Set(slugCandidates);
  const lists = [];
  for (const item of results) {
    if (!item || typeof item !== 'object') continue;
    const title = cleanText(item.title || '', 180);
    let matched = false;
    for (const s of slugSet) {
      if (matchesBiSearchTitle(title, s)) {
        matched = true;
        break;
      }
    }
    if (!matched) continue;
    const uuid = extractTalisListUuid(item.link || '');
    if (!uuid) continue;
    const lastUpdated = cleanText(item.lastUpdated || '', 64);
    const period = parseBiTimePeriod(item.timePeriodTitle || '', lastUpdated);
    lists.push({
      uuid,
      name: title,
      label: period.label,
      year: period.year,
      semester: period.semester,
      publishedAt: lastUpdated,
      readingListUrl: `${TALIS_BASE}/lists/${uuid}.html`,
    });
  }
  lists.sort((a, b) => (b.year - a.year) || b.publishedAt.localeCompare(a.publishedAt));
  const selected = [];
  const seenLabels = new Set();
  for (const item of lists) {
    const key = item.label || item.uuid;
    if (seenLabels.has(key)) continue;
    seenLabels.add(key);
    selected.push(item);
    if (selected.length >= MAX_TERMS) break;
  }
  return selected;
}

export function buildLegantoCodeMatcher(code) {
  const upper = String(code || '').trim().toUpperCase();
  const parts = upper.split(/[\s\-_]+/).filter(Boolean);
  if (!parts.length) return null;
  const patternParts = parts.map((part) => {
    const splitBoundary = part.match(/^([A-ZÆØÅ]+)(\d+[A-ZÆØÅ0-9]*)$/);
    if (splitBoundary) {
      return `${escapeRegex(splitBoundary[1])}-?${escapeRegex(splitBoundary[2])}`;
    }
    return escapeRegex(part);
  });
  return new RegExp(`(^|[_\\-\\s])${patternParts.join('[-\\s]?')}([_\\-\\s]|$)`, 'i');
}

export function matchesLegantoCourseCode(legantoCode, targetCode) {
  if (typeof legantoCode !== 'string' || !legantoCode.trim()) return false;
  const re = buildLegantoCodeMatcher(targetCode);
  if (!re) return false;
  return re.test(legantoCode.trim().toUpperCase());
}

export function parseLegantoCourseTerm(course) {
  const codeStr = String(course?.code || '').toUpperCase();
  const nameStr = String(course?.name || '').toUpperCase();
  let year = 0;

  const explicitYear = String(course?.year || '').match(/\b(20\d{2})\b/);
  if (explicitYear) {
    year = Number(explicitYear[1]);
  } else {
    const codeYear = codeStr.match(/(?:^|[_-])(20\d{2})(?:[HV]|[_-]|$)/);
    if (codeYear) year = Number(codeYear[1]);
    else {
      const startYear = String(course?.start_date || course?.end_date || nameStr).match(/\b(20\d{2})\b/);
      if (startYear) year = Number(startYear[1]);
    }
  }

  let semester = '';
  const terms = Array.isArray(course?.term) ? course.term : [];
  for (const t of terms) {
    const v = `${t?.value || ''} ${t?.desc || ''}`.toUpperCase();
    if (v.includes('AUTUMN') || v.includes('HØST') || v.includes('HOST') || v.includes('FALL')) {
      semester = 'HØST';
      break;
    }
    if (v.includes('SPRING') || v.includes('VÅR') || v.includes('VAR')) {
      semester = 'VÅR';
      break;
    }
    if (v.includes('SUMMER') || v.includes('SOMMER')) {
      semester = 'SOMMER';
      break;
    }
  }
  if (!semester) {
    if (/(?:HØST|HOST|\b20\d{2}H\b|_H_)/.test(codeStr)) semester = 'HØST';
    else if (/(?:VÅR|VAR|\b20\d{2}V\b|_V_)/.test(codeStr)) semester = 'VÅR';
    else if (/(?:SOMMER)/.test(codeStr)) semester = 'SOMMER';
  }

  const termOrder = semester === 'HØST' ? 2 : semester === 'SOMMER' ? 1.5 : semester === 'VÅR' ? 1 : 0;
  const label = [year ? String(year) : '', semester].filter(Boolean).join(' ') || 'Gjeldende';
  // Prefer primary delivery `_1_` over secondary `_G_` when year & term tie
  const isPrimarySection = /_1_20\d{2}_/.test(codeStr) ? 1 : 0;
  return { year, semester, termOrder, label, isPrimarySection };
}

export function parseLegantoCitations(citations) {
  if (!Array.isArray(citations)) return { books: [], note: '' };
  const rawBooks = [];
  let note = '';

  for (const cit of citations) {
    if (!cit || typeof cit !== 'object') continue;
    const meta = cit.metadata && typeof cit.metadata === 'object' ? cit.metadata : {};
    const title = cleanText(meta.title || meta.article_title || meta.chapter_title || '', 220);
    const isbn = extractIsbn13([meta.isbn || '', meta.eisbn || '']);
    const author = formatAuthorList([meta.author || '', meta.additional_person_name || '']);

    if (!title) continue;
    if (isPlaceholderSyllabusEntry(title, isbn, author)) {
      if (!note) note = cleanText(title, 220);
      continue;
    }

    const sectionName = cit.section_info?.name || '';
    const { required, importance } = classifyLegantoImportance(sectionName, cit.citation_tags);
    const edition = cleanText(meta.edition || '', 60);
    const pubYear = cleanPubYear(meta.year || meta.publication_date || '');
    const publisher = cleanText(meta.publisher || '', 120);
    const publicNote = cleanText(cit.public_note || '', 160);

    rawBooks.push({
      title,
      author,
      isbn,
      edition,
      pubYear,
      publisher,
      required,
      importance,
      note: publicNote,
    });
  }

  return { books: dedupeAndSortBooks(rawBooks), note };
}

function booksMatchForDiff(curBook, prevBook) {
  const curIsbn = extractIsbn13(curBook?.isbn || '');
  const prevIsbn = extractIsbn13(prevBook?.isbn || '');
  if (curIsbn && prevIsbn) {
    if (curIsbn === prevIsbn) return true;
    const curStem = normalizeTitleStem(curBook?.title || '');
    const prevStem = normalizeTitleStem(prevBook?.title || '');
    const curEd = normalizeEditionKey(curBook?.edition || '');
    const prevEd = normalizeEditionKey(prevBook?.edition || '');
    // Same title and explicitly identical edition (e.g. paperback vs hardback ISBN) counts as same book;
    // different ISBN with differing or unknown edition flags a potential edition change.
    return Boolean(curStem && curStem === prevStem && curEd && prevEd && curEd === prevEd);
  }
  const curStem = normalizeTitleStem(curBook?.title || '');
  const prevStem = normalizeTitleStem(prevBook?.title || '');
  if (!curStem || curStem !== prevStem) return false;
  const curEd = normalizeEditionKey(curBook?.edition || '');
  const prevEd = normalizeEditionKey(prevBook?.edition || '');
  if (curEd && prevEd && curEd !== prevEd) return false;
  return true;
}

export function computePensumYearDiff(terms) {
  if (!Array.isArray(terms) || terms.length === 0) {
    return {
      status: 'none',
      currentTerm: '',
      previousTerm: '',
      summary: '',
      added: [],
      removed: [],
      kept: [],
    };
  }

  const curTerm = terms[0];
  const curBooks = Array.isArray(curTerm?.books) ? curTerm.books : [];
  if (terms.length === 1 || !Array.isArray(terms[1]?.books) || terms[1].books.length === 0) {
    if (curBooks.length === 0) {
      return {
        status: 'none',
        currentTerm: '',
        previousTerm: '',
        summary: '',
        added: [],
        removed: [],
        kept: [],
      };
    }
    return {
      status: 'single_year',
      currentTerm: curTerm.label || '',
      previousTerm: '',
      summary: `Offisiell pensumliste for ${curTerm.label}.`,
      added: [],
      removed: [],
      kept: curBooks.map((b) => ({ title: b.title, isbn: b.isbn || '' })),
    };
  }

  const prevTerm = terms[1];
  const prevBooks = prevTerm.books;
  const matchedPrevIdx = new Set();
  const added = [];
  const kept = [];

  for (const cb of curBooks) {
    let matchIdx = -1;
    // Prefer exact ISBN match before title-stem match
    const curIsbn = extractIsbn13(cb?.isbn || '');
    if (curIsbn) {
      matchIdx = prevBooks.findIndex((pb, idx) => !matchedPrevIdx.has(idx) && extractIsbn13(pb?.isbn || '') === curIsbn);
    }
    if (matchIdx < 0) {
      matchIdx = prevBooks.findIndex((pb, idx) => !matchedPrevIdx.has(idx) && booksMatchForDiff(cb, pb));
    }
    if (matchIdx >= 0) {
      matchedPrevIdx.add(matchIdx);
      kept.push({ title: cb.title, isbn: cb.isbn || '' });
    } else {
      added.push({ title: cb.title, isbn: cb.isbn || '' });
    }
  }

  const removed = [];
  for (let i = 0; i < prevBooks.length; i++) {
    if (!matchedPrevIdx.has(i)) {
      removed.push({ title: prevBooks[i].title, isbn: prevBooks[i].isbn || '' });
    }
  }

  const prevLabel = prevTerm.label || '';
  if (added.length === 0 && removed.length === 0) {
    return {
      status: 'unchanged',
      currentTerm: curTerm.label || '',
      previousTerm: prevLabel,
      summary: `Samme pensumbøker som i ${prevLabel} — trygt å kjøpe brukt!`,
      added: [],
      removed: [],
      kept,
    };
  }

  return {
    status: 'updated',
    currentTerm: curTerm.label || '',
    previousTerm: prevLabel,
    summary: `Pensum endret siden ${prevLabel} (${added.length} ny, ${removed.length} utgått) — sjekk utgave før du kjøper brukt.`,
    added,
    removed,
    kept,
  };
}

export function buildOfficialCurriculumLinks(inst, code, options = {}) {
  const cleanCode = String(code || '').trim();
  const encCode = encodeURIComponent(cleanCode);
  const encLower = encodeURIComponent(cleanCode.toLowerCase());
  const curYear = Number.isInteger(options.currentYear) && options.currentYear >= 2020 ? options.currentYear : DEFAULT_CURRENT_YEAR;
  const prevYear = Number.isInteger(options.previousYear) && options.previousYear >= 2019 ? options.previousYear : curYear - 1;
  const semUpper = String(options.semester || 'HØST').toUpperCase();
  const uiaSem = semUpper === 'VÅR' ? 'var' : 'host';
  const oslometSem = semUpper === 'VÅR' ? 'V%C3%85R' : 'H%C3%98ST';

  let readingListUrl = sanitizeSafeHttpsUrl(options.readingListUrl || '');
  let currentCurriculumUrl = '';
  let previousCurriculumUrl = '';

  switch (String(inst)) {
    case '8241': {
      const slug = toBiCourseSlug(cleanCode);
      currentCurriculumUrl = `https://www.bi.no/studier-og-kurs/kurs/?q=${encCode}`;
      if (!readingListUrl && slug) {
        readingListUrl = `${TALIS_BASE}/courses/${encodeURIComponent(slug)}.html`;
      }
      previousCurriculumUrl = sanitizeSafeHttpsUrl(options.previousReadingListUrl || '');
      break;
    }
    case '1150':
      currentCurriculumUrl = `https://www.ntnu.no/studier/emner/${encCode}/${curYear}`;
      previousCurriculumUrl = `https://www.ntnu.no/studier/emner/${encCode}/${prevYear}`;
      break;
    case '1110':
      currentCurriculumUrl = `https://www.uio.no/studier/emner/alle/?query=${encCode}`;
      break;
    case '1120':
      currentCurriculumUrl = `https://www4.uib.no/emner/${encCode}`;
      break;
    case '1171':
      currentCurriculumUrl = `https://www.uia.no/studier/emner/${curYear}/${uiaSem}/${encLower}.html`;
      previousCurriculumUrl = `https://www.uia.no/studier/emner/${prevYear}/${uiaSem}/${encLower}.html`;
      break;
    case '1240':
      currentCurriculumUrl = `https://www.nhh.no/emner/${encLower}/`;
      break;
    case '1175':
      currentCurriculumUrl = `https://student.oslomet.no/studier/-/studieinfo/emne/${encCode}/${curYear}/${oslometSem}`;
      previousCurriculumUrl = `https://student.oslomet.no/studier/-/studieinfo/emne/${encCode}/${prevYear}/${oslometSem}`;
      break;
    case '1130':
      currentCurriculumUrl = `https://uit.no/utdanning/emner?search=${encCode}`;
      break;
    default:
      break;
  }

  return {
    readingListUrl: sanitizeSafeHttpsUrl(readingListUrl),
    currentCurriculumUrl: sanitizeSafeHttpsUrl(currentCurriculumUrl),
    previousCurriculumUrl: sanitizeSafeHttpsUrl(previousCurriculumUrl),
  };
}

function buildTermCurriculumUrl(inst, code, year, semester) {
  if (!year) return '';
  const encCode = encodeURIComponent(String(code || '').trim());
  const encLower = encodeURIComponent(String(code || '').trim().toLowerCase());
  const semUpper = String(semester || 'HØST').toUpperCase();
  if (inst === '1150') return sanitizeSafeHttpsUrl(`https://www.ntnu.no/studier/emner/${encCode}/${year}`);
  if (inst === '1171') {
    const uiaSem = semUpper === 'VÅR' ? 'var' : 'host';
    return sanitizeSafeHttpsUrl(`https://www.uia.no/studier/emner/${year}/${uiaSem}/${encLower}.html`);
  }
  if (inst === '1175') {
    const omSem = semUpper === 'VÅR' ? 'V%C3%85R' : 'H%C3%98ST';
    return sanitizeSafeHttpsUrl(`https://student.oslomet.no/studier/-/studieinfo/emne/${encCode}/${year}/${omSem}`);
  }
  return '';
}

async function fetchJsonSafe(fetchImpl, targetUrl, accept = 'application/json') {
  try {
    const res = await fetchImpl(targetUrl, {
      method: 'GET',
      headers: {
        'Accept': accept,
        'User-Agent': 'Study-OS/1.0 (+https://studyos.no)',
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res) return { ok: false, status: 0, data: null };
    if (res.status === 404) return { ok: true, status: 404, data: null };
    if (!res.ok) return { ok: false, status: res.status, data: null };
    const data = await res.json();
    return { ok: true, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

async function fetchTextSafe(fetchImpl, targetUrl) {
  try {
    const res = await fetchImpl(targetUrl, {
      method: 'GET',
      headers: {
        'Accept': '*/*',
        'User-Agent': 'Study-OS/1.0 (+https://studyos.no)',
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res || !res.ok) return { ok: false, status: res?.status || 0, text: '' };
    const text = await res.text();
    return { ok: true, status: res.status, text };
  } catch {
    return { ok: false, status: 0, text: '' };
  }
}

async function fetchBiPensum(code, fetchImpl) {
  const slugCandidates = getBiSlugCandidates(code);
  let selectedLists = [];
  let hadUpstreamError = false;
  let anySucceeded = false;

  for (const slug of slugCandidates) {
    const res = await fetchJsonSafe(fetchImpl, `${TALIS_BASE}/courses/${encodeURIComponent(slug)}.json`);
    if (!res.ok) {
      hadUpstreamError = true;
      continue;
    }
    anySucceeded = true;
    if (res.status === 200 && res.data) {
      const parsed = parseBiCourseRdf(res.data, slug);
      if (parsed.length > 0) {
        selectedLists = parsed;
        break;
      }
    }
  }

  if (selectedLists.length === 0) {
    const searchRes = await fetchJsonSafe(fetchImpl, `${TALIS_BASE}/search.json?q=${encodeURIComponent(code)}`);
    if (!searchRes.ok) {
      hadUpstreamError = true;
    } else {
      anySucceeded = true;
      if (searchRes.data) {
        selectedLists = parseBiSearchResults(searchRes.data, slugCandidates);
      }
    }
  }

  if (!anySucceeded && hadUpstreamError) {
    return { degraded: true, terms: [], note: '', readingListUrl: '', previousReadingListUrl: '' };
  }

  const terms = [];
  let note = '';
  let listFetchError = false;

  for (const listMeta of selectedLists.slice(0, MAX_TERMS)) {
    const [csvRes, risRes] = await Promise.all([
      fetchTextSafe(fetchImpl, `${TALIS_BASE}/lists/${encodeURIComponent(listMeta.uuid)}.csv`),
      fetchTextSafe(fetchImpl, `${TALIS_BASE}/lists/${encodeURIComponent(listMeta.uuid)}.ris`),
    ]);
    if (!csvRes.ok && !risRes.ok) {
      listFetchError = true;
      continue;
    }
    const merged = mergeBiCsvAndRis(csvRes.ok ? csvRes.text : '', risRes.ok ? risRes.text : '');
    if (merged.note && !note) note = merged.note;
    if (merged.books.length > 0) {
      terms.push({
        label: listMeta.label,
        year: listMeta.year,
        semester: listMeta.semester,
        isCurrent: terms.length === 0,
        publishedAt: listMeta.publishedAt || '',
        readingListUrl: sanitizeSafeHttpsUrl(listMeta.readingListUrl),
        books: merged.books,
      });
    }
  }

  if (terms.length === 0 && listFetchError) {
    return { degraded: true, terms: [], note: '', readingListUrl: '', previousReadingListUrl: '' };
  }

  return {
    degraded: false,
    terms,
    note,
    readingListUrl: terms[0]?.readingListUrl || selectedLists[0]?.readingListUrl || '',
    previousReadingListUrl: terms[1]?.readingListUrl || '',
  };
}

function alternateHyphenCode(code) {
  if (code.includes('-')) return code.replace(/-/g, '');
  const m = code.match(/^([A-ZÆØÅ]{2,6})(\d{2,6}[A-ZÆØÅ0-9]*)$/);
  return m ? `${m[1]}-${m[2]}` : '';
}

async function fetchLegantoPensum(instMeta, code, fetchImpl) {
  const { inst, slug } = instMeta;

  const queryCourses = async (queryCode) => {
    const endpoint = `${LEGANTO_BASE}/courses?institution=${encodeURIComponent(slug)}&q=code~${encodeURIComponent(queryCode)}&limit=30`;
    const res = await fetchJsonSafe(fetchImpl, endpoint);
    if (!res.ok) return { ok: false, courses: [] };
    const list = Array.isArray(res.data?.course) ? res.data.course : [];
    return { ok: true, courses: list };
  };

  let res1 = await queryCourses(code);
  if (!res1.ok) {
    return { degraded: true, terms: [], note: '' };
  }

  let matched = res1.courses.filter((c) => matchesLegantoCourseCode(c?.code || '', code));
  if (matched.length === 0) {
    const alt = alternateHyphenCode(code);
    if (alt && alt !== code) {
      const res2 = await queryCourses(alt);
      if (!res2.ok) {
        return { degraded: true, terms: [], note: '' };
      }
      matched = res2.courses.filter((c) => matchesLegantoCourseCode(c?.code || '', code));
    }
  }

  const annotated = matched
    .filter((c) => c && c.id)
    .map((c) => ({ course: c, meta: parseLegantoCourseTerm(c) }))
    .sort((a, b) => (
      (b.meta.year - a.meta.year) ||
      (b.meta.termOrder - a.meta.termOrder) ||
      (b.meta.isPrimarySection - a.meta.isPrimarySection)
    ));

  const terms = [];
  const collectedYears = new Set();
  let note = '';
  let inspected = 0;
  let upstreamFailures = 0;

  for (const item of annotated) {
    if (terms.length >= MAX_TERMS || inspected >= MAX_LEGANTO_CANDIDATES) break;
    // Prefer distinct academic years so yearDiff compares current year vs previous year
    if (item.meta.year && collectedYears.has(item.meta.year)) continue;

    inspected += 1;
    const rlUrl = `${LEGANTO_BASE}/courses/${encodeURIComponent(item.course.id)}/reading-lists?institution=${encodeURIComponent(slug)}`;
    const rlRes = await fetchJsonSafe(fetchImpl, rlUrl);
    if (!rlRes.ok) {
      upstreamFailures += 1;
      continue;
    }
    if (!rlRes.data) continue;

    const rls = Array.isArray(rlRes.data.reading_list) ? rlRes.data.reading_list : [];
    const validRl = rls.find((rl) => rl && typeof rl.id === 'string' && rl.id.trim());
    if (!validRl) continue;

    const citUrl = `${LEGANTO_BASE}/courses/${encodeURIComponent(item.course.id)}/reading-lists/${encodeURIComponent(validRl.id)}/citations?institution=${encodeURIComponent(slug)}&limit=30`;
    const citRes = await fetchJsonSafe(fetchImpl, citUrl);
    if (!citRes.ok) {
      upstreamFailures += 1;
      continue;
    }
    if (!citRes.data) continue;

    const parsed = parseLegantoCitations(citRes.data.citation || []);
    if (parsed.note && !note) note = parsed.note;
    if (parsed.books.length === 0) continue;

    if (item.meta.year) collectedYears.add(item.meta.year);
    terms.push({
      label: item.meta.label,
      year: item.meta.year,
      semester: item.meta.semester,
      isCurrent: terms.length === 0,
      publishedAt: cleanText(validRl.last_modified_date || '', 64),
      readingListUrl: buildTermCurriculumUrl(inst, code, item.meta.year, item.meta.semester),
      books: parsed.books,
    });
  }

  if (terms.length === 0 && inspected > 0 && upstreamFailures >= inspected) {
    return { degraded: true, terms: [], note: '' };
  }

  if (terms.length === 0 && inst === '1150' && !note) {
    note = NTNU_FALLBACK_NOTE;
  }

  return { degraded: false, terms, note };
}

function getEdgeCache() {
  try {
    return typeof caches !== 'undefined' && caches?.default ? caches.default : null;
  } catch {
    return null;
  }
}

function buildCanonicalCacheKey(inst, code) {
  const u = new URL('https://studyos.internal/books/pensum');
  u.searchParams.set('inst', inst);
  u.searchParams.set('code', code.trim().toUpperCase());
  return new Request(u.toString(), { method: 'GET' });
}

function buildJsonResponse(reply, data, status = 200, cacheControl = null) {
  const base = reply(data, status);
  if (!cacheControl) return base;
  const nextHeaders = new Headers(base.headers);
  nextHeaders.set('Cache-Control', cacheControl);
  return new Response(base.body, { status: base.status, headers: nextHeaders });
}

export async function handlePublicPensum({ request, url, env, reply, fetchImpl = fetch, ctx = null }) {
  if (request.method !== 'GET') {
    return reply({ error: 'Method not allowed.' }, 405);
  }

  const inst = String(url.searchParams.get('inst') || '').trim();
  const instMeta = Object.hasOwn(INST_META, inst) ? INST_META[inst] : null;
  if (!instMeta) {
    return reply({ error: 'Provide a valid 4-digit institution code (inst).' }, 400);
  }

  const code = cleanCourseCodeParam(url.searchParams.get('code') || '');
  if (!code) {
    return reply({ error: 'Provide a valid course code (2–20 characters).' }, 400);
  }

  const edgeCache = getEdgeCache();
  const cacheKey = edgeCache ? buildCanonicalCacheKey(inst, code) : null;
  if (edgeCache && cacheKey) {
    try {
      const hit = await edgeCache.match(cacheKey);
      if (hit) {
        const cachedPayload = await hit.json();
        if (cachedPayload && typeof cachedPayload === 'object' && cachedPayload.ok === true && !cachedPayload.degraded) {
          return buildJsonResponse(reply, cachedPayload, 200, EDGE_CACHE_CONTROL);
        }
      }
    } catch {}
  }

  const result = instMeta.source === 'talis'
    ? await fetchBiPensum(code, fetchImpl)
    : await fetchLegantoPensum(instMeta, code, fetchImpl);

  const terms = Array.isArray(result.terms) ? result.terms : [];
  const yearDiff = computePensumYearDiff(terms);
  const officialLinks = buildOfficialCurriculumLinks(inst, code, {
    currentYear: terms[0]?.year || DEFAULT_CURRENT_YEAR,
    previousYear: terms[1]?.year || (terms[0]?.year ? terms[0].year - 1 : DEFAULT_PREVIOUS_YEAR),
    semester: terms[0]?.semester || 'HØST',
    readingListUrl: result.readingListUrl || '',
    previousReadingListUrl: result.previousReadingListUrl || '',
  });

  if (result.degraded) {
    return reply({
      ok: true,
      degraded: true,
      inst: instMeta.inst,
      school: instMeta.school,
      code,
      source: instMeta.source,
      sourceLabel: instMeta.sourceLabel,
      officialLinks,
      terms: [],
      yearDiff: computePensumYearDiff([]),
      note: '',
      cachedAt: new Date().toISOString(),
    }, 200);
  }

  const payload = {
    ok: true,
    inst: instMeta.inst,
    school: instMeta.school,
    code,
    source: instMeta.source,
    sourceLabel: instMeta.sourceLabel,
    officialLinks,
    terms,
    yearDiff,
    note: result.note || '',
    cachedAt: new Date().toISOString(),
  };

  if (edgeCache && cacheKey) {
    try {
      const cacheResponse = new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': EDGE_CACHE_CONTROL,
        },
      });
      const putPromise = edgeCache.put(cacheKey, cacheResponse).catch(() => {});
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(putPromise);
      } else {
        await putPromise;
      }
    } catch {}
  }

  return buildJsonResponse(reply, payload, 200, EDGE_CACHE_CONTROL);
}
