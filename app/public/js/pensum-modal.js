/* Next-Semester & Future Subject Pensum + Live Norli/ARK NOK Price Comparator Modal
 * Zero-dependency ES2020+ module exposing window.StudyPensumModal = { open }.
 * Shows 0ms preloaded Emnebase syllabus data while hydrating live official pensum,
 * year-over-year curriculum diff, and live Norli/ARK NOK prices.
 */
'use strict';

window.StudyPensumModal = (() => {
  const DIALOG_ID = 'study-pensum-dialog';
  const PENSUM_CACHE_MAX = 60;
  const PENSUM_CACHE_TTL_MS = 10 * 60_000;
  const PRICE_CACHE_MAX = 120;
  const PRICE_CACHE_TTL_MS = 15 * 60_000;
  const AUTO_PRICE_LIMIT = 4;
  const FETCH_TIMEOUT_MS = 10_000;

  const INST_META = {
    '8241': { short: 'BI Oslo', oria: 'https://bi.oria.no' },
    '1150': { short: 'NTNU', oria: 'https://ntnu.oria.no' },
    '1110': { short: 'UiO', oria: 'https://uio.oria.no' },
    '1120': { short: 'UiB', oria: 'https://uib.oria.no' },
    '1171': { short: 'UiA', oria: 'https://uia.oria.no' },
    '1240': { short: 'NHH', oria: 'https://nhh.oria.no' },
    '1175': { short: 'OsloMet', oria: 'https://oslomet.oria.no' },
    '1130': { short: 'UiT', oria: 'https://uit.oria.no' },
  };

  const SCHOOL_ALIASES = [
    ['bi oslo', '8241'],
    ['handelshøyskolen bi', '8241'],
    ['bi norwegian', '8241'],
    ['ntnu', '1150'],
    ['teknisk-naturvitenskapelige', '1150'],
    ['uio', '1110'],
    ['universitetet i oslo', '1110'],
    ['university of oslo', '1110'],
    ['uib', '1120'],
    ['universitetet i bergen', '1120'],
    ['university of bergen', '1120'],
    ['uia', '1171'],
    ['universitetet i agder', '1171'],
    ['university of agder', '1171'],
    ['nhh', '1240'],
    ['norges handelshøyskole', '1240'],
    ['norwegian school of economics', '1240'],
    ['oslomet', '1175'],
    ['oslo metropolitan', '1175'],
    ['uit', '1130'],
    ['universitetet i tromsø', '1130'],
    ['arktiske universitet', '1130'],
  ];

  const pensumCache = new Map();
  const priceCache = new Map();

  const isNbLang = () => window.StudyI18n?.getLang?.() === 'nb';
  const tr = (en, nb) => (window.StudyI18n?.t ? window.StudyI18n.t(en, nb) : (isNbLang() ? nb : en));

  let openSeq = 0;
  let quickSearchSeq = 0;
  let activeController = null;
  let currentState = null;

  function getApiBase() {
    return (
      window.StudyCommunity?.API_BASE ||
      document.documentElement.dataset.communityApi ||
      'https://shadjosef-study-os.shadjosef-study-os.workers.dev'
    ).replace(/\/+$/, '');
  }

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const FALLBACK_SVGS = {
    alert: '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    check: '<svg class="ui-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
  };

  function uiIco(name, opts) {
    if (window.StudyUI && typeof window.StudyUI.icon === 'function') {
      return window.StudyUI.icon(name, opts);
    }
    return Object.hasOwn(FALLBACK_SVGS, name) ? FALLBACK_SVGS[name] : '';
  }

  function isSafeHttpsUrl(raw) {
    if (typeof raw !== 'string') return false;
    const trimmed = raw.trim();
    if (!trimmed || /[\u0000-\u001f\u007f\s]/.test(trimmed)) return false;
    try {
      const u = new URL(trimmed);
      return u.protocol === 'https:' && !u.username && !u.password;
    } catch {
      return false;
    }
  }

  function safeHttpsUrl(raw) {
    return isSafeHttpsUrl(raw) ? raw.trim() : '';
  }

  function buildEmnebaseUrl(emnebaseId, code) {
    const id = String(emnebaseId || '').trim();
    if (id && /^[a-z0-9æøå._-]+$/i.test(id)) {
      return `./emnebase.html?course=${encodeURIComponent(id)}&tab=pensum`;
    }
    const q = String(code || '').trim();
    return q ? `./emnebase.html?q=${encodeURIComponent(q)}` : './emnebase.html';
  }

  function resolveInst(instHint, schoolHint) {
    for (const raw of [instHint, schoolHint]) {
      const s = String(raw || '').trim();
      if (!s) continue;
      if (/^\d{3,6}$/.test(s)) return s;
      const fromTracks = window.StudyMajorTracks?.resolveInstCode?.(s);
      if (fromTracks) return fromTracks;
      const low = s.toLowerCase();
      if (low === 'bi') return '8241';
      for (const [needle, code] of SCHOOL_ALIASES) {
        if (low === needle || low.includes(needle)) return code;
      }
    }
    return '';
  }

  function normalizeApiCode(raw) {
    return String(raw || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '');
  }

  function formatSemesterToken(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^h[øo]st\s*\/\s*v[åa]r$/i.test(s)) return tr('Autumn/Spring', 'Høst/Vår');
    if (/^v[åa]r\s*\/\s*h[øo]st$/i.test(s)) return tr('Spring/Autumn', 'Vår/Høst');
    if (/^h[øo]st$/i.test(s)) return tr('Autumn', 'Høst');
    if (/^v[åa]r$/i.test(s)) return tr('Spring', 'Vår');
    return s
      .replace(/\bH[ØøOo]ST\s*\/\s*V[ÅåAa]R\b/gi, () => tr('Autumn/Spring', 'Høst/Vår'))
      .replace(/\bV[ÅåAa]R\s*\/\s*H[ØøOo]ST\b/gi, () => tr('Spring/Autumn', 'Vår/Høst'))
      .replace(/\bH[ØøOo]ST\b/gi, () => tr('Autumn', 'Høst'))
      .replace(/\bV[ÅåAa]R\b/gi, () => tr('Spring', 'Vår'))
      .replace(/\bAUTUMN\b/gi, () => tr('Autumn', 'Høst'))
      .replace(/\bSPRING\b/gi, () => tr('Spring', 'Vår'));
  }

  function formatImportanceLabel(book) {
    const raw = String(book?.importance || '').trim();
    if (raw) {
      if (/^(?:pensum|obligatorisk|required|mandatory)$/i.test(raw)) return tr('Required', 'Pensum');
      if (/^(?:anbefalt|recommended|valgfri|optional|tillegg|supplementary)$/i.test(raw)) return tr('Recommended', 'Anbefalt');
    }
    return book?.required ? tr('Required', 'Pensum') : tr('Recommended', 'Anbefalt');
  }

  function formatTermHint(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^(?:spring|v[åa]r)$/i.test(s)) return tr('Spring · Next semester', 'Vår · Neste semester');
    if (/^(?:autumn|fall|h[øo]st)$/i.test(s)) return tr('Autumn · Next semester', 'Høst · Neste semester');
    return formatSemesterToken(s);
  }

  function extractIsbn13(raw) {
    const digits = String(raw || '').replace(/[^0-9]/g, '');
    const m = digits.match(/(?:978|979)\d{10}/);
    return m ? m[0] : '';
  }

  function formatNok(val) {
    const num = Number(val);
    if (!Number.isFinite(num) || num <= 0) return '';
    const isWhole = Math.abs(num - Math.round(num)) < 0.005;
    const str = isWhole
      ? Math.round(num).toLocaleString('nb-NO')
      : num.toLocaleString('nb-NO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${str.replace(/\u00a0/g, ' ')} kr`;
  }

  function formatStoreName(raw) {
    const s = String(raw || '').trim();
    if (!s) return 'Store';
    const lo = s.toLowerCase();
    if (lo === 'ark') return 'ARK';
    if (lo === 'norli') return 'Norli';
    return s;
  }

  function storeSlug(name) {
    const lo = String(name || '').trim().toLowerCase();
    if (lo === 'norli') return 'norli';
    if (lo === 'ark') return 'ark';
    return 'other';
  }

  function buildOriaUrl(inst, query) {
    const qEnc = encodeURIComponent(query);
    const instKey = String(inst || '').trim();
    const meta = Object.hasOwn(INST_META, instKey) ? INST_META[instKey] : null;
    const base = meta && safeHttpsUrl(meta.oria) ? meta.oria.replace(/\/+$/, '') : '';
    if (base) return `${base}/discovery/search?query=any,contains,${qEnc}`;
    return `https://oria.no/?q=${qEnc}`;
  }

  function lruGet(map, key, ttlMs) {
    if (!key || !map.has(key)) return null;
    const entry = map.get(key);
    if (!entry || (ttlMs > 0 && Date.now() - entry.at > ttlMs)) {
      map.delete(key);
      return null;
    }
    map.delete(key);
    map.set(key, entry);
    return entry.value;
  }

  function lruSet(map, key, value, maxSize) {
    if (!key) return;
    if (map.has(key)) {
      map.delete(key);
    } else if (map.size >= maxSize) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
    map.set(key, { value, at: Date.now() });
  }

  function isBookRequired(book) {
    if (!book || typeof book !== 'object') return true;
    if (book.required === false) return false;
    if (book.required === true) return true;
    const imp = String(book.importance || '').trim().toLowerCase();
    if (!imp) return true;
    if (/anbefal|recommend|optional|valgfri|suppl|tillegg|background|bakgrunn/.test(imp)) {
      return false;
    }
    return true;
  }

  function normalizeBook(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title || '').trim();
    if (!title) return null;
    const rawIsbn = String(raw.isbn || '').trim();
    const isbn13 = extractIsbn13(rawIsbn);
    const isbnDisplay = isbn13 || rawIsbn.replace(/[^0-9Xx-]/g, '').slice(0, 20);
    return {
      title,
      author: String(raw.author || '').trim(),
      isbn: isbnDisplay,
      isbn13,
      edition: String(raw.edition || '').trim(),
      pubYear: raw.pubYear != null && String(raw.pubYear).trim() ? String(raw.pubYear).trim() : '',
      publisher: String(raw.publisher || '').trim(),
      required: isBookRequired(raw),
      importance: String(raw.importance || '').trim(),
      note: String(raw.note || '').trim(),
      freeOerUrl: safeHttpsUrl(raw.freeOerUrl),
    };
  }

  function sortBooksRequiredFirst(books) {
    return books
      .map((b, i) => ({ b, i }))
      .sort((a, b) => ((b.b.required ? 1 : 0) - (a.b.required ? 1 : 0)) || (a.i - b.i))
      .map((x) => x.b);
  }

  function bookMatchKey(book) {
    if (!book) return '';
    if (book.isbn13) return `isbn:${book.isbn13}`;
    return `t:${String(book.title || '').toLowerCase().replace(/[^a-z0-9æøå]+/g, ' ').trim().slice(0, 80)}`;
  }

  function priceKeyForBook(book) {
    const isbn = extractIsbn13(book?.isbn13 || book?.isbn || '');
    const title = String(book?.title || '').trim().replace(/\s+/g, ' ').slice(0, 140);
    if (isbn) return `isbn:${isbn}|q:${title.toLowerCase().slice(0, 60)}`;
    if (title.length >= 2) return `q:${title.toLowerCase()}`;
    return '';
  }

  function normalizeOfficialLinks(raw) {
    const o = raw && typeof raw === 'object' ? raw : {};
    return {
      readingListUrl: safeHttpsUrl(o.readingListUrl),
      currentCurriculumUrl: safeHttpsUrl(o.currentCurriculumUrl),
      previousCurriculumUrl: safeHttpsUrl(o.previousCurriculumUrl),
    };
  }

  function normalizeYearDiff(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const status = String(raw.status || '').trim().toLowerCase();
    if (!['unchanged', 'updated', 'single_year', 'none'].includes(status)) return null;
    return {
      status,
      currentTerm: String(raw.currentTerm || '').trim(),
      previousTerm: String(raw.previousTerm || raw.prevTerm || '').trim(),
      summary: String(raw.summary || '').trim(),
      added: Array.isArray(raw.added) ? raw.added : [],
      removed: Array.isArray(raw.removed) ? raw.removed : [],
      kept: Array.isArray(raw.kept) ? raw.kept : [],
    };
  }

  function normalizeTerms(rawTerms) {
    if (!Array.isArray(rawTerms)) return [];
    const out = [];
    for (const t of rawTerms) {
      if (!t || typeof t !== 'object') continue;
      const books = sortBooksRequiredFirst(
        (Array.isArray(t.books) ? t.books : []).map(normalizeBook).filter(Boolean)
      );
      const label = String(t.label || [t.semester, t.year].filter(Boolean).join(' ') || '').trim() || 'Reading list';
      out.push({
        label,
        year: t.year ?? null,
        semester: String(t.semester || '').trim(),
        isCurrent: Boolean(t.isCurrent),
        publishedAt: String(t.publishedAt || '').trim(),
        readingListUrl: safeHttpsUrl(t.readingListUrl),
        books,
      });
    }
    out.sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
      const ya = Number(a.year || 0);
      const yb = Number(b.year || 0);
      if (ya && yb && ya !== yb) return yb - ya;
      return 0;
    });
    return out;
  }

  function preloadedSummaryToData(summary) {
    if (!summary || typeof summary !== 'object') return null;
    const meta = summary.pensumMeta && typeof summary.pensumMeta === 'object' ? summary.pensumMeta : {};
    const curBooks = sortBooksRequiredFirst(
      (Array.isArray(summary.books) ? summary.books : []).map(normalizeBook).filter(Boolean)
    );
    const prevRaw = summary.prevPensum || null;
    const prevBooksRaw = Array.isArray(prevRaw) ? prevRaw : (Array.isArray(prevRaw?.books) ? prevRaw.books : []);
    const prevBooks = sortBooksRequiredFirst(prevBooksRaw.map(normalizeBook).filter(Boolean));

    const terms = [];
    if (curBooks.length) {
      terms.push({
        label: String(summary.term || meta.term || meta.currentTerm || meta.label || 'Current syllabus').trim(),
        year: meta.year ?? null,
        semester: String(meta.semester || '').trim(),
        isCurrent: true,
        publishedAt: String(meta.publishedAt || '').trim(),
        readingListUrl: safeHttpsUrl(meta.readingListUrl || meta.officialLinks?.readingListUrl),
        books: curBooks,
      });
    }
    if (prevBooks.length) {
      const prevObj = !Array.isArray(prevRaw) && prevRaw && typeof prevRaw === 'object' ? prevRaw : {};
      terms.push({
        label: String(prevObj.label || prevObj.term || meta.prevTerm || meta.previousTerm || 'Previous year').trim(),
        year: prevObj.year ?? null,
        semester: String(prevObj.semester || '').trim(),
        isCurrent: !curBooks.length,
        publishedAt: String(prevObj.publishedAt || '').trim(),
        readingListUrl: safeHttpsUrl(prevObj.readingListUrl),
        books: prevBooks,
      });
    }
    if (!terms.length) return null;

    let yearDiff = normalizeYearDiff(meta.yearDiff);
    if (!yearDiff && summary.diffStatus) {
      yearDiff = normalizeYearDiff({
        status: summary.diffStatus,
        currentTerm: terms[0]?.label || '',
        previousTerm: terms[1]?.label || meta.prevTerm || meta.previousTerm || '',
        summary: meta.diffSummary || '',
        added: Array.isArray(meta.added) ? meta.added : [],
        removed: Array.isArray(meta.removed) ? meta.removed : [],
        kept: Array.isArray(meta.kept) ? meta.kept : [],
      });
    }

    const officialLinks = normalizeOfficialLinks(
      meta.officialLinks || {
        readingListUrl: meta.readingListUrl,
        currentCurriculumUrl: meta.currentCurriculumUrl,
        previousCurriculumUrl: meta.previousCurriculumUrl,
      }
    );

    return {
      sourceLabel: String(meta.sourceLabel || 'Preloaded · Emnebase').trim(),
      terms,
      yearDiff,
      officialLinks,
      note: String(meta.note || '').trim(),
    };
  }

  function mergePreloadedOerHints(liveTerms, preloadedBooks) {
    if (!Array.isArray(liveTerms) || !Array.isArray(preloadedBooks) || !preloadedBooks.length) return;
    const oerByKey = new Map();
    for (const pb of preloadedBooks) {
      const nb = normalizeBook(pb);
      if (nb && nb.freeOerUrl) {
        oerByKey.set(bookMatchKey(nb), nb);
      }
    }
    if (!oerByKey.size) return;
    for (const term of liveTerms) {
      for (const b of term.books || []) {
        if (!b.freeOerUrl) {
          const hit = oerByKey.get(bookMatchKey(b));
          if (hit?.freeOerUrl) {
            b.freeOerUrl = hit.freeOerUrl;
            if (!b.note && hit.note) b.note = hit.note;
          }
        }
      }
    }
  }

  function formatDiffBookLabel(item) {
    if (!item) return '';
    if (typeof item === 'string') return item.trim();
    const title = String(item.title || '').trim();
    const edition = String(item.edition || '').trim();
    const isbn = String(item.isbn || '').trim();
    if (title && edition) return `${title} (${edition})`;
    return title || isbn;
  }

  function getValidOffers(data) {
    const raw = Array.isArray(data?.offers) ? data.offers : [];
    return raw
      .filter((o) => o && typeof o === 'object' && Number.isFinite(Number(o.priceNok)) && Number(o.priceNok) > 0)
      .slice()
      .sort((a, b) => ((b.inStock ? 1 : 0) - (a.inStock ? 1 : 0)) || (Number(a.priceNok) - Number(b.priceNok)));
  }

  function pickCheapestIndex(offers) {
    if (!offers.length) return -1;
    const inStockIdx = offers.findIndex((o) => o.inStock === true);
    return inStockIdx >= 0 ? inStockIdx : 0;
  }

  async function fetchJsonWithTimeout(url, parentSignal) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const onParentAbort = () => ctrl?.abort();
    if (parentSignal) {
      if (parentSignal.aborted) throw new DOMException('Aborted', 'AbortError');
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
    const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
      if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
    }
  }

  async function fetchPensumFromApi(inst, code, signal) {
    const cleanCode = normalizeApiCode(code);
    if (!cleanCode) return null;
    const cacheKey = `${inst || ''}:${cleanCode}`;
    const cached = lruGet(pensumCache, cacheKey, PENSUM_CACHE_TTL_MS);
    if (cached) return cached;

    const qs = new URLSearchParams();
    if (inst) qs.set('inst', inst);
    qs.set('code', cleanCode);
    const url = `${getApiBase()}/books/pensum?${qs.toString()}`;
    const data = await fetchJsonWithTimeout(url, signal);
    if (data && typeof data === 'object' && data.ok !== false && !data.degraded) {
      lruSet(pensumCache, cacheKey, data, PENSUM_CACHE_MAX);
    }
    return data;
  }

  async function fetchBookPriceFromApi({ isbn, q }, signal) {
    const cleanIsbn = extractIsbn13(isbn || '');
    const cleanQ = String(q || '').trim().replace(/\s+/g, ' ').slice(0, 140);
    if (!cleanIsbn && cleanQ.length < 2) {
      return { ok: true, configured: true, offers: [], storesChecked: ['Norli', 'ARK'] };
    }
    const cacheKey = cleanIsbn
      ? `isbn:${cleanIsbn}|q:${cleanQ.toLowerCase().slice(0, 60)}`
      : `q:${cleanQ.toLowerCase()}`;
    const cached = lruGet(priceCache, cacheKey, PRICE_CACHE_TTL_MS);
    if (cached) return cached;

    const qs = new URLSearchParams();
    if (cleanIsbn) qs.set('isbn', cleanIsbn);
    if (cleanQ.length >= 2) qs.set('q', cleanQ);
    const url = `${getApiBase()}/books/prices?${qs.toString()}`;
    const data = await fetchJsonWithTimeout(url, signal);
    if (data && typeof data === 'object' && data.ok !== false && !data.degraded && data.configured !== false) {
      lruSet(priceCache, cacheKey, data, PRICE_CACHE_MAX);
    }
    return data;
  }

  function ensureDialog() {
    let dlg = document.getElementById(DIALOG_ID);
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = DIALOG_ID;
      dlg.className = 'member-dialog pensum-modal-dialog';
      dlg.setAttribute('data-no-i18n', '');
      dlg.setAttribute('aria-labelledby', 'study-pensum-title');
      dlg.addEventListener('click', (ev) => {
        if (ev.target === dlg) dlg.close();
      });
      dlg.addEventListener('close', () => {
        openSeq += 1;
        quickSearchSeq += 1;
        if (activeController) {
          try { activeController.abort(); } catch {}
          activeController = null;
        }
        currentState = null;
      });
      document.body.appendChild(dlg);
    }
    return dlg;
  }

  function getActiveTerm(state) {
    if (!state || !Array.isArray(state.terms) || !state.terms.length) return null;
    const idx = Math.max(0, Math.min(state.terms.length - 1, state.activeTermIdx || 0));
    return state.terms[idx] || null;
  }

  function renderSummaryBar(dlg, state) {
    const slot = dlg.querySelector('#pm-summary-slot');
    if (!slot) return;
    const activeTerm = getActiveTerm(state);
    const activeBooks = activeTerm?.books || [];

    const sourceBadge = state.loadingPensum
      ? `<span class="pm-source-pill is-loading"><span class="pm-pulse-dot" aria-hidden="true"></span>${esc(tr('Checking official curriculum…', 'Henter offisielt pensum…'))}</span>`
      : (state.sourceLabel
          ? `<span class="pm-source-pill">${esc(state.sourceLabel)}</span>`
          : '');

    let costPillHtml = '';
    if (activeBooks.length > 0) {
      const reqBooks = activeBooks.filter((b) => b.required);
      const targetBooks = reqBooks.length > 0 ? reqBooks : activeBooks;
      let totalNok = 0;
      let pricedCount = 0;
      let oerCount = 0;
      let pendingCount = 0;

      for (const b of targetBooks) {
        if (b.freeOerUrl) {
          oerCount += 1;
          continue;
        }
        const key = priceKeyForBook(b);
        const entry = key ? state.bookPrices.get(key) : null;
        if (entry?.status === 'loading') {
          pendingCount += 1;
        } else if (entry?.status === 'done' && Number.isFinite(entry.cheapestNok) && entry.cheapestNok > 0) {
          totalNok += entry.cheapestNok;
          pricedCount += 1;
        }
      }

      const covered = pricedCount + oerCount;
      if (oerCount === targetBooks.length) {
        costPillHtml = `<span class="pm-cost-pill is-free">${esc(tr('Est. new books:', 'Est. nye bøker:'))} <strong>0 kr</strong> (${esc(tr('Free Open Access', 'Gratis Open Access'))}) · ${esc(tr('or Oria', 'eller Oria'))}</span>`;
      } else if (pricedCount > 0) {
        const scopeLabel = covered === targetBooks.length
          ? tr('Est. new books', 'Est. nye bøker')
          : tr(`Est. new (${covered}/${targetBooks.length} priced)`, `Est. nye (${covered}/${targetBooks.length} priset)`);
        costPillHtml = `<span class="pm-cost-pill"><strong>${esc(scopeLabel)}:</strong> ${esc(tr('from', 'fra'))} ${esc(formatNok(totalNok))} · ${esc(tr('or', 'eller'))} <strong>0 kr</strong> ${esc(tr('via Oria', 'via Oria'))}</span>`;
      } else if (pendingCount > 0) {
        costPillHtml = `<span class="pm-cost-pill is-pending">${esc(tr('Comparing live Norli & ARK prices…', 'Sammenligner priser fra Norli og ARK…'))}</span>`;
      } else {
        costPillHtml = `<span class="pm-cost-pill is-muted">${esc(tr('0 kr via Oria library · Used on Bookis & Finn.no', '0 kr via Oria bibliotek · Brukt på Bookis og Finn.no'))}</span>`;
      }
    }

    if (!sourceBadge && !costPillHtml) {
      slot.innerHTML = '';
      return;
    }
    slot.innerHTML = `<div class="pm-summary-bar">${sourceBadge}${costPillHtml}</div>`;
  }

  function renderTermPills(dlg, state, seq) {
    const slot = dlg.querySelector('#pm-terms-slot');
    if (!slot) return;
    if (!Array.isArray(state.terms) || state.terms.length < 2) {
      slot.innerHTML = '';
      return;
    }

    const pillsHtml = state.terms.map((t, idx) => {
      const prefix = idx === 0
        ? (t.isCurrent ? tr('This year: ', 'I år: ') : tr('Latest: ', 'Nyeste: '))
        : idx === 1
          ? tr('Last year: ', 'I fjor: ')
          : '';
      const active = idx === state.activeTermIdx;
      const count = Array.isArray(t.books) ? t.books.length : 0;
      return `<button type="button" class="pm-term-pill${active ? ' active' : ''}" data-pm-term-idx="${idx}" aria-pressed="${active ? 'true' : 'false'}">
        <span>${esc(prefix + formatSemesterToken(t.label))}</span>
        <span class="pm-term-count">${count}</span>
      </button>`;
    }).join('');

    slot.innerHTML = `<div class="pm-term-pills" role="group" aria-label="${esc(tr('Compare syllabus term versions', 'Sammenlign pensum på tvers av år'))}">${pillsHtml}</div>`;
    slot.querySelectorAll('[data-pm-term-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (seq !== openSeq || !dlg.open) return;
        const nextIdx = Number(btn.dataset.pmTermIdx);
        if (!Number.isInteger(nextIdx) || nextIdx === state.activeTermIdx) return;
        state.activeTermIdx = nextIdx;
        state.userSelectedTerm = true;
        renderTermPills(dlg, state, seq);
        renderOfficialLinks(dlg, state);
        renderBooksList(dlg, state, seq);
        renderSummaryBar(dlg, state);
        updateQuickSearchHeading(dlg, state);
        autoFetchActiveTermPrices(dlg, state, seq);
      });
    });
  }

  function renderDiffBanner(dlg, state) {
    const slot = dlg.querySelector('#pm-diff-slot');
    if (!slot) return;
    const diff = state.yearDiff;
    if (!diff || (diff.status !== 'unchanged' && diff.status !== 'updated')) {
      slot.innerHTML = '';
      return;
    }

    const rawPrevLabel = diff.previousTerm || state.terms?.[1]?.label || '';
    const prevLabel = rawPrevLabel ? formatSemesterToken(rawPrevLabel) : tr('last year', 'i fjor');

    if (diff.status === 'unchanged') {
      const extra = diff.summary && !/\b(?:same|samme)\b/i.test(diff.summary)
        ? `<div class="pm-diff-sub">${esc(diff.summary)}</div>`
        : '';
      slot.innerHTML = `<div class="pm-diff-banner is-unchanged" role="status">
        <div class="pm-diff-title" style="display:inline-flex;align-items:center;gap:6px">${uiIco('check', { size: 14 })}<span>${esc(tr(`Same required books as ${prevLabel} — safe to buy used!`, `Samme pensumbøker som ${prevLabel} — trygt å kjøpe brukt!`))}</span></div>
        ${extra}
      </div>`;
      return;
    }

    const addedLabels = (diff.added || []).map(formatDiffBookLabel).filter(Boolean);
    const removedLabels = (diff.removed || []).map(formatDiffBookLabel).filter(Boolean);
    const addedChips = addedLabels.slice(0, 6).map((lbl) =>
      `<span class="pm-diff-chip is-added">+ ${esc(tr('Added', 'Lagt til'))}: ${esc(lbl)}</span>`
    );
    if (addedLabels.length > 6) {
      addedChips.push(`<span class="pm-diff-chip is-added">+${addedLabels.length - 6} ${esc(tr('more added', 'flere lagt til'))}</span>`);
    }
    const removedChips = removedLabels.slice(0, 6).map((lbl) =>
      `<span class="pm-diff-chip is-removed">− ${esc(tr('Removed', 'Fjernet'))}: ${esc(lbl)}</span>`
    );
    if (removedLabels.length > 6) {
      removedChips.push(`<span class="pm-diff-chip is-removed">−${removedLabels.length - 6} ${esc(tr('more removed', 'flere fjernet'))}</span>`);
    }
    const chipsHtml = (addedChips.length || removedChips.length)
      ? `<div class="pm-diff-chips">${addedChips.join('')}${removedChips.join('')}</div>`
      : '';

    slot.innerHTML = `<div class="pm-diff-banner is-updated" role="status">
      <div class="pm-diff-title" style="display:inline-flex;align-items:center;gap:6px">${uiIco('alert', { size: 14 })}<span>${esc(tr(`Curriculum changed since ${prevLabel}`, `Pensum endret siden ${prevLabel}`))}</span></div>
      ${diff.summary ? `<div class="pm-diff-sub">${esc(diff.summary)}</div>` : `<div class="pm-diff-sub">${esc(tr('Check edition & ISBN carefully before buying a used copy.', 'Sjekk utgave og ISBN nøye før du kjøper brukt.'))}</div>`}
      ${chipsHtml}
    </div>`;
  }

  function renderOfficialLinks(dlg, state) {
    const slot = dlg.querySelector('#pm-links-slot');
    if (!slot) return;
    const activeTerm = getActiveTerm(state);
    const readingList = activeTerm?.readingListUrl || state.officialLinks?.readingListUrl || '';
    const currentCurr = state.officialLinks?.currentCurriculumUrl || '';
    const prevCurr = state.officialLinks?.previousCurriculumUrl || '';

    const links = [];
    if (readingList) {
      links.push({ label: tr('Official reading list ↗', 'Offisiell pensumliste ↗'), href: readingList });
    }
    if (currentCurr && currentCurr !== readingList) {
      links.push({ label: tr("This year's curriculum ↗", 'Årets emnebeskrivelse ↗'), href: currentCurr });
    }
    if (prevCurr && prevCurr !== currentCurr && prevCurr !== readingList) {
      links.push({ label: tr("Last year's version ↗", 'Fjorårets versjon ↗'), href: prevCurr });
    }

    if (!links.length) {
      slot.innerHTML = '';
      return;
    }

    slot.innerHTML = `<div class="pm-official-links" aria-label="${esc(tr('Official university syllabus links', 'Offisielle pensumlenker'))}">
      ${links.map((l) => `<a class="pm-official-link" href="${esc(l.href)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>`).join('')}
    </div>`;
  }

  function renderOffersHtml(data, searchQuery, expanded = false) {
    const offers = getValidOffers(data);
    if (!offers.length) {
      const qEnc = encodeURIComponent(searchQuery);
      return `<div class="pm-price-empty">
        <span>${esc(tr('No exact live Norli/ARK listing matched — check direct search:', 'Ingen eksakt treff hos Norli/ARK — søk direkte:'))}</span>
        <span class="pm-price-empty-links">
          <a href="https://www.norli.no/catalogsearch/result/?q=${qEnc}" target="_blank" rel="noopener noreferrer">Norli ↗</a>
          <a href="https://www.ark.no/search?text=${qEnc}" target="_blank" rel="noopener noreferrer">ARK ↗</a>
        </span>
      </div>`;
    }

    const cheapestIdx = pickCheapestIndex(offers);
    const visible = expanded ? offers : offers.slice(0, 3);

    const rowsHtml = visible.map((o, idx) => {
      const store = formatStoreName(o.store);
      const slug = storeSlug(store);
      const isCheapest = idx === cheapestIdx;
      const inStock = Boolean(o.inStock);
      const priceNum = Number(o.priceNok);
      const oldNum = Number(o.oldPriceNok);
      const saveNum = Number(o.savingsNok);
      const hasSavings = Number.isFinite(saveNum) && saveNum > 0;
      const showOld = hasSavings && Number.isFinite(oldNum) && oldNum > priceNum;
      const buyHref = safeHttpsUrl(o.buyUrl);
      const imgHref = safeHttpsUrl(o.imageUrl);
      const relAttr = o.affiliated ? 'noopener noreferrer sponsored' : 'noopener noreferrer';

      return `<div class="pm-offer-row${isCheapest ? ' is-cheapest' : ''}">
        <div class="pm-offer-left">
          ${imgHref ? `<img class="pm-offer-thumb" src="${esc(imgHref)}" alt="" width="28" height="40" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}
          <div class="pm-offer-meta">
            <div class="pm-offer-badges">
              <span class="pm-store-pill is-${slug}">${esc(store)}</span>
              ${isCheapest ? `<span class="pm-cheapest-badge">${esc(tr('Cheapest', 'Billigst'))}</span>` : ''}
              <span class="pm-stock-pill ${inStock ? 'is-in' : 'is-order'}">${esc(inStock ? tr('In stock', 'På lager') : tr('Order item', 'Bestillingsvare'))}</span>
            </div>
            ${o.title ? `<div class="pm-offer-title">${esc(o.title)}</div>` : ''}
          </div>
        </div>
        <div class="pm-offer-right">
          <div class="pm-offer-price-col">
            <strong class="pm-offer-price">${esc(formatNok(priceNum))}</strong>
            ${hasSavings ? `<span class="pm-offer-discount">
              ${showOld ? `<s class="pm-offer-old">${esc(formatNok(oldNum))}</s>` : ''}
              <span class="pm-savings-badge">−${esc(formatNok(saveNum))}</span>
            </span>` : ''}
          </div>
          ${buyHref ? `<a class="pm-buy-btn" href="${esc(buyHref)}" target="_blank" rel="${relAttr}">${esc(tr(`Buy at ${store}`, `Kjøp hos ${store}`))} ↗</a>` : ''}
        </div>
      </div>`;
    }).join('');

    const moreBtn = !expanded && offers.length > 3
      ? `<button type="button" class="pm-more-offers-btn" data-pm-expand-offers="1">${esc(tr(`Show all ${offers.length} Norli/ARK offers`, `Vis alle ${offers.length} tilbud fra Norli/ARK`))}</button>`
      : '';

    return `<div class="pm-offers-list">${rowsHtml}${moreBtn}</div>`;
  }

  function renderAltLinksHtml(inst, query, includeBookstoreFallbacks = false) {
    const qEnc = encodeURIComponent(query);
    const oriaUrl = buildOriaUrl(inst, query);
    const links = [
      `<a class="pm-alt-link is-free" href="${esc(oriaUrl)}" target="_blank" rel="noopener noreferrer">${esc(tr('Oria (Free library)', 'Oria (Gratis bibliotek)'))} ↗</a>`,
      `<a class="pm-alt-link" href="https://bookis.com/no/search?query=${qEnc}" target="_blank" rel="noopener noreferrer">${esc(tr('Bookis (Used)', 'Bookis (Brukt)'))} ↗</a>`,
      `<a class="pm-alt-link" href="https://www.finn.no/recommerce/forsale/search?q=${qEnc}" target="_blank" rel="noopener noreferrer">${esc(tr('Finn.no (Used)', 'Finn.no (Brukt)'))} ↗</a>`,
    ];
    if (includeBookstoreFallbacks) {
      links.push(
        `<a class="pm-alt-link" href="https://www.norli.no/catalogsearch/result/?q=${qEnc}" target="_blank" rel="noopener noreferrer">Norli ↗</a>`,
        `<a class="pm-alt-link" href="https://www.ark.no/search?text=${qEnc}" target="_blank" rel="noopener noreferrer">ARK ↗</a>`
      );
    }
    return `<div class="pm-alt-links">${links.join('')}</div>`;
  }

  function renderBookPriceSlot(slotEl, book, bookIdx, state, seq, expanded = false) {
    if (!slotEl || !slotEl.isConnected) return;
    const pKey = priceKeyForBook(book);
    const searchQuery = book.isbn13 || book.isbn || book.title;
    const entry = pKey ? state.bookPrices.get(pKey) : null;

    if (!pKey) {
      slotEl.innerHTML = '';
      return;
    }

    if (entry?.status === 'loading') {
      slotEl.innerHTML = `<div class="pm-price-skeleton" aria-busy="true">
        <span class="pm-pulse-dot" aria-hidden="true"></span>
        <span>${esc(tr('Checking live Norli & ARK NOK prices…', 'Sjekker live priser hos Norli og ARK…'))}</span>
      </div>`;
      return;
    }

    if (entry?.status === 'done' && entry.data) {
      slotEl.innerHTML = renderOffersHtml(entry.data, searchQuery, expanded);
      slotEl.querySelectorAll('.pm-offer-thumb').forEach((img) => {
        img.addEventListener('error', () => img.remove(), { once: true });
      });
      slotEl.querySelector('[data-pm-expand-offers]')?.addEventListener('click', () => {
        renderBookPriceSlot(slotEl, book, bookIdx, state, seq, true);
      });
      return;
    }

    if (entry?.status === 'empty' || entry?.status === 'error') {
      slotEl.innerHTML = renderOffersHtml({ offers: [] }, searchQuery, false);
      return;
    }

    if (book.freeOerUrl && !book.isbn13) {
      slotEl.innerHTML = `<div class="pm-price-oer">
        <span class="pm-price-oer-copy"><strong>0 kr</strong> · ${esc(tr('Free Open Access textbook online', 'Gratis Open Access-lærebok på nett'))}</span>
        <button type="button" class="ghost-btn pm-check-price-btn" data-pm-check-book="${bookIdx}">${esc(tr('Check print NOK price', 'Sjekk papirbok-pris'))}</button>
      </div>`;
      slotEl.querySelector('[data-pm-check-book]')?.addEventListener('click', () => {
        fetchPriceForBook(slotEl.closest('dialog'), book, bookIdx, state, seq, true);
      });
      return;
    }

    if (bookIdx >= AUTO_PRICE_LIMIT) {
      slotEl.innerHTML = `<div class="pm-price-deferred">
        <button type="button" class="ghost-btn pm-check-price-btn" data-pm-check-book="${bookIdx}">${esc(tr('Check live NOK price (Norli & ARK)', 'Sjekk live pris (Norli og ARK)'))}</button>
      </div>`;
      slotEl.querySelector('[data-pm-check-book]')?.addEventListener('click', () => {
        fetchPriceForBook(slotEl.closest('dialog'), book, bookIdx, state, seq, true);
      });
      return;
    }

    slotEl.innerHTML = `<div class="pm-price-skeleton" aria-busy="true">
      <span class="pm-pulse-dot" aria-hidden="true"></span>
      <span>${esc(tr('Checking live Norli & ARK NOK prices…', 'Sjekker live priser hos Norli og ARK…'))}</span>
    </div>`;
  }

  function updateFooterAffiliateNotice(dlg, state) {
    const footNote = dlg.querySelector('#pm-foot-note');
    if (!footNote) return;
    let hasAffiliated = false;
    for (const entry of state.bookPrices.values()) {
      if (entry?.affiliated) {
        hasAffiliated = true;
        break;
      }
    }
    if (state.quickAffiliated) hasAffiliated = true;
    footNote.textContent = hasAffiliated
      ? tr('Prices live from Norli & ARK. Sponsored store links help keep Study-OS free.', 'Live priser fra Norli og ARK. Sponsede butikklenker bidrar til å holde Study-OS gratis.')
      : tr('Tip: Check Oria for free university library copies before buying new.', 'Tips: Sjekk Oria for gratis bibliotekeksemplar før du kjøper ny bok.');
  }

  function syncActiveSlotsForPriceKey(dlg, state, seq, pKey) {
    const activeTerm = getActiveTerm(state);
    const activeBooks = activeTerm?.books || [];
    activeBooks.forEach((b, idx) => {
      if (priceKeyForBook(b) !== pKey) return;
      const slotEl = dlg.querySelector(`[data-pm-price-slot="${idx}"][data-pm-term="${state.activeTermIdx}"]`);
      if (slotEl) renderBookPriceSlot(slotEl, b, idx, state, seq);
    });
  }

  async function fetchPriceForBook(dlg, book, bookIdx, state, seq, force = false) {
    if (!dlg || seq !== openSeq || !dlg.open) return;
    const pKey = priceKeyForBook(book);
    if (!pKey) return;

    const existing = state.bookPrices.get(pKey);
    if (existing && (existing.status === 'loading' || existing.status === 'done')) return;
    if (!force && existing && existing.status !== 'idle') return;

    // Check module cache immediately
    const cached = lruGet(priceCache, pKey, PRICE_CACHE_TTL_MS);
    if (cached) {
      const offers = getValidOffers(cached);
      const cheapestIdx = pickCheapestIndex(offers);
      state.bookPrices.set(pKey, {
        status: offers.length ? 'done' : 'empty',
        data: cached,
        cheapestNok: cheapestIdx >= 0 ? Number(offers[cheapestIdx].priceNok) : null,
        affiliated: offers.some((o) => o.affiliated === true),
      });
      syncActiveSlotsForPriceKey(dlg, state, seq, pKey);
      renderSummaryBar(dlg, state);
      updateFooterAffiliateNotice(dlg, state);
      return;
    }

    state.bookPrices.set(pKey, { status: 'loading', data: null, cheapestNok: null, affiliated: false });
    syncActiveSlotsForPriceKey(dlg, state, seq, pKey);
    renderSummaryBar(dlg, state);

    const signal = activeController?.signal;
    try {
      const data = await fetchBookPriceFromApi({ isbn: book.isbn13 || book.isbn, q: book.title }, signal);
      if (seq !== openSeq || !dlg.open) return;
      const offers = data && data.ok !== false && data.configured !== false ? getValidOffers(data) : [];
      const cheapestIdx = pickCheapestIndex(offers);
      state.bookPrices.set(pKey, {
        status: offers.length ? 'done' : 'empty',
        data,
        cheapestNok: cheapestIdx >= 0 ? Number(offers[cheapestIdx].priceNok) : null,
        affiliated: offers.some((o) => o.affiliated === true),
      });
    } catch {
      if (seq !== openSeq || !dlg.open) return;
      state.bookPrices.set(pKey, { status: 'error', data: null, cheapestNok: null, affiliated: false });
    }

    syncActiveSlotsForPriceKey(dlg, state, seq, pKey);
    renderSummaryBar(dlg, state);
    updateFooterAffiliateNotice(dlg, state);
  }

  function autoFetchActiveTermPrices(dlg, state, seq) {
    const activeTerm = getActiveTerm(state);
    if (!activeTerm || !Array.isArray(activeTerm.books) || !activeTerm.books.length) return;
    const books = activeTerm.books;
    // Fetch first 4 non-OER-only books concurrently (and hydrate any cached 5th+ books immediately)
    let autoDispatched = 0;
    books.forEach((book, idx) => {
      const pKey = priceKeyForBook(book);
      if (!pKey) return;
      if (lruGet(priceCache, pKey, PRICE_CACHE_TTL_MS)) {
        fetchPriceForBook(dlg, book, idx, state, seq);
        return;
      }
      if (book.freeOerUrl && !book.isbn13) return;
      if (autoDispatched < AUTO_PRICE_LIMIT && idx < AUTO_PRICE_LIMIT) {
        autoDispatched += 1;
        fetchPriceForBook(dlg, book, idx, state, seq);
      }
    });
  }

  function renderBooksList(dlg, state, seq) {
    const slot = dlg.querySelector('#pm-books-slot');
    if (!slot) return;

    const activeTerm = getActiveTerm(state);
    const books = activeTerm?.books || [];

    if (!books.length) {
      if (state.loadingPensum) {
        slot.innerHTML = `<div class="pm-loading-cards" aria-busy="true">
          <div class="pm-skel-card">
            <div class="pm-skel-bar is-badge"></div>
            <div class="pm-skel-bar is-title"></div>
            <div class="pm-skel-bar is-meta"></div>
            <div class="pm-skel-bar is-price"></div>
          </div>
          <div class="pm-skel-card">
            <div class="pm-skel-bar is-badge"></div>
            <div class="pm-skel-bar is-title is-short"></div>
            <div class="pm-skel-bar is-meta"></div>
          </div>
        </div>`;
        return;
      }

      const courseQuery = state.course.displayCode || state.course.name;
      const noteText = state.note
        || tr(
          `No official reading list has been published yet for ${state.course.displayCode || state.course.name}.`,
          `Ingen offisiell pensumliste er publisert ennå for ${state.course.displayCode || state.course.name}.`
        );
      slot.innerHTML = `<div class="pm-empty-state">
        <div class="pm-empty-title">${esc(tr('No official textbooks listed yet', 'Ingen offisielle pensumbøker funnet ennå'))}</div>
        <p class="pm-empty-desc">${esc(noteText)}</p>
        ${renderAltLinksHtml(state.course.inst, courseQuery, true)}
      </div>`;
      return;
    }

    const cardsHtml = books.map((b, idx) => {
      const reqClass = b.required ? 'is-required' : 'is-recommended';
      const reqLabel = formatImportanceLabel(b);
      const metaParts = [b.author, b.edition, b.pubYear, b.publisher].filter(Boolean);
      const searchQuery = b.isbn13 || b.isbn || b.title;

      return `<article class="pm-book-card">
        <div class="pm-book-head">
          <div class="pm-book-badges">
            <span class="pm-req-badge ${reqClass}">${esc(reqLabel)}</span>
            ${b.freeOerUrl ? `<a class="pm-oer-link" href="${esc(b.freeOerUrl)}" target="_blank" rel="noopener noreferrer">0 kr · ${esc(tr('Free OER', 'Gratis OER'))} ↗</a>` : ''}
          </div>
          ${b.isbn ? `<button type="button" class="pm-isbn-pill" data-pm-copy-isbn="${esc(b.isbn)}" title="${esc(tr('Click to copy ISBN', 'Klikk for å kopiere ISBN'))}">ISBN ${esc(b.isbn)}</button>` : ''}
        </div>
        <h3 class="pm-book-title">${esc(b.title)}</h3>
        ${metaParts.length ? `<div class="pm-book-meta">${esc(metaParts.join(' · '))}</div>` : ''}
        ${b.note ? `<div class="pm-book-note">${esc(b.note)}</div>` : ''}
        <div class="pm-price-strip" data-pm-price-slot="${idx}" data-pm-term="${state.activeTermIdx}"></div>
        ${renderAltLinksHtml(state.course.inst, searchQuery, false)}
      </article>`;
    }).join('');

    const termNote = state.note && !state.loadingPensum
      ? `<p class="pm-inline-note muted">${esc(state.note)}</p>`
      : '';

    slot.innerHTML = `<div class="pm-books-list">${cardsHtml}</div>${termNote}`;

    // Bind ISBN copy buttons
    slot.querySelectorAll('[data-pm-copy-isbn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const isbn = btn.dataset.pmCopyIsbn || '';
        if (!isbn) return;
        if (!navigator.clipboard?.writeText) return;
        const orig = `ISBN ${isbn}`;
        try {
          Promise.resolve(navigator.clipboard.writeText(isbn))
            .then(() => {
              if (!btn.isConnected) return;
              btn.textContent = tr('Copied ISBN ✓', 'Kopierte ISBN ✓');
              setTimeout(() => {
                if (btn.isConnected) btn.textContent = orig;
              }, 1400);
            })
            .catch(() => {});
        } catch {}
      });
    });

    // Hydrate each book's live price slot from state/cache or show check button
    books.forEach((b, idx) => {
      const pSlot = slot.querySelector(`[data-pm-price-slot="${idx}"][data-pm-term="${state.activeTermIdx}"]`);
      if (pSlot) renderBookPriceSlot(pSlot, b, idx, state, seq);
    });
  }

  function updateQuickSearchHeading(dlg, state) {
    const hasBooks = (getActiveTerm(state)?.books || []).length > 0;
    const headingEl = dlg.querySelector('#pm-quick-heading');
    const subEl = dlg.querySelector('#pm-quick-sub');
    const inputEl = dlg.querySelector('#pm-quick-input');
    const btnEl = dlg.querySelector('.pm-quick-btn');
    if (headingEl) {
      headingEl.textContent = hasBooks
        ? tr('Check another edition or ISBN', 'Sjekk en annen utgave eller ISBN')
        : tr('Quick ISBN / Book Price Search', 'Hurtigsøk på ISBN eller boktittel');
    }
    if (subEl) {
      subEl.textContent = hasBooks
        ? tr('Compare live Norli & ARK NOK prices for an older edition or supplementary textbook.', 'Sammenlign live priser hos Norli og ARK for en eldre utgave eller tilleggsbok.')
        : tr('Paste any 13-digit ISBN or textbook title to check live Norli, ARK, Oria & used prices.', 'Lim inn et 13-sifret ISBN eller en boktittel for å sjekke Norli, ARK, Oria og bruktpriser.');
    }
    if (inputEl) {
      inputEl.placeholder = tr('ISBN-13 or textbook title (e.g. 9781292411552)…', 'ISBN-13 eller boktittel (f.eks. 9781292411552)…');
      inputEl.setAttribute('aria-label', tr('Search textbook title or ISBN', 'Søk etter boktittel eller ISBN'));
    }
    if (btnEl) {
      btnEl.textContent = tr('Check NOK', 'Sjekk pris');
    }
  }

  function renderQuickSearch(dlg, state, seq) {
    const slot = dlg.querySelector('#pm-quick-search-slot');
    if (!slot) return;
    if (slot.querySelector('#pm-quick-form')) {
      updateQuickSearchHeading(dlg, state);
      return;
    }
    const hasBooks = (getActiveTerm(state)?.books || []).length > 0;
    const heading = hasBooks
      ? tr('Check another edition or ISBN', 'Sjekk en annen utgave eller ISBN')
      : tr('Quick ISBN / Book Price Search', 'Hurtigsøk på ISBN eller boktittel');
    const sub = hasBooks
      ? tr('Compare live Norli & ARK NOK prices for an older edition or supplementary textbook.', 'Sammenlign live priser hos Norli og ARK for en eldre utgave eller tilleggsbok.')
      : tr('Paste any 13-digit ISBN or textbook title to check live Norli, ARK, Oria & used prices.', 'Lim inn et 13-sifret ISBN eller en boktittel for å sjekke Norli, ARK, Oria og bruktpriser.');

    slot.innerHTML = `<section class="pm-quick-search">
      <div class="pm-quick-head">
        <strong id="pm-quick-heading">${esc(heading)}</strong>
        <span id="pm-quick-sub" class="muted">${esc(sub)}</span>
      </div>
      <form class="pm-quick-form" id="pm-quick-form">
        <input type="search" class="pm-quick-input" id="pm-quick-input" placeholder="${esc(tr('ISBN-13 or textbook title (e.g. 9781292411552)…', 'ISBN-13 eller boktittel (f.eks. 9781292411552)…'))}" autocomplete="off" spellcheck="false" aria-label="${esc(tr('Search textbook title or ISBN', 'Søk etter boktittel eller ISBN'))}">
        <button type="submit" class="primary-btn pm-quick-btn">${esc(tr('Check NOK', 'Sjekk pris'))}</button>
      </form>
      <div id="pm-quick-results" class="pm-quick-results" aria-live="polite"></div>
    </section>`;

    const form = slot.querySelector('#pm-quick-form');
    const input = slot.querySelector('#pm-quick-input');
    const resSlot = slot.querySelector('#pm-quick-results');

    form?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (seq !== openSeq || !dlg.open) return;
      const raw = String(input?.value || '').trim();
      if (raw.length < 2) {
        if (resSlot) resSlot.innerHTML = `<p class="muted pm-quick-msg">${esc(tr('Enter a book title (2+ characters) or 13-digit ISBN.', 'Skriv inn en boktittel (2+ tegn) eller 13-sifret ISBN.'))}</p>`;
        return;
      }

      const myQuickSeq = ++quickSearchSeq;
      const isbn = extractIsbn13(raw);
      const q = isbn ? '' : raw;
      if (resSlot) {
        resSlot.innerHTML = `<div class="pm-price-skeleton" aria-busy="true">
          <span class="pm-pulse-dot" aria-hidden="true"></span>
          <span>${esc(tr(`Searching Norli & ARK for «${raw}»…`, `Søker hos Norli og ARK etter «${raw}»…`))}</span>
        </div>`;
      }

      try {
        const data = await fetchBookPriceFromApi({ isbn, q }, activeController?.signal);
        if (seq !== openSeq || myQuickSeq !== quickSearchSeq || !dlg.open || !resSlot) return;
        const offers = data && data.ok !== false && data.configured !== false ? getValidOffers(data) : [];
        if (offers.some((o) => o.affiliated === true)) {
          state.quickAffiliated = true;
          updateFooterAffiliateNotice(dlg, state);
        }
        const renderQuick = (expanded) => {
          if (!resSlot.isConnected) return;
          resSlot.innerHTML = `
            <div class="pm-quick-box">
              ${renderOffersHtml(offers.length ? data : { offers: [] }, raw, expanded)}
              ${renderAltLinksHtml(state.course.inst, raw, false)}
            </div>
          `;
          resSlot.querySelectorAll('.pm-offer-thumb').forEach((img) => {
            img.addEventListener('error', () => img.remove(), { once: true });
          });
          resSlot.querySelector('[data-pm-expand-offers]')?.addEventListener('click', () => renderQuick(true));
        };
        renderQuick(false);
      } catch {
        if (seq !== openSeq || myQuickSeq !== quickSearchSeq || !dlg.open || !resSlot) return;
        resSlot.innerHTML = `<div class="pm-quick-box">
          ${renderOffersHtml({ offers: [] }, raw, false)}
          ${renderAltLinksHtml(state.course.inst, raw, false)}
        </div>`;
      }
    });
  }

  function updateHeaderLinks(dlg, state) {
    const linkEl = dlg.querySelector('#pm-emnebase-link');
    if (linkEl) {
      linkEl.setAttribute('href', buildEmnebaseUrl(state.course.emnebaseId, state.course.displayCode));
    }
    const schoolEl = dlg.querySelector('#pm-school-pill');
    if (schoolEl && state.course.school) {
      schoolEl.textContent = state.course.school;
      schoolEl.hidden = false;
    }
  }

  function renderAllSections(dlg, state, seq) {
    renderSummaryBar(dlg, state);
    renderTermPills(dlg, state, seq);
    renderDiffBanner(dlg, state);
    renderOfficialLinks(dlg, state);
    renderBooksList(dlg, state, seq);
    updateFooterAffiliateNotice(dlg, state);
  }

  async function loadLivePensum(dlg, state, seq, signal) {
    const { inst, apiCode, apiDbhCode } = state.course;
    if (!Object.hasOwn(INST_META, inst) || (!apiCode && !apiDbhCode)) {
      state.loadingPensum = false;
      renderAllSections(dlg, state, seq);
      return;
    }

    let primaryData = null;
    let fallbackData = null;

    try {
      if (apiCode) {
        primaryData = await fetchPensumFromApi(inst, apiCode, signal).catch(() => null);
      }
      if (seq !== openSeq || !dlg.open) return;

      const primaryTerms = normalizeTerms(primaryData?.terms);
      const primaryHasBooks = primaryTerms.some((t) => t.books.length > 0);

      const fallbackCode = state.course.apiDbhCode || apiDbhCode;
      if (!primaryHasBooks && fallbackCode && fallbackCode !== apiCode) {
        fallbackData = await fetchPensumFromApi(inst, fallbackCode, signal).catch(() => null);
      }
      if (seq !== openSeq || !dlg.open) return;

      const fallbackTerms = normalizeTerms(fallbackData?.terms);
      const fallbackHasBooks = fallbackTerms.some((t) => t.books.length > 0);

      const chosen = primaryHasBooks ? primaryData : (fallbackHasBooks ? fallbackData : (primaryData || fallbackData));
      const chosenTerms = primaryHasBooks ? primaryTerms : (fallbackHasBooks ? fallbackTerms : []);

      // Merge official links (prefer chosen, fill gaps from primary/preloaded)
      const chosenLinks = normalizeOfficialLinks(chosen?.officialLinks);
      const primaryLinks = normalizeOfficialLinks(primaryData?.officialLinks);
      state.officialLinks = {
        readingListUrl: chosenLinks.readingListUrl || primaryLinks.readingListUrl || state.officialLinks.readingListUrl,
        currentCurriculumUrl: chosenLinks.currentCurriculumUrl || primaryLinks.currentCurriculumUrl || state.officialLinks.currentCurriculumUrl,
        previousCurriculumUrl: chosenLinks.previousCurriculumUrl || primaryLinks.previousCurriculumUrl || state.officialLinks.previousCurriculumUrl,
      };

      if (chosen?.school && !state.course.school) {
        state.course.school = String(chosen.school).trim();
        updateHeaderLinks(dlg, state);
      }

      if (chosenTerms.length > 0) {
        mergePreloadedOerHints(chosenTerms, state.preloadedBooks);
        state.terms = chosenTerms;
        if (!(state.userSelectedTerm && state.activeTermIdx >= 0 && state.activeTermIdx < chosenTerms.length)) {
          const curIdx = chosenTerms.findIndex((t) => t.isCurrent);
          state.activeTermIdx = curIdx >= 0 ? curIdx : 0;
        }
        const liveDiff = normalizeYearDiff(chosen?.yearDiff);
        if (liveDiff) state.yearDiff = liveDiff;
        state.sourceLabel = String(chosen?.sourceLabel || chosen?.source || 'Official curriculum').trim();
        state.note = String(chosen?.note || '').trim();
      } else if (chosen?.note && !state.terms.length) {
        state.note = String(chosen.note).trim();
      }
    } finally {
      if (seq === openSeq && dlg.open) {
        state.loadingPensum = false;
        renderAllSections(dlg, state, seq);
        renderQuickSearch(dlg, state, seq);
        autoFetchActiveTermPrices(dlg, state, seq);
      }
    }
  }

  function open(opts = {}) {
    const seq = ++openSeq;
    quickSearchSeq += 1;
    if (activeController) {
      try { activeController.abort(); } catch {}
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    activeController = controller;

    const dlg = ensureDialog();

    const rawCode = String(opts?.code || '').trim();
    const rawDbhCode = String(opts?.dbhCode || '').trim();
    const resolvedInst = resolveInst(opts?.inst, opts?.school);
    const dbhEntry = window.StudyMajorTracks?.getDbhEntry?.(rawCode, resolvedInst, rawDbhCode) || null;
    const inst = dbhEntry?.inst || resolvedInst || '';
    const school = String(
      opts?.school || dbhEntry?.school || (Object.hasOwn(INST_META, inst) ? INST_META[inst].short : '') || ''
    ).trim();
    const displayCode = rawCode || dbhEntry?.code || rawDbhCode || '';
    const apiCode = normalizeApiCode(rawCode || dbhEntry?.code || rawDbhCode);
    const apiDbhCode = normalizeApiCode(rawDbhCode || dbhEntry?.code);
    const name = String(opts?.name || dbhEntry?.name || displayCode || 'Course Reading List').trim();
    const rawTermHint = String(opts?.termHint || '').trim();
    const termHint = formatTermHint(rawTermHint);

    const preloaded = window.StudyMajorTracks?.getPensumSummary?.(inst, rawCode, rawDbhCode) || null;
    const preData = preloadedSummaryToData(preloaded);
    const emnebaseId = preloaded?.emnebaseId || dbhEntry?.id || '';
    const canFetchLive = Boolean(Object.hasOwn(INST_META, inst) && (apiCode || apiDbhCode));

    const state = {
      course: {
        inst,
        school,
        displayCode,
        apiCode,
        apiDbhCode,
        name,
        rawTermHint,
        termHint,
        emnebaseId,
      },
      loadingPensum: canFetchLive,
      liveFetchStarted: canFetchLive,
      userSelectedTerm: false,
      sourceLabel: preData?.sourceLabel || '',
      terms: preData?.terms || [],
      activeTermIdx: 0,
      yearDiff: preData?.yearDiff || null,
      officialLinks: preData?.officialLinks || {
        readingListUrl: '',
        currentCurriculumUrl: '',
        previousCurriculumUrl: '',
      },
      note: preData?.note || '',
      preloadedBooks: Array.isArray(preloaded?.books) ? preloaded.books : [],
      bookPrices: new Map(),
      quickAffiliated: false,
    };
    currentState = state;

    const emnebaseHref = buildEmnebaseUrl(emnebaseId, displayCode);

    dlg.innerHTML = `
      <div class="pm-head">
        <div class="pm-head-main">
          <div class="pm-head-badges">
            ${displayCode ? `<span class="course-code-pill pm-code-pill">${esc(displayCode)}</span>` : ''}
            <span class="pm-school-pill" id="pm-school-pill"${school ? '' : ' hidden'}>${esc(school)}</span>
            ${termHint ? `<span class="pm-term-hint-pill" id="pm-term-hint-pill">${esc(termHint)}</span>` : ''}
          </div>
          <h2 id="study-pensum-title" class="pm-title">${esc(name)}</h2>
        </div>
        <div class="pm-head-actions">
          <a class="ghost-btn pm-emnebase-btn" id="pm-emnebase-link" href="${esc(emnebaseHref)}">${esc(tr('Open in Emnebase ↗', 'Åpne i Emnebase ↗'))}</a>
          <button type="button" class="ghost-btn pm-close-btn" id="pm-close-btn" aria-label="${esc(tr('Close reading list modal', 'Lukk pensumvindu'))}">${esc(tr('Close', 'Lukk'))}</button>
        </div>
      </div>

      <div class="pm-body">
        <div id="pm-summary-slot" aria-live="polite"></div>
        <div id="pm-terms-slot"></div>
        <div id="pm-diff-slot"></div>
        <div id="pm-links-slot"></div>
        <div id="pm-books-slot"></div>
        <div id="pm-quick-search-slot"></div>
      </div>

      <div class="pm-foot">
        <span id="pm-foot-note" class="muted pm-foot-note">${esc(tr('Tip: Check Oria for free university library copies before buying new.', 'Tips: Sjekk Oria for gratis bibliotekeksemplar før du kjøper ny bok.'))}</span>
        <button type="button" class="ghost-btn" id="pm-foot-close-btn">${esc(tr('Close', 'Lukk'))}</button>
      </div>
    `;

    dlg.querySelector('#pm-close-btn')?.addEventListener('click', () => dlg.close());
    dlg.querySelector('#pm-foot-close-btn')?.addEventListener('click', () => dlg.close());

    renderAllSections(dlg, state, seq);
    renderQuickSearch(dlg, state, seq);

    if (!dlg.open) dlg.showModal();

    // If preloaded books already exist, kick off live Norli/ARK prices immediately at 0ms
    if (state.terms.length > 0) {
      autoFetchActiveTermPrices(dlg, state, seq);
    }

    // Opportunistically finish loading local emnebase index if it wasn't ready yet
    if (!dbhEntry && window.StudyMajorTracks?.ensureDbhIndex) {
      window.StudyMajorTracks.ensureDbhIndex()
        .then((ok) => {
          if (!ok || seq !== openSeq || !dlg.open) return;
          const lateInst = resolvedInst || resolveInst(opts?.inst, opts?.school);
          const lateEntry = window.StudyMajorTracks.getDbhEntry?.(rawCode, lateInst, rawDbhCode) || null;
          if (!state.course.inst && lateInst) state.course.inst = lateInst;
          if (lateEntry) {
            if (!state.course.emnebaseId && lateEntry.id) state.course.emnebaseId = lateEntry.id;
            if (!state.course.inst && lateEntry.inst) state.course.inst = lateEntry.inst;
            if (!state.course.apiDbhCode && lateEntry.code) {
              state.course.apiDbhCode = normalizeApiCode(lateEntry.code);
            }
            if (!state.course.school) {
              state.course.school = String(
                lateEntry.school || (Object.hasOwn(INST_META, state.course.inst) ? INST_META[state.course.inst].short : '') || ''
              ).trim();
            }
            updateHeaderLinks(dlg, state);
          } else if (state.course.inst && !state.course.school && Object.hasOwn(INST_META, state.course.inst)) {
            state.course.school = INST_META[state.course.inst].short;
            updateHeaderLinks(dlg, state);
          }

          let shouldRender = false;
          let addedPreloadedTerms = false;
          const latePre = window.StudyMajorTracks.getPensumSummary?.(state.course.inst, rawCode, rawDbhCode);
          const latePreData = preloadedSummaryToData(latePre);
          if (latePreData) {
            const prevLinks = state.officialLinks;
            const mergedLinks = {
              readingListUrl: prevLinks.readingListUrl || latePreData.officialLinks.readingListUrl,
              currentCurriculumUrl: prevLinks.currentCurriculumUrl || latePreData.officialLinks.currentCurriculumUrl,
              previousCurriculumUrl: prevLinks.previousCurriculumUrl || latePreData.officialLinks.previousCurriculumUrl,
            };
            if (
              mergedLinks.readingListUrl !== prevLinks.readingListUrl
              || mergedLinks.currentCurriculumUrl !== prevLinks.currentCurriculumUrl
              || mergedLinks.previousCurriculumUrl !== prevLinks.previousCurriculumUrl
            ) {
              state.officialLinks = mergedLinks;
              shouldRender = true;
            }
            if (!state.terms.length && latePreData.terms.length) {
              state.terms = latePreData.terms;
              state.preloadedBooks = Array.isArray(latePre?.books) ? latePre.books : [];
              if (!state.yearDiff && latePreData.yearDiff) state.yearDiff = latePreData.yearDiff;
              if (!state.sourceLabel) state.sourceLabel = latePreData.sourceLabel;
              shouldRender = true;
              addedPreloadedTerms = true;
            } else if (!state.preloadedBooks.length && Array.isArray(latePre?.books) && latePre.books.length) {
              state.preloadedBooks = latePre.books;
            }
          }

          const shouldStartLive = Boolean(
            !state.liveFetchStarted
            && Object.hasOwn(INST_META, state.course.inst)
            && (state.course.apiCode || state.course.apiDbhCode)
          );
          if (shouldStartLive) {
            state.loadingPensum = true;
            state.liveFetchStarted = true;
            shouldRender = true;
          }

          if (shouldRender) {
            renderAllSections(dlg, state, seq);
            if (addedPreloadedTerms) {
              renderQuickSearch(dlg, state, seq);
              autoFetchActiveTermPrices(dlg, state, seq);
            }
          }
          if (shouldStartLive) {
            loadLivePensum(dlg, state, seq, controller?.signal);
          }
        })
        .catch(() => {});
    }

    // Live curriculum + year-over-year diff fetch from Cloudflare Worker
    if (canFetchLive) {
      loadLivePensum(dlg, state, seq, controller?.signal);
    }
  }

  window.addEventListener('studyos:langchange', () => {
    const dlg = document.getElementById(DIALOG_ID);
    if (!dlg?.open || !currentState) return;
    const hintEl = dlg.querySelector('#pm-term-hint-pill');
    if (hintEl && currentState.course?.rawTermHint) {
      hintEl.textContent = formatTermHint(currentState.course.rawTermHint);
    }
    const emneLink = dlg.querySelector('#pm-emnebase-link');
    if (emneLink) emneLink.textContent = tr('Open in Emnebase ↗', 'Åpne i Emnebase ↗');
    const closeBtn = dlg.querySelector('#pm-close-btn');
    if (closeBtn) {
      closeBtn.textContent = tr('Close', 'Lukk');
      closeBtn.setAttribute('aria-label', tr('Close reading list modal', 'Lukk pensumvindu'));
    }
    const footClose = dlg.querySelector('#pm-foot-close-btn');
    if (footClose) footClose.textContent = tr('Close', 'Lukk');
    renderAllSections(dlg, currentState, openSeq);
    updateQuickSearchHeading(dlg, currentState);
  });

  return { open };
})();
