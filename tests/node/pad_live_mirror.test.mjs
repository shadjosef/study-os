import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const padSnapSrc = fs.readFileSync(new URL('../../app/public/js/pad-snap.js', import.meta.url), 'utf8');
const runnerSrc = fs.readFileSync(new URL('../../app/public/js/runner.js', import.meta.url), 'utf8');

function createPadSnapHarness({
  profileToken = '',
  apiBase = 'https://api.studyos.test',
  fetchImpl = null,
  wsFactory = null,
  studyRunner = null,
} = {}) {
  const storage = new Map();
  if (profileToken) storage.set('study-os-community-profile', profileToken);
  const fetchCalls = [];
  const sockets = [];
  const timers = [];

  class MockWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0; // CONNECTING
      this.sent = [];
      this.onopen = null;
      this.onmessage = null;
      this.onerror = null;
      this.onclose = null;
      sockets.push(this);
      if (wsFactory) wsFactory(this);
    }
    send(data) {
      this.sent.push(data);
    }
    close(code = 1000, reason = '') {
      this.readyState = 3;
      this.onclose?.({ code, reason });
    }
    _open() {
      this.readyState = 1;
      this.onopen?.({});
    }
    _receive(objOrStr) {
      const data = typeof objOrStr === 'string' ? objOrStr : JSON.stringify(objOrStr);
      this.onmessage?.({ data });
    }
  }

  const defaultFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    fetchCalls.push({ url, method: init.method || 'GET', headers: init.headers || {}, body });
    if (fetchImpl) return fetchImpl(url, init, body);
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    };
  };

  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Map,
    Set,
    Array,
    Object,
    Number,
    String,
    Boolean,
    Promise,
    Error,
    Uint8Array,
    Uint16Array,
    TextEncoder,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    setTimeout: (fn, ms) => {
      const id = timers.length + 1;
      timers.push({ id, fn, ms, cleared: false, interval: false });
      return id;
    },
    clearTimeout: (id) => {
      const t = timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
    setInterval: (fn, ms) => {
      const id = timers.length + 1;
      timers.push({ id, fn, ms, cleared: false, interval: true });
      return id;
    },
    clearInterval: (id) => {
      const t = timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
    fetch: defaultFetch,
    WebSocket: MockWebSocket,
    location: { protocol: 'https:', hostname: 'studyos.no', origin: 'https://studyos.no' },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    document: {
      hidden: false,
      documentElement: { dataset: { communityApi: apiBase } },
      getElementById: () => null,
    },
    navigator: {},
  };
  sandbox.window = sandbox;
  if (studyRunner) sandbox.window.StudyRunner = studyRunner;

  vm.runInNewContext(padSnapSrc, sandbox);
  return {
    padSnap: sandbox.window.StudyPadSnap,
    storage,
    fetchCalls,
    sockets,
    timers,
    sandbox,
  };
}

