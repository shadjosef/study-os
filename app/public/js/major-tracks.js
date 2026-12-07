'use strict';

window.StudyMajorTracks = (() => {
  const DBH_DATA_URL = './emnebase.json';
  const PREFER_NOT_TO_SAY = 'prefer not to say';

  const CODE_EXTRACT_3_TO_6 = /(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})(?:\s*[-_]\s*|\s?)(\d{3,6})(?!\d)/;
  const CODE_EXTRACT_2 = /(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})[-_]?(\d{2})(?![A-Za-z0-9ÆØÅæøå])/;
  const SKIP_CODE_2_PREFIX = new Set([
    'WEEK', 'UKE', 'KAP', 'DEL', 'PART', 'MOD', 'SEM', 'DAG', 'DAY',
    'TEMA', 'LEC', 'LAB', 'SET', 'CH', 'NO', 'NR', 'VG', 'H2', 'V2',
  ]);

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

  const SCHOOL_INST_ALIASES = {
    '8241': '8241',
    'bi': '8241',
    'bi oslo': '8241',
    'bi-oslo': '8241',
    'handelshøyskolen bi': '8241',
    'bi norwegian business school': '8241',
    '1150': '1150',
    'ntnu': '1150',
    'norges teknisk-naturvitenskapelige universitet': '1150',
    '1110': '1110',
    'uio': '1110',
    'universitetet i oslo': '1110',
    'university of oslo': '1110',
    '1120': '1120',
    'uib': '1120',
    'universitetet i bergen': '1120',
    'university of bergen': '1120',
    '1171': '1171',
    'uia': '1171',
    'universitetet i agder': '1171',
    'university of agder': '1171',
    '1240': '1240',
    'nhh': '1240',
    'norges handelshøyskole': '1240',
    'norwegian school of economics': '1240',
    '1175': '1175',
    'oslomet': '1175',
    'oslo metropolitan university': '1175',
    '1130': '1130',
    'uit': '1130',
    'uit norges arktiske universitet': '1130',
    'universitetet i tromsø': '1130',
    'university of tromsø': '1130',
    'uit - the arctic university of norway': '1130',
  };

  function cleanText(value, maxLen = 160) {
    if (typeof value !== 'string') return '';
    return value.trim().replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').slice(0, maxLen);
  }

  function normCode(raw) {
    return String(raw || '').trim().toUpperCase().replace(/[\s\-_]+/g, '');
  }

  function extractCourseCode(rawCode, rawName = '') {
    for (const candidate of [rawCode, rawName]) {
      if (typeof candidate !== 'string') continue;
      const m = candidate.match(CODE_EXTRACT_3_TO_6);
      if (m) return `${m[1].toUpperCase()}${m[2]}`;
    }
    for (const candidate of [rawCode, rawName]) {
      if (typeof candidate !== 'string') continue;
      const m = candidate.match(CODE_EXTRACT_2);
      if (m && !SKIP_CODE_2_PREFIX.has(m[1].toUpperCase())) {
        return `${m[1].toUpperCase()}${m[2]}`;
      }
    }
    return '';
  }

  function cleanDisplayTitle(rawTitle) {
    let t = cleanText(rawTitle, 160);
    t = t.replace(/^[A-Za-zÆØÅæøå]{2,6}[-_\s]?\d{2,6}(?:-\d+)?\s+(?:\d{2}[HVhv]\s+)?/i, '');
    t = t.replace(/\s*[-–]\s*(?:Oslo|Bergen|Trondheim|Stavanger|Nettstudier|Campus\s+\w+)(?:\s+\d+)?\s*$/i, '');
    t = t.trim();
    return t.length >= 3 ? t : cleanText(rawTitle, 160);
  }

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

  function isProgramShellCourse(course) {
    if (!course || typeof course !== 'object') return false;
    const code = String(course.code || '').trim();
    const name = cleanText(course.name || course.title || '', 160);
    if (!name) return true;
    if (PROGRAM_SHELL_RE.test(name)) return true;
    if (!code && FILLER_TITLE_RE.test(name)) return true;
    const topics = Array.isArray(course.topics)
      ? course.topics
      : (Array.isArray(course.modules) ? course.modules : []);
    if (!code && hasProgramRoomTopics(topics)) return true;
    return false;
  }

  function matchCanonicalMajor(title) {
    for (const rule of MAJOR_DETECTION_RULES) {
      if (rule.re.test(title)) return rule.major;
    }
    return '';
  }

  function detectMajorFromCourses(courses) {
    if (!Array.isArray(courses) || !courses.length) return '';
    const shells = [];
    const codeless = [];
    for (const item of courses.slice(0, 100)) {
      if (!item || typeof item !== 'object') continue;
      const rawName = cleanText(item.name || item.title || '', 160);
      if (!rawName) continue;
      const explicitCode = String(item.code || '').trim();
      const extractedCode = extractCourseCode(explicitCode, rawName);
      const topics = Array.isArray(item.topics)
        ? item.topics
        : (Array.isArray(item.modules) ? item.modules : []);
      const isShell = PROGRAM_SHELL_RE.test(rawName)
        || (!explicitCode && !extractedCode && FILLER_TITLE_RE.test(rawName))
        || (!explicitCode && hasProgramRoomTopics(topics));
      if (isShell) {
        shells.push(rawName);
      } else if (!explicitCode && !extractedCode) {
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
      const cleaned = cleanDisplayTitle(rawName);
      const m = cleaned.match(GENERIC_DEGREE_SHELL_RE);
      if (m) {
        const sliced = cleanText(m[1], 60).replace(/[\s\-–—,:;|]+$/, '').trim();
        if (sliced.length >= 3) return sliced.slice(0, 60);
      }
    }
    return '';
  }

  const MAJOR_TRACKS = [
    {
      id: 'bi-ds',
      school: 'BI Oslo',
      inst: '8241',
      major: 'Data Science for Business',
      label: 'Data Science for Business',
      discipline: 'data',
      catalogCourseIds: ['econ-2522', 'acct-2527', 'ob-2537', 'prog-3021', 'math-2588'],
      current: [
        { code: 'EXC3420', title: 'Economics I', catalogId: 'econ-2522' },
        { code: 'EXC3430', title: 'Fundamentals of Accounting and Finance', catalogId: 'acct-2527' },
        { code: 'EXC3460', title: 'Organizational Behavior and Leadership', catalogId: 'ob-2537' },
        { code: 'EBA3400', title: 'Programming, Data Extraction & Visualisation', catalogId: 'prog-3021' },
        { code: 'EBA1181', dbhCode: 'EBA1180', title: 'Mathematics for Data Science', catalogId: 'math-2588' },
      ],
      future: [
        { code: 'EBA1182', dbhCode: 'EBA1180', title: 'Mathematics for Data Science II', catalogId: 'math2-1182', termHint: 'Spring' },
        { code: 'EBA2904', dbhCode: 'EXC2904', title: 'Statistics with Programming', catalogId: 'stats-2904', termHint: 'Spring' },
        { code: 'EBA3420', title: 'Databases', catalogId: 'db-3420', termHint: 'Spring' },
        { code: 'EBA3520', title: 'AI and Data Ethics', catalogId: 'ethics-3520', termHint: 'Spring' },
        { code: 'EBA3610', title: 'Decision Modelling Using Spreadsheets', termHint: 'Year 2' },
      ],
    },
    {
      id: 'bi-bba',
      school: 'BI Oslo',
      inst: '8241',
      major: 'BBA (Business Administration)',
      label: 'BBA (Business Administration)',
      discipline: 'business',
      catalogCourseIds: ['econ-2522', 'acct-2527', 'ob-2537'],
      current: [
        { code: 'EXC3420', title: 'Economics I', catalogId: 'econ-2522' },
        { code: 'EXC3430', title: 'Fundamentals of Accounting and Finance', catalogId: 'acct-2527' },
        { code: 'EXC3460', title: 'Organizational Behavior and Leadership', catalogId: 'ob-2537' },
        { code: 'EXC3401', title: 'Business Communication, Culture and Ethics' },
      ],
      future: [
        { code: 'EXC2910', title: 'Mathematics', termHint: 'Spring' },
        { code: 'EXC2904', title: 'Statistics', termHint: 'Spring' },
        { code: 'EXC2110', title: 'Basic Financial Management', termHint: 'Spring' },
        { code: 'EXC3505', title: 'Strategy', termHint: 'Year 2' },
        { code: 'EXC3602', title: 'International Marketing', termHint: 'Year 2' },
        { code: 'EXC3452', title: 'Financial Reporting & Analysis', termHint: 'Year 2' },
        { code: 'EXC2121', title: 'International Commercial Law', termHint: 'Year 2' },
      ],
    },
    {
      id: 'bi-okad',
      school: 'BI Oslo',
      inst: '8241',
      major: 'Økonomi og administrasjon (ØkAd)',
      label: 'Økonomi og administrasjon',
      discipline: 'econ',
      catalogCourseIds: ['econ-2522', 'acct-2527', 'ob-2537'],
      pinnedStatutes: ['rskl', 'asl', 'avtl', 'sktl'],
      current: [
        { code: 'SØK3420', title: 'Samfunnsøkonomi I', catalogId: 'econ-2522' },
        { code: 'BØK3430', title: 'Innføring i bedriftsøkonomi & finans', catalogId: 'acct-2527' },
        { code: 'ORG3403', title: 'Organisasjonsatferd og ledelse', catalogId: 'ob-2537' },
        { code: 'MET2910', title: 'Matematikk for økonomer' },
      ],
      future: [
        { code: 'MET2920', title: 'Statistikk for økonomer', termHint: 'Vår' },
        { code: 'BØK3423', title: 'Finans', termHint: 'Vår' },
        { code: 'JUR3420', title: 'Forretningsjus', termHint: 'Vår' },
        { code: 'SØK3500', title: 'Samfunnsøkonomi II', termHint: '2. år' },
        { code: 'MRK3580', title: 'Markedsføringsledelse og strategi', termHint: '2. år' },
        { code: 'STR3605', title: 'Strategi', termHint: '2. år' },
      ],
    },
    {
      id: 'bi-eiendomsmegling',
      school: 'BI Oslo',
      inst: '8241',
      major: 'Eiendomsmegling',
      label: 'Eiendomsmegling',
      discipline: 'eiendomsmegling',
      catalogCourseIds: ['acct-2527'],
      pinnedStatutes: ['emgl', 'emgf', 'avhl', 'buofl', 'esl', 'brl', 'tingl', 'husll', 'pbl', 'avtl'],
      current: [
        { code: 'EMS3416', title: 'Jus og eiendomsmegling' },
        { code: 'EMS3528', title: 'Eiendomsmegling I' },
        { code: 'EMS3521', title: 'Eiendomsjus I' },
        { code: 'BØK3430', title: 'Innføring i bedriftsøkonomi og finans', catalogId: 'acct-2527' },
      ],
      future: [
        { code: 'EMS3524', title: 'Eiendomsjus II', termHint: 'Vår' },
        { code: 'EMS3666', title: 'Eiendomsmegling II', termHint: '2. år' },
        { code: 'EMS3651', title: 'Oppgjør av eiendomshandler', termHint: '2. år' },
        { code: 'EMS3642', title: 'Eiendomsjus III', termHint: '2. år' },
        { code: 'EMS3623', title: 'Eiendomsmegling III', termHint: '3. år' },
        { code: 'EMS3670', title: 'Eiendomsutvikling', termHint: '3. år' },
      ],
    },
    {
      id: 'bi-forretningsjus',
      school: 'BI Oslo',
      inst: '8241',
      major: 'Jus / Forretningsjus',
      label: 'Forretningsjus og økonomi',
      discipline: 'law',
      catalogCourseIds: ['acct-2527'],
      pinnedStatutes: ['avtl', 'kjl', 'fkjl', 'asl', 'sktl', 'mval', 'aml', 'mfl', 'krrl', 'skl'],
      current: [
        { code: 'JUR3480', title: 'Juridisk metode og EØS-rett' },
        { code: 'JUR3470', title: 'Avtalerett og kjøpsrett' },
        { code: 'JUR3420', title: 'Forretningsjus' },
        { code: 'BØK3430', title: 'Innføring i bedriftsøkonomi og finans', catalogId: 'acct-2527' },
      ],
      future: [
        { code: 'JUR3517', title: 'Selskaps- og finansieringsrett', termHint: 'Vår' },
        { code: 'JUR3677', title: 'Skatte- og avgiftsrett', termHint: '2. år' },
        { code: 'JUR3613', title: 'Arbeidsrett', termHint: '2. år' },
        { code: 'JUR3641', title: 'Foretaksrett', termHint: '2. år' },
        { code: 'JUR3631', title: 'Markedsrett og etikk', termHint: '3. år' },
        { code: 'JUR3608', title: 'Markeds- og off.rettslig reg.', termHint: '3. år' },
      ],
    },
    {
      id: 'bi-regnskap',
      school: 'BI Oslo',
      inst: '8241',
      major: 'Regnskap og revisjon',
      label: 'Regnskap og revisjon',
      discipline: 'accounting',
      catalogCourseIds: ['acct-2527'],
      pinnedStatutes: ['rskl', 'bfl', 'revl', 'sktl', 'mval', 'sktfvl', 'asl'],
      current: [
        { code: 'BØK3430', title: 'Innføring i bedriftsøkonomi og finans', catalogId: 'acct-2527' },
        { code: 'BØK3532', title: 'Finansregnskap og regnskapsanalyse' },
        { code: 'JUR3420', title: 'Forretningsjus' },
        { code: 'MET2910', title: 'Matematikk for økonomer' },
      ],
      future: [
        { code: 'JUR3677', title: 'Skatte- og avgiftsrett', termHint: 'Vår' },
        { code: 'JUR3517', title: 'Selskaps- og finansieringsrett', termHint: '2. år' },
        { code: 'BØK3541', title: 'Økonomi- og virksomhetsstyring', termHint: '2. år' },
        { code: 'BØK3632', title: 'Finansiell styring', termHint: '2. år' },
        { code: 'BØK3423', title: 'Finans', termHint: 'Vår' },
      ],
    },
    {
      id: 'bi-finans',
      school: 'BI Oslo',
      inst: '8241',
      major: 'Finans',
      label: 'Finans',
      discipline: 'finance',
      catalogCourseIds: ['econ-2522', 'acct-2527'],
      pinnedStatutes: ['vphl', 'fal', 'asl', 'sktl'],
      current: [
        { code: 'FIN3400', title: 'Digitale verktøy & finansiell analyse' },
        { code: 'BØK3430', title: 'Innføring i bedriftsøkonomi og finans', catalogId: 'acct-2527' },
        { code: 'MET2910', title: 'Matematikk for økonomer' },
        { code: 'BØK3423', title: 'Finans' },
      ],
      future: [
        { code: 'FIN3521', title: 'Finansiering av bedrifter', termHint: 'Vår' },
        { code: 'FIN3522', title: 'Markets and Institutions', termHint: '2. år' },
        { code: 'FIN3523', title: 'Investments', termHint: '2. år' },
        { code: 'FIN3516', title: 'Valuation', termHint: '2. år' },
        { code: 'FIN3616', title: 'Financial Modelling in Practice', termHint: '3. år' },
        { code: 'FIN3618', title: 'Financial Econometrics', termHint: '3. år' },
        { code: 'FIN3621', title: 'Options and Futures', termHint: '3. år' },
      ],
    },
    {
      id: 'bi-markedsforing',
      school: 'BI Oslo',
      inst: '8241',
      major: 'Markedsføring / Marketing',
      label: 'Markedsføringsledelse',
      discipline: 'marketing',
      catalogCourseIds: ['ob-2537'],
      pinnedStatutes: ['mfl', 'krrl', 'pop', 'åvl'],
      current: [
        { code: 'MRK3420', title: 'Markedsføring' },
        { code: 'MRK3480', title: 'Forbrukeratferd' },
        { code: 'ORG3403', title: 'Organisasjonsatferd og ledelse', catalogId: 'ob-2537' },
        { code: 'MET2920', title: 'Statistikk for økonomer' },
      ],
      future: [
        { code: 'MRK3580', title: 'Markedsføringsledelse og strategi', termHint: 'Vår' },
        { code: 'MRK3503', title: 'Marketing Communication', termHint: '2. år' },
        { code: 'MRK3564', title: 'Merkevareledelse', termHint: '2. år' },
        { code: 'MRK3502', title: 'Bedriftsmarkedsføring, salg og forhandling', termHint: '2. år' },
        { code: 'MRK3481', title: 'Forbrukerpsykologi', termHint: 'Vår' },
        { code: 'JUR3631', title: 'Markedsrett og etikk', termHint: '3. år' },
      ],
    },
    {
      id: 'bi-sivilokonom',
      school: 'BI Oslo',
      inst: '8241',
      major: 'Siviløkonom',
      label: 'Siviløkonom',
      discipline: 'econ',
      catalogCourseIds: ['econ-2522', 'acct-2527', 'ob-2537'],
      pinnedStatutes: ['asl', 'rskl', 'sktl', 'avtl'],
      current: [
        { code: 'MET1180', title: 'Matematikk for siviløkonomer' },
        { code: 'MET1190', title: 'Statistikk' },
        { code: 'BØK3430', title: 'Innføring i bedriftsøkonomi og finans', catalogId: 'acct-2527' },
        { code: 'ORG3403', title: 'Organisasjonsatferd og ledelse', catalogId: 'ob-2537' },
      ],
      future: [
        { code: 'BØK3423', title: 'Finans', termHint: 'Vår' },
        { code: 'BØK3532', title: 'Finansregnskap og regnskapsanalyse', termHint: '2. år' },
        { code: 'BØK3541', title: 'Økonomi- og virksomhetsstyring', termHint: '2. år' },
        { code: 'MET1333', title: 'Økonometri', termHint: '2. år' },
        { code: 'JUR3420', title: 'Forretningsjus', termHint: '2. år' },
        { code: 'FIN3521', title: 'Finansiering av bedrifter', termHint: '3. år' },
      ],
    },
    {
      id: 'uia-okad',
      school: 'UiA',
      inst: '1171',
      major: 'Økonomi og administrasjon (ØkAd)',
      label: 'Økonomi og administrasjon',
      discipline: 'econ',
      catalogCourseIds: [],
      pinnedStatutes: ['rskl', 'asl', 'avtl'],
      current: [
        { code: 'BE-111', title: 'Innføring i finansregnskap' },
        { code: 'SE-112', title: 'Grunnleggende samfunnsøkonomi' },
        { code: 'ORG109', title: 'Organisasjonsteori' },
        { code: 'ORG126', title: 'Innovasjon og entreprenørskap' },
        { code: 'TFL126', title: 'Etikk, bærekraft og samfunnsansvar' },
      ],
      future: [
        { code: 'BE-110', title: 'Innføring i økonomisk styring', termHint: 'Vår' },
        { code: 'ME-111', title: 'Innføring i dataanalyse', termHint: 'Vår' },
        { code: 'BE-209', title: 'Driftsregnskap og budsjettering', termHint: '2. år' },
        { code: 'BE-210', title: 'Finansiering og investering', termHint: '2. år' },
        { code: 'ORG209', title: 'Strategisk ledelse', termHint: '2. år' },
      ],
    },
    {
      id: 'ntnu-data',
      school: 'NTNU',
      inst: '1150',
      major: 'Datateknologi / Informatikk',
      label: 'Datateknologi / Informatikk',
      discipline: 'cs',
      catalogCourseIds: [],
      current: [
        { code: 'TDT4110', title: 'Informasjonsteknologi, grunnkurs' },
        { code: 'TMA4100', title: 'Matematikk 1' },
        { code: 'EXPH0300', title: 'Examen philosophicum' },
        { code: 'TMA4140', title: 'Diskret matematikk' },
      ],
      future: [
        { code: 'TDT4100', title: 'Objektorientert programmering', termHint: 'Vår' },
        { code: 'TMA4105', title: 'Matematikk 2', termHint: 'Vår' },
        { code: 'TDT4120', title: 'Algoritmer og datastrukturer', termHint: '2. år' },
        { code: 'TDT4145', title: 'Datamodellering og databasesystemer', termHint: '2. år' },
        { code: 'TMA4245', title: 'Statistikk', termHint: '2. år' },
        { code: 'BBAN4001', title: 'Data Science', termHint: 'Valgemne' },
      ],
    },
    {
      id: 'ntnu-indok',
      school: 'NTNU',
      inst: '1150',
      major: 'Indøk (Industriell økonomi)',
      label: 'Indøk',
      discipline: 'indok',
      catalogCourseIds: [],
      current: [
        { code: 'TDT4110', title: 'Informasjonsteknologi, grunnkurs' },
        { code: 'TMA4100', title: 'Matematikk 1' },
        { code: 'EXPH0300', title: 'Examen philosophicum' },
        { code: 'TIØ4105', title: 'Industriell økonomisk styring' },
      ],
      future: [
        { code: 'TMA4105', title: 'Matematikk 2', termHint: 'Vår' },
        { code: 'TIØ4252', title: 'Teknologiledelse', termHint: '2. år' },
        { code: 'TIØ4146', title: 'Finans for teknisk-naturvitenskapelige studenter', termHint: '2. år' },
        { code: 'TMA4245', title: 'Statistikk', termHint: '2. år' },
        { code: 'TDT4120', title: 'Algoritmer og datastrukturer', termHint: '2. år' },
      ],
    },
    {
      id: 'nhh-okad',
      school: 'NHH',
      inst: '1240',
      major: 'Økonomi og administrasjon (ØkAd)',
      label: 'Økonomi og administrasjon',
      discipline: 'econ',
      catalogCourseIds: [],
      pinnedStatutes: ['rskl', 'asl', 'avtl'],
      current: [
        { code: 'BED1', title: 'Grunnleggende bedriftsøkonomi' },
        { code: 'SAM1', title: 'Introduksjon til samfunnsøkonomi' },
        { code: 'MET1', title: 'Matematikk for økonomer' },
        { code: 'SOL1', title: 'Psykologi og ledelse' },
      ],
      future: [
        { code: 'BED2', title: 'Finansregnskap', termHint: 'Vår' },
        { code: 'SAM2', title: 'Mikroøkonomi', termHint: 'Vår' },
        { code: 'MET2', title: 'Statistikk for økonomer', termHint: 'Vår' },
        { code: 'BED3', title: 'Investering og finans', termHint: '2. år' },
        { code: 'BED4', title: 'Bedriftsøkonomiske beslutninger', termHint: '2. år' },
        { code: 'MET3', title: 'Databehandling for økonomer', termHint: '2. år' },
      ],
    },
    {
      id: 'uio-inf',
      school: 'UiO',
      inst: '1110',
      major: 'Datateknologi / Informatikk',
      label: 'Informatikk',
      discipline: 'cs',
      catalogCourseIds: [],
      current: [
        { code: 'IN1000', title: 'Introduksjon til objektorientert programmering' },
        { code: 'IN1020', title: 'Introduksjon til datateknologi' },
        { code: 'EXPHIL03', title: 'Examen philosophicum' },
      ],
      future: [
        { code: 'IN1010', title: 'Objektorientert programmering', termHint: 'Vår' },
        { code: 'IN1030', title: 'Systemer, krav og konsekvenser', termHint: 'Vår' },
        { code: 'IN1150', title: 'Logiske metoder', termHint: 'Vår' },
        { code: 'IN1050', title: 'Design, bruk, interaksjon', termHint: '2. år' },
      ],
    },
    {
      id: 'uio-jus',
      school: 'UiO',
      inst: '1110',
      major: 'Rettsvitenskap / Jus',
      label: 'Rettsvitenskap (Master)',
      discipline: 'law',
      catalogCourseIds: [],
      pinnedStatutes: ['grl', 'avtl', 'kjl', 'fvl', 'skl', 'strl', 'tvl', 'asl'],
      current: [
        { code: 'JUS1111', title: 'Privatrett I' },
        { code: 'JUS1211', title: 'Privatrett II' },
        { code: 'JUS2111', title: 'Statsforfatningsrett, folkerett og menneskerettigheter' },
        { code: 'JUS2211', title: 'Forvaltningsrett og EØS-rett' },
      ],
      future: [
        { code: 'JUS3112', title: 'Formuerett I', termHint: '3. år' },
        { code: 'JUS3213', title: 'Formuerett II', termHint: '3. år' },
        { code: 'JUS4111', title: 'Metode og etikk', termHint: '4. år' },
        { code: 'JUS4212', title: 'Sivilprosess', termHint: '4. år' },
        { code: 'JUS4213', title: 'Strafferett og straffeprosess', termHint: '4. år' },
      ],
    },
    {
      id: 'uib-jus',
      school: 'UiB',
      inst: '1120',
      major: 'Rettsvitenskap / Jus',
      label: 'Rettsvitenskap (Master)',
      discipline: 'law',
      catalogCourseIds: [],
      pinnedStatutes: ['grl', 'avtl', 'kjl', 'fvl', 'skl', 'strl', 'tvl'],
      current: [
        { code: 'JUS215', title: 'Juridisk metode' },
        { code: 'JUS213', title: 'Erstatningsrett' },
        { code: 'JUS214', title: 'Tings- og immaterialrett' },
        { code: 'JUS221', title: 'Rettsstaten: statsrett, europarett og folkerett' },
      ],
      future: [
        { code: 'JUS222', title: 'Forvaltningsrett', termHint: '2. år' },
        { code: 'JUS231', title: 'Obligasjonsrett', termHint: '3. år' },
        { code: 'JUS242', title: 'Rettergang', termHint: '4. år' },
        { code: 'JUS243', title: 'Allmenn formuerett', termHint: '4. år' },
        { code: 'JUS345', title: 'Strafferett', termHint: '3. år' },
      ],
    },
    {
      id: 'uit-jus',
      school: 'UiT',
      inst: '1130',
      major: 'Rettsvitenskap / Jus',
      label: 'Rettsvitenskap (Master)',
      discipline: 'law',
      catalogCourseIds: [],
      pinnedStatutes: ['grl', 'avtl', 'kjl', 'fvl', 'skl', 'strl', 'tvl'],
      current: [
        { code: 'JUR-0500', title: 'Examen facultatum jusfaglig variant' },
        { code: 'JUR-1003', title: '1. avdeling master' },
        { code: 'JUR-2511', title: 'Juridisk metode og etikk' },
      ],
      future: [
        { code: 'JUR-2013', title: '2. avdeling master', termHint: '2. år' },
        { code: 'JUR-2513', title: '3. avdeling master', termHint: '3. år' },
        { code: 'JUR-2011', title: 'Rettshistorie', termHint: '2. år' },
      ],
    },
  ];

  let dynamicSchoolToInst = null;

  function resolveInstCode(schoolOrInst) {
    const raw = cleanText(String(schoolOrInst || ''), 80);
    if (!raw) return '';
    const lower = raw.toLowerCase();
    if (lower === PREFER_NOT_TO_SAY) return '';
    if (/^\d{3,6}$/.test(raw)) return raw;
    if (Object.hasOwn(SCHOOL_INST_ALIASES, lower)) return SCHOOL_INST_ALIASES[lower];
    if (dynamicSchoolToInst && dynamicSchoolToInst.has(lower)) {
      return dynamicSchoolToInst.get(lower);
    }
    if (/\bhandelshøyskolen\s+bi\b|\bbi\s+oslo\b|\bbi\s+norwegian/i.test(raw)) return '8241';
    if (/\bntnu\b|teknisk-naturvitenskapelige/i.test(raw)) return '1150';
    if (/\buia\b|universitetet\s+i\s+agder|university\s+of\s+agder/i.test(raw)) return '1171';
    if (/\bnhh\b|norges\s+handelshøyskole|norwegian\s+school\s+of\s+economics/i.test(raw)) return '1240';
    if (/\buio\b|universitetet\s+i\s+oslo|university\s+of\s+oslo/i.test(raw)) return '1110';
    if (/\buib\b|universitetet\s+i\s+bergen|university\s+of\s+bergen/i.test(raw)) return '1120';
    if (/\boslomet\b/i.test(raw)) return '1175';
    if (/\buit\b|tromsø|arktiske/i.test(raw)) return '1130';
    return '';
  }

  function normalizeMajorForTrack(majorName) {
    const raw = cleanText(String(majorName || ''), 120);
    if (!raw || raw.toLowerCase() === PREFER_NOT_TO_SAY) return '';
    const canonical = matchCanonicalMajor(raw);
    if (canonical) return canonical;
    if (/data\s+science\b|business\s+analytics/i.test(raw)) return 'Data Science for Business';
    if (/(?:^|[^a-z0-9æøå])(?:okad|bedriftsøkonomi)(?=$|[^a-z0-9æøå])|økonomi\s*&\s*administrasjon/i.test(raw)) {
      return 'Økonomi og administrasjon (ØkAd)';
    }
    if (/(?:^|[^a-z0-9æøå])indok(?=$|[^a-z0-9æøå])/i.test(raw)) return 'Indøk (Industriell økonomi)';
    if (/dataingeniør|programvareutvikling|software\s+engineering/i.test(raw)) return 'Datateknologi / Informatikk';
    if (/^regnskap(?:\s*(?:og|&)\s*revisjon)?$/i.test(raw)) return 'Regnskap og revisjon';
    if (/markedsfor/i.test(raw)) return 'Markedsføring / Marketing';
    return raw;
  }

  function getMajorTrack(schoolName, majorName) {
    const cleanMajor = cleanText(String(majorName || ''), 120);
    if (!cleanMajor || cleanMajor.toLowerCase() === PREFER_NOT_TO_SAY) return null;

    const cleanSchool = cleanText(String(schoolName || ''), 80);
    const hasSchoolInput = Boolean(cleanSchool && cleanSchool.toLowerCase() !== PREFER_NOT_TO_SAY);
    const inst = hasSchoolInput ? resolveInstCode(cleanSchool) : '';

    // Allow direct track id lookup (e.g., getMajorTrack('BI Oslo', 'bi-ds'))
    const lowerMajor = cleanMajor.toLowerCase();
    const byId = MAJOR_TRACKS.find((t) => t.id === lowerMajor);
    if (byId && (!hasSchoolInput || byId.inst === inst)) return byId;

    // If caller specified a school that has no curated tracks, do not cross-match another university
    if (hasSchoolInput && !inst) return null;
    const pool = hasSchoolInput
      ? MAJOR_TRACKS.filter((t) => t.inst === inst)
      : MAJOR_TRACKS;
    if (!pool.length) return null;

    const normMajor = normalizeMajorForTrack(cleanMajor);
    const normLower = normMajor.toLowerCase();

    const exactMatches = pool.filter((t) =>
      t.major.toLowerCase() === normLower
      || t.major.toLowerCase() === lowerMajor
      || t.label.toLowerCase() === lowerMajor
      || t.label.toLowerCase() === normLower
    );
    if (exactMatches.length === 1) return exactMatches[0];
    if (exactMatches.length > 1 && hasSchoolInput) return exactMatches[0];

    // If a school (e.g. NHH/UiA) has ØkAd but no dedicated Siviløkonom track, fall back to its ØkAd track
    if (hasSchoolInput && normLower === 'siviløkonom') {
      const okadFallback = pool.find((t) => t.id.endsWith('-okad'));
      if (okadFallback) return okadFallback;
    }

    // Fuzzy substring fallback within matched school pool
    if (hasSchoolInput) {
      const fuzzy = pool.find((t) =>
        normLower.includes(t.label.toLowerCase())
        || t.major.toLowerCase().includes(normLower)
        || lowerMajor.includes(t.label.toLowerCase())
      );
      if (fuzzy) return fuzzy;
    }

    return null;
  }

  let dbhByInstCode = null;
  let dbhByCode = null;
  let dbhPromise = null;
  let dbhLoaded = false;

  function toDbhSummary(c) {
    return {
      avg: c.avg ?? null,
      grade: c.grade || '',
      failPct: typeof c.failPct === 'number' ? c.failPct : null,
      total: typeof c.total === 'number' ? c.total : 0,
      credits: c.credits ?? null,
      scale: c.scale || '',
      id: c.id || '',
      inst: String(c.inst || ''),
      code: c.code || '',
      name: c.name || '',
      school: c.school || '',
      pensum: Array.isArray(c.pensum) ? c.pensum : [],
      prevPensum: c.prevPensum || null,
      pensumMeta: c.pensumMeta || null,
      examFormat: c.examFormat || null,
      courseUrl: typeof c.courseUrl === 'string' ? c.courseUrl : '',
      examArchiveUrl: typeof c.examArchiveUrl === 'string' ? c.examArchiveUrl : '',
      examArchiveLabel: typeof c.examArchiveLabel === 'string' ? c.examArchiveLabel : '',
    };
  }

  function buildDbhIndex(data) {
    const byInstCode = new Map();
    const byCode = new Map();
    const instMap = new Map();

    for (const instObj of (Array.isArray(data?.institutions) ? data.institutions : [])) {
      if (!instObj || !instObj.code) continue;
      const codeStr = String(instObj.code);
      for (const alias of [instObj.code, instObj.short, instObj.name, instObj.slug]) {
        const k = cleanText(String(alias || ''), 80).toLowerCase();
        if (k) instMap.set(k, codeStr);
      }
    }

    for (const c of (Array.isArray(data?.courses) ? data.courses : [])) {
      if (!c || !c.code) continue;
      const nc = normCode(c.code);
      if (!nc) continue;
      const entry = toDbhSummary(c);
      if (entry.inst) {
        const instKey = `${entry.inst}:${nc}`;
        if (!byInstCode.has(instKey)) byInstCode.set(instKey, entry);
      }
      const prev = byCode.get(nc);
      if (!prev || (entry.total || 0) > (prev.total || 0)) {
        byCode.set(nc, entry);
      }
    }

    dynamicSchoolToInst = instMap;
    dbhByInstCode = byInstCode;
    dbhByCode = byCode;
    dbhLoaded = true;
  }

  function ensureDbhIndex() {
    if (dbhLoaded) return Promise.resolve(true);
    if (dbhPromise) return dbhPromise;
    dbhPromise = fetch(DBH_DATA_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        buildDbhIndex(data);
        return true;
      })
      .catch(() => {
        dbhPromise = null;
        return false;
      });
    return dbhPromise;
  }

  const BI_DBH_CODE_ALIASES = Object.assign(Object.create(null), {
    EBA1181: 'EBA1180',
    EBA1182: 'EBA1180',
    EBA2904: 'EXC2904',
  });

  function getDbhEntry(code, inst = '', fallbackCode = '') {
    if (!dbhByCode || !dbhByInstCode) return null;
    const nc = normCode(code);
    const rawInst = cleanText(String(inst || ''), 80);
    const hasInst = Boolean(rawInst && rawInst.toLowerCase() !== PREFER_NOT_TO_SAY);
    const instId = hasInst ? resolveInstCode(rawInst) : '';
    const fb = normCode(fallbackCode) || ((!hasInst || instId === '8241') ? (BI_DBH_CODE_ALIASES[nc] || '') : '');
    if (!nc && !fb) return null;

    if (hasInst) {
      if (!instId) return null;
      if (nc) {
        const hit = dbhByInstCode.get(`${instId}:${nc}`);
        if (hit) return hit;
      }
      if (fb) {
        const hit = dbhByInstCode.get(`${instId}:${fb}`);
        if (hit) return hit;
      }
      return null;
    }

    if (nc) {
      const hit = dbhByCode.get(nc);
      if (hit) return hit;
    }
    if (fb) {
      const hit = dbhByCode.get(fb);
      if (hit) return hit;
    }
    return null;
  }

  function getPensumSummary(inst, code, fallbackCode = '') {
    let entry = getDbhEntry(code, inst, fallbackCode);
    if (!entry && inst && code && !resolveInstCode(inst) && resolveInstCode(code)) {
      entry = getDbhEntry(inst, code, fallbackCode);
    }
    if (!entry) return null;
    const books = Array.isArray(entry.pensum)
      ? entry.pensum.filter((b) => b && typeof b === 'object' && String(b.title || '').trim())
      : [];
    const prevRaw = entry.prevPensum || null;
    const prevBooks = Array.isArray(prevRaw)
      ? prevRaw.filter((b) => b && typeof b === 'object' && String(b.title || '').trim())
      : (Array.isArray(prevRaw?.books)
          ? prevRaw.books.filter((b) => b && typeof b === 'object' && String(b.title || '').trim())
          : []);
    if (!books.length && !prevBooks.length) return null;
    const meta = entry.pensumMeta && typeof entry.pensumMeta === 'object' ? entry.pensumMeta : null;
    const firstBook = books[0] || prevBooks[0] || null;
    const term = String(
      meta?.term
      || meta?.currentTerm
      || meta?.label
      || (prevRaw && !Array.isArray(prevRaw) ? (prevRaw.label || prevRaw.term || '') : '')
    ).trim();
    const diffStatus = String(
      meta?.diffStatus || meta?.yearDiff?.status || meta?.yearDiffStatus || ''
    ).trim();
    return {
      count: books.length || prevBooks.length,
      firstTitle: String(firstBook?.title || '').trim(),
      term,
      diffStatus,
      books,
      prevPensum: prevRaw,
      pensumMeta: meta,
      emnebaseId: entry.id || '',
    };
  }

  function getSyncFreshness(lastSeenAtMs, staleDays = 14) {
    const ts = typeof lastSeenAtMs === 'string' ? Date.parse(lastSeenAtMs) : Number(lastSeenAtMs);
    if (!Number.isFinite(ts) || ts <= 0) {
      return { stale: false, ageDays: null, label: '' };
    }
    const threshold = Number.isFinite(Number(staleDays)) && Number(staleDays) >= 0 ? Number(staleDays) : 14;
    const diffMs = Math.max(0, Date.now() - ts);
    const ageDays = Math.floor(diffMs / 86_400_000);
    const stale = ageDays !== null && ageDays > threshold;
    let label = '';
    if (ageDays === 0) label = 'Synced today';
    else if (ageDays === 1) label = 'Synced yesterday';
    else if (ageDays < 30) label = `Synced ${ageDays}d ago`;
    else if (ageDays < 365) label = `Synced ${Math.floor(ageDays / 30)}mo ago`;
    else label = `Synced ${Math.floor(ageDays / 365)}y ago`;
    return { stale, ageDays, label };
  }

  return {
    MAJOR_TRACKS,
    normCode,
    resolveInstCode,
    isProgramShellCourse,
    detectMajorFromCourses,
    getMajorTrack,
    ensureDbhIndex,
    getDbhEntry,
    getPensumSummary,
    getSyncFreshness,
  };
})();
