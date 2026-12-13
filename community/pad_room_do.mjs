// Cloudflare Hibernatable WebSocket Durable Object for Study-OS Live Pad Studio v2.
// One PadRoomDO instance per 6-char pairing room code (deterministic via idFromName(code)).
// Uses SQLite storage (pad_room_kv) + WebSocket Hibernation API with zero Node.js-incompatible imports.

import { PAD_ACTION_TYPES, PAD_IMAGE_RE, cleanActiveState, cleanText, stripBlindExamSpoilers } from './pad_relay.mjs';
import { reportWorkerError } from './sentry.mjs';

const VALID_ROLES = new Set(['host', 'pad', 'companion']);

const TICKET_TTL_MS = 60_000;
const MAX_PENDING_TICKETS = 256;
const TICKET_RE = /^[0-9a-f]{32,64}$/;

const MAX_SNAP_FRAME_BYTES = 480_000;
const MAX_INK_SYNC_FRAME_BYTES = 64_000;
const MAX_CONTROL_FRAME_BYTES = 16_000;

const MAX_INK_QUESTIONS = 12;
const MAX_STROKES_PER_QUESTION = 250;
const MAX_INK_BYTES_PER_QUESTION = 200_000;
const MAX_POINTS_PER_STROKE = 2_000;
const MAX_REDO_PER_QUESTION = 50;

const INK_TOOLS = new Set(['pen', 'fountain', 'ballpoint', 'pencil', 'highlighter', 'eraser', 'shape']);
const INK_MSG_TYPES = new Set([
  'ink_start',
  'ink_pts',
  'ink_end',
  'ink_undo',
  'ink_redo',
  'ink_clear',
  'ink_sync',
]);

const utf8Encoder = new TextEncoder();

function byteLengthOf(rawMsg) {
  if (typeof rawMsg === 'string') return utf8Encoder.encode(rawMsg).length;
  if (rawMsg instanceof ArrayBuffer) return rawMsg.byteLength;
  if (ArrayBuffer.isView(rawMsg)) return rawMsg.byteLength;
  return 0;
}

function decodeMessageString(rawMsg) {
  if (typeof rawMsg === 'string') return rawMsg;
  if (rawMsg instanceof ArrayBuffer || ArrayBuffer.isView(rawMsg)) {
    return new TextDecoder().decode(rawMsg);
  }
  return '';
}

function cleanQKey(raw) {
  const s = cleanText(raw, 120).replace(/[^A-Za-z0-9_.:/-]/g, '_');
  return s || 'default';
}

function roundCoord(n) {
  return Math.round(n * 10000) / 10000;
}

