// Built-in Fast Socratic AI Tutor ("Adamlite") for Study-OS.
// Primary engine: Google Gemini Developer API (streaming SSE + configurable thinking speed, default MINIMAL).
// Zero-config built-in fallback: Cloudflare Workers AI (env.AI binding).

import { extractCitationsFromText, fetchLovdataSection } from './lovdata.mjs';
import { recordAiActivity } from './telemetry.mjs';

const validActions = new Set(['hint', 'check', 'concept', 'solution', 'chat', 'ocr']);
const validThinking = new Set(['minimal', 'low', 'medium', 'high']);
const defaultDailyLimit = 40;
const adminDailyLimit = 200;
const defaultGlobalDailyLimit = 2_500;
const LOVDATA_GROUNDING_TIMEOUT_MS = 1_800;

const DISCIPLINE_ALIASES = Object.assign(Object.create(null), {
  eiendomsmegling: 'eiendomsmegling',
  eiendom: 'eiendomsmegling',
  megling: 'eiendomsmegling',
  'real-estate': 'eiendomsmegling',
  real_estate: 'eiendomsmegling',
  realestate: 'eiendomsmegling',
  law: 'law',
  jus: 'law',
  rettsvitenskap: 'law',
  rettslære: 'law',
  forretningsjus: 'law',
  legal: 'law',
  accounting: 'accounting',
  regnskap: 'accounting',
  revisjon: 'accounting',
  bokføring: 'accounting',
  audit: 'accounting',
  auditing: 'accounting',
  finance: 'finance',
  finans: 'finance',
  corporate_finance: 'finance',
  investments: 'finance',
  math: 'math',
  mathematics: 'math',
  matematikk: 'math',
  statistics: 'math',
  statistikk: 'math',
  calculus: 'math',
  quantitative: 'math',
  coding: 'coding',
  cs: 'coding',
  programming: 'coding',
  informatikk: 'coding',
  computer_science: 'coding',
  data_science: 'coding',
  software: 'coding',
  marketing: 'marketing',
  markedsføring: 'marketing',
  branding: 'marketing',
  econ: 'econ',
  economics: 'econ',
  samfunnsøkonomi: 'econ',
  microeconomics: 'econ',
  macroeconomics: 'econ',
});

const EIENDOM_KEYWORD_RE = /eiendomsmegl|meglerskikk|megleroppdrag|eiendomshandel|avhendingslov|bustadoppføring|bustadoppforing|eierseksjonslov|burettslagslov|borettslagslov|tinglysingslov|husleielov|tomtefeste|odelslov|konsesjonslov|boligselgerforsikring|eierskifteforsikring|salgsoppgave|budrunde|budgivning|fast\s+eiendom(?:s\s+rettsforhold)?|plan-\s*og\s*bygningslov|real\s+estate\s+(?:law|brokerage|agency|valuation|management)|\b(?:emgl|emgf|avhl|buofl|esl|brl|tingl|husll|odelsl|konsl|tfl)\.?\s*§|\b(?:emgl|emgf)\b/i;
const EIENDOM_CODE_RE = /\b(?:EMS|EIM|EIE|MEG)\s*[-]?\s*\d{3,4}[A-Z]?\b/i;

const LAW_KEYWORD_RE = /forretningsjus|rettslære|rettsvitenskap|juridisk\s+metode|subsumsjon|rettskilde|rettsgrunnlag|lovhjemmel|praktikum|avtalerett|kontraktsrett|kjøpsrett|selskapsrett|arbeidsrett|skatterett|erstatningsrett|forvaltningsrett|strafferett|panterett|konkursrett|obligasjonsrett|tingsrett|familierett|arverett|immaterialrett|konkurranserett|personvernrett|høyesterett|lovdata|avtaleloven|avtalelova|kjøpsloven|forbrukerkjøpsloven|håndverkertjenesteloven|gjeldsbrevlova|panteloven|dekningsloven|aksjeloven|allmennaksjeloven|selskapsloven|finansavtaleloven|verdipapirhandelloven|markedsføringsloven|konkurranseloven|skadeserstatningsloven|foreldelsesloven|arbeidsmiljøloven|forvaltningsloven|offentleglova|straffeloven|tvisteloven|arveloven|ekteskapsloven|personopplysningsloven|åndsverkloven|skatteloven|skatteforvaltningsloven|hvitvaskingsloven|grunnloven|\b(?:avtl|kjl|fkjl|hvtjl|gbl|pantel|deknl|asl|asal|sel|fal|vphl|mfl|krrl|skl|fl|aml|fvl|offl|strl|tvl|al|el|pop|åvl|grl|sktl|sktfvl|mval|hvitvl)\.?\s*§|\b(?:business|commercial|corporate|contract|tort|criminal|constitutional|administrative|tax|labou?r|employment|property)\s+law\b|\bjurisdiction\b|\bstatutory\b|\blegal\s+(?:method|analysis|issue|remedy)\b/i;
const LAW_CODE_RE = /\b(?:JUR|JUS|RET|LAW|BJU|RVI)\s*[-]?\s*\d{1,4}[A-Z]?\b/i;

const ACCOUNTING_KEYWORD_RE = /finansregnskap|driftsregnskap|årsregnskap|regnskapsanalyse|konsernregnskap|regnskapsføring|bokføring|revisjon|internrevisjon|bilagsføring|t-konto|kontoplan|\bdebet\b|\bkredit\b|balanseoppstilling|resultatregnskap|kontantstrømoppstilling|egenkapitaloppstilling|avskrivning|nedskrivning|periodisering|merverdiavgiftsoppgjør|mva-oppgjør|regnskapsloven|bokføringsloven|revisorloven|\b(?:rskl|bfl|revl)\b|\b(?:ifrs|ngaap|us\s*gaap|ias\s*\d+)\b|\baccounting\b|\bbookkeeping\b|\bauditing\b|\bjournal\s+entr(?:y|ies)\b|\bbalance\s+sheet\b|\bincome\s+statement\b|\btrial\s+balance\b|\baccrual\b|\bdepreciation\b|\bdouble-entry\b|\bt-account/i;
const ACCOUNTING_CODE_RE = /\b(?:ACC|REG|REV|BØK|BOK|FINR)\s*[-]?\s*\d{3,4}[A-Z]?\b/i;

const FINANCE_KEYWORD_RE = /investering\s+og\s+finansiering|bedriftsfinans|selskapsfinans|verdivurdering|porteføljeteori|kapitalverdimodellen|finansmarkeder|finansstyring|finansteori|obligasjonsprising|opsjonsprising|derivater|\bfinance\b|\bcorporate\s+finance\b|\basset\s+pricing\b|\bportfolio\s+theory\b|\bcapm\b|\bwacc\b|\bdcf\b|\bnpv\b|\birr\b|\bblack-?scholes\b|\bmodigliani\b|\bsharpe\s+ratio\b|\byield\s+to\s+maturity\b|\bdiscount\s+rate\b|\bequity\s+valuation\b|\bfixed\s+income\b|\benterprise\s+value\b|\bebitda\b/i;
const FINANCE_CODE_RE = /\b(?:FIN|FIE|BFI)\s*[-]?\s*\d{3,4}[A-Z]?\b/i;

const MATH_KEYWORD_RE = /matematikk|kalkulus|lineær\s+algebra|statistikk|sannsynlighetsregning|differensialligning|optimalisering|lagrange|derivasjon|integrasjon|\bderiver\b|\bintegrer\b|matrise|egenverdi|hypotesetest|regresjonsanalyse|økonometri|\bmathematics\b|\bcalculus\b|\blinear\s+algebra\b|\bstatistics\b|\bprobability\b|\beconometrics\b|\bderivative\b|\bintegral\b|\bmatrix\b|\beigenvalue\b|\bhessian\b|\bhypothesis\s+test\b|\bp-value\b|\bnormal\s+distribution\b|\blagrangian\b/i;
const MATH_CODE_RE = /\b(?:MAT|TMA|STK|STA|EBA|QME)\s*[-]?\s*\d{3,4}[A-Z]?\b/i;

const CODING_KEYWORD_RE = /programmering|algoritme|datastruktur|databaser|programvareutvikling|maskinlæring|kunstig\s+intelligens|informatikk|\bpython\b|\bjavascript\b|\btypescript\b|\bjava\b|\bsql\b|\breact\b|\balgorithm\b|\bdata\s+structure\b|\bbig-?o\b|\brecursion\b|\bmachine\s+learning\b|\bcomputer\s+science\b|\bsoftware\s+engineering\b|\bdebugging\b/i;
const CODING_CODE_RE = /\b(?:INF|IN|TDT|DAT|IKT|CS|DATA)\s*[-]?\s*\d{3,4}[A-Z]?\b/i;

const MARKETING_KEYWORD_RE = /markedsføring|merkevare|forbrukeratferd|segmentering|posisjonering|markedskommunikasjon|salgsledelse|tjenestemarkedsføring|kundereise|\bmarketing\b|\bbranding\b|\bconsumer\s+behaviou?r\b|\bsegmentation\b|\bpositioning\b|\b4p(?:s)?\b|\b7p(?:s)?\b|\bporter'?s?\s+five\b|\bcustomer\s+lifetime\s+value\b|\bclv\b/i;
const MARKETING_CODE_RE = /\b(?:MRK|MKT|BMA)\s*[-]?\s*\d{3,4}[A-Z]?\b/i;

const ECON_KEYWORD_RE = /samfunnsøkonomi|mikroøkonomi|makroøkonomi|næringsøkonomi|bedriftsøkonomi|spillteori|nash-?likevekt|elastisitet|dødvektstap|konsumentoverskudd|produsentoverskudd|pengepolitikk|finanspolitikk|\beconomics\b|\bmicroeconomics\b|\bmacroeconomics\b|\bgame\s+theory\b|\bnash\s+equilibrium\b|\belasticity\b|\bdeadweight\s+loss\b|\bconsumer\s+surplus\b|\bmonetary\s+policy\b|\bfiscal\s+policy\b|\bis-?lm\b|\bad-?as\b|\bphillips\s+curve\b|\bcournot\b|\bbertrand\b|\bmonopoly\b|\boligopoly\b/i;
const ECON_CODE_RE = /\b(?:SØK|SOK|ECO|ECON|SAM)\s*[-]?\s*\d{3,4}[A-Z]?\b/i;

