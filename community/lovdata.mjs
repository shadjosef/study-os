// Live Norwegian Lovdata public statute lookup backend (NLOD 2.0).
// Pure Web APIs, zero npm dependencies, prototype-safe O(1) statute registry,
// Edge-cached for 24h under canonical internal keys (no CORS/auth leakage).

const LOVDATA_SOURCE = 'Lovdata (NLOD 2.0)';
const LOVDATA_USER_AGENT = 'StudyOS/1.0 (+https://studyos.no)';
const LOVDATA_TIMEOUT_MS = 5_000;
const EDGE_CACHE_CONTROL = 'public, max-age=86400'; // 24 hours
const MAX_PARAGRAPH_TOTAL_CHARS = 3_500;
const MAX_QUERY_LEN = 160;
const MAX_SCAN_TEXT_LEN = 16_000;

const CATEGORY_LABELS = Object.freeze({
  eiendom: 'Eiendomsmegling & Fast eiendom',
  forretning: 'Forretningsjus, Kontrakt & Selskap',
  regnskap: 'Regnskap, Revisjon & Skatt',
  offentlig: 'Arbeidsrett, Offentlig rett, Straff & Prosess',
});

const RAW_LAWS = [
  // Eiendomsmegling & Fast eiendom (13)
  {
    key: 'emgl',
    dokId: 'lov/2007-06-29-73',
    shortTitle: 'Eiendomsmeglingsloven',
    fullTitle: 'Lov om eiendomsmegling',
    category: 'eiendom',
    aliases: ['emgl', 'emgll', 'eml', 'eiendomsmeglingsloven', 'eiendomsmeglingslova', 'lov om eiendomsmegling'],
  },
  {
    key: 'emgf',
    dokId: 'forskrift/2007-11-23-1318',
    shortTitle: 'Eiendomsmeglingsforskriften',
    fullTitle: 'Forskrift om eiendomsmegling',
    category: 'eiendom',
    aliases: ['emgf', 'emglf', 'eiendomsmeglingsforskriften', 'forskrift om eiendomsmegling'],
  },
  {
    key: 'avhl',
    dokId: 'lov/1992-07-03-93',
    shortTitle: 'Avhendingslova',
    fullTitle: 'Lov om avhending av fast eigedom',
    category: 'eiendom',
    aliases: ['avhl', 'avhendingslova', 'avhendingsloven', 'lov om avhending av fast eigedom'],
  },
  {
    key: 'buofl',
    dokId: 'lov/1997-06-13-43',
    shortTitle: 'Bustadoppføringslova',
    fullTitle: 'Lov om avtalar med forbrukar om oppføring av ny bustad m.m.',
    category: 'eiendom',
    aliases: ['buofl', 'buopfl', 'bustadoppføringslova', 'bustadoppføringsloven', 'bustadoppforingslova', 'bustadoppforingsloven'],
  },
  {
    key: 'esl',
    dokId: 'lov/2017-06-16-65',
    shortTitle: 'Eierseksjonsloven',
    fullTitle: 'Lov om eierseksjoner',
    category: 'eiendom',
    aliases: ['esl', 'eierseksjonsloven', 'eierseksjonslova', 'lov om eierseksjoner'],
  },
  {
    key: 'brl',
    dokId: 'lov/2003-06-06-39',
    shortTitle: 'Burettslagslova',
    fullTitle: 'Lov om burettslag',
    category: 'eiendom',
    aliases: ['brl', 'brll', 'burettslagslova', 'borettslagsloven', 'borettslagslova', 'lov om burettslag'],
  },
  {
    key: 'tingl',
    dokId: 'lov/1935-06-07-2',
    shortTitle: 'Tinglysingsloven',
    fullTitle: 'Lov om tinglysing',
    category: 'eiendom',
    aliases: ['tingl', 'tgl', 'tinglysingsloven', 'tinglysingslova', 'lov om tinglysing'],
  },
  {
    key: 'husll',
    dokId: 'lov/1999-03-26-17',
    shortTitle: 'Husleieloven',
    fullTitle: 'Lov om husleieavtaler',
    category: 'eiendom',
    aliases: ['husll', 'husl', 'husleieloven', 'husleielova', 'lov om husleieavtaler'],
  },
  {
    key: 'pbl',
    dokId: 'lov/2008-06-27-71',
    shortTitle: 'Plan- og bygningsloven',
    fullTitle: 'Lov om planlegging og byggesaksbehandling',
    category: 'eiendom',
    aliases: ['pbl', 'plan- og bygningsloven', 'plan og bygningsloven', 'plan- og bygningslova', 'plan og bygningslova', 'bygningsloven'],
  },
  {
    key: 'odelsl',
    dokId: 'lov/1974-06-28-58',
    shortTitle: 'Odelslova',
    fullTitle: 'Lov om odelsretten og åsetesretten',
    category: 'eiendom',
    aliases: ['odelsl', 'odl', 'odelslova', 'odelsloven'],
  },
  {
    key: 'konsl',
    dokId: 'lov/2003-11-28-98',
    shortTitle: 'Konsesjonsloven',
    fullTitle: 'Lov om konsesjon ved erverv av fast eiendom mv.',
    category: 'eiendom',
    aliases: ['konsl', 'konsesjonsloven', 'konsesjonslova'],
  },
  {
    key: 'tfl',
    dokId: 'lov/1996-12-20-106',
    shortTitle: 'Tomtefestelova',
    fullTitle: 'Lov om tomtefeste',
    category: 'eiendom',
    aliases: ['tfl', 'tomtefestelova', 'tomtefesteloven', 'lov om tomtefeste'],
  },
  {
    key: 'grl',
    dokId: 'lov/1814-05-17',
    shortTitle: 'Grunnloven',
    fullTitle: 'Kongeriket Norges Grunnlov',
    category: 'eiendom',
    aliases: ['grl', 'grunnloven', 'grunnlova', 'kongeriket norges grunnlov'],
  },

  // Forretningsjus, Kontrakt & Selskap (16)
  {
    key: 'avtl',
    dokId: 'lov/1918-05-31-4',
    shortTitle: 'Avtaleloven',
    fullTitle: 'Lov om avslutning av avtaler, om fuldmagt og om ugyldige viljeserklæringer',
    category: 'forretning',
    aliases: ['avtl', 'avtaleloven', 'avtalelova'],
  },
  {
    key: 'kjl',
    dokId: 'lov/1988-05-13-27',
    shortTitle: 'Kjøpsloven',
    fullTitle: 'Lov om kjøp',
    category: 'forretning',
    aliases: ['kjl', 'kjøpsloven', 'kjøpslova', 'kjopsloven', 'lov om kjøp'],
  },
  {
    key: 'fkjl',
    dokId: 'lov/2002-06-21-34',
    shortTitle: 'Forbrukerkjøpsloven',
    fullTitle: 'Lov om forbrukerkjøp',
    category: 'forretning',
    aliases: ['fkjl', 'forbrukerkjøpsloven', 'forbrukerkjøpslova', 'forbrukerkjopsloven', 'lov om forbrukerkjøp'],
  },
  {
    key: 'hvtjl',
    dokId: 'lov/1989-06-16-63',
    shortTitle: 'Håndverkertjenesteloven',
    fullTitle: 'Lov om håndverkertjenester m.m for forbrukere',
    category: 'forretning',
    aliases: ['hvtjl', 'håndverkertjenesteloven', 'håndverkertjenestelova', 'handverkertjenesteloven'],
  },
  {
    key: 'gbl',
    dokId: 'lov/1939-02-17-1',
    shortTitle: 'Gjeldsbrevlova',
    fullTitle: 'Lov om gjeldsbrev',
    category: 'forretning',
    aliases: ['gbl', 'gjeldsbrevlova', 'gjeldsbrevloven', 'lov om gjeldsbrev'],
  },
  {
    key: 'pantel',
    dokId: 'lov/1980-02-08-2',
    shortTitle: 'Panteloven',
    fullTitle: 'Lov om pant',
    category: 'forretning',
    aliases: ['pantel', 'pantl', 'panteloven', 'pantelova', 'lov om pant'],
  },
  {
    key: 'deknl',
    dokId: 'lov/1984-06-08-59',
    shortTitle: 'Dekningsloven',
    fullTitle: 'Lov om fordringshavernes dekningsrett',
    category: 'forretning',
    aliases: ['deknl', 'dekningsloven', 'dekningslova'],
  },
  {
    key: 'asl',
    dokId: 'lov/1997-06-13-44',
    shortTitle: 'Aksjeloven',
    fullTitle: 'Lov om aksjeselskaper',
    category: 'forretning',
    aliases: ['asl', 'aksjeloven', 'aksjelova', 'lov om aksjeselskaper'],
  },
  {
    key: 'asal',
    dokId: 'lov/1997-06-13-45',
    shortTitle: 'Allmennaksjeloven',
    fullTitle: 'Lov om allmennaksjeselskaper',
    category: 'forretning',
    aliases: ['asal', 'allmennaksjeloven', 'allmennaksjelova', 'lov om allmennaksjeselskaper'],
  },
  {
    key: 'sel',
    dokId: 'lov/1985-06-21-83',
    shortTitle: 'Selskapsloven',
    fullTitle: 'Lov om ansvarlige selskaper og kommandittselskaper',
    category: 'forretning',
    aliases: ['sel', 'selskapsloven', 'selskapslova'],
  },
  {
    key: 'fal',
    dokId: 'lov/2020-12-18-146',
    shortTitle: 'Finansavtaleloven',
    fullTitle: 'Lov om finansavtaler',
    category: 'forretning',
    aliases: ['fal', 'finansavtaleloven', 'finansavtalelova', 'lov om finansavtaler'],
  },
  {
    key: 'vphl',
    dokId: 'lov/2007-06-29-75',
    shortTitle: 'Verdipapirhandelloven',
    fullTitle: 'Lov om verdipapirhandel',
    category: 'forretning',
    aliases: ['vphl', 'verdipapirhandelloven', 'verdipapirhandellova', 'lov om verdipapirhandel'],
  },
  {
    key: 'mfl',
    dokId: 'lov/2009-01-09-2',
    shortTitle: 'Markedsføringsloven',
    fullTitle: 'Lov om kontroll med markedsføring og avtalevilkår mv.',
    category: 'forretning',
    aliases: ['mfl', 'markedsføringsloven', 'markedsføringslova', 'markedsforingsloven'],
  },
  {
    key: 'krrl',
    dokId: 'lov/2004-03-05-12',
    shortTitle: 'Konkurranseloven',
    fullTitle: 'Lov om konkurranse mellom foretak og kontroll med foretakssammenslutninger',
    category: 'forretning',
    aliases: ['krrl', 'konkl', 'konkurranseloven', 'konkurranselova'],
  },
  {
    key: 'skl',
    dokId: 'lov/1969-06-13-26',
    shortTitle: 'Skadeserstatningsloven',
    fullTitle: 'Lov om skadeserstatning',
    category: 'forretning',
    aliases: ['skl', 'skadeserstatningsloven', 'skadeserstatningslova', 'erstatningsloven', 'lov om skadeserstatning'],
  },
  {
    key: 'fl',
    dokId: 'lov/1979-05-18-18',
    shortTitle: 'Foreldelsesloven',
    fullTitle: 'Lov om foreldelse av fordringer',
    category: 'forretning',
    aliases: ['fl', 'foreldelsesloven', 'foreldelseslova', 'lov om foreldelse av fordringer'],
  },

  // Regnskap, Revisjon & Skatt (7)
  {
    key: 'rskl',
    dokId: 'lov/1998-07-17-56',
    shortTitle: 'Regnskapsloven',
    fullTitle: 'Lov om årsregnskap m.v.',
    category: 'regnskap',
    aliases: ['rskl', 'regnskapsloven', 'regnskapslova', 'lov om årsregnskap'],
  },
  {
    key: 'bfl',
    dokId: 'lov/2004-11-19-73',
    shortTitle: 'Bokføringsloven',
    fullTitle: 'Lov om bokføring',
    category: 'regnskap',
    aliases: ['bfl', 'bokføringsloven', 'bokføringslova', 'bokforingsloven', 'lov om bokføring'],
  },
  {
    key: 'revl',
    dokId: 'lov/2020-11-20-128',
    shortTitle: 'Revisorloven',
    fullTitle: 'Lov om revisjon og revisorer',
    category: 'regnskap',
    aliases: ['revl', 'revisorloven', 'revisorlova', 'lov om revisjon og revisorer'],
  },
  {
    key: 'sktl',
    dokId: 'lov/1999-03-26-14',
    shortTitle: 'Skatteloven',
    fullTitle: 'Lov om skatt av formue og inntekt',
    category: 'regnskap',
    aliases: ['sktl', 'skatteloven', 'skattelova', 'lov om skatt av formue og inntekt'],
  },
  {
    key: 'sktfvl',
    dokId: 'lov/2016-05-27-14',
    shortTitle: 'Skatteforvaltningsloven',
    fullTitle: 'Lov om skatteforvaltning',
    category: 'regnskap',
    aliases: ['sktfvl', 'skatteforvaltningsloven', 'skatteforvaltningslova', 'lov om skatteforvaltning'],
  },
  {
    key: 'mval',
    dokId: 'lov/2009-06-19-58',
    shortTitle: 'Merverdiavgiftsloven',
    fullTitle: 'Lov om merverdiavgift',
    category: 'regnskap',
    aliases: ['mval', 'mvall', 'merverdiavgiftsloven', 'merverdiavgiftslova', 'lov om merverdiavgift'],
  },
  {
    key: 'hvitvl',
    dokId: 'lov/2018-06-01-23',
    shortTitle: 'Hvitvaskingsloven',
    fullTitle: 'Lov om tiltak mot hvitvasking og terrorfinansiering',
    category: 'regnskap',
    aliases: ['hvitvl', 'hvvl', 'hvitvaskingsloven', 'hvitvaskingslova'],
  },

  // Arbeidsrett, Offentlig rett, Straff & Prosess (9)
  {
    key: 'aml',
    dokId: 'lov/2005-06-17-62',
    shortTitle: 'Arbeidsmiljøloven',
    fullTitle: 'Lov om arbeidsmiljø, arbeidstid og stillingsvern mv.',
    category: 'offentlig',
    aliases: ['aml', 'arbeidsmiljøloven', 'arbeidsmiljølova', 'arbeidsmiljoloven'],
  },
  {
    key: 'fvl',
    dokId: 'lov/1967-02-10',
    shortTitle: 'Forvaltningsloven',
    fullTitle: 'Lov om behandlingsmåten i forvaltningssaker',
    category: 'offentlig',
    aliases: ['fvl', 'forvaltningsloven', 'forvaltningslova'],
  },
  {
    key: 'offl',
    dokId: 'lov/2006-05-19-16',
    shortTitle: 'Offentleglova',
    fullTitle: 'Lov om rett til innsyn i dokument i offentleg verksemd',
    category: 'offentlig',
    aliases: ['offl', 'offentleglova', 'offentlighetsloven', 'offentlegloven'],
  },
  {
    key: 'strl',
    dokId: 'lov/2005-05-20-28',
    shortTitle: 'Straffeloven',
    fullTitle: 'Lov om straff',
    category: 'offentlig',
    aliases: ['strl', 'straffeloven', 'straffelova', 'lov om straff'],
  },
  {
    key: 'tvl',
    dokId: 'lov/2005-06-17-90',
    shortTitle: 'Tvisteloven',
    fullTitle: 'Lov om mekling og rettergang i sivile tvister',
    category: 'offentlig',
    aliases: ['tvl', 'tvisteloven', 'tvistelova'],
  },
  {
    key: 'al',
    dokId: 'lov/2019-06-14-21',
    shortTitle: 'Arveloven',
    fullTitle: 'Lov om arv og dødsboskifte',
    category: 'offentlig',
    aliases: ['al', 'arveloven', 'arvelova', 'lov om arv'],
  },
  {
    key: 'el',
    dokId: 'lov/1991-07-04-47',
    shortTitle: 'Ekteskapsloven',
    fullTitle: 'Lov om ekteskap',
    category: 'offentlig',
    aliases: ['el', 'ekteskapsloven', 'ekteskapslova', 'lov om ekteskap'],
  },
  {
    key: 'pop',
    dokId: 'lov/2018-06-15-38',
    shortTitle: 'Personopplysningsloven',
    fullTitle: 'Lov om behandling av personopplysninger',
    category: 'offentlig',
    aliases: ['pop', 'poppl', 'personopplysningsloven', 'personopplysningslova'],
  },
  {
    key: 'åvl',
    dokId: 'lov/2018-06-15-40',
    shortTitle: 'Åndsverkloven',
    fullTitle: 'Lov om opphavsrett til åndsverk mv.',
    category: 'offentlig',
    aliases: ['åvl', 'aavl', 'åndsverkloven', 'åndsverklova', 'andsverkloven', 'aandsverkloven'],
  },
];

