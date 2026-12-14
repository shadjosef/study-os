import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import worker, { equalProof, normalizeOrigin } from '../../community/worker.mjs';
import { isAllowedTimetableUrl, isPrivateOrIpHost } from '../../community/timeedit.mjs';
import { handleMaterials } from '../../community/materials.mjs';
import { handleAi } from '../../community/ai.mjs';
import { handleJournal } from '../../community/journal.mjs';
import { verifyMicrosoftIdToken } from '../../community/auth.mjs';
import {
  normalizeTopicFingerprint,
  mergeTopicsWithDiff,
  cleanBiPortalUrl,
  cleanPortalSnapshot,
  detectMajorFromCourseList,
  isNonCourseShell,
} from '../../community/courses.mjs';
import {
  handlePublicBooks,
  normalizeIsbn13,
  stripCourseCodePrefix,
  sanitizeBookQuery,
  sanitizeBookUrl,
  sanitizeBookImageUrl,
  buildAdtractionDeepLink,
  normalizeAndRankOffers,
  resetApprovedProgramsCache,
} from '../../community/books.mjs';
import {
  handlePublicPensum,
  toBiCourseSlug,
  getBiSlugCandidates,
  extractIsbn13,
  cleanPubYear,
  parseCsv,
  parseRis,
  mergeBiCsvAndRis,
  parseBiCourseRdf,
  parseBiSearchResults,
  matchesLegantoCourseCode,
  parseLegantoCourseTerm,
  parseLegantoCitations,
  computePensumYearDiff,
  buildOfficialCurriculumLinks,
} from '../../community/pensum.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COMMUNITY_DIR = path.resolve(__dirname, '../../community');

const ALLOWED_ORIGIN = 'https://studyos.no';
const ALT_ORIGIN = 'https://shadjosef.github.io';
const WORKER_URL = 'https://study-os-community.example.workers.dev';
const VALID_TOKEN = 'soc1_' + 'a'.repeat(64);
const VALID_PROFILE_ID = '11111111-2222-4333-8444-555555555555';

async function sha256Hex(str) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function makeMockDb(handlers = {}) {
  const queries = [];
  return {
    queries,
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
        async first() {
          queries.push({ op: 'first', sql, bound });
          if (handlers.first) return handlers.first(sql, bound);
          return null;
        },
        async all() {
          queries.push({ op: 'all', sql, bound });
          if (handlers.all) return handlers.all(sql, bound);
          return { results: [] };
        },
        async run() {
          queries.push({ op: 'run', sql, bound });
          if (handlers.run) return handlers.run(sql, bound);
          return { meta: { changes: 1 } };
        },
      };
      return stmt;
    },
  };
}

function makeEnv(overrides = {}) {
  return {
    WEB_ORIGIN: ALLOWED_ORIGIN,
    WEB_ADDITIONAL_ORIGIN: ALT_ORIGIN,
    DB: makeMockDb(),
    ...overrides,
  };
}

function assertBaseSecurityHeaders(res) {
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(res.headers.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.equal(res.headers.get('X-Frame-Options'), 'DENY');
  assert.equal(res.headers.get('Access-Control-Allow-Credentials'), null);
}

async function makeAuthedEnv({ isAdmin = false, extraDb = {}, envOverrides = {}, profileOverrides = {} } = {}) {
  const tokenHash = await sha256Hex(VALID_TOKEN);
  const profileRow = {
    id: VALID_PROFILE_ID,
    primary_token_hash: tokenHash,
    nickname: 'Ada',
    avatar: 'preset:owl',
    bio: 'Studying finance',
    nickname_changed_at: 0,
    secondary_language: 'nb',
    school: 'BI Oslo',
    major: 'Finance',
    canvas_origin: 'https://canvas.bi.no',
    newsletter_opt_in: 1,
    newsletter_opt_in_at: 1_700_000_000_000,
    contact_email: 'ada.secret@example.edu',
    tos_accepted_at: 1_700_000_000_000,
    study_minutes: 120,
    break_minutes: 15,
    break_count: 2,
    last_break_at: 1_700_000_000_000,
    completed: 10,
    attempts: 12,
    accuracy: 83,
    break_ends_at: Date.now() + 600_000,
    expires_at: Date.now() + 600_000,
    session_created_at: 1_700_000_000_000,
    session_last_used_at: Date.now(),
    ...profileOverrides,
  };
  const db = makeMockDb({
    async first(sql, bound) {
      if (sql.includes('FROM profiles LEFT JOIN presence') && bound[0] === tokenHash) {
        return profileRow;
      }
      if (extraDb.first) return extraDb.first(sql, bound);
      return null;
    },
    all: extraDb.all,
    run: extraDb.run,
  });
  return makeEnv({
    DB: db,
    ...(isAdmin ? { ADMIN_TOKEN_HASH: tokenHash } : {}),
    ...envOverrides,
  });
}

// ---------------------------------------------------------------------------
// 1. Static Security Audit across ALL community/*.mjs
// ---------------------------------------------------------------------------
test('static audit: zero unparameterized D1 SQL or dynamic code execution in community/*.mjs', async () => {
  const entries = (await fs.readdir(COMMUNITY_DIR)).filter((f) => f.endsWith('.mjs')).sort();
  assert.ok(entries.length >= 12, `Expected >= 12 worker modules, found ${entries.length}`);

  for (const file of entries) {
    const src = await fs.readFile(path.join(COMMUNITY_DIR, file), 'utf8');

    // No eval / new Function
    assert.equal(/\beval\s*\(/.test(src), false, `${file}: forbidden eval()`);
    assert.equal(/\bnew\s+Function\s*\(/.test(src), false, `${file}: forbidden new Function()`);

    // Inspect every .prepare(...) call
    const prepareRegex = /\.prepare\s*\(/g;
    let match;
    while ((match = prepareRegex.exec(src)) !== null) {
      const start = match.index + match[0].length;
      let depth = 1;
      let i = start;
      let quote = null;
      let escaped = false;
      for (; i < src.length && depth > 0; i++) {
        const ch = src[i];
        if (escaped) { escaped = false; continue; }
        if (quote) {
          if (ch === '\\') { escaped = true; continue; }
          if (ch === quote) quote = null;
          continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
      }
      const arg = src.slice(start, i - 1).trim();
      assert.equal(arg.includes('${'), false, `${file}: template interpolation inside .prepare(): ${arg.slice(0, 120)}`);
      assert.equal(/(?:['"`]\s*\+|\+\s*['"`])/.test(arg), false, `${file}: string concatenation inside .prepare(): ${arg.slice(0, 120)}`);
    }
  }
});

// ---------------------------------------------------------------------------
// 2. CORS Origin Allowlist Strictness & Preflight Rejection
// ---------------------------------------------------------------------------
test('CORS rejects untrusted, spoofed, HTTP, null, and missing web origins without reflecting ACAO', async () => {
  const env = makeEnv();
  const evilOrigins = [
    'https://evil.example',
    'https://studyos.no.evil.example',
    'https://evil-studyos.no',
    'http://studyos.no',
    'https://studyos.no/',
    'https://studyos.no:8443',
    'null',
    'javascript:alert(1)',
    'file://',
  ];

  for (const origin of evilOrigins) {
    const res = await worker.fetch(new Request(`${WORKER_URL}/auth/config`, {
      method: 'GET',
      headers: { Origin: origin },
    }), env);
    assert.equal(res.status, 403, `Expected 403 for origin ${origin}`);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), null, `Must not reflect ACAO for ${origin}`);
    assertBaseSecurityHeaders(res);
  }

  // Missing origin without extension header on web route
  const noOriginRes = await worker.fetch(new Request(`${WORKER_URL}/auth/config`, { method: 'GET' }), env);
  assert.equal(noOriginRes.status, 403);
  assert.equal(noOriginRes.headers.get('Access-Control-Allow-Origin'), null);
  assertBaseSecurityHeaders(noOriginRes);

  // OPTIONS preflight from untrusted origin must return 403 with no ACAO
  const evilPreflight = await worker.fetch(new Request(`${WORKER_URL}/sync`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://attacker.example' },
  }), env);
  assert.equal(evilPreflight.status, 403);
  assert.equal(evilPreflight.headers.get('Access-Control-Allow-Origin'), null);
  assertBaseSecurityHeaders(evilPreflight);
});

test('CORS accepts configured web origins on GET and OPTIONS with strict security headers', async () => {
  const env = makeEnv();

  for (const origin of [ALLOWED_ORIGIN, ALT_ORIGIN]) {
    const preflight = await worker.fetch(new Request(`${WORKER_URL}/sync`, {
      method: 'OPTIONS',
      headers: { Origin: origin },
    }), env);
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
    assert.equal(preflight.headers.get('Vary'), 'Origin');
    assertBaseSecurityHeaders(preflight);

    const cfg = await worker.fetch(new Request(`${WORKER_URL}/auth/config`, {
      method: 'GET',
      headers: { Origin: origin },
    }), env);
    assert.equal(cfg.status, 200);
    assert.equal(cfg.headers.get('Access-Control-Allow-Origin'), origin);
    assert.equal(cfg.headers.get('Cache-Control'), 'no-store');
    assertBaseSecurityHeaders(cfg);
  }
});

test('CORS allows exact Desktop Edition loopback origins on cloud auth/sync while blocking web telemetry /t and non-8765 ports', async () => {
  const env = makeEnv();

  for (const deskOrigin of ['http://127.0.0.1:8765', 'http://localhost:8765']) {
    const cfg = await worker.fetch(new Request(`${WORKER_URL}/auth/config`, {
      method: 'GET',
      headers: { Origin: deskOrigin },
    }), env);
    assert.equal(cfg.status, 200);
    assert.equal(cfg.headers.get('Access-Control-Allow-Origin'), deskOrigin);
    assertBaseSecurityHeaders(cfg);

    const telem = await worker.fetch(new Request(`${WORKER_URL}/t`, {
      method: 'POST',
      headers: { Origin: deskOrigin, 'Content-Type': 'text/plain', 'User-Agent': 'Mozilla/5.0 Chrome/126' },
      body: JSON.stringify({ events: [{ event: 'page_view', dim: '/' }] }),
    }), env);
    assert.equal(telem.status, 403, 'Desktop loopback must never pollute /t web telemetry');
  }

  for (const badPort of ['http://127.0.0.1:9999', 'http://localhost:3000', 'http://evil.example:8765']) {
    const res = await worker.fetch(new Request(`${WORKER_URL}/auth/config`, {
      method: 'GET',
      headers: { Origin: badPort },
    }), env);
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
  }
});

test('CORS extension rules enforce strict path scope, extension ID pinning, and no header spoofing', async () => {
  const validExtOrigin = 'chrome-extension://' + 'a'.repeat(32);
  const otherExtOrigin = 'chrome-extension://' + 'b'.repeat(32);
  const env = makeEnv();

  // Extension origin forbidden on non-extension sensitive routes
  for (const forbiddenPath of ['/admin/overview', '/sync', '/delete-profile', '/ai/tutor', '/materials']) {
    const res = await worker.fetch(new Request(`${WORKER_URL}${forbiddenPath}`, {
      method: 'GET',
      headers: { Origin: validExtOrigin },
    }), env);
    assert.equal(res.status, 403, `Extension origin must be rejected on ${forbiddenPath}`);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
  }

  // Spoofed X-Study-OS-Client header alongside untrusted web Origin must be rejected
  const spoof = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: {
      Origin: 'https://evil.example',
      'X-Study-OS-Client': 'extension',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ courses: [] }),
  }), env);
  assert.equal(spoof.status, 403);
  assert.equal(spoof.headers.get('Access-Control-Allow-Origin'), null);

  // Pinned CHROME_EXTENSION_IDS allows pinned ID and rejects unpinned ID
  const pinnedEnv = makeEnv({ CHROME_EXTENSION_IDS: 'a'.repeat(32) });
  const allowedExt = await worker.fetch(new Request(`${WORKER_URL}/profile`, {
    method: 'GET',
    headers: { Origin: validExtOrigin },
  }), pinnedEnv);
  assert.equal(allowedExt.status, 401); // Passed CORS, rejected by auth
  assert.equal(allowedExt.headers.get('Access-Control-Allow-Origin'), validExtOrigin);

  const blockedExt = await worker.fetch(new Request(`${WORKER_URL}/profile`, {
    method: 'GET',
    headers: { Origin: otherExtOrigin },
  }), pinnedEnv);
  assert.equal(blockedExt.status, 403);
  assert.equal(blockedExt.headers.get('Access-Control-Allow-Origin'), null);

  // Extension background fetch without Origin header on /auth/extension-link must not crash (no 500)
  const extLink = await worker.fetch(new Request(`${WORKER_URL}/auth/extension-link`, {
    method: 'POST',
    headers: {
      'X-Study-OS-Client': 'extension',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code: 'INVALID' }),
  }), env);
  assert.equal(extLink.status, 400);
  assert.equal(extLink.headers.get('Access-Control-Allow-Origin'), null);
  assertBaseSecurityHeaders(extLink);
});

test('normalizeOrigin handles edge cases cleanly', () => {
  assert.equal(normalizeOrigin('https://studyos.no/'), 'https://studyos.no');
  assert.equal(normalizeOrigin('http://localhost:8765'), 'http://localhost:8765');
  assert.equal(normalizeOrigin('http://127.0.0.1:8765'), 'http://127.0.0.1:8765');
  assert.equal(normalizeOrigin('http://studyos.no'), '');
  assert.equal(normalizeOrigin('https://user:pass@studyos.no'), '');
  assert.equal(normalizeOrigin('null'), '');
  assert.equal(normalizeOrigin('*'), '');
});

// ---------------------------------------------------------------------------
// 3. Method Enforcement, Body Validation, Oversized Payloads & Safe 500s
// ---------------------------------------------------------------------------
test('rejects unsupported HTTP methods with 405 and malformed/oversized JSON payloads with 400/413', async () => {
  const env = makeEnv();

  const delRes = await worker.fetch(new Request(`${WORKER_URL}/profile`, {
    method: 'DELETE',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(delRes.status, 405);
  assertBaseSecurityHeaders(delRes);

  // Malformed JSON
  const badJson = await worker.fetch(new Request(`${WORKER_URL}/join`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: '{not-valid-json',
  }), env);
  assert.equal(badJson.status, 400);
  assertBaseSecurityHeaders(badJson);

  // Non-object JSON array
  const arrJson = await worker.fetch(new Request(`${WORKER_URL}/join`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify(['a', 'b']),
  }), env);
  assert.equal(arrJson.status, 400);

  // Oversized body (> 65,536 bytes on /join) rejected with 413
  const bigBody = JSON.stringify({ pad: 'x'.repeat(70_000) });
  const bigRes = await worker.fetch(new Request(`${WORKER_URL}/join`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: bigBody,
  }), env);
  assert.equal(bigRes.status, 413);
  assertBaseSecurityHeaders(bigRes);

  // Oversized body via Content-Length fast-fail
  const declaredBig = await worker.fetch(new Request(`${WORKER_URL}/join`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      'Content-Type': 'application/json',
      'Content-Length': '9999999',
    },
    body: '{}',
  }), env);
  assert.equal(declaredBig.status, 413);
});

test('unhandled internal DB errors never leak stack traces or SQL messages', async () => {
  const env = makeEnv({
    DB: makeMockDb({
      async first() { throw new Error('SQLITE_INTERNAL_SECRET_SCHEMA_DETAIL at line 42'); },
      async all() { throw new Error('SQLITE_INTERNAL_SECRET_SCHEMA_DETAIL at line 42'); },
    }),
  });

  const res = await worker.fetch(new Request(`${WORKER_URL}/leaderboard/public`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(res.status, 500);
  assertBaseSecurityHeaders(res);
  const body = await res.json();
  assert.equal(body.error, 'Internal server error.');
  assert.equal(JSON.stringify(body).includes('SQLITE_INTERNAL'), false);
});

// ---------------------------------------------------------------------------
// 4. SSRF Protections (TimeEdit / TP Timetable URL Validation)
// ---------------------------------------------------------------------------
test('SSRF: isPrivateOrIpHost and isAllowedTimetableUrl reject private IPs, metadata, spoofing, and bad schemes', () => {
  // Valid URLs
  assert.ok(isAllowedTimetableUrl('https://cloud.timeedit.net/bi/web/public/ri12345.ics'));
  assert.ok(isAllowedTimetableUrl('webcal://cloud.timeedit.net/bi/web/public/ri12345.ics'));
  assert.ok(isAllowedTimetableUrl('https://tp.educloud.no/bi/timeplan/ical.php?type=course'));
  assert.ok(isAllowedTimetableUrl('https://tp.uio.no/uio/timeplan/ical'));

  // Private/loopback/metadata/IP literals
  for (const host of ['127.0.0.1', '169.254.169.254', '10.0.0.1', '192.168.1.1', '::1', '[::1]', 'localhost', 'foo.localhost', '2130706433', '0x7f000001']) {
    assert.equal(isPrivateOrIpHost(host), true, `Expected ${host} to be flagged private/IP`);
  }

  // SSRF URL payloads
  const blockedUrls = [
    'https://127.0.0.1/cal.ics',
    'https://169.254.169.254/latest/meta-data/cal.ics',
    'https://[::1]/cal.ics',
    'https://localhost/cal.ics',
    'http://cloud.timeedit.net/bi/cal.ics',
    'https://cloud.timeedit.net.evil.com/bi/cal.ics',
    'https://evil.com/cloud.timeedit.net/cal.ics',
    'https://user:pass@cloud.timeedit.net/bi/cal.ics',
    'https://cloud.timeedit.net:8443/bi/cal.ics',
    'https://cloud.timeedit.net/bi/cal.ics#frag',
    'https://cloud.timeedit.net/bi/%2e%2e/admin/cal.ics',
    'https://cloud.timeedit.net/bi/cal%00.ics',
    'https://cloud.timeedit.net/admin/login',
    'file:///etc/passwd.ics',
    'webcal:https://evil.com/cal.ics',
    'https://cloud.timeedit.net/bi/cal.ics\r\nX-Injected: 1',
  ];

  for (const bad of blockedUrls) {
    assert.equal(isAllowedTimetableUrl(bad), null, `Expected SSRF URL to be rejected: ${bad}`);
  }
});

test('SSRF: POST /schedule/timeedit rejects non-allowlisted / metadata URLs without fetching', async () => {
  const env = await makeAuthedEnv();
  const res = await worker.fetch(new Request(`${WORKER_URL}/schedule/timeedit`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ url: 'https://169.254.169.254/latest/meta-data/iam.ics' }),
  }), env);
  assert.equal(res.status, 400);
  assertBaseSecurityHeaders(res);
});

// ---------------------------------------------------------------------------
// 5. Auth Guard, Admin Guard, Data Hygiene, Constant-Time Proof & Rate Limit
// ---------------------------------------------------------------------------
test('protected endpoints reject missing, malformed, and unknown Bearer tokens with 401 + no-store', async () => {
  const env = makeEnv();
  const protectedRoutes = [
    ['GET', '/profile'],
    ['GET', '/sync'],
    ['GET', '/dashboard'],
    ['GET', '/admin/overview'],
    ['GET', '/materials'],
    ['GET', '/ai/status'],
    ['GET', '/duels/active'],
    ['POST', '/delete-profile'],
    ['POST', '/schedule/timeedit'],
  ];

  for (const [method, route] of protectedRoutes) {
    for (const authHeader of ['', 'Bearer invalid', `Bearer ${VALID_TOKEN}`]) {
      const headers = { Origin: ALLOWED_ORIGIN };
      if (authHeader) headers.Authorization = authHeader;
      if (method === 'POST') headers['Content-Type'] = 'application/json';
      const res = await worker.fetch(new Request(`${WORKER_URL}${route}`, {
        method,
        headers,
        body: method === 'POST' ? JSON.stringify({}) : undefined,
      }), env);
      assert.equal(res.status, 401, `Expected 401 for ${method} ${route} (${authHeader || 'no auth'})`);
      assert.equal(res.headers.get('Cache-Control'), 'no-store');
      assertBaseSecurityHeaders(res);
    }
  }
});

test('non-admin member is rejected with 403 on all /admin/* endpoints', async () => {
  const env = await makeAuthedEnv({ isAdmin: false });
  const adminRoutes = [
    ['GET', '/admin/overview'],
    ['POST', '/admin/settings'],
    ['POST', '/admin/invites'],
    ['POST', '/admin/members'],
    ['POST', '/admin/feedback'],
    ['GET', '/admin/courses'],
  ];

  for (const [method, route] of adminRoutes) {
    const res = await worker.fetch(new Request(`${WORKER_URL}${route}`, {
      method,
      headers: {
        Origin: ALLOWED_ORIGIN,
        Authorization: `Bearer ${VALID_TOKEN}`,
        ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      },
      body: method === 'POST' ? JSON.stringify({}) : undefined,
    }), env);
    assert.equal(res.status, 403, `Expected 403 for non-admin on ${method} ${route}`);
    assertBaseSecurityHeaders(res);
  }
});

test('GET /dashboard strips internal primary_token_hash and raw contact_email from response', async () => {
  const env = await makeAuthedEnv();
  const res = await worker.fetch(new Request(`${WORKER_URL}/dashboard`, {
    method: 'GET',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
    },
  }), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assertBaseSecurityHeaders(res);
  const body = await res.json();
  assert.equal(body.me.primary_token_hash, undefined);
  assert.equal(body.me.contact_email, undefined);
  assert.equal(body.me.session_last_used_at, undefined);
  assert.equal(body.me.session_created_at, undefined);
  assert.equal(body.me.contactEmailHint, 'a***@example.edu');
  assert.equal(body.me.nickname, 'Ada');
  assert.equal(body.me.completed, 10);
});

test('GET /dashboard unlocks during the 10-min post-login welcome window even outside break/evening', async () => {
  const nowMs = Date.now();
  const env = await makeAuthedEnv({
    profileOverrides: {
      break_ends_at: 0,
      expires_at: 0,
      tos_accepted_at: nowMs - 60_000,
    },
  });
  const res = await worker.fetch(new Request(`${WORKER_URL}/dashboard`, {
    method: 'GET',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
    },
  }), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.me.welcomeCommunityUntil > nowMs, 'Expected active welcomeCommunityUntil timestamp');
});

test('equalProof validates exact 64-hex digests only', () => {
  const a = 'a'.repeat(64);
  const b = 'a'.repeat(63) + 'b';
  assert.equal(equalProof(a, a), true);
  assert.equal(equalProof(a, b), false);
  assert.equal(equalProof(a, 'a'.repeat(63)), false);
  assert.equal(equalProof('Z'.repeat(64), 'Z'.repeat(64)), false);
  assert.equal(equalProof('', ''), false);
});

test('rate limiter throttles passkey login, redeem-code, google auth, and join with 429', async () => {
  const seenKeys = [];
  const env = makeEnv({
    AUTH_RATE_LIMIT: {
      async limit({ key }) {
        seenKeys.push(key);
        return { success: false };
      },
    },
  });

  for (const route of ['/join', '/auth/google', '/auth/passkey/login/options', '/auth/passkey/login/verify', '/auth/redeem-code']) {
    const res = await worker.fetch(new Request(`${WORKER_URL}${route}`, {
      method: 'POST',
      headers: {
        Origin: ALLOWED_ORIGIN,
        'CF-Connecting-IP': '203.0.113.10',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    }), env);
    assert.equal(res.status, 429, `Expected 429 rate limit on ${route}`);
    assertBaseSecurityHeaders(res);
  }
  assert.ok(seenKeys.some((k) => k.startsWith('passkey_opts:')));
  assert.ok(seenKeys.some((k) => k.startsWith('passkey_verify:')));
  assert.ok(seenKeys.some((k) => k.startsWith('redeem:')));
});

test('WebAuthn passkey login rejects crossOrigin assertions and origin mismatches', async () => {
  const env = makeEnv();
  const toB64Url = (str) => Buffer.from(str).toString('base64url');
  const crossOriginClientData = toB64Url(JSON.stringify({
    type: 'webauthn.get',
    origin: ALLOWED_ORIGIN,
    challenge: 'test-challenge-1234',
    crossOrigin: true,
  }));
  const dummyAuthData = Buffer.alloc(37).toString('base64url');
  const dummySig = Buffer.alloc(64).toString('base64url');

  const res = await worker.fetch(new Request(`${WORKER_URL}/auth/passkey/login/verify`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      credentialId: 'validCredentialId1234',
      clientDataJSON: crossOriginClientData,
      authenticatorData: dummyAuthData,
      signature: dummySig,
    }),
  }), env);
  assert.equal(res.status, 400);
});

// ---------------------------------------------------------------------------
// 6. Prototype Pollution, Share URL Restriction, Material Quota & AI Errors
// ---------------------------------------------------------------------------
test('POST /sync strips prototype pollution keys cleanly', async () => {
  let savedPayload = null;
  const env = await makeAuthedEnv({
    extraDb: {
      async run(sql, bound) {
        if (sql.includes('INSERT INTO study_backups')) savedPayload = JSON.parse(bound[1]);
        return { meta: { changes: 1 } };
      },
    },
  });

  const rawBody = JSON.stringify({
    records: { 'course:q1': { done: true } },
    customSchedule: {
      enabled: true,
      prefs: JSON.parse('{"__proto__":{"polluted":true},"timeeditUrl":"https://secret.ics","wakeTime":"07:30"}'),
      blocks: [],
      completedEvents: JSON.parse('{"__proto__":"2026-11-20T10:00:00Z","ev1":"2026-11-20T10:00:00Z"}'),
      dismissedEvents: JSON.parse('{"constructor":"2026-11-20T10:00:00Z","ev2":"2026-11-20T10:00:00Z"}'),
    },
  });

  const res = await worker.fetch(new Request(`${WORKER_URL}/sync`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: rawBody,
  }), env);
  assert.equal(res.status, 200);
  assert.equal(({}).polluted, undefined);
  assert.ok(savedPayload);
  assert.equal(Object.prototype.hasOwnProperty.call(savedPayload.customSchedule.prefs, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(savedPayload.customSchedule.prefs, 'timeeditUrl'), false);
  assert.equal(savedPayload.customSchedule.prefs.wakeTime, '07:30');
  assert.equal(Object.prototype.hasOwnProperty.call(savedPayload.customSchedule.completedEvents, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(savedPayload.customSchedule.dismissedEvents, 'constructor'), false);
});

test('POST /shares rejects phishing external origins while accepting allowlisted Study-OS links', async () => {
  const recipientId = '22222222-3333-4444-8555-666666666666';
  const env = await makeAuthedEnv({
    extraDb: {
      async first(sql) {
        if (sql.includes('SELECT id, nickname FROM profiles WHERE id = ?')) {
          return { id: recipientId, nickname: 'Bob' };
        }
        return null;
      },
    },
  });

  const phishRes = await worker.fetch(new Request(`${WORKER_URL}/shares`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      recipient: recipientId,
      title: 'Exam notes',
      url: 'https://evil-phish.example/?play=fake123',
    }),
  }), env);
  assert.equal(phishRes.status, 400);

  const okRes = await worker.fetch(new Request(`${WORKER_URL}/shares`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      recipient: recipientId,
      title: 'Exam notes',
      url: `${ALLOWED_ORIGIN}/?play=acct123`,
    }),
  }), env);
  assert.equal(okRes.status, 201);
});

