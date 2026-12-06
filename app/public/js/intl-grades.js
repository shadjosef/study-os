'use strict';

(() => {
  const INDEX_URL = './data/grades/index.json';
  const SHARD_BASE = './data/grades/';
  const PAGE_SIZE = 48;

  const SUBJECT_LABELS = {
    all: { nb: 'Alle fagområder', en: 'All subjects' },
    econ: { nb: 'Økonomi & Finans', en: 'Economics & Finance' },
    tech: { nb: 'IT, Data & AI', en: 'IT, Data & AI' },
    math: { nb: 'Matte & Statistikk', en: 'Math & Statistics' },
    mgmt: { nb: 'Ledelse & Markedsføring', en: 'Management & Marketing' },
    law: { nb: 'Juss & Rett', en: 'Law & Legal' },
    psych: { nb: 'Psykologi & Ped', en: 'Psychology & Education' },
    eng: { nb: 'Ingeniør & Realfag', en: 'Engineering & Sciences' },
    soc: { nb: 'Samfunn, Språk & Kultur', en: 'Society, Language & Culture' },
  };

  const PARTNERS = ['all', 'BI Oslo', 'UiA', 'NHH', 'UiO', 'NTNU', 'UiB'];

  const SHARD_GUIDE_LINKS = {
    no: './grades/no/index.html',
    'ca-ubc': './grades/ca/ubc.html',
    'us-uiuc': './grades/us/uiuc.html',
    'us-utexas': './grades/us/utexas.html',
    'us-purdue': './grades/us/purdue.html',
    'us-ucsb': './grades/us/ucsb.html',
    'us-umd': './grades/us/umd.html',
    'uk-programs': './grades/uk/index.html',
    'dk-programs': './grades/dk/index.html',
    'de-programs': './grades/de/index.html',
    'nl-programs': './grades/nl/index.html',
    'au-programs': './grades/au/index.html',
  };

  let mode = 'norway'; // 'norway' | 'intl' | 'compare'
  /** @type {any} */
  let manifest = null;
  /** @type {Promise<any> | null} */
  let manifestPromise = null;
  /** @type {Map<string, any>} */
  const shardCache = new Map();
  /** @type {Map<string, Promise<any>>} */
  const shardInflight = new Map();

  // International Explorer filter state
  let selectedCountry = 'all';
  let selectedShard = 'all';
  let selectedPartner = 'all';
  let selectedSubject = 'all';
  let summerOnly = false;
  let coursesOnly = false;
  let baselineMode = 'bi'; // 'bi' | 'no'
  let sortBy = 'ev_desc';
  let query = '';
  let shownLimit = PAGE_SIZE;

  // Country & Uni Comparator state
  let compareShards = ['no', 'us-uiuc', 'ca-ubc', 'uk-programs'];

  const isEn = () => (window.StudyI18n?.getLang?.() === 'en');
  const t = (nb, en) => (isEn() ? en : nb);

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const fmtInt = (n) => Number(n || 0).toLocaleString(isEn() ? 'en-US' : 'nb-NO');

  const GRADE_BANDS = [
    { key: 'A', cls: 'intl-seg-a' },
    { key: 'B', cls: 'intl-seg-b' },
    { key: 'C', cls: 'intl-seg-c' },
    { key: 'D', cls: 'intl-seg-d' },
    { key: 'E', cls: 'intl-seg-e' },
    { key: 'F', cls: 'intl-seg-f' },
  ];

  function getScalesApi() {
    return /** @type {any} */ (window).StudyGradeScales || null;
  }

  function gradeBadgeClass(letter) {
    const g = String(letter || '').trim().toUpperCase();
    if (['A', 'B', 'C', 'D', 'E', 'F'].includes(g)) return `grade-${g.toLowerCase()}`;
    return 'grade-c';
  }

  function safeExternalUrl(raw) {
    const s = String(raw || '').trim();
    if (s.startsWith('https://') || s.startsWith('http://')) return s;
    return '';
  }

  function getBaseline() {
    const noEntry = (manifest?.shards || []).find((s) => s.shardId === 'no');
    if (baselineMode === 'bi' && (manifest?.baselines?.biOslo || noEntry?.outcomes?.biOsloEctsAvg)) {
      const b = manifest?.baselines?.biOslo;
      return {
        label: t('BI Oslo-snitt (HK-dir DBH)', 'BI Oslo avg (HK-dir DBH)'),
        ectsNormalizedAvg: Number(b?.ectsNormalizedAvg ?? noEntry?.outcomes?.biOsloEctsAvg ?? 2.83),
        topBandPct: Number(b?.topBandPct ?? noEntry?.outcomes?.biOsloTopBandPct ?? 15.2),
        failPct: Number(b?.failPct ?? noEntry?.outcomes?.biOsloFailPct ?? 11.6),
      };
    }
    if (baselineMode === 'uia' && (manifest?.baselines?.uia || noEntry?.outcomes?.uiaEctsAvg)) {
      const u = manifest?.baselines?.uia;
      return {
        label: t('UiA-snitt (HK-dir DBH)', 'UiA avg (HK-dir DBH)'),
        ectsNormalizedAvg: Number(u?.ectsNormalizedAvg ?? noEntry?.outcomes?.uiaEctsAvg ?? 2.95),
        topBandPct: Number(u?.topBandPct ?? noEntry?.outcomes?.uiaTopBandPct ?? 14.0),
        failPct: Number(u?.failPct ?? noEntry?.outcomes?.uiaFailPct ?? 10.0),
      };
    }
    const sum = noEntry?.summary;
    return {
      label: t('Norge-snitt (HK-dir DBH)', 'Norway avg (HK-dir DBH)'),
      ectsNormalizedAvg: Number(sum?.ectsNormalizedAvg ?? 2.91),
      topBandPct: Number(sum?.topBandPct ?? 14.1),
      failPct: Number(sum?.failPct ?? 10.0),
    };
  }

  async function ensureManifest() {
    if (manifest) return manifest;
    if (!manifestPromise) {
      manifestPromise = fetch(INDEX_URL, { credentials: 'same-origin' })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((data) => {
          manifest = data;
          return data;
        })
        .catch((err) => {
          manifestPromise = null;
          throw err;
        });
    }
    return manifestPromise;
  }

  async function ensureShard(shardId) {
    if (shardCache.has(shardId)) return shardCache.get(shardId);
    if (shardInflight.has(shardId)) return shardInflight.get(shardId);
    const p = fetch(`${SHARD_BASE}${encodeURIComponent(shardId)}.json`, { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        shardCache.set(shardId, data);
        shardInflight.delete(shardId);
        return data;
      })
      .catch((err) => {
        shardInflight.delete(shardId);
        throw err;
      });
    shardInflight.set(shardId, p);
    return p;
  }

  function getActiveShardIdsToLoad() {
    if (!manifest || !Array.isArray(manifest.shards)) return [];
    const nonNo = manifest.shards.filter((s) => s.shardId !== 'no');
    if (selectedShard !== 'all') {
      const hit = manifest.shards.find((s) => s.shardId === selectedShard);
      return hit ? [hit.shardId] : [];
    }
    let list = selectedCountry === 'NO'
      ? manifest.shards.filter((s) => s.country === 'NO')
      : selectedCountry !== 'all'
      ? manifest.shards.filter((s) => s.country === selectedCountry)
      : nonNo;
    if (selectedPartner !== 'all') {
      list = list.filter((s) => Array.isArray(s.exchangePartnerOf) && s.exchangePartnerOf.includes(selectedPartner));
    }
    return list.map((s) => s.shardId);
  }

  function syncUrlState() {
    try {
      const url = new URL(window.location.href);
      if (mode === 'norway') {
        url.searchParams.delete('mode');
        url.searchParams.delete('country');
        url.searchParams.delete('shard');
        url.searchParams.delete('partner');
        url.searchParams.delete('summer');
        url.searchParams.delete('compare');
      } else if (mode === 'intl') {
        url.searchParams.set('mode', 'intl');
        if (selectedCountry !== 'all') url.searchParams.set('country', selectedCountry);
        else url.searchParams.delete('country');
        if (selectedShard !== 'all') url.searchParams.set('shard', selectedShard);
        else url.searchParams.delete('shard');
        if (selectedPartner !== 'all') url.searchParams.set('partner', selectedPartner);
        else url.searchParams.delete('partner');
        if (summerOnly) url.searchParams.set('summer', '1');
        else url.searchParams.delete('summer');
        url.searchParams.delete('compare');
      } else if (mode === 'compare') {
        url.searchParams.set('mode', 'compare');
        if (compareShards.length) url.searchParams.set('compare', compareShards.join(','));
        url.searchParams.delete('country');
        url.searchParams.delete('shard');
        url.searchParams.delete('partner');
        url.searchParams.delete('summer');
      }
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore history errors in restricted contexts
    }
  }

  function setMode(nextMode, opts = {}) {
    if (!['norway', 'intl', 'compare'].includes(nextMode)) nextMode = 'norway';
    mode = nextMode;

    const noControls = document.getElementById('eb-norway-controls') || document.querySelector('section.eb-controls');
    const noList = document.getElementById('eb-list');
    const noMoreWrap = document.getElementById('eb-load-more')?.parentElement;
    const intlWrap = document.getElementById('intl-explorer-panel');
    const cmpWrap = document.getElementById('intl-comparator-panel');

    const isNo = mode === 'norway';
    if (noControls) /** @type {HTMLElement} */ (noControls).hidden = !isNo;
    if (noList) noList.hidden = !isNo;
    if (noMoreWrap) noMoreWrap.hidden = !isNo;
    if (intlWrap) intlWrap.hidden = mode !== 'intl';
    if (cmpWrap) cmpWrap.hidden = mode !== 'compare';

    document.querySelectorAll('.intl-mode-btn[data-intl-mode]').forEach((btn) => {
      const active = btn.getAttribute('data-intl-mode') === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    if (!opts.skipUrl) syncUrlState();

    if (mode === 'intl') {
      void renderIntlView();
    } else if (mode === 'compare') {
      void renderCompareView();
    }
  }

  function renderStackedBarHtml(pcts) {
    const vals = Array.isArray(pcts) && pcts.length === 6 ? pcts : [0, 0, 0, 0, 0, 0];
    const segs = vals.map((pct, i) => {
      const p = Math.max(0, Number(pct) || 0);
      if (p < 0.4) return '';
      const b = GRADE_BANDS[i];
      return `<div class="${b.cls}" style="width:${p.toFixed(1)}%" title="${b.key}: ${p.toFixed(1)}%"></div>`;
    }).join('');
    return `<div class="intl-stacked-bar" aria-label="${esc(t('Normalisert A–F karakterfordeling', 'Normalized A–F grade distribution'))}">${segs}</div>`;
  }

  function distToPcts(dist) {
    if (!Array.isArray(dist) || dist.length !== 6) return [0, 0, 0, 0, 0, 0];
    const sum = dist.reduce((a, b) => a + Number(b || 0), 0);
    if (sum <= 0) return [0, 0, 0, 0, 0, 0];
    return dist.map((v) => Math.round((Number(v || 0) / sum) * 1000) / 10);
  }

  function renderArbitragePill(course, baseline) {
    const api = getScalesApi();
    const delta = api
      ? api.computeArbitrageDelta(course, baseline)
      : {
          topDeltaPp: Math.round((Number(course.topBandPct || 0) - baseline.topBandPct) * 10) / 10,
          ectsDelta: Math.round((Number(course.ectsNormalizedAvg || 0) - baseline.ectsNormalizedAvg) * 100) / 100,
          tier: Number(course.topBandPct || 0) - baseline.topBandPct >= 20 ? 'strong_positive' : 'neutral',
        };
    const cls =
      delta.tier === 'strong_positive'
        ? 'is-strong'
        : delta.tier === 'positive'
        ? 'is-pos'
        : delta.tier === 'strict'
        ? 'is-strict'
        : 'is-neutral';
    const signA = delta.topDeltaPp >= 0 ? '+' : '';
    const signE = delta.ectsDelta >= 0 ? '+' : '';
    const baseTag = baselineMode === 'bi' ? 'BI' : baselineMode === 'uia' ? 'UiA' : 'NO';
    return `<span class="intl-arb-pill ${cls}" title="${esc(t('Karakter-arbitrasje mot norsk/BI/UiA-snitt', 'Grade conversion arbitrage vs Norwegian/BI/UiA baseline'))}">${signA}${delta.topDeltaPp.toFixed(1)} pp A · ${signE}${delta.ectsDelta.toFixed(2)} ECTS vs ${baseTag}</span>`;
  }

  function renderIntlFilters() {
    const countryRow = document.getElementById('intl-country-chips');
    const uniRow = document.getElementById('intl-uni-chips');
    const partnerRow = document.getElementById('intl-partner-chips');
    const subjSelect = /** @type {HTMLSelectElement | null} */ (document.getElementById('intl-subject'));
    if (!manifest || !countryRow || !uniRow || !partnerRow) return;

    const shards = manifest.shards || [];
    const countries = ['all', 'US', 'CA', 'UK', 'DK', 'DE', 'NL', 'AU', 'NO'];
    const cNames = {
      all: t('Alle internasjonale', 'All international'),
      US: 'USA',
      CA: 'Canada',
      UK: t('Storbritannia (UK)', 'United Kingdom (UK)'),
      DK: t('Danmark (DK)', 'Denmark (DK)'),
      DE: t('Tyskland (DE)', 'Germany (DE)'),
      NL: t('Nederland (NL)', 'Netherlands (NL)'),
      AU: 'Australia (AU)',
      NO: t('Norge (Baseline)', 'Norway (Baseline)'),
    };

    countryRow.innerHTML = countries.map((cc) => {
      const active = selectedCountry === cc;
      return `<button type="button" class="intl-chip${active ? ' is-active' : ''}" data-intl-country="${cc}" aria-pressed="${active ? 'true' : 'false'}">${esc(cNames[cc] || cc)}</button>`;
    }).join('');

    const visibleShards = selectedCountry === 'all'
      ? shards.filter((s) => s.shardId !== 'no')
      : shards.filter((s) => s.country === selectedCountry);

    uniRow.innerHTML = [
      `<button type="button" class="intl-chip${selectedShard === 'all' ? ' is-active' : ''}" data-intl-shard="all" aria-pressed="${selectedShard === 'all' ? 'true' : 'false'}">${esc(t('Alle læresteder i valget', 'All universities in filter'))}</button>`,
      ...visibleShards.map((s) => {
        const active = selectedShard === s.shardId;
        const cnt = Number(s.summary?.courseCount || 0);
        const tag = s.granularity === 'benchmark' ? t('referanse', 'benchmark') : `${cnt}`;
        return `<button type="button" class="intl-chip${active ? ' is-active' : ''}" data-intl-shard="${esc(s.shardId)}" aria-pressed="${active ? 'true' : 'false'}">${esc(s.shortName)} <span class="muted">(${esc(tag)})</span></button>`;
      }),
    ].join('');

    partnerRow.innerHTML = PARTNERS.map((p) => {
      const active = selectedPartner === p;
      const lbl = p === 'all' ? t('Alle utvekslingsavtaler', 'All exchange agreements') : `${p} ${t('partner', 'partner')}`;
      return `<button type="button" class="intl-chip${active ? ' is-active' : ''}" data-intl-partner="${esc(p)}" aria-pressed="${active ? 'true' : 'false'}">${esc(lbl)}</button>`;
    }).join('');

    if (subjSelect && subjSelect.options.length <= 1) {
      subjSelect.innerHTML = Object.entries(SUBJECT_LABELS).map(([k, v]) => (
        `<option value="${k}">${esc(isEn() ? v.en : v.nb)}</option>`
      )).join('');
      subjSelect.value = selectedSubject;
    } else if (subjSelect) {
      Array.from(subjSelect.options).forEach((opt) => {
        const meta = SUBJECT_LABELS[opt.value];
        if (meta) opt.textContent = isEn() ? meta.en : meta.nb;
      });
    }
  }

  function renderBaselineStrip(filteredCount, loadedShardsCount) {
    const el = document.getElementById('intl-baseline-strip');
    if (!el || !manifest) return;
    const base = getBaseline();
    el.innerHTML = `
      <div class="intl-baseline-kpis">
        <span><strong>${esc(t('Sammenligningsgrunnlag:', 'Arbitrage baseline:'))}</strong> ${esc(base.label)}</span>
        <span>ECTS: <strong>${base.ectsNormalizedAvg.toFixed(2)}</strong></span>
        <span>${esc(t('A-andel:', 'A-rate:'))} <strong>${base.topBandPct.toFixed(1)}%</strong></span>
        <span>${esc(t('Stryk:', 'Fail:'))} <strong>${base.failPct.toFixed(1)}%</strong></span>
      </div>
      <div class="intl-chip-row">
        <button type="button" class="intl-chip${baselineMode === 'bi' ? ' is-active' : ''}" data-intl-baseline="bi" aria-pressed="${baselineMode === 'bi' ? 'true' : 'false'}">vs BI Oslo</button>
        <button type="button" class="intl-chip${baselineMode === 'uia' ? ' is-active' : ''}" data-intl-baseline="uia" aria-pressed="${baselineMode === 'uia' ? 'true' : 'false'}">vs UiA</button>
        <button type="button" class="intl-chip${baselineMode === 'no' ? ' is-active' : ''}" data-intl-baseline="no" aria-pressed="${baselineMode === 'no' ? 'true' : 'false'}">${esc(t('vs Norge-snitt', 'vs Norway avg'))}</button>
        <span class="muted" style="font-size:12px">${fmtInt(filteredCount)} ${esc(t('emner', 'courses'))} · ${loadedShardsCount} ${esc(t('datakilder lastet', 'shards loaded'))}</span>
      </div>
    `;
  }

  function renderIntlCourseCard(c, baseline) {
    const pcts = distToPcts(c.normDist);
    const isBench = c.granularity === 'benchmark' || c.instId === 'uk-programs' || c.instId === 'dk-programs';
    const candsText = Number(c.candidates || 0) > 0
      ? `${fmtInt(c.candidates)} ${t('studenter', 'students')}`
      : Number(c.sections || 0) > 0
      ? `${fmtInt(c.sections)} ${t('klasser / seksjoner (FOIA %)', 'sections (FOIA %)')}`
      : t('Nasjonal skala-referanse', 'National scale benchmark');

    const guideHref = SHARD_GUIDE_LINKS[c.instId] || './grades/index.html';
    const simHref = `./exchange-gpa-converter.html?from=${encodeURIComponent(c.scale || 'US_4')}&val=${encodeURIComponent(String(c.rawAvg ?? ''))}&code=${encodeURIComponent(c.code || '')}`;
    const extUrl = safeExternalUrl(c.url);
    const partnerPills = (c.exchangePartnerOf || []).slice(0, 3).map((p) => (
      `<span class="intl-partner-pill">${esc(p)}</span>`
    )).join('');

    const subjMeta = SUBJECT_LABELS[c.subjectArea] || SUBJECT_LABELS.soc;
    const subjName = isEn() ? subjMeta.en : subjMeta.nb;

    return `
      <article class="intl-card">
        <div>
          <div class="intl-card-badges">
            <span class="intl-country-tag">${esc(c.country || 'INTL')}</span>
            <span class="eb-code-pill">${esc(c.code)}</span>
            <span class="eb-uni-pill">${esc(c.institution)}</span>
            ${c.summerAvailable ? `<span class="intl-summer-pill">${esc(t('Sommerskole', 'Summer Term'))}</span>` : ''}
            ${isBench ? `<span class="intl-benchmark-pill">${esc(t('Program-/skalareferanse', 'Programme Benchmark'))}</span>` : ''}
            ${partnerPills}
          </div>
          <h2 class="intl-card-title">${esc(c.title)}</h2>
          <p class="intl-card-meta">
            <span>${esc(subjName)}</span>
            <span>·</span>
            <span>${esc(candsText)}</span>
            ${Array.isArray(c.terms) && c.terms.length ? `<span>· ${esc(c.terms.slice(-2).join(', '))}</span>` : ''}
          </p>
          <div style="margin-top:8px">${renderArbitragePill(c, baseline)}</div>
        </div>
        <div class="intl-metrics-col">
          <div class="intl-metric-row">
            <span class="intl-ev-chip">EV ${Number(c.evScore || 0).toFixed(1)}</span>
            <span class="eb-grade-letter eb-grade-badge ${gradeBadgeClass(c.ectsLetter)}" title="${esc(t('Normalisert til norsk ECTS A–F', 'Normalized to Norwegian ECTS A–F'))}">${esc(c.ectsLetter)}</span>
            <span><strong>${esc(c.rawAvgLabel || '')}</strong> <span class="muted">(${Number(c.ectsNormalizedAvg || 0).toFixed(2)}/5)</span></span>
          </div>
          <div class="intl-metric-row">
            <span><strong>${Number(c.topBandPct || 0).toFixed(1)}%</strong> <span class="muted">${esc(t('toppkarakter (A)', 'top band (A)'))}</span></span>
            <span><strong>${Number(c.failPct || 0).toFixed(1)}%</strong> <span class="muted">${esc(t('stryk', 'fail'))}</span></span>
          </div>
          ${renderStackedBarHtml(pcts)}
          <div class="intl-dist-legend">
            <span>A ${pcts[0].toFixed(0)}%</span>
            <span>B ${pcts[1].toFixed(0)}%</span>
            <span>C ${pcts[2].toFixed(0)}%</span>
            <span>D ${pcts[3].toFixed(0)}%</span>
            <span>E ${pcts[4].toFixed(0)}%</span>
            <span>F ${pcts[5].toFixed(0)}%</span>
          </div>
        </div>
        <div class="intl-card-actions">
          <a class="primary-btn" style="font-size:12.5px;padding:7px 11px" href="${esc(simHref)}">${esc(t('Konverter karakter →', 'Simulate grade →'))}</a>
          <a class="ghost-btn" style="font-size:12px;padding:6px 10px" href="${esc(guideHref)}">${esc(t('Universitetsguide', 'Uni guide'))}</a>
          ${extUrl ? `<a class="ghost-btn" style="font-size:12px;padding:6px 10px" href="${esc(extUrl)}" target="_blank" rel="noopener">${esc(t('Kilde ↗', 'Source ↗'))}</a>` : ''}
        </div>
      </article>
    `;
  }

  async function renderIntlView() {
    const listEl = document.getElementById('intl-list');
    const moreBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('intl-load-more'));
    if (!listEl) return;

    listEl.innerHTML = `<div class="panel seo-card"><p class="muted" style="margin:0">${esc(t('Laster internasjonale karakterdata (lazy shard)…', 'Loading international grade shards lazily…'))}</p></div>`;

    try {
      await ensureManifest();
    } catch (err) {
      listEl.innerHTML = `<div class="panel seo-card"><p class="muted" style="margin:0">${esc(t('Kunne ikke laste internasjonalt karakterregister.', 'Could not load international grade index.'))}</p></div>`;
      return;
    }

    renderIntlFilters();
    const shardIds = getActiveShardIdsToLoad();
    if (!shardIds.length) {
      renderBaselineStrip(0, 0);
      listEl.innerHTML = `<div class="panel seo-card"><p class="muted" style="margin:0">${esc(t('Ingen universiteter matcher filteret. Velg et annet land eller en annen partner.', 'No universities match this filter. Try another country or partner.'))}</p></div>`;
      if (moreBtn) moreBtn.hidden = true;
      return;
    }

    let loadedShards = [];
    try {
      loadedShards = await Promise.all(shardIds.map((id) => ensureShard(id)));
    } catch {
      listEl.innerHTML = `<div class="panel seo-card"><p class="muted" style="margin:0">${esc(t('Feil ved lasting av valgt karakter-shard.', 'Error loading selected grade shard.'))}</p></div>`;
      return;
    }

    const q = query.trim().toLowerCase();
    /** @type {any[]} */
    let courses = [];
    for (const sh of loadedShards) {
      const gran = sh.granularity || 'course';
      for (const c of sh.courses || []) {
        courses.push({ ...c, granularity: c.granularity || gran });
      }
    }

    courses = courses.filter((c) => {
      if (selectedPartner !== 'all' && !(c.exchangePartnerOf || []).includes(selectedPartner)) return false;
      if (selectedSubject !== 'all' && c.subjectArea !== selectedSubject) return false;
      if (summerOnly && !c.summerAvailable) return false;
      if (coursesOnly && c.granularity === 'benchmark') return false;
      if (q) {
        const hay = `${c.code || ''} ${c.title || ''} ${c.institution || ''} ${c.country || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    courses.sort((a, b) => {
      switch (sortBy) {
        case 'top_desc':
          return (b.topBandPct - a.topBandPct) || (b.evScore - a.evScore);
        case 'ects_desc':
          return (b.ectsNormalizedAvg - a.ectsNormalizedAvg) || (b.topBandPct - a.topBandPct);
        case 'fail_asc':
          return (a.failPct - b.failPct) || (b.ectsNormalizedAvg - a.ectsNormalizedAvg);
        case 'cands_desc':
          return ((b.candidates || b.sections || 0) - (a.candidates || a.sections || 0)) || (b.evScore - a.evScore);
        case 'ev_desc':
        default:
          return (b.evScore - a.evScore) || (b.topBandPct - a.topBandPct);
      }
    });

    const baseline = getBaseline();
    renderBaselineStrip(courses.length, loadedShards.length);

    if (!courses.length) {
      listEl.innerHTML = `<div class="panel seo-card"><p class="muted" style="margin:0">${esc(t('Ingen emner matchet filtrene. Prøv å slå av Sommerskole eller tøm søkefeltet.', 'No courses matched these filters. Try turning off Summer Term or clearing search.'))}</p></div>`;
      if (moreBtn) moreBtn.hidden = true;
      return;
    }

    const visible = courses.slice(0, shownLimit);
    listEl.innerHTML = visible.map((c) => renderIntlCourseCard(c, baseline)).join('');
    if (moreBtn) {
      const rem = courses.length - visible.length;
      moreBtn.hidden = rem <= 0;
      moreBtn.textContent = t(`Vis flere emner (${rem} igjen)`, `Show more courses (${rem} remaining)`);
    }
  }

  async function renderCompareView() {
    const selEl = document.getElementById('cmp-shard-selector');
    const cardsEl = document.getElementById('cmp-cards-grid');
    const matrixEl = document.getElementById('cmp-subject-matrix');
    if (!selEl || !cardsEl || !matrixEl) return;

    cardsEl.innerHTML = `<div class="panel seo-card"><p class="muted" style="margin:0">${esc(t('Laster land- og universitetssammenligning…', 'Loading country & university comparison…'))}</p></div>`;

    try {
      await ensureManifest();
    } catch {
      cardsEl.innerHTML = `<div class="panel seo-card"><p class="muted" style="margin:0">${esc(t('Kunne ikke laste sammenligningsdata.', 'Could not load comparison manifest.'))}</p></div>`;
      return;
    }

    const shards = manifest.shards || [];
    const byId = new Map(shards.map((s) => [s.shardId, s]));
    compareShards = compareShards.filter((id) => byId.has(id));
    if (compareShards.length < 2) {
      compareShards = shards.slice(0, 4).map((s) => s.shardId);
    }

    selEl.innerHTML = shards.map((s) => {
      const active = compareShards.includes(s.shardId);
      return `<button type="button" class="intl-chip${active ? ' is-active' : ''}" data-cmp-toggle="${esc(s.shardId)}" aria-pressed="${active ? 'true' : 'false'}">${esc(s.country)} · ${esc(s.shortName)}</button>`;
    }).join('');

    const noRef = byId.get('no')?.summary || { ectsNormalizedAvg: 2.91, topBandPct: 14.1, failPct: 10.0 };
    const chosen = compareShards.map((id) => byId.get(id)).filter(Boolean);

    cardsEl.innerHTML = chosen.map((sh) => {
      const sum = sh.summary || {};
      const out = sh.outcomes || null;
      const dTop = Math.round(((sum.topBandPct || 0) - (noRef.topBandPct || 14.1)) * 10) / 10;
      const dEcts = Math.round(((sum.ectsNormalizedAvg || 0) - (noRef.ectsNormalizedAvg || 2.91)) * 100) / 100;
      const arbBadge = sh.shardId === 'no'
        ? `<span class="intl-arb-pill is-neutral">${esc(t('Norsk referansegrunnlag', 'Norwegian baseline'))}</span>`
        : `<span class="intl-arb-pill ${dTop >= 20 ? 'is-strong' : dTop >= 8 ? 'is-pos' : 'is-neutral'}">${dTop >= 0 ? '+' : ''}${dTop.toFixed(1)} pp A · ${dEcts >= 0 ? '+' : ''}${dEcts.toFixed(2)} ECTS vs NO</span>`;

      let outcomesHtml = '';
      if (out) {
        const lines = [];
        if (out.graduationRatePct != null) lines.push(`${t('6-års fullføring (Scorecard):', '6-yr graduation (Scorecard):')} <strong>${out.graduationRatePct}%</strong>`);
        if (out.medianEarnings10YrUsd != null) lines.push(`${t('10-års medianlønn:', '10-yr median earnings:')} <strong>$${Number(out.medianEarnings10YrUsd).toLocaleString('en-US')}</strong>`);
        if (out.admissionRatePct != null) lines.push(`${t('Opptaksrate:', 'Admission rate:')} <strong>${out.admissionRatePct}%</strong>`);
        if (out.medianSalaryGbp != null) lines.push(`${t('Medianlønn (HESA):', 'Median salary (HESA):')} <strong>£${Number(out.medianSalaryGbp).toLocaleString('en-GB')}</strong>`);
        const empPct = out.workOrStudyPct ?? out.employmentOrStudyPct;
        if (empPct != null) lines.push(`${t('I jobb / videre studier:', 'In work / further study:')} <strong>${empPct}%</strong>`);
        if (out.combinedGoodHonoursPct != null) lines.push(`${t('First + 2:1 (HESA):', 'First + 2:1 (HESA):')} <strong>${out.combinedGoodHonoursPct}%</strong>`);
        if (out.biOsloEctsAvg != null) lines.push(`${t('BI Oslo snitt:', 'BI Oslo avg:')} <strong>${out.biOsloEctsAvg} ECTS (${out.biOsloTopBandPct}% A)</strong>`);
        if (out.uiaEctsAvg != null) lines.push(`${t('UiA snitt:', 'UiA avg:')} <strong>${out.uiaEctsAvg} ECTS (${out.uiaTopBandPct}% A)</strong>`);
        if (out.notes && !lines.length) lines.push(esc(out.notes));
        if (lines.length) {
          outcomesHtml = `<div class="cmp-outcomes-box">${lines.join('<br>')}</div>`;
        }
      }

      const guideHref = SHARD_GUIDE_LINKS[sh.shardId] || './grades/index.html';
      const benchPill = sh.granularity === 'benchmark'
        ? `<span class="intl-benchmark-pill">${esc(t('Referanse', 'Benchmark'))}</span>`
        : '';

      return `
        <article class="cmp-card">
          <div class="cmp-card-head">
            <div>
              <div class="intl-card-badges" style="margin-bottom:4px">
                <span class="intl-country-tag">${esc(sh.country)}</span>
                ${benchPill}
              </div>
              <h3 style="margin:0;font-size:16px">${esc(sh.shortName)}</h3>
              <p class="muted" style="margin:2px 0 0;font-size:12px">${esc(sh.city || sh.countryName || '')}</p>
            </div>
            <span class="eb-grade-letter eb-grade-badge ${gradeBadgeClass(getScalesApi()?.ectsLetterFromAvg(sum.ectsNormalizedAvg) || 'C')}">${esc(getScalesApi()?.ectsLetterFromAvg(sum.ectsNormalizedAvg) || '—')}</span>
          </div>
          ${arbBadge}
          <div class="cmp-kpi-grid">
            <div class="cmp-kpi"><span class="cmp-kpi-label">${esc(t('Normalisert ECTS', 'Normalized ECTS'))}</span><span class="cmp-kpi-val">${Number(sum.ectsNormalizedAvg || 0).toFixed(2)} / 5</span></div>
            <div class="cmp-kpi"><span class="cmp-kpi-label">${esc(t('Toppkarakter (A)', 'Top-Band (A) %'))}</span><span class="cmp-kpi-val">${Number(sum.topBandPct || 0).toFixed(1)}%</span></div>
            <div class="cmp-kpi"><span class="cmp-kpi-label">${esc(t('Beståttandel', 'Pass Rate'))}</span><span class="cmp-kpi-val">${Number(sum.passRate || 0).toFixed(1)}%</span></div>
            <div class="cmp-kpi"><span class="cmp-kpi-label">${esc(t('Sommerskole-emner', 'Summer Courses'))}</span><span class="cmp-kpi-val">${fmtInt(sum.summerCourses || 0)}</span></div>
          </div>
          <div>
            ${renderStackedBarHtml(sum.normDistPct)}
            <div class="intl-dist-legend" style="margin-top:4px">
              ${(sum.normDistPct || [0, 0, 0, 0, 0, 0]).map((p, i) => `<span>${GRADE_BANDS[i].key} ${Number(p).toFixed(0)}%</span>`).join('')}
            </div>
          </div>
          ${outcomesHtml}
          <div class="intl-chip-row" style="margin-top:auto">
            <button type="button" class="ghost-btn" style="font-size:12px;padding:6px 10px" data-cmp-explore="${esc(sh.shardId)}">${esc(t('Utforsk emner →', 'Explore courses →'))}</button>
            <a class="ghost-btn" style="font-size:12px;padding:6px 10px" href="${esc(guideHref)}">${esc(t('Full guide', 'Full guide'))}</a>
          </div>
        </article>
      `;
    }).join('');

    const matrixSubjects = ['econ', 'tech', 'math', 'mgmt', 'psych', 'eng', 'soc'];
    const headerCols = chosen.map((sh) => `<th>${esc(sh.shortName)}</th>`).join('');
    const rowsHtml = matrixSubjects.map((sk) => {
      const lbl = isEn() ? SUBJECT_LABELS[sk].en : SUBJECT_LABELS[sk].nb;
      const cells = chosen.map((sh) => {
        const sub = sh.summary?.bySubject?.[sk];
        if (!sub) return `<td class="muted">—</td>`;
        return `<td><strong>${Number(sub.ectsAvg).toFixed(2)}</strong> ECTS <span class="muted">(${Number(sub.topBandPct).toFixed(0)}% A · ${Number(sub.failPct).toFixed(1)}% F)</span></td>`;
      }).join('');
      return `<tr><td><strong>${esc(lbl)}</strong></td>${cells}</tr>`;
    }).join('');

    matrixEl.innerHTML = `
      <table class="intl-table">
        <thead>
          <tr>
            <th>${esc(t('Fagområde (normalisert)', 'Subject Area (Normalized)'))}</th>
            ${headerCols}
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  }

  function wireEvents() {
    document.addEventListener('click', (ev) => {
      const target = /** @type {HTMLElement | null} */ (ev.target);
      if (!target) return;

      const modeBtn = target.closest('.intl-mode-btn[data-intl-mode]');
      if (modeBtn) {
        const next = modeBtn.getAttribute('data-intl-mode') || 'norway';
        setMode(next);
        return;
      }

      const countryBtn = target.closest('[data-intl-country]');
      if (countryBtn) {
        selectedCountry = countryBtn.getAttribute('data-intl-country') || 'all';
        selectedShard = 'all';
        shownLimit = PAGE_SIZE;
        syncUrlState();
        void renderIntlView();
        return;
      }

      const shardBtn = target.closest('[data-intl-shard]');
      if (shardBtn) {
        selectedShard = shardBtn.getAttribute('data-intl-shard') || 'all';
        shownLimit = PAGE_SIZE;
        syncUrlState();
        void renderIntlView();
        return;
      }

      const partnerBtn = target.closest('[data-intl-partner]');
      if (partnerBtn) {
        selectedPartner = partnerBtn.getAttribute('data-intl-partner') || 'all';
        shownLimit = PAGE_SIZE;
        syncUrlState();
        void renderIntlView();
        return;
      }

      const baseBtn = target.closest('[data-intl-baseline]');
      if (baseBtn) {
        const b = baseBtn.getAttribute('data-intl-baseline');
        baselineMode = b === 'no' ? 'no' : b === 'uia' ? 'uia' : 'bi';
        void renderIntlView();
        return;
      }

      const cmpToggle = target.closest('[data-cmp-toggle]');
      if (cmpToggle) {
        const sid = cmpToggle.getAttribute('data-cmp-toggle') || '';
        if (!sid) return;
        if (compareShards.includes(sid)) {
          if (compareShards.length > 2) {
            compareShards = compareShards.filter((x) => x !== sid);
          }
        } else {
          if (compareShards.length >= 4) compareShards.shift();
          compareShards.push(sid);
        }
        syncUrlState();
        void renderCompareView();
        return;
      }

      const cmpExplore = target.closest('[data-cmp-explore]');
      if (cmpExplore) {
        const sid = cmpExplore.getAttribute('data-cmp-explore') || 'all';
        if (sid === 'no') {
          setMode('norway');
        } else {
          selectedCountry = 'all';
          selectedShard = sid;
          selectedPartner = 'all';
          setMode('intl');
        }
      }
    });

    const searchInput = /** @type {HTMLInputElement | null} */ (document.getElementById('intl-search'));
    if (searchInput) {
      let timer = 0;
      searchInput.addEventListener('input', () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          query = searchInput.value;
          shownLimit = PAGE_SIZE;
          void renderIntlView();
        }, 120);
      });
    }

    const subjSel = /** @type {HTMLSelectElement | null} */ (document.getElementById('intl-subject'));
    if (subjSel) {
      subjSel.addEventListener('change', () => {
        selectedSubject = subjSel.value || 'all';
        shownLimit = PAGE_SIZE;
        void renderIntlView();
      });
    }

    const sortSel = /** @type {HTMLSelectElement | null} */ (document.getElementById('intl-sort'));
    if (sortSel) {
      sortSel.addEventListener('change', () => {
        sortBy = sortSel.value || 'ev_desc';
        shownLimit = PAGE_SIZE;
        void renderIntlView();
      });
    }

    const summerChk = /** @type {HTMLInputElement | null} */ (document.getElementById('intl-summer-only'));
    if (summerChk) {
      summerChk.addEventListener('change', () => {
        summerOnly = Boolean(summerChk.checked);
        shownLimit = PAGE_SIZE;
        syncUrlState();
        void renderIntlView();
      });
    }

    const coursesOnlyChk = /** @type {HTMLInputElement | null} */ (document.getElementById('intl-courses-only'));
    if (coursesOnlyChk) {
      coursesOnlyChk.addEventListener('change', () => {
        coursesOnly = Boolean(coursesOnlyChk.checked);
        shownLimit = PAGE_SIZE;
        void renderIntlView();
      });
    }

    const moreBtn = document.getElementById('intl-load-more');
    if (moreBtn) {
      moreBtn.addEventListener('click', () => {
        shownLimit += PAGE_SIZE;
        void renderIntlView();
      });
    }

    window.addEventListener('study-os-lang-change', () => {
      if (mode === 'intl') void renderIntlView();
      else if (mode === 'compare') void renderCompareView();
    });
  }

  function initFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const urlMode = (params.get('mode') || '').toLowerCase();
    if (params.get('country')) selectedCountry = params.get('country').toUpperCase();
    if (params.get('shard') || params.get('intlUni')) selectedShard = params.get('shard') || params.get('intlUni') || 'all';
    if (params.get('partner')) selectedPartner = params.get('partner') || 'all';
    if (params.get('summer') === '1') {
      summerOnly = true;
      const chk = /** @type {HTMLInputElement | null} */ (document.getElementById('intl-summer-only'));
      if (chk) chk.checked = true;
    }
    if (params.get('compare')) {
      const list = (params.get('compare') || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (list.length >= 2) compareShards = list.slice(0, 4);
    }

    // Strict lazy-load guarantee: ONLY fetch /data/grades/* when the user explicitly enters intl or compare mode!
    if (urlMode === 'intl' || urlMode === 'exchange') {
      setMode('intl', { skipUrl: true });
    } else if (urlMode === 'compare' || urlMode === 'comparator') {
      setMode('compare', { skipUrl: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      wireEvents();
      initFromUrl();
    });
  } else {
    wireEvents();
    initFromUrl();
  }
})();