function createRunnerHarness({
  catalog = [],
  records = {},
  profileToken = '',
  fetchImpl = null,
  padSnap = null,
} = {}) {
  const storage = new Map();
  storage.set('study-os-web-state-v1', JSON.stringify({ records, attempts: [], examResults: {} }));
  if (profileToken) storage.set('study-os-community-profile', profileToken);

  const elementsById = new Map();
  const toasts = [];
  const fetchCalls = [];
  const refDrawerCalls = [];
  const difficultyCalls = [];
  const statusCalls = [];

  function makeEl(id = '', tag = 'DIV') {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const children = [];
    const el = {
      id,
      tagName: tag.toUpperCase(),
      hidden: false,
      disabled: false,
      open: false,
      value: '',
      textContent: '',
      _innerHTML: '',
      style: { cssText: '', setProperty() {} },
      dataset: {},
      isConnected: true,
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, force) => {
          const on = force === undefined ? !classes.has(c) : Boolean(force);
          if (on) classes.add(c);
          else classes.delete(c);
          return on;
        },
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      toggleAttribute: (k, force) => {
        if (force) attrs.set(k, '');
        else attrs.delete(k);
      },
      appendChild: (child) => {
        children.push(child);
        if (child?.id) elementsById.set(child.id, child);
        return child;
      },
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      dispatchEvent: () => true,
      click: () => {
        el.clickedCount = (el.clickedCount || 0) + 1;
        for (const fn of listeners.get('click') || []) {
          fn({ target: el, currentTarget: el, preventDefault() {}, stopPropagation() {} });
        }
      },
      closest: () => null,
      querySelector: (sel) => {
        if (sel.startsWith('#')) return elementsById.get(sel.slice(1)) || null;
        return null;
      },
      querySelectorAll: () => [],
      get innerHTML() { return el._innerHTML; },
      set innerHTML(val) { el._innerHTML = String(val ?? ''); },
    };
    if (id) elementsById.set(id, el);
    return el;
  }

  for (const id of [
    'global-header', 'runner-header', 'view-runner', 'checkin-modal',
    'checkin-summary-header', 'runner-notice', 'runner-question-card',
    'runner-jump-panel', 'runner-jump-grid', 'run-header-title',
    'run-header-index', 'run-header-kind', 'run-obsidian-app-link',
    'run-ref-btn', 'run-al-btn', 'run-layout-btn', 'run-pace-target',
    'run-pace-par', 'runner-pace', 'run-live-pill', 'run-pace-you-lbl',
    'run-pace-you', 'run-pace-status', 'run-exit-btn', 'inp-written-draft',
  ]) {
    makeEl(id);
  }
  elementsById.get('checkin-modal').hidden = true;
  elementsById.get('view-runner').hidden = false;

  const body = makeEl('', 'BODY');
  const sandbox = {
    console,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: (fn) => fn(),
    ResizeObserver: class { observe() {} disconnect() {} },
    Event: class { constructor(type) { this.type = type; } },
    Date,
    Math,
    JSON,
    Map,
    Set,
    RegExp,
    Array,
    Object,
    Number,
    String,
    Boolean,
    Promise,
    Error,
    URL,
    fetch: async (url, init = {}) => {
      const bodyObj = init.body ? JSON.parse(init.body) : null;
      fetchCalls.push({ url, method: init.method || 'GET', headers: init.headers || {}, body: bodyObj });
      if (fetchImpl) return fetchImpl(url, init, bodyObj);
      return { ok: false, status: 500, json: async () => ({ error: 'unmocked' }) };
    },
    navigator: { userAgent: 'Mozilla/5.0 (Macintosh)' },
    innerWidth: 1280,
    innerHeight: 800,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    document: {
      hidden: false,
      hasFocus: () => true,
      documentElement: { dataset: { studyMode: 'web', communityApi: 'https://api.studyos.test' } },
      body,
      getElementById: (id) => elementsById.get(id) || null,
      querySelector: (sel) => {
        if (sel.startsWith('#')) return elementsById.get(sel.slice(1)) || null;
        return null;
      },
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: (tag) => makeEl('', tag),
    },
  };
  sandbox.window = sandbox;
  sandbox.window.scrollTo = () => {};
  sandbox.window.matchMedia = () => ({ matches: false, addEventListener: () => {} });
  sandbox.window.addEventListener = () => {};
  sandbox.window.StudyPdf = { warm() {}, dispose() {}, disposeInline() {}, bindExcerpts() {} };
  sandbox.window.StudyQuestionCopy = { bind() {} };
  sandbox.window.StudyTutor = { open() {}, changed() {} };
  sandbox.window.StudyUI = {
    esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    examLabel: (s) => String(s ?? ''),
    clockSec: (s) => `${Math.round(Number(s) || 0)}s`,
    minLabel: (m) => `${Math.round(Number(m) || 0)}m`,
    renderInlineMath: (s) => String(s ?? ''),
    renderMarkdownWithMath: (s) => String(s ?? ''),
    toast: (msg) => { toasts.push(String(msg)); },
    openReferenceDrawer: (...args) => { refDrawerCalls.push(args); },
    isReferenceDrawerOpen: () => false,
    closeReferenceDrawer: () => {},
    workClock: { getState: () => ({ mode: 'working' }), ensureWorking: () => {}, getScreenStats: () => ({}) },
    devMode: { isActive: () => false },
    icon: (name) => `<svg data-icon="${name}"></svg>`,
  };
  sandbox.window.StudyCore = {
    parseWiseflowNumber: () => null,
    formatWfNum: (x) => String(x),
    gradeSingleWiseflowField: () => ({ passed: false }),
    evaluateWiseflowSheet: () => ({ accuracy: 0 }),
    evaluateNumericCheck: () => ({ passed: false }),
    gradeFromPct: (p) => ({ letter: p >= 85 ? 'A' : 'C', cls: 'grade-a', toA: 0 }),
  };
  sandbox.window.StudyApp = {
    getCatalog: () => catalog,
    getProgressRecord: (qid) => records[qid] || null,
    getExamResultsMap: () => ({}),
    showRawView: () => {},
    flushPendingDrafts: () => {},
    debouncedSaveDraft: () => {},
    saveDraft: () => {},
    setQuestionDifficulty: async (qid, diff) => { difficultyCalls.push({ qid, diff }); },
    setQuestionStatus: async (qids, status) => {
      statusCalls.push({ qids, status });
      for (const id of qids) records[id] = { ...(records[id] || {}), status };
    },
    recordAttempt: async () => ({}),
    isStaticMode: () => true,
    navigate: () => {},
  };
  if (padSnap) sandbox.window.StudyPadSnap = padSnap;

  vm.runInNewContext(runnerSrc, sandbox);
  return {
    runner: sandbox.window.StudyRunner,
    elementsById,
    toasts,
    fetchCalls,
    refDrawerCalls,
    difficultyCalls,
    statusCalls,
    sandbox,
  };
}

