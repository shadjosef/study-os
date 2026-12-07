import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import worker, { PadRoomDO } from '../../community/worker.mjs';
import {
  cleanActiveState,
  stripBlindExamSpoilers,
  buildCompanionPromptMarkdown,
} from '../../community/pad_relay.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SCHEMA_SQL = fs.readFileSync(path.join(REPO_ROOT, 'community', 'schema.sql'), 'utf8');
const PAD_SNAP_JS = fs.readFileSync(path.join(REPO_ROOT, 'app', 'public', 'js', 'pad-snap.js'), 'utf8');

const WORKER_URL = 'https://api.studyos.no';
const WEB_ORIGIN = 'https://studyos.no';

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function createSqliteD1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(SCHEMA_SQL);
  return {
    sqlite,
    prepare(sql) {
      let args = [];
      return {
        bind(...b) {
          args = b;
          return this;
        },
        async run() {
          const stmt = sqlite.prepare(sql);
          const info = stmt.run(...args);
          return { meta: { changes: Number(info.changes || 0) } };
        },
        async first() {
          const stmt = sqlite.prepare(sql);
          const row = stmt.get(...args);
          return row === undefined ? null : { ...row };
        },
        async all() {
          const stmt = sqlite.prepare(sql);
          return { results: stmt.all(...args).map((r) => ({ ...r })) };
        },
      };
    },
  };
}

function createMockWebSocketPair() {
  const makeSocket = (name) => ({
    _name: name,
    _attachment: null,
    _peer: null,
    readyState: 1,
    sent: [],
    closed: null,
    send(data) {
      this.sent.push(typeof data === 'string' ? data : String(data));
    },
    close(code = 1000, reason = '') {
      this.readyState = 3;
      this.closed = { code, reason };
    },
    serializeAttachment(val) {
      this._attachment = structuredClone(val);
    },
    deserializeAttachment() {
      return this._attachment ? structuredClone(this._attachment) : null;
    },
    parsedMessages() {
      return this.sent.map((s) => JSON.parse(s));
    },
  });
  const client = makeSocket('client');
  const server = makeSocket('server');
  client._peer = server;
  server._peer = client;
  return { 0: client, 1: server };
}

class MockWebSocketRequestResponsePair {
  constructor(request, response) {
    this.request = request;
    this.response = response;
  }
}

function createPadRoomHarness() {
  const sqlite = new DatabaseSync(':memory:');
  const accepted = [];
  let sqlWriteCount = 0;

  const ctx = {
    blockConcurrencyWhile(fn) {
      return Promise.resolve().then(fn);
    },
    setWebSocketAutoResponse() {},
    acceptWebSocket(ws, tags = []) {
      accepted.push({ ws, tags: [...tags] });
    },
    getWebSockets(tag) {
      return accepted
        .filter((entry) => entry.ws.readyState !== 3 && (!tag || entry.tags.includes(tag)))
        .map((entry) => entry.ws);
    },
    storage: {
      sql: {
        exec(query, ...params) {
          const trimmed = String(query || '').trim().toUpperCase();
          if (trimmed.startsWith('INSERT') || trimmed.startsWith('UPDATE') || trimmed.startsWith('DELETE')) {
            sqlWriteCount++;
          }
          const stmt = sqlite.prepare(query);
          if (trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA')) {
            const rows = stmt.all(...params).map((r) => ({ ...r }));
            return {
              toArray() { return rows; },
              [Symbol.iterator]() { return rows[Symbol.iterator](); },
            };
          }
          stmt.run(...params);
          return {
            toArray() { return []; },
            [Symbol.iterator]() { return [][Symbol.iterator](); },
          };
        },
      },
    },
  };

  const prevPair = globalThis.WebSocketPair;
  const prevAutoPair = globalThis.WebSocketRequestResponsePair;
  globalThis.WebSocketPair = function MockWebSocketPair() {
    return createMockWebSocketPair();
  };
  globalThis.WebSocketRequestResponsePair = MockWebSocketRequestResponsePair;

  const room = new PadRoomDO(ctx, {});

  return {
    room,
    ctx,
    sqlite,
    getSqlWriteCount: () => sqlWriteCount,
    resetSqlWriteCount: () => { sqlWriteCount = 0; },
    restoreGlobals() {
      globalThis.WebSocketPair = prevPair;
      globalThis.WebSocketRequestResponsePair = prevAutoPair;
    },
  };
}

