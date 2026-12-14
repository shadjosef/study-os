/* Study-OS WISEflow & Inspera Post-Exam Receipt Parser + Copyright-Safe Hash Engine (UMD-lite)
 *
 * Strictly for POST-EXAM personal review & unofficial grade estimation:
 * - Parses downloaded WISEflow FLOWmulti / Inspera PDF receipts or pasted/captured review text
 *   100% locally inside the student's browser (raw PDF never leaves the device).
 * - Scrubs student candidate numbers, names, and emails before constructing any grading request.
 * - Computes shuffled-order-safe SHA-256 fingerprints (`questionHash` + per-option `hash`) so
 *   identical MCQ questions across 400 shuffled exam papers hit the D1 hash cache in ~20ms for $0
 *   without ever storing or redistributing copyrighted exam text.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.StudyWiseflowParser = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const LETTERS = 'ABCDEFGHIJ';
  const SKIP_CODE_PREFIXES = new Set([
    'SIDE', 'PAGE', 'DEL', 'PART', 'TASK', 'FIG', 'TAB', 'KAP', 'SEC',
    'NOK', 'USD', 'EUR', 'ISBN', 'ISSN', 'HTTP', 'HTTPS', 'PDF', 'MCQ',
    'TIME', 'MIN', 'MAX', 'OBS', 'NB', 'EX', 'NR', 'NO', 'FLOW', 'ID',
    'CAND', 'KAND', 'ROOM', 'SEAT', 'DESK', 'DATE', 'ECTS', 'PTS', 'SCORE',
  ]);
  const BI_5DIGIT_PREFIXES = new Set([
    'EXC', 'EBA', 'BØK', 'BOK', 'GRA', 'MET', 'SBM', 'BIE', 'ELE', 'MRK',
    'LED', 'FIN', 'JUR', 'ORG', 'INT', 'QTM', 'REG', 'REV', 'SKT', 'VØA',
    'EIE', 'ADM', 'BUS', 'DIG', 'ENT', 'HRM', 'LOG', 'MAC', 'MIC', 'OPS',
    'PRM', 'PUB', 'REA', 'SHI', 'STA', 'STR', 'SUS',
  ]);

  function normalizeCourseCode(raw = '') {
    const clean = String(raw || '').toUpperCase().replace(/\s+/g, ' ').trim();
    const m = clean.match(/\b([A-ZÆØÅ]{2,6})\s*[-_]?\s*(\d{3,5}[A-ZÆØÅ]?)\b/);
    if (!m) return '';
    const pfx = m[1];
    let num = m[2];
    if (SKIP_CODE_PREFIXES.has(pfx)) return '';
    if (/^20[12]\d$/.test(num)) return '';
    // BI Oslo WISEflow uses 5-digit assessment codes (EXC 34601 -> EXC 3460, EBA 11811 -> EBA 1181)
    if (num.length === 5 && /^\d{5}$/.test(num) && BI_5DIGIT_PREFIXES.has(pfx)) {
      num = num.slice(0, 4);
    }
    return `${pfx} ${num}`;
  }

  function scrubCandidatePii(text = '') {
    return String(text || '')
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted-email]')
      .replace(/(?:^|\n)\s*(?:Candidate(?:\s+number|\s+id|\s+no\.?)?|Kandidat(?:nummer|nr\.?|id)?|Student(?:\s+name|\s+id|\s+no\.?)?|Navn|Deltaker|Participant)\s*[:#]\s*[^\n]{1,90}/gi, '')
      .replace(/(?:^|\n)\s*(?:Submission\s+ID|Innleverings-?ID|Flow\s+ID|Receipt\s+ID|Kvitterings-?ID)\s*[:#]\s*[^\n]{1,70}/gi, '');
  }

  function normalizeFingerprintText(raw = '') {
    return String(raw || '')
      .normalize('NFKC')
      .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
      .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
      .replace(/[\u2013\u2014\u2212]/g, '-')
      .replace(/\(\s*\d+(?:[.,]\d+)?\s*(?:pts?|points?|poeng|p|%)\s*\)/gi, '')
      .replace(/\[\s*\d+(?:[.,]\d+)?\s*(?:pts?|points?|poeng|p|%)\s*\]/gi, '')
      .replace(/^\s*(?:Question|Oppgave|Spørsmål|Task|Problem|Q)\s*\d{1,3}\s*[:.)-]\s*/i, '')
      .replace(/^\s*\d{1,3}\s*[.)]\s+/, '')
      .replace(/^\s*(?:\([A-J]\)|\[[A-J]\]|[A-J][.)])\s+/i, '')
      .replace(/^\s*(?:\[[xX\s✓✔]\]|\([xX\s✓✔*]\)|[☑☐✓✔✗✘●○◉◎■□▪▫•\-–—*])\s*/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  async function sha256Hex(str) {
    const text = String(str || '');
    if (typeof globalThis.crypto?.subtle?.digest === 'function') {
      const bytes = new TextEncoder().encode(text);
      const buf = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Node.js fallback if globalThis.crypto.subtle unavailable
    if (typeof require === 'function') {
      try {
        const nodeCrypto = require('crypto');
        return nodeCrypto.createHash('sha256').update(text, 'utf8').digest('hex');
      } catch {}
    }
    // Deterministic pure-JS fallback (should never trigger on modern browsers / Node 18+)
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
    }
    return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`.repeat(4);
  }

  async function computeOptionHash(optionText) {
    const norm = normalizeFingerprintText(optionText);
    const full = await sha256Hex(`opt|${norm}`);
    return full.slice(0, 24);
  }

  async function computeMcqFingerprint({ courseCode = '', stem = '', options = [] } = {}) {
    const normCourse = normalizeCourseCode(courseCode).replace(/\s+/g, '');
    const normStem = normalizeFingerprintText(stem);
    const optionTexts = (Array.isArray(options) ? options : []).map((o) => (typeof o === 'string' ? o : String(o?.text || '')));
    const normOpts = optionTexts.map((t) => normalizeFingerprintText(t));
    const sortedNormOpts = [...normOpts].sort();
    const canonical = `v1|${normCourse}|${normStem}|${sortedNormOpts.join('||')}`;
    const [questionHash, optionHashes] = await Promise.all([
      sha256Hex(canonical),
      Promise.all(optionTexts.map((t) => computeOptionHash(t))),
    ]);
    return { questionHash, optionHashes, normCourse };
  }

  function cleanReceiptLines(rawText) {
    const text = scrubCandidatePii(String(rawText || '').replace(/\r\n?/g, '\n'));
    const rawLines = text.split('\n');
    const pageNumRe = /^\s*(?:page|side)\s+\d+(?:\s*(?:of|av|\/)\s*\d+)?\s*$|^\s*\d+\s*\/\s*\d+\s*$/i;
    const boilerRe = /^\s*(?:powered\s+by\s+wiseflow|uniwise|wiseflow\s+submission\s+receipt|inspera\s+assessment|generated\s+on\s+\d|utskrevet\s+\d|hand-?in\s+receipt|innleveringskvittering)\b/i;

    // Count repeated short lines (running headers/footers across pages)
    const freq = new Map();
    for (const l of rawLines) {
      const k = l.trim().replace(/\d+/g, '#').toLowerCase();
      if (k && k.length <= 75) freq.set(k, (freq.get(k) || 0) + 1);
    }

    const out = [];
    for (const l of rawLines) {
      const trimmed = l.trim();
      if (!trimmed) {
        out.push('');
        continue;
      }
      if (pageNumRe.test(trimmed) || boilerRe.test(trimmed)) continue;
      const k = trimmed.replace(/\d+/g, '#').toLowerCase();
      const isQuestionOrOpt = /^(?:question|oppgave|spørsmål|task|q\d|\d+[.)]|[A-J][.)]|\([A-J]\)|[☑☐✓✔●○◉■□]|\[[xX\s]\])/i.test(trimmed);
      if (!isQuestionOrOpt && (freq.get(k) || 0) >= 4 && !/^(?:your\s+answer|selected\s+answer|ditt\s+svar|valgt\s+svar|svar|answer)\s*:/i.test(trimmed)) {
        continue;
      }
      out.push(trimmed);
    }
    return out;
  }

  function detectReceiptMeta(rawText, fileName = '', courseHint = '') {
    const cleanFile = String(fileName || '').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ');
    const head = `${cleanFile}\n${String(rawText || '').slice(0, 2400)}`;
    const low = head.toLowerCase();

    let courseCode = normalizeCourseCode(courseHint);
    if (!courseCode) {
      const matches = head.matchAll(/\b([A-ZÆØÅ]{2,6})\s*[-_]?\s*(\d{3,5}[A-ZÆØÅ]?)\b/gi);
      for (const m of matches) {
        const cand = normalizeCourseCode(m[0]);
        if (cand) {
          courseCode = cand;
          break;
        }
      }
    }

    const platform = /inspera/i.test(head) ? 'Inspera' : (/wiseflow|flowmulti|flowlock|uniwise/i.test(head) ? 'WISEflow' : 'WISEflow');
    const nbHits = (low.match(/\b(?:oppgave|spørsmål|ditt\s+svar|valgt\s+svar|avgitt\s+svar|poeng|besvarelse|eksamen|riktig|alternativ)\b/g) || []).length;
    const enHits = (low.match(/\b(?:question|your\s+answer|selected\s+answer|points|submission|exam|multiple\s+choice|option)\b/g) || []).length;
    const language = nbHits > enHits ? 'nb' : 'en';

    let flowTitle = '';
    const titleMatch = head.match(/(?:Flow\s*(?:title|name)?|Exam|Assessment|Prøve|Eksamen)\s*:\s*([^\n]{4,110})/i);
    if (titleMatch) {
      flowTitle = titleMatch[1].trim();
    } else if (cleanFile && cleanFile.length >= 4) {
      flowTitle = cleanFile.slice(0, 90).trim();
    }

    return { courseCode, flowTitle, platform, language, fileName: String(fileName || '') };
  }

  function extractPointsWeight(text) {
    const m = String(text || '').match(/(?:\(|\[|\b)(\d+(?:[.,]\d+)?)\s*(?:pts?|points?|poeng|p\b|maks(?:poeng)?)\b/i);
    if (!m) return 1;
    const n = Number(m[1].replace(',', '.'));
    return Number.isFinite(n) && n > 0 && n <= 100 ? n : 1;
  }

  function parseSelectedLine(ansRaw, options) {
    const raw = String(ansRaw || '').trim();
    if (!raw || /^(?:none|ingen|blank|ikke\s+besvart|unanswered|no\s+answer|-|—)$/i.test(raw)) return [];

    // 1. Direct letter list: "B", "A, C", "B)", "(D)", "A and C", "A og C"
    const cleanLetterStr = raw.replace(/\b(?:and|og)\b/gi, ',').replace(/[()[\].]/g, ' ');
    const tokens = cleanLetterStr.split(/[,;/\s]+/).filter(Boolean);
    if (tokens.length > 0 && tokens.every((t) => /^[A-J]$/i.test(t))) {
      const idxs = [];
      for (const t of tokens) {
        const idx = LETTERS.indexOf(t.toUpperCase());
        if (idx >= 0 && idx < options.length && !idxs.includes(idx)) idxs.push(idx);
      }
      if (idxs.length) return idxs;
    }

    // 2. Leading letter + text: "B. Transactional leadership" or "B - Transactional leadership"
    const leadLetter = raw.match(/^(?:\(([A-J])\)|([A-J])[.)\-:\s])/i);
    if (leadLetter) {
      const idx = LETTERS.indexOf((leadLetter[1] || leadLetter[2]).toUpperCase());
      if (idx >= 0 && idx < options.length) return [idx];
    }

    // 3. Match by normalized option text (handles WISEflow printing full chosen sentence(s))
    const normRaw = normalizeFingerprintText(raw);
    if (normRaw.length >= 2) {
      const exactIdx = options.findIndex((o) => normalizeFingerprintText(o.text) === normRaw);
      if (exactIdx >= 0) return [exactIdx];

      // Multi-select separated by ; or | or newline or " / "
      const parts = raw.split(/\s*(?:;|\||\n)\s*/).map((p) => normalizeFingerprintText(p)).filter((p) => p.length >= 2);
      if (parts.length > 1) {
        const multi = [];
        for (const p of parts) {
          const hit = options.findIndex((o) => {
            const on = normalizeFingerprintText(o.text);
            return on === p || (p.length >= 8 && (on.includes(p) || p.includes(on)));
          });
          if (hit >= 0 && !multi.includes(hit)) multi.push(hit);
        }
        if (multi.length) return multi;
      }

      // Fuzzy contains match (single answer)
      if (normRaw.length >= 6) {
        const fuzzy = options.findIndex((o) => {
          const on = normalizeFingerprintText(o.text);
          return on.length >= 6 && (on.includes(normRaw) || normRaw.includes(on));
        });
        if (fuzzy >= 0) return [fuzzy];
      }
    }
    return [];
  }

  function parseQuestionBlock(blockLines, fallbackNumber) {
    if (!blockLines.length) return null;
    const firstLine = blockLines[0];
    let number = fallbackNumber;
    let weight = extractPointsWeight(firstLine);

    const headMatch = firstLine.match(/^(?:Question|Oppgave|Spørsmål|Task|Problem|Q)\s*(\d{1,3})\b\s*(?:[:.\-–—]\s*)?(.*)$/i)
      || firstLine.match(/^(\d{1,3})\s*[.)]\s+(.*)$/);
    const restLines = [];
    if (headMatch) {
      number = Number(headMatch[1]) || fallbackNumber;
      const tail = String(headMatch[2] || '')
        .replace(/^(?:\(\s*\d+(?:[.,]\d+)?\s*(?:pts?|points?|poeng|p|%)\s*\)|\[\s*\d+(?:[.,]\d+)?\s*(?:pts?|points?|poeng|p|%)\s*\])\s*/i, '')
        .trim();
      if (tail) restLines.push(tail);
      for (let i = 1; i < blockLines.length; i++) restLines.push(blockLines[i]);
    } else {
      for (const l of blockLines) restLines.push(l);
    }

    const stemLines = [];
    const options = [];
    const inlineSelected = [];
    const answerHints = [];
    let inOptions = false;
    let inAnswerSection = false;

    const checkedPrefixRe = /^(?:(\[x\]|\(x\)|\(\*\)|[☑✓✔●◉■])|([✓✔]))\s*(.*)$/i;
    const uncheckedPrefixRe = /^(?:\[\s?\]|\(\s?\)|[☐○◎□])\s*(.*)$/;
    const letterOptRe = /^(?:(\[x\]|\(x\)|[☑✓✔●◉■])\s*)?(?:\(([A-J])\)|([A-J])[.)])\s+(.+)$/i;
    const answerLineRe = /^(?:your\s+(?:selected\s+)?(?:answer|response|choice)s?|selected\s+(?:answer|option|response)s?|student\s+answer|submitted\s+answer|ditt\s+svar|valgt(?:e)?\s+(?:svar|alternativ(?:er)?)|avgitt\s+svar|svar(?:et)?\s+ditt|answer\s+given)\s*[:\-–]?\s*(.*)$/i;
    const selectedSuffixRe = /\s*(?:\((?:selected|chosen|your\s+answer|valgt|ditt\s+svar)\)|\[(?:selected|x|valgt)\]|\s*[✓✔])\s*$/i;
    const maxPtsLineRe = /^(?:max(?:imum)?\s*(?:points?|marks?|score)|makspoeng|vekt|weight|poeng)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)/i;

    for (const rawLine of restLines) {
      const line = rawLine.trim();
      if (!line) continue;

      const ptsLine = line.match(maxPtsLineRe);
      if (ptsLine && !inOptions) {
        const w = Number(ptsLine[1].replace(',', '.'));
        if (Number.isFinite(w) && w > 0 && w <= 100) weight = w;
        continue;
      }

      const ansMatch = line.match(answerLineRe);
      if (ansMatch) {
        inAnswerSection = true;
        if (ansMatch[1] && ansMatch[1].trim()) answerHints.push(ansMatch[1].trim());
        continue;
      }

      if (inAnswerSection) {
        // Multi-line selected answer continuation (until another section)
        if (!/^(?:feedback|tilbakemelding|comment|kommentar|points|poeng|score)\s*:/i.test(line)) {
          answerHints.push(line);
        }
        continue;
      }

      // Check lettered option (optionally prefixed with ☑ / [x] / ✓)
      const lm = line.match(letterOptRe);
      if (lm) {
        const letter = (lm[2] || lm[3]).toUpperCase();
        const isFirstExpected = letter === 'A' || options.length > 0;
        if (isFirstExpected) {
          inOptions = true;
          let optText = lm[4].trim();
          let isChecked = Boolean(lm[1]);
          if (selectedSuffixRe.test(optText)) {
            isChecked = true;
            optText = optText.replace(selectedSuffixRe, '').trim();
          }
          const optIdx = options.length;
          options.push({ label: LETTERS[optIdx] || letter, text: optText });
          if (isChecked) inlineSelected.push(optIdx);
          continue;
        }
      }

      // Check checkbox / radio option without A/B/C prefix
      const cm = line.match(checkedPrefixRe);
      if (cm && (cm[3] || '').trim().length >= 1) {
        inOptions = true;
        let optText = cm[3].trim().replace(selectedSuffixRe, '').trim();
        // Strip optional leading A. inside checked option
        optText = optText.replace(/^(?:\([A-J]\)|[A-J][.)])\s+/i, '').trim();
        if (optText) {
          const optIdx = options.length;
          options.push({ label: LETTERS[optIdx] || String(optIdx + 1), text: optText });
          inlineSelected.push(optIdx);
          continue;
        }
      }

      const um = line.match(uncheckedPrefixRe);
      if (um && (um[1] || '').trim().length >= 1) {
        inOptions = true;
        let optText = um[1].trim();
        let isChecked = false;
        if (selectedSuffixRe.test(optText)) {
          isChecked = true;
          optText = optText.replace(selectedSuffixRe, '').trim();
        }
        optText = optText.replace(/^(?:\([A-J]\)|[A-J][.)])\s+/i, '').trim();
        if (optText) {
          const optIdx = options.length;
          options.push({ label: LETTERS[optIdx] || String(optIdx + 1), text: optText });
          if (isChecked) inlineSelected.push(optIdx);
          continue;
        }
      }

      if (inOptions && options.length > 0) {
        // Wrapped continuation line of the last option
        let cont = line;
        if (selectedSuffixRe.test(cont)) {
          const lastIdx = options.length - 1;
          if (!inlineSelected.includes(lastIdx)) inlineSelected.push(lastIdx);
          cont = cont.replace(selectedSuffixRe, '').trim();
        }
        if (cont) options[options.length - 1].text = `${options[options.length - 1].text} ${cont}`.trim();
      } else {
        stemLines.push(line);
      }
    }

    const stem = stemLines.join(' ').replace(/\s+/g, ' ').trim();
    if (!stem || options.length < 2 || options.length > 10) return null;

    // Resolve selected indexes from inline checkboxes OR explicit "Your answer:" lines
    const rawAnswerHint = answerHints.join('; ').trim();
    let selectedIndexes = [...new Set(inlineSelected)].filter((i) => i >= 0 && i < options.length);
    if (!selectedIndexes.length && rawAnswerHint) {
      selectedIndexes = parseSelectedLine(rawAnswerHint, options);
    }

    const multiSelect = selectedIndexes.length > 1
      || /\b(?:select\s+all|choose\s+(?:two|three|\d)|mark\s+all|multiple\s+answers|more\s+than\s+one|velg\s+(?:alle|to|tre|\d)|flere\s+(?:riktige|svar|alternativer))\b/i.test(stem);

    return {
      number,
      weight,
      stem,
      options: options.map((o, i) => ({ label: LETTERS[i] || String(i + 1), text: o.text })),
      selectedIndexes: selectedIndexes.sort((a, b) => a - b),
      multiSelect,
      rawAnswerHint,
    };
  }

  function parseWiseflowReceiptText(rawText, { fileName = '', courseHint = '' } = {}) {
    const meta = detectReceiptMeta(rawText, fileName, courseHint);
    const lines = cleanReceiptLines(rawText);

    const qStartExplicitRe = /^(?:Question|Oppgave|Spørsmål|Task|Problem|Q)\s*(\d{1,3})\b(?:\s*[:.\-–—(]|\s*$)/i;
    const qStartNumericRe = /^(\d{1,3})\s*[.)]\s+\S/;

    // Decide whether explicit "Question N / Oppgave N" headers exist
    let explicitHits = 0;
    for (const l of lines) {
      if (qStartExplicitRe.test(l)) explicitHits += 1;
    }

    const blocks = [];
    let current = [];
    let lastNum = 0;

    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!l) continue;

      let isStart = false;
      const em = l.match(qStartExplicitRe);
      if (em) {
        isStart = true;
        lastNum = Number(em[1]) || lastNum + 1;
      } else if (explicitHits < 2) {
        const nm = l.match(qStartNumericRe);
        if (nm) {
          const n = Number(nm[1]);
          // Guard against stray numbered lists inside a question stem (require monotonic or first item)
          if (n >= 1 && n <= 120 && (blocks.length === 0 && current.length === 0 || n === lastNum + 1 || n > lastNum && n <= lastNum + 5)) {
            // Confirm upcoming lines contain options before starting a split if current already has no options
            isStart = true;
            lastNum = n;
          }
        }
      }

      if (isStart && current.length) {
        blocks.push(current);
        current = [l];
      } else if (isStart) {
        current = [l];
      } else if (current.length) {
        current.push(l);
      }
    }
    if (current.length) blocks.push(current);

    const parsed = [];
    for (let i = 0; i < blocks.length; i++) {
      const q = parseQuestionBlock(blocks[i], i + 1);
      if (q) {
        parsed.push({
          idx: parsed.length,
          ...q,
        });
      }
    }

    const answeredCount = parsed.filter((q) => q.selectedIndexes.length > 0).length;
    const multiSelectCount = parsed.filter((q) => q.multiSelect).length;

    return {
      meta: {
        ...meta,
        totalQuestions: parsed.length,
        answeredCount,
        multiSelectCount,
      },
      items: parsed,
    };
  }

  function normalizeStructuredItems(rawItems = [], { courseHint = '', flowTitle = '', platform = 'WISEflow' } = {}) {
    const items = [];
    for (let i = 0; i < (Array.isArray(rawItems) ? rawItems.length : 0); i++) {
      const r = rawItems[i];
      if (!r || typeof r !== 'object') continue;
      const stem = scrubCandidatePii(String(r.stem || r.question || '')).replace(/\s+/g, ' ').trim();
      const rawOpts = Array.isArray(r.options) ? r.options : [];
      const options = rawOpts
        .map((o, oi) => ({
          label: LETTERS[oi] || String(oi + 1),
          text: scrubCandidatePii(typeof o === 'string' ? o : String(o?.text || '')).replace(/\s+/g, ' ').trim(),
        }))
        .filter((o) => o.text.length > 0)
        .slice(0, 10);
      if (!stem || options.length < 2) continue;
      const sel = (Array.isArray(r.selectedIndexes) ? r.selectedIndexes : [])
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0 && n < options.length);
      const uniqueSel = [...new Set(sel)].sort((a, b) => a - b);
      const weight = Number.isFinite(Number(r.weight)) && Number(r.weight) > 0 ? Number(r.weight) : 1;
      items.push({
        idx: items.length,
        number: Number(r.number) || items.length + 1,
        weight,
        stem,
        options,
        selectedIndexes: uniqueSel,
        multiSelect: Boolean(r.multiSelect || uniqueSel.length > 1),
        rawAnswerHint: String(r.rawAnswerHint || ''),
      });
    }
    const courseCode = normalizeCourseCode(courseHint || flowTitle);
    return {
      meta: {
        courseCode,
        flowTitle: String(flowTitle || '').slice(0, 110),
        platform: String(platform || 'WISEflow'),
        language: /\b(?:oppgave|spørsmål|riktig|velg|hvilken)\b/i.test(items.map((x) => x.stem).join(' ')) ? 'nb' : 'en',
        fileName: '',
        totalQuestions: items.length,
        answeredCount: items.filter((q) => q.selectedIndexes.length > 0).length,
        multiSelectCount: items.filter((q) => q.multiSelect).length,
      },
      items,
    };
  }

  async function fingerprintParsedReceipt(parsed, courseCodeOverride = '') {
    const courseCode = normalizeCourseCode(courseCodeOverride || parsed?.meta?.courseCode || '');
    const items = Array.isArray(parsed?.items) ? parsed.items : [];
    const fingerprinted = await Promise.all(items.map(async (q, i) => {
      const fp = await computeMcqFingerprint({ courseCode, stem: q.stem, options: q.options });
      const opts = q.options.map((o, oi) => ({
        label: o.label || LETTERS[oi] || String(oi + 1),
        text: o.text,
        hash: fp.optionHashes[oi],
      }));
      const selectedHashes = (q.selectedIndexes || [])
        .map((si) => opts[si]?.hash)
        .filter(Boolean);
      return {
        ...q,
        idx: i,
        questionHash: fp.questionHash,
        options: opts,
        selectedHashes,
      };
    }));
    return {
      meta: {
        ...(parsed?.meta || {}),
        courseCode: courseCode || parsed?.meta?.courseCode || '',
        totalQuestions: fingerprinted.length,
        answeredCount: fingerprinted.filter((q) => q.selectedIndexes.length > 0).length,
      },
      items: fingerprinted,
    };
  }

  async function loadPdfJsLib() {
    if (typeof window === 'undefined') throw new Error('PDF extraction requires a browser environment.');
    if (window.pdfjsLib?.getDocument) return window.pdfjsLib;
    const base = new URL('./vendor/pdfjs/', window.location.href);
    const mod = await import(new URL('pdf.min.mjs', base).href);
    const lib = mod?.default || mod;
    if (lib?.GlobalWorkerOptions && !lib.GlobalWorkerOptions.workerSrc) {
      lib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', base).href;
    }
    window.pdfjsLib = lib;
    return lib;
  }

  async function extractPdfTextFromArrayBuffer(arrayBuffer) {
    const lib = await loadPdfJsLib();
    const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    const doc = await lib.getDocument({ data: bytes }).promise;
    const pageTexts = [];
    const maxPages = Math.min(doc.numPages || 0, 80);

    for (let p = 1; p <= maxPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const rawItems = (tc.items || []).filter((it) => it && typeof it.str === 'string' && it.str.length > 0);
      // Group text fragments into visual lines using Y coordinate buckets (±3pt tolerance)
      const rows = [];
      for (const it of rawItems) {
        const x = Array.isArray(it.transform) ? Number(it.transform[4] || 0) : 0;
        const y = Array.isArray(it.transform) ? Number(it.transform[5] || 0) : 0;
        let row = rows.find((r) => Math.abs(r.y - y) <= 3.2);
        if (!row) {
          row = { y, parts: [] };
          rows.push(row);
        }
        row.parts.push({ x, str: it.str, w: Number(it.width || 0) });
      }
      rows.sort((a, b) => b.y - a.y);
      const lines = rows.map((row) => {
        row.parts.sort((a, b) => a.x - b.x);
        let line = '';
        let prevEnd = null;
        for (const part of row.parts) {
          if (prevEnd !== null && part.x - prevEnd > 2.5 && !line.endsWith(' ') && !part.str.startsWith(' ')) {
            line += ' ';
          }
          line += part.str;
          prevEnd = part.x + (part.w || part.str.length * 4);
        }
        return line.replace(/\s+/g, ' ').trim();
      }).filter(Boolean);
      pageTexts.push(lines.join('\n'));
    }

    try { await doc.destroy(); } catch {}
    return pageTexts.join('\n\n');
  }

  async function parseAndFingerprintReceipt({ text = '', structuredItems = null, fileName = '', courseHint = '', flowTitle = '', platform = 'WISEflow' } = {}) {
    const parsed = Array.isArray(structuredItems) && structuredItems.length
      ? normalizeStructuredItems(structuredItems, { courseHint, flowTitle, platform })
      : parseWiseflowReceiptText(text, { fileName, courseHint });
    return fingerprintParsedReceipt(parsed, courseHint);
  }

  return {
    normalizeCourseCode,
    scrubCandidatePii,
    normalizeFingerprintText,
    sha256Hex,
    computeOptionHash,
    computeMcqFingerprint,
    parseWiseflowReceiptText,
    normalizeStructuredItems,
    fingerprintParsedReceipt,
    extractPdfTextFromArrayBuffer,
    parseAndFingerprintReceipt,
  };
});
