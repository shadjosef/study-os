import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { handleFeedback } from '../../community/feedback.mjs';
import { callGemini } from '../../community/ai.mjs';
import analytics from '../../app/public/js/core/analytics.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('feedback.mjs preserves expanded diagnostic triage metadata and stays valid JSON', async () => {
  const inserted = [];
  const fakeDb = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() { return { n: 0 }; },
            async run() { inserted.push({ sql, args }); return { meta: { changes: 1 } }; },
            async all() { return { results: [] }; },
          };
        },
      };
    },
  };
  let statusCode = 200;
  let body = null;
  const reply = (payload, code = 200) => { body = payload; statusCode = code; return payload; };

  await handleFeedback({
    request: { method: 'POST' },
    path: '/feedback',
    db: fakeDb,
    me: { id: 'p-1', nickname: 'Tester' },
    isAdmin: true,
    now: 1_796_640_000_000,
    data: {
      category: 'bug',
      message: 'Figure is cropped cleanly now',
      page: 'exercise:EXC 3420',
      meta: {
        courseId: 'econ-2522',
        courseCode: 'EXC 3420',
        collectionId: 'thomas-222372',
        questionId: 'econ-2522:E-THOMAS-222372-3-D',
        questionTitle: 'Autumn 2026 (SØK 9420) · Part 3 · (d)',
        questionIndex: '17/18',
        kind: 'written',
        mode: 'exam',
        examStyle: 'guided',
        retryMode: 'retry_failed',
        questionStatus: 'revisit',
        attemptCount: '2',
        readerTab: 'task',
        splitRatio: 'wide-left',
        pdfSource: 'Autumn 2026 SOK9420 Exam',
        pdfPage: '9',
        pdfZoom: '100%',
        aiModel: 'Gemini 4 Hydrogen',
        aiFallback: 'Gemini 4 Hydrogen -> Gemini 2.5 Flash (rate-limited (429))',
        aiThinking: 'minimal',
        aiByok: 'none',
        padPaired: 'online',
        hostMode: 'desktop',
        lang: 'en',
        clientTime: '2026-12-07T11:45:00.000Z',
        timezone: 'Europe/Oslo',
        viewport: '1879x930',
        theme: 'light',
      },
    },
    reply,
  });

  assert.equal(statusCode, 201);
  assert.equal(body.ok, true);
  assert.equal(inserted.length, 1);
  const metaJson = inserted[0].args[7];
  const parsed = JSON.parse(metaJson);
  assert.equal(parsed.questionIndex, '17/18');
  assert.equal(parsed.readerTab, 'task');
  assert.equal(parsed.pdfPage, '9');
  assert.equal(parsed.timezone, 'Europe/Oslo');
  assert.equal(parsed.aiModel, 'Gemini 4 Hydrogen');
  assert.equal(parsed.hostMode, 'desktop');
});

