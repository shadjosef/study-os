import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  deriveAnonIdentity,
  filterChatText,
  handleAnonChat,
  resetAnonChatSchemaCacheForTest,
} from '../../community/anon_chat.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function makeAnonChatMockDb() {
  const profiles = new Map([
    ['11111111-1111-4111-8111-111111111111', { id: '11111111-1111-4111-8111-111111111111', nickname: 'AliceReal', avatar: 'preset:owl' }],
    ['22222222-2222-4222-8222-222222222222', { id: '22222222-2222-4222-8222-222222222222', nickname: 'BobReal', avatar: 'preset:fox' }],
    ['33333333-3333-4333-8333-333333333333', { id: '33333333-3333-4333-8333-333333333333', nickname: 'CharlieSnooper', avatar: 'preset:cat' }],
    ['99999999-9999-4999-8999-999999999999', { id: '99999999-9999-4999-8999-999999999999', nickname: 'ShadAdmin', avatar: 'preset:rocket' }],
  ]);
  const chatMessages = new Map();
  const e2eeKeys = new Map();
  const anonThreads = new Map();
  const anonMsgs = new Map();
  const attachments = new Map();
  const moderation = new Map();
  const reports = new Map();
  const blocks = new Set();

  const isBlocked = (a, b) => blocks.has(`${a}|${b}`) || blocks.has(`${b}|${a}`);

  return {
    profiles, chatMessages, e2eeKeys, anonThreads, anonMsgs, attachments, moderation, reports, blocks,
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) { bound = args; return stmt; },
        async first() {
          if (sql.includes('FROM chat_moderation WHERE profile_id = ?')) {
            return moderation.get(bound[0]) || null;
          }
          if (sql.includes('FROM chat_attachments WHERE id = ? AND owner = ?')) {
            const a = attachments.get(bound[0]);
            if (!a || a.owner !== bound[1]) return null;
            if (sql.includes("scope = 'global'") && a.scope !== 'global') return null;
            if (sql.includes("scope = 'anon_dm'") && (a.scope !== 'anon_dm' || a.thread_id !== bound[2])) return null;
            return a.expires_at > bound[bound.length - 1] ? a : null;
          }
          if (sql.includes('SELECT COUNT(*) AS n FROM chat_attachments')) {
            return { n: [...attachments.values()].filter((a) => a.owner === bound[0] && a.created_at >= bound[1]).length };
          }
          if (sql.includes('FROM chat_attachments WHERE id = ?')) {
            return attachments.get(bound[0]) || null;
          }
          if (sql.includes('FROM chat_messages WHERE id = ?')) {
            return chatMessages.get(bound[0]) || null;
          }
          if (sql.includes('FROM blocks WHERE')) {
            return isBlocked(bound[0], bound[1]) ? { '1': 1 } : null;
          }
          if (sql.includes('FROM anon_dm_threads WHERE pair_key = ?')) {
            return [...anonThreads.values()].find((t) => t.pair_key === bound[0]) || null;
          }
          if (sql.includes('FROM anon_dm_threads WHERE id = ? AND (user_a = ? OR user_b = ?)')) {
            const t = anonThreads.get(bound[0]);
            if (!t || (t.user_a !== bound[1] && t.user_b !== bound[2])) return null;
            return t;
          }
          if (sql.includes('SELECT nickname FROM profiles WHERE id = ?')) {
            return profiles.get(bound[0]) || null;
          }
          if (sql.includes('FROM chat_reports WHERE id = ?')) {
            return reports.get(bound[0]) || null;
          }
          return null;
        },
        async all() {
          if (sql.includes('FROM chat_messages c')) {
            const [nowTs, cutoff, me1] = bound;
            const list = [...chatMessages.values()]
              .filter((m) => m.created_at >= cutoff && !m.deleted_at && !isBlocked(me1, m.sender))
              .sort((a, b) => b.created_at - a.created_at)
              .map((m) => {
                const p = profiles.get(m.sender) || { nickname: 'Student', avatar: '' };
                const att = m.attachment_id ? attachments.get(m.attachment_id) : null;
                return {
                  id: m.id, sender: m.sender, nickname: p.nickname, avatar: p.avatar,
                  message: m.message, createdAt: m.created_at, isAnon: m.is_anon,
                  anonHandle: m.anon_handle, anonColor: m.anon_color, replyToId: m.reply_to_id,
                  attachmentId: m.attachment_id, deletedAt: m.deleted_at,
                  attFilename: att && att.expires_at > nowTs ? att.filename : null,
                  attMime: att?.mime_type || null, attSize: att?.size_bytes || 0, attEncrypted: att?.is_encrypted || 0,
                };
              });
            return { results: list };
          }
          if (sql.includes('FROM anon_dm_threads t')) {
            const meId = bound[0];
            const list = [...anonThreads.values()]
              .filter((t) => (t.user_a === meId || t.user_b === meId) && !isBlocked(t.user_a, t.user_b))
              .sort((a, b) => b.updated_at - a.updated_at)
              .map((t) => {
                const pa = profiles.get(t.user_a);
                const pb = profiles.get(t.user_b);
                const ka = e2eeKeys.get(t.user_a);
                const kb = e2eeKeys.get(t.user_b);
                const tMsgs = [...anonMsgs.values()].filter((m) => m.thread_id === t.id).sort((a, b) => b.created_at - a.created_at);
                const last = tMsgs[0];
                return {
                  ...t, createdAt: t.created_at, updatedAt: t.updated_at,
                  nick_a: pa?.nickname || '', nick_b: pb?.nickname || '',
                  pub_a: ka?.pub_jwk || '', pub_b: kb?.pub_jwk || '',
                  lastMsgAt: last?.created_at || 0, lastMsgEnc: last?.is_encrypted ?? 1,
                  lastMsgBody: last?.ciphertext || '', lastMsgAtt: last?.attachment_id || '',
                };
              });
            return { results: list };
          }
          if (sql.includes('FROM anon_dm_messages m')) {
            const [nowTs, threadId] = bound;
            const list = [...anonMsgs.values()]
              .filter((m) => m.thread_id === threadId)
              .sort((a, b) => b.created_at - a.created_at)
              .map((m) => {
                const att = m.attachment_id ? attachments.get(m.attachment_id) : null;
                return {
                  id: m.id, sender: m.sender, isEncrypted: m.is_encrypted,
                  ciphertext: m.ciphertext, iv: m.iv, senderPubJwk: m.sender_pub_jwk,
                  replyToId: m.reply_to_id, attachmentId: m.attachment_id, createdAt: m.created_at,
                  attFilename: att && att.expires_at > nowTs ? att.filename : null,
                  attMime: att?.mime_type || null, attSize: att?.size_bytes || 0,
                  attEncrypted: att?.is_encrypted || 0, attIv: att?.iv || '',
                };
              });
            return { results: list };
          }
          if (sql.includes('FROM user_e2ee_keys WHERE profile_id IN')) {
            const res = [];
            for (const pid of bound) {
              const k = e2eeKeys.get(pid);
              if (k) res.push(k);
            }
            return { results: res };
          }
          if (sql.includes('FROM chat_reports r')) {
            const list = [...reports.values()]
              .filter((r) => r.status === 'open')
              .map((r) => ({
                id: r.id, scope: r.scope, messageId: r.message_id, threadId: r.thread_id,
                reason: r.reason, excerpt: r.excerpt, status: r.status, createdAt: r.created_at,
                reporterNickname: profiles.get(r.reporter)?.nickname || '',
                targetProfileId: r.target_profile, targetNickname: profiles.get(r.target_profile)?.nickname || '',
              }));
            return { results: list };
          }
          if (sql.includes('FROM chat_moderation cm')) {
            const list = [...moderation.values()]
              .filter((m) => m.banned === 1 || m.muted_until > bound[0])
              .map((m) => ({
                profileId: m.profile_id, nickname: profiles.get(m.profile_id)?.nickname || '',
                mutedUntil: m.muted_until, banned: m.banned, reason: m.reason, updatedAt: m.updated_at,
              }));
            return { results: list };
          }
          return { results: [] };
        },
        async run() {
          if (sql.includes('INSERT INTO user_e2ee_keys')) {
            const [profile_id, pub_jwk, fingerprint, updated_at] = bound;
            e2eeKeys.set(profile_id, { profile_id, pub_jwk, fingerprint, updated_at });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('INSERT INTO chat_messages')) {
            const [id, sender, message, created_at, is_anon, anon_handle, anon_color, reply_to_id, attachment_id] = bound;
            chatMessages.set(id, { id, sender, message, created_at, is_anon, anon_handle, anon_color, reply_to_id, attachment_id, deleted_at: 0 });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('UPDATE chat_messages SET deleted_at = ?')) {
            const m = chatMessages.get(bound[1]);
            if (m) m.deleted_at = bound[0];
            return { meta: { changes: m ? 1 : 0 } };
          }
          if (sql.includes('INSERT INTO chat_attachments')) {
            const [id, owner, scope, thread_id, filename, mime_type, size_bytes, is_encrypted, iv, data_b64, created_at, expires_at] = bound;
            attachments.set(id, { id, owner, scope, thread_id, filename, mime_type, size_bytes, is_encrypted, iv, data_b64, created_at, expires_at });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('INSERT OR IGNORE INTO anon_dm_threads')) {
            const [id, pair_key, user_a, user_b, alias_a, alias_b, color_a, color_b, source_msg_id, created_at, updated_at] = bound;
            if (![...anonThreads.values()].some((t) => t.pair_key === pair_key)) {
              anonThreads.set(id, { id, pair_key, user_a, user_b, alias_a, alias_b, color_a, color_b, reveal_a: 0, reveal_b: 0, source_msg_id, created_at, updated_at });
            }
            return { meta: { changes: 1 } };
          }
          if (sql.includes('INSERT INTO anon_dm_messages')) {
            const [id, thread_id, sender, is_encrypted, ciphertext, iv, sender_pub_jwk, reply_to_id, attachment_id, created_at] = bound;
            anonMsgs.set(id, { id, thread_id, sender, is_encrypted, ciphertext, iv, sender_pub_jwk, reply_to_id, attachment_id, created_at });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('UPDATE anon_dm_threads SET reveal_a = ?')) {
            const t = anonThreads.get(bound[2]); if (t) { t.reveal_a = bound[0]; t.updated_at = bound[1]; }
            return { meta: { changes: 1 } };
          }
          if (sql.includes('UPDATE anon_dm_threads SET reveal_b = ?')) {
            const t = anonThreads.get(bound[2]); if (t) { t.reveal_b = bound[0]; t.updated_at = bound[1]; }
            return { meta: { changes: 1 } };
          }
          if (sql.includes('UPDATE anon_dm_threads SET updated_at = ?')) {
            const t = anonThreads.get(bound[1]); if (t) t.updated_at = bound[0];
            return { meta: { changes: 1 } };
          }
          if (sql.includes('INSERT INTO chat_reports')) {
            const [id, reporter, target_profile, scope, message_id, thread_id, reason, excerpt, created_at] = bound;
            reports.set(id, { id, reporter, target_profile, scope, message_id, thread_id, reason, excerpt, status: 'open', created_at });
            return { meta: { changes: 1 } };
          }
          if (sql.includes("UPDATE chat_reports SET status = 'resolved'")) {
            const r = reports.get(bound[0]); if (r) r.status = 'resolved';
            return { meta: { changes: 1 } };
          }
          if (sql.includes('INSERT INTO chat_moderation') && sql.includes('VALUES (?, ?, 0')) {
            const [profile_id, muted_until, reason, moderated_by, updated_at] = bound;
            moderation.set(profile_id, { profile_id, muted_until, banned: 0, reason, moderated_by, updated_at });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('INSERT INTO chat_moderation') && sql.includes('VALUES (?, 0, 1')) {
            const [profile_id, reason, moderated_by, updated_at] = bound;
            moderation.set(profile_id, { profile_id, muted_until: 0, banned: 1, reason, moderated_by, updated_at });
            return { meta: { changes: 1 } };
          }
          if (sql.includes('DELETE FROM chat_moderation')) {
            moderation.delete(bound[0]);
            return { meta: { changes: 1 } };
          }
          if (sql.includes('INSERT OR IGNORE INTO blocks')) {
            blocks.add(`${bound[0]}|${bound[1]}`);
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 1 } };
        },
      };
      return stmt;
    },
  };
}

