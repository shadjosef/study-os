import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import worker, { PadRoomDO } from '../../community/worker.mjs';
import { PAD_ACTION_TYPES, cleanActiveState } from '../../community/pad_relay.mjs';
import { handleAi, buildSystemInstruction } from '../../community/ai.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SCHEMA_SQL = fs.readFileSync(path.join(REPO_ROOT, 'community', 'schema.sql'), 'utf8');

const WORKER_URL = 'https://api.studyos.no';
const WEB_ORIGIN = 'https://studyos.no';

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Real in-memory SQLite-backed D1 wrapper using schema.sql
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

// Simulated Cloudflare WebSocketPair + Hibernation DurableObjectState backed by real in-memory SQLite
function createMockWebSocketPair() {
  const makeSocket = (name) => {
    const sock = {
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
    };
    return sock;
  };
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
  const accepted = []; // { ws, tags }
  let autoResponse = null;
  let sqlWriteCount = 0;

  const ctx = {
    blockConcurrencyWhile(fn) {
      return Promise.resolve().then(fn);
    },
    setWebSocketAutoResponse(pair) {
      autoResponse = pair;
    },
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
    getAutoResponse: () => autoResponse,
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

function makePost(pathname, body, token = '') {
  const headers = { Origin: WEB_ORIGIN, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(`${WORKER_URL}${pathname}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------------------
// 1. /pad/session (guest vs authed) & /pad/auto-pair (zero-QR account pairing)
// ---------------------------------------------------------------------------
test('Pad v2: /pad/session sets accountPaired and /pad/auto-pair pairs newest PC session with pushKey rotation', async () => {
  const db = createSqliteD1();
  const env = { WEB_ORIGIN, DB: db };

  const aliceId = '11111111-1111-4111-8111-111111111111';
  const alicePrimaryToken = 'soc1_' + '1'.repeat(64);
  const aliceTabletToken = 'soc1_' + '2'.repeat(64);
  const bobId = '22222222-2222-4222-8222-222222222222';
  const bobToken = 'soc1_' + '3'.repeat(64);

  db.sqlite.prepare('INSERT INTO profiles(id, token_hash, nickname) VALUES (?, ?, ?)').run(
    aliceId, await sha256Hex(alicePrimaryToken), 'Alice'
  );
  db.sqlite.prepare('INSERT INTO profile_sessions(token_hash, profile_id, label, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)').run(
    await sha256Hex(aliceTabletToken), aliceId, 'iPad', Date.now(), Date.now()
  );
  db.sqlite.prepare('INSERT INTO profiles(id, token_hash, nickname) VALUES (?, ?, ?)').run(
    bobId, await sha256Hex(bobToken), 'Bob'
  );

  // Guest /pad/session works without auth -> accountPaired: false
  const guestRes = await worker.fetch(makePost('/pad/session', { activeTitle: 'Guest Q1', activeCourse: 'EBA 1181' }), env);
  assert.equal(guestRes.status, 201);
  const guestJson = await guestRes.json();
  assert.equal(guestJson.accountPaired, false);

  // Bad Bearer token on /pad/session NEVER fails guest creation -> falls back to guest
  const badAuthGuestRes = await worker.fetch(makePost('/pad/session', { activeTitle: 'Guest Q2' }, 'soc1_' + 'f'.repeat(64)), env);
  assert.equal(badAuthGuestRes.status, 201);
  assert.equal((await badAuthGuestRes.json()).accountPaired, false);

  // /pad/auto-pair requires valid auth (401 when unauthenticated or bad token)
  const unauthPair = await worker.fetch(makePost('/pad/auto-pair', {}), env);
  assert.equal(unauthPair.status, 401);
  const badTokPair = await worker.fetch(makePost('/pad/auto-pair', {}, 'soc1_' + 'e'.repeat(64)), env);
  assert.equal(badTokPair.status, 401);

  // Authenticated tablet before PC has any session -> waitingForPc: true
  const waitRes = await worker.fetch(makePost('/pad/auto-pair', {}, aliceTabletToken), env);
  assert.equal(waitRes.status, 200);
  const waitJson = await waitRes.json();
  assert.equal(waitJson.ok, true);
  assert.equal(waitJson.waitingForPc, true);
  assert.equal(waitJson.nickname, 'Alice');

  // Alice creates PC session #1 (older) and PC session #2 (newer)
  const pc1Res = await worker.fetch(makePost('/pad/session', {
    activeTitle: 'Old Laptop Q1',
    activeCourse: 'EXC 3420',
  }, alicePrimaryToken), env);
  assert.equal(pc1Res.status, 201);
  const pc1 = await pc1Res.json();
  assert.equal(pc1.accountPaired, true);

  // Make pc1 strictly older in updated_at
  db.sqlite.prepare('UPDATE pad_sessions SET updated_at = updated_at - 5000 WHERE code = ?').run(pc1.code);

  const pc2Res = await worker.fetch(makePost('/pad/session', {
    activeTitle: 'Fresh Laptop Q4',
    activeCourse: 'EBA 1181',
    activeState: {
      questionId: 'q4',
      title: 'Fresh Laptop Q4',
      course: 'EBA 1181',
      kind: 'written',
      promptSnippet: 'Find marginal revenue.',
      revealed: false,
      flagged: true,
      hasNext: true,
      hasPrev: true,
      canReveal: true,
      canHint: true,
      hintText: 'Differentiate TR(Q) = P(Q)*Q.',
      solutionSummary: 'MR = 100 - 4Q',
      ocrStatus: 'idle',
      ocrText: '',
      index: 3,
      total: 10,
    },
  }, alicePrimaryToken), env);
  assert.equal(pc2Res.status, 201);
  const pc2 = await pc2Res.json();
  assert.equal(pc2.accountPaired, true);

  // Bob still gets waitingForPc: true (strict profile isolation!)
  const bobPair = await (await worker.fetch(makePost('/pad/auto-pair', {}, bobToken), env)).json();
  assert.equal(bobPair.waitingForPc, true);

  // Alice's tablet auto-pairs -> receives pc2 with rotated pushKey
  const autoRes = await worker.fetch(makePost('/pad/auto-pair', {}, aliceTabletToken), env);
  assert.equal(autoRes.status, 200);
  const autoJson = await autoRes.json();
  assert.equal(autoJson.waitingForPc, false);
  assert.equal(autoJson.code, pc2.code);
  assert.equal(autoJson.nickname, 'Alice');
  assert.match(autoJson.pushKey, /^[0-9a-f]{32}$/);
  assert.notEqual(autoJson.pushKey, pc2.pushKey, 'auto-pair must mint a fresh pushKey');
  assert.equal(autoJson.activeTitle, 'Fresh Laptop Q4');
  assert.equal(autoJson.activeCourse, 'EBA 1181');
  assert.equal(autoJson.activeState.hintText, 'Differentiate TR(Q) = P(Q)*Q.');
  assert.equal(autoJson.activeState.solutionSummary, 'MR = 100 - 4Q');
  assert.equal(autoJson.activeState.flagged, true);
  assert.equal(autoJson.activeState.canHint, true);

  // Stored push_hash must be SHA-256 of rotated pushKey (never plaintext)
  const storedRow = db.sqlite.prepare('SELECT push_hash FROM pad_sessions WHERE code = ?').get(pc2.code);
  assert.equal(storedRow.push_hash, await sha256Hex(autoJson.pushKey));
  assert.notEqual(storedRow.push_hash, autoJson.pushKey);

  // Old pushKey is invalidated (403); rotated pushKey works (200)
  const oldInfo = await worker.fetch(makePost('/pad/info', { code: pc2.code, pushKey: pc2.pushKey }), env);
  assert.equal(oldInfo.status, 403);
  const newInfo = await worker.fetch(makePost('/pad/info', { code: pc2.code, pushKey: autoJson.pushKey }), env);
  assert.equal(newInfo.status, 200);
});

// ---------------------------------------------------------------------------
// 2. /pad/ws-ticket + GET /pad/ws upgrade & single-use ticket consumption
// ---------------------------------------------------------------------------
test('Pad v2: /pad/ws-ticket validates host/pad credentials, handles absent PAD_ROOMS, and enforces single-use WS tickets', async () => {
  const db = createSqliteD1();
  const envNoDo = { WEB_ORIGIN, DB: db };

  const sess = await (await worker.fetch(makePost('/pad/session', {
    activeTitle: 'Bond Pricing',
    activeCourse: 'EXC 3430',
  }), envNoDo)).json();

  // Without env.PAD_ROOMS -> wsSupported: false, and GET /pad/ws -> 501
  const noDoTicket = await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, hostToken: sess.hostToken }), envNoDo);
  assert.equal(noDoTicket.status, 200);
  assert.deepEqual(await noDoTicket.json(), { ok: true, wsSupported: false });

  const noDoWs = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=${sess.code}&ticket=${'a'.repeat(32)}`, {
    method: 'GET',
    headers: { Origin: WEB_ORIGIN, Upgrade: 'websocket' },
  }), envNoDo);
  assert.equal(noDoWs.status, 501);

  // With env.PAD_ROOMS
  const padRooms = createPadRoomsNamespace();
  const env = { WEB_ORIGIN, DB: db, PAD_ROOMS: padRooms };
  try {
    // Rejects missing / bad credentials
    assert.equal((await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code }), env)).status, 401);
    assert.equal((await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, hostToken: '0'.repeat(64) }), env)).status, 403);
    assert.equal((await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, pushKey: '0'.repeat(32) }), env)).status, 403);

    // Valid host & pad tickets
    const hostTkRes = await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, hostToken: sess.hostToken }), env);
    assert.equal(hostTkRes.status, 200);
    const hostTk = await hostTkRes.json();
    assert.equal(hostTk.ok, true);
    assert.equal(hostTk.wsSupported, true);
    assert.equal(hostTk.wsPath, '/pad/ws');
    assert.equal(hostTk.role, 'host');
    assert.equal(hostTk.expiresIn, 60);
    assert.match(hostTk.ticket, /^[0-9a-f]{32}$/);

    // GET /pad/ws validation checks: bad origin (403), bad code/ticket (400), non-upgrade (426)
    const badOriginWs = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=${sess.code}&ticket=${hostTk.ticket}`, {
      method: 'GET',
      headers: { Origin: 'https://evil.example', Upgrade: 'websocket' },
    }), env);
    assert.equal(badOriginWs.status, 403);

    const badParamsWs = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=BAD!&ticket=short`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Upgrade: 'websocket' },
    }), env);
    assert.equal(badParamsWs.status, 400);

    const noUpgradeWs = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=${sess.code}&ticket=${hostTk.ticket}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN },
    }), env);
    assert.equal(noUpgradeWs.status, 426);

    // Valid WebSocket upgrade succeeds and consumes ticket atomically
    const okWs = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=${sess.code}&ticket=${hostTk.ticket}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Upgrade: 'websocket' },
    }), env);
    assert.equal(okWs.status, 101);
    assert.ok(okWs.webSocket);

    // Replay of SAME ticket immediately rejected with 401
    const replayWs = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=${sess.code}&ticket=${hostTk.ticket}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Upgrade: 'websocket' },
    }), env);
    assert.equal(replayWs.status, 401);
  } finally {
    padRooms.restoreAll();
  }
});