function normalizeAliasToken(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[.,;:]+$/g, '')
    .replace(/\s+/g, ' ');
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Prototype-safe null-prototype registry and alias lookup tables
const registryMap = Object.create(null);
const aliasMap = Object.create(null);
const allLawsFrozen = [];

for (const raw of RAW_LAWS) {
  const key = normalizeAliasToken(raw.key);
  const categoryLabel = CATEGORY_LABELS[raw.category] || raw.category;
  const entry = Object.freeze({
    key,
    dokId: raw.dokId,
    shortTitle: raw.shortTitle,
    fullTitle: raw.fullTitle,
    category: raw.category,
    categoryLabel,
    aliases: Object.freeze([...raw.aliases]),
    officialUrl: `https://lovdata.no/${raw.dokId}`,
  });
  registryMap[key] = entry;
  allLawsFrozen.push(entry);

  aliasMap[key] = key;
  aliasMap[normalizeAliasToken(raw.shortTitle)] = key;
  aliasMap[normalizeAliasToken(raw.fullTitle)] = key;
  for (const a of raw.aliases) {
    const norm = normalizeAliasToken(a);
    if (norm && !Object.hasOwn(aliasMap, norm)) {
      aliasMap[norm] = key;
    }
  }
}

export const LAW_REGISTRY = Object.freeze(registryMap);
export const LAW_ALIAS_MAP = Object.freeze(aliasMap);
export const LAW_LIST = Object.freeze(allLawsFrozen);

