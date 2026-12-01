import test from 'node:test';
import assert from 'node:assert/strict';

import worker from '../../community/worker.mjs';
import {
  LAW_REGISTRY,
  LAW_ALIAS_MAP,
  LAW_LIST,
  listLaws,
  resolveLawKey,
  normalizeSection,
  parseCitationQuery,
  extractCitationsFromText,
  extractParagraphFromLovdataHtml,
  fetchLovdataSection,
  buildLovdataCacheKey,
} from '../../community/lovdata.mjs';
import {
  detectStudyDiscipline,
  buildSystemInstruction,
  handleAi,
} from '../../community/ai.mjs';
import {
  buildReferenceSheetSystemPrompt,
  buildSyntheticQuestionsSystemPrompt,
} from '../../community/reference_sheets.mjs';

const ALLOWED_ORIGIN = 'https://studyos.no';
const ALT_ORIGIN = 'https://shadjosef.github.io';
const WORKER_URL = 'https://study-os-community.example.workers.dev';

// Realistic Lovdata NL HTML fixture modeled directly on lovdata.no/dokument/NL/lov/2007-06-29-73
const REAL_EMGL_6_7_HTML = `
<!DOCTYPE html>
<html lang="no"><body><div id="documentBody">
<div data-id="PARAGRAF_6-7" class="morTag_p paragraf" id="PARAGRAF_6-7">
  <h3 class="paragrafHeader">
    <span class=" paragrafhode ">
      <span class=" paragrafValue ">§ 6-7.</span><span class=" paragrafTittel "><em class=" ">Oppdragstakerens undersøkelses- og opplysningsplikt</em></span>
      <sup class=" fotnoteref"><a href="#fotnote_1" class="supAnchor fotnoteref" id="fotnoteref_1">&#8203;1</a></sup>
    </span>
  </h3>
  <a class="namedAnchor" name="a1"></a>
  <table data-id="AVSNITT_1" class="numeral morTag_an avsnitt" style="width:100%">
    <tr><td class="morTableVerticalAlignTop morTableAlignLeft "><span class="avsnittNummer numeral">(1)</span> Oppdragstakeren skal s&oslash;rge for at kj&oslash;peren f&oslash;r handel sluttes skriftlig og tydelig f&aring;r opplysninger denne har grunn til &aring; regne med &aring; f&aring; og som kan f&aring; betydning for avtalen.<sup class=" fotnoteref"><a href="#fotnote_2">2</a></sup></td></tr>
  </table>
  <table data-id="AVSNITT_2" class="numeral morTag_an avsnitt" style="width:100%">
    <tr><td class="morTableVerticalAlignTop morTableAlignLeft "><span class="avsnittNummer numeral">(2)</span> Oppdragstakeren plikter f&oslash;r handel sluttes &aring; gi kj&oslash;peren en skriftlig oppgave som minst inneholder f&oslash;lgende opplysninger:</td></tr>
  </table>
  <table data-level="1" class="morTag_n leftMargin_1 listeItem avsnitt no-text-indent" style="width:100%">
    <tr><td class="listeitemNummer">1.</td><td>eiendommens registerbetegnelse og adresse,</td></tr>
  </table>
  <table data-level="1" class="morTag_n leftMargin_1 listeItem avsnitt no-text-indent" style="width:100%">
    <tr><td class="listeitemNummer">2.</td><td>eierforhold &amp; tinglyste forpliktelser,</td></tr>
  </table>
  <table class="textList fotnote avsnitt liste" style="width:100%">
    <tr><td data-id="fotnote_0" class="morTag_fn fotnoteNummer">0</td><td class="fotnote">Endret ved lov 15 des 2017 nr. 106.</td></tr>
  </table>
  <a class="share-paragraf" href="#shareModal" role="button"><span class="share-paragraf-title">Del paragraf</span></a>
</div>
</div></body></html>`;

const REAL_EMGF_6_3_HTML = `
<div data-id="PARAGRAF_6-3" class="morTag_p paragraf" id="PARAGRAF_6-3">
  <h4 class="paragrafHeader"><span class=" paragrafhode "><span class=" paragrafValue ">§ 6-3.</span><span class=" paragrafTittel "><em class=" ">Oppdragstakers plikter ved budgivning</em></span></span></h4>
  <table data-id="AVSNITT_3" class="numeral morTag_an avsnitt"><tr><td><span class="avsnittNummer">(3)</span> I forbrukerforhold skal oppdragstaker ikke formidle bud med kortere akseptfrist enn til kl. 12.00 første virkedag etter siste annonserte visning.</td></tr></table>
  <a class="share-paragraf" href="#shareModal"><span class="share-paragraf-title">Del paragraf</span></a>
</div>`;

