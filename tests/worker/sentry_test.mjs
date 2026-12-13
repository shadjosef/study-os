import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseSentryDsn,
  scrubSentryText,
  buildSentryEnvelope,
  reportWorkerError,
} from '../../community/sentry.mjs';
import worker from '../../community/worker.mjs';
import { PadRoomDO } from '../../community/pad_room_do.mjs';

const EU_DSN = 'https://321d7f53635f3b49a57c1fd4cd43d402@o4512527858335744.ingest.de.sentry.io/4512528376856656';
const EXPECTED_EU_ENDPOINT =
  'https://o4512527858335744.ingest.de.sentry.io/api/4512528376856656/envelope/?sentry_key=321d7f53635f3b49a57c1fd4cd43d402&sentry_version=7';
const ALLOWED_ORIGIN = 'https://studyos.no';
const WORKER_URL = 'https://study-os-community.example.workers.dev';

function withMockFetch(mockImpl, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockImpl;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      globalThis.fetch = originalFetch;
    });
}

function makeCtx() {
  const pending = [];
  const ctx = {
    pending,
    waitUntilCalls: 0,
    waitUntil(promise) {
      // Ensure caller did not destructure ctx.waitUntil and lose receiver binding
      assert.equal(this, ctx, 'ctx.waitUntil must preserve ctx receiver');
      ctx.waitUntilCalls += 1;
      pending.push(promise);
    },
  };
  return ctx;
}

// ---------------------------------------------------------------------------
// 1. parseSentryDsn
// ---------------------------------------------------------------------------
test('parseSentryDsn accepts valid Sentry EU DSN and constructs exact envelope endpoint', () => {
  const parsed = parseSentryDsn(`  ${EU_DSN}  `);
  assert.deepEqual(parsed, {
    dsn: EU_DSN,
    endpoint: EXPECTED_EU_ENDPOINT,
    publicKey: '321d7f53635f3b49a57c1fd4cd43d402',
    host: 'o4512527858335744.ingest.de.sentry.io',
    projectId: '4512528376856656',
  });
});

test('parseSentryDsn rejects http://, missing key, non-numeric projectId, query/password, and empty values', () => {
  const invalidDsns = [
    '',
    '   ',
    null,
    undefined,
    12345,
    'not-a-url',
    'http://321d7f53635f3b49a57c1fd4cd43d402@o4512527858335744.ingest.de.sentry.io/4512528376856656',
    'https://o4512527858335744.ingest.de.sentry.io/4512528376856656',
    'https://@o4512527858335744.ingest.de.sentry.io/4512528376856656',
    'https://321d7f53635f3b49a57c1fd4cd43d402:secret@o4512527858335744.ingest.de.sentry.io/4512528376856656',
    'https://321d7f53635f3b49a57c1fd4cd43d402@o4512527858335744.ingest.de.sentry.io/',
    'https://321d7f53635f3b49a57c1fd4cd43d402@o4512527858335744.ingest.de.sentry.io/abc',
    'https://321d7f53635f3b49a57c1fd4cd43d402@o4512527858335744.ingest.de.sentry.io/123abc',
    'https://321d7f53635f3b49a57c1fd4cd43d402@o4512527858335744.ingest.de.sentry.io/sub/4512528376856656',
    'https://321d7f53635f3b49a57c1fd4cd43d402@o4512527858335744.ingest.de.sentry.io/4512528376856656?foo=bar',
    'https://321d7f53635f3b49a57c1fd4cd43d402@o4512527858335744.ingest.de.sentry.io/4512528376856656#frag',
    'https://bad%20key@o4512527858335744.ingest.de.sentry.io/4512528376856656',
    `https://321d7f53635f3b49a57c1fd4cd43d402@o4512527858335744.ingest.de.sentry.io/4512528376856656\nX-Inject: 1`,
  ];

  for (const dsn of invalidDsns) {
    assert.equal(parseSentryDsn(dsn), null, `Expected invalid DSN to return null: ${String(dsn)}`);
  }
});

