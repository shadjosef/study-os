import { handleRooms, runningStudyRoom } from './rooms.mjs';
import { handleDuels } from './duels.mjs';
import {
  verifyJoinProof, consumeInviteUse, handleAdmin, getAdminMemberKey,
  getJoinSettings, verifyInviteCodeOnly, grantArchivePass, getActiveArchiveMemberKey,
} from './admin.mjs';
import { handlePublicAuth, handleAuthedAuth, cleanSecondaryLanguage, cleanContactEmail, maskEmailHint, cleanSchoolName, cleanMajorName, cleanProfileCanvasOrigin } from './auth.mjs';
import { handleSync } from './sync.mjs';
import { checkHuman } from './human.mjs';
import { readTimeEdit, pushTimeEditFeed, getTimeEditFeed } from './timeedit.mjs';
import { handleCourses } from './courses.mjs';
import { handleAi } from './ai.mjs';
import { handleReceiptGrader } from './receipt_grader.mjs';
import { handleTts } from './tts.mjs';
import { SYNC_REQUEST_BYTES } from './backup.mjs';
import { handleFeedback } from './feedback.mjs';
import { handleMaterials } from './materials.mjs';
import { handleTelemetry, osloDayOffset, recordPresenceSpike, recordServerSignup } from './telemetry.mjs';
import { handleJournal } from './journal.mjs';
import { handlePadRelay } from './pad_relay.mjs';
export { PadRoomDO } from './pad_room_do.mjs';
import { handlePublicExamRecall, handleAdminExamRecall } from './exam_recall.mjs';
import { handlePublicReferenceSheets, handleAuthedReferenceSheets } from './reference_sheets.mjs';
import { handleAdminLineage } from './lineage.mjs';
import { handlePublicGrades } from './grades.mjs';
import { handlePublicBooks } from './books.mjs';
import { handlePublicPensum } from './pensum.mjs';
import { handlePublicLovdata } from './lovdata.mjs';
import { handlePublicExamFormat } from './exam_format.mjs';
import {
  handleAnonChat,
  fetchEnrichedGlobalChat,
  fetchAnonDmThreads,
  fetchReactionsMap,
  deriveAnonIdentity,
  getChatModerationState,
} from './anon_chat.mjs';
import { reportWorkerError } from './sentry.mjs';

const encoder = new TextEncoder();
const hex = (bytes) => [...bytes].map((n) => n.toString(16).padStart(2, '0')).join('');
const digest = async (value) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
const tokenPattern = /^soc1_[0-9a-f]{64}$/;
const proofPattern = /^[0-9a-f]{64}$/;
const idPattern = /^[0-9a-f-]{36}$/;
const nicknamePattern = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,23}$/u;
const avatarDataPattern = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]{16,28000}$/;
const avatarPresets = new Set(['owl', 'fox', 'cat', 'penguin', 'rocket', 'book', 'coffee', 'spark', 'mountain', 'cactus']);
const nicknameCooldownMs = 30 * 86_400_000;
const maxInputBytes = 65_536;
const maxSyncBytes = 950_000;
const maxFeedbackBytes = 1_150_000;
const maxIcsBytes = 2_100_000;
const chromeExtOriginPattern = /^chrome-extension:\/\/[a-p]{32}$/;
const chromeExtIdPattern = /^[a-p]{32}$/;
const BASE_SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
});
const ALLOWED_METHODS = new Set(['GET', 'POST', 'OPTIONS']);

