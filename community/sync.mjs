// Cross-Device Cloud Progress Sync stored in Cloudflare D1 (EU)
import { courseMetadata, cleanCanvasOrigin, schoolForOrigin, cleanEdSnapshot, cleanPortalSnapshot, detectMajorFromCourseList } from './courses.mjs';

import { parseBackup, tooLarge, backupError } from './backup.mjs';
import { recordSyncActivity } from './telemetry.mjs';
const MAX_RECORDS = 5000;
const MAX_ATTEMPTS = 5000;
const MAX_SESSIONS = 500;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isSafeKey(k) {
  return typeof k === 'string' && k.length > 0 && !FORBIDDEN_KEYS.has(k);
}

function isoOrNull(v) {
  if (typeof v !== 'string' || !v.trim()) return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function safeCanvasItemUrl(rawUrl, origin, fallback) {
  return typeof rawUrl === 'string' && rawUrl.startsWith(origin + '/') ? rawUrl.slice(0, 320) : fallback;
}

function canvasForSync(raw) {
  if (!isObj(raw) || !Number.isFinite(Date.parse(raw.syncedAt)) || !Array.isArray(raw.courses)) return null;
  const snapshotOrigin = cleanCanvasOrigin(raw.canvasOrigin || raw.courses[0]?.url || '');
  const school = schoolForOrigin(snapshotOrigin);
  const rawDetectedMajor = typeof raw.detectedMajor === 'string'
    ? raw.detectedMajor.trim().replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').slice(0, 60)
    : '';
  const detectedMajor = rawDetectedMajor || detectMajorFromCourseList(raw.courses);
  let left = 1200;
  const courses = [];
  for (const item of raw.courses.slice(0, 100)) {
    const course = courseMetadata(item);
    if (!course || course.isFiller) continue;
    const itemOrigin = typeof item.url === 'string' && item.url.startsWith('https://')
      ? cleanCanvasOrigin(item.url)
      : snapshotOrigin;
    const url = `${itemOrigin}/courses/${course.id}`;
    const assignments = (Array.isArray(item.assignments) ? item.assignments : []).filter(task =>
      isObj(task) && /^[1-9][0-9]{0,19}$/.test(task.id || '') && typeof task.name === 'string' &&
      (Number.isFinite(Date.parse(task.dueAt)) || task.locked || task.unlockAt)
    ).slice(0, left).map(task => ({
      id: String(task.id),
      name: task.name.slice(0, 200),
      dueAt: isoOrNull(task.dueAt),
      createdAt: isoOrNull(task.createdAt),
      updatedAt: isoOrNull(task.updatedAt),
      unlockAt: isoOrNull(task.unlockAt),
      lockAt: isoOrNull(task.lockAt),
      locked: Boolean(task.locked),
      lockReason: typeof task.lockReason === 'string' ? task.lockReason.slice(0, 140) : null,
      pointsPossible: Number.isFinite(Number(task.pointsPossible)) && Number(task.pointsPossible) >= 0 ? Math.min(10000, Number(task.pointsPossible)) : null,
      url: `${url}/assignments/${task.id}`,
    }));
    left -= assignments.length;
    const recentFeed = (Array.isArray(item.recentFeed) ? item.recentFeed : []).filter((f) =>
      isObj(f) && (f.kind === 'announcement' || f.kind === 'file') && typeof f.title === 'string' && f.title.trim()
    ).slice(0, 12).map((f) => ({
      kind: f.kind,
      id: typeof f.id === 'string' ? f.id.slice(0, 32) : '',
      title: f.title.trim().slice(0, 160),
      publishedAt: isoOrNull(f.publishedAt),
      updatedAt: isoOrNull(f.updatedAt),
      url: safeCanvasItemUrl(f.url, itemOrigin, `${url}/${f.kind === 'announcement' ? 'announcements' : 'files'}`),
    }));
    const lockedItems = (Array.isArray(item.lockedItems) ? item.lockedItems : []).filter((l) =>
      isObj(l) && ['module', 'assignment', 'file'].includes(l.kind) && typeof l.title === 'string' && l.title.trim()
    ).slice(0, 12).map((l) => ({
      kind: l.kind,
      id: typeof l.id === 'string' ? l.id.slice(0, 32) : '',
      title: l.title.trim().slice(0, 140),
      unlockAt: isoOrNull(l.unlockAt),
      dueAt: isoOrNull(l.dueAt),
      itemsCount: Number.isFinite(Number(l.itemsCount)) && Number(l.itemsCount) > 0 ? Math.min(999, Math.round(Number(l.itemsCount))) : null,
      lockReason: typeof l.lockReason === 'string' ? l.lockReason.slice(0, 140) : null,
      url: safeCanvasItemUrl(l.url, itemOrigin, `${url}/${l.kind === 'module' ? 'modules' : l.kind === 'file' ? 'files' : 'assignments'}`),
    }));
    courses.push({
      ...course,
      topics: course.topics.slice(0, 20).map((t) => t.slice(0, 80)),
      url,
      assignments,
      recentFeed,
      lockedItems,
    });
  }
  const rawDiff = isObj(raw.lastSyncDiff) ? raw.lastSyncDiff : null;
  const lastSyncDiff = rawDiff ? {
    syncedAt: isoOrNull(rawDiff.syncedAt) || new Date(raw.syncedAt).toISOString(),
    prevSyncedAt: isoOrNull(rawDiff.prevSyncedAt),
    firstSync: Boolean(rawDiff.firstSync),
    newCount: Math.max(0, Math.min(200, Math.round(Number(rawDiff.newCount) || 0))),
    lockedCount: Math.max(0, Math.min(200, Math.round(Number(rawDiff.lockedCount) || 0))),
    items: (Array.isArray(rawDiff.items) ? rawDiff.items : []).filter((it) =>
      isObj(it) && typeof it.title === 'string' && it.title.trim()
    ).slice(0, 20).map((it) => ({
      kind: ['assignment', 'announcement', 'file', 'module'].includes(it.kind) ? it.kind : 'module',
      courseCode: typeof it.courseCode === 'string' ? it.courseCode.slice(0, 32) : '',
      title: it.title.trim().slice(0, 160),
      publishedAt: isoOrNull(it.publishedAt),
      updatedAt: isoOrNull(it.updatedAt),
      dueAt: isoOrNull(it.dueAt),
      unlockAt: isoOrNull(it.unlockAt),
      locked: Boolean(it.locked),
      isUpdate: Boolean(it.isUpdate),
      url: safeCanvasItemUrl(it.url, snapshotOrigin, snapshotOrigin),
    })),
  } : null;
  return {
    syncedAt: new Date(raw.syncedAt).toISOString(),
    canvasOrigin: snapshotOrigin,
    school,
    ...(detectedMajor ? { detectedMajor } : {}),
    courses,
    ...(lastSyncDiff ? { lastSyncDiff } : {}),
  };
}

function cleanCompletedEvents(raw) {
  if (!isObj(raw)) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (!isSafeKey(k) || k.length > 160) continue;
    if (typeof v === 'string' && Number.isFinite(Date.parse(v))) {
      out[k] = { at: new Date(v).toISOString(), early: false, method: 'manual' };
    } else if (isObj(v) && typeof v.at === 'string' && Number.isFinite(Date.parse(v.at))) {
      out[k] = {
        at: new Date(v.at).toISOString(),
        early: Boolean(v.early),
        method: typeof v.method === 'string' ? v.method.slice(0, 24) : 'manual',
      };
    } else {
      continue;
    }
    if (++count >= 300) break;
  }
  return out;
}

