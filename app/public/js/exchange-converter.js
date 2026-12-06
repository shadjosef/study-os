'use strict';

(() => {
  const isEn = () => (window.StudyI18n?.getLang?.() !== 'nb');
  const t = (en, nb) => (isEn() ? en : nb);

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  function getApi() {
    return /** @type {any} */ (window).StudyGradeScales || null;
  }

  const PRESETS = [
    { label: 'US 3.7 (A-)', from: 'US_4', to: 'NO_AF', val: 3.7 },
    { label: 'US 3.3 (B+)', from: 'US_4', to: 'NO_AF', val: 3.3 },
    { label: 'UBC 84% (A-)', from: 'CA_UBC', to: 'NO_AF', val: 84 },
    { label: 'UK 68% (2:1)', from: 'UK_HON', to: 'NO_AF', val: 68 },
    { label: 'UK 72% (First)', from: 'UK_HON', to: 'NO_AF', val: 72 },
    { label: 'DK 10 (B)', from: 'DK_7', to: 'NO_AF', val: 10 },
    { label: 'DE 1.7 (Gut)', from: 'DE_5', to: 'NO_AF', val: 1.7 },
    { label: 'NL 7.8', from: 'NL_10', to: 'NO_AF', val: 7.8 },
  ];

  let simRows = [
    { name: 'FIN 300 Corporate Finance', scale: 'US_4', val: 3.7, credits: 7.5 },
    { name: 'ECON 302 Microeconomic Theory', scale: 'US_4', val: 3.3, credits: 7.5 },
    { name: 'CS 225 Data Structures', scale: 'US_4', val: 3.7, credits: 7.5 },
    { name: 'BADM 320 Marketing Principles', scale: 'US_4', val: 4.0, credits: 7.5 },
  ];

  function populateScaleSelect(sel, defaultVal) {
    const api = getApi();
    if (!api || !sel) return;
    const prev = sel.value || defaultVal;
    sel.innerHTML = Object.values(api.SCALES).map((sc) => (
      `<option value="${esc(sc.id)}">${esc(isEn() ? sc.label : (sc.labelNb || sc.label))}</option>`
    )).join('');
    if (api.SCALES[prev]) sel.value = prev;
    else sel.value = defaultVal;
  }

  function updateInstantConverter() {
    const api = getApi();
    const fromSel = /** @type {HTMLSelectElement | null} */ (document.getElementById('conv-from'));
    const toSel = /** @type {HTMLSelectElement | null} */ (document.getElementById('conv-to'));
    const valInput = /** @type {HTMLInputElement | null} */ (document.getElementById('conv-val'));
    const outEl = document.getElementById('conv-results');
    const hintEl = document.getElementById('conv-range-hint');
    const tableEl = document.getElementById('conv-scale-table');
    if (!api || !fromSel || !toSel || !valInput || !outEl) return;

    const fromId = fromSel.value || 'US_4';
    const toId = toSel.value || 'NO_AF';
    const spec = api.SCALES[fromId];
    const toSpec = api.SCALES[toId];
    if (!spec || !toSpec) return;

    valInput.min = String(spec.min);
    valInput.max = String(spec.max);
    valInput.step = String(spec.step || 0.1);

    if (hintEl) {
      const dir = spec.higherIsBetter
        ? t(`Valid range: ${spec.min} to ${spec.max} (higher is better)`, `Gyldig område: ${spec.min} til ${spec.max} (høyere er bedre)`)
        : t(`Inverted scale: ${spec.min} (best) to ${spec.max} (fail)`, `Omvendt skala: ${spec.min} (best) til ${spec.max} (stryk)`);
      hintEl.textContent = dir;
    }

    const raw = Number(valInput.value);
    const res = api.convertGrade(fromId, toId, raw);
    if (!res) {
      outEl.innerHTML = `<p class="muted">${esc(t('Enter a valid numeric grade to convert.', 'Skriv inn en gyldig tallkarakter for å konvertere.'))}</p>`;
    } else {
      const convertedFmt = api.formatRawGrade(toId, res.converted);
      const biDelta = Math.round((res.ectsNormalizedAvg - 2.83) * 100) / 100;
      const biSign = biDelta >= 0 ? '+' : '';
      const arbTone = biDelta >= 0.7 ? 'is-strong' : biDelta >= 0.25 ? 'is-pos' : biDelta <= -0.35 ? 'is-strict' : 'is-neutral';

      outEl.innerHTML = `
        <div class="conv-result-hero">
          <div class="conv-result-tile is-primary">
            <span class="conv-tile-k">${esc(isEn() ? toSpec.shortLabel : toSpec.shortLabel)}</span>
            <span class="conv-tile-v">${esc(convertedFmt)}</span>
          </div>
          <div class="conv-result-tile">
            <span class="conv-tile-k">${esc(t('Norwegian ECTS', 'Norsk ECTS'))}</span>
            <span class="conv-tile-v">${esc(res.ectsLetter)} (${res.ectsNormalizedAvg.toFixed(2)})</span>
          </div>
          <div class="conv-result-tile">
            <span class="conv-tile-k">US 4.0 GPA</span>
            <span class="conv-tile-v">${Number(res.usGpa).toFixed(2)}</span>
          </div>
          <div class="conv-result-tile">
            <span class="conv-tile-k">${esc(t('Denmark 7-trinns', 'Danmark 7-trinns'))}</span>
            <span class="conv-tile-v">${Number(res.dkGrade).toFixed(1)} / 12</span>
          </div>
          <div class="conv-result-tile">
            <span class="conv-tile-k">UK Honours</span>
            <span class="conv-tile-v">${Number(res.ukPct).toFixed(0)}%</span>
          </div>
        </div>
        <div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:8px;align-items:center">
          <span class="intl-arb-pill ${arbTone}">${biSign}${biDelta.toFixed(2)} ECTS vs BI Oslo avg (2.83)</span>
          <span class="muted" style="font-size:12.5px">${esc(t('Piecewise-interpolated official conversion anchor (always confirm final credit transfer with your registrar).', 'Stykkevis interpolert offisiell omregning (bekreft alltid endelig innpassing hos eget lærested).'))}</span>
        </div>
      `;
    }

    if (tableEl && Array.isArray(spec.table)) {
      const rows = spec.table.map((r) => (
        `<tr><td><strong>${esc(r.raw)}</strong></td><td><strong>${esc(r.ects)}</strong> (${Number(r.ectsNum).toFixed(2)})</td><td>${esc(r.usGpa)}</td><td class="muted">${esc(r.desc)}</td></tr>`
      )).join('');
      tableEl.innerHTML = `
        <table class="intl-table">
          <thead>
            <tr>
              <th>${esc(isEn() ? spec.label : (spec.labelNb || spec.label))}</th>
              <th>${esc(t('Norwegian ECTS', 'Norsk ECTS'))}</th>
              <th>US 4.0</th>
              <th>${esc(t('Notes', 'Merknad'))}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      `;
    }
  }

  function renderSimRows() {
    const api = getApi();
    const wrap = document.getElementById('conv-sim-rows');
    const summaryEl = document.getElementById('conv-sim-summary');
    if (!api || !wrap || !summaryEl) return;

    const scaleOpts = (selId) => Object.values(api.SCALES).map((sc) => (
      `<option value="${esc(sc.id)}"${sc.id === selId ? ' selected' : ''}>${esc(sc.shortLabel)}</option>`
    )).join('');

    wrap.innerHTML = simRows.map((row, idx) => `
      <div class="conv-sim-row" data-sim-idx="${idx}">
        <input type="text" class="conv-input" data-sim-field="name" value="${esc(row.name)}" aria-label="${esc(t('Course name', 'Emnenavn'))}">
        <select class="conv-select" data-sim-field="scale" aria-label="${esc(t('Host scale', 'Karakterskala'))}">${scaleOpts(row.scale)}</select>
        <input type="number" step="0.1" class="conv-input" data-sim-field="val" value="${esc(String(row.val))}" aria-label="${esc(t('Host grade', 'Karakter'))}">
        <input type="number" step="0.5" min="0.5" max="60" class="conv-input" data-sim-field="credits" value="${esc(String(row.credits))}" aria-label="ECTS">
        <button type="button" class="ghost-btn" data-sim-remove="${idx}" aria-label="${esc(t('Remove course', 'Fjern emne'))}">&times;</button>
      </div>
    `).join('');

    updateSimSummary();
  }

  function updateSimSummary() {
    const api = getApi();
    const summaryEl = document.getElementById('conv-sim-summary');
    if (!api || !summaryEl) return;

    let totalCred = 0;
    let wEcts = 0;
    let wUs = 0;
    for (const row of simRows) {
      const cred = Math.max(0, Number(row.credits) || 0);
      const ects = api.toEctsNormalized(row.scale, row.val);
      if (cred <= 0 || ects === null) continue;
      const us = api.fromEctsNormalized('US_4', ects) ?? 0;
      totalCred += cred;
      wEcts += ects * cred;
      wUs += us * cred;
    }

    if (totalCred <= 0) {
      summaryEl.innerHTML = `<p class="muted">${esc(t('Add at least one course with positive ECTS credits.', 'Legg til minst ett emne med studiepoeng.'))}</p>`;
      return;
    }

    const avgEcts = Math.round((wEcts / totalCred) * 100) / 100;
    const avgUs = Math.round((wUs / totalCred) * 100) / 100;
    const letter = api.ectsLetterFromAvg(avgEcts);
    const lift = Math.round((avgEcts - 2.83) * 100) / 100;

    summaryEl.innerHTML = `
      <div class="conv-result-hero">
        <div class="conv-result-tile is-primary">
          <span class="conv-tile-k">${esc(t('Weighted Norwegian ECTS', 'Vektet norsk ECTS-snitt'))}</span>
          <span class="conv-tile-v">${esc(letter)} (${avgEcts.toFixed(2)} / 5)</span>
        </div>
        <div class="conv-result-tile">
          <span class="conv-tile-k">${esc(t('Equivalent US 4.0 GPA', 'Tilsvarende US 4.0 GPA'))}</span>
          <span class="conv-tile-v">${avgUs.toFixed(2)}</span>
        </div>
        <div class="conv-result-tile">
          <span class="conv-tile-k">${esc(t('Total Exchange Credits', 'Totalt studiepoeng'))}</span>
          <span class="conv-tile-v">${totalCred.toFixed(1)} ECTS</span>
        </div>
        <div class="conv-result-tile">
          <span class="conv-tile-k">${esc(t('vs BI Oslo Avg (2.83)', 'mot BI Oslo-snitt (2.83)'))}</span>
          <span class="conv-tile-v">${lift >= 0 ? '+' : ''}${lift.toFixed(2)}</span>
        </div>
      </div>
    `;
  }

  function renderPresets() {
    const el = document.getElementById('conv-presets');
    if (!el) return;
    el.innerHTML = PRESETS.map((p, i) => (
      `<button type="button" class="intl-chip" data-conv-preset="${i}">${esc(p.label)}</button>`
    )).join('');
  }

  function init() {
    const api = getApi();
    if (!api) return;

    const fromSel = /** @type {HTMLSelectElement | null} */ (document.getElementById('conv-from'));
    const toSel = /** @type {HTMLSelectElement | null} */ (document.getElementById('conv-to'));
    const valInput = /** @type {HTMLInputElement | null} */ (document.getElementById('conv-val'));
    const codeBanner = document.getElementById('conv-course-banner');

    populateScaleSelect(fromSel, 'US_4');
    populateScaleSelect(toSel, 'NO_AF');
    renderPresets();

    const params = new URLSearchParams(window.location.search);
    const pFrom = params.get('from');
    const pTo = params.get('to');
    const pVal = params.get('val');
    const pCode = params.get('code');
    if (pFrom && api.SCALES[pFrom] && fromSel) fromSel.value = pFrom;
    if (pTo && api.SCALES[pTo] && toSel) toSel.value = pTo;
    if (pVal !== null && Number.isFinite(Number(pVal)) && valInput) valInput.value = pVal;
    if (pCode && codeBanner) {
      codeBanner.hidden = false;
      codeBanner.innerHTML = `<strong>${esc(t('Loaded course from Emnebase:', 'Hentet emne fra Emnebase:'))}</strong> ${esc(pCode)} (${esc(fromSel?.value || '')} = ${esc(valInput?.value || '')})`;
    }

    if (fromSel) {
      fromSel.addEventListener('change', () => {
        const sc = api.SCALES[fromSel.value];
        if (sc && valInput) {
          const cur = Number(valInput.value);
          if (!Number.isFinite(cur) || cur < sc.min || cur > sc.max) {
            valInput.value = String(sc.topBandThreshold ?? sc.passThreshold ?? 3.5);
          }
        }
        updateInstantConverter();
      });
    }
    if (toSel) toSel.addEventListener('change', updateInstantConverter);
    if (valInput) valInput.addEventListener('input', updateInstantConverter);

    document.getElementById('conv-swap')?.addEventListener('click', () => {
      if (!fromSel || !toSel || !valInput) return;
      const curRes = api.convertGrade(fromSel.value, toSel.value, Number(valInput.value));
      const oldFrom = fromSel.value;
      fromSel.value = toSel.value;
      toSel.value = oldFrom;
      if (curRes) valInput.value = String(curRes.converted);
      updateInstantConverter();
    });

    document.addEventListener('click', (ev) => {
      const target = /** @type {HTMLElement | null} */ (ev.target);
      if (!target) return;
      const pre = target.closest('[data-conv-preset]');
      if (pre && fromSel && toSel && valInput) {
        const idx = Number(pre.getAttribute('data-conv-preset'));
        const item = PRESETS[idx];
        if (item) {
          fromSel.value = item.from;
          toSel.value = item.to;
          valInput.value = String(item.val);
          updateInstantConverter();
        }
        return;
      }
      const rem = target.closest('[data-sim-remove]');
      if (rem) {
        const idx = Number(rem.getAttribute('data-sim-remove'));
        if (simRows.length > 1) {
          simRows.splice(idx, 1);
          renderSimRows();
        }
      }
    });

    document.getElementById('conv-sim-add')?.addEventListener('click', () => {
      const defaultScale = fromSel?.value || 'US_4';
      const sc = api.SCALES[defaultScale] || api.SCALES.US_4;
      simRows.push({
        name: `Elective ${simRows.length + 1}`,
        scale: defaultScale,
        val: sc.topBandThreshold ?? 3.5,
        credits: 7.5,
      });
      renderSimRows();
    });

    document.getElementById('conv-sim-rows')?.addEventListener('input', (ev) => {
      const target = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (ev.target);
      const rowEl = target?.closest('[data-sim-idx]');
      if (!target || !rowEl) return;
      const idx = Number(rowEl.getAttribute('data-sim-idx'));
      const field = target.getAttribute('data-sim-field');
      if (!simRows[idx] || !field) return;
      if (field === 'val' || field === 'credits') {
        simRows[idx][field] = Number(target.value);
      } else {
        simRows[idx][field] = target.value;
      }
      updateSimSummary();
    });

    document.getElementById('conv-sim-rows')?.addEventListener('change', (ev) => {
      const target = /** @type {HTMLSelectElement | null} */ (ev.target);
      if (target?.getAttribute('data-sim-field') !== 'scale') return;
      const rowEl = target.closest('[data-sim-idx]');
      if (!rowEl) return;
      const idx = Number(rowEl.getAttribute('data-sim-idx'));
      const sc = api.SCALES[target.value];
      if (simRows[idx] && sc) {
        simRows[idx].scale = sc.id;
        simRows[idx].val = sc.topBandThreshold ?? sc.passThreshold ?? 3.5;
        renderSimRows();
      }
    });

    window.addEventListener('study-os-lang-change', () => {
      populateScaleSelect(fromSel, fromSel?.value || 'US_4');
      populateScaleSelect(toSel, toSel?.value || 'NO_AF');
      updateInstantConverter();
      renderSimRows();
    });

    updateInstantConverter();
    renderSimRows();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