test('materials: enforces chunkCount quota integrity and emits hardened download headers with Unicode filename safety', async () => {
  const replies = [];
  const reply = (data, status = 200) => {
    replies.push({ data, status });
    return Response.json(data, { status });
  };
  const db = makeMockDb({
    async first(sql) {
      if (sql.includes('SELECT title, mime_type')) {
        return { title: 'EBA 1181 — Øving 1.pdf', mimeType: 'application/pdf', sizeBytes: 4 };
      }
      return { cnt: 0, totalBytes: 0 };
    },
    async all(sql) {
      if (sql.includes('FROM user_material_chunks')) {
        return { results: [{ data_b64: Buffer.from('%PDF').toString('base64') }] };
      }
      return { results: [] };
    },
  });

  // Chunk inflation bypass attempt: 100 bytes declaring 50 chunks must be rejected with 400
  const initRes = await handleMaterials({
    request: new Request(`${WORKER_URL}/materials/init`, { method: 'POST' }),
    url: new URL(`${WORKER_URL}/materials/init`),
    path: '/materials/init',
    db,
    me: { id: VALID_PROFILE_ID },
    now: Date.now(),
    data: { title: 'notes.pdf', mimeType: 'application/pdf', sizeBytes: 100, chunkCount: 50 },
    reply,
    corsHeaders: { 'Access-Control-Allow-Origin': ALLOWED_ORIGIN, Vary: 'Origin' },
  });
  assert.equal(initRes.status, 400);

  // Download with Unicode em-dash in filename must NOT throw ByteString error and must send CSP + security headers
  const dlUrl = `${WORKER_URL}/materials/download?id=${VALID_PROFILE_ID}`;
  const dlRes = await handleMaterials({
    request: new Request(dlUrl, { method: 'GET' }),
    url: new URL(dlUrl),
    path: '/materials/download',
    db,
    me: { id: VALID_PROFILE_ID },
    now: Date.now(),
    data: {},
    reply,
    corsHeaders: { 'Access-Control-Allow-Origin': ALLOWED_ORIGIN, Vary: 'Origin' },
  });
  assert.equal(dlRes.status, 200);
  assert.equal(dlRes.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(dlRes.headers.get('Content-Security-Policy'), "default-src 'none'; sandbox");
  assertBaseSecurityHeaders(dlRes);
  assert.match(dlRes.headers.get('Content-Disposition') || '', /^inline; filename="EBA 1181 _ _ving 1\.pdf"; filename\*=UTF-8''/);
});

test('AI endpoints never leak raw upstream error messages to clients', async () => {
  const reply = (data, status = 200) => Response.json(data, { status });
  const db = makeMockDb();
  const res = await handleAi({
    request: new Request(`${WORKER_URL}/ai/tutor`, { method: 'POST' }),
    path: '/ai/tutor',
    db,
    env: {
      AI: {
        async run() {
          throw new Error('INTERNAL_ACCOUNT_SECRET_ID=987654321 failed');
        },
      },
    },
    me: { id: VALID_PROFILE_ID, school: 'BI Oslo' },
    isAdmin: false,
    now: Date.now(),
    data: { action: 'hint', message: 'Help with NPV' },
    reply,
    corsHeaders: {},
  });
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.equal(body.error, 'Adamlite is temporarily busy. Please try again.');
  assert.equal(JSON.stringify(body).includes('INTERNAL_ACCOUNT_SECRET_ID'), false);
});

test('private journal routes reject non-admins with 403, enforce AES-256-GCM envelopes, and transcribe safely', async () => {
  const reply = (data, status = 200) => Response.json(data, { status });
  const stored = new Map();
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async all() {
              const pid = args[0];
              const rows = [...stored.values()]
                .filter((r) => r.profile_id === pid)
                .map((r) => ({ date: r.entry_date, payloadEnc: r.payload_enc, updatedAt: r.updated_at }));
              return { results: rows };
            },
            async run() {
              if (/DELETE FROM encrypted_journals/i.test(sql)) {
                stored.delete(`${args[0]}:${args[1]}`);
              } else if (/INSERT INTO encrypted_journals/i.test(sql)) {
                stored.set(`${args[0]}:${args[1]}`, {
                  profile_id: args[0],
                  entry_date: args[1],
                  payload_enc: args[2],
                  updated_at: args[3],
                });
              }
              return { success: true };
            },
          };
        },
      };
    },
  };

  // Non-admin rejected with 403 across all journal endpoints
  for (const [method, path] of [['GET', '/journal'], ['POST', '/journal'], ['POST', '/journal/transcribe']]) {
    const res = await handleJournal({
      request: new Request(`${WORKER_URL}${path}`, { method }),
      path, db, env: {}, me: { id: VALID_PROFILE_ID }, isAdmin: false, now: Date.now(), data: {}, reply,
    });
    assert.equal(res.status, 403);
  }

  // Admin plaintext payload rejected with 400 (must be encrypted AES-256-GCM envelope)
  const plainRes = await handleJournal({
    request: new Request(`${WORKER_URL}/journal`, { method: 'POST' }),
    path: '/journal', db, env: {}, me: { id: VALID_PROFILE_ID }, isAdmin: true, now: 1700000000000,
    data: { date: '2026-11-27', payloadEnc: '{"text":"unencrypted plaintext"}' },
    reply,
  });
  assert.equal(plainRes.status, 400);

  // Admin valid AES-256-GCM ciphertext envelope saved & read back opaquely
  const validEnv = JSON.stringify({
    v: 1, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iter: 250000,
    salt: 'AAAAAAAAAAAAAAAAAAAAAA==', iv: 'BBBBBBBBBBBBBBBB', ct: 'Q0lQSEVSVEVYVF9EQVRBX1RFU1Q=',
  });
  const saveRes = await handleJournal({
    request: new Request(`${WORKER_URL}/journal`, { method: 'POST' }),
    path: '/journal', db, env: {}, me: { id: VALID_PROFILE_ID }, isAdmin: true, now: 1700000000000,
    data: { date: '2026-11-27', payloadEnc: validEnv },
    reply,
  });
  assert.equal(saveRes.status, 200);

  const listRes = await handleJournal({
    request: new Request(`${WORKER_URL}/journal`, { method: 'GET' }),
    path: '/journal', db, env: {}, me: { id: VALID_PROFILE_ID }, isAdmin: true, now: 1700000000001,
    data: {}, reply,
  });
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.entries.length, 1);
  assert.equal(listBody.entries[0].date, '2026-11-27');

  // Whisper transcription uses @cf/openai/whisper-large-v3-turbo cleanly
  let calledModel = '';
  const trRes = await handleJournal({
    request: new Request(`${WORKER_URL}/journal/transcribe`, { method: 'POST' }),
    path: '/journal/transcribe', db,
    env: {
      AI: {
        async run(model) {
          calledModel = model;
          return { text: 'Today I finished accounting chapter 7.' };
        },
      },
    },
    me: { id: VALID_PROFILE_ID }, isAdmin: true, now: 1700000000002,
    data: { audioBase64: 'A'.repeat(200), language: 'en' },
    reply,
  });
  assert.equal(trRes.status, 200);
  assert.equal(calledModel, '@cf/openai/whisper-large-v3-turbo');
  assert.equal((await trRes.json()).text, 'Today I finished accounting chapter 7.');
});

// ---------------------------------------------------------------------------
// 11. Microsoft & GitHub OAuth 2.0 + PKCE Security, School Detection & Linking
// ---------------------------------------------------------------------------
test('GET /auth/config exposes Microsoft & GitHub only when properly configured', async () => {
  const unsetRes = await worker.fetch(new Request(`${WORKER_URL}/auth/config`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), makeEnv());
  assert.equal(unsetRes.status, 200);
  const unset = await unsetRes.json();
  assert.equal(unset.microsoftClientId, '');
  assert.equal(unset.githubClientId, '');
  assert.equal(unset.oauthOpenSignup, false);

  // GitHub without secret must NOT advertise githubClientId
  const partialRes = await worker.fetch(new Request(`${WORKER_URL}/auth/config`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), makeEnv({
    MICROSOFT_CLIENT_ID: 'ms-client-123',
    GITHUB_CLIENT_ID: 'gh-client-only',
  }));
  const partial = await partialRes.json();
  assert.equal(partial.microsoftClientId, 'ms-client-123');
  assert.equal(partial.githubClientId, '');
  assert.equal(partial.oauthOpenSignup, true);

  const fullRes = await worker.fetch(new Request(`${WORKER_URL}/auth/config`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), makeEnv({
    MICROSOFT_CLIENT_ID: 'ms-client-123',
    GITHUB_CLIENT_ID: 'gh-client-456',
    GITHUB_CLIENT_SECRET: 'gh-secret-789',
  }));
  const full = await fullRes.json();
  assert.equal(full.microsoftClientId, 'ms-client-123');
  assert.equal(full.githubClientId, 'gh-client-456');
  assert.equal(full.oauthOpenSignup, true);
});

test('Microsoft & GitHub OAuth reject untrusted redirectUri with 400 and enforce rate limits with 429', async () => {
  const env = makeEnv({
    MICROSOFT_CLIENT_ID: 'ms-client-123',
    GITHUB_CLIENT_ID: 'gh-client-456',
    GITHUB_CLIENT_SECRET: 'gh-secret-789',
  });

  const badRedirects = [
    'https://evil.example/',
    'http://studyos.no/',
    'https://studyos.no/?foo=bar',
    'https://studyos.no/#frag',
    'javascript:alert(1)',
    '',
  ];
  for (const endpoint of ['/auth/microsoft', '/auth/github']) {
    for (const redirectUri of badRedirects) {
      const res = await worker.fetch(new Request(`${WORKER_URL}${endpoint}`, {
        method: 'POST',
        headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'valid-code-12345', codeVerifier: 'v'.repeat(64), redirectUri }),
      }), env);
      assert.equal(res.status, 400, `${endpoint} must reject redirectUri=${redirectUri}`);
    }
  }

  // Rate-limit enforcement returns 429
  const limitedEnv = makeEnv({
    MICROSOFT_CLIENT_ID: 'ms-client-123',
    AUTH_RATE_LIMIT: { async limit() { return { success: false }; } },
  });
  const rlRes = await worker.fetch(new Request(`${WORKER_URL}/auth/microsoft`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'CF-Connecting-IP': '198.51.100.5', 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'valid-code-12345', codeVerifier: 'v'.repeat(64), redirectUri: 'https://studyos.no/' }),
  }), limitedEnv);
  assert.equal(rlRes.status, 429);
});

test('GitHub OAuth end-to-end: school auto-detect, /auth/oauth/complete signup, returning login, devices, link conflict & unlink', async () => {
  const profiles = new Map();
  const oauthLinks = new Map();
  const oauthPending = new Map();
  const sessions = new Map();

  const db = makeMockDb({
    async first(sql, bound) {
      if (sql.includes('FROM oauth_links l JOIN profiles p')) {
        const key = `${bound[0]}:${bound[1]}`;
        const link = oauthLinks.get(key);
        if (!link) return null;
        const prof = profiles.get(link.profile_id);
        return prof ? { profile_id: prof.id, nickname: prof.nickname } : null;
      }
      if (sql.includes('SELECT ticket, provider, provider_sub') && sql.includes('FROM oauth_pending')) {
        const row = oauthPending.get(bound[0]);
        return row && row.expires_at >= bound[1] ? row : null;
      }
      if (sql.includes('SELECT profile_id FROM oauth_links WHERE provider = ? AND provider_sub = ?')) {
        const link = oauthLinks.get(`${bound[0]}:${bound[1]}`);
        return link ? { profile_id: link.profile_id } : null;
      }
      if (sql.includes('FROM profile_sessions') && sql.includes('JOIN profiles')) {
        const sess = sessions.get(bound[0]);
        if (!sess) return null;
        const prof = profiles.get(sess.profile_id);
        return prof ? { ...prof, primary_token_hash: prof.token_hash, session_last_used_at: sess.last_used_at } : null;
      }
      if (sql.includes('FROM profiles LEFT JOIN presence')) {
        for (const prof of profiles.values()) {
          if (prof.token_hash === bound[0]) return { ...prof, primary_token_hash: prof.token_hash };
        }
        return null;
      }
      return null;
    },
    async all(sql, bound) {
      if (sql.includes('FROM oauth_links WHERE profile_id = ?')) {
        const results = [...oauthLinks.values()]
          .filter((l) => l.profile_id === bound[0])
          .map((l) => ({ provider: l.provider, emailHint: l.email_hint, createdAt: l.created_at }));
        return { results };
      }
      if (sql.includes('FROM profile_sessions WHERE profile_id = ?')) {
        const results = [...sessions.entries()]
          .filter(([, s]) => s.profile_id === bound[0])
          .map(([token_hash, s]) => ({ token_hash, label: s.label, createdAt: s.created_at, lastUsedAt: s.last_used_at }));
        return { results };
      }
      return { results: [] };
    },
    async run(sql, bound) {
      if (sql.includes('INSERT INTO oauth_pending')) {
        oauthPending.set(bound[0], {
          ticket: bound[0], provider: bound[1], provider_sub: bound[2],
          email_hint: bound[3], verified_email: bound[4], suggested_name: bound[5], expires_at: bound[6],
        });
        return { meta: { changes: 1 } };
      }
      if (sql.includes('DELETE FROM oauth_pending WHERE ticket = ?')) {
        const existed = oauthPending.delete(bound[0]);
        return { meta: { changes: existed ? 1 : 0 } };
      }
      if (sql.includes('INSERT OR IGNORE INTO profiles')) {
        profiles.set(bound[0], { id: bound[0], token_hash: bound[1], nickname: bound[2], school: bound[4] });
        return { meta: { changes: 1 } };
      }
      if (sql.includes('INSERT OR IGNORE INTO oauth_links') || sql.includes('INSERT INTO oauth_links')) {
        const key = `${bound[0]}:${bound[1]}`;
        if (oauthLinks.has(key) && sql.includes('OR IGNORE')) return { meta: { changes: 0 } };
        oauthLinks.set(key, { provider: bound[0], provider_sub: bound[1], profile_id: bound[2], email_hint: bound[3], created_at: bound[4] });
        return { meta: { changes: 1 } };
      }
      if (sql.includes('DELETE FROM oauth_links WHERE provider =')) {
        const prov = sql.includes("'github'") ? 'github' : bound[0];
        const pid = sql.includes("'github'") ? bound[0] : bound[1];
        for (const [k, v] of oauthLinks.entries()) {
          if (v.provider === prov && v.profile_id === pid) oauthLinks.delete(k);
        }
        return { meta: { changes: 1 } };
      }
      if (sql.includes('INSERT INTO profile_sessions')) {
        sessions.set(bound[0], { profile_id: bound[1], label: bound[2], created_at: bound[3], last_used_at: bound[4] });
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 1 } };
    },
  });

  const env = makeEnv({
    DB: db,
    GITHUB_CLIENT_ID: 'gh-client-456',
    GITHUB_CLIENT_SECRET: 'gh-secret-789',
    MICROSOFT_CLIENT_ID: 'ms-client-123',
  });

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s === 'https://github.com/login/oauth/access_token') {
      return Response.json({ access_token: 'gho_mock_token_123' });
    }
    if (s === 'https://api.github.com/user') {
      return Response.json({ id: 987654, login: 'shadjosef', name: 'Shad Student' });
    }
    if (s === 'https://api.github.com/user/emails') {
      return Response.json([{ email: 's2400001@bi.no', primary: true, verified: true }]);
    }
    return origFetch(url);
  };

  try {
    // 1. First-time GitHub login returns needsJoin + BI Oslo auto-detection
    const startRes = await worker.fetch(new Request(`${WORKER_URL}/auth/github`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'gh-auth-code-123', codeVerifier: 'a'.repeat(64), redirectUri: 'https://studyos.no/' }),
    }), env);
    assert.equal(startRes.status, 200);
    const startBody = await startRes.json();
    assert.equal(startBody.needsJoin, true);
    assert.equal(startBody.provider, 'github');
    assert.equal(startBody.suggestedName, 'Shad');
    assert.equal(startBody.detectedSchool?.school, 'BI Oslo');
    assert.equal(startBody.detectedSchool?.canvasOrigin, 'https://canvas.bi.no');
    assert.ok(startBody.ticket);

    // 2. Complete signup via unified /auth/oauth/complete
    const completeRes = await worker.fetch(new Request(`${WORKER_URL}/auth/oauth/complete`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticket: startBody.ticket,
        nickname: 'ShadBI',
        school: 'BI Oslo',
        canvasOrigin: 'https://canvas.bi.no',
        tosAccepted: true,
      }),
    }), env);
    assert.equal(completeRes.status, 201);
    const completeBody = await completeRes.json();
    assert.equal(completeBody.provider, 'github');
    assert.equal(completeBody.nickname, 'ShadBI');
    assert.ok(completeBody.token.startsWith('soc1_'));

    // 3. Returning GitHub login signs straight in
    const returnRes = await worker.fetch(new Request(`${WORKER_URL}/auth/github`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'gh-auth-code-456', codeVerifier: 'b'.repeat(64), redirectUri: 'https://studyos.no/' }),
    }), env);
    assert.equal(returnRes.status, 200);
    const returnBody = await returnRes.json();
    assert.equal(returnBody.nickname, 'ShadBI');
    assert.ok(returnBody.token.startsWith('soc1_'));

    // 4. GET /auth/devices reports github linked + microsoft enabled
    const devRes = await worker.fetch(new Request(`${WORKER_URL}/auth/devices`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${returnBody.token}` },
    }), env);
    assert.equal(devRes.status, 200);
    const devBody = await devRes.json();
    assert.equal(devBody.githubEnabled, true);
    assert.equal(devBody.github.linked, true);
    assert.equal(devBody.microsoftEnabled, true);
    assert.equal(devBody.microsoft.linked, false);

    // 5. Linking same GitHub account to a second profile returns 409 conflict
    const secondToken = 'soc1_' + 'f'.repeat(64);
    const secondHash = await sha256Hex(secondToken);
    profiles.set('22222222-3333-4444-8555-666666666666', {
      id: '22222222-3333-4444-8555-666666666666',
      token_hash: secondHash,
      nickname: 'OtherUser',
    });
    const conflictRes = await worker.fetch(new Request(`${WORKER_URL}/auth/github/link`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${secondToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'gh-auth-code-789', codeVerifier: 'c'.repeat(64), redirectUri: 'https://studyos.no/' }),
    }), env);
    assert.equal(conflictRes.status, 409);

    // 6. Owner can unlink GitHub cleanly
    const unlinkRes = await worker.fetch(new Request(`${WORKER_URL}/auth/github/unlink`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${returnBody.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }), env);
    assert.equal(unlinkRes.status, 200);
    assert.equal(oauthLinks.size, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('verifyMicrosoftIdToken validates RS256 JWKS signature, tenant issuer, audience, expiry, and detects BI Oslo', async () => {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  );
  const pubJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const kid = 'test-ms-kid-1';
  const jwkWithKid = { ...pubJwk, kid, use: 'sig', alg: 'RS256' };

  const b64u = (input) => {
    const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
    return Buffer.from(bytes).toString('base64url');
  };
  const signJwt = async (payload, header = { alg: 'RS256', kid, typ: 'JWT' }) => {
    const body = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, new TextEncoder().encode(body));
    return `${body}.${b64u(sig)}`;
  };

  const tid = '11111111-2222-3333-4444-555555555555';
  const nowSec = Math.floor(Date.now() / 1000);
  const clientId = 'ms-app-client-id-001';
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('login.microsoftonline.com/common/discovery/v2.0/keys')) {
      return Response.json({ keys: [jwkWithKid] });
    }
    return origFetch(url);
  };

  try {
    const validJwt = await signJwt({
      iss: `https://login.microsoftonline.com/${tid}/v2.0`,
      tid,
      aud: clientId,
      sub: 'ms-subject-abcdef123456',
      preferred_username: 's2499999@bi.no',
      given_name: 'Nora',
      exp: nowSec + 3600,
    });
    const verified = await verifyMicrosoftIdToken(validJwt, clientId, nowSec * 1000);
    assert.equal(verified.provider, 'microsoft');
    assert.equal(verified.sub, 'ms-subject-abcdef123456');
    assert.equal(verified.suggestedName, 'Nora');
    assert.equal(verified.detectedSchool?.school, 'BI Oslo');

    // Wrong audience rejected
    const badAudJwt = await signJwt({
      iss: `https://login.microsoftonline.com/${tid}/v2.0`,
      tid,
      aud: 'different-app',
      sub: 'ms-subject-abcdef123456',
      exp: nowSec + 3600,
    });
    await assert.rejects(() => verifyMicrosoftIdToken(badAudJwt, clientId, nowSec * 1000), /audience/i);

    // Mismatched issuer / non-UUID tid rejected
    const badIssJwt = await signJwt({
      iss: 'https://login.microsoftonline.com/../evil/v2.0',
      tid: '../evil',
      aud: clientId,
      sub: 'ms-subject-abcdef123456',
      exp: nowSec + 3600,
    });
    await assert.rejects(() => verifyMicrosoftIdToken(badIssJwt, clientId, nowSec * 1000), /issuer/i);

    // Expired token rejected
    const expiredJwt = await signJwt({
      iss: `https://login.microsoftonline.com/${tid}/v2.0`,
      tid,
      aud: clientId,
      sub: 'ms-subject-abcdef123456',
      exp: nowSec - 120,
    });
    await assert.rejects(() => verifyMicrosoftIdToken(expiredJwt, clientId, nowSec * 1000), /expired/i);

    // Tampered signature rejected
    const parts = validJwt.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -4)}AAAA`;
    await assert.rejects(() => verifyMicrosoftIdToken(tampered, clientId, nowSec * 1000), /signature/i);
  } finally {
    globalThis.fetch = origFetch;
  }
});

// ---------------------------------------------------------------------------
// 19. Ephemeral iPad / Goodnotes Pad Relay (/pad/*)
// ---------------------------------------------------------------------------
test('Pad Relay: 30-day TTL, hash-only secrets, activeState round-trip, /pad/action auth, SVG rejection, and ephemeral clear on pull', async () => {
  const rows = new Map();
  let alterCount = 0;
  const db = makeMockDb({
    async run(sql, bound) {
      if (sql.startsWith('ALTER TABLE pad_sessions ADD COLUMN')) {
        alterCount++;
        return { meta: { changes: 0 } };
      }
      if (sql.includes('DELETE FROM pad_sessions')) {
        for (const [k, v] of rows.entries()) if (v.expires_at <= bound[0]) rows.delete(k);
        return { meta: { changes: 0 } };
      }
      if (sql.includes('INSERT OR IGNORE INTO pad_sessions')) {
        const [code, host_hash, push_hash, active_title, active_course, active_state_json, created_at, expires_at] = bound;
        if (rows.has(code)) return { meta: { changes: 0 } };
        rows.set(code, {
          code, host_hash, push_hash, active_title, active_course, active_state_json,
          snap_seq: 0, snap_data: '', snap_name: '', snap_at: 0,
          action_seq: 0, action_json: '', created_at, expires_at,
        });
        return { meta: { changes: 1 } };
      }
      if (sql.includes('SET active_title = ?, active_course = ?, active_state_json = ?, expires_at = ?')) {
        const [active_title, active_course, active_state_json, expires_at, code] = bound;
        const r = rows.get(code);
        if (r) {
          r.active_title = active_title;
          r.active_course = active_course;
          r.active_state_json = active_state_json;
          r.expires_at = expires_at;
        }
        return { meta: { changes: r ? 1 : 0 } };
      }
      if (sql.includes('SET snap_seq = ?, snap_data = ?, snap_name = ?, snap_at = ?, expires_at = ?')) {
        const [snap_seq, snap_data, snap_name, snap_at, expires_at, code] = bound;
        const r = rows.get(code);
        if (r) {
          r.snap_seq = snap_seq;
          r.snap_data = snap_data;
          r.snap_name = snap_name;
          r.snap_at = snap_at;
          r.expires_at = expires_at;
        }
        return { meta: { changes: r ? 1 : 0 } };
      }
      if (sql.includes('SET action_seq = ?, action_json = ?, expires_at = ?')) {
        const [action_seq, action_json, expires_at, code] = bound;
        const r = rows.get(code);
        if (r) {
          r.action_seq = action_seq;
          r.action_json = action_json;
          r.expires_at = expires_at;
        }
        return { meta: { changes: r ? 1 : 0 } };
      }
      if (sql.includes('UPDATE pad_sessions SET expires_at = ? WHERE code = ?')) {
        const [expires_at, code] = bound;
        const r = rows.get(code);
        if (r) r.expires_at = expires_at;
        return { meta: { changes: r ? 1 : 0 } };
      }
      if (sql.includes("SET snap_data = ''")) {
        const [code, seq] = bound;
        const r = rows.get(code);
        if (r && r.snap_seq === seq) r.snap_data = '';
        return { meta: { changes: 1 } };
      }
      if (sql.includes("SET action_json = ''")) {
        const [code, seq] = bound;
        const r = rows.get(code);
        if (r && r.action_seq === seq) r.action_json = '';
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    },
    async first(sql, bound) {
      if (sql.includes('FROM pad_sessions')) {
        const r = rows.get(bound[0]);
        return r && r.expires_at > bound[1] ? { ...r } : null;
      }
      return null;
    },
  });
  const env = makeEnv({ DB: db });
  const origin = 'https://studyos.no';
  const padReq = (p, body) => new Request(`${WORKER_URL}${p}`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  // 1. Create pairing session -> 30-day sliding TTL + WeakSet idempotent migration
  const sessRes = await worker.fetch(padReq('/pad/session', { activeTitle: 'Problem 1', activeCourse: 'EBA 1181' }), env);
  assert.equal(sessRes.status, 201);
  const sess = await sessRes.json();
  assert.match(sess.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.match(sess.hostToken, /^[0-9a-f]{64}$/);
  assert.match(sess.pushKey, /^[0-9a-f]{32}$/);
  assert.equal(alterCount, 3, 'ensurePadColumns should run 3 ALTER TABLE migrations once per DB');
  assert.ok(Number(sess.expiresAt) - Date.now() > 29.9 * 24 * 3600_000, 'pad session should persist for 30 days');

  // Stored row must hold SHA-256 hashes only, never plaintext secrets
  const stored = rows.get(sess.code);
  assert.notEqual(stored.host_hash, sess.hostToken);
  assert.notEqual(stored.push_hash, sess.pushKey);

  // 2. Wrong pushKey rejected on /pad/info, /pad/push, and /pad/action
  const badInfo = await worker.fetch(padReq('/pad/info', { code: sess.code, pushKey: '0'.repeat(32) }), env);
  assert.equal(badInfo.status, 403);
  const badActionAuth = await worker.fetch(padReq('/pad/action', { code: sess.code, pushKey: '0'.repeat(32), type: 'next' }), env);
  assert.equal(badActionAuth.status, 403);
  assert.equal(alterCount, 3, 'ensurePadColumns must stay cached in WeakSet across requests');

  // 3. Valid /pad/info returns active laptop exercise & expiresAt
  const okInfo = await worker.fetch(padReq('/pad/info', { code: sess.code, pushKey: sess.pushKey }), env);
  assert.equal(okInfo.status, 200);
  const infoJson = await okInfo.json();
  assert.equal(infoJson.activeTitle, 'Problem 1');
  assert.equal(infoJson.activeState, null);
  assert.ok(Number(infoJson.expiresAt) - Date.now() > 29.9 * 24 * 3600_000);

  // 4. Reject SVG / XSS payload on /pad/push
  const badImg = await worker.fetch(padReq('/pad/push', {
    code: sess.code, pushKey: sess.pushKey, image: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
  }), env);
  assert.equal(badImg.status, 400);

  // 5. Push valid JPEG snap from Live Pad / Goodnotes
  const sampleJpg = 'data:image/jpeg;base64,' + 'A'.repeat(64);
  const pushRes = await worker.fetch(padReq('/pad/push', {
    code: sess.code, pushKey: sess.pushKey, image: sampleJpg, name: 'live-pad-ink.jpg',
  }), env);
  assert.equal(pushRes.status, 200);
  assert.equal((await pushRes.json()).snapSeq, 1);

  // 6. Wrong hostToken rejected on /pad/pull
  const badPull = await worker.fetch(padReq('/pad/pull', { code: sess.code, hostToken: 'f'.repeat(64), after: 0 }), env);
  assert.equal(badPull.status, 403);

  // 7. Valid host pull delivers snap and ephemerally wipes snap_data from D1
  const pullRes = await worker.fetch(padReq('/pad/pull', { code: sess.code, hostToken: sess.hostToken, after: 0, afterAction: 0 }), env);
  assert.equal(pullRes.status, 200);
  const pullJson = await pullRes.json();
  assert.equal(pullJson.snap.dataUrl, sampleJpg);
  assert.equal(pullJson.snap.name, 'live-pad-ink.jpg');
  assert.equal(pullJson.action, null);
  assert.equal(rows.get(sess.code).snap_data, '');

  // 8. Host updates activeState via /pad/context & /pad/info returns sanitized round-trip
  const activeState = {
    questionId: 'eba1181-q3',
    title: 'Derivative of ln(x^2 + 1)\u0007',
    course: 'EBA 1181',
    kind: 'mcq',
    promptSnippet: 'Compute f\'(x) for f(x) = ln(x^2 + 1).\nChoose one option.',
    options: ['2x / (x^2 + 1)', '1 / (x^2 + 1)', '2x', 'ln(2x)'],
    selectedChoice: 0,
    index: 2,
    total: 12,
  };
  const ctxRes = await worker.fetch(padReq('/pad/context', {
    code: sess.code, hostToken: sess.hostToken, activeTitle: 'Problem 3', activeCourse: 'EBA 1181', activeState,
  }), env);
  assert.equal(ctxRes.status, 200);
  assert.equal(rows.get(sess.code).active_title, 'Problem 3');
  assert.ok(new TextEncoder().encode(rows.get(sess.code).active_state_json).length <= 8192);

  const infoWithState = await (await worker.fetch(padReq('/pad/info', { code: sess.code, pushKey: sess.pushKey }), env)).json();
  assert.equal(infoWithState.activeState.questionId, 'eba1181-q3');
  assert.equal(infoWithState.activeState.title, 'Derivative of ln(x^2 + 1)');
  assert.equal(infoWithState.activeState.kind, 'mcq');
  assert.deepEqual(infoWithState.activeState.options, ['2x / (x^2 + 1)', '1 / (x^2 + 1)', '2x', 'ln(2x)']);
  assert.equal(infoWithState.activeState.selectedChoice, 0);
  assert.equal(infoWithState.activeState.index, 2);
  assert.equal(infoWithState.activeState.total, 12);

  // Oversized activeState is capped cleanly under 8 KB
  const hugeCtxRes = await worker.fetch(padReq('/pad/context', {
    code: sess.code,
    hostToken: sess.hostToken,
    activeTitle: 'Huge Prompt',
    activeCourse: 'EBA 1181',
    activeState: {
      questionId: 'huge-1',
      title: 'Huge Prompt',
      course: 'EBA 1181',
      kind: 'mcq',
      promptSnippet: 'X'.repeat(12000),
      options: Array.from({ length: 12 }, (_, i) => `Opt ${i} ` + 'Y'.repeat(1000)),
      selectedChoice: 1,
      index: 0,
      total: 1,
    },
  }), env);
  assert.equal(hugeCtxRes.status, 200);
  assert.ok(new TextEncoder().encode(rows.get(sess.code).active_state_json).length <= 8192, 'active_state_json must stay <= 8 KB');

  // 9. /pad/action rejects invalid types and out-of-range displayIndex
  for (const badPayload of [
    { type: 'eval' },
    { type: '' },
    { type: 'submit_exam' },
    { type: 'select_mcq' },
    { type: 'select_mcq', displayIndex: -1 },
    { type: 'select_mcq', displayIndex: 10 },
    { type: 'select_mcq', displayIndex: '1' },
  ]) {
    const badAct = await worker.fetch(padReq('/pad/action', { code: sess.code, pushKey: sess.pushKey, ...badPayload }), env);
    assert.equal(badAct.status, 400, `Expected 400 for invalid action ${JSON.stringify(badPayload)}`);
  }

  // 10. Valid /pad/action (select_mcq) increments action_seq, renews 30-day TTL, delivers & ephemerally clears on /pad/pull
  rows.get(sess.code).expires_at = Date.now() + 3600_000;
  const actRes = await worker.fetch(padReq('/pad/action', {
    code: sess.code, pushKey: sess.pushKey, type: 'select_mcq', displayIndex: 2, questionId: 'eba1181-q3',
  }), env);
  assert.equal(actRes.status, 200);
  const actJson = await actRes.json();
  assert.equal(actJson.actionSeq, 1);
  assert.ok(Number(actJson.expiresAt) - Date.now() > 29.9 * 24 * 3600_000, '/pad/action should renew 30-day sliding TTL');

  const pullActRes = await worker.fetch(padReq('/pad/pull', {
    code: sess.code, hostToken: sess.hostToken, after: 1, afterAction: 0,
  }), env);
  assert.equal(pullActRes.status, 200);
  const pullActJson = await pullActRes.json();
  assert.equal(pullActJson.actionSeq, 1);
  assert.equal(pullActJson.action.type, 'select_mcq');
  assert.equal(pullActJson.action.displayIndex, 2);
  assert.equal(pullActJson.action.questionId, 'eba1181-q3');
  assert.equal(rows.get(sess.code).action_json, '', 'action_json must be ephemerally cleared on /pad/pull');

  // Re-polling with afterAction=1 returns null action
  const pullActAgain = await (await worker.fetch(padReq('/pad/pull', {
    code: sess.code, hostToken: sess.hostToken, after: 1, afterAction: 1,
  }), env)).json();
  assert.equal(pullActAgain.action, null);

  // 11. Valid prev / next actions deliver cleanly
  const nextAct = await (await worker.fetch(padReq('/pad/action', { code: sess.code, pushKey: sess.pushKey, type: 'next' }), env)).json();
  assert.equal(nextAct.actionSeq, 2);
  const pullNext = await (await worker.fetch(padReq('/pad/pull', {
    code: sess.code, hostToken: sess.hostToken, after: 1, afterAction: 1,
  }), env)).json();
  assert.equal(pullNext.action.type, 'next');
  assert.equal(rows.get(sess.code).action_json, '');
});

test('Expanded Duel pools (makeDuel) generate 6 distinct valid problems across all 4 tracks', async () => {
  const { makeDuel } = await import('../../community/rooms.mjs');
  for (const subject of ['math', 'accounting', 'economics', 'mixed']) {
    const deck = makeDuel(subject);
    assert.equal(deck.length, 6, `${subject} deck must have 6 questions`);
    const prompts = new Set();
    for (const q of deck) {
      assert.equal(typeof q.prompt, 'string');
      assert.ok(q.prompt.length > 15);
      assert.equal(typeof q.answer, 'number');
      assert.ok(Number.isFinite(q.answer), `answer must be finite for ${q.prompt}`);
      assert.ok(!prompts.has(q.prompt), 'no duplicate prompts in one duel');
      prompts.add(q.prompt);
    }
  }
  // Mixed deck must cover all 3 BI course tags
  const mixedTags = new Set(makeDuel('mixed').map((q) => q.tag));
  assert.deepEqual([...mixedTags].sort(), ['EBA 1181', 'EXC 3420', 'EXC 3430']);
});

test('Member profile (/member/public & /member) returns last_active_at, duel W/D/L, H2H, and hides blocked users', async () => {
  const viewerId = '11111111-1111-4111-8111-111111111111';
  const targetId = '22222222-2222-4222-8222-222222222222';
  const viewerToken = 'soc1_' + 'a'.repeat(64);
  let isBlocked = false;

  const targetRow = {
    id: targetId,
    nickname: 'Maja',
    avatar: '',
    bio: 'BI Quant & Finance',
    school: 'BI Norwegian Business School',
    major: 'Finance',
    study_minutes: 360,
    break_minutes: 45,
    break_count: 4,
    last_break_at: 1_700_000_000_000,
    completed: 42,
    attempts: 50,
    accuracy: 88,
    pres_mode: 'idle',
    pres_elapsed_seconds: 0,
    pres_updated_at: 1_700_000_500_000,
    pres_expires_at: 1_700_000_500_000,
    pres_break_ends_at: 0,
    last_active_at: 1_700_000_900_000,
  };

  const db = makeMockDb({
    async first(sql) {
      if (sql.includes('FROM profile_sessions') && sql.includes('JOIN profiles')) {
        return {
          id: viewerId, nickname: 'Shad', avatar: '', bio: '', token_hash: 'h', primary_token_hash: 'h',
          expires_at: Date.now() + 60_000, break_ends_at: Date.now() + 60_000,
          session_created_at: Date.now(), session_last_used_at: Date.now(),
        };
      }
      if (sql.includes('WHERE profiles.nickname = ?') || sql.includes('WHERE profiles.id = ?')) {
        return targetRow;
      }
      if (sql.includes('FROM blocks WHERE')) {
        return isBlocked ? { 1: 1 } : null;
      }
      if (sql.includes('FROM duel_ratings WHERE profile = ?')) {
        return { rating: 1248, matches: 2 };
      }
      return null;
    },
    async all(sql) {
      if (sql.includes('FROM duel_results dr')) {
        return {
          results: [
            {
              code: 'AAAA1111', first_player: targetId, second_player: viewerId, first_change: 16,
              closed_at: 1_700_000_800_000, deck: JSON.stringify({ subject: 'math' }),
              first_nick: 'Maja', second_nick: 'Shad', first_score: 5, second_score: 3,
            },
            {
              code: 'BBBB2222', first_player: viewerId, second_player: targetId, first_change: 14,
              closed_at: 1_700_000_700_000, deck: JSON.stringify({ subject: 'accounting' }),
              first_nick: 'Shad', second_nick: 'Maja', first_score: 6, second_score: 4,
            },
          ],
        };
      }
      if (sql.includes('FROM study_sets')) {
        return { results: [{ id: 'set-1', title: 'EBA 1181 Formulas', card_count: 15, created_at: 1_700_000_600_000 }] };
      }
      return { results: [] };
    },
  });
  const env = makeEnv({ DB: db });

  // 1. Public profile omits internal id & headToHead, includes last_active_at & duel W/D/L
  const pubRes = await worker.fetch(new Request(`${WORKER_URL}/member/public?nickname=Maja`, {
    method: 'GET', headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(pubRes.status, 200);
  const pub = (await pubRes.json()).member;
  assert.equal(pub.nickname, 'Maja');
  assert.equal(pub.id, undefined);
  assert.equal(pub.headToHead, undefined);
  assert.equal(pub.last_active_at, 1_700_000_900_000);
  assert.equal(pub.duel.rating, 1248);
  assert.equal(pub.duel.wins, 1);
  assert.equal(pub.duel.losses, 1);
  assert.equal(pub.studySets[0].id, '');

  // 2. Authed profile includes id, headToHead vs viewer, and importable study set id
  const authRes = await worker.fetch(new Request(`${WORKER_URL}/member?id=${targetId}`, {
    method: 'GET', headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${viewerToken}` },
  }), env);
  assert.equal(authRes.status, 200);
  const mem = (await authRes.json()).member;
  assert.equal(mem.id, targetId);
  assert.deepEqual(mem.headToHead, { myWins: 1, theirWins: 1, draws: 0 });
  assert.equal(mem.studySets[0].id, 'set-1');

  // 3. Blocked user returns 404
  isBlocked = true;
  const blkRes = await worker.fetch(new Request(`${WORKER_URL}/member?id=${targetId}`, {
    method: 'GET', headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${viewerToken}` },
  }), env);
  assert.equal(blkRes.status, 404);
});

test('Unified /inbox unlocks live chat outside active exercises & on break, and restricts social chat during active exercises', async () => {
  const meId = '11111111-1111-4111-8111-111111111111';
  const peerId = '22222222-2222-4222-8222-222222222222';
  const token = 'soc1_' + 'b'.repeat(64);
  let modeState = 'break'; // 'break' | 'browsing_notes' | 'in_exercise'

  const db = makeMockDb({
    async first(sql) {
      if (sql.includes('FROM profile_sessions') && sql.includes('JOIN profiles')) {
        const now = Date.now();
        return {
          id: meId, nickname: 'Shad', avatar: '', bio: '', token_hash: 'h', primary_token_hash: 'h',
          expires_at: modeState === 'browsing_notes' ? now + 60_000 : now + 60_000,
          break_ends_at: modeState === 'break' ? now + 60_000 : 0,
          pres_mode: modeState === 'break' ? 'break' : 'working',
          pres_in_exercise: modeState === 'in_exercise' ? 1 : 0,
          tos_accepted_at: 1_600_000_000_000,
          session_created_at: 1_600_000_000_000,
          session_last_used_at: now,
        };
      }
      if (sql.includes('FROM room_members m JOIN study_rooms')) return null;
      return null;
    },
    async all(sql) {
      if (sql.includes('FROM profiles p') && sql.includes('LEFT JOIN presence pr')) {
        return { results: [{ id: peerId, nickname: 'Maja', avatar: '', school: 'BI Oslo', major: '', mode: 'break', break_ends_at: Date.now() + 30_000, last_active_at: Date.now() }] };
      }
      if (sql.includes('FROM messages m JOIN profiles a')) {
        if (sql.includes('LIKE')) {
          return { results: [{ id: 'm-share', sender: meId, recipient: peerId, senderName: 'Shad', senderAvatar: '', recipientName: 'Maja', recipientAvatar: '', message: '📚 Shared playlist: Maths\nhttps://studyos.no/?play=abc', createdAt: 1_700_000_200_000 }] };
        }
        return {
          results: [
            { id: 'm-dm', sender: peerId, recipient: meId, senderName: 'Maja', senderAvatar: '', recipientName: 'Shad', recipientAvatar: '', message: 'Want to duel after break?', createdAt: 1_700_000_300_000 },
            { id: 'm-share', sender: meId, recipient: peerId, senderName: 'Shad', senderAvatar: '', recipientName: 'Maja', recipientAvatar: '', message: '📚 Shared playlist: Maths\nhttps://studyos.no/?play=abc', createdAt: 1_700_000_200_000 },
          ],
        };
      }
      if (sql.includes('FROM duel_invites d')) {
        return {
          results: [{
            id: 'duel_1111222233334444', challenger: meId, target: peerId, subject: 'math', note: 'Quick 5m?',
            status: 'expired', roomCode: '', createdAt: 1_700_000_100_000, updatedAt: 1_700_000_150_000, expiresAt: 1_700_000_150_000,
            challengerName: 'Shad', challengerAvatar: '', targetName: 'Maja', targetAvatar: '',
          }],
        };
      }
      if (sql.includes('FROM chat_messages c')) {
        return { results: [{ id: 'c1', sender: peerId, nickname: 'Maja', avatar: '', message: 'Good luck on accounting!', createdAt: 1_700_000_400_000 }] };
      }
      return { results: [] };
    },
  });
  const env = makeEnv({ DB: db });

  // 1. On break -> full DMs, global chat, shared tasks, and expired duel invites
  const brRes = await worker.fetch(new Request(`${WORKER_URL}/inbox`, {
    method: 'GET', headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${token}` },
  }), env);
  assert.equal(brRes.status, 200);
  const br = await brRes.json();
  assert.equal(br.canChat, true);
  assert.equal(br.messages.length, 2);
  assert.equal(br.communityChat.length, 1);
  assert.equal(br.duelInvites.length, 1);
  assert.equal(br.duelInvites[0].status, 'expired');
  assert.equal(br.duelInvites[0].peerName, 'Maja');

  // 2. Browsing Notes / Home / Metrics outside an exercise (even with timer running!) -> live chat stays OPEN!
  modeState = 'browsing_notes';
  const notesRes = await worker.fetch(new Request(`${WORKER_URL}/inbox`, {
    method: 'GET', headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${token}` },
  }), env);
  assert.equal(notesRes.status, 200);
  const notesBody = await notesRes.json();
  assert.equal(notesBody.canChat, true);
  assert.equal(notesBody.communityChat.length, 1);
  assert.equal(notesBody.messages.length, 2);

  // 3. Actively inside a Runner exercise (outside break & Oslo evening) -> restricts social chat, keeps shared tasks & duel history
  modeState = 'in_exercise';
  const focRes = await worker.fetch(new Request(`${WORKER_URL}/inbox`, {
    method: 'GET', headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${token}` },
  }), env);
  assert.equal(focRes.status, 200);
  const foc = await focRes.json();
  assert.equal(foc.duelInvites.length, 1);
  if (!foc.canChat) {
    assert.equal(foc.communityChat.length, 0);
    assert.equal(foc.messages.length, 1);
    assert.equal(foc.messages[0].id, 'm-share');
  }
});

