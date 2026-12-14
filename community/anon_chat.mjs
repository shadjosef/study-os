/**
 * Study-OS 2-Layer Discord-Style Community Chat, Anonymous E2EE DMs, File Sharing & Moderation.
 *
 * Security & Privacy Guarantees:
 * - Anonymous global messages (`is_anon = 1`) NEVER expose `sender` (`profile_id`), real `nickname`,
 *   or real `avatar` to non-admin clients. Every signed-in account receives a rotating weekly
 *   anonymous handle (e.g. `Anon Owl #482`) derived server-side via SHA-256.
 * - Clicking "DM Anon" starts/resumes an opaque `anon_dm_threads` row where NEITHER user sees the
 *   other's real `profile_id` or real `nickname` unless BOTH opt into mutual reveal.
 * - Anonymous DMs support client-side ECDH P-256 + AES-GCM-256 End-to-End Encryption for both
 *   messages and shared files (<= 1.5 MB, safe MIME allowlist, 7-day auto-expiry).
 * - Accountability: every anonymous message & DM maps server-side to the authenticated `profile_id`,
 *   so admins can mute (1h/24h/7d) or permanently ban the underlying real account from all chat,
 *   and any student can report or silently block an anonymous peer's real account without ever
 *   seeing who they are.
 * - Mild Norwegian + English filter: allows casual student venting (`faen`, `helvete`, `shit`,
 *   `damn`, `fuck`), gently masks heavy targeted slurs, and hard-blocks hate slurs & self-harm/violence threats.
 */

const idPattern = /^[0-9a-f-]{36}$/;
const encoder = new TextEncoder();

const ANON_ANIMALS = [
  { name: 'Owl', icon: '🦉', color: '#0f766e' },
  { name: 'Fox', icon: '🦊', color: '#c2410c' },
  { name: 'Lynx', icon: '🐱', color: '#4338ca' },
  { name: 'Wolf', icon: '🐺', color: '#1d4ed8' },
  { name: 'Hawk', icon: '🦅', color: '#047857' },
  { name: 'Bear', icon: '🐻', color: '#92400e' },
  { name: 'Otter', icon: '🦦', color: '#0369a1' },
  { name: 'Raven', icon: '🐦', color: '#6d28d9' },
  { name: 'Deer', icon: '🦌', color: '#b45309' },
  { name: 'Orca', icon: '🐋', color: '#0e7490' },
  { name: 'Seal', icon: '🦭', color: '#334155' },
  { name: 'Moose', icon: '🫎', color: '#7c2d12' },
  { name: 'Puffin', icon: '🐧', color: '#0f766e' },
  { name: 'Panda', icon: '🐼', color: '#374151' },
  { name: 'Falcon', icon: '🪶', color: '#4f46e5' },
  { name: 'Husky', icon: '🐺', color: '#1e40af' },
];

const SAFE_ATTACHMENT_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/x-python',
  'application/json',
  'application/octet-stream', // allowed only when is_encrypted = 1
]);

const MAX_ATTACHMENT_BYTES = 1_500_000;
const ATTACHMENT_TTL_MS = 7 * 86_400_000;

// Severe hate speech, self-harm encouragement, and explicit violence threats -> hard-block
const HARD_BLOCK_PATTERNS = [
  /\b(?:n[i1!]gg[ae3]r|n[i1!]gg[ae3]s|f[a4@]gg?[o0]t|k[i1!]ke|tr[a4@]nny|ch[i1!]nk|sp[i1!]c)\b/i,
  /\b(?:svarting|pakkis|j[øo]dej[æa]vel|negerj[æa]vel|soperj[æa]vel|h[o0]m[o0]j[æa]vel)\b/i,
  /\b(?:kill\s+your\s*self|kys\b|go\s+die\b|ta\s+livet\s+ditt|heng\s+deg\s+selv|drep\s+deg\s+selv)\b/i,
  /\b(?:skal\s+drepe\s+deg|bombe\s+skolen|shoot\s+up\s+(?:the\s+)?school)\b/i,
];

// Heavy targeted insults (NO + EN) -> gentle star-masking (`f****`), NOT blocking normal venting!
// Casual venting like `faen`, `helvete`, `shit`, `damn`, `fuck`, `crap`, `hell` passes completely untouched.
const SOFT_MASK_RE = /\b(cunt|whore|slut|r[e3]t[a4]rd(?:ed)?|fitte(?:tryne|h[øo]l)?|hore(?:unge)?|tilbakest[åa]ende|kuktryne|rassh[øo]l)\b/gi;

let anonChatSchemaReady = false;

export function resetAnonChatSchemaCacheForTest() {
  anonChatSchemaReady = false;
}

export function filterChatText(raw) {
  const input = String(raw || '').replace(/\u0000/g, '').trim();
  if (!input) return { ok: true, blocked: false, masked: false, text: '' };

  for (const re of HARD_BLOCK_PATTERNS) {
    if (re.test(input)) {
      return {
        ok: false,
        blocked: true,
        masked: false,
        text: '',
        reason: 'Message blocked by community safety filter (hate speech or threats are not allowed).',
      };
    }
  }

  let masked = false;
  const cleaned = input.replace(SOFT_MASK_RE, (match) => {
    masked = true;
    if (match.length <= 2) return '*'.repeat(match.length);
    return match[0] + '*'.repeat(match.length - 1);
  });

  return { ok: true, blocked: false, masked, text: cleaned };
}

function isoWeekBucket(now = Date.now()) {
  const d = new Date(now);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export async function deriveAnonIdentity(profileId, now = Date.now(), secretSalt = '') {
  const week = isoWeekBucket(now);
  const material = `studyos-anon-v1|${week}|${secretSalt || 'eu-d1'}|${String(profileId || '')}`;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(material)));
  const animal = ANON_ANIMALS[hash[0] % ANON_ANIMALS.length];
  const tagNum = ((hash[1] << 8) | hash[2]) % 900 + 100; // 100..999
  return {
    handle: `Anon ${animal.name} #${tagNum}`,
    icon: animal.icon,
    color: animal.color,
    week,
  };
}

export async function ensureAnonChatTables(db) {
  if (anonChatSchemaReady || !db) return;
  try {
    const ddl = [
      `CREATE TABLE IF NOT EXISTS user_e2ee_keys (
        profile_id TEXT PRIMARY KEY,
        pub_jwk TEXT NOT NULL,
        fingerprint TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS anon_dm_threads (
        id TEXT PRIMARY KEY,
        pair_key TEXT UNIQUE NOT NULL,
        user_a TEXT NOT NULL,
        user_b TEXT NOT NULL,
        alias_a TEXT NOT NULL,
        alias_b TEXT NOT NULL,
        color_a TEXT NOT NULL DEFAULT '#0f766e',
        color_b TEXT NOT NULL DEFAULT '#4f46e5',
        reveal_a INTEGER NOT NULL DEFAULT 0,
        reveal_b INTEGER NOT NULL DEFAULT 0,
        source_msg_id TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_anon_dm_threads_a ON anon_dm_threads(user_a, updated_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_anon_dm_threads_b ON anon_dm_threads(user_b, updated_at DESC)`,
      `CREATE TABLE IF NOT EXISTS anon_dm_messages (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        sender TEXT NOT NULL,
        is_encrypted INTEGER NOT NULL DEFAULT 1,
        ciphertext TEXT NOT NULL,
        iv TEXT NOT NULL DEFAULT '',
        sender_pub_jwk TEXT NOT NULL DEFAULT '',
        reply_to_id TEXT NOT NULL DEFAULT '',
        attachment_id TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_anon_dm_messages_thread ON anon_dm_messages(thread_id, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS chat_attachments (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        scope TEXT NOT NULL,
        thread_id TEXT NOT NULL DEFAULT '',
        filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        is_encrypted INTEGER NOT NULL DEFAULT 0,
        iv TEXT NOT NULL DEFAULT '',
        data_b64 TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_chat_attachments_expires ON chat_attachments(expires_at)`,
      `CREATE INDEX IF NOT EXISTS idx_chat_attachments_thread ON chat_attachments(thread_id, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS chat_moderation (
        profile_id TEXT PRIMARY KEY,
        muted_until INTEGER NOT NULL DEFAULT 0,
        banned INTEGER NOT NULL DEFAULT 0,
        reason TEXT NOT NULL DEFAULT '',
        moderated_by TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS chat_reports (
        id TEXT PRIMARY KEY,
        reporter TEXT NOT NULL,
        target_profile TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'global',
        message_id TEXT NOT NULL DEFAULT '',
        thread_id TEXT NOT NULL DEFAULT '',
        reason TEXT NOT NULL DEFAULT '',
        excerpt TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open',
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_chat_reports_status ON chat_reports(status, created_at DESC)`,
      `CREATE TABLE IF NOT EXISTS chat_reactions (
        scope TEXT NOT NULL,
        message_id TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        emoji TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (scope, message_id, profile_id, emoji)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_chat_reactions_scope_time ON chat_reactions(scope, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_chat_reactions_msg ON chat_reactions(scope, message_id)`,
    ];
    for (const s of ddl) {
      await db.prepare(s).run().catch(() => {});
    }
    // Additive column upgrades on chat_messages (ignore duplicate-column errors cleanly)
    const alters = [
      "ALTER TABLE chat_messages ADD COLUMN is_anon INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE chat_messages ADD COLUMN anon_handle TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE chat_messages ADD COLUMN anon_color TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE chat_messages ADD COLUMN reply_to_id TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE chat_messages ADD COLUMN attachment_id TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE chat_messages ADD COLUMN deleted_at INTEGER NOT NULL DEFAULT 0",
    ];
    for (const a of alters) {
      await db.prepare(a).run().catch(() => {});
    }
    anonChatSchemaReady = true;
  } catch {}
}