function cleanDismissedEvents(raw) {
  if (!isObj(raw)) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (!isSafeKey(k) || k.length > 160) continue;
    if (typeof v === 'string' && Number.isFinite(Date.parse(v))) {
      out[k] = new Date(v).toISOString();
      if (++count >= 300) break;
    }
  }
  return out;
}

function cleanCustomSets(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const s of raw.slice(0, 25)) {
    if (!isObj(s) || typeof s.id !== 'string' || !s.id || s.id.length > 64) continue;
    const title = typeof s.title === 'string' ? s.title.trim().slice(0, 100) : '';
    if (!title) continue;
    if (Array.isArray(s.questions) && s.questions.length) {
      const qs = s.questions.slice(0, 25).map((q) => {
        if (!isObj(q)) return null;
        const promptMarkdown = typeof q.promptMarkdown === 'string' ? q.promptMarkdown.trim().slice(0, 900) : '';
        const solutionMarkdown = typeof q.solutionMarkdown === 'string' ? q.solutionMarkdown.trim().slice(0, 1200) : '';
        if (!promptMarkdown || !solutionMarkdown) return null;
        const opts = Array.isArray(q.options) ? q.options.slice(0, 5).map((o) => String(o || '').trim().slice(0, 260)).filter(Boolean) : [];
        const isMcq = q.kind === 'mcq' && opts.length >= 2 && Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex < opts.length;
        return {
          title: typeof q.title === 'string' ? q.title.trim().slice(0, 100) : '',
          kind: isMcq ? 'mcq' : 'written',
          difficulty: [1, 2, 3].includes(Number(q.difficulty)) ? Number(q.difficulty) : 2,
          topic: typeof q.topic === 'string' ? q.topic.trim().slice(0, 80) : '',
          promptMarkdown,
          ...(isMcq ? { options: opts, answerIndex: q.answerIndex } : {}),
          hint: typeof q.hint === 'string' ? q.hint.trim().slice(0, 320) : '',
          solutionMarkdown,
        };
      }).filter(Boolean);
      if (!qs.length) continue;
      out.push({
        id: s.id,
        title,
        courseCode: typeof s.courseCode === 'string' ? s.courseCode.trim().slice(0, 32) : '',
        courseTitle: typeof s.courseTitle === 'string' ? s.courseTitle.trim().slice(0, 140) : '',
        school: typeof s.school === 'string' ? s.school.trim().slice(0, 48) : '',
        modelLabel: typeof s.modelLabel === 'string' ? s.modelLabel.trim().slice(0, 48) : '',
        createdAt: typeof s.createdAt === 'string' ? s.createdAt.slice(0, 40) : '',
        questions: qs,
      });
    } else if (Array.isArray(s.cards) && s.cards.length) {
      const cards = s.cards.slice(0, 30)
        .filter((c) => Array.isArray(c) && c.length === 2 && typeof c[0] === 'string' && typeof c[1] === 'string')
        .map(([q, a]) => [q.trim().slice(0, 300), a.trim().slice(0, 500)])
        .filter(([q, a]) => q && a);
      if (!cards.length) continue;
      out.push({ id: s.id, title, cards });
    }
  }
  return out;
}

