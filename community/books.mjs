// Live Norwegian bookstore NOK price aggregator backed by the official Adtraction Partner API.
// Stores: Norli (1437273961) and ARK (1431792447).
// Zero npm dependencies; degrades silently on missing token or upstream errors.

const ADTRACTION_PRODUCTS_URL = 'https://api.adtraction.net/v2/partner/products/';
const ADTRACTION_PROGRAMS_URL = 'https://api.adtraction.net/v3/partner/programs/';
const DEFAULT_ADTRACTION_CHANNEL_ID = 2137904320;
const STORE_PROGRAM_IDS = '1437273961,1431792447';
const STORES_CHECKED = Object.freeze(['Norli', 'ARK']);

const PRODUCTS_TIMEOUT_MS = 7_000;
const PROGRAMS_TIMEOUT_MS = 4_000;
const APPROVED_CACHE_TTL_MS = 3_600_000; // 1 hour per Worker isolate
const EDGE_CACHE_CONTROL = 'public, max-age=21600'; // 6 hours
const MAX_OFFERS = 10;

const STORE_META = Object.freeze({
  '1437273961': Object.freeze({ programId: 1437273961, store: 'Norli', domain: 'norli.no' }),
  '1431792447': Object.freeze({ programId: 1431792447, store: 'ARK', domain: 'ark.no' }),
});

const ALLOWED_TRACKING_HOSTS = new Set([
  'track.adtraction.com',
  'at.adtraction.com',
  'adtr.co',
  'adtraction.com',
  'www.adtraction.com',
]);

const ALLOWED_BOOK_URL_HOSTS = new Set([
  'norli.no',
  'www.norli.no',
  'ark.no',
  'www.ark.no',
  ...ALLOWED_TRACKING_HOSTS,
]);

const ALLOWED_BOOK_IMAGE_HOSTS = new Set([
  'www.norli.no',
  'norli.no',
  'www.ark.no',
  'ark.no',
  'images.cdn.europe-west1.gcp.commercetools.com',
  'adtraction.com',
  'www.adtraction.com',
]);

const BOOK_QUERY_STOPWORDS = new Set([
  // English
  'the', 'and', 'for', 'with', 'from', 'into', 'of', 'in', 'to', 'on', 'an', 'at', 'by', 'as', 'is', 'are', 'or', 'not',
  // Norwegian
  'og', 'i', 'til', 'med', 'av', 'om', 'en', 'et', 'ei', 'den', 'det', 'de', 'som', 'på', 'ved', 'fra', 'hos', 'mot',
  'over', 'under', 'inn', 'ut', 'er', 'var', 'har', 'kan', 'skal', 'vil', 'ikke', 'eller',
]);

// Leading Norwegian university course codes like "EXC 3430 ", "EBA1181 ", "TMA4100 - ", "STK-MAT1110 "
const COURSE_CODE_PREFIX_RE = /^[A-Za-zÆØÅæøå]{2,5}(?:-[A-Za-zÆØÅæøå]{2,4})?[\s-]?\d{3,4}[A-Za-z]?(?:\s*[-–—:|/]\s*|\s+)(.+)$/;
const LUCENE_SPECIAL_RE = /[":()*+\-\\[\]{}^~!?]+|&&|\|\|/g;
const STANDALONE_BOOL_RE = /(^|\s)(?:AND|OR|NOT)(?=\s|$)/g;
const TOKEN_RE = /[\p{L}\p{N}]+/gu;
const ISBN13_RE = /^97[89]\d{10}$/;
const ISBN13_IN_URL_RE = /(?:^|[^\d])(97[89]\d{10})(?=$|[^\d])/g;
const ACADEMIC_CATEGORY_RE = /fagb[øo]k|pensum|studie|l[æa]rebok|textbook|academic|universitet|h[øo]yskole|[øo]konomi|matematikk|jus|medisin|teknologi|informatikk|samfunns|finans|regnskap/i;
const GENERAL_BOOK_CATEGORY_RE = /b[øo]k|book|litteratur|pocket|innbundet|heftet|e-?bok/i;
const NON_BOOK_CATEGORY_RE = /leker|spill|kontor|penn|sekk|veske|kopp|puslespill|kalender|gaveartikler/i;

// Per-isolate 1-hour cache of approved Adtraction program tracking URLs (no user/request state)
const approvedProgramsCache = new Map();

export function resetApprovedProgramsCache() {
  approvedProgramsCache.clear();
}

export function normalizeIsbn13(raw) {
  if (raw === null || raw === undefined) return '';
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.length > 32) return '';
  const withoutLabel = trimmed.replace(/^isbn(?:-?13)?[:\s]*/i, '').trim();
  if (!/^[\d\s-]+$/.test(withoutLabel)) return '';
  const digits = withoutLabel.replace(/[\s-]+/g, '');
  return ISBN13_RE.test(digits) ? digits : '';
}

