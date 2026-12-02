/* Study-OS Local Past-Exam PDF Parser & Copyright-Safe Blueprint Extractor (UMD-lite)
 *
 * Runs 100% locally in the student's browser (under Åndsverkloven § 26 private use)
 * to convert their own downloaded past-exam PDFs (and optional solution/sensorveiledning
 * PDFs) into an interactive Study-OS timed exam or FSRS practice playlist.
 *
 * `extractCopyrightSafeBlueprint()` strips 100% of verbatim question/solution text and
 * emits ONLY non-copyrightable structural statistics (duration, question count, MCQ vs
 * written mix, topic weight percentages, and concept tags) for optional community sharing.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.StudyExamPdfParser = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const COURSE_CODE_RE = /\b([A-ZÆØÅ]{2,6})\s*[- ]?\s*(\d{2,5}[A-ZÆØÅ]?)\b/g;
  const SKIP_CODE_PREFIXES = new Set([
    'SIDE', 'PAGE', 'DEL', 'PART', 'TASK', 'FIG', 'TAB', 'KAP', 'SEC',
    'NOK', 'USD', 'EUR', 'ISBN', 'ISSN', 'HTTP', 'HTTPS', 'PDF', 'MCQ',
    'TIME', 'MIN', 'MAX', 'OBS', 'NB', 'EX', 'NR', 'NO',
  ]);

  const TOPIC_LEXICON = [
    { label: 'Derivatives & Optimization', nb: 'Derivasjon & optimalisering', re: /\b(?:deriver|derivativ|stasjonær|stationary|maksimum|minimum|ekstremal|lagrange|kuhn.?tucker|partiellderiver|partial\s+deriv|hessian|optimis|optimiz|elastisitet|elasticity|kjerneregel|chain\s+rule)\b/i },
    { label: 'Integrals & Differential Equations', nb: 'Integrasjon & differensialligninger', re: /\b(?:integral|integrer|antideriv|differensialligning|differential\s+equation|areal|area\s+under|substitusjon|delvis\s+integrasjon)\b/i },
    { label: 'Linear Algebra & Matrices', nb: 'Lineær algebra & matriser', re: /\b(?:matrise|matrix|matrices|determinant|egenverdi|eigenvalue|vektor|vector|gauss|invers\s+matrise|lineær\s+uavhengig)\b/i },
    { label: 'Financial Math & NPV', nb: 'Finansmatematikk & nåverdi', re: /\b(?:nåverdi|npv|internrente|irr|annuitet|annuity|rente|compound\s+interest|diskonter|discount\s+rate|sluttverdi|rekke|geometrisk\s+rekke)\b/i },
    { label: 'Functions, Logs & Algebra', nb: 'Funksjoner, logaritmer & algebra', re: /\b(?:logaritm|eksponential|ln\s*\(|polynom|inverse?\s+function|grenseverdi|limit|kontinuitet|asymptot|ulikhet|inequality)\b/i },
    { label: 'Microeconomics & Markets', nb: 'Mikroøkonomi & markeder', re: /\b(?:tilbud|etterspørsel|supply|demand|likevekt|equilibrium|monopol|oligopol|duopol|cournot|bertrand|konsumentoverskudd|consumer\s+surplus|dødvektstap|deadweight\s+loss|eksternalitet|externality|spillteori|game\s+theory|nash)\b/i },
    { label: 'Macroeconomics & Policy', nb: 'Makroøkonomi & politikk', re: /\b(?:bnp|gdp|inflasjon|inflation|arbeidsledighet|unemployment|pengepolitikk|monetary\s+policy|finanspolitikk|fiscal\s+policy|sentralbank|central\s+bank|phillips|is.?lm|ws.?ps|valutakurs|exchange\s+rate|konjunktur)\b/i },
    { label: 'Financial Accounting & Statements', nb: 'Finansregnskap & årsregnskap', re: /\b(?:balanse|balance\s+sheet|resultatregnskap|income\s+statement|kontantstrøm|cash\s+flow|egenkapital|equity|avskrivning|depreciation|varelager|inventory|fifo|lifo|debet|kredit|journal\s+entry|regnskapslov|ifrs|konsernregnskap)\b/i },
    { label: 'Corporate Finance & Valuation', nb: 'Finansiering, kostnad & lønnsomhet', re: /\b(?:wacc|capm|beta|kapitalkostnad|cost\s+of\s+capital|portefølje|portfolio|obligasjon|bond|aksje|valuation|bidragskalkyle|dekningsbidrag|nullpunkt|break.?even|kalkyle|budsjett|budget)\b/i },
    { label: 'Statistics & Econometrics', nb: 'Statistikk & økonometri', re: /\b(?:regresjon|regression|ols|hypotesetest|hypothesis\s+test|p.?verdi|p.?value|konfidensintervall|confidence\s+interval|normalfordel|normal\s+dist|standardavvik|variance|sannsynlighet|probability|bayes|korrelasjon|correlation)\b/i },
    { label: 'Python, Data & Algorithms', nb: 'Programmering, data & algoritmer', re: /\b(?:python|pandas|dataframe|numpy|funksjon|def\s+\w+|for\s+\w+\s+in|rekursjon|recursion|algoritme|algorithm|sql|select\s+.+\s+from|kompleksitet|big.?o|dict|liste|json|csv)\b/i },
    { label: 'Organization & Leadership', nb: 'Organisasjon & ledelse', re: /\b(?:ledelse|leadership|motivasjon|motivation|organisasjonskultur|culture|team|makt|power|konflikt|conflict|beslutning|decision.?making|transformational|transactional|struktur|endringsledelse|change\s+management)\b/i },
    { label: 'Law & Legal Method', nb: 'Jus & juridisk metode', re: /\b(?:avtaleloven|kjøpsloven|erstatning|rettskilde|lovdata|høyesterett|forarbeider|reelle\s+hensyn|§\s*\d+|fullmakt|ugyldighet|mislighold|heving|forvaltningsloven|aksjeloven)\b/i },
    { label: 'Philosophy, Ethics & Exphil', nb: 'Filosofi, etikk & ex.phil.', re: /\b(?:kant|aristoteles|aristotle|platon|plato|utilitarism|pliktetikk|dydsetikk|virtue\s+ethics|epistemologi|popper|kuhn|vitenskapsteori|descartes|hume|locke|rawls|etikk|ethics)\b/i },
  ];

  function normalizePagesInput(input) {
    if (typeof input === 'string') {
      // Support `[Page N]` markers or plain raw text
      const chunks = input.split(/\n?\[Page\s+(\d+)\]\s*/i);
      if (chunks.length >= 3) {
        const out = [];
        for (let i = 1; i < chunks.length; i += 2) {
          out.push({ page: Number(chunks[i]) || Math.ceil(i / 2), text: String(chunks[i + 1] || '') });
        }
        return out;
      }
      return [{ page: 1, text: input }];
    }
    if (Array.isArray(input)) {
      return input
        .map((p, idx) => {
          if (typeof p === 'string') return { page: idx + 1, text: p };
          return {
            page: Number(p?.page) || idx + 1,
            text: String(p?.text || ''),
          };
        })
        .filter((p) => p.text.trim().length > 0);
    }
    return [];
  }

  function cleanRunningHeadersAndFooters(pages) {
    if (pages.length < 2) {
      return pages.map((p) => ({
        page: p.page,
        lines: p.text.split(/\r?\n/).map((l) => l.trimEnd()),
      }));
    }
    const edgeCounts = new Map();
    const rawPages = pages.map((p) => {
      const lines = p.text.split(/\r?\n/).map((l) => l.trimEnd());
      const nonEmpty = lines.filter((l) => l.trim());
      const edgeCandidates = [
        nonEmpty[0] || '',
        nonEmpty[1] || '',
        nonEmpty[nonEmpty.length - 1] || '',
        nonEmpty[nonEmpty.length - 2] || '',
      ];
      const seenOnPage = new Set();
      for (const c of edgeCandidates) {
        const norm = c.trim().replace(/\b\d+\b/g, '#').toLowerCase();
        if (norm && norm.length <= 90 && !seenOnPage.has(norm)) {
          seenOnPage.add(norm);
          edgeCounts.set(norm, (edgeCounts.get(norm) || 0) + 1);
        }
      }
      return { page: p.page, lines };
    });

    const threshold = Math.max(2, Math.ceil(pages.length * 0.6));
    const pageNumRe = /^(?:side|page)\s+\d+(?:\s*(?:av|of|\/)\s*\d+)?$|^\d+\s*\/\s*\d+$/i;
    const questionHeadRe = /^\s*(?:Oppgave|Question|Problem|Task|Spørsmål|Exercise|Case|Del|Part)\s+\d{1,2}\b/i;

    return rawPages.map((p) => {
      const cleaned = [];
      const nonEmptyIdx = [];
      p.lines.forEach((l, i) => {
        if (l.trim()) nonEmptyIdx.push(i);
      });
      const edgeIdx = new Set([
        nonEmptyIdx[0],
        nonEmptyIdx[1],
        nonEmptyIdx[nonEmptyIdx.length - 1],
        nonEmptyIdx[nonEmptyIdx.length - 2],
      ]);
      p.lines.forEach((l, i) => {
        const trimmed = l.trim();
        if (pageNumRe.test(trimmed)) return;
        if (edgeIdx.has(i) && !questionHeadRe.test(trimmed)) {
          const norm = trimmed.replace(/\b\d+\b/g, '#').toLowerCase();
          if (norm && (edgeCounts.get(norm) || 0) >= threshold) return;
        }
        cleaned.push(l);
      });
      return { page: p.page, lines: cleaned };
    });
  }

  function detectExamMetadata(fullText, fileName = '') {
    const cleanFile = String(fileName || '').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ');
    const head = `${cleanFile}\n${fullText.slice(0, 2600)}`;
    const low = head.toLowerCase();

    // Language detection
    const nbHits = (low.match(/\b(?:oppgave|eksamen|besvar|poeng|hjelpemidler|timer|høst|vår|vekt|del\s+\d|riktig\s+svar|sensorveiledning)\b/g) || []).length;
    const enHits = (low.match(/\b(?:question|problem|exam|answer|points|hours|autumn|spring|weight|part\s+\d|multiple\s+choice|solution)\b/g) || []).length;
    const language = nbHits >= enHits && nbHits > 0 ? 'nb' : 'en';

    // Course code detection
    let courseCode = '';
    const codeMatches = [...head.matchAll(COURSE_CODE_RE)];
    for (const m of codeMatches) {
      const prefix = m[1].toUpperCase();
      if (SKIP_CODE_PREFIXES.has(prefix)) continue;
      if (m[2].length === 4 && /^20[12]\d$/.test(m[2])) continue; // Avoid years like H 2024
      courseCode = `${prefix}${m[0].includes('-') ? '-' : ' '}${m[2].toUpperCase()}`.replace(/\s+/g, ' ').trim();
      break;
    }

    // Semester & year detection
    let semester = '';
    const semMatch = head.match(/\b(Høst|Host|Vår|Var|Autumn|Fall|Spring|Kont(?:inuasjon)?)\s*[-/]?\s*(20[12]\d)\b/i)
      || head.match(/\b(20[12]\d)\s*[-/]?\s*(Høst|Host|Vår|Var|Autumn|Fall|Spring)\b/i)
      || head.match(/\b([HV])(2[0-9])\b/);
    if (semMatch) {
      if (semMatch[1].length === 1 && /^\d{2}$/.test(semMatch[2])) {
        semester = `${semMatch[1].toUpperCase() === 'H' ? (language === 'nb' ? 'Høst' : 'Autumn') : (language === 'nb' ? 'Vår' : 'Spring')} 20${semMatch[2]}`;
      } else if (/^20/.test(semMatch[1])) {
        semester = `${semMatch[2]} ${semMatch[1]}`;
      } else {
        semester = `${semMatch[1]} ${semMatch[2]}`;
      }
      semester = semester.replace(/^host/i, 'Høst').replace(/^var/i, 'Vår');
    }

    // Duration detection
    let durationMin = 180;
    const durMatch = head.match(/\b(\d+(?:[.,]\d+)?)\s*(timer?|hours?|hrs?)\b/i)
      || head.match(/\b(\d{2,3})\s*(minutter|minutes|min)\b/i);
    if (durMatch) {
      const val = Number(durMatch[1].replace(',', '.'));
      const unit = durMatch[2].toLowerCase();
      if (Number.isFinite(val) && val > 0) {
        if (unit.startsWith('t') || unit.startsWith('h')) {
          durationMin = Math.max(30, Math.min(720, Math.round(val * 60)));
        } else {
          durationMin = Math.max(20, Math.min(720, Math.round(val)));
        }
      }
    } else if (/hjemmeeksamen|take-home|home\s+exam/i.test(head)) {
      durationMin = 240;
    }

    // Exam format label
    let examFormat = language === 'nb' ? `Skoleeksamen ${Math.round(durationMin / 60)}t` : `Written Exam ${Math.round(durationMin / 60)}h`;
    if (/flowmulti/i.test(head)) examFormat = `WISEflow FLOWmulti ${Math.round(durationMin / 60)}h`;
    else if (/hjemmeeksamen|take-home|home\s+exam/i.test(head)) examFormat = language === 'nb' ? 'Hjemmeeksamen' : 'Home Exam';
    else if (/multiple\s+choice|flervalg/i.test(head)) examFormat = `MCQ Exam ${Math.round(durationMin / 60)}h`;

    return {
      courseCode,
      semester,
      durationMin,
      language,
      examFormat,
    };
  }

  function extractWeightInfo(text) {
    const pctM = text.match(/\b(\d{1,3})\s*%/);
    const ptsM = text.match(/\b(\d{1,3}(?:[.,]\d+)?)\s*(?:poeng|points?|pts\.?|p\b)/i);
    return {
      weightPct: pctM ? Math.min(100, Math.max(1, Number(pctM[1]))) : null,
      points: ptsM ? Number(ptsM[1].replace(',', '.')) : null,
    };
  }

  function classifyTopic(text, language = 'en', customTopics = []) {
    const low = text.toLowerCase();
    // 1. Check user/course synced topic names first for exact course-aligned tagging
    if (Array.isArray(customTopics) && customTopics.length) {
      let bestTopic = '';
      let bestScore = 0;
      for (const rawT of customTopics) {
        const tName = typeof rawT === 'string' ? rawT : (rawT?.title || rawT?.name || '');
        if (!tName) continue;
        const words = tName.toLowerCase().split(/[^a-zæøå0-9]+/).filter((w) => w.length >= 4);
        let hits = 0;
        for (const w of words) {
          if (low.includes(w)) hits += 1;
        }
        if (hits > bestScore) {
          bestScore = hits;
          bestTopic = tName.slice(0, 80);
        }
      }
      if (bestScore >= 1 && bestTopic) return bestTopic;
    }

    // 2. Fallback to curated university subject lexicon
    let best = null;
    let bestHits = 0;
    for (const entry of TOPIC_LEXICON) {
      const m = text.match(new RegExp(entry.re.source, 'gi'));
      const c = m ? m.length : 0;
      if (c > bestHits) {
        bestHits = c;
        best = entry;
      }
    }
    if (best) return language === 'nb' ? best.nb : best.label;
    return language === 'nb' ? 'Eksamensoppgave' : 'Exam Problem';
  }

  function extractMcqFromBody(bodyText) {
    // Detect A) ... B) ... C) ... D) ... options at start of lines or clearly separated
    const optRe = /(?:^|\n)\s*(?:\(([A-E])\)|([A-E])[\)\.\:])\s+([^\n]+(?:\n(?!\s*(?:\([A-E]\)|[A-E][\)\.\:])\s+)[^\n]+)*)/g;
    const matches = [...bodyText.matchAll(optRe)];
    if (matches.length < 2 || matches.length > 5) return null;

    const letters = matches.map((m) => (m[1] || m[2]).toUpperCase());
    // Must start with A and follow alphabetical order A, B, C...
    const expected = ['A', 'B', 'C', 'D', 'E'].slice(0, letters.length);
    if (letters.join('') !== expected.join('')) return null;

    const firstIdx = matches[0].index;
    const stem = bodyText.slice(0, firstIdx).trim();
    if (stem.length < 10) return null;

    const options = matches.map((m) => m[3].replace(/\s+/g, ' ').trim().slice(0, 260));
    if (options.some((o) => !o)) return null;

    return { stem, options };
  }

  function segmentQuestions(cleanedPages) {
    const flatLines = [];
    for (const p of cleanedPages) {
      for (const line of p.lines) {
        flatLines.push({ page: p.page, text: line });
      }
    }

    // Strategy 1: Explicit Oppgave / Question / Problem / Task / Spørsmål / Del markers
    const explicitRe = /^\s*(?:Oppgave|Question|Problem|Task|Spørsmål|Exercise|Case)\s+(\d{1,2})\b(?:\s*[:.\-–—]\s*|\s*\(|\s+|$)/i;
    // Strategy 2: Fallback top-level numbered items ("1. ...", "2. ...") when explicit markers are absent
    const numericRe = /^\s*(\d{1,2})\.\s+([A-ZÆØÅ].{8,})/;

    let starts = [];
    flatLines.forEach((entry, idx) => {
      const m = entry.text.match(explicitRe);
      if (m) {
        const num = Number(m[1]);
        if (num >= 1 && num <= 60) {
          starts.push({ idx, num, page: entry.page, headerLine: entry.text.trim() });
        }
      }
    });

    // Deduplicate repeated header lines with the same consecutive question number (e.g., "Oppgave 1 (forts.)")
    if (starts.length) {
      const dedup = [];
      for (const s of starts) {
        if (dedup.length && dedup[dedup.length - 1].num === s.num) continue;
        dedup.push(s);
      }
      starts = dedup;
    }

    if (starts.length < 2) {
      const numStarts = [];
      let expectedNext = 1;
      flatLines.forEach((entry, idx) => {
        const m = entry.text.match(numericRe);
        if (m) {
          const num = Number(m[1]);
          if (num === expectedNext || (numStarts.length > 0 && num === numStarts[numStarts.length - 1].num + 1)) {
            numStarts.push({ idx, num, page: entry.page, headerLine: entry.text.trim() });
            expectedNext = num + 1;
          }
        }
      });
      if (numStarts.length >= 2) {
        starts = numStarts;
      }
    }

    // Strategy 3: Page-level fallback if the exam has zero standard numbering
    if (!starts.length) {
      return cleanedPages
        .map((p, i) => ({
          num: i + 1,
          page: p.page,
          title: `Page ${p.page}`,
          rawText: p.lines.join('\n').trim(),
        }))
        .filter((x) => x.rawText.length >= 25);
    }

    const blocks = [];
    for (let i = 0; i < starts.length; i++) {
      const cur = starts[i];
      const nextIdx = i + 1 < starts.length ? starts[i + 1].idx : flatLines.length;
      const slice = flatLines.slice(cur.idx, nextIdx).map((l) => l.text);
      const rawText = slice.join('\n').replace(/\n{3,}/g, '\n\n').trim();
      if (rawText.length < 15) continue;
      blocks.push({
        num: cur.num,
        page: cur.page,
        title: cur.headerLine.slice(0, 96),
        rawText,
      });
    }
    return blocks;
  }

  function parseExamPdfPages(input, opts = {}) {
    const pages = normalizePagesInput(input);
    if (!pages.length) {
      return {
        meta: { courseCode: opts.courseCode || '', semester: '', durationMin: 180, language: 'en', examFormat: 'Written Exam 3h', totalPages: 0 },
        questions: [],
        warnings: ['No selectable text found in this PDF. (Scanned image PDFs need OCR first.)'],
      };
    }

    const rawFirstPages = pages.slice(0, 2).map((p) => p.text).join('\n\n');
    const cleanedPages = cleanRunningHeadersAndFooters(pages);
    const fullText = cleanedPages.map((p) => p.lines.join('\n')).join('\n\n');
    const detected = detectExamMetadata(rawFirstPages || fullText, opts.fileName || '');
    const meta = {
      ...detected,
      courseCode: String(opts.courseCode || detected.courseCode || '').trim(),
      courseTitle: String(opts.courseTitle || '').trim(),
      school: String(opts.school || '').trim(),
      totalPages: pages.length,
    };

    const blocks = segmentQuestions(cleanedPages).slice(0, 30);
    const customTopics = Array.isArray(opts.topics) ? opts.topics : [];
    const warnings = [];
    if (fullText.trim().length < 80) {
      warnings.push('Very little selectable text detected — this PDF may be scanned images.');
    }

    const questions = blocks.map((blk, idx) => {
      const weightInfo = extractWeightInfo(blk.rawText.slice(0, 260));
      const mcq = extractMcqFromBody(blk.rawText);
      const topic = classifyTopic(blk.rawText, meta.language, customTopics);
      const promptSource = mcq ? mcq.stem : blk.rawText;
      const promptMarkdown = promptSource.slice(0, 1180).trim();
      const subParts = [...blk.rawText.matchAll(/(?:^|\n)\s*([a-h])\)\s+/gi)].map((m) => m[1].toLowerCase());
      const difficulty = subParts.length >= 3 || (weightInfo.weightPct && weightInfo.weightPct >= 25) ? 3 : mcq ? 1 : 2;
      const defaultSolution = meta.language === 'nb'
        ? 'Egen fasit ikke lagt til ennå — sammenlign med din lokale sensorveiledning eller spør Adamlite for gjennomgang.'
        : 'No solution key attached yet — compare against your local solution PDF or ask Adamlite to verify your working.';

      return {
        num: blk.num || idx + 1,
        title: blk.title || (meta.language === 'nb' ? `Oppgave ${blk.num || idx + 1}` : `Question ${blk.num || idx + 1}`),
        kind: mcq ? 'mcq' : 'written',
        difficulty,
        topic,
        pdfPage: blk.page,
        weightPct: weightInfo.weightPct,
        points: weightInfo.points,
        subPartsCount: subParts.length,
        promptMarkdown,
        ...(mcq ? { options: mcq.options, answerIndex: 0, answerUnverified: true } : {}),
        hint: subParts.length ? `Contains ${subParts.length} sub-parts (${subParts.slice(0, 6).join(', ')}).` : '',
        solutionMarkdown: defaultSolution,
      };
    });

    // Compute per-question par time (estMin)
    const totalWeight = questions.reduce((s, q) => s + (q.weightPct || 0), 0);
    const totalPoints = questions.reduce((s, q) => s + (q.points || 0), 0);
    const n = Math.max(1, questions.length);
    for (const q of questions) {
      if (totalWeight >= 50 && q.weightPct) {
        q.estMin = Math.max(2, Math.round((q.weightPct / totalWeight) * meta.durationMin));
      } else if (totalPoints > 0 && q.points) {
        q.estMin = Math.max(2, Math.round((q.points / totalPoints) * meta.durationMin));
      } else {
        q.estMin = Math.max(3, Math.round(meta.durationMin / n));
      }
    }

    return { meta, questions, warnings };
  }

  function pairSolutionPdfPages(questions, solutionInput) {
    if (!Array.isArray(questions) || !questions.length) return { matchedCount: 0, questions: [] };
    const pages = normalizePagesInput(solutionInput);
    if (!pages.length) return { matchedCount: 0, questions };

    const cleaned = cleanRunningHeadersAndFooters(pages);
    const solBlocks = segmentQuestions(cleaned);
    const byNum = new Map();
    for (const b of solBlocks) {
      if (b.num) byNum.set(b.num, b);
    }

    let matchedCount = 0;
    const updated = questions.map((q, idx) => {
      const sol = byNum.get(q.num) || solBlocks[idx] || null;
      if (!sol || !sol.rawText) return q;
      matchedCount += 1;
      const next = {
        ...q,
        solutionMarkdown: sol.rawText.slice(0, 1780).trim(),
        solutionPdfPage: sol.page,
      };
      if (next.kind === 'mcq' && Array.isArray(next.options)) {
        const ansM = sol.rawText.match(/(?:riktig\s+svar|fasit|correct\s+answer|answer|svar)\s*[:=\-]?\s*\(?([A-E])\)?/i)
          || sol.rawText.match(/^\s*(?:Oppgave|Question)\s+\d+\s*[:.\-–]?\s*\(?([A-E])\)?\b/i);
        if (ansM) {
          const idxAns = ['A', 'B', 'C', 'D', 'E'].indexOf(ansM[1].toUpperCase());
          if (idxAns >= 0 && idxAns < next.options.length) {
            next.answerIndex = idxAns;
            next.answerUnverified = false;
          }
        }
      }
      return next;
    });

    return { matchedCount, questions: updated };
  }

  function extractCopyrightSafeBlueprint(parsedExam, extraMeta = {}) {
    const meta = parsedExam?.meta || {};
    const questions = Array.isArray(parsedExam?.questions) ? parsedExam.questions : [];
    if (!questions.length) return null;

    const mcqCount = questions.filter((q) => q.kind === 'mcq').length;
    const writtenCount = questions.length - mcqCount;
    const topicAgg = new Map();
    const explicitWeightSum = questions.reduce((s, q) => s + (Number(q.weightPct) || 0), 0);

    for (const q of questions) {
      const name = String(q.topic || 'Exam Problem').trim().slice(0, 72);
      const cur = topicAgg.get(name) || { name, questionCount: 0, weightSum: 0 };
      cur.questionCount += 1;
      cur.weightSum += explicitWeightSum >= 50 && q.weightPct
        ? Number(q.weightPct)
        : (100 / questions.length);
      topicAgg.set(name, cur);
    }

    const topics = [...topicAgg.values()]
      .sort((a, b) => b.weightSum - a.weightSum)
      .slice(0, 10)
      .map((t) => ({
        name: t.name,
        weightPct: Math.max(1, Math.min(100, Math.round(t.weightSum))),
        questionCount: t.questionCount,
      }));

    return {
      schemaVersion: 1,
      courseCode: String(extraMeta.courseCode || meta.courseCode || '').trim().slice(0, 32),
      school: String(extraMeta.school || meta.school || '').trim().slice(0, 48),
      examFormat: String(extraMeta.examFormat || meta.examFormat || '').trim().slice(0, 64),
      durationMin: Math.max(30, Math.min(720, Number(meta.durationMin) || 180)),
      language: meta.language === 'nb' ? 'nb' : 'en',
      semester: String(extraMeta.semester || meta.semester || '').trim().slice(0, 32),
      questionCount: questions.length,
      mcqPct: Math.round((mcqCount / questions.length) * 100),
      writtenPct: Math.round((writtenCount / questions.length) * 100),
      topics,
    };
  }

  return {
    parseExamPdfPages,
    pairSolutionPdfPages,
    extractCopyrightSafeBlueprint,
    detectExamMetadata,
    classifyTopic,
    TOPIC_LEXICON,
  };
});