function matchDisciplineInText(text, includeCodes = true) {
  if (!text) return '';
  if (EIENDOM_KEYWORD_RE.test(text) || (includeCodes && EIENDOM_CODE_RE.test(text))) return 'eiendomsmegling';
  if (LAW_KEYWORD_RE.test(text) || (includeCodes && LAW_CODE_RE.test(text))) return 'law';
  if (ACCOUNTING_KEYWORD_RE.test(text) || (includeCodes && ACCOUNTING_CODE_RE.test(text))) return 'accounting';
  if (FINANCE_KEYWORD_RE.test(text) || (includeCodes && FINANCE_CODE_RE.test(text))) return 'finance';
  if (MATH_KEYWORD_RE.test(text) || (includeCodes && MATH_CODE_RE.test(text))) return 'math';
  if (CODING_KEYWORD_RE.test(text) || (includeCodes && CODING_CODE_RE.test(text))) return 'coding';
  if (MARKETING_KEYWORD_RE.test(text) || (includeCodes && MARKETING_CODE_RE.test(text))) return 'marketing';
  if (ECON_KEYWORD_RE.test(text) || (includeCodes && ECON_CODE_RE.test(text))) return 'econ';
  return '';
}

export function detectStudyDiscipline(input = {}) {
  const obj = input && typeof input === 'object' ? input : {};
  if (typeof obj.discipline === 'string' && obj.discipline.trim()) {
    const key = obj.discipline.normalize('NFC').trim().toLowerCase().replace(/\s+/g, '_');
    if (Object.hasOwn(DISCIPLINE_ALIASES, key)) {
      return DISCIPLINE_ALIASES[key];
    }
  }

  // 1. Prioritize structured course/code metadata first
  const metaText = [obj.code, obj.courseCode, obj.course, obj.courseTitle, obj.title]
    .filter((v) => typeof v === 'string' && v.trim())
    .join(' ');
  const fromMeta = matchDisciplineInText(metaText, true);
  if (fromMeta) return fromMeta;

  // 2. Inspect active prompt + study context
  const contentText = [obj.prompt, obj.message, obj.context]
    .filter((v) => typeof v === 'string' && v.trim())
    .join('\n')
    .slice(0, 6_000);
  const fromContent = matchDisciplineInText(contentText, true);
  if (fromContent) return fromContent;

  // 3. Soft fallback to student's declared major
  if (typeof obj.major === 'string' && obj.major.trim()) {
    const fromMajor = matchDisciplineInText(obj.major, false);
    if (fromMajor) return fromMajor;
  }

  return 'general';
}

function sanitizeClientStatutes(raw) {
  if (typeof raw === 'string') return raw.trim().slice(0, 4_000);
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') {
          const header = [item.shortTitle || item.lawKey, item.heading || (item.section ? `§ ${item.section}` : '')]
            .filter(Boolean)
            .join(' — ');
          const body = Array.isArray(item.paragraphs)
            ? item.paragraphs.join('\n')
            : String(item.text || '');
          return [header, body].filter(Boolean).join('\n').trim();
        }
        return '';
      })
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 4_000);
  }
  return '';
}

