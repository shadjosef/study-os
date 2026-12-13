'use strict';

window.StudyWebTelemetry = (() => {
  const root = document.documentElement;
  const api = String(root?.dataset?.communityApi || '').trim().replace(/\/+$/, '');
  const host = String(window.location?.hostname || '').toLowerCase();
  const isLoopback = !host || host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  const isLocalMode = root?.dataset?.studyMode === 'local';
  const enabled = Boolean(api && /^https:\/\//i.test(api) && !isLoopback && !isLocalMode);

  if (!enabled) {
    return { enabled: false, track() {}, flush() {} };
  }

  const endpoint = `${api}/t`;
  const queue = [];
  let flushTimer = null;
  let lastTab = '';
  let lastCourse = '';
  let flushedPage = false;
  let errorBudget = 3;

  function isSignedIn() {
    try {
      return Boolean(localStorage.getItem('study-os-community-profile'));
    } catch {
      return false;
    }
  }

  function cleanPath() {
    const p = String(window.location?.pathname || '/').split('?')[0].split('#')[0];
    return p === '/index.html' ? '/' : (p || '/');
  }

  function sendBatch(batch) {
    if (!batch.length) return;
    const payload = JSON.stringify({
      events: batch,
      auth: isSignedIn() ? 'authed' : 'anon',
      path: cleanPath(),
      ref: flushedPage ? '' : String(document.referrer || '').slice(0, 240),
      w: Math.round(window.innerWidth || 0),
    });
    flushedPage = true;
    try {
      if (navigator.sendBeacon) {
        // Use text/plain to avoid extra CORS preflight while Worker parses JSON strictly.
        const blob = new Blob([payload], { type: 'text/plain;charset=UTF-8' });
        if (navigator.sendBeacon(endpoint, blob)) return;
      }
    } catch {}
    try {
      fetch(endpoint, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: payload,
      }).catch(() => {});
    } catch {}
  }

  function flush() {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (!queue.length) return;
    const batch = queue.splice(0, 16);
    sendBatch(batch);
    if (queue.length) scheduleFlush(1500);
  }

  function scheduleFlush(delayMs = 5500) {
    if (flushTimer) return;
    flushTimer = setTimeout(flush, delayMs);
  }

  function track(event, dim = '', valOrMeta = 1) {
    if (typeof event !== 'string' || !event) return;
    const ev = event.trim().toLowerCase();
    const d = typeof dim === 'string' ? dim.trim().slice(0, 64) : '';
    if (ev === 'tab_view') {
      if (!d || d === lastTab) return;
      lastTab = d;
    } else if (ev === 'course_open') {
      if (!d || d === lastCourse) return;
      lastCourse = d;
    }
    const meta = (valOrMeta && typeof valOrMeta === 'object') ? valOrMeta : null;
    const rawVal = meta ? meta.val : valOrMeta;
    const item = { event: ev, dim: d };
    if (meta) {
      if (typeof meta.course === 'string' && meta.course.trim()) {
        item.course = meta.course.trim().toLowerCase().slice(0, 32);
      }
      if (typeof meta.qid === 'string' && meta.qid.trim()) {
        item.qid = meta.qid.trim().slice(0, 64);
      }
      const secNum = Math.round(Number(meta.sec || 0));
      if (Number.isFinite(secNum) && secNum > 0) {
        item.sec = Math.min(3600, secNum);
      }
    }
    if (ev === 'active_sec') {
      const n = Math.round(Number(rawVal) || 0);
      if (n < 1) return;
      item.val = Math.min(600, n);
      // Coalesce active_sec for the same surface already sitting in queue
      const existing = queue.find((q) => q.event === 'active_sec' && q.dim === d);
      if (existing) {
        existing.val = Math.min(600, (existing.val || 0) + item.val);
        scheduleFlush(12000);
        return;
      }
    }
    queue.push(item);
    if (queue.length >= 10 || ev === 'signup' || ev === 'desktop_download' || ev === 'run_exit') {
      flush();
    } else {
      scheduleFlush(ev === 'active_sec' ? 12000 : 5500);
    }
  }

  // Detect active study surface accurately (Notes vs Runner vs Course Explorer vs PDF vs Exams vs Home)
  function currentSurface() {
    try {
      const pdfModal = document.getElementById('pdfcraft-overlay');
      if (pdfModal && !pdfModal.hidden) return 'pdf';
      const runnerView = document.getElementById('view-runner');
      if (runnerView && !runnerView.hidden) {
        const rc = window.StudyRunner?.getActiveCourseId?.() || '';
        return rc ? `runner:${rc}` : 'runner';
      }
      if (window.StudyUI?.isReferenceDrawerOpen?.()) return 'notes:drawer';
      const view = String(window.StudyApp?.getCurrentView?.() || 'home');
      const selC = window.StudyApp?.getSelectedCourseId?.() || '';
      if (view === 'references') return selC ? `notes:${selC}` : 'notes:hub';
      if (view === 'course') return selC ? `course:${selC}` : 'course';
      return view || 'home';
    } catch {
      return 'home';
    }
  }

  // Engaged active-time heartbeat (zero AFK inflation: requires visible tab + interaction within last 90s)
  let lastInputAt = Date.now();
  let lastTickAt = Date.now();
  let lastSurface = 'home';
  const markInput = () => {
    const now = Date.now();
    if (now - lastInputAt > 900) lastInputAt = now;
  };
  for (const evt of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']) {
    window.addEventListener(evt, markInput, { passive: true, capture: true });
  }

  function recordActiveTick(forceFlush = false) {
    const now = Date.now();
    const dtSec = Math.round((now - lastTickAt) / 1000);
    lastTickAt = now;
    const surf = currentSurface();
    const activeSurface = lastSurface || surf;
    lastSurface = surf;
    if (document.visibilityState !== 'visible' && !forceFlush) return;
    if (dtSec >= 2 && dtSec <= 45 && (now - lastInputAt) <= 95_000) {
      track('active_sec', activeSurface, dtSec);
    }
    if (forceFlush) flush();
  }

  setInterval(() => recordActiveTick(false), 15_000);

  // Shared-link / WhatsApp landing attribution (strips PII, logs only structural landing type)
  function trackLandingAttribution() {
    try {
      const sp = new URLSearchParams(window.location.search || '');
      if (sp.has('playlist') || sp.has('shared')) {
        const c = sp.get('course') || '';
        track('link_land', c ? `shared_playlist:${c}` : 'shared_playlist');
      } else if (sp.get('course')) {
        const c = sp.get('course');
        const extra = sp.get('group') === '1' ? ':ch' : sp.get('preset') ? `:${sp.get('preset')}` : '';
        track('link_land', `course:${c}${extra}`);
      } else if (sp.get('ref') || sp.get('note')) {
        track('link_land', 'note_link');
      } else if (sp.get('view')) {
        track('link_land', `view:${sp.get('view')}`);
      } else if (sp.get('utm_source')) {
        const med = sp.get('utm_medium') ? `:${sp.get('utm_medium')}` : '';
        const camp = sp.get('utm_campaign') ? `:${sp.get('utm_campaign')}` : '';
        track('link_land', `utm:${sp.get('utm_source')}${med}${camp}`);
      } else if (sp.get('q')) {
        const qTok = String(sp.get('q') || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 28);
        if (qTok.length >= 3) track('search_intent', `url_q:${qTok}`);
      }
    } catch {}
  }

  // Sanitized client runtime error beacon (zero PII/tokens — filename:line:errtype only, max 3/session)
  const NOISE_ERR_RE = /ResizeObserver loop|\bAbortError\b|\bChunkLoadError\b|Failed to fetch|Load failed|NetworkError|Loading chunk \d+ failed|The operation was aborted|cancelled|canceled/i;
  const EXT_SRC_RE = /(?:chrome|moz|safari|safari-web)-extension:\/\//i;
  const SCRIPT_ERR_RE = /^(?:Uncaught\s+)?Script error\.?$/i;

  function isNoiseClientError(msg, src, stack) {
    const m = String(msg || '').trim();
    const f = String(src || '');
    const s = String(stack || '');
    if (NOISE_ERR_RE.test(m) || SCRIPT_ERR_RE.test(m)) return true;
    if (EXT_SRC_RE.test(f) || EXT_SRC_RE.test(s)) return true;
    return false;
  }

  function extractStackOrigin(stack) {
    if (typeof stack !== 'string' || !stack) return { src: 'promise', line: 0 };
    const lines = stack.split(/\r?\n/);
    for (const raw of lines) {
      const m = raw.match(/(https?:\/\/[^\s)?:]+?\.m?js)(?:[?#][^\s):]*)?:(\d+)(?::\d+)?/i);
      if (m && !/\/vendor\//i.test(m[1])) {
        return { src: m[1], line: Number(m[2]) || 0 };
      }
    }
    return { src: 'promise', line: 0 };
  }

  function shortErrorSig(src, line, msg) {
    const file = String(src || 'app').split('/').pop().split('?')[0].replace(/[^a-z0-9._-]/gi, '').slice(0, 24) || 'app';
    const ln = Number(line) > 0 ? Number(line) : 0;
    const kind = String(msg || 'err').split(':')[0].trim().replace(/[^a-z0-9_]/gi, '').slice(0, 24) || 'err';
    return `${file}:${ln}:${kind}`.toLowerCase();
  }
  window.addEventListener('error', (ev) => {
    const rawMsg = String(ev.error?.message || ev.message || ev.error?.name || '');
    const errKind = String(ev.error?.name || ev.message || '');
    const stack = String(ev.error?.stack || '');
    if (isNoiseClientError(rawMsg, ev.filename, stack) || isNoiseClientError(errKind, ev.filename, stack)) return;
    if (errorBudget <= 0) return;
    errorBudget -= 1;
    track('client_error', shortErrorSig(ev.filename, ev.lineno, errKind || rawMsg));
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason;
    if (reason === undefined || reason === null) return;
    const rawMsg = typeof reason === 'object'
      ? `${reason?.name || ''} ${reason?.message || ''}`.trim()
      : String(reason || '');
    const stack = typeof reason === 'object' ? String(reason?.stack || '') : '';
    if (isNoiseClientError(rawMsg, '', stack)) return;
    if (errorBudget <= 0) return;
    errorBudget -= 1;
    const loc = extractStackOrigin(stack);
    const kind = (typeof reason === 'object' && reason?.name) ? reason.name : String(reason || 'reject');
    track('client_error', shortErrorSig(loc.src, loc.line, loc.src === 'promise' ? kind : `rej_${kind}`));
  });

  // Record initial page view + landing link attribution cleanly after first paint.
  setTimeout(() => {
    lastSurface = currentSurface();
    track('page_view', cleanPath());
    trackLandingAttribution();
    scheduleFlush(1800);
  }, 350);

  // Track Desktop Edition release download clicks anywhere on site.
  document.addEventListener('click', (ev) => {
    const link = ev.target?.closest?.('a[href*="Study-OS-Desktop-"]');
    if (!link) return;
    const href = String(link.getAttribute('href') || '');
    const platform = /windows/i.test(href) ? 'windows' : (/macos/i.test(href) ? 'macos' : 'other');
    track('desktop_download', platform);
  }, true);

  // Real-User Core Web Vitals (RUM: LCP, CLS, INP — bucketed, zero PII, sent once on leave)
  const cwvState = { lcpMs: -1, cls: 0, inpMs: -1, sent: false };
  try {
    if (typeof PerformanceObserver === 'function') {
      const supported = Array.isArray(PerformanceObserver.supportedEntryTypes)
        ? PerformanceObserver.supportedEntryTypes
        : [];
      if (supported.includes('largest-contentful-paint')) {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.startTime >= 0) cwvState.lcpMs = entry.startTime;
          }
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      }
      if (supported.includes('layout-shift')) {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput && Number.isFinite(entry.value)) {
              cwvState.cls += entry.value;
            }
          }
        }).observe({ type: 'layout-shift', buffered: true });
      }
      if (supported.includes('event')) {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const dur = Number(entry.duration || 0);
            if (entry.interactionId && dur > cwvState.inpMs) cwvState.inpMs = dur;
          }
        }).observe({ type: 'event', durationThreshold: 40, buffered: true });
      }
    }
  } catch {}

  function recordCwvOnce() {
    if (cwvState.sent) return;
    cwvState.sent = true;
    const p = cleanPath().slice(0, 32);
    if (cwvState.lcpMs >= 0) {
      const b = cwvState.lcpMs <= 2500 ? 'good' : (cwvState.lcpMs <= 4000 ? 'needs_imp' : 'poor');
      track('cwv', `lcp:${b}:${p}`);
    }
    const clsB = cwvState.cls <= 0.1 ? 'good' : (cwvState.cls <= 0.25 ? 'needs_imp' : 'poor');
    track('cwv', `cls:${clsB}:${p}`);
    if (cwvState.inpMs >= 0) {
      const inpB = cwvState.inpMs <= 200 ? 'good' : (cwvState.inpMs <= 500 ? 'needs_imp' : 'poor');
      track('cwv', `inp:${inpB}:${p}`);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      recordCwvOnce();
      recordActiveTick(true);
    } else {
      lastTickAt = Date.now();
      lastInputAt = Date.now();
    }
  });
  window.addEventListener('pagehide', () => {
    recordCwvOnce();
    recordActiveTick(true);
  });

  return { enabled: true, track, flush };
})();
