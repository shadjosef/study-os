// Study-OS Post-Exam WISEflow / Inspera Receipt Grader (Worker Backend)
//
// Copyright-safe & privacy-first design:
// - Raw exam questions, options, student answers, and embedded graphs are processed ephemerally in RAM
//   and NEVER persisted to D1 or logs.
// - Only one-way SHA-256 `question_hash` + `correct_option_hashes` + short Study-OS concept rationales
//   are cached in `mcq_grade_keys`, enabling 20ms / $0 grading for classmates #2..500 on shuffled papers.
// - Admin can verify/override any cached key hash via POST /admin/exam-grader/verify.

import { callGemini, callCloudflareAi } from './ai.mjs';

const HASH64_RE = /^[a-f0-9]{64}$/;
const OPTHASH_RE = /^[a-f0-9]{12,64}$/;
const VALID_CONFIDENCE = new Set(['high', 'medium', 'low']);
const VALID_IMG_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_ITEMS = 80;
const MAX_TOTAL_IMAGES = 12;
const MAX_IMG_B64_CHARS = 480_000; // ~350 KB binary
const TEXT_MCQ_BATCH_SIZE = 10;
const IMG_MCQ_BATCH_SIZE = 3;
const WRITTEN_BATCH_SIZE = 3;

const SCALES = {
  bi: [
    { letter: 'A', min: 85 },
    { letter: 'B', min: 77 },
    { letter: 'C', min: 65 },
    { letter: 'D', min: 50 },
    { letter: 'E', min: 40 },
    { letter: 'F', min: 0 },
  ],
  standard: [
    { letter: 'A', min: 90 },
    { letter: 'B', min: 80 },
    { letter: 'C', min: 60 },
    { letter: 'D', min: 50 },
    { letter: 'E', min: 40 },
    { letter: 'F', min: 0 },
  ],
};

export function computeEctsGrade(pct, scaleKey = 'bi') {
  const safePct = Math.max(0, Math.min(100, Number(pct || 0)));
  const bands = SCALES[scaleKey] || SCALES.bi;
  for (const b of bands) {
    if (safePct >= b.min) return b.letter;
  }
  return 'F';
}

export function scoreMcqChoice(selectedHashes = [], correctHashes = [], multiSelect = false) {
  const sel = [...new Set((Array.isArray(selectedHashes) ? selectedHashes : []).filter((h) => OPTHASH_RE.test(String(h || ''))))];
  const cor = [...new Set((Array.isArray(correctHashes) ? correctHashes : []).filter((h) => OPTHASH_RE.test(String(h || ''))))];
  if (!cor.length) return { status: 'uncertain', fraction: 0 };
  if (!sel.length) return { status: 'unanswered', fraction: 0 };

  const corSet = new Set(cor);
  const rightHits = sel.filter((h) => corSet.has(h)).length;
  const wrongHits = sel.length - rightHits;

  if (!multiSelect && cor.length === 1) {
    return rightHits === 1 && wrongHits === 0
      ? { status: 'correct', fraction: 1 }
      : { status: 'wrong', fraction: 0 };
  }
  if (rightHits === cor.length && wrongHits === 0) {
    return { status: 'correct', fraction: 1 };
  }
  if (rightHits > 0 && wrongHits === 0) {
    return { status: 'partial', fraction: Math.round((rightHits / cor.length) * 100) / 100 };
  }
  return { status: 'wrong', fraction: 0 };
}

export function parseJsonObjectSafe(rawText = '') {
  const s = String(rawText || '').trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch {}
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try { return JSON.parse(fenced[1].trim()); } catch {}
  }
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first >= 0 && last > first) {
    try { return JSON.parse(s.slice(first, last + 1)); } catch {}
  }
  return null;
}

