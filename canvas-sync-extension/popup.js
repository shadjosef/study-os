const statusEl = document.getElementById('status');
const sitePill = document.getElementById('site-pill');
const resultsList = document.getElementById('results-list');
const vaultChangesBox = document.getElementById('vault-changes-box');
const vaultChangesSummary = document.getElementById('vault-changes-summary');
const vaultChangesList = document.getElementById('vault-changes-list');
const extVersionEl = document.getElementById('ext-version');
const pairPanel = document.getElementById('pair');
const pairForm = document.getElementById('pair-code-form');
const codeInput = document.getElementById('code');
const autoSyncWrap = document.getElementById('autosync-wrap');
const autoSyncCheckbox = document.getElementById('auto-sync');
const shareWrap = document.getElementById('share-wrap');
const shareCheckbox = document.getElementById('share-public');
const telemetryWrap = document.getElementById('telemetry-wrap');
const telemetryCheckbox = document.getElementById('focus-telemetry');
const vaultMirrorWrap = document.getElementById('vault-mirror-wrap');
const vaultMirrorCheckbox = document.getElementById('vault-mirror');
const vaultMirrorSub = document.getElementById('vault-mirror-sub');
const syncBtn = document.getElementById('sync-btn');
const wiseflowBtn = document.getElementById('wiseflow-sync-btn');
const wiseflowBtnLabel = document.getElementById('wiseflow-sync-label');
const wiseflowGradeBtn = document.getElementById('wiseflow-grade-btn');
const wiseflowGradeLabel = document.getElementById('wiseflow-grade-label');
const disconnectBtn = document.getElementById('disconnect-btn');
const logisticsBar = document.getElementById('exam-logistics-bar');
const logisticsTitle = document.getElementById('exam-logistics-title');
const logisticsSub = document.getElementById('exam-logistics-sub');

const SVG_NS = 'http://www.w3.org/2000/svg';

const CHIP_MAP = {
  canvas: document.getElementById('chip-canvas'),
  portal: document.getElementById('chip-portal'),
  timeedit: document.getElementById('chip-timeedit'),
  ed: document.getElementById('chip-ed'),
};

let openCount = 0;

function createSvgIcon(kind) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', kind === 'arrow' ? 'inline-ico' : 'res-ico');

  const addPath = (d) => {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  };

  if (kind === 'ok') {
    addPath('M3.5 8.5L6.5 11.5L12.5 4.8');
  } else if (kind === 'err') {
    addPath('M4.5 4.5L11.5 11.5');
    addPath('M11.5 4.5L4.5 11.5');
  } else if (kind === 'arrow') {
    svg.setAttribute('stroke-width', '1.8');
    addPath('M5 11L11 5');
    addPath('M6 5h5v5');
  }
  return svg;
}

function createLiveDot() {
  const dot = document.createElement('span');
  dot.className = 'live-dot';
  dot.setAttribute('aria-hidden', 'true');
  return dot;
}

