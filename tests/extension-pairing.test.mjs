import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const background = readFileSync(new URL('../canvas-sync-extension/background.js', import.meta.url), 'utf8');
const origin = 'https://studyos.no';
const trustedSender = { origin, frameId: 0 };
const deviceToken = 'soc1_' + 'a'.repeat(64);
const validCode = 'ABC-234';

function extension({ stored = {}, redeem } = {}) {
  const listeners = {};
  const requests = [];
  const ignore = { addListener() {} };
  const chrome = {
    alarms: { onAlarm: ignore },
    tabs: { onUpdated: ignore },
    runtime: {
      onStartup: ignore,
      onInstalled: ignore,
      onMessage: { addListener: fn => { listeners.popup = fn; } },
      onMessageExternal: { addListener: fn => { listeners.web = fn; } },
      getURL: path => `chrome-extension://test/${path}`,
    },
    storage: {
      local: {
        get: async keys => Object.fromEntries([keys].flat().map(key => [key, stored[key]])),
        set: async values => { Object.assign(stored, values); },
        remove: async keys => { for (const key of [keys].flat()) delete stored[key]; },
      },
    },
  };
  const fetch = async (url, options) => {
    const payload = JSON.parse(options.body);
    requests.push({ url, payload });
    return redeem ? redeem(payload) : Response.json({ token: deviceToken, nickname: 'Study Student' });
  };
  vm.runInNewContext(background, { chrome, fetch, AbortSignal, URL, setTimeout, clearTimeout });

  function send(listener, message, sender) {
    return new Promise(resolve => {
      const accepted = listeners[listener](message, sender, result => resolve({ ...result }));
      if (!accepted) resolve(null);
    });
  }
  return {
    requests,
    stored,
    web: (message, sender = trustedSender) => send('web', message, sender),
    popup: message => send('popup', message, { url: chrome.runtime.getURL('popup.html') }),
  };
}

test('Study-OS website connects using the existing code exchange and returns only connection status', async () => {
  const ext = extension();
  assert.deepEqual(await ext.web({ action: 'connectionStatus' }), { connected: false });
  assert.deepEqual(await ext.web({ action: 'connectStudyOs', code: validCode }), { connected: true });
  assert.equal(ext.stored.cloudToken, deviceToken);
  assert.deepEqual(await ext.web({ action: 'connectionStatus' }), { connected: true });
  assert.equal(ext.requests[0].payload.code, 'ABC234');
  assert.equal(new URL(ext.requests[0].url).pathname, '/auth/extension-link');
  assert.deepEqual(await ext.web({ action: 'connectStudyOs', code: 'DEF-567' }), { connected: true });
  assert.equal(ext.requests.length, 1, 'A web page must not replace an existing account');
});

test('external pairing rejects other origins, frames, extensions, actions, and malformed codes', async () => {
  const ext = extension();
  const message = { action: 'connectStudyOs', code: validCode };
  for (const sender of [
    { origin: 'https://studyos.no.example', frameId: 0 },
    { origin: 'http://studyos.no', frameId: 0 },
    { origin, frameId: 1 },
    { origin, frameId: 0, id: 'another-extension' },
  ]) {
    assert.equal(await ext.web(message, sender), null);
  }
  assert.equal(await ext.web({ action: 'disconnect' }), null);
  assert.match((await ext.web({ ...message, code: 'https://example.org' })).error, /invalid/i);
  assert.equal(ext.requests.length, 0);
});

test('bad and concurrent link attempts cannot change an active connection', async () => {
  let completeRedeem;
  const response = new Promise(resolve => { completeRedeem = resolve; });
  const ext = extension({ redeem: () => response });
  const first = ext.web({ action: 'connectStudyOs', code: validCode });
  const second = await ext.web({ action: 'connectStudyOs', code: 'DEF-567' });
  assert.match(second.error, /already in progress/i);
  completeRedeem(Response.json({ token: deviceToken }));
  assert.deepEqual(await first, { connected: true });
  assert.equal(ext.requests.length, 1);
  assert.equal(ext.stored.cloudToken, deviceToken);

  const expired = extension({
    stored: { cloudToken: deviceToken },
    redeem: () => Response.json({ error: 'Device code expired.' }, { status: 401 }),
  });
  assert.match((await expired.popup({ action: 'link', code: validCode })).error, /expired/i);
  assert.equal(expired.stored.cloudToken, deviceToken);
});