function cleanScreenHistory(raw) {
  if (!isObj(raw)) return {};
  const entries = [];
  for (const [k, v] of Object.entries(raw)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !isObj(v)) continue;
    const screenSec = Math.min(86400, Math.max(0, Math.round(Number(v.screenSec) || 0)));
    const offScreenSec = Math.min(86400, Math.max(0, Math.round(Number(v.offScreenSec) || 0)));
    const activeSec = Math.min(86400, Math.max(0, Math.round(Number(v.activeSec) || 0)));
    const breaks = Math.min(200, Math.max(0, Math.round(Number(v.breaks) || 0)));
    if (screenSec === 0 && offScreenSec === 0 && activeSec === 0 && breaks === 0) continue;
    entries.push([k, { screenSec: Math.max(screenSec, activeSec), offScreenSec, activeSec, breaks }]);
  }
  entries.sort((a, b) => a[0].localeCompare(b[0]));
  return Object.fromEntries(entries.slice(-60));
}

function mergeScreenHistories(existingRaw, incomingRaw) {
  const base = cleanScreenHistory(existingRaw);
  const inc = cleanScreenHistory(incomingRaw);
  const keys = [...new Set([...Object.keys(base), ...Object.keys(inc)])].sort().slice(-60);
  const merged = {};
  for (const k of keys) {
    const a = base[k] || { screenSec: 0, offScreenSec: 0, activeSec: 0, breaks: 0 };
    const b = inc[k] || { screenSec: 0, offScreenSec: 0, activeSec: 0, breaks: 0 };
    const activeSec = Math.max(a.activeSec, b.activeSec);
    merged[k] = {
      screenSec: Math.max(a.screenSec, b.screenSec, activeSec),
      offScreenSec: Math.max(a.offScreenSec, b.offScreenSec),
      activeSec,
      breaks: Math.max(a.breaks, b.breaks),
    };
  }
  return merged;
}

const VALID_GRADES = new Set(['A', 'B', 'C', 'D', 'E', 'F']);
const VALID_GRADING_KINDS = new Set(['auto', 'rubric', 'mixed']);

function gradeForPctSync(pct) {
  const p = Number(pct);
  if (p >= 85) return 'A';
  if (p >= 77) return 'B';
  if (p >= 65) return 'C';
  if (p >= 50) return 'D';
  if (p >= 40) return 'E';
  return 'F';
}

function cleanAttemptHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const byKey = new Map();
  for (const item of raw) {
    if (!isObj(item) || !Number.isFinite(Number(item.pct))) continue;
    const pct = Math.min(100, Math.max(0, Math.round(Number(item.pct) * 10) / 10));
    const rawPct = Number.isFinite(Number(item.rawPct))
      ? Math.min(100, Math.max(0, Math.round(Number(item.rawPct) * 10) / 10))
      : pct;
    const completedAt = typeof item.completedAt === 'string' && Number.isFinite(Date.parse(item.completedAt))
      ? new Date(item.completedAt).toISOString()
      : '';
    const sid = typeof item.sessionId === 'string' && item.sessionId.trim()
      ? item.sessionId.trim().slice(0, 64)
      : (completedAt || `at-${byKey.size}`);
    const row = {
      sessionId: sid,
      completedAt,
      pct,
      rawPct,
      grade: VALID_GRADES.has(item.grade) ? item.grade : gradeForPctSync(pct),
      earnedPts: Math.max(0, Math.round(Number(item.earnedPts || 0) * 10) / 10),
      totalPts: Math.max(0, Math.round(Number(item.totalPts || 0) * 10) / 10),
      gradedCount: Math.max(0, Math.min(500, Math.round(Number(item.gradedCount || 0)))),
      totalCount: Math.max(0, Math.min(500, Math.round(Number(item.totalCount || 0)))),
      complete: Boolean(item.complete),
      hintsUsed: Math.max(0, Math.min(500, Math.round(Number(item.hintsUsed || 0)))),
      hintedQCount: Math.max(0, Math.min(500, Math.round(Number(item.hintedQCount || 0)))),
      hintPenaltyPts: Math.max(0, Math.round(Number(item.hintPenaltyPts || 0) * 10) / 10),
      refQCount: Math.max(0, Math.min(500, Math.round(Number(item.refQCount || 0)))),
      refSec: Math.max(0, Math.min(86400, Math.round(Number(item.refSec || 0)))),
      refPenaltyPts: Math.max(0, Math.round(Number(item.refPenaltyPts || 0) * 10) / 10),
      openBookExam: Boolean(item.openBookExam),
      breaksCount: Math.max(0, Math.min(100, Math.round(Number(item.breaksCount || 0)))),
      breakSec: Math.max(0, Math.min(86400, Math.round(Number(item.breakSec || 0)))),
      durationSec: Math.max(0, Math.min(86400, Math.round(Number(item.durationSec || 0)))),
      examStyle: item.examStyle === 'guided' ? 'guided' : 'blind',
      gradingKind: VALID_GRADING_KINDS.has(item.gradingKind) ? item.gradingKind : 'mixed',
    };
    const prev = byKey.get(sid);
    if (!prev || (Date.parse(row.completedAt || '') || 0) >= (Date.parse(prev.completedAt || '') || 0)) {
      byKey.set(sid, row);
    }
  }
  return [...byKey.values()]
    .sort((a, b) => (Date.parse(b.completedAt || '') || 0) - (Date.parse(a.completedAt || '') || 0))
    .slice(0, 15);
}