// ---------------------------------------------------------------------------
// 3. PadRoomDO live WebSocket relay: hello/presence, ink, cursor, context, 11 actions, snap, size caps & SQLite limits
// ---------------------------------------------------------------------------
test('PadRoomDO: real-time ink/cursor/context/action/snap relay, SQLite caps, hibernation auto-response & size guards', async () => {
  const db = createSqliteD1();
  const padRooms = createPadRoomsNamespace();
  const env = { WEB_ORIGIN, DB: db, PAD_ROOMS: padRooms };

  try {
    const sess = await (await worker.fetch(makePost('/pad/session', {
      activeTitle: 'Problem 1',
      activeCourse: 'EBA 1181',
      activeState: {
        questionId: 'q1',
        title: 'Problem 1',
        course: 'EBA 1181',
        kind: 'mcq',
        options: ['A', 'B', 'C', 'D'],
        selectedChoice: null,
        revealed: false,
        correctChoice: 2,
        index: 0,
        total: 5,
      },
    }), env)).json();

    // Issue host ticket & connect Host WebSocket
    const hostTk = await (await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, hostToken: sess.hostToken }), env)).json();
    const hostUpgrade = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=${sess.code}&ticket=${hostTk.ticket}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Upgrade: 'websocket' },
    }), env);
    assert.equal(hostUpgrade.status, 101);

    const harness = padRooms.rooms.get(sess.code);
    const { room } = harness;
    // Hibernation ping/pong auto-response registered
    assert.equal(harness.getAutoResponse()?.request, 'ping');
    assert.equal(harness.getAutoResponse()?.response, 'pong');

    const hostServerWs = hostUpgrade.webSocket._peer;
    const hostHello = hostServerWs.parsedMessages()[0];
    assert.equal(hostHello.type, 'hello');
    assert.equal(hostHello.role, 'host');
    assert.deepEqual(hostHello.peers, { host: 1, pad: 0 });
    assert.equal(hostHello.activeState.questionId, 'q1');
    assert.deepEqual(hostHello.inkByQKey, {});

    // Issue pad ticket & connect Pad WebSocket
    const padTk = await (await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, pushKey: sess.pushKey }), env)).json();
    const padUpgrade = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=${sess.code}&ticket=${padTk.ticket}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Upgrade: 'websocket' },
    }), env);
    assert.equal(padUpgrade.status, 101);
    const padServerWs = padUpgrade.webSocket._peer;

    // Pad receives hello with peers={host:1,pad:1}, Host receives presence broadcast
    const padHello = padServerWs.parsedMessages()[0];
    assert.equal(padHello.type, 'hello');
    assert.equal(padHello.role, 'pad');
    assert.deepEqual(padHello.peers, { host: 1, pad: 1 });

    const hostPresence = hostServerWs.parsedMessages()[1];
    assert.deepEqual(hostPresence, { type: 'presence', host: 1, pad: 1 });
    assert.deepEqual(await room.getPresence(), { host: 1, pad: 1 });

    // Clear message buffers for clean assertions
    hostServerWs.sent.length = 0;
    padServerWs.sent.length = 0;

    // A. Host -> Pad via WS context + HTTP /pad/context push
    await room.webSocketMessage(hostServerWs, JSON.stringify({
      type: 'context',
      activeState: {
        questionId: 'q2',
        title: 'Marginal Cost',
        course: 'EXC 3420',
        kind: 'written',
        promptSnippet: 'Find MC(q) for TC = 10 + 4q + q^2.',
        revealed: true,
        correctChoice: null,
        hintText: 'Take first derivative dTC/dq.',
        solutionSummary: 'MC(q) = 4 + 2q',
        flagged: true,
        hasNext: true,
        hasPrev: true,
        canReveal: false,
        canHint: true,
        ocrStatus: 'done',
        ocrText: 'MC = 4 + 2q',
        index: 1,
        total: 5,
      },
    }));
    const padCtxMsg = padServerWs.parsedMessages().at(-1);
    assert.equal(padCtxMsg.type, 'context');
    assert.equal(padCtxMsg.activeState.questionId, 'q2');
    assert.equal(padCtxMsg.activeState.solutionSummary, 'MC(q) = 4 + 2q');
    assert.equal(padCtxMsg.activeState.ocrStatus, 'done');
    assert.equal(padCtxMsg.activeState.ocrText, 'MC = 4 + 2q');

    // HTTP POST /pad/context ALSO broadcasts immediately to connected Pad WebSockets
    padServerWs.sent.length = 0;
    const httpCtxRes = await worker.fetch(makePost('/pad/context', {
      code: sess.code,
      hostToken: sess.hostToken,
      activeTitle: 'HTTP Pushed Q3',
      activeCourse: 'EXC 3420',
      activeState: {
        questionId: 'q3',
        title: 'HTTP Pushed Q3',
        course: 'EXC 3420',
        kind: 'mcq',
        options: ['10', '20'],
        selectedChoice: 1,
        index: 2,
        total: 5,
      },
    }), env);
    assert.equal(httpCtxRes.status, 200);
    assert.equal(padServerWs.parsedMessages().at(-1).type, 'context');
    assert.equal(padServerWs.parsedMessages().at(-1).activeState.questionId, 'q3');

    // Host -> Pad ink_request, ink_request_sync & ocr_result
    padServerWs.sent.length = 0;
    await room.webSocketMessage(hostServerWs, JSON.stringify({ type: 'ink_request', qKey: 'q3' }));
    assert.deepEqual(padServerWs.parsedMessages().at(-1), { type: 'ink_request', qKey: 'q3' });
    await room.webSocketMessage(hostServerWs, JSON.stringify({ type: 'ink_request_sync', qKey: 'q3' }));
    assert.deepEqual(padServerWs.parsedMessages().at(-1), { type: 'ink_request_sync', qKey: 'q3' });
    await room.webSocketMessage(hostServerWs, JSON.stringify({ type: 'ocr_result', ocrStatus: 'done', ocrText: 'x = 42' }));
    assert.deepEqual(padServerWs.parsedMessages().at(-1), { type: 'ocr_result', ocrStatus: 'done', ocrText: 'x = 42' });

    // B. Pad -> Host cursor (ephemeral: forwarded immediately, ZERO SQLite writes)
    harness.resetSqlWriteCount();
    hostServerWs.sent.length = 0;
    await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'cursor', x: 0.42, y: 0.65, down: true, tool: 'pen', qKey: 'q3' }));
    assert.equal(harness.getSqlWriteCount(), 0, 'cursor must NEVER write to SQLite');
    const cursorMsg = hostServerWs.parsedMessages().at(-1);
    assert.equal(cursorMsg.type, 'cursor');
    assert.equal(cursorMsg.x, 0.42);
    assert.equal(cursorMsg.y, 0.65);

    // C. Pad -> Host ink_start + ink_pts (ZERO SQLite writes) -> ink_end (1 SQLite write!)
    harness.resetSqlWriteCount();
    hostServerWs.sent.length = 0;
    await room.webSocketMessage(padServerWs, JSON.stringify({
      type: 'ink_start',
      qKey: 'q3',
      strokeId: 's1',
      stroke: { id: 's1', tool: 'pen', color: '#1d4ed8', size: 3, pts: [[0.1, 0.2, 0.5]] },
    }));
    await room.webSocketMessage(padServerWs, JSON.stringify({
      type: 'ink_pts',
      qKey: 'q3',
      strokeId: 's1',
      pts: [[0.15, 0.25, 0.6], [0.2, 0.3, 0.7]],
    }));
    assert.equal(hostServerWs.parsedMessages().length, 2, 'ink_start and ink_pts must forward immediately to host');
    assert.equal(harness.getSqlWriteCount(), 0, 'ink_start and ink_pts must NOT touch SQLite mid-stroke');

    // ink_end persists accumulated stroke to SQLite AND forwards immediately
    await room.webSocketMessage(padServerWs, JSON.stringify({
      type: 'ink_end',
      qKey: 'q3',
      strokeId: 's1',
    }));
    assert.equal(hostServerWs.parsedMessages().length, 3);
    assert.equal(harness.getSqlWriteCount(), 1, 'ink_end should persist once to SQLite');

    // Verify ink_undo / ink_redo / ink_clear / ink_sync persistence
    await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'ink_undo', qKey: 'q3' }));
    let savedRow = JSON.parse(harness.sqlite.prepare("SELECT value FROM pad_room_kv WHERE key = 'ink:q3'").get().value);
    assert.equal(savedRow.strokes.length, 0);

    await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'ink_redo', qKey: 'q3' }));
    savedRow = JSON.parse(harness.sqlite.prepare("SELECT value FROM pad_room_kv WHERE key = 'ink:q3'").get().value);
    assert.equal(savedRow.strokes.length, 1);
    assert.equal(savedRow.strokes[0].pts.length, 3);

    // Reconnecting second host gets persisted inkByQKey + activeState in hello
    const hostTk2 = await (await worker.fetch(makePost('/pad/ws-ticket', { code: sess.code, hostToken: sess.hostToken }), env)).json();
    const host2Up = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=${sess.code}&ticket=${hostTk2.ticket}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Upgrade: 'websocket' },
    }), env);
    const host2Hello = host2Up.webSocket._peer.parsedMessages()[0];
    assert.equal(host2Hello.type, 'hello');
    assert.equal(host2Hello.inkByQKey.q3.strokes.length, 1);
    assert.equal(host2Hello.inkByQKey.q3.strokes[0].id, 's1');
    // Close second host and verify presence broadcast drops back to { host: 1, pad: 1 }
    padServerWs.sent.length = 0;
    await room.webSocketClose(host2Up.webSocket._peer, 1000, 'bye');
    assert.deepEqual(padServerWs.parsedMessages().at(-1), { type: 'presence', host: 1, pad: 1 });

    // Flat ink_start with single `pt` (snap.html format) persists cleanly on ink_end
    await room.webSocketMessage(padServerWs, JSON.stringify({
      type: 'ink_start',
      qKey: 'q3',
      strokeId: 's-pt-only',
      tool: 'pen',
      color: '#111827',
      size: 2.5,
      pt: [500, 320, 4],
    }));
    await room.webSocketMessage(padServerWs, JSON.stringify({
      type: 'ink_end',
      qKey: 'q3',
      strokeId: 's-pt-only',
    }));
    savedRow = JSON.parse(harness.sqlite.prepare("SELECT value FROM pad_room_kv WHERE key = 'ink:q3'").get().value);
    assert.equal(savedRow.strokes.length, 2);
    assert.deepEqual(savedRow.strokes[1].pts, [[500, 320, 4]]);

    // ink_clear removes stored ink
    await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'ink_clear', qKey: 'q3' }));
    assert.equal(harness.sqlite.prepare("SELECT value FROM pad_room_kv WHERE key = 'ink:q3'").get(), undefined);

    // D. SQLite caps: last 12 questions & max 250 strokes per question
    for (let i = 1; i <= 14; i++) {
      await room.webSocketMessage(padServerWs, JSON.stringify({
        type: 'ink_sync',
        qKey: `cap-q${i}`,
        strokes: [{ id: `st-${i}`, tool: 'pen', color: '#000', size: 2, pts: [[0.1, 0.1], [0.2, 0.2]] }],
      }));
    }
    const storedInkKeys = harness.sqlite.prepare("SELECT key FROM pad_room_kv WHERE key LIKE 'ink:%'").all().map((r) => r.key);
    assert.equal(storedInkKeys.length, 12, 'SQLite must cap ink snapshots to the 12 most recent questions');
    assert.ok(!storedInkKeys.includes('ink:cap-q1') && !storedInkKeys.includes('ink:cap-q2'));
    assert.ok(storedInkKeys.includes('ink:cap-q14'));

    const manyStrokes = Array.from({ length: 270 }, (_, idx) => ({
      id: `m-${idx}`,
      tool: 'pen',
      color: '#000',
      size: 2,
      pts: [[0, 0], [1, 1]],
    }));
    await room.webSocketMessage(padServerWs, JSON.stringify({
      type: 'ink_sync',
      qKey: 'cap-q14',
      strokes: manyStrokes,
    }));
    const capped250 = JSON.parse(harness.sqlite.prepare("SELECT value FROM pad_room_kv WHERE key = 'ink:cap-q14'").get().value);
    assert.equal(capped250.strokes.length, 250, 'must cap strokes at 250 per question');
    assert.equal(capped250.strokes[0].id, 'm-20');
    assert.equal(capped250.strokes[249].id, 'm-269');

    // E. All 12 PAD_ACTION_TYPES validated & forwarded immediately
    const all12 = [
      'select_mcq', 'check_answer', 'reveal_solution', 'show_hint',
      'got_it', 'revisit', 'flag_question', 'prev', 'next', 'jump_to',
      'toggle_notes', 'submit_ink_ocr',
    ];
    assert.equal(PAD_ACTION_TYPES.size, 12);
    hostServerWs.sent.length = 0;
    for (const actType of all12) {
      const action = actType === 'select_mcq'
        ? { type: actType, displayIndex: 1, questionId: 'q3' }
        : actType === 'jump_to'
          ? { type: actType, index: 2, questionId: 'q3' }
          : { type: actType, questionId: 'q3' };
      await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'action', action }));
    }
    const relayedActions = hostServerWs.parsedMessages().filter((m) => m.type === 'action').map((m) => m.action.type);
    assert.deepEqual(relayedActions, all12);

    // Invalid action ignored cleanly
    hostServerWs.sent.length = 0;
    await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'action', action: { type: 'drop_table' } }));
    await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'action', action: { type: 'select_mcq', displayIndex: 99 } }));
    assert.equal(hostServerWs.parsedMessages().length, 0);

    // F. Snap relay (both flat & nested msg.snap with autoOcr forwarded; invalid SVG rejected)
    hostServerWs.sent.length = 0;
    const goodJpg = 'data:image/jpeg;base64,' + 'A'.repeat(64);
    await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'snap', dataUrl: goodJpg, name: 'pad-work.jpg', intent: 'ocr' }));
    assert.equal(hostServerWs.parsedMessages().length, 1);
    assert.equal(hostServerWs.parsedMessages()[0].type, 'snap');
    assert.equal(hostServerWs.parsedMessages()[0].dataUrl, goodJpg);
    assert.equal(hostServerWs.parsedMessages()[0].intent, 'ocr');

    hostServerWs.sent.length = 0;
    await room.webSocketMessage(padServerWs, JSON.stringify({
      type: 'snap',
      snap: { dataUrl: goodJpg, name: 'pad-ocr.jpg', autoOcr: true },
    }));
    assert.equal(hostServerWs.parsedMessages().length, 1);
    assert.equal(hostServerWs.parsedMessages()[0].dataUrl, goodJpg);
    assert.equal(hostServerWs.parsedMessages()[0].autoOcr, true);
    assert.equal(hostServerWs.parsedMessages()[0].snap.autoOcr, true);

    hostServerWs.sent.length = 0;
    await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'snap', dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }));
    assert.equal(hostServerWs.parsedMessages().length, 0);

    // G. Payload size cap enforcement (16KB control, 64KB ink_sync, 480KB snap) & malformed JSON guard
    hostServerWs.sent.length = 0;
    padServerWs.sent.length = 0;
    await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'cursor', x: 1, y: 1, pad: 'Z'.repeat(17_000) }));
    assert.equal(hostServerWs.parsedMessages().length, 0, 'oversized >16KB control frame must NOT forward');
    assert.equal(padServerWs.parsedMessages().at(-1).code, 'payload_too_large');

    padServerWs.sent.length = 0;
    await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'ink_sync', qKey: 'q3', pad: 'Z'.repeat(65_000) }));
    assert.equal(hostServerWs.parsedMessages().length, 0, 'oversized >64KB ink_sync frame must NOT forward');
    assert.equal(padServerWs.parsedMessages().at(-1).code, 'payload_too_large');

    padServerWs.sent.length = 0;
    await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'snap', dataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(485_000) }));
    assert.equal(hostServerWs.parsedMessages().length, 0, 'oversized >480KB snap frame must NOT forward');
    assert.equal(padServerWs.parsedMessages().at(-1).code, 'payload_too_large');

    // Malformed JSON ignored without throwing
    await assert.doesNotReject(() => room.webSocketMessage(padServerWs, '{broken-json'));

    // Role isolation: Pad cannot spoof context; Host cannot spoof action
    padServerWs.sent.length = 0;
    hostServerWs.sent.length = 0;
    await room.webSocketMessage(padServerWs, JSON.stringify({ type: 'context', activeState: { questionId: 'spoof' } }));
    await room.webSocketMessage(hostServerWs, JSON.stringify({ type: 'action', action: { type: 'next' } }));
    assert.equal(padServerWs.parsedMessages().length, 0);
    assert.equal(hostServerWs.parsedMessages().length, 0);
  } finally {
    padRooms.restoreAll();
  }
});

