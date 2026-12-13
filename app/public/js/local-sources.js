'use strict';

window.StudyProvenance = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  const FLAGSHIP_MODEL_RE = /\b(4\s*neon|neon\s*xhigh|gemini\s*4\s*(?:neon|pro|ultra)|gemini\s*3(?:\.\d)?\s*pro|gemini\s*2\.5\s*pro|claude[\s-]*(?:opus|4(?:\.\d)?[\s-]*opus)|gpt-5(?:\.\d)?[\s-]*pro|o3-pro|o1-pro)\b/i;
  const UNLOGGED_MODEL_RE = /unlogged|legacy|unknown|calibrated from|your own ai|shared link|shared set|quick cards|mcp/i;

  function classifyModelTier(modelName, explicitTier = '') {
    const exp = String(explicitTier || '').trim().toLowerCase();
    const resolve = (tier) => {
      if (tier === 'flagship') return { tier: 'flagship', label: 'Flagship', shortLabel: 'Flagship', isFlagship: true };
      if (tier === 'standard') return { tier: 'standard', label: 'Non-flagship', shortLabel: 'Standard', isFlagship: false };
      return { tier: 'unlogged', label: 'Unlogged / Legacy', shortLabel: 'Unlogged', isFlagship: false };
    };
    if (exp === 'flagship' || exp === 'standard' || exp === 'unlogged') return resolve(exp);
    const s = String(modelName || '').trim();
    if (!s || UNLOGGED_MODEL_RE.test(s)) return resolve('unlogged');
    if (FLAGSHIP_MODEL_RE.test(s)) return resolve('flagship');
    return resolve('standard');
  }

  function compactModelName(name) {
    return String(name || '')
      .replace(/^LLM-generated\s*\(legacy\s*[—-]\s*model unlogged\)$/i, 'Unlogged (legacy)')
      .replace(/\s*\(legacy[^)]*\)/i, '')
      .replace(/Antigravity format/i, 'Antigravity')
      .trim();
  }

  function inferLlmModel(q) {
    if (q?.provenance?.llmModel) return String(q.provenance.llmModel);
    if (q?.generatedBy) return String(q.generatedBy);
    if (q?.llmModel) return String(q.llmModel);
    if (q?.modelLabel) return String(q.modelLabel);
    const col = String(q?.collectionId || '');
    if (col === 'WF-MOCK-D') return 'Gemini (Antigravity)';
    if (/^WF-MOCK-[ABC]$/.test(col)) return 'AI Builder + Gemini (Antigravity format)';
    if (q?.origin === 'mock_exam' || q?.origin === 'synthetic_drill' || q?.synthetic) {
      return 'LLM-generated (legacy — model unlogged)';
    }
    return null;
  }

  function inferLlmModelId(q) {
    const raw = q?.provenance?.llmModelId || q?.llmModelId || q?.modelId || '';
    return String(raw || '').trim() || null;
  }

  function describe(q, bank) {
    if (!q) {
      return {
        category: 'exercise',
        label: 'Course Exercise',
        shortLabel: 'Exercise',
        badgeClass: 'prov-exercise',
        synthetic: false,
        llmModel: null,
        llmModelId: null,
        modelTier: null,
        modelTierLabel: '',
        isFlagship: null,
        createdAt: null,
        sourceDetail: '',
        tooltip: 'Course exercise',
        priorityRank: 1,
      };
    }
    const existing = q.provenance && typeof q.provenance === 'object' ? q.provenance : null;
    const origin = String(q.origin || '');
    const colObj = bank?.collections?.find((c) => c.id === q.collectionId);
    const colTitle = colObj?.title || q.collectionId || '';

    let category = existing?.category || '';
    if (!category) {
      if (origin === 'original_exam') category = 'past_exam';
      else if (origin === 'tutoring') category = 'tutoring';
      else if (origin === 'lecture') category = 'lecture';
      else if (origin === 'reading_submission') category = 'reading';
      else if (origin === 'textbook') category = 'book';
      else if (origin === 'mock_exam') category = 'ai_mock';
      else if (origin === 'synthetic_drill' || q.synthetic) category = 'ai_synthetic';
      else category = 'exercise';
    }

    const synthetic = existing ? Boolean(existing.synthetic) : (category === 'ai_mock' || category === 'ai_synthetic' || Boolean(q.synthetic));
    const llmModel = synthetic ? (existing?.llmModel || inferLlmModel(q)) : null;
    const llmModelId = synthetic ? inferLlmModelId(q) : null;
    const tierInfo = synthetic ? classifyModelTier(llmModel, existing?.modelTier || q.modelTier) : null;
    const createdAt = existing?.createdAt || q.generatedAt || q.createdAt || null;

    const map = {
      past_exam:    { label: 'Past Exam',        shortLabel: 'Past Exam',  badgeClass: 'prov-exam',     priorityRank: 0 },
      exercise:     { label: 'BI Exercise',      shortLabel: 'Exercise',   badgeClass: 'prov-exercise', priorityRank: 1 },
      tutoring:     { label: 'Tutoring Session', shortLabel: 'Tutoring',   badgeClass: 'prov-tutoring', priorityRank: 1 },
      lecture:      { label: 'Lecture Set',      shortLabel: 'Lecture',    badgeClass: 'prov-lecture',  priorityRank: 2 },
      reading:      { label: 'Reading Task',     shortLabel: 'Reading',    badgeClass: 'prov-reading',  priorityRank: 2 },
      book:         { label: 'Book Exercise',    shortLabel: 'Book',       badgeClass: 'prov-book',     priorityRank: 3 },
      ai_mock:      { label: 'AI Mock Exam',     shortLabel: 'AI Mock',    badgeClass: 'prov-ai',       priorityRank: 4 },
      ai_synthetic: { label: 'AI Synthetic',     shortLabel: 'AI Synth',   badgeClass: 'prov-ai',       priorityRank: 5 },
    };
    const meta = map[category] || map.exercise;
    const sourceDetail = existing?.sourceDetail || colTitle || meta.label;
    const tooltip = synthetic
      ? `${meta.label} · Model: ${llmModel} (${tierInfo.label})${sourceDetail ? ` · ${sourceDetail}` : ''}`
      : `Pulled from ${meta.label}${sourceDetail ? ` · ${sourceDetail}` : ''}`;

    return {
      category,
      label: synthetic ? meta.label : (existing?.label || meta.label),
      shortLabel: meta.shortLabel,
      badgeClass: meta.badgeClass,
      synthetic,
      llmModel,
      llmModelId,
      modelTier: tierInfo?.tier || null,
      modelTierLabel: tierInfo?.label || '',
      isFlagship: tierInfo ? tierInfo.isFlagship : null,
      createdAt,
      sourceDetail,
      tooltip,
      priorityRank: meta.priorityRank,
    };
  }

  function summarizeCollection(col, bankOrQuestions = null) {
    const id = String(col?.id || '');
    const kind = String(col?.kind || '');
    const existing = col?.provenance && typeof col.provenance === 'object' ? col.provenance : null;

    let category = existing?.category || '';
    if (!category) {
      if (kind === 'mock_exam' || kind === 'mock' || /^(WF-MOCK|nov19-mock|wiseflow-mock|mock-exam)/i.test(id)) {
        category = 'ai_mock';
      } else if (kind === 'drill' || /^(SYN-|OBSID-BANK|foundation-|concept-mcq|math-topic-practice)/i.test(id)) {
        category = 'ai_synthetic';
      } else if (kind === 'exam' || /^(E\d|exam-|sample-exam)/i.test(id)) {
        category = 'past_exam';
      } else if (kind === 'tutoring') {
        category = 'tutoring';
      } else if (kind === 'textbook') {
        category = 'book';
      } else if (kind === 'lecture') {
        category = 'lecture';
      } else if (kind === 'reading') {
        category = 'reading';
      } else {
        category = 'exercise';
      }
    }

    const synthetic = existing && typeof existing.synthetic === 'boolean'
      ? existing.synthetic
      : (category === 'ai_mock' || category === 'ai_synthetic');

    // Compute live underlying task breakdown if questions are provided; else read catalog-enriched provenance
    const rawQs = Array.isArray(bankOrQuestions)
      ? bankOrQuestions
      : Array.isArray(bankOrQuestions?.questions)
        ? bankOrQuestions.questions.filter((q) => String(q.collectionId || '') === id)
        : null;

    let totalTasks = 0;
    let syntheticTasks = 0;
    let officialTasks = 0;
    let taskModels = [];
    let nonFlagshipCount = 0;

    if (rawQs && rawQs.length > 0) {
      totalTasks = rawQs.length;
      const buckets = new Map();
      for (const q of rawQs) {
        const qp = describe(q, Array.isArray(bankOrQuestions) ? null : bankOrQuestions);
        if (!qp.synthetic) continue;
        syntheticTasks += 1;
        const mName = qp.llmModel || 'LLM-generated (legacy — model unlogged)';
        const mId = qp.llmModelId || '';
        const tInfo = classifyModelTier(mName, qp.modelTier);
        if (!tInfo.isFlagship) nonFlagshipCount += 1;
        const key = `${mName}::${mId}`;
        const prev = buckets.get(key) || {
          model: mName,
          modelId: mId || null,
          count: 0,
          tier: tInfo.tier,
          tierLabel: tInfo.label,
          isFlagship: tInfo.isFlagship,
        };
        prev.count += 1;
        buckets.set(key, prev);
      }
      officialTasks = Math.max(0, totalTasks - syntheticTasks);
      taskModels = [...buckets.values()].sort((a, b) => b.count - a.count || a.model.localeCompare(b.model));
    } else if (existing && Array.isArray(existing.taskModels)) {
      totalTasks = Number(existing.totalTasks || col?.questionCount || (Array.isArray(col?.questionIds) ? col.questionIds.length : 0));
      syntheticTasks = Number(existing.syntheticTasks || 0);
      officialTasks = Number(existing.officialTasks ?? Math.max(0, totalTasks - syntheticTasks));
      taskModels = existing.taskModels.map((entry) => {
        const tInfo = classifyModelTier(entry.model, entry.tier);
        return {
          model: String(entry.model || 'LLM-generated (legacy — model unlogged)'),
          modelId: entry.modelId || null,
          count: Number(entry.count || 0),
          tier: tInfo.tier,
          tierLabel: tInfo.label,
          isFlagship: tInfo.isFlagship,
        };
      });
      nonFlagshipCount = Number(
        existing.nonFlagshipCount ?? taskModels.filter((x) => !x.isFlagship).reduce((s, x) => s + x.count, 0)
      );
    } else {
      totalTasks = Number(col?.questionCount || (Array.isArray(col?.questionIds) ? col.questionIds.length : 0));
      syntheticTasks = synthetic ? totalTasks : 0;
      officialTasks = synthetic ? 0 : totalTasks;
    }

    let llmModel = existing?.llmModel || col?.generatedBy || col?.llmModel || null;
    if (synthetic && !llmModel) {
      if (taskModels.length) llmModel = taskModels[0].model;
      else if (id === 'WF-MOCK-D') llmModel = 'Gemini (Antigravity)';
      else if (/^WF-MOCK-[ABC]$/.test(id)) llmModel = 'AI Builder + Gemini (Antigravity format)';
      else llmModel = 'LLM-generated (legacy — model unlogged)';
    }
    const llmModelId = existing?.llmModelId || col?.llmModelId || col?.modelId || taskModels[0]?.modelId || null;
    const mockTier = synthetic ? classifyModelTier(llmModel, existing?.modelTier || col?.modelTier) : null;

    if (synthetic && !taskModels.length && totalTasks > 0 && llmModel) {
      taskModels = [{
        model: llmModel,
        modelId: llmModelId,
        count: totalTasks,
        tier: mockTier.tier,
        tierLabel: mockTier.label,
        isFlagship: mockTier.isFlagship,
      }];
      nonFlagshipCount = mockTier.isFlagship ? 0 : totalTasks;
    }

    const hasNonFlagship = Boolean(
      nonFlagshipCount > 0 || (synthetic && mockTier && !mockTier.isFlagship)
    );
    const createdAt = existing?.createdAt || col?.generatedAt || col?.createdAt || null;

    return {
      category,
      synthetic,
      llmModel,
      llmModelId,
      modelTier: mockTier?.tier || null,
      modelTierLabel: mockTier?.label || '',
      isFlagship: mockTier ? mockTier.isFlagship : null,
      totalTasks,
      syntheticTasks,
      officialTasks,
      taskModels,
      hasNonFlagship,
      nonFlagshipCount,
      createdAt,
    };
  }

  function describeCollection(col, courseId = '', bankOrQuestions = null) {
    const sum = summarizeCollection(col, bankOrQuestions);
    const labels = {
      past_exam:    { text: 'Official BI Past Exam', badgeClass: 'prov-exam' },
      exercise:     { text: 'BI Course Exercise',    badgeClass: 'prov-exercise' },
      tutoring:     { text: 'BI Tutoring Session',   badgeClass: 'prov-tutoring' },
      lecture:      { text: 'BI Lecture Set',        badgeClass: 'prov-lecture' },
      reading:      { text: 'BI Reading Assignment', badgeClass: 'prov-reading' },
      book:         { text: 'Textbook (BYOB)',       badgeClass: 'prov-book' },
      ai_mock:      { text: sum.llmModel ? `AI Mock · ${sum.llmModel}` : 'AI Mock Exam', badgeClass: 'prov-ai' },
      ai_synthetic: { text: sum.llmModel ? `AI Synthetic · ${sum.llmModel}` : 'AI Synthetic', badgeClass: 'prov-ai' },
    };
    const info = labels[sum.category] || labels.exercise;
    return {
      ...sum,
      badgeText: info.text,
      badgeClass: info.badgeClass,
      tooltip: sum.synthetic
        ? `Synthetically created (${sum.llmModel}) — not an official BI exam paper.`
        : `Authentic BI course material (${info.text}).`,
      courseId,
    };
  }

  function summarizeCoursePool(courseMeta, bank = null) {
    if (bank && Array.isArray(bank.questions)) {
      const a = auditCourse(bank);
      return {
        totalTasks: a.totalQuestions,
        syntheticTasks: a.totalSynthetic,
        officialTasks: Math.max(0, a.totalQuestions - a.totalSynthetic),
        taskModels: a.byModel,
        hasNonFlagship: a.nonFlagshipCount > 0,
        nonFlagshipCount: a.nonFlagshipCount,
      };
    }
    const totalTasks = Number(courseMeta?.questionCount || 0);
    const syntheticTasks = Number(courseMeta?.aiSyntheticCount || 0);
    const officialTasks = Math.max(0, totalTasks - syntheticTasks);
    const rawModels = Array.isArray(courseMeta?.syntheticModels) ? courseMeta.syntheticModels : [];
    const taskModels = rawModels.map((entry) => {
      const tInfo = classifyModelTier(entry.model, entry.tier);
      return {
        model: String(entry.model || 'LLM-generated (legacy — model unlogged)'),
        modelId: entry.modelId || null,
        count: Number(entry.count || 0),
        tier: tInfo.tier,
        tierLabel: tInfo.label,
        isFlagship: tInfo.isFlagship,
      };
    });
    const nonFlagshipCount = Number(
      courseMeta?.nonFlagshipSyntheticCount ?? taskModels.filter((x) => !x.isFlagship).reduce((s, x) => s + x.count, 0)
    );
    return {
      totalTasks,
      syntheticTasks,
      officialTasks,
      taskModels,
      hasNonFlagship: nonFlagshipCount > 0,
      nonFlagshipCount,
    };
  }

  function auditCourse(bank) {
    const qs = Array.isArray(bank?.questions) ? bank.questions.filter((q) => q.available !== false) : [];
    const buckets = new Map();
    const nonFlagshipIds = [];
    let totalSynthetic = 0;
    let flagshipCount = 0;
    let nonFlagshipCount = 0;
    let unloggedCount = 0;
    for (const q of qs) {
      const p = describe(q, bank);
      if (!p.synthetic) continue;
      totalSynthetic += 1;
      const mName = p.llmModel || 'LLM-generated (legacy — model unlogged)';
      const mId = p.llmModelId || '';
      const tInfo = classifyModelTier(mName, p.modelTier);
      if (tInfo.isFlagship) {
        flagshipCount += 1;
      } else {
        nonFlagshipCount += 1;
        nonFlagshipIds.push(q.id);
        if (tInfo.tier === 'unlogged') unloggedCount += 1;
      }
      const key = `${mName}::${mId}`;
      const prev = buckets.get(key) || {
        model: mName,
        modelId: mId || null,
        count: 0,
        tier: tInfo.tier,
        tierLabel: tInfo.label,
        isFlagship: tInfo.isFlagship,
      };
      prev.count += 1;
      buckets.set(key, prev);
    }
    return {
      courseId: bank?.courseId || '',
      totalQuestions: qs.length,
      totalSynthetic,
      flagshipCount,
      nonFlagshipCount,
      unloggedCount,
      byModel: [...buckets.values()].sort((a, b) => b.count - a.count || a.model.localeCompare(b.model)),
      nonFlagshipIds,
    };
  }

  // -------------------------------------------------------------------------
  // Viewport-clamped Top-Layer Liquid Glass Hover Card for Model Provenance
  // -------------------------------------------------------------------------
  let hoverCardEl = null;
  let activeTrigger = null;
  let hideTimer = null;
  let listenersBound = false;

  function ensureHoverCard() {
    if (hoverCardEl && hoverCardEl.isConnected) return hoverCardEl;
    let el = document.getElementById('prov-hover-card');
    if (!el) {
      el = document.createElement('div');
      el.id = 'prov-hover-card';
      el.className = 'prov-hover-card';
      el.setAttribute('popover', 'manual');
      el.setAttribute('role', 'tooltip');
      el.hidden = true;
      document.body.appendChild(el);
    }
    hoverCardEl = el;
    return el;
  }

  function tierPillHtml(tier, label) {
    const cls = tier === 'flagship'
      ? 'prov-tier-flagship'
      : tier === 'standard'
        ? 'prov-tier-standard'
        : 'prov-tier-unlogged';
    const text = label || (tier === 'flagship' ? 'Flagship' : tier === 'standard' ? 'Non-flagship' : 'Unlogged');
    return `<span class="prov-tier-chip ${cls}">${esc(text)}</span>`;
  }

  function formatShortDate(iso) {
    if (!iso) return '';
    const ms = Date.parse(String(iso));
    if (!Number.isFinite(ms)) return '';
    try {
      return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ms));
    } catch {
      return String(iso).slice(0, 10);
    }
  }

  function renderHoverCardMarkup(data) {
    if (!data || typeof data !== 'object') return '';
    const kind = data.k || 'task';
    const head = data.head || (kind === 'mock' ? 'AI Mock Provenance' : kind === 'pool' ? 'Mock Draw Pool' : 'Synthetic Task');
    const models = Array.isArray(data.models) ? data.models : [];
    const total = Number(data.total || 0);
    const synth = Number(data.synth || 0);
    const official = Number(data.official || 0);
    const nonFlagship = Number(data.nonFlagship || 0);
    const dateStr = formatShortDate(data.at);

    const headTier = data.tier
      ? tierPillHtml(data.tier, data.tierLabel)
      : (synth > 0
          ? tierPillHtml(nonFlagship > 0 ? 'standard' : 'flagship', nonFlagship > 0 ? `${nonFlagship} non-flagship` : 'All flagship')
          : '');

    let primaryRowHtml = '';
    if (data.model) {
      primaryRowHtml = `
        <div class="prov-hc-section">
          <div class="prov-hc-label">${kind === 'mock' ? 'Mock created with' : 'Generated by'}</div>
          <div class="prov-hc-model-main">
            <strong>${esc(data.model)}</strong>
            ${data.modelId && String(data.modelId).toLowerCase() !== String(data.model).toLowerCase()
              ? `<code class="prov-hc-code">${esc(data.modelId)}</code>` : ''}
          </div>
        </div>`;
    }

    let breakdownHtml = '';
    if (kind === 'mock' || kind === 'pool') {
      const mixBits = [];
      if (official > 0) mixBits.push(`${official} official`);
      if (synth > 0) mixBits.push(`${synth} synthetic`);
      const mixLine = total > 0
        ? (mixBits.length ? `${mixBits.join(' · ')} (${total} total)` : `${total} tasks`)
        : '';
      const rowsHtml = models.length
        ? `<ul class="prov-hc-list">${models.slice(0, 6).map((item) => {
            const tInfo = classifyModelTier(item.m, item.t);
            return `<li>
              <span class="prov-hc-count">${Number(item.n || 0)}×</span>
              <span class="prov-hc-mname">${esc(item.m)}</span>
              ${tierPillHtml(tInfo.tier, tInfo.shortLabel)}
            </li>`;
          }).join('')}${models.length > 6 ? `<li class="muted">+${models.length - 6} more models</li>` : ''}</ul>`
        : (synth === 0 && total > 0 ? '<div class="prov-hc-note">No synthetic tasks inside this paper.</div>' : '');

      breakdownHtml = `
        <div class="prov-hc-section">
          <div class="prov-hc-label-row">
            <span class="prov-hc-label">${kind === 'pool' ? 'Course question pool' : 'Underlying tasks'}</span>
            ${mixLine ? `<span class="prov-hc-mix">${esc(mixLine)}</span>` : ''}
          </div>
          ${rowsHtml}
        </div>`;
    } else if (data.source) {
      breakdownHtml = `<div class="prov-hc-source"><span>Source:</span> ${esc(data.source)}${dateStr ? ` · ${esc(dateStr)}` : ''}</div>`;
    }

    let footNote = '';
    if (synth > 0 || kind === 'task') {
      if (nonFlagship > 0 || (data.tier && data.tier !== 'flagship')) {
        footNote = `<div class="prov-hc-foot is-warn">${data.tier === 'unlogged'
          ? 'Model unlogged (legacy) — tracked for future flagship upgrade.'
          : 'Non-flagship synthetic — tracked for future flagship review.'}</div>`;
      } else {
        footNote = `<div class="prov-hc-foot is-good">Flagship model verified${dateStr ? ` · ${esc(dateStr)}` : ''}.</div>`;
      }
    }

    return `
      <div class="prov-hc-head">
        <span class="prov-hc-eyebrow">${esc(head)}</span>
        ${headTier}
      </div>
      ${primaryRowHtml}
      ${breakdownHtml}
      ${footNote}`;
  }

  function hideHoverCard() {
    clearTimeout(hideTimer);
    activeTrigger = null;
    if (!hoverCardEl) return;
    if (typeof hoverCardEl.hidePopover === 'function') {
      try {
        if (hoverCardEl.matches(':popover-open')) hoverCardEl.hidePopover();
      } catch {}
    }
    hoverCardEl.hidden = true;
  }

  function showHoverCard(trigger) {
    clearTimeout(hideTimer);
    const raw = trigger?.getAttribute?.('data-prov-tip');
    if (!raw) return;
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch { return; }
    const card = ensureHoverCard();
    card.innerHTML = renderHoverCardMarkup(parsed);
    card.hidden = false;
    card.style.left = '-9999px';
    card.style.top = '-9999px';
    if (typeof card.showPopover === 'function') {
      try {
        if (card.matches(':popover-open')) card.hidePopover();
        card.showPopover();
      } catch {}
    }
    const tr = trigger.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;
    const pad = 12;
    let left = tr.left;
    if (left + cr.width > vw - pad) left = vw - cr.width - pad;
    if (left < pad) left = pad;
    let top = tr.bottom + 8;
    if (top + cr.height > vh - pad && tr.top - cr.height - 8 >= pad) {
      top = tr.top - cr.height - 8;
    }
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
    activeTrigger = trigger;
  }

  function bindHoverDelegation() {
    if (listenersBound || typeof document === 'undefined') return;
    listenersBound = true;
    document.addEventListener('pointerover', (ev) => {
      const target = ev.target?.closest?.('[data-prov-tip]');
      if (!target) return;
      if (target !== activeTrigger) showHoverCard(target);
    });
    document.addEventListener('pointerout', (ev) => {
      if (!activeTrigger) return;
      const leftHost = ev.target?.closest?.('[data-prov-tip]');
      if (!leftHost || leftHost !== activeTrigger) return;
      const toHost = ev.relatedTarget?.closest?.('[data-prov-tip]');
      if (toHost === activeTrigger) return;
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hideHoverCard, 75);
    });
    document.addEventListener('focusin', (ev) => {
      const target = ev.target?.closest?.('[data-prov-tip]');
      if (target) showHoverCard(target);
    });
    document.addEventListener('focusout', (ev) => {
      if (!activeTrigger) return;
      const target = ev.target?.closest?.('[data-prov-tip]');
      if (target === activeTrigger) hideHoverCard();
    });
    document.addEventListener('scroll', () => {
      if (activeTrigger) hideHoverCard();
    }, { capture: true, passive: true });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && activeTrigger) hideHoverCard();
    });
    document.addEventListener('click', () => {
      if (activeTrigger) hideHoverCard();
    }, true);
  }
  bindHoverDelegation();

  function encodeTipPayload(payload) {
    try {
      return esc(JSON.stringify(payload));
    } catch {
      return '';
    }
  }

  function hoverBadgeHtml({ badgeText, badgeClass = '', extraClass = '', payload = null, ariaLabel = '' }) {
    const classes = ['prov-badge', badgeClass, extraClass, payload ? 'prov-has-tip' : ''].filter(Boolean).join(' ');
    if (!payload) {
      return `<span class="${classes}">${esc(badgeText)}</span>`;
    }
    const encoded = encodeTipPayload(payload);
    const labelAttr = ariaLabel ? ` aria-label="${esc(ariaLabel)}"` : '';
    return `<span class="${classes}" data-prov-tip="${encoded}" tabindex="0"${labelAttr}>${esc(badgeText)}</span>`;
  }

  function buildCollectionTipPayload(summary, heading = 'AI Mock Provenance') {
    if (!summary) return null;
    if (!summary.synthetic && !(summary.syntheticTasks > 0)) return null;
    return {
      k: 'mock',
      head: heading,
      model: summary.llmModel || (summary.synthetic ? 'LLM-generated (legacy — model unlogged)' : ''),
      modelId: summary.llmModelId || undefined,
      tier: summary.modelTier || undefined,
      tierLabel: summary.modelTierLabel || undefined,
      total: summary.totalTasks,
      synth: summary.syntheticTasks,
      official: summary.officialTasks,
      models: (summary.taskModels || []).map((x) => ({
        m: x.model,
        id: x.modelId || undefined,
        n: x.count,
        t: x.tier,
      })),
      nonFlagship: summary.nonFlagshipCount,
      at: summary.createdAt || undefined,
    };
  }

  function buildPoolTipPayload(poolSummary, heading = 'Randomized Mock Pool') {
    if (!poolSummary) return null;
    return {
      k: 'pool',
      head: heading,
      total: poolSummary.totalTasks,
      synth: poolSummary.syntheticTasks,
      official: poolSummary.officialTasks,
      models: (poolSummary.taskModels || []).map((x) => ({
        m: x.model,
        id: x.modelId || undefined,
        n: x.count,
        t: x.tier,
      })),
      nonFlagship: poolSummary.nonFlagshipCount,
    };
  }

  function buildQuestionTipPayload(p) {
    if (!p || !p.synthetic) return null;
    return {
      k: 'task',
      head: p.label || 'AI Synthetic Task',
      model: p.llmModel || 'LLM-generated (legacy — model unlogged)',
      modelId: p.llmModelId || undefined,
      tier: p.modelTier || 'unlogged',
      tierLabel: p.modelTierLabel || 'Unlogged / Legacy',
      nonFlagship: p.isFlagship ? 0 : 1,
      source: p.sourceDetail || undefined,
      at: p.createdAt || undefined,
    };
  }

  function badgeHtml(q, bank, opts = {}) {
    const p = describe(q, bank);
    const compactModel = p.llmModel ? compactModelName(p.llmModel) : '';
    const text = opts.showModel && p.synthetic && compactModel
      ? `${p.shortLabel} · ${compactModel}`
      : (opts.short ? p.shortLabel : p.label);
    if (p.synthetic) {
      return hoverBadgeHtml({
        badgeText: text,
        badgeClass: p.badgeClass,
        extraClass: opts.extraClass || '',
        payload: buildQuestionTipPayload(p),
        ariaLabel: p.tooltip,
      });
    }
    const cls = ['prov-badge', p.badgeClass, opts.extraClass || ''].filter(Boolean).join(' ');
    return `<span class="${cls}" title="${esc(p.tooltip)}">${esc(text)}</span>`;
  }

  const BUILTIN_SHEET_PROVENANCE = {
    'math2-1182': {
      llmModel: 'Gemini 4 Neon XHigh',
      llmModelId: 'gemini-4-neon-xhigh',
      modelTier: 'flagship',
      createdAt: '2026-12-07',
      school: 'BI Oslo',
      language: 'en',
      sources: [
        'Prof. Eivind Eriksen’s official dr-eriksen.no/teaching/EBA1180/ syllabus (Lectures 25–48)',
        'Textbook [EMEA]: Sydsæter, Hammond, Strøm & Carvajal (6th ed., §§10–18)',
        'Official 2016–2026 EBA11806 / MET1180 5-hour final exams, solutions & grading stats',
        'Official EBA11806 Page 2 Formula Sheet & grading scale',
      ],
    },
    'stats-2904': {
      llmModel: 'Gemini 4 Neon XHigh',
      llmModelId: 'gemini-4-neon-xhigh',
      modelTier: 'flagship',
      createdAt: '2026-12-07',
      school: 'BI Oslo',
      language: 'en',
      sources: [
        'BI Oslo EBA 2904 (Statistics with Programming) Spring 2027 syllabus',
        'Core Text: Moore, McCabe & Craig — Introduction to the Practice of Statistics (10th ed.)',
        'Python scipy.stats, pandas & statsmodels applied exam workflows',
      ],
    },
    'db-3420': {
      llmModel: 'Gemini 4 Neon XHigh',
      llmModelId: 'gemini-4-neon-xhigh',
      modelTier: 'flagship',
      createdAt: '2026-12-07',
      school: 'BI Oslo',
      language: 'en',
      sources: [
        'BI Oslo EBA 3420 (Databases) Spring 2027 syllabus',
        'Core Texts: Elmasri & Navathe (Fundamentals of Database Systems, 7th ed.) + Domdouzis & Lake',
        'Relational algebra, 1NF–BCNF normalization, SQL & indexing exam patterns',
      ],
    },
    'ethics-3520': {
      llmModel: 'Gemini 4 Neon XHigh',
      llmModelId: 'gemini-4-neon-xhigh',
      modelTier: 'flagship',
      createdAt: '2026-12-07',
      school: 'BI Oslo',
      language: 'en',
      sources: [
        'BI Oslo EBA 3520 (AI and Data Ethics) official Talis reading list',
        'Primary readings: Thomson, Winner, Flanagan & Howe, Barocas & Selbst',
        'EU AI Act, GDPR accountability & algorithmic fairness frameworks',
      ],
    },
    'econ-2522': {
      llmModel: 'Study-OS Curated (Flagship AI)',
      llmModelId: null,
      modelTier: 'flagship',
      createdAt: '2026-11-16',
      school: 'BI Oslo',
      language: 'en',
      sources: [
        'BI Canvas 2522 (EXC 3420) Lectures 1–19 — Thomas Størdal Gundersen',
        'CORE Econ — The Economy 2.0 (Microeconomics & Macroeconomics)',
        '2024–2026 EXC 3420 / SØK 9420 past exams, rubrics & worked examples',
      ],
    },
    'acct-2527': {
      llmModel: 'Study-OS Curated (Flagship AI)',
      llmModelId: null,
      modelTier: 'flagship',
      createdAt: '2026-11-16',
      school: 'BI Oslo',
      language: 'en',
      sources: [
        'BI Canvas 2527 (EXC 3430) lectures, seminar tasks & bookkeeping solutions',
        'Atrill & McLaney accounting reconciliations & IAS/IFRS templates',
        'WISEflow exam worksheets, cash-flow & NPV/IRR drills',
      ],
    },
    'math-2588': {
      llmModel: 'Study-OS Curated (Flagship AI)',
      llmModelId: null,
      modelTier: 'flagship',
      createdAt: '2026-11-04',
      school: 'BI Oslo',
      language: 'en',
      sources: [
        'BI Canvas 2588 (EBA 1181) Lectures 1–24 & dr-eriksen.no 51 canonical syllabus topics',
        'Textbook [EMEA]: Sydsæter, Hammond, Strøm & Carvajal (6th ed.)',
        '2022–2026 Autumn EBA11805 3-hour midterm exams & solutions',
      ],
    },
    'ob-2537': {
      llmModel: 'Gemini 4 Neon XHigh',
      llmModelId: 'gemini-4-neon-xhigh',
      modelTier: 'flagship',
      createdAt: '2026-11-16',
      updatedAt: '2026-12-09',
      school: 'BI Oslo',
      language: 'en',
      sources: [
        'BI Canvas 2537 (EXC 3460) Autumn 2026 Lessons 1–14 slides, Syllabus, Class Calendar & all 13 async activities',
        'Compulsory Textbook: Robbins & Judge — Organizational Behavior (19th Global Edition, Ch. 1–18 & all 18 Myth or Science? boxes)',
        'Suggested Books: Pendleton, Furnham & Cowell — Leadership: No More Heroes (3e) & Buchanan & Badham — Power, Politics, and Organizational Change (3e)',
        'Official BI Sample Exam (S1–S20), Lesson 8 & Tech Official Sets, & Nov 19 WISEflow Mock (25 MCQs)',
      ],
    },
    'prog-3021': {
      llmModel: 'Study-OS Curated (Flagship AI)',
      llmModelId: null,
      modelTier: 'flagship',
      createdAt: '2026-11-16',
      school: 'BI Oslo',
      language: 'en',
      sources: [
        'BI EBA 3400 course notebooks, lab files & Python lecture materials',
        'Python, pandas, matplotlib & API/HTML extraction exam patterns',
      ],
    },
  };

  function stripMdInline(s) {
    return String(s || '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`>#]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractMarkdownContextLines(markdown) {
    const out = [];
    const lines = String(markdown || '').split('\n').slice(0, 20);
    for (const raw of lines) {
      const line = stripMdInline(raw);
      if (!line || line.length < 18) continue;
      if (/^(?:Coverage|Grounded(?:\s+directly)?\s+in|Core\s+Texts?|Sources?|Format|Inspected)\s*:/i.test(line)) {
        const cleaned = line.replace(/^(?:Coverage|Format)\s*:\s*/i, '').trim();
        if (cleaned && !/100%\s+original\s+Study-OS/i.test(cleaned)) {
          out.push(cleaned.slice(0, 220));
        }
      } else if (/Grounded directly in|Core Texts?:|Canvas course|dr-eriksen\.no|Talis reading list/i.test(line)) {
        out.push(line.slice(0, 220));
      }
      if (out.length >= 3) break;
    }
    return out;
  }

  function formatSheetDate(raw, nowMs = Date.now()) {
    if (raw == null || raw === '') return { label: '', relative: '', ms: 0 };
    let ms = 0;
    let dateOnly = false;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      ms = raw < 1e12 ? raw * 1000 : raw;
    } else {
      const str = String(raw).trim();
      dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(str);
      ms = Date.parse(dateOnly ? `${str}T12:00:00Z` : str);
    }
    if (!Number.isFinite(ms) || ms <= 0) return { label: String(raw), relative: '', ms: 0 };
    const dt = new Date(ms);
    let label = '';
    try {
      label = dateOnly
        ? dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
        : dt.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch {
      label = dt.toISOString().slice(0, 10);
    }
    const diffMs = Math.max(0, nowMs - ms);
    const diffMin = Math.floor(diffMs / 60_000);
    let relative = '';
    if (diffMin < 2) relative = 'just now';
    else if (diffMin < 60) relative = `${diffMin}m ago`;
    else if (diffMin < 1440) relative = `${Math.floor(diffMin / 60)}h ago`;
    else if (diffMin < 1440 * 45) relative = `${Math.floor(diffMin / 1440)}d ago`;
    return { label, relative, ms };
  }

  function describeReferenceSheet(meta = {}, opts = {}) {
    const kind = opts.kind || (meta.status === 'private' ? 'private' : (meta.courseKey ? 'community' : 'builtin'));
    const markdown = String(opts.markdown ?? meta.markdown ?? '');
    const toc = Array.isArray(opts.toc) ? opts.toc : [];
    const nowMs = Number(opts.nowMs) || Date.now();
    const courseId = String(meta.courseId || opts.courseMeta?.courseId || '').trim();
    const fileStr = String(meta.file || '').trim();
    const lookupKey = courseId
      || (/eba3400/i.test(fileStr) ? 'prog-3021' : '')
      || (/eba1182/i.test(fileStr) ? 'math2-1182' : '')
      || (/eba2904/i.test(fileStr) ? 'stats-2904' : '')
      || (/eba3420/i.test(fileStr) ? 'db-3420' : '')
      || (/eba3520/i.test(fileStr) ? 'ethics-3520' : '');
    const curated = kind === 'builtin' ? (BUILTIN_SHEET_PROVENANCE[lookupKey] || null) : null;
    const explicitProv = meta.provenance && typeof meta.provenance === 'object' ? meta.provenance : null;

    let llmModel = explicitProv?.llmModel || meta.llmModel || meta.modelLabel || curated?.llmModel || '';
    if (!llmModel) {
      if (kind === 'community') llmModel = meta.status === 'verified' ? 'Study-OS Verified' : 'Gemini 4 Hydrogen';
      else if (kind === 'private') llmModel = 'Gemini 4 Hydrogen';
      else llmModel = 'Study-OS Curated';
    }
    const llmModelId = explicitProv?.llmModelId || meta.llmModelId || curated?.llmModelId
      || (/gemini\s*4\s*neon/i.test(llmModel) ? 'gemini-4-neon-xhigh'
        : /gemini\s*4\s*hydrogen/i.test(llmModel) ? 'gemini-4-hydrogen'
        : null);

    let tierBadge = '';
    let tierClass = 'is-unlogged';
    if (kind === 'private') {
      tierBadge = 'Private · Local';
      tierClass = 'is-good';
    } else if (kind === 'community' && meta.status === 'verified') {
      tierBadge = 'Verified';
      tierClass = 'is-good';
    } else {
      const ti = classifyModelTier(llmModel, explicitProv?.modelTier || curated?.modelTier || '');
      tierBadge = ti.label;
      tierClass = ti.isFlagship ? 'is-good' : (ti.tier === 'standard' ? 'is-warn' : 'is-unlogged');
    }

    const createdInfo = formatSheetDate(explicitProv?.createdAt || meta.createdAt || curated?.createdAt || meta.updatedAt || '', nowMs);
    const updatedInfo = formatSheetDate(explicitProv?.updatedAt || meta.updatedAt || meta.createdAt || curated?.createdAt || '', nowMs);
    const showSeparateUpdated = Boolean(
      updatedInfo.label && createdInfo.label
      && updatedInfo.label !== createdInfo.label
      && Math.abs(updatedInfo.ms - createdInfo.ms) > 120_000
    );

    const sources = [];
    const pushSource = (txt) => {
      const clean = String(txt || '').trim();
      if (!clean) return;
      if (sources.some((s) => s.toLowerCase() === clean.toLowerCase())) return;
      sources.push(clean);
    };
    const explicitSources = explicitProv?.sources || meta.sources || curated?.sources || [];
    for (const s of explicitSources) pushSource(s);
    if (meta.sourceSummary) pushSource(meta.sourceSummary);
    if (meta.sourceAttestation && !/^i confirm/i.test(String(meta.sourceAttestation))) {
      pushSource(meta.sourceAttestation);
    }
    if (kind === 'community') {
      for (const line of extractMarkdownContextLines(markdown)) pushSource(line);
      if (meta.status === 'verified') pushSource('Official university syllabus verified by Study-OS');
      if (Array.isArray(meta.topics) && meta.topics.length) {
        pushSource(`Synced Canvas modules & course index (${meta.topics.length} topic${meta.topics.length === 1 ? '' : 's'})`);
      }
    } else if (kind === 'private') {
      if (Array.isArray(meta.topics) && meta.topics.length) {
        pushSource(`Course topics (${meta.topics.length} topic${meta.topics.length === 1 ? '' : 's'})`);
      }
      for (const line of extractMarkdownContextLines(markdown)) pushSource(line);
      pushSource('Stored privately in this browser only (never shared)');
    } else if (!sources.length) {
      for (const line of extractMarkdownContextLines(markdown)) pushSource(line);
      if (meta.semester) pushSource(`Study-OS ${meta.semester} reference library`);
    }

    const topics = Array.isArray(meta.topics) ? meta.topics.filter(Boolean).map((t) => String(t).trim()) : [];
    const words = markdown ? markdown.replace(/```[\s\S]*?```/g, ' code ').trim().split(/\s+/).filter(Boolean).length : 0;
    const readMin = words > 0 ? Math.max(1, Math.round(words / 200)) : 0;
    const sectionCount = toc.filter((h) => Number(h?.level) <= 2).length || Number(meta.headingCount || 0) || toc.length;
    const school = String(meta.school || curated?.school || '').trim();
    const language = String(meta.language || curated?.language || '').trim().toUpperCase();
    const requestCount = Number(meta.requestCount || 0);
    const shortModel = compactModelName(llmModel)
      .replace(/^Study-OS Curated \(Flagship AI\)$/i, 'Curated · Flagship AI');

    return {
      kind,
      code: String(meta.code || meta.courseKey || '').trim(),
      title: String(meta.title || 'Reference Sheet').trim(),
      llmModel,
      shortModel,
      llmModelId,
      tierBadge,
      tierClass,
      createdLabel: createdInfo.label,
      createdRelative: createdInfo.relative,
      updatedLabel: updatedInfo.label,
      updatedRelative: updatedInfo.relative,
      showSeparateUpdated,
      sources,
      topics,
      school,
      language,
      sectionCount,
      words,
      readMin,
      requestCount,
      semester: String(meta.semester || '').trim(),
    };
  }

  function renderSheetDetailsPopoverHtml(info) {
    if (!info) return '';
    const dateRows = [];
    if (info.createdLabel) {
      dateRows.push(`
        <div class="ref-details-kv">
          <span class="ref-details-k">${info.showSeparateUpdated ? 'Created' : 'Created / Updated'}</span>
          <span class="ref-details-v">${esc(info.createdLabel)}${!info.showSeparateUpdated && info.createdRelative ? ` <small class="muted">(${esc(info.createdRelative)})</small>` : ''}</span>
        </div>
      `);
    }
    if (info.showSeparateUpdated) {
      dateRows.push(`
        <div class="ref-details-kv">
          <span class="ref-details-k">Last updated</span>
          <span class="ref-details-v">${esc(info.updatedLabel)}${info.updatedRelative ? ` <small class="muted">(${esc(info.updatedRelative)})</small>` : ''}</span>
        </div>
      `);
    }

    const sourcesHtml = info.sources.length
      ? `<ul class="ref-details-sources">${info.sources.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`
      : '<p class="muted" style="margin:4px 0 0;font-size:12px">Curated Study-OS reference sheet.</p>';

    let topicsHtml = '';
    if (info.topics.length) {
      const preview = info.topics.slice(0, 8);
      const extra = info.topics.slice(8);
      topicsHtml = `
        <div class="ref-details-section">
          <div class="ref-details-k">Context topics (${info.topics.length})</div>
          <div class="ref-details-topics">
            ${preview.map((t) => `<span class="ref-details-topic-chip">${esc(t)}</span>`).join('')}
          </div>
          ${extra.length ? `<details class="ref-details-more-topics"><summary>+${extra.length} more topic${extra.length === 1 ? '' : 's'}</summary><div class="ref-details-topics" style="margin-top:6px">${extra.map((t) => `<span class="ref-details-topic-chip">${esc(t)}</span>`).join('')}</div></details>` : ''}
        </div>
      `;
    }

    const metaBits = [
      info.school,
      info.semester,
      info.language === 'NB' ? 'Norsk' : (info.language === 'EN' ? 'English' : info.language),
      info.sectionCount ? `${info.sectionCount} section${info.sectionCount === 1 ? '' : 's'}` : '',
      info.words ? `${info.words.toLocaleString('en-US')} words · ~${info.readMin}m read` : '',
      info.kind === 'community' && info.requestCount > 0 ? `${info.requestCount} student${info.requestCount === 1 ? '' : 's'}` : '',
    ].filter(Boolean);

    return `
      <div class="ref-details-head">
        <span class="ref-details-eyebrow">Sheet Details &amp; Provenance</span>
        <span class="prov-hc-tier ${info.tierClass}">${esc(info.tierBadge)}</span>
      </div>
      <div class="ref-details-model">
        <span class="ref-details-k">Generated / authored by</span>
        <div class="ref-details-model-val">
          <strong>${esc(info.llmModel)}</strong>
          ${info.llmModelId ? `<code>${esc(info.llmModelId)}</code>` : ''}
        </div>
      </div>
      ${dateRows.length ? `<div class="ref-details-dates">${dateRows.join('')}</div>` : ''}
      <div class="ref-details-section">
        <div class="ref-details-k">Context &amp; grounding sources</div>
        ${sourcesHtml}
      </div>
      ${topicsHtml}
      ${metaBits.length ? `<div class="ref-details-foot">${esc(metaBits.join(' · '))}</div>` : ''}
    `;
  }

  return {
    classifyModelTier,
    compactModelName,
    describe,
    describeCollection,
    summarizeCollection,
    summarizeCoursePool,
    auditCourse,
    buildCollectionTipPayload,
    buildPoolTipPayload,
    buildQuestionTipPayload,
    hoverBadgeHtml,
    badgeHtml,
    describeReferenceSheet,
    renderSheetDetailsPopoverHtml,
  };
})();

