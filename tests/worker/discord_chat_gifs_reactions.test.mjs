import test from 'node:test';
import assert from 'node:assert/strict';

import {
  handleAnonChat,
  fetchEnrichedGlobalChat,
  fetchReactionsMap,
  searchChatGifsBackend,
  resetAnonChatSchemaCacheForTest,
} from '../../community/anon_chat.mjs';

function makeReactionsMockDb() {
  const profiles = new Map([
    ['11111111-1111-4111-8111-111111111111', { id: '11111111-1111-4111-8111-111111111111', nickname: 'Alice', avatar: 'preset:owl' }],
    ['22222222-2222-4222-8222-222222222222', { id: '22222222-2222-4222-8222-222222222222', nickname: 'Bob', avatar: 'preset:fox' }],
    ['33333333-3333-4333-8333-333333333333', { id: '33333333-3333-4333-8333-333333333333', nickname: 'Charlie', avatar: 'preset:cat' }],
  ]);
  const G1 = 'aaaaaaa1-1111-4111-8111-111111111111';
  const G2 = 'aaaaaaa2-1111-4111-8111-111111111111';
  const DM1 = 'bbbbbbb1-1111-4111-8111-111111111111';
  const ATH1 = 'ccccccc1-1111-4111-8111-111111111111';
  const AMSG1 = 'ddddddd1-1111-4111-8111-111111111111';
  const chatMessages = new Map([
    [G1, { id: G1, sender: '11111111-1111-4111-8111-111111111111', message: '[gif:https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif|Office party]', created_at: 1_765_000_000_000, is_anon: 0, anon_handle: '', anon_color: '', reply_to_id: '', attachment_id: '', deleted_at: 0 }],
  ]);
  const directMessages = new Map([
    [DM1, { id: DM1, sender: '11111111-1111-4111-8111-111111111111', recipient: '22222222-2222-4222-8222-222222222222', message: 'cheeky', created_at: 1_765_000_000_000 }],
  ]);
  const anonThreads = new Map([
    [ATH1, { id: ATH1, pair_key: '111|222', user_a: '11111111-1111-4111-8111-111111111111', user_b: '22222222-2222-4222-8222-222222222222', alias_a: 'Anon Owl #111', alias_b: 'Anon Fox #222', color_a: '#4338ca', color_b: '#0f766e', reveal_a: 0, reveal_b: 0, source_msg_id: '', created_at: 1_765_000_000_000, updated_at: 1_765_000_000_000 }],
  ]);
  const anonMsgs = new Map([
    [AMSG1, { id: AMSG1, thread_id: ATH1, sender: '11111111-1111-4111-8111-111111111111', is_encrypted: 0, ciphertext: 'secret', iv: '', sender_pub_jwk: '', reply_to_id: '', attachment_id: '', created_at: 1_765_000_000_000 }],
  ]);
  const reactions = new Map(); // key: `${scope}|${message_id}|${profile_id}|${emoji}`

  return {
    ids: { G1, G2, DM1, ATH1, AMSG1 },
    profiles, chatMessages, directMessages, anonThreads, anonMsgs, reactions,
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) { bound = args; return stmt; },
        async first() {
          if (sql.includes('FROM chat_moderation WHERE profile_id = ?')) return null;
          if (sql.includes('FROM chat_messages WHERE id = ?')) {
            const m = chatMessages.get(bound[0]);
            return m && !m.deleted_at ? m : null;
          }
          if (sql.includes('FROM messages WHERE id = ?')) {
            const m = directMessages.get(bound[0]);
            if (!m) return null;
            if (m.sender !== bound[1] && m.recipient !== bound[2]) return null;
            return m;
          }
          if (sql.includes('FROM anon_dm_messages m') && sql.includes('JOIN anon_dm_threads t')) {
            const m = anonMsgs.get(bound[0]);
            if (!m) return null;
            const t = anonThreads.get(m.thread_id);
            if (!t || (t.user_a !== bound[1] && t.user_b !== bound[2])) return null;
            return { id: m.id };
          }
          if (sql.includes('FROM chat_reactions') && sql.includes('profile_id = ? AND emoji = ?')) {
            const k = `${bound[0]}|${bound[1]}|${bound[2]}|${bound[3]}`;
            return reactions.has(k) ? { hit: 1 } : null;
          }
          if (sql.includes('FROM chat_reactions') && sql.includes('AND emoji = ? LIMIT 1')) {
            const hit = [...reactions.values()].some((r) => r.scope === bound[0] && r.message_id === bound[1] && r.emoji === bound[2]);
            return hit ? { hit: 1 } : null;
          }
          if (sql.includes('COUNT(DISTINCT emoji) AS n FROM chat_reactions')) {
            const set = new Set();
            for (const r of reactions.values()) {
              if (r.scope === bound[0] && r.message_id === bound[1]) set.add(r.emoji);
            }
            return { n: set.size };
          }
          return null;
        },
        async all() {
          if (sql.includes('FROM chat_reactions') && sql.includes('WHERE scope = ? AND message_id = ?')) {
            const rows = [...reactions.values()]
              .filter((r) => r.scope === bound[0] && r.message_id === bound[1])
              .sort((a, b) => a.created_at - b.created_at);
            return { results: rows };
          }
          if (sql.includes('FROM chat_reactions') && sql.includes('WHERE scope = ? AND created_at >= ?')) {
            const rows = [...reactions.values()]
              .filter((r) => r.scope === bound[0] && r.created_at >= bound[1])
              .sort((a, b) => a.created_at - b.created_at)
              .map((r) => ({ messageId: r.message_id, emoji: r.emoji, profileId: r.profile_id }));
            return { results: rows };
          }
          if (sql.includes('FROM chat_messages c')) {
            const list = [...chatMessages.values()]
              .filter((m) => !m.deleted_at)
              .sort((a, b) => b.created_at - a.created_at)
              .map((m) => {
                const p = profiles.get(m.sender) || { nickname: 'Student', avatar: '' };
                return {
                  id: m.id, sender: m.sender, nickname: p.nickname, avatar: p.avatar,
                  message: m.message, createdAt: m.created_at, isAnon: m.is_anon,
                  anonHandle: m.anon_handle, anonColor: m.anon_color, replyToId: m.reply_to_id,
                  attachmentId: m.attachment_id, deletedAt: m.deleted_at,
                  attFilename: null, attMime: null, attSize: 0, attEncrypted: 0,
                };
              });
            return { results: list };
          }
          return { results: [] };
        },
        async run() {
          if (sql.includes('DELETE FROM chat_reactions')) {
            const k = `${bound[0]}|${bound[1]}|${bound[2]}|${bound[3]}`;
            reactions.delete(k);
            return { meta: { changes: 1 } };
          }
          if (sql.includes('INSERT OR IGNORE INTO chat_reactions')) {
            const [scope, message_id, profile_id, emoji, created_at] = bound;
            const k = `${scope}|${message_id}|${profile_id}|${emoji}`;
            reactions.set(k, { scope, message_id, profile_id, emoji, created_at });
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 1 } };
        },
      };
      return stmt;
    },
  };
}

