// WebAuthn Passkeys (Face ID / Touch ID), Multi-Device Sessions, and 5-Minute Link Codes
// Zero-dependency ES2020 module using standard Web Crypto API on Cloudflare Workers.

import { turnstileSiteKey } from './human.mjs';
import { cleanCanvasOrigin } from './courses.mjs';
import { recordServerSignup } from './telemetry.mjs';

export function cleanSchoolName(raw) {
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFC').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48);
}

export function cleanMajorName(raw) {
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFC').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

export function cleanProfileCanvasOrigin(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  let candidate = raw.trim();
  if (!/^https?:\/\//i.test(candidate)) candidate = `https://${candidate}`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'https:' || u.username || u.password) return '';
    const cleaned = cleanCanvasOrigin(u.origin);
    // Avoid silently defaulting unrelated domains to BI Oslo unless user actually typed BI
    if (cleaned === 'https://canvas.bi.no' && u.hostname.toLowerCase() !== 'canvas.bi.no' && u.hostname.toLowerCase() !== 'bi.instructure.com') {
      return '';
    }
    return cleaned;
  } catch {
    return '';
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const LINK_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const LINK_CODE_TTL_MS = 5 * 60 * 1000;
const OAUTH_PENDING_TTL_MS = 10 * 60 * 1000;
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const MICROSOFT_JWKS_URL = 'https://login.microsoftonline.com/common/discovery/v2.0/keys';
const MICROSOFT_TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const GITHUB_USER_URL = 'https://api.github.com/user';
const GITHUB_EMAILS_URL = 'https://api.github.com/user/emails';
const VALID_OAUTH_PROVIDERS = new Set(['google', 'microsoft', 'github']);
const MAX_PASSKEYS_PER_PROFILE = 10;
const MAX_SESSIONS_PER_PROFILE = 25;
let googleJwksCache = { keys: [], fetchedAt: 0 };
let microsoftJwksCache = { keys: [], fetchedAt: 0 };

export const SCHOOL_DOMAIN_HINTS = [
  ['bi.no', { school: 'BI Oslo', canvasOrigin: 'https://canvas.bi.no' }],
  ['ntnu.no', { school: 'NTNU', canvasOrigin: 'https://canvas.ntnu.no' }],
  ['uio.no', { school: 'UiO', canvasOrigin: 'https://canvas.uio.no' }],
  ['uib.no', { school: 'UiB', canvasOrigin: 'https://mitt.uib.no' }],
  ['uia.no', { school: 'UiA', canvasOrigin: 'https://uia.instructure.com' }],
  ['nhh.no', { school: 'NHH', canvasOrigin: 'https://canvas.nhh.no' }],
  ['oslomet.no', { school: 'OsloMet', canvasOrigin: 'https://oslomet.instructure.com' }],
  ['uit.no', { school: 'UiT', canvasOrigin: 'https://uit.instructure.com' }],
  ['nmbu.no', { school: 'NMBU', canvasOrigin: 'https://nmbu.instructure.com' }],
  ['uis.no', { school: 'UiS', canvasOrigin: 'https://stavanger.instructure.com' }],
  ['usn.no', { school: 'USN', canvasOrigin: 'https://usn.instructure.com' }],
  ['hvl.no', { school: 'HVL', canvasOrigin: 'https://hvl.instructure.com' }],
  ['kristiania.no', { school: 'Kristiania', canvasOrigin: 'https://kristiania.instructure.com' }],
  ['nord.no', { school: 'Nord', canvasOrigin: 'https://canvas.nord.no' }],
  ['inn.no', { school: 'INN', canvasOrigin: 'https://canvas.inn.no' }],
  ['hiof.no', { school: 'HiØ', canvasOrigin: 'https://canvas.hiof.no' }],
  ['mf.no', { school: 'MF', canvasOrigin: 'https://canvas.mf.no' }],
  ['vid.no', { school: 'VID', canvasOrigin: 'https://canvas.vid.no' }],
  ['aho.no', { school: 'AHO', canvasOrigin: 'https://canvas.aho.no' }],
  ['nih.no', { school: 'NIH', canvasOrigin: 'https://canvas.nih.no' }],
  ['khio.no', { school: 'KHiO', canvasOrigin: 'https://canvas.khio.no' }],
];

export function detectSchoolFromEmail(email) {
  if (typeof email !== 'string' || !email.includes('@')) return null;
  const domain = email.trim().toLowerCase().split('@').pop() || '';
  for (const [suffix, info] of SCHOOL_DOMAIN_HINTS) {
    if (domain === suffix || domain.endsWith('.' + suffix)) return info;
  }
  return null;
}

function validateOAuthRedirectUri(rawUri, env) {
  if (typeof rawUri !== 'string' || !rawUri.trim() || rawUri.length > 300) return '';
  let parsed;
  try {
    parsed = new URL(rawUri.trim());
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    return '';
  }
  const allowed = new Set(
    [env?.WEB_ORIGIN, env?.WEB_ADDITIONAL_ORIGIN]
      .filter((v) => typeof v === 'string' && v.trim())
      .map((v) => {
        try { return new URL(v.trim()).origin; } catch { return ''; }
      })
      .filter(Boolean)
  );
  if (allowed.size > 0 && !allowed.has(parsed.origin)) return '';
  return `${parsed.origin}${parsed.pathname}`;
}

async function fetchMicrosoftJwks(force = false) {
  const now = Date.now();
  if (!force && microsoftJwksCache.keys.length && now - microsoftJwksCache.fetchedAt < 3_600_000) {
    return microsoftJwksCache.keys;
  }
  const res = await fetch(MICROSOFT_JWKS_URL, { signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error('Could not reach Microsoft sign-in keys.');
  const body = await res.json();
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  microsoftJwksCache = { keys, fetchedAt: now };
  return keys;
}

export async function verifyMicrosoftIdToken(idToken, expectedClientId, now = Date.now()) {
  if (!expectedClientId) throw new Error('Microsoft Sign-In is not configured yet.');
  if (typeof idToken !== 'string' || idToken.length < 40 || idToken.length > 12_288) {
    throw new Error('Invalid Microsoft token.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed Microsoft token.');
  const [headerB64, payloadB64, sigB64] = parts;
  const headerRaw = fromBase64Url(headerB64);
  const payloadRaw = fromBase64Url(payloadB64);
  const sigBytes = fromBase64Url(sigB64);
  if (!headerRaw || !payloadRaw || !sigBytes) throw new Error('Could not decode Microsoft token.');

  let header;
  let payload;
  try {
    header = JSON.parse(decoder.decode(headerRaw));
    payload = JSON.parse(decoder.decode(payloadRaw));
  } catch {
    throw new Error('Malformed Microsoft token JSON.');
  }
  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string') {
    throw new Error('Unsupported Microsoft token algorithm.');
  }
  const tid = typeof payload?.tid === 'string' ? payload.tid.trim() : '';
  const validTid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tid);
  const expectedIss = validTid ? `https://login.microsoftonline.com/${tid}/v2.0` : '';
  if (!validTid || payload?.iss !== expectedIss) {
    throw new Error('Invalid Microsoft token issuer.');
  }
  if (payload?.aud !== expectedClientId) {
    throw new Error('Microsoft token audience mismatch.');
  }
  if (typeof payload?.sub !== 'string' || payload.sub.length < 6 || payload.sub.length > 160) {
    throw new Error('Missing Microsoft account identifier.');
  }
  if (!Number.isFinite(Number(payload.exp)) || Number(payload.exp) * 1000 <= now - 30_000) {
    throw new Error('Microsoft sign-in expired. Please try again.');
  }

  let keys = await fetchMicrosoftJwks(false);
  let jwk = keys.find((k) => k?.kid === header.kid && k?.kty === 'RSA');
  if (!jwk) {
    keys = await fetchMicrosoftJwks(true);
    jwk = keys.find((k) => k?.kid === header.kid && k?.kty === 'RSA');
  }
  if (!jwk) throw new Error('Microsoft signing key not found.');

  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    sigBytes,
    encoder.encode(`${headerB64}.${payloadB64}`)
  );
  if (!valid) throw new Error('Invalid Microsoft signature.');

  const rawEmail = typeof payload.email === 'string' && payload.email.includes('@')
    ? payload.email.trim().toLowerCase()
    : (typeof payload.preferred_username === 'string' && payload.preferred_username.includes('@')
      ? payload.preferred_username.trim().toLowerCase()
      : '');
  const suggestedName = cleanSuggestedName(
    payload.given_name || (typeof payload.name === 'string' ? payload.name.split(/\s+/)[0] : '') || rawEmail.split('@')[0] || ''
  );
  return {
    provider: 'microsoft',
    sub: payload.sub,
    email: rawEmail,
    emailHint: maskEmail(rawEmail) || 'Microsoft account',
    suggestedName,
    detectedSchool: detectSchoolFromEmail(rawEmail),
  };
}

export async function verifyMicrosoftAuthCode(code, codeVerifier, redirectUri, env, now = Date.now()) {
  const clientId = typeof env?.MICROSOFT_CLIENT_ID === 'string' ? env.MICROSOFT_CLIENT_ID.trim() : '';
  const clientSecret = typeof env?.MICROSOFT_CLIENT_SECRET === 'string' ? env.MICROSOFT_CLIENT_SECRET.trim() : '';
  if (!clientId) throw new Error('Microsoft Sign-In is not configured yet.');
  const cleanRedirect = validateOAuthRedirectUri(redirectUri, env);
  if (!cleanRedirect) throw new Error('Invalid sign-in redirect URL.');
  if (typeof code !== 'string' || code.length < 8 || code.length > 4096) {
    throw new Error('Missing Microsoft authorization code.');
  }
  const form = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code: code.trim(),
    redirect_uri: cleanRedirect,
    scope: 'openid profile email',
  });
  if (typeof codeVerifier === 'string' && /^[A-Za-z0-9._~-]{32,128}$/.test(codeVerifier.trim())) {
    form.set('code_verifier', codeVerifier.trim());
  }
  const tokenHeaders = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json',
  };
  if (clientSecret) {
    form.set('client_secret', clientSecret);
  } else {
    // Public SPA PKCE clients in Microsoft Entra ID require the Origin header on /token.
    tokenHeaders.Origin = new URL(cleanRedirect).origin;
  }
  const res = await fetch(MICROSOFT_TOKEN_URL, {
    method: 'POST',
    headers: tokenHeaders,
    body: form,
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.id_token) {
    throw new Error('Microsoft sign-in could not be completed. Please try again.');
  }
  return verifyMicrosoftIdToken(body.id_token, clientId, now);
}

export async function verifyGitHubAuthCode(code, codeVerifier, redirectUri, env) {
  const clientId = typeof env?.GITHUB_CLIENT_ID === 'string' ? env.GITHUB_CLIENT_ID.trim() : '';
  const clientSecret = typeof env?.GITHUB_CLIENT_SECRET === 'string' ? env.GITHUB_CLIENT_SECRET.trim() : '';
  if (!clientId || !clientSecret) throw new Error('GitHub Sign-In is not configured yet.');
  const cleanRedirect = validateOAuthRedirectUri(redirectUri, env);
  if (!cleanRedirect) throw new Error('Invalid sign-in redirect URL.');
  if (typeof code !== 'string' || code.length < 6 || code.length > 2048) {
    throw new Error('Missing GitHub authorization code.');
  }
  const form = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code: code.trim(),
    redirect_uri: cleanRedirect,
  });
  if (typeof codeVerifier === 'string' && /^[A-Za-z0-9._~-]{32,128}$/.test(codeVerifier.trim())) {
    form.set('code_verifier', codeVerifier.trim());
  }
  const tokRes = await fetch(GITHUB_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: form,
    signal: AbortSignal.timeout(10_000),
  });
  const tokBody = await tokRes.json().catch(() => null);
  const accessToken = typeof tokBody?.access_token === 'string' ? tokBody.access_token.trim() : '';
  if (!tokRes.ok || !accessToken) {
    throw new Error('GitHub sign-in could not be completed. Please try again.');
  }
  const ghHeaders = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Study-OS-Auth',
  };
  const userRes = await fetch(GITHUB_USER_URL, { headers: ghHeaders, signal: AbortSignal.timeout(8_000) });
  const user = await userRes.json().catch(() => null);
  if (!userRes.ok || !user?.id) {
    throw new Error('Could not read GitHub account profile.');
  }
  let verifiedEmail = '';
  try {
    const emRes = await fetch(GITHUB_EMAILS_URL, { headers: ghHeaders, signal: AbortSignal.timeout(6_000) });
    if (emRes.ok) {
      const emails = await emRes.json();
      if (Array.isArray(emails)) {
        const primary = emails.find((e) => e?.primary && e?.verified && typeof e.email === 'string')
          || emails.find((e) => e?.verified && typeof e.email === 'string');
        if (primary) verifiedEmail = primary.email.trim().toLowerCase();
      }
    }
  } catch {}
  const login = typeof user.login === 'string' ? user.login.trim() : '';
  const suggestedName = cleanSuggestedName(
    (typeof user.name === 'string' ? user.name.split(/\s+/)[0] : '') || login || ''
  );
  return {
    provider: 'github',
    sub: String(user.id),
    email: verifiedEmail,
    emailHint: verifiedEmail ? maskEmail(verifiedEmail) : (login ? `@${login.slice(0, 32)}` : 'GitHub account'),
    suggestedName,
    detectedSchool: detectSchoolFromEmail(verifiedEmail),
  };
}