const VALID_REACTION_RE = /^[\p{Extended_Pictographic}\uFE0F\u200D\u{1F3FB}-\u{1F3FF}0-9#*]{1,14}$/u;

export function cleanReactionEmoji(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > 16) return '';
  if (!VALID_REACTION_RE.test(s)) return '';
  // Must contain at least one pictographic emoji code point
  if (!/\p{Extended_Pictographic}/u.test(s)) return '';
  return s;
}

export async function fetchReactionsMap(db, scope, messageIds, meId, sinceTs = 0) {
  const out = new Map();
  if (!db || !Array.isArray(messageIds) || !messageIds.length) return out;
  await ensureAnonChatTables(db);
  const idSet = new Set(messageIds.map((id) => String(id || '')).filter(Boolean));
  if (!idSet.size) return out;
  const minTs = Math.max(0, Number(sinceTs || 0) - 60_000);
  const res = await db.prepare(
    'SELECT message_id AS messageId, emoji, profile_id AS profileId FROM chat_reactions WHERE scope = ? AND created_at >= ? ORDER BY created_at ASC LIMIT 1200'
  ).bind(scope, minTs).all().catch(() => ({ results: [] }));
  const grouped = new Map(); // msgId -> Map(emoji -> { count, me })
  for (const r of (res?.results || [])) {
    const mid = String(r.messageId || '');
    if (!idSet.has(mid)) continue;
    const em = String(r.emoji || '');
    if (!em) continue;
    let emMap = grouped.get(mid);
    if (!emMap) {
      emMap = new Map();
      grouped.set(mid, emMap);
    }
    let entry = emMap.get(em);
    if (!entry) {
      entry = { emoji: em, count: 0, me: false };
      emMap.set(em, entry);
    }
    entry.count += 1;
    if (String(r.profileId || '') === String(meId || '')) entry.me = true;
  }
  for (const [mid, emMap] of grouped.entries()) {
    out.set(mid, [...emMap.values()]);
  }
  return out;
}

// 35 live-verified iconic Discord / Study / Meme reaction GIFs (zero-key instant fallback when KLIPY_API_KEY/GIPHY_API_KEY not yet set)
const CURATED_GIFS = [
  { id: '3o7abKhOpu0NwenH3O', title: 'Big Brain Genius', cat: 'study', tags: ['study', 'smart', 'brain', 'exam', 'genius', 'trending', 'mind'] },
  { id: 'd3mlE7uhX8KFgEmY', title: 'Think About It', cat: 'study', tags: ['smart', 'think', 'study', 'brain', 'genius', 'trending', 'big brain'] },
  { id: 'WRQBXSCnEFJIuxktnw', title: 'Math Equations Confused', cat: 'study', tags: ['math', 'confused', 'study', 'exam', 'calculus', 'trending'] },
  { id: '3o7btPCcdNniyf0ArS', title: 'Calculating Math', cat: 'study', tags: ['math', 'thinking', 'study', 'exam', 'confused', 'trending'] },
  { id: 'JIX9t2j0ZTN9S', title: 'Cat Typing Fast', cat: 'study', tags: ['typing', 'coding', 'study', 'grind', 'cat', 'trending', 'work'] },
  { id: '13HgwGsXF0aiGY', title: 'Hacker Grinding', cat: 'study', tags: ['coding', 'typing', 'study', 'grind', 'hype', 'work'] },
  { id: '3oKIPnAiaMCws8nOsE', title: 'Cat Working Hard', cat: 'study', tags: ['cat', 'study', 'work', 'coding', 'grind', 'exam'] },
  { id: '3oEjI6SIIHBdRxXI40', title: 'Brain Loading Buffering', cat: 'study', tags: ['loading', 'wait', 'brain', 'study', 'confused', 'exam'] },
  { id: 'l0MYt5jPR6QX5pnqM', title: 'Party Celebration W', cat: 'hype', tags: ['hype', 'win', 'celebrate', 'party', 'w', 'trending', 'lets go'] },
  { id: 'IwAZ6dvvvaTtdI8SD5', title: 'Michael Scott Celebrate', cat: 'hype', tags: ['hype', 'win', 'office', 'yes', 'w', 'party', 'trending'] },
  { id: '3o7TKMt1VVNkHV2PaE', title: 'Excited Dance', cat: 'hype', tags: ['hype', 'happy', 'dance', 'w', 'win', 'lets go'] },
  { id: 'artj92V8o75VPL7AeQ', title: 'Confetti Celebration', cat: 'hype', tags: ['win', 'w', 'hype', 'grade', 'exam', 'congrats', 'party'] },
  { id: 'QMHoU66sBXqqLqYvGO', title: 'This Is Fine Fire', cat: 'cooked', tags: ['cooked', 'fine', 'fire', 'exam', 'pain', 'trending', 'panic'] },
  { id: 'l46CyJmS9KUbokzsI', title: 'Brain Empty', cat: 'cooked', tags: ['cooked', 'dumb', 'brain', 'exam', 'lol', 'pain', 'trending'] },
  { id: 'ISOckXUybVfQ4', title: 'Exam Pain Crying', cat: 'cooked', tags: ['pain', 'cooked', 'sad', 'cry', 'exam', 'fail'] },
  { id: '1BXa2alBjrCXC', title: 'Dramatic Crying', cat: 'cooked', tags: ['cooked', 'pain', 'cry', 'exam', 'sad', 'sob'] },
  { id: '3og0IPxMM0erATueVW', title: 'Exhausted Studying', cat: 'cooked', tags: ['tired', 'sleep', 'late', 'night', 'study', 'pain', 'cooked'] },
  { id: 'xUPGcguWZHRC2HyBRS', title: 'Need Coffee', cat: 'cooked', tags: ['coffee', 'late', 'night', 'study', 'tired', 'morning'] },
  { id: '26ufdipQqU2lhNA4g', title: 'Mind Blown Explosion', cat: 'mind', tags: ['mind', 'blown', 'woah', 'shocked', 'trending', 'brain'] },
  { id: 'xT0xeJpnrWC4XWblEk', title: 'Cosmic Mind Blown', cat: 'mind', tags: ['mind', 'blown', 'galaxy', 'brain', 'study', 'genius'] },
  { id: 'l3q2K5jinAlChoCLS', title: 'Blinking Guy Shocked', cat: 'lol', tags: ['what', 'confused', 'shocked', 'lol', 'react', 'trending', 'bruh'] },
  { id: 'ukGm72ZLZvYfS', title: 'WTF Blinking', cat: 'lol', tags: ['wtf', 'what', 'confused', 'lol', 'react', 'trending', 'bruh'] },
  { id: '10JhviFuU2gWD6', title: 'Laughing Hysterically', cat: 'lol', tags: ['lol', 'laugh', 'haha', 'funny', 'trending', 'lmao'] },
  { id: 'CoDp6NnSmItoY', title: 'Giggling Laugh', cat: 'lol', tags: ['lol', 'laugh', 'haha', 'funny', 'cheeky'] },
  { id: 'l0HlvtIPzPdt2usKs', title: 'Skeptical Sipping', cat: 'lol', tags: ['sus', 'hmm', 'doubt', 'lol', 'react', 'tea', 'cheeky'] },
  { id: '26BRuo6sLetdllPAQ', title: 'Waiting Patiently', cat: 'lol', tags: ['wait', 'waiting', 'bored', 'exam', 'patience'] },
  { id: '111ebonMs90YLu', title: 'Thumbs Up Approved', cat: 'respect', tags: ['respect', 'gg', 'nice', 'yes', 'ok', 'trending', 'good'] },
  { id: 'BPJmthQ3YRwD6QqcVD', title: 'Gatsby Cheers Toast', cat: 'respect', tags: ['respect', 'cheers', 'gg', 'congrats', 'w', 'trending', 'salute'] },
  { id: '3o7TKF1fSIs1R19B8k', title: 'My Man Respect', cat: 'respect', tags: ['respect', 'gg', 'my man', 'nice', 'w', 'trending', 'salute'] },
  { id: 'NEvPzZ8bd1V4Y', title: 'Nodding Approval', cat: 'respect', tags: ['respect', 'yes', 'nod', 'agree', 'gg', 'trending', 'valid'] },
  { id: 'g9582DNuQppxC', title: 'Applause Slow Clap', cat: 'respect', tags: ['respect', 'clap', 'gg', 'bravo', 'win', 'goat'] },
  { id: 'tIeCLkB8geYtW', title: 'Thumbs Up Sheep', cat: 'respect', tags: ['ok', 'nice', 'gg', 'respect', 'yes', 'valid'] },
  { id: '3o6Zt6KHxJTbXCnSvu', title: 'Thank You Bow', cat: 'respect', tags: ['thanks', 'ty', 'respect', 'gg', 'appreciate'] },
  { id: '3oriO0OEd9QIDdllqo', title: 'Cute Cat Waving Hi', cat: 'lol', tags: ['hi', 'hello', 'hey', 'cute', 'cat', 'trending', 'wave'] },
  { id: 'Cmr1OMJ2FN0B2', title: 'Penguin Waving Hello', cat: 'lol', tags: ['hi', 'hello', 'hey', 'penguin', 'wave'] },
].map((g) => ({
  id: g.id,
  title: g.title,
  category: g.cat,
  tags: g.tags,
  url: `https://media.giphy.com/media/${g.id}/giphy.webp`,
  previewUrl: `https://media.giphy.com/media/${g.id}/200w.webp`,
  width: 240,
  height: 180,
}));

const SEVEN_TV_GQL_URL = 'https://api.7tv.app/v3/gql';
const SEVEN_TV_DISALLOWED_FLAGS = (1 << 16) | (1 << 17) | (1 << 19); // NSFW sexual, epilepsy, disallowed
const EXPLICIT_7TV_NAME_RE = /(?:^|[^a-z])(porn|nsfw|hentai|nude|booba|boobs|tits|cock|dick|penis|pussy|vagina|cum|jizz|gore|nigg|faggot|retard|rape|hitler|nazi)(?:$|[^a-z])/i;
const SEVEN_TV_CAT_QUERY = {
  study: 'study',
  hype: 'hype',
  cooked: 'cooked',
  lol: 'laugh',
  respect: 'salute',
  druski: 'druski',
  speed: 'ishowspeed',
  lebron: 'lebron',
};