let agentNotesTableReady = false;
async function ensureAgentNotesTable(db) {
  if (agentNotesTableReady) return;
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS agent_notes (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        sender TEXT NOT NULL DEFAULT 'Gemini',
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'note',
        read_at INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      )
    `).run();
    await db.prepare(`
      CREATE INDEX IF NOT EXISTS idx_agent_notes_profile
      ON agent_notes(profile_id, created_at DESC)
    `).run();
    agentNotesTableReady = true;
  } catch {}
}

function sanitizeNudgeImageUrl(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > 8000) return '';
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  if (/^\.\/[a-zA-Z0-9._/-]+\.(?:png|jpg|jpeg|webp|svg|gif)$/i.test(s)) return s;
  if (/^data:image\/svg\+xml;(?:charset=utf-8|base64),[A-Za-z0-9+/=%._-]+$/i.test(s)) return s;
  return '';
}

export function normalizeOrigin(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null') return '';
  try {
    const u = new URL(trimmed);
    if (u.username || u.password) return '';
    if (u.protocol === 'https:') return u.origin;
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return u.origin;
    return '';
  } catch {
    return '';
  }
}

function allowedExtensionOrigin(webOrigin, env) {
  if (!webOrigin || !chromeExtOriginPattern.test(webOrigin)) return false;
  const pinned = typeof env?.CHROME_EXTENSION_IDS === 'string'
    ? env.CHROME_EXTENSION_IDS.split(',').map((s) => s.trim().toLowerCase()).filter((id) => chromeExtIdPattern.test(id))
    : [];
  if (!pinned.length) return true;
  const extId = webOrigin.slice('chrome-extension://'.length);
  return pinned.includes(extId);
}

function isValidShareUrl(rawUrl, allowedWebOrigins) {
  if (typeof rawUrl !== 'string' || !rawUrl || /[\u0000-\u001f\u007f\s]/.test(rawUrl)) return false;
  if (rawUrl.startsWith('/?')) {
    return /[?&](?:play|join_room)=/i.test(rawUrl);
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false;
    if (allowedWebOrigins.size > 0 && !allowedWebOrigins.has(parsed.origin)) return false;
    return parsed.searchParams.has('play') || parsed.searchParams.has('join_room');
  } catch {
    return false;
  }
}
const extensionAllowedPaths = new Set([
  '/auth/extension-link',
  '/courses/sync',
  '/schedule/timeedit-push',
  '/schedule/timeedit-feed',
  '/profile',
]);
const publicAuthPaths = new Set([
  '/auth/config',
  '/auth/google',
  '/auth/google/complete',
  '/auth/microsoft',
  '/auth/github',
  '/auth/oauth/complete',
  '/auth/passkey/login/options',
  '/auth/passkey/login/verify',
  '/auth/link-redeem',
  '/auth/extension-link',
  '/auth/recovery',
]);
async function canUseSocialNow(db, me, now) {
  if (await runningStudyRoom(db, me.id, now)) return false;
  const breakAccess = isEveningOsloWindow(now)
    || welcomeCommunityUntil(me, now) > now
    || (Number(me.break_ends_at || 0) > now && Number(me.expires_at || 0) > now);
  if (breakAccess) return true;
  // Unlock chat & social outside active exercises (Notes, Home, Courses, Schedule, Metrics, Community)
  const activePresence = Number(me.expires_at || 0) > now;
  const inActiveExercise = activePresence && (
    Number(me.pres_in_exercise || 0) === 1
    || (me.pres_in_exercise === undefined && String(me.pres_mode || '') === 'working')
  );
  return !inActiveExercise;
}

const breakRequired = new Set(['/dashboard', '/message', '/chat', '/block', '/sets']);
const WELCOME_COMMUNITY_WINDOW_MS = 10 * 60_000;
const osloClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Oslo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function welcomeCommunityUntil(me, now = Date.now()) {
  const recentAuthMs = Math.max(Number(me?.tos_accepted_at || 0), Number(me?.session_created_at || 0));
  if (!recentAuthMs) return 0;
  const until = recentAuthMs + WELCOME_COMMUNITY_WINDOW_MS;
  return until > now ? until : 0;
}

function isEveningOsloWindow(now = Date.now()) {
  const parts = osloClock.formatToParts(now);
  const h = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  const mins = h * 60 + m;
  return mins >= 18 * 60 && mins < 22 * 60 + 30;
}

function isAdminMember(env, me, tokenHash) {
  const adminHash = typeof env.ADMIN_TOKEN_HASH === 'string' ? env.ADMIN_TOKEN_HASH.trim().toLowerCase() : '';
  if (adminHash && (equalProof(adminHash, tokenHash) || equalProof(adminHash, me.primary_token_hash))) return true;
  const adminIds = typeof env.ADMIN_PROFILE_IDS === 'string'
    ? env.ADMIN_PROFILE_IDS.split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  return adminIds.includes(me.id);
}

function validateAvatar(value) {
  if (value === '') return '';
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('preset:')) {
    const key = trimmed.slice(7);
    return avatarPresets.has(key) ? `preset:${key}` : null;
  }
  return avatarDataPattern.test(trimmed) ? trimmed : null;
}

function profileSummary(me, isAdmin, now) {
  const changedAt = Number(me.nickname_changed_at || 0);
  const nextAt = !isAdmin && changedAt > 0 && changedAt + nicknameCooldownMs > now
    ? changedAt + nicknameCooldownMs
    : 0;
  return {
    id: me.id,
    nickname: me.nickname,
    avatar: me.avatar || '',
    bio: me.bio || '',
    completed: Number(me.completed || 0),
    attempts: Number(me.attempts || 0),
    createdAt: Number(me.created_at || 0),
    study_minutes: Number(me.study_minutes || 0),
    break_minutes: Number(me.break_minutes || 0),
    break_count: Number(me.break_count || 0),
    last_break_at: Number(me.last_break_at || 0),
    nicknameChangedAt: changedAt,
    nextNicknameChangeAt: nextAt,
    secondaryLanguage: me.secondary_language || '',
    school: me.school || '',
    major: me.major || '',
    canvasOrigin: me.canvas_origin || '',
    newsletterOptIn: Boolean(me.newsletter_opt_in),
    contactEmailHint: maskEmailHint(me.contact_email || ''),
    metricsPublic: me.metrics_public !== 0,
    welcomeCommunityUntil: welcomeCommunityUntil(me, now),
    isAdmin,
  };
}

export function equalProof(expected, supplied) {
  if (!proofPattern.test(expected || '') || !proofPattern.test(supplied || '')) return false;
  let different = 0;
  for (let i = 0; i < expected.length; i++) different |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  return different === 0;
}

class PayloadTooLargeError extends Error {
  constructor() { super('Request too large.'); }
}

async function readJson(request, limitBytes = maxInputBytes) {
  const declaredLen = request.headers.get('Content-Length');
  if (declaredLen !== null && declaredLen.trim() !== '') {
    const parsedLen = Number(declaredLen);
    if (!Number.isFinite(parsedLen) || parsedLen < 0) throw new Error('Invalid request');
    if (parsedLen > limitBytes) throw new PayloadTooLargeError();
  }
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Missing request body');
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limitBytes) {
      await reader.cancel();
      throw new PayloadTooLargeError();
    }
    chunks.push(value);
  }
  if (size === 0) throw new Error('Missing request body');
  const input = new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
  const data = JSON.parse(input);
  if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error('Invalid request');
  return data;
}

function boundedInt(value, max) {
  return Number.isSafeInteger(value) && value >= 0 && value <= max;
}

function cleanActivityLabel(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().replace(/\s+/g, ' ').slice(0, 60);
}

function cleanMetricsSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const clampInt = (v, max) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
  };
  const clamp1Dec = (v, max) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(Math.max(0, Math.min(max, n)) * 10) / 10 : 0;
  };
  const cleanStr = (v, max) => String(v || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().replace(/\s+/g, ' ').slice(0, max);
  const dailyHours = Array.isArray(raw.dailyHours)
    ? raw.dailyHours.slice(-14).map((d) => ({
        d: /^\d{4}-\d{2}-\d{2}$/.test(String(d?.d || '')) ? String(d.d) : '',
        h: clamp1Dec(d?.h, 24),
      })).filter((d) => d.d)
    : [];
  const courses = Array.isArray(raw.courses)
    ? raw.courses.slice(0, 8).map((c) => ({
        code: cleanStr(c?.code, 20),
        title: cleanStr(c?.title, 44),
        done: clampInt(c?.done, 50_000),
        total: clampInt(c?.total, 50_000),
        acc: clampInt(c?.acc, 100),
        min: clampInt(c?.min, 600_000),
      })).filter((c) => c.code || c.title)
    : [];
  const snap = {
    streakDays: clampInt(raw.streakDays, 3650),
    upi: clampInt(raw.upi, 150),
    last7Upi: clampInt(raw.last7Upi, 150),
    last7Hours: clamp1Dec(raw.last7Hours, 168),
    last7Completed: clampInt(raw.last7Completed, 20_000),
    last7Accuracy: clampInt(raw.last7Accuracy, 100),
    beatAiRate: clampInt(raw.beatAiRate, 100),
    todayMinutes: clampInt(raw.todayMinutes, 1440),
    ...(Number.isFinite(Number(raw.deepPct)) ? { deepPct: clampInt(raw.deepPct, 100) } : {}),
    dailyHours,
    courses,
  };
  const serialized = JSON.stringify(snap);
  return serialized.length <= 4096 ? serialized : null;
}

function parseMetricsSnapshot(rawJson) {
  if (typeof rawJson !== 'string' || !rawJson) return null;
  try {
    const p = JSON.parse(rawJson);
    return p && typeof p === 'object' && !Array.isArray(p) ? p : null;
  } catch {
    return null;
  }
}

function cleanDuelSubject(rawDeck) {
  if (!rawDeck) return 'mixed';
  try {
    const parsed = JSON.parse(rawDeck);
    if (parsed && typeof parsed === 'object' && typeof parsed.subject === 'string') return parsed.subject;
  } catch {}
  return 'mixed';
}

async function buildMemberProfilePayload(db, row, now, viewerId = '') {
  const isOnline = Number(row.pres_expires_at || 0) > now
    && (row.pres_mode !== 'break' || Number(row.pres_break_ends_at || 0) > now);
  const liveMode = isOnline ? (row.pres_mode || 'working') : null;

  const [ratingRow, duelRowsRes, setsRes] = await Promise.all([
    db.prepare('SELECT rating, matches FROM duel_ratings WHERE profile = ?').bind(row.id).first(),
    db.prepare(`
      SELECT dr.code, dr.first_player, dr.second_player, dr.first_change,
        r.closed_at, r.deck,
        p1.nickname AS first_nick, p2.nickname AS second_nick,
        (SELECT COALESCE(SUM(a.correct), 0) FROM room_answers a WHERE a.code = dr.code AND a.profile = dr.first_player) AS first_score,
        (SELECT COALESCE(SUM(a.correct), 0) FROM room_answers a WHERE a.code = dr.code AND a.profile = dr.second_player) AS second_score
      FROM duel_results dr
      JOIN study_rooms r ON r.code = dr.code
      JOIN profiles p1 ON p1.id = dr.first_player
      JOIN profiles p2 ON p2.id = dr.second_player
      WHERE dr.first_player = ? OR dr.second_player = ?
      ORDER BY r.closed_at DESC
      LIMIT 60
    `).bind(row.id, row.id).all(),
    db.prepare(`
      SELECT id, title, card_count, created_at
      FROM study_sets
      WHERE owner = ?
      ORDER BY created_at DESC
      LIMIT 8
    `).bind(row.id).all(),
  ]);

  let wins = 0;
  let draws = 0;
  let losses = 0;
  let h2hMyWins = 0;
  let h2hTheirWins = 0;
  let h2hDraws = 0;
  const recentDuels = [];

  for (const d of (duelRowsRes.results || [])) {
    const isFirst = d.first_player === row.id;
    const myScore = Number(isFirst ? d.first_score : d.second_score) || 0;
    const oppScore = Number(isFirst ? d.second_score : d.first_score) || 0;
    const delta = isFirst ? Number(d.first_change || 0) : -Number(d.first_change || 0);
    const outcome = myScore > oppScore ? 'W' : myScore < oppScore ? 'L' : 'D';
    if (outcome === 'W') wins += 1;
    else if (outcome === 'L') losses += 1;
    else draws += 1;

    const oppId = isFirst ? d.second_player : d.first_player;
    if (viewerId && viewerId !== row.id && oppId === viewerId) {
      if (outcome === 'W') h2hTheirWins += 1;
      else if (outcome === 'L') h2hMyWins += 1;
      else h2hDraws += 1;
    }

    if (recentDuels.length < 6) {
      recentDuels.push({
        opponent: isFirst ? d.second_nick : d.first_nick,
        myScore,
        oppScore,
        delta,
        outcome,
        subject: cleanDuelSubject(d.deck),
        playedAt: Number(d.closed_at || 0),
      });
    }
  }

  const isSelf = Boolean(viewerId && viewerId === row.id);
  const metricsPublic = row.metrics_public !== 0;
  const showDetails = metricsPublic || isSelf;
  const liveActivity = isOnline && showDetails ? cleanActivityLabel(row.pres_activity || '') : '';
  const publicProfile = {
    nickname: row.nickname,
    avatar: row.avatar || '',
    bio: row.bio || '',
    school: row.school || '',
    major: row.major || '',
    completed: Number(row.completed || 0),
    attempts: Number(row.attempts || 0),
    accuracy: Number(row.accuracy || 0),
    study_minutes: Number(row.study_minutes || 0),
    break_minutes: Number(row.break_minutes || 0),
    break_count: Number(row.break_count || 0),
    last_break_at: Number(row.last_break_at || 0),
    last_active_at: Number(row.last_active_at || 0),
    mode: liveMode,
    activity: liveActivity,
    elapsed_seconds: isOnline ? Number(row.pres_elapsed_seconds || 0) : null,
    updated_at: isOnline ? Number(row.pres_updated_at || 0) : null,
    break_ends_at: isOnline ? Number(row.pres_break_ends_at || 0) : null,
    metricsPublic,
    metrics: showDetails ? parseMetricsSnapshot(row.metrics_json || '') : null,
    duel: {
      rating: Number(ratingRow?.rating || 1200),
      matches: Number(ratingRow?.matches || 0),
      wins,
      draws,
      losses,
      recent: recentDuels,
    },
    studySets: (setsRes.results || []).map((s) => ({
      id: viewerId ? s.id : '',
      title: s.title,
      cardCount: Number(s.card_count || 0),
      createdAt: Number(s.created_at || 0),
    })),
  };

  if (viewerId) {
    publicProfile.id = row.id;
    publicProfile.isMe = viewerId === row.id;
    if (viewerId !== row.id && (h2hMyWins + h2hTheirWins + h2hDraws) > 0) {
      publicProfile.headToHead = { myWins: h2hMyWins, theirWins: h2hTheirWins, draws: h2hDraws };
    }
  }
  return publicProfile;
}

async function resolveOptionalProfile(request, db, digestFn, tokPattern) {
  if (!db || typeof db.prepare !== 'function') return null;
  const rawAuth = request.headers.get('Authorization') || '';
  const token = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
  if (!tokPattern.test(token)) return null;
  try {
    const tokenHash = await digestFn(token);
    let row = await db.prepare('SELECT id, nickname FROM profiles WHERE token_hash = ?').bind(tokenHash).first();
    if (!row) {
      row = await db.prepare(`
        SELECT profiles.id, profiles.nickname
        FROM profile_sessions
        JOIN profiles ON profiles.id = profile_sessions.profile_id
        WHERE profile_sessions.token_hash = ?
      `).bind(tokenHash).first();
    }
    return row && row.id ? { id: row.id, nickname: row.nickname || '' } : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env, ctx) {
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...BASE_SECURITY_HEADERS,
      'Vary': 'Origin',
    };
    const reply = (data, status = 200) => Response.json(data, { status, headers });
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return reply({ error: 'Invalid request URL.' }, 400);
    }
    const path = url.pathname;
    const rawOrigin = request.headers.get('Origin');
    const normalizedWebOrigin = normalizeOrigin(rawOrigin);
    const allowedWebOrigins = new Set(
      [normalizeOrigin(env?.WEB_ORIGIN), normalizeOrigin(env?.WEB_ADDITIONAL_ORIGIN)].filter(Boolean)
    );
    const desktopLoopbackOrigins = new Set(['http://127.0.0.1:8765', 'http://localhost:8765']);
    const isAllowedWeb = Boolean(normalizedWebOrigin && rawOrigin === normalizedWebOrigin && allowedWebOrigins.has(normalizedWebOrigin));
    const isAllowedDesktop = Boolean(
      normalizedWebOrigin && rawOrigin === normalizedWebOrigin && desktopLoopbackOrigins.has(normalizedWebOrigin)
    );
    const isAllowedExt = Boolean(
      extensionAllowedPaths.has(path) && (
        allowedExtensionOrigin(rawOrigin, env) ||
        (!rawOrigin && request.headers.get('X-Study-OS-Client') === 'extension')
      )
    );
    const isAllowedCompanionApi = Boolean(
      !rawOrigin && request.method === 'GET' && (path === '/pad/context' || path === '/pad/session/mine')
    );
    if (isAllowedWeb || isAllowedDesktop) {
      headers['Access-Control-Allow-Origin'] = normalizedWebOrigin;
    } else if (isAllowedExt && rawOrigin) {
      headers['Access-Control-Allow-Origin'] = rawOrigin;
    }
    if (!isAllowedWeb && !isAllowedDesktop && !isAllowedExt && !isAllowedCompanionApi) return reply({ error: 'Origin not allowed.' }, 403);
    if (!ALLOWED_METHODS.has(request.method)) {
      return reply({ error: 'Method not allowed.' }, 405);
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: {
        ...headers,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Study-OS-Client, X-Pad-Key',
        'Access-Control-Max-Age': '3600',
      } });
    }

    try {
      return await (async () => {
    const db = env.DB;
    if (path === '/pad/ws') {
      if (request.method !== 'GET') return reply({ error: 'Method not allowed.' }, 405);
      const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
      const ticket = String(url.searchParams.get('ticket') || '').trim();
      if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code) || !/^[0-9a-f]{32,64}$/.test(ticket)) {
        return reply({ error: 'Invalid room code or ticket.' }, 400);
      }
      if (!env.PAD_ROOMS) {
        return reply({ error: 'Real-time Pad rooms are not enabled on this deployment.' }, 501);
      }
      const upgrade = (request.headers.get('Upgrade') || '').toLowerCase();
      if (upgrade !== 'websocket') {
        return reply({ error: 'WebSocket upgrade required.' }, 426);
      }
      const stub = env.PAD_ROOMS.get(env.PAD_ROOMS.idFromName(code));
      return stub.fetch(request);
    }
    let data = {};
    if (request.method === 'POST') {
      const limit = path === '/t'
        ? 4_096
        : (path === '/journal/transcribe' || path === '/exam-grader/grade')
          ? 4_800_000
          : path === '/journal'
            ? 96_000
            : (path === '/schedule/timeedit-push' || path === '/ai/tutor' || path === '/chat/upload')
              ? maxIcsBytes
              : path === '/feedback'
                ? maxFeedbackBytes
                : path === '/sync' ? SYNC_REQUEST_BYTES
                : (path === '/courses/sync' || path === '/materials/chunk' || path === '/pad/push' || path === '/reference-sheets/generate' || path === '/contributions/submit' || path === '/admin/reference-sheets' || path === '/admin/contributions') ? maxSyncBytes : maxInputBytes;
      try { data = await readJson(request, limit); }
      catch (err) {
        if (err instanceof PayloadTooLargeError) return reply({ error: 'Request too large.' }, 413);
        return reply({ error: 'Invalid request.' }, 400);
      }
    }
    if (path === '/t') {
      if (!isAllowedWeb) return reply({ error: 'Origin not allowed.' }, 403);
      return handleTelemetry({ request, db, env, now: Date.now(), data, headers });
    }
    const humanError = await checkHuman(request, env, path, data, reply);
    if (humanError) return humanError;
    if (path.startsWith('/pad/')) {
      const profile = await resolveOptionalProfile(request, db, digest, tokenPattern);
      return handlePadRelay({ path, request, db, env, profile, now: Date.now(), data, digest, equalProof, reply });
    }
    if (path === '/courses' && request.method === 'GET') return handleCourses({ path, request, url, db, reply });
    if ((path === '/reference-sheets' || path.startsWith('/reference-sheets/') || path === '/contributions/approved') && request.method === 'GET') {
      return handlePublicReferenceSheets({ path, request, db, reply });
    }
    if (path === '/exam-recall') {
      if (!isAllowedWeb && !isAllowedDesktop) return reply({ error: 'Origin not allowed.' }, 403);
      return handlePublicExamRecall({ request, url, db, now: Date.now(), data, headers, digest, tokenPattern, reply });
    }
    if (path === '/grades/course' || path === '/grades/summary' || path === '/grades/report') {
      if (!isAllowedWeb && !isAllowedDesktop) return reply({ error: 'Origin not allowed.' }, 403);
      return handlePublicGrades({ path, request, url, db, env, now: Date.now(), data, headers, digest, tokenPattern, reply });
    }
    if (path === '/books/prices') {
      if (!isAllowedWeb && !isAllowedDesktop) return reply({ error: 'Origin not allowed.' }, 403);
      return handlePublicBooks({ request, url, env, reply, ctx });
    }
    if (path === '/books/pensum') {
      if (!isAllowedWeb && !isAllowedDesktop) return reply({ error: 'Origin not allowed.' }, 403);
      return handlePublicPensum({ request, url, env, reply, ctx });
    }
    if (path === '/lovdata/laws' || path === '/lovdata/section') {
      if (!isAllowedWeb && !isAllowedDesktop) return reply({ error: 'Origin not allowed.' }, 403);
      return handlePublicLovdata(request, env, ctx, reply);
    }
    if (path === '/courses/exam-format') {
      if (!isAllowedWeb && !isAllowedDesktop) return reply({ error: 'Origin not allowed.' }, 403);
      return handlePublicExamFormat(request, env, ctx, reply);
    }

    if (path === '/leaderboard/public' && request.method === 'GET') {
      const offset = Number(url.searchParams.get('offset') || 0);
      if (!boundedInt(offset, 1000)) return reply({ error: 'Invalid leaderboard page.' }, 400);
      const nowPublic = Date.now();
      const [ranks, summary] = await Promise.all([
        db.prepare(`
          SELECT profiles.nickname, profiles.avatar, profiles.bio, profiles.school, profiles.major,
            profiles.study_minutes, profiles.break_minutes, profiles.break_count, profiles.last_break_at,
            profiles.completed, profiles.attempts, profiles.accuracy,
            COALESCE(dr.rating, 1200) AS duel_rating,
            COALESCE(dr.matches, 0) AS duel_matches,
            CASE WHEN presence.expires_at > ? AND (presence.mode <> 'break' OR presence.break_ends_at > ?)
              THEN presence.mode ELSE NULL END AS mode,
            CASE WHEN presence.expires_at > ? AND (presence.mode <> 'break' OR presence.break_ends_at > ?)
              AND COALESCE(profiles.metrics_public, 1) <> 0
              THEN COALESCE(presence.activity, '') ELSE '' END AS activity,
            CASE WHEN presence.expires_at > ? AND (presence.mode <> 'break' OR presence.break_ends_at > ?)
              THEN presence.elapsed_seconds ELSE NULL END AS elapsed_seconds,
            CASE WHEN presence.expires_at > ? AND (presence.mode <> 'break' OR presence.break_ends_at > ?)
              THEN presence.updated_at ELSE NULL END AS updated_at,
            CASE WHEN presence.expires_at > ? AND (presence.mode <> 'break' OR presence.break_ends_at > ?)
              THEN presence.break_ends_at ELSE NULL END AS break_ends_at,
            MAX(
              COALESCE(presence.updated_at, 0),
              COALESCE(profiles.last_break_at, 0),
              COALESCE((SELECT MAX(ps.last_used_at) FROM profile_sessions ps WHERE ps.profile_id = profiles.id), 0)
            ) AS last_active_at
          FROM profiles
          LEFT JOIN presence ON presence.profile = profiles.id
          LEFT JOIN duel_ratings dr ON dr.profile = profiles.id
          ORDER BY profiles.completed DESC, profiles.study_minutes DESC, profiles.nickname LIMIT 51 OFFSET ?
        `).bind(
          nowPublic, nowPublic,
          nowPublic, nowPublic,
          nowPublic, nowPublic,
          nowPublic, nowPublic,
          nowPublic, nowPublic,
          offset
        ).all(),
        db.prepare(`
          SELECT COUNT(*) AS total,
            SUM(CASE WHEN presence.expires_at > ? AND presence.mode IN ('working', 'break')
              AND (presence.mode <> 'break' OR presence.break_ends_at > ?) THEN 1 ELSE 0 END) AS active
          FROM profiles LEFT JOIN presence ON presence.profile = profiles.id
        `).bind(nowPublic, nowPublic).first(),
      ]);
      return Response.json(
        {
          ranks: (ranks.results || []).slice(0, 50),
          hasMoreRanks: (ranks.results || []).length > 50,
          totalMembers: Number(summary?.total || 0),
          activeNow: Number(summary?.active || 0),
          now: nowPublic,
        },
        { status: 200, headers: { ...headers, 'Cache-Control': 'public, max-age=15' } }
      );
    }

    if (path === '/public/pulse' && request.method === 'GET') {
      const nowPublic = Date.now();
      const start14d = osloDayOffset(13, nowPublic);
      const start7d = osloDayOffset(6, nowPublic);
      const [agg, subjRows, dailyRows] = await Promise.all([
        db.prepare(`
          SELECT COUNT(*) AS totalMembers,
            COALESCE(SUM(profiles.study_minutes), 0) AS totalStudyMinutes,
            COALESCE(SUM(profiles.completed), 0) AS totalCompleted,
            SUM(CASE WHEN presence.expires_at > ? AND presence.mode IN ('working', 'break')
              AND (presence.mode <> 'break' OR presence.break_ends_at > ?) THEN 1 ELSE 0 END) AS activeNow,
            SUM(CASE WHEN presence.expires_at > ? AND presence.mode = 'working' THEN 1 ELSE 0 END) AS workingNow
          FROM profiles LEFT JOIN presence ON presence.profile = profiles.id
        `).bind(nowPublic, nowPublic, nowPublic).first(),
        db.prepare(`
          SELECT TRIM(presence.activity) AS activity, COUNT(*) AS cnt
          FROM presence
          INNER JOIN profiles ON profiles.id = presence.profile
          WHERE presence.expires_at > ? AND presence.mode = 'working'
            AND COALESCE(profiles.metrics_public, 1) <> 0
            AND TRIM(COALESCE(presence.activity, '')) <> ''
          GROUP BY TRIM(presence.activity)
          ORDER BY cnt DESC
          LIMIT 4
        `).bind(nowPublic).all().catch(() => ({ results: [] })),
        db.prepare(`
          SELECT day_oslo AS day,
            COUNT(*) AS visitors,
            SUM(COALESCE(has_signup, 0)) AS signups
          FROM web_daily_visitors
          WHERE day_oslo >= ?
          GROUP BY day_oslo
          ORDER BY day_oslo ASC
        `).bind(start14d).all().catch(() => ({ results: [] })),
      ]);
      const dailyMap = new Map();
      for (const r of (dailyRows?.results || [])) {
        if (r?.day) dailyMap.set(String(r.day), { visitors: Number(r.visitors || 0), signups: Number(r.signups || 0) });
      }
      const daily14 = [];
      let signedUp7d = 0;
      let signedUp14d = 0;
      let visitors7d = 0;
      for (let i = 13; i >= 0; i--) {
        const d = osloDayOffset(i, nowPublic);
        const entry = dailyMap.get(d) || { visitors: 0, signups: 0 };
        daily14.push({ day: d, visitors: entry.visitors, signups: entry.signups });
        signedUp14d += entry.signups;
        if (d >= start7d) {
          signedUp7d += entry.signups;
          visitors7d += entry.visitors;
        }
      }
      const activeSubjects = (subjRows?.results || [])
        .map((r) => String(r?.activity || '').slice(0, 48).trim())
        .filter(Boolean);
      return Response.json(
        {
          totalMembers: Number(agg?.totalMembers || 0),
          activeNow: Number(agg?.activeNow || 0),
          workingNow: Number(agg?.workingNow || 0),
          totalStudyMinutes: Number(agg?.totalStudyMinutes || 0),
          totalCompleted: Number(agg?.totalCompleted || 0),
          signedUp7d,
          signedUp14d,
          visitors7d,
          activeSubjects,
          daily14,
          now: nowPublic,
        },
        { status: 200, headers: { ...headers, 'Cache-Control': 'public, max-age=30' } }
      );
    }

    if (path === '/member/public' && request.method === 'GET') {
      const nick = String(url.searchParams.get('nickname') || '').trim().normalize('NFC');
      if (!nick || nick.length > 24) return reply({ error: 'Invalid nickname.' }, 400);
      const nowPublic = Date.now();
      const row = await db.prepare(`
        SELECT profiles.id, profiles.nickname, profiles.avatar, profiles.bio, profiles.school, profiles.major,
          profiles.study_minutes, profiles.break_minutes, profiles.break_count, profiles.last_break_at,
          profiles.completed, profiles.attempts, profiles.accuracy,
          profiles.metrics_public, profiles.metrics_json,
          presence.mode AS pres_mode, presence.activity AS pres_activity, presence.elapsed_seconds AS pres_elapsed_seconds,
          presence.updated_at AS pres_updated_at, presence.expires_at AS pres_expires_at,
          presence.break_ends_at AS pres_break_ends_at,
          MAX(
            COALESCE(presence.updated_at, 0),
            COALESCE(profiles.last_break_at, 0),
            COALESCE((SELECT MAX(ps.last_used_at) FROM profile_sessions ps WHERE ps.profile_id = profiles.id), 0)
          ) AS last_active_at
        FROM profiles
        LEFT JOIN presence ON presence.profile = profiles.id
        WHERE profiles.nickname = ?
        LIMIT 1
      `).bind(nick).first();
      if (!row) return reply({ error: 'Member not found.' }, 404);
      const member = await buildMemberProfilePayload(db, row, nowPublic, '');
      return Response.json(
        { member, now: nowPublic },
        { status: 200, headers: { ...headers, 'Cache-Control': 'public, max-age=15' } }
      );
    }

    if (publicAuthPaths.has(path)) {
      return handlePublicAuth({
        request, path, db, env, now: Date.now(), data, reply, digest, hex,
        verifyJoinProof, consumeInviteUse, grantArchivePass, getJoinSettings, equalProof, nicknamePattern,
      });
    }

    if (path === '/join' && request.method === 'POST') {
      const nowJoin = Date.now();
      const check = await verifyJoinProof(db, env, data.proof, nowJoin, equalProof, false, data.proofUpper || '');
      if (!check.ok) return reply({ error: check.error }, 403);
      const nickname = typeof data.nickname === 'string' ? data.nickname.trim().normalize('NFC') : '';
      if (!nicknamePattern.test(nickname)) {
        return reply({ error: 'Choose a nickname of 2–24 letters, numbers or spaces.' }, 400);
      }
      const secondaryLanguage = cleanSecondaryLanguage(data.secondaryLanguage);
      const school = cleanSchoolName(data.school || '');
      const major = cleanMajorName(data.major || '');
      const canvasOrigin = cleanProfileCanvasOrigin(data.canvasOrigin || '');
      const newsletterOptIn = Boolean(data.newsletterOptIn) ? 1 : 0;
      const contactEmail = newsletterOptIn ? cleanContactEmail(data.contactEmail || '') : '';
      const newsletterOptInAt = newsletterOptIn ? nowJoin : 0;
      const tosAcceptedAt = data.tosAccepted === false ? 0 : nowJoin;
      const id = crypto.randomUUID();
      const token = 'soc1_' + hex(crypto.getRandomValues(new Uint8Array(32)));
      const result = await db.prepare(`
        INSERT OR IGNORE INTO profiles(id, token_hash, nickname, secondary_language, school, major, canvas_origin, newsletter_opt_in, newsletter_opt_in_at, contact_email, tos_accepted_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(id, await digest(token), nickname, secondaryLanguage, school, major, canvasOrigin, newsletterOptIn, newsletterOptInAt, contactEmail, tosAcceptedAt).run();
      if (!result.meta.changes) return reply({ error: 'That nickname is taken.' }, 409);
      if (check.inviteId && !await consumeInviteUse(db, check.inviteId, nowJoin)) {
        await db.prepare('DELETE FROM profiles WHERE id = ?').bind(id).run();
        return reply({ error: 'That access code is no longer available.' }, 403);
      }
      if (check.inviteId) {
        await grantArchivePass(db, id, check.inviteId, nowJoin);
      }
      const signupTrack = recordServerSignup({
        db, profileId: id, method: check.inviteId ? 'invite_code' : 'open_join',
        client: data.client || 'web', now: nowJoin,
      });
      if (ctx?.waitUntil) ctx.waitUntil(signupTrack);
      else signupTrack.catch(() => {});
      return reply({ token }, 201);
    }

    const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (!tokenPattern.test(token)) return reply({ error: 'Enter your profile key.' }, 401);
    const tokenHash = await digest(token);
    const now = Date.now();
    let me = await db.prepare(`
      SELECT profiles.id, profiles.token_hash AS primary_token_hash, nickname, avatar, bio, nickname_changed_at,
        secondary_language, school, major, canvas_origin, newsletter_opt_in, newsletter_opt_in_at, contact_email, tos_accepted_at,
        metrics_public, study_minutes, break_minutes, break_count, last_break_at,
        completed, attempts, accuracy, break_ends_at, expires_at,
        presence.mode AS pres_mode, presence.in_exercise AS pres_in_exercise
      FROM profiles LEFT JOIN presence ON presence.profile = profiles.id WHERE token_hash = ?
    `).bind(tokenHash).first();
    if (!me) {
      me = await db.prepare(`
        SELECT profiles.id, profiles.token_hash AS primary_token_hash, nickname, avatar, bio, nickname_changed_at,
          secondary_language, school, major, canvas_origin, newsletter_opt_in, newsletter_opt_in_at, contact_email, tos_accepted_at,
          metrics_public, study_minutes, break_minutes, break_count, last_break_at,
          completed, attempts, accuracy, break_ends_at, expires_at,
          presence.mode AS pres_mode, presence.in_exercise AS pres_in_exercise,
          profile_sessions.created_at AS session_created_at,
          profile_sessions.last_used_at AS session_last_used_at
        FROM profile_sessions
        JOIN profiles ON profiles.id = profile_sessions.profile_id
        LEFT JOIN presence ON presence.profile = profiles.id
        WHERE profile_sessions.token_hash = ?
      `).bind(tokenHash).first();
      if (me && now - Number(me.session_last_used_at || 0) > 300_000) {
        await db.prepare('UPDATE profile_sessions SET last_used_at = ? WHERE token_hash = ?')
          .bind(now, tokenHash).run();
      }
    }
    if (!me) return reply({ error: 'That profile key is invalid.' }, 401);
    if (path === '/schedule/timeedit' && request.method === 'POST') return readTimeEdit(data, reply);
    if (path === '/schedule/timeedit-push' && request.method === 'POST') return pushTimeEditFeed(db, me.id, data, now, reply);
    if (path === '/schedule/timeedit-feed' && request.method === 'GET') return getTimeEditFeed(db, me.id, reply);
    const isAdmin = isAdminMember(env, me, tokenHash);
    if (path === '/courses/sync' || path === '/courses/propose' || path === '/courses/blueprint' || path === '/admin/courses') {
      return handleCourses({ path, request, url, db, data, me, isAdmin, now, reply });
    }
    if (path === '/auth/redeem-code' && request.method === 'POST') {
      const check = await verifyInviteCodeOnly(db, data.proof, data.proofUpper || '', now);
      if (!check.ok) return reply({ error: check.error }, 403);
      const prevPass = await db.prepare('SELECT invite_id FROM archive_passes WHERE profile_id = ?')
        .bind(me.id).first().catch(() => null);
      if (!prevPass || prevPass.invite_id !== check.inviteId) {
        if (!await consumeInviteUse(db, check.inviteId, now)) {
          return reply({ error: 'That access code has reached its usage limit.' }, 403);
        }
      }
      await grantArchivePass(db, me.id, check.inviteId, now);
      const archiveMemberKey = await getActiveArchiveMemberKey(db, env, me.id, isAdmin, now);
      return reply({
        ok: true,
        archiveUnlocked: Boolean(archiveMemberKey),
        archiveMemberKey,
      });
    }
    if (path.startsWith('/auth/')) {
      return handleAuthedAuth({ request, path, db, env, me, tokenHash, now, data, reply, digest });
    }
    if (path === '/sync') {
      return handleSync({ request, db, ctx, me, now, data, reply });
    }
    if (path === '/ai/tts' || path === '/ai/tts-models') {
      const corsHeaders = headers['Access-Control-Allow-Origin']
        ? { ...BASE_SECURITY_HEADERS, 'Access-Control-Allow-Origin': headers['Access-Control-Allow-Origin'], Vary: 'Origin' }
        : { ...BASE_SECURITY_HEADERS, Vary: 'Origin' };
      return handleTts({ request, path, env, ctx, me, isAdmin, now, data, reply, corsHeaders });
    }
    if (path.startsWith('/ai/')) {
      const corsHeaders = headers['Access-Control-Allow-Origin']
        ? { ...BASE_SECURITY_HEADERS, 'Access-Control-Allow-Origin': headers['Access-Control-Allow-Origin'], Vary: 'Origin' }
        : { ...BASE_SECURITY_HEADERS, Vary: 'Origin' };
      return handleAi({ request, path, db, env, ctx, me, isAdmin, now, data, reply, corsHeaders });
    }
    if (path === '/exam-grader/grade' || path === '/exam-grader/flag' || path === '/admin/exam-grader/verify' || path === '/admin/exam-grader/stats') {
      return handleReceiptGrader({ request, path, db, env, ctx, me, isAdmin, now, data, reply });
    }
    if (path === '/feedback' || path === '/admin/feedback') {
      return handleFeedback({ request, path, db, me, isAdmin, now, data, reply });
    }
    if (path === '/admin/exam-recall') {
      return handleAdminExamRecall({ request, db, isAdmin, data, reply });
    }
    if (path === '/reference-sheets/generate' || path === '/contributions/submit' || path === '/admin/reference-sheets' || path === '/admin/contributions') {
      return handleAuthedReferenceSheets({ path, request, db, env, me, isAdmin, now, data, digest, reply });
    }
    if (path === '/materials' || path.startsWith('/materials/')) {
      const corsHeaders = headers['Access-Control-Allow-Origin']
        ? { ...BASE_SECURITY_HEADERS, 'Access-Control-Allow-Origin': headers['Access-Control-Allow-Origin'], Vary: 'Origin' }
        : { ...BASE_SECURITY_HEADERS, Vary: 'Origin' };
      return handleMaterials({ request, url, path, db, me, now, data, reply, corsHeaders });
    }
    if (path === '/journal' || path === '/journal/transcribe') {
      return handleJournal({ request, path, db, env, me, isAdmin, now, data, reply });
    }
    if (path === '/admin/agent-note' && request.method === 'POST') {
      if (!isAdmin) return reply({ error: 'Admin access required.' }, 403);
      await ensureAgentNotesTable(db);
      const rawProfileId = String(data?.profileId || '').trim();
      const rawNick = String(data?.nickname || '').trim();
      let targetProfileId = me.id;
      if (rawProfileId && idPattern.test(rawProfileId)) {
        targetProfileId = rawProfileId;
      } else if (rawNick) {
        const found = await db.prepare('SELECT id FROM profiles WHERE lower(nickname) = lower(?) LIMIT 1').bind(rawNick).first();
        if (!found) return reply({ error: 'Target member not found.' }, 404);
        targetProfileId = found.id;
      }
      const title = String(data?.title || '').trim().replace(/\s+/g, ' ').slice(0, 140);
      const body = String(data?.body || '').trim().slice(0, 3200);
      const sender = String(data?.sender || 'Gemini').trim().slice(0, 40) || 'Gemini';
      const category = ['tip', 'update', 'answer', 'note'].includes(String(data?.category || '').trim())
        ? String(data.category).trim()
        : 'note';
      if (!title || !body) return reply({ error: 'Title and body are required.' }, 400);
      const id = crypto.randomUUID();
      await db.prepare(`
        INSERT INTO agent_notes(id, profile_id, sender, title, body, category, read_at, created_at)
        VALUES(?, ?, ?, ?, ?, ?, 0, ?)
      `).bind(id, targetProfileId, sender, title, body, category, now).run();
      return reply({ ok: true, id, targetProfileId }, 201);
    }
    if (path === '/admin/nudge' && request.method === 'POST') {
      if (!isAdmin) return reply({ error: 'Admin access required.' }, 403);
      const rawProfileId = String(data?.profileId || '').trim();
      const rawNick = String(data?.nickname || '').trim();
      let target = null;
      if (rawProfileId && idPattern.test(rawProfileId)) {
        target = await db.prepare('SELECT id, nickname FROM profiles WHERE id = ? LIMIT 1').bind(rawProfileId).first();
      } else if (rawNick) {
        target = await db.prepare('SELECT id, nickname FROM profiles WHERE lower(nickname) = lower(?) LIMIT 1').bind(rawNick).first();
      }
      if (!target) return reply({ error: 'Target classmate not found.' }, 404);
      const title = String(data?.title || '').trim().replace(/\s+/g, ' ').slice(0, 140);
      const message = String(data?.message || '').trim().slice(0, 1200);
      const emoji = String(data?.emoji || '👀').trim().slice(0, 12) || '👀';
      const fromLabel = String(data?.fromLabel || me.nickname || 'Admin').trim().slice(0, 40);
      const buttonLabel = String(data?.buttonLabel || 'Got it!').trim().slice(0, 48) || 'Got it!';
      const imageUrl = sanitizeNudgeImageUrl(data?.imageUrl || '');
      const expiresHours = Math.max(1, Math.min(336, Number(data?.expiresHours || 72) || 72));
      if (!title || !message) return reply({ error: 'Title and message are required.' }, 400);
      const id = `nudge:${crypto.randomUUID().slice(0, 12)}`;
      const payload = {
        kind: 'nudge',
        emoji,
        headline: title,
        message,
        fromLabel,
        buttonLabel,
        ...(imageUrl ? { imageUrl } : {}),
      };
      await db.prepare(`
        INSERT INTO exam_briefings(id, profile_id, course_id, exam_code, title, briefing_json, created_at, dismissed_at, expires_at)
        VALUES(?, ?, 'community', 'NUDGE', ?, ?, ?, 0, ?)
      `).bind(id, target.id, title, JSON.stringify(payload), now, now + expiresHours * 3_600_000).run();
      return reply({ ok: true, id, targetProfileId: target.id, targetNickname: target.nickname }, 201);
    }
    if (path === '/admin/lineage' || path.startsWith('/admin/lineage/') || path === '/admin/course-intake') {
      return handleAdminLineage({ path, request, url, db, isAdmin, data, now, reply });
    }
    if (path === '/admin/chat/moderation' || path === '/admin/chat/moderate') {
      return handleAnonChat({ path, request, url, db, env, me, isAdmin, now, data, canChat: true, reply });
    }
    if (path.startsWith('/admin/')) {
      return handleAdmin({ request, url, db, env, me, isAdmin, now, data, reply, digest, nicknamePattern });
    }
    if (path.startsWith('/chat/')) {
      const canChatNow = await canUseSocialNow(db, me, now);
      return handleAnonChat({ path, request, url, db, env, me, isAdmin, now, data, canChat: canChatNow, reply });
    }
    if (path === '/duels' || path.startsWith('/duels/')) {
      return handleDuels({ request, url, db, me, now, data, reply });
    }
    if (path === '/member' && request.method === 'GET') {
      const targetId = String(url.searchParams.get('id') || '').trim();
      const targetNick = String(url.searchParams.get('nickname') || '').trim().normalize('NFC');
      if (!targetId && !targetNick) return reply({ error: 'Specify a member.' }, 400);
      if (targetId && !idPattern.test(targetId)) return reply({ error: 'Invalid member ID.' }, 400);
      if (targetNick && targetNick.length > 24) return reply({ error: 'Invalid nickname.' }, 400);
      const row = targetId
        ? await db.prepare(`
            SELECT profiles.id, profiles.nickname, profiles.avatar, profiles.bio, profiles.school, profiles.major,
              profiles.study_minutes, profiles.break_minutes, profiles.break_count, profiles.last_break_at,
              profiles.completed, profiles.attempts, profiles.accuracy,
              profiles.metrics_public, profiles.metrics_json,
              presence.mode AS pres_mode, presence.activity AS pres_activity, presence.elapsed_seconds AS pres_elapsed_seconds,
              presence.updated_at AS pres_updated_at, presence.expires_at AS pres_expires_at,
              presence.break_ends_at AS pres_break_ends_at,
              MAX(
                COALESCE(presence.updated_at, 0),
                COALESCE(profiles.last_break_at, 0),
                COALESCE((SELECT MAX(ps.last_used_at) FROM profile_sessions ps WHERE ps.profile_id = profiles.id), 0)
              ) AS last_active_at
            FROM profiles
            LEFT JOIN presence ON presence.profile = profiles.id
            WHERE profiles.id = ?
            LIMIT 1
          `).bind(targetId).first()
        : await db.prepare(`
            SELECT profiles.id, profiles.nickname, profiles.avatar, profiles.bio, profiles.school, profiles.major,
              profiles.study_minutes, profiles.break_minutes, profiles.break_count, profiles.last_break_at,
              profiles.completed, profiles.attempts, profiles.accuracy,
              profiles.metrics_public, profiles.metrics_json,
              presence.mode AS pres_mode, presence.activity AS pres_activity, presence.elapsed_seconds AS pres_elapsed_seconds,
              presence.updated_at AS pres_updated_at, presence.expires_at AS pres_expires_at,
              presence.break_ends_at AS pres_break_ends_at,
              MAX(
                COALESCE(presence.updated_at, 0),
                COALESCE(profiles.last_break_at, 0),
                COALESCE((SELECT MAX(ps.last_used_at) FROM profile_sessions ps WHERE ps.profile_id = profiles.id), 0)
              ) AS last_active_at
            FROM profiles
            LEFT JOIN presence ON presence.profile = profiles.id
            WHERE profiles.nickname = ?
            LIMIT 1
          `).bind(targetNick).first();
      if (!row) return reply({ error: 'Member not found.' }, 404);
      if (row.id !== me.id) {
        const isBlocked = await db.prepare(
          'SELECT 1 FROM blocks WHERE (owner = ? AND blocked = ?) OR (owner = ? AND blocked = ?) LIMIT 1'
        ).bind(me.id, row.id, row.id, me.id).first();
        if (isBlocked) return reply({ error: 'Member not found.' }, 404);
      }
      const member = await buildMemberProfilePayload(db, row, now, me.id);
      return reply({ member, now });
    }
    if (path === '/inbox' && request.method === 'GET') {
      const canChat = await canUseSocialNow(db, me, now);
      // Lazily expire overdue duel invites only when at least one overdue row exists (avoids D1 writes on read polls)
      const hasOverdueInvite = await db.prepare(`
        SELECT 1 AS hit FROM duel_invites
        WHERE status IN ('pending', 'accepted') AND expires_at <= ?
          AND (challenger = ? OR target = ?)
        LIMIT 1
      `).bind(now, me.id, me.id).first();
      if (hasOverdueInvite) {
        await db.prepare(`
          UPDATE duel_invites SET status = 'expired', updated_at = ?
          WHERE status IN ('pending', 'accepted') AND expires_at <= ?
            AND (challenger = ? OR target = ?)
        `).bind(now, now, me.id, me.id).run();
      }

      const msgQuery = canChat
        ? db.prepare(`
            SELECT m.id, m.sender, m.recipient, a.nickname AS senderName, a.avatar AS senderAvatar,
              b.nickname AS recipientName, b.avatar AS recipientAvatar,
              m.message, m.created_at AS createdAt
            FROM messages m JOIN profiles a ON a.id = m.sender JOIN profiles b ON b.id = m.recipient
            WHERE (m.sender = ? OR m.recipient = ?)
              AND NOT EXISTS (SELECT 1 FROM blocks WHERE (owner = ? AND blocked IN (m.sender, m.recipient))
                OR (blocked = ? AND owner IN (m.sender, m.recipient)))
            ORDER BY m.created_at DESC LIMIT 150
          `).bind(me.id, me.id, me.id, me.id).all()
        : db.prepare(`
            SELECT m.id, m.sender, m.recipient, a.nickname AS senderName, a.avatar AS senderAvatar,
              b.nickname AS recipientName, b.avatar AS recipientAvatar,
              m.message, m.created_at AS createdAt
            FROM messages m JOIN profiles a ON a.id = m.sender JOIN profiles b ON b.id = m.recipient
            WHERE (m.sender = ? OR m.recipient = ?)
              AND (m.message LIKE '%?play=%' OR m.message LIKE '%&play=%' OR m.message LIKE '%join_room=%')
              AND NOT EXISTS (SELECT 1 FROM blocks WHERE (owner = ? AND blocked IN (m.sender, m.recipient))
                OR (blocked = ? AND owner IN (m.sender, m.recipient)))
            ORDER BY m.created_at DESC LIMIT 60
          `).bind(me.id, me.id, me.id, me.id).all();

      const [contactsRes, msgsRes, duelsRes, chatRes] = await Promise.all([
        db.prepare(`
          SELECT p.id, p.nickname, p.avatar, p.school, p.major,
            CASE WHEN pr.expires_at > ? AND (pr.mode <> 'break' OR pr.break_ends_at > ?)
              THEN pr.mode ELSE NULL END AS mode,
            CASE WHEN pr.expires_at > ? AND (pr.mode <> 'break' OR pr.break_ends_at > ?)
              AND COALESCE(p.metrics_public, 1) <> 0
              THEN COALESCE(pr.activity, '') ELSE '' END AS activity,
            CASE WHEN pr.expires_at > ? AND pr.mode = 'break' AND pr.break_ends_at > ?
              THEN pr.break_ends_at ELSE 0 END AS break_ends_at,
            MAX(
              COALESCE(pr.updated_at, 0),
              COALESCE(p.last_break_at, 0),
              COALESCE((SELECT MAX(ps.last_used_at) FROM profile_sessions ps WHERE ps.profile_id = p.id), 0)
            ) AS last_active_at
          FROM profiles p
          LEFT JOIN presence pr ON pr.profile = p.id
          WHERE p.id <> ?
            AND NOT EXISTS (SELECT 1 FROM blocks WHERE (owner = ? AND blocked = p.id)
              OR (blocked = ? AND owner = p.id))
          ORDER BY
            CASE WHEN pr.expires_at > ? AND pr.mode IN ('working', 'break') THEN 0 ELSE 1 END,
            last_active_at DESC,
            p.nickname ASC
          LIMIT 120
        `).bind(now, now, now, now, now, now, me.id, me.id, me.id, now).all(),
        msgQuery,
        db.prepare(`
          SELECT d.id, d.challenger, d.target, d.subject, d.note, d.status, d.room_code AS roomCode,
            d.created_at AS createdAt, d.updated_at AS updatedAt, d.expires_at AS expiresAt,
            c.nickname AS challengerName, c.avatar AS challengerAvatar,
            t.nickname AS targetName, t.avatar AS targetAvatar,
            sr.deck AS roomDeck, sr.closed_at AS roomClosedAt,
            dr.first_player AS firstPlayer, dr.first_change AS firstChange,
            (SELECT COALESCE(SUM(ra.correct), 0) FROM room_answers ra WHERE ra.code = d.room_code AND ra.profile = d.challenger) AS challengerScore,
            (SELECT COALESCE(SUM(ra.correct), 0) FROM room_answers ra WHERE ra.code = d.room_code AND ra.profile = d.target) AS targetScore
          FROM duel_invites d
          JOIN profiles c ON c.id = d.challenger
          JOIN profiles t ON t.id = d.target
          LEFT JOIN study_rooms sr ON sr.code = d.room_code
          LEFT JOIN duel_results dr ON dr.code = d.room_code
          WHERE (d.challenger = ? OR d.target = ?)
            AND NOT EXISTS (SELECT 1 FROM blocks WHERE (owner = ? AND blocked IN (d.challenger, d.target))
              OR (blocked = ? AND owner IN (d.challenger, d.target)))
          ORDER BY d.updated_at DESC
          LIMIT 60
        `).bind(me.id, me.id, me.id, me.id).all(),
        canChat
          ? fetchEnrichedGlobalChat(db, me, now, isAdmin).then((results) => ({ results })).catch(() => ({ results: [] }))
          : Promise.resolve({ results: [] }),
      ]);

      const anonSalt = String(env?.JOIN_PROOF || env?.ADMIN_TOKEN_HASH || 'studyos-anon-salt').slice(0, 32);
      const [anonDmThreads, myAnonAlias, myChatModeration] = await Promise.all([
        fetchAnonDmThreads(db, me, now).catch(() => []),
        deriveAnonIdentity(me.id, now, anonSalt).catch(() => ({ handle: 'Anonymous', icon: '🎭', color: '#0f766e' })),
        getChatModerationState(db, me.id, now).catch(() => ({ blocked: false, banned: false, mutedUntil: 0, reason: '' })),
      ]);

      let agentNotes = [];
      try {
        await ensureAgentNotesTable(db);
        const notesRes = await db.prepare(`
          SELECT id, sender, title, body, category, read_at AS readAt, created_at AS createdAt
          FROM agent_notes
          WHERE profile_id = ?
          ORDER BY created_at DESC
          LIMIT 30
        `).bind(me.id).all();
        agentNotes = notesRes.results || [];
      } catch {}
      const unreadAgentNotes = agentNotes.filter((n) => !Number(n.readAt || 0)).length;

      const rawDmMsgs = msgsRes.results || [];
      const dmReactMap = rawDmMsgs.length
        ? await fetchReactionsMap(
            db,
            'dm',
            rawDmMsgs.map((m) => String(m.id || '')),
            me.id,
            rawDmMsgs.reduce((acc, m) => {
              const ts = Number(m.createdAt || 0);
              return ts > 0 && (acc === 0 || ts < acc) ? ts : acc;
            }, 0)
          ).catch(() => new Map())
        : new Map();
      const enrichedDmMsgs = rawDmMsgs.map((m) => ({
        ...m,
        reactions: dmReactMap.get(String(m.id || '')) || [],
      }));

      return reply({
        now,
        canChat,
        isAdmin,
        me: { id: me.id, nickname: me.nickname, avatar: me.avatar || '' },
        myAnonAlias,
        myChatModeration,
        anonDmThreads,
        contacts: contactsRes.results || [],
        messages: enrichedDmMsgs,
        agentNotes,
        unreadAgentNotes,
        duelInvites: (duelsRes.results || []).map((d) => {
          let isAsync = false;
          if (d.roomCode && typeof d.roomDeck === 'string' && d.roomDeck) {
            try { isAsync = Boolean(JSON.parse(d.roomDeck)?.async); } catch {}
          }
          const roomClosed = Boolean(d.roomClosedAt);
          const isIncoming = d.target === me.id;
          const myScore = roomClosed ? Number(isIncoming ? d.targetScore : d.challengerScore) : null;
          const oppScore = roomClosed ? Number(isIncoming ? d.challengerScore : d.targetScore) : null;
          const myEloDelta = roomClosed && d.firstPlayer
            ? Number(d.firstChange || 0) * (d.firstPlayer === me.id ? 1 : -1)
            : null;
          return {
            id: d.id,
            direction: isIncoming ? 'incoming' : 'outgoing',
            peerId: isIncoming ? d.challenger : d.target,
            peerName: isIncoming ? d.challengerName : d.targetName,
            peerAvatar: (isIncoming ? d.challengerAvatar : d.targetAvatar) || '',
            subject: d.subject || 'mixed',
            note: d.note || '',
            status: d.status || 'expired',
            isAsync,
            roomClosed,
            myScore,
            oppScore,
            myEloDelta,
            roomCode: d.roomCode || '',
            createdAt: Number(d.createdAt || 0),
            updatedAt: Number(d.updatedAt || 0),
            expiresAt: Number(d.expiresAt || 0),
          };
        }),
        communityChat: chatRes.results || [],
      });
    }
    if (path === '/inbox/agent-notes/read' && request.method === 'POST') {
      try {
        await ensureAgentNotesTable(db);
        await db.prepare('UPDATE agent_notes SET read_at = ? WHERE profile_id = ? AND read_at = 0')
          .bind(now, me.id).run();
      } catch {}
      return reply({ ok: true });
    }
    if (path === '/shares') {
      if (request.method === 'GET') {
        const { results } = await db.prepare(`
          SELECT m.id, m.sender, m.recipient, a.nickname AS senderName, a.avatar AS senderAvatar,
            b.nickname AS recipientName, b.avatar AS recipientAvatar,
            m.message, m.created_at AS createdAt
          FROM messages m JOIN profiles a ON a.id = m.sender JOIN profiles b ON b.id = m.recipient
          WHERE (m.recipient = ? OR m.sender = ?)
            AND (m.message LIKE '%?play=%' OR m.message LIKE '%&play=%')
            AND NOT EXISTS (SELECT 1 FROM blocks WHERE (owner = ? AND blocked IN (m.sender, m.recipient))
              OR (blocked = ? AND owner IN (m.sender, m.recipient)))
          ORDER BY m.created_at DESC LIMIT 30
        `).bind(me.id, me.id, me.id, me.id).all();
        const incoming = (results || []).filter((r) => r.recipient === me.id);
        let briefing = null;
        try {
          const bRow = await db.prepare(`
            SELECT id, course_id AS courseId, exam_code AS examCode, title,
                   briefing_json AS briefingJson, created_at AS createdAt, expires_at AS expiresAt
            FROM exam_briefings
            WHERE profile_id = ? AND dismissed_at = 0 AND (expires_at = 0 OR expires_at > ?)
            ORDER BY created_at DESC LIMIT 1
          `).bind(me.id, now).first();
          if (bRow?.briefingJson) {
            briefing = {
              id: bRow.id,
              courseId: bRow.courseId,
              examCode: bRow.examCode,
              title: bRow.title,
              createdAt: bRow.createdAt,
              expiresAt: bRow.expiresAt,
              data: JSON.parse(bRow.briefingJson),
            };
          }
        } catch {}
        return reply({ now, incoming, recent: results || [], briefing });
      }
      if (request.method === 'POST') {
        const recipient = typeof data.recipient === 'string' ? data.recipient.trim() : '';
        const shareUrl = typeof data.url === 'string' ? data.url.trim().slice(0, 900) : '';
        const title = typeof data.title === 'string' ? data.title.trim().replace(/\s+/g, ' ').slice(0, 100) : 'Shared Study Playlist';
        const note = typeof data.note === 'string' ? data.note.trim().replace(/\s+/g, ' ').slice(0, 180) : '';
        const hasValidUrl = isValidShareUrl(shareUrl, allowedWebOrigins);
        if (!idPattern.test(recipient) || recipient === me.id || !hasValidUrl) {
          return reply({ error: 'Choose a classmate and a valid Study-OS playlist link.' }, 400);
        }
        const target = await db.prepare('SELECT id, nickname FROM profiles WHERE id = ?').bind(recipient).first();
        if (!target) return reply({ error: 'Classmate not found.' }, 404);
        const prefix = /[?&]join_room=[A-F0-9]{8}\b/i.test(shareUrl) ? '📚 Study Together invite' : '📚 Shared playlist';
        const bodyText = `${prefix}: ${title}${note ? ` — “${note}”` : ''}\n${shareUrl}`.slice(0, 1500);
        const id = crypto.randomUUID();
        const result = await db.prepare(`
          INSERT INTO messages(id, sender, recipient, message, created_at)
          SELECT ?, ?, id, ?, ? FROM profiles WHERE id = ?
            AND NOT EXISTS (SELECT 1 FROM blocks WHERE (owner = ? AND blocked = profiles.id)
              OR (owner = profiles.id AND blocked = ?))
            AND (SELECT COUNT(*) FROM messages WHERE sender = ? AND created_at >= ?) < 10
        `).bind(id, me.id, bodyText, now, recipient, me.id, me.id, me.id, now - 60_000).run();
        return result.meta.changes
          ? reply({ ok: true, id, recipientName: target.nickname }, 201)
          : reply({ error: 'Could not send right now (rate limit or blocked).' }, 409);
      }
      return reply({ error: 'Invalid share action.' }, 405);
    }
    if (path === '/briefings/latest' && request.method === 'GET') {
      try {
        const bRow = await db.prepare(`
          SELECT id, course_id AS courseId, exam_code AS examCode, title,
                 briefing_json AS briefingJson, created_at AS createdAt,
                 dismissed_at AS dismissedAt, expires_at AS expiresAt
          FROM exam_briefings
          WHERE profile_id = ? AND (expires_at = 0 OR expires_at > ?)
          ORDER BY created_at DESC LIMIT 1
        `).bind(me.id, now).first();
        if (!bRow?.briefingJson) return reply({ ok: true, briefing: null });
        return reply({
          ok: true,
          briefing: {
            id: bRow.id,
            courseId: bRow.courseId,
            examCode: bRow.examCode,
            title: bRow.title,
            createdAt: bRow.createdAt,
            dismissedAt: bRow.dismissedAt,
            expiresAt: bRow.expiresAt,
            data: JSON.parse(bRow.briefingJson),
          },
        });
      } catch {
        return reply({ ok: true, briefing: null });
      }
    }
    if (path === '/briefings/dismiss' && request.method === 'POST') {
      const bid = typeof data.id === 'string' ? data.id.trim().slice(0, 80) : '';
      if (!bid) return reply({ error: 'Missing briefing id.' }, 400);
      try {
        await db.prepare('UPDATE exam_briefings SET dismissed_at = ? WHERE id = ? AND profile_id = ?')
          .bind(now, bid, me.id).run();
      } catch {}
      return reply({ ok: true });
    }
    if (breakRequired.has(path) || path === '/rooms' || path.startsWith('/rooms/')) {
      const canUseCommunity = await canUseSocialNow(db, me, now);
      if (path === '/rooms' || path.startsWith('/rooms/')) {
        return handleRooms({ request, url, db, me, now, data, canUseCommunity, reply });
      }
      if (!canUseCommunity) {
        return reply({ error: 'Community pauses during active exercises and study rooms — exit the exercise, take a break, or chat 18:00–22:30 Oslo.' }, 423);
      }
    }

    if (path === '/profile') {
      if (request.method === 'GET') {
        const summary = profileSummary(me, isAdmin, now);
        if (isAdmin) {
          const mk = await getAdminMemberKey(db, env);
          if (mk) summary.memberKey = mk;
        }
        const archiveMk = await getActiveArchiveMemberKey(db, env, me.id, isAdmin, now);
        if (archiveMk) {
          summary.archiveMemberKey = archiveMk;
          summary.hasArchivePass = true;
        } else {
          summary.hasArchivePass = false;
        }
        return reply(summary);
      }
      if (request.method === 'POST') {
        let nextNickname = me.nickname;
        let nextChangedAt = Number(me.nickname_changed_at || 0);
        let nextAvatar = me.avatar || '';
        let nextBio = me.bio || '';
        let nextSecLang = me.secondary_language || '';
        let nextSchool = me.school || '';
        let nextMajor = me.major || '';
        let nextCanvasOrigin = me.canvas_origin || '';
        let nextNewsletter = Number(me.newsletter_opt_in || 0);
        let nextNewsletterAt = Number(me.newsletter_opt_in_at || 0);
        let nextEmail = me.contact_email || '';
        let nextMetricsPublic = me.metrics_public === 0 ? 0 : 1;

        if (Object.prototype.hasOwnProperty.call(data, 'metricsPublic')) {
          nextMetricsPublic = data.metricsPublic ? 1 : 0;
        }

        if (Object.prototype.hasOwnProperty.call(data, 'secondaryLanguage')) {
          nextSecLang = cleanSecondaryLanguage(data.secondaryLanguage);
        }
        if (Object.prototype.hasOwnProperty.call(data, 'school')) {
          nextSchool = cleanSchoolName(data.school || '');
        }
        if (Object.prototype.hasOwnProperty.call(data, 'major')) {
          nextMajor = cleanMajorName(data.major || '');
        }
        if (Object.prototype.hasOwnProperty.call(data, 'canvasOrigin')) {
          nextCanvasOrigin = cleanProfileCanvasOrigin(data.canvasOrigin || '');
        }
        if (Object.prototype.hasOwnProperty.call(data, 'newsletterOptIn')) {
          const want = Boolean(data.newsletterOptIn) ? 1 : 0;
          if (want && !nextNewsletter) nextNewsletterAt = now;
          nextNewsletter = want;
          if (!want) {
            nextNewsletterAt = 0;
            nextEmail = '';
          }
        }
        if (nextNewsletter && Object.prototype.hasOwnProperty.call(data, 'contactEmail')) {
          const rawEmail = String(data.contactEmail || '').trim();
          if (rawEmail) {
            const valid = cleanContactEmail(rawEmail);
            if (!valid) return reply({ error: 'Enter a valid email address for monthly Study-OS digests.' }, 400);
            nextEmail = valid;
          }
        }

        if (Object.prototype.hasOwnProperty.call(data, 'nickname')) {
          const candidate = typeof data.nickname === 'string' ? data.nickname.trim().normalize('NFC') : '';
          if (!nicknamePattern.test(candidate)) {
            return reply({ error: 'Choose a nickname of 2–24 letters, numbers or spaces.' }, 400);
          }
          const changedWord = candidate.toLowerCase() !== String(me.nickname).toLowerCase();
          if (changedWord && !isAdmin && nextChangedAt > 0 && now - nextChangedAt < nicknameCooldownMs) {
            const unlockDate = new Date(nextChangedAt + nicknameCooldownMs).toLocaleDateString('en-GB', {
              day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Oslo',
            });
            return reply({ error: `You can change your nickname once every 30 days. Next change available on ${unlockDate}.` }, 429);
          }
          if (changedWord) {
            const conflict = await db.prepare('SELECT 1 FROM profiles WHERE nickname = ? AND id <> ?')
              .bind(candidate, me.id).first();
            if (conflict) return reply({ error: 'That nickname is taken.' }, 409);
            nextChangedAt = now;
          }
          nextNickname = candidate;
        }

        if (Object.prototype.hasOwnProperty.call(data, 'avatar')) {
          const checked = validateAvatar(data.avatar);
          if (checked === null) {
            return reply({ error: 'Choose a preset avatar or upload a small PNG, JPEG, or WebP image.' }, 400);
          }
          nextAvatar = checked;
        }

        if (Object.prototype.hasOwnProperty.call(data, 'bio')) {
          if (typeof data.bio !== 'string') return reply({ error: 'Invalid bio.' }, 400);
          const cleaned = data.bio.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
          if (cleaned.length > 140) return reply({ error: 'Keep your bio to 140 characters or fewer.' }, 400);
          nextBio = cleaned;
        }

        try {
          await db.prepare(`
            UPDATE profiles
            SET nickname = ?, avatar = ?, bio = ?, nickname_changed_at = ?,
                secondary_language = ?, school = ?, major = ?, canvas_origin = ?, newsletter_opt_in = ?, newsletter_opt_in_at = ?, contact_email = ?, metrics_public = ?
            WHERE id = ?
          `).bind(nextNickname, nextAvatar, nextBio, nextChangedAt, nextSecLang, nextSchool, nextMajor, nextCanvasOrigin, nextNewsletter, nextNewsletterAt, nextEmail, nextMetricsPublic, me.id).run();
        } catch {
          return reply({ error: 'That nickname is taken.' }, 409);
        }

        const updated = {
          ...me,
          nickname: nextNickname,
          avatar: nextAvatar,
          bio: nextBio,
          nickname_changed_at: nextChangedAt,
          secondary_language: nextSecLang,
          school: nextSchool,
          major: nextMajor,
          canvas_origin: nextCanvasOrigin,
          newsletter_opt_in: nextNewsletter,
          newsletter_opt_in_at: nextNewsletterAt,
          contact_email: nextEmail,
          metrics_public: nextMetricsPublic,
        };
        return reply({ ok: true, profile: profileSummary(updated, isAdmin, now) });
      }
    }

    if (path === '/presence' && request.method === 'POST') {
      if (!['working', 'paused', 'break', 'idle'].includes(data.mode) || !boundedInt(data.elapsed, 4500)
        || !boundedInt(data.remaining, 1800) || (data.mode === 'break' && !data.remaining)) {
        return reply({ error: 'Invalid timer state.' }, 400);
      }
      const activity = data.mode === 'idle' ? '' : cleanActivityLabel(data.activity || '');
      const inExercise = typeof data.inExercise === 'boolean'
        ? (data.inExercise ? 1 : 0)
        : (data.mode === 'working' ? 1 : 0);
      const expiresAt = (data.mode === 'idle' && !inExercise) ? now : now + 115_000;
      const breakEndsAt = data.mode === 'break' ? now + data.remaining * 1000 : 0;
      try {
        await db.prepare(`
          INSERT INTO presence(profile, mode, elapsed_seconds, updated_at, expires_at, break_ends_at, activity, in_exercise)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(profile) DO UPDATE SET mode = excluded.mode, elapsed_seconds = excluded.elapsed_seconds,
            updated_at = excluded.updated_at, expires_at = excluded.expires_at, break_ends_at = excluded.break_ends_at,
            activity = excluded.activity, in_exercise = excluded.in_exercise
        `).bind(me.id, data.mode, data.elapsed, now, expiresAt, breakEndsAt, activity, inExercise).run();
      } catch {
        await db.prepare('ALTER TABLE presence ADD COLUMN in_exercise INTEGER NOT NULL DEFAULT 0').run().catch(() => {});
        await db.prepare(`
          INSERT INTO presence(profile, mode, elapsed_seconds, updated_at, expires_at, break_ends_at, activity, in_exercise)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(profile) DO UPDATE SET mode = excluded.mode, elapsed_seconds = excluded.elapsed_seconds,
            updated_at = excluded.updated_at, expires_at = excluded.expires_at, break_ends_at = excluded.break_ends_at,
            activity = excluded.activity, in_exercise = excluded.in_exercise
        `).bind(me.id, data.mode, data.elapsed, now, expiresAt, breakEndsAt, activity, inExercise).run();
      }
      const presTrack = recordPresenceSpike({
        db, profileId: me.id, mode: data.mode, activity, client: data.client || 'web', now,
      });
      if (ctx?.waitUntil) ctx.waitUntil(presTrack);
      else presTrack.catch(() => {});
      return reply({ ok: true });
    }

    if (path === '/dashboard' && request.method === 'GET') {
      const offset = Number(url.searchParams.get('offset') || 0);
      if (!boundedInt(offset, 1_000_000)) return reply({ error: 'Invalid leaderboard page.' }, 400);
      const ranks = await db.prepare(`
        SELECT profiles.id, profiles.nickname, profiles.avatar, profiles.bio, profiles.school, profiles.major,
          profiles.study_minutes, profiles.break_minutes, profiles.break_count, profiles.last_break_at,
          profiles.completed, profiles.attempts, profiles.accuracy,
          COALESCE(dr.rating, 1200) AS duel_rating,
          COALESCE(dr.matches, 0) AS duel_matches,
          CASE WHEN presence.expires_at > ? AND (presence.mode <> 'break' OR presence.break_ends_at > ?)
            THEN presence.mode ELSE NULL END AS mode,
          CASE WHEN presence.expires_at > ? AND (presence.mode <> 'break' OR presence.break_ends_at > ?)
            AND (COALESCE(profiles.metrics_public, 1) <> 0 OR profiles.id = ?)
            THEN COALESCE(presence.activity, '') ELSE '' END AS activity,
          CASE WHEN presence.expires_at > ? AND (presence.mode <> 'break' OR presence.break_ends_at > ?)
            THEN presence.elapsed_seconds ELSE NULL END AS elapsed_seconds,
          CASE WHEN presence.expires_at > ? AND (presence.mode <> 'break' OR presence.break_ends_at > ?)
            THEN presence.updated_at ELSE NULL END AS updated_at,
          CASE WHEN presence.expires_at > ? AND (presence.mode <> 'break' OR presence.break_ends_at > ?)
            THEN presence.break_ends_at ELSE NULL END AS break_ends_at,
          MAX(
            COALESCE(presence.updated_at, 0),
            COALESCE(profiles.last_break_at, 0),
            COALESCE((SELECT MAX(ps.last_used_at) FROM profile_sessions ps WHERE ps.profile_id = profiles.id), 0)
          ) AS last_active_at
        FROM profiles
        LEFT JOIN presence ON presence.profile = profiles.id
        LEFT JOIN duel_ratings dr ON dr.profile = profiles.id
        ORDER BY profiles.completed DESC, profiles.study_minutes DESC, profiles.nickname LIMIT 51 OFFSET ?
      `).bind(now, now, now, now, me.id, now, now, now, now, now, now, offset).all();
      const contacts = await db.prepare(`
        SELECT id, nickname, avatar FROM profiles WHERE id <> ?
        AND NOT EXISTS (SELECT 1 FROM blocks WHERE (owner = ? AND blocked = profiles.id)
          OR (blocked = ? AND owner = profiles.id)) ORDER BY nickname LIMIT 200
      `).bind(me.id, me.id, me.id).all();
      const messages = await db.prepare(`
        SELECT m.id, m.sender, m.recipient, a.nickname AS senderName, a.avatar AS senderAvatar,
          b.nickname AS recipientName, b.avatar AS recipientAvatar,
          m.message, m.created_at AS createdAt
        FROM messages m JOIN profiles a ON a.id = m.sender JOIN profiles b ON b.id = m.recipient
        WHERE (m.sender = ? OR m.recipient = ?)
          AND NOT EXISTS (SELECT 1 FROM blocks WHERE owner = ? AND blocked IN (m.sender, m.recipient))
        ORDER BY m.created_at DESC LIMIT 100
      `).bind(me.id, me.id, me.id).all();
      const blocked = await db.prepare(`
        SELECT p.id, p.nickname FROM blocks b JOIN profiles p ON p.id = b.blocked WHERE b.owner = ?
      `).bind(me.id).all();
      const { primary_token_hash: _pth, contact_email: _ce, session_last_used_at: _slu, session_created_at: _sca, ...safeMe } = me;
      const mePayload = { ...safeMe, ...profileSummary(me, isAdmin, now) };
      if (isAdmin) {
        const mk = await getAdminMemberKey(db, env);
        if (mk) mePayload.memberKey = mk;
      }
      const archiveMk = await getActiveArchiveMemberKey(db, env, me.id, isAdmin, now);
      if (archiveMk) {
        mePayload.archiveMemberKey = archiveMk;
        mePayload.hasArchivePass = true;
      } else {
        mePayload.hasArchivePass = false;
      }
      return reply({ me: mePayload, ranks: ranks.results.slice(0, 50), hasMoreRanks: ranks.results.length > 50,
        contacts: contacts.results, messages: messages.results, blocked: blocked.results, now });
    }

    if (path === '/chat') {
      return handleAnonChat({ path, request, url, db, env, me, isAdmin, now, data, canChat: true, reply });
    }

    if (path === '/sets') {
      const id = url.searchParams.get('id');
      if (request.method === 'GET') {
        if (id) {
          if (!idPattern.test(id)) return reply({ error: 'Invalid set.' }, 400);
          const set = await db.prepare(`
            SELECT id, title, cards FROM study_sets WHERE id = ? AND NOT EXISTS (
              SELECT 1 FROM blocks WHERE (owner = ? AND blocked = study_sets.owner)
                OR (blocked = ? AND owner = study_sets.owner)
            )
          `).bind(id, me.id, me.id).first();
          if (!set) return reply({ error: 'That set is unavailable.' }, 404);
          let parsedCards;
          try { parsedCards = JSON.parse(set.cards); } catch { return reply({ error: 'That set is unavailable.' }, 404); }
          return reply({ ...set, cards: parsedCards });
        }
        const { results } = await db.prepare(`
          SELECT s.id, s.title, s.card_count, s.owner, p.nickname, p.avatar FROM study_sets s JOIN profiles p ON p.id = s.owner
          WHERE NOT EXISTS (
            SELECT 1 FROM blocks WHERE (owner = ? AND blocked = s.owner) OR (blocked = ? AND owner = s.owner)
          )
          ORDER BY (s.owner = ?) DESC, s.created_at DESC LIMIT 50
        `).bind(me.id, me.id, me.id).all();
        return reply({ sets: results });
      }
      if (request.method === 'POST') {
        if (data.action === 'remove') {
          if (!idPattern.test(data.id || '')) return reply({ error: 'Invalid set.' }, 400);
          await db.prepare('DELETE FROM study_sets WHERE id = ? AND owner = ?').bind(data.id, me.id).run();
          return reply({ ok: true });
        }
        const title = typeof data.title === 'string' ? data.title.trim() : '';
        const rawCards = Array.isArray(data.cards) ? data.cards : [];
        const rawQuestions = Array.isArray(data.questions) ? data.questions : [];
        let storedPayload = null;
        let cardCount = 0;

        if (rawQuestions.length >= 1 && rawQuestions.length <= 25 && title && title.length <= 100) {
          const cleanQs = rawQuestions.map((q) => {
            if (!q || typeof q !== 'object') return null;
            const prompt = typeof q.promptMarkdown === 'string' ? q.promptMarkdown.trim().slice(0, 900) : '';
            const solution = typeof q.solutionMarkdown === 'string' ? q.solutionMarkdown.trim().slice(0, 1200) : '';
            if (!prompt || !solution) return null;
            const isMcq = q.kind === 'mcq' && Array.isArray(q.options) && q.options.length >= 2 && q.options.length <= 5;
            const options = isMcq ? q.options.map((o) => String(o || '').trim().slice(0, 260)).filter(Boolean) : [];
            const validMcq = isMcq && options.length >= 2 && Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex < options.length;
            return {
              title: typeof q.title === 'string' ? q.title.trim().slice(0, 100) : '',
              kind: validMcq ? 'mcq' : 'written',
              difficulty: [1, 2, 3].includes(Number(q.difficulty)) ? Number(q.difficulty) : 2,
              topic: typeof q.topic === 'string' ? q.topic.trim().slice(0, 80) : '',
              promptMarkdown: prompt,
              ...(validMcq ? { options, answerIndex: q.answerIndex } : {}),
              hint: typeof q.hint === 'string' ? q.hint.trim().slice(0, 320) : '',
              solutionMarkdown: solution,
            };
          }).filter(Boolean);
          if (cleanQs.length >= 1) {
            storedPayload = {
              format: 'study-os-rich-set-v1',
              courseCode: typeof data.courseCode === 'string' ? data.courseCode.trim().slice(0, 24) : '',
              school: me.school || '',
              questions: cleanQs,
            };
            cardCount = cleanQs.length;
          }
        } else if (title && title.length <= 80 && rawCards.length >= 1 && rawCards.length <= 30 && !rawCards.some((card) =>
          !Array.isArray(card) || card.length !== 2 || card.some((cell) => typeof cell !== 'string' || !cell.trim() || cell.length > 250))) {
          storedPayload = rawCards;
          cardCount = rawCards.length;
        }
        if (!storedPayload || JSON.stringify(storedPayload).length > 52_000) {
          return reply({ error: 'Use a title and 1–25 study questions (or 1–30 Q&A cards).' }, 400);
        }
        const result = await db.prepare(`
          INSERT INTO study_sets(id, owner, title, cards, card_count, created_at)
          SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM study_sets WHERE owner = ?) < 15
        `).bind(crypto.randomUUID(), me.id, title, JSON.stringify(storedPayload), cardCount, now, me.id).run();
        return result.meta.changes ? reply({ ok: true }, 201) : reply({ error: 'Remove an existing set before sharing another.' }, 409);
      }
    }

    if (path === '/stats' && request.method === 'POST') {
      const breakMinutes = data.breakMinutes === undefined ? 0 : data.breakMinutes;
      const breakCount = data.breakCount === undefined ? 0 : data.breakCount;
      const lastBreakAt = data.lastBreakAt === undefined ? 0 : data.lastBreakAt;
      if (!boundedInt(data.minutes, 600_000) || !boundedInt(data.completed, 100_000)
        || !boundedInt(data.attempts, 1_000_000) || !boundedInt(data.accuracy, 100)
        || !boundedInt(breakMinutes, 600_000) || !boundedInt(breakCount, 100_000)
        || !boundedInt(lastBreakAt, now + 300_000)) {
        return reply({ error: 'Invalid study totals.' }, 400);
      }
      const metricsJson = data.metrics !== undefined ? cleanMetricsSnapshot(data.metrics) : null;
      await db.prepare(`
        UPDATE profiles SET study_minutes = ?, completed = ?, attempts = ?, accuracy = ? WHERE id = ? AND attempts <= ?
      `).bind(data.minutes, data.completed, data.attempts, data.accuracy, me.id, data.attempts).run();
      if (metricsJson !== null) {
        await db.prepare(`
          UPDATE profiles
          SET break_minutes = MAX(break_minutes, ?),
              break_count = MAX(break_count, ?),
              last_break_at = MAX(last_break_at, ?),
              metrics_json = ?
          WHERE id = ?
        `).bind(breakMinutes, breakCount, lastBreakAt, metricsJson, me.id).run();
      } else {
        await db.prepare(`
          UPDATE profiles
          SET break_minutes = MAX(break_minutes, ?),
              break_count = MAX(break_count, ?),
              last_break_at = MAX(last_break_at, ?)
          WHERE id = ?
        `).bind(breakMinutes, breakCount, lastBreakAt, me.id).run();
      }
      return reply({ ok: true });
    }

    if (path === '/message' && request.method === 'POST') {
      const mod = await getChatModerationState(db, me.id, now);
      if (mod.blocked) {
        return reply({ error: mod.banned ? 'Your account is banned from Study-OS chat.' : 'Your account is currently muted in chat.' }, 403);
      }
      const message = typeof data.message === 'string' ? data.message.trim() : '';
      if (!idPattern.test(data.recipient || '') || data.recipient === me.id || !message || message.length > 1500) {
        return reply({ error: 'Choose a recipient and write a message of up to 1,500 characters.' }, 400);
      }
      const result = await db.prepare(`
        INSERT INTO messages(id, sender, recipient, message, created_at)
        SELECT ?, ?, id, ?, ? FROM profiles WHERE id = ?
          AND NOT EXISTS (SELECT 1 FROM blocks WHERE (owner = ? AND blocked = profiles.id)
            OR (owner = profiles.id AND blocked = ?))
          AND (SELECT COUNT(*) FROM messages WHERE sender = ? AND created_at >= ?) < 10
      `).bind(crypto.randomUUID(), me.id, message, now, data.recipient, me.id, me.id, me.id, now - 60_000).run();
      return result.meta.changes ? reply({ ok: true }, 201) : reply({ error: 'Could not send right now.' }, 409);
    }

    if (path === '/block' && request.method === 'POST') {
      if (!idPattern.test(data.profile || '') || data.profile === me.id) return reply({ error: 'Invalid profile.' }, 400);
      if (data.blocked === false) {
        await db.prepare('DELETE FROM blocks WHERE owner = ? AND blocked = ?').bind(me.id, data.profile).run();
      } else {
        await db.prepare('INSERT OR IGNORE INTO blocks(owner, blocked) SELECT ?, id FROM profiles WHERE id = ?')
          .bind(me.id, data.profile).run();
      }
      return reply({ ok: true });
    }

    if (path === '/delete-profile' && request.method === 'POST') {
      if (data.confirm !== true) return reply({ error: 'Confirm that you want to delete your profile.' }, 400);
      await db.prepare('DELETE FROM profiles WHERE id = ?').bind(me.id).run();
      return reply({ ok: true });
    }

    return reply({ error: 'Unknown action.' }, 404);
      })();
    } catch (err) {
      reportWorkerError(err, env, ctx, { request, route: url?.pathname || '' });
      return reply({ error: 'Internal server error.' }, 500);
    }
  },
};
