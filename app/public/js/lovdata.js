/* Study-OS Lovdata Interactive Reader Modal, Citation Parser & Discipline Detector
 * Zero-dependency ES2020+ module exposing window.StudyLovdata.
 * Prototype-safe registries (Object.create(null)), static allowlisted Lovdata URLs,
 * live /lovdata/section proxy fetching with 3s timeout, and iOS 27 Liquid Glass modal.
 */
'use strict';

window.StudyLovdata = (() => {
  const DIALOG_ID = 'lovdata-modal';
  const DEFAULT_API_BASE = 'https://shadjosef-study-os.shadjosef-study-os.workers.dev';
  const FETCH_TIMEOUT_MS = 3000;
  const CACHE_MAX = 120;
  const DOK_ID_RE = /^(?:lov|forskrift)\/\d{4}-\d{2}-\d{2}(?:-\d+)?$/;
  const SECTION_VALID_RE = /^(?:\d+[a-z]-\d+|\d+(?:-\d+)?[a-z]?)$/i;
  const TRAILING_SUBREF_RE = /\s+(?:\(\d+\)|(?:første|andre|annet|tredje|fjerde|femte|sjette|sjuende|syvende|\d+\.)\s*ledd\b.*|bokstav\s+[a-z]\b.*|nr\.?\s*\d+\b.*)$/i;
  const WORD_CHAR_RE = /[A-Za-z0-9ÆØÅæøå]/;

  const CATEGORIES = Object.freeze([
    Object.freeze({ id: 'eiendomsmegling', label: 'Eiendomsmegling' }),
    Object.freeze({ id: 'forretningsjus', label: 'Forretningsjus' }),
    Object.freeze({ id: 'regnskap_skatt', label: 'Regnskap & Skatt' }),
    Object.freeze({ id: 'offentlig', label: 'Arbeids- & Offentlig rett' }),
  ]);

  const CATEGORY_LABELS = Object.create(null);
  for (const cat of CATEGORIES) CATEGORY_LABELS[cat.id] = cat.label;

  const RAW_STATUTES = [
    // Eiendomsmegling & Fast eiendom
    {
      key: 'emgl',
      shortTitle: 'Eiendomsmeglingsloven',
      fullTitle: 'Lov om eiendomsmegling',
      dokId: 'lov/2007-06-29-73',
      category: 'eiendomsmegling',
      aliases: ['emgl', 'emgll', 'eml', 'eiendomsmeglingsloven', 'eiendomsmeglingslova', 'eiendomsmeglerloven', 'lov om eiendomsmegling'],
      popularSections: ['6-3', '6-4', '6-7', '6-8', '6-10', '7-2'],
    },
    {
      key: 'emgf',
      shortTitle: 'Eiendomsmeglingsforskriften',
      fullTitle: 'Forskrift om eiendomsmegling',
      dokId: 'forskrift/2007-11-23-1318',
      category: 'eiendomsmegling',
      aliases: ['emgf', 'emglf', 'eiendomsmeglingsforskriften', 'eiendomsmeglingsforskrifta', 'forskrift om eiendomsmegling'],
      popularSections: ['3-1', '6-2', '6-3', '6-4', '3-9'],
    },
    {
      key: 'avhl',
      shortTitle: 'Avhendingslova',
      fullTitle: 'Lov om avhending av fast eigedom',
      dokId: 'lov/1992-07-03-93',
      category: 'eiendomsmegling',
      aliases: ['avhl', 'avhendingslova', 'avhendingsloven', 'lov om avhending av fast eigedom'],
      popularSections: ['3-1', '3-2', '3-7', '3-8', '3-9', '4-12', '4-19'],
    },
    {
      key: 'buofl',
      shortTitle: 'Bustadoppføringslova',
      fullTitle: 'Lov om avtalar med forbrukar om oppføring av ny bustad m.m.',
      dokId: 'lov/1997-06-13-43',
      category: 'eiendomsmegling',
      aliases: ['buofl', 'buopfl', 'bustadoppføringslova', 'bustadoppføringsloven', 'bustadoppforingslova', 'bustadoppforingsloven', 'boligoppføringsloven'],
      popularSections: ['1', '12', '18', '25', '30', '47'],
    },
    {
      key: 'esl',
      shortTitle: 'Eierseksjonsloven',
      fullTitle: 'Lov om eierseksjoner',
      dokId: 'lov/2017-06-16-65',
      category: 'eiendomsmegling',
      aliases: ['esl', 'eierseksjonsloven', 'eierseksjonslova', 'eierseksjonsl', 'lov om eierseksjoner'],
      popularSections: ['7', '24', '25', '29', '32', '49'],
    },
    {
      key: 'brl',
      shortTitle: 'Burettslagslova',
      fullTitle: 'Lov om burettslag',
      dokId: 'lov/2003-06-06-39',
      category: 'eiendomsmegling',
      aliases: ['brl', 'brll', 'burettslagslova', 'burettslagsloven', 'borettslagsloven', 'borettslagslova', 'lov om burettslag'],
      popularSections: ['4-1', '4-12', '5-1', '5-5', '5-11', '5-20'],
    },
    {
      key: 'tingl',
      shortTitle: 'Tinglysingsloven',
      fullTitle: 'Lov om tinglysing',
      dokId: 'lov/1935-06-07-2',
      category: 'eiendomsmegling',
      aliases: ['tingl', 'tgl', 'tinglysingsloven', 'tinglysingslova', 'tinglysningsloven', 'lov om tinglysing'],
      popularSections: ['13', '20', '21', '22', '23', '27'],
    },
    {
      key: 'husll',
      shortTitle: 'Husleieloven',
      fullTitle: 'Lov om husleieavtaler',
      dokId: 'lov/1999-03-26-17',
      category: 'eiendomsmegling',
      aliases: ['husll', 'husl', 'husleieloven', 'husleielova', 'lov om husleieavtaler'],
      popularSections: ['2-2', '3-5', '4-2', '5-1', '9-3', '9-5'],
    },
    {
      key: 'pbl',
      shortTitle: 'Plan- og bygningsloven',
      fullTitle: 'Lov om planlegging og byggesaksbehandling',
      dokId: 'lov/2008-06-27-71',
      category: 'eiendomsmegling',
      aliases: ['pbl', 'plan- og bygningsloven', 'plan og bygningsloven', 'plan- og bygningslova', 'plan og bygningslova', 'bygningsloven'],
      popularSections: ['1-8', '12-4', '19-2', '20-1', '21-4', '21-10'],
    },
    {
      key: 'odelsl',
      shortTitle: 'Odelslova',
      fullTitle: 'Lov om odelsretten og åsetesretten',
      dokId: 'lov/1974-06-28-58',
      category: 'eiendomsmegling',
      aliases: ['odelsl', 'odl', 'odelslova', 'odelsloven'],
      popularSections: ['1', '2', '8', '12', '20', '40'],
    },
    {
      key: 'konsl',
      shortTitle: 'Konsesjonsloven',
      fullTitle: 'Lov om konsesjon ved erverv av fast eiendom mv.',
      dokId: 'lov/2003-11-28-98',
      category: 'eiendomsmegling',
      aliases: ['konsl', 'konsesjonsloven', 'konsesjonslova'],
      popularSections: ['2', '4', '5', '7', '9', '11'],
    },
    {
      key: 'tfl',
      shortTitle: 'Tomtefestelova',
      fullTitle: 'Lov om tomtefeste',
      dokId: 'lov/1996-12-20-106',
      category: 'eiendomsmegling',
      aliases: ['tfl', 'tomtefestelova', 'tomtefesteloven', 'lov om tomtefeste'],
      popularSections: ['7', '15', '32', '33', '37'],
    },

    // Forretningsjus, Formuerett & Privatrett
    {
      key: 'avtl',
      shortTitle: 'Avtaleloven',
      fullTitle: 'Lov om avslutning av avtaler, om fuldmagt og om ugyldige viljeserklæringer',
      dokId: 'lov/1918-05-31-4',
      category: 'forretningsjus',
      aliases: ['avtl', 'avtaleloven', 'avtalelova'],
      popularSections: ['2', '7', '10', '11', '28', '30', '33', '36'],
    },
    {
      key: 'kjl',
      shortTitle: 'Kjøpsloven',
      fullTitle: 'Lov om kjøp',
      dokId: 'lov/1988-05-13-27',
      category: 'forretningsjus',
      aliases: ['kjl', 'kjøpsloven', 'kjøpslova', 'kjopsloven', 'lov om kjøp'],
      popularSections: ['17', '19', '22', '27', '30', '32', '39', '67'],
    },
    {
      key: 'fkjl',
      shortTitle: 'Forbrukerkjøpsloven',
      fullTitle: 'Lov om forbrukerkjøp',
      dokId: 'lov/2002-06-21-34',
      category: 'forretningsjus',
      aliases: ['fkjl', 'forbrukerkjøpsloven', 'forbrukerkjøpslova', 'forbrukerkjopsloven', 'lov om forbrukerkjøp'],
      popularSections: ['1', '15', '16', '26', '27', '29', '32', '33'],
    },
    {
      key: 'hvtjl',
      shortTitle: 'Håndverkertjenesteloven',
      fullTitle: 'Lov om håndverkertjenester m.m. for forbrukere',
      dokId: 'lov/1989-06-16-63',
      category: 'forretningsjus',
      aliases: ['hvtjl', 'håndverkertjenesteloven', 'håndverkertjenestelova', 'handverkertjenesteloven'],
      popularSections: ['1', '5', '17', '21', '22', '28', '32'],
    },
    {
      key: 'gbl',
      shortTitle: 'Gjeldsbrevlova',
      fullTitle: 'Lov om gjeldsbrev',
      dokId: 'lov/1939-02-17-1',
      category: 'forretningsjus',
      aliases: ['gbl', 'gjeldsbrevlova', 'gjeldsbrevloven', 'lov om gjeldsbrev'],
      popularSections: ['2', '11', '13', '14', '25', '27', '29'],
    },
    {
      key: 'pantel',
      shortTitle: 'Panteloven',
      fullTitle: 'Lov om pant',
      dokId: 'lov/1980-02-08-2',
      category: 'forretningsjus',
      aliases: ['pantel', 'pantl', 'panteloven', 'pantelova', 'lov om pant'],
      popularSections: ['1-2', '1-4', '2-1', '2-5', '3-4', '3-11', '4-10', '5-2'],
    },
    {
      key: 'deknl',
      shortTitle: 'Dekningsloven',
      fullTitle: 'Lov om fordringshavernes dekningsrett',
      dokId: 'lov/1984-06-08-59',
      category: 'forretningsjus',
      aliases: ['deknl', 'dekningsloven', 'dekningslova'],
      popularSections: ['2-2', '5-2', '5-5', '5-9', '7-3', '8-1'],
    },
    {
      key: 'asl',
      shortTitle: 'Aksjeloven',
      fullTitle: 'Lov om aksjeselskaper',
      dokId: 'lov/1997-06-13-44',
      category: 'forretningsjus',
      aliases: ['asl', 'aksjeloven', 'aksjelova', 'lov om aksjeselskaper'],
      popularSections: ['3-4', '3-5', '3-8', '6-12', '6-28', '8-1', '17-1'],
    },
    {
      key: 'asal',
      shortTitle: 'Allmennaksjeloven',
      fullTitle: 'Lov om allmennaksjeselskaper',
      dokId: 'lov/1997-06-13-45',
      category: 'forretningsjus',
      aliases: ['asal', 'allmennaksjeloven', 'allmennaksjelova', 'lov om allmennaksjeselskaper'],
      popularSections: ['3-4', '3-5', '6-12', '8-1', '17-1'],
    },
    {
      key: 'sel',
      shortTitle: 'Selskapsloven',
      fullTitle: 'Lov om ansvarlige selskaper og kommandittselskaper',
      dokId: 'lov/1985-06-21-83',
      category: 'forretningsjus',
      aliases: ['sel', 'selskapsloven', 'selskapslova'],
      popularSections: ['1-1', '2-4', '2-21', '2-26', '2-32'],
    },
    {
      key: 'fal',
      shortTitle: 'Finansavtaleloven',
      fullTitle: 'Lov om finansavtaler',
      dokId: 'lov/2020-12-18-146',
      category: 'forretningsjus',
      aliases: ['fal', 'finansavtaleloven', 'finansavtalelova', 'lov om finansavtaler'],
      popularSections: ['1-1', '3-1', '4-30', '5-1', '6-1'],
    },
    {
      key: 'vphl',
      shortTitle: 'Verdipapirhandelloven',
      fullTitle: 'Lov om verdipapirhandel',
      dokId: 'lov/2007-06-29-75',
      category: 'forretningsjus',
      aliases: ['vphl', 'verdipapirhandelloven', 'verdipapirhandellova', 'lov om verdipapirhandel'],
      popularSections: ['3-1', '4-2', '5-2', '6-1', '10-11'],
    },
    {
      key: 'mfl',
      shortTitle: 'Markedsføringsloven',
      fullTitle: 'Lov om kontroll med markedsføring og avtalevilkår mv.',
      dokId: 'lov/2009-01-09-2',
      category: 'forretningsjus',
      aliases: ['mfl', 'markedsføringsloven', 'markedsføringslova', 'markedsforingsloven'],
      popularSections: ['2', '6', '7', '8', '15', '22', '25', '30'],
    },
    {
      key: 'krrl',
      shortTitle: 'Konkurranseloven',
      fullTitle: 'Lov om konkurranse mellom foretak og kontroll med foretakssammenslutninger',
      dokId: 'lov/2004-03-05-12',
      category: 'forretningsjus',
      aliases: ['krrl', 'konkl', 'konkurranseloven', 'konkurranselova'],
      popularSections: ['10', '11', '16', '18', '29'],
    },
    {
      key: 'skl',
      shortTitle: 'Skadeserstatningsloven',
      fullTitle: 'Lov om skadeserstatning',
      dokId: 'lov/1969-06-13-26',
      category: 'forretningsjus',
      aliases: ['skl', 'skadeserstatningsloven', 'skadeserstatningslova', 'erstatningsloven', 'lov om skadeserstatning'],
      popularSections: ['1-1', '2-1', '3-1', '4-1', '5-1', '5-2', '5-3'],
    },
    {
      key: 'fl',
      shortTitle: 'Foreldelsesloven',
      fullTitle: 'Lov om foreldelse av fordringer',
      dokId: 'lov/1979-05-18-18',
      category: 'forretningsjus',
      aliases: ['fl', 'foreldelsesloven', 'foreldelseslova', 'lov om foreldelse av fordringer'],
      popularSections: ['2', '3', '9', '10', '14', '15'],
    },
    {
      key: 'al',
      shortTitle: 'Arveloven',
      fullTitle: 'Lov om arv og dødsboskifte',
      dokId: 'lov/2019-06-14-21',
      category: 'forretningsjus',
      aliases: ['al', 'arveloven', 'arvelova', 'lov om arv', 'lov om arv og dødsboskifte'],
      popularSections: ['4', '8', '12', '42', '50', '58'],
    },
    {
      key: 'el',
      shortTitle: 'Ekteskapsloven',
      fullTitle: 'Lov om ekteskap',
      dokId: 'lov/1991-07-04-47',
      category: 'forretningsjus',
      aliases: ['el', 'ekteskapsloven', 'ekteskapslova', 'lov om ekteskap'],
      popularSections: ['31', '32', '42', '58', '59', '61'],
    },
    {
      key: 'åvl',
      shortTitle: 'Åndsverkloven',
      fullTitle: 'Lov om opphavsrett til åndsverk mv.',
      dokId: 'lov/2018-06-15-40',
      category: 'forretningsjus',
      aliases: ['åvl', 'aavl', 'åndsverkloven', 'åndsverklova', 'andsverkloven', 'aandsverkloven'],
      popularSections: ['2', '3', '5', '11', '29', '79'],
    },

    // Regnskap, Revisjon & Skatt
    {
      key: 'rskl',
      shortTitle: 'Regnskapsloven',
      fullTitle: 'Lov om årsregnskap m.v.',
      dokId: 'lov/1998-07-17-56',
      category: 'regnskap_skatt',
      aliases: ['rskl', 'rgl', 'regnskapsloven', 'regnskapslova', 'årsregnskapsloven', 'lov om årsregnskap'],
      popularSections: ['1-2', '3-1', '4-1', '4-2', '5-2', '5-3', '5-8', '6-1'],
    },
    {
      key: 'bfl',
      shortTitle: 'Bokføringsloven',
      fullTitle: 'Lov om bokføring',
      dokId: 'lov/2004-11-19-73',
      category: 'regnskap_skatt',
      aliases: ['bfl', 'bokføringsloven', 'bokføringslova', 'bokforingsloven', 'lov om bokføring'],
      popularSections: ['2', '4', '7', '10', '13'],
    },
    {
      key: 'revl',
      shortTitle: 'Revisorloven',
      fullTitle: 'Lov om revisjon og revisorer',
      dokId: 'lov/2020-11-20-128',
      category: 'regnskap_skatt',
      aliases: ['revl', 'revisorloven', 'revisorlova', 'lov om revisjon og revisorer'],
      popularSections: ['2-1', '8-1', '9-1', '9-4', '9-7', '10-1'],
    },
    {
      key: 'sktl',
      shortTitle: 'Skatteloven',
      fullTitle: 'Lov om skatt av formue og inntekt',
      dokId: 'lov/1999-03-26-14',
      category: 'regnskap_skatt',
      aliases: ['sktl', 'skatteloven', 'skattelova', 'lov om skatt av formue og inntekt'],
      popularSections: ['2-1', '5-1', '5-10', '6-1', '9-3', '14-2', '14-4'],
    },
    {
      key: 'sktfvl',
      shortTitle: 'Skatteforvaltningsloven',
      fullTitle: 'Lov om skatteforvaltning',
      dokId: 'lov/2016-05-27-14',
      category: 'regnskap_skatt',
      aliases: ['sktfvl', 'skatteforvaltningsloven', 'skatteforvaltningslova', 'lov om skatteforvaltning'],
      popularSections: ['8-1', '9-1', '12-1', '12-6', '13-1', '14-3'],
    },
    {
      key: 'mval',
      shortTitle: 'Merverdiavgiftsloven',
      fullTitle: 'Lov om merverdiavgift',
      dokId: 'lov/2009-06-19-58',
      category: 'regnskap_skatt',
      aliases: ['mval', 'mvall', 'merverdiavgiftsloven', 'merverdiavgiftslova', 'mva-loven', 'mvaloven', 'lov om merverdiavgift'],
      popularSections: ['2-1', '3-1', '3-11', '5-1', '8-1', '15-1'],
    },
    {
      key: 'hvitvl',
      shortTitle: 'Hvitvaskingsloven',
      fullTitle: 'Lov om tiltak mot hvitvasking og terrorfinansiering',
      dokId: 'lov/2018-06-01-23',
      category: 'regnskap_skatt',
      aliases: ['hvitvl', 'hvvl', 'hvitvaskingsloven', 'hvitvaskingslova'],
      popularSections: ['4', '7', '10', '12', '17', '25', '26'],
    },

    // Arbeids- & Offentlig rett
    {
      key: 'grl',
      shortTitle: 'Grunnloven',
      fullTitle: 'Kongeriket Norges Grunnlov',
      dokId: 'lov/1814-05-17',
      category: 'offentlig',
      aliases: ['grl', 'grunnloven', 'grunnlova', 'kongeriket norges grunnlov'],
      popularSections: ['49', '75', '89', '92', '96', '97', '100', '113'],
    },
    {
      key: 'aml',
      shortTitle: 'Arbeidsmiljøloven',
      fullTitle: 'Lov om arbeidsmiljø, arbeidstid og stillingsvern mv.',
      dokId: 'lov/2005-06-17-62',
      category: 'offentlig',
      aliases: ['aml', 'arbeidsmiljøloven', 'arbeidsmiljølova', 'arbeidsmiljoloven'],
      popularSections: ['4-1', '10-4', '14-6', '14-9', '15-1', '15-7', '15-14'],
    },
    {
      key: 'fvl',
      shortTitle: 'Forvaltningsloven',
      fullTitle: 'Lov om behandlingsmåten i forvaltningssaker',
      dokId: 'lov/1967-02-10',
      category: 'offentlig',
      aliases: ['fvl', 'forvaltningsloven', 'forvaltningslova'],
      popularSections: ['2', '6', '11', '13', '16', '17', '24', '28', '35', '41'],
    },
    {
      key: 'offl',
      shortTitle: 'Offentleglova',
      fullTitle: 'Lov om rett til innsyn i dokument i offentleg verksemd',
      dokId: 'lov/2006-05-19-16',
      category: 'offentlig',
      aliases: ['offl', 'offentleglova', 'offentlegloven', 'offentlighetsloven'],
      popularSections: ['3', '4', '11', '13', '14', '23'],
    },
    {
      key: 'strl',
      shortTitle: 'Straffeloven',
      fullTitle: 'Lov om straff',
      dokId: 'lov/2005-05-20-28',
      category: 'offentlig',
      aliases: ['strl', 'straffeloven', 'straffelova', 'lov om straff'],
      popularSections: ['15', '16', '22', '23', '27', '271', '321', '371'],
    },
    {
      key: 'tvl',
      shortTitle: 'Tvisteloven',
      fullTitle: 'Lov om mekling og rettergang i sivile tvister',
      dokId: 'lov/2005-06-17-90',
      category: 'offentlig',
      aliases: ['tvl', 'tvisteloven', 'tvistelova'],
      popularSections: ['1-3', '5-2', '11-2', '20-2', '21-5'],
    },
    {
      key: 'pop',
      shortTitle: 'Personopplysningsloven',
      fullTitle: 'Lov om behandling av personopplysninger',
      dokId: 'lov/2018-06-15-38',
      category: 'offentlig',
      aliases: ['pop', 'poppl', 'personopplysningsloven', 'personopplysningslova'],
      popularSections: ['1', '2', '4', '8', '16', '26'],
    },
  ];

  // Prototype-safe registries (Object.create(null))
  const STATUTES = Object.create(null);
  const ALIASES = Object.create(null);
  const DOK_ID_TO_KEY = Object.create(null);
  const ALL_STATUTE_LIST = [];

  for (const item of RAW_STATUTES) {
    if (!DOK_ID_RE.test(item.dokId)) continue;
    const entry = Object.freeze({
      key: item.key,
      shortTitle: item.shortTitle,
      fullTitle: item.fullTitle,
      dokId: item.dokId,
      category: item.category,
      aliases: Object.freeze(item.aliases.slice()),
      popularSections: Object.freeze((item.popularSections || []).slice()),
    });
    STATUTES[entry.key] = entry;
    ALL_STATUTE_LIST.push(entry);
    DOK_ID_TO_KEY[entry.dokId.toLowerCase()] = entry.key;
    DOK_ID_TO_KEY[entry.dokId.toLowerCase().replace('/', '-')] = entry.key;
    ALIASES[entry.key.toLowerCase()] = entry.key;
    ALIASES[entry.shortTitle.toLowerCase()] = entry.key;
    ALIASES[entry.fullTitle.toLowerCase()] = entry.key;
    for (const alias of entry.aliases) {
      const norm = String(alias || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (norm) ALIASES[norm] = entry.key;
    }
  }
  Object.freeze(STATUTES);
  Object.freeze(ALIASES);
  Object.freeze(DOK_ID_TO_KEY);
  Object.freeze(ALL_STATUTE_LIST);

  // Course & Major Statute Presets (Object.create(null))
  const COURSE_STATUTE_PRESETS = Object.create(null);
  COURSE_STATUTE_PRESETS.eiendomsmegling = Object.freeze(['emgl', 'emgf', 'avhl', 'buofl', 'esl', 'brl', 'tingl', 'husll', 'pbl', 'avtl']);
  COURSE_STATUTE_PRESETS.law = Object.freeze(['avtl', 'kjl', 'fkjl', 'asl', 'sktl', 'aml', 'mfl', 'fvl', 'grl', 'skl']);
  COURSE_STATUTE_PRESETS.accounting = Object.freeze(['rskl', 'bfl', 'revl', 'sktl', 'mval', 'sktfvl', 'asl']);
  COURSE_STATUTE_PRESETS.marketing = Object.freeze(['mfl', 'krrl', 'pop', 'åvl', 'fkjl']);
  COURSE_STATUTE_PRESETS.finance = Object.freeze(['vphl', 'fal', 'asl', 'sktl']);
  Object.freeze(COURSE_STATUTE_PRESETS);

  const VALID_DISCIPLINES = new Set([
    'eiendomsmegling', 'law', 'accounting', 'finance', 'math', 'coding', 'marketing', 'econ', 'general',
  ]);

  function detectDiscipline(meta) {
    if (meta && typeof meta === 'object') {
      const explicit = String(meta.discipline || '').trim().toLowerCase();
      if (explicit && explicit !== 'general' && VALID_DISCIPLINES.has(explicit)) {
        return explicit;
      }
    }
    const rawCode = typeof meta === 'string'
      ? meta.trim()
      : String(meta?.courseCode || meta?.code || '').trim();
    const courseId = typeof meta === 'object' && meta ? String(meta.courseId || '').trim() : '';
    const titleStr = typeof meta === 'string'
      ? meta
      : [meta?.title, meta?.course, meta?.major, meta?.name, meta?.kind, courseId, rawCode].filter(Boolean).join(' ');
    const codeTarget = rawCode || courseId;

    if (
      /^EMS/i.test(codeTarget) ||
      /\bEMS[-_\s]?\d/i.test(titleStr) ||
      /eiendomsmegl|eiendomsjus|oppgjør av eiendom/i.test(titleStr)
    ) {
      return 'eiendomsmegling';
    }
    if (
      /^(?:JUR|JUS|RET|KRIM)/i.test(codeTarget) ||
      /\b(?:JUR|JUS|RET|KRIM)[-_\s]?\d/i.test(titleStr) ||
      /forretningsjus|rettsvitenskap|rettslære|juridisk metode|skatterett|selskapsrett|arbeidsrett|avtalerett|forvaltningsrett|strafferett|formuerett|erstatningsrett|obligasjonsrett|praktikum|kjøpsrett|kontraktsrett|panterett|konkursrett/i.test(titleStr)
    ) {
      return 'law';
    }
    if (
      /^REV/i.test(codeTarget) ||
      /\bREV[-_\s]?\d/i.test(titleStr) ||
      /regnskap|revisjon|acct-2527|finansregnsk|bokføring|\baccounting\b/i.test(titleStr)
    ) {
      return 'accounting';
    }
    if (
      /^FIN/i.test(codeTarget) ||
      /\bFIN[-_\s]?\d/i.test(titleStr) ||
      /finans|valuation|investments|econometrics|options/i.test(titleStr)
    ) {
      return 'finance';
    }
    if (
      /^MRK/i.test(codeTarget) ||
      /\bMRK[-_\s]?\d/i.test(titleStr) ||
      /markedsfør|marketing|forbrukeratferd|merkevare/i.test(titleStr)
    ) {
      return 'marketing';
    }
    if (/math-2588|matematikk|\bmathematics\b|calculus|linear algebra|statistikk|\bstatistics\b|met29/i.test(titleStr)) {
      return 'math';
    }
    if (/prog-3021|python|programming|data science|database|algoritm|informatikk|coding/i.test(titleStr)) {
      return 'coding';
    }
    if (/econ-2522|samfunnsøkonomi|mikroøkonomi|makroøkonomi|economics|bedriftsøkonomi|økonomi og adm|\bbba\b/i.test(titleStr)) {
      return 'econ';
    }
    return 'general';
  }

  function resolveLawKey(raw) {
    if (typeof raw !== 'string') return '';
    const cleaned = raw
      .normalize('NFC')
      .trim()
      .toLowerCase()
      .replace(/[.,;:]+$/g, '')
      .replace(/\s+/g, ' ');
    if (!cleaned || cleaned.length > 120) return '';
    if (cleaned in STATUTES) return cleaned;
    if (cleaned in ALIASES) return ALIASES[cleaned];
    if (cleaned in DOK_ID_TO_KEY) return DOK_ID_TO_KEY[cleaned];
    const compactHyphen = cleaned.replace(/\s*-\s*/g, '-');
    if (compactHyphen in ALIASES) return ALIASES[compactHyphen];
    const noHyphen = cleaned.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    if (noHyphen in ALIASES) return ALIASES[noHyphen];
    const withoutParen = cleaned.replace(/[()]/g, '').trim();
    if (withoutParen in ALIASES) return ALIASES[withoutParen];
    return '';
  }

  function getStatute(rawKey) {
    const key = resolveLawKey(rawKey);
    return key ? STATUTES[key] : null;
  }

  function listStatutes(category = '') {
    const cat = String(category || '').trim().toLowerCase();
    if (!cat || cat === 'all') return ALL_STATUTE_LIST.slice();
    return ALL_STATUTE_LIST.filter((s) => s.category === cat);
  }

  function statutesForCourse(meta) {
    const seen = new Set();
    const out = [];
    const pushKey = (k) => {
      const resolved = resolveLawKey(k);
      if (!resolved || seen.has(resolved)) return;
      seen.add(resolved);
      out.push(STATUTES[resolved]);
    };

    if (Array.isArray(meta)) {
      for (const k of meta) pushKey(k);
      return out;
    }
    if (meta && typeof meta === 'object' && Array.isArray(meta.statutes)) {
      for (const k of meta.statutes) pushKey(k);
    }

    const disc = detectDiscipline(meta);
    const preset = disc in COURSE_STATUTE_PRESETS ? COURSE_STATUTE_PRESETS[disc] : null;
    if (preset) {
      for (const k of preset) pushKey(k);
    }
    return out;
  }

  function normalizeSection(raw) {
    if (raw === null || raw === undefined) return '';
    const cleaned = String(raw)
      .normalize('NFC')
      .trim()
      .replace(/^§+\s*/g, '')
      .replace(/\s*-\s*/g, '-')
      .replace(/\s+([a-z])$/i, '$1')
      .replace(/[\s.,;:]+$/g, '')
      .trim()
      .toLowerCase();
    if (!cleaned || cleaned.length > 12 || !SECTION_VALID_RE.test(cleaned)) return '';
    return cleaned;
  }

  function officialUrlFor(lawKey, section = '') {
    const key = resolveLawKey(lawKey);
    if (!key) return '';
    const statute = STATUTES[key];
    if (!statute || !DOK_ID_RE.test(statute.dokId)) return '';
    const normSec = section ? normalizeSection(section) : '';
    if (section && !normSec) return `https://lovdata.no/${statute.dokId}`;
    return normSec
      ? `https://lovdata.no/${statute.dokId}/§${normSec}`
      : `https://lovdata.no/${statute.dokId}`;
  }

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // Build citation matching regexes once from allowlisted aliases (longest-first for unambiguous matching)
  const CITATION_ALIASES = Object.keys(ALIASES)
    .filter((a) => a.length >= 2 && !a.includes('/'))
    .sort((a, b) => b.length - a.length);

  const FULL_NAME_ALIASES = CITATION_ALIASES.filter((a) => a.length >= 4);

  const CITE_PRIMARY_RE = new RegExp(
    `(${CITATION_ALIASES.map(escapeRegExp).join('|')})\\.?\\s*§{1,2}\\s*(\\d{1,3}[a-z]?(?:\\s*-\\s*\\d{1,3}[a-z]?)?)(?=$|[^A-Za-z0-9ÆØÅæøå-])`,
    'gi'
  );

  const CITE_INVERSE_RE = new RegExp(
    `§\\s*(\\d{1,3}[a-z]?(?:\\s*-\\s*\\d{1,3}[a-z]?)?)\\s+i\\s+(${FULL_NAME_ALIASES.map(escapeRegExp).join('|')})(?=$|[^A-Za-z0-9ÆØÅæøå])`,
    'gi'
  );

  function findCitationMatches(text, max = 32) {
    const str = String(text || '');
    if (!str || !str.includes('§')) return [];
    const cap = Math.max(1, Math.min(200, Number(max) || 32));
    const found = [];

    CITE_PRIMARY_RE.lastIndex = 0;
    let m;
    while ((m = CITE_PRIMARY_RE.exec(str)) !== null) {
      const start = m.index;
      const prevCh = start > 0 ? str[start - 1] : '';
      if (prevCh && WORD_CHAR_RE.test(prevCh)) continue;

      const lawKey = resolveLawKey(m[1]);
      if (!lawKey) continue;
      // Avoid matching academic English "et al." if it ever precedes a section symbol
      if (lawKey === 'al' && start >= 3 && /\bet\s+$/i.test(str.slice(Math.max(0, start - 6), start))) {
        continue;
      }
      const section = normalizeSection(m[2]);
      if (!section) continue;
      const url = officialUrlFor(lawKey, section);
      if (!url) continue;

      found.push({
        start,
        end: start + m[0].length,
        matchText: m[0],
        lawKey,
        section,
        shortTitle: STATUTES[lawKey].shortTitle,
        url,
      });
      if (found.length >= cap * 2) break;
    }

    CITE_INVERSE_RE.lastIndex = 0;
    while ((m = CITE_INVERSE_RE.exec(str)) !== null) {
      const start = m.index;
      const prevCh = start > 0 ? str[start - 1] : '';
      if (prevCh === '§' || (prevCh && WORD_CHAR_RE.test(prevCh))) continue;

      const section = normalizeSection(m[1]);
      const lawKey = resolveLawKey(m[2]);
      if (!lawKey || !section) continue;
      const url = officialUrlFor(lawKey, section);
      if (!url) continue;

      found.push({
        start,
        end: start + m[0].length,
        matchText: m[0],
        lawKey,
        section,
        shortTitle: STATUTES[lawKey].shortTitle,
        url,
      });
      if (found.length >= cap * 3) break;
    }

    if (!found.length) return [];
    found.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));

    const merged = [];
    let lastEnd = -1;
    for (const item of found) {
      if (item.start < lastEnd) continue;
      merged.push(item);
      lastEnd = item.end;
      if (merged.length >= cap) break;
    }
    return merged;
  }

  function extractCitations(text, max = 8) {
    const cap = Math.max(1, Math.min(40, Number(max) || 8));
    const matches = findCitationMatches(text, cap * 4);
    const seen = new Set();
    const out = [];
    for (const m of matches) {
      const dedupeKey = `${m.lawKey}:${m.section}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const st = STATUTES[m.lawKey];
      out.push({
        lawKey: st.key,
        law: st.key,
        section: m.section,
        sec: m.section,
        label: `${st.shortTitle} § ${m.section}`,
        shortTitle: st.shortTitle,
        fullTitle: st.fullTitle,
        dokId: st.dokId,
        url: m.url,
        officialUrl: m.url,
      });
      if (out.length >= cap) break;
    }
    return out;
  }

  function parseCitationQuery(q) {
    const raw = String(q || '').normalize('NFC').trim().replace(/\s+/g, ' ');
    if (!raw) return { lawKey: '', section: '', statute: null, url: '', query: '' };
    const withoutSubref = raw.replace(TRAILING_SUBREF_RE, '').trim();

    // 1. Direct citation with § symbol
    const directMatches = findCitationMatches(withoutSubref, 1);
    if (directMatches.length) {
      const hit = directMatches[0];
      return {
        lawKey: hit.lawKey,
        section: hit.section,
        statute: STATUTES[hit.lawKey],
        url: hit.url,
        query: raw,
      };
    }

    // 2. Law + section without § (e.g. "emgl 6-7", "avhl 3-9", "plan- og bygningsloven 20-1")
    const lawThenSec = withoutSubref.match(/^(.+?)\.?\s+(?:§+\s*)?(\d{1,3}[a-z]?(?:\s*-\s*\d{1,3}[a-z]?)?)\.?$/i);
    if (lawThenSec) {
      const lawKey = resolveLawKey(lawThenSec[1]);
      const section = normalizeSection(lawThenSec[2]);
      if (lawKey && section) {
        return {
          lawKey,
          section,
          statute: STATUTES[lawKey],
          url: officialUrlFor(lawKey, section),
          query: raw,
        };
      }
    }

    // 3. Section + law (e.g. "§ 6-7 emgl", "36 avtaleloven")
    const secThenLaw = withoutSubref.match(/^(?:§+\s*)?(\d{1,3}[a-z]?(?:\s*-\s*\d{1,3}[a-z]?)?)\s+(?:i\s+)?(.+)$/i);
    if (secThenLaw) {
      const section = normalizeSection(secThenLaw[1]);
      const lawKey = resolveLawKey(secThenLaw[2]);
      if (lawKey && section) {
        return {
          lawKey,
          section,
          statute: STATUTES[lawKey],
          url: officialUrlFor(lawKey, section),
          query: raw,
        };
      }
    }

    // 4. Law only (exact key/alias match)
    const exactLaw = resolveLawKey(raw);
    if (exactLaw) {
      return {
        lawKey: exactLaw,
        section: '',
        statute: STATUTES[exactLaw],
        url: officialUrlFor(exactLaw),
        query: raw,
      };
    }

    // 5. Section only (e.g. "6-7" or "§ 36")
    const secOnly = normalizeSection(raw);
    if (secOnly) {
      return {
        lawKey: '',
        section: secOnly,
        statute: null,
        url: '',
        query: raw,
      };
    }

    // 6. Fuzzy prefix/substring match against statutes
    const needle = raw.toLowerCase();
    const matches = ALL_STATUTE_LIST.filter((s) =>
      s.key.includes(needle) ||
      s.shortTitle.toLowerCase().includes(needle) ||
      s.fullTitle.toLowerCase().includes(needle) ||
      s.aliases.some((a) => a.includes(needle))
    );
    return {
      lawKey: matches.length === 1 ? matches[0].key : '',
      section: '',
      statute: matches.length === 1 ? matches[0] : null,
      url: matches.length === 1 ? officialUrlFor(matches[0].key) : '',
      query: raw,
      matches,
    };
  }

  // Live section fetcher (3s timeout, in-memory LRU Map cache, never caches degraded errors)
  const sectionCache = new Map();
  const inflightMap = new Map();

  function getApiBase() {
    const raw =
      (typeof window.StudyCommunity?.apiBase === 'function' ? window.StudyCommunity.apiBase() : '') ||
      window.StudyCommunity?.API_BASE ||
      document.documentElement?.dataset?.communityApi ||
      DEFAULT_API_BASE;
    return String(raw || DEFAULT_API_BASE).replace(/\/+$/, '');
  }

  function cacheSet(key, value) {
    if (sectionCache.has(key)) sectionCache.delete(key);
    else if (sectionCache.size >= CACHE_MAX) {
      const oldest = sectionCache.keys().next().value;
      if (oldest !== undefined) sectionCache.delete(oldest);
    }
    sectionCache.set(key, value);
  }

  function normalizeParagraphs(payload) {
    const out = [];
    const list = Array.isArray(payload?.paragraphs)
      ? payload.paragraphs
      : Array.isArray(payload?.ledd)
        ? payload.ledd
        : null;
    if (list) {
      for (const item of list) {
        const txt = typeof item === 'string'
          ? item.trim()
          : String(item?.text || item?.content || '').trim();
        if (txt) out.push(txt);
      }
      return out;
    }
    const rawText = String(payload?.text || payload?.body || payload?.content || '').trim();
    if (!rawText) return [];
    const parts = rawText.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) return parts;
    return rawText.split(/\n/).map((p) => p.trim()).filter(Boolean);
  }

  async function fetchSection(lawKey, section) {
    const key = resolveLawKey(lawKey);
    const sec = normalizeSection(section);
    const statute = key ? STATUTES[key] : null;
    const officialUrl = statute ? officialUrlFor(key, sec) : '';

    if (!statute || !sec) {
      return {
        ok: false,
        degraded: true,
        lawKey: key,
        law: key,
        shortTitle: statute?.shortTitle || '',
        fullTitle: statute?.fullTitle || '',
        dokId: statute?.dokId || '',
        section: sec,
        heading: '',
        paragraphs: [],
        officialUrl,
        source: 'Lovdata (NLOD 2.0)',
        error: 'Enter a recognized Norwegian statute and section number (e.g. emgl 6-7).',
      };
    }

    const cacheKey = `${key}:${sec}`;
    const cached = sectionCache.get(cacheKey);
    if (cached) {
      sectionCache.delete(cacheKey);
      sectionCache.set(cacheKey, cached);
      return cached;
    }

    if (inflightMap.has(cacheKey)) {
      return inflightMap.get(cacheKey);
    }

    const reqPromise = (async () => {
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = setTimeout(() => {
        try { controller?.abort(); } catch {}
      }, FETCH_TIMEOUT_MS);

      try {
        const endpoint = `${getApiBase()}/lovdata/section?law=${encodeURIComponent(key)}&sec=${encodeURIComponent(sec)}`;
        const res = await fetch(endpoint, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller ? controller.signal : undefined,
        });
        clearTimeout(timer);

        let json = null;
        try { json = await res.json(); } catch {}
        const data = (json && typeof json === 'object' && json.data && typeof json.data === 'object')
          ? json.data
          : (json && typeof json === 'object' ? json : {});

        const degraded = !res.ok || json?.ok === false || data?.ok === false || Boolean(json?.degraded || data?.degraded);
        const paragraphs = normalizeParagraphs(data);
        const heading = String(data.heading || data.sectionTitle || data.title || '').trim();
        const chapter = String(data.chapter || data.chapterTitle || '').trim();
        const source = String(data.source || data.attribution || 'Lovdata (NLOD 2.0)').trim() || 'Lovdata (NLOD 2.0)';

        if (degraded || !paragraphs.length) {
          return {
            ok: false,
            degraded: true,
            lawKey: statute.key,
            law: statute.key,
            shortTitle: statute.shortTitle,
            fullTitle: statute.fullTitle,
            dokId: statute.dokId,
            section: sec,
            chapter,
            heading,
            paragraphs,
            officialUrl,
            source,
            error: String(data.error || json?.error || (res.status === 404
              ? `Could not find § ${sec} in ${statute.shortTitle}.`
              : 'Live Lovdata preview is temporarily unavailable. Open the official section directly on Lovdata.')),
          };
        }

        const result = Object.freeze({
          ok: true,
          degraded: false,
          lawKey: statute.key,
          law: statute.key,
          shortTitle: statute.shortTitle,
          fullTitle: statute.fullTitle,
          dokId: statute.dokId,
          section: sec,
          chapter,
          heading,
          paragraphs: Object.freeze(paragraphs),
          truncated: Boolean(data.truncated || json?.truncated),
          officialUrl,
          source,
        });
        cacheSet(cacheKey, result);
        return result;
      } catch (err) {
        clearTimeout(timer);
        const timedOut = err?.name === 'AbortError';
        const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
        return {
          ok: false,
          degraded: true,
          offline: isOffline,
          lawKey: statute.key,
          law: statute.key,
          shortTitle: statute.shortTitle,
          fullTitle: statute.fullTitle,
          dokId: statute.dokId,
          section: sec,
          chapter: '',
          heading: '',
          paragraphs: [],
          officialUrl,
          source: 'Lovdata (NLOD 2.0)',
          error: isOffline
            ? 'You appear to be offline. Reconnect or open the statute directly on Lovdata.'
            : timedOut
              ? 'Lovdata lookup timed out after 3 seconds. Open the section directly on Lovdata or retry.'
              : 'Could not reach Lovdata right now. Open the section directly on Lovdata.',
        };
      } finally {
        inflightMap.delete(cacheKey);
      }
    })();

    inflightMap.set(cacheKey, reqPromise);
    return reqPromise;
  }

  // Safe monochrome SVG icons (prefers StudyUI.icon, inline fallback if loaded early)
  const FALLBACK_ICONS = Object.freeze({
    scale: '<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    clipboard: '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    message: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
  });

  function makeIconEl(name, size = 14) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'ui-ico');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.9');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const paths = Object.prototype.hasOwnProperty.call(FALLBACK_ICONS, name) ? FALLBACK_ICONS[name] : '';
    if (paths) svg.innerHTML = paths;
    return svg;
  }

  function uiIconHtml(name, opts) {
    if (window.StudyUI && typeof window.StudyUI.icon === 'function') {
      const rendered = window.StudyUI.icon(name, opts);
      if (rendered) return rendered;
    }
    const size = Math.max(10, Math.min(32, Number(opts?.size) || 14));
    const paths = Object.prototype.hasOwnProperty.call(FALLBACK_ICONS, name) ? FALLBACK_ICONS[name] : '';
    if (!paths) return '';
    return `<svg class="ui-ico" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  }

  // Modal state & lazy DOM creation
  let modalEl = null;
  let refs = null;
  let requestSeq = 0;
  let copyFeedbackTimer = null;
  const modalState = {
    mode: 'browse', // 'section' | 'browse'
    lawKey: '',
    section: '',
    category: 'eiendomsmegling',
    filterQuery: '',
    result: null,
  };

  function disciplineToCategory(disc) {
    const d = String(disc || '').toLowerCase();
    if (d === 'eiendomsmegling' || d === 'eiendom') return 'eiendomsmegling';
    if (d === 'accounting' || d === 'regnskap' || d === 'regnskap_skatt') return 'regnskap_skatt';
    if (d === 'law' || d === 'finance' || d === 'marketing' || d === 'forretning' || d === 'forretningsjus') return 'forretningsjus';
    if (d === 'offentlig') return 'offentlig';
    return 'eiendomsmegling';
  }

  function ensureModal() {
    if (modalEl && document.body.contains(modalEl)) return modalEl;

    const existing = document.getElementById(DIALOG_ID);
    if (existing) existing.remove();

    const dlg = document.createElement('dialog');
    dlg.id = DIALOG_ID;
    dlg.className = 'lovdata-dialog';
    dlg.setAttribute('aria-labelledby', 'lovdata-modal-title');

    // Header
    const head = document.createElement('header');
    head.className = 'lovdata-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'lovdata-title-wrap';

    const titleRow = document.createElement('div');
    titleRow.className = 'lovdata-title-row';

    const iconBadge = document.createElement('span');
    iconBadge.className = 'lovdata-icon-badge';
    iconBadge.appendChild(makeIconEl('scale', 16));

    const titleEl = document.createElement('h2');
    titleEl.id = 'lovdata-modal-title';
    titleEl.className = 'lovdata-title';
    titleEl.textContent = 'Lovdata Reader';

    titleRow.append(iconBadge, titleEl);

    const subEl = document.createElement('p');
    subEl.className = 'lovdata-subtitle';
    subEl.textContent = 'Official Norwegian statutes and regulations';

    titleWrap.append(titleRow, subEl);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'lovdata-close-btn';
    closeBtn.setAttribute('aria-label', 'Close Lovdata Reader');
    closeBtn.appendChild(makeIconEl('x', 16));
    closeBtn.addEventListener('click', () => dlg.close());

    head.append(titleWrap, closeBtn);

    // Top controls bar
    const toolbar = document.createElement('div');
    toolbar.className = 'lovdata-toolbar';

    const searchForm = document.createElement('form');
    searchForm.className = 'lovdata-search-row';
    searchForm.setAttribute('role', 'search');

    const searchWrap = document.createElement('div');
    searchWrap.className = 'lovdata-search-wrap';
    searchWrap.appendChild(makeIconEl('search', 15));

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'lovdata-search-input';
    searchInput.placeholder = 'e.g. emgl 6-7, avhl 3-9, asl 3-4, rskl 4-1';
    searchInput.autocomplete = 'off';
    searchInput.spellcheck = false;
    searchInput.setAttribute('aria-label', 'Search statute or section');
    searchWrap.appendChild(searchInput);

    const goBtn = document.createElement('button');
    goBtn.type = 'submit';
    goBtn.className = 'lovdata-go-btn';
    goBtn.textContent = 'Open';

    searchForm.append(searchWrap, goBtn);

    const selectRow = document.createElement('div');
    selectRow.className = 'lovdata-select-row';

    const lawSelect = document.createElement('select');
    lawSelect.className = 'lovdata-law-select';
    lawSelect.setAttribute('aria-label', 'Choose statute');

    const placeholderOpt = document.createElement('option');
    placeholderOpt.value = '';
    placeholderOpt.textContent = 'Choose statute...';
    lawSelect.appendChild(placeholderOpt);

    for (const cat of CATEGORIES) {
      const grp = document.createElement('optgroup');
      grp.label = cat.label;
      for (const st of listStatutes(cat.id)) {
        const opt = document.createElement('option');
        opt.value = st.key;
        opt.textContent = `${st.shortTitle} (${st.key})`;
        grp.appendChild(opt);
      }
      lawSelect.appendChild(grp);
    }

    const secInput = document.createElement('input');
    secInput.type = 'text';
    secInput.className = 'lovdata-sec-input';
    secInput.placeholder = '§ (e.g. 6-7)';
    secInput.autocomplete = 'off';
    secInput.spellcheck = false;
    secInput.setAttribute('aria-label', 'Section number');

    selectRow.append(lawSelect, secInput);

    const catStrip = document.createElement('div');
    catStrip.className = 'lovdata-cat-strip';
    catStrip.setAttribute('role', 'tablist');
    catStrip.setAttribute('aria-label', 'Statute categories');

    const catBtns = new Map();
    for (const cat of CATEGORIES) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'lovdata-cat-chip';
      chip.dataset.lovdataCat = cat.id;
      chip.setAttribute('role', 'tab');
      chip.setAttribute('aria-selected', 'false');
      chip.textContent = cat.label;
      chip.addEventListener('click', () => {
        requestSeq += 1;
        modalState.category = cat.id;
        modalState.mode = 'browse';
        modalState.filterQuery = '';
        searchInput.value = '';
        renderModal();
      });
      catStrip.appendChild(chip);
      catBtns.set(cat.id, chip);
    }

    toolbar.append(searchForm, selectRow, catStrip);

    // Scrollable body
    const body = document.createElement('div');
    body.className = 'lovdata-body';

    // Footer with NLOD 2.0 attribution + 3 pill actions
    const foot = document.createElement('footer');
    foot.className = 'lovdata-foot';

    const attrEl = document.createElement('span');
    attrEl.className = 'lovdata-attribution';
    attrEl.textContent = 'Source: Lovdata (NLOD 2.0)';

    const actions = document.createElement('div');
    actions.className = 'lovdata-foot-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'lovdata-action-pill';
    copyBtn.append(makeIconEl('clipboard', 13), Object.assign(document.createElement('span'), { textContent: 'Copy §' }));

    const askBtn = document.createElement('button');
    askBtn.type = 'button';
    askBtn.className = 'lovdata-action-pill is-accent';
    askBtn.append(makeIconEl('message', 13), Object.assign(document.createElement('span'), { textContent: 'Ask Adamlite about this §' }));

    const openLink = document.createElement('a');
    openLink.className = 'lovdata-action-pill is-external';
    openLink.href = 'https://lovdata.no';
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';
    openLink.append(Object.assign(document.createElement('span'), { textContent: 'Open on Lovdata' }), makeIconEl('external', 13));

    actions.append(copyBtn, askBtn, openLink);
    foot.append(attrEl, actions);

    dlg.append(head, toolbar, body, foot);
    document.body.appendChild(dlg);

    // Events
    dlg.addEventListener('close', () => {
      requestSeq += 1;
    });

    dlg.addEventListener('click', (ev) => {
      if (ev.target !== dlg) return;
      const rect = dlg.getBoundingClientRect();
      const inside =
        ev.clientX >= rect.left &&
        ev.clientX <= rect.right &&
        ev.clientY >= rect.top &&
        ev.clientY <= rect.bottom;
      if (!inside) dlg.close();
    });

    searchForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      handleQuickQuery(searchInput.value);
    });

    searchInput.addEventListener('input', () => {
      const val = searchInput.value.trim();
      if (!val) {
        if (modalState.mode === 'browse') {
          modalState.filterQuery = '';
          renderBrowseBody();
        }
        return;
      }
      const parsed = parseCitationQuery(val);
      if (!parsed.section && modalState.mode === 'browse') {
        modalState.filterQuery = val;
        renderBrowseBody();
      }
    });

    lawSelect.addEventListener('change', () => {
      const selectedKey = resolveLawKey(lawSelect.value);
      if (!selectedKey) {
        requestSeq += 1;
        modalState.lawKey = '';
        modalState.section = '';
        modalState.result = null;
        modalState.mode = 'browse';
        renderModal();
        return;
      }
      modalState.lawKey = selectedKey;
      modalState.category = STATUTES[selectedKey].category;
      const typedSec = normalizeSection(secInput.value);
      if (typedSec) {
        loadSectionIntoModal(selectedKey, typedSec);
      } else {
        requestSeq += 1;
        modalState.section = '';
        modalState.result = null;
        modalState.mode = 'browse';
        modalState.filterQuery = '';
        renderModal();
        secInput.focus();
      }
    });

    secInput.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      const key = resolveLawKey(lawSelect.value || modalState.lawKey);
      const sec = normalizeSection(secInput.value);
      if (key && sec) {
        loadSectionIntoModal(key, sec);
      } else if (!key && secInput.value.trim()) {
        handleQuickQuery(secInput.value);
      }
    });

    copyBtn.addEventListener('click', () => {
      handleCopyCurrentSection();
    });

    askBtn.addEventListener('click', () => {
      handleAskAdamlite();
    });

    modalEl = dlg;
    refs = {
      titleEl,
      subEl,
      searchInput,
      lawSelect,
      secInput,
      catBtns,
      body,
      attrEl,
      copyBtn,
      askBtn,
      openLink,
    };
    return dlg;
  }

  function handleQuickQuery(rawQuery) {
    const q = String(rawQuery || '').trim();
    if (!q) {
      requestSeq += 1;
      modalState.mode = 'browse';
      modalState.filterQuery = '';
      renderModal();
      return;
    }
    const parsed = parseCitationQuery(q);
    if (parsed.lawKey && parsed.section) {
      loadSectionIntoModal(parsed.lawKey, parsed.section);
      return;
    }
    if (!parsed.lawKey && parsed.section) {
      const currentLaw = resolveLawKey(refs?.lawSelect?.value || modalState.lawKey);
      if (currentLaw) {
        loadSectionIntoModal(currentLaw, parsed.section);
        return;
      }
    }
    if (parsed.lawKey && !parsed.section) {
      requestSeq += 1;
      modalState.lawKey = parsed.lawKey;
      modalState.category = STATUTES[parsed.lawKey].category;
      modalState.section = '';
      modalState.result = null;
      modalState.mode = 'browse';
      modalState.filterQuery = '';
      renderModal();
      refs?.secInput?.focus();
      return;
    }
    requestSeq += 1;
    modalState.mode = 'browse';
    modalState.filterQuery = q;
    renderModal();
  }

  function updateFooterControls() {
    if (!refs) return;
    const st = modalState.lawKey ? STATUTES[modalState.lawKey] : null;
    const hasSection = Boolean(st && modalState.section);
    const url = st ? officialUrlFor(st.key, modalState.section) : 'https://lovdata.no';

    refs.openLink.href = url || 'https://lovdata.no';
    refs.openLink.setAttribute('aria-label', st
      ? `Open ${st.shortTitle}${modalState.section ? ` § ${modalState.section}` : ''} on Lovdata`
      : 'Open Lovdata');

    refs.copyBtn.disabled = !hasSection;
    refs.askBtn.disabled = !hasSection;
    refs.attrEl.textContent = modalState.result?.source
      ? `Source: ${modalState.result.source}`
      : 'Source: Lovdata (NLOD 2.0)';
  }

  function syncToolbarControls() {
    if (!refs) return;
    const st = modalState.lawKey ? STATUTES[modalState.lawKey] : null;
    if (st && modalState.section && modalState.mode === 'section') {
      refs.titleEl.textContent = `${st.shortTitle} § ${modalState.section}`;
      refs.subEl.textContent = `${st.fullTitle} · ${st.dokId}`;
    } else if (st) {
      refs.titleEl.textContent = st.shortTitle;
      refs.subEl.textContent = `${st.fullTitle} · Pick a § below or type one above`;
    } else {
      refs.titleEl.textContent = 'Lovdata Reader';
      refs.subEl.textContent = 'Official Norwegian statutes and regulations';
    }

    if (refs.lawSelect.value !== (modalState.lawKey || '')) {
      refs.lawSelect.value = modalState.lawKey || '';
    }
    if (modalState.mode === 'section') {
      refs.secInput.value = modalState.section || '';
    }

    for (const [catId, btn] of refs.catBtns.entries()) {
      const active = modalState.category === catId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }

    updateFooterControls();
  }

  function renderLoadingSkeleton(statute, section) {
    if (!refs) return;
    refs.body.textContent = '';

    const header = document.createElement('div');
    header.className = 'lovdata-statute-header';

    const eyebrow = document.createElement('span');
    eyebrow.className = 'lovdata-statute-eyebrow';
    eyebrow.textContent = `${CATEGORY_LABELS[statute.category] || 'Lovdata'} · ${statute.dokId}`;

    const h3 = document.createElement('h3');
    h3.className = 'lovdata-statute-heading';
    h3.textContent = `${statute.shortTitle} § ${section}`;

    header.append(eyebrow, h3);

    const skel = document.createElement('div');
    skel.className = 'lovdata-skel-group';
    skel.setAttribute('aria-busy', 'true');
    for (const cls of ['is-wide', 'is-full', 'is-med', 'is-full', 'is-short']) {
      const line = document.createElement('div');
      line.className = `lovdata-skel-line ${cls}`;
      skel.appendChild(line);
    }

    refs.body.append(header, skel);
  }

  function buildQuickSectionsStrip(statute, activeSection) {
    const secs = statute?.popularSections || [];
    if (!secs.length) return null;

    const wrap = document.createElement('div');
    wrap.className = 'lovdata-quick-secs';

    const lbl = document.createElement('span');
    lbl.className = 'lovdata-quick-secs-label';
    lbl.textContent = 'Key sections';
    wrap.appendChild(lbl);

    for (const sec of secs) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'lovdata-quick-sec-pill';
      if (sec === activeSection) pill.classList.add('is-active');
      pill.textContent = `§ ${sec}`;
      pill.addEventListener('click', () => {
        loadSectionIntoModal(statute.key, sec);
      });
      wrap.appendChild(pill);
    }
    return wrap;
  }

  function formatLovdataParagraphs(paragraphs) {
    const rawList = Array.isArray(paragraphs)
      ? paragraphs.map((p) => String(p ?? '').trim()).filter(Boolean)
      : [];
    const hasNativeLedd = rawList.some((text) => /^\(\d+\)\s*/.test(text));
    let synthLedd = 0;

    return rawList.map((text) => {
      const leddMatch = text.match(/^\((\d+)\)\s*/);
      if (leddMatch) {
        return {
          marker: `(${leddMatch[1]})`,
          body: text.slice(leddMatch[0].length),
          isSubItem: false,
        };
      }
      const subMatch = text.match(/^(\d+\.|[a-z]\.)\s+/i);
      if (subMatch) {
        return {
          marker: subMatch[1],
          body: text.slice(subMatch[0].length),
          isSubItem: true,
        };
      }
      if (!hasNativeLedd) {
        synthLedd += 1;
        return {
          marker: `(${synthLedd})`,
          body: text,
          isSubItem: false,
        };
      }
      return {
        marker: '',
        body: text,
        isSubItem: false,
      };
    });
  }

  function renderSectionResult(result) {
    if (!refs) return;
    refs.body.textContent = '';

    const statute = STATUTES[result.lawKey];
    if (!statute) {
      renderBrowseBody();
      return;
    }

    const header = document.createElement('div');
    header.className = 'lovdata-statute-header';

    const eyebrow = document.createElement('span');
    eyebrow.className = 'lovdata-statute-eyebrow';
    const metaParts = [CATEGORY_LABELS[statute.category] || 'Lovdata', statute.dokId];
    if (result.chapter) metaParts.push(result.chapter);
    eyebrow.textContent = metaParts.join(' · ');

    const headingEl = document.createElement('h3');
    headingEl.className = 'lovdata-statute-heading';
    const cleanHeadingTitle = String(result.heading || '').replace(/^§\s*[0-9a-z-]+\.?\s*/i, '').trim();
    headingEl.textContent = cleanHeadingTitle
      ? `§ ${result.section}. ${cleanHeadingTitle}`
      : `${statute.shortTitle} § ${result.section}`;

    const fullEl = document.createElement('p');
    fullEl.className = 'lovdata-statute-full';
    fullEl.textContent = statute.fullTitle;

    header.append(eyebrow, headingEl, fullEl);
    refs.body.appendChild(header);

    if (result.ok && result.paragraphs.length) {
      const list = document.createElement('ol');
      list.className = 'lovdata-ledd-list';

      formatLovdataParagraphs(result.paragraphs).forEach((item) => {
        const li = document.createElement('li');
        li.className = item.isSubItem ? 'lovdata-ledd-item is-subitem' : 'lovdata-ledd-item';

        const num = document.createElement('span');
        num.className = 'lovdata-ledd-num';
        if (!item.marker) num.setAttribute('aria-hidden', 'true');
        num.textContent = item.marker;

        const p = document.createElement('p');
        p.className = 'lovdata-ledd-text';
        p.textContent = item.body;

        li.append(num, p);
        list.appendChild(li);
      });

      refs.body.appendChild(list);

      if (result.truncated) {
        const truncNote = document.createElement('p');
        truncNote.className = 'lovdata-trunc-note';
        truncNote.textContent = 'Preview truncated for readability. Open on Lovdata for the complete section.';
        refs.body.appendChild(truncNote);
      }
    } else {
      const card = document.createElement('div');
      card.className = 'lovdata-state-card';

      const msgTitle = document.createElement('strong');
      msgTitle.className = 'lovdata-state-title';
      msgTitle.textContent = 'Direct Lovdata lookup ready';

      const msgBody = document.createElement('p');
      msgBody.className = 'lovdata-state-desc';
      msgBody.textContent = result.error || 'Open this statute directly on Lovdata for the authoritative text.';

      const cardActions = document.createElement('div');
      cardActions.className = 'lovdata-state-actions';

      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'lovdata-action-pill';
      retryBtn.append(makeIconEl('refresh', 13), Object.assign(document.createElement('span'), { textContent: 'Retry' }));
      retryBtn.addEventListener('click', () => {
        loadSectionIntoModal(statute.key, result.section);
      });

      const directLink = document.createElement('a');
      directLink.className = 'lovdata-action-pill is-accent';
      directLink.href = officialUrlFor(statute.key, result.section);
      directLink.target = '_blank';
      directLink.rel = 'noopener noreferrer';
      directLink.append(
        Object.assign(document.createElement('span'), { textContent: `Open ${statute.shortTitle} § ${result.section} on Lovdata` }),
        makeIconEl('external', 13)
      );

      cardActions.append(retryBtn, directLink);
      card.append(msgTitle, msgBody, cardActions);
      refs.body.appendChild(card);
    }

    const quickStrip = buildQuickSectionsStrip(statute, result.section);
    if (quickStrip) refs.body.appendChild(quickStrip);
  }

  function renderBrowseBody() {
    if (!refs) return;
    refs.body.textContent = '';

    const needle = String(modalState.filterQuery || '').trim().toLowerCase();
    let statutes;
    if (needle) {
      statutes = ALL_STATUTE_LIST.filter((s) =>
        s.key.includes(needle) ||
        s.shortTitle.toLowerCase().includes(needle) ||
        s.fullTitle.toLowerCase().includes(needle) ||
        s.aliases.some((a) => a.includes(needle))
      );
    } else if (modalState.lawKey && STATUTES[modalState.lawKey]) {
      const selected = STATUTES[modalState.lawKey];
      const siblings = listStatutes(selected.category).filter((s) => s.key !== selected.key);
      statutes = [selected, ...siblings];
    } else {
      statutes = listStatutes(modalState.category);
    }

    if (!statutes.length) {
      const empty = document.createElement('div');
      empty.className = 'lovdata-state-card';
      const t = document.createElement('strong');
      t.className = 'lovdata-state-title';
      t.textContent = 'No matching statute';
      const p = document.createElement('p');
      p.className = 'lovdata-state-desc';
      p.textContent = 'Try an abbreviation and section such as "emgl 6-7", "avhl 3-9", "asl 3-4", or "rskl 4-1".';
      empty.append(t, p);
      refs.body.appendChild(empty);
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'lovdata-browse-grid';

    for (const st of statutes) {
      const card = document.createElement('article');
      card.className = 'lovdata-browse-card';
      if (st.key === modalState.lawKey) card.classList.add('is-selected');

      const cardHead = document.createElement('div');
      cardHead.className = 'lovdata-browse-card-head';

      const nameWrap = document.createElement('div');
      nameWrap.className = 'lovdata-browse-card-titles';

      const nameEl = document.createElement('strong');
      nameEl.className = 'lovdata-browse-card-name';
      nameEl.textContent = st.shortTitle;

      const fullEl = document.createElement('span');
      fullEl.className = 'lovdata-browse-card-full';
      fullEl.textContent = st.fullTitle;

      nameWrap.append(nameEl, fullEl);

      const keyTag = document.createElement('span');
      keyTag.className = 'lovdata-key-tag';
      keyTag.textContent = st.key;

      cardHead.append(nameWrap, keyTag);
      card.appendChild(cardHead);

      const pillsRow = document.createElement('div');
      pillsRow.className = 'lovdata-browse-sec-row';

      for (const sec of st.popularSections.slice(0, 6)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'lovdata-quick-sec-pill';
        btn.textContent = `§ ${sec}`;
        btn.addEventListener('click', () => {
          loadSectionIntoModal(st.key, sec);
        });
        pillsRow.appendChild(btn);
      }

      const ext = document.createElement('a');
      ext.className = 'lovdata-browse-ext';
      ext.href = officialUrlFor(st.key);
      ext.target = '_blank';
      ext.rel = 'noopener noreferrer';
      ext.append(Object.assign(document.createElement('span'), { textContent: 'Full act' }), makeIconEl('external', 11));
      pillsRow.appendChild(ext);

      card.appendChild(pillsRow);
      grid.appendChild(card);
    }

    refs.body.appendChild(grid);
  }

  function renderModal() {
    syncToolbarControls();
    if (modalState.mode === 'section' && modalState.result) {
      renderSectionResult(modalState.result);
    } else {
      renderBrowseBody();
    }
  }

  async function loadSectionIntoModal(lawKey, section) {
    const key = resolveLawKey(lawKey);
    const sec = normalizeSection(section);
    if (!key || !sec) return;
    const statute = STATUTES[key];

    const dlg = ensureModal();
    modalState.mode = 'section';
    modalState.lawKey = key;
    modalState.section = sec;
    modalState.category = statute.category;
    modalState.result = null;
    if (refs) {
      refs.searchInput.value = `${key} ${sec}`;
      refs.secInput.value = sec;
    }

    syncToolbarControls();
    renderLoadingSkeleton(statute, sec);

    if (!dlg.open) {
      if (typeof dlg.showModal === 'function') dlg.showModal();
      else dlg.setAttribute('open', '');
    }

    const seq = ++requestSeq;
    const result = await fetchSection(key, sec);
    if (seq !== requestSeq || !modalEl?.open) return;

    modalState.result = result;
    syncToolbarControls();
    renderSectionResult(result);
  }

  function handleCopyCurrentSection() {
    const st = modalState.lawKey ? STATUTES[modalState.lawKey] : null;
    if (!st || !modalState.section) return;

    const res = modalState.result;
    const cleanHeading = String(res?.heading || '').replace(/^§\s*[0-9a-z-]+\.?\s*/i, '').trim();
    const headerLine = cleanHeading
      ? `${st.shortTitle} § ${modalState.section} — ${cleanHeading}`
      : `${st.shortTitle} § ${modalState.section} (${st.fullTitle})`;
    const bodyLines = formatLovdataParagraphs(res?.paragraphs)
      .map((item) => (item.marker ? `${item.marker} ${item.body}`.trim() : item.body))
      .join('\n\n');
    const urlLine = officialUrlFor(st.key, modalState.section);
    const textToCopy = [headerLine, bodyLines, `${urlLine} · Source: Lovdata (NLOD 2.0)`]
      .filter(Boolean)
      .join('\n\n');

    const showCopied = () => {
      if (window.StudyUI?.toast) {
        window.StudyUI.toast(`Copied ${st.shortTitle} § ${modalState.section}`);
      }
      if (refs?.copyBtn) {
        refs.copyBtn.textContent = '';
        refs.copyBtn.append(makeIconEl('check', 13), Object.assign(document.createElement('span'), { textContent: 'Copied' }));
        clearTimeout(copyFeedbackTimer);
        copyFeedbackTimer = setTimeout(() => {
          if (!refs?.copyBtn) return;
          refs.copyBtn.textContent = '';
          refs.copyBtn.append(makeIconEl('clipboard', 13), Object.assign(document.createElement('span'), { textContent: 'Copy §' }));
        }, 1800);
      }
    };

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(textToCopy).then(showCopied).catch(() => {
        fallbackCopy(textToCopy);
        showCopied();
      });
    } else {
      fallbackCopy(textToCopy);
      showCopied();
    }
  }

  function fallbackCopy(str) {
    try {
      const ta = document.createElement('textarea');
      ta.value = str;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    } catch {}
  }

  function handleAskAdamlite() {
    const st = modalState.lawKey ? STATUTES[modalState.lawKey] : null;
    if (!st || !modalState.section) return;

    const res = modalState.result;
    const officialUrl = officialUrlFor(st.key, modalState.section);
    const paragraphs = formatLovdataParagraphs(res?.paragraphs)
      .map((item) => (item.marker ? `${item.marker} ${item.body}`.trim() : item.body));
    const text = paragraphs.join('\n\n');

    if (modalEl?.open) modalEl.close();

    if (typeof window.StudyAITutor?.askAboutStatute === 'function') {
      window.StudyAITutor.askAboutStatute({
        lawKey: st.key,
        law: st.key,
        shortTitle: st.shortTitle,
        fullTitle: st.fullTitle,
        dokId: st.dokId,
        section: modalState.section,
        sec: modalState.section,
        heading: res?.heading || '',
        paragraphs,
        text,
        officialUrl,
        url: officialUrl,
      });
      return;
    }

    if (typeof window.StudyAITutor?.askAction === 'function') {
      const label = `${st.shortTitle} § ${modalState.section}`;
      const excerpt = text.slice(0, 1200);
      const prompt = excerpt
        ? `Explain ${label} (${st.fullTitle}) for my exam, including key conditions (vilkår), exceptions, and a short practical example.\n\nLovtekst:\n${excerpt}`
        : `Explain ${label} (${st.fullTitle}) for my exam, including key conditions (vilkår), exceptions, and a short practical example.`;
      window.StudyAITutor.askAction('concept', prompt, `Explain ${label}`);
      return;
    }

    window.StudyUI?.toast?.('Open Adamlite AI to ask about this statute.');
  }

  function openModal(lawKey, section) {
    const key = resolveLawKey(lawKey);
    const sec = normalizeSection(section);
    if (key && sec) {
      loadSectionIntoModal(key, sec);
      return;
    }
    openSearchModal({ law: key || lawKey, query: section ? `${lawKey} ${section}` : '' });
  }

  function openSearchModal(opts = {}) {
    const dlg = ensureModal();
    const o = opts && typeof opts === 'object' ? opts : {};

    const resolvedLaw = resolveLawKey(o.law || o.lawKey || '');
    const resolvedSec = normalizeSection(o.section || o.sec || '');
    if (resolvedLaw && resolvedSec) {
      loadSectionIntoModal(resolvedLaw, resolvedSec);
      return;
    }

    const disc = o.discipline || (o.courseMeta ? detectDiscipline(o.courseMeta) : '');
    const cat = o.category
      ? ((o.category in CATEGORY_LABELS) ? o.category : disciplineToCategory(o.category))
      : resolvedLaw
        ? STATUTES[resolvedLaw].category
        : disc
          ? disciplineToCategory(disc)
          : modalState.category;

    requestSeq += 1;
    modalState.mode = 'browse';
    modalState.lawKey = resolvedLaw;
    modalState.section = '';
    modalState.category = cat;
    modalState.filterQuery = String(o.query || '').trim();
    modalState.result = null;

    if (refs) {
      refs.searchInput.value = modalState.filterQuery;
      refs.secInput.value = '';
    }

    renderModal();

    if (!dlg.open) {
      if (typeof dlg.showModal === 'function') dlg.showModal();
      else dlg.setAttribute('open', '');
    }

    setTimeout(() => {
      if (resolvedLaw) refs?.secInput?.focus();
      else refs?.searchInput?.focus();
    }, 20);
  }

  // Single global delegated click handler on a.lovdata-cite-pill
  // Plain click opens the interactive Liquid Glass modal; Cmd/Ctrl/Shift/middle-click opens lovdata.no directly.
  if (typeof document !== 'undefined') {
    document.addEventListener('click', (ev) => {
      const target = ev.target;
      const pill = target && typeof target.closest === 'function' ? target.closest('a.lovdata-cite-pill') : null;
      if (!pill) return;
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;

      const law = resolveLawKey(pill.dataset.lovdataLaw || '');
      if (!law) return;
      const sec = normalizeSection(pill.dataset.lovdataSec || '');

      ev.preventDefault();
      ev.stopPropagation();
      if (sec) openModal(law, sec);
      else openSearchModal({ law });
    });
  }

  return Object.freeze({
    STATUTES,
    CATEGORIES,
    COURSE_STATUTE_PRESETS,
    detectDiscipline,
    statutesForCourse,
    listStatutes,
    getStatute,
    resolveLawKey,
    normalizeSection,
    officialUrlFor,
    findCitationMatches,
    extractCitations,
    parseCitationQuery,
    fetchSection,
    openModal,
    openSearchModal,
    uiIconHtml,
  });
})();