// ---------------------------------------------------------------------------
// 2. scrubSentryText
// ---------------------------------------------------------------------------
test('scrubSentryText strips query secrets, Bearer/JWT/soc1 tokens, emails, cookies, and IP addresses', () => {
  const sampleJwt = 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwiZW1haWwiOiJ0ZXN0QGJpLm5vIn0.signature_payload_abc123';
  const socToken = 'soc1_' + 'a1b2c3d4'.repeat(8);
  const raw = [
    `Failed callback https://studyos.no/auth/google?code=oauth_code_999&token=url_tok_888&key=api_k_777&proof=prf_666&secret=sec_555&pass=pw_444&course_code=EBA1181`,
    `Authorization: Bearer my_super_secret_bearer_token`,
    `Token ${socToken} and JWT ${sampleJwt}`,
    `User student.secret+1@bi.no from 203.0.113.42 and 2001:db8:85a3::8a2e:370:7334 and ::ffff:192.0.2.128`,
    `Cookie: sid=super_secret_cookie_val; theme=dark`,
    `Set-Cookie: auth_session=another_secret_cookie; HttpOnly; Secure`,
    `At 2026-12-01T21:59:45Z in worker.mjs:42:15`,
  ].join('\n');

  const scrubbed = scrubSentryText(raw, 4096);

  const forbidden = [
    'oauth_code_999',
    'url_tok_888',
    'api_k_777',
    'prf_666',
    'sec_555',
    'pw_444',
    'my_super_secret_bearer_token',
    socToken,
    sampleJwt,
    'student.secret+1@bi.no',
    '203.0.113.42',
    '2001:db8:85a3::8a2e:370:7334',
    '192.0.2.128',
    'super_secret_cookie_val',
    'another_secret_cookie',
  ];

  for (const secret of forbidden) {
    assert.equal(scrubbed.includes(secret), false, `Expected secret to be scrubbed: ${secret}`);
  }

  // Safe operational context should be preserved
  assert.ok(scrubbed.includes('course_code=EBA1181'), 'Benign course_code query param should remain readable');
  assert.ok(scrubbed.includes('2026-12-01T21:59:45Z'), 'ISO timestamp must not be misclassified as IPv6');
  assert.ok(scrubbed.includes('worker.mjs:42:15'), 'Stack line:col must not be misclassified as IPv6');
});

test('scrubSentryText caps length safely and handles null/undefined', () => {
  assert.equal(scrubSentryText(null), '');
  assert.equal(scrubSentryText(undefined), '');

  const huge = 'x'.repeat(50_000);
  const cappedDefault = scrubSentryText(huge);
  assert.equal(cappedDefault.length, 1024);
  assert.ok(cappedDefault.endsWith('…'));

  const cappedCustom = scrubSentryText('abcdefghijklmnopqrstuvwxyz0123456789', 20);
  assert.equal(cappedCustom.length, 20);
  assert.ok(cappedCustom.endsWith('…'));
});