function normalizeLovdataUrl(url) {
  const trimmed = String(url || '').trim().replace(/[.,;)\]]+$/, '');
  try {
    return decodeURIComponent(trimmed).toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

function mergeVerifiedStatutes(liveLovdataBlock, clientStatutes) {
  const live = String(liveLovdataBlock || '').trim();
  const client = String(clientStatutes || '').trim();
  if (!live) return client.slice(0, 6_000);
  if (!client) return live.slice(0, 6_000);

  const coveredCitations = new Set();
  for (const match of live.matchAll(/^###\s+(.+)$/gm)) {
    const header = match[1].replace(/\s*[—–-]\s*§/g, ' §');
    for (const c of extractCitationsFromText(header, 6)) {
      coveredCitations.add(`${c.lawKey}:${c.section}`);
    }
  }
  const coveredUrls = new Set();
  for (const match of live.matchAll(/https:\/\/lovdata\.no\/\S+/gi)) {
    coveredUrls.add(normalizeLovdataUrl(match[0]));
  }
  const normLive = live.replace(/\s+/g, ' ').toLowerCase();

  const chunks = /^###\s+/m.test(client)
    ? client.split(/\n+(?=###\s+)/)
    : client.split(/\n{2,}/);

  const extraChunks = [];
  for (const rawChunk of chunks) {
    const chunk = rawChunk.trim();
    if (!chunk) continue;

    const chunkUrls = [...chunk.matchAll(/https:\/\/lovdata\.no\/\S+/gi)].map((m) => normalizeLovdataUrl(m[0]));
    if (chunkUrls.length > 0 && chunkUrls.every((u) => coveredUrls.has(u))) continue;

    const firstLine = (chunk.split('\n')[0] || '').replace(/\s*[—–-]\s*§/g, ' §');
    const firstLineCites = extractCitationsFromText(firstLine, 6);
    if (
      firstLineCites.length > 0 &&
      firstLineCites.every((c) => coveredCitations.has(`${c.lawKey}:${c.section}`))
    ) {
      continue;
    }

    const normChunk = chunk.replace(/\s+/g, ' ').toLowerCase();
    if (normLive.includes(normChunk)) continue;

    const bodyLines = chunk
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('### ') && !/^(?:Source|Official URL):/i.test(l));
    if (
      bodyLines.some((l) => l.length >= 20) &&
      bodyLines.every((l) => normLive.includes(l.replace(/\s+/g, ' ').toLowerCase()))
    ) {
      continue;
    }

    extraChunks.push(chunk);
  }

  return [live, ...extraChunks].filter(Boolean).join('\n\n').slice(0, 6_000);
}

async function fetchVerifiedLovdataGrounding(text, { ctx = null, fetchImpl = fetch } = {}) {
  const citations = extractCitationsFromText(text, 3);
  if (!citations.length) return '';

  let timer = null;
  try {
    const fetches = Promise.allSettled(
      citations.map((c) => fetchLovdataSection(c.lawKey, c.section, { ctx, fetchImpl }))
    );
    const raceResult = await Promise.race([
      fetches,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), LOVDATA_GROUNDING_TIMEOUT_MS);
      }),
    ]);
    if (!Array.isArray(raceResult)) return '';

    const blocks = [];
    let usedChars = 0;
    for (const settled of raceResult) {
      if (settled.status !== 'fulfilled') continue;
      const item = settled.value;
      if (!item || item.ok !== true || !Array.isArray(item.paragraphs) || !item.paragraphs.length) continue;
      const body = item.paragraphs.join('\n');
      const block = `### ${item.shortTitle} (${item.citation}) — ${item.heading}\nOfficial URL: ${item.officialUrl}\n${body}`;
      if (usedChars + block.length > 4_800) {
        const remaining = 4_800 - usedChars;
        if (remaining >= 200) blocks.push(`${block.slice(0, remaining - 1).trim()}…`);
        break;
      }
      blocks.push(block);
      usedChars += block.length + 2;
    }
    return blocks.join('\n\n');
  } catch {
    return '';
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

const geminiModels = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
  { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite' },
];

const cfModels = [
  { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', label: 'Cloudflare AI · Llama 3.3 70B' },
  { id: '@cf/meta/llama-3.1-8b-instruct-fast', label: 'Cloudflare AI · Llama 3.1 8B' },
];

// Per-isolate fast caches so dead/404 model IDs or unsupported thinking schemas never waste round-trips
const deadModelUntil = new Map();
const modelThinkingStyle = new Map(); // modelId -> 'level' | 'level-low' | 'budget' | 'none'
const recentBurstByProfile = new Map(); // profileId -> timestamp[] (per-minute burst guard)

function checkBurstLimit(profileId, now) {
  const cutoff = now - 60_000;
  const list = (recentBurstByProfile.get(profileId) || []).filter((ts) => ts > cutoff);
  if (list.length >= 12) {
    recentBurstByProfile.set(profileId, list);
    return false;
  }
  list.push(now);
  recentBurstByProfile.set(profileId, list);
  if (recentBurstByProfile.size > 500) {
    for (const [k, v] of recentBurstByProfile.entries()) {
      if (!v.length || v[v.length - 1] <= cutoff) recentBurstByProfile.delete(k);
    }
  }
  return true;
}

function defaultThinkingStyleFor(modelId) {
  // Gemini 3+ and Gemini 4 models use thinkingLevel; only Gemini 2.5 uses thinkingBudget.
  return /^gemini-2\./i.test(String(modelId || '')) ? 'budget' : 'level';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function dailyLimitFor(env, isAdmin) {
  if (isAdmin) return adminDailyLimit;
  const parsed = Number(env.AI_DAILY_LIMIT);
  return Number.isSafeInteger(parsed) && parsed >= 5 && parsed <= 500 ? parsed : defaultDailyLimit;
}

export function globalDailyLimitFor(env = {}) {
  const raw = env?.AI_GLOBAL_DAILY_LIMIT;
  if (raw === undefined || raw === null || String(raw).trim() === '') return defaultGlobalDailyLimit;
  const parsed = Number(raw);
  if (parsed === 0) return 0; // explicitly disabled
  return Number.isSafeInteger(parsed) && parsed >= 50 && parsed <= 100_000 ? parsed : defaultGlobalDailyLimit;
}

function activeProviderInfo(env) {
  const hasGemini = typeof env.GEMINI_API_KEY === 'string' && env.GEMINI_API_KEY.trim().length > 10;
  const hasCf = Boolean(env.AI && typeof env.AI.run === 'function');
  if (hasGemini) {
    const firstAlive = geminiModels.find((m) => (deadModelUntil.get(m.id) || 0) <= Date.now()) || geminiModels[0];
    return { available: true, provider: 'gemini', modelLabel: firstAlive.label, modelId: firstAlive.id };
  }
  if (hasCf) return { available: true, provider: 'cloudflare', modelLabel: cfModels[0].label, modelId: cfModels[0].id };
  return { available: false, provider: 'none', modelLabel: '', modelId: '' };
}

const DISCIPLINE_INSTRUCTIONS = Object.assign(Object.create(null), {
  eiendomsmegling: [
    'DISCIPLINE: NORWEGIAN EIENDOMSMEGLING & FAST EIENDOMS RETTSFORHOLD.',
    '- Apply strict Norwegian Juridisk Metode in every legal/case answer: 1. Rettslig problemstilling -> 2. Rettsgrunnlag / Lovhjemmel (§ + ledd/punktum/bokstav) -> 3. Vilkår & tolking -> 4. Konkret subsumsjon mot faktum -> 5. Klar konklusjon.',
    '- Cite statutes in standard Norwegian short form (e.g. emgl. § 6-3, emgl. § 6-7, emgf. § 6-3, avhl. § 3-9, buofl. § 25, esl., brl., tingl., husll.) and distinguish clearly between oppdragstaker/megler obligations and selger/kjøper claims.',
    '- NEVER fabricate or guess statutory wording or section numbers. Quote and ground directly in any verified paragraphs under "Verified Lovdata Statutory Text (NLOD 2.0)" when provided; otherwise explain the legal rule concisely without inventing verbatim quotes and refer to lovdata.no.',
  ].join('\n'),
  law: [
    'DISCIPLINE: NORWEGIAN LAW / FORRETNINGSJUS (JURIDISK METODE).',
    '- Apply strict Norwegian Juridisk Metode: 1. Rettslig problemstilling -> 2. Rettsgrunnlag / Lovhjemmel (§ + ledd/punktum/bokstav) -> 3. Vilkår & tolking (lovtekst, forarbeider, Høyesterettspraksis, reelle hensyn) -> 4. Konkret subsumsjon mot faktum -> 5. Klar konklusjon.',
    '- Cite statutes in standard Norwegian short form (e.g. avtl. § 36, kjl. § 17, fkjl. § 16, asl. § 3-4, aml. § 15-7, sktl. § 5-1, fvl. § 6, skl. § 2-1).',
    '- NEVER fabricate or guess statutory wording or section numbers. Quote and ground directly in any verified paragraphs under "Verified Lovdata Statutory Text (NLOD 2.0)" when provided; otherwise explain the rule concisely without inventing verbatim quotes and refer to lovdata.no.',
  ].join('\n'),
  accounting: [
    'DISCIPLINE: ACCOUNTING & AUDITING (NGAAP / IFRS / REGNSKAPSLOVEN / SKATTELOVEN).',
    '- Always enforce Debits = Credits (debet = kredit). Present crisp journal entries (bilagsføring) or T-accounts when posting transactions, state Income Statement vs. Balance Sheet impact, and cite Regnskapsloven (rskl.) / Bokføringsloven (bfl.) / Skatteloven (sktl.) / IFRS accurately.',
  ].join('\n'),
  finance: [
    'DISCIPLINE: FINANCE & VALUATION.',
    '- Pair financial intuition with exact formulas (DCF, NPV/IRR, CAPM, WACC, bond pricing, Black-Scholes). Keep cash-flow timing and discount-rate consistency explicit, and mention the relevant Excel function (NPV, IRR, PMT, RATE, XNPV) when helpful.',
  ].join('\n'),
  marketing: [
    'DISCIPLINE: MARKETING & STRATEGY.',
    '- Anchor analysis in structured frameworks (STP, 4Ps/7Ps, Porter\'s Five Forces, Brand Equity, CLV) backed by empirical consumer/market evidence and Markedsføringsloven (mfl.) where applicable.',
  ].join('\n'),
  math: [
    'DISCIPLINE: MATHEMATICS & STATISTICS.',
    '- Show exact algebraic/calculus steps, verify domain/second-order conditions (FOC/SOC, Hessian, distribution assumptions), and call out common sign or chain-rule traps.',
  ].join('\n'),
  coding: [
    'DISCIPLINE: COMPUTER SCIENCE & PROGRAMMING.',
    '- Provide clean, idiomatic code with edge-case handling, Big-O time/space complexity, and pinpoint the exact root cause when debugging.',
  ].join('\n'),
  econ: [
    'DISCIPLINE: ECONOMICS.',
    '- Lead with economic intuition (margins, incentives, equilibrium), show formal conditions (MR = MC, MRS = price ratio, Nash equilibrium, IS-LM/AD-AS), and link curve shifts directly to welfare outcomes.',
  ].join('\n'),
});

export function buildSystemInstruction(
  action,
  thinking = 'minimal',
  contextBlock = '',
  hasAutoImage = false,
  hasStudentWorkImage = false,
  discipline = 'general'
) {
  if (action === 'ocr') {
    const ocrLines = [
      'You are a fast, exact handwriting OCR engine for Study-OS.',
      'Transcribe ONLY the student\'s handwritten work from the attached image(s) cleanly into plain text + inline LaTeX math ($...$ / $$...$$).',
      'Rules:',
      '- Preserve equations, numbers, algebraic steps, accounting journal entries (Debet/Kredit, T-accounts), Norwegian/English text, and line breaks verbatim.',
      '- Output ONLY the transcribed student work — ZERO commentary, ZERO greetings, ZERO markdown code fences, ZERO filler, and NEVER solve unanswered steps or correct the student\'s mistakes.',
      '- Mark genuinely illegible symbols as [?]. If no handwriting is visible, output an empty string.',
    ];
    if (contextBlock) {
      ocrLines.push(`\nNotation reference only (do NOT copy or solve this prompt):\n${contextBlock.slice(0, 1_200)}`);
    }
    return ocrLines.join('\n');
  }

  const safeDiscipline = typeof discipline === 'string' && Object.hasOwn(DISCIPLINE_INSTRUCTIONS, discipline)
    ? discipline
    : 'general';
  const isLegal = safeDiscipline === 'law' || safeDiscipline === 'eiendomsmegling';

  const formatting = [
    'You are Adamlite, Study-OS\'s fast, concise university study tutor (Law & Eiendomsmegling, Economics, Accounting & Finance, Mathematics, Computer Science, Marketing).',
    'Rules:',
    isLegal
      ? '- Be direct, structured, and concise. Only use $...$ for actual numeric calculations (e.g. prisavslag, erstatning, provisjon); use clean Markdown headings/bullets for legal analysis.'
      : '- Be direct, clear, and concise. Use $...$ for inline math and $$...$$ for display equations.',
    '- Never output raw HTML or scripts. Prefer tight bullet points or numbered steps over long walls of text.',
    '- Match the student\'s language (Norwegian if they write Norwegian, otherwise crisp English).',
    '- Ground formulas, legal rules, and definitions in the provided Reference Note snippet and any verified Lovdata statutory text when relevant.',
    '- When ACTIVE STUDY CONTEXT or an attached question figure/PDF image is provided, use it directly right away — NEVER say you cannot see the problem or ask the student to paste it.',
  ];
  if (thinking === 'minimal') {
    formatting.push('- Speed mode is MINIMAL: get straight to the answer/step cleanly without filler.');
  }
  const disciplineBlock = Object.hasOwn(DISCIPLINE_INSTRUCTIONS, safeDiscipline)
    ? DISCIPLINE_INSTRUCTIONS[safeDiscipline]
    : '';
  const modeRule = isLegal
    ? ({
        hint: 'MODE: SMALL HINT. Give ONE focused next-step hint (pointing to the right rettslig problemstilling or lovhjemmel) without spoiling the full subsumption or conclusion (3–5 lines).',
        check: 'MODE: CHECK WORKING. Compare the student\'s legal reasoning against the lovhjemmel, vilkår, and facts. Confirm sound points and pinpoint the first missing vilkår, wrong hjemmel, or weak subsumsjon.',
        concept: 'MODE: KEY CONCEPT. Explain the core legal rule, lovhjemmel (§ + ledd), and vilkår checklist without spoiling the concrete subsumption.',
        solution: 'MODE: WORKED SOLUTION. Walk cleanly through Norwegian Juridisk Metode (1. Problemstilling -> 2. Lovhjemmel -> 3. Vilkår -> 4. Subsumsjon -> 5. Konklusjon) plus a 1-line exam pitfall.',
        chat: 'MODE: TUTORING. Answer the student\'s legal question directly and concisely using Norwegian Juridisk Metode.',
      }[action] || '')
    : ({
        hint: 'MODE: SMALL HINT. Give ONE focused next-step hint without spoiling the final answer (3–5 lines).',
        check: 'MODE: CHECK WORKING. Grade the student\'s attempt concisely against the question and official solution/rubric: start with a clear verdict (**Correct** / **Partial credit** / **Needs revision**), state what is right, then pinpoint the exact first error or missing exam point in 2–4 crisp bullets.',
        concept: 'MODE: KEY CONCEPT. Give the core intuition and formula(s) needed without spoiling the exact final number.',
        solution: 'MODE: WORKED SOLUTION. Walk through the full step-by-step solution cleanly with math and a 1-line exam pitfall.',
        chat: 'MODE: TUTORING. Answer the student\'s question directly and clearly.',
      }[action] || '');

  const parts = [...formatting, disciplineBlock, modeRule];
  if (contextBlock) {
    parts.push(`\nACTIVE STUDY CONTEXT: (the student's current problem on screen right now)\n${contextBlock}`);
  }
  if (hasStudentWorkImage) {
    parts.push('\nNote: At least one attached image is the student\'s OWN handwritten tablet/paper working (Goodnotes/StarNote/photo). Inspect their exact steps line by line, praise what is correct, and pinpoint the first algebraic, accounting, or legal reasoning slip clearly. At the very end of your reply, wrap a concise plain-text transcription of ONLY what the student visibly wrote (key steps + final answer, max 8 short lines, never inserting your own corrections) inside <draft_fill>...</draft_fill>.');
  }
  if (hasAutoImage) {
    parts.push('\nNote: Image(s) of the visible question prompt / PDF table on the student\'s screen are attached to the latest user message. Read exact numbers, tables, facts, and diagrams directly from those image(s).');
  }
  return parts.filter(Boolean).join('\n');
}

function defaultActionPrompt(action) {
  return {
    hint: 'Give me one focused next-step hint without spoiling the final answer.',
    check: 'Check my current working and point out where I went right or wrong.',
    concept: 'Explain the key concept and formula for this problem.',
    solution: 'Walk me through the complete step-by-step solution.',
    chat: 'Help me with this question.',
    ocr: 'Transcribe ONLY the student\'s handwritten work from the attached image(s) into plain text + inline LaTeX math.',
  }[action] || 'Help me with this question.';
}

const IMAGE_DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i;

function sanitizeAttachments(rawList, rawImages) {
  const out = [];
  if (Array.isArray(rawList)) {
    for (const item of rawList.slice(0, 3)) {
      if (!item || typeof item !== 'object') continue;
      const name = String(item.name || 'attachment').trim().slice(0, 80);
      if (item.kind === 'image') {
        const mime = String(item.mimeType || '').toLowerCase();
        const b64 = typeof item.base64 === 'string' ? item.base64.trim() : '';
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) continue;
        if (!b64 || b64.length > 1_400_000 || !/^[A-Za-z0-9+/=]+$/.test(b64)) continue;
        out.push({ kind: 'image', name, mimeType: mime, base64: b64, isStudentWork: Boolean(item.isStudentWork) });
      } else if (item.kind === 'text') {
        const text = String(item.text || '').trim().slice(0, 6000);
        if (!text) continue;
        out.push({ kind: 'text', name, text });
      }
    }
  }
  if (Array.isArray(rawImages) && out.length < 3) {
    for (const img of rawImages) {
      if (out.length >= 3) break;
      if (typeof img === 'string') {
        const match = IMAGE_DATA_URL_RE.exec(img.trim());
        if (!match) continue;
        const mime = match[1].toLowerCase();
        const b64 = match[2];
        if (!b64 || b64.length > 1_400_000) continue;
        out.push({ kind: 'image', name: 'handwriting.jpg', mimeType: mime, base64: b64, isStudentWork: true });
      } else if (img && typeof img === 'object') {
        const name = String(img.name || 'handwriting.jpg').trim().slice(0, 80);
        const dataUrl = typeof img.dataUrl === 'string' ? img.dataUrl.trim() : '';
        let mime = String(img.mimeType || '').toLowerCase();
        let b64 = typeof img.base64 === 'string' ? img.base64.trim() : '';
        if (dataUrl && (!mime || !b64)) {
          const match = IMAGE_DATA_URL_RE.exec(dataUrl);
          if (match) {
            mime = match[1].toLowerCase();
            b64 = match[2];
          }
        }
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) continue;
        if (!b64 || b64.length > 1_400_000 || !/^[A-Za-z0-9+/=]+$/.test(b64)) continue;
        out.push({ kind: 'image', name, mimeType: mime, base64: b64, isStudentWork: img.isStudentWork !== false });
      }
    }
  }
  return out;
}

function buildGeminiContents(_contextBlock, history, userPrompt, attachments = []) {
  const contents = [];

  for (const turn of history) {
    const role = turn.role === 'assistant' ? 'model' : 'user';
    contents.push({ role, parts: [{ text: turn.text }] });
  }

  const textAttachments = attachments
    .filter((a) => a.kind === 'text')
    .map((a) => `ATTACHED FILE (${a.name}):\n${a.text}`)
    .join('\n\n');
  const finalText = textAttachments ? `${textAttachments}\n\n${userPrompt}` : userPrompt;

  const userParts = [{ text: finalText }];
  for (const att of attachments) {
    if (att.kind === 'image') {
      userParts.push({ inlineData: { mimeType: att.mimeType, data: att.base64 } });
    }
  }
  contents.push({ role: 'user', parts: userParts });
  return contents;
}

function thinkingConfigFor(thinking, style) {
  if (style === 'none') return null;
  if (style === 'level-low') {
    // Fastest valid floor for Gemini 4 models whose minimum thinkingLevel is 'low'
    const map = { minimal: 'low', low: 'low', medium: 'medium', high: 'high' };
    return { thinkingLevel: map[thinking] || 'low' };
  }
  if (style === 'level') {
    const map = { minimal: 'minimal', low: 'low', medium: 'medium', high: 'high' };
    return { thinkingLevel: map[thinking] || 'minimal' };
  }
  // Legacy Gemini 2.5 thinkingBudget (0 = instant minimal thinking)
  const budgets = { minimal: 0, low: 512, medium: 2048, high: 8192 };
  return { thinkingBudget: budgets[thinking] ?? 0 };
}

function orderedGeminiModels(preferredModelId) {
  const now = Date.now();
  const alive = geminiModels.filter((m) => (deadModelUntil.get(m.id) || 0) <= now);
  const pool = alive.length ? alive : geminiModels;
  // Always lead with Gemini 4 Hydrogen — never allow stale client localStorage to downgrade to 3.5 Flash-Lite
  if (preferredModelId && preferredModelId === 'gemini-4-hydrogen') {
    const exact = pool.find((m) => m.id === preferredModelId);
    if (exact) return [exact, ...pool.filter((m) => m.id !== exact.id)];
  }
  return pool;
}

function extractVisibleText(parts) {
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p) => p && typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('');
}

