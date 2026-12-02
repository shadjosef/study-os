import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAi, globalDailyLimitFor } from '../../community/ai.mjs';

function makeAiDb({ userUsed = 0, globalUsed = 0 } = {}) {
  let u = userUsed;
  let g = globalUsed;
  return {
    get state() { return { userUsed: u, globalUsed: g }; },
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes('SUM(used_count)')) return { total: g };
              if (sql.includes('SELECT used_count FROM ai_usage')) return { used_count: u };
              return null;
            },
            async run() {
              if (sql.includes('INSERT INTO ai_usage')) {
                const limit = args[3];
                if (u >= limit) return { meta: { changes: 0 } };
                u += 1;
                g += 1;
                return { meta: { changes: 1 } };
              }
              if (sql.includes('UPDATE ai_usage SET used_count = MAX(0, used_count - 1)')) {
                if (u > 0) u -= 1;
                if (g > 0) g -= 1;
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            },
          };
        },
      };
    },
  };
}

function makeReply() {
  return (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('globalDailyLimitFor parses default, custom bounds, and explicit disable (0)', () => {
  assert.equal(globalDailyLimitFor({}), 2500);
  assert.equal(globalDailyLimitFor({ AI_GLOBAL_DAILY_LIMIT: '1200' }), 1200);
  assert.equal(globalDailyLimitFor({ AI_GLOBAL_DAILY_LIMIT: '0' }), 0);
  assert.equal(globalDailyLimitFor({ AI_GLOBAL_DAILY_LIMIT: '10' }), 2500);
  assert.equal(globalDailyLimitFor({ AI_GLOBAL_DAILY_LIMIT: 'bad' }), 2500);
});

test('global daily AI cap degrades gracefully to Cloudflare Workers AI when cap is reached for non-admins', async () => {
  const db = makeAiDb({ userUsed: 2, globalUsed: 500 });
  let cfCalled = 0;
  const origFetch = globalThis.fetch;
  let geminiFetchCalled = 0;
  globalThis.fetch = async () => {
    geminiFetchCalled += 1;
    throw new Error('Should not call paid Gemini API when global cap is reached');
  };
  try {
    const res = await handleAi({
      request: new Request('https://api.studyos.no/ai/tutor', { method: 'POST' }),
      path: '/ai/tutor',
      db,
      env: {
        GEMINI_API_KEY: 'AIzaSyTestFakeKey1234567890',
        AI_GLOBAL_DAILY_LIMIT: '500',
        AI: {
          async run() {
            cfCalled += 1;
            return { response: 'Fallback CF answer' };
          },
        },
      },
      me: { id: 'student-1', major: '' },
      isAdmin: false,
      now: Date.parse('2026-12-02T10:00:00Z'),
      data: { action: 'chat', message: 'Explain NPV briefly', stream: true },
      reply: makeReply(),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.provider, 'cloudflare');
    assert.equal(body.reply, 'Fallback CF answer');
    assert.equal(cfCalled, 1);
    assert.equal(geminiFetchCalled, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('global daily AI cap returns 429 and refunds per-user quota when no CF fallback exists, while never throttling admins', async () => {
  const db = makeAiDb({ userUsed: 3, globalUsed: 500 });
  const res = await handleAi({
    request: new Request('https://api.studyos.no/ai/tutor', { method: 'POST' }),
    path: '/ai/tutor',
    db,
    env: {
      GEMINI_API_KEY: 'AIzaSyTestFakeKey1234567890',
      AI_GLOBAL_DAILY_LIMIT: '500',
    },
    me: { id: 'student-2', major: '' },
    isAdmin: false,
    now: Date.parse('2026-12-02T10:05:00Z'),
    data: { action: 'chat', message: 'Explain IRR' },
    reply: makeReply(),
  });
  assert.equal(res.status, 429);
  const body = await res.json();
  assert.match(body.error, /Daily community AI capacity reached/);
  assert.equal(db.state.userUsed, 3, 'Per-user usage should be refunded on global cap 429');

  // Admin status exposes globalUsed and globalLimit; non-admin does not
  const adminStatus = await handleAi({
    request: new Request('https://api.studyos.no/ai/status', { method: 'GET' }),
    path: '/ai/status',
    db,
    env: { GEMINI_API_KEY: 'AIzaSyTestFakeKey1234567890', AI_GLOBAL_DAILY_LIMIT: '500' },
    me: { id: 'admin-1' },
    isAdmin: true,
    now: Date.parse('2026-12-02T10:05:00Z'),
    data: {},
    reply: makeReply(),
  });
  const adminJson = await adminStatus.json();
  assert.equal(adminJson.globalUsed, 500);
  assert.equal(adminJson.globalLimit, 500);

  const userStatus = await handleAi({
    request: new Request('https://api.studyos.no/ai/status', { method: 'GET' }),
    path: '/ai/status',
    db,
    env: { GEMINI_API_KEY: 'AIzaSyTestFakeKey1234567890', AI_GLOBAL_DAILY_LIMIT: '500' },
    me: { id: 'student-2' },
    isAdmin: false,
    now: Date.parse('2026-12-02T10:05:00Z'),
    data: {},
    reply: makeReply(),
  });
  const userJson = await userStatus.json();
  assert.equal(userJson.globalUsed, undefined);
});