const REAL_AVTL_36_HTML = `
<div id="PARAGRAF_36" class="morTag_p paragraf">
  <h3 class="paragrafHeader"><span class="paragrafhode"><span class="paragrafValue">§ 36.</span></span></h3>
  <p data-uid="0" class="morTag_a avsnitt">En avtale kan helt eller delvis settes til side eller endres for så vidt det ville virke urimelig eller være i strid med god forretningsskikk å gjøre den gjeldende.</p>
  <p data-uid="1" class="morTag_a avsnitt">Ved avgjørelsen tas hensyn ikke bare til avtalens innhold, partenes stilling og forholdene ved avtalens inngåelse, men også til senere inntrådte forhold og omstendighetene for øvrig.</p>
  <a class="share-paragraf" href="#shareModal"><span class="share-paragraf-title">Del paragraf</span></a>
</div>`;

function makeMockCache() {
  const store = new Map();
  const savedKeys = [];
  const savedResponses = new Map();
  return {
    store,
    savedKeys,
    savedResponses,
    async match(req) {
      const key = typeof req === 'string' ? req : req.url;
      const entry = store.get(key);
      return entry ? entry.clone() : undefined;
    },
    async put(req, res) {
      const key = typeof req === 'string' ? req : req.url;
      savedKeys.push(key);
      savedResponses.set(key, res.clone());
      store.set(key, res.clone());
    },
  };
}