test('Live study activity & public-by-default opt-out metrics enforce privacy on /member and /member/public', async () => {
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const viewerId = '22222222-2222-4222-8222-222222222222';
  const ownerTok = 'soc1_' + 'c'.repeat(64);
  const viewerTok = 'soc1_' + 'd'.repeat(64);
  const now = Date.now();
  const state = {
    metrics_public: 1,
    metrics_json: JSON.stringify({ streakDays: 5, upi: 92, last7Upi: 94, last7Hours: 12.5, last7Completed: 28, last7Accuracy: 89, beatAiRate: 64, todayMinutes: 75, dailyHours: [{ d: '2026-11-29', h: 1.3 }], courses: [{ code: 'EXC 3430', title: 'Accounting', done: 40, total: 100, acc: 88, min: 420 }] }),
    pres_activity: 'EXC 3430 · Accounting',
  };

  const makeRow = () => ({
    id: ownerId, nickname: 'Shadlite', avatar: '', bio: '', school: 'BI Oslo', major: 'DS',
    study_minutes: 600, break_minutes: 60, break_count: 6, last_break_at: now - 10_000,
    completed: 50, attempts: 60, accuracy: 88,
    metrics_public: state.metrics_public, metrics_json: state.metrics_json,
    pres_mode: 'working', pres_activity: state.pres_activity, pres_elapsed_seconds: 900,
    pres_updated_at: now - 1000, pres_expires_at: now + 60_000, pres_break_ends_at: 0, last_active_at: now - 1000,
  });

  const db = makeMockDb({
    async first(sql, bound) {
      if (sql.includes('FROM profile_sessions') && sql.includes('JOIN profiles')) {
        const isOwner = bound[0] === await (async () => {
          const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ownerTok));
          return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
        })();
        return {
          id: isOwner ? ownerId : viewerId, nickname: isOwner ? 'Shadlite' : 'Alex', avatar: '', bio: '',
          token_hash: bound[0], primary_token_hash: bound[0], metrics_public: state.metrics_public,
          expires_at: now + 60_000, break_ends_at: now + 60_000, session_created_at: now, session_last_used_at: now,
        };
      }
      if (sql.includes('WHERE profiles.nickname = ?') || sql.includes('WHERE profiles.id = ?')) return makeRow();
      if (sql.includes('FROM duel_ratings')) return { rating: 1200, matches: 0 };
      return null;
    },
    async all() { return { results: [] }; },
    async run(sql, bound) {
      if (sql.includes('INSERT INTO presence')) state.pres_activity = bound[6];
      if (sql.includes('metrics_public = ?')) state.metrics_public = bound[11];
      return { meta: { changes: 1 } };
    },
  });
  const env = makeEnv({ DB: db });

  // 1. Default public: guest sees both live subject activity and full study metrics
  const pub1 = (await (await worker.fetch(new Request(`${WORKER_URL}/member/public?nickname=Shadlite`, {
    method: 'GET', headers: { Origin: ALLOWED_ORIGIN },
  }), env)).json()).member;
  assert.equal(pub1.metricsPublic, true);
  assert.equal(pub1.activity, 'EXC 3430 · Accounting');
  assert.equal(pub1.metrics.streakDays, 5);
  assert.equal(pub1.metrics.courses[0].code, 'EXC 3430');

  // 2. Owner toggles metricsPublic -> false
  const hideRes = await worker.fetch(new Request(`${WORKER_URL}/profile`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${ownerTok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ metricsPublic: false }),
  }), env);
  assert.equal(hideRes.status, 200);
  assert.equal((await hideRes.json()).profile.metricsPublic, false);

  // 3. Another student sees metrics=null and activity='' while owner still sees their own preview
  const otherView = (await (await worker.fetch(new Request(`${WORKER_URL}/member?id=${ownerId}`, {
    method: 'GET', headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${viewerTok}` },
  }), env)).json()).member;
  assert.equal(otherView.metricsPublic, false);
  assert.equal(otherView.metrics, null);
  assert.equal(otherView.activity, '');

  const selfView = (await (await worker.fetch(new Request(`${WORKER_URL}/member?id=${ownerId}`, {
    method: 'GET', headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${ownerTok}` },
  }), env)).json()).member;
  assert.equal(selfView.isMe, true);
  assert.equal(selfView.metricsPublic, false);
  assert.equal(selfView.metrics.streakDays, 5);
});

test('Async 24h Ghost Duels: challenger plays now, target plays later on same seed, Elo settles cleanly', async () => {
  const { handleDuels } = await import('../../community/duels.mjs');
  const { handleRooms } = await import('../../community/rooms.mjs');
  const aliceId = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  const bobId = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
  const rooms = new Map();
  const members = new Map(); // `${code}:${profile}` -> row
  const answers = new Map(); // `${code}:${profile}:${q}` -> row
  const invites = new Map();
  const ratings = new Map([[aliceId, { profile: aliceId, rating: 1200, matches: 0 }], [bobId, { profile: bobId, rating: 1200, matches: 0 }]]);
  const results = new Map();
  const profiles = new Map([
    [aliceId, { id: aliceId, nickname: 'Alice', avatar: '', school: 'BI', major: 'Finance' }],
    [bobId, { id: bobId, nickname: 'Bob', avatar: '', school: 'BI', major: 'Economics' }],
  ]);

  const db = {
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...v) { args = v; return stmt; },
        async first() {
          if (sql.includes('FROM profiles WHERE id = ?')) return profiles.get(args[0]) || null;
          if (sql.includes('FROM blocks')) return null;
          if (sql.includes('FROM duel_invites') && sql.includes('COUNT(*)')) return { n: 0 };
          if (sql.includes('FROM duel_invites') && sql.includes('WHERE challenger = ? AND target = ?')) return null;
          if (sql.includes('FROM duel_invites WHERE id = ?')) return invites.get(args[0]) || null;
          if (sql.includes('SELECT 1 FROM room_members m JOIN study_rooms room')) {
            const [prof, now] = args;
            for (const m of members.values()) {
              const r = rooms.get(m.code);
              if (m.profile === prof && !m.finished && r && r.starts_at > 0 && r.ends_at > now && !r.closed_at) return { 1: 1 };
            }
            return null;
          }
          if (sql.includes('SELECT room.code FROM room_members m JOIN study_rooms room')) return null;
          if (sql.includes('SELECT r.*, m.finished FROM study_rooms r JOIN room_members m')) {
            const r = rooms.get(args[0]);
            const m = members.get(`${args[0]}:${args[1]}`);
            return r && m ? { ...r, finished: m.finished } : null;
          }
          if (sql.includes('SELECT r.* FROM study_rooms r JOIN room_members m')) {
            const r = rooms.get(args[0]);
            const m = members.get(`${args[0]}:${args[1]}`);
            return r && m ? { ...r } : null;
          }
          if (sql.includes('SELECT starts_at, ends_at, closed_at, deck FROM study_rooms WHERE code = ?')) return rooms.get(args[0]) || null;
          if (sql.includes('SELECT code, deck, closed_at, ends_at FROM study_rooms WHERE code = ?')) return rooms.get(args[0]) || null;
          if (sql.includes('SELECT 1 FROM room_members WHERE code = ? AND profile = ?')) return members.get(`${args[0]}:${args[1]}`) ? { 1: 1 } : null;
          if (sql.includes('SELECT COUNT(*) AS n FROM room_answers')) {
            const [code, prof] = args;
            let n = 0;
            for (const a of answers.values()) if (a.code === code && a.profile === prof) n += 1;
            return { n };
          }
          if (sql.includes('SELECT first_player, first_change FROM duel_results')) return results.get(args[0]) || null;
          return null;
        },
        async all() {
          if (sql.includes('FROM room_members m JOIN profiles p')) {
            const code = args[0];
            const out = [];
            for (const m of members.values()) {
              if (m.code !== code) continue;
              const p = profiles.get(m.profile);
              const r = ratings.get(m.profile) || { rating: 1200, matches: 0 };
              let submitted = 0, score = 0;
              for (const a of answers.values()) {
                if (a.code === code && a.profile === m.profile) { submitted += 1; score += a.correct; }
              }
              out.push({ ...m, nickname: p.nickname, avatar: p.avatar, submitted, score, rating: r.rating, matches: r.matches });
            }
            out.sort((a, b) => a.profile.localeCompare(b.profile));
            return { results: out };
          }
          if (sql.includes('SELECT question, correct, submitted_value FROM room_answers')) {
            const [code, prof] = args;
            const out = [...answers.values()].filter((a) => a.code === code && a.profile === prof).sort((a, b) => a.question - b.question);
            return { results: out };
          }
          return { results: [] };
        },
        async run() {
          if (sql.includes('INSERT INTO study_rooms')) {
            const [code, owner, created_at, starts_at, ends_at, deck] = args;
            rooms.set(code, { code, owner, mode: 'duel', created_at, starts_at, ends_at, closed_at: 0, deck });
            members.set(`${code}:${owner}`, { code, profile: owner, ready: 0, finished: 0, completed: 0, activity: '' });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('INSERT INTO duel_invites')) {
            const [id, challenger, target, subject, note, room_code, created_at, updated_at, expires_at] = args;
            invites.set(id, { id, challenger, target, subject, note, status: 'pending', room_code, created_at, updated_at, expires_at });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('INSERT OR IGNORE INTO room_members(code, profile, ready)')) {
            const [prof, code] = args;
            if (!members.has(`${code}:${prof}`)) {
              members.set(`${code}:${prof}`, { code, profile: prof, ready: 1, finished: 0, completed: 0, activity: '' });
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (sql.includes('UPDATE room_members SET ready = 1')) {
            const m = members.get(`${args[0]}:${args[1]}`);
            if (m) m.ready = 1;
            return { meta: { changes: m ? 1 : 0 } };
          }
          if (sql.includes('UPDATE room_members SET finished = 1')) {
            const m = members.get(`${args[0]}:${args[1]}`);
            if (m) m.finished = 1;
            return { meta: { changes: m ? 1 : 0 } };
          }
          if (sql.includes('UPDATE study_rooms SET deck = ?')) {
            const r = rooms.get(args[1]);
            if (r) r.deck = args[0];
            return { meta: { changes: r ? 1 : 0 } };
          }
          if (sql.includes('UPDATE study_rooms SET closed_at = ?')) {
            const r = rooms.get(args[1]);
            if (r && !r.closed_at) { r.closed_at = args[0]; return { meta: { changes: 1 } }; }
            return { meta: { changes: 0 } };
          }
          if (sql.includes("UPDATE duel_invites SET status = 'started'")) {
            for (const inv of invites.values()) {
              if (inv.id === args[1] || inv.room_code === args[1]) { inv.status = 'started'; inv.updated_at = args[0]; }
            }
            return { meta: { changes: 1 } };
          }
          if (sql.includes('INSERT OR IGNORE INTO room_answers')) {
            const [code, prof, q, correct, submitted_value] = args;
            const key = `${code}:${prof}:${q}`;
            if (!answers.has(key)) {
              answers.set(key, { code, profile: prof, question: q, correct, submitted_value });
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (sql.includes('INSERT OR IGNORE INTO duel_results')) {
            const [code, fp, sp, change] = args;
            if (!results.has(code)) {
              results.set(code, { code, first_player: fp, second_player: sp, first_change: change });
              ratings.get(fp).rating += change; ratings.get(fp).matches += 1;
              ratings.get(sp).rating -= change; ratings.get(sp).matches += 1;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          return { meta: { changes: 0 } };
        },
      };
      return stmt;
    },
  };

  const reply = (body, status = 200) => ({ status, body });
  const now = 1_700_000_000_000;

  // 1. Alice creates an Async 24h Duel challenging Bob
  const invRes = await handleDuels({
    request: { method: 'POST' },
    url: new URL('https://api.example/duels/invite'),
    db, me: profiles.get(aliceId), now,
    data: { targetId: bobId, subject: 'accounting', note: 'Beat my score!', async: true },
    reply,
  });
  assert.equal(invRes.status, 201);
  assert.equal(invRes.body.async, true);
  const code = invRes.body.code;
  const inviteId = invRes.body.invite.id;
  const deck = JSON.parse(rooms.get(code).deck);
  assert.equal(deck.questions.length, 6);

  // 2. Alice answers all 6 questions correctly -> auto-finishes & enters waiting_opponent
  for (let i = 0; i < 6; i++) {
    const aRes = await handleRooms({
      request: { method: 'POST' },
      url: new URL(`https://api.example/rooms/${code}/answer`),
      db, me: profiles.get(aliceId), now: now + 10_000 + i * 5000,
      data: { question: i, answer: String(deck.questions[i].answer) },
      canUseCommunity: false, reply,
    });
    assert.equal(aRes.status, 200);
  }
  const aliceWait = await handleRooms({
    request: { method: 'GET' },
    url: new URL(`https://api.example/rooms/${code}`),
    db, me: profiles.get(aliceId), now: now + 60_000,
    data: {}, canUseCommunity: false, reply,
  });
  assert.equal(aliceWait.body.phase, 'waiting_opponent');
  assert.equal(aliceWait.body.players[0].score, 6);
  assert.equal(rooms.get(code).closed_at, 0);

  // 3. Bob accepts & plays 3 hours later on his OWN 5-min clock, getting 4/6
  const later = now + 3 * 3_600_000;
  const playRes = await handleDuels({
    request: { method: 'POST' },
    url: new URL(`https://api.example/duels/${inviteId}/play`),
    db, me: profiles.get(bobId), now: later,
    data: {}, reply,
  });
  assert.equal(playRes.status, 200);
  assert.equal(playRes.body.code, code);

  for (let i = 0; i < 6; i++) {
    const ans = i < 4 ? String(deck.questions[i].answer) : '999999';
    const bRes = await handleRooms({
      request: { method: 'POST' },
      url: new URL(`https://api.example/rooms/${code}/answer`),
      db, me: profiles.get(bobId), now: later + 5_000 + i * 5000,
      data: { question: i, answer: ans },
      canUseCommunity: false, reply,
    });
    assert.equal(bRes.status, 200);
  }

  // 4. Room closes & real Elo settles (+16 for Alice, -16 for Bob)
  const finalState = await handleRooms({
    request: { method: 'GET' },
    url: new URL(`https://api.example/rooms/${code}`),
    db, me: profiles.get(bobId), now: later + 50_000,
    data: {}, canUseCommunity: false, reply,
  });
  assert.equal(finalState.body.phase, 'finished');
  assert.equal(ratings.get(aliceId).rating, 1216);
  assert.equal(ratings.get(bobId).rating, 1184);
  assert.equal(ratings.get(aliceId).matches, 1);
  assert.equal(ratings.get(bobId).matches, 1);
});

test('Exam Recall (/exam-recall & /admin/exam-recall): allows anonymous & authed notes, enforces validation/rate limits, hides private fields, and gates moderation to admin', async () => {
  const entries = [];
  const db = {
    prepare(sql) {
      const s = sql.replace(/\s+/g, ' ').trim();
      return {
        bind(...args) {
          return {
            async first() {
              if (s.startsWith('SELECT COUNT(*) AS n FROM exam_recall_entries WHERE ip_hash = ?')) {
                const [ipHash, since] = args;
                return { n: entries.filter((e) => e.ip_hash === ipHash && e.created_at > since).length };
              }
              if (s.startsWith('SELECT id, slot, author, note, created_at AS createdAt FROM exam_recall_entries WHERE exam_key = ?')) {
                const [examKey, slot, note, since] = args;
                const hit = entries.find((e) => e.exam_key === examKey && e.slot === slot && e.note === note && e.created_at > since);
                return hit ? { id: hit.id, slot: hit.slot, author: hit.author, note: hit.note, createdAt: hit.created_at } : null;
              }
              if (s.includes('WHERE token_hash = ?')) {
                const [th] = args;
                if (th === adminHash) return { id: 'admin-1', token_hash: adminHash, primary_token_hash: adminHash, nickname: 'AdminUser' };
                if (th === userHash) return { id: 'user-1', token_hash: userHash, primary_token_hash: userHash, nickname: 'StudentUser' };
                return null;
              }
              return null;
            },
            async all() {
              if (s.includes("FROM exam_recall_entries WHERE exam_key = ? AND status = 'visible'")) {
                const [examKey] = args;
                const rows = entries
                  .filter((e) => e.exam_key === examKey && e.status === 'visible')
                  .sort((a, b) => b.created_at - a.created_at)
                  .map((e) => ({ id: e.id, slot: e.slot, author: e.author, note: e.note, createdAt: e.created_at }));
                return { results: rows };
              }
              return { results: [] };
            },
            async run() {
              if (s.startsWith('INSERT INTO exam_recall_entries')) {
                const [id, exam_key, slot, author, profile_id, note, ip_hash, created_at] = args;
                entries.push({ id, exam_key, slot, author, profile_id, note, ip_hash, status: 'visible', created_at });
              } else if (s.startsWith('UPDATE exam_recall_entries SET status = ? WHERE id = ?')) {
                const [status, id] = args;
                const row = entries.find((e) => e.id === id);
                if (row) row.status = status;
              } else if (s.startsWith('DELETE FROM exam_recall_entries WHERE id = ?')) {
                const [id] = args;
                const idx = entries.findIndex((e) => e.id === id);
                if (idx >= 0) entries.splice(idx, 1);
              }
              return { success: true };
            },
          };
        },
        async all() {
          if (s.includes('FROM exam_recall_entries ORDER BY')) {
            return { results: entries.map((e) => ({ ...e })) };
          }
          return { results: [] };
        },
      };
    },
  };

  const adminToken = 'soc1_' + 'a'.repeat(64);
  const userToken = 'soc1_' + 'b'.repeat(64);
  const adminHash = await sha256Hex(adminToken);
  const userHash = await sha256Hex(userToken);
  const env = { DB: db, WEB_ORIGIN: ALLOWED_ORIGIN, ADMIN_TOKEN_HASH: adminHash };

  // 1. Untrusted origin rejected, while Study-OS Desktop loopback origin is allowed
  const badOrig = await worker.fetch(new Request(`${WORKER_URL}/exam-recall?exam=exc3430-2026-fall`, {
    method: 'GET',
    headers: { Origin: 'https://evil.example' },
  }), env);
  assert.equal(badOrig.status, 403);

  const desktopOrig = await worker.fetch(new Request(`${WORKER_URL}/exam-recall?exam=exc3430-2026-fall`, {
    method: 'GET',
    headers: { Origin: 'http://127.0.0.1:8765' },
  }), env);
  assert.equal(desktopOrig.status, 200);
  assert.equal(desktopOrig.headers.get('Access-Control-Allow-Origin'), 'http://127.0.0.1:8765');

  // 2. Anonymous student posts Q8 memory cleanly
  const postRes = await worker.fetch(new Request(`${WORKER_URL}/exam-recall`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
    body: JSON.stringify({
      examKey: 'exc3430-2026-fall',
      slot: 'Q8',
      author: 'BI Student',
      note: 'Overhead was 600 total and machine hours were 100, rate was 6 per machine hour.',
    }),
  }), env);
  assert.equal(postRes.status, 201);
  const posted = await postRes.json();
  assert.equal(posted.entry.slot, 'Q8');
  assert.equal(posted.entry.author, 'BI Student');

  // 3. Invalid slot rejected with 400
  const badSlot = await worker.fetch(new Request(`${WORKER_URL}/exam-recall`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
    body: JSON.stringify({ examKey: 'exc3430-2026-fall', slot: 'Q99', note: 'Invalid question slot' }),
  }), env);
  assert.equal(badSlot.status, 400);

  // 4. Public GET returns entry without ip_hash or profile_id
  const getRes = await worker.fetch(new Request(`${WORKER_URL}/exam-recall?exam=exc3430-2026-fall`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(getRes.status, 200);
  const list = await getRes.json();
  assert.equal(list.totalEntries, 1);
  assert.equal(list.slotCounts.Q8, 1);
  assert.equal('ip_hash' in list.entries[0], false);
  assert.equal('profileId' in list.entries[0], false);

  // 5. Non-admin cannot moderate; admin can hide entry
  const nonAdminMod = await worker.fetch(new Request(`${WORKER_URL}/admin/exam-recall`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: posted.entry.id, action: 'hide' }),
  }), env);
  assert.equal(nonAdminMod.status, 403);

  const adminMod = await worker.fetch(new Request(`${WORKER_URL}/admin/exam-recall`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: posted.entry.id, action: 'hide' }),
  }), env);
  assert.equal(adminMod.status, 200);

  const afterHide = await (await worker.fetch(new Request(`${WORKER_URL}/exam-recall?exam=exc3430-2026-fall`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env)).json();
  assert.equal(afterHide.totalEntries, 0);
});