// ============================================================================
// 1. PURE `applyInkEvent` REDUCER TESTS
// ============================================================================

test('applyInkEvent handles ink_start, ink_pts, ink_end, ink_undo, ink_redo, ink_clear, ink_sync purely', () => {
  const { padSnap } = createPadSnapHarness();
  const s0 = {};

  const plain = (v) => JSON.parse(JSON.stringify(v));

  // ink_start
  const s1 = padSnap.applyInkEvent(s0, {
    type: 'ink_start',
    qKey: 'eba:q1',
    id: 'st-1',
    tool: 'pen',
    color: '#0f172a',
    size: 3.6,
    pts: [[1000, 2000, 36]],
  });
  assert.deepEqual(s0, {}, 'Input store must not be mutated');
  assert.equal(s1['eba:q1'].strokes.length, 1);
  assert.equal(s1['eba:q1'].strokes[0].id, 'st-1');
  assert.deepEqual(plain(s1['eba:q1'].strokes[0].pts), [[1000, 2000, 36]]);
  assert.equal(s1['eba:q1'].strokes[0].done, false);

  // ink_pts appends batch cleanly
  const s2 = padSnap.applyInkEvent(s1, {
    type: 'ink_pts',
    qKey: 'eba:q1',
    id: 'st-1',
    pts: [[1500, 2200, 42], [2000, 2600, 38]],
  });
  assert.equal(s1['eba:q1'].strokes[0].pts.length, 1, 'Previous state remains immutable');
  assert.equal(s2['eba:q1'].strokes[0].pts.length, 3);
  assert.deepEqual(plain(s2['eba:q1'].strokes[0].pts[2]), [2000, 2600, 38]);

  // ink_end marks stroke done + appends final tail point
  const s3 = padSnap.applyInkEvent(s2, {
    type: 'ink_end',
    qKey: 'eba:q1',
    id: 'st-1',
    pts: [[2400, 2800, 34]],
  });
  assert.equal(s3['eba:q1'].strokes[0].done, true);
  assert.equal(s3['eba:q1'].strokes[0].pts.length, 4);

  // Add second highlighter stroke
  const s4 = padSnap.applyInkEvent(s3, {
    type: 'ink_start',
    qKey: 'eba:q1',
    stroke: {
      id: 'st-2',
      tool: 'highlighter',
      color: '#facc15',
      size: 18,
      pts: [[500, 500, 180], [3000, 500, 180]],
      done: true,
    },
  });
  assert.equal(s4['eba:q1'].strokes.length, 2);
  assert.equal(s4['eba:q1'].strokes[1].tool, 'highlighter');

  // ink_undo pops last stroke to redo
  const s5 = padSnap.applyInkEvent(s4, { type: 'ink_undo', qKey: 'eba:q1' });
  assert.equal(s5['eba:q1'].strokes.length, 1);
  assert.equal(s5['eba:q1'].redo.length, 1);
  assert.equal(s5['eba:q1'].redo[0].id, 'st-2');

  // ink_redo restores stroke from redo
  const s6 = padSnap.applyInkEvent(s5, { type: 'ink_redo', qKey: 'eba:q1' });
  assert.equal(s6['eba:q1'].strokes.length, 2);
  assert.equal(s6['eba:q1'].redo.length, 0);
  assert.equal(s6['eba:q1'].strokes[1].id, 'st-2');

  // New ink_start after undo clears redo stack
  const s5b = padSnap.applyInkEvent(s5, {
    type: 'ink_start',
    qKey: 'eba:q1',
    id: 'st-3',
    tool: 'eraser',
    pts: [[1200, 2100, 200]],
  });
  assert.equal(s5b['eba:q1'].redo.length, 0);
  assert.equal(s5b['eba:q1'].strokes[1].tool, 'eraser');

  // ink_clear empties strokes & redo for target qKey
  const s7 = padSnap.applyInkEvent(s6, { type: 'ink_clear', qKey: 'eba:q1' });
  assert.deepEqual(plain(s7['eba:q1']), { strokes: [], redo: [] });

  // ink_sync replaces strokes for qKey cleanly
  const s8 = padSnap.applyInkEvent(s7, {
    type: 'ink_sync',
    qKey: 'eba:q1',
    strokes: [
      { id: 'sync-1', tool: 'pen', color: '#2563eb', size: 4, pts: [[100, 100, 40], [9000, 8000, 44]], done: true },
    ],
  });
  assert.equal(s8['eba:q1'].strokes.length, 1);
  assert.equal(s8['eba:q1'].strokes[0].color, '#2563eb');
});