function cleanExamResults(raw) {
  if (!isObj(raw)) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof k !== 'string' || !k.includes(':') || k.length > 140 || !isObj(v)) continue;
    const lastPct = Math.min(100, Math.max(0, Math.round(Number(v.lastPct ?? v.bestPct ?? 0) * 10) / 10));
    const bestPct = Math.min(100, Math.max(lastPct, Math.round(Number(v.bestPct ?? lastPct) * 10) / 10));
    const lastRawPct = Number.isFinite(Number(v.lastRawPct))
      ? Math.min(100, Math.max(0, Math.round(Number(v.lastRawPct) * 10) / 10))
      : lastPct;
    const bestRawPct = Number.isFinite(Number(v.bestRawPct))
      ? Math.min(100, Math.max(0, Math.round(Number(v.bestRawPct) * 10) / 10))
      : bestPct;
    const completedAt = typeof v.completedAt === 'string' && Number.isFinite(Date.parse(v.completedAt))
      ? new Date(v.completedAt).toISOString()
      : '';
    const bestAt = typeof v.bestAt === 'string' && Number.isFinite(Date.parse(v.bestAt))
      ? new Date(v.bestAt).toISOString()
      : completedAt;
    const bestCleanPct = v.bestCleanPct != null && Number.isFinite(Number(v.bestCleanPct))
      ? Math.min(100, Math.max(0, Math.round(Number(v.bestCleanPct) * 10) / 10))
      : null;
    const bestCleanAt = typeof v.bestCleanAt === 'string' && Number.isFinite(Date.parse(v.bestCleanAt))
      ? new Date(v.bestCleanAt).toISOString()
      : '';
    const attemptHistory = cleanAttemptHistory(v.attemptHistory);
    const gradedCount = Math.max(0, Math.min(500, Math.round(Number(v.gradedCount || 0))));
    const totalCount = Math.max(0, Math.min(500, Math.round(Number(v.totalCount || 0))));
    const attemptsCount = Math.max(1, Math.min(500, Math.round(Number(v.attemptsCount || 1))), attemptHistory.length);
    const histComp = attemptHistory.filter((x) => x.complete).length;
    const completedAttempts = Number.isFinite(Number(v.completedAttempts))
      ? Math.max(0, Math.min(500, Math.round(Number(v.completedAttempts))), histComp)
      : Math.max(totalCount > 0 && gradedCount >= totalCount ? attemptsCount : 0, histComp);
    out[k] = {
      courseId: typeof v.courseId === 'string' ? v.courseId.slice(0, 48) : k.split(':')[0].slice(0, 48),
      collectionId: typeof v.collectionId === 'string' ? v.collectionId.slice(0, 80) : k.split(':').slice(1).join(':').slice(0, 80),
      lastPct,
      lastRawPct,
      lastGrade: VALID_GRADES.has(v.lastGrade) ? v.lastGrade : gradeForPctSync(lastPct),
      lastHintsUsed: v.lastHintsUsed == null ? null : Math.max(0, Math.min(500, Math.round(Number(v.lastHintsUsed || 0)))),
      lastHintedQCount: v.lastHintedQCount == null ? null : Math.max(0, Math.min(500, Math.round(Number(v.lastHintedQCount || 0)))),
      lastRefQCount: v.lastRefQCount == null ? null : Math.max(0, Math.min(500, Math.round(Number(v.lastRefQCount || 0)))),
      lastRefSec: v.lastRefSec == null ? null : Math.max(0, Math.min(86400, Math.round(Number(v.lastRefSec || 0)))),
      openBookExam: Boolean(v.openBookExam),
      lastBreaksCount: v.lastBreaksCount == null ? null : Math.max(0, Math.min(100, Math.round(Number(v.lastBreaksCount || 0)))),
      lastDurationSec: v.lastDurationSec == null ? null : Math.max(0, Math.min(86400, Math.round(Number(v.lastDurationSec || 0)))),
      lastStyle: v.lastStyle === 'guided' ? 'guided' : v.lastStyle === 'blind' ? 'blind' : '',
      bestPct,
      bestRawPct,
      bestGrade: VALID_GRADES.has(v.bestGrade) ? v.bestGrade : gradeForPctSync(bestPct),
      bestEarnedPts: v.bestEarnedPts == null ? null : Math.max(0, Math.round(Number(v.bestEarnedPts || 0) * 10) / 10),
      bestTotalPts: v.bestTotalPts == null ? null : Math.max(0, Math.round(Number(v.bestTotalPts || 0) * 10) / 10),
      bestHintsUsed: v.bestHintsUsed == null ? null : Math.max(0, Math.min(500, Math.round(Number(v.bestHintsUsed || 0)))),
      bestHintedQCount: v.bestHintedQCount == null ? null : Math.max(0, Math.min(500, Math.round(Number(v.bestHintedQCount || 0)))),
      bestRefQCount: v.bestRefQCount == null ? null : Math.max(0, Math.min(500, Math.round(Number(v.bestRefQCount || 0)))),
      bestRefSec: v.bestRefSec == null ? null : Math.max(0, Math.min(86400, Math.round(Number(v.bestRefSec || 0)))),
      bestBreaksCount: v.bestBreaksCount == null ? null : Math.max(0, Math.min(100, Math.round(Number(v.bestBreaksCount || 0)))),
      bestDurationSec: v.bestDurationSec == null ? null : Math.max(0, Math.min(86400, Math.round(Number(v.bestDurationSec || 0)))),
      bestStyle: v.bestStyle === 'guided' ? 'guided' : v.bestStyle === 'blind' ? 'blind' : '',
      bestCleanPct,
      bestCleanGrade: bestCleanPct != null ? gradeForPctSync(bestCleanPct) : '',
      bestCleanAt,
      earnedPts: Math.max(0, Math.round(Number(v.earnedPts || 0) * 10) / 10),
      totalPts: Math.max(0, Math.round(Number(v.totalPts || 0) * 10) / 10),
      gradedCount,
      totalCount,
      gradingKind: VALID_GRADING_KINDS.has(v.gradingKind) ? v.gradingKind : 'mixed',
      attemptsCount,
      completedAttempts,
      completedAt,
      bestAt,
      attemptHistory,
    };
    if (++count >= 150) break;
  }
  return out;
}