function createPadRoomsNamespace() {
  const rooms = new Map();
  return {
    rooms,
    idFromName(name) {
      return String(name);
    },
    get(id) {
      const key = String(id);
      if (!rooms.has(key)) {
        rooms.set(key, createPadRoomHarness());
      }
      const harness = rooms.get(key);
      return {
        fetch: (reqOrUrl, init) => {
          const req = reqOrUrl instanceof Request ? reqOrUrl : new Request(reqOrUrl, init);
          return harness.room.fetch(req);
        },
        _harness: harness,
      };
    },
    restoreAll() {
      for (const h of rooms.values()) h.restoreGlobals();
    },
  };
}

function makePost(pathname, body, { token = '', padKey = '' } = {}) {
  const headers = { Origin: WEB_ORIGIN, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (padKey) headers['X-Pad-Key'] = padKey;
  return new Request(`${WORKER_URL}${pathname}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------------------
// 1. cleanActiveState(): mathScratchpad sanitization, 1800-char cap & blind-exam stripping
// ---------------------------------------------------------------------------
test('cleanActiveState sanitizes and caps mathScratchpad (<= 1800 chars) and enforces 12KB UTF-8 budget', () => {
  const dirty = '  f(x) = x^2\u0007+ 3x\r\n\n\n\nf\'(x) = 2x + 3  ';
  const res = cleanActiveState({
    questionId: 'eba-1',
    title: 'Derivative',
    course: 'EBA 1181',
    kind: 'written',
    promptSnippet: 'Find f\'(x).',
    mathScratchpad: dirty,
  });
  assert.ok(res);
  assert.equal(res.state.mathScratchpad, "f(x) = x^2 + 3x\n\nf'(x) = 2x + 3");

  // Cap at 1800 chars when within 12KB budget
  const longScratch = 'x = 1 + 1\n'.repeat(300); // 3000 chars
  const capped = cleanActiveState({
    questionId: 'eba-2',
    title: 'Long Scratchpad',
    course: 'EBA 1181',
    kind: 'written',
    promptSnippet: 'Solve the system.',
    mathScratchpad: longScratch,
  });
  assert.ok(capped);
  assert.ok(capped.state.mathScratchpad.length <= 1800, 'mathScratchpad must be capped at 1800 chars');
  assert.equal(capped.state.mathScratchpad.length, 1800);
  assert.ok(new TextEncoder().encode(capped.json).length <= 12_288);

  // Extreme payload with huge fields still obeys 12,288-byte UTF-8 cap
  const extreme = cleanActiveState({
    questionId: 'huge-comp',
    title: 'Huge',
    course: 'EXC 3420',
    kind: 'written',
    promptSnippet: 'Ø'.repeat(4000),
    hintText: 'Æ'.repeat(4000),
    solutionSummary: 'Å'.repeat(4000),
    ocrText: 'Ø'.repeat(4000),
    mathScratchpad: 'Å'.repeat(4000),
  });
  assert.ok(new TextEncoder().encode(extreme.json).length <= 12_288);

  // Blind exam strips spoilers even inside cleanActiveState
  const blind = cleanActiveState({
    questionId: 'blind-1',
    title: 'Midterm Q1',
    course: 'EXC 3420',
    kind: 'mcq',
    promptSnippet: 'Compute elasticity.',
    options: ['0.5', '1.0', '2.0'],
    isBlindExam: true,
    correctChoice: 2,
    correctIndex: 2,
    hintText: 'Use %ΔQ / %ΔP',
    solutionSummary: 'Answer is C (2.0).',
    mathScratchpad: 'E = (dQ/dP)*(P/Q)',
  });
  assert.equal(blind.state.isBlindExam, true);
  assert.equal(blind.state.correctChoice, undefined);
  assert.equal(blind.state.correctIndex, undefined);
  assert.equal(blind.state.hintText, undefined);
  assert.equal(blind.state.solutionSummary, undefined);
  assert.equal(blind.state.mathScratchpad, 'E = (dQ/dP)*(P/Q)');
});

// ---------------------------------------------------------------------------
// 2. PadRoomDO: read-only 'companion' WebSocket role, non-eviction, forwarding & presence
// ---------------------------------------------------------------------------
test('PadRoomDO: allows read-only companion WS without evicting host/pad, forwards live updates, reports companionOnline, rejects writes', async () => {
  const db = createSqliteD1();
  const padRooms = createPadRoomsNamespace();
  const env = { WEB_ORIGIN, DB: db, PAD_ROOMS: padRooms };

  const aliceId = '55555555-5555-4555-8555-555555555555';
  const aliceToken = 'soc1_' + 'c'.repeat(64);
  const bobId = '66666666-6666-4666-8666-666666666666';
  const bobToken = 'soc1_' + 'd'.repeat(64);
  db.sqlite.prepare('INSERT INTO profiles(id, token_hash, nickname) VALUES (?, ?, ?)').run(
    aliceId, await sha256Hex(aliceToken), 'Alice'
  );
  db.sqlite.prepare('INSERT INTO profiles(id, token_hash, nickname) VALUES (?, ?, ?)').run(
    bobId, await sha256Hex(bobToken), 'Bob'
  );

  try {
    const sess = await (await worker.fetch(makePost('/pad/session', {
      activeTitle: 'Lagrange Q1',
      activeCourse: 'EBA 1181',
      activeState: {
        questionId: 'q1',
        title: 'Lagrange Q1',
        course: 'EBA 1181',
        kind: 'written',
        promptSnippet: 'Maximize xy s.t. x + y = 10.',
        mathScratchpad: 'L = x*y - lam*(x + y - 10)',
        index: 0,
        total: 4,
      },
    }, { token: aliceToken }), env)).json();

    // Connect host & pad sockets
    const hostTk = await (await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, hostToken: sess.hostToken }), env)).json();
    const hostUp = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=${sess.code}&ticket=${hostTk.ticket}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Upgrade: 'websocket' },
    }), env);
    assert.equal(hostUp.status, 101);
    const hostWs = hostUp.webSocket._peer;

    const padTk = await (await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, pushKey: sess.pushKey }), env)).json();
    const padUp = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=${sess.code}&ticket=${padTk.ticket}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Upgrade: 'websocket' },
    }), env);
    assert.equal(padUp.status, 101);
    const padWs = padUp.webSocket._peer;

    const harness = padRooms.rooms.get(sess.code);
    const { room } = harness;

    // Companion ticket auth checks: missing -> 401, wrong key -> 403, Bob's Bearer token -> 403
    assert.equal((await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, role: 'companion' }), env)).status, 401);
    assert.equal((await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, role: 'companion', key: '0'.repeat(32) }), env)).status, 403);
    assert.equal((await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, role: 'companion' }, { token: bobToken }), env)).status, 403);

    // Companion ticket succeeds via code + key AND via owner Bearer token
    const compTkByOwner = await (await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, role: 'companion' }, { token: aliceToken }), env)).json();
    assert.equal(compTkByOwner.ok, true);
    assert.equal(compTkByOwner.role, 'companion');

    const compTkByKey = await (await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, role: 'companion', key: sess.pushKey }), env)).json();
    assert.equal(compTkByKey.ok, true);
    assert.equal(compTkByKey.role, 'companion');

    hostWs.sent.length = 0;
    padWs.sent.length = 0;

    // Upgrade companion socket -> MUST NOT evict host or pad!
    const compUp = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=${sess.code}&ticket=${compTkByKey.ticket}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Upgrade: 'websocket' },
    }), env);
    assert.equal(compUp.status, 101);
    const compWs = compUp.webSocket._peer;

    assert.equal(hostWs.readyState, 1, 'host socket must remain open when companion connects');
    assert.equal(padWs.readyState, 1, 'pad socket must remain open when companion connects');

    // Companion receives hello with role, activeState, and presence booleans
    const compHello = compWs.parsedMessages()[0];
    assert.equal(compHello.type, 'hello');
    assert.equal(compHello.role, 'companion');
    assert.equal(compHello.presence.pcOnline, true);
    assert.equal(compHello.presence.padOnline, true);
    assert.equal(compHello.presence.companionOnline, true);
    assert.equal(compHello.activeState.questionId, 'q1');
    assert.equal(compHello.activeState.mathScratchpad, 'L = x*y - lam*(x + y - 10)');

    // Host and Pad receive presence broadcast with companionOnline: true
    const hostPres = hostWs.parsedMessages().at(-1);
    const padPres = padWs.parsedMessages().at(-1);
    assert.equal(hostPres.type, 'presence');
    assert.equal(hostPres.pcOnline, true);
    assert.equal(hostPres.padOnline, true);
    assert.equal(hostPres.companionOnline, true);
    assert.equal(padPres.companionOnline, true);

    // Clear buffers and test forwarding: context, ink_start/pts/end/undo/redo/clear, and snap
    compWs.sent.length = 0;
    hostWs.sent.length = 0;
    padWs.sent.length = 0;

    // 1) Host pushes new context -> both Pad and Companion receive it
    await room.webSocketMessage(hostWs, JSON.stringify({
      type: 'context',
      activeState: {
        questionId: 'q2',
        title: 'NPV Analysis',
        course: 'EXC 3430',
        kind: 'written',
        promptSnippet: 'Compute NPV at r = 8%.',
        mathScratchpad: 'NPV = -1000 + 400/1.08 + 700/1.08^2',
        index: 1,
        total: 4,
      },
    }));
    const compCtx = compWs.parsedMessages().at(-1);
    assert.equal(compCtx.type, 'context');
    assert.equal(compCtx.activeState.questionId, 'q2');
    assert.equal(compCtx.activeState.mathScratchpad, 'NPV = -1000 + 400/1.08 + 700/1.08^2');

    // 2) Pad draws ink -> Companion receives ink_start, ink_pts, ink_end
    compWs.sent.length = 0;
    await room.webSocketMessage(padWs, JSON.stringify({
      type: 'ink_start',
      qKey: 'q2',
      strokeId: 'st1',
      stroke: { id: 'st1', tool: 'pen', color: '#111827', size: 3, pts: [[100, 200, 36]] },
    }));
    await room.webSocketMessage(padWs, JSON.stringify({
      type: 'ink_pts',
      qKey: 'q2',
      strokeId: 'st1',
      pts: [[140, 230, 38], [180, 260, 40]],
    }));
    await room.webSocketMessage(padWs, JSON.stringify({
      type: 'ink_end',
      qKey: 'q2',
      strokeId: 'st1',
    }));
    assert.deepEqual(
      compWs.parsedMessages().map((m) => m.type),
      ['ink_start', 'ink_pts', 'ink_end']
    );

    // 3) Pad sends snap -> Companion receives snap
    compWs.sent.length = 0;
    const goodJpg = 'data:image/jpeg;base64,' + 'A'.repeat(64);
    await room.webSocketMessage(padWs, JSON.stringify({
      type: 'snap',
      dataUrl: goodJpg,
      name: 'pad-npv.jpg',
      questionId: 'q2',
    }));
    const compSnap = compWs.parsedMessages().at(-1);
    assert.equal(compSnap.type, 'snap');
    assert.equal(compSnap.dataUrl, goodJpg);

    // 4) Companion is STRICTLY READ-ONLY: cannot mutate strokes, context, snaps, or actions!
    hostWs.sent.length = 0;
    padWs.sent.length = 0;
    compWs.sent.length = 0;
    harness.resetSqlWriteCount();

    const forbiddenFrames = [
      { type: 'action', action: { type: 'next' } },
      { type: 'context', activeState: { questionId: 'hijacked' } },
      { type: 'ink_start', qKey: 'q2', strokeId: 'evil', stroke: { id: 'evil', pts: [[1, 1]] } },
      { type: 'ink_end', qKey: 'q2', strokeId: 'evil', stroke: { id: 'evil', pts: [[1, 1]] } },
      { type: 'ink_clear', qKey: 'q2' },
      { type: 'snap', dataUrl: goodJpg },
    ];
    for (const frame of forbiddenFrames) {
      await room.webSocketMessage(compWs, JSON.stringify(frame));
    }
    assert.equal(hostWs.parsedMessages().length, 0, 'host must never receive frames from companion');
    assert.equal(padWs.parsedMessages().length, 0, 'pad must never receive frames from companion');
    assert.equal(harness.getSqlWriteCount(), 0, 'companion messages must cause ZERO SQLite writes');
    const errs = compWs.parsedMessages();
    assert.equal(errs.length, forbiddenFrames.length);
    for (const e of errs) {
      assert.equal(e.type, 'error');
      assert.equal(e.code, 'read_only');
    }

    // 5) Companion disconnects -> Host & Pad receive presence with companionOnline: false
    hostWs.sent.length = 0;
    padWs.sent.length = 0;
    await room.webSocketClose(compWs, 1000, 'bye');
    assert.equal(hostWs.parsedMessages().at(-1).companionOnline, false);
    assert.equal(padWs.parsedMessages().at(-1).companionOnline, false);
  } finally {
    padRooms.restoreAll();
  }
});

// ---------------------------------------------------------------------------
// 3. GET /pad/context & GET /pad/session/mine: auth, CORS, Shortcuts/MCP & Blind Exam integrity
// ---------------------------------------------------------------------------
test('GET /pad/context authenticates key/header/Bearer, merges DO snap+presence, and strips spoilers during Blind Exam', async () => {
  const db = createSqliteD1();
  const padRooms = createPadRoomsNamespace();
  const env = { WEB_ORIGIN, DB: db, PAD_ROOMS: padRooms };

  const aliceId = '77777777-7777-4777-8777-777777777777';
  const aliceToken = 'soc1_' + '7'.repeat(64);
  const bobId = '88888888-8888-4888-8888-888888888888';
  const bobToken = 'soc1_' + '8'.repeat(64);
  db.sqlite.prepare('INSERT INTO profiles(id, token_hash, nickname) VALUES (?, ?, ?)').run(
    aliceId, await sha256Hex(aliceToken), 'Shadlite'
  );
  db.sqlite.prepare('INSERT INTO profiles(id, token_hash, nickname) VALUES (?, ?, ?)').run(
    bobId, await sha256Hex(bobToken), 'OtherStudent'
  );

  try {
    // CORS preflight allows X-Pad-Key
    const preflight = await worker.fetch(new Request(`${WORKER_URL}/pad/context`, {
      method: 'OPTIONS',
      headers: { Origin: WEB_ORIGIN },
    }), env);
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get('Access-Control-Allow-Headers') || '', /X-Pad-Key/);

    // Create account-paired room
    const sess = await (await worker.fetch(makePost('/pad/session', {
      activeTitle: 'Elasticity Q3',
      activeCourse: 'EXC 3420',
      activeState: {
        questionId: 'econ-q3',
        title: 'Elasticity Q3',
        course: 'EXC 3420',
        kind: 'mcq',
        promptSnippet: 'Given Q = 100 - 2P, find price elasticity at P = 20.',
        options: ['-0.50', '-0.67', '-1.50', '-2.00'],
        selectedChoice: 1,
        mathScratchpad: 'Q(20) = 60\nE = -2 * (20 / 60) = -2/3',
        index: 2,
        total: 12,
      },
    }, { token: aliceToken }), env)).json();

    // Push an ink snap via HTTP /pad/push
    const goodJpg = 'data:image/jpeg;base64,' + 'C'.repeat(80);
    const pushRes = await worker.fetch(makePost('/pad/push', {
      code: sess.code,
      pushKey: sess.pushKey,
      image: goodJpg,
      name: 'pad-elast.jpg',
    }), env);
    assert.equal(pushRes.status, 200);

    // Reject evil Origin even with valid key
    const evilOriginRes = await worker.fetch(new Request(`${WORKER_URL}/pad/context?code=${sess.code}&key=${sess.pushKey}`, {
      method: 'GET',
      headers: { Origin: 'https://evil.example' },
    }), env);
    assert.equal(evilOriginRes.status, 403);

    // Reject missing creds (401), invalid key (403), and Bob's Bearer token (403)
    const noAuth = await worker.fetch(new Request(`${WORKER_URL}/pad/context?code=${sess.code}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN },
    }), env);
    assert.equal(noAuth.status, 401);

    const badKey = await worker.fetch(new Request(`${WORKER_URL}/pad/context?code=${sess.code}&key=${'0'.repeat(32)}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN },
    }), env);
    assert.equal(badKey.status, 403);

    const wrongOwner = await worker.fetch(new Request(`${WORKER_URL}/pad/context?code=${sess.code}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Authorization: `Bearer ${bobToken}` },
    }), env);
    assert.equal(wrongOwner.status, 403);

    // Valid GET /pad/context via ?code=&key= WITHOUT Origin (iOS Shortcuts / MCP connector!)
    const mcpRes = await worker.fetch(new Request(`${WORKER_URL}/pad/context?code=${sess.code}&key=${sess.pushKey}`, {
      method: 'GET',
    }), env);
    assert.equal(mcpRes.status, 200);
    const mcpJson = await mcpRes.json();
    assert.equal(mcpJson.ok, true);
    assert.equal(mcpJson.code, sess.code);
    assert.equal(mcpJson.hasInkImage, true);
    assert.equal(mcpJson.inkImageDataUrl, goodJpg);
    assert.ok(mcpJson.inkSeq >= 1);
    assert.deepEqual(mcpJson.presence, { pcOnline: false, padOnline: false, companionOnline: false });
    assert.equal(mcpJson.activeState.mathScratchpad, 'Q(20) = 60\nE = -2 * (20 / 60) = -2/3');
    assert.match(mcpJson.promptMarkdown, /EXC 3420/);
    assert.match(mcpJson.promptMarkdown, /Q = 100 - 2P/);
    assert.match(mcpJson.promptMarkdown, /Math Scratchpad/);
    assert.ok(!JSON.stringify(mcpJson).includes(sess.pushKey), 'Response must NEVER leak pushKey');

    // Valid GET /pad/context via X-Pad-Key header AND via owner Bearer token
    const hdrRes = await worker.fetch(new Request(`${WORKER_URL}/pad/context?code=${sess.code}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, 'X-Pad-Key': sess.pushKey },
    }), env);
    assert.equal(hdrRes.status, 200);

    const ownerRes = await worker.fetch(new Request(`${WORKER_URL}/pad/context?code=${sess.code}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Authorization: `Bearer ${aliceToken}` },
    }), env);
    assert.equal(ownerRes.status, 200);

    // GET /pad/session/mine discovers room read-only WITHOUT rotating push_hash!
    const mineRes = await worker.fetch(new Request(`${WORKER_URL}/pad/session/mine`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Authorization: `Bearer ${aliceToken}` },
    }), env);
    assert.equal(mineRes.status, 200);
    const mineJson = await mineRes.json();
    assert.equal(mineJson.ok, true);
    assert.equal(mineJson.hasSession, true);
    assert.equal(mineJson.code, sess.code);
    // Existing pushKey MUST still work after /pad/session/mine!
    const stillValid = await worker.fetch(makePost('/pad/info', { code: sess.code, pushKey: sess.pushKey }), env);
    assert.equal(stillValid.status, 200);

    // BLIND EXAM INTEGRITY TEST: even if raw DB JSON contains spoilers, GET /pad/context strips ALL of them!
    const rawBlindPayload = JSON.stringify({
      questionId: 'blind-exam-q7',
      title: 'Final Exam Q7',
      course: 'EXC 3460',
      kind: 'mcq',
      promptSnippet: 'Which valuation method best matches stable cash flows?',
      options: ['DCF', 'Multiples', 'Liquidation', 'Book Value'],
      isBlindExam: true,
      correctChoice: 0,
      correctIndex: 0,
      solutionSummary: 'SECRET_SOLUTION_DCF_IS_CORRECT',
      hintText: 'SECRET_HINT_DISCOUNT_CASH_FLOWS',
      mathScratchpad: 'WACC = 9.2%',
      index: 6,
      total: 10,
    });
    db.sqlite.prepare('UPDATE pad_sessions SET active_state_json = ? WHERE code = ?').run(rawBlindPayload, sess.code);
    // Also clear DO active_state so GET /pad/context reads directly from the raw D1 row
    const harness = padRooms.rooms.get(sess.code);
    harness.room._kvDelete('active_state');

    const blindRes = await worker.fetch(new Request(`${WORKER_URL}/pad/context?code=${sess.code}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, 'X-Pad-Key': sess.pushKey },
    }), env);
    assert.equal(blindRes.status, 200);
    const blindJson = await blindRes.json();
    assert.equal(blindJson.activeState.isBlindExam, true);
    assert.equal(blindJson.activeState.correctChoice, undefined);
    assert.equal(blindJson.activeState.correctIndex, undefined);
    assert.equal(blindJson.activeState.solutionSummary, undefined);
    assert.equal(blindJson.activeState.hintText, undefined);
    assert.equal(blindJson.activeState.mathScratchpad, 'WACC = 9.2%');
    assert.match(blindJson.promptMarkdown, /Blind Exam Mode Active/i);
    assert.doesNotMatch(blindJson.promptMarkdown, /SECRET_SOLUTION_DCF_IS_CORRECT/);
    assert.doesNotMatch(blindJson.promptMarkdown, /SECRET_HINT_DISCOUNT_CASH_FLOWS/);
    assert.ok(!JSON.stringify(blindJson).includes('SECRET_SOLUTION'));
    assert.ok(!JSON.stringify(blindJson).includes('SECRET_HINT'));

    // Direct helper test on stripBlindExamSpoilers & buildCompanionPromptMarkdown
    const directStripped = stripBlindExamSpoilers(JSON.parse(rawBlindPayload));
    assert.equal(directStripped.correctChoice, undefined);
    assert.equal(directStripped.correctIndex, undefined);
    assert.equal(directStripped.solutionSummary, undefined);
    assert.equal(directStripped.hintText, undefined);
    const directMd = buildCompanionPromptMarkdown(JSON.parse(rawBlindPayload), { hasInkImage: true });
    assert.match(directMd, /Blind Exam Mode Active/i);
    assert.doesNotMatch(directMd, /SECRET_SOLUTION/);
    assert.doesNotMatch(directMd, /SECRET_HINT/);
  } finally {
    padRooms.restoreAll();
  }
});

// ---------------------------------------------------------------------------
// 4. Frontend pad-snap.js: getCompanionUrl() & mathScratchpad in getPadQuestionSnapshot()
// ---------------------------------------------------------------------------
test('pad-snap.js exposes getCompanionUrl(), openCompanionModal(), and attaches window.__studyPadMathSummary', () => {
  const sandbox = {
    window: null,
    globalThis: null,
    location: { protocol: 'https:', hostname: 'studyos.no', origin: 'https://studyos.no', pathname: '/' },
    TextEncoder,
    Uint8Array,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    StudyRunner: {
      getPadQuestionSnapshot() {
        return { questionId: 'q1', title: 'Test Q', course: 'EBA 1181', promptSnippet: '2+2=?' };
      },
    },
    __studyPadMathSummary: '2 + 2 = 4\nx^2 = 16',
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(PAD_SNAP_JS, sandbox);

  const api = sandbox.StudyPadSnap;
  assert.equal(typeof api.getCompanionUrl, 'function');
  assert.equal(typeof api.openCompanionModal, 'function');
  assert.equal(typeof api.getPadQuestionSnapshot, 'function');

  const url = api.getCompanionUrl({ code: 'AB23CD', pushKey: 'a'.repeat(32) });
  assert.equal(url, `https://studyos.no/companion.html#c=AB23CD&k=${'a'.repeat(32)}`);

  const snap = api.getPadQuestionSnapshot();
  assert.equal(snap.mathScratchpad, '2 + 2 = 4\nx^2 = 16');
});