// ---------------------------------------------------------------------------
// 3. buildSentryEnvelope
// ---------------------------------------------------------------------------
test('buildSentryEnvelope produces valid 3-line NDJSON with reversed stack frames and scrubbed PII', () => {
  const err = new TypeError(
    'Failed for ada.secret@example.edu with Bearer top_secret_bearer and soc1_deadbeef01234567 from 198.51.100.23 at https://studyos.no/auth?code=leak_code&token=leak_token Cookie: sid=cookie_leak_1'
  );
  err.stack = [
    'TypeError: Failed for ada.secret@example.edu ...',
    '    at innerCrash (https://worker.example/community/auth.mjs?token=stack_tok_leak:12:9)',
    '    at async handlePublicAuth (file:///app/community/auth.mjs:88:17)',
    '    at Object.fetch (file:///app/community/worker.mjs:455:5)',
  ].join('\n');

  const request = new Request(
    `${WORKER_URL}/auth/google?code=url_code_leak&token=soc1_url_token_leak#secret_hash`,
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer hdr_bearer_leak',
        Cookie: 'session=hdr_cookie_leak; prefs=1',
        'CF-Connecting-IP': '203.0.113.99',
        'X-Forwarded-For': '203.0.113.99',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: 'body_email@bi.no', password: 'body_secret_password' }),
    }
  );

  const envelope = buildSentryEnvelope(err, {
    dsn: EU_DSN,
    request,
    route: '/auth/google?code=route_code_leak',
    release: 'study-os@2026.12.01',
    environment: 'staging',
    tags: {
      feature: 'oauth',
      debug: 'seen alice@bi.no token=tag_tok_leak',
      cookie: 'dropped_cookie_tag',
      authorization: 'dropped_auth_tag',
      ip: '198.51.100.7',
    },
  });

  // Exact 3-line NDJSON format
  const lines = envelope.split('\n');
  assert.equal(lines.length, 3, 'Envelope must be exactly 3 NDJSON lines');

  const envHeader = JSON.parse(lines[0]);
  const itemHeader = JSON.parse(lines[1]);
  const event = JSON.parse(lines[2]);

  assert.match(envHeader.event_id, /^[0-9a-f]{32}$/);
  assert.ok(!Number.isNaN(Date.parse(envHeader.sent_at)), 'sent_at must be valid ISO timestamp');
  assert.equal(envHeader.dsn, EU_DSN);

  assert.deepEqual(itemHeader, {
    type: 'event',
    content_type: 'application/json',
  });

  assert.equal(event.event_id, envHeader.event_id);
  assert.equal(event.platform, 'javascript');
  assert.equal(event.level, 'error');
  assert.equal(event.environment, 'staging');
  assert.equal(event.release, 'study-os@2026.12.01');
  assert.equal(event.user, undefined);

  // Request must ONLY contain method + origin+pathname (no query, headers, cookies, body, or IP)
  assert.deepEqual(event.request, {
    method: 'POST',
    url: `${WORKER_URL}/auth/google`,
  });

  // Tags must include runtime + scrubbed route and drop sensitive keys
  assert.equal(event.tags.runtime, 'cloudflare-workers');
  assert.equal(event.tags.route, '/auth/google');
  assert.equal(event.tags.feature, 'oauth');
  assert.equal(event.tags.cookie, undefined);
  assert.equal(event.tags.authorization, undefined);
  assert.equal(event.tags.ip, undefined);

  // Stack frames must be reversed bottom-to-top per Sentry spec
  assert.equal(event.exception.values.length, 1);
  const exc = event.exception.values[0];
  assert.equal(exc.type, 'TypeError');
  const frames = exc.stacktrace.frames;
  assert.equal(frames.length, 3);
  assert.equal(frames[0].function, 'Object.fetch');
  assert.equal(frames[0].filename, 'file:///app/community/worker.mjs');
  assert.equal(frames[0].lineno, 455);
  assert.equal(frames[0].colno, 5);
  assert.equal(frames[1].function, 'handlePublicAuth');
  assert.equal(frames[1].lineno, 88);
  assert.equal(frames[2].function, 'innerCrash');
  assert.equal(frames[2].filename, 'https://worker.example/community/auth.mjs');
  assert.equal(frames[2].lineno, 12);
  assert.equal(frames[2].colno, 9);

  // Zero PII anywhere in the serialized envelope
  const leakedSecrets = [
    'ada.secret@example.edu',
    'top_secret_bearer',
    'soc1_deadbeef01234567',
    '198.51.100.23',
    'leak_code',
    'leak_token',
    'cookie_leak_1',
    'stack_tok_leak',
    'url_code_leak',
    'soc1_url_token_leak',
    'secret_hash',
    'hdr_bearer_leak',
    'hdr_cookie_leak',
    '203.0.113.99',
    'body_email@bi.no',
    'body_secret_password',
    'route_code_leak',
    'alice@bi.no',
    'tag_tok_leak',
    'dropped_cookie_tag',
    'dropped_auth_tag',
    '198.51.100.7',
  ];
  for (const secret of leakedSecrets) {
    assert.equal(envelope.includes(secret), false, `Envelope must NOT contain leaked PII: ${secret}`);
  }
});