test('community/ai.mjs reports fallbackFrom and fallbackReason when Hydrogen falls back', async () => {
  const origFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls++;
    const u = String(url);
    if (u.includes('gemini-4-hydrogen') || u.includes('gemini-3.8-flash')) {
      return new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'retry-after': '0.01' },
      });
    }
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: 'Clear economics explanation.' }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const res = await callGemini('AIzaFakeKey1234567890', 'sys', '', [], 'explain MRS=MRT', { thinking: 'minimal' });
    assert.equal(res.modelId, 'gemini-2.5-flash');
    assert.equal(res.fallbackFrom, 'Gemini 4 Hydrogen');
    assert.equal(res.fallbackReason, 'rate-limited (429)');
    assert.ok(calls >= 5, 'Should retry Hydrogen before falling back');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('CSS and JS regression guards: no 260px PDF zoom clamp, prompt-first, Shift+Enter, clean retry MCQ & no duplicate Live Pad', () => {
  const css = fs.readFileSync(path.join(ROOT, 'app/public/styles.css'), 'utf8');
  assert.ok(!css.includes('.runner-context-card .pdf-figure img {\n  max-height: 260px'), 'Must not clamp zoomable PDF figure images to 260px');
  assert.ok(!css.includes('.runner-context-card .pdf-figure-inline-local .pdf-zoom-page canvas {\n  max-height: 260px'), 'Must not clamp zoomable PDF canvases to 260px');
  assert.ok(css.includes('.ai-codex-pane.is-compact-bar .ai-ctx-label'), 'Compact Adamlite bar should prevent Context/Hydrogen collision');

  const runnerJs = fs.readFileSync(path.join(ROOT, 'app/public/js/runner.js'), 'utf8');
  assert.ok(runnerJs.includes('illustrated (?:above|below)'), 'Visual auto-expand regex must detect illustrated above/below');
  assert.ok(runnerJs.includes('isAlreadyGraded'), 'Retry MCQ must not pre-select graded revisit/done savedChoice');
  assert.ok(runnerJs.includes('(e.metaKey || e.ctrlKey || e.shiftKey) && !e.altKey && e.key === \'Enter\''), 'Shift+Enter must trigger reveal/submit');
  assert.ok(runnerJs.includes('livePadPillVisible ? \'Pad Tools\''), 'Draft media menu must not duplicate Live Pad label');

  const tutorHtml = fs.readFileSync(path.join(ROOT, 'app/public/index.html'), 'utf8');
  assert.ok(tutorHtml.includes('id="tutor-copy-live-exercise"'), 'Tutor modal must offer Web/Phone AI live question copy');
  assert.ok(tutorHtml.includes('Browser AI chats cannot connect to local MCP servers'), 'Tutor modal must clarify Web AI vs Desktop MCP');
});

test('econ-2522 bank.json has figure-only crops on Autumn 2026 & Spring 2026 visual items and clean captions', (t) => {
  const bankPath = path.join(ROOT, 'data/courses/econ-2522/bank.json');
  if (!fs.existsSync(bankPath)) {
    t.skip('Private local data/courses/econ-2522/bank.json is gitignored in public CI');
    return;
  }
  const bank = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
  const byId = Object.fromEntries(bank.questions.map((q) => [q.id, q]));

  // Q6 & Q9 MCQ figures
  assert.equal(byId['econ-2522:E-THOMAS-222372-1-6'].contextAssets?.[0]?.page, 4);
  assert.equal(byId['econ-2522:E-THOMAS-222372-1-6'].contextAssets?.[0]?.crop?.length, 2);
  assert.equal(byId['econ-2522:E-THOMAS-222372-1-9'].contextAssets?.[0]?.page, 5);

  // Part 3 (d) shows Figure 2 (p. 9) first, NOT Figure 1 (p. 8)
  assert.equal(byId['econ-2522:E-THOMAS-222372-3-D'].contextAssets?.[0]?.page, 9);
  assert.equal(byId['econ-2522:E-THOMAS-222372-3-D'].promptAssets?.[0]?.page, 9);

  // Dangling captions cleaned
  assert.ok(!/Figure 2 shows/.test(byId['econ-2522:E-THOMAS-222372-3-C'].promptMarkdown));
  assert.ok(!/Figure 1 shows/.test(byId['econ-2522:E-THOMAS-206609-3-C'].promptMarkdown));
  assert.ok(!/Figure 2 shows/.test(byId['econ-2522:E-THOMAS-206609-3-D'].promptMarkdown));

  // Sprint AI par on Part 2 Q3 (was 10:00 = 600s -> now <= 5:00 = 300s!)
  const p2q3Par = analytics.calibratedParSec(byId['econ-2522:E-THOMAS-222372-2-3'], 'exam');
  assert.ok(p2q3Par <= 300 && p2q3Par >= 120, `Part 2 Q3 sprint par (${p2q3Par}s) should be 2:00..5:00`);
});
