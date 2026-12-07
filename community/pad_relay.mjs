// Persistent Tablet / iPad / Live Pad Relay (30-day sliding TTL, capability-hashed, zero plaintext secrets)
const PAD_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAD_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
const PAD_HEX_KEY_RE = /^[0-9a-f]{32,64}$/;
export const PAD_IMAGE_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]{16,465000}$/;
const PAD_TTL_MS = 30 * 24 * 3600_000;
const PAD_ACTIVE_STATE_MAX_BYTES = 12_288;
export const PAD_ACTION_TYPES = new Set([
  'select_mcq',
  'check_answer',
  'reveal_solution',
  'show_hint',
  'got_it',
  'revisit',
  'flag_question',
  'prev',
  'next',
  'jump_to',
  'toggle_notes',
  'submit_ink_ocr',
]);
const utf8Encoder = new TextEncoder();

const migratedPadDbs = new WeakSet();

export async function ensurePadColumns(db) {
  if (!db || typeof db.prepare !== 'function') return;
  if (typeof db === 'object' && migratedPadDbs.has(db)) return;
  try {
    await db.prepare("ALTER TABLE pad_sessions ADD COLUMN active_state_json TEXT NOT NULL DEFAULT ''").run();
  } catch {}
  try {
    await db.prepare('ALTER TABLE pad_sessions ADD COLUMN action_seq INTEGER NOT NULL DEFAULT 0').run();
  } catch {}
  try {
    await db.prepare("ALTER TABLE pad_sessions ADD COLUMN action_json TEXT NOT NULL DEFAULT ''").run();
  } catch {}
  try {
    await db.prepare('ALTER TABLE "pad_sessions" ADD COLUMN profile_id TEXT NOT NULL DEFAULT \'\'').run();
  } catch {}
  try {
    await db.prepare('ALTER TABLE "pad_sessions" ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0').run();
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_pad_sessions_profile ON pad_sessions(profile_id, updated_at DESC)').run();
  } catch {}
  if (typeof db === 'object') migratedPadDbs.add(db);
}

function randomHex(byteLen) {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomPadCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 6; i++) out += PAD_CODE_ALPHABET[bytes[i] % PAD_CODE_ALPHABET.length];
  return out;
}

function cleanPadCode(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return PAD_CODE_RE.test(s) ? s : '';
}

export function cleanText(raw, maxLen) {
  return String(raw || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLen);
}

function cleanSnippet(raw, maxLen) {
  return String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLen);
}

function cleanInt(raw, min, max, fallback = 0) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function cleanOptionEntry(item, maxTextLen) {
  if (typeof item === 'string') {
    return cleanText(item, maxTextLen);
  }
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    const text = cleanText(item.text ?? item.value ?? '', maxTextLen);
    const label = cleanText(item.label ?? '', 12);
    return label ? { label, text } : text;
  }
  return '';
}

function cleanChoice(raw) {
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 && raw <= 9) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = cleanText(raw, 32);
    if (trimmed) return trimmed;
  }
  return null;
}

function cleanIndexOrNull(raw) {
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 && raw <= 9) {
    return raw;
  }
  return null;
}

