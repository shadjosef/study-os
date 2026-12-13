import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const errorReporter = require('../../app/public/js/error-reporter.js');

function makeEnv({
  host = 'studyos.no',
  pathname = '/uni/uia.html',
  studyMode = 'web',
  buildVersion = 'abc1234',
} = {}) {
  const listeners = new Map();
  const fetchCalls = [];
  const win = {
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    emit(type, ev) {
      for (const fn of listeners.get(type) || []) fn(ev);
    },
  };
  return {
    env: {
      window: win,
      location: {
        hostname: host,
        origin: `https://${host}`,
        pathname,
        href: `https://${host}${pathname}?token=secret_query_tok&code=oauth_code_1`,
      },
      document: {
        documentElement: {
          dataset: { studyMode, buildVersion },
        },
      },
      fetch(url, init) {
        fetchCalls.push({ url, init });
        return Promise.resolve({ ok: true, status: 200 });
      },
    },
    win,
    fetchCalls,
  };
}

test('browser error-reporter attaches release & page tags, scrubs PII, and filters noise', () => {
  const { env, win, fetchCalls } = makeEnv({ pathname: '/uni/uia.html', buildVersion: 'cfce501' });
  const reporter = errorReporter.createReporter(env);

  // Noise must be ignored (ResizeObserver, Script error, ChunkLoadError, Failed to fetch, extensions, empty rejection)
  win.emit('error', { message: 'ResizeObserver loop completed with undelivered notifications.', filename: '', lineno: 0 });
  win.emit('error', { message: 'Script error.', filename: '', lineno: 0 });
  win.emit('error', { error: new TypeError('Failed to fetch'), filename: 'https://studyos.no/js/app.js', lineno: 10 });
  win.emit('error', { error: new Error('ext crash'), filename: 'chrome-extension://abcdef/content.js', lineno: 1 });
  win.emit('unhandledrejection', { reason: undefined });
  win.emit('unhandledrejection', { reason: null });
  win.emit('unhandledrejection', { reason: Object.assign(new Error('Loading chunk 4 failed'), { name: 'ChunkLoadError' }) });
  assert.equal(fetchCalls.length, 0, 'Noise errors should never be sent to Sentry');

  // Real error with secrets in message & stack
  const realErr = new TypeError('Crash for alice@bi.no Bearer super_secret_token soc1_abcdef123456 at https://studyos.no/auth?code=leak99');
  realErr.stack = 'TypeError: Crash...\n    at handler (https://studyos.no/js/runner.js?token=stack_secret:412:19)';
  const ok = reporter.captureException(realErr, { feature: 'runner', token: 'must_drop' });
  assert.equal(ok, true);
  assert.equal(fetchCalls.length, 1);

  const body = fetchCalls[0].init.body;
  const lines = body.split('\n');
  assert.equal(lines.length, 3);
  const payload = JSON.parse(lines[2]);
  assert.equal(payload.environment, 'production');
  assert.equal(payload.release, 'study-os@cfce501');
  assert.equal(payload.tags.host, 'studyos.no');
  assert.equal(payload.tags.page, '/uni/uia.html');
  assert.equal(payload.tags.feature, 'runner');
  assert.equal(payload.tags.token, undefined);
  assert.equal(payload.request.url, 'https://studyos.no/uni/uia.html');
  assert.equal(body.includes('alice@bi.no'), false);
  assert.equal(body.includes('super_secret_token'), false);
  assert.equal(body.includes('soc1_abcdef123456'), false);
  assert.equal(body.includes('secret_query_tok'), false);
  assert.equal(body.includes('stack_secret'), false);
  assert.equal(body.includes('must_drop'), false);

  // Duplicate error is deduped
  assert.equal(reporter.captureException(realErr), false);
  assert.equal(fetchCalls.length, 1);
});

test('browser error-reporter stays completely inert on localhost or local studyMode', () => {
  const localHost = makeEnv({ host: '127.0.0.1' });
  assert.equal(errorReporter.createReporter(localHost.env).captureException(new Error('boom')), false);
  assert.equal(localHost.fetchCalls.length, 0);

  const localMode = makeEnv({ host: 'studyos.no', studyMode: 'local' });
  assert.equal(errorReporter.createReporter(localMode.env).captureException(new Error('boom')), false);
  assert.equal(localMode.fetchCalls.length, 0);
});

test('web-telemetry filters network/extension noise and extracts stack file:line on real rejections', () => {
  const src = fs.readFileSync(new URL('../../app/public/js/web-telemetry.js', import.meta.url), 'utf8');
  const listeners = new Map();
  const beacons = [];
  const win = {
    location: { hostname: 'studyos.no', pathname: '/emnebase.html', search: '' },
    innerWidth: 1280,
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
  };
  const doc = {
    documentElement: {
      dataset: { communityApi: 'https://worker.example', studyMode: 'web' },
    },
    referrer: '',
    visibilityState: 'visible',
    addEventListener() {},
    getElementById() { return null; },
  };
  const sandbox = {
    window: win,
    document: doc,
    navigator: {
      sendBeacon(_url, blob) {
        beacons.push(blob);
        return true;
      },
    },
    Blob: class MockBlob {
      constructor(parts) { this.text = parts.join(''); }
    },
    localStorage: { getItem: () => null },
    URLSearchParams,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    PerformanceObserver: undefined,
    fetch: () => Promise.resolve({ ok: true }),
  };
  vm.runInNewContext(src, sandbox);

  const emit = (type, ev) => {
    for (const fn of listeners.get(type) || []) fn(ev);
  };

  // Noise events should produce zero client_error tracks
  emit('error', { message: 'Script error.', filename: 'https://studyos.no/', lineno: 0 });
  emit('error', { message: 'ResizeObserver loop limit exceeded', filename: '', lineno: 0 });
  emit('error', { error: new TypeError('Failed to fetch'), filename: 'https://studyos.no/js/app.js', lineno: 10 });
  emit('error', { error: new Error('ext'), filename: 'chrome-extension://xyz/injected.js', lineno: 4 });
  emit('unhandledrejection', { reason: new TypeError('Load failed') });
  emit('unhandledrejection', { reason: Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' }) });
  emit('unhandledrejection', { reason: undefined });

  // Real unhandled rejection with in-app stack should log actionable file:line:rej_typeerror
  const realRej = new TypeError('Cannot read properties of null');
  realRej.stack = 'TypeError: Cannot read properties of null\n    at render (https://studyos.no/js/emnebase.js?v=1234:812:5)';
  emit('unhandledrejection', { reason: realRej });

  sandbox.window.StudyWebTelemetry.flush();
  assert.equal(beacons.length, 1);
  const sent = JSON.parse(beacons[0].text);
  assert.equal(sent.events.length, 1);
  assert.equal(sent.events[0].event, 'client_error');
  assert.equal(sent.events[0].dim, 'emnebase.js:812:rej_typeerror');
});