function getGifEdgeCache() {
  try {
    return typeof caches !== 'undefined' && caches?.default ? caches.default : null;
  } catch {
    return null;
  }
}

function buildGifCacheKey({ q, category, page, providerHint }) {
  const u = new URL('https://studyos.internal/chat/gifs');
  u.searchParams.set('v', '2');
  u.searchParams.set('p', providerHint);
  if (q) u.searchParams.set('q', q.toLowerCase());
  if (category) u.searchParams.set('c', category.toLowerCase());
  u.searchParams.set('pg', String(page));
  return new Request(u.toString(), { method: 'GET' });
}

function filterCuratedGifs({ query = '', cat = '' } = {}) {
  let items = CURATED_GIFS;
  if (query) {
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    items = CURATED_GIFS.filter((g) => {
      const hay = `${g.title} ${g.category} ${g.tags.join(' ')}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
    if (!items.length) {
      items = CURATED_GIFS.filter((g) => {
        const hay = `${g.title} ${g.category} ${g.tags.join(' ')}`.toLowerCase();
        return tokens.some((t) => hay.includes(t));
      });
    }
  } else if (cat && cat !== 'trending' && cat !== 'all') {
    items = CURATED_GIFS.filter((g) => g.category === cat || g.tags.includes(cat));
  } else {
    items = CURATED_GIFS.filter((g) => g.tags.includes('trending')).concat(
      CURATED_GIFS.filter((g) => !g.tags.includes('trending'))
    );
  }
  return items;
}

async function fetch7tvAnimatedGifs({ query = '', cat = '', page = 1 } = {}) {
  const effectiveQ = query || SEVEN_TV_CAT_QUERY[cat] || '';
  const sevenCat = !effectiveQ && cat === 'fresh' ? 'TRENDING_WEEK' : 'TOP';
  const reqLimit = 36;
  const gqlQuery = `query($q:String!,$p:Int!,$lim:Int!){emotes(query:$q,page:$p,limit:$lim,sort:{value:"popularity",order:DESCENDING},filter:{animated:true,category:${sevenCat}}){count items{id name listed flags animated host{url files{name width height format}}}}}`;
  const res = await fetch(SEVEN_TV_GQL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: gqlQuery, variables: { q: effectiveQ, p: page, lim: reqLimit } }),
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(3500) : undefined,
  });
  if (!res || !res.ok) return null;
  const body = await res.json();
  const emotes = body?.data?.emotes;
  const rawItems = Array.isArray(emotes?.items) ? emotes.items : [];
  const total = Number(emotes?.count || rawItems.length || 0);
  const seen = new Set();
  const items = [];
  for (const r of rawItems) {
    if (!r || !r.id || r.listed === false) continue;
    const flags = Number(r.flags || 0);
    if ((flags & SEVEN_TV_DISALLOWED_FLAGS) !== 0) continue;
    const name = String(r.name || 'GIF').trim().slice(0, 64);
    if (!name || EXPLICIT_7TV_NAME_RE.test(name)) continue;
    const rawHost = String(r?.host?.url || '').trim();
    if (!rawHost) continue;
    const base = rawHost.startsWith('//') ? `https:${rawHost}` : rawHost;
    if (!/^https:\/\/cdn\.7tv\.app\/emote\/[A-Za-z0-9_-]+$/i.test(base)) continue;
    const files = Array.isArray(r?.host?.files) ? r.host.files : [];
    const webps = files.filter((f) => String(f?.format || '').toUpperCase() === 'WEBP' && /\.webp$/i.test(String(f?.name || '')));
    const byName = new Map(webps.map((f) => [String(f.name).toLowerCase(), f]));
    const prevFile = byName.get('2x.webp') || byName.get('3x.webp') || byName.get('1x.webp') || webps[0] || { name: '2x.webp', width: 128, height: 128 };
    const fullFile = byName.get('4x.webp') || byName.get('3x.webp') || byName.get('2x.webp') || prevFile;
    const url = `${base}/${fullFile.name}`;
    const previewUrl = `${base}/${prevFile.name}`;
    if (seen.has(url)) continue;
    seen.add(url);
    items.push({
      id: `7tv:${String(r.id)}`,
      title: name,
      url,
      previewUrl,
      width: Math.max(48, Number(fullFile.width || prevFile.width || 160) || 160),
      height: Math.max(48, Number(fullFile.height || prevFile.height || 128) || 128),
    });
    if (items.length >= 24) break;
  }
  if (!items.length) return null;
  return {
    provider: '7tv',
    liveSearchReady: true,
    page,
    total,
    hasMore: page < 15 && page * reqLimit < total,
    items,
  };
}

export async function searchChatGifsBackend({ q = '', category = '', page = 1, env = {} }) {
  const query = String(q || '').trim().slice(0, 80);
  const cat = String(category || '').trim().toLowerCase().slice(0, 24);
  const safePage = Math.max(1, Math.min(20, Math.floor(Number(page || 1) || 1)));
  const klipyKey = String(env?.KLIPY_API_KEY || '').trim();
  const giphyKey = String(env?.GIPHY_API_KEY || '').trim();
  const disable7tv = String(env?.DISABLE_7TV || '') === '1';

  // Tier 1: KLIPY API (Discord's 2026 native GIF engine — free lifetime developer tier)
  if (klipyKey && cat !== 'memes' && cat !== 'fresh') {
    try {
      const searchQ = query || (cat && cat !== 'trending' ? (SEVEN_TV_CAT_QUERY[cat] || cat) : '');
      const endpoint = searchQ
        ? `https://api.klipy.com/api/v1/${encodeURIComponent(klipyKey)}/gifs/search?q=${encodeURIComponent(searchQ)}&per_page=24&page=${safePage}&locale=en_US&content_filter=high`
        : `https://api.klipy.com/api/v1/${encodeURIComponent(klipyKey)}/gifs/trending?per_page=24&page=${safePage}&locale=en_US&content_filter=high`;
      const res = await fetch(endpoint, {
        headers: { Accept: 'application/json' },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(3500) : undefined,
      });
      if (res.ok) {
        const body = await res.json();
        const rows = Array.isArray(body?.data?.data) ? body.data.data : (Array.isArray(body?.data) ? body.data : []);
        const items = rows.map((r) => {
          const hd = r?.file?.hd || {};
          const sm = r?.file?.sm || r?.file?.sd || r?.file?.xs || hd;
          const url = String(hd?.webp?.url || hd?.gif?.url || sm?.gif?.url || '').trim();
          const previewUrl = String(sm?.webp?.url || sm?.gif?.url || hd?.webp?.url || url).trim();
          const w = Number(sm?.webp?.width || sm?.gif?.width || hd?.gif?.width || 240) || 240;
          const h = Number(sm?.webp?.height || sm?.gif?.height || hd?.gif?.height || 180) || 180;
          return url ? { id: String(r.id || r.slug || url), title: String(r.title || 'GIF').slice(0, 64), url, previewUrl, width: w, height: h } : null;
        }).filter(Boolean).slice(0, 24);
        if (items.length) {
          return { provider: 'klipy', liveSearchReady: true, page: safePage, hasMore: items.length >= 20 && safePage < 15, items };
        }
      }
    } catch {}
  }

  // Tier 2: GIPHY API (if configured)
  if (giphyKey && cat !== 'memes' && cat !== 'fresh') {
    try {
      const searchQ = query || (cat && cat !== 'trending' ? (SEVEN_TV_CAT_QUERY[cat] || cat) : '');
      const offset = (safePage - 1) * 24;
      const endpoint = searchQ
        ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(giphyKey)}&q=${encodeURIComponent(searchQ)}&limit=24&offset=${offset}&rating=pg-13`
        : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(giphyKey)}&limit=24&offset=${offset}&rating=pg-13`;
      const res = await fetch(endpoint, {
        headers: { Accept: 'application/json' },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(3500) : undefined,
      });
      if (res.ok) {
        const body = await res.json();
        const rows = Array.isArray(body?.data) ? body.data : [];
        const items = rows.map((r) => {
          const orig = r?.images?.fixed_height || r?.images?.original || {};
          const prev = r?.images?.fixed_width_small || r?.images?.fixed_width || orig;
          const url = String(orig?.webp || orig?.url || '').trim();
          const previewUrl = String(prev?.webp || prev?.url || url).trim();
          return url ? {
            id: String(r.id || url),
            title: String(r.title || 'GIF').slice(0, 64),
            url,
            previewUrl,
            width: Number(prev?.width || 200) || 200,
            height: Number(prev?.height || 150) || 150,
          } : null;
        }).filter(Boolean).slice(0, 24);
        if (items.length) {
          return { provider: 'giphy', liveSearchReady: true, page: safePage, hasMore: items.length >= 20 && safePage < 15, items };
        }
      }
    } catch {}
  }

  // Tier 3: Live 7TV Public Animated WebP Catalog (742,000+ viral memes/Druski/Speed/LeBron/Twitch/Discord GIFs — $0, zero API key)
  if (!disable7tv) {
    try {
      const live7tv = await fetch7tvAnimatedGifs({ query, cat, page: safePage });
      if (live7tv && live7tv.items.length) {
        // On page 1 of study/cooked/hype category tabs, blend 4 iconic Study-OS WebP classics up front
        if (!query && safePage === 1 && (cat === 'study' || cat === 'cooked' || cat === 'hype')) {
          const classics = filterCuratedGifs({ cat }).slice(0, 4);
          return {
            ...live7tv,
            items: classics.concat(live7tv.items).slice(0, 24),
          };
        }
        return live7tv;
      }
    } catch {}
  }

  // Tier 4: Instant Curated WebP Reaction Catalog (always available offline)
  const curatedAll = filterCuratedGifs({ query, cat });
  const start = (safePage - 1) * 24;
  return {
    provider: 'curated',
    liveSearchReady: false,
    page: safePage,
    hasMore: start + 24 < curatedAll.length,
    items: curatedAll.slice(start, start + 24),
  };
}