async function ensureGradeKeysTable(db) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS mcq_grade_keys (
      question_hash TEXT PRIMARY KEY,
      course_code TEXT NOT NULL DEFAULT '',
      correct_option_hashes TEXT NOT NULL DEFAULT '[]',
      confidence TEXT NOT NULL DEFAULT 'high',
      rationale TEXT NOT NULL DEFAULT '',
      topic_hint TEXT NOT NULL DEFAULT '',
      model_label TEXT NOT NULL DEFAULT '',
      verified_by_admin INTEGER NOT NULL DEFAULT 0,
      flag_count INTEGER NOT NULL DEFAULT 0,
      hits INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `).run();
}

function cleanCourseCode(raw = '') {
  return String(raw || '').toUpperCase().replace(/[^A-ZÆØÅ0-9 -]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
}

function sanitizeIncomingItems(rawItems) {
  const list = Array.isArray(rawItems) ? rawItems.slice(0, MAX_ITEMS) : [];
  const clean = [];
  let totalImages = 0;

  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (!it || typeof it !== 'object') continue;
    const kind = it.kind === 'written' ? 'written' : 'mcq';
    const stem = String(it.stem || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ').trim().slice(0, 2600);
    if (!stem) continue;
    const weight = Number.isFinite(Number(it.weight)) && Number(it.weight) > 0 && Number(it.weight) <= 100
      ? Number(it.weight)
      : 1;
    const passageContext = String(it.passageContext || '').trim().slice(0, 1800);

    const images = [];
    if (Array.isArray(it.images)) {
      for (const img of it.images.slice(0, 2)) {
        if (totalImages >= MAX_TOTAL_IMAGES) break;
        const mimeType = String(img?.mimeType || '').toLowerCase();
        const base64 = String(img?.base64 || '').replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
        if (!VALID_IMG_MIMES.has(mimeType) || !base64 || base64.length > MAX_IMG_B64_CHARS) continue;
        images.push({ kind: 'image', mimeType, base64, name: `q${i + 1}-fig.png` });
        totalImages += 1;
      }
    }

    if (kind === 'mcq') {
      const qHash = String(it.questionHash || '').toLowerCase().trim();
      const rawOpts = Array.isArray(it.options) ? it.options.slice(0, 10) : [];
      const options = rawOpts
        .map((o, oi) => ({
          label: String(o?.label || String.fromCharCode(65 + oi)).slice(0, 4),
          hash: String(o?.hash || '').toLowerCase().trim(),
          text: String(o?.text || '').trim().slice(0, 900),
        }))
        .filter((o) => o.text.length > 0 && OPTHASH_RE.test(o.hash));
      if (options.length < 2) continue;
      const optHashSet = new Set(options.map((o) => o.hash));
      const selectedHashes = [...new Set(
        (Array.isArray(it.selectedHashes) ? it.selectedHashes : [])
          .map((h) => String(h || '').toLowerCase().trim())
          .filter((h) => optHashSet.has(h))
      )];
      clean.push({
        idx: Number.isInteger(it.idx) ? it.idx : i,
        number: Number(it.number) || i + 1,
        kind: 'mcq',
        questionHash: HASH64_RE.test(qHash) ? qHash : '',
        stem,
        options,
        selectedHashes,
        multiSelect: Boolean(it.multiSelect || selectedHashes.length > 1),
        weight,
        passageContext,
        images,
      });
    } else {
      const studentAnswer = String(it.studentAnswer || '').trim().slice(0, 6000);
      clean.push({
        idx: Number.isInteger(it.idx) ? it.idx : i,
        number: Number(it.number) || i + 1,
        kind: 'written',
        questionHash: '',
        stem,
        studentAnswer,
        wordCount: Number(it.wordCount || 0) || (studentAnswer ? studentAnswer.split(/\s+/).filter(Boolean).length : 0),
        weight,
        passageContext,
        images,
      });
    }
  }
  return clean;
}

async function callGraderModel({ env, byokKey, systemInstruction, contextBlock, prompt, attachments = [], maxOutputTokens = 3200 }) {
  const key = (typeof byokKey === 'string' && byokKey.trim().length >= 20 ? byokKey.trim() : '')
    || String(env?.GEMINI_API_KEY || '').trim();
  if (key) {
    try {
      return await callGemini(key, systemInstruction, contextBlock, [], prompt, {
        jsonMode: true,
        thinking: 'low',
        temperature: 0.1,
        maxOutputTokens,
        attachments,
      });
    } catch (err) {
      if (!env?.AI) throw err;
    }
  }
  if (env?.AI) {
    return callCloudflareAi(env.AI, systemInstruction, contextBlock, [], prompt, {
      temperature: 0.1,
      maxOutputTokens: Math.min(2400, maxOutputTokens),
    });
  }
  throw new Error('No AI grading provider configured on this server. Add your Gemini API key in Adamlite settings to grade unseen questions.');
}

async function gradeMcqBatch({ batch, courseCode, courseTitle, referenceExcerpt, env, byokKey }) {
  const attachments = [];
  const batchText = batch.map((q) => {
    let figNote = '';
    if (q.images.length) {
      const nums = [];
      for (const img of q.images) {
        attachments.push(img);
        nums.push(`Image #${attachments.length}`);
      }
      figNote = `\n[Attached figure(s) for Q#${q.idx}: ${nums.join(', ')}]`;
    }
    const passage = q.passageContext ? `\nShared context: ${q.passageContext.slice(0, 900)}` : '';
    const optsText = q.options.map((o, oi) => `  [${oi}] (${o.label}) ${o.text}`).join('\n');
    return `ID=${q.idx} (Exam Q${q.number}, ${q.multiSelect ? 'MULTI-SELECT' : 'SINGLE-CHOICE'}):${passage}${figNote}\nStem: ${q.stem}\nOptions:\n${optsText}`;
  }).join('\n\n---\n\n');

  const systemInstruction = [
    'You are an exacting Norwegian university exam grader estimating answer keys for post-exam student self-review.',
    'Solve each multiple-choice question carefully from first principles and academic definitions (and any attached figure).',
    'Never guess wildly: if a question is ambiguous or relies on an unreadable figure, set confidence to "low" or "medium" and say why.',
    'Output STRICT JSON only with schema:',
    '{"results":[{"id":0,"correctIndexes":[1],"confidence":"high","rationale":"1-2 crisp sentences explaining the concept.","topicHint":"Short topic/chapter name"}]}',
    'Rules:',
    '- Return one object in `results` for EVERY question ID in the prompt.',
    '- `correctIndexes` must contain 0-based integer option index(es) from the given Options list.',
    '- Keep `rationale` concise (<= 220 chars), original, and focused on why the concept holds (do not repeat full exam prompt).',
    '- `confidence` must be "high", "medium", or "low".',
  ].join('\n');

  const contextBlock = [
    courseCode || courseTitle ? `Course: ${[courseCode, courseTitle].filter(Boolean).join(' — ')}` : '',
    referenceExcerpt ? `Study-OS Course Reference Excerpt (grounding):\n${referenceExcerpt.slice(0, 4000)}` : '',
  ].filter(Boolean).join('\n\n');

  const res = await callGraderModel({
    env,
    byokKey,
    systemInstruction,
    contextBlock,
    prompt: `Determine the correct option index(es) for these ${batch.length} MCQ item(s):\n\n${batchText}`,
    attachments,
    maxOutputTokens: Math.min(4096, 550 + batch.length * 260),
  });

  const parsed = parseJsonObjectSafe(res.reply);
  const arr = Array.isArray(parsed?.results) ? parsed.results : (Array.isArray(parsed) ? parsed : []);
  const byId = new Map();
  for (const row of arr) {
    if (!row || typeof row !== 'object') continue;
    const id = Number(row.id ?? row.idx);
    if (Number.isInteger(id)) byId.set(id, row);
  }
  return { byId, modelLabel: res.modelLabel || 'Gemini 4 Hydrogen' };
}