function mergeExamResults(existingRaw, incomingRaw) {
  const base = cleanExamResults(existingRaw);
  const inc = cleanExamResults(incomingRaw);
  const keys = [...new Set([...Object.keys(base), ...Object.keys(inc)])].slice(0, 150);
  const merged = {};
  for (const k of keys) {
    const a = base[k];
    const b = inc[k];
    if (!a) { merged[k] = b; continue; }
    if (!b) { merged[k] = a; continue; }
    const aAt = Date.parse(a.completedAt || '') || 0;
    const bAt = Date.parse(b.completedAt || '') || 0;
    const latest = bAt >= aAt ? b : a;
    const aAids = (a.bestHintsUsed ?? 9999) + (a.openBookExam ? 0 : (a.bestRefQCount ?? 0));
    const bAids = (b.bestHintsUsed ?? 9999) + (b.openBookExam ? 0 : (b.bestRefQCount ?? 0));
    const bWinsBest = b.bestPct > a.bestPct + 0.04
      || (Math.abs(b.bestPct - a.bestPct) <= 0.04 && bAids <= aAids);
    const best = bWinsBest ? b : a;
    const mergedHist = cleanAttemptHistory([...(a.attemptHistory || []), ...(b.attemptHistory || [])]);
    const cleanA = a.bestCleanPct == null ? -1 : a.bestCleanPct;
    const cleanB = b.bestCleanPct == null ? -1 : b.bestCleanPct;
    const bestCleanPct = Math.max(cleanA, cleanB);
    merged[k] = {
      ...latest,
      bestPct: best.bestPct,
      bestRawPct: best.bestRawPct,
      bestGrade: best.bestGrade,
      bestEarnedPts: best.bestEarnedPts,
      bestTotalPts: best.bestTotalPts,
      bestHintsUsed: best.bestHintsUsed,
      bestHintedQCount: best.bestHintedQCount,
      bestRefQCount: best.bestRefQCount,
      bestRefSec: best.bestRefSec,
      openBookExam: Boolean(best.openBookExam || latest.openBookExam),
      bestBreaksCount: best.bestBreaksCount,
      bestDurationSec: best.bestDurationSec,
      bestStyle: best.bestStyle,
      bestAt: best.bestAt || latest.completedAt,
      bestCleanPct: bestCleanPct >= 0 ? bestCleanPct : null,
      bestCleanGrade: bestCleanPct >= 0 ? gradeForPctSync(bestCleanPct) : '',
      bestCleanAt: cleanB >= cleanA && cleanB >= 0 ? (b.bestCleanAt || b.completedAt) : a.bestCleanAt,
      attemptsCount: Math.max(a.attemptsCount, b.attemptsCount, mergedHist.length),
      completedAttempts: Math.max(a.completedAttempts || 0, b.completedAttempts || 0, mergedHist.filter((x) => x.complete).length),
      attemptHistory: mergedHist,
    };
  }
  return merged;
}

const TELEM_FIELDS = ['solvingSec', 'readingSec', 'appBrowseSec', 'afkIdleSec', 'awaySec', 'breakSec', 'extStudySec', 'extDistractSec', 'extOtherSec'];