test('Community Reference Sheets & Contributions: copyright guard, strict dedup, admin verify & approve', async () => {
  const sheets = new Map();
  const contribs = new Map();
  const adminToken = 'soc1_' + 'c'.repeat(64);
  const userToken = 'soc1_' + 'd'.repeat(64);
  const adminHash = await sha256Hex(adminToken);
  const userHash = await sha256Hex(userToken);

  const db = {
    prepare(sql) {
      const s = sql.replace(/\s+/g, ' ').trim();
      return {
        bind(...args) {
          return {
            async first() {
              if (s.includes('WHERE token_hash = ?') || s.includes('FROM auth_tokens')) {
                const hash = args[0];
                if (hash === adminHash) return { id: 'p-admin', nickname: 'AdminAuthor', school: 'BI Oslo', token_hash: adminHash, primary_token_hash: adminHash };
                if (hash === userHash) return { id: 'p-user', nickname: 'UiAStudent', school: 'UiA', token_hash: userHash, primary_token_hash: userHash };
                return null;
              }
              if (s.includes('FROM community_reference_sheets WHERE course_key = ?')) {
                return sheets.get(args[0]) ? { ...sheets.get(args[0]) } : null;
              }
              if (s.includes('FROM community_contributions WHERE course_key = ? AND input_hash = ?')) {
                const [ck, ih] = args;
                const found = [...contribs.values()].find((c) => c.course_key === ck && c.input_hash === ih);
                return found ? { ...found } : null;
              }
              if (s.includes('FROM community_contributions WHERE id = ?')) {
                return contribs.get(args[0]) ? { ...contribs.get(args[0]) } : null;
              }
              if (s.includes('COUNT(*) AS cnt FROM community_reference_sheets')) {
                return { cnt: 0 };
              }
              return null;
            },
            async all() { return { results: [] }; },
            async run() {
              if (s.startsWith('INSERT INTO community_reference_sheets')) {
                if (s.includes("'verified'")) {
                  const [course_key, school, code, title, language, markdown, topics_json, topic_count, model_label, requested_by, created_at, updated_at] = args;
                  sheets.set(course_key, { course_key, school, code, title, language, markdown, topics_json, topic_count, status: 'verified', model_label, requested_by, request_count: 1, created_at, updated_at });
                }
              } else if (s.startsWith('UPDATE community_reference_sheets SET request_count')) {
                const row = sheets.get(args[0]);
                if (row) row.request_count += 1;
              } else if (s.startsWith('INSERT INTO community_contributions')) {
                const [id, course_key, school, code, course_title, kind, title, language, input_hash, payload_json, quality_score, quality_notes, submitted_by, submitter_name, created_at, updated_at] = args;
                const dupRow = [...contribs.values()].find((c) => c.course_key === course_key && c.input_hash === input_hash);
                if (dupRow) return { success: true, meta: { changes: 0 } };
                contribs.set(id, { id, course_key, school, code, course_title, kind, title, language, attestation_checked: 1, input_hash, payload_json, synthesized_json: '', quality_score, quality_notes, status: 'pending', submitted_by, submitter_name, created_at, updated_at });
                return { success: true, meta: { changes: 1 } };
              } else if (s.startsWith("UPDATE community_contributions SET synthesized_json = ?, quality_score = ?, quality_notes = ?, status = 'approved'")) {
                const [synthesized_json, quality_score, quality_notes, reviewed_at, updated_at, id] = args;
                const row = contribs.get(id);
                if (row) Object.assign(row, { synthesized_json, quality_score, quality_notes, status: 'approved', reviewed_at, updated_at });
              }
              return { success: true };
            },
          };
        },
        async all() {
          if (s.includes('FROM community_reference_sheets')) {
            return { results: [...sheets.values()].filter((r) => r.status === 'ready' || r.status === 'verified') };
          }
          if (s.includes("FROM community_contributions WHERE status = 'approved'")) {
            return { results: [...contribs.values()].filter((c) => c.status === 'approved') };
          }
          return { results: [] };
        },
      };
    },
  };
  const env = { DB: db, WEB_ORIGIN: ALLOWED_ORIGIN, ADMIN_TOKEN_HASH: adminHash };

  // 1. Missing attestation checkbox rejected
  const noAttest = await worker.fetch(new Request(`${WORKER_URL}/reference-sheets/generate`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ school: 'UiA', code: 'BE-111', title: 'Innføring i finansregnskap', attestedOriginal: false }),
  }), env);
  assert.equal(noAttest.status, 400);

  // 2. Degree filler shell rejected
  const filler = await worker.fetch(new Request(`${WORKER_URL}/reference-sheets/generate`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ school: 'BI', code: '', title: 'Bachelor in Digital Business', attestedOriginal: true }),
  }), env);
  assert.equal(filler.status, 400);

  // 3. Pure Studocu watermark junk is rejected, while a syllabus outline with a watermark footer
  //    discards ALL raw prose/watermarks and extracts ONLY factual topic headings for synthesis
  const watermarked = await worker.fetch(new Request(`${WORKER_URL}/contributions/submit`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'syllabus_outline',
      school: 'UiA',
      code: 'BE-111',
      title: 'BE-111 Notes',
      outline: 'Downloaded by Test Student (test@uia.no) lOMoARcPSD|12345678 from Studocu',
      attestedOriginal: true,
    }),
  }), env);
  assert.equal(watermarked.status, 400);

  const sanitizedOutlineRes = await worker.fetch(new Request(`${WORKER_URL}/contributions/submit`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'syllabus_outline',
      school: 'UiA',
      code: 'BE-111',
      title: 'BE-111 Topic Outline',
      outline: 'Week 1: Balance Sheet\nWeek 2: Double-Entry Bookkeeping\nWeek 3: Depreciation Methods\nDownloaded by Test Student (test@uia.no) lOMoARcPSD|12345678 from Studocu\nThis is a very long copyrighted paragraph explaining every single detail verbatim from a textbook that must never be stored in our database.',
      attestedOriginal: true,
    }),
  }), env);
  assert.equal(sanitizedOutlineRes.status, 200);
  const sanitizedJson = await sanitizedOutlineRes.json();
  const storedSanitized = JSON.parse(contribs.get(sanitizedJson.id).payload_json);
  assert.equal(storedSanitized.sanitizedTopicsOnly, true);
  assert.equal(storedSanitized.outline, '');
  assert.deepEqual(storedSanitized.topics, ['Balance Sheet', 'Double-Entry Bookkeeping', 'Depreciation Methods']);
  assert.ok(!contribs.get(sanitizedJson.id).payload_json.includes('lOMoARcPSD'));
  assert.ok(!contribs.get(sanitizedJson.id).payload_json.includes('copyrighted paragraph'));

  // 4. Non-admin cannot publish verified sheet or access admin queue
  const nonAdminPub = await worker.fetch(new Request(`${WORKER_URL}/admin/reference-sheets`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      school: 'UiA', code: 'BE-111', title: 'Innføring i finansregnskap',
      markdown: '# BE-111\n\n' + 'Core financial accounting reference content. '.repeat(8),
    }),
  }), env);
  assert.equal(nonAdminPub.status, 403);

  // 5. Admin publishes verified sheet -> public GET returns it -> user generate deduplicates with 0 AI calls
  const adminPub = await worker.fetch(new Request(`${WORKER_URL}/admin/reference-sheets`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      school: 'UiA',
      code: 'BE-111',
      title: 'Innføring i finansregnskap',
      language: 'nb',
      topics: ['Grunnleggende regnskap', 'Balanse og resultat', 'Avskrivninger'],
      markdown: '# BE-111 — Innføring i finansregnskap\n\n## Emneoversikt\n\n| # | Tema | Begreper |\n|---|---|---|\n| 1 | Balanse | Eiendeler = Egenkapital + Gjeld |\n\n' + 'Original forklaring av bokføring og periodisering. '.repeat(6),
    }),
  }), env);
  assert.equal(adminPub.status, 200);
  const pubJson = await adminPub.json();
  assert.equal(pubJson.sheet.courseKey, 'UIA-BE111');
  assert.equal(pubJson.sheet.status, 'verified');

  const dedupGen = await worker.fetch(new Request(`${WORKER_URL}/reference-sheets/generate`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ school: 'UiA', code: 'BE-111', title: 'Innføring i finansregnskap', attestedOriginal: true }),
  }), env);
  assert.equal(dedupGen.status, 200);
  const dedupJson = await dedupGen.json();
  assert.equal(dedupJson.deduplicated, true);
  assert.equal(dedupJson.sheet.courseKey, 'UIA-BE111');

  // 6. Opt-in original study set contribution -> dedup -> admin approve -> public GET /contributions/approved
  const studyPayload = {
    kind: 'study_set',
    school: 'UiA',
    code: 'BE-111',
    courseTitle: 'Innføring i finansregnskap',
    title: 'BE-111 Bokføring Drill',
    language: 'nb',
    attestedOriginal: true,
    questions: [
      {
        title: 'Regnskapsligningen',
        kind: 'mcq',
        topic: 'Balanse',
        promptMarkdown: 'Hvilken sammenheng gjelder alltid i en balanse?',
        options: ['Eiendeler = Egenkapital + Gjeld', 'Inntekter = Kostnader + Gjeld', 'Eiendeler = Gjeld − Egenkapital', 'Kontanter = Resultat'],
        answerIndex: 0,
        hint: 'Tenk på finansiering av eiendeler.',
        solutionMarkdown: 'Grunnligningen er Eiendeler = Egenkapital + Gjeld, fordi alle eiendeler er finansiert enten av eiere eller kreditorer.',
      },
      {
        title: 'Lineær avskrivning',
        kind: 'calculation',
        topic: 'Avskrivninger',
        promptMarkdown: 'En maskin koster 100 000 kr, har restverdi 20 000 kr og levetid 4 år. Hva er årlig lineær avskrivning?',
        wiseflowFields: [{ id: 'dep', label: 'Årlig avskrivning', expected: 20000, points: 4, unit: 'NOK' }],
        hint: '(Anskaffelseskost − Restverdi) / Levetid.',
        solutionMarkdown: '(100 000 − 20 000) / 4 = 20 000 kr per år.',
      },
    ],
  };

  const sub1 = await worker.fetch(new Request(`${WORKER_URL}/contributions/submit`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(studyPayload),
  }), env);
  assert.equal(sub1.status, 200);
  const sub1Json = await sub1.json();
  assert.equal(sub1Json.deduplicated, false);
  assert.equal(sub1Json.status, 'pending');

  // Re-submitting identical study set deduplicates cleanly
  const sub2 = await worker.fetch(new Request(`${WORKER_URL}/contributions/submit`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(studyPayload),
  }), env);
  assert.equal(sub2.status, 200);
  const sub2Json = await sub2.json();
  assert.equal(sub2Json.deduplicated, true);
  assert.equal(sub2Json.id, sub1Json.id);

  // Admin approves -> appears on /contributions/approved
  const approveRes = await worker.fetch(new Request(`${WORKER_URL}/admin/contributions`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: sub1Json.id, action: 'approve' }),
  }), env);
  assert.equal(approveRes.status, 200);

  const approvedList = await (await worker.fetch(new Request(`${WORKER_URL}/contributions/approved`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env)).json();
  assert.equal(approvedList.sets.length, 1);
  assert.equal(approvedList.sets[0].courseKey, 'UIA-BE111');
  assert.equal(approvedList.sets[0].questionCount, 2);
});

test('Canvas Sync Diff & Locked Upcoming Radar: tracks newly published items, timestamps, locked modules & sanitizes item URLs', async () => {
  const userToken = 'soc1_' + 'e'.repeat(64);
  const userHash = await sha256Hex(userToken);
  const backups = new Map();
  const commCourses = new Map();

  const db = makeMockDb({
    async first(sql, bound) {
      if (sql.includes('WHERE token_hash = ?') || sql.includes('token_hash = ?')) {
        if (bound[0] === userHash) return { id: 'p-canvas-diff', nickname: 'SyncTester', token_hash: userHash, primary_token_hash: userHash, school: 'BI Oslo', canvas_origin: 'https://canvas.bi.no' };
        return null;
      }
      if (sql.includes('FROM study_backups WHERE profile_id = ?')) {
        return backups.get(bound[0]) || null;
      }
      if (sql.includes('FROM community_courses WHERE course_key = ?')) {
        return commCourses.get(bound[0]) || null;
      }
      return null;
    },
    async run(sql, bound) {
      if (sql.includes('INSERT INTO study_backups')) {
        backups.set(bound[0], { payload: bound[1], updated_at: bound[2], record_count: 0, attempt_count: 0, session_count: 0 });
        return { meta: { changes: 1 } };
      }
      if (sql.includes('UPDATE study_backups SET payload = ?')) {
        const cur = backups.get(bound[2]) || { record_count: 0, attempt_count: 0, session_count: 0 };
        backups.set(bound[2], { ...cur, payload: bound[0], updated_at: bound[1] });
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 1 } };
    },
  });
  const env = makeEnv({ DB: db });

  // Sync #1: baseline course + 1 assignment + 1 locked upcoming module
  const sync1 = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'canvas',
      sharePublic: false,
      canvasOrigin: 'https://canvas.bi.no',
      capturedAt: '2026-12-01T10:00:00.000Z',
      courses: [{
        id: '2527',
        code: 'EXC 3430',
        name: 'EXC 3430 Accounting',
        url: 'https://canvas.bi.no/courses/2527',
        topics: ['Week 1'],
        assignments: [{
          id: '101', name: 'Assignment 1', dueAt: '2026-12-10T23:59:00Z',
          createdAt: '2026-11-20T09:00:00Z', updatedAt: '2026-11-20T09:00:00Z',
        }],
        recentFeed: [{
          kind: 'file', id: '501', title: 'Lecture_1.pdf',
          publishedAt: '2026-11-20T08:00:00Z', updatedAt: '2026-11-20T08:00:00Z',
          url: 'https://evil.example/phish',
        }],
        lockedItems: [{
          kind: 'module', id: '901', title: 'Exam Solutions',
          unlockAt: '2026-12-05T08:00:00Z', itemsCount: 4,
          url: 'https://canvas.bi.no/courses/2527/modules',
        }],
      }],
    }),
  }), env);
  assert.equal(sync1.status, 200);
  const s1Json = await sync1.json();
  assert.equal(s1Json.newCount, 0);
  assert.equal(s1Json.lockedCount, 1);

  // Verify untrusted feed URL was sanitized back to trusted canvas origin
  const saved1 = JSON.parse(backups.get('p-canvas-diff').payload);
  assert.equal(saved1.canvasSnapshot.courses[0].recentFeed[0].url, 'https://canvas.bi.no/courses/2527/files');

  // Sync #2: professor publishes a new announcement + new file + new locked exam assignment
  const sync2 = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: 'canvas',
      sharePublic: false,
      canvasOrigin: 'https://canvas.bi.no',
      capturedAt: '2026-12-01T14:00:00.000Z',
      courses: [{
        id: '2527',
        code: 'EXC 3430',
        name: 'EXC 3430 Accounting',
        url: 'https://canvas.bi.no/courses/2527',
        topics: ['Week 1', 'Week 2: Balance Sheet'],
        assignments: [
          {
            id: '101', name: 'Assignment 1', dueAt: '2026-12-10T23:59:00Z',
            createdAt: '2026-11-20T09:00:00Z', updatedAt: '2026-11-20T09:00:00Z',
          },
          {
            id: '102', name: 'Mock Exam', dueAt: '2026-12-12T12:00:00Z',
            createdAt: '2026-12-01T12:00:00Z', updatedAt: '2026-12-01T12:00:00Z',
            unlockAt: '2026-12-08T08:00:00Z', locked: true,
          },
        ],
        recentFeed: [
          {
            kind: 'file', id: '501', title: 'Lecture_1.pdf',
            publishedAt: '2026-11-20T08:00:00Z', updatedAt: '2026-11-20T08:00:00Z',
            url: 'https://canvas.bi.no/courses/2527/files/501',
          },
          {
            kind: 'announcement', id: '601', title: 'Exam tips posted!',
            publishedAt: '2026-12-01T13:30:00Z', updatedAt: '2026-12-01T13:30:00Z',
            url: 'https://canvas.bi.no/courses/2527/discussion_topics/601',
          },
        ],
        lockedItems: [
          {
            kind: 'module', id: '901', title: 'Exam Solutions',
            unlockAt: '2026-12-05T08:00:00Z', itemsCount: 4,
            url: 'https://canvas.bi.no/courses/2527/modules',
          },
        ],
      }],
    }),
  }), env);
  assert.equal(sync2.status, 200);
  const s2Json = await sync2.json();
  assert.equal(s2Json.newCount, 3); // new topic + new assignment + new announcement
  assert.equal(s2Json.lockedCount, 1);
  const saved2 = JSON.parse(backups.get('p-canvas-diff').payload);
  assert.equal(saved2.canvasSnapshot.lastSyncDiff.newCount, 3);
  assert.equal(saved2.canvasSnapshot.lastSyncDiff.items[0].title, 'Week 2: Balance Sheet');
  assert.ok(saved2.canvasSnapshot.lastSyncDiff.items.some((i) => i.kind === 'announcement' && i.publishedAt === '2026-12-01T13:30:00.000Z'));
});

