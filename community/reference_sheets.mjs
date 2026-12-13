// Deduplicated Community Reference Sheets & Opt-In Original Synthetic Study Set Pipeline.
// Legal & copyright safety:
// - Requires explicit user attestation (`attestedOriginal === true`) confirming submissions contain
//   ONLY the user's own original notes/questions or public course syllabus/topic headings.
// - Rejects known third-party document dumps/watermarks (Studocu, CourseHero, Chegg, publisher PDFs).
// - Strictly deduplicates reference sheets by canonical `course_key` (PRIMARY KEY) and contributions
//   by `(course_key, input_hash)` so concurrent or repeated requests never create duplicates.
// - Admin review & Gemini 4 Hydrogen synthesis produces 100% original synthetic practice questions
//   with automated schema validation before publication to the shared community library.

import { callGemini, detectStudyDiscipline } from './ai.mjs';
import { isNonCourseShell, cleanDisplayCourseTitle } from './courses.mjs';
import { recordSheetPublishedLineage } from './lineage.mjs';

const VALID_COURSE_KEY = /^[A-Z0-9][A-Z0-9_-]{1,47}$/;
const MAX_DAILY_NEW_SHEETS = 3;
const GENERATING_LOCK_MS = 180_000;

const THIRD_PARTY_WATERMARK_RE = /\b(studocu|lOMoARcPSD|coursehero|course\s*hero|chegg\.com|downloaded\s+by\s+[^\n]{2,60}\(|all\s+rights\s+reserved\s+©\s*(pearson|mcgraw|wiley|cengage|elsevier|bi\s+norwegian))\b/i;

export function hasThirdPartyWatermark(text) {
  if (typeof text !== 'string' || !text) return false;
  return THIRD_PARTY_WATERMARK_RE.test(text);
}

/**
 * Transformative copyright-safe topic extractor:
 * When pasted syllabus notes happen to include a third-party footer/header watermark
 * (e.g. "Downloaded by...", Studocu/publisher citation), discard ALL verbatim prose and
 * watermarks and extract ONLY short, non-copyrightable factual topic headings (2–8 words)
 * so original study materials can be authored from scratch without storing third-party text.
 */
export function extractSafeTopicOutline(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return [];
  const seen = new Set();
  const out = [];
  const lines = rawText.split(/[\r\n]+|(?:\s*[;•·]\s*)/);
  for (const rawLine of lines) {
    let line = String(rawLine || '').trim();
    if (!line || line.length < 3) continue;
    if (THIRD_PARTY_WATERMARK_RE.test(line)) continue;
    if (/(https?:\/\/|www\.|@\S+|\bisbn\b|copyright|\b©\b|all\s+rights\s+reserved|page\s+\d+\s+of\s+\d+|downloaded\s+by)/i.test(line)) continue;
    // Strip common syllabus heading prefixes ("Week 1:", "Chapter 3 -", "1.2 ", "# ")
    line = line
      .replace(/^#+\s*/, '')
      .replace(/^(?:week|uke|module|modul|lecture|forelesning|chapter|kapittel|topic|tema|unit|del|part)\s*\d+[a-z]?\s*[:.\-–—]\s*/i, '')
      .replace(/^\d+(?:\.\d+)*\s*[):.\-–—]?\s+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (line.length < 3 || line.length > 72) continue;
    // Reject long prose sentences; keep only short factual topic headings (<= 8 words, no multi-sentence prose)
    if (/[?!]/.test(line) || /\.\s+[A-ZÆØÅ]/.test(line)) continue;
    const words = line.split(/\s+/).filter(Boolean);
    if (words.length < 1 || words.length > 8) continue;
    if (!/[A-Za-zÆØÅæøå]{2}/.test(line)) continue;
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
    if (out.length >= 20) break;
  }
  return out;
}

export function normalizeCourseCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9ÆØÅ]/g, '')
    .slice(0, 16);
}

export function buildCanonicalCourseKey(rawKey, school, code) {
  const cleanedRaw = String(rawKey || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (VALID_COURSE_KEY.test(cleanedRaw)) return cleanedRaw;
  const normCode = normalizeCourseCode(code).replace(/Æ/g, 'AE').replace(/Ø/g, 'O').replace(/Å/g, 'AA');
  if (!normCode) return '';
  const schoolSlug = String(school || '')
    .trim()
    .toUpperCase()
    .replace(/Æ/g, 'AE')
    .replace(/Ø/g, 'O')
    .replace(/Å/g, 'AA')
    .replace(/\b(OSLO|UNIVERSITY|UNIVERSITETET|I|AV|OF|BUSINESS|SCHOOL|NORWEGIAN|HANDELSHOY?SKOLEN)\b/g, ' ')
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 10);
  if (!schoolSlug || schoolSlug === 'BI') return normCode;
  return `${schoolSlug}-${normCode}`.slice(0, 48);
}

function cleanTopicsList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const t = String(typeof item === 'string' ? item : item?.title || item?.name || '').trim().replace(/\s+/g, ' ').slice(0, 140);
    if (!t || t.length < 2) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= 24) break;
  }
  return out;
}