export async function getChatModerationState(db, profileId, now = Date.now()) {
  if (!db || !profileId) return { blocked: false, banned: false, mutedUntil: 0, reason: '' };
  await ensureAnonChatTables(db);
  const row = await db.prepare(
    'SELECT muted_until, banned, reason FROM chat_moderation WHERE profile_id = ?'
  ).bind(profileId).first().catch(() => null);
  if (!row) return { blocked: false, banned: false, mutedUntil: 0, reason: '' };
  const banned = Number(row.banned || 0) === 1;
  const mutedUntil = Number(row.muted_until || 0);
  const isMuted = mutedUntil > now;
  return {
    blocked: banned || isMuted,
    banned,
    mutedUntil: isMuted ? mutedUntil : 0,
    reason: String(row.reason || ''),
  };
}

function formatModerationError(mod, now) {
  if (mod.banned) {
    return mod.reason
      ? `Your account is banned from Study-OS chat (${mod.reason}).`
      : 'Your account has been banned from Study-OS chat by an admin.';
  }
  const minsLeft = Math.max(1, Math.ceil((mod.mutedUntil - now) / 60_000));
  const dur = minsLeft >= 120 ? `${Math.ceil(minsLeft / 60)}h` : `${minsLeft}m`;
  return mod.reason
    ? `Your account is muted in chat for ${dur} (${mod.reason}).`
    : `Your account is muted in chat for ${dur}.`;
}

function validatePublicJwk(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    if (raw.length > 1024) return null;
    try { obj = JSON.parse(raw); } catch { return null; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  if (obj.kty !== 'EC' || obj.crv !== 'P-256') return null;
  if (typeof obj.x !== 'string' || typeof obj.y !== 'string') return null;
  if (obj.d !== undefined) return null; // NEVER accept private key material!
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(obj.x) || !/^[A-Za-z0-9_-]{32,64}$/.test(obj.y)) return null;
  return JSON.stringify({ kty: 'EC', crv: 'P-256', x: obj.x, y: obj.y, ext: true });
}

