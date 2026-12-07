/* Study-OS: Adamlite Deferred Written Rubric Auto-Audit & Calibration Controller
 * - Automatically captures submitted written answers + self-checked rubric boxes into a local queue
 * - Batches up to 4 written answers per Gemini 4 Hydrogen (or personal BYOK / Own-LLM) call
 * - Auto-runs every 30 min during active study and automatically when starting an earned break
 * - Calibrates BOTH over-scoring (moves to Revisit with exact failed-check reasons) and
 *   under-scoring (upgrades to Done when written answer met the criteria)
 * - Powers the "Previous Audit History / Why This Returned for Retry" callout inside Runner
 */
'use strict';

window.StudyWrittenAudit = (() => {
  const STORAGE_KEY = 'study-os-written-audit-v1';
  const BYOK_KEY = 'study-os-ai-byok-key-v1';
  const MAX_QUEUE = 30;
  const MAX_Q_HISTORY = 5;
  const MAX_TRACKED_QIDS = 120;
  const MAX_RECENT_RUNS = 12;

  const core = () => window.StudyCore?.writtenAudit || null;
  const esc = (s) => (window.StudyUI?.esc ? window.StudyUI.esc(s) : String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])));
  const toast = (msg) => window.StudyUI?.toast?.(msg);
  const ico = (name, opts) => (window.StudyUI?.icon ? window.StudyUI.icon(name, opts) : '');

  let state = loadState();
  let running = false;
  let lastQuotaRemaining = null;
  let lastBreakState = false;
  let schedulerTimer = null;

  function defaultState() {
    return {
      version: 1,
      settings: {
        mode: 'auto', // 'auto' (Hydrogen 4 every 30m + breaks) | 'manual' (Own LLM / manual click)
        lastAutoRunAt: 0,
        lastModelLabel: '',
      },
      queue: [],
      historyByQid: {},
      recentRuns: [],
    };
  }

  function loadState() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return defaultState();
      const base = defaultState();
      base.settings = {
        mode: raw.settings?.mode === 'manual' ? 'manual' : 'auto',
        lastAutoRunAt: Number(raw.settings?.lastAutoRunAt || 0) || 0,
        lastModelLabel: String(raw.settings?.lastModelLabel || '').slice(0, 64),
      };
      base.queue = Array.isArray(raw.queue) ? raw.queue.filter((x) => x && x.questionId).slice(0, MAX_QUEUE) : [];
      base.historyByQid = raw.historyByQid && typeof raw.historyByQid === 'object' ? raw.historyByQid : {};
      base.recentRuns = Array.isArray(raw.recentRuns) ? raw.recentRuns.slice(0, MAX_RECENT_RUNS) : [];
      return base;
    } catch {
      return defaultState();
    }
  }

  function saveState() {
    try {
      // Bound history map to MAX_TRACKED_QIDS most recently audited questions
      const qids = Object.keys(state.historyByQid || {});
      if (qids.length > MAX_TRACKED_QIDS) {
        qids.sort((a, b) => {
          const ta = Date.parse(state.historyByQid[a]?.[0]?.auditedAt || '') || 0;
          const tb = Date.parse(state.historyByQid[b]?.[0]?.auditedAt || '') || 0;
          return tb - ta;
        });
        for (const dropId of qids.slice(MAX_TRACKED_QIDS)) {
          delete state.historyByQid[dropId];
        }
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }

  function getByokKey() {
    try { return String(localStorage.getItem(BYOK_KEY) || '').trim(); } catch { return ''; }
  }

  function emitUpdated(detail = {}) {
    try {
      window.dispatchEvent(new CustomEvent('studyos:written-audit-updated', { detail }));
    } catch {}
    syncToolbarBadges();
    const modal = document.getElementById('written-audit-modal');
    if (modal && !modal.hidden) renderModalContent();
  }

  function syncToolbarBadges() {
    const qLen = state.queue.length;
    document.querySelectorAll('[data-written-audit-badge]').forEach((el) => {
      if (running) {
        el.textContent = 'Auditing…';
        el.classList.add('is-active');
      } else if (qLen > 0) {
        el.textContent = `${qLen} queued`;
        el.classList.add('is-active');
      } else {
        el.textContent = state.settings.mode === 'auto' ? 'Auto' : 'Manual';
        el.classList.remove('is-active');
      }
    });
  }

  // ---------------------------------------------------------------------------
  // QUEUEING WRITTEN ATTEMPTS
  // ---------------------------------------------------------------------------
  function enqueueAttempt(input) {
    const c = core();
    if (!c) return null;
    const entry = c.buildAuditQueueEntry(input);
    if (!entry) return null;

    // Skip if identical draft + self-checks were ALREADY audited most recently
    const latestHist = state.historyByQid?.[entry.questionId]?.[0];
    if (latestHist && latestHist.fingerprint === entry.fingerprint) {
      return null;
    }

    // Deduplicate per questionId (keep newest draft)
    const prevIdx = state.queue.findIndex((q) => q.questionId === entry.questionId);
    if (prevIdx >= 0) {
      if (state.queue[prevIdx].fingerprint === entry.fingerprint) {
        return state.queue[prevIdx];
      }
      state.queue.splice(prevIdx, 1);
    }
    state.queue.push(entry);
    if (state.queue.length > MAX_QUEUE) {
      state.queue = state.queue.slice(-MAX_QUEUE);
    }
    saveState();
    emitUpdated({ type: 'enqueued', questionId: entry.questionId });
    return entry;
  }

  function removeQueued(questionId) {
    const before = state.queue.length;
    state.queue = state.queue.filter((x) => x.questionId !== questionId);
    if (state.queue.length !== before) {
      saveState();
      emitUpdated({ type: 'removed', questionId });
    }
  }

  function getQuestionHistory(questionId) {
    const list = state.historyByQid?.[questionId];
    return Array.isArray(list) ? list : [];
  }

  function getQuestionSummary(questionId) {
    const c = core();
    const list = getQuestionHistory(questionId);
    if (!c) {
      return { entries: list, latest: list[0] || null, hasFailedHistory: false, demotedCount: 0, previouslyMissedIndices: [], latestMissedChecks: [] };
    }
    return c.summarizeFailedHistoryForQuestion(list);
  }

  function isQueued(questionId) {
    return state.queue.some((x) => x.questionId === questionId);
  }

  // ---------------------------------------------------------------------------
  // LLM TRANSPORT (Hydrogen 4 Server / Direct BYOK Gemini or OpenRouter)
  // ---------------------------------------------------------------------------
  async function callDirectByok(apiKey, message, context) {
    const combinedPrompt = `${message}\n\n=== WRITTEN ANSWERS TO AUDIT ===\n\n${context}`;
    if (/^sk-or-/i.test(apiKey)) {
      const models = ['google/gemini-2.5-flash', 'openai/gpt-4.1-mini'];
      let lastErr = 'OpenRouter audit request failed.';
      for (const model of models) {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            'HTTP-Referer': location.origin,
            'X-Title': 'Study-OS Adamlite Rubric Audit',
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: 'You are a strict, fair university exam grader. Output valid JSON only.' },
              { role: 'user', content: combinedPrompt },
            ],
            temperature: 0.15,
            max_tokens: 1600,
          }),
        });
        if (!res.ok) {
          lastErr = `OpenRouter HTTP ${res.status}`;
          if (res.status === 404 || res.status === 429 || res.status === 503) continue;
          throw new Error(lastErr);
        }
        const json = await res.json();
        const text = json?.choices?.[0]?.message?.content || '';
        if (text.trim()) {
          return { text: text.trim(), provider: 'byok_openrouter', modelLabel: `${model} · Key` };
        }
      }
      throw new Error(lastErr);
    }

    const geminiChain = [
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen · Key' },
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash · Key' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash · Key' },
    ];
    let lastErr = 'Gemini API audit failed.';
    for (const model of geminiChain) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.id)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: 'You are a strict, fair university exam rubric auditor. Return strictly valid JSON only with zero prose outside JSON.' }] },
            contents: [{ role: 'user', parts: [{ text: combinedPrompt }] }],
            generationConfig: { temperature: 0.15, maxOutputTokens: 1800, responseMimeType: 'application/json' },
          }),
        }
      );
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        lastErr = errBody?.error?.message || `Gemini HTTP ${res.status}`;
        if (res.status === 404 || res.status === 429 || res.status === 503) continue;
        throw new Error(lastErr);
      }
      const json = await res.json();
      const parts = json?.candidates?.[0]?.content?.parts || [];
      const text = parts.filter((p) => p && typeof p.text === 'string' && !p.thought).map((p) => p.text).join('');
      if (text.trim()) {
        return { text: text.trim(), provider: 'byok_gemini', modelLabel: model.label };
      }
    }
    throw new Error(lastErr);
  }

  async function callHydrogenServer(message, context) {
    if (typeof window.StudyCommunity?.aiRequest !== 'function') {
      throw new Error('Adamlite server API is unavailable.');
    }
    const res = await window.StudyCommunity.aiRequest('/tutor', {
      action: 'check',
      message,
      context,
      history: [],
      thinking: 'low',
      model: 'gemini-4-hydrogen',
      discipline: 'general',
      attachments: [],
    });
    if (Number.isFinite(res?.remaining)) {
      lastQuotaRemaining = Number(res.remaining);
    }
    const text = String(res?.reply || res?.text || '').trim();
    if (!text) throw new Error('Empty audit response from Gemini 4 Hydrogen.');
    return {
      text,
      provider: String(res?.provider || 'hydrogen'),
      modelLabel: String(res?.modelLabel || 'Gemini 4 Hydrogen'),
    };
  }

  // ---------------------------------------------------------------------------
  // APPLY CALIBRATED RESULTS TO PROGRESS + FSRS + HISTORY
  // ---------------------------------------------------------------------------
  async function applyAuditEntries(entries, { trigger = 'manual', modelLabel = '' } = {}) {
    let demoted = 0;
    let upgraded = 0;
    let adjusted = 0;
    let verified = 0;
    const processedIds = new Set();

    for (const entry of entries) {
      processedIds.add(entry.questionId);
      const existing = Array.isArray(state.historyByQid[entry.questionId]) ? state.historyByQid[entry.questionId] : [];
      state.historyByQid[entry.questionId] = [entry, ...existing.filter((x) => x.id !== entry.id)].slice(0, MAX_Q_HISTORY);

      if (entry.verdict === 'demoted') demoted++;
      else if (entry.verdict === 'upgraded') upgraded++;
      else if (entry.verdict === 'verified') verified++;
      else adjusted++;

      try {
        // Atomically apply calibrated checkboxes, completed/revisit status, attempt accuracy, UPI, FSRS & leaderboard sync
        if (typeof window.StudyApp?.applyWrittenAuditResult === 'function') {
          await window.StudyApp.applyWrittenAuditResult(entry.questionId, entry);
        } else {
          // Graceful fallback if older StudyApp bridge is loaded
          if (typeof window.StudyApp?.saveDraft === 'function') {
            await window.StudyApp.saveDraft(entry.questionId, {
              checkedRubricIndices: entry.auditedCheckedIndices,
            });
          }
          if (entry.prevStatus !== entry.newStatus && typeof window.StudyApp?.setQuestionStatus === 'function') {
            await window.StudyApp.setQuestionStatus([entry.questionId], entry.newStatus, false);
          }
          if (entry.verdict === 'demoted' && typeof window.StudyApp?.setQuestionDifficulty === 'function') {
            await window.StudyApp.setQuestionDifficulty(entry.questionId, 1);
          }
        }
      } catch (err) {
        console.warn('[StudyWrittenAudit] Failed to persist calibrated status for', entry.questionId, err);
      }
    }

    // Remove audited items from queue
    state.queue = state.queue.filter((x) => !processedIds.has(x.questionId));
    state.settings.lastModelLabel = modelLabel || entries[0]?.modelLabel || state.settings.lastModelLabel;
    const runSummary = {
      id: `run_${Date.now().toString(36)}`,
      at: new Date().toISOString(),
      trigger,
      modelLabel: state.settings.lastModelLabel || 'Gemini 4 Hydrogen',
      total: entries.length,
      demoted,
      upgraded,
      adjusted,
      verified,
    };
    state.recentRuns = [runSummary, ...state.recentRuns].slice(0, MAX_RECENT_RUNS);
    saveState();

    // Refresh active Runner (live checkboxes/exam score) & Exams Hub cards immediately
    try { window.StudyRunner?.refreshAfterAudit?.(entries); } catch {}
    try { window.StudyUI?.enhanceExamCards?.(); } catch {}
    emitUpdated({ type: 'audited', summary: runSummary, entries });
    return runSummary;
  }

  async function runBatchAudit({ trigger = 'manual', maxBatches = 2 } = {}) {
    const c = core();
    if (!c || running) return { ok: false, reason: running ? 'busy' : 'no_core' };
    if (!state.queue.length) {
      if (trigger === 'manual') toast('No written answers queued for audit yet.');
      return { ok: true, total: 0 };
    }

    const byok = getByokKey();
    const signedIn = Boolean(window.StudyCommunity?.isSignedIn?.());
    if (!byok && !signedIn) {
      if (trigger === 'manual') {
        toast('Sign in to use Gemini 4 Hydrogen, or copy the batch prompt for your own LLM.');
      }
      return { ok: false, reason: 'not_signed_in' };
    }

    running = true;
    syncToolbarBadges();
    const batches = c.packAuditBatches(state.queue).slice(0, Math.max(1, maxBatches));
    const allEntries = [];
    let lastModel = '';
    let lastErr = '';

    try {
      for (const batch of batches) {
        const { message, context } = c.buildBatchAuditPrompt(batch);
        const resp = byok
          ? await callDirectByok(byok, message, context)
          : await callHydrogenServer(message, context);
        lastModel = resp.modelLabel;
        const parsed = c.parseBatchAuditResponse(resp.text, batch, {
          provider: resp.provider,
          modelLabel: resp.modelLabel,
        });
        if (!parsed.ok) {
          lastErr = parsed.error || 'Malformed audit reply';
          break;
        }
        allEntries.push(...parsed.entries);
        // Stop automatically if Hydrogen daily reserve gets tight
        if (!byok && lastQuotaRemaining !== null && lastQuotaRemaining <= c.MIN_HYDROGEN_RESERVE) {
          break;
        }
      }

      if (trigger !== 'manual') {
        state.settings.lastAutoRunAt = Date.now();
        saveState();
      }

      if (allEntries.length > 0) {
        const summary = await applyAuditEntries(allEntries, { trigger, modelLabel: lastModel });
        const bits = [];
        if (summary.demoted > 0) bits.push(`${summary.demoted} moved to Retry`);
        if (summary.upgraded > 0) bits.push(`${summary.upgraded} upgraded to Done`);
        if (!bits.length) bits.push(`${summary.verified} verified`);
        toast(`Adamlite audited ${summary.total} written answer${summary.total === 1 ? '' : 's'} · ${bits.join(', ')}`);
        return { ok: true, summary };
      }

      if (trigger === 'manual' && lastErr) {
        toast(`Written audit paused: ${lastErr}`);
      }
      return { ok: false, error: lastErr || 'no_entries' };
    } catch (err) {
      const msg = String(err?.message || 'Audit request failed');
      if (err?.status === 429) {
        lastQuotaRemaining = 0;
        state.settings.lastAutoRunAt = Date.now();
        saveState();
      }
      if (trigger === 'manual') toast(`Adamlite audit: ${msg}`);
      return { ok: false, error: msg };
    } finally {
      running = false;
      syncToolbarBadges();
    }
  }

  async function applyManualJsonReply(rawReplyText, batchItemsOverride = null) {
    const c = core();
    if (!c) return { ok: false, error: 'Audit module unavailable.' };
    const targetItems = Array.isArray(batchItemsOverride) && batchItemsOverride.length
      ? batchItemsOverride
      : state.queue;
    if (!targetItems.length) return { ok: false, error: 'No queued written answers to apply to.' };
    const parsed = c.parseBatchAuditResponse(rawReplyText, targetItems, {
      provider: 'manual_llm',
      modelLabel: 'Own LLM',
    });
    if (!parsed.ok) return { ok: false, error: parsed.error || 'Could not parse JSON reply.' };
    const summary = await applyAuditEntries(parsed.entries, { trigger: 'own_llm', modelLabel: 'Own LLM' });
    return { ok: true, summary };
  }

  // ---------------------------------------------------------------------------
  // AUTOMATIC 30-MIN & BREAK SCHEDULER
  // ---------------------------------------------------------------------------
  function isBlindExamActive() {
    try {
      const snap = window.StudyRunner?.getAiContextSnapshot?.(false);
      return Boolean(snap && snap.mode === 'blind');
    } catch {
      return false;
    }
  }

  function isOnEarnedBreak() {
    try {
      const wc = window.StudyRunner?.getWorkClockState?.();
      return Boolean(wc && wc.mode === 'break');
    } catch {
      return false;
    }
  }

  function checkAutoSchedule(forceBreak = false) {
    const c = core();
    if (!c || running || !state.queue.length) return;
    const isBreak = forceBreak || isOnEarnedBreak();
    const oldestMs = state.queue.reduce((min, it) => {
      const t = Date.parse(it.queuedAt || it.attemptAt || '') || Date.now();
      return Math.min(min, t);
    }, Date.now());
    const decision = c.shouldTriggerAutoAudit({
      queueLength: state.queue.length,
      oldestQueuedAtMs: oldestMs,
      lastAutoRunAtMs: state.settings.lastAutoRunAt,
      nowMs: Date.now(),
      mode: state.settings.mode,
      isBreak,
      isBlindExam: isBlindExamActive(),
      remainingQuota: lastQuotaRemaining,
      hasByok: Boolean(getByokKey()),
    });
    if (decision.shouldRun) {
      runBatchAudit({ trigger: decision.reason, maxBatches: isBreak ? 3 : 1 });
    }
  }

  function notifyBreakOrSessionEnd() {
    checkAutoSchedule(true);
  }

  function startScheduler() {
    if (schedulerTimer) return;
    schedulerTimer = setInterval(() => {
      const onBreakNow = isOnEarnedBreak();
      const justEnteredBreak = onBreakNow && !lastBreakState;
      lastBreakState = onBreakNow;
      checkAutoSchedule(justEnteredBreak);
    }, 60_000);
  }

  // ---------------------------------------------------------------------------
  // RUNNER HTML HELPERS (Retry Cue + Solution Previous Failed-Checks Callout)
  // ---------------------------------------------------------------------------
  function formatRelTime(iso) {
    const ms = Date.parse(iso || '');
    if (!Number.isFinite(ms)) return '';
    const diffMin = Math.max(0, Math.round((Date.now() - ms) / 60000));
    if (diffMin < 1) return 'just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const hrs = Math.round(diffMin / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.round(hrs / 24);
    return `${days}d ago`;
  }

  function renderPreRevealRetryCueHtml(questionId) {
    const sum = getQuestionSummary(questionId);
    if (!sum.hasFailedHistory || !sum.latest) return '';
    const latest = sum.latest;
    if (latest.verdict !== 'demoted' && latest.verdict !== 'adjusted_revisit' && !latest.missedChecks.length) {
      return '';
    }
    const missCount = latest.missedChecks.length;
    const isDemoted = latest.verdict === 'demoted';
    const cueText = isDemoted
      ? `Returned by Adamlite Audit (${latest.selfCheckedIndices.length}/${latest.totalChecks} → ${latest.auditedCheckedIndices.length}/${latest.totalChecks})`
      : `Previous Adamlite Audit flagged ${missCount} missed rubric check${missCount === 1 ? '' : 's'}`;
    return `
      <div class="audit-retry-cue" role="note" title="Spoiler-free notice: full failed-check history unlocks inside the solution after you attempt this retry.">
        <span class="audit-retry-cue-dot" aria-hidden="true"></span>
        <span><strong>${esc(cueText)}</strong> · full breakdown unlocks when you reveal the solution</span>
      </div>
    `;
  }

  function renderSolutionAuditHistoryHtml(questionId) {
    const sum = getQuestionSummary(questionId);
    const queuedNow = isQueued(questionId);
    if (!sum.entries.length && !queuedNow) return '';

    const entriesHtml = sum.entries.map((entry, idx) => {
      const verdictClass = entry.verdict === 'demoted'
        ? 'is-demoted'
        : entry.verdict === 'upgraded'
        ? 'is-upgraded'
        : entry.verdict === 'verified'
        ? 'is-verified'
        : 'is-adjusted';
      const verdictLbl = entry.verdict === 'demoted'
        ? `Sent to Retry · ${entry.selfCheckedIndices.length}/${entry.totalChecks} → ${entry.auditedCheckedIndices.length}/${entry.totalChecks}`
        : entry.verdict === 'upgraded'
        ? `Upgraded to Done · ${entry.selfCheckedIndices.length}/${entry.totalChecks} → ${entry.auditedCheckedIndices.length}/${entry.totalChecks}`
        : entry.verdict === 'verified'
        ? `Verified ${entry.auditedCheckedIndices.length}/${entry.totalChecks}`
        : `Calibrated · ${entry.selfCheckedIndices.length}/${entry.totalChecks} → ${entry.auditedCheckedIndices.length}/${entry.totalChecks}`;

      const missedLines = (entry.missedChecks || []).map((m) => {
        const wasOverchecked = (entry.removedIndices || []).includes(m.index);
        return `
          <div class="audit-missed-line">
            <span class="audit-missed-badge">${wasOverchecked ? 'Over-checked' : 'Missed'} #${m.index + 1}</span>
            <div class="audit-missed-copy">
              <strong>${esc(m.label)}</strong>
              <span>${esc(m.reason)}</span>
            </div>
          </div>
        `;
      }).join('');

      const addedNote = (entry.addedIndices || []).length
        ? `<div class="audit-added-line">+ Credited box${entry.addedIndices.length > 1 ? 'es' : ''} ${entry.addedIndices.map((i) => `#${i + 1}`).join(', ')} that your written answer actually earned</div>`
        : '';

      const excerptHtml = entry.answerExcerpt
        ? `<details class="audit-prev-draft"><summary>Previous written answer excerpt</summary><pre>${esc(entry.answerExcerpt)}</pre></details>`
        : '';

      return `
        <div class="audit-history-entry ${verdictClass}">
          <div class="audit-entry-head">
            <span class="audit-verdict-pill ${verdictClass}">${esc(verdictLbl)}</span>
            <span class="audit-entry-meta">${idx === 0 ? 'Latest audit' : `Prior audit #${idx + 1}`} · ${esc(entry.modelLabel || 'Adamlite')} · ${esc(formatRelTime(entry.auditedAt))}</span>
          </div>
          ${entry.summary ? `<p class="audit-entry-summary">${esc(entry.summary)}</p>` : ''}
          ${missedLines ? `<div class="audit-missed-list">${missedLines}</div>` : ''}
          ${addedNote}
          ${excerptHtml}
        </div>
      `;
    }).join('');

    const queuedChip = queuedNow
      ? `<span class="audit-queued-chip">Latest draft queued for next Adamlite batch</span>`
      : '';

    return `
      <section class="audit-history-callout" aria-label="Previous Adamlite rubric audit history">
        <div class="audit-callout-head">
          <div class="audit-callout-title">
            ${ico('sparkles', { size: 13 })}
            <strong>Previous Audit History${sum.hasFailedHistory ? ' · Why This Returned for Retry' : ''}</strong>
          </div>
          <div class="audit-callout-right">
            ${queuedChip}
            <button type="button" class="mini-tool-btn btn-open-audit-modal">Audit Queue (${state.queue.length})</button>
          </div>
        </div>
        ${entriesHtml || '<p class="muted" style="font-size:12.5px;margin:4px 0 0">Your written answer is queued for automatic Hydrogen 4 rubric verification on your next 30m check or break.</p>'}
      </section>
    `;
  }

  // ---------------------------------------------------------------------------
  // LIQUID GLASS AUDIT PANEL MODAL (Auto Hydrogen 4 + Own-LLM Manual Batch)
  // ---------------------------------------------------------------------------
  function ensureModal() {
    let modal = document.getElementById('written-audit-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'written-audit-modal';
    modal.className = 'modal-wrap written-audit-modal';
    modal.hidden = true;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Adamlite Written Rubric Auto-Audit');
    modal.innerHTML = `<div class="modal-card written-audit-card" id="written-audit-card"></div>`;
    modal.addEventListener('click', (ev) => {
      if (ev.target === modal) closeModal();
    });
    document.body.appendChild(modal);
    return modal;
  }

  function closeModal() {
    const modal = document.getElementById('written-audit-modal');
    if (modal) modal.hidden = true;
  }

  function openModal() {
    const modal = ensureModal();
    modal.hidden = false;
    renderModalContent();
  }

  function renderModalContent() {
    const card = document.getElementById('written-audit-card');
    if (!card) return;
    const c = core();
    const byok = Boolean(getByokKey());
    const mode = state.settings.mode;
    const qLen = state.queue.length;
    const batches = c ? c.packAuditBatches(state.queue) : [];
    const firstBatchPrompt = batches.length && c ? c.buildBatchAuditPrompt(batches[0]).copyPrompt : '';

    const queueRows = state.queue.length
      ? state.queue.map((item) => `
          <div class="wa-queue-row">
            <div class="wa-queue-main">
              <div class="wa-queue-title"><strong>${esc(item.courseCode || item.courseId)}</strong> · ${esc(item.questionTitle)}</div>
              <div class="wa-queue-meta">Self-checked ${item.selfCheckedIndices.length}/${item.rubricChecks.length} (${item.selfStatus}) · queued ${esc(formatRelTime(item.queuedAt))}</div>
            </div>
            <button type="button" class="ghost-btn wa-rm-btn" data-wa-rm="${esc(item.questionId)}" title="Remove from queue">&times;</button>
          </div>
        `).join('')
      : `<div class="muted" style="font-size:12.5px;padding:10px 0">No written answers waiting. Submit any written exercise with a draft and it will queue automatically here.</div>`;

    const allHistEntries = Object.values(state.historyByQid || {})
      .flat()
      .sort((a, b) => (Date.parse(b.auditedAt || '') || 0) - (Date.parse(a.auditedAt || '') || 0))
      .slice(0, 12);

    const histRows = allHistEntries.length
      ? allHistEntries.map((h) => {
          const cls = h.verdict === 'demoted' ? 'is-demoted' : h.verdict === 'upgraded' ? 'is-upgraded' : h.verdict === 'verified' ? 'is-verified' : 'is-adjusted';
          return `
            <div class="wa-hist-row ${cls}">
              <div class="wa-hist-head">
                <strong>${esc(h.courseCode || h.courseId)} · ${esc(h.questionTitle)}</strong>
                <span class="audit-verdict-pill ${cls}">${h.selfCheckedIndices.length}/${h.totalChecks} → ${h.auditedCheckedIndices.length}/${h.totalChecks} (${esc(h.newStatus)})</span>
              </div>
              <div class="wa-hist-sub">${esc(h.summary)} · ${esc(h.modelLabel)} · ${esc(formatRelTime(h.auditedAt))}</div>
            </div>
          `;
        }).join('')
      : `<div class="muted" style="font-size:12.5px;padding:8px 0">No completed written audits yet.</div>`;

    card.innerHTML = `
      <div class="wa-modal-head">
        <div>
          <h3 style="margin:0;font-size:16px">Adamlite Written Rubric Auto-Audit</h3>
          <p class="muted" style="margin:3px 0 0;font-size:12.5px">Calibrates your self-checked rubric boxes against your written answers — catches both over-scoring (sends back to Retry with failed-check reasons) and under-scoring (upgrades to Done).</p>
        </div>
        <button type="button" class="ghost-btn" id="wa-close-btn" aria-label="Close">&times;</button>
      </div>

      <div class="wa-controls-bar">
        <div class="wa-mode-pills" role="radiogroup" aria-label="Audit schedule mode">
          <button type="button" class="wa-mode-btn ${mode === 'auto' ? 'is-active' : ''}" data-wa-mode="auto">Auto · ${byok ? 'Personal Key' : 'Hydrogen 4'} (30m &amp; breaks)</button>
          <button type="button" class="wa-mode-btn ${mode === 'manual' ? 'is-active' : ''}" data-wa-mode="manual">Manual / Own LLM</button>
        </div>
        <div class="wa-controls-actions">
          ${!byok && lastQuotaRemaining !== null ? `<span class="muted" style="font-size:11.5px">Hydrogen: ${lastQuotaRemaining} left today</span>` : ''}
          <button type="button" class="primary-btn" id="wa-run-now-btn" ${running || !qLen ? 'disabled' : ''}>
            ${running ? 'Auditing batch…' : `Audit ${qLen} Queued Now`}
          </button>
        </div>
      </div>

      <div class="wa-section">
        <div class="wa-section-title">Queued Written Answers (${qLen}${batches.length > 1 ? ` · ${batches.length} compact batches` : ''})</div>
        <div class="wa-queue-list">${queueRows}</div>
      </div>

      <details class="wa-own-llm" ${mode === 'manual' && qLen > 0 ? 'open' : ''}>
        <summary>Admin / Own-LLM Manual Batch (Copy Prompt &amp; Paste JSON)</summary>
        <div class="wa-own-llm-body">
          <p class="muted" style="margin:0 0 8px;font-size:12px">Want to audit with your own ChatGPT / Claude / local LLM instead of Hydrogen 4? Copy the compact batch prompt below and paste back its JSON reply.</p>
          <div class="row-actions" style="gap:8px;margin-bottom:8px">
            <button type="button" class="ghost-btn" id="wa-copy-prompt-btn" ${!firstBatchPrompt ? 'disabled' : ''}>Copy Batch Prompt (${batches[0]?.length || 0} Qs)</button>
            <span class="muted" id="wa-manual-status" style="font-size:12px" role="status"></span>
          </div>
          <textarea id="wa-manual-reply" class="wa-manual-ta" rows="4" placeholder='Paste JSON reply: {"audits":[{"id":"...","checkedIndices":[0,2],"missed":[{"index":1,"reason":"..."}],"summary":"..."}]}'></textarea>
          <div class="row-actions" style="justify-content:flex-end;margin-top:8px">
            <button type="button" class="primary-btn" id="wa-apply-manual-btn" ${!qLen ? 'disabled' : ''}>Apply Own-LLM Calibration</button>
          </div>
        </div>
      </details>

      <div class="wa-section">
        <div class="wa-section-title">Recent Calibrations &amp; Failed-Check Adjustments</div>
        <div class="wa-hist-list">${histRows}</div>
      </div>
    `;

    card.querySelector('#wa-close-btn')?.addEventListener('click', closeModal);
    card.querySelectorAll('[data-wa-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.mode = btn.dataset.waMode === 'manual' ? 'manual' : 'auto';
        saveState();
        emitUpdated({ type: 'mode_changed' });
      });
    });
    card.querySelector('#wa-run-now-btn')?.addEventListener('click', async () => {
      await runBatchAudit({ trigger: 'manual', maxBatches: 4 });
      renderModalContent();
    });
    card.querySelectorAll('[data-wa-rm]').forEach((btn) => {
      btn.addEventListener('click', () => removeQueued(btn.dataset.waRm));
    });
    card.querySelector('#wa-copy-prompt-btn')?.addEventListener('click', async () => {
      const statusEl = card.querySelector('#wa-manual-status');
      try {
        await navigator.clipboard.writeText(firstBatchPrompt);
        if (statusEl) statusEl.textContent = 'Copied batch prompt — paste into your LLM and bring back its JSON.';
      } catch {
        if (statusEl) statusEl.textContent = 'Clipboard blocked — copy manually from console or allow clipboard.';
      }
    });
    card.querySelector('#wa-apply-manual-btn')?.addEventListener('click', async () => {
      const ta = card.querySelector('#wa-manual-reply');
      const statusEl = card.querySelector('#wa-manual-status');
      const res = await applyManualJsonReply(ta?.value || '', batches[0] || state.queue);
      if (!res.ok) {
        if (statusEl) statusEl.textContent = res.error || 'Invalid JSON reply.';
        return;
      }
      toast(`Applied Own-LLM calibration to ${res.summary.total} written answer${res.summary.total === 1 ? '' : 's'}!`);
      renderModalContent();
    });
  }

  // Start lightweight 60s background heartbeat once loaded
  if (typeof window !== 'undefined') {
    startScheduler();
    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        const m = document.getElementById('written-audit-modal');
        if (m && !m.hidden) closeModal();
      }
    });
  }

  return {
    enqueueAttempt,
    removeQueued,
    runBatchAudit,
    applyManualJsonReply,
    notifyBreakOrSessionEnd,
    getQuestionHistory,
    getQuestionSummary,
    isQueued,
    getQueueCount: () => state.queue.length,
    getMode: () => state.settings.mode,
    setMode: (mode) => {
      state.settings.mode = mode === 'manual' ? 'manual' : 'auto';
      saveState();
      emitUpdated({ type: 'mode_changed' });
    },
    renderPreRevealRetryCueHtml,
    renderSolutionAuditHistoryHtml,
    openModal,
    closeModal,
    syncToolbarBadges,
  };
})();