async function fetchGeminiWithThinkingFallback(apiKey, modelId, endpoint, bodyBase, thinking, hasImages = false) {
  const preferredStyle = modelThinkingStyle.get(modelId) || defaultThinkingStyleFor(modelId);
  let stylesToTry;
  if (preferredStyle === 'level') {
    stylesToTry = thinking === 'minimal'
      ? ['level', 'level-low', 'budget', 'none']
      : ['level', 'budget', 'none'];
  } else if (preferredStyle === 'level-low') {
    stylesToTry = ['level-low', 'budget', 'none'];
  } else if (preferredStyle === 'budget') {
    stylesToTry = thinking === 'minimal'
      ? ['budget', 'level', 'level-low', 'none']
      : ['budget', 'level', 'none'];
  } else {
    stylesToTry = ['none'];
  }

  const isStream = String(endpoint || '').includes('streamGenerateContent');
  const baseTimeoutMs = thinking === 'high' ? 55_000 : thinking === 'medium' ? 42_000 : thinking === 'low' ? 34_000 : 28_000;
  const timeoutMs = baseTimeoutMs + (hasImages ? 12_000 : 0);

  let lastRes = null;
  for (const style of stylesToTry) {
    const tc = thinkingConfigFor(thinking, style);
    const generationConfig = { ...bodyBase.generationConfig };
    if (tc) generationConfig.thinkingConfig = tc;
    else delete generationConfig.thinkingConfig;

    const doReq = async () => {
      // For SSE streams, only guard Time-To-First-Byte (headers) so healthy long replies never abort mid-stream
      if (isStream) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(new DOMException('The operation timed out.', 'TimeoutError')), timeoutMs);
        try {
          const r = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:${endpoint}`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey,
              },
              body: JSON.stringify({ ...bodyBase, generationConfig }),
              signal: ctrl.signal,
            }
          );
          clearTimeout(timer);
          return r;
        } catch (err) {
          clearTimeout(timer);
          throw err;
        }
      }
      return fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:${endpoint}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({ ...bodyBase, generationConfig }),
          signal: AbortSignal.timeout(timeoutMs),
        }
      );
    };

    let res;
    try {
      res = await doReq();
    } catch (firstErr) {
      // Retry primary Hydrogen model once on transient TTFT timeout before falling back to older models
      if (modelId === 'gemini-4-hydrogen') {
        await sleep(650);
        res = await doReq();
      } else {
        throw firstErr;
      }
    }
    // For primary Hydrogen model, retry briefly on transient 503/429 (honoring Retry-After <= 2.5s) before falling back
    if (modelId === 'gemini-4-hydrogen' && (res.status === 503 || res.status === 429)) {
      for (const defaultDelay of [350, 950, 1800]) {
        const raRaw = res.headers?.get?.('retry-after');
        const raSec = raRaw && /^\d+(?:\.\d+)?$/.test(raRaw.trim()) ? Number(raRaw.trim()) : 0;
        const delayMs = raSec > 0 && raSec <= 2.5 ? Math.round(raSec * 1000) : defaultDelay;
        await sleep(delayMs);
        res = await doReq();
        if (res.ok || (res.status !== 503 && res.status !== 429)) break;
      }
    }
    lastRes = res;
    if (res.ok) {
      modelThinkingStyle.set(modelId, style);
      return res;
    }
    if (res.status === 404) {
      deadModelUntil.set(modelId, Date.now() + 60_000);
      return res;
    }
    if (res.status === 400 && style !== 'none') {
      // Unsupported thinkingLevel/thinkingBudget value — step immediately to next style (e.g. minimal -> low)
      continue;
    }
    return res;
  }
  return lastRes;
}

export async function callGemini(apiKey, systemInstruction, contextBlock, history, userPrompt, opts = {}) {
  const thinking = validThinking.has(opts.thinking) ? opts.thinking : 'minimal';
  const contents = buildGeminiContents(contextBlock, history, userPrompt, opts.attachments || []);
  const defaultTokens = thinking === 'minimal' ? 1024 : thinking === 'low' ? 1400 : thinking === 'medium' ? 2048 : 3072;
  const generationConfig = {
    temperature: typeof opts.temperature === 'number' ? opts.temperature : 0.3,
    maxOutputTokens: Number(opts.maxOutputTokens || defaultTokens),
  };
  if (opts.jsonMode) generationConfig.responseMimeType = 'application/json';

  const bodyBase = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents,
    generationConfig,
  };

  let lastError = 'Gemini request failed.';
  let primarySkipReason = '';
  const hasImages = (opts.attachments || []).some((a) => a.kind === 'image');
  const models = orderedGeminiModels(opts.modelId, thinking);
  const primaryModel = models[0] || geminiModels[0];
  for (let idx = 0; idx < models.length; idx++) {
    const model = models[idx];
    try {
      const res = await fetchGeminiWithThinkingFallback(apiKey, model.id, 'generateContent', bodyBase, thinking, hasImages);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        lastError = errBody?.error?.message || `Gemini HTTP ${res.status}`;
        if (idx === 0) {
          primarySkipReason = res.status === 429 ? 'rate-limited (429)' : res.status === 503 ? 'busy (503)' : `HTTP ${res.status}`;
        }
        if (res.status === 429 || res.status === 503 || res.status === 404) continue;
        break;
      }
      const payload = await res.json();
      const replyText = extractVisibleText(payload?.candidates?.[0]?.content?.parts).trim();
      if (replyText) {
        return {
          reply: replyText,
          provider: 'gemini',
          modelLabel: model.label,
          modelId: model.id,
          ...(idx > 0 ? { fallbackFrom: primaryModel.label, fallbackReason: primarySkipReason || 'unavailable' } : {}),
        };
      }
      lastError = 'Empty Gemini response.';
      if (idx === 0 && !primarySkipReason) primarySkipReason = 'empty response';
    } catch (err) {
      lastError = err?.message || 'Network error calling Gemini.';
      if (idx === 0 && !primarySkipReason) primarySkipReason = 'timeout';
    }
  }
  throw new Error(lastError);
}

async function openGeminiStream(apiKey, systemInstruction, contextBlock, history, userPrompt, opts = {}) {
  const thinking = validThinking.has(opts.thinking) ? opts.thinking : 'minimal';
  const contents = buildGeminiContents(contextBlock, history, userPrompt, opts.attachments || []);
  const defaultTokens = thinking === 'minimal' ? 1024 : thinking === 'low' ? 1400 : thinking === 'medium' ? 2048 : 3072;
  const bodyBase = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents,
    generationConfig: {
      temperature: typeof opts.temperature === 'number' ? opts.temperature : 0.3,
      maxOutputTokens: Number(opts.maxOutputTokens || defaultTokens),
    },
  };

  let lastError = 'Gemini stream failed.';
  let primarySkipReason = '';
  const hasImages = (opts.attachments || []).some((a) => a.kind === 'image');
  const models = orderedGeminiModels(opts.modelId, thinking);
  const primaryModel = models[0] || geminiModels[0];
  for (let idx = 0; idx < models.length; idx++) {
    const model = models[idx];
    try {
      const res = await fetchGeminiWithThinkingFallback(
        apiKey,
        model.id,
        'streamGenerateContent?alt=sse',
        bodyBase,
        thinking,
        hasImages
      );
      if (res.ok && res.body) {
        return {
          upstream: res.body,
          provider: 'gemini',
          modelLabel: model.label,
          modelId: model.id,
          ...(idx > 0 ? { fallbackFrom: primaryModel.label, fallbackReason: primarySkipReason || 'unavailable' } : {}),
        };
      }
      const errBody = await res.json().catch(() => ({}));
      lastError = errBody?.error?.message || `Gemini HTTP ${res.status}`;
      if (idx === 0) {
        primarySkipReason = res.status === 429 ? 'rate-limited (429)' : res.status === 503 ? 'busy (503)' : `HTTP ${res.status}`;
      }
      if (res.status === 429 || res.status === 503 || res.status === 404) continue;
      break;
    } catch (err) {
      lastError = err?.message || 'Network error streaming Gemini.';
      if (idx === 0 && !primarySkipReason) primarySkipReason = 'timeout';
    }
  }
  throw new Error(lastError);
}

export async function callCloudflareAi(aiBinding, systemInstruction, contextBlock, history, userPrompt, opts = {}) {
  const sysText = String(systemInstruction || '');
  const trimmedCtx = typeof contextBlock === 'string' ? contextBlock.trim() : '';
  const messages = [{ role: 'system', content: sysText }];
  const alreadyHasContext = Boolean(
    trimmedCtx && (
      sysText.includes(trimmedCtx)
      || sysText.includes('ACTIVE STUDY CONTEXT:')
      || sysText.includes('ACTIVE STUDY CONTEXT (')
    )
  );
  if (trimmedCtx && !alreadyHasContext) {
    messages.push({ role: 'system', content: `STUDY CONTEXT:\n${trimmedCtx}` });
  }
  for (const turn of history) {
    messages.push({
      role: turn.role === 'assistant' ? 'assistant' : 'user',
      content: turn.text,
    });
  }
  const textAtts = (opts.attachments || [])
    .filter((a) => a.kind === 'text')
    .map((a) => `ATTACHED FILE (${a.name}):\n${a.text}`)
    .join('\n\n');
  messages.push({ role: 'user', content: textAtts ? `${textAtts}\n\n${userPrompt}` : userPrompt });

  let lastError = 'Cloudflare Workers AI request failed.';
  for (const model of cfModels) {
    try {
      const res = await aiBinding.run(model.id, {
        messages,
        max_tokens: Number(opts.maxOutputTokens || 1024),
        temperature: typeof opts.temperature === 'number' ? opts.temperature : 0.3,
      });
      const text =
        (typeof res?.response === 'string' && res.response.trim())
        || (typeof res?.choices?.[0]?.message?.content === 'string' && res.choices[0].message.content.trim())
        || (typeof res === 'string' && res.trim())
        || '';
      if (text) {
        return { reply: text, provider: 'cloudflare', modelLabel: model.label, modelId: model.id };
      }
      lastError = 'Empty response from Cloudflare AI.';
    } catch (err) {
      lastError = err?.message || 'Cloudflare Workers AI error.';
    }
  }
  throw new Error(lastError);
}

function parseGeneratedSetJson(rawText, fallbackTitle) {
  let cleaned = String(rawText || '').trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) cleaned = fenced[1].trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) cleaned = cleaned.slice(start, end + 1);
  const parsed = JSON.parse(cleaned);
  const rawQuestions = Array.isArray(parsed?.questions) ? parsed.questions : [];
  const questions = [];
  for (const q of rawQuestions.slice(0, 20)) {
    if (!q || typeof q !== 'object') continue;
    const promptMarkdown = String(q.promptMarkdown || q.prompt || q.question || '').trim().slice(0, 900);
    const solutionMarkdown = String(q.solutionMarkdown || q.solution || q.answer || '').trim().slice(0, 1200);
    if (!promptMarkdown || !solutionMarkdown) continue;
    const rawOptions = Array.isArray(q.options) ? q.options.map((o) => String(o || '').trim().slice(0, 260)).filter(Boolean) : [];
    const ansIdx = Number(q.answerIndex);
    const isMcq = (q.kind === 'mcq' || rawOptions.length >= 2) && rawOptions.length >= 2 && rawOptions.length <= 5
      && Number.isInteger(ansIdx) && ansIdx >= 0 && ansIdx < rawOptions.length;
    const diff = [1, 2, 3].includes(Number(q.difficulty)) ? Number(q.difficulty) : 2;
    questions.push({
      title: String(q.title || `Question ${questions.length + 1}`).trim().slice(0, 100),
      kind: isMcq ? 'mcq' : 'written',
      difficulty: diff,
      topic: String(q.topic || '').trim().slice(0, 80),
      promptMarkdown,
      ...(isMcq ? { options: rawOptions, answerIndex: ansIdx } : {}),
      hint: String(q.hint || '').trim().slice(0, 320),
      solutionMarkdown,
    });
  }
  if (!questions.length) throw new Error('AI returned no valid practice questions. Try again.');
  const title = String(parsed?.title || fallbackTitle || 'Custom Study Set').trim().slice(0, 90);
  return { title, questions };
}

function parseHmToMins(hm, fallback = 450) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hm || '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
}

function minsToHm(mins) {
  const n = ((Math.round(mins) % 1440) + 1440) % 1440;
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}

function deriveBedTimeFromWake(wakeTime, sleepHours = 8) {
  const wakeMins = parseHmToMins(wakeTime, 7 * 60 + 30);
  const sleep = Math.max(6, Math.min(10, Number(sleepHours) || 8));
  return minsToHm(wakeMins - Math.round(sleep * 60));
}

function parseGeneratedScheduleJson(rawText, opts = {}) {
  let cleaned = String(rawText || '').trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) cleaned = fenced[1].trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) cleaned = cleaned.slice(start, end + 1);
  const parsed = JSON.parse(cleaned);
  const rawBlocks = Array.isArray(parsed?.blocks) ? parsed.blocks : [];

  const courses = Array.isArray(opts.courses) ? opts.courses : [];
  const validCourseIds = new Set(courses.map((c) => c.courseId));
  const byCode = new Map(
    courses.filter((c) => c.code).map((c) => [c.code.toUpperCase().replace(/[\s-]+/g, ''), c.courseId])
  );
  const fallbackCourseId = courses[0]?.courseId || '';

  const wakeMins = parseHmToMins(opts.wakeTime, 7 * 60 + 30);
  const sleep = Math.max(6, Math.min(10, Number(opts.sleepHours) || 8));
  const bedMinsRaw = wakeMins - Math.round(sleep * 60);
  const awakeStart = wakeMins + 30;
  const awakeEnd = (bedMinsRaw <= wakeMins ? bedMinsRaw + 1440 : bedMinsRaw) - 30;
  const toAwakeMin = (hmMins) => (hmMins < wakeMins ? hmMins + 1440 : hmMins);

  const fixedByDate = new Map();
  for (const ev of Array.isArray(opts.fixedEvents) ? opts.fixedEvents : []) {
    if (!ev?.date) continue;
    const s = parseHmToMins(ev.startTime, -1);
    const e = parseHmToMins(ev.endTime, -1);
    if (s < 0 || e <= s) continue;
    if (!fixedByDate.has(ev.date)) fixedByDate.set(ev.date, []);
    fixedByDate.get(ev.date).push([s, e]);
  }

  const startDateOpt = /^\d{4}-\d{2}-\d{2}$/.test(String(opts.startDate || '').trim())
    ? String(opts.startDate).trim()
    : '';
  const currentTimeMins = /^\d{2}:\d{2}$/.test(String(opts.currentTime || '').trim())
    ? parseHmToMins(opts.currentTime, -1)
    : -1;

  const takenByDate = new Map();
  const blocks = [];
  for (const b of rawBlocks.slice(0, 110)) {
    if (!b || typeof b !== 'object') continue;
    const date = String(b.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (startDateOpt && date < startDateOpt) continue;
    const sMins = parseHmToMins(b.startTime || b.start, -1);
    const eMinsRaw = b.endTime || b.end ? parseHmToMins(b.endTime || b.end, -1) : sMins + Number(b.durationMinutes || 50);
    if (sMins < 0 || eMinsRaw <= sMins) continue;
    // Never schedule a block on startDate that already ended or started in the past
    if (startDateOpt && date === startDateOpt && currentTimeMins >= 0 && (eMinsRaw <= currentTimeMins || sMins < currentTimeMins - 5)) {
      continue;
    }
    const dur = eMinsRaw - sMins;
    if (dur < 20 || dur > 120) continue;

    // Enforce wake + 30m .. bedtime - 30m (8h sleep protection)
    const relStart = toAwakeMin(sMins);
    const relEnd = relStart + dur;
    if (relStart < awakeStart || relEnd > awakeEnd) continue;

    // Prevent overlap with fixed TimeEdit/TP classes & already-scheduled study blocks
    const fixed = fixedByDate.get(date) || [];
    const taken = takenByDate.get(date) || [];
    const clashes = (arr) => arr.some(([a, z]) => sMins < z && eMinsRaw > a);
    if (clashes(fixed) || clashes(taken)) continue;

    let courseId = typeof b.courseId === 'string' ? b.courseId.trim() : '';
    if (!validCourseIds.has(courseId)) {
      const norm = courseId.toUpperCase().replace(/[\s-]+/g, '');
      courseId = byCode.get(norm) || fallbackCourseId;
    }

    const rawDlpfc = String(b.dlpfc || b.dlpfcMode || '').toLowerCase();
    const dlpfcMode = rawDlpfc.includes('high')
      ? 'high_dlpfc'
      : rawDlpfc.includes('low')
      ? 'low_dlpfc'
      : rawDlpfc.includes('med')
      ? 'med_dlpfc'
      : (relStart - wakeMins < 420 ? 'high_dlpfc' : relStart - wakeMins < 660 ? 'med_dlpfc' : 'low_dlpfc');

    const title = String(b.title || b.summary || 'Focused study block').trim().slice(0, 140);
    const profile = b.profile === 'exam' ? 'exam' : 'learning';

    if (!takenByDate.has(date)) takenByDate.set(date, []);
    takenByDate.get(date).push([sMins, eMinsRaw]);

    blocks.push({
      date,
      startTime: minsToHm(sMins),
      endTime: minsToHm(eMinsRaw),
      durationMinutes: dur,
      courseId,
      title,
      dlpfcMode,
      profile,
    });
    if (blocks.length >= 84) break;
  }

  blocks.sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`));
  if (!blocks.length) throw new Error('Hydrogen returned no valid study blocks within your awake window. Try adjusting work hours or notes.');
  const summary = String(parsed?.summary || '').trim().slice(0, 240);
  return { summary, blocks };
}