async function gradeWrittenBatch({ batch, courseCode, courseTitle, referenceExcerpt, env, byokKey }) {
  const attachments = [];
  const batchText = batch.map((q) => {
    let figNote = '';
    if (q.images.length) {
      const nums = [];
      for (const img of q.images) {
        attachments.push(img);
        nums.push(`Image #${attachments.length}`);
      }
      figNote = `\n[Attached figure(s) for Q#${q.idx}: ${nums.join(', ')}]`;
    }
    const passage = q.passageContext ? `\nShared case/context: ${q.passageContext.slice(0, 1400)}` : '';
    const ans = q.studentAnswer ? q.studentAnswer.slice(0, 3200) : '[NO ANSWER SUBMITTED]';
    return `ID=${q.idx} (Exam Q${q.number}, weight=${q.weight}):${passage}${figNote}\nPrompt: ${q.stem}\nStudent answer (${q.wordCount} words):\n${ans}`;
  }).join('\n\n---\n\n');

  const systemInstruction = [
    'You are a strict, fair Norwegian university (BI / ECTS) exam censor estimating scores for post-exam written answers.',
    'Grade against exact academic criteria: accuracy, causal mechanism/math, completeness, and structure.',
    'If the student submitted nothing, scorePct MUST be 0.',
    'Output STRICT JSON only with schema:',
    '{"results":[{"id":0,"scorePct":78,"confidence":"medium","rationale":"2 concise sentences: what earned marks and what was missing.","topicHint":"Short topic name"}]}',
    '- `scorePct` must be an integer 0..100.',
    '- Keep `rationale` concise (<= 260 chars).',
  ].join('\n');

  const contextBlock = [
    courseCode || courseTitle ? `Course: ${[courseCode, courseTitle].filter(Boolean).join(' — ')}` : '',
    referenceExcerpt ? `Study-OS Course Reference Excerpt (grounding):\n${referenceExcerpt.slice(0, 4000)}` : '',
  ].filter(Boolean).join('\n\n');

  const res = await callGraderModel({
    env,
    byokKey,
    systemInstruction,
    contextBlock,
    prompt: `Estimate scores for these ${batch.length} written post-exam response(s):\n\n${batchText}`,
    attachments,
    maxOutputTokens: Math.min(3200, 600 + batch.length * 420),
  });

  const parsed = parseJsonObjectSafe(res.reply);
  const arr = Array.isArray(parsed?.results) ? parsed.results : (Array.isArray(parsed) ? parsed : []);
  const byId = new Map();
  for (const row of arr) {
    if (!row || typeof row !== 'object') continue;
    const id = Number(row.id ?? row.idx);
    if (Number.isInteger(id)) byId.set(id, row);
  }
  return { byId, modelLabel: res.modelLabel || 'Gemini 4 Hydrogen' };
}

