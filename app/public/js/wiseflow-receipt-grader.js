/* Study-OS Post-Exam WISEflow & Inspera Submission Grader Modal
 *
 * Lazy-loaded via StudyLazy (0 KB cold startup cost).
 * Supports 3 frictionless post-exam flows:
 *   1. 1-Click Pull from an open ended WISEflow tab via Study-OS Sync extension (v1.9.2+)
 *      using LearnosityAssess.getQuestions() + getResponses() + embedded graph figures
 *   2. Local PDF receipt dropzone (parsed 100% in-browser via PDF.js)
 *   3. Paste raw post-exam review text
 *
 * Raw exam text and student submissions are NEVER stored on any server; only one-way
 * SHA-256 question/option hashes + Study-OS rationales are cached for instant 20ms grading.
 */
'use strict';

window.StudyWiseflowGrader = (() => {
  const { esc, toast } = window.StudyUI;
  const uiIco = (name, opts) => (window.StudyUI && typeof window.StudyUI.icon === 'function' ? window.StudyUI.icon(name, opts) : '');

  const SCALE_BANDS = {
    bi: [
      { letter: 'A', min: 85, cls: 'grade-a' },
      { letter: 'B', min: 77, cls: 'grade-b' },
      { letter: 'C', min: 65, cls: 'grade-c' },
      { letter: 'D', min: 50, cls: 'grade-d' },
      { letter: 'E', min: 40, cls: 'grade-e' },
      { letter: 'F', min: 0, cls: 'grade-f' },
    ],
    standard: [
      { letter: 'A', min: 90, cls: 'grade-a' },
      { letter: 'B', min: 80, cls: 'grade-b' },
      { letter: 'C', min: 60, cls: 'grade-c' },
      { letter: 'D', min: 50, cls: 'grade-d' },
      { letter: 'E', min: 40, cls: 'grade-e' },
      { letter: 'F', min: 0, cls: 'grade-f' },
    ],
  };

  let overlay = null;
  let state = createInitialState();

  function createInitialState(opts = {}) {
    return {
      step: 'input', // 'input' | 'review' | 'grading' | 'report'
      inputMode: 'extension', // 'extension' | 'pdf' | 'paste'
      courseCode: String(opts.courseCode || '').trim(),
      courseId: String(opts.courseId || '').trim(),
      courseTitle: String(opts.courseTitle || '').trim(),
      scale: 'bi',
      includeWritten: true,
      pasteText: '',
      busyMsg: '',
      errorMsg: '',
      meta: null,
      items: [], // parsed & fingerprinted items (mcq + written)
      report: null, // Worker /exam-grader/grade response
      reportFilter: 'all', // 'all' | 'wrong' | 'correct' | 'uncertain' | 'written'
      flaggedHashes: new Set(),
      adminEditingHash: '',
      adminPickedHashes: new Set(),
      adminRationaleDraft: '',
      adminSaving: false,
      extPulling: false,
    };
  }

  function gradeMetaFromPct(pct, scaleKey = 'bi') {
    const p = Math.max(0, Math.min(100, Number(pct || 0)));
    const bands = SCALE_BANDS[scaleKey] || SCALE_BANDS.bi;
    for (const b of bands) {
      if (p >= b.min) return b;
    }
    return bands[bands.length - 1];
  }

  function getCatalogCourses() {
    try {
      const boot = window.StudyApp?.getBoot?.();
      if (Array.isArray(boot?.catalog)) return boot.catalog;
    } catch {}
    return [];
  }

  function findCourseByCode(code) {
    const norm = String(code || '').toUpperCase().replace(/[^A-ZÆØÅ0-9]/g, '');
    if (!norm) return null;
    const cat = getCatalogCourses();
    return cat.find((c) => String(c.code || '').toUpperCase().replace(/[^A-ZÆØÅ0-9]/g, '') === norm)
      || cat.find((c) => norm.length >= 6 && String(c.code || '').toUpperCase().replace(/[^A-ZÆØÅ0-9]/g, '') === norm.slice(0, -1))
      || null;
  }

  function getExtensionVersion() {
    return String(document.documentElement.dataset.studyOsSyncExt || '').trim();
  }

  function isExtReceiptCapable() {
    const v = getExtensionVersion();
    if (!v) return false;
    const parts = v.split('.').map((n) => Number(n) || 0);
    // Requires Study-OS Sync >= 1.9.2
    if (parts[0] > 1) return true;
    if (parts[0] === 1 && parts[1] > 9) return true;
    return parts[0] === 1 && parts[1] === 9 && (parts[2] || 0) >= 2;
  }

  function readByokKey() {
    try { return (localStorage.getItem('study-os-ai-byok-key-v1') || '').trim(); } catch { return ''; }
  }

  async function loadReferenceGrounding(courseCode) {
    const course = findCourseByCode(courseCode);
    if (!course) return { courseTitle: state.courseTitle || '', excerpt: '' };
    const title = course.title || state.courseTitle || '';
    try {
      const refPath = course.obsidian?.referenceNote || course.referenceNote || '';
      if (!refPath) return { courseTitle: title, excerpt: '' };
      const url = refPath.startsWith('http') || refPath.startsWith('./') || refPath.startsWith('/')
        ? refPath
        : `./data/references/${refPath}`;
      const res = await fetch(url);
      if (!res.ok) return { courseTitle: title, excerpt: '' };
      const md = await res.text();
      // Extract compact headings + key bold framework lines (<= 3800 chars) for high-signal grounding
      const lines = md.split(/\r?\n/);
      const picked = [];
      let total = 0;
      for (const l of lines) {
        const t = l.trim();
        if (!t) continue;
        if (/^#{1,3}\s+/.test(t) || /^\s*[-*]\s+\*\*[^*]{3,80}\*\*/.test(t) || /exam\s+trap|formula|definition|rule/i.test(t)) {
          const clean = t.replace(/\[\[src:[^\]]+\]\]/g, '').trim();
          if (clean.length < 4 || total + clean.length > 3600) continue;
          picked.push(clean);
          total += clean.length + 1;
        }
      }
      return { courseTitle: title, excerpt: picked.join('\n') };
    } catch {
      return { courseTitle: title, excerpt: '' };
    }
  }

  function requestWiseflowReceiptFromExtension() {
    return new Promise((resolve) => {
      const requestId = `wf-rcpt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        window.removeEventListener('message', onMsg);
        resolve({ ok: false, error: 'Timed out waiting for Study-OS Sync extension. Make sure your ended WISEflow exam tab is open in Chrome and Study-OS Sync v1.9.2+ is enabled.' });
      }, 18_000);

      function onMsg(ev) {
        if (ev.source !== window || ev.origin !== window.location.origin) return;
        const m = ev.data;
        if (!m || m.source !== 'studyos-extension' || m.type !== 'STUDYOS_WISEFLOW_RECEIPT') return;
        if (m.requestId && m.requestId !== requestId) return;
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        resolve(m);
      }

      window.addEventListener('message', onMsg);
      window.postMessage({
        source: 'studyos-page',
        type: 'STUDYOS_REQUEST_WISEFLOW_RECEIPT',
        requestId,
      }, window.location.origin);
    });
  }

  async function ingestCapturedPayload(payload) {
    const parser = window.StudyWiseflowParser;
    if (!parser) throw new Error('WISEflow parser not loaded.');

    const rawItems = Array.isArray(payload?.items) ? payload.items : [];
    const courseHint = payload?.courseCode || state.courseCode || payload?.flowTitle || '';
    const normCode = parser.normalizeCourseCode(courseHint);
    const matchedCourse = findCourseByCode(normCode);

    const processed = [];
    for (let i = 0; i < rawItems.length; i++) {
      const r = rawItems[i];
      if (!r || typeof r !== 'object') continue;
      const kind = r.kind === 'written' ? 'written' : 'mcq';
      const stem = parser.scrubCandidatePii(String(r.stem || r.question || '')).replace(/\s+/g, ' ').trim();
      if (!stem) continue;
      const weight = Number.isFinite(Number(r.weight)) && Number(r.weight) > 0 ? Number(r.weight) : 1;
      const passageContext = parser.scrubCandidatePii(String(r.passageContext || '')).replace(/\s+/g, ' ').trim().slice(0, 1800);
      const images = Array.isArray(r.images) ? r.images.slice(0, 2) : [];

      if (kind === 'mcq') {
        const rawOpts = Array.isArray(r.options) ? r.options : [];
        const options = rawOpts
          .map((o, oi) => ({
            label: String(o?.label || String.fromCharCode(65 + oi)),
            text: parser.scrubCandidatePii(typeof o === 'string' ? o : String(o?.text || '')).replace(/\s+/g, ' ').trim(),
          }))
          .filter((o) => o.text.length > 0);
        if (options.length < 2) continue;
        const fp = await parser.computeMcqFingerprint({ courseCode: normCode, stem, options });
        const optsWithHash = options.map((o, oi) => ({ ...o, hash: fp.optionHashes[oi] }));
        const selIdxs = [...new Set((Array.isArray(r.selectedIndexes) ? r.selectedIndexes : [])
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 0 && n < optsWithHash.length))].sort((a, b) => a - b);
        processed.push({
          idx: processed.length,
          number: Number(r.number) || processed.length + 1,
          kind: 'mcq',
          weight,
          stem,
          passageContext,
          images,
          questionHash: fp.questionHash,
          options: optsWithHash,
          selectedIndexes: selIdxs,
          selectedHashes: selIdxs.map((si) => optsWithHash[si].hash),
          multiSelect: Boolean(r.multiSelect || selIdxs.length > 1),
        });
      } else {
        const studentAnswer = parser.scrubCandidatePii(String(r.studentAnswer || '')).trim();
        processed.push({
          idx: processed.length,
          number: Number(r.number) || processed.length + 1,
          kind: 'written',
          weight,
          stem,
          passageContext,
          images,
          questionHash: '',
          studentAnswer,
          wordCount: Number(r.wordCount || 0) || (studentAnswer ? studentAnswer.split(/\s+/).filter(Boolean).length : 0),
        });
      }
    }

    if (!processed.length) {
      throw new Error('Could not find any gradable questions in that WISEflow submission.');
    }

    state.courseCode = normCode || state.courseCode || '';
    state.courseId = matchedCourse?.courseId || state.courseId || '';
    state.courseTitle = matchedCourse?.title || payload?.flowTitle || state.courseTitle || '';
    state.meta = {
      courseCode: state.courseCode,
      flowTitle: String(payload?.flowTitle || '').trim(),
      platform: String(payload?.platform || 'WISEflow'),
      totalQuestions: processed.length,
      mcqCount: processed.filter((x) => x.kind === 'mcq').length,
      writtenCount: processed.filter((x) => x.kind === 'written').length,
      imageCount: processed.reduce((s, x) => s + (x.images?.length || 0), 0),
    };
    state.items = processed;
    state.report = null;
    state.errorMsg = '';
    state.step = 'review';
    renderModal();
  }

  async function ingestRawText(rawText, fileName = '') {
    const parser = window.StudyWiseflowParser;
    if (!parser) throw new Error('WISEflow parser not loaded.');
    const parsed = await parser.parseAndFingerprintReceipt({
      text: rawText,
      fileName,
      courseHint: state.courseCode,
    });
    if (!parsed.items.length) {
      throw new Error('No multiple-choice questions were detected. Make sure the receipt or pasted text includes numbered questions and A/B/C/D options (or use 1-Click Pull from your open WISEflow tab).');
    }
    const matchedCourse = findCourseByCode(parsed.meta.courseCode);
    state.courseCode = parsed.meta.courseCode || state.courseCode || '';
    state.courseId = matchedCourse?.courseId || state.courseId || '';
    state.courseTitle = matchedCourse?.title || parsed.meta.flowTitle || state.courseTitle || '';
    state.meta = {
      ...parsed.meta,
      mcqCount: parsed.items.length,
      writtenCount: 0,
      imageCount: 0,
    };
    state.items = parsed.items.map((it) => ({ ...it, kind: 'mcq', images: [], passageContext: '' }));
    state.report = null;
    state.errorMsg = '';
    state.step = 'review';
    renderModal();
  }

  async function handlePdfFile(file) {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      state.errorMsg = 'Please choose a PDF file (or switch to Paste Text / 1-Click WISEflow Pull).';
      renderModal();
      return;
    }
    state.errorMsg = '';
    state.busyMsg = `Reading ${file.name} locally in your browser…`;
    state.step = 'grading';
    renderModal();
    try {
      const buf = await file.arrayBuffer();
      const text = await window.StudyWiseflowParser.extractPdfTextFromArrayBuffer(buf);
      if (!text || text.trim().length < 30) {
        throw new Error('This PDF looks like a scanned image or receipt hash without selectable question text. Open "My paper" in WISEflow and use 1-Click Pull from Chrome instead!');
      }
      await ingestRawText(text, file.name);
    } catch (err) {
      state.step = 'input';
      state.busyMsg = '';
      state.errorMsg = err?.message || 'Could not parse that PDF.';
      renderModal();
    }
  }

  async function runExtensionPull() {
    if (state.extPulling) return;
    state.extPulling = true;
    state.errorMsg = '';
    state.busyMsg = 'Connecting to your ended WISEflow tab (auto-reading My paper)…';
    state.step = 'grading';
    renderModal();
    try {
      const resp = await requestWiseflowReceiptFromExtension();
      state.extPulling = false;
      if (!resp?.ok) {
        state.step = 'input';
        state.busyMsg = '';
        state.errorMsg = resp?.error || 'Could not pull submission from WISEflow tab.';
        renderModal();
        return;
      }
      await ingestCapturedPayload(resp);
    } catch (err) {
      state.extPulling = false;
      state.step = 'input';
      state.busyMsg = '';
      state.errorMsg = err?.message || 'Could not pull WISEflow submission.';
      renderModal();
    }
  }

  async function recomputeFingerprintsForCourse(newCourseCode) {
    const parser = window.StudyWiseflowParser;
    if (!parser || !state.items.length) return;
    const normCode = parser.normalizeCourseCode(newCourseCode);
    for (const q of state.items) {
      if (q.kind !== 'mcq') continue;
      const fp = await parser.computeMcqFingerprint({ courseCode: normCode, stem: q.stem, options: q.options });
      q.questionHash = fp.questionHash;
      q.options = q.options.map((o, oi) => ({ ...o, hash: fp.optionHashes[oi] }));
      q.selectedHashes = q.selectedIndexes.map((si) => q.options[si]?.hash).filter(Boolean);
    }
  }

  async function runGrading() {
    if (!state.items.length) return;
    if (!window.StudyCommunity?.isSignedIn?.()) {
      await window.StudyCommunity?.requireProfile?.({ allowDemo: false, forcePrompt: true });
      if (!window.StudyCommunity?.isSignedIn?.()) {
        toast('Sign in free to grade your post-exam submission.');
        return;
      }
    }

    const mcqCount = state.items.filter((x) => x.kind === 'mcq').length;
    const writtenCount = state.includeWritten ? state.items.filter((x) => x.kind === 'written').length : 0;
    state.errorMsg = '';
    state.step = 'grading';
    state.busyMsg = `Checking instant hash cache & grading ${mcqCount} MCQ${mcqCount === 1 ? '' : 's'}${writtenCount ? ` + ${writtenCount} written` : ''}…`;
    renderModal();

    try {
      if (state.courseCode) await recomputeFingerprintsForCourse(state.courseCode);
      const grounding = await loadReferenceGrounding(state.courseCode);

      const payloadItems = state.items
        .filter((it) => it.kind === 'mcq' || state.includeWritten)
        .map((it) => (it.kind === 'mcq'
          ? {
              idx: it.idx,
              number: it.number,
              kind: 'mcq',
              questionHash: it.questionHash,
              stem: it.stem,
              options: it.options.map((o) => ({ label: o.label, hash: o.hash, text: o.text })),
              selectedHashes: it.selectedIndexes.map((si) => it.options[si]?.hash).filter(Boolean),
              multiSelect: it.multiSelect,
              weight: it.weight,
              passageContext: it.passageContext || '',
              images: it.images || [],
            }
          : {
              idx: it.idx,
              number: it.number,
              kind: 'written',
              stem: it.stem,
              studentAnswer: it.studentAnswer || '',
              wordCount: it.wordCount || 0,
              weight: it.weight,
              passageContext: it.passageContext || '',
              images: it.images || [],
            }));

      const res = await window.StudyCommunity.gradeWiseflowReceipt({
        courseCode: state.courseCode,
        courseTitle: grounding.courseTitle || state.courseTitle,
        referenceExcerpt: grounding.excerpt,
        scale: state.scale,
        includeWritten: state.includeWritten,
        byokKey: readByokKey(),
        items: payloadItems,
      });

      if (!res?.ok || !res.summary) {
        throw new Error(res?.error || 'Could not grade submission.');
      }
      state.report = res;
      state.reportFilter = 'all';
      state.step = 'report';
      state.busyMsg = '';
      try { window.StudyWebTelemetry?.track?.('feature_use', 'wiseflow_receipt_graded'); } catch {}
      renderModal();
    } catch (err) {
      state.step = 'review';
      state.busyMsg = '';
      state.errorMsg = err?.message || 'Grading failed. Please try again.';
      renderModal();
    }
  }

  function recomputeLocalReportSummary() {
    if (!state.report?.results) return;
    let totalPoints = 0;
    let earnedPoints = 0;
    let mcqTotal = 0;
    let mcqEarned = 0;
    let writtenTotal = 0;
    let writtenEarned = 0;
    let correctCount = 0;
    let partialCount = 0;
    let wrongCount = 0;
    let unansweredCount = 0;
    let uncertainCount = 0;
    let verifiedCount = 0;

    for (const r of state.report.results) {
      totalPoints += r.weight;
      earnedPoints += r.earnedPoints;
      if (r.kind === 'mcq') {
        mcqTotal += r.weight;
        mcqEarned += r.earnedPoints;
      } else {
        writtenTotal += r.weight;
        writtenEarned += r.earnedPoints;
      }
      if (r.status === 'correct') correctCount += 1;
      else if (r.status === 'partial') partialCount += 1;
      else if (r.status === 'unanswered') unansweredCount += 1;
      else if (r.status === 'uncertain') uncertainCount += 1;
      else wrongCount += 1;
      if (r.confidence !== 'high') uncertainCount += (r.status === 'uncertain' ? 0 : 1);
      if (r.verified) verifiedCount += 1;
    }

    const pct = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 1000) / 10 : 0;
    const mcqPct = mcqTotal > 0 ? Math.round((mcqEarned / mcqTotal) * 1000) / 10 : null;
    const writtenPct = writtenTotal > 0 ? Math.round((writtenEarned / writtenTotal) * 1000) / 10 : null;
    const uncWeight = state.report.results
      .filter((r) => r.confidence !== 'high' && r.status !== 'unanswered')
      .reduce((s, r) => s + r.weight, 0);
    const minPct = totalPoints > 0 ? Math.max(0, Math.round(((earnedPoints - uncWeight * 0.5) / totalPoints) * 1000) / 10) : 0;
    const maxPct = totalPoints > 0 ? Math.min(100, Math.round(((earnedPoints + uncWeight * 0.5) / totalPoints) * 1000) / 10) : 0;

    Object.assign(state.report.summary, {
      scale: state.scale,
      earnedPoints: Math.round(earnedPoints * 100) / 100,
      totalPoints: Math.round(totalPoints * 100) / 100,
      pct,
      ectsGrade: gradeMetaFromPct(pct, state.scale).letter,
      minPct,
      maxPct,
      minGrade: gradeMetaFromPct(minPct, state.scale).letter,
      maxGrade: gradeMetaFromPct(maxPct, state.scale).letter,
      mcqEarned: Math.round(mcqEarned * 100) / 100,
      mcqTotal: Math.round(mcqTotal * 100) / 100,
      mcqPct,
      mcqGrade: mcqPct !== null ? gradeMetaFromPct(mcqPct, state.scale).letter : null,
      writtenEarned: Math.round(writtenEarned * 100) / 100,
      writtenTotal: Math.round(writtenTotal * 100) / 100,
      writtenPct,
      correctCount,
      partialCount,
      wrongCount,
      unansweredCount,
      uncertainCount,
      verifiedCount,
    });
  }

  function renderInputStepHtml() {
    const extVer = getExtensionVersion();
    const extReady = isExtReceiptCapable();
    const cat = getCatalogCourses();

    return `
      <div class="wfg-hero-strip">
        <div class="wfg-trust-chips">
          <span class="wfg-trust-chip">${uiIco('shield', { size: 12 })} Post-exam only</span>
          <span class="wfg-trust-chip">${uiIco('zap', { size: 12 })} 20ms Hash-Cache for classmates</span>
          <span class="wfg-trust-chip">🔒 Raw paper never stored</span>
        </div>
        <div class="wfg-course-row">
          <label class="wfg-field">
            <span>Course (optional — improves AI accuracy with Study-OS Notes)</span>
            <select id="wfg-course-select">
              <option value="">Auto-detect from submission…</option>
              ${cat.map((c) => `<option value="${esc(c.code)}" ${state.courseCode.replace(/\s+/g, '') === String(c.code || '').replace(/\s+/g, '') ? 'selected' : ''}>${esc(c.code)} — ${esc(c.title)}</option>`).join('')}
            </select>
          </label>
          <label class="wfg-field wfg-field-sm">
            <span>Grade Scale</span>
            <select id="wfg-scale-select">
              <option value="bi" ${state.scale === 'bi' ? 'selected' : ''}>BI Oslo (A≥85 · B≥77 · C≥65)</option>
              <option value="standard" ${state.scale === 'standard' ? 'selected' : ''}>NTNU / UiO (A≥90 · B≥80 · C≥60)</option>
            </select>
          </label>
        </div>
      </div>

      <div class="wfg-mode-tabs" role="tablist">
        <button type="button" class="wfg-mode-tab${state.inputMode === 'extension' ? ' is-active' : ''}" data-wfg-mode="extension">⚡ 1-Click WISEflow Tab</button>
        <button type="button" class="wfg-mode-tab${state.inputMode === 'pdf' ? ' is-active' : ''}" data-wfg-mode="pdf">📄 Drop PDF Receipt</button>
        <button type="button" class="wfg-mode-tab${state.inputMode === 'paste' ? ' is-active' : ''}" data-wfg-mode="paste">📋 Paste Review Text</button>
      </div>

      ${state.errorMsg ? `<div class="wfg-alert is-error">${esc(state.errorMsg)}</div>` : ''}

      ${state.inputMode === 'extension' ? `
        <div class="wfg-card wfg-ext-card">
          <div class="wfg-ext-head">
            <span class="wfg-ext-badge ${extReady ? 'is-ready' : ''}">${extReady ? `Study-OS Sync v${esc(extVer)} ready` : extVer ? `Study-OS Sync v${esc(extVer)} — update to v1.9.2` : 'Extension optional'}</span>
            <h3>Pull Directly from Your Ended WISEflow Paper</h3>
            <p class="muted">Keep your completed exam open on <code>europe.wiseflow.net</code> (where <strong>Submitted / My paper</strong> is visible). One click reads all MCQs, selected yellow options, embedded graphs, and written parts across every page automatically.</p>
          </div>
          <div class="wfg-ext-steps">
            <div class="wfg-ext-step"><b>1</b><span>Open your ended exam on <a href="https://europe.wiseflow.net/" target="_blank" rel="noopener">europe.wiseflow.net ↗</a></span></div>
            <div class="wfg-ext-step"><b>2</b><span>Click <strong>Pull Submitted Paper</strong> below (strictly blocked on live exams)</span></div>
            <div class="wfg-ext-step"><b>3</b><span>Get your instant unofficial ECTS grade + concept rationales</span></div>
          </div>
          <div class="wfg-ext-actions">
            <button type="button" class="primary-btn" id="wfg-ext-pull-btn">${uiIco('zap', { size: 14 })} Pull Submitted Paper from WISEflow →</button>
            ${!extReady ? `<a class="ghost-btn" href="./downloads/study-os-sync-extension.zip" download>Download Sync v1.9.2 (.zip)</a>` : ''}
          </div>
        </div>
      ` : state.inputMode === 'pdf' ? `
        <div class="wfg-dropzone" id="wfg-dropzone" tabindex="0" role="button" aria-label="Drop WISEflow or Inspera submission PDF">
          <input type="file" id="wfg-pdf-input" accept=".pdf,application/pdf" hidden>
          <div class="wfg-drop-ico">📄</div>
          <strong>Drop your WISEflow / Inspera submission PDF here</strong>
          <span class="muted">or click to browse · parsed 100% locally in your browser (supports English &amp; Norwegian)</span>
        </div>
      ` : `
        <div class="wfg-paste-box">
          <textarea id="wfg-paste-input" rows="8" placeholder="Copy &amp; paste your post-exam review questions and selected answers here (e.g. Question 1 ... A. ... B. ... Your answer: B)">${esc(state.pasteText)}</textarea>
          <div class="wfg-paste-foot">
            <small class="muted">Candidate IDs and emails are automatically scrubbed before grading.</small>
            <button type="button" class="primary-btn" id="wfg-parse-paste-btn">Parse Questions →</button>
          </div>
        </div>
      `}
    `;
  }

  function renderReviewStepHtml() {
    const mcqs = state.items.filter((x) => x.kind === 'mcq');
    const writtens = state.items.filter((x) => x.kind === 'written');
    const answeredMcqs = mcqs.filter((q) => q.selectedIndexes.length > 0).length;
    const imgsTotal = state.items.reduce((s, x) => s + (x.images?.length || 0), 0);
    const cat = getCatalogCourses();

    return `
      ${state.errorMsg ? `<div class="wfg-alert is-error">${esc(state.errorMsg)}</div>` : ''}
      <div class="wfg-review-banner">
        <div>
          <strong>${esc(state.courseCode || state.meta?.flowTitle || 'Post-Exam Submission')}</strong>
          <div class="wfg-review-pills">
            <span class="wfg-pill is-good">${mcqs.length} MCQs (${answeredMcqs} answered)</span>
            ${writtens.length ? `<span class="wfg-pill">${writtens.length} Written</span>` : ''}
            ${imgsTotal ? `<span class="wfg-pill">📊 ${imgsTotal} graph${imgsTotal === 1 ? '' : 's'} attached</span>` : ''}
          </div>
        </div>
        <div class="wfg-review-controls">
          <select id="wfg-review-course" aria-label="Course">
            <option value="">Course: ${esc(state.courseCode || 'Auto')}</option>
            ${cat.map((c) => `<option value="${esc(c.code)}" ${state.courseCode.replace(/\s+/g, '') === String(c.code || '').replace(/\s+/g, '') ? 'selected' : ''}>${esc(c.code)} — ${esc(c.shortTitle || c.title)}</option>`).join('')}
          </select>
          <select id="wfg-review-scale" aria-label="Grade scale">
            <option value="bi" ${state.scale === 'bi' ? 'selected' : ''}>BI Scale (85/77/65)</option>
            <option value="standard" ${state.scale === 'standard' ? 'selected' : ''}>NTNU/UiO (90/80/60)</option>
          </select>
        </div>
      </div>

      ${writtens.length ? `
        <label class="wfg-written-toggle">
          <input type="checkbox" id="wfg-include-written" ${state.includeWritten ? 'checked' : ''}>
          <span>Also estimate scores for <strong>${writtens.length} written answer${writtens.length === 1 ? '' : 's'}</strong> (uncheck for instant MCQ-only grading)</span>
        </label>
      ` : ''}

      <div class="wfg-review-list">
        ${state.items.map((q) => {
          if (q.kind === 'written') {
            return `
              <div class="wfg-rev-item is-written">
                <div class="wfg-rev-top">
                  <span class="wfg-qnum">Q${q.number}</span>
                  <span class="wfg-pill">Written · ${q.wordCount || 0} words</span>
                  ${q.images?.length ? `<span class="wfg-pill">📊 Fig</span>` : ''}
                </div>
                <p class="wfg-rev-stem">${esc(q.stem.slice(0, 220))}${q.stem.length > 220 ? '…' : ''}</p>
              </div>`;
          }
          return `
            <div class="wfg-rev-item${q.selectedIndexes.length === 0 ? ' is-unanswered' : ''}">
              <div class="wfg-rev-top">
                <span class="wfg-qnum">Q${q.number}</span>
                ${q.images?.length ? `<span class="wfg-pill">📊 Graph</span>` : ''}
                ${q.selectedIndexes.length === 0 ? `<span class="wfg-pill is-warn">Click your choice below</span>` : `<span class="wfg-pill is-good">Your answer: ${esc(q.selectedIndexes.map((i) => q.options[i]?.label).join(', '))}</span>`}
              </div>
              <p class="wfg-rev-stem">${esc(q.stem.slice(0, 240))}${q.stem.length > 240 ? '…' : ''}</p>
              <div class="wfg-opt-chips">
                ${q.options.map((o, oi) => {
                  const picked = q.selectedIndexes.includes(oi);
                  return `<button type="button" class="wfg-opt-chip${picked ? ' is-picked' : ''}" data-wfg-toggle-q="${q.idx}" data-wfg-toggle-opt="${oi}" title="${esc(o.text)}"><b>${esc(o.label)}</b><span>${esc(o.text.slice(0, 90))}${o.text.length > 90 ? '…' : ''}</span></button>`;
                }).join('')}
              </div>
            </div>`;
        }).join('')}
      </div>

      <div class="wfg-foot-bar">
        <button type="button" class="ghost-btn" id="wfg-back-input">← Change Paper</button>
        <button type="button" class="primary-btn" id="wfg-run-grade-btn">${uiIco('zap', { size: 14 })} Estimate My Grade (${mcqs.length} MCQ${state.includeWritten && writtens.length ? ` + ${writtens.length} Written` : ''}) →</button>
      </div>
    `;
  }

  function renderGradingStepHtml() {
    return `
      <div class="wfg-loading-state">
        <div class="wfg-spinner" aria-hidden="true"></div>
        <h3>${esc(state.busyMsg || 'Grading submission…')}</h3>
        <p class="muted">Checking shuffled-safe D1 hash cache first, then grading unseen items in parallel with Gemini 4 Hydrogen.</p>
      </div>
    `;
  }

  function renderReportStepHtml() {
    const rep = state.report;
    const sum = rep?.summary || {};
    const gradeMeta = gradeMetaFromPct(sum.pct, state.scale);
    const isAdmin = Boolean(window.StudyCommunity?.isAdmin?.());
    const itemMap = new Map(state.items.map((it) => [it.idx, it]));
    const matchedCourse = findCourseByCode(state.courseCode || sum.courseCode);

    const results = Array.isArray(rep?.results) ? rep.results : [];
    const filtered = results.filter((r) => {
      if (state.reportFilter === 'wrong') return r.status === 'wrong' || r.status === 'unanswered' || r.status === 'partial';
      if (state.reportFilter === 'correct') return r.status === 'correct';
      if (state.reportFilter === 'uncertain') return r.confidence !== 'high' || r.status === 'uncertain';
      if (state.reportFilter === 'written') return r.kind === 'written';
      return true;
    });

    const speedLabel = sum.aiGradedCount === 0
      ? `⚡ ${sum.cachedCount}/${sum.totalItems} instant hash-cache hit · ${sum.elapsedMs}ms`
      : `✦ ${sum.modelLabel || 'Gemini 4 Hydrogen'} · ${(sum.elapsedMs / 1000).toFixed(1)}s (${sum.cachedCount} cached, ${sum.aiGradedCount} graded)`;

    const rangeLabel = sum.minGrade && sum.maxGrade && sum.minGrade !== sum.maxGrade
      ? `Range ${sum.minGrade}–${sum.maxGrade} (${sum.minPct}%–${sum.maxPct}%)`
      : `Confidence band ${sum.minPct}%–${sum.maxPct}%`;

    return `
      <div class="wfg-report-hero">
        <div class="wfg-grade-orb ${gradeMeta.cls}">
          <span class="wfg-grade-orb-letter">${esc(gradeMeta.letter)}</span>
          <small>EST.</small>
        </div>
        <div class="wfg-report-hero-copy">
          <div class="wfg-report-hero-top">
            <h3>${esc(sum.courseCode || state.courseCode || 'Exam')} · ${sum.pct}% <span class="muted">(${sum.earnedPoints}/${sum.totalPoints} pts)</span></h3>
            <div class="wfg-scale-switch" role="group" aria-label="Grade scale">
              <button type="button" class="${state.scale === 'bi' ? 'is-active' : ''}" data-wfg-scale="bi">BI Scale</button>
              <button type="button" class="${state.scale === 'standard' ? 'is-active' : ''}" data-wfg-scale="standard">NTNU/UiO</button>
            </div>
          </div>
          <div class="wfg-report-metrics">
            <span class="wfg-pill is-good">✓ ${sum.correctCount} Correct</span>
            ${sum.partialCount ? `<span class="wfg-pill is-warn">◐ ${sum.partialCount} Partial</span>` : ''}
            <span class="wfg-pill is-bad">✕ ${sum.wrongCount + sum.unansweredCount} Missed</span>
            ${sum.mcqPct !== null && sum.writtenCount > 0 ? `<span class="wfg-pill">MCQ ${sum.mcqPct}% (${sum.mcqGrade}) · Written ${sum.writtenPct}%</span>` : ''}
            ${sum.verifiedCount > 0 ? `<span class="wfg-pill is-verified">★ ${sum.verifiedCount} Admin Verified</span>` : ''}
          </div>
          <div class="wfg-report-sub muted">
            <span>${esc(speedLabel)}</span> · <span>${esc(rangeLabel)}</span>
          </div>
        </div>
      </div>

      <div class="wfg-disclaimer">
        ${esc(rep.unofficialNotice || 'Unofficial AI grade estimate for personal post-exam review only — not an official BI/WISEflow grade.')}
      </div>

      <div class="wfg-filter-bar">
        <button type="button" class="wfg-filter-pill${state.reportFilter === 'all' ? ' is-active' : ''}" data-wfg-rfilter="all">All (${results.length})</button>
        <button type="button" class="wfg-filter-pill${state.reportFilter === 'wrong' ? ' is-active' : ''}" data-wfg-rfilter="wrong">Missed (${sum.wrongCount + sum.unansweredCount + sum.partialCount})</button>
        <button type="button" class="wfg-filter-pill${state.reportFilter === 'correct' ? ' is-active' : ''}" data-wfg-rfilter="correct">Correct (${sum.correctCount})</button>
        ${sum.uncertainCount > 0 ? `<button type="button" class="wfg-filter-pill${state.reportFilter === 'uncertain' ? ' is-active' : ''}" data-wfg-rfilter="uncertain">Unsure (${sum.uncertainCount})</button>` : ''}
        ${sum.writtenCount > 0 ? `<button type="button" class="wfg-filter-pill${state.reportFilter === 'written' ? ' is-active' : ''}" data-wfg-rfilter="written">Written (${sum.writtenCount})</button>` : ''}
      </div>

      <div class="wfg-results-list">
        ${filtered.map((r) => {
          const src = itemMap.get(r.idx);
          const statusCls = r.status === 'correct' ? 'is-good' : (r.status === 'partial' || r.status === 'uncertain') ? 'is-warn' : 'is-bad';
          const statusText = r.status === 'correct' ? '✓ Correct' : r.status === 'partial' ? `◐ ${r.scorePct != null ? `${r.scorePct}%` : 'Partial'}` : r.status === 'unanswered' ? '— Unanswered' : r.status === 'uncertain' ? '? Unsure' : '✕ Missed';
          const isEditingAdmin = isAdmin && r.kind === 'mcq' && r.questionHash && state.adminEditingHash === r.questionHash;

          let optionsComparisonHtml = '';
          if (r.kind === 'mcq' && src?.options) {
            const corSet = new Set(r.correctOptionHashes || []);
            const selSet = new Set(r.selectedHashes || []);
            optionsComparisonHtml = `
              <div class="wfg-res-options">
                ${src.options.map((o) => {
                  const isCor = corSet.has(o.hash);
                  const isSel = selSet.has(o.hash);
                  const cls = isCor && isSel ? 'is-right-pick' : isCor ? 'is-key' : isSel ? 'is-wrong-pick' : '';
                  return `<div class="wfg-res-opt ${cls}">
                    <b>${esc(o.label)}</b>
                    <span>${esc(o.text)}</span>
                    ${isCor ? '<em class="wfg-tag-key">Est. Key</em>' : ''}
                    ${isSel && !isCor ? '<em class="wfg-tag-yours">Your choice</em>' : ''}
                    ${isSel && isCor ? '<em class="wfg-tag-yours">✓ Yours</em>' : ''}
                  </div>`;
                }).join('')}
              </div>`;
          } else if (r.kind === 'written' && src) {
            optionsComparisonHtml = `
              <div class="wfg-written-score-bar">
                <span>Estimated written score: <strong>${r.scorePct ?? 0}%</strong> (${r.earnedPoints}/${r.weight} pts · ${src.wordCount || 0} words)</span>
              </div>`;
          }

          const adminEditorHtml = isEditingAdmin && src?.options ? `
            <div class="wfg-admin-box">
              <div class="wfg-admin-title">Admin · Lock Verified Answer Key (updates all future BI classmates!)</div>
              <div class="wfg-opt-chips">
                ${src.options.map((o) => {
                  const on = state.adminPickedHashes.has(o.hash);
                  return `<button type="button" class="wfg-opt-chip${on ? ' is-picked' : ''}" data-wfg-admin-opt="${esc(o.hash)}"><b>${esc(o.label)}</b><span>${esc(o.text.slice(0, 70))}</span></button>`;
                }).join('')}
              </div>
              <input type="text" id="wfg-admin-rat" value="${esc(state.adminRationaleDraft)}" placeholder="Optional concise rationale (1 sentence)…" maxlength="280">
              <div class="wfg-admin-acts">
                <button type="button" class="primary-btn" id="wfg-admin-save-key" ${state.adminSaving ? 'disabled' : ''}>Lock Verified Key</button>
                <button type="button" class="ghost-btn" id="wfg-admin-cancel-key">Cancel</button>
              </div>
            </div>` : '';

          return `
            <article class="wfg-res-card ${statusCls}">
              <div class="wfg-res-head">
                <span class="wfg-qnum">Q${r.number}</span>
                <span class="wfg-pill ${statusCls}">${esc(statusText)}</span>
                ${r.verified ? '<span class="wfg-pill is-verified">★ Admin Verified</span>' : `<span class="wfg-pill">${r.confidence === 'high' ? 'High conf.' : r.confidence === 'medium' ? 'Med conf.' : 'Low conf.'}</span>`}
                ${r.topicHint ? `<span class="wfg-topic-chip">${esc(r.topicHint)}</span>` : ''}
                <span class="wfg-res-head-right">
                  ${r.kind === 'mcq' && r.questionHash && !r.verified ? `<button type="button" class="wfg-tiny-btn" data-wfg-flag="${esc(r.questionHash)}" ${state.flaggedHashes.has(r.questionHash) ? 'disabled' : ''} title="Flag this AI answer key for review">${state.flaggedHashes.has(r.questionHash) ? 'Flagged ✓' : '⚑ Flag'}</button>` : ''}
                  ${isAdmin && r.kind === 'mcq' && r.questionHash ? `<button type="button" class="wfg-tiny-btn is-admin" data-wfg-admin-edit="${esc(r.questionHash)}" data-wfg-admin-idx="${r.idx}">★ Verify Key</button>` : ''}
                </span>
              </div>
              ${src?.stem ? `<p class="wfg-res-stem">${esc(src.stem)}</p>` : ''}
              ${optionsComparisonHtml}
              ${r.rationale ? `<div class="wfg-rationale"><strong>Why:</strong> ${esc(r.rationale)}</div>` : ''}
              ${adminEditorHtml}
              ${matchedCourse && r.topicHint ? `<div class="wfg-res-foot"><button type="button" class="wfg-link-btn" data-wfg-open-notes="${esc(matchedCourse.courseId)}">Open ${esc(matchedCourse.code)} Notes →</button></div>` : ''}
            </article>`;
        }).join('') || '<div class="wfg-empty muted">No questions in this filter.</div>'}
      </div>

      <div class="wfg-foot-bar">
        <div class="wfg-foot-left">
          <button type="button" class="ghost-btn" id="wfg-grade-another">Grade Another</button>
          <button type="button" class="ghost-btn" id="wfg-copy-summary">Copy Summary</button>
        </div>
        ${matchedCourse ? `<button type="button" class="primary-btn" id="wfg-log-official" data-course-id="${esc(matchedCourse.courseId)}" data-course-code="${esc(matchedCourse.code)}" data-course-title="${esc(matchedCourse.title)}">Log Official Grade Later →</button>` : `<button type="button" class="primary-btn" id="wfg-close-done">Done</button>`}
      </div>
    `;
  }

  function renderModal() {
    if (!overlay) return;
    let body = '';
    if (state.step === 'input') body = renderInputStepHtml();
    else if (state.step === 'review') body = renderReviewStepHtml();
    else if (state.step === 'grading') body = renderGradingStepHtml();
    else body = renderReportStepHtml();

    overlay.innerHTML = `
      <div class="wfg-modal" role="dialog" aria-modal="true" aria-labelledby="wfg-title">
        <header class="wfg-header">
          <div class="wfg-header-copy">
            <span class="eyebrow">Post-Exam Instant Grade Estimator · WISEflow &amp; Inspera</span>
            <h2 id="wfg-title">Grade My Submitted Exam</h2>
          </div>
          <button type="button" class="wfg-close-btn" id="wfg-close-x" aria-label="Close">×</button>
        </header>
        <div class="wfg-body">
          ${body}
        </div>
      </div>
    `;
    bindModalEvents();
  }

  function bindModalEvents() {
    if (!overlay) return;
    overlay.querySelector('#wfg-close-x')?.addEventListener('click', () => close());
    overlay.querySelector('#wfg-close-done')?.addEventListener('click', () => close());

    // Step 1 events
    overlay.querySelector('#wfg-course-select')?.addEventListener('change', (ev) => {
      state.courseCode = ev.target.value || '';
      const c = findCourseByCode(state.courseCode);
      state.courseId = c?.courseId || '';
      state.courseTitle = c?.title || '';
    });
    overlay.querySelector('#wfg-scale-select')?.addEventListener('change', (ev) => {
      state.scale = ev.target.value === 'standard' ? 'standard' : 'bi';
    });
    overlay.querySelectorAll('[data-wfg-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.inputMode = btn.dataset.wfgMode || 'extension';
        state.errorMsg = '';
        renderModal();
      });
    });
    overlay.querySelector('#wfg-ext-pull-btn')?.addEventListener('click', () => runExtensionPull());

    const dropzone = overlay.querySelector('#wfg-dropzone');
    const fileInput = overlay.querySelector('#wfg-pdf-input');
    if (dropzone && fileInput) {
      dropzone.addEventListener('click', () => fileInput.click());
      dropzone.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); fileInput.click(); }
      });
      dropzone.addEventListener('dragover', (ev) => { ev.preventDefault(); dropzone.classList.add('is-dragover'); });
      dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
      dropzone.addEventListener('drop', (ev) => {
        ev.preventDefault();
        dropzone.classList.remove('is-dragover');
        const f = ev.dataTransfer?.files?.[0];
        if (f) handlePdfFile(f);
      });
      fileInput.addEventListener('change', () => {
        const f = fileInput.files?.[0];
        if (f) handlePdfFile(f);
      });
    }

    const pasteEl = overlay.querySelector('#wfg-paste-input');
    pasteEl?.addEventListener('input', () => { state.pasteText = pasteEl.value; });
    overlay.querySelector('#wfg-parse-paste-btn')?.addEventListener('click', async () => {
      const txt = String(pasteEl?.value || state.pasteText || '').trim();
      if (txt.length < 25) {
        state.errorMsg = 'Paste your post-exam questions and options first.';
        renderModal();
        return;
      }
      try {
        await ingestRawText(txt, 'pasted-submission');
      } catch (err) {
        state.errorMsg = err?.message || 'Could not parse pasted text.';
        renderModal();
      }
    });

    // Step 2 (Review) events
    overlay.querySelector('#wfg-review-course')?.addEventListener('change', (ev) => {
      state.courseCode = ev.target.value || state.courseCode;
      const c = findCourseByCode(state.courseCode);
      state.courseId = c?.courseId || '';
      state.courseTitle = c?.title || state.courseTitle;
    });
    overlay.querySelector('#wfg-review-scale')?.addEventListener('change', (ev) => {
      state.scale = ev.target.value === 'standard' ? 'standard' : 'bi';
    });
    overlay.querySelector('#wfg-include-written')?.addEventListener('change', (ev) => {
      state.includeWritten = Boolean(ev.target.checked);
      renderModal();
    });
    overlay.querySelectorAll('[data-wfg-toggle-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qIdx = Number(btn.dataset.wfgToggleQ);
        const oIdx = Number(btn.dataset.wfgToggleOpt);
        const q = state.items.find((x) => x.idx === qIdx);
        if (!q || q.kind !== 'mcq') return;
        if (q.multiSelect) {
          if (q.selectedIndexes.includes(oIdx)) q.selectedIndexes = q.selectedIndexes.filter((i) => i !== oIdx);
          else q.selectedIndexes = [...q.selectedIndexes, oIdx].sort((a, b) => a - b);
        } else {
          q.selectedIndexes = q.selectedIndexes.includes(oIdx) ? [] : [oIdx];
        }
        q.selectedHashes = q.selectedIndexes.map((si) => q.options[si]?.hash).filter(Boolean);
        renderModal();
      });
    });
    overlay.querySelector('#wfg-back-input')?.addEventListener('click', () => {
      state.step = 'input';
      state.errorMsg = '';
      renderModal();
    });
    overlay.querySelector('#wfg-run-grade-btn')?.addEventListener('click', () => runGrading());

    // Step 3 (Report) events
    overlay.querySelectorAll('[data-wfg-scale]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.scale = btn.dataset.wfgScale === 'standard' ? 'standard' : 'bi';
        recomputeLocalReportSummary();
        renderModal();
      });
    });
    overlay.querySelectorAll('[data-wfg-rfilter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.reportFilter = btn.dataset.wfgRfilter || 'all';
        renderModal();
      });
    });
    overlay.querySelectorAll('[data-wfg-flag]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const h = btn.dataset.wfgFlag || '';
        if (!h || state.flaggedHashes.has(h)) return;
        btn.disabled = true;
        try {
          await window.StudyCommunity.flagWiseflowGradeKey(h);
          state.flaggedHashes.add(h);
          toast('Flagged for Admin review — thanks!');
          renderModal();
        } catch (err) {
          btn.disabled = false;
          toast(err?.message || 'Could not flag answer key.');
        }
      });
    });
    overlay.querySelectorAll('[data-wfg-admin-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const h = btn.dataset.wfgAdminEdit || '';
        const qIdx = Number(btn.dataset.wfgAdminIdx);
        const r = state.report?.results?.find((x) => x.idx === qIdx);
        state.adminEditingHash = state.adminEditingHash === h ? '' : h;
        state.adminPickedHashes = new Set(r?.correctOptionHashes || []);
        state.adminRationaleDraft = r?.rationale || '';
        renderModal();
      });
    });
    overlay.querySelectorAll('[data-wfg-admin-opt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const oh = btn.dataset.wfgAdminOpt || '';
        if (!oh) return;
        if (state.adminPickedHashes.has(oh)) state.adminPickedHashes.delete(oh);
        else state.adminPickedHashes.add(oh);
        renderModal();
      });
    });
    const adminRatEl = overlay.querySelector('#wfg-admin-rat');
    adminRatEl?.addEventListener('input', () => { state.adminRationaleDraft = adminRatEl.value; });
    overlay.querySelector('#wfg-admin-cancel-key')?.addEventListener('click', () => {
      state.adminEditingHash = '';
      renderModal();
    });
    overlay.querySelector('#wfg-admin-save-key')?.addEventListener('click', async () => {
      const qHash = state.adminEditingHash;
      const hashes = [...state.adminPickedHashes];
      if (!qHash || !hashes.length) {
        toast('Select at least one correct option.');
        return;
      }
      state.adminSaving = true;
      renderModal();
      try {
        const r = state.report?.results?.find((x) => x.questionHash === qHash);
        await window.StudyCommunity.adminVerifyWiseflowGradeKey({
          questionHash: qHash,
          courseCode: state.courseCode,
          correctOptionHashes: hashes,
          rationale: state.adminRationaleDraft,
          topicHint: r?.topicHint || '',
        });
        if (r) {
          r.correctOptionHashes = hashes;
          r.verified = true;
          r.confidence = 'high';
          r.rationale = state.adminRationaleDraft || r.rationale;
          const sel = r.selectedHashes || [];
          const corSet = new Set(hashes);
          const right = sel.filter((x) => corSet.has(x)).length;
          const wrong = sel.length - right;
          if (!sel.length) { r.status = 'unanswered'; r.earnedPoints = 0; }
          else if (right === hashes.length && wrong === 0) { r.status = 'correct'; r.earnedPoints = r.weight; }
          else if (right > 0 && wrong === 0) { r.status = 'partial'; r.earnedPoints = Math.round((right / hashes.length) * r.weight * 100) / 100; }
          else { r.status = 'wrong'; r.earnedPoints = 0; }
          recomputeLocalReportSummary();
        }
        state.adminEditingHash = '';
        state.adminSaving = false;
        toast('Verified key locked for all classmates!');
        renderModal();
      } catch (err) {
        state.adminSaving = false;
        toast(err?.message || 'Could not save verified key.');
        renderModal();
      }
    });
    overlay.querySelectorAll('[data-wfg-open-notes]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.wfgOpenNotes || '';
        close();
        if (cid) window.StudyApp?.navigate?.('references', { courseId: cid });
      });
    });
    overlay.querySelector('#wfg-grade-another')?.addEventListener('click', () => {
      state = createInitialState({ courseCode: state.courseCode, courseId: state.courseId, courseTitle: state.courseTitle });
      renderModal();
    });
    overlay.querySelector('#wfg-copy-summary')?.addEventListener('click', async () => {
      const s = state.report?.summary;
      if (!s) return;
      const txt = `${s.courseCode || 'WISEflow'} Unofficial Study-OS Estimate: Grade ${s.ectsGrade} (${s.pct}% · ${s.earnedPoints}/${s.totalPoints} pts · ${s.correctCount}/${s.totalItems} correct) — studyos.no`;
      try {
        await navigator.clipboard.writeText(txt);
        toast('Estimate summary copied!');
      } catch {
        toast(txt);
      }
    });
    overlay.querySelector('#wfg-log-official')?.addEventListener('click', (ev) => {
      const b = ev.currentTarget;
      const cid = b.dataset.courseId || '';
      const code = b.dataset.courseCode || '';
      const title = b.dataset.courseTitle || '';
      close();
      window.StudyGradesMetrics?.openCourseModal?.({ courseId: cid, code, title });
    });
  }

  function ensureOverlay() {
    if (overlay && document.body.contains(overlay)) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'wiseflow-grader-overlay';
    overlay.className = 'wfg-overlay';
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay) close();
    });
    document.body.appendChild(overlay);
    return overlay;
  }

  function onEscKey(ev) {
    if (ev.key === 'Escape' && overlay) close();
  }

  function open(opts = {}) {
    state = createInitialState(opts);
    if (!isExtReceiptCapable() && !opts.capturedPayload) {
      state.inputMode = 'extension'; // Still showcase 1-click extension flow first with PDF/Paste tabs right next to it
    }
    ensureOverlay();
    document.addEventListener('keydown', onEscKey);
    renderModal();
    if (opts.capturedPayload) {
      ingestCapturedPayload(opts.capturedPayload).catch((err) => {
        state.errorMsg = err?.message || 'Could not load captured WISEflow paper.';
        renderModal();
      });
    }
  }

  function close() {
    document.removeEventListener('keydown', onEscKey);
    if (overlay) {
      overlay.remove();
      overlay = null;
    }
  }

  return { open, close, ingestCapturedPayload };
})();