function setPillStatus(count) {
  sitePill.replaceChildren();
  if (count > 0) {
    sitePill.appendChild(createLiveDot());
    sitePill.appendChild(document.createTextNode(`${count} tab${count === 1 ? '' : 's'} ready`));
  } else {
    sitePill.textContent = 'No school tab open';
  }
  sitePill.classList.toggle('live', count > 0);
}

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
    const portalLabel = meta.portalLabel || (schoolLabel === 'BI Oslo' ? 'BI Portal' : 'Studentweb');
    const portalUrl = meta.portalUrl || (schoolLabel === 'BI Oslo' ? 'https://portal.bi.no/' : 'https://fsweb.no/studentweb/');
    const showPortal = Boolean(schoolLabel) || Boolean(openSites.portal) || Number(lastSiteSyncAt?.portal || 0) > 0;
    const titleEl = CHIP_MAP.portal.querySelector('.tab-chip-title');
    if (titleEl) titleEl.textContent = portalLabel;
    if (/^https:\/\//i.test(portalUrl)) CHIP_MAP.portal.href = portalUrl;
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
      sub.replaceChildren();
      if (detected) {
        sub.appendChild(createLiveDot());
        sub.appendChild(document.createTextNode(age ? `Ready · ${age}` : 'Tab ready'));
      } else if (age) {
        sub.textContent = `Synced ${age}`;
      } else {
        sub.appendChild(document.createTextNode('Open tab'));
        sub.appendChild(createSvgIcon('arrow'));
      }
    }
  }
  if (logisticsBar) {
    const month = new Date().getMonth() + 1;
    const isExamSeason = month === 5 || month === 6 || month === 11 || month === 12;
    const logAt = Number(meta.lastExamLogisticsAt || 0);
    const showBar = Boolean(meta.examPortalTabOpen) || logAt > 0 || isExamSeason;
    logisticsBar.hidden = !showBar;
    if (showBar) {
      const plat = meta.lastExamLogisticsPlatform || (/inspera/i.test(meta.examPortalUrl || '') ? 'Inspera' : 'WISEflow');
      if (logisticsTitle) logisticsTitle.textContent = `${plat} Room & Seat`;
      if (meta.examPortalUrl && /^https:\/\//i.test(meta.examPortalUrl)) logisticsBar.href = meta.examPortalUrl;
      const ageHrs = logAt > 0 ? (Date.now() - logAt) / 3600000 : Infinity;
      const isFresh = logAt > 0 && ageHrs < 6;
      const isStale = logAt > 0 && ageHrs >= 6;
      logisticsBar.classList.toggle('is-live', Boolean(meta.examPortalTabOpen));
      logisticsBar.classList.toggle('is-fresh', isFresh);
      logisticsBar.classList.toggle('is-stale', isStale);
      if (logisticsSub) {
        logisticsSub.replaceChildren();
        if (meta.examPortalTabOpen) {
          logisticsSub.appendChild(createLiveDot());
          logisticsSub.appendChild(document.createTextNode(logAt > 0 ? `Ready · ${formatAge(logAt)}` : 'Tab ready'));
        } else if (logAt > 0) {
          const ageTxt = formatAge(logAt);
          logisticsSub.textContent = isStale ? `Checked ${ageTxt} · re-check` : `Checked ${ageTxt}`;
        } else {
          logisticsSub.appendChild(document.createTextNode('Log location'));
          logisticsSub.appendChild(createSvgIcon('arrow'));
        }
      }
    }
  }
  setPillStatus(openCount);
}