test('Anonymous Exam Grade Reports (/grades/report, /grades/course, /grades/summary): unlinkable HMAC dedupe & k-anonymity shield', async () => {
  const reports = new Map();
  const db = makeMockDb({
    all: async (sql, bound) => {
      if (sql.includes('FROM course_grade_reports') && sql.includes('GROUP BY term, grade')) {
        const [inst, code] = bound;
        const grouped = new Map();
        for (const r of reports.values()) {
          if (r.inst !== inst || r.course_code !== code) continue;
          const k = `${r.term}:${r.grade}`;
          const cur = grouped.get(k) || { term: r.term, grade: r.grade, cnt: 0, scoreSum: 0, scoreCnt: 0 };
          cur.cnt += 1;
          if (r.score_pct !== null) {
            cur.scoreSum += r.score_pct;
            cur.scoreCnt += 1;
          }
          grouped.set(k, cur);
        }
        return {
          results: [...grouped.values()].map((g) => ({
            term: g.term,
            grade: g.grade,
            cnt: g.cnt,
            avg_score: g.scoreCnt > 0 ? g.scoreSum / g.scoreCnt : null,
          })),
        };
      }
      if (sql.includes('FROM course_grade_reports') && sql.includes('GROUP BY inst, course_code')) {
        const byCourse = new Map();
        for (const r of reports.values()) {
          const k = `${r.inst}:${r.course_code}`;
          const cur = byCourse.get(k) || { inst: r.inst, courseCode: r.course_code, totalReports: 0, diffSum: 0, diffN: 0, workSum: 0, workN: 0, relSum: 0, relN: 0 };
          cur.totalReports += 1;
          if (r.difficulty !== null) { cur.diffSum += r.difficulty; cur.diffN += 1; }
          if (r.workload !== null) { cur.workSum += r.workload; cur.workN += 1; }
          if (r.relevance !== null) { cur.relSum += r.relevance; cur.relN += 1; }
          byCourse.set(k, cur);
        }
        return {
          results: [...byCourse.values()].map((c) => ({
            inst: c.inst,
            courseCode: c.courseCode,
            totalReports: c.totalReports,
            diffN: c.diffN,
            avgDiff: c.diffN ? c.diffSum / c.diffN : null,
            workN: c.workN,
            avgWork: c.workN ? c.workSum / c.workN : null,
            relN: c.relN,
            avgRel: c.relN ? c.relSum / c.relN : null,
          })),
        };
      }
      return { results: [] };
    },
    first: async (sql, bound) => {
      if (sql.includes('FROM course_grade_reports') && sql.includes('AVG(difficulty)')) {
        const [inst, code] = bound;
        let total = 0; let diffSum = 0; let diffN = 0; let workSum = 0; let workN = 0; let relSum = 0; let relN = 0;
        for (const r of reports.values()) {
          if (r.inst !== inst || r.course_code !== code) continue;
          total += 1;
          if (r.difficulty !== null) { diffSum += r.difficulty; diffN += 1; }
          if (r.workload !== null) { workSum += r.workload; workN += 1; }
          if (r.relevance !== null) { relSum += r.relevance; relN += 1; }
        }
        return {
          total_reports: total,
          diff_n: diffN,
          avg_diff: diffN ? diffSum / diffN : null,
          work_n: workN,
          avg_work: workN ? workSum / workN : null,
          rel_n: relN,
          avg_rel: relN ? relSum / relN : null,
        };
      }
      return null;
    },
    run: async (sql, bound) => {
      if (sql.includes('INSERT INTO course_grade_reports')) {
        const [dedupe_hash, inst, course_code, term, grade, score_pct, difficulty, workload, relevance, studyos_bucket, updated_at] = bound;
        const prev = reports.get(dedupe_hash);
        reports.set(dedupe_hash, {
          dedupe_hash, inst, course_code, term, grade, score_pct,
          difficulty: difficulty ?? prev?.difficulty ?? null,
          workload: workload ?? prev?.workload ?? null,
          relevance: relevance ?? prev?.relevance ?? null,
          studyos_bucket: Math.max(prev?.studyos_bucket || 0, studyos_bucket),
          updated_at,
        });
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 1 } };
    },
  });

  const env = makeEnv({ DB: db, GRADE_PEPPER: 'secret-test-pepper-xyz' });

  // Validation guard: invalid grade / missing seed rejected with 400
  const badRes = await worker.fetch(new Request(`${WORKER_URL}/grades/report`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ inst: '8241', courseCode: 'EXC3430', term: '2026-H', grade: 'Z', clientSeed: 'seed-alpha-1234567890' }),
  }), env);
  assert.equal(badRes.status, 400);

  // Submit 4 anonymous grades (below k=5 threshold -> distribution stays locked, ratings unlock at 3!)
  const seeds = ['seed-student-000001', 'seed-student-000002', 'seed-student-000003', 'seed-student-000004', 'seed-student-000005'];
  const grades = ['A', 'B', 'B', 'C', 'F'];
  for (let i = 0; i < 4; i++) {
    const r = await worker.fetch(new Request(`${WORKER_URL}/grades/report`, {
      method: 'POST',
      headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inst: '8241',
        courseCode: 'EXC 3430',
        term: '2026-H',
        grade: grades[i],
        scorePct: 80 - i * 8,
        difficulty: 4,
        workload: 4,
        relevance: 5,
        studyosQuestions: 65,
        clientSeed: seeds[i],
      }),
    }), env);
    assert.equal(r.status, 201);
  }

  // Re-submitting same student seed updates grade in place without creating a 5th row (no ballot stuffing)
  const editRes = await worker.fetch(new Request(`${WORKER_URL}/grades/report`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      inst: '8241',
      courseCode: 'EXC3430',
      term: '2026-H',
      grade: 'A',
      scorePct: 92,
      clientSeed: seeds[1],
    }),
  }), env);
  assert.equal(editRes.status, 201);
  assert.equal(reports.size, 4);

  // Verify stored dedupe_hash never contains raw seed text (cryptographically unlinkable)
  for (const key of reports.keys()) {
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.ok(!key.includes('seed-student'));
  }

  // At 4 reports: grade distribution MUST be privacy-locked (k < 5), ratings unlocked (k >= 3)
  const lockedRes = await worker.fetch(new Request(`${WORKER_URL}/grades/course?inst=8241&code=EXC3430`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(lockedRes.status, 200);
  const lockedBody = await lockedRes.json();
  assert.equal(lockedBody.totalReports, 4);
  assert.equal(lockedBody.terms[0].unlocked, false);
  assert.equal(lockedBody.terms[0].needed, 1);
  assert.equal(lockedBody.terms[0].dist, undefined);
  assert.equal(lockedBody.ratings.unlocked, true);
  assert.equal(lockedBody.ratings.difficulty, 4);

  // 5th distinct student unlocks the live cohort distribution!
  const fifthRes = await worker.fetch(new Request(`${WORKER_URL}/grades/report`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      inst: '8241',
      courseCode: 'EXC3430',
      term: '2026-H',
      grade: 'F',
      scorePct: 30,
      difficulty: 5,
      workload: 4,
      relevance: 4,
      clientSeed: seeds[4],
    }),
  }), env);
  assert.equal(fifthRes.status, 201);
  const fifthBody = await fifthRes.json();
  assert.equal(fifthBody.stats.terms[0].unlocked, true);
  assert.equal(fifthBody.stats.terms[0].total, 5);
  assert.equal(fifthBody.stats.terms[0].dist.A, 2);
  assert.equal(fifthBody.stats.terms[0].dist.B, 1);
  assert.equal(fifthBody.stats.terms[0].dist.C, 1);
  assert.equal(fifthBody.stats.terms[0].dist.F, 1);
  assert.equal(fifthBody.stats.terms[0].failPct, 20);

  // GET /grades/summary aggregates course ratings cleanly
  const sumRes = await worker.fetch(new Request(`${WORKER_URL}/grades/summary`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(sumRes.status, 200);
  const sumBody = await sumRes.json();
  assert.equal(sumBody.courses['8241:EXC3430'].totalReports, 5);
  assert.equal(sumBody.courses['8241:EXC3430'].difficulty, 4.2);
});

// ---------------------------------------------------------------------------
// Multi-Year Cohort Semantic Topic Diff (BBA 2026 -> BBA 2027)
// ---------------------------------------------------------------------------
test('normalizeTopicFingerprint collapses week/year/file noise while preserving Norwegian letters and distinct topics', () => {
  assert.equal(normalizeTopicFingerprint('Week 1: Balance Sheet (2026)'), 'balance sheet');
  assert.equal(normalizeTopicFingerprint('Module 1 - Balance Sheet 2027.pdf'), 'balance sheet');
  assert.equal(normalizeTopicFingerprint('1. Balance Sheet slides'), 'balance sheet');
  assert.equal(normalizeTopicFingerprint('Lecture_1_Balance_Sheet_2026.pdf'), 'balance sheet');
  assert.equal(normalizeTopicFingerprint({ name: 'Forelesning 1: Balance Sheet (H26)' }), 'balance sheet');
  assert.equal(normalizeTopicFingerprint('1.2 Supply and Demand'), 'supply and demand');

  // Real academic words starting with prefix keywords (part/kap/lab/class/del) are NEVER mangled
  assert.equal(normalizeTopicFingerprint('Partial Derivatives'), 'partial derivatives');
  assert.equal(normalizeTopicFingerprint('Kapitalverdimodellen (CAPM)'), 'kapitalverdimodellen capm');
  assert.equal(normalizeTopicFingerprint('Labor Market Equilibrium'), 'labor market equilibrium');
  assert.equal(normalizeTopicFingerprint('Classical Economics'), 'classical economics');
  assert.equal(normalizeTopicFingerprint('Deling av overskudd'), 'deling av overskudd');

  // Norwegian characters (æ, ø, å) are preserved across cohort year/week renames
  const fpNo2026 = normalizeTopicFingerprint('Uke 3: Årsregnskap, særskilt skatt og nøkkeltall (2026)');
  const fpNo2027 = normalizeTopicFingerprint('Modul 3 - Årsregnskap, særskilt skatt og nøkkeltall 2027.pptx');
  assert.equal(fpNo2026, 'årsregnskap særskilt skatt og nøkkeltall');
  assert.equal(fpNo2027, fpNo2026);
  assert.ok(fpNo2026.includes('æ') && fpNo2026.includes('ø') && fpNo2026.includes('å'));

  // Distinct topics stay distinct
  const distinct = new Set([
    normalizeTopicFingerprint('Week 1: Balance Sheet (2026)'),
    normalizeTopicFingerprint('Week 2: Income Statement (2026)'),
    normalizeTopicFingerprint('Week 3: Cash Flow Analysis (2026)'),
    normalizeTopicFingerprint('AI Governance'),
    normalizeTopicFingerprint('IFRS 18 Presentation'),
  ]);
  assert.equal(distinct.size, 5);

  // Empty / non-string inputs fail safe
  assert.equal(normalizeTopicFingerprint(''), '');
  assert.equal(normalizeTopicFingerprint(null), '');
});

test('mergeTopicsWithDiff upgrades filename labels, ignores 2026->2027 rename noise, and detects >=20% syllabus additions', () => {
  // Filename-like label upgrades cleanly to a human label without duplication
  const upgraded = mergeTopicsWithDiff(
    ['Lecture_1_Balance_Sheet_2026.pdf'],
    ['Week 1: Balance Sheet (2027)']
  );
  assert.deepEqual(upgraded.topics, ['Week 1: Balance Sheet (2027)']);
  assert.deepEqual(upgraded.addedTopics, []);
  assert.equal(upgraded.deltaPct, 0);

  // Clean existing label is never downgraded by a filename-like incoming label
  const preserved = mergeTopicsWithDiff(
    ['Balance Sheet'],
    ['Lecture_1_Balance_Sheet_2027.pdf']
  );
  assert.deepEqual(preserved.topics, ['Balance Sheet']);
  assert.deepEqual(preserved.addedTopics, []);
  assert.equal(preserved.deltaPct, 0);

  // Pure 2026 -> 2027 week/module/year renames produce zero diff
  const cohort2026Json = JSON.stringify([
    'Week 1: Balance Sheet (2026)',
    'Week 2: Income Statement 2026',
    'Week 3: Cash Flow Analysis (H26)',
    'Week 4: Financial Ratios slides',
  ]);
  const cohort2027RenamedOnly = [
    'Module 1 - Balance Sheet 2027.pdf',
    'Module 2 - Income Statement (2027)',
    'Lecture 3: Cash Flow Analysis Vår 27',
    '4. Financial Ratios handout',
  ];
  const renameOnlyDiff = mergeTopicsWithDiff(cohort2026Json, cohort2027RenamedOnly);
  assert.deepEqual(renameOnlyDiff.addedTopics, []);
  assert.equal(renameOnlyDiff.deltaPct, 0);
  assert.equal(renameOnlyDiff.topics.length, 4);

  // Genuinely new 2027 topics trigger addedTopics + deltaPct >= 0.20 (and deduplicate noisy duplicates)
  const cohort2027WithNew = [
    ...cohort2027RenamedOnly,
    'AI Governance',
    'IFRS 18 Presentation',
    'Week 8: AI Governance (2027) slides',
  ];
  const expandedDiff = mergeTopicsWithDiff(cohort2026Json, cohort2027WithNew);
  assert.deepEqual(expandedDiff.addedTopics, ['AI Governance', 'IFRS 18 Presentation']);
  assert.ok(expandedDiff.deltaPct >= 0.20, `Expected deltaPct >= 0.20, got ${expandedDiff.deltaPct}`);
  assert.equal(expandedDiff.deltaPct, 0.5);
  assert.equal(expandedDiff.topics.length, 6);
});

// ---------------------------------------------------------------------------
// BI Portal Sync (source: 'portal') & Strict URL Sanitization
// ---------------------------------------------------------------------------
test('cleanBiPortalUrl allows HTTPS BI domains and rejects unsafe schemes, credentials, and spoofed hosts', () => {
  // Allowed BI origins
  assert.equal(
    cleanBiPortalUrl('https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/'),
    'https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/'
  );
  assert.equal(
    cleanBiPortalUrl('https://canvas.bi.no/courses/2527'),
    'https://canvas.bi.no/courses/2527'
  );
  assert.equal(
    cleanBiPortalUrl('https://www.bi.no/studier/bachelor/'),
    'https://www.bi.no/studier/bachelor/'
  );
  assert.equal(
    cleanBiPortalUrl('https://bi.no/om-bi/'),
    'https://bi.no/om-bi/'
  );

  // Rejected unsafe or spoofed URLs
  const malicious = [
    'javascript:alert(1)',
    'http://portal.bi.no/eksamen/tidligere-eksamensoppgaver/',
    'https://evil.example/portal.bi.no',
    'https://evil-bi.no/portal',
    'https://user:pass@portal.bi.no/eksamen/',
    'https://admin@canvas.bi.no/courses/1',
    'data:text/html,<script>alert(1)</script>',
    '',
    null,
  ];
  for (const bad of malicious) {
    assert.equal(cleanBiPortalUrl(bad), 'https://portal.bi.no/', `Default fallback expected for ${String(bad)}`);
    assert.equal(cleanBiPortalUrl(bad, ''), '', `Empty fallback expected for ${String(bad)}`);
  }
});

test('cleanPortalSnapshot strips evil pastExamLinks and merges Home <-> Past-Exams syncs cleanly', () => {
  // Invalid timestamps or empty snapshots return null
  assert.equal(cleanPortalSnapshot({ syncedAt: 'not-a-date', courses: [{ code: 'EXC3430', name: 'Accounting' }] }), null);
  assert.equal(cleanPortalSnapshot({ syncedAt: '2026-12-01T10:00:00Z', courses: [], events: [], deadlines: [], pastExamLinks: [] }), null);

  // Home sync with events, deadlines, courses + malicious URLs mixed into pastExamLinks
  const homeSnap = cleanPortalSnapshot({
    syncedAt: '2026-12-01T10:00:00Z',
    school: 'BI Oslo',
    portalOrigin: 'https://evil.example/portal.bi.no',
    courses: [
      { code: 'EXC 3430', name: 'EXC 3430 Finansregnskap - Oslo', canvasId: '2527' },
    ],
    deadlines: [
      { title: 'Exam Registration Deadline', dateText: '2026-12-15', url: 'javascript:alert(1)' },
    ],
    events: [
      { title: 'EXC 3430 Lecture', dateText: '2026-12-02 10:00', location: 'A2-040', url: 'https://portal.bi.no/timeplan/' },
      { title: 'Career Fair', dateText: '2026-12-03 12:00', location: 'Atrium', url: 'https://evil.example/portal.bi.no' },
    ],
    pastExamLinks: [
      { courseCode: 'EXC 3430', label: 'EXC 3430 Fall 2025 Exam', year: '2025', semester: 'Fall', kind: 'exam', url: 'https://portal.bi.no/files/exc3430-2025.pdf' },
      { courseCode: 'EXC 3430', label: 'XSS payload', url: 'javascript:alert(1)' },
      { courseCode: 'EXC 3430', label: 'HTTP downgrade', url: 'http://portal.bi.no/files/exc3430.pdf' },
      { courseCode: 'EXC 3430', label: 'Evil domain', url: 'https://evil.example/portal.bi.no/exam.pdf' },
      { courseCode: 'EXC 3430', label: 'Cred injection', url: 'https://user:pass@portal.bi.no/files/exc3430.pdf' },
      { courseCode: 'EXC 3430', label: 'Bare portal root', url: 'https://portal.bi.no/' },
    ],
  });

  assert.ok(homeSnap);
  assert.equal(homeSnap.portalOrigin, 'https://portal.bi.no/');
  assert.equal(homeSnap.courses.length, 1);
  assert.equal(homeSnap.courses[0].code, 'EXC3430');
  assert.equal(homeSnap.courses[0].canvasUrl, 'https://canvas.bi.no/courses/2527');
  assert.equal(homeSnap.deadlines.length, 1);
  assert.equal(homeSnap.deadlines[0].url, 'https://portal.bi.no/');
  assert.equal(homeSnap.events.length, 2);
  assert.equal(homeSnap.events[0].url, 'https://portal.bi.no/timeplan/');
  assert.equal(homeSnap.events[1].url, 'https://portal.bi.no/');
  assert.equal(homeSnap.pastExamLinks.length, 1);
  assert.equal(homeSnap.pastExamLinks[0].url, 'https://portal.bi.no/files/exc3430-2025.pdf');

  // Follow-up sync from /eksamen/tidligere-eksamensoppgaver/ with courses lacking canvasId/canvasUrl preserves Home canvasId/canvasUrl + events/deadlines
  const afterExamPageSnap = cleanPortalSnapshot({
    syncedAt: '2026-12-01T10:15:00Z',
    courses: [
      { code: 'EXC 3430', name: 'Finansregnskap' },
      { code: 'EBA 1182', name: 'Mathematics for Data Science' },
    ],
    deadlines: [],
    events: [],
    pastExamLinks: [
      { courseCode: 'EXC3430', label: 'EXC 3430 Fall 2025 Exam', year: '2025', kind: 'exam', url: 'https://portal.bi.no/eksamen/exc3430-2025.pdf' },
      { courseCode: 'EXC3430', label: 'EXC 3430 Fall 2025 Grading Guide', year: '2025', kind: 'guide', url: 'https://www.bi.no/eksamen/exc3430-2025-sensorveiledning.pdf' },
      { courseCode: 'EXC3430', label: 'Phishing Link', url: 'https://evil.example/portal.bi.no/guide.pdf' },
    ],
  }, homeSnap);

  assert.ok(afterExamPageSnap);
  assert.equal(afterExamPageSnap.courses.length, 2);
  assert.equal(afterExamPageSnap.courses[0].canvasId, '2527');
  assert.equal(afterExamPageSnap.courses[0].canvasUrl, 'https://canvas.bi.no/courses/2527');
  assert.equal(afterExamPageSnap.courses[1].code, 'EBA1182');
  assert.equal(afterExamPageSnap.deadlines.length, 1);
  assert.equal(afterExamPageSnap.deadlines[0].title, 'Exam Registration Deadline');
  assert.equal(afterExamPageSnap.events.length, 2);
  assert.equal(afterExamPageSnap.events[0].title, 'EXC 3430 Lecture');
  assert.equal(afterExamPageSnap.pastExamLinks.length, 2);
  assert.equal(afterExamPageSnap.pastExamLinks[1].kind, 'guide');

  // Vice versa: follow-up Home sync with refreshed events/deadlines and empty pastExamLinks preserves pastExamLinks
  const afterHomeRefreshSnap = cleanPortalSnapshot({
    syncedAt: '2026-12-01T11:00:00Z',
    courses: [{ code: 'EXC 3430', name: 'Finansregnskap', canvasId: '2527' }],
    deadlines: [{ title: 'Term Paper Upload', dateText: '2026-12-18', url: 'https://portal.bi.no/innlevering' }],
    events: [{ title: 'Exam Prep Seminar', dateText: '2026-12-04 14:00', location: 'C1-020', url: 'https://portal.bi.no/events/99' }],
    pastExamLinks: [],
  }, afterExamPageSnap);

  assert.ok(afterHomeRefreshSnap);
  assert.equal(afterHomeRefreshSnap.deadlines[0].title, 'Term Paper Upload');
  assert.equal(afterHomeRefreshSnap.events[0].title, 'Exam Prep Seminar');
  assert.equal(afterHomeRefreshSnap.pastExamLinks.length, 2);
  assert.equal(afterHomeRefreshSnap.pastExamLinks[0].url, 'https://portal.bi.no/eksamen/exc3430-2025.pdf');
});

test('POST /courses/sync (source: portal) stores portalSnapshot privately, hides personal items from public catalog, and returns counts', async () => {
  const backups = new Map();
  const commCourses = new Map();
  const publicWriteStatements = [];

  const env = await makeAuthedEnv({
    extraDb: {
      async first(sql, bound) {
        if (sql.includes('FROM study_backups WHERE profile_id = ?')) {
          return backups.get(bound[0]) || null;
        }
        if (sql.includes('FROM community_courses WHERE course_key = ?')) {
          return commCourses.get(bound[0]) || null;
        }
        return null;
      },
      async all(sql) {
        if (sql.includes('FROM community_courses') && sql.includes("WHERE status = 'approved'")) {
          return {
            results: [...commCourses.values()].map((c) => ({
              id: c.course_key,
              code: c.code,
              title: c.title,
              canvasId: c.canvas_id,
              canvasOrigin: c.canvas_origin,
              school: c.school,
              edCourseId: c.ed_course_id,
              edHost: c.ed_host,
              topicsJson: c.topics_json,
              contributorCount: c.contributor_count,
              syncCount: c.sync_count,
              verified: c.verified,
              lastSeenAt: c.last_seen_at,
            })),
          };
        }
        return { results: [] };
      },
      async run(sql, bound) {
        if (sql.includes('INSERT INTO study_backups')) {
          backups.set(bound[0], { payload: bound[1], updated_at: bound[2], record_count: 0, attempt_count: 0, session_count: 0 });
          return { meta: { changes: 1 } };
        }
        if (sql.includes('UPDATE study_backups SET payload = ?')) {
          const cur = backups.get(bound[2]) || { record_count: 0, attempt_count: 0, session_count: 0 };
          backups.set(bound[2], { ...cur, payload: bound[0], updated_at: bound[1] });
          return { meta: { changes: 1 } };
        }
        if (sql.includes('INSERT INTO community_courses')) {
          publicWriteStatements.push({ sql, bound });
          const [course_key, code, title, canvas_id, canvas_origin, school, last_seen_at, topics_json, ed_course_id, ed_host] = bound;
          commCourses.set(course_key, {
            course_key, code, title, canvas_id, canvas_origin, school, status: 'approved',
            last_seen_at, topics_json, ed_course_id, ed_host, contributor_count: 1, sync_count: 1, verified: 0,
          });
          return { meta: { changes: 1 } };
        }
        if (sql.includes('UPDATE community_courses SET')) {
          publicWriteStatements.push({ sql, bound });
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 1 } };
      },
    },
  });

  // 1) Initial BI Portal Home sync with courses, private events, private deadlines, and mixed exam links
  const res1 = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      source: 'portal',
      sharePublic: true,
      school: 'BI Oslo',
      portalOrigin: 'https://portal.bi.no/',
      capturedAt: '2026-12-01T12:00:00Z',
      courses: [
        { code: 'EXC 3430', name: 'EXC 3430 Financial Accounting', canvasId: '2527' },
        { code: 'EBA 3400', name: 'EBA 3400 Business Mathematics', canvasId: '2611' },
      ],
      events: [
        { title: 'PRIVATE_EVENT_EXAM_ROOM_A2', dateText: '2026-12-10 09:00', location: 'Room A2-040', url: 'https://portal.bi.no/timeplan' },
        { title: 'PRIVATE_ADVISOR_MEETING', dateText: '2026-12-11 13:00', location: 'Office 404', url: 'https://evil.example/portal.bi.no' },
      ],
      deadlines: [
        { title: 'PRIVATE_DEADLINE_TUITION_FEE', dateText: '2026-12-15', url: 'https://portal.bi.no/faktura' },
      ],
      pastExamLinks: [
        { courseCode: 'EXC3430', label: 'EXC 3430 Autumn 2025 Exam', year: '2025', kind: 'exam', url: 'https://portal.bi.no/eksamen/exc3430-h25.pdf' },
        { courseCode: 'EXC3430', label: 'Blocked Evil Link', url: 'https://evil.example/portal.bi.no/steal.pdf' },
      ],
    }),
  }), env);

  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.ok, true);
  assert.equal(body1.source, 'portal');
  assert.equal(body1.syncedCourses, 2);
  assert.equal(body1.eventCount, 2);
  assert.equal(body1.deadlineCount, 1);
  assert.equal(body1.examLinkCount, 1);

  // Verify private storage in study_backups
  const stored1 = JSON.parse(backups.get(VALID_PROFILE_ID).payload);
  assert.ok(stored1.portalSnapshot);
  assert.equal(stored1.portalSnapshot.courses.length, 2);
  assert.equal(stored1.portalSnapshot.events.length, 2);
  assert.equal(stored1.portalSnapshot.events[1].url, 'https://portal.bi.no/');
  assert.equal(stored1.portalSnapshot.deadlines.length, 1);
  assert.equal(stored1.portalSnapshot.pastExamLinks.length, 1);
  assert.equal(stored1.portalSnapshot.pastExamLinks[0].url, 'https://portal.bi.no/eksamen/exc3430-h25.pdf');

  // Verify NO private events/deadlines/evil URLs were written to public community_courses or exposed by GET /courses,
  // while allowlisted official academic exam archive links ARE collaboratively shared when sharePublic is true.
  const serializedPublicWrites = JSON.stringify(publicWriteStatements);
  assert.ok(!serializedPublicWrites.includes('PRIVATE_EVENT_EXAM_ROOM_A2'));
  assert.ok(!serializedPublicWrites.includes('PRIVATE_ADVISOR_MEETING'));
  assert.ok(!serializedPublicWrites.includes('PRIVATE_DEADLINE_TUITION_FEE'));
  assert.ok(!serializedPublicWrites.includes('evil.example'));
  assert.ok(serializedPublicWrites.includes('https://portal.bi.no/eksamen/exc3430-h25.pdf'));

  const publicRes = await worker.fetch(new Request(`${WORKER_URL}/courses`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(publicRes.status, 200);
  const publicBody = await publicRes.json();
  assert.equal(publicBody.courses.length, 2);
  const publicSerialized = JSON.stringify(publicBody);
  assert.ok(!publicSerialized.includes('PRIVATE_EVENT_EXAM_ROOM_A2'));
  assert.ok(!publicSerialized.includes('PRIVATE_ADVISOR_MEETING'));
  assert.ok(!publicSerialized.includes('PRIVATE_DEADLINE_TUITION_FEE'));
  assert.ok(!publicSerialized.includes('evil.example'));
  assert.equal(publicBody.courses[0].events, undefined);
  assert.equal(publicBody.courses[0].deadlines, undefined);
  assert.equal(publicBody.courses[0].pastExamLinks, undefined);

  // 2) Follow-up sync from /eksamen/tidligere-eksamensoppgaver/ preserves Home events & deadlines
  const res2 = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      source: 'portal',
      capturedAt: '2026-12-01T12:10:00Z',
      courses: [],
      events: [],
      deadlines: [],
      pastExamLinks: [
        { courseCode: 'EXC3430', label: 'EXC 3430 Autumn 2025 Exam', year: '2025', kind: 'exam', url: 'https://portal.bi.no/eksamen/exc3430-h25.pdf' },
        { courseCode: 'EBA3400', label: 'EBA 3400 Spring 2025 Guide', year: '2025', kind: 'guide', url: 'https://www.bi.no/eksamen/eba3400-v25-guide.pdf' },
      ],
    }),
  }), env);

  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assert.equal(body2.syncedCourses, 2);
  assert.equal(body2.eventCount, 2);
  assert.equal(body2.deadlineCount, 1);
  assert.equal(body2.examLinkCount, 2);
});

test('POST /sync preserves sanitized portalSnapshot in study_backups and returns it via GET /sync', async () => {
  let savedRow = null;
  const env = await makeAuthedEnv({
    extraDb: {
      async first(sql) {
        if (sql.includes("json_extract(payload, '$.screenHistory')")) {
          return { sh: null, er: null, tb: null };
        }
        if (sql.includes('FROM study_backups WHERE profile_id = ?')) {
          return savedRow;
        }
        return null;
      },
      async run(sql, bound) {
        if (sql.includes('INSERT INTO study_backups')) {
          savedRow = {
            payload: bound[1],
            updated_at: bound[2],
            record_count: bound[3],
            attempt_count: bound[4],
            session_count: bound[5],
          };
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 1 } };
      },
    },
  });

  const postRes = await worker.fetch(new Request(`${WORKER_URL}/sync`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      records: { 'EXC3430:q1': { done: true } },
      attempts: [],
      sessions: [],
      portalSnapshot: {
        syncedAt: '2026-12-01T15:00:00Z',
        school: 'BI Oslo',
        portalOrigin: 'https://portal.bi.no/',
        courses: [{ code: 'EXC 3430', name: 'Financial Accounting', canvasId: '2527' }],
        deadlines: [{ title: 'Submit Exam', dateText: '2026-12-20', url: 'https://portal.bi.no/eksamen' }],
        events: [{ title: 'Review Session', dateText: '2026-12-09 10:00', location: 'B2-010', url: 'https://portal.bi.no/timeplan' }],
        pastExamLinks: [
          { courseCode: 'EXC3430', label: 'EXC 3430 Fall 2025', year: '2025', kind: 'exam', url: 'https://portal.bi.no/eksamen/exc3430-2025.pdf' },
          { courseCode: 'EXC3430', label: 'Evil Redirect', url: 'https://evil.example/portal.bi.no/bad.pdf' },
        ],
      },
    }),
  }), env);

  assert.equal(postRes.status, 200);
  assert.ok(savedRow, 'Expected study_backups row to be saved');
  // A second device with no portal snapshot must preserve the server copy.
  const second = await worker.fetch(new Request(`${WORKER_URL}/sync`, {
    method: 'POST', headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${VALID_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ records: {} }),
  }), env);
  assert.equal(second.status, 200);
  const stored = JSON.parse(savedRow.payload);
  assert.ok(stored.portalSnapshot);
  assert.equal(stored.portalSnapshot.syncedAt, '2026-12-01T15:00:00.000Z');
  assert.equal(stored.portalSnapshot.courses.length, 1);
  assert.equal(stored.portalSnapshot.deadlines.length, 1);
  assert.equal(stored.portalSnapshot.events.length, 1);
  assert.equal(stored.portalSnapshot.pastExamLinks.length, 1);
  assert.equal(stored.portalSnapshot.pastExamLinks[0].url, 'https://portal.bi.no/eksamen/exc3430-2025.pdf');

  // GET /sync round-trips the sanitized portalSnapshot cleanly
  const getRes = await worker.fetch(new Request(`${WORKER_URL}/sync`, {
    method: 'GET',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
    },
  }), env);
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json();
  assert.equal(getBody.hasBackup, true);
  assert.deepEqual(getBody.data.portalSnapshot, stored.portalSnapshot);
});