function maskEmail(email) {
  if (typeof email !== 'string' || !email.includes('@')) return '';
  const [local, domain] = email.trim().split('@');
  if (!local || !domain) return '';
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}***@${domain}`.slice(0, 64);
}

function cleanSuggestedName(raw) {
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFC').replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24);
}

async function fetchGoogleJwks(force = false) {
  const now = Date.now();
  if (!force && googleJwksCache.keys.length && now - googleJwksCache.fetchedAt < 3_600_000) {
    return googleJwksCache.keys;
  }
  const res = await fetch(GOOGLE_JWKS_URL, { signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error('Could not reach Google sign-in keys.');
  const body = await res.json();
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  googleJwksCache = { keys, fetchedAt: now };
  return keys;
}

function extractRpId(origin) {
  if (typeof origin !== 'string' || !origin) return '';
  try {
    const u = new URL(origin);
    if (u.protocol === 'https:') return u.hostname;
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return u.hostname;
    return '';
  } catch {
    return '';
  }
}

export async function verifyGoogleIdToken(idToken, expectedClientId, now = Date.now()) {
  if (!expectedClientId) throw new Error('Google Sign-In is not configured yet.');
  if (typeof idToken !== 'string' || idToken.length < 40 || idToken.length > 8192) {
    throw new Error('Invalid Google token.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed Google token.');
  const [headerB64, payloadB64, sigB64] = parts;
  const headerRaw = fromBase64Url(headerB64);
  const payloadRaw = fromBase64Url(payloadB64);
  const sigBytes = fromBase64Url(sigB64);
  if (!headerRaw || !payloadRaw || !sigBytes) throw new Error('Could not decode Google token.');

  let header;
  let payload;
  try {
    header = JSON.parse(decoder.decode(headerRaw));
    payload = JSON.parse(decoder.decode(payloadRaw));
  } catch {
    throw new Error('Malformed Google token JSON.');
  }
  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string') {
    throw new Error('Unsupported Google token algorithm.');
  }
  if (payload?.iss !== 'https://accounts.google.com' && payload?.iss !== 'accounts.google.com') {
    throw new Error('Invalid Google token issuer.');
  }
  if (payload?.aud !== expectedClientId) {
    throw new Error('Google token audience mismatch.');
  }
  if (payload?.email_verified !== true) {
    throw new Error('Use a verified Google account.');
  }
  if (typeof payload?.sub !== 'string' || payload.sub.length < 6 || payload.sub.length > 128) {
    throw new Error('Missing Google account identifier.');
  }
  if (!Number.isFinite(Number(payload.exp)) || Number(payload.exp) * 1000 <= now - 30_000) {
    throw new Error('Google sign-in expired. Try again.');
  }
  if (payload.nbf && Number(payload.nbf) * 1000 > now + 60_000) {
    throw new Error('Google token not yet valid.');
  }

  let keys;
  try {
    keys = await fetchGoogleJwks(false);
  } catch {
    throw new Error('Could not reach Google sign-in keys.');
  }
  let jwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA' && (!k.use || k.use === 'sig'));
  if (!jwk) {
    try {
      keys = await fetchGoogleJwks(true);
    } catch {
      throw new Error('Could not reach Google sign-in keys.');
    }
    jwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA' && (!k.use || k.use === 'sig'));
  }
  if (!jwk) throw new Error('Google signing key not found.');

  let ok = false;
  try {
    const pubKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    ok = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      pubKey,
      sigBytes,
      encoder.encode(`${headerB64}.${payloadB64}`)
    );
  } catch {
    ok = false;
  }
  if (!ok) throw new Error('Google token signature verification failed.');

  return {
    sub: payload.sub,
    email: cleanContactEmail(payload.email || ''),
    emailHint: maskEmail(payload.email || ''),
    suggestedName: cleanSuggestedName(payload.given_name || payload.name || ''),
  };
}

const ALLOWED_SECONDARY_LANGS = new Set([
  '', 'nb', 'nn', 'sv', 'da', 'ar', 'ur', 'pl', 'de', 'fr', 'es',
  'zh', 'hi', 'uk', 'lt', 'so', 'vi', 'pt', 'it', 'ru', 'tr', 'fa', 'ko', 'ja',
]);
const SIMPLE_EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

export function cleanSecondaryLanguage(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return ALLOWED_SECONDARY_LANGS.has(s) ? s : '';
}

export function cleanContactEmail(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  return SIMPLE_EMAIL_RE.test(s) && s.length <= 254 ? s : '';
}

export function maskEmailHint(raw) {
  const s = String(raw || '').trim();
  const at = s.indexOf('@');
  if (at <= 0) return '';
  return `${s[0]}***${s.slice(at)}`;
}

export function toBase64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]{1,4096}$/.test(str)) return null;
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function derToP1363(der) {
  if (!(der instanceof Uint8Array) || der.length < 8 || der[0] !== 0x30) return null;
  let offset = 1;
  let seqLen = der[offset++];
  if (seqLen & 0x80) {
    const lenBytes = seqLen & 0x7f;
    if (lenBytes === 0 || lenBytes > 2 || offset + lenBytes > der.length) return null;
    seqLen = 0;
    for (let i = 0; i < lenBytes; i++) seqLen = (seqLen << 8) | der[offset++];
  }
  if (offset + seqLen !== der.length) return null;

  function readInt() {
    if (offset + 2 > der.length || der[offset++] !== 0x02) return null;
    const len = der[offset++];
    if (len === 0 || (len & 0x80) || offset + len > der.length) return null;
    let slice = der.subarray(offset, offset + len);
    offset += len;
    if (slice.length === 33 && slice[0] === 0x00) slice = slice.subarray(1);
    if (slice.length > 32) return null;
    return slice;
  }

  const r = readInt();
  const s = readInt();
  if (!r || !s || offset !== der.length) return null;

  const out = new Uint8Array(64);
  out.set(r, 32 - r.length);
  out.set(s, 64 - s.length);
  return out;
}

function bytesEqual(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function cleanLabel(raw, fallback = 'Browser session') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, 48) : fallback;
}

async function importPasskeySpki(spkiBytes, algorithm) {
  if (algorithm === -7) {
    return crypto.subtle.importKey('spki', spkiBytes, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  }
  if (algorithm === -257) {
    return crypto.subtle.importKey('spki', spkiBytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  }
  throw new Error('Unsupported passkey algorithm.');
}

async function createDeviceSession(db, profileId, label, now, digest, hex) {
  const token = 'soc1_' + hex(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await digest(token);
  await db.prepare(
    'INSERT INTO profile_sessions(token_hash, profile_id, label, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)'
  ).bind(tokenHash, profileId, cleanLabel(label), now, now).run();
  // Trim oldest sessions beyond cap
  await db.prepare(`
    DELETE FROM profile_sessions WHERE profile_id = ? AND token_hash NOT IN (
      SELECT token_hash FROM profile_sessions WHERE profile_id = ? ORDER BY last_used_at DESC LIMIT ?
    )
  `).bind(profileId, profileId, MAX_SESSIONS_PER_PROFILE).run();
  return token;
}

function parseClientData(b64) {
  const raw = fromBase64Url(b64);
  if (!raw || raw.length > 2048) return null;
  try {
    const json = JSON.parse(decoder.decode(raw));
    return { raw, json };
  } catch {
    return null;
  }
}

export async function handlePublicAuth({
  request, path, db, env, now, data, reply, digest, hex,
  verifyJoinProof, consumeInviteUse, grantArchivePass, getJoinSettings, equalProof, nicknamePattern,
}) {
  if (path === '/auth/config' && request.method === 'GET') {
    const googleClientId = typeof env.GOOGLE_CLIENT_ID === 'string' ? env.GOOGLE_CLIENT_ID.trim() : '';
    const microsoftClientId = typeof env.MICROSOFT_CLIENT_ID === 'string' ? env.MICROSOFT_CLIENT_ID.trim() : '';
    const githubClientId = (typeof env.GITHUB_CLIENT_ID === 'string' && env.GITHUB_CLIENT_ID.trim() && typeof env.GITHUB_CLIENT_SECRET === 'string' && env.GITHUB_CLIENT_SECRET.trim())
      ? env.GITHUB_CLIENT_ID.trim()
      : '';
    const siteKey = turnstileSiteKey(env);
    const settings = getJoinSettings ? await getJoinSettings(db, env) : { signupsOpen: true, archivePassEnabled: true, requireInviteForGoogle: false };
    const anyOAuth = Boolean(googleClientId || microsoftClientId || githubClientId);
    return reply({
      googleClientId,
      microsoftClientId,
      githubClientId,
      turnstileSiteKey: siteKey,
      openSignup: Boolean(siteKey),
      googleOpenSignup: Boolean(googleClientId) && !settings.requireInviteForGoogle,
      oauthOpenSignup: anyOAuth && !settings.requireInviteForGoogle,
      requireCodeOnLogin: Boolean(settings.requireInviteForGoogle),
      archivePassEnabled: Boolean(settings.archivePassEnabled),
      signupsOpen: Boolean(settings.signupsOpen),
      recoveryEnabled: true,
    });
  }
  if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
  const webOrigin = request.headers.get('Origin') || '';
  const rpId = extractRpId(webOrigin);

  if (path === '/auth/recovery') {
    const key = typeof data.key === 'string' && data.key.length <= 100
      ? data.key.trim().toUpperCase().replace(/[\s-]/g, '')
      : '';
    if (!/^[A-HJ-NP-Z2-9]{32}$/.test(key)) {
      return reply({ error: 'Enter the 32-character recovery key you saved.' }, 400);
    }
    const row = await db.prepare(`
      SELECT p.id, p.nickname FROM recovery_keys r JOIN profiles p ON p.id = r.profile_id
      WHERE r.key_hash = ?
    `).bind(await digest('recovery:' + key)).first();
    if (!row) return reply({ error: 'That recovery key is invalid.' }, 401);
    const token = await createDeviceSession(db, row.id, cleanLabel(data.label, 'Recovered device'), now, digest, hex);
    return reply({ token, profileId: row.id, nickname: row.nickname });
  }

  const finishOAuthProviderSignIn = async (provider, verified, labelFallback) => {
    const existing = await db.prepare(`
      SELECT l.profile_id, p.nickname
      FROM oauth_links l JOIN profiles p ON p.id = l.profile_id
      WHERE l.provider = ? AND l.provider_sub = ?
    `).bind(provider, verified.sub).first();

    if (existing) {
      const token = await createDeviceSession(
        db,
        existing.profile_id,
        cleanLabel(data.label, labelFallback),
        now,
        digest,
        hex
      );
      return reply({ token, profileId: existing.profile_id, nickname: existing.nickname, provider });
    }

    await db.prepare('DELETE FROM oauth_pending WHERE expires_at < ?').bind(now).run();
    const ticket = toBase64Url(crypto.getRandomValues(new Uint8Array(24)));
    await db.prepare(`
      INSERT INTO oauth_pending(ticket, provider, provider_sub, email_hint, verified_email, suggested_name, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(ticket, provider, verified.sub, verified.emailHint, verified.email || '', verified.suggestedName, now + OAUTH_PENDING_TTL_MS).run();

    return reply({
      needsJoin: true,
      provider,
      ticket,
      suggestedName: verified.suggestedName,
      emailHint: verified.emailHint,
      detectedSchool: verified.detectedSchool || detectSchoolFromEmail(verified.email || '') || null,
    });
  };

  if (path === '/auth/google') {
    const clientId = typeof env.GOOGLE_CLIENT_ID === 'string' ? env.GOOGLE_CLIENT_ID.trim() : '';
    let verified;
    try {
      verified = await verifyGoogleIdToken(data.idToken, clientId, now);
    } catch (err) {
      return reply({ error: err.message || 'Google sign-in failed.' }, 401);
    }
    return finishOAuthProviderSignIn('google', verified, 'Google sign-in');
  }

  if (path === '/auth/microsoft') {
    let verified;
    try {
      verified = await verifyMicrosoftAuthCode(data.code, data.codeVerifier, data.redirectUri, env, now);
    } catch (err) {
      const status = /redirect/i.test(err?.message || '') ? 400 : 401;
      return reply({ error: err.message || 'Microsoft sign-in failed.' }, status);
    }
    return finishOAuthProviderSignIn('microsoft', verified, 'Microsoft sign-in');
  }

  if (path === '/auth/github') {
    let verified;
    try {
      verified = await verifyGitHubAuthCode(data.code, data.codeVerifier, data.redirectUri, env);
    } catch (err) {
      const status = /redirect/i.test(err?.message || '') ? 400 : 401;
      return reply({ error: err.message || 'GitHub sign-in failed.' }, status);
    }
    return finishOAuthProviderSignIn('github', verified, 'GitHub sign-in');
  }

  if (path === '/auth/google/complete' || path === '/auth/oauth/complete') {
    const ticket = typeof data.ticket === 'string' ? data.ticket.trim() : '';
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(ticket)) {
      return reply({ error: 'Sign-up session expired. Please try signing in again.' }, 401);
    }
    const pending = await db.prepare(
      'SELECT ticket, provider, provider_sub, email_hint, verified_email FROM oauth_pending WHERE ticket = ? AND expires_at >= ?'
    ).bind(ticket, now).first();
    if (!pending || !VALID_OAUTH_PROVIDERS.has(pending.provider)) {
      return reply({ error: 'Sign-up session expired. Please try signing in again.' }, 401);
    }
    const prov = pending.provider;
    const provTitle = prov === 'microsoft' ? 'Microsoft' : prov === 'github' ? 'GitHub' : 'Google';

    const check = await verifyJoinProof(db, env, data.proof, now, equalProof, true, data.proofUpper || '');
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
    const contactEmail = newsletterOptIn ? cleanContactEmail(data.contactEmail || pending.verified_email || '') : '';
    const newsletterOptInAt = newsletterOptIn ? now : 0;
    const tosAcceptedAt = data.tosAccepted === false ? 0 : now;

    const consumed = await db.prepare(
      'DELETE FROM oauth_pending WHERE ticket = ? AND provider = ? AND expires_at >= ?'
    ).bind(ticket, prov, now).run();
    if (!consumed.meta.changes) {
      return reply({ error: `${provTitle} sign-up session already used.` }, 409);
    }

    const id = crypto.randomUUID();
    const primaryToken = 'soc1_' + hex(crypto.getRandomValues(new Uint8Array(32)));
    const inserted = await db.prepare(`
      INSERT OR IGNORE INTO profiles(id, token_hash, nickname, secondary_language, school, major, canvas_origin, newsletter_opt_in, newsletter_opt_in_at, contact_email, tos_accepted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, await digest(primaryToken), nickname, secondaryLanguage, school, major, canvasOrigin, newsletterOptIn, newsletterOptInAt, contactEmail, tosAcceptedAt).run();
    if (!inserted.meta.changes) {
      await db.prepare(`
        INSERT OR IGNORE INTO oauth_pending(ticket, provider, provider_sub, email_hint, verified_email, suggested_name, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(ticket, prov, pending.provider_sub, pending.email_hint, pending.verified_email || '', nickname, now + OAUTH_PENDING_TTL_MS).run();
      return reply({ error: 'That nickname is taken.' }, 409);
    }

    if (check.inviteId && !await consumeInviteUse(db, check.inviteId, now)) {
      await db.prepare('DELETE FROM profiles WHERE id = ?').bind(id).run();
      return reply({ error: 'That access code is no longer available.' }, 403);
    }
    if (check.inviteId && grantArchivePass) {
      await grantArchivePass(db, id, check.inviteId, now);
    }

    const linked = await db.prepare(`
      INSERT OR IGNORE INTO oauth_links(provider, provider_sub, profile_id, email_hint, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).bind(prov, pending.provider_sub, id, pending.email_hint, now).run();
    if (!linked.meta.changes) {
      await db.prepare('DELETE FROM profiles WHERE id = ?').bind(id).run();
      return reply({ error: `This ${provTitle} account is already linked to another profile.` }, 409);
    }

    const sessionToken = await createDeviceSession(
      db,
      id,
      cleanLabel(data.label, `${provTitle} sign-in`),
      now,
      digest,
      hex
    );
    recordServerSignup({
      db, profileId: id, method: `oauth_${prov}`, client: data.client || 'web', now,
    }).catch(() => {});
    return reply({ token: sessionToken, profileId: id, nickname, provider: prov }, 201);
  }

  if (path === '/auth/passkey/login/options') {
    if (!webOrigin || !rpId) return reply({ error: 'Passkeys require a valid web origin.' }, 400);
    await db.prepare('DELETE FROM auth_challenges WHERE expires_at < ?').bind(now).run();
    const challenge = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    await db.prepare(
      'INSERT INTO auth_challenges(challenge, profile_id, kind, expires_at) VALUES (?, ?, ?, ?)'
    ).bind(challenge, '', 'login', now + CHALLENGE_TTL_MS).run();
    return reply({
      challenge,
      rpId,
      timeout: 60000,
      userVerification: 'preferred',
    });
  }

  if (path === '/auth/passkey/login/verify') {
    if (!webOrigin || !rpId) return reply({ error: 'Passkeys require a valid web origin.' }, 400);
    const credId = typeof data.credentialId === 'string' ? data.credentialId.trim() : '';
    if (!/^[A-Za-z0-9_-]{8,512}$/.test(credId)) {
      return reply({ error: 'Invalid passkey credential.' }, 400);
    }
    const clientData = parseClientData(data.clientDataJSON);
    const authData = fromBase64Url(data.authenticatorData);
    const sigBytes = fromBase64Url(data.signature);
    if (!clientData || !authData || authData.length < 37 || !sigBytes) {
      return reply({ error: 'Invalid passkey assertion.' }, 400);
    }
    const { type, origin, challenge, crossOrigin } = clientData.json || {};
    if (type !== 'webauthn.get' || origin !== webOrigin || crossOrigin === true || typeof challenge !== 'string') {
      return reply({ error: 'Passkey origin or type mismatch.' }, 400);
    }

    // Consume single-use login challenge atomically
    const chDel = await db.prepare(
      "DELETE FROM auth_challenges WHERE challenge = ? AND kind = 'login' AND expires_at >= ?"
    ).bind(challenge, now).run();
    if (!chDel.meta.changes) {
      return reply({ error: 'Sign-in request expired. Try again.' }, 401);
    }

    // Verify RP ID hash & User Present bit
    const expectedRpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(rpId)));
    if (!bytesEqual(authData.subarray(0, 32), expectedRpHash)) {
      return reply({ error: 'Passkey domain mismatch.' }, 401);
    }
    if ((authData[32] & 0x01) === 0) {
      return reply({ error: 'User presence check failed.' }, 401);
    }

    const row = await db.prepare(`
      SELECT k.credential_id, k.profile_id, k.public_key_spki, k.algorithm, k.sign_count, p.nickname
      FROM passkeys k JOIN profiles p ON p.id = k.profile_id
      WHERE k.credential_id = ?
    `).bind(credId).first();
    if (!row) {
      return reply({ error: 'No Study-OS profile found for this passkey.' }, 401);
    }

    const spki = fromBase64Url(row.public_key_spki);
    if (!spki) return reply({ error: 'Stored passkey is corrupt.' }, 500);

    const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientData.raw));
    const signedPayload = new Uint8Array(authData.length + clientDataHash.length);
    signedPayload.set(authData, 0);
    signedPayload.set(clientDataHash, authData.length);

    let verified = false;
    try {
      const cryptoKey = await importPasskeySpki(spki, Number(row.algorithm));
      if (Number(row.algorithm) === -7) {
        const rawSig = derToP1363(sigBytes);
        if (rawSig) {
          verified = await crypto.subtle.verify(
            { name: 'ECDSA', hash: 'SHA-256' },
            cryptoKey,
            rawSig,
            signedPayload
          );
        }
      } else if (Number(row.algorithm) === -257) {
        verified = await crypto.subtle.verify(
          { name: 'RSASSA-PKCS1-v1_5' },
          cryptoKey,
          sigBytes,
          signedPayload
        );
      }
    } catch {
      verified = false;
    }

    if (!verified) {
      return reply({ error: 'Passkey verification failed.' }, 401);
    }

    const view = new DataView(authData.buffer, authData.byteOffset + 33, 4);
    const incomingCount = view.getUint32(0, false);
    const storedCount = Number(row.sign_count || 0);
    if (storedCount > 0 && incomingCount > 0 && incomingCount <= storedCount) {
      return reply({ error: 'Passkey counter check failed.' }, 401);
    }

    await db.prepare(
      'UPDATE passkeys SET sign_count = ?, last_used_at = ? WHERE credential_id = ?'
    ).bind(Math.max(storedCount, incomingCount), now, credId).run();

    const token = await createDeviceSession(
      db,
      row.profile_id,
      cleanLabel(data.label, 'Passkey device'),
      now,
      digest,
      hex
    );
    return reply({ token, profileId: row.profile_id, nickname: row.nickname });
  }

  if (path === '/auth/link-redeem' || path === '/auth/extension-link') {
    const rawCode = typeof data.code === 'string' ? data.code.toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
    if (!/^[A-Z2-9]{6}$/.test(rawCode)) {
      return reply({ error: 'Enter a valid 6-character device code (e.g. K7M-9P2).' }, 400);
    }
    const codeHash = await digest('link:' + rawCode);
    const found = await db.prepare(`
      SELECT l.code_hash, l.profile_id, p.nickname
      FROM device_link_codes l JOIN profiles p ON p.id = l.profile_id
      WHERE l.code_hash = ? AND l.expires_at >= ?
    `).bind(codeHash, now).first();
    if (!found) {
      return reply({ error: 'That device code is invalid or expired.' }, 401);
    }
    const consumed = await db.prepare(
      'DELETE FROM device_link_codes WHERE code_hash = ? AND expires_at >= ?'
    ).bind(codeHash, now).run();
    if (!consumed.meta.changes) {
      return reply({ error: 'That device code was already used.' }, 401);
    }
    const token = await createDeviceSession(
      db,
      found.profile_id,
      cleanLabel(data.label, 'Linked device'),
      now,
      digest,
      hex
    );
    return reply({ token, profileId: found.profile_id, nickname: found.nickname });
  }

  return reply({ error: 'Unknown auth route.' }, 404);
}

export async function handleAuthedAuth({ request, path, db, env, me, tokenHash, now, data, reply, digest }) {
  const webOrigin = request.headers.get('Origin') || '';
  const rpId = extractRpId(webOrigin);

  if (path === '/auth/recovery/create' && request.method === 'POST') {
    const raw = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => LINK_ALPHABET[byte & 31]).join('');
    await db.prepare(`
      INSERT INTO recovery_keys(profile_id, key_hash, created_at) VALUES (?, ?, ?)
      ON CONFLICT(profile_id) DO UPDATE SET key_hash = excluded.key_hash, created_at = excluded.created_at
    `).bind(me.id, await digest('recovery:' + raw), now).run();
    return reply({ key: raw.match(/.{4}/g).join('-') }, 201);
  }

  if (path === '/auth/devices' && request.method === 'GET') {
    const [keysRes, sessRes, oauthRes] = await Promise.all([
      db.prepare(`
        SELECT credential_id AS id, label, algorithm, created_at AS createdAt, last_used_at AS lastUsedAt
        FROM passkeys WHERE profile_id = ? ORDER BY created_at DESC LIMIT 20
      `).bind(me.id).all(),
      db.prepare(`
        SELECT token_hash, label, created_at AS createdAt, last_used_at AS lastUsedAt
        FROM profile_sessions WHERE profile_id = ? ORDER BY last_used_at DESC LIMIT 25
      `).bind(me.id).all(),
      db.prepare(`
        SELECT provider, email_hint AS emailHint, created_at AS createdAt
        FROM oauth_links WHERE profile_id = ? LIMIT 10
      `).bind(me.id).all(),
    ]);
    const sessions = (sessRes.results || []).map((row) => ({
      id: row.token_hash.slice(0, 16),
      label: row.label || 'Browser session',
      createdAt: Number(row.createdAt || 0),
      lastUsedAt: Number(row.lastUsedAt || 0),
      current: row.token_hash === tokenHash,
    }));
    const oauthByProv = new Map((oauthRes.results || []).map((r) => [r.provider, r]));
    const fmtOAuth = (p) => {
      const r = oauthByProv.get(p);
      return r ? { linked: true, emailHint: r.emailHint || '', createdAt: Number(r.createdAt || 0) } : { linked: false };
    };
    const googleClientId = typeof env.GOOGLE_CLIENT_ID === 'string' ? env.GOOGLE_CLIENT_ID.trim() : '';
    const microsoftClientId = typeof env.MICROSOFT_CLIENT_ID === 'string' ? env.MICROSOFT_CLIENT_ID.trim() : '';
    const githubEnabled = Boolean(
      typeof env.GITHUB_CLIENT_ID === 'string' && env.GITHUB_CLIENT_ID.trim()
      && typeof env.GITHUB_CLIENT_SECRET === 'string' && env.GITHUB_CLIENT_SECRET.trim()
    );
    return reply({
      passkeys: keysRes.results || [],
      sessions,
      googleEnabled: Boolean(googleClientId),
      google: fmtOAuth('google'),
      microsoftEnabled: Boolean(microsoftClientId),
      microsoft: fmtOAuth('microsoft'),
      githubEnabled,
      github: fmtOAuth('github'),
    });
  }

  const linkVerifiedProvider = async (provider, verified, label) => {
    const existing = await db.prepare(
      'SELECT profile_id FROM oauth_links WHERE provider = ? AND provider_sub = ?'
    ).bind(provider, verified.sub).first();
    if (existing && existing.profile_id !== me.id) {
      return reply({ error: `This ${label} account is already linked to another Study-OS profile.` }, 409);
    }
    await db.prepare('DELETE FROM oauth_links WHERE provider = ? AND profile_id = ?').bind(provider, me.id).run();
    await db.prepare(`
      INSERT INTO oauth_links(provider, provider_sub, profile_id, email_hint, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).bind(provider, verified.sub, me.id, verified.emailHint, now).run();
    return reply({ ok: true, provider, emailHint: verified.emailHint });
  };

  if (path === '/auth/google/link' && request.method === 'POST') {
    const clientId = typeof env.GOOGLE_CLIENT_ID === 'string' ? env.GOOGLE_CLIENT_ID.trim() : '';
    let verified;
    try {
      verified = await verifyGoogleIdToken(data.idToken, clientId, now);
    } catch (err) {
      return reply({ error: err.message || 'Could not verify Google account.' }, 401);
    }
    return linkVerifiedProvider('google', verified, 'Google');
  }

  if (path === '/auth/google/unlink' && request.method === 'POST') {
    await db.prepare("DELETE FROM oauth_links WHERE provider = 'google' AND profile_id = ?").bind(me.id).run();
    return reply({ ok: true });
  }

  if (path === '/auth/microsoft/link' && request.method === 'POST') {
    let verified;
    try {
      verified = await verifyMicrosoftAuthCode(data.code, data.codeVerifier, data.redirectUri, env, now);
    } catch (err) {
      const status = /redirect/i.test(err?.message || '') ? 400 : 401;
      return reply({ error: err.message || 'Could not verify Microsoft account.' }, status);
    }
    return linkVerifiedProvider('microsoft', verified, 'Microsoft');
  }

  if (path === '/auth/microsoft/unlink' && request.method === 'POST') {
    await db.prepare("DELETE FROM oauth_links WHERE provider = 'microsoft' AND profile_id = ?").bind(me.id).run();
    return reply({ ok: true });
  }

  if (path === '/auth/github/link' && request.method === 'POST') {
    let verified;
    try {
      verified = await verifyGitHubAuthCode(data.code, data.codeVerifier, data.redirectUri, env);
    } catch (err) {
      const status = /redirect/i.test(err?.message || '') ? 400 : 401;
      return reply({ error: err.message || 'Could not verify GitHub account.' }, status);
    }
    return linkVerifiedProvider('github', verified, 'GitHub');
  }

  if (path === '/auth/github/unlink' && request.method === 'POST') {
    await db.prepare("DELETE FROM oauth_links WHERE provider = 'github' AND profile_id = ?").bind(me.id).run();
    return reply({ ok: true });
  }

  if (path === '/auth/passkey/register/options' && request.method === 'POST') {
    if (!webOrigin || !rpId) return reply({ error: 'Passkeys require a valid web origin.' }, 400);
    await db.prepare('DELETE FROM auth_challenges WHERE expires_at < ?').bind(now).run();
    const existing = await db.prepare('SELECT credential_id FROM passkeys WHERE profile_id = ?')
      .bind(me.id).all();
    if ((existing.results || []).length >= MAX_PASSKEYS_PER_PROFILE) {
      return reply({ error: 'Remove an existing passkey before adding another.' }, 409);
    }
    const challenge = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    await db.prepare(
      'INSERT INTO auth_challenges(challenge, profile_id, kind, expires_at) VALUES (?, ?, ?, ?)'
    ).bind(challenge, me.id, 'register', now + CHALLENGE_TTL_MS).run();

    return reply({
      challenge,
      rp: { name: 'Study-OS', id: rpId },
      user: {
        id: toBase64Url(encoder.encode(me.id)),
        name: me.nickname,
        displayName: me.nickname,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      excludeCredentials: (existing.results || []).map((r) => ({ id: r.credential_id, type: 'public-key' })),
      authenticatorSelection: {
        residentKey: 'required',
        requireResidentKey: true,
        userVerification: 'preferred',
      },
      attestation: 'none',
      timeout: 60000,
    });
  }

  if (path === '/auth/passkey/register/verify' && request.method === 'POST') {
    if (!webOrigin || !rpId) return reply({ error: 'Passkeys require a valid web origin.' }, 400);
    const credId = typeof data.credentialId === 'string' ? data.credentialId.trim() : '';
    const alg = Number(data.algorithm);
    const spkiB64 = typeof data.publicKeySpki === 'string' ? data.publicKeySpki.trim() : '';
    if (!/^[A-Za-z0-9_-]{8,512}$/.test(credId) || (alg !== -7 && alg !== -257)) {
      return reply({ error: 'Unsupported passkey format.' }, 400);
    }
    const clientData = parseClientData(data.clientDataJSON);
    const authData = fromBase64Url(data.authenticatorData);
    const spkiBytes = fromBase64Url(spkiB64);
    if (!clientData || !authData || authData.length < 37 || !spkiBytes) {
      return reply({ error: 'Incomplete passkey registration data.' }, 400);
    }
    const { type, origin, challenge, crossOrigin } = clientData.json || {};
    if (type !== 'webauthn.create' || origin !== webOrigin || crossOrigin === true || typeof challenge !== 'string') {
      return reply({ error: 'Passkey origin or type mismatch.' }, 400);
    }

    const chDel = await db.prepare(
      "DELETE FROM auth_challenges WHERE challenge = ? AND profile_id = ? AND kind = 'register' AND expires_at >= ?"
    ).bind(challenge, me.id, now).run();
    if (!chDel.meta.changes) {
      return reply({ error: 'Passkey setup expired. Try again.' }, 401);
    }

    const expectedRpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(rpId)));
    if (!bytesEqual(authData.subarray(0, 32), expectedRpHash) || (authData[32] & 0x01) === 0) {
      return reply({ error: 'Passkey domain or presence check failed.' }, 400);
    }

    try {
      await importPasskeySpki(spkiBytes, alg);
    } catch {
      return reply({ error: 'Invalid passkey public key.' }, 400);
    }

    const view = new DataView(authData.buffer, authData.byteOffset + 33, 4);
    const signCount = view.getUint32(0, false);
    const label = cleanLabel(data.label, 'Passkey');
    const inserted = await db.prepare(`
      INSERT OR IGNORE INTO passkeys(credential_id, profile_id, public_key_spki, algorithm, sign_count, label, created_at, last_used_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(credId, me.id, spkiB64, alg, signCount, label, now, now).run();
    if (!inserted.meta.changes) {
      return reply({ error: 'This passkey is already registered.' }, 409);
    }
    return reply({ ok: true, id: credId, label }, 201);
  }

  if (path === '/auth/passkey/delete' && request.method === 'POST') {
    const credId = typeof data.id === 'string' ? data.id.trim() : '';
    if (!credId || credId.length > 512) return reply({ error: 'Choose a passkey.' }, 400);
    await db.prepare('DELETE FROM passkeys WHERE credential_id = ? AND profile_id = ?')
      .bind(credId, me.id).run();
    return reply({ ok: true });
  }

  if (path === '/auth/link-code' && request.method === 'POST') {
    await db.prepare('DELETE FROM device_link_codes WHERE expires_at < ?').bind(now).run();
    const recent = await db.prepare(
      'SELECT COUNT(*) AS n FROM device_link_codes WHERE profile_id = ? AND created_at >= ?'
    ).bind(me.id, now - 3_600_000).first();
    if (Number(recent?.n || 0) >= 8) {
      return reply({ error: 'Too many device codes created recently. Wait a few minutes.' }, 429);
    }
    const rand = crypto.getRandomValues(new Uint8Array(6));
    let raw = '';
    for (let i = 0; i < 6; i++) raw += LINK_ALPHABET[rand[i] % LINK_ALPHABET.length];
    const codeHash = await digest('link:' + raw);
    const expiresAt = now + LINK_CODE_TTL_MS;
    await db.prepare(
      'INSERT INTO device_link_codes(code_hash, profile_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
    ).bind(codeHash, me.id, expiresAt, now).run();
    return reply({ code: `${raw.slice(0, 3)}-${raw.slice(3)}`, expiresAt }, 201);
  }

  if (path === '/auth/session/revoke' && request.method === 'POST') {
    const idPrefix = typeof data.id === 'string' ? data.id.trim() : '';
    if (!/^[0-9a-f]{16}$/.test(idPrefix)) return reply({ error: 'Invalid session.' }, 400);
    await db.prepare(
      'DELETE FROM profile_sessions WHERE profile_id = ? AND substr(token_hash, 1, 16) = ?'
    ).bind(me.id, idPrefix).run();
    return reply({ ok: true });
  }

  if (path === '/auth/logout' && request.method === 'POST') {
    await db.prepare('DELETE FROM profile_sessions WHERE token_hash = ? AND profile_id = ?')
      .bind(tokenHash, me.id).run();
    return reply({ ok: true });
  }

  return reply({ error: 'Unknown auth route.' }, 404);
}
