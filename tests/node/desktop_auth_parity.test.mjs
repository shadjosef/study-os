import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const COMMUNITY_JS = fs.readFileSync(path.join(ROOT, 'app/public/js/community.js'), 'utf8');
const APP_JS = fs.readFileSync(path.join(ROOT, 'app/public/js/app.js'), 'utf8');
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'app/public/index.html'), 'utf8');
const WORKER_MJS = fs.readFileSync(path.join(ROOT, 'community/worker.mjs'), 'utf8');

function createStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(String(k)),
    clear: () => map.clear(),
    _map: map,
  };
}

function loadCommunitySandbox({
  origin = 'http://127.0.0.1:8765',
  search = '',
  studyMode = 'local',
  fetchImpl = null,
} = {}) {
  const localStorage = createStorage();
  const sessionStorage = createStorage();
  const assignedUrls = [];
  const replacedUrls = [];
  const toasts = [];
  const u = new URL(origin + '/' + (search ? `?${search.replace(/^\?/, '')}` : ''));

  const locationObj = {
    origin: u.origin,
    hostname: u.hostname,
    pathname: u.pathname,
    search: u.search,
    hash: u.hash,
    assign: (next) => assignedUrls.push(String(next)),
  };

  const documentObj = {
    documentElement: {
      dataset: {
        studyMode,
        communityApi: 'https://shadjosef-study-os.shadjosef-study-os.workers.dev',
      },
    },
    hidden: false,
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  };

  const windowObj = {
    location: locationObj,
    document: documentObj,
    localStorage,
    sessionStorage,
    crypto: crypto.webcrypto,
    isSecureContext: true,
    history: {
      replaceState: (_s, _t, url) => {
        replacedUrls.push(String(url));
        const parsed = new URL(String(url), u.origin);
        locationObj.pathname = parsed.pathname;
        locationObj.search = parsed.search;
        locationObj.hash = parsed.hash;
      },
    },
    StudyUI: {
      esc: (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])),
      toast: (msg) => toasts.push(String(msg)),
      clockSec: () => '00:00',
      workClock: {
        canUseBreakTools: () => false,
        getState: () => ({ mode: 'idle', elapsedSec: 0 }),
      },
      icon: () => '',
    },
    StudyApp: {
      syncSettingsRows: () => {},
      syncCloudProgress: () => Promise.resolve(),
    },
    StudyI18n: {
      getLang: () => 'en',
      getMode: () => 'auto',
      t: (en) => en,
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: (fn) => fn(),
  };

  const sandbox = {
    window: windowObj,
    document: documentObj,
    location: locationObj,
    localStorage,
    sessionStorage,
    navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36' },
    crypto: crypto.webcrypto,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    setTimeout,
    clearTimeout,
    fetch: fetchImpl || (async () => ({ ok: true, status: 200, json: async () => ({}) })),
    console,
  };

  vm.createContext(sandbox);
  vm.runInContext(COMMUNITY_JS, sandbox, { filename: 'community.js' });
  return {
    StudyCommunity: sandbox.window.StudyCommunity,
    localStorage,
    sessionStorage,
    assignedUrls,
    replacedUrls,
    toasts,
    locationObj,
  };
}

test('Desktop auth relay parser allows only loopback port 8765 origins and strong CSRF state', () => {
  const { StudyCommunity } = loadCommunitySandbox({ origin: 'https://studyos.no', studyMode: 'web' });
  const goodState = 'AbCdEf0123456789_-xyz12345';

  const ok127 = StudyCommunity.parseDesktopAuthRequest(`?desktop_auth=1&desktop_origin=${encodeURIComponent('http://127.0.0.1:8765')}&desktop_state=${goodState}`);
  assert.deepEqual({ ...ok127 }, { origin: 'http://127.0.0.1:8765', state: goodState, host: '127.0.0.1:8765' });

  const okLocalhost = StudyCommunity.parseDesktopAuthRequest(`?desktop_auth=1&desktop_origin=${encodeURIComponent('http://localhost:8765/')}&desktop_state=${goodState}`);
  assert.deepEqual({ ...okLocalhost }, { origin: 'http://localhost:8765', state: goodState, host: 'localhost:8765' });

  // Rejects evil origin, wrong port, missing flag, and weak state
  assert.equal(StudyCommunity.parseDesktopAuthRequest(`?desktop_auth=1&desktop_origin=${encodeURIComponent('https://evil.example')}&desktop_state=${goodState}`), null);
  assert.equal(StudyCommunity.parseDesktopAuthRequest(`?desktop_auth=1&desktop_origin=${encodeURIComponent('http://127.0.0.1:9999')}&desktop_state=${goodState}`), null);
  assert.equal(StudyCommunity.parseDesktopAuthRequest(`?desktop_auth=1&desktop_origin=${encodeURIComponent('http://127.0.0.1:8765')}&desktop_state=short`), null);
  assert.equal(StudyCommunity.parseDesktopAuthRequest(`?desktop_origin=${encodeURIComponent('http://127.0.0.1:8765')}&desktop_state=${goodState}`), null);
});