// ---------------------------------------------------------------------------
// 4. cleanActiveState v2 fields & 12KB budget
// ---------------------------------------------------------------------------
test('cleanActiveState preserves all v2 fields and enforces 12,288-byte UTF-8 cap', () => {
  const rich = cleanActiveState({
    questionId: 'eba-99',
    title: 'Lagrange Optimization',
    course: 'EBA 1181',
    kind: 'written',
    promptSnippet: 'Maximize U(x,y) = xy subject to 2x + 3y = 60.',
    revealed: true,
    correctChoice: 1,
    hintText: 'Set up L = xy - λ(2x + 3y - 60).',
    solutionSummary: 'x = 15, y = 10, λ = 5',
    flagged: true,
    hasNext: true,
    hasPrev: false,
    canReveal: true,
    canHint: true,
    ocrStatus: 'done',
    ocrText: 'L = xy - \\lambda(2x + 3y - 60)',
    index: 0,
    total: 8,
  });
  assert.ok(rich);
  assert.equal(rich.state.revealed, true);
  assert.equal(rich.state.correctChoice, 1);
  assert.equal(rich.state.hintText, 'Set up L = xy - λ(2x + 3y - 60).');
  assert.equal(rich.state.solutionSummary, 'x = 15, y = 10, λ = 5');
  assert.equal(rich.state.flagged, true);
  assert.equal(rich.state.hasNext, true);
  assert.equal(rich.state.hasPrev, false);
  assert.equal(rich.state.canReveal, true);
  assert.equal(rich.state.canHint, true);
  assert.equal(rich.state.ocrStatus, 'done');
  assert.equal(rich.state.ocrText, 'L = xy - \\lambda(2x + 3y - 60)');
  assert.ok(new TextEncoder().encode(rich.json).length <= 12_288);

  // Extreme payload with huge hint/solution/ocr stays strictly <= 12,288 UTF-8 bytes
  const extreme = cleanActiveState({
    questionId: 'huge-v2',
    title: 'Huge',
    course: 'EXC 3460',
    kind: 'written',
    promptSnippet: 'Ø'.repeat(5000),
    options: Array.from({ length: 10 }, () => 'Å'.repeat(500)),
    hintText: 'Æ'.repeat(5000),
    solutionSummary: 'Ø'.repeat(8000),
    ocrText: 'Å'.repeat(8000),
  });
  assert.ok(new TextEncoder().encode(extreme.json).length <= 12_288);
});