test('applyInkEvent guarantees multi-question isolation across qKeys', () => {
  const { padSnap } = createPadSnapHarness();
  let store = {};
  store = padSnap.applyInkEvent(store, {
    type: 'ink_start',
    qKey: 'q-alpha',
    id: 'a1',
    tool: 'pen',
    pts: [[100, 200, 36]],
  });
  store = padSnap.applyInkEvent(store, {
    type: 'ink_start',
    qKey: 'q-beta',
    id: 'b1',
    tool: 'pen',
    pts: [[5000, 5000, 36]],
  });
  store = padSnap.applyInkEvent(store, {
    type: 'ink_clear',
    qKey: 'q-alpha',
  });
  assert.equal(store['q-alpha'].strokes.length, 0);
  assert.equal(store['q-beta'].strokes.length, 1);
  assert.equal(store['q-beta'].strokes[0].id, 'b1');

  // Multi-key ink_sync preserves unaffected questions
  store = padSnap.applyInkEvent(store, {
    type: 'ink_sync',
    inkByQKey: {
      'q-gamma': [{ id: 'g1', tool: 'pen', color: '#0f172a', pts: [[400, 600, 30]], done: true }],
    },
  });
  assert.equal(store['q-beta'].strokes.length, 1);
  assert.equal(store['q-gamma'].strokes.length, 1);
});

// ============================================================================
// 2. NORMALIZED 0..10000 COORDINATE SCALING
// ============================================================================

test('projectInkPoint maps normalized 0..10000 coordinates and w10 stroke widths accurately at any zoom', () => {
  const { padSnap } = createPadSnapHarness();
  const origin = padSnap.projectInkPoint([0, 0, 36], 1000, 625);
  assert.equal(origin.x, 0);
  assert.equal(origin.y, 0);
  assert.ok(Math.abs(origin.w - 3.6) < 1e-6);

  const mid = padSnap.projectInkPoint([5000, 5000, 36], 640, 400);
  assert.equal(mid.x, 320);
  assert.equal(mid.y, 200);
  assert.ok(Math.abs(mid.w - 3.6 * 0.64) < 1e-6);

  const clamped = padSnap.projectInkPoint([-200, 15000, 180], 1360, 850);
  assert.equal(clamped.x, 0);
  assert.equal(clamped.y, 850);
  assert.ok(Math.abs(clamped.w - 18 * 1.36) < 1e-6);
});

// ============================================================================
// 3. ZERO-QR ACCOUNT AUTO-PAIRING & REAL-TIME WEBSOCKET PROTOCOL
// ============================================================================

test('getAuthHeaders and autoEnsureAccountSession attach Bearer token on POST /pad/session', async () => {
  const { padSnap, fetchCalls } = createPadSnapHarness({
    profileToken: 'sos_test_token_12345',
    fetchImpl: async (url) => {
      if (url.endsWith('/pad/session')) {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            ok: true,
            code: 'AB23CD',
            hostToken: 'a'.repeat(64),
            pushKey: 'b'.repeat(32),
            expiresAt: Date.now() + 86_400_000,
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });

  assert.deepEqual(JSON.parse(JSON.stringify(padSnap.getAuthHeaders())), {
    Authorization: 'Bearer sos_test_token_12345',
  });
  const sess = await padSnap.autoEnsureAccountSession({ activeTitle: 'Task 1', activeCourse: 'EBA 1181' });
  assert.equal(sess.code, 'AB23CD');
  assert.equal(sess.accountBound, true);
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].headers.Authorization, 'Bearer sos_test_token_12345');

  // Second call with same token reuses session without creating another one
  const sess2 = await padSnap.autoEnsureAccountSession({ activeTitle: 'Task 1', activeCourse: 'EBA 1181' });
  assert.equal(sess2.code, 'AB23CD');
  assert.equal(fetchCalls.filter((c) => c.url.endsWith('/pad/session')).length, 1);
});