function sanitizePoint(pt) {
  if (Array.isArray(pt) && pt.length >= 2) {
    const x = Number(pt[0]);
    const y = Number(pt[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (pt.length >= 3 && pt[2] !== undefined && pt[2] !== null) {
      const p = Number(pt[2]);
      if (Number.isFinite(p)) return [roundCoord(x), roundCoord(y), roundCoord(p)];
    }
    return [roundCoord(x), roundCoord(y)];
  }
  if (pt && typeof pt === 'object' && !Array.isArray(pt)) {
    const x = Number(pt.x);
    const y = Number(pt.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const p = pt.p !== undefined ? Number(pt.p) : (pt.pressure !== undefined ? Number(pt.pressure) : NaN);
    if (Number.isFinite(p)) return [roundCoord(x), roundCoord(y), roundCoord(p)];
    return [roundCoord(x), roundCoord(y)];
  }
  return null;
}

function sanitizePoints(rawPts, maxCount = MAX_POINTS_PER_STROKE) {
  if (!Array.isArray(rawPts)) return [];
  const out = [];
  for (let i = 0; i < rawPts.length && out.length < maxCount; i++) {
    const clean = sanitizePoint(rawPts[i]);
    if (clean) out.push(clean);
  }
  return out;
}

function sanitizeStroke(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rawPts = raw.pts ?? raw.points ?? (raw.pt ? [raw.pt] : []);
  const pts = sanitizePoints(rawPts);
  const id = cleanText(raw.id ?? raw.strokeId ?? '', 48);
  const tool = INK_TOOLS.has(raw.tool) ? raw.tool : 'pen';
  const color = cleanText(raw.color ?? '', 32) || '#111827';
  const sizeNum = Number(raw.size ?? raw.width);
  const size = Number.isFinite(sizeNum) ? Math.max(0.5, Math.min(64, roundCoord(sizeNum))) : 2.5;
  const stroke = { tool, color, size, pts };
  if (id) stroke.id = id;
  if (raw.w10 !== undefined) {
    const w10 = Number(raw.w10);
    if (Number.isFinite(w10) && w10 > 0) stroke.w10 = Math.max(1, Math.min(640, roundCoord(w10)));
  }
  if (raw.opacity !== undefined) {
    const op = Number(raw.opacity);
    if (Number.isFinite(op)) stroke.opacity = Math.max(0.05, Math.min(1, roundCoord(op)));
  }
  return stroke;
}

function sanitizeAction(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const type = typeof raw.type === 'string' ? raw.type.trim() : '';
  if (!PAD_ACTION_TYPES.has(type)) return null;
  const out = { type, at: Date.now() };
  if (type === 'select_mcq') {
    if (
      typeof raw.displayIndex !== 'number'
      || !Number.isSafeInteger(raw.displayIndex)
      || raw.displayIndex < 0
      || raw.displayIndex > 9
    ) {
      return null;
    }
    out.displayIndex = raw.displayIndex;
  }
  if (type === 'jump_to') {
    if (
      typeof raw.index !== 'number'
      || !Number.isSafeInteger(raw.index)
      || raw.index < 0
      || raw.index > 999
    ) {
      return null;
    }
    out.index = raw.index;
  }
  const questionId = cleanText(raw.questionId, 120);
  if (questionId) out.questionId = questionId;
  const qKey = raw.qKey ? cleanQKey(raw.qKey) : '';
  if (qKey) out.qKey = qKey;
  if (typeof raw.flagged === 'boolean') out.flagged = raw.flagged;
  if (typeof raw.open === 'boolean') out.open = raw.open;
  return out;
}

function parseJsonObject(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export class PadRoomDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.tickets = new Map(); // ticket -> { role: 'host'|'pad'|'companion', expMs }
    this.activeStrokes = new Map(); // `${qKey}:${strokeId}` -> in-progress stroke (memory-only until ink_end)
    this._lastInkTs = 0;
    this._inkSeq = 0;
    this._lastSnap = null;
    this._hadCompanion = false;

    if (typeof ctx?.setWebSocketAutoResponse === 'function' && typeof WebSocketRequestResponsePair === 'function') {
      ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    }

    if (typeof ctx?.blockConcurrencyWhile === 'function') {
      ctx.blockConcurrencyWhile(async () => {
        this._initSchema();
      });
    } else {
      this._initSchema();
    }
  }

  _initSchema() {
    this.ctx?.storage?.sql?.exec(`
      CREATE TABLE IF NOT EXISTS pad_room_kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )
    `);
  }

  _kvGet(key) {
    const cursor = this.ctx?.storage?.sql?.exec('SELECT value FROM pad_room_kv WHERE key = ?', key);
    if (!cursor) return null;
    const rows = typeof cursor.toArray === 'function' ? cursor.toArray() : [...cursor];
    return rows.length && typeof rows[0]?.value === 'string' ? rows[0].value : null;
  }

  _kvSet(key, value) {
    this.ctx?.storage?.sql?.exec(
      'INSERT OR REPLACE INTO pad_room_kv (key, value) VALUES (?, ?)',
      key,
      value
    );
  }

  _kvDelete(key) {
    this.ctx?.storage?.sql?.exec('DELETE FROM pad_room_kv WHERE key = ?', key);
  }

  _kvListInkRows() {
    const cursor = this.ctx?.storage?.sql?.exec(
      "SELECT key, value FROM pad_room_kv WHERE key LIKE 'ink:%'"
    );
    if (!cursor) return [];
    return typeof cursor.toArray === 'function' ? cursor.toArray() : [...cursor];
  }

  _kvListTicketRows() {
    const cursor = this.ctx?.storage?.sql?.exec(
      "SELECT key, value FROM pad_room_kv WHERE key LIKE 'ticket:%'"
    );
    if (!cursor) return [];
    return typeof cursor.toArray === 'function' ? cursor.toArray() : [...cursor];
  }

  _readActiveState() {
    return parseJsonObject(this._kvGet('active_state'));
  }

  _writeActiveState(activeState) {
    if (activeState === null) {
      this._kvDelete('active_state');
      return null;
    }
    const cleaned = cleanActiveState(activeState);
    if (!cleaned) return null;
    this._kvSet('active_state', cleaned.json);
    return cleaned.state;
  }

  _readLastSnap() {
    if (this._lastSnap && typeof this._lastSnap === 'object') return this._lastSnap;
    const parsed = parseJsonObject(this._kvGet('last_snap'));
    if (parsed && typeof parsed.dataUrl === 'string' && PAD_IMAGE_RE.test(parsed.dataUrl)) {
      this._lastSnap = parsed;
      return parsed;
    }
    return null;
  }

  _writeLastSnap(snapObj) {
    if (!snapObj || typeof snapObj !== 'object' || !PAD_IMAGE_RE.test(String(snapObj.dataUrl || ''))) return;
    this._lastSnap = snapObj;
    const seqNum = Number(snapObj.seq || 0);
    this._inkSeq = Math.max(this._inkSeq + 1, Number.isSafeInteger(seqNum) ? seqNum : 0);
    try {
      const encoded = JSON.stringify(snapObj);
      if (utf8Encoder.encode(encoded).length <= 500_000) {
        this._kvSet('last_snap', encoded);
      }
    } catch {}
  }

  _readInkRecord(qKey) {
    const parsed = parseJsonObject(this._kvGet(`ink:${qKey}`));
    if (!parsed) return { strokes: [], redo: [], updatedAt: 0 };
    return {
      strokes: Array.isArray(parsed.strokes) ? parsed.strokes : [],
      redo: Array.isArray(parsed.redo) ? parsed.redo : [],
      ...(Number.isFinite(Number(parsed.w)) && Number(parsed.w) > 0 ? { w: Number(parsed.w) } : {}),
      ...(Number.isFinite(Number(parsed.h)) && Number(parsed.h) > 0 ? { h: Number(parsed.h) } : {}),
      updatedAt: Number(parsed.updatedAt || 0),
    };
  }

  _writeInkRecord(qKey, record) {
    const strokes = Array.isArray(record.strokes)
      ? record.strokes.slice(-MAX_STROKES_PER_QUESTION)
      : [];
    const redo = Array.isArray(record.redo)
      ? record.redo.slice(-MAX_REDO_PER_QUESTION)
      : [];
    this._lastInkTs = Math.max(Date.now(), this._lastInkTs + 1);
    const base = {
      strokes,
      redo,
      updatedAt: this._lastInkTs,
    };
    if (Number.isFinite(Number(record.w)) && Number(record.w) > 0) base.w = roundCoord(Number(record.w));
    if (Number.isFinite(Number(record.h)) && Number(record.h) > 0) base.h = roundCoord(Number(record.h));

    let serialized = JSON.stringify(base);
    if (utf8Encoder.encode(serialized).length > MAX_INK_BYTES_PER_QUESTION) {
      // First drop redo history to preserve visible strokes
      base.redo = [];
      serialized = JSON.stringify(base);
      // Trim oldest strokes until strictly within 200KB per question
      while (base.strokes.length > 0 && utf8Encoder.encode(serialized).length > MAX_INK_BYTES_PER_QUESTION) {
        const drop = Math.max(1, Math.ceil(base.strokes.length * 0.15));
        base.strokes.splice(0, drop);
        serialized = JSON.stringify(base);
      }
    }

    this._inkSeq++;
    this._kvSet(`ink:${qKey}`, serialized);
    this._pruneInkQuestions();
  }

  _pruneInkQuestions() {
    const rows = this._kvListInkRows();
    if (rows.length <= MAX_INK_QUESTIONS) return;
    const entries = rows.map((row) => {
      const parsed = parseJsonObject(row.value);
      return { key: String(row.key), updatedAt: Number(parsed?.updatedAt || 0) };
    });
    entries.sort((a, b) => b.updatedAt - a.updatedAt);
    for (const stale of entries.slice(MAX_INK_QUESTIONS)) {
      this._kvDelete(stale.key);
    }
  }

  _readInkByQKey() {
    const rows = this._kvListInkRows();
    const out = {};
    for (const row of rows) {
      const key = String(row.key || '');
      if (!key.startsWith('ink:')) continue;
      const qKey = key.slice(4);
      const parsed = parseJsonObject(row.value);
      if (!parsed || !Array.isArray(parsed.strokes)) continue;
      const entry = {
        strokes: parsed.strokes,
        updatedAt: Number(parsed.updatedAt || 0),
      };
      if (Number.isFinite(Number(parsed.w)) && Number(parsed.w) > 0) entry.w = Number(parsed.w);
      if (Number.isFinite(Number(parsed.h)) && Number(parsed.h) > 0) entry.h = Number(parsed.h);
      out[qKey] = entry;
    }
    return out;
  }

  _pruneTickets(now = Date.now()) {
    for (const [k, v] of this.tickets.entries()) {
      if (!v || v.expMs <= now) {
        this.tickets.delete(k);
        this._kvDelete(`ticket:${k}`);
      }
    }
    while (this.tickets.size >= MAX_PENDING_TICKETS) {
      const oldestKey = this.tickets.keys().next().value;
      if (oldestKey === undefined) break;
      this.tickets.delete(oldestKey);
      this._kvDelete(`ticket:${oldestKey}`);
    }
    const rows = this._kvListTicketRows();
    if (rows.length > 0) {
      const valid = [];
      for (const row of rows) {
        const key = String(row.key || '');
        const parsed = parseJsonObject(row.value);
        const expMs = Number(parsed?.expMs || 0);
        if (!parsed || expMs <= now) {
          this._kvDelete(key);
        } else {
          valid.push({ key, expMs });
        }
      }
      if (valid.length > MAX_PENDING_TICKETS) {
        valid.sort((a, b) => b.expMs - a.expMs);
        for (const stale of valid.slice(MAX_PENDING_TICKETS)) {
          this._kvDelete(stale.key);
        }
      }
    }
  }

  _getRoleSockets(role, excludeWs = null) {
    const list = typeof this.ctx?.getWebSockets === 'function'
      ? (this.ctx.getWebSockets(role) || [])
      : [];
    return list.filter((ws) => ws && ws !== excludeWs && ws.readyState !== 2 && ws.readyState !== 3);
  }

  _getFullPresence(excludeWs = null) {
    const host = this._getRoleSockets('host', excludeWs).length;
    const pad = this._getRoleSockets('pad', excludeWs).length;
    const companion = this._getRoleSockets('companion', excludeWs).length;
    return {
      host,
      pad,
      companion,
      pcOnline: host > 0,
      padOnline: pad > 0,
      companionOnline: companion > 0,
    };
  }

  _countPeers(excludeWs = null) {
    const full = this._getFullPresence(excludeWs);
    if (full.companion > 0 || this._hadCompanion) {
      return full;
    }
    return {
      host: full.host,
      pad: full.pad,
    };
  }

  _sendJson(ws, payload) {
    try {
      ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  _broadcastToRole(role, payload, excludeWs = null) {
    const encoded = typeof payload === 'string' ? payload : JSON.stringify(payload);
    for (const ws of this._getRoleSockets(role, excludeWs)) {
      this._sendJson(ws, encoded);
    }
  }

  _broadcastPresence({ excludeFromCount = null, skipRecipient = null } = {}) {
    const closingRole = typeof excludeFromCount?.deserializeAttachment === 'function'
      ? excludeFromCount.deserializeAttachment()?.role
      : '';
    if (closingRole === 'companion') this._hadCompanion = true;
    const peers = this._countPeers(excludeFromCount);
    const frameObj = Object.hasOwn(peers, 'companionOnline')
      ? {
          type: 'presence',
          host: peers.host,
          pad: peers.pad,
          companion: peers.companion,
          pcOnline: peers.pcOnline,
          padOnline: peers.padOnline,
          companionOnline: peers.companionOnline,
        }
      : { type: 'presence', host: peers.host, pad: peers.pad };
    const frame = JSON.stringify(frameObj);
    const all = typeof this.ctx?.getWebSockets === 'function'
      ? (this.ctx.getWebSockets() || [])
      : [
          ...this._getRoleSockets('host', excludeFromCount),
          ...this._getRoleSockets('pad', excludeFromCount),
          ...this._getRoleSockets('companion', excludeFromCount),
        ];
    for (const ws of all) {
      if (!ws || ws === skipRecipient || ws === excludeFromCount || ws.readyState === 2 || ws.readyState === 3) continue;
      this._sendJson(ws, frame);
    }
    return peers;
  }

  async issueTicket({ role, ticket, activeState } = {}) {
    if (!VALID_ROLES.has(role)) {
      return { ok: false, error: 'Invalid role.' };
    }
    const cleanTicket = typeof ticket === 'string' ? ticket.trim() : '';
    if (!TICKET_RE.test(cleanTicket)) {
      return { ok: false, error: 'Invalid ticket.' };
    }
    if (role === 'companion') this._hadCompanion = true;
    const now = Date.now();
    this._pruneTickets(now);
    const ticketRec = { role, expMs: now + TICKET_TTL_MS };
    this.tickets.set(cleanTicket, ticketRec);
    this._kvSet(`ticket:${cleanTicket}`, JSON.stringify(ticketRec));
    if (activeState !== undefined && activeState !== null) {
      this._writeActiveState(activeState);
    }
    return { ok: true };
  }

  async pushContext(activeState) {
    const saved = this._writeActiveState(activeState);
    this._broadcastToRole('pad', { type: 'context', activeState: saved });
    this._broadcastToRole('companion', { type: 'context', activeState: stripBlindExamSpoilers(saved) });
    return { ok: true, activeState: saved };
  }

  async pushAction(rawAction, actionSeq = 0) {
    const cleanAct = sanitizeAction(rawAction);
    if (!cleanAct) return { ok: false, error: 'Invalid pad action.' };
    const seq = Number(actionSeq || rawAction?.seq || 0);
    if (Number.isSafeInteger(seq) && seq > 0) cleanAct.seq = seq;
    const payload = {
      type: 'action',
      action: cleanAct,
      ...(Number.isSafeInteger(seq) && seq > 0 ? { actionSeq: seq } : {}),
    };
    this._broadcastToRole('host', payload);
    return { ok: true, delivered: this._getRoleSockets('host').length };
  }

  async pushSnap(rawSnap) {
    const src = rawSnap && typeof rawSnap === 'object' && !Array.isArray(rawSnap) ? rawSnap : {};
    const dataUrl = typeof (src.dataUrl ?? src.image) === 'string'
      ? String(src.dataUrl ?? src.image).trim()
      : '';
    if (!PAD_IMAGE_RE.test(dataUrl)) return { ok: false, error: 'Invalid snap image.' };
    const name = cleanText(src.name || 'live-pad-ink.jpg', 64) || 'live-pad-ink.jpg';
    const autoOcr = Boolean(src.autoOcr);
    const at = Number(src.at) || Date.now();
    const seq = Number(src.snapSeq || src.seq || 0);
    const snapObj = {
      dataUrl,
      name,
      autoOcr,
      at,
      ...(Number.isSafeInteger(seq) && seq > 0 ? { seq } : {}),
    };
    const out = {
      type: 'snap',
      dataUrl,
      name,
      autoOcr,
      at,
      snap: snapObj,
      ...(Number.isSafeInteger(seq) && seq > 0 ? { snapSeq: seq } : {}),
    };
    const questionId = cleanText(src.questionId, 120);
    if (questionId) {
      out.questionId = questionId;
      snapObj.questionId = questionId;
    }
    if (src.qKey) {
      const qKey = cleanQKey(src.qKey);
      out.qKey = qKey;
      snapObj.qKey = qKey;
    }
    this._writeLastSnap(snapObj);
    this._broadcastToRole('host', out);
    this._broadcastToRole('companion', out);
    return { ok: true, delivered: this._getRoleSockets('host').length };
  }

  async getPresence() {
    return this._countPeers();
  }

  async getRoomState() {
    const lastSnap = this._readLastSnap();
    return {
      peers: this._getFullPresence(),
      activeState: this._readActiveState(),
      lastSnap,
      inkSeq: Math.max(this._inkSeq, Number(lastSnap?.seq || 0)),
      updatedAt: Math.max(this._lastInkTs || 0, Number(lastSnap?.at || 0)),
    };
  }

  async fetch(request) {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return Response.json({ error: 'Invalid URL.' }, { status: 400 });
    }
    try {
      return await this._handleFetch(request, url);
    } catch (err) {
      reportWorkerError(err, this.env, this.ctx, {
        request,
        route: url?.pathname || '/pad-do',
        tags: { component: 'pad-room-do' },
      });
      return Response.json({ error: 'Internal server error.' }, { status: 500 });
    }
  }

  async _handleFetch(request, url) {

    // Internal Worker-to-DO control endpoints (only reachable on synthetic internal host)
    if (url.hostname === 'pad-room.internal') {
      if (url.pathname === '/ticket' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const res = await this.issueTicket(body);
        return Response.json(res, { status: res.ok ? 200 : 400 });
      }
      if (url.pathname === '/context' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const res = await this.pushContext(body.activeState ?? null);
        return Response.json(res);
      }
      if (url.pathname === '/action' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const res = await this.pushAction(body.action ?? body, body.actionSeq ?? 0);
        return Response.json(res, { status: res.ok ? 200 : 400 });
      }
      if (url.pathname === '/snap' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const res = await this.pushSnap(body.snap ?? body);
        return Response.json(res, { status: res.ok ? 200 : 400 });
      }
      if (url.pathname === '/presence' && request.method === 'GET') {
        const peers = this._getFullPresence();
        return Response.json(peers);
      }
      if (url.pathname === '/state' && request.method === 'GET') {
        const state = await this.getRoomState();
        return Response.json(state);
      }
      return Response.json({ error: 'Not found.' }, { status: 404 });
    }

    const upgrade = (request.headers.get('Upgrade') || '').toLowerCase();
    if (upgrade !== 'websocket') {
      return Response.json({ error: 'Expected WebSocket upgrade.' }, { status: 426 });
    }

    const ticket = String(url.searchParams.get('ticket') || '').trim();
    const now = Date.now();
    this._pruneTickets(now);
    let entry = null;
    if (TICKET_RE.test(ticket)) {
      entry = this.tickets.get(ticket) || parseJsonObject(this._kvGet(`ticket:${ticket}`));
    }
    if (!entry || Number(entry.expMs || 0) <= now || !VALID_ROLES.has(entry.role)) {
      if (ticket) {
        this.tickets.delete(ticket);
        this._kvDelete(`ticket:${ticket}`);
      }
      return Response.json({ error: 'Invalid or expired WebSocket ticket.' }, { status: 401 });
    }
    // Single-use atomic ticket consumption (memory + SQLite)
    this.tickets.delete(ticket);
    this._kvDelete(`ticket:${ticket}`);
    if (entry.role === 'companion') this._hadCompanion = true;

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server, [entry.role]);
    if (typeof server.serializeAttachment === 'function') {
      server.serializeAttachment({ role: entry.role, connectedAt: now });
    }

    const activeState = this._readActiveState();
    const inkByQKey = this._readInkByQKey();

    if (entry.role === 'companion') {
      const fullPeers = this._getFullPresence();
      const lastSnap = this._readLastSnap();
      this._sendJson(server, {
        type: 'hello',
        role: 'companion',
        peers: fullPeers,
        presence: {
          pcOnline: fullPeers.pcOnline,
          padOnline: fullPeers.padOnline,
          companionOnline: fullPeers.companionOnline,
        },
        activeState: stripBlindExamSpoilers(activeState),
        inkByQKey,
        ...(lastSnap ? { snap: lastSnap } : {}),
      });
    } else {
      const peers = this._countPeers();
      this._sendJson(server, {
        type: 'hello',
        role: entry.role,
        peers,
        activeState,
        inkByQKey,
      });
    }
    this._broadcastPresence({ skipRecipient: server });

    try {
      return new Response(null, { status: 101, webSocket: client });
    } catch {
      // Standard Node.js Fetch Response rejects status 101; return upgrade descriptor for unit tests
      return { status: 101, ok: false, webSocket: client, headers: new Headers() };
    }
  }

  _persistInkMutation(msg) {
    const qKey = cleanQKey(msg.qKey ?? msg.questionKey ?? msg.questionId);
    const type = msg.type;

    if (type === 'ink_clear') {
      this._kvDelete(`ink:${qKey}`);
      for (const key of this.activeStrokes.keys()) {
        if (key.startsWith(`${qKey}:`)) this.activeStrokes.delete(key);
      }
      return;
    }

    if (type === 'ink_sync') {
      const rawList = Array.isArray(msg.strokes) ? msg.strokes : [];
      const strokes = [];
      for (const s of rawList.slice(-MAX_STROKES_PER_QUESTION)) {
        const clean = sanitizeStroke(s);
        if (clean && clean.pts.length) strokes.push(clean);
      }
      if (!strokes.length) {
        this._kvDelete(`ink:${qKey}`);
        return;
      }
      this._writeInkRecord(qKey, {
        strokes,
        redo: [],
        w: msg.w ?? msg.width,
        h: msg.h ?? msg.height,
      });
      return;
    }

    if (type === 'ink_end') {
      const strokeId = cleanText(msg.strokeId ?? msg.stroke?.id ?? '', 48);
      const memKey = strokeId ? `${qKey}:${strokeId}` : '';
      const fromMem = memKey ? this.activeStrokes.get(memKey) : null;
      if (memKey) this.activeStrokes.delete(memKey);

      let completed = msg.stroke ? sanitizeStroke(msg.stroke) : null;
      if (!completed && fromMem) {
        completed = sanitizeStroke(fromMem);
        const tailRaw = msg.pts ?? msg.points ?? (msg.pt ? [msg.pt] : []);
        if (completed && Array.isArray(tailRaw) && tailRaw.length) {
          const roomLeft = MAX_POINTS_PER_STROKE - completed.pts.length;
          if (roomLeft > 0) {
            for (const p of sanitizePoints(tailRaw, roomLeft)) completed.pts.push(p);
          }
        }
      } else if (completed && !completed.pts.length && fromMem?.pts?.length) {
        completed.pts = sanitizePoints(fromMem.pts);
      }
      if (!completed || !completed.pts.length) return;
      if (!completed.id && strokeId) completed.id = strokeId;

      const rec = this._readInkRecord(qKey);
      const last = rec.strokes[rec.strokes.length - 1];
      if (completed.id && last?.id === completed.id) {
        rec.strokes[rec.strokes.length - 1] = completed;
      } else {
        rec.strokes.push(completed);
      }
      rec.redo = [];
      if (msg.w ?? msg.width) rec.w = msg.w ?? msg.width;
      if (msg.h ?? msg.height) rec.h = msg.h ?? msg.height;
      this._writeInkRecord(qKey, rec);
      return;
    }

    if (type === 'ink_undo') {
      const rec = this._readInkRecord(qKey);
      if (Array.isArray(msg.strokes)) {
        rec.strokes = msg.strokes.slice(-MAX_STROKES_PER_QUESTION).map(sanitizeStroke).filter((s) => s && s.pts.length);
      } else {
        const targetId = cleanText(msg.strokeId ?? '', 48);
        let popped = null;
        if (targetId) {
          const idx = rec.strokes.findIndex((s) => s?.id === targetId);
          if (idx >= 0) popped = rec.strokes.splice(idx, 1)[0];
        } else if (rec.strokes.length) {
          popped = rec.strokes.pop();
        }
        if (popped) rec.redo.push(popped);
      }
      this._writeInkRecord(qKey, rec);
      return;
    }

    if (type === 'ink_redo') {
      const rec = this._readInkRecord(qKey);
      if (Array.isArray(msg.strokes)) {
        rec.strokes = msg.strokes.slice(-MAX_STROKES_PER_QUESTION).map(sanitizeStroke).filter((s) => s && s.pts.length);
      } else if (msg.stroke) {
        const clean = sanitizeStroke(msg.stroke);
        if (clean && clean.pts.length) rec.strokes.push(clean);
      } else if (rec.redo.length) {
        const restored = rec.redo.pop();
        if (restored) rec.strokes.push(restored);
      }
      this._writeInkRecord(qKey, rec);
    }
  }

  _trackActiveStroke(msg) {
    const qKey = cleanQKey(msg.qKey ?? msg.questionKey ?? msg.questionId);
    if (msg.type === 'ink_start') {
      const stroke = sanitizeStroke(msg.stroke || msg);
      const id = stroke?.id || cleanText(msg.strokeId ?? '', 48);
      if (!stroke || !id) return;
      stroke.id = id;
      if (this.activeStrokes.size >= 32) {
        const oldest = this.activeStrokes.keys().next().value;
        if (oldest !== undefined) this.activeStrokes.delete(oldest);
      }
      this.activeStrokes.set(`${qKey}:${id}`, stroke);
      return;
    }
    if (msg.type === 'ink_pts') {
      const id = cleanText(msg.strokeId ?? msg.id ?? '', 48);
      if (!id) return;
      const existing = this.activeStrokes.get(`${qKey}:${id}`);
      if (!existing) return;
      const roomLeft = MAX_POINTS_PER_STROKE - existing.pts.length;
      if (roomLeft <= 0) return;
      const nextPts = sanitizePoints(msg.pts ?? msg.points, roomLeft);
      for (const p of nextPts) existing.pts.push(p);
    }
  }

  async webSocketMessage(ws, rawMsg) {
    const byteLen = byteLengthOf(rawMsg);
    if (byteLen === 0) return;
    if (byteLen > MAX_SNAP_FRAME_BYTES) {
      this._sendJson(ws, { type: 'error', code: 'payload_too_large', maxBytes: MAX_SNAP_FRAME_BYTES });
      return;
    }

    const text = decodeMessageString(rawMsg);
    if (!text) return;

    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.type !== 'string') {
      return;
    }

    const type = msg.type.trim();
    const maxBytes = type === 'snap'
      ? MAX_SNAP_FRAME_BYTES
      : type === 'ink_sync'
        ? MAX_INK_SYNC_FRAME_BYTES
        : MAX_CONTROL_FRAME_BYTES;
    if (byteLen > maxBytes) {
      this._sendJson(ws, { type: 'error', code: 'payload_too_large', maxBytes });
      return;
    }

    const role = typeof ws.deserializeAttachment === 'function'
      ? ws.deserializeAttachment()?.role
      : '';

    if (role === 'companion') {
      if (type === 'ping') {
        this._sendJson(ws, { type: 'pong' });
        return;
      }
      this._sendJson(ws, { type: 'error', code: 'read_only', error: 'Companion role is read-only.' });
      return;
    }

    if (role === 'host') {
      if (type === 'context') {
        const saved = this._writeActiveState(msg.activeState ?? null);
        this._broadcastToRole('pad', { type: 'context', activeState: saved });
        this._broadcastToRole('companion', { type: 'context', activeState: stripBlindExamSpoilers(saved) });
        return;
      }
      if (type === 'ink_request' || type === 'ink_request_sync') {
        const out = { type };
        if (msg.qKey) out.qKey = cleanQKey(msg.qKey);
        if (msg.questionId) out.questionId = cleanText(msg.questionId, 120);
        this._broadcastToRole('pad', out);
        return;
      }
      if (type === 'ocr_result' || type === 'feedback') {
        const out = { type };
        if (msg.ocrStatus !== undefined) out.ocrStatus = cleanText(msg.ocrStatus, 24).toLowerCase().replace(/[^a-z0-9_-]/g, '');
        if (msg.ocrText !== undefined) out.ocrText = cleanText(msg.ocrText, 2400);
        if (msg.hintText !== undefined) out.hintText = cleanText(msg.hintText, 1200);
        if (msg.solutionSummary !== undefined) out.solutionSummary = cleanText(msg.solutionSummary, 2600);
        this._broadcastToRole('pad', out);
        const curState = this._readActiveState();
        if (curState?.isBlindExam) {
          const safeOut = { type };
          if (out.ocrStatus !== undefined) safeOut.ocrStatus = out.ocrStatus;
          if (out.ocrText !== undefined) safeOut.ocrText = out.ocrText;
          this._broadcastToRole('companion', safeOut);
        } else {
          this._broadcastToRole('companion', out);
        }
      }
      return;
    }

    if (role === 'pad') {
      if (type === 'cursor') {
        const x = Number(msg.x);
        const y = Number(msg.y);
        const out = {
          type: 'cursor',
          visible: msg.visible !== false,
        };
        if (Number.isFinite(x) && Number.isFinite(y)) {
          out.x = roundCoord(x);
          out.y = roundCoord(y);
        }
        if (typeof msg.down === 'boolean') out.down = msg.down;
        if (INK_TOOLS.has(msg.tool)) out.tool = msg.tool;
        if (msg.qKey) out.qKey = cleanQKey(msg.qKey);
        this._broadcastToRole('host', out);
        this._broadcastToRole('companion', out);
        return;
      }

      if (INK_MSG_TYPES.has(type)) {
        // Forward immediately (<1ms) to all host & companion sockets before any local SQLite persistence
        this._broadcastToRole('host', text);
        this._broadcastToRole('companion', text);
        if (type === 'ink_start' || type === 'ink_pts') {
          this._trackActiveStroke(msg);
        } else {
          this._persistInkMutation(msg);
        }
        return;
      }

      if (type === 'action') {
        const cleanAct = sanitizeAction(msg.action);
        if (!cleanAct) return;
        this._broadcastToRole('host', { type: 'action', action: cleanAct });
        return;
      }

      if (type === 'snap') {
        const src = msg.snap && typeof msg.snap === 'object' && !Array.isArray(msg.snap)
          ? msg.snap
          : msg;
        const dataUrl = typeof (src.dataUrl ?? src.image) === 'string'
          ? String(src.dataUrl ?? src.image).trim()
          : '';
        if (!PAD_IMAGE_RE.test(dataUrl)) return;
        const name = cleanText(src.name || msg.name || 'live-pad-ink.jpg', 64) || 'live-pad-ink.jpg';
        const autoOcr = Boolean(src.autoOcr || msg.autoOcr);
        const at = Date.now();
        const snapObj = { dataUrl, name, autoOcr, at };
        const out = {
          type: 'snap',
          dataUrl,
          name,
          autoOcr,
          at,
          snap: snapObj,
        };
        const questionId = cleanText(src.questionId || msg.questionId, 120);
        if (questionId) {
          out.questionId = questionId;
          snapObj.questionId = questionId;
        }
        const rawQKey = src.qKey || msg.qKey;
        if (rawQKey) {
          const qKey = cleanQKey(rawQKey);
          out.qKey = qKey;
          snapObj.qKey = qKey;
        }
        const intent = cleanText(src.intent || src.mode || msg.intent || msg.mode || '', 24)
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, '');
        if (intent) {
          out.intent = intent;
          snapObj.intent = intent;
        }
        this._writeLastSnap(snapObj);
        this._broadcastToRole('host', out);
        this._broadcastToRole('companion', out);
      }
    }
  }

  async webSocketClose(ws, code = 1000, reason = '') {
    this._broadcastPresence({ excludeFromCount: ws, skipRecipient: ws });
    try {
      ws.close(code, reason);
    } catch {}
  }

  async webSocketError(ws) {
    this._broadcastPresence({ excludeFromCount: ws, skipRecipient: ws });
    try {
      ws.close(1011, 'Socket error');
    } catch {}
  }
}