test('POST /chat/react toggles reactions across global, dm, and anon_dm and enforces private DM ACL', async () => {
  resetAnonChatSchemaCacheForTest();
  const db = makeReactionsMockDb();
  const now = 1_765_000_010_000;
  const alice = db.profiles.get('11111111-1111-4111-8111-111111111111');
  const bob = db.profiles.get('22222222-2222-4222-8222-222222222222');
  const charlie = db.profiles.get('33333333-3333-4333-8333-333333333333');

  const call = async (method, pathStr, me, data = {}) => {
    const url = new URL(`https://worker.test${pathStr}`);
    const request = new Request(url.toString(), { method });
    let outStatus = 200;
    let outBody = null;
    const reply = (body, status = 200) => { outStatus = status; outBody = body; return Response.json(body, { status }); };
    await handleAnonChat({
      path: url.pathname,
      request,
      url,
      db,
      env: { DB: db },
      me,
      isAdmin: false,
      now,
      data,
      canChat: true,
      reply,
    });
    return { status: outStatus, body: outBody };
  };

  const { G1, G2, DM1, AMSG1 } = db.ids;
  // Alice and Bob react 🔥 to global message G1
  const r1 = await call('POST', '/chat/react', alice, { scope: 'global', messageId: G1, emoji: '🔥' });
  assert.equal(r1.status, 200);
  assert.equal(r1.body.reacted, true);
  assert.deepEqual(r1.body.reactions, [{ emoji: '🔥', count: 1, me: true }]);

  const r2 = await call('POST', '/chat/react', bob, { scope: 'global', messageId: G1, emoji: '🔥' });
  assert.equal(r2.status, 200);
  assert.deepEqual(r2.body.reactions, [{ emoji: '🔥', count: 2, me: true }]);

  // Global enriched fetch includes reactions & formats GIF reply preview cleanly
  db.chatMessages.set(G2, {
    id: G2, sender: bob.id, message: 'haha', created_at: now + 500,
    is_anon: 0, anon_handle: '', anon_color: '', reply_to_id: G1, attachment_id: '', deleted_at: 0,
  });
  const feed = await fetchEnrichedGlobalChat(db, alice, now + 1000, false);
  const g1 = feed.find((m) => m.id === G1);
  const g2 = feed.find((m) => m.id === G2);
  assert.deepEqual(g1.reactions, [{ emoji: '🔥', count: 2, me: true }]);
  assert.equal(g2.replyPreview.snippet, '🎞️ Office party');

  // Alice toggles 🔥 off
  const r3 = await call('POST', '/chat/react', alice, { scope: 'global', messageId: G1, emoji: '🔥' });
  assert.equal(r3.body.reacted, false);
  assert.deepEqual(r3.body.reactions, [{ emoji: '🔥', count: 1, me: false }]);

  // Normal DM reaction: Bob (participant) succeeds; Charlie (outsider) gets 404!
  const dmOk = await call('POST', '/chat/react', bob, { scope: 'dm', messageId: DM1, emoji: '😂' });
  assert.equal(dmOk.status, 200);
  assert.deepEqual(dmOk.body.reactions, [{ emoji: '😂', count: 1, me: true }]);

  const dmBlocked = await call('POST', '/chat/react', charlie, { scope: 'dm', messageId: DM1, emoji: '😂' });
  assert.equal(dmBlocked.status, 404);

  // Anon DM reaction: Alice succeeds; Charlie gets 404!
  const anonOk = await call('POST', '/chat/react', alice, { scope: 'anon_dm', messageId: AMSG1, emoji: '🫡' });
  assert.equal(anonOk.status, 200);
  const anonBlocked = await call('POST', '/chat/react', charlie, { scope: 'anon_dm', messageId: AMSG1, emoji: '🫡' });
  assert.equal(anonBlocked.status, 404);

  // Invalid emoji rejected with 400
  const badEmoji = await call('POST', '/chat/react', alice, { scope: 'global', messageId: G1, emoji: '<script>' });
  assert.equal(badEmoji.status, 400);

  // fetchReactionsMap returns exact DM reaction map
  const dmMap = await fetchReactionsMap(db, 'dm', [DM1], alice.id, 1_764_000_000_000);
  assert.deepEqual(dmMap.get(DM1), [{ emoji: '😂', count: 1, me: false }]);
});

