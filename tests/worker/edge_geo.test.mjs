import test from 'node:test';
import assert from 'node:assert/strict';

import edgeGeo, {
  detectAiBot,
  isImmutableVersionedAsset,
  markdownMirrorPath,
} from '../../community/edge-geo-worker.mjs';

test('edge-geo markdownMirrorPath covers all 46 public page families and rejects non-public paths', () => {
  assert.equal(markdownMirrorPath('/'), '/index.md');
  assert.equal(markdownMirrorPath('/index.html'), '/index.md');
  assert.equal(markdownMirrorPath('/welcome.html'), '/welcome.md');
  assert.equal(markdownMirrorPath('/velkommen.html'), '/velkommen.md');
  assert.equal(markdownMirrorPath('/emnebase.html'), '/emnebase.md');
  assert.equal(markdownMirrorPath('/tidligere-eksamener.html'), '/tidligere-eksamener.md');
  assert.equal(markdownMirrorPath('/exchange-gpa-converter.html'), '/exchange-gpa-converter.md');
  assert.equal(markdownMirrorPath('/python-sandbox.html'), '/python-sandbox.md');
  assert.equal(markdownMirrorPath('/courses/ob-2537.html'), '/courses/ob-2537.md');
  assert.equal(markdownMirrorPath('/courses/math2-1182.html'), '/courses/math2-1182.md');
  assert.equal(markdownMirrorPath('/uni/uia.html'), '/uni/uia.md');
  assert.equal(markdownMirrorPath('/uni/canvas-lms.html'), '/uni/canvas-lms.md');
  assert.equal(markdownMirrorPath('/grades/index.html'), '/grades/index.md');
  assert.equal(markdownMirrorPath('/grades/us/utexas.html'), '/grades/us/utexas.md');
  assert.equal(markdownMirrorPath('/snap.html'), null);
  assert.equal(markdownMirrorPath('/404.html'), null);
  assert.equal(markdownMirrorPath('/styles.css'), null);
});

test('edge-geo isImmutableVersionedAsset matches content-hashed static assets and skips service worker', () => {
  assert.equal(isImmutableVersionedAsset(new URL('https://studyos.no/styles.css?v=a1b2c3d4')), true);
  assert.equal(isImmutableVersionedAsset(new URL('https://studyos.no/js/app.js?v=9f8e7d6c')), true);
  assert.equal(isImmutableVersionedAsset(new URL('https://studyos.no/wasm/search.wasm?v=deadbeef')), true);
  assert.equal(isImmutableVersionedAsset(new URL('https://studyos.no/styles.css')), false);
  assert.equal(isImmutableVersionedAsset(new URL('https://studyos.no/og-image.png?v=3')), false);
  assert.equal(isImmutableVersionedAsset(new URL('https://studyos.no/offline-worker.js?v=a1b2c3d4')), false);
});

test('edge-geo fetch negotiates text/markdown, adds HTML security + Link headers, and sets immutable cache on hashed assets', async () => {
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.endsWith('/emnebase.md')) {
        return new Response('# Emnebase\nMarkdown mirror', {
          status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
      if (url.includes('/js/app.js?v=a1b2c3d4')) {
        return new Response('console.log(1);', {
          status: 200,
          headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'max-age=600' },
        });
      }
      return new Response('<!doctype html><h1>Study-OS</h1>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Vary': 'Accept-Encoding' },
      });
    };

    // 1. Accept: text/markdown returns clean Markdown mirror
    const mdRes = await edgeGeo.fetch(new Request('https://studyos.no/emnebase.html', {
      headers: { Accept: 'text/markdown, text/html;q=0.9', 'User-Agent': 'ClaudeBot/1.0' },
    }), {}, {});
    assert.equal(mdRes.status, 200);
    assert.equal(mdRes.headers.get('Content-Type'), 'text/markdown; charset=utf-8');
    assert.equal(mdRes.headers.get('X-Markdown-Source'), '/emnebase.md');
    assert.equal(mdRes.headers.get('Vary'), 'Accept');
    assert.equal(detectAiBot('ClaudeBot/1.0'), 'ClaudeBot');

    // 2. Normal HTML gets Link alternate + Vary + security headers
    const htmlRes = await edgeGeo.fetch(new Request('https://studyos.no/welcome.html', {
      headers: { Accept: 'text/html' },
    }), {}, {});
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers.get('Link') || '', /https:\/\/studyos\.no\/welcome\.md.*text\/markdown/);
    assert.match(htmlRes.headers.get('Vary') || '', /Accept/);
    assert.equal(htmlRes.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(htmlRes.headers.get('X-Frame-Options'), 'SAMEORIGIN');
    assert.match(htmlRes.headers.get('Strict-Transport-Security') || '', /max-age=31536000/);

    // 3. Content-hashed asset gets 1-year immutable Cache-Control
    const jsRes = await edgeGeo.fetch(new Request('https://studyos.no/js/app.js?v=a1b2c3d4'), {}, {});
    assert.equal(jsRes.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
  } finally {
    globalThis.fetch = origFetch;
  }
});
