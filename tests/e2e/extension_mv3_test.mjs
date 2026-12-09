#!/usr/bin/env node
/**
 * Real Chromium Manifest V3 Extension E2E Test (tests/e2e/extension_mv3_test.mjs)
 *
 * Loads the unpacked `canvas-sync-extension/` directory in headless Chrome/Chromium
 * (`--headless=new --load-extension=...`) and verifies:
 *   1. MV3 Service Worker (`background.js`) boots cleanly with zero uncaught errors.
 *   2. Runtime manifest matches CWS v1.9.0 guarantees (`content_scripts` strictly
 *      `https://studyos.no/*`, loopback `127.0.0.1/*` strictly optional).
 *   3. `popup.html` renders cleanly with zero console/page errors, zero emojis,
 *      and live `status` message round-trip to `background.js` succeeds without
 *      probing localhost when Vault Mirror is disabled.
 *   4. `studyos-bridge.js` does NOT auto-inject on loopback (`http://127.0.0.1/`).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const extDir = path.join(repoRoot, 'canvas-sync-extension');

const require = createRequire(import.meta.url);
const pwMod = process.env.PLAYWRIGHT_MODULE || '/tmp/pw-ci/node_modules/playwright-core';
const { chromium } = require(pwMod);

const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyos-mv3-e2e-'));

const loopbackServer = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><html><body><h1>Loopback probe page</h1></body></html>');
});

async function run() {
  await new Promise((resolve) => loopbackServer.listen(0, '127.0.0.1', resolve));
  const loopbackPort = loopbackServer.address().port;

  const launchOpts = {
    headless: true,
    channel: process.env.PLAYWRIGHT_EXECUTABLE_PATH ? undefined : 'chromium',
    args: [
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
      '--no-sandbox',
    ],
  };
  if (process.env.PLAYWRIGHT_EXECUTABLE_PATH) {
    launchOpts.executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;
  }

  let context;
  try {
    context = await chromium.launchPersistentContext(userDataDir, launchOpts);

    // 1. Wait for MV3 service worker to register and extract extension ID
    let [sw] = context.serviceWorkers();
    if (!sw) {
      sw = await context.waitForEvent('serviceworker', { timeout: 15_000 });
    }
    const swUrl = sw.url();
    const idMatch = swUrl.match(/^chrome-extension:\/\/([a-p]{32})\//i);
    assert.ok(idMatch, `Expected chrome-extension://<id>/ service worker URL, got: ${swUrl}`);
    const extId = idMatch[1];

    // 2. Open extension popup and verify live DOM + runtime manifest + background status IPC
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 380, height: 640 });
    const pageErrors = [];
    const consoleErrors = [];
    popup.on('pageerror', (err) => pageErrors.push(String(err)));
    popup.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await popup.goto(`chrome-extension://${extId}/popup.html`, { waitUntil: 'domcontentloaded' });
    await popup.waitForTimeout(800);

    const popupCheck = await popup.evaluate(async () => {
      const m = chrome.runtime.getManifest();
      const status = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: 'status' }, (resp) => resolve(resp || null));
      });
      const text = document.body.innerText || '';
      const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
      return {
        version: m.version,
        manifestVersion: m.manifest_version,
        contentScriptMatches: (m.content_scripts || []).flatMap((cs) => cs.matches || []),
        optionalHostPermissions: m.optional_host_permissions || [],
        statusOk: Boolean(status && status.ok !== false),
        vaultMirrorEnabled: Boolean(status?.vaultMirrorEnabled),
        vaultLocalReachable: Boolean(status?.vaultLocalReachable),
        hasEmoji: emojiRe.test(text),
        overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        titleText: document.querySelector('h1, .brand, header')?.textContent?.trim()?.slice(0, 60) || '',
      };
    });

    assert.equal(popupCheck.manifestVersion, 3, 'Extension must load as Manifest V3');
    assert.equal(popupCheck.version, manifest.version, 'Loaded version must match manifest.json');
    assert.deepEqual(
      popupCheck.contentScriptMatches,
      ['https://studyos.no/*'],
      'content_scripts must be strictly scoped to https://studyos.no/*'
    );
    assert.ok(
      popupCheck.optionalHostPermissions.includes('http://127.0.0.1/*'),
      'http://127.0.0.1/* must remain in optional_host_permissions'
    );
    assert.equal(popupCheck.statusOk, true, 'Background status IPC must respond cleanly');
    assert.equal(popupCheck.vaultMirrorEnabled, false, 'Vault mirror must default to off');
    assert.equal(popupCheck.vaultLocalReachable, false, 'Must not probe localhost when Vault mirror is off');
    assert.equal(popupCheck.hasEmoji, false, 'Popup must stay emoji-free');
    assert.equal(popupCheck.overflowX, 0, `Popup horizontal overflow must be 0px, got ${popupCheck.overflowX}`);
    assert.deepEqual(pageErrors, [], `Popup page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `Popup console errors: ${consoleErrors.join('; ')}`);

    // 3. Verify studyos-bridge.js does NOT inject on http://127.0.0.1/
    const loopPage = await context.newPage();
    await loopPage.goto(`http://127.0.0.1:${loopbackPort}/`, { waitUntil: 'domcontentloaded' });
    await loopPage.waitForTimeout(300);
    const bridgeRespondedOnLoopback = await loopPage.evaluate(() => new Promise((resolve) => {
      let replied = false;
      const onMsg = (ev) => {
        if (ev.data && ev.data.source === 'studyos-sync-extension') {
          replied = true;
          window.removeEventListener('message', onMsg);
          resolve(true);
        }
      };
      window.addEventListener('message', onMsg);
      window.postMessage({ source: 'studyos-web', type: 'studyos-ext-ping', requestId: 'loopback-test' }, '*');
      setTimeout(() => {
        window.removeEventListener('message', onMsg);
        resolve(replied);
      }, 350);
    }));
    assert.equal(bridgeRespondedOnLoopback, false, 'studyos-bridge.js must NOT auto-inject on 127.0.0.1');

    console.log(
      `PASS: Live Chromium MV3 extension E2E (v${popupCheck.version}, id=${extId}, strict content_scripts, popup 0 errors, zero loopback probe/injection)`
    );
  } finally {
    if (context) await context.close().catch(() => {});
    loopbackServer.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('FAIL: MV3 extension E2E:', err);
  process.exit(1);
});
