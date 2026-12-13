/* Study-OS Reference Sheet Source Citation Toggle (`window.StudyRefSources`).
 *
 * Clean Reading Mode by default: hides noisy inline source citations inside
 * Reference Sheets (`(R&J Ch. 1 p. 46)`, `(Lesson 1)`, `(Nov 19 Mock Q10)`,
 * `(*CORE* Ch. 1.9)`, `(2025 autumn, P6)`, `[[src: ...]]`, etc.) so students
 * can read smoothly without visual clutter, with a 1-click "Sources" button
 * to reveal all citations in-place whenever they want to verify slides/pages.
 *
 * Works retroactively across ALL existing built-in, community, and private
 * Reference Sheets AND supports explicit `[[src: ...]]` markup for future sheets.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.StudyRefSources = api;
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'study-os-ref-show-sources-v1';
  const BODY_CLASS = 'ref-show-sources';

  // Explicit source prefix: `(Source: ...)` / `(Kilde: ...)` / `(Ref: ...)`
  const EXPLICIT_PREFIX_RE = /^(?:source|sources|kilde|kilder|ref|refs|citation)\s*:/i;

  // Disallowed characters that indicate math, code, URLs, or numeric exam rules
  const DISALLOWED_RE = /(?:https?:\/\/|obsidian:\/\/|www\.|[=<>≤≥≠∫∑∂→⇒↔$%])|\b(?:NOK|EUR|USD)\b/;

  // Case-sensitive anchors (prevents English "core" from matching textbook "CORE")
  const CASE_SENSITIVE_SOURCE_RE = /\b(?:CORE(?:\s+Econ)?|EMEA|R\s*&\s*J|E\d{2}[FS]|[VH]20\d\d|L\d+\.\d+)\b/;

  // Strong academic/course citation anchors (must match at least one alongside case-sensitive check)
  const STRONG_SOURCE_RE = new RegExp(
    '(?:§\\s*\\d)|\\b(?:'
    + 'Robbins(?:\\s*(?:&|and)\\s*Judge)?'
    + '|Atrill(?:\\s*(?:&|and)\\s*McLaney)?'
    + '|Brealey(?:\\s*(?:&|and)\\s*Myers)?'
    + '|Sydsæter(?:\\s*(?:&|and)\\s*Hammond)?'
    + '|De\\s+Molli'
    + '|Aspø'
    + '|Exhibit\\s+\\d+[A-Za-z0-9.-]*'
    + '|Ex\\.\\s*\\d+[A-Za-z0-9.-]*'
    + '|Ch\\.\\s*\\d+[A-Za-z0-9.-]*'
    + '|Chapters?\\s+\\d+[A-Za-z0-9.-]*'
    + '|Kap\\.\\s*\\d+[A-Za-z0-9.-]*'
    + '|Kapittel\\s+\\d+[A-Za-z0-9.-]*'
    + '|Sec\\.\\s*\\d+[A-Za-z0-9.-]*'
    + '|Sections?\\s+\\d+[A-Za-z0-9.-]*'
    + '|pp?\\.\\s*\\d+'
    + '|s\\.\\s*\\d+'
    + '|(?:Micro|Macro)\\s+Unit\\s+\\d+'
    + '|Unit\\s+\\d+[A-Za-z0-9.-]*'
    + '|Lessons?\\s+\\d+'
    + '|Lectures?\\s+\\d+'
    + '|Lec\\.\\s*\\d+'
    + '|Forelesning(?:er)?\\s+\\d+'
    + '|Slides?\\s+\\d+'
    + '|Whiteboard\\s+\\d+'
    + '|Topic\\s+\\d+\\s+(?:Ex|Set|Exercise)'
    + '|Week\\s+\\d+'
    + '|Uke\\s+\\d+'
    + '|Async(?:\\s+(?:Case|Activity|Reflection))?'
    + '|Canvas\\s+Podcast'
    + '|Mock(?:\\s+(?:Exam|Question|Q\\d+|\\d+))'
    + '|Nov\\s+\\d+\\s+Mock'
    + '|Sample(?:\\s+of)?\\s+Exam'
    + '|Past\\s+Exam'
    + '|Examiner\\s+Guid(?:e|elines)'
    + '|Sensorveiledning'
    + '|(?:Fall|Autumn|Spring|Høst|Vår)\\s+20\\d\\d\\s*(?:Exam|Part|Q\\d|P\\d|Style|Examiner|Mock|[–-])'
    + '|20\\d\\d\\s+(?:autumn|spring|fall|høst|vår),\\s*P\\d+'
    + '|Part\\s+\\d+\\s+Q\\d+'
    + '|Tech\\s+Q\\d+'
    + ')\\b',
    'i',
  );

  // Guard against math/accounting expressions like `(Q2-Q1)` or `(P1 - P0)`
  const MATH_DIFF_RE = /^[A-Z]\d+\s*[-+*/]\s*[A-Z]\d+$/;

  // Tokens allowed inside a pure source citation without counting as substantive prose
  const CITATION_VOCAB = new Set([
    'r', 'j', 'rj', 'robbins', 'judge', 'core', 'econ', 'emea', 'atrill', 'mclaney',
    'brealey', 'myers', 'sydsæter', 'hammond', 'molli', 'aspø', 'gundersen', 'eriksen',
    'weber', 'house', 'kerr', 'jermier', 'bakker', 'demerouti', 'hobfoll', 'menges',
    'einarsen', 'padilla', 'brodsky', 'janis', 'mintzberg', 'hofstede', 'kotter', 'lewin',
    'exhibit', 'ex', 'fig', 'figure', 'tab', 'table', 'ch', 'chap', 'chapter', 'chapters',
    'kap', 'kapittel', 'sec', 'section', 'sections', 'unit', 'units', 'micro', 'macro',
    'lesson', 'lessons', 'lecture', 'lectures', 'lec', 'forelesning', 'forelesninger',
    'slide', 'slides', 'whiteboard', 'topic', 'topics', 'week', 'weeks', 'uke', 'module',
    'async', 'canvas', 'podcast', 'syllabus', 'pensum', 'book', 'textbook', 'edition', 'global',
    'mock', 'sample', 'past', 'exam', 'exams', 'eksamen', 'examiner', 'guide', 'guidelines',
    'sensorveiledning', 'question', 'questions', 'problem', 'problems', 'exercise', 'exercises',
    'set', 'part', 'parts', 'paper', 'papers', 'style', 'diagram', 'rules', 'reflection',
    'activity', 'comparison', 'prep', 'summary', 'printed', 'verified', 'confirmed',
    'autumn', 'spring', 'fall', 'høst', 'vår', 'summer', 'winter', 'nov', 'oct', 'sep',
    'dec', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'november', 'october',
    'see', 'se', 'cf', 'from', 'fra', 'in', 'on', 'of', 'to', 'at', 'by', 'and', 'og', 'or',
    'eller', 'the', 'with', 'for', 'also', 'plus', 'only', 'both', 'all', 'et', 'al', 'ed',
    'added', 'intro', 'full', 'tested', 'directly', 'explored', 'deeply', 'unpacked', 'fully',
    'source', 'sources', 'kilde', 'kilder', 'ref', 'refs', 'citation', 'tech', 'official',
    'course', 'class', 'calendar', 'notes', 'note', 'sheet', 'high', 'mcq', 'favorite',
    'favorites', 'classic', 'trap', 'traps', 'case', 'cases', 'selection', 'personality',
    'culture', 'leadership', 'motivation', 'structure', 'change', 'communication', 'learning',
    'politics', 'conflict', 'groups', 'perception', 'technology', 'diversity', 'creativity',
    'evln', 'aet', 'jdr', 'cor', 'riasec', 'slt', 'mbwa', 'sdt', 'ws', 'ps',
  ]);

  const COURSE_CODE_TOKEN_RE = /^(?:[a-zæøå]{2,5}\d{3,5}|[qpl]\d+[a-z]?|e\d{2}[fs]|[vh]\d{4}|\d+[a-z]{0,2})$/i;

  /**
   * Decide whether parenthetical inner text is purely an inline source citation
   * (safe to hide in Clean Reading Mode) vs substantive explanation/example/math.
   * @param {string} rawInner
   * @returns {boolean}
   */
  function isSourceCitationText(rawInner) {
    if (typeof rawInner !== 'string') return false;
    const inner = rawInner.replace(/\s+/g, ' ').trim();
    if (inner.length < 2 || inner.length > 140) return false;
    if (DISALLOWED_RE.test(inner)) return false;
    if (MATH_DIFF_RE.test(inner)) return false;

    if (EXPLICIT_PREFIX_RE.test(inner)) return true;
    if (!CASE_SENSITIVE_SOURCE_RE.test(inner) && !STRONG_SOURCE_RE.test(inner)) return false;

    // Strip punctuation/digits and count non-citation residual prose words
    const cleaned = inner
      .replace(/\b(?:R\s*&\s*J|De\s+Molli|et\s+al\.?|e\.g\.?|i\.e\.?)\b/gi, ' ')
      .replace(/['’]s\b/g, ' ')
      .replace(/[0-9]+(?:[.,–-][0-9]+)?/g, ' ');

    const words = cleaned.match(/[A-Za-zÆØÅæøå]+/g) || [];
    let residual = 0;
    for (const w of words) {
      const low = w.toLowerCase();
      if (low.length <= 2) continue;
      if (CITATION_VOCAB.has(low)) continue;
      if (COURSE_CODE_TOKEN_RE.test(low)) continue;
      residual += 1;
      if (residual > 1) return false;
    }
    return true;
  }

  // ─── Preference & Global Class Sync ─────────────────────────────────────────
  function isShowingSources() {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function applyGlobalClass(show) {
    if (typeof document === 'undefined' || !document.documentElement) return;
    document.documentElement.classList.toggle(BODY_CLASS, Boolean(show));
  }

  function syncAllToggleButtons(show = isShowingSources()) {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('[data-ref-sources-toggle]').forEach((btn) => {
      const count = Number(btn.dataset.refSourcesCount || 0);
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      btn.classList.toggle('is-active', Boolean(show));
      const labelEl = btn.querySelector('[data-ref-sources-label]');
      if (labelEl) {
        labelEl.textContent = show ? 'Sources' : 'Sources';
      }
      const countEl = btn.querySelector('[data-ref-sources-count]');
      if (countEl) {
        countEl.textContent = count > 0 ? String(count) : '';
        countEl.hidden = count <= 0;
      }
      btn.title = show
        ? (count > 0 ? `Hide ${count} inline source citations for cleaner reading` : 'Hide inline source citations')
        : (count > 0 ? `Show ${count} hidden inline source citations (slides, pages, past exams)` : 'Show inline source citations (slides, pages, past exams)');
    });
  }

  function setShowSources(show) {
    const next = Boolean(show);
    try {
      localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {}
    applyGlobalClass(next);
    syncAllToggleButtons(next);
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('study-ref-sources-change', { detail: { show: next } }));
    }
    return next;
  }

  function toggleShowSources() {
    return setShowSources(!isShowingSources());
  }

  // ─── Safe DOM Decoration Engine ─────────────────────────────────────────────
  const BLOCK_SELECTOR = 'p, li, td, dd, blockquote, h2, h3, h4';
  const SKIP_ANCESTOR_SELECTOR = 'pre, .katex, .katex-display, a, svg, script, style, .ref-src-cite, .ref-chapter-placeholder';
  const INLINE_OK_TAGS = new Set(['EM', 'I', 'STRONG', 'B', 'CODE', 'SPAN', 'SMALL', 'MARK']);
  const EXPLICIT_TAG_RE = /([ \t]*)\[\[src:\s*([^\]]{1,160})\]\]/gi;
  const PAREN_RE = /([ \t]*)(\([^()\n]{2,140}\))/g;

  function makeCiteSpan(doc, sourceKind) {
    const span = doc.createElement('span');
    span.className = 'ref-src-cite';
    span.dataset.refSource = sourceKind;
    return span;
  }

  function hasDisallowedDescendant(el) {
    return Boolean(el.querySelector && el.querySelector('.katex, a, pre, svg, img, table, br'));
  }

  function wouldLeaveBlockEmpty(blockEl, removedText) {
    const tag = blockEl.tagName;
    if (tag !== 'TD' && tag !== 'LI' && tag !== 'H2' && tag !== 'H3' && tag !== 'H4') return false;
    const total = (blockEl.textContent || '').replace(/\s+/g, ' ').trim();
    const rem = String(removedText || '').replace(/\s+/g, ' ').trim();
    if (!total) return true;
    // Never blank out an entire table cell, list item, or heading whose only text is the citation
    return total.length - rem.length < 3;
  }

  function pullPrecedingSpaceInto(span, refNode) {
    const prev = refNode.previousSibling;
    if (prev && prev.nodeType === 3 && /[ \t]+$/.test(prev.nodeValue || '')) {
      const m = prev.nodeValue.match(/([ \t]+)$/);
      if (m) {
        prev.nodeValue = prev.nodeValue.slice(0, -m[1].length);
        span.insertBefore(span.ownerDocument.createTextNode(m[1]), span.firstChild);
      }
    }
  }

  function decorateTextNode(textNode, blockEl) {
    const text = textNode.nodeValue || '';
    if (!text) return 0;
    const hasExplicit = text.includes('[[src:');
    const hasParen = text.includes('(') && text.includes(')');
    if (!hasExplicit && !hasParen) return 0;

    const doc = textNode.ownerDocument;
    const matches = [];

    if (hasExplicit) {
      EXPLICIT_TAG_RE.lastIndex = 0;
      let m;
      while ((m = EXPLICIT_TAG_RE.exec(text)) !== null) {
        matches.push({ start: m.index, end: m.index + m[0].length, space: m[1], display: `(${m[2].trim()})`, kind: 'explicit' });
      }
    }
    if (hasParen) {
      PAREN_RE.lastIndex = 0;
      let m;
      while ((m = PAREN_RE.exec(text)) !== null) {
        // Avoid overlapping explicit tag
        if (matches.some((x) => m.index < x.end && m.index + m[0].length > x.start)) continue;
        const inner = m[2].slice(1, -1);
        if (!isSourceCitationText(inner)) continue;
        if (wouldLeaveBlockEmpty(blockEl, m[2])) continue;
        matches.push({ start: m.index, end: m.index + m[0].length, space: m[1], display: m[2], kind: 'auto' });
      }
    }
    if (!matches.length) return 0;
    matches.sort((a, b) => a.start - b.start);

    const frag = doc.createDocumentFragment();
    let cursor = 0;
    let wrapped = 0;
    for (const hit of matches) {
      if (hit.start < cursor) continue;
      if (hit.start > cursor) {
        frag.appendChild(doc.createTextNode(text.slice(cursor, hit.start)));
      }
      const span = makeCiteSpan(doc, hit.kind);
      if (hit.space) span.appendChild(doc.createTextNode(hit.space));
      span.appendChild(doc.createTextNode(hit.display));
      frag.appendChild(span);
      cursor = hit.end;
      wrapped += 1;
    }
    if (cursor < text.length) {
      frag.appendChild(doc.createTextNode(text.slice(cursor)));
    }
    textNode.parentNode.replaceChild(frag, textNode);
    return wrapped;
  }

  function decorateWholeInlineEmOrCode(blockEl) {
    let wrapped = 0;
    const doc = blockEl.ownerDocument;
    // Handle `<em>(Lesson 1)</em>` or `<em>(R&J Ch. 1 p. 46)</em>`
    const candidates = [...blockEl.querySelectorAll('em, i')];
    for (const el of candidates) {
      if (!el.isConnected || el.closest(SKIP_ANCESTOR_SELECTOR)) continue;
      if (hasDisallowedDescendant(el)) continue;
      const txt = (el.textContent || '').trim();
      if (!txt.startsWith('(') || !txt.endsWith(')')) continue;
      const inner = txt.slice(1, -1);
      if (inner.includes('(') || inner.includes(')')) continue;
      if (!isSourceCitationText(inner)) continue;
      if (wouldLeaveBlockEmpty(blockEl, txt)) continue;
      const span = makeCiteSpan(doc, 'auto');
      el.parentNode.insertBefore(span, el);
      pullPrecedingSpaceInto(span, span);
      span.appendChild(el);
      wrapped += 1;
    }
    return wrapped;
  }

  function decorateCrossNodeParens(blockEl, guardBlockEl = blockEl) {
    // Handles `(*CORE* Ch. 1.9)`, `(`R&J Ch. 15`)`, `(*Lesson 3*)` where `(` and `)` span inline child nodes
    let wrapped = 0;
    const doc = blockEl.ownerDocument;
    let i = 0;
    while (i < blockEl.childNodes.length) {
      const node = blockEl.childNodes[i];
      if (node.nodeType !== 3) {
        i += 1;
        continue;
      }
      const val = node.nodeValue || '';
      const openIdx = val.lastIndexOf('(');
      if (openIdx === -1 || val.indexOf(')', openIdx + 1) !== -1) {
        i += 1;
        continue;
      }
      // Scan forward across safe inline siblings for closing `)`
      let closeNodeIdx = -1;
      let closeCharIdx = -1;
      let combined = val.slice(openIdx + 1);
      let safe = true;
      for (let j = i + 1; j < blockEl.childNodes.length && j <= i + 8; j += 1) {
        const sib = blockEl.childNodes[j];
        if (sib.nodeType === 3) {
          const sv = sib.nodeValue || '';
          const ci = sv.indexOf(')');
          const oi = sv.indexOf('(');
          if (oi !== -1 && (ci === -1 || oi < ci)) {
            safe = false;
            break;
          }
          if (ci !== -1) {
            combined += sv.slice(0, ci);
            closeNodeIdx = j;
            closeCharIdx = ci;
            break;
          }
          combined += sv;
        } else if (sib.nodeType === 1 && INLINE_OK_TAGS.has(sib.tagName) && !sib.classList.contains('ref-src-cite') && !hasDisallowedDescendant(sib)) {
          const st = sib.textContent || '';
          if (st.includes('(') || st.includes(')')) {
            safe = false;
            break;
          }
          combined += st;
        } else {
          safe = false;
          break;
        }
        if (combined.length > 140) {
          safe = false;
          break;
        }
      }

      if (!safe || closeNodeIdx === -1 || !isSourceCitationText(combined) || wouldLeaveBlockEmpty(guardBlockEl, `(${combined})`)) {
        i += 1;
        continue;
      }

      // Include leading horizontal whitespace before `(` inside the wrapped citation span
      let startSplit = openIdx;
      while (startSplit > 0 && (val[startSplit - 1] === ' ' || val[startSplit - 1] === '\t')) {
        startSplit -= 1;
      }
      const prefixText = val.slice(0, startSplit);
      const openText = val.slice(startSplit);
      const closeNode = blockEl.childNodes[closeNodeIdx];
      const closeVal = closeNode.nodeValue || '';
      const closeInside = closeVal.slice(0, closeCharIdx + 1);
      const suffixText = closeVal.slice(closeCharIdx + 1);

      const span = makeCiteSpan(doc, 'auto');
      if (prefixText) {
        node.nodeValue = prefixText;
        blockEl.insertBefore(span, node.nextSibling);
      } else {
        blockEl.insertBefore(span, node);
        node.remove();
      }
      span.appendChild(doc.createTextNode(openText));
      // Move intermediate siblings between span and closeNode into span
      while (span.nextSibling && span.nextSibling !== closeNode) {
        span.appendChild(span.nextSibling);
      }
      span.appendChild(doc.createTextNode(closeInside));
      if (suffixText) {
        closeNode.nodeValue = suffixText;
      } else {
        closeNode.remove();
      }
      wrapped += 1;
      i = Array.prototype.indexOf.call(blockEl.childNodes, span) + 1;
    }
    return wrapped;
  }

  function decorateBlock(blockEl) {
    if (!blockEl || blockEl.dataset.refSrcDone === '1') return 0;
    if (blockEl.closest(SKIP_ANCESTOR_SELECTOR)) return 0;
    blockEl.dataset.refSrcDone = '1';

    let wrapped = 0;
    // 1. Whole `<em>(citation)</em>` elements
    wrapped += decorateWholeInlineEmOrCode(blockEl);
    // 2. Cross-node inline parentheticals inside the block AND inside nested `<strong>`/`<em>` containers
    //    e.g. `(*CORE* Ch. 1.9)`, `(`R&J Ch. 15`)`, `<strong>Myth or Science? (<em>R&J Ch. 1 p. 46</em>)</strong>`
    const containers = [blockEl, ...blockEl.querySelectorAll('strong, b, em, i, span')];
    for (const c of containers) {
      if (!c.isConnected || c.closest(SKIP_ANCESTOR_SELECTOR)) continue;
      wrapped += decorateCrossNodeParens(c, blockEl);
    }
    // 3. Single text nodes (inside block or inside strong/em/span children, skipping code/a/katex/already-wrapped)
    const walker = blockEl.ownerDocument.createTreeWalker(blockEl, 4 /* NodeFilter.SHOW_TEXT */);
    const textNodes = [];
    let cur;
    while ((cur = walker.nextNode())) {
      const parent = cur.parentElement;
      if (!parent || parent.closest(SKIP_ANCESTOR_SELECTOR) || parent.closest('code')) continue;
      textNodes.push(cur);
    }
    for (const tn of textNodes) {
      wrapped += decorateTextNode(tn, blockEl);
    }
    return wrapped;
  }

  function decorateContainer(containerEl) {
    if (!containerEl || !containerEl.querySelectorAll) return 0;
    const blocks = containerEl.querySelectorAll(BLOCK_SELECTOR);
    for (const blk of blocks) {
      decorateBlock(blk);
    }
    const total = containerEl.querySelectorAll('.ref-src-cite').length;
    containerEl.dataset.refSourcesCount = String(total);
    return total;
  }

  // ─── Container Observers & Toggle Button Binding ────────────────────────────
  const observedContainers = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  function updateBoundButton(containerEl, btn) {
    if (!btn) return;
    const count = containerEl ? containerEl.querySelectorAll('.ref-src-cite').length : 0;
    btn.dataset.refSourcesCount = String(count);
    syncAllToggleButtons(isShowingSources());
  }

  function attach(containerElOrSel, btnElOrSel) {
    if (typeof document === 'undefined') return;
    const containerEl = typeof containerElOrSel === 'string'
      ? document.querySelector(containerElOrSel)
      : containerElOrSel;
    const btnEl = typeof btnElOrSel === 'string'
      ? document.querySelector(btnElOrSel)
      : btnElOrSel;

    if (btnEl && btnEl.dataset.refSourcesBound !== '1') {
      btnEl.dataset.refSourcesBound = '1';
      btnEl.setAttribute('data-ref-sources-toggle', '1');
      btnEl.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        toggleShowSources();
      });
    }

    if (!containerEl) {
      syncAllToggleButtons(isShowingSources());
      return;
    }

    decorateContainer(containerEl);
    updateBoundButton(containerEl, btnEl);

    if (observedContainers && typeof MutationObserver !== 'undefined') {
      const existing = observedContainers.get(containerEl);
      if (existing) {
        existing.btn = btnEl || existing.btn;
        return;
      }
      const state = { btn: btnEl, scheduled: false };
      const observer = new MutationObserver((mutations) => {
        // Ignore mutations solely from our own class/data attributes
        let hasAdded = false;
        for (const m of mutations) {
          if (m.type === 'childList' && m.addedNodes && m.addedNodes.length > 0) {
            for (const n of m.addedNodes) {
              if (
                n.nodeType === 1
                && !n.classList?.contains('ref-src-cite')
                && !n.classList?.contains('ref-concept-link')
                && !n.classList?.contains('ref-concept-strip')
                && n.tagName !== 'MARK'
                && n.dataset?.refHit !== '1'
              ) {
                hasAdded = true;
                break;
              }
            }
          }
          if (hasAdded) break;
        }
        if (!hasAdded || state.scheduled) return;
        state.scheduled = true;
        Promise.resolve().then(() => {
          state.scheduled = false;
          if (!containerEl.isConnected) return;
          decorateContainer(containerEl);
          updateBoundButton(containerEl, state.btn);
        });
      });
      observer.observe(containerEl, { childList: true, subtree: true });
      state.observer = observer;
      observedContainers.set(containerEl, state);
    }
  }

  function autoInit() {
    applyGlobalClass(isShowingSources());
    if (typeof document === 'undefined') return;
    const initDrawer = () => {
      const drawerBody = document.getElementById('ref-drawer-body');
      const drawerBtn = document.getElementById('ref-drawer-sources-btn');
      if (drawerBody) attach(drawerBody, drawerBtn);
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initDrawer, { once: true });
    } else {
      initDrawer();
    }
  }

  autoInit();

  return {
    STORAGE_KEY,
    BODY_CLASS,
    isSourceCitationText,
    isShowingSources,
    setShowSources,
    toggleShowSources,
    decorateContainer,
    attach,
    syncAllToggleButtons,
  };
}));
