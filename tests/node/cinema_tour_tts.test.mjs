import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { pcm16ToWav, parsePcmSampleRate, handleTts, GEMINI_TTS_MODELS } from '../../community/tts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TOUR_JS = fs.readFileSync(path.join(ROOT, 'app/public/js/spotlight-tour.js'), 'utf8');
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'app/public/index.html'), 'utf8');

test('pcm16ToWav wraps raw L16 PCM bytes in a valid 44-byte RIFF/WAVE header', () => {
  const pcm = new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]);
  const wav = pcm16ToWav(pcm, 24000, 1);
  assert.equal(wav.byteLength, 44 + pcm.byteLength);
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
  assert.equal(view.getUint32(4, true), 36 + pcm.byteLength);
  assert.equal(String.fromCharCode(...wav.slice(8, 12)), 'WAVE');
  assert.equal(String.fromCharCode(...wav.slice(12, 16)), 'fmt ');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 24000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(String.fromCharCode(...wav.slice(36, 40)), 'data');
  assert.equal(view.getUint32(40, true), pcm.byteLength);
  assert.deepEqual([...wav.slice(44)], [...pcm]);

  assert.equal(parsePcmSampleRate('audio/L16;codec=pcm;rate=24000'), 24000);
  assert.equal(parsePcmSampleRate('audio/pcm;rate=16000'), 16000);
  assert.equal(parsePcmSampleRate('audio/wav', 24000), 24000);
});