export function stripCourseCodePrefix(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  if (!trimmed) return '';
  const match = trimmed.match(COURSE_CODE_PREFIX_RE);
  if (!match) return trimmed;
  const remainder = match[1].trim();
  return remainder.length >= 2 ? remainder : trimmed;
}

export function sanitizeBookQuery(raw) {
  if (typeof raw !== 'string') return '';
  let s = raw
    .slice(0, 500)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(LUCENE_SPECIAL_RE, ' ');
  let prev;
  do {
    prev = s;
    s = s.replace(STANDALONE_BOOL_RE, '$1');
  } while (s !== prev);
  return s.replace(/\s+/g, ' ').trim().slice(0, 120).trim();
}

function sanitizeHttpsAllowlistedUrl(raw, allowedHosts) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f\s]/.test(trimmed)) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    if (u.port && u.port !== '443') return '';
    if (!allowedHosts.has(u.hostname.toLowerCase())) return '';
    return u.toString();
  } catch {
    return '';
  }
}

export function sanitizeBookUrl(raw) {
  return sanitizeHttpsAllowlistedUrl(raw, ALLOWED_BOOK_URL_HOSTS);
}

export function sanitizeBookImageUrl(raw) {
  return sanitizeHttpsAllowlistedUrl(raw, ALLOWED_BOOK_IMAGE_HOSTS);
}

function sanitizeTrackingUrl(raw) {
  return sanitizeHttpsAllowlistedUrl(raw, ALLOWED_TRACKING_HOSTS);
}

export function buildAdtractionDeepLink(trackingUrl, productUrl) {
  const cleanTracking = sanitizeTrackingUrl(trackingUrl);
  const cleanProduct = sanitizeBookUrl(productUrl);
  if (!cleanTracking || !cleanProduct) return '';
  try {
    const u = new URL(cleanTracking);
    u.searchParams.set('url', cleanProduct);
    return sanitizeBookUrl(u.toString());
  } catch {
    return '';
  }
}

function cleanTextField(raw, maxLen) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, maxLen);
}

function tokenizeLower(text) {
  if (typeof text !== 'string' || !text) return [];
  const matches = text.toLowerCase().match(TOKEN_RE);
  return matches || [];
}

function extractQueryTokens(query) {
  const all = tokenizeLower(query);
  const primary = [];
  const seen = new Set();
  for (const t of all) {
    if (t.length >= 3 && !BOOK_QUERY_STOPWORDS.has(t) && !seen.has(t)) {
      seen.add(t);
      primary.push(t);
    }
  }
  if (primary.length > 0) return primary;
  const fallback = [];
  for (const t of all) {
    if (t.length >= 2 && !BOOK_QUERY_STOPWORDS.has(t) && !seen.has(t)) {
      seen.add(t);
      fallback.push(t);
    }
  }
  return fallback;
}

