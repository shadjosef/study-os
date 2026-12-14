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
    { id: 'all', label: 'Alle fagområder', labelEn: 'All subjects' },
    { id: 'econ', label: 'Økonomi & Finans', labelEn: 'Economics & Finance' },
    { id: 'tech', label: 'IT, Data & AI', labelEn: 'IT, Data & AI' },
    { id: 'math', label: 'Matte & Statistikk', labelEn: 'Math & Statistics' },
    { id: 'mgmt', label: 'Ledelse & Markedsføring', labelEn: 'Management & Marketing' },
    { id: 'law', label: 'Juss & Rett', labelEn: 'Law & Legal' },
    { id: 'health', label: 'Helse & Sykepleie', labelEn: 'Health & Nursing' },
    { id: 'psych', label: 'Psykologi & Ped', labelEn: 'Psychology & Education' },
    { id: 'eng', label: 'Ingeniør & Realfag', labelEn: 'Engineering & Sciences' },
    { id: 'exphil', label: 'Ex.phil & Ex.fac', labelEn: 'Ex.phil & Ex.fac' },
    { id: 'soc', label: 'Samfunn, Språk & Kultur', labelEn: 'Society, Language & Culture' },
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

  const isEn = () => (window.StudyI18n?.getLang?.() === 'en');
  const t = (nb, en) => (isEn() ? en : nb);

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

  const fmtInt = (n) => Number(n || 0).toLocaleString(isEn() ? 'en-US' : 'nb-NO');

  function localizeGrade(raw) {
    const s = String(raw ?? '').trim();
    const u = s.toUpperCase();
    if (u === 'BESTÅTT' || u === 'PASS') return t('Bestått', 'Pass');
    if (u === 'IKKE BESTÅTT' || u === 'FAIL') return t('Ikke bestått', 'Fail');
    if (u === 'B/IB') return t('B/IB', 'Pass/Fail');
    return s;
  }

  function localizeGradeShort(raw) {
    const u = String(raw ?? '').trim().toUpperCase();
    if (u === 'PASS' || u === 'BESTÅTT') return t('B', 'P');
    if (u === 'FAIL' || u === 'IKKE BESTÅTT') return t('IB', 'F');
    return String(raw ?? '').trim();
  }

  function localizeScale(raw) {
    const s = String(raw ?? '').trim();
    if (s === 'B/IB') return t('B/IB', 'Pass/Fail');
    return s;
  }

  function localizeSemester(raw) {
    const s = String(raw ?? '').trim();
    if (!s || !isEn()) return s;
    return s
      .replace(/\bVår og høst\b/gi, 'Spring & Autumn')
      .replace(/\bHøst og vår\b/gi, 'Autumn & Spring')
      .replace(/\bHøst\b/gi, 'Autumn')
      .replace(/\bVår\b/gi, 'Spring')
      .replace(/\bSommer\b/gi, 'Summer')
      .replace(/\bGjeldende pensum\b/gi, 'Current reading list')
      .replace(/\bGjeldende\b/gi, 'Current')
      .replace(/\bForrige år\b/gi, 'Previous year');
  }

  function localizeExamText(raw) {
    const s = String(raw ?? '').trim();
    if (!s) return '';
    if (isEn()) {
      return s
        .replace(/\bSkoleeksamen\b/gi, 'School Exam')
        .replace(/\bHjemmeeksamen\b/gi, 'Home Exam')
        .replace(/\bMappevurdering\b/gi, 'Portfolio')
        .replace(/\bMappeeksamen\b/gi, 'Portfolio')
        .replace(/\bMappe\b/gi, 'Portfolio')
        .replace(/\bMuntlig eksamen\b/gi, 'Oral Exam')
        .replace(/\bMuntlig\b/gi, 'Oral')
        .replace(/\bDelt vurdering\b/gi, 'Split Assessment')
        .replace(/\bOppgave\b/gi, 'Assignment')
        .replace(/\bVurdering\b/gi, 'Assessment');
    }
    return s
      .replace(/\bSchool Exam\b/gi, 'Skoleeksamen')
      .replace(/\bHome Exam\b/gi, 'Hjemmeeksamen')
      .replace(/\bPortfolio\b/gi, 'Mappe')
      .replace(/\bOral Exam\b/gi, 'Muntlig')
      .replace(/\bOral\b/gi, 'Muntlig')
      .replace(/\bAssignment\b/gi, 'Oppgave');
  }

  function localizeImportance(raw, required) {
    const s = String(raw || '').trim();
    if (!isEn()) return s || (required ? 'Obligatorisk' : 'Anbefalt');
    if (/obligatorisk|påkrevd|mandatory|required/i.test(s)) return 'Required';
    if (/anbefalt|støtte|supplerende|recommended|optional|further|bakgrunn/i.test(s)) return 'Recommended';
    return required ? 'Required' : 'Recommended';
  }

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
      examLabel: t('BI Portal · Tidligere eksamensoppgaver', 'BI Portal · Past exam papers'),
      syllabusUrl: `https://www.bi.no/finn/?q=${enc}`,
      syllabusLabel: t('BI emnebeskrivelse', 'BI course description'),
    }),
    '1150': (enc) => ({
      examUrl: `https://www.ntnu.no/studier/emner/${enc}`,
      examLabel: t('NTNU · Emneside & tidligere eksamener', 'NTNU · Course page & past exams'),
      syllabusUrl: `https://www.ntnu.no/studier/emner/${enc}#tab=omEmnet`,
      syllabusLabel: t('NTNU emnebeskrivelse', 'NTNU course description'),
    }),
    '1110': (enc, _encLower, code) => ({
      examUrl: `https://www.uio.no/?vrtx=searchuio&query=${enc}`,
      examLabel: t('UiO · Emneside & eksamensoppgaver', 'UiO · Course page & exam papers'),
      syllabusUrl: `https://www.uio.no/?vrtx=searchuio&query=${enc}`,
      syllabusLabel: t('UiO emnebeskrivelse', 'UiO course description'),
      archiveUrl: `https://www.uio.no/?vrtx=searchuio&query=${encodeURIComponent(`${code} tidligere eksamensoppgaver`)}`,
      archiveLabel: t('UiO · Eksamensarkiv (uio.no/studier/emner)', 'UiO · Exam archive (uio.no/studier/emner)'),
    }),
    '1120': (_enc, encLower) => ({
      examUrl: `https://www.uib.no/studier/emner/${encLower}`,
      examLabel: t('UiB · Emneside & eksamen', 'UiB · Course page & exam'),
      syllabusUrl: `https://www.uib.no/studier/emner/${encLower}`,
      syllabusLabel: t('UiB emnebeskrivelse', 'UiB course description'),
    }),
    '1171': (_enc, encLower) => ({
      examUrl: `https://www.uia.no/studier/emner/2026/host/${encLower}.html`,
      examLabel: t('UiA · Emnebeskrivelse & eksamen', 'UiA · Course description & exam'),
      syllabusUrl: `https://www.uia.no/studier/emner/2026/host/${encLower}.html`,
      syllabusLabel: t('UiA emnebeskrivelse', 'UiA course description'),
    }),
    '1240': (enc) => ({
      examUrl: `https://www.nhh.no/sok/?q=${enc}`,
      examLabel: t('NHH · Emneside & eksamen', 'NHH · Course page & exam'),
      syllabusUrl: `https://www.nhh.no/sok/?q=${enc}`,
      syllabusLabel: t('NHH emnesøk', 'NHH course search'),
    }),
    '1175': (enc) => ({
      examUrl: `https://student.oslomet.no/studier/-/studieinfo/emne/${enc}`,
      examLabel: t('OsloMet · Emneplan & eksamen', 'OsloMet · Course description & exam'),
      syllabusUrl: `https://student.oslomet.no/studier/-/studieinfo/emne/${enc}`,
      syllabusLabel: t('OsloMet emneplan', 'OsloMet course description'),
    }),
    '1130': (enc) => ({
      examUrl: `https://uit.no/utdanning/emner?p_searchstring=${enc}`,
      examLabel: t('UiT · Emnekatalog & eksamen', 'UiT · Course catalogue & exam'),
      syllabusUrl: `https://uit.no/utdanning/emner?p_searchstring=${enc}`,
      syllabusLabel: t('UiT emnekatalog', 'UiT course catalogue'),
    }),
    '1173': (enc) => ({
      examUrl: `https://www.nmbu.no/emner/${enc}`,
      examLabel: t('NMBU · Emneside & eksamen', 'NMBU · Course page & exam'),
      syllabusUrl: `https://www.nmbu.no/emner?search=${enc}`,
      syllabusLabel: t('NMBU emnekatalog', 'NMBU course catalogue'),
    }),
    '1160': (enc) => ({
      examUrl: `https://www.uis.no/nb/emne-og-studiesok?q=${enc}`,
      examLabel: t('UiS · Emneside & eksamen', 'UiS · Course page & exam'),
      syllabusUrl: `https://www.uis.no/nb/emne-og-studiesok?q=${enc}`,
      syllabusLabel: t('UiS emne- og studiesøk', 'UiS course search'),
    }),
    '1176': (enc) => ({
      examUrl: `https://www.usn.no/studier/studie-og-emneplaner/?q=${enc}`,
      examLabel: t('USN · Studie- og emneplaner', 'USN · Course & programme plans'),
      syllabusUrl: `https://www.usn.no/studier/studie-og-emneplaner/?q=${enc}`,
      syllabusLabel: t('USN emneplan', 'USN course description'),
    }),
    '0238': (enc) => ({
      examUrl: `https://www.hvl.no/studier/studietilbud/emne/${enc}/`,
      examLabel: t('HVL · Emneplan & eksamen', 'HVL · Course plan & exam'),
      syllabusUrl: `https://www.hvl.no/studier/studietilbud/emne/?q=${enc}`,
      syllabusLabel: t('HVL emnesøk', 'HVL course search'),
    }),
    '8253': (enc, encLower) => ({
      examUrl: `https://www.kristiania.no/studier/emnebeskrivelse/${encLower}/`,
      examLabel: t('Kristiania · Emnebeskrivelse & eksamen', 'Kristiania · Course description & exam'),
      syllabusUrl: `https://www.kristiania.no/sok/?q=${enc}`,
      syllabusLabel: t('Kristiania emnesøk', 'Kristiania course search'),
    }),
    '1174': (enc, encLower) => ({
      examUrl: `https://www.nord.no/studier/emner/${encLower}`,
      examLabel: t('Nord · Emnebeskrivelse & eksamen', 'Nord · Course description & exam'),
      syllabusUrl: `https://www.nord.no/studier/emner?q=${enc}`,
      syllabusLabel: t('Nord emnekatalog', 'Nord course catalogue'),
    }),
    '1177': (enc) => ({
      examUrl: `https://www.inn.no/studier/emner/?q=${enc}`,
      examLabel: t('INN · Emnekatalog & eksamen', 'INN · Course catalogue & exam'),
      syllabusUrl: `https://www.inn.no/studier/emner/?q=${enc}`,
      syllabusLabel: t('INN emnebeskrivelse', 'INN course description'),
    }),
    '0256': (enc) => ({
      examUrl: `https://www.hiof.no/studier/emner/?q=${enc}`,
      examLabel: t('HiØ · Emnebeskrivelse & eksamen', 'HiØ · Course description & exam'),
      syllabusUrl: `https://www.hiof.no/studier/emner/?q=${enc}`,
      syllabusLabel: t('HiØ emnekatalog', 'HiØ course catalogue'),
    }),
    '8221': (enc) => ({
      examUrl: `https://www.mf.no/studier/emner?q=${enc}`,
      examLabel: t('MF · Emnebeskrivelse & eksamen', 'MF · Course description & exam'),
      syllabusUrl: `https://www.mf.no/studier/emner?q=${enc}`,
      syllabusLabel: t('MF emnekatalog', 'MF course catalogue'),
    }),
    '8208': (enc) => ({
      examUrl: `https://www.vid.no/studier/emner/?q=${enc}`,
      examLabel: t('VID · Emnebeskrivelse & eksamen', 'VID · Course description & exam'),
      syllabusUrl: `https://www.vid.no/studier/emner/?q=${enc}`,
      syllabusLabel: t('VID emnekatalog', 'VID course catalogue'),
    }),
    '1220': (enc) => ({
      examUrl: `https://www.aho.no/no/studier/emne?q=${enc}`,
      examLabel: t('AHO · Emnebeskrivelse & eksamen', 'AHO · Course description & exam'),
      syllabusUrl: `https://www.aho.no/no/studier/emne?q=${enc}`,
      syllabusLabel: t('AHO emnekatalog', 'AHO course catalogue'),
    }),
    '1260': (enc) => ({
      examUrl: `https://www.nih.no/studier/emner/?q=${enc}`,
      examLabel: t('NIH · Emnebeskrivelse & eksamen', 'NIH · Course description & exam'),
      syllabusUrl: `https://www.nih.no/studier/emner/?q=${enc}`,
      syllabusLabel: t('NIH emnekatalog', 'NIH course catalogue'),
    }),
    '6220': (enc) => ({
      examUrl: `https://khio.no/studier?q=${enc}`,
      examLabel: t('KHiO · Studier & emneplan', 'KHiO · Studies & course plan'),
      syllabusUrl: `https://khio.no/studier?q=${enc}`,
      syllabusLabel: t('KHiO emneoversikt', 'KHiO course overview'),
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
      ...(verifiedArchive ? { archiveUrl: verifiedArchive, archiveLabel: verifiedArchiveLabel || base.archiveLabel || t('Tidligere eksamensoppgaver', 'Past exam papers') } : {}),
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
          ? t(
              `Stryk (F) utgjorde ${samePct}% av kandidatene i ${course.code} (HK-dir DBH).`,
              `Fail (F) accounted for ${samePct}% of candidates in ${course.code} (HK-dir DBH).`
            )
          : t(
              `Karakter ${g} plasserer deg i topp ${topPct}% i ${course.code} — bedre enn ${beatPct}% av ${fmtInt(total)} kandidater.`,
              `Grade ${g} puts you in the top ${topPct}% in ${course.code} — higher than ${beatPct}% of ${fmtInt(total)} candidates.`
            ),
        detail: t(
          `${samePct}% fikk også ${g}. Offisielt snitt: ${localizeGrade(course.grade)}${course.avg != null ? ` (${Number(course.avg).toFixed(2)})` : ''}, stryk ${Number(course.failPct || 0).toFixed(1)}%.`,
          `${samePct}% also earned ${g}. Official avg: ${localizeGrade(course.grade)}${course.avg != null ? ` (${Number(course.avg).toFixed(2)})` : ''}, fail rate ${Number(course.failPct || 0).toFixed(1)}%.`
        ),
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
        ? t(
            `Bestått! ${passPct}% av ${fmtInt(total)} kandidater bestod ${course.code}.`,
            `Pass! ${passPct}% of ${fmtInt(total)} candidates passed ${course.code}.`
          )
        : t(
            `Ikke bestått — ${100 - passPct}% strøk i ${course.code} (${fmtInt(total)} kandidater).`,
            `Fail — ${100 - passPct}% failed ${course.code} (${fmtInt(total)} candidates).`
          ),
      detail: t('Offisiell HK-dir DBH-statistikk for bestått/ikke bestått.', 'Official HK-dir DBH statistics for pass/fail.'),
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
      ? t(
          `Snittutvikling ${trend.earliestYr}→${trend.latestYr}: ${delta >= 0 ? '+' : ''}${delta.toFixed(2)} karakterpoeng`,
          `Avg grade trend ${trend.earliestYr}→${trend.latestYr}: ${delta >= 0 ? '+' : ''}${delta.toFixed(2)} grade points`
        )
      : t(
          `Bestått-utvikling ${trend.earliestYr}→${trend.latestYr}: ${delta >= 0 ? '+' : ''}${delta.toFixed(1)} prosentpoeng`,
          `Pass rate trend ${trend.earliestYr}→${trend.latestYr}: ${delta >= 0 ? '+' : ''}${delta.toFixed(1)} percentage points`
        );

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
        return `<div class="eb-hist" aria-label="${esc(t('Karakterfordeling A til F', 'Grade distribution A to F'))}">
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
      return `<div class="eb-hist" aria-label="${esc(t('Bestått og ikke bestått', 'Pass and fail'))}">
        <div class="eb-bar-col" title="${esc(t('Bestått', 'Pass'))}: ${pass} (${Math.round((pass / tot) * 100)}%)">
          <div class="eb-bar-track"><div class="eb-bar grade-pass" style="height:${Math.max(2, Math.round((pass / tot) * 28))}px"></div></div>
          <span class="eb-bar-lbl">${esc(t('B', 'P'))}</span>
        </div>
        <div class="eb-bar-col" title="${esc(t('Ikke bestått', 'Fail'))}: ${fail} (${Math.round((fail / tot) * 100)}%)">
          <div class="eb-bar-track"><div class="eb-bar grade-fail" style="height:${Math.max(2, Math.round((fail / tot) * 28))}px"></div></div>
          <span class="eb-bar-lbl">${esc(t('IB', 'F'))}</span>
        </div>
      </div>`;
    }

    if (course.scale === 'A-F' && Array.isArray(course.dist) && course.dist.length === 6) {
      const total = Math.max(1, course.dist.reduce((a, b) => a + b, 0));
      const maxVal = Math.max(1, ...course.dist);
      return `<div class="eb-hist" aria-label="${esc(t('Karakterfordeling A til F', 'Grade distribution A to F'))}">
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
    return `<div class="eb-hist" aria-label="${esc(t('Bestått og ikke bestått', 'Pass and fail'))}">
      <div class="eb-bar-col" title="${esc(t('Bestått', 'Pass'))}: ${pass} (${Math.round((pass / tot) * 100)}%)">
        <div class="eb-bar-track"><div class="eb-bar grade-pass" style="height:${passH}px"></div></div>
        <span class="eb-bar-lbl">${esc(t('B', 'P'))}</span>
      </div>
      <div class="eb-bar-col" title="${esc(t('Ikke bestått', 'Fail'))}: ${fail} (${Math.round((fail / tot) * 100)}%)">
        <div class="eb-bar-track"><div class="eb-bar grade-fail" style="height:${failH}px"></div></div>
        <span class="eb-bar-lbl">${esc(t('IB', 'F'))}</span>
      </div>
    </div>`;
  }

  function getDistStats(course) {
    if (course.scale === 'A-F' && Array.isArray(course.dist) && course.dist.length === 6) {
      const vals = course.dist.map((n) => Math.max(0, Number(n || 0)));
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

      // Exact discrete median (50th percentile; handles odd and even candidate totals)
      const pts = [5, 4, 3, 2, 1, 0];
      let medianLabel = '';
      let medianPoints = null;
      let medianBarKey = '';
      if (total > 0) {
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
        medianPoints = +((pts[idxLow] + pts[idxHigh]) / 2).toFixed(1);
        medianLabel = idxLow === idxHigh ? GRADE_LABELS[idxLow] : `${GRADE_LABELS[idxLow]}/${GRADE_LABELS[idxHigh]}`;
        medianBarKey = GRADE_LABELS[idxLow];
      }

      // Passing Mean GPA (A–E only, excluding F=0 — matches Norwegian/BI diploma GPA)
      const passTotal = vals[0] + vals[1] + vals[2] + vals[3] + vals[4];
      const passWeighted = vals[0] * 5 + vals[1] * 4 + vals[2] * 3 + vals[3] * 2 + vals[4] * 1;
      const passAvg = passTotal > 0 ? +(passWeighted / passTotal).toFixed(2) : null;
      const passAvgLetter = passAvg != null ? letterFromAvg(passAvg) : '';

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
        medianLabel,
        medianPoints,
        medianBarKey,
        passAvg,
        passAvgLetter,
      };
    }
    const pass = Math.max(0, Number(course.dist?.[0] || 0));
    const fail = Math.max(0, Number(course.dist?.[1] || 0));
    const total = pass + fail;
    const passPct = total > 0 ? (pass / total) * 100 : Math.max(0, 100 - Number(course.failPct || 0));
    return {
      isAf: false,
      total: total || Number(course.total || 0),
      abPct: passPct,
      aPct: passPct,
      bPct: 0,
      passPct,
      modeLabel: pass >= fail ? t('Bestått', 'Pass') : t('IB', 'Fail'),
      modePct: total > 0 ? (Math.max(pass, fail) / total) * 100 : passPct,
      failCount: fail,
      medianLabel: pass >= fail ? t('Bestått', 'Pass') : t('IB', 'Fail'),
      medianPoints: null,
      medianBarKey: pass >= fail ? 'PASS' : 'FAIL',
      passAvg: null,
      passAvgLetter: '',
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
      ? `<span class="eb-pensum-diff-chip is-unchanged">${esc(t('Samme som i fjor', 'Same as last year'))}</span>`
      : diffStatus === 'updated'
        ? `<span class="eb-pensum-diff-chip is-updated">${esc(t('Oppdatert pensum', 'Updated reading list'))}</span>`
        : '';
    const pensumPreviewHtml = pensumCount
      ? `<p class="eb-pensum-hint"><span class="eb-pensum-count">${ebIcon('book', 13)} ${fmtInt(pensumCount)} ${pensumCount === 1 ? t('pensumbok', 'textbook') : t('pensumbøker', 'textbooks')}</span>${primaryPensum?.title ? ` <span class="eb-pensum-title-preview">· <strong>${esc(primaryPensum.title)}</strong></span>` : ''}${hasFreeOer ? `<span class="eb-free-tag">${esc(t('0 kr Open Access', 'Free Open Access'))}</span>` : ''}${diffChipHtml}</p>`
      : '';
    const highFail = Number(c.failPct || 0) >= 15;
    const ds = getDistStats(c);
    const gradeDisplay = localizeGrade(c.grade);
    const avgTxt = c.avg != null
      ? `${t('Snitt inkl. F', 'All avg')} ${gradeDisplay} (${Number(c.avg).toFixed(2)})`
      : gradeDisplay;
    const live = liveSummary[`${c.inst}:${normCode(c.code)}`] || null;
    const mySaved = getLocalGradeRecord(c);
    const isCompared = compareIds.includes(c.id);
    const gCls = gradeCssClass(c.grade);
    const medCls = ds.isAf && ds.medianBarKey ? gradeCssClass(ds.medianBarKey) : gCls;
    const gradeTopHtml = ds.isAf && ds.medianLabel
      ? `<div class="eb-grade-top">
            <span class="eb-grade-letter eb-grade-badge ${medCls}" title="${esc(`${t('Mediankarakter', 'Median grade')} ${ds.medianLabel} (${ds.medianPoints.toFixed(1)}) · ${ds.passAvg != null ? `${t('Bestått-snitt', 'Pass avg')} ${ds.passAvg.toFixed(2)} · ` : ''}${avgTxt}`)}">${esc(ds.medianLabel)}</span>
            <span class="eb-grade-num" title="${esc(t('Mediankarakter (50-persentil)', 'Median grade (50th percentile)'))}">${esc(t('Med', 'Med'))} ${ds.medianPoints.toFixed(1)}</span>
          </div>
          <span class="eb-grade-subnum" title="${esc(t('Bestått-snitt (A–E) og snitt inkl. F', 'Passing avg (A–E) and overall avg incl. F'))}">${ds.passAvg != null ? `${esc(t('Bestått', 'Pass'))} ${ds.passAvg.toFixed(2)}` : ''}${ds.passAvg != null && c.avg != null ? ' · ' : ''}${c.avg != null ? `${esc(t('Snitt', 'Avg'))} ${Number(c.avg).toFixed(2)}` : ''}</span>`
      : `<div class="eb-grade-top">
            <span class="eb-grade-letter eb-grade-badge ${gCls}" title="${esc(avgTxt)}">${esc(gradeDisplay)}</span>
            ${c.avg != null ? `<span class="eb-grade-num">${Number(c.avg).toFixed(2)}</span>` : ''}
          </div>`;
    const metaParts = [
      c.credits ? `${c.credits} ${t('stp', 'ECTS')}` : '',
      localizeSemester(c.sem) || '',
      localizeScale(c.scale) || '',
      c.dept || '',
    ].filter(Boolean);

    const ratingChips = [];
    if (live?.difficulty != null) ratingChips.push(`<span class="eb-rating-chip">${esc(t('Nivå', 'Difficulty'))} <strong>${Number(live.difficulty).toFixed(1)}/5</strong></span>`);
    if (live?.workload != null) ratingChips.push(`<span class="eb-rating-chip">${esc(t('Arbeidsmengde', 'Workload'))} <strong>${Number(live.workload).toFixed(1)}/5</strong></span>`);
    if (live?.relevance != null) ratingChips.push(`<span class="eb-rating-chip">${esc(t('Relevans', 'Relevance'))} <strong>${Number(live.relevance).toFixed(1)}/5</strong></span>`);
    if (live?.totalReports) ratingChips.push(`<span class="eb-rating-chip">${fmtInt(live.totalReports)} ${esc(t('anonyme svar', 'anon reports'))}</span>`);
    if (mySaved?.grade) {
      const savedLbl = mySaved.grade === 'PASS' ? t('Bestått', 'Pass') : mySaved.grade === 'FAIL' ? t('IB', 'Fail') : mySaved.grade;
      ratingChips.push(`<span class="eb-rating-chip eb-my-grade-chip">${esc(t('Din:', 'Yours:'))} <strong>${esc(savedLbl)}</strong></span>`);
    }

    const officialLinks = getOfficialCourseLinks(c);
    const safeAppUrl = isSafeRelativeOrHttps(c.practice?.appUrl) ? c.practice.appUrl.trim() : './?view=course';
    const practiceBtn = hasPractice
      ? `<a class="primary-btn" href="${esc(safeAppUrl)}" rel="nofollow">${esc(t(`Øv gratis (${fmtInt(c.practice.questions)}) →`, `Practice free (${fmtInt(c.practice.questions)}) →`))}</a>`
      : `<a class="ghost-btn" href="./?view=course" rel="nofollow">${esc(t('Synk via Canvas →', 'Sync via Canvas →'))}</a>`;

    const sparkHtml = buildSparklineHtml(c);
    const examFmt = getEffectiveExamFormat(c);
    const examFmtPillHtml = buildExamFormatPillHtml(examFmt);

    return `<article class="eb-card${isCompared ? ' is-compared' : ''}" data-course-id="${esc(c.id)}">
      <div class="eb-card-main">
        <div class="eb-card-badges">
          <span class="eb-code-pill">${esc(c.code)}</span>
          <span class="eb-uni-pill">${esc(c.school)}</span>
          ${examFmtPillHtml}
          ${hasPractice ? `<span class="eb-practice-badge">${ebIcon('star', 12)} ${esc(t('Study-OS Øvingsbank', 'Study-OS Practice Bank'))}</span>` : ''}
          ${hasPractice ? `<span class="eb-uni-pill" title="${esc(t('Bygget på offisiell emnebeskrivelse, Canvas-moduler og HK-dir DBH', 'Built from official course syllabus, Canvas modules & HK-dir DBH'))}">${t('✓ Emnebeskrivelse &amp; DBH', '✓ Syllabus &amp; DBH')}</span>` : ''}
        </div>
        <h2 class="eb-title"><button type="button" class="eb-title-btn" data-open-detail="${esc(c.id)}">${esc(c.name)}</button></h2>
        <p class="eb-sub">${esc(metaParts.join(' · '))}${officialLinks ? ` · <a href="${esc(officialLinks.examUrl)}" target="_blank" rel="noopener" class="eb-inline-link">${esc(t('Offisiell eksamen ↗', 'Official exam ↗'))}</a>` : ''}</p>
        ${pensumPreviewHtml}
        ${ratingChips.length ? `<div class="eb-ratings-row">${ratingChips.join('')}</div>` : ''}
      </div>
      <button type="button" class="eb-stats-btn" data-open-detail="${esc(c.id)}" title="${esc(t('Åpne karakterfordeling, 5-års trend og studenttall', 'Open grade distribution, 5-year trend & student stats'))}">
        ${buildHistogramHtml(c)}
        <div class="eb-grade-summary">
          ${gradeTopHtml}
          ${sparkHtml}
          <span class="eb-fail-pct${highFail ? ' is-high' : ''}">${esc(t('Stryk', 'Fail'))} ${Number(c.failPct || 0).toFixed(1)}%</span>
          <span class="eb-cand-cnt">${fmtInt(c.total)} ${esc(t('kand.', 'candidates'))}</span>
        </div>
      </button>
      <div class="eb-actions">
        ${practiceBtn}
        <button type="button" class="ghost-btn" data-open-detail="${esc(c.id)}">${t('Detaljer &amp; trend', 'Details &amp; Trend')}</button>
        <div class="eb-actions-sub">
          <button type="button" class="ghost-btn eb-compare-toggle${isCompared ? ' active' : ''}" data-toggle-compare="${esc(c.id)}" aria-pressed="${isCompared ? 'true' : 'false'}">${esc(isCompared ? t('✓ Valgt', '✓ Selected') : t('+ Sammenlign', '+ Compare'))}</button>
          <button type="button" class="ghost-btn" data-open-pensum="${esc(c.id)}">${esc(t('Pensum', 'Reading List'))}</button>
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
      const loc = isEn() ? 'en' : 'nb';
      list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), loc) || String(a.code || '').localeCompare(String(b.code || ''), loc));
    } else {
      list.sort((a, b) => (b.total - a.total) || String(a.code || '').localeCompare(String(b.code || ''), isEn() ? 'en' : 'nb'));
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
        <span class="eb-sum-item"><strong>${fmtInt(matches.length)}</strong> ${esc(t('emner', 'courses'))}</span>
        <span class="eb-sum-sep" aria-hidden="true">·</span>
        <span class="eb-sum-item">${esc(t('Snitt', 'Avg'))} ${avgGradeVal != null ? `<span class="eb-sum-grade ${gCls}">${esc(avgGradeLetter)}</span> <strong>${avgGradeVal.toFixed(2)}</strong>` : `<strong>${esc(t('B/IB', 'Pass/Fail'))}</strong>`}</span>
        <span class="eb-sum-sep" aria-hidden="true">·</span>
        <span class="eb-sum-item">${esc(t('Snitt stryk', 'Avg fail'))} <strong>${avgFailPct.toFixed(1)}%</strong></span>
        <span class="eb-sum-sep" aria-hidden="true">·</span>
        <span class="eb-sum-item"><strong>${fmtInt(totalCands)}</strong> ${esc(t('kandidater', 'candidates'))}</span>
      </div>
      ${hasActiveFilters() ? `<button type="button" class="eb-reset-btn" id="eb-reset-filters">${esc(t('Nullstill filter', 'Reset filters'))}</button>` : ''}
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
      countEl.textContent = t(
        `Viser ${fmtInt(Math.min(shownLimit, matches.length))} av ${fmtInt(matches.length)} emner · Offisielle HK-dir DBH-tall (${yrs[0]}–${yrs[yrs.length - 1]})`,
        `Showing ${fmtInt(Math.min(shownLimit, matches.length))} of ${fmtInt(matches.length)} courses · Official HK-dir DBH data (${yrs[0]}–${yrs[yrs.length - 1]})`
      );
    }
    if (!matches.length) {
      listEl.innerHTML = `<div class="panel seo-card eb-empty-state">
        <p class="muted" style="margin:0">${t(
          'Ingen emner matchet søket eller valgte filtre. Prøv en annen emnekode, nullstill filtrene — eller koble til <a href="./?view=course" rel="nofollow">Study-OS Canvas Sync</a> for å synke ditt eget emne.',
          'No courses matched your search or selected filters. Try another course code, reset filters — or connect <a href="./?view=course" rel="nofollow">Study-OS Canvas Sync</a> to sync your own course.'
        )}</p>
        ${hasActiveFilters() ? `<div><button type="button" class="ghost-btn" id="eb-empty-reset">${esc(t('Nullstill alle filter', 'Reset all filters'))}</button></div>` : ''}
      </div>`;
      listEl.querySelector('#eb-empty-reset')?.addEventListener('click', resetAllFilters);
      if (moreBtn) moreBtn.hidden = true;
      return;
    }

    listEl.innerHTML = matches.slice(0, shownLimit).map(renderCard).join('');
    if (moreBtn) {
      moreBtn.hidden = matches.length <= shownLimit;
      moreBtn.textContent = t(
        `Vis flere emner (${fmtInt(matches.length - shownLimit)} igjen)`,
        `Show more courses (${fmtInt(matches.length - shownLimit)} left)`
      );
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
      const gradeTxt = c.scale === 'A-F' ? `${t('Snitt', 'Avg')} ${c.grade}` : localizeGrade(c.grade);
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
          <span class="eb-ac-fail">${esc(t('Stryk', 'Fail'))} ${Number(c.failPct || 0).toFixed(0)}%</span>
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
          { key: 'PASS', label: t('Bestått', 'Pass'), count: Number(distOverride.PASS || 0), color: GRADE_COLORS.PASS },
          { key: 'FAIL', label: t('Ikke bestått', 'Fail'), count: Number(distOverride.FAIL || 0), color: GRADE_COLORS.FAIL },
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
        { key: 'PASS', label: t('Bestått', 'Pass'), count: Number(course.dist?.[0] || 0), color: GRADE_COLORS.PASS },
        { key: 'FAIL', label: t('Ikke bestått', 'Fail'), count: Number(course.dist?.[1] || 0), color: GRADE_COLORS.FAIL },
      ];
    }

    const total = items.reduce((s, it) => s + it.count, 0);
    if (total <= 0) {
      return `<p class="muted" style="margin:0;font-size:13px">${esc(t('Ingen karakterfordeling tilgjengelig for dette emnet.', 'No grade distribution available for this course.'))}</p>`;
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

    let medianKey = '';
    if (isAf && enriched.length === 6 && total > 0) {
      const posLow = Math.ceil(total / 2);
      let cumMed = 0;
      for (let i = 0; i < 6; i++) {
        cumMed += enriched[i].count;
        if (cumMed >= posLow) {
          medianKey = enriched[i].key;
          break;
        }
      }
    }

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
      const medTag = medianKey && medianKey === it.key ? t(' · Median', ' · Median') : '';
      if (isAf) {
        const extra = it.key === 'F'
          ? t('Strykandel i emnet', 'Fail share in course')
          : t(`Topp ${it.topPct}% · bedre enn ${it.beatPct}%`, `Top ${it.topPct}% · higher than ${it.beatPct}%`);
        return `${it.label}: ${fmtInt(it.count)} ${t('kandidater', 'candidates')} (${it.pct.toFixed(1)}%) · ${extra}${medTag}${myNorm === it.key ? t(' · Din karakter', ' · Your grade') : ''}`;
      }
      return `${it.label}: ${fmtInt(it.count)} ${t('kandidater', 'candidates')} (${it.pct.toFixed(1)}%)${myNorm === it.key ? t(' · Din karakter', ' · Your grade') : ''}`;
    };

    const gridSvg = ticks.map((tick) => {
      const y = +(baseY - (tick / axisMax) * plotH).toFixed(1);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="eb-svg-grid${tick === 0 ? ' is-base' : ''}" />
        <text x="${padL - 8}" y="${y + 3.5}" text-anchor="end" class="eb-svg-axis-lbl">${tick}%</text>`;
    }).join('');

    const slotW = plotW / enriched.length;
    const barW = Math.min(isAf ? 54 : 110, slotW * 0.62);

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
        ? `<rect class="eb-svg-mine-pill" x="${(cx - 28).toFixed(1)}" y="${Math.max(2, by - 36).toFixed(1)}" width="56" height="16" rx="8" /><text x="${cx.toFixed(1)}" y="${Math.max(13.5, by - 24.5).toFixed(1)}" text-anchor="middle" class="eb-svg-mine-lbl eb-svg-mine-text">${esc(t('DIN · MED', 'YOU · MED'))}</text>`
        : isMine
          ? `<rect class="eb-svg-mine-pill" x="${(cx - 17).toFixed(1)}" y="${Math.max(2, by - 36).toFixed(1)}" width="34" height="16" rx="8" /><text x="${cx.toFixed(1)}" y="${Math.max(13.5, by - 24.5).toFixed(1)}" text-anchor="middle" class="eb-svg-mine-lbl eb-svg-mine-text">${esc(t('DIN', 'YOU'))}</text>`
          : isMed
            ? `<rect class="eb-svg-med-pill" x="${(cx - 19).toFixed(1)}" y="${Math.max(2, by - 36).toFixed(1)}" width="38" height="16" rx="8" /><text x="${cx.toFixed(1)}" y="${Math.max(13.5, by - 24.5).toFixed(1)}" text-anchor="middle" class="eb-svg-med-txt">MED</text>`
            : '';

      return `<g class="eb-svg-bar-group${idx === defaultActive ? ' is-active' : ''}${isMine ? ' is-mine' : ''}${isMed ? ' is-median' : ''}" tabindex="0" role="button" aria-label="${esc(readoutStr)}" data-bar-idx="${idx}" data-readout="${esc(readoutStr)}">
        <rect x="${(cx - slotW / 2 + 2).toFixed(1)}" y="${padT - 12}" width="${Math.max(10, slotW - 4).toFixed(1)}" height="${plotH + padB + 8}" fill="transparent" />
        ${isMine ? `<rect x="${(bx - 3.5).toFixed(1)}" y="${(by - 3.5).toFixed(1)}" width="${(barW + 7).toFixed(1)}" height="${(bh + 5).toFixed(1)}" rx="10" fill="none" stroke="${it.color}" stroke-width="2.2" stroke-dasharray="4 2" />` : ''}
        <rect class="eb-svg-bar" x="${bx}" y="${by}" width="${barW.toFixed(1)}" height="${bh}" rx="7" fill="${it.color}" />
        ${badgePill}
        <text x="${cx.toFixed(1)}" y="${Math.max(14, by - 6).toFixed(1)}" text-anchor="middle" class="eb-svg-pct-lbl">${esc(pctText)}</text>
        <text x="${cx.toFixed(1)}" y="${(baseY + 18).toFixed(1)}" text-anchor="middle" class="eb-svg-grade-lbl">${esc(it.label)}</text>
        <text x="${cx.toFixed(1)}" y="${(baseY + 34).toFixed(1)}" text-anchor="middle" class="eb-svg-cnt-lbl">${esc(fmtInt(it.count))}</text>
      </g>`;
    }).join('');

    return `<div class="eb-svg-chart-wrap" data-dist-chart="${esc(chartId)}">
      <div class="eb-chart-readout" data-chart-readout>${esc(formatReadout(enriched[defaultActive]))}</div>
      <svg class="eb-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t(`Karakterfordeling for ${course.code}`, `Grade distribution for ${course.code}`))}">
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
      return `<p class="muted" style="margin:0;font-size:13px">${esc(t('Kun ett års data er tilgjengelig i HK-dir DBH for dette emnet.', 'Only one year of data is available in HK-dir DBH for this course.'))}</p>`;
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
      gridSvg += failTicks.map((tick) => {
        const y = yForPct(tick, failAxisMax);
        return `<text x="${W - padR + 8}" y="${y + 3.5}" text-anchor="start" class="eb-svg-axis-lbl is-fail">${tick}%</text>`;
      }).join('');
    } else {
      [0, 25, 50, 75, 100].forEach((tick) => {
        const y = yForPct(tick, 100);
        gridSvg += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="eb-svg-grid${tick === 0 ? ' is-base' : ''}" />
          <text x="${padL - 8}" y="${y + 3.5}" text-anchor="end" class="eb-svg-axis-lbl">${tick}%</text>`;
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
        const passFrac = 1 - (r.fail / 100);
        const passAvg = r.avg > 0 && passFrac > 0.01 ? Math.min(5, Math.max(1, r.avg / passFrac)) : null;
        const passPart = passAvg != null ? ` · ${t('Bestått-snitt', 'Pass avg')} ${letterFromAvg(passAvg)} (${passAvg.toFixed(2)})` : '';
        return `${r.yr}: ${t('Snitt inkl. F', 'All avg')} ${letterFromAvg(r.avg)} (${r.avg.toFixed(2)})${passPart} · ${t('Stryk', 'Fail')} ${r.fail.toFixed(1)}% · ${fmtInt(r.tot)} ${t('kandidater', 'candidates')}`;
      }
      const passPct = Math.max(0, 100 - r.fail);
      return `${r.yr}: ${t('Bestått', 'Pass')} ${passPct.toFixed(1)}% · ${t('Stryk', 'Fail')} ${r.fail.toFixed(1)}% · ${fmtInt(r.tot)} ${t('kandidater', 'candidates')}`;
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
        : `<span class="eb-mini-grade grade-pass">${esc(t('Bestått', 'Pass'))}</span> <strong>${Math.max(0, 100 - r.fail).toFixed(1)}%</strong>`;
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
          <span class="eb-legend-item"><i class="eb-legend-swatch is-avg"></i>${esc(isAfMode ? t('Snittkarakter (A–F)', 'Avg grade (A–F)') : t('Bestått-andel (%)', 'Pass rate (%)'))}</span>
          <span class="eb-legend-item"><i class="eb-legend-swatch is-fail"></i>${esc(t('Stryk %', 'Fail %'))}</span>
        </div>
      </div>
      <svg class="eb-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t(`5-års utvikling for ${course.code}`, `5-year trend for ${course.code}`))}">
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
              <th>${esc(t('År', 'Year'))}</th>
              <th>${esc(isAfMode ? t('Snitt', 'Avg') : t('Bestått', 'Pass'))}</th>
              <th>${esc(t('Stryk %', 'Fail %'))}</th>
              <th>${esc(t('Kandidater', 'Candidates'))}</th>
              <th>${esc(t('Endring', 'Change'))}</th>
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
      { key: 'difficulty', label: t('Nivå', 'Difficulty'), lo: t('Lett', 'Easy'), hi: t('Vanskelig', 'Hard') },
      { key: 'workload', label: t('Arbeidsmengde', 'Workload'), lo: t('Liten', 'Light'), hi: t('Stor', 'Heavy') },
      { key: 'relevance', label: t('Relevans', 'Relevance'), lo: t('Lav', 'Low'), hi: t('Høy', 'High') },
    ].filter((m) => ratings[m.key] != null && Number.isFinite(Number(ratings[m.key])));
    if (!metrics.length) return '';

    return `<div class="eb-live-rating-bars">
      <div class="eb-live-rating-head">
        <strong>${esc(t('Studentvurderinger', 'Student Ratings'))}</strong>
        <span class="muted">${fmtInt(ratings.count)} ${esc(t('anonyme vurderinger', 'anonymous ratings'))}</span>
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
      return `<p class="muted" style="margin:0;font-size:12.5px">${esc(t('Laster anonyme studenttall…', 'Loading anonymous student stats…'))}</p>`;
    }
    const terms = Array.isArray(stats.terms) ? stats.terms : [];
    const kMin = Number(stats.kThreshold || 5);
    const ratingHtml = renderLiveRatingBars(stats.ratings);

    if (!terms.length) {
      return `<p class="muted" style="margin:0;font-size:12.5px">${esc(t(
        `Ingen anonyme studentkarakterer logget for ${course.code} ennå. Vær blant de første ${kMin} for å låse opp sanntidsfordelingen for årets kull!`,
        `No anonymous student grades logged for ${course.code} yet. Be among the first ${kMin} to unlock this year's live cohort distribution!`
      ))}</p>${ratingHtml}`;
    }

    const rowsHtml = terms.slice(0, 3).map((termObj, idx) => {
      const termLabel = String(termObj.term || '')
        .replace('-H', isEn() ? ' Autumn' : ' Høst')
        .replace('-V', isEn() ? ' Spring' : ' Vår');
      if (!termObj.unlocked) {
        const pct = Math.min(100, Math.round((Number(termObj.total || 0) / kMin) * 100));
        return `<div class="eb-live-term-locked">
          <div style="display:flex;justify-content:space-between;gap:8px;font-size:12.5px;flex-wrap:wrap">
            <strong>${esc(termLabel)}</strong>
            <span class="muted">${fmtInt(termObj.total)} / ${kMin} ${esc(t(`anonyme svar (låses opp ved ${kMin})`, `anon reports (unlocks at ${kMin})`))}</span>
          </div>
          <div class="eb-k-bar-track"><div class="eb-k-bar-fill" style="width:${pct}%"></div></div>
        </div>`;
      }
      return `<div class="eb-live-term-unlocked">
        <div class="eb-live-term-head">
          <strong>${esc(termLabel)} · ${esc(t(`Live fra ${fmtInt(termObj.total)} studenter`, `Live from ${fmtInt(termObj.total)} students`))}</strong>
          <span class="muted">
            ${esc(t('Snitt', 'Avg'))} <strong>${esc(localizeGrade(termObj.grade))}</strong>${termObj.avg != null ? ` (${Number(termObj.avg).toFixed(2)})` : ''} · ${esc(t('Stryk', 'Fail'))} <strong>${Number(termObj.failPct || 0).toFixed(1)}%</strong>${termObj.avgScorePct != null ? ` · ${esc(t('Snittscore', 'Avg score'))} ${Number(termObj.avgScorePct).toFixed(0)}%` : ''}
          </span>
        </div>
        ${buildDistributionSvgChart(course, myGrade, termObj.dist, `live-${idx}`)}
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
    if (!s) return t('Bokhandel', 'Bookstore');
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
    const loc = isEn() ? 'en-US' : 'nb-NO';
    const formatted = isWhole
      ? Math.round(num).toLocaleString(loc)
      : num.toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return isEn() ? `${formatted} NOK` : `${formatted} kr`;
  }

  function renderBookPricesSkeleton(slotEl) {
    if (!slotEl) return;
    slotEl.innerHTML = `
      <div class="eb-prices-card is-loading" aria-busy="true">
        <div class="eb-prices-head">
          <div class="eb-prices-head-left">
            <span class="eb-prices-badge">${esc(t('Live NOK-priser', 'Live NOK Prices'))}</span>
            <span class="eb-prices-stores" aria-hidden="true">
              <span class="eb-store-pill is-norli">Norli</span>
              <span class="eb-store-pill is-ark">ARK</span>
            </span>
          </div>
          <span class="eb-prices-meta">${esc(t('Henter priser…', 'Fetching prices…'))}</span>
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
    const label = String(displayQuery || '').trim() || t('dette søket', 'this query');
    slotEl.innerHTML = `
      <div class="eb-prices-empty">
        ${esc(t(
          `Ingen eksakte butikktreff for «${label}» hos Norli/ARK akkurat nå — søk på boktittel eller 13-sifret ISBN-13 over, eller bruk hurtigsøkene under.`,
          `No exact bookstore matches for “${label}” at Norli/ARK right now — search by book title or 13-digit ISBN-13 above, or use the quick links below.`
        ))}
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
          <span class="eb-book-live-status">${esc(t('Sjekker live NOK-pris…', 'Checking live NOK price…'))}</span>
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
            <span class="eb-book-oer-msg"><strong>${esc(t('0 kr', '0 NOK'))}</strong> · ${esc(t('Gratis Open Access-utgave på nett', 'Free Open Access edition online'))}</span>
            <a class="eb-price-cta eb-price-cta-sm is-oer" href="${esc(book.freeOerUrl.trim())}" target="_blank" rel="noopener noreferrer">${esc(t('Les gratis ↗', 'Read free ↗'))}</a>
          </div>
        </div>
      `;
      return;
    }
    slotEl.innerHTML = `
      <div class="eb-book-live-prices is-empty">
        <span class="eb-book-empty-msg">${esc(t('Ikke direkte på lager hos Norli/ARK akkurat nå — lån gratis i Oria eller sjekk brukt under.', 'Not directly in stock at Norli/ARK right now — borrow free via Oria or check secondhand below.'))}</span>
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
              ${isCheapest ? `<span class="eb-price-best-pill">${esc(t('Billigst', 'Cheapest'))}</span>` : ''}
              <span class="eb-store-pill is-${slug}">${esc(storeLabel)}</span>
              <span class="eb-stock-pill ${inStock ? 'is-in' : 'is-order'}">${esc(inStock ? t('På lager', 'In stock') : t('Bestillingsvare', 'Made to order'))}</span>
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
            ${safeBuy ? `<a class="eb-price-cta eb-price-cta-sm" href="${esc(safeBuy)}" target="_blank" rel="${relAttr}">${esc(t('Til', 'Go to'))} ${esc(storeLabel)} ↗</a>` : ''}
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
            ${showMoreBtn ? `<button type="button" class="eb-book-offers-more" data-compact-expand>${esc(t(`Vis alle ${fmtInt(offers.length)} tilbud`, `Show all ${fmtInt(offers.length)} offers`))}</button>` : '<span></span>'}
            ${hasAffiliated ? `<span class="eb-book-ad-note">${esc(t('Annonselenke', 'Affiliate link'))}</span>` : ''}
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
                ${isCheapest ? `<span class="eb-price-best-pill">${esc(t('Billigst', 'Cheapest'))}</span>` : ''}
                <span class="eb-store-pill is-${slug}">${esc(storeLabel)}</span>
                <span class="eb-stock-pill ${inStock ? 'is-in' : 'is-order'}">${esc(inStock ? t('På lager', 'In stock') : t('Bestillingsvare', 'Made to order'))}</span>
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
            ${safeBuy ? `<a class="eb-price-cta" href="${esc(safeBuy)}" target="_blank" rel="${relAttr}">${esc(t('Til', 'Go to'))} ${esc(storeLabel)} ↗</a>` : ''}
          </div>
        </article>
      `;
    }).join('');

    slotEl.innerHTML = `
      <div class="eb-prices-card">
        <div class="eb-prices-head">
          <div class="eb-prices-head-left">
            <span class="eb-prices-badge">${esc(t('Live NOK-priser', 'Live NOK Prices'))}</span>
            <span class="eb-prices-stores" aria-label="${esc(t('Sjekkede bokhandler', 'Checked bookstores'))}">
              ${storesChecked.map((st) => `<span class="eb-store-pill is-${storeCssSlug(st)}">${esc(st)}</span>`).join('')}
            </span>
          </div>
          <div class="eb-prices-head-right">
            <span class="eb-prices-meta">${fmtInt(offers.length)} ${esc(t('treff · lavest → høyest', 'matches · lowest → highest'))}</span>
            ${hasAffiliated ? `<span class="eb-ad-pill">${esc(t('Annonselenker støtter Study-OS', 'Affiliate links support Study-OS'))}</span>` : ''}
          </div>
        </div>
        <div class="eb-prices-list">${rowsHtml}</div>
        ${!expanded && offers.length > 5 ? `
          <div class="eb-prices-foot">
            <button type="button" class="eb-prices-more-btn" data-prices-expand>${esc(t(`Vis alle ${fmtInt(offers.length)} treff`, `Show all ${fmtInt(offers.length)} matches`))}</button>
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
    const normTitle = normBookText(b?.title || '');
    return normTitle ? `t:${normTitle}` : '';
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
    return school ? t(`Offisiell (${school})`, `Official (${school})`) : 'Emnebase';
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
    for (const termObj of (seedPayload?.terms || [])) {
      for (const b of (termObj.books || [])) seedBooks.push(b);
    }

    const liveTermsRaw = Array.isArray(liveRaw?.terms) ? liveRaw.terms : [];
    const liveTerms = liveTermsRaw
      .map((termObj, idx) => normalizePensumTerm(termObj, idx))
      .filter((termObj) => termObj && termObj.books.length > 0);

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
      terms: (d.terms || []).map((termObj) => ({
        label: termObj.label,
        readingListUrl: termObj.readingListUrl,
        books: (termObj.books || []).map((b) => [b.title, b.author, b.isbn, b.edition, b.pubYear, b.publisher, b.required, b.importance, b.freeOerUrl, b.note]),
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
      const distinctTypes = new Set(parts.map((p) => p.type).filter((pt) => pt !== 'other'));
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
    if (!low) return school ? String(school).trim() : t('Offisiell', 'Official');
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
    const tip = fmt.summary || fmt.aids || localizeExamText(fmt.shortLabel);
    let label = localizeExamText(fmt.shortLabel);
    if (!large && fmt.isHomeExam && Number.isFinite(fmt.homeExamPct) && fmt.homeExamPct > 0 && !/home|hjemme/i.test(label)) {
      label = `${label} · ${t('Hjemme', 'Home')} ${fmtExamWeightPct(fmt.homeExamPct)}%`;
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
      <div class="eb-exam-fmt-skeleton" aria-busy="true" aria-label="${esc(t('Henter eksamensform og vekting', 'Loading exam format and weighting'))}">
        <span class="eb-exam-fmt-skel-label">${ebIcon('clipboard', 13)}<span>${t('Henter eksamensform &amp; vekting…', 'Loading exam format &amp; weighting…')}</span></span>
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
      ? (/hjelpemidl|aid|permitted|tillatt/i.test(fmt.aids) ? fmt.aids : `${t('Hjelpemidler:', 'Aids:')} ${fmt.aids}`)
      : '';

    const weightBarAria = showWeightBar
      ? `${t('Vekting:', 'Weighting:')} ${weightedParts.map((p) => `${localizeExamText(p.label)} ${fmtExamWeightPct(p.weightPct)}%`).join(', ')}`
      : '';

    const weightBarHtml = showWeightBar
      ? `<div class="eb-exam-weight-bar" role="img" aria-label="${esc(weightBarAria)}">
          ${weightedParts.map((p) => {
            const widthPct = ((p.weightPct / weightSum) * 100).toFixed(2);
            const segTitle = `${localizeExamText(p.label)} · ${fmtExamWeightPct(p.weightPct)}%${p.duration ? ` (${p.duration})` : ''}`;
            return `<span class="eb-exam-weight-seg is-${p.type}" style="width:${widthPct}%" title="${esc(segTitle)}"></span>`;
          }).join('')}
        </div>`
      : '';

    const partsListHtml = parts.length
      ? `<div class="eb-exam-parts-list" aria-label="${esc(t('Vurderingsdeler', 'Assessment components'))}">
          ${parts.map((p) => {
            const partLbl = localizeExamText(p.label);
            const showPct = p.weightPct != null && !partLbl.includes('%');
            const showDur = Boolean(p.duration) && !partLbl.toLowerCase().includes(p.duration.toLowerCase());
            return `<span class="eb-exam-part-chip is-${p.type}">
              <i class="eb-exam-part-dot" aria-hidden="true"></i>
              <span class="eb-exam-part-label">${esc(partLbl)}</span>
              ${showPct ? `<strong class="eb-exam-part-pct">${esc(fmtExamWeightPct(p.weightPct))}%</strong>` : ''}
              ${showDur ? `<span class="eb-exam-part-dur">· ${esc(p.duration)}</span>` : ''}
            </span>`;
          }).join('')}
        </div>`
      : '';

    const showSummary = Boolean(fmt.summary)
      && fmt.summary.toLowerCase() !== String(fmt.shortLabel || '').toLowerCase();

    const sourceBadgeHtml = safeOfficialUrl
      ? `<a class="eb-exam-fmt-source is-link" href="${esc(safeOfficialUrl)}" target="_blank" rel="noopener noreferrer" title="${esc(t('Åpne offisiell emnebeskrivelse', 'Open official course description'))}">${esc(sourceLabel)} ↗</a>`
      : `<span class="eb-exam-fmt-source">${esc(sourceLabel)}</span>`;

    slotEl.innerHTML = `
      <section class="eb-exam-fmt-card ${typeCls}" aria-label="${esc(t('Eksamensform og vekting', 'Exam format and weighting'))}">
        <div class="eb-exam-fmt-head">
          <div class="eb-exam-fmt-title-wrap">
            <span class="eb-exam-fmt-icon" aria-hidden="true">${ebIcon(iconName, 15)}</span>
            <h3 class="eb-exam-fmt-title">${t('Eksamensform &amp; vekting', 'Exam Format &amp; Weighting')}</h3>
          </div>
          ${sourceBadgeHtml}
        </div>
        <div class="eb-exam-fmt-meta-row">
          ${primaryPillHtml}
          ${showHomePctBadge ? `<span class="eb-exam-fmt-pill is-home-exam is-lg">${ebIcon('home', 13)}<span>${esc(t('Hjemmeeksamen', 'Home Exam'))} ${esc(fmtExamWeightPct(fmt.homeExamPct))}%</span></span>` : ''}
          ${showDurationChip ? `<span class="eb-exam-fmt-meta-chip">${ebIcon('clock', 12)}<span>${esc(fmt.duration)}</span></span>` : ''}
          ${aidsText ? `<span class="eb-exam-fmt-aids-chip" title="${esc(t('Tillatte hjelpemidler', 'Allowed examination aids'))}">${ebIcon('info', 12)}<span>${esc(aidsText)}</span></span>` : ''}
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
        <span class="eb-exam-fmt-fallback-txt">${ebIcon('clipboard', 13)}<span>${t(
          `Eksamensform &amp; vekting er ikke publisert åpent for ${esc(course?.code || 'dette emnet')} ennå.`,
          `Exam format &amp; weighting is not publicly listed for ${esc(course?.code || 'this course')} yet.`
        )}</span></span>
        ${safeUrl ? `<a class="eb-exam-fmt-fallback-link" href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer">${esc(t('Se vurderingsform på emnebeskrivelse ↗', 'View assessment on course page ↗'))}</a>` : ''}
      </div>
    `;
  }

  function formatTermTabLabel(term, idx) {
    const raw = localizeSemester(term?.label || '');
    if (idx === 0) return raw ? t(`I år (${raw})`, `This year (${raw})`) : t('I år', 'This year');
    if (idx === 1) return raw ? t(`Forrige år (${raw})`, `Last year (${raw})`) : t('Forrige år', 'Last year');
    return raw || t(`År ${idx + 1}`, `Year ${idx + 1}`);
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

    addLink(activeTerm?.readingListUrl || pensumData?.officialLinks?.readingListUrl, t('Offisiell pensumliste ↗', 'Official reading list ↗'), true);
    addLink(pensumData?.officialLinks?.currentCurriculumUrl, t('Emnebeskrivelse i år ↗', 'Course description (this year) ↗'), false);
    addLink(pensumData?.officialLinks?.previousCurriculumUrl, t('Forrige års versjon ↗', 'Previous year version ↗'), false);

    if (!links.length) return '';
    return `<div class="eb-official-links-strip" aria-label="${esc(t('Offisielle kildelenker', 'Official source links'))}">
      ${links.map((lk) => `<a class="eb-official-link-pill${lk.primary ? ' is-primary' : ''}" href="${esc(lk.url)}" target="_blank" rel="noopener noreferrer">${esc(lk.label)}</a>`).join('')}
    </div>`;
  }

  function buildYearDiffBannerHtml(pensumData, activeTerm) {
    const diff = pensumData?.yearDiff;
    if (!diff || diff.status === 'none') return '';

    if (diff.status === 'unchanged') {
      const prevLbl = diff.previousTerm
        ? t(`i ${diff.previousTerm}`, `in ${localizeSemester(diff.previousTerm)}`)
        : t('forrige år', 'last year');
      return `<div class="eb-pensum-diff is-unchanged" role="status">
        <div class="eb-pensum-diff-head">
          <span class="eb-pensum-diff-icon" aria-hidden="true">${ebIcon('check', 14)}</span>
          <strong>${esc(t(`Samme pensumbøker som ${prevLbl} — trygt å kjøpe brukt!`, `Same textbooks as ${prevLbl} — safe to buy secondhand!`))}</strong>
        </div>
        ${diff.summary && !/^samme\s+pensumb/i.test(diff.summary) && !isEn() ? `<p class="eb-pensum-diff-sub">${esc(diff.summary)}</p>` : ''}
      </div>`;
    }

    if (diff.status === 'updated') {
      const prevLbl = diff.previousTerm ? localizeSemester(diff.previousTerm) : t('forrige år', 'last year');
      const added = Array.isArray(diff.added) ? diff.added : [];
      const removed = Array.isArray(diff.removed) ? diff.removed : [];
      const kept = Array.isArray(diff.kept) ? diff.kept : [];
      const pills = [
        ...added.slice(0, 6).map((b) => `<span class="eb-diff-pill is-added">+ ${esc(t('Ny:', 'New:'))} ${esc(b.title || b.isbn || t('Ny bok', 'New book'))}</span>`),
        ...removed.slice(0, 6).map((b) => `<span class="eb-diff-pill is-removed">− ${esc(t('Utgått:', 'Removed:'))} ${esc(b.title || b.isbn || t('Utgått bok', 'Removed book'))}</span>`),
      ];
      if (added.length > 6) pills.push(`<span class="eb-diff-pill is-added">+${added.length - 6} ${esc(t('flere nye', 'more added'))}</span>`);
      if (removed.length > 6) pills.push(`<span class="eb-diff-pill is-removed">−${removed.length - 6} ${esc(t('flere utgåtte', 'more removed'))}</span>`);

      let summaryLine = '';
      if (added.length || removed.length || kept.length) {
        const parts = [];
        if (added.length) parts.push(`${added.length} ${added.length === 1 ? t('ny bok', 'new book') : t('nye bøker', 'new books')}`);
        if (removed.length) parts.push(`${removed.length} ${removed.length === 1 ? t('utgått bok', 'removed book') : t('utgåtte bøker', 'removed books')}`);
        if (kept.length) parts.push(`${kept.length} ${t('beholdt', 'kept')}`);
        summaryLine = `${parts.join(' · ')} — ${t('dobbeltsjekk utgave før du kjøper brukt.', 'double-check the edition before buying used.')}`;
      } else if (diff.summary) {
        summaryLine = diff.summary;
      }

      return `<div class="eb-pensum-diff is-updated" role="alert">
        <div class="eb-pensum-diff-head">
          <span class="eb-pensum-diff-icon" aria-hidden="true">${ebIcon('alert', 14)}</span>
          <strong>${esc(t(`Pensum endret siden ${prevLbl}`, `Reading list changed since ${prevLbl}`))}</strong>
        </div>
        ${summaryLine ? `<p class="eb-pensum-diff-sub">${esc(summaryLine)}</p>` : ''}
        ${pills.length ? `<div class="eb-diff-pills">${pills.join('')}</div>` : ''}
      </div>`;
    }

    if (diff.status === 'single_year') {
      const books = Array.isArray(activeTerm?.books) ? activeTerm.books : [];
      const pubYears = [...new Set(books.map((b) => b.pubYear).filter(Boolean))];
      const termLabel = localizeSemester(diff.currentTerm || activeTerm?.label || '');
      const prevUrl = isSafeHttpsUrl(pensumData?.officialLinks?.previousCurriculumUrl)
        ? pensumData.officialLinks.previousCurriculumUrl.trim()
        : '';
      if (!pubYears.length && !prevUrl) return '';
      const parts = [];
      if (termLabel) parts.push(`${t('Offisiell liste:', 'Official list:')} ${termLabel}`);
      if (pubYears.length) parts.push(`${t('Utgaveår:', 'Edition year:')} ${pubYears.slice(0, 3).join(', ')}`);
      return `<div class="eb-pensum-diff is-single">
        <span class="eb-pensum-diff-single-txt">${esc(parts.join(' · '))}</span>
        ${prevUrl ? `<a class="eb-pensum-diff-link" href="${esc(prevUrl)}" target="_blank" rel="noopener noreferrer">${esc(t('Sjekk forrige års arkiv ↗', 'Check last year’s archive ↗'))}</a>` : ''}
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

    return `<div class="eb-book-quick-links" aria-label="${esc(t('Hurtigsøk for', 'Quick search for'))} ${esc(book.title)}">
      <a class="eb-quick-link is-free" href="${esc(oriaUrl)}" target="_blank" rel="noopener noreferrer">Oria ${esc(t('0 kr', 'Free'))} ↗</a>
      <a class="eb-quick-link" href="${esc(bookisUrl)}" target="_blank" rel="noopener noreferrer">${esc(t('Bookis brukt ↗', 'Bookis used ↗'))}</a>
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
        name: t('Gratis åpen lærebok (Open Access)', 'Free Open Textbook (Open Access)'),
        sub: oerNote || t('100% lovlig og gratis på nett', '100% legal and free online'),
        badge: t('0 kr · Open Access', 'Free · Open Access'),
        free: true,
        url: freeOerUrl.trim(),
      });
    }
    rows.push(
      {
        name: `Oria · ${instObj?.short || t('Universitetsbiblioteket', 'University Library')}`,
        sub: t('Lån fysisk bok eller les e-bok gratis via biblioteket ditt', 'Borrow a physical copy or read the e-book free via your library'),
        badge: t('0 kr · Bibliotek', 'Free · Library'),
        free: true,
        url: oriaUrl,
      },
      {
        name: t('Nasjonalbiblioteket (NB.no)', 'National Library of Norway (NB.no)'),
        sub: t('Sjekk om pensumboka er digitalisert og åpen for norske IP-er', 'Check if the textbook is digitized and free on Norwegian IPs'),
        badge: t('0 kr · Nettbibliotek', 'Free · Digital Library'),
        free: true,
        url: `https://www.nb.no/search?q=${qEnc}&mediatype=b%C3%B8ker`,
      },
      {
        name: t('Bookis (Brukt pensum)', 'Bookis (Used textbooks)'),
        sub: t('Kjøp brukt direkte fra andre norske studenter', 'Buy secondhand directly from other students in Norway'),
        badge: t('Brukt · Sjekk pris ↗', 'Used · Check price ↗'),
        free: false,
        url: `https://bookis.com/no/search?query=${qEnc}`,
      },
      {
        name: t('Finn.no Torget (Brukt)', 'Finn.no Marketplace (Used)'),
        sub: t('Søk brukt pensum lokalt i din studieby', 'Search secondhand textbooks locally in your city'),
        badge: t('Brukt · Finn.no ↗', 'Used · Finn.no ↗'),
        free: false,
        url: `https://www.finn.no/recommerce/forsale/search?q=${qEnc}`,
      },
      {
        name: t('Akademika (Studentbokhandel)', 'Akademika (Student bookstore)'),
        sub: t('Ny pensumbok med studentpris og pensumgaranti', 'New textbook with student pricing and reading-list guarantee'),
        badge: t('Ny · Akademika ↗', 'New · Akademika ↗'),
        free: false,
        url: `https://www.akademika.no/search?q=${qEnc}`,
      },
      {
        name: t('Adlibris (Nettbokhandel)', 'Adlibris (Online bookstore)'),
        sub: t('Sammenlign nypris på Adlibris (ofte billigst på engelske lærebøker)', 'Compare new prices on Adlibris (often cheapest for English textbooks)'),
        badge: t('Ny · Adlibris ↗', 'New · Adlibris ↗'),
        free: false,
        url: `https://www.adlibris.com/no/sok?q=${qEnc}`,
      },
      {
        name: t('Norli (Bokhandel)', 'Norli (Bookstore)'),
        sub: t('Hurtigsøk direkte hos Norli med Klikk & Hent i butikk', 'Quick search on Norli with in-store Click & Collect'),
        badge: t('Ny · Norli ↗', 'New · Norli ↗'),
        free: false,
        url: `https://www.norli.no/catalogsearch/result/?q=${qEnc}`,
      },
      {
        name: t('ARK (Bokhandel)', 'ARK (Bookstore)'),
        sub: t('Hurtigsøk direkte hos ARK med lagerstatus i butikk', 'Quick search on ARK with local store stock status'),
        badge: t('Ny · ARK ↗', 'New · ARK ↗'),
        free: false,
        url: `https://www.ark.no/search?text=${qEnc}`,
      }
    );
    return rows;
  }

  async function lookupNbLive(searchTerm, slotEl) {
    if (!slotEl || !searchTerm.trim()) return;
    const reqId = ++nbFetchSeq;
    slotEl.innerHTML = `<span class="muted" style="font-size:12.5px">${esc(t('Sjekker Nasjonalbiblioteket (api.nb.no) direkte…', 'Checking National Library of Norway (api.nb.no)…'))}</span>`;
    try {
      const url = `https://api.nb.no/catalog/v1/items?q=${encodeURIComponent(searchTerm)}&mediaType=b%C3%B8ker&size=3`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (reqId !== nbFetchSeq || !slotEl.isConnected) return;
      const items = data?._embedded?.items || [];
      if (!items.length) {
        slotEl.innerHTML = `<span class="muted" style="font-size:12.5px">${esc(t('Ingen direkte treff i NB.no på dette søket — bruk Oria, Bookis eller Finn.no under.', 'No direct match on NB.no for this query — use Oria, Bookis, or Finn.no below.'))}</span>`;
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
            <span class="eb-price-pill${isFreeOnline ? ' is-free' : ''}">${esc(isFreeOnline ? t('0 kr · Åpen digitalt på NB.no ✓', 'Free · Open online on NB.no ✓') : t('Katalogisert hos NB.no (sjekk Oria for lån)', 'Catalogued at NB.no (check Oria for library loan)'))}</span>
            ${isbn ? `<button type="button" class="eb-nb-price-btn" data-isbn-lookup="${esc(isbn)}">${esc(t('Sjekk live pris', 'Check live price'))}</button>` : ''}
            <a href="${esc(nbLink)}" target="_blank" rel="noopener" style="font-size:12px;font-weight:650;color:var(--accent)">${esc(t('Åpne på NB.no ↗', 'Open on NB.no ↗'))}</a>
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
      if (live.difficulty != null) parts.push(`${t('Nivå', 'Diff.')} ${Number(live.difficulty).toFixed(1)}`);
      if (live.workload != null) parts.push(`${t('Arb.', 'Work.')} ${Number(live.workload).toFixed(1)}`);
      if (!parts.length && live.relevance != null) parts.push(`${t('Rel.', 'Rel.')} ${Number(live.relevance).toFixed(1)}`);
      return `
        <span class="eb-kpi-label">${esc(t('Studentvurdering', 'Student Rating'))}</span>
        <strong class="eb-kpi-val is-sm">${esc(parts.join(' · '))}</strong>
        <span class="eb-kpi-sub">${fmtInt(live.count || live.totalReports || 3)} ${esc(t('anonyme svar', 'anon reports'))}</span>
      `;
    }
    return `
      <span class="eb-kpi-label">${esc(t('Studentvurdering', 'Student Rating'))}</span>
      <button type="button" class="eb-kpi-cta" data-jump-tab="live">${esc(t('Gi vurdering →', 'Rate course →'))}</button>
      <span class="eb-kpi-sub">${esc(t('Anonymt · 1–5 skala', 'Anonymous · 1–5 scale'))}</span>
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
      course.credits ? `${course.credits} ${t('stp', 'ECTS')}` : '',
      localizeSemester(course.sem) || '',
      course.dept || '',
    ].filter(Boolean);

    const provenanceChips = [
      `<span class="eb-uni-pill">${esc(t('✓ HK-dir DBH (offisielle tall)', '✓ HK-dir DBH (official stats)'))}</span>`,
      course.practice ? `<span class="eb-practice-badge">${esc(t('✓ Offisiell emnebeskrivelse', '✓ Official syllabus'))}</span>` : '',
      course.practice ? `<span class="eb-practice-badge">${esc(t(`✓ ${fmtInt(course.practice.questions)} verifiserte øvingsoppgaver`, `✓ ${fmtInt(course.practice.questions)} verified practice questions`))}</span>` : '',
      syncedPortalLinks.length ? `<span class="eb-practice-badge">${esc(t(`✓ ${syncedPortalLinks.length} BI Portal-lenker synket`, `✓ ${syncedPortalLinks.length} BI Portal links synced`))}</span>` : '',
    ].filter(Boolean).join('');

    const safePracticeUrl = isSafeRelativeOrHttps(course.practice?.appUrl) ? course.practice.appUrl.trim() : './?view=course';
    const primaryPracticeCta = course.practice
      ? `<a class="primary-btn" href="${esc(safePracticeUrl)}" rel="nofollow">${esc(t(`Øv gratis på ${fmtInt(course.practice.questions)} eksamensoppgaver →`, `Practice ${fmtInt(course.practice.questions)} exam questions free →`))}</a>`
      : `<a class="primary-btn" href="./?view=course" rel="nofollow">${t('Synk emnet via Canvas &amp; lag øvingssett →', 'Sync course via Canvas &amp; build study set →')}</a>`;

    const gradeOptions = isAf
      ? GRADE_LABELS.map((g) => ({ value: g, label: g, fail: g === 'F', cls: `grade-${g.toLowerCase()}` }))
      : [
          { value: 'PASS', label: t('Bestått', 'Pass'), fail: false, cls: 'grade-pass' },
          { value: 'FAIL', label: t('Ikke bestått', 'Fail'), fail: true, cls: 'grade-fail' },
        ];

    let chosenGrade = saved.grade || '';
    const defaultTerm = saved.term || '2026-H';
    const rateState = { difficulty: null, workload: null, relevance: null };
    const rateConfigs = [
      { key: 'difficulty', label: t('Nivå (valgfritt)', 'Difficulty (optional)'), lo: t('Svært lett', 'Very easy'), hi: t('Svært vanskelig', 'Very hard') },
      { key: 'workload', label: t('Arbeidsmengde', 'Workload'), lo: t('Liten', 'Light'), hi: t('Svært stor', 'Very heavy') },
      { key: 'relevance', label: t('Relevans', 'Relevance'), lo: t('Lav', 'Low'), hi: t('Svært relevant', 'Very relevant') },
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
          sub: t(`Offisiell emnebeskrivelse og tidligere eksamensoppgaver hos ${course.school}`, `Official course description and past exams at ${course.school}`),
          badge: t('0 kr · Offisiell ↗', 'Free · Official ↗'),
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
    const medCls = stats.medianBarKey ? gradeCssClass(stats.medianBarKey) : gCls;
    const passAvgCls = stats.passAvgLetter ? gradeCssClass(stats.passAvgLetter) : gCls;
    const kpiStripHtml = isAf && stats.medianLabel
      ? `<div class="eb-kpi-strip" aria-label="${esc(t(`Nøkkeltall for ${course.code}`, `Key metrics for ${course.code}`))}">
          <div class="eb-kpi-tile" title="${esc(t('50-persentilen i emnet — påvirkes ikke av skjev stryk-hale', '50th-percentile student grade — immune to left-skewed fail tails'))}">
            <span class="eb-kpi-label">${esc(t('Mediankarakter', 'Median Grade'))}</span>
            <strong class="eb-kpi-val">
              <span class="eb-kpi-grade-pill ${medCls}">${esc(stats.medianLabel)}</span>
              ${stats.medianPoints != null ? `<span class="eb-kpi-num">${stats.medianPoints.toFixed(1)}</span>` : ''}
            </strong>
            <span class="eb-kpi-sub">${esc(t('Typetall', 'Mode'))} ${esc(stats.modeLabel)} (${Math.round(stats.modePct)}%) · ${fmtInt(course.total)} ${esc(t('kand.', 'cand.'))}</span>
          </div>
          <div class="eb-kpi-tile" title="${esc(t('Karaktersnitt for beståtte karakterer A–E (ekskl. F = 0, som på vitnemål)', 'Mean GPA of passing grades A–E (excludes F = 0, matching Norwegian diploma GPA)'))}">
            <span class="eb-kpi-label">${esc(t('Bestått-snitt (A–E)', 'Pass Avg (A–E)'))}</span>
            <strong class="eb-kpi-val">
              ${stats.passAvg != null ? `<span class="eb-kpi-grade-pill ${passAvgCls}">${esc(stats.passAvgLetter)}</span><span class="eb-kpi-num">${stats.passAvg.toFixed(2)}</span>` : '—'}
            </strong>
            <span class="eb-kpi-sub">${course.avg != null ? `${esc(t('Alle inkl. F:', 'All avg:'))} ${esc(localizeGrade(course.grade))} (${Number(course.avg).toFixed(2)})` : esc(t('Uten F (0)', 'Excludes F (0)'))}</span>
            ${deltaPillHtml}
          </div>
          <div class="eb-kpi-tile">
            <span class="eb-kpi-label">${esc(t('Strykprosent', 'Fail Rate'))}</span>
            <strong class="eb-kpi-val${Number(course.failPct || 0) >= 15 ? ' is-danger' : ''}">${Number(course.failPct || 0).toFixed(1)}%</strong>
            <span class="eb-kpi-sub">${fmtInt(stats.failCount)} ${esc(t('av', 'of'))} ${fmtInt(stats.total)} ${esc(t('strøk', 'failed'))}</span>
          </div>
          <div class="eb-kpi-tile">
            <span class="eb-kpi-label">${esc(t('A + B-andel', 'A + B Share'))}</span>
            <strong class="eb-kpi-val">${stats.abPct.toFixed(1)}%</strong>
            <span class="eb-kpi-sub">A: ${Math.round(stats.aPct)}% · B: ${Math.round(stats.bPct)}%</span>
          </div>
          <div class="eb-kpi-tile" id="eb-kpi-rating-tile">
            ${buildRatingTileHtml(live)}
          </div>
        </div>`
      : `<div class="eb-kpi-strip" aria-label="${esc(t(`Nøkkeltall for ${course.code}`, `Key metrics for ${course.code}`))}">
          <div class="eb-kpi-tile">
            <span class="eb-kpi-label">${esc(t('Snittkarakter', 'Average Grade'))}</span>
            <strong class="eb-kpi-val">
              <span class="eb-kpi-grade-pill ${gCls}">${esc(localizeGrade(course.grade))}</span>
              ${course.avg != null ? `<span class="eb-kpi-num">${Number(course.avg).toFixed(2)}</span>` : ''}
            </strong>
            ${deltaPillHtml}
          </div>
          <div class="eb-kpi-tile">
            <span class="eb-kpi-label">${esc(t('Strykprosent', 'Fail Rate'))}</span>
            <strong class="eb-kpi-val${Number(course.failPct || 0) >= 15 ? ' is-danger' : ''}">${Number(course.failPct || 0).toFixed(1)}%</strong>
            <span class="eb-kpi-sub">${fmtInt(stats.failCount)} ${esc(t('av', 'of'))} ${fmtInt(stats.total)} ${esc(t('strøk', 'failed'))}</span>
          </div>
          <div class="eb-kpi-tile">
            <span class="eb-kpi-label">${esc(t('Bestått-andel', 'Pass Rate'))}</span>
            <strong class="eb-kpi-val">${stats.passPct.toFixed(1)}%</strong>
            <span class="eb-kpi-sub">${esc(t('Bestått av', 'Passed of'))} ${fmtInt(stats.total)}</span>
          </div>
          <div class="eb-kpi-tile">
            <span class="eb-kpi-label">${esc(t('Vanligste karakter', 'Most Common Grade'))}</span>
            <strong class="eb-kpi-val"><span class="eb-kpi-grade-pill ${modeCls}">${esc(stats.modeLabel)}</span></strong>
            <span class="eb-kpi-sub">${Math.round(stats.modePct)}% · ${fmtInt(course.total)} ${esc(t('kand.', 'candidates'))}</span>
          </div>
          <div class="eb-kpi-tile" id="eb-kpi-rating-tile">
            ${buildRatingTileHtml(live)}
          </div>
        </div>`;

    dlg.innerHTML = `
      <div class="eb-dlg-head">
        <div class="eb-dlg-head-main">
          <span class="eyebrow">${esc(headerMeta.join(' · '))}</span>
          <h2 class="eb-dlg-title" id="eb-detail-title">${esc(course.name)}</h2>
        </div>
        <div class="eb-dlg-head-actions">
          <button type="button" class="ghost-btn eb-btn-sm" id="eb-detail-copy">${esc(t('Kopier lenke', 'Copy link'))}</button>
          <button type="button" class="ghost-btn eb-btn-sm eb-compare-toggle${isCompared ? ' active' : ''}" id="eb-detail-compare" aria-pressed="${isCompared ? 'true' : 'false'}">${esc(isCompared ? t('✓ Valgt', '✓ Selected') : t('+ Sammenlign', '+ Compare'))}</button>
          <button type="button" class="ghost-btn eb-btn-sm" id="eb-detail-close" aria-label="${esc(t('Lukk', 'Close'))}">${esc(t('Lukk', 'Close'))}</button>
        </div>
      </div>

      <div class="eb-dlg-body">
        ${kpiStripHtml}

        <div id="eb-exam-format-slot" class="eb-exam-fmt-slot" aria-live="polite"></div>

        <div class="eb-tabs" role="tablist" aria-label="${esc(t('Emnevisning', 'Course view'))}">
          <button type="button" class="eb-tab" role="tab" id="eb-tab-btn-stats" aria-controls="eb-panel-stats" aria-selected="${startTab === 'stats' ? 'true' : 'false'}" tabindex="${startTab === 'stats' ? '0' : '-1'}" data-tab="stats">${esc(t('Karakterstatistikk', 'Grade Statistics'))}</button>
          <button type="button" class="eb-tab" role="tab" id="eb-tab-btn-live" aria-controls="eb-panel-live" aria-selected="${startTab === 'live' ? 'true' : 'false'}" tabindex="${startTab === 'live' ? '0' : '-1'}" data-tab="live">${t('Min karakter &amp; Live kull', 'My Grade &amp; Live Cohort')}${saved.grade ? ` <span class="eb-tab-dot">(${esc(localizeGradeShort(saved.grade))})</span>` : ''}</button>
          <button type="button" class="eb-tab" role="tab" id="eb-tab-btn-pensum" aria-controls="eb-panel-pensum" aria-selected="${startTab === 'pensum' ? 'true' : 'false'}" tabindex="${startTab === 'pensum' ? '0' : '-1'}" data-tab="pensum">${t('Pensum &amp; priser', 'Reading List &amp; Prices')}</button>
        </div>

        <div class="eb-tab-panel" role="tabpanel" id="eb-panel-stats" aria-labelledby="eb-tab-btn-stats"${startTab !== 'stats' ? ' hidden' : ''}>
          <section class="eb-section-box">
            <h3 class="eb-section-title">
              <span>${esc(t('Offisiell karakterfordeling (HK-dir DBH)', 'Official Grade Distribution (HK-dir DBH)'))}</span>
              <span class="muted" style="font-weight:500;font-size:11.5px">${fmtInt(stats.total)} ${esc(t('karakterer · hold over søyle', 'grades · hover a bar'))}</span>
            </h3>
            <div id="eb-main-dist-slot">${buildDistributionSvgChart(course, saved.grade || '', null, 'official')}</div>
          </section>

          <section class="eb-section-box">
            <h3 class="eb-section-title">
              <span>${t('5-års utvikling:', '5-Year Trend:')} ${trend.mode === 'pass' ? t('Bestått-andel &amp; strykprosent', 'Pass Rate &amp; Fail Rate') : t('Snittkarakter &amp; strykprosent', 'Average Grade &amp; Fail Rate')}</span>
              <span class="muted" style="font-weight:500;font-size:11.5px">HK-dir DBH (NLOD)</span>
            </h3>
            <div id="eb-main-trend-slot">${buildDualTrendSvgChart(course)}</div>
          </section>

          <section class="eb-section-box">
            <div class="eb-card-badges" aria-label="${esc(t('Datakilder', 'Data sources'))}">${provenanceChips}</div>
            ${officialLinks ? `
              <h3 class="eb-section-title">
                <span>${t('Offisielle eksamensoppgaver &amp; emnebeskrivelse', 'Official Past Exams &amp; Course Description')}</span>
                <span class="muted" style="font-weight:500;font-size:11.5px">${esc(course.school)}</span>
              </h3>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <a class="ghost-btn eb-btn-sm" href="${esc(officialLinks.examUrl)}" target="_blank" rel="noopener">${esc(officialLinks.examLabel)} ↗</a>
                ${officialLinks.syllabusUrl !== officialLinks.examUrl ? `<a class="ghost-btn eb-btn-sm" href="${esc(officialLinks.syllabusUrl)}" target="_blank" rel="noopener">${esc(officialLinks.syllabusLabel)} ↗</a>` : ''}
                ${officialLinks.archiveUrl && officialLinks.archiveUrl !== officialLinks.examUrl && officialLinks.archiveUrl !== officialLinks.syllabusUrl ? `<a class="ghost-btn eb-btn-sm" href="${esc(officialLinks.archiveUrl)}" target="_blank" rel="noopener">${esc(officialLinks.archiveLabel || t('Eksamensarkiv', 'Exam Archive'))} ↗</a>` : ''}
              </div>
              ${syncedPortalLinks.length ? `
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px">
                  ${syncedPortalLinks.map((lk) => `<a class="eb-rating-chip" style="text-decoration:none;color:var(--accent)" href="${esc(lk.url)}" target="_blank" rel="noopener">${esc([lk.year, localizeSemester(lk.semester), lk.kind === 'guide' ? t('Sensorveiledning', 'Examiner Guide') : t('Eksamen', 'Exam')].filter(Boolean).join(' · ') || lk.label)} ↗</a>`).join('')}
                </div>` : ''}
            ` : ''}
            <div class="eb-detail-cta-bar">
              ${primaryPracticeCta}
              <a class="ghost-btn" href="./?import_exam=1&amp;course_code=${encodeURIComponent(course.code || '')}&amp;school=${encodeURIComponent(course.school || '')}&amp;course_title=${encodeURIComponent(String(course.name || '').slice(0, 90))}" rel="nofollow" title="${esc(t('Åpne egen nedlastet eksamens-PDF i privat tidsstyrt prøveeksamen (Åndsverkloven § 26)', 'Open your own downloaded exam PDF in a private timed mock exam (Copyright Act § 26)'))}">${esc(t('Øv på eksamens-PDF →', 'Practice exam PDF →'))}</a>
              <button type="button" class="ghost-btn" data-jump-tab="live">${esc(saved.grade ? t('Endre min karakter', 'Update my grade') : t('Logg din karakter anonymt →', 'Log your grade anonymously →'))}</button>
            </div>
          </section>
        </div>

        <div class="eb-tab-panel" role="tabpanel" id="eb-panel-live" aria-labelledby="eb-tab-btn-live"${startTab !== 'live' ? ' hidden' : ''}>
          <section class="eb-section-box">
            <h3 class="eb-section-title">
              <span>${esc(t('Live studentkull (anonymt før DBH publiseres)', 'Live Student Cohort (anonymous before DBH publishes)'))}</span>
              <span class="eb-price-pill">${esc(t('k-anonymitet ≥ 5', 'k-anonymity ≥ 5'))}</span>
            </h3>
            <div id="eb-live-cohort-slot"><p class="muted" style="margin:0;font-size:12.5px">${esc(t('Laster anonyme studenttall…', 'Loading anonymous student stats…'))}</p></div>
          </section>

          <form class="eb-section-box" id="eb-grade-form">
            <h3 class="eb-section-title">
              <span>${t('Sammenlign &amp; logg din eksamenskarakter (100% anonymt)', 'Compare &amp; Log Your Exam Grade (100% Anonymous)')}</span>
            </h3>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <label for="eb-term-sel" style="font-size:12px;font-weight:650;color:var(--muted)">${esc(t('Semester', 'Term'))}</label>
              <select id="eb-term-sel" class="eb-select" style="min-height:36px;padding:6px 10px;font-size:13px">
                <option value="2026-H"${defaultTerm === '2026-H' ? ' selected' : ''}>${esc(t('Høst 2026', 'Autumn 2026'))}</option>
                <option value="2026-V"${defaultTerm === '2026-V' ? ' selected' : ''}>${esc(t('Vår 2026', 'Spring 2026'))}</option>
                <option value="2025-H"${defaultTerm === '2025-H' ? ' selected' : ''}>${esc(t('Høst 2025', 'Autumn 2025'))}</option>
                <option value="2025-V"${defaultTerm === '2025-V' ? ' selected' : ''}>${esc(t('Vår 2025', 'Spring 2025'))}</option>
                <option value="2024-H"${defaultTerm === '2024-H' ? ' selected' : ''}>${esc(t('Høst 2024', 'Autumn 2024'))}</option>
              </select>
              <input type="number" id="eb-score-pct" min="0" max="100" step="0.5" aria-label="${esc(t('Valgfri poengprosent', 'Optional score percentage'))}" placeholder="${esc(t('Valgfri poeng %', 'Optional score %'))}" value="${saved.scorePct != null ? esc(saved.scorePct) : ''}" style="width:142px;min-height:36px;padding:6px 10px;border-radius:10px;border:1px solid var(--line);background:var(--panel);color:var(--ink);font-size:13px">
            </div>

            <div class="eb-grade-pills" id="eb-grade-pills" role="group" aria-label="${esc(t('Velg eksamenskarakter', 'Choose exam grade'))}">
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
              <button type="submit" class="primary-btn" id="eb-grade-submit">${esc(saved.grade ? t('Oppdater anonym karakter', 'Update anonymous grade') : t('Lagre anonym karakter', 'Save anonymous grade'))}</button>
              <span id="eb-grade-status" class="muted" style="font-size:12px"></span>
            </div>
            <p class="eb-privacy-note">
              ${esc(t(
                'Personvern: Lagres kun med en kryptert enveis-hash (HMAC-SHA-256) slik at du kan endre karakteren din uten dobbeltelling — ingen profil-ID, e-post, navn eller IP lagres i karaktertabellen. Kull-fordeling vises først når minst 5 studenter har rapportert.',
                'Privacy: Stored only with a keyed one-way hash (HMAC-SHA-256) so you can update your grade without double-counting — no profile ID, email, name, or IP is stored in the grades table. Cohort distributions unlock only once at least 5 students have reported.'
              ))}
            </p>
          </form>
        </div>

        <div class="eb-tab-panel" role="tabpanel" id="eb-panel-pensum" aria-labelledby="eb-tab-btn-pensum"${startTab !== 'pensum' ? ' hidden' : ''}>
          <section class="eb-section-box eb-official-pensum-section" id="eb-official-pensum-slot" aria-live="polite"></section>

          <section class="eb-section-box eb-manual-book-section">
            <h3 class="eb-section-title">
              <span>${esc(t('Søk etter annen bok eller ISBN-13', 'Search another book or ISBN-13'))}</span>
              <span class="muted" style="font-weight:500;font-size:11.5px">${esc(t('Norli · ARK · Oria · NB.no · brukt', 'Norli · ARK · Oria · NB.no · used'))}</span>
            </h3>
            <div>
              <label for="eb-book-q" class="eb-sr-only">${esc(t('Søk etter annen bok eller ISBN-13', 'Search another book or ISBN-13'))}</label>
              <form class="eb-book-form" id="eb-book-form">
                <input type="search" id="eb-book-q" value="${esc(initialManualInputVal)}" placeholder="${esc(t('Tittel eller ISBN-13 (f.eks. 9781292411552)…', 'Title or ISBN-13 (e.g. 9781292411552)…'))}">
                <button type="submit" class="primary-btn">${esc(t('Søk bok', 'Search book'))}</button>
              </form>
            </div>
            <div id="eb-prices-slot" class="eb-prices-slot" aria-live="polite"></div>
            <div id="eb-nb-slot"></div>
            <div class="eb-source-grid" id="eb-sources-slot">${renderSourcesHtml(defaultBookQuery, primaryBook)}</div>
            <p class="muted" style="margin:0;font-size:12px;line-height:1.45">
              ${t(
                'Har du allerede din egen kjøpte PDF? Dra og slipp den privat inn i <a href="./">Study-OS</a> for lokal side-ved-side-lesing mens du løser oppgaver (filer forlater aldri nettleseren din).',
                'Already own your textbook PDF? Drag and drop it privately into <a href="./">Study-OS</a> for local side-by-side reading while solving problems (files never leave your browser).'
              )}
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
            <span>${esc(t('Offisiell pensumliste', 'Official Reading List'))}</span>
            <span class="eb-pensum-source-pill">${esc(course.school)}</span>
          </h3>
          <span class="eb-pensum-syncing">${esc(t('Henter fra offisiell kilde…', 'Fetching from official source…'))}</span>
        </div>
        <div class="eb-pensum-skeleton" aria-busy="true" aria-label="${esc(t('Laster offisiell pensumliste', 'Loading official reading list'))}">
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
            ? t(
                `Kunne ikke kontakte offisiell pensumtjeneste for ${course.code} akkurat nå — bruker live Norli/ARK-søk og hurtiglenker under.`,
                `Could not reach the official reading list service for ${course.code} right now — using live Norli/ARK search and quick links below.`
              )
            : t(
                `Ingen digital pensumliste registrert for ${course.code} ennå — åpne emnebeskrivelsen eller bruk live boksøk under.`,
                `No digital reading list registered for ${course.code} yet — open the course description or use live book search below.`
              ));
        officialPensumSlot.innerHTML = `
          <div class="eb-pensum-header">
            <h3 class="eb-section-title eb-pensum-heading">
              <span>${esc(t('Offisiell pensumliste', 'Official Reading List'))}</span>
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
        ? `<div class="eb-term-switcher" role="tablist" aria-label="${esc(t('Velg studieår', 'Select academic year'))}">
            ${terms.map((termObj, idx) => {
              const active = idx === activePensumTermIdx;
              return `<button type="button" class="eb-term-tab${active ? ' active' : ''}" role="tab" aria-selected="${active ? 'true' : 'false'}" data-pensum-term-idx="${idx}">
                <span>${esc(formatTermTabLabel(termObj, idx))}</span>
                <span class="eb-term-cnt">${fmtInt(termObj.books.length)}</span>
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
            diffTagHtml = `<span class="eb-book-diff-tag is-new">${esc(t('Ny i år', 'New this year'))}</span>`;
          } else if (isViewingPrevious && (diff.removed || []).some((x) => booksLikelyMatch(b, x))) {
            diffTagHtml = `<span class="eb-book-diff-tag is-removed">${esc(t('Utgått i år', 'Removed this year'))}</span>`;
          }
        }

        return `
          <article class="eb-pensum-book${b.required ? ' is-required' : ' is-recommended'}">
            <div class="eb-pensum-book-top">
              <div class="eb-pensum-book-badges">
                <span class="eb-imp-badge ${b.required ? 'is-required' : 'is-recommended'}">${esc(localizeImportance(b.importance, b.required))}</span>
                ${b.freeOerUrl ? `<a class="eb-oer-badge" href="${esc(b.freeOerUrl)}" target="_blank" rel="noopener noreferrer">${esc(t('Gratis OER ↗', 'Free OER ↗'))}</a>` : ''}
                ${diffTagHtml}
              </div>
              ${b.isbn ? `<span class="eb-isbn-chip">ISBN ${esc(b.isbn)}</span>` : ''}
            </div>
            <h4 class="eb-pensum-book-title">${esc(b.title)}</h4>
            ${metaLine ? `<p class="eb-pensum-book-meta">${esc(metaLine)}</p>` : ''}
            ${b.note ? `<p class="eb-pensum-book-note">${esc(b.note)}</p>` : ''}
            <div class="eb-book-live-prices-slot" data-book-price-slot="${idx}">
              ${needsManualCheck ? `<div class="eb-book-live-prices is-deferred"><button type="button" class="eb-check-price-btn" data-check-book-idx="${idx}">${esc(t('Sjekk live NOK-pris', 'Check live NOK price'))}</button></div>` : ''}
            </div>
            ${buildBookQuickLinksHtml(b, instObj)}
          </article>
        `;
      }).join('');

      officialPensumSlot.innerHTML = `
        <div class="eb-pensum-header">
          <h3 class="eb-section-title eb-pensum-heading">
            <span>${esc(t('Offisiell pensumliste', 'Official Reading List'))}</span>
            <span class="eb-pensum-source-pill">${esc(pensumData.sourceLabel || 'Emnebase')}</span>
          </h3>
          ${syncing ? `<span class="eb-pensum-syncing">${esc(t('Sjekker oppdateringer…', 'Checking updates…'))}</span>` : ''}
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
            ? t(` (${pricedCount} av ${paidTargetCount} bøker)`, ` (${pricedCount} of ${paidTargetCount} books)`)
            : '';
          const oerExtra = freeOerCount > 0 ? t(` + ${freeOerCount} gratis OER`, ` + ${freeOerCount} free OER`) : '';
          pillEl.hidden = false;
          pillEl.className = 'eb-pensum-total-pill is-priced';
          pillEl.textContent = t(
            `Estimert nytt pensum${partialNote}: fra ${fmtNok(sumNok)} (${storeTxt})${oerExtra} · eller gratis via Oria`,
            `Est. new textbooks${partialNote}: from ${fmtNok(sumNok)} (${storeTxt})${oerExtra} · or free via Oria`
          );
        } else if (freeOerCount > 0 && paidTargetCount === 0) {
          pillEl.hidden = false;
          pillEl.className = 'eb-pensum-total-pill is-free';
          pillEl.textContent = t('Pensum: 0 kr · Gratis Open Access (OER)', 'Reading list: 0 NOK · Free Open Access (OER)');
        } else if (pendingCount === 0 && paidTargetCount > 0) {
          pillEl.hidden = false;
          pillEl.className = 'eb-pensum-total-pill is-neutral';
          pillEl.textContent = t('Bibliotek & brukt: lån gratis via Oria eller sammenlign på Bookis/Finn.no', 'Library & used: borrow free via Oria or compare on Bookis/Finn.no');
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
          liveSlot.innerHTML = `<p class="muted" style="margin:0;font-size:12.5px">${esc(t('Kunne ikke hente sanntidstall akkurat nå — offisiell HK-dir DBH-persentil fungerer fortsatt umiddelbart under.', 'Could not load live stats right now — official HK-dir DBH percentiles still work immediately below.'))}</p>`;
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
        btn.textContent = t('Kopiert ✓', 'Copied ✓');
        setTimeout(() => { btn.textContent = t('Kopier lenke', 'Copy link'); }, 1800);
      }
    });
    dlg.querySelector('#eb-detail-compare')?.addEventListener('click', (ev) => {
      toggleCompareCourse(course.id);
      const nowSelected = compareIds.includes(course.id);
      ev.currentTarget.classList.toggle('active', nowSelected);
      ev.currentTarget.setAttribute('aria-pressed', nowSelected ? 'true' : 'false');
      ev.currentTarget.textContent = nowSelected ? t('✓ Valgt', '✓ Selected') : t('+ Sammenlign', '+ Compare');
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
        if (statusEl) statusEl.textContent = t('Velg karakteren din først.', 'Choose your grade first.');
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
      if (statusEl) statusEl.textContent = t('Lagrer anonymt…', 'Saving anonymously…');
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
          const shortLbl = localizeGradeShort(chosenGrade);
          liveTabBtn.innerHTML = `${t('Min karakter &amp; Live kull', 'My Grade &amp; Live Cohort')} <span class="eb-tab-dot">(${esc(shortLbl)})</span>`;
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
        if (statusEl) statusEl.textContent = t('Lagret anonymt ✓ (kan oppdateres senere ved klage)', 'Saved anonymously ✓ (can be updated later after appeal)');
      } catch (err) {
        if (openId !== detailOpenSeq) return;
        if (statusEl) statusEl.textContent = err?.message || t('Kunne ikke lagre akkurat nå.', 'Could not save right now.');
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
        showToast(t('Maks 3 emner kan sammenlignes samtidig — fjern ett først.', 'You can compare up to 3 courses at once — remove one first.'));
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
          <span class="eb-compare-title">${esc(t('Sammenlign', 'Compare'))} (${selected.length}/${MAX_COMPARE})</span>
          ${selected.map((c, i) => `
            <span class="eb-compare-chip">
              <i class="eb-series-dot" style="background:${COMPARE_COLORS[i]}"></i>
              <strong>${esc(c.code)}</strong>
              <span class="eb-compare-chip-uni">${esc(c.school)}</span>
              <button type="button" class="eb-chip-remove" data-rm-compare="${esc(c.id)}" aria-label="${esc(t('Fjern', 'Remove'))} ${esc(c.code)}">&times;</button>
            </span>
          `).join('')}
        </div>
        <div class="eb-compare-bar-actions">
          <button type="button" class="primary-btn eb-btn-sm" id="eb-compare-open" ${canCompare ? '' : 'disabled'} title="${esc(canCompare ? t('Åpne sammenligning side-om-side', 'Open side-by-side comparison') : t('Velg minst 2 emner for å sammenligne', 'Select at least 2 courses to compare'))}">${esc(t('Sammenlign nå', 'Compare now'))} (${selected.length})</button>
          <button type="button" class="ghost-btn eb-btn-sm" id="eb-compare-copy">${esc(t('Kopier lenke', 'Copy link'))}</button>
          <button type="button" class="ghost-btn eb-btn-sm" id="eb-compare-clear">${esc(t('Tøm', 'Clear'))}</button>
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
        btn.textContent = t('Kopiert ✓', 'Copied ✓');
        setTimeout(() => { btn.textContent = t('Kopier lenke', 'Copy link'); }, 1800);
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
    const buckets = anyAf ? GRADE_LABELS : [t('Bestått', 'Pass'), t('Ikke bestått', 'Fail')];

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

    const gridSvg = ticks.map((tick) => {
      const y = +(baseY - (tick / axisMax) * plotH).toFixed(1);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="eb-svg-grid${tick === 0 ? ' is-base' : ''}" />
        <text x="${padL - 8}" y="${y + 3.5}" text-anchor="end" class="eb-svg-axis-lbl">${tick}%</text>`;
    }).join('');

    const slotW = plotW / buckets.length;
    const nSeries = series.length;
    const innerPad = 4;
    const barW = Math.min(24, (slotW * 0.72 - innerPad * (nSeries - 1)) / nSeries);
    const groupW = barW * nSeries + innerPad * (nSeries - 1);

    const readoutForBucket = (bIdx) => {
      const parts = series.map((s) => {
        if (anyAf && s.course.scale !== 'A-F') {
          return `${s.course.code} (${t('B/IB: stryk', 'Pass/Fail: fail')} ${Number(s.course.failPct || 0).toFixed(1)}%)`;
        }
        return `${s.course.code}: ${s.pcts[bIdx].toFixed(1)}%`;
      });
      return `${anyAf ? `${t('Karakter', 'Grade')} ${buckets[bIdx]}` : buckets[bIdx]} — ${parts.join(' · ')}`;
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
      ? `<p class="muted" style="margin:0;font-size:11.5px">${esc(t('Merk: Bestått/IB-emner vises kun på strykandel (F-kolonnen) i A–F-fordelingen.', 'Note: Pass/Fail courses are shown only on the fail share (F column) in the A–F distribution.'))}</p>`
      : '';

    return `<div class="eb-svg-chart-wrap" data-dist-chart="compare-dist">
      <div class="eb-trend-head-bar">
        <div class="eb-chart-readout" data-chart-readout>${esc(readoutForBucket(defaultBucket))}</div>
        <div class="eb-chart-legend">${legendHtml}</div>
      </div>
      <svg class="eb-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('Sammenligning av karakterfordeling', 'Grade distribution comparison'))}">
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
      return `<p class="muted" style="margin:0;font-size:13px">${esc(t('Ikke nok flerårige data til å tegne trend-sammenligning.', 'Not enough multi-year data to draw trend comparison.'))}</p>`;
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
            : `${s.course.code}: ${t('B/IB (stryk', 'Pass/Fail (fail')} ${rec.fail.toFixed(1)}%)`;
        }
        return `${s.course.code}: ${t('Bestått', 'Pass')} ${rec.passPct.toFixed(1)}%`;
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
      <svg class="eb-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('5-års trend-sammenligning', '5-year trend comparison'))}">
        ${gridSvg}
        ${yearColsSvg}
        ${linesSvg}
      </svg>
    </div>`;
  }

  function openCompareModal() {
    const courses = compareIds.map((id) => courseById.get(id)).filter(Boolean);
    if (courses.length < 2) {
      showToast(t('Velg minst 2 emner for å sammenligne.', 'Select at least 2 courses to compare.'));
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
          <span class="eyebrow">${esc(t('Side-om-side sammenligning · HK-dir DBH', 'Side-by-side comparison · HK-dir DBH'))}</span>
          <h2 class="eb-dlg-title" id="eb-compare-title">${courses.map((c) => esc(c.code)).join(' vs. ')}</h2>
        </div>
        <div class="eb-dlg-head-actions">
          <button type="button" class="ghost-btn eb-btn-sm" id="eb-cmp-copy">${esc(t('Kopier lenke', 'Copy link'))}</button>
          <button type="button" class="ghost-btn eb-btn-sm" id="eb-cmp-close" aria-label="${esc(t('Lukk', 'Close'))}">${esc(t('Lukk', 'Close'))}</button>
        </div>
      </div>

      <div class="eb-dlg-body">
        <div class="eb-compare-table-wrap">
          <table class="eb-compare-table">
            <thead>
              <tr>
                <th>${esc(t('Nøkkeltall', 'Metric'))}</th>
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
                <th>${esc(t('Lærested', 'University'))}</th>
                ${courses.map((c) => `<td>${esc(c.school)}</td>`).join('')}
              </tr>
              <tr>
                <th>${esc(t('Studiepoeng', 'Credits'))}</th>
                ${courses.map((c) => `<td>${c.credits ? `${esc(c.credits)} ${esc(t('stp', 'ECTS'))}` : '—'}</td>`).join('')}
              </tr>
              <tr>
                <th>${esc(t('Semester', 'Semester'))}</th>
                ${courses.map((c) => `<td>${esc(localizeSemester(c.sem) || '—')}</td>`).join('')}
              </tr>
              <tr>
                <th>${esc(t('Snittkarakter', 'Average Grade'))}</th>
                ${courses.map((c, i) => {
                  const isBest = bestAvg !== null && numericAvgs[i] === bestAvg;
                  const gCls = gradeCssClass(c.grade);
                  return `<td class="${isBest ? 'eb-best-cell' : ''}">
                    <span class="eb-mini-grade ${gCls}">${esc(localizeGrade(c.grade))}</span>
                    ${c.avg != null ? ` <strong>${Number(c.avg).toFixed(2)}</strong>` : ''}
                    ${isBest ? ` <span class="eb-best-tag">${esc(t('Høyest', 'Highest'))}</span>` : ''}
                  </td>`;
                }).join('')}
              </tr>
              <tr>
                <th>${esc(t('Strykprosent', 'Fail Rate'))}</th>
                ${courses.map((c, i) => {
                  const v = failVals[i];
                  const isBest = lowestFail !== null && v === lowestFail;
                  const isWorst = highestFail !== null && v === highestFail;
                  return `<td class="${isBest ? 'eb-best-cell' : isWorst ? 'eb-worst-cell' : ''}">
                    <strong>${v.toFixed(1)}%</strong>
                    ${isBest ? ` <span class="eb-best-tag">${esc(t('Lavest', 'Lowest'))}</span>` : ''}
                    ${isWorst ? ` <span class="eb-worst-tag">${esc(t('Høyest', 'Highest'))}</span>` : ''}
                  </td>`;
                }).join('')}
              </tr>
              <tr>
                <th>${esc(t('A + B / Bestått', 'A + B / Pass'))}</th>
                ${courses.map((c, i) => {
                  const v = abVals[i];
                  const isBest = bestAb !== null && v === bestAb;
                  return `<td class="${isBest ? 'eb-best-cell' : ''}">
                    <strong>${v.toFixed(1)}%</strong>
                    <span class="muted" style="font-size:11px">${distStats[i].isAf ? ' A+B' : ` ${esc(t('bestått', 'pass'))}`}</span>
                  </td>`;
                }).join('')}
              </tr>
              <tr>
                <th>${esc(t('Kandidater (DBH)', 'Candidates (DBH)'))}</th>
                ${courses.map((c) => `<td>${fmtInt(c.total)}</td>`).join('')}
              </tr>
              <tr>
                <th>${esc(t('Studentvurdering', 'Student Rating'))}</th>
                ${courses.map((c) => {
                  const lv = liveSummary[`${c.inst}:${normCode(c.code)}`];
                  if (lv && (lv.difficulty != null || lv.workload != null || lv.relevance != null)) {
                    const p = [];
                    if (lv.difficulty != null) p.push(`${t('Nivå', 'Diff.')} ${Number(lv.difficulty).toFixed(1)}`);
                    if (lv.workload != null) p.push(`${t('Arb.', 'Work.')} ${Number(lv.workload).toFixed(1)}`);
                    if (!p.length && lv.relevance != null) p.push(`${t('Rel.', 'Rel.')} ${Number(lv.relevance).toFixed(1)}`);
                    return `<td>${esc(p.join(' · '))}</td>`;
                  }
                  return '<td class="muted">—</td>';
                }).join('')}
              </tr>
              <tr>
                <th>${esc(t('Øving / Handling', 'Practice / Action'))}</th>
                ${courses.map((c) => {
                  const safeAppUrl = isSafeRelativeOrHttps(c.practice?.appUrl) ? c.practice.appUrl.trim() : './?view=course';
                  return `<td>${
                    c.practice
                      ? `<a class="primary-btn eb-btn-sm" href="${esc(safeAppUrl)}" rel="nofollow">${esc(t(`Øv gratis (${fmtInt(c.practice.questions)}) →`, `Practice free (${fmtInt(c.practice.questions)}) →`))}</a>`
                      : `<a class="ghost-btn eb-btn-sm" href="./?view=course" rel="nofollow">${esc(t('Synk Canvas →', 'Sync Canvas →'))}</a>`
                  }</td>`;
                }).join('')}
              </tr>
            </tbody>
          </table>
        </div>

        <section class="eb-section-box">
          <h3 class="eb-section-title">
            <span>${esc(t('Karakterfordeling side-om-side (%)', 'Grade Distribution Side-by-Side (%)'))}</span>
            <span class="muted" style="font-weight:500;font-size:11.5px">${esc(t('Hold over karaktergruppe', 'Hover a grade group'))}</span>
          </h3>
          <div id="eb-cmp-dist-slot">${buildCompareGroupedDistSvg(courses)}</div>
        </section>

        <section class="eb-section-box">
          <h3 class="eb-section-title">
            <span>${esc(t('5-års utvikling på felles akse', '5-Year Trend on Shared Axis'))}</span>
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
        btn.textContent = t('Kopiert ✓', 'Copied ✓');
        setTimeout(() => { btn.textContent = t('Kopier lenke', 'Copy link'); }, 1800);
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
      <button type="button" class="eb-pill${selectedUni === 'all' ? ' active' : ''}" data-eb-uni="all" aria-pressed="${selectedUni === 'all' ? 'true' : 'false'}">${esc(t('Alle', 'All'))} <span class="eb-pill-cnt">${fmtInt(total)}</span></button>
      ${uniBtns}
      <button type="button" class="eb-pill eb-pill-practice${practiceOnly ? ' active' : ''}" id="eb-practice-only" aria-pressed="${practiceOnly ? 'true' : 'false'}">${ebIcon('star', 13)} ${esc(t('Med Study-OS øving', 'With Study-OS practice'))}</button>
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
      const lbl = isEn() ? m.labelEn : m.label;
      return `<button type="button" class="eb-pill eb-major-pill${active ? ' active' : ''}${isEmpty ? ' is-zero' : ''}" data-eb-major="${esc(m.id)}" aria-pressed="${active ? 'true' : 'false'}">${esc(lbl)} <span class="eb-pill-cnt">${fmtInt(cnt)}</span></button>`;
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

  function syncStaticControlLabels() {
    const searchEl = document.getElementById('eb-search');
    if (searchEl) {
      searchEl.placeholder = t(
        'Søk emnekode, emnenavn eller bok (trykk / for å søke)…',
        'Search course code, course name, or book (press / to search)…'
      );
      searchEl.setAttribute('aria-label', t('Søk etter emnekode, emnenavn eller bok', 'Search by course code, course name, or book'));
    }

    const formatLabels = {
      all: t('Alle eksamensformer', 'All exam formats'),
      home: t('Hjemmeeksamen', 'Home Exam'),
      school: t('Skoleeksamen', 'School Exam'),
      portfolio: t('Mappe / Oppgave', 'Portfolio / Assignment'),
      oral: t('Muntlig', 'Oral'),
      mixed: t('Delt vurdering', 'Split Assessment'),
    };
    const formatEl = document.getElementById('eb-format');
    if (formatEl) {
      for (const opt of formatEl.options) {
        if (Object.hasOwn(formatLabels, opt.value)) opt.textContent = formatLabels[opt.value];
      }
    }

    const scaleLabels = {
      all: t('Alle skalaer', 'All scales'),
      'A-F': 'A–F',
      'B/IB': t('Bestått / IB', 'Pass / Fail'),
    };
    const scaleEl = document.getElementById('eb-scale');
    if (scaleEl) {
      for (const opt of scaleEl.options) {
        if (Object.hasOwn(scaleLabels, opt.value)) opt.textContent = scaleLabels[opt.value];
      }
    }

    const sortLabels = {
      popular: t('Mest populære', 'Most popular'),
      practice_first: t('Study-OS øving først', 'Study-OS practice first'),
      fail_desc: t('Høyest strykprosent', 'Highest fail rate'),
      hardest: t('Lavest snitt', 'Lowest avg grade'),
      easiest: t('Høyest snitt', 'Highest avg grade'),
      most_rated: t('Flest studentvurderinger', 'Most student ratings'),
      alpha: t('Alfabetisk A–Å', 'Alphabetical A–Z'),
    };
    const sortEl = document.getElementById('eb-sort');
    if (sortEl) {
      for (const opt of sortEl.options) {
        if (Object.hasOwn(sortLabels, opt.value)) opt.textContent = sortLabels[opt.value];
      }
    }

    const shareBtn = document.getElementById('eb-share-link');
    if (shareBtn) {
      shareBtn.textContent = t('Kopier lenke', 'Copy link');
      shareBtn.title = t('Kopier lenke til gjeldende filter og søk', 'Copy link to current filters and search');
    }

    const activeLang = isEn() ? 'en' : 'nb';
    document.querySelectorAll('.seo-lang-pill [data-set-lang]').forEach((btn) => {
      const active = btn.dataset.setLang === activeLang;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function wireLangPillFallback() {
    document.querySelectorAll('.seo-lang-pill [data-set-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.setLang === 'en' ? 'en' : 'nb';
        if (window.StudyI18n?.getLang?.() !== next) {
          window.StudyI18n?.setLang?.(next);
        }
      });
    });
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

    wireLangPillFallback();
    syncStaticControlLabels();
    window.addEventListener('studyos:langchange', () => {
      syncStaticControlLabels();
      if (!payload) return;
      renderUniPills();
      renderMajorPills();
      renderCompareBar();
      renderList();
      const acEl = document.getElementById('eb-autocomplete');
      if (acEl && !acEl.hidden && query.trim()) {
        renderAutocomplete(query);
      }
      const detailDlg = document.getElementById('eb-detail-dialog');
      if (detailDlg && detailDlg.open && activeDetailCourseId) {
        const activeCourse = courseById.get(activeDetailCourseId);
        if (activeCourse) {
          openCourseDetail(activeCourse, activeDetailTab || 'stats');
        }
      }
      const cmpDlg = document.getElementById('eb-compare-dialog');
      if (cmpDlg && cmpDlg.open && compareIds.length >= 2) {
        openCompareModal();
      }
    });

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
        listEl.innerHTML = `<div class="panel seo-card"><p class="muted" style="margin:0">${esc(t('Kunne ikke laste emnedata akkurat nå. Prøv å oppdatere siden.', 'Could not load course data right now. Try refreshing the page.'))}</p></div>`;
      }
    }

    let searchTimer = null;
    let searchIntentTimer = null;
    let lastTrackedSearch = '';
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
      clearTimeout(searchIntentTimer);
      searchIntentTimer = setTimeout(() => {
        const tok = String(query || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 28);
        if (tok.length >= 3 && tok !== lastTrackedSearch) {
          lastTrackedSearch = tok;
          window.StudyWebTelemetry?.track?.('search_intent', `emnebase:${tok}`);
        }
      }, 1100);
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
        shareBtn.textContent = t('Kopiert ✓', 'Copied ✓');
        showToast(t('Delbar lenke kopiert til utklippstavlen', 'Shareable link copied to clipboard'));
        setTimeout(() => { shareBtn.textContent = t('Kopier lenke', 'Copy link'); }, 1800);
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