export function validateSyntheticQuestions(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const raw of rawList.slice(0, 24)) {
    if (!raw || typeof raw !== 'object') continue;
    const promptMarkdown = String(raw.promptMarkdown || raw.prompt || '').trim().slice(0, 1400);
    const solutionMarkdown = String(raw.solutionMarkdown || raw.solution || '').trim().slice(0, 2200);
    if (promptMarkdown.length < 15 || solutionMarkdown.length < 15) continue;
    if (hasThirdPartyWatermark(promptMarkdown) || hasThirdPartyWatermark(solutionMarkdown)) continue;

    const rawOptions = Array.isArray(raw.options)
      ? raw.options.slice(0, 5).map((o) => String(o || '').trim().slice(0, 260)).filter(Boolean)
      : [];
    const ansIdx = Number(raw.answerIndex);
    const isMcq = rawOptions.length >= 2 && Number.isInteger(ansIdx) && ansIdx >= 0 && ansIdx < rawOptions.length;

    const wfFields = Array.isArray(raw.wiseflowFields)
      ? raw.wiseflowFields
          .slice(0, 10)
          .filter((f) => f && typeof f === 'object' && typeof f.label === 'string' && f.label.trim() && Number.isFinite(Number(f.expected)))
          .map((f, idx) => ({
            id: String(f.id || `f${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || `f${idx + 1}`,
            label: String(f.label).trim().slice(0, 120),
            type: 'number',
            expected: Number(f.expected),
            points: Math.max(1, Math.min(20, Number(f.points) || 2)),
            ...(typeof f.unit === 'string' && f.unit.trim() ? { unit: f.unit.trim().slice(0, 24) } : {}),
          }))
      : [];

    const rubricChecks = Array.isArray(raw.rubricChecks)
      ? raw.rubricChecks.slice(0, 5).map((c) => String(c || '').trim().slice(0, 180)).filter(Boolean)
      : [];

    const diff = [1, 2, 3].includes(Number(raw.difficulty)) ? Number(raw.difficulty) : 2;
    const question = {
      title: String(raw.title || `Practice Question ${out.length + 1}`).trim().slice(0, 110),
      kind: isMcq ? 'mcq' : wfFields.length ? 'calculation' : (raw.kind === 'calculation' ? 'calculation' : 'written'),
      difficulty: diff,
      topic: String(raw.topic || 'Core Concepts').trim().slice(0, 80),
      promptMarkdown,
      ...(isMcq ? { options: rawOptions, answerIndex: ansIdx } : {}),
      ...(wfFields.length ? { wiseflowFields: wfFields } : {}),
      ...(rubricChecks.length ? { rubricChecks } : {}),
      hint: String(raw.hint || '').trim().slice(0, 360),
      solutionMarkdown,
      origin: 'synthetic_drill',
    };
    if (!hasThirdPartyWatermark(JSON.stringify(question))) out.push(question);
  }
  return out;
}

export function scoreSyntheticQuality(questions) {
  if (!Array.isArray(questions) || !questions.length) return { score: 0, notes: 'No valid questions passed validation.' };
  const count = questions.length;
  const withHints = questions.filter((q) => q.hint && q.hint.length >= 10).length;
  const withRichSol = questions.filter((q) => q.solutionMarkdown.length >= 80).length;
  const topics = new Set(questions.map((q) => q.topic.toLowerCase()));
  const kinds = new Set(questions.map((q) => q.kind));
  let score = 0;
  score += Math.min(35, Math.round((count / 10) * 35));
  score += Math.min(20, Math.round((withHints / count) * 20));
  score += Math.min(25, Math.round((withRichSol / count) * 25));
  score += Math.min(12, topics.size * 4);
  score += kinds.size >= 2 ? 8 : 4;
  score = Math.max(0, Math.min(100, score));
  const notes = `${count} validated original Qs · ${topics.size} topic(s) · ${withHints}/${count} hints · ${withRichSol}/${count} worked solutions`;
  return { score, notes };
}

function serializeSheetRow(row, includeMarkdown = false) {
  if (!row) return null;
  let topics = [];
  try { topics = JSON.parse(row.topics_json || '[]'); } catch {}
  return {
    courseKey: row.course_key,
    school: row.school || '',
    code: row.code || '',
    title: row.title || '',
    language: row.language || 'en',
    topicCount: Number(row.topic_count || topics.length || 0),
    topics: Array.isArray(topics) ? topics : [],
    status: row.status || 'ready',
    modelLabel: row.model_label || '',
    sourceSummary: row.source_attestation || '',
    requestCount: Number(row.request_count || 1),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
    ...(includeMarkdown ? { markdown: row.markdown || '' } : {}),
  };
}

function parseJsonLoose(raw) {
  const txt = String(raw || '').trim();
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return JSON.parse(fenced ? fenced[1].trim() : txt);
}

const LEGAL_REGULATORY_RE = /\b(?:eiendomsmegl\w*|forretningsjus|skatterett|avgiftsrett|revisjon\w*|revisorloven|regnskapsrett|rettslære|rettsvitenskap|selskapsrett|arbeidsrett|avtalerett|kjøpsrett|kontraktsrett|erstatningsrett|forvaltningsrett|strafferett|panterett|konkursrett|tingsrett|obligasjonsrett|skatteloven|merverdiavgiftsloven|hvitvaskingsloven|eiendomsmeglingsloven|avhendingslov\w*|bustadoppføring\w*|juridisk\s+metode|praktikum|auditing|tax\s+law|business\s+law|commercial\s+law|corporate\s+law)\b/i;

function classifyReferenceSheetDomain({ code = '', title = '', topics = [], syllabusNotes = '', sourceSummary = '' }) {
  const topicText = Array.isArray(topics) ? topics.join(' ') : '';
  const combined = `${code} ${title} ${topicText} ${syllabusNotes} ${sourceSummary}`;
  const discipline = detectStudyDiscipline({
    code,
    course: title,
    context: `${topicText}\n${syllabusNotes}\n${sourceSummary}`.slice(0, 4_000),
  });
  const isLegalRegulatory = discipline === 'law'
    || discipline === 'eiendomsmegling'
    || LEGAL_REGULATORY_RE.test(combined);
  return { discipline, isLegalRegulatory };
}

export function buildReferenceSheetSystemPrompt({ code, title, topics = [], syllabusNotes = '', language = 'en' }) {
  const isNo = language === 'nb';
  const { discipline, isLegalRegulatory } = classifyReferenceSheetDomain({ code, title, topics, syllabusNotes });

  if (isLegalRegulatory) {
    const sampleCitations = discipline === 'eiendomsmegling'
      ? 'emgl. § 6-3, emgl. § 6-7, emgf. § 6-3, avhl. § 3-9, buofl. § 25, esl., brl., tingl.'
      : 'emgl. § 6-7, avhl. § 3-9, avtl. § 36, asl. § 3-4, aml. § 15-7, sktl. § 5-1, rskl. § 4-1, revl. § 9-4';
    return [
      'You are Study-OS Academic Legal & Regulatory Reference Sheet Architect.',
      'Generate a crisp, high-yield, 100% original university exam reference sheet in clean GitHub-Flavored Markdown tailored for Norwegian law, real estate brokerage (eiendomsmegling), business law, tax law (skatterett), or auditing (revisjon).',
      'Do NOT force KaTeX math formulas — only use $...$ if a topic genuinely requires a numeric calculation (e.g. prisavslag, skatteberegning, erstatningsutmåling, vesentlighetsgrense).',
      `Use standard Norwegian short statutory citations (${sampleCitations}) specifying § and ledd where relevant. NEVER fabricate verbatim statutory quotes or reproduce copyrighted textbook/third-party PDF text; write original explanations, vilkår checklists, and brand-new praktikum mini-cases.`,
      isNo
        ? 'Write the entire reference sheet in natural, precise academic Norwegian Bokmål (using standard Norwegian legal terminology).'
        : 'Write the entire reference sheet in crisp academic English while preserving standard Norwegian statute short forms and legal terms (lovhjemmel, vilkår, subsumsjon) clearly.',
      'Follow this exact structure:',
      `1. # ${code} — ${title} (${isNo ? 'Juridisk referanseark' : 'Legal & Regulatory Reference Sheet'})`,
      `2. ## ${isNo ? 'Emneoversikt' : 'Course Index'} — a clean Markdown table with columns | # | ${isNo ? 'Tema / Rettsområde' : 'Topic / Legal Area'} | ${isNo ? 'Sentrale paragrafer & vilkår' : 'Key Statutes & Conditions'} | covering every main topic.`,
      '3. One ## Topic N: ... section per major topic containing:',
      '   - **Rettsgrunnlag & sentrale paragrafer** (exact short citations + core rule)',
      '   - **Vilkår-sjekkliste** (clear cumulative vs. alternative statutory conditions and key exceptions)',
      '   - **Sentrale rettskilder & Høyesterettspraksis** (landmark principles, forarbeider, or supervisory standards)',
      '   - **Kompakt praktikum-eksempel** (brand-new mini-case walked through Problemstilling -> Lovhjemmel -> Vilkår -> Subsumsjon -> Konklusjon)',
      '   - **1 praktikum-eksamensfelle** (classic exam trap students miss on legal case exams).',
      '   - When a legal test has branching conditions, deadlines, or priority hierarchies from the curriculum, include a compact ```mermaid flowchart LR``` decision tree or structured matrix so the rule is visually scannable at exam speed.',
      `4. ## ${isNo ? 'Eksamensstrategi & praktikum-feller' : 'Exam Strategy & Praktikum Pitfalls'} — high-yield Juridisk Metode checklist.`,
      `5. ## ${isNo ? 'Hurtigoversikt: Paragrafer, vilkår & rettskilder' : 'Quick Statute, Vilkår & Case-Law Cheat Sheet'} — compact summary table.`,
      'Output ONLY raw Markdown (no outer ```markdown fence, no raw HTML/scripts).',
    ].join('\n');
  }

  return [
    'You are Study-OS Academic Reference Sheet Architect.',
    'Generate a crisp, high-yield, 100% original university exam reference sheet in clean GitHub-Flavored Markdown with KaTeX math ($...$ inline, $$...$$ display).',
    'Never reproduce copyrighted textbook text or third-party PDFs; write original clear explanations, formulas, intuition, and fresh mini-examples with newly invented numbers.',
    isNo
      ? 'Write the entire reference sheet in natural, academic Norwegian Bokmål (keep standard international acronyms/formulas clear).'
      : 'Write the entire reference sheet in crisp, clear academic English.',
    'Follow this exact structure:',
    `1. # ${code} — ${title} (${isNo ? 'Referanseark' : 'Reference Sheet'})`,
    `2. ## ${isNo ? 'Emneoversikt' : 'Course Index'} — a clean Markdown table with columns | # | ${isNo ? 'Tema' : 'Topic'} | ${isNo ? 'Nøkkelbegreper & formler' : 'Core Concepts & Formulas'} | covering every main topic.`,
    '3. One ## Topic N: ... section per major topic containing: Core intuition (2-3 crisp bullets), Key formulas/rules in KaTeX, Canonical Curriculum Models/Figures (explicitly preserve textbook/lecture frameworks, axes, quadrants, and decision criteria rather than flattening them into vague prose — emit compact ```mermaid flowchart LR``` diagrams or 2×2 comparison tables whenever a visual model clarifies the exam contrast), a compact Original Mini-Example with fresh numbers & step-by-step check, and 1 Exam Pitfall.',
    `4. ## ${isNo ? 'Eksamensstrategi & vanlige feller' : 'Exam Strategy & Common Pitfalls'} — high-yield exam checklist.`,
    `5. ## ${isNo ? 'Hurtigoversikt: Formler & begreper' : 'Quick Formula & Concept Cheat Sheet'} — compact summary table.`,
    'Output ONLY raw Markdown (no outer ```markdown fence, no raw HTML/scripts).',
  ].join('\n');
}

export function buildSyntheticQuestionsSystemPrompt({ code, title, language = 'en', sourceSummary = '' }) {
  const isNo = language === 'nb';
  const { discipline, isLegalRegulatory } = classifyReferenceSheetDomain({ code, title, sourceSummary });

  if (isLegalRegulatory) {
    const sampleCitations = discipline === 'eiendomsmegling'
      ? 'emgl. § 6-7, emgf. § 6-3, avhl. § 3-9, buofl. § 25, esl., tingl.'
      : 'emgl. § 6-7, avhl. § 3-9, avtl. § 36, asl. § 3-4, aml. § 15-7, sktl. § 5-1, revl. § 9-4';
    return [
      'You are Study-OS Synthetic Legal & Regulatory Exam Question Architect.',
      'Given a student-submitted topic outline or study draft, synthesize 8 to 12 100% ORIGINAL Norwegian legal / praktikum practice questions (brand-new parties, facts, and disputes, zero verbatim copying).',
      isNo ? 'Write questions, options, hints, rubric checks, and solutions in natural academic Norwegian Bokmål.' : 'Write in clear academic English while keeping standard Norwegian statutory short forms exact.',
      'Return ONLY valid JSON: { "questions": [ { "title": "...", "kind": "mcq"|"written", "difficulty": 1|2|3, "topic": "...", "promptMarkdown": "...", "options": ["...","...","...","..."] (only for mcq), "answerIndex": 0..3 (only for mcq), "rubricChecks": ["...","..."] (for written praktikum), "hint": "...", "solutionMarkdown": "..." } ] }.',
      `Include a mix of statutory/rettskilder MCQs (4 unambiguous options) and realistic written praktikum cases. Cite standard Norwegian short citations (${sampleCitations}), walk solutions through Norwegian Juridisk Metode (Problemstilling -> Lovhjemmel -> Vilkår -> Subsumsjon -> Konklusjon), include vilkår & praktikum exam traps in rubricChecks, and NEVER force KaTeX math formulas or fabricate verbatim statutory quotes.`,
    ].join('\n');
  }

  return [
    'You are Study-OS Synthetic Exam Question Architect.',
    'Given a student-submitted topic outline or study draft, synthesize 8 to 12 100% ORIGINAL university practice questions (brand-new scenarios, freshly invented numbers, verified step-by-step solutions, and zero verbatim copying).',
    isNo ? 'Write questions, options, hints, and solutions in natural academic Norwegian Bokmål.' : 'Write in clear academic English.',
    'Return ONLY valid JSON: { "questions": [ { "title": "...", "kind": "mcq"|"calculation"|"written", "difficulty": 1|2|3, "topic": "...", "promptMarkdown": "...", "options": ["...","...","...","..."] (only for mcq), "answerIndex": 0..3 (only for mcq), "wiseflowFields": [{"id":"f1","label":"...","expected":123.45,"points":2,"unit":"NOK"}] (optional for numeric calculation Qs), "rubricChecks": ["...","..."] (for written/calc), "hint": "...", "solutionMarkdown": "..." } ] }.',
    'Include a mix of conceptual MCQs (4 options, unambiguous single answer) and applied calculation/written problems with worked KaTeX solutions.',
  ].join('\n');
}

async function generateReferenceSheetMarkdown(env, { code, school, title, topics, syllabusNotes, language, examBlueprint = null, examFormat = null, privateOnly = false }) {
  const apiKey = typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  if (apiKey.length <= 10) {
    throw new Error('AI reference sheet generator is not configured on this server yet.');
  }
  const sys = buildReferenceSheetSystemPrompt({ code, title, topics, syllabusNotes, language });

  const topicBlock = topics.length
    ? `Course syllabus/module topics:\n${topics.map((t, i) => `${i + 1}. ${t}`).join('\n')}`
    : 'No explicit module list provided — infer the standard Nordic/European university curriculum topics for this course code and title.';
  const bpLines = [];
  if (examFormat?.shortLabel) bpLines.push(`Official exam format: ${examFormat.shortLabel}`);
  if (examBlueprint && typeof examBlueprint === 'object') {
    if (Number(examBlueprint.durationMin) > 0) bpLines.push(`Duration: ${Math.round(Number(examBlueprint.durationMin))} min`);
    if (Number.isFinite(Number(examBlueprint.mcqPct)) && Number.isFinite(Number(examBlueprint.writtenPct))) {
      bpLines.push(`Question mix: ${Math.round(Number(examBlueprint.mcqPct))}% MCQ / ${Math.round(Number(examBlueprint.writtenPct))}% written`);
    }
    const weighted = Array.isArray(examBlueprint.topics) ? examBlueprint.topics.filter((t) => t && t.name).slice(0, 10) : [];
    if (weighted.length) {
      bpLines.push(`Real past-exam topic weights: ${weighted.map((t) => `${t.name} (${Math.round(Number(t.weightPct) || 0)}%)`).join(', ')}`);
    }
  }
  const bpBlock = bpLines.length
    ? `\nEXAM WEIGHTING & FORMAT (calibrate section depth & worked examples to these real exam weights):\n${bpLines.join('\n')}`
    : '';
  const notesLimit = privateOnly ? 12000 : 2200;
  const notesBlock = syllabusNotes
    ? `\n${privateOnly ? 'Private student-uploaded curriculum/book excerpt (synthesize into original study notes & formulas, never copy verbatim paragraphs):' : 'Additional student-provided topic outline / learning objectives:'}\n${syllabusNotes.slice(0, notesLimit)}`
    : '';
  const userPrompt = `Course: ${code} — ${title}${school ? ` (${school})` : ''}\n${topicBlock}${bpBlock}${notesBlock}\n\nProduce a thorough, exam-ready Study-OS reference sheet now.`;

  const result = await callGemini(apiKey, sys, '', [], userPrompt, {
    modelId: 'gemini-4-hydrogen',
    thinking: 'low',
    temperature: 0.25,
    maxOutputTokens: 4096,
  });

  const md = String(result.reply || '')
    .replace(/^```(?:markdown|md)?\s*\n?/i, '')
    .replace(/\n?```\s*$/i, '')
    .trim();
  if (md.length < 300) {
    throw new Error('Generated reference sheet was too short. Please try again.');
  }
  if (!privateOnly && hasThirdPartyWatermark(md)) {
    throw new Error('Generated output contained a third-party watermark. Retry with clean course topics.');
  }
  return { markdown: md.slice(0, 65_000), modelLabel: result.modelLabel || 'Gemini 4 Hydrogen' };
}

async function synthesizeOriginalQuestions(env, { code, school, title, language, sourceSummary }) {
  const apiKey = typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  if (apiKey.length <= 10) {
    throw new Error('AI synthesis engine is not configured on this server yet.');
  }
  const sys = buildSyntheticQuestionsSystemPrompt({ code, title, language, sourceSummary });

  const userPrompt = `Course: ${code} — ${title}${school ? ` (${school})` : ''}\nSource topics & learning objectives:\n${sourceSummary.slice(0, 6000)}\n\nSynthesize 10 high-quality, completely original practice questions as strict JSON.`;
  const result = await callGemini(apiKey, sys, '', [], userPrompt, {
    modelId: 'gemini-4-hydrogen',
    thinking: 'low',
    temperature: 0.35,
    maxOutputTokens: 4096,
    jsonMode: true,
  });
  const parsed = parseJsonLoose(result.reply);
  const questions = validateSyntheticQuestions(parsed?.questions || parsed);
  if (questions.length < 3) {
    throw new Error('Synthesis produced too few valid questions — retry or edit outline.');
  }
  return { questions, modelLabel: result.modelLabel || 'Gemini 4 Hydrogen' };
}

export async function handlePublicReferenceSheets({ path, request, db, reply }) {
  if (request.method !== 'GET') return reply({ error: 'Method not allowed.' }, 405);

  if (path === '/reference-sheets') {
    const res = await db.prepare(`
      SELECT course_key, school, code, title, language, topics_json, topic_count, status, model_label, source_attestation, request_count, created_at, updated_at
      FROM community_reference_sheets
      WHERE status IN ('ready', 'verified')
      ORDER BY CASE status WHEN 'verified' THEN 0 ELSE 1 END, request_count DESC, updated_at DESC
      LIMIT 120
    `).all();
    return reply({
      sheets: (res.results || []).map((r) => serializeSheetRow(r, false)),
    });
  }

  if (path.startsWith('/reference-sheets/')) {
    const rawKey = decodeURIComponent(path.slice('/reference-sheets/'.length)).trim().toUpperCase();
    if (!VALID_COURSE_KEY.test(rawKey)) return reply({ error: 'Invalid course key.' }, 400);
    const row = await db.prepare(`
      SELECT course_key, school, code, title, language, markdown, topics_json, topic_count, status, model_label, source_attestation, request_count, created_at, updated_at
      FROM community_reference_sheets
      WHERE course_key = ?
    `).bind(rawKey).first();
    if (!row) return reply({ error: 'Reference sheet not found.' }, 404);
    if (row.status === 'generating') return reply({ ok: true, status: 'generating', courseKey: row.course_key }, 202);
    if (row.status === 'failed') return reply({ error: 'Reference sheet generation failed previously.' }, 404);
    return reply({ ok: true, sheet: serializeSheetRow(row, true) });
  }

  if (path === '/contributions/approved') {
    const res = await db.prepare(`
      SELECT id, course_key, school, code, course_title, title, language, synthesized_json, payload_json, quality_score, submitter_name, updated_at
      FROM community_contributions
      WHERE status = 'approved'
      ORDER BY quality_score DESC, updated_at DESC
      LIMIT 80
    `).all();
    const sets = [];
    for (const row of res.results || []) {
      let questions = [];
      try {
        const syn = row.synthesized_json ? JSON.parse(row.synthesized_json) : null;
        const pay = row.payload_json ? JSON.parse(row.payload_json) : null;
        questions = validateSyntheticQuestions(syn?.questions || pay?.questions || []);
      } catch {}
      if (!questions.length) continue;
      sets.push({
        id: row.id,
        courseKey: row.course_key,
        school: row.school || '',
        code: row.code || '',
        courseTitle: row.course_title || '',
        title: row.title,
        language: row.language || 'en',
        qualityScore: Number(row.quality_score || 0),
        contributor: row.submitter_name || 'Community',
        questionCount: questions.length,
        questions,
        updatedAt: Number(row.updated_at || 0),
      });
    }
    return reply({ sets });
  }

  return reply({ error: 'Not found.' }, 404);
}

export async function handleAuthedReferenceSheets({ path, request, db, env, me, isAdmin, now, data, digest, reply }) {
  // 1. Deduplicated On-Demand Reference Sheet Generation (+ Private Mode for Student Curriculum Books / PDFs)
  if (path === '/reference-sheets/generate' && request.method === 'POST') {
    const privateOnly = data?.privateOnly === true;
    if (!privateOnly && data?.attestedOriginal !== true) {
      return reply({ error: 'Please confirm the checkbox that you are only submitting public course topics or your own notes (no copyrighted third-party PDFs).' }, 400);
    }
    const rawCode = String(data.code || '').trim();
    const school = String(data.school || me.school || '').trim().slice(0, 64);
    const rawTitle = String(data.title || '').trim();
    const title = cleanDisplayCourseTitle(rawTitle, rawCode).slice(0, 140);
    const code = normalizeCourseCode(rawCode);
    const courseKey = buildCanonicalCourseKey(data.courseKey, school, code);

    if (!code || !courseKey || title.length < 3 || isNonCourseShell(code, title)) {
      return reply({ error: 'Please provide a real course code and title (degree program shells are not supported).' }, 400);
    }
    if (!privateOnly && hasThirdPartyWatermark(title)) {
      return reply({ error: 'Use only the official course code and title (no third-party site names or watermarks).' }, 400);
    }
    const rawSyllabusNotes = String(data.syllabusNotes || '').trim().slice(0, privateOnly ? 12_500 : 2600);
    const notesHaveWatermark = !privateOnly && hasThirdPartyWatermark(rawSyllabusNotes);
    // Transformative safeguard: if pasted syllabus notes contain third-party watermarks,
    // discard ALL verbatim text and extract ONLY short non-copyrightable factual topic headings.
    const extractedFromNotes = notesHaveWatermark ? extractSafeTopicOutline(rawSyllabusNotes) : [];
    const syllabusNotes = notesHaveWatermark ? '' : rawSyllabusNotes;
    const sourceAttestation = privateOnly ? 'private_study_pdf' : (notesHaveWatermark ? 'extracted_topics_only' : 'syllabus_outline');
    const language = data.language === 'nb' || data.language === 'no' ? 'nb' : 'en';
    const topics = cleanTopicsList([...(Array.isArray(data.topics) ? data.topics : []), ...extractedFromNotes]);
    if (notesHaveWatermark && !topics.length) {
      return reply({ error: 'Could not extract course topics from that text. Share a short list of course topics or syllabus headings instead.' }, 400);
    }

    // Pull synced topics, exam_blueprint_json & exam_format_json from community_courses when available
    let finalTopics = topics;
    let examBlueprint = null;
    let examFormat = null;
    const cc = await db.prepare(
      'SELECT topics_json, exam_blueprint_json, exam_format_json FROM community_courses WHERE course_key = ?'
    ).bind(courseKey).first().catch(() => null);
    if (cc) {
      if (!finalTopics.length && cc.topics_json) {
        try { finalTopics = cleanTopicsList(JSON.parse(cc.topics_json)); } catch {}
      }
      if (cc.exam_blueprint_json) {
        try { examBlueprint = JSON.parse(cc.exam_blueprint_json); } catch {}
      }
      if (cc.exam_format_json) {
        try { examFormat = JSON.parse(cc.exam_format_json); } catch {}
      }
    }

    // Private study mode (Åndsverkloven § 26): generates a private Reference Sheet from the student's
    // own dropped curriculum book / lecture PDF without writing any copyrighted text to public D1.
    if (privateOnly) {
      try {
        const generated = await generateReferenceSheetMarkdown(env, {
          code,
          school,
          title,
          topics: finalTopics,
          syllabusNotes,
          language,
          examBlueprint,
          examFormat,
          privateOnly: true,
        });
        return reply({
          ok: true,
          privateOnly: true,
          deduplicated: false,
          sheet: {
            id: `priv-${courseKey.toLowerCase()}-${now}`,
            courseKey,
            school,
            code,
            title,
            language,
            topics: finalTopics,
            markdown: generated.markdown,
            modelLabel: generated.modelLabel,
            sourceSummary: [
              finalTopics.length ? `${finalTopics.length} syllabus topics` : '',
              examBlueprint ? 'exam blueprint' : '',
              examFormat ? 'exam format' : '',
              syllabusNotes ? 'user syllabus notes' : '',
            ].filter(Boolean).join(' + ') || 'Custom course prompt',
            status: 'private',
            createdAt: now,
            updatedAt: Date.now(),
          },
        });
      } catch (err) {
        return reply({ error: err?.message || 'Could not generate private reference sheet right now. Please try again.' }, 502);
      }
    }

    // Check existing sheet first — STRICT ZERO-DUPLICATE GUARANTEE!
    const existing = await db.prepare(`
      SELECT course_key, school, code, title, language, markdown, topics_json, topic_count, status, model_label, source_attestation, request_count, created_at, updated_at
      FROM community_reference_sheets
      WHERE course_key = ?
    `).bind(courseKey).first();

    if (existing && (existing.status === 'ready' || existing.status === 'verified') && !data.forceRegenerate) {
      await db.prepare('UPDATE community_reference_sheets SET request_count = request_count + 1 WHERE course_key = ?')
        .bind(courseKey).run().catch(() => {});
      return reply({
        ok: true,
        deduplicated: true,
        sheet: serializeSheetRow({ ...existing, request_count: Number(existing.request_count || 1) + 1 }, true),
      });
    }

    if (existing && existing.status === 'generating' && (now - Number(existing.updated_at || 0)) < GENERATING_LOCK_MS) {
      return reply({
        ok: true,
        status: 'generating',
        deduplicated: true,
        courseKey,
        message: 'A reference sheet for this course is already being generated — check back in ~30 seconds.',
      }, 202);
    }

    // Per-user daily creation rate limit (non-admin: 3 new sheets / 24h)
    if (!isAdmin) {
      const recent = await db.prepare(`
        SELECT COUNT(*) AS cnt FROM community_reference_sheets
        WHERE requested_by = ? AND created_at > ?
      `).bind(me.id, now - 86_400_000).first();
      if (Number(recent?.cnt || 0) >= MAX_DAILY_NEW_SHEETS) {
        return reply({ error: `You can generate up to ${MAX_DAILY_NEW_SHEETS} new community reference sheets per 24 hours.` }, 429);
      }
    }

    // Claim generation lock atomically
    await db.prepare(`
      INSERT INTO community_reference_sheets
        (course_key, school, code, title, language, markdown, topics_json, topic_count, status, model_label, source_attestation, requested_by, request_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, '', ?, ?, 'generating', '', ?, ?, 1, ?, ?)
      ON CONFLICT(course_key) DO UPDATE SET
        status = 'generating',
        school = COALESCE(NULLIF(excluded.school, ''), community_reference_sheets.school),
        title = excluded.title,
        language = excluded.language,
        topics_json = CASE WHEN excluded.topic_count > 0 THEN excluded.topics_json ELSE community_reference_sheets.topics_json END,
        topic_count = CASE WHEN excluded.topic_count > 0 THEN excluded.topic_count ELSE community_reference_sheets.topic_count END,
        request_count = community_reference_sheets.request_count + 1,
        updated_at = excluded.updated_at
    `).bind(
      courseKey, school, code, title, language, JSON.stringify(finalTopics), finalTopics.length, sourceAttestation, me.id, now, now
    ).run();

    try {
      const generated = await generateReferenceSheetMarkdown(env, {
        code,
        school,
        title,
        topics: finalTopics,
        syllabusNotes,
        language,
        examBlueprint,
        examFormat,
        privateOnly: false,
      });
      const doneAt = Date.now();
      await db.prepare(`
        UPDATE community_reference_sheets
        SET markdown = ?, status = 'ready', model_label = ?, updated_at = ?
        WHERE course_key = ?
      `).bind(generated.markdown, generated.modelLabel, doneAt, courseKey).run();

      await recordSheetPublishedLineage(db, {
        courseKey,
        topics: finalTopics,
        modelLabel: generated.modelLabel,
        now: doneAt,
      });

      const fresh = await db.prepare(`
        SELECT course_key, school, code, title, language, markdown, topics_json, topic_count, status, model_label, source_attestation, request_count, created_at, updated_at
        FROM community_reference_sheets
        WHERE course_key = ?
      `).bind(courseKey).first();

      return reply({ ok: true, deduplicated: false, sheet: serializeSheetRow(fresh, true) });
    } catch (err) {
      await db.prepare(`UPDATE community_reference_sheets SET status = 'failed', updated_at = ? WHERE course_key = ?`)
        .bind(Date.now(), courseKey).run().catch(() => {});
      return reply({ error: err?.message || 'Could not generate reference sheet right now. Please try again.' }, 502);
    }
  }

  // 2. Opt-in 1-Checkbox Community Study Set / Topic Outline Contribution (Review Queue)
  if (path === '/contributions/submit' && request.method === 'POST') {
    if (data?.attestedOriginal !== true) {
      return reply({ error: 'Check the confirmation box to confirm you only share original notes/questions or public syllabus topics (never third-party copyrighted PDFs).' }, 400);
    }
    const kind = data.kind === 'syllabus_outline' ? 'syllabus_outline' : 'study_set';
    const rawCode = String(data.code || data.courseCode || '').trim();
    const school = String(data.school || me.school || '').trim().slice(0, 64);
    const courseTitle = cleanDisplayCourseTitle(String(data.courseTitle || data.title || '').trim(), rawCode).slice(0, 140);
    const code = normalizeCourseCode(rawCode);
    const courseKey = buildCanonicalCourseKey(data.courseKey, school, code);
    const title = String(data.title || courseTitle || code).trim().slice(0, 140);
    const language = data.language === 'nb' || data.language === 'no' ? 'nb' : 'en';

    if (!code || !courseKey || title.length < 3 || isNonCourseShell(code, courseTitle || title)) {
      return reply({ error: 'Enter a valid course code and title before contributing to the community library.' }, 400);
    }

    let payload = {};
    let hashBasis = '';
    if (kind === 'study_set') {
      const qs = validateSyntheticQuestions(data.questions);
      if (qs.length < 2) {
        return reply({ error: 'Study set needs at least 2 complete, watermark-free questions with solutions to enter the review queue.' }, 400);
      }
      const combinedText = `${title} ${qs.map((q) => `${q.promptMarkdown} ${q.solutionMarkdown}`).join(' ')}`;
      if (hasThirdPartyWatermark(combinedText)) {
        return reply({ error: 'Blocked: detected third-party watermark/copyrighted source text. Only original study sets or syllabus outlines can be contributed.' }, 400);
      }
      payload = { questions: qs };
      hashBasis = qs.map((q) => q.promptMarkdown.toLowerCase().replace(/\s+/g, ' ').slice(0, 120)).sort().join('|');
    } else {
      const rawTopics = cleanTopicsList(data.topics);
      const rawOutline = String(data.outline || data.syllabusNotes || '').trim().slice(0, 5000);
      if (hasThirdPartyWatermark(title)) {
        return reply({ error: 'Use only the official course title (no third-party watermark text).' }, 400);
      }
      const hasWatermark = hasThirdPartyWatermark(`${rawTopics.join(' ')} ${rawOutline}`);
      let topics = rawTopics.filter((t) => !hasThirdPartyWatermark(t));
      let outline = rawOutline;
      if (hasWatermark) {
        // Transformative legal safeguard: strip ALL raw prose & watermarks, retain ONLY factual topic headings
        const extracted = extractSafeTopicOutline(rawOutline);
        topics = cleanTopicsList([...topics, ...extracted]);
        outline = '';
        if (topics.length < 2) {
          return reply({ error: 'Detected third-party watermarked text without extractable course topics. Share a clean topic list instead.' }, 400);
        }
        payload = { topics, outline: '', sanitizedTopicsOnly: true };
      } else {
        if (!topics.length && outline.length < 30) {
          return reply({ error: 'Add a topic list or short syllabus outline (at least 30 characters).' }, 400);
        }
        payload = { topics, outline };
      }
      hashBasis = `${topics.join('|').toLowerCase()}::${outline.toLowerCase().replace(/\s+/g, ' ').slice(0, 600)}`;
    }

    const inputHash = await digest(`${courseKey}:${kind}:${hashBasis}`);
    const id = `cc_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
    const preScore = kind === 'study_set' ? scoreSyntheticQuality(payload.questions) : { score: 0, notes: 'Awaiting AI synthesis & admin review' };

    const inserted = await db.prepare(`
      INSERT INTO community_contributions
        (id, course_key, school, code, course_title, kind, title, language, attestation_checked, input_hash, payload_json, synthesized_json, quality_score, quality_notes, status, submitted_by, submitter_name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, '', ?, ?, 'pending', ?, ?, ?, ?)
      ON CONFLICT(course_key, input_hash) DO NOTHING
    `).bind(
      id, courseKey, school, code, courseTitle, kind, title, language, inputHash,
      JSON.stringify(payload), preScore.score, preScore.notes, me.id, me.nickname || 'Student', now, now
    ).run();
    if (!inserted.meta?.changes) {
      const dup = await db.prepare('SELECT id, status FROM community_contributions WHERE course_key = ? AND input_hash = ?')
        .bind(courseKey, inputHash).first();
      if (dup) {
        return reply({
          ok: true,
          deduplicated: true,
          id: dup.id,
          status: dup.status,
          message: 'Already in the Study-OS community review queue (no duplicate created).',
        });
      }
    }

    return reply({
      ok: true,
      deduplicated: false,
      id,
      courseKey,
      status: 'pending',
      message: 'Submitted to the Study-OS Quality & Originality Queue — once reviewed and synthesized into original practice sets, it will appear for everyone!',
    });
  }

  // 3. Admin Reference Sheet Publish / Upgrade (Verified flagship sheets from local authoring / Antigravity)
  if (path === '/admin/reference-sheets' && request.method === 'POST') {
    if (!isAdmin) return reply({ error: 'Admin access required.' }, 403);
    const rawCode = String(data.code || '').trim();
    const school = String(data.school || '').trim().slice(0, 64);
    const title = cleanDisplayCourseTitle(String(data.title || '').trim(), rawCode).slice(0, 140);
    const code = normalizeCourseCode(rawCode);
    const courseKey = buildCanonicalCourseKey(data.courseKey, school, code);
    const markdown = String(data.markdown || '').trim().slice(0, 120_000);
    const topics = cleanTopicsList(data.topics);
    const language = data.language === 'nb' || data.language === 'no' ? 'nb' : 'en';
    const modelLabel = String(data.modelLabel || 'Study-OS Verified').trim().slice(0, 60);

    if (!courseKey || !title || markdown.length < 100) {
      return reply({ error: 'courseKey, title, and markdown (>= 100 chars) are required.' }, 400);
    }

    await db.prepare(`
      INSERT INTO community_reference_sheets
        (course_key, school, code, title, language, markdown, topics_json, topic_count, status, model_label, source_attestation, requested_by, request_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'verified', ?, 'admin_verified', ?, 1, ?, ?)
      ON CONFLICT(course_key) DO UPDATE SET
        school = COALESCE(NULLIF(excluded.school, ''), community_reference_sheets.school),
        code = COALESCE(NULLIF(excluded.code, ''), community_reference_sheets.code),
        title = excluded.title,
        language = excluded.language,
        markdown = excluded.markdown,
        topics_json = CASE WHEN excluded.topic_count > 0 THEN excluded.topics_json ELSE community_reference_sheets.topics_json END,
        topic_count = CASE WHEN excluded.topic_count > 0 THEN excluded.topic_count ELSE community_reference_sheets.topic_count END,
        status = 'verified',
        model_label = excluded.model_label,
        updated_at = excluded.updated_at
    `).bind(
      courseKey, school, code, title, language, markdown, JSON.stringify(topics), topics.length, modelLabel, me.id, now, now
    ).run();

    await recordSheetPublishedLineage(db, {
      courseKey,
      topics,
      modelLabel,
      now,
    });

    const row = await db.prepare(`
      SELECT course_key, school, code, title, language, markdown, topics_json, topic_count, status, model_label, source_attestation, request_count, created_at, updated_at
      FROM community_reference_sheets WHERE course_key = ?
    `).bind(courseKey).first();
    return reply({ ok: true, sheet: serializeSheetRow(row, true) });
  }

  // 4. Admin Contribution Queue Inspection & AI Original Synthesis / Approval
  if (path === '/admin/contributions') {
    if (!isAdmin) return reply({ error: 'Admin access required.' }, 403);
    if (request.method === 'GET') {
      const [contribs, sheets] = await Promise.all([
        db.prepare(`
          SELECT id, course_key, school, code, course_title, kind, title, language, quality_score, quality_notes, status, submitter_name, created_at, updated_at
          FROM community_contributions
          ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'synthesized' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END, created_at DESC
          LIMIT 100
        `).all(),
        db.prepare(`
          SELECT course_key, school, code, title, language, topics_json, topic_count, status, model_label, request_count, created_at, updated_at
          FROM community_reference_sheets
          ORDER BY updated_at DESC
          LIMIT 100
        `).all(),
      ]);
      return reply({
        contributions: contribs.results || [],
        referenceSheets: (sheets.results || []).map((r) => serializeSheetRow(r, false)),
      });
    }

    if (request.method === 'POST') {
      const id = String(data.id || '').trim();
      const action = String(data.action || '').trim().toLowerCase();
      if (!id || !['synthesize', 'approve', 'reject'].includes(action)) {
        return reply({ error: 'Provide id and action (synthesize | approve | reject).' }, 400);
      }
      const row = await db.prepare('SELECT * FROM community_contributions WHERE id = ?').bind(id).first();
      if (!row) return reply({ error: 'Contribution not found.' }, 404);

      if (action === 'reject') {
        const reason = String(data.notes || 'Rejected during quality review').trim().slice(0, 240);
        await db.prepare(`UPDATE community_contributions SET status = 'rejected', quality_notes = ?, reviewed_at = ?, updated_at = ? WHERE id = ?`)
          .bind(reason, now, now, id).run();
        return reply({ ok: true, id, status: 'rejected' });
      }

      if (action === 'synthesize') {
        let payload = {};
        try { payload = JSON.parse(row.payload_json || '{}'); } catch {}
        const sourceSummary = row.kind === 'syllabus_outline'
          ? `Topics: ${(payload.topics || []).join(', ')}\nOutline: ${payload.outline || ''}`
          : (payload.questions || []).map((q, i) => `Q${i + 1} [${q.topic || 'General'}]: ${q.promptMarkdown}`).join('\n');
        const synth = await synthesizeOriginalQuestions(env, {
          code: row.code,
          school: row.school,
          title: row.course_title || row.title,
          language: row.language || 'en',
          sourceSummary,
        });
        const evalRes = scoreSyntheticQuality(synth.questions);
        await db.prepare(`
          UPDATE community_contributions
          SET synthesized_json = ?, quality_score = ?, quality_notes = ?, status = 'synthesized', updated_at = ?
          WHERE id = ?
        `).bind(
          JSON.stringify({ questions: synth.questions, modelLabel: synth.modelLabel }),
          evalRes.score,
          evalRes.notes,
          Date.now(),
          id
        ).run();
        return reply({ ok: true, id, status: 'synthesized', qualityScore: evalRes.score, qualityNotes: evalRes.notes, questions: synth.questions });
      }

      if (action === 'approve') {
        let questions = [];
        try {
          const syn = row.synthesized_json ? JSON.parse(row.synthesized_json) : null;
          const pay = row.payload_json ? JSON.parse(row.payload_json) : null;
          questions = validateSyntheticQuestions(Array.isArray(data.questions) ? data.questions : (syn?.questions || pay?.questions || []));
        } catch {}
        if (questions.length < 2) {
          return reply({ error: 'Cannot approve: run synthesize first or provide at least 2 validated original questions.' }, 400);
        }
        const evalRes = scoreSyntheticQuality(questions);
        await db.prepare(`
          UPDATE community_contributions
          SET synthesized_json = ?, quality_score = ?, quality_notes = ?, status = 'approved', reviewed_at = ?, updated_at = ?
          WHERE id = ?
        `).bind(
          JSON.stringify({ questions, modelLabel: 'Study-OS Approved' }),
          evalRes.score,
          evalRes.notes,
          now,
          now,
          id
        ).run();
        return reply({ ok: true, id, status: 'approved', qualityScore: evalRes.score, questionCount: questions.length });
      }
    }
  }

  return reply({ error: 'Not found.' }, 404);
}