test('connectRealtime opens wss:// socket, handles presence/ink/cursor/action/snap, and deduplicates actions', async () => {
  const events = { ink: [], presence: [], actions: [], snaps: [] };
  const { padSnap, sockets, fetchCalls } = createPadSnapHarness({
    profileToken: 'sos_live_tok',
    fetchImpl: async (url) => {
      if (url.endsWith('/pad/session')) {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            ok: true,
            code: 'XY78ZW',
            hostToken: 'c'.repeat(64),
            pushKey: 'd'.repeat(32),
            expiresAt: Date.now() + 86_400_000,
          }),
        };
      }
      if (url.endsWith('/pad/ws-ticket')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            wsSupported: true,
            wsPath: '/pad/ws',
            code: 'XY78ZW',
            role: 'host',
            ticket: 'tkt_999',
            expiresIn: 60,
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    },
  });

  await padSnap.autoEnsureAccountSession({ activeTitle: 'Derivative Q1', activeCourse: 'EBA 1181' });
  padSnap.connectRealtime({
    onInk: (e) => events.ink.push(e),
    onPresence: (p) => events.presence.push(p),
    onAction: (a) => events.actions.push(a),
    onSnap: (s) => events.snaps.push(s),
  });

  // Flush microtasks for ticket fetch
  await new Promise((r) => setImmediate(r));
  assert.equal(sockets.length, 1);
  assert.ok(sockets[0].url.startsWith('wss://api.studyos.test/pad/ws?'));

  sockets[0]._open();
  assert.equal(padSnap.isRealtimeConnected(), true);

  // Incoming hello with existing strokes & online pad peer
  sockets[0]._receive({
    type: 'hello',
    peers: { host: 1, pad: 1 },
    inkByQKey: {
      'q:1': [{ id: 's0', tool: 'pen', color: '#0f172a', pts: [[100, 100, 36]], done: true }],
    },
  });
  assert.equal(padSnap.isPadOnline(), true);
  assert.equal(padSnap.getLiveInkStrokes('q:1').length, 1);

  // Live ink_start + ink_pts + cursor
  sockets[0]._receive({ type: 'ink_start', qKey: 'q:1', id: 's1', tool: 'pen', pts: [[200, 300, 40]] });
  sockets[0]._receive({ type: 'ink_pts', qKey: 'q:1', id: 's1', pts: [[400, 500, 44]] });
  sockets[0]._receive({ type: 'cursor', qKey: 'q:1', x: 450, y: 520, down: true });
  assert.equal(padSnap.getLiveInkStrokes('q:1').length, 2);
  assert.equal(padSnap.getLiveCursor().x, 450);

  // Action deduplication against lastActionSeq
  sockets[0]._receive({ type: 'action', actionSeq: 3, action: { type: 'next', seq: 3 } });
  sockets[0]._receive({ type: 'action', actionSeq: 3, action: { type: 'next', seq: 3 } });
  await new Promise((r) => setImmediate(r));
  assert.equal(events.actions.length, 1);
  assert.equal(events.actions[0].type, 'next');

  // Snap with autoOcr flag preserved
  sockets[0]._receive({
    type: 'snap',
    snapSeq: 2,
    snap: { seq: 2, dataUrl: 'data:image/jpeg;base64,AAAA', name: 'pad.jpg', autoOcr: true },
  });
  assert.equal(events.snaps.length, 1);
  assert.equal(events.snaps[0].autoOcr, true);

  // updateContext pushes immediately over WS
  padSnap.updateContext({
    activeTitle: 'Derivative Q2',
    activeCourse: 'EBA 1181',
    activeState: { questionId: 'q:2', title: 'Derivative Q2' },
  }, { force: true });
  const wsCtxMsgs = sockets[0].sent
    .map((raw) => { try { return JSON.parse(raw); } catch { return null; } })
    .filter((m) => m?.type === 'context');
  assert.ok(wsCtxMsgs.length >= 1);
  assert.equal(wsCtxMsgs[wsCtxMsgs.length - 1].activeState.questionId, 'q:2');

  // Redundant /pad/pull HTTP calls should be paused while WS is connected
  const pullsBefore = fetchCalls.filter((c) => c.url.endsWith('/pad/pull')).length;
  padSnap.stopPolling();
  assert.equal(padSnap.isRealtimeConnected(), false);
  assert.ok(pullsBefore <= 1);
});

// ============================================================================
// 4. `getPadQuestionSnapshot` ANTI-SPOILER & REMAPPING + 11-ACTION REMOTE + OCR
// ============================================================================