function cleanTelemetryByDevice(raw) {
  if (!isObj(raw)) return {};
  const out = {};
  let devCount = 0;
  for (const [dev, dMap] of Object.entries(raw)) {
    if (typeof dev !== 'string' || !/^dev_[a-z0-9_-]{4,24}$/i.test(dev) || !isObj(dMap)) continue;
    const entries = [];
    for (const [dayKey, vals] of Object.entries(dMap)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey) || !isObj(vals)) continue;
      const cleanDay = {};
      let sum = 0;
      for (const f of TELEM_FIELDS) {
        const n = Math.min(86400, Math.max(0, Math.round(Number(vals[f]) || 0)));
        cleanDay[f] = n;
        sum += n;
      }
      const courseSec = {};
      if (isObj(vals.courseSec)) {
        let cc = 0;
        for (const [cid, sec] of Object.entries(vals.courseSec)) {
          if (!isSafeKey(cid) || cid.length > 48) continue;
          const n = Math.min(86400, Math.max(0, Math.round(Number(sec) || 0)));
          if (n > 0) {
            courseSec[cid] = n;
            if (++cc >= 20) break;
          }
        }
      }
      if (sum > 0 || Object.keys(courseSec).length > 0) {
        cleanDay.courseSec = courseSec;
        entries.push([dayKey, cleanDay]);
      }
    }
    if (!entries.length) continue;
    entries.sort((a, b) => a[0].localeCompare(b[0]));
    out[dev] = Object.fromEntries(entries.slice(-45));
    if (++devCount >= 8) break;
  }
  return out;
}

function mergeTelemetryByDevice(existingRaw, incomingRaw) {
  const base = cleanTelemetryByDevice(existingRaw);
  const inc = cleanTelemetryByDevice(incomingRaw);
  const devs = [...new Set([...Object.keys(base), ...Object.keys(inc)])].slice(0, 8);
  const merged = {};
  for (const dev of devs) {
    const aMap = base[dev] || {};
    const bMap = inc[dev] || {};
    const days = [...new Set([...Object.keys(aMap), ...Object.keys(bMap)])].sort().slice(-45);
    const outDays = {};
    for (const d of days) {
      const a = aMap[d] || {};
      const b = bMap[d] || {};
      const row = {};
      for (const f of TELEM_FIELDS) {
        row[f] = Math.max(Number(a[f]) || 0, Number(b[f]) || 0);
      }
      const cKeys = [...new Set([...Object.keys(a.courseSec || {}), ...Object.keys(b.courseSec || {})])].slice(0, 20);
      const cSec = {};
      for (const cid of cKeys) {
        cSec[cid] = Math.max(Number(a.courseSec?.[cid]) || 0, Number(b.courseSec?.[cid]) || 0);
      }
      row.courseSec = cSec;
      outDays[d] = row;
    }
    if (Object.keys(outDays).length) merged[dev] = outDays;
  }
  return merged;
}

function cleanWaveHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const r of raw) {
    if (!isObj(r)) continue;
    const end = Math.round(Number(r.end) || 0);
    const seconds = Math.min(86400, Math.max(0, Math.round(Number(r.seconds) || 0)));
    if (!Number.isFinite(end) || end <= 0) continue;
    const count = Math.min(500, Math.max(0, Math.round(Number(r.count) || 0)));
    const score = Math.min(count, Math.max(0, Math.round((Number(r.score) || 0) * 100) / 100));
    const beatAi = Math.min(count, Math.max(0, Math.round(Number(r.beatAi) || 0)));
    const clean = Math.min(count, Math.max(0, Math.round(Number(r.clean) || 0)));
    const hints = Math.min(500, Math.max(0, Math.round(Number(r.hints) || 0)));
    const refs = Math.min(500, Math.max(0, Math.round(Number(r.refs) || 0)));
    const activeSec = Math.min(86400, Math.max(0, Math.round(Number(r.activeSec) || 0)));
    const parSec = Math.min(86400, Math.max(0, Math.round(Number(r.parSec) || 0)));
    const courseCode = typeof r.courseCode === 'string' ? r.courseCode.trim().slice(0, 24) : '';
    const start = Math.round(Number(r.start) || 0);
    const entry = { end, seconds, count, score, beatAi, clean, hints, refs, activeSec, parSec, courseCode };
    if (start > 0) entry.start = start;
    out.push(entry);
    if (out.length >= 25) break;
  }
  return out;
}

function mergeWaveHistories(existingRaw, incomingRaw) {
  const combined = [...cleanWaveHistory(existingRaw), ...cleanWaveHistory(incomingRaw)]
    .sort((a, b) => b.end - a.end);
  const merged = [];
  for (const row of combined) {
    const dup = merged.find((m) => Math.abs(m.end - row.end) <= 5000);
    if (!dup) {
      merged.push(row);
    } else if (row.count > dup.count || (row.count === dup.count && row.seconds > dup.seconds)) {
      Object.assign(dup, row);
    }
    if (merged.length >= 15) break;
  }
  return merged;
}

const VALID_LOGGED_GRADES = new Set(['A', 'B', 'C', 'D', 'E', 'F', 'PASS', 'FAIL']);
const LOGGED_GRADE_KEY_RE = /^[0-9]{3,6}:[A-ZÆØÅ0-9-]{2,20}$/;
const LOGGED_GRADE_TERM_RE = /^20[2-3][0-9]-(?:H|V)$/;