export function cleanActiveState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const build = (snippetMax, optionMax, hintMax, solutionMax, ocrMax, scratchMax) => {
    const options = Array.isArray(raw.options)
      ? raw.options.slice(0, 10).map((item) => cleanOptionEntry(item, optionMax))
      : [];

    const state = {
      questionId: cleanText(raw.questionId, 120),
      title: cleanText(raw.title, 180),
      course: cleanText(raw.course, 64),
      kind: cleanText(raw.kind, 24).toLowerCase().replace(/[^a-z0-9_-]/g, ''),
      promptSnippet: snippetMax > 0 ? cleanSnippet(raw.promptSnippet, snippetMax) : '',
      options,
      selectedChoice: cleanChoice(raw.selectedChoice),
      index: cleanInt(raw.index, 0, 9999, 0),
      total: cleanInt(raw.total, 0, 9999, 0),
    };

    if (raw.revealed !== undefined) state.revealed = Boolean(raw.revealed);
    if (raw.isBlindExam !== undefined) state.isBlindExam = Boolean(raw.isBlindExam);
    if (raw.correctChoice !== undefined) state.correctChoice = cleanChoice(raw.correctChoice);
    if (raw.correctIndex !== undefined) state.correctIndex = cleanIndexOrNull(raw.correctIndex);
    if (raw.selectedIndex !== undefined) state.selectedIndex = cleanIndexOrNull(raw.selectedIndex);
    if (raw.hintText !== undefined) state.hintText = hintMax > 0 ? cleanSnippet(raw.hintText, hintMax) : '';
    if (raw.solutionSummary !== undefined) state.solutionSummary = solutionMax > 0 ? cleanSnippet(raw.solutionSummary, solutionMax) : '';
    if (raw.mathScratchpad !== undefined) state.mathScratchpad = scratchMax > 0 ? cleanSnippet(raw.mathScratchpad, scratchMax) : '';
    if (raw.flagged !== undefined) state.flagged = Boolean(raw.flagged);
    if (raw.hasNext !== undefined) state.hasNext = Boolean(raw.hasNext);
    if (raw.hasPrev !== undefined) state.hasPrev = Boolean(raw.hasPrev);
    if (raw.canReveal !== undefined) state.canReveal = Boolean(raw.canReveal);
    if (raw.canHint !== undefined) state.canHint = Boolean(raw.canHint);
    if (raw.ocrStatus !== undefined) {
      state.ocrStatus = cleanText(raw.ocrStatus, 24).toLowerCase().replace(/[^a-z0-9_-]/g, '');
    }
    if (raw.ocrText !== undefined) state.ocrText = ocrMax > 0 ? cleanSnippet(raw.ocrText, ocrMax) : '';
    if (Array.isArray(raw.questionMap) && raw.questionMap.length) {
      state.questionMap = raw.questionMap
        .slice(0, 80)
        .map((code) => cleanText(code, 4).toLowerCase().replace(/[^grabuf]/g, '') || 'u');
    }
    if (raw.runStats && typeof raw.runStats === 'object' && !Array.isArray(raw.runStats)) {
      state.runStats = {
        answered: cleanInt(raw.runStats.answered, 0, 999, 0),
        passed: cleanInt(raw.runStats.passed, 0, 999, 0),
        failed: cleanInt(raw.runStats.failed, 0, 999, 0),
        aiCount: cleanInt(raw.runStats.aiCount, 0, 999, 0),
        flagged: cleanInt(raw.runStats.flagged, 0, 999, 0),
        mode: cleanText(raw.runStats.mode, 24).toLowerCase().replace(/[^a-z0-9_-]/g, ''),
      };
    }

    if (state.isBlindExam) {
      delete state.correctChoice;
      delete state.correctIndex;
      delete state.solutionSummary;
      delete state.hintText;
      if (state.revealed !== undefined) state.revealed = false;
      if (state.canReveal !== undefined) state.canReveal = false;
      if (state.canHint !== undefined) state.canHint = false;
    }

    return state;
  };

  const budgets = [
    [1400, 360, 1200, 2600, 2200, 1800],
    [800, 240, 800, 1600, 1400, 1200],
    [400, 160, 400, 800, 800, 600],
    [180, 100, 160, 320, 320, 240],
    [0, 60, 0, 0, 0, 0],
  ];
  for (const [snippetMax, optionMax, hintMax, solutionMax, ocrMax, scratchMax] of budgets) {
    const state = build(snippetMax, optionMax, hintMax, solutionMax, ocrMax, scratchMax);
    const json = JSON.stringify(state);
    if (utf8Encoder.encode(json).length <= PAD_ACTIVE_STATE_MAX_BYTES) {
      return { state, json };
    }
  }
  const minimal = {
    questionId: cleanText(raw.questionId, 120),
    title: cleanText(raw.title, 140),
    course: cleanText(raw.course, 48),
    kind: cleanText(raw.kind, 24).toLowerCase().replace(/[^a-z0-9_-]/g, ''),
    promptSnippet: '',
    options: [],
    selectedChoice: null,
    index: cleanInt(raw.index, 0, 9999, 0),
    total: cleanInt(raw.total, 0, 9999, 0),
  };
  return { state: minimal, json: JSON.stringify(minimal) };
}