function cleanFilename(raw) {
  const s = String(raw || 'file').replace(/[\u0000-\u001f\u007f/\\<>:"|?*]+/g, '_').trim();
  return (s || 'attachment').slice(0, 96);
}

function formatChatPreviewSnippet(raw, maxLen = 90) {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = s.replace(/^>\s*[^:\n]{1,36}:\s*[^\n]{1,120}\n/, '');
  s = s.replace(/\[gif:https:\/\/[^\s\]|]+(?:\|([^\]]{0,80}))?\]/gi, (_m, title) => {
    const clean = String(title || '').trim();
    return clean && clean.toLowerCase() !== 'gif' ? `🎞️ ${clean}` : '🎞️ GIF';
  });
  s = s.replace(/\bhttps:\/\/(?:media\d?\.giphy\.com|i\.giphy\.com|static\.klipy\.com|cdn\.7tv\.app|media1?\.tenor\.com|c\.tenor\.com)\/[^\s<>"']+/gi, '🎞️ GIF');
  return s.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export async function fetchEnrichedGlobalChat(db, me, now, isAdmin = false) {
  await ensureAnonChatTables(db);
  const cutoff = now - 7 * 86_400_000;
  let rows = [];
  try {
    const res = await db.prepare(`
      SELECT c.id, c.sender, p.nickname, p.avatar, c.message, c.created_at AS createdAt,
        COALESCE(c.is_anon, 0) AS isAnon,
        COALESCE(c.anon_handle, '') AS anonHandle,
        COALESCE(c.anon_color, '') AS anonColor,
        COALESCE(c.reply_to_id, '') AS replyToId,
        COALESCE(c.attachment_id, '') AS attachmentId,
        COALESCE(c.deleted_at, 0) AS deletedAt,
        a.filename AS attFilename, a.mime_type AS attMime, a.size_bytes AS attSize,
        COALESCE(a.is_encrypted, 0) AS attEncrypted
      FROM chat_messages c
      JOIN profiles p ON p.id = c.sender
      LEFT JOIN chat_attachments a ON a.id = c.attachment_id AND a.expires_at > ?
      WHERE c.created_at >= ?
        AND COALESCE(c.deleted_at, 0) = 0
        AND NOT EXISTS (
          SELECT 1 FROM blocks WHERE (owner = ? AND blocked = c.sender) OR (blocked = ? AND owner = c.sender)
        )
      ORDER BY c.created_at DESC
      LIMIT 60
    `).bind(now, cutoff, me.id, me.id).all();
    rows = res?.results || [];
  } catch {
    // Fallback for minimal mock DBs without extended columns
    const res = await db.prepare(`
      SELECT c.id, c.sender, p.nickname, p.avatar, c.message, c.created_at AS createdAt
      FROM chat_messages c JOIN profiles p ON p.id = c.sender
      WHERE c.created_at >= ? AND NOT EXISTS (
        SELECT 1 FROM blocks WHERE (owner = ? AND blocked = c.sender) OR (blocked = ? AND owner = c.sender)
      ) ORDER BY c.created_at DESC LIMIT 40
    `).bind(cutoff, me.id, me.id).all().catch(() => ({ results: [] }));
    rows = res?.results || [];
  }

  // Build lookup for quoted reply previews (respecting anonymity!)
  const byId = new Map();
  for (const r of rows) {
    const isAnon = Number(r.isAnon || 0) === 1;
    byId.set(String(r.id), {
      id: String(r.id),
      isAnon,
      author: isAnon ? (String(r.anonHandle || '') || 'Anonymous') : String(r.nickname || 'Student'),
      snippet: formatChatPreviewSnippet(r.message, 90),
    });
  }

  const msgIds = rows.map((r) => String(r.id || '')).filter(Boolean);
  const minCreated = rows.reduce((acc, r) => {
    const ts = Number(r.createdAt || 0);
    return ts > 0 && (acc === 0 || ts < acc) ? ts : acc;
  }, 0);
  const reactMap = await fetchReactionsMap(db, 'global', msgIds, me.id, minCreated);

  return rows.map((r) => {
    const isAnon = Number(r.isAnon || 0) === 1;
    const isMine = String(r.sender || '') === String(me.id);
    const anonHandle = isAnon ? (String(r.anonHandle || '') || 'Anonymous') : '';
    const replyToId = String(r.replyToId || '');
    const replyPreview = replyToId && byId.has(replyToId) ? byId.get(replyToId) : null;
    const attachment = r.attachmentId && r.attFilename
      ? {
          id: String(r.attachmentId),
          filename: String(r.attFilename),
          mimeType: String(r.attMime || 'application/octet-stream'),
          sizeBytes: Number(r.attSize || 0),
          isEncrypted: Number(r.attEncrypted || 0) === 1,
        }
      : null;

    // CRITICAL PRIVACY BOUNDARY: Never send real `sender`, real `nickname`, or real `avatar`
    // for anonymous messages to non-admin clients!
    return {
      id: String(r.id || ''),
      isAnon,
      isMine,
      sender: isAnon ? '' : String(r.sender || ''),
      nickname: isAnon ? anonHandle : String(r.nickname || 'Student'),
      avatar: isAnon ? '' : String(r.avatar || ''),
      anonHandle,
      anonColor: isAnon ? String(r.anonColor || '#0f766e') : '',
      message: String(r.message || ''),
      replyToId,
      replyPreview,
      attachment,
      reactions: reactMap.get(String(r.id || '')) || [],
      createdAt: Number(r.createdAt || 0),
      ...(isAdmin && isAnon ? { adminRealNickname: String(r.nickname || '') } : {}),
    };
  });
}

export async function fetchAnonDmThreads(db, me, now) {
  await ensureAnonChatTables(db);
  try {
    const res = await db.prepare(`
      SELECT t.id, t.user_a, t.user_b, t.alias_a, t.alias_b, t.color_a, t.color_b,
        t.reveal_a, t.reveal_b, t.created_at AS createdAt, t.updated_at AS updatedAt,
        pa.nickname AS nick_a, pb.nickname AS nick_b,
        ka.pub_jwk AS pub_a, kb.pub_jwk AS pub_b,
        (SELECT m.created_at FROM anon_dm_messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC LIMIT 1) AS lastMsgAt,
        (SELECT m.is_encrypted FROM anon_dm_messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC LIMIT 1) AS lastMsgEnc,
        (SELECT m.ciphertext FROM anon_dm_messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC LIMIT 1) AS lastMsgBody,
        (SELECT m.attachment_id FROM anon_dm_messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC LIMIT 1) AS lastMsgAtt
      FROM anon_dm_threads t
      JOIN profiles pa ON pa.id = t.user_a
      JOIN profiles pb ON pb.id = t.user_b
      LEFT JOIN user_e2ee_keys ka ON ka.profile_id = t.user_a
      LEFT JOIN user_e2ee_keys kb ON kb.profile_id = t.user_b
      WHERE (t.user_a = ? OR t.user_b = ?)
        AND NOT EXISTS (
          SELECT 1 FROM blocks WHERE (owner = ? AND blocked IN (t.user_a, t.user_b))
            OR (blocked = ? AND owner IN (t.user_a, t.user_b))
        )
      ORDER BY t.updated_at DESC
      LIMIT 40
    `).bind(me.id, me.id, me.id, me.id).all();

    return (res?.results || []).map((t) => {
      const iAmA = String(t.user_a) === String(me.id);
      const myReveal = Number(iAmA ? t.reveal_a : t.reveal_b) === 1;
      const peerReveal = Number(iAmA ? t.reveal_b : t.reveal_a) === 1;
      const mutualReveal = myReveal && peerReveal;
      const peerAlias = String(iAmA ? t.alias_b : t.alias_a);
      const myAlias = String(iAmA ? t.alias_a : t.alias_b);
      const peerColor = String(iAmA ? t.color_b : t.color_a) || '#4f46e5';
      const peerPubJwk = String(iAmA ? (t.pub_b || '') : (t.pub_a || ''));
      const myPubJwk = String(iAmA ? (t.pub_a || '') : (t.pub_b || ''));
      const lastEnc = Number(t.lastMsgEnc ?? 1) === 1;
      return {
        threadId: String(t.id),
        myAlias,
        peerAlias,
        peerColor,
        myReveal,
        peerReveal,
        mutualReveal,
        // Real nickname is ONLY revealed if BOTH participants opted in!
        peerRealNickname: mutualReveal ? String(iAmA ? t.nick_b : t.nick_a) : '',
        peerPubJwk,
        e2eeReady: Boolean(peerPubJwk && myPubJwk),
        lastMsgAt: Number(t.lastMsgAt || t.updatedAt || t.createdAt || 0),
        lastPreview: t.lastMsgAt
          ? (lastEnc
              ? (t.lastMsgAtt ? '🔒 Encrypted file shared' : '🔒 Encrypted message')
              : String(t.lastMsgBody || '').slice(0, 60))
          : '🔒 Encrypted anonymous thread ready',
        updatedAt: Number(t.updatedAt || t.createdAt || now),
      };
    });
  } catch {
    return [];
  }
}

export async function handleAnonChat({ path, request, url, db, env, me, isAdmin, now, data, canChat, reply }) {
  await ensureAnonChatTables(db);
  const anonSalt = String(env?.JOIN_PROOF || env?.ADMIN_TOKEN_HASH || 'studyos-anon-salt').slice(0, 32);

  // 1. Register or refresh caller's public ECDH P-256 key (always allowed, even outside breaks!)
  if (path === '/chat/e2ee-key' && request.method === 'POST') {
    const cleanJwk = validatePublicJwk(data.pubJwk);
    if (!cleanJwk) return reply({ error: 'Invalid ECDH P-256 public key.' }, 400);
    const fpBuf = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(cleanJwk)));
    const fingerprint = [...fpBuf.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('');
    await db.prepare(`
      INSERT INTO user_e2ee_keys(profile_id, pub_jwk, fingerprint, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(profile_id) DO UPDATE SET
        pub_jwk = excluded.pub_jwk,
        fingerprint = excluded.fingerprint,
        updated_at = excluded.updated_at
    `).bind(me.id, cleanJwk, fingerprint, now).run();
    return reply({ ok: true, fingerprint });
  }

  // 2. Global #Community Chat (GET & POST with 2-layer Normal/Anon, Replies, Attachments, Profanity & Moderation)
  if (path === '/chat') {
    if (request.method === 'GET') {
      const [messages, myAnon, moderation] = await Promise.all([
        fetchEnrichedGlobalChat(db, me, now, isAdmin),
        deriveAnonIdentity(me.id, now, anonSalt),
        getChatModerationState(db, me.id, now),
      ]);
      return reply({ messages, myAnonAlias: myAnon, moderation, isAdmin, now });
    }
    if (request.method === 'POST') {
      const mod = await getChatModerationState(db, me.id, now);
      if (mod.blocked) return reply({ error: formatModerationError(mod, now) }, 403);

      const rawMessage = typeof data.message === 'string' ? data.message.trim() : '';
      const attachmentId = typeof data.attachmentId === 'string' && idPattern.test(data.attachmentId) ? data.attachmentId : '';
      if (!rawMessage && !attachmentId) {
        return reply({ error: 'Write a message or attach a file.' }, 400);
      }
      if (rawMessage.length > 1500) {
        return reply({ error: 'Write a message of up to 1,500 characters.' }, 400);
      }

      const filtered = filterChatText(rawMessage);
      if (filtered.blocked) return reply({ error: filtered.reason }, 400);

      if (attachmentId) {
        const att = await db.prepare(
          "SELECT id FROM chat_attachments WHERE id = ? AND owner = ? AND scope = 'global' AND expires_at > ?"
        ).bind(attachmentId, me.id, now).first();
        if (!att) return reply({ error: 'Attachment not found or expired.' }, 400);
      }

      const replyToId = typeof data.replyToId === 'string' && idPattern.test(data.replyToId) ? data.replyToId : '';
      const isAnon = Boolean(data.isAnon);
      const anon = isAnon ? await deriveAnonIdentity(me.id, now, anonSalt) : null;
      const msgId = crypto.randomUUID();

      const result = await db.prepare(`
        INSERT INTO chat_messages(id, sender, message, created_at, is_anon, anon_handle, anon_color, reply_to_id, attachment_id, deleted_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 0
        WHERE (SELECT COUNT(*) FROM chat_messages WHERE sender = ? AND created_at >= ?) < 8
      `).bind(
        msgId, me.id, filtered.text, now,
        isAnon ? 1 : 0, anon ? anon.handle : '', anon ? anon.color : '',
        replyToId, attachmentId,
        me.id, now - 60_000
      ).run();
      if (!result.meta.changes) {
        return reply({ error: 'Slow down — max 8 messages per minute.' }, 429);
      }

      // Opportunistic 7-day cleanup
      await Promise.all([
        db.prepare('DELETE FROM chat_messages WHERE created_at < ?').bind(now - 7 * 86_400_000).run().catch(() => {}),
        db.prepare('DELETE FROM chat_attachments WHERE expires_at < ?').bind(now).run().catch(() => {}),
      ]);

      return reply({
        ok: true,
        id: msgId,
        isAnon,
        anonHandle: anon ? anon.handle : '',
        masked: filtered.masked,
      }, 201);
    }
  }

  // 3. Safe File Upload (plaintext for global chat, AES-GCM encrypted for E2EE anonymous DMs)
  if (path === '/chat/upload' && request.method === 'POST') {
    if (!canChat && !isAdmin) {
      return reply({ error: 'Chat file uploads unlock during breaks or 18:00–22:30 Oslo.' }, 403);
    }
    const mod = await getChatModerationState(db, me.id, now);
    if (mod.blocked) return reply({ error: formatModerationError(mod, now) }, 403);

    const scope = data.scope === 'anon_dm' ? 'anon_dm' : data.scope === 'dm' ? 'dm' : 'global';
    const threadId = typeof data.threadId === 'string' && idPattern.test(data.threadId) ? data.threadId : '';
    if (scope === 'anon_dm') {
      if (!threadId) return reply({ error: 'Missing anonymous thread ID.' }, 400);
      const t = await db.prepare('SELECT id FROM anon_dm_threads WHERE id = ? AND (user_a = ? OR user_b = ?)')
        .bind(threadId, me.id, me.id).first();
      if (!t) return reply({ error: 'Anonymous thread not found.' }, 404);
    }

    const isEncrypted = Boolean(data.isEncrypted);
    const mimeType = String(data.mimeType || '').trim().toLowerCase().slice(0, 64);
    if (!SAFE_ATTACHMENT_MIMES.has(mimeType) || (mimeType === 'application/octet-stream' && !isEncrypted)) {
      return reply({ error: 'Unsupported file type. Share PNG, JPEG, WebP, GIF, PDF, TXT, MD, CSV, PY, or JSON.' }, 400);
    }
    const iv = isEncrypted ? String(data.iv || '').trim().slice(0, 64) : '';
    if (isEncrypted && !/^[A-Za-z0-9+/=_-]{12,64}$/.test(iv)) {
      return reply({ error: 'Missing encryption IV for encrypted attachment.' }, 400);
    }
    const dataB64 = typeof data.dataB64 === 'string' ? data.dataB64.trim() : '';
    if (!dataB64 || dataB64.length > 2_050_000 || !/^[A-Za-z0-9+/=]+$/.test(dataB64)) {
      return reply({ error: 'Attachment must be valid base64 up to 1.5 MB.' }, 400);
    }
    const approxBytes = Math.floor((dataB64.length * 3) / 4);
    if (approxBytes > MAX_ATTACHMENT_BYTES) {
      return reply({ error: 'File too large (max 1.5 MB).' }, 413);
    }

    const recentCnt = await db.prepare(
      'SELECT COUNT(*) AS n FROM chat_attachments WHERE owner = ? AND created_at >= ?'
    ).bind(me.id, now - 600_000).first().catch(() => ({ n: 0 }));
    if (Number(recentCnt?.n || 0) >= 12) {
      return reply({ error: 'Upload limit reached (max 12 files per 10 minutes).' }, 429);
    }

    const attId = crypto.randomUUID();
    const filename = cleanFilename(data.filename || 'file');
    await db.prepare(`
      INSERT INTO chat_attachments(id, owner, scope, thread_id, filename, mime_type, size_bytes, is_encrypted, iv, data_b64, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      attId, me.id, scope, threadId, filename, mimeType, approxBytes,
      isEncrypted ? 1 : 0, iv, dataB64, now, now + ATTACHMENT_TTL_MS
    ).run();

    return reply({
      ok: true,
      attachment: {
        id: attId,
        filename,
        mimeType,
        sizeBytes: approxBytes,
        isEncrypted,
        iv,
      },
    }, 201);
  }

  // 4. Access-Controlled Attachment Fetch
  if (path === '/chat/attachment' && request.method === 'GET') {
    const attId = String(url.searchParams.get('id') || '').trim();
    if (!idPattern.test(attId)) return reply({ error: 'Invalid attachment ID.' }, 400);
    const att = await db.prepare(`
      SELECT id, owner, scope, thread_id, filename, mime_type, size_bytes, is_encrypted, iv, data_b64, expires_at
      FROM chat_attachments WHERE id = ?
    `).bind(attId).first();
    if (!att || Number(att.expires_at || 0) <= now) {
      return reply({ error: 'Attachment expired or not found.' }, 404);
    }
    if (att.scope === 'anon_dm') {
      const member = await db.prepare(
        'SELECT id FROM anon_dm_threads WHERE id = ? AND (user_a = ? OR user_b = ?)'
      ).bind(att.thread_id, me.id, me.id).first();
      if (!member && !isAdmin) return reply({ error: 'Access denied.' }, 403);
    } else if (att.scope === 'dm' && String(att.owner) !== String(me.id) && !isAdmin) {
      return reply({ error: 'Access denied.' }, 403);
    } else if (att.scope === 'global') {
      const blocked = await db.prepare(
        'SELECT 1 FROM blocks WHERE (owner = ? AND blocked = ?) OR (owner = ? AND blocked = ?)'
      ).bind(me.id, att.owner, att.owner, me.id).first();
      if (blocked && !isAdmin) return reply({ error: 'Attachment unavailable.' }, 404);
    }
    return reply({
      id: String(att.id),
      filename: String(att.filename),
      mimeType: String(att.mime_type),
      sizeBytes: Number(att.size_bytes || 0),
      isEncrypted: Number(att.is_encrypted || 0) === 1,
      iv: String(att.iv || ''),
      dataB64: String(att.data_b64 || ''),
    });
  }

  // 5. Start or Resume an Anonymous E2EE DM Thread from an anonymous #Community message
  if (path === '/chat/anon-dm/start' && request.method === 'POST') {
    const mod = await getChatModerationState(db, me.id, now);
    if (mod.blocked) return reply({ error: formatModerationError(mod, now) }, 403);

    const messageId = typeof data.messageId === 'string' ? data.messageId.trim() : '';
    if (!idPattern.test(messageId)) return reply({ error: 'Choose an anonymous message to DM.' }, 400);

    const msg = await db.prepare(
      'SELECT id, sender, is_anon, anon_handle, anon_color, deleted_at FROM chat_messages WHERE id = ?'
    ).bind(messageId).first();
    if (!msg || Number(msg.deleted_at || 0) > 0 || Number(msg.is_anon || 0) !== 1) {
      return reply({ error: 'That anonymous message is no longer available.' }, 404);
    }
    const targetId = String(msg.sender);
    if (targetId === String(me.id)) {
      return reply({ error: 'You cannot start an anonymous DM with yourself.' }, 400);
    }

    const blocked = await db.prepare(
      'SELECT 1 FROM blocks WHERE (owner = ? AND blocked = ?) OR (owner = ? AND blocked = ?)'
    ).bind(me.id, targetId, targetId, me.id).first();
    if (blocked) return reply({ error: 'Could not start conversation with this user.' }, 403);

    const sorted = [String(me.id), targetId].sort();
    const pairKey = `${sorted[0]}:${sorted[1]}`;
    let thread = await db.prepare('SELECT * FROM anon_dm_threads WHERE pair_key = ?').bind(pairKey).first();

    if (!thread) {
      const [myAnon, targetAnon] = await Promise.all([
        deriveAnonIdentity(me.id, now, anonSalt),
        deriveAnonIdentity(targetId, now, anonSalt),
      ]);
      const aIsMe = sorted[0] === String(me.id);
      const aliasA = aIsMe ? myAnon.handle : (String(msg.anon_handle || '') || targetAnon.handle);
      const aliasB = aIsMe ? (String(msg.anon_handle || '') || targetAnon.handle) : myAnon.handle;
      const colorA = aIsMe ? myAnon.color : (String(msg.anon_color || '') || targetAnon.color);
      const colorB = aIsMe ? (String(msg.anon_color || '') || targetAnon.color) : myAnon.color;
      const tid = crypto.randomUUID();
      await db.prepare(`
        INSERT OR IGNORE INTO anon_dm_threads(
          id, pair_key, user_a, user_b, alias_a, alias_b, color_a, color_b, source_msg_id, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(tid, pairKey, sorted[0], sorted[1], aliasA, aliasB, colorA, colorB, messageId, now, now).run();
      thread = await db.prepare('SELECT * FROM anon_dm_threads WHERE pair_key = ?').bind(pairKey).first();
    }

    const threads = await fetchAnonDmThreads(db, me, now);
    const match = threads.find((t) => t.threadId === String(thread.id));
    return reply({ ok: true, thread: match || { threadId: String(thread.id) } }, 201);
  }

  // 6. List Anonymous E2EE DM Threads
  if (path === '/chat/anon-dm' && request.method === 'GET') {
    const threads = await fetchAnonDmThreads(db, me, now);
    return reply({ threads, now });
  }

  // 7. Fetch Messages in an Anonymous E2EE DM Thread
  if (path === '/chat/anon-dm/messages' && request.method === 'GET') {
    const threadId = String(url.searchParams.get('threadId') || '').trim();
    if (!idPattern.test(threadId)) return reply({ error: 'Invalid thread ID.' }, 400);

    const thread = await db.prepare('SELECT * FROM anon_dm_threads WHERE id = ? AND (user_a = ? OR user_b = ?)')
      .bind(threadId, me.id, me.id).first();
    if (!thread) return reply({ error: 'Anonymous thread not found.' }, 404);

    const peerId = String(thread.user_a) === String(me.id) ? String(thread.user_b) : String(thread.user_a);
    const blocked = await db.prepare(
      'SELECT 1 FROM blocks WHERE (owner = ? AND blocked = ?) OR (owner = ? AND blocked = ?)'
    ).bind(me.id, peerId, peerId, me.id).first();
    if (blocked) return reply({ error: 'This anonymous conversation is blocked.' }, 403);

    const [msgsRes, keyRows, peerProfile] = await Promise.all([
      db.prepare(`
        SELECT m.id, m.sender, m.is_encrypted AS isEncrypted, m.ciphertext, m.iv,
          m.sender_pub_jwk AS senderPubJwk, m.reply_to_id AS replyToId,
          m.attachment_id AS attachmentId, m.created_at AS createdAt,
          a.filename AS attFilename, a.mime_type AS attMime, a.size_bytes AS attSize,
          COALESCE(a.is_encrypted, 0) AS attEncrypted, COALESCE(a.iv, '') AS attIv
        FROM anon_dm_messages m
        LEFT JOIN chat_attachments a ON a.id = m.attachment_id AND a.expires_at > ?
        WHERE m.thread_id = ?
        ORDER BY m.created_at DESC
        LIMIT 80
      `).bind(now, threadId).all(),
      db.prepare('SELECT profile_id, pub_jwk, fingerprint FROM user_e2ee_keys WHERE profile_id IN (?, ?)')
        .bind(me.id, peerId).all(),
      db.prepare('SELECT nickname FROM profiles WHERE id = ?').bind(peerId).first(),
    ]);

    const keyMap = new Map((keyRows?.results || []).map((k) => [String(k.profile_id), k]));
    const iAmA = String(thread.user_a) === String(me.id);
    const myReveal = Number(iAmA ? thread.reveal_a : thread.reveal_b) === 1;
    const peerReveal = Number(iAmA ? thread.reveal_b : thread.reveal_a) === 1;
    const mutualReveal = myReveal && peerReveal;
    const myKey = keyMap.get(String(me.id));
    const peerKey = keyMap.get(peerId);

    const rawMsgs = (msgsRes?.results || []).reverse();
    const anonReactMap = await fetchReactionsMap(
      db,
      'anon_dm',
      rawMsgs.map((m) => String(m.id || '')),
      me.id,
      rawMsgs.length ? Number(rawMsgs[0]?.createdAt || 0) : 0
    );

    const messages = rawMsgs.map((m) => ({
      id: String(m.id),
      isMine: String(m.sender) === String(me.id),
      isEncrypted: Number(m.isEncrypted || 0) === 1,
      ciphertext: String(m.ciphertext || ''),
      iv: String(m.iv || ''),
      senderPubJwk: String(m.senderPubJwk || ''),
      replyToId: String(m.replyToId || ''),
      attachment: m.attachmentId && m.attFilename
        ? {
            id: String(m.attachmentId),
            filename: String(m.attFilename),
            mimeType: String(m.attMime || 'application/octet-stream'),
            sizeBytes: Number(m.attSize || 0),
            isEncrypted: Number(m.attEncrypted || 0) === 1,
            iv: String(m.attIv || ''),
          }
        : null,
      reactions: anonReactMap.get(String(m.id)) || [],
      createdAt: Number(m.createdAt || 0),
    }));

    return reply({
      thread: {
        threadId: String(thread.id),
        myAlias: String(iAmA ? thread.alias_a : thread.alias_b),
        peerAlias: String(iAmA ? thread.alias_b : thread.alias_a),
        peerColor: String(iAmA ? thread.color_b : thread.color_a) || '#4f46e5',
        myReveal,
        peerReveal,
        mutualReveal,
        peerRealNickname: mutualReveal ? String(peerProfile?.nickname || '') : '',
        peerPubJwk: String(peerKey?.pub_jwk || ''),
        myPubJwk: String(myKey?.pub_jwk || ''),
        e2eeReady: Boolean(peerKey?.pub_jwk && myKey?.pub_jwk),
      },
      messages,
      now,
    });
  }

  // 8. Send Encrypted (or fallback) Message inside an Anonymous DM Thread
  if (path === '/chat/anon-dm/send' && request.method === 'POST') {
    if (!canChat && !isAdmin) {
      return reply({ error: 'Live DMs unlock during breaks or 18:00–22:30 Oslo.' }, 403);
    }
    const mod = await getChatModerationState(db, me.id, now);
    if (mod.blocked) return reply({ error: formatModerationError(mod, now) }, 403);

    const threadId = typeof data.threadId === 'string' ? data.threadId.trim() : '';
    if (!idPattern.test(threadId)) return reply({ error: 'Invalid thread ID.' }, 400);

    const thread = await db.prepare('SELECT * FROM anon_dm_threads WHERE id = ? AND (user_a = ? OR user_b = ?)')
      .bind(threadId, me.id, me.id).first();
    if (!thread) return reply({ error: 'Anonymous thread not found.' }, 404);

    const peerId = String(thread.user_a) === String(me.id) ? String(thread.user_b) : String(thread.user_a);
    const blocked = await db.prepare(
      'SELECT 1 FROM blocks WHERE (owner = ? AND blocked = ?) OR (owner = ? AND blocked = ?)'
    ).bind(me.id, peerId, peerId, me.id).first();
    if (blocked) return reply({ error: 'This anonymous conversation is blocked.' }, 403);

    const isEncrypted = data.isEncrypted !== false;
    let ciphertext = typeof data.ciphertext === 'string' ? data.ciphertext.trim() : '';
    const iv = isEncrypted ? String(data.iv || '').trim().slice(0, 64) : '';
    const attachmentId = typeof data.attachmentId === 'string' && idPattern.test(data.attachmentId) ? data.attachmentId : '';
    const replyToId = typeof data.replyToId === 'string' && idPattern.test(data.replyToId) ? data.replyToId : '';

    if (!ciphertext && !attachmentId) return reply({ error: 'Write a message or attach a file.' }, 400);
    if (ciphertext.length > 6000) return reply({ error: 'Message too long.' }, 400);
    if (isEncrypted && ciphertext && !/^[A-Za-z0-9+/=_-]{12,64}$/.test(iv)) {
      return reply({ error: 'Invalid encryption IV.' }, 400);
    }
    if (!isEncrypted && ciphertext) {
      const filtered = filterChatText(ciphertext);
      if (filtered.blocked) return reply({ error: filtered.reason }, 400);
      ciphertext = filtered.text;
    }

    if (attachmentId) {
      const att = await db.prepare(
        "SELECT id FROM chat_attachments WHERE id = ? AND owner = ? AND scope = 'anon_dm' AND thread_id = ? AND expires_at > ?"
      ).bind(attachmentId, me.id, threadId, now).first();
      if (!att) return reply({ error: 'Attachment not found or expired.' }, 400);
    }

    const senderPubJwk = data.senderPubJwk ? (validatePublicJwk(data.senderPubJwk) || '') : '';
    const msgId = crypto.randomUUID();
    const res = await db.prepare(`
      INSERT INTO anon_dm_messages(id, thread_id, sender, is_encrypted, ciphertext, iv, sender_pub_jwk, reply_to_id, attachment_id, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE (SELECT COUNT(*) FROM anon_dm_messages WHERE sender = ? AND created_at >= ?) < 12
    `).bind(
      msgId, threadId, me.id, isEncrypted ? 1 : 0, ciphertext, iv, senderPubJwk, replyToId, attachmentId, now,
      me.id, now - 60_000
    ).run();
    if (!res.meta.changes) return reply({ error: 'Slow down — max 12 DM messages per minute.' }, 429);

    await db.prepare('UPDATE anon_dm_threads SET updated_at = ? WHERE id = ?').bind(now, threadId).run();
    return reply({ ok: true, id: msgId, createdAt: now }, 201);
  }

  // 9. Mutual Optional Identity Reveal inside Anonymous DM
  if (path === '/chat/anon-dm/reveal' && request.method === 'POST') {
    const threadId = typeof data.threadId === 'string' ? data.threadId.trim() : '';
    if (!idPattern.test(threadId)) return reply({ error: 'Invalid thread ID.' }, 400);
    const thread = await db.prepare('SELECT * FROM anon_dm_threads WHERE id = ? AND (user_a = ? OR user_b = ?)')
      .bind(threadId, me.id, me.id).first();
    if (!thread) return reply({ error: 'Anonymous thread not found.' }, 404);
    const want = data.reveal !== false ? 1 : 0;
    const iAmA = String(thread.user_a) === String(me.id);
    if (iAmA) {
      await db.prepare('UPDATE anon_dm_threads SET reveal_a = ?, updated_at = ? WHERE id = ?').bind(want, now, threadId).run();
    } else {
      await db.prepare('UPDATE anon_dm_threads SET reveal_b = ?, updated_at = ? WHERE id = ?').bind(want, now, threadId).run();
    }
    const mutual = want === 1 && Number(iAmA ? thread.reveal_b : thread.reveal_a) === 1;
    return reply({ ok: true, myReveal: want === 1, mutualReveal: mutual });
  }

  // 10. Report Abuse on Global Chat or Anonymous DM (server maps to real account for Admin moderation!)
  if (path === '/chat/report' && request.method === 'POST') {
    const scope = data.scope === 'anon_dm' ? 'anon_dm' : 'global';
    const messageId = typeof data.messageId === 'string' && idPattern.test(data.messageId) ? data.messageId : '';
    const threadId = typeof data.threadId === 'string' && idPattern.test(data.threadId) ? data.threadId : '';
    const reason = String(data.reason || 'Inappropriate behavior').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 240);

    let targetProfile = '';
    let excerpt = '';
    if (scope === 'global' && messageId) {
      const m = await db.prepare('SELECT sender, message, anon_handle, is_anon FROM chat_messages WHERE id = ?').bind(messageId).first();
      if (!m) return reply({ error: 'Message not found.' }, 404);
      targetProfile = String(m.sender);
      excerpt = `${Number(m.is_anon) === 1 ? `[${m.anon_handle}] ` : ''}${String(m.message || '').slice(0, 180)}`;
    } else if (scope === 'anon_dm' && threadId) {
      const t = await db.prepare('SELECT user_a, user_b, alias_a, alias_b FROM anon_dm_threads WHERE id = ? AND (user_a = ? OR user_b = ?)')
        .bind(threadId, me.id, me.id).first();
      if (!t) return reply({ error: 'Anonymous thread not found.' }, 404);
      const iAmA = String(t.user_a) === String(me.id);
      targetProfile = String(iAmA ? t.user_b : t.user_a);
      excerpt = `[Anon DM peer: ${iAmA ? t.alias_b : t.alias_a}] ${String(data.excerpt || '').slice(0, 160)}`;
    } else {
      return reply({ error: 'Specify a message or thread to report.' }, 400);
    }

    if (targetProfile === String(me.id)) return reply({ error: 'Cannot report yourself.' }, 400);
    await db.prepare(`
      INSERT INTO chat_reports(id, reporter, target_profile, scope, message_id, thread_id, reason, excerpt, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
    `).bind(crypto.randomUUID(), me.id, targetProfile, scope, messageId, threadId, reason, excerpt, now).run();
    return reply({ ok: true }, 201);
  }

  // 11. Silently Block an Anonymous Peer's Underlying Real Account (zero identity leak!)
  if (path === '/chat/block-anon' && request.method === 'POST') {
    const messageId = typeof data.messageId === 'string' && idPattern.test(data.messageId) ? data.messageId : '';
    const threadId = typeof data.threadId === 'string' && idPattern.test(data.threadId) ? data.threadId : '';
    let targetProfile = '';
    if (messageId) {
      const m = await db.prepare('SELECT sender FROM chat_messages WHERE id = ?').bind(messageId).first();
      if (m) targetProfile = String(m.sender);
    } else if (threadId) {
      const t = await db.prepare('SELECT user_a, user_b FROM anon_dm_threads WHERE id = ? AND (user_a = ? OR user_b = ?)')
        .bind(threadId, me.id, me.id).first();
      if (t) targetProfile = String(t.user_a) === String(me.id) ? String(t.user_b) : String(t.user_a);
    }
    if (!targetProfile || targetProfile === String(me.id)) {
      return reply({ error: 'Could not identify peer to block.' }, 400);
    }
    await db.prepare('INSERT OR IGNORE INTO blocks(owner, blocked) VALUES (?, ?)').bind(me.id, targetProfile).run();
    return reply({ ok: true });
  }

  // 12. Admin Chat Moderation Queue & Real-Account Enforcement
  if (path === '/admin/chat/moderation' && request.method === 'GET') {
    if (!isAdmin) return reply({ error: 'Admin access required.' }, 403);
    const [reportsRes, modRes] = await Promise.all([
      db.prepare(`
        SELECT r.id, r.scope, r.message_id AS messageId, r.thread_id AS threadId,
          r.reason, r.excerpt, r.status, r.created_at AS createdAt,
          rep.nickname AS reporterNickname,
          tgt.id AS targetProfileId, tgt.nickname AS targetNickname,
          COALESCE(cm.muted_until, 0) AS targetMutedUntil,
          COALESCE(cm.banned, 0) AS targetBanned
        FROM chat_reports r
        JOIN profiles rep ON rep.id = r.reporter
        JOIN profiles tgt ON tgt.id = r.target_profile
        LEFT JOIN chat_moderation cm ON cm.profile_id = r.target_profile
        WHERE r.status = 'open'
        ORDER BY r.created_at DESC
        LIMIT 50
      `).all().catch(() => ({ results: [] })),
      db.prepare(`
        SELECT cm.profile_id AS profileId, p.nickname, cm.muted_until AS mutedUntil,
          cm.banned, cm.reason, cm.updated_at AS updatedAt
        FROM chat_moderation cm
        JOIN profiles p ON p.id = cm.profile_id
        WHERE cm.banned = 1 OR cm.muted_until > ?
        ORDER BY cm.updated_at DESC
        LIMIT 50
      `).bind(now).all().catch(() => ({ results: [] })),
    ]);
    return reply({
      ok: true,
      reports: reportsRes?.results || [],
      moderated: modRes?.results || [],
      now,
    });
  }

  if (path === '/admin/chat/moderate' && request.method === 'POST') {
    if (!isAdmin) return reply({ error: 'Admin access required.' }, 403);
    const action = String(data.action || '').trim();
    const messageId = typeof data.messageId === 'string' && idPattern.test(data.messageId) ? data.messageId : '';
    const reportId = typeof data.reportId === 'string' && idPattern.test(data.reportId) ? data.reportId : '';
    let targetProfileId = typeof data.profileId === 'string' && idPattern.test(data.profileId) ? data.profileId : '';
    const reason = String(data.reason || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 180);

    if (action === 'dismiss_report' && reportId) {
      await db.prepare("UPDATE chat_reports SET status = 'dismissed' WHERE id = ?").bind(reportId).run();
      return reply({ ok: true });
    }

    // Resolve underlying real account from messageId or reportId automatically!
    if (!targetProfileId && messageId) {
      const m = await db.prepare('SELECT sender FROM chat_messages WHERE id = ?').bind(messageId).first();
      if (m) targetProfileId = String(m.sender);
    }
    if (!targetProfileId && reportId) {
      const r = await db.prepare('SELECT target_profile, message_id FROM chat_reports WHERE id = ?').bind(reportId).first();
      if (r) targetProfileId = String(r.target_profile);
    }

    if (action === 'delete') {
      if (!messageId) return reply({ error: 'Missing messageId.' }, 400);
      await db.prepare('UPDATE chat_messages SET deleted_at = ? WHERE id = ?').bind(now, messageId).run();
      if (reportId) await db.prepare("UPDATE chat_reports SET status = 'resolved' WHERE id = ?").bind(reportId).run();
      return reply({ ok: true, deletedMessageId: messageId });
    }

    if (!targetProfileId) return reply({ error: 'Target account not found.' }, 404);
    if (targetProfileId === String(me.id) && action !== 'unmute') {
      return reply({ error: 'You cannot mute or ban your own admin account.' }, 400);
    }

    const durMap = {
      mute_1h: 3_600_000,
      mute_24h: 86_400_000,
      mute_7d: 7 * 86_400_000,
    };
    if (Object.hasOwn(durMap, action)) {
      const until = now + durMap[action];
      await db.prepare(`
        INSERT INTO chat_moderation(profile_id, muted_until, banned, reason, moderated_by, updated_at)
        VALUES (?, ?, 0, ?, ?, ?)
        ON CONFLICT(profile_id) DO UPDATE SET
          muted_until = excluded.muted_until,
          reason = excluded.reason,
          moderated_by = excluded.moderated_by,
          updated_at = excluded.updated_at
      `).bind(targetProfileId, until, reason || `Muted (${action.replace('mute_', '')})`, me.id, now).run();
      if (messageId) await db.prepare('UPDATE chat_messages SET deleted_at = ? WHERE id = ?').bind(now, messageId).run();
      if (reportId) await db.prepare("UPDATE chat_reports SET status = 'resolved' WHERE id = ?").bind(reportId).run();
      const targetRow = await db.prepare('SELECT nickname FROM profiles WHERE id = ?').bind(targetProfileId).first();
      return reply({ ok: true, action, targetProfileId, targetNickname: String(targetRow?.nickname || ''), mutedUntil: until });
    }

    if (action === 'ban') {
      await db.prepare(`
        INSERT INTO chat_moderation(profile_id, muted_until, banned, reason, moderated_by, updated_at)
        VALUES (?, 0, 1, ?, ?, ?)
        ON CONFLICT(profile_id) DO UPDATE SET
          banned = 1,
          reason = excluded.reason,
          moderated_by = excluded.moderated_by,
          updated_at = excluded.updated_at
      `).bind(targetProfileId, reason || 'Banned from chat', me.id, now).run();
      if (messageId) await db.prepare('UPDATE chat_messages SET deleted_at = ? WHERE id = ?').bind(now, messageId).run();
      if (reportId) await db.prepare("UPDATE chat_reports SET status = 'resolved' WHERE id = ?").bind(reportId).run();
      const targetRow = await db.prepare('SELECT nickname FROM profiles WHERE id = ?').bind(targetProfileId).first();
      return reply({ ok: true, action: 'ban', targetProfileId, targetNickname: String(targetRow?.nickname || '') });
    }

    if (action === 'unmute') {
      await db.prepare('DELETE FROM chat_moderation WHERE profile_id = ?').bind(targetProfileId).run();
      return reply({ ok: true, action: 'unmute', targetProfileId });
    }

    return reply({ error: 'Unknown moderation action.' }, 400);
  }

  // 13. Discord-style Emoji Reactions (toggle on global, dm, or anon_dm messages)
  if (path === '/chat/react' && request.method === 'POST') {
    if (!canChat && !isAdmin) {
      return reply({ error: 'Reactions unlock during breaks or 18:00–22:30 Oslo.' }, 403);
    }
    const mod = await getChatModerationState(db, me.id, now);
    if (mod.blocked) return reply({ error: formatModerationError(mod, now) }, 403);

    const scope = data.scope === 'dm' ? 'dm' : data.scope === 'anon_dm' ? 'anon_dm' : 'global';
    const messageId = typeof data.messageId === 'string' ? data.messageId.trim() : '';
    const emoji = cleanReactionEmoji(data.emoji);
    if (!idPattern.test(messageId)) return reply({ error: 'Invalid message ID.' }, 400);
    if (!emoji) return reply({ error: 'Choose a valid emoji reaction.' }, 400);

    // Verify caller has access to the message being reacted to
    if (scope === 'global') {
      const msg = await db.prepare('SELECT id FROM chat_messages WHERE id = ? AND COALESCE(deleted_at, 0) = 0').bind(messageId).first();
      if (!msg) return reply({ error: 'Message not found.' }, 404);
    } else if (scope === 'dm') {
      const msg = await db.prepare('SELECT id FROM messages WHERE id = ? AND (sender = ? OR recipient = ?)').bind(messageId, me.id, me.id).first();
      if (!msg) return reply({ error: 'Message not found.' }, 404);
    } else {
      const msg = await db.prepare(`
        SELECT m.id FROM anon_dm_messages m
        JOIN anon_dm_threads t ON t.id = m.thread_id
        WHERE m.id = ? AND (t.user_a = ? OR t.user_b = ?)
      `).bind(messageId, me.id, me.id).first();
      if (!msg) return reply({ error: 'Message not found.' }, 404);
    }

    const existing = await db.prepare(
      'SELECT 1 AS hit FROM chat_reactions WHERE scope = ? AND message_id = ? AND profile_id = ? AND emoji = ?'
    ).bind(scope, messageId, me.id, emoji).first();
    let reacted = false;
    if (existing) {
      await db.prepare(
        'DELETE FROM chat_reactions WHERE scope = ? AND message_id = ? AND profile_id = ? AND emoji = ?'
      ).bind(scope, messageId, me.id, emoji).run();
      reacted = false;
    } else {
      const distinct = await db.prepare(
        'SELECT COUNT(DISTINCT emoji) AS n FROM chat_reactions WHERE scope = ? AND message_id = ?'
      ).bind(scope, messageId).first().catch(() => ({ n: 0 }));
      const emojiExists = await db.prepare(
        'SELECT 1 AS hit FROM chat_reactions WHERE scope = ? AND message_id = ? AND emoji = ? LIMIT 1'
      ).bind(scope, messageId, emoji).first();
      if (!emojiExists && Number(distinct?.n || 0) >= 12) {
        return reply({ error: 'Max 12 reaction types per message.' }, 400);
      }
      await db.prepare(
        'INSERT OR IGNORE INTO chat_reactions(scope, message_id, profile_id, emoji, created_at) VALUES (?, ?, ?, ?, ?)'
      ).bind(scope, messageId, me.id, emoji, now).run();
      reacted = true;
    }

    const rMap = await fetchReactionsMap(db, scope, [messageId], me.id, 0);
    return reply({ ok: true, reacted, reactions: rMap.get(messageId) || [] });
  }

  // 14. Discord-grade GIF Search (KLIPY -> GIPHY -> Live 7TV 742k+ WebP -> Curated WebP, with Cloudflare Edge Cache)
  if (path === '/chat/gifs' && request.method === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim();
    const category = String(url.searchParams.get('category') || '').trim();
    const page = Math.max(1, Math.min(20, Math.floor(Number(url.searchParams.get('page') || 1) || 1)));
    const providerHint = String(env?.KLIPY_API_KEY || '').trim()
      ? 'k'
      : String(env?.GIPHY_API_KEY || '').trim()
        ? 'g'
        : '7';
    const edgeCache = getGifEdgeCache();
    const cacheKey = edgeCache ? buildGifCacheKey({ q, category, page, providerHint }) : null;

    if (edgeCache && cacheKey) {
      try {
        const hit = await edgeCache.match(cacheKey);
        if (hit && hit.ok) {
          const cachedPayload = await hit.json();
          const res = reply(cachedPayload, 200);
          const hdrs = new Headers(res.headers);
          hdrs.set('Cache-Control', 'public, max-age=300');
          hdrs.set('X-Gif-Cache', 'HIT');
          return new Response(res.body, { status: res.status, headers: hdrs });
        }
      } catch {}
    }

    const result = await searchChatGifsBackend({ q, category, page, env });

    if (edgeCache && cacheKey && result.liveSearchReady && Array.isArray(result.items) && result.items.length > 0) {
      try {
        await edgeCache.put(
          cacheKey,
          new Response(JSON.stringify(result), {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=900, s-maxage=900',
            },
          })
        );
      } catch {}
    }

    const res = reply(result, 200);
    const hdrs = new Headers(res.headers);
    hdrs.set('Cache-Control', result.liveSearchReady ? 'public, max-age=300' : 'public, max-age=60');
    hdrs.set('X-Gif-Cache', 'MISS');
    return new Response(res.body, { status: res.status, headers: hdrs });
  }

  return reply({ error: 'Unknown chat route.' }, 404);
}