test('buildSentryEnvelope defaults environment to production and handles non-Error values safely', () => {
  const envelope = buildSentryEnvelope('plain string crash with alice@bi.no', {
    dsn: EU_DSN,
    route: '/sync',
  });
  const [, , eventStr] = envelope.split('\n');
  const event = JSON.parse(eventStr);
  assert.equal(event.environment, 'production');
  assert.equal(event.tags.runtime, 'cloudflare-workers');
  assert.equal(event.tags.route, '/sync');
  assert.equal(event.exception.values[0].type, 'Error');
  assert.equal(event.exception.values[0].value.includes('alice@bi.no'), false);
  assert.deepEqual(event.exception.values[0].stacktrace.frames, []);
});

// ---------------------------------------------------------------------------
// 4. reportWorkerError
// ---------------------------------------------------------------------------
test('reportWorkerError is a clean no-op when SENTRY_DSN is absent or invalid', async () => {
  let fetchCalls = 0;
  await withMockFetch(
    async () => {
      fetchCalls += 1;
      return new Response('ok', { status: 200 });
    },
    async () => {
      const ctx = makeCtx();
      const resMissing = await reportWorkerError(new Error('boom'), {}, ctx, { route: '/sync' });
      const resInvalid = await reportWorkerError(
        new Error('boom'),
        { SENTRY_DSN: 'http://insecure@sentry.io/123' },
        ctx,
        { route: '/sync' }
      );
      assert.equal(resMissing, false);
      assert.equal(resInvalid, false);
      assert.equal(fetchCalls, 0);
      assert.equal(ctx.waitUntilCalls, 0);
    }
  );
});

test('reportWorkerError invokes ctx.waitUntil and posts envelope to exact EU endpoint', async () => {
  const calls = [];
  await withMockFetch(
    async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
    },
    async () => {
      const ctx = makeCtx();
      const req = new Request(`${WORKER_URL}/sync?token=secret_q_tok`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer soc1_secret_auth',
          Cookie: 'sid=secret_cookie',
          'CF-Connecting-IP': '198.51.100.44',
        },
      });
      const promise = reportWorkerError(
        new Error('D1 query timeout for student@bi.no'),
        { SENTRY_DSN: EU_DSN, SENTRY_ENVIRONMENT: 'production' },
        ctx,
        { request: req, route: '/sync' }
      );

      assert.equal(ctx.waitUntilCalls, 1);
      assert.equal(ctx.pending[0], promise);
      const sent = await promise;
      assert.equal(sent, true);

      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, EXPECTED_EU_ENDPOINT);
      assert.equal(calls[0].init.method, 'POST');
      assert.equal(calls[0].init.headers['Content-Type'], 'application/x-sentry-envelope');
      assert.ok(calls[0].init.signal instanceof AbortSignal);

      const lines = calls[0].init.body.split('\n');
      assert.equal(lines.length, 3);
      const event = JSON.parse(lines[2]);
      assert.equal(event.request.url, `${WORKER_URL}/sync`);
      assert.equal(calls[0].init.body.includes('secret_q_tok'), false);
      assert.equal(calls[0].init.body.includes('soc1_secret_auth'), false);
      assert.equal(calls[0].init.body.includes('secret_cookie'), false);
      assert.equal(calls[0].init.body.includes('198.51.100.44'), false);
      assert.equal(calls[0].init.body.includes('student@bi.no'), false);
    }
  );
});

