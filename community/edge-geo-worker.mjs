/**
 * Cloudflare Edge GEO, CDN Caching & Security Headers Worker for https://studyos.no
 *
 * Activate once `studyos.no` nameservers point to a free Cloudflare DNS zone proxied
 * in front of GitHub Pages (`routes: ["studyos.no/*", "www.studyos.no/*"]`):
 *   1. Content negotiation: Serves the clean `.md` mirror (`text/markdown; charset=utf-8`) whenever
 *      a client/agent requests `Accept: text/markdown` on any of the 46 public HTML pages (`Vary: Accept`).
 *   2. Discovery headers: Adds `Link: <...md>; rel="alternate"; type="text/markdown"` on HTML pages
 *      so crawlers discover Markdown mirrors even from HTTP HEAD / headers alone.
 *   3. Immutable edge caching: Upgrades GitHub Pages' 10-minute `max-age=600` cap to
 *      `public, max-age=31536000, immutable` on content-hashed static assets (`?v=<hex>`).
 *   4. Defense-in-depth HTTP security headers on HTML responses (`HSTS`, `X-Content-Type-Options`,
 *      `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
 *   5. Privacy-safe AI crawler logging: Logs daily hit counts for ClaudeBot, PerplexityBot,
 *      OAI-SearchBot, GPTBot, Google-Extended, etc. into D1 (`ai_bot_daily_hits`) via `waitUntil`
 *      with zero IP addresses or PII stored.
 */

const AI_BOT_PATTERNS = [
  ['Claude-SearchBot', /Claude-SearchBot/i],
  ['Claude-User', /Claude-User/i],
  ['ClaudeBot', /ClaudeBot/i],
  ['Perplexity-User', /Perplexity-User/i],
  ['PerplexityBot', /PerplexityBot/i],
  ['OAI-SearchBot', /OAI-SearchBot/i],
  ['ChatGPT-User', /ChatGPT-User/i],
  ['GPTBot', /GPTBot/i],
  ['Google-Extended', /Google-Extended/i],
  ['Applebot-Extended', /Applebot-Extended/i],
  ['DeepSeekBot', /DeepSeek/i],
  ['CCBot', /CCBot/i],
];

const PUBLIC_MD_STATIC_PAGES = new Set([
  '/',
  '/index.html',
  '/bi-oslo.html',
  '/norsk.html',
  '/welcome.html',
  '/velkommen.html',
  '/emnebase.html',
  '/tidligere-eksamener.html',
  '/exchange-gpa-converter.html',
  '/python-sandbox.html',
  '/wiseflow-practice.html',
  '/bi-canvas-timeedit-sync.html',
  '/notes.html',
  '/universities.html',
  '/gpa-calculator.html',
  '/compare.html',
  '/privacy.html',
  '/terms.html',
]);

const PUBLIC_MD_PATTERN = /^\/(?:courses\/[a-z0-9-]+\.html|uni\/[a-z0-9-]+\.html|grades\/(?:[a-z]{2}\/)?[a-z0-9-]+\.html)$/;
const HASHED_ASSET_EXT_RE = /\.(?:css|js|mjs|wasm|png|jpe?g|webp|svg|woff2?|ico|mp4)$/i;
const HASHED_VERSION_RE = /^[a-f0-9]{6,16}$/i;

export function detectAiBot(ua) {
  if (!ua) return null;
  for (const [label, re] of AI_BOT_PATTERNS) {
    if (re.test(ua)) return label;
  }
  return null;
}

export function markdownMirrorPath(pathname) {
  if (pathname === '/' || pathname === '/index.html') return '/index.md';
  if ((PUBLIC_MD_STATIC_PAGES.has(pathname) || PUBLIC_MD_PATTERN.test(pathname)) && pathname.endsWith('.html')) {
    return pathname.slice(0, -5) + '.md';
  }
  return null;
}

export function isImmutableVersionedAsset(url) {
  if (!HASHED_ASSET_EXT_RE.test(url.pathname)) return false;
  if (url.pathname === '/offline-worker.js') return false;
  const v = url.searchParams.get('v') || '';
  return HASHED_VERSION_RE.test(v);
}

function applyHtmlSecurityHeaders(headers) {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

async function recordBotHit(db, bot, path, servedFormat) {
  if (!db) return;
  const now = new Date();
  const dayUtc = now.toISOString().slice(0, 10);
  const ts = now.toISOString();
  await db.prepare(
    `INSERT INTO ai_bot_daily_hits (day_utc, bot, path, served_format, hits, last_seen_at)
     VALUES (?, ?, ?, ?, 1, ?)
     ON CONFLICT(day_utc, bot, path, served_format)
     DO UPDATE SET hits = hits + 1, last_seen_at = excluded.last_seen_at`
  ).bind(dayUtc, bot, path.slice(0, 180), servedFormat, ts).run();
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const isRead = method === 'GET' || method === 'HEAD';
    const accept = request.headers.get('accept') || '';
    const ua = request.headers.get('user-agent') || '';
    const bot = detectAiBot(ua);
    const mdPath = isRead ? markdownMirrorPath(url.pathname) : null;
    const wantsMarkdown = Boolean(mdPath && /\btext\/markdown\b/i.test(accept));

    if (wantsMarkdown) {
      const mdUrl = new URL(mdPath, url.origin);
      const upstream = await fetch(mdUrl.toString(), {
        method,
        headers: { 'User-Agent': ua || 'Study-OS-Edge-GEO/2.0' },
      });
      if (upstream.ok) {
        const headers = new Headers(upstream.headers);
        headers.set('Content-Type', 'text/markdown; charset=utf-8');
        headers.set('Vary', 'Accept');
        headers.set('X-Markdown-Source', mdPath);
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
        if (bot && env?.DB) {
          ctx?.waitUntil?.(recordBotHit(env.DB, bot, url.pathname, 'markdown-negotiated').catch(() => {}));
        }
        return new Response(method === 'HEAD' ? null : upstream.body, {
          status: upstream.status,
          headers,
        });
      }
    }

    const response = await fetch(request);
    if (!isRead) return response;

    if (bot && env?.DB) {
      const fmt = url.pathname.endsWith('.md') || url.pathname === '/llms.txt' || url.pathname === '/llms-full.txt'
        ? 'markdown-direct'
        : 'html';
      ctx?.waitUntil?.(recordBotHit(env.DB, bot, url.pathname, fmt).catch(() => {}));
    }

    if (!response.ok) return response;

    const ct = (response.headers.get('content-type') || '').toLowerCase();
    const isHtml = ct.includes('text/html');
    const isImmutable = isImmutableVersionedAsset(url);

    if (!mdPath && !isHtml && !isImmutable) return response;

    const headers = new Headers(response.headers);
    if (isImmutable) {
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      headers.set('X-Content-Type-Options', 'nosniff');
    }
    if (isHtml) {
      applyHtmlSecurityHeaders(headers);
    }
    if (mdPath) {
      headers.append('Link', `<${url.origin}${mdPath}>; rel="alternate"; type="text/markdown"`);
      const existingVary = headers.get('Vary') || '';
      if (!/\baccept\b/i.test(existingVary)) {
        headers.set('Vary', existingVary ? `${existingVary}, Accept` : 'Accept');
      }
    }
    return new Response(method === 'HEAD' ? null : response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