// ---------------------------------------------------------------------------
// 5. Fast Handwriting OCR mode in community/ai.mjs (mode: 'ocr')
// ---------------------------------------------------------------------------
test('community/ai.mjs mode: ocr uses ultra-concise transcription prompt, minimal thinking, low token cap, and supports images[]', async () => {
  const sys = buildSystemInstruction('ocr', 'minimal', 'Compute derivative of f(x) = x^3', false, true, 'math');
  assert.match(sys, /transcribe ONLY the student's handwritten work/i);
  assert.match(sys, /LaTeX math/i);
  assert.match(sys, /ZERO commentary/i);
  assert.doesNotMatch(sys, /<draft_fill>/);

  const db = {
    prepare() {
      return {
        bind() { return this; },
        async first() { return { used_count: 0, total: 0 }; },
        async run() { return { meta: { changes: 1 } }; },
      };
    },
  };
  const reply = (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
  const me = { id: '33333333-3333-4333-8333-333333333333', nickname: 'OcrTester', major: '' };

  // Missing image -> 400
  const missingImgRes = await handleAi({
    request: new Request(`${WORKER_URL}/ai/tutor`, { method: 'POST' }),
    path: '/ai/tutor',
    db,
    env: { GEMINI_API_KEY: 'test-key-1234567890' },
    me,
    isAdmin: true,
    now: Date.parse('2026-12-06T12:00:00Z'),
    data: { mode: 'ocr', stream: false },
    reply,
  });
  assert.equal(missingImgRes.status, 400);

  // Valid mode: 'ocr' with images[] data URL intercepts Gemini request to verify minimal thinking + low maxOutputTokens + inlineData
  let capturedBody = null;
  let capturedUrl = '';
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: "$f'(x) = 3x^2$\nDebet 1920 Bank 10 000" }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const sampleB64 = 'A'.repeat(64);
    const ocrRes = await handleAi({
      request: new Request(`${WORKER_URL}/ai/tutor`, { method: 'POST' }),
      path: '/ai/tutor',
      db,
      env: { GEMINI_API_KEY: 'test-key-1234567890' },
      me,
      isAdmin: true,
      now: Date.parse('2026-12-06T12:01:00Z'),
      data: {
        mode: 'ocr',
        stream: false,
        context: 'Avtaleloven § 36 & Regnskap',
        history: [{ role: 'user', text: 'Old noisy turn that must be ignored in OCR' }],
        images: [`data:image/jpeg;base64,${sampleB64}`],
      },
      reply,
    });
    assert.equal(ocrRes.status, 200);
    const ocrJson = await ocrRes.json();
    assert.equal(ocrJson.reply, "$f'(x) = 3x^2$\nDebet 1920 Bank 10 000");

    assert.match(capturedUrl, /generativelanguage\.googleapis\.com/, 'Should call Gemini directly without Lovdata fetch');
    assert.equal(capturedBody.generationConfig.maxOutputTokens, 640);
    assert.equal(capturedBody.generationConfig.temperature, 0.1);
    assert.equal(capturedBody.generationConfig.thinkingConfig?.thinkingLevel, 'minimal');
    assert.equal(capturedBody.contents.length, 1, 'OCR mode must skip prior chat history');
    const inlinePart = capturedBody.contents[0].parts.find((p) => p.inlineData);
    assert.equal(inlinePart.inlineData.mimeType, 'image/jpeg');
    assert.equal(inlinePart.inlineData.data, sampleB64);
    assert.match(capturedBody.systemInstruction.parts[0].text, /transcribe ONLY the student's handwritten work/i);
  } finally {
    globalThis.fetch = origFetch;
  }
});

// ---------------------------------------------------------------------------
// 6. Pad v3 Reliability: SQLite-persisted WS tickets, HTTP->WS bridge, single account room & /pad/account-status
// ---------------------------------------------------------------------------
test('Pad v3: SQLite tickets survive DO hibernation, HTTP /pad/action & /pad/push bridge to WS host, single room reuse & read-only /pad/account-status', async () => {
  const db = createSqliteD1();
  const padRooms = createPadRoomsNamespace();
  const env = { WEB_ORIGIN, DB: db, PAD_ROOMS: padRooms };

  const aliceId = '44444444-4444-4444-8444-444444444444';
  const alicePcToken = 'soc1_' + 'a'.repeat(64);
  const alicePadToken = 'soc1_' + 'b'.repeat(64);
  db.sqlite.prepare('INSERT INTO profiles(id, token_hash, nickname) VALUES (?, ?, ?)').run(
    aliceId, await sha256Hex(alicePcToken), 'Shadlite'
  );
  db.sqlite.prepare('INSERT INTO profile_sessions(token_hash, profile_id, label, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)').run(
    await sha256Hex(alicePadToken), aliceId, 'XiaomiPad8', Date.now(), Date.now()
  );

  try {
    // 1. PC creates initial account room
    const s1 = await (await worker.fetch(makePost('/pad/session', {
      activeTitle: 'Autumn 2025 Q9',
      activeCourse: 'EXC 3420',
      activeState: { questionId: 'econ:q9', title: 'Autumn 2025 Q9', course: 'EXC 3420', isBlindExam: true, index: 8, total: 12 },
    }, alicePcToken), env)).json();
    assert.equal(s1.accountPaired, true);

    // 2. Tablet auto-pairs and gets pushKey
    const paired = await (await worker.fetch(makePost('/pad/auto-pair', {}, alicePadToken), env)).json();
    assert.equal(paired.code, s1.code);

    // 3. PC reloads / switches origin with preservePushKey: true -> reuses SAME code & keeps tablet pushKey valid!
    const s2 = await (await worker.fetch(makePost('/pad/session', {
      preservePushKey: true,
      activeTitle: 'Autumn 2025 Q10',
      activeCourse: 'EXC 3420',
    }, alicePcToken), env)).json();
    assert.equal(s2.code, s1.code, 'Signed-in account must reuse single stable room code');
    assert.equal(s2.reused, true);
    assert.equal(s2.pushKeyPreserved, true);
    assert.equal(s2.pushKey, '');

    // Verify tablet's existing pushKey STILL works after PC re-attached!
    const stillValidInfo = await worker.fetch(makePost('/pad/info', { code: paired.code, pushKey: paired.pushKey }), env);
    assert.equal(stillValidInfo.status, 200);

    // 4. Ticket survives simulated DO hibernation (memory Map cleared, SQLite pad_room_kv retained!)
    const hostTk = await (await worker.fetch(makePost('/pad/ws-ticket', { code: s2.code, hostToken: s2.hostToken }), env)).json();
    assert.equal(hostTk.wsSupported, true);
    const harness = padRooms.rooms.get(s2.code);
    harness.room.tickets.clear(); // Simulate Cloudflare DO hibernation/eviction!
    const hostUpgrade = await worker.fetch(new Request(`${WORKER_URL}/pad/ws?code=${s2.code}&ticket=${hostTk.ticket}`, {
      method: 'GET',
      headers: { Origin: WEB_ORIGIN, Upgrade: 'websocket' },
    }), env);
    assert.equal(hostUpgrade.status, 101, 'Ticket persisted in SQLite must survive memory eviction');
    const hostServerWs = hostUpgrade.webSocket._peer;
    hostServerWs.sent.length = 0;

    // 5. Read-only POST /pad/account-status reports hostOnline: true WITHOUT rotating tablet push_hash!
    const acctStatus = await (await worker.fetch(makePost('/pad/account-status', {}, alicePadToken), env)).json();
    assert.equal(acctStatus.ok, true);
    assert.equal(acctStatus.hasActivePc, true);
    assert.equal(acctStatus.hostOnline, true);
    assert.equal(acctStatus.code, s2.code);
    assert.equal(acctStatus.activeCourse, 'EXC 3420');
    assert.equal(acctStatus.activeTitle, 'Autumn 2025 Q10');
    // Tablet pushKey must STILL work after account-status check!
    const afterStatusInfo = await worker.fetch(makePost('/pad/info', { code: paired.code, pushKey: paired.pushKey }), env);
    assert.equal(afterStatusInfo.status, 200);

    // 6. HTTP fallback POST /pad/action bridges immediately to WS-connected PC host (eliminating split-brain!)
    const actRes = await worker.fetch(makePost('/pad/action', {
      code: paired.code,
      pushKey: paired.pushKey,
      type: 'check_answer',
      questionId: 'econ:q9',
    }), env);
    assert.equal(actRes.status, 200);
    const wsActionFrames = hostServerWs.parsedMessages().filter((m) => m.type === 'action');
    assert.equal(wsActionFrames.length, 1, 'HTTP /pad/action must bridge immediately into PadRoomDO WS host');
    assert.equal(wsActionFrames[0].action.type, 'check_answer');
    assert.equal(wsActionFrames[0].action.questionId, 'econ:q9');

    // 7. HTTP fallback POST /pad/push bridges immediately to WS-connected PC host!
    const goodJpg = 'data:image/jpeg;base64,' + 'B'.repeat(64);
    const pushRes = await worker.fetch(makePost('/pad/push', {
      code: paired.code,
      pushKey: paired.pushKey,
      image: goodJpg,
      name: 'pad-fallback.jpg',
      autoOcr: true,
    }), env);
    assert.equal(pushRes.status, 200);
    const wsSnapFrames = hostServerWs.parsedMessages().filter((m) => m.type === 'snap');
    assert.equal(wsSnapFrames.length, 1, 'HTTP /pad/push must bridge immediately into PadRoomDO WS host');
    assert.equal(wsSnapFrames[0].dataUrl, goodJpg);
    assert.equal(wsSnapFrames[0].autoOcr, true);
  } finally {
    padRooms.restoreAll();
  }
});