test('handleTts prioritizes gemini-4-live over WebSocket, converts PCM->WAV, enforces validation/admin, caches at edge, and falls back to REST TTS', async () => {
  assert.equal(GEMINI_TTS_MODELS[0].id, 'gemini-4-live');
  assert.equal(GEMINI_TTS_MODELS[0].transport, 'ws');
  assert.ok(GEMINI_TTS_MODELS.some((m) => m.id === 'gemini-3.8-flash-tts' && m.transport === 'rest'));

  const reply = (body, status = 200) => Response.json(body, { status });
  const corsHeaders = { 'Access-Control-Allow-Origin': 'http://127.0.0.1:8765', Vary: 'Origin' };

  // Non-admin blocked from /ai/tts-models
  const nonAdmin = await handleTts({
    request: new Request('https://worker.example/ai/tts-models', { method: 'GET' }),
    path: '/ai/tts-models',
    env: { GEMINI_API_KEY: 'test-key' },
    ctx: {},
    me: { id: 'u1' },
    isAdmin: false,
    now: Date.now(),
    data: {},
    reply,
    corsHeaders,
  });
  assert.equal(nonAdmin.status, 403);

  // Short text rejected
  const tooShort = await handleTts({
    request: new Request('https://worker.example/ai/tts', { method: 'POST' }),
    path: '/ai/tts',
    env: { GEMINI_API_KEY: 'test-key' },
    ctx: {},
    me: { id: 'u1' },
    isAdmin: false,
    now: Date.now(),
    data: { text: 'a' },
    reply,
    corsHeaders,
  });
  assert.equal(tooShort.status, 400);

  // Mock WebSocket + fetch + caches.default for end-to-end Gemini 4 Live WAV synthesis & edge cache HIT
  const origWebSocket = globalThis.WebSocket;
  const origFetch = globalThis.fetch;
  const origCaches = globalThis.caches;
  const fakeCache = new Map();
  let wsCalls = 0;
  let restCalls = 0;
  let wsShouldFail = false;
  const chunkA = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');
  const chunkB = Buffer.from(new Uint8Array(32).fill(9)).toString('base64');
  const enc = new TextEncoder();

  class FakeGeminiLiveWebSocket {
    constructor(url) {
      wsCalls++;
      this.url = url;
      this.readyState = 0;
      this.listeners = new Map();
      queueMicrotask(() => {
        if (wsShouldFail) {
          this.emit('close', { code: 1008, reason: 'quota 429' });
          return;
        }
        this.readyState = 1;
        this.emit('open', {});
      });
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    emit(type, ev) {
      for (const fn of this.listeners.get(type) || []) fn(ev);
    }
    send(raw) {
      const payload = JSON.parse(raw);
      if (payload.setup) {
        assert.equal(payload.setup.model, 'models/gemini-4-live');
        assert.deepEqual(payload.setup.generationConfig.responseModalities, ['AUDIO']);
        assert.equal(payload.setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Kore');
        // Google BidiGenerateContent returns binary UTF-8 ArrayBuffer frames
        queueMicrotask(() => {
          this.emit('message', { data: enc.encode(JSON.stringify({ setupComplete: {} })).buffer });
        });
      } else if (payload.clientContent) {
        queueMicrotask(() => {
          this.emit('message', {
            data: enc.encode(JSON.stringify({
              serverContent: {
                modelTurn: {
                  parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: chunkA } }],
                },
              },
            })).buffer,
          });
          this.emit('message', {
            data: enc.encode(JSON.stringify({
              serverContent: {
                modelTurn: {
                  parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: chunkB } }],
                },
                turnComplete: true,
              },
            })).buffer,
          });
        });
      }
    }
    close() {
      this.readyState = 3;
    }
  }

  globalThis.WebSocket = FakeGeminiLiveWebSocket;
  globalThis.caches = {
    default: {
      match: async (req) => {
        const hit = fakeCache.get(req.url);
        return hit ? hit.clone() : undefined;
      },
      put: async (req, res) => {
        fakeCache.set(req.url, res.clone());
      },
    },
  };
  globalThis.fetch = async (url) => {
    restCalls++;
    assert.match(String(url), /gemini-3\.8-flash-tts:generateContent/);
    return Response.json({
      candidates: [{
        content: {
          parts: [{
            inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: chunkA },
          }],
        },
      }],
    });
  };

  try {
    const r1 = await handleTts({
      request: new Request('https://worker.example/ai/tts', { method: 'POST' }),
      path: '/ai/tts',
      env: { GEMINI_API_KEY: 'test-key' },
      ctx: { waitUntil: (p) => p },
      me: { id: 'u2' },
      isAdmin: false,
      now: Date.now(),
      data: { text: 'Welcome to Study-OS.', lang: 'en', voice: 'Kore' },
      reply,
      corsHeaders,
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('Content-Type'), 'audio/wav');
    assert.equal(r1.headers.get('X-StudyOS-TTS-Model'), 'gemini-4-live');
    assert.equal(r1.headers.get('X-StudyOS-Cache'), 'MISS');
    const wavBytes = new Uint8Array(await r1.arrayBuffer());
    assert.equal(String.fromCharCode(...wavBytes.slice(0, 4)), 'RIFF');
    assert.equal(wavBytes.byteLength, 44 + 64);
    assert.equal(wsCalls, 1);
    assert.equal(restCalls, 0);

    // Second request hits edge cache without calling Gemini Live again
    const r2 = await handleTts({
      request: new Request('https://worker.example/ai/tts', { method: 'POST' }),
      path: '/ai/tts',
      env: { GEMINI_API_KEY: 'test-key' },
      ctx: { waitUntil: (p) => p },
      me: { id: 'u3' },
      isAdmin: false,
      now: Date.now(),
      data: { text: 'Welcome to Study-OS.', lang: 'en', voice: 'Kore' },
      reply,
      corsHeaders,
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get('X-StudyOS-Cache'), 'HIT');
    assert.equal(r2.headers.get('Access-Control-Allow-Origin'), 'http://127.0.0.1:8765');
    assert.equal(wsCalls, 1);

    // If Live WebSocket models fail with 429, cascades cleanly to gemini-3.8-flash-tts REST
    wsShouldFail = true;
    const r3 = await handleTts({
      request: new Request('https://worker.example/ai/tts', { method: 'POST' }),
      path: '/ai/tts',
      env: { GEMINI_API_KEY: 'test-key' },
      ctx: { waitUntil: (p) => p },
      me: { id: 'u4' },
      isAdmin: false,
      now: Date.now(),
      data: { text: 'Press O to open Reference.', lang: 'en', voice: 'Kore' },
      reply,
      corsHeaders,
    });
    assert.equal(r3.status, 200);
    assert.equal(r3.headers.get('X-StudyOS-TTS-Model'), 'gemini-3.8-flash-tts');
    assert.equal(restCalls, 1);
  } finally {
    globalThis.WebSocket = origWebSocket;
    globalThis.fetch = origFetch;
    globalThis.caches = origCaches;
  }
});