test('filterChatText allows normal NO/EN student venting, softly masks heavy slurs, and hard-blocks hate/threats', () => {
  // Normal student frustration passes untouched
  const casualNo = filterChatText('Faen jeg strøk nesten på helvete av en OB-oppgave');
  assert.equal(casualNo.ok, true);
  assert.equal(casualNo.masked, false);
  assert.equal(casualNo.text, 'Faen jeg strøk nesten på helvete av en OB-oppgave');

  const casualEn = filterChatText('Damn, fuck this integral, shit is hard');
  assert.equal(casualEn.ok, true);
  assert.equal(casualEn.masked, false);

  // Heavy insults softly masked (message still sends)
  const softNo = filterChatText('Ikke vær en fitte da');
  assert.equal(softNo.ok, true);
  assert.equal(softNo.masked, true);
  assert.equal(softNo.text, 'Ikke vær en f**** da');

  // Severe hate / self-harm hard-blocked
  assert.equal(filterChatText('kys loser').blocked, true);
  assert.equal(filterChatText('ta livet ditt').blocked, true);
});

test('chat-e2ee.js performs real ECDH P-256 + AES-GCM-256 end-to-end encryption for text and binary files', async () => {
  const code = fs.readFileSync(path.join(ROOT, 'app/public/js/chat-e2ee.js'), 'utf8');
  const storage = new Map();
  const windowObj = {
    crypto: globalThis.crypto,
    StudyCommunity: { registerChatE2eeKey: async () => ({ ok: true }) },
  };
  const sandbox = {
    window: windowObj,
    crypto: globalThis.crypto,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'chat-e2ee.js' });
  const e2ee = sandbox.window.StudyChatE2EE;

  const aliceKp = await e2ee.ensureKeyPair('alice-id');
  const bobKp = await e2ee.ensureKeyPair('bob-id');
  assert.ok(aliceKp.pubJwkStr && bobKp.pubJwkStr);
  assert.notEqual(aliceKp.pubJwkStr, bobKp.pubJwkStr);
  assert.ok(!aliceKp.pubJwkStr.includes('"d"'), 'Public JWK must never include private key component d');

  // Symmetric 6-digit safety code matches on both sides
  const codeA = await e2ee.computeSafetyCode(aliceKp.pubJwkStr, bobKp.pubJwkStr);
  const codeB = await e2ee.computeSafetyCode(bobKp.pubJwkStr, aliceKp.pubJwkStr);
  assert.match(codeA, /^\d{3}-\d{3}$/);
  assert.equal(codeA, codeB);

  // Encrypt & decrypt UTF-8 text (Norwegian + emoji)
  const secret = 'Hei! Har du løsningsforslaget til EXC 3460 oppgave 12? 🦉';
  const enc = await e2ee.encryptText('alice-id', secret, bobKp.pubJwkStr);
  assert.equal(enc.isEncrypted, true);
  assert.ok(!enc.ciphertext.includes('EXC 3460'));

  const bobPlain = await e2ee.decryptText('bob-id', {
    ciphertext: enc.ciphertext, iv: enc.iv, isEncrypted: true,
    peerPubJwkStr: aliceKp.pubJwkStr, senderPubJwkStr: enc.senderPubJwk, isMine: false,
  });
  assert.equal(bobPlain, secret);

  // Sender can also decrypt her own message later using peerPubJwkStr
  const aliceSelf = await e2ee.decryptText('alice-id', {
    ciphertext: enc.ciphertext, iv: enc.iv, isEncrypted: true,
    peerPubJwkStr: bobKp.pubJwkStr, senderPubJwkStr: enc.senderPubJwk, isMine: true,
  });
  assert.equal(aliceSelf, secret);

  // Encrypt & decrypt binary PDF/file bytes
  const rawBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x42, 0x49]);
  const encFile = await e2ee.encryptBytes('alice-id', rawBytes.buffer, bobKp.pubJwkStr);
  assert.equal(encFile.isEncrypted, true);
  const decBytes = await e2ee.decryptBytes('bob-id', encFile.dataB64, encFile.iv, aliceKp.pubJwkStr);
  assert.deepEqual([...decBytes], [...rawBytes]);
});

