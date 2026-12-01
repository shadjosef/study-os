// Zero-dependency, GDPR/PII-scrubbed Sentry EU crash reporter for Cloudflare Workers.
// Pure Web APIs only (URL, crypto.randomUUID, fetch, AbortController, setTimeout).

const DEFAULT_MAX_LEN = 1024;
const HARD_MAX_LEN = 8192;
const DEFAULT_TIMEOUT_MS = 2500;
const MAX_STACK_FRAMES = 50;
const SDK_NAME = 'study-os-worker';
const SDK_VERSION = '1.0.0';

const PUBLIC_KEY_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const PROJECT_ID_PATH_PATTERN = /^\/(\d+)$/;

const COOKIE_HEADER_PATTERN = /\b((?:Set-)?Cookie)\s*:\s*[^\r\n]+/gi;
const BEARER_PATTERN = /\bBearer\s+[^\s"'`<>)}\]]+/gi;
const BASIC_AUTH_PATTERN = /\bBasic\s+[A-Za-z0-9+/=]{8,}/gi;
const AUTH_HEADER_PATTERN = /\b((?:Proxy-)?Authorization)\s*:\s*(?!Bearer\s+\[REDACTED\]|Basic\s+\[REDACTED\])[^\r\n]+/gi;
const QUERY_SECRET_PATTERN = /([?&;,\s"'(`]|^)((?:(?:access|id|refresh|api|sentry|session|auth|oauth|invite|recovery|link|member|archive|client|csrf)_?)?(?:token|code|key|proof|secret|password|pass)|cookie|session|sid|jwt|auth)=[^&\s"'`<>)}\];,]+/gi;
const SOC1_TOKEN_PATTERN = /soc1_[A-Za-z0-9_-]+/g;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g;
const URL_USERINFO_PATTERN = /(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const IPV4_MAPPED_V6_PATTERN = /(?<![A-Za-z0-9_:])::ffff:(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/gi;
const IPV6_CANDIDATE_PATTERN = /(?<![A-Za-z0-9_:])(?:[0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}(?![A-Za-z0-9_:])/g;
const IPV4_PATTERN = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;
const DISALLOWED_TAG_KEY_PATTERN = /^(?:__proto__|constructor|prototype|cookie|set-cookie|authorization|proxy-authorization|x-forwarded-for|cf-connecting-ip|true-client-ip|x-real-ip|ip|ip_address|email|user_email|token|password|secret)$/i;

function isValidIpv6Candidate(candidate) {
  if (!/[0-9a-fA-F]/.test(candidate)) return false;
  if (candidate.includes(':::')) return false;
  const doubleColonIdx = candidate.indexOf('::');
  if (doubleColonIdx !== -1) {
    // At most one '::' compression is valid in IPv6
    if (candidate.indexOf('::', doubleColonIdx + 2) !== -1) return false;
    const parts = candidate.split(':').filter(Boolean);
    return parts.length >= 1 && parts.length <= 7 && parts.every((p) => p.length <= 4);
  }
  // Uncompressed IPv6 must have exactly 8 non-empty 1..4-hex groups
  const parts = candidate.split(':');
  return parts.length === 8 && parts.every((p) => p.length >= 1 && p.length <= 4);
}

/**
 * Parse and strictly validate a Sentry DSN (HTTPS only, valid public key, numeric project ID).
 * Returns `{ dsn, endpoint, publicKey, host, projectId }` or `null`.
 */
export function parseSentryDsn(dsn) {
  if (typeof dsn !== 'string') return null;
  const trimmed = dsn.trim();
  if (!trimmed || /[\u0000-\u001f\u007f\s]/.test(trimmed)) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (!parsed.hostname || parsed.password || parsed.search || parsed.hash) return null;

  const publicKey = parsed.username;
  if (!publicKey || !PUBLIC_KEY_PATTERN.test(publicKey)) return null;

  const pathMatch = parsed.pathname.match(PROJECT_ID_PATH_PATTERN);
  if (!pathMatch) return null;

  const projectId = pathMatch[1];
  const host = parsed.host;
  const canonicalDsn = `https://${publicKey}@${host}/${projectId}`;
  const endpoint = `https://${host}/api/${projectId}/envelope/?sentry_key=${encodeURIComponent(publicKey)}&sentry_version=7`;

  return {
    dsn: canonicalDsn,
    endpoint,
    publicKey,
    host,
    projectId,
  };
}

/**
 * Scrub PII and credentials from arbitrary text and safely cap length.
 * Redacts Bearer/Basic/Authorization headers, cookies, query secret params,
 * soc1 tokens, standalone JWTs, URL credentials, emails, and IPv4/IPv6 addresses.
 */
export function scrubSentryText(str, maxLen = DEFAULT_MAX_LEN) {
  if (str === null || str === undefined) return '';
  const cap = Number.isInteger(maxLen) && maxLen > 0 ? Math.min(maxLen, HARD_MAX_LEN) : DEFAULT_MAX_LEN;
  const rawLimit = Math.max(cap * 4, 16_384);

  let text = String(str);
  if (text.length > rawLimit) {
    text = text.slice(0, rawLimit);
  }

  text = text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(COOKIE_HEADER_PATTERN, '$1: [REDACTED]')
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(BASIC_AUTH_PATTERN, 'Basic [REDACTED]')
    .replace(AUTH_HEADER_PATTERN, '$1: [REDACTED]')
    .replace(QUERY_SECRET_PATTERN, '$1$2=[REDACTED]')
    .replace(SOC1_TOKEN_PATTERN, '[REDACTED_TOKEN]')
    .replace(JWT_PATTERN, '[REDACTED_JWT]')
    .replace(URL_USERINFO_PATTERN, '$1[REDACTED]:[REDACTED]@')
    .replace(EMAIL_PATTERN, '[REDACTED_EMAIL]')
    .replace(IPV4_MAPPED_V6_PATTERN, '[REDACTED_IP]')
    .replace(IPV6_CANDIDATE_PATTERN, (m) => (isValidIpv6Candidate(m) ? '[REDACTED_IP]' : m))
    .replace(IPV4_PATTERN, '[REDACTED_IP]');

  if (text.length > cap) {
    return cap > 1 ? `${text.slice(0, cap - 1)}…` : text.slice(0, cap);
  }
  return text;
}

function cleanStackFilename(raw) {
  const withoutQuery = String(raw || '').trim().replace(/[?#].*$/, '');
  return scrubSentryText(withoutQuery, 300) || '<unknown>';
}

function isInternalFrame(filename) {
  return (
    filename.startsWith('node:') ||
    filename.startsWith('cloudflare:') ||
    filename === 'native' ||
    filename === '<anonymous>' ||
    filename === '<unknown>'
  );
}

/**
 * Parse a JS Error stack string into Sentry stacktrace frames,
 * ordered oldest (bottom of stack) to newest (top / crash site).
 */
function parseStackFrames(stack) {
  if (typeof stack !== 'string' || !stack) return [];
  const lines = stack.split('\n');
  const frames = [];

  for (let i = 0; i < lines.length && frames.length < MAX_STACK_FRAMES; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    let fn = '';
    let filename = '';
    let lineno;
    let colno;

    // V8 / Workers / Node: "at func (file:line:col)"
    let m = line.match(/^at\s+(?:async\s+)?([^\s(][^(]*?)\s+\((.+):(\d+):(\d+)\)$/);
    if (m) {
      fn = m[1];
      filename = m[2];
      lineno = Number(m[3]);
      colno = Number(m[4]);
    } else if ((m = line.match(/^at\s+(?:async\s+)?([^\s(][^(]*?)\s+\((.+):(\d+)\)$/))) {
      fn = m[1];
      filename = m[2];
      lineno = Number(m[3]);
    } else if ((m = line.match(/^at\s+(?:async\s+)?(.+?):(\d+):(\d+)$/))) {
      fn = '<anonymous>';
      filename = m[1];
      lineno = Number(m[2]);
      colno = Number(m[3]);
    } else if ((m = line.match(/^at\s+(?:async\s+)?(.+?):(\d+)$/))) {
      fn = '<anonymous>';
      filename = m[1];
      lineno = Number(m[2]);
    } else if ((m = line.match(/^at\s+(?:async\s+)?([^\s(][^(]*?)\s+\((native|<anonymous>)\)$/))) {
      fn = m[1];
      filename = m[2];
    } else if ((m = line.match(/^([^@]*)@(.+?):(\d+):(\d+)$/))) {
      // Safari / Firefox fallback
      fn = m[1] || '<anonymous>';
      filename = m[2];
      lineno = Number(m[3]);
      colno = Number(m[4]);
    } else {
      continue;
    }

    const cleanFile = cleanStackFilename(filename);
    const cleanFn = scrubSentryText(fn.trim(), 160) || '<anonymous>';
    const frame = {
      filename: cleanFile,
      function: cleanFn,
      in_app: !isInternalFrame(cleanFile),
    };
    if (Number.isFinite(lineno) && lineno > 0) frame.lineno = lineno;
    if (Number.isFinite(colno) && colno > 0) frame.colno = colno;
    frames.push(frame);
  }

  // Sentry expects frames reversed bottom-to-top (oldest caller first, crash frame last)
  frames.reverse();
  return frames;
}

function extractSafeRequest(request) {
  if (!request || typeof request !== 'object') return { safeRequest: null, pathname: '' };

  const methodRaw = typeof request.method === 'string' && request.method.trim()
    ? request.method.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 16)
    : 'GET';
  const method = methodRaw || 'GET';

  const rawUrl = typeof request.url === 'string' ? request.url.trim() : '';
  if (!rawUrl) {
    return { safeRequest: { method, url: '' }, pathname: '' };
  }

  try {
    const u = new URL(rawUrl);
    const originPlusPath = `${u.origin}${u.pathname}`;
    return {
      safeRequest: {
        method,
        url: scrubSentryText(originPlusPath, 512),
      },
      pathname: u.pathname || '',
    };
  } catch {
    const stripped = rawUrl.replace(/[?#].*$/, '');
    return {
      safeRequest: {
        method,
        url: scrubSentryText(stripped, 512),
      },
      pathname: '',
    };
  }
}

function sanitizeRoute(rawRoute) {
  if (typeof rawRoute !== 'string' || !rawRoute.trim()) return '';
  const withoutQuery = rawRoute.trim().replace(/[?#].*$/, '');
  return scrubSentryText(withoutQuery, 200);
}

function normalizeError(err) {
  let type = 'Error';
  let value = 'Unknown error';
  let stack = '';

  if (err instanceof Error) {
    try {
      type = scrubSentryText(err.name || 'Error', 120) || 'Error';
    } catch {}
    try {
      value = scrubSentryText(err.message || err.name || 'Error', DEFAULT_MAX_LEN) || 'Error';
    } catch {}
    try {
      stack = typeof err.stack === 'string' ? err.stack : '';
    } catch {}
  } else if (err && typeof err === 'object') {
    try {
      if (typeof err.name === 'string' && err.name.trim()) {
        type = scrubSentryText(err.name, 120) || 'Error';
      }
      if (typeof err.message === 'string' && err.message.trim()) {
        value = scrubSentryText(err.message, DEFAULT_MAX_LEN) || 'Error';
      } else {
        value = scrubSentryText(JSON.stringify(err), DEFAULT_MAX_LEN) || 'Error';
      }
      if (typeof err.stack === 'string') {
        stack = err.stack;
      }
    } catch {
      value = scrubSentryText(String(err), DEFAULT_MAX_LEN) || 'Error';
    }
  } else if (err !== undefined && err !== null) {
    value = scrubSentryText(String(err), DEFAULT_MAX_LEN) || 'Error';
  }

  return { type, value, stack };
}

function sanitizeTags(rawTags, route) {
  const tags = {
    runtime: 'cloudflare-workers',
    route: sanitizeRoute(route),
  };

  if (rawTags && typeof rawTags === 'object' && !Array.isArray(rawTags)) {
    let added = 0;
    for (const [k, v] of Object.entries(rawTags)) {
      if (added >= 20) break;
      if (typeof k !== 'string' || !k.trim()) continue;
      const cleanKey = k.trim().slice(0, 64);
      if (!/^[A-Za-z0-9_.:-]+$/.test(cleanKey)) continue;
      if (DISALLOWED_TAG_KEY_PATTERN.test(cleanKey)) continue;
      if (cleanKey === 'runtime') continue;
      if (v === undefined || v === null) continue;
      tags[cleanKey] = cleanKey === 'route'
        ? sanitizeRoute(String(v))
        : scrubSentryText(String(v), 200);
      added++;
    }
  }

  return tags;
}

/**
 * Build a 3-line NDJSON Sentry Envelope for a Worker exception.
 * Strictly strips query strings, cookies, Authorization headers, request bodies, and client IPs.
 */
export function buildSentryEnvelope(err, options = {}) {
  const {
    dsn,
    request,
    route,
    release,
    environment,
    tags,
  } = options || {};

  const eventId = crypto.randomUUID().replace(/-/g, '');
  const sentAt = new Date().toISOString();
  const parsedDsn = typeof dsn === 'string' ? parseSentryDsn(dsn) : null;

  const envelopeHeader = {
    event_id: eventId,
    sent_at: sentAt,
    ...(parsedDsn ? { dsn: parsedDsn.dsn } : {}),
    sdk: { name: SDK_NAME, version: SDK_VERSION },
  };

  const itemHeader = {
    type: 'event',
    content_type: 'application/json',
  };

  const { type, value, stack } = normalizeError(err);
  const frames = parseStackFrames(stack);
  const { safeRequest, pathname } = extractSafeRequest(request);
  const effectiveRoute = typeof route === 'string' && route.trim() ? route : pathname;
  const cleanEnvironment = scrubSentryText(environment || 'production', 64) || 'production';
  const cleanRelease = typeof release === 'string' && release.trim()
    ? scrubSentryText(release.trim(), 128)
    : '';

  const event = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: 'javascript',
    level: 'error',
    environment: cleanEnvironment,
    ...(cleanRelease ? { release: cleanRelease } : {}),
    sdk: { name: SDK_NAME, version: SDK_VERSION },
    exception: {
      values: [
        {
          type,
          value,
          mechanism: {
            type: 'generic',
            handled: false,
          },
          stacktrace: {
            frames,
          },
        },
      ],
    },
    tags: sanitizeTags(tags, effectiveRoute),
  };

  if (safeRequest) {
    event.request = safeRequest;
  }

  return `${JSON.stringify(envelopeHeader)}\n${JSON.stringify(itemHeader)}\n${JSON.stringify(event)}`;
}

/**
 * Asynchronously report an unhandled Cloudflare Worker error to Sentry.
 * Clean no-op if `env.SENTRY_DSN` is absent or invalid.
 * Uses `ctx.waitUntil(promise)` when available and never throws or blocks responses.
 */
export function reportWorkerError(err, env, ctx, meta = {}) {
  const parsed = parseSentryDsn(env?.SENTRY_DSN);
  if (!parsed) return Promise.resolve(false);

  let envelope;
  try {
    envelope = buildSentryEnvelope(err, {
      dsn: parsed.dsn,
      request: meta?.request,
      route: meta?.route,
      release: meta?.release || env?.SENTRY_RELEASE || env?.CF_VERSION_METADATA?.id || '',
      environment: meta?.environment || env?.SENTRY_ENVIRONMENT || 'production',
      tags: meta?.tags,
    });
  } catch {
    return Promise.resolve(false);
  }

  const promise = (async () => {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeoutMs = Number.isFinite(meta?.timeoutMs) && meta.timeoutMs > 0
      ? Math.min(meta.timeoutMs, 10_000)
      : DEFAULT_TIMEOUT_MS;
    let timer = null;

    if (controller) {
      timer = setTimeout(() => {
        try { controller.abort(); } catch {}
      }, timeoutMs);
      if (typeof timer?.unref === 'function') timer.unref();
    }

    try {
      const res = await fetch(parsed.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-sentry-envelope',
          'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=${SDK_NAME}/${SDK_VERSION}`,
        },
        body: envelope,
        ...(controller ? { signal: controller.signal } : {}),
      });
      try {
        await res?.body?.cancel?.();
      } catch {}
      return Boolean(res?.ok);
    } catch {
      return false;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  })();

  if (ctx && typeof ctx.waitUntil === 'function') {
    try {
      ctx.waitUntil(promise);
    } catch {
      // Never allow waitUntil failures to impact the student's API response
    }
  }

  return promise;
}
