/* Study-OS Main Application Controller:
 * - View 1: Command Center (Zero-Decision-Fatigue Calendar Hero + 5 Course Cards)
 * - View 2: Exam Simulator Hub (All 5 Subjects · WISEflow FLOWmulti ±2% & Past Papers)
 * - View 3: Course Explorer & Bulk Task Manager (Mark Uncomplete, Filter, FLOWmulti filter)
 * - View 4: Metrics, Subgroups, Correlations & Copyable AI Coach Brief
 */
'use strict';

window.StudyApp = (() => {
  const { esc, examLabel, clockSec, minLabel, toast, openReferenceDrawer, bindGlobalChrome } = window.StudyUI;
  const uiIco = (name, opts) => (window.StudyUI && typeof window.StudyUI.icon === 'function' ? window.StudyUI.icon(name, opts) : '');
  const isNbLang = () => window.StudyI18n?.getLang?.() === 'nb';
  const tr = (en, nb) => (window.StudyI18n?.t ? window.StudyI18n.t(en, nb) : (isNbLang() ? nb : en));
  const uiLocale = () => (isNbLang() ? 'nb-NO' : 'en-GB');
  const {
    HIGH_DLPFC_CAP_MIN,
    SCHED_DEBT_WINDOW_MS,
    parseHmToMins,
    minsToHm,
    deriveSleepWindow,
    computeClientStudyEstimate,
    getCircadianAutoTarget: coreGetCircadianAutoTarget,
    computeBlockTimingState,
    isBlockStudyDebt,
    evaluateBlockEffectiveState,
    inferBlockDlpfcMode,
    formatDurationShort,
    scheduleAttemptFsrs,
    applyDifficultyOverrideFsrs,
    isFsrsDue,
    effectiveDifficulty: coreEffectiveDifficulty,
    effectiveDlpfc: coreEffectiveDlpfc,
    gradeFromPct,
    calibratedParSec: coreCalibratedParSec,
    isAutoGradedAttempt: coreIsAutoGradedAttempt,
    computeWeightedUpi: coreComputeWeightedUpi,
    resolveAttemptTier: coreResolveAttemptTier,
    computeAttemptAdjustedUnits: coreComputeAttemptAdjustedUnits,
    summarizeAttemptBucket: coreSummarizeAttemptBucket,
    computeOsloStreakDays: coreComputeOsloStreakDays,
    computeCheckInCorrelations: coreComputeCheckInCorrelations,
    classifyVerificationTiers: coreClassifyVerificationTiers,
    buildTopicMasteryMatrix: coreBuildTopicMasteryMatrix,
    normalizeAttemptHistoryList: coreNormalizeAttemptHistoryList,
    isBetterExamAttempt: coreIsBetterExamAttempt,
    countExamAidUnits: coreCountExamAidUnits,
    inferCompletedAttempts: coreInferCompletedAttempts,
    computeExamPaperProgress: coreComputeExamPaperProgress,
    computeExamAidStats: coreComputeExamAidStats,
    reconcileDayEfficiency: coreReconcileDayEfficiency,
  } = window.StudyCore || {};

  let boot = {
    mode: 'local',
    catalog: [],
    references: [],
    canvasArchive: { connected: false, courses: [], unimportedCount: 0 },
    scheduleConfig: { enabled: false, prefs: {} },
    progress: { records: {} },
    calendar: { blocks: [] },
    analytics: {},
    recentSessions: [],
  };
  const bankCache = {};
  const staticRefCache = {};
  const isStaticWeb = document.documentElement.dataset.studyMode === 'web';
  const members = window.StudyMembers;
  const WEB_STATE_KEY = 'study-os-web-state-v1';

  // EBA 3400 Programming reopened with VS Code / Antigravity Companion v0.3 + Subpart Cards + Top-Center AI-Par Bar
  const MAINTENANCE_COURSES = {};
  function getCourseMaintenance(courseId) {
    return MAINTENANCE_COURSES[String(courseId || '')] || null;
  }
  function canBypassCourseMaintenance() {
    return !isStaticWeb || Boolean(window.StudyCommunity?.isAdmin?.());
  }
  function isCourseInMaintenanceForUser(courseId) {
    return Boolean(getCourseMaintenance(courseId) && !canBypassCourseMaintenance());
  }
  let offlineStatus = navigator.serviceWorker?.controller ? 'Saved for offline' : '';
  let lastSyncedMatchedAssets = {};

  const isLoopbackHost = () => /^(?:127\.0\.0\.1|localhost|\[::1\])$/i.test(String(location.hostname || ''));
  const isStandalonePwa = () => Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches
    || window.matchMedia?.('(display-mode: window-controls-overlay)')?.matches
    || window.navigator?.standalone === true
  );
  const isIosOrIpadBrowser = () => {
    const ua = String(navigator.userAgent || '');
    return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && Number(navigator.maxTouchPoints || 0) > 1);
  };
  const isMacSafariBrowser = () => {
    const ua = String(navigator.userAgent || '');
    const isMac = /Macintosh|Mac OS X/i.test(ua) && !isIosOrIpadBrowser();
    const isSafari = /Safari\//i.test(ua) && !/(?:Chrome|CriOS|Chromium|Edg|EdgA|OPR|Brave|Vivaldi|FxiOS|Firefox)\//i.test(ua);
    return isMac && isSafari;
  };
  const detectBrowserSyncProfile = () => {
    const ua = String(navigator.userAgent || '');
    const isIos = isIosOrIpadBrowser();
    const isMacSafari = isMacSafariBrowser();
    const isSafari = isMacSafari || isIos;
    const isFirefox = /(?:Firefox|FxiOS)\//i.test(ua);
    const isAndroid = /Android/i.test(ua);
    const supportsChromeExt = !isSafari && !isFirefox && !isAndroid;
    return { isIos, isMacSafari, isSafari, isFirefox, isAndroid, supportsChromeExt };
  };
  let deferredInstallPrompt = null;
  let pwaInstalledThisSession = false;

  function notifyPwaReady() {
    try { syncSettingsRows(); } catch {}
    try {
      window.dispatchEvent(new CustomEvent('studyos:pwa-ready', {
        detail: {
          canInstall: Boolean(deferredInstallPrompt),
          isStandalone: isStandalonePwa() || pwaInstalledThisSession,
          isMacSafari: isMacSafariBrowser(),
        },
      }));
    } catch {}
  }

  async function installDesktopPwa() {
    if (isStandalonePwa() || pwaInstalledThisSession) {
      toast('Study-OS is already installed as an app.');
      return { outcome: 'already_installed' };
    }
    if (deferredInstallPrompt) {
      const promptEv = deferredInstallPrompt;
      deferredInstallPrompt = null;
      notifyPwaReady();
      try {
        await promptEv.prompt();
        const choice = await promptEv.userChoice;
        if (choice?.outcome === 'accepted') {
          pwaInstalledThisSession = true;
          notifyPwaReady();
          return { outcome: 'accepted' };
        }
        return { outcome: choice?.outcome || 'dismissed' };
      } catch {
        return { outcome: 'error' };
      }
    }
    if (isMacSafariBrowser()) {
      toast('In Safari on macOS: choose File → Add to Dock to install Study-OS as a desktop app.');
      return { outcome: 'manual_safari' };
    }
    if (isIosOrIpadBrowser()) {
      toast('Tap Share → Add to Home Screen to install Study-OS.');
      return { outcome: 'manual_ios' };
    }
    toast('Use your browser’s address-bar install icon (or Menu → Install Study-OS) to install as a desktop app.');
    return { outcome: 'unavailable' };
  }

  window.StudyPWA = {
    canInstall: () => Boolean(deferredInstallPrompt),
    install: installDesktopPwa,
    isStandalone: () => isStandalonePwa() || pwaInstalledThisSession,
    isMacSafari: isMacSafariBrowser,
  };

  if (isStaticWeb && !isLoopbackHost()) {
    window.addEventListener('beforeinstallprompt', (ev) => {
      ev.preventDefault();
      deferredInstallPrompt = ev;
      notifyPwaReady();
    });
    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      pwaInstalledThisSession = true;
      notifyPwaReady();
      toast('Study-OS installed as a desktop app — updates apply automatically.');
    });
    try {
      window.matchMedia?.('(display-mode: standalone)')?.addEventListener?.('change', notifyPwaReady);
    } catch {}
  }

  const STATIC_WEB_ONLY_PAGES_RE = /^\.\/(welcome|emnebase|bi-oslo|gpa-calculator|notes|study-os)\.html(?:[?#].*)?$/i;
  function resolveStaticWebHref(rawHref) {
    const href = String(rawHref || '').trim();
    if (!isStaticWeb && STATIC_WEB_ONLY_PAGES_RE.test(href)) {
      return `https://studyos.no/${href.replace(/^\.\//, '')}`;
    }
    return href;
  }
  function rewriteLocalStaticLinks(root = document) {
    if (isStaticWeb || !root?.querySelectorAll) return;
    root.querySelectorAll('a[href]').forEach((a) => {
      const raw = a.getAttribute('href') || '';
      if (!STATIC_WEB_ONLY_PAGES_RE.test(raw)) return;
      a.setAttribute('href', `https://studyos.no/${raw.replace(/^\.\//, '')}`);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener');
    });
  }

  let currentView = 'home';
  let desktopImport = null;
  let openCanvasSync;
  let openCanvasFiles;
  let selectedCourseId = '';
  let selectedSemester = 'all';
  let homeDifficulty = (() => {
    try {
      const saved = localStorage.getItem('study-os-home-diff-v1') || 'all';
      return ['all', '1', '2', '3'].includes(saved) ? saved : 'all';
    } catch {
      return 'all';
    }
  })();
  let homeBlockMinutes = (() => {
    try {
      const saved = Number(localStorage.getItem('study-os-home-mins-v1') || 50);
      return [5, 25, 50, 75].includes(saved) ? saved : 50;
    } catch {
      return 50;
    }
  })();
  let showAllMajorBanks = false;
  let showNonBiDemoBanks = false;
  let dbhHomeIndexStarted = false;
  let cachedCommunityCourses = [];
  let cachedCommunitySheets = [];
  let cachedApprovedSets = [];
  let communityCacheLoaded = false;
  let communityCachePromise = null;
  let selectedRefFile = '';
  let selectedRefSemester = 'all';
  let selectedExamStyle = (() => {
    try {
      const saved = localStorage.getItem('study-os-exam-style-v1');
      if (saved === 'blind' || saved === 'guided') return saved;
    } catch {}
    return 'guided'; // Default to Guided · Instant Check for optimal active learning; Blind 3h Sim is 1 click away
  })();
  let sessionFocusMode = (() => {
    let saved = 'auto';
    try {
      saved = sessionStorage.getItem('study-os-focus-mode') || saved;
    } catch {}
    if (saved === 'deep') return 'high_dlpfc';
    if (saved === 'balanced') return 'med_dlpfc';
    if (saved === 'light') return 'low_dlpfc';
    return ['auto', 'high_dlpfc', 'med_dlpfc', 'low_dlpfc'].includes(saved) ? saved : 'auto';
  })();
  const pendingDrafts = new Map();

  function getCircadianAutoTarget() {
    return coreGetCircadianAutoTarget(
      new Date().getHours(),
      Number(boot.analytics?.dlpfcBudget?.todayHighMinutes || 0)
    );
  }

  function getResolvedFocusMode() {
    if (sessionFocusMode === 'auto') {
      return getCircadianAutoTarget().mode;
    }
    return sessionFocusMode;
  }

  function setSessionFocusMode(mode) {
    sessionFocusMode = mode;
    hydratedBlockCache.clear();
    try {
      sessionStorage.setItem('study-os-focus-mode', mode);
    } catch {}
    if (currentView === 'home') renderHome();
  }

  async function apiGet(url) {
    const freshJson = /^(\.\/)?static-data\/(?:bootstrap|courses\/[^/]+)\.json(?:\?.*)?$/.test(url);
    const res = await fetch(url, freshJson ? { cache: 'no-cache' } : undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function apiPost(url, payload) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    if (!res.ok) {
      const result = await res.json().catch(() => ({}));
      throw new Error(result.error || `HTTP ${res.status}`);
    }
    return res.json();
  }

  const hostedOrigin = 'https://studyos.no';

  function sendDesktopSetup() {
    const popup = window.open(hostedOrigin + '/?view=schedule&desktop=1', '_blank');
    if (!popup) {
      toast('Allow pop-ups from desktop Study-OS to send your schedule.');
      return;
    }
    const timeout = setTimeout(() => window.removeEventListener('message', send), 60_000);
    async function send(event) {
      if (event.origin !== hostedOrigin || event.source !== popup || event.data?.type !== 'study-os-ready') return;
      clearTimeout(timeout);
      window.removeEventListener('message', send);
      const { snapshot } = await apiGet('/api/canvas/browser/status').catch(() => ({}));
      const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const canvasSnapshot = snapshot ? { syncedAt: snapshot.syncedAt, courses: snapshot.courses.slice(0, 100).map(course => ({
        id: course.id, name: course.name, code: course.code, url: course.url,
        assignments: course.assignments.filter(task => Date.parse(task.dueAt) >= weekAgo).slice(0, 30),
      })) } : null;
      const cfg = boot.scheduleConfig;
      const customSchedule = cfg?.enabled ? {
        enabled: true, source: cfg.source, estimate: cfg.estimate, updatedAt: new Date().toISOString(),
        prefs: { ...cfg.prefs, timeeditUrl: undefined },
        blocks: (boot.calendar?.blocks || []).filter(b => b.timingState !== 'past').slice(0, 200)
          .map(({ autoQueue, ...block }) => block),
      } : null;
      popup.postMessage({ type: 'study-os-desktop-setup', customSchedule, canvasSnapshot }, hostedOrigin);
    }
    window.addEventListener('message', send);
  }

  function receiveDesktopSetup() {
    if (!isStaticWeb || location.origin !== hostedOrigin || !window.opener ||
        new URLSearchParams(location.search).get('desktop') !== '1') return;
    const opener = window.opener;
    window.addEventListener('message', function receive(event) {
      const local = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}$/.test(event.origin);
      if (!local || event.source !== opener || event.data?.type !== 'study-os-desktop-setup') return;
      window.removeEventListener('message', receive);
      desktopImport = event.data;
      if (currentView === 'schedule') renderScheduleStudio();
    });
    // The receiver validates both the opener window and loopback origin before accepting data.
    opener.postMessage({ type: 'study-os-ready' }, '*');
  }

  async function saveDesktopSetup(share) {
    if (!window.StudyCommunity.isSignedIn()) {
      if (!await window.StudyCommunity.requireProfile({ allowDemo: true, forcePrompt: true })) return;
    }
    if (cloudSyncInFlight) {
      toast('Your current sync is finishing. Try saving again in a moment.');
      return;
    }
    const data = desktopImport;
    if (!data) return;
    const snapshot = data.canvasSnapshot;
    const ws = loadWebState();
    if (data.customSchedule?.enabled) ws.customSchedule = {
      ...data.customSchedule, prefs: { ...data.customSchedule.prefs, timeeditUrl: ws.customSchedule.prefs?.timeeditUrl || '' },
    };
    if (snapshot?.courses) ws.canvasSnapshot = snapshot;
    if (!saveWebState(ws)) return;
    try { localStorage.setItem('study-os-course-suggestions', share ? 'on' : 'off'); } catch {}
    recomputeWebAnalytics();
    const synced = await syncCloudProgress({ interactive: true });
    if (synced) desktopImport = null;
    if (currentView === 'schedule') renderScheduleStudio();
    if (synced && share && snapshot?.courses?.length) {
      const known = new Set(boot.catalog.map(course => (course.code || '').toUpperCase().replace(/\s/g, '')));
      const knownIds = new Set(boot.catalog.map(course => String(course.canvasId || course.courseId?.split('-').pop() || '')));
      const candidates = snapshot.courses.filter(course => !knownIds.has(course.id) && !known.has(course.code || '--'))
        .slice(0, 60).map(({ id, name, code }) => ({ id, name, code }));
      if (candidates.length) {
        try {
          await window.StudyCommunity.proposeCourses(candidates);
          toast('New courses sent for review. Assignments stay private.');
        } catch (error) { toast(error.message || 'Could not submit course suggestions.'); }
      }
    }
  }

  function getProgressRecord(qid) {
    return boot.progress?.records?.[qid] || null;
  }

  function getLatestSavedWork(qid) {
    const rec = getProgressRecord(qid) || {};
    const out = {
      draft: typeof rec.savedDraft === 'string' ? rec.savedDraft : '',
      choice: rec.savedChoice ?? null,
      wiseflow: isRecord(rec.savedWiseflow) ? { ...rec.savedWiseflow } : {},
      checkedRubrics: Array.isArray(rec.checkedRubricIndices) ? [...rec.checkedRubricIndices] : [],
    };
    if (!isStaticWeb) return out;
    const resetMs = backupTime(rec.draftResetAt);
    const recUpdatedMs = backupTime(rec.updatedAt);
    const hasWf = Object.values(out.wiseflow).some((v) => String(v ?? '').trim() !== '');
    const needDraft = !out.draft.trim();
    const needWf = !hasWf;
    const needChoice = out.choice === null || out.choice === undefined;
    const needRubric = !out.checkedRubrics.length;
    if (!needDraft && !needWf && !needChoice && !needRubric) return out;
    const ws = loadWebState();
    for (let i = (ws.attempts || []).length - 1; i >= 0; i--) {
      const a = ws.attempts[i];
      if (!a || a.questionId !== qid) continue;
      const tMs = backupTime(a.timestamp);
      if (resetMs && tMs && tMs <= resetMs) break;
      const draftExplicitlyClearedAfter = rec.savedDraft === '' && recUpdatedMs > tMs;
      if (needDraft && !draftExplicitlyClearedAfter && typeof a.draft === 'string' && a.draft.trim() && !out.draft.trim()) {
        out.draft = a.draft;
      }
      if (
        needWf
        && isRecord(a.wiseflowAnswers)
        && Object.values(a.wiseflowAnswers).some((v) => String(v ?? '').trim() !== '')
        && !Object.values(out.wiseflow).some((v) => String(v ?? '').trim() !== '')
      ) {
        out.wiseflow = { ...a.wiseflowAnswers };
      }
      if (needChoice && a.choice !== undefined && a.choice !== null && out.choice === null) {
        out.choice = a.choice;
      }
      if (needRubric && Array.isArray(a.checkedRubricIndices) && a.checkedRubricIndices.length && !out.checkedRubrics.length) {
        out.checkedRubrics = [...a.checkedRubricIndices];
      }
      if (out.draft.trim() || Object.values(out.wiseflow).some((v) => String(v ?? '').trim() !== '') || out.choice !== null) {
        break;
      }
    }
    return out;
  }

  function effectiveDifficulty(q, rec = getProgressRecord(q?.id) || {}) {
    return coreEffectiveDifficulty(q, rec);
  }

  function effectiveDlpfc(q, rec = getProgressRecord(q?.id)) {
    return coreEffectiveDlpfc(q, rec);
  }

  const LOCAL_EXAM_RESULTS_KEY = 'study-os-exam-results-v1';

  function loadExamResultsMap() {
    if (isStaticWeb) {
      const ws = loadWebState();
      return isRecord(ws.examResults) ? ws.examResults : {};
    }
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_EXAM_RESULTS_KEY) || '{}');
      return isRecord(raw) ? raw : {};
    } catch {
      return {};
    }
  }

  function normalizeAttemptHistoryList(list) {
    if (typeof coreNormalizeAttemptHistoryList === 'function') {
      return coreNormalizeAttemptHistoryList(list);
    }
    if (!Array.isArray(list)) return [];
    const byKey = new Map();
    for (const item of list) {
      if (!isRecord(item) || !Number.isFinite(Number(item.pct))) continue;
      const pct = Math.max(0, Math.min(100, Math.round(Number(item.pct) * 10) / 10));
      const rawPct = Number.isFinite(Number(item.rawPct))
        ? Math.max(0, Math.min(100, Math.round(Number(item.rawPct) * 10) / 10))
        : pct;
      const completedAt = typeof item.completedAt === 'string' && backupTime(item.completedAt)
        ? new Date(item.completedAt).toISOString()
        : '';
      const sid = typeof item.sessionId === 'string' && item.sessionId.trim()
        ? item.sessionId.trim().slice(0, 64)
        : (completedAt || `at-${byKey.size}`);
      const clean = {
        sessionId: sid,
        completedAt,
        pct,
        rawPct,
        grade: gradeFromPct(pct)?.letter || 'F',
        earnedPts: Math.max(0, Math.round(Number(item.earnedPts || 0) * 10) / 10),
        totalPts: Math.max(0, Math.round(Number(item.totalPts || 0) * 10) / 10),
        gradedCount: Math.max(0, Math.round(Number(item.gradedCount || 0))),
        totalCount: Math.max(0, Math.round(Number(item.totalCount || 0))),
        complete: Boolean(item.complete),
        hintsUsed: Math.max(0, Math.round(Number(item.hintsUsed || 0))),
        hintedQCount: Math.max(0, Math.round(Number(item.hintedQCount || 0))),
        hintPenaltyPts: Math.max(0, Math.round(Number(item.hintPenaltyPts || 0) * 10) / 10),
        refQCount: Math.max(0, Math.round(Number(item.refQCount || 0))),
        refSec: Math.max(0, Math.round(Number(item.refSec || 0))),
        refPenaltyPts: Math.max(0, Math.round(Number(item.refPenaltyPts || 0) * 10) / 10),
        openBookExam: Boolean(item.openBookExam),
        breaksCount: Math.max(0, Math.round(Number(item.breaksCount || 0))),
        breakSec: Math.max(0, Math.round(Number(item.breakSec || 0))),
        durationSec: Math.max(0, Math.round(Number(item.durationSec || 0))),
        examStyle: item.examStyle === 'guided' ? 'guided' : 'blind',
        gradingKind: ['auto', 'rubric', 'mixed'].includes(item.gradingKind) ? item.gradingKind : 'mixed',
        ...(Number.isFinite(item.writingEstimatePct) ? { writingEstimatePct: Math.min(100, Math.max(0, item.writingEstimatePct)) } : {}),
      };
      const prev = byKey.get(sid);
      if (!prev || backupTime(clean.completedAt) >= backupTime(prev.completedAt)) {
        if (clean.writingEstimatePct == null && prev?.writingEstimatePct != null) {
          clean.writingEstimatePct = prev.writingEstimatePct;
        }
        byKey.set(sid, clean);
      }
    }
    return [...byKey.values()]
      .sort((a, b) => backupTime(b.completedAt) - backupTime(a.completedAt))
      .slice(0, 15);
  }

  function isBetterExamAttempt(candPct, candAids, prevPct, prevAids) {
    if (typeof coreIsBetterExamAttempt === 'function') {
      return coreIsBetterExamAttempt(candPct, candAids, prevPct, prevAids);
    }
    if (!Number.isFinite(prevPct) || prevPct < 0) return true;
    if (candPct > prevPct + 0.04) return true;
    if (Math.abs(candPct - prevPct) <= 0.04) {
      const ch = Number.isFinite(candAids) ? candAids : 9999;
      const ph = Number.isFinite(prevAids) ? prevAids : 9999;
      return ch <= ph;
    }
    return false;
  }

  function countExamAidUnits(hints, refQs, openBook = false) {
    if (typeof coreCountExamAidUnits === 'function') {
      return coreCountExamAidUnits(hints, refQs, openBook);
    }
    if (hints == null && refQs == null) return null;
    return Math.max(0, Number(hints || 0)) + (openBook ? 0 : Math.max(0, Number(refQs || 0)));
  }

  function inferCompletedAttempts(entry) {
    if (typeof coreInferCompletedAttempts === 'function') {
      return coreInferCompletedAttempts(entry);
    }
    if (!isRecord(entry)) return 0;
    const explicit = Number(entry.completedAttempts);
    const histComplete = Array.isArray(entry.attemptHistory)
      ? entry.attemptHistory.filter((x) => x?.complete).length
      : 0;
    if (Number.isFinite(explicit) && explicit >= 0) {
      return Math.max(Math.round(explicit), histComplete);
    }
    const g = Number(entry.gradedCount || 0);
    const t = Number(entry.totalCount || 0);
    const legacyCount = t > 0 && g >= t ? Math.max(1, Math.round(Number(entry.attemptsCount || 1))) : 0;
    return Math.max(legacyCount, histComplete);
  }

  function mergeExamResultsMaps(baseMap, incMap) {
    const base = isRecord(baseMap) ? baseMap : {};
    const inc = isRecord(incMap) ? incMap : {};
    const out = { ...base };
    let changed = 0;
    for (const [k, v] of Object.entries(inc)) {
      if (typeof k !== 'string' || !k.includes(':') || !isRecord(v)) continue;
      const cur = out[k];
      if (!cur) {
        out[k] = v;
        changed++;
        continue;
      }
      const curAt = backupTime(cur.completedAt);
      const incAt = backupTime(v.completedAt);
      const curBest = Number(cur.bestPct || 0);
      const incBest = Number(v.bestPct || 0);
      const curAids = countExamAidUnits(cur.bestHintsUsed, cur.bestRefQCount, Boolean(cur.openBookExam));
      const incAids = countExamAidUnits(v.bestHintsUsed, v.bestRefQCount, Boolean(v.openBookExam));
      const curComp = inferCompletedAttempts(cur);
      const incComp = inferCompletedAttempts(v);
      const mergedHist = normalizeAttemptHistoryList([...(cur.attemptHistory || []), ...(v.attemptHistory || [])]);
      const prevHistLen = Array.isArray(cur.attemptHistory) ? cur.attemptHistory.length : 0;
      const incClean = v.bestCleanPct == null ? -1 : Number(v.bestCleanPct);
      const curClean = cur.bestCleanPct == null ? -1 : Number(cur.bestCleanPct);
      const bestCleanPct = Math.max(curClean, incClean);
      if (
        incAt > curAt
        || isBetterExamAttempt(incBest, incAids, curBest, curAids)
        || Number(v.attemptsCount || 0) > Number(cur.attemptsCount || 0)
        || incComp > curComp
        || mergedHist.length > prevHistLen
        || bestCleanPct > curClean
      ) {
        const latest = incAt >= curAt ? v : cur;
        const incWinsBest = isBetterExamAttempt(incBest, incAids, curBest, curAids)
          && (incBest > curBest + 0.04 || (Math.abs(incBest - curBest) <= 0.04 && (incAids ?? 9999) < (curAids ?? 9999)));
        const best = incWinsBest ? v : cur;
        const bestPctVal = Math.max(curBest, incBest);
        const bestGradedCount = Math.max(
          Number(cur.bestGradedCount || cur.gradedCount || 0),
          Number(v.bestGradedCount || v.gradedCount || 0)
        );
        out[k] = {
          ...latest,
          gradedCount: bestGradedCount || latest.gradedCount,
          bestGradedCount,
          bestPct: bestPctVal,
          bestRawPct: best.bestRawPct ?? latest.bestRawPct ?? bestPctVal,
          bestGrade: (gradeFromPct(bestPctVal)?.letter) || best.bestGrade || latest.lastGrade,
          bestEarnedPts: best.bestEarnedPts ?? best.earnedPts ?? latest.earnedPts,
          bestTotalPts: best.bestTotalPts ?? best.totalPts ?? latest.totalPts,
          bestHintsUsed: best.bestHintsUsed ?? null,
          bestHintedQCount: best.bestHintedQCount ?? null,
          bestRefQCount: best.bestRefQCount ?? null,
          bestRefSec: best.bestRefSec ?? null,
          openBookExam: Boolean(best.openBookExam ?? latest.openBookExam),
          bestBreaksCount: best.bestBreaksCount ?? null,
          bestDurationSec: best.bestDurationSec ?? null,
          bestStyle: best.bestStyle || latest.lastStyle || '',
          bestAt: best.bestAt || latest.completedAt || '',
          bestCleanPct: bestCleanPct >= 0 ? bestCleanPct : null,
          bestCleanGrade: bestCleanPct >= 0 ? (gradeFromPct(bestCleanPct)?.letter || '') : '',
          bestCleanAt: incClean >= curClean && incClean >= 0 ? (v.bestCleanAt || v.completedAt || '') : (cur.bestCleanAt || ''),
          attemptsCount: Math.max(Number(cur.attemptsCount || 1), Number(v.attemptsCount || 1), mergedHist.length),
          completedAttempts: Math.max(curComp, incComp, mergedHist.filter((x) => x.complete).length),
          attemptHistory: mergedHist,
        };
        changed++;
      }
    }
    return { merged: out, changed };
  }

  function recordExamResult(courseId, collectionId, summary) {
    if (!courseId || !collectionId || !summary || !Number.isFinite(Number(summary.pct))) return null;
    if (isDevSandbox()) return null;
    const key = `${courseId}:${collectionId}`;
    const pct = Math.max(0, Math.min(100, Math.round(Number(summary.pct) * 10) / 10));
    const rawPct = Number.isFinite(Number(summary.rawPct))
      ? Math.max(0, Math.min(100, Math.round(Number(summary.rawPct) * 10) / 10))
      : pct;
    const g = gradeFromPct(pct);
    const nowIso = new Date().toISOString();
    const hintsUsed = Math.max(0, Math.round(Number(summary.hintsTotal ?? summary.hintsUsed ?? 0)));
    const hintedQCount = Math.max(0, Math.round(Number(summary.hintedQCount || 0)));
    const hintPenaltyPts = Math.max(0, Math.round(Number(summary.hintPenaltyPts || 0) * 10) / 10);
    const refQCount = Math.max(0, Math.round(Number(summary.refQCount || 0)));
    const refSec = Math.max(0, Math.round(Number(summary.refTotalSec ?? summary.refSec ?? 0)));
    const refPenaltyPts = Math.max(0, Math.round(Number(summary.refPenaltyPts || 0) * 10) / 10);
    const openBookExam = Boolean(summary.openBookExam || courseId === 'prog-3021');
    const breaksCount = Math.max(0, Math.round(Number(summary.breaksCount || 0)));
    const breakSec = Math.max(0, Math.round(Number(summary.breakSec || 0)));
    const durationSec = Math.max(0, Math.round(Number(summary.durationSec || 0)));
    const earnedPts = Math.round(Number(summary.earnedPts || 0) * 10) / 10;
    const totalPts = Math.round(Number(summary.totalPts || 0) * 10) / 10;
    const gradedCount = Math.max(0, Math.round(Number(summary.gradedCount || 0)));
    const totalCount = Math.max(0, Math.round(Number(summary.totalCount || 0)));
    const examStyle = summary.examStyle === 'guided' ? 'guided' : 'blind';
    const gradingKind = ['auto', 'rubric', 'mixed'].includes(summary.gradingKind) ? summary.gradingKind : 'mixed';
    const isComplete = Boolean(summary.complete || (totalCount > 0 && gradedCount >= totalCount));
    const isCleanSit = hintsUsed === 0 && (openBookExam || refQCount === 0);
    const sessionId = typeof summary.sessionId === 'string' && summary.sessionId.trim()
      ? summary.sessionId.trim().slice(0, 64)
      : `ses-${Date.now()}`;

    const saveInto = (map) => {
      const prev = isRecord(map[key]) ? map[key] : null;
      const prevCompleted = inferCompletedAttempts(prev);
      const prevBest = prev ? Number(prev.bestPct ?? prev.lastPct ?? -1) : -1;
      const prevBestAids = prev ? countExamAidUnits(prev.bestHintsUsed, prev.bestRefQCount, Boolean(prev.openBookExam ?? openBookExam)) : null;
      const candAids = countExamAidUnits(hintsUsed, refQCount, openBookExam);
      // Never let a partial/abandoned retake overwrite a completed full-paper personal best
      const canBeatBest = isComplete || prevCompleted === 0;
      const isNewBest = canBeatBest && isBetterExamAttempt(pct, candAids, prevBest, prevBestAids);
      const bestPct = isNewBest ? pct : prevBest;
      const bestG = gradeFromPct(bestPct);

      const prevCleanBest = prev?.bestCleanPct == null ? -1 : Number(prev.bestCleanPct);
      const isNewCleanBest = canBeatBest && isCleanSit && pct >= prevCleanBest;
      const bestCleanPct = isNewCleanBest ? pct : (prevCleanBest >= 0 ? prevCleanBest : null);
      const bestCleanGrade = bestCleanPct != null ? (gradeFromPct(bestCleanPct)?.letter || '') : '';

      const prevHist = normalizeAttemptHistoryList(prev?.attemptHistory || []);
      const hadSession = prevHist.some((x) => x.sessionId === sessionId);
      const hadSessionComplete = prevHist.some((x) => x.sessionId === sessionId && x.complete);
      const nextAttemptRec = {
        sessionId,
        completedAt: nowIso,
        pct,
        rawPct,
        grade: g.letter,
        earnedPts,
        totalPts,
        gradedCount,
        totalCount,
        complete: isComplete,
        hintsUsed,
        hintedQCount,
        hintPenaltyPts,
        refQCount,
        refSec,
        refPenaltyPts,
        openBookExam,
        breaksCount,
        breakSec,
        durationSec,
        examStyle,
        gradingKind,
        writingEstimatePct: summary.writingEstimatePct,
      };
      const attemptHistory = normalizeAttemptHistoryList([
        nextAttemptRec,
        ...prevHist.filter((x) => x.sessionId !== sessionId),
      ]);

      const prevAttempts = Number(prev?.attemptsCount || 0);
      const incAttempt = Boolean(summary.incrementAttempt) && !hadSession;
      const attemptsCount = Math.max(
        1,
        prevAttempts + (incAttempt ? 1 : prev ? 0 : 1),
        attemptHistory.length
      );
      const incComplete = isComplete && !hadSessionComplete;
      const completedAttempts = Math.max(
        prevCompleted + (incComplete ? 1 : 0),
        attemptHistory.filter((x) => x.complete).length
      );
      const bestGradedCount = Math.max(
        Number(prev?.bestGradedCount || prev?.gradedCount || 0),
        gradedCount
      );

      const entry = {
        courseId: String(courseId),
        collectionId: String(collectionId),
        openBookExam,
        lastPct: pct,
        lastRawPct: rawPct,
        lastGrade: g.letter,
        lastHintsUsed: hintsUsed,
        lastHintedQCount: hintedQCount,
        lastRefQCount: refQCount,
        lastRefSec: refSec,
        lastBreaksCount: breaksCount,
        lastDurationSec: durationSec,
        lastStyle: examStyle,
        bestPct,
        bestRawPct: isNewBest ? rawPct : (prev?.bestRawPct ?? bestPct),
        bestGrade: bestG.letter,
        bestEarnedPts: isNewBest ? earnedPts : (prev?.bestEarnedPts ?? prev?.earnedPts ?? earnedPts),
        bestTotalPts: isNewBest ? totalPts : (prev?.bestTotalPts ?? prev?.totalPts ?? totalPts),
        bestHintsUsed: isNewBest ? hintsUsed : (prev?.bestHintsUsed ?? null),
        bestHintedQCount: isNewBest ? hintedQCount : (prev?.bestHintedQCount ?? null),
        bestRefQCount: isNewBest ? refQCount : (prev?.bestRefQCount ?? null),
        bestRefSec: isNewBest ? refSec : (prev?.bestRefSec ?? null),
        bestBreaksCount: isNewBest ? breaksCount : (prev?.bestBreaksCount ?? null),
        bestDurationSec: isNewBest ? durationSec : (prev?.bestDurationSec ?? null),
        bestStyle: isNewBest ? examStyle : (prev?.bestStyle || examStyle),
        bestCleanPct,
        bestCleanGrade,
        bestCleanAt: isNewCleanBest ? nowIso : (prev?.bestCleanAt || ''),
        earnedPts,
        totalPts,
        gradedCount: Math.max(gradedCount, prevCompleted > 0 ? bestGradedCount : gradedCount),
        bestGradedCount,
        totalCount,
        gradingKind,
        attemptsCount,
        completedAttempts,
        completedAt: nowIso,
        bestAt: isNewBest ? nowIso : (prev?.bestAt || nowIso),
        attemptHistory,
      };
      map[key] = entry;
      return entry;
    };
    if (isStaticWeb) {
      const ws = loadWebState();
      if (!isRecord(ws.examResults)) ws.examResults = {};
      const saved = saveInto(ws.examResults);
      saveWebState(ws);
      queueCloudSync();
      return saved;
    }
    const localMap = loadExamResultsMap();
    const saved = saveInto(localMap);
    try { localStorage.setItem(LOCAL_EXAM_RESULTS_KEY, JSON.stringify(localMap)); } catch {}
    queueCloudSync();
    return saved;
  }

  let webStateMemCache = null;
  let webStateMemRaw = null;
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (ev) => {
      if (!ev || !ev.key || ev.key === WEB_STATE_KEY) {
        webStateMemCache = null;
        webStateMemRaw = null;
      }
    });
  }

  function loadWebState() {
    try {
      const str = localStorage.getItem(WEB_STATE_KEY) || '{}';
      if (webStateMemCache && webStateMemRaw === str) {
        return webStateMemCache;
      }
      const raw = JSON.parse(str);
      const parsed = {
        records: raw.records || {},
        attempts: Array.isArray(raw.attempts) ? raw.attempts : [],
        sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
        customSchedule: raw.customSchedule || { enabled: false, prefs: {}, blocks: [] },
        canvasSnapshot: raw.canvasSnapshot || null,
        edSnapshot: raw.edSnapshot || null,
        portalSnapshot: raw.portalSnapshot || null,
        examResults: isRecord(raw.examResults) ? raw.examResults : {},
      };
      webStateMemRaw = str;
      webStateMemCache = parsed;
      return parsed;
    } catch {
      return { records: {}, attempts: [], sessions: [], customSchedule: { enabled: false, prefs: {}, blocks: [] }, canvasSnapshot: null, edSnapshot: null, portalSnapshot: null, examResults: {} };
    }
  }

  function saveWebState(st) {
    try {
      const serialized = JSON.stringify(st);
      localStorage.setItem(WEB_STATE_KEY, serialized);
      webStateMemRaw = serialized;
      webStateMemCache = st;
      return true;
    } catch {
      toast('This browser could not save your progress. Check its storage settings.');
      return false;
    }
  }

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function backupTime(value) {
    return typeof value === 'string' ? Date.parse(value) || 0 : 0;
  }

  function restoreWebBackup(data) {
    const incomingRecords = data?.progress?.records ?? data?.records;
    if (!isRecord(incomingRecords)) throw new Error('Choose a Study-OS progress backup.');

    const ws = loadWebState();
    const incomingAttempts = Array.isArray(data.attempts) ? data.attempts.filter((row) =>
      isRecord(row) && typeof row.questionId === 'string' && backupTime(row.timestamp)
    ) : [];
    const incomingSessions = Array.isArray(data.sessions) ? data.sessions.filter((row) =>
      isRecord(row) && typeof row.sessionId === 'string' && backupTime(row.endedAt)
    ) : [];
    const lastAttempt = (attempts) => {
      const times = new Map();
      for (const row of attempts) {
        times.set(row.questionId, Math.max(times.get(row.questionId) || 0, backupTime(row.timestamp)));
      }
      return times;
    };
    const existingTimes = lastAttempt(ws.attempts);
    const incomingTimes = lastAttempt(incomingAttempts);
    const timeOf = (record, attemptTime) => Math.max(
      backupTime(record.updatedAt), backupTime(record.lastAttemptAt), attemptTime || 0
    );
    const mergedRecords = new Map(Object.entries(ws.records));
    let changed = 0;
    for (const [qid, incoming] of Object.entries(incomingRecords)) {
      if (!qid.includes(':') || !isRecord(incoming)) continue;
      const existing = mergedRecords.get(qid);
      if (!existing || timeOf(incoming, incomingTimes.get(qid)) > timeOf(existing, existingTimes.get(qid))) {
        const merged = { ...incoming };
        if (existing) {
          const incomingResetMs = backupTime(incoming.draftResetAt);
          const existingTimeMs = timeOf(existing, existingTimes.get(qid));
          if (!Array.isArray(merged.savedDraftImages) && Array.isArray(existing.savedDraftImages) && existing.savedDraftImages.length) {
            merged.savedDraftImages = existing.savedDraftImages;
          }
          if ((!merged.savedDraft || !String(merged.savedDraft).trim()) && existing.savedDraft && String(existing.savedDraft).trim() && (!incomingResetMs || incomingResetMs < existingTimeMs)) {
            merged.savedDraft = existing.savedDraft;
          }
          if (!isRecord(merged.savedWiseflow) && isRecord(existing.savedWiseflow) && (!incomingResetMs || incomingResetMs < existingTimeMs)) {
            merged.savedWiseflow = existing.savedWiseflow;
          }
        }
        mergedRecords.set(qid, merged);
        changed++;
      }
    }
    ws.records = Object.fromEntries(mergedRecords);

    function mergeHistory(existing, incoming, timeKey, identity) {
      const unique = new Map(existing.map((row) => [identity(row), row]));
      for (const row of incoming) {
        const id = identity(row);
        if (!unique.has(id)) unique.set(id, row);
      }
      return [...unique.values()].sort((a, b) => backupTime(a[timeKey]) - backupTime(b[timeKey]));
    }

    const originalAttemptCount = ws.attempts.length;
    const originalSessionCount = ws.sessions.length;
    ws.attempts = mergeHistory(ws.attempts, incomingAttempts, 'timestamp', (row) =>
      JSON.stringify([row.questionId, row.sessionId || '', backupTime(row.timestamp)])
    );
    ws.sessions = mergeHistory(ws.sessions, incomingSessions, 'endedAt', (row) => row.sessionId);

    const schedule = data.customSchedule;
    const currentSchedule = ws.customSchedule;
    const scheduleChanged = isRecord(schedule) && typeof schedule.enabled === 'boolean'
      && isRecord(schedule.prefs) && Array.isArray(schedule.blocks) && schedule.blocks.every(isRecord)
      && ((!currentSchedule.enabled && !currentSchedule.updatedAt)
        || backupTime(schedule.updatedAt) > backupTime(currentSchedule.updatedAt));
    if (scheduleChanged) {
      const mergedCompleted = {
        ...(isRecord(currentSchedule.completedEvents) ? currentSchedule.completedEvents : {}),
        ...(isRecord(schedule.completedEvents) ? schedule.completedEvents : {}),
      };
      const mergedDismissed = {
        ...(isRecord(currentSchedule.dismissedEvents) ? currentSchedule.dismissedEvents : {}),
        ...(isRecord(schedule.dismissedEvents) ? schedule.dismissedEvents : {}),
      };
      ws.customSchedule = {
        ...schedule,
        completedEvents: mergedCompleted,
        dismissedEvents: mergedDismissed,
        prefs: {
          ...schedule.prefs,
          timeeditUrl: schedule.prefs.timeeditUrl || currentSchedule.prefs?.timeeditUrl || '',
        },
      };
    } else if (isRecord(schedule)) {
      // Still merge completion/dismissal checkoffs from another device even when base plan is identical
      let statusMerged = false;
      if (isRecord(schedule.completedEvents)) {
        ws.customSchedule.completedEvents = {
          ...(isRecord(ws.customSchedule.completedEvents) ? ws.customSchedule.completedEvents : {}),
          ...schedule.completedEvents,
        };
        statusMerged = true;
      }
      if (isRecord(schedule.dismissedEvents)) {
        ws.customSchedule.dismissedEvents = {
          ...(isRecord(ws.customSchedule.dismissedEvents) ? ws.customSchedule.dismissedEvents : {}),
          ...schedule.dismissedEvents,
        };
        statusMerged = true;
      }
      if (statusMerged && !ws.customSchedule.updatedAt) {
        ws.customSchedule.updatedAt = schedule.updatedAt || new Date().toISOString();
      }
    }
    const snapshot = data.canvasSnapshot;
    const canvasChanged = snapshot && Array.isArray(snapshot.courses) &&
      backupTime(snapshot.syncedAt) > backupTime(ws.canvasSnapshot?.syncedAt);
    if (canvasChanged) ws.canvasSnapshot = snapshot;
    const edSnap = data.edSnapshot;
    const edChanged = edSnap && (Array.isArray(edSnap.threads) || Array.isArray(edSnap.courses)) &&
      backupTime(edSnap.syncedAt) > backupTime(ws.edSnapshot?.syncedAt);
    if (edChanged) ws.edSnapshot = edSnap;
    const portalSnap = data.portalSnapshot;
    const portalChanged = portalSnap && (
      Array.isArray(portalSnap.courses) || Array.isArray(portalSnap.events) ||
      Array.isArray(portalSnap.deadlines) || Array.isArray(portalSnap.pastExamLinks) ||
      Array.isArray(portalSnap.examLogistics)
    ) && backupTime(portalSnap.syncedAt) > backupTime(ws.portalSnapshot?.syncedAt);
    if (portalChanged) ws.portalSnapshot = portalSnap;
    const addedSets = Array.isArray(data.customSets)
      ? (window.StudySets?.mergeFromCloud?.(data.customSets) || 0)
      : 0;
    const screenMerged = isRecord(data.screenHistory)
      ? (window.StudyUI?.workClock?.mergeScreenHistory?.(data.screenHistory) || 0)
      : 0;
    const telemetryMerged = isRecord(data.telemetryByDevice)
      ? (window.StudyUI?.workClock?.mergeTelemetryByDevice?.(data.telemetryByDevice) || 0)
      : 0;
    const examResMerge = isRecord(data.examResults)
      ? mergeExamResultsMaps(ws.examResults, data.examResults)
      : { merged: ws.examResults || {}, changed: 0 };
    ws.examResults = examResMerge.merged;
    if (!isStaticWeb && isRecord(data.examResults)) {
      const localMerge = mergeExamResultsMaps(loadExamResultsMap(), data.examResults);
      try { localStorage.setItem(LOCAL_EXAM_RESULTS_KEY, JSON.stringify(localMerge.merged)); } catch {}
    }
    const loggedGradesMerged = isRecord(data.loggedGrades)
      ? (window.StudyGradesMetrics?.mergeLoggedGrades?.(data.loggedGrades) || 0)
      : 0;
    if (!saveWebState(ws)) return '';

    const restored = [
      changed ? `${changed} progress records` : '',
      ws.attempts.length > originalAttemptCount ? `${ws.attempts.length - originalAttemptCount} attempts` : '',
      ws.sessions.length > originalSessionCount ? `${ws.sessions.length - originalSessionCount} sessions` : '',
      scheduleChanged ? 'your schedule' : '',
      canvasChanged ? 'Canvas deadlines' : '',
      edChanged ? 'Ed Discussion posts' : '',
      portalChanged ? 'BI Portal events & upcoming courses' : '',
      addedSets ? `${addedSets} study set${addedSets === 1 ? '' : 's'}` : '',
      (screenMerged || telemetryMerged) ? 'Oslo telemetry history' : '',
      examResMerge.changed ? `${examResMerge.changed} exam grade${examResMerge.changed === 1 ? '' : 's'}` : '',
      loggedGradesMerged ? `${loggedGradesMerged} official grade${loggedGradesMerged === 1 ? '' : 's'}` : '',
    ].filter(Boolean);
    return restored.length ? `Restored ${restored.join(', ')}.` : 'This backup contains no newer study data.';
  }

  function calibratedParSec(q, profile = 'learning') {
    if (typeof coreCalibratedParSec === 'function') {
      return coreCalibratedParSec(q, profile);
    }
    if (!q) return 90;
    const prof = profile === 'exam' ? 'exam' : 'learning';
    const rawLearnSec = Math.max(20, Math.round((Number(q.pacing?.learning?.target) || (q.kind === 'mcq' ? 2 : 6)) * 60));
    const rawExamSec = q.pacing?.exam?.target ? Math.max(20, Math.round(Number(q.pacing.exam.target) * 60)) : 0;

    if (q.kind === 'mcq') {
      const tier = effectiveDlpfc(q).tier;
      const textLen = (q.contextMarkdown?.length || 0)
        + (q.promptMarkdown?.length || 0)
        + (Array.isArray(q.options) ? q.options.join(' ').length : 0);
      const extraCap = tier === 1 ? 25 : tier === 2 ? 35 : 45;
      const extra = Math.min(extraCap, Math.round(Math.max(0, textLen - 160) / 14));
      const baseLearn = tier === 1 ? 50 : tier === 2 ? 80 : 120;
      const maxLearn = tier === 1 ? 85 : tier === 2 ? 135 : 190;
      const learnSec = Math.min(rawLearnSec, maxLearn, baseLearn + extra);
      if (prof === 'exam') {
        const examTarget = Math.max(30, Math.round(learnSec * 0.72));
        return rawExamSec ? Math.min(rawExamSec, examTarget) : examTarget;
      }
      return learnSec;
    }

    if (prof === 'exam') {
      const scaled = rawExamSec && rawExamSec < rawLearnSec * 0.92
        ? Math.round(rawExamSec * 0.65)
        : Math.round(rawLearnSec * 0.58);
      return Math.min(360, Math.max(45, scaled));
    }
    return Math.min(420, Math.max(60, Math.round(rawLearnSec * 0.62)));
  }

  function isAutoGradedAttempt(a) {
    if (typeof coreIsAutoGradedAttempt === 'function') {
      return coreIsAutoGradedAttempt(a);
    }
    if (typeof a?.autoGraded === 'boolean') return a.autoGraded;
    const k = String(a?.kind || '').toLowerCase();
    return k === 'mcq' || k === 'wiseflow' || k === 'flowmulti';
  }

  function computeWeightedUpi(attempts, focusDensity = 0.9) {
    if (typeof coreComputeWeightedUpi === 'function') {
      return coreComputeWeightedUpi(attempts, focusDensity);
    }
    if (!Array.isArray(attempts) || !attempts.length) return null;
    const fd = Math.max(0, Math.min(1, Number(focusDensity) || 0.9));
    let weightedSum = 0;
    let totalW = 0;
    for (const a of attempts) {
      const auto = isAutoGradedAttempt(a);
      const w = auto ? 1.0 : 0.45; // Conservative weight on self-graded written tasks
      const qAcc = Math.max(0, Math.min(1, Number(a.qualityAccuracy || 0)));
      const prCap = auto ? 1.35 : 1.0;
      const pr = Math.max(0, Math.min(prCap, Number(a.paceRatio || 0)));
      const tier = Number(a.dlpfcTier || (a.kind === 'mcq' ? 1 : 2));
      const tierMult = tier === 3 ? 1.22 : tier === 1 ? 0.85 : 1.0; // Reward selecting Hard
      const examMult = a.profile === 'exam' ? 1.08 : 1.0; // Reward Exam Par timing
      const score = Math.min(150, 100 * (0.45 * qAcc + 0.35 * pr + 0.2 * fd) * tierMult * examMult);
      weightedSum += w * score;
      totalW += w;
    }
    return totalW > 0 ? Math.round(weightedSum / totalW) : null;
  }

  const LOCAL_SCHED_STATUS_KEY = 'study-os-local-sched-status-v1';
  const sandboxSchedCompleted = new Map();
  const sandboxSchedDismissed = new Set();
  const hydratedBlockCache = new Map(); // eventId -> { count, estMin, questionIds, topicIds, topicLabel }

  function recomputeWebAnalytics() {
    hydratedBlockCache.clear();
    const ws = loadWebState();
    const records = ws.records || {};
    const attempts = ws.attempts || [];
    const courseProgress = {};
    const qTierLookup = {};
    for (const c of boot.catalog || []) {
      const tIds = c.tierQuestionIds || null;
      const byTier = {
        '1': { total: tIds ? tIds['1'].length : Number(c.lowDlpfcCount || 0), done: 0, revisit: 0, in_progress: 0, dueFsrs: 0 },
        '2': { total: tIds ? tIds['2'].length : Number(c.medDlpfcCount || 0), done: 0, revisit: 0, in_progress: 0, dueFsrs: 0 },
        '3': { total: tIds ? tIds['3'].length : Number(c.highDlpfcCount || 0), done: 0, revisit: 0, in_progress: 0, dueFsrs: 0 },
      };
      if (tIds) {
        for (const t of ['1', '2', '3']) {
          for (const qid of tIds[t] || []) qTierLookup[qid] = t;
        }
      } else if (bankCache[c.courseId]?.questions) {
        for (const q of bankCache[c.courseId].questions) {
          qTierLookup[q.id] = String(effectiveDlpfc(q).tier);
        }
      }
      courseProgress[c.courseId] = {
        total: c.questionCount || 0,
        done: 0,
        revisit: 0,
        in_progress: 0,
        dueFsrs: 0,
        byTier,
      };
    }
    const nowIso = new Date().toISOString();
    for (const [qid, rec] of Object.entries(records)) {
      const cid = qid.split(':')[0];
      if (!courseProgress[cid]) continue;
      const tierStr = qTierLookup[qid] || (rec.dlpfcTier ? String(rec.dlpfcTier) : '');
      const tb = tierStr && courseProgress[cid].byTier[tierStr];
      if (rec.status === 'done') {
        courseProgress[cid].done++;
        if (tb) tb.done++;
      } else if (rec.status === 'revisit') {
        courseProgress[cid].revisit++;
        if (tb) tb.revisit++;
      } else if (rec.status === 'in_progress') {
        courseProgress[cid].in_progress++;
        if (tb) tb.in_progress++;
      }
      if (isFsrsDue(rec.fsrs, nowIso)) {
        courseProgress[cid].dueFsrs++;
        if (tb) tb.dueFsrs++;
      }
    }
    const n = attempts.length;
    const avgAcc = n ? attempts.reduce((s, a) => s + Number(a.qualityAccuracy || 0), 0) / n : null;
    const beatRate = n ? attempts.filter((a) => a.beatAi).length / n : null;
    const paceList = attempts.filter((a) => Number.isFinite(Number(a.paceRatio)) && Number(a.paceRatio) > 0);
    const avgPaceRatio = paceList.length
      ? Math.round((paceList.reduce((s, a) => s + Number(a.paceRatio), 0) / paceList.length) * 100) / 100
      : null;
    const upi = computeWeightedUpi(attempts, 0.9);

    const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo' });
    const osloHourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Oslo', hour: '2-digit', hourCycle: 'h23' });
    const today = dayFormat.format(new Date());
    const toOsloDay = (ts) => {
      const d = new Date(ts);
      return Number.isNaN(d.getTime()) ? '' : dayFormat.format(d);
    };
    const toOsloSlot = (ts) => {
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) return '';
      const h = Number(osloHourFmt.format(d));
      if (h >= 6 && h < 12) return 'morning_06_12';
      if (h >= 12 && h < 17) return 'afternoon_12_17';
      if (h >= 17 && h < 23) return 'evening_17_23';
      return 'night_23_06';
    };
    const attemptTier = (a) => {
      if (typeof coreResolveAttemptTier === 'function') return coreResolveAttemptTier(a, qTierLookup);
      const raw = Number(a.dlpfcTier || qTierLookup[a.questionId] || (a.kind === 'mcq' ? 1 : 2));
      return Math.min(3, Math.max(1, Number.isFinite(raw) ? raw : 2));
    };
    const attemptAdjUnits = (a) => {
      if (typeof coreComputeAttemptAdjustedUnits === 'function') return coreComputeAttemptAdjustedUnits(a, qTierLookup);
      const tier = attemptTier(a);
      const tierW = tier === 3 ? 1.35 : tier === 1 ? 0.75 : 1.0;
      const parSec = Math.max(45, Number(a.aiParSec || a.parSec || (a.kind === 'mcq' ? 90 : 300)));
      const qAcc = Math.max(0.3, Math.min(1, Number(a.qualityAccuracy ?? 0.8)));
      return (parSec / 180) * tierW * qAcc;
    };

    const byCourseBuckets = {};
    const byCourseTierBuckets = {};
    const byDlpfcBuckets = {};
    const byKindBuckets = {};
    const bySlotBuckets = {};
    const dayMap = new Map();
    const ensureDay = (dayKey) => {
      let row = dayMap.get(dayKey);
      if (!row) {
        row = {
          day: dayKey,
          isToday: dayKey === today,
          activeSec: 0,
          highSec: 0,
          medSec: 0,
          lowSec: 0,
          screenSec: 0,
          offScreenSec: 0,
          attempts: [],
          adjustedUnits: 0,
          byCourseSec: {},
        };
        dayMap.set(dayKey, row);
      }
      return row;
    };

    // Ensure at least the last 14 Oslo days exist on the timeline
    for (let i = 13; i >= 0; i--) {
      ensureDay(dayFormat.format(new Date(Date.now() - i * 86_400_000)));
    }

    const qTopicLookup = {};
    for (const c of boot.catalog || []) {
      for (const ts of c.topicStats || []) {
        for (const qid of ts.questionIds || []) {
          qTopicLookup[qid] = { courseId: c.courseId, topicId: String(ts.id) };
        }
      }
    }
    const topicAttemptSec = {};
    const topicAttempts = {};

    for (const a of attempts) {
      const cid = a.courseId || String(a.questionId || '').split(':')[0];
      const tier = attemptTier(a);
      const kind = String(a.kind || 'written').toLowerCase();
      const slot = toOsloSlot(a.timestamp);
      const dk = toOsloDay(a.timestamp);
      if (cid) {
        (byCourseBuckets[cid] = byCourseBuckets[cid] || []).push(a);
        const ctKey = `${cid}:${tier}`;
        (byCourseTierBuckets[ctKey] = byCourseTierBuckets[ctKey] || []).push(a);
      }
      const tierKey = tier === 3 ? 'high_3' : tier === 1 ? 'low_1' : 'med_2';
      (byDlpfcBuckets[tierKey] = byDlpfcBuckets[tierKey] || []).push(a);
      (byKindBuckets[kind] = byKindBuckets[kind] || []).push(a);
      if (slot) (bySlotBuckets[slot] = bySlotBuckets[slot] || []).push(a);

      const sec = Math.max(0, Number(a.activeSec || 0));
      const tInfo = qTopicLookup[a.questionId] || (cid && a.topicId != null ? { courseId: cid, topicId: String(a.topicId) } : null);
      if (tInfo) {
        const tk = `${tInfo.courseId}::${tInfo.topicId}`;
        topicAttemptSec[tk] = (topicAttemptSec[tk] || 0) + sec;
        (topicAttempts[tk] = topicAttempts[tk] || []).push(a);
      }

      if (dk) {
        const dr = ensureDay(dk);
        dr.attempts.push(a);
        dr.activeSec += sec;
        if (tier === 3) dr.highSec += sec;
        else if (tier === 1) dr.lowSec += sec;
        else dr.medSec += sec;
        dr.adjustedUnits += attemptAdjUnits(a);
        if (cid) dr.byCourseSec[cid] = (dr.byCourseSec[cid] || 0) + sec;
      }
    }

    // Fold session timing & away time into Oslo days
    const sessionDayActive = {};
    const sessionDayAway = {};
    for (const sess of ws.sessions || []) {
      const dk = toOsloDay(sess.endedAt || sess.startedAt);
      if (!dk) continue;
      sessionDayActive[dk] = (sessionDayActive[dk] || 0) + Math.max(0, Number(sess.activeSec || 0));
      sessionDayAway[dk] = (sessionDayAway[dk] || 0) + Math.max(0, Number(sess.awaySec || 0));
      ensureDay(dk);
    }

    // Fold live & historical Oslo screen time + multi-device additive Telemetry Ledger from workClock
    const screenHist = window.StudyUI?.workClock?.getScreenHistory?.() || {};
    const telSummary = window.StudyUI?.workClock?.getTelemetrySummary?.() || null;
    const telByDay = telSummary?.byDay || {};
    for (const [dk, td] of Object.entries(telByDay)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dk) || !td) continue;
      const dr = ensureDay(dk);
      dr.telemetry = td;
      const telTracked = (td.solvingSec || 0) + (td.readingSec || 0) + (td.appBrowseSec || 0) + (td.afkIdleSec || 0) + (td.extStudySec || 0) + (td.extDistractSec || 0);
      const telProd = (td.solvingSec || 0) + (td.readingSec || 0) + (td.extStudySec || 0);
      if (telTracked >= 60) {
        dr.hasScreenLog = true;
        dr.hasVerifiableLedger = true;
        dr.screenSec = Math.max(dr.screenSec, telTracked);
        dr.offScreenSec = Math.max(dr.offScreenSec, (td.awaySec || 0) + (td.breakSec || 0));
      }
      if (telProd > (dr.liveActiveSec || 0) && dk === today) {
        dr.liveActiveSec = Math.max(dr.liveActiveSec || 0, telProd);
      }
      // Sync live per-course seconds so Today's Hours Worked Breakdown matches KPIs
      if (td.courseSec && typeof td.courseSec === 'object') {
        for (const [cid, cSec] of Object.entries(td.courseSec)) {
          if (Number(cSec) > (dr.byCourseSec[cid] || 0)) {
            dr.byCourseSec[cid] = Number(cSec);
          }
        }
      }
    }
    for (const [dk, sh] of Object.entries(screenHist)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dk)) continue;
      const dr = ensureDay(dk);
      // Only use legacy screenHist.screenSec when the verifiable 5m telemetry ledger is NOT present for this day
      // (prevents old phantom banked-wave screenSec from overriding real browse/idle buckets)
      if (!dr.hasVerifiableLedger) {
        dr.screenSec = Math.max(dr.screenSec, Number(sh?.screenSec || 0));
        dr.hasScreenLog = dr.hasScreenLog || Number(sh?.screenSec || 0) >= 60;
      }
      dr.offScreenSec = Math.max(dr.offScreenSec, Number(sh?.offScreenSec || 0));
    }

    const dailySeries = [...dayMap.values()]
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((dr) => {
        const sessAct = sessionDayActive[dr.day] || 0;
        const sessAway = sessionDayAway[dr.day] || 0;
        // Only credit session activeSec when backed by actual attempts on that day (prevents empty/idle sessions fabricating hours)
        const verifiedSessAct = dr.activeSec > 0 ? Math.min(sessAct, dr.activeSec + 1800) : 0;
        const effActiveSec = Math.max(dr.activeSec, dr.liveActiveSec || 0, verifiedSessAct);
        const td = dr.telemetry || null;
        const rec = typeof coreReconcileDayEfficiency === 'function'
          ? coreReconcileDayEfficiency({
              activeSec: effActiveSec,
              screenSec: dr.screenSec,
              sessAwaySec: sessAway,
              hasScreenLog: dr.hasScreenLog,
              telemetry: td,
            })
          : (() => {
              const telProd = td ? ((td.solvingSec || 0) + (td.readingSec || 0) + (td.extStudySec || 0)) : 0;
              const drift = td ? ((td.appBrowseSec || 0) + (td.afkIdleSec || 0) + (td.extDistractSec || 0)) : 0;
              const telTracked = telProd + drift;
              const prod = Math.max(telProd, effActiveSec);
              const hasReal = Boolean(dr.hasScreenLog || sessAway > 0 || telTracked >= 60);
              const awayFallback = dr.screenSec === 0 && telTracked === 0 ? sessAway : 0;
              const scrSec = hasReal ? Math.max(dr.screenSec, telTracked, prod + drift + awayFallback) : prod;
              return {
                reconciledProdSec: prod,
                reconciledScreenSec: scrSec,
                hasRealScreen: hasReal,
                efficiencyPct: hasReal && scrSec >= 30 ? Math.min(100, Math.round((prod / scrSec) * 100)) : null,
              };
            })();
        const activeMin = Math.round((rec.reconciledProdSec / 60) * 10) / 10;
        const screenMin = Math.round((rec.reconciledScreenSec / 60) * 10) / 10;
        const offScreenMin = Math.round((Math.max(dr.offScreenSec, sessAway) / 60) * 10) / 10;
        const hasRealScreen = rec.hasRealScreen;
        // Honest Focus Efficiency: reconciles verified work with tab drift, NEVER fabricates past days without screen logs
        const efficiencyPct = rec.efficiencyPct;
        const arr = dr.attempts;
        const pArr = arr.filter((a) => Number.isFinite(Number(a.paceRatio)) && Number(a.paceRatio) > 0);
        const byCourseMin = Object.fromEntries(
          Object.entries(dr.byCourseSec).map(([cid, s]) => [cid, Math.round((s / 60) * 10) / 10])
        );
        return {
          day: dr.day,
          isToday: dr.isToday,
          activeMin,
          highMin: Math.round((dr.highSec / 60) * 10) / 10,
          medMin: Math.round((dr.medSec / 60) * 10) / 10,
          lowMin: Math.round((dr.lowSec / 60) * 10) / 10,
          screenMin,
          offScreenMin,
          hasScreenLog: hasRealScreen,
          efficiencyPct,
          telemetry: td,
          attempts: arr.length,
          adjustedUnits: Math.round(dr.adjustedUnits * 10) / 10,
          avgPaceRatio: pArr.length ? Math.round((pArr.reduce((s, a) => s + Number(a.paceRatio), 0) / pArr.length) * 100) / 100 : null,
          upi: arr.length ? computeWeightedUpi(arr, 0.9) : null,
          accuracyPct: arr.length ? Math.round((arr.reduce((s, a) => s + Number(a.qualityAccuracy || 0), 0) / arr.length) * 100) : null,
          byCourseMin,
        };
      });

    const summarizeBucket = (arr) => {
      if (typeof coreSummarizeAttemptBucket === 'function') {
        return coreSummarizeAttemptBucket(arr, qTierLookup, 0.9);
      }
      const totalSec = arr.reduce((s, a) => s + Math.max(0, Number(a.activeSec || 0)), 0);
      const pArr = arr.filter((a) => Number.isFinite(Number(a.paceRatio)) && Number(a.paceRatio) > 0);
      return {
        count: arr.length,
        avgAccuracy: arr.reduce((s, a) => s + Number(a.qualityAccuracy || 0), 0) / arr.length,
        beatAiRate: arr.filter((a) => a.beatAi).length / arr.length,
        avgPaceRatio: pArr.length ? Math.round((pArr.reduce((s, a) => s + Number(a.paceRatio), 0) / pArr.length) * 100) / 100 : null,
        totalActiveMinutes: Math.round(totalSec / 60),
        adjustedUnits: Math.round(arr.reduce((s, a) => s + attemptAdjUnits(a), 0) * 10) / 10,
        upi: computeWeightedUpi(arr, 0.9),
      };
    };
    const byCourse = Object.fromEntries(Object.entries(byCourseBuckets).map(([k, arr]) => [k, summarizeBucket(arr)]));
    const byCourseTier = Object.fromEntries(Object.entries(byCourseTierBuckets).map(([k, arr]) => [k, summarizeBucket(arr)]));
    const byDlpfcTier = Object.fromEntries(Object.entries(byDlpfcBuckets).map(([k, arr]) => [k, summarizeBucket(arr)]));
    const byKind = Object.fromEntries(Object.entries(byKindBuckets).map(([k, arr]) => [k, summarizeBucket(arr)]));
    const byTimeSlot = Object.fromEntries(Object.entries(bySlotBuckets).map(([k, arr]) => [k, summarizeBucket(arr)]));

    const last7Set = new Set();
    const prev7Set = new Set();
    for (let i = 0; i < 7; i++) {
      last7Set.add(dayFormat.format(new Date(Date.now() - i * 86_400_000)));
      prev7Set.add(dayFormat.format(new Date(Date.now() - (i + 7) * 86_400_000)));
    }
    const last7Attempts = attempts.filter((a) => last7Set.has(toOsloDay(a.timestamp)));
    const prev7Attempts = attempts.filter((a) => prev7Set.has(toOsloDay(a.timestamp)));
    const last7ActiveMin = Math.round(
      dailySeries.filter((d) => last7Set.has(d.day)).reduce((s, d) => s + d.activeMin, 0)
    );
    const last7Adj = Math.round(last7Attempts.reduce((s, a) => s + attemptAdjUnits(a), 0) * 10) / 10;
    const prev7Adj = Math.round(prev7Attempts.reduce((s, a) => s + attemptAdjUnits(a), 0) * 10) / 10;

    // Streak in Oslo days
    const streakDays = typeof coreComputeOsloStreakDays === 'function'
      ? coreComputeOsloStreakDays(dayMap, Date.now(), 60, 'Europe/Oslo')
      : (() => {
          let days = 0;
          for (let i = 0; i < 60; i++) {
            const dk = dayFormat.format(new Date(Date.now() - i * 86_400_000));
            const dr = dayMap.get(dk);
            if (dr && (dr.attempts.length > 0 || dr.activeSec >= 180)) {
              days++;
            } else if (i > 0) {
              break;
            }
          }
          return days;
        })();

    const todayRow = dayMap.get(today);
    const todaySeriesRow = dailySeries.find((d) => d.isToday) || null;
    const todayAttempts = todayRow ? todayRow.attempts : [];
    const todayMin = todaySeriesRow ? Math.round(todaySeriesRow.activeMin) : Math.round((todayRow?.activeSec || 0) / 60);
    const todayHighMinutes = (todayRow?.highSec || 0) / 60;
    const todayMedMinutes = (todayRow?.medSec || 0) / 60;
    const todayLowMinutes = (todayRow?.lowSec || 0) / 60;
    const todaySessions = (ws.sessions || []).filter((session) => toOsloDay(session.endedAt) === today);

    // Check-in subjective-to-UPI correlations (when 3+ check-in sessions exist)
    const correlations = typeof coreComputeCheckInCorrelations === 'function'
      ? coreComputeCheckInCorrelations(ws.sessions || [])
      : (() => {
          const checkedSessions = (ws.sessions || []).filter((s) => s?.checkIn && Number.isFinite(Number(s.upi)));
          const out = [];
          if (checkedSessions.length >= 3) {
            for (const [field, label] of [['focus', 'Focus Rating ↔ Session UPI'], ['energy', 'Energy Level ↔ Session UPI'], ['startInertia', 'Start Inertia ↔ Session UPI']]) {
              const hi = checkedSessions.filter((s) => Number(s.checkIn[field] || 0) >= 4);
              const lo = checkedSessions.filter((s) => Number(s.checkIn[field] || 0) > 0 && Number(s.checkIn[field]) <= 2);
              if (hi.length && lo.length) {
                const avgHi = Math.round(hi.reduce((sum, s) => sum + Number(s.upi), 0) / hi.length);
                const avgLo = Math.round(lo.reduce((sum, s) => sum + Number(s.upi), 0) / lo.length);
                const diff = avgHi - avgLo;
                out.push({
                  label,
                  summary: `High (${avgHi} UPI) vs Low (${avgLo} UPI) → ${diff >= 0 ? '+' : ''}${diff} UPI impact across ${hi.length + lo.length} sessions.`,
                });
              }
            }
          }
          return out;
        })();

    // Topic Coverage & Hours Worked vs AI-Par Recommended Hours Before Exam
    const topicMatrix = typeof coreBuildTopicMasteryMatrix === 'function'
      ? coreBuildTopicMasteryMatrix(boot.catalog || [], records, topicAttemptSec, topicAttempts)
      : (() => {
          const matrix = {};
          for (const c of boot.catalog || []) {
            const statsList = Array.isArray(c.topicStats) && c.topicStats.length
              ? c.topicStats
              : (c.topics || []).map((t) => ({
                  id: String(t.id),
                  title: t.title || `Topic ${t.id}`,
                  questionCount: Math.max(1, Math.round((c.questionCount || 10) / Math.max(1, (c.topics || []).length))),
                  parMinutes: Math.max(20, Math.round(((c.questionCount || 10) * 3.5) / Math.max(1, (c.topics || []).length))),
                  questionIds: [],
                }));
            matrix[c.courseId] = statsList.map((ts, orderIdx) => {
              const tid = String(ts.id);
              const qIds = Array.isArray(ts.questionIds) ? ts.questionIds : [];
              let doneCount = 0;
              let revisitCount = 0;
              let recordCreditMin = 0;
              const avgQParMin = ts.questionCount > 0 ? (Number(ts.parMinutes) || 20) / ts.questionCount : 3;
              const attemptedQids = new Set((topicAttempts[`${c.courseId}::${tid}`] || []).map((a) => a.questionId));
              for (const qid of qIds) {
                const rec = records[qid];
                if (!rec) continue;
                if (rec.status === 'done') {
                  doneCount++;
                  if (!attemptedQids.has(qid)) recordCreditMin += avgQParMin * 0.85;
                } else if (rec.status === 'revisit') {
                  revisitCount++;
                }
              }
              const tk = `${c.courseId}::${tid}`;
              const tAtts = topicAttempts[tk] || [];
              const workedMin = Math.round(((topicAttemptSec[tk] || 0) / 60 + recordCreditMin) * 10) / 10;
              const recommendedMin = Math.max(15, Math.round(Number(ts.parMinutes) || 20));
              const ratioToPar = recommendedMin > 0 ? workedMin / recommendedMin : 0;
              const totalCount = Math.max(1, Number(ts.questionCount) || qIds.length || 1);
              const coveragePct = Math.min(100, Math.round((doneCount / totalCount) * 100));
              const tPaceArr = tAtts.filter((a) => Number.isFinite(Number(a.paceRatio)) && Number(a.paceRatio) > 0);
              const avgTopicPace = tPaceArr.length
                ? Math.round((tPaceArr.reduce((s, a) => s + Number(a.paceRatio), 0) / tPaceArr.length) * 100) / 100
                : null;
              const avgTopicAcc = tAtts.length
                ? tAtts.reduce((s, a) => s + Number(a.qualityAccuracy || 0), 0) / tAtts.length
                : null;
              const status = (ratioToPar >= 0.72 || coveragePct >= 75) && (avgTopicAcc == null || avgTopicAcc >= 0.72) && revisitCount <= 1
                ? 'ready'
                : (ratioToPar >= 0.3 || coveragePct >= 30)
                ? 'building'
                : 'lacking';
              return {
                id: tid,
                order: orderIdx,
                title: ts.title || `Topic ${tid}`,
                workedMin,
                recommendedMin,
                ratioToPar,
                doneCount,
                totalCount,
                revisitCount,
                coveragePct,
                avgPaceRatio: avgTopicPace,
                avgAccuracy: avgTopicAcc,
                status,
              };
            });
          }
          return matrix;
        })();

    const verification = typeof coreClassifyVerificationTiers === 'function'
      ? coreClassifyVerificationTiers(attempts)
      : (() => {
          const out = { auto_graded: 0, ide_verified: 0, self_verified: 0, fast_flag: 0 };
          for (const a of attempts) {
            const vt = a.verificationTier || (
              isAutoGradedAttempt(a)
                ? 'auto_graded'
                : a.source === 'ide_companion'
                ? 'ide_verified'
                : (Number(a.activeSec || 0) > 0 && Number(a.aiParSec || 0) >= 120 && Number(a.activeSec) < Number(a.aiParSec) * 0.12)
                ? 'fast_flag'
                : 'self_verified'
            );
            out[vt] = (out[vt] || 0) + 1;
          }
          return out;
        })();

    boot.progress = { records };
    boot.recentSessions = (ws.sessions || []).slice(-25).reverse();
    boot.analytics = {
      totalAttempts: n,
      totalSessions: (ws.sessions || []).length,
      totalXp: n * 20,
      streakDays,
      verification,
      telemetrySummary: telSummary,
      overall: { count: n, avgAccuracy: avgAcc, beatAiRate: beatRate, avgPaceRatio, upi },
      last7Days: {
        upi: last7Attempts.length ? computeWeightedUpi(last7Attempts, 0.9) : null,
        prev7Upi: prev7Attempts.length ? computeWeightedUpi(prev7Attempts, 0.9) : null,
        totalActiveMinutes: last7ActiveMin,
        attempts: last7Attempts.length,
        adjustedUnits: last7Adj,
        prevAdjustedUnits: prev7Adj,
      },
      today: {
        count: todayAttempts.length,
        totalActiveMinutes: todayMin,
        liveActiveSec: Math.max(todayRow?.liveActiveSec || 0, Math.round((todaySeriesRow?.activeMin || 0) * 60)),
        screenMin: todaySeriesRow?.screenMin ?? 0,
        efficiencyPct: todaySeriesRow?.efficiencyPct ?? null,
      },
      dlpfcBudget: {
        todayHighMinutes,
        todayMedMinutes,
        todayLowMinutes,
        remainingHighMinutes: Math.max(0, 270 - todayHighMinutes),
        todayAwayMinutes: todaySessions.reduce((sum, session) => sum + Number(session.awaySec || 0), 0) / 60,
        todayFocusSwitches: todaySessions.reduce((sum, session) => sum + Number(session.focusSwitchCount || 0), 0),
      },
      courseProgress,
      subgroups: { byCourse, byCourseTier, byDlpfcTier, byKind, byTimeSlot },
      correlations,
      dailySeries,
      topicMatrix,
    };
    if (ws.customSchedule?.enabled && ws.customSchedule.blocks?.length) {
      const completedFromSessions = new Map();
      for (const sess of ws.sessions || []) {
        if (!sess?.calendarEventId) continue;
        if (Number(sess.reviewedCount || 0) > 0 || Number(sess.activeSec || 0) >= 60) {
          completedFromSessions.set(sess.calendarEventId, {
            at: sess.endedAt || sess.startedAt || nowIso,
            method: 'session',
          });
        }
      }
      const savedCompleted = isRecord(ws.customSchedule.completedEvents) ? ws.customSchedule.completedEvents : {};
      const savedDismissed = isRecord(ws.customSchedule.dismissedEvents) ? ws.customSchedule.dismissedEvents : {};
      const at = Date.parse(nowIso);
      boot.calendar = {
        updatedAt: ws.customSchedule.updatedAt || nowIso,
        source: ws.customSchedule.source || 'browser_schedule',
        estimate: ws.customSchedule.estimate || null,
        blocks: ws.customSchedule.blocks.map((block) => {
          const { timingState, startMs: start, endMs: end } = computeBlockTimingState(block, at, false);
          const compInfo = savedCompleted[block.eventId] || completedFromSessions.get(block.eventId) || null;
          const completed = Boolean(compInfo) || Boolean(block.completed);
          const completedAt = compInfo?.at || block.completedAt || '';
          const completedEarly = Boolean(
            completed && (compInfo?.early || (completedAt && Number.isFinite(start) && Date.parse(completedAt) < start))
          );
          const dismissed = !completed && Boolean(savedDismissed[block.eventId]);
          const isDebt = isBlockStudyDebt(block, timingState, completed, dismissed, end, at, SCHED_DEBT_WINDOW_MS);
          return { ...block, timingState, completed, completedAt, completedEarly, dismissed, isDebt };
        }),
      };
      boot.scheduleConfig = {
        enabled: true,
        source: ws.customSchedule.source || 'browser_schedule',
        prefs: ws.customSchedule.prefs || {},
        estimate: ws.customSchedule.estimate || null,
        aiSummary: ws.customSchedule.aiSummary || '',
        modelLabel: ws.customSchedule.modelLabel || '',
      };
    } else {
      boot.calendar = { source: 'static_web', blocks: [] };
      boot.scheduleConfig = { enabled: false, prefs: ws.customSchedule?.prefs || {} };
    }
  }

  // ---------------------------------------------------------------------------
  // SCHEDULED QUEUE: CLEAR METADATA, EARLY COMPLETION & ROLLOVER STUDY DEBT
  // ---------------------------------------------------------------------------
  function readLocalSchedStatus() {
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_SCHED_STATUS_KEY) || '{}');
      return {
        completed: isRecord(raw.completed) ? raw.completed : {},
        dismissed: isRecord(raw.dismissed) ? raw.dismissed : {},
      };
    } catch {
      return { completed: {}, dismissed: {} };
    }
  }

  function writeLocalSchedStatus(data) {
    try { localStorage.setItem(LOCAL_SCHED_STATUS_KEY, JSON.stringify(data)); } catch {}
  }

  function getBlockEffectiveState(block) {
    const id = String(block?.eventId || '');
    return evaluateBlockEffectiveState(block, {
      nowMs: Date.now(),
      debtWindowMs: SCHED_DEBT_WINDOW_MS,
      localStatus: !isStaticWeb ? readLocalSchedStatus() : null,
      sandboxOverride: isDevSandbox()
        ? {
            hasCompleted: sandboxSchedCompleted.has(id),
            completedValue: sandboxSchedCompleted.get(id),
            dismissed: sandboxSchedDismissed.has(id),
          }
        : null,
    });
  }

  function setScheduleBlockCompleted(eventId, done, block = null, method = 'manual') {
    const id = String(eventId || '');
    if (!id) return;
    const nowIso = new Date().toISOString();
    const startMs = Date.parse(block?.startIso || '');
    const isEarly = Boolean(done && Number.isFinite(startMs) && startMs > Date.now());
    const wasDebt = Boolean(block && getBlockEffectiveState(block).isDebt);

    if (isDevSandbox()) {
      if (done) {
        sandboxSchedCompleted.set(id, { at: nowIso, early: isEarly, method });
        sandboxSchedDismissed.delete(id);
      } else {
        sandboxSchedCompleted.set(id, false);
      }
      if (currentView === 'home') renderHome();
      else if (currentView === 'schedule') renderScheduleStudio();
      toast(done ? (wasDebt ? 'Dev Sandbox · Debt cleared' : isEarly ? 'Dev Sandbox · Completed early' : 'Dev Sandbox · Marked done') : 'Dev Sandbox · Returned to queue');
      return;
    }

    if (isStaticWeb) {
      const ws = loadWebState();
      if (!isRecord(ws.customSchedule)) ws.customSchedule = { enabled: false, prefs: {}, blocks: [] };
      if (!isRecord(ws.customSchedule.completedEvents)) ws.customSchedule.completedEvents = {};
      if (!isRecord(ws.customSchedule.dismissedEvents)) ws.customSchedule.dismissedEvents = {};
      if (done) {
        ws.customSchedule.completedEvents[id] = { at: nowIso, early: isEarly, method };
        delete ws.customSchedule.dismissedEvents[id];
      } else {
        delete ws.customSchedule.completedEvents[id];
        delete ws.customSchedule.dismissedEvents[id];
      }
      ws.customSchedule.updatedAt = nowIso;
      saveWebState(ws);
      recomputeWebAnalytics();
      queueCloudSync();
    } else {
      const loc = readLocalSchedStatus();
      if (done) {
        loc.completed[id] = { at: nowIso, early: isEarly, method };
        delete loc.dismissed[id];
      } else {
        loc.completed[id] = false;
        delete loc.dismissed[id];
      }
      writeLocalSchedStatus(loc);
    }

    if (method === 'manual') {
      toast(done ? (wasDebt ? 'Study debt cleared' : isEarly ? 'Completed ahead of schedule' : 'Block marked done') : 'Returned to active queue.');
      if (currentView === 'home') renderHome();
      else if (currentView === 'schedule') renderScheduleStudio();
    }
  }

  function dismissScheduleDebt(eventIds) {
    const ids = (Array.isArray(eventIds) ? eventIds : [eventIds]).filter(Boolean);
    if (!ids.length) return;
    const nowIso = new Date().toISOString();
    if (isDevSandbox()) {
      ids.forEach((id) => sandboxSchedDismissed.add(id));
      if (currentView === 'home') renderHome();
      else if (currentView === 'schedule') renderScheduleStudio();
      toast(`Dev Sandbox · Cleared ${ids.length} overdue block${ids.length === 1 ? '' : 's'}.`);
      return;
    }
    if (isStaticWeb) {
      const ws = loadWebState();
      if (!isRecord(ws.customSchedule)) return;
      if (!isRecord(ws.customSchedule.dismissedEvents)) ws.customSchedule.dismissedEvents = {};
      ids.forEach((id) => { ws.customSchedule.dismissedEvents[id] = nowIso; });
      ws.customSchedule.updatedAt = nowIso;
      saveWebState(ws);
      recomputeWebAnalytics();
      queueCloudSync();
    } else {
      const loc = readLocalSchedStatus();
      ids.forEach((id) => { loc.dismissed[id] = nowIso; });
      writeLocalSchedStatus(loc);
    }
    toast(`Forgave ${ids.length} overdue block${ids.length === 1 ? '' : 's'}.`);
    if (currentView === 'home') renderHome();
    else if (currentView === 'schedule') renderScheduleStudio();
  }

  function formatRelativeScheduleWhen(block, st) {
    const osloDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo' });
    const shortDateFmt = new Intl.DateTimeFormat(uiLocale(), { timeZone: 'Europe/Oslo', weekday: 'short', day: 'numeric', month: 'short' });
    const now = new Date();
    const todayKey = osloDayFmt.format(now);
    const tomorrowKey = osloDayFmt.format(new Date(now.getTime() + 86_400_000));
    const yesterdayKey = osloDayFmt.format(new Date(now.getTime() - 86_400_000));
    const bDate = block.date || (Number.isFinite(st.startMs) ? osloDayFmt.format(new Date(st.startMs)) : '');
    const timeRange = block.startLabel && block.endLabel ? `${block.startLabel}–${block.endLabel}` : (block.startLabel || '');
    const dayWord = bDate === todayKey
      ? tr('Today', 'I dag')
      : bDate === tomorrowKey
      ? tr('Tomorrow', 'I morgen')
      : bDate === yesterdayKey
      ? tr('Yesterday', 'I går')
      : (Number.isFinite(st.startMs) ? shortDateFmt.format(new Date(st.startMs)) : bDate);

    if (st.isDebt) {
      return `${tr('Overdue', 'Forfalt')} · ${dayWord}${block.startLabel ? ` ${block.startLabel}` : ''}`;
    }
    if (st.timingState === 'live_now') {
      return `${tr('LIVE NOW', 'PÅGÅR NÅ')} · ${timeRange}`;
    }
    return `${dayWord}${timeRange ? ` · ${timeRange}` : ''}`;
  }

  const SCHED_STOP_WORDS = new Set([
    'hard', 'medium', 'easy', 'high', 'med', 'low', 'dlpfc', 'synthesis', 'drills', 'drill',
    'recap', 'practice', 'block', 'study', 'timed', 'lecture', 'session', 'review', 'recall',
    'sprint', 'procedural', 'active', 'and', 'the', 'for', 'from', 'with', 'into', 'build', 'clean',
    'mixed', 'scope', 'check', 'weakest', 'original', 'exercise', 'exercises', 'priority', 'repair',
    'repairs', 'focused', 'catch', 'correction', 'walk', 'home', 'exam', 'exams', 'mock', 'mocks',
    'paper', 'papers', 'select', 'method', 'before', 'extra', 'room', 'weekly', 'quiz', 'error',
    'retry', 'flashcards', 'notebooklm', 'accounting', 'finance', 'economics', 'mathematics',
    'programming', 'leadership', 'business', 'information', 'course',
  ]);

  function inferBlockDlpfc(block) {
    const { mode, tier } = inferBlockDlpfcMode(block, getResolvedFocusMode());
    const label = window.StudyLayout?.label?.(tier) || (tier === 3 ? 'Deep Focus' : tier === 2 ? 'Applied' : 'Light Review');
    return { mode, tier, label };
  }

  function cleanBlockSummary(summary, course) {
    let s = String(summary || '').trim();
    s = s.replace(/^\[(?:deep focus|applied|light review|(?:high|med(?:ium)?|low)\s*dlpfc)\]\s*/i, '');
    s = s.replace(/^(?:deep focus|applied|light review|(?:high|med(?:ium)?|low)\s*dlpfc)\s*[·:\-—]\s*/i, '');
    s = s.replace(/^(?:hard|medium|easy|deep|recall)\s*[·:\-—]\s*/i, '');
    if (course?.code) {
      const codeRe = new RegExp(`^${course.code.replace(/\s+/g, '\\s*')}\\s*[·:\\-—]\\s*`, 'i');
      s = s.replace(codeRe, '');
    }
    if (course?.shortTitle) {
      const shortRe = new RegExp(`^${course.shortTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[·:\\-—]\\s*`, 'i');
      s = s.replace(shortRe, '');
    }
    return s.trim() || String(summary || 'Study block').trim();
  }

  function matchBlockTopics(block, course) {
    const topics = Array.isArray(course?.topics) ? course.topics : [];
    if (!topics.length) return [];
    const byId = new Map(topics.map((t) => [String(t.id), t]));
    if (Array.isArray(block.topicIds) && block.topicIds.length) {
      const explicit = block.topicIds.map((id) => byId.get(String(id))).filter(Boolean);
      if (explicit.length) return explicit.slice(0, 2);
    }
    const cleanSum = cleanBlockSummary(block.summary, course);
    if (/\bmixed\b/i.test(cleanSum)) return [];
    const text = `${cleanSum} ${block.focusNote || ''}`.toLowerCase();
    const courseWords = new Set(
      `${course?.title || ''} ${course?.shortTitle || ''} ${course?.code || ''}`
        .toLowerCase()
        .replace(/[^a-z0-9æøå]+/gi, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4)
    );
    const tokens = text
      .replace(/[^a-z0-9æøå]+/gi, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !SCHED_STOP_WORDS.has(w) && !courseWords.has(w));
    if (!tokens.length) return [];

    let best = null;
    let bestScore = 0;
    for (const t of topics) {
      const hay = `${t.title || ''} ${(t.keywords || []).join(' ')}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        const stem = tok.replace(/(?:ing|tion|sation|zation|ies|es|s)$/, '');
        if (hay.includes(tok)) score += 3;
        else if (stem.length >= 4 && hay.includes(stem)) score += 2;
      }
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best && bestScore >= 2 ? [best] : [];
  }

  function formatTopicShort(topic) {
    if (!topic) return '';
    const raw = String(topic.title || '').replace(/^(?:chapter|lesson|topic)\s*\d+\s*[·:\-—]\s*/i, '').trim();
    return `T${topic.id} · ${raw}`;
  }

  const homeDifficultyLabels = ['', 'Low', 'Med', 'High'];

  function homeBlockTitle(topicLabel, course) {
    return String(topicLabel || '').replace(/^T\d+ · /, '').trim() || course?.title || 'Study block';
  }

  function homeBlockDifficulty(tier) {
    return tier > 1
      ? `<span class="diff-badge diff-${tier}">${homeDifficultyLabels[tier]}</span>`
      : '';
  }

  function describeScheduledBlock(block) {
    const st = getBlockEffectiveState(block);
    const catalog = boot.catalog || [];
    let course = catalog.find((c) => c.courseId === block.courseId) || null;
    if (!course && block.summary) {
      const low = String(block.summary).toLowerCase();
      course = catalog.find((c) =>
        (c.code && low.includes(c.code.toLowerCase())) ||
        (c.shortTitle && c.shortTitle.length >= 4 && low.includes(c.shortTitle.toLowerCase()))
      ) || null;
    }
    const dlpfc = inferBlockDlpfc(block);
    const hydrated = hydratedBlockCache.get(block.eventId) || null;
    const matched = matchBlockTopics(block, course);
    const cleanTitle = cleanBlockSummary(block.summary, course);

    let topicIds = matched.map((t) => String(t.id));
    let topicLabel = matched.length ? formatTopicShort(matched[0]) : '';
    if (hydrated?.swapped && hydrated.topicLabel) {
      topicLabel = hydrated.topicLabel;
      topicIds = hydrated.topicIds || topicIds;
    } else if (!topicLabel && hydrated?.topicLabel) {
      topicLabel = hydrated.topicLabel;
      topicIds = hydrated.topicIds || topicIds;
    } else if (!topicLabel && block.topicTitle) {
      topicLabel = block.topicTitle;
    }

    const isGenericTitle = /^(synthesis|procedural|recall|study block|practice)$/i.test(cleanTitle);
    const displayTitle = hydrated?.swapped && hydrated.topicLabel
      ? hydrated.topicLabel
      : isGenericTitle && topicLabel
      ? topicLabel
      : cleanTitle;
    const showTopicPill = Boolean(topicLabel && topicLabel.toLowerCase() !== displayTitle.toLowerCase());

    const serverQCount = block.autoQueue?.questionIds?.length || 0;
    const qCount = hydrated ? hydrated.count : serverQCount;
    const mins = hydrated?.estMin || Number(block.focusMinutes || 50);
    const altSuffix = hydrated?.swapped ? ` · Alt #${hydrated.swapCycle || 1}` : '';
    const queueLabel = qCount > 0
      ? `~${Math.max(10, Math.round(mins))}m${altSuffix}`
      : `${Math.max(15, Number(block.focusMinutes || 50))}m block`;

    return {
      block,
      st,
      course,
      dlpfc,
      topicIds,
      topicLabel,
      showTopicPill,
      displayTitle,
      whenLabel: formatRelativeScheduleWhen(block, st),
      queueLabel,
      canLaunch: Boolean(course?.courseId || block.courseId),
    };
  }

  function getScheduledQueueState() {
    const allStudy = (boot.calendar?.blocks || [])
      .filter((b) => b.blockKind === 'study_block' || b.blockKind === 'recall_sprint');
    const debtBlocks = [];
    const liveBlocks = [];
    const upcomingBlocks = [];
    const completedBlocks = [];

    for (const b of allStudy) {
      const st = getBlockEffectiveState(b);
      if (st.completed) {
        completedBlocks.push(b);
      } else if (st.isDebt) {
        debtBlocks.push(b);
      } else if (st.timingState === 'live_now') {
        liveBlocks.push(b);
      } else if (st.timingState === 'upcoming') {
        upcomingBlocks.push(b);
      }
    }
    debtBlocks.sort((a, b) => Date.parse(a.startIso || '') - Date.parse(b.startIso || ''));
    liveBlocks.sort((a, b) => Date.parse(a.startIso || '') - Date.parse(b.startIso || ''));
    upcomingBlocks.sort((a, b) => Date.parse(a.startIso || '') - Date.parse(b.startIso || ''));
    completedBlocks.sort((a, b) => Date.parse(b.startIso || '') - Date.parse(a.startIso || ''));

    const debtMinutes = debtBlocks.reduce((sum, b) => sum + Number(b.focusMinutes || 50), 0);
    const earlyCount = completedBlocks.filter((b) => getBlockEffectiveState(b).completedEarly).length;
    const queue = [...liveBlocks, ...debtBlocks, ...upcomingBlocks];
    return { debtBlocks, liveBlocks, upcomingBlocks, completedBlocks, queue, debtMinutes, earlyCount };
  }

  const blockSwapHistory = new Map();

  function summarizePlaylistTopicLabel(chosenQs, bank, fallbackTopicLabel = '') {
    if (!chosenQs.length) return fallbackTopicLabel;
    const topicCounts = new Map();
    for (const q of chosenQs) {
      const tid = String(q.topicId || '');
      if (!tid) continue;
      topicCounts.set(tid, (topicCounts.get(tid) || 0) + 1);
    }
    const rankedTopics = [...topicCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([tid]) => (bank?.topics || []).find((t) => String(t.id) === tid))
      .filter(Boolean);
    if (!rankedTopics.length) return fallbackTopicLabel;
    if (rankedTopics.length === 1) return formatTopicShort(rankedTopics[0]);
    const lead = formatTopicShort(rankedTopics[0]).replace(/^T\d+ · /, '');
    const second = formatTopicShort(rankedTopics[1]).replace(/^T\d+ · /, '').split(/[,&]/)[0].trim();
    if (rankedTopics.length === 2 && (lead.length + second.length) <= 40) {
      return `${lead} & ${second}`;
    }
    return `${lead} · +${rankedTopics.length - 1} related`;
  }

  function applyBlockCardDomUpdate(block, info, course) {
    const escId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(block.eventId) : block.eventId.replace(/"/g, '\\"');
    const altSuffix = info.swapped ? ` · Alt #${info.swapCycle || 1}` : '';
    document.querySelectorAll(`[data-sched-count-for="${escId}"]`).forEach((el) => {
      el.textContent = info.count > 0
        ? `~${Math.max(10, info.estMin)}m${altSuffix}`
        : `${Number(block.focusMinutes || 50)}m review`;
    });
    if (info.topicLabel) {
      const title = homeBlockTitle(info.topicLabel, course);
      document.querySelectorAll(`[data-sched-topic-for="${escId}"]`).forEach((el) => {
        el.textContent = title;
      });
    }
  }

  async function hydrateVisibleScheduledBlocks(blocks) {
    const targets = (blocks || []).filter((b) => {
      const cid = describeScheduledBlock(b).course?.courseId || b.courseId;
      return cid && !hydratedBlockCache.has(b.eventId);
    });
    if (!targets.length) return;
    const uniqueCourseIds = [...new Set(targets.map((b) => describeScheduledBlock(b).course?.courseId || b.courseId).filter(Boolean))];
    await Promise.all(uniqueCourseIds.map((cid) => ensureCourseBank(cid).catch(() => null)));

    const seenByCourse = new Map();
    for (const b of (blocks || [])) {
      const prev = hydratedBlockCache.get(b.eventId);
      const cid = describeScheduledBlock(b).course?.courseId || b.courseId;
      if (prev?.questionIds?.length && cid) {
        if (!seenByCourse.has(cid)) seenByCourse.set(cid, new Set());
        prev.questionIds.forEach((id) => seenByCourse.get(cid).add(id));
      }
    }

    for (const b of targets) {
      const meta = describeScheduledBlock(b);
      const cid = meta.course?.courseId || b.courseId;
      const bank = bankCache[cid];
      if (!bank?.questions?.length) continue;
      if (!seenByCourse.has(cid)) seenByCourse.set(cid, new Set());
      const courseSeen = seenByCourse.get(cid);
      const prof = b.recommendedProfile || 'learning';
      const budget = Number(b.attemptBudgetMinutes || b.focusMinutes || homeBlockMinutes || 50);
      const effMode = sessionFocusMode !== 'auto' ? getResolvedFocusMode() : meta.dlpfc.mode;
      const serverIds = (b.autoQueue?.questionIds || []).filter((id) => getProgressRecord(id)?.status !== 'done');
      const serverHasDup = serverIds.length > 0 && serverIds.every((id) => courseSeen.has(id));
      let qids = (serverIds.length && !serverHasDup && sessionFocusMode === 'auto')
        ? serverIds
        : buildEffortSortedQueue(bank.questions, budget, prof, meta.topicIds, effMode, false, 0, bank, courseSeen);
      if (!qids.length) {
        qids = buildEffortSortedQueue(bank.questions, budget, prof, meta.topicIds, effMode, false, 0, bank);
      }
      qids.forEach((id) => courseSeen.add(id));
      const qById = new Map(bank.questions.map((q) => [q.id, q]));
      const chosenQs = qids.map((id) => qById.get(id)).filter(Boolean);
      const estMin = Math.round(chosenQs.reduce((s, q) => s + calibratedParSec(q, prof) / 60, 0));
      const derivedLabel = summarizePlaylistTopicLabel(chosenQs, bank, meta.topicLabel);
      const firstQ = chosenQs[0] || null;
      const topTopic = firstQ ? (bank.topics || []).find((t) => String(t.id) === String(firstQ.topicId)) : null;
      const info = {
        questionIds: qids,
        count: chosenQs.length,
        estMin: estMin || Number(b.focusMinutes || 50),
        topicIds: meta.topicIds.length ? meta.topicIds : (topTopic ? [String(topTopic.id)] : []),
        topicLabel: meta.topicLabel || derivedLabel,
        swapped: false,
        swapCycle: 0,
      };
      hydratedBlockCache.set(b.eventId, info);
      applyBlockCardDomUpdate(b, info, meta.course);
    }
  }

  async function swapScheduledBlockPlaylist(block) {
    if (!block) return;
    const meta = describeScheduledBlock(block);
    const cid = meta.course?.courseId || block.courseId;
    if (!cid) {
      toast('No course linked to this block yet.');
      return;
    }
    let bank;
    try {
      bank = await ensureCourseBank(cid);
    } catch {
      toast('Could not load course bank right now.');
      return;
    }
    const prof = block.recommendedProfile || 'learning';
    const budget = Number(block.attemptBudgetMinutes || block.focusMinutes || homeBlockMinutes || 50);
    const effMode = sessionFocusMode !== 'auto' ? getResolvedFocusMode() : meta.dlpfc.mode;
    const prevInfo = hydratedBlockCache.get(block.eventId);
    const currentIds = prevInfo?.questionIds?.length
      ? prevInfo.questionIds
      : (block.autoQueue?.questionIds || []).filter((id) => getProgressRecord(id)?.status !== 'done');
    const hist = blockSwapHistory.get(block.eventId) || { excluded: new Set(), cycle: 0 };
    currentIds.forEach((id) => hist.excluded.add(id));

    // Try fresh alternative within the same topic + same DLPFC first; if exhausted, pull related exam topics at the same DLPFC
    let nextIds = meta.topicIds.length
      ? buildEffortSortedQueue(bank.questions, budget, prof, meta.topicIds, effMode, false, 0, bank, hist.excluded)
      : [];
    let widened = false;
    if (!nextIds.length) {
      nextIds = buildEffortSortedQueue(bank.questions, budget, prof, [], effMode, false, 0, bank, hist.excluded);
      widened = meta.topicIds.length > 0;
    }
    if (!nextIds.length) {
      // Wrapped through all alternatives: reset cycle excluding only the immediate current set
      hist.excluded = new Set(currentIds);
      hist.cycle = 0;
      nextIds = buildEffortSortedQueue(bank.questions, budget, prof, [], effMode, false, 0, bank, hist.excluded);
      if (!nextIds.length) {
        toast(`No other unfinished ${meta.dlpfc.label} sets left in ${meta.course?.shortTitle || 'this course'}.`);
        return;
      }
    }
    hist.cycle += 1;
    nextIds.forEach((id) => hist.excluded.add(id));
    blockSwapHistory.set(block.eventId, hist);

    const qById = new Map(bank.questions.map((q) => [q.id, q]));
    const chosenQs = nextIds.map((id) => qById.get(id)).filter(Boolean);
    const estMin = Math.round(chosenQs.reduce((s, q) => s + calibratedParSec(q, prof) / 60, 0));
    const newTopicLabel = summarizePlaylistTopicLabel(chosenQs, bank, meta.topicLabel);
    const info = {
      questionIds: nextIds,
      count: chosenQs.length,
      estMin: estMin || Number(block.focusMinutes || 50),
      topicIds: [...new Set(chosenQs.map((q) => String(q.topicId)).filter(Boolean))],
      topicLabel: newTopicLabel,
      swapped: true,
      swapCycle: hist.cycle,
    };
    hydratedBlockCache.set(block.eventId, info);
    applyBlockCardDomUpdate(block, info, meta.course);
    const niceTitle = homeBlockTitle(newTopicLabel, meta.course);
    const tierShort = effMode === 'high_dlpfc' ? 'Deep Focus' : effMode === 'med_dlpfc' ? 'Applied' : 'Light Review';
    window.StudyWebTelemetry?.track?.('feature_use', 'swap_home');
    toast(`Swapped (${tierShort}${widened ? ' · related topics' : ''}): ${niceTitle} · ${chosenQs.length} ${chosenQs.length === 1 ? 'task' : 'tasks'}`);
  }

  function isStaticMode() {
    return isStaticWeb;
  }

  function communityStats() {
    const brk = window.StudyUI.workClock?.getBreakStats?.() || { totalBreakMinutes: 0, totalBreaks: 0, lastBreakAtMs: 0 };
    const draftMinFor = (recordsMap) => {
      let sec = 0;
      for (const rec of Object.values(recordsMap || {})) {
        if (!rec || typeof rec !== 'object') continue;
        if (rec.status === 'done') continue;
        const dSec = Math.min(14400, Math.max(0, Number(rec.draftActiveSec) || 0));
        if (dSec >= 30) sec += dSec;
      }
      return sec / 60;
    };

    const ws = loadWebState();
    const webAttempts = ws.attempts || [];
    const webCompleted = Object.values(ws.records || {}).filter((record) => record && record.status === 'done').length;
    const webAttemptMin = webAttempts.reduce((total, attempt) => total + (Number(attempt.activeSec) || 0), 0) / 60;
    const webTotalMin = Math.round(webAttemptMin + draftMinFor(ws.records));
    const webAcc = webAttempts.length
      ? Math.round(100 * webAttempts.reduce((total, attempt) => total + (Number(attempt.qualityAccuracy) || 0), 0) / webAttempts.length)
      : 0;

    let minutes = webTotalMin;
    let completed = webCompleted;
    let attempts = webAttempts.length;
    let accuracy = webAcc;

    if (!isStaticWeb) {
      const deskRecords = boot.progress?.records || {};
      const deskAttempts = Math.max(0, Number(boot.analytics?.overall?.count || 0));
      const deskCompleted = Object.values(deskRecords).filter((record) => record && record.status === 'done').length;
      const deskAttemptMin = Object.values(boot.analytics?.subgroups?.byCourse || {}).reduce(
        (sum, c) => sum + (Number(c?.totalActiveMinutes) || 0),
        0
      );
      const deskTotalMin = Math.round(deskAttemptMin + draftMinFor(deskRecords));
      const deskAcc = deskAttempts
        ? Math.round(100 * Number(boot.analytics?.overall?.avgAccuracy || 0))
        : 0;
      if (deskAttempts >= webAttempts.length || deskTotalMin > webTotalMin) {
        minutes = Math.max(deskTotalMin, webTotalMin);
        completed = Math.max(deskCompleted, webCompleted);
        attempts = Math.max(deskAttempts, webAttempts.length);
        accuracy = deskAttempts >= webAttempts.length ? deskAcc : webAcc;
      }
    }

    const an = boot.analytics || {};
    const dailyRaw = Array.isArray(an.dailySeries) ? an.dailySeries : [];
    const dailyHours = dailyRaw.slice(-14).map((d) => ({
      d: String(d?.day || ''),
      h: Math.round(((Number(d?.activeMin) || 0) / 60) * 10) / 10,
    })).filter((d) => d.d);
    const cpMap = an.courseProgress || {};
    const byCourseMap = an.subgroups?.byCourse || {};
    const courses = (boot.catalog || [])
      .map((c) => {
        const cp = cpMap[c.courseId] || {};
        const bc = byCourseMap[c.courseId] || {};
        const done = Math.max(0, Number(cp.done || 0));
        const total = Math.max(0, Number(cp.total || c.questionCount || 0));
        const min = Math.max(0, Math.round(Number(bc.totalActiveMinutes || 0)));
        const acc = Number(bc.count || 0) > 0 ? Math.round(Number(bc.avgAccuracy || 0) * 100) : 0;
        return { code: String(c.code || '').slice(0, 20), title: String(c.shortTitle || c.title || '').slice(0, 44), done, total, acc, min };
      })
      .filter((c) => c.done > 0 || c.min > 0)
      .sort((a, b) => (b.min - a.min) || (b.done - a.done))
      .slice(0, 6);
    const metrics = {
      streakDays: Math.max(0, Number(an.streakDays || 0)),
      upi: Math.max(0, Math.round(Number(an.overall?.upi || 0))),
      last7Upi: Math.max(0, Math.round(Number(an.last7Days?.upi || 0))),
      last7Hours: Math.round((Math.max(0, Number(an.last7Days?.totalActiveMinutes || 0)) / 60) * 10) / 10,
      last7Completed: Math.max(0, Number(an.last7Days?.count || 0)),
      last7Accuracy: Math.round(Math.max(0, Math.min(1, Number(an.last7Days?.avgAccuracy || 0))) * 100),
      beatAiRate: Math.round(Math.max(0, Math.min(1, Number(an.overall?.beatAiRate || 0))) * 100),
      todayMinutes: Math.max(0, Math.round(Number(an.today?.totalActiveMinutes || 0))),
      dailyHours,
      courses,
    };

    return {
      minutes: Math.max(0, minutes),
      completed: Math.max(0, completed),
      attempts: Math.max(0, attempts),
      accuracy: Math.max(0, Math.min(100, accuracy)),
      breakMinutes: Math.max(0, Math.round(Number(brk.totalBreakMinutes) || 0)),
      breakCount: Math.max(0, Math.round(Number(brk.totalBreaks) || 0)),
      lastBreakAt: Math.max(0, Math.round(Number(brk.lastBreakAtMs) || 0)),
      metrics,
    };
  }

  function currentStudyActivity() {
    const runnerEl = document.getElementById('view-runner');
    if (runnerEl && !runnerEl.hidden) {
      const ctx = window.StudyQuestionCopy?.tutorContext?.();
      const inExam = Boolean(ctx?.mode === 'blind' || window.StudyRunner?.isInExam?.());
      const cid = String(ctx?.courseId || selectedCourseId || '');
      const cat = (boot.catalog || []).find((c) => c.courseId === cid);
      const label = cat
        ? [cat.code, cat.shortTitle || cat.title].filter(Boolean).join(' · ')
        : String(ctx?.course || document.getElementById('run-header-title')?.textContent?.split('·')[0] || '').trim();
      if (inExam) return (label ? `Exam · ${label}` : 'Timed Exam').slice(0, 60);
      if (label) return label.slice(0, 60);
    }
    if (currentView === 'course' && selectedCourseId) {
      const cat = (boot.catalog || []).find((c) => c.courseId === selectedCourseId);
      if (cat) return [cat.code, cat.shortTitle || cat.title].filter(Boolean).join(' · ').slice(0, 60);
    }
    if (currentView === 'references') return 'Reviewing Notes';
    if (currentView === 'exams') return 'Past Exams';
    return '';
  }

  function findPublicReference(file) {
    for (const entry of boot.references) {
      for (const note of [entry, ...(entry.companions || [])]) {
        if (note.file.replace(/\.md$/i, '') === file.replace(/\.md$/i, '')) {
          return { entry, file: note.file };
        }
      }
    }
    return null;
  }

  function publicReferenceUrl(file, heading = '') {
    if (!findPublicReference(file)) return '';
    return `?${new URLSearchParams({ view: 'references', note: file, section: heading })}`;
  }

  async function ensureCourseBank(courseId) {
    if (bankCache[courseId]) return bankCache[courseId];
    const staticUrl = `./static-data/courses/${encodeURIComponent(courseId)}.json`;
    if (isStaticWeb && members.course(courseId)) {
      const [bank, pubBank] = await Promise.all([
        members.loadBank(courseId),
        apiGet(staticUrl).catch(() => null),
      ]);
      if (bank && pubBank) {
        const seenCols = new Map((bank.collections || []).map((c) => [c.id, c]));
        for (const pc of pubBank.collections || []) {
          if (!seenCols.has(pc.id)) {
            (bank.collections ||= []).push(pc);
            seenCols.set(pc.id, pc);
          } else if (pc.id === 'tutoring' && pc.title && seenCols.get(pc.id).title !== pc.title) {
            seenCols.get(pc.id).title = pc.title;
          }
          if (pc.scoringNote) seenCols.get(pc.id).scoringNote = pc.scoringNote;
        }
        const existingById = new Map((bank.questions || []).map((q) => [q.id, q]));
        for (const pq of pubBank.questions || []) {
          if (!pq?.id) continue;
          const cur = existingById.get(pq.id);
          if (!cur) {
            (bank.questions ||= []).push(pq);
            existingById.set(pq.id, pq);
          } else {
            const revBump = Number(pq.contentRevision || 0) > Number(cur.contentRevision || 0);
            const isBook = pq.provenance?.category === 'book';
            const richerPrompt = !isBook && Boolean(pq.promptMarkdown)
              && pq.promptMarkdown.length > (cur.promptMarkdown || '').length + 120;
            const addedSlots = !isBook && Array.isArray(pq.wiseflowFields) && pq.wiseflowFields.length > 0
              && (!Array.isArray(cur.wiseflowFields) || cur.wiseflowFields.length === 0);
            if (revBump || richerPrompt || addedSlots) {
              if (!isBook && pq.promptMarkdown) cur.promptMarkdown = pq.promptMarkdown;
              if (Array.isArray(pq.wiseflowFields) && pq.wiseflowFields.length) cur.wiseflowFields = pq.wiseflowFields;
              if (!isBook && pq.solutionMarkdown && (revBump || pq.solutionMarkdown.length > (cur.solutionMarkdown || '').length)) {
                cur.solutionMarkdown = pq.solutionMarkdown;
              }
              if (revBump && Array.isArray(pq.hints) && pq.hints.length) cur.hints = pq.hints;
              if (revBump && Array.isArray(pq.rubricChecks) && pq.rubricChecks.length) cur.rubricChecks = pq.rubricChecks;
              if (revBump && pq.pitfall) cur.pitfall = pq.pitfall;
              if (revBump) {
                for (const field of ['kind', 'numericCheck', 'points', 'finalAnswers', 'sourceRefs', 'svgDiagram']) {
                  if (Object.hasOwn(pq, field)) cur[field] = pq[field];
                }
                if (pq.svgDiagram) cur.promptAssets = pq.promptAssets || [];
              }
              if (pq.contentRevision) cur.contentRevision = pq.contentRevision;
            }
          }
        }
        bank.sources ||= {};
        for (const [sid, smeta] of Object.entries(pubBank.sources || {})) {
          if (!(sid in bank.sources)) bank.sources[sid] = smeta;
        }
      }
      bankCache[courseId] = bank;
      return bank;
    }
    const url = isStaticWeb ? staticUrl : `/api/course/${encodeURIComponent(courseId)}`;
    const bank = await apiGet(url);
    bankCache[courseId] = bank;
    return bank;
  }

  async function refreshArchiveViews() {
    for (const courseId of Object.keys(bankCache)) delete bankCache[courseId];
    await refreshBootstrap();
    if (!document.getElementById('view-runner').hidden) window.StudyRunner.refreshCurrent();
  }

  function refSlug(relFile) {
    return String(relFile || '')
      .replace(/\.md$/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function normalizeRefHeading(raw) {
    return String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/^#+\s*/, '')
      .replace(/`/g, '')
      .replace(/\s+/g, ' ');
  }

  async function fetchReferenceSection(relFile, heading = '') {
    if (!isStaticWeb) {
      return apiGet(`/api/obsidian/section?file=${encodeURIComponent(relFile)}&heading=${encodeURIComponent(heading || '')}`);
    }
    const slug = refSlug(relFile);
    if (!findPublicReference(relFile)) {
      return { available: false, error: 'This source is available in the local archive or through your course.' };
    }
    if (!staticRefCache[slug]) {
      staticRefCache[slug] = await apiGet(`./static-data/references/${encodeURIComponent(slug)}.json`);
    }
    const doc = staticRefCache[slug];
    if (!doc || !doc.markdown) {
      return { available: false, error: 'Reference sheet not bundled in this web build.' };
    }
    if (!heading) {
      return { available: true, markdown: doc.markdown, toc: doc.toc || [], selectedHeading: '', obsidianUri: '' };
    }
    const lines = doc.markdown.split('\n');
    const qNorm = normalizeRefHeading(heading);
    const toc = doc.toc || [];
    const match = toc.find((h) => normalizeRefHeading(h.title) === qNorm) || toc.find((h) => {
      const hNorm = normalizeRefHeading(h.title);
      return hNorm.includes(qNorm) || (hNorm.length >= 10 && qNorm.includes(hNorm));
    });
    if (!match) {
      return { available: true, markdown: doc.markdown, toc: doc.toc || [], selectedHeading: '', obsidianUri: '' };
    }
    let endIdx = lines.length;
    for (const h of toc) {
      if (h.line > match.line && h.level <= match.level) {
        endIdx = h.line;
        break;
      }
    }
    return {
      available: true,
      markdown: lines.slice(match.line, endIdx).join('\n'),
      toc,
      selectedHeading: match.title,
      obsidianUri: '',
    };
  }

  async function fetchReferenceSections(relFile, headings = []) {
    const cleanList = Array.isArray(headings) ? headings.map((h) => String(h || '').trim()).filter(Boolean) : [];
    if (!cleanList.length) {
      const single = await fetchReferenceSection(relFile, '');
      return {
        ...single,
        sections: single?.available
          ? [{ heading: single.selectedHeading || '', title: single.selectedHeading || 'Full Reference', line: 0, level: 2, chapterHeading: '', markdown: single.markdown || '' }]
          : [],
      };
    }
    if (!isStaticWeb) {
      const results = await Promise.all(cleanList.map((h) => fetchReferenceSection(relFile, h).catch(() => null)));
      const firstOk = results.find((r) => r?.available);
      if (!firstOk) return { available: false, error: 'Could not load reference sections.', toc: [], sections: [] };
      const toc = firstOk.toc || [];
      const seen = new Set();
      const sections = [];
      for (let i = 0; i < cleanList.length; i++) {
        const r = results[i];
        if (!r?.available || !r.markdown) continue;
        const key = (r.selectedHeading || cleanList[i]).toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const tocEntry = toc.find((h) => h.title.toLowerCase() === key);
        let chapterHeading = '';
        if (tocEntry && tocEntry.level > 2) {
          for (let j = toc.length - 1; j >= 0; j--) {
            if (toc[j].line < tocEntry.line && toc[j].level <= 2) {
              chapterHeading = toc[j].title;
              break;
            }
          }
        }
        sections.push({
          heading: r.selectedHeading || cleanList[i],
          title: r.selectedHeading || cleanList[i],
          line: tocEntry?.line ?? i,
          level: tocEntry?.level ?? 3,
          chapterHeading,
          markdown: r.markdown,
        });
      }
      return {
        available: true,
        toc,
        sections,
        obsidianUri: firstOk.obsidianUri || '',
      };
    }

    const slug = refSlug(relFile);
    if (!findPublicReference(relFile)) {
      return { available: false, error: 'This source is available in the local archive or through your course.', toc: [], sections: [] };
    }
    if (!staticRefCache[slug]) {
      staticRefCache[slug] = await apiGet(`./static-data/references/${encodeURIComponent(slug)}.json`);
    }
    const doc = staticRefCache[slug];
    if (!doc || !doc.markdown) {
      return { available: false, error: 'Reference sheet not bundled in this web build.', toc: [], sections: [] };
    }
    const lines = doc.markdown.split('\n');
    const toc = doc.toc || [];
    const matchedEntries = [];
    const seenLines = new Set();
    for (const rawH of cleanList) {
      const qNorm = normalizeRefHeading(rawH);
      const match = toc.find((h) => normalizeRefHeading(h.title) === qNorm) || toc.find((h) => {
        const hNorm = normalizeRefHeading(h.title);
        return hNorm.includes(qNorm) || (hNorm.length >= 10 && qNorm.includes(hNorm));
      });
      if (!match || seenLines.has(match.line)) continue;
      seenLines.add(match.line);
      let endIdx = lines.length;
      for (const h of toc) {
        if (h.line > match.line && h.level <= match.level) {
          endIdx = h.line;
          break;
        }
      }
      let chapterHeading = '';
      if (match.level > 2) {
        for (let j = toc.length - 1; j >= 0; j--) {
          if (toc[j].line < match.line && toc[j].level <= 2) {
            chapterHeading = toc[j].title;
            break;
          }
        }
      }
      matchedEntries.push({
        heading: match.title,
        title: match.title,
        line: match.line,
        endLine: endIdx,
        level: match.level,
        chapterHeading,
        markdown: lines.slice(match.line, endIdx).join('\n'),
      });
    }
    // Avoid duplicating a child section already fully contained in an included parent span
    const deduped = matchedEntries.filter((entry) => !matchedEntries.some(
      (other) => other !== entry && other.line < entry.line && other.endLine >= entry.endLine
    ));
    return {
      available: true,
      toc,
      sections: deduped,
      obsidianUri: '',
    };
  }

  function getTopicReadiness(courseId, topicNumOrId) {
    const list = boot.analytics?.topicMatrix?.[courseId];
    if (!Array.isArray(list) || !topicNumOrId) return null;
    const needle = String(topicNumOrId).replace(/^0+/, '');
    return list.find((t) => String(t.id).replace(/^0+/, '') === needle) || null;
  }

  function readCourseFiltersFromSearch(searchStr = window.location.search) {
    const p = new URLSearchParams(searchStr || '');
    const dRaw = (p.get('diff') || '').trim().toLowerCase();
    const dlRaw = (p.get('dlpfc') || '').trim().toLowerCase();
    const v = dRaw || dlRaw;
    const diff = (v === '3' || v === 'high' || v === 'high_dlpfc' || v === 'hard') ? '3'
      : (v === '2' || v === 'med' || v === 'medium' || v === 'med_dlpfc') ? '2'
      : (v === '1' || v === 'low' || v === 'low_dlpfc' || v === 'easy') ? '1'
      : (v === '2plus' || v === 'med_high') ? '2plus'
      : '';
    return {
      preset: (p.get('preset') || '').trim(),
      origin: (p.get('origin') || '').trim(),
      real: p.get('real') === '1' || p.get('real') === 'true',
      topic: (p.get('topic') || '').trim(),
      coll: (p.get('coll') || p.get('collection') || '').trim(),
      kind: (p.get('kind') || p.get('format') || '').trim(),
      diff,
      horizon: (p.get('horizon') || '').trim(),
      status: (p.get('status') || '').trim(),
      sort: (p.get('sort') || '').trim(),
      budget: (p.get('budget') || '').trim(),
      profile: (p.get('profile') || '').trim(),
      q: (p.get('q') || p.get('search') || '').trim(),
    };
  }

  async function refreshBootstrap(forceCalendar = false) {
    if (isStaticWeb) {
      const bootVer = document.documentElement.dataset.bootV || '';
      boot = await apiGet(`./static-data/bootstrap.json${bootVer ? `?v=${encodeURIComponent(bootVer)}` : ''}`);
      if (members.isUnlocked()) {
        boot.catalog = boot.catalog.map((entry) => {
          const mCat = members.course(entry.courseId)?.catalog;
          if (!mCat) return entry;
          const entryColls = Array.isArray(entry.collections) ? entry.collections : [];
          const mColls = Array.isArray(mCat.collections) ? mCat.collections : [];
          const entryById = new Map(entryColls.map((col) => [String(col.id), col]));
          const seenCollIds = new Set();
          const mergedColls = [];
          for (const mc of mColls) {
            const cid = String(mc.id || '');
            const ec = entryById.get(cid);
            seenCollIds.add(cid);
            if (ec) {
              const mergedQids = (Array.isArray(ec.questionIds) && ec.questionIds.length)
                ? ec.questionIds
                : (Array.isArray(mc.questionIds) ? mc.questionIds : []);
              mergedColls.push({
                ...mc,
                ...ec,
                questionIds: mergedQids,
                questionCount: Math.max(Number(ec.questionCount || 0), Number(mc.questionCount || 0), mergedQids.length),
                parMinutes: Number(ec.parMinutes || mc.parMinutes || 0),
                totalPoints: Number(ec.totalPoints || mc.totalPoints || 0),
                gradingMode: ec.gradingMode || mc.gradingMode || '',
                durationMinutes: Number(ec.durationMinutes || mc.durationMinutes || 0) || undefined,
              });
            } else {
              mergedColls.push(mc);
            }
          }
          for (const ec of entryColls) {
            const cid = String(ec.id || '');
            if (!seenCollIds.has(cid)) mergedColls.push(ec);
          }
          return {
            ...entry,
            ...mCat,
            collections: mergedColls,
            questionCount: Math.max(Number(entry.questionCount || 0), Number(mCat.questionCount || 0)),
          };
        });
        for (const ref of boot.references) {
          const course = members.course(ref.courseId);
          if (course) ref.questionCount = Math.max(Number(ref.questionCount || 0), Number(course.catalog?.questionCount || 0));
        }
      }
      recomputeWebAnalytics();
    } else {
      boot = await apiGet(`/api/bootstrap${forceCalendar ? '?refresh_calendar=1' : ''}`);
    }
    if (!selectedCourseId && boot.catalog.length) {
      selectedCourseId = boot.catalog[0].courseId;
    }
    if (!selectedRefFile && (boot.references || []).length) {
      selectedRefFile = boot.references[0].file;
    }
    window.StudyUI.workClock?.syncBackendToday?.(
      boot.analytics?.today?.totalActiveMinutes || 0,
      boot.analytics?.dlpfcBudget?.todayAwayMinutes || 0
    );
    updateHeaderStats();
    if (currentView === 'home') renderHome();
    else if (currentView === 'references') await renderReferencesHub();
    else if (currentView === 'schedule') renderScheduleStudio();
    else if (currentView === 'exams') renderExamsHub();
    else if (currentView === 'course') await renderCourseExplorer(selectedCourseId, '', readCourseFiltersFromSearch());
    else if (currentView === 'analytics') renderAnalytics();
  }

  function updateHeaderStats() {
    const a = boot.analytics || {};
    const upi = a.overall?.upi;
    const upiEl = document.getElementById('hdr-upi');
    if (upiEl) upiEl.textContent = upi != null ? String(upi) : '—';
    const streakEl = document.getElementById('hdr-streak');
    if (streakEl) streakEl.textContent = `${a.streakDays || 0}d`;
    const xpEl = document.getElementById('hdr-xp');
    if (xpEl) xpEl.textContent = `${a.totalXp || 0} XP`;
    syncSettingsRows();
  }

  let cloudSyncTimer = null;
  let cloudSyncInFlight = false;
  let cloudSyncMeta = { status: '', updatedAt: 0, recordCount: 0 };

  function screenHistoryTotalSec(hist) {
    if (!isRecord(hist)) return 0;
    let total = 0;
    for (const v of Object.values(hist)) {
      if (!isRecord(v)) continue;
      total += Math.max(0, Number(v.screenSec) || 0) + Math.max(0, Number(v.activeSec) || 0);
    }
    return Math.round(total);
  }

  function buildWebBackupPayload() {
    flushPendingDrafts();
    const ws = loadWebState();
    return {
      exportedAt: new Date().toISOString(),
      format: 'study-os-backup-v1',
      progress: { records: ws.records },
      attempts: ws.attempts,
      sessions: ws.sessions,
      customSchedule: {
        ...ws.customSchedule,
        prefs: { ...ws.customSchedule.prefs, timeeditUrl: undefined },
      },
      canvasSnapshot: ws.canvasSnapshot,
      edSnapshot: ws.edSnapshot,
      portalSnapshot: ws.portalSnapshot,
      customSets: window.StudySets?.exportForSync?.() || [],
      screenHistory: window.StudyUI?.workClock?.getScreenHistory?.() || {},
      telemetryByDevice: window.StudyUI?.workClock?.getTelemetryByDevice?.() || {},
      examResults: isStaticWeb ? (isRecord(ws.examResults) ? ws.examResults : {}) : loadExamResultsMap(),
      loggedGrades: window.StudyGradesMetrics?.getAllLoggedGrades?.({ includeDeleted: true }) || {},
    };
  }

  const isDevSandbox = () => Boolean(window.StudyUI?.devMode?.isActive?.());

  async function buildCloudBackupPayload() {
    const webPayload = buildWebBackupPayload();
    if (isStaticWeb) return webPayload;
    const localExp = await apiGet('/api/export-backup');
    return {
      ...webPayload,
      exportedAt: localExp?.exportedAt || webPayload.exportedAt,
      progress: localExp?.progress && isRecord(localExp.progress) ? localExp.progress : webPayload.progress,
      attempts: Array.isArray(localExp?.attempts) ? localExp.attempts : webPayload.attempts,
      sessions: Array.isArray(localExp?.sessions) ? localExp.sessions : webPayload.sessions,
    };
  }

  async function syncCloudProgress({ interactive = false, pushOnly = false } = {}) {
    if (isDevSandbox()) {
      if (interactive) toast('Dev Mode ON — cloud sync is paused.');
      return false;
    }
    if (!window.StudyCommunity?.enabled || !window.StudyCommunity?.isSignedIn?.()) return;
    if (cloudSyncInFlight) return;
    cloudSyncInFlight = true;
    cloudSyncMeta.status = 'Syncing…';
    syncSettingsRows();
    try {
      let mergedFromCloud = false;
      let cloudRecCount = 0;
      let cloudAttemptCount = 0;
      let cloudSessionCount = 0;
      let cloudScheduleAt = 0;
      let cloudCanvasAt = 0;
      let cloudEdAt = 0;
      let cloudPortalAt = 0;
      let cloudSetCount = 0;
      let cloudScreenTotal = 0;
      let cloudExamResCount = 0;
      let cloudLoggedGradesFp = '';
      const loggedGradesFingerprint = (map) => {
        if (!isRecord(map)) return '';
        const keys = Object.keys(map).sort();
        if (!keys.length) return '';
        return keys.map((k) => {
          const v = map[k];
          return `${k}:${v?.deleted ? 'DEL' : (v?.grade || '')}:${v?.term || ''}:${backupTime(v?.updatedAt)}`;
        }).join('|');
      };
      if (!pushOnly) {
        const remote = await window.StudyCommunity.fetchCloudBackup();
        if (remote?.hasBackup && remote.data) {
          cloudRecCount = Number(remote.recordCount || 0);
          cloudAttemptCount = Number(remote.attemptCount || 0);
          cloudSessionCount = Number(remote.sessionCount || 0);
          cloudScheduleAt = backupTime(remote.data.customSchedule?.updatedAt);
          cloudCanvasAt = backupTime(remote.data.canvasSnapshot?.syncedAt);
          cloudEdAt = backupTime(remote.data.edSnapshot?.syncedAt);
          cloudPortalAt = backupTime(remote.data.portalSnapshot?.syncedAt);
          cloudSetCount = Array.isArray(remote.data.customSets) ? remote.data.customSets.length : 0;
          cloudScreenTotal = screenHistoryTotalSec(remote.data.screenHistory);
          cloudExamResCount = isRecord(remote.data.examResults) ? Object.keys(remote.data.examResults).length : 0;
          cloudLoggedGradesFp = loggedGradesFingerprint(remote.data.loggedGrades);
          const msg = restoreWebBackup(remote.data);
          let localMerged = false;
          if (!isStaticWeb) {
            const mRes = await apiPost('/api/sync-merge', remote.data).catch(() => null);
            localMerged = Boolean(
              mRes && (Number(mRes.mergedRecords || 0) > 0 || Number(mRes.addedAttempts || 0) > 0 || Number(mRes.addedSessions || 0) > 0)
            );
          }
          if ((msg && msg.startsWith('Restored ')) || localMerged) {
            mergedFromCloud = true;
            if (isStaticWeb) {
              recomputeWebAnalytics();
              updateHeaderStats();
              if (currentView === 'home') renderHome();
              else if (currentView === 'analytics') renderAnalytics();
              else if (currentView === 'schedule') renderScheduleStudio();
              else if (currentView === 'exams') renderExamsHub();
            } else {
              await refreshBootstrap(false);
            }
          }
        }
      }
      const payload = await buildCloudBackupPayload();
      const localRecCount = Object.keys(payload.progress.records || {}).length;
      const localAttemptCount = (payload.attempts || []).length;
      const localSessionCount = (payload.sessions || []).length;
      const localSetCount = (payload.customSets || []).length;
      const localScreenTotal = screenHistoryTotalSec(payload.screenHistory);
      const localExamResCount = isRecord(payload.examResults) ? Object.keys(payload.examResults).length : 0;
      const localLoggedGradesFp = loggedGradesFingerprint(payload.loggedGrades);
      const scheduleAt = backupTime(payload.customSchedule.updatedAt);
      const canvasAt = backupTime(payload.canvasSnapshot?.syncedAt);
      const edAt = backupTime(payload.edSnapshot?.syncedAt);
      const portalAt = backupTime(payload.portalSnapshot?.syncedAt);
      const hasLocalData = localRecCount > 0 || localAttemptCount > 0 || localSessionCount > 0 || localSetCount > 0 || localScreenTotal > 60 || localExamResCount > 0 || Boolean(localLoggedGradesFp) || scheduleAt > 0 || canvasAt > 0 || edAt > 0 || portalAt > 0;
      const shouldPush = pushOnly || interactive || (hasLocalData && (
        localRecCount !== cloudRecCount || localAttemptCount !== cloudAttemptCount || localSessionCount !== cloudSessionCount ||
        localSetCount !== cloudSetCount || localScreenTotal > cloudScreenTotal + 60 || localExamResCount !== cloudExamResCount || localLoggedGradesFp !== cloudLoggedGradesFp || scheduleAt > cloudScheduleAt || canvasAt > cloudCanvasAt || edAt > cloudEdAt || portalAt > cloudPortalAt || mergedFromCloud
      ));
      if (shouldPush) {
        const res = await window.StudyCommunity.pushCloudBackup(payload);
        cloudSyncMeta = {
          status: 'Synced',
          updatedAt: Number(res?.updatedAt || Date.now()),
          recordCount: Number(res?.recordCount ?? localRecCount),
        };
      } else {
        cloudSyncMeta = {
          status: 'Synced',
          updatedAt: Date.now(),
          recordCount: Math.max(localRecCount, cloudRecCount),
        };
      }
      if (interactive) {
        toast(mergedFromCloud ? 'Study data merged across your devices.' : 'Study data synced across your devices.');
      }
      return true;
    } catch (err) {
      cloudSyncMeta.status = 'Retry';
      if (interactive) toast(err?.message || 'Could not sync progress right now.');
      return false;
    } finally {
      cloudSyncInFlight = false;
      syncSettingsRows();
    }
  }

  function queueCloudSync() {
    if (isDevSandbox()) return;
    if (!window.StudyCommunity?.enabled || !window.StudyCommunity?.isSignedIn?.()) return;
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(() => {
      syncCloudProgress({ pushOnly: true }).catch(() => {});
    }, 2500);
  }

  let adminAutoUnlockAttempted = false;
  let activeShortcutCapture = null;
  function cancelShortcutCapture() {
    if (!activeShortcutCapture) return;
    document.removeEventListener('keydown', activeShortcutCapture.onKey, true);
    activeShortcutCapture = null;
  }

  const SHORTCUT_NB_MAP = Object.freeze({
    solution: { label: 'Vis løsning', desc: 'Vis løsningsforslag og vurderingskriterier' },
    next: { label: 'Sjekk / Neste oppgave', desc: 'Sjekk svar eller gå til neste oppgave' },
    hint: { label: 'Vis hint', desc: 'Vis neste sokratiske hint' },
    reference: { label: 'Vis/skjul emnenotater', desc: 'Åpne eller lukk emnenotater (bevarer skroll)' },
    tutor: { label: 'Vis/skjul Adamlite-veileder', desc: 'Åpne eller lukk sidepanelet med KI-veileder' },
    gotIt: { label: 'Helt riktig (100 %) og neste', desc: 'Bekreft skriftlig svar etter visning' },
    revisit: { label: 'Flagg for repetisjon og neste', desc: 'Legg skriftlig oppgave i kø for repetisjon' },
    flag: { label: 'Flagg oppgave', desc: 'Slå av/på flagg for repetisjon eller eksamensgjennomgang' },
    split: { label: 'Fokus / Delt visning', desc: 'Bytt mellom fokusert og delt arbeidsflate' },
    explorer: { label: 'Emneutforsker', desc: 'Åpne eller lukk sidepanelet for emner og eksamener' },
    pause: { label: 'Pause / Fortsett tidtaker', desc: 'Sett aktiv oppgavetidtaker på pause eller fortsett' },
    break: { label: 'Start studiepause', desc: 'Av som standard for å unngå feiltrykk' },
  });

  function renderSettingsShortcuts() {
    const listEl = document.getElementById('settings-shortcuts-list');
    const resetBtn = document.getElementById('btn-settings-reset-shortcuts');
    const meta = window.StudyRunner?.SHORTCUT_META;
    const getCfg = window.StudyRunner?.getShortcutConfig;
    if (!listEl || !Array.isArray(meta) || typeof getCfg !== 'function') return;

    listEl.setAttribute('data-no-i18n', '');
    if (resetBtn) {
      resetBtn.setAttribute('data-no-i18n', '');
      resetBtn.textContent = tr('Reset defaults', 'Tilbakestill');
    }

    const cfg = getCfg();
    const capturingId = activeShortcutCapture?.actionId || '';

    listEl.innerHTML = meta.map((item) => {
      const bound = cfg[item.id] || '';
      const isCap = capturingId === item.id;
      const keyLabel = isCap ? tr('Press key…', 'Trykk tast…') : (bound ? bound.toUpperCase() : tr('Off', 'Av'));
      const nbMeta = SHORTCUT_NB_MAP[item.id];
      const itemLabel = tr(item.label, nbMeta?.label || item.label);
      const itemDesc = tr(item.desc, nbMeta?.desc || item.desc);
      const bindTitle = isCap
        ? tr('Press any A–Z or 0–9 key (Esc cancels, Backspace clears)', 'Trykk en tast A–Z eller 0–9 (Esc avbryter, Backspace tømmer)')
        : tr('Click to rebind shortcut', 'Klikk for å endre snarvei');
      return `
        <div class="settings-shortcut-row" data-shortcut-row="${esc(item.id)}">
          <div class="settings-shortcut-copy">
            <span class="settings-shortcut-label">${esc(itemLabel)}</span>
            <small class="settings-shortcut-desc">${esc(itemDesc)}</small>
          </div>
          <div class="settings-shortcut-ctrl">
            <button type="button" class="kbd-bind-btn${isCap ? ' is-capturing' : bound ? '' : ' is-off'}" data-bind-shortcut="${esc(item.id)}" title="${esc(bindTitle)}">${esc(keyLabel)}</button>
            ${bound ? `<button type="button" class="kbd-clear-btn" data-clear-shortcut="${esc(item.id)}" title="${esc(tr('Disable this shortcut', 'Deaktiver denne snarveien'))}" aria-label="${esc(tr(`Disable ${itemLabel} shortcut`, `Deaktiver snarvei for ${itemLabel}`))}">&times;</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-bind-shortcut]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const actionId = btn.dataset.bindShortcut;
        if (!actionId) return;
        if (activeShortcutCapture?.actionId === actionId) {
          cancelShortcutCapture();
          renderSettingsShortcuts();
          return;
        }
        cancelShortcutCapture();
        const onKey = (keyEv) => {
          keyEv.preventDefault();
          keyEv.stopPropagation();
          if (keyEv.key === 'Escape') {
            cancelShortcutCapture();
            renderSettingsShortcuts();
            return;
          }
          if (keyEv.key === 'Backspace' || keyEv.key === 'Delete') {
            cancelShortcutCapture();
            window.StudyRunner?.setShortcutKey?.(actionId, '');
            renderSettingsShortcuts();
            toast(tr('Shortcut disabled.', 'Snarvei deaktivert.'));
            return;
          }
          const RESERVED_SHORTCUT_KEYS = new Set(['1', '2', '3', '4', '5', '6', '7', '8', '9', 'a', 'b', 'c', 'd', 'e', 'm']);
          const k = String(keyEv.key || '').trim().toLowerCase();
          if (k.length === 1 && /^[a-z0-9]$/.test(k)) {
            if (RESERVED_SHORTCUT_KEYS.has(k)) {
              toast(
                k === 'm'
                  ? tr('M is reserved for Sound Masker — press another key (or Esc to cancel).', 'M er reservert for lydmaskering — trykk en annen tast (eller Esc for å avbryte).')
                  : tr(
                      `${k.toUpperCase()} is reserved for MCQ answer choices (1–9, A–E) — press another key (or Esc to cancel).`,
                      `${k.toUpperCase()} er reservert for flervalgsalternativer (1–9, A–E) — trykk en annen tast (eller Esc for å avbryte).`
                    )
              );
              return;
            }
            cancelShortcutCapture();
            window.StudyRunner?.setShortcutKey?.(actionId, k);
            renderSettingsShortcuts();
            toast(tr(`Bound to ${k.toUpperCase()}`, `Knyttet til ${k.toUpperCase()}`));
          } else {
            toast(tr('Press a single letter (F–Z, except M) or 0, Backspace to clear, or Esc to cancel.', 'Trykk én bokstav (F–Z, unntatt M) eller 0, Backspace for å tømme, eller Esc for å avbryte.'));
          }
        };
        activeShortcutCapture = { actionId, onKey };
        document.addEventListener('keydown', onKey, true);
        renderSettingsShortcuts();
      });
    });

    listEl.querySelectorAll('[data-clear-shortcut]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        cancelShortcutCapture();
        window.StudyRunner?.setShortcutKey?.(btn.dataset.clearShortcut, '');
        renderSettingsShortcuts();
        toast(tr('Shortcut disabled.', 'Snarvei deaktivert.'));
      });
    });

    if (resetBtn && !resetBtn.dataset.bound) {
      resetBtn.dataset.bound = '1';
      resetBtn.addEventListener('click', () => {
        cancelShortcutCapture();
        window.StudyRunner?.resetShortcuts?.();
        renderSettingsShortcuts();
        toast(tr('Keyboard shortcuts reset to defaults (Break remains Off).', 'Hurtigtaster tilbakestilt til standard (Pause forblir Av).'));
      });
    }
  }

  function syncSettingsRows() {
    window.StudyUI?.devMode?.syncUi?.();
    const communityOn = Boolean(window.StudyCommunity?.enabled);
    const signedIn = Boolean(window.StudyCommunity?.isSignedIn?.());
    const prof = window.StudyCommunity?.getCurrentProfile?.() || null;
    if (signedIn && prof?.isAdmin && prof?.memberKey && members.enabled && !members.isUnlocked() && !adminAutoUnlockAttempted) {
      adminAutoUnlockAttempted = true;
      members.unlock(prof.memberKey, true).then(refreshArchiveViews).catch(() => {});
    }
    const hdrSignIn = document.getElementById('hdr-signin-btn');
    if (hdrSignIn) hdrSignIn.hidden = !communityOn || signedIn;
    const syncTip = document.getElementById('mobile-sync-tip');
    let tipDismissed = false;
    try { tipDismissed = sessionStorage.getItem('study-os-dismiss-mobile-sync') === '1'; } catch {}
    // Only show desktop-sync tip after user has engaged or signed in (don't tell cold phone visitors to leave!)
    syncTip.hidden = !isStaticWeb || !communityOn || tipDismissed ||
      (!signedIn && !boot.analytics?.totalAttempts) ||
      (signedIn && boot.scheduleConfig?.enabled && Boolean(loadWebState().canvasSnapshot));
    document.getElementById('mobile-sync-action').textContent = signedIn ? tr('Open Schedule', 'Åpne timeplan') : tr('Sign in', 'Logg inn');

    const profileAvatar = document.getElementById('settings-profile-avatar');
    const runnerAvatar = document.getElementById('run-profile-avatar');
    const runnerIcon = document.getElementById('run-profile-icon');
    const hasRunnerAvatar = Boolean(signedIn && prof);
    if (runnerAvatar) {
      runnerAvatar.hidden = !hasRunnerAvatar;
      runnerAvatar.style.display = hasRunnerAvatar ? '' : 'none';
      runnerAvatar.innerHTML = hasRunnerAvatar ? window.StudyCommunity.avatarHtml(prof.nickname, prof.avatar, 24) : '';
    }
    if (runnerIcon) {
      runnerIcon.toggleAttribute('hidden', hasRunnerAvatar);
      runnerIcon.style.display = hasRunnerAvatar ? 'none' : '';
    }
    const profileName = document.getElementById('settings-profile-name');
    const modeBadge = document.getElementById('settings-mode-badge');
    if (signedIn && prof) {
      if (profileAvatar) {
        profileAvatar.classList.add('ios-profile-has-avatar');
        profileAvatar.innerHTML = window.StudyCommunity.avatarHtml(prof.nickname, prof.avatar, 44);
      }
      if (profileName) {
        profileName.innerHTML = `${esc(prof.nickname)}${prof.isAdmin ? ' <span class="badge admin-badge" style="font-size:10.5px;padding:1px 7px;vertical-align:middle">Admin</span>' : ''}`;
      }
      if (modeBadge) {
        modeBadge.textContent = isStaticWeb ? tr('Profile', 'Profil') : tr('Desktop · Cloud', 'Desktop · Sky');
        modeBadge.classList.toggle('ios-val-live', !isStaticWeb);
      }
    } else {
      if (profileAvatar && profileAvatar.classList.contains('ios-profile-has-avatar')) {
        profileAvatar.classList.remove('ios-profile-has-avatar');
        profileAvatar.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>';
      }
      if (profileName) profileName.textContent = isStaticWeb && communityOn ? 'Study-OS · Demo' : 'Study-OS';
      if (modeBadge) modeBadge.textContent = isStaticWeb ? (communityOn ? tr('Sign in', 'Logg inn') : 'Web') : (communityOn ? tr('Desktop · Sign in', 'Desktop · Logg inn') : 'Desktop');
    }

    const syncNudgeToggle = document.getElementById('settings-sync-nudge-toggle');
    if (syncNudgeToggle) {
      let enabled = true;
      try { enabled = localStorage.getItem(SYNC_NUDGE_PREF_KEY) !== 'off'; } catch {}
      syncNudgeToggle.checked = enabled;
      if (!syncNudgeToggle.dataset.bound) {
        syncNudgeToggle.dataset.bound = '1';
        syncNudgeToggle.addEventListener('change', () => {
          try {
            if (syncNudgeToggle.checked) {
              localStorage.removeItem(SYNC_NUDGE_PREF_KEY);
              localStorage.removeItem(SYNC_NUDGE_SNOOZE_KEY);
              syncNudgePollDone = false;
              maybeShowTopRightSyncNudge(true);
            } else {
              dismissSyncNudge(true);
            }
          } catch {}
        });
      }
    }

    renderSettingsShortcuts();

    const profileChevron = document.getElementById('settings-profile-chevron');
    if (profileChevron) profileChevron.hidden = !communityOn;
    const profileCard = document.getElementById('settings-profile-card');
    if (profileCard) profileCard.classList.toggle('ios-row-static', !communityOn);

    // Account, Passkeys & Cloud Sync Section (available on both Web & Desktop Edition!)
    const acctSec = document.getElementById('settings-account-section');
    if (acctSec) acctSec.hidden = !communityOn;
    const signinBtn = document.getElementById('settings-signin-btn');
    if (signinBtn) signinBtn.hidden = !communityOn || signedIn;
    const passkeysBtn = document.getElementById('settings-passkeys-btn');
    if (passkeysBtn) passkeysBtn.hidden = !communityOn || !signedIn;
    const cloudSyncBtn = document.getElementById('settings-cloud-sync-btn');
    if (cloudSyncBtn) {
      cloudSyncBtn.hidden = !communityOn || !signedIn;
      const valEl = document.getElementById('settings-sync-value');
      const subEl = document.getElementById('settings-sync-sub');
      if (valEl) {
        valEl.textContent = cloudSyncMeta.status || 'Sync';
        valEl.classList.toggle('ios-val-live', cloudSyncMeta.status === 'Synced');
      }
      if (subEl) {
        if (cloudSyncMeta.status === 'Synced' && cloudSyncMeta.updatedAt) {
          const t = new Date(cloudSyncMeta.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          subEl.textContent = `Last synced ${t} · ${cloudSyncMeta.recordCount} saved records`;
        } else {
          subEl.textContent = 'Syncs answers, FSRS & schedule across your devices';
        }
      }
    }
    const signoutBtn = document.getElementById('settings-signout-btn');
    if (signoutBtn) signoutBtn.hidden = !communityOn || !signedIn;

    const refreshCal = document.getElementById('btn-refresh-cal');
    if (refreshCal) refreshCal.hidden = isStaticWeb;

    const adminBtn = document.getElementById('btn-study-admin');
    if (adminBtn) adminBtn.hidden = isStaticWeb;

    const installPwaBtn = document.getElementById('btn-install-pwa');
    if (installPwaBtn) {
      const showPwaRow = isStaticWeb && !isLoopbackHost();
      installPwaBtn.hidden = !showPwaRow;
      if (showPwaRow) {
        const standalone = window.StudyPWA?.isStandalone?.();
        const canPrompt = window.StudyPWA?.canInstall?.();
        const macSafari = window.StudyPWA?.isMacSafari?.();
        const lblEl = document.getElementById('settings-pwa-label');
        const subEl = document.getElementById('settings-pwa-sub');
        const valEl = document.getElementById('settings-pwa-value');
        if (standalone) {
          if (lblEl) lblEl.textContent = 'Desktop App (Installed)';
          if (subEl) subEl.textContent = 'Running standalone · auto-updates from studyos.no';
          if (valEl) { valEl.textContent = 'Installed'; valEl.classList.add('ios-val-live'); }
        } else if (canPrompt) {
          if (lblEl) lblEl.textContent = 'Install as Desktop App';
          if (subEl) subEl.textContent = '1-click app window · auto-updates from studyos.no';
          if (valEl) { valEl.textContent = 'Install'; valEl.classList.add('ios-val-live'); }
        } else if (macSafari) {
          if (lblEl) lblEl.textContent = 'Add to Dock';
          if (subEl) subEl.textContent = 'Safari → File → Add to Dock for native macOS app';
          if (valEl) { valEl.textContent = 'Guide'; valEl.classList.remove('ios-val-live'); }
        } else {
          if (lblEl) lblEl.textContent = 'Install as Desktop App';
          if (subEl) subEl.textContent = 'Install from browser bar · auto-updates from studyos.no';
          if (valEl) { valEl.textContent = 'Install'; valEl.classList.remove('ios-val-live'); }
        }
      }
    }

    const desktopSetup = document.getElementById('settings-desktop-setup-link');
    if (desktopSetup) desktopSetup.hidden = !isStaticWeb;

    const memberButton = document.getElementById('btn-member-library');
    if (memberButton) {
      const unlocked = members.isUnlocked();
      memberButton.hidden = !members.enabled;
      const valEl = document.getElementById('settings-member-value');
      if (valEl) {
        valEl.textContent = unlocked ? 'Unlocked' : 'Locked';
        valEl.classList.toggle('ios-val-live', unlocked);
      }
      const subEl = document.getElementById('settings-member-sub');
      if (subEl) {
        subEl.textContent = unlocked
          ? 'Tap to lock the archive on this browser'
          : 'Open the encrypted archive with its key';
      }
    }

    const offlineBtn = document.getElementById('btn-save-offline');
    if (offlineBtn) {
      offlineBtn.hidden = !isStaticWeb;
      const saved = offlineStatus === 'Saved for offline';
      const statusEl = document.getElementById('offline-status');
      if (statusEl) statusEl.textContent = offlineStatus || 'Save notes & questions to this browser';
      const valEl = document.getElementById('settings-offline-value');
      if (valEl) {
        valEl.textContent = saved ? 'Saved' : 'Save';
        valEl.classList.toggle('ios-val-live', saved);
      }
    }

    const ca = boot.canvasArchive || {};
    const biSyncBtn = document.getElementById('settings-bi-sync-btn');
    if (biSyncBtn) {
      biSyncBtn.hidden = !isStaticWeb;
      const biSub = document.getElementById('settings-bi-sync-sub');
      const snap = isStaticWeb ? loadWebState().canvasSnapshot : null;
      if (biSub) {
        biSub.textContent = snap?.courses?.length
          ? `${snap.courses.length} synced courses · click to pair or refresh`
          : '1-click Chrome extension for BI Canvas, TimeEdit & Ed';
      }
    }
    const canvasBrowserLink = document.getElementById('settings-canvas-browser-link');
    if (canvasBrowserLink) canvasBrowserLink.hidden = isStaticWeb;
    const syncTime = ca.lastSyncAt ? ca.lastSyncAt.slice(0, 16).replace('T', ' ') : 'Not synced yet';
    const canvasSyncBtn = document.getElementById('settings-canvas-sync-btn');
    if (canvasSyncBtn) {
      canvasSyncBtn.hidden = isStaticWeb || !ca.hasResyncApp;
      const sub = document.getElementById('settings-canvas-sync-sub');
      if (sub) sub.textContent = ca.connected ? `Last sync: ${syncTime}` : 'Pull updated slides, handouts & PDFs';
    }
    const edSyncBtn = document.getElementById('settings-ed-sync-btn');
    if (edSyncBtn) edSyncBtn.hidden = isStaticWeb || !ca.hasResyncApp;
    const addFilesBtn = document.getElementById('settings-add-files-btn');
    if (addFilesBtn) addFilesBtn.hidden = isStaticWeb || !(ca.hasResyncApp && ca.courses?.length);
    const archivePathBtn = document.getElementById('settings-archive-path-btn');
    if (archivePathBtn) {
      archivePathBtn.hidden = isStaticWeb;
      const sub = document.getElementById('settings-archive-path-sub');
      if (sub) sub.textContent = ca.connected ? (ca.archivePath || 'Connected') : 'Not connected — tap to choose folder';
    }

    window.StudyUI.updateSettingsIndicators?.();
  }

  function showRawView(name, { resetScroll = true } = {}) {
    const wasRunner = document.body.classList.contains('in-runner');
    const isRunner = name === 'runner';
    document.body.classList.toggle('in-runner', isRunner);
    document.body.classList.toggle('in-references', name === 'references');
    refreshSiteExplorerIfOpenFn();
    if (!isRunner) {
      if (wasRunner) window.StudyRunner?.pauseIfRunning?.();
      document.body.classList.remove('runner-split-wide', 'runner-split-pdf', 'runner-split-ref', 'runner-foveal-compact');
      const gh = document.getElementById('global-header');
      const rh = document.getElementById('runner-header');
      if (gh) gh.hidden = false;
      if (rh) rh.hidden = true;
      const obsLink = document.getElementById('run-obsidian-app-link');
      if (obsLink) obsLink.hidden = true;
      const railRef = document.getElementById('run-ref-btn');
      if (railRef) railRef.hidden = false;
    }
    if (window.StudyUI?.isReferenceDrawerOpen?.()) window.StudyUI.closeReferenceDrawer();
    if (resetScroll) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    for (const v of ['home', 'references', 'schedule', 'exams', 'course', 'runner', 'analytics', 'community', 'room']) {
      const sec = document.getElementById(`view-${v}`);
      if (sec) sec.hidden = v !== name;
    }
    document.querySelectorAll('.tab-btn, .mobile-dock-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.nav === name);
      if (b.dataset.nav === name) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    if (resetScroll) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    window.StudyTutor.changed();
    window.StudyAiTutor?.syncContext?.();
  }

  async function navigate(viewName, opts = {}) {
    currentView = viewName;
    if (opts.courseId) selectedCourseId = opts.courseId;
    if (opts.refFile) selectedRefFile = opts.refFile;
    if (!opts.fromBoot) {
      window.StudyWebTelemetry?.track?.('tab_view', String(viewName || 'home'));
      if (viewName === 'course' && selectedCourseId) {
        window.StudyWebTelemetry?.track?.('course_open', String(selectedCourseId));
      }
    }
    if (!opts.fromBoot && viewName !== 'course' && window.location.search) {
      const curParams = new URLSearchParams(window.location.search);
      const keepRefQuery = viewName === 'references' && curParams.get('view') === 'references';
      if (!keepRefQuery && (curParams.has('course') || curParams.has('origin') || curParams.has('diff') || curParams.has('dlpfc') || curParams.has('sort'))) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
    const hasScrollTarget = Boolean(opts.focusCourseId || opts.heading || opts.preserveScroll);
    showRawView(viewName, { resetScroll: !opts.preserveScroll });
    // Release massive inactive tab DOM trees (15k–21k nodes each) when navigating to a different top-level view
    if (viewName !== 'references') document.getElementById('references-hub-root')?.replaceChildren();
    if (viewName !== 'exams') document.getElementById('exams-hub-root')?.replaceChildren();
    if (viewName !== 'course') document.getElementById('course-explorer-root')?.replaceChildren();
    updateDocumentTitle(viewName);
    if (viewName === 'home') renderHome();
    else if (viewName === 'references') await renderReferencesHub(opts.refDoc, opts.heading);
    else if (viewName === 'schedule') renderScheduleStudio();
    else if (viewName === 'exams') {
      renderExamsHub(opts.focusCourseId || '');
    } else if (viewName === 'course') await renderCourseExplorer(selectedCourseId, opts.preset || '', opts.filters || null);
    else if (viewName === 'analytics') renderAnalytics();
    else if (viewName === 'community') await window.StudyCommunity.render();
    else if (viewName === 'room') await window.StudyRooms.render();
    if (Number.isFinite(opts.scrollY) && opts.scrollY >= 0) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: opts.scrollY, left: 0, behavior: 'instant' });
      });
    } else if (!hasScrollTarget) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  }

  function updateDocumentTitle(viewName = currentView) {
    const activeCourse = (boot?.catalog || []).find((c) => c.courseId === selectedCourseId);
    const titleMap = {
      home: tr('Study-OS · Free Canvas LMS Sync, Exam Prep & WISEflow Workspace', 'Study-OS · Gratis Canvas-synk, eksamensøving og WISEflow-plattform'),
      references: tr('Course Notes & Reference Hub · Study-OS', 'Emnenotater og formelark · Study-OS'),
      exams: tr('WISEflow Mock Exams Hub · Study-OS', 'WISEflow prøveeksamener · Study-OS'),
      course: activeCourse ? `${activeCourse.code} ${activeCourse.title} · Study-OS` : tr('Courses · Study-OS', 'Emner · Study-OS'),
      schedule: tr('Adaptive Schedule Studio · Study-OS', 'Adaptiv studieplan · Study-OS'),
      analytics: tr('Study Metrics & UPI · Study-OS', 'Studiestatistikk og UPI · Study-OS'),
      community: tr('Study Community · Study-OS', 'Studiefellesskap · Study-OS'),
      room: tr('Study Room · Study-OS', 'Studierom · Study-OS'),
    };
    if (titleMap[viewName]) document.title = titleMap[viewName];
  }

  function daysUntilDateStr(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return null;
    const now = new Date();
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
    const targetUtc = Date.UTC(y, m - 1, d);
    return Math.round((targetUtc - todayUtc) / 86400000);
  }

  function osloDateTimeMs(isoDate, hhmm = '09:00') {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return null;
    const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
    const match = String(hhmm || '09:00').match(/^(\d{1,2}):(\d{2})$/);
    const hh = match ? Number(match[1]) : 9;
    const mm = match ? Number(match[2]) : 0;
    const guessUtc = Date.UTC(y, m - 1, d, hh, mm, 0);
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Oslo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(new Date(guessUtc));
      const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
      const osloAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0);
      return guessUtc - (osloAsUtc - guessUtc);
    } catch {
      return guessUtc - 3600000;
    }
  }

  function examTargetMs(examInfo) {
    if (!examInfo?.date) return null;
    const startTime =
      examInfo.startTime ||
      String(examInfo.notes || '').match(/\b(\d{2}:\d{2})\s*[–-]\s*\d{2}:\d{2}\b/)?.[1] ||
      '09:00';
    return osloDateTimeMs(examInfo.date, startTime);
  }

  function getExamLifecycle(examInfo, nowMs = Date.now()) {
    const startMs = examTargetMs(examInfo);
    if (!Number.isFinite(startMs)) {
      return { status: 'unscheduled', startMs: null, endMs: null, dateLabel: '' };
    }
    const durMs = Math.max(60, Number(examInfo?.durationMinutes || 180)) * 60_000;
    const endMs = startMs + durMs;
    let dateLabel = '';
    try {
      dateLabel = new Intl.DateTimeFormat(uiLocale(), {
        timeZone: 'Europe/Oslo',
        day: 'numeric',
        month: 'short',
      }).format(new Date(startMs));
    } catch {
      dateLabel = String(examInfo?.date || '').slice(5);
    }
    const status = nowMs >= endMs ? 'completed' : nowMs >= startMs ? 'in_progress' : 'upcoming';
    return { status, startMs, endMs, dateLabel };
  }

  function deriveNextTermLabel(nowMs = Date.now()) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Oslo',
        year: 'numeric',
        month: 'numeric',
      }).formatToParts(new Date(nowMs));
      const y = Number(parts.find((p) => p.type === 'year')?.value || new Date(nowMs).getFullYear());
      const m = Number(parts.find((p) => p.type === 'month')?.value || (new Date(nowMs).getMonth() + 1));
      return m >= 8 ? tr(`Spring ${y + 1}`, `Vår ${y + 1}`) : tr(`Autumn ${y}`, `Høst ${y}`);
    } catch {
      const d = new Date(nowMs);
      return d.getMonth() >= 7 ? tr(`Spring ${d.getFullYear() + 1}`, `Vår ${d.getFullYear() + 1}`) : tr(`Autumn ${d.getFullYear()}`, `Høst ${d.getFullYear()}`);
    }
  }

  function compareCoursesByExamLifecycle(a, b, nowMs = Date.now()) {
    const la = getExamLifecycle(a?.examInfo, nowMs);
    const lb = getExamLifecycle(b?.examInfo, nowMs);
    const rank = (s) => (s === 'in_progress' ? 0 : s === 'upcoming' ? 1 : s === 'unscheduled' ? 2 : 3);
    const ra = rank(la.status);
    const rb = rank(lb.status);
    if (ra !== rb) return ra - rb;
    if (la.status === 'upcoming' || la.status === 'in_progress') {
      return (la.startMs || 0) - (lb.startMs || 0);
    }
    if (la.status === 'completed') {
      return (lb.endMs || 0) - (la.endMs || 0);
    }
    return 0;
  }

  function getSyncedCanvasPlannerCourses() {
    const ws = loadWebState();
    const raw = Array.isArray(ws.canvasSnapshot?.courses) ? ws.canvasSnapshot.courses : [];
    const seen = new Set();
    const out = [];
    for (const c of raw) {
      if (!c || isProgramShellCourseSafe(c)) continue;
      const code = String(c.code || '').trim();
      const title = String(c.name || c.title || code || '').trim();
      if (!title) continue;
      const key = (code || title).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const topics = (Array.isArray(c.topics) ? c.topics : Array.isArray(c.modules) ? c.modules : [])
        .slice(0, 8)
        .map((t, idx) => ({ id: String(idx + 1), title: String(typeof t === 'string' ? t : t?.name || '').trim() }))
        .filter((t) => t.title);
      out.push({
        courseId: `canvas:${c.canvasId || c.id || key.replace(/[^a-z0-9]+/g, '-')}`,
        code: code || 'CANVAS',
        title,
        shortTitle: title.slice(0, 34),
        questionCount: Math.max(12, topics.length * 4),
        highDlpfcCount: 4,
        medDlpfcCount: 6,
        lowDlpfcCount: 4,
        examInfo: c.examDate ? { date: String(c.examDate).slice(0, 10) } : {},
        topics,
      });
    }
    return out;
  }

  function normalizeExamPrimaryType(rawType, textHint = '') {
    const t = String(rawType || '').trim().toLowerCase();
    if (t === 'home' || t === 'take_home' || t === 'take-home' || t === 'hjemmeeksamen') return 'home';
    if (t === 'school' || t === 'written' || t === 'skoleeksamen' || t === 'skriftlig') return 'school';
    if (t === 'portfolio' || t === 'mappe' || t === 'mappevurdering') return 'portfolio';
    if (t === 'oral' || t === 'muntlig') return 'oral';
    if (t === 'assignment' || t === 'project' || t === 'paper' || t === 'oppgave' || t === 'innlevering' || t === 'term_paper') return 'assignment';
    if (t === 'mixed' || t === 'combined' || t === 'delvurdering') return 'mixed';
    const hay = String(textHint || '').toLowerCase();
    if (!hay) return '';
    const hasHome = /\b(?:home\s*exam|take[- ]?home|hjemmeeksamen|digital\s+hjemmeeksamen)\b/i.test(hay);
    const hasSchool = /\b(?:school\s*exam|skoleeksamen|flowlock|flowmulti|skriftlig\s+eksamen|written\s+exam)\b/i.test(hay);
    const hasPortfolio = /\b(?:portfolio|mappevurdering|mappeeksamen)\b/i.test(hay);
    const hasOral = /\b(?:oral\s*exam|muntlig\s*eksamen|muntlig)\b/i.test(hay);
    const hasAssign = /\b(?:term\s*paper|semesteroppgave|prosjektoppgave|written\s+assignment|course\s+assignment|innleveringsoppgave|essay)\b/i.test(hay);
    const hits = [hasHome, hasSchool, hasPortfolio, hasOral, hasAssign].filter(Boolean).length;
    if (hits > 1) return 'mixed';
    if (hasHome) return 'home';
    if (hasSchool) return 'school';
    if (hasPortfolio) return 'portfolio';
    if (hasOral) return 'oral';
    if (hasAssign) return 'assignment';
    return '';
  }

  function formatExamDurationToken(duration, durationMinutes) {
    const rawDur = String(duration || '').trim();
    if (rawDur) {
      const mHr = rawDur.match(/^(\d+(?:[.,]\d+)?)\s*(?:hours?|hrs?|timer|t|h)$/i);
      if (mHr) return `${mHr[1].replace(',', '.')}h`;
      const mDay = rawDur.match(/^(\d+)\s*(?:days?|dager|døgn|d)$/i);
      if (mDay) return `${mDay[1]}d`;
      const mMin = rawDur.match(/^(\d+)\s*(?:minutes?|mins?|minutter|min|m)$/i);
      if (mMin) {
        const mins = Number(mMin[1]);
        return mins >= 60 && mins % 60 === 0 ? `${mins / 60}h` : `${mins}m`;
      }
      return rawDur.slice(0, 14);
    }
    const dm = Number(durationMinutes);
    if (Number.isFinite(dm) && dm > 0) {
      if (dm >= 60 && dm % 60 === 0) return `${dm / 60}h`;
      return `${Math.round(dm)}m`;
    }
    return '';
  }

  function normalizeExamPartsList(partsRaw) {
    if (!Array.isArray(partsRaw)) return [];
    return partsRaw
      .filter((p) => p && typeof p === 'object')
      .map((p) => {
        const label = String(p.label || p.name || '').trim();
        const type = normalizeExamPrimaryType(p.type, label) || 'school';
        const w = Number(p.weightPct ?? p.weight);
        const weightPct = Number.isFinite(w) && w > 0 && w <= 100 ? Math.round(w) : null;
        const duration = formatExamDurationToken(p.duration, p.durationMinutes);
        return { type, label, weightPct, duration };
      })
      .filter((p) => Boolean(p.label || p.type || p.weightPct));
  }

  function examTypeDisplayName(type, compact = false) {
    if (type === 'home') return compact ? 'Home' : 'Home Exam';
    if (type === 'school') return compact ? 'School' : 'School Exam';
    if (type === 'portfolio') return 'Portfolio';
    if (type === 'oral') return compact ? 'Oral' : 'Oral Exam';
    if (type === 'assignment') return compact ? 'Assign.' : 'Assignment';
    if (type === 'mixed') return 'Mixed Exam';
    return 'Exam';
  }

  function buildExamFormatTooltip(shortLabel, rawFormat, parts, aids, source) {
    const bits = [];
    const base = String(rawFormat || shortLabel || '').trim();
    if (base) bits.push(base);
    if (parts.length > 0) {
      const partSummary = parts
        .map((p) => {
          const name = p.label || examTypeDisplayName(p.type, false);
          const meta = [p.weightPct != null ? `${p.weightPct}%` : '', p.duration || ''].filter(Boolean).join(', ');
          return meta ? `${name} (${meta})` : name;
        })
        .join(' + ');
      if (partSummary && !base.toLowerCase().includes(partSummary.toLowerCase())) {
        bits.push(`Parts: ${partSummary}`);
      }
    }
    if (aids) bits.push(`Aids: ${aids}`);
    if (source) bits.push(`Source: ${source}`);
    return bits.join(' · ').slice(0, 280);
  }

  function hasStructuredExamFormat(obj) {
    if (!obj || typeof obj !== 'object') return false;
    return Boolean(
      (typeof obj.shortFormat === 'string' && obj.shortFormat.trim()) ||
      (typeof obj.shortLabel === 'string' && obj.shortLabel.trim()) ||
      (typeof obj.primaryType === 'string' && obj.primaryType.trim()) ||
      typeof obj.isHomeExam === 'boolean' ||
      (Number.isFinite(Number(obj.homeExamPct)) && Number(obj.homeExamPct) > 0) ||
      (Array.isArray(obj.parts) && obj.parts.length > 0)
    );
  }

  function resolveExamFormatPill(examInfo, fallbackExamFormat = null) {
    const primaryObj = examInfo && typeof examInfo === 'object' ? examInfo : null;
    const fallbackObj = fallbackExamFormat && typeof fallbackExamFormat === 'object' ? fallbackExamFormat : null;
    const structuredSrc = hasStructuredExamFormat(primaryObj)
      ? primaryObj
      : hasStructuredExamFormat(fallbackObj)
      ? fallbackObj
      : null;

    if (structuredSrc) {
      const otherObj = structuredSrc === primaryObj ? fallbackObj : primaryObj;
      const parts = normalizeExamPartsList(structuredSrc.parts || otherObj?.parts);
      const explicitLabel = String(structuredSrc.shortFormat || structuredSrc.shortLabel || '').replace(/\s+/g, ' ').trim();
      let primaryType = normalizeExamPrimaryType(
        structuredSrc.primaryType,
        explicitLabel || structuredSrc.format || otherObj?.format || ''
      );
      if (!primaryType && parts.length) {
        const uniqTypes = [...new Set(parts.map((p) => p.type).filter(Boolean))];
        primaryType = uniqTypes.length === 1 ? uniqTypes[0] : 'mixed';
      }
      if (!primaryType) {
        primaryType = structuredSrc.isHomeExam === true ? 'home' : 'school';
      }

      const homeParts = parts.filter((p) => p.type === 'home' || /home\s*exam|hjemmeeksamen|take[- ]?home/i.test(p.label));
      const isHomeExam = structuredSrc.isHomeExam === true
        || primaryType === 'home'
        || homeParts.length > 0;

      let homeExamPct = null;
      const rawHomePct = Number(structuredSrc.homeExamPct);
      if (Number.isFinite(rawHomePct) && rawHomePct > 0 && rawHomePct <= 100) {
        homeExamPct = Math.round(rawHomePct);
      } else if (homeParts.length > 0) {
        const sumHome = homeParts.reduce((s, p) => s + (p.weightPct || 0), 0);
        if (sumHome > 0 && sumHome <= 100) homeExamPct = sumHome;
      } else if (isHomeExam && primaryType === 'home') {
        const mPct = explicitLabel.match(/\b(\d{1,3})\s*%/);
        if (mPct) {
          const parsed = Number(mPct[1]);
          if (parsed > 0 && parsed <= 100) homeExamPct = parsed;
        }
      }

      const dur = formatExamDurationToken(
        structuredSrc.duration || otherObj?.duration,
        structuredSrc.durationMinutes || otherObj?.durationMinutes
      );
      const aids = String(structuredSrc.aids || otherObj?.aids || '').trim();
      const source = String(structuredSrc.source || otherObj?.source || '').trim();

      let shortLabel = explicitLabel;
      if (!shortLabel) {
        if (parts.length === 1) {
          const p = parts[0];
          const pName = examTypeDisplayName(p.type || primaryType, false);
          const pDur = p.duration || dur;
          const pctStr = p.weightPct != null ? `${p.weightPct}%` : (homeExamPct != null ? `${homeExamPct}%` : '');
          shortLabel = `${pName}${pDur ? ` ${pDur}` : ''}${pctStr ? ` · ${pctStr}` : ''}`;
        } else if (parts.length === 2 && parts.every((p) => p.weightPct != null)) {
          const ordered = [...parts].sort((a, b) => (a.type === 'home' ? -1 : b.type === 'home' ? 1 : 0));
          if (ordered[0].type === ordered[1].type) {
            shortLabel = `${examTypeDisplayName(ordered[0].type, false)} · ${ordered[0].weightPct}% + ${ordered[1].weightPct}%`;
          } else {
            shortLabel = `${examTypeDisplayName(ordered[0].type, true)} ${ordered[0].weightPct}% + ${examTypeDisplayName(ordered[1].type, true)} ${ordered[1].weightPct}%`;
          }
        } else if (parts.length > 1) {
          if (isHomeExam && homeExamPct != null) {
            shortLabel = `Home ${homeExamPct}% · ${parts.length} parts`;
          } else {
            const pcts = parts.map((p) => p.weightPct).filter((w) => w != null);
            shortLabel = pcts.length
              ? `${examTypeDisplayName(primaryType, false)} · ${pcts.join('/')}%`
              : `${examTypeDisplayName(primaryType, false)} · ${parts.length} parts`;
          }
        } else {
          const pctTail = homeExamPct != null ? ` · ${homeExamPct}%` : '';
          shortLabel = `${examTypeDisplayName(primaryType, false)}${dur ? ` ${dur}` : ''}${pctTail}`;
        }
      }

      if (!shortLabel) return null;
      const tooltip = buildExamFormatTooltip(
        shortLabel,
        structuredSrc.format || otherObj?.format || shortLabel,
        parts,
        aids,
        source
      );
      return {
        shortLabel,
        primaryType,
        isHomeExam,
        homeExamPct,
        aids,
        parts,
        tooltip,
      };
    }

    // Legacy fallback: derive concise label from raw format + notes + durationMinutes
    const rawSrc = (primaryObj && (primaryObj.format || primaryObj.notes))
      ? primaryObj
      : (fallbackObj && (fallbackObj.format || fallbackObj.notes))
      ? fallbackObj
      : null;
    if (!rawSrc) return null;

    const rawFormat = String(rawSrc.format || '').trim();
    const rawNotes = String(rawSrc.notes || '').trim();
    if (!rawFormat && !rawNotes) return null;

    const primaryType = normalizeExamPrimaryType('', rawFormat) || normalizeExamPrimaryType('', rawNotes);
    if (!primaryType) return null;

    const isHomeExam = primaryType === 'home' || /\b(?:home\s*exam|take[- ]?home|hjemmeeksamen)\b/i.test(`${rawFormat} ${rawNotes}`);

    let dur = formatExamDurationToken(rawSrc.duration, rawSrc.durationMinutes);
    if (!dur) {
      const mDur = rawFormat.match(/\b(\d+(?:[.,]\d+)?)\s*(?:-|\s)?(?:hours?|hrs?|timer|h)\b/i);
      if (mDur) dur = `${mDur[1].replace(',', '.')}h`;
      else {
        const mDays = rawFormat.match(/\b(\d+)\s*(?:-|\s)?(?:days?|dager|døgn)\b/i);
        if (mDays) dur = `${mDays[1]}d`;
      }
    }

    let homeExamPct = null;
    let weightPct = null;
    const homePctMatch = `${rawFormat} ${rawNotes}`.match(/(?:home\s*exam(?:\s*\d+)?|hjemmeeksamen|take[- ]?home)[^.·\n]{0,28}?\(\s*(\d{1,3})\s*%/i)
      || `${rawFormat} ${rawNotes}`.match(/(?:home\s*exam(?:\s*\d+)?|hjemmeeksamen|take[- ]?home)[^.·\n]{0,18}?\b(\d{1,3})\s*%/i)
      || `${rawFormat} ${rawNotes}`.match(/(?<![±~])\b(\d{1,3})\s*%\s*(?:home\s*exam|hjemmeeksamen|take[- ]?home)/i);
    if (homePctMatch) {
      const v = Number(homePctMatch[1]);
      if (v > 0 && v <= 100) {
        homeExamPct = v;
        weightPct = v;
      }
    }
    const isMcqOnly = /\b100\s*%\s*mcq\b/i.test(rawFormat);
    if (weightPct == null) {
      const fmtPctMatch = rawFormat.match(/(?<![±~])\b(100|[1-9]0|[1-9]5)\s*%/);
      if (fmtPctMatch) {
        const v = Number(fmtPctMatch[1]);
        if (v > 0 && v <= 100) weightPct = v;
      }
    }
    if (weightPct == null && (primaryType === 'school' || primaryType === 'home' || primaryType === 'portfolio' || primaryType === 'oral')) {
      weightPct = 100;
    }

    let aids = String(rawSrc.aids || '').trim();
    if (!aids) {
      const hay = `${rawFormat} ${rawNotes}`;
      if (/zero\s+formula\s+sheet|no\s+aids|ingen\s+hjelpemidler|closed[- ]?book/i.test(hay)) {
        aids = /zero\s+formula\s+sheet/i.test(hay) ? 'No formula sheet' : 'Closed book';
      } else if (/calculator\s+and\s+ruler/i.test(hay)) {
        aids = 'BI calculator & ruler allowed';
      } else if (/bi[- ]?(?:approved\s+)?calculator|kalkulator/i.test(hay)) {
        aids = 'BI calculator allowed';
      } else if (/open[- ]?book|alle\s+hjelpemidler/i.test(hay)) {
        aids = 'Open book / all aids';
      } else if (/lovsamling|lovdata/i.test(hay)) {
        aids = 'Lovdata / statutes allowed';
      } else if (/strict\s+7-package\s+whitelist/i.test(hay)) {
        aids = '7 Python packages only (no AI)';
      }
    }

    const baseName = examTypeDisplayName(primaryType, false);
    const pctLabel = isMcqOnly ? '100% MCQ' : (weightPct != null ? `${weightPct}%` : '');
    const shortLabel = `${baseName}${dur ? ` ${dur}` : ''}${pctLabel ? ` · ${pctLabel}` : ''}`;
    const parts = weightPct != null
      ? [{ type: primaryType, label: baseName, weightPct, duration: dur }]
      : [];
    const tooltip = buildExamFormatTooltip(shortLabel, rawFormat || shortLabel, parts, aids, '');

    return {
      shortLabel,
      primaryType,
      isHomeExam,
      homeExamPct,
      aids,
      parts,
      tooltip,
    };
  }

  function renderExamFormatPillHtml(fmt, opts = {}) {
    if (!fmt || !fmt.shortLabel) return '';
    let variantCls = 'is-school-exam';
    let iconName = 'file';
    if (fmt.isHomeExam || fmt.primaryType === 'home') {
      variantCls = 'is-home-exam';
      iconName = 'laptop';
    } else if (fmt.primaryType === 'oral') {
      variantCls = 'is-oral-exam';
      iconName = 'message';
    } else if (fmt.primaryType === 'portfolio' || fmt.primaryType === 'assignment' || fmt.primaryType === 'mixed') {
      variantCls = 'is-portfolio-exam';
      iconName = 'book';
    }
    const extraCls = `${opts.compact ? ' is-compact' : ''}${opts.extraClass ? ` ${esc(String(opts.extraClass).trim())}` : ''}`;
    const tip = fmt.tooltip || fmt.shortLabel;
    const icoHtml = uiIco(iconName, { size: 11 });
    return `<span class="course-exam-fmt-pill ${variantCls}${extraCls}" title="${esc(tip)}">${icoHtml}<span>${esc(fmt.shortLabel)}</span></span>`;
  }

  function formatExamHoverTip(examInfoOrCourse, targetMs, fallbackExamFormat = null) {
    const isCourseObj = Boolean(examInfoOrCourse && typeof examInfoOrCourse === 'object' && examInfoOrCourse.examInfo);
    const examInfo = isCourseObj ? examInfoOrCourse.examInfo : examInfoOrCourse;
    if (!examInfo?.date) return '';
    const effectiveTargetMs = Number.isFinite(targetMs) ? targetMs : examTargetMs(examInfo);
    const startTime =
      examInfo.startTime ||
      String(examInfo.notes || '').match(/\b(\d{2}:\d{2})\s*[–-]\s*\d{2}:\d{2}\b/)?.[1] ||
      '09:00';
    let dateLabel = examInfo.date;
    try {
      const dt = new Date(Number.isFinite(effectiveTargetMs) ? effectiveTargetMs : `${examInfo.date}T09:00:00+01:00`);
      dateLabel = new Intl.DateTimeFormat(uiLocale(), {
        weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Oslo',
      }).format(dt);
    } catch {}
    const totalHours = Number.isFinite(effectiveTargetMs) ? Math.max(0, Math.floor((effectiveTargetMs - Date.now()) / 3600000)) : null;
    const fmt = resolveExamFormatPill(examInfo, fallbackExamFormat || (isCourseObj ? examInfoOrCourse.examFormat : null));
    const fmtSuffix = fmt?.shortLabel ? ` · ${fmt.shortLabel}` : '';
    const leftSuffix = totalHours !== null ? ` (${totalHours}${tr('h left', 't igjen')})` : '';
    return `${tr('Exam', 'Eksamen')}: ${dateLabel} · ${startTime} Oslo${leftSuffix}${fmtSuffix}`;
  }

  function formatExamCountdown(targetMs, mode = 'card', nowMs = Date.now(), durationMin = 180) {
    if (!Number.isFinite(targetMs)) return '';
    const diffSec = Math.floor((targetMs - nowMs) / 1000);
    const liveWindowSec = Math.max(3600, Number(durationMin || 180) * 60);
    if (diffSec <= 0) return diffSec > -liveWindowSec ? tr('Live now', 'Pågår nå') : tr('Done', 'Fullført');
    const d = Math.floor(diffSec / 86400);
    const h = Math.floor((diffSec % 86400) / 3600);
    const m = Math.floor((diffSec % 3600) / 60);
    const s = diffSec % 60;
    const totalH = Math.floor(diffSec / 3600);
    const pad = (n) => String(n).padStart(2, '0');
    const hUnit = tr('h', 't');
    if (mode === 'exam') {
      const core = d > 0 ? `${d}d ${pad(h)}${hUnit} ${pad(m)}m ${pad(s)}s` : `${pad(h)}${hUnit} ${pad(m)}m ${pad(s)}s`;
      return `${core} · ${totalH}${hUnit} ${tr('left', 'igjen')}`;
    }
    if (mode === 'hero' || d <= 7) {
      return d > 0 ? `${d}d ${pad(h)}${hUnit} ${pad(m)}m ${pad(s)}s` : `${pad(h)}${hUnit} ${pad(m)}m ${pad(s)}s`;
    }
    return `${d}d ${pad(h)}${hUnit} ${pad(m)}m`;
  }

  let examTickerStarted = false;
  function tickExamCountdowns() {
    if (document.hidden) return;
    const nowMs = Date.now();
    document.querySelectorAll('[data-exam-target-ms]').forEach((el) => {
      const targetMs = Number(el.dataset.examTargetMs);
      if (!Number.isFinite(targetMs)) return;
      const mode = el.dataset.examCountdownMode || 'card';
      const next = formatExamCountdown(targetMs, mode, nowMs);
      if (el.textContent !== next) el.textContent = next;
    });
    refreshExamLogisticsFreshnessPills(nowMs);
  }
  function ensureExamCountdownTicker() {
    if (examTickerStarted) return;
    examTickerStarted = true;
    setInterval(tickExamCountdowns, 1000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) tickExamCountdowns();
    });
  }

  // ---------------------------------------------------------------------------
  // VIEW 1: COMMAND CENTER (Zero-Decision-Fatigue Calendar Hero + Courses Grid)
  // ---------------------------------------------------------------------------
  const BI_SYNC_STALE_DAYS = 5;

  const KNOWN_CANVAS_SCHOOL_LABELS = {
    'canvas.bi.no': 'BI Oslo',
    'bi.instructure.com': 'BI Oslo',
    'canvas.ntnu.no': 'NTNU',
    'ntnu.instructure.com': 'NTNU',
    'canvas.uio.no': 'UiO',
    'uio.instructure.com': 'UiO',
    'mitt.uib.no': 'UiB',
    'uib.instructure.com': 'UiB',
    'uia.instructure.com': 'UiA',
    'canvas.uia.no': 'UiA',
    'canvas.nhh.no': 'NHH',
    'nhh.instructure.com': 'NHH',
    'oslomet.instructure.com': 'OsloMet',
    'canvas.oslomet.no': 'OsloMet',
    'uit.instructure.com': 'UiT',
    'canvas.uit.no': 'UiT',
    'nmbu.instructure.com': 'NMBU',
    'canvas.nmbu.no': 'NMBU',
    'uis.instructure.com': 'UiS',
    'stavanger.instructure.com': 'UiS',
    'canvas.uis.no': 'UiS',
    'usn.instructure.com': 'USN',
    'canvas.usn.no': 'USN',
    'hvl.instructure.com': 'HVL',
    'canvas.hvl.no': 'HVL',
    'kristiania.instructure.com': 'Kristiania',
    'canvas.kristiania.no': 'Kristiania',
    'nord.instructure.com': 'Nord',
    'canvas.nord.no': 'Nord',
    'inn.instructure.com': 'INN',
    'canvas.inn.no': 'INN',
    'hiof.instructure.com': 'HiØ',
    'canvas.hiof.no': 'HiØ',
    'mf.instructure.com': 'MF',
    'canvas.mf.no': 'MF',
    'vid.instructure.com': 'VID',
    'canvas.vid.no': 'VID',
    'aho.instructure.com': 'AHO',
    'canvas.aho.no': 'AHO',
    'nih.instructure.com': 'NIH',
    'canvas.nih.no': 'NIH',
    'khio.instructure.com': 'KHiO',
    'canvas.khio.no': 'KHiO',
  };

  function safeCanvasOrigin(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return 'https://canvas.bi.no';
    try {
      const u = new URL(raw.trim());
      if (u.protocol !== 'https:') return 'https://canvas.bi.no';
      const host = u.hostname.toLowerCase();
      if (Object.hasOwn(KNOWN_CANVAS_SCHOOL_LABELS, host)) return `https://${host}`;
      if (/^canvas\.[a-z0-9-]+\.no$/.test(host)) return `https://${host}`;
      const m = host.match(/^([a-z0-9-]+)\.instructure\.com$/);
      if (m && !['login', 'sso', 'sso-login', 'cdn', 'canvas-cdn', 'community', 'www', 'status'].includes(m[1])) {
        return `https://${host}`;
      }
    } catch {}
    return 'https://canvas.bi.no';
  }

  function safePortalLink(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return 'https://portal.bi.no/';
    try {
      const u = new URL(raw.trim());
      if (u.protocol !== 'https:' || u.username || u.password) return 'https://portal.bi.no/';
      const host = u.hostname.toLowerCase();
      if (host === 'portal.bi.no' || host === 'bi.no' || host === 'www.bi.no' || host === 'canvas.bi.no' || host.endsWith('.bi.no')) {
        return u.toString();
      }
    } catch {}
    return 'https://portal.bi.no/';
  }

  function safeHttpsUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return '';
    try {
      const u = new URL(raw.trim());
      if (u.protocol !== 'https:' || u.username || u.password) return '';
      return u.toString();
    } catch {
      return '';
    }
  }

  const OFFICIAL_ACADEMIC_URL_SUFFIXES = [
    'bi.no', 'ntnu.no', 'uio.no', 'uib.no', 'uia.no', 'nhh.no', 'oslomet.no',
    'uit.no', 'uis.no', 'nmbu.no', 'usn.no', 'hvl.no', 'kristiania.no',
    'nord.no', 'inn.no', 'hiof.no', 'mf.no', 'vid.no', 'aho.no', 'nih.no', 'khio.no',
    'mitt.uib.no', 'oria.no', 'leganto.exlibrisgroup.com', 'talis.com',
    'timeedit.net', 'educloud.no',
  ];
  const OFFICIAL_INSTRUCTURE_SKIP_SUBS = new Set([
    'www', 'login', 'sso', 'sso-login', 'auth', 'cdn', 'canvas-cdn',
    'community', 'docs', 'help', 'status', 'canvas', 'instructure',
  ]);

  function safeOfficialAcademicUrl(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 600 || /[\u0000-\u001f\u007f\s]/.test(trimmed)) return '';
    try {
      const u = new URL(trimmed);
      if (u.protocol !== 'https:' || u.username || u.password || u.port) return '';
      const host = u.hostname.toLowerCase();
      const instMatch = host.match(/^([a-z0-9-]+)\.instructure\.com$/);
      if (instMatch) {
        if (OFFICIAL_INSTRUCTURE_SKIP_SUBS.has(instMatch[1])) return '';
        return u.toString().slice(0, 600);
      }
      if (host === 'instructure.com') return '';
      for (const suffix of OFFICIAL_ACADEMIC_URL_SUFFIXES) {
        if (host === suffix || host.endsWith('.' + suffix)) {
          return u.toString().slice(0, 600);
        }
      }
    } catch {}
    return '';
  }

  function schoolLabelForCanvasOrigin(raw) {
    try {
      const host = new URL(safeCanvasOrigin(raw)).hostname.toLowerCase();
      if (Object.hasOwn(KNOWN_CANVAS_SCHOOL_LABELS, host)) return KNOWN_CANVAS_SCHOOL_LABELS[host];
      const mNo = host.match(/^canvas\.([a-z0-9-]+)\.no$/);
      if (mNo) return mNo[1].toUpperCase();
      const m = host.match(/^([a-z0-9-]+)\.instructure\.com$/);
      if (m) return m[1].length <= 4 ? m[1].toUpperCase() : m[1].charAt(0).toUpperCase() + m[1].slice(1);
    } catch {}
    return 'BI Oslo';
  }

  const SCHOOL_DBH_INST_MAP = [
    ['bi oslo', '8241', 'bi-oslo'],
    ['handelshøyskolen bi', '8241', 'bi-oslo'],
    ['bi norwegian', '8241', 'bi-oslo'],
    ['bi', '8241', 'bi-oslo'],
    ['ntnu', '1150', 'ntnu'],
    ['norges teknisk-naturvitenskapelige', '1150', 'ntnu'],
    ['uio', '1110', 'uio'],
    ['universitetet i oslo', '1110', 'uio'],
    ['university of oslo', '1110', 'uio'],
    ['uib', '1120', 'uib'],
    ['universitetet i bergen', '1120', 'uib'],
    ['university of bergen', '1120', 'uib'],
    ['uia', '1171', 'uia'],
    ['universitetet i agder', '1171', 'uia'],
    ['university of agder', '1171', 'uia'],
    ['nhh', '1240', 'nhh'],
    ['norges handelshøyskole', '1240', 'nhh'],
    ['norwegian school of economics', '1240', 'nhh'],
    ['oslomet', '1175', 'oslomet'],
    ['oslo metropolitan', '1175', 'oslomet'],
    ['uit', '1130', 'uit'],
    ['universitetet i tromsø', '1130', 'uit'],
    ['norges arktiske universitet', '1130', 'uit'],
    ['nmbu', '1173', 'nmbu'],
    ['miljø- og biovitenskapelige', '1173', 'nmbu'],
    ['uis', '1160', 'uis'],
    ['universitetet i stavanger', '1160', 'uis'],
    ['university of stavanger', '1160', 'uis'],
    ['usn', '1176', 'usn'],
    ['universitetet i sørøst-norge', '1176', 'usn'],
    ['hvl', '0238', 'hvl'],
    ['høgskulen på vestlandet', '0238', 'hvl'],
    ['kristiania', '8253', 'kristiania'],
    ['høyskolen kristiania', '8253', 'kristiania'],
    ['nord', '1174', 'nord'],
    ['nord universitet', '1174', 'nord'],
    ['inn', '1177', 'inn'],
    ['innlandet', '1177', 'inn'],
    ['hiø', '0256', 'hiof'],
    ['hiof', '0256', 'hiof'],
    ['høgskolen i østfold', '0256', 'hiof'],
    ['mf', '8221', 'mf'],
    ['mf vitenskapelig', '8221', 'mf'],
    ['vid', '8208', 'vid'],
    ['vid vitenskapelige', '8208', 'vid'],
    ['aho', '1220', 'aho'],
    ['arkitektur- og designhøgskolen', '1220', 'aho'],
    ['nih', '1260', 'nih'],
    ['norges idrettshøgskole', '1260', 'nih'],
    ['khio', '6220', 'khio'],
    ['kunsthøgskolen i oslo', '6220', 'khio'],
  ];

  const HOST_DBH_INST_MAP = [
    ['canvas.bi.no', '8241'],
    ['bi.instructure.com', '8241'],
    ['canvas.ntnu.no', '1150'],
    ['ntnu.instructure.com', '1150'],
    ['canvas.uio.no', '1110'],
    ['uio.instructure.com', '1110'],
    ['mitt.uib.no', '1120'],
    ['uib.instructure.com', '1120'],
    ['uia.instructure.com', '1171'],
    ['canvas.uia.no', '1171'],
    ['canvas.nhh.no', '1240'],
    ['nhh.instructure.com', '1240'],
    ['oslomet.instructure.com', '1175'],
    ['canvas.oslomet.no', '1175'],
    ['uit.instructure.com', '1130'],
    ['canvas.uit.no', '1130'],
    ['nmbu.instructure.com', '1173'],
    ['canvas.nmbu.no', '1173'],
    ['uis.instructure.com', '1160'],
    ['stavanger.instructure.com', '1160'],
    ['canvas.uis.no', '1160'],
    ['usn.instructure.com', '1176'],
    ['canvas.usn.no', '1176'],
    ['hvl.instructure.com', '0238'],
    ['canvas.hvl.no', '0238'],
    ['kristiania.instructure.com', '8253'],
    ['canvas.kristiania.no', '8253'],
    ['nord.instructure.com', '1174'],
    ['canvas.nord.no', '1174'],
    ['inn.instructure.com', '1177'],
    ['canvas.inn.no', '1177'],
    ['hiof.instructure.com', '0256'],
    ['canvas.hiof.no', '0256'],
    ['mf.instructure.com', '8221'],
    ['canvas.mf.no', '8221'],
    ['vid.instructure.com', '8208'],
    ['canvas.vid.no', '8208'],
    ['aho.instructure.com', '1220'],
    ['canvas.aho.no', '1220'],
    ['nih.instructure.com', '1260'],
    ['canvas.nih.no', '1260'],
    ['khio.instructure.com', '6220'],
    ['canvas.khio.no', '6220'],
  ];

  const SCHOOL_SLUG_META = {
    BI: { label: 'BI Oslo', timetableUrl: 'https://cloud.timeedit.net/bi/web/public/ri1Q7.html', timetableLabel: 'BI TimeEdit', examUrl: () => 'https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/' },
    NTNU: { label: 'NTNU', timetableUrl: 'https://tp.educloud.no/ntnu/', timetableLabel: 'NTNU TP', examUrl: (cEnc) => `https://www.ntnu.no/studier/emner/${cEnc}` },
    UIO: { label: 'UiO', timetableUrl: 'https://tp.educloud.no/uio/', timetableLabel: 'UiO TP', examUrl: (cEnc) => `https://www.uio.no/?vrtx=searchuio&query=${cEnc}` },
    UIB: { label: 'UiB', timetableUrl: 'https://tp.educloud.no/uib/', timetableLabel: 'UiB TP', examUrl: (cEnc) => `https://www.uib.no/studier/emner/${String(cEnc || '').toLowerCase()}` },
    UIA: { label: 'UiA', timetableUrl: 'https://tp.educloud.no/uia/', timetableLabel: 'UiA TP', examUrl: (cEnc) => `https://www.uia.no/studier/emner/2026/host/${String(cEnc || '').toLowerCase()}.html` },
    NHH: { label: 'NHH', timetableUrl: 'https://cloud.timeedit.net/nhh/web/', timetableLabel: 'NHH TimeEdit', examUrl: (cEnc) => `https://www.nhh.no/sok/?q=${cEnc}` },
    OSLOMET: { label: 'OsloMet', timetableUrl: 'https://tp.educloud.no/oslomet/', timetableLabel: 'OsloMet TP', examUrl: (cEnc) => `https://student.oslomet.no/studier/-/studieinfo/emne/${cEnc}` },
    UIT: { label: 'UiT', timetableUrl: 'https://tp.educloud.no/uit/', timetableLabel: 'UiT TP', examUrl: (cEnc) => `https://uit.no/utdanning/emner?p_searchstring=${cEnc}` },
    NMBU: { label: 'NMBU', timetableUrl: 'https://cloud.timeedit.net/nmbu/web/', timetableLabel: 'NMBU TimeEdit', examUrl: (cEnc) => `https://www.nmbu.no/emne/${cEnc}` },
    UIS: { label: 'UiS', timetableUrl: 'https://tp.educloud.no/uis/', timetableLabel: 'UiS TP', examUrl: (cEnc) => `https://www.uis.no/nb/course/${cEnc}` },
    USN: { label: 'USN', timetableUrl: 'https://cloud.timeedit.net/usn/web/', timetableLabel: 'USN TimeEdit', examUrl: (cEnc) => `https://www.usn.no/studier/emner/?q=${cEnc}` },
    HVL: { label: 'HVL', timetableUrl: 'https://tp.educloud.no/hvl/', timetableLabel: 'HVL TP', examUrl: (cEnc) => `https://www.hvl.no/studier/studieprogram/emne/${cEnc}` },
    HK: { label: 'Kristiania', timetableUrl: 'https://cloud.timeedit.net/kristiania/web/', timetableLabel: 'Kristiania TimeEdit', examUrl: (cEnc) => `https://www.kristiania.no/sok/?q=${cEnc}` },
    NORD: { label: 'Nord', timetableUrl: 'https://cloud.timeedit.net/nord/web/', timetableLabel: 'Nord TimeEdit', examUrl: (cEnc) => `https://www.nord.no/studier/emner/${cEnc}` },
    INN: { label: 'INN', timetableUrl: 'https://cloud.timeedit.net/inn/web/', timetableLabel: 'INN TimeEdit', examUrl: (cEnc) => `https://www.inn.no/studier/emner/?q=${cEnc}` },
    HIOF: { label: 'HiØ', timetableUrl: 'https://tp.educloud.no/hiof/', timetableLabel: 'HiØ TP', examUrl: (cEnc) => `https://www.hiof.no/studier/emner/?q=${cEnc}` },
    MF: { label: 'MF', timetableUrl: 'https://cloud.timeedit.net/mf/web/', timetableLabel: 'MF TimeEdit', examUrl: (cEnc) => `https://www.mf.no/studier/emner/${cEnc}` },
    VID: { label: 'VID', timetableUrl: 'https://cloud.timeedit.net/vid/web/', timetableLabel: 'VID TimeEdit', examUrl: (cEnc) => `https://www.vid.no/studier/emner/?q=${cEnc}` },
    AHO: { label: 'AHO', timetableUrl: 'https://cloud.timeedit.net/aho/web/', timetableLabel: 'AHO TimeEdit', examUrl: (cEnc) => `https://aho.no/en/search?q=${cEnc}` },
    NIH: { label: 'NIH', timetableUrl: 'https://cloud.timeedit.net/nih/web/', timetableLabel: 'NIH TimeEdit', examUrl: (cEnc) => `https://www.nih.no/studier/emner/?q=${cEnc}` },
    KHIO: { label: 'KHiO', timetableUrl: 'https://cloud.timeedit.net/khio/web/', timetableLabel: 'KHiO TimeEdit', examUrl: (cEnc) => `https://khio.no/search?q=${cEnc}` },
  };

  const SCHOOL_NAME_TO_SLUG = {
    'bi': 'BI', 'bi oslo': 'BI', 'bi-oslo': 'BI', 'handelshøyskolen bi': 'BI', 'bi norwegian business school': 'BI',
    'ntnu': 'NTNU', 'norges teknisk-naturvitenskapelige universitet': 'NTNU',
    'uio': 'UIO', 'universitetet i oslo': 'UIO', 'university of oslo': 'UIO',
    'uib': 'UIB', 'universitetet i bergen': 'UIB', 'university of bergen': 'UIB',
    'uia': 'UIA', 'universitetet i agder': 'UIA', 'university of agder': 'UIA',
    'nhh': 'NHH', 'norges handelshøyskole': 'NHH', 'norwegian school of economics': 'NHH',
    'oslomet': 'OSLOMET', 'oslo metropolitan university': 'OSLOMET',
    'uit': 'UIT', 'universitetet i tromsø': 'UIT', 'uit norges arktiske universitet': 'UIT',
    'nmbu': 'NMBU', 'norges miljø- og biovitenskapelige universitet': 'NMBU',
    'uis': 'UIS', 'universitetet i stavanger': 'UIS', 'university of stavanger': 'UIS',
    'usn': 'USN', 'universitetet i sørøst-norge': 'USN',
    'hvl': 'HVL', 'høgskulen på vestlandet': 'HVL',
    'kristiania': 'HK', 'hk': 'HK', 'høyskolen kristiania': 'HK', 'kristiania university college': 'HK',
    'nord': 'NORD', 'nord universitet': 'NORD', 'nord university': 'NORD',
    'inn': 'INN', 'universitetet i innlandet': 'INN', 'høgskolen i innlandet': 'INN', 'inland norway university': 'INN',
    'hiø': 'HIOF', 'hiof': 'HIOF', 'høgskolen i østfold': 'HIOF', 'østfold university college': 'HIOF',
    'mf': 'MF', 'mf vitenskapelig høyskole': 'MF', 'mf norwegian school of theology': 'MF',
    'vid': 'VID', 'vid vitenskapelige høgskole': 'VID', 'vid specialized university': 'VID',
    'aho': 'AHO', 'arkitektur- og designhøgskolen i oslo': 'AHO', 'oslo school of architecture and design': 'AHO',
    'nih': 'NIH', 'norges idrettshøgskole': 'NIH', 'norwegian school of sport sciences': 'NIH',
    'khio': 'KHIO', 'kunsthøgskolen i oslo': 'KHIO', 'oslo national academy of the arts': 'KHIO',
  };

  function canonicalSchoolSlug(schoolName = '', canvasOrigin = '') {
    const sLow = String(schoolName || '').trim().toLowerCase();
    if (sLow) {
      if (Object.hasOwn(SCHOOL_NAME_TO_SLUG, sLow)) return SCHOOL_NAME_TO_SLUG[sLow];
      for (const [k, slug] of Object.entries(SCHOOL_NAME_TO_SLUG)) {
        if (k.length > 2 && sLow.includes(k)) return slug;
      }
    }
    if (canvasOrigin) {
      try {
        const host = new URL(safeCanvasOrigin(canvasOrigin)).hostname.toLowerCase();
        if (Object.hasOwn(KNOWN_CANVAS_SCHOOL_LABELS, host)) {
          const lbl = KNOWN_CANVAS_SCHOOL_LABELS[host].toLowerCase();
          if (Object.hasOwn(SCHOOL_NAME_TO_SLUG, lbl)) return SCHOOL_NAME_TO_SLUG[lbl];
        }
        const m = host.match(/^(?:canvas\.)?([a-z0-9-]+)\.(?:instructure\.com|no)$/);
        if (m) {
          const sub = m[1].toLowerCase();
          if (Object.hasOwn(SCHOOL_NAME_TO_SLUG, sub)) return SCHOOL_NAME_TO_SLUG[sub];
          return sub.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 10);
        }
      } catch {}
    }
    return '';
  }

  function slugFromCourseKey(courseKey = '') {
    const ck = String(courseKey || '').trim().toUpperCase();
    const dash = ck.indexOf('-');
    if (dash <= 0) return '';
    const prefix = ck.slice(0, dash);
    if (Object.hasOwn(SCHOOL_SLUG_META, prefix)) return prefix;
    if (Object.hasOwn(SCHOOL_NAME_TO_SLUG, prefix.toLowerCase())) return SCHOOL_NAME_TO_SLUG[prefix.toLowerCase()];
    return '';
  }

  function sameSchoolOrUnspecified(schoolA, originA, schoolB, originB) {
    const slugA = canonicalSchoolSlug(schoolA, originA);
    const slugB = canonicalSchoolSlug(schoolB, originB);
    if (!slugA || !slugB) return true;
    return slugA === slugB;
  }

  function defaultTimetableForSchool(schoolName = '', canvasOrigin = '') {
    const slug = canonicalSchoolSlug(schoolName, canvasOrigin);
    if (slug && Object.hasOwn(SCHOOL_SLUG_META, slug)) {
      const m = SCHOOL_SLUG_META[slug];
      return { timetableUrl: m.timetableUrl, timetableLabel: m.timetableLabel };
    }
    return { timetableUrl: 'https://cloud.timeedit.net/', timetableLabel: 'TimeEdit / TP' };
  }

  function resolveCourseExamInfo(course, schoolName = '', canvasOrigin = '') {
    const linksRaw = Array.isArray(course?.examLinks) ? course.examLinks : [];
    const validLinks = linksRaw
      .map((l) => ({
        label: String(l?.label || '').trim(),
        url: safeOfficialAcademicUrl(l?.url),
        year: l?.year ? String(l.year).trim() : '',
        semester: l?.semester ? String(l.semester).trim() : '',
        kind: l?.kind ? String(l.kind).trim() : '',
      }))
      .filter((l) => Boolean(l.url));
    const sharedOfficial = safeOfficialAcademicUrl(course?.officialExamUrl);
    const syllabusUrl = safeOfficialAcademicUrl(course?.syllabusUrl);
    if (validLinks.length > 0) {
      const primary = sharedOfficial || validLinks[0].url;
      const tip = validLinks.length > 1
        ? `${validLinks.length} official past exam links shared (${validLinks[0].label || 'Official exam archive'})`
        : (validLinks[0].label || 'Official university exam archive');
      return { url: primary, count: validLinks.length, links: validLinks, isShared: true, syllabusUrl, tooltip: tip };
    }
    if (sharedOfficial) {
      return { url: sharedOfficial, count: 1, links: [], isShared: true, syllabusUrl, tooltip: 'Verified official university exam archive' };
    }
    const cTrim = String(course?.code || '').trim();
    if (!cTrim) return { url: '', count: 0, links: [], isShared: false, syllabusUrl, tooltip: '' };
    const slug = canonicalSchoolSlug(schoolName || course?.school || '', canvasOrigin || course?.canvasOrigin || '');
    // Prefer verified HTTP-200 deep links from emnebase.json (direct archive or course page) over generic search links!
    const dbh = window.StudyMajorTracks?.getDbhEntry?.(cTrim, schoolName || course?.school || slug || '') || null;
    const dbhArchive = safeOfficialAcademicUrl(dbh?.examArchiveUrl);
    const dbhCourse = safeOfficialAcademicUrl(dbh?.courseUrl);
    if (dbhArchive || dbhCourse) {
      const resolvedUrl = dbhArchive || dbhCourse;
      const resolvedSyllabus = syllabusUrl || dbhCourse;
      const tip = dbhArchive
        ? (dbh.examArchiveLabel || `Verified ${dbh.school || slug} past exam archive`)
        : `Verified ${dbh.school || slug} course & exam page`;
      return { url: resolvedUrl, count: dbhArchive ? 1 : 0, links: [], isShared: Boolean(dbhArchive), isVerified: true, syllabusUrl: resolvedSyllabus, tooltip: tip };
    }
    if (slug && Object.hasOwn(SCHOOL_SLUG_META, slug)) {
      const url = SCHOOL_SLUG_META[slug].examUrl(encodeURIComponent(cTrim));
      return { url, count: 0, links: [], isShared: false, syllabusUrl, tooltip: `Official ${SCHOOL_SLUG_META[slug].label} course & exam page` };
    }
    return { url: '', count: 0, links: [], isShared: false, syllabusUrl, tooltip: '' };
  }

  function buildCommunityAssetIndex(commSheets = [], approvedSets = [], commCourses = []) {
    const sheetByKey = new Map();
    const sheetsByBareCode = new Map();
    for (const sh of commSheets || []) {
      if (!sh) continue;
      const ck = String(sh.courseKey || '').trim().toUpperCase();
      const nc = normCourseCodeSafe(sh.code);
      const shSlug = canonicalSchoolSlug(sh.school || '', sh.canvasOrigin || '') || slugFromCourseKey(ck);
      if (ck && !sheetByKey.has(ck)) sheetByKey.set(ck, sh);
      if (shSlug && nc) {
        const scKey = `${shSlug}:${nc}`;
        if (!sheetByKey.has(scKey)) sheetByKey.set(scKey, sh);
        const dashKey = `${shSlug}-${nc}`;
        if (!sheetByKey.has(dashKey)) sheetByKey.set(dashKey, sh);
      }
      if (nc) {
        if (!sheetsByBareCode.has(nc)) sheetsByBareCode.set(nc, []);
        sheetsByBareCode.get(nc).push(sh);
      }
    }

    const approvedByKey = new Map();
    const approvedByBareCode = new Map();
    for (const s of approvedSets || []) {
      if (!s) continue;
      const ck = String(s.courseKey || '').trim().toUpperCase();
      const nc = normCourseCodeSafe(s.code);
      const sSlug = canonicalSchoolSlug(s.school || '', s.canvasOrigin || '') || slugFromCourseKey(ck);
      if (ck) {
        if (!approvedByKey.has(ck)) approvedByKey.set(ck, []);
        approvedByKey.get(ck).push(s);
      }
      if (sSlug && nc) {
        const scKey = `${sSlug}:${nc}`;
        if (!approvedByKey.has(scKey)) approvedByKey.set(scKey, []);
        approvedByKey.get(scKey).push(s);
      }
      if (nc) {
        if (!approvedByBareCode.has(nc)) approvedByBareCode.set(nc, []);
        approvedByBareCode.get(nc).push(s);
      }
    }

    const courseByKey = new Map();
    const coursesByBareCode = new Map();
    for (const c of commCourses || []) {
      if (!c) continue;
      const ck = String(c.courseKey || c.id || '').trim().toUpperCase();
      const nc = normCourseCodeSafe(c.code);
      const cOrigin = c.canvasOrigin ? safeCanvasOrigin(c.canvasOrigin) : '';
      const cSchool = (typeof c.school === 'string' && c.school.trim())
        ? c.school.trim()
        : (cOrigin ? schoolLabelForCanvasOrigin(cOrigin) : '');
      const cSlug = canonicalSchoolSlug(cSchool, cOrigin) || slugFromCourseKey(ck);
      if (ck && !courseByKey.has(ck)) courseByKey.set(ck, c);
      if (cSlug && nc) {
        const scKey = `${cSlug}:${nc}`;
        if (!courseByKey.has(scKey)) courseByKey.set(scKey, c);
      }
      if (nc) {
        if (!coursesByBareCode.has(nc)) coursesByBareCode.set(nc, []);
        coursesByBareCode.get(nc).push(c);
      }
    }

    const findMatchedSheet = (code, { courseKey = '', school = '', canvasOrigin = '', fallbackCode = '' } = {}) => {
      const ck = String(courseKey || '').trim().toUpperCase();
      if (ck && sheetByKey.has(ck)) return sheetByKey.get(ck);
      const targetSlug = canonicalSchoolSlug(school, canvasOrigin) || slugFromCourseKey(ck);
      const codes = [normCourseCodeSafe(code), normCourseCodeSafe(fallbackCode)].filter(Boolean);
      for (const nc of codes) {
        if (targetSlug) {
          const hit = sheetByKey.get(`${targetSlug}:${nc}`) || sheetByKey.get(`${targetSlug}-${nc}`);
          if (hit) return hit;
        }
        const candidates = sheetsByBareCode.get(nc) || [];
        const safeHit = candidates.find((sh) => {
          const shSlug = canonicalSchoolSlug(sh.school || '', sh.canvasOrigin || '') || slugFromCourseKey(sh.courseKey);
          return !targetSlug || !shSlug || shSlug === targetSlug;
        });
        if (safeHit) return safeHit;
      }
      return null;
    };

    const findMatchedApprovedSets = (code, { courseKey = '', school = '', canvasOrigin = '', fallbackCode = '' } = {}) => {
      const ck = String(courseKey || '').trim().toUpperCase();
      const targetSlug = canonicalSchoolSlug(school, canvasOrigin) || slugFromCourseKey(ck);
      const out = [];
      const seen = new Set();
      const pushList = (arr) => {
        for (const item of arr || []) {
          if (!item || seen.has(item.id)) continue;
          seen.add(item.id);
          out.push(item);
        }
      };
      if (ck && approvedByKey.has(ck)) pushList(approvedByKey.get(ck));
      const codes = [normCourseCodeSafe(code), normCourseCodeSafe(fallbackCode)].filter(Boolean);
      for (const nc of codes) {
        if (targetSlug) pushList(approvedByKey.get(`${targetSlug}:${nc}`));
        const candidates = approvedByBareCode.get(nc) || [];
        pushList(candidates.filter((s) => {
          const sSlug = canonicalSchoolSlug(s.school || '', s.canvasOrigin || '') || slugFromCourseKey(s.courseKey);
          return !targetSlug || !sSlug || sSlug === targetSlug;
        }));
      }
      return out;
    };

    const findMatchedCourse = (code, { courseKey = '', school = '', canvasOrigin = '' } = {}) => {
      const ck = String(courseKey || '').trim().toUpperCase();
      if (ck && courseByKey.has(ck)) return courseByKey.get(ck);
      const targetSlug = canonicalSchoolSlug(school, canvasOrigin) || slugFromCourseKey(ck);
      const nc = normCourseCodeSafe(code);
      if (!nc) return null;
      if (targetSlug && courseByKey.has(`${targetSlug}:${nc}`)) return courseByKey.get(`${targetSlug}:${nc}`);
      const candidates = coursesByBareCode.get(nc) || [];
      return candidates.find((c) => {
        const cOrigin = c.canvasOrigin ? safeCanvasOrigin(c.canvasOrigin) : '';
        const cSchool = c.school || (cOrigin ? schoolLabelForCanvasOrigin(cOrigin) : '');
        const cSlug = canonicalSchoolSlug(cSchool, cOrigin) || slugFromCourseKey(c.courseKey || c.id);
        return !targetSlug || !cSlug || cSlug === targetSlug;
      }) || null;
    };

    return { findMatchedSheet, findMatchedApprovedSets, findMatchedCourse };
  }

  function summarizeMatchedCommunityAssets(matchedAssets, syncedCourseCount = 0) {
    if (!matchedAssets || typeof matchedAssets !== 'object') return { matchedCount: 0, text: '' };
    const entries = Object.entries(matchedAssets).filter(([, v]) => v && typeof v === 'object');
    let readyCount = 0;
    let hasSheet = false;
    let hasSets = false;
    let hasExams = false;
    for (const [, info] of entries) {
      const sheetOk = Boolean(info.hasReferenceSheet);
      const setOk = Number(info.approvedSetCount || 0) > 0;
      const examOk = Number(info.examLinkCount || 0) > 0 || Boolean(safeOfficialAcademicUrl(info.officialExamUrl));
      if (sheetOk || setOk || examOk || info.verified) {
        readyCount += 1;
        if (sheetOk) hasSheet = true;
        if (setOk) hasSets = true;
        if (examOk) hasExams = true;
      }
    }
    if (!readyCount) return { matchedCount: 0, text: '' };
    const parts = [];
    if (hasSheet) parts.push('sheets');
    if (hasSets) parts.push('study sets');
    if (hasExams) parts.push('exam links');
    const assetNoun = parts.length ? parts.join('/') : 'course assets';
    const totalCourses = Math.max(Number(syncedCourseCount || 0), entries.length);
    const prefix = totalCourses > 0 ? `Synced ${totalCourses} course${totalCourses === 1 ? '' : 's'} — ` : '';
    return {
      matchedCount: readyCount,
      text: `${prefix}${readyCount} already ${readyCount === 1 ? 'has' : 'have'} verified community ${assetNoun} ready`,
    };
  }

  function isPublicProfileVal(val) {
    const s = String(val || '').trim();
    return Boolean(s && s.toLowerCase() !== 'prefer not to say');
  }

  function normCourseCodeSafe(raw) {
    if (window.StudyMajorTracks?.normCode) {
      return window.StudyMajorTracks.normCode(raw);
    }
    return String(raw || '').trim().toUpperCase().replace(/[\s-]+/g, '');
  }

  function isProgramShellCourseSafe(course) {
    if (!course || typeof course !== 'object') return false;
    if (window.StudyMajorTracks?.isProgramShellCourse) {
      return Boolean(window.StudyMajorTracks.isProgramShellCourse(course));
    }
    const title = String(course.name || course.title || '').trim();
    const code = String(course.code || '').trim();
    if (/^(?:bachelor|master|msc|bsc|bba|mba|studieprogram|programrom|studentinformasjon|studieinformasjon|canvas\s*(?:guide|sandbox)|onboarding|bibliotek)\b/i.test(title)) {
      return true;
    }
    if (!code && /\b(?:bachelor\s+(?:in|i)|master\s+(?:in|i)|degree\s+programme|studieprogram|programrom)\b/i.test(title)) {
      return true;
    }
    return false;
  }

  function resolveDbhInstForSchool(schoolName = '', canvasOrigin = '') {
    const sLow = String(schoolName || '').trim().toLowerCase();
    if (sLow) {
      for (const [needle, inst] of SCHOOL_DBH_INST_MAP) {
        if (sLow === needle || (needle.length > 2 && sLow.includes(needle))) return inst;
      }
    }
    if (canvasOrigin) {
      try {
        const host = new URL(safeCanvasOrigin(canvasOrigin)).hostname.toLowerCase();
        for (const [h, inst] of HOST_DBH_INST_MAP) {
          if (host === h) return inst;
        }
      } catch {}
    }
    return '';
  }

  function emnebaseUniSlugForInst(inst = '', schoolName = '') {
    const code = String(inst || '').trim();
    if (code) {
      for (const [, iCode, slug] of SCHOOL_DBH_INST_MAP) {
        if (iCode === code) return slug;
      }
    }
    const sLow = String(schoolName || '').trim().toLowerCase();
    if (sLow) {
      for (const [needle, , slug] of SCHOOL_DBH_INST_MAP) {
        if (sLow === needle || (needle.length > 2 && sLow.includes(needle))) return slug;
      }
    }
    return '';
  }

  function getSyncFreshnessSafe(lastSeenAt, staleDays = 14) {
    const ts = typeof lastSeenAt === 'number' ? lastSeenAt : Date.parse(String(lastSeenAt || ''));
    if (window.StudyMajorTracks?.getSyncFreshness) {
      return window.StudyMajorTracks.getSyncFreshness(Number.isFinite(ts) ? ts : lastSeenAt, staleDays);
    }
    if (!Number.isFinite(ts) || ts <= 0) {
      return { stale: false, ageDays: null, label: '' };
    }
    const ageDays = Math.max(0, Math.floor((Date.now() - ts) / 86_400_000));
    return {
      stale: ageDays > staleDays,
      ageDays,
      label: ageDays === 0 ? 'Synced today' : `Synced ${ageDays}d ago`,
    };
  }

  function dbhTierClass(entry) {
    if (!entry) return 'tier-c';
    const avg = entry.avg != null ? Number(entry.avg) : NaN;
    if (Number.isFinite(avg)) {
      if (avg >= 3.5) return 'tier-ab';
      if (avg >= 2.5) return 'tier-c';
      if (avg >= 1.5) return 'tier-de';
      return 'tier-f';
    }
    const fail = Number(entry.failPct);
    if (Number.isFinite(fail)) {
      if (fail >= 25) return 'tier-f';
      if (fail >= 12) return 'tier-de';
    }
    return 'tier-ab';
  }

  function renderDbhPillHtml(entry, modalOpts = {}) {
    if (!entry) return '';
    const isNb = window.StudyI18n?.getLang?.() === 'nb';
    const tier = dbhTierClass(entry);
    const avg = entry.avg != null ? Number(entry.avg) : NaN;
    const fail = entry.failPct != null ? Number(entry.failPct) : NaN;
    const failStr = Number.isFinite(fail)
      ? (fail >= 10 ? `${Math.round(fail)}%` : `${fail.toFixed(1)}%`)
      : '';
    const avgWord = isNb ? 'Snitt' : 'Avg';
    const failWord = isNb ? 'Stryk' : 'Fail';
    const rawGrade = String(entry.grade || '').trim();
    const gradeDisplay = (!isNb && rawGrade.toLowerCase() === 'bestått')
      ? 'Pass'
      : (rawGrade || (isNb ? 'B/IB' : 'Pass/Fail'));
    const text = Number.isFinite(avg)
      ? `${avgWord} ${gradeDisplay} (${avg.toFixed(2)})${failStr ? ` · ${failWord} ${failStr}` : ''}`.replace(/\s+/g, ' ').trim()
      : `${gradeDisplay}${failStr ? ` · ${failWord} ${failStr}` : ''}`;
    const totalTxt = Number(entry.total || 0) > 0
      ? `${Number(entry.total).toLocaleString(isNb ? 'nb-NO' : 'en-US')} ${isNb ? 'kandidater' : 'candidates'} · `
      : '';
    const tip = isNb
      ? `HK-dir DBH offisiell karakterstatistikk (${totalTxt}klikk for 5-års trend og anonym kohort)`
      : `HK-dir DBH official exam stats (${totalTxt}click for 5-year trend & anonymous cohort)`;
    return `<button type="button" class="course-dbh-pill ${tier}" data-dbh-open="1" data-dbh-course-id="${esc(modalOpts.courseId || '')}" data-dbh-code="${esc(modalOpts.code || entry.code || '')}" data-dbh-inst="${esc(modalOpts.inst || entry.inst || '')}" data-dbh-name="${esc(modalOpts.name || entry.name || '')}" data-dbh-school="${esc(modalOpts.school || entry.school || '')}" title="${esc(tip)}">${esc(text)}</button>`;
  }

  function bindDbhPillClicks(container) {
    if (!container) return;
    container.querySelectorAll('[data-dbh-open]').forEach((btn) => {
      if (btn.dataset.dbhBound === '1') return;
      btn.dataset.dbhBound = '1';
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        window.StudyGradesMetrics?.openModalForCourse?.({
          courseId: btn.dataset.dbhCourseId || '',
          code: btn.dataset.dbhCode || '',
          inst: btn.dataset.dbhInst || '',
          name: btn.dataset.dbhName || '',
          school: btn.dataset.dbhSchool || '',
        });
      });
    });
  }

  function renderPensumBtnHtml(opts = {}, extraClass = '') {
    const summary = opts.summary || null;
    const count = Number(summary?.count || 0);
    const label = tr(count > 0 ? `Books (${count})` : 'Reading list', count > 0 ? `Pensum (${count})` : 'Pensum');
    const cls = ['ghost-btn', extraClass, 'roadmap-pensum-btn', count > 0 ? 'has-pensum' : '']
      .filter(Boolean)
      .join(' ');
    const tip = count > 0 && summary?.firstTitle
      ? tr(`Required books & live Norli/ARK NOK prices (${summary.firstTitle})`, `Pensumbøker og priser fra Norli/ARK (${summary.firstTitle})`)
      : tr('Check required textbooks, last year diff & live Norli/ARK NOK prices', 'Sjekk pensumbøker, endringer fra i fjor og priser hos Norli/ARK');
    return `<button type="button" class="${cls}" data-no-i18n data-pensum-open="1" data-pensum-inst="${esc(opts.inst || '')}" data-pensum-code="${esc(opts.code || '')}" data-pensum-dbh-code="${esc(opts.dbhCode || '')}" data-pensum-name="${esc(opts.name || '')}" data-pensum-school="${esc(opts.school || '')}" data-pensum-term="${esc(opts.termHint || '')}" title="${esc(tip)}">${esc(label)}</button>`;
  }

  function renderPensumHintHtml(summary) {
    if (!summary || !(summary.count > 0)) return '';
    const bookWord = summary.count === 1 ? tr('1 book', '1 bok') : tr(`${summary.count} books`, `${summary.count} bøker`);
    let tail = tr('Check NOK prices', 'Sjekk priser');
    let cls = '';
    if (summary.diffStatus === 'unchanged') {
      tail = tr('Same as last year', 'Samme som i fjor');
      cls = ' is-unchanged';
    } else if (summary.diffStatus === 'updated') {
      tail = tr('Updated vs last year', 'Oppdatert fra i fjor');
      cls = ' is-updated';
    } else if (summary.books?.[0]?.freeOerUrl) {
      tail = tr('Free Open Access', 'Gratis Open Access');
      cls = ' is-unchanged';
    }
    return `<div class="roadmap-pensum-hint${cls}" data-no-i18n title="${esc(summary.firstTitle || '')}">${esc(bookWord)} · ${esc(tail)}</div>`;
  }

  function bindPensumModalClicks(container) {
    if (!container || container.dataset.pensumBound === '1') return;
    container.dataset.pensumBound = '1';
    container.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('[data-pensum-open="1"]');
      if (!btn || !container.contains(btn)) return;
      ev.stopPropagation();
      window.StudyPensumModal?.open?.({
        inst: btn.dataset.pensumInst || '',
        code: btn.dataset.pensumCode || '',
        dbhCode: btn.dataset.pensumDbhCode || '',
        name: btn.dataset.pensumName || '',
        school: btn.dataset.pensumSchool || '',
        termHint: btn.dataset.pensumTerm || '',
      });
    });
  }

  function ensureHomeDbhReady() {
    if (dbhHomeIndexStarted) return;
    if (!window.StudyMajorTracks?.ensureDbhIndex) return;
    dbhHomeIndexStarted = true;
    window.StudyMajorTracks.ensureDbhIndex()
      .then((ok) => {
        if (!ok) return;
        if (currentView === 'home') {
          renderHome();
          const commDir = document.getElementById('community-course-directory');
          if (commDir && !commDir.hidden && communityCacheLoaded) {
            renderCourseDirectory(commDir, { fromFilter: true });
          }
        }
      })
      .catch(() => {});
  }

  let communityCacheSeq = 0;

  function fetchCommunityDirectoryData(force = false) {
    if (!force && communityCacheLoaded) {
      return Promise.resolve({
        items: cachedCommunityCourses,
        commSheets: cachedCommunitySheets,
        approvedSets: cachedApprovedSets,
      });
    }
    if (communityCachePromise && !force) return communityCachePromise;
    const comm = window.StudyCommunity;
    if (!comm?.approvedCourses) {
      return Promise.resolve({ items: [], commSheets: [], approvedSets: [] });
    }
    const seq = ++communityCacheSeq;
    let primaryOk = false;
    const p = Promise.all([
      comm.approvedCourses().then((arr) => { primaryOk = true; return arr; }).catch(() => []),
      comm.listReferenceSheets?.().catch(() => []) || Promise.resolve([]),
      comm.listApprovedContributions?.().catch(() => []) || Promise.resolve([]),
    ])
      .then(([items, commSheets, approvedSets]) => {
        if (seq !== communityCacheSeq) {
          return {
            items: cachedCommunityCourses,
            commSheets: cachedCommunitySheets,
            approvedSets: cachedApprovedSets,
          };
        }
        if (primaryOk) {
          cachedCommunityCourses = Array.isArray(items) ? items : [];
          communityCacheLoaded = true;
        }
        if (Array.isArray(commSheets) && commSheets.length) cachedCommunitySheets = commSheets;
        else if (primaryOk && Array.isArray(commSheets)) cachedCommunitySheets = commSheets;
        if (Array.isArray(approvedSets) && approvedSets.length) cachedApprovedSets = approvedSets;
        else if (primaryOk && Array.isArray(approvedSets)) cachedApprovedSets = approvedSets;
        if (communityCachePromise === p) communityCachePromise = null;
        if (currentView === 'home') {
          renderSyncedCoursesSection();
          renderMajorRoadmap();
        }
        return {
          items: cachedCommunityCourses,
          commSheets: cachedCommunitySheets,
          approvedSets: cachedApprovedSets,
        };
      })
      .catch(() => {
        if (communityCachePromise === p) communityCachePromise = null;
        return {
          items: cachedCommunityCourses,
          commSheets: cachedCommunitySheets,
          approvedSets: cachedApprovedSets,
        };
      });
    communityCachePromise = p;
    return p;
  }

  const MAJOR_CLEARED_KEY = 'study-os-major-cleared-v1';

  function getUserSchoolConfig() {
    const comm = window.StudyCommunity;
    const prof = comm?.getCurrentProfile?.() || null;
    const local = comm?.readLocalSchool?.() || { school: '', canvasOrigin: '' };
    const localMajor = (comm?.readLocalMajor?.() || '').trim();
    const wsSnap = loadWebState().canvasSnapshot || null;
    const snap = isStaticWeb ? wsSnap : null;
    let clearedAt = '';
    try { clearedAt = localStorage.getItem(MAJOR_CLEARED_KEY) || ''; } catch {}
    const snapSyncedAt = String(wsSnap?.syncedAt || '');
    const userClearedForSnap = Boolean(clearedAt && (!snapSyncedAt || clearedAt === snapSyncedAt));
    const rawName = (prof?.school || '').trim() || (local.school || '').trim() || (userClearedForSnap ? '' : (snap?.school || '').trim());
    const rawOrigin = (prof?.canvasOrigin || '').trim() || (local.canvasOrigin || '').trim()
      || (userClearedForSnap ? '' : (snap?.canvasOrigin || snap?.courses?.[0]?.url || '').trim());
    const detectedMajor = String(
      wsSnap?.detectedMajor
      || window.StudyMajorTracks?.detectMajorFromCourses?.(wsSnap?.courses || [])
      || ''
    ).trim();
    const profMajor = (prof?.major || '').trim();
    const major = profMajor || localMajor || (userClearedForSnap ? '' : detectedMajor) || '';
    if (!profMajor && !localMajor && !userClearedForSnap && detectedMajor) {
      comm?.saveLocalMajor?.(detectedMajor);
    }
    const base = comm?.schoolConfigFor
      ? comm.schoolConfigFor(rawName, rawOrigin)
      : {
          name: rawName,
          short: rawName === 'BI Oslo' ? 'BI' : rawName,
          canvasOrigin: rawOrigin,
          ...defaultTimetableForSchool(rawName, rawOrigin),
        };
    return { ...base, major, detectedMajor };
  }

  function renderHeroMajorPillHtml(schoolCfg) {
    const sch = isPublicProfileVal(schoolCfg?.name) ? schoolCfg.name : '';
    const rawMaj = isPublicProfileVal(schoolCfg?.major) ? schoolCfg.major : '';
    const maj = rawMaj ? (window.StudyCommunity?.formatMajorDisplay?.(rawMaj) || rawMaj) : '';
    let label = tr('Select school & major', 'Velg universitet og studieretning');
    if (sch && maj) label = `${sch} · ${maj}`;
    else if (sch) label = `${sch} · ${tr('Set major', 'Velg studieretning')}`;
    else if (maj) label = maj;
    const isSet = Boolean(sch && maj);
    return `<button type="button" class="hero-major-pill${isSet ? ' is-set' : ''}" id="hero-major-pill" data-no-i18n title="${esc(tr('Choose your university and study program to personalize courses, grades & roadmap', 'Velg universitet og studieretning for å tilpasse emner, karakterstatistikk og studieplan'))}">
      <span class="hero-major-pill-dot" aria-hidden="true"></span>
      <span class="hero-major-pill-text">${esc(label)}</span>
      <span class="hero-major-pill-caret" aria-hidden="true">▾</span>
    </button>`;
  }

  function openMajorPickerDialog() {
    let dlg = document.getElementById('major-picker-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'major-picker-dialog';
      dlg.className = 'member-dialog major-picker-dialog';
      dlg.addEventListener('click', (ev) => {
        if (ev.target === dlg) dlg.close();
      });
      document.body.appendChild(dlg);
    }

    const comm = window.StudyCommunity;
    const cfg = getUserSchoolConfig();
    const curSchool = isPublicProfileVal(cfg.name) ? cfg.name : '';
    const curMajor = isPublicProfileVal(cfg.major) ? cfg.major : '';
    const schools = Array.isArray(comm?.SCHOOL_CATALOG) ? comm.SCHOOL_CATALOG : [];
    const baseMajors = Array.isArray(comm?.MAJOR_CATALOG) ? comm.MAJOR_CATALOG : [];
    const allTracks = Array.isArray(window.StudyMajorTracks?.MAJOR_TRACKS)
      ? window.StudyMajorTracks.MAJOR_TRACKS
      : [];

    const majorList = [...baseMajors];
    const majorLowerSet = new Set(majorList.map((m) => m.toLowerCase()));
    for (const tr of allTracks) {
      const m = String(tr?.major || '').trim();
      if (m && !majorLowerSet.has(m.toLowerCase())) {
        majorLowerSet.add(m.toLowerCase());
        majorList.push(m);
      }
    }
    if (curMajor && !majorLowerSet.has(curMajor.toLowerCase())) {
      majorList.unshift(curMajor);
    }

    const schoolNames = schools.map((s) => s.name);
    const hasCustomCurSchool = Boolean(curSchool && !schoolNames.some((n) => n.toLowerCase() === curSchool.toLowerCase()));

    dlg.innerHTML = `
      <form id="major-picker-form" class="major-picker-form">
        <div class="major-picker-head">
          <div>
            <h3>School &amp; Study Program</h3>
            <p class="muted">Tailor your Home courses, HK-dir grade stats, and upcoming semester roadmap.</p>
          </div>
          <button type="button" class="mini-tool-btn" id="mp-close-x" aria-label="Close">×</button>
        </div>
        <div class="major-picker-body">
          <label class="field-label" for="mp-school">
            <span>University / School</span>
            <select id="mp-school" name="school">
              <option value="">— Select university —</option>
              ${hasCustomCurSchool ? `<option value="${esc(curSchool)}" selected>${esc(curSchool)}</option>` : ''}
              ${schools.map((s) => `<option value="${esc(s.name)}" ${curSchool.toLowerCase() === s.name.toLowerCase() ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
            </select>
          </label>
          <div class="major-quick-wrap" id="mp-quick-wrap">
            <div class="major-quick-label">Quick tracks</div>
            <div class="major-quick-chips" id="mp-track-chips" role="group" aria-label="Quick study program tracks"></div>
          </div>
          <label class="field-label" for="mp-major">
            <span>Major / Study Program</span>
            <select id="mp-major" name="major">
              <option value="">— Select major —</option>
              ${majorList.map((m) => `<option value="${esc(m)}" ${curMajor.toLowerCase() === m.toLowerCase() ? 'selected' : ''}>${esc(comm?.formatMajorDisplay?.(m) || m)}</option>`).join('')}
            </select>
          </label>
          ${cfg.detectedMajor ? `<p class="muted major-detected-hint">${esc(tr('Detected from your Canvas courses:', 'Oppdaget fra dine Canvas-emner:'))} <b>${esc(comm?.formatMajorDisplay?.(cfg.detectedMajor) || cfg.detectedMajor)}</b></p>` : ''}
        </div>
        <div class="major-picker-foot">
          <button type="button" class="ghost-btn" id="mp-clear-btn">Reset</button>
          <div class="row-actions" style="gap:8px">
            <button type="button" class="ghost-btn" id="mp-cancel-btn">Cancel</button>
            <button type="submit" class="primary-btn" id="mp-save-btn">Save &amp; Apply</button>
          </div>
        </div>
      </form>
    `;

    const form = dlg.querySelector('#major-picker-form');
    const schoolSel = dlg.querySelector('#mp-school');
    const majorSel = dlg.querySelector('#mp-major');
    const chipsBox = dlg.querySelector('#mp-track-chips');
    const quickWrap = dlg.querySelector('#mp-quick-wrap');

    comm?.bindTypeaheadSelect?.(schoolSel);
    comm?.bindTypeaheadSelect?.(majorSel);

    const FALLBACK_BI_CHIPS = [
      { school: 'BI Oslo', major: 'Data Science for Business', label: 'Data Science for Business' },
      { school: 'BI Oslo', major: 'BBA (Business Administration)', label: 'BBA (Business Administration)' },
      { school: 'BI Oslo', major: 'Økonomi og administrasjon (ØkAd)', label: 'Økonomi og administrasjon (ØkAd)' },
    ];

    const renderQuickChips = () => {
      const selSchool = (schoolSel.value || '').trim();
      const selMajor = (majorSel.value || '').trim().toLowerCase();
      const selInst = selSchool ? (window.StudyMajorTracks?.resolveInstCode?.(selSchool) || '') : '';
      const matchesSelectedSchool = (tr) => {
        if (!selSchool) return false;
        const sLow = selSchool.toLowerCase();
        const ts = String(tr.school || '').toLowerCase();
        return ts === sLow || (selInst && tr.inst === selInst);
      };

      let primaryTracks = [];
      let otherTracks = [];
      if (allTracks.length) {
        if (selSchool) {
          for (const tr of allTracks) {
            if (matchesSelectedSchool(tr)) primaryTracks.push(tr);
            else otherTracks.push(tr);
          }
        } else {
          primaryTracks = allTracks.slice();
        }
      } else if (!selSchool || selSchool.toLowerCase() === 'bi oslo') {
        primaryTracks = FALLBACK_BI_CHIPS;
      }

      const orderedTracks = [...primaryTracks, ...otherTracks];
      if (!orderedTracks.length) {
        quickWrap.hidden = true;
        chipsBox.innerHTML = '';
        return;
      }
      quickWrap.hidden = false;

      const renderChip = (tr, withSchoolPrefix) => {
        const chipMajor = tr.major || tr.label || '';
        const chipSchool = tr.school || selSchool || '';
        const chipLabel = withSchoolPrefix
          ? `${chipSchool} · ${tr.label || chipMajor}`
          : (tr.label || chipMajor);
        const active = chipMajor.toLowerCase() === selMajor
          && (!selSchool || chipSchool.toLowerCase() === selSchool.toLowerCase());
        return `<button type="button" class="major-quick-chip${active ? ' active' : ''}" data-mp-chip-school="${esc(chipSchool)}" data-mp-chip-major="${esc(chipMajor)}" aria-pressed="${active ? 'true' : 'false'}">${esc(chipLabel)}</button>`;
      };

      if (selSchool && primaryTracks.length && otherTracks.length) {
        chipsBox.innerHTML = primaryTracks.map((tr) => renderChip(tr, false)).join('')
          + `<div class="major-quick-label" style="flex-basis:100%;margin-top:6px">Other curated tracks</div>`
          + otherTracks.map((tr) => renderChip(tr, true)).join('');
      } else {
        const showPrefix = !selSchool || !primaryTracks.length;
        chipsBox.innerHTML = orderedTracks.map((tr) => renderChip(tr, showPrefix)).join('');
      }

      chipsBox.querySelectorAll('[data-mp-chip-major]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const targetSchool = btn.dataset.mpChipSchool || '';
          const targetMajor = btn.dataset.mpChipMajor || '';
          if (targetSchool) {
            const opt = [...schoolSel.options].find((o) => o.value.toLowerCase() === targetSchool.toLowerCase());
            if (opt) schoolSel.value = opt.value;
          }
          if (targetMajor) {
            let opt = [...majorSel.options].find((o) => o.value.toLowerCase() === targetMajor.toLowerCase());
            if (!opt) {
              opt = document.createElement('option');
              opt.value = targetMajor;
              opt.textContent = targetMajor;
              majorSel.appendChild(opt);
            }
            majorSel.value = opt.value;
          }
          renderQuickChips();
        });
      });
    };

    schoolSel.addEventListener('change', renderQuickChips);
    majorSel.addEventListener('change', renderQuickChips);
    renderQuickChips();

    const applyChoice = async (nextSchool, nextMajor) => {
      const saveBtn = dlg.querySelector('#mp-save-btn');
      if (saveBtn) saveBtn.disabled = true;
      try {
        const matchedPreset = schools.find((s) => s.name.toLowerCase() === nextSchool.toLowerCase());
        const nextOrigin = matchedPreset
          ? matchedPreset.canvasOrigin
          : (nextSchool && nextSchool.toLowerCase() === curSchool.toLowerCase() ? (cfg.canvasOrigin || '') : '');
        showAllMajorBanks = false;
        showNonBiDemoBanks = false;
        try {
          if (!nextSchool && !nextMajor) {
            const snapAt = String(loadWebState().canvasSnapshot?.syncedAt || 'manual');
            localStorage.setItem(MAJOR_CLEARED_KEY, snapAt);
          } else {
            localStorage.removeItem(MAJOR_CLEARED_KEY);
          }
        } catch {}
        if (comm?.updateProfileSchool) {
          await comm.updateProfileSchool(nextSchool, nextOrigin, nextMajor);
        } else {
          comm?.saveLocalSchool?.(nextSchool, nextOrigin);
          comm?.saveLocalMajor?.(nextMajor);
          onSchoolChanged();
        }
        dlg.close();
        const summary = [nextSchool, nextMajor].filter(Boolean).join(' · ');
        toast(summary ? `Updated: ${summary}` : 'School & major reset');
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    };

    dlg.querySelector('#mp-close-x')?.addEventListener('click', () => dlg.close());
    dlg.querySelector('#mp-cancel-btn')?.addEventListener('click', () => dlg.close());
    dlg.querySelector('#mp-clear-btn')?.addEventListener('click', () => applyChoice('', ''));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      applyChoice((schoolSel.value || '').trim(), (majorSel.value || '').trim());
    });

    if (!dlg.open) dlg.showModal();
  }

  function getSyncedSchoolInfo() {
    if (!isStaticWeb) return { origin: 'https://canvas.bi.no', school: 'BI Oslo', shortSchool: 'BI' };
    const snap = loadWebState().canvasSnapshot;
    const rawOrigin = snap?.canvasOrigin || snap?.courses?.[0]?.url || '';
    if (rawOrigin) {
      const origin = safeCanvasOrigin(rawOrigin);
      const school = (typeof snap?.school === 'string' && snap.school.trim())
        ? snap.school.trim().slice(0, 32)
        : schoolLabelForCanvasOrigin(origin);
      const shortSchool = school === 'BI Oslo' ? 'BI' : school;
      return { origin, school, shortSchool };
    }
    const cfg = getUserSchoolConfig();
    return {
      origin: cfg.canvasOrigin ? safeCanvasOrigin(cfg.canvasOrigin) : '',
      school: cfg.name || '',
      shortSchool: cfg.short || '',
    };
  }

  function onSchoolChanged() {
    if (currentView === 'home') renderHome();
    else if (currentView === 'schedule') renderScheduleStudio();
  }

  function matchRelatedPracticeCourse(syncedCourse) {
    if (!syncedCourse || !Array.isArray(boot.catalog) || !boot.catalog.length) return null;
    const hay = [
      syncedCourse.code || '',
      syncedCourse.name || '',
      ...(Array.isArray(syncedCourse.topics) ? syncedCourse.topics.slice(0, 12) : []),
    ].join(' ').toLowerCase();
    const rules = [
      {
        courseId: 'acct-2527',
        re: /(?:^|[\s,./-])(bed[- ]?\d|be[- ]?\d|bøa|regnskap|finansregnskap|driftsregnskap|bedriftsøk|finans|investering|økonomistyring|kostnad|revisjon|skatt|accounting|finance|financial|corporate finance|auditing|fie\d|exc[- ]?3430)/i,
      },
      {
        courseId: 'econ-2522',
        re: /(?:^|[\s,./-])(se[- ]?\d|søk[- ]?\d|samfunnsøk|mikroøk|makroøk|mikro|makro|næringsøk|sam[- ]?[12]\b|econ\d*|economics|microeconomics|macroeconomics|exc[- ]?3420)/i,
      },
      {
        courseId: 'math-2588',
        re: /(?:^|[\s,./-])(ma[- ]?\d|mat[- ]?\d|me[- ]?\d|sta[- ]?\d|met[- ]?\d|matematikk|matte|kalkulus|statistikk|kvantitativ|økonometri|metode|mathematics|calculus|linear algebra|statistics|econometrics|eba[- ]?1181)/i,
      },
      {
        courseId: 'ob-2537',
        re: /(?:^|[\s,./-])(org[- ]?\d|led[- ]?\d|mf[- ]?\d|sol[- ]?\d|organisasjon|ledelse|strategi|markedsføring|etikk|personal|organizational|organisation|leadership|management|strategy|marketing|exc[- ]?3460)/i,
      },
      {
        courseId: 'prog-3021',
        re: /(?:^|[\s,./-])(inf[- ]?\d|tdt[- ]?\d|in[- ]?1\d|dat[- ]?\d|is[- ]?\d|ikt[- ]?\d|programmering|python|informatikk|algoritm|database|sql|programming|data science|visualisation|visualization|eba[- ]?3400)/i,
      },
    ];
    for (const rule of rules) {
      if (rule.re.test(hay)) {
        const found = boot.catalog.find((c) => c.courseId === rule.courseId);
        if (found) return found;
      }
    }
    return null;
  }

  function getBiSyncStatus() {
    if (!isStaticWeb) return { hasEverSynced: true, lastSyncMs: Date.now(), daysSinceSync: 0, isStale: false };
    const ws = loadWebState();
    const candidates = [
      ws.canvasSnapshot?.syncedAt ? Date.parse(ws.canvasSnapshot.syncedAt) : 0,
      ws.canvasSnapshot?.capturedAt ? Date.parse(ws.canvasSnapshot.capturedAt) : 0,
      ws.customSchedule?.syncedAt ? Date.parse(ws.customSchedule.syncedAt) : 0,
    ];
    try {
      const saved = Number(localStorage.getItem('study-os-bi-last-sync') || 0);
      if (Number.isFinite(saved) && saved > 0) candidates.push(saved);
    } catch {}
    const lastSyncMs = Math.max(0, ...candidates.filter((n) => Number.isFinite(n) && n > 0));
    const hasData = Boolean(
      ws.canvasSnapshot?.courses?.length ||
      (ws.customSchedule?.enabled && ws.customSchedule?.blocks?.length) ||
      lastSyncMs > 0
    );
    const daysSinceSync = lastSyncMs > 0 ? Math.floor((Date.now() - lastSyncMs) / 86_400_000) : null;
    const isStale = Boolean(hasData && daysSinceSync !== null && daysSinceSync >= BI_SYNC_STALE_DAYS);
    return { hasEverSynced: hasData, lastSyncMs, daysSinceSync, isStale };
  }

  function markBiSyncedNow() {
    try { localStorage.setItem('study-os-bi-last-sync', String(Date.now())); } catch {}
    try { localStorage.removeItem('study-os-bi-banner-snooze'); } catch {}
  }

  function formatCanvasTimeShort(isoStr, { future = false } = {}) {
    const ms = Date.parse(isoStr || '');
    if (!Number.isFinite(ms)) return '';
    const diffMs = future ? (ms - Date.now()) : (Date.now() - ms);
    const absMin = Math.round(Math.abs(diffMs) / 60_000);
    const datePart = new Date(ms).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' });
    if (future) {
      if (diffMs <= 0) return tr(`Unlocked ${datePart}`, `Åpnet ${datePart}`);
      if (absMin < 60) return tr(`Unlocks in ${Math.max(1, absMin)}m`, `Åpner om ${Math.max(1, absMin)}m`);
      const hrs = Math.floor(absMin / 60);
      if (hrs < 48) return tr(`Unlocks in ${hrs}h · ${datePart}`, `Åpner om ${hrs}t · ${datePart}`);
      const days = Math.floor(hrs / 24);
      return tr(`Unlocks in ${days}d · ${datePart}`, `Åpner om ${days}d · ${datePart}`);
    }
    if (absMin < 2) return tr('Just now', 'Akkurat nå');
    if (absMin < 60) return tr(`${absMin}m ago`, `for ${absMin}m siden`);
    const hrs = Math.floor(absMin / 60);
    if (hrs < 36) return tr(`${hrs}h ago · ${datePart}`, `for ${hrs}t siden · ${datePart}`);
    const days = Math.floor(hrs / 24);
    if (days <= 14) return tr(`${days}d ago · ${datePart}`, `for ${days}d siden · ${datePart}`);
    return datePart;
  }

  function getCanvasSyncHighlights(snap) {
    if (!snap || !Array.isArray(snap.courses)) {
      return { newItems: [], recentItems: [], lockedItems: [], unreadNewCount: 0, lastSyncedAt: null };
    }
    const diff = snap.lastSyncDiff && typeof snap.lastSyncDiff === 'object' ? snap.lastSyncDiff : null;
    const newItems = Array.isArray(diff?.items) ? diff.items : [];
    const seenSyncedAt = (() => { try { return localStorage.getItem('study-os-sync-diff-seen') || ''; } catch { return ''; } })();
    const unreadNewCount = (diff?.syncedAt && diff.syncedAt !== seenSyncedAt && newItems.length) ? newItems.length : 0;

    const recentItems = [];
    const lockedItems = [];
    for (const c of snap.courses) {
      const code = c.code || String(c.name || 'Course').slice(0, 22);
      for (const f of (c.recentFeed || [])) {
        recentItems.push({ ...f, courseCode: code });
      }
      for (const a of (c.assignments || [])) {
        if (a.createdAt || a.updatedAt) {
          recentItems.push({
            kind: 'assignment',
            courseCode: code,
            title: a.name,
            publishedAt: a.createdAt || a.updatedAt,
            updatedAt: a.updatedAt || a.createdAt,
            dueAt: a.dueAt || null,
            url: a.url,
          });
        }
      }
      for (const l of (c.lockedItems || [])) {
        lockedItems.push({ ...l, courseCode: code });
      }
    }
    recentItems.sort((a, b) => (Date.parse(b.updatedAt || b.publishedAt || '') || 0) - (Date.parse(a.updatedAt || a.publishedAt || '') || 0));
    lockedItems.sort((a, b) => {
      const ta = Date.parse(a.unlockAt || '') || Infinity;
      const tb = Date.parse(b.unlockAt || '') || Infinity;
      return ta - tb;
    });
    return {
      newItems: newItems.slice(0, 12),
      recentItems: recentItems.slice(0, 8),
      lockedItems: lockedItems.slice(0, 12),
      unreadNewCount,
      lastSyncedAt: snap.syncedAt || snap.capturedAt || null,
    };
  }

  function markCanvasDiffSeen(syncedAt) {
    if (!syncedAt) return;
    try { localStorage.setItem('study-os-sync-diff-seen', String(syncedAt)); } catch {}
  }

  function biSyncHeroButtonHtml() {
    const st = getBiSyncStatus();
    const info = getSyncedSchoolInfo();
    const label = info.shortSchool || 'Canvas';
    if (!st.hasEverSynced) {
      return '<button type="button" class="ghost-btn bi-sync-cta-clean" id="btn-web-bi-sync"><span class="bi-sync-pulse" aria-hidden="true"></span>Sync Canvas</button>';
    }
    const ws = loadWebState();
    const hi = getCanvasSyncHighlights(ws.canvasSnapshot);
    if (hi.unreadNewCount > 0) {
      return `<button type="button" class="ghost-btn bi-sync-cta-fresh" id="btn-web-bi-sync"><span class="bi-sync-fresh-dot" aria-hidden="true"></span>${esc(label)} · ${hi.unreadNewCount} new</button>`;
    }
    if (st.isStale) {
      return `<button type="button" class="ghost-btn bi-sync-cta-stale" id="btn-web-bi-sync"><span class="bi-sync-stale-dot" aria-hidden="true"></span>Sync ${esc(label)} · ${st.daysSinceSync}d ago</button>`;
    }
    return `<button type="button" class="ghost-btn" id="btn-web-bi-sync">${esc(label)} Synced ${uiIco('check', { size: 12 })}</button>`;
  }

  function maybePromptFirstLoginBiSync() {
    if (!isStaticWeb || !window.StudyCommunity?.isSignedIn?.()) return;
    const st = getBiSyncStatus();
    if (st.hasEverSynced) return;
    try {
      if (localStorage.getItem('study-os-bi-sync-prompted') === '1') return;
      localStorage.setItem('study-os-bi-sync-prompted', '1');
    } catch {
      return;
    }
    setTimeout(() => {
      if (!document.querySelector('dialog[open]')) {
        openBiSyncHub({ firstLogin: true });
      }
    }, 550);
  }

  function biSyncWalkthroughHtml({ quickConnect = false } = {}) {
    return `
      <div class="bi-demo-card" id="bi-demo-card">
        <div class="row-between" style="margin-bottom:8px;gap:8px">
          <div style="display:flex;align-items:center;gap:7px">
            <span class="badge live">10s Walkthrough</span>
            <strong style="font-size:13px">How 1-Click &amp; Auto-Sync works</strong>
          </div>
          <button type="button" class="ghost-btn" id="bi-demo-toggle" style="padding:3px 10px;font-size:11.5px">Pause</button>
        </div>
        <div class="bi-demo-viewport" aria-label="Animated walkthrough of pairing Study-OS Sync and syncing Canvas LMS, TimeEdit or TP, and Ed Discussion">
          <div class="bi-demo-camera">
            <div class="bi-demo-browser">
              <div class="bi-demo-chrome">
                <span class="bi-demo-dots"><i></i><i></i><i></i></span>
                <div class="bi-demo-tab active">studyos.no</div>
                <div class="bi-demo-tab"><span class="live-dot" aria-hidden="true"></span> your Canvas</div>
                <div class="bi-demo-tab"><span class="live-dot" aria-hidden="true"></span> TimeEdit / TP</div>
                <div class="bi-demo-tab"><span class="live-dot" aria-hidden="true"></span> eu.edstem.org</div>
              </div>
              <div class="bi-demo-canvas">
                <div class="bi-demo-left">
                  <div class="bi-demo-eyebrow">Study-OS · Sync</div>
                  <div class="bi-demo-h">Connect Study-OS Sync</div>
                  <div class="bi-demo-code-btn">${quickConnect ? 'Connect extension' : 'Generate 6-char code'}</div>
                  <div class="bi-demo-code-pill">${quickConnect ? `Connected ${uiIco('check', { size: 11 })}` : 'K7M-9P2'}</div>
                </div>
                <div class="bi-demo-popup">
                  <div class="bi-demo-phead">
                    <img class="bi-demo-picon" src="./pwa/icon-48-v2.png" width="16" height="16" alt="">
                    <b>Study-OS Sync</b>
                    <span class="bi-demo-ppill">3 tabs ready</span>
                  </div>
                  <div class="bi-demo-pchips">
                    <span>Canvas LMS<i><span class="live-dot" aria-hidden="true"></span> Ready</i></span>
                    <span>Timetable<i><span class="live-dot" aria-hidden="true"></span> Ready</i></span>
                    <span>Ed<i><span class="live-dot" aria-hidden="true"></span> Ready</i></span>
                  </div>
                  <div class="bi-demo-pbtn">Sync all 3 open tabs</div>
                  <div class="bi-demo-presults">
                    <div class="bi-demo-res r1">${uiIco('check', { size: 11 })} Canvas: 5 courses, 18 deadlines</div>
                    <div class="bi-demo-res r2">${uiIco('check', { size: 11 })} TimeEdit: 42 classes synced</div>
                    <div class="bi-demo-res r3">${uiIco('check', { size: 11 })} Ed: 2 courses · Auto-sync ON</div>
                  </div>
                </div>
              </div>
            </div>
            <div class="bi-demo-cursor" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="#ffffff" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round">
                <path d="M5 3l14 9-6.5 1.4L9 20z"></path>
              </svg>
              <span class="bi-demo-ripple"></span>
            </div>
          </div>
          <div class="bi-demo-caption">
            <span class="bi-demo-cap c1">1. Click <b>${quickConnect ? 'Connect extension' : 'Generate 6-char code'}</b> on studyos.no</span>
            <span class="bi-demo-cap c2">2. ${quickConnect ? 'Open your school tabs and click <b>Sync</b>' : 'Paste once in <b>Study-OS Sync</b> &amp; click Sync'}</span>
            <span class="bi-demo-cap c3">3. <b>Canvas, TimeEdit &amp; Ed</b> stay synced automatically</span>
          </div>
          <div class="bi-demo-progress"><i></i></div>
        </div>
      </div>
    `;
  }

  function workspaceTourHtml() {
    return `
      <div class="bi-demo-card" id="ws-demo-card">
        <div class="row-between" style="margin-bottom:8px;gap:8px">
          <div style="display:flex;align-items:center;gap:7px">
            <span class="badge live">12s Walkthrough</span>
            <strong style="font-size:13px">3-Pane Study Workspace, Notes &amp; AI Tutor</strong>
          </div>
          <button type="button" class="ghost-btn" id="ws-demo-toggle" style="padding:3px 10px;font-size:11.5px">Pause</button>
        </div>
        <div class="ws-demo-viewport" aria-label="Animated walkthrough of Study-OS 3-Pane Workspace, context-matched notes, and solution review">
          <div class="ws-demo-camera">
            <div class="bi-demo-browser">
              <div class="bi-demo-chrome">
                <span class="bi-demo-dots"><i></i><i></i><i></i></span>
                <div class="bi-demo-tab active" style="display:inline-flex;align-items:center;gap:4px">
                  <img class="bi-demo-picon" src="./pwa/icon-48-v2.png" width="12" height="12" alt="" style="width:12px;height:12px">
                  studyos.no · 3-Pane Runner
                </div>
                <div class="bi-demo-tab">Adamlite Par 18:00</div>
                <div class="bi-demo-tab">FSRS-5</div>
              </div>
              <div class="ws-demo-grid">
                <div class="ws-demo-pane p-notes">
                  <span class="ws-demo-ptag">Needed Notes</span>
                  <div style="font-weight:700;color:#e2e8f0">Ch. 2 · Equilibrium &amp; Tax</div>
                  <div class="ws-demo-formula">P* = MC(Q*) · slope = -P_F/P_E</div>
                  <div style="color:#94a3b8;margin-top:4px">Auto-matched KaTeX notes &amp; inline PDFs</div>
                </div>
                <div class="ws-demo-pane">
                  <span class="ws-demo-ptag">EXC 3420 · Task</span>
                  <div style="font-weight:700;color:#f8fafc">Aluminium Market &amp; Tariff (a–e)</div>
                  <div style="color:#cbd5e1;margin-top:4px">Competitive market at P = $80; a 25% input tariff raises MC by 15%.</div>
                </div>
                <div class="ws-demo-pane p-ans">
                  <span class="ws-demo-ptag">Answer &amp; AI</span>
                  <div class="ws-demo-field"><span>Post-tariff MC: 92</span><i>${uiIco('check', { size: 11 })}</i></div>
                  <div class="ws-demo-field"><span>Hint 1/2 · Adamlite AI</span><i>${uiIco('check', { size: 11 })}</i></div>
                  <div class="ws-demo-checkbtn">Reveal Solution</div>
                  <div class="ws-demo-passed">${uiIco('check', { size: 11 })} Mastered · Beat-AI Pace</div>
                </div>
              </div>
            </div>
            <div class="ws-demo-cursor" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="#ffffff" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round">
                <path d="M5 3l14 9-6.5 1.4L9 20z"></path>
              </svg>
              <span class="ws-demo-ripple"></span>
            </div>
          </div>
          <div class="bi-demo-caption">
            <span class="bi-demo-cap ws-demo-cap1">1. Context-matched <b>KaTeX Notes &amp; PDFs</b> open beside the task</span>
            <span class="bi-demo-cap ws-demo-cap2">2. Draft answers, pull <b>Hints / Adamlite AI</b> &amp; reveal official solutions</span>
            <span class="bi-demo-cap ws-demo-cap3">3. Track <b>FSRS-5 mastery</b>, adaptive schedule &amp; Canvas sync</span>
          </div>
          <div class="bi-demo-progress"><i class="ws-demo-bar"></i></div>
        </div>
      </div>
    `;
  }

  function openWorkspaceTour() {
    let dlg = document.getElementById('ws-tour-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'ws-tour-dialog';
      dlg.className = 'member-dialog playbook-sheet';
      dlg.tabIndex = -1;
      dlg.setAttribute('aria-labelledby', 'ws-tour-title');
      document.body.appendChild(dlg);
      dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    }
    dlg.innerHTML = `
      <div class="playbook-card-inner" style="max-width:680px">
        <div class="playbook-head">
          <div>
            <span class="eyebrow">Study-OS · Interactive Product Tour</span>
            <h2 id="ws-tour-title" style="margin:2px 0 4px">How the 3-Pane Workspace works</h2>
            <p class="muted" style="margin:0;font-size:13px">Context-matched KaTeX notes, inline PDFs, Adamlite AI tutor, adaptive scheduling, and 1-click Canvas sync.</p>
          </div>
          <button type="button" class="ios-done-btn" id="ws-tour-done">Done</button>
        </div>
        <div class="playbook-body">
          ${workspaceTourHtml()}
          <div class="row-actions" style="justify-content:flex-end;margin-top:4px">
            <button type="button" class="ghost-btn" id="ws-tour-sync">Set up Canvas Sync</button>
            <button type="button" class="primary-btn" id="ws-tour-exams">Browse Course Notes →</button>
          </div>
        </div>
      </div>
    `;
    dlg.querySelector('#ws-tour-done').onclick = () => dlg.close();
    dlg.querySelector('#ws-tour-sync').onclick = () => { dlg.close(); openBiSyncHub({ showDemo: true }); };
    dlg.querySelector('#ws-tour-exams').onclick = () => { dlg.close(); navigate('references'); };
    const toggleBtn = dlg.querySelector('#ws-demo-toggle');
    const vp = dlg.querySelector('.ws-demo-viewport');
    if (toggleBtn && vp) {
      toggleBtn.onclick = () => {
        const paused = vp.classList.toggle('is-paused');
        toggleBtn.textContent = paused ? 'Play' : 'Pause';
      };
    }
    if (!dlg.open) dlg.showModal();
  }

  function renderResumeBannerHtml(paused, resumeBtnId, discardBtnId) {
    if (!paused) return '';
    const isExam = paused.mode === 'exam';
    const title = paused.examTitle || paused.courseMeta?.title || 'Study Run';
    const coursePrefix = paused.examTitle && paused.courseMeta?.shortTitle
      ? `${paused.courseMeta.shortTitle} · `
      : '';
    const remSec = window.StudyRunner?.getRemainingExamSec?.();
    const posTxt = `Question ${(paused.index || 0) + 1} of ${paused.questionIds.length}`;
    const timeTxt = isExam && remSec != null ? ` · ${clockSec(remSec)} left` : isExam && paused.paperSubmitted ? ' · Submitted (grading)' : '';
    const badgeTxt = isExam ? (paused.examStyle === 'blind' ? 'Exam Paused' : 'Guided Exam') : 'Run Paused';
    const ctaTxt = isExam ? 'Resume Exam →' : 'Resume Run →';
    return `
      <div class="resume-card-copy">
        <div class="resume-card-top">
          <span class="badge ${isExam ? 'gold' : 'live'}">${badgeTxt}</span>
          <strong>${esc(coursePrefix + title)}</strong>
        </div>
        <span class="resume-card-meta">${esc(posTxt + timeTxt)}</span>
      </div>
      <div class="resume-card-actions">
        <button type="button" class="primary-btn" id="${resumeBtnId}">${ctaTxt}</button>
        <button type="button" class="ghost-btn" id="${discardBtnId}" style="padding:7px 11px;font-size:12.5px">Close</button>
      </div>
    `;
  }

  function formatShortTrackHeading(track) {
    if (!track) return 'Courses';
    const raw = String(track.label || track.major || '').trim();
    if (/data\s*science/i.test(raw)) return 'Your Data Science Subjects';
    if (/\bbba\b/i.test(raw)) return 'Your BBA Subjects';
    if (/økad|økonomi og administrasjon/i.test(raw)) return 'Your ØkAd Subjects';
    if (raw.length <= 24) return `Your ${raw} Subjects`;
    return `Your ${raw.slice(0, 22).trim()}… Subjects`;
  }

  let majorRoadmapCollapsed = false;
  let roadmapPreviewTrackId = '';
  const HIDE_DONE_EXAMS_KEY = 'study-os-hide-done-exams-v1';
  let hideCompletedHomeCourses = (() => {
    try { return localStorage.getItem(HIDE_DONE_EXAMS_KEY) === '1'; } catch { return false; }
  })();
  let showArchivedSemesterHome = false;
  let roadmapMenuEl = null;
  let roadmapMenuOpenTimer = null;
  let roadmapMenuCloseTimer = null;
  let roadmapMenuTrigger = null;
  let roadmapMenuGlobalsBound = false;

  function closeRoadmapMajorMenu() {
    clearTimeout(roadmapMenuOpenTimer);
    clearTimeout(roadmapMenuCloseTimer);
    if (roadmapMenuTrigger) {
      roadmapMenuTrigger.setAttribute('aria-expanded', 'false');
      roadmapMenuTrigger.classList.remove('is-open');
    }
    roadmapMenuTrigger = null;
    if (!roadmapMenuEl) return;
    if (typeof roadmapMenuEl.hidePopover === 'function') {
      try {
        if (roadmapMenuEl.matches(':popover-open')) roadmapMenuEl.hidePopover();
      } catch {}
    }
    roadmapMenuEl.hidden = true;
  }

  function ensureRoadmapMajorMenu() {
    if (roadmapMenuEl && roadmapMenuEl.isConnected) return roadmapMenuEl;
    let el = document.getElementById('roadmap-major-menu');
    if (!el) {
      el = document.createElement('div');
      el.id = 'roadmap-major-menu';
      el.className = 'roadmap-major-menu';
      el.setAttribute('popover', 'manual');
      el.setAttribute('role', 'menu');
      el.hidden = true;
      document.body.appendChild(el);
    }
    if (!roadmapMenuGlobalsBound) {
      roadmapMenuGlobalsBound = true;
      el.addEventListener('pointerenter', () => clearTimeout(roadmapMenuCloseTimer));
      el.addEventListener('pointerleave', (ev) => {
        if (ev.pointerType === 'touch') return;
        if (roadmapMenuTrigger && roadmapMenuTrigger.contains(ev.relatedTarget)) return;
        clearTimeout(roadmapMenuCloseTimer);
        roadmapMenuCloseTimer = setTimeout(closeRoadmapMajorMenu, 170);
      });
      document.addEventListener('pointerdown', (ev) => {
        if (!roadmapMenuEl || roadmapMenuEl.hidden) return;
        if (roadmapMenuEl.contains(ev.target)) return;
        if (roadmapMenuTrigger && roadmapMenuTrigger.contains(ev.target)) return;
        closeRoadmapMajorMenu();
      });
      document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && roadmapMenuEl && !roadmapMenuEl.hidden) {
          const prev = roadmapMenuTrigger;
          closeRoadmapMajorMenu();
          prev?.focus?.();
        }
      });
      document.addEventListener('scroll', (ev) => {
        if (!roadmapMenuEl || roadmapMenuEl.hidden) return;
        if (ev.target && roadmapMenuEl.contains(ev.target)) return;
        closeRoadmapMajorMenu();
      }, true);
    }
    roadmapMenuEl = el;
    return el;
  }

  // ---------------------------------------------------------------------------
  // EXAM-DAY LOGISTICS STRIP (Private Room / Seat / Candidate # / Live Freshness)
  // Auto-surfaces ONLY within 14 days of an upcoming exam or when logistics exist.
  // ---------------------------------------------------------------------------
  const EXAM_LOGISTICS_KEY = 'study-os-exam-logistics-v1';
  const EXAM_LOGISTICS_WINDOW_DAYS = 14;
  const EXAM_LOGISTICS_PORTAL_HOST_RE = /^(?:(?:[a-z0-9-]+\.)?(?:bi|uio|ntnu|uib|uia|nhh|oslomet|uit|uis|nmbu|usn|hvl|kristiania|nord|inn|hiof|mf|vid|aho|nih|khio|fsweb|inspera)\.no|(?:[a-z0-9-]+\.)?wiseflow\.net|(?:[a-z0-9-]+\.)?instructure\.com)$/i;
  const EXAM_LOGISTICS_PLATFORMS = Object.assign(Object.create(null), {
    wiseflow: 'WISEflow',
    inspera: 'Inspera',
    studentweb: 'Studentweb',
    'bi portal': 'BI Portal',
    biportal: 'BI Portal',
    manual: 'Manual',
  });
  const INSPERA_URL_BY_SCHOOL = Object.assign(Object.create(null), {
    UiO: 'https://uio.inspera.no/',
    NTNU: 'https://ntnu.inspera.no/',
    UiB: 'https://uib.inspera.no/',
    NHH: 'https://nhh.inspera.no/',
    OsloMet: 'https://inspera.oslomet.no/',
    UiT: 'https://uit.inspera.no/',
    UiS: 'https://uis.inspera.no/',
    NMBU: 'https://nmbu.inspera.no/',
    USN: 'https://usn.inspera.no/',
    HVL: 'https://hvl.inspera.no/',
  });

  function ensureExamLogisticsStyles() {
    if (document.getElementById('exam-logistics-styles')) return;
    const style = document.createElement('style');
    style.id = 'exam-logistics-styles';
    style.textContent = `
      .exam-logistics-strip {
        margin: 0 0 18px;
        padding: 14px 16px;
        border-radius: var(--radius, 18px);
        background: var(--panel);
        border: 1px solid var(--line);
        box-shadow: var(--shadow);
      }
      .el-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        margin-bottom: 12px;
      }
      .el-head-left {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        min-width: 0;
      }
      .el-eyebrow {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 11.5px;
        font-weight: 750;
        letter-spacing: 0.055em;
        text-transform: uppercase;
        color: var(--accent);
      }
      .el-privacy-note {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 12px;
        color: var(--muted);
      }
      .el-add-btn {
        padding: 5px 11px;
        font-size: 12px;
        font-weight: 650;
      }
      .el-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
        gap: 10px;
      }
      .el-card {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px 14px;
        border-radius: 13px;
        background: var(--panel-alt);
        border: 1px solid var(--line);
        border-left: 3px solid var(--el-accent, var(--accent));
        min-width: 0;
      }
      .el-card-top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
      }
      .el-course-id {
        display: flex;
        align-items: center;
        gap: 7px;
        flex-wrap: wrap;
        min-width: 0;
      }
      .el-code-pill {
        display: inline-flex;
        align-items: center;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 750;
        letter-spacing: 0.02em;
        background: var(--accent-soft);
        color: var(--accent);
      }
      .el-date-meta {
        font-size: 12.5px;
        font-weight: 650;
        color: var(--ink);
      }
      .el-countdown {
        font-size: 11.5px;
        font-weight: 650;
        color: var(--warn);
        font-variant-numeric: tabular-nums;
      }
      .el-fresh-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 650;
        white-space: nowrap;
        max-width: 100%;
      }
      .el-fresh-pill.is-fresh {
        background: var(--good-soft);
        color: var(--good);
      }
      .el-fresh-pill.is-aging {
        background: var(--warn-soft);
        color: var(--warn);
      }
      .el-fresh-pill.is-stale {
        background: var(--bad-soft, var(--warn-soft));
        color: var(--bad, var(--warn));
      }
      .el-fresh-pill.is-missing {
        background: var(--panel);
        color: var(--muted);
        border: 1px solid var(--line);
      }
      .el-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        flex-shrink: 0;
        background: currentColor;
      }
      .el-title {
        margin: -2px 0 0;
        font-size: 12.5px;
        color: var(--muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .el-facts {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: stretch;
        font-size: 12.5px;
      }
      .el-fact {
        display: inline-flex;
        align-items: baseline;
        gap: 5px;
        padding: 4px 9px;
        border-radius: 9px;
        background: var(--panel);
        border: 1px solid var(--line);
        max-width: 100%;
        line-height: 1.35;
      }
      .el-fact-label {
        font-size: 10.5px;
        font-weight: 700;
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        flex-shrink: 0;
      }
      .el-fact-val {
        font-weight: 650;
        color: var(--ink);
        overflow-wrap: anywhere;
      }
      .el-fact.is-seat .el-fact-val {
        color: var(--accent);
      }
      .el-empty-prompt {
        display: flex;
        align-items: center;
        gap: 7px;
        font-size: 12.5px;
        color: var(--muted);
        padding: 7px 10px;
        border-radius: 10px;
        background: var(--panel);
        border: 1px dashed var(--line);
      }
      .el-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        margin-top: auto;
        padding-top: 2px;
      }
      .el-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 5px 10px;
        font-size: 12px;
        font-weight: 650;
        border-radius: 9px;
        cursor: pointer;
        text-decoration: none;
        line-height: 1.25;
        transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
      }
      .el-btn-verify {
        background: var(--panel);
        color: var(--ink);
        border: 1px solid var(--line);
      }
      .el-btn-verify:hover {
        border-color: var(--accent);
        color: var(--accent);
        text-decoration: none;
      }
      .el-btn-edit {
        background: var(--accent-soft);
        color: var(--accent);
        border: 1px solid transparent;
      }
      .el-btn-edit:hover {
        background: var(--accent);
        color: #ffffff;
      }
      html[data-theme="dark"] .el-btn-edit:hover {
        color: #091512;
      }
      .exam-logistics-dialog {
        width: min(560px, calc(100vw - 24px));
        max-width: 100%;
        padding: 18px 20px;
      }
      .el-modal-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 12px;
      }
      .el-modal-head h2 {
        margin: 2px 0 3px;
        font-size: 19px;
      }
      .el-paste-wrap {
        background: var(--panel-alt);
        border: 1px dashed var(--accent);
        border-radius: 12px;
        padding: 10px 12px;
        margin-bottom: 12px;
      }
      .el-paste-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 6px;
        font-size: 12px;
        font-weight: 700;
        color: var(--accent);
      }
      .el-paste-head span {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }
      .el-paste-wrap textarea {
        width: 100%;
        resize: vertical;
        min-height: 62px;
        font-size: 12.5px;
        line-height: 1.45;
      }
      .el-paste-status {
        margin-top: 5px;
        font-size: 11.5px;
        font-weight: 600;
        color: var(--good);
        min-height: 16px;
      }
      .el-form-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 9px 10px;
      }
      .el-form-grid .el-span-2 {
        grid-column: 1 / -1;
      }
      .el-form-grid .field-label {
        margin: 0;
        font-size: 12.5px;
      }
      .el-form-err {
        margin: 8px 0 0;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--bad, var(--warn));
      }
      .el-modal-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        margin-top: 14px;
        padding-top: 12px;
        border-top: 1px solid var(--line);
      }
      .el-btn-delete {
        color: var(--bad, var(--warn));
      }
      @media (max-width: 600px) {
        .exam-logistics-strip { padding: 12px; }
        .el-grid { grid-template-columns: 1fr; }
        .el-form-grid { grid-template-columns: 1fr; }
        .el-form-grid .el-span-2 { grid-column: auto; }
      }
    `;
    document.head.appendChild(style);
  }

  function cleanLogisticsText(value, maxLen = 120) {
    if (typeof value !== 'string') return '';
    return value.trim().replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').slice(0, maxLen);
  }

  const BI_WISEFLOW_PREFIX_RE = /^(?:EXC|EBA|BØK|BOK|GRA|MET|SBM|BIE|ELE|MRK|LED|FIN|JUR|ORG|INT|QTM|REG|REV|SKT|VØA|EIE|ADM|BUS|DIG|ENT|HRM|LOG|MAC|MIC|OPS|PRM|PUB|REA|SHI|STA|STR|SUS)$/;

  function normalizeLogisticsCourseCode(rawCode, rawTitle = '') {
    const codeRe = /(?:^|[^A-Za-z0-9ÆØÅæøå])([A-Za-zÆØÅæøå]{2,6})(?:\s*[-_]\s*|\s?)(\d{3,6})(?!\d)/;
    const catalogCodes = new Set(
      (Array.isArray(boot?.catalog) ? boot.catalog : [])
        .map((c) => String(c?.code || '').toUpperCase().replace(/[^A-Z0-9ÆØÅ]/g, ''))
        .filter(Boolean)
    );
    for (const cand of [rawCode, rawTitle]) {
      if (typeof cand !== 'string') continue;
      const m = cand.match(codeRe);
      if (m) {
        const pfx = m[1].toUpperCase();
        let digits = m[2];
        // BI Oslo WISEflow uses 5-digit assessment codes (e.g. EXC 34201 -> EXC3420, EXC 34601 -> EXC3460,
        // EXC 34301 -> EXC3430, EBA 34005 -> EBA3400, EBA 11805 -> EBA1181/EBA1180).
        if (pfx.length === 3 && /^\d{5}$/.test(digits)) {
          const base4 = `${pfx}${digits.slice(0, 4)}`;
          if (BI_WISEFLOW_PREFIX_RE.test(pfx) || catalogCodes.has(base4)) {
            if (pfx === 'EBA' && digits.slice(0, 4) === '1180' && catalogCodes.has('EBA1181') && !catalogCodes.has('EBA1180')) {
              return 'EBA1181';
            }
            digits = digits.slice(0, 4);
          }
        }
        return `${pfx}${digits}`;
      }
    }
    return cleanLogisticsText(String(rawCode || ''), 32).toUpperCase().replace(/[^A-Z0-9ÆØÅ-]/g, '').slice(0, 24);
  }

  function examLogisticsKey(itemOrCode) {
    if (typeof itemOrCode === 'string') {
      const s = itemOrCode.trim();
      if (/^(?:code|title):/.test(s)) return s;
      const norm = normalizeLogisticsCourseCode(s, '');
      if (norm) return `code:${norm.replace(/-/g, '')}`;
      const low = cleanLogisticsText(s, 120).toLowerCase().replace(/[^a-z0-9æøå]+/g, ' ').trim();
      return low ? `title:${low}` : '';
    }
    const normCode = normalizeLogisticsCourseCode(itemOrCode?.courseCode || itemOrCode?.code || '', itemOrCode?.title || '');
    if (normCode) return `code:${normCode.replace(/-/g, '')}`;
    const normTitle = cleanLogisticsText(itemOrCode?.title || '', 120).toLowerCase().replace(/[^a-z0-9æøå]+/g, ' ').trim();
    return normTitle ? `title:${normTitle}` : '';
  }

  function sanitizeExamPortalUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > 420 || /[\u0000-\u001f\u007f\s]/.test(trimmed)) return '';
    try {
      const u = new URL(trimmed);
      if (u.protocol !== 'https:' || u.username || u.password || u.port) return '';
      if (EXAM_LOGISTICS_PORTAL_HOST_RE.test(u.hostname.toLowerCase())) {
        return u.toString().slice(0, 420);
      }
    } catch {}
    return '';
  }

  function normalizeLogisticsPlatformClient(rawPlatform, cleanedUrl = '') {
    const raw = cleanLogisticsText(String(rawPlatform || ''), 24).toLowerCase();
    if (raw && Object.hasOwn(EXAM_LOGISTICS_PLATFORMS, raw)) {
      return EXAM_LOGISTICS_PLATFORMS[raw];
    }
    if (cleanedUrl) {
      if (/wiseflow\.net/i.test(cleanedUrl)) return 'WISEflow';
      if (/inspera\.no/i.test(cleanedUrl)) return 'Inspera';
      if (/(?:fsweb\.no|studentweb\.)/i.test(cleanedUrl)) return 'Studentweb';
      if (/portal\.bi\.no/i.test(cleanedUrl)) return 'BI Portal';
    }
    return 'Manual';
  }

  function sanitizeExamLogisticsEntry(raw, fallbackSyncedAt = '') {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const rawTitle = cleanLogisticsText(String(raw.title || raw.courseName || ''), 120);
    const rawCode = cleanLogisticsText(String(raw.courseCode || raw.code || ''), 32);
    const courseCode = normalizeLogisticsCourseCode(rawCode, rawTitle);
    const title = rawTitle;
    if (!courseCode && !title) return null;

    const fallbackLoc = [cleanLogisticsText(String(raw.room || ''), 64), cleanLogisticsText(String(raw.building || ''), 90)]
      .filter(Boolean)
      .join(' · ');
    const location = cleanLogisticsText(String(raw.location || fallbackLoc || ''), 120);
    const seat = cleanLogisticsText(String(raw.seat || ''), 40);
    const candidateNo = cleanLogisticsText(String(raw.candidateNo || ''), 28);
    const fallbackTime = raw.startTime && raw.endTime
      ? `${cleanLogisticsText(String(raw.startTime), 10)}–${cleanLogisticsText(String(raw.endTime), 10)}`
      : cleanLogisticsText(String(raw.startTime || ''), 10);
    const timeText = cleanLogisticsText(String(raw.timeText || fallbackTime || ''), 40);
    const dateText = cleanLogisticsText(String(raw.dateText || raw.examDate || raw.date || ''), 60);
    if (!location && !seat && !candidateNo && !timeText && !dateText) return null;

    const url = sanitizeExamPortalUrl(raw.url || raw.wiseflowUrl || '');
    const platform = normalizeLogisticsPlatformClient(raw.platform, url);
    const flowType = cleanLogisticsText(String(raw.flowType || (raw.lockdownBrowser ? 'FLOWlock' : '')), 24);
    const aids = cleanLogisticsText(String(raw.aids || ''), 120);
    const notes = cleanLogisticsText(String(raw.notes || ''), 240);
    const flowId = cleanLogisticsText(String(raw.flowId || ''), 40);
    const source = cleanLogisticsText(String(raw.source || ''), 32);
    const rawMs = typeof raw.syncedAt === 'string'
      ? Date.parse(raw.syncedAt)
      : (typeof raw.verifiedAt === 'string' ? Date.parse(raw.verifiedAt) : NaN);
    const fbMs = typeof fallbackSyncedAt === 'string' ? Date.parse(fallbackSyncedAt) : NaN;
    const syncedAt = Number.isFinite(rawMs)
      ? new Date(rawMs).toISOString()
      : Number.isFinite(fbMs)
      ? new Date(fbMs).toISOString()
      : new Date().toISOString();
    const rawVerifiedMs = typeof raw.verifiedAt === 'string' ? Date.parse(raw.verifiedAt) : NaN;
    const verifiedAt = Number.isFinite(rawVerifiedMs) ? new Date(rawVerifiedMs).toISOString() : '';

    return {
      courseCode,
      title,
      platform,
      flowType,
      dateText,
      timeText,
      location,
      seat,
      candidateNo,
      aids,
      url,
      syncedAt,
      ...(notes ? { notes } : {}),
      ...(flowId ? { flowId } : {}),
      ...(source ? { source } : {}),
      ...(verifiedAt ? { verifiedAt } : {}),
    };
  }

  function mergeLogisticsEntryClient(existing, incoming) {
    if (!existing) return incoming;
    if (!incoming) return existing;
    const exMs = Date.parse(existing.syncedAt) || 0;
    const inMs = Date.parse(incoming.syncedAt) || 0;
    const newer = inMs >= exMs ? incoming : existing;
    const older = inMs >= exMs ? existing : incoming;
    const notes = newer.notes || older.notes || '';
    const flowId = newer.flowId || older.flowId || '';
    const source = newer.source || older.source || '';
    const verifiedAt = newer.verifiedAt || older.verifiedAt || '';
    return {
      courseCode: newer.courseCode || older.courseCode,
      title: (newer.title && newer.title !== newer.courseCode) ? newer.title : (older.title || newer.title),
      platform: (newer.platform === 'Manual' && older.platform && older.platform !== 'Manual' && inMs === exMs)
        ? older.platform
        : (newer.platform || older.platform || 'Manual'),
      flowType: newer.flowType || older.flowType,
      dateText: newer.dateText || older.dateText,
      timeText: newer.timeText || older.timeText,
      location: newer.location || older.location,
      seat: newer.seat || older.seat,
      candidateNo: newer.candidateNo || older.candidateNo,
      aids: newer.aids || older.aids,
      url: newer.url || older.url,
      syncedAt: newer.syncedAt,
      ...(notes ? { notes } : {}),
      ...(flowId ? { flowId } : {}),
      ...(source ? { source } : {}),
      ...(verifiedAt ? { verifiedAt } : {}),
    };
  }

  function readManualExamLogisticsRaw() {
    try {
      const parsed = JSON.parse(localStorage.getItem(EXAM_LOGISTICS_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeManualExamLogisticsRaw(list) {
    try {
      localStorage.setItem(EXAM_LOGISTICS_KEY, JSON.stringify((Array.isArray(list) ? list : []).slice(0, 15)));
    } catch {}
  }

  function loadExamLogistics() {
    const ws = loadWebState();
    const portalSnap = ws.portalSnapshot || null;
    const portalFallbackIso = portalSnap?.logisticsSyncedAt || portalSnap?.syncedAt || '';
    const map = new Map();

    for (const item of (Array.isArray(portalSnap?.examLogistics) ? portalSnap.examLogistics : [])) {
      const cleaned = sanitizeExamLogisticsEntry(item, portalFallbackIso);
      if (!cleaned) continue;
      const key = examLogisticsKey(cleaned);
      if (!key) continue;
      map.set(key, mergeLogisticsEntryClient(map.get(key), cleaned));
    }

    for (const item of readManualExamLogisticsRaw()) {
      const cleaned = sanitizeExamLogisticsEntry(item, '');
      if (!cleaned) continue;
      const key = examLogisticsKey(cleaned);
      if (!key) continue;
      map.set(key, mergeLogisticsEntryClient(map.get(key), cleaned));
    }

    return [...map.values()]
      .sort((a, b) => (Date.parse(b.syncedAt) || 0) - (Date.parse(a.syncedAt) || 0))
      .slice(0, 15);
  }

  function saveManualExamLogistics(entry) {
    const nowIso = new Date().toISOString();
    const cleaned = sanitizeExamLogisticsEntry({ ...entry, syncedAt: entry?.syncedAt || nowIso }, nowIso);
    if (!cleaned) return null;
    const key = examLogisticsKey(cleaned);
    if (!key) return null;

    // 1. Save into localStorage (exact overwrite for this key so user edits stick)
    const manualList = readManualExamLogisticsRaw()
      .map((item) => sanitizeExamLogisticsEntry(item, ''))
      .filter((item) => item && examLogisticsKey(item) !== key);
    manualList.unshift(cleaned);
    writeManualExamLogisticsRaw(manualList.slice(0, 15));

    // 2. Sync cleanly inside ws.portalSnapshot.examLogistics so it backs up to cloud
    const ws = loadWebState();
    const cfg = getUserSchoolConfig();
    const prevSnap = isRecord(ws.portalSnapshot) ? ws.portalSnapshot : null;
    const existingList = (Array.isArray(prevSnap?.examLogistics) ? prevSnap.examLogistics : [])
      .map((item) => sanitizeExamLogisticsEntry(item, prevSnap?.syncedAt || nowIso))
      .filter((item) => item && examLogisticsKey(item) !== key);
    existingList.unshift(cleaned);
    const nextLogistics = existingList
      .sort((a, b) => (Date.parse(b.syncedAt) || 0) - (Date.parse(a.syncedAt) || 0))
      .slice(0, 15);
    const maxLogMs = nextLogistics.reduce((mx, x) => Math.max(mx, Date.parse(x.syncedAt) || 0), 0);
    const defaultPortalOrigin = prevSnap?.portalOrigin
      || (cfg?.name && Object.hasOwn(INSPERA_URL_BY_SCHOOL, cfg.name) ? INSPERA_URL_BY_SCHOOL[cfg.name] : 'https://portal.bi.no/');

    ws.portalSnapshot = {
      syncedAt: nowIso,
      school: prevSnap?.school || cfg?.name || 'BI Oslo',
      portalOrigin: defaultPortalOrigin,
      courses: Array.isArray(prevSnap?.courses) ? prevSnap.courses : [],
      deadlines: Array.isArray(prevSnap?.deadlines) ? prevSnap.deadlines : [],
      events: Array.isArray(prevSnap?.events) ? prevSnap.events : [],
      pastExamLinks: Array.isArray(prevSnap?.pastExamLinks) ? prevSnap.pastExamLinks : [],
      examLogistics: nextLogistics,
      logisticsSyncedAt: maxLogMs > 0 ? new Date(maxLogMs).toISOString() : nowIso,
    };
    saveWebState(ws);
    queueCloudSync();
    return cleaned;
  }

  function upsertExamLogistics(entry, { preserveExisting = true, skipCloudSync = false } = {}) {
    const nowIso = new Date().toISOString();
    const cleaned = sanitizeExamLogisticsEntry({
      ...entry,
      syncedAt: entry?.syncedAt || entry?.verifiedAt || nowIso,
      verifiedAt: entry?.verifiedAt || entry?.syncedAt || nowIso,
    }, nowIso);
    if (!cleaned) return null;
    const key = examLogisticsKey(cleaned);
    if (!key) return null;

    let finalEntry = cleaned;
    if (preserveExisting) {
      const existing = loadExamLogistics().find((item) => examLogisticsKey(item) === key) || null;
      if (existing) {
        const merged = mergeLogisticsEntryClient(existing, {
          ...cleaned,
          // Always preserve any user-entered notes unless explicitly replaced
          notes: cleaned.notes || existing.notes || '',
          syncedAt: cleaned.syncedAt || nowIso,
          verifiedAt: cleaned.verifiedAt || cleaned.syncedAt || nowIso,
          source: cleaned.source || existing.source || '',
        });
        finalEntry = sanitizeExamLogisticsEntry(merged, nowIso) || cleaned;
      }
    }

    const manualList = readManualExamLogisticsRaw()
      .map((item) => sanitizeExamLogisticsEntry(item, ''))
      .filter((item) => item && examLogisticsKey(item) !== key);
    manualList.unshift(finalEntry);
    writeManualExamLogisticsRaw(manualList.slice(0, 15));

    const ws = loadWebState();
    const cfg = getUserSchoolConfig();
    const prevSnap = isRecord(ws.portalSnapshot) ? ws.portalSnapshot : null;
    const existingList = (Array.isArray(prevSnap?.examLogistics) ? prevSnap.examLogistics : [])
      .map((item) => sanitizeExamLogisticsEntry(item, prevSnap?.syncedAt || nowIso))
      .filter((item) => item && examLogisticsKey(item) !== key);
    existingList.unshift(finalEntry);
    const nextLogistics = existingList
      .sort((a, b) => (Date.parse(b.syncedAt) || 0) - (Date.parse(a.syncedAt) || 0))
      .slice(0, 15);
    const maxLogMs = nextLogistics.reduce((mx, x) => Math.max(mx, Date.parse(x.syncedAt) || 0), 0);
    const defaultPortalOrigin = prevSnap?.portalOrigin
      || (cfg?.name && Object.hasOwn(INSPERA_URL_BY_SCHOOL, cfg.name) ? INSPERA_URL_BY_SCHOOL[cfg.name] : 'https://portal.bi.no/');

    ws.portalSnapshot = {
      syncedAt: nowIso,
      school: prevSnap?.school || cfg?.name || 'BI Oslo',
      portalOrigin: defaultPortalOrigin,
      courses: Array.isArray(prevSnap?.courses) ? prevSnap.courses : [],
      deadlines: Array.isArray(prevSnap?.deadlines) ? prevSnap.deadlines : [],
      events: Array.isArray(prevSnap?.events) ? prevSnap.events : [],
      pastExamLinks: Array.isArray(prevSnap?.pastExamLinks) ? prevSnap.pastExamLinks : [],
      examLogistics: nextLogistics,
      logisticsSyncedAt: maxLogMs > 0 ? new Date(maxLogMs).toISOString() : nowIso,
    };
    saveWebState(ws);
    if (!skipCloudSync) queueCloudSync();
    return finalEntry;
  }

  function deleteManualExamLogistics(keyOrCode) {
    const targetKey = examLogisticsKey(keyOrCode);
    if (!targetKey) return false;

    const manualNext = readManualExamLogisticsRaw()
      .map((item) => sanitizeExamLogisticsEntry(item, ''))
      .filter((item) => item && examLogisticsKey(item) !== targetKey);
    writeManualExamLogisticsRaw(manualNext);

    const ws = loadWebState();
    if (isRecord(ws.portalSnapshot)) {
      const nowIso = new Date().toISOString();
      const filtered = (Array.isArray(ws.portalSnapshot.examLogistics) ? ws.portalSnapshot.examLogistics : [])
        .map((item) => sanitizeExamLogisticsEntry(item, ws.portalSnapshot.syncedAt || nowIso))
        .filter((item) => item && examLogisticsKey(item) !== targetKey);
      const maxLogMs = filtered.reduce((mx, x) => Math.max(mx, Date.parse(x.syncedAt) || 0), 0);
      ws.portalSnapshot = {
        ...ws.portalSnapshot,
        syncedAt: nowIso,
        examLogistics: filtered,
        logisticsSyncedAt: maxLogMs > 0 ? new Date(maxLogMs).toISOString() : '',
      };
      saveWebState(ws);
      queueCloudSync();
    }
    return true;
  }

  function defaultExamPortalForSchool(schoolName = '') {
    const name = String(schoolName || getUserSchoolConfig()?.name || '').trim();
    if (name && Object.hasOwn(INSPERA_URL_BY_SCHOOL, name)) {
      return { url: INSPERA_URL_BY_SCHOOL[name], label: 'Inspera', platform: 'Inspera' };
    }
    return { url: 'https://europe.wiseflow.net/', label: 'WISEflow', platform: 'WISEflow' };
  }

  function resolveVerifyPortalLink(entry, course = null) {
    const cleanUrl = sanitizeExamPortalUrl(entry?.url || '');
    if (cleanUrl) {
      let label = entry?.platform && entry.platform !== 'Manual' ? entry.platform : '';
      if (!label) {
        if (/wiseflow\.net/i.test(cleanUrl)) label = 'WISEflow';
        else if (/inspera\.no/i.test(cleanUrl)) label = 'Inspera';
        else if (/(?:fsweb\.no|studentweb\.)/i.test(cleanUrl)) label = 'Studentweb';
        else if (/portal\.bi\.no/i.test(cleanUrl)) label = 'BI Portal';
        else label = 'WISEflow';
      }
      return { url: cleanUrl, label };
    }
    const plat = String(entry?.platform || '').trim();
    if (plat === 'WISEflow') return { url: 'https://europe.wiseflow.net/', label: 'WISEflow' };
    if (plat === 'Inspera') {
      const cfgName = getUserSchoolConfig()?.name || '';
      const insUrl = (cfgName && Object.hasOwn(INSPERA_URL_BY_SCHOOL, cfgName))
        ? INSPERA_URL_BY_SCHOOL[cfgName]
        : 'https://uio.inspera.no/';
      return { url: insUrl, label: 'Inspera' };
    }
    if (plat === 'Studentweb') return { url: 'https://fsweb.no/studentweb/', label: 'Studentweb' };
    if (plat === 'BI Portal') return { url: 'https://portal.bi.no/', label: 'BI Portal' };
    if (course && /wiseflow|flow/i.test(String(course.examInfo?.format || ''))) {
      return { url: 'https://europe.wiseflow.net/', label: 'WISEflow' };
    }
    const def = defaultExamPortalForSchool();
    return { url: def.url, label: def.label };
  }

  function formatLogisticsFreshness(syncedAt, verifyLabel = 'WISEflow', nowMs = Date.now()) {
    const ms = typeof syncedAt === 'number' ? syncedAt : Date.parse(String(syncedAt || ''));
    if (!Number.isFinite(ms) || ms <= 0) {
      return {
        cls: 'is-missing',
        text: tr('Not checked yet', 'Ikke sjekket ennå'),
        tip: tr('Log or sync your exam room and seat before exam day', 'Logg eller synk eksamensrom og plass før eksamensdagen'),
      };
    }
    const ageMs = Math.max(0, nowMs - ms);
    const mins = Math.floor(ageMs / 60_000);
    const hrs = Math.floor(ageMs / 3_600_000);
    const days = Math.max(1, Math.floor(ageMs / 86_400_000));
    const plat = verifyLabel || 'WISEflow';
    let exactStamp = '';
    try {
      exactStamp = new Intl.DateTimeFormat(uiLocale(), {
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).format(new Date(ms));
    } catch {}
    if (ageMs < 6 * 3_600_000) {
      const text = mins < 1
        ? tr('Checked just now', 'Sjekket akkurat nå')
        : mins < 60
        ? tr(`Checked ${mins}m ago`, `Sjekket for ${mins}m siden`)
        : tr(`Checked ${hrs}h ago`, `Sjekket for ${hrs}t siden`);
      return {
        cls: 'is-fresh',
        text,
        tip: exactStamp
          ? tr(`Verified ${exactStamp} · freshly checked (< 6h)`, `Bekreftet ${exactStamp} · nylig sjekket (< 6t)`)
          : tr('Freshly checked (< 6h)', 'Nylig sjekket (< 6t)'),
      };
    }
    if (ageMs < 24 * 3_600_000) {
      return {
        cls: 'is-aging',
        text: tr(`Checked ${hrs}h ago · re-check?`, `Sjekket for ${hrs}t siden · sjekke igjen?`),
        tip: exactStamp
          ? tr(`Last verified ${exactStamp} · rooms occasionally change before exam day`, `Sist bekreftet ${exactStamp} · rom kan endres før eksamensdagen`)
          : tr('Last verified 6–24h ago', 'Sist bekreftet for 6–24t siden'),
      };
    }
    return {
      cls: 'is-stale',
      text: tr(`Checked ${days}d ago — verify in ${plat}`, `Sjekket for ${days}d siden — bekreft i ${plat}`),
      tip: exactStamp
        ? tr(`Last verified ${exactStamp} · double-check room & seat in ${plat}`, `Sist bekreftet ${exactStamp} · dobbeltsjekk rom og plass i ${plat}`)
        : tr(`Last verified over 24h ago — verify in ${plat}`, `Sist bekreftet for over 24t siden — bekreft i ${plat}`),
    };
  }

  function refreshExamLogisticsFreshnessPills(nowMs = Date.now()) {
    document.querySelectorAll('[data-el-freshness-ms]').forEach((pill) => {
      const ms = Number(pill.dataset.elFreshnessMs);
      if (!Number.isFinite(ms) || ms <= 0) return;
      const plat = pill.dataset.elVerifyLabel || 'WISEflow';
      const fresh = formatLogisticsFreshness(ms, plat, nowMs);
      const nextCls = `el-fresh-pill ${fresh.cls}`;
      if (pill.className !== nextCls) pill.className = nextCls;
      if (pill.title !== fresh.tip) pill.title = fresh.tip;
      const txtEl = pill.querySelector('.el-fresh-text');
      if (txtEl && txtEl.textContent !== fresh.text) txtEl.textContent = fresh.text;
    });
  }

  function formatDisplayLogisticsCode(code) {
    const raw = String(code || '').trim();
    const m = raw.match(/^([A-ZÆØÅ]{2,6})(\d{3,6})$/);
    return m ? `${m[1]} ${m[2]}` : raw;
  }

  function defaultCourseExamTimeRange(examInfo) {
    if (!examInfo) return '';
    const fromNotes = String(examInfo.notes || '').match(/\b(\d{1,2}:\d{2}\s*[–-]\s*\d{1,2}:\d{2})\b/);
    if (fromNotes) return fromNotes[1].replace(/\s*-\s*/, '–');
    if (examInfo.startTime && /^\d{1,2}:\d{2}$/.test(examInfo.startTime)) {
      const [h, m] = examInfo.startTime.split(':').map(Number);
      const dur = Math.max(30, Number(examInfo.durationMinutes || 180));
      const endMin = (h * 60 + m + dur) % (24 * 60);
      const eh = String(Math.floor(endMin / 60)).padStart(2, '0');
      const em = String(endMin % 60).padStart(2, '0');
      return `${examInfo.startTime}–${eh}:${em}`;
    }
    return '';
  }

  function parseExamLogisticsPaste(rawText) {
    const raw = String(rawText || '').replace(/\r\n?/g, '\n').trim();
    if (!raw) return {};
    const flat = raw.replace(/\s+/g, ' ').trim();
    const out = {};

    const urlMatch = raw.match(/https:\/\/[^\s<>"')]+/i);
    if (urlMatch) {
      const cleanUrl = sanitizeExamPortalUrl(urlMatch[0].replace(/[.,;]+$/, ''));
      if (cleanUrl) out.url = cleanUrl;
    }

    const codeMatches = [...flat.matchAll(/\b([A-ZÆØÅ]{2,6})\s*[-]?\s*(\d{3,6})\b/g)];
    for (const m of codeMatches) {
      const pfx = m[1].toUpperCase();
      if (/^(?:FS|ID|NO|KL|ST|SP|ECTS|SAL|ROM|AUD|ROOM|HALL|DESK|SEAT|SETE|BORD|PULT|PLASS|CAND|KAND)$/.test(pfx)) continue;
      out.courseCode = `${pfx} ${m[2]}`;
      break;
    }

    if (/wiseflow|flowlock|flowmulti|flowassign|floworal|flowflo/i.test(flat) || /wiseflow\.net/i.test(out.url || '')) {
      out.platform = 'WISEflow';
    } else if (/inspera/i.test(flat) || /inspera\.no/i.test(out.url || '')) {
      out.platform = 'Inspera';
    } else if (/studentweb|fsweb/i.test(flat) || /(?:fsweb\.no|studentweb\.)/i.test(out.url || '')) {
      out.platform = 'Studentweb';
    } else if (/portal\.bi\.no|\bbi\s+portal\b/i.test(flat)) {
      out.platform = 'BI Portal';
    }

    const flowM = flat.match(/\b(FLOWlock|FLOWmulti|FLOWassign|FLOWoral|FLOWflo)\b/i);
    if (flowM) {
      const low = flowM[1].toLowerCase();
      out.flowType = 'FLOW' + low.slice(4);
    } else {
      const examKindM = flat.match(/\b(Skoleeksamen|Hjemmeeksamen|School\s+Exam|Home\s+Exam|Written\s+Exam|Oral\s+Exam|Muntlig\s+eksamen)\b/i);
      if (examKindM) out.flowType = cleanLogisticsText(examKindM[1], 24);
    }

    const dateM = flat.match(/\b(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\.?\s+(?:jan|feb|mar|apr|mai|may|jun|jul|aug|sep|okt|oct|nov|des|dec)[a-z]*(?:\s+\d{4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:,?\s+\d{4})?)\b/i);
    if (dateM) out.dateText = cleanLogisticsText(dateM[1], 60);

    const timeRangeM = flat.match(/\b(\d{1,2}[:.]\d{2}\s*[-–—]\s*\d{1,2}[:.]\d{2})\b/);
    if (timeRangeM) {
      out.timeText = cleanLogisticsText(timeRangeM[1].replace(/\./g, ':').replace(/\s*[-–—]\s*/, '–'), 40);
    } else {
      const startEndTimes = [...raw.matchAll(/(?:start|begins?|starter|from|fra|end|slutt|til|to)[^\n\d]{0,24}(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s+)?(\d{1,2}:\d{2})\b/gi)]
        .map((m) => m[1]);
      if (startEndTimes.length >= 2 && startEndTimes[0] !== startEndTimes[1]) {
        out.timeText = `${startEndTimes[0]}–${startEndTimes[1]}`;
      } else {
        const singleTimeM = flat.match(/\b(?:kl\.?\s*)?(\d{1,2}:\d{2})\b/i);
        if (singleTimeM) out.timeText = singleTimeM[1];
      }
    }

    const trimFieldStop = (s) => cleanLogisticsText(
      String(s || '').split(/\s*(?:\||;|·|\b(?:seat(?:\s*(?:no|#|number))?|desk|plass(?:nr)?|bord|pult|candidate(?:\s*(?:no|#|number|id))?|cand\.?\s*#|kandidat(?:nr|nummer)?|allowed\s+aids|hjelpemidler)\s*[:#])/i)[0],
      120
    );

    const locM = raw.match(/(?:^|[\n|;·])\s*(?:eksamenssted|eksamenslokale|location|venue|room|hall|building|campus|sted|lokale|rom|sal|bygg)\s*(?::[ \t]*|[ \t]*\n[ \t]*)([^\n|;·]{2,115})/i);
    if (locM) {
      const val = trimFieldStop(locM[1]);
      if (val && !/^(?:seat|desk|candidate|kandidat|plass|aids|hjelpemidler)\b/i.test(val)) out.location = val;
    } else {
      const venueFallbackM = flat.match(/\b((?:Silurveien|Nydalen|Sluppen(?:vegen)?|Gløshaugen|Dragvoll|Blindern|Pilestredet|Kronstad|Gimlemoen|Ullandhaug|Aud(?:itorium)?\.?\s*[A-Z0-9-]+|Sal\s+[A-Z0-9-]+|Hall\s+[A-Z0-9-]+|Rom\s+[A-Z0-9-]+|Room\s+[A-Z0-9-]+)[^\n|;·]{0,65})/i);
      if (venueFallbackM) out.location = trimFieldStop(venueFallbackM[1]);
    }

    const seatM = raw.match(/(?:^|[\n|;·,])\s*(?:seat(?:\s*(?:no\.?|number|#|nr\.?))?|desk(?:\s*(?:no\.?|#))?|table|plass(?:nr\.?|nummer)?|bord(?:nr\.?)?|pult(?:nr\.?)?|sete)\s*(?:[:#][ \t]*|[ \t]*\n[ \t]*|[ \t]+#?)([A-Za-z0-9ÆØÅæøå._-]{1,20}(?:[ \t]+[A-Za-z0-9ÆØÅæøå._-]{1,10})?)/i);
    if (seatM) {
      const val = trimFieldStop(seatM[1]).slice(0, 40);
      if (val && !/^(?:candidate|kandidat|location|room|hall|aids|time|date|no|number)$/i.test(val)) out.seat = val;
    }

    const candM = raw.match(/(?:^|[\n|;·,])\s*(?:candidate(?:\s*(?:no\.?|number|id|#))?|cand\.?\s*#?|kandidat(?:nr\.?|nummer)?)\s*(?:[:#][ \t]*|[ \t]*\n[ \t]*|[ \t]+#?)([A-Za-z0-9-]{2,24})/i);
    if (candM) {
      const val = cleanLogisticsText(candM[1], 28);
      if (val && !/^(?:number|no|id|nr)$/i.test(val)) out.candidateNo = val;
    }

    const aidsM = raw.match(/(?:^|[\n|;·])\s*(?:allowed\s+aids|permitted\s+aids|examination\s+aids|aids|tillatte\s+hjelpemidler|hjelpemidler)\s*(?::[ \t]*|[ \t]*\n[ \t]*)([^\n|;]{2,115})/i);
    if (aidsM) {
      out.aids = cleanLogisticsText(aidsM[1], 120);
    }

    return out;
  }

  function renderExamLogisticsStrip(targetContainer, upcomingCourses = []) {
    if (!targetContainer) return;
    ensureExamLogisticsStyles();
    const nowMs = Date.now();
    const savedList = loadExamLogistics();
    const savedByKey = new Map();
    for (const item of savedList) {
      const key = examLogisticsKey(item);
      if (key) savedByKey.set(key, item);
    }

    const courseList = Array.isArray(upcomingCourses) ? upcomingCourses : [];
    const soonCourses = [];
    const courseByKey = new Map();
    for (const c of courseList) {
      if (!c) continue;
      const key = examLogisticsKey({ courseCode: c.code, title: c.title });
      if (key && !courseByKey.has(key)) courseByKey.set(key, c);
      if (!c.examInfo?.date) continue;
      const lc = getExamLifecycle(c.examInfo, nowMs);
      const daysLeft = daysUntilDateStr(c.examInfo.date);
      if (lc.status === 'in_progress' || (lc.status === 'upcoming' && daysLeft !== null && daysLeft >= 0 && daysLeft <= EXAM_LOGISTICS_WINDOW_DAYS)) {
        soonCourses.push({ c, key, lc, daysLeft });
      }
    }
    soonCourses.sort((a, b) => (a.lc.startMs || 0) - (b.lc.startMs || 0));

    // Zero clutter outside exam period: hide completely unless an exam is within 14 days OR saved logistics exist
    if (!soonCourses.length && !savedList.length) {
      targetContainer.hidden = true;
      targetContainer.innerHTML = '';
      return;
    }

    const cardSpecs = [];
    const coveredKeys = new Set();
    for (const sc of soonCourses) {
      if (sc.key) coveredKeys.add(sc.key);
      const saved = sc.key ? (savedByKey.get(sc.key) || null) : null;
      cardSpecs.push({
        key: sc.key || `course:${sc.c.courseId}`,
        course: sc.c,
        lc: sc.lc,
        daysLeft: sc.daysLeft,
        entry: saved,
      });
    }
    for (const entry of savedList) {
      const key = examLogisticsKey(entry);
      if (!key || coveredKeys.has(key)) continue;
      coveredKeys.add(key);
      const matchedCourse = courseByKey.get(key) || (boot.catalog || []).find((c) => examLogisticsKey({ courseCode: c.code, title: c.title }) === key) || null;
      const lc = matchedCourse?.examInfo?.date ? getExamLifecycle(matchedCourse.examInfo, nowMs) : null;
      const daysLeft = matchedCourse?.examInfo?.date ? daysUntilDateStr(matchedCourse.examInfo.date) : null;
      cardSpecs.push({
        key,
        course: matchedCourse,
        lc,
        daysLeft,
        entry,
      });
    }

    const cardsHtml = cardSpecs.map((spec, idx) => {
      const { course, lc, daysLeft, entry } = spec;
      const displayCode = course?.code
        || (entry?.courseCode ? formatDisplayLogisticsCode(entry.courseCode) : '')
        || tr('Exam', 'Eksamen');
      const displayTitle = entry?.title || course?.title || '';
      const accentColor = course?.color || 'var(--accent)';
      const dateLabel = lc?.dateLabel || entry?.dateText || course?.examInfo?.date || '';
      const countdownHtml = (lc && lc.status !== 'completed' && Number.isFinite(lc.startMs))
        ? `<span class="el-countdown exam-countdown-live" data-exam-target-ms="${lc.startMs}" data-exam-countdown-mode="hero">${esc(formatExamCountdown(lc.startMs, 'hero', nowMs))}</span>`
        : (daysLeft !== null && daysLeft >= 0 && daysLeft <= EXAM_LOGISTICS_WINDOW_DAYS)
        ? `<span class="el-countdown">${daysLeft === 0 ? tr('Today', 'I dag') : tr(`${daysLeft}d left`, `${daysLeft}d igjen`)}</span>`
        : '';

      const verify = resolveVerifyPortalLink(entry, course);
      const fresh = formatLogisticsFreshness(entry?.syncedAt || '', verify.label, nowMs);
      const syncedMs = entry?.syncedAt ? (Date.parse(entry.syncedAt) || 0) : 0;

      const facts = [];
      if (entry) {
        if (entry.location) {
          facts.push(`<span class="el-fact"><span class="el-fact-label">${esc(tr('Room', 'Rom'))}</span><span class="el-fact-val">${esc(entry.location)}</span></span>`);
        }
        if (entry.seat) {
          facts.push(`<span class="el-fact is-seat"><span class="el-fact-label">${esc(tr('Seat', 'Plass'))}</span><span class="el-fact-val">${esc(entry.seat)}</span></span>`);
        }
        if (entry.candidateNo) {
          facts.push(`<span class="el-fact"><span class="el-fact-label">${esc(tr('Cand #', 'Kand.nr'))}</span><span class="el-fact-val">${esc(entry.candidateNo)}</span></span>`);
        }
        const platBits = [
          entry.timeText || (course ? defaultCourseExamTimeRange(course.examInfo) : ''),
          entry.platform && entry.platform !== 'Manual' ? entry.platform : '',
          entry.flowType || '',
        ].filter(Boolean);
        if (platBits.length) {
          facts.push(`<span class="el-fact"><span class="el-fact-label">${esc(tr('Exam', 'Eksamen'))}</span><span class="el-fact-val">${esc(platBits.join(' · '))}</span></span>`);
        }
        if (entry.aids) {
          facts.push(`<span class="el-fact"><span class="el-fact-label">${esc(tr('Aids', 'Hjelpemidler'))}</span><span class="el-fact-val">${esc(entry.aids)}</span></span>`);
        }
      }

      const courseTimeHint = !entry && course
        ? [defaultCourseExamTimeRange(course.examInfo), course.examInfo?.format || ''].filter(Boolean).join(' · ')
        : '';
      const bodyHtml = facts.length
        ? `<div class="el-facts">${facts.join('')}</div>`
        : `<div class="el-empty-prompt">${uiIco('alert', { size: 13 })}<span>${esc(tr('Room & seat not logged yet', 'Rom og plass ikke logget ennå'))}${courseTimeHint ? ` · ${esc(courseTimeHint)}` : ''}</span></div>`;

      return `
        <article class="el-card" style="--el-accent:${esc(accentColor)}">
          <div class="el-card-top">
            <div class="el-course-id">
              <span class="el-code-pill">${esc(displayCode)}</span>
              ${dateLabel ? `<span class="el-date-meta">${esc(dateLabel)}</span>` : ''}
              ${countdownHtml}
            </div>
            <span class="el-fresh-pill ${fresh.cls}" title="${esc(fresh.tip)}"${syncedMs > 0 ? ` data-el-freshness-ms="${syncedMs}" data-el-verify-label="${esc(verify.label)}"` : ''}>
              <span class="el-dot" aria-hidden="true"></span>
              <span class="el-fresh-text">${esc(fresh.text)}</span>
            </span>
          </div>
          ${displayTitle && displayTitle !== displayCode ? `<p class="el-title">${esc(displayTitle)}</p>` : ''}
          ${bodyHtml}
          <div class="el-actions">
            <a class="el-btn el-btn-verify" href="${esc(verify.url)}" target="_blank" rel="noopener noreferrer">${esc(tr(`Verify in ${verify.label}`, `Bekreft i ${verify.label}`))} ${uiIco('external', { size: 12 })}</a>
            <button type="button" class="el-btn el-btn-edit" data-el-edit-idx="${idx}">${uiIco('pen', { size: 12 })} ${esc(entry ? tr('Edit Seat', 'Endre plass') : tr('Log Seat', 'Logg plass'))}</button>
          </div>
        </article>
      `;
    }).join('');

    targetContainer.hidden = false;
    targetContainer.setAttribute('data-no-i18n', '');
    const hasSyncExt = Boolean(document.documentElement.dataset.studyOsSyncExt);
    targetContainer.innerHTML = `
      <div class="el-head">
        <div class="el-head-left">
          <span class="el-eyebrow">${uiIco('clock', { size: 13 })} ${esc(tr('Exam-Day Logistics', 'Eksamensdag-logistikk'))}</span>
          <span class="el-privacy-note">${uiIco('lock', { size: 11 })} ${esc(tr('Private to your account · auto-shows within 14d of exam', 'Privat på din konto · vises automatisk 14 dager før eksamen'))}</span>
        </div>
        <div class="row-actions" style="gap:6px;flex-wrap:wrap">
          ${hasSyncExt ? `<button type="button" class="ghost-btn el-add-btn" data-el-pull-wiseflow="1">${uiIco('refresh', { size: 12 })} ${esc(tr('Pull WISEflow', 'Hent fra WISEflow'))}</button>` : ''}
          <button type="button" class="ghost-btn el-add-btn" data-el-add-new="1">${uiIco('pen', { size: 12 })} ${esc(tr('Log Exam Seat', 'Logg eksamensplass'))}</button>
        </div>
      </div>
      <div class="el-grid">${cardsHtml}</div>
    `;

    targetContainer.querySelector('[data-el-pull-wiseflow]')?.addEventListener('click', (ev) => {
      const btn = ev.currentTarget;
      if (btn) btn.disabled = true;
      setTimeout(() => { if (btn) btn.disabled = false; }, 3500);
      window.postMessage({
        source: 'studyos-page',
        type: 'STUDYOS_REQUEST_WISEFLOW_SYNC',
        requestId: `wf-${Date.now()}`,
      }, window.location.origin);
    });
    targetContainer.querySelector('[data-el-add-new]')?.addEventListener('click', () => {
      openExamLogisticsDialog({});
    });
    targetContainer.querySelectorAll('[data-el-edit-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const spec = cardSpecs[Number(btn.dataset.elEditIdx)];
        if (!spec) return;
        const { course, lc, entry } = spec;
        const defPortal = defaultExamPortalForSchool();
        const defaultFlow = course?.examInfo?.format && /FLOW\w+/i.test(course.examInfo.format)
          ? (course.examInfo.format.match(/\b(FLOW\w+)\b/i)?.[1] || '')
          : '';
        openExamLogisticsDialog({
          ...(entry || {}),
          courseCode: entry?.courseCode ? formatDisplayLogisticsCode(entry.courseCode) : (course?.code || ''),
          title: entry?.title || course?.title || '',
          platform: entry?.platform || (defaultFlow ? 'WISEflow' : defPortal.platform),
          flowType: entry?.flowType || defaultFlow,
          dateText: entry?.dateText || lc?.dateLabel || course?.examInfo?.date || '',
          timeText: entry?.timeText || (course ? defaultCourseExamTimeRange(course.examInfo) : ''),
          existingKey: entry ? examLogisticsKey(entry) : '',
        });
      });
    });
  }

  let activeExamLogisticsModalState = null;

  function openExamLogisticsDialog(prefill = {}) {
    ensureExamLogisticsStyles();
    let dlg = document.getElementById('exam-logistics-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'exam-logistics-dialog';
      dlg.className = 'member-dialog exam-logistics-dialog';
      dlg.setAttribute('data-no-i18n', '');
      dlg.setAttribute('aria-labelledby', 'el-dialog-title');
      dlg.addEventListener('click', (ev) => {
        if (ev.target === dlg) dlg.close();
      });
      dlg.addEventListener('close', () => {
        activeExamLogisticsModalState = null;
      });
      document.body.appendChild(dlg);
    }

    const defPortal = defaultExamPortalForSchool();
    const existingKey = prefill.existingKey || '';
    const initPlatform = prefill.platform || defPortal.platform || 'WISEflow';
    const platformOpts = ['WISEflow', 'Inspera', 'Studentweb', 'BI Portal', 'Manual'];

    dlg.innerHTML = `
      <form id="exam-logistics-form" novalidate>
        <div class="el-modal-head">
          <div>
            <span class="eyebrow">${uiIco('lock', { size: 11 })} ${esc(tr('Private Exam-Day Card', 'Privat eksamensdag-kort'))}</span>
            <h2 id="el-dialog-title">${esc(existingKey ? tr('Edit Exam Room & Seat', 'Endre eksamensrom og plass') : tr('Log Exam Room & Seat', 'Logg eksamensrom og plass'))}</h2>
            <p class="muted" style="margin:0;font-size:12.5px">${esc(tr('Saved privately in your browser & personal cloud backup — never shared publicly.', 'Lagres privat i nettleseren og din personlige skysikkerhetskopi — deles aldri offentlig.'))}</p>
          </div>
          <button type="button" class="mini-tool-btn" id="el-close-x" aria-label="${esc(tr('Close', 'Lukk'))}">${uiIco('x', { size: 14 })}</button>
        </div>

        <div class="el-paste-wrap">
          <div class="el-paste-head">
            <span>${uiIco('clipboard', { size: 13 })} ${esc(tr('Paste from WISEflow / Inspera / Studentweb (auto-fills below)', 'Lim inn fra WISEflow / Inspera / Studentweb (fyller ut automatisk)'))}</span>
            <button type="button" class="mini-tool-btn" id="el-parse-btn">${esc(tr('Auto-fill', 'Fyll ut'))}</button>
          </div>
          <textarea id="el-paste-box" rows="3" placeholder="${esc(tr('Paste exam details directly from WISEflow, Inspera, or Studentweb (Location, Seat, Candidate #, Date, Time, Flow type, Aids)…', 'Lim inn eksamensdetaljer direkte fra WISEflow, Inspera eller Studentweb (Rom, Plass, Kand.nr, Dato, Tid, Eksamensform, Hjelpemidler)…'))}">${esc(prefill._pasteText || '')}</textarea>
          <div class="el-paste-status" id="el-paste-status" role="status" aria-live="polite"></div>
        </div>

        <div class="el-form-grid">
          <label class="field-label">${esc(tr('Course code', 'Emnekode'))}
            <input type="text" id="el-code" name="courseCode" maxlength="24" value="${esc(prefill.courseCode || '')}" placeholder="${esc(tr('e.g. EXC 3420', 'f.eks. EXC 3420'))}">
          </label>
          <label class="field-label">${esc(tr('Platform', 'Plattform'))}
            <select id="el-platform" name="platform">
              ${platformOpts.map((p) => `<option value="${esc(p)}" ${initPlatform === p ? 'selected' : ''}>${esc(p === 'Manual' ? tr('Manual', 'Manuell') : p)}</option>`).join('')}
            </select>
          </label>
          <label class="field-label">${esc(tr('Location / Room', 'Sted / Rom'))}
            <input type="text" id="el-location" name="location" maxlength="120" value="${esc(prefill.location || '')}" placeholder="${esc(tr('e.g. Silurveien 2 · Hall 3B', 'f.eks. Silurveien 2 · Sal 3B'))}">
          </label>
          <label class="field-label">${esc(tr('Seat / Desk', 'Plass / Pult'))}
            <input type="text" id="el-seat" name="seat" maxlength="40" value="${esc(prefill.seat || '')}" placeholder="${esc(tr('e.g. B-14', 'f.eks. B-14'))}">
          </label>
          <label class="field-label">${esc(tr('Candidate #', 'Kandidatnr'))}
            <input type="text" id="el-cand" name="candidateNo" maxlength="28" value="${esc(prefill.candidateNo || '')}" placeholder="${esc(tr('e.g. 4821', 'f.eks. 4821'))}">
          </label>
          <label class="field-label">${esc(tr('Flow / Exam type', 'Eksamensform / Flow'))}
            <input type="text" id="el-flow" name="flowType" maxlength="24" value="${esc(prefill.flowType || '')}" placeholder="${esc(tr('e.g. FLOWlock, FLOWmulti', 'f.eks. FLOWlock, FLOWmulti'))}">
          </label>
          <label class="field-label">${esc(tr('Date', 'Dato'))}
            <input type="text" id="el-date" name="dateText" maxlength="60" value="${esc(prefill.dateText || '')}" placeholder="${esc(tr('e.g. Dec 8 / 08.12.2026', 'f.eks. 8. des / 08.12.2026'))}">
          </label>
          <label class="field-label">${esc(tr('Time', 'Tid'))}
            <input type="text" id="el-time" name="timeText" maxlength="40" value="${esc(prefill.timeText || '')}" placeholder="${esc(tr('e.g. 09:00–12:00', 'f.eks. 09:00–12:00'))}">
          </label>
          <label class="field-label el-span-2">${esc(tr('Allowed aids', 'Tillatte hjelpemidler'))}
            <input type="text" id="el-aids" name="aids" maxlength="120" value="${esc(prefill.aids || '')}" placeholder="${esc(tr('e.g. Non-programmable calculator, bilingual dictionary', 'f.eks. Ikke-programmerbar kalkulator, tospråklig ordbok'))}">
          </label>
          <label class="field-label el-span-2">${esc(tr('Direct WISEflow / Inspera URL', 'Direkte WISEflow- / Inspera-lenke'))} <small class="muted">${esc(tr('(optional — HTTPS university/exam portal)', '(valgfritt — HTTPS-lenke til eksamensportal)'))}</small>
            <input type="url" id="el-url" name="url" maxlength="420" value="${esc(prefill.url || '')}" placeholder="https://europe.wiseflow.net/participant/flow/…">
          </label>
          <input type="hidden" id="el-title-hidden" value="${esc(prefill.title || '')}">
        </div>

        <p class="el-form-err" id="el-form-err" role="alert" hidden></p>

        <div class="el-modal-foot">
          <div>
            ${existingKey ? `<button type="button" class="ghost-btn el-btn-delete" id="el-delete-btn">${esc(tr('Delete', 'Slett'))}</button>` : ''}
          </div>
          <div class="row-actions" style="gap:8px">
            <button type="button" class="ghost-btn" id="el-cancel-btn">${esc(tr('Cancel', 'Avbryt'))}</button>
            <button type="submit" class="primary-btn" id="el-save-btn">${uiIco('check', { size: 13 })} ${esc(tr('Mark Verified Now', 'Lagre og bekreft nå'))}</button>
          </div>
        </div>
      </form>
    `;

    const form = dlg.querySelector('#exam-logistics-form');
    const pasteBox = dlg.querySelector('#el-paste-box');
    const pasteStatus = dlg.querySelector('#el-paste-status');
    const errEl = dlg.querySelector('#el-form-err');
    const fields = {
      courseCode: dlg.querySelector('#el-code'),
      platform: dlg.querySelector('#el-platform'),
      location: dlg.querySelector('#el-location'),
      seat: dlg.querySelector('#el-seat'),
      candidateNo: dlg.querySelector('#el-cand'),
      flowType: dlg.querySelector('#el-flow'),
      dateText: dlg.querySelector('#el-date'),
      timeText: dlg.querySelector('#el-time'),
      aids: dlg.querySelector('#el-aids'),
      url: dlg.querySelector('#el-url'),
      title: dlg.querySelector('#el-title-hidden'),
    };
    activeExamLogisticsModalState = {
      readDraft: () => ({
        existingKey,
        courseCode: fields.courseCode?.value || '',
        platform: fields.platform?.value || initPlatform,
        location: fields.location?.value || '',
        seat: fields.seat?.value || '',
        candidateNo: fields.candidateNo?.value || '',
        flowType: fields.flowType?.value || '',
        dateText: fields.dateText?.value || '',
        timeText: fields.timeText?.value || '',
        aids: fields.aids?.value || '',
        url: fields.url?.value || '',
        title: fields.title?.value || '',
        _pasteText: pasteBox?.value || '',
        _skipFocus: true,
      }),
    };

    const runAutoFill = (rawInput) => {
      const parsed = parseExamLogisticsPaste(rawInput);
      const labelMap = {
        courseCode: tr('Course', 'Emne'),
        platform: tr('Platform', 'Plattform'),
        location: tr('Room', 'Rom'),
        seat: tr('Seat', 'Plass'),
        candidateNo: tr('Candidate #', 'Kand.nr'),
        flowType: tr('Flow', 'Type'),
        dateText: tr('Date', 'Dato'),
        timeText: tr('Time', 'Tid'),
        aids: tr('Aids', 'Hjelpemidler'),
        url: tr('Link', 'Lenke'),
      };
      const filledLabels = [];
      for (const [k, label] of Object.entries(labelMap)) {
        if (!parsed[k]) continue;
        // Preserve pre-selected course code if already filled unless empty
        if (k === 'courseCode' && fields.courseCode.value.trim()) continue;
        fields[k].value = parsed[k];
        filledLabels.push(label);
      }
      if (filledLabels.length) {
        pasteStatus.textContent = tr(
          `Auto-filled ${filledLabels.length} field${filledLabels.length === 1 ? '' : 's'}: ${filledLabels.join(', ')}`,
          `Fylte ut ${filledLabels.length} ${filledLabels.length === 1 ? 'felt' : 'felt'}: ${filledLabels.join(', ')}`
        );
      } else if (String(rawInput || '').trim().length >= 8) {
        pasteStatus.textContent = tr(
          'No labeled room/seat fields detected yet — edit fields below directly.',
          'Fant ingen merkede rom-/plassfelt ennå — fyll inn feltene under direkte.'
        );
      } else {
        pasteStatus.textContent = '';
      }
    };

    pasteBox?.addEventListener('paste', (ev) => {
      const clip = ev.clipboardData?.getData('text') || '';
      if (clip) {
        setTimeout(() => runAutoFill(pasteBox.value || clip), 0);
      }
    });
    pasteBox?.addEventListener('input', () => {
      if (pasteBox.value.trim().length >= 8) runAutoFill(pasteBox.value);
      else pasteStatus.textContent = '';
    });
    dlg.querySelector('#el-parse-btn')?.addEventListener('click', () => {
      runAutoFill(pasteBox.value);
    });

    const refreshCurrentStrips = () => {
      if (currentView === 'home') renderHome();
      else if (currentView === 'exams') renderExamsHub();
    };

    dlg.querySelector('#el-close-x')?.addEventListener('click', () => dlg.close());
    dlg.querySelector('#el-cancel-btn')?.addEventListener('click', () => dlg.close());
    dlg.querySelector('#el-delete-btn')?.addEventListener('click', () => {
      if (existingKey) {
        deleteManualExamLogistics(existingKey);
        dlg.close();
        refreshCurrentStrips();
        toast(tr('Exam logistics removed.', 'Eksamensdetaljer fjernet.'));
      }
    });

    form?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      errEl.hidden = true;
      const rawUrl = fields.url.value.trim();
      const cleanedUrl = rawUrl ? sanitizeExamPortalUrl(rawUrl) : '';
      if (rawUrl && !cleanedUrl) {
        errEl.textContent = tr(
          'Direct URL must be an HTTPS WISEflow, Inspera, Studentweb, or university portal link.',
          'Direktelenken må være en HTTPS-lenke til WISEflow, Inspera, Studentweb eller universitetets portal.'
        );
        errEl.hidden = false;
        fields.url.focus();
        return;
      }
      const codeVal = fields.courseCode.value.trim();
      const titleVal = fields.title.value.trim();
      if (!codeVal && !titleVal) {
        errEl.textContent = tr('Enter a course code (e.g. EXC 3420).', 'Skriv inn en emnekode (f.eks. EXC 3420).');
        errEl.hidden = false;
        fields.courseCode.focus();
        return;
      }
      const hasLogisticsDetail = Boolean(
        fields.location.value.trim()
        || fields.seat.value.trim()
        || fields.candidateNo.value.trim()
        || fields.timeText.value.trim()
        || fields.dateText.value.trim()
      );
      if (!hasLogisticsDetail) {
        errEl.textContent = tr(
          'Add at least one exam detail (location/room, seat, candidate #, date, or time).',
          'Legg til minst én eksamensdetalj (sted/rom, plass, kandidatnr, dato eller tid).'
        );
        errEl.hidden = false;
        fields.location.focus();
        return;
      }
      const nextEntry = {
        courseCode: codeVal,
        title: titleVal,
        platform: fields.platform.value,
        flowType: fields.flowType.value.trim(),
        dateText: fields.dateText.value.trim(),
        timeText: fields.timeText.value.trim(),
        location: fields.location.value.trim(),
        seat: fields.seat.value.trim(),
        candidateNo: fields.candidateNo.value.trim(),
        aids: fields.aids.value.trim(),
        url: cleanedUrl,
        syncedAt: new Date().toISOString(),
      };
      const newKey = examLogisticsKey(nextEntry);
      if (existingKey && newKey && existingKey !== newKey) {
        deleteManualExamLogistics(existingKey);
      }
      const saved = saveManualExamLogistics(nextEntry);
      if (!saved) {
        errEl.textContent = tr(
          'Could not save exam logistics. Check your fields and try again.',
          'Kunne ikke lagre eksamensdetaljer. Sjekk feltene og prøv igjen.'
        );
        errEl.hidden = false;
        return;
      }
      dlg.close();
      refreshCurrentStrips();
      toast(tr('Exam logistics saved & marked verified just now.', 'Eksamensdetaljer lagret og bekreftet nå.'));
    });

    if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', '');
    }
    if (!prefill._skipFocus) {
      setTimeout(() => {
        if (!existingKey && pasteBox) pasteBox.focus();
        else fields.location?.focus();
      }, 20);
    }
  }

  function renderHome() {
    ensureExamCountdownTicker();
    ensureHomeDbhReady();
    syncSettingsRows();
    window.StudyRunner?.syncGlobalResumeUi?.();
    const schoolCfg = getUserSchoolConfig();
    const activeTrack = window.StudyMajorTracks?.getMajorTrack?.(
      isPublicProfileVal(schoolCfg.name) ? schoolCfg.name : '',
      isPublicProfileVal(schoolCfg.major) ? schoolCfg.major : ''
    ) || null;
    const heroMajorPillHtml = renderHeroMajorPillHtml(schoolCfg);
    document.getElementById('home-metrics-strip').hidden = isStaticWeb && !boot.analytics.totalAttempts;
    const fvtBar = document.getElementById('first-visit-tour-bar');
    if (fvtBar) {
      let dismissed = false;
      try { dismissed = localStorage.getItem('study-os-welcome-dismissed-v1') === '1'; } catch {}
      const showTourBar = isStaticWeb
        && !dismissed
        && !boot.analytics.totalAttempts
        && !window.StudyCommunity?.isSignedIn?.();
      fvtBar.hidden = !showTourBar;
      const dismissBtn = document.getElementById('fvt-dismiss-btn');
      if (dismissBtn && !dismissBtn.dataset.bound) {
        dismissBtn.dataset.bound = '1';
        dismissBtn.addEventListener('click', () => {
          try { localStorage.setItem('study-os-welcome-dismissed-v1', '1'); } catch {}
          fvtBar.hidden = true;
        });
      }
      const openBtn = document.getElementById('fvt-open-btn');
      if (openBtn && !openBtn.dataset.bound) {
        openBtn.dataset.bound = '1';
        openBtn.addEventListener('click', () => {
          try { localStorage.setItem('study-os-welcome-dismissed-v1', '1'); } catch {}
        });
      }
    }
    // 1. Paused Run / Exam Banner (always pinned at the very top of Home)
    const paused = window.StudyRunner.getRun();
    const resumeEl = document.getElementById('resume-banner');
    if (paused) {
      document.documentElement.classList.add('has-resume-banner');
      resumeEl.hidden = false;
      resumeEl.innerHTML = renderResumeBannerHtml(paused, 'btn-resume-paused', 'btn-discard-paused');
      document.getElementById('btn-resume-paused').onclick = () => window.StudyRunner.resumePausedRun();
      document.getElementById('btn-discard-paused').onclick = () => {
        if (window.StudyRunner.discardPausedRun?.()) renderHome();
      };
    } else {
      document.documentElement.classList.remove('has-resume-banner');
      resumeEl.hidden = true;
    }

    // 2. Zero-Decision-Fatigue Google Calendar Hero (circadian difficulty runs automatically in the background)
    const heroEl = document.getElementById('up-next-hero');
    const qState = getScheduledQueueState();
    const primary = qState.queue[0] || null;
    const nextStrip = qState.queue.slice(1, 5);

    if (primary && describeScheduledBlock(primary).canLaunch) {
      const pMeta = describeScheduledBlock(primary);
      const cMeta = pMeta.course;
      const isDebt = pMeta.st.isDebt;
      const isLive = pMeta.st.timingState === 'live_now';
      const debtBannerHtml = qState.debtBlocks.length
        ? `<div class="sched-debt-banner">
            <div class="sched-debt-banner-left">
              <span class="badge debt">STUDY DEBT</span>
              <strong>${qState.debtBlocks.length} overdue ${qState.debtBlocks.length === 1 ? 'block' : 'blocks'} (+${esc(formatDurationShort(qState.debtMinutes))} rolled over)</strong>
              <span class="muted">Missed blocks stack here until cleared — complete upcoming blocks early to avoid debt.</span>
            </div>
            <div class="row-actions" style="gap:6px;flex-shrink:0">
              <button type="button" class="ghost-btn" id="btn-hero-forgive-debt" style="padding:4px 10px;font-size:12px" title="Dismiss all overdue blocks without losing your future plan">Forgive all</button>
              <button type="button" class="ghost-btn" id="btn-hero-open-sched-debt" style="padding:4px 10px;font-size:12px">Manage →</button>
            </div>
          </div>`
        : '';

      const whenBadge = isDebt
        ? `<span class="badge debt">${esc(pMeta.whenLabel)}</span>`
        : isLive
        ? `<span class="badge live">${esc(pMeta.whenLabel)}</span>`
        : `<span class="badge">${esc(pMeta.whenLabel)}</span>`;
      const coursePill = cMeta
        ? `<span class="sched-course-pill" style="--sched-accent:${esc(cMeta.color)}"><i aria-hidden="true"></i><b>${esc(cMeta.code)}</b> ${esc(cMeta.shortTitle || cMeta.title)}</span>`
        : '';
      const title = homeBlockTitle(pMeta.topicLabel, cMeta);

      heroEl.innerHTML = `
        ${debtBannerHtml}
        <div class="hero-queue-card ${isDebt ? 'is-debt' : isLive ? 'is-live' : ''}" id="hero-active-block" role="button" tabindex="0" style="--sched-accent:${esc(cMeta?.color || 'var(--accent)')}">
          <div class="hero-queue-main">
            <div class="hero-queue-pills">
              ${whenBadge}
              ${coursePill}
              ${homeBlockDifficulty(pMeta.dlpfc.tier)}
              ${primary.location ? `<span class="badge">${esc(primary.location)}</span>` : ''}
            </div>
            <h1 class="hero-title" data-sched-topic-for="${esc(primary.eventId)}" style="margin:6px 0 4px">${esc(title)}</h1>
            <div class="hero-queue-sub">
              <span class="sched-count-pill" data-sched-count-for="${esc(primary.eventId)}">${esc(pMeta.queueLabel)}</span>
            </div>
          </div>
          <div class="hero-queue-side">
            <span class="hero-queue-go">${isDebt ? 'Clear debt →' : isLive ? 'Open live run →' : 'Open run →'}</span>
            <div class="hero-queue-tools">
              <button type="button" class="ghost-btn sched-tool-btn" id="btn-hero-swap" title="Swap to an alternative related playlist at the same difficulty tier">${uiIco('refresh', { size: 13 })} Swap</button>
              <button type="button" class="ghost-btn sched-tool-btn" id="btn-hero-mark-done" title="${isDebt ? 'Mark overdue block completed' : 'Mark completed ahead of schedule'}">${uiIco('check', { size: 13 })} ${isDebt ? 'Clear' : 'Done'}</button>
              ${cMeta ? `<button type="button" class="ghost-btn sched-tool-btn" id="btn-hero-ref">${esc(cMeta.shortTitle)} Ref</button>` : ''}
              <button type="button" class="ghost-btn sched-tool-btn" id="btn-hero-sched">Schedule</button>
              ${isStaticWeb ? biSyncHeroButtonHtml() : ''}
            </div>
          </div>
        </div>
        ${
          nextStrip.length
            ? `<div class="schedule-strip">
                ${nextStrip
                  .map((b) => {
                    const m = describeScheduledBlock(b);
                    const bc = m.course;
                    return `<div class="sched-mini is-clickable ${m.st.isDebt ? 'is-debt' : ''}" data-launch-event="${esc(b.eventId)}" role="button" tabindex="0" style="--sched-accent:${esc(bc?.color || 'var(--accent)')}" title="Click to launch this block immediately (you can complete upcoming blocks early)">
                      <div class="sched-mini-top">
                        <div class="sched-mini-badges">
                          ${bc ? `<span class="sched-course-pill compact" style="--sched-accent:${esc(bc.color)}"><i aria-hidden="true"></i><b>${esc(bc.code)}</b> ${esc(bc.shortTitle || '')}</span>` : ''}
                          ${homeBlockDifficulty(m.dlpfc.tier)}
                        </div>
                        <div class="sched-mini-actions">
                          <button type="button" class="sched-swap-btn" data-swap-event="${esc(b.eventId)}" title="Swap to an alternative playlist (same difficulty tier)" aria-label="Swap to alternative playlist">${uiIco('refresh', { size: 13 })}</button>
                          <button type="button" class="sched-check-btn" data-mark-done-event="${esc(b.eventId)}" title="${m.st.isDebt ? 'Mark overdue debt cleared' : 'Mark completed early'}" aria-label="Mark block completed">${uiIco('check', { size: 13 })}</button>
                        </div>
                      </div>
                      <strong class="sched-mini-title" data-sched-topic-for="${esc(b.eventId)}">${esc(homeBlockTitle(m.topicLabel, bc))}</strong>
                      <div class="sched-mini-foot">
                        <small class="${m.st.isDebt ? 'sched-when-debt' : 'muted'}">${esc(m.whenLabel)}</small>
                        <small class="sched-mini-go"><span data-sched-count-for="${esc(b.eventId)}">${esc(m.queueLabel)}</span> <span class="sched-arrow" aria-hidden="true">→</span></small>
                      </div>
                    </div>`;
                  })
                  .join('')}
              </div>`
            : ''
        }
      `;

      const heroBlockEl = document.getElementById('hero-active-block');
      heroBlockEl?.addEventListener('click', (ev) => {
        if (ev.target.closest('button, a')) return;
        launchCalendarBlock(primary);
      });
      heroBlockEl?.addEventListener('keydown', (ev) => {
        if ((ev.key === 'Enter' || ev.key === ' ') && !ev.target.closest('button, a')) {
          ev.preventDefault();
          launchCalendarBlock(primary);
        }
      });
      document.getElementById('btn-hero-swap')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        swapScheduledBlockPlaylist(primary);
      });
      document.getElementById('btn-hero-mark-done')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setScheduleBlockCompleted(primary.eventId, true, primary, 'manual');
      });
      document.getElementById('btn-hero-ref')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (cMeta) openReferenceDrawer(cMeta);
      });
      document.getElementById('btn-hero-sched')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        navigate('schedule');
      });
      document.getElementById('btn-hero-forgive-debt')?.addEventListener('click', () => {
        dismissScheduleDebt(qState.debtBlocks.map((b) => b.eventId));
      });
      document.getElementById('btn-hero-open-sched-debt')?.addEventListener('click', () => navigate('schedule'));
      document.getElementById('btn-web-bi-sync')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openBiSyncHub();
      });

      heroEl.querySelectorAll('[data-swap-event]').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const blk = (boot.calendar?.blocks || []).find((x) => x.eventId === btn.dataset.swapEvent);
          if (blk) swapScheduledBlockPlaylist(blk);
        });
      });
      heroEl.querySelectorAll('[data-mark-done-event]').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const blk = (boot.calendar?.blocks || []).find((x) => x.eventId === btn.dataset.markDoneEvent);
          if (blk) setScheduleBlockCompleted(blk.eventId, true, blk, 'manual');
        });
      });
      heroEl.querySelectorAll('[data-launch-event]').forEach((card) => {
        const launch = () => {
          const blk = (boot.calendar?.blocks || []).find((x) => x.eventId === card.dataset.launchEvent);
          if (blk) launchCalendarBlock(blk);
        };
        card.addEventListener('click', (ev) => {
          if (ev.target.closest('button, a')) return;
          launch();
        });
        card.addEventListener('keydown', (ev) => {
          if ((ev.key === 'Enter' || ev.key === ' ') && !ev.target.closest('button, a')) {
            ev.preventDefault();
            launch();
          }
        });
      });

      // Lazily hydrate exact task counts + topics from course banks so cards never show "0 queued"
      hydrateVisibleScheduledBlocks([primary, ...nextStrip]).catch(() => {});
    } else if (isStaticWeb) {
      const activeCatalog = boot.catalog.filter((c) => !isCourseInMaintenanceForUser(c.courseId));
      const questionCount = activeCatalog.reduce((count, c) => count + c.questionCount, 0);
      const nextExam = [...activeCatalog]
        .map((c) => {
          const targetMs = examTargetMs(c.examInfo);
          const durMs = Math.max(60, Number(c.examInfo?.durationMinutes || 180)) * 60_000;
          return { c, targetMs, endMs: Number.isFinite(targetMs) ? targetMs + durMs : NaN, days: daysUntilDateStr(c.examInfo?.date) };
        })
        .filter((x) => Number.isFinite(x.endMs) && x.endMs > Date.now())
        .sort((x, y) => x.targetMs - y.targetMs)[0];
      const scheduledCatalog = activeCatalog.filter((c) => getExamLifecycle(c.examInfo).status !== 'unscheduled');
      const completedCatalogCount = scheduledCatalog.filter((c) => getExamLifecycle(c.examInfo).status === 'completed').length;
      const upcomingCatalogCount = Math.max(0, activeCatalog.length - completedCatalogCount);
      const allTermExamsComplete = scheduledCatalog.length > 0 && completedCatalogCount === scheduledCatalog.length;
      const subjectSummaryLabel = allTermExamsComplete
        ? tr(`0 upcoming exams · ${completedCatalogCount} completed subjects`, `0 kommende eksamener · ${completedCatalogCount} fullførte emner`)
        : completedCatalogCount > 0
        ? tr(`${upcomingCatalogCount} upcoming · ${completedCatalogCount} completed`, `${upcomingCatalogCount} kommende · ${completedCatalogCount} fullførte`)
        : tr(`${activeCatalog.length} active subjects`, `${activeCatalog.length} aktive emner`);
      const doneTermLabel = scheduledCatalog[0]?.semester || tr('Current term', 'Dette semesteret');
      const nextTermLabel = deriveNextTermLabel();
      const nextExamTip = nextExam ? formatExamHoverTip(nextExam.c.examInfo, nextExam.targetMs) : '';
      const nextExamChip = nextExam
        ? `<button type="button" class="hero-exam-chip exam-tip-host exam-tip-left" id="btn-hero-next-exam" data-no-i18n data-exam-tip="${esc(nextExamTip)}" aria-label="${esc(nextExamTip)}">
             <span class="hero-exam-dot" style="background:${esc(nextExam.c.color)}"></span>
             <span>${esc(tr('Next exam', 'Neste eksamen'))} · <b>${esc(nextExam.c.code)}</b> ${esc(tr('in', 'om'))} <b class="exam-countdown-live" data-exam-target-ms="${nextExam.targetMs}" data-exam-countdown-mode="hero">${esc(formatExamCountdown(nextExam.targetMs, 'hero'))}</b></span>
             <span aria-hidden="true">→</span>
           </button>`
        : allTermExamsComplete
        ? `<button type="button" class="hero-exam-chip is-semester-done" id="btn-hero-next-term" data-no-i18n title="${esc(tr(`All ${doneTermLabel} exams completed — jump to ${nextTermLabel} subjects & books`, `Alle eksamener i ${doneTermLabel} fullført — hopp til ${nextTermLabel}-emner og pensum`))}">
             ${uiIco('check', { size: 12 })}
             <span><b>${esc(doneTermLabel)}</b> ${esc(tr('done', 'fullført'))} · ${esc(tr('Prep', 'Forbered'))} <b>${esc(nextTermLabel)}</b></span>
             <span aria-hidden="true">→</span>
           </button>`
        : '';
      const formattedQuestionCount = questionCount.toLocaleString(uiLocale());
      heroEl.innerHTML = `
        <div class="hero-top">
          <div style="flex:1;min-width:240px">
            <div class="hero-meta-chips">
              ${nextExamChip}
              ${heroMajorPillHtml}
            </div>
            <span class="eyebrow">Study-OS · Free BI Oslo &amp; Norway Canvas Workspace</span>
            <h1 class="hero-title">Study by subject</h1>
            <p class="muted" data-no-i18n style="margin:0">${esc(tr(
              `${subjectSummaryLabel} · ${formattedQuestionCount} practice questions · ${(boot.references || []).length} formula sheets · WISEflow mocks & Canvas sync`,
              `${subjectSummaryLabel} · ${formattedQuestionCount} øvingsoppgaver · ${(boot.references || []).length} formelark · WISEflow-prøver og Canvas-synk`
            ))}</p>
          </div>
          <div class="row-actions home-hero-actions">
            <button type="button" class="primary-btn" id="btn-web-quick-5m" title="Start a fast 5-minute sprint (3 quick questions) right now">Quick 5m</button>
            ${biSyncHeroButtonHtml()}
            <button type="button" class="ghost-btn home-guide-btn" id="btn-web-tour">${uiIco('play', { size: 12 })} Guide</button>
          </div>
        </div>`;
      const heroNextTermBtn = document.getElementById('btn-hero-next-term');
      if (heroNextTermBtn) {
        heroNextTermBtn.onclick = () => {
          const target = document.getElementById('synced-courses-section');
          const roadmap = document.getElementById('major-roadmap-section');
          const el = (target && !target.hidden) ? target : (roadmap && !roadmap.hidden ? roadmap : null);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          else openBiSyncHub();
        };
      }
      document.getElementById('btn-web-quick-5m').onclick = async () => {
        try { window.StudyWebTelemetry?.track?.('feature_use', 'quick_5m_start'); } catch {}
        const targetCourse = nextExam?.c
          || activeCatalog.find((c) => getExamLifecycle(c.examInfo).status !== 'completed')
          || activeCatalog[0];
        if (!targetCourse) { navigate('exams'); return; }
        const bank = await ensureCourseBank(targetCourse.courseId);
        const avail = (bank.questions || []).filter((q) => q.available !== false);
        const preferred = avail.filter((q) => {
          const st = getProgressRecord(q.id)?.status || 'not_started';
          return st !== 'done';
        });
        const pool = preferred.length >= 3 ? preferred : avail;
        // Favor quick-win MCQs / short problems on mobile for instant momentum
        const quickPool = [...pool].sort((a, b) => {
          const aQuick = a.kind === 'mcq' ? 0 : (a.pacing?.learning?.target || 10) <= 6 ? 1 : 2;
          const bQuick = b.kind === 'mcq' ? 0 : (b.pacing?.learning?.target || 10) <= 6 ? 1 : 2;
          return (aQuick - bQuick) || (Math.random() - 0.5);
        });
        const picked = quickPool.slice(0, 3);
        if (!picked.length) {
          navigate('course', { courseId: targetCourse.courseId });
          return;
        }
        window.StudyRunner.startRun({
          courseMeta: targetCourse,
          bank,
          questionIds: picked.map((q) => q.id),
          mode: 'practice',
          examStyle: 'guided',
          profile: 'learning',
        });
      };
      const startPr = document.getElementById('btn-web-start-practice');
      if (startPr) {
        startPr.onclick = () => {
          const targetCourse = nextExam?.c || activeCatalog[0];
          if (targetCourse) navigate('course', { courseId: targetCourse.courseId });
          else navigate('exams');
        };
      }
      const refsBtn = document.getElementById('btn-web-refs');
      if (refsBtn) refsBtn.onclick = () => navigate('references');
      const examsBtn = document.getElementById('btn-web-exams');
      if (examsBtn) examsBtn.onclick = () => navigate('exams');
      document.getElementById('btn-web-tour').onclick = () => openWorkspaceTour();
      document.getElementById('btn-web-bi-sync').onclick = () => openBiSyncHub();
      if (nextExam) {
        document.getElementById('btn-hero-next-exam').onclick = () => navigate('exams', { focusCourseId: nextExam.c.courseId });
      }
    } else {
      heroEl.innerHTML = `
        <div class="hero-top">
          <div style="min-width:0;max-width:100%">
            <div class="hero-meta-chips">${heroMajorPillHtml}</div>
            <span class="eyebrow">Ready to Practice</span>
            <h1 class="hero-title">Pick a course below, launch an Interleaved Run, or sync Google Calendar</h1>
            <p class="muted">Choose a subject or let Study-OS build a practice session from your question bank.</p>
          </div>
          <div class="row-actions">
            <button type="button" class="primary-btn btn-lg" id="btn-hero-smart">${
              homeDifficulty === '1' ? `Start Easy ${homeBlockMinutes}m` : homeDifficulty === '2' ? `Start Medium ${homeBlockMinutes}m` : homeDifficulty === '3' ? `Start Hard ${homeBlockMinutes}m` : `Start ${homeBlockMinutes}m Block`
            }</button>
            <button type="button" class="ghost-btn btn-lg" id="btn-hero-exams">Exam Simulator</button>
          </div>
        </div>
      `;
      document.getElementById('btn-hero-smart')?.addEventListener('click', () => {
        if (boot.catalog[0]) {
          const exactDiff = homeDifficulty === 'all' ? 0 : Number(homeDifficulty);
          const m = exactDiff === 3 ? 'high_dlpfc' : exactDiff === 2 ? 'med_dlpfc' : exactDiff === 1 ? 'low_dlpfc' : getResolvedFocusMode();
          launchSmartCourseRun(boot.catalog[0].courseId, homeBlockMinutes, 'learning', '', m, false, exactDiff);
        }
      });
      document.getElementById('btn-hero-exams')?.addEventListener('click', () => navigate('exams'));
    }

    heroEl.querySelectorAll('[data-focus-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setSessionFocusMode(btn.dataset.focusMode));
    });
    document.getElementById('hero-major-pill')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openMajorPickerDialog();
    });

    // 3. Global Metrics Strip
    const a = boot.analytics || {};
    const db = a.dlpfcBudget || {};
    const highMin = Number(db.todayHighMinutes || 0);
    const medMin = Number(db.todayMedMinutes || 0);
    const focusSwitches = Number(db.todayFocusSwitches || 0);
    const totalDue = Object.values(a.courseProgress || {}).reduce((s, c) => s + (c.dueFsrs || 0), 0);
    const totalRevisit = Object.values(a.courseProgress || {}).reduce((s, c) => s + (c.revisit || 0), 0);
    const totalDone = Object.values(a.courseProgress || {}).reduce((s, c) => s + (c.done || 0), 0);
    const totalItems = Object.values(a.courseProgress || {}).reduce((s, c) => s + (c.total || 0), 0);

    const showPrivateJournal = Boolean(window.StudyJournal?.isAvailable?.());
    document.getElementById('home-metrics-strip').innerHTML = `
      <div class="metric-tile" data-layout-budget>
        <small>High practice budget</small>
        <b>${(highMin / 60).toFixed(1)}h / 4.5h</b>
        <small>${Math.round(highMin)}m High · ${Math.round(medMin)}m Med</small>
      </div>
      <div class="metric-tile">
        <small>Mastery Completion</small>
        <b>${totalDone} / ${totalItems}</b>
        <small>${totalRevisit} revisit · ${totalDue} due FSRS</small>
      </div>
      <div class="metric-tile" data-layout-screen>
        <div class="row-between" style="gap:6px;margin:0">
          <small>Screen Time Today</small>
          ${showPrivateJournal ? '<button type="button" class="mini-tool-btn" id="btn-home-evening-debrief" title="Private E2E-encrypted Evening Debrief &amp; voice journal">Evening Debrief</button>' : ''}
        </div>
        <b id="home-screen-today-val">${esc(window.StudyUI.workClock?.getScreenStats?.()?.screenLabel || `${a.today?.totalActiveMinutes || 0}m`)}</b>
        <small>${a.today?.count || 0} Qs · <span id="home-offscreen-today-val">${esc(window.StudyUI.workClock?.getScreenStats?.()?.offScreenLabel || '0m')}</span> off-screen · ${focusSwitches} sw.</small>
      </div>
    `;
    document.getElementById('btn-home-evening-debrief')?.addEventListener('click', () => window.StudyJournal?.open?.());

    // 3B. Canvas-Archive Cookie-Session Strip & Fresh-Clone Onboarding
    renderCanvasBridgeStrip();

    // 3C. Synced Personal Canvas Courses (UiA, NHH, UiO, NTNU, extra electives, etc.)
    const syncedMeta = renderSyncedCoursesSection();

    // 4. Difficulty / DLPFC Picker + Duration Picker + Semester Filter + Courses Grid
    const diffWord = homeDifficultyLabels[Number(homeDifficulty)] || '';
    const diffSeg = document.getElementById('home-difficulty-seg');
    if (diffSeg) {
      diffSeg.querySelectorAll('[data-home-diff]').forEach((btn) => {
        const val = btn.dataset.homeDiff;
        const active = val === homeDifficulty;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.onclick = () => {
          if (homeDifficulty === val) return;
          homeDifficulty = val;
          try { localStorage.setItem('study-os-home-diff-v1', homeDifficulty); } catch {}
          renderHome();
        };
      });
    }
    const durSeg = document.getElementById('home-duration-seg');
    if (durSeg) {
      durSeg.querySelectorAll('[data-home-mins]').forEach((btn) => {
        const mins = Number(btn.dataset.homeMins);
        const active = mins === homeBlockMinutes;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.onclick = () => {
          if (homeBlockMinutes === mins) return;
          homeBlockMinutes = mins;
          try { localStorage.setItem('study-os-home-mins-v1', String(homeBlockMinutes)); } catch {}
          renderHome();
        };
      });
    }
    const primaryCtaLabel = diffWord ? `${diffWord} · ${homeBlockMinutes}m` : `Start ${homeBlockMinutes}m`;

    const semesters = [...new Set((boot.catalog || []).map((c) => c.semester).filter(Boolean))];
    const semSel = document.getElementById('home-semester-filter');
    if (semSel) {
      if (semesters.length > 1) {
        semSel.hidden = false;
        semSel.innerHTML =
          `<option value="all">All Semesters (${boot.catalog.length})</option>` +
          semesters.map((s) => `<option value="${esc(s)}" ${selectedSemester === s ? 'selected' : ''}>${esc(s)}</option>`).join('');
        semSel.onchange = () => {
          selectedSemester = semSel.value;
          renderHome();
        };
      } else {
        semSel.hidden = true;
      }
    }

    const trackCatalogIds = Array.isArray(activeTrack?.catalogCourseIds) ? activeTrack.catalogCourseIds : null;
    const isNonBiTrack = Boolean(activeTrack && trackCatalogIds && trackCatalogIds.length === 0);
    const isBiSubsetTrack = Boolean(
      activeTrack
      && trackCatalogIds
      && trackCatalogIds.length > 0
      && trackCatalogIds.length < (boot.catalog || []).length
    );
    const isBiFullTrack = Boolean(
      activeTrack
      && trackCatalogIds
      && trackCatalogIds.length >= (boot.catalog || []).length
    );

    let visibleCourses =
      selectedSemester === 'all' ? boot.catalog : boot.catalog.filter((c) => c.semester === selectedSemester);
    const isUpcomingSpringCourse = (c) => c?.termStage === 'upcoming_spring' || /^Spring\s+202[7-9]/i.test(String(c?.semester || ''));
    let upcomingSpringCourses = [];
    if (selectedSemester === 'all') {
      const currentTermCourses = visibleCourses.filter((c) => !isUpcomingSpringCourse(c));
      upcomingSpringCourses = visibleCourses.filter((c) => isUpcomingSpringCourse(c));
      if (currentTermCourses.length > 0) {
        visibleCourses = currentTermCourses;
      } else {
        upcomingSpringCourses = [];
      }
    }
    if (isBiSubsetTrack && !showAllMajorBanks) {
      const idSet = new Set(trackCatalogIds);
      visibleCourses = visibleCourses.filter((c) => idSet.has(c.courseId));
      upcomingSpringCourses = upcomingSpringCourses.filter((c) => idSet.has(c.courseId));
    }
    const nowHomeMs = Date.now();
    visibleCourses = [...visibleCourses].sort((aCourse, bCourse) => compareCoursesByExamLifecycle(aCourse, bCourse, nowHomeMs));
    const completedVisibleCourses = visibleCourses.filter((c) => getExamLifecycle(c.examInfo, nowHomeMs).status === 'completed');
    const allVisibleExamsDone = visibleCourses.length > 0 && completedVisibleCourses.length === visibleCourses.length;
    const activeVisibleCourses = completedVisibleCourses.length && hideCompletedHomeCourses && !allVisibleExamsDone
      ? visibleCourses.filter((c) => getExamLifecycle(c.examInfo, nowHomeMs).status !== 'completed')
      : visibleCourses;

    // 3D. Exam-Day Logistics Strip (auto-surfaces right below Home hero metrics strip only within 14d of exam or if logged)
    const metricsStripEl = document.getElementById('home-metrics-strip');
    let homeLogisticsEl = document.getElementById('home-exam-logistics-strip');
    if (!homeLogisticsEl && metricsStripEl) {
      homeLogisticsEl = document.createElement('section');
      homeLogisticsEl.id = 'home-exam-logistics-strip';
      homeLogisticsEl.className = 'exam-logistics-strip';
      homeLogisticsEl.hidden = true;
      homeLogisticsEl.setAttribute('aria-label', 'Exam-Day Logistics');
      metricsStripEl.after(homeLogisticsEl);
    }
    if (homeLogisticsEl) {
      renderExamLogisticsStrip(homeLogisticsEl, isNonBiTrack ? [] : visibleCourses);
    }

    const headingEl = document.getElementById('home-courses-heading-title');
    const headingRow = headingEl?.closest('.home-courses-heading');
    const headingParent = headingEl?.parentElement;
    let headingExtra = document.getElementById('home-courses-heading-extra');
    if (!headingExtra && headingParent) {
      headingParent.classList.add('home-courses-heading-left');
      headingExtra = document.createElement('span');
      headingExtra.id = 'home-courses-heading-extra';
      headingExtra.className = 'home-courses-heading-extra';
      headingParent.appendChild(headingExtra);
    }
    const controlsEl = headingRow?.querySelector('.home-course-controls') || null;
    const grid = document.getElementById('courses-grid');
    const roadmapSectionEl = document.getElementById('major-roadmap-section');
    const homeViewEl = document.getElementById('view-home');
    if (roadmapSectionEl && headingRow && grid && homeViewEl) {
      // Seamless semester rollover: once ALL exams in the current term finish, promote Next Semester above the completed archive!
      if (allVisibleExamsDone && !isNonBiTrack) {
        if (roadmapSectionEl.nextElementSibling !== headingRow) {
          homeViewEl.insertBefore(roadmapSectionEl, headingRow);
        }
      } else if (grid.nextElementSibling !== roadmapSectionEl) {
        grid.after(roadmapSectionEl);
      }
    }

    if (isNonBiTrack) {
      if (headingEl) headingEl.textContent = 'BI Oslo Built-in Practice Banks (Demo)';
      if (headingExtra) {
        headingExtra.innerHTML = `<button type="button" class="major-filter-link" id="btn-toggle-demo-banks">${showNonBiDemoBanks ? 'Hide demo banks ▴' : `Show ${(boot.catalog || []).length} demo banks ▾`}</button>`;
        headingExtra.querySelector('#btn-toggle-demo-banks')?.addEventListener('click', () => {
          showNonBiDemoBanks = !showNonBiDemoBanks;
          renderHome();
        });
      }
      grid.hidden = !showNonBiDemoBanks;
      if (controlsEl) controlsEl.hidden = !showNonBiDemoBanks;
      headingRow?.classList.toggle('is-collapsed-demo', !showNonBiDemoBanks);
    } else if (allVisibleExamsDone) {
      const doneTerm = visibleCourses[0]?.semester || 'Previous Semester';
      if (headingEl) headingEl.textContent = `Completed · ${doneTerm} (${visibleCourses.length}/${visibleCourses.length} exams done)`;
      if (headingExtra) {
        headingExtra.innerHTML = `<button type="button" class="major-filter-link" id="btn-toggle-archived-term">${showArchivedSemesterHome ? 'Hide completed term ▴' : `Show completed courses (${visibleCourses.length}) ▾`}</button>`;
        headingExtra.querySelector('#btn-toggle-archived-term')?.addEventListener('click', () => {
          showArchivedSemesterHome = !showArchivedSemesterHome;
          renderHome();
        });
      }
      grid.hidden = !showArchivedSemesterHome;
      if (controlsEl) controlsEl.hidden = !showArchivedSemesterHome;
      headingRow?.classList.toggle('is-collapsed-demo', !showArchivedSemesterHome);
    } else {
      grid.hidden = false;
      if (controlsEl) controlsEl.hidden = false;
      headingRow?.classList.remove('is-collapsed-demo');
      const extraPills = [];
      if (isBiSubsetTrack) {
        if (headingEl) headingEl.textContent = formatShortTrackHeading(activeTrack);
        const toggleLabel = showAllMajorBanks
          ? `Show only ${activeTrack.label || 'my track'} (${trackCatalogIds.length})`
          : `Show all ${(boot.catalog || []).length} banks`;
        extraPills.push(`<button type="button" class="major-filter-link" id="btn-toggle-all-banks">${esc(toggleLabel)}</button>`);
      } else if (isBiFullTrack) {
        if (headingEl) headingEl.textContent = formatShortTrackHeading(activeTrack);
      } else {
        if (headingEl) {
          headingEl.textContent = syncedMeta.count > 0
            ? (syncedMeta.isBiOrigin ? 'Core Practice Courses' : 'Practice Banks & Exam Prep')
            : 'Courses';
        }
      }
      if (completedVisibleCourses.length > 0) {
        extraPills.push(
          `<button type="button" class="major-filter-link" id="btn-toggle-done-exams">${hideCompletedHomeCourses ? `Show done exams (${completedVisibleCourses.length})` : `Hide done (${completedVisibleCourses.length})`}</button>`
        );
      }
      if (headingExtra) {
        headingExtra.innerHTML = extraPills.join(' ');
        headingExtra.querySelector('#btn-toggle-all-banks')?.addEventListener('click', () => {
          showAllMajorBanks = !showAllMajorBanks;
          renderHome();
        });
        headingExtra.querySelector('#btn-toggle-done-exams')?.addEventListener('click', () => {
          hideCompletedHomeCourses = !hideCompletedHomeCourses;
          try { localStorage.setItem(HIDE_DONE_EXAMS_KEY, hideCompletedHomeCourses ? '1' : '0'); } catch {}
          renderHome();
        });
      }
    }

    const renderCourseCardHtml = (c) => {
        const fullCp = a.courseProgress?.[c.courseId] || { total: c.questionCount, done: 0, revisit: 0, in_progress: 0, dueFsrs: 0 };
        const tierCp = homeDifficulty !== 'all' ? fullCp.byTier?.[homeDifficulty] : null;
        const fallbackTierTotal = homeDifficulty === '1'
          ? Number(c.lowDlpfcCount || 0)
          : homeDifficulty === '2'
          ? Number(c.medDlpfcCount || 0)
          : homeDifficulty === '3'
          ? Number(c.highDlpfcCount || 0)
          : Number(c.questionCount || 0);
        const cp = tierCp || (homeDifficulty !== 'all'
          ? { total: fallbackTierTotal, done: 0, revisit: 0, in_progress: 0, dueFsrs: 0 }
          : fullCp);
        const pct = cp.total ? Math.round((cp.done / cp.total) * 100) : 0;
        const daysLeft = daysUntilDateStr(c.examInfo?.date);
        const targetMs = examTargetMs(c.examInfo);
        const examLc = getExamLifecycle(c.examInfo, nowHomeMs);
        const isExamDone = examLc.status === 'completed';
        const loggedOfficial = isExamDone
          ? (window.StudyGradesMetrics?.getLoggedGradeForCourse?.(c.courseId, c.code) || null)
          : null;
        const officialGradeText = loggedOfficial?.grade
          ? (loggedOfficial.grade === 'PASS' ? 'Pass' : loggedOfficial.grade === 'FAIL' ? 'Fail' : loggedOfficial.grade)
          : '';
        const noItemsInDiff = homeDifficulty !== 'all' && cp.total === 0;
        const provMixHtml = '';
        const dbhFallbackCode = c.courseId === 'math-2588' || c.courseId === 'math2-1182'
          ? 'EBA1180'
          : c.courseId === 'stats-2904'
          ? 'EXC2904'
          : '';
        const dbhEntry = window.StudyMajorTracks?.getDbhEntry?.(
          c.code,
          '8241',
          dbhFallbackCode
        ) || null;
        const examTip = formatExamHoverTip(c.examInfo, targetMs, dbhEntry?.examFormat || c.examFormat);
        const isSpringPrep = isUpcomingSpringCourse(c);
        const examBadge = isExamDone
          ? (officialGradeText
              ? `<button type="button" class="badge good course-exam-done-pill is-clickable" data-open-official-grade="${esc(c.courseId)}" data-og-code="${esc(c.code)}" data-og-title="${esc(c.title)}" title="Official grade logged (${esc(officialGradeText)}) — click to view percentile or edit">${uiIco('check', { size: 11 })} Official ${esc(officialGradeText)}</button>`
              : `<span class="badge good course-exam-done-pill exam-tip-host" data-exam-tip="${esc(`Exam completed (${examLc.dateLabel || c.examInfo?.date || ''}) · Log your official grade once results arrive`)}" tabindex="0">${uiIco('check', { size: 11 })} Exam done${examLc.dateLabel ? ` · ${esc(examLc.dateLabel)}` : ''}</span>`)
          : isSpringPrep
          ? `<span class="badge spring-prep-pill">${esc(c.semester || 'Spring 2027')} · ${Number(c.questionCount || 0) >= 60 ? 'Full Syllabus' : 'Starter Pack'}</span>`
          : Number.isFinite(targetMs) && targetMs > nowHomeMs - 14400_000
          ? `<span class="badge exam-tip-host ${daysLeft !== null && daysLeft >= 0 && daysLeft <= 14 ? 'warn' : ''}" data-exam-tip="${esc(examTip)}" aria-label="${esc(examTip)}" tabindex="0"><span class="exam-countdown-live" data-exam-target-ms="${targetMs}" data-exam-countdown-mode="card">${esc(formatExamCountdown(targetMs, 'card'))}</span></span>`
          : '';
        const dbhPillHtml = dbhEntry
          ? renderDbhPillHtml(dbhEntry, {
              courseId: c.courseId,
              code: c.code,
              inst: '8241',
              name: c.title,
              school: 'BI Oslo',
            })
          : '';
        const examFmtPillHtml = renderExamFormatPillHtml(
          resolveExamFormatPill(c.examInfo, dbhEntry?.examFormat || c.examFormat || null)
        );
        const pensumSummary = window.StudyMajorTracks?.getPensumSummary?.('8241', c.code, dbhFallbackCode) || null;
        const pensumBtnHtml = renderPensumBtnHtml({
          summary: pensumSummary,
          inst: '8241',
          code: c.code,
          dbhCode: dbhFallbackCode || dbhEntry?.code || '',
          name: c.title,
          school: 'BI Oslo',
          termHint: c.semester || 'Current',
        });

        const maint = getCourseMaintenance(c.courseId);
        const maintLocked = Boolean(maint && !canBypassCourseMaintenance());
        const maintBadgeHtml = maint
          ? `<span class="badge maintenance" title="${esc(maint.eta)}">${maintLocked ? esc(maint.badge) : 'Maintenance · Admin'}</span>`
          : '';
        if (maintLocked) {
          return `<article class="course-card course-card-maintenance" style="--course-accent:${esc(c.color)}">
            <div>
              <div class="row-between" style="margin:0 0 8px">
                <span class="course-code-pill" style="--pill-color:${esc(c.color)}">${esc(c.code)}${semesters.length > 1 && c.semester ? ` · ${esc(c.semester)}` : ''}</span>
                <div class="row-actions">${maintBadgeHtml}${examBadge}</div>
              </div>
              <h3 class="course-card-title"><button type="button" class="course-card-title-btn" data-open-course="${esc(c.courseId)}">${esc(c.title)}</button></h3>
              <p class="muted course-maintenance-note">${esc(maint.shortNote)}</p>
              ${(dbhPillHtml || examFmtPillHtml) ? `<div class="course-dbh-row">${dbhPillHtml}${examFmtPillHtml}</div>` : ''}
            </div>
            <div class="course-actions">
              <button type="button" class="ghost-btn" disabled aria-disabled="true">${esc(maint.badge)}</button>
              <button type="button" class="ghost-btn" data-ref-course="${esc(c.courseId)}">Notes</button>
              ${pensumBtnHtml}
            </div>
          </article>`;
        }

        const primaryActionHtml = isExamDone
          ? `<button type="button" class="ghost-btn course-log-grade-btn" data-open-official-grade="${esc(c.courseId)}" data-og-code="${esc(c.code)}" data-og-title="${esc(c.title)}">${officialGradeText ? `Grade ${esc(officialGradeText)} · Stats` : 'Log grade'}</button>
             <button type="button" class="ghost-btn" data-smart-course="${esc(c.courseId)}" ${noItemsInDiff ? 'disabled' : ''}>Review</button>`
          : `<button type="button" class="${isSpringPrep ? 'ghost-btn' : 'primary-btn'}" data-smart-course="${esc(c.courseId)}" ${noItemsInDiff ? 'disabled' : ''}>${noItemsInDiff ? `No ${diffWord} Qs` : (isSpringPrep ? 'Preview 25m' : primaryCtaLabel)}</button>`;

        return `<article class="course-card${isExamDone ? ' course-card-exam-done' : ''}${isSpringPrep ? ' course-card-spring' : ''}" style="--course-accent:${esc(c.color)}">
          <div>
            <div class="row-between" style="margin:0 0 8px">
              <span class="course-code-pill" style="--pill-color:${esc(c.color)}">${esc(c.code)}${semesters.length > 1 && c.semester ? ` · ${esc(c.semester)}` : ''}</span>
              <div class="row-actions">${maintBadgeHtml}${examBadge}</div>
            </div>
            <h3 class="course-card-title"><button type="button" class="course-card-title-btn" data-open-course="${esc(c.courseId)}">${esc(c.title)}</button></h3>
            <div class="course-progress-wrap">
              <div class="course-bar"><div class="course-bar-fill" style="width:${pct}%;background:${esc(c.color)}"></div></div>
              <span class="course-pct">${pct}%</span>
            </div>
            <div class="course-stats-row">
              <span><b>${cp.done}</b>/${cp.total} ${diffWord ? `${diffWord.toLowerCase()} ` : ''}done</span>
              <span>· <b>${cp.revisit}</b> revisit</span>
              ${dbhPillHtml}
              ${examFmtPillHtml}
            </div>
            ${provMixHtml}
          </div>
          <div class="course-actions">
            ${primaryActionHtml}
            <button type="button" class="ghost-btn" data-open-course="${esc(c.courseId)}">${isStaticWeb ? 'Topics' : `All (${c.questionCount})`}</button>
            <button type="button" class="ghost-btn" data-exam-course="${esc(c.courseId)}">Exams</button>
            <button type="button" class="ghost-btn" data-ref-course="${esc(c.courseId)}">Notes</button>
            ${pensumBtnHtml}
          </div>
        </article>`;
      };

    grid.innerHTML = activeVisibleCourses.map(renderCourseCardHtml).join('');

    let springShelfEl = document.getElementById('spring-readiness-shelf');
    if (upcomingSpringCourses.length > 0 && !isNonBiTrack) {
      if (!springShelfEl) {
        springShelfEl = document.createElement('details');
        springShelfEl.id = 'spring-readiness-shelf';
        springShelfEl.className = 'spring-readiness-shelf';
        grid.after(springShelfEl);
      }
      if (allVisibleExamsDone) springShelfEl.open = true;
      const totalSpringQs = upcomingSpringCourses.reduce((sum, item) => sum + Number(item.questionCount || 0), 0);
      springShelfEl.hidden = false;
      springShelfEl.innerHTML = `
        <summary class="spring-readiness-summary">
          <div class="spring-readiness-title">
            <span class="badge spring-prep-pill">Spring 2027</span>
            <strong>Upcoming Semester Readiness (${upcomingSpringCourses.length} courses · ${totalSpringQs} starter drills)</strong>
          </div>
          <span class="muted spring-readiness-hint">Ready after Dec finals ▾</span>
        </summary>
        <div class="courses-grid spring-courses-grid">${upcomingSpringCourses.map(renderCourseCardHtml).join('')}</div>
      `;
    } else if (springShelfEl) {
      springShelfEl.hidden = true;
      springShelfEl.innerHTML = '';
    }

    const bindCourseCards = (container) => {
      if (!container) return;
      bindDbhPillClicks(container);
      bindPensumModalClicks(container);
      container.querySelectorAll('[data-open-official-grade]').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          window.StudyGradesMetrics?.openModalForCourse?.({
            courseId: btn.dataset.openOfficialGrade || '',
            code: btn.dataset.ogCode || '',
            inst: '8241',
            name: btn.dataset.ogTitle || '',
            school: 'BI Oslo',
          });
        });
      });
      container.querySelectorAll('[data-smart-course]').forEach((b) => {
        b.addEventListener('click', async () => {
          b.disabled = true;
          try {
            const exactDiff = homeDifficulty === 'all' ? 0 : Number(homeDifficulty);
            const m = exactDiff === 3 ? 'high_dlpfc' : exactDiff === 2 ? 'med_dlpfc' : exactDiff === 1 ? 'low_dlpfc' : getResolvedFocusMode();
            await launchSmartCourseRun(b.dataset.smartCourse, homeBlockMinutes, 'learning', '', m, false, exactDiff);
          } catch {
            toast('Could not load this course. Check your connection and try again.');
          } finally {
            b.disabled = false;
          }
        });
      });
      container.querySelectorAll('[data-deep-course]').forEach((b) => {
        b.addEventListener('click', () => navigate('course', { courseId: b.dataset.deepCourse, preset: 'high_dlpfc' }));
      });
      container.querySelectorAll('[data-exam-course]').forEach((b) => {
        b.addEventListener('click', () => navigate('exams', { focusCourseId: b.dataset.examCourse }));
      });
      container.querySelectorAll('[data-open-course]').forEach((b) => {
        b.addEventListener('click', () => navigate('course', { courseId: b.dataset.openCourse }));
        if (b.tagName !== 'BUTTON') {
          b.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              navigate('course', { courseId: b.dataset.openCourse });
            }
          });
        }
      });
      container.querySelectorAll('[data-ref-course]').forEach((b) => {
        b.addEventListener('click', () => {
          const cm = boot.catalog.find((x) => x.courseId === b.dataset.refCourse);
          if (cm) openReferenceDrawer(cm);
        });
      });
    };
    bindCourseCards(grid);
    if (springShelfEl && !springShelfEl.hidden) bindCourseCards(springShelfEl);

    // 4B. Pre-Semester & Upcoming Major Roadmap + Collaborative Cache Auto-Pull
    renderMajorRoadmap(schoolCfg, activeTrack);

    window.StudySets?.render?.();
  }

  function renderSyncedCoursesSection() {
    const section = document.getElementById('synced-courses-section');
    if (!section) return { count: 0, isBiOrigin: false };
    if (!isStaticWeb) {
      section.hidden = true;
      section.innerHTML = '';
      return { count: 0, isBiOrigin: false };
    }
    const snap = loadWebState().canvasSnapshot;
    const rawCourses = Array.isArray(snap?.courses) ? snap.courses : [];
    const catalogCanvasIds = new Set(
      (boot.catalog || []).map((c) => String(c.canvasId || c.courseId?.split('-').pop() || '')).filter(Boolean)
    );
    const catalogCodes = new Set(
      (boot.catalog || []).map((c) => normCourseCodeSafe(c.code)).filter(Boolean)
    );
    const schoolInfo = getSyncedSchoolInfo();
    const isBiOrigin = schoolInfo.origin === 'https://canvas.bi.no' || schoolInfo.origin === 'https://bi.instructure.com';
    const schoolInst = resolveDbhInstForSchool(schoolInfo.school, schoolInfo.origin);

    const syncedExtra = rawCourses.filter((c) => {
      if (!c || !c.name) return false;
      if (isProgramShellCourseSafe(c)) return false;
      const cid = String(c.id || '');
      const normCode = normCourseCodeSafe(c.code);
      if (isBiOrigin && cid && catalogCanvasIds.has(cid)) return false;
      if (isBiOrigin && normCode && catalogCodes.has(normCode)) return false;
      return true;
    });

    if (!syncedExtra.length) {
      section.hidden = true;
      section.innerHTML = '';
      return { count: 0, isBiOrigin };
    }

    if (!communityCacheLoaded && !communityCachePromise) {
      fetchCommunityDirectoryData(false);
    }
    const commAssets = buildCommunityAssetIndex(cachedCommunitySheets, cachedApprovedSets, cachedCommunityCourses);

    const nowMs = Date.now();
    const fmtShortDate = (isoStr) => {
      try {
        return new Date(isoStr).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' });
      } catch {
        return '';
      }
    };

    section.hidden = false;
    section.innerHTML = `
      <div class="synced-courses-head">
        <div class="synced-courses-head-left">
          <h2>Your synced courses</h2>
          ${schoolInfo.school ? `<span class="badge live">${esc(schoolInfo.school)}</span>` : ''}
          <span class="course-school-pill">${syncedExtra.length} Canvas course${syncedExtra.length === 1 ? '' : 's'}</span>
        </div>
        <div class="row-actions">
          <button type="button" class="ghost-btn" id="btn-synced-manage">Sync / Drop PDFs</button>
          <a class="ghost-btn" href="${esc(schoolInfo.origin)}/" target="_blank" rel="noopener">Open ${esc(schoolInfo.shortSchool || 'Canvas')} ↗</a>
        </div>
      </div>
      <div class="courses-grid">
        ${syncedExtra.map((c, idx) => {
          const validId = /^[1-9][0-9]{0,19}$/.test(String(c.id || ''));
          const courseOrigin = typeof c.url === 'string' && c.url.startsWith('https://')
            ? safeCanvasOrigin(c.url)
            : schoolInfo.origin;
          const courseUrl = validId ? `${courseOrigin}/courses/${c.id}` : `${courseOrigin}/`;
          const upcoming = (Array.isArray(c.assignments) ? c.assignments : [])
            .filter((a) => a && Number.isFinite(Date.parse(a.dueAt)) && Date.parse(a.dueAt) >= nowMs)
            .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
          const nextDue = upcoming[0] || null;
          const topics = Array.isArray(c.topics) ? c.topics.filter(Boolean) : [];
          const related = matchRelatedPracticeCourse(c);
          const mySets = window.StudySets?.getSetsForCourse?.(c.code || '', c.name || '') || [];
          const latestSet = mySets[0] || null;
          const accent = related?.color || '#0f766e';
          const codeLabel = c.code || (schoolInfo.shortSchool ? `${schoolInfo.shortSchool} Course` : 'Canvas Course');
          const courseInst = resolveDbhInstForSchool(schoolInfo.school, courseOrigin) || schoolInst;
          const dbhEntry = c.code ? (window.StudyMajorTracks?.getDbhEntry?.(c.code, courseInst) || null) : null;
          const matchedComm = commAssets.findMatchedCourse(c.code, { school: schoolInfo.school, canvasOrigin: courseOrigin });
          const matchedSheet = commAssets.findMatchedSheet(c.code, {
            courseKey: matchedComm?.courseKey || matchedComm?.id || '',
            school: schoolInfo.school,
            canvasOrigin: courseOrigin,
            fallbackCode: dbhEntry?.code || '',
          });
          const matchedApproved = commAssets.findMatchedApprovedSets(c.code, {
            courseKey: matchedComm?.courseKey || matchedComm?.id || '',
            school: schoolInfo.school,
            canvasOrigin: courseOrigin,
            fallbackCode: dbhEntry?.code || '',
          });
          const slugNow = canonicalSchoolSlug(schoolInfo.school, courseOrigin);
          const ncNow = normCourseCodeSafe(c.code);
          const assetHit = (matchedComm?.id && Object.hasOwn(lastSyncedMatchedAssets, matchedComm.id) && lastSyncedMatchedAssets[matchedComm.id])
            || (slugNow && ncNow && Object.hasOwn(lastSyncedMatchedAssets, `${slugNow}-${ncNow}`) && lastSyncedMatchedAssets[`${slugNow}-${ncNow}`])
            || (ncNow && Object.hasOwn(lastSyncedMatchedAssets, ncNow) && lastSyncedMatchedAssets[ncNow])
            || null;
          const mergedExamSource = {
            ...(matchedComm || {}),
            code: c.code || matchedComm?.code || dbhEntry?.code || '',
            school: schoolInfo.school || matchedComm?.school || '',
            canvasOrigin: courseOrigin,
            officialExamUrl: matchedComm?.officialExamUrl || c.officialExamUrl || assetHit?.officialExamUrl || '',
            examLinks: (Array.isArray(matchedComm?.examLinks) && matchedComm.examLinks.length) ? matchedComm.examLinks : c.examLinks,
            syllabusUrl: matchedComm?.syllabusUrl || c.syllabusUrl || '',
          };
          const examInfo = resolveCourseExamInfo(mergedExamSource, schoolInfo.school, courseOrigin);
          const examBlueprint = (matchedComm?.examBlueprint && Array.isArray(matchedComm.examBlueprint.topics) && matchedComm.examBlueprint.topics.length)
            ? matchedComm.examBlueprint
            : (assetHit?.examBlueprint && Array.isArray(assetHit.examBlueprint.topics) && assetHit.examBlueprint.topics.length)
              ? assetHit.examBlueprint
              : null;
          const examBlueprintStripHtml = examBlueprint
            ? (() => {
                const samples = Math.max(1, Number(examBlueprint.sampleCount || 1));
                const hrs = Math.round(((Number(examBlueprint.durationMin) || 180) / 60) * 10) / 10;
                const topStr = examBlueprint.topics.slice(0, 2).map((t) => `${t.name} ${Math.round(Number(t.weightPct) || 0)}%`).join(' · ');
                return `<div class="exam-blueprint-strip">
                  <span>Blueprint (${samples} paper${samples === 1 ? '' : 's'} · ${hrs}h): <b>${esc(topStr)}</b></span>
                  <button type="button" class="ghost-btn" style="padding:3px 8px;font-size:11.5px;flex-shrink:0" data-synced-blueprint="${idx}">Blueprint Drill →</button>
                </div>`;
              })()
            : '';
          const dbhPillHtml = dbhEntry
            ? renderDbhPillHtml(dbhEntry, {
                code: c.code || dbhEntry.code,
                inst: dbhEntry.inst || courseInst,
                name: c.name || dbhEntry.name,
                school: schoolInfo.school || dbhEntry.school,
              })
            : '';
          const examFmtPillHtml = renderExamFormatPillHtml(
            resolveExamFormatPill(
              c.examFormat || matchedComm?.examFormat || assetHit?.examFormat || related?.examInfo || c.examInfo || null,
              dbhEntry?.examFormat || null
            )
          );
          const syncedPensumCode = c.code || dbhEntry?.code || '';
          const syncedPensumSummary = syncedPensumCode
            ? (window.StudyMajorTracks?.getPensumSummary?.(dbhEntry?.inst || courseInst, syncedPensumCode) || null)
            : null;
          const syncedPensumBtnHtml = renderPensumBtnHtml({
            summary: syncedPensumSummary,
            inst: dbhEntry?.inst || courseInst,
            code: syncedPensumCode,
            dbhCode: dbhEntry?.code || '',
            name: c.name || dbhEntry?.name || '',
            school: schoolInfo.school || dbhEntry?.school || '',
            termHint: 'Current',
          });

          return `<article class="course-card synced-course-card" style="--course-accent:${esc(accent)}">
            <div>
              <div class="row-between" style="margin:0 0 8px;gap:6px">
                <span class="course-code-pill" style="--pill-color:${esc(accent)}">${esc(codeLabel)}</span>
                <div class="row-actions" style="gap:5px">
                  ${matchedComm?.verified ? `<span class="badge good">${uiIco('check', { size: 11 })} Verified</span>` : ''}
                  ${mySets.length ? `<span class="badge good">${mySets.length} set${mySets.length === 1 ? '' : 's'}</span>` : ''}
                  ${upcoming.length
                    ? `<span class="badge ${Date.parse(nextDue.dueAt) - nowMs <= 7 * 86_400_000 ? 'warn' : ''}">${upcoming.length} due</span>`
                    : `<span class="course-school-pill">${esc(schoolInfo.shortSchool || 'Canvas')}</span>`}
                </div>
              </div>
              <h3 class="course-card-title" style="cursor:default">${esc(c.name)}</h3>
              ${(dbhPillHtml || examFmtPillHtml) ? `<div class="course-dbh-row">${dbhPillHtml}${examFmtPillHtml}</div>` : ''}
              ${nextDue
                ? `<p class="synced-course-deadlines">Next: <strong>${esc(nextDue.name)}</strong> · ${esc(fmtShortDate(nextDue.dueAt))}</p>`
                : `<p class="synced-course-deadlines">Synced from ${esc(schoolInfo.school || 'Canvas')} · ${topics.length ? `${topics.length} module${topics.length === 1 ? '' : 's'}` : 'Ready for custom study sets'}</p>`}
              ${topics.length
                ? `<div class="community-course-topics">${topics.slice(0, 4).map((t) => `<span class="topic-mini-chip">${esc(t)}</span>`).join('')}${topics.length > 4 ? `<span class="topic-mini-chip">+${topics.length - 4}</span>` : ''}</div>`
                : ''}
              ${related
                ? `<div class="synced-match-strip">
                     <span>Shared bank: <b>${esc(related.shortTitle || related.title)}</b> (${related.questionCount} Qs)</span>
                     <div class="row-actions" style="gap:4px;flex-shrink:0">
                       <button type="button" class="ghost-btn" style="padding:3px 8px;font-size:11.5px" data-synced-practice="${esc(related.courseId)}">Bank</button>
                       <button type="button" class="ghost-btn" style="padding:3px 8px;font-size:11.5px" data-synced-notes="${esc(related.courseId)}">Notes</button>
                     </div>
                   </div>`
                : ''}
              ${examBlueprintStripHtml}
            </div>
            <div class="course-actions">
              ${latestSet
                ? `<button type="button" class="primary-btn" data-synced-launch-set="${esc(latestSet.id)}">Practice Set (${latestSet.questions.length} Qs) →</button>
                   <button type="button" class="ghost-btn" data-synced-gen="${idx}" title="Build a new custom study set for this course">+ Study Set</button>`
                : matchedApproved.length
                ? `<button type="button" class="primary-btn" data-synced-approved="${esc(matchedApproved[0].id)}">Practice (${Number(matchedApproved[0].questionCount || 0)} Qs) →</button>
                   <button type="button" class="ghost-btn" data-synced-gen="${idx}" title="Build a new custom study set for this course">+ Study Set</button>`
                : `<button type="button" class="primary-btn" data-synced-gen="${idx}">Build Study Set</button>`}
              ${matchedSheet
                ? `<button type="button" class="ghost-btn" data-synced-sheet="${esc(matchedSheet.courseKey)}">${matchedSheet.status === 'verified' ? `${uiIco('star', { size: 12 })} Ref Sheet` : 'Ref Sheet'}</button>`
                : ''}
              <button type="button" class="ghost-btn" data-synced-ai="${idx}">Ask Adamlite</button>
              ${syncedPensumBtnHtml}
              ${examInfo.url
                ? `<a class="ghost-btn" href="${esc(examInfo.url)}" target="_blank" rel="noopener" title="${esc(examInfo.tooltip)}">${uiIco('external', { size: 12 })} Past Exams${examInfo.count > 1 ? ` (${examInfo.count})` : ''}</a>`
                : ''}
              <button type="button" class="ghost-btn" data-synced-exam-pdf="${idx}" title="Parse a downloaded past-exam PDF privately in your browser">+ Exam PDF</button>
              <a class="ghost-btn" href="${esc(courseUrl)}" target="_blank" rel="noopener">Canvas ↗</a>
            </div>
          </article>`;
        }).join('')}
      </div>
    `;

    bindDbhPillClicks(section);
    bindPensumModalClicks(section);

    section.querySelector('#btn-synced-manage')?.addEventListener('click', () => openBiSyncHub());
    section.querySelectorAll('[data-synced-sheet]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigate('references', { refDoc: `comm:${btn.dataset.syncedSheet}` });
      });
    });
    section.querySelectorAll('[data-synced-approved]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = (cachedApprovedSets || []).find((s) => s.id === btn.dataset.syncedApproved);
        if (!found || !window.StudySets?.launchSet) return;
        const setPayload = {
          id: found.id,
          title: found.title,
          courseCode: found.code,
          courseTitle: found.courseTitle,
          school: found.school,
          modelLabel: 'Community Verified',
          questions: found.questions,
        };
        let toLaunch = setPayload;
        try {
          if (window.StudySets?.save) toLaunch = window.StudySets.save(setPayload, { sync: false });
        } catch {}
        window.StudySets.launchSet(toLaunch);
      });
    });
    section.querySelectorAll('[data-synced-launch-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const set = (window.StudySets?.list?.() || []).find((s) => s.id === btn.dataset.syncedLaunchSet);
        if (set) window.StudySets.launchSet(set);
      });
    });
    section.querySelectorAll('[data-synced-gen]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = syncedExtra[Number(btn.dataset.syncedGen)];
        if (!c || !window.StudySets?.openGenerator) return;
        const cOrigin = typeof c.url === 'string' && c.url.startsWith('https://') ? safeCanvasOrigin(c.url) : schoolInfo.origin;
        const mc = commAssets.findMatchedCourse(c.code, { school: schoolInfo.school, canvasOrigin: cOrigin });
        window.StudySets.openGenerator({
          courseCode: c.code || '',
          courseTitle: c.name || '',
          school: schoolInfo.school || '',
          topics: Array.isArray(c.topics) ? c.topics : [],
          blueprint: mc?.examBlueprint || null,
        });
      });
    });
    section.querySelectorAll('[data-synced-blueprint]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = syncedExtra[Number(btn.dataset.syncedBlueprint)];
        if (!c || !window.StudySets?.openGenerator) return;
        const cOrigin = typeof c.url === 'string' && c.url.startsWith('https://') ? safeCanvasOrigin(c.url) : schoolInfo.origin;
        const mc = commAssets.findMatchedCourse(c.code, { school: schoolInfo.school, canvasOrigin: cOrigin });
        const slugCur = canonicalSchoolSlug(schoolInfo.school, cOrigin);
        const ncCur = normCourseCodeSafe(c.code);
        const aHit = (mc?.id && Object.hasOwn(lastSyncedMatchedAssets, mc.id) && lastSyncedMatchedAssets[mc.id])
          || (slugCur && ncCur && Object.hasOwn(lastSyncedMatchedAssets, `${slugCur}-${ncCur}`) && lastSyncedMatchedAssets[`${slugCur}-${ncCur}`])
          || (ncCur && Object.hasOwn(lastSyncedMatchedAssets, ncCur) && lastSyncedMatchedAssets[ncCur])
          || null;
        window.StudySets.openGenerator({
          tab: 'gemini',
          courseCode: c.code || '',
          courseTitle: c.name || '',
          school: schoolInfo.school || '',
          topics: Array.isArray(c.topics) ? c.topics : [],
          blueprint: mc?.examBlueprint || aHit?.examBlueprint || null,
        });
      });
    });
    section.querySelectorAll('[data-synced-exam-pdf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = syncedExtra[Number(btn.dataset.syncedExamPdf)];
        if (!c || !window.StudySets?.openExamPdfImporter) return;
        window.StudySets.openExamPdfImporter({
          courseCode: c.code || '',
          courseTitle: c.name || '',
          school: schoolInfo.school || '',
          topics: Array.isArray(c.topics) ? c.topics : [],
        });
      });
    });
    section.querySelectorAll('[data-synced-practice]').forEach((btn) => {
      btn.addEventListener('click', () => navigate('course', { courseId: btn.dataset.syncedPractice }));
    });
    section.querySelectorAll('[data-synced-notes]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cm = boot.catalog.find((x) => x.courseId === btn.dataset.syncedNotes);
        if (cm) openReferenceDrawer(cm);
      });
    });
    section.querySelectorAll('[data-synced-ai]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = syncedExtra[Number(btn.dataset.syncedAi)];
        if (!c || !window.StudyAiTutor?.openForCourse) return;
        const upcomingNames = (Array.isArray(c.assignments) ? c.assignments : [])
          .filter((a) => a && Date.parse(a.dueAt) >= Date.now())
          .slice(0, 6)
          .map((a) => `${a.name} (due ${new Date(a.dueAt).toISOString().slice(0, 10)})`);
        window.StudyAiTutor.openForCourse({
          id: `canvas-${c.id}`,
          code: c.code || schoolInfo.shortSchool || 'Canvas',
          title: schoolInfo.school ? `${c.name} (${schoolInfo.school})` : c.name,
          topics: [
            ...(Array.isArray(c.topics) ? c.topics : []),
            ...upcomingNames.map((u) => `Upcoming deadline: ${u}`),
          ],
        });
      });
    });

    return { count: syncedExtra.length, isBiOrigin };
  }

  const LOVDATA_STATUTE_META = Object.freeze({
    emgl: { name: 'Eiendomsmeglingsloven', abbr: 'emgl.' },
    emgf: { name: 'Eiendomsmeglingsforskriften', abbr: 'emgf.' },
    avhl: { name: 'Avhendingslova', abbr: 'avhl.' },
    buofl: { name: 'Bustadoppføringslova', abbr: 'buofl.' },
    esl: { name: 'Eierseksjonsloven', abbr: 'esl.' },
    brl: { name: 'Burettslagslova', abbr: 'brl.' },
    tingl: { name: 'Tinglysingsloven', abbr: 'tingl.' },
    husll: { name: 'Husleieloven', abbr: 'husll.' },
    pbl: { name: 'Plan- og bygningsloven', abbr: 'pbl.' },
    odelsl: { name: 'Odelslova', abbr: 'odelsl.' },
    konsl: { name: 'Konsesjonsloven', abbr: 'konsl.' },
    tfl: { name: 'Tomtefestelova', abbr: 'tfl.' },
    grl: { name: 'Grunnloven', abbr: 'grl.' },
    avtl: { name: 'Avtaleloven', abbr: 'avtl.' },
    kjl: { name: 'Kjøpsloven', abbr: 'kjl.' },
    fkjl: { name: 'Forbrukerkjøpsloven', abbr: 'fkjl.' },
    hvtjl: { name: 'Håndverkertjenesteloven', abbr: 'hvtjl.' },
    gbl: { name: 'Gjeldsbrevlova', abbr: 'gbl.' },
    pantel: { name: 'Panteloven', abbr: 'pantel.' },
    deknl: { name: 'Dekningsloven', abbr: 'deknl.' },
    asl: { name: 'Aksjeloven', abbr: 'asl.' },
    asal: { name: 'Allmennaksjeloven', abbr: 'asal.' },
    sel: { name: 'Selskapsloven', abbr: 'sel.' },
    fal: { name: 'Finansavtaleloven', abbr: 'fal.' },
    vphl: { name: 'Verdipapirhandelloven', abbr: 'vphl.' },
    mfl: { name: 'Markedsføringsloven', abbr: 'mfl.' },
    krrl: { name: 'Konkurranseloven', abbr: 'krrl.' },
    skl: { name: 'Skadeserstatningsloven', abbr: 'skl.' },
    fl: { name: 'Foreldelsesloven', abbr: 'fl.' },
    rskl: { name: 'Regnskapsloven', abbr: 'rskl.' },
    bfl: { name: 'Bokføringsloven', abbr: 'bfl.' },
    revl: { name: 'Revisorloven', abbr: 'revl.' },
    sktl: { name: 'Skatteloven', abbr: 'sktl.' },
    sktfvl: { name: 'Skatteforvaltningsloven', abbr: 'sktfvl.' },
    mval: { name: 'Merverdiavgiftsloven', abbr: 'mval.' },
    hvitvl: { name: 'Hvitvaskingsloven', abbr: 'hvitvl.' },
    aml: { name: 'Arbeidsmiljøloven', abbr: 'aml.' },
    fvl: { name: 'Forvaltningsloven', abbr: 'fvl.' },
    offl: { name: 'Offentleglova', abbr: 'offl.' },
    strl: { name: 'Straffeloven', abbr: 'strl.' },
    tvl: { name: 'Tvisteloven', abbr: 'tvl.' },
    al: { name: 'Arveloven', abbr: 'al.' },
    el: { name: 'Ekteskapsloven', abbr: 'el.' },
    pop: { name: 'Personopplysningsloven', abbr: 'pop.' },
    'åvl': { name: 'Åndsverkloven', abbr: 'åvl.' },
  });

  const LOVDATA_SHORT_AMBIGUOUS_KEYS = new Set(['al', 'el', 'fl', 'pop', 'sel', 'fal']);

  function resolveLovdataStatuteMeta(rawKey) {
    const clean = String(rawKey || '').trim().toLowerCase().replace(/\.$/, '');
    if (!clean) return null;
    const ld = window.StudyLovdata;
    const resolvedKey = (typeof ld?.resolveLawKey === 'function' ? ld.resolveLawKey(clean) : '') || clean;
    const fromModule = (typeof ld?.getStatute === 'function' ? ld.getStatute(resolvedKey) : null)
      || ld?.STATUTES?.[resolvedKey]
      || null;
    const fallback = Object.hasOwn(LOVDATA_STATUTE_META, resolvedKey) ? LOVDATA_STATUTE_META[resolvedKey] : null;
    if (!fromModule && !fallback) {
      return { key: resolvedKey, name: resolvedKey.toUpperCase(), abbr: `${resolvedKey}.`, title: resolvedKey.toUpperCase() };
    }
    const name = String(fromModule?.shortTitle || fromModule?.name || fallback?.name || resolvedKey.toUpperCase()).trim();
    const rawAbbr = String(fromModule?.abbr || fallback?.abbr || `${resolvedKey}.`).trim();
    const abbr = rawAbbr.endsWith('.') ? rawAbbr : `${rawAbbr}.`;
    const title = String(fromModule?.fullTitle || fromModule?.title || name).trim();
    return { key: resolvedKey, name, abbr, title };
  }

  function queryLovdataStatutesForCourse(code, title) {
    const fn = window.StudyLovdata?.statutesForCourse;
    if (typeof fn !== 'function') return [];
    let res = [];
    try {
      res = fn({ code: code || '', title: title || '', name: title || '' });
    } catch {}
    if (!Array.isArray(res)) return [];
    return res.map((entry) => {
      if (typeof entry === 'string') return entry.trim().toLowerCase();
      return String(entry?.key || entry?.id || '').trim().toLowerCase();
    }).filter(Boolean);
  }

  function parseLovdataCommandCitation(rawQuery) {
    const q = String(rawQuery || '').trim();
    if (!q || q.length > 80) return null;
    const ld = window.StudyLovdata;
    if (typeof ld?.parseCitationQuery === 'function') {
      try {
        const parsed = ld.parseCitationQuery(q);
        if (parsed && parsed.lawKey) {
          const sec = String(parsed.section || '').trim();
          const bare = q.toLowerCase().replace(/\.$/, '').trim();
          if (!sec && LOVDATA_SHORT_AMBIGUOUS_KEYS.has(parsed.lawKey) && bare === parsed.lawKey && !q.endsWith('.')) {
            return null;
          }
          const meta = resolveLovdataStatuteMeta(parsed.lawKey);
          return {
            key: meta.key,
            section: sec,
            abbr: meta.abbr,
            name: parsed.statute?.shortTitle || meta.name,
            url: parsed.url || '',
          };
        }
      } catch {}
    }

    // Fallback citation parser when StudyLovdata has not loaded yet
    const matchLawToken = (token) => {
      const t = String(token || '').trim().toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ');
      if (!t) return '';
      if (Object.hasOwn(LOVDATA_STATUTE_META, t)) return t;
      for (const [k, info] of Object.entries(LOVDATA_STATUTE_META)) {
        if (info.name.toLowerCase() === t) return k;
      }
      return '';
    };
    const m = q.match(/^([a-zæøå][a-zæøå\-\s]{1,36}?)\.?\s+(?:§§?|par\.?|paragraf)?\s*(\d{1,3}[a-z]?(?:-\d{1,3}[a-z]?)?)(?:\s*\(\d+\))?$/i);
    if (m) {
      const key = matchLawToken(m[1]);
      if (key) {
        const meta = resolveLovdataStatuteMeta(key);
        return { key: meta.key, section: m[2].trim().toLowerCase(), abbr: meta.abbr, name: meta.name, url: '' };
      }
    }
    const rev = q.match(/^§§?\s*(\d{1,3}[a-z]?(?:-\d{1,3}[a-z]?)?)\s+(?:i\s+)?([a-zæøå][a-zæøå\-\s]{1,36}?)\.?$/i);
    if (rev) {
      const key = matchLawToken(rev[2]);
      if (key) {
        const meta = resolveLovdataStatuteMeta(key);
        return { key: meta.key, section: rev[1].trim().toLowerCase(), abbr: meta.abbr, name: meta.name, url: '' };
      }
    }
    const bareKey = matchLawToken(q);
    if (bareKey && (!LOVDATA_SHORT_AMBIGUOUS_KEYS.has(bareKey) || q.endsWith('.') || q.trim().length >= 5)) {
      const meta = resolveLovdataStatuteMeta(bareKey);
      return { key: meta.key, section: '', abbr: meta.abbr, name: meta.name, url: '' };
    }
    return null;
  }

  function openLovdataStatute(lawKey, section = '') {
    const ld = window.StudyLovdata;
    if (typeof ld?.openModal === 'function') {
      if (section) ld.openModal(lawKey, section);
      else ld.openModal(lawKey);
      return;
    }
    const meta = resolveLovdataStatuteMeta(lawKey);
    const q = [meta?.name || lawKey, section ? `§ ${section}` : ''].filter(Boolean).join(' ');
    window.open(`https://lovdata.no/sok?q=${encodeURIComponent(q)}`, '_blank', 'noopener');
  }

  function openLovdataSearch(opts = {}) {
    const ld = window.StudyLovdata;
    if (typeof ld?.openSearchModal === 'function') {
      ld.openSearchModal(opts);
      return;
    }
    window.open('https://lovdata.no/sok', '_blank', 'noopener');
  }

  function renderMajorRoadmap(schoolCfgArg = null, activeTrackArg = undefined) {
    const section = document.getElementById('major-roadmap-section');
    if (!section) return;

    const schoolCfg = schoolCfgArg || getUserSchoolConfig();
    const defaultTrack = activeTrackArg !== undefined
      ? activeTrackArg
      : (window.StudyMajorTracks?.getMajorTrack?.(
          isPublicProfileVal(schoolCfg.name) ? schoolCfg.name : '',
          isPublicProfileVal(schoolCfg.major) ? schoolCfg.major : ''
        ) || null);
    const allTracks = Array.isArray(window.StudyMajorTracks?.MAJOR_TRACKS)
      ? window.StudyMajorTracks.MAJOR_TRACKS
      : [];
    const previewTrack = roadmapPreviewTrackId
      ? (allTracks.find((t) => t.id === roadmapPreviewTrackId) || null)
      : null;
    const activeTrack = previewTrack || defaultTrack;
    const isPreviewingOther = Boolean(previewTrack && (!defaultTrack || previewTrack.id !== defaultTrack.id));

    const ws = loadWebState();
    const portalCoursesRaw = Array.isArray(ws.portalSnapshot?.courses) ? ws.portalSnapshot.courses : [];
    const canvasCoursesRaw = Array.isArray(ws.canvasSnapshot?.courses) ? ws.canvasSnapshot.courses : [];

    const catalogIdSet = new Set((boot.catalog || []).map((c) => c.courseId).filter(Boolean));
    const catalogCodeSet = new Set((boot.catalog || []).map((c) => normCourseCodeSafe(c.code)).filter(Boolean));
    const catalogByCode = new Map();
    for (const c of boot.catalog || []) {
      const nc = normCourseCodeSafe(c.code);
      if (nc && !catalogByCode.has(nc)) catalogByCode.set(nc, c);
    }
    const canvasCodeSet = new Set(
      canvasCoursesRaw
        .filter((c) => c && !isProgramShellCourseSafe(c))
        .map((c) => normCourseCodeSafe(c.code))
        .filter(Boolean)
    );

    const portalByCode = new Map();
    for (const pc of portalCoursesRaw) {
      if (!pc || isProgramShellCourseSafe(pc)) continue;
      const nc = normCourseCodeSafe(pc.code || pc.name);
      if (nc && !portalByCode.has(nc)) portalByCode.set(nc, pc);
    }

    const trackInst = activeTrack?.inst || resolveDbhInstForSchool(activeTrack?.school || schoolCfg.name || '', schoolCfg.canvasOrigin || '');
    const trackSchool = activeTrack?.school || (isPublicProfileVal(schoolCfg.name) ? schoolCfg.name : '') || 'BI Oslo';
    const isBiBuiltInTrack = Boolean(activeTrack && Array.isArray(activeTrack.catalogCourseIds) && activeTrack.catalogCourseIds.length > 0);
    const hideBuiltInCurrent = isBiBuiltInTrack && !isPreviewingOther;

    const seenCodes = new Set();
    const currentItems = [];
    const futureItems = [];
    const portalExtraItems = [];

    if (activeTrack) {
      for (const item of activeTrack.current || []) {
        if (!item || (!item.code && !item.title)) continue;
        const nc = normCourseCodeSafe(item.code || item.dbhCode);
        if (hideBuiltInCurrent) {
          if (item.catalogId && catalogIdSet.has(item.catalogId)) continue;
          if (nc && catalogCodeSet.has(nc)) continue;
        }
        if (nc && seenCodes.has(nc)) continue;
        if (nc) seenCodes.add(nc);
        currentItems.push({
          code: item.code || item.dbhCode || '',
          dbhCode: item.dbhCode || '',
          title: item.title || item.code || '',
          termHint: item.termHint || 'Current',
          inst: trackInst,
          school: trackSchool,
          portalMatch: (nc && portalByCode.get(nc)) || null,
        });
      }
      for (const item of activeTrack.future || []) {
        if (!item || (!item.code && !item.title)) continue;
        const nc = normCourseCodeSafe(item.code || item.dbhCode);
        if (nc && seenCodes.has(nc)) continue;
        if (nc) seenCodes.add(nc);
        futureItems.push({
          code: item.code || item.dbhCode || '',
          dbhCode: item.dbhCode || '',
          title: item.title || item.code || '',
          termHint: item.termHint || 'Upcoming',
          inst: trackInst,
          school: trackSchool,
          portalMatch: (nc && portalByCode.get(nc)) || null,
        });
      }
    }

    if (!isPreviewingOther) {
      for (const pc of portalCoursesRaw) {
        if (!pc || isProgramShellCourseSafe(pc)) continue;
        const nc = normCourseCodeSafe(pc.code || pc.name);
        if (!nc) continue;
        if (catalogCodeSet.has(nc) || canvasCodeSet.has(nc) || seenCodes.has(nc)) continue;
        seenCodes.add(nc);
        portalExtraItems.push({
          code: String(pc.code || pc.name || '').trim(),
          dbhCode: '',
          title: String(pc.name || pc.code || '').trim(),
          termHint: String(pc.semester || pc.term || 'Portal').trim(),
          inst: trackInst || '8241',
          school: trackSchool || 'BI Oslo',
          portalMatch: pc,
        });
      }
    }

    const lovdataKeySet = new Set();
    const addLovdataKey = (k) => {
      const clean = String(k || '').trim().toLowerCase().replace(/\.$/, '');
      if (clean && !lovdataKeySet.has(clean)) lovdataKeySet.add(clean);
    };
    if (Array.isArray(activeTrack?.pinnedStatutes)) {
      for (const k of activeTrack.pinnedStatutes) addLovdataKey(k);
    }
    const lovdataCourseCandidates = [
      ...currentItems,
      ...futureItems,
      ...portalExtraItems,
      ...(!isPreviewingOther
        ? canvasCoursesRaw
            .filter((c) => c && !isProgramShellCourseSafe(c))
            .map((c) => ({ code: c.code || '', title: c.name || c.title || '' }))
        : []),
    ];
    for (const c of lovdataCourseCandidates) {
      for (const k of queryLovdataStatutesForCourse(c.code, c.title)) {
        addLovdataKey(k);
      }
    }
    const lovdataKeys = [...lovdataKeySet].slice(0, 12);

    if (!currentItems.length && !futureItems.length && !portalExtraItems.length && !lovdataKeys.length) {
      section.hidden = true;
      section.innerHTML = '';
      return;
    }

    // Lazily populate community cache if not yet loaded (shares promise with renderCourseDirectory)
    if (!communityCacheLoaded && !communityCachePromise) {
      fetchCommunityDirectoryData(false);
    }

    // Index live community courses, reference sheets & approved practice sets
    const commByInstCode = new Map();
    const commByCode = new Map();
    for (const c of cachedCommunityCourses || []) {
      if (!c || isProgramShellCourseSafe(c)) continue;
      const nc = normCourseCodeSafe(c.code);
      if (!nc) continue;
      const cOrigin = c.canvasOrigin ? safeCanvasOrigin(c.canvasOrigin) : '';
      const cSchool = (typeof c.school === 'string' && c.school.trim())
        ? c.school.trim()
        : (cOrigin ? schoolLabelForCanvasOrigin(cOrigin) : '');
      const cInst = resolveDbhInstForSchool(cSchool, cOrigin);
      if (cInst && !commByInstCode.has(`${cInst}:${nc}`)) {
        commByInstCode.set(`${cInst}:${nc}`, { ...c, _inst: cInst, _origin: cOrigin, _school: cSchool });
      }
      if (!commByCode.has(nc)) {
        commByCode.set(nc, { ...c, _inst: cInst, _origin: cOrigin, _school: cSchool });
      }
    }

    const commAssets = buildCommunityAssetIndex(cachedCommunitySheets, cachedApprovedSets, cachedCommunityCourses);

    const renderTile = (item) => {
      const nc = normCourseCodeSafe(item.code);
      const dbhNc = item.dbhCode ? normCourseCodeSafe(item.dbhCode) : '';
      const comm = (item.inst && nc && commByInstCode.get(`${item.inst}:${nc}`))
        || (item.inst && dbhNc && commByInstCode.get(`${item.inst}:${dbhNc}`))
        || (() => {
          const fallback = (nc && commByCode.get(nc)) || (dbhNc && commByCode.get(dbhNc)) || null;
          if (!fallback) return null;
          if (item.inst && fallback._inst && fallback._inst !== item.inst) return null;
          return fallback;
        })();

      const matchedSheet = commAssets.findMatchedSheet(item.code, {
        courseKey: comm?.courseKey || comm?.id || '',
        school: item.school || comm?._school || '',
        canvasOrigin: comm?._origin || '',
        fallbackCode: dbhNc,
      });
      const matchedApproved = commAssets.findMatchedApprovedSets(item.code, {
        courseKey: comm?.courseKey || comm?.id || '',
        school: item.school || comm?._school || '',
        canvasOrigin: comm?._origin || '',
        fallbackCode: dbhNc,
      });
      const mySets = window.StudySets?.getSetsForCourse?.(item.code || '', item.title || '') || [];

      const dbhEntry = window.StudyMajorTracks?.getDbhEntry?.(item.code, item.inst, item.dbhCode || '') || null;
      const catalogCourse = (nc && catalogByCode.get(nc)) || (dbhNc && catalogByCode.get(dbhNc)) || null;
      const modalCode = dbhEntry?.code || item.dbhCode || item.code;
      const dbhPillHtml = dbhEntry
        ? renderDbhPillHtml(dbhEntry, {
            code: modalCode,
            inst: dbhEntry.inst || item.inst,
            name: item.title || dbhEntry.name,
            school: item.school || dbhEntry.school,
          })
        : '';
      const examFmtPillHtml = renderExamFormatPillHtml(
        resolveExamFormatPill(
          dbhEntry?.examFormat || comm?.examFormat || item.portalMatch?.examFormat || catalogCourse?.examInfo || null,
          catalogCourse?.examInfo || null
        )
      );
      const pensumSummary = window.StudyMajorTracks?.getPensumSummary?.(
        dbhEntry?.inst || item.inst,
        item.code,
        item.dbhCode || ''
      ) || null;
      const pensumHintHtml = renderPensumHintHtml(pensumSummary);
      const pensumBtnHtml = renderPensumBtnHtml({
        summary: pensumSummary,
        inst: dbhEntry?.inst || item.inst,
        code: item.code,
        dbhCode: item.dbhCode || dbhEntry?.code || '',
        name: item.title || dbhEntry?.name || '',
        school: item.school || dbhEntry?.school || '',
        termHint: item.termHint || '',
      }, 'roadmap-act-btn');

      let syncBlockHtml = '';
      if (comm) {
        const contrib = Number(comm.contributorCount || 1);
        const topicCount = Array.isArray(comm.topics) ? comm.topics.length : 0;
        const fresh = getSyncFreshnessSafe(comm.lastSeenAt, 14);
        const syncAge = window.StudyUI?.formatSyncAge?.(comm.lastSeenAt);
        const syncAgeHtml = syncAge ? ` · <span class="course-sync-age" title="${esc(syncAge.full)}">${esc(syncAge.short)}</span>` : '';
        syncBlockHtml = `<div class="roadmap-sync-status is-synced">${uiIco('check', { size: 12 })} Community synced (${contrib} student${contrib === 1 ? '' : 's'}${syncAgeHtml}${topicCount ? ` · ${topicCount} module${topicCount === 1 ? '' : 's'}` : ''})</div>`;
        if (fresh.stale || topicCount === 0) {
          const staleText = fresh.stale && fresh.ageDays != null
            ? `Synced ${fresh.ageDays}d ago · Refresh via Canvas`
            : '0 modules synced · Refresh via Canvas';
          syncBlockHtml += `<button type="button" class="stale-sync-chip" data-roadmap-refresh="${esc(item.code)}">${esc(staleText)} ${uiIco('refresh', { size: 12 })}</button>`;
        }
      } else {
        syncBlockHtml = `<button type="button" class="stale-sync-chip is-seed" data-roadmap-refresh="${esc(item.code)}">Not synced yet · Be first via Canvas ${uiIco('refresh', { size: 12 })}</button>`;
      }

      let canvasHref = '';
      let canvasLinkLabel = 'Canvas ↗';
      if (comm && /^[1-9][0-9]{0,19}$/.test(String(comm.canvasId || '')) && comm._origin) {
        canvasHref = `${comm._origin}/courses/${comm.canvasId}`;
      } else if (item.portalMatch?.canvasUrl) {
        canvasHref = safePortalLink(item.portalMatch.canvasUrl);
      } else if (item.portalMatch?.portalExamUrl) {
        canvasHref = safePortalLink(item.portalMatch.portalExamUrl);
        canvasLinkLabel = 'Past Exams ↗';
      }
      const examInfo = resolveCourseExamInfo(
        comm || { code: item.code, school: item.school },
        item.school || comm?._school || '',
        comm?._origin || ''
      );

      const actionsHtml = [
        matchedSheet
          ? `<button type="button" class="ghost-btn roadmap-act-btn" data-roadmap-sheet="${esc(matchedSheet.courseKey)}">${matchedSheet.status === 'verified' ? `${uiIco('star', { size: 12 })} Ref Sheet` : 'Ref Sheet'}</button>`
          : '',
        mySets.length
          ? `<button type="button" class="primary-btn roadmap-act-btn" data-roadmap-local-set="${esc(mySets[0].id)}">Practice (${mySets[0].questions.length} Qs)</button>`
          : matchedApproved.length
          ? `<button type="button" class="primary-btn roadmap-act-btn" data-roadmap-approved="${esc(matchedApproved[0].id)}">Practice (${Number(matchedApproved[0].questionCount || 0)} Qs)</button>`
          : '',
        `<button type="button" class="ghost-btn roadmap-act-btn" data-dbh-open="1" data-dbh-code="${esc(modalCode)}" data-dbh-inst="${esc(dbhEntry?.inst || item.inst)}" data-dbh-name="${esc(item.title)}" data-dbh-school="${esc(item.school)}">Grades</button>`,
        pensumBtnHtml,
        examInfo.isShared && examInfo.url
          ? `<a class="ghost-btn roadmap-act-btn" href="${esc(examInfo.url)}" target="_blank" rel="noopener" title="${esc(examInfo.tooltip)}">${uiIco('external', { size: 12 })} Past Exams${examInfo.count > 1 ? ` (${examInfo.count})` : ''}</a>`
          : '',
        canvasHref
          ? `<a class="ghost-btn roadmap-act-btn" href="${esc(canvasHref)}" target="_blank" rel="noopener">${canvasLinkLabel}</a>`
          : '',
      ].filter(Boolean).join('');

      return `<article class="roadmap-tile">
        <div class="roadmap-tile-top">
          <div class="roadmap-tile-badges">
            <span class="course-code-pill">${esc(item.code)}</span>
            ${item.termHint ? `<span class="roadmap-term-chip">${esc(item.termHint)}</span>` : ''}
          </div>
          <h3 class="roadmap-tile-title">${esc(item.title)}</h3>
          ${(dbhPillHtml || examFmtPillHtml) ? `<div class="course-dbh-row">${dbhPillHtml}${examFmtPillHtml}</div>` : ''}
          ${pensumHintHtml}
          <div class="roadmap-sync-wrap">${syncBlockHtml}</div>
        </div>
        <div class="roadmap-tile-actions">${actionsHtml}</div>
      </article>`;
    };

    const groupsHtml = [];
    const showGroupLabels = [currentItems.length > 0, futureItems.length > 0, portalExtraItems.length > 0].filter(Boolean).length > 1
      || (!hideBuiltInCurrent && Boolean(activeTrack));

    if (currentItems.length) {
      groupsHtml.push(`
        <div class="roadmap-group">
          ${showGroupLabels ? `<div class="roadmap-group-label">${hideBuiltInCurrent ? 'Additional Current Subjects' : 'Current Semester Subjects'} (${currentItems.length})</div>` : ''}
          <div class="roadmap-grid">${currentItems.map(renderTile).join('')}</div>
        </div>`);
    }
    if (futureItems.length) {
      groupsHtml.push(`
        <div class="roadmap-group">
          ${showGroupLabels ? `<div class="roadmap-group-label">Upcoming Semester Subjects (${futureItems.length})</div>` : ''}
          <div class="roadmap-grid">${futureItems.map(renderTile).join('')}</div>
        </div>`);
    }
    if (portalExtraItems.length) {
      groupsHtml.push(`
        <div class="roadmap-group">
          ${showGroupLabels ? `<div class="roadmap-group-label">From Your Student Portal (${portalExtraItems.length})</div>` : ''}
          <div class="roadmap-grid">${portalExtraItems.map(renderTile).join('')}</div>
        </div>`);
    }

    const lovdataScaleIcon = uiIco('scale', { size: 14 })
      || window.StudyLovdata?.uiIconHtml?.('scale', { size: 14 })
      || uiIco('book', { size: 14 });
    const lovdataStripHtml = lovdataKeys.length
      ? `<div class="lovdata-law-strip lovdata-roadmap-strip" id="roadmap-lovdata-strip" role="region" aria-label="Lovdata Quick-Lookup">
          <div class="lovdata-law-strip-head" style="display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;flex-basis:100%;margin-bottom:4px">
            <span class="lovdata-law-strip-title" style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:650;letter-spacing:0.02em;color:var(--ink)">${lovdataScaleIcon}<span>Lovdata Quick-Lookup</span></span>
            <button type="button" class="lovdata-cite-pill lovdata-lookup-pill" data-lovdata-search="1" title="Search Norwegian statutes &amp; paragraphs on Lovdata">Search §</button>
          </div>
          ${lovdataKeys.map((lawKey) => {
            const meta = resolveLovdataStatuteMeta(lawKey);
            const label = meta?.name || lawKey;
            const fullTitle = meta?.title || label;
            return `<button type="button" class="lovdata-cite-pill is-pinned" data-lovdata-law="${esc(lawKey)}" data-lovdata-sec="" title="Open ${esc(fullTitle)} on Lovdata">${esc(label)}</button>`;
          }).join('')}
        </div>`
      : '';

    const hasCourseGroups = groupsHtml.length > 0;
    const majorDisplayName = activeTrack
      ? `${activeTrack.school} · ${activeTrack.label}`
      : (trackSchool || 'Your Courses');
    const majorSuffixText = activeTrack
      ? '— Current & Upcoming Subjects'
      : hasCourseGroups
        ? '— Upcoming & Portal Courses'
        : '— Norwegian Law Quick-Lookup';
    const hasMajorSwitcher = allTracks.length > 1;
    const titleNodeHtml = hasMajorSwitcher
      ? `<span class="major-roadmap-title-wrap">
          <button type="button" class="roadmap-major-trigger${isPreviewingOther ? ' is-previewing' : ''}" id="btn-roadmap-major-picker" aria-haspopup="menu" aria-expanded="false" aria-controls="roadmap-major-menu" title="Hover or click to explore subjects in other Norwegian majors">
            <span class="roadmap-major-trigger-text">${esc(majorDisplayName)}</span>
            ${uiIco('chevron-down', { size: 13, cls: 'roadmap-major-caret' })}
          </button>
          <span class="major-roadmap-suffix">${esc(majorSuffixText)}</span>
        </span>`
      : `<strong class="major-roadmap-title">${esc(`${majorDisplayName} ${majorSuffixText}`)}</strong>`;
    const uniSlug = emnebaseUniSlugForInst(trackInst, trackSchool);
    const emnebaseHref = resolveStaticWebHref(`./emnebase.html${uniSlug ? `?uni=${encodeURIComponent(uniSlug)}` : ''}`);

    section.hidden = false;
    section.innerHTML = `
      <details class="panel major-roadmap-card" id="major-roadmap-details" ${majorRoadmapCollapsed ? '' : 'open'}>
        <summary class="major-roadmap-summary">
          <div class="major-roadmap-summary-left">
            <span class="major-roadmap-chevron" aria-hidden="true">▾</span>
            ${titleNodeHtml}
            ${isPreviewingOther
              ? `<span class="badge roadmap-preview-pill">Previewing</span><button type="button" class="roadmap-reset-major-btn" id="btn-roadmap-reset-major">Back to yours</button>`
              : `<span class="badge">${hasCourseGroups ? 'Pre-synced from Community &amp; HK-dir DBH' : 'Lovdata · NLOD 2.0'}</span>`}
          </div>
          <div class="major-roadmap-summary-right">
            <a class="ghost-btn roadmap-emnebase-link" href="${esc(emnebaseHref)}"${!isStaticWeb ? ' target="_blank" rel="noopener"' : ''} id="btn-roadmap-emnebase">Compare in Emnebase ↗</a>
          </div>
        </summary>
        <div class="major-roadmap-body">
          ${lovdataStripHtml}
          ${groupsHtml.join('')}
        </div>
      </details>
    `;

    const detailsEl = section.querySelector('#major-roadmap-details');
    detailsEl?.addEventListener('toggle', () => {
      majorRoadmapCollapsed = !detailsEl.open;
    });
    section.querySelector('#btn-roadmap-emnebase')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
    });
    section.querySelector('#btn-roadmap-reset-major')?.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      closeRoadmapMajorMenu();
      roadmapPreviewTrackId = '';
      renderMajorRoadmap(schoolCfg, defaultTrack);
    });

    const pickerBtn = section.querySelector('#btn-roadmap-major-picker');
    if (pickerBtn && hasMajorSwitcher) {
      const renderMenuOption = (t, { isOwn = false } = {}) => {
        const isSel = Boolean(activeTrack && activeTrack.id === t.id);
        const subjCount = (t.current?.length || 0) + (t.future?.length || 0);
        return `<button type="button" class="roadmap-major-opt${isSel ? ' is-active' : ''}" role="menuitemradio" aria-checked="${isSel ? 'true' : 'false'}" data-pick-roadmap-track="${esc(isOwn ? '__default__' : t.id)}">
          <span class="roadmap-major-opt-main">
            <span class="roadmap-major-opt-school">${esc(t.school)}</span>
            <span class="roadmap-major-opt-label">${esc(t.label)}</span>
          </span>
          <span class="roadmap-major-opt-meta">
            ${isOwn ? '<span class="roadmap-major-own-tag">Your major</span>' : `<span class="roadmap-major-opt-count">${subjCount}</span>`}
            ${isSel ? uiIco('check', { size: 13, cls: 'roadmap-major-check' }) : ''}
          </span>
        </button>`;
      };

      const openPickerMenu = () => {
        clearTimeout(roadmapMenuCloseTimer);
        clearTimeout(roadmapMenuOpenTimer);
        const menu = ensureRoadmapMajorMenu();
        const ownId = defaultTrack?.id || '';
        const ownSchool = defaultTrack?.school || trackSchool || '';
        const sameSchoolTracks = allTracks.filter((t) => t.id !== ownId && ownSchool && t.school === ownSchool);
        const otherTracks = allTracks.filter((t) => t.id !== ownId && (!ownSchool || t.school !== ownSchool));

        const sectionsHtml = [];
        if (defaultTrack) {
          sectionsHtml.push(`
            <div class="roadmap-major-group">
              <div class="roadmap-major-group-label">Your Major</div>
              ${renderMenuOption(defaultTrack, { isOwn: true })}
            </div>`);
        }
        if (sameSchoolTracks.length) {
          sectionsHtml.push(`
            <div class="roadmap-major-group">
              <div class="roadmap-major-group-label">More at ${esc(ownSchool)}</div>
              ${sameSchoolTracks.map((t) => renderMenuOption(t)).join('')}
            </div>`);
        }
        if (otherTracks.length) {
          sectionsHtml.push(`
            <div class="roadmap-major-group">
              <div class="roadmap-major-group-label">Other Norwegian Universities</div>
              ${otherTracks.map((t) => renderMenuOption(t)).join('')}
            </div>`);
        }

        menu.innerHTML = sectionsHtml.join('');
        menu.hidden = false;
        menu.style.left = '-9999px';
        menu.style.top = '-9999px';
        if (typeof menu.showPopover === 'function') {
          try {
            if (menu.matches(':popover-open')) menu.hidePopover();
            menu.showPopover();
          } catch {}
        }
        const tr = pickerBtn.getBoundingClientRect();
        const mr = menu.getBoundingClientRect();
        const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
        const vh = window.innerHeight || document.documentElement.clientHeight || 768;
        const pad = 12;
        let left = tr.left;
        if (left + mr.width > vw - pad) left = vw - mr.width - pad;
        if (left < pad) left = pad;
        let top = tr.bottom + 6;
        if (top + mr.height > vh - pad && tr.top - mr.height - 6 >= pad) {
          top = tr.top - mr.height - 6;
        }
        menu.style.left = `${Math.round(left)}px`;
        menu.style.top = `${Math.round(top)}px`;
        roadmapMenuTrigger = pickerBtn;
        pickerBtn.setAttribute('aria-expanded', 'true');
        pickerBtn.classList.add('is-open');

        menu.querySelectorAll('[data-pick-roadmap-track]').forEach((optBtn) => {
          optBtn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const chosen = optBtn.dataset.pickRoadmapTrack || '';
            roadmapPreviewTrackId = chosen === '__default__' ? '' : chosen;
            majorRoadmapCollapsed = false;
            closeRoadmapMajorMenu();
            renderMajorRoadmap(schoolCfg, defaultTrack);
          });
        });
      };

      pickerBtn.addEventListener('pointerenter', (ev) => {
        if (ev.pointerType === 'touch') return;
        clearTimeout(roadmapMenuCloseTimer);
        if (roadmapMenuTrigger === pickerBtn && roadmapMenuEl && !roadmapMenuEl.hidden) return;
        clearTimeout(roadmapMenuOpenTimer);
        roadmapMenuOpenTimer = setTimeout(openPickerMenu, 90);
      });
      pickerBtn.addEventListener('pointerleave', (ev) => {
        if (ev.pointerType === 'touch') return;
        clearTimeout(roadmapMenuOpenTimer);
        if (roadmapMenuEl && roadmapMenuEl.contains(ev.relatedTarget)) return;
        clearTimeout(roadmapMenuCloseTimer);
        roadmapMenuCloseTimer = setTimeout(closeRoadmapMajorMenu, 180);
      });
      pickerBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (roadmapMenuTrigger === pickerBtn && roadmapMenuEl && !roadmapMenuEl.hidden) {
          closeRoadmapMajorMenu();
        } else {
          openPickerMenu();
        }
      });
      pickerBtn.addEventListener('keydown', (ev) => {
        if (ev.key === 'ArrowDown' || ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          ev.stopPropagation();
          openPickerMenu();
          roadmapMenuEl?.querySelector('.roadmap-major-opt')?.focus?.();
        }
      });
    }

    bindDbhPillClicks(section);
    bindPensumModalClicks(section);

    section.querySelectorAll('[data-lovdata-search]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openLovdataSearch(activeTrack?.discipline ? { discipline: activeTrack.discipline } : {});
      });
    });
    section.querySelectorAll('[data-lovdata-law]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lawKey = btn.dataset.lovdataLaw || '';
        if (lawKey) openLovdataStatute(lawKey);
      });
    });

    section.querySelectorAll('[data-roadmap-refresh]').forEach((btn) => {
      btn.addEventListener('click', () => openBiSyncHub());
    });
    section.querySelectorAll('[data-roadmap-sheet]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigate('references', { refDoc: `comm:${btn.dataset.roadmapSheet}` });
      });
    });
    section.querySelectorAll('[data-roadmap-local-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const set = (window.StudySets?.list?.() || []).find((s) => s.id === btn.dataset.roadmapLocalSet);
        if (set) window.StudySets?.launchSet?.(set);
      });
    });
    section.querySelectorAll('[data-roadmap-approved]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = (cachedApprovedSets || []).find((s) => s.id === btn.dataset.roadmapApproved);
        if (!found || !window.StudySets?.launchSet) return;
        const setPayload = {
          id: found.id,
          title: found.title,
          courseCode: found.code,
          courseTitle: found.courseTitle,
          school: found.school,
          modelLabel: 'Community Verified',
          questions: found.questions,
        };
        let toLaunch = setPayload;
        try {
          if (window.StudySets?.save) toLaunch = window.StudySets.save(setPayload, { sync: false });
        } catch {}
        window.StudySets.launchSet(toLaunch);
      });
    });
  }

  function renderCanvasBridgeStrip() {
    const strip = document.getElementById('canvas-bridge-strip');
    if (!strip) return;

    if (isStaticWeb) {
      const syncSt = getBiSyncStatus();
      const schoolInfo = getSyncedSchoolInfo();
      const schoolTag = schoolInfo.school || 'Canvas';
      let snoozeUntil = 0;
      try { snoozeUntil = Number(localStorage.getItem('study-os-bi-banner-snooze') || 0); } catch {}
      const snoozed = Number.isFinite(snoozeUntil) && snoozeUntil > Date.now();
      if (!syncSt.hasEverSynced && !snoozed) {
        strip.innerHTML = `
          <div class="panel bi-sync-banner">
            <div class="row-between" style="gap:14px;flex-wrap:wrap;align-items:center">
              <div style="flex:1;min-width:240px">
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap">
                  <span class="badge live">Canvas LMS · TimeEdit / TP · Ed</span>
                  <span class="badge">Multi-School Sync</span>
                </div>
                <h3 style="margin:0 0 4px;font-size:16px">Connect Canvas, Timetable &amp; Ed in 30 seconds</h3>
                <p class="muted" style="margin:0;font-size:13.5px;line-height:1.45">
                  Works for <b>BI Oslo, UiA, NHH, UiO, NTNU, OsloMet, UiB</b> &amp; any Canvas school. Pull your courses, deadlines, and timetable in 1 click — and stay synced automatically.
                </p>
              </div>
              <div class="row-actions" style="flex-wrap:wrap">
                <button type="button" class="primary-btn" id="btn-banner-bi-setup">Set up Canvas Sync →</button>
                <button type="button" class="ghost-btn" id="btn-banner-bi-demo">${uiIco('play', { size: 12 })} 10s Demo</button>
                <button type="button" class="ghost-btn" id="btn-banner-bi-snooze" title="Hide for 3 days">Later</button>
              </div>
            </div>
          </div>
        `;
        strip.querySelector('#btn-banner-bi-setup')?.addEventListener('click', () => openBiSyncHub());
        strip.querySelector('#btn-banner-bi-demo')?.addEventListener('click', () => openBiSyncHub({ showDemo: true }));
        strip.querySelector('#btn-banner-bi-snooze')?.addEventListener('click', () => {
          try { localStorage.setItem('study-os-bi-banner-snooze', String(Date.now() + 3 * 86_400_000)); } catch {}
          strip.innerHTML = '';
        });
      } else if (syncSt.isStale && !snoozed) {
        strip.innerHTML = `
          <div class="panel bi-sync-banner is-stale">
            <div class="row-between" style="gap:14px;flex-wrap:wrap;align-items:center">
              <div style="flex:1;min-width:240px">
                <span class="badge warn" style="margin-bottom:4px">Resync reminder · ${syncSt.daysSinceSync} days ago</span>
                <h3 style="margin:0 0 4px;font-size:15.5px">Refresh your ${esc(schoolTag)} Canvas &amp; Ed deadlines</h3>
                <p class="muted" style="margin:0;font-size:13.5px;line-height:1.45">
                  It's been ${syncSt.daysSinceSync} days since your last sync. Open your Canvas or Ed tab to auto-sync, or click Sync now to pull new assignments.
                </p>
              </div>
              <div class="row-actions" style="flex-wrap:wrap">
                <button type="button" class="primary-btn" id="btn-banner-bi-resync">Sync now</button>
                <button type="button" class="ghost-btn" id="btn-banner-bi-snooze">Remind in 3 days</button>
              </div>
            </div>
          </div>
        `;
        strip.querySelector('#btn-banner-bi-resync')?.addEventListener('click', () => openBiSyncHub());
        strip.querySelector('#btn-banner-bi-snooze')?.addEventListener('click', () => {
          try { localStorage.setItem('study-os-bi-banner-snooze', String(Date.now() + 3 * 86_400_000)); } catch {}
          strip.innerHTML = '';
          toast('Got it — we will remind you in 3 days.');
        });
      } else {
        strip.innerHTML = '';
      }
      return;
    }

    const ca = boot.canvasArchive || {};
    const syncTime = ca.lastSyncAt ? ca.lastSyncAt.slice(0, 16).replace('T', ' ') : 'not synced yet';
    const unimported = Number(ca.unimportedCount || 0);

    if (!boot.catalog.length) {
      strip.innerHTML = `
        <div class="panel" style="margin-bottom:18px">
          <span class="eyebrow">Plug-and-Play Student Setup</span>
          <h2 style="margin:4px 0 6px">Connect Canvas or try the demo</h2>
          <p class="muted" style="margin:0">Sync your courses and import them from Canvas-Archive to practice with your own course files.</p>
          <div class="onboarding-grid">
            <div class="onboarding-step">
              <div>
                <span class="badge ${ca.connected ? 'live' : ''}">${ca.connected ? 'Connected' : 'Step 1'}</span>
                <h4 style="margin:8px 0 4px">1. Sync Canvas</h4>
                <small class="muted">${
                  ca.connected
                    ? `Found <code>${esc(ca.archivePath)}</code> (${(ca.courses || []).length} folders · last sync ${esc(syncTime)}).`
                    : 'Place <code>Canvas-Archive</code> next to <code>Study-OS</code> or set its folder path below.'
                }</small>
              </div>
              <div class="row-actions">
                ${ca.hasResyncApp ? '<button type="button" class="primary-btn" id="btn-open-canvas-resync">Sync Canvas</button><button type="button" class="ghost-btn" id="btn-open-ed-sync">Sync Ed</button>' : '<a class="ghost-btn" href="https://github.com/shadjosef/canvas-study-sync" target="_blank" rel="noopener">Get Canvas Sync ↗</a>'}
                ${ca.hasResyncApp && ca.courses?.length ? '<button type="button" class="ghost-btn" id="btn-add-canvas-files">Add books or PDFs</button>' : ''}
                <button type="button" class="ghost-btn" id="btn-set-archive-path">Set Folder Path</button>
              </div>
            </div>
            <div class="onboarding-step">
              <div>
                <span class="badge gold">Step 2</span>
                <h4 style="margin:8px 0 4px">2. Import Courses into Study-OS</h4>
                <small class="muted">Builds Split-PDF exam &amp; exercise banks + timetable links directly from your synced Canvas folders.</small>
              </div>
              <div class="row-actions">
                <button type="button" class="primary-btn" id="btn-import-canvas-courses" ${ca.connected ? '' : 'disabled'}>
                  Import ${unimported || (ca.courses || []).length || ''} Canvas Courses →
                </button>
                <button type="button" class="ghost-btn" id="btn-install-demo">Load Demo Pack</button>
              </div>
            </div>
            <div class="onboarding-step">
              <div>
                <span class="badge">Step 3</span>
                <h4 style="margin:8px 0 4px">3. TimeEdit / Al Schedule</h4>
                <small class="muted">Paste your TimeEdit <code>.ics</code> link + weekly work hours, or generate a custom schedule with any LLM.</small>
              </div>
              <button type="button" class="ghost-btn" id="btn-onboard-sched">Open Schedule Studio →</button>
            </div>
          </div>
        </div>
      `;
    } else if (unimported > 0) {
      strip.innerHTML = `
        <div class="canvas-connect-bar">
          <div>
            <span class="badge live">Canvas-Archive</span>
            <small class="muted" style="margin-left:8px"><b>${unimported}</b> new course${unimported > 1 ? 's' : ''} ready to import</small>
          </div>
          <div class="row-actions">
            <button type="button" class="primary-btn" style="padding:5px 12px;font-size:12.5px" id="btn-import-canvas-courses">Import ${unimported} New Course${unimported > 1 ? 's' : ''} →</button>
          </div>
        </div>
      `;
    } else {
      strip.innerHTML = '';
      return;
    }

    document.getElementById('btn-open-canvas-resync')?.addEventListener('click', () => openCanvasSync('canvas'));
    document.getElementById('btn-open-ed-sync')?.addEventListener('click', () => openCanvasSync('ed'));
    document.getElementById('btn-add-canvas-files')?.addEventListener('click', () => openCanvasFiles());

    document.getElementById('btn-set-archive-path')?.addEventListener('click', async () => {
      const p = prompt('Enter full path to your local Canvas-Archive folder:', ca.configuredPath || ca.archivePath || '');
      if (p === null) return;
      boot = await apiPost('/api/canvas/config', { canvasArchivePath: p.trim() });
      toast('Updated Canvas-Archive path!');
      renderHome();
    });

    document.getElementById('btn-import-canvas-courses')?.addEventListener('click', () => {
      importCanvasCourses().catch(() => toast('Could not import courses. Check your Canvas-Archive folder.'));
    });

    document.getElementById('btn-install-demo')?.addEventListener('click', async () => {
      const res = await apiPost('/api/canvas/import', { action: 'demo' });
      if (res.bootstrap) boot = res.bootstrap;
      toast('Loaded Demo Showcase course!');
      renderHome();
    });

    document.getElementById('btn-onboard-sched')?.addEventListener('click', () => navigate('schedule'));
  }

  async function importCanvasCourses(canvasIds) {
    toast('Importing courses from Canvas-Archive…');
    const result = await apiPost('/api/canvas/import', { canvasIds });
    if (result.bootstrap) boot = result.bootstrap;
    if (currentView === 'home') renderHome();
    const count = result.imported?.length || 0;
    toast(count ? `Imported ${count} Canvas course${count === 1 ? '' : 's'}.` : 'No new courses to import.');
    return count;
  }

  function bindCanvasFiles() {
    const dialog = document.getElementById('canvas-files-dialog');
    const form = document.getElementById('canvas-files-form');
    const feedback = document.getElementById('canvas-files-feedback');
    const openLibrary = document.getElementById('canvas-open-library');
    const submit = form.querySelector('button[type="submit"]');
    const { course, files } = form.elements;
    let uploading = false;
    let addedTo = '';
    const linkedCourse = (canvasId) => boot.catalog.find((item) => String(item.canvasId) === canvasId);

    form.onsubmit = async (event) => {
      event.preventDefault();
      if (uploading) return;
      const selected = Array.from(files.files);
      if (!selected.length) return;
      const canvasId = course.value;
      const failures = [];
      let copied = 0;
      let reused = 0;
      uploading = submit.disabled = course.disabled = files.disabled = true;
      openLibrary.hidden = true;
      for (const [index, file] of selected.entries()) {
        feedback.textContent = `Adding ${index + 1} of ${selected.length} · ${file.name}`;
        try {
          const response = await fetch('/api/canvas/add-file', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'X-Study-Course': canvasId,
              'X-Study-Name': encodeURIComponent(file.name),
            },
            body: file,
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error);
          if (result.reused) reused += 1;
          else copied += 1;
        } catch (error) {
          failures.push(`${file.name} · ${error.message}`);
        }
      }
      uploading = submit.disabled = course.disabled = files.disabled = false;
      feedback.textContent = [`${copied} added`, reused ? `${reused} already in this course` : '',
        ...failures].filter(Boolean).join(' · ');
      if (!failures.length) files.value = '';
      if (copied || reused) {
        addedTo = canvasId;
        openLibrary.hidden = false;
        openLibrary.textContent = linkedCourse(canvasId) ? 'Open course files' : 'Import course and open files';
        if (currentView === 'course' && linkedCourse(canvasId)?.courseId === selectedCourseId) {
          await renderCourseExplorer(selectedCourseId);
          document.getElementById('course-local-documents')?.setAttribute('open', '');
        }
      }
    };

    openLibrary.onclick = async () => {
      openLibrary.disabled = true;
      try {
        if (!linkedCourse(addedTo)) await importCanvasCourses([addedTo]);
        const courseId = linkedCourse(addedTo)?.courseId;
        if (!courseId) throw new Error('The course could not be opened.');
        dialog.close();
        await navigate('course', { courseId });
        document.getElementById('course-local-documents')?.setAttribute('open', '');
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        openLibrary.disabled = false;
      }
    };
    return (canvasId) => {
      if (!uploading) {
        course.innerHTML = (boot.canvasArchive?.courses || []).map((item) =>
          `<option value="${esc(item.canvasId)}">${esc(item.title)}</option>`).join('');
        if (canvasId) course.value = canvasId;
        files.value = '';
        feedback.textContent = '';
        openLibrary.hidden = true;
      }
      if (!dialog.open) dialog.showModal();
    };
  }

  function openLocalPdf(name, rawUrl, localSourceKey = '') {
    const dialog = document.getElementById('local-book-dialog');
    const reader = document.getElementById('local-book-reader');
    document.getElementById('local-book-title').textContent = name;
    reader.innerHTML = window.StudyPdf.viewer();
    dialog.showModal();
    const src = localSourceKey ? { localSourceKey, title: name, page: 1 } : { rawUrl, title: name, page: 1 };
    window.StudyPdf.mount(reader, src, { page: 1, zoom: 100, trim: false });
  }

  function bindStudyAdmin() {
    const button = document.getElementById('btn-study-admin');
    const dialog = document.getElementById('study-admin-dialog');
    const form = document.getElementById('study-admin-source');
    const status = document.getElementById('study-admin-status');
    const clearBtn = document.getElementById('admin-clear-link');
    const { course, filter, exercise, file, page } = form.elements;
    const submit = form.querySelector('button[type=submit]');
    let questions = [];

    function renderExerciseOptions(keepId = '') {
      const qTerm = String(filter?.value || '').trim().toLowerCase();
      const visible = qTerm
        ? questions.filter((q) => `${q.title} ${q.id} ${q.localId || ''}`.toLowerCase().includes(qTerm))
        : questions;
      exercise.innerHTML = visible.length
        ? visible.map((q) => {
            const linked = q.extraReference ? ' [PDF linked]' : '';
            return `<option value="${esc(q.id)}">${esc(q.title)}${linked}</option>`;
          }).join('')
        : '<option value="">No matching exercises</option>';
      if (keepId && visible.some((q) => q.id === keepId)) exercise.value = keepId;
      submit.disabled = !visible.length;
      showSavedLink();
    }

    function showSavedLink() {
      const ref = questions.find((question) => question.id === exercise.value)?.extraReference;
      file.value = ref?.path || '';
      page.value = ref?.page || 1;
      if (clearBtn) clearBtn.hidden = !ref?.path;
    }

    async function loadCourse(keepId = '') {
      const courseId = course.value;
      submit.disabled = true;
      if (!courseId) return;
      status.textContent = 'Loading exercises and course files…';
      try {
        const bank = await ensureCourseBank(courseId);
        const docs = await apiGet(`/api/canvas/documents?course=${encodeURIComponent(bank.canvasId || '')}`);
        if (course.value !== courseId) return;
        questions = bank.questions.filter((question) => question.available !== false);
        const pdfs = (docs.files || []).filter((doc) => doc.kind === 'pdf');
        file.innerHTML = '<option value="">No additional PDF</option>'
          + pdfs.map((doc) => `<option value="${esc(doc.path)}">${esc(doc.name)}</option>`).join('');
        renderExerciseOptions(keepId);
        const linkedCount = questions.filter((q) => q.extraReference).length;
        status.textContent = pdfs.length
          ? `${pdfs.length} PDFs available · ${linkedCount} exercise link${linkedCount === 1 ? '' : 's'} saved.`
          : 'Add a PDF to this course to link a source.';
      } catch {
        status.textContent = 'Restart your desktop Study-OS server to open course admin.';
      }
    }

    button.hidden = false;
    button.onclick = () => {
      window.StudyUI.closeSettings?.();
      course.innerHTML = boot.catalog.map((entry) =>
        `<option value="${esc(entry.courseId)}">${esc(entry.title)}</option>`).join('');
      if (selectedCourseId) course.value = selectedCourseId;
      if (filter) filter.value = '';
      document.getElementById('admin-add-files').disabled =
        !boot.canvasArchive?.hasResyncApp || !boot.canvasArchive.courses?.length;
      dialog.showModal();
      loadCourse();
    };
    course.onchange = () => {
      if (filter) filter.value = '';
      loadCourse();
    };
    if (filter) filter.oninput = () => renderExerciseOptions(exercise.value);
    exercise.onchange = showSavedLink;

    async function submitSourceLink(selectionFile) {
      submit.disabled = true;
      const selection = exercise.value;
      const courseId = course.value;
      try {
        const response = await fetch('/api/tutor/source-link', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ courseId, questionId: selection, path: selectionFile, page: Number(page.value) }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        delete bankCache[courseId];
        await loadCourse(selection);
        if (course.value === courseId) {
          status.textContent = selectionFile ? 'PDF page linked to this exercise.' : 'Extra PDF link removed.';
        }
      } catch (error) {
        status.textContent = error.message || 'Could not save the source link.';
        submit.disabled = false;
      }
    }

    form.onsubmit = async (event) => {
      event.preventDefault();
      await submitSourceLink(file.value);
    };
    if (clearBtn) {
      clearBtn.onclick = () => submitSourceLink('');
    }
    document.getElementById('admin-open-sync').onclick = () => {
      dialog.close();
      openCanvasSync('canvas');
    };
    document.getElementById('admin-add-files').onclick = () => {
      const entry = boot.catalog.find((item) => item.courseId === course.value);
      dialog.close();
      openCanvasFiles(String(entry?.canvasId || ''));
    };
    document.getElementById('admin-open-tutor').onclick = () => {
      dialog.close();
      window.StudyTutor.open();
    };
  }

  function bindCanvasSync() {
    const dialog = document.getElementById('canvas-sync-dialog');
    const form = document.getElementById('canvas-sync-form');
    const { mode, session, edToken, edRegion, rememberEd } = form.elements;
    const submit = form.querySelector('button[type="submit"]');
    const status = document.getElementById('canvas-sync-status');
    const log = document.getElementById('canvas-sync-log');
    const details = document.getElementById('canvas-sync-details');
    const importBtn = document.getElementById('canvas-sync-import');
    let pollTimer;
    let checking = false;
    let submitting = false;
    let refreshedRun;

    function updateFields() {
      document.getElementById('canvas-session-fields').hidden = mode.value === 'ed';
      document.getElementById('canvas-ed-fields').hidden = mode.value === 'canvas';
      session.disabled = mode.value === 'ed';
      session.required = !session.disabled;
      document.getElementById('canvas-ed-token-link').href = `https://edstem.org/${edRegion.value}/settings/api-tokens`;
    }

    function clearCredentials() {
      session.value = '';
      edToken.value = '';
    }

    mode.onchange = updateFields;
    edRegion.onchange = updateFields;
    for (const button of form.querySelectorAll('[data-paste-credential]')) {
      button.onclick = async () => {
        const field = form.elements[button.dataset.pasteCredential];
        field.focus();
        try {
          const value = (await navigator.clipboard.readText()).trim();
          if (dialog.open && field.offsetWidth && value) field.value = value;
        } catch {
          status.textContent = 'Paste into the selected field with ⌘V or Ctrl+V.';
        }
      };
    }

    async function request(action, options) {
      const response = await fetch('/api/canvas/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...options }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      return result;
    }

    async function readStatus() {
      if (checking || submitting) return;
      clearTimeout(pollTimer);
      checking = true;
      try {
        const state = await request('status');
        const running = ['preparing', 'syncing'].includes(state.phase);
        const minutes = Math.ceil(state.estimated_remaining_seconds / 60);
        status.textContent = (state.message || 'Canvas Sync is ready.')
          + (running && minutes > 0 ? ` About ${minutes} min remaining.` : '');
        log.textContent = state.log || '';
        details.hidden = !log.textContent;
        submit.disabled = running;
        importBtn.hidden = running || !boot.canvasArchive?.unimportedCount;
        if (running) {
          pollTimer = setTimeout(readStatus, 1800);
        } else if (state.finished && state.finished !== refreshedRun && ['done', 'notices'].includes(state.phase)) {
          for (const id of Object.keys(bankCache)) delete bankCache[id];
          await refreshBootstrap();
          refreshedRun = state.finished;
          importBtn.hidden = !boot.canvasArchive?.unimportedCount;
        }
      } catch (error) {
        status.textContent = error.message || 'Could not reach Canvas Sync. Reopen this dialog to retry.';
      } finally {
        checking = false;
      }
    }

    form.onsubmit = async (event) => {
      event.preventDefault();
      if (checking || submitting || submit.disabled) return;
      submitting = true;
      submit.disabled = true;
      importBtn.hidden = true;
      status.textContent = 'Starting sync…';
      const options = { mode: mode.value };
      if (mode.value !== 'ed') options.session = session.value.trim();
      if (mode.value !== 'canvas') {
        options.edToken = edToken.value.trim();
        options.edRegion = edRegion.value;
        options.rememberEd = rememberEd.checked;
      }
      clearCredentials();
      let started = false;
      try {
        await request('start', options);
        started = true;
      } catch (error) {
        status.textContent = error.message;
        submit.disabled = false;
      } finally {
        submitting = false;
      }
      if (started) await readStatus();
    };

    importBtn.onclick = async () => {
      importBtn.disabled = true;
      try {
        const count = await importCanvasCourses();
        importBtn.hidden = !boot.canvasArchive?.unimportedCount;
        status.textContent = count ? `Imported ${count} Canvas course${count === 1 ? '' : 's'}.` : 'No new courses to import.';
      } catch {
        status.textContent = 'Could not import courses. Check your Canvas-Archive folder.';
      } finally {
        importBtn.disabled = false;
      }
    };
    document.getElementById('canvas-sync-standalone').onclick = async () => {
      try {
        const result = await apiPost('/api/canvas/open-resync', {});
        status.textContent = result.message || 'Opened the standalone Canvas Sync app.';
      } catch {
        status.textContent = 'Could not launch the standalone app. Open it from Canvas-Archive.';
      }
    };
    dialog.addEventListener('close', clearCredentials);
    return (source) => {
      mode.value = source;
      updateFields();
      if (!dialog.open) {
        dialog.showModal();
        (source === 'ed' ? edToken : session).focus();
      }
      if (!submitting && !checking) {
        status.textContent = 'Connecting to Canvas Sync…';
        submit.disabled = true;
        readStatus();
      }
    };
  }

  async function saveForOffline(event) {
    const button = event.currentTarget;
    const valEl = document.getElementById('settings-offline-value');
    const showStatus = (message, valLabel = '') => {
      offlineStatus = message;
      const status = document.getElementById('offline-status');
      if (status) status.textContent = message;
      if (valEl && valLabel) {
        valEl.textContent = valLabel;
        valEl.classList.toggle('ios-val-live', valLabel === 'Saved');
      }
    };
    if (!navigator.serviceWorker) {
      showStatus('Offline saving is unavailable in this browser.', 'Unavailable');
      return;
    }
    button.disabled = true;
    showStatus('Saving notes and questions…', 'Saving…');
    try {
      const registration = await navigator.serviceWorker.register('./offline-worker.js');
      const worker = registration.installing || registration.waiting || registration.active;
      if (!worker) throw new Error('Offline worker missing');
      if (worker.state === 'installing') {
        await new Promise((resolve, reject) => {
          const onStateChange = () => {
            if (worker.state === 'installing') return;
            worker.removeEventListener('statechange', onStateChange);
            if (worker.state === 'redundant') reject(new Error('Offline install failed'));
            else resolve();
          };
          worker.addEventListener('statechange', onStateChange);
          onStateChange();
        });
      }
      showStatus('Saved for offline', 'Saved');
      toast('Saved notes & questions for offline use.');
    } catch {
      showStatus(
        navigator.serviceWorker.controller
          ? 'The saved copy is available. Connect to update it.'
          : 'Could not save. Check your connection and try again.',
        navigator.serviceWorker.controller ? 'Saved' : 'Retry'
      );
    } finally {
      button.disabled = false;
    }
  }

  function bindMemberAccess() {
    if (!members.enabled) return;
    const dialog = document.getElementById('member-dialog');
    const form = document.getElementById('member-form');
    const key = document.getElementById('member-key');
    const toggleBtn = document.getElementById('member-key-toggle');
    const feedback = document.getElementById('member-feedback');
    const submit = document.getElementById('member-submit-btn') || form.querySelector('button[type=submit]');

    const setFeedback = (text, kind = '') => {
      feedback.textContent = text || '';
      feedback.hidden = !text;
      feedback.classList.remove('is-error', 'is-success', 'is-loading', 'is-shake');
      if (kind) feedback.classList.add(`is-${kind}`);
      if (kind === 'error') {
        void feedback.offsetWidth;
        feedback.classList.add('is-shake');
      }
    };

    const dismiss = () => {
      try { sessionStorage.setItem('study-os-member-dismissed', '1'); } catch {}
      key.value = '';
      key.type = 'text';
      if (toggleBtn) toggleBtn.textContent = 'Hide';
      setFeedback('');
      dialog.close();
    };
    const show = () => {
      window.StudyUI.closeSettings?.();
      const pendingCode = window.StudyCommunity?.getPendingAccessCode?.() || '';
      if (!window.StudyCommunity?.isSignedIn?.() && window.StudyCommunity?.enabled && pendingCode) {
        window.StudyCommunity.requireProfile({
          allowDemo: true,
          forcePrompt: true,
          prefillCode: pendingCode,
        }).then(async (ok) => {
          if (!ok) return;
          await window.StudyRooms.restore().catch(() => {});
          await members.restore().catch(() => {});
          await syncCloudProgress().catch(() => {});
          await refreshBootstrap(false);
          syncSettingsRows();
        }).catch(() => {});
        return;
      }
      key.type = 'text';
      if (pendingCode && !key.value) key.value = pendingCode;
      if (toggleBtn) toggleBtn.textContent = 'Hide';
      setFeedback('');
      dialog.showModal();
      setTimeout(() => key.focus(), 20);
    };

    if (toggleBtn) {
      toggleBtn.onclick = () => {
        const nextVisible = key.type === 'password';
        key.type = nextVisible ? 'text' : 'password';
        toggleBtn.textContent = nextVisible ? 'Hide' : 'Show';
        toggleBtn.setAttribute('aria-label', nextVisible ? 'Hide access string' : 'Show access string');
      };
    }
    key.addEventListener('input', () => {
      if (feedback.classList.contains('is-error')) setFeedback('');
    });
    dialog.addEventListener('cancel', dismiss);
    document.getElementById('member-dismiss').onclick = dismiss;
    document.getElementById('btn-member-library').onclick = async () => {
      window.StudyUI.closeSettings?.();
      if (members.isUnlocked()) {
        try {
          await members.forget();
        } catch {
          toast('Browser storage did not clear. Clear the stored site data to forget the key.');
          return;
        }
        try { sessionStorage.removeItem('study-os-member-dismissed'); } catch {}
        await refreshArchiveViews();
        toast('Private PDF archive locked.');
        show();
      } else {
        await members.restore();
        if (members.isUnlocked()) {
          await refreshArchiveViews();
          toast('Private PDF archive restored.');
        } else {
          show();
        }
      }
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      const origLabel = submit.textContent;
      submit.disabled = true;
      submit.textContent = 'Unlocking…';
      setFeedback('Decrypting private PDF archive…', 'loading');
      try {
        const rawInput = String(key.value || '').trim().replace(/^["'`]+|["'`]+$/g, '');
        const isShortClassCode = /^[A-Za-z0-9_-]{4,24}$/.test(rawInput)
          && !/^sos1_/i.test(rawInput)
          && !/^[A-Z0-9]{3}-[A-Z0-9]{3}$/i.test(rawInput);
        if (isShortClassCode && window.StudyCommunity?.enabled) {
          if (!window.StudyCommunity.isSignedIn?.()) {
            window.StudyCommunity.setPendingAccessCode?.(rawInput);
            key.value = '';
            setFeedback('');
            dialog.close();
            toast(`Sign in (1 click) to activate class code ${rawInput.toUpperCase()} & unlock PDFs.`);
            const ok = await window.StudyCommunity.requireProfile({
              allowDemo: true,
              forcePrompt: true,
              prefillCode: rawInput,
            });
            if (ok) {
              await window.StudyRooms.restore().catch(() => {});
              await members.restore().catch(() => {});
              await syncCloudProgress().catch(() => {});
              await refreshBootstrap(false);
              syncSettingsRows();
            }
            return;
          }
          const res = await window.StudyCommunity.redeemAccessCode(rawInput);
          if (!res?.archiveUnlocked) {
            throw new Error('Access code saved, but temporary PDF archive access is currently disabled by the admin. Use Sync BI Canvas instead.');
          }
          window.StudyCommunity.clearPendingAccessCode?.();
          key.value = '';
          key.type = 'text';
          if (toggleBtn) toggleBtn.textContent = 'Hide';
          const totalQ = (boot.catalog || []).reduce((s, c) => s + Number(c.questionCount || 0), 0);
          setFeedback(`Temporary PDF pass activated (${totalQ} questions + original PDFs).`, 'success');
          dialog.close();
          toast('Access code accepted — course PDFs unlocked!');
          return;
        }
        const rawKey = rawInput.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        const remember = document.getElementById('member-remember').checked;
        const remembered = await members.unlock(rawKey, remember);
        if (window.StudyCommunity?.isAdmin?.()) {
          const canonKey = rawKey.startsWith('sos1_') ? rawKey : `sos1_${rawKey}`;
          window.StudyCommunity.saveAdminMemberKey?.(canonKey).catch(() => {});
        }
        key.value = '';
        key.type = 'text';
        if (toggleBtn) toggleBtn.textContent = 'Hide';
        await refreshArchiveViews();
        const totalQ = (boot.catalog || []).reduce((s, c) => s + Number(c.questionCount || 0), 0);
        setFeedback(`Archive unlocked (${totalQ} questions + original PDFs).`, 'success');
        dialog.close();
        toast(remember && !remembered
          ? `Private PDF archive unlocked for this visit (${totalQ} questions).`
          : `Private PDF archive unlocked (${totalQ} questions + PDFs).`);
      } catch (error) {
        setFeedback(error.message || 'Could not open the private archive.', 'error');
        key.focus();
        key.select?.();
      } finally {
        submit.disabled = false;
        submit.textContent = origLabel;
      }
    };
  }

  // ---------------------------------------------------------------------------
  // VIEW 2: EXAM SIMULATOR HUB (All 5 Subjects + Verified Past Papers + Progress)
  // ---------------------------------------------------------------------------
  let selectedExamFilter = 'all'; // 'all' | 'todo' | 'past' | 'done'

  const EXCLUDED_NON_EXAM_COLLS = new Set(['multchoice-2025', 'pandas-viz-exam2']);

  function getExamPaperCollections(cMeta) {
    const colls = cMeta.collections || [];
    const examColls = colls.filter((col) => {
      const id = String(col.id || '');
      if (EXCLUDED_NON_EXAM_COLLS.has(id)) return false;
      const qCount = Array.isArray(col.questionIds) ? col.questionIds.length : Number(col.questionCount || 0);
      if (Array.isArray(col.questionIds) && qCount === 0) return false;
      return (
        /^(E\d|WF-MOCK|exam-|nov19-mock|wiseflow-mock|sample-exam|mock-exam-|official-mock)/i.test(id) ||
        col.kind === 'mock_exam' ||
        col.kind === 'exam'
      );
    });
    return examColls;
  }

  function examSortYearScore(col) {
    const hay = `${col.id || ''} ${col.title || ''}`;
    const mYear = hay.match(/\b(20\d{2})\b/);
    if (mYear) {
      const yr = Number(mYear[1]) * 10;
      const isAutumn = /\b(?:autumn|fall|høst|host)\b/i.test(hay) || new RegExp(`${mYear[1]}\\s*[hf]\\b`, 'i').test(hay);
      const isSpring = /\b(?:spring|vår|var)\b/i.test(hay) || new RegExp(`${mYear[1]}\\s*[vs]\\b`, 'i').test(hay);
      return yr + (isAutumn ? 8 : isSpring ? 4 : 5);
    }
    const mShort = String(col.id || '').match(/^E(\d{2})([FS])/i);
    if (mShort) {
      return (2000 + Number(mShort[1])) * 10 + (mShort[2].toUpperCase() === 'F' ? 8 : 4);
    }
    return 0;
  }

  function classifyExamPaper(col, cMeta) {
    const id = String(col.id || '');
    const cid = String(cMeta?.courseId || '');
    const qIds = Array.isArray(col.questionIds) ? col.questionIds : [];
    const qCount = qIds.length || Number(col.questionCount || 0);
    const colProv = window.StudyProvenance?.describeCollection?.(col, cid);
    const defaultDur = Number(cMeta?.examInfo?.durationMinutes || 180);

    // Explicit verified durations where collection omitted durationMinutes
    let durMin = Number(col.durationMinutes || 0);
    if (!durMin) {
      if (id === 'sample-exam') durMin = 60;
      else if (id === 'official-mock-2') durMin = 60;
      else if (id === 'official-mock') durMin = 45;
      else if (id === 'wiseflow-mock-1') durMin = 180;
      else if (cid === 'econ-2522' && /^E(23F|24S)$/i.test(id) && qCount > 0 && qCount < 12) durMin = 90;
      else durMin = defaultDur;
    }

    const isOfficialSample = id === 'sample-exam' || /^official-mock/i.test(id);
    const isSynthetic = Boolean(colProv?.synthetic) || col.kind === 'mock_exam' || col.kind === 'mock' || /^(WF-MOCK|nov19-mock|wiseflow-mock|mock-exam)/i.test(id);
    const isPartialPast = !isSynthetic && !isOfficialSample && cid === 'econ-2522' && !col.translatedPractice && qCount > 0 && qCount < 12;
    const isParallelCopy = Boolean(col.duplicateOf);
    const isFreshTranslated = Boolean(col.translatedPractice) && !isParallelCopy;
    const cachedCol = (bankCache[cid]?.collections || []).find((x) => x && x.id === id);
    const customPriority = Number(col.priorityRank || cachedCol?.priorityRank || 0);
    const priorityRank = Number.isFinite(customPriority) && customPriority > 0 ? customPriority : null;

    if (!isSynthetic && !isOfficialSample) {
      let badgeText = isPartialPast ? 'Partial Past Exam' : 'Full Past Exam';
      let badgeClass = isPartialPast ? 'exam-type-partial' : 'exam-type-past';
      let tooltip = isPartialPast
        ? `Official BI past paper extract (${qCount} text-complete questions online; original PDF figures require BI Canvas sync or archive).`
        : 'Verified full official BI past examination paper.';
      let baseScore = isPartialPast ? 60000 : 180000;
      if (isFreshTranslated) {
        const isNewestBonus = /2026/.test(String(col.title || ''));
        badgeText = isNewestBonus ? 'Newest · Fresh Paper' : 'Fresh Translated';
        badgeClass = 'exam-type-fresh';
        tooltip = 'Unique Norwegian BI exam sitting translated into English — zero overlap with the native English EXC 3420 papers.';
        baseScore = isNewestBonus ? 210000 : 140000;
      } else if (isParallelCopy) {
        badgeText = 'Parallel Copy';
        badgeClass = 'exam-type-parallel';
        tooltip = `Norwegian-to-English parallel copy of ${col.duplicateOf} (already available as a native interactive English exam above).`;
        baseScore = 30000;
      }
      return {
        group: 'past',
        tier: isParallelCopy ? 'parallel_past' : isPartialPast ? 'partial_past' : 'full_past',
        badgeText,
        badgeClass,
        tooltip,
        provSummary: colProv || null,
        durMin,
        qCount,
        qIds,
        isPast: true,
        isFullPast: !isPartialPast && !isParallelCopy,
        isParallelCopy,
        priorityRank,
        sortScore: (priorityRank ? (300000 - priorityRank * 1000) : (baseScore + examSortYearScore(col))),
      };
    }

    if (isOfficialSample) {
      return {
        group: 'mock',
        tier: 'official_sample',
        badgeText: id === 'sample-exam' ? 'Official BI Sample' : 'Official Short Mock',
        badgeClass: 'exam-type-sample',
        tooltip: 'Official BI sample or short rehearsal paper — shorter than a full 3-hour final exam.',
        provSummary: colProv || null,
        durMin,
        qCount,
        qIds,
        isPast: false,
        isFullPast: false,
        priorityRank,
        sortScore: priorityRank ? (300000 - priorityRank * 1000) : (50000 + qCount),
      };
    }

    const modelShort = colProv?.llmModel
      ? colProv.llmModel.replace(/\s*\(legacy[^)]*\)/i, '').replace(/Antigravity format/i, 'Antigravity')
      : '';
    const isBlueprintMock = id === 'wiseflow-mock-nov19-blueprint';
    return {
      group: 'mock',
      tier: 'ai_mock',
      badgeText: isBlueprintMock ? 'Official Blueprint Mock' : (durMin >= 150 ? 'AI Full Mock' : 'AI Rehearsal Mock'),
      badgeClass: 'exam-type-ai',
      tooltip: `Synthetically constructed mock paper${modelShort ? ` (${modelShort})` : ''} matching official BI exam format.`,
      provSummary: colProv || null,
      durMin,
      qCount,
      qIds,
      isPast: false,
      isFullPast: false,
      priorityRank,
      sortScore: priorityRank
        ? (300000 - priorityRank * 1000)
        : ((isBlueprintMock ? 25000 : 10000) + durMin * 10 + qCount),
    };
  }

  function computeExamPaperProgress(qIds, records, attemptsByQid, savedResult = null, col = null) {
    if (typeof coreComputeExamPaperProgress === 'function') {
      return coreComputeExamPaperProgress(qIds, records, attemptsByQid, savedResult, col);
    }
    const total = qIds.length;
    let done = 0;
    let revisit = 0;
    let inProgress = 0;
    let firstUndoneIdx = 0;
    let foundUndone = false;
    let accSum = 0;
    let accCount = 0;

    qIds.forEach((qid, idx) => {
      const rec = records[qid];
      const st = rec?.status || 'not_started';
      if (st === 'done') {
        done++;
      } else {
        if (!foundUndone) {
          firstUndoneIdx = idx;
          foundUndone = true;
        }
        if (st === 'revisit') revisit++;
        else if (st === 'in_progress') inProgress++;
      }
      const latestAcc = attemptsByQid.get(qid);
      if (Number.isFinite(latestAcc)) {
        accSum += latestAcc;
        accCount++;
      }
    });

    const touched = done + revisit + inProgress;
    const attempted = done + revisit;
    const hasFullCoverage = total > 0 && attempted >= total;
    const flawless = total > 0 && done >= total && revisit === 0;
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    const hasPassingCoverage = hasFullCoverage && pct >= 40;
    const revisitPct = total > 0 ? Math.min(100 - pct, Math.round((revisit / total) * 100)) : 0;
    const hasSavedSit = Boolean(savedResult && Number.isFinite(Number(savedResult.bestPct ?? savedResult.lastPct)));
    const savedCompletedAttempts = savedResult ? inferCompletedAttempts(savedResult) : 0;
    const savedBestGraded = Math.max(Number(savedResult?.bestGradedCount || 0), Number(savedResult?.gradedCount || 0));
    const status = savedCompletedAttempts > 0 || (total > 0 && done >= total) || hasPassingCoverage || (hasSavedSit && savedBestGraded >= Math.max(1, total))
      ? 'completed'
      : touched > 0 || hasSavedSit
      ? 'in_progress'
      : 'not_started';
    const avgAccPct = accCount > 0 ? Math.round((accSum / accCount) * 100) : null;

    const completedAttempts = savedResult
      ? Math.max(savedCompletedAttempts, hasPassingCoverage || (total > 0 && done >= total) ? 1 : 0)
      : (status === 'completed' ? 1 : 0);
    const hasCompletedSit = Boolean(hasSavedSit && (completedAttempts > 0 || status === 'completed'));

    // Resolve BI Letter Grade (official/derived when completed or 100% passing coverage; partial sits stay 'estimate')
    let grade = null;
    let gradeSource = '';
    let bestPct = null;
    let lastPct = null;
    const derivedFullPct = total > 0
      ? (accCount >= total && avgAccPct != null ? avgAccPct : Math.round((done / total) * 100))
      : null;
    if (hasSavedSit) {
      const savedBest = Math.round(Number(savedResult.bestPct ?? savedResult.lastPct));
      const useDerivedUpgrade = hasPassingCoverage && derivedFullPct != null && derivedFullPct > savedBest && savedCompletedAttempts === 0;
      bestPct = useDerivedUpgrade ? derivedFullPct : savedBest;
      lastPct = Math.round(Number(savedResult.lastPct ?? bestPct));
      grade = gradeFromPct(bestPct);
      gradeSource = hasCompletedSit || hasPassingCoverage ? 'official' : 'estimate';
    } else if (hasPassingCoverage && derivedFullPct != null) {
      bestPct = derivedFullPct;
      lastPct = derivedFullPct;
      grade = gradeFromPct(derivedFullPct);
      gradeSource = 'derived';
    } else if (avgAccPct != null && total > 0) {
      const fullCoverage = accCount >= total || status === 'completed';
      bestPct = avgAccPct;
      lastPct = avgAccPct;
      grade = gradeFromPct(avgAccPct);
      gradeSource = fullCoverage ? 'derived' : 'estimate';
    }

    const gradingMode = savedResult?.gradingKind || col?.gradingMode || '';
    const gradingLabel = gradingMode === 'auto'
      ? 'Auto-graded'
      : gradingMode === 'rubric'
      ? 'Rubric-graded'
      : gradingMode === 'mixed'
      ? 'Auto + Rubric'
      : '';
    const bestHintsUsed = savedResult && savedResult.bestHintsUsed != null && Number.isFinite(Number(savedResult.bestHintsUsed))
      ? Math.max(0, Math.round(Number(savedResult.bestHintsUsed)))
      : null;
    const bestRefQCount = savedResult && savedResult.bestRefQCount != null && Number.isFinite(Number(savedResult.bestRefQCount))
      ? Math.max(0, Math.round(Number(savedResult.bestRefQCount)))
      : null;
    const bestRefSec = savedResult && savedResult.bestRefSec != null && Number.isFinite(Number(savedResult.bestRefSec))
      ? Math.max(0, Math.round(Number(savedResult.bestRefSec)))
      : 0;
    const openBookExam = Boolean(savedResult?.openBookExam);
    const bestRawPct = savedResult && Number.isFinite(Number(savedResult.bestRawPct))
      ? Math.round(Number(savedResult.bestRawPct))
      : bestPct;
    const bestCleanPct = savedResult && savedResult.bestCleanPct != null && Number.isFinite(Number(savedResult.bestCleanPct))
      ? Math.round(Number(savedResult.bestCleanPct))
      : null;
    const bestCleanGrade = bestCleanPct != null ? gradeFromPct(bestCleanPct) : null;
    const attemptHistory = Array.isArray(savedResult?.attemptHistory) ? savedResult.attemptHistory : [];

    return {
      total,
      done,
      revisit,
      inProgress,
      touched,
      attempted,
      flawless,
      pct: flawless ? 100 : pct,
      revisitPct: flawless ? 0 : revisitPct,
      status,
      avgAccPct,
      firstUndoneIdx,
      grade,
      gradeSource,
      bestPct,
      bestRawPct,
      lastPct,
      bestHintsUsed,
      bestRefQCount,
      bestRefSec,
      openBookExam,
      bestCleanPct,
      bestCleanGrade,
      completedAttempts,
      attemptHistory,
      savedResult,
      gradingMode,
      gradingLabel,
      isGradeA: Boolean(grade && gradeSource !== 'estimate' && grade.letter === 'A'),
    };
  }

  function renderExamsHub(focusCourseId = '') {
    const root = document.getElementById('exams-hub-root');
    if (isStaticWeb) recomputeWebAnalytics();
    if (!boot.catalog.length) {
      root.innerHTML = '<div class="panel"><p>No course banks loaded.</p></div>';
      return;
    }

    ensureExamCountdownTicker();
    const nowExamsMs = Date.now();
    const sortedCourses = [...boot.catalog].sort((a, b) => compareCoursesByExamLifecycle(a, b, nowExamsMs));

    const records = boot.progress?.records || {};
    const pausedRun = window.StudyRunner?.getRun?.() || null;
    const examResultsMap = loadExamResultsMap();
    const attemptsByQid = new Map();
    if (isStaticWeb) {
      const ws = loadWebState();
      for (const a of ws.attempts || []) {
        if (a?.questionId && Number.isFinite(Number(a.qualityAccuracy))) {
          attemptsByQid.set(a.questionId, Number(a.qualityAccuracy));
        }
      }
    } else {
      for (const [qid, rec] of Object.entries(records)) {
        if (Number.isFinite(Number(rec?.lastAccuracy))) {
          attemptsByQid.set(qid, Number(rec.lastAccuracy));
        }
      }
    }

    // Aggregate global exam progress & BI grades across all active courses
    let globalPapersTotal = 0;
    let globalPapersDone = 0;
    let globalPapersInProg = 0;
    let globalFullPastTotal = 0;
    let globalFullPastDone = 0;
    let globalAGrades = 0;
    let globalNeedsA = 0;
    let globalGradePctSum = 0;
    let globalGradedPapers = 0;
    let globalQsTotal = 0;
    let globalQsDone = 0;
    let globalCompletedAttempts = 0;

    const coursePrepared = sortedCourses.map((c) => {
      const maint = getCourseMaintenance(c.courseId);
      const maintLocked = Boolean(maint && !canBypassCourseMaintenance());
      const rawColls = getExamPaperCollections(c);
      const papers = rawColls.map((col) => {
        const meta = classifyExamPaper(col, c);
        const savedRes = examResultsMap[`${c.courseId}:${col.id}`] || null;
        const prog = computeExamPaperProgress(meta.qIds, records, attemptsByQid, savedRes, col);
        return { col, meta, prog };
      });
      if (!maintLocked) {
        for (const p of papers) {
          if (p.meta.isParallelCopy) continue;
          globalPapersTotal++;
          if (p.prog.status === 'completed') globalPapersDone++;
          else if (p.prog.status === 'in_progress') globalPapersInProg++;
          if (p.meta.isFullPast) {
            globalFullPastTotal++;
            if (p.prog.status === 'completed') globalFullPastDone++;
          }
          if (p.prog.grade && p.prog.gradeSource !== 'estimate') {
            globalGradedPapers++;
            globalGradePctSum += Number(p.prog.bestPct || 0);
            if (p.prog.grade.letter === 'A') globalAGrades++;
            else globalNeedsA++;
          } else {
            globalNeedsA++;
          }
          globalQsTotal += p.prog.total;
          globalQsDone += p.prog.flawless ? p.prog.total : Math.min(p.prog.total, p.prog.done);
          globalCompletedAttempts += Number(p.prog.completedAttempts || 0);
        }
      }
      return { c, maint, maintLocked, papers };
    });

    const globalQPct = globalQsTotal > 0 ? Math.min(100, Math.round((globalQsDone / globalQsTotal) * 100)) : 0;
    const globalAvgPct = globalGradedPapers > 0 ? Math.round(globalGradePctSum / globalGradedPapers) : null;
    const globalAvgGrade = globalAvgPct != null ? gradeFromPct(globalAvgPct) : null;

    const renderPackCard = (c, item) => {
      const { col, meta, prog } = item;
      const g = prog.grade;
      const isOfficialOrFullGrade = Boolean(g && prog.gradeSource !== 'estimate');
      const hasBestAttempt = Boolean(isOfficialOrFullGrade && prog.bestPct != null);
      const compCount = Number(prog.completedAttempts || 0);
      const bestHints = prog.bestHintsUsed;
      const bestRefs = prog.bestRefQCount;
      const openBook = Boolean(prog.openBookExam || c.courseId === 'prog-3021');
      const isCleanBest = bestHints === 0 && (openBook || bestRefs === 0 || bestRefs == null);

      let rightBadgeHtml = '';
      if (isOfficialOrFullGrade) {
        const star = g.letter === 'A' ? `${uiIco('star', { size: 11 })} ` : '';
        const aidBits = [];
        if (isCleanBest) aidBits.push(openBook ? 'Clean (0 hints)' : 'Clean closed-book');
        if (bestHints > 0) aidBits.push(`${bestHints} hint${bestHints === 1 ? '' : 's'}`);
        if (bestRefs > 0) aidBits.push(`Ref on ${bestRefs} Q${bestRefs === 1 ? '' : 's'}${prog.bestRefSec ? ` (${formatAttemptDuration(prog.bestRefSec)})` : ''}`);
        const rawNote = prog.bestRawPct && prog.bestRawPct !== prog.bestPct ? ` (raw ${prog.bestRawPct}%)` : '';
        const tip = `${prog.gradingLabel || 'Graded'} · Best ${prog.bestPct}%${rawNote} (BI Grade ${g.letter} · ${g.label})${aidBits.length ? ` · ${aidBits.join(', ')}` : ''} · ${compCount} completed attempt${compCount === 1 ? '' : 's'}`;
        rightBadgeHtml = `<span class="exam-grade-medal ${g.cls}" title="${esc(tip)}"><b>${star}${g.letter}</b><small>${prog.bestPct}%</small></span>`;
      } else if (prog.status === 'in_progress') {
        rightBadgeHtml = `<span class="exam-status-pill is-prog">In progress</span>`;
      } else {
        rightBadgeHtml = `<span class="exam-status-pill is-todo">Not started</span>`;
      }

      const qUnit = c.courseId === 'prog-3021'
        ? (meta.qCount === 1 ? 'task' : 'tasks')
        : (meta.qCount === 1 ? 'Q' : 'Qs');
      const metaBits = [
        meta.qCount ? `${meta.qCount} ${qUnit}` : '',
        `${meta.durMin} min`,
        prog.gradingLabel,
        prog.revisit > 0 ? `${prog.revisit} revisit` : '',
      ].filter(Boolean).join(' · ');

      // Best attempt + hint/reference status + completed attempts strip
      const isFlawless = Boolean(prog.flawless || (prog.total > 0 && prog.done >= prog.total && prog.revisit === 0));
      const histComplete = (prog.attemptHistory || []).filter((h) => h && h.complete && Number.isFinite(Number(h.pct)));
      const scoreDelta = histComplete.length >= 2
        ? Math.round(Number(prog.bestPct || 0) - Number(histComplete[histComplete.length - 1].pct || 0))
        : 0;
      let bestSummaryHtml = '';
      if (hasBestAttempt) {
        const bestStar = g.letter === 'A' ? `${uiIco('star', { size: 11 })} ` : '';
        const chips = [];
        if (isFlawless) {
          chips.push(`<span class="exam-flawless-pill" title="100% of questions mastered — zero missed items remaining">${uiIco('star', { size: 11 })} Flawless</span>`);
        } else if (isCleanBest) {
          chips.push(`<span class="exam-hint-chip is-clean" title="${openBook ? 'Best attempt completed with 0 hints' : 'Best attempt completed closed-book with 0 hints & 0 reference opens'}">${uiIco('check', { size: 11 })} Clean</span>`);
        }
        if (scoreDelta > 0) {
          chips.push(`<span class="exam-delta-chip" title="Improved +${scoreDelta}% from your first completed attempt">+${scoreDelta}% ↑</span>`);
        }
        if (bestHints > 0) {
          chips.push(`<span class="exam-hint-chip is-assisted" title="Best attempt used ${bestHints} hint${bestHints === 1 ? '' : 's'}${prog.bestRawPct && prog.bestRawPct !== prog.bestPct ? ` (raw ${prog.bestRawPct}% → ${prog.bestPct}%)` : ''}${prog.bestCleanGrade ? ` · Clean best: ${prog.bestCleanGrade.letter} ${prog.bestCleanPct}%` : ''}">${uiIco('lightbulb', { size: 12 })} ${bestHints} hint${bestHints === 1 ? '' : 's'}</span>`);
        }
        if (bestRefs > 0) {
          chips.push(`<span class="exam-hint-chip ${openBook ? 'is-info' : 'is-assisted'}" title="Reference consulted on ${bestRefs} Q${bestRefs === 1 ? '' : 's'}${prog.bestRefSec ? ` (${formatAttemptDuration(prog.bestRefSec)})` : ''}${openBook ? ' · open-book exam (0% penalty)' : ' · -10%/Q closed-book adjustment'}">${uiIco('book', { size: 12 })} ${bestRefs} ref</span>`);
        }
        bestSummaryHtml = `<span class="exam-best-label">Best <b class="exam-inline-grade ${g.cls}">${bestStar}${g.letter} · ${prog.bestPct}%</b></span>${chips.join('')}`;
      } else if (prog.status === 'in_progress') {
        const leftQs = Math.max(0, prog.total - (prog.attempted ?? (prog.done + prog.revisit)));
        bestSummaryHtml = `<span class="exam-best-label muted">${leftQs > 0 ? `${leftQs} Q${leftQs === 1 ? '' : 's'} left to grade` : 'In progress'}</span>`;
      } else {
        bestSummaryHtml = `<span class="exam-best-label muted">Ready · Target A</span>`;
      }

      const canInspectHistory = Boolean(prog.savedResult || prog.attemptHistory.length > 0);
      const compLabel = compCount > 0 ? `${compCount}× cleared` : '0×';
      const attemptsBadgeHtml = canInspectHistory
        ? `<button type="button" class="exam-attempts-pill is-clickable ${compCount >= 2 ? 'is-multi' : ''}" data-exam-history="${esc(c.courseId)}:${esc(col.id)}" data-exam-history-title="${esc(examLabel(col.title))}" title="Inspect best attempt &amp; completion history">${esc(compLabel)} ▾</button>`
        : `<span class="exam-attempts-pill ${compCount > 0 ? (compCount >= 2 ? 'is-multi' : '') : 'is-zero'}">${esc(compLabel)}</span>`;

      const attemptStripHtml = `
        <div class="exam-attempt-strip">
          <div class="exam-attempt-best">${bestSummaryHtml}</div>
          <div class="row-actions" style="gap:4px">
            <button type="button" class="exam-share-pill" data-share-exam-course="${esc(c.courseId)}" data-share-exam-coll="${esc(col.id)}" data-share-exam-title="${esc(examLabel(col.title))}" title="Share exam playlist or study together" aria-label="Share ${esc(examLabel(col.title))}">↗ Share</button>
            ${attemptsBadgeHtml}
          </div>
        </div>
      `;

      const cardClasses = [
        'exam-pack-card',
        'exam-pack-clickable',
        meta.isPast ? 'exam-pack-official' : '',
        isFlawless ? 'is-flawless' : '',
        prog.isGradeA ? 'is-grade-a' : prog.status === 'completed' ? 'is-completed' : prog.status === 'in_progress' ? 'is-in-progress' : '',
      ].filter(Boolean).join(' ');

      const fillClass = isFlawless || prog.isGradeA
        ? 'is-grade-a'
        : isOfficialOrFullGrade
        ? g.cls
        : prog.status === 'completed'
        ? 'is-done'
        : '';

      const nextRunNum = Math.max(2, compCount + 1);
      let slotLeft = '';
      let slotRight = '';
      let slotRightHtml = '';
      if (isFlawless) {
        slotLeft = `<strong>${uiIco('star', { size: 12 })} 100% Flawless</strong><span>${prog.total}/${prog.total} mastered</span>`;
        slotRight = `Retake #${nextRunNum}`;
        slotRightHtml = `Retake #${nextRunNum} ${uiIco('refresh', { size: 12 })}`;
      } else if (prog.isGradeA) {
        const leftToPerfect = prog.revisit > 0 ? `${prog.revisit} to 100% ★` : `${prog.done}/${prog.total} done`;
        slotLeft = `<strong>${uiIco('star', { size: 12 })} Grade A · ${prog.bestPct}%</strong><span>${leftToPerfect}</span>`;
        slotRight = prog.revisit > 0 ? `Fix ${prog.revisit} → 100%` : `Retake #${nextRunNum}`;
        slotRightHtml = prog.revisit > 0 ? `Fix ${prog.revisit} → 100% ★` : `Retake #${nextRunNum} ${uiIco('refresh', { size: 12 })}`;
      } else if (isOfficialOrFullGrade) {
        slotLeft = `<strong>Grade ${g.letter} · ${prog.bestPct}%</strong><span>+${g.toA}% to A</span>`;
        slotRight = prog.revisit > 0 ? `Fix ${prog.revisit} → A` : `Retake #${nextRunNum} →`;
        slotRightHtml = esc(slotRight);
      } else if (prog.status === 'completed') {
        slotLeft = `<strong>${uiIco('check', { size: 12 })} Cleared</strong><span>${prog.done}/${prog.total} done</span>`;
        slotRight = `Retake #${nextRunNum}`;
        slotRightHtml = `Retake #${nextRunNum} ${uiIco('refresh', { size: 12 })}`;
      } else if (prog.status === 'in_progress') {
        slotLeft = `<strong>${prog.pct}%</strong><span>${prog.done}/${prog.total} done</span>`;
        slotRight = 'Continue →';
        slotRightHtml = esc(slotRight);
      } else {
        slotLeft = `<strong>0%</strong><span>${meta.qCount ? `0/${meta.qCount} ${qUnit}` : 'Ready'} · Target A</span>`;
        slotRight = 'Play →';
        slotRightHtml = esc(slotRight);
      }

      const isPausedThisPaper = Boolean(
        pausedRun
        && !pausedRun.paperSubmitted
        && pausedRun.mode === 'exam'
        && pausedRun.courseMeta?.courseId === c.courseId
        && String(pausedRun.examCollectionId || '') === String(col.id)
        && pausedRun.examStyle === selectedExamStyle
      );
      if (isPausedThisPaper) {
        slotRight = 'Resume paused →';
        slotRightHtml = esc(slotRight);
      }

      const barPct = isFlawless ? 100 : prog.pct;
      const isFreshRetake = Boolean(!isPausedThisPaper && (isFlawless || (prog.status === 'completed' && prog.revisit === 0)));
      const startIdx = selectedExamStyle === 'guided' && !isFreshRetake && (prog.status === 'in_progress' || prog.revisit > 0) ? prog.firstUndoneIdx : 0;

      const provTipPayload = window.StudyProvenance?.buildCollectionTipPayload?.(meta.provSummary, meta.badgeText);
      const examBadgeHtml = provTipPayload && window.StudyProvenance?.hoverBadgeHtml
        ? window.StudyProvenance.hoverBadgeHtml({
            badgeText: meta.badgeText,
            badgeClass: meta.badgeClass,
            payload: provTipPayload,
            ariaLabel: meta.tooltip,
          })
        : `<span class="prov-badge ${meta.badgeClass}" title="${esc(meta.tooltip)}">${esc(meta.badgeText)}</span>`;

      return `<div class="${cardClasses}" role="button" tabindex="0" aria-label="${esc(examLabel(col.title))} — ${esc(slotRight)}" data-sit-course="${esc(c.courseId)}" data-sit-coll="${esc(col.id)}" data-sit-dur="${meta.durMin}" data-sit-title="${esc(examLabel(col.title))}" data-sit-start-idx="${startIdx}" data-sit-retake="${isFreshRetake ? '1' : '0'}" data-sit-comp-count="${compCount}" data-sit-flawless="${isFlawless ? '1' : '0'}">
        <div class="exam-pack-body">
          <div class="exam-pack-top">
            ${examBadgeHtml}
            ${rightBadgeHtml}
          </div>
          <strong class="exam-pack-title">${esc(examLabel(col.title))}</strong>
          <small class="muted exam-pack-meta">${esc(metaBits)}</small>
          ${attemptStripHtml}
        </div>
        <div class="exam-card-prog-cta ${prog.isGradeA ? 'is-grade-a' : prog.status === 'in_progress' ? 'is-active' : ''}">
          <div class="exam-card-prog-row">
            <span class="exam-card-prog-stat">${slotLeft}</span>
            <span class="exam-card-prog-cue">${slotRightHtml}</span>
          </div>
          <div class="exam-prog-track is-card-cta" role="progressbar" aria-valuenow="${barPct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(examLabel(col.title))} progress">
            <div class="exam-prog-fill ${fillClass}" style="width:${barPct}%"></div>
            ${prog.revisitPct > 0 ? `<div class="exam-prog-revisit" style="width:${prog.revisitPct}%;left:${barPct}%"></div>` : ''}
          </div>
        </div>
      </div>`;
    };

    const matchesFilter = (item) => {
      if (selectedExamFilter === 'todo') return item.prog.status !== 'completed';
      if (selectedExamFilter === 'done') return item.prog.status === 'completed';
      if (selectedExamFilter === 'past') return item.meta.isPast;
      if (selectedExamFilter === 'needs_a') return !item.prog.isGradeA;
      return true;
    };

    const cardsHtml = coursePrepared
      .map(({ c, maint, maintLocked, papers }) => {
        const daysLeft = daysUntilDateStr(c.examInfo?.date);
        const targetMs = examTargetMs(c.examInfo);
        const examLc = getExamLifecycle(c.examInfo, nowExamsMs);
        const isExamDone = examLc.status === 'completed';
        const loggedOfficial = isExamDone
          ? (window.StudyGradesMetrics?.getLoggedGradeForCourse?.(c.courseId, c.code) || null)
          : null;
        const officialGradeText = loggedOfficial?.grade
          ? (loggedOfficial.grade === 'PASS' ? 'Pass' : loggedOfficial.grade === 'FAIL' ? 'Fail' : loggedOfficial.grade)
          : '';
        const dbhFallbackCode = c.courseId === 'math-2588' ? 'EBA1180' : '';
        const dbhEntry = window.StudyMajorTracks?.getDbhEntry?.(c.code, '8241', dbhFallbackCode) || null;
        const examTip = formatExamHoverTip(c.examInfo, targetMs, dbhEntry?.examFormat || c.examFormat);
        const examFmtPillHtml = renderExamFormatPillHtml(
          resolveExamFormatPill(c.examInfo, dbhEntry?.examFormat || c.examFormat || null),
          { compact: true }
        );
        const daysPill = isExamDone
          ? (officialGradeText
              ? `<button type="button" class="badge good course-exam-done-pill is-clickable" data-open-official-grade="${esc(c.courseId)}" data-og-code="${esc(c.code)}" data-og-title="${esc(c.title)}" title="Official grade logged (${esc(officialGradeText)}) — click to view stats or edit">${uiIco('check', { size: 11 })} Official ${esc(officialGradeText)}</button>`
              : `<span class="badge good course-exam-done-pill exam-tip-host" data-exam-tip="${esc(`Exam completed (${examLc.dateLabel || c.examInfo?.date || ''}) · Log your official grade once results arrive`)}" tabindex="0">${uiIco('check', { size: 11 })} Exam done${examLc.dateLabel ? ` · ${esc(examLc.dateLabel)}` : ''}</span>`)
          : Number.isFinite(targetMs) && targetMs > nowExamsMs - 14400_000
            ? `<span class="badge exam-tip-host ${daysLeft !== null && daysLeft <= 14 && daysLeft >= 0 ? 'warn' : 'gold'}" data-exam-tip="${esc(examTip)}" aria-label="${esc(examTip)}" tabindex="0"><span class="exam-countdown-live" data-exam-target-ms="${targetMs}" data-exam-countdown-mode="exam">${esc(formatExamCountdown(targetMs, 'exam'))}</span></span>`
            : '';
        const mathPrep = c.courseId === 'math-2588' && c.obsidian?.practiceNote
          ? publicReferenceUrl(c.obsidian.practiceNote)
          : '';
        const maintBadgeHtml = maint
          ? `<span class="badge maintenance" title="${esc(maint.eta)}">${maintLocked ? esc(maint.badge) : 'Maintenance · Admin'}</span>`
          : '';

        if (maintLocked) {
          return `
            <section class="panel exam-course-card course-card-maintenance" id="exam-card-${esc(c.courseId)}" style="border-left-color:${esc(c.color)}">
              <div class="row-between" style="margin-top:0">
                <div style="flex:1;min-width:260px">
                  <span class="eyebrow exam-course-eyebrow" style="--course-accent:${esc(c.color)}">${esc(c.code)} · ${esc(maint.eta)}</span>
                  <h2>${esc(c.title)}</h2>
                  <p class="muted" style="font-size:13.5px;margin:6px 0 0">${esc(maint.detail)}</p>
                </div>
                <div class="row-actions">
                  ${examFmtPillHtml}
                  ${maintBadgeHtml}
                  ${daysPill}
                  <button type="button" class="ghost-btn" data-exam-ref="${esc(c.courseId)}">Reference</button>
                </div>
              </div>
            </section>
          `;
        }

        const compareExamPapers = (a, b) => {
          const ra = Number(a.meta.priorityRank || a.col?.priorityRank || 0);
          const rb = Number(b.meta.priorityRank || b.col?.priorityRank || 0);
          if (ra > 0 && rb > 0 && ra !== rb) return ra - rb;
          if (ra > 0 && !(rb > 0)) return -1;
          if (rb > 0 && !(ra > 0)) return 1;
          return b.meta.sortScore - a.meta.sortScore;
        };
        const cPastPapersAll = papers.filter((p) => p.meta.group === 'past').sort(compareExamPapers);
        const cPastPapers = cPastPapersAll.filter((p) => !p.meta.isParallelCopy);
        const cParallelPapers = cPastPapersAll.filter((p) => p.meta.isParallelCopy);
        const cMockPapers = papers.filter((p) => p.meta.group !== 'past' && !p.meta.isParallelCopy).sort(compareExamPapers);
        const cUniquePapers = [...cPastPapers, ...cMockPapers];
        const visPast = cPastPapers.filter(matchesFilter);
        const visParallel = cParallelPapers.filter(matchesFilter);
        const visMocks = cMockPapers.filter(matchesFilter);

        const cPapersDone = cUniquePapers.filter((p) => p.prog.status === 'completed').length;
        const cFlawlessCount = cUniquePapers.filter((p) => p.prog.flawless).length;
        const cPastDone = cPastPapers.filter((p) => p.prog.status === 'completed').length;
        const cQsTotal = cUniquePapers.reduce((s, p) => s + p.prog.total, 0);
        const cQsDone = cUniquePapers.reduce((s, p) => s + (p.prog.flawless ? p.prog.total : Math.min(p.prog.total, p.prog.done)), 0);
        const cPct = cQsTotal > 0 ? Math.min(100, Math.round((cQsDone / cQsTotal) * 100)) : 0;
        const cGraded = cUniquePapers.filter((p) => p.prog.grade && p.prog.gradeSource !== 'estimate');
        const cACount = cGraded.filter((p) => p.prog.grade.letter === 'A').length;
        const cAvgPct = cGraded.length ? Math.round(cGraded.reduce((s, p) => s + Number(p.prog.bestPct || 0), 0) / cGraded.length) : null;
        const cAvgGrade = cAvgPct != null ? gradeFromPct(cAvgPct) : null;
        const cCompletedAttempts = cUniquePapers.reduce((s, p) => s + Number(p.prog.completedAttempts || 0), 0);

        // Collect all unique missed/revisit question IDs across this course's unique exam papers for 1-click Boss-Fix
        const cMissedQids = [];
        const cMissedSeen = new Set();
        for (const p of cUniquePapers) {
          for (const qid of (p.meta.qIds || [])) {
            if (records[qid]?.status === 'revisit' && !cMissedSeen.has(qid)) {
              cMissedSeen.add(qid);
              cMissedQids.push(qid);
            }
          }
        }
        const masteryPipsHtml = cUniquePapers.length > 1
          ? `<div class="exam-mastery-rail" aria-label="Paper mastery overview">
              <div class="exam-mastery-pips">${cUniquePapers.map((p) => {
                const isFl = Boolean(p.prog.flawless);
                const gLet = p.prog.grade && p.prog.gradeSource !== 'estimate' ? p.prog.grade.letter : '';
                const pipCls = isFl
                  ? 'is-flawless'
                  : gLet
                  ? p.prog.grade.cls
                  : p.prog.status === 'in_progress'
                  ? 'is-prog'
                  : 'is-todo';
                const pipTxt = isFl ? '★' : (gLet || (p.prog.status === 'in_progress' ? `${p.prog.pct}%` : '·'));
                const tip = `${examLabel(p.col.title)} · ${isFl ? '100% Flawless' : gLet ? `Grade ${gLet} (${p.prog.bestPct}%)` : p.prog.status === 'in_progress' ? `${p.prog.done}/${p.prog.total} done` : 'Not started'}`;
                return `<button type="button" class="exam-pip ${pipCls}" data-pip-course="${esc(c.courseId)}" data-pip-coll="${esc(p.col.id)}" title="${esc(tip)}" aria-label="${esc(tip)}">${esc(pipTxt)}</button>`;
              }).join('')}</div>
              ${cMissedQids.length > 0 ? `<button type="button" class="exam-boss-fix-btn" data-boss-fix-course="${esc(c.courseId)}" title="Sweep all ${cMissedQids.length} missed questions across your ${esc(c.code)} exams in one focused streak">⚡ Clear All Missed (${cMissedQids.length}) →</button>` : (cFlawlessCount > 0 ? `<span class="exam-flawless-pill">${uiIco('star', { size: 11 })} ${cFlawlessCount} Flawless</span>` : '')}
            </div>`
          : '';

        if (selectedExamFilter !== 'all' && !visPast.length && !visMocks.length) {
          return '';
        }

        const customDesc =
          c.courseId === 'acct-2527'
            ? '10 random MCQs (40 pts) + 4 worksheets across Ch 2/3, Ch 5, Ch 7 & Ch 8/10 (140 pts).'
            : c.courseId === 'econ-2522'
            ? 'Official BI 3-part structure: 10 MCQs + 3 Short Answers + 1 Multi-Part Analytical Case (180m).'
            : c.courseId === 'math-2588'
            ? '12 stratified calculation problems spanning Financial Math, Algebra/Functions, Optimisation & Taylor (180m).'
            : c.courseId === 'ob-2537'
            ? 'Full 50-question randomized WISEflow MCQ paper balanced across Lessons 1–14 (180m).'
            : '4-task Home Exam 2 blueprint: (1) Loop/Simulation, (2) Function/Dict/DateTime, (3) Pandas/Seaborn Table, (4) Time Series/Resample/Plot + 2 checks (180m).';

        const showRandomBuilder = selectedExamFilter === 'all' || selectedExamFilter === 'todo' || selectedExamFilter === 'needs_a';

        const showRecallBtn = c.courseId === 'acct-2527' && nowExamsMs < Date.parse('2026-12-21T00:00:00+01:00');
        return `
          <section class="panel exam-course-card${isExamDone ? ' exam-course-card-done' : ''}" id="exam-card-${esc(c.courseId)}" style="border-left-color:${esc(c.color)}">
            <div class="row-between" style="margin-top:0;align-items:flex-start">
              <div style="flex:1;min-width:260px">
                <span class="eyebrow exam-course-eyebrow" style="--course-accent:${esc(c.color)}">${esc(c.code)} · ${esc(c.examInfo?.format || 'Exam Preparation')}</span>
                <h2>${esc(c.title)}</h2>
                <div class="exam-course-prog">
                  <div class="exam-course-prog-meta">
                    <span><strong>${cPapersDone}/${cUniquePapers.length}</strong> papers cleared${cCompletedAttempts > 0 ? ` · <strong>${cCompletedAttempts}×</strong> run${cCompletedAttempts === 1 ? '' : 's'}` : ''}${cFlawlessCount > 0 ? ` · <strong>★ ${cFlawlessCount}</strong> flawless` : ''}${cPastPapers.length ? ` · <strong>${cPastDone}/${cPastPapers.length}</strong> past exams` : ''} · ${cQsDone}/${cQsTotal} Qs${cGraded.length ? ` · <strong class="exam-inline-grade ${cAvgGrade.cls}">${uiIco('star', { size: 11 })} ${cACount}/${cUniquePapers.length} A · Avg ${cAvgGrade.letter} (${cAvgPct}%)</strong>` : ''}</span>
                    <strong>${cPct}%</strong>
                  </div>
                  <div class="exam-prog-track"><div class="exam-prog-fill ${cACount === cUniquePapers.length && cUniquePapers.length > 0 ? 'is-grade-a' : cPct >= 100 ? 'is-done' : ''}" style="width:${cPct}%"></div></div>
                  ${masteryPipsHtml}
                </div>
                ${c.examInfo?.notes ? `<p class="muted" style="font-size:13px;margin:8px 0 0">${esc(c.examInfo.notes)}</p>` : ''}
                <div class="row-actions" style="gap:12px;margin-top:6px;font-size:12.5px">
                  ${mathPrep ? `<a href="${esc(mathPrep)}">2026 preparation guide</a>` : ''}
                  ${c.courseId === 'math-2588' ? '<a href="https://www.dr-eriksen.no/teaching/EBA1180/exams.php" target="_blank" rel="noopener">Dr. Eriksen EBA 1180 archive ↗</a>' : ''}
                </div>
              </div>
              <div class="row-actions">
                ${showRecallBtn ? '<button type="button" class="primary-btn" data-open-exam-recall="exc3430-2026" style="padding:7px 12px;font-size:12.5px">2026 Exam Recall &amp; Solutions</button>' : ''}
                ${isExamDone ? `<button type="button" class="ghost-btn course-log-grade-btn" data-open-official-grade="${esc(c.courseId)}" data-og-code="${esc(c.code)}" data-og-title="${esc(c.title)}" style="padding:7px 12px;font-size:12.5px">${officialGradeText ? `Grade ${esc(officialGradeText)} · Edit` : 'Log grade'}</button>` : ''}
                ${(isExamDone || (daysLeft !== null && daysLeft <= 0)) && c.code ? `<a class="ghost-btn" data-no-i18n href="${esc(resolveStaticWebHref(`./emnebase.html?q=${encodeURIComponent(String(c.code).replace(/\s+/g, ''))}&report=1`))}"${!isStaticWeb ? ' target="_blank" rel="noopener"' : ''} style="padding:7px 12px;font-size:12.5px">${esc(tr('Report anon →', 'Logg karakter (anonymt) →'))}</a>` : ''}
                ${examFmtPillHtml}
                ${maintBadgeHtml}
                ${daysPill}
                <button type="button" class="ghost-btn" data-exam-ref="${esc(c.courseId)}">Reference</button>
              </div>
            </div>

            ${visPast.length ? `
              <div class="exam-group-head">
                <span class="exam-group-label">Official BI Past Exams (${visPast.length})</span>
                <small class="muted">Click any paper to sit or continue · real BI exam papers</small>
              </div>
              <div class="exam-pack-grid">
                ${visPast.map((p) => renderPackCard(c, p)).join('')}
              </div>
              ${visParallel.length ? `
                <details class="exam-parallel-drawer">
                  <summary><span>${visParallel.length} Norwegian Parallel Cop${visParallel.length === 1 ? 'y' : 'ies'} (SØK 3420)</span><small class="muted">Already covered by native English papers above · click to expand</small></summary>
                  <div class="exam-pack-grid" style="margin-top:10px">
                    ${visParallel.map((p) => renderPackCard(c, p)).join('')}
                  </div>
                </details>
              ` : ''}
            ` : ''}

            ${(visMocks.length || showRandomBuilder) ? `
              <div class="exam-group-head">
                <span class="exam-group-label">${visPast.length ? 'Mock Exams & Official Samples' : 'Official Samples & Mock Exams'}</span>
                <small class="muted">${visMocks.length} paper${visMocks.length === 1 ? '' : 's'}${showRandomBuilder ? ' + randomized builder' : ''}</small>
              </div>
              <div class="exam-pack-grid">
                ${visMocks.map((p) => renderPackCard(c, p)).join('')}
                ${showRandomBuilder ? (() => {
                  const poolSummary = window.StudyProvenance?.summarizeCoursePool?.(c);
                  const poolTip = window.StudyProvenance?.buildPoolTipPayload?.(poolSummary, 'Randomized Mock Pool');
                  const poolBadgeHtml = poolTip && window.StudyProvenance?.hoverBadgeHtml
                    ? window.StudyProvenance.hoverBadgeHtml({
                        badgeText: 'Dynamic Generator',
                        badgeClass: 'exam-type-ai',
                        payload: poolTip,
                        ariaLabel: 'Randomized Full Mock Exam question pool breakdown',
                      })
                    : '<span class="prov-badge exam-type-ai">Dynamic Generator</span>';
                  return `
                  <div class="exam-pack-card exam-pack-clickable exam-pack-builder" role="button" tabindex="0" aria-label="Build and launch randomized full mock exam for ${esc(c.title)}" data-gen-exam="${esc(c.courseId)}">
                    <div class="exam-pack-body">
                      <div class="exam-pack-top">
                        ${poolBadgeHtml}
                        <span class="exam-status-pill is-todo">Unlimited</span>
                      </div>
                      <strong class="exam-pack-title">Randomized Full Mock Exam</strong>
                      <small class="muted exam-pack-meta">${esc(customDesc)}</small>
                    </div>
                    <div class="exam-card-prog-cta is-builder">
                      <div class="exam-card-prog-row">
                        <span class="exam-card-prog-stat"><strong>Fresh draw</strong><span>Auto-graded · Target A</span></span>
                        <span class="exam-card-prog-cue">Build &amp; Play →</span>
                      </div>
                      <div class="exam-prog-track is-card-cta"><div class="exam-prog-fill is-builder" style="width:100%"></div></div>
                    </div>
                  </div>`;
                })() : ''}
              </div>
            ` : ''}
          </section>
        `;
      })
      .filter(Boolean)
      .join('');

    const emptyFilterHtml = !cardsHtml
      ? `<div class="panel" style="text-align:center;padding:28px"><p class="muted" style="margin:0 0 10px">No exam papers match this filter yet.</p><button type="button" class="ghost-btn" data-exam-filter="all">Show all exams</button></div>`
      : '';

    const pausedExamBannerHtml = pausedRun
      ? `<section class="resume-card" style="margin-bottom:16px">${renderResumeBannerHtml(pausedRun, 'btn-exams-resume-paused', 'btn-exams-discard-paused')}</section>`
      : '';

    root.innerHTML = `
      ${pausedExamBannerHtml}
      <div class="hero-card" style="margin-bottom:20px">
        <div class="hero-top">
          <div style="flex:1;min-width:260px">
            <span class="eyebrow">WISEflow &amp; Past Exam Simulator · Target A (85%+)</span>
            <h1 class="hero-title" style="margin-bottom:6px">Mock exams and past papers</h1>
            <p class="muted" style="margin:0;font-size:13.5px">
              Click any paper to play or resume. MCQs &amp; FLOWmulti sheets are auto-graded; written, math &amp; Python papers compute a live BI letter grade (A–F) from your verified rubric steps.
            </p>
          </div>
          <div>
            <small class="muted" style="display:block;margin-bottom:6px;font-weight:700">EXAM MODE:</small>
            <div class="exam-mode-switch" role="group" aria-label="Exam Simulation Mode">
              <button type="button" data-exam-style="guided" class="${selectedExamStyle === 'guided' ? 'active' : ''}" title="Check each answer, see worked solutions &amp; use Adamlite right away">
                Guided · Instant Check
              </button>
              <button type="button" data-exam-style="blind" class="${selectedExamStyle === 'blind' ? 'active' : ''}" title="Strict WISEflow simulation — answers stay hidden until you submit the full paper">
                Strict Blind · 3h Sim
              </button>
            </div>
          </div>
        </div>

        <div class="exam-summary-bar">
          <div class="exam-summary-stats">
            <div class="exam-stat-chip ${globalAGrades > 0 ? 'is-gold' : ''}"><b>${uiIco('star', { size: 13 })} ${globalAGrades} / ${globalPapersTotal}</b><span>A-Grades Earned</span></div>
            <div class="exam-stat-chip"><b>${globalCompletedAttempts}</b><span>Completed Attempts</span></div>
            <div class="exam-stat-chip"><b>${globalPapersDone} / ${globalPapersTotal}</b><span>Papers Completed</span></div>
            <div class="exam-stat-chip"><b>${globalFullPastDone} / ${globalFullPastTotal}</b><span>Full Past Exams</span></div>
            <div class="exam-stat-chip"><b>${globalAvgGrade ? `<span class="exam-inline-grade ${globalAvgGrade.cls}">${globalAvgGrade.letter} · ${globalAvgPct}%</span>` : '—'}</b><span>Avg Exam Grade</span></div>
            <div class="exam-stat-chip"><b>${globalQsDone} / ${globalQsTotal}</b><span>Exam Qs (${globalQPct}%)</span></div>
          </div>
          <div class="exam-prog-track is-hero"><div class="exam-prog-fill ${globalAGrades === globalPapersTotal && globalPapersTotal > 0 ? 'is-grade-a' : globalQPct >= 100 ? 'is-done' : ''}" style="width:${globalQPct}%"></div></div>
          <div class="exam-grade-scale-bar">
            <span class="muted">BI Scale:</span>
            <span class="exam-scale-chip grade-a">A ≥85%</span>
            <span class="exam-scale-chip grade-b">B ≥77%</span>
            <span class="exam-scale-chip grade-c">C ≥65%</span>
            <span class="exam-scale-chip grade-d">D ≥50%</span>
            <span class="exam-scale-chip grade-e">E ≥40%</span>
            <span class="exam-scale-chip grade-f">F &lt;40%</span>
          </div>
        </div>

        <div class="exam-toolbar-foot">
          <div class="exam-filter-row" role="group" aria-label="Filter exams">
            <button type="button" class="preset-chip ${selectedExamFilter === 'all' ? 'active' : ''}" data-exam-filter="all">All (${globalPapersTotal})</button>
            <button type="button" class="preset-chip ${selectedExamFilter === 'todo' ? 'active' : ''}" data-exam-filter="todo">Not Completed (${Math.max(0, globalPapersTotal - globalPapersDone)})</button>
            <button type="button" class="preset-chip ${selectedExamFilter === 'needs_a' ? 'active' : ''}" data-exam-filter="needs_a">Needs A (${globalNeedsA})</button>
            <button type="button" class="preset-chip ${selectedExamFilter === 'past' ? 'active' : ''}" data-exam-filter="past">Past Exams Only</button>
            <button type="button" class="preset-chip ${selectedExamFilter === 'done' ? 'active' : ''}" data-exam-filter="done">Completed (${globalPapersDone})</button>
          </div>
          <div class="row-actions" style="gap:8px;flex-wrap:wrap">
            ${isStaticWeb && !getBiSyncStatus().hasEverSynced
              ? `<button type="button" class="primary-btn" id="btn-exams-sync-bi" style="padding:6px 12px;font-size:12.5px">Sync BI Canvas</button>`
              : ''}
            <button type="button" class="ghost-btn" id="btn-exams-import-pdf" style="padding:6px 11px;font-size:12.5px" title="Turn any downloaded university past-exam PDF into a timed Study-OS paper privately in your browser">+ Import Past Exam PDF</button>
            <a class="ghost-btn" href="https://portal.bi.no/en/exams/former-examination-papers" target="_blank" rel="noopener" style="padding:6px 11px;font-size:12.5px">BI past papers ↗</a>
            ${isStaticWeb && members.enabled && !members.isUnlocked()
              ? `<button type="button" class="ghost-btn" id="btn-exams-unlock-member" style="padding:6px 11px;font-size:12.5px">Owner PDF key</button>`
              : isStaticWeb && members.enabled && members.isUnlocked()
              ? `<span class="badge good">Private PDF archive unlocked</span>`
              : ''}
          </div>
        </div>
      </div>
      <section id="exams-exam-logistics-strip" class="exam-logistics-strip" hidden aria-label="Exam-Day Logistics"></section>
      ${cardsHtml || emptyFilterHtml}
    `;

    renderExamLogisticsStrip(root.querySelector('#exams-exam-logistics-strip'), sortedCourses);

    root.querySelector('#btn-exams-resume-paused')?.addEventListener('click', () => {
      window.StudyRunner.resumePausedRun();
    });
    root.querySelector('#btn-exams-discard-paused')?.addEventListener('click', () => {
      if (window.StudyRunner.discardPausedRun?.()) renderExamsHub();
    });
    root.querySelector('#btn-exams-sync-bi')?.addEventListener('click', () => {
      openBiSyncHub();
    });
    root.querySelector('#btn-exams-import-pdf')?.addEventListener('click', () => {
      window.StudySets?.openExamPdfImporter?.({
        school: getUserSchoolConfig()?.name || '',
      });
    });
    root.querySelector('#btn-exams-unlock-member')?.addEventListener('click', () => {
      document.getElementById('btn-member-library')?.click();
    });

    root.querySelectorAll('[data-exam-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedExamStyle = btn.dataset.examStyle === 'blind' ? 'blind' : 'guided';
        try { localStorage.setItem('study-os-exam-style-v1', selectedExamStyle); } catch {}
        try { window.StudyWebTelemetry?.track?.('feature_use', `exam_mode:${selectedExamStyle}`); } catch {}
        renderExamsHub();
      });
    });

    root.querySelectorAll('[data-exam-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedExamFilter = btn.dataset.examFilter || 'all';
        renderExamsHub();
      });
    });

    const bindCardTrigger = (el, handler) => {
      el.addEventListener('click', (ev) => {
        if (ev.target?.closest?.('[data-exam-history], [data-share-exam-coll]')) return;
        handler();
      });
      el.addEventListener('keydown', (ev) => {
        if (ev.target?.closest?.('[data-exam-history], [data-share-exam-coll]')) return;
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          handler();
        }
      });
    };

    root.querySelectorAll('[data-share-exam-coll]').forEach((btn) => {
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const cid = btn.dataset.shareExamCourse || '';
        const coll = btn.dataset.shareExamColl || '';
        const title = btn.dataset.shareExamTitle || 'Exam Paper';
        const cMeta = (boot.catalog || []).find((c) => c.courseId === cid);
        const bank = await ensureCourseBank(cid);
        const qids = (bank.questions || []).filter((q) => q.available !== false && String(q.collectionId) === String(coll)).map((q) => q.id);
        openShareRunDialog({
          courseId: cid,
          courseLabel: cMeta ? `${cMeta.code} · ${cMeta.shortTitle || cMeta.title}` : cid,
          title,
          questionIds: qids,
          examCollectionId: coll,
          mode: 'exam',
          examStyle: selectedExamStyle,
        });
      });
    });

    root.querySelectorAll('[data-exam-history]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const key = btn.dataset.examHistory || '';
        const title = btn.dataset.examHistoryTitle || 'Exam Attempts';
        openExamHistoryDialog(key, title);
      });
    });

    root.querySelectorAll('[data-sit-course]').forEach((card) => {
      bindCardTrigger(card, () =>
        launchCollectionExam(
          card.dataset.sitCourse,
          card.dataset.sitColl,
          card.dataset.sitTitle,
          selectedExamStyle,
          Number(card.dataset.sitDur || 0),
          Number(card.dataset.sitStartIdx || 0),
          card.dataset.sitRetake === '1'
        )
      );
    });

    root.querySelectorAll('[data-gen-exam]').forEach((card) => {
      bindCardTrigger(card, () => launchRandomizedFullExam(card.dataset.genExam, selectedExamStyle));
    });

    root.querySelectorAll('[data-pip-course][data-pip-coll]').forEach((pip) => {
      pip.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const cid = pip.dataset.pipCourse || '';
        const colId = pip.dataset.pipColl || '';
        const target = root.querySelector(`.exam-pack-card[data-sit-course="${CSS.escape(cid)}"][data-sit-coll="${CSS.escape(colId)}"]`);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.classList.add('is-pip-flash');
          setTimeout(() => target.classList.remove('is-pip-flash'), 900);
        }
      });
    });

    root.querySelectorAll('[data-boss-fix-course]').forEach((btn) => {
      btn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const cid = btn.dataset.bossFixCourse || '';
        const cMeta = (boot.catalog || []).find((x) => x.courseId === cid);
        if (!cMeta) return;
        const bank = await ensureCourseBank(cid);
        const dupIds = new Set((bank.collections || []).filter((col) => col.duplicateOf).map((col) => String(col.id)));
        const examCollIds = new Set((bank.collections || []).filter((col) => col.kind === 'exam' && !dupIds.has(String(col.id))).map((col) => String(col.id)));
        const missed = (bank.questions || [])
          .filter((q) => q.available !== false && examCollIds.has(String(q.collectionId)) && getProgressRecord(q.id)?.status === 'revisit')
          .map((q) => q.id);
        if (!missed.length) {
          toast('Zero missed exam questions left — nice work!');
          return;
        }
        window.StudyRunner.startRun({
          courseMeta: cMeta,
          bank,
          questionIds: missed,
          mode: 'practice',
          examTitle: `${cMeta.code || cMeta.shortTitle} · Clear All Missed (${missed.length})`,
          profile: 'exam',
          returnTo: { view: 'exams', courseId: cid },
        });
      });
    });

    root.querySelectorAll('[data-exam-ref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cm = boot.catalog.find((x) => x.courseId === btn.dataset.examRef);
        if (cm) openReferenceDrawer(cm);
      });
    });
    root.querySelectorAll('[data-open-exam-recall]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.StudyExamRecall?.open?.({ tab: 'board' });
      });
    });
    root.querySelectorAll('[data-open-official-grade]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        window.StudyGradesMetrics?.openModalForCourse?.({
          courseId: btn.dataset.openOfficialGrade || '',
          code: btn.dataset.ogCode || '',
          inst: '8241',
          name: btn.dataset.ogTitle || '',
          school: 'BI Oslo',
        });
      });
    });

    if (focusCourseId) {
      document.getElementById(`exam-card-${focusCourseId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function formatAttemptDuration(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (!s) return '—';
    const m = Math.floor(s / 60);
    const rem = s % 60;
    if (m >= 60) {
      const h = Math.floor(m / 60);
      const rm = m % 60;
      return `${h}h ${rm}m`;
    }
    return m > 0 ? `${m}m ${String(rem).padStart(2, '0')}s` : `${rem}s`;
  }

  function formatAttemptDate(iso) {
    const t = backupTime(iso);
    if (!t) return '—';
    try {
      return new Intl.DateTimeFormat(uiLocale(), {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Oslo',
      }).format(new Date(t));
    } catch {
      return new Date(t).toLocaleDateString();
    }
  }

  function openExamHistoryDialog(examKey, title = 'Exam Attempts') {
    const dlg = document.getElementById('exam-history-dialog');
    const body = document.getElementById('exam-history-body');
    const titleEl = document.getElementById('exam-history-title');
    const eyebrowEl = document.getElementById('exam-history-eyebrow');
    if (!dlg || !body) return;

    const map = loadExamResultsMap();
    const res = map[examKey] || null;
    const [courseId] = String(examKey || '').split(':');
    const course = boot.catalog.find((c) => c.courseId === courseId);
    if (eyebrowEl) eyebrowEl.textContent = course ? `${course.code} · ${course.shortTitle || course.title}` : 'Exam Attempts';
    if (titleEl) titleEl.textContent = title;

    if (!res) {
      body.innerHTML = `<p class="muted">No graded exam attempts recorded for this paper yet.</p>`;
    } else {
      const bestPct = Math.round(Number(res.bestPct ?? res.lastPct ?? 0));
      const bestG = gradeFromPct(bestPct);
      const bestRaw = Number.isFinite(Number(res.bestRawPct)) ? Math.round(Number(res.bestRawPct)) : bestPct;
      const bestHints = res.bestHintsUsed == null ? null : Math.max(0, Math.round(Number(res.bestHintsUsed)));
      const bestRefs = res.bestRefQCount == null ? null : Math.max(0, Math.round(Number(res.bestRefQCount)));
      const bestRefSec = Math.max(0, Math.round(Number(res.bestRefSec || 0)));
      const openBook = Boolean(res.openBookExam || courseId === 'prog-3021');
      const bestBreaks = res.bestBreaksCount == null ? 0 : Math.max(0, Math.round(Number(res.bestBreaksCount)));
      const compCount = inferCompletedAttempts(res);
      const totalSits = Math.max(compCount, Number(res.attemptsCount || 1));
      const cleanBestG = res.bestCleanPct != null ? gradeFromPct(res.bestCleanPct) : null;
      const bestIsClean = bestHints === 0 && (openBook || bestRefs === 0 || bestRefs == null);

      const bestAidBadges = [];
      if (bestIsClean) {
        bestAidBadges.push(`<span class="exam-hint-chip is-clean">${uiIco('check', { size: 11 })} Clean (${openBook ? '0 hints' : 'closed-book'})</span>`);
      }
      if (bestHints > 0) {
        bestAidBadges.push(`<span class="exam-hint-chip is-assisted">${uiIco('lightbulb', { size: 12 })} ${bestHints} hint${bestHints === 1 ? '' : 's'}</span>`);
      }
      if (bestRefs > 0) {
        bestAidBadges.push(`<span class="exam-hint-chip ${openBook ? 'is-info' : 'is-assisted'}">${uiIco('book', { size: 12 })} Ref: ${bestRefs} Q${bestRefs === 1 ? '' : 's'}${bestRefSec >= 10 ? ` · ${formatAttemptDuration(bestRefSec)}` : ''}</span>`);
      }
      if (bestRaw !== bestPct) {
        bestAidBadges.push(`<span class="exam-hint-chip">Raw ${bestRaw}%</span>`);
      }
      if (!bestAidBadges.length && bestHints == null && bestRefs == null) {
        bestAidBadges.push(`<span class="exam-hint-chip">Legacy sit</span>`);
      }

      const hist = normalizeAttemptHistoryList(res.attemptHistory || []);
      const rowsHtml = hist.length
        ? `<div class="exam-history-list">
            ${hist.map((a, idx) => {
              const ag = gradeFromPct(a.pct);
              const rowOpen = Boolean(a.openBookExam || openBook);
              const rowClean = a.hintsUsed === 0 && (rowOpen || (a.refQCount || 0) === 0);
              const isBestRow = Math.round(a.pct) === bestPct
                && (bestHints == null || a.hintsUsed === bestHints)
                && (bestRefs == null || (a.refQCount || 0) === bestRefs)
                && idx === hist.findIndex((x) => Math.round(x.pct) === bestPct && (bestHints == null || x.hintsUsed === bestHints) && (bestRefs == null || (x.refQCount || 0) === bestRefs));
              const chips = [];
              if (Number.isFinite(a.writingEstimatePct)) chips.push(`<span class="exam-hint-chip is-info">With AI estimate · ${Math.round(a.writingEstimatePct)}%</span>`);
              if (rowClean) chips.push(`<span class="exam-hint-chip is-clean">${uiIco('check', { size: 11 })} Clean</span>`);
              if (a.hintsUsed > 0) chips.push(`<span class="exam-hint-chip is-assisted" title="Raw ${Math.round(a.rawPct)}% · -${a.hintPenaltyPts.toFixed(1)} pts">${uiIco('lightbulb', { size: 12 })} ${a.hintsUsed} hint${a.hintsUsed === 1 ? '' : 's'}</span>`);
              if ((a.refQCount || 0) > 0) chips.push(`<span class="exam-hint-chip ${rowOpen ? 'is-info' : 'is-assisted'}" title="Reference consulted on ${a.refQCount} Q${a.refQCount === 1 ? '' : 's'}${a.refSec ? ` (${formatAttemptDuration(a.refSec)})` : ''}${!rowOpen && a.refPenaltyPts ? ` · -${a.refPenaltyPts.toFixed(1)} pts` : ''}">${uiIco('book', { size: 12 })} ${a.refQCount} ref${a.refSec >= 60 ? ` (${Math.round(a.refSec / 60)}m)` : ''}</span>`);
              const brkTxt = a.breaksCount > 0 ? ` · ${uiIco('coffee', { size: 12 })} ${a.breaksCount} break${a.breaksCount === 1 ? '' : 's'}` : '';
              const statusTxt = a.complete ? 'Completed' : `Partial (${a.gradedCount}/${a.totalCount})`;
              const hasRawDiff = Math.round(a.rawPct) !== Math.round(a.pct);
              return `<div class="exam-history-row ${isBestRow ? 'is-best' : ''}">
                <div class="exam-history-row-left">
                  <span class="exam-grade-medal ${ag.cls}"><b>${ag.letter === 'A' ? `${uiIco('star', { size: 11 })} ` : ''}${ag.letter}</b><small>${Math.round(a.pct)}%</small></span>
                  ${chips.join('')}
                  ${isBestRow ? '<span class="badge good" style="font-size:10.5px;padding:1px 6px">Best</span>' : ''}
                </div>
                <div class="exam-history-row-meta">
                  <span>${a.earnedPts.toFixed(1)}/${a.totalPts} pts${hasRawDiff ? ` (raw ${Math.round(a.rawPct)}%)` : ''} · ${esc(statusTxt)} · ${a.examStyle === 'guided' ? 'Guided' : 'Blind'}${brkTxt}</span>
                  <small class="muted">${formatAttemptDuration(a.durationSec)} · ${esc(formatAttemptDate(a.completedAt))}</small>
                </div>
              </div>`;
            }).join('')}
          </div>`
        : `<p class="muted" style="font-size:13px;margin:12px 0 0">Completed sits prior to attempt-history tracking are counted above; future sits will list each run with hints, reference usage &amp; breaks here.</p>`;

      body.innerHTML = `
        <div class="exam-history-best ${bestG ? bestG.cls : ''}">
          <div class="exam-history-best-top">
            <span class="exam-grade-medal ${bestG ? bestG.cls : ''}"><b>${bestG?.letter === 'A' ? `${uiIco('star', { size: 11 })} ` : ''}${bestG?.letter || '—'}</b><small>${bestPct}%</small></span>
            ${bestAidBadges.join('')}
            ${cleanBestG && !bestIsClean ? `<span class="exam-hint-chip is-clean">Clean best: ${cleanBestG.letter} ${Math.round(res.bestCleanPct)}%</span>` : ''}
          </div>
          <div class="exam-history-stats">
            <div><strong>${compCount}</strong><span>Completed attempt${compCount === 1 ? '' : 's'}</span></div>
            <div><strong>${totalSits}</strong><span>Total graded sit${totalSits === 1 ? '' : 's'}</span></div>
            <div><strong>${formatAttemptDuration(res.bestDurationSec)}</strong><span>Best run time</span></div>
            <div><strong>${bestBreaks}</strong><span>Breaks in best</span></div>
          </div>
        </div>
        ${rowsHtml}
      `;
    }

    const closeBtn = document.getElementById('exam-history-close');
    if (closeBtn) closeBtn.onclick = () => dlg.close();
    dlg.onclick = (ev) => { if (ev.target === dlg) dlg.close(); };
    if (!dlg.open) dlg.showModal();
  }

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  async function launchCollectionExam(courseId, collectionId, title, examStyle = 'blind', customDurationMin = 0, startIndex = 0, isRetake = false) {
    if (isCourseInMaintenanceForUser(courseId)) {
      const m = getCourseMaintenance(courseId);
      toast(`${m?.badge || 'Under maintenance'} — ${m?.eta || 'reworking soon'}.`);
      return;
    }
    const bank = await ensureCourseBank(courseId);
    const cMeta = boot.catalog.find((c) => c.courseId === courseId);
    const colObj = (bank.collections || []).find((c) => String(c.id) === String(collectionId));
    const questions = (bank.questions || [])
      .filter((q) => q.available !== false && String(q.collectionId) === String(collectionId));
    const qids = questions.map((q) => q.id);
    if (!qids.length) {
      toast('No available questions in that exam paper.');
      return;
    }
    const durMin = Number(customDurationMin || colObj?.durationMinutes || cMeta?.examInfo?.durationMinutes || 180);
    if (members.course(courseId) && questions.some((q) => !['synthetic_drill', 'mock_exam'].includes(q.origin))) {
      examStyle = 'guided';
    }
    const resolvedCollId = String(colObj?.id || collectionId);
    const paused = window.StudyRunner?.getRun?.();
    if (
      paused
      && !paused.paperSubmitted
      && paused.mode === 'exam'
      && paused.courseMeta?.courseId === courseId
      && String(paused.examCollectionId || '') === resolvedCollId
      && paused.examStyle === examStyle
    ) {
      window.StudyRunner.resumePausedRun();
      toast('Resumed paused exam run.');
      return;
    }
    const startFresh = examStyle === 'blind' || Boolean(isRetake);
    window.StudyRunner.startRun({
      courseMeta: cMeta,
      bank,
      questionIds: qids,
      startIndex: examStyle === 'guided' && !isRetake ? startIndex : 0,
      mode: 'exam',
      examStyle,
      examCollectionId: colObj?.id || collectionId,
      examTitle: title,
      durationMinutes: durMin,
      freshExamSit: startFresh,
      profile: 'exam',
    });
    if (isRetake) {
      toast('Fresh retake started — previous attempt saved in history.');
    }
  }

  // ---------------------------------------------------------------------------
  // SHAREABLE EXERCISE & PLAYLIST LINKS + CALM "START WHENEVER" LAUNCH SHEET
  // ---------------------------------------------------------------------------
  function compactQid(qid, courseId) {
    const s = String(qid || '').trim();
    const prefix = courseId ? `${courseId}:` : '';
    return prefix && s.startsWith(prefix) ? s.slice(prefix.length) : s;
  }

  function expandQid(shortId, courseId) {
    const s = String(shortId || '').trim();
    if (!s) return '';
    return s.includes(':') || !courseId ? s : `${courseId}:${s}`;
  }

  function buildPlaylistShareUrl(spec = {}) {
    const courseId = String(spec.courseId || '').trim();
    const params = new URLSearchParams();
    if (spec.roomCode) params.set('join_room', String(spec.roomCode).trim().toUpperCase());
    if (courseId) params.set('play', courseId);
    const qids = Array.isArray(spec.questionIds) ? spec.questionIds.filter(Boolean) : [];
    const singleOnly = Boolean(spec.singleOnly);
    if (singleOnly && qids.length) {
      params.set('q', compactQid(qids[0], courseId));
    } else if (spec.examCollectionId && !spec.forceIds) {
      params.set('coll', String(spec.examCollectionId).trim());
      if (spec.examStyle === 'blind') params.set('style', 'blind');
      if (Number(spec.startIndex) > 0) params.set('i', String(Number(spec.startIndex)));
    } else if (qids.length === 1) {
      params.set('q', compactQid(qids[0], courseId));
    } else if (qids.length > 1) {
      params.set('qs', qids.slice(0, 60).map((id) => compactQid(id, courseId)).join(','));
      if (Number(spec.startIndex) > 0) params.set('i', String(Number(spec.startIndex)));
      if (spec.mode === 'exam') {
        params.set('mode', 'exam');
        if (spec.examStyle === 'blind') params.set('style', 'blind');
      }
      if (spec.title) params.set('title', String(spec.title).trim().slice(0, 80));
    }
    if (spec.promptSignIn) params.set('signin', '1');
    const base = window.StudyUI?.publicShareBase?.() || `${window.location.origin}${window.location.pathname}`;
    return `${base}?${params.toString()}`;
  }

  function parseSharedPlaylistFromParams(params, resolveCourseIdParam) {
    const rawPlay = (params.get('play') || '').trim();
    const rawQ = (params.get('q') || '').trim();
    const rawQs = (params.get('qs') || '').trim();
    const rawColl = (params.get('coll') || '').trim();
    if (!rawPlay && !rawQ && !rawQs) return null;
    const inferredCourse = rawPlay || (rawQ.includes(':') ? rawQ.split(':')[0] : rawQs.includes(':') ? rawQs.split(',')[0].split(':')[0] : '');
    const courseId = resolveCourseIdParam ? resolveCourseIdParam(inferredCourse) : inferredCourse;
    if (!courseId) return null;
    const questionIds = rawQ
      ? [expandQid(rawQ, courseId)]
      : rawQs
      ? rawQs.split(',').map((s) => expandQid(s, courseId)).filter(Boolean).slice(0, 60)
      : [];
    const startIndex = Math.max(0, Number(params.get('i') || 0) || 0);
    const mode = rawColl || params.get('mode') === 'exam' ? 'exam' : 'practice';
    const examStyle = params.get('style') === 'blind' ? 'blind' : 'guided';
    const title = (params.get('title') || '').trim().slice(0, 90);
    const roomCode = (params.get('join_room') || '').trim().toUpperCase();
    return {
      courseId,
      examCollectionId: rawColl,
      questionIds,
      startIndex,
      mode,
      examStyle,
      title,
      roomCode: /^[A-F0-9]{8}$/.test(roomCode) ? roomCode : '',
    };
  }

  function parseSharedPlaylistUrl(rawUrl) {
    try {
      const parsed = new URL(String(rawUrl || ''), window.location.origin);
      return parseSharedPlaylistFromParams(parsed.searchParams);
    } catch {
      return null;
    }
  }

  async function resolvePlaylistSpec(spec) {
    if (!spec?.courseId) return null;
    const cMeta = (boot.catalog || []).find((c) => c.courseId === spec.courseId);
    if (!cMeta) return null;
    const bank = await ensureCourseBank(cMeta.courseId);
    const byId = Object.fromEntries((bank.questions || []).map((q) => [q.id, q]));
    let questions = [];
    let resolvedTitle = spec.title || '';
    let durMin = Number(spec.durationMinutes || 0);
    if (spec.examCollectionId && !(spec.questionIds && spec.questionIds.length)) {
      const colObj = (bank.collections || []).find((c) => String(c.id) === String(spec.examCollectionId));
      questions = (bank.questions || []).filter((q) => q.available !== false && String(q.collectionId) === String(spec.examCollectionId));
      if (!resolvedTitle) resolvedTitle = colObj ? examLabel(colObj.title) : spec.examCollectionId;
      if (!durMin) durMin = Number(colObj?.durationMinutes || cMeta?.examInfo?.durationMinutes || 180);
    } else {
      questions = (spec.questionIds || []).map((id) => byId[id]).filter((q) => q && q.available !== false);
      if (!resolvedTitle) {
        resolvedTitle = questions.length === 1
          ? questions[0].title
          : `${cMeta.shortTitle || cMeta.title} · Shared Playlist (${questions.length})`;
      }
      if (!durMin) {
        const sumPar = questions.reduce((s, q) => s + Number(q?.pacing?.learning?.target || 4), 0);
        durMin = Math.max(15, Math.round(sumPar));
      }
    }
    if (!questions.length) return null;
    return {
      courseId: cMeta.courseId,
      cMeta,
      bank,
      questions,
      questionIds: questions.map((q) => q.id),
      title: resolvedTitle,
      mode: spec.mode === 'exam' ? 'exam' : 'practice',
      examStyle: spec.examStyle === 'blind' ? 'blind' : 'guided',
      examCollectionId: spec.examCollectionId || '',
      durationMinutes: durMin,
      startIndex: Math.max(0, Math.min(questions.length - 1, Number(spec.startIndex) || 0)),
      roomCode: spec.roomCode || '',
    };
  }

  async function launchSharedPlaylist(spec, overrideStartIdx = null) {
    const resolved = await resolvePlaylistSpec(spec);
    if (!resolved) {
      toast('Could not find those exercises in this course.');
      return false;
    }
    const startIdx = overrideStartIdx !== null
      ? Math.max(0, Math.min(resolved.questionIds.length - 1, Number(overrideStartIdx) || 0))
      : resolved.startIndex;
    let examStyle = resolved.examStyle;
    if (resolved.mode === 'exam' && members.course(resolved.cMeta.courseId) && resolved.questions.some((q) => !['synthetic_drill', 'mock_exam'].includes(q.origin))) {
      examStyle = 'guided';
    }
    window.StudyRunner.startRun({
      courseMeta: resolved.cMeta,
      bank: resolved.bank,
      questionIds: resolved.questionIds,
      startIndex: startIdx,
      mode: resolved.mode,
      examStyle,
      examCollectionId: resolved.examCollectionId,
      examTitle: resolved.title,
      durationMinutes: resolved.durationMinutes,
      freshExamSit: resolved.mode === 'exam' && examStyle === 'blind',
      profile: resolved.mode === 'exam' ? 'exam' : 'learning',
    });
    return true;
  }

  async function openSharedPlaylistPrompt(spec) {
    const dlg = document.getElementById('shared-playlist-dialog');
    const body = document.getElementById('shared-playlist-body');
    if (!dlg || !body) {
      await launchSharedPlaylist(spec);
      return;
    }
    const resolved = await resolvePlaylistSpec(spec);
    if (!resolved) {
      toast('That shared playlist could not be found.');
      return;
    }
    const isSingle = resolved.questions.length === 1;
    const topicById = Object.fromEntries((resolved.bank.topics || []).map((t) => [String(t.id), t.title]));
    const rowsHtml = resolved.questions.map((q, idx) => {
      const rec = getProgressRecord(q.id);
      const isDone = rec?.status === 'done';
      const isStart = idx === resolved.startIndex && !isSingle;
      const tLbl = topicById[String(q.topicId)] || '';
      return `<button type="button" class="playlist-preview-row${isStart ? ' is-start' : ''}" data-pl-start-idx="${idx}">
        <span class="playlist-row-num">${idx + 1}</span>
        <span class="playlist-row-copy">
          <strong>${window.StudyUI?.renderInlineMath ? window.StudyUI.renderInlineMath(q.title) : esc(q.title)}</strong>
          ${tLbl ? `<small class="muted">${esc(tLbl)}</small>` : ''}
        </span>
        <span class="playlist-row-meta">
          ${isStart ? '<span class="badge">Start here</span>' : ''}
          ${isDone ? `<span class="badge good">${uiIco('check', { size: 11 })} Done</span>` : ''}
        </span>
      </button>`;
    }).join('');

    const hasRoom = Boolean(resolved.roomCode && window.StudyCommunity?.enabled);
    body.innerHTML = `
      <div class="playlist-sheet-head">
        <div>
          <span class="eyebrow">${esc(resolved.cMeta.code)} · ${isSingle ? 'Shared Exercise' : 'Shared Study Playlist'}</span>
          <h1 id="shared-playlist-title" class="playlist-sheet-title">${esc(resolved.title)}</h1>
        </div>
        <button type="button" class="mini-tool-btn" id="pl-close-x" aria-label="Close">×</button>
      </div>
      <p class="muted" style="margin:6px 0 12px;font-size:13px">
        ${hasRoom
          ? `Attached to Study Together pod <strong>${esc(resolved.roomCode)}</strong> — join to quietly sync exercises &amp; progress, or open solo at your own pace.`
          : 'Start whenever you’re ready — click any exercise below to jump straight there, or start from the top.'}
      </p>
      <div class="playlist-preview-list">${rowsHtml}</div>
      <div class="row-actions playlist-sheet-actions">
        ${hasRoom ? `<button type="button" class="primary-btn" id="pl-join-and-start" autofocus>Join Study Pod &amp; Start →</button>` : ''}
        <button type="button" class="${hasRoom ? 'ghost-btn' : 'primary-btn'}" id="pl-start-solo"${hasRoom ? '' : ' autofocus'}>${isSingle ? 'Open exercise →' : `Start playlist (${resolved.questions.length}) →`}</button>
        <button type="button" class="ghost-btn" id="pl-dismiss">Later</button>
      </div>
    `;

    const close = () => { if (dlg.open) dlg.close(); };
    body.querySelector('#pl-close-x')?.addEventListener('click', close);
    body.querySelector('#pl-dismiss')?.addEventListener('click', close);
    body.querySelector('#pl-start-solo')?.addEventListener('click', async () => {
      close();
      await launchSharedPlaylist(resolved, resolved.startIndex);
    });
    body.querySelector('#pl-join-and-start')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        if (await window.StudyCommunity.requireProfile({ allowDemo: false, forcePrompt: true })) {
          const joined = await window.StudyRooms.joinByCode(resolved.roomCode, { stayInView: true, fallbackPlaylist: resolved });
          close();
          if (joined) {
            const podPl = window.StudyRooms.getState?.()?.playlist;
            await launchSharedPlaylist(podPl?.courseId ? podPl : resolved, resolved.startIndex);
            toast(`Joined Study Together pod ${resolved.roomCode} · quiet sync on.`);
          } else {
            await launchSharedPlaylist(resolved, resolved.startIndex);
          }
        }
      } finally {
        if (btn.isConnected) btn.disabled = false;
      }
    });
    body.querySelectorAll('[data-pl-start-idx]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.plStartIdx || 0);
        close();
        await launchSharedPlaylist(resolved, idx);
      });
    });
    if (!dlg.open) dlg.showModal();
  }

  async function copyUrlWithToast(url, label = 'Link copied!') {
    try {
      await navigator.clipboard.writeText(url);
      toast(label);
    } catch {
      window.prompt('Copy this shareable Study-OS link:', url);
    }
  }

  function openShareRunDialog(spec = {}) {
    const dlg = document.getElementById('share-run-dialog');
    const body = document.getElementById('share-run-body');
    if (!dlg || !body) {
      copyUrlWithToast(buildPlaylistShareUrl(spec), 'Playlist link copied!');
      return;
    }
    const qids = Array.isArray(spec.questionIds) ? spec.questionIds.filter(Boolean) : [];
    const isExamPaper = Boolean(spec.examCollectionId);
    const curQid = spec.currentQid || (!isExamPaper ? (qids[spec.startIndex || 0] || '') : '');
    const curQTitle = spec.currentTitle || '';
    const playlistUrl = buildPlaylistShareUrl(spec);
    const examSignInUrl = isExamPaper ? buildPlaylistShareUrl({ ...spec, promptSignIn: true }) : '';
    const singleUrl = curQid ? buildPlaylistShareUrl({ courseId: spec.courseId, questionIds: [curQid], singleOnly: true }) : '';
    const canCommunity = Boolean(window.StudyCommunity?.enabled);
    const inGroupPod = Boolean(window.StudyRooms?.isInGroupPod?.());
    const podState = inGroupPod ? window.StudyRooms.getState?.() : null;
    const podCode = podState?.code || '';

    const partnersHtml = inGroupPod && Array.isArray(podState?.players)
      ? `<div class="pod-quiet-members">${podState.players.map((p) => {
          const statusTxt = p.currentLabel || p.activity || (p.progress ? `${p.progress} done` : 'studying');
          return `<div class="pod-quiet-row">
            <span class="pod-quiet-name">${esc(p.name)}${p.current ? ' (you)' : ''}</span>
            <span class="muted">${esc(statusTxt)}</span>
          </div>`;
        }).join('')}</div>`
      : '';

    const podSectionHtml = canCommunity
      ? inGroupPod
        ? `<div class="share-sheet-section">
             <div class="row-between" style="margin:0 0 6px">
               <strong>Study Together Pod · <code>${esc(podCode)}</code></strong>
               <span class="badge">Quiet sync</span>
             </div>
             ${partnersHtml}
             <div class="row-actions" style="flex-wrap:wrap;gap:6px;margin-top:8px">
               <button type="button" class="primary-btn" id="sr-sync-pod">Sync this playlist to pod</button>
               <button type="button" class="ghost-btn" id="sr-copy-pod-link">Copy pod + playlist link</button>
               <button type="button" class="ghost-btn" id="sr-open-pod">Pick exercises in pod →</button>
             </div>
           </div>`
        : `<div class="share-sheet-section">
             <div class="row-between" style="margin:0 0 4px">
               <strong>Study Together (Synced &amp; Quiet)</strong>
               <span class="badge">Not a duel</span>
             </div>
             <p class="muted" style="margin:0 0 10px;font-size:12.5px">Share one link so a friend syncs to your playlist, picks exercises together, and sees quiet progress without any competitive scoreboard.</p>
             <div class="row-actions" style="flex-wrap:wrap;gap:6px">
               <button type="button" class="primary-btn" id="sr-create-pod">Start Study Together with this playlist →</button>
             </div>
           </div>`
      : '';

    const classmateSectionHtml = canCommunity
      ? `<div class="share-sheet-section">
           <div class="row-between" style="margin:0 0 6px;gap:8px;flex-wrap:wrap">
             <strong>Send directly to a classmate</strong>
             <span class="badge">Popup + Chat log</span>
           </div>
           <p class="muted" style="margin:0 0 8px;font-size:12px">Pops up calmly on their screen when they’re on Study-OS (or next time they log in) and saves to your Messages log.</p>
           ${window.StudyCommunity.isSignedIn()
             ? `<div class="share-member-picker">
                  <div class="share-member-inputs">
                    <input type="search" id="sr-member-search" placeholder="Search classmate…" aria-label="Search classmate">
                    <input type="text" id="sr-member-note" maxlength="120" placeholder="Optional note (e.g. start at Q4)" aria-label="Optional note">
                  </div>
                  <label class="room-vis-toggle" style="margin:4px 0 6px">
                    <input type="checkbox" id="sr-include-pod"${inGroupPod ? ' checked' : ''}>
                    <span>${inGroupPod ? `Include active Study Together pod (${esc(podCode)})` : 'Also start a synced Study Together pod'}</span>
                  </label>
                  <div id="sr-member-list" class="share-member-list"><span class="muted" style="font-size:12px">Loading classmates…</span></div>
                </div>`
             : `<button type="button" class="ghost-btn" id="sr-signin-classmates" style="font-size:12.5px">Sign in to send directly to classmates →</button>`}
         </div>`
      : '';

    body.innerHTML = `
      <div class="playlist-sheet-head">
        <div>
          <span class="eyebrow">Share &amp; Study Together</span>
          <h1 id="share-run-title" class="playlist-sheet-title">${esc(spec.title || 'Current Study Playlist')}</h1>
        </div>
        <button type="button" class="mini-tool-btn" id="sr-close-x" aria-label="Close">×</button>
      </div>
      <div class="share-sheet-section">
        <strong style="display:block;margin-bottom:4px">Send direct link</strong>
        <p class="muted" style="margin:0 0 10px;font-size:12.5px">${isExamPaper
          ? 'Opens straight to this course’s Exams page with the full timed paper ready to start.'
          : 'They hop right to these exercises and start whenever they want — no sign-in needed.'}</p>
        <div class="row-actions" style="flex-wrap:wrap;gap:6px">
          <button type="button" class="primary-btn" id="sr-copy-playlist" autofocus>${isExamPaper
            ? `Copy full exam link (${qids.length || 1} Qs)`
            : `Copy playlist link (${qids.length || 1} ${qids.length === 1 ? 'exercise' : 'exercises'})`}</button>
          ${examSignInUrl && canCommunity ? `<button type="button" class="ghost-btn" id="sr-copy-exam-signin">Copy exam link + sign-in prompt</button>` : ''}
          ${singleUrl && qids.length > 1 ? `<button type="button" class="ghost-btn" id="sr-copy-single">Copy just this exercise${curQTitle ? ` (${esc(curQTitle.slice(0, 24))})` : ''}</button>` : ''}
        </div>
      </div>
      ${classmateSectionHtml}
      ${podSectionHtml}
      <div class="row-actions playlist-sheet-actions">
        <button type="button" class="ghost-btn" id="sr-done">Close</button>
      </div>
    `;

    const close = () => { if (dlg.open) dlg.close(); };
    body.querySelector('#sr-close-x')?.addEventListener('click', close);
    body.querySelector('#sr-done')?.addEventListener('click', close);
    body.querySelector('#sr-copy-playlist')?.addEventListener('click', async () => {
      await copyUrlWithToast(playlistUrl, isExamPaper
        ? `Full exam link copied (${qids.length || 1} Qs)!`
        : `Playlist link copied (${qids.length || 1} exercises)!`);
    });
    body.querySelector('#sr-copy-exam-signin')?.addEventListener('click', async () => {
      await copyUrlWithToast(examSignInUrl, 'Exam invite link (+ sign-in prompt) copied!');
    });
    body.querySelector('#sr-copy-single')?.addEventListener('click', async () => {
      await copyUrlWithToast(singleUrl, 'Direct exercise link copied!');
    });
    body.querySelector('#sr-copy-pod-link')?.addEventListener('click', async () => {
      const url = buildPlaylistShareUrl({ ...spec, roomCode: podCode });
      await copyUrlWithToast(url, `Study Together link (${podCode}) copied!`);
    });
    body.querySelector('#sr-sync-pod')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const ok = await window.StudyRooms.syncPlaylist(spec);
        if (ok) {
          toast('Synced playlist to your Study Together pod!');
          close();
        }
      } finally {
        if (btn.isConnected) btn.disabled = false;
      }
    });
    body.querySelector('#sr-open-pod')?.addEventListener('click', () => {
      close();
      if (!document.getElementById('view-runner')?.hidden) document.getElementById('run-exit-btn')?.click();
      navigate('room');
    });
    body.querySelector('#sr-create-pod')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        if (!(await window.StudyCommunity.requireProfile({ allowDemo: false, forcePrompt: true }))) return;
        const createdCode = await window.StudyRooms.createPodWithPlaylist(spec);
        if (createdCode) {
          const url = buildPlaylistShareUrl({ ...spec, roomCode: createdCode });
          await copyUrlWithToast(url, `Study Together pod ${createdCode} live — invite link copied!`);
          close();
        }
      } finally {
        if (btn.isConnected) btn.disabled = false;
      }
    });

    body.querySelector('#sr-signin-classmates')?.addEventListener('click', async () => {
      close();
      if (await window.StudyCommunity.requireProfile({ allowDemo: false, forcePrompt: true })) {
        openShareRunDialog(spec);
      }
    });

    const memberListEl = body.querySelector('#sr-member-list');
    const memberSearchEl = body.querySelector('#sr-member-search');
    if (memberListEl && window.StudyCommunity?.listClassmates) {
      let cachedMembers = [];
      let sentIds = new Set();
      let sharedPodCode = podCode || '';

      const paintMembers = () => {
        if (!memberListEl.isConnected) return;
        const q = String(memberSearchEl?.value || '').trim().toLowerCase();
        const filtered = cachedMembers.filter((m) => !q || `${m.nickname} ${m.school || ''} ${m.major || ''}`.toLowerCase().includes(q));
        if (!filtered.length) {
          memberListEl.innerHTML = `<span class="muted" style="font-size:12px">${cachedMembers.length ? 'No classmate matches that search.' : 'No classmates yet — send them the direct link above!'}</span>`;
          return;
        }
        memberListEl.innerHTML = filtered.slice(0, 20).map((m) => {
          const online = m.mode === 'break' || m.mode === 'working';
          const stLbl = m.mode === 'break' ? 'On break' : m.mode === 'working' ? 'Studying now' : 'Offline · gets popup on login';
          const isSent = sentIds.has(m.id);
          return `<div class="share-member-row">
            <div class="share-member-info">
              ${window.StudyCommunity.avatarHtml(m.nickname, m.avatar, 26)}
              <div style="min-width:0">
                <div class="share-member-name">
                  <span class="share-online-dot ${online ? 'is-online' : ''}" aria-hidden="true"></span>
                  <strong>${esc(m.nickname)}</strong>
                </div>
                <small class="muted">${esc(stLbl)}</small>
              </div>
            </div>
            <button type="button" class="${isSent ? 'ghost-btn' : 'primary-btn'} share-send-btn" data-sr-send-to="${esc(m.id)}" data-sr-send-name="${esc(m.nickname)}" ${isSent ? 'disabled' : ''}>${isSent ? `${uiIco('check', { size: 12 })} Sent` : 'Send →'}</button>
          </div>`;
        }).join('');

        memberListEl.querySelectorAll('[data-sr-send-to]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const targetId = btn.dataset.srSendTo;
            const targetName = btn.dataset.srSendName || 'classmate';
            const note = String(body.querySelector('#sr-member-note')?.value || '').trim();
            const wantPod = Boolean(body.querySelector('#sr-include-pod')?.checked);
            btn.disabled = true;
            btn.textContent = 'Sending…';
            try {
              let sendUrl = playlistUrl;
              if (wantPod) {
                if (!sharedPodCode) {
                  sharedPodCode = await window.StudyRooms.createPodWithPlaylist(spec);
                }
                if (sharedPodCode) {
                  sendUrl = buildPlaylistShareUrl({ ...spec, roomCode: sharedPodCode });
                }
              }
              const res = await window.StudyCommunity.sendPlaylistToMember({
                recipientId: targetId,
                title: spec.title || 'Shared Study Playlist',
                url: sendUrl,
                note,
              });
              if (res?.ok) {
                sentIds.add(targetId);
                btn.textContent = 'Open chat →';
                btn.className = 'ghost-btn share-send-btn';
                btn.disabled = false;
                btn.onclick = (ev2) => {
                  ev2.stopPropagation();
                  if (dlg.open) dlg.close();
                  window.StudyAiTutor?.openChat?.({ peerId: targetId, peerName: targetName });
                };
                toast(`Sent to ${targetName} — opened in side Chat`);
                if (dlg.open) dlg.close();
                window.StudyAiTutor?.openChat?.({ peerId: targetId, peerName: targetName });
              } else if (res?.fallbackCopy) {
                await copyUrlWithToast(sendUrl, `Copied link for ${targetName} (in-app messaging opens on breaks until Worker update).`);
                btn.disabled = false;
                btn.textContent = 'Send →';
              } else {
                toast(res?.error || 'Could not send to classmate.');
                btn.disabled = false;
                btn.textContent = 'Send →';
              }
            } catch {
              toast('Could not send right now.');
              if (btn.isConnected) {
                btn.disabled = false;
                btn.textContent = 'Send →';
              }
            }
          });
        });
      };

      memberSearchEl?.addEventListener('input', paintMembers);
      window.StudyCommunity.listClassmates().then((list) => {
        cachedMembers = list || [];
        paintMembers();
      }).catch(() => {
        if (memberListEl.isConnected) memberListEl.innerHTML = '<span class="muted" style="font-size:12px">Could not load classmates right now.</span>';
      });
    }

    if (!dlg.open) dlg.showModal();
  }

  async function launchRandomizedFullExam(courseId, examStyle = selectedExamStyle || 'guided') {
    if (isCourseInMaintenanceForUser(courseId)) {
      const m = getCourseMaintenance(courseId);
      toast(`${m?.badge || 'Under maintenance'} — ${m?.eta || 'reworking soon'}.`);
      return;
    }
    const bank = await ensureCourseBank(courseId);
    const cMeta = boot.catalog.find((c) => c.courseId === courseId);
    const memberCourse = members.course(courseId);
    const avail = (bank.questions || []).filter((q) => q.available !== false
      && (!memberCourse || ['synthetic_drill', 'mock_exam'].includes(q.origin)));

    // Prioritize revisit/in_progress -> unseen -> oldest completed (spaced retrieval) with randomization inside each tier
    const prioritizedShuffle = (list) => {
      const due = [];
      const unseen = [];
      const mastered = [];
      for (const q of list) {
        const rec = getProgressRecord(q.id);
        const st = rec?.status || 'not_started';
        if (st === 'revisit' || st === 'in_progress') due.push(q);
        else if (st === 'done') mastered.push({ q, ts: Date.parse(rec?.lastAttemptAt || '') || 0 });
        else unseen.push(q);
      }
      // Sort oldest mastered first, with small jitter so repeated mock builds stay varied
      mastered.sort((a, b) => (a.ts - b.ts) || (Math.random() - 0.5));
      return [...shuffleArray(due), ...shuffleArray(unseen), ...mastered.map((x) => x.q)];
    };

    const backfill = (current, pool, targetCount) => {
      if (current.length >= targetCount) return current.slice(0, targetCount);
      const usedIds = new Set(current.map((q) => q.id));
      const extras = prioritizedShuffle(pool.filter((q) => !usedIds.has(q.id)));
      return [...current, ...extras.slice(0, Math.max(0, targetCount - current.length))];
    };

    let picked = [];

    if (courseId === 'acct-2527') {
      // 10 MCQs + 4 multi-box FLOWmulti exercises spanning (1) Ch 2/3, (2) Ch 5, (3) Ch 7, (4) Ch 8 or Ch 10
      const mcqs = prioritizedShuffle(avail.filter((q) => q.kind === 'mcq')).slice(0, 10);
      const wfPool = avail.filter((q) => Array.isArray(q.wiseflowFields) && q.wiseflowFields.length >= 4);
      const pickOne = (topics, excludeIds) => {
        const cands = prioritizedShuffle(wfPool.filter((q) => topics.includes(String(q.topicId)) && !excludeIds.has(q.id)));
        return cands[0] || null;
      };
      const used = new Set();
      let exs = [];
      for (const grp of [['2', '3', 'DEB'], ['5'], ['7'], ['8'], ['10']]) {
        if (exs.length >= 4) break;
        const found = pickOne(grp, used);
        if (found) {
          used.add(found.id);
          exs.push(found);
        }
      }
      exs = backfill(exs, wfPool, 4);
      picked = [...mcqs, ...exs];
    } else if (courseId === 'econ-2522') {
      // 10 MCQs + 3 Short Answers + 1 Analytical Case (with shortfall backfill)
      const mcqs = prioritizedShuffle(avail.filter((q) => q.kind === 'mcq')).slice(0, 10);
      const nonMcq = avail.filter((q) => q.kind !== 'mcq');
      const cases = prioritizedShuffle(
        nonMcq.filter((q) => q.collectionId === 'SYN-CASE' || (q.pacing?.exam?.target || 0) >= 15)
      ).slice(0, 1);
      const caseIds = new Set(cases.map((q) => q.id));
      let shorts = prioritizedShuffle(
        nonMcq.filter((q) => !caseIds.has(q.id) && (q.pacing?.exam?.target || 6) <= 12)
      ).slice(0, 3);
      shorts = backfill(shorts, nonMcq.filter((q) => !caseIds.has(q.id)), 3);
      picked = [...mcqs, ...shorts, ...cases];
    } else if (courseId === 'math-2588') {
      // 12 calculation problems stratified across Finance (1-4), Algebra/Functions (5-10), Diff/Opt (11-15), Econ/Taylor (16-18)
      const calc = avail.filter((q) => q.kind === 'calculation');
      const b1 = prioritizedShuffle(calc.filter((q) => ['1', '2', '3', '4'].includes(String(q.topicId)))).slice(0, 3);
      const b2 = prioritizedShuffle(calc.filter((q) => ['5', '6', '7', '8', '9', '10'].includes(String(q.topicId)))).slice(0, 4);
      const b3 = prioritizedShuffle(calc.filter((q) => ['11', '12', '13', '14', '15'].includes(String(q.topicId)))).slice(0, 3);
      const b4 = prioritizedShuffle(calc.filter((q) => ['16', '17', '18'].includes(String(q.topicId)))).slice(0, 2);
      picked = backfill([...b1, ...b2, ...b3, ...b4], calc, Math.min(12, calc.length));
    } else if (courseId === 'ob-2537') {
      // 50 MCQs stratified evenly across all lessons (round-robin by topicId)
      const mcqPool = avail.filter((q) => q.kind === 'mcq');
      const byTopic = new Map();
      for (const q of mcqPool) {
        const tk = String(q.topicId || '0');
        if (!byTopic.has(tk)) byTopic.set(tk, []);
        byTopic.get(tk).push(q);
      }
      const queues = shuffleArray([...byTopic.values()].map((arr) => prioritizedShuffle(arr)));
      const target = Math.min(50, mcqPool.length);
      let cursor = 0;
      while (picked.length < target && queues.some((arr) => arr.length > 0)) {
        const bucket = queues[cursor % queues.length];
        if (bucket.length) picked.push(bucket.shift());
        cursor += 1;
      }
    } else if (courseId === 'prog-3021') {
      // Official Home Exam 2 4-task blueprint (Task 1: Loop/Cond, Task 2: Func/Dict/Date, Task 3: Pandas/Seaborn, Task 4: Time Series/Resample/Plot) + 2 rule/syntax checks
      const coding = avail.filter((q) => q.kind !== 'mcq');
      const t1 = prioritizedShuffle(coding.filter((q) => ['1', '2'].includes(String(q.topicId)))).slice(0, 1);
      const t2 = prioritizedShuffle(coding.filter((q) => ['3', '4'].includes(String(q.topicId)))).slice(0, 1);
      const t3 = prioritizedShuffle(coding.filter((q) => String(q.topicId) === '5')).slice(0, 1);
      const t4 = prioritizedShuffle(coding.filter((q) => String(q.topicId) === '6')).slice(0, 1);
      const tasks = backfill([...t1, ...t2, ...t3, ...t4], coding, Math.min(4, coding.length));
      const mcqs = prioritizedShuffle(avail.filter((q) => q.kind === 'mcq')).slice(0, 2);
      picked = [...tasks, ...mcqs];
    } else {
      // Fallback for any future course
      const coding = prioritizedShuffle(avail.filter((q) => q.kind !== 'mcq')).slice(0, 7);
      const mcqs = prioritizedShuffle(avail.filter((q) => q.kind === 'mcq')).slice(0, 3);
      picked = [...mcqs, ...coding];
    }

    if (!picked.length) picked = prioritizedShuffle(avail).slice(0, 12);

    window.StudyRunner.startRun({
      courseMeta: cMeta,
      bank,
      questionIds: picked.map((q) => q.id),
      mode: 'exam',
      examStyle,
      examCollectionId: 'randomized-mock',
      examTitle: `${cMeta?.shortTitle || courseId} · Custom Randomized Mock Exam`,
      durationMinutes: cMeta?.examInfo?.durationMinutes || 180,
      freshExamSit: examStyle === 'blind',
      profile: 'exam',
    });
  }

  const CONCEPT_STOP_WORDS = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'which', 'when', 'how',
    'are', 'not', 'all', 'one', 'two', 'three', 'four', 'five', 'per', 'into', 'under',
    'autumn', 'spring', 'exam', 'mock', 'mcq', 'exercise', 'session', 'chapter', 'activity',
    'problem', 'question', 'part', 'pts', 'ltd', 'inc', 'company', 'business', 'versus',
  ]);

  function questionConceptTokens(q) {
    const raw = `${q?.title || ''} ${(q?.promptMarkdown || '').slice(0, 140)}`.toLowerCase();
    const cleaned = raw.replace(/\b(?:wfa|wfb|wfc|wfd|e23f|e24h|e24v)[-\s]?[me]\d+\b/g, ' ');
    const words = cleaned.match(/[a-z]{4,}/g) || [];
    const set = new Set();
    for (const w of words) {
      if (!CONCEPT_STOP_WORDS.has(w)) set.add(w);
    }
    return set;
  }

  function areConceptSiblings(a, b) {
    if (!a || !b || a.id === b.id) return false;
    if (String(a.topicId || '') !== String(b.topicId || '')) return false;
    const sa = questionConceptTokens(a);
    const sb = questionConceptTokens(b);
    if (sa.size < 2 || sb.size < 2) return false;
    let shared = 0;
    for (const w of sa) if (sb.has(w)) shared++;
    const union = sa.size + sb.size - shared;
    return shared >= 2 && union > 0 && shared / union >= 0.38;
  }

  function spreadSimilarQuestions(items) {
    if (!Array.isArray(items) || items.length <= 2) return items;
    const arr = [...items];
    for (let i = 1; i < arr.length; i++) {
      const prev = arr[i - 1];
      const prev2 = i >= 2 ? arr[i - 2] : null;
      if (areConceptSiblings(arr[i], prev) || (prev2 && areConceptSiblings(arr[i], prev2))) {
        let swapIdx = -1;
        for (let k = i + 1; k < arr.length; k++) {
          if (!areConceptSiblings(arr[k], prev) && (!prev2 || !areConceptSiblings(arr[k], prev2))) {
            swapIdx = k;
            break;
          }
        }
        if (swapIdx !== -1) {
          const tmp = arr[i];
          arr[i] = arr[swapIdx];
          arr[swapIdx] = tmp;
        }
      }
    }
    return arr;
  }

  function interleaveByTopic(items, bandKeyFn) {
    if (items.length <= 2) return items;
    const out = [];
    let i = 0;
    while (i < items.length) {
      const key = bandKeyFn(items[i]);
      let j = i + 1;
      while (j < items.length && bandKeyFn(items[j]) === key) j++;
      const slice = items.slice(i, j);
      if (slice.length <= 2) {
        out.push(...slice);
      } else {
        const byTopic = new Map();
        for (const q of slice) {
          const tk = String(q.topicId || '0');
          if (!byTopic.has(tk)) byTopic.set(tk, []);
          byTopic.get(tk).push(q);
        }
        const queues = [...byTopic.values()];
        if (queues.length <= 1) {
          out.push(...slice);
        } else {
          let remaining = slice.length;
          while (remaining > 0) {
            for (const qArr of queues) {
              if (qArr.length) {
                out.push(qArr.shift());
                remaining--;
              }
            }
          }
        }
      }
      i = j;
    }
    return spreadSimilarQuestions(out);
  }

  function isNonExamAccountingWritten(q, bank = null) {
    const cid = String(q?.courseId || bank?.courseId || '');
    if (cid !== 'acct-2527') return false;
    const hasWf = Array.isArray(q?.wiseflowFields) && q.wiseflowFields.length > 0;
    return q?.kind === 'written' && !hasWf && !q?.numericCheck;
  }

  // Exam Relevance Judge (0-100) across all BI courses + universal syllabus-gap coverage floor.
  // Prioritises real official exams, weekly tutoring sessions, lecture-slide exercises, official
  // assignments, AND current-year syllabus-gap drills (topics testable on this year's exam even
  // when absent from past papers).
  const syllabusGapPriorityCache = new WeakMap();

  function baseExamRelevanceScore(q, bank = null) {
    if (!q) return 50;
    const cid = String(q.courseId || bank?.courseId || '');
    const col = String(q.collectionId || '');
    const tid = String(q.topicId || '');
    const hasWf = Array.isArray(q.wiseflowFields) && q.wiseflowFields.length > 0;
    const prov = window.StudyProvenance?.describe?.(q, bank);
    const cat = prov?.category || '';

    if (cid === 'acct-2527') {
      const coreAcctTopic = ['2', '3', '5', '7', '8', '10'].includes(tid);
      // EXC 3430 WISEflow exam is 100% FLOWmulti (10 MCQs + 4 numerical worksheets) — zero written essays.
      // Keep reading/textbook written tasks accessible in Explorer, but never Exam Priority or top-of-feed.
      if (isNonExamAccountingWritten(q, bank)) {
        if (col === 'reading' || cat === 'reading') return coreAcctTopic ? 45 : 42;
        if (col === 'book-ch1') return 38;
        return 43;
      }
      if (col === 'E23F' || cat === 'past_exam') return hasWf || q.kind !== 'mcq' ? 99 : 96;
      if (col === 'tutoring' || cat === 'tutoring') return 94 + (hasWf ? 2 : coreAcctTopic ? 1 : 0);
      if (col === 'lecture' || cat === 'lecture') return 91 + (hasWf ? 2 : coreAcctTopic ? 1 : 0);
      if (col === 'home') return 88 + (hasWf ? 3 : coreAcctTopic ? 2 : 0);
      if (col === 'WF-MOCK-D') return hasWf ? 87 : 84;
      if (col.startsWith('WF-MOCK-') || cat === 'ai_mock') return hasWf ? 86 : 82;
      if (col === 'diagnostics') return 79 + (coreAcctTopic ? 1 : 0);
      if (col === 'book-ch1') return 52;
      if (col.startsWith('book-') || cat === 'book') return (hasWf ? 78 : 64) + (Number(q.difficulty || 1) >= 2 ? 2 : 0);
    } else if (cid === 'prog-3021') {
      if (col === 'exam-2026s-1') return 100;
      if (col === 'exam-2025h-2') return 100;
      if (col === 'exam-2025h-1') return 98;
      if (col === 'exam-2024h-2') return 98;
      if (col === 'exam-2024h-1') return 96;
      if (col === 'official-mock-2') return 96;
      if (col === 'pandas-viz-exam2') return cat === 'past_exam' || cat === 'lecture' ? 94 : 92;
      if (col === 'official-mock') return 89;
      if (col === 'debugging-practice') return 89; // Official Debugging Practice covers Topic 4 syllabus gap
      if (col === 'mock-exam-a' || col === 'mock-exam-b' || cat === 'ai_mock') return 66;
      if (col === 'concept-mcq') return 63;
      if (col.startsWith('foundation-')) return 56;
    } else if (cid === 'math-2588') {
      const tier = Number(q.dlpfcBase || q.difficulty || 2);
      // In EBA 1181, weekly tutoring problem sets (especially Medium-difficulty core problems) are #1 exam priority,
      // followed by Tutoring Hard/Easy + Week 43 tutoring paper, then recent official past exams (EBA11805).
      if (col.startsWith('tut-') || cat === 'tutoring') {
        const coreMathTopic = !['1', '2'].includes(tid);
        if (tier === 2) return coreMathTopic ? 100 : 99;
        if (tier === 3) return coreMathTopic ? 97 : 96;
        return q.kind === 'mcq' ? 92 : 94;
      }
      if (col === 'paper-2022a') return 96; // Official Week 43 Oct 21 tutoring session paper
      const mathExamRanks = {
        'exam-2025h': 95,
        'exam-2024h': 94,
        'exam-2024v': 93,
        'exam-2023h': 93,
        'exam-2023v': 92,
        'exam-2022h': 91,
      };
      if (mathExamRanks[col]) return mathExamRanks[col];
      if (col.startsWith('paper-')) return 89;
      if (col === 'multchoice-2025') return 88;
      if (col.startsWith('mc-')) return 78;
      if (col === 'mock-exam-math-autumn-2026' || cat === 'ai_mock') return 65;
      if (cat === 'ai_synthetic') return 58;
    } else if (cid === 'econ-2522') {
      const econExamRanks = {
        E26S: 100,
        'E-THOMAS-222372': 100,
        E25F: 99,
        'E-THOMAS-206601': 98,
        'E-THOMAS-206603': 98,
        E25S: 97,
        E24F: 96,
        E24S: 94,
        E23F: 93,
      };
      if (econExamRanks[col]) return Math.min(100, econExamRanks[col] + (q.kind !== 'mcq' ? 1 : 0));
      if (col.startsWith('E-THOMAS-')) return 95;
      if (/^L\d/.test(col)) return 91 + (q.kind !== 'mcq' ? 1 : 0);
      if (/^T\d/.test(col)) return 89 + (q.kind !== 'mcq' ? 1 : 0);
      if (col === 'OBSID-BANK') return 88; // Exam-calibrated syllabus traps & edge-case practice
      if (col === 'SYN-CASE') return 62;
      if (col === 'SYN-SHORT') return 60;
      if (col === 'SYN-MCQ') return 55;
    } else if (cid === 'ob-2537') {
      if (col === 'sample-exam') return 99;
      if (col === 'lesson-8' || col === 'tech-structure') return 92;
      if (col === 'diagnostics') return 91;
      if (col === 'bi-2026-slide-drills') return 90; // BI 2026 Slide & Exam Gap Drills (new syllabus coverage)
      if (col === 'wiseflow-mock-nov19-blueprint') return 88; // Official Nov 19 WISEflow Blueprint Mock
      if (col === 'nov19-mock-25') return 68;
      if (col === 'wiseflow-mock-1') return 65;
    }

    // Universal fallback for any other synced / custom course
    if (cat === 'past_exam') return 95;
    if (cat === 'tutoring') return 91;
    if (cat === 'lecture') return 89;
    if (cat === 'exercise') return 85;
    if (cat === 'reading') return 74;
    if (cat === 'ai_mock') return 64;
    if (cat === 'ai_synthetic') return 56;
    if (cat === 'book') return 50;
    return ['synthetic_drill', 'mock_exam'].includes(q.origin) ? 58 : 82;
  }

  function isExplicitSyllabusGapQuestion(q) {
    if (!q) return false;
    const col = String(q.collectionId || '');
    if (col === 'bi-2026-slide-drills' || col === 'OBSID-BANK' || col === 'debugging-practice') return true;
    if (q.examPriority === true || q.syllabusGap === true) return true;
    if (Array.isArray(q.tags) && q.tags.some((t) => /syllabus[-_ ]?gap|new[-_ ]?syllabus|2026[-_ ]?exam/i.test(String(t)))) {
      return true;
    }
    return false;
  }

  // Guarantees every testable syllabus topic in a course has at least 1–2 Exam Priority tasks,
  // even when that curriculum topic hasn't appeared on an official past exam yet.
  function getSyllabusGapPriorityIds(bank) {
    if (!bank || !Array.isArray(bank.questions) || !bank.questions.length) return new Set();
    const cached = syllabusGapPriorityCache.get(bank);
    if (cached) return cached;
    const byTopic = new Map();
    const coveredTopics = new Set();
    for (const q of bank.questions) {
      if (!q || q.available === false) continue;
      if (isNonExamAccountingWritten(q, bank)) continue;
      const tid = String(q.topicId || '');
      if (!tid) continue;
      const sc = baseExamRelevanceScore(q, bank);
      if (sc >= 88) {
        coveredTopics.add(tid);
      }
      if (!byTopic.has(tid)) byTopic.set(tid, []);
      byTopic.get(tid).push({ q, sc });
    }
    const promoted = new Set();
    for (const [tid, list] of byTopic.entries()) {
      if (coveredTopics.has(tid)) continue;
      // Pick up to 2 highest-signal exam-style tasks (preferring mock/exam/higher difficulty, non-reading)
      const ranked = [...list].sort((a, b) => {
        if (b.sc !== a.sc) return b.sc - a.sc;
        const da = Number(a.q.difficulty || a.q.dlpfcBase || 2);
        const db = Number(b.q.difficulty || b.q.dlpfcBase || 2);
        if (db !== da) return db - da;
        return String(a.q.id || '').localeCompare(String(b.q.id || ''));
      });
      for (const pick of ranked.slice(0, 2)) {
        promoted.add(pick.q.id);
      }
    }
    syllabusGapPriorityCache.set(bank, promoted);
    return promoted;
  }

  function examRelevanceScore(q, bank = null) {
    const base = baseExamRelevanceScore(q, bank);
    if (base >= 88) return base;
    if (q && bank && getSyllabusGapPriorityIds(bank).has(q.id)) return 88;
    return base;
  }

  function getExamPriorityInfo(q, bank = null) {
    const base = baseExamRelevanceScore(q, bank);
    const autoGap = Boolean(q && bank && base < 88 && getSyllabusGapPriorityIds(bank).has(q.id));
    const score = autoGap ? 88 : base;
    const isSyllabusGap = autoGap || (score >= 88 && isExplicitSyllabusGapQuestion(q));
    return { isPriority: score >= 88, isSyllabusGap, score };
  }

  function examRelevanceBand(q, bank = null) {
    const score = examRelevanceScore(q, bank);
    const cid = String(q?.courseId || bank?.courseId || '');
    if (cid === 'math-2588') {
      if (score >= 99) return 0; // Top Math Priority: Medium-difficulty weekly tutoring session problems
      if (score >= 96) return 1; // Other weekly tutoring Hard problems & Week 43 tutoring paper
      if (score >= 88) return 2; // Recent official EBA11805 past exams, tutoring warmups & course papers
      if (score >= 70) return 3; // Older midterm MC drills
      return 4;                  // AI mock & synthetic practice
    }
    if (score >= 88) return 0; // Core Exam Priority (Official Exams, Tutoring, Lecture Exercises, Home Assignments)
    if (score >= 70) return 1; // Official Supporting (Diagnostics, Readings, Extra MC Drills)
    if (score >= 52) return 2; // Exam-Calibrated Mocks & Core Textbook
    return 3;                  // Supplementary Drills / Intro
  }

  function buildEffortSortedQueue(questions, budgetMinutes = 75, profile = 'learning', filterTopics = [], effortMode = 'auto', quick = false, exactDifficulty = 0, bank = null, excludeIds = null) {
    const rawMode = effortMode === 'auto' ? getResolvedFocusMode() : effortMode;
    const mode =
      rawMode === 'deep'
        ? 'high_dlpfc'
        : rawMode === 'balanced'
        ? 'med_dlpfc'
        : rawMode === 'light'
        ? 'low_dlpfc'
        : rawMode;
    const nowIso = new Date().toISOString();
    const topicSet = new Set((filterTopics || []).filter(Boolean).map(String));
    const excludeSet = excludeIds ? new Set(excludeIds) : null;
    const qTier = (q) => effectiveDlpfc(q).tier;

    let pool = (questions || []).filter((q) => {
      if (q.available === false) return false;
      if (getProgressRecord(q.id)?.status === 'done') return false;
      if (excludeSet && excludeSet.has(q.id)) return false;
      if (topicSet.size && !topicSet.has(String(q.topicId))) return false;
      if (exactDifficulty && qTier(q) !== exactDifficulty) return false;
      return true;
    });

    // EXC 3430 exam is 100% MCQs + numerical worksheets — keep written essays off automatic feeds while exam-format tasks remain
    const examFormatPool = pool.filter((q) => !isNonExamAccountingWritten(q, bank));
    if (examFormatPool.length >= 1) {
      pool = examFormatPool;
    }

    const qMin = (q) => calibratedParSec(q, profile) / 60;
    if (quick) {
      const short = pool.filter((q) => qMin(q) <= budgetMinutes);
      pool = short.length ? short : pool.sort((a, b) => qMin(a) - qMin(b)).slice(0, 1);
    }

    if (!exactDifficulty && mode === 'high_dlpfc') {
      const highMedUnfinished = pool.filter(
        (q) => qTier(q) >= 2 && (getProgressRecord(q.id)?.status || 'not_started') !== 'done'
      );
      if (highMedUnfinished.length >= 1) {
        pool = pool.filter((q) => qTier(q) >= 2);
      } else {
        const highMedAny = pool.filter((q) => qTier(q) >= 2);
        if (highMedAny.length >= 2) pool = highMedAny;
      }
    } else if (!exactDifficulty && mode === 'low_dlpfc') {
      const lowMedPool = pool.filter((q) => qTier(q) <= 2 || qMin(q) <= 8);
      if (lowMedPool.length >= 3) pool = lowMedPool;
    }

    const bucketRank = (q) => {
      const r = getProgressRecord(q.id) || {};
      const st = r.status || 'not_started';
      const isDue = r.fsrs?.due && r.fsrs.due <= nowIso;
      if (st === 'revisit') return 0;
      if (st === 'in_progress') return 1;
      if (isDue) return 2;
      if (st === 'not_started') return 3;
      return 4;
    };

    const tierRank = (q) => {
      const t = qTier(q);
      if (mode === 'high_dlpfc') return 3 - t; // 3 -> 2 -> 1
      if (mode === 'med_dlpfc') return t === 2 ? 0 : t === 1 ? 1 : 2; // 2 -> 1 -> 3
      return t - 1; // 1 -> 2 -> 3
    };

    const relBand = (q) => examRelevanceBand(q, bank);
    const relScore = (q) => examRelevanceScore(q, bank);

    pool.sort((a, b) => {
      const ba = bucketRank(a);
      const bb = bucketRank(b);
      if (ba !== bb) return ba - bb;

      // Prioritise unfinished core exam-relevant BI tasks (Official Exams, Tutoring, Lecture Slides, Assignments) first!
      const ra = relBand(a);
      const rb = relBand(b);
      if (ra !== rb) return ra - rb;

      const ta = tierRank(a);
      const tb = tierRank(b);
      if (ta !== tb) return ta - tb;

      const sa = relScore(a);
      const sb = relScore(b);
      if (sa !== sb) return sb - sa;

      if (mode === 'high_dlpfc') {
        const qa = qMin(a);
        const qb = qMin(b);
        if (Math.abs(qb - qa) > 0.2) return qb - qa;
      } else if (mode === 'low_dlpfc') {
        return qMin(a) - qMin(b);
      }

      return effectiveDifficulty(b) - effectiveDifficulty(a);
    });

    // Interleave distinct topics within each (statusBucket, relevanceBand, dlpfcTier) band so core exam tasks always lead
    pool = interleaveByTopic(pool, (q) => `${bucketRank(q)}:${relBand(q)}:${tierRank(q)}`);

    const maxItems = Math.max(30, Math.min(80, Math.round(budgetMinutes * 1.1)));
    const chosen = [];
    let accMin = 0;
    for (const q of pool) {
      const qm = qMin(q);
      if (chosen.length && (accMin + qm > budgetMinutes * 1.25 || chosen.length >= maxItems)) {
        if (chosen.length >= (accMin >= budgetMinutes * 0.7 ? 1 : 2)) break;
        continue;
      }
      chosen.push(q.id);
      accMin += qm;
      if (accMin >= budgetMinutes * 0.94) break;
    }
    if (!chosen.length && pool.length) chosen.push(pool[0].id);
    return chosen;
  }

  async function launchCalendarBlock(block) {
    const meta = describeScheduledBlock(block);
    const courseId = meta.course?.courseId || block.courseId;
    if (!courseId) {
      toast('This block is not linked to a course yet.');
      return;
    }
    let bank;
    try {
      bank = await ensureCourseBank(courseId);
    } catch {
      toast('Could not load this course bank. Check your connection and try again.');
      return;
    }
    const cMeta = meta.course || boot.catalog.find((c) => c.courseId === courseId);
    const prof = block.recommendedProfile || 'learning';
    const blockDlpfcMode = sessionFocusMode !== 'auto' ? getResolvedFocusMode() : meta.dlpfc.mode;
    const topicIds = meta.topicIds?.length ? meta.topicIds : (block.topicIds || []);
    const hydratedEntry = hydratedBlockCache.get(block.eventId) || null;
    const hydratedQids = (hydratedEntry?.questionIds || []).filter((id) => getProgressRecord(id)?.status !== 'done');
    let qids = hydratedEntry?.swapped && hydratedQids.length
      ? hydratedQids
      : (block.autoQueue?.questionIds || []).filter((id) => getProgressRecord(id)?.status !== 'done');
    if (!qids.length && sessionFocusMode === 'auto' && hydratedQids.length) {
      qids = hydratedQids;
    }
    if (!hydratedEntry?.swapped && (sessionFocusMode !== 'auto' || !qids.length)) {
      qids = buildEffortSortedQueue(
        bank.questions || [],
        Number(block.attemptBudgetMinutes || block.focusMinutes || homeBlockMinutes || 50),
        prof,
        topicIds,
        blockDlpfcMode,
        false,
        0,
        bank
      );
    }
    if (!qids.length) {
      // Fallback: review completed questions from that topic/course rather than failing silently
      const fallback = (bank.questions || []).filter((q) => q.available !== false && !isNonExamAccountingWritten(q, bank));
      qids = (fallback.length ? fallback : (bank.questions || []).filter((q) => q.available !== false)).slice(0, 8).map((q) => q.id);
    }
    if (!qids.length) {
      toast('No practice questions available in this course.');
      return;
    }
    window.StudyRunner.startRun({
      courseMeta: cMeta,
      bank,
      questionIds: qids,
      mode: 'practice',
      profile: prof,
      calendarBlock: block,
      effortMode: blockDlpfcMode,
      swapExcludedIds: hydratedEntry?.swapped ? [...(blockSwapHistory.get(block.eventId)?.excluded || qids)] : [...qids],
      swapCycle: hydratedEntry?.swapCycle || 0,
    });
  }

  async function swapActiveRunPlaylist(activeRun) {
    if (!activeRun || activeRun.mode === 'exam') {
      toast('Alternative playlist swap is available in Practice mode.');
      return;
    }
    const courseId = activeRun.courseMeta?.courseId || activeRun.bank?.courseId;
    if (!courseId) return;
    const bank = activeRun.bank || await ensureCourseBank(courseId).catch(() => null);
    if (!bank?.questions?.length) return;
    const cMeta = activeRun.courseMeta || boot.catalog.find((c) => c.courseId === courseId);
    const prof = activeRun.profile || 'learning';
    const currentIds = Array.isArray(activeRun.questionIds) ? activeRun.questionIds : [];
    const curQs = currentIds.map((id) => activeRun.questionsById?.[id]).filter(Boolean);

    // Keep the exact same DLPFC tier as the current playlist
    let effMode = activeRun.effortMode || '';
    if (!effMode && curQs.length) {
      const tiers = curQs.map((q) => effectiveDlpfc(q).tier).sort((a, b) => a - b);
      const medTier = tiers[Math.floor(tiers.length / 2)] || 2;
      effMode = medTier >= 3 ? 'high_dlpfc' : medTier === 2 ? 'med_dlpfc' : 'low_dlpfc';
    }
    if (!effMode) effMode = getResolvedFocusMode();

    const estCurMin = Math.round(curQs.reduce((s, q) => s + calibratedParSec(q, prof) / 60, 0));
    const budget = Math.max(25, Math.min(65, Number(activeRun.calendarBlock?.attemptBudgetMinutes || activeRun.calendarBlock?.focusMinutes || estCurMin || homeBlockMinutes || 45)));
    const curTopics = [...new Set(curQs.map((q) => String(q.topicId)).filter(Boolean))];
    const excludeSet = new Set([...(activeRun.swapExcludedIds || []), ...currentIds]);

    // Prefer fresh alternative in the same topic(s) at the same DLPFC; if none left, pick related exam topics at the same DLPFC
    let nextIds = curTopics.length === 1
      ? buildEffortSortedQueue(bank.questions, budget, prof, curTopics, effMode, false, 0, bank, excludeSet)
      : [];
    let widened = false;
    if (!nextIds.length) {
      nextIds = buildEffortSortedQueue(bank.questions, budget, prof, [], effMode, false, 0, bank, excludeSet);
      widened = curTopics.length === 1;
    }
    let nextCycle = Number(activeRun.swapCycle || 0) + 1;
    let nextExcluded = new Set([...excludeSet, ...nextIds]);
    if (!nextIds.length) {
      // Cycled through all unseen sets: wrap cleanly excluding only the active run
      const freshExclude = new Set(currentIds);
      nextIds = buildEffortSortedQueue(bank.questions, budget, prof, [], effMode, false, 0, bank, freshExclude);
      nextCycle = 1;
      nextExcluded = new Set([...freshExclude, ...nextIds]);
    }
    if (!nextIds.length) {
      toast('No other unfinished exercises left in this course right now.');
      return;
    }
    const qById = new Map(bank.questions.map((q) => [q.id, q]));
    const chosenQs = nextIds.map((id) => qById.get(id)).filter(Boolean);
    const tierShort = effMode === 'high_dlpfc' ? 'Deep Focus' : effMode === 'med_dlpfc' ? 'Applied' : 'Light Review';
    const label = homeBlockTitle(summarizePlaylistTopicLabel(chosenQs, bank, ''), cMeta);

    window.StudyRunner.startRun({
      courseMeta: cMeta,
      bank,
      questionIds: nextIds,
      mode: 'practice',
      profile: prof,
      calendarBlock: activeRun.calendarBlock || null,
      returnTo: activeRun.returnTo || null,
      effortMode: effMode,
      swapExcludedIds: [...nextExcluded],
      swapCycle: nextCycle,
    });
    window.StudyWebTelemetry?.track?.('feature_use', 'swap_runner');
    toast(`Swapped (${tierShort}${widened ? ' · related' : ''}): ${label} · ${chosenQs.length} ${chosenQs.length === 1 ? 'task' : 'tasks'}`);
  }

  async function launchSmartCourseRun(courseId, budgetMinutes = 75, profile = 'learning', filterTopic = '', effortMode = 'auto', quick = false, exactDifficulty = 0) {
    if (isCourseInMaintenanceForUser(courseId)) {
      const m = getCourseMaintenance(courseId);
      toast(`${m?.badge || 'Under maintenance'} — ${m?.eta || 'reworking soon'}.`);
      return;
    }
    const bank = await ensureCourseBank(courseId);
    const cMeta = boot.catalog.find((c) => c.courseId === courseId);
    const chosen = buildEffortSortedQueue(
      bank.questions || [],
      budgetMinutes,
      profile,
      filterTopic ? [filterTopic] : [],
      quick ? 'med_dlpfc' : effortMode,
      quick,
      exactDifficulty,
      bank
    );
    if (!chosen.length) {
      const diffLbl = exactDifficulty === 1 ? 'Easy' : exactDifficulty === 2 ? 'Medium' : exactDifficulty === 3 ? 'Hard' : '';
      toast(diffLbl
        ? `No unfinished ${diffLbl} questions left in ${cMeta?.code || 'this course'}. Switch to All or open Topics.`
        : 'No unfinished questions here. Open Topics & practice to review completed questions.');
      return;
    }

    window.StudyRunner.startRun({
      courseMeta: cMeta,
      bank,
      questionIds: chosen,
      mode: 'practice',
      profile,
      effortMode: quick ? 'med_dlpfc' : (effortMode === 'auto' ? getResolvedFocusMode() : effortMode),
    });
  }

  // ---------------------------------------------------------------------------
  // VIEW 3: COURSE EXPLORER & TASK STATUS MANAGER (Difficulty, Horizon & Interleaving)
  // ---------------------------------------------------------------------------
  async function renderCourseExplorer(courseId, initialPreset = '', initialFilters = null) {
    const root = document.getElementById('course-explorer-root');
    if (!courseId && boot.catalog.length) courseId = boot.catalog[0].courseId;
    selectedCourseId = courseId;
    if (!courseId) {
      root.innerHTML = '<div class="panel"><p>No course banks loaded yet.</p></div>';
      return;
    }

    const maint = getCourseMaintenance(courseId);
    if (maint && !canBypassCourseMaintenance()) {
      const cMeta = boot.catalog.find((c) => c.courseId === courseId) || { courseId, code: 'EBA 3400', title: 'Programming, Data Extraction and Visualisation', color: '#2563eb' };
      document.title = `${cMeta.code ? `${cMeta.code} ` : ''}${cMeta.title} (${tr('Under Maintenance', 'Under vedlikehold')}) · Study-OS`;
      const coursePillsHtml = boot.catalog
        .map((c) => {
          const active = c.courseId === courseId;
          const m = isCourseInMaintenanceForUser(c.courseId);
          return `<button type="button" class="exp-course-pill ${active ? 'active' : ''} ${m ? 'exp-course-pill-maintenance' : ''}" data-pick-course="${esc(c.courseId)}" role="tab" aria-selected="${active}" style="--pill-accent:${esc(c.color)}">
            <span class="exp-course-dot" aria-hidden="true"></span>
            <strong>${esc(c.code)}</strong>
            <span class="exp-course-pill-name">${esc(c.shortTitle || c.title)}</span>
            <small>${m ? 'Maint.' : Number(c.questionCount || 0)}</small>
          </button>`;
        })
        .join('');
      const otherCourses = boot.catalog.filter((c) => !isCourseInMaintenanceForUser(c.courseId));
      root.innerHTML = `
        <div class="panel">
          <div class="row-between" style="margin-top:0;align-items:flex-start;gap:10px">
            <div>
              <span class="eyebrow">Courses · Click a subject to switch</span>
              <h2 style="margin:2px 0 0;font-size:19px">${esc(cMeta.code || '')} · ${esc(cMeta.title || '')}</h2>
            </div>
            <div class="row-actions" style="flex-wrap:wrap">
              <span class="badge maintenance">${esc(maint.badge)}</span>
              <button type="button" class="ghost-btn" id="exp-open-ref">Course Notes</button>
            </div>
          </div>
          <div class="exp-course-pills" role="tablist" aria-label="Choose course">${coursePillsHtml}</div>

          <div class="maintenance-notice-box">
            <span class="badge maintenance">${esc(maint.badge)} · ${esc(maint.eta)}</span>
            <h3 style="margin:10px 0 6px">${esc(cMeta.code || '')} is being reworked for December</h3>
            <p class="muted" style="max-width:56ch;margin:0 auto 14px">${esc(maint.detail)}</p>
            <div class="row-actions" style="justify-content:center;flex-wrap:wrap;gap:8px">
              ${otherCourses.map((oc) => `<button type="button" class="ghost-btn" data-pick-course="${esc(oc.courseId)}">${esc(oc.code)} ${esc(oc.shortTitle || oc.title)} →</button>`).join('')}
            </div>
          </div>
        </div>
      `;
      root.querySelectorAll('[data-pick-course]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextId = btn.dataset.pickCourse;
          if (nextId && nextId !== courseId) {
            window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
            renderCourseExplorer(nextId, '');
          }
        });
      });
      root.querySelector('#exp-open-ref')?.addEventListener('click', () => openReferenceDrawer(cMeta));
      return;
    }

    root.innerHTML = '<div class="panel"><p class="muted">Loading course bank…</p></div>';
    let bank;
    try {
      bank = await ensureCourseBank(courseId);
    } catch {
      root.innerHTML = '<div class="panel"><p>Could not load this course. Check your connection or open a course saved for offline.</p></div>';
      return;
    }
    if (selectedCourseId !== courseId || currentView !== 'course') return;
    const cMeta = boot.catalog.find((c) => c.courseId === courseId) || { courseId, title: bank.title, shortTitle: bank.shortTitle };
    if (cMeta?.code || cMeta?.title) {
      document.title = `${cMeta.code ? `${cMeta.code} ` : ''}${cMeta.title || bank.title || tr('Courses', 'Emner')} · Study-OS`;
    }
    const localCanvasId = String(cMeta.canvasId || bank.canvasId || '');
    const localCourse = !isStaticWeb && boot.canvasArchive?.courses?.some((item) => String(item.canvasId) === localCanvasId);
    const localFiles = localCourse
      ? await apiGet(`/api/canvas/documents?course=${encodeURIComponent(localCanvasId)}`)
        .then((result) => result.files || []).catch(() => [])
      : [];
    if (selectedCourseId !== courseId || currentView !== 'course') return;
    const localLibrary = localCourse ? `<details class="curriculum" id="course-local-documents">
      <summary>Course files on this device (${localFiles.length})</summary>
      ${boot.canvasArchive.hasResyncApp ? '<button type="button" class="ghost-btn" id="exp-add-canvas-files">Add books or PDFs</button>' : ''}
      ${localFiles.length ? `
        <label class="field-label">Find a local file <input type="search" id="exp-find-local-file"></label>
        <ul>${localFiles.map((file, index) => {
          const url = `/api/canvas-file?path=${encodeURIComponent(file.path)}`;
          return `<li>${file.kind === 'pdf'
            ? `<button type="button" class="member-file" data-local-pdf="${index}">${esc(file.name)}</button>`
            : `<a href="${esc(url)}" download>${esc(file.name)}</a>`}</li>`;
        }).join('')}</ul>` : ''}
    </details>` : '';
    const defaultSort = 'exam_relevance';
    const documents = members.course(courseId)?.documents || [];
    const documentSections = new Map();
    for (const doc of documents) {
      if (!documentSections.has(doc.section)) documentSections.set(doc.section, []);
      documentSections.get(doc.section).push(doc);
    }
    const canEditPdf = Boolean(window.StudyPdfCraft?.isAvailable?.());
    const library = [...documentSections].map(([section, files]) => `
      <details class="course-document-group">
        <summary>${esc(section)} (${files.length})</summary>
        <ul>${files.map((doc) => `<li class="row-between" style="gap:8px"><button type="button" class="member-file"
          data-member-download="${esc(doc.id)}" data-member-mime="${esc(doc.mime)}" data-filename="${esc(doc.title)}">
          ${esc(doc.title)}</button>${canEditPdf && doc.mime === 'application/pdf' ? `<button type="button" class="ghost-btn pdf-row-edit-btn" data-member-pdfcraft="${esc(doc.id)}" data-member-pdfcraft-name="${esc(doc.title)}" title="Edit, highlight, annotate, or OCR in PdfCraft">Edit</button>` : ''}</li>`).join('')}</ul>
      </details>`).join('');

    const topicOptions =
      `<option value="all">All Topics / Chapters</option>` +
      (bank.topics || []).map((t) => `<option value="${esc(t.id)}">${esc(t.title)}</option>`).join('');

    const collOptions =
      `<option value="all">All Sources &amp; Past Papers</option>` +
      (bank.collections || []).map((c) => `<option value="${esc(c.id)}">${esc(examLabel(c.title))}</option>`).join('');

    const topicCounts = new Map();
    for (const question of bank.questions || []) {
      if (question.available !== false) {
        const key = String(question.topicId);
        topicCounts.set(key, (topicCounts.get(key) || 0) + 1);
      }
    }
    const curriculum = (bank.topics || []).map((topic) => {
      const count = topicCounts.get(String(topic.id)) || 0;
      const file = topic.obsidianFile || cMeta.obsidian?.mainReference || '';
      const ref = publicReferenceUrl(file, topic.obsidianHeading || '');
      const practice = count
        ? `<button type="button" class="ghost-btn" data-practice-topic="${esc(topic.id)}">Practice (${count})</button>`
        : '<small>Notes only</small>';
      return `<li>
        <span>${esc(topic.title)}</span>
        <div class="row-actions">
          ${ref ? `<a href="${esc(ref)}" class="ghost-btn">Notes</a>` : ''}
          ${practice}
        </div>
      </li>`;
    }).join('');

    const coursePillsHtml = boot.catalog
      .map((c) => {
        const active = c.courseId === courseId;
        const mLocked = isCourseInMaintenanceForUser(c.courseId);
        const mMeta = getCourseMaintenance(c.courseId);
        return `<button type="button" class="exp-course-pill ${active ? 'active' : ''} ${mLocked ? 'exp-course-pill-maintenance' : ''}" data-pick-course="${esc(c.courseId)}" role="tab" aria-selected="${active}" style="--pill-accent:${esc(c.color)}"${mMeta ? ` title="${esc(mMeta.badge)} · ${esc(mMeta.eta)}"` : ''}>
          <span class="exp-course-dot" aria-hidden="true"></span>
          <strong>${esc(c.code)}</strong>
          <span class="exp-course-pill-name">${esc(c.shortTitle || c.title)}</span>
          <small>${mLocked ? 'Maint.' : Number(c.questionCount || 0)}</small>
        </button>`;
      })
      .join('');

    const adminMaintBanner = maint && canBypassCourseMaintenance()
      ? `<div class="admin-maintenance-banner">
           <span class="badge maintenance">Under maintenance for students</span>
           <span>Marked as <strong>${esc(maint.eta)}</strong> for classmates — unlocked with full access for your Admin account.</span>
         </div>`
      : '';

    const hasBookItems = (bank.questions || []).some((q) => (q.provenance?.category || q.origin) === 'book' || q.origin === 'textbook');
    const topicTitlesAll = (bank.topics || []).map((t) => String(t.title || ''));
    const unitSingular = topicTitlesAll.some((s) => /^(?:Chapter|Ch\.?)\s*\d+/i.test(s))
      ? 'chapter'
      : topicTitlesAll.some((s) => /^Lesson\s*\d+/i.test(s))
        ? 'lesson'
        : 'topic';
    const unitCapitalized = unitSingular.charAt(0).toUpperCase() + unitSingular.slice(1);

    root.innerHTML = `
      <div class="panel">
        <div class="row-between" style="margin-top:0;align-items:flex-start;gap:10px">
          <div>
            <span class="eyebrow">Courses · Click a subject to switch</span>
            <h2 style="margin:2px 0 0;font-size:19px">${esc(cMeta.code || '')} · ${esc(cMeta.title || bank.title || '')}</h2>
          </div>
          <div class="row-actions" style="flex-wrap:wrap">
            <button type="button" class="ghost-btn" id="exp-open-exams">Mock Exams</button>
            <button type="button" class="ghost-btn" id="exp-open-ref">Reference</button>
            ${cMeta.obsidianUri ? `<a class="ghost-btn" href="${esc(cMeta.obsidianUri)}">Obsidian ↗</a>` : ''}
          </div>
        </div>
        <div class="exp-course-pills" role="tablist" aria-label="Choose course">
          ${coursePillsHtml}
          <button type="button" class="exp-course-pill exp-comm-toggle-pill" id="btn-toggle-comm-courses" aria-expanded="false" aria-controls="course-view-community-shelf" title="Browse &amp; practice community-synced courses across Norwegian universities">
            <span class="exp-comm-plus" aria-hidden="true">+</span>
            <strong>Community</strong>
            <span class="exp-course-pill-name">All Universities</span>
            <small id="comm-courses-count-badge" hidden></small>
          </button>
        </div>
        <div id="course-view-community-shelf" class="exp-comm-shelf" hidden></div>
        ${adminMaintBanner}

        ${isStaticWeb && curriculum ? `<details class="curriculum">
          <summary>Curriculum and study materials</summary>
          <ol>${curriculum}</ol>
          <p><a href="https://canvas.bi.no/${cMeta.canvasId ? `courses/${encodeURIComponent(cMeta.canvasId)}` : ''}" target="_blank" rel="noopener">Course handouts and assignments in BI Canvas ↗</a></p>
        </details>` : ''}
        ${library ? `<details class="curriculum">
          <summary>Original course files (${documents.length})</summary>
          <input type="search" id="member-file-search" aria-label="Find course files" placeholder="Find a book, slide deck or exam">
          ${library}
        </details>` : ''}
        ${isStaticWeb ? (() => {
          const browserFiles = window.StudyLocalSources?.list?.(courseId) || [];
          if (!browserFiles.length) return '';
          const hasBookSources = Object.values(bank.sources || {}).some((s) => s?.kind === 'book');
          const syncNow = getBiSyncStatus().hasEverSynced;
          return `<details class="curriculum" id="course-browser-vault">
            <summary>Your local books &amp; PDFs in this browser (${browserFiles.length})</summary>
            <p class="muted" style="font-size:13px;margin:6px 0 10px">
              Drop your own ${hasBookSources ? 'textbook PDF or ' : ''}downloaded Canvas PDFs here to unlock side-by-side page reading. Files stay <strong>100% private in this browser</strong> (never uploaded).
            </p>
            <div class="row-actions" style="gap:8px;margin-bottom:10px;flex-wrap:wrap">
              <label class="primary-btn source-gate-upload-btn" style="padding:7px 13px;font-size:13px">
                + Add PDFs / Textbook to Browser
                <input type="file" id="exp-browser-pdf-input" accept=".pdf,application/pdf" multiple hidden>
              </label>
              ${!syncNow ? '<button type="button" class="ghost-btn" id="exp-open-bi-sync">Sync Canvas →</button>' : '<span class="badge good">Canvas Connected</span>'}
            </div>
            <ul>${browserFiles.map((f) => `<li class="row-between" style="gap:8px">
              <button type="button" class="member-file" data-browser-pdf-key="${esc(f.key)}" data-browser-pdf-title="${esc(f.title || f.filename)}">${esc(f.filename)} <small class="muted">(${esc(window.StudyLocalSources.formatBytes(f.size))})</small></button>
              <span class="row-actions" style="gap:4px;flex-shrink:0">
                ${canEditPdf ? `<button type="button" class="ghost-btn pdf-row-edit-btn" data-browser-pdf-edit="${esc(f.key)}" data-browser-pdf-title="${esc(f.title || f.filename)}" title="Edit in PdfCraft">Edit</button>` : ''}
                <button type="button" class="ghost-btn" style="padding:2px 8px;font-size:11.5px" data-browser-pdf-del="${esc(f.key)}">Remove</button>
              </span>
            </li>`).join('')}</ul>
          </details>`;
        })() : ''}
        ${localLibrary}
        <div id="course-ed-feed-slot"></div>

        <div class="exp-status-tabs" role="tablist" aria-label="Exercise progress view">
          <button type="button" class="exp-status-tab active" data-status-tab="unfinished" role="tab" aria-selected="true">To Do <span class="exp-tab-cnt" id="cnt-tab-todo">0</span></button>
          <button type="button" class="exp-status-tab" data-status-tab="solo_retry" role="tab" aria-selected="false">Revisit <span class="exp-tab-cnt" id="cnt-tab-revisit">0</span></button>
          <button type="button" class="exp-status-tab" data-status-tab="done" role="tab" aria-selected="false">Completed · Replay <span class="exp-tab-cnt" id="cnt-tab-done">0</span></button>
          <button type="button" class="exp-status-tab" data-status-tab="all" role="tab" aria-selected="false">All <span class="exp-tab-cnt" id="cnt-tab-all">0</span></button>
        </div>

        <div class="preset-chips-bar exp-composable-filters exp-clean-filters" role="group" aria-label="Course difficulty and priority filters">
          <div class="exp-filter-row">
            <button type="button" class="preset-chip exp-priority-chip" id="chip-exam-priority" aria-pressed="true" title="Put Exam Priority tasks first, then continue smoothly into core practice">${uiIco('star', { size: 12 })} Exam Priority</button>
            <span class="exp-filter-sep" aria-hidden="true"></span>
            <small class="muted exp-filter-lbl">Difficulty:</small>
            <button type="button" class="preset-chip" data-chip-diff="3" data-layout-tier="3" aria-pressed="false">${window.StudyLayout.label(3)}</button>
            <button type="button" class="preset-chip" data-chip-diff="2" data-layout-tier="2" aria-pressed="false">${window.StudyLayout.label(2)}</button>
            <button type="button" class="preset-chip" data-chip-diff="1" data-layout-tier="1" aria-pressed="false">${window.StudyLayout.label(1)}</button>
            <span class="exp-filter-sep" aria-hidden="true"></span>
            <button type="button" class="preset-chip" id="chip-group-chapter" aria-pressed="false" title="Group exercises under ${esc(unitCapitalized)} levels with progress bars">By ${esc(unitCapitalized)}</button>
            <button type="button" class="preset-chip exp-reset-chip" id="chip-reset-filters" hidden>Reset</button>
          </div>
        </div>

        <div class="explorer-primary-bar exp-search-row" style="margin-top:10px">
          <input type="search" id="flt-search" aria-label="Search concepts, formulas, or question IDs" placeholder="Search concepts, formulas, question IDs…" style="min-width:190px;flex:1.4">
          <select id="flt-topic" aria-label="Topic or chapter" style="min-width:170px;flex:1">${topicOptions}</select>
        </div>

        <div class="exp-next-up-bar" id="exp-next-up-bar">
          <div class="exp-next-up-info">
            <div class="exp-next-up-head">
              <strong id="exp-next-up-title">Up next</strong>
              <span id="flt-summary-lbl" class="muted" style="font-size:12.5px"></span>
            </div>
            <div class="exp-next-up-preview" id="exp-next-up-preview"></div>
          </div>
          <div class="exp-next-up-controls">
            <div class="exp-batch-seg" role="group" aria-label="Questions per run">
              <button type="button" class="exp-batch-btn active" data-batch-spec="count:5" aria-pressed="true">5</button>
              <button type="button" class="exp-batch-btn" data-batch-spec="count:10" aria-pressed="false">10</button>
              <button type="button" class="exp-batch-btn" data-batch-spec="all" aria-pressed="false">All</button>
            </div>
            <button type="button" class="primary-btn" id="btn-start-filtered">Play Next 5 →</button>
          </div>
        </div>

        <details class="explorer-advanced-filters">
          <summary>More filters &amp; options</summary>
          <div class="filter-grid" style="margin-top:12px">
            <label class="field-label">Source
              <select id="flt-origin" aria-label="Source provenance">
                <option value="all">All Sources (Official First)</option>
                <option value="official_only">Real BI Tasks Only (No AI)</option>
                <option value="past_exam">Past Exams Only</option>
                <option value="exercise_tutoring">BI Exercises &amp; Tutoring</option>
                <option value="tutoring">Tutoring Sessions Only</option>
                <option value="lecture_reading">Lectures &amp; Readings</option>
                ${hasBookItems ? '<option value="book">Book Exercises (BYOB)</option>' : ''}
                <option value="ai_only">AI Mocks &amp; Synthetics</option>
              </select>
            </label>
            <label class="field-label">Status
              <select id="flt-status" aria-label="Completion status">
                <option value="unfinished">To Do (Unfinished)</option>
                <option value="all">All Statuses</option>
                <option value="not_started">Not Started</option>
                <option value="in_progress">In Progress</option>
                <option value="revisit">Flagged Revisit</option>
                <option value="solo_retry">Revisit (Mistakes &amp; AI-Assisted)</option>
                <option value="due_fsrs">Due Review</option>
                <option value="done">Completed (Replay)</option>
              </select>
            </label>
            <label class="field-label">Source / Paper
              <select id="flt-coll">${collOptions}</select>
            </label>
            <label class="field-label">Format
              <select id="flt-kind">
                <option value="all">All Formats</option>
                <option value="no_mcq">No Multiple Choice (Deep Work)</option>
                <option value="wiseflow">Worksheets</option>
                <option value="calculation">Calculation / Problem</option>
                <option value="written">Written / Analytical Case</option>
                <option value="coding">Coding</option>
                <option value="mcq">Multiple Choice (MCQ) Only</option>
              </select>
            </label>
            <label class="field-label">Difficulty
              <select id="flt-diff">
                <option value="all">All difficulty levels</option>
                <option value="3" data-layout-tier="3">${window.StudyLayout.label(3)}</option>
                <option value="2plus" data-layout-tier-group>${window.StudyLayout.label(2)} and ${window.StudyLayout.label(3)}</option>
                <option value="2" data-layout-tier="2">${window.StudyLayout.label(2)}</option>
                <option value="1" data-layout-tier="1">${window.StudyLayout.label(1)}</option>
              </select>
            </label>
            <label class="field-label">Estimated Duration
              <select id="flt-horizon">
                <option value="all">Any Length</option>
                <option value="6plus">6m+ Sustained</option>
                <option value="10plus">10m+ Deep Problem</option>
                <option value="15plus">15m+ Heavy Case</option>
                <option value="under6">Quick (&lt;6m)</option>
              </select>
            </label>
            <label class="field-label">Sort Tasks By
              <select id="flt-sort">
                <option value="exam_relevance" ${defaultSort === 'exam_relevance' ? 'selected' : ''}>Exam Priority (Ordered by ${esc(unitCapitalized)})</option>
                <option value="chapter_order">${esc(unitCapitalized)} / Syllabus Order (1 → End)</option>
                <option value="deep_first" ${defaultSort === 'deep_first' ? 'selected' : ''}>Hard First</option>
                <option value="horizon_desc">Longest First</option>
                <option value="diff_desc">Difficulty: High → Low</option>
                <option value="smart_priority">Smart Priority (Revisit → Due → Todo)</option>
                <option value="horizon_asc">Quickest First</option>
                <option value="bank_order">Original Paper / Bank Order</option>
              </select>
            </label>
            <label class="field-label">Run Mode &amp; Size
              <select id="flt-budget">
                <option value="count:5" selected>Next 5 Exercises (Predictable)</option>
                <option value="count:10">Next 10 Exercises</option>
                <option value="count:12">Next 12 Exercises</option>
                <option value="budget:25">25 min Focus Block</option>
                <option value="budget:50">50 min Study Block</option>
                <option value="budget:75">75 min Deep Block</option>
                <option value="all">All Matching (Full Set)</option>
                <option value="exam_sim">Blind Exam Sit (Countdown + Submit)</option>
              </select>
            </label>
            <label class="field-label">Pace Benchmark
              <select id="flt-profile">
                <option value="learning">Learning Par</option>
                <option value="exam">Exam Mastery Par</option>
              </select>
            </label>
          </div>
          <div class="row-between" style="margin:10px 0 0;flex-wrap:wrap;gap:8px">
            <label style="font-size:13px;display:inline-flex;align-items:center;gap:6px">
              <input type="checkbox" id="flt-shuffle"> Shuffle question order
            </label>
            <div class="row-actions" style="flex-wrap:wrap;gap:6px">
              <button type="button" class="ghost-btn" id="chip-share-filters">Copy Filter Link</button>
              <button type="button" class="ghost-btn" id="btn-share-filtered">Share Playlist</button>
              <button type="button" class="ghost-btn" id="btn-bulk-uncomplete">Mark Matching Uncomplete</button>
              <button type="button" class="ghost-btn" id="btn-bulk-revisit">Mark Matching Revisit</button>
            </div>
          </div>
        </details>
      </div>

      <div class="panel">
        <div class="row-between" style="margin-top:0">
          <div>
            <h3>Exercises</h3>
            <small class="muted">Click any exercise row to open it immediately, or click a column header to sort.</small>
          </div>
        </div>
        <div class="task-table-wrap">
          <table class="task-table exp-task-table">
            <thead>
              <tr>
                <th class="exp-col-q" aria-sort="none"><button type="button" class="th-sort-btn" data-sort-col="question">Question <span class="th-sort-ind" aria-hidden="true">⇅</span></button></th>
                <th class="exp-col-topic" aria-sort="none"><button type="button" class="th-sort-btn" data-sort-col="topic">${esc(unitCapitalized)} <span class="th-sort-ind" aria-hidden="true">⇅</span></button></th>
                <th class="exp-col-diff" aria-sort="none"><button type="button" class="th-sort-btn" data-sort-col="difficulty">Level <span class="th-sort-ind" aria-hidden="true">⇅</span></button></th>
                <th class="exp-col-fmt" aria-sort="none"><button type="button" class="th-sort-btn" data-sort-col="format">Type <span class="th-sort-ind" aria-hidden="true">⇅</span></button></th>
                <th class="exp-col-par" aria-sort="none"><button type="button" class="th-sort-btn" data-sort-col="horizon" title="AI Par time (Learn / Exam)">Par <span class="th-sort-ind" aria-hidden="true">⇅</span></button></th>
                <th class="exp-col-best" aria-sort="none"><button type="button" class="th-sort-btn" data-sort-col="best">Best <span class="th-sort-ind" aria-hidden="true">⇅</span></button></th>
                <th class="exp-col-status" aria-sort="none"><button type="button" class="th-sort-btn" data-sort-col="status">Status <span class="th-sort-ind" aria-hidden="true">⇅</span></button></th>
                <th class="exp-col-act" aria-label="Open"></th>
              </tr>
            </thead>
            <tbody id="exp-table-body"></tbody>
          </table>
        </div>
      </div>
    `;

    // Composable filter + 3-state column header sort state
    let realTasksOnly = false;
    let colSort = { col: null, dir: null };
    let groupByChapter = false;

    const trimLabelWords = (str, maxLen = 24) => {
      const s = String(str || '').replace(/\s+/g, ' ').trim();
      if (s.length <= maxLen) return s;
      const cut = s.slice(0, maxLen - 1);
      const lastSpace = cut.lastIndexOf(' ');
      const base = (lastSpace >= Math.floor(maxLen * 0.55) ? cut.slice(0, lastSpace) : cut)
        .replace(/[,;&–—:/\-\s]+$/, '');
      return `${base || cut.trimEnd()}…`;
    };

    const topicMetaById = new Map();
    (bank.topics || []).forEach((t, idx) => {
      const idStr = String(t.id);
      const fullTitle = String(t.title || `Topic ${idStr}`).trim();
      let shortLabel = `T${idStr}`;
      let conceptOnly = fullTitle;
      const chMatch = fullTitle.match(/^(?:Chapter|Ch\.?)\s*(\d+)\s*[·:—-]\s*(.+)$/i);
      const lesMatch = fullTitle.match(/^Lesson\s*(\d+)\s*[:·—-]\s*(.+)$/i);
      if (chMatch) {
        conceptOnly = chMatch[2].trim();
        const paren = conceptOnly.match(/\(([^)]{3,26})\)/);
        const core = paren ? paren[1].trim() : conceptOnly.replace(/^Measuring\s*&\s*Reporting\s+/i, '').trim();
        shortLabel = `Ch ${chMatch[1]} · ${trimLabelWords(core, 24)}`;
      } else if (lesMatch) {
        conceptOnly = lesMatch[2].trim();
        shortLabel = `L${lesMatch[1]} · ${trimLabelWords(conceptOnly, 24)}`;
      } else if (/^DEB$/i.test(idStr)) {
        conceptOnly = fullTitle;
        shortLabel = 'DEB · Bookkeeping';
      } else {
        const clean = fullTitle.replace(/^\d+\.\s*/, '').trim();
        conceptOnly = clean;
        shortLabel = `T${idStr} · ${trimLabelWords(clean, 24)}`;
      }
      topicMetaById.set(idStr, { id: idStr, fullTitle, shortLabel, conceptOnly, order: idx });
    });

    const NOISE_TAG_RE = /^(?:mcq|calculation|written|coding|exam|tutoring|exercise|synthetic|short|case|vignette|reading|lecture|home|diagnostics|debugging|official|sample-exam|topic-\d+|lesson-\d+|tut-[\w-]+|exam-[\w-]+|paper-[\w-]+|multchoice-[\w-]+|mc-[\w-]+|wiseflow-mock-[\w-]+|nov19-mock-[\w-]+|mock-exam-[\w-]+|foundation-\d+|book-ch\d+|pandas-viz-[\w-]+|e\d{2}[fs]|t\d+[a-z]?|l\d+|deb)$/i;
    const formatConceptTag = (tag) => {
      const clean = String(tag || '').trim().replace(/[-_]+/g, ' ');
      if (!clean) return '';
      if (/^(npv|irr|cvp|abc|mrs|mrt|cpi|gdp|ws|ps|sfp|roi|arr|ebit|wacc|capm|ols|api|sql|csv)$/i.test(clean)) {
        return clean.toUpperCase();
      }
      return clean.charAt(0).toUpperCase() + clean.slice(1);
    };

    const extractPromptSnippet = (q) => {
      const raw = String(q.promptMarkdown || '').trim();
      if (!raw) return '';
      const firstLine = raw
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .split('\n')
        .map((l) => l.replace(/^#+\s*/, '').replace(/^[-*•]\s*/, '').trim())
        .find((l) => l.length >= 16 && !/^(?:question\s*\d+|part\s*\d+|problem\s*\d+|task\s*\d+|statement\s*\d+)\s*[:.]?$/i.test(l));
      if (!firstLine) return '';
      const cleaned = firstLine
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\$\$?([^$]+)\$\$?/g, '$1')
        .replace(/\\[,;!]/g, ' ')
        .replace(/\\[a-zA-Z]+/g, '')
        .replace(/[{}]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned.length < 14) return '';
      return trimLabelWords(cleaned, 92);
    };

    const conceptSubtitleFor = (q, topicMeta) => {
      const norm = (s) => String(s || '')
        .replace(/^\d+(?:\.\d+)?\.?\s*/, '')
        .replace(/^(?:lesson|topic|chapter|ch\.?)\s+\d+\s*[:·—-]\s*/i, '')
        .toLowerCase()
        .replace(/&/g, ' ')
        .replace(/\band\b/g, ' ')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
      const rawHeading = String(q.obsidianLink?.heading || '').trim();
      const cleanedHeading = rawHeading
        .replace(/\$([^$]+)\$/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/^\d+\.\s*(?:Lesson|Topic)\s+\d+\s*[:·—-]\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      const strippedHeading = cleanedHeading.replace(/^\d+(?:\.\d+)?\.?\s*/, '').trim();
      const isGenericHeading = !strippedHeading || /^worked example from the tutoring material$/i.test(strippedHeading);
      const headingMatchesTopic = Boolean(
        !isGenericHeading
        && topicMeta?.conceptOnly
        && norm(cleanedHeading) === norm(topicMeta.conceptOnly)
      );

      // Prefer specific concept tags when the heading merely repeats the chapter/topic pill
      const conceptTags = (Array.isArray(q.tags) ? q.tags : [])
        .filter((t) => t && !NOISE_TAG_RE.test(String(t)) && String(t) !== String(q.collectionId || ''))
        .map(formatConceptTag)
        .filter(Boolean);

      const normTitle = norm(q.title || '');
      if (headingMatchesTopic || isGenericHeading) {
        const distinctTags = conceptTags.filter((t) => {
          const nt = norm(t);
          return nt.length >= 2 && !normTitle.includes(nt);
        });
        if (distinctTags.length) {
          return distinctTags.slice(0, 3).join(' · ');
        }
        const isCrypticTitle = /^(?:Sample Exam|Lesson\s*\d+|Wiseflow Mock|Autumn\s*20\d\d|Spring\s*20\d\d|Lecture\s*\d|Tutoring\s*\d|Midterm|Exam\s*20\d\d|[A-Z]\d+(?:\.\d+)?\b)/i.test(String(q.title || '').trim())
          && String(q.title || '').trim().length <= 44;
        if (isCrypticTitle) {
          const snip = extractPromptSnippet(q);
          if (snip && !normTitle.includes(norm(snip).slice(0, 20))) return snip;
        }
      }

      const candidate = isGenericHeading ? (topicMeta?.conceptOnly || '') : cleanedHeading;
      if (!candidate) return '';
      const normCand = norm(candidate);
      if (normCand.length >= 6 && normTitle.includes(normCand)) return '';
      // Avoid repeating exact topic pill text when we have no richer subtitle
      if (headingMatchesTopic && topicMeta?.shortLabel) return '';
      return candidate;
    };

    const COL_FIRST_DIR = {
      question: 'asc',
      topic: 'asc',
      difficulty: 'desc',
      format: 'asc',
      horizon: 'desc',
      best: 'asc',
      status: 'asc',
    };

    const needsSoloRetry = (rec) => {
      if (!rec) return false;
      const st = rec.status || 'not_started';
      const g = Number(rec.lastUserGrade || 0);
      return st === 'revisit' || Boolean(rec.aiAssisted) || (g > 0 && g <= 2);
    };

    const getClearCount = (rec) => {
      if (!rec) return 0;
      const c = Number(rec.clearCount || 0);
      return rec.status === 'done' ? Math.max(1, c) : c;
    };

    const masteryStarsHtml = (rec) => {
      const c = getClearCount(rec);
      const starSvg = uiIco('star', { size: 11 });
      if (c >= 3) return `${starSvg}${starSvg}${starSvg} ${c}×`;
      if (c === 2) return `${starSvg}${starSvg} 2×`;
      if (c === 1) return starSvg || '1×';
      return '';
    };

    const syncFilterChipUi = () => {
      const oVal = document.getElementById('flt-origin')?.value || 'all';
      const tVal = document.getElementById('flt-topic')?.value || 'all';
      const cVal = document.getElementById('flt-coll')?.value || 'all';
      const dVal = document.getElementById('flt-diff')?.value || 'all';
      const hVal = document.getElementById('flt-horizon')?.value || 'all';
      const kVal = document.getElementById('flt-kind')?.value || 'all';
      const sVal = document.getElementById('flt-status')?.value || 'unfinished';
      const bVal = document.getElementById('flt-budget')?.value || 'count:5';
      const sortVal = document.getElementById('flt-sort')?.value || defaultSort;
      const qTerm = (document.getElementById('flt-search')?.value || '').trim();

      const availQs = (bank.questions || []).filter((q) => q.available !== false);
      let todoCnt = 0;
      let revCnt = 0;
      let doneCnt = 0;
      for (const q of availQs) {
        const rec = getProgressRecord(q.id);
        const st = rec?.status || 'not_started';
        if (st === 'done') doneCnt += 1;
        else todoCnt += 1;
        if (needsSoloRetry(rec)) revCnt += 1;
      }
      const setCnt = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = String(n); };
      setCnt('cnt-tab-todo', todoCnt);
      setCnt('cnt-tab-revisit', revCnt);
      setCnt('cnt-tab-done', doneCnt);
      setCnt('cnt-tab-all', availQs.length);

      root.querySelectorAll('[data-status-tab]').forEach((tab) => {
        const tabVal = tab.dataset.statusTab;
        const on = sVal === tabVal || (tabVal === 'solo_retry' && sVal === 'revisit');
        tab.classList.toggle('active', on);
        tab.setAttribute('aria-selected', String(on));
      });

      root.querySelectorAll('[data-batch-spec]').forEach((btn) => {
        const on = bVal === btn.dataset.batchSpec;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', String(on));
      });

      const prioChip = document.getElementById('chip-exam-priority');
      if (prioChip) {
        const isPrio = sortVal === 'exam_relevance' && !colSort.col;
        prioChip.classList.toggle('active', isPrio);
        prioChip.setAttribute('aria-pressed', String(isPrio));
      }
      const grpChip = document.getElementById('chip-group-chapter');
      if (grpChip) {
        grpChip.classList.toggle('active', groupByChapter);
        grpChip.setAttribute('aria-pressed', String(groupByChapter));
      }
      root.querySelectorAll('[data-chip-diff]').forEach((chip) => {
        const on = dVal === chip.dataset.chipDiff;
        chip.classList.toggle('active', on);
        chip.setAttribute('aria-pressed', String(on));
      });
      const resetChip = document.getElementById('chip-reset-filters');
      if (resetChip) {
        const hasCustom = Boolean(
          realTasksOnly || groupByChapter || colSort.col || qTerm
          || oVal !== 'all' || tVal !== 'all' || cVal !== 'all'
          || dVal !== 'all' || hVal !== 'all' || kVal !== 'all'
          || sortVal !== defaultSort
        );
        resetChip.hidden = !hasCustom;
      }
      root.querySelectorAll('.th-sort-btn').forEach((btn) => {
        const isCol = colSort.col === btn.dataset.sortCol && Boolean(colSort.dir);
        btn.classList.toggle('active', isCol);
        const ind = btn.querySelector('.th-sort-ind');
        if (ind) ind.textContent = !isCol ? '⇅' : colSort.dir === 'asc' ? '↑' : '↓';
        btn.closest('th')?.setAttribute('aria-sort', !isCol ? 'none' : colSort.dir === 'asc' ? 'ascending' : 'descending');
      });
    };

    const applyPreset = (rawPreset) => {
      const presetName = rawPreset === 'pre15_deep' ? 'high_dlpfc' : rawPreset === 'post15_mcq' ? 'low_dlpfc' : rawPreset;
      const oEl = document.getElementById('flt-origin');
      const kEl = document.getElementById('flt-kind');
      const dEl = document.getElementById('flt-diff');
      const hEl = document.getElementById('flt-horizon');
      const sEl = document.getElementById('flt-status');
      const sortEl = document.getElementById('flt-sort');
      const bEl = document.getElementById('flt-budget');

      if (presetName === 'official_only') {
        realTasksOnly = true;
        oEl.value = 'official_only';
      } else if (presetName === 'past_exams') {
        oEl.value = 'past_exam';
        sEl.value = 'all';
      } else if (presetName === 'course_work') {
        oEl.value = 'exercise_tutoring';
      } else if (presetName === 'book_only') {
        oEl.value = 'book';
      } else if (presetName === 'ai_only') {
        realTasksOnly = false;
        oEl.value = 'ai_only';
      } else if (presetName === 'high_dlpfc' || presetName === 'hard_only') {
        dEl.value = '3';
        sortEl.value = 'deep_first';
        bEl.value = 'budget:50';
      } else if (presetName === 'med_dlpfc') {
        dEl.value = '2';
        sortEl.value = 'smart_priority';
        bEl.value = 'budget:50';
      } else if (presetName === 'low_dlpfc') {
        dEl.value = '1';
        sortEl.value = 'horizon_asc';
        bEl.value = 'budget:50';
      } else if (presetName === 'long_horizon') {
        kEl.value = 'no_mcq';
        hEl.value = '10plus';
        sortEl.value = 'horizon_desc';
        bEl.value = 'budget:75';
      } else if (presetName === 'wiseflow_only') {
        kEl.value = 'wiseflow';
        sortEl.value = 'horizon_desc';
      } else if (presetName === 'solo_retry') {
        sEl.value = 'solo_retry';
        sortEl.value = 'smart_priority';
      } else {
        realTasksOnly = false;
        groupByChapter = false;
        colSort = { col: null, dir: null };
        oEl.value = 'all';
        document.getElementById('flt-topic').value = 'all';
        document.getElementById('flt-coll').value = 'all';
        kEl.value = 'all';
        dEl.value = 'all';
        hEl.value = 'all';
        sEl.value = 'unfinished';
        sortEl.value = defaultSort;
        document.getElementById('flt-search').value = '';
      }
      syncFilterChipUi();
    };

    const getMatching = () => {
      const oVal = document.getElementById('flt-origin')?.value || 'all';
      const tVal = document.getElementById('flt-topic').value;
      const cVal = document.getElementById('flt-coll').value;
      const kVal = document.getElementById('flt-kind').value;
      const dVal = document.getElementById('flt-diff').value;
      const hVal = document.getElementById('flt-horizon').value;
      const sVal = document.getElementById('flt-status').value;
      const sortVal = document.getElementById('flt-sort').value;
      const prof = document.getElementById('flt-profile').value;
      const qTerm = document.getElementById('flt-search').value.trim().toLowerCase();
      const nowIso = new Date().toISOString();

      const qLearnMin = (q) => calibratedParSec(q, 'learning') / 60;
      const qActiveMin = (q) => calibratedParSec(q, prof) / 60;

      const parallelCopyColls = new Set(
        (bank.collections || []).filter((col) => col && col.duplicateOf).map((col) => String(col.id))
      );

      let filtered = (bank.questions || []).filter((q) => {
        if (q.available === false) return false;
        // Skip Norwegian-to-English parallel-copy collections unless the user explicitly filtered to that collection
        if (cVal === 'all' && parallelCopyColls.has(String(q.collectionId))) return false;
        const prov = window.StudyProvenance?.describe?.(q, bank);
        if (realTasksOnly && prov?.synthetic) return false;
        if (oVal === 'official_only') {
          if (prov?.synthetic) return false;
        } else if (oVal === 'past_exam') {
          if (prov?.category !== 'past_exam') return false;
        } else if (oVal === 'exercise_tutoring') {
          if (!['exercise', 'tutoring'].includes(prov?.category)) return false;
        } else if (oVal === 'tutoring') {
          if (prov?.category !== 'tutoring') return false;
        } else if (oVal === 'lecture_reading') {
          if (!['lecture', 'reading'].includes(prov?.category)) return false;
        } else if (oVal === 'book') {
          if (prov?.category !== 'book') return false;
        } else if (oVal === 'ai_only') {
          if (!prov?.synthetic) return false;
        }
        if (tVal !== 'all' && String(q.topicId) !== tVal) return false;
        if (cVal !== 'all' && String(q.collectionId) !== cVal) return false;
        if (kVal === 'no_mcq') {
          if (q.kind === 'mcq') return false;
        } else if (kVal === 'wiseflow') {
          if (!(Array.isArray(q.wiseflowFields) && q.wiseflowFields.length)) return false;
        } else if (kVal !== 'all' && q.kind !== kVal) {
          return false;
        }

        const rec = getProgressRecord(q.id);
        const dlpfc = effectiveDlpfc(q, rec).tier;
        if (dVal === '2plus' && dlpfc < 2) return false;
        if (dVal === '3' && dlpfc < 3) return false;
        if (dVal === '2' && dlpfc !== 2) return false;
        if (dVal === '1' && dlpfc !== 1) return false;

        const lMin = qLearnMin(q);
        if (hVal === '6plus' && lMin < 6) return false;
        if (hVal === '10plus' && lMin < 10) return false;
        if (hVal === '15plus' && lMin < 15) return false;
        if (hVal === 'under6' && lMin >= 6) return false;

        const st = rec?.status || 'not_started';
        if (sVal === 'unfinished') {
          if (st === 'done') return false;
        } else if (sVal === 'solo_retry') {
          if (!needsSoloRetry(rec)) return false;
        } else if (sVal === 'due_fsrs') {
          if (!(rec?.fsrs?.due && rec.fsrs.due <= nowIso)) return false;
        } else if (sVal !== 'all' && st !== sVal) {
          return false;
        }
        if (qTerm) {
          if (q.__hay === undefined) {
            const tMeta = topicMetaById.get(String(q.topicId));
            q.__hay = `${q.localId || ''} ${q.title || ''} ${q.obsidianLink?.heading || ''} ${tMeta?.fullTitle || ''} ${q.promptMarkdown || ''} ${q.contextMarkdown || ''} ${q.searchText || ''} ${(q.tags || []).join(' ')}`.toLowerCase();
          }
          if (!q.__hay.includes(qTerm)) return false;
        }
        return true;
      });

      // Deduplicate near-identical prompts inside mixed Practice queues (cVal === 'all') so back-to-back twin questions never appear
      if (cVal === 'all' && filtered.length > 1) {
        const seenTopicTokens = new Map();
        const deduped = [];
        const extractTokens = (txt) => {
          const toks = String(txt || '').toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').split(/\s+/).filter((w) => w.length >= 4);
          return new Set(toks);
        };
        for (const q of filtered) {
          const tKey = String(q.topicId || '0');
          const toks = extractTokens(q.promptMarkdown || q.title || '');
          if (toks.size < 6) {
            deduped.push(q);
            continue;
          }
          const prevList = seenTopicTokens.get(tKey) || [];
          let isDup = false;
          for (const prevSet of prevList) {
            let inter = 0;
            for (const w of toks) if (prevSet.has(w)) inter++;
            const jac = inter / Math.max(1, toks.size + prevSet.size - inter);
            if (jac >= 0.72) { isDup = true; break; }
          }
          if (!isDup) {
            prevList.push(toks);
            seenTopicTokens.set(tKey, prevList);
            deduped.push(q);
          }
        }
        filtered = deduped;
      }

      const smartBucket = (q) => {
        const r = getProgressRecord(q.id) || {};
        const st = r.status || 'not_started';
        const isDue = r.fsrs?.due && r.fsrs.due <= nowIso;
        if (st === 'revisit') return 0;
        if (st === 'in_progress') return 1;
        if (isDue) return 2;
        if (st === 'not_started') return 3;
        return 4;
      };

      const provOrder = (q) => window.StudyProvenance?.describe?.(q, bank)?.priorityRank ?? 3;
      const topicNum = (q) => {
        const m = String(q.topicId ?? '').match(/\d+/);
        return m ? Number(m[0]) : 999;
      };
      const formatKey = (q) => (Array.isArray(q.wiseflowFields) && q.wiseflowFields.length ? 'worksheet' : String(q.kind || ''));
      const statusRank = (q) => {
        const st = getProgressRecord(q.id)?.status || 'not_started';
        return st === 'revisit' ? 0 : st === 'in_progress' ? 1 : st === 'not_started' ? 2 : 3;
      };

      if (colSort.col && colSort.dir) {
        const mult = colSort.dir === 'asc' ? 1 : -1;
        filtered.sort((a, b) => {
          let cmp = 0;
          if (colSort.col === 'question') {
            cmp = String(a.title || a.id || '').localeCompare(String(b.title || b.id || ''), undefined, { numeric: true, sensitivity: 'base' });
          } else if (colSort.col === 'topic') {
            cmp = topicNum(a) - topicNum(b) || String(a.topicId || '').localeCompare(String(b.topicId || ''), undefined, { numeric: true });
          } else if (colSort.col === 'difficulty') {
            cmp = effectiveDlpfc(a, getProgressRecord(a.id)).tier - effectiveDlpfc(b, getProgressRecord(b.id)).tier;
          } else if (colSort.col === 'format') {
            cmp = formatKey(a).localeCompare(formatKey(b));
          } else if (colSort.col === 'horizon') {
            cmp = qActiveMin(a) - qActiveMin(b);
          } else if (colSort.col === 'best') {
            const pa = getProgressRecord(a.id)?.pbEffectiveSec;
            const pb = getProgressRecord(b.id)?.pbEffectiveSec;
            if (pa == null && pb == null) cmp = 0;
            else if (pa == null) return 1; // unattempted always stays at bottom
            else if (pb == null) return -1;
            else cmp = Number(pa) - Number(pb);
          } else if (colSort.col === 'status') {
            cmp = statusRank(a) - statusRank(b);
          }
          if (cmp !== 0) return cmp * mult;
          return provOrder(a) - provOrder(b) || String(a.title || '').localeCompare(String(b.title || ''), undefined, { numeric: true });
        });
      } else if (sortVal === 'chapter_order') {
        filtered.sort((a, b) => {
          const oa = topicMetaById.get(String(a.topicId))?.order ?? topicNum(a);
          const ob = topicMetaById.get(String(b.topicId))?.order ?? topicNum(b);
          if (oa !== ob) return oa - ob;
          const pa = provOrder(a);
          const pb = provOrder(b);
          if (pa !== pb) return pa - pb;
          return String(a.localId || a.title || '').localeCompare(String(b.localId || b.title || ''), undefined, { numeric: true, sensitivity: 'base' });
        });
      } else if (sortVal === 'exam_relevance') {
        // Deterministic progression: Unfinished -> Priority Band (Exam Priority -> Core -> Extra) -> Chapter/Topic order -> Natural ID
        filtered.sort((a, b) => {
          const doneA = (getProgressRecord(a.id)?.status || 'not_started') === 'done' ? 1 : 0;
          const doneB = (getProgressRecord(b.id)?.status || 'not_started') === 'done' ? 1 : 0;
          if (doneA !== doneB) return doneA - doneB;

          const ba = examRelevanceBand(a, bank);
          const bb = examRelevanceBand(b, bank);
          if (ba !== bb) return ba - bb;

          // Keep revisited/missed tasks at the top of their band
          const revA = (getProgressRecord(a.id)?.status || '') === 'revisit' ? 0 : 1;
          const revB = (getProgressRecord(b.id)?.status || '') === 'revisit' ? 0 : 1;
          if (revA !== revB) return revA - revB;

          // Predictable chapter/topic order instead of random cross-topic jumping
          const oa = topicMetaById.get(String(a.topicId))?.order ?? topicNum(a);
          const ob = topicMetaById.get(String(b.topicId))?.order ?? topicNum(b);
          if (oa !== ob) return oa - ob;

          const sa = examRelevanceScore(a, bank);
          const sb = examRelevanceScore(b, bank);
          if (sa !== sb) return sb - sa;

          return String(a.localId || a.title || '').localeCompare(String(b.localId || b.title || ''), undefined, { numeric: true, sensitivity: 'base' });
        });
      } else if (sortVal === 'deep_first') {
        filtered.sort((a, b) => {
          const da = effectiveDlpfc(a).tier;
          const db = effectiveDlpfc(b).tier;
          if (da !== db) return db - da;
          const ba = smartBucket(a);
          const bb = smartBucket(b);
          if (ba !== bb) return ba - bb;
          const pa = provOrder(a) >= 4 ? 1 : 0;
          const pb = provOrder(b) >= 4 ? 1 : 0;
          if (pa !== pb) return pa - pb;
          return qActiveMin(b) - qActiveMin(a);
        });
        if (tVal === 'all') {
          filtered = interleaveByTopic(filtered, (q) => `${effectiveDlpfc(q).tier}:${smartBucket(q)}:${provOrder(q) >= 4 ? 1 : 0}`);
        }
      } else if (sortVal === 'horizon_desc') {
        filtered.sort((a, b) => qActiveMin(b) - qActiveMin(a) || effectiveDlpfc(b).tier - effectiveDlpfc(a).tier);
      } else if (sortVal === 'diff_desc') {
        filtered.sort((a, b) => effectiveDlpfc(b).tier - effectiveDlpfc(a).tier || qActiveMin(b) - qActiveMin(a));
      } else if (sortVal === 'smart_priority') {
        filtered.sort((a, b) => smartBucket(a) - smartBucket(b) || (provOrder(a) >= 4 ? 1 : 0) - (provOrder(b) >= 4 ? 1 : 0) || effectiveDlpfc(b).tier - effectiveDlpfc(a).tier);
        if (tVal === 'all') {
          filtered = interleaveByTopic(filtered, (q) => `${smartBucket(q)}:${provOrder(q) >= 4 ? 1 : 0}:${effectiveDlpfc(q).tier}`);
        }
      } else if (sortVal === 'horizon_asc') {
        filtered.sort((a, b) => qActiveMin(a) - qActiveMin(b));
      }

      return filtered;
    };

    const buildRunIds = (matches) => {
      const prof = document.getElementById('flt-profile').value;
      const spec = document.getElementById('flt-budget').value;
      let list = [...matches];
      if (document.getElementById('flt-shuffle').checked && spec !== 'exam_sim') {
        list = shuffleArray(list);
      }
      if (spec.startsWith('count:')) {
        list = list.slice(0, Number(spec.split(':')[1]));
      } else if (spec.startsWith('budget:')) {
        const bMin = Number(spec.split(':')[1]);
        const picked = [];
        let acc = 0;
        for (const q of list) {
          const m = calibratedParSec(q, prof) / 60;
          if (picked.length && acc + m > bMin * 1.28) {
            if (picked.length >= (acc >= bMin * 0.65 ? 1 : 2)) break;
            continue;
          }
          picked.push(q);
          acc += m;
          if (acc >= bMin * 0.92) break;
        }
        if (!picked.length && list.length) picked.push(list[0]);
        list = picked;
      }
      const estMin = list.reduce((s, q) => s + calibratedParSec(q, prof) / 60, 0);
      const isExamSim = spec === 'exam_sim';
      return {
        list,
        estMin,
        mode: isExamSim ? 'exam' : 'practice',
        examStyle: isExamSim ? 'blind' : 'guided',
        prof: isExamSim ? 'exam' : prof,
      };
    };

    const COURSE_SEO_SLUGS = {
      'acct-2527': 'exc3430-accounting',
      'econ-2522': 'exc3420-economics',
      'math-2588': 'eba1181-mathematics',
      'ob-2537': 'exc3460-leadership',
      'prog-3021': 'eba3400-programming',
    };
    const buildShareableCoursePath = ({ includeDefaultSort = false } = {}) => {
      const sp = new URLSearchParams();
      sp.set('course', COURSE_SEO_SLUGS[courseId] || courseId);
      const oVal = document.getElementById('flt-origin')?.value || 'all';
      const effectiveOrigin = realTasksOnly && oVal === 'all' ? 'official_only' : oVal;
      if (effectiveOrigin !== 'all') sp.set('origin', effectiveOrigin);
      const tVal = document.getElementById('flt-topic')?.value || 'all';
      if (tVal !== 'all') sp.set('topic', tVal);
      const cVal = document.getElementById('flt-coll')?.value || 'all';
      if (cVal !== 'all') sp.set('coll', cVal);
      const kVal = document.getElementById('flt-kind')?.value || 'all';
      if (kVal !== 'all') sp.set('kind', kVal);
      const dVal = document.getElementById('flt-diff')?.value || 'all';
      if (dVal !== 'all') sp.set('diff', dVal);
      const hVal = document.getElementById('flt-horizon')?.value || 'all';
      if (hVal !== 'all') sp.set('horizon', hVal);
      const sVal = document.getElementById('flt-status')?.value || 'unfinished';
      if (sVal !== 'unfinished') sp.set('status', sVal);
      const sortVal = document.getElementById('flt-sort')?.value || defaultSort;
      if (includeDefaultSort || sortVal !== defaultSort) sp.set('sort', sortVal);
      if (groupByChapter) sp.set('group', '1');
      const bVal = document.getElementById('flt-budget')?.value || 'count:5';
      if (bVal !== 'count:5') sp.set('budget', bVal);
      const pVal = document.getElementById('flt-profile')?.value || 'learning';
      if (pVal !== 'learning') sp.set('profile', pVal);
      const qTerm = (document.getElementById('flt-search')?.value || '').trim();
      if (qTerm) sp.set('q', qTerm);
      return `${window.location.pathname}?${sp.toString()}`;
    };

    const syncCourseFilterUrl = () => {
      if (currentView !== 'course' || selectedCourseId !== courseId) return;
      try {
        window.history.replaceState({}, '', buildShareableCoursePath({ includeDefaultSort: false }));
      } catch {}
    };

    const captureCourseReturnState = () => ({
      view: 'course',
      courseId,
      courseLabel: cMeta.shortTitle || cMeta.title || cMeta.code || 'Courses',
      scrollY: Math.max(0, Math.round(window.scrollY || 0)),
      filters: {
        origin: document.getElementById('flt-origin')?.value || 'all',
        real: realTasksOnly,
        topic: document.getElementById('flt-topic')?.value || 'all',
        coll: document.getElementById('flt-coll')?.value || 'all',
        kind: document.getElementById('flt-kind')?.value || 'all',
        diff: document.getElementById('flt-diff')?.value || 'all',
        horizon: document.getElementById('flt-horizon')?.value || 'all',
        status: document.getElementById('flt-status')?.value || 'unfinished',
        sort: document.getElementById('flt-sort')?.value || defaultSort,
        group: groupByChapter,
        budget: document.getElementById('flt-budget')?.value || 'count:5',
        profile: document.getElementById('flt-profile')?.value || 'learning',
        q: (document.getElementById('flt-search')?.value || '').trim(),
      },
    });

    const launchSoloExercise = (qid, opts = {}) => {
      if (!qid) return;
      const prof = document.getElementById('flt-profile')?.value || 'learning';
      const rec = getProgressRecord(qid);
      const isReplay = opts.replayMastered !== undefined ? Boolean(opts.replayMastered) : (rec?.status === 'done');
      window.StudyRunner.startRun({
        courseMeta: cMeta,
        bank,
        questionIds: [qid],
        mode: 'practice',
        profile: prof,
        replayMastered: isReplay,
        returnTo: captureCourseReturnState(),
      });
    };

    const launchDeterministicBatch = (qs, { label = '', replayMastered = false } = {}) => {
      if (!qs || !qs.length) return;
      const prof = document.getElementById('flt-profile')?.value || 'learning';
      const estMin = qs.reduce((s, q) => s + calibratedParSec(q, prof) / 60, 0);
      window.StudyRunner.startRun({
        courseMeta: cMeta,
        bank,
        questionIds: qs.map((q) => q.id),
        mode: 'practice',
        examTitle: label || '',
        durationMinutes: Math.max(10, Math.round(estMin)),
        profile: prof,
        replayMastered: Boolean(replayMastered),
        returnTo: captureCourseReturnState(),
      });
    };

    const refreshTable = (opts) => {
      const syncUrl = !(opts && opts.syncUrl === false);
      const matches = getMatching();
      const { list, estMin } = buildRunIds(matches);
      const sVal = document.getElementById('flt-status')?.value || 'unfinished';
      const tVal = document.getElementById('flt-topic')?.value || 'all';
      const sortVal = document.getElementById('flt-sort')?.value || defaultSort;
      const isReplayTab = sVal === 'done' || (list.length > 0 && list.every((q) => getProgressRecord(q.id)?.status === 'done'));

      // Overall Exam Priority / Topic progress context for the predictable Up Next bar
      const allAvail = (bank.questions || []).filter((q) => q.available !== false);
      const prioAll = allAvail.filter((q) => examRelevanceBand(q, bank) === 0);
      const prioDone = prioAll.filter((q) => getProgressRecord(q.id)?.status === 'done').length;
      const topicMetaSel = tVal !== 'all' ? topicMetaById.get(String(tVal)) : null;

      const nextTitleEl = document.getElementById('exp-next-up-title');
      if (nextTitleEl) {
        if (sVal === 'done') {
          nextTitleEl.textContent = `Replay Completed · Mastery mode (keeps Done)`;
        } else if (sVal === 'solo_retry' || sVal === 'revisit') {
          nextTitleEl.textContent = `Revisit queue · ${matches.length} to retry closed-book`;
        } else if (topicMetaSel) {
          const tAll = allAvail.filter((q) => String(q.topicId) === String(tVal));
          const tDone = tAll.filter((q) => getProgressRecord(q.id)?.status === 'done').length;
          nextTitleEl.textContent = `${topicMetaSel.shortLabel} · ${tDone}/${tAll.length} done`;
        } else if (sortVal === 'exam_relevance' && prioAll.length) {
          nextTitleEl.innerHTML = prioDone >= prioAll.length
            ? `${uiIco('star', { size: 13 })} Exam Priority cleared (${prioDone}/${prioAll.length}) · Next best practice`
            : `${uiIco('star', { size: 13 })} Exam Priority · ${prioDone}/${prioAll.length} done`;
        } else {
          const totalDone = allAvail.filter((q) => getProgressRecord(q.id)?.status === 'done').length;
          nextTitleEl.textContent = `Course progress · ${totalDone}/${allAvail.length} done`;
        }
      }

      const summaryEl = document.getElementById('flt-summary-lbl');
      if (summaryEl) {
        summaryEl.textContent = matches.length
          ? `${list.length} queued of ${matches.length} · ~${Math.max(1, Math.round(estMin))}m`
          : '0 matching exercises';
      }

      const previewEl = document.getElementById('exp-next-up-preview');
      if (previewEl) {
        if (list.length) {
          const shownPrev = list.slice(0, 4).map((q, i) => {
            const shortName = trimLabelWords(q.localId || q.title || `Q${i + 1}`, 22);
            return `<button type="button" class="exp-next-chip" data-solo-qid="${esc(q.id)}" title="${esc(q.title)}"><span class="exp-next-num">${i + 1}</span>${esc(shortName)}</button>`;
          }).join('');
          const moreCnt = list.length > 4 ? `<span class="exp-next-more">+${list.length - 4} more</span>` : '';
          previewEl.innerHTML = `${shownPrev}${moreCnt}`;
          previewEl.querySelectorAll('[data-solo-qid]').forEach((b) => {
            b.addEventListener('click', () => launchSoloExercise(b.dataset.soloQid));
          });
        } else {
          previewEl.innerHTML = `<span class="muted" style="font-size:12.5px">${
            sVal === 'done'
              ? 'Complete exercises in To Do to unlock Mastery Replay here.'
              : sVal === 'solo_retry'
              ? 'Nothing flagged for revisit — great work.'
              : 'No exercises match these filters.'
          }</span>`;
        }
      }

      const startBtn = document.getElementById('btn-start-filtered');
      if (startBtn) {
        startBtn.disabled = !list.length;
        const minsTxt = list.length ? ` · ~${Math.max(1, Math.round(estMin))}m` : '';
        if (!list.length) {
          startBtn.textContent = 'No Exercises Queued';
        } else if (isReplayTab) {
          startBtn.innerHTML = `Replay Next ${list.length} ${uiIco('star', { size: 12 })}${esc(minsTxt)} →`;
        } else {
          startBtn.textContent = `Play Next ${list.length}${minsTxt} →`;
        }
      }
      if (syncUrl) syncCourseFilterUrl();

      const tbody = document.getElementById('exp-table-body');
      const renderRowHtml = (q) => {
        const rec = getProgressRecord(q.id);
        const st = rec?.status || 'not_started';
        const isDone = st === 'done';
        const lp = clockSec(calibratedParSec(q, 'learning'));
        const ep = clockSec(calibratedParSec(q, 'exam'));
        const pb = rec?.pbEffectiveSec ? `${clockSec(rec.pbEffectiveSec)}${rec.beatAiCount ? ' · Par' : ''}` : '—';
        const hasWf = Array.isArray(q.wiseflowFields) && q.wiseflowFields.length > 0;
        const kindBadge = hasWf
          ? `<span class="badge live" style="font-size:11px">Worksheet</span>`
          : `<small>${esc(q.kind)}</small>`;
        const dlpfc = effectiveDlpfc(q, rec);
        const diffBadge = `<span class="diff-badge diff-${dlpfc.tier}" data-layout-tier="${dlpfc.tier}"${dlpfc.chunked
          ? ' title="Previously mastered problem with fewer new steps"' : ''}>${window.StudyLayout.label(dlpfc.tier)}</span>`;
        const provPill = window.StudyProvenance
          ? window.StudyProvenance.badgeHtml(q, bank, { showModel: true, short: true })
          : '';
        const prioInfo = getExamPriorityInfo(q, bank);
        const priorityPill = prioInfo.isPriority
          ? `<span class="exam-priority-pill${prioInfo.isSyllabusGap ? ' is-syllabus-gap' : ''}" title="${prioInfo.isSyllabusGap ? 'Testable current-year syllabus coverage that could appear on this year’s exam even if absent from past papers' : 'High exam relevance: official BI exam, tutoring, lecture slide, or assignment task'}">${uiIco('star', { size: 11 })} ${prioInfo.isSyllabusGap ? 'Exam Priority · Syllabus Gap' : 'Exam Priority'}</span>`
          : '';
        const starsHtml = isDone ? masteryStarsHtml(rec) : '';
        const masteryPill = starsHtml
          ? `<span class="exp-mastery-pill" title="Completed ${getClearCount(rec)}× — replaying keeps your Done status and levels up your mastery">${uiIco('check', { size: 11 })} ${starsHtml}</span>`
          : '';
        const aiPill = rec?.aiAssisted
          ? `<span class="ai-assisted-pill" title="Solved with AI help — retry closed-book to clear">AI-Assisted</span>`
          : '';
        const tMeta = topicMetaById.get(String(q.topicId));
        const conceptSub = conceptSubtitleFor(q, tMeta);
        const topicShort = tMeta?.shortLabel || `T${q.topicId}`;
        const topicFull = tMeta?.fullTitle || `Topic ${q.topicId}`;
        const actLabel = isDone ? 'Replay →' : 'Open →';
        const stOpenSvg = '<svg class="st-ico" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/></svg>';
        const stHalfSvg = '<svg class="st-ico" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 0 0 0 11z" fill="currentColor" stroke="none"/></svg>';
        return `<tr class="exp-task-row${isDone ? ' is-done-row' : ''}" data-launch-qid="${esc(q.id)}">
          <td class="exp-col-q">
            <button type="button" class="exp-row-title-btn" data-solo-qid="${esc(q.id)}">${window.StudyUI?.renderInlineMath ? window.StudyUI.renderInlineMath(q.title) : esc(q.title)}</button>
            ${conceptSub ? `<div class="exp-row-concept">${esc(conceptSub)}</div>` : ''}
            <div class="exp-row-meta">${masteryPill}${priorityPill}${aiPill}${provPill}<small class="muted">${esc(q.localId || q.id)}</small></div>
          </td>
          <td class="exp-col-topic"><button type="button" class="badge exp-topic-pill" data-pick-topic="${esc(q.topicId)}" title="Filter to ${esc(topicFull)}">${esc(topicShort)}</button></td>
          <td class="exp-col-diff">${diffBadge}</td>
          <td class="exp-col-fmt">${kindBadge}</td>
          <td class="exp-col-par"><small><b>${lp}</b> / ${ep}</small></td>
          <td class="exp-col-best"><small>${pb}</small></td>
          <td class="exp-col-status">
            <div class="status-group">
              <button type="button" class="st-btn ${st === 'not_started' ? 'active-not_started' : ''}" data-row-qid="${esc(q.id)}" data-row-st="not_started" title="Mark Uncomplete" aria-label="Not started">${stOpenSvg}</button>
              <button type="button" class="st-btn ${st === 'in_progress' ? 'active-in_progress' : ''}" data-row-qid="${esc(q.id)}" data-row-st="in_progress" title="In Progress" aria-label="In progress">${stHalfSvg}</button>
              <button type="button" class="st-btn ${st === 'done' ? 'active-done' : ''}" data-row-qid="${esc(q.id)}" data-row-st="done" title="Done" aria-label="Done">${uiIco('check', { size: 12 })}</button>
              <button type="button" class="st-btn ${st === 'revisit' ? 'active-revisit' : ''}" data-row-qid="${esc(q.id)}" data-row-st="revisit" title="Revisit" aria-label="Revisit">${uiIco('flag', { size: 12 })}</button>
            </div>
          </td>
          <td class="exp-col-act"><button type="button" class="ghost-btn exp-open-btn${isDone ? ' exp-replay-btn' : ''}" data-solo-qid="${esc(q.id)}" title="${isDone ? 'Replay fresh without losing Done progress' : 'Open exercise'}">${actLabel}</button></td>
        </tr>`;
      };

      let rowRenderCap = 90;
      const visibleMatches = matches.slice(0, 500);
      tbody._latestVisibleMatches = visibleMatches;

      const renderCurrentRows = (cap = rowRenderCap) => {
        if (!visibleMatches.length) {
          tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:28px 14px" class="muted">
            ${sVal === 'unfinished' && prioAll.length && prioDone === allAvail.length
              ? 'All exercises in this course are completed! Switch to <strong>Completed · Replay</strong> to level up your Mastery stars.'
              : 'No exercises match the current filters.'}
          </td></tr>`;
          return;
        }
        const sliced = visibleMatches.slice(0, cap);
        const remaining = visibleMatches.length - sliced.length;
        const loadMoreRow = remaining > 0
          ? `<tr class="exp-load-more-row"><td colspan="8" style="text-align:center;padding:14px"><button type="button" class="ghost-btn" data-exp-show-more="${Math.min(visibleMatches.length, cap + 150)}">Show more exercises (${remaining} remaining)</button></td></tr>`
          : '';
        if (groupByChapter && document.getElementById('flt-topic')?.value === 'all') {
          const byChapter = new Map();
          for (const q of sliced) {
            const tid = String(q.topicId ?? 'other');
            if (!byChapter.has(tid)) byChapter.set(tid, []);
            byChapter.get(tid).push(q);
          }
          const orderedGroups = [...byChapter.entries()].sort((a, b) => {
            const oa = topicMetaById.get(a[0])?.order ?? 999;
            const ob = topicMetaById.get(b[0])?.order ?? 999;
            return oa - ob || a[0].localeCompare(b[0], undefined, { numeric: true });
          });
          tbody.innerHTML = orderedGroups.map(([tid, qs]) => {
            const tMeta = topicMetaById.get(tid);
            const allInTopic = allAvail.filter((q) => String(q.topicId ?? 'other') === tid);
            const topicDoneTotal = allInTopic.filter((q) => (getProgressRecord(q.id)?.status || '') === 'done').length;
            const pct = allInTopic.length ? Math.round((topicDoneTotal / allInTopic.length) * 100) : 0;
            const headTitle = tMeta?.fullTitle || `Topic ${tid}`;
            const topicAllDone = allInTopic.length > 0 && topicDoneTotal >= allInTopic.length;
            const playLabel = topicAllDone || sVal === 'done'
              ? `Replay ${esc(unitCapitalized)} ${uiIco('star', { size: 11 })}`
              : `Play ${esc(unitCapitalized)} (${qs.length}) →`;
            return `<tr class="exp-chapter-group-row">
              <td colspan="8">
                <div class="exp-chapter-group-head">
                  <div class="exp-chapter-title-wrap">
                    <strong>${esc(headTitle)}</strong>
                    <span class="exp-level-bar-wrap" title="${topicDoneTotal} of ${allInTopic.length} completed (${pct}%)">
                      <span class="exp-level-bar"><span class="exp-level-fill" style="width:${pct}%"></span></span>
                      <small class="muted">${topicDoneTotal}/${allInTopic.length}${topicAllDone ? ` ${uiIco('star', { size: 11 })}` : ''}</small>
                    </span>
                  </div>
                  <span class="exp-chapter-group-right">
                    <button type="button" class="mini-tool-btn exp-play-topic-btn" data-play-topic="${esc(tid)}">${playLabel}</button>
                    <button type="button" class="mini-tool-btn" data-pick-topic="${esc(tid)}">Filter</button>
                  </span>
                </div>
              </td>
            </tr>${qs.map(renderRowHtml).join('')}`;
          }).join('') + loadMoreRow;
        } else {
          const showTierDivider = sortVal === 'exam_relevance' && !colSort.col && sVal !== 'done';
          let insertedNextBestDivider = false;
          const rowsHtml = [];
          const hasAnyBand0 = showTierDivider && sliced.some((q) => examRelevanceBand(q, bank) === 0);
          if (showTierDivider && !hasAnyBand0 && prioAll.length > 0 && prioDone >= prioAll.length) {
            rowsHtml.push(`<tr class="exp-tier-divider-row is-cleared"><td colspan="8">${uiIco('star', { size: 12 })} All ${prioAll.length} Exam Priority tasks completed — continuing smoothly with next-best practice exercises.</td></tr>`);
            insertedNextBestDivider = true;
          }
          for (const q of sliced) {
            const band = examRelevanceBand(q, bank);
            if (showTierDivider && hasAnyBand0 && !insertedNextBestDivider && band >= 1) {
              insertedNextBestDivider = true;
              rowsHtml.push(`<tr class="exp-tier-divider-row"><td colspan="8">Next best practice · Core &amp; extra exercises (great after Exam Priority)</td></tr>`);
            }
            rowsHtml.push(renderRowHtml(q));
          }
          tbody.innerHTML = rowsHtml.join('') + loadMoreRow;
        }
      };

      tbody._renderCurrentRows = renderCurrentRows;
      renderCurrentRows(rowRenderCap);

      // Single delegated click listener on tbody (replaces up to ~2,800 per-row listeners!)
      if (!tbody._expDelegated) {
        tbody._expDelegated = true;
        tbody.addEventListener('click', async (ev) => {
          const target = ev.target;
          if (!target || typeof target.closest !== 'function') return;

          const showMoreBtn = target.closest('[data-exp-show-more]');
          if (showMoreBtn) {
            ev.stopPropagation();
            const nextCap = Number(showMoreBtn.dataset.expShowMore || 240);
            tbody._renderCurrentRows?.(nextCap);
            return;
          }

          const playTopicBtn = target.closest('[data-play-topic]');
          if (playTopicBtn) {
            ev.stopPropagation();
            const tid = String(playTopicBtn.dataset.playTopic || '');
            const topicQs = (tbody._latestVisibleMatches || []).filter((q) => String(q.topicId ?? 'other') === tid);
            const tMeta = topicMetaById.get(tid);
            const replayAll = topicQs.length > 0 && topicQs.every((q) => getProgressRecord(q.id)?.status === 'done');
            launchDeterministicBatch(topicQs, {
              label: `${cMeta.shortTitle || cMeta.code} · ${tMeta?.shortLabel || `Topic ${tid}`}`,
              replayMastered: replayAll,
            });
            return;
          }

          const pickTopicBtn = target.closest('[data-pick-topic]');
          if (pickTopicBtn) {
            ev.stopPropagation();
            const tEl = document.getElementById('flt-topic');
            if (!tEl) return;
            const targetTopic = String(pickTopicBtn.dataset.pickTopic || '');
            tEl.value = tEl.value === targetTopic ? 'all' : targetTopic;
            syncFilterChipUi();
            refreshTable();
            return;
          }

          const stBtn = target.closest('[data-row-st]');
          if (stBtn) {
            ev.stopPropagation();
            await setQuestionStatus([stBtn.dataset.rowQid], stBtn.dataset.rowSt, false);
            syncFilterChipUi();
            refreshTable();
            return;
          }

          const soloBtn = target.closest('[data-solo-qid]');
          if (soloBtn) {
            ev.stopPropagation();
            launchSoloExercise(soloBtn.dataset.soloQid);
            return;
          }

          const row = target.closest('tr.exp-task-row[data-launch-qid]');
          if (row) {
            if (target.closest('button, a, input, select, label')) return;
            if (window.getSelection?.()?.toString?.()) return;
            launchSoloExercise(row.dataset.launchQid);
          }
        });
      }
    };

    const courseEdSlot = document.getElementById('course-ed-feed-slot');
    if (courseEdSlot) {
      renderEdFeedInto(courseEdSlot, {
        limit: 3,
        title: `Ed Discussion · ${cMeta.code || cMeta.shortTitle || 'Course Q&A'}`,
        courseCode: cMeta.code || '',
        collapsible: true,
        defaultOpen: false,
      });
    }

    root.querySelectorAll('[data-pick-course]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextId = btn.dataset.pickCourse;
        if (nextId && nextId !== courseId) {
          window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
          renderCourseExplorer(nextId, '');
        }
      });
    });

    // Collapsible Community Synced Courses shelf inside Course View (openly shared across universities, zero clutter)
    const commToggleBtn = document.getElementById('btn-toggle-comm-courses');
    const commShelf = document.getElementById('course-view-community-shelf');
    if (commToggleBtn && commShelf) {
      let commShelfLoaded = false;
      commToggleBtn.addEventListener('click', async () => {
        const opening = commShelf.hidden;
        commShelf.hidden = !opening;
        commToggleBtn.classList.toggle('active', opening);
        commToggleBtn.setAttribute('aria-expanded', String(opening));
        if (opening && !commShelfLoaded) {
          commShelfLoaded = true;
          commShelf.innerHTML = '<p class="muted" style="padding:12px 2px;font-size:13px">Loading community synced courses…</p>';
          await renderCourseDirectory(commShelf, { compact: true });
        }
      });
      // Populate live count badge softly in background
      window.StudyCommunity?.approvedCourses?.().then((items) => {
        const b = document.getElementById('comm-courses-count-badge');
        if (!b || !Array.isArray(items)) return;
        const currentCodes = new Set(boot.catalog.map((c) => (c.code || '').toUpperCase().replace(/[\s-]+/g, '')));
        const uniq = new Set();
        for (const c of items) {
          const nc = (c.code || '').toUpperCase().replace(/[\s-]+/g, '');
          if (nc && currentCodes.has(nc)) continue;
          const t = String(c.title || '').trim();
          if (/^(?:bachelor|master|msc|bsc|bba|mba|studieprogram|programrom|studentinformasjon|studieinformasjon|canvas\s*(?:guide|sandbox)|onboarding|bibliotek)\b/i.test(t)) continue;
          uniq.add(nc ? `${(c.school || '').toLowerCase()}:${nc}` : t.toLowerCase());
        }
        if (uniq.size) {
          b.textContent = String(uniq.size);
          b.hidden = false;
        }
      }).catch(() => {});
    }

    // Status progression tabs (To Do / Revisit / Completed · Replay / All)
    root.querySelectorAll('[data-status-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        const sEl = document.getElementById('flt-status');
        if (!sEl) return;
        sEl.value = tab.dataset.statusTab || 'unfinished';
        syncFilterChipUi();
        refreshTable();
      });
    });

    // Deterministic run size buttons (5 | 10 | All)
    root.querySelectorAll('[data-batch-spec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bEl = document.getElementById('flt-budget');
        if (!bEl) return;
        bEl.value = btn.dataset.batchSpec || 'count:5';
        syncFilterChipUi();
        refreshTable();
      });
    });

    // Composable Difficulty & Priority filter chips
    document.getElementById('chip-real-only')?.addEventListener('click', () => {
      const oEl = document.getElementById('flt-origin');
      realTasksOnly = !realTasksOnly;
      if (realTasksOnly && oEl.value === 'ai_only') oEl.value = 'all';
      if (!realTasksOnly && oEl.value === 'official_only') oEl.value = 'all';
      syncFilterChipUi();
      refreshTable();
    });

    root.querySelectorAll('[data-chip-origin]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const oEl = document.getElementById('flt-origin');
        const val = chip.dataset.chipOrigin;
        const next = oEl.value === val ? 'all' : val;
        oEl.value = next;
        if (next === 'ai_only') realTasksOnly = false;
        if (next === 'past_exam') document.getElementById('flt-status').value = 'all';
        syncFilterChipUi();
        refreshTable();
      });
    });

    root.querySelectorAll('[data-chip-diff]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const dEl = document.getElementById('flt-diff');
        const val = chip.dataset.chipDiff;
        dEl.value = dEl.value === val ? 'all' : val;
        syncFilterChipUi();
        refreshTable();
      });
    });

    root.querySelectorAll('[data-chip-horizon]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const hEl = document.getElementById('flt-horizon');
        const val = chip.dataset.chipHorizon;
        hEl.value = hEl.value === val ? 'all' : val;
        syncFilterChipUi();
        refreshTable();
      });
    });

    root.querySelectorAll('[data-chip-kind]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const kEl = document.getElementById('flt-kind');
        const val = chip.dataset.chipKind;
        kEl.value = kEl.value === val ? 'all' : val;
        syncFilterChipUi();
        refreshTable();
      });
    });

    document.getElementById('chip-exam-priority')?.addEventListener('click', () => {
      const sortEl = document.getElementById('flt-sort');
      if (!sortEl) return;
      const currentlyOn = sortEl.value === 'exam_relevance' && !colSort.col;
      colSort = { col: null, dir: null };
      sortEl.value = currentlyOn ? 'chapter_order' : 'exam_relevance';
      syncFilterChipUi();
      refreshTable();
    });

    document.getElementById('chip-solo-retry')?.addEventListener('click', () => {
      const sEl = document.getElementById('flt-status');
      if (!sEl) return;
      sEl.value = sEl.value === 'solo_retry' ? 'unfinished' : 'solo_retry';
      syncFilterChipUi();
      refreshTable();
    });

    document.getElementById('chip-group-chapter')?.addEventListener('click', () => {
      groupByChapter = !groupByChapter;
      if (groupByChapter) {
        const tEl = document.getElementById('flt-topic');
        if (tEl && tEl.value !== 'all') tEl.value = 'all';
      }
      syncFilterChipUi();
      refreshTable();
    });

    document.getElementById('chip-reset-filters')?.addEventListener('click', () => {
      applyPreset('reset');
      refreshTable();
    });

    document.getElementById('chip-share-filters')?.addEventListener('click', async () => {
      const origin = window.StudyUI?.publicShareOrigin?.() || window.location.origin;
      const shareUrl = `${origin}${buildShareableCoursePath({ includeDefaultSort: true })}`;
      try {
        await navigator.clipboard.writeText(shareUrl);
        toast('Filter link copied — ready to share!');
      } catch {
        window.prompt('Copy this shareable filter link:', shareUrl);
      }
    });

    // 3-state clickable table header sorting (1st click -> 2nd click flip -> 3rd click default)
    root.querySelectorAll('.th-sort-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const col = btn.dataset.sortCol;
        const firstDir = COL_FIRST_DIR[col] || 'asc';
        const secondDir = firstDir === 'asc' ? 'desc' : 'asc';
        if (colSort.col !== col) {
          colSort = { col, dir: firstDir };
        } else if (colSort.dir === firstDir) {
          colSort = { col, dir: secondDir };
        } else {
          colSort = { col: null, dir: null };
        }
        syncFilterChipUi();
        refreshTable();
      });
    });

    members.bindDownloads(root);
    root.querySelectorAll('[data-member-pdfcraft]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const docId = btn.dataset.memberPdfcraft;
        const name = btn.dataset.memberPdfcraftName || 'course-document.pdf';
        window.StudyPdfCraft?.openSource?.({
          memberAsset: { id: docId, mime: 'application/pdf', title: name },
          courseId,
          title: name,
          pathStr: name,
        }, {
          onSaved: async () => {
            await renderCourseExplorer(courseId, initialPreset);
            document.getElementById('course-browser-vault')?.setAttribute('open', '');
          },
        });
      });
    });
    root.querySelector('#exp-open-bi-sync')?.addEventListener('click', () => openBiSyncHub());
    root.querySelector('#exp-browser-pdf-input')?.addEventListener('change', async (ev) => {
      const files = ev.target.files;
      if (!files?.length || !window.StudyLocalSources) return;
      const res = await window.StudyLocalSources.saveBatch(courseId, files, bank.sources || {});
      ev.target.value = '';
      if (res.saved.length) {
        toast(`Saved ${res.saved.length} PDF${res.saved.length === 1 ? '' : 's'} privately in this browser.`);
        await renderCourseExplorer(courseId, initialPreset);
        document.getElementById('course-browser-vault')?.setAttribute('open', '');
      }
      if (res.errors.length) toast(res.errors[0]);
    });
    root.querySelectorAll('[data-browser-pdf-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openLocalPdf(btn.dataset.browserPdfTitle || 'Local PDF', '', btn.dataset.browserPdfKey);
      });
    });
    root.querySelectorAll('[data-browser-pdf-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.StudyPdfCraft?.openSource?.({
          localSourceKey: btn.dataset.browserPdfEdit,
          courseId,
          title: btn.dataset.browserPdfTitle || 'Local PDF',
        });
      });
    });
    root.querySelectorAll('[data-browser-pdf-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await window.StudyLocalSources?.remove?.(btn.dataset.browserPdfDel);
        toast('Removed local PDF from this browser.');
        await renderCourseExplorer(courseId, initialPreset);
        document.getElementById('course-browser-vault')?.setAttribute('open', '');
      });
    });
    root.querySelector('#exp-add-canvas-files')?.addEventListener('click', () => openCanvasFiles(localCanvasId));
    for (const button of root.querySelectorAll('[data-local-pdf]')) {
      button.onclick = () => {
        const file = localFiles[Number(button.dataset.localPdf)];
        openLocalPdf(file.name, `/api/canvas-file?path=${encodeURIComponent(file.path)}`);
      };
    }
    const localSearch = root.querySelector('#exp-find-local-file');
    if (localSearch) localSearch.oninput = () => {
      const query = localSearch.value.trim().toLowerCase();
      for (const file of root.querySelectorAll('#course-local-documents li')) {
        file.hidden = !file.textContent.toLowerCase().includes(query);
      }
    };
    const fileSearch = root.querySelector('#member-file-search');
    if (fileSearch) fileSearch.oninput = () => {
      const query = fileSearch.value.trim().toLowerCase();
      for (const group of root.querySelectorAll('.course-document-group')) {
        let any = false;
        for (const file of group.querySelectorAll('li')) {
          file.hidden = !file.textContent.toLowerCase().includes(query);
          any ||= !file.hidden;
        }
        group.hidden = !any;
        if (query && any) group.open = true;
      }
    };
    root.querySelectorAll('[data-practice-topic]').forEach((button) => {
      button.addEventListener('click', () => {
        const topic = document.getElementById('flt-topic');
        topic.value = button.dataset.practiceTopic;
        topic.dispatchEvent(new Event('change'));
        button.closest('details').open = false;
        topic.focus();
      });
    });
    document.getElementById('exp-open-exams').onclick = () => navigate('exams', { focusCourseId: courseId });
    document.getElementById('exp-open-ref').onclick = () => openReferenceDrawer(cMeta);
    for (const id of ['flt-origin', 'flt-topic', 'flt-coll', 'flt-kind', 'flt-diff', 'flt-horizon', 'flt-status', 'flt-sort', 'flt-profile', 'flt-budget', 'flt-shuffle']) {
      const el = document.getElementById(id);
      if (el) {
        el.onchange = () => {
          if (id === 'flt-sort') colSort = { col: null, dir: null };
          if (id === 'flt-origin') {
            if (el.value === 'official_only') realTasksOnly = true;
            else if (el.value === 'ai_only' || el.value === 'all') realTasksOnly = false;
          }
          syncFilterChipUi();
          refreshTable();
        };
      }
    }
    let fltSearchTimer = null;
    document.getElementById('flt-search').oninput = () => {
      clearTimeout(fltSearchTimer);
      fltSearchTimer = setTimeout(refreshTable, 120);
    };
    syncFilterChipUi();

    if (initialPreset) {
      applyPreset(initialPreset);
    }

    if (initialFilters && typeof initialFilters === 'object') {
      const setSelectIfValid = (id, val) => {
        if (!val) return false;
        const el = document.getElementById(id);
        if (!el) return false;
        const ok = Array.from(el.options || []).some((opt) => opt.value === val);
        if (ok) {
          el.value = val;
          return true;
        }
        return false;
      };
      if (initialFilters.preset) applyPreset(initialFilters.preset);
      if (setSelectIfValid('flt-origin', initialFilters.origin)) {
        realTasksOnly = initialFilters.origin === 'official_only';
      } else if (initialFilters.real) {
        realTasksOnly = true;
        setSelectIfValid('flt-origin', 'official_only');
      }
      setSelectIfValid('flt-topic', initialFilters.topic);
      setSelectIfValid('flt-coll', initialFilters.coll);
      setSelectIfValid('flt-kind', initialFilters.kind);
      setSelectIfValid('flt-diff', initialFilters.diff);
      setSelectIfValid('flt-horizon', initialFilters.horizon);
      setSelectIfValid('flt-status', initialFilters.status);
      setSelectIfValid('flt-sort', initialFilters.sort);
      if (initialFilters.group) groupByChapter = true;
      setSelectIfValid('flt-budget', initialFilters.budget);
      setSelectIfValid('flt-profile', initialFilters.profile);
      if (initialFilters.q) {
        const sEl = document.getElementById('flt-search');
        if (sEl) sEl.value = initialFilters.q;
      }
      syncFilterChipUi();
    }

    document.getElementById('btn-start-filtered').onclick = () => {
      const matches = getMatching();
      const { list, estMin, mode, examStyle, prof } = buildRunIds(matches);
      if (!list.length) return;
      const sVal = document.getElementById('flt-status')?.value || 'unfinished';
      const replayMastered = sVal === 'done' || list.every((q) => getProgressRecord(q.id)?.status === 'done');
      window.StudyRunner.startRun({
        courseMeta: cMeta,
        bank,
        questionIds: list.map((q) => q.id),
        mode,
        examStyle,
        durationMinutes: Math.max(10, Math.round(estMin)),
        profile: prof,
        replayMastered,
        returnTo: captureCourseReturnState(),
      });
    };

    document.getElementById('btn-share-filtered')?.addEventListener('click', () => {
      const matches = getMatching();
      const { list, mode, examStyle } = buildRunIds(matches);
      if (!list.length) {
        toast('No matching exercises to share.');
        return;
      }
      const topicVal = document.getElementById('flt-topic')?.value || 'all';
      const topicTitle = topicVal !== 'all'
        ? (bank.topics || []).find((t) => String(t.id) === String(topicVal))?.title || ''
        : '';
      openShareRunDialog({
        courseId: cMeta.courseId,
        courseLabel: `${cMeta.code} · ${cMeta.shortTitle || cMeta.title}`,
        title: topicTitle ? `${cMeta.shortTitle || cMeta.title} · ${topicTitle}` : `${cMeta.shortTitle || cMeta.title} · Selected Playlist (${list.length})`,
        questionIds: list.map((q) => q.id),
        mode,
        examStyle,
      });
    });

    document.getElementById('btn-bulk-uncomplete').onclick = async () => {
      const matches = getMatching();
      if (!matches.length) return;
      if (!confirm(`Mark ${matches.length} matching exercise(s) as Uncomplete (Not Started)?`)) return;
      await setQuestionStatus(matches.map((q) => q.id), 'not_started', false);
      toast(`Marked ${matches.length} task(s) uncomplete.`);
      refreshTable();
    };

    document.getElementById('btn-bulk-revisit').onclick = async () => {
      const matches = getMatching();
      if (!matches.length) return;
      await setQuestionStatus(matches.map((q) => q.id), 'revisit', false);
      toast(`Flagged ${matches.length} task(s) for revisit.`);
      refreshTable();
    };

    // Avoid rewriting an already-addressed ?course=... URL during initial mount (prevents Search Console "Page with redirect")
    const curCourseParam = new URLSearchParams(window.location.search).get('course') || '';
    const sameCourseAlreadyInUrl = Boolean(curCourseParam) && (
      curCourseParam === courseId || curCourseParam === COURSE_SEO_SLUGS[courseId]
    );
    refreshTable({ syncUrl: !sameCourseAlreadyInUrl });
  }

  // ---------------------------------------------------------------------------
  // VIEW 4: METRICS, SUBGROUPS, INTERACTIVE CHARTS & COPYABLE AI BRIEF
  // ---------------------------------------------------------------------------
  function renderAnalytics() {
    const root = document.getElementById('analytics-root');
    const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo' });
    const todayKey = dayFmt.format(new Date());
    if (isStaticWeb) {
      recomputeWebAnalytics();
    } else if (boot.analytics) {
      // Fold live browser Oslo screen-time history + telemetry ledger into local Python server analytics
      const screenHist = window.StudyUI?.workClock?.getScreenHistory?.() || {};
      const telSummary = window.StudyUI?.workClock?.getTelemetrySummary?.() || null;
      const telByDay = telSummary?.byDay || {};
      const byDay = new Map((Array.isArray(boot.analytics.dailySeries) ? boot.analytics.dailySeries : []).map((d) => [d.day, { ...d }]));
      const ensureLocalRow = (dk) => {
        let row = byDay.get(dk);
        if (!row) {
          row = {
            day: dk,
            isToday: dk === todayKey,
            activeMin: 0, highMin: 0, medMin: 0, lowMin: 0,
            screenMin: 0, offScreenMin: 0, hasScreenLog: false, efficiencyPct: null, telemetry: null,
            attempts: 0, adjustedUnits: 0, avgPaceRatio: null, upi: null, accuracyPct: null, byCourseMin: {},
          };
          byDay.set(dk, row);
        }
        return row;
      };
      for (let i = 13; i >= 0; i--) {
        ensureLocalRow(dayFmt.format(new Date(Date.now() - i * 86_400_000)));
      }
      const allKeys = new Set([...byDay.keys(), ...Object.keys(screenHist), ...Object.keys(telByDay)]);
      for (const dk of allKeys) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dk)) continue;
        const row = ensureLocalRow(dk);
        const sh = screenHist[dk] || null;
        const td = telByDay[dk] || row.telemetry || null;
        const shActSec = Math.max(0, Number(sh?.activeSec) || 0);
        const baseActSec = Math.max(
          Math.round((Number(row.activeMin) || 0) * 60),
          dk === todayKey ? shActSec : 0
        );
        const rawScrSec = Math.max(
          Math.round((Number(row.screenMin) || 0) * 60),
          Math.max(0, Number(sh?.screenSec) || 0)
        );
        const hasLog = Boolean(row.hasScreenLog || (sh && Number(sh.screenSec) >= 60));
        const rec = typeof coreReconcileDayEfficiency === 'function'
          ? coreReconcileDayEfficiency({
              activeSec: baseActSec,
              screenSec: rawScrSec,
              sessAwaySec: 0,
              hasScreenLog: hasLog,
              telemetry: td,
            })
          : {
              reconciledProdSec: baseActSec,
              reconciledScreenSec: Math.max(rawScrSec, baseActSec),
              hasRealScreen: hasLog,
              efficiencyPct: hasLog && Math.max(rawScrSec, baseActSec) >= 30
                ? Math.min(100, Math.round((baseActSec / Math.max(rawScrSec, baseActSec)) * 100))
                : null,
            };
        row.activeMin = Math.round((rec.reconciledProdSec / 60) * 10) / 10;
        row.screenMin = Math.round((rec.reconciledScreenSec / 60) * 10) / 10;
        row.offScreenMin = Math.max(
          Number(row.offScreenMin) || 0,
          Math.round(((Number(sh?.offScreenSec) || 0) / 60) * 10) / 10,
          Math.round((((Number(td?.awaySec) || 0) + (Number(td?.breakSec) || 0)) / 60) * 10) / 10
        );
        row.hasScreenLog = rec.hasRealScreen;
        row.efficiencyPct = rec.efficiencyPct;
        row.telemetry = td;
      }
      boot.analytics.dailySeries = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
      boot.analytics.telemetrySummary = telSummary || boot.analytics.telemetrySummary || null;
      const todayRowLocal = byDay.get(todayKey);
      const liveTodaySec = Math.max(
        Number(screenHist[todayKey]?.activeSec || 0),
        Math.round((Number(todayRowLocal?.activeMin) || 0) * 60)
      );
      if (boot.analytics.today) {
        boot.analytics.today.liveActiveSec = liveTodaySec;
        if (todayRowLocal) {
          boot.analytics.today.screenMin = todayRowLocal.screenMin;
          boot.analytics.today.efficiencyPct = todayRowLocal.efficiencyPct;
        }
      }
    }
    const aiBriefText = buildAiCoachBrief();
    const examAidStats = computeExamAidStats();
    const wsForMetrics = loadWebState();
    const recordsForMetrics = boot.progress?.records || wsForMetrics?.records || {};
    const attemptsForMetrics = isStaticWeb
      ? (Array.isArray(wsForMetrics?.attempts) ? wsForMetrics.attempts : [])
      : (Array.isArray(boot.analytics?.attempts)
          ? boot.analytics.attempts
          : Array.isArray(boot.attempts)
          ? boot.attempts
          : (Array.isArray(wsForMetrics?.attempts) ? wsForMetrics.attempts : []));
    const fsrsCards = [];
    for (const [qid, rec] of Object.entries(recordsForMetrics)) {
      if (!rec?.fsrs) continue;
      const cid = qid.includes(':') ? qid.split(':')[0] : '';
      fsrsCards.push({
        questionId: qid,
        courseId: cid,
        status: rec.status || '',
        updatedAt: rec.updatedAt || '',
        ...rec.fsrs,
      });
    }
    const questionsForMetrics = Object.values(bankCache).flatMap((b) =>
      Array.isArray(b?.questions) ? b.questions : []
    );
    if (window.StudyMetrics?.renderDashboard) {
      window.StudyMetrics.renderDashboard(root, {
        analytics: boot.analytics || {},
        catalog: boot.catalog || [],
        examAidStats,
        examResults: loadExamResultsMap(),
        aiBriefText,
        attempts: attemptsForMetrics,
        fsrsCards,
        records: recordsForMetrics,
        questions: questionsForMetrics,
        todayIso: todayKey,
        canvasSnapshot: wsForMetrics?.canvasSnapshot || null,
        canvasArchive: !isStaticWeb ? (boot.canvasArchive || null) : null,
        portalSnapshot: wsForMetrics?.portalSnapshot || null,
        schoolInfo: getSyncedSchoolInfo(),
        userSchool: getUserSchoolConfig(),
        isStaticWeb,
        onOfficialGradesChanged: () => queueCloudSync(),
        onPracticeTopic: (courseId, topicId) => {
          launchSmartCourseRun(courseId, 45, 'learning', String(topicId), 'auto', false, 0);
        },
      });
      return;
    }
    root.innerHTML = `<div class="panel"><p class="muted">Loading metrics…</p></div>`;
  }

  function computeExamAidStats() {
    const attempts = isStaticWeb
      ? (loadWebState().attempts || [])
      : (Array.isArray(boot.analytics?.attempts)
          ? boot.analytics.attempts
          : Array.isArray(boot.attempts)
          ? boot.attempts
          : (loadWebState().attempts || []));
    const examResults = loadExamResultsMap();
    if (typeof coreComputeExamAidStats === 'function') {
      return coreComputeExamAidStats(attempts, examResults, boot.catalog || []);
    }
    const courseById = new Map((boot.catalog || []).map((c) => [c.courseId, c]));
    const topicTitleMap = new Map();
    for (const c of boot.catalog || []) {
      for (const t of c.topics || []) {
        topicTitleMap.set(`${c.courseId}:${t.id}`, t.title || `Topic ${t.id}`);
      }
    }

    let examQTotal = 0;
    let examQClean = 0;
    let closedBookQTotal = 0;
    let closedBookQClean = 0;
    let examRefQs = 0;
    let examRefSec = 0;
    let examHints = 0;
    const byTopic = new Map();

    for (const a of attempts) {
      if (!a || a.profile !== 'exam') continue;
      const openBook = Boolean(a.openBookExam || a.courseId === 'prog-3021');
      const h = Math.max(0, Number(a.hintsUsed || 0));
      const rUsed = Boolean(a.refUsed);
      const rSec = Math.max(0, Number(a.refSec || 0));
      examQTotal += 1;
      examHints += h;
      if (rUsed) examRefQs += 1;
      examRefSec += rSec;
      const isCleanQ = h === 0 && (openBook || !rUsed);
      if (isCleanQ) examQClean += 1;
      if (!openBook) {
        closedBookQTotal += 1;
        if (h === 0 && !rUsed) closedBookQClean += 1;
      }
      if (h > 0 || rUsed) {
        const tk = `${a.courseId || ''}:${a.topicId || ''}`;
        const cur = byTopic.get(tk) || {
          courseId: a.courseId || '',
          courseCode: courseById.get(a.courseId)?.code || a.courseId || '',
          courseShort: courseById.get(a.courseId)?.shortTitle || '',
          topicId: String(a.topicId || ''),
          topicTitle: topicTitleMap.get(tk) || `Topic ${a.topicId || '?'}`,
          openBook,
          refCount: 0,
          refSec: 0,
          hintCount: 0,
          attempts: 0,
        };
        if (rUsed) cur.refCount += 1;
        cur.refSec += rSec;
        cur.hintCount += h;
        cur.attempts += 1;
        byTopic.set(tk, cur);
      }
    }

    let sitCount = 0;
    let cleanSitCount = 0;
    let sitRefQs = 0;
    let sitRefSec = 0;
    let sitHints = 0;
    for (const entry of Object.values(examResults)) {
      if (!isRecord(entry)) continue;
      const hist = normalizeAttemptHistoryList(entry.attemptHistory || []);
      if (hist.length) {
        for (const h of hist) {
          sitCount += 1;
          const ob = Boolean(h.openBookExam || entry.openBookExam || entry.courseId === 'prog-3021');
          if (h.hintsUsed === 0 && (ob || (h.refQCount || 0) === 0)) cleanSitCount += 1;
          sitRefQs += Number(h.refQCount || 0);
          sitRefSec += Number(h.refSec || 0);
          sitHints += Number(h.hintsUsed || 0);
        }
      } else if (entry.bestHintsUsed != null || entry.bestRefQCount != null) {
        sitCount += 1;
        const ob = Boolean(entry.openBookExam || entry.courseId === 'prog-3021');
        if ((entry.bestHintsUsed || 0) === 0 && (ob || (entry.bestRefQCount || 0) === 0)) cleanSitCount += 1;
        sitRefQs += Number(entry.bestRefQCount || 0);
        sitRefSec += Number(entry.bestRefSec || 0);
        sitHints += Number(entry.bestHintsUsed || 0);
      }
    }

    const recallGaps = [...byTopic.values()]
      .sort((a, b) => (b.refCount * 2 + b.hintCount) - (a.refCount * 2 + a.hintCount) || b.refSec - a.refSec)
      .slice(0, 6);

    const independencePct = closedBookQTotal > 0
      ? Math.round((closedBookQClean / closedBookQTotal) * 100)
      : examQTotal > 0
      ? Math.round((examQClean / examQTotal) * 100)
      : sitCount > 0
      ? Math.round((cleanSitCount / sitCount) * 100)
      : null;

    return {
      examQTotal,
      closedBookQTotal,
      closedBookQClean,
      independencePct,
      refQs: Math.max(examRefQs, sitRefQs),
      refSec: Math.round(Math.max(examRefSec, sitRefSec)),
      hintsTotal: Math.max(examHints, sitHints),
      sitCount,
      cleanSitCount,
      recallGaps,
    };
  }

  function buildAiCoachBrief() {
    const a = boot.analytics || {};
    const ov = a.overall || {};
    const db = a.dlpfcBudget || {};
    const lines = [
      'STUDY-OS — LIVE STUDENT TELEMETRY & PROGRESS BRIEF',
      `Generated: ${new Date().toLocaleString('en-GB', { timeZone: 'Europe/Oslo' })} (Europe/Oslo)`,
      `Canonical Data Path: Study-OS/data/logs/ai_context_snapshot.json`,
      '',
      `OVERALL METRICS & COGNITIVE BUDGET:`,
      `- Universal Productivity Index (UPI): ${ov.upi ?? 'N/A'} (7-day: ${a.last7Days?.upi ?? 'N/A'})`,
      `- Verified Attempts: ${a.totalAttempts || 0} | Accuracy: ${ov.avgAccuracy != null ? Math.round(ov.avgAccuracy * 100) + '%' : 'N/A'} | Beat Al Par: ${ov.beatAiRate != null ? Math.round(ov.beatAiRate * 100) + '%' : 'N/A'}`,
      `- Today Difficulty: High=${db.todayHighMinutes || 0}m / 270m cap, Med=${db.todayMedMinutes || 0}m, Low=${db.todayLowMinutes || 0}m | Focus Switches=${db.todayFocusSwitches || 0} (${db.todayAwayMinutes || 0}m away)`,
      `- Active Streak: ${a.streakDays || 0} day(s) | Logged Sessions: ${a.totalSessions || 0}`,
      '',
      'COURSE COMPLETION & UPI:',
    ];
    for (const c of boot.catalog) {
      const cp = a.courseProgress?.[c.courseId] || {};
      const cm = a.subgroups?.byCourse?.[c.courseId] || {};
      lines.push(
        `- ${c.code} ${c.shortTitle}: ${cp.done || 0}/${cp.total || c.questionCount} done, ${cp.revisit || 0} revisit, ${cp.dueFsrs || 0} due FSRS | UPI: ${cm.upi ?? '—'}`
      );
    }
    if ((a.weakTopics || []).length) {
      lines.push('', 'TOP FLAGGED / REVISIT TOPICS:');
      for (const w of a.weakTopics.slice(0, 6)) {
        lines.push(`- ${w.courseTitle} · ${w.topicTitle}: ${w.revisitCount} item(s) to revisit`);
      }
    }
    if ((a.correlations || []).length) {
      lines.push('', 'CHECK-IN CORRELATIONS:');
      for (const c of a.correlations) lines.push(`- ${c.label}: ${c.summary}`);
    }
    if ((boot.recentSessions || []).length) {
      lines.push('', 'RECENT STUDY SESSIONS & MICRO-JOURNAL:');
      for (const s of boot.recentSessions.slice(0, 6)) {
        const ci = s.checkIn || {};
        lines.push(
          `- [${(s.endedAt || '').slice(0, 16)}] ${s.courseId} | ${s.reviewedCount} Qs | UPI ${s.upi ?? '—'} | Focus=${ci.focus ?? '-'} Energy=${ci.energy ?? '-'} Inertia=${ci.startInertia ?? '-'} | Tags: ${(ci.tags || []).join(', ') || '-'} | Note: ${ci.note || '-'}`
        );
      }
    }
    const aid = computeExamAidStats();
    if (aid.examQTotal > 0 || aid.sitCount > 0) {
      lines.push('');
      lines.push('EXAM AID & CLOSED-BOOK INDEPENDENCE:');
      lines.push(
        `- Closed-book independence: ${aid.independencePct != null ? `${aid.independencePct}%` : '—'} | Exam reference lookups: ${aid.refQs} Qs (${Math.round(aid.refSec / 60)}m) | Exam hints: ${aid.hintsTotal} | Clean sits: ${aid.cleanSitCount}/${aid.sitCount}`
      );
      if (aid.recallGaps.length) {
        lines.push('- Top formula/concept recall gaps (consulted Reference/Hints during exams):');
        for (const g of aid.recallGaps.slice(0, 5)) {
          lines.push(`  * ${g.courseCode} · ${g.topicTitle}: Ref ${g.refCount}x (${Math.round(g.refSec / 60)}m), Hints ${g.hintCount}x`);
        }
      }
    }
    return lines.join('\n');
  }

  // ---------------------------------------------------------------------------
  // VIEW 5: OBSIDIAN-GRADE MULTI-SEMESTER NOTES WORKBENCH (Zero-Lag 3-Pane Reader)
  // ---------------------------------------------------------------------------
  const REF_FILES_PREF_KEY = 'study-os-notes-files-open';
  const REF_OUTLINE_PREF_KEY = 'study-os-notes-outline-open';

  function getNotesPanePref(key, fallback = true) {
    try {
      const v = localStorage.getItem(key);
      if (v === '0') return false;
      if (v === '1') return true;
    } catch {}
    return fallback;
  }
  function setNotesPanePref(key, val) {
    try { localStorage.setItem(key, val ? '1' : '0'); } catch {}
  }

  let closeSiteExplorerFn = () => {};
  let openSiteExplorerFn = () => {};
  let toggleSiteExplorerFn = () => {};
  let refreshSiteExplorerIfOpenFn = () => {};

  function toggleSiteReferenceSidebar() {
    if (window.StudyUI.isReferenceDrawerOpen?.()) {
      window.StudyUI.closeReferenceDrawer();
      return;
    }
    closeSiteExplorerFn();
    const cat = boot.catalog || [];
    let targetCourse = null;
    if (currentView === 'course' && selectedCourseId) {
      targetCourse = cat.find((c) => c.courseId === selectedCourseId);
    } else if (currentView === 'references' && selectedRefFile) {
      const refEntry = (boot.references || []).find((r) => r.file === selectedRefFile);
      if (refEntry?.courseId) targetCourse = cat.find((c) => c.courseId === refEntry.courseId);
    }
    if (!targetCourse) {
      targetCourse = cat.find((c) => c.courseId === selectedCourseId && !isCourseInMaintenanceForUser(c.courseId))
        || cat.find((c) => !isCourseInMaintenanceForUser(c.courseId) && c.obsidian?.mainReference)
        || cat.find((c) => c.obsidian?.mainReference)
        || cat[0];
    }
    if (targetCourse) openReferenceDrawer(targetCourse);
    else navigate('references');
  }

  async function renderReferencesHub(initialFile = '', initialHeading = '') {
    const root = document.getElementById('references-hub-root');
    const refs = boot.references || [];
    if (!refs.length) {
      root.innerHTML = `
        <div class="panel">
          <span class="eyebrow">Multi-Semester Reference Library</span>
          <h2>No Reference Sheets Found Yet</h2>
          <p class="muted">Place Markdown reference notes inside your sibling <code>Obsidian Vault</code> (or link <code>obsidian.mainReference</code> in any course <code>bank.json</code>) to read and share them across semesters.</p>
        </div>
      `;
      return;
    }

    const semesters = [...new Set(refs.map((r) => r.semester || 'Course Notes'))];
    const filteredRefs =
      selectedRefSemester === 'all' ? refs : refs.filter((r) => (r.semester || 'Course Notes') === selectedRefSemester);
    const activeEntry = filteredRefs.find((r) => r.file === selectedRefFile) || filteredRefs[0];
    if (activeEntry) selectedRefFile = activeEntry.file;

    // Group notes cleanly by semester like Obsidian's left file explorer
    const groupedBySem = new Map();
    for (const r of filteredRefs) {
      const sem = r.semester || 'Course Notes';
      if (!groupedBySem.has(sem)) groupedBySem.set(sem, []);
      groupedBySem.get(sem).push(r);
    }

    const filesOpen = getNotesPanePref(REF_FILES_PREF_KEY, true);
    const outlineOpen = getNotesPanePref(REF_OUTLINE_PREF_KEY, true);
    const activeMaintLocked = activeEntry?.courseId ? isCourseInMaintenanceForUser(activeEntry.courseId) : false;

    const fileTreeHtml = [...groupedBySem.entries()]
      .map(([sem, items]) => `
        <details class="obs-folder" open>
          <summary class="obs-folder-head">
            <span class="obs-outline-chev" aria-hidden="true"></span>
            <span>${esc(sem)}</span>
          </summary>
          <div class="obs-folder-items">
            ${items.map((r) => {
              const isAct = r.file === selectedRefFile;
              const isMaint = r.courseId ? isCourseInMaintenanceForUser(r.courseId) : false;
              const label = r.code ? `${r.code} · ${r.title}` : r.title;
              return `<button type="button" class="obs-file-item ${isAct ? 'is-active' : ''}" data-ref-pick="${esc(r.file)}" data-ref-card="${esc(r.file)}"${isAct ? ' aria-current="true"' : ''} title="${esc(label)}">
                <svg class="obs-file-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
                </svg>
                <span class="obs-file-name">
                  <span class="obs-file-code" style="--note-dot:${esc(r.color)}">${esc(r.code || '')}</span>
                  <span class="obs-file-title">${esc(r.title)}</span>
                </span>
                ${isMaint ? '<span class="obs-file-tag">Maint.</span>' : ''}
              </button>`;
            }).join('')}
          </div>
        </details>
      `)
      .join('');

    const mobileChipsHtml = filteredRefs.map((r) => {
      const isAct = r.file === selectedRefFile;
      return `<button type="button" class="ref-mobile-chip ${isAct ? 'is-active' : ''}" data-ref-pick="${esc(r.file)}" style="--chip-color:${esc(r.color)}">
        <span class="exp-course-dot" aria-hidden="true"></span>
        <strong>${esc(r.code || r.title)}</strong>
      </button>`;
    }).join('');

    root.innerHTML = `
      <div class="ref-mobile-strip" role="tablist" aria-label="Choose course note">
        ${mobileChipsHtml}
      </div>

      <div class="ref-workbench ${filesOpen ? '' : 'files-collapsed'} ${outlineOpen ? '' : 'outline-collapsed'}" id="ref-workbench">
        <aside class="ref-file-pane" id="ref-hub-sidebar" aria-label="Course notes explorer">
          <div class="ref-pane-head">
            <span class="ref-pane-head-title">Notes</span>
            <div class="ref-pane-head-tools">
              ${semesters.length > 1 ? `<select id="ref-hub-sem-sel" class="ref-mini-select" aria-label="Filter semester">
                <option value="all">All (${refs.length})</option>
                ${semesters.map((s) => `<option value="${esc(s)}" ${selectedRefSemester === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
              </select>` : ''}
              <button type="button" class="runner-icon-btn ref-pane-close-btn" id="ref-toggle-files-inner" title="Collapse file sidebar" aria-label="Collapse file sidebar">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2.5"></rect><line x1="9" y1="4" x2="9" y2="20"></line>
                </svg>
              </button>
            </div>
          </div>
          <div class="ref-pane-search-wrap">
            <input type="search" id="ref-hub-search" class="ref-outline-filter" placeholder="Filter notes…" aria-label="Filter notes">
          </div>
          <div class="ref-file-tree-scroll" id="ref-file-tree-scroll">
            ${fileTreeHtml}
          </div>
        </aside>

        <article class="ref-reader-pane">
          <header class="ref-reader-bar">
            <div class="ref-reader-bar-left">
              <button type="button" class="runner-icon-btn ref-bar-toggle" id="ref-toggle-files-btn" title="Toggle files sidebar" aria-label="Toggle files sidebar" aria-expanded="${filesOpen}">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2.5"></rect><line x1="9" y1="4" x2="9" y2="20"></line>
                </svg>
              </button>
              <div class="ref-breadcrumb" id="ref-pane-title" tabindex="-1">
                <span class="ref-breadcrumb-code" style="--note-dot:${esc(activeEntry?.color || 'var(--accent)')}">${esc(activeEntry?.code || '')}</span>
                <span class="ref-breadcrumb-sep" aria-hidden="true">/</span>
                <strong class="ref-breadcrumb-name">${esc(activeEntry?.title || 'Reference')}</strong>
              </div>
            </div>
            <div class="ref-reader-bar-right">
              <select id="ref-pane-doc-sel" class="ref-bar-select" aria-label="Reference document" hidden></select>
              ${activeEntry?.courseId && !activeMaintLocked ? `<button type="button" class="ghost-btn ref-bar-btn" data-ref-practice="${esc(activeEntry.courseId)}">Practice →</button>` : ''}
              ${!isStaticWeb && activeEntry?.obsidianUri ? `<a class="ghost-btn ref-bar-btn" href="${esc(activeEntry.obsidianUri)}">Obsidian ↗</a>` : ''}
              <button type="button" class="runner-icon-btn ref-bar-toggle" id="ref-toggle-outline-btn" title="Toggle chapter outline" aria-label="Toggle chapter outline" aria-expanded="${outlineOpen}">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line>
                  <line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line>
                </svg>
              </button>
            </div>
          </header>
          <div id="ref-pane-body" class="markdown-body obs-prose"><p class="muted">Loading reference sheet…</p></div>
        </article>

        <aside class="ref-outline-pane" id="ref-outline-pane" aria-label="Chapter and subchapter outline">
          <div class="ref-pane-head">
            <span class="ref-pane-head-title">Outline</span>
            <div class="ref-pane-head-tools">
              <button type="button" class="runner-icon-btn" id="ref-outline-collapse-all" title="Collapse / Expand all chapters" aria-label="Collapse or expand all chapters">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="7 8 12 3 17 8"></polyline><polyline points="7 16 12 21 17 16"></polyline>
                </svg>
              </button>
              <button type="button" class="runner-icon-btn" id="ref-outline-close-btn" title="Close outline" aria-label="Close outline">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2.5"></rect><line x1="15" y1="4" x2="15" y2="20"></line>
                </svg>
              </button>
            </div>
          </div>
          <div class="ref-pane-search-wrap">
            <input type="search" id="ref-outline-search" class="ref-outline-filter" placeholder="Search chapters…" aria-label="Search chapters and subchapters">
          </div>
          <div class="ref-outline-scroll">
            <div id="ref-outline-tree" class="obs-outline-tree"></div>
          </div>
        </aside>
      </div>
      <div id="ref-outline-scrim" class="ref-outline-scrim" hidden></div>
    `;

    const workbench = document.getElementById('ref-workbench');
    const outlinePane = document.getElementById('ref-outline-pane');
    const outlineScrim = document.getElementById('ref-outline-scrim');
    const outlineSearchEl = document.getElementById('ref-outline-search');
    const outlineTreeEl = document.getElementById('ref-outline-tree');
    const isCompactOutlineBp = () => window.matchMedia('(max-width: 1120px)').matches;

    let currentToc = [];
    let activeOutlineHeading = '';
    let allCollapsed = false;
    let activeReaderCtrl = null;
    let currentDocPath = '';

    const setOutlineDrawerMobile = (open) => {
      if (!outlinePane || !outlineScrim) return;
      outlinePane.classList.toggle('is-mobile-open', open);
      outlineScrim.hidden = !open;
    };

    const toggleFilesPane = () => {
      const nextCollapsed = !workbench.classList.contains('files-collapsed');
      workbench.classList.toggle('files-collapsed', nextCollapsed);
      setNotesPanePref(REF_FILES_PREF_KEY, !nextCollapsed);
      document.getElementById('ref-toggle-files-btn')?.setAttribute('aria-expanded', String(!nextCollapsed));
    };

    const toggleOutlinePane = () => {
      if (isCompactOutlineBp()) {
        setOutlineDrawerMobile(!outlinePane.classList.contains('is-mobile-open'));
        return;
      }
      const nextCollapsed = !workbench.classList.contains('outline-collapsed');
      workbench.classList.toggle('outline-collapsed', nextCollapsed);
      setNotesPanePref(REF_OUTLINE_PREF_KEY, !nextCollapsed);
      document.getElementById('ref-toggle-outline-btn')?.setAttribute('aria-expanded', String(!nextCollapsed));
    };

    document.getElementById('ref-toggle-files-btn')?.addEventListener('click', toggleFilesPane);
    document.getElementById('ref-toggle-files-inner')?.addEventListener('click', toggleFilesPane);
    document.getElementById('ref-toggle-outline-btn')?.addEventListener('click', toggleOutlinePane);
    document.getElementById('ref-outline-close-btn')?.addEventListener('click', () => {
      if (isCompactOutlineBp()) setOutlineDrawerMobile(false);
      else toggleOutlinePane();
    });
    outlineScrim?.addEventListener('click', () => setOutlineDrawerMobile(false));

    const paintOutline = () => {
      if (!outlineTreeEl) return;
      outlineTreeEl.innerHTML = window.StudyUI.buildOutlineTreeHtml(currentToc, {
        activeHeading: activeOutlineHeading,
        filter: outlineSearchEl?.value || '',
        collapsedByDefault: allCollapsed,
      });
      outlineTreeEl.querySelectorAll('[data-outline-heading]').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const targetH = btn.dataset.outlineHeading || '';
          activeOutlineHeading = targetH;
          highlightActiveOutline(targetH);
          activeReaderCtrl?.jumpToHeading?.(targetH, true);
          if (isCompactOutlineBp()) setOutlineDrawerMobile(false);
        });
      });
    };

    const highlightActiveOutline = (headingTitle) => {
      if (!outlineTreeEl || !headingTitle) return;
      const cleanT = window.StudyUI.cleanOutlineTitle(headingTitle).toLowerCase();
      outlineTreeEl.querySelectorAll('.obs-outline-link').forEach((btn) => {
        const match = (btn.dataset.outlineHeading || '').toLowerCase() === headingTitle.toLowerCase()
          || window.StudyUI.cleanOutlineTitle(btn.dataset.outlineHeading || '').toLowerCase() === cleanT;
        btn.classList.toggle('is-active', match);
        if (match) {
          let p = btn.parentElement?.closest('details.obs-outline-branch');
          while (p) {
            p.open = true;
            p = p.parentElement?.closest('details.obs-outline-branch');
          }
        }
      });
    };

    document.getElementById('ref-outline-collapse-all')?.addEventListener('click', () => {
      allCollapsed = !allCollapsed;
      outlineTreeEl.querySelectorAll('details.obs-outline-branch').forEach((d) => {
        d.open = !allCollapsed;
      });
    });
    outlineSearchEl?.addEventListener('input', paintOutline);

    const loadReader = async (entry, fileOverride = '', heading = '') => {
      if (!entry) return;
      const targetDoc = fileOverride || entry.file;
      currentDocPath = targetDoc;
      const docSel = document.getElementById('ref-pane-doc-sel');
      const bodyEl = document.getElementById('ref-pane-body');
      const docs = [{ label: 'Main Reference', file: entry.file }, ...(entry.companions || [])];
      docSel.hidden = docs.length <= 1;
      docSel.innerHTML = docs
        .map((d) => `<option value="${esc(d.file)}" ${d.file === targetDoc ? 'selected' : ''}>${esc(d.label)}</option>`)
        .join('');

      bodyEl.innerHTML = '<p class="muted">Loading note…</p>';
      try {
        // Always load the full note markdown for progressive chapter-chunked rendering + full outline scroll-spy
        const res = await fetchReferenceSection(targetDoc, '');
        if (!res.available) {
          bodyEl.innerHTML = `<p class="muted">${esc(res.error || 'Reference unavailable.')}</p>`;
          currentToc = [];
          paintOutline();
          return;
        }
        currentToc = res.toc || [];
        activeOutlineHeading = heading || (currentToc.find((h) => h.level === 2)?.title || '');
        paintOutline();

        activeReaderCtrl = window.StudyUI.renderNoteProgressive(bodyEl, res.markdown || '', {
          scrollRoot: null,
          initialHeading: heading,
          onLinkJump: async (jumpFile, jumpHeading) => {
            const normCur = currentDocPath.replace(/\.md$/i, '').toLowerCase();
            const normTarget = jumpFile.replace(/\.md$/i, '').toLowerCase();
            if (!jumpFile || normTarget === normCur || normCur.endsWith(normTarget)) {
              if (jumpHeading) {
                activeOutlineHeading = jumpHeading;
                highlightActiveOutline(jumpHeading);
                activeReaderCtrl?.jumpToHeading?.(jumpHeading, true);
              } else {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
              return;
            }
            // Jump to a companion document or another subject note
            const found = findPublicReference(jumpFile);
            if (found) {
              selectedRefFile = found.entry.file;
              await renderReferencesHub(found.file, jumpHeading);
            }
          },
          onActiveHeading: (hTitle) => {
            if (hTitle && hTitle !== activeOutlineHeading) {
              activeOutlineHeading = hTitle;
              highlightActiveOutline(hTitle);
            }
          },
        });
      } catch {
        bodyEl.innerHTML = '<p class="muted">Could not load reference content.</p>';
      }

      docSel.onchange = () => loadReader(entry, docSel.value, '');
    };

    const semSel = document.getElementById('ref-hub-sem-sel');
    if (semSel) {
      semSel.onchange = (e) => {
        selectedRefSemester = e.target.value;
        renderReferencesHub();
      };
    }

    document.getElementById('ref-hub-search')?.addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      root.querySelectorAll('[data-ref-card]').forEach((card) => {
        const rf = refs.find((x) => x.file === card.dataset.refCard);
        const hay = `${rf?.code || ''} ${rf?.title || ''} ${(rf?.headings || []).join(' ')}`.toLowerCase();
        card.hidden = !!q && !hay.includes(q);
      });
    });

    root.querySelectorAll('[data-ref-pick]').forEach((card) => {
      card.addEventListener('click', async () => {
        const file = card.dataset.refPick;
        if (file === selectedRefFile) return;
        selectedRefFile = file;
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        await renderReferencesHub();
      });
    });

    root.querySelectorAll('[data-ref-practice]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        navigate('course', { courseId: btn.dataset.refPractice });
      });
    });

    // Community Reference Sheets folder (deduplicated by course_key, generated on-demand via Gemini 4 Hydrogen)
    if (window.StudyCommunity?.enabled) {
      const treeScroll = document.getElementById('ref-file-tree-scroll');
      if (treeScroll) {
        const renderPrivateSheetsFolder = () => {
          const PRIV_KEY = 'study-os-private-sheets-v1';
          const loadPriv = () => {
            try {
              const arr = JSON.parse(localStorage.getItem(PRIV_KEY) || '[]');
              return Array.isArray(arr) ? arr.filter((x) => x && x.id && x.markdown) : [];
            } catch { return []; }
          };
          const privSheets = loadPriv();
          if (!privSheets.length) return;
          const privBox = document.createElement('details');
          privBox.className = 'obs-folder ref-private-folder';
          privBox.open = true;
          privBox.innerHTML = `
            <summary class="obs-folder-head">
              <span class="obs-outline-chev" aria-hidden="true"></span>
              <span>My Private Sheets (${privSheets.length})</span>
            </summary>
            <div class="obs-folder-items" id="ref-private-sheets-list">
              ${privSheets.map((s) => `
                <button type="button" class="obs-file-item ${initialFile === `priv:${s.id}` ? 'is-active' : ''}" data-priv-sheet-id="${esc(s.id)}" title="${esc(`${s.code || 'Notes'} · ${s.title}`)}">
                  <svg class="obs-file-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                  </svg>
                  <span class="obs-file-name">
                    <span class="obs-file-code" style="--note-dot:var(--good)">${esc(s.code || 'PDF')}</span>
                    <span class="obs-file-title">${esc(s.title)}</span>
                  </span>
                </button>
              `).join('')}
            </div>
          `;
          treeScroll.appendChild(privBox);
          const openPriv = (item) => {
            selectedRefFile = `priv:${item.id}`;
            const bodyEl = document.getElementById('ref-pane-body');
            const titleEl = document.getElementById('ref-pane-title');
            const docSel = document.getElementById('ref-pane-doc-sel');
            if (!bodyEl) return;
            if (docSel) docSel.hidden = true;
            if (titleEl) {
              titleEl.innerHTML = `
                <span class="ref-breadcrumb-code" style="--note-dot:var(--good)">${esc(item.code || 'Private')}</span>
                <span class="ref-breadcrumb-sep" aria-hidden="true">/</span>
                <strong class="ref-breadcrumb-name">${esc(item.title)}</strong>
                <span class="badge good" style="margin-left:6px;font-size:11px">Private · Local</span>
                <button type="button" class="ghost-btn" id="ref-priv-delete-btn" style="margin-left:auto;padding:3px 9px;font-size:11.5px">Delete</button>
              `;
              titleEl.querySelector('#ref-priv-delete-btn')?.addEventListener('click', () => {
                const next = loadPriv().filter((x) => x.id !== item.id);
                try { localStorage.setItem(PRIV_KEY, JSON.stringify(next)); } catch {}
                toast('Removed private reference sheet.');
                navigate('references');
              });
            }
            root.querySelectorAll('.obs-file-item').forEach((el) => {
              el.classList.toggle('is-active', el.dataset.privSheetId === item.id);
            });
            const toc = [];
            for (const line of String(item.markdown || '').split('\n')) {
              const m = line.match(/^(#{2,3})\s+(.+)$/);
              if (m) toc.push({ level: m[1].length, title: m[2].trim() });
            }
            currentToc = toc;
            activeOutlineHeading = toc[0]?.title || '';
            paintOutline();
            activeReaderCtrl = window.StudyUI.renderNoteProgressive(bodyEl, item.markdown, {
              scrollRoot: null,
              onActiveHeading: (hTitle) => {
                if (hTitle && hTitle !== activeOutlineHeading) {
                  activeOutlineHeading = hTitle;
                  highlightActiveOutline(hTitle);
                }
              },
            });
          };
          privBox.querySelectorAll('[data-priv-sheet-id]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const found = loadPriv().find((x) => x.id === btn.dataset.privSheetId);
              if (found) {
                window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                openPriv(found);
              }
            });
          });
          if (initialFile && initialFile.startsWith('priv:')) {
            const wantId = initialFile.slice(5);
            const found = privSheets.find((x) => x.id === wantId);
            if (found) openPriv(found);
          }
        };
        renderPrivateSheetsFolder();

        const commBox = document.createElement('details');
        commBox.className = 'obs-folder ref-community-folder';
        commBox.open = true;
        commBox.innerHTML = `
          <summary class="obs-folder-head">
            <span class="obs-outline-chev" aria-hidden="true"></span>
            <span>Community Sheets</span>
            <button type="button" class="obs-mini-add-btn" id="ref-new-comm-sheet-btn" title="Generate a deduplicated Reference Sheet for any university course">+ New</button>
          </summary>
          <div class="obs-folder-items" id="ref-community-sheets-list"><small class="muted" style="padding:4px 8px;display:block">Loading…</small></div>
        `;
        treeScroll.appendChild(commBox);
        commBox.querySelector('#ref-new-comm-sheet-btn').onclick = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          openReferenceSheetDialog();
        };

        const renderCommSheetIntoReader = async (sheetMeta, preloadedSheet = null) => {
          selectedRefFile = `comm:${sheetMeta.courseKey}`;
          const bodyEl = document.getElementById('ref-pane-body');
          const titleEl = document.getElementById('ref-pane-title');
          const docSel = document.getElementById('ref-pane-doc-sel');
          if (!bodyEl) return;
          if (docSel) docSel.hidden = true;
          if (titleEl) {
            const provBits = [];
            if (sheetMeta.status === 'verified') provBits.push(`<span class="badge good" style="font-size:10.5px">${uiIco('check', { size: 11 })} Official Syllabus</span>`);
            if (Array.isArray(sheetMeta.topics) && sheetMeta.topics.length) provBits.push(`<span class="badge" style="font-size:10.5px">${uiIco('check', { size: 11 })} Canvas Modules</span>`);
            titleEl.innerHTML = `
              <span class="ref-breadcrumb-code" style="--note-dot:var(--accent)">${esc(sheetMeta.code || sheetMeta.courseKey)}</span>
              <span class="ref-breadcrumb-sep" aria-hidden="true">/</span>
              <strong class="ref-breadcrumb-name">${esc(sheetMeta.title)}</strong>
              <span class="badge ${sheetMeta.status === 'verified' ? 'good' : ''}" style="margin-left:6px;font-size:11px">${sheetMeta.status === 'verified' ? `${uiIco('star', { size: 11 })} Verified` : esc(sheetMeta.modelLabel || 'Community')}</span>
              ${provBits.join('')}
            `;
          }
          root.querySelectorAll('.obs-file-item').forEach((el) => {
            const active = el.dataset.commSheetKey === sheetMeta.courseKey;
            el.classList.toggle('is-active', active);
          });
          bodyEl.innerHTML = '<p class="muted">Loading community reference sheet…</p>';
          try {
            const full = preloadedSheet?.markdown ? preloadedSheet : await window.StudyCommunity.getReferenceSheet(sheetMeta.courseKey);
            if (!full?.markdown) {
              bodyEl.innerHTML = '<p class="muted">Reference sheet is still generating or unavailable. Try again in a few seconds.</p>';
              return;
            }
            const toc = [];
            for (const line of full.markdown.split('\n')) {
              const m = line.match(/^(#{2,3})\s+(.+)$/);
              if (m) toc.push({ level: m[1].length, title: m[2].trim() });
            }
            currentToc = toc;
            activeOutlineHeading = toc[0]?.title || '';
            paintOutline();
            activeReaderCtrl = window.StudyUI.renderNoteProgressive(bodyEl, full.markdown, {
              scrollRoot: null,
              onActiveHeading: (hTitle) => {
                if (hTitle && hTitle !== activeOutlineHeading) {
                  activeOutlineHeading = hTitle;
                  highlightActiveOutline(hTitle);
                }
              },
            });
          } catch {
            bodyEl.innerHTML = '<p class="muted">Could not load community reference sheet.</p>';
          }
        };

        window.StudyCommunity.listReferenceSheets().then((sheets) => {
          const listEl = commBox.querySelector('#ref-community-sheets-list');
          if (!listEl || !listEl.isConnected) return;
          if (!sheets.length) {
            listEl.innerHTML = `<small class="muted" style="padding:4px 8px;display:block">No community sheets yet — click <b>+ New</b> to generate one for your course.</small>`;
            return;
          }
          listEl.innerHTML = sheets.map((s) => {
            const isActive = initialFile === `comm:${s.courseKey}`;
            return `<button type="button" class="obs-file-item ${isActive ? 'is-active' : ''}" data-comm-sheet-key="${esc(s.courseKey)}" title="${esc(`${s.code} · ${s.title}${s.school ? ` (${s.school})` : ''}`)}">
              <svg class="obs-file-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
              </svg>
              <span class="obs-file-name">
                <span class="obs-file-code" style="--note-dot:var(--accent)">${esc(s.code || s.courseKey)}</span>
                <span class="obs-file-title">${esc(s.title)}</span>
              </span>
              ${s.status === 'verified' ? `<span class="obs-file-tag" aria-label="Verified">${uiIco('star', { size: 11 })}</span>` : ''}
            </button>`;
          }).join('');
          listEl.querySelectorAll('[data-comm-sheet-key]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const found = sheets.find((x) => x.courseKey === btn.dataset.commSheetKey);
              if (found) {
                window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                renderCommSheetIntoReader(found);
              }
            });
          });
          if (initialFile && initialFile.startsWith('comm:')) {
            const wantKey = initialFile.slice(5);
            const match = sheets.find((x) => x.courseKey === wantKey);
            if (match) renderCommSheetIntoReader(match);
          }
        }).catch(() => {});
      }
    }

    // Personal synced curriculum PDFs neatly inside a collapsible Obsidian folder
    if (window.StudyCommunity?.isSignedIn?.() && window.StudyCommunity?.listMaterials) {
      const treeScroll = document.getElementById('ref-file-tree-scroll');
      if (treeScroll) {
        const box = document.createElement('details');
        box.className = 'obs-folder ref-personal-folder';
        box.innerHTML = `
          <summary class="obs-folder-head">
            <span class="obs-outline-chev" aria-hidden="true"></span>
            <span>Personal PDFs</span>
            <button type="button" class="obs-mini-add-btn" id="ref-add-materials-btn" title="Add personal PDFs">+ Add</button>
          </summary>
          <div class="obs-folder-items" id="ref-personal-materials-list"><small class="muted" style="padding:4px 8px;display:block">Loading…</small></div>
        `;
        treeScroll.appendChild(box);
        box.querySelector('#ref-add-materials-btn').onclick = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          openBiSyncHub({ focusMaterials: true });
        };
        window.StudyCommunity.listMaterials().then((res) => {
          const listEl = box.querySelector('#ref-personal-materials-list');
          if (!listEl || !listEl.isConnected) return;
          const items = Array.isArray(res?.items) ? res.items : [];
          if (!items.length) {
            listEl.innerHTML = '<small class="muted" style="padding:4px 8px;display:block">No personal PDFs yet.</small>';
            return;
          }
          box.open = true;
          listEl.innerHTML = items.map((m) => `
            <button type="button" class="obs-file-item" data-open-mat="${esc(m.id)}" data-mat-title="${esc(m.title)}" title="${esc(m.title)}">
              <span class="obs-file-name">
                ${m.courseCode ? `<span class="obs-file-code">${esc(m.courseCode)}</span>` : ''}
                <span class="obs-file-title">${esc(m.title)}</span>
              </span>
            </button>
          `).join('');
          listEl.querySelectorAll('[data-open-mat]').forEach((btn) => {
            btn.onclick = async () => {
              btn.disabled = true;
              try {
                await window.StudyCommunity.openMaterial(btn.dataset.openMat, btn.dataset.matTitle);
              } catch (err) {
                toast(err?.message || 'Could not open file.');
              } finally {
                btn.disabled = false;
              }
            };
          });
        }).catch(() => {
          const listEl = box.querySelector('#ref-personal-materials-list');
          if (listEl) listEl.innerHTML = '<small class="muted" style="padding:4px 8px;display:block">Could not load PDFs.</small>';
        });
      }
    }

    if (!String(initialFile || '').startsWith('comm:')) {
      await loadReader(activeEntry, initialFile, initialHeading);
    }
  }

  // ---------------------------------------------------------------------------
  // VIEW 6: SCHEDULE STUDIO (TimeEdit .ics + Work Hours Auto-Adjuster + Any-LLM Importer)
  // ---------------------------------------------------------------------------
  // computeClientStudyEstimate, parseHmToMins, minsToHm, deriveSleepWindow delegated to window.StudyCore (js/core/schedule.js)

  function parseClientSchedulePayload(rawText) {
    let cleaned = String(rawText || '').trim();
    if (!cleaned) throw new Error('Paste JSON or .ics output first.');
    const fence = cleaned.match(/```(?:json|ics|icalendar|calendar)?\s*([\s\S]+?)```/i);
    if (fence) cleaned = fence[1].trim();

    // Parse .ics client-side if in Hosted Static Mode
    if (/BEGIN:V(?:CALENDAR|EVENT)/i.test(cleaned)) {
      const unfolded = cleaned.replace(/\r\n[ \t]/g, '').split(/\r?\n/);
      const out = [];
      let cur = null;
      for (const line of unfolded) {
        if (line.trim() === 'BEGIN:VEVENT') cur = {};
        else if (line.trim() === 'END:VEVENT' && cur?.DTSTART && cur?.SUMMARY) {
          const toIso = (s) => {
            const m = s.match(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)/);
            if (!m) return null;
            return m[7] ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
          };
          const sIso = toIso(cur.DTSTART);
          const eIso = toIso(cur.DTEND || cur.DTSTART);
          if (sIso) {
            const sd = new Date(sIso);
            const ed = eIso ? new Date(eIso) : new Date(sd.getTime() + 50 * 60000);
            const dur = Math.max(15, Math.round((ed - sd) / 60000));
            const matchCourse = (boot.catalog || []).find((c) =>
              cur.SUMMARY.toLowerCase().includes((c.code || '').toLowerCase()) ||
              cur.SUMMARY.toLowerCase().includes((c.shortTitle || '').toLowerCase())
            );
            out.push({
              eventId: `web-ics-${out.length + 1}`,
              summary: cur.SUMMARY,
              date: sd.toISOString().slice(0, 10),
              startIso: sd.toISOString(),
              endIso: ed.toISOString(),
              startLabel: sd.toTimeString().slice(0, 5),
              endLabel: ed.toTimeString().slice(0, 5),
              focusMinutes: dur,
              attemptBudgetMinutes: Math.round(dur * 0.85),
              courseId: matchCourse?.courseId || boot.catalog[0]?.courseId || '',
              blockKind: 'study_block',
              timingState: 'upcoming',
            });
          }
          cur = null;
        } else if (cur && line.includes(':')) {
          const [k, ...rest] = line.split(':');
          cur[k.split(';')[0].toUpperCase()] = rest.join(':').trim();
        }
      }
      if (!out.length) throw new Error('No valid VEVENT items found in .ics text.');
      return out;
    }

    const firstIdx = [cleaned.indexOf('{'), cleaned.indexOf('[')].filter((i) => i >= 0).sort((a, b) => a - b)[0];
    if (firstIdx > 0) cleaned = cleaned.slice(firstIdx);
    const parsed = JSON.parse(cleaned);
    const arr = Array.isArray(parsed) ? parsed : parsed.blocks || parsed.events || [];
    if (!arr.length) throw new Error('JSON must contain a non-empty "blocks" array.');
    return arr.map((b, idx) => {
      const sIso = b.start?.includes('T') ? b.start : `${b.date}T${b.startTime || b.start || '09:00'}:00`;
      const sd = new Date(sIso);
      const duration = Number(b.durationMinutes || b.focusMinutes || 50);
      const ed = b.end?.includes('T') ? new Date(b.end) : b.endTime
        ? new Date(`${b.date}T${b.endTime}:00`)
        : new Date(sd.getTime() + duration * 60000);
      const dur = Math.round((ed - sd) / 60000);
      if (!Number.isFinite(dur) || dur <= 0) throw new Error('Choose a valid end time after the start time.');
      return {
        eventId: b.id || `web-llm-${idx + 1}`,
        summary: b.title || b.summary || `Study Block ${idx + 1}`,
        date: sd.toISOString().slice(0, 10),
        startIso: sd.toISOString(),
        endIso: ed.toISOString(),
        startLabel: sd.toTimeString().slice(0, 5),
        endLabel: ed.toTimeString().slice(0, 5),
        focusMinutes: dur,
        attemptBudgetMinutes: Math.round(dur * 0.85),
        courseId: b.courseId || boot.catalog[0]?.courseId || '',
        topicIds: b.topicIds || [],
        blockKind: b.blockType === 'lecture' ? 'class_session' : 'study_block',
        timingState: 'upcoming',
      };
    });
  }

  function buildUniversalLlmSchedulePrompt(prefs, customNotes = '') {
    const todayIso = new Date().toISOString().slice(0, 10);
    const coursesTxt = (boot.catalog || [])
      .map((c) => {
        const cp = boot.analytics?.courseProgress?.[c.courseId] || {};
        return `- courseId: "${c.courseId}" | ${c.code} · ${c.title} | Exam: ${c.examInfo?.date || 'TBD'} | Done: ${cp.done || 0}/${c.questionCount} | Deep/Applied/Light Qs: ${c.highDlpfcCount || 0}/${c.medDlpfcCount || 0}/${c.lowDlpfcCount || 0}`;
      })
      .join('\n');

    const fixedClasses = (boot.calendar?.blocks || [])
      .filter((b) => b.blockKind === 'class_session' || b.blockKind === 'exam')
      .slice(0, 20)
      .map((b) => `- ${b.date} ${b.startLabel}-${b.endLabel}: ${b.summary}`)
      .join('\n');

    const est = computeClientStudyEstimate(prefs.weeklyWorkHours || 0, 8, boot.catalog.length || 4);
    const targetH = prefs.autoAdjustStudy !== false ? est.recommendedStudyHours : prefs.targetStudyHours || 25;

    return [
      `Design an optimal, sustainable 7-day circadian focus study schedule starting ${todayIso} in Universal Study-OS Calendar JSON format.`,
      '',
      'STUDENT CONSTRAINTS & DAILY FOCUS RULES:',
      `- Part-time job hours/week: ${prefs.weeklyWorkHours || 0}h -> Target self-study budget: ~${targetH}h/week`,
      `- Wake up at ${prefs.wakeTime} and go to bed at ${prefs.bedTime}. Leave 30 minutes at each end of the awake window. Use ${prefs.blockMinutes || 50}m focus / ${prefs.breakMinutes || 10}m off-screen break.`,
      '- Deep Focus peak window (wake +30m to wake +7h, max 4.5h/day cap): schedule heavy synthesis, proofs, coding & financial cases and prefix summaries with "[Deep Focus]".',
      '- Applied mid-day window (wake +7h to wake +11h): schedule procedural drills & standard calculations and prefix summaries with "[Applied]".',
      '- Light Review evening wind-down (wake +11h to bedtime -30m): schedule conceptual recall MCQs & spaced-repetition reviews and prefix summaries with "[Light Review]".',
      customNotes ? `- Personal constraints / shifts / preferences: ${customNotes}` : '',
      '',
      'ACTIVE COURSES (use exact courseId strings):',
      coursesTxt || '- courseId: "demo-101" | Demo Course',
      '',
      fixedClasses ? `FIXED LECTURES / TIMETABLE TO SCHEDULE AROUND:\n${fixedClasses}\n` : '',
      'OUTPUT ONLY VALID JSON MATCHING THIS EXACT SCHEMA (no prose outside the JSON code block):',
      '```json',
      '{',
      '  "format": "study-os-schedule-v1",',
      '  "blocks": [',
      '    {',
      `      "date": "${todayIso}",`,
      '      "startTime": "09:00",',
      '      "endTime": "09:50",',
      `      "courseId": "${boot.catalog[0]?.courseId || 'demo-101'}",`,
      '      "title": "Hard Deep Problem Block (50/10)",',
      '      "profile": "learning"',
      '    }',
      '  ]',
      '}',
      '```',
    ]
      .filter(Boolean)
      .join('\n');
  }

  function formatRelativePostAge(iso) {
    const ts = Date.parse(iso || '');
    if (!Number.isFinite(ts)) return '';
    const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
    if (diffMin < 2) return tr('just now', 'akkurat nå');
    if (diffMin < 60) return tr(`${diffMin}m ago`, `for ${diffMin}m siden`);
    const hrs = Math.floor(diffMin / 60);
    if (hrs < 24) return tr(`${hrs}h ago`, `for ${hrs}t siden`);
    const days = Math.floor(hrs / 24);
    if (days < 7) return tr(`${days}d ago`, `for ${days}d siden`);
    return new Date(ts).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' });
  }

  function renderEdFeedInto(container, opts = {}) {
    if (!container) return 0;
    const snap = loadWebState().edSnapshot || null;
    const rawThreads = Array.isArray(snap?.threads) ? snap.threads : [];
    const normCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9ÆØÅ]/g, '');
    const filterCode = opts.courseCode ? normCode(opts.courseCode) : '';
    const allThreads = filterCode
      ? rawThreads.filter((t) => normCode(t.courseCode || t.courseName) === filterCode || normCode(t.courseName).includes(filterCode))
      : rawThreads;
    if (!allThreads.length) {
      if (opts.emptyHint && !filterCode) {
        container.innerHTML = `<p class="muted ed-feed-empty-hint">${esc(opts.emptyHint)}</p>`;
      } else {
        container.innerHTML = '';
      }
      return 0;
    }

    const courses = [...new Map(
      allThreads.map((t) => [t.courseId || t.courseCode || t.courseName, {
        key: t.courseId || t.courseCode || t.courseName,
        label: t.courseCode || t.courseName || 'Ed',
      }])
    ).values()];

    let activeCourse = 'all';
    let answeredOnly = false;
    let searchTerm = '';
    const baseLimit = Math.max(2, Number(opts.limit) || 3);
    let visibleLimit = baseLimit;
    let isExpanderOpen = Boolean(opts.defaultOpen);
    const expandedThreads = new Set();
    const title = opts.title || 'Ed Discussion';

    const paint = () => {
      const q = searchTerm.trim().toLowerCase();
      const filtered = allThreads.filter((t) => {
        if (activeCourse !== 'all' && (t.courseId || t.courseCode || t.courseName) !== activeCourse) return false;
        if (answeredOnly && !t.isAnswered && !(Array.isArray(t.replies) && t.replies.length > 0)) return false;
        if (q) {
          const replyHay = Array.isArray(t.replies) ? t.replies.map((r) => `${r.author || ''} ${r.text || ''}`).join(' ') : '';
          const hay = `${t.title || ''} ${t.snippet || ''} ${t.category || ''} ${t.author || ''} ${t.courseCode || ''} ${replyHay}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const visible = filtered.slice(0, visibleLimit);
      const remainingCount = Math.max(0, filtered.length - visible.length);
      const syncedAgo = formatRelativePostAge(snap?.syncedAt);
      const hasAnyAnswered = allThreads.some((t) => t.isAnswered || (Array.isArray(t.replies) && t.replies.length > 0));
      const latestPreview = allThreads[0]?.title ? String(allThreads[0].title).trim().slice(0, 68) : '';

      const renderReplyItem = (r) => {
        const rAge = formatRelativePostAge(r.createdAt);
        const isOfficial = Boolean(r.isStaff || r.isEndorsed);
        const roleBadge = r.isEndorsed && r.isStaff
          ? `<span class="badge good">${uiIco('star', { size: 11 })} Staff · Endorsed</span>`
          : r.isStaff
          ? `<span class="badge good">${uiIco('star', { size: 11 })} Staff Answer</span>`
          : r.isEndorsed
          ? `<span class="badge good">${uiIco('check', { size: 11 })} Endorsed Answer</span>`
          : r.isAnswer
          ? '<span class="badge">Answer</span>'
          : '<span class="topic-mini-chip">Comment</span>';
        return `<div class="ed-reply-item ${isOfficial ? 'is-official' : ''} ${r.isNested ? 'is-nested' : ''}">
          <div class="ed-reply-head">
            <div class="ed-feed-tags">
              ${roleBadge}
              <strong class="ed-reply-author">${esc(r.author || 'Anonymous')}</strong>
              ${r.votes > 0 ? `<small class="muted">▲ ${r.votes}</small>` : ''}
            </div>
            ${rAge ? `<small class="muted">${esc(rAge)}</small>` : ''}
          </div>
          <div class="ed-reply-body">${esc(r.text || '')}</div>
        </div>`;
      };

      const filterBarHtml = (hasAnyAnswered || courses.length > 1)
        ? `<div class="ed-feed-pills" role="tablist" aria-label="Filter Ed posts" style="margin-bottom:8px">
            ${hasAnyAnswered ? `<button type="button" class="ed-filter-pill ${answeredOnly ? 'active' : ''}" data-ed-answered-toggle="1">Answered</button>` : ''}
            ${courses.length > 1 ? `
              <button type="button" class="ed-filter-pill ${activeCourse === 'all' ? 'active' : ''}" data-ed-feed-course="all">All</button>
              ${courses.slice(0, 6).map((c) => `
                <button type="button" class="ed-filter-pill ${activeCourse === c.key ? 'active' : ''}" data-ed-feed-course="${esc(c.key)}">${esc(c.label)}</button>
              `).join('')}` : ''}
          </div>`
        : '';

      const innerFeedHtml = `
        <div class="ed-feed-wrap">
          ${opts.collapsible ? filterBarHtml : `
          <div class="row-between ed-feed-head">
            <div class="row-actions" style="gap:7px;flex-wrap:wrap">
              <h3 class="ed-feed-title">${esc(title)}</h3>
              <span class="badge">${filtered.length} post${filtered.length === 1 ? '' : 's'}</span>
              ${syncedAgo ? `<small class="muted">Synced ${esc(syncedAgo)}</small>` : ''}
            </div>
            ${filterBarHtml}
          </div>`}
          ${allThreads.length >= 4 ? `
            <div class="ed-feed-search-row">
              <input type="search" class="ed-feed-search-input" data-ed-feed-search placeholder="Search Ed posts &amp; replies…" value="${esc(searchTerm)}" aria-label="Search Ed Discussion posts and replies" />
            </div>` : ''}
          <div class="ed-feed-list">
            ${visible.length ? visible.map((t, idx) => {
              const tKey = `${t.courseId || ''}:${t.id || idx}`;
              const snippet = String(t.snippet || '').trim();
              const isLong = snippet.length > 140 || snippet.split('\n').length > 2;
              const replies = Array.isArray(t.replies) ? t.replies : [];
              const replyTotal = Math.max(replies.length, Number(t.replyCount) || 0);
              const isOpen = expandedThreads.has(tKey);
              const topOfficial = replies.find((r) => r.isStaff || r.isEndorsed) || replies[0] || null;
              const safeUrl = /^https:\/\/(?:(?:eu|us|au)\.)?edstem\.org\/courses\/\d+\/discussion\/\d+$/.test(t.url || '')
                ? t.url
                : `https://${/^(?:(?:eu|us|au)\.)?edstem\.org$/.test(t.host || '') ? t.host : 'eu.edstem.org'}/courses/${encodeURIComponent(t.courseId || '')}/discussion/${encodeURIComponent(t.id || '')}`;
              const age = formatRelativePostAge(t.updatedAt || t.createdAt);
              const replyBtnLabel = replies.length
                ? (isOpen
                  ? `Hide repl${replies.length === 1 ? 'y' : 'ies'} ▴`
                  : (topOfficial && (topOfficial.isStaff || topOfficial.isEndorsed)
                    ? `Staff answer (${replies.length}) ▾`
                    : `${replies.length} repl${replies.length === 1 ? 'y' : 'ies'} ▾`))
                : (replyTotal > 0 ? (isOpen ? 'Hide ▴' : `${replyTotal} repl${replyTotal === 1 ? 'y' : 'ies'} ▾`) : '');
              return `
                <article class="ed-feed-item ed-feed-compact ${t.isPinned || t.type === 'announcement' ? 'is-pinned' : ''} ${isOpen ? 'is-expanded' : ''}">
                  <div class="ed-feed-meta">
                    <div class="ed-feed-tags">
                      ${t.courseCode || t.courseName ? `<span class="course-code-pill">${esc(t.courseCode || t.courseName)}</span>` : ''}
                      ${t.isPinned ? '<span class="badge live">Pinned</span>' : ''}
                      ${t.type === 'announcement' ? '<span class="badge live">Announcement</span>' : ''}
                      ${t.isStaff && t.type !== 'announcement' ? '<span class="badge">Staff</span>' : ''}
                      ${t.isAnswered ? '<span class="badge good">Answered</span>' : ''}
                      ${t.category ? `<span class="topic-mini-chip">${esc(t.category)}</span>` : ''}
                    </div>
                    <small class="muted ed-feed-age">${t.number ? `#${t.number} · ` : ''}${esc(age)}</small>
                  </div>
                  <a class="ed-feed-post-title" href="${esc(safeUrl)}" target="_blank" rel="noopener">${esc(t.title)}</a>
                  ${snippet ? `<div class="ed-feed-snippet ${isLong && !isOpen ? 'is-clamped' : ''}" data-ed-snippet="${idx}">${esc(snippet)}</div>` : ''}
                  ${!isOpen && topOfficial ? `
                    <button type="button" class="ed-reply-preview-btn" data-ed-replies-toggle="${esc(tKey)}" title="Click to read full reply thread">
                      <span class="ed-reply-preview-tag">${topOfficial.isStaff ? `${uiIco('star', { size: 11 })} Staff` : topOfficial.isEndorsed ? `${uiIco('check', { size: 11 })} Endorsed` : 'Reply'}</span>
                      <span class="ed-reply-preview-text"><strong>${esc(topOfficial.author || 'Anonymous')}:</strong> ${esc(topOfficial.text.replace(/\s+/g, ' ').slice(0, 125))}${topOfficial.text.length > 125 ? '…' : ''}</span>
                    </button>` : ''}
                  ${isOpen ? `
                    <div class="ed-replies-panel">
                      ${replies.length
                        ? replies.map(renderReplyItem).join('')
                        : `<div class="ed-reply-sync-hint">
                            <span>Replies for this post haven't been pulled yet. Reload <strong>Study-OS Sync</strong> and click <strong>Sync again</strong> to load inline replies, or open on Ed.</span>
                            <a class="link-btn" href="${esc(safeUrl)}" target="_blank" rel="noopener">Open in Ed ↗</a>
                          </div>`}
                    </div>` : ''}
                  <div class="ed-feed-foot">
                    <small class="muted">
                      ${t.author ? `${esc(t.author)} · ` : ''}${replyTotal} repl${replyTotal === 1 ? 'y' : 'ies'}
                    </small>
                    <div class="row-actions" style="gap:10px;flex-wrap:wrap">
                      ${replyBtnLabel ? `<button type="button" class="link-btn ed-replies-toggle-btn" data-ed-replies-toggle="${esc(tKey)}">${esc(replyBtnLabel)}</button>` : ''}
                      ${isLong && !replyBtnLabel ? `<button type="button" class="link-btn ed-feed-more-btn" data-ed-expand="${idx}">Read more</button>` : ''}
                      ${window.StudyAiTutor ? `<button type="button" class="link-btn" data-ed-ask-ai="${idx}">Ask Adamlite</button>` : ''}
                      <a class="link-btn" href="${esc(safeUrl)}" target="_blank" rel="noopener">Open in Ed ↗</a>
                    </div>
                  </div>
                </article>`;
            }).join('') : '<p class="muted" style="margin:6px 0;font-size:12.5px">No matching Ed posts.</p>'}
          </div>
          ${filtered.length > baseLimit ? `
            <div class="ed-feed-toggle-row" style="gap:8px">
              ${remainingCount > 0 ? `<button type="button" class="ghost-btn" id="btn-ed-feed-more" style="padding:5px 12px;font-size:12px">Show ${Math.min(5, remainingCount)} more (${remainingCount} left)</button>` : ''}
              ${visible.length > baseLimit ? `<button type="button" class="ghost-btn" id="btn-ed-feed-less" style="padding:5px 12px;font-size:12px">Show fewer</button>` : ''}
            </div>` : ''}
        </div>`;

      container.innerHTML = opts.collapsible
        ? `<details class="ed-expander-card" ${isExpanderOpen ? 'open' : ''}>
            <summary class="ed-expander-summary">
              <span class="ed-expander-left">
                <strong>${esc(title)}</strong>
                <span class="badge">${filtered.length} post${filtered.length === 1 ? '' : 's'}</span>
                ${syncedAgo ? `<small class="muted">Synced ${esc(syncedAgo)}</small>` : ''}
              </span>
              ${latestPreview ? `<span class="ed-expander-preview muted">${esc(latestPreview)}</span>` : ''}
            </summary>
            <div class="ed-expander-body">${innerFeedHtml}</div>
          </details>`
        : innerFeedHtml;

      const detEl = container.querySelector('details.ed-expander-card');
      detEl?.addEventListener('toggle', () => {
        isExpanderOpen = detEl.open;
        if (detEl.open) {
          try { window.StudyWebTelemetry?.track?.('feature_use', 'ed_feed:open'); } catch {}
        }
      });

      container.querySelectorAll('[data-ed-feed-course]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeCourse = btn.dataset.edFeedCourse || 'all';
          visibleLimit = baseLimit;
          paint();
        });
      });
      container.querySelector('[data-ed-answered-toggle]')?.addEventListener('click', () => {
        answeredOnly = !answeredOnly;
        visibleLimit = baseLimit;
        paint();
      });
      const searchEl = container.querySelector('[data-ed-feed-search]');
      if (searchEl) {
        searchEl.addEventListener('input', () => {
          const pos = searchEl.selectionStart;
          searchTerm = searchEl.value;
          visibleLimit = baseLimit;
          paint();
          const nextSearch = container.querySelector('[data-ed-feed-search]');
          if (nextSearch) {
            nextSearch.focus();
            try { nextSearch.setSelectionRange(pos, pos); } catch {}
          }
        });
      }
      container.querySelectorAll('[data-ed-replies-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const k = btn.dataset.edRepliesToggle;
          if (!k) return;
          if (expandedThreads.has(k)) expandedThreads.delete(k);
          else expandedThreads.add(k);
          paint();
        });
      });
      container.querySelectorAll('[data-ed-ask-ai]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const t = visible[Number(btn.dataset.edAskAi)];
          if (!t || !window.StudyAiTutor) return;
          const repText = (Array.isArray(t.replies) ? t.replies : [])
            .slice(0, 4)
            .map((r) => `${r.isStaff ? '[Staff] ' : ''}${r.author || 'Anonymous'}: ${r.text}`)
            .join('\n\n');
          window.StudyAiTutor.openForCourse?.({
            code: t.courseCode || 'Ed',
            title: `${t.title || 'Ed Thread'}`,
            topics: [`Ed Discussion #${t.number || ''} (${t.courseName || t.courseCode || 'Course'})`, `Question: ${t.snippet || ''}`, ...(repText ? [`Replies:\n${repText}`] : [])],
          });
        });
      });
      container.querySelectorAll('[data-ed-expand]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const snip = container.querySelector(`[data-ed-snippet="${btn.dataset.edExpand}"]`);
          if (!snip) return;
          const expanded = !snip.classList.toggle('is-clamped');
          btn.textContent = expanded ? 'Show less' : 'Read more';
        });
      });
      container.querySelector('#btn-ed-feed-more')?.addEventListener('click', () => {
        visibleLimit += 5;
        paint();
      });
      container.querySelector('#btn-ed-feed-less')?.addEventListener('click', () => {
        visibleLimit = baseLimit;
        paint();
      });
    };

    paint();
    return allThreads.length;
  }

  function renderScheduleStudio() {
    const root = document.getElementById('schedule-studio-root');
    const cfg = boot.scheduleConfig || {};
    const wsNow = loadWebState();
    const personalCanvas = isStaticWeb ? wsNow.canvasSnapshot : null;
    const personalEd = wsNow.edSnapshot || null;
    const personalPortal = wsNow.portalSnapshot || null;
    const portalEvents = Array.isArray(personalPortal?.events) ? personalPortal.events : [];
    const portalDeadlines = Array.isArray(personalPortal?.deadlines) ? personalPortal.deadlines : [];
    const portalCourses = Array.isArray(personalPortal?.courses) ? personalPortal.courses : [];
    const portalExamLinks = Array.isArray(personalPortal?.pastExamLinks) ? personalPortal.pastExamLinks : [];
    const hasPortalData = portalEvents.length > 0 || portalDeadlines.length > 0 || portalCourses.length > 0 || portalExamLinks.length > 0;
    const edThreads = Array.isArray(personalEd?.threads) ? personalEd.threads : [];
    const snapOrigin = safeCanvasOrigin(personalCanvas?.canvasOrigin || personalCanvas?.courses?.[0]?.url || '');
    const validCanvasId = id => /^[1-9][0-9]{0,19}$/.test(id || '');
    const due = (personalCanvas?.courses || []).filter(course => validCanvasId(course.id)).flatMap(course => {
      const cOrigin = typeof course.url === 'string' && course.url.startsWith('https://')
        ? safeCanvasOrigin(course.url)
        : snapOrigin;
      return (course.assignments || [])
        .filter(task => validCanvasId(task.id) && Date.parse(task.dueAt) >= Date.now())
        .map(task => ({
          ...task,
          course: course.name,
          courseCode: course.code || '',
          courseExamFormat: course.examFormat || course.examInfo || null,
          courseOrigin: cOrigin,
          url: typeof task.url === 'string' && task.url.startsWith('https://')
            ? task.url
            : `${cOrigin}/courses/${course.id}/assignments/${task.id}`,
        }));
    }).sort((a, b) => a.dueAt.localeCompare(b.dueAt)).slice(0, 15);
    const schedCatalogByCode = new Map();
    for (const c of boot.catalog || []) {
      const nc = normCourseCodeSafe(c.code);
      if (nc && !schedCatalogByCode.has(nc)) schedCatalogByCode.set(nc, c);
    }
    const schedCommByCode = new Map();
    for (const cc of cachedCommunityCourses || []) {
      const nc = normCourseCodeSafe(cc?.code);
      if (nc && !schedCommByCode.has(nc)) schedCommByCode.set(nc, cc);
    }
    const schedSchoolInst = resolveDbhInstForSchool(personalCanvas?.school || '', snapOrigin) || '8241';
    const schedIsExamText = (txt) => /\b(?:exam|eksamen|hjemmeeksamen|skoleeksamen|take[- ]?home|portfolio|mappe(?:vurdering|eksamen)?|oral|muntlig|midterm|delprøve|semesteroppgave|term\s*paper|wiseflow)\b/i.test(String(txt || ''));
    const resolveScheduleExamPillHtml = ({ code = '', title = '', courseObj = null, directFormat = null, courseFormat = null, school = '', origin = '', requireExamHint = false } = {}) => {
      const hasDirect = Boolean(directFormat && typeof directFormat === 'object');
      if (requireExamHint && !hasDirect && !schedIsExamText(title)) return '';
      const rawCode = String(code || '').trim()
        || String(title || '').match(/\b([A-ZÆØÅ]{2,5}\s?\d{3,4}[A-Z]?)\b/)?.[1]
        || '';
      const nc = normCourseCodeSafe(rawCode);
      const cat = courseObj || (nc && schedCatalogByCode.get(nc)) || null;
      const comm = (nc && schedCommByCode.get(nc)) || null;
      const inst = resolveDbhInstForSchool(school || personalCanvas?.school || '', origin || snapOrigin) || schedSchoolInst;
      const dbhFallback = cat?.courseId === 'math-2588' ? 'EBA1180' : '';
      const dbh = (rawCode || dbhFallback)
        ? (window.StudyMajorTracks?.getDbhEntry?.(rawCode || cat?.code || '', inst, dbhFallback) || null)
        : null;
      const titleFallback = title && schedIsExamText(title) ? { format: title } : null;
      const fmt = resolveExamFormatPill(
        directFormat || courseFormat || cat?.examInfo || comm?.examFormat || null,
        dbh?.examFormat || titleFallback
      );
      return renderExamFormatPillHtml(fmt, { compact: true });
    };
    let suggestCourses = true;
    try { suggestCourses = localStorage.getItem('study-os-course-suggestions') !== 'off'; } catch {}
    const prefs = {
      timeeditUrl: '',
      weeklyWorkHours: 0,
      autoAdjustStudy: true,
      targetStudyHours: 28,
      dayStartHour: 8,
      dayEndHour: 19,
      blockMinutes: 50,
      breakMinutes: 10,
      restDays: [6],
      courseWeights: {},
      customNotes: '',
      ...(cfg.prefs || {}),
    };
    prefs.wakeTime ||= `${String(Math.max(5, (prefs.dayStartHour || 8) - 1)).padStart(2, '0')}:30`;
    const sleepWin = deriveSleepWindow(prefs.wakeTime, 8);
    prefs.bedTime = sleepWin.bedTime;

    const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const fixedUpcoming = (boot.calendar?.blocks || [])
      .filter((b) => (b.blockKind === 'class_session' || b.blockKind === 'exam') && getBlockEffectiveState(b).timingState !== 'past');
    const classBlocksCount = (boot.calendar?.blocks || []).filter((b) => b.blockKind === 'class_session').length;
    const approxWeeklyClassH = classBlocksCount ? Math.max(2, Math.round((classBlocksCount * 1.75) / 2)) : 8;
    const est = cfg.estimate || computeClientStudyEstimate(prefs.weeklyWorkHours, approxWeeklyClassH, boot.catalog.length || 4);
    const isHydrogenPlan = cfg.enabled && cfg.source === 'gemini_hydrogen_schedule';
    const aiSummary = typeof cfg.aiSummary === 'string' ? cfg.aiSummary : (wsNow.customSchedule?.aiSummary || '');
    const aiModelLabel = typeof cfg.modelLabel === 'string' ? cfg.modelLabel : (wsNow.customSchedule?.modelLabel || 'Gemini 4 Hydrogen');

    const syncStatusPill = classBlocksCount > 0
      ? `<span class="badge good">TimeEdit synced · ${classBlocksCount} class${classBlocksCount === 1 ? '' : 'es'}</span>`
      : isHydrogenPlan
      ? `<span class="badge live">${esc(aiModelLabel)} plan</span>`
      : cfg.source === 'calendar_plan_import'
      ? '<span class="badge">Imported .ics plan</span>'
      : '<span class="badge">Default timetable</span>';

    const nowSchedMs = Date.now();
    const courseWeightRows = [...(boot.catalog || [])]
      .sort((a, b) => compareCoursesByExamLifecycle(a, b, nowSchedMs))
      .map((c) => {
        const lc = getExamLifecycle(c.examInfo, nowSchedMs);
        const isDone = lc.status === 'completed';
        const savedW = prefs.courseWeights?.[c.courseId];
        const w = savedW !== undefined ? Number(savedW) : (isDone ? 0 : 1.0);
        return `
          <label class="field-label" style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:6px">
            <span><strong>${esc(c.code)}</strong> · ${esc(c.shortTitle)}${isDone ? ' <span class="badge good" style="font-size:10.5px;padding:1px 6px;margin-left:4px">Exam done</span>' : ''}</span>
            <select data-course-weight="${esc(c.courseId)}" style="width:155px;padding:5px 8px;font-size:12.5px">
              <option value="0" ${w === 0 ? 'selected' : ''}>0× Skip (done)</option>
              <option value="0.5" ${w === 0.5 ? 'selected' : ''}>0.5× Light</option>
              <option value="1" ${w === 1 ? 'selected' : ''}>1.0× Balanced</option>
              <option value="1.5" ${w === 1.5 ? 'selected' : ''}>1.5× High Priority</option>
              <option value="2" ${w === 2 ? 'selected' : ''}>2.0× Exam Sprint</option>
            </select>
          </label>`;
      })
      .join('');

    const qState = getScheduledQueueState();
    const activeRows = [
      ...qState.debtBlocks,
      ...[...qState.liveBlocks, ...qState.upcomingBlocks, ...fixedUpcoming].sort(
        (a, b) => Date.parse(a.startIso || '') - Date.parse(b.startIso || '')
      ),
    ].slice(0, 32);
    const doneRows = qState.completedBlocks.slice(0, 15);
    const hasStudyBlocks = qState.queue.length > 0;
    const nextStudyBlock = qState.queue[0] || null;
    const nextStudyMeta = nextStudyBlock ? describeScheduledBlock(nextStudyBlock) : null;
    const hasUpdates = due.length > 0 || edThreads.length > 0 || hasPortalData;

    const plannerFormInnerHtml = `
        <p class="muted" style="margin:0 0 12px;font-size:13px">
          Set your weekly work hours and wake-up time, then generate a realistic 2-week plan around your synced classes — protecting 8h sleep and placing hard problems during peak morning focus.
        </p>
        <div class="sch-core-grid">
          <div class="sch-field-group">
            <label class="field-label sch-slider-label" for="sch-work-h">
              <span>Paid work per week</span>
              <output id="sch-work-output" for="sch-work-h">${Number(prefs.weeklyWorkHours || 0)} h</output>
            </label>
            <input type="range" id="sch-work-h" class="sch-range" min="0" max="45" step="1" value="${Number(prefs.weeklyWorkHours || 0)}">
            <div class="sch-load-hint" id="sch-estimate-box">
              Classes <b>~${est.weeklyClassHours}h</b> · Study <b>${est.recommendedStudyHours}h/wk</b> · Total <b>${est.totalCommittedHours}h/wk</b>
            </div>
          </div>

          <div class="sch-field-group sch-wake-group">
            <label class="field-label" for="sch-wake">
              <span>Wake-up time</span>
              <input type="time" id="sch-wake" required value="${esc(sleepWin.wakeTime)}">
            </label>
            <div class="sch-load-hint" id="sch-sleep-hint">
              8h sleep protected · Bedtime <b>${esc(sleepWin.bedTime)}</b> · Study <b>${esc(sleepWin.studyStart)}–${esc(sleepWin.studyEnd)}</b>
            </div>
          </div>
        </div>

        <label class="field-label sch-notes-field">
          <span>Shifts, workouts or priorities <small class="muted">(optional — used by Gemini 4 Hydrogen)</small></span>
          <input type="text" id="llm-custom-notes" maxlength="500" value="${esc(prefs.customNotes || '')}" placeholder="e.g. Work Tue &amp; Thu 16:00–21:00, gym Mon/Wed 18:00, focus extra on Maths">
        </label>

        <div class="sch-action-bar">
          <button type="button" class="primary-btn" id="btn-hydrogen-sched">${isHydrogenPlan ? 'Update AI Plan (Hydrogen)' : 'Generate AI Plan (Hydrogen)'}</button>
          <button type="button" class="ghost-btn" id="btn-generate-sched">Instant Offline Plan</button>
          <span class="muted sch-plan-status" id="sch-plan-status" role="status"></span>
        </div>

        ${isHydrogenPlan && aiSummary ? `
          <div class="sch-ai-summary">
            <span class="badge good">${esc(aiModelLabel)}</span>
            <span>${esc(aiSummary)}</span>
          </div>` : ''}

        <details class="sch-more-details">
          <summary>More options · Calendar .ics, study blocks &amp; weights</summary>
          <div class="sch-more-body">
            <div class="sch-more-col">
              <h4>Timetable &amp; calendar import</h4>
              <div class="row-actions" style="flex-wrap:wrap;gap:6px;margin-bottom:8px">
                ${isStaticWeb ? `<button type="button" class="ghost-btn" id="btn-pull-ext-timeedit">${cfg.enabled && cfg.source !== 'timeedit_extension_sync' ? 'Pull synced TimeEdit' : 'Import synced TimeEdit'}</button>` : ''}
                ${isStaticWeb ? `<button type="button" class="ghost-btn" id="btn-import-calendar-plan">Import calendar (.ics)</button><input type="file" id="sch-calendar-plan" accept=".ics,text/calendar" hidden>` : ''}
                ${(() => {
                  const sc = getUserSchoolConfig();
                  const primary = sc.name && sc.timetableUrl
                    ? `<a class="ghost-btn" href="${esc(sc.timetableUrl)}" target="_blank" rel="noopener">${esc(sc.timetableLabel)} ↗</a>`
                    : '';
                  return `${primary}<a class="ghost-btn" href="https://cloud.timeedit.net/" target="_blank" rel="noopener">TimeEdit ↗</a><a class="ghost-btn" href="https://tp.educloud.no/" target="_blank" rel="noopener">TP ↗</a>`;
                })()}
              </div>
              <label class="field-label">TimeEdit or TP iCal / .ics link
                <input type="url" id="sch-te-url" value="${esc(prefs.timeeditUrl || '')}" placeholder="https://cloud.timeedit.net/… or https://tp.educloud.no/…" autocomplete="off" autocapitalize="off" spellcheck="false">
              </label>
              <label class="field-label" style="margin-top:6px">Or upload an .ics file
                <input type="file" id="sch-ics-file" accept=".ics,text/calendar" style="font-size:12.5px">
              </label>
              <div class="row-actions" style="flex-wrap:wrap;gap:6px;margin-top:8px">
                <a class="ghost-btn" href="https://calendar.google.com/calendar/r/settings/export" target="_blank" rel="noopener">Google Calendar import ↗</a>
                <a class="ghost-btn" href="https://support.apple.com/guide/calendar/icl1023/mac" target="_blank" rel="noopener">Apple Calendar import ↗</a>
                <a class="ghost-btn" href="https://github.com/shadjosef/study-os/blob/main/docs/canvas-browser-sync.md" target="_blank" rel="noopener">Extension guide ↗</a>
              </div>
            </div>

            <div class="sch-more-col">
              <h4>Fine-tune blocks &amp; weights</h4>
              <div class="sch-finetune-row">
                <label class="field-label" for="sch-study-h" style="flex:1">
                  <span>Study hrs/wk <output id="sch-study-output" for="sch-study-h"></output></span>
                  <input type="range" id="sch-study-h" class="sch-range" min="2" max="45" step="0.5" value="${Number(prefs.targetStudyHours || est.recommendedStudyHours)}" ${prefs.autoAdjustStudy !== false ? 'disabled' : ''}>
                </label>
                <label class="field-label" style="width:128px">Block rhythm
                  <select id="sch-rhythm">
                    <option value="50:10" ${Number(prefs.blockMinutes) === 50 ? 'selected' : ''}>50m / 10m</option>
                    <option value="75:15" ${Number(prefs.blockMinutes) === 75 ? 'selected' : ''}>75m / 15m</option>
                    <option value="40:10" ${Number(prefs.blockMinutes) === 40 ? 'selected' : ''}>40m / 10m</option>
                  </select>
                </label>
              </div>
              <label style="display:inline-flex;align-items:center;gap:8px;margin-top:4px;font-size:12.5px;cursor:pointer">
                <input type="checkbox" id="sch-auto-adjust" ${prefs.autoAdjustStudy !== false ? 'checked' : ''}>
                <span>Auto-adjust study hours from work &amp; lectures</span>
              </label>
              <div style="margin-top:8px">
                <small class="muted" style="font-weight:700">REST / OFF DAYS</small>
                <div class="day-toggle-row">
                  ${dayLabels.map((lbl, idx) => `
                    <label class="day-chip">
                      <input type="checkbox" data-rest-day="${idx}" ${(prefs.restDays || []).includes(idx) ? 'checked' : ''}>
                      ${lbl}
                    </label>`).join('')}
                </div>
              </div>
              ${courseWeightRows ? `<details style="margin-top:10px"><summary style="cursor:pointer;font-size:12.5px;font-weight:600">Per-course weights</summary><div style="margin-top:4px">${courseWeightRows}</div></details>` : ''}
            </div>

            <div class="sch-more-col sch-more-full">
              <h4>Import from ChatGPT or Claude</h4>
              <div class="row-actions" style="flex-wrap:wrap;gap:8px;margin-bottom:8px">
                <button type="button" class="ghost-btn" id="btn-copy-llm-prompt">Copy schedule prompt</button>
                <button type="button" class="primary-btn" id="btn-apply-llm-sched">Apply pasted JSON / .ics →</button>
              </div>
              <textarea id="llm-paste-box" aria-label="Paste schedule JSON or iCalendar (.ics)" style="min-height:92px;font-family:ui-monospace,monospace;font-size:12px" placeholder='Paste study-os-schedule-v1 JSON or BEGIN:VCALENDAR .ics here…'></textarea>
            </div>
          </div>
        </details>`;

    const plannerBlockHtml = hasStudyBlocks
      ? `<details class="panel sch-planner-expander">
          <summary class="sch-planner-summary">
            <span><strong>Adjust plan &amp; weekly hours</strong> · <span class="muted">${Number(prefs.weeklyWorkHours || 0)}h work · Wake ${esc(sleepWin.wakeTime)} · Study ${esc(sleepWin.studyStart)}–${esc(sleepWin.studyEnd)}</span></span>
            <span class="badge">Edit plan ▾</span>
          </summary>
          <div style="margin-top:12px">${plannerFormInnerHtml}</div>
        </details>`
      : `<section class="panel sch-planner-card">${plannerFormInnerHtml}</section>`;

    const nextUpSpotlightHtml = nextStudyMeta && nextStudyMeta.canLaunch
      ? `<section class="panel sch-next-spotlight">
          <div class="row-between" style="gap:12px;flex-wrap:wrap;margin:0">
            <div>
              <div class="row-actions" style="gap:6px;margin-bottom:4px">
                <span class="badge ${nextStudyMeta.st.isDebt ? 'debt' : nextStudyMeta.st.timingState === 'live_now' ? 'live' : ''}">${esc(nextStudyMeta.whenLabel)}</span>
                ${nextStudyMeta.course ? `<span class="sched-course-pill compact" style="--sched-accent:${esc(nextStudyMeta.course.color)}"><i aria-hidden="true"></i><b>${esc(nextStudyMeta.course.code)}</b> ${esc(nextStudyMeta.course.shortTitle || '')}</span>` : ''}
                <span class="diff-badge diff-${nextStudyMeta.dlpfc.tier}">${esc(nextStudyMeta.dlpfc.label)}</span>
              </div>
              <strong style="font-size:16px">${esc(nextStudyMeta.displayTitle)}</strong>
            </div>
            <button type="button" class="primary-btn" id="btn-sch-start-next">${nextStudyMeta.st.isDebt ? 'Clear debt block →' : 'Start next block →'}</button>
          </div>
        </section>`
      : '';

    root.innerHTML = `
      <div class="sch-top-bar">
        <div class="sch-top-left">
          <h1 class="sch-page-title">Study schedule</h1>
          ${syncStatusPill}
        </div>
        <div class="row-actions" style="gap:6px;flex-wrap:wrap">
          ${isStaticWeb
            ? '<button type="button" class="ghost-btn" id="btn-pair-sync-ext">Sync TimeEdit / Ed</button>'
            : '<button type="button" class="ghost-btn" id="btn-send-desktop-setup">Send to phone ↗</button>'}
          <button type="button" class="ghost-btn" id="btn-export-schedule">Download .ics</button>
          ${!isStaticWeb ? '<a class="ghost-btn" href="./canvas-connect.html" target="_blank" rel="noopener nofollow">Canvas ↗</a>' : ''}
          ${cfg.enabled ? '<button type="button" class="ghost-btn" id="btn-reset-custom-sched">Reset</button>' : ''}
        </div>
      </div>

      ${desktopImport ? `
        <section class="panel device-setup-card" style="margin-bottom:14px">
          <h2>Desktop setup is ready to import</h2>
          ${desktopImport.customSchedule || desktopImport.canvasSnapshot ? `
            <p class="muted">Save your ${desktopImport.customSchedule ? 'study plan' : ''}${desktopImport.customSchedule && desktopImport.canvasSnapshot ? ' and ' : ''}${desktopImport.canvasSnapshot ? 'Canvas deadlines' : ''} to your Study-OS profile.</p>
            ${desktopImport.canvasSnapshot ? `<label class="check-row"><input type="checkbox" id="desktop-suggest-courses" ${suggestCourses ? 'checked' : ''}> Suggest new course names and codes for admin review</label>` : ''}
            <button type="button" class="primary-btn" id="btn-save-desktop-setup">Save to my profile</button>
          ` : '<p class="muted">Build a study plan or run Canvas Browser Sync on your computer, then send it again.</p>'}
        </section>` : ''}

      ${hasStudyBlocks ? nextUpSpotlightHtml : plannerBlockHtml}

      <!-- ACTIVE SCHEDULE, STUDY DEBT ROLLOVER & EARLY COMPLETION -->
      <div class="panel">
        <div class="row-between" style="margin-top:0;flex-wrap:wrap;gap:10px">
          <div>
            <h3>Active Schedule &amp; Study Debt (${activeRows.length} shown)</h3>
            <small class="muted">Click any study row to launch right away — complete upcoming blocks early, or clear rolled-over debt.</small>
          </div>
          <div class="row-actions" style="gap:8px;flex-wrap:wrap">
            ${qState.debtBlocks.length
              ? `<span class="badge debt">Debt: ${qState.debtBlocks.length} overdue (+${esc(formatDurationShort(qState.debtMinutes))})</span>
                 <button type="button" class="ghost-btn" id="btn-forgive-all-debt" style="padding:4px 10px;font-size:12px">Forgive all debt</button>`
              : `<span class="badge good">${uiIco('check', { size: 11 })} 0 Study Debt</span>`}
            <span class="badge">${qState.completedBlocks.length} done${qState.earlyCount ? ` (${qState.earlyCount} early)` : ''}</span>
          </div>
        </div>
        <div class="task-table-wrap">
          <table class="task-table sched-task-table">
            <thead><tr><th>When</th><th>Course</th><th>Topic &amp; Focus</th><th>Difficulty</th><th>Status</th><th></th></tr></thead>
            <tbody>
              ${
                activeRows.length
                  ? activeRows
                      .map((b) => {
                        const isStudy = b.blockKind === 'study_block' || b.blockKind === 'recall_sprint';
                        const m = describeScheduledBlock(b);
                        const bc = m.course;
                        const examRowFmtPillHtml = b.blockKind === 'exam'
                          ? resolveScheduleExamPillHtml({
                              code: bc?.code || '',
                              title: m.displayTitle || b.title || '',
                              courseObj: bc,
                              directFormat: b.examFormat || null,
                            })
                          : '';
                        const statusPill = m.st.isDebt
                          ? '<span class="badge debt">DEBT</span>'
                          : m.st.timingState === 'live_now'
                          ? '<span class="badge live">LIVE</span>'
                          : isStudy
                          ? '<span class="badge">Queued</span>'
                          : `<span class="badge">${b.blockKind === 'exam' ? 'Exam' : 'Lecture'}</span>`;
                        return `<tr class="${isStudy && m.canLaunch ? 'sched-row-clickable' : ''} ${m.st.isDebt ? 'is-debt-row' : ''}" ${isStudy && m.canLaunch ? `data-sched-start="${esc(b.eventId)}" tabindex="0"` : ''}>
                          <td><span class="${m.st.isDebt ? 'sched-when-debt' : ''}" style="font-size:12.5px;white-space:nowrap">${esc(m.whenLabel)}</span></td>
                          <td>${bc
                            ? `<span class="sched-course-pill compact" style="--sched-accent:${esc(bc.color)}"><i aria-hidden="true"></i><b>${esc(bc.code)}</b> ${esc(bc.shortTitle || '')}</span>`
                            : '<span class="badge">General</span>'}</td>
                          <td>
                            ${m.showTopicPill ? `<div class="sched-mini-topic">${esc(m.topicLabel)}</div>` : ''}
                            <strong>${esc(m.displayTitle)}</strong>
                            ${examRowFmtPillHtml ? `<div class="course-dbh-row" style="margin-top:4px">${examRowFmtPillHtml}</div>` : ''}
                          </td>
                          <td>${isStudy ? `<span class="diff-badge diff-${m.dlpfc.tier}" data-layout-tier="${m.dlpfc.tier}">${esc(m.dlpfc.label)}</span>` : '<small class="muted">—</small>'}</td>
                          <td>${statusPill}</td>
                          <td style="white-space:nowrap">${
                            isStudy
                              ? `<div class="row-actions" style="gap:5px;justify-content:flex-end">
                                  <button type="button" class="ghost-btn" style="padding:3px 8px;font-size:12px" data-sched-mark-done="${esc(b.eventId)}" title="${m.st.isDebt ? 'Mark debt cleared' : 'Mark completed early'}" aria-label="Mark completed">${uiIco('check', { size: 12 })}</button>
                                  ${m.st.isDebt ? `<button type="button" class="ghost-btn" style="padding:3px 8px;font-size:12px" data-sched-dismiss="${esc(b.eventId)}" title="Forgive this overdue block">Skip</button>` : ''}
                                </div>`
                              : '<small class="muted">Fixed</small>'
                          }</td>
                        </tr>`;
                      })
                      .join('')
                  : '<tr><td colspan="6" class="muted">No study blocks yet — click Generate AI Plan (Hydrogen) or Instant Offline Plan above.</td></tr>'
              }
            </tbody>
          </table>
        </div>
        ${doneRows.length ? `
          <details style="margin-top:12px">
            <summary style="cursor:pointer;font-size:13px;font-weight:600">Completed blocks (${doneRows.length}${qState.earlyCount ? ` · ${qState.earlyCount} finished early` : ''})</summary>
            <div class="task-table-wrap" style="margin-top:8px">
              <table class="task-table">
                <tbody>
                  ${doneRows.map((b) => {
                    const m = describeScheduledBlock(b);
                    const bc = m.course;
                    return `<tr>
                      <td><small class="muted">${esc(b.date)} ${esc(b.startLabel || '')}</small></td>
                      <td>${bc ? `<span class="sched-course-pill compact" style="--sched-accent:${esc(bc.color)}"><i aria-hidden="true"></i><b>${esc(bc.code)}</b></span>` : ''}</td>
                      <td><span class="muted" style="text-decoration:line-through">${esc(m.displayTitle)}</span></td>
                      <td><span class="badge good">${uiIco('check', { size: 11 })} ${m.st.completedEarly ? 'Done early' : 'Done'}</span></td>
                      <td><button type="button" class="ghost-btn" style="padding:2px 8px;font-size:11.5px" data-sched-undo="${esc(b.eventId)}">Undo</button></td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </details>
        ` : ''}
      </div>

      ${hasStudyBlocks ? plannerBlockHtml : ''}

      ${hasUpdates ? `
        <div class="sch-updates-stack">
          ${due.length ? `
            <details class="panel ed-expander-card">
              <summary class="ed-expander-summary">
                <span class="ed-expander-left">
                  <strong>Canvas deadlines${personalCanvas?.school ? ` · ${esc(personalCanvas.school)}` : ''}</strong>
                  <span class="badge">${due.length}</span>
                </span>
                <span class="ed-expander-preview muted">${esc(tr('Next:', 'Neste:'))} ${esc(due[0].name)} (${esc(new Date(due[0].dueAt).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short' }))})</span>
              </summary>
              <div class="ed-expander-body">
                <ul class="sch-deadline-list">
                  ${due.map((task) => {
                    const taskFmtPillHtml = resolveScheduleExamPillHtml({
                      code: task.courseCode || '',
                      title: `${task.name || ''} ${task.course || ''}`.trim(),
                      directFormat: task.examFormat || null,
                      courseFormat: task.courseExamFormat || null,
                      origin: task.courseOrigin || snapOrigin,
                      requireExamHint: true,
                    });
                    return `
                    <li>
                      <div class="sch-deadline-head">
                        <a href="${esc(task.url)}" target="_blank" rel="noopener">${esc(task.name)}</a>
                        ${taskFmtPillHtml}
                      </div>
                      <small>${esc(task.course)} · ${esc(new Date(task.dueAt).toLocaleString(uiLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</small>
                    </li>`;
                  }).join('')}
                </ul>
              </div>
            </details>` : ''}
          ${hasPortalData ? `
            <details class="panel ed-expander-card">
              <summary class="ed-expander-summary">
                <span class="ed-expander-left">
                  <strong>BI Portal · Events, Deadlines &amp; Courses</strong>
                  <span class="badge">${portalEvents.length + portalDeadlines.length + portalCourses.length + portalExamLinks.length}</span>
                </span>
                <span class="ed-expander-preview muted">${
                  portalDeadlines[0]
                    ? `Deadline: ${esc(portalDeadlines[0].title)}${portalDeadlines[0].dateText ? ` (${esc(portalDeadlines[0].dateText)})` : ''}`
                    : portalEvents[0]
                    ? `Event: ${esc(portalEvents[0].title)}${portalEvents[0].dateText ? ` · ${esc(portalEvents[0].dateText)}` : ''}`
                    : portalCourses.length
                    ? `${portalCourses.length} enrolled course${portalCourses.length === 1 ? '' : 's'}`
                    : `${portalExamLinks.length} past exam link${portalExamLinks.length === 1 ? '' : 's'}`
                }</span>
              </summary>
              <div class="ed-expander-body" style="display:grid;gap:12px">
                ${portalDeadlines.length ? `
                  <div>
                    <div class="eyebrow" data-no-i18n style="margin-bottom:6px">${esc(tr('Official BI Deadlines', 'Offisielle BI-frister'))}</div>
                    <ul class="sch-deadline-list">
                      ${portalDeadlines.slice(0, 8).map((d) => {
                        const dFmtPillHtml = resolveScheduleExamPillHtml({
                          code: d.courseCode || d.code || '',
                          title: d.title || '',
                          directFormat: d.examFormat || null,
                          school: 'BI Oslo',
                        });
                        return `
                        <li>
                          <div class="sch-deadline-head">
                            <a href="${esc(safePortalLink(d.url))}" target="_blank" rel="noopener">${esc(d.title)}</a>
                            ${dFmtPillHtml}
                          </div>
                          ${d.dateText ? `<small>${esc(d.dateText)}</small>` : ''}
                        </li>`;
                      }).join('')}
                    </ul>
                  </div>` : ''}
                ${portalEvents.length ? `
                  <div>
                    <div class="eyebrow" style="margin-bottom:6px">Campus Events &amp; Activities</div>
                    <ul class="sch-deadline-list">
                      ${portalEvents.slice(0, 10).map((ev) => `
                        <li>
                          <a href="${esc(safePortalLink(ev.url))}" target="_blank" rel="noopener">${esc(ev.title)}</a>
                          <small>${esc([ev.dateText, ev.location].filter(Boolean).join(' · '))}</small>
                        </li>`).join('')}
                    </ul>
                  </div>` : ''}
                ${portalCourses.length ? `
                  <div>
                    <div class="eyebrow" style="margin-bottom:6px">Upcoming &amp; Enrolled Portal Courses (${portalCourses.length})</div>
                    <div class="row-actions" style="flex-wrap:wrap;gap:6px">
                      ${portalCourses.slice(0, 16).map((c) => `
                        <a class="badge" style="text-decoration:none" href="${esc(safePortalLink(c.canvasUrl || c.portalExamUrl || 'https://portal.bi.no/'))}" target="_blank" rel="noopener" title="${esc(c.name)}">
                          <b>${esc(c.code || c.name)}</b>${c.name && c.code && c.name !== c.code ? ` · ${esc(c.name.slice(0, 28))}` : ''} ↗
                        </a>`).join('')}
                    </div>
                  </div>` : ''}
                ${portalExamLinks.length ? `
                  <div>
                    <div class="eyebrow" style="margin-bottom:6px">Your BI Past Exam Links (${portalExamLinks.length} · opens on portal.bi.no)</div>
                    <ul class="sch-deadline-list">
                      ${portalExamLinks.slice(0, 12).map((lk) => {
                        const lkFmtPillHtml = resolveScheduleExamPillHtml({
                          code: lk.courseCode || '',
                          title: lk.label || '',
                          directFormat: lk.examFormat || null,
                          school: 'BI Oslo',
                        });
                        return `
                        <li>
                          <div class="sch-deadline-head">
                            <a href="${esc(safePortalLink(lk.url))}" target="_blank" rel="noopener"><b>${esc(lk.courseCode || 'BI')}</b> · ${esc(lk.label)}</a>
                            ${lkFmtPillHtml}
                          </div>
                          <small>${esc([lk.year, lk.semester ? String(lk.semester).replace(/^h[øo]st$/i, tr('Autumn', 'Høst')).replace(/^v[åa]r$/i, tr('Spring', 'Vår')) : '', lk.kind === 'guide' ? tr('Marking Guide', 'Sensorveiledning') : tr('Exam', 'Eksamen')].filter(Boolean).join(' · '))}</small>
                        </li>`;
                      }).join('')}
                    </ul>
                  </div>` : ''}
              </div>
            </details>` : ''}
          ${edThreads.length ? `<section class="panel sch-compact-panel" id="sch-ed-feed-slot"></section>` : ''}
        </div>` : ''}
    `;

    root.querySelector('#btn-sch-start-next')?.addEventListener('click', () => {
      if (nextStudyBlock) launchCalendarBlock(nextStudyBlock);
    });

    const edSlot = document.getElementById('sch-ed-feed-slot');
    if (edSlot) renderEdFeedInto(edSlot, { limit: 3, title: 'Ed Discussion', collapsible: true, defaultOpen: false });

    const collectFormPrefs = () => {
      const [bMin, brkMin] = (document.getElementById('sch-rhythm')?.value || '50:10').split(':').map(Number);
      const restDays = [];
      root.querySelectorAll('[data-rest-day]').forEach((cb) => {
        if (cb.checked) restDays.push(Number(cb.dataset.restDay));
      });
      const courseWeights = {};
      root.querySelectorAll('[data-course-weight]').forEach((sel) => {
        courseWeights[sel.dataset.courseWeight] = Number(sel.value);
      });
      const wakeVal = document.getElementById('sch-wake')?.value || '07:30';
      const win = deriveSleepWindow(wakeVal, 8);
      return {
        timeeditUrl: document.getElementById('sch-te-url')?.value.trim() || '',
        weeklyWorkHours: Number(document.getElementById('sch-work-h')?.value || 0),
        autoAdjustStudy: document.getElementById('sch-auto-adjust')?.checked ?? true,
        targetStudyHours: Number(document.getElementById('sch-study-h')?.value || 25),
        wakeTime: win.wakeTime,
        bedTime: win.bedTime,
        blockMinutes: bMin || 50,
        breakMinutes: brkMin || 10,
        restDays,
        courseWeights,
        customNotes: document.getElementById('llm-custom-notes')?.value.trim() || '',
      };
    };

    const refreshEstimateUI = () => {
      const p = collectFormPrefs();
      const e = computeClientStudyEstimate(p.weeklyWorkHours, approxWeeklyClassH, boot.catalog.length || 4);
      const studyInput = document.getElementById('sch-study-h');
      if (studyInput) {
        studyInput.disabled = p.autoAdjustStudy;
        if (p.autoAdjustStudy) studyInput.value = e.recommendedStudyHours;
      }
      const studyH = p.autoAdjustStudy ? e.recommendedStudyHours : p.targetStudyHours;
      const totalH = Math.round((e.weeklyWorkHours + e.weeklyClassHours + studyH) * 10) / 10;
      const workOut = document.getElementById('sch-work-output');
      const studyOut = document.getElementById('sch-study-output');
      if (workOut) workOut.value = `${p.weeklyWorkHours} h`;
      if (studyOut && studyInput) studyOut.value = `${studyInput.value} h`;
      const estBox = document.getElementById('sch-estimate-box');
      if (estBox) {
        estBox.innerHTML = `Classes <b>~${e.weeklyClassHours}h</b> · Study <b>${studyH}h/wk</b> · Total <b>${totalH}h/wk</b>`;
      }
      const win = deriveSleepWindow(p.wakeTime, 8);
      const sleepHint = document.getElementById('sch-sleep-hint');
      if (sleepHint) {
        sleepHint.innerHTML = `8h sleep protected · Bedtime <b>${esc(win.bedTime)}</b> · Study <b>${esc(win.studyStart)}–${esc(win.studyEnd)}</b>`;
      }
    };

    document.getElementById('sch-work-h')?.addEventListener('input', refreshEstimateUI);
    document.getElementById('sch-study-h')?.addEventListener('input', refreshEstimateUI);
    document.getElementById('sch-auto-adjust')?.addEventListener('change', refreshEstimateUI);
    document.getElementById('sch-wake')?.addEventListener('input', refreshEstimateUI);
    refreshEstimateUI();

    document.getElementById('btn-export-schedule').onclick = () => {
      try { window.StudySchedule.download(boot.calendar?.blocks || []); }
      catch (error) { toast(error.message); }
    };
    const calendarPlanInput = document.getElementById('sch-calendar-plan');
    const calendarPlanButton = document.getElementById('btn-import-calendar-plan');
    if (calendarPlanInput && calendarPlanButton) {
      calendarPlanButton.onclick = () => calendarPlanInput.click();
      calendarPlanInput.onchange = async () => {
        const file = calendarPlanInput.files?.[0];
        if (!file) return;
        calendarPlanButton.disabled = true;
        try {
          if (file.size > 2_000_000) throw new Error('Choose an .ics file under 2 MB.');
          const now = Date.now();
          const events = await window.StudySchedule.readCalendar(await file.text(), now, { includeTransparent: true });
          const ws = loadWebState();
          const blocks = window.StudySchedule.importStudyPlan(events, boot.catalog, ws.customSchedule.blocks || [], now);
          const studyCount = blocks.filter(block => block.blockKind === 'study_block').length;
          if (!blocks.length) throw new Error('No upcoming events matched your courses. Start event titles with the course name or code.');
          ws.customSchedule = {
            ...ws.customSchedule,
            enabled: true, source: 'calendar_plan_import', prefs: collectFormPrefs(), blocks,
            estimate: null, updatedAt: new Date().toISOString(),
          };
          saveWebState(ws);
          recomputeWebAnalytics();
          syncCloudProgress().catch(() => {});
          toast(`Imported ${studyCount} study blocks and ${blocks.length - studyCount} exams.`);
          renderScheduleStudio();
        } catch (error) {
          toast(error.message || 'Could not import that calendar.');
        } finally {
          calendarPlanInput.value = '';
          calendarPlanButton.disabled = false;
        }
      };
    }
    document.getElementById('btn-send-desktop-setup')?.addEventListener('click', sendDesktopSetup);
    document.getElementById('btn-save-desktop-setup')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try { await saveDesktopSetup(Boolean(document.getElementById('desktop-suggest-courses')?.checked)); }
      finally { button.disabled = false; }
    });

    async function resolveFixedTimetableEvents(formPrefs, icsText = '') {
      if (icsText) return window.StudySchedule.readCalendar(icsText);
      if (formPrefs.timeeditUrl) {
        const text = await window.StudyCommunity.fetchTimeEdit(formPrefs.timeeditUrl);
        return window.StudySchedule.readCalendar(text);
      }
      const ws = loadWebState();
      const existing = (ws.customSchedule?.blocks || [])
        .filter((b) => ['class_session', 'exam'].includes(b.blockKind) && Date.parse(b.endIso) > Date.now());
      if (existing.length) {
        return existing.map((b) => ({
          uid: b.eventId,
          summary: b.summary,
          start: Date.parse(b.startIso),
          end: Date.parse(b.endIso),
          allDay: b.allDay,
          kind: b.blockKind,
          courseId: b.courseId || '',
        }));
      }
      if (isStaticWeb && window.StudyCommunity?.isSignedIn?.()) {
        try {
          const feed = await window.StudyCommunity.fetchExtensionTimeEdit();
          if (feed?.hasFeed && feed.calendar) {
            return await window.StudySchedule.readCalendar(feed.calendar);
          }
        } catch {}
      }
      return [];
    }

    const hydrogenBtn = document.getElementById('btn-hydrogen-sched');
    if (hydrogenBtn) {
      hydrogenBtn.onclick = async () => {
        if (!window.StudyCommunity?.enabled) {
          toast('Hydrogen planner needs the online API — use Quick auto-plan here.');
          return;
        }
        if (!window.StudyCommunity.isSignedIn?.()) {
          window.StudyCommunity.requireProfile?.('Sign in to plan with Gemini 4 Hydrogen, or use Quick auto-plan.');
          return;
        }
        const statusEl = document.getElementById('sch-plan-status');
        hydrogenBtn.disabled = true;
        hydrogenBtn.textContent = 'Planning with Hydrogen…';
        if (statusEl) statusEl.textContent = 'Reading synced timetable & building 2-week plan…';
        try {
          const formPrefs = collectFormPrefs();
          window.StudySchedule.bounds(formPrefs.wakeTime, formPrefs.bedTime);
          const fileEl = document.getElementById('sch-ics-file');
          const file = fileEl?.files?.[0];
          if (file && file.size > 2_000_000) throw new Error('Choose an .ics file under 2 MB.');
          const icsText = file ? await file.text() : '';
          const fixed = await resolveFixedTimetableEvents(formPrefs, icsText);

          const fixedEvents = fixed
            .filter((ev) => !ev.allDay && Number.isFinite(ev.start) && Number.isFinite(ev.end) && ev.end > Date.now())
            .slice(0, 60)
            .map((ev) => {
              const sd = new Date(ev.start);
              const ed = new Date(ev.end);
              const dateStr = `${sd.getFullYear()}-${String(sd.getMonth() + 1).padStart(2, '0')}-${String(sd.getDate()).padStart(2, '0')}`;
              return {
                date: dateStr,
                startTime: `${String(sd.getHours()).padStart(2, '0')}:${String(sd.getMinutes()).padStart(2, '0')}`,
                endTime: `${String(ed.getHours()).padStart(2, '0')}:${String(ed.getMinutes()).padStart(2, '0')}`,
                summary: String(ev.summary || 'Class').slice(0, 80),
                kind: /\b(eksamen|exam|midterm|final)\b/i.test(ev.summary || '') || ev.kind === 'exam' ? 'exam' : 'class',
              };
            });

          const weeklyClassH = fixedEvents.length ? Math.max(2, Math.round((fixedEvents.length * 1.75) / 2)) : approxWeeklyClassH;
          const liveEst = computeClientStudyEstimate(formPrefs.weeklyWorkHours, weeklyClassH, boot.catalog.length || 4);
          const targetStudyHours = formPrefs.autoAdjustStudy ? liveEst.recommendedStudyHours : formPrefs.targetStudyHours;
          const nowDate = new Date();
          const startDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo' }).format(nowDate);
          const currentTime = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Europe/Oslo',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
          }).format(nowDate);

          const activePlannerCourses = (boot.catalog || []).filter((c) => {
            const w = Number(formPrefs.courseWeights?.[c.courseId] ?? (getExamLifecycle(c.examInfo).status === 'completed' ? 0 : 1));
            return w > 0;
          });
          const plannerPool = activePlannerCourses.length ? activePlannerCourses : getSyncedCanvasPlannerCourses();
          const coursesPayload = plannerPool.slice(0, 12).map((c) => {
            const cp = boot.analytics?.courseProgress?.[c.courseId] || {};
            return {
              courseId: c.courseId,
              code: c.code || '',
              title: c.shortTitle || c.title || '',
              examDate: c.examInfo?.date || '',
              done: Number(cp.done || 0),
              total: Number(c.questionCount || 0),
              weight: Number(formPrefs.courseWeights?.[c.courseId] ?? 1.0),
              topics: (c.topics || []).slice(0, 6).map((t) => String(t.title || '').slice(0, 60)).filter(Boolean),
            };
          });

          const res = await window.StudyCommunity.generateAiSchedule({
            wakeTime: formPrefs.wakeTime,
            sleepHours: 8,
            weeklyWorkHours: formPrefs.weeklyWorkHours,
            targetStudyHours,
            blockMinutes: formPrefs.blockMinutes,
            breakMinutes: formPrefs.breakMinutes,
            restDays: formPrefs.restDays,
            notes: formPrefs.customNotes,
            startDate,
            currentTime,
            horizonDays: 14,
            courses: coursesPayload,
            fixedEvents,
            deadlines: due.slice(0, 12).map((d) => ({
              date: String(d.dueAt || '').slice(0, 10),
              name: d.name,
              course: d.course,
            })),
          });

          const fixedBlocks = fixed
            .filter((ev) => !ev.allDay && Number.isFinite(ev.start) && Number.isFinite(ev.end) && ev.end > Date.now())
            .map((ev, i) => {
              const sd = new Date(ev.start);
              const ed = new Date(ev.end);
              const isExam = /\b(eksamen|exam|midterm|final)\b/i.test(ev.summary || '') || ev.kind === 'exam';
              const matchCourse = (boot.catalog || []).find((c) =>
                String(ev.summary || '').toLowerCase().includes((c.code || '').toLowerCase()) ||
                (c.shortTitle && String(ev.summary || '').toLowerCase().includes(c.shortTitle.toLowerCase()))
              );
              return {
                eventId: ev.uid || `te-fixed-${i + 1}`,
                summary: ev.summary || (isExam ? 'Exam' : 'Lecture'),
                date: `${sd.getFullYear()}-${String(sd.getMonth() + 1).padStart(2, '0')}-${String(sd.getDate()).padStart(2, '0')}`,
                startIso: sd.toISOString(),
                endIso: ed.toISOString(),
                startLabel: `${String(sd.getHours()).padStart(2, '0')}:${String(sd.getMinutes()).padStart(2, '0')}`,
                endLabel: `${String(ed.getHours()).padStart(2, '0')}:${String(ed.getMinutes()).padStart(2, '0')}`,
                focusMinutes: Math.max(15, Math.round((ed - sd) / 60_000)),
                attemptBudgetMinutes: 0,
                courseId: ev.courseId || matchCourse?.courseId || '',
                blockKind: isExam ? 'exam' : 'class_session',
                timingState: 'upcoming',
              };
            });

          const nowThresholdMs = Date.now();
          const aiBlocks = (res.blocks || [])
            .map((b, i) => {
              const sd = new Date(`${b.date}T${b.startTime}:00`);
              const ed = new Date(`${b.date}T${b.endTime}:00`);
              if (!Number.isFinite(sd.getTime()) || !Number.isFinite(ed.getTime()) || ed.getTime() <= nowThresholdMs) {
                return null;
              }
              const dur = Math.max(20, Math.round((ed - sd) / 60_000));
              return {
                eventId: `hydrogen-${b.date}-${b.startTime.replace(':', '')}-${i + 1}`,
                summary: b.title || 'Focused study block',
                date: b.date,
                startIso: sd.toISOString(),
                endIso: ed.toISOString(),
                startLabel: b.startTime,
                endLabel: b.endTime,
                focusMinutes: dur,
                attemptBudgetMinutes: Math.round(dur * 0.85),
                courseId: b.courseId || boot.catalog[0]?.courseId || '',
                dlpfcMode: b.dlpfcMode || 'high_dlpfc',
                profile: b.profile === 'exam' ? 'exam' : 'learning',
                blockKind: 'study_block',
                timingState: 'upcoming',
              };
            })
            .filter(Boolean);

          const mergedBlocks = [...fixedBlocks, ...aiBlocks].sort(
            (a, b) => Date.parse(a.startIso || '') - Date.parse(b.startIso || '')
          );

          const ws = loadWebState();
          ws.customSchedule = {
            ...ws.customSchedule,
            enabled: true,
            source: 'gemini_hydrogen_schedule',
            prefs: formPrefs,
            blocks: mergedBlocks,
            estimate: liveEst,
            aiSummary: res.summary || '',
            modelLabel: res.modelLabel || 'Gemini 4 Hydrogen',
            updatedAt: new Date().toISOString(),
          };
          saveWebState(ws);
          recomputeWebAnalytics();
          syncCloudProgress().catch(() => {});
          toast(`Planned ${aiBlocks.length} study blocks with ${res.modelLabel || 'Gemini 4 Hydrogen'}${fixedBlocks.length ? ` around ${fixedBlocks.length} classes` : ''}.`);
          renderScheduleStudio();
        } catch (err) {
          if (statusEl) statusEl.textContent = '';
          toast(err?.message || 'Could not generate Hydrogen schedule — try Quick auto-plan.');
        } finally {
          if (hydrogenBtn.isConnected) {
            hydrogenBtn.disabled = false;
            hydrogenBtn.textContent = isHydrogenPlan ? 'Update with Hydrogen' : 'Plan with Hydrogen';
          }
        }
      };
    }

    document.getElementById('btn-generate-sched').onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      const formPrefs = collectFormPrefs();
      const fileEl = document.getElementById('sch-ics-file');
      try {
        window.StudySchedule.bounds(formPrefs.wakeTime, formPrefs.bedTime);
        const file = fileEl?.files?.[0];
        if (file && file.size > 2_000_000) throw new Error('Choose an .ics file under 2 MB.');
        const icsText = file ? await file.text() : '';
        if (file) formPrefs.timeeditUrl = '';
        if (isStaticWeb) {
          const fixed = await resolveFixedTimetableEvents(formPrefs, icsText);
          const eligibleCatalog = (boot.catalog || []).filter((c) => {
            const lc = getExamLifecycle(c.examInfo);
            const savedW = formPrefs.courseWeights?.[c.courseId];
            if (savedW !== undefined) return Number(savedW) > 0;
            return lc.status !== 'completed';
          });
          const planCatalog = eligibleCatalog.length ? eligibleCatalog : getSyncedCanvasPlannerCourses();
          const plan = window.StudySchedule.plan(fixed, formPrefs, planCatalog, boot.analytics?.courseProgress || {}, computeClientStudyEstimate);
          if (!plan.blocks.length) throw new Error('All scheduled exams are complete — sync your next semester in Canvas or raise a course weight above 0× to plan.');
          const ws = loadWebState();
          ws.customSchedule = {
            ...ws.customSchedule,
            enabled: true, source: 'timeedit_auto_scheduler', prefs: formPrefs, blocks: plan.blocks,
            estimate: plan.estimate, aiSummary: '', updatedAt: new Date().toISOString(),
          };
          saveWebState(ws);
          recomputeWebAnalytics();
          syncCloudProgress().catch(() => {});
          toast(`Scheduled ${plan.studyCount} study blocks around ${fixed.length} calendar events.`);
        } else {
          const res = await apiPost('/api/schedule/generate', { prefs: formPrefs, icsText });
          if (res.bootstrap) boot = res.bootstrap;
          toast(`Scheduled ${res.studyCount ?? res.blockCount ?? 0} study blocks.`);
        }
        renderScheduleStudio();
      } catch (err) {
        toast(err.message || 'Could not build the schedule.');
      } finally {
        button.disabled = false;
      }
    };

    document.getElementById('btn-copy-llm-prompt')?.addEventListener('click', async () => {
      const promptTxt = buildUniversalLlmSchedulePrompt(
        collectFormPrefs(),
        document.getElementById('llm-custom-notes')?.value.trim() || ''
      );
      try {
        await navigator.clipboard.writeText(promptTxt);
        toast('Copied Universal LLM Schedule Prompt! Paste it into any LLM.');
      } catch {
        const box = document.getElementById('llm-paste-box');
        if (box) box.value = promptTxt;
        toast('Placed prompt in text box — copy and send to your LLM!');
      }
    });

    document.getElementById('btn-apply-llm-sched')?.addEventListener('click', async () => {
      const raw = document.getElementById('llm-paste-box')?.value.trim() || '';
      if (!raw) {
        toast('Paste the JSON or .ics output from your LLM first.');
        return;
      }
      if (isStaticWeb) {
        try {
          const blocks = parseClientSchedulePayload(raw);
          const ws = loadWebState();
          ws.customSchedule = { enabled: true, source: 'llm_universal_import', prefs: collectFormPrefs(), blocks, aiSummary: '', updatedAt: new Date().toISOString() };
          saveWebState(ws);
          recomputeWebAnalytics();
          syncCloudProgress().catch(() => {});
          toast(`Applied ${blocks.length} LLM-scheduled study blocks!`);
          renderScheduleStudio();
        } catch (err) {
          toast(err.message || 'Invalid JSON / .ics payload.');
        }
        return;
      }

      try {
        const res = await apiPost('/api/schedule/import-llm', { payload: raw });
        if (res.bootstrap) boot = res.bootstrap;
        toast(`Applied ${res.blockCount || 0} scheduled blocks!`);
        renderScheduleStudio();
      } catch {
        toast('Could not parse pasted schedule — ensure valid JSON or .ics format.');
      }
    });

    document.getElementById('btn-reset-custom-sched')?.addEventListener('click', async () => {
      if (isStaticWeb) {
        const ws = loadWebState();
        ws.customSchedule = { enabled: false, prefs: {}, blocks: [], aiSummary: '', updatedAt: new Date().toISOString() };
        saveWebState(ws);
        await refreshBootstrap(false);
        syncCloudProgress().catch(() => {});
        return;
      }
      const res = await apiPost('/api/schedule/import-llm', { action: 'reset' });
      if (res.bootstrap) boot = res.bootstrap;
      toast('Reverted to default calendar feed.');
      renderScheduleStudio();
    });

    document.getElementById('btn-pair-sync-ext')?.addEventListener('click', () => openBiSyncHub());

    async function applyExtensionTimeEdit(silent = false) {
      if (!isStaticWeb || !window.StudyCommunity?.isSignedIn?.()) {
        if (!silent) toast('Sign in to your Study-OS profile first.');
        return;
      }
      try {
        const activePlan = loadWebState().customSchedule;
        if (silent && activePlan.enabled && activePlan.source !== 'timeedit_extension_sync') return;
        const feed = await window.StudyCommunity.fetchExtensionTimeEdit();
        if (!feed?.hasFeed || !feed.calendar) {
          if (!silent) toast('No TimeEdit timetable synced from the extension yet. Open TimeEdit or TP in Chrome and click Study-OS Sync.');
          return;
        }
        const formPrefs = collectFormPrefs();
        const fixed = await window.StudySchedule.readCalendar(feed.calendar);
        const plan = window.StudySchedule.plan(fixed, formPrefs, boot.catalog, boot.analytics?.courseProgress || {}, computeClientStudyEstimate);
        if (!plan.blocks.length) return;
        const ws = loadWebState();
        const lastApplied = Number(localStorage.getItem('study-os-ext-te-ts') || 0);
        if (silent && (feed.updatedAt <= lastApplied ||
            (ws.customSchedule.enabled && ws.customSchedule.source !== 'timeedit_extension_sync'))) return;
        ws.customSchedule = {
          ...ws.customSchedule,
          enabled: true, source: 'timeedit_extension_sync', prefs: formPrefs, blocks: plan.blocks,
          estimate: plan.estimate, updatedAt: new Date().toISOString(),
        };
        saveWebState(ws);
        try { localStorage.setItem('study-os-ext-te-ts', String(feed.updatedAt || Date.now())); } catch {}
        recomputeWebAnalytics();
        syncCloudProgress().catch(() => {});
        toast(`Synced TimeEdit from extension (${plan.studyCount} blocks around ${fixed.length} classes).`);
        renderScheduleStudio();
      } catch (err) {
        if (!silent) toast(err.message || 'Could not import TimeEdit from extension.');
      }
    }

    document.getElementById('btn-pull-ext-timeedit')?.addEventListener('click', () => applyExtensionTimeEdit(false));
    if (isStaticWeb && window.StudyCommunity?.isSignedIn?.()) {
      applyExtensionTimeEdit(true);
    }

    root.querySelectorAll('[data-sched-start]').forEach((row) => {
      const go = () => {
        const blk = (boot.calendar?.blocks || []).find((b) => b.eventId === row.dataset.schedStart);
        if (blk) launchCalendarBlock(blk);
      };
      row.addEventListener('click', (ev) => {
        if (ev.target.closest('button, a')) return;
        go();
      });
      row.addEventListener('keydown', (ev) => {
        if ((ev.key === 'Enter' || ev.key === ' ') && !ev.target.closest('button, a')) {
          ev.preventDefault();
          go();
        }
      });
    });
    root.querySelectorAll('[data-sched-mark-done]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const blk = (boot.calendar?.blocks || []).find((b) => b.eventId === btn.dataset.schedMarkDone);
        if (blk) setScheduleBlockCompleted(blk.eventId, true, blk, 'manual');
      });
    });
    root.querySelectorAll('[data-sched-undo]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const blk = (boot.calendar?.blocks || []).find((b) => b.eventId === btn.dataset.schedUndo);
        setScheduleBlockCompleted(btn.dataset.schedUndo, false, blk, 'manual');
      });
    });
    root.querySelectorAll('[data-sched-dismiss]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        dismissScheduleDebt(btn.dataset.schedDismiss);
      });
    });
    document.getElementById('btn-forgive-all-debt')?.addEventListener('click', () => {
      const ids = qState.debtBlocks.map((b) => b.eventId);
      if (ids.length) dismissScheduleDebt(ids);
    });
  }

  function openReferenceSheetDialog(prefill = {}) {
    let dlg = document.getElementById('ref-sheet-gen-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'ref-sheet-gen-dialog';
      dlg.className = 'member-dialog playbook-sheet';
      dlg.tabIndex = -1;
      dlg.setAttribute('aria-labelledby', 'ref-gen-title');
      dlg.addEventListener('click', (ev) => {
        if (ev.target === dlg) dlg.close();
      });
      document.body.appendChild(dlg);
    }
    const defaultLang = window.StudyI18n?.getLang?.() === 'nb' ? 'nb' : 'en';
    const topicsStr = Array.isArray(prefill.topics) ? prefill.topics.join(', ') : String(prefill.topics || '');
    const signedIn = Boolean(window.StudyCommunity?.isSignedIn?.());
    const userSchool = prefill.school || window.StudyCommunity?.getCurrentProfile?.()?.school || '';

    dlg.innerHTML = `
      <div class="playbook-head">
        <div>
          <span class="eyebrow">Study-OS Reference Library · Zero Duplicates</span>
          <h2 id="ref-gen-title" style="margin:2px 0 4px">Generate Course Reference Sheet</h2>
          <p class="muted" style="margin:0;font-size:13px">Builds a structured Course Index, KaTeX formulas, original mini-examples &amp; exam pitfalls with <b>Gemini 4 Hydrogen</b>. Deduplicated by course code so every classmate gets it instantly.</p>
        </div>
        <button type="button" class="ios-done-btn" id="ref-gen-done">Done</button>
      </div>
      <div class="playbook-body">
        <article class="playbook-card">
          ${!signedIn ? `
            <div class="ai-set-auth-note" style="margin-bottom:12px">
              <div>
                <strong>Sign in free to generate community reference sheets</strong>
                <small class="muted" style="display:block">Generated sheets are shared cleanly under Notes for everyone taking this course.</small>
              </div>
              <button type="button" class="primary-btn" id="ref-gen-signin" style="padding:6px 12px;font-size:12.5px">Sign in</button>
            </div>
          ` : ''}
          <div class="ai-set-grid-2">
            <label class="field-label">Course code
              <input type="text" id="ref-gen-code" maxlength="20" value="${esc(prefill.code || '')}" placeholder="e.g. BE-111, TDT4100, EXC3401" required>
            </label>
            <label class="field-label">University / School
              <input type="text" id="ref-gen-school" maxlength="48" value="${esc(userSchool)}" placeholder="e.g. UiA, BI Oslo, NTNU, UiO">
            </label>
          </div>
          <label class="field-label" style="margin-top:8px">Course title
            <input type="text" id="ref-gen-course-title" maxlength="140" value="${esc(prefill.title || '')}" placeholder="e.g. Innføring i finansregnskap" required>
          </label>
          <div class="ai-set-grid-2" style="margin-top:8px">
            <label class="field-label">Syllabus / Canvas modules <small class="muted">(comma-separated)</small>
              <input type="text" id="ref-gen-topics" maxlength="800" value="${esc(topicsStr)}" placeholder="e.g. Balanse, Resultatregnskap, Periodisering, Kontantstrøm">
            </label>
            <label class="field-label">Language
              <select id="ref-gen-lang">
                <option value="nb" ${defaultLang === 'nb' ? 'selected' : ''}>Norsk (Bokmål)</option>
                <option value="en" ${defaultLang === 'en' ? 'selected' : ''}>English</option>
              </select>
            </label>
          </div>
          <div class="row-between" style="margin:8px 0 4px;gap:8px;flex-wrap:wrap">
            <label class="field-label" for="ref-gen-notes" style="margin:0">Syllabus, lecture slides, or curriculum book PDF <small class="muted">(optional — parsed locally in browser)</small></label>
            <label class="ghost-btn" style="padding:4px 10px;font-size:12px;cursor:pointer">
              Drop / Choose PDF
              <input type="file" id="ref-gen-pdf-input" accept=".pdf" hidden>
            </label>
          </div>
          <textarea id="ref-gen-notes" rows="3" maxlength="12500" placeholder="Optional: paste learning objectives or drop a curriculum book / slides PDF above…"></textarea>
          <small class="muted" id="ref-gen-pdf-status" style="display:block;margin-top:4px;color:var(--accent)"></small>
          <label class="contrib-optin-row" style="margin-top:8px">
            <input type="checkbox" id="ref-gen-private">
            <span>
              <strong>Keep Private (My Curriculum Book / PDF)</strong>
              <small class="muted">Synthesizes an original private Reference Sheet saved only to your device (Åndsverkloven § 26). Uncheck to publish a shared Community Sheet from public course topics.</small>
            </span>
          </label>
          <label class="contrib-optin-row" id="ref-gen-attest-row" style="margin-top:8px">
            <input type="checkbox" id="ref-gen-attest" checked>
            <span>
              <strong>Original &amp; copyright-safe contribution</strong>
              <small class="muted">I confirm I am only sharing public course topics / learning objectives or my own notes — never copyrighted third-party PDFs (e.g. Studocu or textbooks).</small>
            </span>
          </label>
          <div class="row-actions" style="margin-top:12px;align-items:center;flex-wrap:wrap">
            <button type="button" class="primary-btn" id="ref-gen-submit" ${!signedIn ? 'disabled' : ''}>Generate Reference Sheet</button>
            <span class="muted" id="ref-gen-status" role="status" style="font-size:12.5px"></span>
          </div>
        </article>
      </div>
    `;

    dlg.querySelector('#ref-gen-done')?.addEventListener('click', () => dlg.close());
    dlg.querySelector('#ref-gen-signin')?.addEventListener('click', async () => {
      dlg.close();
      const ok = await window.StudyCommunity.requireProfile({ forcePrompt: true });
      if (ok) openReferenceSheetDialog(prefill);
    });
    const privBoxEl = dlg.querySelector('#ref-gen-private');
    const attestRowEl = dlg.querySelector('#ref-gen-attest-row');
    const syncPrivateUi = () => {
      const isPriv = Boolean(privBoxEl?.checked);
      if (attestRowEl) attestRowEl.hidden = isPriv;
      const submitBtn = dlg.querySelector('#ref-gen-submit');
      if (submitBtn && !submitBtn.disabled) {
        submitBtn.textContent = isPriv ? 'Generate Private Reference Sheet' : 'Generate Reference Sheet';
      }
    };
    privBoxEl?.addEventListener('change', syncPrivateUi);
    dlg.querySelector('#ref-gen-pdf-input')?.addEventListener('change', async (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      const pdfStatusEl = dlg.querySelector('#ref-gen-pdf-status');
      const notesEl = dlg.querySelector('#ref-gen-notes');
      if (pdfStatusEl) pdfStatusEl.textContent = `Extracting text locally from ${file.name}…`;
      try {
        if (!window.StudyPdf?.extractFileText) throw new Error('PDF reader is still loading — try again.');
        const res = await window.StudyPdf.extractFileText(file, 12000, 30);
        if (!res?.text) throw new Error('No selectable text found in this PDF.');
        if (notesEl) notesEl.value = res.text.slice(0, 12000);
        if (privBoxEl) {
          privBoxEl.checked = true;
          syncPrivateUi();
        }
        const titleEl = dlg.querySelector('#ref-gen-course-title');
        if (titleEl && !titleEl.value.trim()) {
          titleEl.value = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').slice(0, 100);
        }
        if (pdfStatusEl) pdfStatusEl.textContent = `Extracted ${res.text.length.toLocaleString()} chars (${res.pagesRead}/${res.totalPages} pages) locally — Private mode enabled.`;
      } catch (err) {
        if (pdfStatusEl) pdfStatusEl.textContent = err?.message || 'Could not read PDF.';
      } finally {
        ev.target.value = '';
      }
    });
    dlg.querySelector('#ref-gen-submit')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const statusEl = dlg.querySelector('#ref-gen-status');
      const code = (dlg.querySelector('#ref-gen-code')?.value || '').trim();
      const school = (dlg.querySelector('#ref-gen-school')?.value || '').trim();
      const title = (dlg.querySelector('#ref-gen-course-title')?.value || '').trim();
      const topics = (dlg.querySelector('#ref-gen-topics')?.value || '').split(',').map((s) => s.trim()).filter(Boolean);
      const syllabusNotes = (dlg.querySelector('#ref-gen-notes')?.value || '').trim();
      const language = dlg.querySelector('#ref-gen-lang')?.value === 'nb' ? 'nb' : 'en';
      const privateOnly = Boolean(dlg.querySelector('#ref-gen-private')?.checked);
      const attestedOriginal = Boolean(dlg.querySelector('#ref-gen-attest')?.checked);

      if (!code || !title) {
        statusEl.textContent = 'Enter both a course code and title.';
        return;
      }
      if (!privateOnly && !attestedOriginal) {
        statusEl.textContent = 'Check the confirmation box first.';
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Generating (~20–35s)…';
      statusEl.textContent = privateOnly
        ? 'Building your private Reference Sheet with Gemini 4 Hydrogen (never stored publicly)…'
        : 'Checking for existing sheet & building with Gemini 4 Hydrogen…';
      try {
        const res = await window.StudyCommunity.generateReferenceSheet({
          courseKey: prefill.courseKey || '',
          code,
          school,
          title,
          topics,
          syllabusNotes,
          language,
          privateOnly,
          attestedOriginal: privateOnly ? false : true,
        });
        if (res?.status === 'generating') {
          statusEl.textContent = res.message || 'Already being generated — check Notes in ~30 seconds!';
          btn.disabled = false;
          syncPrivateUi();
          return;
        }
        if (res?.privateOnly && res?.sheet?.markdown) {
          const PRIV_KEY = 'study-os-private-sheets-v1';
          let existingPriv = [];
          try { existingPriv = JSON.parse(localStorage.getItem(PRIV_KEY) || '[]'); } catch { existingPriv = []; }
          const nextItem = {
            id: res.sheet.id || `priv-${Date.now()}`,
            courseKey: res.sheet.courseKey || code,
            code: res.sheet.code || code,
            school: res.sheet.school || school,
            title: res.sheet.title || title,
            markdown: res.sheet.markdown,
            updatedAt: Date.now(),
          };
          const mergedPriv = [nextItem, ...(Array.isArray(existingPriv) ? existingPriv.filter((x) => x && x.id !== nextItem.id) : [])].slice(0, 25);
          try { localStorage.setItem(PRIV_KEY, JSON.stringify(mergedPriv)); } catch {}
          dlg.close();
          toast(`Created private ${code} Reference Sheet!`);
          navigate('references', { refDoc: `priv:${nextItem.id}` });
          return;
        }
        const key = res?.sheet?.courseKey;
        try {
          window.StudyWebTelemetry?.track?.('feature_use', `${res?.deduplicated ? 'ref_sheet:dedup:' : 'ref_sheet:gen:'}${String(key || code).toLowerCase().slice(0, 24)}`);
        } catch {}
        dlg.close();
        toast(res?.deduplicated ? `Opened existing ${code} Reference Sheet!` : `Created ${code} Reference Sheet!`);
        if (key) {
          navigate('references', { refDoc: `comm:${key}` });
        } else {
          navigate('references');
        }
      } catch (err) {
        statusEl.textContent = err?.message || 'Could not generate reference sheet right now.';
        btn.disabled = false;
        syncPrivateUi();
      }
    });

    if (!dlg.open) dlg.showModal();
  }

  // ---------------------------------------------------------------------------
  let commDirSchoolFilter = 'all';
  let commDirQuery = '';

  async function renderCourseDirectory(targetRoot = null, opts = {}) {
    try {
      const { items, commSheets, approvedSets } = await fetchCommunityDirectoryData(!opts?.fromFilter);
      const commAssets = buildCommunityAssetIndex(commSheets, approvedSets, items);
      const root = targetRoot || document.getElementById('community-course-directory');
      if (!root) return;
      const isCompact = Boolean(opts && opts.compact);
      const currentIds = new Set(boot.catalog.map(course => String(course.canvasId || course.courseId?.split('-').pop() || '')));
      const currentCodes = new Set(boot.catalog.map(course => (course.code || '').toUpperCase().replace(/[\s-]+/g, '')));
      const isFillerTitle = (rawTitle, rawCode) => {
        const t = String(rawTitle || '').trim();
        if (/^(?:bachelor|master|msc|bsc|bba|mba|studieprogram|programrom|studentinformasjon|studieinformasjon|canvas\s*(?:guide|sandbox)|onboarding|bibliotek)\b/i.test(t)) return true;
        if (!String(rawCode || '').trim() && /\b(?:bachelor\s+(?:in|i)|master\s+(?:in|i)|degree\s+programme|studieprogram)\b/i.test(t)) return true;
        return false;
      };
      const seenNormCodes = new Set();
      const allShown = items.filter(course => {
        const hasCanvas = /^[1-9][0-9]{0,19}$/.test(course.canvasId || '');
        const hasEd = /^[1-9][0-9]{0,19}$/.test(course.edCourseId || '');
        const hasSharedLinks = Boolean(
          String(course.code || '').trim()
          && String(course.title || '').trim()
          && (
            safeOfficialAcademicUrl(course.officialExamUrl)
            || safeOfficialAcademicUrl(course.syllabusUrl)
            || (Array.isArray(course.examLinks) && course.examLinks.some((l) => safeOfficialAcademicUrl(l?.url)))
          )
        );
        if (!hasCanvas && !hasEd && !hasSharedLinks) return false;
        if (isProgramShellCourseSafe(course)) return false;
        if (isFillerTitle(course.title, course.code)) return false;
        const origin = course.canvasOrigin ? safeCanvasOrigin(course.canvasOrigin) : '';
        const filterSchool = (typeof course.school === 'string' && course.school.trim())
          ? course.school.trim()
          : (origin ? schoolLabelForCanvasOrigin(origin) : '');
        const isBi = origin === 'https://canvas.bi.no'
          || origin === 'https://bi.instructure.com'
          || canonicalSchoolSlug(filterSchool, origin) === 'BI';
        if (hasCanvas && isBi && currentIds.has(course.canvasId)) return false;
        const normCode = (course.code || '').toUpperCase().replace(/[\s-]+/g, '');
        if (isBi && normCode && currentCodes.has(normCode)) return false;
        const dedupeKey = normCode ? `${(filterSchool || '').toLowerCase()}:${normCode}` : `${(filterSchool || '').toLowerCase()}:${String(course.title || '').toLowerCase()}`;
        if (seenNormCodes.has(dedupeKey)) return false;
        seenNormCodes.add(dedupeKey);
        return true;
      });
      if (!allShown.length) {
        if (isCompact) {
          root.innerHTML = '<p class="muted" style="padding:10px 2px;font-size:13px">No community courses synced yet — connect Canvas Sync to share a subject.</p>';
          root.hidden = false;
        } else {
          root.hidden = true;
        }
        return;
      }

      const schoolCounts = new Map();
      for (const c of allShown) {
        const origin = c.canvasOrigin ? safeCanvasOrigin(c.canvasOrigin) : '';
        const sName = (typeof c.school === 'string' && c.school.trim())
          ? c.school.trim()
          : (origin ? schoolLabelForCanvasOrigin(origin) : 'Other');
        schoolCounts.set(sName, (schoolCounts.get(sName) || 0) + 1);
      }
      const schoolList = [...schoolCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      if (commDirSchoolFilter !== 'all' && !schoolCounts.has(commDirSchoolFilter)) {
        commDirSchoolFilter = 'all';
      }

      const qLow = commDirQuery.trim().toLowerCase();
      const shown = allShown.filter((course) => {
        const origin = course.canvasOrigin ? safeCanvasOrigin(course.canvasOrigin) : '';
        const sName = (typeof course.school === 'string' && course.school.trim())
          ? course.school.trim()
          : (origin ? schoolLabelForCanvasOrigin(origin) : 'Other');
        if (commDirSchoolFilter !== 'all' && sName !== commDirSchoolFilter) return false;
        if (qLow) {
          const hay = `${course.code || ''} ${course.title || ''} ${sName} ${(course.topics || []).join(' ')}`.toLowerCase();
          if (!hay.includes(qLow)) return false;
        }
        return true;
      });

      const schoolPillsHtml = schoolList.length > 1
        ? `<div class="comm-dir-pills" role="group" aria-label="Filter community courses by school">
            <button type="button" class="preset-chip ${commDirSchoolFilter === 'all' ? 'active' : ''}" data-comm-school="all">All (${allShown.length})</button>
            ${schoolList.map(([name, cnt]) => `<button type="button" class="preset-chip ${commDirSchoolFilter === name ? 'active' : ''}" data-comm-school="${esc(name)}">${esc(name)} (${cnt})</button>`).join('')}
          </div>`
        : '';

      const canPatchGridOnly = Boolean(opts?.fromFilter && root.querySelector('.courses-grid') && root.querySelector('[data-comm-search]'));
      if (canPatchGridOnly) {
        root.querySelectorAll('[data-comm-school]').forEach((btn) => {
          btn.classList.toggle('active', (btn.dataset.commSchool || 'all') === commDirSchoolFilter);
        });
      } else {
        root.innerHTML = `
        <div class="row-between" style="flex-wrap:wrap;gap:10px;margin-bottom:10px">
          <div>
            <${isCompact ? 'h3' : 'h2'} style="margin:0;${isCompact ? 'font-size:15.5px' : ''}">Community synced courses (${allShown.length})</${isCompact ? 'h3' : 'h2'}>
            <p class="muted" style="margin:2px 0 0;font-size:13px">Openly shared course syllabi, reference sheets &amp; practice sets across universities — zero personal files shared.</p>
          </div>
          <input type="search" class="comm-dir-search" data-comm-search placeholder="Filter courses or modules…" value="${esc(commDirQuery)}" aria-label="Filter community courses">
        </div>
        ${schoolPillsHtml}
        <div class="courses-grid"></div>
      `;
      }

      const grid = root.querySelector('.courses-grid');
      if (!shown.length) {
        grid.innerHTML = '<p class="muted" style="grid-column:1/-1;margin:8px 0">No community courses match that filter.</p>';
      } else {
        grid.innerHTML = shown.map((course, idx) => {
          const topics = Array.isArray(course.topics) ? course.topics : [];
          const contrib = Number(course.contributorCount || 1);
          const origin = course.canvasOrigin ? safeCanvasOrigin(course.canvasOrigin) : '';
          const schoolName = (typeof course.school === 'string' && course.school.trim())
            ? course.school.trim()
            : (origin ? schoolLabelForCanvasOrigin(origin) : '');
          const courseInst = resolveDbhInstForSchool(schoolName, origin);
          const dbhEntry = course.code ? (window.StudyMajorTracks?.getDbhEntry?.(course.code, courseInst) || null) : null;
          const dbhPillHtml = dbhEntry
            ? renderDbhPillHtml(dbhEntry, {
                code: course.code || dbhEntry.code,
                inst: dbhEntry.inst || courseInst,
                name: course.title || dbhEntry.name,
                school: schoolName || dbhEntry.school,
              })
            : '';
          const examFmtPillHtml = renderExamFormatPillHtml(
            resolveExamFormatPill(course.examFormat || course.examInfo || null, dbhEntry?.examFormat || null)
          );
          const lastSeenMs = typeof course.lastSeenAt === 'number'
            ? course.lastSeenAt
            : Date.parse(String(course.lastSeenAt || ''));
          const fresh = Number.isFinite(lastSeenMs) && lastSeenMs > 0
            ? getSyncFreshnessSafe(lastSeenMs, 14)
            : null;
          const syncAge = Number.isFinite(lastSeenMs) && lastSeenMs > 0
            ? window.StudyUI?.formatSyncAge?.(lastSeenMs)
            : null;
          const syncAgeHtml = syncAge
            ? ` · <span class="course-sync-age" title="${esc(syncAge.full)}">${esc(syncAge.short)}</span>`
            : '';
          const staleChipHtml = fresh?.stale && fresh.ageDays != null
            ? `<button type="button" class="stale-sync-chip" data-comm-resync="${idx}" title="Syllabus last synced ${Number(fresh.ageDays)} days ago — refresh via Canvas">Synced ${Number(fresh.ageDays)}d ago · Refresh ${uiIco('refresh', { size: 12 })}</button>`
            : '';
          const topicsHtml = topics.length
            ? `<div class="community-course-topics">${topics.slice(0, 5).map(t => `<span class="topic-mini-chip">${esc(t)}</span>`).join('')}${topics.length > 5 ? `<span class="topic-mini-chip">+${topics.length - 5}</span>` : ''}</div>`
            : '';
          const edHost = /^(?:[a-z]{2}\.)?edstem\.org$/.test(course.edHost || '') ? course.edHost : 'eu.edstem.org';
          const mySets = window.StudySets?.getSetsForCourse?.(course.code || '', course.title || '') || [];
          const matchedSheet = commAssets.findMatchedSheet(course.code, {
            courseKey: course.courseKey || course.id || '',
            school: schoolName,
            canvasOrigin: origin,
          });
          const commApproved = commAssets.findMatchedApprovedSets(course.code, {
            courseKey: course.courseKey || course.id || '',
            school: schoolName,
            canvasOrigin: origin,
          });
          const practiceBtnHtml = mySets.length
            ? `<button type="button" class="primary-btn" data-comm-launch-set="${esc(mySets[0].id)}">Practice Set (${mySets.length})</button>`
            : commApproved.length
              ? `<button type="button" class="primary-btn" data-comm-launch-approved="${esc(commApproved[0].id)}">Practice (${commApproved[0].questionCount} Qs)</button>`
              : '';
          const refSheetBtnHtml = matchedSheet
            ? `<button type="button" class="ghost-btn" data-comm-open-sheet="${esc(matchedSheet.courseKey)}">${matchedSheet.status === 'verified' ? `${uiIco('star', { size: 12 })} Reference Sheet` : 'Reference Sheet'}</button>`
            : `<button type="button" class="ghost-btn" data-comm-gen-sheet="${idx}">+ Ref Sheet</button>`;
          const examInfo = resolveCourseExamInfo(course, schoolName, origin);
          const commBp = (course.examBlueprint && Array.isArray(course.examBlueprint.topics) && course.examBlueprint.topics.length)
            ? course.examBlueprint
            : null;
          const commBpStripHtml = commBp
            ? (() => {
                const samples = Math.max(1, Number(commBp.sampleCount || 1));
                const hrs = Math.round(((Number(commBp.durationMin) || 180) / 60) * 10) / 10;
                const topStr = commBp.topics.slice(0, 2).map((t) => `${t.name} ${Math.round(Number(t.weightPct) || 0)}%`).join(' · ');
                return `<div class="exam-blueprint-strip">
                  <span>Blueprint (${samples} paper${samples === 1 ? '' : 's'} · ${hrs}h): <b>${esc(topStr)}</b></span>
                  <button type="button" class="ghost-btn" style="padding:3px 8px;font-size:11.5px;flex-shrink:0" data-comm-blueprint="${idx}">Blueprint Drill →</button>
                </div>`;
              })()
            : '';
          const provChipsHtml = [
            matchedSheet?.status === 'verified' ? `<span class="topic-mini-chip" style="color:var(--accent)">${uiIco('check', { size: 11 })} Official Syllabus</span>` : '',
            topics.length ? `<span class="topic-mini-chip">${uiIco('check', { size: 11 })} Canvas Modules</span>` : '',
            commApproved.length ? `<span class="topic-mini-chip" style="color:var(--accent)">${uiIco('check', { size: 11 })} Verified Original Drills</span>` : '',
            commBp ? `<span class="topic-mini-chip" style="color:var(--accent)">${uiIco('check', { size: 11 })} Exam Blueprint</span>` : '',
            examInfo.isShared && examInfo.url
              ? `<a class="topic-mini-chip" style="color:var(--accent);text-decoration:none" target="_blank" rel="noopener" href="${esc(examInfo.url)}" title="${esc(examInfo.tooltip)}">${uiIco('external', { size: 11 })} Past Exams${examInfo.count > 1 ? ` (${examInfo.count})` : ''}</a>`
              : '',
          ].filter(Boolean).join('');
          return `<article class="course-card">
            <div>
              <div class="row-between" style="margin:0 0 8px;gap:6px">
                <span class="course-code-pill">${esc(course.code || `${schoolName || 'Community'} Course`)}</span>
                <div class="row-actions" style="gap:5px">
                  ${schoolName ? `<span class="course-school-pill">${esc(schoolName)}</span>` : ''}
                  <span class="badge ${course.verified ? 'good' : ''}">${course.verified ? 'Verified' : 'Community'}</span>
                </div>
              </div>
              <h3 class="course-card-title" style="cursor:default">${esc(course.title)}</h3>
              <p class="muted course-contrib-meta">
                ${contrib} student${contrib === 1 ? '' : 's'} synced${syncAgeHtml}${topics.length ? ` · ${topics.length} module${topics.length === 1 ? '' : 's'}` : ''}
                ${/^[1-9][0-9]{0,19}$/.test(course.canvasId || '') && origin ? ` · <a target="_blank" rel="noopener" href="${esc(origin)}/courses/${course.canvasId}">Canvas ↗</a>` : ''}
                ${/^[1-9][0-9]{0,19}$/.test(course.edCourseId || '') ? ` · <a target="_blank" rel="noopener" href="https://${edHost}/courses/${course.edCourseId}">Ed ↗</a>` : ''}
                ${examInfo.url ? ` · <a target="_blank" rel="noopener" href="${esc(examInfo.url)}" title="${esc(examInfo.tooltip)}">${uiIco('external', { size: 12 })} Past Exams${examInfo.count > 1 ? ` (${examInfo.count})` : ''}</a>` : ''}
                ${examInfo.syllabusUrl && examInfo.syllabusUrl !== examInfo.url ? ` · <a target="_blank" rel="noopener" href="${esc(examInfo.syllabusUrl)}">Syllabus ↗</a>` : ''}
              </p>
              ${(dbhPillHtml || examFmtPillHtml || staleChipHtml) ? `<div class="course-dbh-row">${dbhPillHtml}${examFmtPillHtml}${staleChipHtml}</div>` : ''}
              ${provChipsHtml ? `<div class="community-course-topics" style="margin-bottom:5px">${provChipsHtml}</div>` : ''}
              ${topicsHtml}
              ${commBpStripHtml}
            </div>
            <div class="course-actions">
              ${practiceBtnHtml}
              <button type="button" class="${practiceBtnHtml ? 'ghost-btn' : 'primary-btn'}" data-comm-gen="${idx}">${practiceBtnHtml ? '+ New Set' : 'Build Study Set'}</button>
              ${refSheetBtnHtml}
              <button type="button" class="ghost-btn" data-comm-exam-pdf="${idx}" title="Import a local past-exam PDF privately">+ Exam PDF</button>
              <button type="button" class="ghost-btn" data-comm-ai="${idx}">Ask Adamlite</button>
            </div>
          </article>`;
        }).join('');
      }

      bindDbhPillClicks(grid);
      grid.querySelectorAll('[data-comm-resync]').forEach((btn) => {
        btn.addEventListener('click', () => openBiSyncHub());
      });

      if (!canPatchGridOnly) {
        root.querySelectorAll('[data-comm-school]').forEach((btn) => {
          btn.addEventListener('click', () => {
            commDirSchoolFilter = btn.dataset.commSchool || 'all';
            renderCourseDirectory(targetRoot, { ...opts, fromFilter: true });
          });
        });
        const searchEl = root.querySelector('[data-comm-search]');
        if (searchEl) {
          let dirTimer = null;
          searchEl.addEventListener('input', () => {
            commDirQuery = searchEl.value;
            clearTimeout(dirTimer);
            dirTimer = setTimeout(() => {
              renderCourseDirectory(targetRoot, { ...opts, fromFilter: true });
            }, 140);
          });
        }
      }
      grid.querySelectorAll('[data-comm-launch-set]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const set = (window.StudySets?.list?.() || []).find((s) => s.id === btn.dataset.commLaunchSet);
          if (set) window.StudySets?.launchSet?.(set);
        });
      });
      grid.querySelectorAll('[data-comm-launch-approved]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const found = (approvedSets || []).find((s) => s.id === btn.dataset.commLaunchApproved);
          if (!found || !window.StudySets?.launchSet) return;
          const setPayload = {
            id: found.id,
            title: found.title,
            courseCode: found.code,
            courseTitle: found.courseTitle,
            school: found.school,
            modelLabel: 'Community Verified',
            questions: found.questions,
          };
          let toLaunch = setPayload;
          try {
            if (window.StudySets?.save) toLaunch = window.StudySets.save(setPayload, { sync: false });
          } catch {}
          window.StudySets.launchSet(toLaunch);
        });
      });
      grid.querySelectorAll('[data-comm-open-sheet]').forEach((btn) => {
        btn.addEventListener('click', () => {
          navigate('references', { refDoc: `comm:${btn.dataset.commOpenSheet}` });
        });
      });
      grid.querySelectorAll('[data-comm-gen-sheet]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const course = shown[Number(btn.dataset.commGenSheet)];
          if (!course) return;
          openReferenceSheetDialog({
            courseKey: course.courseKey || '',
            code: course.code || '',
            title: course.title || '',
            school: course.school || '',
            topics: Array.isArray(course.topics) ? course.topics : [],
          });
        });
      });
      grid.querySelectorAll('[data-comm-gen]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const course = shown[Number(btn.dataset.commGen)];
          if (!course || !window.StudySets?.openGenerator) return;
          window.StudySets.openGenerator({
            courseCode: course.code || '',
            courseTitle: course.title || '',
            school: course.school || '',
            topics: Array.isArray(course.topics) ? course.topics : [],
            blueprint: course.examBlueprint || null,
          });
        });
      });
      grid.querySelectorAll('[data-comm-blueprint]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const course = shown[Number(btn.dataset.commBlueprint)];
          if (!course || !window.StudySets?.openGenerator) return;
          window.StudySets.openGenerator({
            tab: 'gemini',
            courseCode: course.code || '',
            courseTitle: course.title || '',
            school: course.school || '',
            topics: Array.isArray(course.topics) ? course.topics : [],
            blueprint: course.examBlueprint || null,
          });
        });
      });
      grid.querySelectorAll('[data-comm-exam-pdf]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const course = shown[Number(btn.dataset.commExamPdf)];
          if (!course || !window.StudySets?.openExamPdfImporter) return;
          window.StudySets.openExamPdfImporter({
            courseCode: course.code || '',
            courseTitle: course.title || '',
            school: course.school || '',
            topics: Array.isArray(course.topics) ? course.topics : [],
          });
        });
      });
      grid.querySelectorAll('[data-comm-ai]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const course = shown[Number(btn.dataset.commAi)];
          if (course && window.StudyAiTutor?.openForCourse) window.StudyAiTutor.openForCourse(course);
        });
      });
      root.hidden = false;
    } catch {}
  }

  // STATE MUTATIONS (Local Python Server + Static Web Browser Fallback)
  // ---------------------------------------------------------------------------
  async function setQuestionStatus(questionIds, status, resetWork = false) {
    if (isDevSandbox()) return;
    const ws = isStaticWeb ? loadWebState() : null;
    const records = ws ? ws.records : boot.progress.records;
    const updatedAt = new Date().toISOString();
    for (const qid of questionIds) {
      const rec = (records[qid] = records[qid] || {});
      rec.status = status;
      if (status === 'done') {
        rec.aiAssisted = false;
        rec.clearCount = Math.max(1, Number(rec.clearCount || 0));
      }
      if (isStaticWeb) rec.updatedAt = updatedAt;
      if (resetWork) {
        const pending = pendingDrafts.get(qid);
        if (pending) {
          clearTimeout(pending.timer);
          pendingDrafts.delete(qid);
        }
        delete rec.savedDraft;
        delete rec.savedChoice;
        delete rec.savedWiseflow;
        delete rec.checkedRubricIndices;
        rec.draftResetAt = updatedAt;
      }
    }
    if (ws) {
      if (saveWebState(ws)) {
        window.StudyCommunity.queueStatsSync();
        queueCloudSync();
      }
      recomputeWebAnalytics();
      updateHeaderStats();
      return;
    }
    await apiPost('/api/progress/status', { questionIds, status, resetWork });
  }

  async function saveDraft(questionId, fields) {
    if (isDevSandbox()) return;
    const ws = isStaticWeb ? loadWebState() : null;
    const records = ws ? ws.records : boot.progress.records;
    const rec = (records[questionId] = records[questionId] || {});
    const prevDraftSec = Math.max(0, Number(rec.draftActiveSec) || 0);
    const incomingActiveSec = Math.min(14400, Math.max(0, Math.round(Number(fields.activeElapsedSec) || 0)));
    Object.assign(rec, {
      ...(fields.draft !== undefined ? { savedDraft: fields.draft } : {}),
      ...(fields.choice !== undefined ? { savedChoice: fields.choice } : {}),
      ...(fields.wiseflowAnswers !== undefined ? { savedWiseflow: fields.wiseflowAnswers } : {}),
      ...(fields.checkedRubricIndices !== undefined ? { checkedRubricIndices: Array.isArray(fields.checkedRubricIndices) ? [...fields.checkedRubricIndices] : [] } : {}),
      ...(fields.draftImages !== undefined ? { savedDraftImages: Array.isArray(fields.draftImages) ? fields.draftImages.slice(0, 8) : [] } : {}),
      ...(incomingActiveSec >= 30 && rec.status !== 'done' ? { draftActiveSec: Math.max(prevDraftSec, incomingActiveSec) } : {}),
    });
    const draftMinCrossed = Math.floor((Number(rec.draftActiveSec) || 0) / 120) > Math.floor(prevDraftSec / 120);
    const hasWf = isRecord(rec.savedWiseflow) && Object.values(rec.savedWiseflow).some((v) => String(v ?? '').trim() !== '');
    const hasWork = Boolean(
      (typeof rec.savedDraft === 'string' && rec.savedDraft.trim())
      || (rec.savedChoice !== undefined && rec.savedChoice !== null)
      || hasWf
      || (Array.isArray(rec.savedDraftImages) && rec.savedDraftImages.length)
      || (Number(rec.draftActiveSec) || 0) >= 60
    );
    if (hasWork) {
      delete rec.draftResetAt;
      if (!rec.status || rec.status === 'not_started') {
        rec.status = 'in_progress';
      }
    }
    if (ws) {
      rec.updatedAt = new Date().toISOString();
      if (saveWebState(ws)) boot.progress.records = ws.records;
      if (draftMinCrossed) window.StudyCommunity?.queueStatsSync?.();
      return;
    }
    if (draftMinCrossed) window.StudyCommunity?.queueStatsSync?.();
    try {
      await apiPost('/api/progress/draft', { questionId, ...fields });
    } catch {}
  }

  function debouncedSaveDraft(questionId, fields) {
    if (isDevSandbox()) return;
    const pending = pendingDrafts.get(questionId);
    if (pending) clearTimeout(pending.timer);
    const next = { fields: { ...pending?.fields, ...fields } };
    next.timer = setTimeout(() => {
      pendingDrafts.delete(questionId);
      saveDraft(questionId, next.fields);
    }, 450);
    pendingDrafts.set(questionId, next);
  }

  function flushPendingDrafts() {
    for (const [qid, pending] of pendingDrafts) {
      clearTimeout(pending.timer);
      saveDraft(qid, pending.fields);
    }
    pendingDrafts.clear();
  }

  async function logAttempt(payload) {
    const aiAssisted = Boolean(payload.aiAssisted);
    const assisted = Boolean(payload.assisted || aiAssisted);
    if (isDevSandbox()) {
      const qAcc = Number(payload.qualityAccuracy || 0);
      const effSec = Number(payload.activeSec || 1) + Number(payload.hintsUsed || 0) * Number(payload.hintHandicapSec || 30);
      const aiSec = Number(payload.aiParSec || 120);
      const closedBookRefUsed = payload.profile === 'exam' && Boolean(payload.refUsed) && !payload.openBookExam;
      const beatAi = qAcc >= 0.85 && Number(payload.hintsUsed || 0) === 0 && !closedBookRefUsed && !assisted && effSec <= aiSec;
      const autoGraded = isAutoGradedAttempt(payload);
      const maxPr = autoGraded ? 1.5 : 1.0;
      const paceRatio = qAcc < 0.6 ? 0.35 : Math.min(maxPr, aiSec / Math.max(1, effSec));
      const timestamp = new Date().toISOString();
      const attempt = { ...payload, assisted, aiAssisted, timestamp, qualityAccuracy: qAcc, effectiveSec: effSec, beatAi, paceRatio, devMode: true };
      const record = { status: payload.explicitStatus || (aiAssisted ? 'revisit' : (qAcc >= 0.75 ? 'done' : 'revisit')), aiAssisted, devMode: true };
      return { ok: true, devMode: true, attempt, record, analytics: boot.analytics };
    }
    if (isStaticWeb) {
      const pending = pendingDrafts.get(payload.questionId);
      if (pending) {
        clearTimeout(pending.timer);
        pendingDrafts.delete(payload.questionId);
      }
      const ws = loadWebState();
      const qAcc = Number(payload.qualityAccuracy || 0);
      const effSec = Number(payload.activeSec || 1) + Number(payload.hintsUsed || 0) * Number(payload.hintHandicapSec || 30);
      const aiSec = Number(payload.aiParSec || 120);
      const closedBookRefUsed = payload.profile === 'exam' && Boolean(payload.refUsed) && !payload.openBookExam;
      const beatAi = qAcc >= 0.85 && Number(payload.hintsUsed || 0) === 0 && !closedBookRefUsed && !assisted && effSec <= aiSec;
      const autoGraded = isAutoGradedAttempt(payload);
      const maxPr = autoGraded ? 1.5 : 1.0;
      const paceRatio = qAcc < 0.6 ? 0.35 : Math.min(maxPr, aiSec / Math.max(1, effSec));
      const verificationTier = payload.verificationTier || (
        autoGraded
          ? 'auto_graded'
          : (payload.source === 'ide_companion' || payload.ideVerified)
          ? 'ide_verified'
          : (aiSec >= 120 && effSec < aiSec * 0.12)
          ? 'fast_flag'
          : 'self_verified'
      );
      const rec = (ws.records[payload.questionId] = ws.records[payload.questionId] || {});
      const timestamp = new Date().toISOString();
      if (payload.draft !== undefined && payload.draft !== null) {
        const draftStr = String(payload.draft);
        if (draftStr.trim() || !payload.freshExamSit) {
          rec.savedDraft = draftStr;
        }
        if (draftStr.trim()) delete rec.draftResetAt;
      }
      if (payload.choice !== undefined && payload.choice !== null) {
        rec.savedChoice = payload.choice;
        delete rec.draftResetAt;
      }
      if (isRecord(payload.wiseflowAnswers)) {
        const hasIncomingWf = Object.values(payload.wiseflowAnswers).some((v) => String(v ?? '').trim() !== '');
        if (hasIncomingWf || !payload.freshExamSit) {
          rec.savedWiseflow = { ...payload.wiseflowAnswers };
        }
        if (hasIncomingWf) delete rec.draftResetAt;
      }
      if (Array.isArray(payload.checkedRubricIndices)) {
        rec.checkedRubricIndices = [...payload.checkedRubricIndices];
      }
      if (Array.isArray(payload.draftImages) && payload.draftImages.length) {
        rec.savedDraftImages = payload.draftImages.slice(0, 8);
      }
      const wasDone = rec.status === 'done';
      const keepDone = wasDone && Boolean(payload.freshExamSit || payload.replayMastered);
      if (aiAssisted) {
        rec.status = payload.explicitStatus || (keepDone ? 'done' : 'revisit');
        rec.aiAssisted = true;
        rec.lastAiAssistedAt = timestamp;
        rec.aiAssistedCount = (rec.aiAssistedCount || 0) + 1;
      } else {
        const computedStatus = qAcc >= 0.75 ? 'done' : (keepDone ? 'done' : 'revisit');
        rec.status = payload.explicitStatus || computedStatus;
        if (qAcc >= 0.75) {
          const prevClears = Math.max(Number(rec.clearCount || 0), wasDone ? 1 : 0);
          rec.clearCount = prevClears + 1;
          if (!assisted) rec.aiAssisted = false;
        }
      }
      delete rec.draftActiveSec;
      if (payload.dlpfcTier) rec.dlpfcTier = Number(payload.dlpfcTier);
      rec.updatedAt = timestamp;
      rec.lastAttemptAt = timestamp;
      rec.attemptCount = (rec.attemptCount || 0) + 1;
      if (beatAi) rec.beatAiCount = (rec.beatAiCount || 0) + 1;
      if (!aiAssisted && qAcc >= 0.85 && (!rec.pbEffectiveSec || effSec < rec.pbEffectiveSec)) rec.pbEffectiveSec = effSec;
      delete rec.lastUserGrade;
      rec.fsrs = scheduleAttemptFsrs(rec.fsrs, aiAssisted ? Math.min(qAcc, 0.5) : qAcc, Date.now());
      const attempt = { ...payload, assisted, aiAssisted, timestamp, qualityAccuracy: qAcc, effectiveSec: effSec, beatAi, paceRatio, verificationTier };
      ws.attempts.push(attempt);
      const saved = saveWebState(ws);
      if (saved) {
        window.StudyCommunity.queueStatsSync();
        const cMeta = (boot.catalog || []).find((c) => c.courseId === payload.courseId);
        const actLabel = cMeta ? `${cMeta.code} · ${cMeta.shortTitle || cMeta.title}` : '';
        window.StudyRooms.recordAttempt(actLabel, { questionId: payload.questionId });
        queueCloudSync();
      }
      recomputeWebAnalytics();
      updateHeaderStats();
      return { ok: saved, attempt, record: rec, analytics: boot.analytics };
    }
    const res = await apiPost('/api/attempt', { ...payload, assisted, aiAssisted });
    if (res.record) {
      delete res.record.draftActiveSec;
      boot.progress.records[payload.questionId] = res.record;
    }
    if (res.analytics) {
      boot.analytics = res.analytics;
      updateHeaderStats();
    }
    window.StudyCommunity?.queueStatsSync?.();
    queueCloudSync();
    return res;
  }

  async function setQuestionDifficulty(questionId, fsrsGrade) {
    if (isDevSandbox()) {
      return { ok: true, devMode: true, analytics: boot.analytics };
    }
    if (isStaticWeb) {
      const ws = loadWebState();
      const rec = (ws.records[questionId] = ws.records[questionId] || {});
      const override = applyDifficultyOverrideFsrs(rec.fsrs, fsrsGrade, rec.status, Date.now());
      rec.lastUserGrade = override.grade;
      rec.personalDifficulty = override.personalDifficulty;
      rec.status = (rec.aiAssisted && override.grade <= 2) ? 'revisit' : override.status;
      rec.fsrs = override.fsrs;
      rec.updatedAt = new Date().toISOString();
      saveWebState(ws);
      queueCloudSync();
      recomputeWebAnalytics();
      updateHeaderStats();
      return { ok: true, record: rec, analytics: boot.analytics };
    }
    const res = await apiPost('/api/progress/difficulty', { questionId, fsrsGrade });
    if (res.record) boot.progress.records[questionId] = res.record;
    if (res.analytics) {
      boot.analytics = res.analytics;
      updateHeaderStats();
    }
    queueCloudSync();
    return res;
  }

  async function setQuestionAiAssisted(questionId, aiAssisted, attemptTimestamp = '') {
    const flag = Boolean(aiAssisted);
    if (isDevSandbox()) {
      return { ok: true, devMode: true, record: { status: flag ? 'revisit' : 'done', aiAssisted: flag }, analytics: boot.analytics };
    }
    if (isStaticWeb) {
      const ws = loadWebState();
      const rec = (ws.records[questionId] = ws.records[questionId] || {});
      const wasAi = Boolean(rec.aiAssisted);
      let att = null;
      for (let i = ws.attempts.length - 1; i >= 0; i--) {
        const a = ws.attempts[i];
        if (!a || a.questionId !== questionId) continue;
        if (!attemptTimestamp || a.timestamp === attemptTimestamp) {
          att = a;
          break;
        }
      }
      const nowIso = new Date().toISOString();
      rec.aiAssisted = flag;
      if (att) {
        att.aiAssisted = flag;
        att.assisted = Boolean(flag || att.solutionPeeked);
        if (flag) {
          att.beatAi = false;
        } else {
          const qAcc = Number(att.qualityAccuracy || 0);
          const effSec = Number(att.effectiveSec || att.activeSec || 1);
          const aiSec = Number(att.aiParSec || 120);
          const closedBookRef = att.profile === 'exam' && Boolean(att.refUsed) && !att.openBookExam;
          att.beatAi = qAcc >= 0.85 && Number(att.hintsUsed || 0) === 0 && !closedBookRef && !att.assisted && effSec <= aiSec;
        }
      }
      if (flag) {
        rec.status = 'revisit';
        rec.lastAiAssistedAt = att?.timestamp || nowIso;
        if (!wasAi) rec.aiAssistedCount = (rec.aiAssistedCount || 0) + 1;
        rec.fsrs = scheduleAttemptFsrs(rec.fsrs, 0.5, Date.now());
      } else {
        if (wasAi && Number(rec.aiAssistedCount || 0) > 0) {
          rec.aiAssistedCount = Math.max(0, Number(rec.aiAssistedCount) - 1);
        }
        const qAcc = Number(att?.qualityAccuracy ?? 1);
        if (rec.status === 'revisit' && qAcc >= 0.75 && Number(rec.lastUserGrade || 3) >= 2) {
          rec.status = 'done';
        }
        rec.fsrs = scheduleAttemptFsrs(rec.fsrs, qAcc, Date.now());
      }
      rec.updatedAt = nowIso;
      saveWebState(ws);
      window.StudyCommunity.queueStatsSync();
      queueCloudSync();
      recomputeWebAnalytics();
      updateHeaderStats();
      return { ok: true, record: rec, attempt: att, analytics: boot.analytics };
    }
    const res = await apiPost('/api/progress/ai-assisted', { questionId, aiAssisted: flag, attemptTimestamp });
    if (res.record) boot.progress.records[questionId] = res.record;
    if (res.analytics) {
      boot.analytics = res.analytics;
      updateHeaderStats();
    }
    window.StudyCommunity?.queueStatsSync?.();
    queueCloudSync();
    return res;
  }

  async function logSession(payload) {
    const earnedCompletion = Boolean(
      payload?.calendarEventId && (Number(payload.reviewedCount || 0) > 0 || Number(payload.activeSec || 0) >= 60)
    );
    const matchedBlk = earnedCompletion
      ? (boot.calendar?.blocks || []).find((b) => b.eventId === payload.calendarEventId) || null
      : null;

    if (isDevSandbox()) {
      if (earnedCompletion) setScheduleBlockCompleted(payload.calendarEventId, true, matchedBlk, 'session');
      return { ok: true, devMode: true, analytics: boot.analytics };
    }
    if (isStaticWeb) {
      const ws = loadWebState();
      ws.sessions.push({ ...payload, endedAt: new Date().toISOString() });
      saveWebState(ws);
      if (earnedCompletion) {
        setScheduleBlockCompleted(payload.calendarEventId, true, matchedBlk, 'session');
      } else {
        queueCloudSync();
        recomputeWebAnalytics();
      }
      return { ok: true, analytics: boot.analytics };
    }
    const res = await apiPost('/api/session', payload);
    if (earnedCompletion) setScheduleBlockCompleted(payload.calendarEventId, true, matchedBlk, 'session');
    window.StudyCommunity?.queueStatsSync?.();
    queueCloudSync();
    return res;
  }

  function exportBackupFile() {
    if (!isStaticWeb) {
      window.location.href = '/api/export-backup';
      return;
    }
    flushPendingDrafts();
    const ws = loadWebState();
    const blob = new Blob(
      [
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            format: 'study-os-backup-v1',
            progress: { records: ws.records },
            attempts: ws.attempts,
            sessions: ws.sessions,
            customSchedule: ws.customSchedule,
            examResults: ws.examResults || {},
          },
          null,
          2
        ),
      ],
      { type: 'application/json' }
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'study-os-web-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }

  function bindCommandPalette() {
    const dialog = document.getElementById('cmd-palette-dialog');
    const input = document.getElementById('cmd-palette-input');
    const list = document.getElementById('cmd-palette-results');
    if (!dialog || !input || !list) return;
    let items = [];
    let selectedIdx = 0;

    // Lazy off-main-thread Rust/WASM full-text fuzzy search Worker (0 startup cost until first ⌘K!)
    let searchWorker = null;
    let searchWorkerBooted = false;
    let searchReqSeq = 0;
    let searchDebounceTimer = null;
    let latestWorkerHits = [];
    let latestWorkerQuery = '';
    const searchStats = { backend: 'pending', totalDocs: 0, lastQueryMs: 0, indexMs: 0 };
    window.StudySearchStats = searchStats;

    const leaveRunner = () => {
      if (!document.getElementById('view-runner')?.hidden) {
        document.getElementById('run-exit-btn')?.click();
      }
    };

    function materializeWorkerHit(hit) {
      const meta = hit?.meta || {};
      if (meta.type === 'course') {
        return {
          dedupeKey: `course:${meta.courseId}`,
          group: 'Courses',
          title: hit.title,
          sub: hit.sub,
          run: () => { leaveRunner(); navigate('course', { courseId: meta.courseId }); },
        };
      }
      if (meta.type === 'note') {
        return {
          dedupeKey: `note:${meta.refFile}`,
          group: 'Course Notes',
          title: hit.title,
          sub: hit.sub,
          run: () => { leaveRunner(); navigate('references', { refFile: meta.refFile }); },
        };
      }
      if (meta.type === 'question') {
        return {
          dedupeKey: `q:${meta.qid}`,
          group: 'Questions',
          title: hit.title,
          sub: hit.sub,
          run: async () => {
            leaveRunner();
            const cMeta = (boot.catalog || []).find((c) => c.courseId === meta.courseId);
            if (!cMeta || isCourseInMaintenanceForUser(meta.courseId)) {
              navigate('course', { courseId: meta.courseId });
              return;
            }
            try {
              const bank = await ensureCourseBank(meta.courseId);
              const rec = getProgressRecord(meta.qid);
              window.StudyRunner.startRun({
                courseMeta: cMeta,
                bank,
                questionIds: [meta.qid],
                mode: 'practice',
                profile: 'learning',
                replayMastered: rec?.status === 'done',
              });
            } catch {
              navigate('course', { courseId: meta.courseId });
            }
          },
        };
      }
      if (meta.type === 'emnebase') {
        return {
          dedupeKey: `eb:${meta.inst || ''}:${meta.code || ''}`,
          group: 'Emnebase',
          title: hit.title,
          sub: hit.sub,
          run: () => {
            if (typeof window.StudyGradesMetrics?.openModalForCourse === 'function') {
              window.StudyGradesMetrics.openModalForCourse({
                code: meta.code || '',
                inst: meta.inst || '',
                name: meta.name || '',
                school: meta.school || '',
              });
            } else {
              const href = resolveStaticWebHref(`./emnebase.html?q=${encodeURIComponent(meta.code || '')}`);
              window.open(href, '_blank', 'noopener');
            }
          },
        };
      }
      return null;
    }

    function ensureSearchWorker() {
      if (searchWorkerBooted) return;
      searchWorkerBooted = true;
      if (typeof Worker !== 'function') return;
      try {
        searchWorker = new Worker('./js/search-worker.js');
        searchWorker.addEventListener('message', (ev) => {
          const msg = ev.data || {};
          if (msg.type === 'ready') {
            searchStats.backend = msg.backend || 'js-fallback';
          } else if (msg.type === 'indexed') {
            searchStats.backend = msg.backend || searchStats.backend;
            searchStats.totalDocs = Number(msg.totalDocs || 0);
            if (msg.indexMs != null) searchStats.indexMs = Number(msg.indexMs);
            if (dialog.open && input.value.trim().length >= 2) {
              dispatchWorkerQuery(input.value.trim());
            }
          } else if (msg.type === 'results') {
            if (msg.reqId !== searchReqSeq) return;
            searchStats.backend = msg.backend || searchStats.backend;
            searchStats.totalDocs = Number(msg.totalDocs || searchStats.totalDocs);
            searchStats.lastQueryMs = Number(msg.queryMs || 0);
            latestWorkerQuery = String(msg.q || '');
            latestWorkerHits = Array.isArray(msg.hits)
              ? msg.hits.map(materializeWorkerHit).filter(Boolean)
              : [];
            if (dialog.open) renderList({ skipWorker: true });
          }
        });
        searchWorker.addEventListener('error', () => {
          searchWorker = null;
          searchStats.backend = 'main-fallback';
        });
        searchWorker.postMessage({
          type: 'init',
          wasmUrl: '../wasm/studyos_search.wasm',
          isStaticWeb,
          emnebaseUrl: '../emnebase.json',
          courses: (boot.catalog || []).map((c) => ({
            courseId: c.courseId,
            code: c.code,
            title: c.title,
            shortTitle: c.shortTitle,
            semester: c.semester,
            questionCount: c.questionCount,
          })),
          references: (boot.references || []).map((r) => ({
            file: r.file,
            code: r.code,
            title: r.title,
            semester: r.semester,
          })),
        });
      } catch {
        searchWorker = null;
        searchStats.backend = 'main-fallback';
      }
    }

    function dispatchWorkerQuery(rawQ) {
      if (!searchWorker || rawQ.length < 2) return;
      const reqId = ++searchReqSeq;
      searchWorker.postMessage({ type: 'query', reqId, q: rawQ, limit: 16, kindFilter: -1 });
    }

    function buildItems() {
      const out = [];
      for (const c of boot.catalog || []) {
        const mLocked = isCourseInMaintenanceForUser(c.courseId);
        const mInfo = getCourseMaintenance(c.courseId);
        out.push({
          dedupeKey: `course:${c.courseId}`,
          group: 'Courses',
          title: `${c.code} · ${c.title}`,
          sub: mLocked ? `${mInfo.badge} · ${mInfo.eta}` : `${c.questionCount} questions · Topics & practice`,
          keywords: `${c.code} ${c.title} ${c.shortTitle} course topics practice`,
          run: () => { leaveRunner(); navigate('course', { courseId: c.courseId }); },
        });
        out.push({
          dedupeKey: `exam:${c.courseId}`,
          group: 'Exams',
          title: `${c.code} Mock Exams`,
          sub: mLocked ? `${mInfo.badge} · ${mInfo.eta}` : (c.examInfo?.date ? `Exam ${c.examInfo.date}` : c.shortTitle),
          keywords: `${c.code} ${c.title} exam mock paper`,
          run: () => { leaveRunner(); navigate('exams', { focusCourseId: c.courseId }); },
        });
      }
      for (const r of boot.references || []) {
        out.push({
          dedupeKey: `note:${r.file}`,
          group: 'Course Notes',
          title: r.title,
          sub: `${r.code} · ${r.semester || 'Reference'}`,
          keywords: `${r.code} ${r.title} notes reference formula`,
          run: () => { leaveRunner(); navigate('references', { refFile: r.file }); },
        });
      }
      const views = [
        ['Home', 'home', 'courses dashboard'],
        ['Notes', 'references', 'reference sheets formulas'],
        ['Exams', 'exams', 'mock exams past papers'],
        ['Courses', 'course', 'topics explorer filter'],
        ['Schedule', 'schedule', 'timeedit calendar planner'],
        ['Metrics', 'analytics', 'upi telemetry analytics ai brief'],
      ];
      if (window.StudyCommunity?.enabled) {
        views.push(['Community', 'community', 'leaderboard chat rooms profile ed discussion forum']);
        out.push({
          group: 'Views',
          title: 'Ed Discussion',
          sub: 'Course Q&A forums, categories & pinned Ed links inside Community',
          keywords: 'ed discussion edstem forum qa questions community',
          run: async () => {
            leaveRunner();
            await navigate('community');
            document.getElementById('community-ed-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          },
        });
      }
      for (const [label, viewId, kw] of views) {
        out.push({
          group: 'Views',
          title: label,
          sub: `Go to ${label}`,
          keywords: `${label} ${kw}`,
          run: () => { leaveRunner(); navigate(viewId); },
        });
      }
      if (window.StudyUI?.devMode?.isAllowed?.()) {
        out.push({
          group: 'Actions',
          title: window.StudyUI.devMode.isActive() ? 'Exit Dev Mode (Restore Real Tracking)' : 'Enter Dev Mode (Sandbox)',
          sub: 'Freeze scores, UPI, break timer & cloud sync while testing',
          keywords: 'dev mode sandbox test debug freeze score break',
          run: () => window.StudyUI.devMode.toggle(),
        });
      }
      out.push(
        {
          group: 'Actions',
          title: 'Sync BI (Canvas · TimeEdit · Ed)',
          sub: 'Pair 1-click Chrome extension for courses, deadlines & schedule',
          keywords: 'canvas sync timeedit ed discussion chrome extension pair code bi',
          run: () => openBiSyncHub(),
        },
        {
          group: 'Actions',
          title: 'Study Playbook',
          sub: 'Focus-tier routing, working blocks & study habits',
          keywords: 'study playbook habits dlpfc guide reading method',
          run: () => window.StudyPlaybook?.open?.(),
        },
        {
          group: 'Actions',
          title: 'Open Settings',
          sub: 'Appearance, sound, Adamlite & backup (,)',
          keywords: 'settings preferences theme sound backup',
          run: () => window.StudyUI.openSettings?.(),
        },
        {
          group: 'Actions',
          title: 'Cycle Appearance (System / Light / Dark)',
          sub: 'Switch color theme or follow OS',
          keywords: 'dark light bright system auto theme appearance mode',
          run: () => {
            const next = window.StudyUI.toggleTheme?.();
            if (next) toast(`Appearance: ${next[0].toUpperCase()}${next.slice(1)}`);
          },
        },
        {
          group: 'Actions',
          title: 'Use System Appearance',
          sub: 'Follow OS Light / Dark mode automatically',
          keywords: 'system auto default theme appearance bright dark light',
          run: () => {
            window.StudyUI.setTheme?.('system');
            toast('Appearance: System');
          },
        },
        {
          group: 'Actions',
          title: 'Toggle Background Sound',
          sub: 'Play or mute focus soundscape (M)',
          keywords: 'sound noise brown pink rain focus audio mute',
          run: () => {
            const on = window.StudyUI.soundMasker?.toggle?.();
            toast(on ? `Sound: ${window.StudyUI.soundMasker.getSummaryLabel()}` : 'Sound off');
          },
        },
        {
          group: 'Actions',
          title: 'Adamlite AI Chat',
          sub: 'Ask Adamlite about any question, formula, or mistake (T)',
          keywords: 'adamlite al ai tutor chat assistant history',
          run: () => window.StudyAiTutor?.toggle?.(),
        },
        ...(window.StudyCommunity?.enabled ? [{
          group: 'Actions',
          icon: 'swords',
          title: 'Challenge Classmate to Duel',
          sub: 'Send a break-aware 1v1 BI duel invite (pops up with 1 min left on their break)',
          keywords: 'duel challenge invite battle 1v1 classmate elo break',
          run: () => window.StudyDuels?.openChallengeModal?.(),
        }] : []),
        {
          group: 'Actions',
          title: 'Desktop MCP Bridge',
          sub: 'Live MCP exercise sharing & desktop setup',
          keywords: 'adamlite al ai tutor mcp claude codex prompt',
          run: () => window.StudyTutor?.open?.(),
        },
        {
          group: 'Tools',
          icon: 'scale',
          title: 'Lovdata: Look up Norwegian statute (§)',
          sub: 'Search & read Norwegian laws, §§ & forskrifter via Lovdata',
          keywords: 'lovdata lov statute paragraph § paragraf jus rettsvitenskap eiendomsmegling emgl avhl asl rskl grl kjl avtl sktl',
          run: () => openLovdataSearch(),
        },
        ...(window.StudyPdfCraft?.isAvailable?.() ? [{
          group: 'Tools',
          title: 'PdfCraft PDF Editor',
          sub: 'Edit, highlight, annotate, sign, merge, or OCR any PDF (Rust WASM)',
          keywords: 'pdf pdfcraft edit annotate highlight sign merge split ocr redact compress',
          run: () => window.StudyPdfCraft.openBlank(),
        }] : []),
        {
          group: 'Actions',
          title: 'Export Backup',
          sub: 'Download study progress as JSON',
          keywords: 'export backup json download save',
          run: () => { exportBackupFile(); toast('Exported Study-OS backup.'); },
        }
      );
      return out;
    }

    function renderList({ skipWorker = false } = {}) {
      const rawQ = input.value.trim();
      const q = rawQ.toLowerCase();
      const all = buildItems();
      const localMatched = q
        ? all.filter((it) => `${it.title} ${it.sub} ${it.keywords}`.toLowerCase().includes(q)).slice(0, 10)
        : all.slice(0, 12);
      const cite = q ? parseLovdataCommandCitation(rawQ) : null;
      if (cite) {
        const directTitle = cite.section
          ? `Open ${cite.abbr} § ${cite.section} on Lovdata`
          : `Open ${cite.name} (${cite.abbr}) on Lovdata`;
        const directSub = cite.section
          ? `${cite.name} · § ${cite.section} — Live Lovdata lookup (NLOD 2.0)`
          : `Browse ${cite.name} sections on Lovdata (NLOD 2.0)`;
        localMatched.unshift({
          dedupeKey: `lovdata:${cite.key}:${cite.section || ''}`,
          group: 'Lovdata',
          icon: 'scale',
          title: directTitle,
          sub: directSub,
          keywords: rawQ,
          run: () => openLovdataStatute(cite.key, cite.section),
        });
      }

      const merged = [];
      const seen = new Set();
      const pushUnique = (item) => {
        const k = item.dedupeKey || `${item.group}:${item.title}`;
        if (seen.has(k)) return;
        seen.add(k);
        merged.push(item);
      };

      // Priority: exact Lovdata citation -> local commands/courses -> deep Rust/WASM Worker results
      if (q) {
        for (const it of localMatched) {
          if (it.group === 'Lovdata' || it.group === 'Courses' || it.group === 'Exams' || it.group === 'Course Notes') {
            pushUnique(it);
          }
        }
        if (latestWorkerQuery === rawQ && latestWorkerHits.length > 0) {
          for (const wh of latestWorkerHits) pushUnique(wh);
        }
        for (const it of localMatched) pushUnique(it);
      } else {
        for (const it of localMatched) pushUnique(it);
      }

      if (!skipWorker && rawQ.length >= 2) {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = setTimeout(() => dispatchWorkerQuery(rawQ), 35);
      } else if (rawQ.length < 2) {
        latestWorkerHits = [];
        latestWorkerQuery = '';
      }

      items = merged.slice(0, 16);
      selectedIdx = Math.min(selectedIdx, Math.max(0, items.length - 1));
      if (!items.length) {
        list.innerHTML = '<p class="cmd-empty muted">No matching courses, questions, notes, or actions.</p>';
        return;
      }
      list.innerHTML = items.map((it, idx) => {
        const icoHtml = it.icon
          ? (uiIco(it.icon, { size: 13 }) || (it.icon === 'scale' ? (window.StudyLovdata?.uiIconHtml?.('scale', { size: 13 }) || uiIco('book', { size: 13 })) : ''))
          : '';
        return `
        <button type="button" class="cmd-item ${idx === selectedIdx ? 'active' : ''}" data-cmd-idx="${idx}" role="option" aria-selected="${idx === selectedIdx ? 'true' : 'false'}">
          <span class="cmd-item-copy">
            <strong>${icoHtml ? `${icoHtml} ` : ''}${esc(it.title)}</strong>
            <small class="muted">${esc(it.sub)}</small>
          </span>
          <span class="cmd-group-pill">${esc(it.group)}</span>
        </button>
      `;
      }).join('');
      list.querySelectorAll('[data-cmd-idx]').forEach((btn) => {
        btn.addEventListener('click', () => runItem(Number(btn.dataset.cmdIdx)));
        btn.addEventListener('mouseenter', () => {
          selectedIdx = Number(btn.dataset.cmdIdx);
          updateActive();
        });
      });
    }

    function updateActive() {
      list.querySelectorAll('[data-cmd-idx]').forEach((btn, idx) => {
        const active = idx === selectedIdx;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        if (active) btn.scrollIntoView({ block: 'nearest' });
      });
    }

    function runItem(idx) {
      const chosen = items[idx];
      if (!chosen) return;
      dialog.close();
      chosen.run();
    }

    function openPalette() {
      if (document.getElementById('break-modal')?.open) return;
      ensureSearchWorker();
      window.StudyUI.closeSettings?.();
      input.value = '';
      latestWorkerHits = [];
      latestWorkerQuery = '';
      selectedIdx = 0;
      renderList();
      if (!dialog.open) dialog.showModal();
      input.focus();
    }

    input.addEventListener('input', () => {
      selectedIdx = 0;
      renderList();
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        if (items.length) { selectedIdx = (selectedIdx + 1) % items.length; updateActive(); }
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (items.length) { selectedIdx = (selectedIdx - 1 + items.length) % items.length; updateActive(); }
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        runItem(selectedIdx);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        dialog.close();
      }
    });
    dialog.addEventListener('click', (ev) => {
      if (ev.target === dialog) dialog.close();
    });
    document.getElementById('hdr-al-btn')?.addEventListener('click', () => window.StudyAiTutor?.toggle?.());
    document.getElementById('hdr-chat-btn')?.addEventListener('click', () => window.StudyAiTutor?.toggleChat?.());

    // VS Code-style Study Explorer Sidebar (#site-explorer-drawer)
    const expBtn = document.getElementById('rail-explorer-btn');
    const expRunnerBtn = document.getElementById('run-swap-btn');
    const expDrawer = document.getElementById('site-explorer-drawer');
    const expBackdrop = document.getElementById('site-explorer-backdrop');
    const expTitleEl = expDrawer?.querySelector('.explorer-title');
    const expTree = document.getElementById('site-explorer-tree');
    const expFilter = document.getElementById('explorer-filter-input');
    const expTabsEl = document.getElementById('explorer-mode-tabs');
    const expPdfUpload = document.getElementById('explorer-pdf-upload');
    const expResizeHandle = document.getElementById('explorer-resize-handle');
    const EXP_WIDTH_KEY = 'study-os-explorer-width-v1';
    let expOpen = false;
    let expRunnerTab = 'relevant'; // 'relevant' | 'chapters' | 'exam' | 'retry' | 'files'
    let expActions = [];
    let expPdfUploadCourseId = '';
    const expLocalFilesCache = new Map(); // canvasId -> array | 'loading'

    const applySavedExplorerWidth = () => {
      try {
        const saved = Number(localStorage.getItem(EXP_WIDTH_KEY));
        if (Number.isFinite(saved) && saved >= 240 && saved <= 480) {
          document.documentElement.style.setProperty('--explorer-w', `${Math.round(saved)}px`);
        }
      } catch {}
    };
    applySavedExplorerWidth();

    const ensureDesktopCourseFiles = (canvasId) => {
      const cid = String(canvasId || '').trim();
      if (isStaticWeb || !cid) return [];
      const hasArchive = boot.canvasArchive?.courses?.some((item) => String(item.canvasId) === cid);
      if (!hasArchive) return [];
      const cached = expLocalFilesCache.get(cid);
      if (Array.isArray(cached)) return cached;
      if (cached === 'loading') return [];
      expLocalFilesCache.set(cid, 'loading');
      apiGet(`/api/canvas/documents?course=${encodeURIComponent(cid)}`)
        .then((res) => {
          expLocalFilesCache.set(cid, Array.isArray(res?.files) ? res.files : []);
          if (expOpen) refreshExplorerIfOpen();
        })
        .catch(() => {
          expLocalFilesCache.set(cid, []);
        });
      return [];
    };

    const leaveRunnerForExplorer = () => {
      if (!document.getElementById('view-runner')?.hidden) {
        document.getElementById('run-exit-btn')?.click();
      }
    };

    const syncExplorerTriggers = (open) => {
      if (expBtn) {
        expBtn.classList.toggle('active', open);
        expBtn.setAttribute('aria-expanded', String(open));
      }
      if (expRunnerBtn) {
        expRunnerBtn.classList.toggle('active', open);
        expRunnerBtn.setAttribute('aria-expanded', String(open));
      }
    };

    const closeExplorer = () => {
      if (!expOpen) return;
      expOpen = false;
      if (expDrawer) expDrawer.hidden = true;
      if (expBackdrop) expBackdrop.hidden = true;
      document.body.classList.remove('explorer-open');
      syncExplorerTriggers(false);
    };
    closeSiteExplorerFn = closeExplorer;

    const EXP_NOISE_TAG_RE = /^(?:mcq|calculation|written|coding|exam|tutoring|exercise|synthetic|short|case|vignette|reading|lecture|home|diagnostics|debugging|official|sample-exam|topic-\d+|lesson-\d+|tut-[\w-]+|exam-[\w-]+|paper-[\w-]+|multchoice-[\w-]+|mc-[\w-]+|wiseflow-mock-[\w-]+|nov19-mock-[\w-]+|mock-exam-[\w-]+|foundation-\d+|book-ch\d+|pandas-viz-[\w-]+|e\d{2}[fs]|t\d+[a-z]?|l\d+|deb)$/i;

    const formatExpTaskKind = (q) => {
      if (Array.isArray(q?.wiseflowFields) && q.wiseflowFields.length) return 'Worksheet';
      if (q?.kind === 'mcq') return 'MCQ';
      if (q?.kind === 'calculation') return 'Calc';
      if (q?.kind === 'coding') return 'Code';
      return 'Written';
    };

    const shortTopicLabelFor = (topicObj, fallbackId) => {
      const idStr = String(topicObj?.id ?? fallbackId ?? '');
      const full = String(topicObj?.title || `Topic ${idStr}`).trim();
      const ch = full.match(/^(?:Chapter|Ch\.?)\s*(\d+)\s*[·:—-]\s*(.+)$/i);
      if (ch) return `Ch ${ch[1]} · ${ch[2].trim()}`;
      const les = full.match(/^Lesson\s*(\d+)\s*[:·—-]\s*(.+)$/i);
      if (les) return `L${les[1]} · ${les[2].trim()}`;
      return full;
    };

    const shortTopicBadgeFor = (topicObj, fallbackId) => {
      const idStr = String(topicObj?.id ?? fallbackId ?? '');
      const full = String(topicObj?.title || '').trim();
      const ch = full.match(/^(?:Chapter|Ch\.?)\s*(\d+)/i);
      if (ch) return `Ch ${ch[1]}`;
      const les = full.match(/^Lesson\s*(\d+)/i);
      if (les) return `L${les[1]}`;
      if (/^DEB$/i.test(idStr)) return 'DEB';
      return idStr ? `T${idStr}` : '';
    };

    const renderExplorerTree = (rawQuery = '') => {
      if (!expTree) return;
      const q = String(rawQuery || '').trim().toLowerCase();
      expActions = [];
      const reg = (fn) => {
        const id = expActions.length;
        expActions.push(fn);
        return id;
      };
      const fileIcon = '<svg class="exp-svg" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 1.5H4a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 4 14.5h8a1.5 1.5 0 0 0 1.5-1.5V5.5l-4-4Z"/><path d="M9.5 1.5v4h4"/></svg>';
      const folderIcon = '<svg class="exp-svg" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 4.2A1.2 1.2 0 0 1 3.2 3h3l1.3 1.4h5.3A1.2 1.2 0 0 1 14 5.6v6.2a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 11.8V4.2Z"/></svg>';
      const canEditPdf = Boolean(window.StudyPdfCraft?.isAvailable?.());

      const buildCourseFilesGroupsHtml = (courseId, cMeta, bankObj, queryStr = '', { inRunner = false } = {}) => {
        const ql = String(queryStr || '').trim().toLowerCase();
        const parts = [];
        let totalCount = 0;

        // 1. Course Notes & Markdown sheets
        const courseNotes = (boot.references || []).filter((r) =>
          r.courseId === courseId || (cMeta?.obsidian?.mainReference && r.file === cMeta.obsidian.mainReference)
        );
        const matchedNotes = courseNotes.filter((r) => !ql || `${r.title} ${r.code || ''} notes reference sheet`.toLowerCase().includes(ql));
        if (matchedNotes.length) {
          totalCount += matchedNotes.length;
          parts.push(`
            <details class="exp-chap-branch" open>
              <summary class="exp-chap-row"><span class="exp-chev" aria-hidden="true"></span><span class="exp-chap-label">Course Notes &amp; Sheets</span><span class="exp-meta">${matchedNotes.length}</span></summary>
              <div class="exp-chap-items">
                ${matchedNotes.map((r) => {
                  const actId = reg(() => {
                    if (inRunner && cMeta) {
                      openReferenceDrawer(cMeta, r.file, '', { bank: bankObj || null });
                    } else {
                      leaveRunnerForExplorer();
                      navigate('references', { refFile: r.file });
                    }
                  });
                  return `<div class="exp-task-item">
                    <button type="button" class="exp-task-open-btn" data-exp-act="${actId}" data-exp-stay="1">
                      ${fileIcon}
                      <span class="exp-task-copy"><span class="exp-task-title">${esc(r.title)}</span><span class="exp-task-sub">Markdown Reference</span></span>
                      <span class="exp-meta">MD</span>
                    </button>
                  </div>`;
                }).join('')}
              </div>
            </details>`);
        }

        // 2. Mock Exams & Collections (when bank loaded)
        const cols = Array.isArray(bankObj?.collections) ? bankObj.collections : [];
        const matchedCols = cols.filter((col) => {
          const title = examLabel(col.title || col.id || '');
          return !ql || `${title} ${col.id || ''} exam mock paper`.toLowerCase().includes(ql);
        });
        if (matchedCols.length && inRunner) {
          totalCount += matchedCols.length;
          parts.push(`
            <details class="exp-chap-branch" ${ql ? 'open' : ''}>
              <summary class="exp-chap-row"><span class="exp-chev" aria-hidden="true"></span><span class="exp-chap-label">Papers &amp; Problem Sets</span><span class="exp-meta">${matchedCols.length}</span></summary>
              <div class="exp-chap-items">
                ${matchedCols.map((col) => {
                  const colQs = (bankObj.questions || []).filter((item) => item.available !== false && String(item.collectionId) === String(col.id));
                  const title = examLabel(col.title || col.id || '');
                  const actId = reg(() => {
                    if (!colQs.length) return;
                    window.StudyRunner?.startRun?.({
                      courseMeta: cMeta,
                      bank: bankObj,
                      questionIds: colQs.map((x) => x.id),
                      mode: 'practice',
                      profile: 'learning',
                    });
                    toast(`Opened ${title} (${colQs.length} tasks)`);
                  });
                  return `<div class="exp-task-item">
                    <button type="button" class="exp-task-open-btn" data-exp-act="${actId}" data-exp-stay="1">
                      ${folderIcon}
                      <span class="exp-task-copy"><span class="exp-task-title">${esc(title)}</span><span class="exp-task-sub">${colQs.length} task${colQs.length === 1 ? '' : 's'}</span></span>
                    </button>
                  </div>`;
                }).join('')}
              </div>
            </details>`);
        }

        // 3. Local Browser PDFs (Web) or Local Canvas Archive Files (Desktop)
        if (isStaticWeb) {
          const browserFiles = window.StudyLocalSources?.list?.(courseId) || [];
          const matchedBrowser = browserFiles.filter((f) => !ql || `${f.title || ''} ${f.filename || ''} pdf textbook`.toLowerCase().includes(ql));
          totalCount += matchedBrowser.length;
          if (matchedBrowser.length || !ql) {
            const addId = reg(() => {
              expPdfUploadCourseId = courseId;
              expPdfUpload?.click?.();
            });
            parts.push(`
              <details class="exp-chap-branch" ${matchedBrowser.length ? 'open' : ''}>
                <summary class="exp-chap-row"><span class="exp-chev" aria-hidden="true"></span><span class="exp-chap-label">Your Local PDFs &amp; Books</span><span class="exp-meta">${matchedBrowser.length}</span></summary>
                <div class="exp-chap-items">
                  ${matchedBrowser.map((f) => {
                    const openId = reg(() => openLocalPdf(f.title || f.filename || 'Local PDF', '', f.key));
                    const editId = canEditPdf ? reg(() => window.StudyPdfCraft?.openSource?.({ localSourceKey: f.key, courseId, title: f.title || f.filename || 'Local PDF' })) : -1;
                    return `<div class="exp-task-item">
                      <button type="button" class="exp-task-open-btn" data-exp-act="${openId}" data-exp-stay="1">
                        ${fileIcon}
                        <span class="exp-task-copy"><span class="exp-task-title">${esc(f.filename || f.title)}</span><span class="exp-task-sub">${esc(window.StudyLocalSources.formatBytes(f.size))}</span></span>
                        <span class="exp-meta">PDF</span>
                      </button>
                      ${editId >= 0 ? `<button type="button" class="exp-file-edit-btn" data-exp-act="${editId}" data-exp-stay="1" title="Open in PdfCraft">Edit</button>` : ''}
                    </div>`;
                  }).join('')}
                  ${!ql ? `<button type="button" class="exp-row exp-add-file-btn" data-exp-act="${addId}" data-exp-stay="1">+ Add PDF / Textbook to Browser</button>` : ''}
                </div>
              </details>`);
          }
        } else {
          const canvasId = String(cMeta?.canvasId || bankObj?.canvasId || '');
          const devFiles = ensureDesktopCourseFiles(canvasId);
          const isLoading = expLocalFilesCache.get(canvasId) === 'loading';
          const matchedDev = devFiles.filter((f) => !ql || `${f.name || ''} ${f.path || ''} ${f.kind || ''}`.toLowerCase().includes(ql));
          totalCount += matchedDev.length;
          if (matchedDev.length || isLoading) {
            parts.push(`
              <details class="exp-chap-branch" open>
                <summary class="exp-chap-row"><span class="exp-chev" aria-hidden="true"></span><span class="exp-chap-label">Course Files on Device</span><span class="exp-meta">${isLoading ? '…' : matchedDev.length}</span></summary>
                <div class="exp-chap-items">
                  ${isLoading ? '<p class="muted" style="padding:6px 8px;font-size:11.5px">Loading device files…</p>' : matchedDev.slice(0, 60).map((f) => {
                    const fileUrl = `/api/canvas-file?path=${encodeURIComponent(f.path)}`;
                    const ext = String(f.name || '').split('.').pop()?.toUpperCase().slice(0, 5) || 'FILE';
                    const openId = reg(() => {
                      if (f.kind === 'pdf') {
                        openLocalPdf(f.name, fileUrl);
                      } else {
                        const a = document.createElement('a');
                        a.href = fileUrl;
                        a.download = f.name || '';
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                      }
                    });
                    return `<div class="exp-task-item">
                      <button type="button" class="exp-task-open-btn" data-exp-act="${openId}" data-exp-stay="1">
                        ${fileIcon}
                        <span class="exp-task-copy"><span class="exp-task-title">${esc(f.name)}</span></span>
                        <span class="exp-meta">${esc(ext)}</span>
                      </button>
                    </div>`;
                  }).join('')}
                </div>
              </details>`);
          }
        }

        // 4. Original Course Files (member archive PDFs / slides / exams)
        const memberDocs = members.course(courseId)?.documents || [];
        const matchedDocs = memberDocs.filter((doc) => !ql || `${doc.title || ''} ${doc.section || ''}`.toLowerCase().includes(ql));
        if (matchedDocs.length) {
          totalCount += matchedDocs.length;
          const bySec = new Map();
          for (const doc of matchedDocs) {
            const sec = doc.section || 'Course Files';
            if (!bySec.has(sec)) bySec.set(sec, []);
            bySec.get(sec).push(doc);
          }
          for (const [sec, files] of bySec.entries()) {
            parts.push(`
              <details class="exp-chap-branch" ${ql ? 'open' : ''}>
                <summary class="exp-chap-row"><span class="exp-chev" aria-hidden="true"></span><span class="exp-chap-label">${esc(sec)}</span><span class="exp-meta">${files.length}</span></summary>
                <div class="exp-chap-items">
                  ${files.map((doc) => {
                    const isPdf = doc.mime === 'application/pdf';
                    const editId = canEditPdf && isPdf ? reg(() => window.StudyPdfCraft?.openSource?.({
                      memberAsset: { id: doc.id, mime: 'application/pdf', title: doc.title },
                      courseId,
                      title: doc.title,
                      pathStr: doc.title,
                    })) : -1;
                    return `<div class="exp-task-item">
                      <button type="button" class="exp-task-open-btn member-file" data-member-download="${esc(doc.id)}" data-member-mime="${esc(doc.mime)}" data-filename="${esc(doc.title)}">
                        ${fileIcon}
                        <span class="exp-task-copy"><span class="exp-task-title">${esc(doc.title)}</span></span>
                        ${isPdf ? '<span class="exp-meta">PDF</span>' : ''}
                      </button>
                      ${editId >= 0 ? `<button type="button" class="exp-file-edit-btn" data-exp-act="${editId}" data-exp-stay="1" title="Edit in PdfCraft">Edit</button>` : ''}
                    </div>`;
                  }).join('')}
                </div>
              </details>`);
          }
        }

        return { html: parts.join(''), count: totalCount };
      };

      const runCtx = window.StudyRunner?.getActiveRunContext?.() || null;
      const inSmartRunner = Boolean(runCtx && runCtx.bank?.questions?.length && !runCtx.isBlindExam && runCtx.mode !== 'exam');

      if (expDrawer) expDrawer.classList.toggle('is-runner-mode', inSmartRunner);
      if (expTitleEl) {
        const code = runCtx?.courseMeta?.code || runCtx?.courseMeta?.shortTitle || '';
        expTitleEl.textContent = inSmartRunner && code ? `${code.toUpperCase()} · EXERCISES` : 'EXPLORER';
      }
      if (expFilter) {
        expFilter.placeholder = inSmartRunner ? 'Search exercises, chapters, topics…' : 'Filter courses, notes, tools…';
      }

      let runnerTasksHtml = '';
      if (inSmartRunner) {
        const bank = runCtx.bank;
        const curQ = runCtx.currentQuestion;
        const prof = runCtx.profile || 'learning';
        const runIds = Array.isArray(runCtx.questionIds) ? runCtx.questionIds : [];
        const runIdSet = new Set(runIds);
        const curRec = curQ ? getProgressRecord(curQ.id) : null;
        const curTier = curQ ? effectiveDlpfc(curQ, curRec).tier : 2;
        const curConceptTags = new Set(
          (Array.isArray(curQ?.tags) ? curQ.tags : [])
            .map((t) => String(t || '').trim().toLowerCase())
            .filter((t) => t && !EXP_NOISE_TAG_RE.test(t))
        );
        const curHasWf = Boolean(Array.isArray(curQ?.wiseflowFields) && curQ.wiseflowFields.length);
        const topicsById = new Map();
        (bank.topics || []).forEach((t, idx) => {
          topicsById.set(String(t.id), { ...t, order: idx });
        });

        const scored = (bank.questions || [])
          .filter((item) => item && item.available !== false)
          .map((item) => {
            const rec = getProgressRecord(item.id);
            const st = rec?.status || 'not_started';
            const g = Number(rec?.lastUserGrade || 0);
            const isRetry = st === 'revisit' || Boolean(rec?.aiAssisted) || (g > 0 && g <= 2);
            const isCurrent = Boolean(curQ && item.id === curQ.id);
            const inRun = runIdSet.has(item.id);
            const sameTopic = Boolean(curQ && String(item.topicId) === String(curQ.topicId));
            const tier = effectiveDlpfc(item, rec).tier;
            const sameTier = tier === curTier;
            const relScore = examRelevanceScore(item, bank);
            const isExamPrio = relScore >= 88;
            const isMidWritten = isNonExamAccountingWritten(item, bank);
            const sharedTags = (Array.isArray(item.tags) ? item.tags : []).reduce((acc, t) => {
              const s = String(t || '').trim().toLowerCase();
              return acc + (s && curConceptTags.has(s) ? 1 : 0);
            }, 0);
            const itemHasWf = Boolean(Array.isArray(item.wiseflowFields) && item.wiseflowFields.length);
            const fmtMatch = curHasWf ? (itemHasWf ? 10 : 0) : (item.kind === curQ?.kind ? 5 : 0);

            const simScore =
              (sameTopic ? 45 : 0) +
              Math.min(40, sharedTags * 18) +
              (sameTier ? 16 : Math.abs(tier - curTier) === 1 ? 6 : 0) +
              (isExamPrio ? 28 : relScore >= 75 ? 12 : 0) +
              (isMidWritten ? -45 : 0) +
              (isRetry ? 14 : st !== 'done' ? 8 : -10) +
              fmtMatch;

            const topicObj = topicsById.get(String(item.topicId));
            const parMin = Math.max(1, Math.round(calibratedParSec(item, prof) / 60));
            const hay = `${item.localId || ''} ${item.title || ''} ${topicObj?.title || ''} ${item.obsidianLink?.heading || ''} ${(item.tags || []).join(' ')} ${formatExpTaskKind(item)}`.toLowerCase();

            return {
              q: item,
              rec,
              st,
              isRetry,
              isCurrent,
              inRun,
              sameTopic,
              tier,
              sameTier,
              relScore,
              isExamPrio,
              isMidWritten,
              sharedTags,
              simScore,
              parMin,
              topicObj,
              hay,
            };
          });

        const scoredById = new Map(scored.map((e) => [e.q.id, e]));
        const relevantCandidates = scored
          .filter((e) => !e.isCurrent && !e.isMidWritten && (e.sameTopic || e.sharedTags > 0 || (e.isExamPrio && e.sameTier)))
          .sort((a, b) => b.simScore - a.simScore || b.relScore - a.relScore);
        const examCount = scored.filter((e) => e.isExamPrio).length;
        const retryCount = scored.filter((e) => e.isRetry).length;
        const courseFilesBundle = buildCourseFilesGroupsHtml(
          runCtx.courseMeta?.courseId || bank.courseId,
          runCtx.courseMeta,
          bank,
          q,
          { inRunner: true }
        );

        if (expTabsEl) {
          expTabsEl.hidden = false;
          const tabDefs = [
            { id: 'relevant', label: `Similar (${Math.min(relevantCandidates.length, 24)})` },
            { id: 'chapters', label: 'Chapters' },
            { id: 'exam', label: `Exam (${examCount})` },
            { id: 'retry', label: retryCount ? `Retry (${retryCount})` : 'Retry' },
            { id: 'files', label: courseFilesBundle.count ? `Files (${courseFilesBundle.count})` : 'Files' },
          ];
          expTabsEl.innerHTML = tabDefs.map((t) => `
            <button type="button" class="exp-mode-tab ${expRunnerTab === t.id ? 'is-active' : ''}" data-exp-tab="${t.id}" role="tab" aria-selected="${expRunnerTab === t.id}">${esc(t.label)}</button>
          `).join('');
        }

        const renderTaskRow = (entry, opts = {}) => {
          const { showTopic = true, runIndex = -1 } = opts;
          let rowCls = 'exp-task-item';
          let pillHtml = '';
          if (entry.isCurrent) {
            rowCls += ' is-active';
            pillHtml = '<span class="exp-rel-pill is-current">Current</span>';
          } else if (entry.isExamPrio && (entry.sameTopic || entry.sharedTags > 0 || expRunnerTab === 'exam')) {
            rowCls += ' is-related';
            pillHtml = '<span class="exp-rel-pill is-exam">Exam</span>';
          } else if (entry.sameTopic && !entry.isMidWritten && entry.simScore >= 50) {
            rowCls += ' is-close';
            pillHtml = '<span class="exp-rel-pill is-similar">Similar</span>';
          } else if (entry.isRetry) {
            rowCls += ' is-related';
            pillHtml = `<span class="exp-rel-pill is-retry">${entry.rec?.aiAssisted ? 'AI Retry' : 'Retry'}</span>`;
          } else if (entry.inRun && runIndex < 0) {
            pillHtml = '<span class="exp-rel-pill is-run">In Run</span>';
          } else if (entry.isExamPrio) {
            pillHtml = '<span class="exp-rel-pill is-exam-soft">Exam</span>';
          } else if (entry.isMidWritten) {
            rowCls += ' is-muted';
          }

          const statusDot = entry.st === 'done'
            ? `<span class="exp-st-mark is-done" title="Done">${uiIco('check', { size: 11 })}</span>`
            : entry.isRetry
            ? `<span class="exp-st-mark is-retry" title="Needs Solo Retry">${uiIco('flag', { size: 11 })}</span>`
            : runIndex >= 0
            ? `<span class="exp-st-idx">${runIndex + 1}</span>`
            : '<span class="exp-st-mark"><svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="8" cy="8" r="5"/></svg></span>';

          const metaParts = [
            showTopic ? shortTopicBadgeFor(entry.topicObj, entry.q.topicId) : '',
            formatExpTaskKind(entry.q),
            `${entry.parMin}m`,
          ].filter(Boolean);

          const openId = reg(() => {
            window.StudyRunner?.openExerciseInRun?.(entry.q.id, { mode: 'open' });
          });
          const queueBtn = !entry.inRun
            ? `<button type="button" class="exp-task-queue-btn" data-exp-queue="${esc(entry.q.id)}" title="Queue next in this run" aria-label="Queue ${esc(entry.q.title)} next">+</button>`
            : '';

          return `<div class="${rowCls}">
            <button type="button" class="exp-task-open-btn" data-exp-act="${openId}" data-exp-stay="1">
              ${statusDot}
              <span class="exp-task-copy">
                <span class="exp-task-title">${esc(entry.q.title)}</span>
                <span class="exp-task-sub">${esc(metaParts.join(' · '))}</span>
              </span>
              ${pillHtml}
            </button>
            ${queueBtn}
          </div>`;
        };

        const renderChapterTree = (entries, { forceOpenAll = false } = {}) => {
          const byTopic = new Map();
          for (const e of entries) {
            const tid = String(e.q.topicId ?? 'other');
            if (!byTopic.has(tid)) byTopic.set(tid, []);
            byTopic.get(tid).push(e);
          }
          const groups = [...byTopic.entries()].sort((a, b) => {
            const oa = topicsById.get(a[0])?.order ?? 999;
            const ob = topicsById.get(b[0])?.order ?? 999;
            return oa - ob || a[0].localeCompare(b[0], undefined, { numeric: true });
          });
          if (!groups.length) {
            return '<p class="muted" style="padding:10px 12px;font-size:12px">No matching exercises in this course.</p>';
          }
          return groups.map(([tid, list]) => {
            list.sort((a, b) => {
              if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
              return b.simScore - a.simScore || b.relScore - a.relScore;
            });
            const tObj = topicsById.get(tid);
            const hasCur = Boolean(curQ && String(curQ.topicId) === tid);
            const hasRel = list.some((e) => !e.isCurrent && (e.isExamPrio || (e.sameTopic && !e.isMidWritten) || e.isRetry));
            const openAttr = forceOpenAll || hasCur ? 'open' : '';
            return `<details class="exp-chap-branch" ${openAttr}>
              <summary class="exp-chap-row ${hasCur ? 'is-current-chap' : ''}">
                <span class="exp-chev" aria-hidden="true"></span>
                <span class="exp-chap-label">${esc(shortTopicLabelFor(tObj, tid))}</span>
                ${hasRel ? '<span class="obs-outline-dot" title="Contains Exam Priority or similar exercises"></span>' : ''}
                <span class="exp-meta">${list.length}</span>
              </summary>
              <div class="exp-chap-items">
                ${list.map((e) => renderTaskRow(e, { showTopic: false })).join('')}
              </div>
            </details>`;
          }).join('');
        };

        if (q) {
          const matches = scored.filter((e) => e.hay.includes(q));
          runnerTasksHtml = `
            <div class="exp-runner-block">
              <div class="exp-subhead"><span>MATCHING EXERCISES</span><span class="exp-meta">${matches.length}</span></div>
              ${renderChapterTree(matches, { forceOpenAll: true })}
              ${courseFilesBundle.count ? `<div class="exp-subhead" style="margin-top:4px"><span>MATCHING COURSE FILES</span><span class="exp-meta">${courseFilesBundle.count}</span></div>${courseFilesBundle.html}` : ''}
            </div>`;
        } else if (expRunnerTab === 'files') {
          runnerTasksHtml = courseFilesBundle.html
            ? `<div class="exp-runner-block">${courseFilesBundle.html}</div>`
            : '<div class="exp-runner-block"><p class="muted" style="padding:12px 14px;font-size:12.5px">No course files attached yet.</p></div>';
        } else if (expRunnerTab === 'relevant') {
          const runEntries = runIds.map((id, idx) => ({ entry: scoredById.get(id), idx })).filter((x) => x.entry);
          const curTopicObj = curQ ? topicsById.get(String(curQ.topicId)) : null;
          const sameTopicRel = relevantCandidates.filter((e) => e.sameTopic && !e.inRun).slice(0, 12);
          const otherRel = relevantCandidates.filter((e) => !e.sameTopic && !e.inRun).slice(0, 10);
          runnerTasksHtml = `
            <div class="exp-runner-block">
              <details class="exp-section" open>
                <summary class="exp-section-head"><span class="exp-chev" aria-hidden="true"></span><span>IN THIS RUN</span><span class="exp-meta">${runEntries.length}</span></summary>
                <div class="exp-section-body exp-task-list">
                  ${runEntries.map(({ entry, idx }) => renderTaskRow(entry, { showTopic: true, runIndex: idx })).join('')}
                </div>
              </details>
              <details class="exp-section" open>
                <summary class="exp-section-head">
                  <span class="exp-chev" aria-hidden="true"></span>
                  <span>SIMILAR · ${esc(shortTopicBadgeFor(curTopicObj, curQ?.topicId) || 'TOPIC')}</span>
                  ${sameTopicRel.length ? '<span class="obs-outline-dot"></span>' : ''}
                  <span class="exp-meta">${sameTopicRel.length}</span>
                </summary>
                <div class="exp-section-body exp-task-list">
                  ${sameTopicRel.length
                    ? sameTopicRel.map((e) => renderTaskRow(e, { showTopic: false })).join('')
                    : '<p class="muted" style="padding:8px 14px;font-size:12px">No other exercises in this chapter — check nearby topics below or browse Chapters.</p>'}
                </div>
              </details>
              ${otherRel.length ? `
                <details class="exp-section" open>
                  <summary class="exp-section-head"><span class="exp-chev" aria-hidden="true"></span><span>NEARBY EXAM PRIORITY</span><span class="exp-meta">${otherRel.length}</span></summary>
                  <div class="exp-section-body exp-task-list">
                    ${otherRel.map((e) => renderTaskRow(e, { showTopic: true })).join('')}
                  </div>
                </details>` : ''}
            </div>`;
        } else if (expRunnerTab === 'exam') {
          const examEntries = scored.filter((e) => e.isExamPrio);
          runnerTasksHtml = `<div class="exp-runner-block">${renderChapterTree(examEntries, { forceOpenAll: false })}</div>`;
        } else if (expRunnerTab === 'retry') {
          const retryEntries = scored.filter((e) => e.isRetry);
          runnerTasksHtml = retryEntries.length
            ? `<div class="exp-runner-block">${renderChapterTree(retryEntries, { forceOpenAll: true })}</div>`
            : '<div class="exp-runner-block"><p class="muted" style="padding:12px 14px;font-size:12.5px">No exercises flagged for Solo Retry in this course yet.</p></div>';
        } else {
          runnerTasksHtml = `<div class="exp-runner-block">${renderChapterTree(scored, { forceOpenAll: false })}</div>`;
        }
      } else if (expTabsEl) {
        expTabsEl.hidden = true;
        expTabsEl.innerHTML = '';
      }

      const courseBranches = (boot.catalog || []).map((c) => {
        const mLocked = isCourseInMaintenanceForUser(c.courseId);
        const mInfo = getCourseMaintenance(c.courseId);
        const courseNotes = (boot.references || []).filter((r) => r.courseId === c.courseId || r.file === c.obsidian?.mainReference);
        const subItems = [
          {
            label: 'Practice Questions',
            badge: mLocked ? mInfo.badge : `${c.questionCount || 0}`,
            active: currentView === 'course' && selectedCourseId === c.courseId,
            hay: `${c.code} ${c.title} ${c.shortTitle} practice questions topics`,
            run: () => { leaveRunnerForExplorer(); navigate('course', { courseId: c.courseId }); },
          },
          {
            label: 'Mock Exams & Papers',
            badge: c.examInfo?.date ? c.examInfo.date.slice(0, 6) : '',
            active: currentView === 'exams',
            hay: `${c.code} ${c.title} ${c.shortTitle} exams mock papers`,
            run: () => { leaveRunnerForExplorer(); navigate('exams', { focusCourseId: c.courseId }); },
          },
          ...courseNotes.map((noteRef) => ({
            label: courseNotes.length === 1 ? 'Course Notes' : noteRef.title,
            badge: 'MD',
            active: currentView === 'references' && selectedRefFile === noteRef.file,
            hay: `${c.code} ${c.title} ${noteRef.title} notes reference formula`,
            run: () => { leaveRunnerForExplorer(); navigate('references', { refFile: noteRef.file }); },
          })),
        ].filter((it) => !q || it.hay.toLowerCase().includes(q));
        const memberDocs = (members.course(c.courseId)?.documents || []).filter((d) => !q || `${c.code} ${c.shortTitle} ${d.title || ''} ${d.section || ''} pdf file`.toLowerCase().includes(q));
        const browserPdfs = isStaticWeb
          ? (window.StudyLocalSources?.list?.(c.courseId) || []).filter((f) => !q || `${c.code} ${c.shortTitle} ${f.filename || ''} ${f.title || ''} pdf book`.toLowerCase().includes(q))
          : [];
        const deviceFiles = !isStaticWeb
          ? ensureDesktopCourseFiles(c.canvasId).filter((f) => !q || `${c.code} ${c.shortTitle} ${f.name || ''} pdf file`.toLowerCase().includes(q))
          : [];
        const totalCourseFiles = memberDocs.length + browserPdfs.length + deviceFiles.length;
        if (!subItems.length && !totalCourseFiles) return '';
        const isCurrentCourse = selectedCourseId === c.courseId || runCtx?.courseMeta?.courseId === c.courseId;
        const shouldOpen = Boolean(q || (!inSmartRunner && isCurrentCourse));
        const filesSubfolder = totalCourseFiles ? `
          <details class="exp-sub exp-files-sub" ${q ? 'open' : ''}>
            <summary class="exp-row exp-file-row exp-sub-folder-row">
              <span class="exp-chev" aria-hidden="true"></span>
              ${folderIcon}
              <span class="exp-name">Files &amp; PDFs</span>
              <span class="exp-meta">${totalCourseFiles}</span>
            </summary>
            <div class="exp-sub-files-list">
              ${browserPdfs.map((f) => {
                const openId = reg(() => openLocalPdf(f.title || f.filename || 'Local PDF', '', f.key));
                return `<button type="button" class="exp-row exp-nested-file-row" data-exp-act="${openId}" data-exp-stay="1">${fileIcon}<span class="exp-name">${esc(f.filename || f.title)}</span><span class="exp-meta">PDF</span></button>`;
              }).join('')}
              ${deviceFiles.slice(0, 40).map((f) => {
                const fileUrl = `/api/canvas-file?path=${encodeURIComponent(f.path)}`;
                const ext = String(f.name || '').split('.').pop()?.toUpperCase().slice(0, 5) || 'FILE';
                const openId = reg(() => {
                  if (f.kind === 'pdf') openLocalPdf(f.name, fileUrl);
                  else {
                    const a = document.createElement('a');
                    a.href = fileUrl;
                    a.download = f.name || '';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                  }
                });
                return `<button type="button" class="exp-row exp-nested-file-row" data-exp-act="${openId}" data-exp-stay="1">${fileIcon}<span class="exp-name">${esc(f.name)}</span><span class="exp-meta">${esc(ext)}</span></button>`;
              }).join('')}
              ${memberDocs.slice(0, 40).map((doc) => `
                <button type="button" class="exp-row exp-nested-file-row member-file" data-member-download="${esc(doc.id)}" data-member-mime="${esc(doc.mime)}" data-filename="${esc(doc.title)}">
                  ${fileIcon}<span class="exp-name">${esc(doc.title)}</span>${doc.mime === 'application/pdf' ? '<span class="exp-meta">PDF</span>' : ''}
                </button>`).join('')}
            </div>
          </details>` : '';
        return `
          <details class="exp-sub" ${shouldOpen ? 'open' : ''}>
            <summary class="exp-row exp-folder-row">
              <span class="exp-chev" aria-hidden="true"></span>
              ${folderIcon}
              <span class="exp-name">${esc(c.shortTitle || c.title)}</span>
              <span class="exp-tag">${esc(c.code)}</span>
            </summary>
            <div class="exp-children">
              ${subItems.map((it) => `
                <button type="button" class="exp-row exp-file-row ${it.active ? 'is-active' : ''}" data-exp-act="${reg(it.run)}" data-exp-stay="1">
                  ${fileIcon}
                  <span class="exp-name">${esc(it.label)}</span>
                  ${it.badge ? `<span class="exp-meta">${esc(it.badge)}</span>` : ''}
                </button>`).join('')}
              ${filesSubfolder}
            </div>
          </details>`;
      }).filter(Boolean).join('');

      const noteItems = (boot.references || [])
        .filter((r) => !q || `${r.title} ${r.code} ${r.semester || ''} notes reference`.toLowerCase().includes(q))
        .map((r) => {
          const isAct = currentView === 'references' && selectedRefFile === r.file;
          return `
            <button type="button" class="exp-row exp-file-row ${isAct ? 'is-active' : ''}" data-exp-act="${reg(() => { leaveRunnerForExplorer(); navigate('references', { refFile: r.file }); })}">
              ${fileIcon}
              <span class="exp-name">${esc(r.title)}</span>
              <span class="exp-meta">${esc(r.code || 'Note')}</span>
            </button>`;
        }).join('');

      const toolEntries = [
        { label: 'Home Dashboard', meta: '', active: currentView === 'home', hay: 'home dashboard overview', run: () => { leaveRunnerForExplorer(); navigate('home'); } },
        { label: 'All Mock Exams', meta: '', active: currentView === 'exams', hay: 'exams wiseflow mocks', run: () => { leaveRunnerForExplorer(); navigate('exams'); } },
        { label: 'Schedule & TimeEdit', meta: '', active: currentView === 'schedule', hay: 'schedule calendar timeedit', run: () => { leaveRunnerForExplorer(); navigate('schedule'); } },
        { label: 'Metrics & UPI', meta: '', active: currentView === 'analytics', hay: 'metrics analytics upi', run: () => { leaveRunnerForExplorer(); navigate('analytics'); } },
        ...(window.StudyCommunity?.enabled ? [
          { label: 'Community & Leaderboard', meta: '', active: currentView === 'community', hay: 'community leaderboard chat rooms ed', run: () => { leaveRunnerForExplorer(); navigate('community'); } },
          { label: 'Challenge to Duel', icon: 'swords', meta: '1v1', active: false, hay: 'duel challenge invite battle 1v1 break', run: () => window.StudyDuels?.openChallengeModal?.() },
        ] : []),
        ...(window.StudyPdfCraft?.isAvailable?.() ? [{ label: 'PdfCraft PDF Editor', meta: 'WASM', active: false, hay: 'pdf pdfcraft edit highlight sign merge ocr', run: () => window.StudyPdfCraft.openBlank() }] : []),
        ...(window.StudyJournal?.isAvailable?.() ? [{ label: 'Evening Debrief', meta: 'E2E', active: false, hay: 'journal evening debrief voice log notes reflection private', run: () => window.StudyJournal.open() }] : []),
        { label: 'Adamlite AI Chat', meta: 'T', active: Boolean(window.StudyAiTutor?.isOpen?.()), hay: 'adamlite ai chat tutor history', run: () => window.StudyAiTutor?.toggle?.() },
        { label: 'Settings', meta: ',', active: false, hay: 'settings theme sound school major', run: () => window.StudyUI.openSettings?.() },
      ].filter((it) => !q || `${it.label} ${it.hay}`.toLowerCase().includes(q));

      const toolItems = toolEntries.map((it) => `
        <button type="button" class="exp-row exp-file-row ${it.active ? 'is-active' : ''}" data-exp-act="${reg(it.run)}">
          ${it.icon ? uiIco(it.icon, { size: 13, cls: 'exp-svg' }) : fileIcon}
          <span class="exp-name">${esc(it.label)}</span>
          ${it.meta ? `<span class="exp-meta">${esc(it.meta)}</span>` : ''}
        </button>`).join('');

      const sections = [
        runnerTasksHtml,
        courseBranches ? `<details class="exp-section" ${!inSmartRunner || q ? 'open' : ''}><summary class="exp-section-head"><span class="exp-chev" aria-hidden="true"></span><span>COURSES</span></summary><div class="exp-section-body">${courseBranches}</div></details>` : '',
        noteItems ? `<details class="exp-section" ${q ? 'open' : ''}><summary class="exp-section-head"><span class="exp-chev" aria-hidden="true"></span><span>NOTES &amp; SHEETS</span></summary><div class="exp-section-body">${noteItems}</div></details>` : '',
        toolItems ? `<details class="exp-section" ${!inSmartRunner || q ? 'open' : ''}><summary class="exp-section-head"><span class="exp-chev" aria-hidden="true"></span><span>WORKSPACE &amp; TOOLS</span></summary><div class="exp-section-body">${toolItems}</div></details>` : '',
      ].filter(Boolean).join('');

      expTree.innerHTML = sections || '<p class="muted" style="padding:14px 12px;font-size:12.5px">No matching items.</p>';
      members.bindDownloads(expTree);
    };

    const openExplorer = (opts = null) => {
      if (!expDrawer) return;
      if (opts?.tab && ['relevant', 'chapters', 'exam', 'retry', 'files'].includes(opts.tab)) {
        expRunnerTab = opts.tab;
      }
      if (window.StudyUI?.isReferenceDrawerOpen?.()) window.StudyUI.closeReferenceDrawer();
      if (window.StudyAiTutor?.isOpen?.() && (window.StudyAiTutor?.getDockSide?.() === 'left' || window.innerWidth < 760)) {
        window.StudyAiTutor.close();
      }
      expOpen = true;
      renderExplorerTree(expFilter?.value || '');
      expDrawer.hidden = false;
      if (expBackdrop) expBackdrop.hidden = false;
      document.body.classList.add('explorer-open');
      syncExplorerTriggers(true);
      setTimeout(() => expFilter?.focus?.(), 20);
    };

    const toggleExplorer = (opts = null) => (expOpen ? closeExplorer() : openExplorer(opts));
    const refreshExplorerIfOpen = () => {
      if (!expOpen || !expTree) return;
      const prevTop = expTree.scrollTop;
      renderExplorerTree(expFilter?.value || '');
      expTree.scrollTop = prevTop;
    };
    openSiteExplorerFn = openExplorer;
    toggleSiteExplorerFn = toggleExplorer;
    refreshSiteExplorerIfOpenFn = refreshExplorerIfOpen;

    expBtn?.addEventListener('click', () => toggleExplorer());
    expTabsEl?.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('[data-exp-tab]');
      if (!btn) return;
      expRunnerTab = btn.dataset.expTab || 'relevant';
      renderExplorerTree(expFilter?.value || '');
    });
    document.getElementById('rail-brand-btn')?.addEventListener('click', () => {
      closeExplorer();
      if (!document.getElementById('view-runner')?.hidden) {
        document.getElementById('run-exit-btn')?.click();
      } else {
        navigate('home');
      }
    });
    expBackdrop?.addEventListener('click', closeExplorer);
    document.getElementById('explorer-close-btn')?.addEventListener('click', closeExplorer);
    document.getElementById('explorer-cmd-btn')?.addEventListener('click', () => {
      closeExplorer();
      openPalette();
    });
    expPdfUpload?.addEventListener('change', async (ev) => {
      const files = ev.target.files;
      const targetCid = expPdfUploadCourseId || window.StudyRunner?.getActiveCourseId?.() || selectedCourseId;
      if (!files?.length || !targetCid || !window.StudyLocalSources) return;
      const bank = await ensureCourseBank(targetCid).catch(() => null);
      const res = await window.StudyLocalSources.saveBatch(targetCid, files, bank?.sources || {});
      ev.target.value = '';
      if (res.saved.length) {
        toast(`Saved ${res.saved.length} PDF${res.saved.length === 1 ? '' : 's'} privately in this browser.`);
        refreshExplorerIfOpen();
      }
      if (res.errors.length) toast(res.errors[0]);
    });

    // VS Code-style drag-to-resize right edge on Explorer sidebar
    expResizeHandle?.addEventListener('pointerdown', (ev) => {
      if (window.innerWidth < 1024 || !expDrawer) return;
      ev.preventDefault();
      const railW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--runner-rail-width')) || 42;
      expResizeHandle.classList.add('is-dragging');
      document.body.style.userSelect = 'none';
      const onMove = (mEv) => {
        const nextW = Math.max(240, Math.min(480, Math.round(mEv.clientX - railW)));
        document.documentElement.style.setProperty('--explorer-w', `${nextW}px`);
      };
      const onUp = () => {
        expResizeHandle.classList.remove('is-dragging');
        document.body.style.userSelect = '';
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        const curW = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--explorer-w'));
        if (Number.isFinite(curW)) {
          try { localStorage.setItem(EXP_WIDTH_KEY, String(Math.round(curW))); } catch {}
        }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    let expFilterTimer = null;
    expFilter?.addEventListener('input', () => {
      clearTimeout(expFilterTimer);
      expFilterTimer = setTimeout(() => renderExplorerTree(expFilter.value), 120);
    });
    expTree?.addEventListener('click', (ev) => {
      const qBtn = ev.target?.closest?.('[data-exp-queue]');
      if (qBtn) {
        ev.stopPropagation();
        const qid = qBtn.dataset.expQueue;
        if (qid) {
          const prevTop = expTree.scrollTop;
          window.StudyRunner?.openExerciseInRun?.(qid, { mode: 'queue' });
          renderExplorerTree(expFilter?.value || '');
          expTree.scrollTop = prevTop;
        }
        return;
      }
      const btn = ev.target?.closest?.('[data-exp-act]');
      if (!btn) return;
      const fn = expActions[Number(btn.dataset.expAct)];
      const keepDockedOpen = btn.dataset.expStay === '1' && window.innerWidth >= 1024;
      if (!keepDockedOpen) closeExplorer();
      if (typeof fn === 'function') fn();
      if (keepDockedOpen) refreshExplorerIfOpen();
    });

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && expOpen) {
        ev.preventDefault();
        closeExplorer();
        return;
      }
      if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        closeExplorer();
        if (dialog.open) dialog.close();
        else openPalette();
        return;
      }
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (document.body.classList.contains('in-runner')) return;
      if (document.querySelector('dialog[open]')) return;
      const tag = ev.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ev.target?.isContentEditable) return;
      const k = ev.key.toLowerCase();
      if (k === 'e') {
        ev.preventDefault();
        toggleExplorer();
      } else if (k === 'o') {
        ev.preventDefault();
        closeExplorer();
        toggleSiteReferenceSidebar();
      } else if (k === 't') {
        ev.preventDefault();
        window.StudyAiTutor?.toggle?.();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // INITIALIZATION & DEEP-LINK URL ROUTING
  // ---------------------------------------------------------------------------
  async function init() {
    bindGlobalChrome();
    bindCommandPalette();
    receiveDesktopSetup();
    document.getElementById('mobile-sync-dismiss').onclick = () => {
      try { sessionStorage.setItem('study-os-dismiss-mobile-sync', '1'); } catch {}
      document.getElementById('mobile-sync-tip').hidden = true;
    };
    document.getElementById('mobile-sync-action').onclick = async () => {
      if (window.StudyCommunity.isSignedIn() ||
          await window.StudyCommunity.requireProfile({ allowDemo: true, forcePrompt: true })) navigate('schedule');
    };
    let lastSwUpdateCheckAt = 0;
    const ensureStaticServiceWorker = () => {
      if (!isStaticWeb || !navigator.serviceWorker) return;
      const run = () => {
        navigator.serviceWorker.getRegistration?.('./')
          .then((existing) => {
            if (existing) {
              lastSwUpdateCheckAt = Date.now();
              return existing.update?.().catch(() => {});
            }
            return navigator.serviceWorker.register('./offline-worker.js').then(() => {
              lastSwUpdateCheckAt = Date.now();
              offlineStatus = 'Saved for offline';
              syncSettingsRows();
            });
          })
          .catch(() => {});
      };
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(run, { timeout: 4000 });
      } else {
        setTimeout(run, 1500);
      }
    };
    if (isStaticWeb && navigator.serviceWorker) {
      ensureStaticServiceWorker();
    }
    const globalHeader = document.getElementById('global-header');
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--notes-header-height', `${globalHeader.offsetHeight}px`);
    }).observe(globalHeader);
    if (!isStaticWeb) {
      rewriteLocalStaticLinks(document);
      document.addEventListener('click', (ev) => {
        const a = ev.target?.closest?.('a[href]');
        if (!a) return;
        const raw = a.getAttribute('href') || '';
        if (!STATIC_WEB_ONLY_PAGES_RE.test(raw)) return;
        a.setAttribute('href', `https://studyos.no/${raw.replace(/^\.\//, '')}`);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener');
      }, true);
      openCanvasSync = bindCanvasSync();
      openCanvasFiles = bindCanvasFiles();
      bindStudyAdmin();
      document.getElementById('local-book-dialog').addEventListener('close', () => window.StudyPdf.dispose());
    }
    window.StudyRunner.bindRunnerGlobals();
    document.querySelector('[data-nav="community"]').hidden = !window.StudyCommunity.enabled;
    const mobComm = document.getElementById('mobile-dock-community');
    const mobExams = document.getElementById('mobile-dock-exams');
    const mobMetrics = document.getElementById('mobile-dock-metrics');
    // Keep Apple HIG 5-tab mobile dock: Home, Exams, Courses, Notes, Plan (Community & Metrics via header/Home)
    if (mobExams) mobExams.hidden = false;
    if (mobComm) mobComm.hidden = true;
    if (mobMetrics) mobMetrics.hidden = true;
    document.getElementById('runner-room-popover')?.addEventListener('toggle', (ev) => {
      if (ev.newState === 'open') {
        window.StudyRooms?.renderRunnerPopover?.();
      }
    });
    window.StudyCommunity.queueStatsSync();
    window.StudyDuels?.init?.();
    if (isStaticWeb) setTimeout(() => { maybeShowTopRightSyncNudge(false); }, 2500);
    if (isStaticWeb) window.addEventListener('pagehide', flushPendingDrafts);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      if (isStaticWeb && navigator.serviceWorker && Date.now() - lastSwUpdateCheckAt >= 30 * 60_000) {
        lastSwUpdateCheckAt = Date.now();
        navigator.serviceWorker.getRegistration?.('./').then((reg) => reg?.update?.()).catch(() => {});
      }
      if (window.StudyCommunity?.isSignedIn?.()) {
        if (Date.now() - cloudSyncMeta.updatedAt >= 60_000) {
          syncCloudProgress().catch(() => {});
        }
        window.StudyCommunity.pollSharesNow?.().catch?.(() => {});
      }
    });

    document.querySelectorAll('.tab-btn, .mobile-dock-btn').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.dataset.nav));
    });
    document.getElementById('nav-brand')?.addEventListener('click', () => navigate('home'));
    document.getElementById('btn-export-backup')?.addEventListener('click', () => {
      exportBackupFile();
      toast('Exported Study-OS backup.');
    });
    document.getElementById('btn-home-tutor')?.addEventListener('click', () => {
      window.StudyUI.closeSettings?.();
      if (window.StudyAiTutor?.open) window.StudyAiTutor.open();
      else window.StudyTutor.open();
    });
    document.getElementById('btn-home-mcp-share')?.addEventListener('click', () => {
      window.StudyUI.closeSettings?.();
      window.StudyTutor?.open?.();
    });
    document.getElementById('btn-save-offline')?.addEventListener('click', saveForOffline);
    document.getElementById('btn-install-pwa')?.addEventListener('click', () => {
      window.StudyPWA?.install?.();
    });
    document.getElementById('settings-profile-card')?.addEventListener('click', async () => {
      if (!window.StudyCommunity?.enabled) return;
      window.StudyUI.closeSettings?.();
      if (!window.StudyCommunity.isSignedIn()) {
        const ok = await window.StudyCommunity.requireProfile({ allowDemo: true, forcePrompt: true });
        if (ok) {
          await window.StudyRooms.restore();
          await members.restore();
          await refreshBootstrap();
        }
        return;
      }
      if (!document.getElementById('view-runner').hidden) document.getElementById('run-exit-btn').click();
      navigate('community');
    });
    const openHeaderSignIn = async () => {
      window.StudyUI.closeSettings?.();
      const ok = await window.StudyCommunity.requireProfile({ allowDemo: true, forcePrompt: true });
      if (ok) {
        await window.StudyRooms.restore();
        await members.restore();
        await syncCloudProgress({ interactive: true }).catch(() => {});
        await refreshBootstrap();
        if (isStaticWeb && !members.isUnlocked()) maybePromptFirstLoginBiSync();
      }
    };
    document.getElementById('settings-signin-btn')?.addEventListener('click', openHeaderSignIn);
    document.getElementById('hdr-signin-btn')?.addEventListener('click', openHeaderSignIn);
    document.getElementById('run-canvas-btn').addEventListener('click', () => openBiSyncHub());
    document.getElementById('run-profile-btn').addEventListener('click', () => {
      if (!window.StudyCommunity?.enabled) window.StudyUI.openSettings();
      else if (window.StudyCommunity.isSignedIn()) window.StudyCommunity.openSecuritySheet();
      else openHeaderSignIn();
    });
    document.getElementById('settings-passkeys-btn')?.addEventListener('click', () => {
      window.StudyUI.closeSettings?.();
      window.StudyCommunity.openSecuritySheet?.();
    });
    document.getElementById('settings-cloud-sync-btn')?.addEventListener('click', () => {
      syncCloudProgress({ interactive: true });
    });
    document.getElementById('settings-signout-btn')?.addEventListener('click', async () => {
      await window.StudyCommunity.signOut?.();
      cloudSyncMeta = { status: '', updatedAt: 0, recordCount: 0 };
      syncSettingsRows();
      toast('Signed out on this browser.');
      if (currentView === 'community') navigate('home');
      else await refreshBootstrap(false);
    });
    document.getElementById('settings-bi-sync-btn')?.addEventListener('click', () => {
      window.StudyUI.closeSettings?.();
      openBiSyncHub();
    });
    document.getElementById('settings-canvas-sync-btn')?.addEventListener('click', () => {
      window.StudyUI.closeSettings?.();
      openCanvasSync?.('canvas');
    });
    document.getElementById('settings-ed-sync-btn')?.addEventListener('click', () => {
      window.StudyUI.closeSettings?.();
      openCanvasSync?.('ed');
    });
    document.getElementById('settings-add-files-btn')?.addEventListener('click', () => {
      window.StudyUI.closeSettings?.();
      openCanvasFiles?.();
    });
    document.getElementById('settings-archive-path-btn')?.addEventListener('click', async () => {
      window.StudyUI.closeSettings?.();
      const ca = boot.canvasArchive || {};
      const p = prompt('Enter full path to your local Canvas-Archive folder:', ca.configuredPath || ca.archivePath || '');
      if (p === null) return;
      boot = await apiPost('/api/canvas/config', { canvasArchivePath: p.trim() });
      toast('Updated Canvas-Archive path!');
      syncSettingsRows();
      if (currentView === 'home') renderHome();
    });

    document.getElementById('btn-refresh-cal')?.addEventListener('click', async () => {
      window.StudyUI.closeSettings?.();
      if (isStaticWeb) {
        navigate('schedule');
        return;
      }
      toast('Refreshing calendar…');
      await refreshBootstrap(true);
      toast('Calendar synced!');
    });

    const impBtn = document.getElementById('btn-import-json');
    const impFile = document.getElementById('file-import-json');
    impBtn?.addEventListener('click', () => impFile.click());
    impFile?.addEventListener('change', async () => {
      const f = impFile.files?.[0];
      if (!f) return;
      window.StudyUI.closeSettings?.();
      try {
        const data = JSON.parse(await f.text());
        if (isStaticWeb) {
          flushPendingDrafts();
          const message = restoreWebBackup(data);
          if (message) {
            window.StudyCommunity.queueStatsSync();
            queueCloudSync();
            await refreshBootstrap();
            toast(message);
          }
        } else {
          const res = await apiPost('/api/import-legacy', data);
          toast(`Imported ${res.importedRecords || 0} saved question records!`);
          await refreshBootstrap();
        }
      } catch {
        toast('Could not open this file. Choose a Study-OS JSON backup.');
      }
      impFile.value = '';
    });

    let params;
    let sharedExamSignIn = false;
    try {
      // Kick off bootstrap fetch immediately in parallel with OAuth / profile / rooms restore (eliminates cold-start waterfall)
      const earlyBootPromise = refreshBootstrap(false).catch(() => {});
      await window.StudyLocalSources?.init?.();
      const oauthReturn = await window.StudyCommunity?.handleOAuthCallback?.();
      params = new URLSearchParams(window.location.search);
      sharedExamSignIn = isStaticWeb && window.StudyCommunity?.enabled
        && params.get('signin') === '1' && Boolean(params.get('play')?.trim() && params.get('coll')?.trim());
      const signedIn = await window.StudyCommunity.requireProfile({ allowDemo: true, silent: true });
      let unlockedMemberNow = false;
      if (signedIn) {
        const wasUnlocked = members.isUnlocked();
        await Promise.all([
          window.StudyRooms.restore().catch(() => {}),
          members.restore().catch(() => {}),
        ]);
        window.StudyCommunity.pollSharesNow?.().catch?.(() => {});
        const prof = window.StudyCommunity.getCurrentProfile?.();
        if (prof?.isAdmin && prof?.memberKey && members.enabled && !members.isUnlocked()) {
          await members.unlock(prof.memberKey, true).catch(() => {});
        }
        unlockedMemberNow = !wasUnlocked && members.isUnlocked();
      }
      await earlyBootPromise;
      if (unlockedMemberNow) {
        await refreshBootstrap(false);
      }
      syncSettingsRows();
      renderCourseDirectory();
      if (signedIn) {
        syncCloudProgress().catch(() => {});
        if (isStaticWeb && !sharedExamSignIn && params.get('connect_extension') !== '1' && !members.isUnlocked()) {
          maybePromptFirstLoginBiSync();
        }
      }
      await window.StudySets.activateDraft();
      bindMemberAccess();
      if (oauthReturn?.needsJoin && !sharedExamSignIn) {
        window.StudyCommunity?.resumePendingOAuthJoin?.().catch(() => {});
      } else if (oauthReturn?.linked) {
        window.StudyCommunity?.openSecuritySheet?.().catch(() => {});
      }
    } catch {
      const hero = document.getElementById('up-next-hero');
      hero.innerHTML = '<h1>Could not load Study-OS</h1><p>Check your connection and try again.</p><button type="button" class="primary-btn">Retry</button>';
      hero.querySelector('button').onclick = () => window.location.reload();
      return;
    }

    // Handle deep links (`?course=exc3430-accounting&origin=official_only&diff=2&sort=exam_relevance&code=BI2026`,
    // `?view=exams|references|schedule|community`, `?join_room=CODE`, or `?autostart_event=...`)
    const joinRoomCode = (params.get('join_room') || '').trim().toUpperCase();
    const qAccessCode = (params.get('code') || params.get('pass') || params.get('invite') || '').trim().slice(0, 120);
    const autoEvent = params.get('autostart_event');
    const qCourseRaw = (params.get('course') || '').trim();
    const qTopic = (params.get('topic') || '').trim();
    const qView = (params.get('view') || '').trim().toLowerCase();
    const qDlpfc = (params.get('dlpfc') || '').trim().toLowerCase();
    const qDiffRaw = (params.get('diff') || '').trim().toLowerCase();
    const autoStart = params.get('autostart') === '1';
    const connectExtension = isStaticWeb && params.get('connect_extension') === '1';
    const importExamDeepLink = params.get('import_exam') === '1';
    const importExamPrefill = importExamDeepLink
      ? {
          courseCode: (params.get('course_code') || '').trim().slice(0, 32),
          courseTitle: (params.get('course_title') || '').trim().slice(0, 140),
          school: (params.get('school') || '').trim().slice(0, 48),
        }
      : null;

    if (qAccessCode) {
      // Remember the class code across the session even if user clicks "Preview first" before signing in
      if (!/^sos1_/i.test(qAccessCode)) {
        window.StudyCommunity?.setPendingAccessCode?.(qAccessCode);
      }
      // Strip the code param from the visible address bar immediately while preserving target course/filters
      const cleanParams = new URLSearchParams(window.location.search);
      cleanParams.delete('code');
      cleanParams.delete('pass');
      cleanParams.delete('invite');
      const nextUrl = cleanParams.toString() ? `${window.location.pathname}?${cleanParams.toString()}` : window.location.pathname;
      window.history.replaceState({}, '', nextUrl);
      if (window.StudyCommunity?.isSignedIn?.() && !/^sos1_/i.test(qAccessCode)) {
        window.StudyCommunity.redeemAccessCode(qAccessCode).then(async (res) => {
          if (res?.archiveUnlocked) {
            window.StudyCommunity?.clearPendingAccessCode?.();
            await refreshBootstrap(false);
            toast('Access pass activated — BI course PDFs unlocked!');
          }
        }).catch(() => {});
      }
    }

    const COURSE_SLUG_ALIASES = {
      'exc3430-accounting': 'acct-2527',
      'accounting': 'acct-2527',
      'exc3420-economics': 'econ-2522',
      'economics': 'econ-2522',
      'econ': 'econ-2522',
      'eba1181-mathematics': 'math-2588',
      'mathematics': 'math-2588',
      'math': 'math-2588',
      'exc3460-leadership': 'ob-2537',
      'leadership': 'ob-2537',
      'ob': 'ob-2537',
      'eba3400-programming': 'prog-3021',
      'programming': 'prog-3021',
      'prog': 'prog-3021',
    };
    const resolveCourseIdParam = (raw) => {
      if (!raw) return '';
      const lower = raw.toLowerCase();
      if (COURSE_SLUG_ALIASES[lower]) return COURSE_SLUG_ALIASES[lower];
      const exact = (boot.catalog || []).find((c) => c.courseId === raw);
      if (exact) return exact.courseId;
      const norm = raw.toUpperCase().replace(/[\s_-]+/g, '');
      const byCode = (boot.catalog || []).find((c) => {
        const cNorm = String(c.code || '').toUpperCase().replace(/[\s_-]+/g, '');
        return cNorm === norm || String(c.canvasId || '') === raw || String(c.courseId || '').toUpperCase().replace(/[\s_-]+/g, '') === norm;
      });
      return byCode?.courseId || raw;
    };
    const qCourse = resolveCourseIdParam(qCourseRaw);

    const normalizeDiffParam = (dVal, dlpfcVal) => {
      const v = dVal || dlpfcVal;
      if (v === '3' || v === 'high' || v === 'high_dlpfc' || v === 'hard') return '3';
      if (v === '2' || v === 'med' || v === 'medium' || v === 'med_dlpfc') return '2';
      if (v === '1' || v === 'low' || v === 'low_dlpfc' || v === 'easy') return '1';
      if (v === '2plus' || v === 'med_high') return '2plus';
      return '';
    };

    const sharedPlaylistSpec = parseSharedPlaylistFromParams(params, resolveCourseIdParam);
    const hasExplicitDeepLink = Boolean(
      sharedPlaylistSpec
      || /^[A-F0-9]{8}$/.test(joinRoomCode)
      || (params.get('ide_complete') === '1' && params.get('qid'))
      || qView
      || autoEvent
      || qCourse
      || connectExtension
      || importExamDeepLink
    );
    const restoredRun = await window.StudyRunner?.restorePersistedRun?.({ autoOpen: !hasExplicitDeepLink });
    if (restoredRun?.opened) {
      return;
    }
    if (restoredRun?.restored) {
      renderHome();
    }

    if (importExamDeepLink) {
      window.history.replaceState({}, '', window.location.pathname);
      await navigate('exams', { fromBoot: true });
      setTimeout(() => {
        window.StudySets?.openExamPdfImporter?.(importExamPrefill || {});
      }, 60);
      return;
    }

    if (connectExtension) {
      await navigate('home');
      openBiSyncHub();
      return;
    }

    if (sharedPlaylistSpec) {
      const landsOnExams = Boolean(sharedExamSignIn || sharedPlaylistSpec.examCollectionId);
      if (landsOnExams) {
        await navigate('exams', { focusCourseId: sharedPlaylistSpec.courseId, fromBoot: true });
      }
      if (sharedExamSignIn && !window.StudyCommunity.isSignedIn()) {
        const signedIn = await window.StudyCommunity.requireProfile({
          forcePrompt: true,
          prefillCode: qAccessCode,
        });
        if (!signedIn) return;
      }
      window.history.replaceState({}, '', window.location.pathname);
      if (!landsOnExams) await navigate('home');
      await openSharedPlaylistPrompt(sharedPlaylistSpec);
      return;
    }

    if (/^[A-F0-9]{8}$/.test(joinRoomCode) && window.StudyCommunity?.enabled) {
      window.history.replaceState({}, '', window.location.pathname);
      if (await window.StudyCommunity.requireProfile({ allowDemo: false, forcePrompt: true })) {
        await window.StudyRooms.joinByCode(joinRoomCode);
      }
      return;
    }

    // Two-way sync callback from Study-OS Companion IDE extension (`?ide_complete=1&qid=...&sec=...&acc=...`)
    if (params.get('ide_complete') === '1' && params.get('qid')) {
      const ideQid = String(params.get('qid') || '').trim();
      const ideSec = Math.max(1, Math.min(18000, Math.round(Number(params.get('sec')) || 60)));
      const ideReview = params.get('review') === '1';
      const ideAccRaw = params.get('acc');
      const ideCells = String(params.get('cells') || '').trim();
      const ideTs = String(params.get('ts') || '').trim();
      window.history.replaceState({}, '', window.location.pathname);

      const courseIdFromQid = ideQid.includes(':') ? ideQid.split(':')[0] : 'prog-3021';
      const cMeta = (boot.catalog || []).find((c) => c.courseId === courseIdFromQid);
      if (cMeta) {
        try {
          const bank = await ensureCourseBank(cMeta.courseId);
          const qObj = (bank?.questions || []).find((q) => q.id === ideQid);
          if (qObj) {
            if (ideReview) {
              window.StudyRunner.startRun({
                courseMeta: cMeta,
                bank,
                questionIds: [qObj.id],
                mode: 'practice',
                profile: 'learning',
              });
              toast(`Opened ${qObj.title.slice(0, 48)} — click Reveal Solution to check your IDE output.`);
              return;
            }
            const nonceKey = 'study-os-ide-sync-nonces-v1';
            let seen = [];
            try { seen = JSON.parse(localStorage.getItem(nonceKey) || '[]'); } catch {}
            const dedupeId = ideTs ? `${ideQid}:${ideTs}` : '';
            if (!dedupeId || !seen.includes(dedupeId)) {
              if (dedupeId) {
                seen = [...seen.slice(-30), dedupeId];
                try { localStorage.setItem(nonceKey, JSON.stringify(seen)); } catch {}
              }
              const qAcc = Math.max(0, Math.min(1, Number(ideAccRaw ?? 1)));
              const aiParSec = calibratedParSec(qObj, 'learning');
              const dlpfcTier = effectiveDlpfc(qObj).tier;
              const res = await logAttempt({
                questionId: qObj.id,
                courseId: cMeta.courseId,
                topicId: qObj.topicId,
                kind: qObj.kind || 'coding',
                profile: 'learning',
                dlpfcTier,
                activeSec: ideSec,
                wallSec: ideSec,
                aiParSec,
                hintsUsed: 0,
                hintHandicapSec: 30,
                qualityAccuracy: qAcc,
                focusSwitchCount: 0,
                awayElapsedSec: 0,
                source: 'ide_companion',
                ideVerified: true,
                verificationTier: 'ide_verified',
              });
              const beatTxt = res?.attempt?.beatAi ? ' · Beat AI Par!' : '';
              const cellTxt = ideCells ? ` · ${ideCells} cells` : '';
              toast(`Synced ${ideQid.split(':')[1] || ideQid} from IDE (${window.StudyUI.clockSec(ideSec)}${cellTxt}${beatTxt})`);
            }
            navigate('course', { courseId: cMeta.courseId });
            return;
          }
        } catch {}
      }
    }

    if (qView === 'playbook') {
      window.history.replaceState({}, '', window.location.pathname);
      window.StudyPlaybook?.open?.();
      return;
    }

    if (autoEvent) {
      const blk = (boot.calendar?.blocks || []).find((b) => b.eventId === autoEvent);
      if (blk && blk.courseId) {
        window.history.replaceState({}, '', window.location.pathname);
        await launchCalendarBlock(blk);
        return;
      }
    }
    if (qView === 'community' && window.StudyCommunity?.enabled) {
      const section = (params.get('section') || '').trim().toLowerCase();
      await navigate('community', { fromBoot: true });
      if (section === 'ed' || section === 'ed-discussion') {
        document.getElementById('community-ed-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else if (['exams', 'references', 'schedule', 'analytics', 'metrics'].includes(qView)) {
      const resolvedView = qView === 'metrics' ? 'analytics' : qView;
      if (resolvedView === 'references' && isStaticWeb) {
        const target = findPublicReference(params.get('note') || '');
        if (target) {
          await navigate('references', { refFile: target.entry.file, refDoc: target.file, heading: params.get('section') || '', fromBoot: true });
        } else {
          await navigate(resolvedView, { focusCourseId: qCourse || '', fromBoot: true });
        }
      } else {
        await navigate(resolvedView, { focusCourseId: qCourse || '', fromBoot: true });
      }
    } else if (qCourse || qView === 'course' || qView === 'courses') {
      const targetCourseId = qCourse || boot.catalog?.[0]?.courseId || '';
      if (targetCourseId) {
        if (autoStart) {
          window.history.replaceState({}, '', window.location.pathname);
          const normDiff = normalizeDiffParam(qDiffRaw, qDlpfc);
          const mode = normDiff === '3' ? 'high_dlpfc' : normDiff === '2' ? 'med_dlpfc' : normDiff === '1' ? 'low_dlpfc' : 'auto';
          const exact = normDiff === '3' ? 3 : normDiff === '2' ? 2 : normDiff === '1' ? 1 : 0;
          await launchSmartCourseRun(targetCourseId, homeBlockMinutes || 50, 'learning', qTopic, mode, false, exact);
        } else {
          const filters = {
            preset: (params.get('preset') || '').trim(),
            origin: (params.get('origin') || '').trim(),
            real: params.get('real') === '1' || params.get('real') === 'true',
            topic: qTopic,
            coll: (params.get('coll') || params.get('collection') || '').trim(),
            kind: (params.get('kind') || params.get('format') || '').trim(),
            diff: normalizeDiffParam(qDiffRaw, qDlpfc),
            horizon: (params.get('horizon') || '').trim(),
            status: (params.get('status') || '').trim(),
            sort: (params.get('sort') || '').trim(),
            group: params.get('group') === '1' || params.get('group') === 'true',
            budget: (params.get('budget') || '').trim(),
            profile: (params.get('profile') || '').trim(),
            q: (params.get('q') || params.get('search') || '').trim(),
          };
          await navigate('course', { courseId: targetCourseId, filters, fromBoot: true });
        }
      }
    }

    // Only auto-open the sign-in/unlock modal on initial load when an explicit invite/pass code is in the URL;
    // cold visitors should be able to explore courses and solve Question #1 immediately with zero friction.
    if (isStaticWeb && window.StudyCommunity?.enabled && !window.StudyCommunity.isSignedIn() && Boolean(qAccessCode) && !/bot|crawler|spider|lighthouse/i.test(navigator.userAgent || '')) {
      window.StudyCommunity.requireProfile({
        allowDemo: true,
        forcePrompt: true,
        prefillCode: qAccessCode,
      }).then(async (ok) => {
        if (!ok) return;
        await window.StudyRooms.restore().catch(() => {});
        await members.restore().catch(() => {});
        await syncCloudProgress().catch(() => {});
        await refreshBootstrap(false);
        syncSettingsRows();
      }).catch(() => {});
    }

    window.StudyExamRecall?.init?.({
      isStaticWeb,
      hasDeepLink: hasExplicitDeepLink || Boolean(qAccessCode),
    });
  }

  document.addEventListener('DOMContentLoaded', init);

  function formatFileSize(bytes) {
    const n = Number(bytes || 0);
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    if (n >= 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${n} B`;
  }

  const STUDY_OS_SYNC_EXT_ID = 'fmicoggjnplakkankhdjfdebbclohmih';
  const pendingSyncBridgeReqs = new Map();
  let syncNudgePollDone = false;

  function requestSyncViaBridge(postType, resultType, payload = {}, timeoutMs = 12_000) {
    if (!document.documentElement.dataset.studyOsSyncExt) return Promise.resolve(null);
    return new Promise((resolve) => {
      const requestId = `sb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const timer = setTimeout(() => {
        pendingSyncBridgeReqs.delete(requestId);
        resolve(null);
      }, timeoutMs);
      pendingSyncBridgeReqs.set(requestId, { resultType, resolve, timer });
      try {
        window.postMessage({ type: postType, requestId, ...payload }, window.location.origin);
      } catch {
        clearTimeout(timer);
        pendingSyncBridgeReqs.delete(requestId);
        resolve(null);
      }
    });
  }

  async function requestSyncExtension(message) {
    const runtime = window.chrome?.runtime;
    if (window.location.origin === 'https://studyos.no' && runtime?.sendMessage) {
      const direct = await new Promise((resolve) => {
        try {
          runtime.sendMessage(STUDY_OS_SYNC_EXT_ID, message, (response) => {
            resolve(runtime.lastError ? null : response);
          });
        } catch {
          resolve(null);
        }
      });
      if (direct) return direct;
    }
    if (message?.action === 'connectionStatus' || message?.action === 'syncStatus') {
      const viaBridge = await requestSyncViaBridge('STUDY_OS_GET_SYNC_STATUS', 'STUDY_OS_SYNC_STATUS_RESULT', {}, 3500);
      return viaBridge?.ok ? viaBridge : null;
    }
    if (message?.action === 'connectStudyOs' || message?.action === 'syncNow') {
      const viaBridge = await requestSyncViaBridge('STUDY_OS_TRIGGER_SYNC', 'STUDY_OS_TRIGGER_SYNC_RESULT', {
        code: message.code || '',
        syncAfter: message.syncAfter !== false,
      }, 25_000);
      return viaBridge || null;
    }
    return null;
  }

  const SYNC_NUDGE_PREF_KEY = 'study-os-sync-nudge-v1';
  const SYNC_NUDGE_SNOOZE_KEY = 'study-os-sync-nudge-snooze-v1';

  function dismissSyncNudge(forever = false) {
    const pill = document.getElementById('sync-nudge-pill');
    if (pill) pill.remove();
    try {
      if (forever) localStorage.setItem(SYNC_NUDGE_PREF_KEY, 'off');
      else localStorage.setItem(SYNC_NUDGE_SNOOZE_KEY, String(Date.now() + 24 * 60 * 60 * 1000));
    } catch {}
  }

  async function triggerSeamlessOneClickSync(btnEl) {
    if (!window.StudyCommunity?.isSignedIn?.()) {
      openBiSyncHub();
      return false;
    }
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = 'Syncing…';
    }
    try {
      const st = await requestSyncExtension({ action: 'connectionStatus' });
      let res = null;
      if (!st?.connected) {
        const { code } = await window.StudyCommunity.createLinkCode();
        res = await requestSyncExtension({ action: 'connectStudyOs', code, syncAfter: true });
        if (!res?.connected) throw new Error(res?.error || 'Open the Study-OS Sync extension once to link.');
        res = res.syncResult || { ok: true, state: 'linked' };
      } else {
        res = await requestSyncExtension({ action: 'syncNow' });
      }
      if (res?.state === 'openSite') {
        toast('Open your signed-in Canvas, TimeEdit/TP, or Ed tab first, then tap Sync again.');
        openBiSyncHub();
        return false;
      }
      if (res?.ok || res?.state === 'synced' || res?.state === 'linked') {
        markBiSyncedNow();
        const incomingMatched = res?.matchedCommunityAssets || res?.syncResult?.matchedCommunityAssets || res?.summary?.matchedCommunityAssets || null;
        if (incomingMatched && typeof incomingMatched === 'object') {
          lastSyncedMatchedAssets = { ...lastSyncedMatchedAssets, ...incomingMatched };
        }
        await Promise.all([
          syncCloudProgress({ interactive: false }).catch(() => {}),
          fetchCommunityDirectoryData(true).catch(() => {}),
        ]);
        const afterWs = loadWebState();
        const syncedCourseList = Array.isArray(afterWs.canvasSnapshot?.courses) ? afterWs.canvasSnapshot.courses : [];
        const matchedSummary = summarizeMatchedCommunityAssets(incomingMatched || lastSyncedMatchedAssets, syncedCourseList.length);
        const hi = getCanvasSyncHighlights(afterWs.canvasSnapshot);
        const latestPub = hi.newItems[0]?.publishedAt || hi.newItems[0]?.updatedAt;
        const pubNote = latestPub ? ` · latest published ${formatCanvasTimeShort(latestPub)}` : '';
        const pill = document.getElementById('sync-nudge-pill');
        if (pill) {
          if (hi.newItems.length > 0) {
            pill.innerHTML = `<span class="sync-nudge-dot is-ok" aria-hidden="true"></span><span>Synced · ${hi.newItems.length} new${esc(pubNote)}</span><button type="button" class="primary-btn sync-nudge-cta" id="btn-sync-nudge-view">View</button><button type="button" class="sync-nudge-close" id="btn-sync-nudge-done-x" aria-label="Dismiss">×</button>`;
            pill.querySelector('#btn-sync-nudge-view')?.addEventListener('click', () => { pill.remove(); openBiSyncHub(); });
            pill.querySelector('#btn-sync-nudge-done-x')?.addEventListener('click', () => pill.remove());
          } else {
            pill.innerHTML = `<span class="sync-nudge-dot is-ok" aria-hidden="true"></span><span>${esc(matchedSummary.text || 'Synced with Study-OS · Up to date')}</span>`;
            setTimeout(() => pill.remove(), matchedSummary.matchedCount ? 4800 : 2600);
          }
        } else if (matchedSummary.text) {
          toast(matchedSummary.text);
        } else if (hi.newItems.length > 0) {
          toast(`Synced · ${hi.newItems.length} new on Canvas${pubNote}`);
        }
        if (currentView === 'home') { renderHome(); renderCourseDirectory(); }
        else if (currentView === 'schedule') renderScheduleStudio();
        else if (currentView === 'exams') renderExamsHub();
        return true;
      }
      throw new Error(res?.error || 'Could not reach Study-OS Sync.');
    } catch (err) {
      toast(err?.message || 'Sync could not start — opening Sync dialog.');
      openBiSyncHub();
      return false;
    } finally {
      if (btnEl && btnEl.isConnected) {
        btnEl.disabled = false;
        btnEl.textContent = 'Sync now';
      }
    }
  }

  async function maybeShowTopRightSyncNudge(force = false) {
    if (!isStaticWeb) return;
    if (!force && syncNudgePollDone) return;
    if (!window.StudyCommunity?.isSignedIn?.()) return;
    if (document.body.classList.contains('in-runner')) return;
    try {
      if (localStorage.getItem(SYNC_NUDGE_PREF_KEY) === 'off') return;
      const snoozedUntil = Number(localStorage.getItem(SYNC_NUDGE_SNOOZE_KEY) || 0);
      if (!force && snoozedUntil > Date.now()) return;
    } catch {}
    syncNudgePollDone = true;

    const extStatus = await requestSyncExtension({ action: 'syncStatus' });
    const ws = loadWebState();
    const lastSyncMs = Math.max(
      Date.parse(ws.canvasSnapshot?.capturedAt || '') || 0,
      Number(extStatus?.lastSiteSyncAt?.canvas || 0),
      Number(extStatus?.lastSiteSyncAt?.portal || 0),
      Number(extStatus?.lastSiteSyncAt?.ed || 0),
      Number(localStorage.getItem('study-os-bi-last-sync-v1') || 0)
    );
    const ageHours = lastSyncMs ? (Date.now() - lastSyncMs) / 3_600_000 : Infinity;
    const openSites = extStatus?.openSites || {};
    const openCount = Number(Boolean(openSites.canvas)) + Number(Boolean(openSites.portal)) + Number(Boolean(openSites.timeedit)) + Number(Boolean(openSites.ed));

    let label = '';
    let ctaLabel = 'Sync now';
    let useDirectSync = false;

    if (extStatus && openCount > 0 && ageHours >= 6) {
      const school = extStatus.canvasSchool ? `${extStatus.canvasSchool} ` : '';
      label = extStatus.connected
        ? `${school}${openCount} school tab${openCount === 1 ? '' : 's'} ready`
        : `Extension ready · 1-click connect & sync`;
      ctaLabel = extStatus.connected ? 'Sync now' : 'Connect & sync';
      useDirectSync = true;
    } else if (extStatus && ageHours >= 72 && lastSyncMs > 0) {
      const days = Math.max(3, Math.floor(ageHours / 24));
      label = `Canvas synced ${days}d ago`;
      ctaLabel = openCount > 0 ? 'Sync now' : 'Sync';
      useDirectSync = openCount > 0;
    } else {
      return;
    }

    let pill = document.getElementById('sync-nudge-pill');
    if (!pill) {
      pill = document.createElement('aside');
      pill.id = 'sync-nudge-pill';
      pill.className = 'sync-nudge-pill';
      pill.setAttribute('aria-label', 'Canvas sync reminder');
      document.body.appendChild(pill);
    }
    pill.innerHTML = `
      <span class="sync-nudge-dot" aria-hidden="true"></span>
      <span class="sync-nudge-text">${esc(label)}</span>
      <button type="button" class="primary-btn sync-nudge-cta" id="btn-sync-nudge-go">${esc(ctaLabel)}</button>
      <button type="button" class="sync-nudge-mute" id="btn-sync-nudge-never" title="Disable sync reminders forever">Never</button>
      <button type="button" class="sync-nudge-close" id="btn-sync-nudge-close" aria-label="Dismiss for today" title="Dismiss for today">×</button>
    `;
    pill.querySelector('#btn-sync-nudge-go')?.addEventListener('click', (ev) => {
      try { window.StudyWebTelemetry?.track?.('feature_use', 'sync_nudge:click'); } catch {}
      if (useDirectSync) triggerSeamlessOneClickSync(ev.currentTarget);
      else {
        dismissSyncNudge(false);
        openBiSyncHub();
      }
    });
    pill.querySelector('#btn-sync-nudge-never')?.addEventListener('click', () => {
      try { window.StudyWebTelemetry?.track?.('feature_use', 'sync_nudge:never'); } catch {}
      dismissSyncNudge(true);
      toast('Sync reminders turned off.');
    });
    pill.querySelector('#btn-sync-nudge-close')?.addEventListener('click', () => {
      try { window.StudyWebTelemetry?.track?.('feature_use', 'sync_nudge:snooze'); } catch {}
      dismissSyncNudge(false);
    });
    try { window.StudyWebTelemetry?.track?.('feature_use', 'sync_nudge:shown'); } catch {}
  }

  function openBiSyncHub(opts = {}) {
    if (!isStaticWeb) {
      openCanvasSync?.('canvas');
      return;
    }
    let dlg = document.getElementById('bi-sync-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'bi-sync-dialog';
      dlg.className = 'member-dialog playbook-sheet';
      dlg.tabIndex = -1;
      dlg.setAttribute('aria-labelledby', 'bi-sync-title');
      dlg.addEventListener('click', (ev) => {
        if (ev.target === dlg) dlg.close();
      });
      document.body.appendChild(dlg);
    }
    if (dlg.open) return;

    let materialsState = { loaded: false, items: [], usedBytes: 0, maxBytes: 200 * 1024 * 1024 };
    let selectedMatCourse = '';
    let uploadStatusText = '';
    let lastMatchBanner = '';
    let syncCloudToo = true;
    let customSchoolMode = false;
    let extensionConnected = null;
    let connecting = false;
    let pairingCodeOpen = false;
    let currentLinkCode = null;
    const connectionListeners = new AbortController();

    const refreshExtensionConnection = async () => {
      const result = await requestSyncExtension({ action: 'connectionStatus' });
      const connected = typeof result?.connected === 'boolean' ? result.connected : null;
      if (dlg.open && !connectionListeners.signal.aborted && !connecting && connected !== extensionConnected) {
        extensionConnected = connected;
        renderBiDialog();
      }
    };

    const getCourseChoices = () => {
      const seen = new Set();
      const out = [];
      for (const c of boot.catalog || []) {
        const code = String(c.code || '').trim();
        if (!code || seen.has(code)) continue;
        seen.add(code);
        out.push({ code, title: c.title || code, courseId: c.courseId });
      }
      const snap = loadWebState().canvasSnapshot;
      for (const c of snap?.courses || []) {
        if (isProgramShellCourseSafe(c)) continue;
        const code = String(c.code || '').trim() || String(c.name || '').slice(0, 18);
        if (!code || seen.has(code)) continue;
        seen.add(code);
        out.push({ code, title: c.name || code, courseId: '' });
      }
      return out;
    };

    const loadPersonalMaterials = async (linkCode) => {
      if (!window.StudyCommunity?.isSignedIn?.() || !window.StudyCommunity?.listMaterials) return;
      try {
        const res = await window.StudyCommunity.listMaterials();
        materialsState = {
          loaded: true,
          items: Array.isArray(res?.items) ? res.items : [],
          usedBytes: Number(res?.usedBytes || 0),
          maxBytes: Number(res?.maxBytes || 200 * 1024 * 1024),
        };
        if (dlg.open) renderBiDialog(linkCode);
      } catch {}
    };

    const renderBiDialog = (linkCode = currentLinkCode) => {
      currentLinkCode = linkCode;
      const signedIn = Boolean(window.StudyCommunity?.isSignedIn?.());
      const nickname = window.StudyCommunity?.getCurrentProfile?.()?.nickname;
      const browserProfile = detectBrowserSyncProfile();
      const previousExtension = extensionConnected === null && Boolean(document.documentElement.dataset.studyOsSyncExt);
      const nonChromiumNoExt = extensionConnected === null && !previousExtension && !browserProfile.supportsChromeExt;
      const ws = loadWebState();
      const snap = ws.canvasSnapshot;
      const savedIcsUrl = String(ws.customSchedule?.prefs?.timeeditUrl || '');
      const syncedCourses = snap?.courses?.length || 0;
      const syncedDeadlines = (snap?.courses || []).reduce((n, c) => n + (c.assignments?.length || 0), 0);
      const hasTe = Boolean(ws.customSchedule?.enabled && ws.customSchedule?.blocks?.length);
      const formattedCode = linkCode?.code
        ? String(linkCode.code).replace(/^([A-Z0-9]{3})([A-Z0-9]{3})$/, '$1-$2')
        : '';
      const courseChoices = getCourseChoices();
      const usedLabel = `${(materialsState.usedBytes / (1024 * 1024)).toFixed(1)} / ${Math.round(materialsState.maxBytes / (1024 * 1024))} MB`;

      const schoolInfo = getSyncedSchoolInfo();
      const schoolCfg = getUserSchoolConfig();
      const catalog = window.StudyCommunity?.SCHOOL_CATALOG || [];
      const matchedPreset = catalog.find((s) => s.name.toLowerCase() === (schoolCfg.name || '').toLowerCase());
      const schoolSelectVal = customSchoolMode ? '__custom__' : matchedPreset ? matchedPreset.name : (schoolCfg.name || schoolCfg.canvasOrigin) ? '__custom__' : '';
      const activeCanvasUrl = schoolInfo.origin || schoolCfg.canvasOrigin || '';
      const activeSchoolName = schoolCfg.short || schoolCfg.name || schoolInfo.shortSchool || '';

      const syncHi = getCanvasSyncHighlights(snap);
      if (snap?.lastSyncDiff?.syncedAt) markCanvasDiffSeen(snap.lastSyncDiff.syncedAt);
      const syncFeedItems = syncHi.newItems.length ? syncHi.newItems : syncHi.recentItems;
      const syncFeedHeading = syncHi.newItems.length
        ? `What's new since last sync (${syncHi.newItems.length})`
        : 'Latest published on Canvas';
      const syncKindBadge = (k, isUpd) => {
        if (isUpd) return 'Updated';
        if (k === 'announcement') return 'Announcement';
        if (k === 'file') return 'File';
        if (k === 'assignment') return 'Assignment';
        return 'Module';
      };
      const matchedCacheBanner = summarizeMatchedCommunityAssets(lastSyncedMatchedAssets, syncedCourses);
      const syncUpdatesCardHtml = syncedCourses > 0 ? `
          <article class="playbook-card sync-updates-card">
            <div class="row-between" style="margin:0 0 8px;gap:8px;flex-wrap:wrap">
              <h3 style="margin:0;font-size:15px">${esc(syncFeedHeading)}</h3>
              <span class="badge ${syncHi.newItems.length ? 'live' : ''}">${syncHi.lastSyncedAt ? `Synced ${esc(formatCanvasTimeShort(syncHi.lastSyncedAt))}` : 'Synced'}</span>
            </div>
            ${matchedCacheBanner.text ? `<p style="margin:0 0 10px;padding:8px 10px;border-radius:10px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.28);font-size:12.5px;font-weight:600;color:var(--accent)">${uiIco('check', { size: 12 })} ${esc(matchedCacheBanner.text)}</p>` : ''}
            ${syncFeedItems.length ? `
              <ul class="sync-feed-list">
                ${syncFeedItems.slice(0, 8).map((it) => {
                  const ts = it.updatedAt || it.publishedAt;
                  const timeTxt = ts ? `${it.isUpdate ? 'Updated' : 'Published'} ${formatCanvasTimeShort(ts)}` : '';
                  const lockTxt = it.locked && it.unlockAt ? formatCanvasTimeShort(it.unlockAt, { future: true }) : '';
                  return `<li class="sync-feed-row">
                    <div class="sync-feed-main">
                      <span class="sync-kind-tag sync-kind-${esc(it.kind || 'module')}">${esc(syncKindBadge(it.kind, it.isUpdate))}</span>
                      ${it.courseCode ? `<strong class="sync-feed-course">${esc(it.courseCode)}</strong>` : ''}
                      <span class="sync-feed-title">${esc(it.title)}</span>
                    </div>
                    <div class="sync-feed-meta">
                      ${lockTxt ? `<span class="sync-lock-time">${uiIco('lock', { size: 12 })} ${esc(lockTxt)}</span>` : ''}
                      ${timeTxt ? `<span class="muted">${esc(timeTxt)}</span>` : ''}
                      ${it.url && /^https:\/\//.test(it.url) ? `<a href="${esc(it.url)}" target="_blank" rel="noopener" class="sync-feed-link">Open ↗</a>` : ''}
                    </div>
                  </li>`;
                }).join('')}
              </ul>
            ` : `<p class="muted" style="margin:0;font-size:13px">No new items since your last sync — resync after lectures or announcements to see newly published files and assignments with exact publish dates.</p>`}
            ${syncHi.lockedItems.length ? `
              <details class="sync-locked-radar">
                <summary>${uiIco('lock', { size: 13 })} Upcoming &amp; Locked on Canvas (${syncHi.lockedItems.length})</summary>
                <p class="muted" style="margin:6px 0 8px;font-size:12px">Official student-visible scheduled modules, assignments &amp; files queued by your professors on Canvas.</p>
                <ul class="sync-feed-list">
                  ${syncHi.lockedItems.map((l) => {
                    const unlockTxt = l.unlockAt ? formatCanvasTimeShort(l.unlockAt, { future: true }) : (l.lockReason || 'Locked on Canvas');
                    return `<li class="sync-feed-row is-locked-row">
                      <div class="sync-feed-main">
                        <span class="sync-kind-tag sync-kind-locked">${uiIco('lock', { size: 11 })} ${esc(l.kind)}</span>
                        ${l.courseCode ? `<strong class="sync-feed-course">${esc(l.courseCode)}</strong>` : ''}
                        <span class="sync-feed-title">${esc(l.title)}${l.itemsCount ? ` <small class="muted">(${l.itemsCount} items)</small>` : ''}</span>
                      </div>
                      <div class="sync-feed-meta">
                        <span class="sync-lock-time">${esc(unlockTxt)}</span>
                        ${l.url && /^https:\/\//.test(l.url) ? `<a href="${esc(l.url)}" target="_blank" rel="noopener" class="sync-feed-link">Canvas ↗</a>` : ''}
                      </div>
                    </li>`;
                  }).join('')}
                </ul>
              </details>
            ` : ''}
          </article>
      ` : '';

      dlg.innerHTML = `
        <div class="playbook-head">
          <div>
            <span class="eyebrow">${opts.firstLogin ? 'Welcome to Study-OS · Quick 30s Setup' : 'Multi-School 1-Click &amp; Auto Browser Sync'}</span>
            <h2 id="bi-sync-title" style="margin:2px 0 4px">${opts.firstLogin ? 'Connect Canvas, Timetable &amp; Ed' : 'Sync Canvas · TimeEdit / TP · Ed'}</h2>
            <p class="muted" style="margin:0;font-size:13px">Works for any Instructure Canvas university worldwide — uses your already signed-in browser tabs, zero passwords copied.</p>
          </div>
          <button type="button" class="ios-done-btn" id="bi-sync-done">Done</button>
        </div>
        <div class="playbook-body">
          <article class="playbook-card${nonChromiumNoExt ? ' safari-sync-card' : ''}">
            <div class="row-between" style="margin:0 0 6px;gap:8px;flex-wrap:wrap">
              <h3 style="margin:0;font-size:15px">${nonChromiumNoExt
                ? (browserProfile.isIos ? 'Safari on iPhone &amp; iPad Sync' : browserProfile.isMacSafari ? 'Safari on macOS Sync' : browserProfile.isFirefox ? 'Firefox &amp; Direct Sync' : 'Direct Browser Sync')
                : 'Study-OS Sync'}</h3>
              ${nonChromiumNoExt ? `<span class="badge">${browserProfile.isSafari ? 'Safari Ready' : 'No Extension Needed'}</span>` : ''}
            </div>
            ${nonChromiumNoExt ? `
              <p class="muted" role="status" style="margin:0 0 10px;font-size:13px;line-height:1.48">
                ${browserProfile.isSafari
                  ? 'Safari does not run Chrome extensions directly. Sync your TimeEdit/TP timetable and PDFs right here — or sync Canvas once in Chrome, Arc, Brave, or Edge and every course, deadline, and cloud PDF appears automatically in Safari.'
                  : 'Sync your TimeEdit/TP timetable and PDFs directly in this browser — or sync Canvas once from a Chromium desktop browser and your Study-OS account keeps everything in sync here automatically.'}
              </p>
              <div class="safari-ics-box">
                <label class="field-label" style="margin:0">
                  <span>Direct TimeEdit / TP timetable sync (zero extension)</span>
                  <div class="safari-ics-row">
                    <input type="url" id="bi-safari-ics-url" value="${esc(savedIcsUrl)}" placeholder="Paste TimeEdit or TP iCal (.ics) link…" autocomplete="off" autocapitalize="off" spellcheck="false">
                    <button type="button" class="primary-btn" id="bi-safari-ics-sync">Sync link</button>
                    <button type="button" class="ghost-btn" id="bi-safari-ics-file-btn">Upload .ics</button>
                    <input type="file" id="bi-safari-ics-file" accept=".ics,text/calendar" hidden>
                  </div>
                </label>
              </div>
              <div class="row-actions" style="margin-top:10px;flex-wrap:wrap">
                ${!signedIn ? '<button type="button" class="primary-btn" id="bi-signin-btn">Sign in to sync across devices</button>' : ''}
                ${browserProfile.isSafari && !isStandalonePwa() ? `<button type="button" class="ghost-btn" id="bi-safari-install-app">${browserProfile.isIos ? 'Add to Home Screen' : 'Add to Dock'}</button>` : ''}
                <a class="ghost-btn" href="https://chromewebstore.google.com/detail/study-os-sync/${STUDY_OS_SYNC_EXT_ID}" target="_blank" rel="noopener">Chrome extension ↗</a>
              </div>
            ` : `
              <p class="muted" role="status" style="margin:0 0 10px;font-size:13px;line-height:1.45">${extensionConnected
                ? 'Extension connected in this browser.'
                : !signedIn ? 'Sign in to link the extension to your Study-OS account.'
                : extensionConnected === false ? (nickname ? `Connect the extension to <strong>${esc(nickname)}</strong>.` : 'Connect the extension to your signed-in account.')
                : previousExtension ? 'Use a pairing code to connect this version of the extension.'
                : 'Add the extension to sync your school tabs.'}</p>
              <div class="row-actions">
                ${extensionConnected === null && !previousExtension ? `<a class="primary-btn" href="https://chromewebstore.google.com/detail/study-os-sync/${STUDY_OS_SYNC_EXT_ID}" target="_blank" rel="noopener">Add Chrome extension</a>` : ''}
                ${!signedIn && !extensionConnected ? `<button type="button" class="${extensionConnected === null && !previousExtension ? 'ghost-btn' : 'primary-btn'}" id="bi-signin-btn">Sign in to Study-OS</button>` : ''}
                ${signedIn && extensionConnected === false ? `<button type="button" class="primary-btn" id="bi-connect-extension" ${connecting ? 'disabled' : ''}>${connecting ? 'Connecting…' : 'Connect &amp; sync now'}</button>` : ''}
                ${signedIn && extensionConnected === true ? `<button type="button" class="primary-btn" id="bi-sync-now-ext">Sync open tabs now</button>` : ''}
              </div>
            `}
            ${signedIn && !extensionConnected ? `
              <details id="bi-manual-pair" ${pairingCodeOpen || formattedCode ? 'open' : ''} style="margin-top:10px">
                <summary>Use a pairing code</summary>
                <p class="muted" style="margin:8px 0;font-size:13px">For older versions, generate a code and paste it into the extension popup within 5 minutes.</p>
                ${formattedCode ? `
                  <div class="row-between" style="padding:10px 14px;border-radius:14px;background:var(--panel);border:1px solid var(--accent);margin-bottom:8px;gap:10px">
                    <strong style="font-size:20px;letter-spacing:0.12em;font-family:ui-monospace,SFMono-Regular,Menlo,monospace">${esc(formattedCode)}</strong>
                    <button type="button" class="ghost-btn" id="bi-copy-code">Copy code</button>
                  </div>
                ` : ''}
                <button type="button" class="ghost-btn" id="bi-gen-code">${formattedCode ? 'New 6-char code' : 'Generate 6-char pairing code'}</button>
              </details>
            ` : ''}
          </article>

          <article class="playbook-card">
            <div class="row-between" style="margin:0 0 6px;gap:8px;flex-wrap:wrap">
              <h3 style="margin:0;font-size:15px">Open your school's Canvas tab &amp; click Sync</h3>
              <span class="badge ${syncedCourses || hasTe ? 'live' : ''}">${syncedCourses ? `${schoolInfo.shortSchool ? `${esc(schoolInfo.shortSchool)} · ` : ''}${syncedCourses} courses · ${syncedDeadlines} deadlines` : hasTe ? 'Timetable active' : 'Ready'}</span>
            </div>
            <div class="sync-school-bar">
              <label class="field-label" style="margin:0;flex:1;min-width:190px">University
                <select id="bi-sync-school-select" class="clean-select">
                  <option value="" ${!schoolSelectVal ? 'selected' : ''}>Select university…</option>
                  ${catalog.map((s) => `<option value="${esc(s.name)}" ${schoolSelectVal === s.name ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
                  <option value="__custom__" ${schoolSelectVal === '__custom__' ? 'selected' : ''}>Other…</option>
                  <option value="__private__" ${schoolSelectVal === '__private__' ? 'selected' : ''}>Prefer not to say</option>
                </select>
              </label>
            </div>
            ${schoolSelectVal === '__custom__' ? `
              <div class="sync-school-custom-row" style="margin-top:8px">
                <input type="text" id="bi-sync-custom-name" maxlength="48" value="${esc(matchedPreset ? '' : (schoolCfg.name || ''))}" placeholder="University name (e.g. CBS, Stockholm Uni)">
                <input type="text" id="bi-sync-custom-url" maxlength="120" value="${esc(matchedPreset ? '' : (schoolCfg.canvasOrigin || ''))}" placeholder="https://yourschool.instructure.com" autocomplete="off" spellcheck="false">
                <button type="button" class="ghost-btn" id="bi-sync-custom-save" style="padding:6px 12px;font-size:12.5px">Save</button>
              </div>
            ` : ''}
            <p class="muted" style="margin:8px 0 10px;font-size:13px;line-height:1.45">
              Keep your school's Canvas tab open (plus TimeEdit/TP or Ed if you use them) and click the <b>Study-OS Sync</b> icon once. Any <code>*.instructure.com</code> school is auto-detected immediately.
            </p>
            <div class="row-actions" style="flex-wrap:wrap">
              ${activeCanvasUrl
                ? `<a class="primary-btn" style="padding:7px 13px;font-size:13px" href="${esc(activeCanvasUrl)}/" target="_blank" rel="noopener">Open ${esc(activeSchoolName || 'My')} Canvas ↗</a>`
                : ''}
              ${(activeCanvasUrl === 'https://canvas.bi.no' || activeCanvasUrl === 'https://bi.instructure.com' || /\bbi\b/i.test(activeSchoolName || schoolCfg.name || ''))
                ? `<a class="ghost-btn" href="https://portal.bi.no/" target="_blank" rel="noopener">BI Portal ↗</a>
                   <a class="ghost-btn" href="https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/" target="_blank" rel="noopener">BI Past Exams ↗</a>`
                : ''}
              ${schoolCfg.name && schoolCfg.timetableUrl
                ? `<a class="ghost-btn" href="${esc(schoolCfg.timetableUrl)}" target="_blank" rel="noopener">${esc(schoolCfg.timetableLabel)} ↗</a>`
                : `<a class="ghost-btn" href="https://cloud.timeedit.net/" target="_blank" rel="noopener">TimeEdit ↗</a>
                   <a class="ghost-btn" href="https://tp.educloud.no/" target="_blank" rel="noopener">TP Timetable ↗</a>`}
              <a class="ghost-btn" href="https://eu.edstem.org/" target="_blank" rel="noopener">Ed ↗</a>
              ${signedIn ? '<button type="button" class="ghost-btn" id="bi-refresh-sync">Refresh synced data</button>' : ''}
            </div>
          </article>

          ${syncUpdatesCardHtml}

          ${biSyncWalkthroughHtml({ quickConnect: extensionConnected !== null })}

          <article class="playbook-card" id="bi-materials-card">
            <div class="row-between" style="margin:0 0 6px;gap:8px;flex-wrap:wrap">
              <h3 style="margin:0;font-size:15px">Drop textbooks &amp; course PDFs to unlock Study-OS pages</h3>
              <span class="badge good">${window.StudyLocalSources?.list?.().length ? `${window.StudyLocalSources.list().length} local PDF${window.StudyLocalSources.list().length === 1 ? '' : 's'}` : 'Up to 260 MB/file local'}${signedIn ? ` · Cloud ${esc(usedLabel)}` : ''}</span>
            </div>
            <p class="muted" style="margin:0 0 10px;font-size:13px;line-height:1.45">
              Drop multiple Canvas PDFs, slides, past exams, or full textbooks (like <b>Atrill &amp; McLaney 12th ed.</b>) at once — even <b>over 40 MB</b>. Study-OS automatically matches your files privately in this browser to unlock inline page-by-page jumps inside exercises.
            </p>
            <div style="margin-bottom:8px">
              <select id="bi-mat-course" aria-label="Course tag for uploaded files" style="width:100%;font-size:13px;padding:7px 10px">
                <option value="">Auto-detect course (recommended)</option>
                ${courseChoices.map((c) => `<option value="${esc(c.code)}" data-title="${esc(c.title)}" data-course-id="${esc(c.courseId || '')}" ${selectedMatCourse === c.code ? 'selected' : ''}>${esc(c.code)} · ${esc(c.title)}</option>`).join('')}
              </select>
            </div>
            <label class="bi-dropzone" id="bi-mat-dropzone" tabindex="0">
              <input type="file" id="bi-mat-file-input" multiple accept=".pdf,.md,.txt,.csv,.png,.jpg,.jpeg,.webp,.docx,.pptx" hidden>
              <strong>Drop multiple PDFs, textbooks, or slides here — or click to choose</strong>
              <small class="muted">No 40 MB cap locally (up to 260 MB/PDF in browser) · unlocks Study-OS exercise pages instantly${signedIn ? ' · files ≤ 50 MB can also sync across devices (200 MB cloud locker)' : ''}</small>
            </label>
            ${signedIn ? `<label class="check-row" style="margin-top:8px;font-size:12.5px">
              <input type="checkbox" id="bi-mat-sync-cloud" ${syncCloudToo ? 'checked' : ''}>
              <span>Also sync files ≤ 50 MB to my Study-OS cloud locker (200 MB total, phone + laptop)</span>
            </label>` : ''}
            ${lastMatchBanner ? `<p style="margin:8px 0 0;padding:8px 10px;border-radius:10px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.28);font-size:12.5px;font-weight:600;color:var(--accent)">${esc(lastMatchBanner)}</p>` : ''}
            ${uploadStatusText ? `<p class="muted" id="bi-mat-upload-status" style="margin:8px 0 0;font-size:12.5px;color:var(--accent);font-weight:600">${esc(uploadStatusText)}</p>` : ''}
            ${(() => {
              const localItems = window.StudyLocalSources?.list?.() || [];
              if (!localItems.length) return '';
              return `<div class="bi-materials-list" style="margin-top:10px">
                <small class="muted" style="font-weight:700;display:block;margin-bottom:4px">LOCAL IN THIS BROWSER (UNLOCKED IN EXERCISES · ${localItems.length})</small>
                ${localItems.slice(0, 12).map((f) => `
                  <div class="bi-material-row">
                    <div class="bi-material-meta">
                      <span class="badge ${f.kind === 'book' ? 'gold' : 'good'}">${f.kind === 'book' ? 'Book' : 'Local PDF'}</span>
                      <span class="bi-material-title" title="${esc(f.filename)}">${esc(f.filename)}</span>
                      <small class="muted">${esc(window.StudyLocalSources.formatBytes(f.size))}</small>
                    </div>
                    <div class="row-actions" style="gap:4px;flex-shrink:0">
                      <button type="button" class="ghost-btn bi-mat-mini-btn" data-bi-open-local="${esc(f.key)}" data-bi-local-title="${esc(f.title || f.filename)}">Read</button>
                      ${window.StudyPdfCraft?.isAvailable?.() ? `<button type="button" class="ghost-btn bi-mat-mini-btn" data-bi-edit-local="${esc(f.key)}" data-bi-local-title="${esc(f.title || f.filename)}">Edit</button>` : ''}
                      <button type="button" class="ghost-btn bi-mat-mini-btn" data-bi-del-local="${esc(f.key)}">Remove</button>
                    </div>
                  </div>
                `).join('')}
              </div>`;
            })()}
            ${signedIn ? `
              <div class="bi-materials-list" id="bi-materials-list">
                ${!materialsState.loaded
                  ? '<small class="muted">Loading your cloud-synced files…</small>'
                  : materialsState.items.length
                    ? `<small class="muted" style="font-weight:700;display:block;margin:8px 0 4px">CLOUD-SYNCED ACROSS DEVICES (${materialsState.items.length})</small>` + materialsState.items.map((m) => `
                        <div class="bi-material-row">
                          <div class="bi-material-meta">
                            ${m.courseCode ? `<span class="badge">${esc(m.courseCode)}</span>` : ''}
                            <span class="bi-material-title" title="${esc(m.title)}">${esc(m.title)}</span>
                            <small class="muted">${esc(formatFileSize(m.sizeBytes))}</small>
                          </div>
                          <div class="row-actions" style="gap:4px;flex-shrink:0">
                            <button type="button" class="ghost-btn bi-mat-mini-btn" data-bi-open-mat="${esc(m.id)}" data-bi-mat-title="${esc(m.title)}">Open ↗</button>
                            <button type="button" class="ghost-btn bi-mat-mini-btn" data-bi-del-mat="${esc(m.id)}">Remove</button>
                          </div>
                        </div>
                      `).join('')
                    : ''}
              </div>
            ` : ''}
          </article>
        </div>
      `;

      dlg.querySelector('#bi-sync-done')?.addEventListener('click', () => dlg.close());
      const biSchoolSel = dlg.querySelector('#bi-sync-school-select');
      window.StudyCommunity?.bindTypeaheadSelect?.(biSchoolSel);
      biSchoolSel?.addEventListener('change', async (ev) => {
        const val = ev.currentTarget.value;
        if (val === '__custom__') {
          customSchoolMode = true;
          renderBiDialog(linkCode);
          dlg.querySelector('#bi-sync-custom-name')?.focus();
          return;
        }
        customSchoolMode = false;
        if (val === '__private__') {
          await window.StudyCommunity?.updateProfileSchool?.('Prefer not to say', '');
          toast('School hidden.');
          renderBiDialog(linkCode);
          return;
        }
        const preset = (window.StudyCommunity?.SCHOOL_CATALOG || []).find((s) => s.name === val);
        if (preset) {
          await window.StudyCommunity?.updateProfileSchool?.(preset.name, preset.canvasOrigin);
          toast(`School set to ${preset.name}.`);
        } else {
          await window.StudyCommunity?.updateProfileSchool?.('', '');
        }
        renderBiDialog(linkCode);
      });
      dlg.querySelector('#bi-sync-custom-save')?.addEventListener('click', async () => {
        const name = String(dlg.querySelector('#bi-sync-custom-name')?.value || '').trim();
        const url = String(dlg.querySelector('#bi-sync-custom-url')?.value || '').trim();
        customSchoolMode = Boolean(name || url);
        await window.StudyCommunity?.updateProfileSchool?.(name, url);
        toast(name || url ? `Saved school: ${name || url}.` : 'Cleared custom school.');
        renderBiDialog(linkCode);
      });
      const demoCard = dlg.querySelector('#bi-demo-card');
      const demoToggle = dlg.querySelector('#bi-demo-toggle');
      demoToggle?.addEventListener('click', () => {
        if (!demoCard) return;
        const paused = demoCard.classList.toggle('is-paused');
        demoToggle.textContent = paused ? 'Play' : 'Pause';
      });
      const triggerSignin = async () => {
        dlg.close();
        const ok = await window.StudyCommunity?.requireProfile?.({ allowDemo: true, forcePrompt: true });
        if (ok) openBiSyncHub(opts);
      };
      dlg.querySelector('#bi-signin-btn')?.addEventListener('click', triggerSignin);
      dlg.querySelector('#bi-mat-signin-btn')?.addEventListener('click', triggerSignin);
      dlg.querySelector('#bi-safari-install-app')?.addEventListener('click', () => {
        installDesktopPwa();
      });

      const applySafariIcsCalendar = async (icsText, sourceUrl = '') => {
        const fixed = await window.StudySchedule.readCalendar(icsText);
        if (!fixed.length) throw new Error('No upcoming classes or events found in that .ics calendar.');
        const wsCur = loadWebState();
        const basePrefs = {
          weeklyWorkHours: 0,
          autoAdjustStudy: true,
          targetStudyHours: 28,
          dayStartHour: 8,
          dayEndHour: 19,
          wakeTime: '07:30',
          bedTime: '23:30',
          blockMinutes: 50,
          breakMinutes: 10,
          restDays: [6],
          courseWeights: {},
          customNotes: '',
          ...(wsCur.customSchedule?.prefs || {}),
          timeeditUrl: sourceUrl || wsCur.customSchedule?.prefs?.timeeditUrl || '',
        };
        const eligibleCatalog = (boot.catalog || []).filter((c) => {
          const lc = getExamLifecycle(c.examInfo);
          const savedW = basePrefs.courseWeights?.[c.courseId];
          if (savedW !== undefined) return Number(savedW) > 0;
          return lc.status !== 'completed';
        });
        const planCatalog = eligibleCatalog.length ? eligibleCatalog : getSyncedCanvasPlannerCourses();
        const plan = window.StudySchedule.plan(fixed, basePrefs, planCatalog, boot.analytics?.courseProgress || {}, computeClientStudyEstimate);
        wsCur.customSchedule = {
          ...wsCur.customSchedule,
          enabled: true,
          source: sourceUrl ? 'timeedit_auto_scheduler' : 'calendar_plan_import',
          prefs: basePrefs,
          blocks: plan.blocks,
          estimate: plan.estimate,
          aiSummary: '',
          updatedAt: new Date().toISOString(),
        };
        saveWebState(wsCur);
        markBiSyncedNow();
        recomputeWebAnalytics();
        syncCloudProgress().catch(() => {});
        toast(`Synced ${fixed.length} timetable events & planned ${plan.studyCount} study blocks.`);
        if (dlg.open) renderBiDialog(linkCode);
        if (currentView === 'schedule') renderScheduleStudio();
        else if (currentView === 'home') renderHome();
      };

      dlg.querySelector('#bi-safari-ics-sync')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        const urlInput = dlg.querySelector('#bi-safari-ics-url');
        const url = String(urlInput?.value || '').trim();
        if (!url) {
          toast('Paste a TimeEdit (cloud.timeedit.net) or TP (tp.educloud.no) .ics link first.');
          urlInput?.focus();
          return;
        }
        if (!window.StudyCommunity?.isSignedIn?.()) {
          toast('Sign in to fetch live .ics links, or click Upload .ics to import a downloaded file offline.');
          return;
        }
        btn.disabled = true;
        btn.textContent = 'Syncing…';
        try {
          const icsText = await window.StudyCommunity.fetchTimeEdit(url);
          await applySafariIcsCalendar(icsText, url);
        } catch (err) {
          toast(err?.message || 'Could not read that timetable link. Try downloading the .ics file and clicking Upload .ics.');
        } finally {
          if (btn.isConnected) {
            btn.disabled = false;
            btn.textContent = 'Sync link';
          }
        }
      });

      const safariIcsInput = dlg.querySelector('#bi-safari-ics-file');
      dlg.querySelector('#bi-safari-ics-file-btn')?.addEventListener('click', () => safariIcsInput?.click());
      safariIcsInput?.addEventListener('change', async () => {
        const file = safariIcsInput.files?.[0];
        if (!file) return;
        try {
          if (file.size > 2_000_000) throw new Error('Choose an .ics file under 2 MB.');
          const text = await file.text();
          await applySafariIcsCalendar(text, '');
        } catch (err) {
          toast(err?.message || 'Could not import that .ics file.');
        } finally {
          safariIcsInput.value = '';
        }
      });

      dlg.querySelector('#bi-connect-extension')?.addEventListener('click', async (ev) => {
        if (!ev.isTrusted || connecting || !window.StudyCommunity.isSignedIn()) return;
        const profileId = window.StudyCommunity.getCurrentProfile()?.id;
        connecting = true;
        ev.currentTarget.disabled = true;
        ev.currentTarget.textContent = 'Connecting…';
        try {
          const { code } = await window.StudyCommunity.createLinkCode();
          if (!dlg.open || connectionListeners.signal.aborted) return;
          if (!window.StudyCommunity.isSignedIn() || window.StudyCommunity.getCurrentProfile()?.id !== profileId) {
            throw new Error('Your Study-OS account changed. Try connecting again.');
          }
          const result = await requestSyncExtension({ action: 'connectStudyOs', code, syncAfter: true });
          if (!result?.connected) throw new Error(result?.error || 'Could not reach the extension. Try again or use a pairing code.');
          extensionConnected = true;
          currentLinkCode = null;
          const didSync = Boolean(result?.syncResult?.ok || result?.syncResult?.state === 'synced');
          const connectMatched = result?.matchedCommunityAssets || result?.syncResult?.matchedCommunityAssets || null;
          if (connectMatched && typeof connectMatched === 'object') {
            lastSyncedMatchedAssets = { ...lastSyncedMatchedAssets, ...connectMatched };
          }
          if (didSync) {
            markBiSyncedNow();
            await Promise.all([
              syncCloudProgress({ interactive: false }).catch(() => {}),
              fetchCommunityDirectoryData(true).catch(() => {}),
            ]);
          }
          if (dlg.open && !connectionListeners.signal.aborted) {
            const afterCourses = Array.isArray(loadWebState().canvasSnapshot?.courses) ? loadWebState().canvasSnapshot.courses.length : 0;
            const mSum = summarizeMatchedCommunityAssets(connectMatched || lastSyncedMatchedAssets, afterCourses);
            toast(didSync ? (mSum.text || 'Connected & synced your open tabs!') : 'Study-OS Sync connected — open Canvas and click Sync now.');
          }
        } catch (err) {
          if (dlg.open && !connectionListeners.signal.aborted) toast(err?.message || 'Could not connect the extension.');
        } finally {
          connecting = false;
          if (dlg.open && !connectionListeners.signal.aborted) renderBiDialog();
        }
      });
      dlg.querySelector('#bi-sync-now-ext')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        const ok = await triggerSeamlessOneClickSync(btn);
        if (ok && dlg.open) renderBiDialog();
      });
      dlg.querySelector('#bi-manual-pair')?.addEventListener('toggle', (ev) => {
        if (ev.currentTarget.isConnected) pairingCodeOpen = ev.currentTarget.open;
      });
      dlg.querySelector('#bi-gen-code')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        btn.disabled = true;
        btn.textContent = 'Generating…';
        try {
          const res = await window.StudyCommunity.createLinkCode();
          renderBiDialog(res);
          toast('6-character pairing code ready (valid 5 min).');
        } catch (err) {
          toast(err?.message || 'Could not generate pairing code.');
          btn.disabled = false;
          btn.textContent = 'Generate 6-char pairing code';
        }
      });
      dlg.querySelector('#bi-copy-code')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(formattedCode);
          toast('Copied pairing code.');
        } catch {
          toast('Select and copy the code above.');
        }
      });
      dlg.querySelector('#bi-refresh-sync')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        btn.disabled = true;
        btn.textContent = 'Refreshing…';
        try {
          await renderCourseDirectory();
          await syncCloudProgress({ interactive: true });
          const afterWs = loadWebState();
          if (afterWs.canvasSnapshot?.courses?.length || (afterWs.customSchedule?.enabled && afterWs.customSchedule?.blocks?.length)) {
            markBiSyncedNow();
          }
          await loadPersonalMaterials(linkCode);
          renderBiDialog(linkCode);
          if (currentView === 'home') renderHome();
          else if (currentView === 'schedule') renderScheduleStudio();
        } finally {
          btn.disabled = false;
        }
      });

      const courseSel = dlg.querySelector('#bi-mat-course');
      courseSel?.addEventListener('change', () => {
        selectedMatCourse = courseSel.value;
      });
      const cloudCb = dlg.querySelector('#bi-mat-sync-cloud');
      cloudCb?.addEventListener('change', () => {
        syncCloudToo = cloudCb.checked;
      });

      const handleUploadFiles = async (fileList) => {
        const files = Array.from(fileList || []).filter(Boolean);
        if (!files.length) return;
        const opt = courseSel?.selectedOptions?.[0];
        const courseCode = courseSel?.value || '';
        const courseTitle = opt?.dataset?.title || '';
        const preferredCourseId = opt?.dataset?.courseId || '';

        // 1. Instantly save & auto-match PDFs locally in IndexedDB (no 40 MB limit — up to 260 MB per PDF!)
        const pdfFiles = files.filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''));
        let matchedCount = 0;
        let unlockedExercises = 0;
        if (pdfFiles.length && window.StudyLocalSources?.saveBatchAcrossCourses) {
          uploadStatusText = `Matching ${pdfFiles.length} PDF${pdfFiles.length === 1 ? '' : 's'} against Study-OS courses…`;
          renderBiDialog(linkCode);
          const banksByCourse = {};
          await Promise.all((boot.catalog || []).map(async (c) => {
            try { banksByCourse[c.courseId] = await ensureCourseBank(c.courseId); } catch {}
          }));
          const localRes = await window.StudyLocalSources.saveBatchAcrossCourses(pdfFiles, banksByCourse, preferredCourseId);
          for (const rec of localRes.saved) {
            if (rec.matched) {
              matchedCount += 1;
              unlockedExercises += Number(rec.matchedExercises || 0);
            }
          }
          if (localRes.saved.length) {
            lastMatchBanner = matchedCount
              ? `Matched ${matchedCount} PDF${matchedCount === 1 ? '' : 's'} → unlocked Study-OS inline page jumps across ${unlockedExercises} exercises!`
              : `Saved ${localRes.saved.length} PDF${localRes.saved.length === 1 ? '' : 's'} privately in this browser for instant local reading.`;
          }
          if (localRes.errors.length) toast(localRes.errors[0]);
        }

        // 2. Optionally cloud-sync files ≤ 50 MB across devices (200 MB profile locker)
        const signedInNow = Boolean(window.StudyCommunity?.isSignedIn?.());
        const CLOUD_MAX_FILE = 50 * 1024 * 1024;
        if (signedInNow && syncCloudToo) {
          for (let i = 0; i < files.length; i++) {
            const file = files[i];
            if (file.size > CLOUD_MAX_FILE) {
              toast(`"${file.name}" (${formatFileSize(file.size)}) saved locally in browser — skipped cloud sync (>50 MB).`);
              continue;
            }
            uploadStatusText = `Cloud-syncing ${i + 1}/${files.length}: ${file.name}…`;
            renderBiDialog(linkCode);
            try {
              await window.StudyCommunity.uploadMaterial(file, {
                courseCode,
                courseTitle,
                onProgress: (done, total) => {
                  const st = dlg.querySelector('#bi-mat-upload-status');
                  if (st) st.textContent = `Cloud-syncing ${file.name} (${done}/${total})…`;
                },
              });
            } catch (err) {
              toast(err?.message || `Saved locally; cloud sync skipped for ${file.name}.`);
            }
          }
        }
        uploadStatusText = '';
        await loadPersonalMaterials(linkCode);
        renderBiDialog(linkCode);
        if (currentView === 'references') renderReferencesHub();
        if (currentView === 'course') await renderCourseExplorer(selectedCourseId);
      };

      dlg.querySelectorAll('[data-bi-open-local]').forEach((btn) => {
        btn.addEventListener('click', () => {
          openLocalPdf(btn.dataset.biLocalTitle || 'Local PDF', '', btn.dataset.biOpenLocal);
        });
      });
      dlg.querySelectorAll('[data-bi-edit-local]').forEach((btn) => {
        btn.addEventListener('click', () => {
          window.StudyPdfCraft?.openSource?.({
            localSourceKey: btn.dataset.biEditLocal,
            title: btn.dataset.biLocalTitle || 'Local PDF',
          }, {
            onSaved: () => renderBiDialog(linkCode),
          });
        });
      });
      dlg.querySelectorAll('[data-bi-del-local]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await window.StudyLocalSources?.remove?.(btn.dataset.biDelLocal);
          toast('Removed local PDF from this browser.');
          renderBiDialog(linkCode);
          if (currentView === 'course') await renderCourseExplorer(selectedCourseId);
        });
      });

      const fileInput = dlg.querySelector('#bi-mat-file-input');
      fileInput?.addEventListener('change', () => {
        handleUploadFiles(fileInput.files);
      });
      const dropzone = dlg.querySelector('#bi-mat-dropzone');
      if (dropzone) {
        dropzone.addEventListener('dragover', (ev) => {
          ev.preventDefault();
          dropzone.classList.add('is-dragover');
        });
        dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
        dropzone.addEventListener('drop', (ev) => {
          ev.preventDefault();
          dropzone.classList.remove('is-dragover');
          handleUploadFiles(ev.dataTransfer?.files);
        });
      }

      dlg.querySelectorAll('[data-bi-open-mat]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            await window.StudyCommunity.openMaterial(btn.dataset.biOpenMat, btn.dataset.biMatTitle);
          } catch (err) {
            toast(err?.message || 'Could not open file.');
          } finally {
            btn.disabled = false;
          }
        });
      });
      dlg.querySelectorAll('[data-bi-del-mat]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            await window.StudyCommunity.deleteMaterial(btn.dataset.biDelMat);
            toast('Removed file from your profile.');
            await loadPersonalMaterials(linkCode);
            if (currentView === 'references') renderReferencesHub();
          } catch (err) {
            toast(err?.message || 'Could not remove file.');
            btn.disabled = false;
          }
        });
      });
    };

    renderBiDialog();
    if (!dlg.open) {
      dlg.showModal();
      dlg.focus({ preventScroll: true });
    }
    window.addEventListener('focus', refreshExtensionConnection, { signal: connectionListeners.signal });
    dlg.addEventListener('close', () => connectionListeners.abort(), { once: true });
    refreshExtensionConnection();
    loadPersonalMaterials();
    if (opts.focusMaterials) {
      setTimeout(() => dlg.querySelector('#bi-materials-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    }
  }

  const pendingExtFetches = new Map();

  function fetchCanvasPdfViaExtension(courseId, fileId, canvasOrigin = '') {
    return new Promise((resolve, reject) => {
      if (!document.documentElement.dataset.studyOsSyncExt) {
        reject(new Error('Install Study-OS Sync and reload this page in Chrome to load Canvas PDFs inline.'));
        return;
      }
      const origin = canvasOrigin ? safeCanvasOrigin(canvasOrigin) : getSyncedSchoolInfo().origin;
      const requestId = `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const timer = setTimeout(() => {
        pendingExtFetches.delete(requestId);
        reject(new Error(`Timed out loading PDF from Canvas (${new URL(origin).hostname}). Make sure you are signed in to Canvas in Chrome.`));
      }, 28_000);
      pendingExtFetches.set(requestId, { resolve, reject, timer });
      window.postMessage({
        type: 'STUDY_OS_FETCH_CANVAS_FILE',
        requestId,
        courseId: String(courseId || ''),
        fileId: String(fileId || ''),
        canvasOrigin: origin,
      }, window.location.origin);
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.source === 'studyos-extension' && msg.type === 'STUDYOS_WISEFLOW_LOGISTICS') {
      if (msg.needsWiseflowTab) {
        toast(tr(
          'Open WISEflow (europe.wiseflow.net) in Chrome and sign in via Feide, then click Pull again.',
          'Åpne WISEflow (europe.wiseflow.net) i Chrome og logg inn med Feide, og klikk Hent igjen.'
        ));
        return;
      }
      if (msg.needsPermission) {
        toast(msg.error || tr(
          'Click "Pull WISEflow Exam Seats" in the Study-OS Sync extension popup once to grant WISEflow access.',
          'Klikk «Pull WISEflow Exam Seats» i Study-OS Sync-utvidelsen én gang for å gi WISEflow-tilgang.'
        ));
        return;
      }
      if (msg.needsLogin || !msg.ok) {
        if (msg.error) toast(msg.error);
        return;
      }
      const incomingItems = Array.isArray(msg.items) ? msg.items : [];
      if (!incomingItems.length) {
        if (!msg.fromQueue) {
          toast(tr(
            'No upcoming WISEflow exam rooms or seats found on your open WISEflow tab.',
            'Fant ingen kommende WISEflow-eksamensrom eller plasser i den åpne WISEflow-fanen.'
          ));
        }
        return;
      }
      const verifiedIso = (typeof msg.syncedAt === 'string' && Number.isFinite(Date.parse(msg.syncedAt)))
        ? new Date(msg.syncedAt).toISOString()
        : new Date().toISOString();
      const savedEntries = [];
      for (const rawItem of incomingItems.slice(0, 15)) {
        const saved = upsertExamLogistics({
          ...rawItem,
          platform: 'WISEflow',
          source: 'wiseflow-extension',
          verifiedAt: rawItem?.verifiedAt || verifiedIso,
          syncedAt: rawItem?.syncedAt || verifiedIso,
        }, { preserveExisting: true, skipCloudSync: true });
        if (saved) savedEntries.push(saved);
      }
      if (savedEntries.length) {
        queueCloudSync();
        if (currentView === 'home') {
          renderHome();
        } else if (currentView === 'exams') {
          renderExamsHub();
        } else if (currentView === 'schedule') {
          renderScheduleStudio();
        }
        const codesLabel = savedEntries
          .map((x) => (x.courseCode ? formatDisplayLogisticsCode(x.courseCode) : x.title))
          .filter(Boolean)
          .slice(0, 4)
          .join(', ');
        toast(tr(
          `Synced ${savedEntries.length} WISEflow exam${savedEntries.length === 1 ? '' : 's'}${codesLabel ? `: ${codesLabel}` : ''}.`,
          `Synkroniserte ${savedEntries.length} WISEflow-eksamen${savedEntries.length === 1 ? '' : 'er'}${codesLabel ? `: ${codesLabel}` : ''}.`
        ));
      }
      return;
    }

    if (msg.type === 'STUDY_OS_EXT_READY') {
      if (msg.version) document.documentElement.dataset.studyOsSyncExt = String(msg.version);
      window.StudyRunner?.refreshCurrent?.();
      setTimeout(() => { maybeShowTopRightSyncNudge(false); }, 900);
      return;
    }

    if ((msg.type === 'STUDY_OS_SYNC_STATUS_RESULT' || msg.type === 'STUDY_OS_TRIGGER_SYNC_RESULT') && msg.requestId) {
      const pending = pendingSyncBridgeReqs.get(msg.requestId);
      if (pending && pending.resultType === msg.type) {
        clearTimeout(pending.timer);
        pendingSyncBridgeReqs.delete(msg.requestId);
        pending.resolve(msg);
      }
      return;
    }

    if (msg.type === 'STUDY_OS_CANVAS_FILE_RESULT' && msg.requestId) {
      const pending = pendingExtFetches.get(msg.requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      pendingExtFetches.delete(msg.requestId);
      if (!msg.ok || !msg.dataBase64) {
        pending.reject(new Error(msg.error || 'Could not load PDF from Canvas.'));
        return;
      }
      try {
        const bin = atob(msg.dataBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const file = new File([bytes], msg.filename || 'canvas-source.pdf', { type: 'application/pdf' });
        pending.resolve(file);
      } catch {
        pending.reject(new Error('Could not decode PDF received from Canvas.'));
      }
      return;
    }

    if (msg.type === 'STUDY_OS_SYNC_COMPLETE') {
      markBiSyncedNow();
      document.getElementById('sync-nudge-pill')?.remove();
      const incomingMatched = msg.matchedCommunityAssets || msg.syncResult?.matchedCommunityAssets || msg.summary?.matchedCommunityAssets || null;
      if (incomingMatched && typeof incomingMatched === 'object') {
        lastSyncedMatchedAssets = { ...lastSyncedMatchedAssets, ...incomingMatched };
      }
      if (isDevSandbox()) {
        toast('Sync completed in cloud (turn off Dev Sandbox to pull live updates into this tab).');
        return;
      }
      if (window.StudyCommunity?.isSignedIn?.()) {
        Promise.all([
          syncCloudProgress({ interactive: false }).catch(() => {}),
          fetchCommunityDirectoryData(true).catch(() => {}),
        ]).then(() => {
          const syncedCourses = Array.isArray(loadWebState().canvasSnapshot?.courses) ? loadWebState().canvasSnapshot.courses : [];
          let matchedMap = incomingMatched;
          if (!matchedMap && syncedCourses.length) {
            const sInfoNow = getSyncedSchoolInfo();
            const idxNow = buildCommunityAssetIndex(cachedCommunitySheets, cachedApprovedSets, cachedCommunityCourses);
            const synthetic = {};
            for (const sc of syncedCourses) {
              if (!sc?.code || isProgramShellCourseSafe(sc)) continue;
              const mc = idxNow.findMatchedCourse(sc.code, { school: sInfoNow.school, canvasOrigin: sInfoNow.origin });
              const ms = idxNow.findMatchedSheet(sc.code, { courseKey: mc?.courseKey || mc?.id || '', school: sInfoNow.school, canvasOrigin: sInfoNow.origin });
              const ma = idxNow.findMatchedApprovedSets(sc.code, { courseKey: mc?.courseKey || mc?.id || '', school: sInfoNow.school, canvasOrigin: sInfoNow.origin });
              const exLinks = Array.isArray(mc?.examLinks) ? mc.examLinks.filter((l) => safeOfficialAcademicUrl(l?.url)).length : 0;
              const offUrl = safeOfficialAcademicUrl(mc?.officialExamUrl);
              if (ms || ma.length || exLinks > 0 || offUrl) {
                const key = String(mc?.courseKey || mc?.id || sc.code).toUpperCase();
                synthetic[key] = {
                  hasReferenceSheet: Boolean(ms),
                  approvedSetCount: ma.length,
                  examLinkCount: exLinks,
                  officialExamUrl: offUrl,
                  verified: Boolean(mc?.verified || ms?.status === 'verified'),
                  contributorCount: Number(mc?.contributorCount || 1),
                };
              }
            }
            if (Object.keys(synthetic).length) {
              matchedMap = synthetic;
              lastSyncedMatchedAssets = { ...lastSyncedMatchedAssets, ...synthetic };
            }
          }
          if (currentView === 'home') {
            renderHome();
            renderCourseDirectory();
          } else if (currentView === 'schedule') renderScheduleStudio();
          else if (currentView === 'exams') renderExamsHub();
          const mSum = summarizeMatchedCommunityAssets(matchedMap, syncedCourses.length);
          const sInfo = getSyncedSchoolInfo();
          toast(mSum.text || `${sInfo.shortSchool ? `${sInfo.shortSchool} ` : ''}Canvas & Schedule updated from Study-OS Sync!`);
        }).catch(() => {});
      }
    }
  });

  function onDevModeChange(active) {
    if (!active) {
      if (isStaticWeb) {
        recomputeWebAnalytics();
        updateHeaderStats();
      } else {
        refreshBootstrap().catch(() => {});
      }
      if (currentView === 'analytics') renderAnalytics();
    }
    if (currentView === 'home') renderHome();
    syncSettingsRows();
  }

  window.addEventListener('studyos:langchange', () => {
    updateDocumentTitle(currentView);
    if (boot?.catalog?.length || isStaticWeb) {
      if (currentView === 'home') {
        renderHome();
        renderCourseDirectory();
      } else if (currentView === 'exams') {
        renderExamsHub();
      } else if (currentView === 'course') {
        renderCourseExplorer(selectedCourseId).catch(() => {});
      } else if (currentView === 'references') {
        renderReferencesHub().catch(() => {});
      } else if (currentView === 'schedule') {
        renderScheduleStudio();
      } else if (currentView === 'analytics') {
        renderAnalytics();
      } else if (currentView === 'community') {
        if (typeof window.StudyCommunity?.refreshForLangChange === 'function') {
          window.StudyCommunity.refreshForLangChange();
        } else {
          window.StudyCommunity?.render?.().catch?.(() => {});
        }
      } else if (currentView === 'room') {
        window.StudyRooms?.render?.().catch?.(() => {});
      }
      tickExamCountdowns();
      refreshSiteExplorerIfOpenFn();
    }
    syncSettingsRows();
    const elDlg = document.getElementById('exam-logistics-dialog');
    if (elDlg?.open && activeExamLogisticsModalState) {
      openExamLogisticsDialog(activeExamLogisticsModalState.readDraft());
    }
  });

  function getTodayJournalSnapshot() {
    const a = boot.analytics || {};
    const todayRec = a.today || {};
    const screenStats = window.StudyUI?.workClock?.getScreenStats?.() || {};
    const activeMin = Math.round(Number(todayRec.totalActiveMinutes || 0));
    const screenMin = Math.round(Number(screenStats.screenSec || 0) / 60) || activeMin;
    const efficiencyPct = screenMin > 0 ? Math.min(100, Math.round((activeMin / screenMin) * 100)) : null;
    const breaksCount = Number(screenStats.breaks || 0);
    let aiAssistedCount = 0;
    try {
      const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      const atts = isStaticWeb ? (loadWebState().attempts || []) : [];
      aiAssistedCount = atts.filter((x) => x?.aiAssisted && String(x.timestamp || '').startsWith(todayKey)).length;
      if (!aiAssistedCount) {
        const recs = isStaticWeb ? (loadWebState().records || {}) : (boot.progress?.records || {});
        aiAssistedCount = Object.values(recs).filter((r) => r?.aiAssisted && String(r.lastAiAssistedAt || '').startsWith(todayKey)).length;
      }
    } catch {}
    return {
      activeMin,
      screenMin,
      efficiencyPct,
      attemptsCount: Number(todayRec.count || 0),
      aiAssistedCount,
      breaksCount,
    };
  }

  return {
    isStaticMode,
    getTodayJournalSnapshot,
    getCatalog: () => boot.catalog || [],
    ensureCourseBank,
    buildPlaylistShareUrl,
    parseSharedPlaylistUrl,
    launchSharedPlaylist,
    openSharedPlaylistPrompt,
    openShareRunDialog,
    launchCourseBlock: (courseId, mins = 50) => launchSmartCourseRun(courseId, mins, 'learning', '', getResolvedFocusMode()),
    swapActiveRunPlaylist,
    communityStats,
    currentStudyActivity,
    publicReferenceUrl,
    fetchReferenceSection,
    fetchReferenceSections,
    getTopicReadiness,
    getProgressRecord,
    getLatestSavedWork,
    effectiveDifficulty,
    effectiveDlpfc,
    calibratedParSec,
    computeWeightedUpi,
    gradeFromPct,
    getExamPriorityInfo,
    recordExamResult,
    getExamResultsMap: loadExamResultsMap,
    refreshBootstrap,
    refreshArchiveViews,
    syncSettingsRows,
    cancelShortcutCapture,
    syncCloudProgress,
    queueCloudSync,
    getUserSchoolConfig,
    onSchoolChanged,
    getBiSyncStatus,
    openBiSyncHub,
    getEdSnapshot: () => (loadWebState().edSnapshot || null),
    renderEdFeedInto,
    fetchCanvasPdfViaExtension,
    onDevModeChange,
    getCurrentView: () => currentView,
    getSelectedCourseId: () => selectedCourseId || '',
    navigate,
    closeSiteExplorer: () => closeSiteExplorerFn(),
    openSiteExplorer: (opts) => openSiteExplorerFn(opts),
    toggleSiteExplorer: (opts) => toggleSiteExplorerFn(opts),
    refreshSiteExplorerIfOpen: () => refreshSiteExplorerIfOpenFn(),
    toggleSiteReferenceSidebar,
    renderHome,
    showRawView,
    setQuestionStatus,
    setQuestionDifficulty,
    setQuestionAiAssisted,
    saveDraft,
    debouncedSaveDraft,
    flushPendingDrafts,
    logAttempt,
    logSession,
    resolveExamFormatPill,
    renderExamFormatPillHtml,
    loadExamLogistics,
    saveManualExamLogistics,
    upsertExamLogistics,
    deleteManualExamLogistics,
    openExamLogisticsDialog,
  };
})();
