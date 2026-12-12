import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import worker from '../../community/worker.mjs';
import { handleAi, callCloudflareAi } from '../../community/ai.mjs';
import { handleFeedback, MAX_FEEDBACK_SHOTS, MAX_FEEDBACK_SHOTS_TOTAL_CHARS } from '../../community/feedback.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const WORKER_URL = 'https://api.studyos.no';
const WEB_ORIGIN = 'https://studyos.no';
const VALID_PROFILE_ID = '11111111-1111-4111-8111-111111111111';
const VALID_TOKEN = 'soc1_' + 'a'.repeat(64);

function makeReply() {
  return (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeAiDb() {
  return {
    prepare() {
      return {
        bind() { return this; },
        async first() { return { used_count: 0, total: 0 }; },
        async run() { return { meta: { changes: 1 } }; },
      };
    },
  };
}

function makeFeedbackDb() {
  const rows = [];
  return {
    rows,
    prepare(sql) {
      return {
        bind(...args) {
          this._args = args;
          return this;
        },
        async run() {
          if (sql.includes('INSERT INTO user_feedback')) {
            const [id, profileId, nickname, category, message, pageContext, screenshotData, metaJson, createdAt] = this._args;
            rows.push({
              id, profileId, nickname, category, message, pageContext,
              screenshotData, metaJson, status: 'open', createdAt,
            });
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
}

// ---------------------------------------------------------------------------
// 1. Cloudflare AI Fallback: No Duplicate Context
// ---------------------------------------------------------------------------
test('handleAi Cloudflare fallback embeds effectiveContext once without duplicating system messages', async () => {
  let capturedMessages = null;
  const uniqueSentinel = 'UNIQUE_SENTINEL_CONTEXT_ECON_WS_PS_9420';
  const largeContext = `# Problem\n${uniqueSentinel}\n` + 'Demand curve shift analysis. '.repeat(260);

  const res = await handleAi({
    request: new Request(`${WORKER_URL}/ai/tutor`, { method: 'POST' }),
    path: '/ai/tutor',
    db: makeAiDb(),
    env: {
      AI: {
        async run(_model, opts) {
          capturedMessages = opts.messages;
          return { response: 'Concise CF explanation.' };
        },
      },
    },
    me: { id: VALID_PROFILE_ID, nickname: 'Tester', major: '' },
    isAdmin: true,
    now: Date.parse('2026-12-06T10:00:00Z'),
    data: {
      action: 'hint',
      stream: false,
      courseCode: 'EXC 3420',
      context: largeContext,
      message: 'Give me a hint',
    },
    reply: makeReply(),
  });

  assert.equal(res.status, 200);
  assert.ok(Array.isArray(capturedMessages));

  const systemMsgs = capturedMessages.filter((m) => m.role === 'system');
  assert.equal(systemMsgs.length, 1, 'Should send exactly one system message when systemInstruction already embeds context');

  const combinedText = capturedMessages.map((m) => String(m.content || '')).join('\n');
  const occurrences = combinedText.split(uniqueSentinel).length - 1;
  assert.equal(occurrences, 1, 'Active study context must appear exactly once (never duplicated)');
  assert.ok(systemMsgs[0].content.includes('ACTIVE STUDY CONTEXT:'));
});

test('callCloudflareAi appends STUDY CONTEXT only when systemInstruction does not already contain it', async () => {
  const calls = [];
  const fakeAi = {
    async run(_model, opts) {
      calls.push(opts.messages);
      return { response: 'ok' };
    },
  };

  // Case A: systemInstruction lacks contextBlock -> should append STUDY CONTEXT system message
  await callCloudflareAi(fakeAi, 'You are a concise tutor.', 'Find NPV for C0=-100, C1=120.', [], 'Hint?');
  assert.equal(calls[0].filter((m) => m.role === 'system').length, 2);
  assert.equal(calls[0][1].content, 'STUDY CONTEXT:\nFind NPV for C0=-100, C1=120.');

  // Case B: systemInstruction already includes contextBlock -> should NOT append a duplicate
  await callCloudflareAi(
    fakeAi,
    'You are a concise tutor.\nACTIVE STUDY CONTEXT:\nFind NPV for C0=-100, C1=120.',
    'Find NPV for C0=-100, C1=120.',
    [],
    'Hint?'
  );
  assert.equal(calls[1].filter((m) => m.role === 'system').length, 1);
});

// ---------------------------------------------------------------------------
// 2. Feedback Multi-Screenshot (4 shots) & Worker Payload Limit
// ---------------------------------------------------------------------------
test('handleFeedback accepts 4 screenshots without legacy screenshot field and enforces combined 860k cap', async () => {
  const db = makeFeedbackDb();
  const makeShot = (ch, payloadLen) => `data:image/jpeg;base64,${ch.repeat(payloadLen)}`;
  // 4 shots * 212,000 chars each ≈ 848,092 chars (<= 860,000 cap)
  const fourShots = [
    makeShot('A', 212_000),
    makeShot('B', 212_000),
    makeShot('C', 212_000),
    makeShot('D', 212_000),
  ];

  // 4 shots WITHOUT legacy `screenshot` field
  const res4 = await handleFeedback({
    request: new Request(`${WORKER_URL}/feedback`, { method: 'POST' }),
    path: '/feedback',
    db,
    me: { id: VALID_PROFILE_ID, nickname: 'Tester' },
    isAdmin: true,
    now: 1700000000000,
    data: {
      category: 'bug',
      message: 'Four screenshots without legacy screenshot field',
      page: 'exercise:EXC 3460',
      screenshots: fourShots,
    },
    reply: makeReply(),
  });
  assert.equal(res4.status, 201);
  const body4 = await res4.json();
  assert.equal(body4.item.screenshotCount, 4);
  assert.equal(body4.item.hasScreenshot, true);

  // 4 shots WITH legacy `screenshot` duplicating shot 0 -> must NOT double-count shot 0
  const res4Legacy = await handleFeedback({
    request: new Request(`${WORKER_URL}/feedback`, { method: 'POST' }),
    path: '/feedback',
    db,
    me: { id: VALID_PROFILE_ID, nickname: 'Tester' },
    isAdmin: true,
    now: 1700000000001,
    data: {
      category: 'bug',
      message: 'Four screenshots plus legacy screenshot field',
      screenshots: fourShots,
      screenshot: fourShots[0],
    },
    reply: makeReply(),
  });
  assert.equal(res4Legacy.status, 201);
  const body4Legacy = await res4Legacy.json();
  assert.equal(body4Legacy.item.screenshotCount, 4);

  // Combined > 860,000 chars rejected cleanly with 400
  const overCapShots = [
    makeShot('A', 220_000),
    makeShot('B', 220_000),
    makeShot('C', 220_000),
    makeShot('D', 220_000),
  ];
  assert.ok(overCapShots.reduce((a, s) => a + s.length, 0) > MAX_FEEDBACK_SHOTS_TOTAL_CHARS);
  const resOver = await handleFeedback({
    request: new Request(`${WORKER_URL}/feedback`, { method: 'POST' }),
    path: '/feedback',
    db,
    me: { id: VALID_PROFILE_ID, nickname: 'Tester' },
    isAdmin: true,
    now: 1700000000002,
    data: { category: 'bug', message: 'Too large combined', screenshots: overCapShots },
    reply: makeReply(),
  });
  assert.equal(resOver.status, 400);
  const overBody = await resOver.json();
  assert.match(overBody.error, /650 KB|total/i);

  // More than 4 screenshots rejected cleanly with 400
  const fiveShots = [
    makeShot('A', 100),
    makeShot('B', 100),
    makeShot('C', 100),
    makeShot('D', 100),
    makeShot('E', 100),
  ];
  assert.ok(fiveShots.length > MAX_FEEDBACK_SHOTS);
  const res5 = await handleFeedback({
    request: new Request(`${WORKER_URL}/feedback`, { method: 'POST' }),
    path: '/feedback',
    db,
    me: { id: VALID_PROFILE_ID, nickname: 'Tester' },
    isAdmin: true,
    now: 1700000000003,
    data: { category: 'bug', message: 'Five shots', screenshots: fiveShots },
    reply: makeReply(),
  });
  assert.equal(res5.status, 400);
  const body5 = await res5.json();
  assert.match(body5.error, /up to 4 screenshots/i);
});

test('worker /feedback accepts payloads up to 1,150,000 bytes with a separate 1,900,000 byte progress sync limit', async () => {
  const tokenHashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(VALID_TOKEN));
  const tokenHash = [...new Uint8Array(tokenHashBuf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const fbRows = [];
  const fakeEnv = {
    WEB_ORIGIN,
    DB: {
      prepare(sql) {
        return {
          bind(...args) {
            this._args = args;
            return this;
          },
          async first() {
            if (sql.includes('FROM device_tokens') || sql.includes('FROM profiles')) {
              return {
                id: VALID_PROFILE_ID,
                nickname: 'Tester',
                primary_token_hash: tokenHash,
                session_created_at: Date.now(),
                tos_accepted_at: Date.now(),
                banned: 0,
              };
            }
            if (sql.includes('COUNT(*)')) return { n: 0 };
            return null;
          },
          async run() {
            if (sql.includes('INSERT INTO user_feedback')) fbRows.push(this._args);
            return { meta: { changes: 1 } };
          },
          async all() {
            return { results: [] };
          },
        };
      },
    },
  };

  // ~1.05 MB payload (4 shots ~848k + legacy screenshot ~212k = ~1.06M bytes) passes /feedback limit (<= 1,150,000)
  const shot = (ch) => `data:image/jpeg;base64,${ch.repeat(212_000)}`;
  const shots = [shot('A'), shot('B'), shot('C'), shot('D')];
  const fbPayload = JSON.stringify({
    category: 'bug',
    message: 'Four shots with legacy field',
    screenshots: shots,
    screenshot: shots[0],
  });
  assert.ok(fbPayload.length > 950_000 && fbPayload.length < 1_150_000);

  const fbRes = await worker.fetch(new Request(`${WORKER_URL}/feedback`, {
    method: 'POST',
    headers: {
      Origin: WEB_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: fbPayload,
  }), fakeEnv);
  assert.equal(fbRes.status, 201, '1.06 MB /feedback payload with 4 shots should succeed (not 413)');
  assert.equal(fbRows.length, 1);

  // > 1,150,000 bytes on /feedback -> 413
  const hugeFbPayload = JSON.stringify({ message: 'x'.repeat(1_160_000) });
  const hugeFbRes = await worker.fetch(new Request(`${WORKER_URL}/feedback`, {
    method: 'POST',
    headers: {
      Origin: WEB_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: hugeFbPayload,
  }), fakeEnv);
  assert.equal(hugeFbRes.status, 413);

  // Larger progress exports must not increase other endpoint limits.
  const hugeSyncPayload = JSON.stringify({ blob: 'x'.repeat(1_901_000) });
  const hugeSyncRes = await worker.fetch(new Request(`${WORKER_URL}/sync`, {
    method: 'POST',
    headers: {
      Origin: WEB_ORIGIN,
      Authorization: `Bearer ${VALID_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: hugeSyncPayload,
  }), fakeEnv);
  assert.equal(hugeSyncRes.status, 413, '/sync payload limit must remain strictly capped at 1,900,000 bytes');
});

// ---------------------------------------------------------------------------
// 3. Chrome Extension background.js: OsloMet Inspera URL
// ---------------------------------------------------------------------------
test('canvas-sync-extension/background.js maps OsloMet to https://inspera.oslomet.no/', () => {
  const bgSrc = fs.readFileSync(path.join(REPO_ROOT, 'canvas-sync-extension', 'background.js'), 'utf8');
  const match = bgSrc.match(/function examPortalUrlForSchool\(school\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, 'examPortalUrlForSchool function must exist in background.js');
  const fn = vm.runInNewContext(`(${match[0]})`);
  assert.equal(fn('OsloMet'), 'https://inspera.oslomet.no/');
  assert.equal(fn('UiO'), 'https://uio.inspera.no/');
  assert.equal(fn('NTNU'), 'https://ntnu.inspera.no/');
  assert.equal(fn('BI Oslo'), 'https://europe.wiseflow.net/');
});

// ---------------------------------------------------------------------------
// 4. Live Pad (snap.html) script syntax & behavior checks
// ---------------------------------------------------------------------------
test('app/public/snap.html inline script parses cleanly and implements pointercancel, rotation scaling, offline vs expired, snippet cleanup, and revealed MCQ sync', () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, 'app', 'public', 'snap.html'), 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length >= 1, 'snap.html should contain inline script');
  const scriptSrc = scripts[scripts.length - 1][1];

  // Verify zero syntax errors in snap.html inline JS
  assert.doesNotThrow(() => new vm.Script(scriptSrc, { filename: 'snap.html' }));

  // 1) pointercancel aborts cleanly via cancelActiveStroke (never finishActiveStroke)
  assert.match(scriptSrc, /inkCanvas\.addEventListener\('pointercancel',\s*cancelActiveStroke\)/);
  assert.doesNotMatch(scriptSrc, /inkCanvas\.addEventListener\('pointercancel',\s*finishActiveStroke\)/);

  // 2) cleanQuestionSnippet strips Canvas boilerplate & unwraps markdown links
  const cleanMatch = scriptSrc.match(/function cleanQuestionSnippet\(raw\)\s*\{[\s\S]*?\n      \}/);
  assert.ok(cleanMatch, 'cleanQuestionSnippet helper must exist');
  const cleanQuestionSnippet = vm.runInNewContext(`(${cleanMatch[0]})`);
  assert.equal(
    cleanQuestionSnippet('Open the original paper and answer Part 2, Question 1 in writing below.\n\n[Open paper in BI Canvas](https://canvas.bi.no/courses/2522/files/222372?wrap=1)'),
    'Open the original paper and answer Part 2, Question 1 in writing below.'
  );
  assert.equal(
    cleanQuestionSnippet('Compare [Norges Bank](https://norges-bank.no) policy with ECB.'),
    'Compare Norges Bank policy with ECB.'
  );
  assert.equal(
    cleanQuestionSnippet('Solve part (a). [Open paper in BI Canvas](https://canvas.bi.no/courses/2522/fil…'),
    'Solve part (a).'
  );

  // 3) isPermanentPairingError separates 403/404/410 from transient network / 5xx errors
  const errMatch = scriptSrc.match(/function isPermanentPairingError\(err\)\s*\{[\s\S]*?\n      \}/);
  assert.ok(errMatch, 'isPermanentPairingError helper must exist');
  const isPermanentPairingError = vm.runInNewContext(`(${errMatch[0]})`);
  assert.equal(isPermanentPairingError({ status: 404 }), true);
  assert.equal(isPermanentPairingError({ status: 403 }), true);
  assert.equal(isPermanentPairingError({ status: 410 }), true);
  assert.equal(isPermanentPairingError(new TypeError('Failed to fetch')), false);
  assert.equal(isPermanentPairingError({ status: 500 }), false);
  assert.equal(isPermanentPairingError({ status: 503 }), false);

  // 4) Polling cleared on permanent expiry; offline shows reconnecting message
  assert.match(scriptSrc, /clearInterval\(pollTimer\)/);
  assert.match(scriptSrc, /Pairing expired — scan a fresh QR code/);
  assert.match(scriptSrc, /Connection lost — reconnecting…/);

  // 5) Rotation scaling preserves stroke coordinates cleanly without double-scaling shared refs
  const scaleMatch = scriptSrc.match(/function scaleStrokeList\(list, sx, sy\)\s*\{[\s\S]*?\n      \}/);
  assert.ok(scaleMatch, 'scaleStrokeList helper must exist');
  const scaleStrokeList = vm.runInNewContext(`(function(){ function round2(n){return Math.round(n*100)/100;} return ${scaleMatch[0]}; })()`);
  const stroke = { tool: 'pen', pts: [[300, 350, 3.6], [600, 700, 3.6]] };
  // Pass duplicate reference (simulating strokes[] + undoStack) -> must scale ONCE
  scaleStrokeList([stroke, stroke], 1000 / 600, 460 / 700);
  assert.deepEqual(stroke.pts[0], [500, 230, 3.6]);
  assert.deepEqual(stroke.pts[1], [1000, 460, 3.6]);
  // Rotate back -> returns cleanly to original coordinates
  scaleStrokeList([stroke], 600 / 1000, 700 / 460);
  assert.deepEqual(stroke.pts[0], [300, 350, 3.6]);
  assert.deepEqual(stroke.pts[1], [600, 700, 3.6]);

  // 6) Revealed MCQ sync disables buttons & marks right/wrong
  assert.match(scriptSrc, /activeState\?\.revealed/);
  assert.match(scriptSrc, /activeState\?\.correctIndex/);
  assert.match(scriptSrc, /activeState\?\.selectedIndex/);
  assert.match(scriptSrc, /btn\.disabled = true/);
  assert.match(scriptSrc, /is-correct/);
  assert.match(scriptSrc, /is-wrong/);
});
