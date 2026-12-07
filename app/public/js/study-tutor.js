'use strict';

window.StudyTutor = (() => {
  const web = document.documentElement.dataset.studyMode === 'web';
  const localOrigin = 'http://127.0.0.1:8765';
  const siteOrigins = ['https://shadjosef.github.io', 'https://studyos.no'];
  const prompt = 'Use Study-OS get_current_exercise to see what I am working on. Tutor me with one next step or hint at a time. Check my working and cite the relevant notes or page when helpful. Give the full solution only if I explicitly ask.';
  const sharingKey = 'study-os-live-tutor';
  const tab = crypto.randomUUID();
  const dialog = document.getElementById('tutor-dialog');
  const status = document.getElementById('tutor-status');
  // Local Desktop (127.0.0.1) defaults ON unless the user explicitly turned it off;
  // hosted studyos.no remembers 1-click direct Desktop pairing across reloads (no popup needed).
  // Blind timed exams remain strictly locked on both client and MCP server.
  let localSharing = !web;
  let directWeb = false;
  let directReachable = false;
  let directBackoffUntil = 0;
  let directFailedOnce = false;
  try {
    if (!web) localSharing = localStorage.getItem(sharingKey) !== 'off';
    else if (siteOrigins.includes(location.origin)) directWeb = localStorage.getItem(sharingKey) === 'on';
  } catch {}
  let popup;
  let paired = false;
  let lastSnapshot = '';
  let activity = 0;
  let timer;
  let lastDraftSeq = 0;
  let draftPollInFlight = false;

  function applyIncomingDraft(draft) {
    if (!draft || typeof draft.text !== 'string' || !draft.text.trim()) return false;
    const seq = Number(draft.seq || 0);
    if (seq > 0 && seq <= lastDraftSeq) return false;
    const applied = window.StudyRunner?.applyTranscribedDraft?.(draft.text, {
      source: 'mcp',
      replace: Boolean(draft.replace),
      expectedQuestionId: String(draft.questionId || ''),
    });
    if (applied?.ok && seq > 0) {
      lastDraftSeq = seq;
      return true;
    }
    return false;
  }

  function pollPendingDraft() {
    const canPoll = web ? (directWeb && directReachable) : localSharing;
    const runnerEl = document.getElementById('view-runner');
    if (!canPoll || draftPollInFlight || document.hidden || (runnerEl && runnerEl.hidden)) return;
    draftPollInFlight = true;
    const url = `${web ? localOrigin : ''}/api/tutor/draft?after=${encodeURIComponent(String(lastDraftSeq))}`;
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.draft) applyIncomingDraft(data.draft);
      })
      .catch(() => {})
      .finally(() => { draftPollInFlight = false; });
  }

  function send(state, beacon = false, { force = false } = {}) {
    const message = { kind: 'study-os:tutor-context', tab, activity, state };
    if (web) {
      if (directWeb) {
        if (!beacon && !force && Date.now() < directBackoffUntil) return Promise.resolve(false);
        const body = JSON.stringify(message);
        return fetch(`${localOrigin}/api/tutor/live`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: Boolean(beacon),
        }).then((response) => {
          if (response.ok) {
            directReachable = true;
            directBackoffUntil = 0;
            directFailedOnce = false;
            window.StudyUI?.updateSettingsIndicators?.();
            return true;
          }
          directReachable = false;
          directBackoffUntil = Date.now() + 60_000;
          window.StudyUI?.updateSettingsIndicators?.();
          return false;
        }).catch(() => {
          directReachable = false;
          directBackoffUntil = Date.now() + 60_000;
          window.StudyUI?.updateSettingsIndicators?.();
          return false;
        });
      }
      if (paired && popup && !popup.closed) popup.postMessage(message, localOrigin);
      return Promise.resolve(Boolean(paired && popup && !popup.closed));
    }
    if (localSharing) {
      const body = JSON.stringify(message);
      if (beacon) {
        navigator.sendBeacon('/api/tutor/live', new Blob([body], { type: 'application/json' }));
        return Promise.resolve(true);
      }
      return fetch('/api/tutor/live', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
        .then((response) => {
          if (!response.ok) status.textContent = 'Restart the desktop Study-OS server to enable live tutoring.';
          return response.ok;
        }).catch(() => {
          status.textContent = 'Open the desktop Study-OS app to reconnect.';
          return false;
        });
    }
    return Promise.resolve(false);
  }

  function publish(refresh = false, { force = false } = {}) {
    const active = web ? (directWeb || (paired && popup && !popup.closed)) : localSharing;
    if (!active) return;
    const state = window.StudyQuestionCopy.tutorContext();
    const snapshot = JSON.stringify(state);
    if (snapshot !== lastSnapshot) {
      lastSnapshot = snapshot;
      activity = Math.max(activity + 1, Date.now());
      // Reset direct backoff on genuine exercise navigation so reconnecting is instant.
      if (directWeb) directBackoffUntil = 0;
    } else if (!refresh) return;
    send(state, false, { force });
  }

  function changed() {
    clearTimeout(timer);
    timer = setTimeout(publish, 150);
  }

  async function copyText(value) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        status.textContent = 'Copied.';
        return;
      } catch {}
    }
    const field = document.getElementById('tutor-copy-text');
    field.hidden = false;
    field.value = value;
    field.select();
    status.textContent = 'Copy the selected text.';
  }

  async function copySetup(codex) {
    try {
      const response = await fetch('/api/tutor/config');
      if (!response.ok) throw new Error();
      const { script, port, uv } = await response.json();
      const uvCmd = typeof uv === 'string' && uv.trim() ? uv.trim() : 'uv';
      const args = ['run', '--script', script, '--port', String(port)];
      await copyText(codex ? `[mcp_servers.study-os]\ncommand = ${JSON.stringify(uvCmd)}\nargs = ${JSON.stringify(args)}`
        : JSON.stringify({ mcpServers: { 'study-os': { command: uvCmd, args } } }, null, 2));
      status.textContent = codex
        ? 'Copied Codex TOML (with full uv path). Paste into ~/.codex/config.toml.'
        : 'Copied Desktop MCP JSON (with full uv path). Paste into your desktop app config file — not into a web chat.';
    } catch {
      status.textContent = 'Start Study-OS Desktop on 127.0.0.1:8765 to copy the local MCP config.';
    }
  }

  async function copyLiveExerciseForWebAi() {
    const ctx = window.StudyQuestionCopy?.tutorContext?.();
    if (!ctx || ctx.mode === 'waiting') {
      status.textContent = 'Open an exercise first, then click Copy live question + working.';
      return;
    }
    if (ctx.mode === 'blind') {
      status.textContent = 'External AI copy is disabled during blind timed exams.';
      return;
    }
    const parts = [
      `Course: ${ctx.courseCode || ctx.courseId || 'Study-OS'} · ${ctx.title || ctx.questionId || ''}`,
      ctx.topic ? `Topic: ${ctx.topic}` : '',
      ctx.context ? `\nShared Context:\n${ctx.context}` : '',
      ctx.prompt ? `\nQuestion:\n${ctx.prompt}` : '',
      Array.isArray(ctx.options) && ctx.options.length
        ? `\nOptions:\n${ctx.options.map((o, i) => `${'ABCDEF'[i] || i + 1}) ${o}`).join('\n')}`
        : '',
      ctx.draft ? `\nMy current working:\n${ctx.draft}` : '',
      '\nTutor me step-by-step with one hint at a time. Check my working first and only give the full solution if I ask.',
    ].filter(Boolean);
    await copyText(parts.join('\n'));
    status.textContent = 'Copied live exercise + working — paste directly into AI Studio, ChatGPT, Gemini, or Claude web.';
  }

  function isSharing() {
    if (!web) return Boolean(localSharing);
    return Boolean((directWeb && directReachable) || (paired && popup && !popup.closed));
  }

  function openPopupFallback() {
    if (popup && !popup.closed) {
      popup.focus();
      return;
    }
    paired = false;
    popup = window.open(`${localOrigin}/tutor-bridge.html?site=${encodeURIComponent(location.origin)}`, '_blank', 'popup,width=510,height=600');
    status.textContent = popup ? 'Confirm sharing in the desktop window.' : 'Allow the desktop window to open, then retry.';
    window.StudyUI?.updateSettingsIndicators?.();
  }

  function open() {
    const connect = document.getElementById('tutor-pair');
    const localControls = document.getElementById('tutor-local-controls');
    connect.hidden = !web;
    localControls.hidden = web;
    if (web && directWeb && directReachable) {
      status.textContent = 'Live exercise sharing is on (direct to Desktop — no popup needed).';
    } else if (web && directWeb && !directReachable) {
      status.textContent = 'Auto-connect saved. Start Study-OS Desktop on 127.0.0.1:8765 to go live.';
    } else {
      status.textContent = isSharing() ? 'Live exercise sharing is on.' : '';
    }
    document.getElementById('tutor-copy-text').hidden = true;
    if (!dialog.open) dialog.showModal();
  }

  document.getElementById('tutor-pair').onclick = async () => {
    if (web && siteOrigins.includes(location.origin) && !directFailedOnce) {
      status.textContent = 'Connecting to Study-OS Desktop…';
      directWeb = true;
      directBackoffUntil = 0;
      const state = window.StudyQuestionCopy.tutorContext();
      lastSnapshot = JSON.stringify(state);
      activity = Math.max(activity + 1, Date.now());
      const ok = await send(state, false, { force: true });
      if (ok) {
        try { localStorage.setItem(sharingKey, 'on'); } catch {}
        status.textContent = 'Live exercise sharing is on (direct to Desktop — stays on automatically).';
        window.StudyUI?.updateSettingsIndicators?.();
        return;
      }
      directWeb = false;
      directFailedOnce = true;
      lastSnapshot = '';
      status.textContent = 'Could not reach Study-OS Desktop directly. Start Desktop on 127.0.0.1:8765, or click Connect again for the popup bridge.';
      window.StudyUI?.updateSettingsIndicators?.();
      return;
    }
    openPopupFallback();
  };
  document.getElementById('tutor-enable').onclick = () => {
    localSharing = true;
    lastSnapshot = '';
    try { localStorage.setItem(sharingKey, 'on'); } catch {}
    status.textContent = 'Live exercise sharing is on.';
    publish(true);
    window.StudyUI?.updateSettingsIndicators?.();
  };
  document.getElementById('tutor-disable').onclick = () => {
    send({ mode: 'waiting' }, true, { force: true });
    localSharing = paired = directWeb = directReachable = directFailedOnce = false;
    if (popup && !popup.closed) popup.close();
    try { localStorage.setItem(sharingKey, 'off'); } catch {}
    status.textContent = 'Live exercise sharing is off.';
    window.StudyUI?.updateSettingsIndicators?.();
  };
  document.getElementById('tutor-copy-live-exercise')?.addEventListener('click', () => copyLiveExerciseForWebAi());
  document.getElementById('tutor-open-companion')?.addEventListener('click', () => {
    if (dialog.open) dialog.close();
    if (window.StudyPadSnap?.openCompanionModal) {
      window.StudyPadSnap.openCompanionModal();
    } else {
      window.open('./companion.html', '_blank', 'noopener');
    }
  });
  document.getElementById('tutor-copy-prompt').onclick = () => copyText(prompt);
  document.getElementById('tutor-copy-codex').onclick = () => copySetup(true);
  document.getElementById('tutor-copy-config').onclick = () => copySetup(false);

  if (web && siteOrigins.includes(location.origin)) window.addEventListener('message', (event) => {
    if (event.origin !== localOrigin || event.source !== popup || event.data !== 'study-os:tutor-ready') return;
    paired = true;
    lastSnapshot = '';
    status.textContent = 'Live exercise sharing is on. Keep the desktop window open.';
    publish(true);
    window.StudyUI?.updateSettingsIndicators?.();
  });
  document.getElementById('view-runner').addEventListener('input', changed);
  window.addEventListener('pagehide', () => send({ mode: 'waiting' }, true, { force: true }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      publish(true, { force: true });
      pollPendingDraft();
    }
  });
  window.addEventListener('focus', () => {
    publish(true, { force: true });
    pollPendingDraft();
  });
  // Renew the local lease while studying, even when the AI window has keyboard focus.
  setInterval(() => publish(true), 15_000);
  // Sub-3s pickup for MCP-pasted Pad handwriting when local bridge is active.
  setInterval(() => pollPendingDraft(), 2500);
  if (localSharing || directWeb) {
    setTimeout(() => {
      window.StudyUI?.updateSettingsIndicators?.();
      publish(true, { force: true });
    }, 0);
  }
  return { open, changed, isSharing };
})();