test('reportWorkerError swallows network failures, Sentry 500s, and timeout aborts gracefully', async () => {
  // Network rejection
  await withMockFetch(
    async () => {
      throw new TypeError('Network unreachable');
    },
    async () => {
      const ctx = makeCtx();
      const ok = await reportWorkerError(new Error('crash'), { SENTRY_DSN: EU_DSN }, ctx);
      assert.equal(ok, false);
      assert.equal(ctx.waitUntilCalls, 1);
    }
  );

  // Upstream Sentry 500
  await withMockFetch(
    async () => new Response('Sentry down', { status: 500 }),
    async () => {
      const ctx = makeCtx();
      const ok = await reportWorkerError(new Error('crash'), { SENTRY_DSN: EU_DSN }, ctx);
      assert.equal(ok, false);
    }
  );

  // AbortController timeout
  let aborted = false;
  await withMockFetch(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          aborted = true;
          reject(new DOMException('Aborted', 'AbortError'));
        });
      }),
    async () => {
      const ctx = makeCtx();
      const ok = await reportWorkerError(
        new Error('crash'),
        { SENTRY_DSN: EU_DSN },
        ctx,
        { timeoutMs: 25 }
      );
      assert.equal(ok, false);
      assert.equal(aborted, true);
    }
  );
});