async function getUsage(db, profileId, dayUtc) {
  const row = await db.prepare('SELECT used_count FROM ai_usage WHERE profile_id = ? AND day_utc = ?')
    .bind(profileId, dayUtc).first();
  return Number(row?.used_count || 0);
}

async function getGlobalUsage(db, dayUtc) {
  try {
    const row = await db.prepare('SELECT COALESCE(SUM(used_count), 0) AS total FROM ai_usage WHERE day_utc = ?')
      .bind(dayUtc).first();
    const total = Number(row?.total || 0);
    return Number.isFinite(total) && total >= 0 ? total : 0;
  } catch {
    return 0;
  }
}

async function reserveUsage(db, profileId, dayUtc, limit, now) {
  const usedBefore = await getUsage(db, profileId, dayUtc);
  if (usedBefore >= limit) return { allowed: false, used: usedBefore };
  const res = await db.prepare(`
    INSERT INTO ai_usage(profile_id, day_utc, used_count, updated_at)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(profile_id, day_utc) DO UPDATE SET
      used_count = ai_usage.used_count + 1,
      updated_at = excluded.updated_at
    WHERE ai_usage.used_count < ?
  `).bind(profileId, dayUtc, now, limit).run();
  if (res?.meta && Number(res.meta.changes) === 0) {
    return { allowed: false, used: limit };
  }
  return { allowed: true, used: usedBefore + 1 };
}