function parseJsonSafe(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function stripBlindExamSpoilers(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  const copy = { ...state };
  if (copy.isBlindExam) {
    delete copy.correctChoice;
    delete copy.correctIndex;
    delete copy.solutionSummary;
    delete copy.hintText;
    if (copy.revealed !== undefined) copy.revealed = false;
    if (copy.canReveal !== undefined) copy.canReveal = false;
    if (copy.canHint !== undefined) copy.canHint = false;
  }
  return copy;
}

export function buildCompanionPromptMarkdown(activeState, { hasInkImage = false, activeTitle = '', activeCourse = '' } = {}) {
  const safe = stripBlindExamSpoilers(activeState);
  const course = cleanText(safe?.course || activeCourse || '', 64);
  const title = cleanText(safe?.title || activeTitle || '', 180);
  const total = Number.isSafeInteger(safe?.total) ? safe.total : 0;
  const index = Number.isSafeInteger(safe?.index) ? safe.index : 0;
  const isBlindExam = Boolean(safe?.isBlindExam);

  if (!safe && !title && !course) {
    return hasInkImage
      ? '### Study-OS Handwritten Work\n\nI attached my handwritten working from my Study-OS Pad. Please check my steps and give me one focused next-step hint without spoiling the final answer.'
      : 'No active Study-OS exercise synced yet.';
  }

  const lines = [];
  const headerParts = [course, title].filter(Boolean);
  const qBadge = total > 0 ? ` (Q ${index + 1}/${total})` : '';
  lines.push(`## ${headerParts.join(' — ') || 'Study-OS Exercise'}${qBadge}`);

  if (isBlindExam) {
    lines.push('');
    lines.push('> **Blind Exam Mode Active:** Do NOT reveal the final answer, correct option, or complete solution. Only check my reasoning or clarify underlying concepts without spoiling the answer.');
  }

  if (safe?.promptSnippet) {
    lines.push('');
    lines.push('### Question');
    lines.push(safe.promptSnippet);
  }

  if (Array.isArray(safe?.options) && safe.options.length > 0) {
    lines.push('');
    lines.push('### Options');
    safe.options.forEach((opt, i) => {
      const letter = String.fromCharCode(65 + i);
      if (typeof opt === 'string') {
        lines.push(`- **${letter}.** ${opt}`);
      } else if (opt && typeof opt === 'object') {
        const lbl = cleanText(opt.label || letter, 12) || letter;
        const txt = cleanText(opt.text || '', 360);
        lines.push(`- **${lbl}.** ${txt}`);
      }
    });
    if (safe.selectedChoice !== null && safe.selectedChoice !== undefined) {
      const sel = typeof safe.selectedChoice === 'number'
        ? String.fromCharCode(65 + safe.selectedChoice)
        : String(safe.selectedChoice);
      lines.push(`\n_Current selection:_ **${sel}**`);
    }
  }

  if (safe?.mathScratchpad) {
    lines.push('');
    lines.push('### Math Scratchpad');
    lines.push('```text');
    lines.push(safe.mathScratchpad);
    lines.push('```');
  }

  if (safe?.ocrText) {
    lines.push('');
    lines.push('### Transcribed Handwriting');
    lines.push(safe.ocrText);
  }

  if (hasInkImage) {
    lines.push('');
    lines.push('_Attached: auto-cropped handwritten working from my Study-OS Pad._');
  }

  lines.push('');
  lines.push(
    isBlindExam
      ? '### Request\nRespect Blind Exam Mode strictly: do not reveal the answer or full solution. Clarify concepts or ask a guiding Socratic question only.'
      : '### Request\nPlease inspect my work and give me a focused next-step hint without immediately spoiling the final answer unless I ask for the full solution.'
  );

  return lines.join('\n');
}

export async function handlePadRelay({ path, request, db, env = null, profile = null, now, data, digest, equalProof, reply }) {
  const isGetContext = path === '/pad/context' && request.method === 'GET';
  const isSessionMine = path === '/pad/session/mine' && (request.method === 'GET' || request.method === 'POST');
  if (!isGetContext && !isSessionMine && request.method !== 'POST') {
    return reply({ error: 'Method not allowed.' }, 405);
  }

  await ensurePadColumns(db);

  // 0a. Read-only account session discovery for Phone AI Companion (/pad/session/mine — NEVER rotates push_hash!)
  if (isSessionMine) {
    if (!profile?.id) {
      return reply({ error: 'Sign in to discover your active Study-OS Pad session.' }, 401);
    }
    const match = await db.prepare(`
      SELECT code, active_title, active_course, updated_at, expires_at
      FROM pad_sessions
      WHERE profile_id = ? AND expires_at > ?
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 1
    `).bind(profile.id, now).first();
    if (!match) {
      return reply({
        ok: true,
        hasSession: false,
        hasActivePc: false,
        code: '',
        activeTitle: '',
        activeCourse: '',
        updatedAt: 0,
        expiresAt: 0,
        nickname: String(profile.nickname || ''),
        presence: { pcOnline: false, padOnline: false, companionOnline: false },
      });
    }
    let pcOnline = false;
    let padOnline = false;
    let companionOnline = false;
    if (env?.PAD_ROOMS) {
      try {
        const stub = env.PAD_ROOMS.get(env.PAD_ROOMS.idFromName(String(match.code)));
        const presRes = await stub.fetch('https://pad-room.internal/presence', { method: 'GET' });
        if (presRes && presRes.ok) {
          const peers = await presRes.json().catch(() => null);
          pcOnline = Number(peers?.host || 0) > 0;
          padOnline = Number(peers?.pad || 0) > 0;
          companionOnline = Number(peers?.companion || 0) > 0;
        }
      } catch {}
    }
    return reply({
      ok: true,
      hasSession: true,
      hasActivePc: true,
      hostOnline: pcOnline,
      padOnline,
      companionOnline,
      presence: { pcOnline, padOnline, companionOnline },
      code: String(match.code),
      activeTitle: String(match.active_title || ''),
      activeCourse: String(match.active_course || ''),
      updatedAt: Number(match.updated_at || 0),
      expiresAt: Number(match.expires_at || 0),
      nickname: String(profile.nickname || ''),
    });
  }

  // 0b. Read-only Phone AI Companion / iOS Shortcut / MCP Context Bridge (GET /pad/context)
  if (isGetContext) {
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return reply({ error: 'Invalid request URL.' }, 400);
    }
    const code = cleanPadCode(url.searchParams.get('code'));
    if (!code) return reply({ error: 'Invalid pairing code.' }, 400);

    const rawKey = String(
      request.headers.get('X-Pad-Key')
      || url.searchParams.get('key')
      || url.searchParams.get('pushKey')
      || ''
    ).trim();
    if (!rawKey && !profile?.id) {
      return reply({ error: 'Missing room key or authentication.' }, 401);
    }

    const row = await db.prepare(`
      SELECT code, host_hash, push_hash, profile_id, active_title, active_course, active_state_json,
             snap_seq, snap_data, snap_name, snap_at, action_seq, updated_at, expires_at
      FROM pad_sessions WHERE code = ? AND expires_at > ?
    `).bind(code, now).first();
    if (!row) {
      return reply({ error: 'Pairing session expired or not found.' }, 404);
    }

    if (rawKey) {
      const keyDigest = PAD_HEX_KEY_RE.test(rawKey) ? await digest(rawKey) : '';
      const validPush = Boolean(keyDigest && equalProof(row.push_hash, keyDigest));
      const validHost = Boolean(keyDigest && equalProof(row.host_hash, keyDigest));
      if (!validPush && !validHost) {
        return reply({ error: 'Invalid pairing key.' }, 403);
      }
    } else if (!row.profile_id || row.profile_id !== profile.id) {
      return reply({ error: 'Unauthorized for this pairing session.' }, 403);
    }

    let activeState = parseJsonSafe(row.active_state_json);
    let inkImageDataUrl = (typeof row.snap_data === 'string' && PAD_IMAGE_RE.test(row.snap_data))
      ? row.snap_data
      : '';
    let inkSeq = Number(row.snap_seq || 0);
    let updatedAt = Math.max(Number(row.updated_at || 0), Number(row.snap_at || 0));
    let presence = { pcOnline: false, padOnline: false, companionOnline: false };

    if (env?.PAD_ROOMS) {
      try {
        const stub = env.PAD_ROOMS.get(env.PAD_ROOMS.idFromName(code));
        const stRes = await stub.fetch('https://pad-room.internal/state', { method: 'GET' });
        if (stRes && stRes.ok) {
          const doState = await stRes.json().catch(() => null);
          if (doState && typeof doState === 'object') {
            presence = {
              pcOnline: Number(doState.peers?.host || 0) > 0,
              padOnline: Number(doState.peers?.pad || 0) > 0,
              companionOnline: Number(doState.peers?.companion || 0) > 0,
            };
            if (doState.activeState && typeof doState.activeState === 'object') {
              activeState = doState.activeState;
            }
            const doSnapUrl = typeof doState.lastSnap?.dataUrl === 'string' ? doState.lastSnap.dataUrl : '';
            const doSnapAt = Number(doState.lastSnap?.at || 0);
            if (doSnapUrl && PAD_IMAGE_RE.test(doSnapUrl) && (!inkImageDataUrl || doSnapAt >= Number(row.snap_at || 0))) {
              inkImageDataUrl = doSnapUrl;
            }
            inkSeq = Math.max(inkSeq, Number(doState.inkSeq || 0), Number(doState.lastSnap?.seq || 0));
            updatedAt = Math.max(updatedAt, Number(doState.updatedAt || 0), doSnapAt);
          }
        }
      } catch {}
    }

    const safeState = stripBlindExamSpoilers(activeState);
    const hasInkImage = Boolean(inkImageDataUrl);
    const promptMarkdown = buildCompanionPromptMarkdown(safeState, {
      hasInkImage,
      activeTitle: String(row.active_title || ''),
      activeCourse: String(row.active_course || ''),
    });

    return reply({
      ok: true,
      code: String(row.code),
      updatedAt,
      presence,
      activeState: safeState,
      hasInkImage,
      inkImageDataUrl: hasInkImage ? inkImageDataUrl : '',
      inkSeq,
      promptMarkdown,
    });
  }

  // 1. Host (laptop Study-OS) creates or reuses its single 30-day sliding pairing room per signed-in account
  if (path === '/pad/session') {
    const cleanedState = cleanActiveState(data.activeState);
    const activeTitle = cleanText(data.activeTitle || cleanedState?.state?.title, 140);
    const activeCourse = cleanText(data.activeCourse || cleanedState?.state?.course, 48);
    const activeStateJson = cleanedState ? cleanedState.json : '';
    const profileId = typeof profile?.id === 'string' ? profile.id.trim() : '';
    const hostToken = randomHex(32);
    const hostHash = await digest(hostToken);
    const expiresAt = now + PAD_TTL_MS;

    // Prune expired sessions opportunistically so table stays tiny
    await db.prepare('DELETE FROM pad_sessions WHERE expires_at <= ?').bind(now).run();

    // Signed-in accounts reuse a single stable room code across reloads / :8765 <-> studyos.no switches
    if (profileId && !data.forceNew) {
      const existing = await db.prepare(`
        SELECT code, push_hash FROM pad_sessions
        WHERE profile_id = ? AND expires_at > ?
        ORDER BY updated_at DESC, created_at DESC
        LIMIT 1
      `).bind(profileId, now).first();
      if (existing?.code) {
        const keepPushKey = Boolean(data.preservePushKey && existing.push_hash);
        const pushKey = keepPushKey ? '' : randomHex(16);
        const nextPushHash = keepPushKey ? String(existing.push_hash) : await digest(pushKey);
        await db.prepare(`
          UPDATE pad_sessions
          SET host_hash = ?, push_hash = ?, active_title = ?, active_course = ?,
              active_state_json = ?, expires_at = ?, updated_at = ?
          WHERE code = ?
        `).bind(hostHash, nextPushHash, activeTitle, activeCourse, activeStateJson, expiresAt, now, existing.code).run();

        if (env?.PAD_ROOMS && cleanedState) {
          try {
            const stub = env.PAD_ROOMS.get(env.PAD_ROOMS.idFromName(String(existing.code)));
            await stub.fetch('https://pad-room.internal/context', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ activeState: cleanedState.state }),
            });
          } catch {}
        }

        return reply({
          ok: true,
          code: String(existing.code),
          hostToken,
          pushKey,
          reused: true,
          pushKeyPreserved: keepPushKey,
          expiresAt,
          accountPaired: true,
        }, 201);
      }
    }

    const pushKey = randomHex(16);
    const pushHash = await digest(pushKey);

    let code = '';
    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = randomPadCode();
      const res = await db.prepare(`
        INSERT OR IGNORE INTO pad_sessions (
          code, host_hash, push_hash, active_title, active_course, active_state_json,
          snap_seq, snap_data, snap_name, snap_at, action_seq, action_json,
          created_at, expires_at, profile_id, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, '', '', 0, 0, '', ?, ?, ?, ?)
      `).bind(candidate, hostHash, pushHash, activeTitle, activeCourse, activeStateJson, now, expiresAt, profileId, now).run();
      if (res.meta?.changes) {
        code = candidate;
        break;
      }
    }
    if (!code) return reply({ error: 'Could not allocate pairing code. Try again.' }, 503);
    return reply({
      ok: true,
      code,
      hostToken,
      pushKey,
      expiresAt,
      accountPaired: Boolean(profileId),
    }, 201);
  }

  // 1a. Read-only account session status for PC -> Tablet Continuity Handoff (NEVER rotates push_hash!)
  if (path === '/pad/account-status') {
    if (!profile?.id) {
      return reply({ error: 'Sign in to check active Live Pad sessions.' }, 401);
    }
    const match = await db.prepare(`
      SELECT code, active_title, active_course, updated_at, expires_at
      FROM pad_sessions
      WHERE profile_id = ? AND expires_at > ?
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 1
    `).bind(profile.id, now).first();
    if (!match) {
      return reply({
        ok: true,
        hasActivePc: false,
        hostOnline: false,
        padOnline: false,
        code: '',
        activeTitle: '',
        activeCourse: '',
        updatedAt: 0,
        nickname: String(profile.nickname || ''),
      });
    }
    let hostOnline = false;
    let padOnline = false;
    let companionOnline = false;
    if (env?.PAD_ROOMS) {
      try {
        const stub = env.PAD_ROOMS.get(env.PAD_ROOMS.idFromName(String(match.code)));
        const presRes = await stub.fetch('https://pad-room.internal/presence', { method: 'GET' });
        if (presRes && presRes.ok) {
          const peers = await presRes.json().catch(() => null);
          hostOnline = Number(peers?.host || 0) > 0;
          padOnline = Number(peers?.pad || 0) > 0;
          companionOnline = Number(peers?.companion || 0) > 0;
        }
      } catch {}
    }
    return reply({
      ok: true,
      hasActivePc: true,
      hostOnline,
      padOnline,
      companionOnline,
      code: String(match.code),
      activeTitle: String(match.active_title || ''),
      activeCourse: String(match.active_course || ''),
      updatedAt: Number(match.updated_at || 0),
      expiresAt: Number(match.expires_at || 0),
      nickname: String(profile.nickname || ''),
    });
  }

  // 1b. Zero-QR same-account tablet auto-pair (requires authenticated Study-OS profile)
  if (path === '/pad/auto-pair') {
    if (!profile?.id) {
      return reply({ error: 'Sign in on your tablet to auto-pair with your PC.' }, 401);
    }
    const match = await db.prepare(`
      SELECT code, active_title, active_course, active_state_json, expires_at
      FROM pad_sessions
      WHERE profile_id = ? AND expires_at > ?
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 1
    `).bind(profile.id, now).first();
    if (!match) {
      return reply({
        ok: true,
        waitingForPc: true,
        nickname: String(profile.nickname || ''),
      });
    }
    const pushKey = randomHex(16);
    const pushHash = await digest(pushKey);
    const nextExpires = now + PAD_TTL_MS;
    await db.prepare(`
      UPDATE pad_sessions SET push_hash = ?, expires_at = ?, updated_at = ? WHERE code = ?
    `).bind(pushHash, nextExpires, now, match.code).run();

    return reply({
      ok: true,
      waitingForPc: false,
      code: String(match.code),
      pushKey,
      nickname: String(profile.nickname || ''),
      activeTitle: String(match.active_title || ''),
      activeCourse: String(match.active_course || ''),
      activeState: parseJsonSafe(match.active_state_json),
      expiresAt: nextExpires,
    });
  }

  const code = cleanPadCode(data.code);
  if (!code) return reply({ error: 'Invalid pairing code.' }, 400);

  const row = await db.prepare(`
    SELECT code, host_hash, push_hash, profile_id, active_title, active_course, active_state_json,
           snap_seq, snap_data, snap_name, snap_at, action_seq, action_json, updated_at, expires_at
    FROM pad_sessions WHERE code = ? AND expires_at > ?
  `).bind(code, now).first();
  if (!row) return reply({ error: 'Pairing session expired. Generate a new QR code on your laptop.' }, 404);

  // 1c. Mint short-lived single-use WebSocket ticket for real-time PadRoomDO upgrade
  if (path === '/pad/ws-ticket') {
    const hostToken = typeof data.hostToken === 'string' ? data.hostToken.trim() : '';
    const bodyKey = typeof data.pushKey === 'string' && data.pushKey.trim()
      ? data.pushKey.trim()
      : (typeof data.key === 'string' && data.key.trim() ? data.key.trim() : '');
    const pushKey = bodyKey || String(request.headers.get('X-Pad-Key') || '').trim();
    const requestedRole = typeof data.role === 'string' ? data.role.trim().toLowerCase() : '';
    let role = '';
    if (requestedRole === 'companion') {
      if (hostToken) {
        if (!PAD_HEX_KEY_RE.test(hostToken) || !equalProof(row.host_hash, await digest(hostToken))) {
          return reply({ error: 'Unauthorized companion session.' }, 403);
        }
        role = 'companion';
      } else if (pushKey) {
        if (!PAD_HEX_KEY_RE.test(pushKey) || !equalProof(row.push_hash, await digest(pushKey))) {
          return reply({ error: 'Invalid companion pairing key.' }, 403);
        }
        role = 'companion';
      } else if (profile?.id) {
        if (!row.profile_id || row.profile_id !== profile.id) {
          return reply({ error: 'Unauthorized companion account.' }, 403);
        }
        role = 'companion';
      } else {
        return reply({ error: 'Missing room key or account authentication.' }, 401);
      }
    } else if (hostToken) {
      if (!PAD_HEX_KEY_RE.test(hostToken) || !equalProof(row.host_hash, await digest(hostToken))) {
        return reply({ error: 'Unauthorized host session.' }, 403);
      }
      role = 'host';
    } else if (pushKey) {
      if (!PAD_HEX_KEY_RE.test(pushKey) || !equalProof(row.push_hash, await digest(pushKey))) {
        return reply({ error: 'Invalid pairing link. Re-scan the QR code on your laptop.' }, 403);
      }
      role = 'pad';
    } else {
      return reply({ error: 'Missing hostToken or pushKey.' }, 401);
    }

    if (!env?.PAD_ROOMS) {
      return reply({ ok: true, wsSupported: false });
    }

    const ticket = randomHex(16);
    const activeState = parseJsonSafe(row.active_state_json);
    const stub = env.PAD_ROOMS.get(env.PAD_ROOMS.idFromName(code));
    const doRes = await stub.fetch('https://pad-room.internal/ticket', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role,
        ticket,
        ...(activeState ? { activeState } : {}),
      }),
    });
    if (!doRes || !doRes.ok) {
      return reply({ error: 'Could not initialize real-time pad room.' }, 503);
    }
    return reply({
      ok: true,
      wsSupported: true,
      wsPath: '/pad/ws',
      code,
      role,
      ticket,
      expiresIn: 60,
    });
  }

  // 2. Host updates the active exercise state displayed on the paired tablet (sliding 30-day TTL)
  if (path === '/pad/context') {
    const hostToken = typeof data.hostToken === 'string' ? data.hostToken.trim() : '';
    if (!PAD_HEX_KEY_RE.test(hostToken) || !equalProof(row.host_hash, await digest(hostToken))) {
      return reply({ error: 'Unauthorized host session.' }, 403);
    }
    let activeStateJson = String(row.active_state_json || '');
    let cleanedState = null;
    if (data.activeState === null) {
      activeStateJson = '';
    } else if (data.activeState !== undefined) {
      cleanedState = cleanActiveState(data.activeState);
      activeStateJson = cleanedState ? cleanedState.json : '';
    }
    const activeTitle = cleanText(data.activeTitle || cleanedState?.state?.title, 140);
    const activeCourse = cleanText(data.activeCourse || cleanedState?.state?.course, 48);
    const nextExpires = now + PAD_TTL_MS;
    await db.prepare(`
      UPDATE pad_sessions SET active_title = ?, active_course = ?, active_state_json = ?, expires_at = ? WHERE code = ?
    `).bind(activeTitle, activeCourse, activeStateJson, nextExpires, code).run();
    const profileId = typeof profile?.id === 'string' ? profile.id.trim() : '';
    try {
      await db.prepare(`
        UPDATE pad_sessions
        SET updated_at = ?, profile_id = CASE WHEN profile_id = '' THEN ? ELSE profile_id END
        WHERE code = ?
      `).bind(now, profileId, code).run();
    } catch {}

    if (env?.PAD_ROOMS && (data.activeState !== undefined)) {
      try {
        const stub = env.PAD_ROOMS.get(env.PAD_ROOMS.idFromName(code));
        await stub.fetch('https://pad-room.internal/context', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            activeState: data.activeState === null ? null : (cleanedState ? cleanedState.state : null),
          }),
        });
      } catch {}
    }

    return reply({ ok: true, expiresAt: nextExpires });
  }

  // 3. Host polls for newest snap and/or pad action (both ephemerally cleared on delivery)
  if (path === '/pad/pull') {
    const hostToken = typeof data.hostToken === 'string' ? data.hostToken.trim() : '';
    if (!PAD_HEX_KEY_RE.test(hostToken) || !equalProof(row.host_hash, await digest(hostToken))) {
      return reply({ error: 'Unauthorized host session.' }, 403);
    }
    const after = cleanInt(data.after, 0, Number.MAX_SAFE_INTEGER, 0);
    const afterAction = cleanInt(data.afterAction, 0, Number.MAX_SAFE_INTEGER, 0);
    const snapSeq = Number(row.snap_seq || 0);
    const actionSeq = Number(row.action_seq || 0);

    const hasSnap = snapSeq > after && Boolean(row.snap_data);
    const hasAction = actionSeq > afterAction && Boolean(row.action_json);
    const parsedAction = hasAction ? parseJsonSafe(row.action_json) : null;

    if (hasSnap) {
      await db.prepare(`
        UPDATE pad_sessions SET snap_data = '' WHERE code = ? AND snap_seq = ?
      `).bind(code, snapSeq).run();
    }
    if (hasAction) {
      await db.prepare(`
        UPDATE pad_sessions SET action_json = '' WHERE code = ? AND action_seq = ?
      `).bind(code, actionSeq).run();
    }

    return reply({
      ok: true,
      active: true,
      snapSeq,
      actionSeq,
      expiresAt: Number(row.expires_at),
      snap: hasSnap ? {
        seq: snapSeq,
        dataUrl: String(row.snap_data),
        name: String(row.snap_name || 'ipad-goodnotes.jpg'),
        at: Number(row.snap_at || now),
      } : null,
      action: parsedAction ? { ...parsedAction, seq: actionSeq } : null,
    });
  }

  // 4. Paired tablet checks session status & active laptop question state (sliding 30-day TTL)
  if (path === '/pad/info') {
    const pushKey = typeof data.pushKey === 'string' ? data.pushKey.trim() : '';
    if (!PAD_HEX_KEY_RE.test(pushKey) || !equalProof(row.push_hash, await digest(pushKey))) {
      return reply({ error: 'Invalid pairing link. Re-scan the QR code on your laptop.' }, 403);
    }
    const nextExpires = Math.max(Number(row.expires_at || 0), now + PAD_TTL_MS);
    if (nextExpires - Number(row.expires_at || 0) > 6 * 3600_000) {
      await db.prepare('UPDATE pad_sessions SET expires_at = ? WHERE code = ?').bind(nextExpires, code).run();
    }
    return reply({
      ok: true,
      code: row.code,
      activeTitle: String(row.active_title || ''),
      activeCourse: String(row.active_course || ''),
      activeState: parseJsonSafe(row.active_state_json),
      snapSeq: Number(row.snap_seq || 0),
      actionSeq: Number(row.action_seq || 0),
      expiresAt: nextExpires,
    });
  }

  // 5. Paired tablet pushes an auto-cropped ink / Goodnotes / StarNote image snap (extends 30-day TTL)
  if (path === '/pad/push') {
    const pushKey = typeof data.pushKey === 'string' ? data.pushKey.trim() : '';
    if (!PAD_HEX_KEY_RE.test(pushKey) || !equalProof(row.push_hash, await digest(pushKey))) {
      return reply({ error: 'Invalid pairing link. Re-scan the QR code on your laptop.' }, 403);
    }
    const image = typeof data.image === 'string' ? data.image.trim() : '';
    if (!PAD_IMAGE_RE.test(image)) {
      return reply({ error: 'Image must be a compressed JPEG, PNG, or WebP under 340 KB.' }, 400);
    }
    const name = cleanText(data.name || 'ipad-goodnotes.jpg', 64) || 'ipad-goodnotes.jpg';
    const nextSeq = Number(row.snap_seq || 0) + 1;
    const nextExpires = now + PAD_TTL_MS;
    await db.prepare(`
      UPDATE pad_sessions
      SET snap_seq = ?, snap_data = ?, snap_name = ?, snap_at = ?, expires_at = ?
      WHERE code = ?
    `).bind(nextSeq, image, name, now, nextExpires, code).run();
    try {
      await db.prepare('UPDATE pad_sessions SET updated_at = ? WHERE code = ?').bind(now, code).run();
    } catch {}

    // Real-time HTTP -> PadRoomDO bridge so WS-connected PCs receive HTTP-fallback snaps immediately (<20ms)
    if (env?.PAD_ROOMS) {
      try {
        const stub = env.PAD_ROOMS.get(env.PAD_ROOMS.idFromName(code));
        await stub.fetch('https://pad-room.internal/snap', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataUrl: image,
            name,
            autoOcr: Boolean(data.autoOcr),
            questionId: cleanText(data.questionId, 120),
            qKey: cleanText(data.qKey, 120),
            at: now,
            snapSeq: nextSeq,
          }),
        });
      } catch {}
    }

    return reply({ ok: true, snapSeq: nextSeq, expiresAt: nextExpires });
  }

  // 6. Paired tablet sends bidirectional command to laptop (select_mcq, prev, next; extends 30-day TTL)
  if (path === '/pad/action') {
    const pushKey = typeof data.pushKey === 'string' ? data.pushKey.trim() : '';
    if (!PAD_HEX_KEY_RE.test(pushKey) || !equalProof(row.push_hash, await digest(pushKey))) {
      return reply({ error: 'Invalid pairing link. Re-scan the QR code on your laptop.' }, 403);
    }
    const type = typeof data.type === 'string' ? data.type.trim() : '';
    if (!PAD_ACTION_TYPES.has(type)) {
      return reply({ error: 'Invalid pad action type.' }, 400);
    }
    const actionPayload = { type, at: now };
    if (type === 'select_mcq') {
      if (typeof data.displayIndex !== 'number' || !Number.isSafeInteger(data.displayIndex) || data.displayIndex < 0 || data.displayIndex > 9) {
        return reply({ error: 'Invalid MCQ option index.' }, 400);
      }
      actionPayload.displayIndex = data.displayIndex;
    }
    if (type === 'jump_to') {
      if (typeof data.index !== 'number' || !Number.isSafeInteger(data.index) || data.index < 0 || data.index > 999) {
        return reply({ error: 'Invalid question jump index.' }, 400);
      }
      actionPayload.index = data.index;
    }
    const questionId = cleanText(data.questionId, 120);
    if (questionId) actionPayload.questionId = questionId;
    const qKey = cleanText(data.qKey, 120);
    if (qKey) actionPayload.qKey = qKey;
    if (typeof data.flagged === 'boolean') actionPayload.flagged = data.flagged;
    if (typeof data.open === 'boolean') actionPayload.open = data.open;

    const nextActionSeq = Number(row.action_seq || 0) + 1;
    const nextExpires = now + PAD_TTL_MS;
    await db.prepare(`
      UPDATE pad_sessions
      SET action_seq = ?, action_json = ?, expires_at = ?
      WHERE code = ?
    `).bind(nextActionSeq, JSON.stringify(actionPayload), nextExpires, code).run();
    try {
      await db.prepare('UPDATE pad_sessions SET updated_at = ? WHERE code = ?').bind(now, code).run();
    } catch {}

    // Real-time HTTP -> PadRoomDO bridge so WS-connected PCs never miss HTTP-fallback Pad actions!
    if (env?.PAD_ROOMS) {
      try {
        const stub = env.PAD_ROOMS.get(env.PAD_ROOMS.idFromName(code));
        await stub.fetch('https://pad-room.internal/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: { ...actionPayload, seq: nextActionSeq },
            actionSeq: nextActionSeq,
          }),
        });
      } catch {}
    }

    return reply({ ok: true, actionSeq: nextActionSeq, expiresAt: nextExpires });
  }

  return reply({ error: 'Unknown pad relay endpoint.' }, 404);
}