test('Spotlight Tour v3 ships multi-frame zoomy scenes, Gemini TTS MP3s, desktop_auth guard, and hidden Desktop pill', () => {
  // Desktop brand pill must carry `hidden` attribute in static HTML so cached Web CSS never renders StudyOS.noDesktop
  assert.match(INDEX_HTML, /<span class="brand-desktop-pill" id="brand-desktop-pill" hidden>Desktop<\/span>/);

  const storage = new Map();
  let startCalled = false;
  const windowObj = {
    location: { search: '?desktop_auth=1&desktop_origin=http%3A%2F%2F127.0.0.1%3A8765&desktop_state=abcdef1234567890' },
    StudyUI: { esc: (s) => String(s ?? ''), toast: () => {}, closeSettings: () => {} },
    StudyI18n: { getLang: () => 'en' },
    requestAnimationFrame: (fn) => { fn(); return 1; },
    cancelAnimationFrame: () => {},
  };
  const sandbox = {
    window: windowObj,
    document: {
      documentElement: { dataset: {} },
      getElementById: () => null,
      querySelector: () => null,
      addEventListener: () => {},
      removeEventListener: () => {},
      body: { appendChild: () => {} },
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    URLSearchParams,
    performance: { now: () => 0 },
    setTimeout: (fn) => { startCalled = true; fn(); return 1; },
    clearTimeout: () => {},
    requestAnimationFrame: windowObj.requestAnimationFrame,
    cancelAnimationFrame: windowObj.cancelAnimationFrame,
  };
  vm.createContext(sandbox);
  vm.runInContext(TOUR_JS, sandbox, { filename: 'spotlight-tour.js' });
  const tour = sandbox.window.StudySpotlightTour;

  // Must NOT auto-start during ?desktop_auth=1 handoff
  tour.maybeStartAfterSignup();
  assert.equal(startCalled, false);
  assert.equal(tour.isActive(), false);

  const steps = tour.getSteps();
  assert.equal(steps.length, 8);

  const refStep = steps.find((s) => s.id === 'reference-o');
  assert.ok(refStep, 'reference-o step must exist');
  assert.equal(refStep.scenes.length, 3, 'reference-o must showcase 3 choreographed zoomy scenes');
  assert.equal(refStep.scenes[0].keycap?.key, 'O');

  // Verify every single retina WebP scene and Gemini TTS MP3 clip exists on disk
  for (const step of steps) {
    assert.ok(Array.isArray(step.scenes) && step.scenes.length >= 2, `Step ${step.id} needs >=2 cinema scenes`);
    for (const sc of step.scenes) {
      const rel = sc.img.replace(/^\.\//, '');
      const fullImg = path.join(ROOT, 'app', 'public', rel);
      assert.ok(fs.existsSync(fullImg) && fs.statSync(fullImg).size > 5000, `Missing or tiny scene image: ${rel}`);
    }
    for (const lang of ['en', 'nb']) {
      const mp3 = path.join(ROOT, 'app', 'public', 'audio', 'tour', lang, `step-${step.id}.mp3`);
      assert.ok(fs.existsSync(mp3) && fs.statSync(mp3).size > 15000, `Missing or tiny Gemini TTS audio: ${lang}/step-${step.id}.mp3`);
    }
  }
});

test('Cinema Walkthrough scopes seen state per account, launches on new Google signup, and waits for open dialogs instead of silently aborting', () => {
  const storage = new Map([['study-os-spotlight-tour-v3:old-user', 'done']]);
  let openDialog = null;
  const dialogCloseListeners = [];
  let createdOverlay = null;
  let closedHookCalls = 0;

  const windowObj = {
    location: { search: '' },
    StudyUI: { esc: (s) => String(s ?? ''), toast: () => {}, closeSettings: () => {} },
    StudyI18n: { getLang: () => 'en' },
    StudyCommunity: { getCurrentProfile: () => ({ id: 'new-google-user' }) },
    StudyApp: { onSpotlightTourClosed: () => { closedHookCalls++; } },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
  const makeEl = () => ({
    isConnected: true,
    className: '',
    innerHTML: '',
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    setAttribute: () => {},
    appendChild: () => {},
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
    remove: () => {},
  });
  const sandbox = {
    window: windowObj,
    document: {
      documentElement: { dataset: {} },
      getElementById: () => null,
      querySelector: (sel) => (sel === 'dialog[open]' ? openDialog : null),
      createElement: () => {
        const el = makeEl();
        createdOverlay = el;
        return el;
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      body: { appendChild: () => {} },
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    URLSearchParams,
    performance: { now: () => 0 },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    requestAnimationFrame: windowObj.requestAnimationFrame,
    cancelAnimationFrame: windowObj.cancelAnimationFrame,
  };
  vm.createContext(sandbox);
  vm.runInContext(TOUR_JS, sandbox, { filename: 'spotlight-tour.js' });
  const tour = sandbox.window.StudySpotlightTour;

  // New Google user has NOT seen the tour even though old-user saw it in the same browser
  assert.equal(tour.hasSeen(), false);
  assert.equal(tour.isPendingOrUnseen(), true);

  // If another dialog (e.g. Passkey/Sync) is open during signup, tour waits for close instead of aborting!
  openDialog = {
    addEventListener: (ev, fn) => { if (ev === 'close') dialogCloseListeners.push(fn); },
  };
  tour.maybeStartAfterSignup({ isNewAccount: true });
  assert.equal(tour.isActive(), false);
  assert.equal(dialogCloseListeners.length, 1);

  // When that dialog closes, Cinema Walkthrough launches automatically!
  openDialog = null;
  dialogCloseListeners[0]();
  assert.equal(tour.isActive(), true);
  assert.ok(createdOverlay);

  // Finishing the tour marks new-google-user seen AND triggers StudyApp.onSpotlightTourClosed() for deferred BI Sync prompt
  tour.finish(false);
  assert.equal(tour.isActive(), false);
  assert.equal(storage.get('study-os-spotlight-tour-v3:new-google-user'), 'done');
  assert.equal(closedHookCalls, 1);
});

test('Contextual feature guides (Live Pad, Split Reference Peek, Exams, Notes, Adamlite) ship verified assets, GPU-projected inline cursor, lazy-loader proxy, and Runner key isolation', () => {
  const LAZY_JS = fs.readFileSync(path.join(ROOT, 'app/public/js/lazy-loader.js'), 'utf8');
  const RUNNER_JS = fs.readFileSync(path.join(ROOT, 'app/public/js/runner.js'), 'utf8');

  // 1. Zero per-frame layout thrash inside tickCinemaFrame (GPU translate3d & scaleX only)
  const tickStart = TOUR_JS.indexOf('function tickCinemaFrame');
  const tickEnd = TOUR_JS.indexOf('function seekToFraction');
  assert.ok(tickStart > 0 && tickEnd > tickStart);
  const tickBody = TOUR_JS.slice(tickStart, tickEnd);
  assert.doesNotMatch(tickBody, /\.style\.(left|top|width)\s*=/, 'tickCinemaFrame must never trigger per-frame layout via style.left/top/width');
  assert.doesNotMatch(tickBody, /\.querySelector(?:All)?\(/, 'tickCinemaFrame must use cached stageRefs instead of per-frame querySelector');
  assert.match(tickBody, /50 \+ scale \* \(px \+ tx - 50\)/, 'cursor must project screenshot coordinates through live camera scale & pan');
  assert.match(tickBody, /translate3d\(/, 'cursor must position via GPU translate3d');
  assert.match(tickBody, /scaleX\(/, 'progress bars must animate via GPU scaleX');

  // 2. Lazy loader exposes openFeatureGuide, maybeShowFeatureGuide, and hasSeenFeature
  assert.match(LAZY_JS, /openFeatureGuide/);
  assert.match(LAZY_JS, /maybeShowFeatureGuide/);
  assert.match(LAZY_JS, /hasSeenFeature/);

  // 3. Runner guards shortcuts when tour overlay is open & triggers Live Pad + Ref Peek guides
  assert.match(RUNNER_JS, /getElementById\('study-tour-overlay'\)/);
  assert.match(RUNNER_JS, /maybeShowFeatureGuide\?\.\('pad'/);
  assert.match(RUNNER_JS, /openFeatureGuide\?\.\('ref-peek'/);

  // 4. Contextual feature guide runtime checks + on-disk assets & Gemini 4 TTS MP3s
  const storage = new Map();
  let navCalls = 0;
  let confirmCalls = 0;
  let closeCalls = 0;
  const listeners = new Map();
  const makeEl = () => ({
    isConnected: true,
    className: '',
    innerHTML: '',
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    setAttribute: () => {},
    appendChild: () => {},
    addEventListener: () => {},
    getBoundingClientRect: () => ({ width: 640, height: 400 }),
    querySelector: (sel) => {
      if (sel === '#study-tour-next') {
        return {
          addEventListener: (ev, fn) => listeners.set(`${sel}:${ev}`, fn),
        };
      }
      return null;
    },
    querySelectorAll: () => [],
    remove: () => {},
  });
  const windowObj = {
    location: { search: '' },
    StudyUI: { esc: (s) => String(s ?? ''), toast: () => {}, closeSettings: () => {} },
    StudyI18n: { getLang: () => 'en' },
    StudyApp: { navigate: async () => { navCalls++; } },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
  const sandbox = {
    window: windowObj,
    document: {
      documentElement: { dataset: {} },
      getElementById: () => null,
      querySelector: () => null,
      createElement: () => makeEl(),
      addEventListener: () => {},
      removeEventListener: () => {},
      body: { appendChild: () => {} },
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    URLSearchParams,
    performance: { now: () => 0 },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    requestAnimationFrame: windowObj.requestAnimationFrame,
    cancelAnimationFrame: windowObj.cancelAnimationFrame,
  };
  vm.createContext(sandbox);
  vm.runInContext(TOUR_JS, sandbox, { filename: 'spotlight-tour.js' });
  const tour = sandbox.window.StudySpotlightTour;

  const guides = tour.getFeatureGuides();
  for (const key of ['pad', 'ref-peek', 'exams', 'notes', 'adamlite']) {
    const g = guides[key];
    assert.ok(g, `Feature guide "${key}" must exist`);
    assert.ok(Array.isArray(g.scenes) && g.scenes.length >= 2, `Feature guide "${key}" needs >=2 scenes`);
    for (const sc of g.scenes) {
      const rel = sc.img.replace(/^\.\//, '');
      const fullImg = path.join(ROOT, 'app', 'public', rel);
      assert.ok(fs.existsSync(fullImg) && fs.statSync(fullImg).size > 5000, `Missing scene image for ${key}: ${rel}`);
    }
    for (const lang of ['en', 'nb']) {
      const mp3 = path.join(ROOT, 'app', 'public', 'audio', 'tour', lang, `step-${g.id}.mp3`);
      assert.ok(fs.existsSync(mp3) && fs.statSync(mp3).size > 15000, `Missing TTS audio for ${key}: ${lang}/step-${g.id}.mp3`);
    }
  }

  // First time Live Pad is selected -> launches guide without navigating away
  assert.equal(tour.hasSeenFeature('pad'), false);
  const opened = tour.maybeShowFeatureGuide('pad', {
    autoVoice: false,
    onConfirm: () => { confirmCalls++; },
    onClose: () => { closeCalls++; },
  });
  assert.equal(opened, true);
  assert.equal(tour.isActive(), true);
  assert.equal(navCalls, 0);

  // Clicking primary CTA runs onConfirm synchronously, marks feature seen, and fires onClose
  listeners.get('#study-tour-next:click')?.();
  assert.equal(confirmCalls, 1);
  assert.equal(closeCalls, 1);
  assert.equal(tour.isActive(), false);
  assert.equal(tour.hasSeenFeature('pad'), true);

  // Second call to maybeShowFeatureGuide('pad') is a clean no-op
  assert.equal(tour.maybeShowFeatureGuide('pad', { autoVoice: false }), false);
});