function cleanLoggedGrades(raw) {
  if (!isObj(raw)) return {};
  const out = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (!isSafeKey(k) || !LOGGED_GRADE_KEY_RE.test(k) || !isObj(v)) continue;
    const updatedAt = isoOrNull(v.updatedAt) || new Date(0).toISOString();
    if (v.deleted === true) {
      out[k] = { deleted: true, updatedAt };
      if (++count >= 80) break;
      continue;
    }
    const grade = typeof v.grade === 'string' ? v.grade.trim().toUpperCase() : '';
    if (!VALID_LOGGED_GRADES.has(grade)) continue;
    const term = typeof v.term === 'string' ? v.term.trim().toUpperCase() : '';
    if (!LOGGED_GRADE_TERM_RE.test(term)) continue;
    const rawScore = v.scorePct != null && v.scorePct !== '' ? Number(v.scorePct) : NaN;
    const scorePct = Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 100
      ? Math.round(rawScore * 10) / 10
      : null;
    const rawCredits = v.credits != null && v.credits !== '' ? Number(v.credits) : NaN;
    const credits = Number.isFinite(rawCredits) && rawCredits >= 0.5 && rawCredits <= 60
      ? Math.round(rawCredits * 10) / 10
      : null;
    const title = typeof v.title === 'string' ? v.title.trim().slice(0, 120) : '';
    const school = typeof v.school === 'string' ? v.school.trim().slice(0, 40) : '';
    out[k] = {
      grade,
      term,
      ...(scorePct != null ? { scorePct } : {}),
      ...(credits != null ? { credits } : {}),
      ...(title ? { title } : {}),
      ...(school ? { school } : {}),
      updatedAt,
    };
    if (++count >= 80) break;
  }
  return out;
}

function mergeLoggedGrades(existingRaw, incomingRaw) {
  const base = cleanLoggedGrades(existingRaw);
  const inc = cleanLoggedGrades(incomingRaw);
  const keys = [...new Set([...Object.keys(base), ...Object.keys(inc)])];
  const entries = [];
  for (const k of keys) {
    const a = base[k];
    const b = inc[k];
    if (!a) { entries.push([k, b]); continue; }
    if (!b) { entries.push([k, a]); continue; }
    const aAt = Date.parse(a.updatedAt || '') || 0;
    const bAt = Date.parse(b.updatedAt || '') || 0;
    if (bAt > aAt) {
      entries.push([k, b]);
    } else if (aAt > bAt) {
      entries.push([k, a]);
    } else if (b.deleted || a.deleted) {
      entries.push([k, b.deleted ? b : a]);
    } else {
      // Equal timestamps: prefer incoming grade/term while preserving richer metadata
      entries.push([k, { ...a, ...b }]);
    }
  }
  if (entries.length > 80) {
    entries.sort((x, y) => (Date.parse(y[1].updatedAt || '') || 0) - (Date.parse(x[1].updatedAt || '') || 0));
  }
  return Object.fromEntries(entries.slice(0, 80));
}

const millis = (value) => typeof value === 'number' ? value : Date.parse(value) || 0;
const recordTime = (record) => Math.max(millis(record?.updatedAt), millis(record?.lastAttemptAt), millis(record?.draftResetAt));

function mergeHistory(previous, incoming, key, time, cap) {
  const rows = new Map();
  for (const item of [...(previous || []), ...incoming]) {
    if (!isObj(item)) continue;
    rows.set(key(item), item);
  }
  return [...rows.values()].sort((a, b) => millis(a[time]) - millis(b[time])).slice(-cap);
}

