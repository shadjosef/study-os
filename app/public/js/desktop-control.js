/* Study-OS Opt-In Desktop Telemetry, Focus Shield & Zero-Rebuild Companion Bridge
 * Zero dependencies · Dual-mode:
 *   1. Local Desktop Mode (127.0.0.1 / localhost OR live studyos.no / PWA bridged to 127.0.0.1:8765):
 *      - Master opt-in toggle, 1-click Pause / Incognito, Focus Shield toggle, Study Block Lock
 *      - Today's per-app & category breakdown bars (Deep Study, Reading, Browser, Distraction, Idle)
 *      - Verifiable Privacy Proof badge (0 network uploads · 0 keystrokes · 0 screenshots + sourceSha256)
 *      - Download Verifiable Audit JSON (/api/desktop/export)
 *   2. Web Mode (studyos.no / static build / installed PWA):
 *      - Auto-Updating Desktop App (PWA) install callout wired to window.StudyPWA
 *      - Opt-in "Connect Local Companion (127.0.0.1:8765)" bridge with localStorage auto-reconnect
 *      - Verifiable macOS, Windows & Linux companion archives, SHA256SUMS.txt, Audit Spec & clone command.
 */
'use strict';

window.StudyDesktopControl = (() => {
  const REPO_URL = 'https://github.com/shadjosef/study-os';
  const RELEASES_URL = `${REPO_URL}/releases`;
  const DL_MAC_URL = `${REPO_URL}/releases/latest/download/Study-OS-Desktop-macOS.zip`;
  const DL_WIN_URL = `${REPO_URL}/releases/latest/download/Study-OS-Desktop-Windows.zip`;
  const DL_LINUX_URL = `${REPO_URL}/releases/latest/download/Study-OS-Desktop-Linux.zip`;
  const DL_SUMS_URL = `${REPO_URL}/releases/latest/download/SHA256SUMS.txt`;
  const AUDIT_DOC_URL = `${REPO_URL}/blob/main/docs/DESKTOP_TELEMETRY.md`;
  const QUICK_CLONE_CMD = 'git clone https://github.com/shadjosef/study-os.git && cd study-os && python3 app/server.py --open';
  const VERIFY_SUMS_CMD = 'shasum -a 256 -c SHA256SUMS.txt';
  const LOCAL_BRIDGE_ORIGIN = 'http://127.0.0.1:8765';
  const TRUSTED_WEB_ORIGINS = ['https://studyos.no', 'https://shadjosef.github.io'];
  const BRIDGE_OPT_IN_KEY = 'study-os-desktop-companion-bridge';

  const svgIcon = (paths, cls = 'dc-ico') =>
    `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

  const ICONS = {
    monitor: svgIcon('<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/>'),
    download: svgIcon('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>'),
    link: svgIcon('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
    unlink: svgIcon('<path d="m18.84 12.25 1.72-1.71a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="m5.17 11.75-1.71 1.71a5 5 0 0 0 7.07 7.07l1.71-1.71"/><line x1="8" y1="2" x2="8" y2="5"/><line x1="2" y1="8" x2="5" y2="8"/><line x1="16" y1="19" x2="16" y2="22"/><line x1="19" y1="16" x2="22" y2="16"/>'),
    shield: svgIcon('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>'),
    check: svgIcon('<polyline points="20 6 9 17 4 12"/>'),
    external: svgIcon('<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>', 'dc-ico dc-ico-sm'),
    copy: svgIcon('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>', 'dc-ico dc-ico-sm'),
    close: svgIcon('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>', 'dc-ico dc-ico-xs'),
  };

  const CATEGORY_META = [
    { key: 'deep_study', label: 'Deep Study / IDE', color: '#0f766e' },
    { key: 'reading_notes', label: 'Reading / Notes', color: '#2563eb' },
    { key: 'browser', label: 'Browser', color: '#d97706' },
    { key: 'distraction', label: 'Distraction', color: '#dc2626' },
    { key: 'other', label: 'Other', color: '#64748b' },
    { key: 'idle', label: 'System Idle', color: '#94a3b8' },
  ];

  const CATEGORY_LABELS = Object.fromEntries(CATEGORY_META.map((c) => [c.key, c.label]));
  const CATEGORY_COLORS = Object.fromEntries(CATEGORY_META.map((c) => [c.key, c.color]));

  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const fmtDuration = (sec) => {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (s === 0) return '0m';
    if (s < 60) return `${s}s`;
    const mins = Math.round(s / 60);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
  };

  const fmtPlatform = (p) => {
    if (p === 'darwin') return 'macOS';
    if (p === 'win32') return 'Windows';
    if (p === 'linux') return 'Linux';
    return String(p || 'Desktop');
  };

  function readBridgeOptIn() {
    try {
      return localStorage.getItem(BRIDGE_OPT_IN_KEY) === 'on';
    } catch {
      return false;
    }
  }

  function writeBridgeOptIn(on) {
    try {
      if (on) localStorage.setItem(BRIDGE_OPT_IN_KEY, 'on');
      else localStorage.removeItem(BRIDGE_OPT_IN_KEY);
    } catch {}
  }

  const state = {
    mode: 'unknown', // 'local' | 'web' | 'unknown'
    viaBridge: false,
    bridgeOptIn: readBridgeOptIn(),
    bridgeConnecting: false,
    bridgeNotice: '',
    pwaHint: '',
    status: null,
    extTelemetry: null,
    updateStatus: null,
    updating: false,
    updateNotice: '',
    busy: false,
    error: '',
    container: null,
    pollTimer: null,
    lastWorkMode: null,
  };

  let analyticsObserver = null;
  let autoMounting = false;
  let livePoller = null;
  let lastLiveFetchAt = 0;
  let bridgeBackoffUntil = 0;
  let deferredInstallPrompt = null;

  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    deferredInstallPrompt = ev;
    if (state.container?.isConnected) renderCurrent();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    state.pwaHint = '';
    if (state.container?.isConnected) renderCurrent();
  });

  window.addEventListener('studyos:pwa-ready', () => {
    if (state.container?.isConnected) renderCurrent();
  });

  function ensureStyles() {
    if (document.getElementById('study-desktop-control-styles')) return;
    const style = document.createElement('style');
    style.id = 'study-desktop-control-styles';
    style.textContent = `
      .dc-card {
        background: var(--panel, #ffffff);
        border: 1px solid var(--border, var(--line, rgba(17, 22, 21, 0.1)));
        border-radius: var(--radius, 18px);
        padding: 18px 20px;
        margin-bottom: 14px;
        color: var(--text, var(--ink, #111615));
        box-shadow: var(--shadow, 0 1px 2px rgba(15, 23, 21, 0.04));
        max-width: 100%;
        min-width: 0;
        overflow-wrap: anywhere;
        overflow-x: clip;
      }
      .dc-ico {
        width: 15px;
        height: 15px;
        flex-shrink: 0;
        display: inline-block;
        vertical-align: -2px;
      }
      .dc-ico-sm {
        width: 13px;
        height: 13px;
      }
      .dc-ico-xs {
        width: 11px;
        height: 11px;
        vertical-align: -1px;
      }
      .dc-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        margin-bottom: 12px;
      }
      .dc-eyebrow {
        display: inline-block;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--accent, #0f6e57);
        margin-bottom: 3px;
      }
      .dc-title {
        margin: 0;
        font-size: 16.5px;
        font-weight: 700;
        line-height: 1.25;
        color: var(--text, var(--ink, #111615));
      }
      .dc-sub {
        margin: 4px 0 0;
        font-size: 13px;
        color: var(--muted, #4e5c59);
        line-height: 1.45;
      }
      .dc-badges {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .dc-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 700;
        border: 1px solid var(--border, var(--line, rgba(17, 22, 21, 0.1)));
        background: var(--panel-alt, #eef2f5);
        color: var(--text, var(--ink, #111615));
        white-space: nowrap;
      }
      .dc-pill.is-live {
        background: var(--good-soft, rgba(18, 104, 64, 0.12));
        color: var(--good, #126840);
        border-color: transparent;
      }
      .dc-pill.is-paused {
        background: var(--warn-soft, rgba(217, 119, 6, 0.14));
        color: var(--warn, #8a4f04);
        border-color: transparent;
      }
      .dc-pill.is-off {
        background: var(--panel-alt, #eef2f5);
        color: var(--muted, #4e5c59);
      }
      .dc-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: currentColor;
        display: inline-block;
      }
      .dc-pwa-callout {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
        padding: 13px 15px;
        border-radius: 14px;
        border: 1px solid var(--accent-soft, rgba(15, 110, 87, 0.28));
        background: var(--accent-soft, rgba(15, 110, 87, 0.08));
        margin: 0 0 12px;
      }
      .dc-pwa-copy {
        display: flex;
        align-items: flex-start;
        gap: 11px;
        flex: 1 1 260px;
        min-width: 0;
      }
      .dc-pwa-icon {
        width: 34px;
        height: 34px;
        border-radius: 10px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        background: var(--accent, #0f6e57);
        color: #ffffff;
      }
      html[data-theme="dark"] .dc-pwa-icon {
        color: #091512;
      }
      .dc-pwa-copy strong {
        display: block;
        font-size: 13.5px;
        line-height: 1.3;
        color: var(--text, var(--ink, #111615));
      }
      .dc-pwa-copy p {
        margin: 3px 0 0;
        font-size: 12.5px;
        line-height: 1.42;
        color: var(--muted, #4e5c59);
      }
      .dc-pwa-hint {
        margin: 6px 0 0;
        font-size: 12px;
        line-height: 1.4;
        color: var(--text, var(--ink, #111615));
        font-weight: 500;
      }
      .dc-bridge-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        padding: 11px 14px;
        border-radius: 13px;
        border: 1px solid var(--border, var(--line, rgba(17, 22, 21, 0.11)));
        background: var(--panel-alt, #eef2f5);
        margin: 0 0 12px;
      }
      .dc-bridge-copy {
        flex: 1 1 240px;
        min-width: 0;
      }
      .dc-bridge-copy strong {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 13px;
        line-height: 1.3;
        color: var(--text, var(--ink, #111615));
      }
      .dc-bridge-copy small {
        display: block;
        margin-top: 3px;
        font-size: 12px;
        line-height: 1.4;
        color: var(--muted, #4e5c59);
      }
      .dc-bridge-notice {
        margin: 6px 0 0;
        font-size: 12px;
        line-height: 1.4;
        color: var(--warn, #8a4f04);
        font-weight: 600;
      }
      .dc-controls-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
        gap: 10px;
        margin: 12px 0 14px;
      }
      .dc-toggle-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 11px 13px;
        border-radius: 13px;
        border: 1px solid var(--border, var(--line, rgba(17, 22, 21, 0.1)));
        background: var(--panel-alt, #eef2f5);
        min-width: 0;
      }
      .dc-toggle-copy {
        min-width: 0;
        flex: 1;
      }
      .dc-toggle-copy strong {
        display: block;
        font-size: 13px;
        line-height: 1.3;
        color: var(--text, var(--ink, #111615));
      }
      .dc-toggle-copy small {
        display: block;
        font-size: 11.5px;
        color: var(--muted, #4e5c59);
        line-height: 1.35;
        margin-top: 2px;
      }
      .dc-switch {
        position: relative;
        flex-shrink: 0;
        width: 42px;
        height: 24px;
        border-radius: 999px;
        border: 1px solid var(--border, var(--line, rgba(17, 22, 21, 0.16)));
        background: var(--panel, #ffffff);
        cursor: pointer;
        padding: 0;
        transition: background 0.16s ease, border-color 0.16s ease;
      }
      .dc-switch::after {
        content: '';
        position: absolute;
        top: 2px;
        left: 2px;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: var(--muted, #4e5c59);
        transition: transform 0.16s ease, background 0.16s ease;
      }
      .dc-switch[aria-checked="true"] {
        background: var(--accent, #0f6e57);
        border-color: var(--accent, #0f6e57);
      }
      .dc-switch[aria-checked="true"]::after {
        transform: translateX(18px);
        background: #ffffff;
      }
      html[data-theme="dark"] .dc-switch[aria-checked="true"]::after {
        background: #091512;
      }
      .dc-switch:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      .dc-action-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 7px 12px;
        border-radius: 10px;
        font-size: 12.5px;
        font-weight: 650;
        line-height: 1.25;
        cursor: pointer;
        text-decoration: none;
        border: 1px solid var(--border, var(--line, rgba(17, 22, 21, 0.12)));
        background: var(--panel, #ffffff);
        color: var(--text, var(--ink, #111615));
        transition: background 0.15s ease, border-color 0.15s ease;
        white-space: nowrap;
      }
      .dc-action-btn:hover {
        border-color: var(--accent, #0f6e57);
        text-decoration: none;
      }
      .dc-action-btn:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
      .dc-action-btn.is-primary {
        background: var(--accent, #0f6e57);
        border-color: var(--accent, #0f6e57);
        color: #ffffff;
      }
      html[data-theme="dark"] .dc-action-btn.is-primary {
        color: #091512;
      }
      .dc-action-btn.is-warn {
        background: var(--warn-soft, rgba(217, 119, 6, 0.14));
        border-color: var(--warn, #8a4f04);
        color: var(--warn, #8a4f04);
      }
      .dc-breakdown {
        margin: 10px 0 14px;
      }
      .dc-stack-track {
        display: flex;
        width: 100%;
        height: 10px;
        border-radius: 999px;
        overflow: hidden;
        background: var(--panel-alt, #eef2f5);
        border: 1px solid var(--border, var(--line, rgba(17, 22, 21, 0.08)));
        margin-bottom: 10px;
      }
      .dc-stack-seg {
        height: 100%;
        min-width: 2px;
      }
      .dc-cat-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
        gap: 8px;
        margin-bottom: 12px;
      }
      .dc-cat-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 10px;
        border-radius: 10px;
        background: var(--panel-alt, #eef2f5);
        font-size: 12.5px;
        min-width: 0;
      }
      .dc-cat-name {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--muted, #4e5c59);
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .dc-cat-swatch {
        width: 8px;
        height: 8px;
        border-radius: 2px;
        flex-shrink: 0;
      }
      .dc-apps-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .dc-app-row {
        display: grid;
        grid-template-columns: minmax(90px, 150px) 1fr auto;
        align-items: center;
        gap: 10px;
        font-size: 12.5px;
      }
      .dc-app-name {
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .dc-app-bar-wrap {
        height: 7px;
        border-radius: 999px;
        background: var(--panel-alt, #eef2f5);
        overflow: hidden;
        min-width: 40px;
      }
      .dc-app-bar-fill {
        height: 100%;
        border-radius: 999px;
      }
      .dc-app-time {
        font-variant-numeric: tabular-nums;
        color: var(--muted, #4e5c59);
        font-weight: 600;
        white-space: nowrap;
      }
      .dc-proof-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding-top: 12px;
        border-top: 1px solid var(--border, var(--line, rgba(17, 22, 21, 0.09)));
      }
      .dc-proof-meta {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        font-size: 12px;
        color: var(--muted, #4e5c59);
      }
      .dc-proof-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 9px;
        border-radius: 8px;
        background: var(--accent-soft, rgba(15, 110, 87, 0.11));
        color: var(--accent, #0f6e57);
        font-weight: 700;
        font-size: 11.5px;
      }
      .dc-hash-code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 11.5px;
        padding: 2px 6px;
        border-radius: 6px;
        background: var(--panel-alt, #eef2f5);
        color: var(--text, var(--ink, #111615));
      }
      .dc-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .dc-web-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(195px, 1fr));
        gap: 10px;
        margin: 12px 0;
      }
      .dc-web-feature {
        padding: 11px 12px;
        border-radius: 12px;
        background: var(--panel-alt, #eef2f5);
        border: 1px solid var(--border, var(--line, rgba(17, 22, 21, 0.08)));
        font-size: 12.5px;
        line-height: 1.45;
      }
      .dc-web-feature strong {
        display: block;
        margin-bottom: 3px;
        font-size: 13px;
        color: var(--text, var(--ink, #111615));
      }
      .dc-web-feature span {
        color: var(--muted, #4e5c59);
      }
      .dc-cmd-box {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding: 9px 12px;
        border-radius: 11px;
        background: var(--panel-alt, #eef2f5);
        border: 1px solid var(--border, var(--line, rgba(17, 22, 21, 0.1)));
        margin: 10px 0 12px;
      }
      .dc-cmd-box code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 12px;
        color: var(--text, var(--ink, #111615));
        word-break: break-all;
        flex: 1 1 220px;
      }
      .dc-unsigned-note {
        margin: 10px 0 0;
        font-size: 11.5px;
        line-height: 1.45;
        color: var(--muted, #4e5c59);
      }
      .dc-empty {
        padding: 10px 12px;
        border-radius: 11px;
        background: var(--panel-alt, #eef2f5);
        font-size: 12.5px;
        color: var(--muted, #4e5c59);
      }
      .dc-error {
        margin: 8px 0 0;
        font-size: 12.5px;
        color: var(--bad, #b91c34);
        font-weight: 600;
      }
      .dc-ext-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
        gap: 10px;
        margin-top: 12px;
      }
      .dc-ext-box {
        padding: 12px 14px;
        border-radius: 12px;
        background: var(--panel-alt, #eef2f5);
        border: 1px solid var(--border, var(--line, rgba(17, 22, 21, 0.1)));
        display: grid;
        gap: 8px;
        font-size: 12.5px;
      }
      .dc-ext-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .dc-spark-row {
        display: flex;
        align-items: flex-end;
        gap: 3px;
        height: 36px;
        padding-top: 4px;
      }
      .dc-spark-bar {
        flex: 1 1 0;
        min-height: 2px;
        border-radius: 3px 3px 0 0;
        background: var(--accent, #0f766e);
        opacity: 0.85;
      }
      .dc-update-bar {
        margin-top: 12px;
        padding: 10px 14px;
        border-radius: 12px;
        background: var(--panel-alt, #eef2f5);
        border: 1px solid var(--border, var(--line, rgba(17, 22, 21, 0.1)));
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        font-size: 12.5px;
      }
      @media (max-width: 520px) {
        .dc-card {
          padding: 14px;
        }
        .dc-app-row {
          grid-template-columns: minmax(80px, 115px) 1fr auto;
          gap: 8px;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function isStaticWebBuild() {
    return document.documentElement?.dataset?.studyMode === 'web';
  }

  function isLoopbackHost() {
    const host = String(window.location?.hostname || '').toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '[::1]';
  }

  function canUseCompanionBridge() {
    if (!isStaticWebBuild() && isLoopbackHost()) return false;
    return TRUSTED_WEB_ORIGINS.includes(String(window.location?.origin || ''));
  }

  function isStandalonePwa() {
    try {
      const pwa = window.StudyPWA;
      if (pwa) {
        if (typeof pwa.isInstalled === 'function' && pwa.isInstalled()) return true;
        if (typeof pwa.isStandalone === 'function' && pwa.isStandalone()) return true;
        if (pwa.isInstalled === true || pwa.installed === true || pwa.isStandalone === true) return true;
      }
      if (window.matchMedia?.('(display-mode: standalone)')?.matches) return true;
      if (window.navigator?.standalone === true) return true;
    } catch {}
    return false;
  }

  function isSafariMac() {
    try {
      if (typeof window.StudyPWA?.isMacSafari === 'function') return Boolean(window.StudyPWA.isMacSafari());
    } catch {}
    const ua = String(navigator.userAgent || '');
    const isMac = /Macintosh|Mac OS X/i.test(ua);
    const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR|Brave|Firefox|CriOS|FxiOS/i.test(ua);
    return isMac && isSafari;
  }

  function getApiBase() {
    if (!isStaticWebBuild() && isLoopbackHost()) return '';
    if (canUseCompanionBridge() && (state.viaBridge || state.bridgeOptIn)) return LOCAL_BRIDGE_ORIGIN;
    return null;
  }

  async function triggerPwaInstall() {
    const pwa = window.StudyPWA;
    try {
      if (pwa && typeof pwa.install === 'function') {
        const res = await pwa.install();
        const outcome = res && typeof res === 'object' ? res.outcome : null;
        if (outcome === 'manual_safari') {
          state.pwaHint = 'In Safari on macOS, open File → Add to Dock to install Study-OS as an auto-updating Desktop App.';
        } else if (outcome === 'manual_ios') {
          state.pwaHint = 'Tap Share → Add to Home Screen to install Study-OS.';
        } else if (outcome === 'unavailable') {
          state.pwaHint = 'Use your browser address bar Install icon (or Menu → Install Study-OS) to add the auto-updating Desktop App.';
        } else {
          state.pwaHint = '';
        }
        renderCurrent();
        return;
      }
      if (deferredInstallPrompt && typeof deferredInstallPrompt.prompt === 'function') {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice?.catch?.(() => null);
        deferredInstallPrompt = null;
        state.pwaHint = '';
        renderCurrent();
        return;
      }
    } catch {
      // Fall through to concise platform-specific install hint.
    }

    if (isSafariMac()) {
      state.pwaHint = 'In Safari on macOS, open File → Add to Dock to install Study-OS as an auto-updating Desktop App.';
    } else {
      state.pwaHint = 'Use your browser address bar Install icon (or Menu → Install Study-OS) to add the auto-updating Desktop App.';
    }
    renderCurrent();
  }

  async function fetchDesktopStatus({ forceBridge = false } = {}) {
    const directLocal = !isStaticWebBuild() && isLoopbackHost();
    const useBridge = !directLocal && canUseCompanionBridge() && (forceBridge || state.bridgeOptIn);

    if (!directLocal && !useBridge) {
      state.mode = 'web';
      state.viaBridge = false;
      state.status = null;
      return null;
    }

    const base = directLocal ? '' : LOCAL_BRIDGE_ORIGIN;
    try {
      const res = await fetch(`${base}/api/desktop/status`, {
        method: 'GET',
        mode: useBridge ? 'cors' : 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        state.mode = 'web';
        state.viaBridge = false;
        state.status = null;
        return null;
      }
      const data = await res.json();
      if (data && data.available === true) {
        state.mode = 'local';
        state.viaBridge = useBridge;
        state.status = data;
        lastLiveFetchAt = Date.now();
        state.error = '';
        state.bridgeNotice = '';
        if (useBridge) {
          bridgeBackoffUntil = 0;
          state.bridgeOptIn = true;
          writeBridgeOptIn(true);
          startBackgroundLiveBridge({ skipInitial: true });
        }
        return data;
      }
    } catch {
      // Fallback cleanly to Web Mode when local server / companion is absent.
    }
    const wasBridged = state.viaBridge;
    if (useBridge) {
      bridgeBackoffUntil = Date.now() + 60_000;
    }
    state.mode = 'web';
    state.viaBridge = false;
    state.status = null;
    if (wasBridged) {
      state.bridgeNotice = 'Local companion on 127.0.0.1:8765 went offline. Restart it and click Reconnect.';
    }
    return null;
  }

  async function connectCompanion() {
    if (!canUseCompanionBridge()) return null;
    bridgeBackoffUntil = 0;
    state.bridgeConnecting = true;
    state.bridgeNotice = '';
    renderCurrent();
    const data = await fetchDesktopStatus({ forceBridge: true });
    state.bridgeConnecting = false;
    if (data) {
      window.StudyUI?.toast?.('Connected to local Study-OS companion (127.0.0.1:8765).');
      startPolling();
    } else {
      state.bridgeNotice =
        'Could not reach 127.0.0.1:8765. Start the local Study-OS companion on this computer, allow local network access if prompted, and click Connect again.';
    }
    renderCurrent();
    return data;
  }

  function disconnectCompanion() {
    state.bridgeOptIn = false;
    state.viaBridge = false;
    state.mode = 'web';
    state.status = null;
    state.bridgeNotice = '';
    state.error = '';
    writeBridgeOptIn(false);
    stopPolling();
    if (livePoller && (isStaticWebBuild() || !isLoopbackHost())) {
      clearInterval(livePoller);
      livePoller = null;
    }
    renderCurrent();
    window.StudyUI?.toast?.('Disconnected local companion auto-connect.');
  }

  async function fetchExternalTelemetry() {
    const base = getApiBase();
    if (base === null || state.mode !== 'local') return null;
    try {
      const res = await fetch(`${base}/api/desktop/external-telemetry`, {
        method: 'GET',
        mode: state.viaBridge ? 'cors' : 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && data.ok) {
        state.extTelemetry = data;
        return data;
      }
    } catch {
      // Optional integration endpoint may be absent on older companion builds.
    }
    return null;
  }

  async function fetchUpdateStatus({ force = false } = {}) {
    const base = getApiBase();
    if (base === null || state.mode !== 'local') return null;
    try {
      const qs = force ? '?force=1' : '';
      const res = await fetch(`${base}/api/desktop/update-status${qs}`, {
        method: 'GET',
        mode: state.viaBridge ? 'cors' : 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (data && typeof data === 'object') {
        state.updateStatus = data;
        return data;
      }
    } catch {
      // Offline or older companion build.
    }
    return null;
  }

  async function triggerSelfUpdate() {
    const base = getApiBase();
    if (base === null || state.mode !== 'local' || state.updating) return;
    state.updating = true;
    state.updateNotice = 'Downloading SHA-256 verified Study-OS Desktop release…';
    state.error = '';
    renderCurrent();
    try {
      const res = await fetch(`${base}/api/desktop/self-update`, {
        method: 'POST',
        mode: state.viaBridge ? 'cors' : 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: '{}',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        state.updateNotice = '';
        state.error = data.error || `Desktop update failed (HTTP ${res.status}).`;
      } else {
        state.updateNotice = `Updated to v${data.updatedVersion || data.latestVersion || 'latest'} (${data.filesUpdated || 0} files updated, data/ untouched). Restart Study-OS Desktop to apply.`;
        if (state.updateStatus) {
          state.updateStatus = {
            ...state.updateStatus,
            currentVersion: data.updatedVersion || state.updateStatus.latestVersion,
            updateAvailable: false,
          };
        }
        window.StudyUI?.toast?.('Study-OS Desktop updated! Restart Desktop to apply.');
      }
    } catch {
      state.updateNotice = '';
      state.error = 'Could not reach local Study-OS Desktop updater.';
    } finally {
      state.updating = false;
      renderCurrent();
    }
  }

  async function downloadAuditJson() {
    const base = getApiBase();
    if (base === null) return;
    try {
      const res = await fetch(`${base}/api/desktop/export`, {
        method: 'GET',
        mode: state.viaBridge ? 'cors' : 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'study-os-desktop-telemetry.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      state.error = 'Could not export telemetry JSON from local Study-OS companion.';
      renderCurrent();
    }
  }

  async function patchDesktopConfig(patch) {
    const base = getApiBase();
    if (base === null) return;
    state.busy = true;
    state.error = '';
    renderCurrent();
    try {
      const res = await fetch(`${base}/api/desktop/config`, {
        method: 'POST',
        mode: state.viaBridge ? 'cors' : 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        state.error = data.error || `Could not update settings (HTTP ${res.status}).`;
      } else {
        state.status = data;
        state.mode = 'local';
        state.error = '';
      }
    } catch {
      state.error = 'Could not reach the local Study-OS desktop server on 127.0.0.1:8765.';
    } finally {
      state.busy = false;
      renderCurrent();
    }
  }

  async function copyText(text, successMsg) {
    try {
      await navigator.clipboard.writeText(text);
      window.StudyUI?.toast?.(successMsg);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        window.StudyUI?.toast?.(successMsg);
      } catch {}
      ta.remove();
    }
  }

  function renderPwaCalloutHtml() {
    const standalone = isStandalonePwa();
    const safariHint = !standalone && isSafariMac()
      ? '<p class="dc-pwa-hint">Safari on macOS: choose <strong>File → Add to Dock</strong> to pin Study-OS as an auto-updating Desktop App.</p>'
      : '';
    const extraHint = !standalone && state.pwaHint && !(isSafariMac() && state.pwaHint.includes('Add to Dock'))
      ? `<p class="dc-pwa-hint">${esc(state.pwaHint)}</p>`
      : '';

    return `
      <div class="dc-pwa-callout">
        <div class="dc-pwa-copy">
          <span class="dc-pwa-icon" aria-hidden="true">${ICONS.monitor}</span>
          <div>
            <strong>Desktop App (Auto-Updating PWA)</strong>
            <p>
              Install <strong>studyos.no</strong> as a standalone macOS, Windows, or Linux app window.
              Updates roll out automatically on every deploy — works offline and pairs live with the optional local companion below.
            </p>
            ${safariHint}
            ${extraHint}
          </div>
        </div>
        <div class="dc-actions">
          ${
            standalone
              ? `<span class="dc-pill is-live">${ICONS.check}Installed · Auto-Updating</span>`
              : `<button type="button" class="dc-action-btn is-primary" id="dc-install-pwa">${ICONS.download}Install Desktop App</button>`
          }
        </div>
      </div>
    `;
  }

  function renderWebMode(container) {
    const bridgeEligible = canUseCompanionBridge();
    const bridgeBarHtml = bridgeEligible
      ? `
        <div class="dc-bridge-bar">
          <div class="dc-bridge-copy">
            <strong>${ICONS.link}Live Companion Bridge (<code>127.0.0.1:8765</code>)</strong>
            <small>
              ${
                state.bridgeOptIn
                  ? 'Auto-reconnect is saved. Start the local companion on this computer to control Focus Shield &amp; OS telemetry directly from live studyos.no.'
                  : 'Already running the open-source Python daemon locally? Pair it directly to live studyos.no so you always get the newest UI without rebuilding.'
              }
            </small>
            ${state.bridgeNotice ? `<p class="dc-bridge-notice" role="status">${esc(state.bridgeNotice)}</p>` : ''}
          </div>
          <div class="dc-actions">
            <button type="button" class="dc-action-btn is-primary" id="dc-connect-companion" ${state.bridgeConnecting ? 'disabled' : ''}>
              ${ICONS.link}${state.bridgeConnecting ? 'Connecting...' : state.bridgeOptIn ? 'Reconnect Companion' : 'Connect Local Companion (127.0.0.1:8765)'}
            </button>
            ${
              state.bridgeOptIn
                ? `<button type="button" class="dc-action-btn" id="dc-disable-bridge">${ICONS.unlink}Disable Auto-Connect</button>`
                : ''
            }
          </div>
        </div>
      `
      : '';

    container.innerHTML = `
      <section class="dc-card" aria-labelledby="dc-web-heading">
        <div class="dc-head">
          <div>
            <span class="dc-eyebrow">Desktop App &amp; Optional Local Companion</span>
            <h3 class="dc-title" id="dc-web-heading">Auto-Updating Desktop App &amp; Verifiable Local Companion</h3>
            <p class="dc-sub">
              Install <strong>studyos.no</strong> directly as an auto-updating desktop app, or add the 100% open-source Python companion
              on <code>127.0.0.1:8765</code> for OS-level app telemetry and Focus Shield.
            </p>
          </div>
          <div class="dc-badges">
            <span class="dc-pill is-live"><span class="dc-dot" aria-hidden="true"></span>100% Stdlib · Auditable</span>
          </div>
        </div>

        ${renderPwaCalloutHtml()}
        ${bridgeBarHtml}

        <div class="dc-web-grid">
          <div class="dc-web-feature">
            <strong>Opt-In OS App Telemetry</strong>
            <span>Track active study across VS Code, Excel, Obsidian, Preview &amp; PDFs — stored locally in JSONL.</span>
          </div>
          <div class="dc-web-feature">
            <strong>Opt-In Focus Shield</strong>
            <span>Soft-hides distracting apps (Discord, Slack, Messages) only during active study blocks — never on breaks.</span>
          </div>
          <div class="dc-web-feature">
            <strong>Unlimited Local Disk &amp; Proof</strong>
            <span>Zero network uploads, zero keylogging, zero screenshots, plus verifiable <code>sourceSha256</code> audit exports.</span>
          </div>
        </div>

        <div class="dc-cmd-box">
          <code>${esc(QUICK_CLONE_CMD)}</code>
          <button type="button" class="dc-action-btn" id="dc-copy-cmd">${ICONS.copy}Copy command</button>
        </div>

        <div class="dc-proof-bar">
          <div class="dc-proof-meta">
            <span class="dc-proof-badge">${ICONS.shield}0 network uploads · 0 keystrokes · 0 screenshots</span>
            <span>Verify with <code title="${esc(VERIFY_SUMS_CMD)}">shasum -a 256 -c SHA256SUMS.txt</code></span>
          </div>
          <div class="dc-actions">
            <a class="dc-action-btn is-primary" href="${esc(DL_MAC_URL)}" target="_blank" rel="noopener">${ICONS.download}macOS (.zip)</a>
            <a class="dc-action-btn" href="${esc(DL_WIN_URL)}" target="_blank" rel="noopener">${ICONS.download}Windows (.zip)</a>
            <a class="dc-action-btn" href="${esc(DL_LINUX_URL)}" target="_blank" rel="noopener">${ICONS.download}Linux (.zip)</a>
            <a class="dc-action-btn" href="${esc(DL_SUMS_URL)}" target="_blank" rel="noopener">SHA256SUMS.txt</a>
            <a class="dc-action-btn" href="${esc(RELEASES_URL)}" target="_blank" rel="noopener">Releases ${ICONS.external}</a>
            <a class="dc-action-btn" href="${esc(AUDIT_DOC_URL)}" target="_blank" rel="noopener">Audit Spec ${ICONS.external}</a>
          </div>
        </div>
        <p class="dc-unsigned-note">
          Unsigned open-source local companion: on macOS right-click <code>Study OS.app</code> or <code>OPEN_STUDY_OS.command</code> and choose <strong>Open</strong>;
          on Windows choose <strong>More info → Run anyway</strong> on <code>OPEN_STUDY_OS.cmd</code>; on Linux run <code>./OPEN_STUDY_OS.sh</code>.
        </p>
      </section>
    `;

    container.querySelector('#dc-install-pwa')?.addEventListener('click', () => {
      triggerPwaInstall();
    });
    container.querySelector('#dc-connect-companion')?.addEventListener('click', () => {
      connectCompanion();
    });
    container.querySelector('#dc-disable-bridge')?.addEventListener('click', () => {
      disconnectCompanion();
    });
    container.querySelector('#dc-copy-cmd')?.addEventListener('click', () => {
      copyText(QUICK_CLONE_CMD, 'Copied local Desktop Companion launch command!');
    });
  }

  function renderLocalMode(container) {
    const st = state.status;
    if (!st) {
      renderWebMode(container);
      return;
    }

    const enabled = Boolean(st.enabled);
    const paused = Boolean(st.paused);
    const shield = Boolean(st.focusShieldEnabled);
    const sessionActive = Boolean(st.sessionActive);
    const today = st.today || {};
    const byCat = today.byCategory || {};
    const idleSec = Math.max(0, Number(today.idleSec) || 0);
    const totalSec = Math.max(0, Number(today.totalSec) || 0);
    const topApps = Array.isArray(today.topApps) ? today.topApps : [];
    const audit = st.audit || {};
    const fullHash = String(audit.sourceSha256 || '');
    const shortHash = fullHash ? fullHash.slice(0, 12) : 'unavailable';

    const statusBadge = !enabled
      ? '<span class="dc-pill is-off"><span class="dc-dot" aria-hidden="true"></span>OFF · Opt-In Required</span>'
      : paused
      ? '<span class="dc-pill is-paused"><span class="dc-dot" aria-hidden="true"></span>PAUSED · Incognito</span>'
      : '<span class="dc-pill is-live"><span class="dc-dot" aria-hidden="true"></span>ACTIVE · Local Only</span>';

    const catValues = CATEGORY_META.map((meta) => ({
      ...meta,
      sec: meta.key === 'idle' ? idleSec : Math.max(0, Number(byCat[meta.key]) || 0),
    }));
    const stackTotal = catValues.reduce((sum, c) => sum + c.sec, 0);

    const stackHtml = stackTotal > 0
      ? `<div class="dc-stack-track" role="img" aria-label="Today's desktop activity category distribution">
          ${catValues
            .filter((c) => c.sec > 0)
            .map((c) => {
              const pct = Math.max(1, (c.sec / stackTotal) * 100);
              return `<span class="dc-stack-seg" style="width:${pct.toFixed(2)}%;background:${esc(c.color)}" title="${esc(c.label)}: ${esc(fmtDuration(c.sec))}"></span>`;
            })
            .join('')}
        </div>`
      : '';

    const catGridHtml = `
      <div class="dc-cat-grid">
        ${catValues
          .map(
            (c) => `
          <div class="dc-cat-item">
            <span class="dc-cat-name"><i class="dc-cat-swatch" style="background:${esc(c.color)}" aria-hidden="true"></i>${esc(c.label)}</span>
            <strong>${esc(fmtDuration(c.sec))}</strong>
          </div>`
          )
          .join('')}
      </div>
    `;

    const maxAppSec = topApps.length ? Math.max(...topApps.map((a) => Number(a.sec) || 0), 1) : 1;
    const appsHtml = topApps.length
      ? `<div class="dc-apps-list">
          ${topApps
            .slice(0, 8)
            .map((a) => {
              const pct = Math.max(4, Math.min(100, Math.round(((Number(a.sec) || 0) / maxAppSec) * 100)));
              const color = CATEGORY_COLORS[a.category] || '#64748b';
              const catLabel = CATEGORY_LABELS[a.category] || 'Other';
              return `
                <div class="dc-app-row" title="${esc(a.app)} (${esc(catLabel)}) — ${esc(fmtDuration(a.sec))}">
                  <span class="dc-app-name">${esc(a.app)}</span>
                  <div class="dc-app-bar-wrap" aria-hidden="true">
                    <div class="dc-app-bar-fill" style="width:${pct}%;background:${esc(color)}"></div>
                  </div>
                  <span class="dc-app-time">${esc(fmtDuration(a.sec))}</span>
                </div>`;
            })
            .join('')}
        </div>`
      : `<div class="dc-empty">${
          enabled
            ? paused
              ? 'Incognito pause is active — no app names or idle samples are being recorded.'
              : 'Waiting for first 60s local sample. Switch between your study apps (VS Code, Excel, Obsidian, Preview) to see today’s breakdown.'
            : 'Desktop tracking is strictly OFF by default. Enable local OS app tracking above to measure real time spent in IDEs, PDFs, and notes — stored only on this computer.'
        }</div>`;

    const cfg = st.config || {};
    const cfgCats = cfg.categories || {};
    const shieldApps = Array.isArray(cfg.distractionApps) ? cfg.distractionApps : [];
    const ruleSections = [
      { key: 'deep_study', label: 'Deep Study / IDE', apps: Array.isArray(cfgCats.deep_study) ? cfgCats.deep_study : [] },
      { key: 'reading_notes', label: 'Reading / Notes', apps: Array.isArray(cfgCats.reading_notes) ? cfgCats.reading_notes : [] },
      { key: 'browser', label: 'Browser', apps: Array.isArray(cfgCats.browser) ? cfgCats.browser : [] },
      { key: 'distractionApps', label: 'Focus Shield Distractions', apps: shieldApps },
    ];
    const rulesHtml = `
      <details class="dc-rules-details" style="margin:12px 0 0;border:1px solid var(--border,var(--line,rgba(17,22,21,.1)));border-radius:12px;padding:10px 13px;background:var(--panel-alt,#eef2f5)">
        <summary style="cursor:pointer;font-size:12.5px;font-weight:700;color:var(--text,var(--ink,#111615))">
          Customize App Categories &amp; Focus Shield List
          <small style="font-weight:500;color:var(--muted,#4e5c59);margin-left:6px">Stored only in local state/desktop_tracker_config.json</small>
        </summary>
        <div style="display:grid;gap:10px;margin-top:10px">
          ${ruleSections
            .map(
              (sec) => `
            <div>
              <div style="font-size:11.5px;font-weight:700;color:var(--muted,#4e5c59);margin-bottom:5px">${esc(sec.label)}</div>
              <div style="display:flex;flex-wrap:wrap;gap:6px">
                ${sec.apps
                  .map(
                    (appName) => `<span style="display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:999px;font-size:11.5px;background:var(--panel,#fff);border:1px solid var(--border,var(--line,rgba(17,22,21,.12)))">
                      ${esc(appName)}
                      <button type="button" data-dc-rm-group="${esc(sec.key)}" data-dc-rm-app="${esc(appName)}" aria-label="Remove ${esc(appName)} from ${esc(sec.label)}" style="border:0;background:transparent;color:var(--muted,#4e5c59);cursor:pointer;display:inline-flex;align-items:center;padding:0 1px;line-height:1">${ICONS.close}</button>
                    </span>`
                  )
                  .join('')}
              </div>
            </div>`
            )
            .join('')}
          <form id="dc-add-rule-form" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:4px">
            <input type="text" id="dc-rule-app-input" aria-label="Application name" placeholder="App name (e.g. RStudio, Discord, Notion)" maxlength="60" style="flex:1 1 180px;min-width:0;padding:7px 10px;border-radius:8px;border:1px solid var(--border,var(--line,rgba(17,22,21,.18)));background:var(--panel,#fff);color:var(--text,var(--ink,#111615));font-size:12.5px" />
            <select id="dc-rule-group-select" aria-label="Category for application" style="padding:7px 10px;border-radius:8px;border:1px solid var(--border,var(--line,rgba(17,22,21,.18)));background:var(--panel,#fff);color:var(--text,var(--ink,#111615));font-size:12.5px">
              <option value="deep_study">Deep Study / IDE</option>
              <option value="reading_notes">Reading / Notes</option>
              <option value="browser">Browser</option>
              <option value="distractionApps">Focus Shield Distractions</option>
            </select>
            <button type="submit" class="dc-action-btn is-primary" ${state.busy ? 'disabled' : ''}>+ Add app</button>
          </form>
        </div>
      </details>
    `;

    const shieldArmed = enabled && shield && sessionActive && !paused;
    const bridgeEyebrow = state.viaBridge
      ? `Live Companion Bridge (127.0.0.1:8765) · ${esc(fmtPlatform(st.platform))}`
      : `Full-Control Desktop Edition · ${esc(fmtPlatform(st.platform))}`;
    const exportActionHtml = state.viaBridge
      ? `<button type="button" class="dc-action-btn is-primary" id="dc-export-audit">${ICONS.download}Download Verifiable Audit JSON</button>`
      : `<a class="dc-action-btn is-primary" href="/api/desktop/export" download="study-os-desktop-telemetry.json">${ICONS.download}Download Verifiable Audit JSON</a>`;
    const bridgePwaStrip = state.viaBridge && !isStandalonePwa() ? renderPwaCalloutHtml() : '';

    const ext = state.extTelemetry || {};
    const aw = ext.activityWatch || null;
    const stArch = ext.screenTimeArchive || null;
    const coach = ext.accountabilityCoach || null;
    const upd = state.updateStatus || null;

    let extSourcesHtml = '';
    if (aw || stArch) {
      const awPill = aw?.available
        ? '<span class="dc-pill is-live"><span class="dc-dot" aria-hidden="true"></span>ActivityWatch Live</span>'
        : '<span class="dc-pill is-off">Fallback (Native OS)</span>';
      const awToday = aw?.today || null;
      const awTopHtml = awToday && Array.isArray(awToday.topApps) && awToday.topApps.length
        ? `<div class="dc-apps-list" style="margin-top:4px">${awToday.topApps.slice(0, 5).map((a) => {
            const mx = Math.max(Number(awToday.topApps[0]?.sec) || 1, 1);
            const pct = Math.max(4, Math.min(100, Math.round(((Number(a.sec) || 0) / mx) * 100)));
            const col = CATEGORY_COLORS[a.category] || '#64748b';
            return `<div class="dc-app-row"><span class="dc-app-name">${esc(a.app)}</span><div class="dc-app-bar-wrap"><div class="dc-app-bar-fill" style="width:${pct}%;background:${esc(col)}"></div></div><span class="dc-app-time">${esc(fmtDuration(a.sec))}</span></div>`;
          }).join('')}</div>`
        : '';
      const awCard = `
        <div class="dc-ext-box">
          <div class="dc-ext-head">
            <strong>ActivityWatch Local Engine</strong>
            ${awPill}
          </div>
          ${aw?.available
            ? `<div style="color:var(--muted,#4e5c59)">Zero <code>osascript</code> polling · Active today: <strong>${esc(fmtDuration(awToday?.activeSec || 0))}</strong> · AFK: <strong>${esc(fmtDuration(awToday?.afkSec || 0))}</strong></div>${awTopHtml}`
            : `<div style="color:var(--muted,#4e5c59)">Install/start local ActivityWatch on <code>127.0.0.1:5600</code> for zero-overhead Rust window &amp; AFK tracking (optional).</div>`
          }
        </div>
      `;

      const stPill = stArch?.available
        ? `<span class="dc-pill is-live">${esc(Number(stArch.totalHours || 0).toFixed(1))}h archived</span>`
        : '<span class="dc-pill is-off">Not detected</span>';
      const stDays = Array.isArray(stArch?.last14Days) ? stArch.last14Days : [];
      const maxDayHrs = stDays.length ? Math.max(...stDays.map((d) => Number(d.hours) || 0), 0.5) : 1;
      const sparkHtml = stDays.length
        ? `<div class="dc-spark-row" role="img" aria-label="Last 14 days Screen Time hours">${stDays.map((d) => {
            const hPct = Math.max(8, Math.round(((Number(d.hours) || 0) / maxDayHrs) * 100));
            return `<span class="dc-spark-bar" style="height:${hPct}%" title="${esc(d.day)}: ${esc(Number(d.hours || 0).toFixed(1))}h"></span>`;
          }).join('')}</div>`
        : '';
      const stDevs = Array.isArray(stArch?.devices) && stArch.devices.length
        ? stArch.devices.map((d) => `${esc(d.device)} (${Number(d.hours || 0).toFixed(1)}h)`).join(' · ')
        : '';
      const stTopHtml = Array.isArray(stArch?.topApps) && stArch.topApps.length
        ? `<details style="margin-top:2px"><summary style="cursor:pointer;font-weight:600;color:var(--muted,#4e5c59)">All-time top apps (${stArch.topApps.length})</summary><div class="dc-apps-list" style="margin-top:6px">${stArch.topApps.slice(0, 6).map((a) => {
            const mx = Math.max(Number(stArch.topApps[0]?.hours) || 0.1, 0.1);
            const pct = Math.max(4, Math.min(100, Math.round(((Number(a.hours) || 0) / mx) * 100)));
            const col = CATEGORY_COLORS[a.category] || '#64748b';
            return `<div class="dc-app-row"><span class="dc-app-name">${esc(a.app)}</span><div class="dc-app-bar-wrap"><div class="dc-app-bar-fill" style="width:${pct}%;background:${esc(col)}"></div></div><span class="dc-app-time">${esc(Number(a.hours || 0).toFixed(1))}h</span></div>`;
          }).join('')}</div></details>`
        : '';
      const stCard = `
        <div class="dc-ext-box">
          <div class="dc-ext-head">
            <strong>ScreenTime Archive (Read-Only)</strong>
            ${stPill}
          </div>
          ${stArch?.available
            ? `<div style="color:var(--muted,#4e5c59)"><strong>${esc(Number(stArch.totalSessions || 0).toLocaleString())}</strong> sessions (${esc(stArch.firstDate || '')} → ${esc(stArch.lastDate || '')}) · ${stDevs}</div>${sparkHtml}${stTopHtml}`
            : `<div style="color:var(--muted,#4e5c59)">Optional local macOS archive at <code>~/Documents/ScreenTimeArchive/</code> for multi-month history.</div>`
          }
        </div>
      `;
      const coachHtml = coach
        ? (() => {
            const vCls = coach.verdict === 'locked_in' ? 'is-live' : coach.verdict === 'leaking' ? 'is-paused' : 'is-off';
            const vLbl = coach.verdict === 'locked_in' ? 'Locked In' : coach.verdict === 'leaking' ? 'Focus Leak' : coach.verdict === 'solid' ? 'Solid Pace' : 'Standby';
            const acts = Array.isArray(coach.nextActions) && coach.nextActions.length
              ? `<ul style="margin:6px 0 0;padding-left:18px;display:grid;gap:3px;color:var(--muted,#4e5c59)">${coach.nextActions.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>`
              : '';
            return `
              <div class="dc-ext-box" style="grid-column:1 / -1">
                <div class="dc-ext-head">
                  <strong>Focus Accountability Coach (OS Screen Time vs Grade Output)</strong>
                  <span class="dc-pill ${vCls}">${esc(vLbl)}</span>
                </div>
                <div style="font-weight:600;color:var(--text,var(--ink,#111615))">${esc(coach.headline || '')}</div>
                <div style="display:flex;flex-wrap:wrap;gap:12px;color:var(--muted,#4e5c59);font-variant-numeric:tabular-nums">
                  ${coach.deepFocusPct != null ? `<span>Deep Study Ratio: <strong>${esc(Number(coach.deepFocusPct).toFixed(0))}%</strong></span>` : ''}
                  <span>Distraction Leak: <strong>${esc(Number(coach.distractionMin || 0).toFixed(0))}m</strong></span>
                  <span>Today Attempts: <strong>${esc(coach.todayAttempts || 0)}</strong>${coach.todayAccuracyPct != null ? ` (${esc(Number(coach.todayAccuracyPct).toFixed(0))}% acc)` : ''}</span>
                  ${coach.avgDailyHours14d != null ? `<span>14d Screen Avg: <strong>${esc(Number(coach.avgDailyHours14d).toFixed(1))}h/day</strong></span>` : ''}
                </div>
                ${acts}
              </div>
            `;
          })()
        : '';
      extSourcesHtml = `<div class="dc-ext-grid">${awCard}${stCard}${coachHtml}</div>`;
    }

    let updateBarHtml = '';
    if (upd) {
      const curV = esc(upd.currentVersion || '1.3.0');
      const latV = upd.latestVersion ? esc(upd.latestVersion) : '';
      const updBadge = upd.updateAvailable
        ? `<span class="dc-pill is-paused">Update v${latV} available</span>`
        : upd.ok
        ? `<span class="dc-pill is-live">Up to date (v${curV})</span>`
        : `<span class="dc-pill">Desktop v${curV}</span>`;
      const actionBtn = upd.updateAvailable && !upd.isGitCheckout
        ? `<button type="button" class="dc-action-btn is-primary" id="dc-run-self-update" ${state.updating ? 'disabled' : ''}>${ICONS.download}${state.updating ? 'Updating…' : '1-Click Update (preserves data/)'}</button>`
        : '';
      const gitNote = upd.isGitCheckout
        ? '<span style="color:var(--muted,#4e5c59)">Git checkout mode — sync via <code>git pull</code> / <code>tools/sync_desktop.py</code></span>'
        : '';
      updateBarHtml = `
        <div class="dc-update-bar">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <strong>Study-OS Desktop</strong>
            ${updBadge}
            ${gitNote}
            ${state.updateNotice ? `<span style="color:var(--accent,#0f766e);font-weight:600">${esc(state.updateNotice)}</span>` : ''}
          </div>
          <div class="dc-actions">
            ${actionBtn}
            <button type="button" class="dc-action-btn" id="dc-check-updates" ${state.updating ? 'disabled' : ''}>Check updates</button>
            <a class="dc-action-btn" href="${esc(upd.releaseUrl || RELEASES_URL)}" target="_blank" rel="noopener">Releases ${ICONS.external}</a>
          </div>
        </div>
      `;
    }

    container.innerHTML = `
      <section class="dc-card" aria-labelledby="dc-local-heading">
        <div class="dc-head">
          <div>
            <span class="dc-eyebrow">${bridgeEyebrow}</span>
            <h3 class="dc-title" id="dc-local-heading">Desktop Telemetry &amp; Focus Shield</h3>
            <p class="dc-sub">
              Strictly local OS app tracking (app name + idle seconds only; never window titles, keystrokes, or screenshots).
              ${today.shieldTriggers ? `Focus Shield softened ${today.shieldTriggers} distraction${today.shieldTriggers === 1 ? '' : 's'} today.` : ''}
            </p>
          </div>
          <div class="dc-badges">
            ${statusBadge}
            ${state.viaBridge ? `<span class="dc-pill is-live">${ICONS.link}Live Bridge</span>` : ''}
            <span class="dc-pill">Today: ${esc(fmtDuration(totalSec))}</span>
            ${
              state.viaBridge
                ? `<button type="button" class="dc-action-btn" id="dc-disconnect-bridge">${ICONS.unlink}Disconnect</button>`
                : ''
            }
          </div>
        </div>

        ${bridgePwaStrip}

        <div class="dc-controls-grid">
          <div class="dc-toggle-card">
            <div class="dc-toggle-copy">
              <strong>Enable Local OS App Tracking</strong>
              <small>Opt-in 60s JSONL summaries on disk</small>
            </div>
            <button type="button" class="dc-switch" id="dc-toggle-enabled" role="switch" aria-checked="${enabled ? 'true' : 'false'}" aria-label="Enable Local OS App Tracking" ${state.busy ? 'disabled' : ''}></button>
          </div>

          <div class="dc-toggle-card">
            <div class="dc-toggle-copy">
              <strong>Focus Shield ${shieldArmed ? '· Armed' : ''}</strong>
              <small>Soft-hide distracting apps during study blocks</small>
            </div>
            <button type="button" class="dc-switch" id="dc-toggle-shield" role="switch" aria-checked="${shield ? 'true' : 'false'}" aria-label="Enable Focus Shield" ${state.busy ? 'disabled' : ''}></button>
          </div>

          <div class="dc-toggle-card">
            <div class="dc-toggle-copy">
              <strong>Pause / Incognito</strong>
              <small>${paused ? 'Recording &amp; Focus Shield suspended' : '1-click instant privacy pause'}</small>
            </div>
            <button type="button" class="dc-action-btn ${paused ? 'is-warn' : ''}" id="dc-btn-pause" aria-pressed="${paused ? 'true' : 'false'}" ${state.busy ? 'disabled' : ''}>
              ${paused ? 'Resume' : 'Pause'}
            </button>
          </div>

          <div class="dc-toggle-card">
            <div class="dc-toggle-copy">
              <strong>Study Block Lock</strong>
              <small>${sessionActive ? 'Shield active for distracting apps' : 'Standby (free / on break)'}</small>
            </div>
            <button type="button" class="dc-switch" id="dc-toggle-session" role="switch" aria-checked="${sessionActive ? 'true' : 'false'}" aria-label="Study Block Active for Focus Shield" ${state.busy ? 'disabled' : ''}></button>
          </div>
        </div>

        <div class="dc-breakdown">
          ${stackHtml}
          ${catGridHtml}
          ${appsHtml}
        </div>

        ${rulesHtml}

        ${extSourcesHtml}

        ${updateBarHtml}

        ${state.error ? `<p class="dc-error" role="alert">${esc(state.error)}</p>` : ''}

        <div class="dc-proof-bar">
          <div class="dc-proof-meta">
            <span class="dc-proof-badge">${ICONS.shield}0 network uploads · 0 keystrokes · 0 screenshots</span>
            <span title="SHA-256 of ${esc(audit.sourcePath || 'app/desktop_tracker.py')}: ${esc(fullHash)}">
              <code>sourceSha256</code> <code class="dc-hash-code">${esc(shortHash)}</code>
            </span>
          </div>
          <div class="dc-actions">
            ${fullHash ? `<button type="button" class="dc-action-btn" id="dc-copy-hash">${ICONS.copy}Copy SHA-256</button>` : ''}
            ${exportActionHtml}
            <a class="dc-action-btn" href="${esc(AUDIT_DOC_URL)}" target="_blank" rel="noopener">Audit Spec ${ICONS.external}</a>
          </div>
        </div>
      </section>
    `;

    container.querySelector('#dc-install-pwa')?.addEventListener('click', () => {
      triggerPwaInstall();
    });
    container.querySelector('#dc-disconnect-bridge')?.addEventListener('click', () => {
      disconnectCompanion();
    });
    container.querySelector('#dc-export-audit')?.addEventListener('click', () => {
      downloadAuditJson();
    });
    container.querySelector('#dc-toggle-enabled')?.addEventListener('click', () => {
      patchDesktopConfig({ enabled: !enabled });
    });
    container.querySelector('#dc-toggle-shield')?.addEventListener('click', () => {
      patchDesktopConfig({ focusShieldEnabled: !shield });
    });
    container.querySelector('#dc-btn-pause')?.addEventListener('click', () => {
      patchDesktopConfig({ paused: !paused });
    });
    container.querySelector('#dc-toggle-session')?.addEventListener('click', () => {
      patchDesktopConfig({ sessionActive: !sessionActive });
    });
    container.querySelector('#dc-copy-hash')?.addEventListener('click', () => {
      copyText(fullHash, 'Copied app/desktop_tracker.py SHA-256 hash!');
    });
    container.querySelector('#dc-check-updates')?.addEventListener('click', async () => {
      state.updateNotice = 'Checking GitHub Releases…';
      renderCurrent();
      await fetchUpdateStatus({ force: true });
      state.updateNotice = '';
      renderCurrent();
    });
    container.querySelector('#dc-run-self-update')?.addEventListener('click', () => {
      triggerSelfUpdate();
    });
    container.querySelectorAll('[data-dc-rm-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const grp = btn.dataset.dcRmGroup;
        const appName = btn.dataset.dcRmApp;
        if (!grp || !appName) return;
        if (grp === 'distractionApps') {
          const nextShield = shieldApps.filter((x) => x !== appName);
          const nextDistCat = (Array.isArray(cfgCats.distraction) ? cfgCats.distraction : []).filter((x) => x !== appName);
          patchDesktopConfig({
            distractionApps: nextShield,
            categories: { ...cfgCats, distraction: nextDistCat },
          });
        } else {
          const curList = Array.isArray(cfgCats[grp]) ? cfgCats[grp] : [];
          patchDesktopConfig({ categories: { ...cfgCats, [grp]: curList.filter((x) => x !== appName) } });
        }
      });
    });
    container.querySelector('#dc-add-rule-form')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const inp = container.querySelector('#dc-rule-app-input');
      const sel = container.querySelector('#dc-rule-group-select');
      const name = String(inp?.value || '').trim();
      const grp = String(sel?.value || 'deep_study');
      if (!name) return;
      if (grp === 'distractionApps') {
        const nextShield = [...new Set([...shieldApps, name])];
        const nextDistCat = [...new Set([...(Array.isArray(cfgCats.distraction) ? cfgCats.distraction : []), name])];
        patchDesktopConfig({
          distractionApps: nextShield,
          categories: { ...cfgCats, distraction: nextDistCat },
        });
      } else {
        const curList = Array.isArray(cfgCats[grp]) ? cfgCats[grp] : [];
        patchDesktopConfig({ categories: { ...cfgCats, [grp]: [...new Set([...curList, name])] } });
      }
    });
  }

  function renderCurrent() {
    const container = state.container;
    if (!container || !container.isConnected) {
      stopPolling();
      return;
    }
    ensureStyles();
    if (state.mode === 'local' && state.status) {
      renderLocalMode(container);
    } else {
      renderWebMode(container);
    }
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function syncWorkClockSessionIfNeeded() {
    if (state.mode !== 'local' || !state.status || !state.status.enabled || !state.status.focusShieldEnabled) {
      return;
    }
    const wcState = window.StudyUI?.workClock?.getState?.();
    if (!wcState || typeof wcState.mode !== 'string') return;
    const isWorking = wcState.mode === 'working' && !wcState.wavePausedSinceMs;
    if (state.lastWorkMode !== null && state.lastWorkMode !== isWorking && state.status.sessionActive !== isWorking) {
      state.lastWorkMode = isWorking;
      patchDesktopConfig({ sessionActive: isWorking });
      return;
    }
    state.lastWorkMode = isWorking;
  }

  function startPolling() {
    stopPolling();
    if (state.mode !== 'local') return;
    state.pollTimer = setInterval(async () => {
      if (!state.container || !state.container.isConnected) {
        stopPolling();
        return;
      }
      if (document.hidden) return;
      syncWorkClockSessionIfNeeded();
      if (state.status?.enabled && !state.status?.paused && !state.busy) {
        await fetchDesktopStatus();
        await fetchExternalTelemetry();
        renderCurrent();
      }
    }, 30_000);
  }

  async function mount(container) {
    if (!container) return;
    ensureStyles();
    state.container = container;
    container.dataset.dcMounted = '1';

    if (state.mode === 'unknown' || state.mode === 'local' || (canUseCompanionBridge() && state.bridgeOptIn)) {
      await fetchDesktopStatus();
      if (state.mode === 'local') {
        await Promise.all([fetchExternalTelemetry(), fetchUpdateStatus()]);
      }
    }
    renderCurrent();
    startPolling();
  }

  async function refresh() {
    if (!state.container || !state.container.isConnected) return null;
    const data = await fetchDesktopStatus();
    if (state.mode === 'local') {
      await fetchExternalTelemetry();
    }
    renderCurrent();
    startPolling();
    return data;
  }

  function ensureMountedInAnalytics(root) {
    if (!root || autoMounting) return;
    // Wait until StudyMetrics has rendered the dashboard inside #analytics-root
    const hasMetrics = Boolean(root.querySelector('.mc-top-head, .mc-kpi-grid, #mc-desktop-control-slot'));
    if (!hasMetrics) return;

    let slot = root.querySelector('#mc-desktop-control-slot');
    if (slot && slot.dataset.dcMounted === '1') return;

    autoMounting = true;
    try {
      if (!slot) {
        slot = document.createElement('div');
        slot.id = 'mc-desktop-control-slot';
        const briefEl = root.querySelector('.mc-brief-details');
        if (briefEl && briefEl.parentNode === root) {
          root.insertBefore(slot, briefEl);
        } else {
          root.appendChild(slot);
        }
      }
      mount(slot);
    } finally {
      autoMounting = false;
    }
  }

  function initAutoObserver() {
    const root = document.getElementById('analytics-root');
    if (!root || analyticsObserver) return;
    ensureMountedInAnalytics(root);
    analyticsObserver = new MutationObserver(() => {
      if (autoMounting) return;
      ensureMountedInAnalytics(root);
    });
    analyticsObserver.observe(root, { childList: true });
  }

  function getLiveStudyCategory() {
    const directLocal = !isStaticWebBuild() && isLoopbackHost();
    if (!directLocal && !(state.viaBridge && state.mode === 'local')) return '';
    const st = state.status;
    if (!st || !st.enabled || st.paused) return '';
    if (Date.now() - lastLiveFetchAt > 25_000) return '';
    const live = st.live;
    if (!live || !live.active) return '';
    const cat = String(live.category || '');
    return (cat === 'deep_study' || cat === 'reading_notes') ? cat : '';
  }

  function startBackgroundLiveBridge({ skipInitial = false } = {}) {
    const directLocal = !isStaticWebBuild() && isLoopbackHost();
    const optedInBridge = canUseCompanionBridge() && state.bridgeOptIn;
    if (livePoller || (!directLocal && !optedInBridge)) return;
    const tick = async () => {
      if (document.hidden) return;
      if (!directLocal && Date.now() < bridgeBackoffUntil) return;
      const prevMode = state.mode;
      const data = await fetchDesktopStatus();
      if (data) {
        lastLiveFetchAt = Date.now();
        if (prevMode !== 'local' && state.container?.isConnected) {
          renderCurrent();
          startPolling();
        }
      } else if (prevMode === 'local' && state.container?.isConnected) {
        renderCurrent();
      }
    };
    if (!skipInitial) tick();
    livePoller = setInterval(tick, 10_000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { initAutoObserver(); startBackgroundLiveBridge(); }, { once: true });
  } else {
    initAutoObserver();
    startBackgroundLiveBridge();
  }

  return {
    mount,
    refresh,
    connectCompanion,
    disconnectCompanion,
    getLiveStudyCategory,
    getState: () => ({ mode: state.mode, viaBridge: state.viaBridge, status: state.status }),
  };
})();
