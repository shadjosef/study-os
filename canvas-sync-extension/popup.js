const statusEl = document.getElementById('status');
const sitePill = document.getElementById('site-pill');
const resultsList = document.getElementById('results-list');
const pairPanel = document.getElementById('pair');
const pairForm = document.getElementById('pair-code-form');
const codeInput = document.getElementById('code');
const autoSyncWrap = document.getElementById('autosync-wrap');
const autoSyncCheckbox = document.getElementById('auto-sync');
const shareWrap = document.getElementById('share-wrap');
const shareCheckbox = document.getElementById('share-public');
const telemetryWrap = document.getElementById('telemetry-wrap');
const telemetryCheckbox = document.getElementById('focus-telemetry');
const syncBtn = document.getElementById('sync-btn');
const disconnectBtn = document.getElementById('disconnect-btn');

const CHIP_MAP = {
  canvas: document.getElementById('chip-canvas'),
  portal: document.getElementById('chip-portal'),
  timeedit: document.getElementById('chip-timeedit'),
  ed: document.getElementById('chip-ed'),
};

let openCount = 0;

function formatAge(ms) {
  if (!ms || !Number.isFinite(ms)) return '';
  const mins = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  if (mins < 5) return 'synced now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function updateTabChips(openSites = {}, lastSiteSyncAt = {}, meta = {}) {
  openCount = 0;
  const schoolLabel = meta.canvasSchool || '';
  if (CHIP_MAP.canvas) {
    const titleEl = CHIP_MAP.canvas.querySelector('.tab-chip-title');
    if (titleEl) {
      titleEl.textContent = schoolLabel ? `${schoolLabel} Canvas` : 'Canvas LMS';
    }
    if (meta.canvasOrigin && /^https:\/\//i.test(meta.canvasOrigin)) {
      CHIP_MAP.canvas.href = `${meta.canvasOrigin.replace(/\/$/, '')}/`;
    }
  }
  if (CHIP_MAP.timeedit) {
    const titleEl = CHIP_MAP.timeedit.querySelector('.tab-chip-title');
    const isTp = /tp\.(educloud|uio)\.no/i.test(meta.timeeditUrl || '');
    if (titleEl) {
      titleEl.textContent = isTp ? 'TP Plan' : 'TimeEdit / TP';
    }
    if (meta.timeeditUrl && /^https:\/\//i.test(meta.timeeditUrl)) {
      CHIP_MAP.timeedit.href = meta.timeeditUrl;
    }
  }
  if (CHIP_MAP.portal) {
    const showPortal = schoolLabel === 'BI Oslo' || Boolean(openSites.portal) || Number(lastSiteSyncAt?.portal || 0) > 0;
    CHIP_MAP.portal.hidden = !showPortal;
    document.getElementById('tabs-grid')?.classList.toggle('four-up', showPortal);
  }
  for (const key of ['canvas', 'portal', 'timeedit', 'ed']) {
    const chip = CHIP_MAP[key];
    const detected = Boolean(openSites[key]);
    if (detected) openCount += 1;
    if (!chip || chip.hidden) continue;
    chip.classList.toggle('detected', detected);
    const sub = chip.querySelector('.tab-chip-sub');
    const age = formatAge(Number(lastSiteSyncAt?.[key] || 0));
    if (sub) {
      sub.textContent = detected
        ? (age ? `● Ready · ${age}` : '● Tab ready')
        : (age ? `Synced ${age}` : 'Open tab ↗');
    }
  }
  sitePill.textContent = openCount ? `${openCount} tab${openCount === 1 ? '' : 's'} ready` : 'No school tab open';
  sitePill.classList.toggle('live', openCount > 0);
}

function showPair(message = 'Connect Study-OS Sync to your account.') {
  statusEl.textContent = message;
  resultsList.hidden = true;
  pairPanel.hidden = false;
  autoSyncWrap.hidden = true;
  shareWrap.hidden = true;
  if (telemetryWrap) telemetryWrap.hidden = true;
  syncBtn.hidden = true;
  disconnectBtn.hidden = true;
}

function formatResultLine(item) {
  const s = item.summary || {};
  if (!item.ok) {
    const name = item.site === 'canvas' ? 'Canvas' : item.site === 'portal' ? 'BI Portal' : item.site === 'timeedit' ? 'Timetable' : 'Ed';
    return { cls: 'err', text: `✕ ${name}: ${item.error}` };
  }
  if (item.site === 'portal') {
    const bits = [];
    if (s.courses) bits.push(`${s.courses} course${s.courses === 1 ? '' : 's'}`);
    if (s.events) bits.push(`${s.events} event${s.events === 1 ? '' : 's'}`);
    if (s.deadlines) bits.push(`${s.deadlines} deadline${s.deadlines === 1 ? '' : 's'}`);
    if (s.examLinks) bits.push(`${s.examLinks} exam link${s.examLinks === 1 ? '' : 's'}`);
    return { cls: 'ok', text: `✓ BI Portal: ${bits.join(', ') || 'synced'}` };
  }
  if (item.site === 'timeedit') {
    return { cls: 'ok', text: `✓ Timetable: ${s.eventCount || 0} classes synced to Schedule` };
  }
  if (item.site === 'ed') {
    const posts = s.threads ? `, ${s.threads} post${s.threads === 1 ? '' : 's'}` : '';
    const note = s.sharedPublic ? ` (${s.createdCount} new, ${s.updatedCount} merged)` : ' (private)';
    return { cls: 'ok', text: `✓ Ed: ${s.courses} course${s.courses === 1 ? '' : 's'}${posts}${note}` };
  }
  const school = s.school ? `${s.school} Canvas` : 'Canvas';
  const note = s.sharedPublic ? ` · ${s.createdCount} new, ${s.updatedCount} merged` : ' · private';
  return {
    cls: 'ok',
    text: `✓ ${school}: ${s.courses} course${s.courses === 1 ? '' : 's'}, ${s.deadlines} deadlines${note}`,
  };
}

