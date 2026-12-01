'use strict';

(() => {
  const DATA_URL = './emnebase.json';
  const PAGE_SIZE = 60;

  let payload = null;
  let instByCode = new Map();
  let selectedUni = 'all';
  let sortBy = 'popular';
  let practiceOnly = false;
  let query = '';
  let shownLimit = PAGE_SIZE;

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  function buildHistogramHtml(course) {
    if (course.scale === 'A-F' && Array.isArray(course.dist) && course.dist.length === 6) {
      const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
      const total = Math.max(1, course.dist.reduce((a, b) => a + b, 0));
      const maxVal = Math.max(1, ...course.dist);
      return `<div class="eb-hist" aria-label="Karakterfordeling A til F">
        ${course.dist.map((cnt, i) => {
          const pct = Math.round((cnt / total) * 100);
          const h = Math.max(2, Math.round((cnt / maxVal) * 28));
          return `<div class="eb-bar-col" title="${labels[i]}: ${cnt} (${pct}%)">
            <div class="eb-bar-track"><div class="eb-bar${i === 5 ? ' is-f' : ''}" style="height:${h}px"></div></div>
            <span class="eb-bar-lbl">${labels[i]}</span>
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
        <div class="eb-bar-track"><div class="eb-bar" style="height:${passH}px"></div></div>
        <span class="eb-bar-lbl">B</span>
      </div>
      <div class="eb-bar-col" title="Ikke bestått: ${fail} (${Math.round((fail / tot) * 100)}%)">
        <div class="eb-bar-track"><div class="eb-bar is-f" style="height:${failH}px"></div></div>
        <span class="eb-bar-lbl">IB</span>
      </div>
    </div>`;
  }

  function renderCard(c) {
    const hasPractice = Boolean(c.practice);
    const pensum = Array.isArray(c.pensum) && c.pensum.length ? c.pensum[0] : null;
    const highFail = Number(c.failPct || 0) >= 15;
    const avgTxt = c.avg != null ? `Snitt ${c.grade} (${c.avg.toFixed(1)})` : c.grade;
    const metaParts = [
      c.credits ? `${c.credits} stp` : '',
      c.sem || '',
      c.scale || '',
      c.dept || '',
    ].filter(Boolean);

    const practiceBtn = hasPractice
      ? `<a class="primary-btn" href="${esc(c.practice.appUrl)}" rel="nofollow">Øv gratis (${c.practice.questions}) →</a>`
      : `<a class="ghost-btn" href="./?view=course" rel="nofollow">Synk via Canvas →</a>`;

    return `<article class="eb-card">
      <div class="eb-card-main">
        <div class="eb-card-badges">
          <span class="eb-code-pill">${esc(c.code)}</span>
          <span class="eb-uni-pill">${esc(c.school)}</span>
          ${hasPractice ? `<span class="eb-practice-badge">★ Study-OS Øvingsbank</span>` : ''}
        </div>
        <h2 class="eb-title">${esc(c.name)}</h2>
        <p class="eb-sub">${esc(metaParts.join(' · '))}</p>
        ${pensum ? `<p class="eb-pensum-hint">Pensum: <strong>${esc(pensum.title)}</strong>${pensum.freeOerUrl ? '<span class="eb-free-tag">0 kr Open Access</span>' : ''}</p>` : ''}
      </div>
      <div class="eb-stats">
        ${buildHistogramHtml(c)}
        <div class="eb-grade-summary">
          <span class="eb-grade-letter" title="${esc(avgTxt)}">${esc(c.grade)}</span>
          <span class="eb-fail-pct${highFail ? ' is-high' : ''}">Stryk ${Number(c.failPct || 0).toFixed(1)}%</span>
          <span class="eb-cand-cnt">${Number(c.total || 0).toLocaleString('nb-NO')} kand.</span>
        </div>
      </div>
      <div class="eb-actions">
        ${practiceBtn}
        <button type="button" class="ghost-btn" data-open-pensum="${esc(c.id)}">Pensum &amp; priser</button>
      </div>
    </article>`;
  }

  function getFiltered() {
    if (!payload) return [];
    const q = query.trim().toLowerCase();
    let list = payload.courses.filter((c) => {
      if (selectedUni !== 'all' && c.inst !== selectedUni) return false;
      if (practiceOnly && !c.practice) return false;
      if (q) {
        const hay = `${c.code} ${c.name} ${c.school} ${c.dept || ''} ${(c.pensum || []).map((p) => `${p.title} ${p.author} ${p.isbn}`).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list = [...list];
    if (sortBy === 'fail_desc') {
      list.sort((a, b) => (b.failPct - a.failPct) || (b.total - a.total));
    } else if (sortBy === 'hardest') {
      list.sort((a, b) => ((a.avg ?? 9) - (b.avg ?? 9)) || (b.failPct - a.failPct));
    } else if (sortBy === 'easiest') {
      list.sort((a, b) => ((b.avg ?? -1) - (a.avg ?? -1)) || (a.failPct - b.failPct));
    } else if (sortBy === 'practice_first') {
      list.sort((a, b) => ((b.practice ? 1 : 0) - (a.practice ? 1 : 0)) || (b.total - a.total));
    } else {
      list.sort((a, b) => (b.total - a.total) || a.code.localeCompare(b.code));
    }
    return list;
  }

  function renderList() {
    const listEl = document.getElementById('eb-list');
    const countEl = document.getElementById('eb-match-count');
    const moreBtn = document.getElementById('eb-load-more');
    if (!listEl || !payload) return;

    const matches = getFiltered();
    if (countEl) {
      countEl.textContent = `Viser ${Math.min(shownLimit, matches.length)} av ${matches.length} emner · Offisielle HK-dir DBH-tall (${(payload.years || []).join('–')})`;
    }
    if (!matches.length) {
      listEl.innerHTML = `<div class="panel seo-card"><p class="muted" style="margin:0">Ingen emner matchet søket. Prøv et annet emnekode eller bytt universitet — eller koble til <a href="./">Study-OS Canvas Sync</a> for å synke ditt eget emne.</p></div>`;
      if (moreBtn) moreBtn.hidden = true;
      return;
    }

    listEl.innerHTML = matches.slice(0, shownLimit).map(renderCard).join('');
    if (moreBtn) {
      moreBtn.hidden = matches.length <= shownLimit;
      moreBtn.textContent = `Vis flere emner (${matches.length - shownLimit} igjen)`;
    }

    listEl.querySelectorAll('[data-open-pensum]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = payload.courses.find((x) => x.id === btn.dataset.openPensum);
        if (found) openPensumModal(found);
      });
    });
  }

  function buildPriceSources(searchQuery, instObj, freeOerUrl = '', freeOerNote = '') {
    const qEnc = encodeURIComponent(searchQuery);
    const oriaHost = instObj?.oria || 'https://oria.no';
    const oriaUrl = `${oriaHost}/discovery/search?query=any,contains,${qEnc}&search_scope=MyInst_and_CI`;
    const rows = [];
    if (freeOerUrl) {
      rows.push({
        name: 'Offisiell gratis utgave (Open Access)',
        sub: freeOerNote || '100 % lovlig gratis lærebok på nett',
        badge: '0 kr · Gratis',
        free: true,
        url: freeOerUrl,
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
        badge: 'Ny · Sjekk pris ↗',
        free: false,
        url: `https://www.akademika.no/search?q=${qEnc}`,
      },
      {
        name: 'Adlibris / Norli (Prissammenligning)',
        sub: 'Sammenlign nypris på Adlibris (ofte billigst på engelske lærebøker)',
        badge: 'Ny · Adlibris ↗',
        free: false,
        url: `https://www.adlibris.com/no/sok?q=${qEnc}`,
      }
    );
    return rows;
  }

  async function lookupNbLive(searchTerm, slotEl) {
    if (!slotEl || !searchTerm.trim()) return;
    slotEl.innerHTML = '<span class="muted" style="font-size:12.5px">Sjekker Nasjonalbiblioteket (api.nb.no) direkte…</span>';
    try {
      const url = `https://api.nb.no/catalog/v1/items?q=${encodeURIComponent(searchTerm)}&mediaType=b%C3%B8ker&size=3`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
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
      const isbn = (meta.identifiers?.isbn13 || [])[0] || '';
      const isFreeOnline = best.accessInfo?.viewability === 'ALL';
      const thumb = best._links?.thumbnail_small?.href || '';
      const nbLink = best._links?.presentation?.href || `https://www.nb.no/search?q=${encodeURIComponent(isbn || title)}`;

      slotEl.innerHTML = `<div class="eb-nb-box">
        ${thumb ? `<img class="eb-nb-thumb" src="${esc(thumb)}" alt="" loading="lazy">` : ''}
        <div style="flex:1;min-width:0">
          <div style="font-weight:700">${esc(title)}${year ? ` (${esc(year)})` : ''}</div>
          <div class="muted" style="font-size:12px">${esc([authors, isbn ? `ISBN ${isbn}` : ''].filter(Boolean).join(' · '))}</div>
          <div style="margin-top:4px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <span class="eb-price-pill${isFreeOnline ? ' is-free' : ''}">${isFreeOnline ? '0 kr · Åpen digitalt på NB.no ✓' : 'Katalogisert hos NB.no (sjekk Oria for lån)'}</span>
            <a href="${esc(nbLink)}" target="_blank" rel="noopener" style="font-size:12px;font-weight:650;color:var(--accent)">Åpne på NB.no ↗</a>
          </div>
        </div>
      </div>`;
    } catch {
      slotEl.innerHTML = '';
    }
  }

  function openPensumModal(course) {
    let dlg = document.getElementById('eb-pensum-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'eb-pensum-dialog';
      dlg.className = 'eb-dialog';
      dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
      document.body.appendChild(dlg);
    }

    const instObj = instByCode.get(course.inst) || null;
    const primaryBook = Array.isArray(course.pensum) && course.pensum.length ? course.pensum[0] : null;
    const defaultQuery = primaryBook
      ? (primaryBook.isbn || primaryBook.title)
      : `${course.code} ${course.name}`;

    const renderSources = (qStr) => {
      const useOer = Boolean(primaryBook?.freeOerUrl && qStr === defaultQuery);
      const rows = buildPriceSources(qStr, instObj, useOer ? primaryBook.freeOerUrl : '', primaryBook?.note || '');
      return rows.map((r) => `
        <a class="eb-source-row" href="${esc(r.url)}" target="_blank" rel="noopener">
          <div>
            <div style="font-weight:650;font-size:13.5px">${esc(r.name)}</div>
            <div class="muted" style="font-size:12px">${esc(r.sub)}</div>
          </div>
          <span class="eb-price-pill${r.free ? ' is-free' : ''}">${esc(r.badge)}</span>
        </a>
      `).join('');
    };

    dlg.innerHTML = `
      <div class="eb-dlg-head">
        <div>
          <span class="eyebrow">${esc(course.school)} · ${esc(course.code)}</span>
          <h2 style="margin:2px 0 0;font-size:17px">${esc(course.name)}</h2>
          <p class="muted" style="margin:3px 0 0;font-size:12.5px">Snitt <strong>${esc(course.grade)}</strong> · Stryk <strong>${Number(course.failPct || 0).toFixed(1)}%</strong> · ${Number(course.total || 0).toLocaleString('nb-NO')} kandidater (HK-dir DBH)</p>
        </div>
        <button type="button" class="ghost-btn" id="eb-dlg-close" aria-label="Lukk">Lukk</button>
      </div>
      <div class="eb-dlg-body">
        <div>
          <label for="eb-book-q" style="display:block;font-size:12.5px;font-weight:650;margin-bottom:6px">Søk pensumbok eller ISBN (finner gratis bibliotek, brukt &amp; nypris)</label>
          <form class="eb-book-form" id="eb-book-form">
            <input type="search" id="eb-book-q" value="${esc(defaultQuery)}" placeholder="Tittel eller ISBN-13 (f.eks. 9781292411552)…">
            <button type="submit" class="primary-btn">Søk bok</button>
          </form>
        </div>
        <div id="eb-nb-slot"></div>
        <div class="eb-source-grid" id="eb-sources-slot">${renderSources(defaultQuery)}</div>
        <p class="muted" style="margin:0;font-size:12px;line-height:1.45">
          Har du allerede din egen kjøpte PDF? Dra og slipp den privat inn i <a href="./">Study-OS</a> for lokal side-ved-side-lesing mens du løser oppgaver (filer forlater aldri nettleseren din).
        </p>
      </div>
    `;

    dlg.querySelector('#eb-dlg-close')?.addEventListener('click', () => dlg.close());
    const form = dlg.querySelector('#eb-book-form');
    const qInp = dlg.querySelector('#eb-book-q');
    const sourcesSlot = dlg.querySelector('#eb-sources-slot');
    const nbSlot = dlg.querySelector('#eb-nb-slot');
    form?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const val = (qInp?.value || '').trim();
      if (!val) return;
      if (sourcesSlot) sourcesSlot.innerHTML = renderSources(val);
      lookupNbLive(val, nbSlot);
    });

    if (!dlg.open) dlg.showModal();
    lookupNbLive(primaryBook ? (primaryBook.isbn || primaryBook.title) : course.name, nbSlot);
  }

  function renderUniPills() {
    const pillsEl = document.getElementById('eb-uni-pills');
    if (!pillsEl || !payload) return;
    const total = payload.courses.length;
    const uniBtns = (payload.institutions || []).map((inst) =>
      `<button type="button" class="eb-pill${selectedUni === inst.code ? ' active' : ''}" data-eb-uni="${esc(inst.code)}">${esc(inst.short)} <span class="eb-pill-cnt">${inst.count}</span></button>`
    ).join('');
    pillsEl.innerHTML = `
      <button type="button" class="eb-pill${selectedUni === 'all' ? ' active' : ''}" data-eb-uni="all">Alle <span class="eb-pill-cnt">${total}</span></button>
      ${uniBtns}
      <button type="button" class="eb-pill eb-pill-practice${practiceOnly ? ' active' : ''}" id="eb-practice-only">★ Med Study-OS øving</button>
    `;

    pillsEl.querySelectorAll('[data-eb-uni]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedUni = btn.dataset.ebUni || 'all';
        shownLimit = PAGE_SIZE;
        renderUniPills();
        renderList();
      });
    });
    pillsEl.querySelector('#eb-practice-only')?.addEventListener('click', () => {
      practiceOnly = !practiceOnly;
      shownLimit = PAGE_SIZE;
      renderUniPills();
      renderList();
    });
  }

  async function init() {
    const searchEl = document.getElementById('eb-search');
    const sortEl = document.getElementById('eb-sort');
    const moreBtn = document.getElementById('eb-load-more');
    const listEl = document.getElementById('eb-list');

    // Support URL query params (?uni=BI&q=EXC3430)
    const sp = new URLSearchParams(window.location.search);
    const qParam = (sp.get('q') || '').trim();
    const uniParam = (sp.get('uni') || '').trim().toLowerCase();
    if (qParam && searchEl) {
      query = qParam;
      searchEl.value = qParam;
    }

    try {
      const res = await fetch(DATA_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      payload = await res.json();
      instByCode = new Map((payload.institutions || []).map((i) => [i.code, i]));
      if (uniParam) {
        const hit = (payload.institutions || []).find((i) => i.slug === uniParam || i.short.toLowerCase() === uniParam || i.code === uniParam);
        if (hit) selectedUni = hit.code;
      }
      renderUniPills();
      renderList();
    } catch {
      if (listEl) {
        listEl.innerHTML = '<div class="panel seo-card"><p class="muted" style="margin:0">Kunne ikke laste emnedata akkurat nå. Prøv å oppdatere siden.</p></div>';
      }
    }

    let searchTimer = null;
    searchEl?.addEventListener('input', () => {
      query = searchEl.value;
      shownLimit = PAGE_SIZE;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(renderList, 90);
    });
    sortEl?.addEventListener('change', () => {
      sortBy = sortEl.value || 'popular';
      shownLimit = PAGE_SIZE;
      renderList();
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
