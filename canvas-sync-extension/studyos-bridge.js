// Lightweight bridge between Study-OS web app and the local Study-OS Sync extension.
// Never sends copyrighted files to any remote server: Canvas PDF fetches stay strictly
// inside the user's own browser between their authenticated Canvas tab and IndexedDB.
(() => {
  const EXT_VERSION = chrome.runtime.getManifest().version;
  const deliveredWiseflowBatches = new Set();

  function postWiseflowReceiptToPage(payload, extra = {}) {
    const batchId = typeof payload?.batchId === 'string' ? payload.batchId : '';
    if (batchId && deliveredWiseflowBatches.has(`rcpt:${batchId}`)) return false;
    if (batchId) deliveredWiseflowBatches.add(`rcpt:${batchId}`);
    window.postMessage({
      source: 'studyos-extension',
      type: 'STUDYOS_WISEFLOW_RECEIPT',
      ok: Boolean(payload?.ok),
      items: Array.isArray(payload?.items) ? payload.items : [],
      flowTitle: typeof payload?.flowTitle === 'string' ? payload.flowTitle : '',
      subtitle: typeof payload?.subtitle === 'string' ? payload.subtitle : '',
      courseCode: typeof payload?.courseCode === 'string' ? payload.courseCode : '',
      platform: typeof payload?.platform === 'string' ? payload.platform : 'WISEflow',
      capturedAt: typeof payload?.capturedAt === 'string' ? payload.capturedAt : '',
      imageCount: Number(payload?.imageCount || 0),
      batchId,
      blockedLiveExam: Boolean(payload?.blockedLiveExam),
      needsFlowPage: Boolean(payload?.needsFlowPage),
      needsWiseflowTab: Boolean(payload?.needsWiseflowTab),
      needsPermission: Boolean(payload?.needsPermission),
      error: typeof payload?.error === 'string' ? payload.error : '',
      ...extra,
    }, window.location.origin);
    return true;
  }

  function pushPendingWiseflowReceiptToPage() {
    try {
      chrome.runtime.sendMessage({ action: 'getPendingWiseflowReceipt' }, (resp) => {
        if (chrome.runtime.lastError || !resp?.ok || !resp.pending) return;
        const p = resp.pending;
        if (!Array.isArray(p.items) || !p.items.length) return;
        const posted = postWiseflowReceiptToPage(p, { push: true, fromQueue: true });
        if (posted && p.batchId) {
          chrome.runtime.sendMessage({ action: 'ackWiseflowReceipt', batchId: p.batchId }, () => {
            void chrome.runtime.lastError;
          });
        }
      });
    } catch {}
  }

  function postWiseflowLogisticsToPage(payload, extra = {}) {
    const batchId = typeof payload?.batchId === 'string' ? payload.batchId : '';
    if (batchId && deliveredWiseflowBatches.has(batchId)) return false;
    if (batchId) {
      deliveredWiseflowBatches.add(batchId);
      if (deliveredWiseflowBatches.size > 30) {
        const first = deliveredWiseflowBatches.values().next().value;
        if (first) deliveredWiseflowBatches.delete(first);
      }
    }
    window.postMessage({
      source: 'studyos-extension',
      type: 'STUDYOS_WISEFLOW_LOGISTICS',
      ok: Boolean(payload?.ok),
      items: Array.isArray(payload?.items) ? payload.items : [],
      count: Number(payload?.count ?? (Array.isArray(payload?.items) ? payload.items.length : 0)),
      syncedAt: typeof payload?.syncedAt === 'string' ? payload.syncedAt : '',
      origin: typeof payload?.origin === 'string' ? payload.origin : '',
      batchId,
      needsWiseflowTab: Boolean(payload?.needsWiseflowTab),
      needsLogin: Boolean(payload?.needsLogin),
      needsPermission: Boolean(payload?.needsPermission),
      loginUrl: typeof payload?.loginUrl === 'string' ? payload.loginUrl : 'https://europe.wiseflow.net/',
      error: typeof payload?.error === 'string' ? payload.error : '',
      ...extra,
    }, window.location.origin);
    return true;
  }

  function pushTelemetryToPage() {
    try {
      chrome.runtime.sendMessage({ action: 'getFocusTelemetry' }, (resp) => {
        if (chrome.runtime.lastError || !resp?.ok || !resp.daily) return;
        window.postMessage({ type: 'STUDY_OS_EXT_TELEMETRY', daily: resp.daily, enabled: Boolean(resp.enabled) }, window.location.origin);
      });
    } catch {}
  }

  function pushPendingWiseflowToPage() {
    try {
      chrome.runtime.sendMessage({ action: 'getPendingWiseflowLogistics' }, (resp) => {
        if (chrome.runtime.lastError || !resp?.ok || !resp.pending) return;
        const p = resp.pending;
        if (!Array.isArray(p.items) || !p.items.length) return;
        const posted = postWiseflowLogisticsToPage({
          ok: true,
          items: p.items,
          count: p.items.length,
          syncedAt: p.syncedAt || '',
          origin: p.origin || '',
          batchId: p.batchId || '',
        }, { push: true, fromQueue: true });
        if (posted && p.batchId) {
          chrome.runtime.sendMessage({ action: 'ackWiseflowLogistics', batchId: p.batchId }, () => {
            void chrome.runtime.lastError;
          });
        }
      });
    } catch {}
  }

  try {
    document.documentElement.dataset.studyOsSyncExt = EXT_VERSION;
    window.postMessage({ type: 'STUDY_OS_EXT_READY', version: EXT_VERSION }, window.location.origin);
    pushTelemetryToPage();
    setTimeout(pushPendingWiseflowToPage, 150);
    setTimeout(pushPendingWiseflowReceiptToPage, 350);
  } catch {}

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'STUDY_OS_PING_EXT') {
      window.postMessage({ type: 'STUDY_OS_EXT_READY', version: EXT_VERSION }, window.location.origin);
      pushPendingWiseflowToPage();
      pushPendingWiseflowReceiptToPage();
      return;
    }

    if (msg.type === 'STUDYOS_REQUEST_WISEFLOW_RECEIPT' && (!msg.source || msg.source === 'studyos-page')) {
      const requestId = typeof msg.requestId === 'string' ? msg.requestId : '';
      chrome.runtime.sendMessage({ action: 'captureWiseflowSubmission' }, (resp) => {
        const err = chrome.runtime.lastError?.message || '';
        postWiseflowReceiptToPage({
          ...(resp || {}),
          ok: Boolean(!err && resp?.ok),
          error: err || resp?.error || '',
        }, { requestId });
      });
      return;
    }

    if (msg.type === 'STUDYOS_REQUEST_WISEFLOW_SYNC' && (!msg.source || msg.source === 'studyos-page')) {
      const requestId = typeof msg.requestId === 'string' ? msg.requestId : '';
      chrome.runtime.sendMessage({ action: 'syncWiseflowLogistics' }, (resp) => {
        const err = chrome.runtime.lastError?.message || '';
        postWiseflowLogisticsToPage({
          ...(resp || {}),
          ok: Boolean(!err && resp?.ok),
          error: err || resp?.error || '',
        }, { requestId });
      });
      return;
    }

    if (msg.type === 'STUDY_OS_GET_SYNC_STATUS') {
      const requestId = String(msg.requestId || '');
      chrome.runtime.sendMessage({ action: 'getSyncStatus' }, (resp) => {
        const err = chrome.runtime.lastError?.message;
        window.postMessage({
          type: 'STUDY_OS_SYNC_STATUS_RESULT',
          requestId,
          ok: Boolean(!err && resp?.ok),
          ...(resp || {}),
          error: err || resp?.error || '',
        }, window.location.origin);
      });
      return;
    }

    if (msg.type === 'STUDY_OS_TRIGGER_SYNC') {
      const requestId = String(msg.requestId || '');
      chrome.runtime.sendMessage(
        {
          action: msg.code ? 'bridgeConnectAndSync' : 'bridgeSyncNow',
          code: typeof msg.code === 'string' ? msg.code : '',
          syncAfter: msg.syncAfter !== false,
        },
        (resp) => {
          const err = chrome.runtime.lastError?.message;
          window.postMessage({
            type: 'STUDY_OS_TRIGGER_SYNC_RESULT',
            requestId,
            ok: Boolean(!err && resp?.ok),
            ...(resp || {}),
            error: err || resp?.error || '',
          }, window.location.origin);
        }
      );
      return;
    }

    if (msg.type === 'STUDY_OS_FETCH_CANVAS_FILE') {
      const requestId = String(msg.requestId || '');
      const courseId = String(msg.courseId || '');
      const fileId = String(msg.fileId || '');
      const canvasOrigin = typeof msg.canvasOrigin === 'string' ? msg.canvasOrigin : '';
      chrome.runtime.sendMessage(
        { action: 'fetchCanvasFile', courseId, fileId, canvasOrigin },
        (resp) => {
          const err = chrome.runtime.lastError?.message;
          window.postMessage({
            type: 'STUDY_OS_CANVAS_FILE_RESULT',
            requestId,
            ok: Boolean(!err && resp?.ok),
            dataBase64: resp?.dataBase64 || '',
            filename: resp?.filename || '',
            error: err || resp?.error || 'Could not load PDF from Canvas.',
          }, window.location.origin);
        }
      );
    }
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'syncComplete') {
      window.postMessage({
        type: 'STUDY_OS_SYNC_COMPLETE',
        results: Array.isArray(message.results) ? message.results : [],
      }, window.location.origin);
      return;
    }
    if (message?.type === 'wiseflowLogistics') {
      postWiseflowLogisticsToPage(message, { push: true });
      if (typeof sendResponse === 'function') sendResponse({ received: true });
      return;
    }
    if (message?.type === 'wiseflowReceipt') {
      postWiseflowReceiptToPage(message, { push: true });
      if (typeof sendResponse === 'function') sendResponse({ received: true });
      return;
    }
  });
})();