test('getPadQuestionSnapshot never leaks correctChoice or solutionSummary before reveal, and remaps MCQ after reveal', () => {
  const mcqQuestion = {
    id: 'ob:q1',
    courseId: 'ob-1',
    title: 'Culture Forces MCQ',
    kind: 'mcq',
    promptMarkdown: 'Which three forces sustain culture?',
    options: ['Hierarchy', 'Selection, top management, socialization', 'Technology', 'Budgeting'],
    answerIndex: 1,
    hints: ['Think about the three-force triad in Robbins & Judge.', 'Focus on people & leadership.'],
    solutionMarkdown: '**Correct Answer: B** — Selection, top management, and socialization. Distractors A, C, and D are structural.',
    pacing: { learning: { target: 2 }, exam: { target: 2 } },
  };
  const writtenQuestion = {
    id: 'math:q2',
    courseId: 'ob-1',
    title: 'Find f\'(x)',
    kind: 'written',
    promptMarkdown: 'Differentiate $f(x) = x^3 + 2x$.',
    hints: ['Apply the power rule term by term.'],
    solutionMarkdown: 'Final answer: $f\'(x) = 3x^2 + 2$.',
    pacing: { learning: { target: 3 }, exam: { target: 3 } },
  };
  const courseMeta = {
    courseId: 'ob-1',
    code: 'EXC 3460',
    shortTitle: 'OB',
    title: 'Organizational Behavior',
    obsidian: { mainReference: 'ob-ref.md' },
  };

  const { runner } = createRunnerHarness({
    catalog: [courseMeta],
  });

  runner.startRun({
    courseMeta,
    bank: { questions: [mcqQuestion, writtenQuestion], sources: {} },
    questionIds: ['ob:q1', 'math:q2'],
    mode: 'practice',
  });

  // BEFORE REVEAL: zero leakage!
  const before = runner.getPadQuestionSnapshot();
  assert.equal(before.questionId, 'ob:q1');
  assert.equal(before.revealed, false);
  assert.equal(before.correctChoice, null, 'MUST NEVER leak correctChoice before reveal');
  assert.equal(before.solutionSummary, '', 'MUST NEVER leak solutionSummary before reveal');
  assert.equal(before.hintText, '', 'MUST NOT show hintText before hint requested');
  assert.equal(before.hasPrev, false);
  assert.equal(before.hasNext, true);
  assert.equal(before.canReveal, true);
  assert.equal(before.canHint, true);
  assert.equal(before.flagged, false);
  assert.equal(before.ocrStatus, '');
  assert.equal(before.ocrText, '');

  // Trigger show_hint via applyPadAction
  const hintRes = runner.applyPadAction({ type: 'show_hint' });
  assert.equal(hintRes.ok, true);
  const afterHint = runner.getPadQuestionSnapshot();
  assert.ok(afterHint.hintText.includes('Robbins & Judge'));
  assert.equal(afterHint.canHint, true, 'One more hint remains');
  assert.equal(afterHint.correctChoice, null, 'Still must not leak correctChoice after hint');
  assert.equal(afterHint.solutionSummary, '', 'Still must not leak solutionSummary after hint');

  // Force deterministic non-identity option order to verify remapped correctChoice & solutionSummary
  const run = runner.getRun();
  const st = run.items['ob:q1'];
  st.optionOrder = [2, 3, 1, 0]; // original index 1 ('B') is now displayed at index 2 ('C')!

  // Reveal via applyPadAction
  const revRes = runner.applyPadAction({ type: 'reveal_solution' });
  assert.equal(revRes.ok, true);
  const afterReveal = runner.getPadQuestionSnapshot();
  assert.equal(afterReveal.revealed, true);
  assert.equal(afterReveal.correctChoice, 2, 'correctChoice must match displayed index in shuffled optionOrder');
  assert.ok(afterReveal.solutionSummary.includes('Correct Answer: C'), 'solutionSummary must remap letter B -> C');
  assert.equal(afterReveal.canReveal, false);
  assert.equal(afterReveal.canHint, false);

  // Flag toggle & notes toggle
  const flagRes = runner.applyPadAction({ type: 'flag_question' });
  assert.equal(flagRes.ok, true);
  assert.equal(runner.getPadQuestionSnapshot().flagged, true);

  const notesRes = runner.applyPadAction({ type: 'toggle_notes' });
  assert.equal(notesRes.ok, true);

  // Next & Prev navigation
  assert.equal(runner.applyPadAction({ type: 'next' }).ok, true);
  assert.equal(runner.getPadQuestionSnapshot().questionId, 'math:q2');
  assert.equal(runner.getPadQuestionSnapshot().hasPrev, true);
  assert.equal(runner.getPadQuestionSnapshot().hasNext, false);
  assert.equal(runner.applyPadAction({ type: 'prev' }).ok, true);
  assert.equal(runner.getPadQuestionSnapshot().questionId, 'ob:q1');

  // Got it & Revisit advance when revealed
  assert.equal(runner.applyPadAction({ type: 'got_it' }).ok, true);
  assert.equal(runner.getPadQuestionSnapshot().questionId, 'math:q2');
  assert.equal(runner.applyPadAction({ type: 'reveal_solution' }).ok, true);
  assert.equal(runner.applyPadAction({ type: 'revisit' }).ok, true);
});

test('getPadQuestionSnapshot blocks spoilers and reveal/hint actions during blind exam mode', () => {
  const mcq = {
    id: 'ex:q1',
    courseId: 'c1',
    title: 'Blind Q1',
    kind: 'mcq',
    promptMarkdown: 'Pick one',
    options: ['Alpha', 'Beta'],
    answerIndex: 0,
    hints: ['Secret hint'],
    solutionMarkdown: '**Correct Answer: A**',
    pacing: { learning: { target: 2 }, exam: { target: 2 } },
  };
  const courseMeta = { courseId: 'c1', code: 'EXC 3420', title: 'Econ' };
  const { runner } = createRunnerHarness({ catalog: [courseMeta] });

  runner.startRun({
    courseMeta,
    bank: { questions: [mcq], sources: {} },
    questionIds: ['ex:q1'],
    mode: 'exam',
    examStyle: 'blind',
    durationMinutes: 60,
  });

  const snap = runner.getPadQuestionSnapshot();
  assert.equal(snap.revealed, false);
  assert.equal(snap.correctChoice, null);
  assert.equal(snap.solutionSummary, '');
  assert.equal(snap.hintText, '');
  assert.equal(snap.canReveal, false);
  assert.equal(snap.canHint, false);

  assert.equal(runner.applyPadAction({ type: 'reveal_solution' }).ok, false);
  assert.equal(runner.applyPadAction({ type: 'show_hint' }).ok, false);
  assert.equal(runner.applyPadAction({ type: 'check_answer' }).ok, false);
  assert.equal(runner.applyPadAction({ type: 'submit_ink_ocr' }).ok, false);
});