function collectProductIsbns(item) {
  const found = [];
  const add = (val) => {
    const n = normalizeIsbn13(val);
    if (n && !found.includes(n)) found.push(n);
  };
  add(item?.ean);
  add(item?.sku);
  add(item?.manufacturerArticleNumber);
  if (typeof item?.productUrl === 'string' && item.productUrl) {
    const urlMatches = [...item.productUrl.matchAll(ISBN13_IN_URL_RE)].map((m) => m[1]);
    for (let i = urlMatches.length - 1; i >= 0; i--) {
      add(urlMatches[i]);
    }
  }
  return found;
}

function resolveStoreMeta(item, sanitizedDirectUrl) {
  const pid = String(item?.programId ?? '').trim();
  if (pid) return STORE_META[pid] || null;
  if (sanitizedDirectUrl) {
    try {
      const host = new URL(sanitizedDirectUrl).hostname.toLowerCase();
      if (host === 'norli.no' || host === 'www.norli.no') return STORE_META['1437273961'];
      if (host === 'ark.no' || host === 'www.ark.no') return STORE_META['1431792447'];
    } catch {}
  }
  return null;
}

function lookupApprovedTracking(approvedTracking, programId) {
  if (!approvedTracking) return '';
  const pidStr = String(programId);
  if (approvedTracking instanceof Map) {
    return approvedTracking.get(pidStr) || approvedTracking.get(Number(programId)) || '';
  }
  if (typeof approvedTracking === 'object') {
    return approvedTracking[pidStr] || approvedTracking[Number(programId)] || '';
  }
  return '';
}

function parseInStock(raw) {
  if (raw === undefined || raw === null) return true;
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    return lower !== 'false' && lower !== '0' && lower !== 'no' && lower !== 'out_of_stock';
  }
  return Boolean(raw);
}

function computeTitleRelevance(productName, productCategory, queryTokens) {
  if (!queryTokens.length) return { matchedWeight: 0, score: 0 };
  const titleTokens = tokenizeLower(productName);
  if (!titleTokens.length) return { matchedWeight: 0, score: 0 };
  const titleSet = new Set(titleTokens);

  let matchedWeight = 0;
  for (const qt of queryTokens) {
    if (titleSet.has(qt)) {
      matchedWeight += 1;
      continue;
    }
    if (qt.length >= 5) {
      let bestPartial = 0;
      for (const tt of titleTokens) {
        if (tt.startsWith(qt) || (qt.length >= 6 && tt.includes(qt))) {
          bestPartial = 0.75;
          break;
        }
      }
      matchedWeight += bestPartial;
    }
  }

  if (matchedWeight <= 0) return { matchedWeight: 0, score: 0 };

  let categoryBoost = 0;
  const cat = String(productCategory || '');
  if (cat) {
    if (ACADEMIC_CATEGORY_RE.test(cat)) categoryBoost = 0.35;
    else if (GENERAL_BOOK_CATEGORY_RE.test(cat)) categoryBoost = 0.15;
    else if (NON_BOOK_CATEGORY_RE.test(cat)) categoryBoost = -0.25;
  }

  return {
    matchedWeight,
    score: (matchedWeight / queryTokens.length) + categoryBoost,
  };
}