// Longest-first alias alternation for safe O(n) citation extraction
const SORTED_EXTRACT_ALIASES = Object.keys(LAW_ALIAS_MAP)
  .filter((a) => a.length >= 2)
  .sort((a, b) => b.length - a.length);

const CITATION_EXTRACT_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${SORTED_EXTRACT_ALIASES.map((a) => escapeRegex(a).replace(/ /g, '\\s+')).join('|')})\\.?\\s*§§?\\s*([0-9][0-9a-zA-Z-]*(?:\\s*(?:,|og|&)\\s*§?\\s*[0-9][0-9a-zA-Z-]*)*)`,
  'giu'
);

const SECTION_VALID_RE = /^(?:\d+[a-z]-\d+|\d+(?:-\d+)?[a-z]?)$/i;
const TRAILING_SUBREF_RE = /\s+(?:\(\d+\)|(?:første|andre|annet|tredje|fjerde|femte|sjette|sjuende|syvende|\d+\.)\s*ledd\b.*|bokstav\s+[a-z]\b.*|nr\.?\s*\d+\b.*)$/iu;

export function resolveLawKey(raw) {
  if (typeof raw !== 'string') return null;
  const norm = normalizeAliasToken(raw);
  if (!norm || norm.length > 120) return null;
  if (Object.hasOwn(LAW_REGISTRY, norm)) return norm;
  if (Object.hasOwn(LAW_ALIAS_MAP, norm)) return LAW_ALIAS_MAP[norm];
  const compactHyphen = norm.replace(/\s*-\s*/g, '-');
  if (Object.hasOwn(LAW_ALIAS_MAP, compactHyphen)) return LAW_ALIAS_MAP[compactHyphen];
  const noHyphen = norm.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  if (Object.hasOwn(LAW_ALIAS_MAP, noHyphen)) return LAW_ALIAS_MAP[noHyphen];
  return null;
}

export function normalizeSection(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const cleaned = String(raw)
    .normalize('NFC')
    .trim()
    .replace(/^§+\s*/u, '')
    .replace(/[\s.,;:]+$/g, '')
    .trim();
  if (!cleaned || cleaned.length > 12) return null;
  if (!SECTION_VALID_RE.test(cleaned)) return null;
  return cleaned.toLowerCase();
}

export function parseCitationQuery(q) {
  if (typeof q !== 'string') return null;
  const trimmed = q.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!trimmed || trimmed.length > MAX_QUERY_LEN) return null;

  const withoutSubref = trimmed.replace(TRAILING_SUBREF_RE, '').trim();

  // Pattern 1: explicit § separator ("emgl. § 6-7", "avtl. § 36", "Plan- og bygningsloven § 20-1")
  const withSectionSign = withoutSubref.match(/^(.+?)\s*§+\s*([^\s]+)\.?$/u);
  if (withSectionSign) {
    const lawKey = resolveLawKey(withSectionSign[1]);
    const section = normalizeSection(withSectionSign[2]);
    if (lawKey && section) return { lawKey, section };
    return null;
  }

  // Pattern 2: law name + section without § ("eiendomsmeglingsloven 6-7", "asl 3-4", "avhl 3-9a")
  const spaceSeparated = withoutSubref.match(/^(.+?)\s+([0-9][0-9a-zA-Z-]{0,11})\.?$/u);
  if (spaceSeparated) {
    const lawKey = resolveLawKey(spaceSeparated[1]);
    const section = normalizeSection(spaceSeparated[2]);
    if (lawKey && section) return { lawKey, section };
  }

  return null;
}

export function extractCitationsFromText(text, max = 4) {
  if (typeof text !== 'string' || !text.includes('§')) return [];
  const cap = Math.max(0, Math.min(20, Number(max) || 4));
  if (cap === 0) return [];

  const sample = text.normalize('NFC').slice(0, MAX_SCAN_TEXT_LEN);
  const out = [];
  const seen = new Set();

  CITATION_EXTRACT_RE.lastIndex = 0;
  let match;
  while ((match = CITATION_EXTRACT_RE.exec(sample)) !== null) {
    const lawKey = resolveLawKey(match[1]);
    if (!lawKey) continue;
    const law = LAW_REGISTRY[lawKey];
    const sectionPieces = String(match[2] || '').split(/(?:\s*,\s*|\s+og\s+|\s*&\s*)/i);
    for (const piece of sectionPieces) {
      const section = normalizeSection(piece);
      if (!section) continue;
      const dedupeKey = `${lawKey}:${section}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push({
        lawKey,
        section,
        shortTitle: law.shortTitle,
        citation: `${lawKey}. § ${section}`,
      });
      if (out.length >= cap) return out;
    }
  }
  return out;
}