window.StudyLocalSources = (() => {
  const DB_NAME = 'study-os-local-sources-v1';
  const STORE_NAME = 'files';
  const MAX_BYTES = 260 * 1024 * 1024;
  const metaMap = new Map();
  let initialized = false;
  let initPromise = null;

  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('This browser does not support private local storage (IndexedDB).'));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Could not open local PDF storage.'));
      req.onblocked = () => reject(new Error('Local PDF storage is busy in another tab.'));
    });
  }

  function makeKey(courseId, sourceId) {
    return `${String(courseId || 'global').trim()}:${String(sourceId || 'file').trim()}`;
  }

  function normName(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/^\d+--/, '')
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  async function init() {
    if (initialized) return;
    if (initPromise) return initPromise;
    initPromise = (async () => {
      try {
        const db = await openDb();
        try {
          await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const cursorReq = store.openCursor();
            cursorReq.onsuccess = () => {
              const cur = cursorReq.result;
              if (!cur) return;
              const rec = cur.value;
              metaMap.set(rec.key, {
                key: rec.key,
                courseId: rec.courseId,
                sourceId: rec.sourceId,
                kind: rec.kind || 'canvas',
                title: rec.title || rec.filename,
                filename: rec.filename || rec.title,
                size: rec.size || 0,
                mime: rec.mime || 'application/pdf',
                addedAt: rec.addedAt || '',
              });
              cur.continue();
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          });
        } finally {
          db.close();
        }
      } catch {
        // Private browsing or blocked IndexedDB: gracefully keep empty map
      } finally {
        initialized = true;
      }
    })();
    return initPromise;
  }

  async function save(courseId, sourceId, file, meta = {}) {
    if (!file) throw new Error('Choose a PDF file first.');
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    if (!isPdf) throw new Error('Please drop a PDF file (.pdf).');
    if (file.size > MAX_BYTES) throw new Error('PDF exceeds 260 MB browser storage limit.');

    const bytes = await file.arrayBuffer();
    const key = makeKey(courseId, sourceId || `file-${normName(file.name) || Date.now()}`);
    const record = {
      key,
      courseId: String(courseId || 'global'),
      sourceId: String(sourceId || ''),
      kind: meta.kind || 'canvas',
      title: meta.title || file.name,
      filename: file.name,
      size: file.size,
      mime: 'application/pdf',
      addedAt: new Date().toISOString(),
      bytes,
    };

    const db = await openDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || new Error('Could not save PDF locally.'));
      });
    } finally {
      db.close();
    }

    const summary = {
      key: record.key,
      courseId: record.courseId,
      sourceId: record.sourceId,
      kind: record.kind,
      title: record.title,
      filename: record.filename,
      size: record.size,
      mime: record.mime,
      addedAt: record.addedAt,
    };
    metaMap.set(key, summary);
    window.StudyPdf?.clearCache?.(`local:${key}`);
    try { window.dispatchEvent(new CustomEvent('study-local-sources-changed', { detail: summary })); } catch {}
    return summary;
  }

  async function saveBatch(courseId, fileList, bankSources = {}) {
    const files = Array.from(fileList || []);
    const saved = [];
    const errors = [];
    const sourceEntries = Object.entries(bankSources || {});

    for (const file of files) {
      try {
        const fnNorm = normName(file.name);
        let matchedId = '';
        let matchedMeta = { kind: 'canvas', title: file.name };

        // Match textbook heuristically (e.g., Atrill & McLaney)
        if (/atrill|mclaney|textbook|non.?specialists/i.test(file.name)) {
          const bookEntry = sourceEntries.find(([, v]) => v?.kind === 'book');
          if (bookEntry) {
            matchedId = bookEntry[0];
            matchedMeta = { kind: 'book', title: bookEntry[1].title || file.name };
          }
        }

        // Exact Canvas file ID prefix (e.g. 172114--...) or normalized filename/title match
        if (!matchedId) {
          const idPrefix = String(file.name || '').match(/^(\d{4,9})--/)?.[1];
          for (const [sid, src] of sourceEntries) {
            if (idPrefix && (sid === idPrefix || String(src.canvasFileId || '') === idPrefix)) {
              matchedId = sid;
              matchedMeta = { kind: src.kind || 'canvas', title: src.title || file.name };
              break;
            }
            const sFile = normName(src.filename || '');
            const sTitle = normName(src.title || '');
            if (fnNorm && ((sFile && (fnNorm === sFile || fnNorm.includes(sFile) || sFile.includes(fnNorm))) ||
                (sTitle && sTitle.length >= 6 && (fnNorm.includes(sTitle) || sTitle.includes(fnNorm))))) {
              matchedId = sid;
              matchedMeta = { kind: src.kind || 'canvas', title: src.title || file.name };
              break;
            }
          }
        }

        const rec = await save(courseId, matchedId || `custom-${fnNorm || Date.now()}`, file, matchedMeta);
        saved.push(rec);
      } catch (err) {
        errors.push(`${file.name}: ${err.message || 'Could not save'}`);
      }
    }
    return { saved, errors };
  }

  async function getBytes(key) {
    const db = await openDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        tx.oncomplete = () => {
          if (!req.result?.bytes) reject(new Error('Local PDF not found in browser storage.'));
          else resolve(req.result.bytes);
        };
        tx.onerror = () => reject(tx.error || new Error('Could not read local PDF.'));
      });
    } finally {
      db.close();
    }
  }

  async function remove(key) {
    const db = await openDb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
    metaMap.delete(key);
    window.StudyPdf?.clearCache?.(`local:${key}`);
    try { window.dispatchEvent(new CustomEvent('study-local-sources-changed', { detail: { removed: key } })); } catch {}
  }

  function list(courseId = '') {
    const all = Array.from(metaMap.values());
    const filtered = courseId ? all.filter((item) => item.courseId === courseId) : all;
    return filtered.sort((a, b) => String(b.addedAt || '').localeCompare(String(a.addedAt || '')));
  }

  function match(courseId, sourceRef) {
    if (!sourceRef) return null;
    if (sourceRef.sourceId) {
      const exact = metaMap.get(makeKey(courseId, sourceRef.sourceId));
      if (exact) return exact;
    }
    const courseItems = list(courseId);
    if (!courseItems.length) return null;
    if (sourceRef.kind === 'book' && !sourceRef.sourceId && !sourceRef.filename) {
      const bookItem = courseItems.find((item) => item.kind === 'book' || /atrill|mclaney|textbook/i.test(item.filename));
      if (bookItem) return bookItem;
    }
    const wantFile = normName(sourceRef.filename || '');
    const wantTitle = normName(sourceRef.title || '');
    const wantId = String(sourceRef.canvasFileId || sourceRef.sourceId || '');
    for (const item of courseItems) {
      if (wantId && item.sourceId === wantId) return item;
      const got = normName(item.filename || item.title || '');
      if (!got) continue;
      if (wantFile && (got === wantFile || got.includes(wantFile) || wantFile.includes(got))) return item;
      if (wantTitle && wantTitle.length >= 6 && (got.includes(wantTitle) || wantTitle.includes(got))) return item;
    }
    return null;
  }

  function has(courseId, sourceId) {
    return metaMap.has(makeKey(courseId, sourceId));
  }

  async function saveBatchAcrossCourses(fileList, banksByCourse = {}, preferredCourseId = '') {
    const files = Array.from(fileList || []);
    const saved = [];
    const errors = [];
    const allBanks = Object.entries(banksByCourse || {});

    for (const file of files) {
      try {
        const fnNorm = normName(file.name);
        let bestCourseId = preferredCourseId || 'general';
        let bestSourceId = '';
        let bestMeta = { kind: 'canvas', title: file.name };
        let matchedExercises = 0;

        const idPrefix = String(file.name || '').match(/^(\d{4,10})--/)?.[1];
        const isBookName = /atrill|mclaney|textbook|non.?specialists/i.test(file.name);

        for (const [cid, bank] of allBanks) {
          const sources = Object.entries(bank?.sources || {});
          for (const [sid, src] of sources) {
            let hit = false;
            if (isBookName && src?.kind === 'book') hit = true;
            else if (idPrefix && (sid === idPrefix || String(src?.canvasFileId || '') === idPrefix)) hit = true;
            else if (fnNorm) {
              const sFile = normName(src?.filename || '');
              const sTitle = normName(src?.title || '');
              if ((sFile && (fnNorm === sFile || fnNorm.includes(sFile) || sFile.includes(fnNorm))) ||
                  (sTitle && sTitle.length >= 6 && (fnNorm.includes(sTitle) || sTitle.includes(fnNorm)))) {
                hit = true;
              }
            }
            if (hit) {
              bestCourseId = cid;
              bestSourceId = sid;
              bestMeta = { kind: src?.kind || 'canvas', title: src?.title || file.name };
              matchedExercises = (bank?.questions || []).filter((q) =>
                Array.isArray(q.sourceRefs) && q.sourceRefs.some((r) => r.sourceId === sid || (bestMeta.kind === 'book' && r.kind === 'book'))
              ).length;
              break;
            }
          }
          if (bestSourceId) break;
        }

        const rec = await save(bestCourseId, bestSourceId || `custom-${fnNorm || Date.now()}`, file, bestMeta);
        saved.push({ ...rec, matched: Boolean(bestSourceId), matchedExercises });
      } catch (err) {
        errors.push(`${file.name}: ${err.message || 'Could not save'}`);
      }
    }
    return { saved, errors };
  }

  return { init, save, saveBatch, saveBatchAcrossCourses, getBytes, remove, list, match, has, makeKey, formatBytes };
})();