function formatBytesShort(n) {
  const b = Number(n || 0);
  if (!Number.isFinite(b) || b <= 0) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

function renderVaultChanges(items = [], { heading = '', open = false, emptyNote = '' } = {}) {
  if (!vaultChangesBox || !vaultChangesList || !vaultChangesSummary) return;
  const clean = Array.isArray(items) ? items.filter((it) => it && it.name) : [];
  if (!clean.length && !emptyNote) {
    vaultChangesBox.hidden = true;
    vaultChangesBox.open = false;
    return;
  }
  vaultChangesSummary.textContent = heading || (clean.length
    ? `Added & updated in Vault (${clean.length})`
    : emptyNote);
  vaultChangesList.replaceChildren();
  for (const it of clean.slice(0, 25)) {
    const li = document.createElement('li');
    const tag = document.createElement('span');
    const isUpd = it.action === 'updated';
    tag.className = `chg-tag ${isUpd ? 'is-upd' : 'is-new'}`;
    tag.textContent = isUpd ? 'UPD' : 'NEW';
    li.appendChild(tag);
    if (it.courseCode) {
      const cc = document.createElement('span');
      cc.className = 'chg-course';
      cc.textContent = String(it.courseCode).slice(0, 12);
      li.appendChild(cc);
    }
    const nm = document.createElement('span');
    nm.className = 'chg-name';
    nm.textContent = String(it.name);
    nm.title = it.relPath ? `${it.name} (${it.relPath})` : String(it.name);
    li.appendChild(nm);
    const sz = formatBytesShort(it.size);
    if (sz) {
      const szEl = document.createElement('span');
      szEl.className = 'chg-size';
      szEl.textContent = sz;
      li.appendChild(szEl);
    }
    vaultChangesList.appendChild(li);
  }
  vaultChangesBox.hidden = false;
  vaultChangesBox.open = Boolean(open && clean.length > 0);
}

function showPair(message = 'Connect Study-OS Sync to your account.') {
  statusEl.textContent = message;
  resultsList.hidden = true;
  if (vaultChangesBox) vaultChangesBox.hidden = true;
  pairPanel.hidden = false;
  autoSyncWrap.hidden = true;
  shareWrap.hidden = true;
  if (telemetryWrap) telemetryWrap.hidden = true;
  if (vaultMirrorWrap) vaultMirrorWrap.hidden = true;
  syncBtn.hidden = true;
  disconnectBtn.hidden = true;
}

function formatResultLine(item) {
  const s = item.summary || {};
  if (!item.ok) {
    const name = item.site === 'canvas' ? 'Canvas' : item.site === 'portal' ? (s.portalLabel || 'Portal') : item.site === 'timeedit' ? 'Timetable' : 'Ed';
    return { cls: 'err', text: `${name}: ${item.error}` };
  }
  if (item.site === 'portal') {
    const bits = [];
    if (s.logisticsCount) bits.push(`${s.logisticsCount} exam room${s.logisticsCount === 1 ? '' : 's'}/seat${s.logisticsCount === 1 ? '' : 's'}`);
    if (s.courses) bits.push(`${s.courses} course${s.courses === 1 ? '' : 's'}`);
    if (s.events) bits.push(`${s.events} event${s.events === 1 ? '' : 's'}`);
    if (s.deadlines) bits.push(`${s.deadlines} deadline${s.deadlines === 1 ? '' : 's'}`);
    if (s.examLinks) bits.push(`${s.examLinks} exam link${s.examLinks === 1 ? '' : 's'}`);
    return { cls: 'ok', text: `${s.portalLabel || 'BI Portal'}: ${bits.join(', ') || 'synced'}` };
  }
  if (item.site === 'timeedit') {
    return { cls: 'ok', text: `Timetable: ${s.eventCount || 0} classes synced to Schedule` };
  }
  if (item.site === 'ed') {
    const posts = s.threads ? `, ${s.threads} post${s.threads === 1 ? '' : 's'}` : '';
    const note = s.sharedPublic ? ` (${s.createdCount} new, ${s.updatedCount} merged)` : ' (private)';
    return { cls: 'ok', text: `Ed: ${s.courses} course${s.courses === 1 ? '' : 's'}${posts}${note}` };
  }
  const school = s.school ? `${s.school} Canvas` : 'Canvas';
  const examBits = s.examLinks ? `, ${s.examLinks} exam link${s.examLinks === 1 ? '' : 's'}` : '';
  const vaultBits = s.vaultMirrored
    ? (s.vaultMirroredFiles > 0
      ? ` · Vault +${s.vaultMirroredFiles} file${s.vaultMirroredFiles === 1 ? '' : 's'}`
      : s.vaultMirroredPages > 0
      ? ` · Vault +${s.vaultMirroredPages} page${s.vaultMirroredPages === 1 ? '' : 's'}`
      : ' · Vault up to date')
    : '';
  const note = s.sharedPublic ? ` · ${s.createdCount} new, ${s.updatedCount} merged` : ' · private';
  return {
    cls: 'ok',
    text: `${school}: ${s.courses} course${s.courses === 1 ? '' : 's'}, ${s.deadlines} deadlines${examBits}${vaultBits}${note}`,
  };
}

async function refreshState(autoSync = false) {
  const info = await chrome.runtime.sendMessage({ action: 'status' });
  if (extVersionEl && info.extensionVersion) {
    extVersionEl.textContent = `v${info.extensionVersion}`;
  }
  updateTabChips(info.openSites || {}, info.lastSiteSyncAt || {}, {
    canvasSchool: info.canvasSchool || '',
    canvasOrigin: info.canvasOrigin || '',
    portalLabel: info.portalLabel || '',
    portalUrl: info.portalUrl || '',
    examPortalUrl: info.examPortalUrl || '',
    lastExamLogisticsAt: info.lastExamLogisticsAt || 0,
    lastExamLogisticsCount: info.lastExamLogisticsCount || 0,
    lastExamLogisticsPlatform: info.lastExamLogisticsPlatform || '',
    examPortalTabOpen: Boolean(info.examPortalTabOpen),
    wiseflowTabOpen: Boolean(info.wiseflowTabOpen),
    timeeditUrl: info.timeeditUrl || '',
  });
  autoSyncCheckbox.checked = info.autoSyncEnabled !== false;
  shareCheckbox.checked = info.sharePublic !== false;
  if (telemetryCheckbox) telemetryCheckbox.checked = Boolean(info.focusTelemetryEnabled);
  if (vaultMirrorCheckbox) {
    vaultMirrorCheckbox.checked = Boolean(info.vaultMirrorEnabled);
    if (vaultMirrorSub) {
      const vm = info.vaultMirrorStatus || {};
      const shortPath = (info.vaultMirrorPath || vm.vaultPath || '').split(/[\\/]/).filter(Boolean).slice(-2).join('/');
      if (info.vaultMirrorEnabled && vm.available && vm.enabled) {
        const counts = `${vm.courseCount || 0} courses, ${vm.fileCount || 0} files`;
        vaultMirrorSub.textContent = shortPath
          ? `Live -> ${shortPath} (${counts})`
          : `Live localhost mirror active (${counts})`;
      } else if (info.vaultMirrorEnabled) {
        vaultMirrorSub.textContent = shortPath
          ? `Paused (open Study-OS Desktop to mirror to ${shortPath})`
          : 'Paused (open Study-OS Desktop on 127.0.0.1:8765 to mirror)';
      } else {
        vaultMirrorSub.textContent = 'Mirrors courses, Markdown pages, deadlines & PDFs straight to your Study-OS Desktop folder over localhost.';
      }
    }
    if (info.vaultMirrorEnabled && !autoSync) {
      const savedChanges = info.lastVaultSyncChanges?.items?.length
        ? info.lastVaultSyncChanges
        : (info.vaultMirrorStatus?.recentChanges?.length
          ? { at: 0, items: info.vaultMirrorStatus.recentChanges }
          : null);
      if (savedChanges?.items?.length) {
        const age = savedChanges.at ? ` · ${formatAge(savedChanges.at)}` : '';
        renderVaultChanges(savedChanges.items, {
          heading: `Recent Vault files (${savedChanges.items.length})${age}`,
          open: false,
        });
      }
    }
  }

  if (!info.connectedCloud && !info.connectedDesktop) {
    showPair();
    return;
  }

  pairPanel.hidden = true;
  disconnectBtn.hidden = false;
  autoSyncWrap.hidden = false;
  shareWrap.hidden = false;
  if (telemetryWrap) telemetryWrap.hidden = false;
  if (vaultMirrorWrap) vaultMirrorWrap.hidden = false;

  if (openCount === 0) {
    const who = info.nickname ? `Connected as ${info.nickname}. ` : 'Connected to Study-OS. ';
    statusEl.textContent = `${who}Open your signed-in Canvas (BI, NTNU, UiO, UiB, UiA, etc.), TimeEdit/TP, or Ed tab, then click this extension once.`;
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
    resultsList.replaceChildren();
    const allVaultChanges = [];
    let anyVaultMirrored = false;
    for (const item of items) {
      const { cls, text } = formatResultLine(item);
      const li = document.createElement('li');
      li.className = cls;
      li.appendChild(createSvgIcon(cls));
      const span = document.createElement('span');
      span.textContent = text;
      li.appendChild(span);
      resultsList.appendChild(li);
      if (item.ok && item.summary?.vaultMirrored) {
        anyVaultMirrored = true;
        if (Array.isArray(item.summary.vaultChangedItems)) {
          allVaultChanges.push(...item.summary.vaultChangedItems);
        }
      }
    }
    resultsList.hidden = items.length === 0;
    if (anyVaultMirrored) {
      renderVaultChanges(allVaultChanges, {
        heading: allVaultChanges.length
          ? `Files added & updated in Vault (${allVaultChanges.length})`
          : 'Vault up to date (0 new files)',
        open: allVaultChanges.length > 0,
        emptyNote: 'Vault up to date (0 new files)',
      });
    }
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

vaultMirrorCheckbox?.addEventListener('change', async () => {
  const want = Boolean(vaultMirrorCheckbox.checked);
  if (want) {
    const granted = await chrome.permissions.request({ origins: ['http://127.0.0.1/*'] }).catch(() => false);
    if (!granted) {
      vaultMirrorCheckbox.checked = false;
      if (vaultMirrorSub) vaultMirrorSub.textContent = 'Localhost (127.0.0.1) access is required for Desktop Vault auto-sync.';
      return;
    }
  }
  vaultMirrorCheckbox.disabled = true;
  try {
    const res = await chrome.runtime.sendMessage({ action: 'setVaultMirror', enabled: want });
    if (!res?.ok) {
      vaultMirrorCheckbox.checked = false;
      if (vaultMirrorSub) vaultMirrorSub.textContent = res?.error || 'Could not connect to Study-OS Desktop Vault.';
    } else if (want) {
      const shortPath = (res.vaultPath || '').split(/[\\/]/).filter(Boolean).slice(-2).join('/');
      const vm = res.status || {};
      if (vaultMirrorSub) {
        vaultMirrorSub.textContent = shortPath
          ? `Live -> ${shortPath} (${vm.courseCount || 0} courses, ${vm.fileCount || 0} files)`
          : 'Live localhost mirror connected to Study-OS Desktop.';
      }
    } else if (vaultMirrorSub) {
      vaultMirrorSub.textContent = 'Mirrors courses, Markdown pages, deadlines & PDFs straight to your Study-OS Desktop folder over localhost.';
    }
  } catch {
    vaultMirrorCheckbox.checked = false;
  } finally {
    vaultMirrorCheckbox.disabled = false;
  }
});

const OPTIONAL_PORTAL_ORIGINS = [
  'https://fsweb.no/*',
  'https://studentweb.uio.no/*',
  'https://europe.wiseflow.net/*',
  'https://*.wiseflow.net/*',
  'https://*.inspera.no/*',
  'https://inspera.oslomet.no/*',
];
const WISEFLOW_ORIGINS = [
  'https://europe.wiseflow.net/*',
  'https://*.wiseflow.net/*',
];

function formatWiseflowExamRow(item) {
  const code = item.courseCode || item.title || 'Exam';
  const datePart = [item.examDate || item.dateText, item.timeText].filter(Boolean).join(' ');
  const placePart = [item.room || item.location, item.seat ? `Seat ${item.seat}` : ''].filter(Boolean).join(' · ');
  return [code, datePart, placePart].filter(Boolean).join(' · ');
}

async function runWiseflowPull() {
  if (!wiseflowBtn) return;
  wiseflowBtn.disabled = true;
  if (wiseflowBtnLabel) wiseflowBtnLabel.textContent = 'Pulling WISEflow seats…';
  resultsList.hidden = true;
  statusEl.textContent = 'Reading upcoming exam rooms & seats from your open WISEflow tab…';
  try {
    const res = await chrome.runtime.sendMessage({ action: 'syncWiseflowLogistics' });
    if (res?.needsWiseflowTab) {
      const targetUrl = (typeof res.loginUrl === 'string' && /^https:\/\//i.test(res.loginUrl))
        ? res.loginUrl
        : 'https://europe.wiseflow.net/';
      statusEl.textContent = 'Opened WISEflow — sign in via Feide, then click Pull WISEflow Exam Seats again.';
      await chrome.tabs.create({ url: targetUrl }).catch(() => {});
      return;
    }
    if (res?.needsLogin) {
      statusEl.textContent = res.error || 'Sign in to WISEflow in your open tab, then click Pull again.';
      return;
    }
    if (!res?.ok) {
      statusEl.textContent = res?.error || 'Could not pull WISEflow exam seats.';
      return;
    }
    const items = Array.isArray(res.items) ? res.items : [];
    if (!items.length) {
      statusEl.textContent = 'No upcoming WISEflow exam rooms or seats found on this tab.';
      return;
    }
    const codes = items
      .map((x) => x.courseCode || x.title)
      .filter(Boolean)
      .slice(0, 5)
      .join(', ');
    statusEl.textContent = `Synced ${items.length} exam seat${items.length === 1 ? '' : 's'}${codes ? `: ${codes}` : ''}`;
    resultsList.replaceChildren();
    for (const item of items) {
      const li = document.createElement('li');
      li.className = 'ok';
      li.appendChild(createSvgIcon('ok'));
      const span = document.createElement('span');
      span.textContent = formatWiseflowExamRow(item);
      li.appendChild(span);
      resultsList.appendChild(li);
    }
    resultsList.hidden = false;
    if (logisticsBar && !logisticsBar.hidden) {
      logisticsBar.classList.add('is-live', 'is-fresh');
      logisticsBar.classList.remove('is-stale');
      if (logisticsSub) {
        logisticsSub.replaceChildren();
        logisticsSub.appendChild(createLiveDot());
        logisticsSub.appendChild(document.createTextNode('Ready · synced now'));
      }
    }
  } catch (err) {
    statusEl.textContent = err?.message || 'Could not pull WISEflow exam seats.';
  } finally {
    wiseflowBtn.disabled = false;
    if (wiseflowBtnLabel) wiseflowBtnLabel.textContent = 'Pull WISEflow Exam Seats';
  }
}

wiseflowBtn?.addEventListener('click', async () => {
  if (chrome.permissions?.request) {
    const granted = await chrome.permissions.request({ origins: WISEFLOW_ORIGINS }).catch(() => false);
    if (!granted) {
      statusEl.textContent = 'Allow read-only WISEflow access when prompted to pull your exam room and seat.';
      return;
    }
  }
  await runWiseflowPull();
});

wiseflowGradeBtn?.addEventListener('click', async () => {
  if (chrome.permissions?.request) {
    const origins = [
      ...WISEFLOW_ORIGINS,
      'https://api.eu.wiseflow.io/*',
      'https://wf-eu-central-1-production-author-assets.s3.eu-central-1.amazonaws.com/*',
    ];
    const granted = await chrome.permissions.request({ origins }).catch(() => false);
    if (!granted) {
      // Fallback: request core WISEflow origins only (text MCQs still work cleanly!)
      const coreOk = await chrome.permissions.request({ origins: WISEFLOW_ORIGINS }).catch(() => false);
      if (!coreOk) {
        statusEl.textContent = 'Allow read-only WISEflow access when prompted to grade an ended paper.';
        return;
      }
    }
  }
  wiseflowGradeBtn.disabled = true;
  if (wiseflowGradeLabel) wiseflowGradeLabel.textContent = 'Reading ended WISEflow paper…';
  statusEl.textContent = 'Reading your ended WISEflow submission (strictly post-exam only)…';
  try {
    const res = await chrome.runtime.sendMessage({ action: 'captureWiseflowSubmission', pushToStudyOs: true });
    if (!res?.ok) {
      statusEl.textContent = res?.error || 'Could not read submitted WISEflow paper.';
      return;
    }
    const qCount = Array.isArray(res.items) ? res.items.length : 0;
    statusEl.textContent = `Sent ${qCount} submitted question${qCount === 1 ? '' : 's'} to Study-OS! Opening grader…`;
  } catch (err) {
    statusEl.textContent = err?.message || 'Could not capture submitted WISEflow paper.';
  } finally {
    wiseflowGradeBtn.disabled = false;
    if (wiseflowGradeLabel) wiseflowGradeLabel.textContent = 'Grade Submitted WISEflow Paper';
  }
});

function optionalOriginPatternForUrl(rawHref) {
  try {
    const h = new URL(rawHref).hostname.toLowerCase();
    if (h === 'fsweb.no') return 'https://fsweb.no/*';
    if (h === 'studentweb.uio.no') return 'https://studentweb.uio.no/*';
    if (h === 'europe.wiseflow.net' || h.endsWith('.wiseflow.net')) return 'https://*.wiseflow.net/*';
    if (h === 'inspera.oslomet.no') return 'https://inspera.oslomet.no/*';
    if (h.endsWith('.inspera.no')) return 'https://*.inspera.no/*';
  } catch {}
  return '';
}

CHIP_MAP.portal?.addEventListener('click', async (event) => {
  const href = CHIP_MAP.portal?.href || '';
  const pattern = optionalOriginPatternForUrl(href);
  if (pattern && chrome.permissions?.request) {
    event.preventDefault();
    await chrome.permissions.request({ origins: [pattern] }).catch(() => false);
    if (/^https:\/\//i.test(href)) await chrome.tabs.create({ url: href }).catch(() => {});
  }
});

logisticsBar?.addEventListener('click', async (event) => {
  const href = logisticsBar?.href || '';
  const pattern = optionalOriginPatternForUrl(href);
  if (pattern && chrome.permissions?.request) {
    event.preventDefault();
    await chrome.permissions.request({ origins: [pattern] }).catch(() => false);
    if (/^https:\/\//i.test(href)) await chrome.tabs.create({ url: href }).catch(() => {});
  }
});

syncBtn.addEventListener('click', async () => {
  const portalHref = CHIP_MAP.portal?.href || '';
  if (!CHIP_MAP.portal?.hidden && /fsweb\.no|studentweb\.uio\.no|wiseflow\.net|inspera/i.test(portalHref)) {
    await chrome.permissions?.request?.({ origins: OPTIONAL_PORTAL_ORIGINS }).catch(() => false);
  }
  await runSync();
});

disconnectBtn.addEventListener('click', async () => {
  try {
    await chrome.runtime.sendMessage({ action: 'disconnect' });
  } catch {}
  showPair('Disconnected. You can reconnect on Study-OS.');
});

refreshState(true).catch((err) => {
  statusEl.textContent = err?.message || 'Could not connect to extension background worker. Try reopening popup.';
});