test('runPadInkOcr calls /ai/tutor with Bearer auth, inserts transcription into draft, updates snapshot, and toasts', async () => {
  const q = {
    id: 'math:ocr1',
    courseId: 'math-1',
    title: 'Chain Rule',
    kind: 'written',
    promptMarkdown: 'Find the derivative of $y = (3x + 1)^2$.',
    solutionMarkdown: '$y\' = 6(3x + 1)$',
    pacing: { learning: { target: 3 }, exam: { target: 3 } },
  };
  const courseMeta = { courseId: 'math-1', code: 'EBA 1181', title: 'Mathematics' };
  const syncSnapshots = [];

  const { runner, fetchCalls, toasts, elementsById } = createRunnerHarness({
    catalog: [courseMeta],
    profileToken: 'sos_ocr_token',
    padSnap: {
      getApiBase: () => 'https://api.studyos.test',
      getActiveSession: () => null,
      getPeerStatus: () => ({ paired: false, wsConnected: false, padOnline: false, mode: 'off' }),
      getLiveInkStrokes: () => [],
      syncActiveQuestion: () => {
        syncSnapshots.push(runner.getPadQuestionSnapshot());
      },
    },
    fetchImpl: async (url) => {
      assert.equal(url, 'https://api.studyos.test/ai/tutor');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          reply: "y' = 2(3x + 1) * 3 = 6(3x + 1)",
        }),
      };
    },
  });

  runner.startRun({
    courseMeta,
    bank: { questions: [q], sources: {} },
    questionIds: ['math:ocr1'],
    mode: 'practice',
  });

  const ocrRes = await runner.runPadInkOcr('data:image/jpeg;base64,/9j/4AAQSkZJRg==');
  assert.equal(ocrRes.ok, true);
  assert.equal(ocrRes.text, "y' = 2(3x + 1) * 3 = 6(3x + 1)");

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].headers.Authorization, 'Bearer sos_ocr_token');
  assert.equal(fetchCalls[0].body.mode, 'ocr');
  assert.equal(fetchCalls[0].body.action, 'ocr');
  assert.equal(fetchCalls[0].body.images[0].mimeType, 'image/jpeg');

  assert.equal(elementsById.get('inp-written-draft').value, "y' = 2(3x + 1) * 3 = 6(3x + 1)");
  const snap = runner.getPadQuestionSnapshot();
  assert.equal(snap.ocrStatus, 'done');
  assert.equal(snap.ocrText, "y' = 2(3x + 1) * 3 = 6(3x + 1)");
  assert.ok(syncSnapshots.some((s) => s?.ocrStatus === 'running'), 'Should push running status to Pad');
  assert.ok(syncSnapshots.some((s) => s?.ocrStatus === 'done'), 'Should push done status to Pad');
  assert.ok(toasts.includes('Transcribed handwritten notes from Pad into answer box'));
});

test('applyPadAction check_answer and submit_ink_ocr dispatch cleanly', async () => {
  const q = {
    id: 'calc:q1',
    courseId: 'math-1',
    title: 'Integral Q1',
    kind: 'written',
    promptMarkdown: 'Integrate $2x$.',
    solutionMarkdown: '$x^2 + C$',
    pacing: { learning: { target: 2 }, exam: { target: 2 } },
  };
  const courseMeta = { courseId: 'math-1', code: 'EBA 1181', title: 'Mathematics' };

  const { runner, fetchCalls, elementsById } = createRunnerHarness({
    catalog: [courseMeta],
    profileToken: 'sos_tok_2',
    padSnap: {
      getApiBase: () => 'https://api.studyos.test',
      getActiveSession: () => null,
      getPeerStatus: () => ({ paired: false, wsConnected: false, padOnline: false, mode: 'off' }),
      getLiveInkStrokes: () => [],
      syncActiveQuestion: () => {},
    },
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ text: 'x^2 + C' }),
    }),
  });

  runner.startRun({
    courseMeta,
    bank: { questions: [q], sources: {} },
    questionIds: ['calc:q1'],
    mode: 'practice',
  });

  // submit_ink_ocr with inline dataUrl triggers runPadInkOcr
  const ocrAction = runner.applyPadAction({
    type: 'submit_ink_ocr',
    dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
  });
  assert.equal(ocrAction.ok, true);
  assert.equal(ocrAction.started, true);
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(fetchCalls.length, 1);
  assert.equal(elementsById.get('inp-written-draft').value, 'x^2 + C');

  // check_answer clicks numeric / wf / mcq / reveal button
  const btnReveal = elementsById.get('btn-reveal-sol') || (() => {
    const b = { id: 'btn-reveal-sol', disabled: false, clicked: false, click() { this.clicked = true; } };
    elementsById.set('btn-reveal-sol', b);
    return b;
  })();
  const chk = runner.applyPadAction({ type: 'check_answer' });
  assert.equal(chk.ok, true);
  assert.equal(chk.target, 'reveal');
  assert.equal(btnReveal.clicked, true);
});