test('startDesktopWebAuthRedirect stores CSRF state in sessionStorage and navigates to studyos.no relay URL', () => {
  const { StudyCommunity, sessionStorage, assignedUrls } = loadCommunitySandbox({
    origin: 'http://127.0.0.1:8765',
    studyMode: 'local',
  });

  const urlStr = StudyCommunity.startDesktopWebAuthRedirect({ prefillCode: 'BI2026' });
  assert.equal(assignedUrls.length, 1);
  assert.equal(assignedUrls[0], urlStr);

  const parsed = new URL(urlStr);
  assert.equal(parsed.origin, 'https://studyos.no');
  assert.equal(parsed.searchParams.get('desktop_auth'), '1');
  assert.equal(parsed.searchParams.get('desktop_origin'), 'http://127.0.0.1:8765');
  assert.equal(parsed.searchParams.get('code'), 'BI2026');

  const saved = JSON.parse(sessionStorage.getItem('study-os-desktop-auth-v1') || 'null');
  assert.ok(saved && saved.state && saved.state.length >= 24);
  assert.equal(parsed.searchParams.get('desktop_state'), saved.state);
  assert.equal(saved.origin, 'http://127.0.0.1:8765');
});

test('handleDesktopAuthCallback validates CSRF state, scrubs URL, redeems link code, and rejects forged states', async () => {
  const state = 'ValidCsrfNonce_0123456789ABCDEF';
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), method: init?.method || 'GET', body: init?.body ? JSON.parse(init.body) : null });
    if (String(url).endsWith('/auth/link-redeem')) {
      return { ok: true, status: 200, json: async () => ({ token: 'soc1_' + 'f'.repeat(64), nickname: 'Shadlite' }) };
    }
    if (String(url).endsWith('/profile')) {
      return { ok: true, status: 200, json: async () => ({ id: 'p1', nickname: 'Shadlite', isAdmin: true }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  // Valid callback succeeds and strips URL params
  const env = loadCommunitySandbox({
    origin: 'http://127.0.0.1:8765',
    search: `desktop_code=K7M-9P2&desktop_state=${state}`,
    studyMode: 'local',
    fetchImpl,
  });
  env.sessionStorage.setItem('study-os-desktop-auth-v1', JSON.stringify({
    state,
    origin: 'http://127.0.0.1:8765',
    createdAt: Date.now(),
  }));

  const res = await env.StudyCommunity.handleOAuthCallback();
  assert.equal(res?.signedIn, true);
  assert.equal(res?.desktopLinked, true);
  assert.equal(env.locationObj.search, '');
  assert.equal(env.localStorage.getItem('study-os-community-profile'), 'soc1_' + 'f'.repeat(64));
  const redeemCall = calls.find((c) => c.url.endsWith('/auth/link-redeem'));
  assert.ok(redeemCall, 'expected POST /auth/link-redeem');
  assert.equal(redeemCall.body.code, 'K7M-9P2');
  assert.match(redeemCall.body.label, /Desktop$/);
  assert.ok(env.toasts.some((t) => /Connected Study-OS Desktop as Shadlite/i.test(t)));

  // Regression: on https://studyos.no/?desktop_auth=1&desktop_origin=...&desktop_state=...,
  // handleOAuthCallback MUST NOT mistake desktop_state for a callback return or strip relay params!
  const relaySearch = `desktop_auth=1&desktop_origin=${encodeURIComponent('http://127.0.0.1:8765')}&desktop_state=${state}`;
  const webEnv = loadCommunitySandbox({
    origin: 'https://studyos.no',
    search: relaySearch,
    studyMode: 'web',
    fetchImpl,
  });
  const webCallbackRes = await webEnv.StudyCommunity.handleOAuthCallback();
  assert.equal(webCallbackRes, null);
  assert.equal(webEnv.toasts.length, 0);
  assert.equal(webEnv.replacedUrls.length, 0);
  assert.deepEqual({ ...webEnv.StudyCommunity.parseDesktopAuthRequest() }, {
    origin: 'http://127.0.0.1:8765',
    state,
    host: '127.0.0.1:8765',
  });

  // Cross-origin resilience: localStorage fallback succeeds even when sessionStorage was cleared across hops
  const lsEnv = loadCommunitySandbox({
    origin: 'http://127.0.0.1:8765',
    search: `desktop_code=K7M-9P2&desktop_state=${state}`,
    studyMode: 'local',
    fetchImpl,
  });
  lsEnv.localStorage.setItem('study-os-desktop-auth-v1', JSON.stringify({
    state,
    origin: 'http://127.0.0.1:8765',
    createdAt: Date.now(),
  }));
  const lsRes = await lsEnv.StudyCommunity.handleOAuthCallback();
  assert.equal(lsRes?.signedIn, true);
  assert.equal(lsRes?.desktopLinked, true);
  assert.equal(lsEnv.localStorage.getItem('study-os-desktop-auth-v1'), null);

  // Forged state is rejected and never calls /auth/link-redeem
  const badCalls = [];
  const badEnv = loadCommunitySandbox({
    origin: 'http://127.0.0.1:8765',
    search: `desktop_code=K7M-9P2&desktop_state=ForgedNonce_999999999999999999`,
    studyMode: 'local',
    fetchImpl: async (url) => { badCalls.push(String(url)); return { ok: true, status: 200, json: async () => ({}) }; },
  });
  badEnv.sessionStorage.setItem('study-os-desktop-auth-v1', JSON.stringify({
    state,
    origin: 'http://127.0.0.1:8765',
    createdAt: Date.now(),
  }));
  const badRes = await badEnv.StudyCommunity.handleOAuthCallback();
  assert.equal(badRes?.error, 'expired');
  assert.equal(badEnv.locationObj.search, '');
  assert.equal(badCalls.length, 0);
});

test('Desktop branding, static-only HTML link rewrites, Hydrogen local sync, and /exam-recall Desktop origin parity', () => {
  // Brand icon replaces generic book SVG in auth modal & settings avatar
  assert.match(COMMUNITY_JS, /src="\.\/pwa\/icon-192-v2\.png"/);
  assert.match(COMMUNITY_JS, /id="community-desktop-web-cta"/);
  assert.match(COMMUNITY_JS, /Desktop Edition · Local \+ Cloud/);
  assert.match(INDEX_HTML, /id="settings-profile-avatar"[\s\S]{0,220}\.\/pwa\/icon-48-v2\.png/);
  assert.match(INDEX_HTML, /class="brand-desktop-pill"/);

  // All static-only guide/tool links rewrite cleanly to https://studyos.no on Desktop (no 404s)
  const reMatch = APP_JS.match(/const STATIC_WEB_ONLY_PAGES_RE = (\/[^;]+\/i);/);
  assert.ok(reMatch, 'STATIC_WEB_ONLY_PAGES_RE must exist in app.js');
  const re = eval(reMatch[1]);
  for (const href of [
    './welcome.html',
    './velkommen.html',
    './emnebase.html?q=EXC3460',
    './bi-oslo.html',
    './universities.html',
    './gpa-calculator.html',
    './exchange-gpa-converter.html',
    './compare.html',
    './norsk.html',
    './wiseflow-practice.html',
    './bi-canvas-timeedit-sync.html',
    './notes.html',
    './python-sandbox.html',
    './past-exams.html',
  ]) {
    assert.ok(re.test(href), `Expected Desktop static-link rewrite to match ${href}`);
  }
  assert.equal(re.test('./canvas-connect.html'), false, 'Local canvas-connect.html must stay local');
  assert.equal(re.test('./snap.html'), false, 'Local snap.html must stay local');

  // Hydrogen AI Schedule saves locally on Desktop via /api/schedule/import-llm
  assert.match(APP_JS, /source:\s*'gemini_hydrogen_schedule'[\s\S]{0,1200}\/api\/schedule\/import-llm/);

  // Worker allows Desktop loopback origin on /exam-recall
  assert.match(WORKER_MJS, /if \(path === '\/exam-recall'\) \{\s*if \(!isAllowedWeb && !isAllowedDesktop\)/);
});