async function refreshState(autoSync = false) {
  const info = await chrome.runtime.sendMessage({ action: 'status' });
  updateTabChips(info.openSites || {}, info.lastSiteSyncAt || {}, {
    canvasSchool: info.canvasSchool || '',
    canvasOrigin: info.canvasOrigin || '',
    timeeditUrl: info.timeeditUrl || '',
  });
  autoSyncCheckbox.checked = info.autoSyncEnabled !== false;
  shareCheckbox.checked = info.sharePublic !== false;
  if (telemetryCheckbox) telemetryCheckbox.checked = Boolean(info.focusTelemetryEnabled);

  if (!info.connectedCloud && !info.connectedDesktop) {
    showPair();
    return;
  }

  pairPanel.hidden = true;
  disconnectBtn.hidden = false;
  autoSyncWrap.hidden = false;
  shareWrap.hidden = false;
  if (telemetryWrap) telemetryWrap.hidden = false;

  if (openCount === 0) {
    const who = info.nickname ? `Connected as ${info.nickname}. ` : 'Connected to Study-OS. ';
    statusEl.textContent = `${who}Open your signed-in Canvas (BI, UiA, UiO, NTNU, etc.), TimeEdit/TP, or Ed tab, then click this extension once.`;
    syncBtn.hidden = true;
    return;
  }

  syncBtn.textContent = openCount === 1 ? 'Sync open tab now' : `Sync all ${openCount} open tabs`;
  syncBtn.hidden = false;

  if (autoSync) {
    await runSync();
  } else {
    const who = info.nickname ? `Connected as ${info.nickname} · ` : '';
    statusEl.textContent = `${who}Ready to sync ${openCount} open tab${openCount === 1 ? '' : 's'} in 1 click.`;
  }
}

async function runSync() {
  syncBtn.disabled = true;
  resultsList.hidden = true;
  statusEl.textContent = openCount > 1 ? `Syncing ${openCount} open tabs to Study-OS…` : 'Syncing to Study-OS…';
  try {
    const result = await chrome.runtime.sendMessage({
      action: 'syncAll',
      sharePublic: shareCheckbox.checked,
    });
    if (result.needsPair || result.state === 'pair') {
      showPair(result.error || 'Connection expired. Connect again on Study-OS.');
      return;
    }
    if (result.error) throw new Error(result.error);
    if (result.state === 'openSite') {
      statusEl.textContent = 'Open your school Canvas, TimeEdit/TP, or Ed Discussion tab first, then click Sync.';
      return;
    }
    const items = Array.isArray(result.results) ? result.results : [];
    const okCount = items.filter((r) => r.ok).length;
    statusEl.textContent = okCount === items.length
      ? 'Sync complete! Refresh studyos.no to see your updated courses & schedule.'
      : `Synced ${okCount}/${items.length} tabs — check details below.`;
    resultsList.innerHTML = '';
    for (const item of items) {
      const { cls, text } = formatResultLine(item);
      const li = document.createElement('li');
      li.className = cls;
      li.textContent = text;
      resultsList.appendChild(li);
    }
    resultsList.hidden = items.length === 0;
    syncBtn.textContent = 'Sync again';
  } catch (err) {
    statusEl.textContent = err.message || 'Sync failed.';
  } finally {
    syncBtn.disabled = false;
  }
}

pairForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const btn = pairForm.querySelector('button[type="submit"]');
  btn.disabled = true;
  statusEl.textContent = 'Connecting…';
  try {
    const res = await chrome.runtime.sendMessage({ action: 'link', code: codeInput.value.trim() });
    if (res.error) throw new Error(res.error);
    codeInput.value = '';
    await refreshState(true);
  } catch (err) {
    showPair(err.message || 'Could not pair code.');
  } finally {
    btn.disabled = false;
  }
});

autoSyncCheckbox.addEventListener('change', async () => {
  try {
    await chrome.runtime.sendMessage({ action: 'setAutoSync', autoSyncEnabled: autoSyncCheckbox.checked });
  } catch {}
});

shareCheckbox.addEventListener('change', async () => {
  try {
    await chrome.runtime.sendMessage({ action: 'setSharePublic', sharePublic: shareCheckbox.checked });
  } catch {}
});

telemetryCheckbox?.addEventListener('change', async () => {
  const want = Boolean(telemetryCheckbox.checked);
  if (want) {
    const granted = await chrome.permissions.request({ permissions: ['tabs'] }).catch(() => false);
    if (!granted) {
      telemetryCheckbox.checked = false;
      return;
    }
  }
  try {
    await chrome.runtime.sendMessage({ action: 'setFocusTelemetry', enabled: want });
  } catch {}
});

syncBtn.addEventListener('click', runSync);

disconnectBtn.addEventListener('click', async () => {
  try {
    await chrome.runtime.sendMessage({ action: 'disconnect' });
  } catch {}
  showPair('Disconnected. You can reconnect on Study-OS.');
});

refreshState(true).catch((err) => {
  statusEl.textContent = err?.message || 'Could not connect to extension background worker. Try reopening popup.';
});