export function normalizeAndRankOffers(rawProducts, {
  isbn = '',
  query = '',
  approvedTracking = null,
  limit = MAX_OFFERS,
} = {}) {
  if (!Array.isArray(rawProducts) || rawProducts.length === 0) return [];
  const targetIsbn = normalizeIsbn13(isbn);
  const queryTokens = targetIsbn ? [] : extractQueryTokens(query);
  if (!targetIsbn && queryTokens.length === 0) return [];

  const cap = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 50) : MAX_OFFERS;
  const deduped = new Map();

  for (const item of rawProducts) {
    if (!item || typeof item !== 'object') continue;

    if (item.currency && String(item.currency).trim().toUpperCase() !== 'NOK') continue;

    const rawPrice = Number(item.productPrice);
    if (!Number.isFinite(rawPrice) || rawPrice <= 0) continue;
    const priceNok = Math.round(rawPrice);
    if (priceNok <= 0) continue;

    const rawOldPrice = Number(item.oldPrice);
    const roundedOld = Number.isFinite(rawOldPrice) && rawOldPrice > rawPrice
      ? Math.round(rawOldPrice)
      : null;
    const oldPriceNok = roundedOld && roundedOld > priceNok ? roundedOld : null;
    const savingsNok = oldPriceNok ? oldPriceNok - priceNok : 0;

    const directUrl = sanitizeBookUrl(item.productUrl);
    if (!directUrl) continue;

    const storeMeta = resolveStoreMeta(item, directUrl);
    if (!storeMeta) continue;

    const title = cleanTextField(item.productName, 180);
    if (!title) continue;

    const category = cleanTextField(item.productCategory, 120);
    const publisher = cleanTextField(item.brand, 100);
    const productIsbns = collectProductIsbns(item);

    let relevanceScore = 1;
    let resolvedIsbn = productIsbns[0] || '';
    if (targetIsbn) {
      if (!productIsbns.includes(targetIsbn)) continue;
      resolvedIsbn = targetIsbn;
    } else {
      const rel = computeTitleRelevance(title, category, queryTokens);
      if (rel.matchedWeight <= 0) continue;
      relevanceScore = rel.score;
    }

    const trackingUrl = lookupApprovedTracking(approvedTracking, storeMeta.programId);
    const deepLink = trackingUrl ? buildAdtractionDeepLink(trackingUrl, directUrl) : '';
    const buyUrl = sanitizeBookUrl(deepLink || directUrl);
    if (!buyUrl) continue;
    const affiliated = Boolean(deepLink && buyUrl === deepLink);

    const imageUrl = sanitizeBookImageUrl(item.imageUrl);
    const inStock = parseInStock(item.inStock);

    const candidate = {
      offer: {
        store: storeMeta.store,
        programId: storeMeta.programId,
        title,
        isbn: resolvedIsbn,
        priceNok,
        oldPriceNok,
        savingsNok,
        currency: 'NOK',
        inStock,
        buyUrl,
        imageUrl,
        affiliated,
        category,
        publisher,
      },
      relevanceScore,
    };

    const dedupeKey = `${storeMeta.programId}:${resolvedIsbn || title.toLowerCase()}`;
    const existing = deduped.get(dedupeKey);
    if (!existing) {
      deduped.set(dedupeKey, candidate);
    } else {
      const better =
        (candidate.offer.inStock !== existing.offer.inStock && candidate.offer.inStock) ||
        (candidate.offer.inStock === existing.offer.inStock && (
          candidate.offer.priceNok < existing.offer.priceNok ||
          (candidate.offer.priceNok === existing.offer.priceNok && candidate.relevanceScore > existing.relevanceScore) ||
          (candidate.offer.priceNok === existing.offer.priceNok && candidate.relevanceScore === existing.relevanceScore && Boolean(candidate.offer.imageUrl) && !existing.offer.imageUrl)
        ));
      if (better) deduped.set(dedupeKey, candidate);
    }
  }

  let ranked = [...deduped.values()];

  // In title mode, select the top relevant matches before final price sorting
  if (!targetIsbn && ranked.length > cap) {
    ranked.sort((a, b) => (
      (b.relevanceScore - a.relevanceScore) ||
      ((b.offer.inStock ? 1 : 0) - (a.offer.inStock ? 1 : 0)) ||
      (a.offer.priceNok - b.offer.priceNok)
    ));
    ranked = ranked.slice(0, cap);
  }

  // Final sort: inStock descending -> priceNok ascending -> relevance descending -> store name
  ranked.sort((a, b) => (
    ((b.offer.inStock ? 1 : 0) - (a.offer.inStock ? 1 : 0)) ||
    (a.offer.priceNok - b.offer.priceNok) ||
    (b.relevanceScore - a.relevanceScore) ||
    a.offer.store.localeCompare(b.offer.store)
  ));

  return ranked.slice(0, cap).map((r) => r.offer);
}