test('GET /chat/gifs supports KLIPY primary, GIPHY secondary, 7TV zero-key live animated WebP (with safety filter & pagination), and curated WebP offline fallback', async () => {
  const origFetch = globalThis.fetch;
  try {
    // Tier 4 curated WebP offline fallback when 7TV is unavailable
    globalThis.fetch = async () => new Response('down', { status: 503 });
    const curated = await searchChatGifsBackend({ q: 'cooked', category: '', env: {} });
    assert.equal(curated.provider, 'curated');
    assert.ok(curated.items.length >= 2);
    assert.ok(curated.items.every((g) => g.url.startsWith('https://media.giphy.com/') && g.url.endsWith('.webp')));
    assert.ok(curated.items.every((g) => g.previewUrl.endsWith('/200w.webp')));

    // Tier 3 Live 7TV Animated WebP (zero API key, NSFW/unlisted filtered, 2x preview + 4x full)
    let calledUrl = '';
    let calledBody = '';
    globalThis.fetch = async (url, init) => {
      calledUrl = String(url);
      calledBody = String(init?.body || '');
      return new Response(JSON.stringify({
        data: {
          emotes: {
            count: 151,
            items: [
              {
                id: '01GWRQE1V8000B39C6M3T9KH7X',
                name: 'YouGotMe',
                listed: true,
                flags: 0,
                animated: true,
                host: {
                  url: '//cdn.7tv.app/emote/01GWRQE1V8000B39C6M3T9KH7X',
                  files: [
                    { name: '2x.webp', width: 102, height: 64, format: 'WEBP' },
                    { name: '4x.webp', width: 204, height: 128, format: 'WEBP' },
                  ],
                },
              },
              {
                id: 'nsfw-flagged',
                name: 'BadFlag',
                listed: true,
                flags: 1 << 16,
                animated: true,
                host: { url: '//cdn.7tv.app/emote/nsfw-flagged', files: [{ name: '2x.webp', width: 64, height: 64, format: 'WEBP' }] },
              },
              {
                id: 'unlisted-emote',
                name: 'PrivateOne',
                listed: false,
                flags: 0,
                animated: true,
                host: { url: '//cdn.7tv.app/emote/unlisted-emote', files: [{ name: '2x.webp', width: 64, height: 64, format: 'WEBP' }] },
              },
              {
                id: 'explicit-name',
                name: 'BOOBA',
                listed: true,
                flags: 0,
                animated: true,
                host: { url: '//cdn.7tv.app/emote/explicit-name', files: [{ name: '2x.webp', width: 64, height: 64, format: 'WEBP' }] },
              },
            ],
          },
        },
      }), { status: 200 });
    };
    const sevenRes = await searchChatGifsBackend({ q: 'druski', page: 1, env: {} });
    assert.equal(sevenRes.provider, '7tv');
    assert.equal(sevenRes.liveSearchReady, true);
    assert.equal(sevenRes.total, 151);
    assert.equal(sevenRes.hasMore, true);
    assert.equal(calledUrl, 'https://api.7tv.app/v3/gql');
    assert.match(calledBody, /"q":"druski"/);
    assert.equal(sevenRes.items.length, 1, 'Must filter out NSFW flag, unlisted, and explicit names');
    assert.equal(sevenRes.items[0].url, 'https://cdn.7tv.app/emote/01GWRQE1V8000B39C6M3T9KH7X/4x.webp');
    assert.equal(sevenRes.items[0].previewUrl, 'https://cdn.7tv.app/emote/01GWRQE1V8000B39C6M3T9KH7X/2x.webp');
    assert.equal(sevenRes.items[0].width, 204);
    assert.equal(sevenRes.items[0].height, 128);

    // Tier 1 KLIPY (Discord's 2026 GIF engine) with pagination
    globalThis.fetch = async (url) => {
      calledUrl = String(url);
      return new Response(JSON.stringify({
        data: {
          data: [{
            id: 'klipy-42',
            title: 'Cheeky Grin',
            file: {
              hd: { webp: { url: 'https://static.klipy.com/42/hd.webp', width: 320, height: 240 } },
              sm: { webp: { url: 'https://static.klipy.com/42/sm.webp', width: 200, height: 150 } },
            },
          }],
        },
      }), { status: 200 });
    };
    const klipyRes = await searchChatGifsBackend({ q: 'cheeky', page: 2, env: { KLIPY_API_KEY: 'demo-klipy-key' } });
    assert.equal(klipyRes.provider, 'klipy');
    assert.equal(klipyRes.liveSearchReady, true);
    assert.equal(klipyRes.page, 2);
    assert.match(calledUrl, /https:\/\/api\.klipy\.com\/api\/v1\/demo-klipy-key\/gifs\/search\?q=cheeky&per_page=24&page=2/);
    assert.equal(klipyRes.items[0].url, 'https://static.klipy.com/42/hd.webp');

    // Tier 2 GIPHY fallback when KLIPY key absent (with page offset)
    globalThis.fetch = async (url) => {
      calledUrl = String(url);
      return new Response(JSON.stringify({
        data: [{
          id: 'giph-99',
          title: 'Big Brain',
          images: {
            fixed_height: { webp: 'https://media0.giphy.com/media/99/200.webp', width: '266', height: '200' },
            fixed_width_small: { webp: 'https://media0.giphy.com/media/99/100w.webp', width: '100', height: '75' },
          },
        }],
      }), { status: 200 });
    };
    const giphyRes = await searchChatGifsBackend({ q: 'brain', page: 2, env: { GIPHY_API_KEY: 'demo-giphy-key' } });
    assert.equal(giphyRes.provider, 'giphy');
    assert.match(calledUrl, /api\.giphy\.com\/v1\/gifs\/search.*offset=24/);
    assert.equal(giphyRes.items[0].url, 'https://media0.giphy.com/media/99/200.webp');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('GET /chat/gifs uses Cloudflare Edge Cache with canonical internal keys and zero upstream duplicate calls', async () => {
  const origFetch = globalThis.fetch;
  const origCaches = globalThis.caches;
  const cacheMap = new Map();
  let fetchCount = 0;

  try {
    globalThis.caches = {
      default: {
        async match(req) {
          const hit = cacheMap.get(req.url);
          return hit ? hit.clone() : undefined;
        },
        async put(req, res) {
          cacheMap.set(req.url, res.clone());
        },
      },
    };
    globalThis.fetch = async () => {
      fetchCount += 1;
      return new Response(JSON.stringify({
        data: {
          emotes: {
            count: 50,
            items: [{
              id: '01DRUSKI000000000000000001',
              name: 'DruskiDance',
              listed: true,
              flags: 0,
              animated: true,
              host: {
                url: '//cdn.7tv.app/emote/01DRUSKI000000000000000001',
                files: [{ name: '2x.webp', width: 120, height: 90, format: 'WEBP' }, { name: '4x.webp', width: 240, height: 180, format: 'WEBP' }],
              },
            }],
          },
        },
      }), { status: 200 });
    };

    const callGifs = async (origin) => {
      const url = new URL('https://worker.test/chat/gifs?q=druski&page=1');
      const request = new Request(url.toString(), { method: 'GET', headers: { Origin: origin } });
      const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Access-Control-Allow-Origin': origin } });
      return handleAnonChat({
        path: '/chat/gifs',
        request,
        url,
        db: makeReactionsMockDb(),
        env: {},
        me: { id: '11111111-1111-4111-8111-111111111111', nickname: 'Alice' },
        isAdmin: false,
        now: Date.now(),
        data: {},
        canChat: true,
        reply,
      });
    };

    const res1 = await callGifs('https://studyos.no');
    assert.equal(res1.headers.get('X-Gif-Cache'), 'MISS');
    assert.equal(res1.headers.get('Access-Control-Allow-Origin'), 'https://studyos.no');
    assert.equal(fetchCount, 1);

    const res2 = await callGifs('http://127.0.0.1:8765');
    assert.equal(res2.headers.get('X-Gif-Cache'), 'HIT');
    assert.equal(res2.headers.get('Access-Control-Allow-Origin'), 'http://127.0.0.1:8765');
    assert.equal(fetchCount, 1, 'Second request must serve from Cloudflare Edge Cache without upstream fetch');
    const body2 = await res2.json();
    assert.equal(body2.provider, '7tv');
    assert.equal(body2.items[0].title, 'DruskiDance');
  } finally {
    globalThis.fetch = origFetch;
    globalThis.caches = origCaches;
  }
});

test('Self-hosted Unicode 16 emoji dataset and frontend 7TV allowlist / masonry / skin tones are wired cleanly', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const emojiJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'app/public/vendor/emojis.json'), 'utf8'));
  assert.equal(emojiJson.v, 16);
  assert.equal(emojiJson.g.length, 9);
  assert.ok(emojiJson.e.length >= 1800, `Expected >=1800 Unicode emojis, got ${emojiJson.e.length}`);
  assert.ok(emojiJson.e.some((r) => r[0] === '🇳🇴' && /norway/.test(r[3])));
  assert.ok(emojiJson.e.some((r) => r[0].replace(/\uFE0F/g, '') === '👍' && Array.isArray(r[4]) && r[4].length === 5));

  const aiJs = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/ai-tutor.js'), 'utf8');
  assert.match(aiJs, /host === 'cdn\.7tv\.app'/);
  assert.match(aiJs, /fetch\('\.\/vendor\/emojis\.json'/);
  assert.match(aiJs, /function prefetchChatMedia\(\)/);
  assert.match(aiJs, /sc-gif-masonry/);
  assert.match(aiJs, /data-sc-emoji-tone/);
});