test('Anonymous global chat, zero-leak anon E2EE DM, attachment ACL, mutual reveal, and real-account admin mute work end-to-end', async () => {
  resetAnonChatSchemaCacheForTest();
  const db = makeAnonChatMockDb();
  const env = { JOIN_PROOF: 'test-salt-abcdef123456' };
  const now = Date.now();

  const alice = { id: '11111111-1111-4111-8111-111111111111', nickname: 'AliceReal', avatar: 'preset:owl' };
  const bob = { id: '22222222-2222-4222-8222-222222222222', nickname: 'BobReal', avatar: 'preset:fox' };
  const charlie = { id: '33333333-3333-4333-8333-333333333333', nickname: 'CharlieSnooper', avatar: 'preset:cat' };
  const admin = { id: '99999999-9999-4999-8999-999999999999', nickname: 'ShadAdmin', avatar: 'preset:rocket' };

  const call = async (method, pathWithQs, me, data = {}, isAdmin = false) => {
    const url = new URL(`https://worker.example${pathWithQs}`);
    const request = new Request(url.toString(), { method });
    let outStatus = 200;
    let outBody = null;
    const reply = (body, status = 200) => { outStatus = status; outBody = body; return Response.json(body, { status }); };
    await handleAnonChat({ path: url.pathname, request, url, db, env, me, isAdmin, now, data, canChat: true, reply });
    return { status: outStatus, body: outBody };
  };

  // 1. Alice & Bob register ECDH public keys (rejecting any private 'd' key!)
  const badKey = await call('POST', '/chat/e2ee-key', alice, {
    pubJwk: JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'a'.repeat(43), y: 'b'.repeat(43), d: 'c'.repeat(43) }),
  });
  assert.equal(badKey.status, 400);

  const okKeyA = await call('POST', '/chat/e2ee-key', alice, {
    pubJwk: JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'A'.repeat(43), y: 'B'.repeat(43) }),
  });
  const okKeyB = await call('POST', '/chat/e2ee-key', bob, {
    pubJwk: JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'C'.repeat(43), y: 'D'.repeat(43) }),
  });
  assert.equal(okKeyA.status, 200);
  assert.equal(okKeyB.status, 200);

  // 2. Alice posts anonymously in #Community
  const postAnon = await call('POST', '/chat', alice, {
    message: 'Anyone else panicking about Mintzberg? 😭',
    isAnon: true,
  });
  assert.equal(postAnon.status, 201);
  assert.equal(postAnon.body.isAnon, true);
  assert.match(postAnon.body.anonHandle, /^Anon [A-Za-z]+ #\d{3}$/);

  // 3. Bob fetches #Community -> ZERO trace of Alice's real profile ID, nickname, or avatar!
  const bobChat = await call('GET', '/chat', bob);
  assert.equal(bobChat.status, 200);
  const msgForBob = bobChat.body.messages[0];
  assert.equal(msgForBob.isAnon, true);
  assert.equal(msgForBob.sender, '');
  assert.equal(msgForBob.avatar, '');
  assert.equal(msgForBob.nickname, postAnon.body.anonHandle);
  assert.ok(!JSON.stringify(msgForBob).includes('AliceReal'));
  assert.ok(!JSON.stringify(msgForBob).includes(alice.id));

  // 4. Bob starts an anonymous E2EE DM directly from Alice's anonymous message!
  const started = await call('POST', '/chat/anon-dm/start', bob, { messageId: postAnon.body.id });
  assert.equal(started.status, 201);
  const tid = started.body.thread.threadId;
  assert.equal(started.body.thread.e2eeReady, true);
  assert.equal(started.body.thread.peerRealNickname, '');
  assert.ok(!JSON.stringify(started.body).includes('AliceReal'));
  assert.ok(!JSON.stringify(started.body).includes(alice.id));

  // 5. Bob uploads an encrypted file & sends an encrypted message inside the anonymous DM
  const up = await call('POST', '/chat/upload', bob, {
    scope: 'anon_dm',
    threadId: tid,
    filename: 'ob-notes.pdf',
    mimeType: 'application/pdf',
    isEncrypted: true,
    iv: 'AAAAAAAAAAAAAAAA',
    dataB64: Buffer.from('encrypted-pdf-payload').toString('base64'),
  });
  assert.equal(up.status, 201);
  const attId = up.body.attachment.id;

  const sentDm = await call('POST', '/chat/anon-dm/send', bob, {
    threadId: tid,
    ciphertext: 'ZW5jcnlwdGVkLW1zZw==',
    iv: 'BBBBBBBBBBBBBBBB',
    isEncrypted: true,
    attachmentId: attId,
  });
  assert.equal(sentDm.status, 201);

  // 6. Third-party Charlie is STRICTLY blocked from reading messages or downloading encrypted attachments!
  const charlieMsgs = await call('GET', `/chat/anon-dm/messages?threadId=${tid}`, charlie);
  assert.equal(charlieMsgs.status, 404);
  const charlieAtt = await call('GET', `/chat/attachment?id=${attId}`, charlie);
  assert.equal(charlieAtt.status, 403);

  // Alice CAN read the message & download the attachment!
  const aliceMsgs = await call('GET', `/chat/anon-dm/messages?threadId=${tid}`, alice);
  assert.equal(aliceMsgs.status, 200);
  assert.equal(aliceMsgs.body.messages.length, 1);
  assert.equal(aliceMsgs.body.messages[0].attachment.id, attId);
  const aliceAtt = await call('GET', `/chat/attachment?id=${attId}`, alice);
  assert.equal(aliceAtt.status, 200);

  // 7. Mutual opt-in reveal: one-sided reveal NEVER leaks real name until BOTH opt in!
  await call('POST', '/chat/anon-dm/reveal', alice, { threadId: tid, reveal: true });
  const beforeBoth = await call('GET', `/chat/anon-dm/messages?threadId=${tid}`, bob);
  assert.equal(beforeBoth.body.thread.mutualReveal, false);
  assert.equal(beforeBoth.body.thread.peerRealNickname, '');

  await call('POST', '/chat/anon-dm/reveal', bob, { threadId: tid, reveal: true });
  const afterBoth = await call('GET', `/chat/anon-dm/messages?threadId=${tid}`, bob);
  assert.equal(afterBoth.body.thread.mutualReveal, true);
  assert.equal(afterBoth.body.thread.peerRealNickname, 'AliceReal');

  // 8. Real-Account Accountability: Bob reports Alice's anon message -> Admin mutes real account via messageId ONLY!
  const rep = await call('POST', '/chat/report', bob, { scope: 'global', messageId: postAnon.body.id, reason: 'Spam test' });
  assert.equal(rep.status, 201);

  // Non-admin blocked from moderation endpoints (403)
  const bobModTry = await call('GET', '/admin/chat/moderation', bob);
  assert.equal(bobModTry.status, 403);

  // Admin sees real target nickname in moderation queue & mutes Alice 24h using ONLY messageId
  const adminQueue = await call('GET', '/admin/chat/moderation', admin, {}, true);
  assert.equal(adminQueue.status, 200);
  assert.equal(adminQueue.body.reports[0].targetNickname, 'AliceReal');

  const muted = await call('POST', '/admin/chat/moderate', admin, { action: 'mute_24h', messageId: postAnon.body.id }, true);
  assert.equal(muted.status, 200);
  assert.equal(muted.body.targetNickname, 'AliceReal');

  // Alice's REAL account is now blocked from posting BOTH Normal and Anonymous messages & Anon DMs!
  const aliceBlockedNorm = await call('POST', '/chat', alice, { message: 'hello normal', isAnon: false });
  assert.equal(aliceBlockedNorm.status, 403);
  const aliceBlockedAnon = await call('POST', '/chat', alice, { message: 'hello anon', isAnon: true });
  assert.equal(aliceBlockedAnon.status, 403);
  const aliceBlockedDm = await call('POST', '/chat/anon-dm/send', alice, { threadId: tid, ciphertext: 'abc', iv: 'CCCCCCCCCCCCCCCC', isEncrypted: true });
  assert.equal(aliceBlockedDm.status, 403);

  // Unmuting restores Alice cleanly
  await call('POST', '/admin/chat/moderate', admin, { action: 'unmute', profileId: alice.id }, true);
  const aliceBack = await call('POST', '/chat', alice, { message: 'Back after unmute!', isAnon: false });
  assert.equal(aliceBack.status, 201);

  // 9. deriveAnonIdentity is deterministic within same week
  const id1 = await deriveAnonIdentity(alice.id, now, 's1');
  const id2 = await deriveAnonIdentity(alice.id, now + 1000, 's1');
  assert.equal(id1.handle, id2.handle);
});