function makeEnv(overrides = {}) {
  return {
    WEB_ORIGIN: ALLOWED_ORIGIN,
    WEB_ADDITIONAL_ORIGIN: ALT_ORIGIN,
    DB: {
      prepare() {
        return {
          bind() { return this; },
          async first() { return null; },
          async all() { return { results: [] }; },
          async run() { return { meta: { changes: 1 } }; },
        };
      },
    },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. Curated Norwegian Statute Registry & Prototype Safety
// ---------------------------------------------------------------------------
test('Lovdata registry contains all 45 required Norwegian statutes with exact dokIds and null-prototype maps', () => {
  assert.ok(LAW_LIST.length >= 45, `Expected >= 45 laws, got ${LAW_LIST.length}`);
  assert.equal(Object.getPrototypeOf(LAW_REGISTRY), null);
  assert.equal(Object.getPrototypeOf(LAW_ALIAS_MAP), null);

  const expected = {
    // Eiendomsmegling & Fast eiendom
    emgl: 'lov/2007-06-29-73',
    emgf: 'forskrift/2007-11-23-1318',
    avhl: 'lov/1992-07-03-93',
    buofl: 'lov/1997-06-13-43',
    esl: 'lov/2017-06-16-65',
    brl: 'lov/2003-06-06-39',
    tingl: 'lov/1935-06-07-2',
    husll: 'lov/1999-03-26-17',
    pbl: 'lov/2008-06-27-71',
    odelsl: 'lov/1974-06-28-58',
    konsl: 'lov/2003-11-28-98',
    tfl: 'lov/1996-12-20-106',
    grl: 'lov/1814-05-17',
    // Forretningsjus, Kontrakt & Selskap
    avtl: 'lov/1918-05-31-4',
    kjl: 'lov/1988-05-13-27',
    fkjl: 'lov/2002-06-21-34',
    hvtjl: 'lov/1989-06-16-63',
    gbl: 'lov/1939-02-17-1',
    pantel: 'lov/1980-02-08-2',
    deknl: 'lov/1984-06-08-59',
    asl: 'lov/1997-06-13-44',
    asal: 'lov/1997-06-13-45',
    sel: 'lov/1985-06-21-83',
    fal: 'lov/2020-12-18-146',
    vphl: 'lov/2007-06-29-75',
    mfl: 'lov/2009-01-09-2',
    krrl: 'lov/2004-03-05-12',
    skl: 'lov/1969-06-13-26',
    fl: 'lov/1979-05-18-18',
    // Regnskap, Revisjon & Skatt
    rskl: 'lov/1998-07-17-56',
    bfl: 'lov/2004-11-19-73',
    revl: 'lov/2020-11-20-128',
    sktl: 'lov/1999-03-26-14',
    sktfvl: 'lov/2016-05-27-14',
    mval: 'lov/2009-06-19-58',
    hvitvl: 'lov/2018-06-01-23',
    // Arbeidsrett, Offentlig rett, Straff & Prosess
    aml: 'lov/2005-06-17-62',
    fvl: 'lov/1967-02-10',
    offl: 'lov/2006-05-19-16',
    strl: 'lov/2005-05-20-28',
    tvl: 'lov/2005-06-17-90',
    al: 'lov/2019-06-14-21',
    el: 'lov/1991-07-04-47',
    pop: 'lov/2018-06-15-38',
    åvl: 'lov/2018-06-15-40',
  };

  for (const [key, dokId] of Object.entries(expected)) {
    assert.ok(Object.hasOwn(LAW_REGISTRY, key), `Missing law key: ${key}`);
    assert.equal(LAW_REGISTRY[key].dokId, dokId, `Wrong dokId for ${key}`);
    assert.ok(LAW_REGISTRY[key].shortTitle.length > 2);
    assert.ok(LAW_REGISTRY[key].fullTitle.length > 4);
    assert.equal(resolveLawKey(key), key);
    assert.equal(resolveLawKey(LAW_REGISTRY[key].shortTitle), key);
  }
});

test('resolveLawKey is strictly prototype-safe and rejects unknown/malformed keys', () => {
  for (const bad of ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'prototype', '', '   ', null, undefined, 123, 'fiktivloven']) {
    assert.equal(resolveLawKey(bad), null, `Expected null for ${String(bad)}`);
  }
  assert.equal(resolveLawKey('EMGL.'), 'emgl');
  assert.equal(resolveLawKey('  Eiendomsmeglingsloven  '), 'emgl');
  assert.equal(resolveLawKey('Plan- og bygningsloven'), 'pbl');
  assert.equal(resolveLawKey('Åndsverkloven'), 'åvl');
});

// ---------------------------------------------------------------------------
// 2. normalizeSection, parseCitationQuery, extractCitationsFromText
// ---------------------------------------------------------------------------
test('normalizeSection strips §, spaces, trailing dots and validates bounds cleanly', () => {
  assert.equal(normalizeSection('§ 6-7.'), '6-7');
  assert.equal(normalizeSection('  §§ 3-9A  '), '3-9a');
  assert.equal(normalizeSection('36'), '36');
  assert.equal(normalizeSection('2A-1'), '2a-1');
  assert.equal(normalizeSection('38a.'), '38a');

  for (const bad of ['', '§', 'abc', '6-7-8', '6-7 foo', '1234567890123', '../etc', '2ab-1', null, undefined]) {
    assert.equal(normalizeSection(bad), null, `Expected null for ${String(bad)}`);
  }
});

test('parseCitationQuery resolves shorthand, full titles, optional §, and trailing ledd', () => {
  assert.deepEqual(parseCitationQuery('emgl. § 6-7'), { lawKey: 'emgl', section: '6-7' });
  assert.deepEqual(parseCitationQuery('eiendomsmeglingsloven 6-7'), { lawKey: 'emgl', section: '6-7' });
  assert.deepEqual(parseCitationQuery('avhl § 3-9'), { lawKey: 'avhl', section: '3-9' });
  assert.deepEqual(parseCitationQuery('asl 3-4'), { lawKey: 'asl', section: '3-4' });
  assert.deepEqual(parseCitationQuery('avtl. § 36'), { lawKey: 'avtl', section: '36' });
  assert.deepEqual(parseCitationQuery('emgf. § 6-3 (3)'), { lawKey: 'emgf', section: '6-3' });
  assert.deepEqual(parseCitationQuery('avhendingslova § 3-9 første ledd'), { lawKey: 'avhl', section: '3-9' });
  assert.deepEqual(parseCitationQuery('Plan- og bygningsloven § 20-1'), { lawKey: 'pbl', section: '20-1' });
  assert.deepEqual(parseCitationQuery('Skatteloven § 5-1'), { lawKey: 'sktl', section: '5-1' });
  assert.deepEqual(parseCitationQuery('Arbeidsmiljøloven § 15-7'), { lawKey: 'aml', section: '15-7' });

  assert.equal(parseCitationQuery('constructor § 1'), null);
  assert.equal(parseCitationQuery('__proto__ 6-7'), null);
  assert.equal(parseCitationQuery('emgl § invalid'), null);
  assert.equal(parseCitationQuery('emgl'), null);
  assert.equal(parseCitationQuery(''), null);
});

test('extractCitationsFromText finds and dedupes citations across Eiendomsmegling, Forretningsjus, Regnskap/Skatt & Arbeidsrett', () => {
  const eiendomText = 'Vurder meglerens opplysningsplikt etter emgl. § 6-7, budreglene i emgf. § 6-3, mangel etter avhendingslova § 3-9 og duplikat eiendomsmeglingsloven § 6-7.';
  const eiendomCites = extractCitationsFromText(eiendomText, 4);
  assert.deepEqual(
    eiendomCites.map((c) => `${c.lawKey}:${c.section}`),
    ['emgl:6-7', 'emgf:6-3', 'avhl:3-9']
  );

  const mixedText = 'Drøft avtl. § 36, aksjeloven § 3-4, regnskapsloven § 4-1, skatteloven § 5-1 og arbeidsmiljøloven § 15-7.';
  const capped = extractCitationsFromText(mixedText, 4);
  assert.deepEqual(
    capped.map((c) => `${c.lawKey}:${c.section}`),
    ['avtl:36', 'asl:3-4', 'rskl:4-1', 'sktl:5-1']
  );

  const all5 = extractCitationsFromText(mixedText, 6);
  assert.deepEqual(
    all5.map((c) => `${c.lawKey}:${c.section}`),
    ['avtl:36', 'asl:3-4', 'rskl:4-1', 'sktl:5-1', 'aml:15-7']
  );

  // Multi-section §§ list & Norwegian letters
  const multi = extractCitationsFromText('Se emgl. §§ 6-3 og 6-7 samt Åndsverkloven § 2 og merverdiavgiftsloven § 3-1.', 5);
  assert.deepEqual(
    multi.map((c) => `${c.lawKey}:${c.section}`),
    ['emgl:6-3', 'emgl:6-7', 'åvl:2', 'mval:3-1']
  );

  // Unknown laws / prototype keys are never extracted
  assert.deepEqual(extractCitationsFromText('Se constructor § 1 og fiktivloven § 9-9.'), []);
});

// ---------------------------------------------------------------------------
// 3. extractParagraphFromLovdataHtml
// ---------------------------------------------------------------------------
test('extractParagraphFromLovdataHtml parses real Lovdata HTML, strips footnotes/share links, decodes entities & caps at 3500 chars', () => {
  const res = extractParagraphFromLovdataHtml(REAL_EMGL_6_7_HTML, '6-7');
  assert.equal(res.found, true);
  assert.equal(res.section, '6-7');
  assert.equal(res.heading, '§ 6-7. Oppdragstakerens undersøkelses- og opplysningsplikt');
  assert.equal(res.paragraphs.length, 4);
  assert.ok(res.paragraphs[0].startsWith('(1) Oppdragstakeren skal sørge for at kjøperen før handel sluttes'));
  assert.ok(res.paragraphs[1].startsWith('(2) Oppdragstakeren plikter før handel sluttes'));
  assert.equal(res.paragraphs[2], '1. eiendommens registerbetegnelse og adresse,');
  assert.equal(res.paragraphs[3], '2. eierforhold & tinglyste forpliktelser,');

  const joined = `${res.heading}\n${res.paragraphs.join('\n')}`;
  assert.equal(joined.includes('Del paragraf'), false, 'Share link chrome must be stripped');
  assert.equal(joined.includes('Endret ved lov'), false, 'Amendment footnotes must be stripped');

  // Classic <p> layout + id="PARAGRAF_36" without data-id
  const avtl = extractParagraphFromLovdataHtml(REAL_AVTL_36_HTML, '§ 36.');
  assert.equal(avtl.found, true);
  assert.equal(avtl.heading, '§ 36.');
  assert.equal(avtl.paragraphs.length, 2);
  assert.ok(avtl.paragraphs[0].includes('virke urimelig'));

  // Missing section
  assert.deepEqual(extractParagraphFromLovdataHtml(REAL_EMGL_6_7_HTML, '99-9'), { found: false });

  // Safe 3500-char cap on huge paragraphs
  const hugeHtml = `<div data-id="PARAGRAF_1-1"><h3 class="paragrafHeader">§ 1-1. Stor paragraf</h3>${
    Array.from({ length: 30 }, (_, i) => `<p class="avsnitt">(${i + 1}) ${'Lovtekst om fast eiendom og megleroppdrag. '.repeat(8)}</p>`).join('')
  }</div>`;
  const capped = extractParagraphFromLovdataHtml(hugeHtml, '1-1');
  assert.equal(capped.found, true);
  assert.equal(capped.truncated, true);
  assert.ok(capped.paragraphs.join('\n').length <= 3500, 'Total extracted paragraph text must not exceed 3500 chars');
});

// ---------------------------------------------------------------------------
// 4. handlePublicLovdata via worker.fetch + Edge Cache + Degraded Handling
// ---------------------------------------------------------------------------
test('GET /lovdata/laws filters by q/category, sets 24h Cache-Control, and enforces CORS & method', async () => {
  const env = makeEnv();

  // Forbidden origin rejected with 403
  const badOrigin = await worker.fetch(new Request(`${WORKER_URL}/lovdata/laws`, {
    method: 'GET',
    headers: { Origin: 'https://evil.example' },
  }), env);
  assert.equal(badOrigin.status, 403);

  // Full list
  const allRes = await worker.fetch(new Request(`${WORKER_URL}/lovdata/laws`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(allRes.status, 200);
  assert.equal(allRes.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
  assert.equal(allRes.headers.get('Cache-Control'), 'public, max-age=86400');
  const allBody = await allRes.json();
  assert.equal(allBody.ok, true);
  assert.equal(allBody.source, 'Lovdata (NLOD 2.0)');
  assert.ok(allBody.laws.length >= 45);

  // Filter by category and query
  const filteredRes = await worker.fetch(new Request(`${WORKER_URL}/lovdata/laws?category=eiendom&q=megling`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(filteredRes.status, 200);
  const filteredBody = await filteredRes.json();
  assert.deepEqual(filteredBody.laws.map((l) => l.key).sort(), ['emgf', 'emgl']);

  // Method enforcement
  const postRes = await worker.fetch(new Request(`${WORKER_URL}/lovdata/laws`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  }), env);
  assert.equal(postRes.status, 405);
});

test('GET /lovdata/section validates params (400), fetches NL/SF paths, caches neutrally without CORS leakage, and never caches degraded/missing', async () => {
  const mockCache = makeMockCache();
  const fetched = [];
  const origFetch = globalThis.fetch;
  const origCaches = globalThis.caches;

  try {
    globalThis.caches = { default: mockCache };
    globalThis.fetch = async (url, init) => {
      const s = String(url);
      fetched.push({ url: s, ua: init?.headers?.['User-Agent'] || '' });
      if (s.includes('/dokument/NL/lov/2007-06-29-73')) {
        return new Response(REAL_EMGL_6_7_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      if (s.includes('/dokument/SF/forskrift/2007-11-23-1318')) {
        return new Response(REAL_EMGF_6_3_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      if (s.includes('/dokument/NL/lov/1992-07-03-93')) {
        throw new Error('simulated Lovdata timeout');
      }
      return new Response('<html><body></body></html>', { status: 200 });
    };

    const env = makeEnv();

    // 1) Invalid params & prototype keys return 400 with zero upstream fetches
    for (const qs of ['', '?law=constructor&sec=1', '?law=__proto__&sec=6-7', '?law=emgl&sec=invalid', '?q=unknown+1-1']) {
      const r = await worker.fetch(new Request(`${WORKER_URL}/lovdata/section${qs}`, {
        method: 'GET',
        headers: { Origin: ALLOWED_ORIGIN },
      }), env);
      assert.equal(r.status, 400, `Expected 400 for ${qs}`);
    }
    assert.equal(fetched.length, 0);

    // 2) Cold fetch for emgl § 6-7 via Origin A -> warms canonical Edge Cache key
    const res1 = await worker.fetch(new Request(`${WORKER_URL}/lovdata/section?law=emgl&sec=6-7`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
    assert.equal(res1.headers.get('Vary'), 'Origin');
    assert.equal(res1.headers.get('Cache-Control'), 'public, max-age=86400');
    const body1 = await res1.json();
    assert.equal(body1.ok, true);
    assert.equal(body1.lawKey, 'emgl');
    assert.equal(body1.section, '6-7');
    assert.equal(body1.officialUrl, 'https://lovdata.no/lov/2007-06-29-73/§6-7');
    assert.equal(body1.source, 'Lovdata (NLOD 2.0)');
    assert.equal(fetched.length, 1);
    assert.equal(fetched[0].ua, 'StudyOS/1.0 (+https://studyos.no)');

    // Inspect cached Response: MUST be under canonical internal key and contain ZERO CORS headers
    const expectedCacheKey = buildLovdataCacheKey('emgl', '6-7').url;
    assert.equal(expectedCacheKey, 'https://studyos.internal/lovdata/v1/emgl/6-7');
    assert.ok(mockCache.savedKeys.includes(expectedCacheKey));
    const cachedRawRes = mockCache.savedResponses.get(expectedCacheKey);
    assert.equal(cachedRawRes.headers.get('Access-Control-Allow-Origin'), null, 'Cached response must NOT store ACAO');
    assert.equal(cachedRawRes.headers.get('Vary'), null, 'Cached response must NOT store Vary');
    assert.equal(cachedRawRes.headers.get('Cache-Control'), 'public, max-age=86400');

    // 3) Warm hit from ALT_ORIGIN using ?q= syntax -> zero upstream fetches, reflects ALT_ORIGIN cleanly
    const res2 = await worker.fetch(new Request(`${WORKER_URL}/lovdata/section?q=${encodeURIComponent('emgl. § 6-7')}`, {
      method: 'GET',
      headers: { Origin: ALT_ORIGIN },
    }), env);
    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get('Access-Control-Allow-Origin'), ALT_ORIGIN);
    assert.equal(res2.headers.get('Vary'), 'Origin');
    assert.equal(res2.headers.get('Cache-Control'), 'public, max-age=86400');
    const body2 = await res2.json();
    assert.equal(body2.ok, true);
    assert.equal(body2.heading, body1.heading);
    assert.equal(fetched.length, 1, 'Cache hit must not call upstream fetch');

    // 4) Forskrift (SF/forskrift/...) lookup works cleanly
    const sfRes = await worker.fetch(new Request(`${WORKER_URL}/lovdata/section?law=emgf&sec=6-3`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(sfRes.status, 200);
    const sfBody = await sfRes.json();
    assert.equal(sfBody.ok, true);
    assert.equal(sfBody.officialUrl, 'https://lovdata.no/forskrift/2007-11-23-1318/§6-3');
    assert.ok(fetched.some((f) => f.url.includes('/dokument/SF/forskrift/2007-11-23-1318')));

    // 5) Degraded network failure returns ok:false, degraded:true, Cache-Control: no-store, NEVER cached
    const savedBeforeFail = mockCache.savedKeys.length;
    const degRes = await worker.fetch(new Request(`${WORKER_URL}/lovdata/section?law=avhl&sec=3-9`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(degRes.status, 200);
    assert.equal(degRes.headers.get('Cache-Control'), 'no-store');
    const degBody = await degRes.json();
    assert.equal(degBody.ok, false);
    assert.equal(degBody.degraded, true);
    assert.equal(degBody.officialUrl, 'https://lovdata.no/lov/1992-07-03-93/§3-9');
    assert.equal(mockCache.savedKeys.length, savedBeforeFail, 'Degraded responses must NEVER be cached');

    // 6) Non-existent section returns ok:false, degraded:false, Cache-Control: no-store, NEVER cached
    const missRes = await worker.fetch(new Request(`${WORKER_URL}/lovdata/section?law=emgl&sec=99-9`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(missRes.status, 200);
    assert.equal(missRes.headers.get('Cache-Control'), 'no-store');
    const missBody = await missRes.json();
    assert.equal(missBody.ok, false);
    assert.equal(missBody.degraded, false);
    assert.equal(mockCache.savedKeys.length, savedBeforeFail, 'Not-found responses must NEVER be cached');
  } finally {
    globalThis.fetch = origFetch;
    if (origCaches === undefined) delete globalThis.caches;
    else globalThis.caches = origCaches;
  }
});

// ---------------------------------------------------------------------------
// 5. detectStudyDiscipline & Discipline-Aware Adamlite System Instructions
// ---------------------------------------------------------------------------
test('detectStudyDiscipline accurately identifies all 9 disciplines and guards against prototype keys', () => {
  assert.equal(detectStudyDiscipline({ code: 'EIM 2101', course: 'Eiendomsmegling i praksis' }), 'eiendomsmegling');
  assert.equal(detectStudyDiscipline({ code: 'EMS3670', course: 'Eiendomsutvikling' }), 'eiendomsmegling');
  assert.equal(detectStudyDiscipline({ code: 'EMS 3416', course: 'Eiendomsrett' }), 'eiendomsmegling');
  assert.equal(detectStudyDiscipline({ prompt: 'Forklar meglerens opplysningsplikt i emgl. § 6-7' }), 'eiendomsmegling');
  assert.equal(detectStudyDiscipline({ code: 'JUS 1111', course: 'Forretningsjus' }), 'law');
  assert.equal(detectStudyDiscipline({ prompt: 'Kan avtalen lempes etter avtl. § 36?' }), 'law');
  assert.equal(detectStudyDiscipline({ code: 'BØK 3421', course: 'Finansregnskap' }), 'accounting');
  assert.equal(detectStudyDiscipline({ prompt: 'Før bilag i debet og kredit etter IFRS' }), 'accounting');
  assert.equal(detectStudyDiscipline({ code: 'FIN 3504', course: 'Corporate Finance' }), 'finance');
  assert.equal(detectStudyDiscipline({ prompt: 'Calculate WACC and CAPM beta for this DCF' }), 'finance');
  assert.equal(detectStudyDiscipline({ code: 'EBA 1181', course: 'Matematikk for økonomer' }), 'math');
  assert.equal(detectStudyDiscipline({ code: 'INF 1000', course: 'Python Programming' }), 'coding');
  assert.equal(detectStudyDiscipline({ code: 'MRK 1101', course: 'Markedsføringsledelse' }), 'marketing');
  assert.equal(detectStudyDiscipline({ code: 'SØK 1101', course: 'Mikroøkonomi' }), 'econ');
  assert.equal(detectStudyDiscipline({ prompt: 'How should I plan my week?' }), 'general');

  // Prototype keys in discipline field never pollute or crash
  assert.equal(detectStudyDiscipline({ discipline: 'constructor', prompt: 'Hello' }), 'general');
  assert.equal(detectStudyDiscipline({ discipline: '__proto__', code: 'JUS 2111' }), 'law');
});

test('buildSystemInstruction adapts cleanly for eiendomsmegling, law, accounting, finance & math', () => {
  const eiendomSys = buildSystemInstruction('solution', 'minimal', '', false, false, 'eiendomsmegling');
  assert.match(eiendomSys, /Norwegian Juridisk Metode/);
  assert.match(eiendomSys, /Rettslig problemstilling/);
  assert.match(eiendomSys, /Lovhjemmel/);
  assert.match(eiendomSys, /Konkret subsumsjon mot faktum/);
  assert.match(eiendomSys, /emgl\. § 6-7/);
  assert.match(eiendomSys, /NEVER fabricate or guess statutory wording/);

  const lawSys = buildSystemInstruction('concept', 'minimal', '', false, false, 'law');
  assert.match(lawSys, /Norwegian Juridisk Metode/);
  assert.match(lawSys, /avtl\. § 36/);
  assert.match(lawSys, /Verified Lovdata Statutory Text/);

  const accSys = buildSystemInstruction('chat', 'minimal', '', false, false, 'accounting');
  assert.match(accSys, /NGAAP/);
  assert.match(accSys, /IFRS/);
  assert.match(accSys, /debet = kredit/i);
  assert.match(accSys, /Regnskapsloven/);

  const finSys = buildSystemInstruction('chat', 'minimal', '', false, false, 'finance');
  assert.match(finSys, /DCF/);
  assert.match(finSys, /WACC/);
  assert.match(finSys, /Black-Scholes/);
  assert.match(finSys, /Excel/);

  const mathSys = buildSystemInstruction('solution', 'minimal', '', false, false, 'math');
  assert.match(mathSys, /\$...\$/);
  assert.match(mathSys, /MATHEMATICS/i);
});

// ---------------------------------------------------------------------------
// 6. Live Lovdata Grounding inside POST /ai/tutor & Law-Aware POST /ai/generate-set
// ---------------------------------------------------------------------------
test('POST /ai/tutor auto-fetches Lovdata citations and injects Verified Lovdata Statutory Text into system prompt', async () => {
  let capturedMessages = null;
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      if (String(url).includes('/dokument/NL/lov/2007-06-29-73')) {
        return new Response(REAL_EMGL_6_7_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      return new Response('', { status: 404 });
    };

    const reply = (data, status = 200) => Response.json(data, { status });
    const db = makeEnv().DB;
    const res = await handleAi({
      request: new Request(`${WORKER_URL}/ai/tutor`, { method: 'POST' }),
      path: '/ai/tutor',
      db,
      env: {
        AI: {
          async run(_model, opts) {
            capturedMessages = opts.messages;
            return { response: '1. Problemstilling: Har megler brutt emgl. § 6-7...' };
          },
        },
      },
      me: { id: '11111111-2222-4333-8444-555555555555', school: 'BI Oslo', major: 'Eiendomsmegling' },
      isAdmin: false,
      now: Date.now(),
      data: {
        action: 'solution',
        discipline: 'eiendomsmegling',
        message: 'Har megleren brutt undersøkelsesplikten etter emgl. § 6-7?',
        statutes: 'Tilleggsnotat: sjekk også avhl. § 3-7.',
      },
      reply,
      corsHeaders: {},
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.reply.includes('emgl. § 6-7'));
    assert.ok(Array.isArray(capturedMessages) && capturedMessages.length >= 2);
    const sysText = capturedMessages[0].content;
    assert.match(sysText, /Norwegian Juridisk Metode/);
    assert.match(sysText, /## Verified Lovdata Statutory Text \(NLOD 2\.0\)/);
    assert.match(sysText, /Oppdragstakerens undersøkelses- og opplysningsplikt/);
    assert.match(sysText, /Tilleggsnotat: sjekk også avhl\. § 3-7\./);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('POST /ai/tutor deduplicates clientStatutes when liveLovdataBlock already fetched the same section', async () => {
  const capturedSystemPrompts = [];
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      if (String(url).includes('/dokument/NL/lov/2007-06-29-73')) {
        return new Response(REAL_EMGL_6_7_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      return new Response('', { status: 404 });
    };

    const reply = (data, status = 200) => Response.json(data, { status });
    const db = makeEnv().DB;
    const env = {
      AI: {
        async run(_model, opts) {
          capturedSystemPrompts.push(opts.messages[0].content);
          return { response: 'Drøftelse av emgl. § 6-7.' };
        },
      },
    };
    const me = { id: '33333333-2222-4333-8444-555555555555', school: 'BI Oslo', major: 'Eiendomsmegling' };

    const duplicatePlusExtra = [
      '### Eiendomsmeglingsloven § 6-7 — § 6-7. Oppdragstakerens undersøkelses- og opplysningsplikt',
      '(1) Oppdragstakeren skal sørge for at kjøperen før handel sluttes skriftlig og tydelig får opplysninger denne har grunn til å regne med å få og som kan få betydning for avtalen.',
      'Source: https://lovdata.no/lov/2007-06-29-73/§6-7',
      '',
      '### Avhendingslova § 3-9 — § 3-9. Eigedom seld «som han er»',
      '(1) Endå om eigedomen er seld «som han er» eller med liknande allment atterhald, har eigedomen likevel mangel der dette følgjer av §§ 3-7 eller 3-8.',
      'Source: https://lovdata.no/lov/1992-07-03-93/§3-9',
    ].join('\n');

    const res1 = await handleAi({
      request: new Request(`${WORKER_URL}/ai/tutor`, { method: 'POST' }),
      path: '/ai/tutor',
      db,
      env,
      me,
      isAdmin: false,
      now: Date.now(),
      data: {
        action: 'solution',
        discipline: 'eiendomsmegling',
        message: 'Har megleren brutt undersøkelsesplikten etter emgl. § 6-7?',
        statutes: duplicatePlusExtra,
      },
      reply,
      corsHeaders: {},
    });
    assert.equal(res1.status, 200);
    const sys1 = capturedSystemPrompts[0];
    const emglHits1 = sys1.match(/Oppdragstakeren skal sørge for at kjøperen før handel sluttes/g) || [];
    assert.equal(emglHits1.length, 1, 'Already-fetched emgl § 6-7 statutory text must not be duplicated');
    const emglHeadingHits1 = sys1.match(/Oppdragstakerens undersøkelses- og opplysningsplikt/g) || [];
    assert.equal(emglHeadingHits1.length, 1, 'Already-fetched emgl § 6-7 heading must appear only once');
    assert.match(sys1, /Avhendingslova § 3-9/, 'Distinct client-supplied statute not covered by liveLovdataBlock must be kept');

    // Structured array clientStatutes repeating the same section must also be deduplicated
    const res2 = await handleAi({
      request: new Request(`${WORKER_URL}/ai/tutor`, { method: 'POST' }),
      path: '/ai/tutor',
      db,
      env,
      me,
      isAdmin: false,
      now: Date.now() + 1000,
      data: {
        action: 'concept',
        code: 'EMS3670',
        course: 'Eiendomsutvikling',
        message: 'Forklar emgl. § 6-7.',
        statutes: [
          {
            lawKey: 'emgl',
            shortTitle: 'Eiendomsmeglingsloven',
            section: '6-7',
            heading: '§ 6-7. Oppdragstakerens undersøkelses- og opplysningsplikt',
            paragraphs: [
              '(1) Oppdragstakeren skal sørge for at kjøperen før handel sluttes skriftlig og tydelig får opplysninger denne har grunn til å regne med å få og som kan få betydning for avtalen.',
            ],
          },
        ],
      },
      reply,
      corsHeaders: {},
    });
    assert.equal(res2.status, 200);
    const sys2 = capturedSystemPrompts[1];
    const emglHits2 = sys2.match(/Oppdragstakeren skal sørge for at kjøperen før handel sluttes/g) || [];
    assert.equal(emglHits2.length, 1, 'Structured array clientStatutes for emgl § 6-7 must not duplicate liveLovdataBlock');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('POST /ai/generate-set generates Norwegian praktikum + Juridisk Metode prompt for Law/Eiendomsmegling', async () => {
  let capturedSys = '';
  const reply = (data, status = 200) => Response.json(data, { status });
  const db = makeEnv().DB;
  const res = await handleAi({
    request: new Request(`${WORKER_URL}/ai/generate-set`, { method: 'POST' }),
    path: '/ai/generate-set',
    db,
    env: {
      AI: {
        async run(_model, opts) {
          capturedSys = opts.messages[0].content;
          return {
            response: JSON.stringify({
              title: 'Eiendomsmeglingsjus — Praktikum',
              questions: [
                {
                  title: 'Opplysningsplikt ved boligsalg',
                  kind: 'written',
                  difficulty: 2,
                  topic: 'Opplysningsplikt',
                  promptMarkdown: 'Peder Ås selger bolig via megler som glemmer å opplyse om tinglyst veirett...',
                  hint: 'Start med emgl. § 6-7 (1) og (2) nr. 3.',
                  solutionMarkdown: '1. Problemstilling -> 2. Lovhjemmel: emgl. § 6-7 -> 3. Vilkår -> 4. Subsumsjon -> 5. Konklusjon.',
                },
              ],
            }),
          };
        },
      },
    },
    me: { id: '22222222-2222-4333-8444-555555555555', school: 'BI Oslo', major: 'Eiendomsmegling' },
    isAdmin: false,
    now: Date.now(),
    data: {
      courseCode: 'EIM 2101',
      courseTitle: 'Eiendomsmeglingsjus',
      topics: ['God meglerskikk', 'Opplysningsplikt', 'Budgivning'],
      count: 4,
    },
    reply,
    corsHeaders: {},
  });
  assert.equal(res.status, 200);
  assert.match(capturedSys, /praktikum/i);
  assert.match(capturedSys, /Juridisk Metode/);
  assert.match(capturedSys, /emgl\. § 6-7/);
});

// ---------------------------------------------------------------------------
// 7. Reference Sheets & Synthetic Question Prompts for Law / Skatt / Revisjon
// ---------------------------------------------------------------------------
test('reference_sheets prompts tailor for Law/Eiendomsmegling/Skatterett/Revisjon without forcing KaTeX formulas', () => {
  const lawSheet = buildReferenceSheetSystemPrompt({
    code: 'JUS 2111',
    title: 'Forretningsjus og Eiendomsmegling',
    topics: ['Avtalerett', 'Eiendomsmeglingsloven', 'Mangler etter avhendingslova'],
    language: 'nb',
  });
  assert.match(lawSheet, /Do NOT force KaTeX math formulas/);
  assert.match(lawSheet, /emgl\. § 6-7/);
  assert.match(lawSheet, /Vilkår-sjekkliste/);
  assert.match(lawSheet, /Høyesterettspraksis/);
  assert.match(lawSheet, /praktikum/i);

  const taxSheet = buildReferenceSheetSystemPrompt({
    code: 'SKAT 3100',
    title: 'Skatterett og Revisjon',
    topics: ['Skatteloven', 'Revisorloven'],
    language: 'nb',
  });
  assert.match(taxSheet, /Do NOT force KaTeX math formulas/);
  assert.match(taxSheet, /Vilkår-sjekkliste/);

  const lawSynth = buildSyntheticQuestionsSystemPrompt({
    code: 'JUS 1111',
    title: 'Forretningsjus',
    language: 'nb',
    sourceSummary: 'Avtaleloven § 36, aksjeloven § 3-4, praktikum',
  });
  assert.match(lawSynth, /Norwegian Juridisk Metode/);
  assert.match(lawSynth, /praktikum/i);
  assert.match(lawSynth, /NEVER force KaTeX math formulas/);

  // Quantitative courses retain KaTeX formula prompts
  const mathSheet = buildReferenceSheetSystemPrompt({
    code: 'EBA 1181',
    title: 'Matematikk for økonomer',
    topics: ['Derivasjon', 'Optimering'],
    language: 'nb',
  });
  assert.match(mathSheet, /KaTeX math/);
  assert.match(mathSheet, /Hurtigoversikt: Formler & begreper/);
});