function chunkArray(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export async function handleReceiptGrader({ request, path, db, env, ctx = null, me, isAdmin, now, data, reply }) {
  await ensureGradeKeysTable(db);

  if (path === '/admin/exam-grader/stats' && request.method === 'GET') {
    if (!isAdmin) return reply({ error: 'Admin access required.' }, 403);
    const [byCourseRes, reviewRes] = await Promise.all([
      db.prepare(`
        SELECT course_code AS courseCode,
               COUNT(*) AS keys,
               SUM(verified_by_admin) AS verified,
               SUM(hits) AS totalHits,
               SUM(CASE WHEN flag_count > 0 OR confidence <> 'high' THEN 1 ELSE 0 END) AS needsReview
        FROM mcq_grade_keys
        GROUP BY course_code
        ORDER BY totalHits DESC
        LIMIT 60
      `).all(),
      db.prepare(`
        SELECT question_hash AS questionHash, course_code AS courseCode, confidence,
               topic_hint AS topicHint, flag_count AS flagCount, hits, verified_by_admin AS verified, updated_at AS updatedAt
        FROM mcq_grade_keys
        WHERE verified_by_admin = 0 AND (flag_count > 0 OR confidence <> 'high')
        ORDER BY flag_count DESC, hits DESC, updated_at DESC
        LIMIT 40
      `).all(),
    ]);
    return reply({
      ok: true,
      courses: byCourseRes.results || [],
      needsReview: reviewRes.results || [],
    });
  }

  if (path === '/admin/exam-grader/verify' && request.method === 'POST') {
    if (!isAdmin) return reply({ error: 'Admin access required.' }, 403);
    const qHash = String(data?.questionHash || '').toLowerCase().trim();
    if (!HASH64_RE.test(qHash)) return reply({ error: 'Valid questionHash required.' }, 400);
    const hashes = [...new Set(
      (Array.isArray(data?.correctOptionHashes) ? data.correctOptionHashes : [])
        .map((h) => String(h || '').toLowerCase().trim())
        .filter((h) => OPTHASH_RE.test(h))
    )];
    if (!hashes.length) return reply({ error: 'At least one correctOptionHash required.' }, 400);
    const courseCode = cleanCourseCode(data?.courseCode || '');
    const rationale = String(data?.rationale || '').trim().slice(0, 320);
    const topicHint = String(data?.topicHint || '').trim().slice(0, 90);
    await db.prepare(`
      INSERT INTO mcq_grade_keys(question_hash, course_code, correct_option_hashes, confidence, rationale, topic_hint, model_label, verified_by_admin, flag_count, hits, created_at, updated_at)
      VALUES(?, ?, ?, 'high', ?, ?, 'Admin Verified', 1, 0, 1, ?, ?)
      ON CONFLICT(question_hash) DO UPDATE SET
        course_code = CASE WHEN excluded.course_code <> '' THEN excluded.course_code ELSE mcq_grade_keys.course_code END,
        correct_option_hashes = excluded.correct_option_hashes,
        confidence = 'high',
        rationale = CASE WHEN excluded.rationale <> '' THEN excluded.rationale ELSE mcq_grade_keys.rationale END,
        topic_hint = CASE WHEN excluded.topic_hint <> '' THEN excluded.topic_hint ELSE mcq_grade_keys.topic_hint END,
        model_label = 'Admin Verified',
        verified_by_admin = 1,
        flag_count = 0,
        updated_at = excluded.updated_at
    `).bind(qHash, courseCode, JSON.stringify(hashes), rationale, topicHint, now, now).run();
    return reply({ ok: true, questionHash: qHash, verified: true });
  }

  if (path === '/exam-grader/flag' && request.method === 'POST') {
    const qHash = String(data?.questionHash || '').toLowerCase().trim();
    if (!HASH64_RE.test(qHash)) return reply({ error: 'Valid questionHash required.' }, 400);
    await db.prepare(`
      UPDATE mcq_grade_keys
      SET flag_count = flag_count + 1, updated_at = ?
      WHERE question_hash = ?
    `).bind(now, qHash).run();
    return reply({ ok: true, flagged: true });
  }

  if (path === '/exam-grader/grade' && request.method === 'POST') {
    const t0 = Date.now();
    const courseCode = cleanCourseCode(data?.courseCode || '');
    const courseTitle = String(data?.courseTitle || '').trim().slice(0, 120);
    const referenceExcerpt = String(data?.referenceExcerpt || '').trim().slice(0, 4200);
    const scaleKey = data?.scale === 'standard' ? 'standard' : 'bi';
    const includeWritten = data?.includeWritten !== false;
    const byokKey = typeof data?.byokKey === 'string' ? data.byokKey.trim() : '';

    const items = sanitizeIncomingItems(data?.items);
    if (!items.length) {
      return reply({ error: 'No valid exam questions found to grade.' }, 400);
    }

    const mcqItems = items.filter((it) => it.kind === 'mcq');
    const writtenItems = includeWritten ? items.filter((it) => it.kind === 'written') : [];

    // 1. Batch D1 hash lookup for ALL MCQ items (shuffled-order immune!)
    const hashList = [...new Set(mcqItems.map((q) => q.questionHash).filter((h) => HASH64_RE.test(h)))];
    const cachedMap = new Map();
    if (hashList.length) {
      for (const group of chunkArray(hashList, 40)) {
        const res = await db.prepare(`
          SELECT question_hash, correct_option_hashes, confidence, rationale, topic_hint, model_label, verified_by_admin, flag_count
          FROM mcq_grade_keys
          WHERE question_hash IN (SELECT value FROM json_each(?))
        `).bind(JSON.stringify(group)).all();
        for (const row of (res.results || [])) {
          let correctHashes = [];
          try { correctHashes = JSON.parse(row.correct_option_hashes || '[]'); } catch {}
          if (Array.isArray(correctHashes) && correctHashes.length) {
            cachedMap.set(row.question_hash, {
              correctHashes,
              confidence: VALID_CONFIDENCE.has(row.confidence) ? row.confidence : 'high',
              rationale: String(row.rationale || ''),
              topicHint: String(row.topic_hint || ''),
              modelLabel: String(row.model_label || 'Cache'),
              verified: Boolean(row.verified_by_admin),
              flagCount: Number(row.flag_count || 0),
            });
          }
        }
      }
    }

    const hitHashesToBump = [];
    const resultsByIdx = new Map();
    const uncachedMcqs = [];

    for (const q of mcqItems) {
      const hit = q.questionHash ? cachedMap.get(q.questionHash) : null;
      // Ensure cached correct hash actually exists in this student's options
      const optHashSet = new Set(q.options.map((o) => o.hash));
      const matchingCorrect = hit ? hit.correctHashes.filter((h) => optHashSet.has(h)) : [];
      if (hit && matchingCorrect.length) {
        hitHashesToBump.push(q.questionHash);
        const scored = scoreMcqChoice(q.selectedHashes, matchingCorrect, q.multiSelect);
        resultsByIdx.set(q.idx, {
          idx: q.idx,
          number: q.number,
          kind: 'mcq',
          questionHash: q.questionHash,
          weight: q.weight,
          earnedPoints: Math.round(scored.fraction * q.weight * 100) / 100,
          status: scored.status,
          correctOptionHashes: matchingCorrect,
          selectedHashes: q.selectedHashes,
          confidence: hit.confidence,
          rationale: hit.rationale,
          topicHint: hit.topicHint,
          verified: hit.verified,
          source: 'cache',
          modelLabel: hit.modelLabel,
        });
      } else {
        uncachedMcqs.push(q);
      }
    }

    // 2. Parallel AI grading for ONLY uncached MCQs + optional written items
    let lastModelLabel = hitHashesToBump.length ? 'Instant Hash Cache' : '';
    const keysToPersist = [];

    const textOnlyUncached = uncachedMcqs.filter((q) => !q.images.length);
    const imageUncached = uncachedMcqs.filter((q) => q.images.length > 0);
    const mcqBatches = [
      ...chunkArray(textOnlyUncached, TEXT_MCQ_BATCH_SIZE),
      ...chunkArray(imageUncached, IMG_MCQ_BATCH_SIZE),
    ];
    const writtenBatches = chunkArray(writtenItems, WRITTEN_BATCH_SIZE);

    try {
      const [mcqBatchOutputs, writtenBatchOutputs] = await Promise.all([
        Promise.all(mcqBatches.map((batch) =>
          gradeMcqBatch({ batch, courseCode, courseTitle, referenceExcerpt, env, byokKey })
            .catch((err) => ({ byId: new Map(), modelLabel: '', error: err?.message || 'AI batch failed' }))
        )),
        Promise.all(writtenBatches.map((batch) =>
          gradeWrittenBatch({ batch, courseCode, courseTitle, referenceExcerpt, env, byokKey })
            .catch((err) => ({ byId: new Map(), modelLabel: '', error: err?.message || 'AI written batch failed' }))
        )),
      ]);

      // If EVERY AI batch failed and nothing was cached, surface a clean actionable error
      const totalAiBatches = mcqBatches.length + writtenBatches.length;
      const failedBatches = [...mcqBatchOutputs, ...writtenBatchOutputs].filter((b) => b.error);
      if (totalAiBatches > 0 && failedBatches.length === totalAiBatches && hitHashesToBump.length === 0) {
        return reply({ error: failedBatches[0].error || 'AI grading temporarily unavailable.' }, 502);
      }

      mcqBatches.forEach((batch, bi) => {
        const out = mcqBatchOutputs[bi];
        if (out?.modelLabel) lastModelLabel = out.modelLabel;
        for (const q of batch) {
          const row = out?.byId?.get(q.idx);
          const rawIdxs = Array.isArray(row?.correctIndexes)
            ? row.correctIndexes
            : (Number.isInteger(row?.correctIndex) ? [row.correctIndex] : []);
          const validIdxs = [...new Set(rawIdxs.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0 && n < q.options.length))];
          const correctHashes = validIdxs.map((i) => q.options[i].hash);
          const confidence = VALID_CONFIDENCE.has(String(row?.confidence || '').toLowerCase())
            ? String(row.confidence).toLowerCase()
            : (correctHashes.length ? 'medium' : 'low');
          const rationale = String(row?.rationale || '').trim().slice(0, 320);
          const topicHint = String(row?.topicHint || '').trim().slice(0, 90);
          const scored = scoreMcqChoice(q.selectedHashes, correctHashes, q.multiSelect);

          resultsByIdx.set(q.idx, {
            idx: q.idx,
            number: q.number,
            kind: 'mcq',
            questionHash: q.questionHash,
            weight: q.weight,
            earnedPoints: Math.round(scored.fraction * q.weight * 100) / 100,
            status: scored.status,
            correctOptionHashes: correctHashes,
            selectedHashes: q.selectedHashes,
            confidence,
            rationale,
            topicHint,
            verified: false,
            source: 'ai',
            modelLabel: out?.modelLabel || 'Gemini 4 Hydrogen',
          });

          if (q.questionHash && correctHashes.length) {
            keysToPersist.push({
              questionHash: q.questionHash,
              courseCode,
              correctHashes,
              confidence,
              rationale,
              topicHint,
              modelLabel: out?.modelLabel || 'Gemini 4 Hydrogen',
            });
          }
        }
      });

      writtenBatches.forEach((batch, bi) => {
        const out = writtenBatchOutputs[bi];
        if (out?.modelLabel) lastModelLabel = out.modelLabel;
        for (const q of batch) {
          const row = out?.byId?.get(q.idx);
          const hasAnswer = Boolean(q.studentAnswer && q.studentAnswer.trim().length > 0);
          const scorePct = !hasAnswer
            ? 0
            : Math.max(0, Math.min(100, Math.round(Number(row?.scorePct ?? 0))));
          const earned = Math.round((scorePct / 100) * q.weight * 100) / 100;
          const confidence = VALID_CONFIDENCE.has(String(row?.confidence || '').toLowerCase())
            ? String(row.confidence).toLowerCase()
            : 'medium';
          const status = !hasAnswer ? 'unanswered' : (scorePct >= 80 ? 'correct' : scorePct >= 45 ? 'partial' : 'wrong');
          resultsByIdx.set(q.idx, {
            idx: q.idx,
            number: q.number,
            kind: 'written',
            questionHash: '',
            weight: q.weight,
            earnedPoints: earned,
            scorePct,
            status,
            confidence,
            rationale: String(row?.rationale || (!hasAnswer ? 'No written response submitted.' : '')).trim().slice(0, 320),
            topicHint: String(row?.topicHint || '').trim().slice(0, 90),
            verified: false,
            source: 'ai',
            modelLabel: out?.modelLabel || 'Gemini 4 Hydrogen',
          });
        }
      });
    } catch (err) {
      return reply({ error: err?.message || 'Receipt grading failed.' }, 502);
    }

    // Persist ONLY copyright-safe hashed keys & hit increments in background
    const persistWork = (async () => {
      for (const k of keysToPersist) {
        await db.prepare(`
          INSERT INTO mcq_grade_keys(question_hash, course_code, correct_option_hashes, confidence, rationale, topic_hint, model_label, verified_by_admin, flag_count, hits, created_at, updated_at)
          VALUES(?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?)
          ON CONFLICT(question_hash) DO UPDATE SET
            hits = mcq_grade_keys.hits + 1,
            updated_at = excluded.updated_at
        `).bind(
          k.questionHash, k.courseCode, JSON.stringify(k.correctHashes),
          k.confidence, k.rationale, k.topicHint, k.modelLabel, now, now
        ).run().catch(() => {});
      }
      if (hitHashesToBump.length) {
        for (const group of chunkArray(hitHashesToBump, 40)) {
          await db.prepare(
            'UPDATE mcq_grade_keys SET hits = hits + 1 WHERE question_hash IN (SELECT value FROM json_each(?))'
          ).bind(JSON.stringify(group)).run().catch(() => {});
        }
      }
    })();
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(persistWork);
    else await persistWork;

    // Assemble ordered results & totals
    const orderedResults = items
      .map((it) => resultsByIdx.get(it.idx))
      .filter(Boolean);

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
    let cachedCount = 0;
    let aiGradedCount = 0;
    let verifiedCount = 0;

    for (const r of orderedResults) {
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
      if (r.source === 'cache') cachedCount += 1;
      else aiGradedCount += 1;
      if (r.verified) verifiedCount += 1;
    }

    const pct = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 1000) / 10 : 0;
    const mcqPct = mcqTotal > 0 ? Math.round((mcqEarned / mcqTotal) * 1000) / 10 : null;
    const writtenPct = writtenTotal > 0 ? Math.round((writtenEarned / writtenTotal) * 1000) / 10 : null;

    // Conservative–optimistic band if any items are medium/low confidence
    const uncWeight = orderedResults
      .filter((r) => r.confidence !== 'high' && r.status !== 'unanswered')
      .reduce((s, r) => s + r.weight, 0);
    const minPct = totalPoints > 0 ? Math.max(0, Math.round(((earnedPoints - uncWeight * 0.5) / totalPoints) * 1000) / 10) : 0;
    const maxPct = totalPoints > 0 ? Math.min(100, Math.round(((earnedPoints + uncWeight * 0.5) / totalPoints) * 1000) / 10) : 0;

    return reply({
      ok: true,
      unofficialNotice: 'Unofficial AI grade estimate for personal post-exam review only — not an official BI/WISEflow grade.',
      summary: {
        courseCode,
        courseTitle,
        scale: scaleKey,
        earnedPoints: Math.round(earnedPoints * 100) / 100,
        totalPoints: Math.round(totalPoints * 100) / 100,
        pct,
        ectsGrade: computeEctsGrade(pct, scaleKey),
        minPct,
        maxPct,
        minGrade: computeEctsGrade(minPct, scaleKey),
        maxGrade: computeEctsGrade(maxPct, scaleKey),
        mcqEarned: Math.round(mcqEarned * 100) / 100,
        mcqTotal: Math.round(mcqTotal * 100) / 100,
        mcqPct,
        mcqGrade: mcqPct !== null ? computeEctsGrade(mcqPct, scaleKey) : null,
        writtenEarned: Math.round(writtenEarned * 100) / 100,
        writtenTotal: Math.round(writtenTotal * 100) / 100,
        writtenPct,
        writtenCount: writtenItems.length,
        totalItems: orderedResults.length,
        correctCount,
        partialCount,
        wrongCount,
        unansweredCount,
        uncertainCount,
        cachedCount,
        aiGradedCount,
        verifiedCount,
        modelLabel: lastModelLabel || 'Instant Hash Cache',
        elapsedMs: Math.max(1, Date.now() - t0),
      },
      results: orderedResults,
    });
  }

  return reply({ error: 'Not found.' }, 404);
}