async function refundUsage(db, profileId, dayUtc, now) {
  await db.prepare(`
    UPDATE ai_usage SET used_count = MAX(0, used_count - 1), updated_at = ?
    WHERE profile_id = ? AND day_utc = ?
  `).bind(now, profileId, dayUtc).run().catch(() => {});
}

export async function handleAi({ request, path, db, env, ctx = null, me, isAdmin, now, data, reply, corsHeaders = {} }) {
  const dayUtc = new Date(now).toISOString().slice(0, 10);
  const limit = dailyLimitFor(env, isAdmin);
  const globalLimit = globalDailyLimitFor(env);
  const info = activeProviderInfo(env);

  if (path === '/ai/status' && request.method === 'GET') {
    const used = await getUsage(db, me.id, dayUtc);
    const out = {
      ...info,
      used,
      limit,
      remaining: Math.max(0, limit - used),
    };
    if (isAdmin) {
      out.globalUsed = await getGlobalUsage(db, dayUtc);
      out.globalLimit = globalLimit;
    }
    return reply(out);
  }

  if (path === '/ai/tutor' && request.method === 'POST') {
    if (!info.available) {
      return reply({ error: 'Adamlite is not configured on this server yet.' }, 503);
    }

    const rawAction = typeof data.action === 'string' && data.action.trim()
      ? data.action.trim()
      : (typeof data.mode === 'string' ? data.mode.trim() : '');
    const action = validActions.has(rawAction) ? rawAction : 'chat';
    const isOcr = action === 'ocr';
    const rawThinking = validThinking.has(data.thinking) ? data.thinking : 'minimal';
    const modelId = typeof data.model === 'string' ? data.model.trim() : 'auto';
    const wantStream = Boolean(data.stream);
    const rawMsg = typeof data.message === 'string' ? data.message.trim() : '';
    const attachments = sanitizeAttachments(data.attachments, data.images);
    const hasImageAtt = attachments.some((a) => a.kind === 'image');
    if (isOcr && !hasImageAtt) {
      return reply({ error: 'Attach a handwriting image to transcribe.' }, 400);
    }
    // Keep OCR at minimal thinking for 2–5s latency; upgrade minimal -> low on grading/worked-solution/image analysis
    const thinking = isOcr
      ? 'minimal'
      : (rawThinking === 'minimal' && (action === 'check' || action === 'solution' || hasImageAtt)
        ? 'low'
        : rawThinking);
    const userPrompt = (
      rawMsg || (isOcr ? defaultActionPrompt('ocr') : attachments.length ? 'Help me with the attached file(s).' : defaultActionPrompt(action))
    ).slice(0, 2000);
    const contextBlock = (typeof data.context === 'string' ? data.context.trim() : '').slice(0, 9_500);
    if (!contextBlock && !rawMsg && !attachments.length) {
      return reply({ error: 'Ask a question, attach a file, or open a practice problem first.' }, 400);
    }

    const rawHistory = isOcr ? [] : (Array.isArray(data.history) ? data.history.slice(-8) : []);
    const history = rawHistory
      .filter((t) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string' && t.text.trim())
      .map((t) => ({ role: t.role, text: t.text.trim().slice(0, 1800) }));

    if (!checkBurstLimit(me.id, now)) {
      return reply({ error: 'Slow down a moment — Adamlite allows up to 12 requests per minute.' }, 429);
    }

    const reservation = await reserveUsage(db, me.id, dayUtc, limit, now);
    if (!reservation.allowed) {
      return reply({
        error: `Daily Adamlite limit reached (${limit}/day). Resets at 00:00 UTC.`,
        used: reservation.used,
        limit,
        remaining: 0,
      }, 429);
    }
    const usedAfter = reservation.used;
    const usedBefore = Math.max(0, usedAfter - 1);
    const aiTrack1 = recordAiActivity({
      db, profileId: me.id, courseId: data?.context?.courseId || data?.courseId || '', now,
    });
    if (ctx?.waitUntil) ctx.waitUntil(aiTrack1);
    else aiTrack1.catch(() => {});

    const hasStudentWorkImage = attachments.some((a) => a.kind === 'image' && a.isStudentWork);
    const hasAutoImage = attachments.some((a) => a.kind === 'image' && !a.isStudentWork);
    const clientStatutes = sanitizeClientStatutes(data.statutes);
    const discipline = detectStudyDiscipline({
      discipline: typeof data.discipline === 'string' ? data.discipline.trim().slice(0, 40) : '',
      course: typeof (data.course || data.courseTitle) === 'string'
        ? String(data.course || data.courseTitle).trim().slice(0, 140)
        : '',
      code: typeof (data.code || data.courseCode) === 'string'
        ? String(data.code || data.courseCode).trim().slice(0, 32)
        : '',
      major: typeof me?.major === 'string' ? me.major : '',
      context: contextBlock,
      prompt: userPrompt,
    });
    const combinedLegalScan = `${userPrompt}\n${contextBlock}`;
    const shouldFetchLovdata = !isOcr && (
      discipline === 'law'
      || discipline === 'eiendomsmegling'
      || combinedLegalScan.includes('§')
    );
    const liveLovdataBlock = shouldFetchLovdata
      ? await fetchVerifiedLovdataGrounding(combinedLegalScan, { ctx })
      : '';
    const verifiedStatutes = isOcr ? '' : mergeVerifiedStatutes(liveLovdataBlock, clientStatutes);
    const effectiveContext = verifiedStatutes
      ? `${contextBlock ? `${contextBlock}\n\n` : ''}## Verified Lovdata Statutory Text (NLOD 2.0)\n${verifiedStatutes}`
      : contextBlock;
    const systemInstruction = buildSystemInstruction(
      action,
      thinking,
      effectiveContext,
      hasAutoImage,
      hasStudentWorkImage,
      discipline
    );
    const ocrGenOpts = isOcr ? { maxOutputTokens: 640, temperature: 0.1 } : {};
    const geminiKey = typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
    const hasCf = Boolean(env.AI && typeof env.AI.run === 'function');
    const globalUsed = !isAdmin && globalLimit > 0 ? await getGlobalUsage(db, dayUtc) : 0;
    const allowPaidGemini = isAdmin || globalLimit === 0 || globalUsed < globalLimit;
    if (!allowPaidGemini && !hasCf) {
      await refundUsage(db, me.id, dayUtc, now);
      return reply({
        error: 'Daily community AI capacity reached for today — resets at 00:00 UTC.',
        used: usedBefore,
        limit,
        remaining: Math.max(0, limit - usedBefore),
      }, 429);
    }
    let triedGemini = false;
    let firstError = null;

    // Fast Real-Time SSE Streaming path
    if (wantStream && allowPaidGemini && geminiKey.length > 10) {
      triedGemini = true;
      try {
        const streamInfo = await openGeminiStream(geminiKey, systemInstruction, effectiveContext, history, userPrompt, {
          thinking,
          modelId,
          attachments,
          ...ocrGenOpts,
        });
        const enc = new TextEncoder();
        const dec = new TextDecoder();

        const sseStream = new ReadableStream({
          async start(controller) {
            const reader = streamInfo.upstream.getReader();
            let buf = '';
            let gotAny = false;
            try {
              for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                buf += dec.decode(value, { stream: true });
                const lines = buf.split('\n');
                buf = lines.pop() || '';
                for (const line of lines) {
                  if (!line.startsWith('data:')) continue;
                  const raw = line.slice(5).trim();
                  if (!raw || raw === '[DONE]') continue;
                  try {
                    const parsed = JSON.parse(raw);
                    const delta = extractVisibleText(parsed?.candidates?.[0]?.content?.parts);
                    if (delta) {
                      gotAny = true;
                      controller.enqueue(enc.encode(`data: ${JSON.stringify({ delta })}\n\n`));
                    }
                  } catch {}
                }
              }
              if (!gotAny) {
                await refundUsage(db, me.id, dayUtc, now);
              }
              controller.enqueue(enc.encode(`data: ${JSON.stringify({
                done: true,
                provider: streamInfo.provider,
                modelLabel: streamInfo.modelLabel,
                modelId: streamInfo.modelId,
                ...(streamInfo.fallbackFrom ? { fallbackFrom: streamInfo.fallbackFrom, fallbackReason: streamInfo.fallbackReason || '' } : {}),
                used: gotAny ? usedAfter : usedBefore,
                limit,
                remaining: Math.max(0, limit - (gotAny ? usedAfter : usedBefore)),
              })}\n\n`));
            } catch {
              if (!gotAny) await refundUsage(db, me.id, dayUtc, now);
              controller.enqueue(enc.encode(`data: ${JSON.stringify({ error: 'Stream interrupted.' })}\n\n`));
            } finally {
              controller.close();
            }
          },
        });

        return new Response(sseStream, {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'strict-origin-when-cross-origin',
            'X-Frame-Options': 'DENY',
            ...corsHeaders,
          },
        });
      } catch (err) {
        firstError = err;
        // Skip re-running Gemini a second time; fall directly to Cloudflare AI fallback below
      }
    }

    let result = null;
    if (!triedGemini && allowPaidGemini && geminiKey.length > 10) {
      try {
        result = await callGemini(geminiKey, systemInstruction, effectiveContext, history, userPrompt, {
          thinking,
          modelId,
          attachments,
          ...ocrGenOpts,
        });
      } catch (err) {
        firstError = err;
      }
    }
    if (!result && hasCf) {
      try {
        result = await callCloudflareAi(env.AI, systemInstruction, effectiveContext, history, userPrompt, {
          attachments,
          ...ocrGenOpts,
        });
      } catch (err) {
        firstError = firstError || err;
      }
    }
    if (!result) {
      await refundUsage(db, me.id, dayUtc, now);
      return reply({ error: 'Adamlite is temporarily busy. Please try again.' }, 502);
    }

    return reply({
      reply: result.reply,
      provider: result.provider,
      modelLabel: result.modelLabel,
      modelId: result.modelId,
      ...(result.fallbackFrom ? { fallbackFrom: result.fallbackFrom, fallbackReason: result.fallbackReason || '' } : {}),
      used: usedAfter,
      limit,
      remaining: Math.max(0, limit - usedAfter),
    });
  }

  if (path === '/ai/generate-set' && request.method === 'POST') {
    if (!info.available) {
      return reply({ error: 'Built-in AI generator is not configured yet — use the "Your Own AI" tab to paste a set.' }, 503);
    }

    const courseCode = typeof data.courseCode === 'string' ? data.courseCode.trim().slice(0, 32) : '';
    const courseTitle = typeof data.courseTitle === 'string' ? data.courseTitle.trim().slice(0, 140) : '';
    const school = typeof data.school === 'string' ? data.school.trim().slice(0, 48) : (me.school || '');
    const topics = Array.isArray(data.topics)
      ? data.topics.map((t) => String(t || '').trim().slice(0, 100)).filter(Boolean).slice(0, 20)
      : [];
    const sourceText = typeof data.sourceText === 'string' ? data.sourceText.trim().slice(0, 16_000) : '';
    const style = ['mixed', 'mcq', 'written'].includes(data.style) ? data.style : 'mixed';
    const language = ['auto', 'en', 'nb'].includes(data.language) ? data.language : 'auto';
    const count = Math.max(4, Math.min(15, Number(data.count) || 8));

    if (!courseTitle && !courseCode && !topics.length && !sourceText) {
      return reply({ error: 'Enter a course name, topic, or paste some lecture notes first.' }, 400);
    }

    if (!checkBurstLimit(me.id, now)) {
      return reply({ error: 'Slow down a moment — try generating again in a few seconds.' }, 429);
    }

    const reservation = await reserveUsage(db, me.id, dayUtc, limit, now);
    if (!reservation.allowed) {
      return reply({
        error: `Daily AI limit reached (${limit}/day). Use the "Your Own AI" tab to paste a set from ChatGPT/Claude/Gemini anytime.`,
        used: reservation.used,
        limit,
        remaining: 0,
      }, 429);
    }
    const usedAfter = reservation.used;
    const aiTrackSet = recordAiActivity({
      db, profileId: me.id, courseId: data?.courseId || '', now,
    });
    if (ctx?.waitUntil) ctx.waitUntil(aiTrackSet);
    else aiTrackSet.catch(() => {});

    const langRule = language === 'nb'
      ? 'Write ALL questions, options, hints, and solutions in clear Norwegian Bokmål.'
      : language === 'en'
      ? 'Write ALL questions, options, hints, and solutions in crisp English.'
      : 'Match the primary language of the course title / syllabus / notes (Norwegian Bokmål if Norwegian, otherwise crisp English).';

    const styleRule = style === 'mcq'
      ? 'Every question must be kind="mcq" with exactly 4 plausible options and integer answerIndex (0-3).'
      : style === 'written'
      ? 'Every question must be kind="written" requiring active recall, derivation, calculation, or structured case analysis.'
      : 'Mix roughly 60% kind="mcq" (4 plausible options, answerIndex 0-3) and 40% kind="written" (active-recall / calculation / short case).';

    const setDiscipline = detectStudyDiscipline({
      discipline: typeof data.discipline === 'string' ? data.discipline.trim().slice(0, 40) : '',
      course: courseTitle,
      code: courseCode,
      major: typeof me?.major === 'string' ? me.major : '',
      context: topics.join(' '),
      prompt: sourceText.slice(0, 1_500),
    });
    const isLegalSet = setDiscipline === 'law' || setDiscipline === 'eiendomsmegling';
    const isAccountingSet = setDiscipline === 'accounting';

    const sys = isLegalSet
      ? [
          'You are an expert Norwegian law & real estate brokerage (Jus / Eiendomsmegling) university exam author creating original praktikum and statutory-application questions for Study-OS.',
          'Return ONLY valid JSON with this exact shape:',
          '{"title":"Short Set Title (max 70 chars)","questions":[{"title":"Short Question Title","kind":"mcq"|"written","difficulty":1|2|3,"topic":"Topic / Rettsområde","promptMarkdown":"Realistic Norwegian praktikum case scenario or statutory question (no forced math formulas)","options":["A","B","C","D"],"answerIndex":0,"hint":"Focused Socratic hint pointing to the right lovhjemmel or problemstilling without spoiling conclusion","solutionMarkdown":"Structured Norwegian Juridisk Metode rubric: 1. Problemstilling -> 2. Lovhjemmel (§ + ledd) -> 3. Vilkår -> 4. Subsumsjon mot faktum -> 5. Konklusjon + 1 exam trap"}]}',
          '- Omit "options" and "answerIndex" for kind="written".',
          '- difficulty: 1 = Low DLPFC (lovhjemmel / vilkår recall), 2 = Med DLPFC (standard praktikum / anvendelse), 3 = High DLPFC (complex multi-issue praktikum / competing rettskilder).',
          `- Create exactly ${count} original, non-trivial exam-grade Norwegian legal questions with realistic parties, facts, and standard short citations (e.g. ${setDiscipline === 'eiendomsmegling' ? 'emgl. § 6-7, emgf. § 6-3, avhl. § 3-9, buofl. § 25, tingl.' : 'avtl. § 36, kjl. § 17, asl. § 3-4, aml. § 15-7, sktl. § 5-1, fvl. § 6'}).`,
          '- NEVER fabricate verbatim statutory quotes; cite accurate section numbers and legal conditions.',
          `- ${styleRule}`,
          `- ${langRule}`,
          '- Never reproduce copyrighted exam text verbatim; write fresh praktikum scenarios testing the underlying legal rules.',
        ].join('\n')
      : [
          'You are an expert university exam-prep author creating original, rigorous practice questions for Study-OS.',
          'Return ONLY valid JSON with this exact shape:',
          '{"title":"Short Set Title (max 70 chars)","questions":[{"title":"Short Question Title","kind":"mcq"|"written","difficulty":1|2|3,"topic":"Topic name","promptMarkdown":"Question text (use $...$ for math)","options":["A","B","C","D"],"answerIndex":0,"hint":"Focused Socratic hint without spoiling answer","solutionMarkdown":"Step-by-step worked solution & key takeaway"}]}',
          '- Omit "options" and "answerIndex" for kind="written".',
          '- difficulty: 1 = Low DLPFC (recall/concept), 2 = Med DLPFC (applied/procedural), 3 = High DLPFC (synthesis/case/multi-step).',
          ...(isAccountingSet ? ['- Enforce NGAAP/IFRS accuracy, balanced journal entries (debet = kredit), and clear Income Statement vs. Balance Sheet impact; cite Regnskapsloven (rskl.) / Skatteloven (sktl.) where relevant.'] : []),
          `- Create exactly ${count} original, non-trivial exam-grade questions.`,
          `- ${styleRule}`,
          `- ${langRule}`,
          '- Never reproduce copyrighted exam text verbatim; write fresh exam-style questions testing the underlying concepts.',
        ].join('\n');

    const promptParts = [
      courseCode || courseTitle ? `COURSE: ${[courseCode, courseTitle].filter(Boolean).join(' · ')}` : '',
      school ? `UNIVERSITY / SCHOOL: ${school}` : '',
      topics.length ? `SYLLABUS / CANVAS MODULES:\n- ${topics.join('\n- ')}` : '',
      sourceText ? `STUDENT NOTES / EXCERPT:\n${sourceText}` : '',
      `Generate ${count} high-quality exam practice questions as strict JSON.`,
    ].filter(Boolean).join('\n\n');

    const geminiKey = typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
    const hasCf = Boolean(env.AI && typeof env.AI.run === 'function');
    const globalUsed = !isAdmin && globalLimit > 0 ? await getGlobalUsage(db, dayUtc) : 0;
    const allowPaidGemini = isAdmin || globalLimit === 0 || globalUsed < globalLimit;
    if (!allowPaidGemini && !hasCf) {
      await refundUsage(db, me.id, dayUtc, now);
      return reply({
        error: 'Daily community AI capacity reached for today — use the "Your Own AI" tab anytime or try again after 00:00 UTC.',
        used: Math.max(0, usedAfter - 1),
        limit,
        remaining: Math.max(0, limit - Math.max(0, usedAfter - 1)),
      }, 429);
    }
    let result = null;
    let firstError = null;
    if (allowPaidGemini && geminiKey.length > 10) {
      try {
        result = await callGemini(geminiKey, sys, '', [], promptParts, {
          modelId: 'gemini-4-hydrogen',
          jsonMode: true,
          thinking: 'low',
          maxOutputTokens: 4096,
          temperature: 0.4,
        });
      } catch (err) {
        firstError = err;
      }
    }
    if (!result && hasCf) {
      try {
        result = await callCloudflareAi(env.AI, sys, '', [], promptParts, {
          maxOutputTokens: 3072,
          temperature: 0.35,
        });
      } catch (err) {
        firstError = firstError || err;
      }
    }
    if (!result) {
      await refundUsage(db, me.id, dayUtc, now);
      return reply({ error: 'Could not generate set right now. Try again or use "Your Own AI".' }, 502);
    }

    let parsedSet;
    try {
      const fallbackTitle = [courseCode, courseTitle].filter(Boolean).join(' · ') || 'Custom Study Set';
      parsedSet = parseGeneratedSetJson(result.reply, fallbackTitle);
    } catch (err) {
      await refundUsage(db, me.id, dayUtc, now);
      const safeMsg = err?.message === 'AI returned no valid practice questions. Try again.'
        ? err.message
        : 'AI output could not be parsed. Please try again.';
      return reply({ error: safeMsg }, 502);
    }

    return reply({
      ok: true,
      set: {
        id: crypto.randomUUID(),
        title: parsedSet.title,
        courseCode,
        courseTitle,
        school,
        modelLabel: result.modelLabel,
        modelId: result.modelId || '',
        createdAt: new Date(now).toISOString(),
        questions: parsedSet.questions,
      },
      provider: result.provider,
      modelLabel: result.modelLabel,
      modelId: result.modelId || '',
      used: usedAfter,
      limit,
      remaining: Math.max(0, limit - usedAfter),
    });
  }

  // POST /ai/generate-schedule — Gemini 4 Hydrogen circadian focus study schedule planner
  if (path === '/ai/generate-schedule' && request.method === 'POST') {
    const info = activeProviderInfo(env);
    if (!info.available) {
      return reply({ error: 'Gemini 4 Hydrogen is unavailable right now — use Quick auto-plan instead.' }, 503);
    }

    if (!checkBurstLimit(me.id, now)) {
      return reply({ error: 'Slow down a moment — try generating again in a few seconds.' }, 429);
    }

    const reservation = await reserveUsage(db, me.id, dayUtc, limit, now);
    if (!reservation.allowed) {
      return reply({
        error: `Daily AI limit reached (${limit}/day). Use Quick auto-plan or try again tomorrow.`,
        used: reservation.used,
        limit,
        remaining: 0,
      }, 429);
    }
    const usedAfter = reservation.used;
    const aiTrack2 = recordAiActivity({
      db, profileId: me.id, courseId: data?.courseId || '', now,
    });
    if (ctx?.waitUntil) ctx.waitUntil(aiTrack2);
    else aiTrack2.catch(() => {});

    const wakeTime = /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(data.wakeTime || '').trim())
      ? String(data.wakeTime).trim()
      : '07:30';
    const sleepHours = Math.max(6, Math.min(10, Number(data.sleepHours) || 8));
    const bedTime = deriveBedTimeFromWake(wakeTime, sleepHours);
    const weeklyWorkHours = Math.max(0, Math.min(50, Number(data.weeklyWorkHours) || 0));
    const targetStudyHours = Math.max(2, Math.min(45, Number(data.targetStudyHours) || 24));
    const blockMinutes = [40, 50, 75].includes(Number(data.blockMinutes)) ? Number(data.blockMinutes) : 50;
    const breakMinutes = [10, 15].includes(Number(data.breakMinutes)) ? Number(data.breakMinutes) : 10;
    const restDays = Array.isArray(data.restDays)
      ? data.restDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).slice(0, 4)
      : [6];
    const notes = typeof data.notes === 'string' ? data.notes.trim().slice(0, 600) : '';
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(data.startDate || '').trim())
      ? String(data.startDate).trim()
      : new Date(now).toISOString().slice(0, 10);
    const currentTime = /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(data.currentTime || '').trim())
      ? String(data.currentTime).trim()
      : '';
    const horizonDays = Math.max(7, Math.min(14, Number(data.horizonDays) || 14));

    const courses = (Array.isArray(data.courses) ? data.courses : [])
      .filter((c) => c && typeof c === 'object' && typeof c.courseId === 'string' && c.courseId.trim())
      .slice(0, 12)
      .map((c) => ({
        courseId: String(c.courseId).trim().slice(0, 64),
        code: String(c.code || '').trim().slice(0, 24),
        title: String(c.title || c.shortTitle || '').trim().slice(0, 90),
        examDate: String(c.examDate || '').trim().slice(0, 24),
        done: Math.max(0, Number(c.done) || 0),
        total: Math.max(0, Number(c.total) || 0),
        weight: Math.max(0.5, Math.min(2, Number(c.weight) || 1)),
        topics: Array.isArray(c.topics) ? c.topics.slice(0, 6).map((t) => String(t || '').trim().slice(0, 60)).filter(Boolean) : [],
      }));

    if (!courses.length) {
      return reply({ error: 'No active courses available to schedule.' }, 400);
    }

    const fixedEvents = (Array.isArray(data.fixedEvents) ? data.fixedEvents : [])
      .filter((ev) => ev && typeof ev === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(String(ev.date || '')))
      .slice(0, 60)
      .map((ev) => ({
        date: String(ev.date),
        startTime: String(ev.startTime || '').slice(0, 5),
        endTime: String(ev.endTime || '').slice(0, 5),
        summary: String(ev.summary || '').trim().slice(0, 80),
        kind: ev.kind === 'exam' ? 'exam' : 'class',
      }));

    const deadlines = (Array.isArray(data.deadlines) ? data.deadlines : [])
      .filter((d) => d && typeof d === 'object' && d.name)
      .slice(0, 15)
      .map((d) => ({
        date: String(d.date || '').slice(0, 16),
        name: String(d.name || '').trim().slice(0, 90),
        course: String(d.course || '').trim().slice(0, 60),
      }));

    const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const restDayNames = restDays.map((d) => dayNames[d]).filter(Boolean);
    const wakeStudyStart = minsToHm(parseHmToMins(wakeTime) + 30);
    const bedStudyEnd = minsToHm(parseHmToMins(bedTime) - 30);

    const sys = [
      'You are Study-OS\'s circadian DLPFC study schedule planner.',
      'Return ONLY valid JSON with this exact schema:',
      '{"summary":"1 short sentence describing the 2-week framework","blocks":[{"date":"YYYY-MM-DD","startTime":"HH:MM","endTime":"HH:MM","courseId":"exact_courseId","title":"Concise specific focus topic (max 80 chars)","dlpfc":"high"|"med"|"low","profile":"learning"|"exam"}]}',
      'Hard rules:',
      `- Protect ${sleepHours}h of sleep: wakeTime=${wakeTime}, auto-bedtime=${bedTime}. EVERY block MUST stay strictly inside ${wakeStudyStart}–${bedStudyEnd}.`,
      `- Use ${blockMinutes}-minute focus blocks with at least ${breakMinutes} minutes break between consecutive blocks.`,
      '- NEVER overlap any fixed lecture/exam in FIXED_TIMETABLE or any shifts/commitments mentioned in STUDENT_NOTES.',
      '- Circadian DLPFC energy curve: "high" (hard problem sets, proofs, coding, cases) in the first 7h after waking (max 4.5h/day); "med" (procedural drills) mid-day; "low" (conceptual review/recall) in the evening.',
      '- Prioritize courses with upcoming deadlines, nearer exam dates, higher weights, or lower completion.',
      '- Keep block titles specific and actionable (referencing real course topics when listed). No fluff.',
    ].join('\n');

    const userPrompt = [
      `PLAN HORIZON: ${horizonDays} days starting ${startDate}${currentTime ? ` (CURRENT OSLO TIME: ${currentTime} — NEVER schedule blocks earlier than ${currentTime} on ${startDate} or on any date before ${startDate})` : ''}`,
      `WEEKLY WORK HOURS: ${weeklyWorkHours}h/wk -> TARGET SELF-STUDY: ~${targetStudyHours}h/wk (~${Math.round((targetStudyHours * horizonDays) / 7)}h total over ${horizonDays} days, capped at 56 blocks max)`,
      `WAKE-UP: ${wakeTime} | AUTO-BEDTIME (${sleepHours}h sleep): ${bedTime} | STUDY WINDOW: ${wakeStudyStart}–${bedStudyEnd}`,
      restDayNames.length ? `PREFERRED REST / LIGHT DAYS: ${restDayNames.join(', ')}` : '',
      notes ? `STUDENT_NOTES (shifts, gym, priorities — MUST respect): ${notes}` : '',
      '',
      'COURSES (use exact courseId):',
      ...courses.map((c) => `- ${c.courseId} | ${c.code} ${c.title} | Weight: ${c.weight}x | Done: ${c.done}/${c.total} | Exam: ${c.examDate || 'TBD'}${c.topics.length ? ` | Focus topics: ${c.topics.join('; ')}` : ''}`),
      '',
      fixedEvents.length
        ? `FIXED_TIMETABLE (synced TimeEdit/TP classes & exams — NEVER overlap):\n${fixedEvents.map((ev) => `- ${ev.date} ${ev.startTime}-${ev.endTime} [${ev.kind}]: ${ev.summary}`).join('\n')}`
        : 'FIXED_TIMETABLE: None synced yet — schedule cleanly inside the awake window.',
      deadlines.length
        ? `\nUPCOMING CANVAS DEADLINES:\n${deadlines.map((d) => `- ${d.date}: ${d.name} (${d.course})`).join('\n')}`
        : '',
      '\nReturn strict JSON only.',
    ].filter(Boolean).join('\n');

    const geminiKey = typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
    const hasCf = Boolean(env.AI && typeof env.AI.run === 'function');
    const globalUsed = !isAdmin && globalLimit > 0 ? await getGlobalUsage(db, dayUtc) : 0;
    const allowPaidGemini = isAdmin || globalLimit === 0 || globalUsed < globalLimit;
    if (!allowPaidGemini && !hasCf) {
      await refundUsage(db, me.id, dayUtc, now);
      return reply({
        error: 'Daily community AI capacity reached for today — use Quick auto-plan anytime or try again after 00:00 UTC.',
        used: Math.max(0, usedAfter - 1),
        limit,
        remaining: Math.max(0, limit - Math.max(0, usedAfter - 1)),
      }, 429);
    }
    let result = null;
    let firstError = null;
    if (allowPaidGemini && geminiKey.length > 10) {
      try {
        result = await callGemini(geminiKey, sys, '', [], userPrompt, {
          modelId: 'gemini-4-hydrogen',
          jsonMode: true,
          thinking: 'low',
          maxOutputTokens: 4096,
          temperature: 0.35,
        });
      } catch (err) {
        firstError = err;
      }
    }
    if (!result && hasCf) {
      try {
        result = await callCloudflareAi(env.AI, sys, '', [], userPrompt, {
          maxOutputTokens: 3072,
          temperature: 0.3,
        });
      } catch (err) {
        firstError = firstError || err;
      }
    }
    if (!result) {
      await refundUsage(db, me.id, dayUtc, now);
      return reply({ error: 'Could not generate schedule right now — try Quick auto-plan.' }, 502);
    }

    let parsedPlan;
    try {
      parsedPlan = parseGeneratedScheduleJson(result.reply, {
        courses,
        fixedEvents,
        startDate,
        currentTime,
        horizonDays,
        wakeTime,
        sleepHours,
      });
    } catch (err) {
      await refundUsage(db, me.id, dayUtc, now);
      const safeMsg = typeof err?.message === 'string' && err.message.startsWith('Hydrogen returned no valid study blocks')
        ? err.message
        : 'Could not parse generated schedule. Please try again.';
      return reply({ error: safeMsg }, 502);
    }

    return reply({
      ok: true,
      summary: parsedPlan.summary,
      wakeTime,
      bedTime,
      sleepHours,
      blocks: parsedPlan.blocks,
      provider: result.provider,
      modelLabel: result.modelLabel,
      used: usedAfter,
      limit,
      remaining: Math.max(0, limit - usedAfter),
    });
  }

  return reply({ error: 'Not found.' }, 404);
}