export function listLaws({ q = '', category = '' } = {}) {
  const cleanQ = String(q || '').normalize('NFC').trim().toLowerCase().slice(0, 80);
  const cleanCat = String(category || '').normalize('NFC').trim().toLowerCase().slice(0, 40);

  return LAW_LIST.filter((law) => {
    if (cleanCat) {
      const catMatch = law.category.toLowerCase() === cleanCat
        || law.categoryLabel.toLowerCase().includes(cleanCat);
      if (!catMatch) return false;
    }
    if (cleanQ) {
      const hay = [
        law.key,
        law.shortTitle,
        law.fullTitle,
        law.dokId,
        ...law.aliases,
      ].join(' ').toLowerCase();
      if (!hay.includes(cleanQ)) return false;
    }
    return true;
  });
}

const NAMED_HTML_ENTITIES = Object.freeze({
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  sect: '§',
  laquo: '«',
  raquo: '»',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  aelig: 'æ',
  oslash: 'ø',
  aring: 'å',
  AElig: 'Æ',
  Oslash: 'Ø',
  Aring: 'Å',
});

function decodeHtmlEntities(str) {
  return String(str || '').replace(/&(#x[0-9a-f]+|#\d+|[a-zA-Z]+);/g, (full, ent) => {
    if (ent[0] === '#') {
      const code = ent[1] === 'x' || ent[1] === 'X'
        ? parseInt(ent.slice(2), 16)
        : parseInt(ent.slice(1), 10);
      if (Number.isInteger(code) && code >= 32 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return ' ';
    }
    if (Object.hasOwn(NAMED_HTML_ENTITIES, ent)) return NAMED_HTML_ENTITIES[ent];
    return full;
  });
}

function cleanHtmlFragment(fragment) {
  const withSpaces = String(fragment || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:td|th|tr|div|p|li|h[1-6])>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withSpaces)
    .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMatchingDivInnerHtml(html, openTagEnd) {
  const tagRe = /<\/?div\b[^>]*>/gi;
  tagRe.lastIndex = openTagEnd;
  let depth = 1;
  let tm;
  while ((tm = tagRe.exec(html)) !== null) {
    if (tm[0].startsWith('</')) {
      depth -= 1;
      if (depth === 0) return html.slice(openTagEnd, tm.index);
    } else if (!tm[0].endsWith('/>')) {
      depth += 1;
    }
  }
  const nextSectionIdx = html.indexOf('PARAGRAF_', openTagEnd);
  const fallbackEnd = nextSectionIdx > openTagEnd
    ? Math.min(nextSectionIdx, openTagEnd + 25_000)
    : Math.min(html.length, openTagEnd + 25_000);
  return html.slice(openTagEnd, fallbackEnd);
}

export function extractParagraphFromLovdataHtml(html, section) {
  const sec = normalizeSection(section);
  if (!sec || typeof html !== 'string' || !html) return { found: false };

  const startRe = new RegExp(
    `<div\\b[^>]*\\b(?:data-id|id)=["']PARAGRAF_${escapeRegex(sec)}["'][^>]*>`,
    'i'
  );
  const startMatch = startRe.exec(html);
  if (!startMatch) return { found: false };

  let inner = extractMatchingDivInnerHtml(html, startMatch.index + startMatch[0].length);
  inner = inner
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '');

  // Extract heading from paragrafHeader or paragrafTittel
  let heading = '';
  const headerRe = /<h[1-6]\b[^>]*class=["'][^"']*paragrafHeader[^"']*["'][^>]*>([\s\S]*?)<\/h[1-6]>/i;
  const headerMatch = inner.match(headerRe);
  if (headerMatch) {
    const cleanHeaderHtml = headerMatch[1]
      .replace(/<sup\b[^>]*class=["'][^"']*fotnoteref[^"']*["'][^>]*>[\s\S]*?<\/sup>/gi, '')
      .replace(/<\/span>\s*<span\b/gi, '</span> <span');
    heading = cleanHtmlFragment(cleanHeaderHtml);
    inner = inner.slice(0, headerMatch.index) + inner.slice(headerMatch.index + headerMatch[0].length);
  } else {
    const titleMatch = inner.match(/<span\b[^>]*class=["'][^"']*paragrafTittel[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    if (titleMatch) {
      heading = cleanHtmlFragment(titleMatch[1]);
    }
  }

  // Strip non-normative footnotes, inline footnote refs, and "Del paragraf" share button
  const bodyHtml = inner
    .replace(/<table\b[^>]*class=["'][^"']*fotnote[^"']*["'][^>]*>[\s\S]*?<\/table>/gi, '')
    .replace(/<a\b[^>]*class=["'][^"']*share-paragraf[^"']*["'][^>]*>[\s\S]*?<\/a>/gi, '')
    .replace(/<sup\b[^>]*class=["'][^"']*fotnoteref[^"']*["'][^>]*>[\s\S]*?<\/sup>/gi, '');

  const rawParagraphs = [];
  const blockRe = /<(table|p|li)\b[^>]*>[\s\S]*?<\/\1>/gi;
  let bm;
  while ((bm = blockRe.exec(bodyHtml)) !== null) {
    const tag = bm[1].toLowerCase();
    const blockHtml = bm[0];
    if (tag === 'table') {
      const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
      let trm;
      let rowCount = 0;
      while ((trm = trRe.exec(blockHtml)) !== null) {
        rowCount += 1;
        const text = cleanHtmlFragment(trm[1]);
        if (text) rawParagraphs.push(text);
      }
      if (rowCount === 0) {
        const text = cleanHtmlFragment(blockHtml);
        if (text) rawParagraphs.push(text);
      }
    } else {
      const text = cleanHtmlFragment(blockHtml);
      if (text) rawParagraphs.push(text);
    }
  }

  if (rawParagraphs.length === 0) {
    const fallbackDivRe = /<div\b[^>]*class=["'][^"']*avsnitt[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi;
    let dm;
    while ((dm = fallbackDivRe.exec(bodyHtml)) !== null) {
      const text = cleanHtmlFragment(dm[1]);
      if (text) rawParagraphs.push(text);
    }
  }

  if (rawParagraphs.length === 0) {
    const plainFallback = cleanHtmlFragment(bodyHtml);
    if (plainFallback) rawParagraphs.push(plainFallback);
  }

  // Enforce safe total character cap (3500 chars)
  const paragraphs = [];
  let totalChars = 0;
  let truncated = false;
  for (const para of rawParagraphs) {
    const sepLen = paragraphs.length > 0 ? 1 : 0;
    if (totalChars + sepLen + para.length <= MAX_PARAGRAPH_TOTAL_CHARS) {
      paragraphs.push(para);
      totalChars += sepLen + para.length;
    } else {
      const remaining = MAX_PARAGRAPH_TOTAL_CHARS - totalChars - sepLen;
      if (remaining >= 60) {
        const slice = para.slice(0, remaining - 1).replace(/\s+\S*$/, '').trim();
        if (slice) paragraphs.push(`${slice}…`);
      }
      truncated = true;
      break;
    }
  }

  if (!heading && paragraphs.length === 0) {
    return { found: false };
  }

  return {
    found: true,
    section: sec,
    heading: heading || `§ ${sec}`,
    paragraphs,
    ...(truncated ? { truncated: true } : {}),
  };
}

function getEdgeCache() {
  try {
    return typeof caches !== 'undefined' && caches?.default ? caches.default : null;
  } catch {
    return null;
  }
}

export function buildLovdataCacheKey(lawKey, section) {
  return new Request(
    `https://studyos.internal/lovdata/v1/${encodeURIComponent(lawKey)}/${encodeURIComponent(section)}`,
    { method: 'GET' }
  );
}

async function fetchHtmlWithTimeout(fetchImpl, url, timeoutMs = LOVDATA_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      method: 'GET',
      headers: {
        'User-Agent': LOVDATA_USER_AGENT,
        'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchLovdataSection(lawKey, section, opts = {}) {
  const resolvedKey = resolveLawKey(lawKey);
  const normSec = normalizeSection(section);
  if (!resolvedKey || !normSec) {
    return {
      ok: false,
      degraded: false,
      error: 'Invalid law or section.',
      errorNb: 'Ugyldig lov eller paragraf.',
      source: LOVDATA_SOURCE,
    };
  }

  const law = LAW_REGISTRY[resolvedKey];
  const officialUrl = `https://lovdata.no/${law.dokId}/§${normSec}`;
  const docPath = law.dokId.startsWith('forskrift/') ? `SF/${law.dokId}` : `NL/${law.dokId}`;
  const fetchImpl = opts.fetchImpl || fetch;
  const ctx = opts.ctx || null;
  const cache = 'cache' in opts ? opts.cache : getEdgeCache();
  const cacheKey = cache ? buildLovdataCacheKey(resolvedKey, normSec) : null;

  // 1. Check canonical Edge Cache (stored without CORS/auth headers)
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

  const makeDegraded = () => ({
    ok: false,
    degraded: true,
    lawKey: law.key,
    dokId: law.dokId,
    shortTitle: law.shortTitle,
    fullTitle: law.fullTitle,
    category: law.category,
    section: normSec,
    citation: `${law.key}. § ${normSec}`,
    officialUrl,
    source: LOVDATA_SOURCE,
    error: 'Lovdata is temporarily unavailable — open the section directly on lovdata.no.',
    errorNb: 'Lovdata er midlertidig utilgjengelig — åpne paragrafen direkte på lovdata.no.',
  });

  // 2. Fetch live Lovdata HTML: section URL handles both single-page laws and multi-chapter laws
  const sectionUrl = `https://lovdata.no/dokument/${docPath}/%C2%A7${encodeURIComponent(normSec)}`;
  const rootUrl = `https://lovdata.no/dokument/${docPath}`;

  let html = '';
  try {
    let res = await fetchHtmlWithTimeout(fetchImpl, sectionUrl);
    if (res.status === 404) {
      res = await fetchHtmlWithTimeout(fetchImpl, rootUrl);
    }
    if (!res || !res.ok) {
      return makeDegraded();
    }
    html = await res.text();
  } catch {
    return makeDegraded();
  }

  let extracted = extractParagraphFromLovdataHtml(html, normSec);
  if (!extracted.found && /class=["'][^"']*chapter-index/i.test(html) && !/data-id=["']PARAGRAF_/i.test(html)) {
    // Safety fallback if a mock or upstream returned only the root chapter index
    try {
      const retryRes = await fetchHtmlWithTimeout(fetchImpl, sectionUrl);
      if (retryRes && retryRes.ok) {
        extracted = extractParagraphFromLovdataHtml(await retryRes.text(), normSec);
      }
    } catch {}
  }

  if (!extracted.found) {
    return {
      ok: false,
      degraded: false,
      lawKey: law.key,
      dokId: law.dokId,
      shortTitle: law.shortTitle,
      fullTitle: law.fullTitle,
      category: law.category,
      section: normSec,
      citation: `${law.key}. § ${normSec}`,
      officialUrl,
      source: LOVDATA_SOURCE,
      error: `Could not find § ${normSec} in ${law.shortTitle}.`,
      errorNb: `Fant ikke § ${normSec} i ${law.shortTitle}.`,
    };
  }

  const payload = {
    ok: true,
    degraded: false,
    lawKey: law.key,
    dokId: law.dokId,
    shortTitle: law.shortTitle,
    fullTitle: law.fullTitle,
    category: law.category,
    section: normSec,
    citation: `${law.key}. § ${normSec}`,
    heading: extracted.heading,
    paragraphs: extracted.paragraphs,
    ...(extracted.truncated ? { truncated: true } : {}),
    officialUrl,
    source: LOVDATA_SOURCE,
    fetchedAt: new Date().toISOString(),
  };

  // 3. Cache ONLY valid non-degraded payloads under neutral internal key (NEVER CORS headers)
  if (cache && cacheKey) {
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

  return payload;
}

function buildJsonResponse(reply, data, status = 200, cacheControl = null) {
  const base = reply(data, status);
  if (!cacheControl) return base;
  const nextHeaders = new Headers(base.headers);
  nextHeaders.set('Cache-Control', cacheControl);
  return new Response(base.body, { status: base.status, headers: nextHeaders });
}

export async function handlePublicLovdata(request, env, ctx, reply, opts = {}) {
  if (request.method !== 'GET') {
    return reply({ error: 'Method not allowed.' }, 405);
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return reply({ error: 'Invalid request URL.' }, 400);
  }

  const path = url.pathname;

  if (path === '/lovdata/laws') {
    const q = url.searchParams.get('q') || '';
    const category = url.searchParams.get('category') || '';
    const laws = listLaws({ q, category });
    return buildJsonResponse(
      reply,
      {
        ok: true,
        source: LOVDATA_SOURCE,
        count: laws.length,
        laws,
      },
      200,
      EDGE_CACHE_CONTROL
    );
  }

  if (path === '/lovdata/section') {
    const rawQ = (url.searchParams.get('q') || '').trim();
    const rawLaw = (url.searchParams.get('law') || '').trim();
    const rawSec = (url.searchParams.get('sec') || url.searchParams.get('section') || '').trim();

    let lawKey = null;
    let section = null;

    if (rawLaw || rawSec) {
      lawKey = resolveLawKey(rawLaw);
      section = normalizeSection(rawSec);
    } else if (rawQ) {
      const parsed = parseCitationQuery(rawQ);
      if (parsed) {
        lawKey = parsed.lawKey;
        section = parsed.section;
      }
    }

    if (!lawKey || !section) {
      return reply(
        {
          error: 'Provide a valid statute and section (e.g. ?law=emgl&sec=6-7 or ?q=emgl.+§+6-7).',
          errorNb: 'Oppgi gyldig lov og paragraf (f.eks. ?law=emgl&sec=6-7 eller ?q=emgl.+§+6-7).',
        },
        400
      );
    }

    const fetchOpts = {
      fetchImpl: opts.fetchImpl || fetch,
      ctx,
    };
    if ('cache' in opts) fetchOpts.cache = opts.cache;

    const data = await fetchLovdataSection(lawKey, section, fetchOpts);
    if (data.ok === true && !data.degraded) {
      return buildJsonResponse(reply, data, 200, EDGE_CACHE_CONTROL);
    }
    return reply(data, 200);
  }

  return reply({ error: 'Not found.' }, 404);
}