function getEdgeCache() {
  try {
    return typeof caches !== 'undefined' && caches?.default ? caches.default : null;
  } catch {
    return null;
  }
}

function buildCanonicalCacheKey(isbn, query) {
  const u = new URL('https://studyos.internal/books/prices');
  if (isbn) u.searchParams.set('isbn', isbn);
  if (query) u.searchParams.set('q', query.toLowerCase());
  return new Request(u.toString(), { method: 'GET' });
}

function buildJsonResponse(reply, data, status = 200, cacheControl = null) {
  const base = reply(data, status);
  if (!cacheControl) return base;
  const nextHeaders = new Headers(base.headers);
  nextHeaders.set('Cache-Control', cacheControl);
  return new Response(base.body, { status: base.status, headers: nextHeaders });
}

async function fetchAdtractionProducts({ fetchImpl, apiToken, body }) {
  try {
    const res = await fetchImpl(ADTRACTION_PRODUCTS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'Accept': 'application/json',
        'X-Token': apiToken,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PRODUCTS_TIMEOUT_MS),
    });
    if (!res || !res.ok) return { ok: false, products: [] };
    const json = await res.json();
    const products = Array.isArray(json)
      ? json
      : Array.isArray(json?.products)
        ? json.products
        : Array.isArray(json?.data)
          ? json.data
          : null;
    if (!products) return { ok: false, products: [] };
    return { ok: true, products };
  } catch {
    return { ok: false, products: [] };
  }
}

async function getApprovedProgramTracking({ fetchImpl, apiToken, env, now = Date.now() }) {
  const parsedChannel = Number(env?.ADTRACTION_CHANNEL_ID);
  const channelId = Number.isSafeInteger(parsedChannel) && parsedChannel > 0
    ? parsedChannel
    : DEFAULT_ADTRACTION_CHANNEL_ID;
  const cacheKey = `${channelId}:${apiToken}`;
  const cached = approvedProgramsCache.get(cacheKey);
  if (cached && now - cached.fetchedAt < APPROVED_CACHE_TTL_MS) {
    return cached.map;
  }

  try {
    const res = await fetchImpl(ADTRACTION_PROGRAMS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'Accept': 'application/json',
        'X-Token': apiToken,
      },
      body: JSON.stringify({
        market: 'NO',
        channelId,
        approvalStatus: 1,
      }),
      signal: AbortSignal.timeout(PROGRAMS_TIMEOUT_MS),
    });
    if (!res || !res.ok) return cached?.map || new Map();
    const list = await res.json();
    const map = new Map();
    if (Array.isArray(list)) {
      for (const prog of list) {
        const pid = String(prog?.programId ?? '').trim();
        const trackingUrl = sanitizeTrackingUrl(prog?.trackingURL || prog?.trackingUrl || '');
        if (pid && STORE_META[pid] && trackingUrl) {
          map.set(pid, trackingUrl);
        }
      }
    }
    if (approvedProgramsCache.size >= 8) approvedProgramsCache.clear();
    approvedProgramsCache.set(cacheKey, { fetchedAt: now, map });
    return map;
  } catch {
    return cached?.map || new Map();
  }
}