export async function handleSync({ request, db, ctx = null, me, now, data, reply }) {
  if (request.method === 'GET') {
    const row = await db.prepare(
      'SELECT payload, updated_at, record_count, attempt_count, session_count FROM study_backups WHERE profile_id = ?'
    ).bind(me.id).first();
    if (!row) return reply({ hasBackup: false });
    const stored = parseBackup(row);
    if (!stored) return backupError('invalid', reply);
    return reply({
      hasBackup: true,
      updatedAt: Number(row.updated_at || 0),
      recordCount: Number(row.record_count || 0),
      attemptCount: Number(row.attempt_count || 0),
      sessionCount: Number(row.session_count || 0),
      data: stored,
    });
  }

  if (request.method === 'POST') {
    const rawRecords = data?.progress?.records ?? data?.records;
    if (!isObj(rawRecords)) {
      return reply({ error: 'Invalid sync payload.' }, 400);
    }
    const prevRow = await db.prepare('SELECT payload, updated_at FROM study_backups WHERE profile_id = ?')
      .bind(me.id).first();
    const previous = parseBackup(prevRow);
    if (!previous) return backupError('invalid', reply);
    // Background pushes can arrive before this device has pulled the latest
    // backup. Keep questions the other device saw, and the newer of two edits.
    const incoming = Object.entries(rawRecords)
      .filter(([qid, rec]) => isSafeKey(qid) && qid.includes(':') && qid.length <= 160 && isObj(rec));
    const records = { ...previous.progress?.records };
    for (const [id, rec] of incoming) {
      if (!records[id] || recordTime(rec) >= recordTime(records[id])) records[id] = rec;
    }
    const recordCount = Object.keys(records).length;
    if (recordCount > MAX_RECORDS) return reply({ error: 'Too many progress records. Previous backup preserved.' }, 413);
    const attempts = mergeHistory(previous.attempts,
      Array.isArray(data.attempts) ? data.attempts.filter((a) => typeof a?.questionId === 'string') : [],
      (a) => JSON.stringify([a.questionId, a.sessionId || '', millis(a.timestamp) || a.timestamp || a]),
      'timestamp', MAX_ATTEMPTS);
    const sessions = mergeHistory(previous.sessions,
      Array.isArray(data.sessions) ? data.sessions.filter((s) => typeof s?.sessionId === 'string') : [],
      (s) => s.sessionId, 'endedAt', MAX_SESSIONS);
    const customSchedule = isObj(data.customSchedule) && typeof data.customSchedule.enabled === 'boolean'
      && isObj(data.customSchedule.prefs) && Array.isArray(data.customSchedule.blocks)
      ? {
          enabled: data.customSchedule.enabled,
          source: typeof data.customSchedule.source === 'string' ? data.customSchedule.source.slice(0, 64) : '',
          updatedAt: typeof data.customSchedule.updatedAt === 'string' ? data.customSchedule.updatedAt.slice(0, 64) : '',
          aiSummary: typeof data.customSchedule.aiSummary === 'string' ? data.customSchedule.aiSummary.slice(0, 260) : '',
          modelLabel: typeof data.customSchedule.modelLabel === 'string' ? data.customSchedule.modelLabel.slice(0, 60) : '',
          prefs: Object.fromEntries(Object.entries(data.customSchedule.prefs).filter(([key]) => isSafeKey(key) && key !== 'timeeditUrl')),
          blocks: data.customSchedule.blocks.filter(isObj).slice(0, 200),
          completedEvents: cleanCompletedEvents(data.customSchedule.completedEvents),
          dismissedEvents: cleanDismissedEvents(data.customSchedule.dismissedEvents),
        }
      : { enabled: false, prefs: {}, blocks: [], completedEvents: {}, dismissedEvents: {} };

    const screenHistory = mergeScreenHistories(previous.screenHistory, data.screenHistory);
    const examResults = mergeExamResults(previous.examResults, data.examResults);
    const telemetryByDevice = mergeTelemetryByDevice(previous.telemetryByDevice, data.telemetryByDevice);
    const loggedGrades = mergeLoggedGrades(previous.loggedGrades, data.loggedGrades);
    const waveHistory = mergeWaveHistories(previous.waveHistory, data.waveHistory);

    const cleanPayload = {
      format: 'study-os-backup-v1',
      syncedAt: new Date(now).toISOString(),
      progress: { records },
      attempts,
      sessions,
      customSchedule,
      canvasSnapshot: canvasForSync(data.canvasSnapshot),
      edSnapshot: cleanEdSnapshot(data.edSnapshot),
      portalSnapshot: cleanPortalSnapshot(data.portalSnapshot),
      customSets: cleanCustomSets(data.customSets),
      screenHistory,
      examResults,
      telemetryByDevice,
      loggedGrades,
      waveHistory,
    };

    // Size the final merged JSON, including newer server-side snapshots.
    for (const field of ['canvasSnapshot', 'portalSnapshot', 'edSnapshot', 'customSchedule']) {
      const key = field === 'customSchedule' ? 'updatedAt' : 'syncedAt';
      if (millis(previous[field]?.[key]) > millis(cleanPayload[field]?.[key])) {
        cleanPayload[field] = previous[field];
      }
    }
    if (isObj(cleanPayload.customSchedule?.prefs)) delete cleanPayload.customSchedule.prefs.timeeditUrl;
    const serialized = JSON.stringify(cleanPayload);
    if (tooLarge(serialized)) return backupError('overflow', reply);
    const updatedAt = Math.max(now, Number(prevRow?.updated_at || 0) + 1);
    // The precomputed merge is valid only for the exact revision read above.
    // A simultaneous first insert cannot match a NULL expected revision.
    const saved = await db.prepare(`
      INSERT INTO study_backups(profile_id, payload, updated_at, record_count, attempt_count, session_count)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(profile_id) DO UPDATE SET
        payload = excluded.payload,
        updated_at = excluded.updated_at,
        record_count = excluded.record_count,
        attempt_count = excluded.attempt_count,
        session_count = excluded.session_count
      WHERE study_backups.updated_at = ?
    `).bind(me.id, serialized, updatedAt, recordCount, attempts.length, sessions.length, prevRow?.updated_at ?? null).run();
    if (saved.meta?.changes === 0) return backupError('conflict', reply);

    const syncTrack = recordSyncActivity({
      db,
      profileId: me.id,
      studyMinutes: me.study_minutes,
      completed: me.completed,
      attempts: me.attempts,
      accuracy: me.accuracy,
      client: data?.client || 'web',
      now,
    });
    if (ctx?.waitUntil) ctx.waitUntil(syncTrack);
    else syncTrack.catch(() => {});

    return reply({
      ok: true,
      updatedAt,
      recordCount,
      attemptCount: attempts.length,
      sessionCount: sessions.length,
    });
  }

  return reply({ error: 'Method not allowed.' }, 405);
}