// ---------------------------------------------------------------------------
// Private Cross-Device Logged Grades Sync (/sync loggedGrades)
// ---------------------------------------------------------------------------
test('POST /sync persists valid loggedGrades, rejects invalid keys/grades/terms, drops out-of-range fields, and GET /sync round-trips', async () => {
  let savedRow = null;
  const env = await makeAuthedEnv({
    extraDb: {
      async first(sql) {
        if (sql.includes("json_extract(payload, '$.loggedGrades')")) {
          const prev = savedRow ? JSON.parse(savedRow.payload) : null;
          return {
            sh: prev?.screenHistory ? JSON.stringify(prev.screenHistory) : null,
            er: prev?.examResults ? JSON.stringify(prev.examResults) : null,
            tb: prev?.telemetryByDevice ? JSON.stringify(prev.telemetryByDevice) : null,
            lg: prev?.loggedGrades ? JSON.stringify(prev.loggedGrades) : null,
          };
        }
        if (sql.includes('FROM study_backups WHERE profile_id = ?')) {
          return savedRow;
        }
        return null;
      },
      async run(sql, bound) {
        if (sql.includes('INSERT INTO study_backups')) {
          savedRow = {
            payload: bound[1],
            updated_at: bound[2],
            record_count: bound[3],
            attempt_count: bound[4],
            session_count: bound[5],
          };
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 1 } };
      },
    },
  });

  // Build raw JSON with genuine own "__proto__" property to test prototype-pollution resistance
  const loggedGradesPayload = JSON.parse(`{
    "8241:EXC3430": {
      "grade": "A",
      "term": "2026-H",
      "scorePct": 91,
      "credits": 7.5,
      "title": "Accounting",
      "school": "BI Oslo",
      "updatedAt": "2026-12-01T10:00:00.000Z"
    },
    "8241:EBA1180": {
      "grade": "pass",
      "term": "2026-v",
      "scorePct": 150,
      "credits": 0.2,
      "title": "  Mathematics  ",
      "school": "BI Oslo",
      "updatedAt": "2026-11-20T08:00:00.000Z"
    },
    "1150:TDT4110": {
      "grade": "B",
      "term": "2025-H",
      "scorePct": -5,
      "credits": 99,
      "title": "${'A'.repeat(140)}",
      "school": "${'N'.repeat(55)}",
      "updatedAt": "2026-11-10T09:00:00.000Z"
    },
    "8241:SØK3420": {
      "grade": "C",
      "term": "2026-V",
      "scorePct": 88.46,
      "credits": 7.54,
      "updatedAt": "2026-11-01T12:00:00.000Z"
    },
    "bad": { "grade": "A", "term": "2026-H", "updatedAt": "2026-12-01T10:00:00.000Z" },
    "__proto__": { "grade": "A", "term": "2026-H", "polluted": true, "updatedAt": "2026-12-01T10:00:00.000Z" },
    "constructor": { "grade": "A", "term": "2026-H", "updatedAt": "2026-12-01T10:00:00.000Z" },
    "8241:BAD KEY!": { "grade": "A", "term": "2026-H", "updatedAt": "2026-12-01T10:00:00.000Z" },
    "8241:EXC1001": { "grade": "G", "term": "2026-H", "updatedAt": "2026-12-01T10:00:00.000Z" },
    "8241:EXC1002": { "grade": "B", "term": "2019-H", "updatedAt": "2026-12-01T10:00:00.000Z" },
    "8241:EXC1003": { "grade": "B", "term": "2040-V", "updatedAt": "2026-12-01T10:00:00.000Z" }
  }`);

  const postRes = await worker.fetch(new Request(`${WORKER_URL}/sync`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      records: { 'EXC3430:q1': { done: true } },
      attempts: [],
      sessions: [],
      loggedGrades: loggedGradesPayload,
    }),
  }), env);

  assert.equal(postRes.status, 200);
  assert.equal(postRes.headers.get('Cache-Control'), 'no-store');
  assertBaseSecurityHeaders(postRes);
  assert.equal(({}).polluted, undefined);
  assert.ok(savedRow, 'Expected study_backups row to be saved');

  const stored = JSON.parse(savedRow.payload);
  assert.deepEqual(
    Object.keys(stored.loggedGrades).sort(),
    ['1150:TDT4110', '8241:EBA1180', '8241:EXC3430', '8241:SØK3420']
  );
  assert.equal(Object.prototype.hasOwnProperty.call(stored.loggedGrades, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(stored.loggedGrades, 'constructor'), false);

  // Valid record persisted verbatim
  assert.deepEqual(stored.loggedGrades['8241:EXC3430'], {
    grade: 'A',
    term: '2026-H',
    scorePct: 91,
    credits: 7.5,
    title: 'Accounting',
    school: 'BI Oslo',
    updatedAt: '2026-12-01T10:00:00.000Z',
  });

  // Out-of-range scorePct (>100 / <0) and credits (<0.5 / >60) are dropped while valid fields stay normalized
  assert.deepEqual(stored.loggedGrades['8241:EBA1180'], {
    grade: 'PASS',
    term: '2026-V',
    title: 'Mathematics',
    school: 'BI Oslo',
    updatedAt: '2026-11-20T08:00:00.000Z',
  });
  assert.equal(stored.loggedGrades['1150:TDT4110'].scorePct, undefined);
  assert.equal(stored.loggedGrades['1150:TDT4110'].credits, undefined);
  assert.equal(stored.loggedGrades['1150:TDT4110'].title.length, 120);
  assert.equal(stored.loggedGrades['1150:TDT4110'].school.length, 40);

  // Decimal rounding & Norwegian letters preserved
  assert.equal(stored.loggedGrades['8241:SØK3420'].scorePct, 88.5);
  assert.equal(stored.loggedGrades['8241:SØK3420'].credits, 7.5);

  // GET /sync round-trips loggedGrades cleanly
  const getRes = await worker.fetch(new Request(`${WORKER_URL}/sync`, {
    method: 'GET',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
    },
  }), env);
  assert.equal(getRes.status, 200);
  assert.equal(getRes.headers.get('Cache-Control'), 'no-store');
  assertBaseSecurityHeaders(getRes);
  const getBody = await getRes.json();
  assert.equal(getBody.hasBackup, true);
  assert.deepEqual(getBody.data.loggedGrades, stored.loggedGrades);
});

test('POST /sync merges loggedGrades newest-wins across devices, preserves existing D1 keys, and caps at 80 records', async () => {
  let savedRow = null;
  const env = await makeAuthedEnv({
    extraDb: {
      async first(sql) {
        if (sql.includes("json_extract(payload, '$.loggedGrades')")) {
          const prev = savedRow ? JSON.parse(savedRow.payload) : null;
          return {
            sh: prev?.screenHistory ? JSON.stringify(prev.screenHistory) : null,
            er: prev?.examResults ? JSON.stringify(prev.examResults) : null,
            tb: prev?.telemetryByDevice ? JSON.stringify(prev.telemetryByDevice) : null,
            lg: prev?.loggedGrades ? JSON.stringify(prev.loggedGrades) : null,
          };
        }
        if (sql.includes('FROM study_backups WHERE profile_id = ?')) {
          return savedRow;
        }
        return null;
      },
      async run(sql, bound) {
        if (sql.includes('INSERT INTO study_backups')) {
          savedRow = {
            payload: bound[1],
            updated_at: bound[2],
            record_count: bound[3],
            attempt_count: bound[4],
            session_count: bound[5],
          };
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 1 } };
      },
    },
  });

  const postSync = (loggedGrades) => worker.fetch(new Request(`${WORKER_URL}/sync`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      records: { 'EXC3430:q1': { done: true } },
      attempts: [],
      sessions: [],
      loggedGrades,
    }),
  }), env);

  // 1) Initial device sync persists two courses
  const res1 = await postSync({
    '8241:EXC3430': {
      grade: 'A',
      term: '2026-H',
      scorePct: 91,
      credits: 7.5,
      title: 'Accounting',
      school: 'BI Oslo',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    '8241:EBA1180': {
      grade: 'B',
      term: '2026-V',
      scorePct: 80,
      credits: 7.5,
      title: 'Mathematics',
      school: 'BI Oslo',
      updatedAt: '2026-11-20T09:00:00.000Z',
    },
  });
  assert.equal(res1.status, 200);

  // 2) Stale device sends an OLDER updatedAt for 8241:EXC3430, omits 8241:EBA1180, and adds 1150:TMA4100
  const res2 = await postSync({
    '8241:EXC3430': {
      grade: 'C',
      term: '2026-H',
      scorePct: 68,
      credits: 7.5,
      title: 'Accounting (stale)',
      school: 'BI Oslo',
      updatedAt: '2026-11-25T08:00:00.000Z',
    },
    '1150:TMA4100': {
      grade: 'A',
      term: '2026-H',
      scorePct: 95,
      credits: 7.5,
      title: 'Calculus 1',
      school: 'NTNU',
      updatedAt: '2026-12-01T12:00:00.000Z',
    },
  });
  assert.equal(res2.status, 200);

  const afterStale = JSON.parse(savedRow.payload).loggedGrades;
  assert.equal(afterStale['8241:EXC3430'].grade, 'A', 'Older updatedAt must NOT overwrite newer grade');
  assert.equal(afterStale['8241:EXC3430'].scorePct, 91);
  assert.equal(afterStale['8241:EXC3430'].updatedAt, '2026-12-01T10:00:00.000Z');
  assert.equal(afterStale['8241:EBA1180'].grade, 'B', 'Existing D1 key omitted by incoming sync must be preserved');
  assert.equal(afterStale['1150:TMA4100'].grade, 'A', 'New incoming key must be merged cleanly');

  // 3) Regrade with a NEWER updatedAt updates 8241:EXC3430 cleanly while preserving other D1 keys
  const res3 = await postSync({
    '8241:EXC3430': {
      grade: 'B',
      term: '2026-H',
      scorePct: 83,
      credits: 7.5,
      title: 'Financial Accounting',
      school: 'BI Oslo',
      updatedAt: '2026-12-02T15:30:00.000Z',
    },
  });
  assert.equal(res3.status, 200);

  // 4) GET /sync round-trips the final merged state
  const getRes = await worker.fetch(new Request(`${WORKER_URL}/sync`, {
    method: 'GET',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
    },
  }), env);
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json();
  assert.equal(getBody.hasBackup, true);
  assert.deepEqual(Object.keys(getBody.data.loggedGrades).sort(), ['1150:TMA4100', '8241:EBA1180', '8241:EXC3430']);
  assert.deepEqual(getBody.data.loggedGrades['8241:EXC3430'], {
    grade: 'B',
    term: '2026-H',
    scorePct: 83,
    credits: 7.5,
    title: 'Financial Accounting',
    school: 'BI Oslo',
    updatedAt: '2026-12-02T15:30:00.000Z',
  });
  assert.equal(getBody.data.loggedGrades['8241:EBA1180'].grade, 'B');
  assert.equal(getBody.data.loggedGrades['1150:TMA4100'].grade, 'A');

  // 5) Merging > 80 total courses caps cleanly at the 80 newest records
  const bulkGrades = {};
  for (let i = 1; i <= 80; i++) {
    const code = `CRS${String(i).padStart(4, '0')}`;
    const ts = new Date(Date.UTC(2026, 11, 3, 0, i, 0)).toISOString();
    bulkGrades[`8241:${code}`] = { grade: 'A', term: '2026-H', credits: 7.5, updatedAt: ts };
  }
  const res4 = await postSync(bulkGrades);
  assert.equal(res4.status, 200);
  const capped = JSON.parse(savedRow.payload).loggedGrades;
  assert.equal(Object.keys(capped).length, 80);
  // All 80 newer bulk records (Dec 3) outrank the earlier Dec 1-2 records
  assert.equal(capped['8241:CRS0080'].grade, 'A');
  assert.equal(capped['8241:EBA1180'], undefined);
});

// ---------------------------------------------------------------------------
// Program Shell Filtering & Major Auto-Detection (community/courses.mjs)
// ---------------------------------------------------------------------------
test('isNonCourseShell and detectMajorFromCourseList classify program shells cleanly without false positives on coded courses', () => {
  const dsAdminTopics = [
    'Generell informasjon',
    'Studie- og timeplan',
    'Læringsstøtte og ressurser',
    'Linjestyret',
  ];

  // Recognizes Bachelor in Data Science for Business (with & without admin modules) as program shell
  assert.equal(isNonCourseShell('', 'Bachelor in Data Science for Business'), true);
  assert.equal(isNonCourseShell('', 'Bachelor in Data Science for Business', dsAdminTopics), true);
  // Codeless Canvas room with >= 2 administrative program-room modules is also flagged as a shell
  assert.equal(isNonCourseShell('', 'BI Oslo Studieportal 2026', dsAdminTopics), true);

  // Maps canonical major names from program shells / codeless program entries
  assert.equal(
    detectMajorFromCourseList([
      { id: '9001', code: '', name: 'Bachelor in Data Science for Business', topics: dsAdminTopics },
    ]),
    'Data Science for Business'
  );
  assert.equal(
    detectMajorFromCourseList([{ name: 'Bachelor in Business Administration' }]),
    'BBA (Business Administration)'
  );
  assert.equal(
    detectMajorFromCourseList([{ name: 'Økonomi og administrasjon' }]),
    'Økonomi og administrasjon (ØkAd)'
  );
  assert.equal(
    detectMajorFromCourseList([{ name: 'Bachelor i økonomi og administrasjon' }]),
    'Økonomi og administrasjon (ØkAd)'
  );
  assert.equal(
    detectMajorFromCourseList([{ name: 'Indøk' }]),
    'Indøk (Industriell økonomi)'
  );
  assert.equal(
    detectMajorFromCourseList([{ name: 'Datateknologi' }]),
    'Datateknologi / Informatikk'
  );

  // Real coded subjects must NEVER be falsely flagged as program shells or trigger major extraction
  const realCodedCourses = [
    { id: '2527', code: 'EXC3430', name: 'Fundamentals of Accounting and Finance', topics: ['Balance Sheet', 'Cash Flow'] },
    { id: '3021', code: 'EBA3400', name: 'Programming, Data Extraction and Visualisation', topics: ['Python Basics', 'Pandas'] },
  ];
  for (const c of realCodedCourses) {
    assert.equal(isNonCourseShell(c.code, c.name, c.topics), false, `Real coded course ${c.code} must not be a shell`);
  }
  assert.equal(
    isNonCourseShell('EXC3430', 'Fundamentals of Accounting and Finance', dsAdminTopics),
    false,
    'Coded course must not be flagged as a shell solely from generic admin topics'
  );
  assert.equal(
    detectMajorFromCourseList(realCodedCourses),
    '',
    'Must not extract a major (e.g. Finance) from real coded courses'
  );
  assert.equal(
    detectMajorFromCourseList([
      { code: '', name: 'EXC 3430 Fundamentals of Accounting and Finance' },
      { code: '', name: 'EBA 3400 Programming, Data Extraction and Visualisation' },
    ]),
    '',
    'Must not extract a major when course code is embedded in the title'
  );

  // Mixed list extracts the major from the program shell while ignoring real coded subjects
  assert.equal(
    detectMajorFromCourseList([
      ...realCodedCourses,
      { id: '9001', code: '', name: 'Bachelor in Data Science for Business', topics: dsAdminTopics },
    ]),
    'Data Science for Business'
  );
});