export async function handlePublicBooks({ request, url, env, reply, fetchImpl = fetch, ctx = null }) {
  if (request.method !== 'GET') {
    return reply({ error: 'Method not allowed.' }, 405);
  }

  const rawIsbn = url.searchParams.get('isbn') || '';
  const rawQ = url.searchParams.get('q') || '';

  let isbn = normalizeIsbn13(rawIsbn);
  const qAsIsbn = normalizeIsbn13(rawQ);
  if (!isbn && qAsIsbn) isbn = qAsIsbn;
  const query = qAsIsbn ? '' : sanitizeBookQuery(stripCourseCodePrefix(rawQ));

  if (!isbn && query.length < 2) {
    return reply({ error: 'Provide a valid book title (min 2 chars) or 13-digit ISBN.' }, 400);
  }

  const apiToken = typeof env?.ADTRACTION_API_TOKEN === 'string' ? env.ADTRACTION_API_TOKEN.trim() : '';
  if (!apiToken) {
    return reply({
      ok: true,
      configured: false,
      source: 'adtraction',
      query,
      isbn,
      offers: [],
      storesChecked: [...STORES_CHECKED],
      cachedAt: new Date().toISOString(),
    }, 200);
  }

  const edgeCache = getEdgeCache();
  const cacheKey = edgeCache ? buildCanonicalCacheKey(isbn, query) : null;
  if (edgeCache && cacheKey) {
    try {
      const hit = await edgeCache.match(cacheKey);
      if (hit) {
        const cachedPayload = await hit.json();
        if (cachedPayload && typeof cachedPayload === 'object' && cachedPayload.ok === true) {
          return buildJsonResponse(reply, cachedPayload, 200, EDGE_CACHE_CONTROL);
        }
      }
    } catch {}
  }

  const makeDegraded = () => reply({
    ok: true,
    configured: true,
    degraded: true,
    source: 'adtraction',
    query,
    isbn,
    offers: [],
    storesChecked: [...STORES_CHECKED],
    cachedAt: new Date().toISOString(),
  }, 200);

  let offers = [];
  let matchMode = isbn ? 'isbn' : 'title';

  if (isbn) {
    const [isbnRes, approvedTracking] = await Promise.all([
      fetchAdtractionProducts({
        fetchImpl,
        apiToken,
        body: {
          keyword: `sku:${isbn} OR ean:${isbn}`,
          page: 0,
          pageSize: 12,
          programId: STORE_PROGRAM_IDS,
          market: 'NO',
          currency: 'NOK',
        },
      }),
      getApprovedProgramTracking({ fetchImpl, apiToken, env }),
    ]);

    if (!isbnRes.ok) return makeDegraded();

    offers = normalizeAndRankOffers(isbnRes.products, { isbn, query: '', approvedTracking });

    if (offers.length === 0 && query.length >= 3) {
      const titleRes = await fetchAdtractionProducts({
        fetchImpl,
        apiToken,
        body: {
          keyword: query,
          page: 0,
          pageSize: 20,
          programId: STORE_PROGRAM_IDS,
          market: 'NO',
          currency: 'NOK',
          inStock: true,
        },
      });
      if (!titleRes.ok) return makeDegraded();
      offers = normalizeAndRankOffers(titleRes.products, { isbn: '', query, approvedTracking });
      matchMode = 'title_fallback';
    }
  } else {
    const [titleRes, approvedTracking] = await Promise.all([
      fetchAdtractionProducts({
        fetchImpl,
        apiToken,
        body: {
          keyword: query,
          page: 0,
          pageSize: 20,
          programId: STORE_PROGRAM_IDS,
          market: 'NO',
          currency: 'NOK',
          inStock: true,
        },
      }),
      getApprovedProgramTracking({ fetchImpl, apiToken, env }),
    ]);

    if (!titleRes.ok) return makeDegraded();

    offers = normalizeAndRankOffers(titleRes.products, { isbn: '', query, approvedTracking });
  }

  const payload = {
    ok: true,
    configured: true,
    source: 'adtraction',
    query,
    isbn,
    matchMode,
    offers,
    storesChecked: [...STORES_CHECKED],
    cachedAt: new Date().toISOString(),
  };

  if (edgeCache && cacheKey) {
    try {
      const cacheResponse = new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': EDGE_CACHE_CONTROL,
        },
      });
      const putPromise = edgeCache.put(cacheKey, cacheResponse).catch(() => {});
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(putPromise);
      } else {
        await putPromise;
      }
    } catch {}
  }

  return buildJsonResponse(reply, payload, 200, EDGE_CACHE_CONTROL);
}
