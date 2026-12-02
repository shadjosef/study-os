'use strict';

(() => {
  const DATA_URL = './emnebase.json';
  const PAGE_SIZE = 60;
  const ANON_SEED_KEY = 'studyos-anon-grade-seed-v1';
  const MY_GRADES_KEY = 'studyos-my-logged-grades-v1';
  const API_BASE = (document.documentElement.dataset.communityApi || 'https://shadjosef-study-os.shadjosef-study-os.workers.dev').replace(/\/+$/, '');

  const GRADE_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];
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
  const COMPARE_COLORS = ['#10b981', '#3b82f6', '#8b5cf6'];
  const MAX_COMPARE = 3;

  const MAJORS = [
    { id: 'all', label: 'Alle fagområder' },
    { id: 'econ', label: 'Økonomi & Finans' },
    { id: 'tech', label: 'IT, Data & AI' },
    { id: 'math', label: 'Matte & Statistikk' },
    { id: 'mgmt', label: 'Ledelse & Markedsføring' },
    { id: 'law', label: 'Juss & Rett' },
    { id: 'health', label: 'Helse & Sykepleie' },
    { id: 'psych', label: 'Psykologi & Ped' },
    { id: 'eng', label: 'Ingeniør & Realfag' },
    { id: 'exphil', label: 'Ex.phil & Ex.fac' },
    { id: 'soc', label: 'Samfunn, Språk & Kultur' },
  ];
  const VALID_MAJORS = new Set(MAJORS.map((m) => m.id));
  const VALID_SORTS = new Set(['popular', 'practice_first', 'fail_desc', 'hardest', 'easiest', 'most_rated', 'alpha']);
  const VALID_SCALES = new Set(['all', 'A-F', 'B/IB']);
  const VALID_FORMATS = new Set(['all', 'home', 'school', 'portfolio', 'oral', 'mixed']);
  const VALID_TABS = new Set(['stats', 'live', 'pensum']);

  let payload = null;
  let instByCode = new Map();
  let courseById = new Map();
  let liveSummary = {};
  let selectedUni = 'all';
  let selectedMajor = 'all';
  let scaleFilter = 'all';
  let formatFilter = 'all';
  let sortBy = 'popular';
  let practiceOnly = false;
  let query = '';
  let shownLimit = PAGE_SIZE;
  let compareIds = [];
  let activeDetailCourseId = '';
  let activeDetailTab = '';
  let acActiveIndex = -1;
  let acCurrentMatches = [];
  let toastTimer = null;
  let detailOpenSeq = 0;
  let nbFetchSeq = 0;
  let pricesFetchSeq = 0;
  let examFormatFetchSeq = 0;
  const BOOK_PRICES_CACHE_MAX = 80;
  const bookPricesCache = new Map();
  const bookPricesInflight = new Map();
  const slotPriceSeqMap = new WeakMap();
  const PENSUM_API_CACHE_MAX = 60;
  const pensumApiCache = new Map();
  const EXAM_FORMAT_CACHE_MAX = 80;
  const examFormatCache = new Map();
  const examFormatInflight = new Map();

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const EB_SVG_PATHS = {
    book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/>',
    clipboard: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>',
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    mic: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/>',
    info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  };

  function ebIcon(name, size = 14) {
    if (!Object.hasOwn(EB_SVG_PATHS, name)) return '';
    const sz = Number(size) || 14;
    return `<svg class="eb-ico" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${EB_SVG_PATHS[name]}</svg>`;
  }

  const normCode = (raw) => String(raw || '').trim().toUpperCase().replace(/[\s-]+/g, '');

  const fmtInt = (n) => Number(n || 0).toLocaleString('nb-NO');

  function gradeCssClass(grade) {
    const g = String(grade || '').trim().toUpperCase();
    if (g === 'A' || g === 'B' || g === 'C' || g === 'D' || g === 'E' || g === 'F') {
      return `grade-${g.toLowerCase()}`;
    }
    if (g === 'BESTÅTT' || g === 'PASS' || g === 'B/IB') return 'grade-pass';
    return 'grade-fail';
  }

  function gradeColor(grade) {
    const g = String(grade || '').trim().toUpperCase();
    if (GRADE_COLORS[g]) return GRADE_COLORS[g];
    if (g === 'BESTÅTT' || g === 'B/IB') return GRADE_COLORS.PASS;
    return GRADE_COLORS.FAIL;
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

  function classifyMajor(c) {
    const code = String(c?.code || '').trim().toUpperCase();
    const name = String(c?.name || '').toLowerCase();
    const dept = String(c?.dept || '').toLowerCase();

    if (/^(EXPH|EXFAC)/.test(code) || /\b(ex\.?\s*phil|ex\.?\s*fac|examen\s+philosophicum|examen\s+facultatum)\b/.test(name)) {
      return 'exphil';
    }
    if (/^(TMA|MAT|STK|STAT|MA-|EBA118)/.test(code)) {
      return 'math';
    }
    if (/^MET\d/.test(code) && /(matemat|statist|økonometri|dataanalyse|kalkulus)/.test(name)) {
      return 'math';
    }
    if (/\b(matematikk|mathematics|kalkulus|calculus|statistikk|statistics|økonometri|econometrics|lineær algebra|linear algebra|sannsynlighet|diskret matematikk|metode og statist)\b/.test(name)
      || /(matematiske fag|matematisk institutt|matematikk og statistikk)/.test(dept)) {
      return 'math';
    }
    if (/^(JUR|JUS|EMS|KRIM|RETT)/.test(code)
      || /(juss?|juridisk|rettsvitenskap|rettslære|skatterett|skatte- og avgiftsrett|avtalerett|forvaltningsrett|strafferett|selskapsrett|arbeidsrett|personaljus|forretningsjus|markedsrett|eiendomsjus|eiendomsmegl|eøs-rett|statsrett|erstatningsrett|obligasjonsrett|familierett|kriminologi|\blaw\b|legal)/.test(name)) {
      return 'law';
    }
    if (/^(TDT|INF|IKT|DAT|DAVE|DAFE|EBA34|DIG|IS-|BAN|IT\d|IN\d{4})/.test(code)
      || /(programmering|programming|python|\bjava\b|javascript|algoritm|databas|kunstig intelligens|artificial intelligence|maskinlæring|machine learning|data science|datasikkerhet|cybersikkerhet|informasjonssikkerhet|operativsystem|webutvikling|programvare|software|excel programming|dataanalyse|informasjonsteknologi|informatikk|systemutvikling|interaksjonsdesign|digitalisering)/.test(name)
      || /(informatikk|datateknologi|informasjonsteknologi|informasjonssystemer|data science|informasjons- og kommunikasjonsteknologi|informasjonssikkerhet)/.test(dept)) {
      return 'tech';
    }
    if (/^(SYK|SYP|SYT|MED|MFEL|HEL|FAR|ERN|SPL|VERN|FYSIO|ODONT)/.test(code)
      || /(sykepleie|medisin|medisinsk|anatomi|fysiologi|farmakologi|patologi|klinisk|ernæring|folkehelse|vernepleie|ergoterapi|fysioterapi|rehabilitering|biomedisin|epidemiologi|pasient|omsorg|nursing|medicine|\bhealth\b|odontologi|helsefag|helsevitenskap)/.test(name)
      || /(medisin|sykepleie|helse|biomedisin|klinisk institutt|vernepleie|rehabilitering|ernæring|sirkulasjon)/.test(dept)) {
      return 'health';
    }
    if (/^(PSY|PSYK|PED|SPED|GLU|BLU|MGLU|PPU|UV\d)/.test(code)
      || /(psykologi|psychology|pedagogikk|pedagogy|lærer|didaktikk|undervisning|barnehage|spesialpedagogikk|utviklingspsykologi|sosialpsykologi|kognitiv|atferdsvitenskap|atferdsanalyse|nevropsykologi)/.test(name)
      || /(psykologi|psykologisk|pedagogikk|lærerutdanning|grunnskole|barnehagelærer|yrkesfaglærer|spesialpedagogikk|atferdsvitenskap)/.test(dept)) {
      return 'psych';
    }
    if (/^(TFY|FYS|FY\d|KJM|KJ\d|TTK|TEP|TKT|TMT|TFE|TPK|BYGG|MASK|MEK|GEO|AST|BIO|ING|ENE)/.test(code)
      || /(fysikk|physics|kjemi|chemistry|biologi|biology|ingeniør|engineering|mekanikk|termodynamikk|elektronikk|kybernetikk|automasjon|energi|konstruksjon|materialteknologi|geologi|geovitenskap|astrofysikk|bioteknologi|elkraft|arkitektur|miljøteknikk|prosess|elektroteknikk)/.test(name)
      || /(fysikk|kjemi|kjemisk|biologi|biovitenskap|ingeniør|bygg|energi|maskin|elektron|kybernetikk|materialteknologi|konstruksjonsteknikk|elkraft|geovitenskap|astrofysikk|teknologi og realfag|automasjon|industriell teknologi|bioteknologi|arkitektur)/.test(dept)) {
      return 'eng';
    }
    if (/^(ORG|MRK|STR|ENT|MAN|LED|BST|MKT|EXC346|EXC350|EXC360)/.test(code)
      || /(ledelse|leadership|management|markedsføring|marketing|strategi|strategy|organisasjon|organization|entreprenørskap|entrepreneurship|innovasjon|innovation|salg|merkevare|branding|hr-ledelse|forretningsutvikling|prosjektledelse|logistikk|supply chain|forbruker|kunderelasjon|people analytics|people insights)/.test(name)
      || /(markedsføring|ledelse og organisasjon|ledelse og innovasjon|strategi og entreprenørskap|strategi og ledelse)/.test(dept)) {
      return 'mgmt';
    }
    if (/^(SØK|BØK|FIN|ECON|SAM|BED|BE-|ØK|FIE|REG|ECN|SOL|EXC342|EXC343|EXC211)/.test(code)
      || /(økonomi|economics|finans|finance|regnskap|accounting|revisjon|audit|mikroøkonomi|makroøkonomi|investering|investment|valuation|verdsett|bedriftsøkonomi|samfunnsøkonomi|foretaksøkonomi|kostnad|budsjett|prestasjonsstyring|økonomistyring|derivater|portefølje|kapital|macroecon|microecon|corporate finance)/.test(name)
      || /(samfunnsøkonomi|finans|foretaksøkonomi|regnskap|økonomi|handelshøyskolen|handelshøgskolen)/.test(dept)) {
      return 'econ';
    }
    if (/(juridisk|rettsvitenskap|offentlig rett|privatrett|kriminologi)/.test(dept)) {
      return 'law';
    }
    return 'soc';
  }

  function showToast(msg) {
    let el = document.getElementById('eb-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'eb-toast';
      el.className = 'eb-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('is-visible');
    }, 2200);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }

  function buildCurrentShareUrl(overrides = {}) {
    const sp = new URLSearchParams();
    const uni = overrides.uni !== undefined ? overrides.uni : selectedUni;
    const major = overrides.major !== undefined ? overrides.major : selectedMajor;
    const q = overrides.q !== undefined ? overrides.q : query.trim();
    const sort = overrides.sort !== undefined ? overrides.sort : sortBy;
    const scale = overrides.scale !== undefined ? overrides.scale : scaleFilter;
    const format = overrides.format !== undefined ? overrides.format : formatFilter;
    const prac = overrides.practice !== undefined ? overrides.practice : practiceOnly;
    const courseId = overrides.course !== undefined ? overrides.course : activeDetailCourseId;
    const tab = overrides.tab !== undefined ? overrides.tab : activeDetailTab;
    const cmp = overrides.compare !== undefined ? overrides.compare : compareIds;

    if (uni && uni !== 'all') {
      const inst = instByCode.get(uni);
      sp.set('uni', inst ? inst.slug : uni);
    }
    if (major && major !== 'all') sp.set('major', major);
    if (q) sp.set('q', q);
    if (sort && sort !== 'popular') sp.set('sort', sort);
    if (scale && scale !== 'all') sp.set('scale', scale);
    if (format && format !== 'all') sp.set('format', format);
    if (prac) sp.set('practice', '1');
    if (courseId) {
      sp.set('course', courseId);
      if (tab && tab !== 'stats') sp.set('tab', tab);
    }
    if (Array.isArray(cmp) && cmp.length) {
      sp.set('compare', cmp.join(','));
    }

    const qs = sp.toString();
    return `${window.location.pathname}${qs ? `?${qs}` : ''}`;
  }

  function syncUrlState() {
    try {
      const next = buildCurrentShareUrl();
      if (next !== `${window.location.pathname}${window.location.search}`) {
        history.replaceState(null, '', next);
      }
    } catch {}
  }

  const OFFICIAL_INST_ALIASES = {
    '8241': '8241',
    bi: '8241',
    'bi oslo': '8241',
    'bi-oslo': '8241',
    'handelshøyskolen bi': '8241',
    'bi norwegian business school': '8241',
    'canvas.bi.no': '8241',
    'bi.instructure.com': '8241',
    'portal.bi.no': '8241',
    '1150': '1150',
    ntnu: '1150',
    'norges teknisk-naturvitenskapelige universitet': '1150',
    'ntnu.instructure.com': '1150',
    'canvas.ntnu.no': '1150',
    '1110': '1110',
    uio: '1110',
    'universitetet i oslo': '1110',
    'university of oslo': '1110',
    'uio.instructure.com': '1110',
    'canvas.uio.no': '1110',
    '1120': '1120',
    uib: '1120',
    'universitetet i bergen': '1120',
    'university of bergen': '1120',
    'mitt.uib.no': '1120',
    'uib.instructure.com': '1120',
    'canvas.uib.no': '1120',
    '1171': '1171',
    uia: '1171',
    'universitetet i agder': '1171',
    'university of agder': '1171',
    'uia.instructure.com': '1171',
    'canvas.uia.no': '1171',
    '1240': '1240',
    nhh: '1240',
    'norges handelshøyskole': '1240',
    'norwegian school of economics': '1240',
    'nhh.instructure.com': '1240',
    'canvas.nhh.no': '1240',
    '1175': '1175',
    oslomet: '1175',
    'oslomet – storbyuniversitetet': '1175',
    'oslomet - storbyuniversitetet': '1175',
    'oslo metropolitan university': '1175',
    'oslomet.instructure.com': '1175',
    'canvas.oslomet.no': '1175',
    '1130': '1130',
    uit: '1130',
    'uit norges arktiske universitet': '1130',
    'universitetet i tromsø': '1130',
    'uit.instructure.com': '1130',
    'canvas.uit.no': '1130',
    '1173': '1173',
    nmbu: '1173',
    'norges miljø- og biovitenskapelige universitet': '1173',
    'nmbu.instructure.com': '1173',
    'canvas.nmbu.no': '1173',
    '1160': '1160',
    uis: '1160',
    'universitetet i stavanger': '1160',
    'university of stavanger': '1160',
    'uis.instructure.com': '1160',
    'stavanger.instructure.com': '1160',
    'canvas.uis.no': '1160',
    '1176': '1176',
    usn: '1176',
    'universitetet i sørøst-norge': '1176',
    'university of south-eastern norway': '1176',
    'usn.instructure.com': '1176',
    'canvas.usn.no': '1176',
    '0238': '0238',
    '238': '0238',
    hvl: '0238',
    'høgskulen på vestlandet': '0238',
    'western norway university of applied sciences': '0238',
    'hvl.instructure.com': '0238',
    'canvas.hvl.no': '0238',
    '8253': '8253',
    kristiania: '8253',
    'høyskolen kristiania': '8253',
    'kristiania university college': '8253',
    'kristiania.instructure.com': '8253',
    'canvas.kristiania.no': '8253',
    '1174': '1174',
    nord: '1174',
    'nord universitet': '1174',
    'nord university': '1174',
    'nord.instructure.com': '1174',
    'canvas.nord.no': '1174',
    '1177': '1177',
    '0260': '1177',
    '0266': '1177',
    inn: '1177',
    'universitetet i innlandet': '1177',
    'høgskolen i innlandet': '1177',
    'inn.instructure.com': '1177',
    'canvas.inn.no': '1177',
    '0256': '0256',
    '256': '0256',
    'hiø': '0256',
    hiof: '0256',
    'høgskolen i østfold': '0256',
    'østfold university college': '0256',
    'hiof.instructure.com': '0256',
    'canvas.hiof.no': '0256',
    '8221': '8221',
    mf: '8221',
    'mf vitenskapelig høyskole': '8221',
    'mf.instructure.com': '8221',
    'canvas.mf.no': '8221',
    '8208': '8208',
    vid: '8208',
    'vid vitenskapelige høgskole': '8208',
    'vid.instructure.com': '8208',
    'canvas.vid.no': '8208',
    '1220': '1220',
    aho: '1220',
    'arkitektur- og designhøgskolen i oslo': '1220',
    'aho.instructure.com': '1220',
    'canvas.aho.no': '1220',
    '1260': '1260',
    nih: '1260',
    'norges idrettshøgskole': '1260',
    'nih.instructure.com': '1260',
    'canvas.nih.no': '1260',
    '6220': '6220',
    khio: '6220',
    'kunsthøgskolen i oslo': '6220',
    'khio.instructure.com': '6220',
    'canvas.khio.no': '6220',
  };

  const OFFICIAL_INST_LINK_BUILDERS = {
    '8241': (enc) => ({
      examUrl: 'https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/',
      examLabel: 'BI Portal · Tidligere eksamensoppgaver',
      syllabusUrl: `https://www.bi.no/finn/?q=${enc}`,
      syllabusLabel: 'BI emnebeskrivelse',
    }),
    '1150': (enc) => ({
      examUrl: `https://www.ntnu.no/studier/emner/${enc}`,
      examLabel: 'NTNU · Emneside & tidligere eksamener',
      syllabusUrl: `https://www.ntnu.no/studier/emner/${enc}#tab=omEmnet`,
      syllabusLabel: 'NTNU emnebeskrivelse',
    }),
    '1110': (enc, _encLower, code) => ({
      examUrl: `https://www.uio.no/?vrtx=searchuio&query=${enc}`,
      examLabel: 'UiO · Emneside & eksamensoppgaver',
      syllabusUrl: `https://www.uio.no/?vrtx=searchuio&query=${enc}`,
      syllabusLabel: 'UiO emnebeskrivelse',
      archiveUrl: `https://www.uio.no/?vrtx=searchuio&query=${encodeURIComponent(`${code} tidligere eksamensoppgaver`)}`,
      archiveLabel: 'UiO · Eksamensarkiv (uio.no/studier/emner)',
    }),
    '1120': (_enc, encLower) => ({
      examUrl: `https://www.uib.no/studier/emner/${encLower}`,
      examLabel: 'UiB · Emneside & eksamen',
      syllabusUrl: `https://www.uib.no/studier/emner/${encLower}`,
      syllabusLabel: 'UiB emnebeskrivelse',
    }),
    '1171': (_enc, encLower) => ({
      examUrl: `https://www.uia.no/studier/emner/2026/host/${encLower}.html`,
      examLabel: 'UiA · Emnebeskrivelse & eksamen',
      syllabusUrl: `https://www.uia.no/studier/emner/2026/host/${encLower}.html`,
      syllabusLabel: 'UiA emnebeskrivelse',
    }),
    '1240': (enc) => ({
      examUrl: `https://www.nhh.no/sok/?q=${enc}`,
      examLabel: 'NHH · Emneside & eksamen',
      syllabusUrl: `https://www.nhh.no/sok/?q=${enc}`,
      syllabusLabel: 'NHH emnesøk',
    }),
    '1175': (enc) => ({
      examUrl: `https://student.oslomet.no/studier/-/studieinfo/emne/${enc}`,
      examLabel: 'OsloMet · Emneplan & eksamen',
      syllabusUrl: `https://student.oslomet.no/studier/-/studieinfo/emne/${enc}`,
      syllabusLabel: 'OsloMet emneplan',
    }),
    '1130': (enc) => ({
      examUrl: `https://uit.no/utdanning/emner?p_searchstring=${enc}`,
      examLabel: 'UiT · Emnekatalog & eksamen',
      syllabusUrl: `https://uit.no/utdanning/emner?p_searchstring=${enc}`,
      syllabusLabel: 'UiT emnekatalog',
    }),
    '1173': (enc) => ({
      examUrl: `https://www.nmbu.no/emner/${enc}`,
      examLabel: 'NMBU · Emneside & eksamen',
      syllabusUrl: `https://www.nmbu.no/emner?search=${enc}`,
      syllabusLabel: 'NMBU emnekatalog',
    }),
    '1160': (enc) => ({
      examUrl: `https://www.uis.no/nb/emne-og-studiesok?q=${enc}`,
      examLabel: 'UiS · Emneside & eksamen',
      syllabusUrl: `https://www.uis.no/nb/emne-og-studiesok?q=${enc}`,
      syllabusLabel: 'UiS emne- og studiesøk',
    }),
    '1176': (enc) => ({
      examUrl: `https://www.usn.no/studier/studie-og-emneplaner/?q=${enc}`,
      examLabel: 'USN · Studie- og emneplaner',
      syllabusUrl: `https://www.usn.no/studier/studie-og-emneplaner/?q=${enc}`,
      syllabusLabel: 'USN emneplan',
    }),
    '0238': (enc) => ({
      examUrl: `https://www.hvl.no/studier/studietilbud/emne/${enc}/`,
      examLabel: 'HVL · Emneplan & eksamen',
      syllabusUrl: `https://www.hvl.no/studier/studietilbud/emne/?q=${enc}`,
      syllabusLabel: 'HVL emnesøk',
    }),
    '8253': (enc, encLower) => ({
      examUrl: `https://www.kristiania.no/studier/emnebeskrivelse/${encLower}/`,
      examLabel: 'Kristiania · Emnebeskrivelse & eksamen',
      syllabusUrl: `https://www.kristiania.no/sok/?q=${enc}`,
      syllabusLabel: 'Kristiania emnesøk',
    }),
    '1174': (enc, encLower) => ({
      examUrl: `https://www.nord.no/studier/emner/${encLower}`,
      examLabel: 'Nord · Emnebeskrivelse & eksamen',
      syllabusUrl: `https://www.nord.no/studier/emner?q=${enc}`,
      syllabusLabel: 'Nord emnekatalog',
    }),
    '1177': (enc) => ({
      examUrl: `https://www.inn.no/studier/emner/?q=${enc}`,
      examLabel: 'INN · Emnekatalog & eksamen',
      syllabusUrl: `https://www.inn.no/studier/emner/?q=${enc}`,
      syllabusLabel: 'INN emnebeskrivelse',
    }),
    '0256': (enc) => ({
      examUrl: `https://www.hiof.no/studier/emner/?q=${enc}`,
      examLabel: 'HiØ · Emnebeskrivelse & eksamen',
      syllabusUrl: `https://www.hiof.no/studier/emner/?q=${enc}`,
      syllabusLabel: 'HiØ emnekatalog',
    }),
    '8221': (enc) => ({
      examUrl: `https://www.mf.no/studier/emner?q=${enc}`,
      examLabel: 'MF · Emnebeskrivelse & eksamen',
      syllabusUrl: `https://www.mf.no/studier/emner?q=${enc}`,
      syllabusLabel: 'MF emnekatalog',
    }),
    '8208': (enc) => ({
      examUrl: `https://www.vid.no/studier/emner/?q=${enc}`,
      examLabel: 'VID · Emnebeskrivelse & eksamen',
      syllabusUrl: `https://www.vid.no/studier/emner/?q=${enc}`,
      syllabusLabel: 'VID emnekatalog',
    }),
    '1220': (enc) => ({
      examUrl: `https://www.aho.no/no/studier/emne?q=${enc}`,
      examLabel: 'AHO · Emnebeskrivelse & eksamen',
      syllabusUrl: `https://www.aho.no/no/studier/emne?q=${enc}`,
      syllabusLabel: 'AHO emnekatalog',
    }),
    '1260': (enc) => ({
      examUrl: `https://www.nih.no/studier/emner/?q=${enc}`,
      examLabel: 'NIH · Emnebeskrivelse & eksamen',
      syllabusUrl: `https://www.nih.no/studier/emner/?q=${enc}`,
      syllabusLabel: 'NIH emnekatalog',
    }),
    '6220': (enc) => ({
      examUrl: `https://khio.no/studier?q=${enc}`,
      examLabel: 'KHiO · Studier & emneplan',
      syllabusUrl: `https://khio.no/studier?q=${enc}`,
      syllabusLabel: 'KHiO emneoversikt',
    }),
  };

  function resolveOfficialInstKey(course) {
    const candidates = typeof course === 'string'
      ? [course]
      : [course?.inst, course?.school, course?.slug, course?.canvasOrigin, course?.origin];
    for (const raw of candidates) {
      const s = String(raw || '').trim();
      if (!s) continue;
      const low = s.toLowerCase();
      if (Object.hasOwn(OFFICIAL_INST_ALIASES, low)) return OFFICIAL_INST_ALIASES[low];
      if (/^https?:\/\//i.test(s)) {
        try {
          const host = new URL(s).hostname.toLowerCase();
          if (Object.hasOwn(OFFICIAL_INST_ALIASES, host)) return OFFICIAL_INST_ALIASES[host];
        } catch {}
      }
    }
    return '';
  }

  function getOfficialCourseLinks(course) {
    const code = String(course?.code || '').trim();
    const inst = resolveOfficialInstKey(course);
    if (!inst || !Object.hasOwn(OFFICIAL_INST_LINK_BUILDERS, inst)) return null;
    if (!code && inst !== '8241') return null;
    const enc = encodeURIComponent(code);
    const encLower = encodeURIComponent(code.toLowerCase());
    const base = OFFICIAL_INST_LINK_BUILDERS[inst](enc, encLower, code);
    const verifiedCourse = isSafeHttpsUrl(course?.courseUrl) ? course.courseUrl.trim() : '';
    const verifiedArchive = isSafeHttpsUrl(course?.examArchiveUrl) ? course.examArchiveUrl.trim() : '';
    const verifiedArchiveLabel = String(course?.examArchiveLabel || '').trim();
    if (!verifiedCourse && !verifiedArchive) return base;
    return {
      ...base,
      examUrl: verifiedArchive || verifiedCourse || base.examUrl,
      examLabel: verifiedArchive ? (verifiedArchiveLabel || base.examLabel) : base.examLabel,
      syllabusUrl: verifiedCourse || base.syllabusUrl,
      ...(verifiedArchive ? { archiveUrl: verifiedArchive, archiveLabel: verifiedArchiveLabel || base.archiveLabel || 'Tidligere eksamensoppgaver' } : {}),
      verifiedDirect: true,
    };
  }

  function isSafeHttpsUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return false;
    try {
      const u = new URL(raw.trim());
      return u.protocol === 'https:' && !u.username && !u.password;
    } catch {
      return false;
    }
  }

  function isSafeRelativeOrHttps(raw) {
    if (typeof raw !== 'string') return false;
    const s = raw.trim();
    if (!s || /[\r\n\0]/.test(s)) return false;
    if (s.startsWith('./') || (s.startsWith('/') && !s.startsWith('//') && !s.startsWith('/\\'))) {
      return true;
    }
    return isSafeHttpsUrl(s);
  }

  function isSafeBiPortalUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return false;
    try {
      const u = new URL(raw.trim());
      if (u.protocol !== 'https:' || u.username || u.password) return false;
      const h = u.hostname.toLowerCase();
      return h === 'portal.bi.no' || h === 'bi.no' || h === 'www.bi.no' || h === 'canvas.bi.no' || h.endsWith('.bi.no');
    } catch { return false; }
  }

  function getSyncedPortalExamLinks(courseCode) {
    try {
      const ws = JSON.parse(localStorage.getItem('study-os-web-state-v1') || 'null');
      const links = Array.isArray(ws?.portalSnapshot?.pastExamLinks) ? ws.portalSnapshot.pastExamLinks : [];
      const target = normCode(courseCode);
      if (!target) return [];
      return links
        .filter((lk) => lk && typeof lk === 'object' && normCode(lk.courseCode) === target && isSafeBiPortalUrl(lk.url))
        .slice(0, 6);
    } catch {
      return [];
    }
  }

  function getOrCreateAnonSeed() {
    try {
      const existing = localStorage.getItem(ANON_SEED_KEY);
      if (existing && /^[A-Za-z0-9_-]{16,96}$/.test(existing)) return existing;
      const bytes = new Uint8Array(24);
      crypto.getRandomValues(bytes);
      const seed = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(ANON_SEED_KEY, seed);
      return seed;
    } catch {
      return `ephem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
    }
  }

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
    return /^soc1_[0-9a-f]{64}$/.test(tok) ? tok : '';
  }

  function getLocalGradeRecord(course) {
    try {
      const all = JSON.parse(localStorage.getItem(MY_GRADES_KEY) || '{}');
      const rec = all[`${course.inst}:${normCode(course.code)}`] || null;
      return rec && !rec.deleted ? rec : null;
    } catch {
      return null;
    }
  }

  function saveLocalGradeRecord(course, rec) {
    try {
      const all = JSON.parse(localStorage.getItem(MY_GRADES_KEY) || '{}');
      all[`${course.inst}:${normCode(course.code)}`] = rec;
      localStorage.setItem(MY_GRADES_KEY, JSON.stringify(all));
    } catch {}
  }

  function computeOfficialPercentile(course, grade) {
    const g = String(grade || '').toUpperCase();
    if (course.scale === 'A-F' && Array.isArray(course.dist) && course.dist.length === 6) {
      const idx = GRADE_LABELS.indexOf(g);
      if (idx < 0) return null;
      const total = course.dist.reduce((a, b) => a + b, 0);
      if (total <= 0) return null;
      const strictlyBetter = course.dist.slice(0, idx).reduce((a, b) => a + b, 0);
      const same = course.dist[idx];
      const strictlyWorse = course.dist.slice(idx + 1).reduce((a, b) => a + b, 0);
      const topPct = Math.max(1, Math.min(100, Math.round(((strictlyBetter + same * 0.5) / total) * 100)));
      const beatPct = Math.max(0, Math.min(99, Math.round((strictlyWorse / total) * 100)));
      const samePct = Math.round((same / total) * 100);
      return {
        total,
        topPct,
        beatPct,
        samePct,
        grade: g,
        headline: g === 'F'
          ? `Stryk (F) utgjorde ${samePct}% av kandidatene i ${course.code} (HK-dir DBH).`
          : `Karakter ${g} plasserer deg i topp ${topPct}% i ${course.code} — bedre enn ${beatPct}% av ${fmtInt(total)} kandidater.`,
        detail: `${samePct}% fikk også ${g}. Offisielt snitt: ${course.grade}${course.avg != null ? ` (${Number(course.avg).toFixed(2)})` : ''}, stryk ${Number(course.failPct || 0).toFixed(1)}%.`,
      };
    }
    const pass = course.dist?.[0] || 0;
    const fail = course.dist?.[1] || 0;
    const total = pass + fail;
    if (total <= 0) return null;
    const passPct = Math.round((pass / total) * 100);
    return {
      total,
      topPct: g === 'PASS' ? Math.max(1, Math.round(passPct / 2)) : 100,
      beatPct: g === 'PASS' ? (100 - passPct) : 0,
      samePct: g === 'PASS' ? passPct : (100 - passPct),
      grade: g,
      headline: g === 'PASS'
        ? `Bestått! ${passPct}% av ${fmtInt(total)} kandidater bestod ${course.code}.`
        : `Ikke bestått — ${100 - passPct}% strøk i ${course.code} (${fmtInt(total)} kandidater).`,
      detail: 'Offisiell HK-dir DBH-statistikk for bestått/ikke bestått.',
    };
  }

  function getCourseTrendSummary(course) {
    const raw = Array.isArray(course?.hist) ? course.hist : [];
    const sorted = raw
      .filter((row) => Array.isArray(row) && row.length >= 4 && Number.isFinite(Number(row[0])))
      .map(([yr, avg, fail, tot]) => ({
        yr: Number(yr),
        avg: avg != null && Number.isFinite(Number(avg)) ? Number(avg) : null,
        fail: Number.isFinite(Number(fail)) ? Number(fail) : 0,
        tot: Number.isFinite(Number(tot)) ? Number(tot) : 0,
      }))
      .sort((a, b) => a.yr - b.yr);

    const avgPts = sorted.filter((p) => p.avg !== null);
    if (course?.scale === 'A-F' && avgPts.length >= 2) {
      const first = avgPts[0];
      const last = avgPts[avgPts.length - 1];
      return {
        mode: 'af',
        rows: sorted,
        points: avgPts,
        delta: last.avg - first.avg,
        earliestYr: first.yr,
        latestYr: last.yr,
      };
    }
    if (sorted.length >= 2) {
      const pts = sorted.map((p) => ({ ...p, passPct: Math.max(0, Math.min(100, 100 - p.fail)) }));
      const first = pts[0];
      const last = pts[pts.length - 1];
      return {
        mode: 'pass',
        rows: sorted,
        points: pts,
        delta: last.passPct - first.passPct,
        earliestYr: first.yr,
        latestYr: last.yr,
      };
    }
    return { mode: course?.scale === 'A-F' ? 'af' : 'pass', rows: sorted, points: [], delta: null, earliestYr: null, latestYr: null };
  }

  function buildSparklineHtml(course) {
    const trend = getCourseTrendSummary(course);
    if (!trend.points.length || trend.points.length < 2) return '';
    const w = 56;
    const h = 18;
    const padX = 3;
    const padY = 3;
    const vals = trend.points.map((p) => (trend.mode === 'af' ? p.avg : p.passPct));
    const minV = trend.mode === 'af' ? Math.max(0, Math.min(...vals) - 0.35) : Math.max(0, Math.min(...vals) - 8);
    const maxV = trend.mode === 'af' ? Math.min(5, Math.max(...vals) + 0.35) : Math.min(100, Math.max(...vals) + 5);
    const spanV = Math.max(0.25, maxV - minV);
    const stepX = (w - padX * 2) / Math.max(1, vals.length - 1);

    const coords = vals.map((v, i) => {
      const x = +(padX + i * stepX).toFixed(1);
      const y = +(padY + (1 - (v - minV) / spanV) * (h - padY * 2)).toFixed(1);
      return [x, y];
    });
    const polyPts = coords.map(([x, y]) => `${x},${y}`).join(' ');
    const lastPt = coords[coords.length - 1];

    const delta = trend.delta;
    const isUp = trend.mode === 'af' ? delta >= 0.08 : delta >= 0.5;
    const isDown = trend.mode === 'af' ? delta <= -0.08 : delta <= -0.5;
    const stroke = isUp ? '#10b981' : isDown ? '#ef4444' : '#64748b';
    const cls = isUp ? 'is-up' : isDown ? 'is-down' : 'is-flat';
    const deltaLabel = trend.mode === 'af'
      ? `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}`
      : `${delta >= 0 ? '+' : ''}${delta.toFixed(0)}%`;
    const tip = trend.mode === 'af'
      ? `Snittutvikling ${trend.earliestYr}→${trend.latestYr}: ${delta >= 0 ? '+' : ''}${delta.toFixed(2)} karakterpoeng`
      : `Bestått-utvikling ${trend.earliestYr}→${trend.latestYr}: ${delta >= 0 ? '+' : ''}${delta.toFixed(1)} prosentpoeng`;

    return `<div class="eb-spark-row" title="${esc(tip)}">
      <svg class="eb-sparkline" width="56" height="18" viewBox="0 0 56 18" aria-hidden="true">
        <polyline fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="${polyPts}" />
        <circle cx="${lastPt[0]}" cy="${lastPt[1]}" r="2.3" fill="${stroke}" />
      </svg>
      <span class="eb-delta ${cls}">${esc(deltaLabel)}</span>
    </div>`;
  }

  function buildHistogramHtml(course, customDist = null) {
    if (customDist && !Array.isArray(customDist)) {
      if ('A' in customDist) {
        const vals = GRADE_LABELS.map((l) => Number(customDist[l] || 0));
        const total = Math.max(1, vals.reduce((a, b) => a + b, 0));
        const maxVal = Math.max(1, ...vals);
        return `<div class="eb-hist" aria-label="Karakterfordeling A til F">
          ${vals.map((cnt, i) => {
            const pct = Math.round((cnt / total) * 100);
            const h = Math.max(2, Math.round((cnt / maxVal) * 28));
            const gCls = `grade-${GRADE_LABELS[i].toLowerCase()}`;
            return `<div class="eb-bar-col" title="${GRADE_LABELS[i]}: ${cnt} (${pct}%)">
              <div class="eb-bar-track"><div class="eb-bar ${gCls}" style="height:${h}px"></div></div>
              <span class="eb-bar-lbl">${GRADE_LABELS[i]}</span>
            </div>`;
          }).join('')}
        </div>`;
      }
      const pass = Number(customDist.PASS || 0);
      const fail = Number(customDist.FAIL || 0);
      const tot = Math.max(1, pass + fail);
      return `<div class="eb-hist" aria-label="Bestått og ikke bestått">
        <div class="eb-bar-col" title="Bestått: ${pass} (${Math.round((pass / tot) * 100)}%)">
          <div class="eb-bar-track"><div class="eb-bar grade-pass" style="height:${Math.max(2, Math.round((pass / tot) * 28))}px"></div></div>
          <span class="eb-bar-lbl">B</span>
        </div>
        <div class="eb-bar-col" title="Ikke bestått: ${fail} (${Math.round((fail / tot) * 100)}%)">
          <div class="eb-bar-track"><div class="eb-bar grade-fail" style="height:${Math.max(2, Math.round((fail / tot) * 28))}px"></div></div>
          <span class="eb-bar-lbl">IB</span>
        </div>
      </div>`;
    }

    if (course.scale === 'A-F' && Array.isArray(course.dist) && course.dist.length === 6) {
      const total = Math.max(1, course.dist.reduce((a, b) => a + b, 0));
      const maxVal = Math.max(1, ...course.dist);
      return `<div class="eb-hist" aria-label="Karakterfordeling A til F">
        ${course.dist.map((cnt, i) => {
          const pct = Math.round((cnt / total) * 100);
          const h = Math.max(2, Math.round((cnt / maxVal) * 28));
          const gCls = `grade-${GRADE_LABELS[i].toLowerCase()}`;
          return `<div class="eb-bar-col" title="${GRADE_LABELS[i]}: ${cnt} (${pct}%)">
            <div class="eb-bar-track"><div class="eb-bar ${gCls}" style="height:${h}px"></div></div>
            <span class="eb-bar-lbl">${GRADE_LABELS[i]}</span>
          </div>`;
        }).join('')}
      </div>`;
    }
    const pass = course.dist?.[0] || 0;
    const fail = course.dist?.[1] || 0;
    const tot = Math.max(1, pass + fail);
    const passH = Math.max(2, Math.round((pass / tot) * 28));
    const failH = Math.max(2, Math.round((fail / tot) * 28));
    return `<div class="eb-hist" aria-label="Bestått og ikke bestått">
      <div class="eb-bar-col" title="Bestått: ${pass} (${Math.round((pass / tot) * 100)}%)">
        <div class="eb-bar-track"><div class="eb-bar grade-pass" style="height:${passH}px"></div></div>
        <span class="eb-bar-lbl">B</span>
      </div>
      <div class="eb-bar-col" title="Ikke bestått: ${fail} (${Math.round((fail / tot) * 100)}%)">
        <div class="eb-bar-track"><div class="eb-bar grade-fail" style="height:${failH}px"></div></div>
        <span class="eb-bar-lbl">IB</span>
      </div>
    </div>`;
  }

  function getDistStats(course) {
    if (course.scale === 'A-F' && Array.isArray(course.dist) && course.dist.length === 6) {
      const vals = course.dist.map((n) => Number(n || 0));
      const total = vals.reduce((a, b) => a + b, 0);
      const abPct = total > 0 ? ((vals[0] + vals[1]) / total) * 100 : 0;
      const aPct = total > 0 ? (vals[0] / total) * 100 : 0;
      const bPct = total > 0 ? (vals[1] / total) * 100 : 0;
      let modeIdx = 0;
      for (let i = 1; i < 6; i++) {
        if (vals[i] > vals[modeIdx]) modeIdx = i;
      }
      const modePct = total > 0 ? (vals[modeIdx] / total) * 100 : 0;
      const failCount = vals[5];
      return {
        isAf: true,
        total,
        abPct,
        aPct,
        bPct,
        passPct: total > 0 ? ((total - failCount) / total) * 100 : 100,
        modeLabel: GRADE_LABELS[modeIdx],
        modePct,
        failCount,
      };
    }
    const pass = Number(course.dist?.[0] || 0);
    const fail = Number(course.dist?.[1] || 0);
    const total = pass + fail;
    const passPct = total > 0 ? (pass / total) * 100 : Math.max(0, 100 - Number(course.failPct || 0));
    return {
      isAf: false,
      total: total || Number(course.total || 0),
      abPct: passPct,
      aPct: passPct,
      bPct: 0,
      passPct,
      modeLabel: pass >= fail ? 'Bestått' : 'IB',
      modePct: total > 0 ? (Math.max(pass, fail) / total) * 100 : passPct,
      failCount: fail,
    };
  }

  function renderCard(c) {
    const hasPractice = Boolean(c.practice);
    const pensumList = Array.isArray(c.pensum) ? c.pensum.filter((b) => b && (b.title || b.isbn)) : [];
    const pensumCount = pensumList.length;
    const primaryPensum = pensumCount ? pensumList[0] : null;
    const hasFreeOer = pensumList.some((b) => isSafeHttpsUrl(b?.freeOerUrl));
    const diffStatus = String(c.pensumMeta?.diffStatus || '').trim();
    const diffChipHtml = diffStatus === 'unchanged'
      ? '<span class="eb-pensum-diff-chip is-unchanged">Samme som i fjor</span>'
      : diffStatus === 'updated'
        ? '<span class="eb-pensum-diff-chip is-updated">Oppdatert pensum</span>'
        : '';
    const pensumPreviewHtml = pensumCount
      ? `<p class="eb-pensum-hint"><span class="eb-pensum-count">${ebIcon('book', 13)} ${fmtInt(pensumCount)} ${pensumCount === 1 ? 'pensumbok' : 'pensumbøker'}</span>${primaryPensum?.title ? ` <span class="eb-pensum-title-preview">· <strong>${esc(primaryPensum.title)}</strong></span>` : ''}${hasFreeOer ? '<span class="eb-free-tag">0 kr Open Access</span>' : ''}${diffChipHtml}</p>`
      : '';
    const highFail = Number(c.failPct || 0) >= 15;
    const avgTxt = c.avg != null ? `Snitt ${c.grade} (${Number(c.avg).toFixed(2)})` : c.grade;
    const live = liveSummary[`${c.inst}:${normCode(c.code)}`] || null;
    const mySaved = getLocalGradeRecord(c);
    const isCompared = compareIds.includes(c.id);
    const gCls = gradeCssClass(c.grade);
    const metaParts = [
      c.credits ? `${c.credits} stp` : '',
      c.sem || '',
      c.scale || '',
      c.dept || '',
    ].filter(Boolean);

    const ratingChips = [];
    if (live?.difficulty != null) ratingChips.push(`<span class="eb-rating-chip">Nivå <strong>${Number(live.difficulty).toFixed(1)}/5</strong></span>`);
    if (live?.workload != null) ratingChips.push(`<span class="eb-rating-chip">Arbeidsmengde <strong>${Number(live.workload).toFixed(1)}/5</strong></span>`);
    if (live?.relevance != null) ratingChips.push(`<span class="eb-rating-chip">Relevans <strong>${Number(live.relevance).toFixed(1)}/5</strong></span>`);
    if (live?.totalReports) ratingChips.push(`<span class="eb-rating-chip">${fmtInt(live.totalReports)} anonyme svar</span>`);
    if (mySaved?.grade) {
      const savedLbl = mySaved.grade === 'PASS' ? 'Bestått' : mySaved.grade === 'FAIL' ? 'IB' : mySaved.grade;
      ratingChips.push(`<span class="eb-rating-chip eb-my-grade-chip">Din: <strong>${esc(savedLbl)}</strong></span>`);
    }

    const officialLinks = getOfficialCourseLinks(c);
    const safeAppUrl = isSafeRelativeOrHttps(c.practice?.appUrl) ? c.practice.appUrl.trim() : './?view=course';
    const practiceBtn = hasPractice
      ? `<a class="primary-btn" href="${esc(safeAppUrl)}" rel="nofollow">Øv gratis (${fmtInt(c.practice.questions)}) →</a>`
      : `<a class="ghost-btn" href="./?view=course" rel="nofollow">Synk via Canvas →</a>`;

    const sparkHtml = buildSparklineHtml(c);
    const examFmt = getEffectiveExamFormat(c);
    const examFmtPillHtml = buildExamFormatPillHtml(examFmt);

    return `<article class="eb-card${isCompared ? ' is-compared' : ''}" data-course-id="${esc(c.id)}">
      <div class="eb-card-main">
        <div class="eb-card-badges">
          <span class="eb-code-pill">${esc(c.code)}</span>
          <span class="eb-uni-pill">${esc(c.school)}</span>
          ${examFmtPillHtml}
          ${hasPractice ? `<span class="eb-practice-badge">${ebIcon('star', 12)} Study-OS Øvingsbank</span>` : ''}
          ${hasPractice ? `<span class="eb-uni-pill" title="Bygget på offisiell emnebeskrivelse, Canvas-moduler og HK-dir DBH">✓ Emnebeskrivelse &amp; DBH</span>` : ''}
        </div>
        <h2 class="eb-title"><button type="button" class="eb-title-btn" data-open-detail="${esc(c.id)}">${esc(c.name)}</button></h2>
        <p class="eb-sub">${esc(metaParts.join(' · '))}${officialLinks ? ` · <a href="${esc(officialLinks.examUrl)}" target="_blank" rel="noopener" class="eb-inline-link">Offisiell eksamen ↗</a>` : ''}</p>
        ${pensumPreviewHtml}
        ${ratingChips.length ? `<div class="eb-ratings-row">${ratingChips.join('')}</div>` : ''}
      </div>
      <button type="button" class="eb-stats-btn" data-open-detail="${esc(c.id)}" title="Åpne karakterfordeling, 5-års trend og studenttall">
        ${buildHistogramHtml(c)}
        <div class="eb-grade-summary">
          <div class="eb-grade-top">
            <span class="eb-grade-letter eb-grade-badge ${gCls}" title="${esc(avgTxt)}">${esc(c.grade)}</span>
            ${c.avg != null ? `<span class="eb-grade-num">${Number(c.avg).toFixed(2)}</span>` : ''}
          </div>
          ${sparkHtml}
          <span class="eb-fail-pct${highFail ? ' is-high' : ''}">Stryk ${Number(c.failPct || 0).toFixed(1)}%</span>
          <span class="eb-cand-cnt">${fmtInt(c.total)} kand.</span>
        </div>
      </button>
      <div class="eb-actions">
        ${practiceBtn}
        <button type="button" class="ghost-btn" data-open-detail="${esc(c.id)}">Detaljer &amp; trend</button>
        <div class="eb-actions-sub">
          <button type="button" class="ghost-btn eb-compare-toggle${isCompared ? ' active' : ''}" data-toggle-compare="${esc(c.id)}" aria-pressed="${isCompared ? 'true' : 'false'}">${isCompared ? '✓ Valgt' : '+ Sammenlign'}</button>
          <button type="button" class="ghost-btn" data-open-pensum="${esc(c.id)}">Pensum</button>
        </div>
      </div>
    </article>`;
  }

  function matchesExamFormatFilter(course, filterVal) {
    if (!filterVal || filterVal === 'all') return true;
    const fmt = getEffectiveExamFormat(course);
    if (!fmt) return false;
    const pt = String(fmt.primaryType || '').toLowerCase();
    const parts = Array.isArray(fmt.parts) ? fmt.parts : [];
    if (filterVal === 'home') {
      return Boolean(fmt.isHomeExam || pt === 'home' || (Number.isFinite(fmt.homeExamPct) && fmt.homeExamPct > 0) || parts.some((p) => p?.type === 'home'));
    }
    if (filterVal === 'school') {
      return pt === 'school' || parts.some((p) => p?.type === 'school');
    }
    if (filterVal === 'portfolio') {
      return pt === 'portfolio' || pt === 'assignment' || parts.some((p) => p?.type === 'portfolio' || p?.type === 'assignment');
    }
    if (filterVal === 'oral') {
      return pt === 'oral' || parts.some((p) => p?.type === 'oral');
    }
    if (filterVal === 'mixed') {
      return pt === 'mixed' || parts.length >= 2;
    }
    return true;
  }

  function getFiltered() {
    if (!payload) return [];
    const q = query.trim().toLowerCase();
    let list = payload.courses.filter((c) => {
      if (selectedUni !== 'all' && c.inst !== selectedUni) return false;
      if (selectedMajor !== 'all' && c._major !== selectedMajor) return false;
      if (scaleFilter !== 'all' && c.scale !== scaleFilter) return false;
      if (formatFilter !== 'all' && !matchesExamFormatFilter(c, formatFilter)) return false;
      if (practiceOnly && !c.practice) return false;
      if (q) {
        const hay = c._haystack || '';
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list = [...list];
    if (sortBy === 'fail_desc') {
      list.sort((a, b) => (Number(b.failPct || 0) - Number(a.failPct || 0)) || (b.total - a.total));
    } else if (sortBy === 'hardest') {
      list.sort((a, b) => ((a.avg ?? 9) - (b.avg ?? 9)) || (Number(b.failPct || 0) - Number(a.failPct || 0)));
    } else if (sortBy === 'easiest') {
      list.sort((a, b) => ((b.avg ?? -1) - (a.avg ?? -1)) || (Number(a.failPct || 0) - Number(b.failPct || 0)));
    } else if (sortBy === 'practice_first') {
      list.sort((a, b) => ((b.practice ? 1 : 0) - (a.practice ? 1 : 0)) || (b.total - a.total));
    } else if (sortBy === 'most_rated') {
      list.sort((a, b) => {
        const ra = liveSummary[`${a.inst}:${normCode(a.code)}`]?.totalReports || 0;
        const rb = liveSummary[`${b.inst}:${normCode(b.code)}`]?.totalReports || 0;
        return (rb - ra) || ((b.practice ? 1 : 0) - (a.practice ? 1 : 0)) || (b.total - a.total);
      });
    } else if (sortBy === 'alpha') {
      list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'nb') || String(a.code || '').localeCompare(String(b.code || ''), 'nb'));
    } else {
      list.sort((a, b) => (b.total - a.total) || String(a.code || '').localeCompare(String(b.code || ''), 'nb'));
    }
    return list;
  }

  function hasActiveFilters() {
    return selectedUni !== 'all'
      || selectedMajor !== 'all'
      || scaleFilter !== 'all'
      || formatFilter !== 'all'
      || practiceOnly
      || query.trim() !== '';
  }

  function resetAllFilters() {
    selectedUni = 'all';
    selectedMajor = 'all';
    scaleFilter = 'all';
    formatFilter = 'all';
    practiceOnly = false;
    query = '';
    shownLimit = PAGE_SIZE;

    const searchEl = document.getElementById('eb-search');
    const scaleEl = document.getElementById('eb-scale');
    const formatEl = document.getElementById('eb-format');
    const clearBtn = document.getElementById('eb-search-clear');
    if (searchEl) searchEl.value = '';
    if (scaleEl) scaleEl.value = 'all';
    if (formatEl) formatEl.value = 'all';
    if (clearBtn) clearBtn.hidden = true;
    closeAutocomplete();

    renderUniPills();
    renderMajorPills();
    renderList();
    syncUrlState();
  }

  function renderSummaryStrip(matches) {
    const stripEl = document.getElementById('eb-summary-strip');
    if (!stripEl) return;

    let totalCands = 0;
    let weightedFailSum = 0;
    let afCands = 0;
    let weightedAvgSum = 0;

    for (const c of matches) {
      const tot = Number(c.total || 0);
      totalCands += tot;
      weightedFailSum += Number(c.failPct || 0) * tot;
      if (c.scale === 'A-F' && c.avg != null && Number.isFinite(Number(c.avg))) {
        afCands += tot;
        weightedAvgSum += Number(c.avg) * tot;
      }
    }

    const avgGradeVal = afCands > 0 ? weightedAvgSum / afCands : null;
    const avgGradeLetter = avgGradeVal != null ? letterFromAvg(avgGradeVal) : '—';
    const avgFailPct = totalCands > 0 ? weightedFailSum / totalCands : 0;
    const gCls = avgGradeVal != null ? gradeCssClass(avgGradeLetter) : '';

    stripEl.innerHTML = `
      <div class="eb-summary-metrics">
        <span class="eb-sum-item"><strong>${fmtInt(matches.length)}</strong> emner</span>
        <span class="eb-sum-sep" aria-hidden="true">·</span>
        <span class="eb-sum-item">Snitt ${avgGradeVal != null ? `<span class="eb-sum-grade ${gCls}">${esc(avgGradeLetter)}</span> <strong>${avgGradeVal.toFixed(2)}</strong>` : '<strong>B/IB</strong>'}</span>
        <span class="eb-sum-sep" aria-hidden="true">·</span>
        <span class="eb-sum-item">Snitt stryk <strong>${avgFailPct.toFixed(1)}%</strong></span>
        <span class="eb-sum-sep" aria-hidden="true">·</span>
        <span class="eb-sum-item"><strong>${fmtInt(totalCands)}</strong> kandidater</span>
      </div>
      ${hasActiveFilters() ? '<button type="button" class="eb-reset-btn" id="eb-reset-filters">Nullstill filter</button>' : ''}
    `;

    stripEl.querySelector('#eb-reset-filters')?.addEventListener('click', resetAllFilters);
  }

  function renderList() {
    const listEl = document.getElementById('eb-list');
    const countEl = document.getElementById('eb-match-count');
    const moreBtn = document.getElementById('eb-load-more');
    if (!listEl || !payload) return;

    const matches = getFiltered();
    renderSummaryStrip(matches);

    const yrs = payload.years || ['2021', '2025'];
    if (countEl) {
      countEl.textContent = `Viser ${fmtInt(Math.min(shownLimit, matches.length))} av ${fmtInt(matches.length)} emner · Offisielle HK-dir DBH-tall (${yrs[0]}–${yrs[yrs.length - 1]})`;
    }
    if (!matches.length) {
      listEl.innerHTML = `<div class="panel seo-card eb-empty-state">
        <p class="muted" style="margin:0">Ingen emner matchet søket eller valgte filtre. Prøv en annen emnekode, nullstill filtrene — eller koble til <a href="./?view=course" rel="nofollow">Study-OS Canvas Sync</a> for å synke ditt eget emne.</p>
        ${hasActiveFilters() ? '<div><button type="button" class="ghost-btn" id="eb-empty-reset">Nullstill alle filter</button></div>' : ''}
      </div>`;
      listEl.querySelector('#eb-empty-reset')?.addEventListener('click', resetAllFilters);
      if (moreBtn) moreBtn.hidden = true;
      return;
    }

    listEl.innerHTML = matches.slice(0, shownLimit).map(renderCard).join('');
    if (moreBtn) {
      moreBtn.hidden = matches.length <= shownLimit;
      moreBtn.textContent = `Vis flere emner (${fmtInt(matches.length - shownLimit)} igjen)`;
    }

    listEl.querySelectorAll('[data-open-detail]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const course = courseById.get(btn.dataset.openDetail);
        if (course) openCourseDetail(course, 'stats');
      });
    });
    listEl.querySelectorAll('[data-open-pensum]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const course = courseById.get(btn.dataset.openPensum);
        if (course) openCourseDetail(course, 'pensum');
      });
    });
    listEl.querySelectorAll('[data-toggle-compare]').forEach((btn) => {
      btn.addEventListener('click', () => {
        toggleCompareCourse(btn.dataset.toggleCompare);
      });
    });
  }

  /* =========================================================================
   * Instant Search Autocomplete (#eb-autocomplete)
   * ========================================================================= */
  function getAutocompleteMatches(rawQ) {
    if (!payload) return [];
    const q = rawQ.trim().toLowerCase();
    if (!q) return [];
    const qNorm = normCode(rawQ);

    const scoreCourse = (c) => {
      const cn = c._codeNorm;
      const nameL = c._nameLower;
      if (cn === qNorm) return 100;
      if (cn.startsWith(qNorm)) return 85;
      if (cn.includes(qNorm)) return 70;
      if (nameL.startsWith(q)) return 60;
      if (nameL.includes(q)) return 45;
      if (c._haystack.includes(q)) return 25;
      return 0;
    };

    const pool = selectedUni !== 'all'
      ? payload.courses.filter((c) => c.inst === selectedUni)
      : payload.courses;

    let scored = [];
    for (const c of pool) {
      const s = scoreCourse(c);
      if (s > 0) scored.push({ c, s });
    }
    if (!scored.length && selectedUni !== 'all') {
      for (const c of payload.courses) {
        const s = scoreCourse(c);
        if (s > 0) scored.push({ c, s });
      }
    }
    scored.sort((a, b) => (b.s - a.s) || (b.c.total - a.c.total));
    return scored.slice(0, 6).map((x) => x.c);
  }

  function closeAutocomplete() {
    const acEl = document.getElementById('eb-autocomplete');
    const searchEl = document.getElementById('eb-search');
    acActiveIndex = -1;
    acCurrentMatches = [];
    if (acEl) {
      acEl.hidden = true;
      acEl.innerHTML = '';
    }
    if (searchEl) {
      searchEl.setAttribute('aria-expanded', 'false');
      searchEl.removeAttribute('aria-activedescendant');
    }
  }

  function renderAutocomplete(rawQ) {
    const acEl = document.getElementById('eb-autocomplete');
    const searchEl = document.getElementById('eb-search');
    if (!acEl || !searchEl) return;

    const hits = getAutocompleteMatches(rawQ);
    acCurrentMatches = hits;
    acActiveIndex = -1;
    searchEl.removeAttribute('aria-activedescendant');
    if (!hits.length) {
      closeAutocomplete();
      return;
    }

    acEl.innerHTML = hits.map((c, idx) => {
      const gCls = gradeCssClass(c.grade);
      const gradeTxt = c.scale === 'A-F' ? `Snitt ${c.grade}` : c.grade;
      return `<button type="button" id="eb-ac-opt-${idx}" class="eb-ac-item" role="option" aria-selected="false" data-ac-idx="${idx}" data-ac-id="${esc(c.id)}">
        <div class="eb-ac-left">
          <div class="eb-ac-top">
            <span class="eb-code-pill">${esc(c.code)}</span>
            <span class="eb-uni-pill">${esc(c.school)}</span>
          </div>
          <span class="eb-ac-name">${esc(c.name)}</span>
        </div>
        <div class="eb-ac-right">
          <span class="eb-ac-grade ${gCls}">${esc(gradeTxt)}</span>
          <span class="eb-ac-fail">Stryk ${Number(c.failPct || 0).toFixed(0)}%</span>
        </div>
      </button>`;
    }).join('');
    acEl.hidden = false;
    searchEl.setAttribute('aria-expanded', 'true');

    acEl.querySelectorAll('[data-ac-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const course = courseById.get(btn.dataset.acId);
        closeAutocomplete();
        if (course) openCourseDetail(course, 'stats');
      });
    });
  }

  function moveAutocompleteSelection(delta) {
    const acEl = document.getElementById('eb-autocomplete');
    const searchEl = document.getElementById('eb-search');
    if (!acEl || acEl.hidden || !acCurrentMatches.length) return;
    acActiveIndex = (acActiveIndex + delta + acCurrentMatches.length) % acCurrentMatches.length;
    let activeId = '';
    acEl.querySelectorAll('.eb-ac-item').forEach((item, idx) => {
      const active = idx === acActiveIndex;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) {
        activeId = item.id || '';
        item.scrollIntoView?.({ block: 'nearest' });
      }
    });
    if (searchEl) {
      if (activeId) searchEl.setAttribute('aria-activedescendant', activeId);
      else searchEl.removeAttribute('aria-activedescendant');
    }
  }

  /* =========================================================================
   * Interactive SVG Charts (Distribution Bar Chart & 5-Year Dual-Metric Trend)
   * ========================================================================= */
  function buildDistributionSvgChart(course, myGrade = '', distOverride = null, chartId = 'main') {
    let items = [];
    let isAf = course.scale === 'A-F';

    if (distOverride && !Array.isArray(distOverride)) {
      if ('A' in distOverride) {
        isAf = true;
        items = GRADE_LABELS.map((lbl) => ({
          key: lbl,
          label: lbl,
          count: Number(distOverride[lbl] || 0),
          color: GRADE_COLORS[lbl],
        }));
      } else {
        isAf = false;
        items = [
          { key: 'PASS', label: 'Bestått', count: Number(distOverride.PASS || 0), color: GRADE_COLORS.PASS },
          { key: 'FAIL', label: 'Ikke bestått', count: Number(distOverride.FAIL || 0), color: GRADE_COLORS.FAIL },
        ];
      }
    } else if (isAf && Array.isArray(course.dist) && course.dist.length === 6) {
      items = GRADE_LABELS.map((lbl, i) => ({
        key: lbl,
        label: lbl,
        count: Number(course.dist[i] || 0),
        color: GRADE_COLORS[lbl],
      }));
    } else {
      isAf = false;
      items = [
        { key: 'PASS', label: 'Bestått', count: Number(course.dist?.[0] || 0), color: GRADE_COLORS.PASS },
        { key: 'FAIL', label: 'Ikke bestått', count: Number(course.dist?.[1] || 0), color: GRADE_COLORS.FAIL },
      ];
    }

    const total = items.reduce((s, it) => s + it.count, 0);
    if (total <= 0) {
      return '<p class="muted" style="margin:0;font-size:13px">Ingen karakterfordeling tilgjengelig for dette emnet.</p>';
    }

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
    const H = 220;
    const padL = 44;
    const padR = 18;
    const padT = 42;
    const padB = 44;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const baseY = padT + plotH;

    const myNorm = String(myGrade || '').toUpperCase();
    let defaultActive = 0;
    if (myNorm) {
      const myIdx = enriched.findIndex((it) => it.key === myNorm);
      if (myIdx >= 0) defaultActive = myIdx;
    } else {
      for (let i = 1; i < enriched.length; i++) {
        if (enriched[i].count > enriched[defaultActive].count) defaultActive = i;
      }
    }

    const formatReadout = (it) => {
      if (isAf) {
        const extra = it.key === 'F'
          ? 'Strykandel i emnet'
          : `Topp ${it.topPct}% · bedre enn ${it.beatPct}%`;
        return `${it.label}: ${fmtInt(it.count)} kandidater (${it.pct.toFixed(1)}%) · ${extra}${myNorm === it.key ? ' · Din karakter' : ''}`;
      }
      return `${it.label}: ${fmtInt(it.count)} kandidater (${it.pct.toFixed(1)}%)${myNorm === it.key ? ' · Din karakter' : ''}`;
    };

    const gridSvg = ticks.map((t) => {
      const y = +(baseY - (t / axisMax) * plotH).toFixed(1);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="eb-svg-grid${t === 0 ? ' is-base' : ''}" />
        <text x="${padL - 8}" y="${y + 3.5}" text-anchor="end" class="eb-svg-axis-lbl">${t}%</text>`;
    }).join('');

    const slotW = plotW / enriched.length;
    const barW = Math.min(isAf ? 54 : 110, slotW * 0.62);

    const barsSvg = enriched.map((it, idx) => {
      const cx = padL + slotW * (idx + 0.5);
      const bx = +(cx - barW / 2).toFixed(1);
      const bh = Math.max(it.count > 0 ? 4 : 2, +((it.pct / axisMax) * plotH).toFixed(1));
      const by = +(baseY - bh).toFixed(1);
      const isMine = myNorm && myNorm === it.key;
      const pctText = `${it.pct < 1 && it.pct > 0 ? it.pct.toFixed(1) : Math.round(it.pct)}%`;
      const readoutStr = formatReadout(it);

      return `<g class="eb-svg-bar-group${idx === defaultActive ? ' is-active' : ''}${isMine ? ' is-mine' : ''}" tabindex="0" role="button" aria-label="${esc(readoutStr)}" data-bar-idx="${idx}" data-readout="${esc(readoutStr)}">
        <rect x="${(cx - slotW / 2 + 2).toFixed(1)}" y="${padT - 12}" width="${Math.max(10, slotW - 4).toFixed(1)}" height="${plotH + padB + 8}" fill="transparent" />
        ${isMine ? `<rect x="${(bx - 3.5).toFixed(1)}" y="${(by - 3.5).toFixed(1)}" width="${(barW + 7).toFixed(1)}" height="${(bh + 5).toFixed(1)}" rx="10" fill="none" stroke="${it.color}" stroke-width="2.2" stroke-dasharray="4 2" />` : ''}
        <rect class="eb-svg-bar" x="${bx}" y="${by}" width="${barW.toFixed(1)}" height="${bh}" rx="7" fill="${it.color}" />
        ${isMine ? `<rect class="eb-svg-mine-pill" x="${(cx - 17).toFixed(1)}" y="${Math.max(2, by - 36).toFixed(1)}" width="34" height="16" rx="8" /><text x="${cx.toFixed(1)}" y="${Math.max(13.5, by - 24.5).toFixed(1)}" text-anchor="middle" class="eb-svg-mine-lbl eb-svg-mine-text">DIN</text>` : ''}
        <text x="${cx.toFixed(1)}" y="${Math.max(14, by - 6).toFixed(1)}" text-anchor="middle" class="eb-svg-pct-lbl">${esc(pctText)}</text>
        <text x="${cx.toFixed(1)}" y="${(baseY + 18).toFixed(1)}" text-anchor="middle" class="eb-svg-grade-lbl">${esc(it.label)}</text>
        <text x="${cx.toFixed(1)}" y="${(baseY + 34).toFixed(1)}" text-anchor="middle" class="eb-svg-cnt-lbl">${esc(fmtInt(it.count))}</text>
      </g>`;
    }).join('');

    return `<div class="eb-svg-chart-wrap" data-dist-chart="${esc(chartId)}">
      <div class="eb-chart-readout" data-chart-readout>${esc(formatReadout(enriched[defaultActive]))}</div>
      <svg class="eb-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Karakterfordeling for ${esc(course.code)}">
        ${gridSvg}
        ${barsSvg}
      </svg>
    </div>`;
  }

  function wireDistributionChart(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('[data-dist-chart]').forEach((wrap) => {
      const readout = wrap.querySelector('[data-chart-readout]');
      const groups = [...wrap.querySelectorAll('.eb-svg-bar-group')];
      const activate = (g) => {
        groups.forEach((x) => x.classList.toggle('is-active', x === g));
        if (readout && g.dataset.readout) readout.textContent = g.dataset.readout;
      };
      groups.forEach((g) => {
        g.addEventListener('mouseenter', () => activate(g));
        g.addEventListener('focus', () => activate(g));
        g.addEventListener('click', () => activate(g));
        g.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            activate(g);
          }
        });
      });
    });
  }

  function buildDualTrendSvgChart(course) {
    const trend = getCourseTrendSummary(course);
    const rows = trend.rows;
    if (rows.length < 2) {
      return '<p class="muted" style="margin:0;font-size:13px">Kun ett års data er tilgjengelig i HK-dir DBH for dette emnet.</p>';
    }

    const isAfMode = trend.mode === 'af';
    const W = 560;
    const H = 210;
    const padL = 44;
    const padR = 46;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const baseY = padT + plotH;

    const maxFail = Math.max(...rows.map((r) => r.fail), 0);
    const failAxisMax = isAfMode
      ? Math.max(20, Math.min(100, Math.ceil((maxFail + 4) / 10) * 10))
      : 100;

    const barW = Math.min(34, (plotW / rows.length) * 0.42);
    const xPad = Math.min(plotW * 0.25, Math.max(18, barW / 2 + 4));
    const innerW = Math.max(1, plotW - xPad * 2);
    const xForIdx = (i) => +(padL + xPad + (rows.length === 1 ? innerW / 2 : (i / (rows.length - 1)) * innerW)).toFixed(1);
    const yForAf = (val) => +(baseY - (Math.max(0, Math.min(5, val)) / 5) * plotH).toFixed(1);
    const yForPct = (val, maxScale) => +(baseY - (Math.max(0, Math.min(maxScale, val)) / maxScale) * plotH).toFixed(1);

    let gridSvg = '';
    if (isAfMode) {
      const afTicks = [
        [0, 'F'], [1, 'E'], [2, 'D'], [3, 'C'], [4, 'B'], [5, 'A'],
      ];
      gridSvg += afTicks.map(([val, lbl]) => {
        const y = yForAf(val);
        return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="eb-svg-grid${val === 0 ? ' is-base' : ''}" />
          <text x="${padL - 9}" y="${y + 3.5}" text-anchor="end" class="eb-svg-axis-lbl is-strong">${lbl}</text>`;
      }).join('');
      const failTicks = [0, Math.round(failAxisMax / 2), failAxisMax];
      gridSvg += failTicks.map((t) => {
        const y = yForPct(t, failAxisMax);
        return `<text x="${W - padR + 8}" y="${y + 3.5}" text-anchor="start" class="eb-svg-axis-lbl is-fail">${t}%</text>`;
      }).join('');
    } else {
      [0, 25, 50, 75, 100].forEach((t) => {
        const y = yForPct(t, 100);
        gridSvg += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="eb-svg-grid${t === 0 ? ' is-base' : ''}" />
          <text x="${padL - 8}" y="${y + 3.5}" text-anchor="end" class="eb-svg-axis-lbl">${t}%</text>`;
      });
    }

    const xs = rows.map((_, i) => xForIdx(i));
    const failBarsSvg = rows.map((r, i) => {
      const cx = xs[i];
      const bh = Math.max(r.fail > 0 ? 3 : 0, +((r.fail / failAxisMax) * plotH).toFixed(1));
      const by = +(baseY - bh).toFixed(1);
      if (bh <= 0) return '';
      return `<rect x="${(cx - barW / 2).toFixed(1)}" y="${by}" width="${barW.toFixed(1)}" height="${bh}" rx="5" class="eb-svg-fail-bar" />`;
    }).join('');

    const linePts = [];
    rows.forEach((r, i) => {
      if (isAfMode) {
        if (r.avg !== null) linePts.push({ i, x: xs[i], y: yForAf(r.avg), r });
      } else {
        const passPct = Math.max(0, Math.min(100, 100 - r.fail));
        linePts.push({ i, x: xs[i], y: yForPct(passPct, 100), r });
      }
    });

    let areaPath = '';
    let strokePath = '';
    if (linePts.length >= 2) {
      strokePath = linePts.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
      areaPath = `${strokePath} L ${linePts[linePts.length - 1].x} ${baseY} L ${linePts[0].x} ${baseY} Z`;
    }

    const readoutForRow = (r) => {
      if (r.avg !== null) {
        return `${r.yr}: Snitt ${letterFromAvg(r.avg)} (${r.avg.toFixed(2)}) · Stryk ${r.fail.toFixed(1)}% · ${fmtInt(r.tot)} kandidater`;
      }
      const passPct = Math.max(0, 100 - r.fail);
      return `${r.yr}: Bestått ${passPct.toFixed(1)}% · Stryk ${r.fail.toFixed(1)}% · ${fmtInt(r.tot)} kandidater`;
    };

    const defaultIdx = rows.length - 1;
    const dotsSvg = rows.map((r, i) => {
      const cx = xs[i];
      const rawLeft = i === 0 ? padL : (xs[i - 1] + xs[i]) / 2;
      const rawRight = i === rows.length - 1 ? (W - padR) : (xs[i] + xs[i + 1]) / 2;
      const hitX = Math.max(padL, Math.min(W - padR, rawLeft));
      const hitRight = Math.max(hitX, Math.min(W - padR, rawRight));
      const hitW = Math.max(1, hitRight - hitX);
      const hasPrimary = isAfMode ? r.avg !== null : true;
      const cy = isAfMode
        ? (r.avg !== null ? yForAf(r.avg) : yForPct(r.fail, failAxisMax))
        : yForPct(Math.max(0, 100 - r.fail), 100);
      const tip = readoutForRow(r);
      return `<g class="eb-svg-year-pt${i === defaultIdx ? ' is-active' : ''}" tabindex="0" role="button" aria-label="${esc(tip)}" data-yr-idx="${i}" data-readout="${esc(tip)}">
        <rect x="${hitX.toFixed(1)}" y="${padT - 8}" width="${hitW.toFixed(1)}" height="${plotH + padB + 4}" fill="transparent" />
        <line x1="${cx}" y1="${padT}" x2="${cx}" y2="${baseY}" class="eb-svg-guide" />
        ${hasPrimary ? `<circle cx="${cx}" cy="${cy}" r="5.5" class="eb-svg-dot" />` : `<circle cx="${cx}" cy="${cy}" r="4.5" class="eb-svg-dot is-muted" />`}
        <text x="${cx}" y="${(baseY + 20).toFixed(1)}" text-anchor="middle" class="eb-svg-yr-lbl">${r.yr}</text>
      </g>`;
    }).join('');

    const tableRows = rows.map((r, i) => {
      const prev = i > 0 ? rows[i - 1] : null;
      let deltaHtml = '<span class="muted">—</span>';
      if (isAfMode && r.avg !== null && prev && prev.avg !== null) {
        const d = r.avg - prev.avg;
        const cls = d >= 0.05 ? 'is-up' : d <= -0.05 ? 'is-down' : 'is-flat';
        deltaHtml = `<span class="eb-delta ${cls}">${d >= 0 ? '+' : ''}${d.toFixed(2)}</span>`;
      } else if (!isAfMode && prev) {
        const d = (100 - r.fail) - (100 - prev.fail);
        const cls = d >= 0.5 ? 'is-up' : d <= -0.5 ? 'is-down' : 'is-flat';
        deltaHtml = `<span class="eb-delta ${cls}">${d >= 0 ? '+' : ''}${d.toFixed(1)}%</span>`;
      }
      const gradeCell = r.avg !== null
        ? `<span class="eb-mini-grade ${gradeCssClass(letterFromAvg(r.avg))}">${esc(letterFromAvg(r.avg))}</span> <strong>${r.avg.toFixed(2)}</strong>`
        : `<span class="eb-mini-grade grade-pass">Bestått</span> <strong>${Math.max(0, 100 - r.fail).toFixed(1)}%</strong>`;
      return `<tr class="eb-hist-row${i === defaultIdx ? ' is-active' : ''}" data-yr-idx="${i}">
        <td><strong>${r.yr}</strong></td>
        <td>${gradeCell}</td>
        <td class="${r.fail >= 15 ? 'eb-fail-cell' : ''}">${r.fail.toFixed(1)}%</td>
        <td>${fmtInt(r.tot)}</td>
        <td>${deltaHtml}</td>
      </tr>`;
    }).join('');

    return `<div class="eb-svg-chart-wrap" data-trend-chart>
      <div class="eb-trend-head-bar">
        <div class="eb-chart-readout" data-trend-readout>${esc(readoutForRow(rows[defaultIdx]))}</div>
        <div class="eb-chart-legend" aria-hidden="true">
          <span class="eb-legend-item"><i class="eb-legend-swatch is-avg"></i>${isAfMode ? 'Snittkarakter (A–F)' : 'Bestått-andel (%)'}</span>
          <span class="eb-legend-item"><i class="eb-legend-swatch is-fail"></i>Stryk %</span>
        </div>
      </div>
      <svg class="eb-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="5-års utvikling for ${esc(course.code)}">
        <defs>
          <linearGradient id="eb-trend-area-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10b981" stop-opacity="0.28" />
            <stop offset="100%" stop-color="#10b981" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridSvg}
        ${failBarsSvg}
        ${areaPath ? `<path d="${areaPath}" fill="url(#eb-trend-area-grad)" />` : ''}
        ${strokePath ? `<path d="${strokePath}" fill="none" stroke="#10b981" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" />` : ''}
        ${dotsSvg}
      </svg>
      <div class="eb-hist-table-wrap">
        <table class="eb-hist-table">
          <thead>
            <tr>
              <th>År</th>
              <th>${isAfMode ? 'Snitt' : 'Bestått'}</th>
              <th>Stryk %</th>
              <th>Kandidater</th>
              <th>Endring</th>
            </tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
    </div>`;
  }

  function wireDualTrendChart(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('[data-trend-chart]').forEach((wrap) => {
      const readout = wrap.querySelector('[data-trend-readout]');
      const pts = [...wrap.querySelectorAll('.eb-svg-year-pt')];
      const rows = [...wrap.querySelectorAll('.eb-hist-row')];
      const activateIdx = (idx) => {
        pts.forEach((p) => {
          const on = Number(p.dataset.yrIdx) === idx;
          p.classList.toggle('is-active', on);
          if (on && readout && p.dataset.readout) readout.textContent = p.dataset.readout;
        });
        rows.forEach((r) => r.classList.toggle('is-active', Number(r.dataset.yrIdx) === idx));
      };
      pts.forEach((p) => {
        const idx = Number(p.dataset.yrIdx);
        p.addEventListener('mouseenter', () => activateIdx(idx));
        p.addEventListener('focus', () => activateIdx(idx));
        p.addEventListener('click', () => activateIdx(idx));
        p.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            activateIdx(idx);
          }
        });
      });
      rows.forEach((r) => {
        const idx = Number(r.dataset.yrIdx);
        r.addEventListener('mouseenter', () => activateIdx(idx));
        r.addEventListener('click', () => activateIdx(idx));
      });
    });
  }

  /* =========================================================================
   * Live Anonymous Cohort Block (Tab 2)
   * ========================================================================= */
  function renderLiveRatingBars(ratings) {
    if (!ratings || !ratings.unlocked) return '';
    const metrics = [
      { key: 'difficulty', label: 'Nivå', lo: 'Lett', hi: 'Vanskelig' },
      { key: 'workload', label: 'Arbeidsmengde', lo: 'Liten', hi: 'Stor' },
      { key: 'relevance', label: 'Relevans', lo: 'Lav', hi: 'Høy' },
    ].filter((m) => ratings[m.key] != null && Number.isFinite(Number(ratings[m.key])));
    if (!metrics.length) return '';

    return `<div class="eb-live-rating-bars">
      <div class="eb-live-rating-head">
        <strong>Studentvurderinger</strong>
        <span class="muted">${fmtInt(ratings.count)} anonyme vurderinger</span>
      </div>
      ${metrics.map((m) => {
        const val = Number(ratings[m.key]);
        const pct = Math.max(4, Math.min(100, (val / 5) * 100));
        return `<div class="eb-live-rating-row">
          <div class="eb-live-rating-meta">
            <span>${esc(m.label)}</span>
            <strong>${val.toFixed(1)} / 5</strong>
          </div>
          <div class="eb-k-bar-track"><div class="eb-k-bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
          <div class="eb-rate-poles"><span>${esc(m.lo)}</span><span>${esc(m.hi)}</span></div>
        </div>`;
      }).join('')}
    </div>`;
  }

  function renderLiveCohortBlock(course, stats, myGrade = '') {
    if (!stats) {
      return '<p class="muted" style="margin:0;font-size:12.5px">Laster anonyme studenttall…</p>';
    }
    const terms = Array.isArray(stats.terms) ? stats.terms : [];
    const kMin = Number(stats.kThreshold || 5);
    const ratingHtml = renderLiveRatingBars(stats.ratings);

    if (!terms.length) {
      return `<p class="muted" style="margin:0;font-size:12.5px">Ingen anonyme studentkarakterer logget for ${esc(course.code)} ennå. Vær blant de første ${kMin} for å låse opp sanntidsfordelingen for årets kull!</p>${ratingHtml}`;
    }

    const rowsHtml = terms.slice(0, 3).map((t, idx) => {
      const termLabel = String(t.term || '').replace('-H', ' Høst').replace('-V', ' Vår');
      if (!t.unlocked) {
        const pct = Math.min(100, Math.round((Number(t.total || 0) / kMin) * 100));
        return `<div class="eb-live-term-locked">
          <div style="display:flex;justify-content:space-between;gap:8px;font-size:12.5px;flex-wrap:wrap">
            <strong>${esc(termLabel)}</strong>
            <span class="muted">${fmtInt(t.total)} / ${kMin} anonyme svar (låses opp ved ${kMin})</span>
          </div>
          <div class="eb-k-bar-track"><div class="eb-k-bar-fill" style="width:${pct}%"></div></div>
        </div>`;
      }
      return `<div class="eb-live-term-unlocked">
        <div class="eb-live-term-head">
          <strong>${esc(termLabel)} · Live fra ${fmtInt(t.total)} studenter</strong>
          <span class="muted">
            Snitt <strong>${esc(t.grade)}</strong>${t.avg != null ? ` (${Number(t.avg).toFixed(2)})` : ''} · Stryk <strong>${Number(t.failPct || 0).toFixed(1)}%</strong>${t.avgScorePct != null ? ` · Snittscore ${Number(t.avgScorePct).toFixed(0)}%` : ''}
          </span>
        </div>
        ${buildDistributionSvgChart(course, myGrade, t.dist, `live-${idx}`)}
      </div>`;
    }).join('<hr class="eb-divider">');

    return `${rowsHtml}${ratingHtml}`;
  }

  /* =========================================================================
   * Pensum & Live Norwegian Bookstore Price Comparator Helpers (Tab 3)
   * ========================================================================= */
  function extractIsbn13(raw) {
    const cleaned = String(raw || '').trim().replace(/^isbn[\s:-]*/i, '').replace(/[\s-]+/g, '');
    return /^(978|979)\d{10}$/.test(cleaned) ? cleaned : '';
  }

  function stripLeadingCourseCode(raw, courseCode = '') {
    const text = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!text) return '';

    const cleanCode = String(courseCode || '').trim();
    if (cleanCode) {
      const codeNorm = cleanCode.replace(/[\s-]+/g, '');
      if (codeNorm.length >= 3) {
        const escapedChars = [...codeNorm].map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        const codeRe = new RegExp(`^${escapedChars.join('[\\s-]?')}(?:\\s*[-–—:]\\s*|\\s+)(.+)$`, 'i');
        const m = text.match(codeRe);
        if (m && m[1] && m[1].trim().length >= 2) {
          return m[1].trim();
        }
      }
    }

    const genericRe = /^[A-ZÆØÅ]{2,6}[\s-]?\d{3,4}[A-ZÆØÅ]{0,3}(?:-[A-Z0-9]{1,4})?(?:\s*[-–—:]\s*|\s+)(.+)$/i;
    const gm = text.match(genericRe);
    if (gm && gm[1] && gm[1].trim().length >= 2) {
      return gm[1].trim();
    }

    return text;
  }

  function prepareBookPriceQuery(raw, courseCode = '') {
    if (raw && typeof raw === 'object') {
      const explicitIsbn = extractIsbn13(raw.isbn || '');
      const rawTitleStr = String(raw.title ?? raw.q ?? '').trim().replace(/\s+/g, ' ');
      const titleAsIsbn = extractIsbn13(rawTitleStr);
      const isbn = explicitIsbn || titleAsIsbn;
      const cleanedQ = titleAsIsbn
        ? ''
        : (raw.title ? rawTitleStr : stripLeadingCourseCode(rawTitleStr, courseCode));
      if (!isbn && !cleanedQ) {
        return { q: '', isbn: '', display: '', cacheKey: '' };
      }
      return {
        q: cleanedQ,
        isbn,
        display: cleanedQ || isbn,
        cacheKey: `${isbn}|${cleanedQ.toLowerCase()}`,
      };
    }

    const trimmed = String(raw || '').trim();
    if (!trimmed) return { q: '', isbn: '', display: '', cacheKey: '' };

    const isbn = extractIsbn13(trimmed);
    if (isbn) {
      return {
        q: '',
        isbn,
        display: isbn,
        cacheKey: `${isbn}|`,
      };
    }

    const cleanedQ = stripLeadingCourseCode(trimmed, courseCode);
    return {
      q: cleanedQ,
      isbn: '',
      display: cleanedQ,
      cacheKey: `|${cleanedQ.toLowerCase()}`,
    };
  }

  function getCachedBookPrices(cacheKey) {
    if (!cacheKey || !bookPricesCache.has(cacheKey)) return null;
    const val = bookPricesCache.get(cacheKey);
    bookPricesCache.delete(cacheKey);
    bookPricesCache.set(cacheKey, val);
    return val;
  }

  function setCachedBookPrices(cacheKey, data) {
    if (!cacheKey) return;
    if (bookPricesCache.has(cacheKey)) {
      bookPricesCache.delete(cacheKey);
    } else if (bookPricesCache.size >= BOOK_PRICES_CACHE_MAX) {
      const oldestKey = bookPricesCache.keys().next().value;
      if (oldestKey !== undefined) bookPricesCache.delete(oldestKey);
    }
    bookPricesCache.set(cacheKey, data);
  }

  function getSortedValidOffers(data) {
    const rawOffers = Array.isArray(data?.offers) ? data.offers : [];
    return rawOffers
      .filter((o) => o && typeof o === 'object' && Number.isFinite(Number(o.priceNok)) && Number(o.priceNok) > 0)
      .slice()
      .sort((a, b) => ((b.inStock ? 1 : 0) - (a.inStock ? 1 : 0)) || (Number(a.priceNok) - Number(b.priceNok)));
  }

  function formatStoreName(raw) {
    const s = String(raw || '').trim();
    if (!s) return 'Bokhandel';
    const lo = s.toLowerCase();
    if (lo === 'ark') return 'ARK';
    if (lo === 'norli') return 'Norli';
    return s;
  }

  function storeCssSlug(storeName) {
    const lo = String(storeName || '').trim().toLowerCase();
    if (lo === 'norli') return 'norli';
    if (lo === 'ark') return 'ark';
    return 'other';
  }

  function fmtNok(val) {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return '';
    const isWhole = Math.abs(num - Math.round(num)) < 0.005;
    const formatted = isWhole
      ? Math.round(num).toLocaleString('nb-NO')
      : num.toLocaleString('nb-NO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${formatted} kr`;
  }

  function renderBookPricesSkeleton(slotEl) {
    if (!slotEl) return;
    slotEl.innerHTML = `
      <div class="eb-prices-card is-loading" aria-busy="true">
        <div class="eb-prices-head">
          <div class="eb-prices-head-left">
            <span class="eb-prices-badge">Live NOK-priser</span>
            <span class="eb-prices-stores" aria-hidden="true">
              <span class="eb-store-pill is-norli">Norli</span>
              <span class="eb-store-pill is-ark">ARK</span>
            </span>
          </div>
          <span class="eb-prices-meta">Henter priser…</span>
        </div>
        <div class="eb-prices-list" aria-hidden="true">
          <div class="eb-price-skel-row">
            <div class="eb-skel-box eb-skel-thumb"></div>
            <div class="eb-skel-mid">
              <div class="eb-skel-box eb-skel-line is-wide"></div>
              <div class="eb-skel-box eb-skel-line is-short"></div>
            </div>
            <div class="eb-skel-right">
              <div class="eb-skel-box eb-skel-price"></div>
              <div class="eb-skel-box eb-skel-cta"></div>
            </div>
          </div>
          <div class="eb-price-skel-row">
            <div class="eb-skel-box eb-skel-thumb"></div>
            <div class="eb-skel-mid">
              <div class="eb-skel-box eb-skel-line is-med"></div>
              <div class="eb-skel-box eb-skel-line is-short"></div>
            </div>
            <div class="eb-skel-right">
              <div class="eb-skel-box eb-skel-price"></div>
              <div class="eb-skel-box eb-skel-cta"></div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderBookPricesEmpty(slotEl, displayQuery) {
    if (!slotEl) return;
    const label = String(displayQuery || '').trim() || 'dette søket';
    slotEl.innerHTML = `
      <div class="eb-prices-empty">
        Ingen eksakte butikktreff for «${esc(label)}» hos Norli/ARK akkurat nå — søk på boktittel eller 13-sifret ISBN-13 over, eller bruk hurtigsøkene under.
      </div>
    `;
  }

  function renderBookPricesCompactSkeleton(slotEl) {
    if (!slotEl) return;
    slotEl.innerHTML = `
      <div class="eb-book-live-prices is-loading" aria-busy="true">
        <div class="eb-book-price-skel-line">
          <span class="eb-store-pill is-norli">Norli</span>
          <span class="eb-store-pill is-ark">ARK</span>
          <span class="eb-skel-box eb-skel-compact-price" aria-hidden="true"></span>
          <span class="eb-book-live-status">Sjekker live NOK-pris…</span>
        </div>
      </div>
    `;
  }

  function renderBookPricesCompactEmpty(slotEl, book) {
    if (!slotEl) return;
    if (isSafeHttpsUrl(book?.freeOerUrl)) {
      slotEl.innerHTML = `
        <div class="eb-book-live-prices is-oer">
          <div class="eb-book-oer-strip">
            <span class="eb-book-oer-msg"><strong>0 kr</strong> · Gratis Open Access-utgave på nett</span>
            <a class="eb-price-cta eb-price-cta-sm is-oer" href="${esc(book.freeOerUrl.trim())}" target="_blank" rel="noopener noreferrer">Les gratis ↗</a>
          </div>
        </div>
      `;
      return;
    }
    slotEl.innerHTML = `
      <div class="eb-book-live-prices is-empty">
        <span class="eb-book-empty-msg">Ikke direkte på lager hos Norli/ARK akkurat nå — lån gratis i Oria eller sjekk brukt under.</span>
      </div>
    `;
  }

  function renderBookPricesCompact(slotEl, data, parsedQuery, book, expanded = false) {
    if (!slotEl) return;
    const offers = getSortedValidOffers(data);
    if (!offers.length) {
      renderBookPricesCompactEmpty(slotEl, book);
      return;
    }

    const hasAffiliated = offers.some((o) => o.affiliated === true);
    const inStockIdx = offers.findIndex((o) => o.inStock === true);
    const cheapestIdx = offers.length >= 2 ? (inStockIdx >= 0 ? inStockIdx : 0) : -1;

    let visibleEntries;
    if (expanded) {
      visibleEntries = offers.slice(0, 6).map((o, idx) => ({ o, idx }));
    } else {
      const picked = [];
      const seenStores = new Set();
      for (let i = 0; i < offers.length; i++) {
        const stKey = formatStoreName(offers[i].store).toLowerCase();
        if (!seenStores.has(stKey)) {
          seenStores.add(stKey);
          picked.push({ o: offers[i], idx: i });
        }
      }
      if (picked.length === 1 && offers.length >= 2) {
        picked.push({ o: offers[1], idx: 1 });
      }
      visibleEntries = picked.slice(0, 3);
    }

    const rowsHtml = visibleEntries.map(({ o, idx }) => {
      const storeLabel = formatStoreName(o.store);
      const slug = storeCssSlug(storeLabel);
      const isCheapest = idx === cheapestIdx;
      const inStock = Boolean(o.inStock);
      const safeBuy = isSafeHttpsUrl(o.buyUrl) ? o.buyUrl.trim() : '';
      const priceNum = Number(o.priceNok);
      const oldPriceNum = Number(o.oldPriceNok);
      const savingsNum = Number(o.savingsNok);
      const hasSavings = Number.isFinite(savingsNum) && savingsNum > 0;
      const showOldPrice = hasSavings && Number.isFinite(oldPriceNum) && oldPriceNum > priceNum;
      const relAttr = o.affiliated ? 'noopener noreferrer sponsored' : 'noopener noreferrer';
      const showFallbackTitle = data?.matchMode === 'title_fallback' && o.title && normBookText(o.title) !== normBookText(book?.title || parsedQuery.display);

      return `
        <div class="eb-book-offer-row${isCheapest ? ' is-cheapest' : ''}">
          <div class="eb-book-offer-left">
            <div class="eb-book-offer-badges">
              ${isCheapest ? '<span class="eb-price-best-pill">Billigst</span>' : ''}
              <span class="eb-store-pill is-${slug}">${esc(storeLabel)}</span>
              <span class="eb-stock-pill ${inStock ? 'is-in' : 'is-order'}">${inStock ? 'På lager' : 'Bestillingsvare'}</span>
            </div>
            ${showFallbackTitle ? `<div class="eb-book-offer-sub" title="${esc(o.title)}">${esc(o.title)}</div>` : ''}
          </div>
          <div class="eb-book-offer-right">
            <div class="eb-book-offer-nums">
              <strong class="eb-book-offer-price">${esc(fmtNok(priceNum))}</strong>
              ${hasSavings ? `
                <span class="eb-price-discount">
                  ${showOldPrice ? `<s class="eb-price-old">${esc(fmtNok(oldPriceNum))}</s>` : ''}
                  <span class="eb-price-save">−${esc(fmtNok(savingsNum))}</span>
                </span>
              ` : ''}
            </div>
            ${safeBuy ? `<a class="eb-price-cta eb-price-cta-sm" href="${esc(safeBuy)}" target="_blank" rel="${relAttr}">Til ${esc(storeLabel)} ↗</a>` : ''}
          </div>
        </div>
      `;
    }).join('');

    const showMoreBtn = !expanded && offers.length > visibleEntries.length;
    slotEl.innerHTML = `
      <div class="eb-book-live-prices has-offers">
        <div class="eb-book-offers-list">${rowsHtml}</div>
        ${(showMoreBtn || hasAffiliated) ? `
          <div class="eb-book-offers-foot">
            ${showMoreBtn ? `<button type="button" class="eb-book-offers-more" data-compact-expand>Vis alle ${fmtInt(offers.length)} tilbud</button>` : '<span></span>'}
            ${hasAffiliated ? '<span class="eb-book-ad-note">Annonselenke</span>' : ''}
          </div>
        ` : ''}
      </div>
    `;

    slotEl.querySelector('[data-compact-expand]')?.addEventListener('click', () => {
      renderBookPricesCompact(slotEl, data, parsedQuery, book, true);
    });
  }

  function renderBookPricesCard(slotEl, data, parsedQuery, expanded = false) {
    if (!slotEl) return;
    const offers = getSortedValidOffers(data);

    if (!offers.length) {
      renderBookPricesEmpty(slotEl, parsedQuery.display);
      return;
    }

    const storesChecked = Array.isArray(data?.storesChecked) && data.storesChecked.length
      ? [...new Set(data.storesChecked.map(formatStoreName))]
      : ['Norli', 'ARK'];

    const hasAffiliated = offers.some((o) => o.affiliated === true);
    const cheapestInStockIdx = offers.length >= 2 ? offers.findIndex((o) => o.inStock === true) : -1;
    const visibleOffers = expanded ? offers : offers.slice(0, 5);

    const rowsHtml = visibleOffers.map((o, idx) => {
      const storeLabel = formatStoreName(o.store);
      const slug = storeCssSlug(storeLabel);
      const isCheapest = idx === cheapestInStockIdx;
      const inStock = Boolean(o.inStock);
      const safeImg = isSafeHttpsUrl(o.imageUrl) ? o.imageUrl.trim() : '';
      const safeBuy = isSafeHttpsUrl(o.buyUrl) ? o.buyUrl.trim() : '';
      const priceNum = Number(o.priceNok);
      const oldPriceNum = Number(o.oldPriceNok);
      const savingsNum = Number(o.savingsNok);
      const hasSavings = Number.isFinite(savingsNum) && savingsNum > 0;
      const showOldPrice = hasSavings && Number.isFinite(oldPriceNum) && oldPriceNum > priceNum;
      const cleanIsbn = String(o.isbn || '').trim();
      const relAttr = o.affiliated ? 'noopener noreferrer sponsored' : 'noopener noreferrer';

      return `
        <article class="eb-price-row${isCheapest ? ' is-cheapest' : ''}">
          <div class="eb-price-main">
            ${safeImg ? `<img class="eb-price-thumb" src="${esc(safeImg)}" alt="" width="36" height="50" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}
            <div class="eb-price-info">
              <div class="eb-price-title">${esc(o.title || parsedQuery.display)}</div>
              <div class="eb-price-badges">
                ${isCheapest ? '<span class="eb-price-best-pill">Billigst</span>' : ''}
                <span class="eb-store-pill is-${slug}">${esc(storeLabel)}</span>
                <span class="eb-stock-pill ${inStock ? 'is-in' : 'is-order'}">${inStock ? 'På lager' : 'Bestillingsvare'}</span>
                ${cleanIsbn ? `<span class="eb-isbn-chip">ISBN ${esc(cleanIsbn)}</span>` : ''}
              </div>
            </div>
          </div>
          <div class="eb-price-right">
            <div class="eb-price-nums">
              <strong class="eb-price-now">${esc(fmtNok(priceNum))}</strong>
              ${hasSavings ? `
                <span class="eb-price-discount">
                  ${showOldPrice ? `<s class="eb-price-old">${esc(fmtNok(oldPriceNum))}</s>` : ''}
                  <span class="eb-price-save">−${esc(fmtNok(savingsNum))}</span>
                </span>
              ` : ''}
            </div>
            ${safeBuy ? `<a class="eb-price-cta" href="${esc(safeBuy)}" target="_blank" rel="${relAttr}">Til ${esc(storeLabel)} ↗</a>` : ''}
          </div>
        </article>
      `;
    }).join('');

    slotEl.innerHTML = `
      <div class="eb-prices-card">
        <div class="eb-prices-head">
          <div class="eb-prices-head-left">
            <span class="eb-prices-badge">Live NOK-priser</span>
            <span class="eb-prices-stores" aria-label="Sjekkede bokhandler">
              ${storesChecked.map((st) => `<span class="eb-store-pill is-${storeCssSlug(st)}">${esc(st)}</span>`).join('')}
            </span>
          </div>
          <div class="eb-prices-head-right">
            <span class="eb-prices-meta">${fmtInt(offers.length)} treff · lavest → høyest</span>
            ${hasAffiliated ? '<span class="eb-ad-pill">Annonselenker støtter Study-OS</span>' : ''}
          </div>
        </div>
        <div class="eb-prices-list">${rowsHtml}</div>
        ${!expanded && offers.length > 5 ? `
          <div class="eb-prices-foot">
            <button type="button" class="eb-prices-more-btn" data-prices-expand>Vis alle ${fmtInt(offers.length)} treff</button>
          </div>
        ` : ''}
      </div>
    `;

    slotEl.querySelectorAll('.eb-price-thumb').forEach((img) => {
      img.addEventListener('error', () => img.remove(), { once: true });
    });

    slotEl.querySelector('[data-prices-expand]')?.addEventListener('click', () => {
      renderBookPricesCard(slotEl, data, parsedQuery, true);
    });
  }

  function fetchBookPricesShared(parsed) {
    const cached = getCachedBookPrices(parsed.cacheKey);
    if (cached) return Promise.resolve(cached);

    if (bookPricesInflight.has(parsed.cacheKey)) {
      return bookPricesInflight.get(parsed.cacheKey);
    }

    const qsParts = [];
    if (parsed.isbn) qsParts.push(`isbn=${encodeURIComponent(parsed.isbn)}`);
    if (parsed.q) qsParts.push(`q=${encodeURIComponent(parsed.q)}`);
    const url = `${API_BASE}/books/prices?${qsParts.join('&')}`;

    const promise = (async () => {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null;
      try {
        const res = await fetch(url, {
          headers: { Accept: 'application/json' },
          ...(ctrl ? { signal: ctrl.signal } : {}),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!data || data.ok === false || data.configured === false) return null;
        if (!data.degraded) {
          setCachedBookPrices(parsed.cacheKey, data);
        }
        return data;
      } catch {
        return null;
      } finally {
        if (timer) clearTimeout(timer);
        bookPricesInflight.delete(parsed.cacheKey);
      }
    })();

    bookPricesInflight.set(parsed.cacheKey, promise);
    return promise;
  }

  async function fetchAndRenderBookPrices(rawQuery, slotEl, opts = {}) {
    if (!slotEl) return null;
    const {
      courseCode = '',
      openSeq = detailOpenSeq,
      dialogEl = null,
      skipGlobalSeq = false,
      compact = false,
      book = null,
      onResolved = null,
    } = opts;

    const parsed = prepareBookPriceQuery(rawQuery, courseCode);
    if (!parsed.q && !parsed.isbn) {
      slotEl.innerHTML = '';
      if (typeof onResolved === 'function') {
        onResolved({ offers: [], cheapestOffer: null, cheapestPriceNok: null, cheapestStore: '', affiliated: false });
      }
      return null;
    }

    const myGlobalSeq = skipGlobalSeq ? null : ++pricesFetchSeq;
    const mySlotSeq = (slotPriceSeqMap.get(slotEl) || 0) + 1;
    slotPriceSeqMap.set(slotEl, mySlotSeq);

    const isStillCurrent = () => (
      openSeq === detailOpenSeq
      && (skipGlobalSeq || myGlobalSeq === pricesFetchSeq)
      && slotPriceSeqMap.get(slotEl) === mySlotSeq
      && slotEl.isConnected
      && (!dialogEl || dialogEl.open)
    );

    const notify = (data) => {
      if (typeof onResolved !== 'function') return;
      const offers = getSortedValidOffers(data);
      const best = offers.find((o) => o.inStock) || offers[0] || null;
      onResolved({
        offers,
        cheapestOffer: best,
        cheapestPriceNok: best ? Number(best.priceNok) : null,
        cheapestStore: best ? formatStoreName(best.store) : '',
        affiliated: offers.some((o) => o.affiliated === true),
      });
    };

    const renderData = (data) => {
      const validOffers = getSortedValidOffers(data);
      if (!data || data.ok === false || data.configured === false || validOffers.length === 0) {
        if (compact) renderBookPricesCompactEmpty(slotEl, book);
        else renderBookPricesEmpty(slotEl, parsed.display);
        notify(null);
        return;
      }
      if (compact) renderBookPricesCompact(slotEl, data, parsed, book, false);
      else renderBookPricesCard(slotEl, data, parsed, false);
      notify(data);
    };

    const cached = getCachedBookPrices(parsed.cacheKey);
    if (cached) {
      if (!isStillCurrent()) return null;
      renderData(cached);
      return cached;
    }

    if (compact) renderBookPricesCompactSkeleton(slotEl);
    else renderBookPricesSkeleton(slotEl);

    const data = await fetchBookPricesShared(parsed);
    if (!isStillCurrent()) return null;
    renderData(data);
    return data;
  }

  /* =========================================================================
   * Official Reading List (Pensum) Cache, Normalization, Merge & Year Diff
   * ========================================================================= */
  function getCachedPensum(cacheKey) {
    if (!cacheKey || !pensumApiCache.has(cacheKey)) return null;
    const val = pensumApiCache.get(cacheKey);
    pensumApiCache.delete(cacheKey);
    pensumApiCache.set(cacheKey, val);
    return val;
  }

  function setCachedPensum(cacheKey, data) {
    if (!cacheKey) return;
    if (pensumApiCache.has(cacheKey)) {
      pensumApiCache.delete(cacheKey);
    } else if (pensumApiCache.size >= PENSUM_API_CACHE_MAX) {
      const oldestKey = pensumApiCache.keys().next().value;
      if (oldestKey !== undefined) pensumApiCache.delete(oldestKey);
    }
    pensumApiCache.set(cacheKey, data);
  }

  function extractYearFromLabel(label) {
    const m = String(label || '').match(/\b(20\d{2})\b/);
    return m ? Number(m[1]) : null;
  }

  function normBookText(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function bookIdentityKey(b) {
    const isbn13 = extractIsbn13(b?.isbn13 || b?.isbn || '');
    if (isbn13) return `isbn:${isbn13}`;
    const t = normBookText(b?.title || '');
    return t ? `t:${t}` : '';
  }

  function booksLikelyMatch(a, b) {
    if (!a || !b) return false;
    const ia = extractIsbn13(a.isbn13 || a.isbn || '');
    const ib = extractIsbn13(b.isbn13 || b.isbn || '');
    if (ia && ib) return ia === ib;

    const ta = normBookText(a.title);
    const tb = normBookText(b.title);
    if (!ta || !tb) return false;
    if (ta === tb) return true;
    const minLen = Math.min(ta.length, tb.length);
    if (minLen >= 10 && (ta.includes(tb) || tb.includes(ta))) return true;

    const toksA = new Set(ta.split(' ').filter((w) => w.length >= 3));
    const toksB = new Set(tb.split(' ').filter((w) => w.length >= 3));
    if (toksA.size < 2 || toksB.size < 2) return false;
    let overlap = 0;
    for (const w of toksA) {
      if (toksB.has(w)) overlap += 1;
    }
    return overlap >= 2 && (overlap / Math.min(toksA.size, toksB.size)) >= 0.6;
  }

  function formatPensumSourceLabel(source, sourceLabel, school) {
    const explicit = String(sourceLabel || '').trim();
    if (explicit) return explicit;
    const s = String(source || '').trim().toLowerCase();
    if (s === 'talis' || s === 'bi_talis') return 'BI Talis';
    if (s === 'leganto' || s === 'sikt_leganto') return school ? `Sikt Leganto (${school})` : 'Sikt Leganto';
    if (s === 'emnebase' || s === 'curated') return 'Emnebase';
    return school ? `Offisiell (${school})` : 'Emnebase';
  }

  function normalizePensumBook(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title || '').trim();
    const isbn13 = extractIsbn13(raw.isbn || '');
    const rawIsbnClean = String(raw.isbn || '').replace(/[^0-9Xx-]/g, '').trim();
    const isbn = isbn13 || rawIsbnClean;
    if (!title && !isbn) return null;
    const rawImp = String(raw.importance || '').trim();
    const required = typeof raw.required === 'boolean'
      ? raw.required
      : !/anbefalt|støtte|supplerende|recommended|optional|further|bakgrunn/i.test(rawImp);
    const importance = rawImp || (required ? 'Obligatorisk' : 'Anbefalt');
    return {
      title: title || `ISBN ${isbn}`,
      author: String(raw.author || '').trim(),
      isbn,
      isbn13,
      edition: String(raw.edition || '').trim(),
      pubYear: String(raw.pubYear ?? '').trim(),
      publisher: String(raw.publisher || '').trim(),
      required,
      importance,
      note: String(raw.note || '').trim(),
      freeOerUrl: isSafeHttpsUrl(raw.freeOerUrl) ? raw.freeOerUrl.trim() : '',
    };
  }

  function normalizePensumTerm(raw, idx = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const books = Array.isArray(raw.books)
      ? raw.books.map(normalizePensumBook).filter(Boolean)
      : [];
    const yearNum = Number(raw.year);
    const year = Number.isFinite(yearNum) && yearNum > 1990 ? yearNum : extractYearFromLabel(raw.label);
    const semester = String(raw.semester || '').trim();
    const label = String(raw.label || '').trim() || [year || '', semester].filter(Boolean).join(' ') || (idx === 0 ? 'Gjeldende' : 'Forrige år');
    return {
      label,
      year: year || null,
      semester,
      isCurrent: typeof raw.isCurrent === 'boolean' ? raw.isCurrent : idx === 0,
      publishedAt: String(raw.publishedAt || '').trim(),
      readingListUrl: isSafeHttpsUrl(raw.readingListUrl) ? raw.readingListUrl.trim() : '',
      books,
    };
  }

  function computeYearDiffFromTerms(terms) {
    if (!Array.isArray(terms) || terms.length === 0) {
      return { status: 'none', currentTerm: '', previousTerm: '', summary: '', added: [], removed: [], kept: [] };
    }
    if (terms.length === 1) {
      return { status: 'single_year', currentTerm: terms[0].label, previousTerm: '', summary: '', added: [], removed: [], kept: [] };
    }
    const currBooks = terms[0].books || [];
    const prevBooks = terms[1].books || [];
    const matchedPrevIdx = new Set();
    const added = [];
    const kept = [];

    for (const cb of currBooks) {
      const mIdx = prevBooks.findIndex((pb, i) => !matchedPrevIdx.has(i) && booksLikelyMatch(cb, pb));
      if (mIdx >= 0) {
        matchedPrevIdx.add(mIdx);
        kept.push({ title: cb.title, isbn: cb.isbn });
      } else {
        added.push({ title: cb.title, isbn: cb.isbn });
      }
    }
    const removed = prevBooks
      .filter((_, i) => !matchedPrevIdx.has(i))
      .map((pb) => ({ title: pb.title, isbn: pb.isbn }));

    if (added.length === 0 && removed.length === 0 && kept.length > 0) {
      return {
        status: 'unchanged',
        currentTerm: terms[0].label,
        previousTerm: terms[1].label,
        summary: '',
        added: [],
        removed: [],
        kept,
      };
    }

    const parts = [];
    if (added.length) parts.push(`${added.length} ${added.length === 1 ? 'ny bok' : 'nye bøker'}`);
    if (removed.length) parts.push(`${removed.length} ${removed.length === 1 ? 'utgått bok' : 'utgåtte bøker'}`);
    if (kept.length) parts.push(`${kept.length} beholdt`);

    return {
      status: 'updated',
      currentTerm: terms[0].label,
      previousTerm: terms[1].label,
      summary: parts.length ? `${parts.join(' · ')} — dobbeltsjekk utgave før du kjøper brukt.` : '',
      added,
      removed,
      kept,
    };
  }

  function normalizeYearDiff(rawDiff, terms) {
    const validStatuses = new Set(['unchanged', 'updated', 'single_year', 'none']);
    if (!rawDiff || typeof rawDiff !== 'object' || !validStatuses.has(rawDiff.status)) {
      return computeYearDiffFromTerms(terms);
    }
    const normList = (arr) => (Array.isArray(arr) ? arr : [])
      .filter((x) => x && typeof x === 'object' && (x.title || x.isbn))
      .map((x) => ({ title: String(x.title || '').trim(), isbn: String(x.isbn || '').trim() }));

    let added = normList(rawDiff.added);
    let removed = normList(rawDiff.removed);
    let kept = normList(rawDiff.kept);

    if (terms.length >= 2 && rawDiff.status === 'updated' && !added.length && !removed.length) {
      const computed = computeYearDiffFromTerms(terms);
      added = computed.added;
      removed = computed.removed;
      kept = computed.kept;
    }

    return {
      status: rawDiff.status,
      currentTerm: String(rawDiff.currentTerm || terms[0]?.label || '').trim(),
      previousTerm: String(rawDiff.previousTerm || terms[1]?.label || '').trim(),
      summary: String(rawDiff.summary || '').trim(),
      added,
      removed,
      kept,
    };
  }

  function buildSeedPensumPayload(course) {
    const officialFallback = getOfficialCourseLinks(course);
    const meta = (course?.pensumMeta && typeof course.pensumMeta === 'object') ? course.pensumMeta : {};
    const currBooks = Array.isArray(course?.pensum) ? course.pensum.map(normalizePensumBook).filter(Boolean) : [];
    const prevRaw = course?.prevPensum;
    const prevBooksRaw = Array.isArray(prevRaw) ? prevRaw : (Array.isArray(prevRaw?.books) ? prevRaw.books : []);
    const prevBooks = prevBooksRaw.map(normalizePensumBook).filter(Boolean);

    const terms = [];
    if (currBooks.length) {
      const currTermLabel = String(meta.term || '').trim() || 'Gjeldende pensum';
      terms.push({
        label: currTermLabel,
        year: extractYearFromLabel(currTermLabel),
        semester: '',
        isCurrent: true,
        publishedAt: '',
        readingListUrl: isSafeHttpsUrl(meta.readingListUrl) ? meta.readingListUrl.trim() : '',
        books: currBooks,
      });
    }
    if (prevBooks.length) {
      const prevTermLabel = String((!Array.isArray(prevRaw) && prevRaw?.term) || meta.prevTerm || '').trim() || 'Forrige år';
      terms.push({
        label: prevTermLabel,
        year: extractYearFromLabel(prevTermLabel),
        semester: '',
        isCurrent: false,
        publishedAt: '',
        readingListUrl: '',
        books: prevBooks,
      });
    }

    const rawDiff = meta.diffStatus
      ? {
          status: meta.diffStatus,
          currentTerm: meta.term || terms[0]?.label || '',
          previousTerm: meta.prevTerm || terms[1]?.label || '',
          summary: meta.diffSummary || '',
        }
      : null;

    const officialLinks = {
      readingListUrl: isSafeHttpsUrl(meta.readingListUrl) ? meta.readingListUrl.trim() : '',
      currentCurriculumUrl: isSafeHttpsUrl(meta.currentCurriculumUrl)
        ? meta.currentCurriculumUrl.trim()
        : (isSafeHttpsUrl(officialFallback?.syllabusUrl) ? officialFallback.syllabusUrl.trim() : ''),
      previousCurriculumUrl: isSafeHttpsUrl(meta.previousCurriculumUrl) ? meta.previousCurriculumUrl.trim() : '',
    };

    const source = String(meta.source || (currBooks.length ? 'emnebase' : '')).trim();
    return {
      ok: true,
      isSeed: true,
      source,
      sourceLabel: formatPensumSourceLabel(source, meta.sourceLabel, course?.school),
      officialLinks,
      terms,
      yearDiff: normalizeYearDiff(rawDiff, terms),
      note: '',
    };
  }

  function mergePensumPayloads(liveRaw, seedPayload, course) {
    const seedBooks = [];
    for (const t of (seedPayload?.terms || [])) {
      for (const b of (t.books || [])) seedBooks.push(b);
    }

    const liveTermsRaw = Array.isArray(liveRaw?.terms) ? liveRaw.terms : [];
    const liveTerms = liveTermsRaw
      .map((t, idx) => normalizePensumTerm(t, idx))
      .filter((t) => t && t.books.length > 0);

    // Preserve freeOerUrl (and fallback notes) from curated course.pensum onto matching live books
    for (const term of liveTerms) {
      for (const lb of term.books) {
        const match = seedBooks.find((sb) => booksLikelyMatch(lb, sb));
        if (match) {
          if (!lb.freeOerUrl && match.freeOerUrl) lb.freeOerUrl = match.freeOerUrl;
          if (!lb.note && match.note) lb.note = match.note;
        }
      }
    }

    const useLiveTerms = liveTerms.length > 0;
    const effectiveTerms = useLiveTerms ? liveTerms : (seedPayload?.terms || []);
    const liveLinks = (liveRaw?.officialLinks && typeof liveRaw.officialLinks === 'object') ? liveRaw.officialLinks : {};
    const seedLinks = seedPayload?.officialLinks || {};
    const fallbackLinks = getOfficialCourseLinks(course);

    const pickUrl = (...candidates) => {
      for (const c of candidates) {
        if (isSafeHttpsUrl(c)) return c.trim();
      }
      return '';
    };

    const officialLinks = {
      readingListUrl: pickUrl(liveLinks.readingListUrl, liveTerms[0]?.readingListUrl, seedLinks.readingListUrl),
      currentCurriculumUrl: pickUrl(liveLinks.currentCurriculumUrl, seedLinks.currentCurriculumUrl, fallbackLinks?.syllabusUrl),
      previousCurriculumUrl: pickUrl(liveLinks.previousCurriculumUrl, seedLinks.previousCurriculumUrl),
    };

    const source = useLiveTerms
      ? String(liveRaw?.source || '').trim()
      : (seedPayload?.source || String(liveRaw?.source || '').trim());
    const sourceLabel = useLiveTerms
      ? formatPensumSourceLabel(liveRaw?.source, liveRaw?.sourceLabel, course?.school)
      : (seedPayload?.terms?.length ? seedPayload.sourceLabel : formatPensumSourceLabel(liveRaw?.source, liveRaw?.sourceLabel, course?.school));

    return {
      ok: true,
      isSeed: !useLiveTerms && Boolean(seedPayload?.terms?.length),
      source,
      sourceLabel,
      officialLinks,
      terms: effectiveTerms,
      yearDiff: useLiveTerms
        ? normalizeYearDiff(liveRaw?.yearDiff, effectiveTerms)
        : (seedPayload?.yearDiff || computeYearDiffFromTerms(effectiveTerms)),
      note: String(liveRaw?.note || '').trim(),
    };
  }

  function pensumRenderSignature(d) {
    if (!d) return '';
    return JSON.stringify({
      source: d.source,
      sourceLabel: d.sourceLabel,
      officialLinks: d.officialLinks,
      yearDiff: d.yearDiff,
      note: d.note,
      terms: (d.terms || []).map((t) => ({
        label: t.label,
        readingListUrl: t.readingListUrl,
        books: (t.books || []).map((b) => [b.title, b.author, b.isbn, b.edition, b.pubYear, b.publisher, b.required, b.importance, b.freeOerUrl, b.note]),
      })),
    });
  }

  async function fetchPensumFromApi(course) {
    const cacheKey = `${course.inst}:${normCode(course.code)}`;
    const cached = getCachedPensum(cacheKey);
    if (cached) return { ok: true, data: cached, fromCache: true };

    const url = `${API_BASE}/books/pensum?inst=${encodeURIComponent(course.inst)}&code=${encodeURIComponent(course.code)}`;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || data.ok === false) throw new Error('Invalid pensum payload');
      if (!data.degraded) {
        setCachedPensum(cacheKey, data);
      }
      return { ok: true, data, fromCache: false };
    } catch {
      return { ok: false, data: null, fromCache: false };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /* =========================================================================
   * Official Exam Format & Weighting Cache, Normalization, API Fetch & UI
   * ========================================================================= */
  const EXAM_PART_TYPES = new Set(['home', 'school', 'portfolio', 'oral', 'assignment']);
  const EXAM_PRIMARY_TYPES = new Set(['home', 'school', 'portfolio', 'oral', 'assignment', 'mixed']);
  const EXAM_TYPE_DEFAULT_LABELS = {
    home: 'Hjemmeeksamen',
    school: 'Skoleeksamen',
    portfolio: 'Mappevurdering',
    oral: 'Muntlig eksamen',
    assignment: 'Oppgave',
    other: 'Vurdering',
  };

  function getCachedExamFormat(cacheKey) {
    if (!cacheKey || !examFormatCache.has(cacheKey)) return null;
    const val = examFormatCache.get(cacheKey);
    examFormatCache.delete(cacheKey);
    examFormatCache.set(cacheKey, val);
    return val;
  }

  function setCachedExamFormat(cacheKey, data) {
    if (!cacheKey || !data) return;
    if (examFormatCache.has(cacheKey)) {
      examFormatCache.delete(cacheKey);
    } else if (examFormatCache.size >= EXAM_FORMAT_CACHE_MAX) {
      const oldestKey = examFormatCache.keys().next().value;
      if (oldestKey !== undefined) examFormatCache.delete(oldestKey);
    }
    examFormatCache.set(cacheKey, data);
  }

  function fmtExamWeightPct(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '';
    if (Math.abs(n - Math.round(n)) < 0.05) return String(Math.round(n));
    return String(Math.round(n * 10) / 10);
  }

  function normalizeExamPart(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const rawType = String(raw.type || '').trim().toLowerCase();
    const type = EXAM_PART_TYPES.has(rawType) ? rawType : 'other';
    const label = String(raw.label || '').trim() || EXAM_TYPE_DEFAULT_LABELS[type];
    const hasNumWeight = raw.weightPct != null && raw.weightPct !== '' && Number.isFinite(Number(raw.weightPct));
    const parsedWeight = hasNumWeight ? Number(raw.weightPct) : null;
    const weightPct = parsedWeight != null && parsedWeight >= 0 && parsedWeight <= 100
      ? Math.round(parsedWeight * 10) / 10
      : null;
    const duration = String(raw.duration || '').trim();
    if (!label && weightPct == null && !duration) return null;
    return { type, label, weightPct, duration };
  }

  function normalizeExamFormat(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (raw.ok === false || raw.degraded === true) return null;

    const parts = Array.isArray(raw.parts)
      ? raw.parts.map(normalizeExamPart).filter(Boolean).slice(0, 8)
      : [];

    let shortLabel = String(raw.shortLabel || '').trim();
    const duration = String(raw.duration || '').trim();
    const aids = String(raw.aids || '').trim();
    const summary = String(raw.summary || '').trim();
    const officialUrl = isSafeHttpsUrl(raw.officialUrl) ? raw.officialUrl.trim() : '';
    const source = String(raw.source || '').trim();

    if (!shortLabel && parts.length) {
      const lead = [...parts].sort((a, b) => Number(b.weightPct || 0) - Number(a.weightPct || 0))[0];
      const bits = [lead.label];
      if (lead.duration) bits[0] = `${lead.label} ${lead.duration}`;
      if (lead.weightPct != null) bits.push(`${fmtExamWeightPct(lead.weightPct)}%`);
      shortLabel = bits.join(' · ');
    }

    if (!shortLabel && !parts.length) return null;

    const homeParts = parts.filter((p) => p.type === 'home');
    const weightedHomeParts = homeParts.filter((p) => p.weightPct != null && p.weightPct > 0);
    const computedHomePct = weightedHomeParts.length
      ? Math.min(100, Math.round(weightedHomeParts.reduce((s, p) => s + p.weightPct, 0) * 10) / 10)
      : null;

    const rawHomePctValid = raw.homeExamPct != null && raw.homeExamPct !== '' && Number.isFinite(Number(raw.homeExamPct));
    const parsedHomePct = rawHomePctValid ? Number(raw.homeExamPct) : null;
    const homeExamPct = parsedHomePct != null && parsedHomePct >= 0 && parsedHomePct <= 100
      ? Math.round(parsedHomePct * 10) / 10
      : computedHomePct;

    const rawPrimary = String(raw.primaryType || '').trim().toLowerCase();
    let primaryType = EXAM_PRIMARY_TYPES.has(rawPrimary) ? rawPrimary : '';
    if (!primaryType) {
      const distinctTypes = new Set(parts.map((p) => p.type).filter((t) => t !== 'other'));
      if (distinctTypes.size >= 2) {
        primaryType = 'mixed';
      } else if (parts.length && parts[0].type !== 'other') {
        primaryType = parts[0].type;
      } else if (raw.isHomeExam === true || (homeExamPct != null && homeExamPct > 0)) {
        primaryType = 'home';
      } else {
        primaryType = 'school';
      }
    }

    const isHomeExam = typeof raw.isHomeExam === 'boolean'
      ? raw.isHomeExam
      : (primaryType === 'home' || homeParts.length > 0 || (homeExamPct != null && homeExamPct > 0));

    return {
      ok: true,
      shortLabel,
      primaryType,
      isHomeExam,
      homeExamPct,
      duration,
      aids,
      parts,
      summary,
      officialUrl,
      source,
    };
  }

  function mergeExamFormats(liveFmt, seedFmt) {
    if (!liveFmt) return seedFmt || null;
    if (!seedFmt) return liveFmt;
    return {
      ok: true,
      shortLabel: liveFmt.shortLabel || seedFmt.shortLabel,
      primaryType: liveFmt.primaryType || seedFmt.primaryType,
      isHomeExam: typeof liveFmt.isHomeExam === 'boolean' ? liveFmt.isHomeExam : seedFmt.isHomeExam,
      homeExamPct: liveFmt.homeExamPct != null ? liveFmt.homeExamPct : seedFmt.homeExamPct,
      duration: liveFmt.duration || seedFmt.duration,
      aids: liveFmt.aids || seedFmt.aids,
      parts: liveFmt.parts?.length ? liveFmt.parts : (seedFmt.parts || []),
      summary: liveFmt.summary || seedFmt.summary,
      officialUrl: liveFmt.officialUrl || seedFmt.officialUrl,
      source: liveFmt.source || seedFmt.source,
    };
  }

  function examFormatSignature(fmt) {
    if (!fmt) return '';
    return JSON.stringify({
      shortLabel: fmt.shortLabel,
      primaryType: fmt.primaryType,
      isHomeExam: fmt.isHomeExam,
      homeExamPct: fmt.homeExamPct,
      duration: fmt.duration,
      aids: fmt.aids,
      summary: fmt.summary,
      officialUrl: fmt.officialUrl,
      source: fmt.source,
      parts: (fmt.parts || []).map((p) => [p.type, p.label, p.weightPct, p.duration]),
    });
  }

  function getEffectiveExamFormat(course) {
    if (!course) return null;
    const cacheKey = `${course.inst}:${normCode(course.code)}`;
    const cached = examFormatCache.get(cacheKey);
    if (cached && cached.ok !== false && cached.shortLabel) return cached;
    const seed = normalizeExamFormat(course.examFormat);
    return seed && seed.shortLabel ? seed : null;
  }

  function getExamFormatTypeClass(fmt) {
    const pt = String(fmt?.primaryType || '').toLowerCase();
    if (pt === 'home') return 'is-home-exam';
    if (pt === 'school') return 'is-school-exam';
    if (pt === 'portfolio') return 'is-portfolio-exam';
    if (pt === 'assignment') return 'is-portfolio-exam is-assignment-exam';
    if (pt === 'oral') return 'is-oral-exam';
    if (pt === 'mixed') return fmt?.isHomeExam ? 'is-home-exam' : 'is-portfolio-exam is-mixed-exam';
    return fmt?.isHomeExam ? 'is-home-exam' : 'is-school-exam';
  }

  function getExamFormatIconName(fmt) {
    const pt = String(fmt?.primaryType || '').toLowerCase();
    if (pt === 'home') return 'home';
    if (pt === 'mixed') return fmt?.isHomeExam ? 'home' : 'layers';
    if (pt === 'portfolio' || pt === 'assignment') return 'folder';
    if (pt === 'oral') return 'mic';
    return 'clipboard';
  }

  function formatExamFormatSource(source, school) {
    const raw = String(source || '').trim();
    const low = raw.toLowerCase();
    if (!low) return school ? String(school).trim() : 'Offisiell';
    if (low === 'ntnu' || low.startsWith('ntnu_') || low.startsWith('ntnu-')) return 'NTNU';
    if (low === 'uib' || low.startsWith('uib_') || low.startsWith('uib-')) return 'UiB';
    if (low === 'uio' || low.startsWith('uio_') || low.startsWith('uio-')) return 'UiO';
    if (low === 'oslomet' || low.startsWith('oslomet_') || low.startsWith('oslomet-')) return 'OsloMet';
    if (low === 'nhh' || low.startsWith('nhh_') || low.startsWith('nhh-')) return 'NHH';
    if (low === 'uia' || low.startsWith('uia_') || low.startsWith('uia-')) return 'UiA';
    if (low === 'uit' || low.startsWith('uit_') || low.startsWith('uit-')) return 'UiT';
    if (low === 'bi_verified' || low === 'bi-verified' || low === 'bi_studyos' || low === 'studyos_verified' || low === 'studyos') {
      return 'BI Study-OS Verified';
    }
    if (low === 'community' || low === 'community_sync' || low === 'community-sync' || low === 'canvas_sync' || low === 'portal_sync') {
      return 'Community Sync';
    }
    if (low === 'emnebase' || low === 'curated') return school ? `${school} · Emnebase` : 'Emnebase';
    return raw;
  }

  function buildExamFormatPillHtml(fmt, { large = false } = {}) {
    if (!fmt || !fmt.shortLabel) return '';
    const typeCls = getExamFormatTypeClass(fmt);
    const iconName = getExamFormatIconName(fmt);
    const sz = large ? 13 : 12;
    const tip = fmt.summary || fmt.aids || fmt.shortLabel;
    let label = String(fmt.shortLabel);
    if (!large && fmt.isHomeExam && Number.isFinite(fmt.homeExamPct) && fmt.homeExamPct > 0 && !/home|hjemme/i.test(label)) {
      label = `${label} · Home ${fmtExamWeightPct(fmt.homeExamPct)}%`;
    }
    return `<span class="eb-exam-fmt-pill ${typeCls}${large ? ' is-lg' : ''}" title="${esc(tip)}">${ebIcon(iconName, sz)}<span>${esc(label)}</span></span>`;
  }

  function syncCardExamFormatPill(course, fmt) {
    if (!course?.id || !fmt?.shortLabel) return;
    const listEl = document.getElementById('eb-list');
    if (!listEl) return;
    const cards = listEl.querySelectorAll('.eb-card[data-course-id]');
    for (const card of cards) {
      if (card.dataset.courseId !== course.id) continue;
      const badges = card.querySelector('.eb-card-badges');
      if (!badges) break;
      const html = buildExamFormatPillHtml(fmt);
      const existing = badges.querySelector('.eb-exam-fmt-pill');
      if (existing) {
        existing.outerHTML = html;
      } else {
        const uniPill = badges.querySelector('.eb-uni-pill');
        if (uniPill) {
          uniPill.insertAdjacentHTML('afterend', html);
        } else {
          badges.insertAdjacentHTML('beforeend', html);
        }
      }
      break;
    }
  }

  function fetchExamFormatFromApi(inst, code) {
    const instStr = String(inst || '').trim();
    const codeStr = String(code || '').trim();
    const codeNorm = normCode(codeStr);
    if (!instStr || !codeNorm) return Promise.resolve(null);

    const cacheKey = `${instStr}:${codeNorm}`;
    const cached = getCachedExamFormat(cacheKey);
    if (cached) return Promise.resolve(cached);

    if (examFormatInflight.has(cacheKey)) {
      return examFormatInflight.get(cacheKey);
    }

    const url = `${API_BASE}/courses/exam-format?inst=${encodeURIComponent(instStr)}&code=${encodeURIComponent(codeStr)}`;
    const promise = (async () => {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 4500) : null;
      try {
        const res = await fetch(url, {
          headers: { Accept: 'application/json' },
          ...(ctrl ? { signal: ctrl.signal } : {}),
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (!data || typeof data !== 'object' || data.degraded === true) return null;
        if (data.ok === true) {
          const normalized = normalizeExamFormat(data);
          if (normalized) {
            setCachedExamFormat(cacheKey, normalized);
            return normalized;
          }
          return {
            ok: false,
            officialUrl: isSafeHttpsUrl(data.officialUrl) ? data.officialUrl.trim() : '',
          };
        }
        if (data.ok === false) {
          return {
            ok: false,
            officialUrl: isSafeHttpsUrl(data.officialUrl) ? data.officialUrl.trim() : '',
            source: String(data.source || '').trim(),
          };
        }
        return null;
      } catch {
        return null;
      } finally {
        if (timer) clearTimeout(timer);
        examFormatInflight.delete(cacheKey);
      }
    })();

    examFormatInflight.set(cacheKey, promise);
    return promise;
  }

  function renderExamFormatLoading(slotEl) {
    if (!slotEl) return;
    slotEl.innerHTML = `
      <div class="eb-exam-fmt-skeleton" aria-busy="true" aria-label="Henter eksamensform og vekting">
        <span class="eb-exam-fmt-skel-label">${ebIcon('clipboard', 13)}<span>Henter eksamensform &amp; vekting…</span></span>
        <span class="eb-skel-box eb-exam-fmt-skel-bar" aria-hidden="true"></span>
      </div>
    `;
  }

  function renderExamFormatCard(slotEl, fmt, course, officialLinks) {
    if (!slotEl || !fmt) return;
    const typeCls = getExamFormatTypeClass(fmt);
    const iconName = getExamFormatIconName(fmt);
    const sourceLabel = formatExamFormatSource(fmt.source, course?.school);
    const safeOfficialUrl = isSafeHttpsUrl(fmt.officialUrl)
      ? fmt.officialUrl.trim()
      : (isSafeHttpsUrl(officialLinks?.syllabusUrl) ? officialLinks.syllabusUrl.trim() : '');

    const parts = Array.isArray(fmt.parts) ? fmt.parts : [];
    const weightedParts = parts.filter((p) => p.weightPct != null && Number.isFinite(p.weightPct) && p.weightPct > 0);
    const weightSum = weightedParts.reduce((acc, p) => acc + p.weightPct, 0);
    const showWeightBar = weightedParts.length >= 1 && weightSum >= 95 && weightSum <= 105;

    const primaryPillHtml = buildExamFormatPillHtml(fmt, { large: true });
    const showHomePctBadge = fmt.isHomeExam
      && fmt.homeExamPct != null
      && fmt.homeExamPct > 0
      && !showWeightBar
      && !String(fmt.shortLabel || '').includes('%');
    const showDurationChip = Boolean(fmt.duration)
      && !String(fmt.shortLabel || '').toLowerCase().includes(fmt.duration.toLowerCase());
    const aidsText = fmt.aids
      ? (/hjelpemidl|aid|permitted|tillatt/i.test(fmt.aids) ? fmt.aids : `Hjelpemidler: ${fmt.aids}`)
      : '';

    const weightBarAria = showWeightBar
      ? `Vekting: ${weightedParts.map((p) => `${p.label} ${fmtExamWeightPct(p.weightPct)}%`).join(', ')}`
      : '';

    const weightBarHtml = showWeightBar
      ? `<div class="eb-exam-weight-bar" role="img" aria-label="${esc(weightBarAria)}">
          ${weightedParts.map((p) => {
            const widthPct = ((p.weightPct / weightSum) * 100).toFixed(2);
            const segTitle = `${p.label} · ${fmtExamWeightPct(p.weightPct)}%${p.duration ? ` (${p.duration})` : ''}`;
            return `<span class="eb-exam-weight-seg is-${p.type}" style="width:${widthPct}%" title="${esc(segTitle)}"></span>`;
          }).join('')}
        </div>`
      : '';

    const partsListHtml = parts.length
      ? `<div class="eb-exam-parts-list" aria-label="Vurderingsdeler">
          ${parts.map((p) => {
            const showPct = p.weightPct != null && !p.label.includes('%');
            const showDur = Boolean(p.duration) && !p.label.toLowerCase().includes(p.duration.toLowerCase());
            return `<span class="eb-exam-part-chip is-${p.type}">
              <i class="eb-exam-part-dot" aria-hidden="true"></i>
              <span class="eb-exam-part-label">${esc(p.label)}</span>
              ${showPct ? `<strong class="eb-exam-part-pct">${esc(fmtExamWeightPct(p.weightPct))}%</strong>` : ''}
              ${showDur ? `<span class="eb-exam-part-dur">· ${esc(p.duration)}</span>` : ''}
            </span>`;
          }).join('')}
        </div>`
      : '';

    const showSummary = Boolean(fmt.summary)
      && fmt.summary.toLowerCase() !== String(fmt.shortLabel || '').toLowerCase();

    const sourceBadgeHtml = safeOfficialUrl
      ? `<a class="eb-exam-fmt-source is-link" href="${esc(safeOfficialUrl)}" target="_blank" rel="noopener noreferrer" title="Åpne offisiell emnebeskrivelse">${esc(sourceLabel)} ↗</a>`
      : `<span class="eb-exam-fmt-source">${esc(sourceLabel)}</span>`;

    slotEl.innerHTML = `
      <section class="eb-exam-fmt-card ${typeCls}" aria-label="Eksamensform og vekting">
        <div class="eb-exam-fmt-head">
          <div class="eb-exam-fmt-title-wrap">
            <span class="eb-exam-fmt-icon" aria-hidden="true">${ebIcon(iconName, 15)}</span>
            <h3 class="eb-exam-fmt-title">Eksamensform &amp; vekting</h3>
          </div>
          ${sourceBadgeHtml}
        </div>
        <div class="eb-exam-fmt-meta-row">
          ${primaryPillHtml}
          ${showHomePctBadge ? `<span class="eb-exam-fmt-pill is-home-exam is-lg">${ebIcon('home', 13)}<span>Hjemmeeksamen ${esc(fmtExamWeightPct(fmt.homeExamPct))}%</span></span>` : ''}
          ${showDurationChip ? `<span class="eb-exam-fmt-meta-chip">${ebIcon('clock', 12)}<span>${esc(fmt.duration)}</span></span>` : ''}
          ${aidsText ? `<span class="eb-exam-fmt-aids-chip" title="Tillatte hjelpemidler">${ebIcon('info', 12)}<span>${esc(aidsText)}</span></span>` : ''}
        </div>
        ${(weightBarHtml || partsListHtml) ? `<div class="eb-exam-weight-wrap">${weightBarHtml}${partsListHtml}</div>` : ''}
        ${showSummary ? `<p class="eb-exam-fmt-summary">${esc(fmt.summary)}</p>` : ''}
      </section>
    `;
  }

  function renderExamFormatFallback(slotEl, course, officialLinks, apiOfficialUrl = '') {
    if (!slotEl) return;
    const candidates = [apiOfficialUrl, officialLinks?.syllabusUrl, officialLinks?.examUrl];
    let safeUrl = '';
    for (const raw of candidates) {
      if (isSafeHttpsUrl(raw)) {
        safeUrl = raw.trim();
        break;
      }
    }
    slotEl.innerHTML = `
      <div class="eb-exam-fmt-fallback">
        <span class="eb-exam-fmt-fallback-txt">${ebIcon('clipboard', 13)}<span>Eksamensform &amp; vekting er ikke publisert åpent for ${esc(course?.code || 'dette emnet')} ennå.</span></span>
        ${safeUrl ? `<a class="eb-exam-fmt-fallback-link" href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer">Se vurderingsform på emnebeskrivelse ↗</a>` : ''}
      </div>
    `;
  }

  function formatTermTabLabel(term, idx) {
    const raw = String(term?.label || '').trim();
    if (idx === 0) return raw ? `I år (${raw})` : 'I år';
    if (idx === 1) return raw ? `Forrige år (${raw})` : 'Forrige år';
    return raw || `År ${idx + 1}`;
  }

  function buildOfficialLinksStripHtml(pensumData, activeTerm) {
    const links = [];
    const seen = new Set();
    const addLink = (rawUrl, label, primary = false) => {
      if (!isSafeHttpsUrl(rawUrl)) return;
      const clean = rawUrl.trim();
      if (seen.has(clean)) return;
      seen.add(clean);
      links.push({ url: clean, label, primary });
    };

    addLink(activeTerm?.readingListUrl || pensumData?.officialLinks?.readingListUrl, 'Offisiell pensumliste ↗', true);
    addLink(pensumData?.officialLinks?.currentCurriculumUrl, 'Emnebeskrivelse i år ↗', false);
    addLink(pensumData?.officialLinks?.previousCurriculumUrl, 'Forrige års versjon ↗', false);

    if (!links.length) return '';
    return `<div class="eb-official-links-strip" aria-label="Offisielle kildelenker">
      ${links.map((lk) => `<a class="eb-official-link-pill${lk.primary ? ' is-primary' : ''}" href="${esc(lk.url)}" target="_blank" rel="noopener noreferrer">${esc(lk.label)}</a>`).join('')}
    </div>`;
  }

  function buildYearDiffBannerHtml(pensumData, activeTerm) {
    const diff = pensumData?.yearDiff;
    if (!diff || diff.status === 'none') return '';

    if (diff.status === 'unchanged') {
      const prevLbl = diff.previousTerm ? `i ${diff.previousTerm}` : 'forrige år';
      return `<div class="eb-pensum-diff is-unchanged" role="status">
        <div class="eb-pensum-diff-head">
          <span class="eb-pensum-diff-icon" aria-hidden="true">${ebIcon('check', 14)}</span>
          <strong>Samme pensumbøker som ${esc(prevLbl)} — trygt å kjøpe brukt!</strong>
        </div>
        ${diff.summary && !/^samme\s+pensumb/i.test(diff.summary) ? `<p class="eb-pensum-diff-sub">${esc(diff.summary)}</p>` : ''}
      </div>`;
    }

    if (diff.status === 'updated') {
      const prevLbl = diff.previousTerm || 'forrige år';
      const added = Array.isArray(diff.added) ? diff.added : [];
      const removed = Array.isArray(diff.removed) ? diff.removed : [];
      const pills = [
        ...added.slice(0, 6).map((b) => `<span class="eb-diff-pill is-added">+ Ny: ${esc(b.title || b.isbn || 'Ny bok')}</span>`),
        ...removed.slice(0, 6).map((b) => `<span class="eb-diff-pill is-removed">− Utgått: ${esc(b.title || b.isbn || 'Utgått bok')}</span>`),
      ];
      if (added.length > 6) pills.push(`<span class="eb-diff-pill is-added">+${added.length - 6} flere nye</span>`);
      if (removed.length > 6) pills.push(`<span class="eb-diff-pill is-removed">−${removed.length - 6} flere utgåtte</span>`);

      return `<div class="eb-pensum-diff is-updated" role="alert">
        <div class="eb-pensum-diff-head">
          <span class="eb-pensum-diff-icon" aria-hidden="true">${ebIcon('alert', 14)}</span>
          <strong>Pensum endret siden ${esc(prevLbl)}</strong>
        </div>
        ${diff.summary ? `<p class="eb-pensum-diff-sub">${esc(diff.summary)}</p>` : ''}
        ${pills.length ? `<div class="eb-diff-pills">${pills.join('')}</div>` : ''}
      </div>`;
    }

    if (diff.status === 'single_year') {
      const books = Array.isArray(activeTerm?.books) ? activeTerm.books : [];
      const pubYears = [...new Set(books.map((b) => b.pubYear).filter(Boolean))];
      const termLabel = diff.currentTerm || activeTerm?.label || '';
      const prevUrl = isSafeHttpsUrl(pensumData?.officialLinks?.previousCurriculumUrl)
        ? pensumData.officialLinks.previousCurriculumUrl.trim()
        : '';
      if (!pubYears.length && !prevUrl) return '';
      const parts = [];
      if (termLabel) parts.push(`Offisiell liste: ${termLabel}`);
      if (pubYears.length) parts.push(`Utgaveår: ${pubYears.slice(0, 3).join(', ')}`);
      return `<div class="eb-pensum-diff is-single">
        <span class="eb-pensum-diff-single-txt">${esc(parts.join(' · '))}</span>
        ${prevUrl ? `<a class="eb-pensum-diff-link" href="${esc(prevUrl)}" target="_blank" rel="noopener noreferrer">Sjekk forrige års arkiv ↗</a>` : ''}
      </div>`;
    }

    return '';
  }

  function buildBookQuickLinksHtml(book, instObj) {
    const qStr = book.isbn13 || book.isbn || book.title;
    const qEnc = encodeURIComponent(qStr);
    const safeOriaBase = isSafeHttpsUrl(instObj?.oria) ? instObj.oria.trim().replace(/\/+$/, '') : '';
    const oriaUrl = safeOriaBase
      ? `${safeOriaBase}/discovery/search?query=any,contains,${qEnc}`
      : `https://oria.no/?q=${qEnc}`;
    const bookisUrl = `https://bookis.com/no/search?query=${qEnc}`;
    const finnUrl = `https://www.finn.no/recommerce/forsale/search?q=${qEnc}`;

    return `<div class="eb-book-quick-links" aria-label="Hurtigsøk for ${esc(book.title)}">
      <a class="eb-quick-link is-free" href="${esc(oriaUrl)}" target="_blank" rel="noopener noreferrer">Oria 0 kr ↗</a>
      <a class="eb-quick-link" href="${esc(bookisUrl)}" target="_blank" rel="noopener noreferrer">Bookis brukt ↗</a>
      <a class="eb-quick-link" href="${esc(finnUrl)}" target="_blank" rel="noopener noreferrer">Finn.no ↗</a>
    </div>`;
  }

  function buildPriceSources(searchTerm, instObj, freeOerUrl, oerNote) {
    const qEnc = encodeURIComponent(searchTerm);
    const safeOriaBase = isSafeHttpsUrl(instObj?.oria) ? instObj.oria.trim().replace(/\/+$/, '') : '';
    const oriaUrl = safeOriaBase
      ? `${safeOriaBase}/discovery/search?query=any,contains,${qEnc}`
      : `https://oria.no/?q=${qEnc}`;

    const rows = [];
    if (isSafeHttpsUrl(freeOerUrl)) {
      rows.push({
        name: 'Gratis åpen lærebok (Open Access)',
        sub: oerNote || '100% lovlig og gratis på nett',
        badge: '0 kr · Open Access',
        free: true,
        url: freeOerUrl.trim(),
      });
    }
    rows.push(
      {
        name: `Oria · ${instObj?.short || 'Universitetsbiblioteket'}`,
        sub: 'Lån fysisk bok eller les e-bok gratis via biblioteket ditt',
        badge: '0 kr · Bibliotek',
        free: true,
        url: oriaUrl,
      },
      {
        name: 'Nasjonalbiblioteket (NB.no)',
        sub: 'Sjekk om pensumboka er digitalisert og åpen for norske IP-er',
        badge: '0 kr · Nettbibliotek',
        free: true,
        url: `https://www.nb.no/search?q=${qEnc}&mediatype=b%C3%B8ker`,
      },
      {
        name: 'Bookis (Brukt pensum)',
        sub: 'Kjøp brukt direkte fra andre norske studenter',
        badge: 'Brukt · Sjekk pris ↗',
        free: false,
        url: `https://bookis.com/no/search?query=${qEnc}`,
      },
      {
        name: 'Finn.no Torget (Brukt)',
        sub: 'Søk brukt pensum lokalt i din studieby',
        badge: 'Brukt · Finn.no ↗',
        free: false,
        url: `https://www.finn.no/recommerce/forsale/search?q=${qEnc}`,
      },
      {
        name: 'Akademika (Studentbokhandel)',
        sub: 'Ny pensumbok med studentpris og pensumgaranti',
        badge: 'Ny · Akademika ↗',
        free: false,
        url: `https://www.akademika.no/search?q=${qEnc}`,
      },
      {
        name: 'Adlibris (Nettbokhandel)',
        sub: 'Sammenlign nypris på Adlibris (ofte billigst på engelske lærebøker)',
        badge: 'Ny · Adlibris ↗',
        free: false,
        url: `https://www.adlibris.com/no/sok?q=${qEnc}`,
      },
      {
        name: 'Norli (Bokhandel)',
        sub: 'Hurtigsøk direkte hos Norli med Klikk & Hent i butikk',
        badge: 'Ny · Norli ↗',
        free: false,
        url: `https://www.norli.no/catalogsearch/result/?q=${qEnc}`,
      },
      {
        name: 'ARK (Bokhandel)',
        sub: 'Hurtigsøk direkte hos ARK med lagerstatus i butikk',
        badge: 'Ny · ARK ↗',
        free: false,
        url: `https://www.ark.no/search?text=${qEnc}`,
      }
    );
    return rows;
  }

  async function lookupNbLive(searchTerm, slotEl) {
    if (!slotEl || !searchTerm.trim()) return;
    const reqId = ++nbFetchSeq;
    slotEl.innerHTML = '<span class="muted" style="font-size:12.5px">Sjekker Nasjonalbiblioteket (api.nb.no) direkte…</span>';
    try {
      const url = `https://api.nb.no/catalog/v1/items?q=${encodeURIComponent(searchTerm)}&mediaType=b%C3%B8ker&size=3`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (reqId !== nbFetchSeq || !slotEl.isConnected) return;
      const items = data?._embedded?.items || [];
      if (!items.length) {
        slotEl.innerHTML = '<span class="muted" style="font-size:12.5px">Ingen direkte treff i NB.no på dette søket — bruk Oria, Bookis eller Finn.no under.</span>';
        return;
      }
      const best = items.find((i) => i.accessInfo?.viewability === 'ALL') || items[0];
      const meta = best.metadata || {};
      const title = meta.title || searchTerm;
      const authors = (meta.creators || []).slice(0, 2).join(', ');
      const year = meta.originInfo?.issued || '';
      const rawIsbn = (meta.identifiers?.isbn13 || [])[0] || '';
      const isbn = extractIsbn13(rawIsbn) || String(rawIsbn || '').replace(/[\s-]+/g, '').trim();
      const isFreeOnline = best.accessInfo?.viewability === 'ALL';
      const rawThumb = best._links?.thumbnail_small?.href || '';
      const thumb = isSafeHttpsUrl(rawThumb) ? rawThumb.trim() : '';
      const rawNbLink = best._links?.presentation?.href || '';
      const nbLink = isSafeHttpsUrl(rawNbLink)
        ? rawNbLink.trim()
        : `https://www.nb.no/search?q=${encodeURIComponent(isbn || title)}`;

      slotEl.innerHTML = `<div class="eb-nb-box">
        ${thumb ? `<img class="eb-nb-thumb" src="${esc(thumb)}" alt="" loading="lazy">` : ''}
        <div style="flex:1;min-width:0">
          <div style="font-weight:700">${esc(title)}${year ? ` (${esc(year)})` : ''}</div>
          <div class="muted" style="font-size:12px">${esc([authors, isbn ? `ISBN ${isbn}` : ''].filter(Boolean).join(' · '))}</div>
          <div class="eb-nb-actions">
            <span class="eb-price-pill${isFreeOnline ? ' is-free' : ''}">${isFreeOnline ? '0 kr · Åpen digitalt på NB.no ✓' : 'Katalogisert hos NB.no (sjekk Oria for lån)'}</span>
            ${isbn ? `<button type="button" class="eb-nb-price-btn" data-isbn-lookup="${esc(isbn)}">Sjekk live pris</button>` : ''}
            <a href="${esc(nbLink)}" target="_blank" rel="noopener" style="font-size:12px;font-weight:650;color:var(--accent)">Åpne på NB.no ↗</a>
          </div>
        </div>
      </div>`;
    } catch {
      if (reqId !== nbFetchSeq || !slotEl.isConnected) return;
      slotEl.innerHTML = '';
    }
  }

  /* =========================================================================
   * Unified Tabbed Course Detail Modal (#eb-detail-dialog)
   * ========================================================================= */
  function buildRatingTileHtml(live) {
    if (live && (live.difficulty != null || live.workload != null || live.relevance != null)) {
      const parts = [];
      if (live.difficulty != null) parts.push(`Nivå ${Number(live.difficulty).toFixed(1)}`);
      if (live.workload != null) parts.push(`Arb. ${Number(live.workload).toFixed(1)}`);
      if (!parts.length && live.relevance != null) parts.push(`Rel. ${Number(live.relevance).toFixed(1)}`);
      return `
        <span class="eb-kpi-label">Studentvurdering</span>
        <strong class="eb-kpi-val is-sm">${esc(parts.join(' · '))}</strong>
        <span class="eb-kpi-sub">${fmtInt(live.count || live.totalReports || 3)} anonyme svar</span>
      `;
    }
    return `
      <span class="eb-kpi-label">Studentvurdering</span>
      <button type="button" class="eb-kpi-cta" data-jump-tab="live">Gi vurdering →</button>
      <span class="eb-kpi-sub">Anonymt · 1–5 skala</span>
    `;
  }

  function openCourseDetail(course, initialTab = 'stats') {
    const openId = ++detailOpenSeq;
    let liveReqSeq = 0;
    const startTab = VALID_TABS.has(initialTab) ? initialTab : 'stats';
    let dlg = document.getElementById('eb-detail-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'eb-detail-dialog';
      dlg.className = 'eb-dialog is-wide';
      dlg.setAttribute('aria-labelledby', 'eb-detail-title');
      dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
      dlg.addEventListener('close', () => {
        activeDetailCourseId = '';
        activeDetailTab = '';
        syncUrlState();
      });
      document.body.appendChild(dlg);
    } else {
      dlg.setAttribute('aria-labelledby', 'eb-detail-title');
    }

    activeDetailCourseId = course.id;
    activeDetailTab = startTab;
    syncUrlState();

    const instObj = instByCode.get(course.inst) || null;
    const officialLinks = getOfficialCourseLinks(course);
    const syncedPortalLinks = course.inst === '8241' ? getSyncedPortalExamLinks(course.code) : [];
    const saved = getLocalGradeRecord(course) || {};
    const live = liveSummary[`${course.inst}:${normCode(course.code)}`] || null;
    const stats = getDistStats(course);
    const trend = getCourseTrendSummary(course);
    const isAf = course.scale === 'A-F';
    const isCompared = compareIds.includes(course.id);

    const deltaPillHtml = (() => {
      if (trend.delta == null) return `<span class="eb-kpi-sub">${esc(course.scale || 'HK-dir DBH')}</span>`;
      const isUp = trend.mode === 'af' ? trend.delta >= 0.08 : trend.delta >= 0.5;
      const isDown = trend.mode === 'af' ? trend.delta <= -0.08 : trend.delta <= -0.5;
      const cls = isUp ? 'is-up' : isDown ? 'is-down' : 'is-flat';
      const txt = trend.mode === 'af'
        ? `${trend.delta >= 0 ? '+' : ''}${trend.delta.toFixed(2)} (${trend.earliestYr}→${trend.latestYr})`
        : `${trend.delta >= 0 ? '+' : ''}${trend.delta.toFixed(1)}% (${trend.earliestYr}→${trend.latestYr})`;
      return `<span class="eb-delta ${cls}">${esc(txt)}</span>`;
    })();

    const headerMeta = [
      course.school,
      course.code,
      course.credits ? `${course.credits} stp` : '',
      course.sem || '',
      course.dept || '',
    ].filter(Boolean);

    const provenanceChips = [
      '<span class="eb-uni-pill">✓ HK-dir DBH (offisielle tall)</span>',
      course.practice ? '<span class="eb-practice-badge">✓ Offisiell emnebeskrivelse</span>' : '',
      course.practice ? `<span class="eb-practice-badge">✓ ${fmtInt(course.practice.questions)} verifiserte øvingsoppgaver</span>` : '',
      syncedPortalLinks.length ? `<span class="eb-practice-badge">✓ ${syncedPortalLinks.length} BI Portal-lenker synket</span>` : '',
    ].filter(Boolean).join('');

    const safePracticeUrl = isSafeRelativeOrHttps(course.practice?.appUrl) ? course.practice.appUrl.trim() : './?view=course';
    const primaryPracticeCta = course.practice
      ? `<a class="primary-btn" href="${esc(safePracticeUrl)}" rel="nofollow">Øv gratis på ${fmtInt(course.practice.questions)} eksamensoppgaver →</a>`
      : `<a class="primary-btn" href="./?view=course" rel="nofollow">Synk emnet via Canvas &amp; lag øvingssett →</a>`;

    const gradeOptions = isAf
      ? GRADE_LABELS.map((g) => ({ value: g, label: g, fail: g === 'F', cls: `grade-${g.toLowerCase()}` }))
      : [
          { value: 'PASS', label: 'Bestått', fail: false, cls: 'grade-pass' },
          { value: 'FAIL', label: 'Ikke bestått', fail: true, cls: 'grade-fail' },
        ];

    let chosenGrade = saved.grade || '';
    const defaultTerm = saved.term || '2026-H';
    const rateState = { difficulty: null, workload: null, relevance: null };
    const rateConfigs = [
      { key: 'difficulty', label: 'Nivå (valgfritt)', lo: 'Svært lett', hi: 'Svært vanskelig' },
      { key: 'workload', label: 'Arbeidsmengde', lo: 'Liten', hi: 'Svært stor' },
      { key: 'relevance', label: 'Relevans', lo: 'Lav', hi: 'Svært relevant' },
    ];

    const seedPensum = buildSeedPensumPayload(course);
    const primaryBook = seedPensum.terms[0]?.books?.[0] || null;
    const defaultBookQuery = primaryBook
      ? (primaryBook.isbn || primaryBook.title)
      : `${course.code} ${course.name}`;
    const initialManualInputVal = seedPensum.terms.length ? '' : defaultBookQuery;

    const renderSourcesHtml = (qStr, oerBook = null) => {
      const oerSrc = oerBook || (qStr === defaultBookQuery ? primaryBook : null);
      const useOer = Boolean(isSafeHttpsUrl(oerSrc?.freeOerUrl));
      const rows = buildPriceSources(qStr, instObj, useOer ? oerSrc.freeOerUrl : '', oerSrc?.note || '');
      if (officialLinks) {
        rows.unshift({
          name: officialLinks.examLabel,
          sub: `Offisiell emnebeskrivelse og tidligere eksamensoppgaver hos ${course.school}`,
          badge: '0 kr · Offisiell ↗',
          free: true,
          url: officialLinks.examUrl,
        });
      }
      return rows.map((r) => `
        <a class="eb-source-row" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">
          <div>
            <div style="font-weight:650;font-size:13.5px">${esc(r.name)}</div>
            <div class="muted" style="font-size:12px">${esc(r.sub)}</div>
          </div>
          <span class="eb-price-pill${r.free ? ' is-free' : ''}">${esc(r.badge)}</span>
        </a>
      `).join('');
    };

    const gCls = gradeCssClass(course.grade);
    const modeCls = gradeCssClass(stats.modeLabel);

    dlg.innerHTML = `
      <div class="eb-dlg-head">
        <div class="eb-dlg-head-main">
          <span class="eyebrow">${esc(headerMeta.join(' · '))}</span>
          <h2 class="eb-dlg-title" id="eb-detail-title">${esc(course.name)}</h2>
        </div>
        <div class="eb-dlg-head-actions">
          <button type="button" class="ghost-btn eb-btn-sm" id="eb-detail-copy">Kopier lenke</button>
          <button type="button" class="ghost-btn eb-btn-sm eb-compare-toggle${isCompared ? ' active' : ''}" id="eb-detail-compare" aria-pressed="${isCompared ? 'true' : 'false'}">${isCompared ? '✓ Valgt' : '+ Sammenlign'}</button>
          <button type="button" class="ghost-btn eb-btn-sm" id="eb-detail-close" aria-label="Lukk">Lukk</button>
        </div>
      </div>

      <div class="eb-dlg-body">
        <div class="eb-kpi-strip" aria-label="Nøkkeltall for ${esc(course.code)}">
          <div class="eb-kpi-tile">
            <span class="eb-kpi-label">Snittkarakter</span>
            <strong class="eb-kpi-val">
              <span class="eb-kpi-grade-pill ${gCls}">${esc(course.grade)}</span>
              ${course.avg != null ? `<span class="eb-kpi-num">${Number(course.avg).toFixed(2)}</span>` : ''}
            </strong>
            ${deltaPillHtml}
          </div>
          <div class="eb-kpi-tile">
            <span class="eb-kpi-label">Strykprosent</span>
            <strong class="eb-kpi-val${Number(course.failPct || 0) >= 15 ? ' is-danger' : ''}">${Number(course.failPct || 0).toFixed(1)}%</strong>
            <span class="eb-kpi-sub">${fmtInt(stats.failCount)} av ${fmtInt(stats.total)} strøk</span>
          </div>
          <div class="eb-kpi-tile">
            <span class="eb-kpi-label">${isAf ? 'A + B-andel' : 'Bestått-andel'}</span>
            <strong class="eb-kpi-val">${(isAf ? stats.abPct : stats.passPct).toFixed(1)}%</strong>
            <span class="eb-kpi-sub">${isAf ? `A: ${Math.round(stats.aPct)}% · B: ${Math.round(stats.bPct)}%` : `Bestått av ${fmtInt(stats.total)}`}</span>
          </div>
          <div class="eb-kpi-tile">
            <span class="eb-kpi-label">Vanligste karakter</span>
            <strong class="eb-kpi-val"><span class="eb-kpi-grade-pill ${modeCls}">${esc(stats.modeLabel)}</span></strong>
            <span class="eb-kpi-sub">${Math.round(stats.modePct)}% · ${fmtInt(course.total)} kand.</span>
          </div>
          <div class="eb-kpi-tile" id="eb-kpi-rating-tile">
            ${buildRatingTileHtml(live)}
          </div>
        </div>

        <div id="eb-exam-format-slot" class="eb-exam-fmt-slot" aria-live="polite"></div>

        <div class="eb-tabs" role="tablist" aria-label="Emnevisning">
          <button type="button" class="eb-tab" role="tab" id="eb-tab-btn-stats" aria-controls="eb-panel-stats" aria-selected="${startTab === 'stats' ? 'true' : 'false'}" tabindex="${startTab === 'stats' ? '0' : '-1'}" data-tab="stats">Karakterstatistikk</button>
          <button type="button" class="eb-tab" role="tab" id="eb-tab-btn-live" aria-controls="eb-panel-live" aria-selected="${startTab === 'live' ? 'true' : 'false'}" tabindex="${startTab === 'live' ? '0' : '-1'}" data-tab="live">Min karakter &amp; Live kull${saved.grade ? ` <span class="eb-tab-dot">(${esc(saved.grade === 'PASS' ? 'B' : saved.grade === 'FAIL' ? 'IB' : saved.grade)})</span>` : ''}</button>
          <button type="button" class="eb-tab" role="tab" id="eb-tab-btn-pensum" aria-controls="eb-panel-pensum" aria-selected="${startTab === 'pensum' ? 'true' : 'false'}" tabindex="${startTab === 'pensum' ? '0' : '-1'}" data-tab="pensum">Pensum &amp; priser</button>
        </div>

        <div class="eb-tab-panel" role="tabpanel" id="eb-panel-stats" aria-labelledby="eb-tab-btn-stats"${startTab !== 'stats' ? ' hidden' : ''}>
          <section class="eb-section-box">
            <h3 class="eb-section-title">
              <span>Offisiell karakterfordeling (HK-dir DBH)</span>
              <span class="muted" style="font-weight:500;font-size:11.5px">${fmtInt(stats.total)} karakterer · hold over søyle</span>
            </h3>
            <div id="eb-main-dist-slot">${buildDistributionSvgChart(course, saved.grade || '', null, 'official')}</div>
          </section>

          <section class="eb-section-box">
            <h3 class="eb-section-title">
              <span>5-års utvikling: ${trend.mode === 'pass' ? 'Bestått-andel &amp; strykprosent' : 'Snittkarakter &amp; strykprosent'}</span>
              <span class="muted" style="font-weight:500;font-size:11.5px">HK-dir DBH (NLOD)</span>
            </h3>
            <div id="eb-main-trend-slot">${buildDualTrendSvgChart(course)}</div>
          </section>

          <section class="eb-section-box">
            <div class="eb-card-badges" aria-label="Datakilder">${provenanceChips}</div>
            ${officialLinks ? `
              <h3 class="eb-section-title">
                <span>Offisielle eksamensoppgaver &amp; emnebeskrivelse</span>
                <span class="muted" style="font-weight:500;font-size:11.5px">${esc(course.school)}</span>
              </h3>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <a class="ghost-btn eb-btn-sm" href="${esc(officialLinks.examUrl)}" target="_blank" rel="noopener">${esc(officialLinks.examLabel)} ↗</a>
                ${officialLinks.syllabusUrl !== officialLinks.examUrl ? `<a class="ghost-btn eb-btn-sm" href="${esc(officialLinks.syllabusUrl)}" target="_blank" rel="noopener">${esc(officialLinks.syllabusLabel)} ↗</a>` : ''}
                ${officialLinks.archiveUrl && officialLinks.archiveUrl !== officialLinks.examUrl && officialLinks.archiveUrl !== officialLinks.syllabusUrl ? `<a class="ghost-btn eb-btn-sm" href="${esc(officialLinks.archiveUrl)}" target="_blank" rel="noopener">${esc(officialLinks.archiveLabel || 'Eksamensarkiv')} ↗</a>` : ''}
              </div>
              ${syncedPortalLinks.length ? `
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px">
                  ${syncedPortalLinks.map((lk) => `<a class="eb-rating-chip" style="text-decoration:none;color:var(--accent)" href="${esc(lk.url)}" target="_blank" rel="noopener">${esc([lk.year, lk.semester, lk.kind === 'guide' ? 'Sensorveiledning' : 'Eksamen'].filter(Boolean).join(' · ') || lk.label)} ↗</a>`).join('')}
                </div>` : ''}
            ` : ''}
            <div class="eb-detail-cta-bar">
              ${primaryPracticeCta}
              <a class="ghost-btn" href="./?import_exam=1&amp;course_code=${encodeURIComponent(course.code || '')}&amp;school=${encodeURIComponent(course.school || '')}&amp;course_title=${encodeURIComponent(String(course.name || '').slice(0, 90))}" title="Åpne egen nedlastet eksamens-PDF i privat tidsstyrt prøveeksamen (Åndsverkloven § 26)">Øv på eksamens-PDF →</a>
              <button type="button" class="ghost-btn" data-jump-tab="live">${saved.grade ? 'Endre min karakter' : 'Logg din karakter anonymt →'}</button>
            </div>
          </section>
        </div>

        <div class="eb-tab-panel" role="tabpanel" id="eb-panel-live" aria-labelledby="eb-tab-btn-live"${startTab !== 'live' ? ' hidden' : ''}>
          <section class="eb-section-box">
            <h3 class="eb-section-title">
              <span>Live studentkull (anonymt før DBH publiseres)</span>
              <span class="eb-price-pill">k-anonymitet ≥ 5</span>
            </h3>
            <div id="eb-live-cohort-slot"><p class="muted" style="margin:0;font-size:12.5px">Laster anonyme studenttall…</p></div>
          </section>

          <form class="eb-section-box" id="eb-grade-form">
            <h3 class="eb-section-title">
              <span>Sammenlign &amp; logg din eksamenskarakter (100% anonymt)</span>
            </h3>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <label for="eb-term-sel" style="font-size:12px;font-weight:650;color:var(--muted)">Semester</label>
              <select id="eb-term-sel" class="eb-select" style="min-height:36px;padding:6px 10px;font-size:13px">
                <option value="2026-H"${defaultTerm === '2026-H' ? ' selected' : ''}>Høst 2026</option>
                <option value="2026-V"${defaultTerm === '2026-V' ? ' selected' : ''}>Vår 2026</option>
                <option value="2025-H"${defaultTerm === '2025-H' ? ' selected' : ''}>Høst 2025</option>
                <option value="2025-V"${defaultTerm === '2025-V' ? ' selected' : ''}>Vår 2025</option>
                <option value="2024-H"${defaultTerm === '2024-H' ? ' selected' : ''}>Høst 2024</option>
              </select>
              <input type="number" id="eb-score-pct" min="0" max="100" step="0.5" aria-label="Valgfri poengprosent" placeholder="Valgfri poeng %" value="${saved.scorePct != null ? esc(saved.scorePct) : ''}" style="width:142px;min-height:36px;padding:6px 10px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font-size:13px">
            </div>

            <div class="eb-grade-pills" id="eb-grade-pills" role="group" aria-label="Velg eksamenskarakter">
              ${gradeOptions.map((o) => `<button type="button" class="eb-grade-choice ${o.cls}${o.fail ? ' is-fail' : ''}${chosenGrade === o.value ? ' active' : ''}" data-grade-val="${esc(o.value)}" aria-pressed="${chosenGrade === o.value ? 'true' : 'false'}">${esc(o.label)}</button>`).join('')}
            </div>

            <div id="eb-percentile-slot"></div>

            <div class="eb-rate-grid">
              ${rateConfigs.map((rc) => `
                <div class="eb-rate-pills-group" data-rate-group="${rc.key}">
                  <span class="eb-rate-label">${esc(rc.label)}</span>
                  <div class="eb-rate-pills" role="group" aria-label="${esc(rc.label)}">
                    ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="eb-rate-pill" data-rate-key="${rc.key}" data-rate-val="${n}" aria-pressed="false">${n}</button>`).join('')}
                  </div>
                  <div class="eb-rate-poles"><span>${esc(rc.lo)}</span><span>${esc(rc.hi)}</span></div>
                </div>
              `).join('')}
            </div>

            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
              <button type="submit" class="primary-btn" id="eb-grade-submit">${saved.grade ? 'Oppdater anonym karakter' : 'Lagre anonym karakter'}</button>
              <span id="eb-grade-status" class="muted" style="font-size:12px"></span>
            </div>
            <p class="eb-privacy-note">
              Personvern: Lagres kun med en kryptert enveis-hash (HMAC-SHA-256) slik at du kan endre karakteren din uten dobbeltelling — ingen profil-ID, e-post, navn eller IP lagres i karaktertabellen. Kull-fordeling vises først når minst 5 studenter har rapportert.
            </p>
          </form>
        </div>

        <div class="eb-tab-panel" role="tabpanel" id="eb-panel-pensum" aria-labelledby="eb-tab-btn-pensum"${startTab !== 'pensum' ? ' hidden' : ''}>
          <section class="eb-section-box eb-official-pensum-section" id="eb-official-pensum-slot" aria-live="polite"></section>

          <section class="eb-section-box eb-manual-book-section">
            <h3 class="eb-section-title">
              <span>Søk etter annen bok eller ISBN-13</span>
              <span class="muted" style="font-weight:500;font-size:11.5px">Norli · ARK · Oria · NB.no · brukt</span>
            </h3>
            <div>
              <label for="eb-book-q" class="eb-sr-only">Søk etter annen bok eller ISBN-13</label>
              <form class="eb-book-form" id="eb-book-form">
                <input type="search" id="eb-book-q" value="${esc(initialManualInputVal)}" placeholder="Tittel eller ISBN-13 (f.eks. 9781292411552)…">
                <button type="submit" class="primary-btn">Søk bok</button>
              </form>
            </div>
            <div id="eb-prices-slot" class="eb-prices-slot" aria-live="polite"></div>
            <div id="eb-nb-slot"></div>
            <div class="eb-source-grid" id="eb-sources-slot">${renderSourcesHtml(defaultBookQuery, primaryBook)}</div>
            <p class="muted" style="margin:0;font-size:12px;line-height:1.45">
              Har du allerede din egen kjøpte PDF? Dra og slipp den privat inn i <a href="./">Study-OS</a> for lokal side-ved-side-lesing mens du løser oppgaver (filer forlater aldri nettleseren din).
            </p>
          </section>
        </div>
      </div>
    `;

    wireDistributionChart(dlg.querySelector('#eb-main-dist-slot'));
    wireDualTrendChart(dlg.querySelector('#eb-main-trend-slot'));

    let liveLoaded = false;
    let pensumLoaded = false;
    let pensumSyncing = false;
    let manualBookSearched = false;
    let fallbackPricesStarted = false;
    let currentPensumData = null;
    let activePensumTermIdx = 0;

    const examFormatSlot = dlg.querySelector('#eb-exam-format-slot');
    const liveSlot = dlg.querySelector('#eb-live-cohort-slot');
    const officialPensumSlot = dlg.querySelector('#eb-official-pensum-slot');
    const pricesSlot = dlg.querySelector('#eb-prices-slot');
    const nbSlot = dlg.querySelector('#eb-nb-slot');
    const ratingTile = dlg.querySelector('#eb-kpi-rating-tile');
    const bookForm = dlg.querySelector('#eb-book-form');
    const bookInp = dlg.querySelector('#eb-book-q');
    const sourcesSlot = dlg.querySelector('#eb-sources-slot');

    const loadExamFormat = async () => {
      if (!examFormatSlot) return;
      const cacheKey = `${course.inst}:${normCode(course.code)}`;
      const cachedFmt = getCachedExamFormat(cacheKey);
      const seedFmt = normalizeExamFormat(course.examFormat);

      if (cachedFmt) {
        renderExamFormatCard(examFormatSlot, cachedFmt, course, officialLinks);
        return;
      }

      let currentFmt = null;
      if (seedFmt) {
        currentFmt = seedFmt;
        renderExamFormatCard(examFormatSlot, seedFmt, course, officialLinks);
      } else {
        renderExamFormatLoading(examFormatSlot);
      }

      const myExamFmtSeq = ++examFormatFetchSeq;
      const apiRes = await fetchExamFormatFromApi(course.inst, course.code);
      if (openId !== detailOpenSeq || myExamFmtSeq !== examFormatFetchSeq || !examFormatSlot.isConnected || !dlg.open) {
        return;
      }

      if (apiRes && apiRes.ok === true) {
        const merged = mergeExamFormats(apiRes, seedFmt);
        if (merged) {
          setCachedExamFormat(cacheKey, merged);
          if (!currentFmt || examFormatSignature(merged) !== examFormatSignature(currentFmt)) {
            renderExamFormatCard(examFormatSlot, merged, course, officialLinks);
          }
          syncCardExamFormatPill(course, merged);
          return;
        }
      }

      if (!currentFmt) {
        renderExamFormatFallback(examFormatSlot, course, officialLinks, apiRes?.officialUrl || '');
      }
    };

    const loadBookPrices = (rawQuery) => fetchAndRenderBookPrices(rawQuery, pricesSlot, {
      courseCode: course.code,
      openSeq: openId,
      dialogEl: dlg,
    });

    const runFallbackCourseBookSearch = () => {
      if (fallbackPricesStarted || manualBookSearched) return;
      fallbackPricesStarted = true;
      const fallbackQuery = course.name || defaultBookQuery;
      if (bookInp && !bookInp.value.trim()) {
        bookInp.value = defaultBookQuery;
      }
      loadBookPrices(fallbackQuery);
      lookupNbLive(course.name || defaultBookQuery, nbSlot);
    };

    const renderOfficialPensumLoading = () => {
      if (!officialPensumSlot) return;
      officialPensumSlot.innerHTML = `
        <div class="eb-pensum-header">
          <h3 class="eb-section-title eb-pensum-heading">
            <span>Offisiell pensumliste</span>
            <span class="eb-pensum-source-pill">${esc(course.school)}</span>
          </h3>
          <span class="eb-pensum-syncing">Henter fra offisiell kilde…</span>
        </div>
        <div class="eb-pensum-skeleton" aria-busy="true" aria-label="Laster offisiell pensumliste">
          <div class="eb-pensum-skel-card">
            <div class="eb-skel-box eb-skel-line is-short"></div>
            <div class="eb-skel-box eb-skel-line is-wide"></div>
            <div class="eb-skel-box eb-skel-line is-med"></div>
          </div>
          <div class="eb-pensum-skel-card">
            <div class="eb-skel-box eb-skel-line is-short"></div>
            <div class="eb-skel-box eb-skel-line is-med"></div>
          </div>
        </div>
      `;
    };

    const renderOfficialPensumSection = (pensumData, { syncing = false, apiError = false } = {}) => {
      if (!officialPensumSlot) return;
      currentPensumData = pensumData;
      const terms = Array.isArray(pensumData?.terms) ? pensumData.terms : [];

      if (!terms.length) {
        const linksHtml = buildOfficialLinksStripHtml(pensumData, null);
        const noteTxt = pensumData?.note
          || (apiError
            ? `Kunne ikke kontakte offisiell pensumtjeneste for ${course.code} akkurat nå — bruker live Norli/ARK-søk og hurtiglenker under.`
            : `Ingen digital pensumliste registrert for ${course.code} ennå — åpne emnebeskrivelsen eller bruk live boksøk under.`);
        officialPensumSlot.innerHTML = `
          <div class="eb-pensum-header">
            <h3 class="eb-section-title eb-pensum-heading">
              <span>Offisiell pensumliste</span>
              <span class="eb-pensum-source-pill">${esc(course.school)}</span>
            </h3>
          </div>
          ${linksHtml}
          <p class="eb-pensum-empty-note">${esc(noteTxt)}</p>
        `;
        return;
      }

      if (activePensumTermIdx < 0 || activePensumTermIdx >= terms.length) {
        activePensumTermIdx = 0;
      }
      const activeTerm = terms[activePensumTermIdx];
      const books = activeTerm.books || [];
      const diff = pensumData.yearDiff;
      const isViewingCurrent = activePensumTermIdx === 0;
      const isViewingPrevious = activePensumTermIdx === 1;

      const linksHtml = buildOfficialLinksStripHtml(pensumData, activeTerm);
      const diffHtml = buildYearDiffBannerHtml(pensumData, activeTerm);
      const termSwitcherHtml = terms.length >= 2
        ? `<div class="eb-term-switcher" role="tablist" aria-label="Velg studieår">
            ${terms.map((t, idx) => {
              const active = idx === activePensumTermIdx;
              return `<button type="button" class="eb-term-tab${active ? ' active' : ''}" role="tab" aria-selected="${active ? 'true' : 'false'}" data-pensum-term-idx="${idx}">
                <span>${esc(formatTermTabLabel(t, idx))}</span>
                <span class="eb-term-cnt">${fmtInt(t.books.length)}</span>
              </button>`;
            }).join('')}
          </div>`
        : '';

      const cardsHtml = books.map((b, idx) => {
        const metaLine = [b.author, b.edition, b.pubYear, b.publisher].filter(Boolean).join(' · ');
        const qObj = prepareBookPriceQuery({ isbn: b.isbn13 || '', title: b.title }, course.code);
        const isCached = Boolean(qObj.cacheKey && (bookPricesCache.has(qObj.cacheKey) || bookPricesInflight.has(qObj.cacheKey)));
        const needsManualCheck = idx >= 4 && !isCached;

        let diffTagHtml = '';
        if (diff?.status === 'updated') {
          if (isViewingCurrent && (diff.added || []).some((x) => booksLikelyMatch(b, x))) {
            diffTagHtml = '<span class="eb-book-diff-tag is-new">Ny i år</span>';
          } else if (isViewingPrevious && (diff.removed || []).some((x) => booksLikelyMatch(b, x))) {
            diffTagHtml = '<span class="eb-book-diff-tag is-removed">Utgått i år</span>';
          }
        }

        return `
          <article class="eb-pensum-book${b.required ? ' is-required' : ' is-recommended'}">
            <div class="eb-pensum-book-top">
              <div class="eb-pensum-book-badges">
                <span class="eb-imp-badge ${b.required ? 'is-required' : 'is-recommended'}">${esc(b.importance)}</span>
                ${b.freeOerUrl ? `<a class="eb-oer-badge" href="${esc(b.freeOerUrl)}" target="_blank" rel="noopener noreferrer">Gratis OER ↗</a>` : ''}
                ${diffTagHtml}
              </div>
              ${b.isbn ? `<span class="eb-isbn-chip">ISBN ${esc(b.isbn)}</span>` : ''}
            </div>
            <h4 class="eb-pensum-book-title">${esc(b.title)}</h4>
            ${metaLine ? `<p class="eb-pensum-book-meta">${esc(metaLine)}</p>` : ''}
            ${b.note ? `<p class="eb-pensum-book-note">${esc(b.note)}</p>` : ''}
            <div class="eb-book-live-prices-slot" data-book-price-slot="${idx}">
              ${needsManualCheck ? `<div class="eb-book-live-prices is-deferred"><button type="button" class="eb-check-price-btn" data-check-book-idx="${idx}">Sjekk live NOK-pris</button></div>` : ''}
            </div>
            ${buildBookQuickLinksHtml(b, instObj)}
          </article>
        `;
      }).join('');

      officialPensumSlot.innerHTML = `
        <div class="eb-pensum-header">
          <h3 class="eb-section-title eb-pensum-heading">
            <span>Offisiell pensumliste</span>
            <span class="eb-pensum-source-pill">${esc(pensumData.sourceLabel || 'Emnebase')}</span>
          </h3>
          ${syncing ? '<span class="eb-pensum-syncing">Sjekker oppdateringer…</span>' : ''}
        </div>
        <div id="eb-pensum-total-pill" class="eb-pensum-total-pill" hidden></div>
        ${termSwitcherHtml}
        ${linksHtml}
        ${diffHtml}
        <div class="eb-pensum-books">${cardsHtml}</div>
        ${pensumData.note ? `<p class="eb-pensum-api-note">${esc(pensumData.note)}</p>` : ''}
      `;

      // Sync quick-sources directory below with the active term's first official book unless user searched manually
      if (!manualBookSearched && books.length && sourcesSlot) {
        const firstBook = books[0];
        sourcesSlot.innerHTML = renderSourcesHtml(firstBook.isbn13 || firstBook.isbn || firstBook.title, firstBook);
        if (bookInp && bookInp.value.trim() === defaultBookQuery && document.activeElement !== bookInp) {
          bookInp.value = '';
        }
      }

      // Wire term toggle tabs (click + keyboard navigation)
      const termTabs = [...officialPensumSlot.querySelectorAll('[data-pensum-term-idx]')];
      const selectTermTab = (nextIdx, focusAfter = false) => {
        if (!Number.isInteger(nextIdx) || nextIdx < 0 || nextIdx >= terms.length || nextIdx === activePensumTermIdx) return;
        activePensumTermIdx = nextIdx;
        renderOfficialPensumSection(currentPensumData, { syncing: pensumSyncing });
        if (focusAfter) {
          officialPensumSlot.querySelector(`[data-pensum-term-idx="${nextIdx}"]`)?.focus();
        }
      };
      termTabs.forEach((btn, idx) => {
        btn.addEventListener('click', () => selectTermTab(Number(btn.dataset.pensumTermIdx), false));
        btn.addEventListener('keydown', (ev) => {
          if (ev.key === 'ArrowRight') {
            ev.preventDefault();
            selectTermTab((idx + 1) % termTabs.length, true);
          } else if (ev.key === 'ArrowLeft') {
            ev.preventDefault();
            selectTermTab((idx - 1 + termTabs.length) % termTabs.length, true);
          }
        });
      });

      // Track live NOK prices across required books in active term for #eb-pensum-total-pill
      const resolvedPrices = new Map();
      const requiredIndices = books
        .map((b, i) => (b.required !== false ? i : -1))
        .filter((i) => i >= 0);
      const targetIndices = requiredIndices.length ? requiredIndices : books.map((_, i) => i);
      const targetSet = new Set(targetIndices);

      const updateTotalCostPill = () => {
        const pillEl = officialPensumSlot.querySelector('#eb-pensum-total-pill');
        if (!pillEl) return;
        let sumNok = 0;
        let pricedCount = 0;
        let freeOerCount = 0;
        let pendingCount = 0;
        const stores = new Set();

        for (const idx of targetIndices) {
          const b = books[idx];
          if (isSafeHttpsUrl(b.freeOerUrl)) {
            freeOerCount += 1;
            continue;
          }
          const rec = resolvedPrices.get(idx);
          if (!rec || rec.state === 'loading') {
            pendingCount += 1;
          } else if (rec.cheapestPriceNok > 0) {
            sumNok += rec.cheapestPriceNok;
            pricedCount += 1;
            if (rec.cheapestStore) stores.add(rec.cheapestStore);
          }
        }

        const paidTargetCount = targetIndices.length - freeOerCount;
        if (pricedCount > 0) {
          const storeTxt = stores.size ? [...stores].join('/') : 'Norli/ARK';
          const partialNote = pricedCount < paidTargetCount
            ? ` (${pricedCount} av ${paidTargetCount} bøker)`
            : '';
          const oerExtra = freeOerCount > 0 ? ` + ${freeOerCount} gratis OER` : '';
          pillEl.hidden = false;
          pillEl.className = 'eb-pensum-total-pill is-priced';
          pillEl.textContent = `Estimert nytt pensum${partialNote}: fra ${fmtNok(sumNok)} (${storeTxt})${oerExtra} · eller gratis via Oria`;
        } else if (freeOerCount > 0 && paidTargetCount === 0) {
          pillEl.hidden = false;
          pillEl.className = 'eb-pensum-total-pill is-free';
          pillEl.textContent = 'Pensum: 0 kr · Gratis Open Access (OER)';
        } else if (pendingCount === 0 && paidTargetCount > 0) {
          pillEl.hidden = false;
          pillEl.className = 'eb-pensum-total-pill is-neutral';
          pillEl.textContent = 'Bibliotek & brukt: lån gratis via Oria eller sammenlign på Bookis/Finn.no';
        }
      };

      const triggerBookPriceFetch = (idx) => {
        const b = books[idx];
        const priceSlot = officialPensumSlot.querySelector(`[data-book-price-slot="${idx}"]`);
        if (!b || !priceSlot) return;
        resolvedPrices.set(idx, { state: 'loading', cheapestPriceNok: null, cheapestStore: '' });
        fetchAndRenderBookPrices(
          { isbn: b.isbn13 || '', title: b.title },
          priceSlot,
          {
            courseCode: course.code,
            openSeq: openId,
            dialogEl: dlg,
            skipGlobalSeq: true,
            compact: true,
            book: b,
            onResolved: (res) => {
              if (openId !== detailOpenSeq || !priceSlot.isConnected || !dlg.open) return;
              resolvedPrices.set(idx, {
                state: res?.cheapestPriceNok > 0 ? 'found' : 'empty',
                cheapestPriceNok: res?.cheapestPriceNok || null,
                cheapestStore: res?.cheapestStore || '',
              });
              if (targetSet.has(idx)) updateTotalCostPill();
            },
          }
        );
      };

      officialPensumSlot.querySelectorAll('[data-check-book-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.checkBookIdx);
          if (Number.isInteger(idx)) triggerBookPriceFetch(idx);
        });
      });

      books.forEach((b, idx) => {
        const qObj = prepareBookPriceQuery({ isbn: b.isbn13 || '', title: b.title }, course.code);
        const isCached = Boolean(qObj.cacheKey && (bookPricesCache.has(qObj.cacheKey) || bookPricesInflight.has(qObj.cacheKey)));
        if (idx < 4 || isCached) {
          triggerBookPriceFetch(idx);
        } else {
          resolvedPrices.set(idx, { state: 'idle', cheapestPriceNok: null, cheapestStore: '' });
        }
      });
      updateTotalCostPill();
    };

    const loadLiveIfNeeded = async (force = false) => {
      if (liveLoaded && !force) return;
      liveLoaded = true;
      const myLiveReq = ++liveReqSeq;
      try {
        const res = await fetch(`${API_BASE}/grades/course?inst=${encodeURIComponent(course.inst)}&code=${encodeURIComponent(normCode(course.code))}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const liveData = await res.json();
        if (openId !== detailOpenSeq || myLiveReq !== liveReqSeq || !dlg.open) return;
        if (liveSlot) {
          liveSlot.innerHTML = renderLiveCohortBlock(course, liveData, chosenGrade);
          wireDistributionChart(liveSlot);
        }
        if (ratingTile && liveData?.ratings?.unlocked) {
          ratingTile.innerHTML = buildRatingTileHtml(liveData.ratings);
          wireJumpButtons(ratingTile);
        }
      } catch {
        liveLoaded = false;
        if (openId !== detailOpenSeq || myLiveReq !== liveReqSeq || !dlg.open) return;
        if (liveSlot) {
          liveSlot.innerHTML = '<p class="muted" style="margin:0;font-size:12.5px">Kunne ikke hente sanntidstall akkurat nå — offisiell HK-dir DBH-persentil fungerer fortsatt umiddelbart under.</p>';
        }
      }
    };

    const loadPensumIfNeeded = async () => {
      if (pensumLoaded) return;
      pensumLoaded = true;

      const cacheKey = `${course.inst}:${normCode(course.code)}`;
      const cachedLive = getCachedPensum(cacheKey);
      if (cachedLive) {
        pensumSyncing = false;
        const merged = mergePensumPayloads(cachedLive, seedPensum, course);
        renderOfficialPensumSection(merged, { syncing: false });
        if (!merged.terms.length) {
          runFallbackCourseBookSearch();
        }
        return;
      }

      const hasSeed = seedPensum.terms.length > 0;
      pensumSyncing = true;
      if (hasSeed) {
        renderOfficialPensumSection(seedPensum, { syncing: true });
      } else {
        renderOfficialPensumLoading();
      }

      let apiRes;
      try {
        apiRes = await fetchPensumFromApi(course);
      } finally {
        pensumSyncing = false;
      }
      if (openId !== detailOpenSeq || !officialPensumSlot?.isConnected || !dlg.open) return;

      if (!apiRes.ok || apiRes.data?.degraded) {
        if (hasSeed) {
          officialPensumSlot.querySelector('.eb-pensum-syncing')?.remove();
        } else {
          renderOfficialPensumSection(seedPensum, { syncing: false, apiError: true });
          runFallbackCourseBookSearch();
        }
        return;
      }

      const merged = mergePensumPayloads(apiRes.data, seedPensum, course);
      if (hasSeed && pensumRenderSignature(merged) === pensumRenderSignature(currentPensumData)) {
        officialPensumSlot.querySelector('.eb-pensum-syncing')?.remove();
        return;
      }

      renderOfficialPensumSection(merged, { syncing: false });
      if (!merged.terms.length) {
        runFallbackCourseBookSearch();
      }
    };

    const tabBtns = [...dlg.querySelectorAll('.eb-tab')];
    const panels = {
      stats: dlg.querySelector('#eb-panel-stats'),
      live: dlg.querySelector('#eb-panel-live'),
      pensum: dlg.querySelector('#eb-panel-pensum'),
    };

    const activateTab = (tabName, focusBtn = false) => {
      if (!VALID_TABS.has(tabName)) return;
      activeDetailTab = tabName;
      syncUrlState();
      tabBtns.forEach((b) => {
        const active = b.dataset.tab === tabName;
        b.setAttribute('aria-selected', active ? 'true' : 'false');
        b.tabIndex = active ? 0 : -1;
        if (active && focusBtn) b.focus();
      });
      Object.entries(panels).forEach(([k, el]) => {
        if (el) el.hidden = k !== tabName;
      });
      if (tabName === 'live') loadLiveIfNeeded(false);
      if (tabName === 'pensum') loadPensumIfNeeded();
    };

    tabBtns.forEach((btn, idx) => {
      btn.addEventListener('click', () => activateTab(btn.dataset.tab, false));
      btn.addEventListener('keydown', (ev) => {
        if (ev.key === 'ArrowRight') {
          ev.preventDefault();
          activateTab(tabBtns[(idx + 1) % tabBtns.length].dataset.tab, true);
        } else if (ev.key === 'ArrowLeft') {
          ev.preventDefault();
          activateTab(tabBtns[(idx - 1 + tabBtns.length) % tabBtns.length].dataset.tab, true);
        } else if (ev.key === 'Home') {
          ev.preventDefault();
          activateTab(tabBtns[0].dataset.tab, true);
        } else if (ev.key === 'End') {
          ev.preventDefault();
          activateTab(tabBtns[tabBtns.length - 1].dataset.tab, true);
        }
      });
    });

    const wireJumpButtons = (scope) => {
      scope.querySelectorAll('[data-jump-tab]').forEach((btn) => {
        btn.addEventListener('click', () => activateTab(btn.dataset.jumpTab, false));
      });
    };
    wireJumpButtons(dlg);

    dlg.querySelector('#eb-detail-close')?.addEventListener('click', () => dlg.close());
    dlg.querySelector('#eb-detail-copy')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const shareUrl = `${window.location.origin}${buildCurrentShareUrl({ course: course.id, tab: activeDetailTab })}`;
      const ok = await copyText(shareUrl);
      if (ok) {
        btn.textContent = 'Kopiert ✓';
        setTimeout(() => { btn.textContent = 'Kopier lenke'; }, 1800);
      }
    });
    dlg.querySelector('#eb-detail-compare')?.addEventListener('click', (ev) => {
      toggleCompareCourse(course.id);
      const nowSelected = compareIds.includes(course.id);
      ev.currentTarget.classList.toggle('active', nowSelected);
      ev.currentTarget.setAttribute('aria-pressed', nowSelected ? 'true' : 'false');
      ev.currentTarget.textContent = nowSelected ? '✓ Valgt' : '+ Sammenlign';
    });

    // Tab 2: Percentile preview, grade buttons & 1-5 segmented rating pills
    const percSlot = dlg.querySelector('#eb-percentile-slot');
    const statusEl = dlg.querySelector('#eb-grade-status');
    const submitBtn = dlg.querySelector('#eb-grade-submit');

    const updatePercentilePreview = (g) => {
      if (!percSlot) return;
      if (!g) {
        percSlot.innerHTML = '';
        return;
      }
      const res = computeOfficialPercentile(course, g);
      if (!res) {
        percSlot.innerHTML = '';
        return;
      }
      percSlot.innerHTML = `<div class="eb-percentile-box">
        <strong>${esc(res.headline)}</strong>
        <div class="muted" style="font-size:12px;margin-top:3px">${esc(res.detail)}</div>
      </div>`;
    };

    if (chosenGrade) updatePercentilePreview(chosenGrade);

    dlg.querySelectorAll('[data-grade-val]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chosenGrade = btn.dataset.gradeVal || '';
        dlg.querySelectorAll('[data-grade-val]').forEach((b) => {
          const on = b === btn;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        updatePercentilePreview(chosenGrade);
      });
    });

    dlg.querySelectorAll('[data-rate-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.rateKey;
        const val = Number(btn.dataset.rateVal);
        rateState[key] = rateState[key] === val ? null : val;
        dlg.querySelectorAll(`[data-rate-key="${key}"]`).forEach((b) => {
          const on = Number(b.dataset.rateVal) === rateState[key];
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      });
    });

    dlg.querySelector('#eb-grade-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!chosenGrade) {
        if (statusEl) statusEl.textContent = 'Velg karakteren din først.';
        return;
      }
      const term = dlg.querySelector('#eb-term-sel')?.value || '2026-H';
      const rawScore = (dlg.querySelector('#eb-score-pct')?.value || '').trim();
      const body = {
        inst: course.inst,
        courseCode: normCode(course.code),
        term,
        grade: chosenGrade,
        clientSeed: getOrCreateAnonSeed(),
      };
      if (rawScore !== '') body.scorePct = Number(rawScore);
      if (rateState.difficulty != null) body.difficulty = rateState.difficulty;
      if (rateState.workload != null) body.workload = rateState.workload;
      if (rateState.relevance != null) body.relevance = rateState.relevance;

      if (submitBtn) submitBtn.disabled = true;
      if (statusEl) statusEl.textContent = 'Lagrer anonymt…';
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

        saveLocalGradeRecord(course, {
          grade: chosenGrade,
          term,
          ...(rawScore !== '' ? { scorePct: Number(rawScore) } : {}),
          credits: course.credits || 7.5,
          title: course.name,
          school: course.school,
          updatedAt: new Date().toISOString(),
        });

        if (out.stats) {
          liveSummary[`${course.inst}:${normCode(course.code)}`] = {
            totalReports: out.stats.totalReports || 1,
            difficulty: out.stats.ratings?.difficulty ?? null,
            workload: out.stats.ratings?.workload ?? null,
            relevance: out.stats.ratings?.relevance ?? null,
          };
          renderList();
        }

        if (openId !== detailOpenSeq) return;

        // Refresh official distribution chart highlight with user's newly saved grade
        const distSlot = dlg.querySelector('#eb-main-dist-slot');
        if (distSlot) {
          distSlot.innerHTML = buildDistributionSvgChart(course, chosenGrade, null, 'official');
          wireDistributionChart(distSlot);
        }
        const liveTabBtn = dlg.querySelector('#eb-tab-btn-live');
        if (liveTabBtn) {
          const shortLbl = chosenGrade === 'PASS' ? 'B' : chosenGrade === 'FAIL' ? 'IB' : chosenGrade;
          liveTabBtn.innerHTML = `Min karakter &amp; Live kull <span class="eb-tab-dot">(${esc(shortLbl)})</span>`;
        }

        if (liveSlot && out.stats) {
          ++liveReqSeq;
          liveLoaded = true;
          liveSlot.innerHTML = renderLiveCohortBlock(course, out.stats, chosenGrade);
          wireDistributionChart(liveSlot);
          if (ratingTile && out.stats.ratings?.unlocked) {
            ratingTile.innerHTML = buildRatingTileHtml(out.stats.ratings);
            wireJumpButtons(ratingTile);
          }
        }
        if (statusEl) statusEl.textContent = 'Lagret anonymt ✓ (kan oppdateres senere ved klage)';
      } catch (err) {
        if (openId !== detailOpenSeq) return;
        if (statusEl) statusEl.textContent = err?.message || 'Kunne ikke lagre akkurat nå.';
      } finally {
        if (openId === detailOpenSeq && submitBtn) submitBtn.disabled = false;
      }
    });

    // Tab 3: Book search form, live bookstore prices & NB.no one-click ISBN lookup
    bookForm?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const val = (bookInp?.value || '').trim();
      if (!val) return;
      manualBookSearched = true;
      if (sourcesSlot) sourcesSlot.innerHTML = renderSourcesHtml(val);
      loadBookPrices(val);
      const nbQuery = extractIsbn13(val) || stripLeadingCourseCode(val, course.code) || val;
      lookupNbLive(nbQuery, nbSlot);
    });

    nbSlot?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-isbn-lookup]');
      if (!btn) return;
      const isbn = (btn.dataset.isbnLookup || '').trim();
      if (!isbn) return;
      manualBookSearched = true;
      if (bookInp) bookInp.value = isbn;
      if (sourcesSlot) sourcesSlot.innerHTML = renderSourcesHtml(isbn);
      loadBookPrices(isbn);
      pricesSlot?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    });

    if (!dlg.open) dlg.showModal();
    loadExamFormat();
    if (startTab === 'live') loadLiveIfNeeded(false);
    if (startTab === 'pensum') loadPensumIfNeeded();
  }

  /* =========================================================================
   * Side-by-Side 2–3 Course Comparator (#eb-compare-bar + #eb-compare-dialog)
   * ========================================================================= */
  function toggleCompareCourse(courseId) {
    if (!courseById.has(courseId)) return;
    const idx = compareIds.indexOf(courseId);
    if (idx >= 0) {
      compareIds.splice(idx, 1);
    } else {
      if (compareIds.length >= MAX_COMPARE) {
        showToast('Maks 3 emner kan sammenlignes samtidig — fjern ett først.');
        return;
      }
      compareIds.push(courseId);
    }
    renderCompareBar();
    renderList();
    syncUrlState();
  }

  function renderCompareBar() {
    const bar = document.getElementById('eb-compare-bar');
    if (!bar) return;

    const selected = compareIds.map((id) => courseById.get(id)).filter(Boolean);
    if (!selected.length) {
      bar.hidden = true;
      bar.innerHTML = '';
      document.body.classList.remove('has-compare-bar');
      return;
    }

    document.body.classList.add('has-compare-bar');
    bar.hidden = false;
    const canCompare = selected.length >= 2;

    bar.innerHTML = `
      <div class="eb-compare-bar-inner">
        <div class="eb-compare-chips">
          <span class="eb-compare-title">Sammenlign (${selected.length}/${MAX_COMPARE})</span>
          ${selected.map((c, i) => `
            <span class="eb-compare-chip">
              <i class="eb-series-dot" style="background:${COMPARE_COLORS[i]}"></i>
              <strong>${esc(c.code)}</strong>
              <span class="eb-compare-chip-uni">${esc(c.school)}</span>
              <button type="button" class="eb-chip-remove" data-rm-compare="${esc(c.id)}" aria-label="Fjern ${esc(c.code)}">&times;</button>
            </span>
          `).join('')}
        </div>
        <div class="eb-compare-bar-actions">
          <button type="button" class="primary-btn eb-btn-sm" id="eb-compare-open" ${canCompare ? '' : 'disabled'} title="${canCompare ? 'Åpne sammenligning side-om-side' : 'Velg minst 2 emner for å sammenligne'}">Sammenlign nå (${selected.length})</button>
          <button type="button" class="ghost-btn eb-btn-sm" id="eb-compare-copy">Kopier lenke</button>
          <button type="button" class="ghost-btn eb-btn-sm" id="eb-compare-clear">Tøm</button>
        </div>
      </div>
    `;

    bar.querySelectorAll('[data-rm-compare]').forEach((btn) => {
      btn.addEventListener('click', () => toggleCompareCourse(btn.dataset.rmCompare));
    });
    bar.querySelector('#eb-compare-open')?.addEventListener('click', () => openCompareModal());
    bar.querySelector('#eb-compare-copy')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const url = `${window.location.origin}${buildCurrentShareUrl({ course: '', compare: compareIds })}`;
      if (await copyText(url)) {
        btn.textContent = 'Kopiert ✓';
        setTimeout(() => { btn.textContent = 'Kopier lenke'; }, 1800);
      }
    });
    bar.querySelector('#eb-compare-clear')?.addEventListener('click', () => {
      compareIds = [];
      renderCompareBar();
      renderList();
      syncUrlState();
    });
  }

  function buildCompareGroupedDistSvg(courses) {
    const anyAf = courses.some((c) => c.scale === 'A-F' && Array.isArray(c.dist) && c.dist.length === 6);
    const buckets = anyAf ? GRADE_LABELS : ['Bestått', 'Ikke bestått'];

    const series = courses.map((c, idx) => {
      const color = COMPARE_COLORS[idx % COMPARE_COLORS.length];
      let pcts;
      if (anyAf) {
        if (c.scale === 'A-F' && Array.isArray(c.dist) && c.dist.length === 6) {
          const tot = Math.max(1, c.dist.reduce((a, b) => a + b, 0));
          pcts = c.dist.map((v) => (v / tot) * 100);
        } else {
          pcts = [0, 0, 0, 0, 0, Number(c.failPct || 0)];
        }
      } else {
        const pass = Number(c.dist?.[0] || 0);
        const fail = Number(c.dist?.[1] || 0);
        const tot = Math.max(1, pass + fail);
        pcts = [(pass / tot) * 100, (fail / tot) * 100];
      }
      return { course: c, color, pcts };
    });

    const maxPct = Math.max(10, ...series.flatMap((s) => s.pcts));
    const axisMax = maxPct <= 35 ? 40 : maxPct <= 55 ? 60 : maxPct <= 75 ? 80 : 100;
    const ticks = axisMax === 40 ? [0, 20, 40] : axisMax === 60 ? [0, 30, 60] : axisMax === 80 ? [0, 40, 80] : [0, 25, 50, 75, 100];

    const W = 580;
    const H = 230;
    const padL = 44;
    const padR = 16;
    const padT = 20;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const baseY = padT + plotH;

    const gridSvg = ticks.map((t) => {
      const y = +(baseY - (t / axisMax) * plotH).toFixed(1);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="eb-svg-grid${t === 0 ? ' is-base' : ''}" />
        <text x="${padL - 8}" y="${y + 3.5}" text-anchor="end" class="eb-svg-axis-lbl">${t}%</text>`;
    }).join('');

    const slotW = plotW / buckets.length;
    const nSeries = series.length;
    const innerPad = 4;
    const barW = Math.min(24, (slotW * 0.72 - innerPad * (nSeries - 1)) / nSeries);
    const groupW = barW * nSeries + innerPad * (nSeries - 1);

    const readoutForBucket = (bIdx) => {
      const parts = series.map((s) => {
        if (anyAf && s.course.scale !== 'A-F') {
          return `${s.course.code} (B/IB: stryk ${Number(s.course.failPct || 0).toFixed(1)}%)`;
        }
        return `${s.course.code}: ${s.pcts[bIdx].toFixed(1)}%`;
      });
      return `${anyAf ? `Karakter ${buckets[bIdx]}` : buckets[bIdx]} — ${parts.join(' · ')}`;
    };

    const defaultBucket = anyAf ? 2 : 0;
    const groupsSvg = buckets.map((lbl, bIdx) => {
      const cx = padL + slotW * (bIdx + 0.5);
      const startX = cx - groupW / 2;
      const readout = readoutForBucket(bIdx);
      const rects = series.map((s, sIdx) => {
        const bx = +(startX + sIdx * (barW + innerPad)).toFixed(1);
        const val = s.pcts[bIdx];
        const bh = Math.max(val > 0 ? 3 : 1.5, +((val / axisMax) * plotH).toFixed(1));
        const by = +(baseY - bh).toFixed(1);
        return `<rect x="${bx}" y="${by}" width="${barW.toFixed(1)}" height="${bh}" rx="4" fill="${s.color}" class="eb-svg-bar" />`;
      }).join('');

      return `<g class="eb-svg-bar-group${bIdx === defaultBucket ? ' is-active' : ''}" tabindex="0" role="button" aria-label="${esc(readout)}" data-readout="${esc(readout)}">
        <rect x="${(cx - slotW / 2 + 2).toFixed(1)}" y="${padT - 8}" width="${Math.max(10, slotW - 4).toFixed(1)}" height="${plotH + padB + 4}" fill="transparent" />
        ${rects}
        <text x="${cx.toFixed(1)}" y="${(baseY + 20).toFixed(1)}" text-anchor="middle" class="eb-svg-grade-lbl">${esc(lbl)}</text>
      </g>`;
    }).join('');

    const legendHtml = series.map((s) =>
      `<span class="eb-legend-item"><i class="eb-series-dot" style="background:${s.color}"></i>${esc(s.course.code)} <span class="muted">(${esc(s.course.school)})</span></span>`
    ).join('');

    const mixedNote = anyAf && courses.some((c) => c.scale !== 'A-F')
      ? '<p class="muted" style="margin:0;font-size:11.5px">Merk: Bestått/IB-emner vises kun på strykandel (F-kolonnen) i A–F-fordelingen.</p>'
      : '';

    return `<div class="eb-svg-chart-wrap" data-dist-chart="compare-dist">
      <div class="eb-trend-head-bar">
        <div class="eb-chart-readout" data-chart-readout>${esc(readoutForBucket(defaultBucket))}</div>
        <div class="eb-chart-legend">${legendHtml}</div>
      </div>
      <svg class="eb-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sammenligning av karakterfordeling">
        ${gridSvg}
        ${groupsSvg}
      </svg>
      ${mixedNote}
    </div>`;
  }

  function buildCompareTrendOverlaySvg(courses) {
    const yearSet = new Set();
    const afEligible = courses.some((c) => c.scale === 'A-F' && (c.hist || []).some((h) => h[1] != null));

    const maps = courses.map((c, idx) => {
      const m = new Map();
      for (const row of (c.hist || [])) {
        if (!Array.isArray(row) || row.length < 4) continue;
        const yr = Number(row[0]);
        if (!Number.isFinite(yr)) continue;
        yearSet.add(yr);
        const avg = row[1] != null && Number.isFinite(Number(row[1])) ? Number(row[1]) : null;
        const fail = Number.isFinite(Number(row[2])) ? Number(row[2]) : 0;
        const tot = Number.isFinite(Number(row[3])) ? Number(row[3]) : 0;
        m.set(yr, { yr, avg, fail, passPct: Math.max(0, 100 - fail), tot });
      }
      return { course: c, color: COMPARE_COLORS[idx % COMPARE_COLORS.length], byYear: m };
    });

    const years = [...yearSet].sort((a, b) => a - b);
    if (years.length < 2) {
      return '<p class="muted" style="margin:0;font-size:13px">Ikke nok flerårige data til å tegne trend-sammenligning.</p>';
    }

    const W = 580;
    const H = 215;
    const padL = 44;
    const padR = 22;
    const padT = 20;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const baseY = padT + plotH;

    const xPad = Math.min(plotW * 0.25, 18);
    const innerW = Math.max(1, plotW - xPad * 2);
    const xForIdx = (i) => +(padL + xPad + (years.length === 1 ? innerW / 2 : (i / (years.length - 1)) * innerW)).toFixed(1);
    const yForVal = (val) => afEligible
      ? +(baseY - (Math.max(0, Math.min(5, val)) / 5) * plotH).toFixed(1)
      : +(baseY - (Math.max(0, Math.min(100, val)) / 100) * plotH).toFixed(1);

    let gridSvg = '';
    if (afEligible) {
      [[0, 'F'], [1, 'E'], [2, 'D'], [3, 'C'], [4, 'B'], [5, 'A']].forEach(([v, lbl]) => {
        const y = yForVal(v);
        gridSvg += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="eb-svg-grid${v === 0 ? ' is-base' : ''}" />
          <text x="${padL - 9}" y="${y + 3.5}" text-anchor="end" class="eb-svg-axis-lbl is-strong">${lbl}</text>`;
      });
    } else {
      [0, 25, 50, 75, 100].forEach((v) => {
        const y = yForVal(v);
        gridSvg += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="eb-svg-grid${v === 0 ? ' is-base' : ''}" />
          <text x="${padL - 8}" y="${y + 3.5}" text-anchor="end" class="eb-svg-axis-lbl">${v}%</text>`;
      });
    }

    const xs = years.map((_, i) => xForIdx(i));
    const linesSvg = maps.map((s) => {
      const pts = [];
      years.forEach((yr, i) => {
        const rec = s.byYear.get(yr);
        if (!rec) return;
        const val = afEligible ? rec.avg : rec.passPct;
        if (val == null || !Number.isFinite(val)) return;
        pts.push({ x: xs[i], y: yForVal(val) });
      });
      if (!pts.length) return '';
      const d = pts.length >= 2 ? pts.map((p, k) => `${k === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ') : '';
      const circles = pts.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="${s.color}" stroke="var(--panel)" stroke-width="2" />`).join('');
      return `${d ? `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />` : ''}${circles}`;
    }).join('');

    const readoutForYear = (yr) => {
      const parts = maps.map((s) => {
        const rec = s.byYear.get(yr);
        if (!rec) return `${s.course.code}: —`;
        if (afEligible) {
          return rec.avg != null
            ? `${s.course.code}: ${rec.avg.toFixed(2)} (${letterFromAvg(rec.avg)})`
            : `${s.course.code}: B/IB (stryk ${rec.fail.toFixed(1)}%)`;
        }
        return `${s.course.code}: Bestått ${rec.passPct.toFixed(1)}%`;
      });
      return `${yr} — ${parts.join(' · ')}`;
    };

    const defaultYrIdx = years.length - 1;
    const yearColsSvg = years.map((yr, i) => {
      const cx = xs[i];
      const rawLeft = i === 0 ? padL : (xs[i - 1] + xs[i]) / 2;
      const rawRight = i === years.length - 1 ? (W - padR) : (xs[i] + xs[i + 1]) / 2;
      const hitX = Math.max(padL, Math.min(W - padR, rawLeft));
      const hitRight = Math.max(hitX, Math.min(W - padR, rawRight));
      const hitW = Math.max(1, hitRight - hitX);
      const readout = readoutForYear(yr);
      return `<g class="eb-svg-year-pt${i === defaultYrIdx ? ' is-active' : ''}" tabindex="0" role="button" aria-label="${esc(readout)}" data-yr-idx="${i}" data-readout="${esc(readout)}">
        <rect x="${hitX.toFixed(1)}" y="${padT - 8}" width="${hitW.toFixed(1)}" height="${plotH + padB + 4}" fill="transparent" />
        <line x1="${cx}" y1="${padT}" x2="${cx}" y2="${baseY}" class="eb-svg-guide" />
        <text x="${cx}" y="${(baseY + 20).toFixed(1)}" text-anchor="middle" class="eb-svg-yr-lbl">${yr}</text>
      </g>`;
    }).join('');

    const legendHtml = maps.map((s) =>
      `<span class="eb-legend-item"><i class="eb-series-dot" style="background:${s.color}"></i>${esc(s.course.code)}</span>`
    ).join('');

    return `<div class="eb-svg-chart-wrap" data-trend-chart>
      <div class="eb-trend-head-bar">
        <div class="eb-chart-readout" data-trend-readout>${esc(readoutForYear(years[defaultYrIdx]))}</div>
        <div class="eb-chart-legend">${legendHtml}</div>
      </div>
      <svg class="eb-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="5-års trend-sammenligning">
        ${gridSvg}
        ${yearColsSvg}
        ${linesSvg}
      </svg>
    </div>`;
  }

  function openCompareModal() {
    const courses = compareIds.map((id) => courseById.get(id)).filter(Boolean);
    if (courses.length < 2) {
      showToast('Velg minst 2 emner for å sammenligne.');
      return;
    }

    let dlg = document.getElementById('eb-compare-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'eb-compare-dialog';
      dlg.className = 'eb-dialog is-compare';
      dlg.setAttribute('aria-labelledby', 'eb-compare-title');
      dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
      document.body.appendChild(dlg);
    } else {
      dlg.setAttribute('aria-labelledby', 'eb-compare-title');
    }

    const distStats = courses.map(getDistStats);
    const numericAvgs = courses.map((c) => (c.avg != null && Number.isFinite(Number(c.avg)) ? Number(c.avg) : null));
    const validAvgs = numericAvgs.filter((v) => v !== null);
    const maxAvg = validAvgs.length >= 2 ? Math.max(...validAvgs) : null;
    const minAvg = validAvgs.length >= 2 ? Math.min(...validAvgs) : null;
    const bestAvg = maxAvg !== null && minAvg !== null && (maxAvg - minAvg) >= 0.05 ? maxAvg : null;

    const failVals = courses.map((c) => Number(c.failPct || 0));
    const failSpread = Math.max(...failVals) - Math.min(...failVals);
    const lowestFail = failSpread > 0.05 ? Math.min(...failVals) : null;
    const highestFail = failSpread > 0.05 ? Math.max(...failVals) : null;

    const abVals = distStats.map((s) => (s.isAf ? s.abPct : s.passPct));
    const bestAb = Math.max(...abVals) - Math.min(...abVals) > 0.5 ? Math.max(...abVals) : null;

    dlg.innerHTML = `
      <div class="eb-dlg-head">
        <div>
          <span class="eyebrow">Side-om-side sammenligning · HK-dir DBH</span>
          <h2 class="eb-dlg-title" id="eb-compare-title">${courses.map((c) => esc(c.code)).join(' vs. ')}</h2>
        </div>
        <div class="eb-dlg-head-actions">
          <button type="button" class="ghost-btn eb-btn-sm" id="eb-cmp-copy">Kopier lenke</button>
          <button type="button" class="ghost-btn eb-btn-sm" id="eb-cmp-close" aria-label="Lukk">Lukk</button>
        </div>
      </div>

      <div class="eb-dlg-body">
        <div class="eb-compare-table-wrap">
          <table class="eb-compare-table">
            <thead>
              <tr>
                <th>Nøkkeltall</th>
                ${courses.map((c, idx) => `
                  <th>
                    <div class="eb-cmp-th">
                      <span class="eb-cmp-code-row"><i class="eb-series-dot" style="background:${COMPARE_COLORS[idx]}"></i><strong>${esc(c.code)}</strong></span>
                      <button type="button" class="eb-cmp-name-btn" data-cmp-open="${esc(c.id)}">${esc(c.name)}</button>
                    </div>
                  </th>
                `).join('')}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>Lærested</th>
                ${courses.map((c) => `<td>${esc(c.school)}</td>`).join('')}
              </tr>
              <tr>
                <th>Studiepoeng</th>
                ${courses.map((c) => `<td>${c.credits ? `${esc(c.credits)} stp` : '—'}</td>`).join('')}
              </tr>
              <tr>
                <th>Semester</th>
                ${courses.map((c) => `<td>${esc(c.sem || '—')}</td>`).join('')}
              </tr>
              <tr>
                <th>Snittkarakter</th>
                ${courses.map((c, i) => {
                  const isBest = bestAvg !== null && numericAvgs[i] === bestAvg;
                  const gCls = gradeCssClass(c.grade);
                  return `<td class="${isBest ? 'eb-best-cell' : ''}">
                    <span class="eb-mini-grade ${gCls}">${esc(c.grade)}</span>
                    ${c.avg != null ? ` <strong>${Number(c.avg).toFixed(2)}</strong>` : ''}
                    ${isBest ? ' <span class="eb-best-tag">Høyest</span>' : ''}
                  </td>`;
                }).join('')}
              </tr>
              <tr>
                <th>Strykprosent</th>
                ${courses.map((c, i) => {
                  const v = failVals[i];
                  const isBest = lowestFail !== null && v === lowestFail;
                  const isWorst = highestFail !== null && v === highestFail;
                  return `<td class="${isBest ? 'eb-best-cell' : isWorst ? 'eb-worst-cell' : ''}">
                    <strong>${v.toFixed(1)}%</strong>
                    ${isBest ? ' <span class="eb-best-tag">Lavest</span>' : ''}
                    ${isWorst ? ' <span class="eb-worst-tag">Høyest</span>' : ''}
                  </td>`;
                }).join('')}
              </tr>
              <tr>
                <th>A + B / Bestått</th>
                ${courses.map((c, i) => {
                  const v = abVals[i];
                  const isBest = bestAb !== null && v === bestAb;
                  return `<td class="${isBest ? 'eb-best-cell' : ''}">
                    <strong>${v.toFixed(1)}%</strong>
                    <span class="muted" style="font-size:11px">${distStats[i].isAf ? ' A+B' : ' bestått'}</span>
                  </td>`;
                }).join('')}
              </tr>
              <tr>
                <th>Kandidater (DBH)</th>
                ${courses.map((c) => `<td>${fmtInt(c.total)}</td>`).join('')}
              </tr>
              <tr>
                <th>Studentvurdering</th>
                ${courses.map((c) => {
                  const lv = liveSummary[`${c.inst}:${normCode(c.code)}`];
                  if (lv && (lv.difficulty != null || lv.workload != null || lv.relevance != null)) {
                    const p = [];
                    if (lv.difficulty != null) p.push(`Nivå ${Number(lv.difficulty).toFixed(1)}`);
                    if (lv.workload != null) p.push(`Arb. ${Number(lv.workload).toFixed(1)}`);
                    if (!p.length && lv.relevance != null) p.push(`Rel. ${Number(lv.relevance).toFixed(1)}`);
                    return `<td>${esc(p.join(' · '))}</td>`;
                  }
                  return '<td class="muted">—</td>';
                }).join('')}
              </tr>
              <tr>
                <th>Øving / Handling</th>
                ${courses.map((c) => {
                  const safeAppUrl = isSafeRelativeOrHttps(c.practice?.appUrl) ? c.practice.appUrl.trim() : './?view=course';
                  return `<td>${
                    c.practice
                      ? `<a class="primary-btn eb-btn-sm" href="${esc(safeAppUrl)}" rel="nofollow">Øv gratis (${fmtInt(c.practice.questions)}) →</a>`
                      : `<a class="ghost-btn eb-btn-sm" href="./?view=course" rel="nofollow">Synk Canvas →</a>`
                  }</td>`;
                }).join('')}
              </tr>
            </tbody>
          </table>
        </div>

        <section class="eb-section-box">
          <h3 class="eb-section-title">
            <span>Karakterfordeling side-om-side (%)</span>
            <span class="muted" style="font-weight:500;font-size:11.5px">Hold over karaktergruppe</span>
          </h3>
          <div id="eb-cmp-dist-slot">${buildCompareGroupedDistSvg(courses)}</div>
        </section>

        <section class="eb-section-box">
          <h3 class="eb-section-title">
            <span>5-års utvikling på felles akse</span>
            <span class="muted" style="font-weight:500;font-size:11.5px">HK-dir DBH (2021–2025)</span>
          </h3>
          <div id="eb-cmp-trend-slot">${buildCompareTrendOverlaySvg(courses)}</div>
        </section>
      </div>
    `;

    wireDistributionChart(dlg.querySelector('#eb-cmp-dist-slot'));
    wireDualTrendChart(dlg.querySelector('#eb-cmp-trend-slot'));

    dlg.querySelector('#eb-cmp-close')?.addEventListener('click', () => dlg.close());
    dlg.querySelector('#eb-cmp-copy')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const url = `${window.location.origin}${buildCurrentShareUrl({ course: '', compare: compareIds })}`;
      if (await copyText(url)) {
        btn.textContent = 'Kopiert ✓';
        setTimeout(() => { btn.textContent = 'Kopier lenke'; }, 1800);
      }
    });
    dlg.querySelectorAll('[data-cmp-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = courseById.get(btn.dataset.cmpOpen);
        if (target) {
          dlg.close();
          openCourseDetail(target, 'stats');
        }
      });
    });

    if (!dlg.open) dlg.showModal();
  }

  /* =========================================================================
   * Filter Pills (Universities + Majors)
   * ========================================================================= */
  function renderUniPills() {
    const pillsEl = document.getElementById('eb-uni-pills');
    if (!pillsEl || !payload) return;
    const total = payload.courses.length;
    const uniBtns = (payload.institutions || []).map((inst) => {
      const active = selectedUni === inst.code;
      return `<button type="button" class="eb-pill${active ? ' active' : ''}" data-eb-uni="${esc(inst.code)}" aria-pressed="${active ? 'true' : 'false'}">${esc(inst.short)} <span class="eb-pill-cnt">${fmtInt(inst.count)}</span></button>`;
    }).join('');
    pillsEl.innerHTML = `
      <button type="button" class="eb-pill${selectedUni === 'all' ? ' active' : ''}" data-eb-uni="all" aria-pressed="${selectedUni === 'all' ? 'true' : 'false'}">Alle <span class="eb-pill-cnt">${fmtInt(total)}</span></button>
      ${uniBtns}
      <button type="button" class="eb-pill eb-pill-practice${practiceOnly ? ' active' : ''}" id="eb-practice-only" aria-pressed="${practiceOnly ? 'true' : 'false'}">${ebIcon('star', 13)} Med Study-OS øving</button>
    `;

    pillsEl.querySelectorAll('[data-eb-uni]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedUni = btn.dataset.ebUni || 'all';
        shownLimit = PAGE_SIZE;
        renderUniPills();
        renderMajorPills();
        renderList();
        syncUrlState();
      });
    });
    pillsEl.querySelector('#eb-practice-only')?.addEventListener('click', () => {
      practiceOnly = !practiceOnly;
      shownLimit = PAGE_SIZE;
      renderUniPills();
      renderList();
      syncUrlState();
    });
  }

  function renderMajorPills() {
    const pillsEl = document.getElementById('eb-major-pills');
    if (!pillsEl || !payload) return;

    const counts = new Map();
    let uniTotal = 0;
    for (const c of payload.courses) {
      if (selectedUni !== 'all' && c.inst !== selectedUni) continue;
      uniTotal += 1;
      counts.set(c._major, (counts.get(c._major) || 0) + 1);
    }

    pillsEl.innerHTML = MAJORS.map((m) => {
      const cnt = m.id === 'all' ? uniTotal : (counts.get(m.id) || 0);
      const active = selectedMajor === m.id;
      const isEmpty = m.id !== 'all' && cnt === 0 && !active;
      return `<button type="button" class="eb-pill eb-major-pill${active ? ' active' : ''}${isEmpty ? ' is-zero' : ''}" data-eb-major="${esc(m.id)}" aria-pressed="${active ? 'true' : 'false'}">${esc(m.label)} <span class="eb-pill-cnt">${fmtInt(cnt)}</span></button>`;
    }).join('');

    pillsEl.querySelectorAll('[data-eb-major]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedMajor = btn.dataset.ebMajor || 'all';
        shownLimit = PAGE_SIZE;
        renderMajorPills();
        renderList();
        syncUrlState();
      });
    });
  }

  async function loadLiveSummary() {
    try {
      const res = await fetch(`${API_BASE}/grades/summary`);
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.courses && typeof data.courses === 'object') {
        const merged = { ...data.courses, ...liveSummary };
        for (const [k, incoming] of Object.entries(data.courses)) {
          const existing = liveSummary[k];
          if (!existing || Number(incoming?.totalReports || 0) > Number(existing?.totalReports || 0)) {
            merged[k] = incoming;
          }
        }
        liveSummary = merged;
        renderList();
      }
    } catch {}
  }

  async function init() {
    const searchEl = document.getElementById('eb-search');
    const clearBtn = document.getElementById('eb-search-clear');
    const formatEl = document.getElementById('eb-format');
    const scaleEl = document.getElementById('eb-scale');
    const sortEl = document.getElementById('eb-sort');
    const shareBtn = document.getElementById('eb-share-link');
    const moreBtn = document.getElementById('eb-load-more');
    const listEl = document.getElementById('eb-list');

    // Parse deep-link & backward-compatible URL query params
    const sp = new URLSearchParams(window.location.search);
    const qParam = (sp.get('q') || '').trim();
    const uniParam = (sp.get('uni') || '').trim().toLowerCase();
    const majorParam = (sp.get('major') || '').trim().toLowerCase();
    const sortParam = (sp.get('sort') || '').trim().toLowerCase();
    const scaleParam = (sp.get('scale') || '').trim();
    const formatParam = (sp.get('format') || '').trim().toLowerCase();
    const practiceParam = sp.get('practice') === '1';
    const courseParam = (sp.get('course') || '').trim();
    const tabParam = (sp.get('tab') || '').trim().toLowerCase();
    const compareParam = (sp.get('compare') || '').trim();
    const openReport = sp.get('report') === '1';

    if (qParam && searchEl) {
      query = qParam;
      searchEl.value = qParam;
      if (clearBtn) clearBtn.hidden = false;
    }
    if (VALID_MAJORS.has(majorParam)) selectedMajor = majorParam;
    if (VALID_SORTS.has(sortParam)) {
      sortBy = sortParam;
      if (sortEl) sortEl.value = sortBy;
    }
    if (VALID_SCALES.has(scaleParam)) {
      scaleFilter = scaleParam;
      if (scaleEl) scaleEl.value = scaleFilter;
    }
    if (VALID_FORMATS.has(formatParam)) {
      formatFilter = formatParam;
      if (formatEl) formatEl.value = formatFilter;
    }
    if (practiceParam) practiceOnly = true;

    try {
      const res = await fetch(DATA_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      payload = await res.json();
      instByCode = new Map((payload.institutions || []).map((i) => [i.code, i]));
      courseById = new Map();

      for (const c of (payload.courses || [])) {
        c._major = classifyMajor(c);
        c._codeNorm = normCode(c.code);
        c._nameLower = String(c.name || '').toLowerCase();
        const ef = c.examFormat;
        const efKw = ef
          ? `${ef.shortLabel || ''} ${ef.summary || ''} ${ef.isHomeExam ? 'hjemmeeksamen home exam' : ''} ${ef.primaryType === 'school' ? 'skoleeksamen school exam' : ''} ${ef.primaryType === 'portfolio' ? 'mappe mappevurdering portfolio' : ''} ${ef.primaryType === 'oral' ? 'muntlig oral' : ''}`
          : '';
        c._haystack = `${c.code} ${c.name} ${c.school} ${c.dept || ''} ${efKw} ${(c.pensum || []).map((p) => `${p?.title || ''} ${p?.author || ''} ${p?.isbn || ''}`).join(' ')}`.toLowerCase();
        courseById.set(c.id, c);
      }

      if (uniParam) {
        const hit = (payload.institutions || []).find((i) => i.slug === uniParam || i.short.toLowerCase() === uniParam || i.code === uniParam);
        if (hit) selectedUni = hit.code;
      }

      if (compareParam) {
        const seenCmp = new Set();
        compareIds = compareParam
          .split(',')
          .map((s) => s.trim())
          .filter((id) => {
            if (!courseById.has(id) || seenCmp.has(id)) return false;
            seenCmp.add(id);
            return true;
          })
          .slice(0, MAX_COMPARE);
      }

      renderUniPills();
      renderMajorPills();
      renderCompareBar();
      renderList();
      loadLiveSummary();

      // Handle deep links: ?course=<id>&tab=<tab> OR legacy ?q=CODE&report=1 OR ?compare=a,b
      if (courseParam) {
        const direct = courseById.get(courseParam)
          || payload.courses.find((c) => c._codeNorm === normCode(courseParam));
        if (direct) {
          const targetTab = openReport ? 'live' : (VALID_TABS.has(tabParam) ? tabParam : 'stats');
          openCourseDetail(direct, targetTab);
        }
      } else if (openReport && qParam) {
        const matches = getFiltered();
        const exact = matches.find((c) => c._codeNorm === normCode(qParam)) || matches[0];
        if (exact) openCourseDetail(exact, 'live');
      } else if (compareIds.length >= 2) {
        openCompareModal();
      }
    } catch {
      if (listEl) {
        listEl.innerHTML = '<div class="panel seo-card"><p class="muted" style="margin:0">Kunne ikke laste emnedata akkurat nå. Prøv å oppdatere siden.</p></div>';
      }
    }

    let searchTimer = null;
    searchEl?.addEventListener('input', () => {
      query = searchEl.value;
      shownLimit = PAGE_SIZE;
      if (clearBtn) clearBtn.hidden = !query.length;
      renderAutocomplete(query);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        renderList();
        syncUrlState();
      }, 90);
    });

    searchEl?.addEventListener('focus', () => {
      if (searchEl.value.trim()) renderAutocomplete(searchEl.value);
    });

    searchEl?.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown') {
        if (acCurrentMatches.length) {
          ev.preventDefault();
          moveAutocompleteSelection(1);
        }
      } else if (ev.key === 'ArrowUp') {
        if (acCurrentMatches.length) {
          ev.preventDefault();
          moveAutocompleteSelection(-1);
        }
      } else if (ev.key === 'Enter') {
        if (acActiveIndex >= 0 && acCurrentMatches[acActiveIndex]) {
          ev.preventDefault();
          const chosen = acCurrentMatches[acActiveIndex];
          closeAutocomplete();
          openCourseDetail(chosen, 'stats');
        } else {
          closeAutocomplete();
        }
      } else if (ev.key === 'Escape') {
        closeAutocomplete();
      }
    });

    clearBtn?.addEventListener('click', () => {
      if (!searchEl) return;
      searchEl.value = '';
      query = '';
      shownLimit = PAGE_SIZE;
      clearBtn.hidden = true;
      closeAutocomplete();
      renderList();
      syncUrlState();
      searchEl.focus();
    });

    document.addEventListener('click', (ev) => {
      const wrap = searchEl?.closest('.eb-search-wrap');
      if (wrap && !wrap.contains(ev.target)) {
        closeAutocomplete();
      }
    });

    // Global `/` shortcut to focus search outside inputs & dialogs
    document.addEventListener('keydown', (ev) => {
      if (ev.key !== '/' || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const active = document.activeElement;
      const tag = active?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) return;
      if (document.querySelector('dialog[open]')) return;
      if (searchEl) {
        ev.preventDefault();
        searchEl.focus();
        searchEl.select();
      }
    });

    formatEl?.addEventListener('change', () => {
      formatFilter = VALID_FORMATS.has(formatEl.value) ? formatEl.value : 'all';
      shownLimit = PAGE_SIZE;
      renderList();
      syncUrlState();
    });

    scaleEl?.addEventListener('change', () => {
      scaleFilter = VALID_SCALES.has(scaleEl.value) ? scaleEl.value : 'all';
      shownLimit = PAGE_SIZE;
      renderList();
      syncUrlState();
    });

    sortEl?.addEventListener('change', () => {
      sortBy = VALID_SORTS.has(sortEl.value) ? sortEl.value : 'popular';
      shownLimit = PAGE_SIZE;
      renderList();
      syncUrlState();
    });

    shareBtn?.addEventListener('click', async () => {
      syncUrlState();
      const ok = await copyText(window.location.href);
      if (ok) {
        shareBtn.textContent = 'Kopiert ✓';
        showToast('Delbar lenke kopiert til utklippstavlen');
        setTimeout(() => { shareBtn.textContent = 'Kopier lenke'; }, 1800);
      }
    });

    moreBtn?.addEventListener('click', () => {
      shownLimit += PAGE_SIZE;
      renderList();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