test('POST /courses/sync (source: canvas) strips program shells from snapshot & catalog, returns detectedMajor, and only auto-populates empty profile major', async () => {
  const dsAdminTopics = [
    'Generell informasjon',
    'Studie- og timeplan',
    'Læringsstøtte og ressurser',
    'Linjestyret',
  ];
  const syncPayload = {
    source: 'canvas',
    sharePublic: true,
    canvasOrigin: 'https://canvas.bi.no',
    capturedAt: '2026-12-01T16:00:00.000Z',
    courses: [
      {
        id: '2527',
        code: 'EXC3430',
        name: 'EXC 3430 Fundamentals of Accounting and Finance',
        url: 'https://canvas.bi.no/courses/2527',
        topics: ['Week 1: Financial Statements', 'Week 2: Time Value of Money'],
      },
      {
        id: '9901',
        code: '',
        name: 'Bachelor in Data Science for Business',
        url: 'https://canvas.bi.no/courses/9901',
        topics: dsAdminTopics,
      },
    ],
  };

  async function runCanvasSync(initialMajor) {
    const backups = new Map();
    const commCourses = new Map();
    const majorUpdates = [];

    const env = await makeAuthedEnv({
      profileOverrides: { major: initialMajor },
      extraDb: {
        async first(sql, bound) {
          if (sql.includes('FROM study_backups WHERE profile_id = ?')) {
            return backups.get(bound[0]) || null;
          }
          if (sql.includes('FROM community_courses WHERE course_key = ?')) {
            return commCourses.get(bound[0]) || null;
          }
          return null;
        },
        async run(sql, bound) {
          if (sql.includes('INSERT INTO study_backups')) {
            backups.set(bound[0], { payload: bound[1], updated_at: bound[2], record_count: 0, attempt_count: 0, session_count: 0 });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('UPDATE study_backups SET payload = ?')) {
            const cur = backups.get(bound[2]) || { record_count: 0, attempt_count: 0, session_count: 0 };
            backups.set(bound[2], { ...cur, payload: bound[0], updated_at: bound[1] });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('INSERT INTO community_courses')) {
            const [course_key, code, title, canvas_id] = bound;
            commCourses.set(course_key, { course_key, code, title, canvas_id });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('UPDATE profiles SET major = ?')) {
            majorUpdates.push({ sql, bound });
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 1 } };
        },
      },
    });

    const res = await worker.fetch(new Request(`${WORKER_URL}/courses/sync`, {
      method: 'POST',
      headers: {
        Origin: ALLOWED_ORIGIN,
        Authorization: `Bearer ${VALID_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(syncPayload),
    }), env);

    return { res, body: await res.json(), backups, commCourses, majorUpdates };
  }

  // Case 1: me.major is empty -> program shell excluded from backup & catalog, detectedMajor returned, profile major updated
  const emptyMajorRun = await runCanvasSync('');
  assert.equal(emptyMajorRun.res.status, 200);
  assertBaseSecurityHeaders(emptyMajorRun.res);
  assert.equal(emptyMajorRun.body.ok, true);
  assert.equal(emptyMajorRun.body.source, 'canvas');
  assert.equal(emptyMajorRun.body.syncedCourses, 1);
  assert.equal(emptyMajorRun.body.createdCount, 1);
  assert.equal(emptyMajorRun.body.detectedMajor, 'Data Science for Business');

  const stored1 = JSON.parse(emptyMajorRun.backups.get(VALID_PROFILE_ID).payload);
  assert.equal(stored1.canvasSnapshot.detectedMajor, 'Data Science for Business');
  assert.equal(stored1.canvasSnapshot.courses.length, 1);
  assert.equal(stored1.canvasSnapshot.courses[0].code, 'EXC3430');
  assert.equal(
    stored1.canvasSnapshot.courses.some((c) => /bachelor\s+in\s+data\s+science/i.test(c.name)),
    false,
    'Program shell must be excluded from canvasSnapshot.courses'
  );

  assert.deepEqual([...emptyMajorRun.commCourses.keys()], ['EXC3430']);
  assert.equal(emptyMajorRun.commCourses.has('BI-9901'), false);

  assert.equal(emptyMajorRun.majorUpdates.length, 1, 'Expected UPDATE profiles SET major = ? when me.major is empty');
  assert.deepEqual(emptyMajorRun.majorUpdates[0].bound, ['Data Science for Business', VALID_PROFILE_ID]);

  // Case 2: me.major is already set -> still detects & filters shell cleanly, but MUST NOT overwrite existing profile major
  const existingMajorRun = await runCanvasSync('Finance');
  assert.equal(existingMajorRun.res.status, 200);
  assert.equal(existingMajorRun.body.ok, true);
  assert.equal(existingMajorRun.body.syncedCourses, 1);
  assert.equal(existingMajorRun.body.detectedMajor, 'Data Science for Business');

  const stored2 = JSON.parse(existingMajorRun.backups.get(VALID_PROFILE_ID).payload);
  assert.equal(stored2.canvasSnapshot.detectedMajor, 'Data Science for Business');
  assert.equal(stored2.canvasSnapshot.courses.length, 1);
  assert.equal(stored2.canvasSnapshot.courses[0].code, 'EXC3430');
  assert.deepEqual([...existingMajorRun.commCourses.keys()], ['EXC3430']);

  assert.equal(existingMajorRun.majorUpdates.length, 0, 'Must NOT overwrite me.major when already set');
});

// ---------------------------------------------------------------------------
// Norwegian Bookstore NOK Price Aggregator (GET /books/prices, community/books.mjs)
// ---------------------------------------------------------------------------
test('books helpers: normalizeIsbn13, stripCourseCodePrefix, sanitizeBookQuery, URL allowlists & deep links', () => {
  // normalizeIsbn13
  assert.equal(normalizeIsbn13('9788205543210'), '9788205543210');
  assert.equal(normalizeIsbn13('978-82-05-54321-0'), '9788205543210');
  assert.equal(normalizeIsbn13('978 82 05 54321 0'), '9788205543210');
  assert.equal(normalizeIsbn13('ISBN-13: 979-10-90636-07-1'), '9791090636071');
  assert.equal(normalizeIsbn13('1234567890123'), '');
  assert.equal(normalizeIsbn13('978820554321'), '');
  assert.equal(normalizeIsbn13('97882055432100'), '');
  assert.equal(normalizeIsbn13('9788205543210 OR sku:*'), '');
  assert.equal(normalizeIsbn13('Bedriftsøkonomi 9788205543210'), '');
  assert.equal(normalizeIsbn13(''), '');

  // stripCourseCodePrefix
  assert.equal(stripCourseCodePrefix('EXC 3430 Fundamentals of Accounting'), 'Fundamentals of Accounting');
  assert.equal(stripCourseCodePrefix('EBA1181 Bedriftsøkonomi'), 'Bedriftsøkonomi');
  assert.equal(stripCourseCodePrefix('TMA4100 - Matematikk 1'), 'Matematikk 1');
  assert.equal(stripCourseCodePrefix('SØK1001 – Mikroøkonomi'), 'Mikroøkonomi');
  assert.equal(stripCourseCodePrefix('STK-MAT1110: Kalkulus'), 'Kalkulus');
  assert.equal(stripCourseCodePrefix('TMA4100'), 'TMA4100');
  assert.equal(stripCourseCodePrefix('Matematikk 1'), 'Matematikk 1');
  assert.equal(stripCourseCodePrefix('ISBN 9788205543210'), 'ISBN 9788205543210');

  // sanitizeBookQuery: strips Lucene special chars & standalone boolean operators, preserves Norwegian letters
  assert.equal(
    sanitizeBookQuery('  sku:978* OR (Bedriftsøkonomi +finans) NOT "Havanna" [test]{1}^2~1!?\\- && ||  '),
    'sku 978 Bedriftsøkonomi finans Havanna test 1 2 1'
  );
  assert.equal(sanitizeBookQuery('AND OR NOT'), '');
  assert.equal(sanitizeBookQuery('Fundamentals of Accounting and Finance'), 'Fundamentals of Accounting and Finance');
  assert.equal(sanitizeBookQuery('NORDISK ORÅD NOTAT LAND'), 'NORDISK ORÅD NOTAT LAND');
  assert.equal(sanitizeBookQuery('a'.repeat(200)).length, 120);

  // sanitizeBookUrl allowlist
  assert.equal(
    sanitizeBookUrl('https://www.norli.no/boker/fagboker/bedriftsokonomi-9788245031234'),
    'https://www.norli.no/boker/fagboker/bedriftsokonomi-9788245031234'
  );
  assert.equal(
    sanitizeBookUrl('https://www.ark.no/produkt/boker/fagboker/bedriftsokonomi-9788245031234'),
    'https://www.ark.no/produkt/boker/fagboker/bedriftsokonomi-9788245031234'
  );
  assert.equal(
    sanitizeBookUrl('https://track.adtraction.com/t/t?a=1&as=2&t=2&tk=1'),
    'https://track.adtraction.com/t/t?a=1&as=2&t=2&tk=1'
  );
  for (const badUrl of [
    'http://www.norli.no/boker/test',
    'javascript:alert(1)',
    'https://evil.example/norli.no/book',
    'https://norli.no.evil.example/book',
    'https://user:pass@www.norli.no/book',
    'https://www.ark.no:8443/book',
    'data:text/html,<script>alert(1)</script>',
  ]) {
    assert.equal(sanitizeBookUrl(badUrl), '', `Expected bad buyUrl to be rejected: ${badUrl}`);
  }

  // sanitizeBookImageUrl allowlist
  assert.equal(
    sanitizeBookImageUrl('https://images.cdn.europe-west1.gcp.commercetools.com/abc/cover.jpg'),
    'https://images.cdn.europe-west1.gcp.commercetools.com/abc/cover.jpg'
  );
  assert.equal(
    sanitizeBookImageUrl('https://www.norli.no/media/catalog/product/cover.jpg'),
    'https://www.norli.no/media/catalog/product/cover.jpg'
  );
  assert.equal(sanitizeBookImageUrl('https://evil.example/pixel.png'), '');
  assert.equal(sanitizeBookImageUrl('http://www.norli.no/media/cover.jpg'), '');
  assert.equal(sanitizeBookImageUrl('https://track.adtraction.com/pixel.gif'), '');

  // buildAdtractionDeepLink
  const deep = buildAdtractionDeepLink(
    'https://track.adtraction.com/t/t?a=1437273961&as=2137904320&t=2&tk=1',
    'https://www.norli.no/boker/fagboker/bedriftsokonomi-9788245031234'
  );
  const parsedDeep = new URL(deep);
  assert.equal(parsedDeep.hostname, 'track.adtraction.com');
  assert.equal(parsedDeep.searchParams.get('url'), 'https://www.norli.no/boker/fagboker/bedriftsokonomi-9788245031234');
  assert.equal(buildAdtractionDeepLink('https://evil.example/t', 'https://www.norli.no/boker/test'), '');
  assert.equal(buildAdtractionDeepLink('http://track.adtraction.com/t/t', 'https://www.norli.no/boker/test'), '');
  assert.equal(buildAdtractionDeepLink('https://track.adtraction.com/t/t', 'https://evil.example/book'), '');
});

test('normalizeAndRankOffers: filters fiction noise, enforces ISBN match, dedupes, caps at 10, sorts inStock DESC -> priceNok ASC, and enforces ARK uppercase', () => {
  const approved = new Map([
    ['1437273961', 'https://at.adtraction.com/t/t?a=1437273961&as=2137904320&t=2&tk=1'],
  ]);

  // Title mode: drops fiction noise, invalid prices, evil URLs, non-NOK; preserves uppercase ARK & affiliate flag
  const titleProducts = [
    {
      programId: 1437273961,
      programName: 'Norli',
      productName: 'Havanna taxi',
      productPrice: 99,
      oldPrice: 249,
      currency: 'NOK',
      inStock: true,
      productUrl: 'https://www.norli.no/boker/skjonnlitteratur/havanna-taxi-9788200000001',
      imageUrl: 'https://www.norli.no/media/havanna.jpg',
      productCategory: 'Bøker > Skjønnlitteratur',
      ean: '9788200000001',
    },
    {
      programId: 1431792447,
      programName: 'Ark', // intentionally lowercase upstream; output MUST be "ARK"
      productName: 'Bedriftsøkonomi og finansregnskap',
      productPrice: 549,
      oldPrice: 629,
      currency: 'NOK',
      inStock: true,
      productUrl: 'https://www.ark.no/produkt/boker/fagboker/bedriftsokonomi-9788245031234',
      imageUrl: 'https://images.cdn.europe-west1.gcp.commercetools.com/ark/cover.jpg',
      productCategory: 'Bøker > Fagbøker > Økonomi',
      ean: null,
      sku: '9788245031234',
      brand: 'Fagbokforlaget',
    },
    {
      // Duplicate at ARK with higher price -> should be dropped in favor of 549
      programId: 1431792447,
      programName: 'Ark',
      productName: 'Bedriftsøkonomi og finansregnskap',
      productPrice: 599,
      currency: 'NOK',
      inStock: true,
      productUrl: 'https://www.ark.no/produkt/boker/fagboker/bedriftsokonomi-9788245031234',
      imageUrl: 'https://evil.example/tracker.jpg',
      sku: '9788245031234',
    },
    {
      programId: 1437273961,
      programName: 'Norli',
      productName: 'Bedriftsøkonomi 1',
      productPrice: 579.4,
      oldPrice: 579, // not > productPrice -> oldPriceNok must be null
      currency: 'NOK',
      inStock: true,
      productUrl: 'https://www.norli.no/boker/fagboker/bedriftsokonomi-1-9788245031234',
      imageUrl: 'https://evil.example/bad-cover.jpg', // invalid image -> cleared to ""
      productCategory: 'Fagbøker',
      ean: '9788245031234',
      sku: '9788245031234',
    },
    {
      programId: 1437273961,
      productName: 'Bedriftsøkonomi (utsolgt utgave)',
      productPrice: 399,
      currency: 'NOK',
      inStock: false,
      productUrl: 'https://www.norli.no/boker/fagboker/bedriftsokonomi-old-9788245099999',
      ean: null,
      sku: null, // ISBN extracted from trailing productUrl digits
    },
    {
      programId: 1437273961,
      productName: 'Bedriftsøkonomi evil link',
      productPrice: 120,
      currency: 'NOK',
      inStock: true,
      productUrl: 'https://evil.example/phish',
    },
    {
      programId: 1437273961,
      productName: 'Bedriftsøkonomi zero price',
      productPrice: 0,
      currency: 'NOK',
      inStock: true,
      productUrl: 'https://www.norli.no/boker/zero',
    },
    {
      programId: 1437273961,
      productName: 'Bedriftsøkonomi SEK',
      productPrice: 300,
      currency: 'SEK',
      inStock: true,
      productUrl: 'https://www.norli.no/boker/sek',
    },
  ];

  const ranked = normalizeAndRankOffers(titleProducts, {
    query: 'Bedriftsøkonomi',
    approvedTracking: approved,
  });

  assert.equal(ranked.length, 3);
  // 1st: ARK 549 NOK in-stock, unapproved -> direct URL, affiliated: false, savings 80
  assert.equal(ranked[0].store, 'ARK');
  assert.equal(ranked[0].priceNok, 549);
  assert.equal(ranked[0].oldPriceNok, 629);
  assert.equal(ranked[0].savingsNok, 80);
  assert.equal(ranked[0].inStock, true);
  assert.equal(ranked[0].affiliated, false);
  assert.equal(ranked[0].buyUrl, 'https://www.ark.no/produkt/boker/fagboker/bedriftsokonomi-9788245031234');
  assert.equal(ranked[0].imageUrl, 'https://images.cdn.europe-west1.gcp.commercetools.com/ark/cover.jpg');
  assert.equal(ranked[0].isbn, '9788245031234');

  // 2nd: Norli 579 NOK in-stock, approved -> Adtraction deep link, affiliated: true, bad image cleared
  assert.equal(ranked[1].store, 'Norli');
  assert.equal(ranked[1].priceNok, 579);
  assert.equal(ranked[1].oldPriceNok, null);
  assert.equal(ranked[1].savingsNok, 0);
  assert.equal(ranked[1].inStock, true);
  assert.equal(ranked[1].affiliated, true);
  assert.ok(ranked[1].buyUrl.startsWith('https://at.adtraction.com/t/t?'));
  assert.equal(new URL(ranked[1].buyUrl).searchParams.get('url'), 'https://www.norli.no/boker/fagboker/bedriftsokonomi-1-9788245031234');
  assert.equal(ranked[1].imageUrl, '');

  // 3rd: Norli 399 NOK out-of-stock -> sorted AFTER in-stock despite lower price; ISBN extracted from URL
  assert.equal(ranked[2].store, 'Norli');
  assert.equal(ranked[2].priceNok, 399);
  assert.equal(ranked[2].inStock, false);
  assert.equal(ranked[2].isbn, '9788245099999');

  // ISBN mode: strictly keeps only exact ISBN matches and sorts inStock DESC -> priceNok ASC
  const isbnOffers = normalizeAndRankOffers([
    {
      programId: 1437273961,
      productName: 'Wrong edition',
      productPrice: 299,
      inStock: true,
      productUrl: 'https://www.norli.no/boker/wrong-9788200000002',
      ean: '9788200000002',
    },
    {
      programId: 1437273961,
      productName: 'Exact ISBN out of stock',
      productPrice: 450,
      inStock: false,
      productUrl: 'https://www.norli.no/boker/exact-9788245031234',
      ean: '9788245031234',
    },
    {
      programId: 1431792447,
      productName: 'Exact ISBN in stock at ARK',
      productPrice: 520,
      inStock: true,
      productUrl: 'https://www.ark.no/produkt/boker/exact',
      ean: null,
      sku: '9788245031234',
    },
  ], { isbn: '9788245031234' });

  assert.equal(isbnOffers.length, 2);
  assert.equal(isbnOffers[0].store, 'ARK');
  assert.equal(isbnOffers[0].inStock, true);
  assert.equal(isbnOffers[1].store, 'Norli');
  assert.equal(isbnOffers[1].inStock, false);

  // Cap at 10 offers even when 14 distinct relevant books exist
  const many = Array.from({ length: 14 }, (_, idx) => ({
    programId: idx % 2 === 0 ? 1437273961 : 1431792447,
    productName: idx < 10 ? `Finansregnskap og analyse del ${idx + 1}` : `Analyse notater ${idx}`,
    productPrice: 200 + idx * 10,
    inStock: true,
    productUrl: idx % 2 === 0
      ? `https://www.norli.no/boker/item-${idx}`
      : `https://www.ark.no/produkt/boker/item-${idx}`,
    sku: `9788245000${String(idx).padStart(3, '0')}`,
    productCategory: 'Fagbøker',
  }));
  const capped = normalizeAndRankOffers(many, { query: 'Finansregnskap analyse' });
  assert.equal(capped.length, 10);
  // All 10 kept must be the 2-token matches (Finansregnskap + analyse), sorted by price ascending
  for (let i = 0; i < capped.length; i++) {
    assert.ok(capped[i].title.includes('Finansregnskap'));
    if (i > 0) assert.ok(capped[i].priceNok >= capped[i - 1].priceNok);
  }
});

test('GET /books/prices via worker.fetch enforces CORS, method, validation, and graceful unconfigured fallback', async () => {
  const env = makeEnv(); // No ADTRACTION_API_TOKEN

  // Untrusted origin -> 403 without ACAO
  const evilRes = await worker.fetch(new Request(`${WORKER_URL}/books/prices?q=Bedriftsokonomi`, {
    method: 'GET',
    headers: { Origin: 'https://evil.example' },
  }), env);
  assert.equal(evilRes.status, 403);
  assert.equal(evilRes.headers.get('Access-Control-Allow-Origin'), null);
  assertBaseSecurityHeaders(evilRes);

  // POST method rejected with 405
  const postRes = await worker.fetch(new Request(`${WORKER_URL}/books/prices?q=Bedriftsokonomi`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  }), env);
  assert.equal(postRes.status, 405);
  assertBaseSecurityHeaders(postRes);

  // Validation: missing / too-short / operator-only queries -> 400
  for (const qs of ['', '?q=a', '?isbn=12345', '?q=AND%20OR%20NOT', '?q=***:::']) {
    const badRes = await worker.fetch(new Request(`${WORKER_URL}/books/prices${qs}`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(badRes.status, 400, `Expected 400 for /books/prices${qs}`);
    const body = await badRes.json();
    assert.equal(body.error, 'Provide a valid book title (min 2 chars) or 13-digit ISBN.');
    assert.equal(badRes.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
    assertBaseSecurityHeaders(badRes);
  }

  // Missing ADTRACTION_API_TOKEN -> 200 graceful unconfigured response with no-store
  const uncfgRes = await worker.fetch(new Request(`${WORKER_URL}/books/prices?q=EXC%203430%20Financial%20Accounting`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(uncfgRes.status, 200);
  assert.equal(uncfgRes.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
  assert.equal(uncfgRes.headers.get('Cache-Control'), 'no-store');
  assertBaseSecurityHeaders(uncfgRes);
  const uncfgBody = await uncfgRes.json();
  assert.equal(uncfgBody.ok, true);
  assert.equal(uncfgBody.configured, false);
  assert.equal(uncfgBody.source, 'adtraction');
  assert.equal(uncfgBody.query, 'Financial Accounting');
  assert.equal(uncfgBody.isbn, '');
  assert.deepEqual(uncfgBody.offers, []);
  assert.deepEqual(uncfgBody.storesChecked, ['Norli', 'ARK']);
  assert.ok(typeof uncfgBody.cachedAt === 'string' && uncfgBody.cachedAt.length > 10);
});

test('handlePublicBooks: Adtraction ISBN search, q-as-ISBN detection, 1h approval cache, ISBN->title fallback, and silent degradation', async () => {
  resetApprovedProgramsCache();
  const makeReply = (origin = ALLOWED_ORIGIN) => (data, status = 200) => Response.json(data, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': origin,
      'Vary': 'Origin',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
    },
  });

  // 1) ISBN inside `q` with hyphens -> treated as ISBN search + v3 approval cached across calls
  const calls = [];
  const mockFetch = async (targetUrl, init) => {
    const body = JSON.parse(init.body);
    calls.push({ targetUrl, token: init.headers['X-Token'], body });
    if (targetUrl.includes('/v3/partner/programs/')) {
      return Response.json([
        { programId: 1437273961, trackingURL: 'https://track.adtraction.com/t/t?a=1437273961&as=2137904320&t=2&tk=1' },
      ]);
    }
    if (body.keyword.includes('9788245031234')) {
      return Response.json([
        {
          programId: 1437273961,
          programName: 'Norli',
          productName: 'Finansregnskap',
          productPrice: 619,
          oldPrice: 699,
          currency: 'NOK',
          inStock: true,
          productUrl: 'https://www.norli.no/boker/fagboker/finansregnskap-9788245031234',
          imageUrl: 'https://www.norli.no/media/finansregnskap.jpg',
          ean: '9788245031234',
          sku: '9788245031234',
        },
        {
          programId: 1431792447,
          programName: 'Ark',
          productName: 'Finansregnskap',
          productPrice: 589,
          currency: 'NOK',
          inStock: true,
          productUrl: 'https://www.ark.no/produkt/boker/fagboker/finansregnskap-9788245031234',
          imageUrl: 'https://images.cdn.europe-west1.gcp.commercetools.com/ark/fin.jpg',
          ean: null,
          sku: '9788245031234',
        },
      ]);
    }
    if (body.keyword === 'Bedriftsøkonomi') {
      return Response.json([
        {
          programId: 1431792447,
          programName: 'Ark',
          productName: 'Havanna taxi',
          productPrice: 89,
          currency: 'NOK',
          inStock: true,
          productUrl: 'https://www.ark.no/produkt/boker/havanna-taxi',
        },
        {
          programId: 1431792447,
          programName: 'Ark',
          productName: 'Grunnleggende bedriftsøkonomi',
          productPrice: 549,
          currency: 'NOK',
          inStock: true,
          productUrl: 'https://www.ark.no/produkt/boker/fagboker/bedriftsokonomi-9788215012345',
          sku: '9788215012345',
          productCategory: 'Fagbøker',
        },
      ]);
    }
    return Response.json([]);
  };

  const env = makeEnv({ ADTRACTION_API_TOKEN: 'test-adtraction-secret-token' });
  const req1Url = new URL(`${WORKER_URL}/books/prices?q=978-82-450-3123-4`);
  const res1 = await handlePublicBooks({
    request: new Request(req1Url, { method: 'GET' }),
    url: req1Url,
    env,
    reply: makeReply(ALLOWED_ORIGIN),
    fetchImpl: mockFetch,
  });

  assert.equal(res1.status, 200);
  assert.equal(res1.headers.get('Cache-Control'), 'public, max-age=21600');
  assert.equal(res1.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
  assertBaseSecurityHeaders(res1);
  const body1 = await res1.json();
  assert.equal(body1.ok, true);
  assert.equal(body1.configured, true);
  assert.equal(body1.isbn, '9788245031234');
  assert.equal(body1.query, '');
  assert.equal(body1.offers.length, 2);
  // ARK 589 cheaper than Norli 619
  assert.equal(body1.offers[0].store, 'ARK');
  assert.equal(body1.offers[0].priceNok, 589);
  assert.equal(body1.offers[0].affiliated, false);
  assert.equal(body1.offers[1].store, 'Norli');
  assert.equal(body1.offers[1].priceNok, 619);
  assert.equal(body1.offers[1].savingsNok, 80);
  assert.equal(body1.offers[1].affiliated, true);
  assert.ok(body1.offers[1].buyUrl.startsWith('https://track.adtraction.com/t/t?'));

  // Verify upstream product search payload shape (programId is string, NO sort, NO inStock on ISBN)
  const productCall1 = calls.find((c) => c.targetUrl.includes('/v2/partner/products/'));
  const programCall1 = calls.find((c) => c.targetUrl.includes('/v3/partner/programs/'));
  assert.equal(productCall1.token, 'test-adtraction-secret-token');
  assert.equal(productCall1.body.keyword, 'sku:9788245031234 OR ean:9788245031234');
  assert.equal(productCall1.body.programId, '1437273961,1431792447');
  assert.equal(typeof productCall1.body.programId, 'string');
  assert.equal(productCall1.body.market, 'NO');
  assert.equal(productCall1.body.currency, 'NOK');
  assert.equal('inStock' in productCall1.body, false);
  assert.equal('sort' in productCall1.body, false);
  assert.deepEqual(programCall1.body, { market: 'NO', channelId: 2137904320, approvalStatus: 1 });

  // 2) ISBN returns 0 matches + clean `q` with course code prefix -> falls back once to title search, reuses cached v3 programs
  const callsBefore2 = calls.length;
  const req2Url = new URL(`${WORKER_URL}/books/prices?isbn=9788299999999&q=EBA1181%20Bedrifts%C3%B8konomi`);
  const res2 = await handlePublicBooks({
    request: new Request(req2Url, { method: 'GET' }),
    url: req2Url,
    env,
    reply: makeReply(ALLOWED_ORIGIN),
    fetchImpl: mockFetch,
  });
  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assert.equal(body2.matchMode, 'title_fallback');
  assert.equal(body2.query, 'Bedriftsøkonomi');
  assert.equal(body2.offers.length, 1);
  assert.equal(body2.offers[0].title, 'Grunnleggende bedriftsøkonomi');
  assert.equal(body2.offers[0].store, 'ARK');

  const newCalls = calls.slice(callsBefore2);
  // Approved programs map was cached in memory -> 0 new /v3/partner/programs/ calls, 2 product calls (ISBN + title fallback)
  assert.equal(newCalls.filter((c) => c.targetUrl.includes('/v3/partner/programs/')).length, 0);
  assert.equal(newCalls.filter((c) => c.targetUrl.includes('/v2/partner/products/')).length, 2);
  const fallbackCall = newCalls[1];
  assert.equal(fallbackCall.body.keyword, 'Bedriftsøkonomi');
  assert.equal(fallbackCall.body.inStock, true);
  assert.equal('sort' in fallbackCall.body, false);

  // 3) Upstream timeout / 503 error -> returns 200 degraded: true silently with no-store
  resetApprovedProgramsCache();
  const failingFetch = async () => new Response('upstream error', { status: 503 });
  const req3Url = new URL(`${WORKER_URL}/books/prices?q=Statistikk`);
  const res3 = await handlePublicBooks({
    request: new Request(req3Url, { method: 'GET' }),
    url: req3Url,
    env,
    reply: makeReply(ALLOWED_ORIGIN),
    fetchImpl: failingFetch,
  });
  assert.equal(res3.status, 200);
  assert.equal(res3.headers.get('Cache-Control'), 'no-store');
  const body3 = await res3.json();
  assert.equal(body3.ok, true);
  assert.equal(body3.configured, true);
  assert.equal(body3.degraded, true);
  assert.deepEqual(body3.offers, []);
  assert.deepEqual(body3.storesChecked, ['Norli', 'ARK']);

  // 4) Approval endpoint failure never breaks product search (falls back to direct URLs with affiliated: false)
  resetApprovedProgramsCache();
  const partialFailFetch = async (targetUrl) => {
    if (targetUrl.includes('/v3/partner/programs/')) throw new Error('ETIMEDOUT');
    return Response.json([
      {
        programId: 1437273961,
        productName: 'Statistikk for økonomer',
        productPrice: 499,
        currency: 'NOK',
        inStock: true,
        productUrl: 'https://www.norli.no/boker/fagboker/statistikk-for-okonomer-9788205543210',
        ean: '9788205543210',
      },
    ]);
  };
  const res4 = await handlePublicBooks({
    request: new Request(req3Url, { method: 'GET' }),
    url: req3Url,
    env,
    reply: makeReply(ALLOWED_ORIGIN),
    fetchImpl: partialFailFetch,
  });
  assert.equal(res4.status, 200);
  const body4 = await res4.json();
  assert.equal(body4.degraded, undefined);
  assert.equal(body4.offers.length, 1);
  assert.equal(body4.offers[0].affiliated, false);
  assert.equal(body4.offers[0].buyUrl, 'https://www.norli.no/boker/fagboker/statistikk-for-okonomer-9788205543210');
});

test('GET /books/prices Edge Cache caches under canonical internal key without auth/CORS leakage and preserves per-origin ACAO on hit', async () => {
  resetApprovedProgramsCache();
  const store = new Map();
  const savedKeys = [];
  const savedResponses = [];
  const mockEdgeCache = {
    async match(req) {
      const key = typeof req === 'string' ? req : req.url;
      const entry = store.get(key);
      return entry ? entry.clone() : undefined;
    },
    async put(req, res) {
      const key = typeof req === 'string' ? req : req.url;
      savedKeys.push({ url: key, hasAuth: req instanceof Request ? req.headers.has('Authorization') : false });
      savedResponses.push(res.clone());
      store.set(key, res.clone());
    },
  };

  let upstreamCalls = 0;
  const origFetch = globalThis.fetch;
  const origCaches = globalThis.caches;
  try {
    globalThis.caches = { default: mockEdgeCache };
    globalThis.fetch = async (targetUrl) => {
      upstreamCalls += 1;
      if (String(targetUrl).includes('/v3/partner/programs/')) {
        return Response.json([]);
      }
      return Response.json([
        {
          programId: 1437273961,
          productName: 'Mikroøkonomi for studenter',
          productPrice: 525,
          currency: 'NOK',
          inStock: true,
          productUrl: 'https://www.norli.no/boker/fagboker/mikrookonomi-9788205511111',
          ean: '9788205511111',
        },
      ]);
    };

    const env = makeEnv({ ADTRACTION_API_TOKEN: 'edge-cache-test-token' });

    // 1st request from ALLOWED_ORIGIN warms cache
    const res1 = await worker.fetch(new Request(`${WORKER_URL}/books/prices?q=Mikro%C3%B8konomi`, {
      method: 'GET',
      headers: {
        Origin: ALLOWED_ORIGIN,
        Authorization: `Bearer ${VALID_TOKEN}`,
      },
    }), env);
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
    assert.equal(res1.headers.get('Cache-Control'), 'public, max-age=21600');
    assertBaseSecurityHeaders(res1);
    const body1 = await res1.json();
    assert.equal(body1.offers.length, 1);
    assert.equal(upstreamCalls, 2); // 1 products + 1 programs

    // Verify canonical cache key and that cached entry stores NO auth or ACAO headers
    assert.equal(savedKeys.length, 1);
    assert.equal(savedKeys[0].url, 'https://studyos.internal/books/prices?q=mikro%C3%B8konomi');
    assert.equal(savedKeys[0].hasAuth, false);
    assert.equal(savedResponses[0].headers.get('Access-Control-Allow-Origin'), null);
    assert.equal(savedResponses[0].headers.get('Cache-Control'), 'public, max-age=21600');

    // 2nd request from ALT_ORIGIN with different casing hits cache (0 upstream calls) & gets ALT_ORIGIN ACAO!
    const res2 = await worker.fetch(new Request(`${WORKER_URL}/books/prices?q=MIKRO%C3%98KONOMI`, {
      method: 'GET',
      headers: { Origin: ALT_ORIGIN },
    }), env);
    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get('Access-Control-Allow-Origin'), ALT_ORIGIN);
    assert.equal(res2.headers.get('Vary'), 'Origin');
    assert.equal(res2.headers.get('Cache-Control'), 'public, max-age=21600');
    assertBaseSecurityHeaders(res2);
    const body2 = await res2.json();
    assert.equal(body2.offers.length, 1);
    assert.equal(body2.offers[0].priceNok, 525);
    assert.equal(upstreamCalls, 2, 'Expected Edge Cache hit with zero additional upstream fetches');
  } finally {
    globalThis.fetch = origFetch;
    if (origCaches === undefined) delete globalThis.caches;
    else globalThis.caches = origCaches;
    resetApprovedProgramsCache();
  }
});

// ---------------------------------------------------------------------------
// 26. Multi-Year Official Pensum & Curriculum (BI Talis Aspire + Sikt Leganto)
// ---------------------------------------------------------------------------
test('pensum helpers: BI slugs/aliases, CSV+RIS merge, Leganto exact code boundary, placeholder filter, yearDiff & official links', () => {
  // BI slug transliteration & alias fallback candidates
  assert.equal(toBiCourseSlug('BØK 3430'), 'bok3430');
  assert.equal(toBiCourseSlug('SØK 3420'), 'sok3420');
  assert.equal(toBiCourseSlug('EXC 3430'), 'exc3430');
  assert.equal(toBiCourseSlug('ÆØÅ-101'), 'aeoa101');
  assert.deepEqual(getBiSlugCandidates('EBA1181'), ['eba1181', 'eba1180']);
  assert.deepEqual(getBiSlugCandidates('EBA 1182'), ['eba1182', 'eba1180']);
  assert.deepEqual(getBiSlugCandidates('EBA2904'), ['eba2904', 'exc2904']);
  assert.deepEqual(getBiSlugCandidates('EXC3430'), ['exc3430']);

  // ISBN-13 extraction & publication year cleanup
  assert.equal(extractIsbn13('9781119638292; 1119498694; 9781119498698'), '9781119638292');
  assert.equal(extractIsbn13('978-1-119-05655-3'), '9781119056553');
  assert.equal(extractIsbn13('109810403X'), '');
  assert.equal(cleanPubYear('[2020]'), '2020');
  assert.equal(cleanPubYear('cop. 2019'), '2019');
  assert.equal(cleanPubYear('Oct 04, 2022'), '2022');
  assert.equal(cleanPubYear('unknown'), '');

  // BI CSV + RIS parsing & merge (BOM, quoted commas, multiple AU/SN, importance sorting)
  const sampleCsv = '\uFEFF"Date Added",Title,Type,"Item Link","Local Control Number",ISBN10,ISBN13,ISSN,EISSN,DOI,Importance,"Note for Student","Part of"\r\n' +
    '"15/11/2024 09:52:34","Python for Data Analysis",Book,http://readinglist.bi.edu/items/1.html,9991,109810403X,9781098104030,,,,Anbefalt/Recommended,"Great reference, ch. 1-6",\r\n' +
    '"09/05/2023 10:22:06","Accounting and finance for non-specialists",Book,http://readinglist.bi.edu/items/2.html,9992,,9781292738666,,,,Obligatorisk/Compulsory,,\r\n' +
    '"01/01/2025 10:00:00","",Book,http://readinglist.bi.edu/items/blank.html,,,,,,,,,\r\n';
  const sampleRis = [
    'TY  - BOOK',
    'TI  - Python for Data Analysis',
    'U1  - Anbefalt/Recommended',
    'AU  - Wes McKinney',
    'PB  - O\'Reilly Media',
    'PY  - Oct 04, 2022',
    'SN  - 109810403X',
    'SN  - 9781098104030',
    'ET  - Third edition',
    'U3  - 9991',
    'ER  - ',
    '',
    'TY  - BOOK',
    'TI  - Accounting and finance for non-specialists',
    'U1  - Obligatorisk/Compulsory',
    'AU  - Atrill, Peter',
    'AU  - McLaney, E. J.',
    'AU  - Extra, Ignored',
    'PB  - Pearson Education Limited',
    'PY  - 2025',
    'SN  - 9781292738666',
    'ET  - Thirteenth edition',
    'U3  - 9992',
    'ER  - ',
  ].join('\r\n');

  assert.equal(parseCsv(sampleCsv).length, 3);
  assert.equal(parseRis(sampleRis).length, 2);
  const merged = mergeBiCsvAndRis(sampleCsv, sampleRis);
  assert.equal(merged.books.length, 2);
  // Required book sorted BEFORE recommended book
  assert.equal(merged.books[0].title, 'Accounting and finance for non-specialists');
  assert.equal(merged.books[0].author, 'Peter Atrill & E. J. McLaney');
  assert.equal(merged.books[0].isbn, '9781292738666');
  assert.equal(merged.books[0].edition, 'Thirteenth edition');
  assert.equal(merged.books[0].pubYear, '2025');
  assert.equal(merged.books[0].required, true);
  assert.equal(merged.books[0].importance, 'Obligatorisk');
  assert.equal(merged.books[1].title, 'Python for Data Analysis');
  assert.equal(merged.books[1].author, 'Wes McKinney');
  assert.equal(merged.books[1].pubYear, '2022');
  assert.equal(merged.books[1].required, false);
  assert.equal(merged.books[1].importance, 'Anbefalt');
  assert.equal(merged.books[1].note, 'Great reference, ch. 1-6');

  // Leganto strict exact course-code boundary matching
  assert.equal(matchesLegantoCourseCode('UE_185_IN1000_1_2026_HØST_1', 'IN1000'), true);
  assert.equal(matchesLegantoCourseCode('UE_185_ECFIN1000_1_2026_HØST_1', 'IN1000'), false);
  assert.equal(matchesLegantoCourseCode('UE_185_IN10000_1_2026_HØST_1', 'IN1000'), false);
  assert.equal(matchesLegantoCourseCode('UE_201_BE-111_1_2026_HØST_1', 'BE-111'), true);
  assert.equal(matchesLegantoCourseCode('UE_201_BE-111_1_2026_HØST_1', 'BE111'), true);
  assert.equal(matchesLegantoCourseCode('UE_201_BE111_1_2026_HØST_1', 'BE-111'), true);
  assert.equal(matchesLegantoCourseCode('2026V-ECON110-0', 'ECON110'), true);
  assert.equal(matchesLegantoCourseCode('UE_191_SAM1_1_2024_HØST_1', 'SAM1'), true);
  assert.equal(matchesLegantoCourseCode('UE_191_SAM15_1_2024_HØST_1', 'SAM1'), false);

  // Leganto term extraction (including UiB empty year fallback)
  const uibTerm = parseLegantoCourseTerm({ code: '2026V-ECON110-0', year: '', term: [{ value: 'SPRING', desc: 'Spring' }] });
  assert.equal(uibTerm.year, 2026);
  assert.equal(uibTerm.semester, 'VÅR');
  assert.equal(uibTerm.label, '2026 VÅR');
  const uioAutumn = parseLegantoCourseTerm({ code: 'UE_185_IN1000_1_2026_HØST_1', year: '2026', term: [{ value: 'AUTUMN' }] });
  assert.ok(uioAutumn.termOrder > uibTerm.termOrder);

  // Leganto citation parsing: placeholder note extracted instead of fake book; HTML stripped; recommended detected
  const parsedCits = parseLegantoCitations([
    {
      section_info: { name: 'Obligatorisk pensum' },
      metadata: {
        title: 'The syllabus in this course will be made available digitally in Canvas throughout the semester.',
      },
    },
    {
      section_info: { name: 'Anbefalt tilleggslitteratur' },
      public_note: '<p>Nyttig <strong>norsk</strong> alternativ.</p>',
      metadata: {
        title: 'Objektorientert programmering med Python',
        author: 'Løvold, Henrik Hillestad',
        isbn: '978-82-450-5156-8',
        edition: '1. utgave',
        year: '[2024]',
        publisher: 'Fagbokforlaget',
      },
    },
    {
      section_info: { name: 'Pensum' },
      metadata: {
        title: 'Python for everyone',
        author: 'Horstmann, Cay S.',
        additional_person_name: 'Necaise, Rance D.',
        isbn: '9781119638292; 1119498694',
        edition: '3/e',
        year: 'cop. 2019',
        publisher: 'Wiley',
      },
    },
  ]);
  assert.equal(parsedCits.books.length, 2);
  assert.ok(parsedCits.note.includes('available digitally in Canvas'));
  assert.equal(parsedCits.books[0].title, 'Python for everyone');
  assert.equal(parsedCits.books[0].author, 'Cay S. Horstmann & Rance D. Necaise');
  assert.equal(parsedCits.books[0].isbn, '9781119638292');
  assert.equal(parsedCits.books[0].pubYear, '2019');
  assert.equal(parsedCits.books[0].required, true);
  assert.equal(parsedCits.books[1].required, false);
  assert.equal(parsedCits.books[1].importance, 'Anbefalt');
  assert.equal(parsedCits.books[1].note, 'Nyttig norsk alternativ.');

  // computePensumYearDiff: none, single_year, unchanged, updated (including edition bump)
  assert.equal(computePensumYearDiff([]).status, 'none');
  const single = computePensumYearDiff([{ label: '2026–2027', books: [{ title: 'Book A', isbn: '9788245057133' }] }]);
  assert.equal(single.status, 'single_year');
  assert.equal(single.summary, 'Offisiell pensumliste for 2026–2027.');

  const unchanged = computePensumYearDiff([
    { label: '2026 HØST', books: [{ title: 'Book A: Sub', isbn: '9788245057133' }, { title: 'Open Book: Part 1', isbn: '' }] },
    { label: '2025 HØST', books: [{ title: 'Book A', isbn: '9788245057133' }, { title: 'Open Book: Updated Sub', isbn: '' }] },
  ]);
  assert.equal(unchanged.status, 'unchanged');
  assert.equal(unchanged.summary, 'Samme pensumbøker som i 2025 HØST — trygt å kjøpe brukt!');
  assert.equal(unchanged.kept.length, 2);

  const updated = computePensumYearDiff([
    { label: '2026 HØST', books: [{ title: 'Grunnleggende regnskap', isbn: '9788205607538', edition: '4. utg.' }] },
    { label: '2025 HØST', books: [{ title: 'Årsregnskapet', isbn: '9788245047417', edition: '7. utg.' }] },
  ]);
  assert.equal(updated.status, 'updated');
  assert.equal(updated.added.length, 1);
  assert.equal(updated.removed.length, 1);
  assert.equal(updated.summary, 'Pensum endret siden 2025 HØST (1 ny, 1 utgått) — sjekk utgave før du kjøper brukt.');

  const editionBump = computePensumYearDiff([
    { label: '2026 HØST', books: [{ title: 'Accounting and Finance', isbn: '9781292738666', edition: '13th ed.' }] },
    { label: '2025 HØST', books: [{ title: 'Accounting and Finance', isbn: '9781292411552', edition: '12th ed.' }] },
  ]);
  assert.equal(editionBump.status, 'updated');
  assert.equal(editionBump.added.length, 1);
  assert.equal(editionBump.removed.length, 1);

  // Official curriculum URLs across all 8 institutions must be safe https:
  for (const [inst, sampleCode] of [
    ['8241', 'BØK 3430'], ['1150', 'TDT4110'], ['1110', 'IN1000'], ['1120', 'ECON110'],
    ['1171', 'BE-111'], ['1240', 'BED1'], ['1175', 'DATA1100'], ['1130', 'FIL-0700'],
  ]) {
    const links = buildOfficialCurriculumLinks(inst, sampleCode);
    assert.ok(links.currentCurriculumUrl.startsWith('https://'), `Expected https currentCurriculumUrl for ${inst}`);
    if (inst === '1150' || inst === '1171' || inst === '1175') {
      assert.ok(links.previousCurriculumUrl.startsWith('https://'), `Expected https previousCurriculumUrl for ${inst}`);
    }
  }
});

test('GET /books/pensum via worker.fetch enforces CORS, method, and strict parameter validation', async () => {
  const env = makeEnv();

  // Untrusted origin -> 403 without ACAO
  const evilRes = await worker.fetch(new Request(`${WORKER_URL}/books/pensum?inst=1171&code=BE-111`, {
    method: 'GET',
    headers: { Origin: 'https://evil.example' },
  }), env);
  assert.equal(evilRes.status, 403);
  assert.equal(evilRes.headers.get('Access-Control-Allow-Origin'), null);
  assertBaseSecurityHeaders(evilRes);

  // POST rejected with 405
  const postRes = await worker.fetch(new Request(`${WORKER_URL}/books/pensum?inst=1171&code=BE-111`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  }), env);
  assert.equal(postRes.status, 405);
  assertBaseSecurityHeaders(postRes);

  // Strict inst & code validation -> 400
  const badQueries = [
    '',
    '?inst=9999&code=BE-111',
    '?inst=bi&code=EXC3430',
    '?inst=1171&code=',
    '?inst=1171&code=A',
    `?inst=1171&code=${'A'.repeat(21)}`,
    '?inst=1171&code=BE;DROP',
    '?inst=1171&code=---',
  ];
  for (const qs of badQueries) {
    const badRes = await worker.fetch(new Request(`${WORKER_URL}/books/pensum${qs}`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(badRes.status, 400, `Expected 400 for /books/pensum${qs}`);
    assert.equal(badRes.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
    assertBaseSecurityHeaders(badRes);
  }
});

test('handlePublicPensum: BI Talis alias+search fallback, Leganto multi-year diff, NTNU fallback, and degraded handling', async () => {
  const makeReply = (origin = ALLOWED_ORIGIN) => (data, status = 200) => Response.json(data, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': origin,
      'Vary': 'Origin',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
    },
  });

  // 1) BI Talis alias fallback: eba1181 -> 404, falls back to eba1180.json, fetches CSV + RIS
  const biUuid = '829214A1-7280-F2D1-BF72-9DA92CC8C28A';
  const biUrls = [];
  const biFetch = async (u) => {
    const s = String(u);
    biUrls.push(s);
    if (s.endsWith('/courses/eba1181.json')) return new Response('Not Found', { status: 404 });
    if (s.endsWith('/courses/eba1180.json')) {
      return Response.json({
        'http://readinglist.bi.edu/courses/eba1180': {
          'http://purl.org/vocab/resourcelist/schema#usesList': [{ value: `http://readinglist.bi.edu/lists/${biUuid}` }],
        },
        [`http://readinglist.bi.edu/lists/${biUuid}`]: {
          'http://rdfs.org/sioc/spec/name': [{ value: 'EBA 1180 Mathematics for Data Science' }],
          'http://purl.org/vocab/resourcelist/schema#lastPublished': [{ value: '2026-05-13T11:00:00+00:00' }],
          'http://lists.talis.com/schema/temp#hasTimePeriod': [{ value: 'http://readinglist.bi.edu/config/tp26' }],
        },
        'http://readinglist.bi.edu/config/tp26': {
          'http://purl.org/dc/terms/title': [{ value: 'Academic year 2026-2027' }],
        },
      });
    }
    if (s.endsWith(`/lists/${biUuid}.csv`)) {
      return new Response(
        '"Date Added",Title,Type,"Item Link","Local Control Number",ISBN10,ISBN13,ISSN,EISSN,DOI,Importance,"Note for Student","Part of"\n' +
        '"28/01/2019","Essential mathematics for economic analysis",Book,http://readinglist.bi.edu/items/1.html,777,,9781292755755,,,,Obligatorisk/Compulsory,,\n'
      );
    }
    if (s.endsWith(`/lists/${biUuid}.ris`)) {
      return new Response(
        'TY  - BOOK\r\nTI  - Essential mathematics for economic analysis\r\nAU  - Sydsaeter, Knut\r\nAU  - Hammond, Peter\r\nPB  - Pearson Education\r\nPY  - 2026\r\nSN  - 9781292755755\r\nET  - 7th edition\r\nU1  - Obligatorisk/Compulsory\r\nU3  - 777\r\nER  - \r\n'
      );
    }
    return new Response('Not Found', { status: 404 });
  };

  const biReqUrl = new URL(`${WORKER_URL}/books/pensum?inst=8241&code=EBA1181`);
  const biRes = await handlePublicPensum({
    request: new Request(biReqUrl, { method: 'GET' }),
    url: biReqUrl,
    env: makeEnv(),
    reply: makeReply(),
    fetchImpl: biFetch,
  });
  assert.equal(biRes.status, 200);
  assert.equal(biRes.headers.get('Cache-Control'), 'public, max-age=86400');
  const biBody = await biRes.json();
  assert.equal(biBody.ok, true);
  assert.equal(biBody.inst, '8241');
  assert.equal(biBody.school, 'BI Oslo');
  assert.equal(biBody.source, 'talis');
  assert.equal(biBody.officialLinks.readingListUrl, `https://binorway.rl.talis.com/lists/${biUuid}.html`);
  assert.equal(biBody.terms.length, 1);
  assert.equal(biBody.terms[0].books[0].isbn, '9781292755755');
  assert.equal(biBody.terms[0].books[0].author, 'Knut Sydsaeter & Peter Hammond');
  assert.equal(biBody.yearDiff.status, 'single_year');
  assert.ok(biUrls.some((u) => u.endsWith('/courses/eba1181.json')));
  assert.ok(biUrls.some((u) => u.endsWith('/courses/eba1180.json')));

  // 2) BI Talis search.json fallback when course JSON returns 404
  const searchUuid = '11111111-2222-3333-4444-555555555555';
  const searchParsed = parseBiSearchResults({
    lists: {
      results: [
        { title: 'EXC 34301 Wrong Course', link: 'http://readinglist.bi.edu/lists/99999999-9999-9999-9999-999999999999', timePeriodTitle: 'Academic year 2026-2027' },
        { title: 'EXC 3430 Fundamentals of Accounting', link: `http://readinglist.bi.edu/lists/${searchUuid}`, timePeriodTitle: 'Academic year 2026-2027', lastUpdated: '2026-05-01T00:00:00Z' },
      ],
    },
  }, ['exc3430']);
  assert.equal(searchParsed.length, 1);
  assert.equal(searchParsed[0].uuid, searchUuid);
  assert.equal(parseBiCourseRdf(null, 'exc3430').length, 0);

  // 3) Sikt Leganto: ignores ECFIN1000 false match, skips DRAFT without id, diffs 2026 vs 2025
  const legantoFetch = async (u) => {
    const s = String(u);
    if (s.includes('/courses?institution=uio&q=code~IN1000')) {
      return Response.json({
        course: [
          { id: 'bad1', code: 'UE_185_ECFIN1000_1_2026_HØST_1', year: '2026', term: [{ value: 'AUTUMN' }] },
          { id: 'draft27', code: 'UE_185_IN1000_1_2027_VÅR_1', year: '2027', term: [{ value: 'SPRING' }] },
          { id: 'c26', code: 'UE_185_IN1000_1_2026_HØST_1', year: '2026', term: [{ value: 'AUTUMN' }] },
          { id: 'c25', code: 'UE_185_IN1000_1_2025_HØST_1', year: '2025', term: [{ value: 'AUTUMN' }] },
        ],
      });
    }
    if (s.includes('/courses/draft27/reading-lists')) {
      return Response.json({ reading_list: [{ name: 'IN1000 V27', publishingStatus: { value: 'DRAFT' } }] });
    }
    if (s.includes('/courses/c26/reading-lists?')) {
      return Response.json({ reading_list: [{ id: 'rl26', last_modified_date: '2026-08-18T09:15:20Z' }] });
    }
    if (s.includes('/courses/c25/reading-lists?')) {
      return Response.json({ reading_list: [{ id: 'rl25', last_modified_date: '2025-08-10T09:00:00Z' }] });
    }
    if (s.includes('/reading-lists/rl26/citations')) {
      return Response.json({
        citation: [
          { section_info: { name: 'Bøker' }, metadata: { title: 'Python for everyone', author: 'Horstmann, Cay S.', isbn: '9781119638292', edition: '3/e', year: '[2019]', publisher: 'Wiley' } },
        ],
      });
    }
    if (s.includes('/reading-lists/rl25/citations')) {
      return Response.json({
        citation: [
          { section_info: { name: 'Bøker' }, metadata: { title: 'Python for everyone', author: 'Horstmann, Cay S.', isbn: '9781119638292', edition: '3/e', year: '[2019]', publisher: 'Wiley' } },
        ],
      });
    }
    throw new Error(`Unexpected Leganto URL: ${s}`);
  };

  const uioUrl = new URL(`${WORKER_URL}/books/pensum?inst=1110&code=IN1000`);
  const uioRes = await handlePublicPensum({
    request: new Request(uioUrl, { method: 'GET' }),
    url: uioUrl,
    env: makeEnv(),
    reply: makeReply(),
    fetchImpl: legantoFetch,
  });
  assert.equal(uioRes.status, 200);
  const uioBody = await uioRes.json();
  assert.equal(uioBody.source, 'leganto');
  assert.equal(uioBody.sourceLabel, 'Sikt Leganto (UiO)');
  assert.equal(uioBody.terms.length, 2);
  assert.equal(uioBody.terms[0].label, '2026 HØST');
  assert.equal(uioBody.terms[0].isCurrent, true);
  assert.equal(uioBody.terms[1].label, '2025 HØST');
  assert.equal(uioBody.terms[1].isCurrent, false);
  assert.equal(uioBody.yearDiff.status, 'unchanged');
  assert.equal(uioBody.yearDiff.summary, 'Samme pensumbøker som i 2025 HØST — trygt å kjøpe brukt!');

  // 4) NTNU fallback when Leganto has 0 published reading lists
  const ntnuFetch = async (u) => {
    if (String(u).includes('/courses?')) return Response.json({ course: [{ id: 'n1', code: 'UE_194_TDT4110_1_2026_HØST_1', year: '2026', term: [{ value: 'AUTUMN' }] }] });
    return Response.json({ reading_list: null });
  };
  const ntnuUrl = new URL(`${WORKER_URL}/books/pensum?inst=1150&code=TDT4110`);
  const ntnuRes = await handlePublicPensum({
    request: new Request(ntnuUrl, { method: 'GET' }),
    url: ntnuUrl,
    env: makeEnv(),
    reply: makeReply(),
    fetchImpl: ntnuFetch,
  });
  assert.equal(ntnuRes.status, 200);
  assert.equal(ntnuRes.headers.get('Cache-Control'), 'public, max-age=86400');
  const ntnuBody = await ntnuRes.json();
  assert.deepEqual(ntnuBody.terms, []);
  assert.equal(ntnuBody.yearDiff.status, 'none');
  assert.equal(ntnuBody.note, 'NTNU publiserer pensum direkte i emnebeskrivelsen / ved semesterstart.');
  assert.equal(ntnuBody.officialLinks.currentCurriculumUrl, 'https://www.ntnu.no/studier/emner/TDT4110/2026');
  assert.equal(ntnuBody.officialLinks.previousCurriculumUrl, 'https://www.ntnu.no/studier/emner/TDT4110/2025');

  // 5) Upstream 503 outage degrades silently with no-store
  const failFetch = async () => new Response('Service Unavailable', { status: 503 });
  const failUrl = new URL(`${WORKER_URL}/books/pensum?inst=1171&code=BE-111`);
  const failRes = await handlePublicPensum({
    request: new Request(failUrl, { method: 'GET' }),
    url: failUrl,
    env: makeEnv(),
    reply: makeReply(),
    fetchImpl: failFetch,
  });
  assert.equal(failRes.status, 200);
  assert.equal(failRes.headers.get('Cache-Control'), 'no-store');
  const failBody = await failRes.json();
  assert.equal(failBody.ok, true);
  assert.equal(failBody.degraded, true);
  assert.deepEqual(failBody.terms, []);
});

test('GET /books/pensum Edge Cache uses canonical 24h key without CORS/auth leakage, preserves per-origin ACAO, and never caches degraded errors', async () => {
  const store = new Map();
  const savedKeys = [];
  const savedResponses = [];
  const mockEdgeCache = {
    async match(req) {
      const key = typeof req === 'string' ? req : req.url;
      const entry = store.get(key);
      return entry ? entry.clone() : undefined;
    },
    async put(req, res) {
      const key = typeof req === 'string' ? req : req.url;
      savedKeys.push({ url: key, hasAuth: req instanceof Request ? req.headers.has('Authorization') : false });
      savedResponses.push(res.clone());
      store.set(key, res.clone());
    },
  };

  let upstreamCalls = 0;
  const origFetch = globalThis.fetch;
  const origCaches = globalThis.caches;
  try {
    globalThis.caches = { default: mockEdgeCache };
    globalThis.fetch = async (u) => {
      upstreamCalls += 1;
      const s = String(u);
      if (s.includes('code~FAIL-999')) return new Response('Down', { status: 503 });
      if (s.includes('/courses?institution=uia')) {
        return Response.json({ course: [{ id: 'uia26', code: 'UE_201_BE-111_1_2026_HØST_1', year: '2026', term: [{ value: 'AUTUMN' }] }] });
      }
      if (s.includes('/courses/uia26/reading-lists?')) {
        return Response.json({ reading_list: [{ id: 'rl1', last_modified_date: '2026-08-01T00:00:00Z' }] });
      }
      return Response.json({
        citation: [{ section_info: { name: 'Pensum' }, metadata: { title: 'Grunnleggende regnskap', author: 'Baksaas, Kjell Magne', isbn: '9788205607538', edition: '4. utgave', year: '2025' } }],
      });
    };

    const env = makeEnv();

    // 1) First request from ALLOWED_ORIGIN warms 24h Edge Cache
    const res1 = await worker.fetch(new Request(`${WORKER_URL}/books/pensum?inst=1171&code=BE-111`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN, Authorization: `Bearer ${VALID_TOKEN}` },
    }), env);
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
    assert.equal(res1.headers.get('Cache-Control'), 'public, max-age=86400');
    assertBaseSecurityHeaders(res1);
    const body1 = await res1.json();
    assert.equal(body1.terms.length, 1);
    assert.equal(body1.terms[0].books[0].isbn, '9788205607538');
    const callsAfterWarm = upstreamCalls;
    assert.equal(callsAfterWarm, 3);

    // Canonical cache key has NO auth and cached entry has NO ACAO
    assert.equal(savedKeys.length, 1);
    assert.equal(savedKeys[0].url, 'https://studyos.internal/books/pensum?inst=1171&code=BE-111');
    assert.equal(savedKeys[0].hasAuth, false);
    assert.equal(savedResponses[0].headers.get('Access-Control-Allow-Origin'), null);
    assert.equal(savedResponses[0].headers.get('Cache-Control'), 'public, max-age=86400');

    // 2) Second request from ALT_ORIGIN with lowercase code hits cache (0 extra upstream calls) and gets ALT_ORIGIN ACAO
    const res2 = await worker.fetch(new Request(`${WORKER_URL}/books/pensum?inst=1171&code=be-111`, {
      method: 'GET',
      headers: { Origin: ALT_ORIGIN },
    }), env);
    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get('Access-Control-Allow-Origin'), ALT_ORIGIN);
    assert.equal(res2.headers.get('Vary'), 'Origin');
    assert.equal(res2.headers.get('Cache-Control'), 'public, max-age=86400');
    assertBaseSecurityHeaders(res2);
    const body2 = await res2.json();
    assert.equal(body2.terms[0].books[0].isbn, '9788205607538');
    assert.equal(upstreamCalls, callsAfterWarm);

    // 3) Degraded upstream failure must NEVER be written into Edge Cache
    const degRes = await worker.fetch(new Request(`${WORKER_URL}/books/pensum?inst=1171&code=FAIL-999`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(degRes.status, 200);
    assert.equal(degRes.headers.get('Cache-Control'), 'no-store');
    const degBody = await degRes.json();
    assert.equal(degBody.degraded, true);
    assert.equal(savedKeys.length, 1, 'Degraded responses must never be cached');
  } finally {
    globalThis.fetch = origFetch;
    if (origCaches === undefined) delete globalThis.caches;
    else globalThis.caches = origCaches;
  }
});

test('GET /books/pensum regression: prototype-key guards (inst/code=constructor) and Leganto hyphen-fallback network failure degrades without caching', async () => {
  const store = new Map();
  const savedKeys = [];
  const mockEdgeCache = {
    async match(req) {
      const key = typeof req === 'string' ? req : req.url;
      const entry = store.get(key);
      return entry ? entry.clone() : undefined;
    },
    async put(req, res) {
      const key = typeof req === 'string' ? req : req.url;
      savedKeys.push(key);
      store.set(key, res.clone());
    },
  };

  const fetchedUrls = [];
  const origFetch = globalThis.fetch;
  const origCaches = globalThis.caches;
  try {
    globalThis.caches = { default: mockEdgeCache };
    globalThis.fetch = async (u) => {
      const s = String(u);
      fetchedUrls.push(s);
      if (s.startsWith('https://binorway.rl.talis.com/')) {
        return new Response('Not Found', { status: 404 });
      }
      if (s.includes('q=code~BE111')) {
        return Response.json({ course: [] });
      }
      if (s.includes('q=code~BE-111')) {
        throw new Error('simulated network failure on hyphen retry');
      }
      return new Response('Unexpected', { status: 500 });
    };

    const env = makeEnv();

    // 1) Prototype keys on inst must return 400 (never bypass INST_META guard)
    for (const badInst of ['constructor', 'toString', '__proto__']) {
      const res = await worker.fetch(new Request(`${WORKER_URL}/books/pensum?inst=${badInst}&code=EXPH0300`, {
        method: 'GET',
        headers: { Origin: ALLOWED_ORIGIN },
      }), env);
      assert.equal(res.status, 400, `Expected 400 for inst=${badInst}`);
      assertBaseSecurityHeaders(res);
    }
    assert.equal(fetchedUrls.length, 0, 'Prototype-key inst values must not trigger upstream fetches');

    // 2) BI code=constructor must NOT throw 500 via BI_SLUG_ALIASES prototype lookup
    assert.deepEqual(getBiSlugCandidates('constructor'), ['constructor']);
    const biRes = await worker.fetch(new Request(`${WORKER_URL}/books/pensum?inst=8241&code=constructor`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(biRes.status, 200);
    assertBaseSecurityHeaders(biRes);
    const biBody = await biRes.json();
    assert.equal(biBody.ok, true);
    assert.equal(biBody.inst, '8241');

    // 3) Leganto hyphen-fallback network failure must return degraded: true and NOT be cached
    const savedBeforeLeganto = savedKeys.length;
    const legRes = await worker.fetch(new Request(`${WORKER_URL}/books/pensum?inst=1171&code=BE111`, {
      method: 'GET',
      headers: { Origin: ALLOWED_ORIGIN },
    }), env);
    assert.equal(legRes.status, 200);
    assert.equal(legRes.headers.get('Cache-Control'), 'no-store');
    assertBaseSecurityHeaders(legRes);
    const legBody = await legRes.json();
    assert.equal(legBody.ok, true);
    assert.equal(legBody.degraded, true);
    assert.deepEqual(legBody.terms, []);
    assert.ok(fetchedUrls.some((u) => u.includes('q=code~BE111')));
    assert.ok(fetchedUrls.some((u) => u.includes('q=code~BE-111')));
    assert.equal(savedKeys.length, savedBeforeLeganto, 'Leganto hyphen-fallback failure must never be cached');
  } finally {
    globalThis.fetch = origFetch;
    if (origCaches === undefined) delete globalThis.caches;
    else globalThis.caches = origCaches;
  }
});

test('POST & GET /feedback supports up to 4 screenshots with combined byte cap and backward compat', async () => {
  const { handleFeedback } = await import('../../community/feedback.mjs');
  const rows = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          this._args = args;
          return this;
        },
        async run() {
          if (sql.includes('INSERT INTO user_feedback')) {
            const [id, profileId, nickname, category, message, pageContext, screenshotData, metaJson, createdAt] = this._args;
            rows.push({ id, profileId, nickname, category, message, pageContext, screenshotData, metaJson, status: 'open', createdAt });
          }
          return { meta: { changes: 1 } };
        },
        async first() {
          return { n: 0 };
        },
        async all() {
          return { results: rows };
        },
      };
    },
  };
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const shotA = 'data:image/webp;base64,' + 'A'.repeat(120);
  const shotB = 'data:image/png;base64,' + 'B'.repeat(120);

  // Rejects invalid screenshot format
  const badRes = await handleFeedback({
    request: new Request(`${WORKER_URL}/feedback`, { method: 'POST' }),
    path: '/feedback', db, me: { id: VALID_PROFILE_ID, nickname: 'Tester' }, isAdmin: true, now: 1700000000000,
    data: { category: 'bug', message: 'broken', screenshots: ['data:text/html;base64,AAAA'] },
    reply,
  });
  assert.equal(badRes.status, 400);

  // Accepts 2 valid screenshots and returns both via admin GET
  const okRes = await handleFeedback({
    request: new Request(`${WORKER_URL}/feedback`, { method: 'POST' }),
    path: '/feedback', db, me: { id: VALID_PROFILE_ID, nickname: 'Tester' }, isAdmin: true, now: 1700000000001,
    data: { category: 'bug', message: 'two shots', page: 'exercise:EXC 3420', screenshots: [shotA, shotB] },
    reply,
  });
  assert.equal(okRes.status, 201);
  const okBody = await okRes.json();
  assert.equal(okBody.item.screenshotCount, 2);

  const getRes = await handleFeedback({
    request: new Request(`${WORKER_URL}/feedback`, { method: 'GET' }),
    path: '/feedback', db, me: { id: VALID_PROFILE_ID, nickname: 'Tester' }, isAdmin: true, now: 1700000000002,
    data: {},
    reply,
  });
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json();
  assert.equal(getBody.items.length, 1);
  assert.equal(getBody.items[0].screenshotData, shotA);
  assert.deepEqual(getBody.items[0].screenshots, [shotA, shotB]);
});

test('POST /ai/tutor passes full active study context to Cloudflare AI fallback (never blind)', async () => {
  const { handleAi } = await import('../../community/ai.mjs');
  let capturedMessages = null;
  const db = {
    prepare() {
      return {
        bind() { return this; },
        async first() { return { used_count: 0, total: 0 }; },
        async run() { return { meta: { changes: 1 } }; },
      };
    },
  };
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const res = await handleAi({
    request: new Request(`${WORKER_URL}/ai/tutor`, { method: 'POST' }),
    path: '/ai/tutor',
    db,
    env: {
      AI: {
        async run(_model, opts) {
          capturedMessages = opts.messages;
          return { response: '**Correct** — nice work on the WS-PS curve!' };
        },
      },
    },
    me: { id: VALID_PROFILE_ID, nickname: 'Tester' },
    isAdmin: true,
    now: 1700000000000,
    data: {
      action: 'check',
      stream: false,
      courseCode: 'EXC 3420',
      context: '# Q1 WS-PS\nCheck markup impact on PS curve.',
      message: 'Check my working',
    },
    reply,
  });
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(capturedMessages));
  assert.ok(
    capturedMessages.some((m) => m.role === 'system' && String(m.content || '').includes('STUDY CONTEXT:') && String(m.content || '').includes('WS-PS')),
    'Cloudflare AI fallback must receive STUDY CONTEXT instead of empty string'
  );
});