// ---------------------------------------------------------------------------
// 5. End-to-End worker.fetch Integration (5xx reported, 4xx never reported)
// ---------------------------------------------------------------------------
test('worker.fetch reports unhandled 5xx crashes (including delegated handlers) via waitUntil while keeping clean CORS 500 response', async () => {
  const sentryPosts = [];
  await withMockFetch(
    async (url, init) => {
      sentryPosts.push({ url, init });
      return new Response('{}', { status: 200 });
    },
    async () => {
      const crashingDb = {
        prepare() {
          const stmt = {
            bind() { return stmt; },
            async first() { throw new Error('D1_ERROR for student@bi.no token=soc1_secret123'); },
            async all() { throw new Error('D1_ERROR for student@bi.no token=soc1_secret123'); },
            async run() { throw new Error('D1_ERROR for student@bi.no token=soc1_secret123'); },
          };
          return stmt;
        },
      };
      const env = {
        WEB_ORIGIN: ALLOWED_ORIGIN,
        SENTRY_DSN: EU_DSN,
        DB: crashingDb,
      };

      // Case A: Direct handler in worker.mjs (/leaderboard/public)
      const ctxA = makeCtx();
      const resA = await worker.fetch(
        new Request(`${WORKER_URL}/leaderboard/public?token=query_secret_1`, {
          method: 'GET',
          headers: {
            Origin: ALLOWED_ORIGIN,
            Cookie: 'sid=cookie_secret_1',
            'CF-Connecting-IP': '203.0.113.10',
          },
        }),
        env,
        ctxA
      );
      assert.equal(resA.status, 500);
      assert.equal(resA.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
      assert.equal(resA.headers.get('X-Content-Type-Options'), 'nosniff');
      assert.deepEqual(await resA.json(), { error: 'Internal server error.' });
      assert.equal(ctxA.waitUntilCalls, 1);
      await Promise.all(ctxA.pending);

      // Case B: Delegated async handler (GET /courses -> handleCourses)
      const ctxB = makeCtx();
      const resB = await worker.fetch(
        new Request(`${WORKER_URL}/courses?code=query_secret_2`, {
          method: 'GET',
          headers: { Origin: ALLOWED_ORIGIN },
        }),
        env,
        ctxB
      );
      assert.equal(resB.status, 500);
      assert.equal(resB.headers.get('Access-Control-Allow-Origin'), ALLOWED_ORIGIN);
      assert.deepEqual(await resB.json(), { error: 'Internal server error.' });
      assert.equal(ctxB.waitUntilCalls, 1);
      await Promise.all(ctxB.pending);

      assert.equal(sentryPosts.length, 2);
      assert.equal(sentryPosts[0].url, EXPECTED_EU_ENDPOINT);
      assert.equal(sentryPosts[1].url, EXPECTED_EU_ENDPOINT);

      const evA = JSON.parse(sentryPosts[0].init.body.split('\n')[2]);
      assert.equal(evA.tags.route, '/leaderboard/public');
      assert.equal(evA.request.url, `${WORKER_URL}/leaderboard/public`);
      assert.equal(sentryPosts[0].init.body.includes('query_secret_1'), false);
      assert.equal(sentryPosts[0].init.body.includes('cookie_secret_1'), false);
      assert.equal(sentryPosts[0].init.body.includes('203.0.113.10'), false);
      assert.equal(sentryPosts[0].init.body.includes('student@bi.no'), false);
      assert.equal(sentryPosts[0].init.body.includes('soc1_secret123'), false);

      const evB = JSON.parse(sentryPosts[1].init.body.split('\n')[2]);
      assert.equal(evB.tags.route, '/courses');
      assert.equal(evB.request.url, `${WORKER_URL}/courses`);
      assert.equal(sentryPosts[1].init.body.includes('query_secret_2'), false);
    }
  );
});

test('worker.fetch never reports expected 4xx client errors to Sentry', async () => {
  let sentryCalls = 0;
  await withMockFetch(
    async () => {
      sentryCalls += 1;
      return new Response('{}', { status: 200 });
    },
    async () => {
      const env = {
        WEB_ORIGIN: ALLOWED_ORIGIN,
        SENTRY_DSN: EU_DSN,
        DB: {
          prepare() {
            const stmt = {
              bind() { return stmt; },
              async first() { return null; },
              async all() { return { results: [] }; },
              async run() { return { meta: { changes: 0 } }; },
            };
            return stmt;
          },
        },
      };
      const ctx = makeCtx();

      // 403 bad origin
      const r403 = await worker.fetch(
        new Request(`${WORKER_URL}/auth/config`, { headers: { Origin: 'https://evil.example' } }),
        env,
        ctx
      );
      assert.equal(r403.status, 403);

      // 405 bad method
      const r405 = await worker.fetch(
        new Request(`${WORKER_URL}/profile`, { method: 'DELETE', headers: { Origin: ALLOWED_ORIGIN } }),
        env,
        ctx
      );
      assert.equal(r405.status, 405);

      // 400 malformed JSON
      const r400 = await worker.fetch(
        new Request(`${WORKER_URL}/join`, {
          method: 'POST',
          headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
          body: '{broken',
        }),
        env,
        ctx
      );
      assert.equal(r400.status, 400);

      // 413 oversized payload
      const r413 = await worker.fetch(
        new Request(`${WORKER_URL}/join`, {
          method: 'POST',
          headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json', 'Content-Length': '9999999' },
          body: '{}',
        }),
        env,
        ctx
      );
      assert.equal(r413.status, 413);

      // 401 missing token
      const r401 = await worker.fetch(
        new Request(`${WORKER_URL}/profile`, { method: 'GET', headers: { Origin: ALLOWED_ORIGIN } }),
        env,
        ctx
      );
      assert.equal(r401.status, 401);

      await Promise.all(ctx.pending);
      assert.equal(sentryCalls, 0, '4xx client responses must never trigger Sentry reports');
      assert.equal(ctx.waitUntilCalls, 0);
    }
  );
});

test('PadRoomDO.fetch reports unexpected errors to Sentry EU with component tag and returns 500 JSON', async () => {
  const posts = [];
  await withMockFetch(
    async (url, init) => {
      posts.push({ url, init });
      return new Response('{}', { status: 200 });
    },
    async () => {
      const ctx = makeCtx();
      const doInst = new PadRoomDO(ctx, { SENTRY_DSN: EU_DSN, CF_VERSION_METADATA: { id: 'ver-123' } });
      doInst._handleFetch = async () => {
        throw new Error('PadRoomDO storage fault for alice@bi.no');
      };
      const res = await doInst.fetch(new Request('https://pad-room.internal/state', { method: 'GET' }));
      assert.equal(res.status, 500);
      assert.deepEqual(await res.json(), { error: 'Internal server error.' });
      assert.equal(ctx.waitUntilCalls, 1);
      await Promise.all(ctx.pending);
      assert.equal(posts.length, 1);
      assert.equal(posts[0].url, EXPECTED_EU_ENDPOINT);
      const ev = JSON.parse(posts[0].init.body.split('\n')[2]);
      assert.equal(ev.release, 'ver-123');
      assert.equal(ev.tags.component, 'pad-room-do');
      assert.equal(ev.tags.route, '/state');
      assert.equal(posts[0].init.body.includes('alice@bi.no'), false);
    }
  );
});
