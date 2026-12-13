/* Study-OS Zero-Dependency GDPR/PII-Scrubbed Browser Crash Reporter (Sentry EU)
 * Zero cookies · Zero Session Replay · Zero third-party scripts · Zero PII
 * Inert on localhost / 127.0.0.1 / studyos.localhost / local Desktop Edition.
 */
(function (root) {
  'use strict';

  const ENDPOINT =
    'https://o4512527858335744.ingest.de.sentry.io/api/4512528359227472/envelope/?sentry_key=62e549f5bd0185e4100b5f6c06f72058&sentry_version=7';
  const DSN =
    'https://62e549f5bd0185e4100b5f6c06f72058@o4512527858335744.ingest.de.sentry.io/4512528359227472';
  const SDK_INFO = { name: 'study-os.browser', version: '1.0.0' };
  const ALLOWED_HOSTS = new Set(['studyos.no', 'shadjosef.github.io']);
  const MAX_EVENTS = 5;
  const MAX_FRAMES = 50;

  const EXTENSION_URL_RE = /(?:chrome|moz|safari|safari-web)-extension:\/\//i;
  const NOISE_TEXT_RE = /ResizeObserver loop|\bAbortError\b|\bChunkLoadError\b|Failed to fetch|Load failed|NetworkError|Loading chunk \d+ failed/i;
  const SCRIPT_ERROR_RE = /^(?:Uncaught\s+)?Script error\.?$/i;
  const SENSITIVE_TAG_KEY_RE = /^(?:email|user|username|name|ip|ip_address|cookie|cookies|token|secret|password|passwd|auth|authorization|session|input|answer|prompt|query)$/i;

  function isAllowedEnvironment(env) {
    try {
      const loc = env && env.location;
      const doc = env && env.document;
      if (!loc || !doc || !doc.documentElement) return false;
      const host = String(loc.hostname || '').toLowerCase();
      if (!ALLOWED_HOSTS.has(host)) return false;
      const studyMode = doc.documentElement.dataset ? doc.documentElement.dataset.studyMode : undefined;
      if (studyMode === 'local') return false;
      return true;
    } catch (_) {
      return false;
    }
  }

  function scrubString(input, maxLen) {
    if (input == null) return '';
    const limit = typeof maxLen === 'number' && maxLen > 0 ? maxLen : 512;
    let text = String(input);
    // Strip embedded credentials and query/fragment from any HTTP(S) URLs
    text = text.replace(/(https?:\/\/)[^@\s"'<>\/]+@/gi, '$1');
    text = text.replace(/(https?:\/\/[^\s"'<>?#)]+)[?#][^\s"'<>)]*/gi, '$1');
    // Redact Bearer tokens
    text = text.replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]');
    // Redact Study-OS community/archive tokens (soc1_* / sos1_*)
    text = text.replace(/so[cs]1_[A-Za-z0-9_-]+/g, '[REDACTED]');
    // Redact standalone JWTs
    text = text.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[REDACTED]');
    // Redact email addresses
    text = text.replace(/[^\s@"'<>()/:]+@[^\s@"'<>()/:]+\.[A-Za-z0-9-]{2,}/g, '[REDACTED_EMAIL]');
    // Redact query/key-value secrets
    text = text.replace(
      /((?:[a-z0-9_.-]*_)?(?:token|code|key|proof|secret|password|session))=([^&\s"'<>#)]+)/gi,
      '$1=[REDACTED]'
    );
    if (text.length > limit) {
      text = text.slice(0, limit - 1) + '…';
    }
    return text;
  }

  function scrubUrl(rawUrl, baseHref) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    try {
      const parsed = baseHref ? new URL(trimmed, baseHref) : new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return scrubString(parsed.origin + parsed.pathname, 300);
      }
    } catch (_) {
      // Fall through to safe manual stripping for non-standard/relative URLs
    }
    const stripped = trimmed
      .split(/[?#]/, 1)[0]
      .replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]+@/i, '$1');
    return scrubString(stripped, 300);
  }

  function isNoise(type, message, filename, rawStack, frames) {
    const t = String(type || '').trim();
    const m = String(message || '').trim();
    const f = String(filename || '');
    const s = String(rawStack || '');
    if (NOISE_TEXT_RE.test(t) || NOISE_TEXT_RE.test(m)) return true;
    if (SCRIPT_ERROR_RE.test(m)) return true;
    if (EXTENSION_URL_RE.test(f) || EXTENSION_URL_RE.test(s)) return true;
    if (Array.isArray(frames) && frames.some((fr) => EXTENSION_URL_RE.test(String(fr && fr.filename || '')))) {
      return true;
    }
    return false;
  }

  function isInAppFilename(cleanFilename, origin) {
    if (!cleanFilename) return false;
    if (/\/vendor\//i.test(cleanFilename)) return false;
    if (origin && cleanFilename.indexOf(origin + '/') === 0) return true;
    return /^https:\/\/(?:studyos\.no|shadjosef\.github\.io)\//i.test(cleanFilename);
  }

  function parseLocation(loc, origin) {
    if (!loc) return null;
    const cleanLoc = loc.trim();
    if (!cleanLoc || cleanLoc === '<anonymous>' || cleanLoc === '[native code]' || cleanLoc === 'native') {
      return null;
    }
    let file = '';
    let lineno;
    let colno;
    const fullMatch = cleanLoc.match(/^(.*):(\d+):(\d+)$/);
    if (fullMatch) {
      file = fullMatch[1];
      lineno = Number(fullMatch[2]);
      colno = Number(fullMatch[3]);
    } else {
      const lineOnlyMatch = cleanLoc.match(/^(.*):(\d+)$/);
      if (!lineOnlyMatch || /^https?:\/\/[^/]+$/i.test(lineOnlyMatch[1])) return null;
      file = lineOnlyMatch[1];
      lineno = Number(lineOnlyMatch[2]);
    }
    if (!file || file === '<anonymous>' || file === '[native code]') return null;
    const filename = scrubUrl(file, origin ? origin + '/' : undefined);
    if (!filename) return null;
    const frame = {
      filename,
      function: '<anonymous>',
      in_app: isInAppFilename(filename, origin),
    };
    if (Number.isInteger(lineno) && lineno > 0) frame.lineno = lineno;
    if (Number.isInteger(colno) && colno > 0) frame.colno = colno;
    return frame;
  }

  function parseStack(rawStack, origin) {
    if (!rawStack || typeof rawStack !== 'string') return [];
    const lines = rawStack.split(/\r?\n/);
    const topDown = [];

    for (let i = 0; i < lines.length && topDown.length < MAX_FRAMES; i += 1) {
      const line = lines[i].trim();
      if (!line) continue;

      let fnName = '';
      let loc = '';

      if (/^at\s+/.test(line)) {
        // V8 / Chrome / Edge: "at fn (url:line:col)" or "at url:line:col"
        const rest = line.replace(/^at\s+/, '').trim();
        const parenMatch = rest.match(/^(.*?)\s+\((.+)\)$/);
        if (parenMatch) {
          fnName = parenMatch[1].trim();
          loc = parenMatch[2].trim();
        } else {
          loc = rest;
        }
      } else {
        // Firefox / Safari: "fn@url:line:col", "@url:line:col", or bare "url:line:col"
        const atIdx = line.indexOf('@');
        if (atIdx !== -1 && line.slice(0, atIdx).indexOf('://') === -1) {
          fnName = line.slice(0, atIdx).trim().replace(/^async\*/, '');
          loc = line.slice(atIdx + 1).trim();
        } else if (/^(?:https?|file|chrome-extension|moz-extension|safari-extension|safari-web-extension):\/\//i.test(line)) {
          loc = line;
        } else {
          continue;
        }
      }

      const frame = parseLocation(loc, origin);
      if (!frame) continue;
      if (fnName) {
        frame.function = scrubString(fnName, 128) || '<anonymous>';
      }
      topDown.push(frame);
    }

    // Sentry expects frames ordered bottom-to-top (oldest caller first, crash site last)
    return topDown.reverse();
  }

  function generateEventId() {
    try {
      if (root && root.crypto) {
        if (typeof root.crypto.randomUUID === 'function') {
          return root.crypto.randomUUID().replace(/-/g, '');
        }
        if (typeof root.crypto.getRandomValues === 'function') {
          const bytes = new Uint8Array(16);
          root.crypto.getRandomValues(bytes);
          bytes[6] = (bytes[6] & 0x0f) | 0x40;
          bytes[8] = (bytes[8] & 0x3f) | 0x80;
          let hex = '';
          for (let i = 0; i < bytes.length; i += 1) {
            hex += bytes[i].toString(16).padStart(2, '0');
          }
          return hex;
        }
      }
    } catch (_) {}
    let fallback = '';
    for (let i = 0; i < 32; i += 1) {
      fallback += Math.floor(Math.random() * 16).toString(16);
    }
    return fallback;
  }

  function normalizeError(err, fallbackType, fallbackMessage) {
    let type = fallbackType || 'Error';
    let message = fallbackMessage || '';
    let rawStack = '';

    if (err && typeof err === 'object') {
      if (typeof err.name === 'string' && err.name.trim()) {
        type = err.name.trim();
      }
      if (typeof err.message === 'string' && err.message.trim()) {
        message = err.message.trim();
      } else if (!message && typeof err.status === 'number') {
        message = 'HTTP ' + err.status;
      }
      if (typeof err.stack === 'string') {
        rawStack = err.stack;
      }
    } else if (typeof err === 'string' && err.trim()) {
      message = err.trim();
    } else if (err != null && !message) {
      message = String(err);
    }

    // Split "Uncaught TypeError: msg" when only a flat error string was provided
    if ((!err || typeof err !== 'object') && message) {
      const m = message.match(/^(?:Uncaught\s+)?([A-Z][A-Za-z0-9_]*Error|DOMException):\s*(.+)$/);
      if (m) {
        type = m[1];
        message = m[2];
      }
    }

    if (!message) message = 'Unknown error';
    return { type, message, rawStack };
  }

  function sanitizeTags(tags, host) {
    const clean = {};
    if (host) clean.host = scrubString(host, 64);
    if (!tags || typeof tags !== 'object') return clean;
    const keys = Object.keys(tags);
    let added = 0;
    for (let i = 0; i < keys.length && added < 12; i += 1) {
      const rawKey = keys[i];
      if (!rawKey || SENSITIVE_TAG_KEY_RE.test(rawKey)) continue;
      const val = tags[rawKey];
      if (typeof val !== 'string' && typeof val !== 'number' && typeof val !== 'boolean') continue;
      const key = String(rawKey).replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 32);
      if (!key || SENSITIVE_TAG_KEY_RE.test(key)) continue;
      clean[key] = scrubString(String(val), 128);
      added += 1;
    }
    return clean;
  }

  function buildEnvelope(options) {
    const eventId = options.eventId || generateEventId();
    const nowMs = typeof options.nowMs === 'number' ? options.nowMs : Date.now();
    const sentAt = new Date(nowMs).toISOString();

    const exceptionValue = {
      type: options.type,
      value: options.message,
      mechanism: {
        type: options.mechanismType || 'generic',
        handled: Boolean(options.handled),
      },
    };
    if (Array.isArray(options.frames) && options.frames.length > 0) {
      exceptionValue.stacktrace = { frames: options.frames };
    }

    const payload = {
      event_id: eventId,
      timestamp: nowMs / 1000,
      platform: 'javascript',
      level: 'error',
      environment: options.host === 'studyos.no' ? 'production' : 'github-pages',
      ...(options.release ? { release: scrubString(options.release, 96) } : {}),
      sdk: SDK_INFO,
      exception: { values: [exceptionValue] },
      request: { url: options.url || '' },
      tags: options.tags || {},
    };

    const envelopeHeader = JSON.stringify({
      event_id: eventId,
      dsn: DSN,
      sent_at: sentAt,
      sdk: SDK_INFO,
    });
    const itemHeader = JSON.stringify({
      type: 'event',
      content_type: 'application/json',
    });
    const payloadLine = JSON.stringify(payload);

    return envelopeHeader + '\n' + itemHeader + '\n' + payloadLine;
  }

  function createReporter(env) {
    const targetEnv = env || {
      window: typeof window !== 'undefined' ? window : undefined,
      location: typeof location !== 'undefined' ? location : undefined,
      document: typeof document !== 'undefined' ? document : undefined,
      fetch: typeof fetch === 'function' ? fetch : undefined,
    };

    const active = isAllowedEnvironment(targetEnv);
    if (!active) {
      return {
        captureException() {
          return false;
        },
      };
    }

    const seen = new Set();
    let sentCount = 0;

    function report(err, opts) {
      try {
        if (!isAllowedEnvironment(targetEnv)) return false;
        if (sentCount >= MAX_EVENTS) return false;
        if (typeof targetEnv.fetch !== 'function') return false;

        const options = opts || {};
        const norm = normalizeError(err, options.fallbackType, options.fallbackMessage);
        const rawFilename = String(options.filename || '');

        // Check noise BEFORE URL scrubbing so extension schemes are never masked
        if (isNoise(norm.type, norm.message, rawFilename, norm.rawStack)) return false;

        const loc = targetEnv.location || {};
        const origin = String(loc.origin || '');
        const host = String(loc.hostname || '').toLowerCase();

        let frames = parseStack(norm.rawStack, origin);
        if (frames.length === 0 && rawFilename) {
          const cleanFile = scrubUrl(rawFilename, origin ? origin + '/' : undefined);
          if (cleanFile) {
            const fallbackFrame = {
              filename: cleanFile,
              function: '<anonymous>',
              in_app: isInAppFilename(cleanFile, origin),
            };
            if (Number(options.lineno) > 0) fallbackFrame.lineno = Number(options.lineno);
            if (Number(options.colno) > 0) fallbackFrame.colno = Number(options.colno);
            frames = [fallbackFrame];
          }
        }

        if (isNoise(norm.type, norm.message, rawFilename, norm.rawStack, frames)) return false;

        const cleanType = scrubString(norm.type, 128) || 'Error';
        const cleanMessage = scrubString(norm.message, 512) || 'Unknown error';
        const dedupeKey = cleanType + ':' + cleanMessage;

        if (seen.has(dedupeKey)) return false;
        seen.add(dedupeKey);
        sentCount += 1;

        const pageUrl = scrubUrl(String(loc.href || (origin + String(loc.pathname || '/'))));
        const rawPath = String(loc.pathname || '/').split(/[?#]/, 1)[0] || '/';
        const cleanPage = rawPath === '/index.html' ? '/' : rawPath;
        const buildVersion = String(targetEnv.document?.documentElement?.dataset?.buildVersion || '').trim().replace(/[^A-Za-z0-9._-]/g, '').slice(0, 48);
        const release = buildVersion ? 'study-os@' + buildVersion : '';
        const mergedTags = Object.assign({ page: cleanPage }, options.tags || {});
        const envelope = buildEnvelope({
          type: cleanType,
          message: cleanMessage,
          mechanismType: options.mechanismType || 'generic',
          handled: Boolean(options.handled),
          frames,
          url: pageUrl,
          host,
          release,
          tags: sanitizeTags(mergedTags, host),
        });

        const fetchFn = targetEnv.fetch;
        Promise.resolve(
          fetchFn.call(targetEnv.window || root, ENDPOINT, {
            method: 'POST',
            body: envelope,
            keepalive: true,
            mode: 'cors',
            credentials: 'omit',
          })
        ).catch(() => {});

        return true;
      } catch (_) {
        return false;
      }
    }

    const win = targetEnv.window;
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('error', (ev) => {
        if (!ev || (!ev.error && !ev.message)) return;
        report(ev.error, {
          fallbackType: 'Error',
          fallbackMessage: String(ev.message || ''),
          filename: String(ev.filename || ''),
          lineno: ev.lineno,
          colno: ev.colno,
          mechanismType: 'onerror',
          handled: false,
        });
      });

      win.addEventListener('unhandledrejection', (ev) => {
        const reason = ev && 'reason' in ev ? ev.reason : undefined;
        if (reason === undefined || reason === null) return;
        report(reason, {
          fallbackType: 'UnhandledRejection',
          fallbackMessage: 'Unhandled promise rejection',
          mechanismType: 'onunhandledrejection',
          handled: false,
        });
      });
    }

    return {
      captureException(err, tags) {
        return report(err, {
          fallbackType: 'Error',
          fallbackMessage: 'Captured exception',
          mechanismType: 'generic',
          handled: true,
          tags,
        });
      },
    };
  }

  const reporter = createReporter();
  if (typeof window !== 'undefined') {
    window.StudyErrors = reporter;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      ENDPOINT,
      DSN,
      ALLOWED_HOSTS,
      MAX_EVENTS,
      isAllowedEnvironment,
      scrubUrl,
      scrubString,
      isNoise,
      parseStack,
      buildEnvelope,
      createReporter,
    };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