test('GET /public/pulse returns aggregate-only live telemetry with Cache-Control and strict CORS', async () => {
  const env = makeEnv({
    DB: makeMockDb({
      async first(sql) {
        if (sql.includes('AS totalStudyMinutes')) {
          return {
            totalMembers: 108,
            totalStudyMinutes: 12480,
            totalCompleted: 1140,
            activeNow: 5,
            workingNow: 4,
          };
        }
        return null;
      },
      async all(sql) {
        if (sql.includes('TRIM(presence.activity)')) {
          return { results: [{ activity: 'EXC 3420', cnt: 3 }, { activity: 'EBA 1180', cnt: 1 }] };
        }
        if (sql.includes('FROM web_daily_visitors')) {
          return { results: [{ day: '2026-12-07', visitors: 42, signups: 6 }] };
        }
        return { results: [] };
      },
    }),
  });
  const res = await worker.fetch(new Request(`${WORKER_URL}/public/pulse`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=30');
  const body = await res.json();
  assert.equal(body.totalMembers, 108);
  assert.equal(body.activeNow, 5);
  assert.equal(body.workingNow, 4);
  assert.equal(body.totalStudyMinutes, 12480);
  assert.equal(body.totalCompleted, 1140);
  assert.deepEqual(body.activeSubjects, ['EXC 3420', 'EBA 1180']);
  assert.equal(Array.isArray(body.daily14), true);
  assert.equal(body.daily14.length, 14);
  assert.equal('ranks' in body, false);
  assert.equal('emails' in body, false);
});