test('multi-question blind exam check_answer advances cleanly (Save & Next) without leaking spoilers, and Rust WASM ink engine loads & runs', async () => {
  const q1 = {
    id: 'ex:b1',
    courseId: 'c1',
    title: 'Blind Q1',
    kind: 'mcq',
    promptMarkdown: 'Pick one',
    options: ['Alpha', 'Beta'],
    answerIndex: 0,
    solutionMarkdown: '**Correct Answer: A**',
    pacing: { learning: { target: 2 }, exam: { target: 2 } },
  };
  const q2 = {
    id: 'ex:b2',
    courseId: 'c1',
    title: 'Blind Q2',
    kind: 'mcq',
    promptMarkdown: 'Pick two',
    options: ['Gamma', 'Delta'],
    answerIndex: 1,
    solutionMarkdown: '**Correct Answer: B**',
    pacing: { learning: { target: 2 }, exam: { target: 2 } },
  };
  const courseMeta = { courseId: 'c1', code: 'EXC 3420', title: 'Econ' };
  const { runner } = createRunnerHarness({ catalog: [courseMeta] });
  runner.startRun({
    courseMeta,
    bank: { questions: [q1, q2], sources: {} },
    questionIds: ['ex:b1', 'ex:b2'],
    mode: 'exam',
    examStyle: 'blind',
    durationMinutes: 60,
  });

  const snap1 = runner.getPadQuestionSnapshot();
  assert.equal(snap1.isBlindExam, true);
  assert.equal(snap1.hasNext, true);
  assert.deepEqual(JSON.parse(JSON.stringify(snap1.questionMap)), ['u', 'u']);
  // Jump directly via jump_to action
  assert.equal(runner.applyPadAction({ type: 'jump_to', index: 1 }).ok, true);
  assert.equal(runner.getPadQuestionSnapshot().questionId, 'ex:b2');
  assert.equal(runner.applyPadAction({ type: 'jump_to', index: 0 }).ok, true);
  assert.equal(runner.getPadQuestionSnapshot().questionId, 'ex:b1');
  // On Q1 of 2 in blind exam, check_answer advances smoothly to Q2 without revealing Q1!
  const adv = runner.applyPadAction({ type: 'check_answer' });
  assert.equal(adv.ok, true);
  assert.equal(adv.target, 'blind_next');
  assert.equal(runner.getPadQuestionSnapshot().questionId, 'ex:b2');
  // On final Q2 of 2, check_answer still refuses to auto-submit blind paper
  assert.equal(runner.applyPadAction({ type: 'check_answer' }).ok, false);

  // Verify compiled Rust/WASM ink engine (pad_ink_engine.wasm) via pad-ink-wasm.js bridge
  const wasmJs = fs.readFileSync(new URL('../../app/public/js/pad-ink-wasm.js', import.meta.url), 'utf8');
  const wasmBytes = fs.readFileSync(new URL('../../app/public/wasm/pad_ink_engine.wasm', import.meta.url));
  const wCtx = { window: {}, WebAssembly, Float32Array, Math, Object, String, Number, Array };
  wCtx.globalThis = wCtx;
  vm.runInNewContext(wasmJs, wCtx);
  const eng = wCtx.window.StudyPadInkEngine;
  const initRes = await eng.initFromBytes(wasmBytes);
  assert.equal(initRes.backend, 'rust-wasm');
  assert.equal(eng.isWasmReady(), true);

  // Ribbon tessellation, shape recognition, hit-test & lasso ray-casting
  const poly = eng.tessellateRibbon([[0, 0, 3.6], [40, 12, 4.4], [90, 30, 3.8]], 3.6, 'fountain', 0.22);
  assert.ok(poly && poly.length >= 24, 'Rust WASM ribbon tessellation must output closed polygon');

  const circlePts = Array.from({ length: 40 }, (_, i) => {
    const a = (i / 39) * Math.PI * 2;
    return [120 + Math.cos(a) * 50, 120 + Math.sin(a) * 50, 3.6];
  });
  const shape = eng.recognizeShape(circlePts, 3.6);
  assert.equal(shape?.id, 'circle');
  assert.equal(eng.hitTestStroke([[0, 0, 4], [100, 0, 4]], 50, 4, 10), true);
  assert.equal(eng.hitTestStroke([[0, 0, 4], [100, 0, 4]], 50, 40, 10), false);
  const squareLasso = [[0, 0], [100, 0], [100, 100], [0, 100]];
  assert.equal(eng.strokeInLasso([[20, 20, 3], [80, 80, 3]], squareLasso), true);
  assert.equal(eng.strokeInLasso([[180, 180, 3], [220, 220, 3]], squareLasso), false);
});

