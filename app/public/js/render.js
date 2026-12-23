/* Markdown + KaTeX + Obsidian Reference Drawer utilities for Study-OS */
'use strict';

window.StudyUI = Object.assign(window.StudyUI || {}, (() => {
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isNbLang = () => window.StudyI18n?.getLang?.() === 'nb';
  const tr = (en, nb) => (window.StudyI18n?.t ? window.StudyI18n.t(en, nb) : (isNbLang() ? nb : en));
  const uiLocale = () => (isNbLang() ? 'nb-NO' : 'en-GB');

  const UI_ICONS = Object.freeze({
    eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    tablet: '<rect width="16" height="20" x="4" y="2" rx="2" ry="2"/><line x1="12" x2="12.01" y1="18" y2="18"/>',
    clipboard: '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
    image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
    zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>',
    book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/>',
    lightbulb: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
    coffee: '<path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/>',
    swords: '<polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" x2="19" y1="19" y2="13"/><line x1="16" x2="20" y1="16" y2="20"/><line x1="19" x2="21" y1="21" y2="19"/><polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5"/><line x1="5" x2="9" y1="14" y2="18"/><line x1="7" x2="4" y1="17" y2="20"/><line x1="3" x2="5" y1="19" y2="21"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
    message: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
    medal: '<path d="M7.21 15 2.66 7.14a2 2 0 0 1 .13-2.2L4.4 2.8A2 2 0 0 1 6 2h12a2 2 0 0 1 1.6.8l1.6 2.14a2 2 0 0 1 .14 2.2L16.79 15"/><path d="M11 12 5.12 2.2"/><path d="m13 12 5.88-9.8"/><path d="M8 7h8"/><circle cx="12" cy="17" r="5"/><path d="M12 18v-2h-.5"/>',
    handshake: '<path d="m11 17 2 2a1 1 0 1 0 3-3"/><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/><path d="m21 3 1 11h-2"/><path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/><path d="M3 4h8"/>',
    file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    chart: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    pen: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'chevron-right': '<path d="m9 18 6-6-6-6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    contrast: '<circle cx="12" cy="12" r="10"/><path d="M12 18a6 6 0 0 0 0-12v12z" fill="currentColor" stroke="none"/>',
    maximize: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
    more: '<circle cx="12" cy="12" r="1.25" fill="currentColor"/><circle cx="19" cy="12" r="1.25" fill="currentColor"/><circle cx="5" cy="12" r="1.25" fill="currentColor"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    laptop: '<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16"/>',
    external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    scale: '<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  });

  function icon(name, { size = 14, stroke = 1.9, cls = '', fill = 'none' } = {}) {
    const key = String(name || '');
    if (!Object.prototype.hasOwnProperty.call(UI_ICONS, key)) return '';
    const sizeNum = Number(size);
    const s = Number.isFinite(sizeNum) && sizeNum > 0 ? Math.min(64, Math.max(8, sizeNum)) : 14;
    const strokeNum = Number(stroke);
    const sw = Number.isFinite(strokeNum) && strokeNum > 0 ? Math.min(4, Math.max(0.5, strokeNum)) : 1.9;
    const extraCls = String(cls || '').trim();
    const classAttr = extraCls ? `ui-ico ${esc(extraCls)}` : 'ui-ico';
    const fillAttr = esc(fill === undefined || fill === null || fill === '' ? 'none' : String(fill));
    return `<svg class="${classAttr}" viewBox="0 0 24 24" width="${s}" height="${s}" fill="${fillAttr}" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${UI_ICONS[key]}</svg>`;
  }

  const examLabel = (label) => String(label ?? '')
    .replace(/,\s*(?:WISEflow\s+)?±2%\s+auto-graded/gi, '')
    .replace(/\s+FLOWmulti\s*±2%/gi, '');

  function clockSec(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function minLabel(min) {
    const v = Number(min) || 0;
    return Number.isInteger(v) ? `${v}m` : `${v.toFixed(1)}m`;
  }

  const CALLOUT_META = {
    info: { cls: 'info', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>' },
    note: { cls: 'info', icon: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>' },
    tip: { cls: 'tip', icon: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2Z"/>' },
    hint: { cls: 'tip', icon: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2Z"/>' },
    important: { cls: 'important', icon: '<path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z"/>' },
    warning: { cls: 'warning', icon: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>' },
    caution: { cls: 'warning', icon: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>' },
    danger: { cls: 'danger', icon: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>' },
    example: { cls: 'example', icon: '<path d="M4 6h16M4 12h16M4 18h10"/>' },
    abstract: { cls: 'abstract', icon: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/>' },
    summary: { cls: 'abstract', icon: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/>' },
    question: { cls: 'question', icon: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>' },
    quote: { cls: 'quote', icon: '<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1zM15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/>' },
  };

  function headingSlug(title) {
    return String(title || '')
      .toLowerCase()
      .replace(/\$[^$]+\$/g, (m) => m.replace(/[\$\\{}^_]/g, ''))
      .replace(/[^a-z0-9æøå]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 72) || 'section';
  }

  function cleanOutlineTitle(raw) {
    return String(raw || '')
      .replace(/\$\$([^$]+)\$\$/g, '$1')
      .replace(/\$([^$\n]+)\$/g, (_, tex) => tex.replace(/\\text\{([^}]+)\}/g, '$1').replace(/\\[a-z]+/gi, '').replace(/[{}]/g, ''))
      .replace(/[*_`]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const MD_CACHE_MAX = 400;
  const mdRenderCache = new Map();

  // Zero-dependency native HTML/SVG Mermaid flowchart renderer (flowchart/graph TD|TB|LR|RL|BT)
  function renderMermaidFlowchartHtml(src) {
    const raw = String(src || '').replace(/\r\n?/g, '\n').trim();
    if (!raw) return '';

    const rawLines = raw.split('\n');
    let dir = '';
    let startIdx = 0;
    for (let i = 0; i < rawLines.length; i++) {
      const trimmed = rawLines[i].trim();
      if (!trimmed || trimmed.startsWith('%%')) continue;
      const hm = trimmed.match(/^(?:flowchart|graph)(?:\s+(TD|TB|LR|RL|BT))?\s*;?\s*$/i);
      if (!hm) return '';
      dir = (hm[1] || 'TD').toUpperCase();
      if (dir === 'TB') dir = 'TD';
      startIdx = i + 1;
      break;
    }
    if (!dir) return '';

    const splitStatements = (line) => {
      const parts = [];
      let cur = '';
      let inQuote = false;
      let depthSq = 0;
      let depthPar = 0;
      let depthCur = 0;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"' && line[i - 1] !== '\\') {
          inQuote = !inQuote;
          cur += ch;
          continue;
        }
        if (!inQuote) {
          if (ch === '[') depthSq++;
          else if (ch === ']' && depthSq > 0) depthSq--;
          else if (ch === '(') depthPar++;
          else if (ch === ')' && depthPar > 0) depthPar--;
          else if (ch === '{') depthCur++;
          else if (ch === '}' && depthCur > 0) depthCur--;
          else if (ch === ';' && depthSq === 0 && depthPar === 0 && depthCur === 0) {
            if (cur.trim()) parts.push(cur.trim());
            cur = '';
            continue;
          }
        }
        cur += ch;
      }
      if (cur.trim()) parts.push(cur.trim());
      return parts;
    };

    const readDelimited = (str, start, openCh, closeStr) => {
      let i = start;
      while (i < str.length && /\s/.test(str[i])) i++;
      if (str[i] === '"') {
        i++;
        let out = '';
        while (i < str.length) {
          if (str[i] === '\\' && i + 1 < str.length && str[i + 1] === '"') {
            out += '"';
            i += 2;
            continue;
          }
          if (str[i] === '"') {
            i++;
            break;
          }
          out += str[i++];
        }
        while (i < str.length && /\s/.test(str[i])) i++;
        if (str.startsWith(closeStr, i)) {
          return { text: out, nextPos: i + closeStr.length };
        }
        const closeAt = str.indexOf(closeStr, i);
        if (closeAt >= 0) return { text: out, nextPos: closeAt + closeStr.length };
        return null;
      }
      let out = '';
      let nest = 0;
      const closeCh = closeStr[0];
      while (i < str.length) {
        if (nest === 0 && str.startsWith(closeStr, i)) {
          return { text: out.trim(), nextPos: i + closeStr.length };
        }
        if (str[i] === openCh) nest++;
        else if (str[i] === closeCh && nest > 0) nest--;
        out += str[i++];
      }
      return null;
    };

    const scanNodeAt = (str, pos) => {
      let i = pos;
      while (i < str.length && /\s/.test(str[i])) i++;
      const idMatch = str.slice(i).match(/^[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*/);
      if (!idMatch) return null;
      const id = idMatch[0];
      i += id.length;

      let shape = 'rect';
      let label = id;
      let hasExplicitLabel = false;
      const delimiters = [
        { open: '([', close: '])', openCh: '[', shape: 'stadium' },
        { open: '((', close: '))', openCh: '(', shape: 'circle' },
        { open: '[[', close: ']]', openCh: '[', shape: 'rect' },
        { open: '[', close: ']', openCh: '[', shape: 'rect' },
        { open: '(', close: ')', openCh: '(', shape: 'round' },
        { open: '{', close: '}', openCh: '{', shape: 'diamond' },
      ];
      for (const d of delimiters) {
        if (str.startsWith(d.open, i)) {
          const parsed = readDelimited(str, i + d.open.length, d.openCh, d.close);
          if (parsed) {
            shape = d.shape;
            label = parsed.text;
            hasExplicitLabel = true;
            i = parsed.nextPos;
          }
          break;
        }
      }
      // Skip optional :::className suffix
      const clsMatch = str.slice(i).match(/^:::[A-Za-z0-9_-]+/);
      if (clsMatch) i += clsMatch[0].length;
      return { id, label, shape, hasExplicitLabel, nextPos: i };
    };

    const scanEdgeAt = (str, pos) => {
      let i = pos;
      while (i < str.length && /\s/.test(str[i])) i++;
      const rest = str.slice(i);
      let style = 'solid';
      let directed = true;
      let label = '';
      let consumed = 0;

      // Inline-labeled edge forms: -- text -->, -. text .->, == text ==>
      const inlineMatch =
        rest.match(/^-\.\s+(.+?)\s+\.->/) ||
        rest.match(/^==\s+(.+?)\s+==>/) ||
        rest.match(/^--\s+(.+?)\s+-->/) ||
        rest.match(/^--\s+(.+?)\s+---/);
      if (inlineMatch) {
        label = inlineMatch[1].trim().replace(/^"(.*)"$/, '$1');
        consumed = inlineMatch[0].length;
        if (inlineMatch[0].startsWith('-.')) style = 'dashed';
        else if (inlineMatch[0].startsWith('==')) style = 'thick';
        directed = inlineMatch[0].endsWith('>');
        return { style, directed, label, nextPos: i + consumed };
      }

      const opMatch = rest.match(/^(?:<-->|-+\.+->|==+>|--+>|-\.-+|===+|---+)/);
      if (!opMatch) return null;
      const op = opMatch[0];
      consumed = op.length;
      if (op.includes('.')) style = 'dashed';
      else if (op.includes('=')) style = 'thick';
      directed = op.includes('>') || op.includes('<');

      let j = i + consumed;
      while (j < str.length && /\s/.test(str[j])) j++;
      if (str[j] === '|') {
        const endPipe = str.indexOf('|', j + 1);
        if (endPipe > j) {
          label = str.slice(j + 1, endPipe).trim().replace(/^"(.*)"$/, '$1');
          j = endPipe + 1;
        }
      }
      return { style, directed, label, nextPos: j };
    };

    const nodes = new Map();
    const edges = [];
    const registerNode = (n) => {
      const existing = nodes.get(n.id);
      if (!existing) {
        nodes.set(n.id, { id: n.id, label: n.label, shape: n.shape });
      } else if (n.hasExplicitLabel) {
        existing.label = n.label;
        existing.shape = n.shape;
      }
    };

    for (let i = startIdx; i < rawLines.length; i++) {
      const rawLine = rawLines[i].trim();
      if (!rawLine || rawLine.startsWith('%%')) continue;
      const cleanLine = rawLine;
      for (const stmt of splitStatements(cleanLine)) {
        if (/^(?:subgraph\b|end\b|classDef\b|class\b|style\b|linkStyle\b|click\b|direction\b)/i.test(stmt)) {
          continue;
        }
        let pos = 0;
        const first = scanNodeAt(stmt, pos);
        if (!first) continue;
        registerNode(first);
        let leftGroup = [first.id];
        pos = first.nextPos;

        // Support `A & B --> C`
        while (pos < stmt.length) {
          const amp = stmt.slice(pos).match(/^\s*&\s*/);
          if (!amp) break;
          const extra = scanNodeAt(stmt, pos + amp[0].length);
          if (!extra) break;
          registerNode(extra);
          leftGroup.push(extra.id);
          pos = extra.nextPos;
        }

        while (pos < stmt.length) {
          const edge = scanEdgeAt(stmt, pos);
          if (!edge) break;
          const right = scanNodeAt(stmt, edge.nextPos);
          if (!right) break;
          registerNode(right);
          const rightGroup = [right.id];
          pos = right.nextPos;
          while (pos < stmt.length) {
            const amp = stmt.slice(pos).match(/^\s*&\s*/);
            if (!amp) break;
            const extra = scanNodeAt(stmt, pos + amp[0].length);
            if (!extra) break;
            registerNode(extra);
            rightGroup.push(extra.id);
            pos = extra.nextPos;
          }
          for (const fromId of leftGroup) {
            for (const toId of rightGroup) {
              edges.push({
                from: fromId,
                to: toId,
                label: edge.label,
                style: edge.style,
                directed: edge.directed,
              });
            }
          }
          leftGroup = rightGroup;
        }
      }
    }

    if (!nodes.size) return '';

    const nodeList = [...nodes.values()];
    const outEdges = new Map(nodeList.map((n) => [n.id, []]));
    const inDegree = new Map(nodeList.map((n) => [n.id, 0]));
    for (const e of edges) {
      if (!outEdges.has(e.from) || !nodes.has(e.to)) continue;
      outEdges.get(e.from).push(e);
      inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1);
    }

    const formatNodeInner = (node) => {
      const normalized = String(node.label || node.id).replace(/<br\s*\/?>/gi, '\n');
      const lines = normalized.split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return `<div class="mf-node-title">${esc(node.id)}</div>`;
      const head = `<div class="mf-node-title">${esc(lines[0])}</div>`;
      const body = lines.slice(1).map((l) => `<div class="mf-node-sub">${esc(l)}</div>`).join('');
      return `${head}${body}`;
    };

    const shortNodeTitle = (id) => {
      const n = nodes.get(id);
      if (!n) return id;
      const firstLine = String(n.label || id).replace(/<br\s*\/?>/gi, '\n').split('\n')[0].trim();
      return firstLine.length > 36 ? `${firstLine.slice(0, 35)}…` : firstLine;
    };

    const arrowSvg = (orientation, style = 'solid', directed = true) => {
      const dash = style === 'dashed' ? ' stroke-dasharray="3.5 2.5"' : '';
      const sw = style === 'thick' ? '2.4' : '1.75';
      if (orientation === 'right') {
        const head = directed ? '<path d="M21 5l6 4-6 4"/>' : '';
        return `<svg class="mf-svg mf-arrow-svg mf-arrow-right" viewBox="0 0 30 18" width="28" height="16" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" y1="9" x2="${directed ? 26 : 28}" y2="9"${dash}/>${head}</svg>`;
      }
      const head = directed ? '<path d="M5 17l4 6 4-6"/>' : '';
      return `<svg class="mf-svg mf-arrow-svg mf-arrow-down" viewBox="0 0 18 26" width="16" height="22" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="9" y1="2" x2="9" y2="${directed ? 22 : 24}"${dash}/>${head}</svg>`;
    };

    // Detect clean pure tree / forest (every node has inDegree <= 1 and acyclic)
    const roots = nodeList.filter((n) => (inDegree.get(n.id) || 0) === 0);
    const maxIn = Math.max(0, ...nodeList.map((n) => inDegree.get(n.id) || 0));
    let isPureTree = edges.length > 0 && maxIn <= 1 && roots.length > 0 && dir === 'TD';
    if (isPureTree) {
      const seen = new Set();
      const visit = (id) => {
        if (seen.has(id)) return false;
        seen.add(id);
        for (const e of outEdges.get(id) || []) {
          if (!visit(e.to)) return false;
        }
        return true;
      };
      for (const r of roots) {
        if (!visit(r.id)) {
          isPureTree = false;
          break;
        }
      }
      if (seen.size !== nodeList.length) isPureTree = false;
    }

    let bodyHtml = '';
    if (isPureTree) {
      const renderTreeBranch = (nodeId, depth, incomingEdge = null) => {
        const node = nodes.get(nodeId);
        const kids = outEdges.get(nodeId) || [];
        const depthCls = `mf-depth-${Math.min(depth, 3)}`;
        const shapeCls = `mf-shape-${node.shape || 'rect'}`;
        const connHtml = incomingEdge
          ? `<div class="mf-tree-conn mf-edge-${incomingEdge.style}">
               ${incomingEdge.label ? `<span class="mf-edge-pill">${esc(incomingEdge.label)}</span>` : ''}
               ${arrowSvg('down', incomingEdge.style, incomingEdge.directed)}
             </div>`
          : '';
        const childrenHtml = kids.length
          ? `<div class="mf-tree-children${kids.length === 1 ? ' is-single' : ''}" data-count="${kids.length}">
               ${kids.map((e) => `<div class="mf-tree-branch">${renderTreeBranch(e.to, depth + 1, e)}</div>`).join('')}
             </div>`
          : '';
        return `${connHtml}<div class="mf-node ${depthCls} ${shapeCls}">${formatNodeInner(node)}</div>${childrenHtml}`;
      };
      bodyHtml = `<div class="mf-tree">${roots.map((r) => `<div class="mf-tree-root">${renderTreeBranch(r.id, 0, null)}</div>`).join('')}</div>`;
    } else {
      // Layered DAG layout (works cleanly for LR, RL, BT, diamond/converging TD, and cyclic graphs)
      const layerOf = new Map();
      const seedRoots = roots.length ? roots : [nodeList[0]];
      for (const n of nodeList) layerOf.set(n.id, 0);
      for (const r of seedRoots) layerOf.set(r.id, 0);

      const maxLayerCap = Math.max(1, nodeList.length - 1);
      for (let pass = 0; pass < nodeList.length; pass++) {
        let changed = false;
        for (const e of edges) {
          if (e.from === e.to) continue;
          const srcL = layerOf.get(e.from) ?? 0;
          const dstL = layerOf.get(e.to) ?? 0;
          const nextL = Math.min(maxLayerCap, srcL + 1);
          if (nextL > dstL) {
            layerOf.set(e.to, nextL);
            changed = true;
          }
        }
        if (!changed) break;
      }

      const layerMap = new Map();
      for (const n of nodeList) {
        const l = layerOf.get(n.id) ?? 0;
        if (!layerMap.has(l)) layerMap.set(l, []);
        layerMap.get(l).push(n);
      }
      let orderedLayers = [...layerMap.keys()].sort((a, b) => a - b).map((k) => ({ idx: k, nodes: layerMap.get(k) }));
      const reversed = dir === 'RL' || dir === 'BT';
      if (reversed) orderedLayers = orderedLayers.reverse();

      const extraEdgesByFrom = new Map();
      for (const e of edges) {
        const lFrom = layerOf.get(e.from) ?? 0;
        const lTo = layerOf.get(e.to) ?? 0;
        if (lTo !== lFrom + 1) {
          if (!extraEdgesByFrom.has(e.from)) extraEdgesByFrom.set(e.from, []);
          extraEdgesByFrom.get(e.from).push(e);
        }
      }

      const isHorizontal = dir === 'LR' || dir === 'RL';
      const layerHtmlParts = [];
      for (let li = 0; li < orderedLayers.length; li++) {
        const layerObj = orderedLayers[li];
        const depthCls = `mf-depth-${Math.min(layerObj.idx, 3)}`;
        const cardsHtml = layerObj.nodes
          .map((n) => {
            const extras = extraEdgesByFrom.get(n.id) || [];
            const extraHtml = extras.length
              ? `<div class="mf-node-extra">${extras
                  .map((e) => `<span class="mf-extra-chip">${e.label ? `${esc(e.label)} → ` : '→ '}${esc(shortNodeTitle(e.to))}</span>`)
                  .join('')}</div>`
              : '';
            return `<div class="mf-node ${depthCls} mf-shape-${n.shape || 'rect'}">${formatNodeInner(n)}${extraHtml}</div>`;
          })
          .join('');
        layerHtmlParts.push(`<div class="mf-layer" data-count="${layerObj.nodes.length}">${cardsHtml}</div>`);

        if (li < orderedLayers.length - 1) {
          const curIdx = layerObj.idx;
          const nextIdx = orderedLayers[li + 1].idx;
          const stepEdges = edges.filter((e) => {
            const lf = layerOf.get(e.from);
            const lt = layerOf.get(e.to);
            return reversed ? (lf === nextIdx && lt === curIdx) : (lf === curIdx && lt === nextIdx);
          });
          const primaryStyle = stepEdges.some((e) => e.style === 'thick')
            ? 'thick'
            : stepEdges.length && stepEdges.every((e) => e.style === 'dashed')
            ? 'dashed'
            : 'solid';
          const isDir = !stepEdges.length || stepEdges.some((e) => e.directed);
          const edgeLabels = [...new Set(stepEdges.map((e) => e.label).filter(Boolean))];
          const labelsHtml = edgeLabels.length
            ? `<div class="mf-edge-pills">${edgeLabels.map((lbl) => `<span class="mf-edge-pill">${esc(lbl)}</span>`).join('')}</div>`
            : '';
          layerHtmlParts.push(
            `<div class="mf-step-conn mf-edge-${primaryStyle}${reversed ? ' is-rev' : ''}" aria-hidden="true">
               ${labelsHtml}
               ${arrowSvg(isHorizontal ? 'right' : 'down', primaryStyle, isDir)}
             </div>`
          );
        }
      }
      bodyHtml = `<div class="mf-layers ${isHorizontal ? 'mf-dir-lr' : 'mf-dir-td'}${reversed ? ' is-rev' : ''}">${layerHtmlParts.join('')}</div>`;
    }

    const dirLabel = dir === 'LR' ? 'Left-to-right flow' : dir === 'RL' ? 'Right-to-left flow' : dir === 'BT' ? 'Bottom-to-top flow' : 'Flowchart';
    return `<figure class="mf-figure" data-mf-dir="${esc(dir)}" aria-label="${esc(dirLabel)} diagram">${bodyHtml}</figure>`;
  }

  function looksLikeCurrencyProse(tex) {
    const t = String(tex || '');
    if (!t) return true;
    // Real LaTeX commands, subscripts/superscripts, braces, or math relations are math, not currency prose
    if (/[\\^_{}=<>≤≥≠≈]/.test(t)) return false;
    // Two or more consecutive multi-letter English prose words without LaTeX commands -> prose between two $ prices
    if (/[a-zA-Z]{2,}\s+[a-zA-Z]{2,}/.test(t)) return true;
    // Price starting with a number followed by unit/slash/punctuation/space + English word ($1,200/seat, $10M, $50 to)
    if (/^\d[\d,.]*(?:[kKmMbB](?:n)?\b|[/\-–—),;:\s*_])/.test(t) && /\b[a-zA-Z]{2,}\b/.test(t)) return true;
    return false;
  }

  function renderMarkdownWithMath(rawMd, opts = null) {
    const text = String(rawMd || '').trim();
    if (!text) return '';
    const skipCache = Boolean(opts && opts.skipCache);
    const cacheKey = `${window.StudyApp?.isStaticMode?.() ? 'w' : 'l'}:${window.StudyLovdata ? '1' : '0'}:${text}`;
    if (!skipCache) {
      const cached = mdRenderCache.get(cacheKey);
      if (cached !== undefined) {
        mdRenderCache.delete(cacheKey);
        mdRenderCache.set(cacheKey, cached);
        return cached;
      }
    }
    const cacheReturn = (val) => {
      if (skipCache) return val;
      if (mdRenderCache.size >= MD_CACHE_MAX) {
        const oldest = mdRenderCache.keys().next().value;
        if (oldest !== undefined) mdRenderCache.delete(oldest);
      }
      mdRenderCache.set(cacheKey, val);
      return val;
    };

    // 1. Protect fenced code blocks first so callout/math/highlight regexes never touch code;
    //    intercept ```mermaid flowcharts for zero-dependency native HTML/SVG rendering.
    const codeTokens = [];
    const mermaidTokens = [];
    const mfNonce = Math.random().toString(36).slice(2, 10);
    let safe = text.replace(/```[\s\S]*?```/g, (block) => {
      const mMatch = block.match(/^```[ \t]*mermaid[ \t]*\r?\n([\s\S]*?)```$/i);
      if (mMatch) {
        const chartHtml = renderMermaidFlowchartHtml(mMatch[1]);
        if (chartHtml) {
          const mIdx = mermaidTokens.length;
          mermaidTokens.push(chartHtml);
          return `\n@@MF_SLOT_${mfNonce}_${mIdx}@@\n`;
        }
      }
      const idx = codeTokens.length;
      codeTokens.push(block);
      return `@@CODE_BLOCK_${idx}@@`;
    });

    // 2. Protect display $$...$$ and inline $...$ math tokens before Marked parses underscores/asterisks
    const mathTokens = [];
    const stash = (tex, displayMode) => {
      const idx = mathTokens.length;
      mathTokens.push({ tex, displayMode });
      return `@@MATH_TOKEN_${idx}@@`;
    };

    safe = safe.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => stash(tex, true));
    safe = safe.replace(/\\\[([\s\S]+?)\\\]/g, (_, tex) => stash(tex, true));
    safe = safe.replace(/\\\(([\s\S]+?)\\\)/g, (_, tex) => stash(tex, false));
    safe = safe.replace(/(^|[^\\$])\$([^\n$]+?)\$/g, (m, pre, tex) => {
      if (/^\s|\s$/.test(tex) && !/[\\^_{}=+\-*/]/.test(tex)) return m;
      // Avoid mistaking prose between two currency amounts ($1,200/seat... $950/seat or $20,000 in cash... $8,000) for inline math,
      // while preserving pure math expressions ($0 < p < 1$, $100 - 2p$, $83 - 68$, $0, 2, 5$, $\beta = .58$)
      if (looksLikeCurrencyProse(tex)) return m;
      return `${pre}${stash(tex, false)}`;
    });

    // 2.5 Protect inline code spans before single-tilde protection, callout extraction, and ==highlight==
    const inlineCodeTokens = [];
    safe = safe.replace(/`[^`\n]+`/g, (span) => {
      const idx = inlineCodeTokens.length;
      inlineCodeTokens.push(span);
      return `@@INL_CODE_${idx}@@`;
    });
    const restoreInlineCode = (str) => String(str || '').replace(/@@INL_CODE_(\d+)@@/g, (_, idx) => inlineCodeTokens[Number(idx)] || '');

    // Prevent Marked GFM single-tilde (~35% ... ~75%) from turning approximation ranges into <del> strikethrough,
    // while keeping genuine double-tilde ~~strikethrough~~ intact.
    safe = safe.replace(/(^|[^~])~(?!~)/g, '$1&#126;');

    // 3. Transform Obsidian callouts `> [!kind](+|-)? Title` + contiguous `>` lines into rich colored callouts
    const calloutTokens = [];
    const srcLines = safe.split('\n');
    const outLines = [];
    for (let i = 0; i < srcLines.length; i++) {
      const m = srcLines[i].match(/^>\s*\[!([a-zA-Z]+)\]([-+])?\s*(.*)$/);
      if (!m) {
        outLines.push(srcLines[i]);
        continue;
      }
      const rawKind = m[1].toLowerCase();
      const fold = m[2] || '';
      const rawTitle = restoreInlineCode((m[3] || '').trim());
      const bodyLines = [];
      while (i + 1 < srcLines.length && /^>/.test(srcLines[i + 1])) {
        i++;
        bodyLines.push(srcLines[i].replace(/^>\s?/, ''));
      }
      const meta = CALLOUT_META[rawKind] || CALLOUT_META.info;
      const label = rawTitle || (rawKind.charAt(0).toUpperCase() + rawKind.slice(1));
      const titleHtml = window.marked && typeof window.marked.parseInline === 'function'
        ? window.marked.parseInline(label)
        : esc(label);
      const bodyRaw = restoreInlineCode(
        bodyLines.join('\n').trim()
          .replace(/==([^=\n]+?)==/g, '<mark class="md-highlight">$1</mark>')
          .replace(/\*\*([^\n*]+?\*[^*\n]+?\*[^\n*]*?)\*\*/g, (_, inner) => `<strong>${inner.replace(/\*([^*\n]+?)\*/g, '<em>$1</em>')}</strong>`)
      );
      const bodyHtml = bodyRaw
        ? (window.marked ? window.marked.parse(bodyRaw, { breaks: false, gfm: true }) : `<p>${esc(bodyRaw)}</p>`)
        : '';
      const svg = `<svg class="obs-callout-svg" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${meta.icon}</svg>`;
      let blockHtml;
      if (fold === '-' || fold === '+') {
        blockHtml = `<details class="obs-callout obs-callout-${meta.cls}"${fold === '+' ? ' open' : ''}><summary class="obs-callout-title">${svg}<span>${titleHtml}</span></summary>${bodyHtml ? `<div class="obs-callout-body">${bodyHtml}</div>` : ''}</details>`;
      } else {
        blockHtml = `<div class="obs-callout obs-callout-${meta.cls}"><div class="obs-callout-title">${svg}<span>${titleHtml}</span></div>${bodyHtml ? `<div class="obs-callout-body">${bodyHtml}</div>` : ''}</div>`;
      }
      const cIdx = calloutTokens.length;
      calloutTokens.push(blockHtml);
      outLines.push(`\n@@CALLOUT_BLOCK_${cIdx}@@\n`);
    }
    safe = outLines.join('\n');

    // 4. Support Obsidian ==highlight== and fix CommonMark nested bold+italic (`**... (*italic!*)**:`
    //    and parenthetical `*(... **bold** ...)*`) outside inline code spans & fenced code blocks
    safe = safe.replace(/==([^=\n]+?)==/g, '<mark class="md-highlight">$1</mark>');
    safe = safe.replace(/\*\*([^\n*]+?\*[^*\n]+?\*[^\n*]*?)\*\*/g, (_, inner) => `<strong>${inner.replace(/\*([^*\n]+?)\*/g, '<em>$1</em>')}</strong>`);
    safe = safe.replace(/(?<![*\w])\*\(([^\n]+?)\)\*(?!\*)/g, (m, inner) => (
      /\*\*[^*\n]+\*\*/.test(inner)
        ? `<em>(${inner.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')})</em>`
        : m
    ));
    safe = restoreInlineCode(safe);
    safe = safe.replace(/@@CODE_BLOCK_(\d+)@@/g, (_, idx) => codeTokens[Number(idx)] || '');

    let html = window.marked ? window.marked.parse(safe, { breaks: false, gfm: true }) : `<p>${esc(safe)}</p>`;

    // Restore callout blocks (strip wrapping <p> if marked wrapped placeholder)
    html = html.replace(/<p>@@CALLOUT_BLOCK_(\d+)@@<\/p>|@@CALLOUT_BLOCK_(\d+)@@/g, (_, a, b) => {
      return calloutTokens[Number(a ?? b)] || '';
    });

    // Mark mermaid flowchart slots with per-render nonce (hydrated AFTER DOM hardening so untrusted SVG is always stripped)
    if (mermaidTokens.length) {
      const mfSlotRe = new RegExp(`<p>@@MF_SLOT_${mfNonce}_(\\d+)@@<\\/p>|@@MF_SLOT_${mfNonce}_(\\d+)@@`, 'g');
      html = html.replace(mfSlotRe, (_, a, b) => `<div data-mf-nonce="${mfNonce}" data-mf-slot="${Number(a ?? b)}"></div>`);
    }

    // 5. Render stashed math via KaTeX
    html = html.replace(/@@MATH_TOKEN_(\d+)@@/g, (_, idxStr) => {
      const item = mathTokens[Number(idxStr)];
      if (!item) return '';
      if (window.katex) {
        try {
          return window.katex.renderToString(item.tex.trim(), {
            displayMode: item.displayMode,
            throwOnError: false,
            strict: false,
          });
        } catch (err) {
          return `<code>${esc(item.tex)}</code>`;
        }
      }
      return item.displayMode ? `<pre>${esc(item.tex)}</pre>` : `<code>${esc(item.tex)}</code>`;
    });

    // 6. Post-process DOM cleanly: HTML hardening, heading anchors, scrollable tables, internal links, and Lovdata § citation pills
    if (html.includes('<') || html.includes('obsidian://') || html.includes('§')) {
      const content = document.createElement('template');
      content.innerHTML = html;

      // Harden HTML output: strip active/unsafe elements, untrusted SVG/MathML, inline on* handlers, and javascript:/vbscript:/data: URLs
      const DANGEROUS_ELEMENTS = 'script, iframe, object, embed, style, noscript, noembed, noframes, template, base, meta, link, form, textarea, title, xmp, plaintext, foreignobject, animate, set, animatemotion, animatetransform, animatecolor, mpath, use, handler, annotation-xml';
      for (const badEl of content.content.querySelectorAll(DANGEROUS_ELEMENTS)) {
        badEl.remove();
      }
      for (const svg of content.content.querySelectorAll('svg')) {
        if (!svg.classList.contains('obs-callout-svg') && !svg.closest('.katex')) svg.remove();
      }
      for (const math of content.content.querySelectorAll('math')) {
        if (!math.closest('.katex')) math.remove();
      }
      for (const el of content.content.querySelectorAll('*')) {
        const attrs = Array.from(el.attributes);
        for (const attr of attrs) {
          const attrName = attr.name.toLowerCase();
          if (attrName.startsWith('on') || attrName === 'srcdoc') {
            el.removeAttribute(attr.name);
            continue;
          }
          if (attrName === 'href' || attrName === 'src' || attrName === 'xlink:href' || attrName === 'action' || attrName === 'formaction' || attrName === 'poster') {
            const normUrl = String(attr.value || '').replace(/[\u0000-\u0020\u007F]+/g, '').toLowerCase();
            if (/^(?:javascript|vbscript|data):/.test(normUrl)) {
              el.removeAttribute(attr.name);
            }
            continue;
          }
          if (attrName === 'srcset') {
            const hasUnsafeSrcset = String(attr.value || '').split(',').some((entry) => {
              const trimmed = entry.trim();
              if (!trimmed) return false;
              const urlToken = trimmed.split(/\s+/)[0] || '';
              const normToken = urlToken.replace(/[\u0000-\u0020\u007F]+/g, '');
              const normFull = trimmed.replace(/[\u0000-\u0020\u007F]+/g, '');
              return /^(?:javascript|vbscript|data):/i.test(normToken) || /^(?:javascript|vbscript|data):/i.test(normFull);
            });
            if (hasUnsafeSrcset) {
              el.removeAttribute(attr.name);
            }
          }
        }
      }

      // Hydrate trusted Mermaid flowchart diagrams after untrusted SVG/script hardening
      if (mermaidTokens.length) {
        for (const slotEl of content.content.querySelectorAll(`[data-mf-nonce="${mfNonce}"]`)) {
          const idx = Number(slotEl.getAttribute('data-mf-slot'));
          const chartHtml = mermaidTokens[idx] || '';
          if (chartHtml) {
            const tpl = document.createElement('template');
            tpl.innerHTML = chartHtml;
            slotEl.replaceWith(tpl.content);
          } else {
            slotEl.remove();
          }
        }
      }

      // Tag headings with clean IDs for Outline click-to-jump and Scroll-Spy
      for (const h of content.content.querySelectorAll('h1, h2, h3, h4')) {
        const plain = (h.textContent || '').trim();
        if (plain) {
          if (!h.id) h.id = `ref-h-${headingSlug(plain)}`;
          h.dataset.headingTitle = plain;
        }
      }

      // Wrap tables in horizontal scroll wrappers & prevent 1-char column crushes (like Ch. -> C/h.)
      for (const tbl of content.content.querySelectorAll('table')) {
        if (tbl.parentElement?.classList?.contains('md-table-wrap')) continue;
        const wrap = document.createElement('div');
        wrap.className = 'md-table-wrap';
        tbl.replaceWith(wrap);
        wrap.appendChild(tbl);
        const firstTh = tbl.querySelector('thead th:first-child');
        const firstCells = [...tbl.querySelectorAll('tbody tr td:first-child')];
        if (
          firstTh
          && firstTh.textContent.trim().length <= 6
          && firstCells.length > 0
          && firstCells.every((td) => td.textContent.trim().length <= 14)
        ) {
          tbl.classList.add('md-tbl-compact-first');
        }
        const lastTh = tbl.querySelector('thead th:last-child');
        const lastCells = [...tbl.querySelectorAll('tbody tr td:last-child')];
        if (
          lastTh
          && /^(?:link|ref|ch\.?|go|sec\.?|chapter)$/i.test(lastTh.textContent.trim())
          && lastCells.length > 0
          && lastCells.every((td) => td.textContent.trim().length <= 24)
        ) {
          tbl.classList.add('md-tbl-compact-last');
        }
      }

      // Rewrite obsidian:// internal links so clicking "Ch. 1" or "Worked Examples" jumps smoothly in-app
      if (window.StudyApp?.isStaticMode() && html.includes('obsidian://')) {
        for (const link of content.content.querySelectorAll('a[href^="obsidian://"]')) {
          try {
            const url = new URL(link.getAttribute('href'));
            const [file, ...headingParts] = (url.searchParams.get('file') || '').split('#');
            const headingStr = headingParts.join('#');
            const target = window.StudyApp.publicReferenceUrl(file, headingStr);
            if (target) {
              link.href = target;
              link.dataset.refJumpFile = file || '';
              link.dataset.refJumpHeading = headingStr || '';
              link.classList.add('obs-internal-link');
            } else {
              const label = document.createElement('span');
              label.className = 'muted';
              label.title = 'See the original course or local archive for this source.';
              label.replaceChildren(...link.childNodes);
              link.replaceWith(label);
            }
          } catch {}
        }
      }

      // Zero-XSS Lovdata § citation pill pass (pure DOM TreeWalker — zero innerHTML interpolation)
      if (html.includes('§') && typeof window.StudyLovdata?.findCitationMatches === 'function') {
        const walker = document.createTreeWalker(content.content, NodeFilter.SHOW_TEXT);
        const candidateNodes = [];
        let tNode;
        while ((tNode = walker.nextNode())) {
          const nodeText = tNode.nodeValue;
          if (!nodeText || !nodeText.includes('§')) continue;
          const parentEl = tNode.parentElement;
          if (parentEl && parentEl.closest('code, pre, .katex, a, button, script, style, svg, math, textarea, .lovdata-cite-pill')) {
            continue;
          }
          candidateNodes.push(tNode);
        }
        for (const textNode of candidateNodes) {
          const rawText = textNode.nodeValue || '';
          const matches = window.StudyLovdata.findCitationMatches(rawText);
          if (!matches || !matches.length) continue;
          const frag = document.createDocumentFragment();
          let cursor = 0;
          let linked = 0;
          for (const m of matches) {
            if (!m || m.start < cursor || m.end <= m.start) continue;
            if (!m.url || !m.url.startsWith('https://lovdata.no/')) continue;
            if (m.start > cursor) {
              frag.appendChild(document.createTextNode(rawText.slice(cursor, m.start)));
            }
            const pill = document.createElement('a');
            pill.className = 'lovdata-cite-pill';
            pill.href = m.url;
            pill.dataset.lovdataLaw = m.lawKey;
            pill.dataset.lovdataSec = m.section;
            pill.target = '_blank';
            pill.rel = 'noopener noreferrer';
            pill.title = `${m.shortTitle} § ${m.section} — Open in Lovdata Reader`;
            pill.textContent = m.matchText;
            frag.appendChild(pill);
            cursor = m.end;
            linked++;
          }
          if (!linked) continue;
          if (cursor < rawText.length) {
            frag.appendChild(document.createTextNode(rawText.slice(cursor)));
          }
          textNode.replaceWith(frag);
        }
      }
      return cacheReturn(content.innerHTML);
    }

    return cacheReturn(html);
  }

  const OUTLINE_STOP_WORDS = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'your', 'what', 'when', 'where', 'which',
    'have', 'has', 'are', 'was', 'were', 'not', 'but', 'all', 'any', 'can', 'how', 'why', 'use', 'using',
    'find', 'calculate', 'compute', 'determine', 'show', 'explain', 'part', 'question', 'exercise', 'problem',
    'task', 'exam', 'autumn', 'spring', 'mock', 'session', 'tutoring', 'pts', 'points', 'total', 'above',
    'below', 'given', 'following', 'data', 'table', 'figure', 'ltd', 'company', 'firm', 'year', 'years',
    'topic', 'chapter', 'lecture', 'unit', 'core', 'micro', 'macro', 'slides', 'summary', 'overview',
    // Generic math & structural terms that cause noisy false-positive chapter matches
    'function', 'functions', 'graph', 'graphs', 'curve', 'curves', 'value', 'values', 'point', 'points',
    'formula', 'formulas', 'equation', 'equations', 'expression', 'expressions', 'number', 'numbers',
    'standard', 'form', 'forms', 'basic', 'rule', 'rules', 'method', 'methods', 'pattern', 'patterns',
    'worked', 'example', 'examples', 'check', 'solve', 'solving', 'means', 'treat', 'whole', 'used',
    'later', 'together', 'interpret', 'interpretation', 'valid', 'separate', 'right', 'other', 'different',
    'first', 'second', 'third', 'one', 'two', 'three', 'step', 'steps', 'result', 'results', 'note', 'notes',
    'variable', 'variables', 'general', 'special', 'case', 'cases', 'kind', 'kinds', 'read', 'sketch',
    'inspect', 'without', 'inside', 'before', 'after', 'multiple', 'single', 'open', 'closed', 'word',
  ]);
  const META_HEADING_RE = /^(course index|method & formula finder|source map|verification|setup|exam strategy|coverage and sources|quick index|table of contents|semester roadmap|dual course index|scenario-cue|master \d+-pair|\d+\.\s*exam strategy|robbins & judge .*myth or science)/i;
  const FOUNDATIONAL_HEADING_RE = /\b(basic derivatives|differentiation rules|tangents and differentiation|derivative as a limit|combining functions|lines and simultaneous|quadratic functions|polynomials,?\s*division|factorisation|algebraic|exponential and logarithmic rules|arithmetic|powers and roots|fractions|elementary|fundamentals|prerequisites|beginner map)\b/i;

  function stemConceptToken(tok) {
    let s = String(tok || '').toLowerCase();
    if (s.length <= 4) return s;
    if (s.endsWith('ies') && s.length > 5) return `${s.slice(0, -3)}y`;
    if (s.endsWith('es') && /(ches|shes|xes|zes|ses)$/.test(s) && s.length > 5) return s.slice(0, -2);
    if (s.endsWith('s') && !s.endsWith('ss') && !s.endsWith('us') && !s.endsWith('is')) return s.slice(0, -1);
    return s;
  }

  function tokenizeConceptText(str) {
    const raw = String(str || '')
      .toLowerCase()
      .replace(/[^a-z0-9æøå]+/gi, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !OUTLINE_STOP_WORDS.has(w) && !/^\d+$/.test(w));
    const out = new Set();
    for (const w of raw) {
      out.add(w);
      const st = stemConceptToken(w);
      if (st.length >= 3 && !OUTLINE_STOP_WORDS.has(st)) out.add(st);
    }
    return [...out];
  }

  function normalizeHeadingForMatch(raw) {
    return String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/^#+\s*/, '')
      .replace(/`/g, '')
      .replace(/\s+/g, ' ');
  }

  function findRelevantReferenceHeadings(question, courseMeta, toc = [], bank = null, noteIndex = null) {
    const empty = {
      primaryHeading: '',
      primaryChapterLine: null,
      primaryChapterTitle: '',
      coreHeadings: [],
      backgroundHeadings: [],
      relatedHeadings: new Set(),
      relatedChapterLines: new Set(),
      backgroundSet: new Set(),
    };
    if (!question || !Array.isArray(toc) || !toc.length) return empty;

    const qHeading = String(question.obsidianLink?.heading || '').trim();
    const topicObj = (bank?.topics || []).find((t) => String(t.id) === String(question.topicId));
    const topicNumMatch = String(question.topicId || '').match(/\d+/);
    const topicNum = topicNumMatch ? topicNumMatch[0] : '';

    // Map each TOC entry to its enclosing H2 chapter + count H3 children per H2
    const chapterLineFor = new Map();
    const chapterTitleFor = new Map();
    const chapterChildrenCount = new Map();
    let curH2 = null;
    for (const h of toc) {
      if (h.level <= 2) curH2 = h;
      const chLine = curH2 ? curH2.line : h.line;
      chapterLineFor.set(h.line, chLine);
      chapterTitleFor.set(h.line, curH2 ? curH2.title : h.title);
      if (h.level === 3 && curH2) {
        chapterChildrenCount.set(curH2.line, (chapterChildrenCount.get(curH2.line) || 0) + 1);
      }
    }

    // 1. Resolve Primary heading (prefer specific H3 over whole H2 when prompt matches an H3 inside that chapter)
    let primary = null;
    if (qHeading) {
      const qNorm = normalizeHeadingForMatch(qHeading);
      primary = toc.find((h) => normalizeHeadingForMatch(h.title) === qNorm)
        || toc.find((h) => {
          const hNorm = normalizeHeadingForMatch(h.title);
          return hNorm.includes(qNorm) || (hNorm.length >= 8 && qNorm.includes(hNorm));
        });
    }
    if (!primary && topicObj?.obsidianHeading) {
      const tNorm = normalizeHeadingForMatch(topicObj.obsidianHeading);
      primary = toc.find((h) => {
        const hNorm = normalizeHeadingForMatch(h.title);
        return hNorm === tNorm || hNorm.includes(tNorm);
      });
    }
    if (!primary && topicNum) {
      const topicRe = new RegExp(`(^|\\b)(topic|ch\\.?|chapter|lesson|module|section)\\s*0?${topicNum}\\b|^${topicNum}\\.\\s`, 'i');
      primary = toc.find((h) => h.level === 2 && topicRe.test(h.title))
        || toc.find((h) => h.level === 3 && topicRe.test(h.title));
    }

    const basePrimaryChapterLine = primary ? chapterLineFor.get(primary.line) : null;
    const basePrimaryChapterTitle = primary ? chapterTitleFor.get(primary.line) : '';

    // 2. Score all candidate chapters/subchapters with stem-aware precision + foundational/mastery balancing
    const promptCoreText = [
      question.title || '',
      (question.tags || []).join(' '),
      (question.promptMarkdown || '').slice(0, 900),
      (question.wiseflowFields || []).map((f) => `${f.label || ''} ${f.group || ''}`).join(' '),
    ].join(' ');
    const hintAndTopicText = [
      (question.hints || []).join(' '),
      topicObj?.title || '',
    ].join(' ');

    const coreTokens = new Set(tokenizeConceptText(promptCoreText));
    const auxTokens = new Set(tokenizeConceptText(hintAndTopicText));
    const qLower = `${promptCoreText} ${hintAndTopicText}`.toLowerCase();

    // Catch explicit cross-references like "Ch. 8", "Topic 5"
    const explicitNums = new Set();
    for (const m of `${promptCoreText} ${hintAndTopicText}`.matchAll(/\b(?:topic|ch\.?|chapter|lesson|unit|module|kapittel|kap\.?|forelesning|modul)\s*0?(\d{1,2})\b/gi)) {
      explicitNums.add(m[1]);
    }

    // 2b. Full-text body-aware concept cue extraction (course- & language-agnostic, strictly spoiler-free: prompt/title/tags only)
    const bodyIndex = noteIndex instanceof Map && noteIndex.size ? noteIndex : null;
    const quotedPhrases = [];
    const promptBigrams = [];
    const rarePromptWords = [];
    const phraseDf = new Map();
    const bigramDf = new Map();
    const wordDf = new Map();
    if (bodyIndex) {
      const promptRaw = String(question.promptMarkdown || '').slice(0, 1200);
      const qSeen = new Set();
      for (const m of promptRaw.matchAll(/(?:^|[\s(])['"‘“«]([^'"’”»\n]{4,48})['"’”»]/g)) {
        const folded = foldSearchText(m[1]).replace(/[^a-z0-9\s-]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (folded.length >= 4 && !/^(?:s|t|re|ve|ll|d|m)\s/.test(folded) && !qSeen.has(folded)) {
          qSeen.add(folded);
          quotedPhrases.push(folded);
        }
      }
      const promptWords = foldSearchText(`${question.title || ''} ${promptRaw}`)
        .replace(/[^a-z0-9\s]+/g, ' ')
        .split(/\s+/)
        .filter(Boolean);
      const bgSeen = new Set();
      const rwSeen = new Set();
      for (let i = 0; i < promptWords.length; i++) {
        const w = promptWords[i];
        if (w.length >= 6 && !OUTLINE_STOP_WORDS.has(w) && !/^\d+$/.test(w) && !rwSeen.has(w)) {
          rwSeen.add(w);
          rarePromptWords.push(w);
        }
        const next = promptWords[i + 1];
        if (next && w.length >= 4 && next.length >= 4 && !OUTLINE_STOP_WORDS.has(w) && !OUTLINE_STOP_WORDS.has(next) && !/^\d+$/.test(w) && !/^\d+$/.test(next)) {
          const bg = `${w} ${next}`;
          if (!bgSeen.has(bg) && !qSeen.has(bg)) {
            bgSeen.add(bg);
            promptBigrams.push(bg);
          }
        }
      }
      // Compute document frequency across non-meta sections (IDF rarity scoring)
      for (const h of toc) {
        if (h.level < 2 || h.level > 3 || META_HEADING_RE.test(h.title)) continue;
        const body = bodyIndex.get(h.line)?.folded || '';
        if (!body) continue;
        for (const p of quotedPhrases) if (body.includes(p)) phraseDf.set(p, (phraseDf.get(p) || 0) + 1);
        for (const bg of promptBigrams) if (body.includes(bg)) bigramDf.set(bg, (bigramDf.get(bg) || 0) + 1);
        for (const w of rarePromptWords) if (body.includes(w)) wordDf.set(w, (wordDf.get(w) || 0) + 1);
      }
    }

    // Score candidate subchapters (prefer H3s; include H2s only if they have no H3 children)
    const candidates = [];
    for (const h of toc) {
      if (h.level < 2 || h.level > 3) continue;
      if (META_HEADING_RE.test(h.title)) continue;
      const hasH3Children = h.level === 2 && (chapterChildrenCount.get(h.line) || 0) > 0;
      const hClean = cleanOutlineTitle(h.title);
      const rawTerms = String(hClean || '')
        .toLowerCase()
        .replace(/[^a-z0-9æøå]+/gi, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !OUTLINE_STOP_WORDS.has(w) && !/^\d+$/.test(w));
      const uniqueStems = [...new Set(rawTerms.map(stemConceptToken).filter((s) => s.length >= 3 && !OUTLINE_STOP_WORDS.has(s)))];
      if (!uniqueStems.length && !bodyIndex) continue;

      let score = 0;
      let coreHits = 0;
      let auxHits = 0;
      let exactBodyPhraseHits = 0;
      for (const st of uniqueStems) {
        if (coreTokens.has(st)) {
          score += st.length >= 6 ? 4.2 : 2.6;
          coreHits++;
        } else if (st.length >= 5 && promptCoreText.toLowerCase().includes(st)) {
          score += 3.0;
          coreHits++;
        } else if (auxTokens.has(st)) {
          score += st.length >= 6 ? 1.8 : 1.1;
          auxHits++;
        } else if (st.length >= 6 && qLower.includes(st)) {
          score += 1.0;
          auxHits++;
        }
      }

      // Full-text section body matching (catches terms like 'glass cliff', 'job crafting', Norwegian legal/econ terms
      // that appear inside a subchapter body even when absent from the heading title!)
      if (bodyIndex && !hasH3Children) {
        const body = bodyIndex.get(h.line)?.folded || '';
        if (body) {
          for (const p of quotedPhrases) {
            const df = phraseDf.get(p) || 0;
            if (df >= 1 && df <= 4 && body.includes(p)) {
              score += df <= 2 ? 14.0 : 7.5;
              coreHits += 2;
              exactBodyPhraseHits++;
            }
          }
          for (const bg of promptBigrams) {
            const df = bigramDf.get(bg) || 0;
            if (df >= 1 && df <= 4 && body.includes(bg)) {
              score += df <= 2 ? 8.5 : 4.2;
              coreHits++;
              if (df <= 2) exactBodyPhraseHits++;
            }
          }
          let rareWordBonus = 0;
          for (const w of rarePromptWords) {
            const df = wordDf.get(w) || 0;
            if (df >= 1 && df <= 3 && body.includes(w)) {
              rareWordBonus += df === 1 ? 4.6 : df === 2 ? 3.2 : 1.8;
              coreHits++;
              if (rareWordBonus >= 9.5) break;
            }
          }
          score += rareWordBonus;
        }
      }

      const hNumMatch = hClean.match(/^(?:topic|ch\.?|chapter|lesson|kapittel|kap\.?|forelesning|modul)?\s*0?(\d{1,2})(?:\.|\b)/i);
      const hChapterNum = hNumMatch ? hNumMatch[1] : '';
      const explicitCross = Boolean(hChapterNum && explicitNums.has(hChapterNum) && hChapterNum !== topicNum);
      if (explicitCross) {
        score += 5.5;
        coreHits++;
      }

      const chLine = chapterLineFor.get(h.line);
      const inPrimaryChapter = basePrimaryChapterLine !== null && chLine === basePrimaryChapterLine;
      if (inPrimaryChapter && h.level === 3 && (coreHits > 0 || auxHits > 0)) {
        score += 1.8;
      }

      // Check whether this section is an assumed/foundational prerequisite (or already mastered outside primary chapter)
      const isFoundationalTitle = FOUNDATIONAL_HEADING_RE.test(hClean) || FOUNDATIONAL_HEADING_RE.test(chapterTitleFor.get(h.line) || '');
      const topicReady = (!inPrimaryChapter && hChapterNum && courseMeta?.courseId)
        ? window.StudyApp?.getTopicReadiness?.(courseMeta.courseId, hChapterNum)
        : null;
      const isMasteredCrossChapter = Boolean(topicReady && (topicReady.status === 'ready' || Number(topicReady.coveragePct || 0) >= 70));
      const isAssumedBackground = !inPrimaryChapter && !explicitCross && exactBodyPhraseHits === 0 && (isFoundationalTitle || isMasteredCrossChapter);

      const minScore = inPrimaryChapter ? 2.4 : 4.2;
      if ((coreHits >= 1 && score >= minScore) || (coreHits + auxHits >= 2 && score >= minScore + 1.0)) {
        candidates.push({
          h,
          chLine,
          hChapterNum,
          hasH3Children,
          inPrimaryChapter,
          isAssumedBackground,
          exactBodyPhraseHits,
          score: hasH3Children ? score * 0.72 : score,
          coreHits,
        });
      }
    }

    // If primary was a broad H2 chapter with H3 children, narrow primary to its best matching H3 child!
    const primaryH3Matches = candidates
      .filter((c) => c.inPrimaryChapter && c.h.level === 3)
      .sort((a, b) => b.exactBodyPhraseHits - a.exactBodyPhraseHits || b.score - a.score || a.h.line - b.h.line);
    if (primary && primary.level === 2 && (chapterChildrenCount.get(primary.line) || 0) > 0 && primaryH3Matches.length > 0) {
      primary = primaryH3Matches[0].h;
    }
    // If an exact quoted/rare prompt phrase (e.g. 'glass cliff') lives exclusively in another H3 while current primary lacks it,
    // promote that exact-match H3 to primary so the true concept section is always flagged Needed #1!
    if (bodyIndex && quotedPhrases.length > 0) {
      const primaryBody = primary ? (bodyIndex.get(primary.line)?.folded || '') : '';
      const primaryHasQuoted = primary && quotedPhrases.some((p) => (phraseDf.get(p) || 0) <= 4 && primaryBody.includes(p));
      if (!primaryHasQuoted) {
        const bestExact = candidates
          .filter((c) => !c.hasH3Children && c.exactBodyPhraseHits > 0 && c.score >= 12)
          .sort((a, b) => Number(b.inPrimaryChapter) - Number(a.inPrimaryChapter) || b.exactBodyPhraseHits - a.exactBodyPhraseHits || b.score - a.score)[0];
        if (bestExact) {
          primary = bestExact.h;
        }
      }
    }

    const primaryHeading = primary?.title || '';
    const primaryChapterLine = primary ? chapterLineFor.get(primary.line) : basePrimaryChapterLine;
    const primaryChapterTitle = primary ? chapterTitleFor.get(primary.line) : basePrimaryChapterTitle;

    // Select tight Core Needed (max 3 total including primary) vs Assumed Background (max 3)
    const coreEntries = [];
    const bgEntries = [];
    const usedLines = new Set();
    if (primary) {
      coreEntries.push(primary);
      usedLines.add(primary.line);
    }

    // A linked H4 targets a specific concept. Adding its parent duplicates the
    // same material and can bury that concept under a whole chapter.
    if (primary?.level === 4) {
      return {
        ...empty, primaryHeading, primaryChapterLine, primaryChapterTitle,
        coreHeadings: [primaryHeading],
      };
    }

    // Prefer specific H3 candidates over parent H2s that already have H3 matches
    const matchedH3Chapters = new Set(candidates.filter((c) => c.h.level === 3).map((c) => c.chLine));
    const filtered = candidates
      .filter((c) => !usedLines.has(c.h.line))
      .filter((c) => !(c.hasH3Children && matchedH3Chapters.has(c.chLine)))
      .sort((a, b) => b.score - a.score || a.h.line - b.h.line);

    const perChapterCore = new Map();
    if (primary) perChapterCore.set(chapterLineFor.get(primary.line), 1);

    for (const item of filtered) {
      if (item.isAssumedBackground) {
        if (bgEntries.length < 3 && !bgEntries.some((x) => x.line === item.h.line)) {
          bgEntries.push(item.h);
        }
        continue;
      }
      if (coreEntries.length >= 3) {
        if (bgEntries.length < 3 && item.score >= 4.0) bgEntries.push(item.h);
        continue;
      }
      const chCount = perChapterCore.get(item.chLine) || 0;
      if (chCount >= 2) {
        if (bgEntries.length < 3 && item.score >= 4.0) bgEntries.push(item.h);
        continue;
      }
      coreEntries.push(item.h);
      usedLines.add(item.h.line);
      perChapterCore.set(item.chLine, chCount + 1);
    }

    // Keep continuous reading order (ascending line order in the book!)
    coreEntries.sort((a, b) => a.line - b.line);
    bgEntries.sort((a, b) => a.line - b.line);

    const coreHeadings = coreEntries.map((h) => h.title);
    const backgroundHeadings = bgEntries.map((h) => h.title);
    const relatedHeadings = new Set(coreHeadings.filter((t) => t !== primaryHeading));
    const relatedChapterLines = new Set(coreEntries.map((h) => chapterLineFor.get(h.line)));
    const backgroundSet = new Set(backgroundHeadings);

    return {
      primaryHeading,
      primaryChapterLine,
      primaryChapterTitle,
      coreHeadings,
      backgroundHeadings,
      relatedHeadings,
      relatedChapterLines,
      backgroundSet,
    };
  }

  // Fold diacritics (Norwegian æ/ø/å + accented Latin) for fast full-text reference search.
  function foldSearchText(raw) {
    return String(raw || '')
      .toLowerCase()
      .replace(/æ/g, 'ae')
      .replace(/ø/g, 'o')
      .replace(/å/g, 'a')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function tokenizeSearchQuery(raw) {
    return foldSearchText(raw).trim().split(/\s+/).filter(Boolean);
  }

  // Index each paragraph once under its nearest heading. Keep private notes in memory.
  function referenceIndex(markdown, toc) {
    const lines = String(markdown || '').split('\n');
    const items = (toc || []).filter((h) => h.level >= 2 && h.level <= 4);
    const index = new Map();
    items.forEach((h, i) => {
      const startLine = Number.isFinite(h.line) ? h.line + 1 : 0;
      const endLine = Number.isFinite(items[i + 1]?.line) ? items[i + 1].line : lines.length;
      const raw = lines.slice(startLine, endLine).join('\n');
      const text = raw.replace(/```[\s\S]*?```/g, ' ').replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
      const lower = text.toLowerCase();
      const folded = foldSearchText(text);
      index.set(h.line, { text, lower, folded });
    });
    return index;
  }

  const REF_SEARCH_SORT_KEY = 'study-os-ref-search-sort';
  function getRefSearchSort() {
    try {
      return localStorage.getItem(REF_SEARCH_SORT_KEY) === 'hits' ? 'hits' : 'chapter';
    } catch {
      return 'chapter';
    }
  }
  function setRefSearchSort(mode) {
    const clean = mode === 'hits' ? 'hits' : 'chapter';
    try { localStorage.setItem(REF_SEARCH_SORT_KEY, clean); } catch {}
    return clean;
  }

  function isWordStartAt(haystack, idx) {
    if (idx <= 0) return true;
    const prev = haystack.charCodeAt(idx - 1);
    const isAsciiAlphaNum = (prev >= 48 && prev <= 57) || (prev >= 65 && prev <= 90) || (prev >= 97 && prev <= 122);
    if (isAsciiAlphaNum) return false;
    // Also treat folded/non-ASCII letters (Norwegian æøå etc. in raw lowercase strings) as word characters
    if (prev >= 192) {
      const ch = haystack[idx - 1];
      if (/\p{L}|\p{N}/u.test(ch)) return false;
    }
    return true;
  }

  function escapeRegexLiteral(s) {
    return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function buildPhraseRegex(tokens, { allowInfix = false } = {}) {
    if (!Array.isArray(tokens) || tokens.length < 2) return null;
    const joined = tokens.map(escapeRegexLiteral).join('[\\s\\-–—/:,]+');
    const prefix = allowInfix ? '' : '(?:^|[^a-z0-9\\u00C0-\\u024F])';
    try {
      return new RegExp(`${prefix}(${joined})`, 'gi');
    } catch {
      return null;
    }
  }

  function findTokenPositions(haystack, needle, { allowInfix = false, max = 99 } = {}) {
    const out = [];
    if (!haystack || !needle) return out;
    let from = 0;
    while (from < haystack.length && out.length < max) {
      const at = haystack.indexOf(needle, from);
      if (at < 0) break;
      if (allowInfix || isWordStartAt(haystack, at)) {
        out.push(at);
        from = at + needle.length;
      } else {
        from = at + 1;
      }
    }
    return out;
  }

  function findPhraseMatchPositions(haystack, tokens, { allowInfix = false, max = 50 } = {}) {
    const re = buildPhraseRegex(tokens, { allowInfix });
    if (!re || !haystack) return [];
    const out = [];
    let m;
    while ((m = re.exec(haystack)) && out.length < max) {
      const full = m[0] || '';
      const group = m[1] || full;
      const offset = full.length - group.length;
      out.push({ pos: m.index + offset, len: group.length });
      if (re.lastIndex <= m.index) re.lastIndex = m.index + 1;
    }
    return out;
  }

  function countTokenHits(haystack, tokens, { allowInfix = false } = {}) {
    if (!haystack || !tokens.length) return 0;
    let total = 0;
    for (const tok of tokens) {
      const positions = findTokenPositions(haystack, tok, { allowInfix, max: 99 - total });
      total += positions.length;
      if (total >= 99) return total;
    }
    return total;
  }

  function evaluateOutlineSearchMatch(foldedTitle, entry, qRaw, qTokens, { allowInfix = false } = {}) {
    if (!qTokens.length) {
      return { matched: true, exactPhrase: false, phraseHits: 0, bodyHits: 0, titleHits: 0, score: 0, pos: -1, matchLen: 0 };
    }
    const titleHay = foldedTitle || '';
    const bodyHay = entry?.folded || entry?.lower || '';
    const rawLower = entry?.lower || '';

    // Every query token must appear in title or body (at word-start boundary unless infix fallback is active)
    for (const tok of qTokens) {
      const inTitle = findTokenPositions(titleHay, tok, { allowInfix, max: 1 }).length > 0;
      const inBody = !inTitle && findTokenPositions(bodyHay, tok, { allowInfix, max: 1 }).length > 0;
      if (!inTitle && !inBody) {
        return { matched: false, exactPhrase: false, phraseHits: 0, bodyHits: 0, titleHits: 0, score: 0, pos: -1, matchLen: 0 };
      }
    }

    const titlePhraseMatches = qTokens.length >= 2 ? findPhraseMatchPositions(titleHay, qTokens, { allowInfix }) : [];
    const bodyPhraseMatches = qTokens.length >= 2 ? findPhraseMatchPositions(bodyHay, qTokens, { allowInfix }) : [];
    const rawPhraseMatches = qTokens.length >= 2 && rawLower
      ? findPhraseMatchPositions(rawLower, String(qRaw || '').trim().toLowerCase().split(/\s+/).filter(Boolean), { allowInfix })
      : [];
    const phraseHits = titlePhraseMatches.length + bodyPhraseMatches.length;
    const exactPhrase = phraseHits > 0;

    const titleHits = countTokenHits(titleHay, qTokens, { allowInfix });
    const bodyHits = countTokenHits(bodyHay, qTokens, { allowInfix });

    // Pick best preview snippet location in original text: exact phrase first, then word-start token
    let pos = -1;
    let matchLen = qRaw.length;
    if (entry && entry.text) {
      if (rawPhraseMatches.length) {
        pos = rawPhraseMatches[0].pos;
        matchLen = rawPhraseMatches[0].len;
      } else if (bodyPhraseMatches.length) {
        pos = Math.min(bodyPhraseMatches[0].pos, Math.max(0, entry.text.length - bodyPhraseMatches[0].len));
        matchLen = bodyPhraseMatches[0].len;
      } else {
        const rawToks = String(qRaw || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
        for (const rt of rawToks) {
          const rpos = findTokenPositions(rawLower, rt, { allowInfix, max: 1 });
          if (rpos.length) { pos = rpos[0]; matchLen = rt.length; break; }
        }
        if (pos < 0) {
          for (const tok of qTokens) {
            const fpos = findTokenPositions(bodyHay, tok, { allowInfix, max: 1 });
            if (fpos.length) {
              pos = Math.min(fpos[0], Math.max(0, entry.text.length - tok.length));
              matchLen = tok.length;
              break;
            }
          }
        }
      }
    }

    const score = (titlePhraseMatches.length * 60)
      + (bodyPhraseMatches.length * 24)
      + (titleHits * 10)
      + (bodyHits * 2);

    return { matched: true, exactPhrase, phraseHits, bodyHits, titleHits, score, pos, matchLen };
  }

  function collectOutlineSearchMatches(toc = [], {
    filter = '',
    bodyIndex = null,
    primaryHeading = '',
    relatedHeadings = new Set(),
    sortMode = getRefSearchSort(),
  } = {}) {
    const q = String(filter || '').trim().toLowerCase();
    const qTokens = tokenizeSearchQuery(q);
    if (!qTokens.length) return [];
    const items = (toc || []).filter((h) => h && h.level >= 2 && h.level <= 4);
    const primaryNorm = normalizeHeadingForMatch(primaryHeading);

    const runPass = (allowInfix) => {
      const rows = [];
      let curChapter = '';
      for (const h of items) {
        const label = cleanOutlineTitle(h.title);
        if (h.level === 2) curChapter = label;
        const foldedTitle = `${foldSearchText(label)} ${foldSearchText(h.title)}`;
        const entry = bodyIndex?.get(h.line) || null;
        const ev = evaluateOutlineSearchMatch(foldedTitle, entry, q, qTokens, { allowInfix });
        if (ev.matched) {
          const isPrimary = Boolean(primaryNorm && normalizeHeadingForMatch(h.title) === primaryNorm);
          const isRelated = !isPrimary && relatedHeadings.has(h.title);
          rows.push({
            ...h,
            label,
            chapterLabel: h.level > 2 ? curChapter : '',
            ...ev,
            isPrimary,
            isRelated,
            hitCount: ev.bodyHits + ev.titleHits,
          });
        }
      }
      return rows;
    };

    let rows = runPass(false);
    if (!rows.length) rows = runPass(true);
    if (sortMode === 'hits') {
      rows.sort((a, b) => (
        (Number(b.exactPhrase) - Number(a.exactPhrase))
        || (b.score - a.score)
        || (b.hitCount - a.hitCount)
        || (Number(b.isPrimary) - Number(a.isPrimary))
        || (Number(b.isRelated) - Number(a.isRelated))
        || (a.line - b.line)
      ));
    }
    return rows;
  }

  function highlightReference(root, filter, heading = '') {
    if (!root) return;
    root.querySelectorAll('mark[data-ref-hit]').forEach((mark) => mark.replaceWith(mark.textContent || ''));
    const rawTerm = String(filter || '').trim();
    const tokens = tokenizeSearchQuery(rawTerm);
    if (!tokens.length) return;
    root.normalize();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const allNodes = [];
    let started = !heading;
    let level = 0;
    let startHeading = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!el) continue;
      const h = el.closest('h1,h2,h3,h4');
      if (heading && h) {
        if (!started && normalizeHeadingForMatch(h.dataset.headingTitle || h.textContent) === normalizeHeadingForMatch(heading)) {
          started = true;
          startHeading = h;
          level = Number(h.tagName[1]);
        } else if (started && h !== startHeading && Number(h.tagName[1]) <= level) break;
      }
      if (!started || el.closest('script,style,svg,button,textarea,.katex,.ref-bridge-bar,.ref-stream-head,[hidden]')) continue;
      allNodes.push(node);
    }

    const rawTokens = rawTerm.toLowerCase().split(/\s+/).filter(Boolean);
    const highlightTerms = [...new Set([...rawTokens, ...tokens])].sort((a, b) => b.length - a.length);

    const collectRanges = (lower, allowInfix) => {
      const ranges = [];
      if (rawTokens.length >= 2) {
        for (const pm of findPhraseMatchPositions(lower, rawTokens, { allowInfix })) {
          ranges.push([pm.pos, pm.pos + pm.len]);
        }
      }
      for (const term of highlightTerms) {
        if (!term) continue;
        for (const at of findTokenPositions(lower, term, { allowInfix, max: 120 })) {
          ranges.push([at, at + term.length]);
        }
      }
      return ranges;
    };

    const applyPass = (allowInfix) => {
      let highlightedAny = false;
      for (const node of allNodes) {
        const orig = node.data;
        const lower = orig.toLowerCase();
        const ranges = collectRanges(lower, allowInfix);
        if (!ranges.length) continue;
        highlightedAny = true;
        ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
        const merged = [];
        for (const r of ranges) {
          const prev = merged[merged.length - 1];
          if (!prev || r[0] > prev[1]) merged.push([r[0], r[1]]);
          else if (r[1] > prev[1]) prev[1] = r[1];
        }
        const frag = document.createDocumentFragment();
        let cursor = 0;
        for (const [s, e] of merged) {
          if (s > cursor) frag.append(orig.slice(cursor, s));
          const mark = document.createElement('mark');
          mark.dataset.refHit = '1';
          mark.textContent = orig.slice(s, e);
          frag.append(mark);
          cursor = e;
        }
        if (cursor < orig.length) frag.append(orig.slice(cursor));
        node.replaceWith(frag);
      }
      return highlightedAny;
    };

    if (!applyPass(false)) applyPass(true);

    const first = root.querySelector('mark[data-ref-hit]');
    if (first) {
      root._cancelJumpPin?.();
      for (let el = first.parentElement; el && el !== root; el = el.parentElement) {
        if (el.tagName === 'DETAILS') el.open = true;
      }
      // Scroll ONLY the reference pane container (avoid jerking the outer runner window!).
      const scroller = root.closest?.('.runner-pane-ref-scroll, .ref-drawer-body, .ref-pane-body')
        || (root.scrollHeight > root.clientHeight + 8 ? root : null);
      if (scroller && typeof scroller.getBoundingClientRect === 'function') {
        const sRect = scroller.getBoundingClientRect();
        const mRect = first.getBoundingClientRect();
        const targetTop = scroller.scrollTop + (mRect.top - sRect.top) - Math.max(48, scroller.clientHeight * 0.34);
        scroller.scrollTop = Math.max(0, targetTop);
      } else if (typeof first.scrollIntoView === 'function') {
        first.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    }
  }

  function buildOutlineTreeHtml(toc = [], {
    activeHeading = '',
    primaryHeading = '',
    relatedHeadings = new Set(),
    relatedChapterLines = new Set(),
    backgroundHeadings = new Set(),
    primaryChapterLine = null,
    filter = '',
    bodyIndex = null,
    collapsedByDefault = false,
    sortMode = getRefSearchSort(),
  } = {}) {
    const items = (toc || []).filter((h) => h.level >= 2 && h.level <= 4);
    if (!items.length) return '<p class="muted" style="font-size:12px;padding:6px">No headings in this note.</p>';

    const q = String(filter || '').trim().toLowerCase();
    const qTokens = tokenizeSearchQuery(q);
    const activeNorm = normalizeHeadingForMatch(activeHeading);
    const primaryNorm = normalizeHeadingForMatch(primaryHeading);

    // Build H2 -> H3 -> H4 nested tree with pre-folded search strings
    const chapters = [];
    const allNodes = [];
    let curH2 = null;
    let curH3 = null;
    for (const h of items) {
      const label = cleanOutlineTitle(h.title);
      const node = {
        ...h,
        label,
        chapterLabel: h.level > 2 && curH2 ? curH2.label : '',
        foldedTitle: qTokens.length ? `${foldSearchText(label)} ${foldSearchText(h.title)}` : '',
        children: [],
      };
      allNodes.push(node);
      if (h.level === 2) {
        curH2 = node;
        curH3 = null;
        chapters.push(node);
      } else if (h.level === 3) {
        if (!curH2) {
          curH2 = { level: 2, title: 'Overview', label: 'Overview', chapterLabel: '', foldedTitle: 'overview', line: 0, children: [] };
          chapters.push(curH2);
          allNodes.push(curH2);
        }
        node.chapterLabel = curH2.label;
        curH3 = node;
        curH2.children.push(node);
      } else {
        if (curH3) {
          node.chapterLabel = curH2?.label || '';
          curH3.children.push(node);
        } else if (curH2) {
          node.chapterLabel = curH2.label;
          curH2.children.push(node);
        } else {
          curH2 = { level: 2, title: 'Overview', label: 'Overview', chapterLabel: '', foldedTitle: 'overview', line: 0, children: [node] };
          chapters.push(curH2);
          allNodes.push(curH2);
        }
      }
    }

    // Two-pass match evaluation: strict word-start boundaries first; infix fallback ONLY if 0 word-start hits
    const matchEval = new Map();
    if (qTokens.length) {
      let directHits = 0;
      for (const node of allNodes) {
        const entry = bodyIndex?.get(node.line) || null;
        const ev = evaluateOutlineSearchMatch(node.foldedTitle, entry, q, qTokens, { allowInfix: false });
        matchEval.set(node, ev);
        if (ev.matched) directHits++;
      }
      if (directHits === 0) {
        for (const node of allNodes) {
          const entry = bodyIndex?.get(node.line) || null;
          matchEval.set(node, evaluateOutlineSearchMatch(node.foldedTitle, entry, q, qTokens, { allowInfix: true }));
        }
      }
    }

    const filterMemo = new Map();
    const matchesOwn = (node) => (!qTokens.length ? true : Boolean(matchEval.get(node)?.matched));
    const matchesFilter = (node) => {
      if (!qTokens.length) return true;
      if (filterMemo.has(node)) return filterMemo.get(node);
      const res = matchesOwn(node) || (node.children || []).some(matchesFilter);
      filterMemo.set(node, res);
      return res;
    };

    const nodeHasHighlight = (node) => {
      const t = node.title;
      const tLow = normalizeHeadingForMatch(t);
      if (tLow === activeNorm || tLow === primaryNorm || relatedHeadings.has(t)) return true;
      return (node.children || []).some(nodeHasHighlight);
    };

    const buildLinkButtonHtml = (node, depth, { showChapterKicker = false } = {}) => {
      const tLow = normalizeHeadingForMatch(node.title);
      const isActive = Boolean(activeNorm && tLow === activeNorm);
      const isPrimary = Boolean(primaryNorm && tLow === primaryNorm);
      const isRelated = !isPrimary && relatedHeadings.has(node.title);
      const isBackground = !isPrimary && !isRelated && backgroundHeadings.has(node.title);
      const isChapterRel = depth === 0 && !isPrimary && !isRelated && relatedChapterLines.has(node.line);

      const badge = isPrimary
        ? '<span class="obs-outline-tag is-primary">Needed</span>'
        : isRelated
        ? '<span class="obs-outline-tag is-related">Needed</span>'
        : isBackground
        ? '<span class="obs-outline-tag is-bg" title="Assumed background — expandable if needed">Assumed</span>'
        : isChapterRel
        ? '<span class="obs-outline-dot" title="Contains a needed subchapter"></span>'
        : '';

      const ev = qTokens.length ? matchEval.get(node) : null;
      const isDirectMatch = Boolean(!qTokens.length || ev?.matched);
      const entry = qTokens.length ? bodyIndex?.get(node.line) : null;
      const hitTotal = ev && ev.matched ? (ev.bodyHits + ev.titleHits) : 0;
      const exactBadge = ev?.exactPhrase && qTokens.length >= 2
        ? '<span class="obs-outline-exact-tag" title="Exact phrase match">Exact</span>'
        : '';
      const hitBadge = hitTotal > 0
        ? `<span class="obs-outline-hit-count" title="${hitTotal} match${hitTotal === 1 ? '' : 'es'} in this section">${hitTotal}×</span>`
        : '';
      const pos = ev && ev.matched ? ev.pos : -1;
      const matchLen = ev && ev.matched ? ev.matchLen : q.length;
      const preview = entry && pos >= 0
        ? `<small class="ref-match">${pos > 28 ? '…' : ''}${esc(entry.text.slice(Math.max(0, pos - 28), pos))}<mark>${esc(entry.text.slice(pos, pos + matchLen))}</mark>${esc(entry.text.slice(pos + matchLen, pos + matchLen + 46))}…</small>`
        : '';
      const kicker = showChapterKicker && node.chapterLabel
        ? `<span class="obs-outline-ch-kicker">${esc(node.chapterLabel)}</span>`
        : '';

      const btnCls = [
        'obs-outline-link',
        `depth-${depth}`,
        isActive ? 'is-active' : '',
        isPrimary ? 'is-primary' : '',
        isRelated ? 'is-related' : '',
        isBackground ? 'is-bg' : '',
        ev?.exactPhrase ? 'is-exact-phrase' : '',
      ].filter(Boolean).join(' ');

      const searchAttrs = qTokens.length
        ? ` data-search-match="${isDirectMatch ? '1' : '0'}" data-hit-count="${hitTotal}" data-exact-phrase="${ev?.exactPhrase ? '1' : '0'}" data-search-score="${ev?.score || 0}"`
        : '';

      return `<button type="button" class="${btnCls}" data-outline-heading="${esc(node.title)}" data-outline-line="${node.line}"${searchAttrs} title="${esc(node.label)}"><span class="obs-outline-text">${kicker}${esc(node.label)}${preview}</span>${exactBadge}${hitBadge}${badge}</button>`;
    };

    // Flat "Most hits" relevance-sorted view when searching in 'hits' mode
    if (qTokens.length && sortMode === 'hits') {
      const matchedNodes = allNodes
        .filter((n) => matchEval.get(n)?.matched)
        .sort((a, b) => {
          const ea = matchEval.get(a);
          const eb = matchEval.get(b);
          const aPri = Boolean(primaryNorm && normalizeHeadingForMatch(a.title) === primaryNorm);
          const bPri = Boolean(primaryNorm && normalizeHeadingForMatch(b.title) === primaryNorm);
          const aRel = !aPri && relatedHeadings.has(a.title);
          const bRel = !bPri && relatedHeadings.has(b.title);
          return (
            (Number(Boolean(eb?.exactPhrase)) - Number(Boolean(ea?.exactPhrase)))
            || ((eb?.score || 0) - (ea?.score || 0))
            || (((eb?.bodyHits || 0) + (eb?.titleHits || 0)) - ((ea?.bodyHits || 0) + (ea?.titleHits || 0)))
            || (Number(bPri) - Number(aPri))
            || (Number(bRel) - Number(aRel))
            || (a.line - b.line)
          );
        });
      if (!matchedNodes.length) {
        return '<p class="muted" style="font-size:12px;padding:6px">No matching sections.</p>';
      }
      return matchedNodes
        .map((node) => `<div class="obs-outline-leaf depth-1 is-flat-hit">${buildLinkButtonHtml(node, 1, { showChapterKicker: true })}</div>`)
        .join('');
    }

    const renderNode = (node, depth) => {
      if (!matchesFilter(node)) return '';
      const visibleChildren = (node.children || []).filter(matchesFilter);
      const hasChildren = visibleChildren.length > 0;
      const linkBtn = buildLinkButtonHtml(node, depth);

      if (!hasChildren) {
        return `<div class="obs-outline-leaf depth-${depth}">${linkBtn}</div>`;
      }

      const shouldOpen = Boolean(q || nodeHasHighlight(node) || (depth === 0 && primaryChapterLine === node.line) || !collapsedByDefault);
      return `<details class="obs-outline-branch depth-${depth}"${shouldOpen ? ' open' : ''}>
        <summary class="obs-outline-row">
          <span class="obs-outline-chev" aria-hidden="true"></span>
          ${linkBtn}
        </summary>
        <div class="obs-outline-children">
          ${visibleChildren.map((child) => renderNode(child, depth + 1)).join('')}
        </div>
      </details>`;
    };

    const rendered = chapters.map((ch) => renderNode(ch, 0)).filter(Boolean).join('');
    return rendered || '<p class="muted" style="font-size:12px;padding:6px">No matching sections.</p>';
  }

  function pickDefaultSearchAnchorIndex(links = [], { preferActive = false } = {}) {
    if (!links.length) return -1;
    // 1. Re-opening Search (Cmd+F) while inside a matching section: stay right on top of the section you were just inside!
    if (preferActive) {
      const activeIdx = links.findIndex((b) => b.classList.contains('is-active'));
      if (activeIdx >= 0) return activeIdx;
    }
    // 2. Otherwise start on the default best-highlighted match: exact phrase > Needed/Primary > highest score/hit count!
    let bestIdx = 0;
    let bestTuple = null;
    for (let i = 0; i < links.length; i++) {
      const b = links[i];
      const exact = b.dataset?.exactPhrase === '1' ? 1 : 0;
      const score = Number(b.dataset?.searchScore || 0);
      const hits = Number(b.dataset?.hitCount || 0);
      const needed = (b.classList.contains('is-primary') || b.classList.contains('is-related')) ? 1 : 0;
      const active = b.classList.contains('is-active') ? 1 : 0;
      const tuple = [exact, score + (needed ? 6 : 0), hits, needed, active];
      if (!bestTuple) {
        bestTuple = tuple;
        bestIdx = i;
        continue;
      }
      for (let k = 0; k < tuple.length; k++) {
        if (tuple[k] !== bestTuple[k]) {
          if (tuple[k] > bestTuple[k]) {
            bestTuple = tuple;
            bestIdx = i;
          }
          break;
        }
      }
    }
    return bestIdx;
  }

  function bindOutlineSearchKeyboard(inputEl, treeEl, { onEscape = null, onAllHits = null } = {}) {
    if (!inputEl || !treeEl) return { sync: () => {}, destroy: () => {} };
    if (typeof inputEl._outlineKbdCleanup === 'function') {
      inputEl._outlineKbdCleanup();
    }

    const getVisibleLinks = () => {
      const links = [...treeEl.querySelectorAll('button.obs-outline-link')].filter((btn) => {
        if (btn.hidden || btn.disabled) return false;
        let det = btn.closest('details.obs-outline-branch');
        while (det && treeEl.contains(det)) {
          if (!det.open) {
            const sum = det.firstElementChild;
            if (!sum || sum.tagName !== 'SUMMARY' || !sum.contains(btn)) return false;
          }
          det = det.parentElement?.closest('details.obs-outline-branch');
        }
        return true;
      });
      // When searching, step cleanly through directly matching sections instead of non-matching parent chapter wrappers
      if (String(inputEl.value || '').trim()) {
        const directMatches = links.filter((b) => b.dataset?.searchMatch === '1');
        if (directMatches.length) return directMatches;
      }
      return links;
    };

    const setActiveIdx = (idx, { scroll = true } = {}) => {
      const links = getVisibleLinks();
      treeEl.querySelectorAll('button.obs-outline-link.is-kbd-active').forEach((b) => {
        b.classList.remove('is-kbd-active');
        b.removeAttribute('aria-selected');
      });
      if (!links.length || idx === null || idx === undefined) return null;
      const wrapped = ((idx % links.length) + links.length) % links.length;
      const target = links[wrapped];
      target.classList.add('is-kbd-active');
      target.setAttribute('aria-selected', 'true');
      if (scroll && typeof target.scrollIntoView === 'function') {
        try {
          target.scrollIntoView({ block: 'nearest' });
        } catch {
          target.scrollIntoView();
        }
      }
      return target;
    };

    const sync = ({ preferActive = false } = {}) => {
      const q = String(inputEl.value || '').trim();
      const links = getVisibleLinks();
      if (q && links.length) {
        const anchorIdx = pickDefaultSearchAnchorIndex(links, { preferActive });
        setActiveIdx(anchorIdx, { scroll: preferActive });
      } else if (!q && preferActive && links.length) {
        const activeIdx = links.findIndex((b) => b.classList.contains('is-active'));
        setActiveIdx(activeIdx >= 0 ? activeIdx : null, { scroll: activeIdx >= 0 });
      } else {
        setActiveIdx(null, { scroll: false });
      }
    };

    const onKeyDown = (ev) => {
      const key = ev.key;
      const isDown = key === 'ArrowDown' || (ev.ctrlKey && !ev.metaKey && !ev.altKey && (key === 'n' || key === 'N'));
      const isUp = key === 'ArrowUp' || (ev.ctrlKey && !ev.metaKey && !ev.altKey && (key === 'p' || key === 'P'));

      if (isDown || isUp) {
        const links = getVisibleLinks();
        if (!links.length) return;
        ev.preventDefault();
        ev.stopPropagation();
        let curIdx = links.findIndex((b) => b.classList.contains('is-kbd-active'));
        if (curIdx < 0) {
          curIdx = pickDefaultSearchAnchorIndex(links, { preferActive: true });
        }
        const nextIdx = isDown
          ? (curIdx < 0 ? 0 : curIdx + 1)
          : (curIdx < 0 ? links.length - 1 : curIdx - 1);
        setActiveIdx(nextIdx, { scroll: true });
        return;
      }

      if (key === 'Enter') {
        if (ev.shiftKey && typeof onAllHits === 'function' && String(inputEl.value || '').trim()) {
          ev.preventDefault();
          ev.stopPropagation();
          onAllHits();
          return;
        }
        const links = getVisibleLinks();
        if (!links.length) return;
        let active = links.find((b) => b.classList.contains('is-kbd-active'));
        if (!active && String(inputEl.value || '').trim()) {
          const anchorIdx = pickDefaultSearchAnchorIndex(links, { preferActive: true });
          active = anchorIdx >= 0 ? links[anchorIdx] : links[0];
        }
        if (!active) return;
        ev.preventDefault();
        ev.stopPropagation();
        active.click();
        return;
      }

      if (key === 'Escape' && typeof onEscape === 'function') {
        ev.preventDefault();
        ev.stopPropagation();
        onEscape();
      }
    };

    inputEl.addEventListener('keydown', onKeyDown);
    const destroy = () => {
      inputEl.removeEventListener('keydown', onKeyDown);
      if (inputEl._outlineKbdCleanup === destroy) delete inputEl._outlineKbdCleanup;
    };
    inputEl._outlineKbdCleanup = destroy;
    sync({ preferActive: true });
    return { sync, destroy };
  }

  function buildTocChapterTree(toc = []) {
    const items = (toc || []).filter((h) => h && h.level >= 2 && h.level <= 4);
    const chapters = [];
    let curH2 = null;
    for (const h of items) {
      const label = cleanOutlineTitle(h.title);
      if (h.level === 2) {
        curH2 = {
          title: h.title,
          label,
          shortLabel: shortSectionChipLabel(h.title),
          line: h.line,
          subtopics: [],
        };
        chapters.push(curH2);
      } else if (h.level === 3) {
        if (!curH2) {
          curH2 = { title: 'Overview', label: 'Overview', shortLabel: 'Overview', line: 0, subtopics: [] };
          chapters.push(curH2);
        }
        curH2.subtopics.push({
          title: h.title,
          label,
          shortLabel: shortSectionChipLabel(h.title),
          line: h.line,
        });
      }
    }
    const total = chapters.length;
    chapters.forEach((ch, idx) => {
      ch.chapterIdx = idx;
      ch.totalChapters = total;
    });
    return chapters;
  }

  function lookupSectionHierarchy(toc = [], heading = '', chapterHeadingHint = '') {
    const chapters = buildTocChapterTree(toc);
    if (!chapters.length) return null;
    const hNorm = normalizeHeadingForMatch(heading);
    const chHintNorm = normalizeHeadingForMatch(chapterHeadingHint);

    for (const ch of chapters) {
      const subIdx = ch.subtopics.findIndex((sub) => {
        const sNorm = normalizeHeadingForMatch(sub.title);
        const sClean = normalizeHeadingForMatch(sub.label);
        return (hNorm && (sNorm === hNorm || sClean === hNorm));
      });
      if (subIdx >= 0) {
        return {
          chapter: ch,
          subtopics: ch.subtopics,
          subIdx,
          prevSibling: subIdx > 0 ? ch.subtopics[subIdx - 1] : null,
          nextSibling: subIdx + 1 < ch.subtopics.length ? ch.subtopics[subIdx + 1] : null,
          isChapterRoot: false,
        };
      }
    }

    for (const ch of chapters) {
      const cNorm = normalizeHeadingForMatch(ch.title);
      const cClean = normalizeHeadingForMatch(ch.label);
      if (
        (hNorm && (cNorm === hNorm || cClean === hNorm))
        || (chHintNorm && (cNorm === chHintNorm || cClean === chHintNorm))
      ) {
        return {
          chapter: ch,
          subtopics: ch.subtopics,
          subIdx: -1,
          prevSibling: ch.chapterIdx > 0 ? chapters[ch.chapterIdx - 1] : null,
          nextSibling: ch.chapterIdx + 1 < chapters.length ? chapters[ch.chapterIdx + 1] : null,
          isChapterRoot: true,
        };
      }
    }
    return null;
  }

  function renderConceptMapHtml(toc = [], {
    primaryHeading = '',
    relatedHeadings = new Set(),
    backgroundHeadings = new Set(),
    activeHeading = '',
    isDrawer = false,
  } = {}) {
    const chapters = buildTocChapterTree(toc);
    if (!chapters.length) {
      return '<p class="muted" style="font-size:12px;padding:10px">No chapter map available for this note.</p>';
    }
    const attrJump = isDrawer ? 'data-drawer-expand-heading' : 'data-inline-expand-heading';
    const primaryNorm = normalizeHeadingForMatch(primaryHeading);
    const activeNorm = normalizeHeadingForMatch(activeHeading);
    const relNorms = new Set([...(relatedHeadings || [])].map((h) => normalizeHeadingForMatch(h)));
    const bgNorms = new Set([...(backgroundHeadings || [])].map((h) => normalizeHeadingForMatch(h)));

    const matchedChapters = [];
    const cardsHtml = chapters.map((ch) => {
      const chNorm = normalizeHeadingForMatch(ch.title);
      const chIsPrimary = Boolean(primaryNorm && chNorm === primaryNorm);
      const chIsRelated = !chIsPrimary && relNorms.has(chNorm);
      let hasPrimarySub = chIsPrimary;
      let hasNeededSub = chIsPrimary || chIsRelated;
      let hasBgSub = bgNorms.has(chNorm);

      const subChips = ch.subtopics.map((sub) => {
        const sNorm = normalizeHeadingForMatch(sub.title);
        const isPrimary = Boolean(primaryNorm && sNorm === primaryNorm);
        const isNeeded = !isPrimary && relNorms.has(sNorm);
        const isBg = !isPrimary && !isNeeded && bgNorms.has(sNorm);
        const isActive = Boolean(activeNorm && sNorm === activeNorm);
        if (isPrimary) hasPrimarySub = true;
        if (isPrimary || isNeeded) hasNeededSub = true;
        if (isBg) hasBgSub = true;
        const cls = [
          'ref-map-chip',
          isPrimary ? 'is-primary' : isNeeded ? 'is-needed' : isBg ? 'is-bg' : '',
          isActive ? 'is-active' : '',
        ].filter(Boolean).join(' ');
        return `<button type="button" class="${cls}" ${attrJump}="${esc(sub.title)}" title="${esc(sub.label)}">${isPrimary ? '<span class="ref-map-dot" aria-hidden="true"></span>' : ''}${esc(sub.label)}</button>`;
      }).join('');

      if (hasNeededSub) matchedChapters.push({ ch, isPrimary: hasPrimarySub });

      const statusBadge = hasPrimarySub
        ? '<span class="ref-map-badge is-primary">Primary</span>'
        : hasNeededSub
        ? '<span class="ref-map-badge is-needed">Connected</span>'
        : hasBgSub
        ? '<span class="ref-map-badge is-bg">Assumed</span>'
        : '';

      const cardCls = [
        'ref-map-card',
        hasPrimarySub ? 'is-primary' : hasNeededSub ? 'is-needed' : '',
      ].filter(Boolean).join(' ');

      return `<div class="${cardCls}">
        <div class="ref-map-card-head">
          <button type="button" class="ref-map-ch-btn" ${attrJump}="${esc(ch.title)}" title="Open full chapter: ${esc(ch.label)}">
            <span class="ref-map-ch-idx">${ch.chapterIdx + 1}</span>
            <span class="ref-map-ch-title">${esc(ch.label)}</span>
          </button>
          ${statusBadge}
        </div>
        ${subChips ? `<div class="ref-map-sub-grid">${subChips}</div>` : ''}
      </div>`;
    }).join('');

    const bridgeSummary = matchedChapters.length >= 2
      ? `<div class="ref-map-bridge-summary">
           <span class="ref-map-bridge-eyebrow">Active question connects ${matchedChapters.length} chapters</span>
           <div class="ref-map-bridge-chain">${matchedChapters.map(({ ch, isPrimary }) => `<button type="button" class="ref-bridge-chip${isPrimary ? ' is-primary' : ''}" ${attrJump}="${esc(ch.title)}">${esc(ch.shortLabel)}</button>`).join('<span class="ref-bridge-arrow" aria-hidden="true">↔</span>')}</div>
         </div>`
      : matchedChapters.length === 1
      ? `<div class="ref-map-bridge-summary">
           <span class="ref-map-bridge-eyebrow">Current focus · Chapter ${matchedChapters[0].ch.chapterIdx + 1} of ${chapters.length}</span>
           <div class="ref-map-bridge-chain"><button type="button" class="ref-bridge-chip is-primary" ${attrJump}="${esc(matchedChapters[0].ch.title)}">${esc(matchedChapters[0].ch.label)}</button></div>
         </div>`
      : `<div class="ref-map-bridge-summary"><span class="ref-map-bridge-eyebrow">Course Mental Map · ${chapters.length} Chapters</span></div>`;

    return `<div class="ref-map-wrap">${bridgeSummary}<div class="ref-map-list">${cardsHtml}</div></div>`;
  }

  let toastTimer = null;
  function toast(msg, ms = 2800) {
    const el = document.getElementById('toast');
    if (!el) return;
    const raw = String(msg ?? '');
    el.textContent = (window.StudyI18n?.t && isNbLang()) ? window.StudyI18n.t(raw) : raw;
    el.hidden = false;
    if (typeof el.showPopover === 'function') {
      try {
        if (el.matches(':popover-open')) el.hidePopover();
        el.showPopover();
      } catch { /* fallback to fixed positioning if popover unsupported */ }
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (typeof el.hidePopover === 'function') {
        try {
          if (el.matches(':popover-open')) el.hidePopover();
        } catch { /* ignore */ }
      }
      el.hidden = true;
    }, ms);
  }

  // Theme & PDF Dark Mode (defaults to System Light/Dark)
  const THEME_KEY = 'study-os-theme-v2';
  const LEGACY_THEME_KEY = 'study-os-theme-v1';
  let systemThemeListenerBound = false;

  function getSystemTheme() {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function normalizeThemeMode(raw) {
    return raw === 'light' || raw === 'dark' ? raw : 'system';
  }

  function getThemePrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(THEME_KEY));
      if (saved && typeof saved === 'object') return saved;
    } catch {}
    // Preserve prior PDF inversion preference while defaulting appearance to System.
    try {
      const legacy = JSON.parse(localStorage.getItem(LEGACY_THEME_KEY));
      if (legacy && typeof legacy === 'object' && legacy.pdfDark !== undefined) {
        return { theme: 'system', pdfDark: !!legacy.pdfDark };
      }
    } catch {}
    return { theme: 'system' };
  }

  function saveThemePrefs(prefs) {
    try {
      localStorage.setItem(THEME_KEY, JSON.stringify(prefs));
    } catch {}
  }

  function applyTheme(prefs = getThemePrefs()) {
    const mode = normalizeThemeMode(prefs.theme);
    const effective = mode === 'system' ? getSystemTheme() : mode;
    const pdfDark = prefs.pdfDark !== undefined ? !!prefs.pdfDark : true;
    document.documentElement.dataset.theme = effective;
    document.documentElement.dataset.themeMode = mode;
    document.documentElement.dataset.pdfDark = pdfDark ? '1' : '0';

    const metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme) metaTheme.setAttribute('content', effective === 'dark' ? '#090d0c' : '#f3f5f7');

    document.querySelectorAll('#settings-theme-seg [data-theme-val]').forEach((btn) => {
      const active = btn.dataset.themeVal === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    const themeSub = document.getElementById('settings-theme-sub');
    if (themeSub) {
      themeSub.setAttribute('data-no-i18n', '');
      if (mode === 'system') {
        themeSub.textContent = effective === 'dark'
          ? tr('Following system (Dark)', 'Følger systemet (Mørk)')
          : tr('Following system (Light)', 'Følger systemet (Lys)');
      } else {
        themeSub.textContent = mode === 'dark'
          ? tr('Always dark appearance', 'Alltid mørkt utseende')
          : tr('Always light appearance', 'Alltid lyst utseende');
      }
    }

    const pdfToggle = document.getElementById('settings-pdf-dark-toggle');
    if (pdfToggle) pdfToggle.checked = pdfDark;
    const pdfRow = document.getElementById('settings-pdf-dark-row');
    if (pdfRow) pdfRow.classList.toggle('ios-row-muted', effective !== 'dark');
    const pdfSub = document.getElementById('settings-pdf-dark-sub');
    if (pdfSub) {
      pdfSub.setAttribute('data-no-i18n', '');
      pdfSub.textContent = effective === 'dark'
        ? tr('Turns white exam excerpts dark', 'Gjør hvite eksamensutdrag mørke')
        : tr('Applies automatically when Dark appearance is active', 'Aktiveres automatisk i mørk modus');
    }

    const hideStudyHelp = prefs.hideStudyHelp === true;
    document.documentElement.toggleAttribute('data-hide-study-help', hideStudyHelp);
    const helpToggle = document.getElementById('settings-hide-study-help');
    if (helpToggle) helpToggle.checked = hideStudyHelp;
    document.querySelectorAll('#settings-body [data-study-help]').forEach((el) => { el.hidden = hideStudyHelp; });
  }

  function setTheme(theme) {
    const p = getThemePrefs();
    p.theme = normalizeThemeMode(theme);
    if (p.pdfDark === undefined) p.pdfDark = true;
    saveThemePrefs(p);
    applyTheme(p);
  }

  function setPdfDark(enabled) {
    const p = getThemePrefs();
    p.theme = normalizeThemeMode(p.theme);
    p.pdfDark = Boolean(enabled);
    saveThemePrefs(p);
    applyTheme(p);
  }

  function getThemeMode() {
    return normalizeThemeMode(getThemePrefs().theme);
  }

  function toggleTheme() {
    const mode = getThemeMode();
    const next = mode === 'system'
      ? (getSystemTheme() === 'dark' ? 'light' : 'dark')
      : mode === 'dark'
        ? 'light'
        : 'system';
    setTheme(next);
    return next;
  }

  function togglePdfDark() {
    setPdfDark(document.documentElement.dataset.pdfDark !== '1');
  }

  // Progressive chapter-chunked renderer (eliminates mobile iOS/Safari lag on 100KB+ KaTeX notes)
  function splitMarkdownIntoChapters(markdown) {
    const lines = String(markdown || '').split('\n');
    const chunks = [];
    let curLines = [];
    let curTitle = '';
    let curStartLine = 0;
    let inFence = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*```/.test(line)) inFence = !inFence;
      if (!inFence && /^##\s+/.test(line) && curLines.some((l) => l.trim().length > 0)) {
        chunks.push({ title: curTitle, startLine: curStartLine, markdown: curLines.join('\n') });
        curLines = [line];
        curTitle = line.replace(/^##\s+/, '').trim();
        curStartLine = i;
      } else {
        if (!inFence && /^##\s+/.test(line) && !curTitle) {
          curTitle = line.replace(/^##\s+/, '').trim();
          curStartLine = i;
        }
        curLines.push(line);
      }
    }
    if (curLines.length) {
      chunks.push({ title: curTitle, startLine: curStartLine, markdown: curLines.join('\n') });
    }
    return chunks;
  }

  function renderNoteProgressive(containerEl, markdown, {
    scrollRoot = null,
    initialHeading = '',
    restoreScrollTop = 0,
    onLinkJump = null,
    onActiveHeading = null,
    conceptFile = '',
    conceptToc = null,
  } = {}) {
    if (!containerEl) return { abort() {}, jumpToHeading() {} };
    // Cancel any previous progressive job attached to this container
    if (typeof containerEl._progressiveAbort === 'function') {
      containerEl._progressiveAbort();
    }

    let aborted = false;
    let idleTimer = null;
    let io = null;
    let scrollCleanup = null;
    let jumpPinCleanup = null;
    let spySuppressUntil = 0;

    const cancelJumpPin = () => {
      if (jumpPinCleanup) {
        jumpPinCleanup();
        jumpPinCleanup = null;
      }
    };

    const abort = () => {
      aborted = true;
      clearTimeout(idleTimer);
      cancelJumpPin();
      if (io) { io.disconnect(); io = null; }
      if (scrollCleanup) { scrollCleanup(); scrollCleanup = null; }
    };
    containerEl._progressiveAbort = abort;
    containerEl._cancelJumpPin = cancelJumpPin;

    const chunks = splitMarkdownIntoChapters(markdown);
    if (!chunks.length) {
      containerEl.innerHTML = '';
      return { abort, jumpToHeading() {} };
    }

    // Small sections (< 18 KB or <= 2 chunks): render synchronously immediately
    const isLarge = String(markdown || '').length > 18000 && chunks.length > 2;
    const frag = document.createDocumentFragment();
    const sections = chunks.map((ch, idx) => {
      const sec = document.createElement('section');
      sec.className = 'ref-chapter-block';
      sec.dataset.chapterIdx = String(idx);
      sec.dataset.chapterTitle = ch.title || '';
      sec.dataset.rendered = '0';
      if (isLarge && idx > 0) {
        const cleanTitle = cleanOutlineTitle(ch.title || `Section ${idx + 1}`);
        sec.innerHTML = `<div class="ref-chapter-placeholder"><span>${esc(cleanTitle)}</span></div>`;
      }
      frag.appendChild(sec);
      return sec;
    });

    containerEl.innerHTML = '';
    containerEl.appendChild(frag);

    const hydrateIdx = (idx) => {
      if (aborted || idx < 0 || idx >= chunks.length) return false;
      const sec = sections[idx];
      if (!sec || sec.dataset.rendered === '1') return false;
      sec.dataset.rendered = '1';
      io?.unobserve?.(sec);
      sec.innerHTML = renderMarkdownWithMath(chunks[idx].markdown);
      if (conceptFile || (Array.isArray(conceptToc) && conceptToc.length)) {
        window.StudyRefConcepts?.decorateProseSection?.(sec, chunks[idx].title || '', {
          file: conceptFile,
          toc: conceptToc || [],
          onJump: (h) => {
            if (typeof onLinkJump === 'function') onLinkJump('', h);
            else jumpToHeading(h, true);
          },
        });
      }
      return true;
    };

    const computeStickyOffset = () => {
      if (scrollRoot) return 14;
      let offset = 16;
      const readerBar = containerEl.closest?.('.ref-reader-pane')?.querySelector?.('.ref-reader-bar');
      if (readerBar) {
        const rbSt = getComputedStyle(readerBar);
        if (rbSt.position === 'sticky' || rbSt.position === 'fixed') {
          const topCss = Number.parseFloat(rbSt.top) || 0;
          const rbH = readerBar.getBoundingClientRect().height || readerBar.offsetHeight || 0;
          if (rbH > 0) offset = Math.max(offset, Math.round(topCss + rbH + 12));
        }
      }
      const hdr = document.getElementById('global-header');
      if (hdr && !hdr.hidden) {
        const hSt = getComputedStyle(hdr);
        if (hSt.position === 'sticky' || hSt.position === 'fixed') {
          const hRect = hdr.getBoundingClientRect();
          if (hRect.height > 0 && hRect.top <= 4 && hRect.bottom > 0) {
            offset = Math.max(offset, Math.round(hRect.bottom + 12));
          }
        }
      }
      return Math.max(16, Math.min(220, offset));
    };

    const findChunkIndexForHeading = (headingStr) => {
      const qNorm = normalizeHeadingForMatch(headingStr);
      if (!qNorm) return -1;
      const qClean = normalizeHeadingForMatch(cleanOutlineTitle(qNorm));
      // 1. Exact or cleaned match on chapter H2 titles first
      let idx = chunks.findIndex((c) => {
        const t = normalizeHeadingForMatch(c.title);
        const tc = normalizeHeadingForMatch(cleanOutlineTitle(t));
        return t === qNorm || (qClean && tc === qClean);
      });
      if (idx >= 0) return idx;
      // 2. Match ONLY actual Markdown heading lines (#..####) inside each chunk so
      //    cross-references or Course Index tables in Chapter 0 NEVER hijack deep jumps!
      const headingRe = /^#{1,4}\s+(.+)$/gm;
      idx = chunks.findIndex((c) => {
        headingRe.lastIndex = 0;
        let m;
        while ((m = headingRe.exec(c.markdown)) !== null) {
          const ht = normalizeHeadingForMatch(m[1]);
          const htc = normalizeHeadingForMatch(cleanOutlineTitle(ht));
          if (ht === qNorm || (qClean && htc === qClean)) return true;
        }
        return false;
      });
      if (idx >= 0) return idx;
      // 3. Fuzzy substring match on heading lines only
      idx = chunks.findIndex((c) => {
        const t = normalizeHeadingForMatch(c.title);
        const tc = normalizeHeadingForMatch(cleanOutlineTitle(t));
        if (t.includes(qNorm) || (qClean.length >= 6 && tc.includes(qClean))) return true;
        headingRe.lastIndex = 0;
        let m;
        while ((m = headingRe.exec(c.markdown)) !== null) {
          const ht = normalizeHeadingForMatch(m[1]);
          const htc = normalizeHeadingForMatch(cleanOutlineTitle(ht));
          if (ht.includes(qNorm) || (qClean.length >= 6 && htc.includes(qClean))) return true;
        }
        return false;
      });
      return idx;
    };

    const jumpToHeading = (headingStr, smooth = true, scrollOverride = null) => {
      if (aborted) return false;
      cancelJumpPin();
      const activeRoot = scrollOverride || scrollRoot;
      const qStr = String(headingStr || '').trim();
      if (!qStr) {
        if (activeRoot) activeRoot.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'instant' });
        else window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'instant' });
        return true;
      }
      const cIdx = findChunkIndexForHeading(qStr);
      let hydratedCount = 0;
      if (cIdx >= 0) {
        // Synchronously hydrate EVERY chapter from 0 through cIdx + 1 so zero
        // unrendered placeholders remain ABOVE the target to push it off-screen.
        const maxHydrate = Math.min(chunks.length - 1, cIdx + 1);
        for (let i = 0; i <= maxHydrate; i++) {
          if (hydrateIdx(i)) hydratedCount += 1;
        }
      } else {
        // Hydrate all if heading wasn't matched directly
        for (let i = 0; i < chunks.length; i++) {
          if (hydrateIdx(i)) hydratedCount += 1;
        }
      }
      const qSlug = headingSlug(qStr);
      const qNorm = normalizeHeadingForMatch(qStr);
      const qClean = normalizeHeadingForMatch(cleanOutlineTitle(qNorm));
      const scope = cIdx >= 0 ? sections[cIdx] : containerEl;
      const findInScope = (rootEl) => {
        if (!rootEl) return null;
        let hit = rootEl.querySelector(`#ref-h-${CSS.escape(qSlug)}`);
        if (hit) return hit;
        const hs = [...rootEl.querySelectorAll('h1, h2, h3, h4')];
        return hs.find((h) => {
          const t = normalizeHeadingForMatch(h.dataset.headingTitle || h.textContent || '');
          const tc = normalizeHeadingForMatch(cleanOutlineTitle(t));
          return t === qNorm || (qClean && tc === qClean) || t.includes(qNorm) || (qClean.length >= 6 && tc.includes(qClean));
        }) || null;
      };
      let target = findInScope(scope);
      if (!target && scope !== containerEl) {
        // Hydrate remaining chunks if heading wasn't in the predicted chunk
        for (let i = 0; i < chunks.length; i++) {
          if (hydrateIdx(i)) hydratedCount += 1;
        }
        target = findInScope(containerEl);
      }
      if (!target) target = scope;
      if (!target) return false;

      const topOffset = scrollOverride ? 18 : computeStickyOffset();
      containerEl.style.setProperty('--ref-sticky-offset', `${topOffset}px`);

      const alignToTarget = (behavior = 'instant') => {
        if (aborted || !target.isConnected) return 0;
        const liveOffset = scrollOverride ? 18 : computeStickyOffset();
        if (activeRoot) {
          const rootRect = activeRoot.getBoundingClientRect();
          const tRect = target.getBoundingClientRect();
          const delta = (tRect.top - rootRect.top) - liveOffset;
          const nextTop = Math.max(0, activeRoot.scrollTop + delta);
          if (behavior === 'smooth') activeRoot.scrollTo({ top: nextTop, behavior: 'smooth' });
          else activeRoot.scrollTop = nextTop;
          return delta;
        }
        const tRect = target.getBoundingClientRect();
        const delta = tRect.top - liveOffset;
        const nextY = Math.max(0, (window.scrollY || window.pageYOffset || 0) + delta);
        if (behavior === 'smooth') window.scrollTo({ top: nextY, behavior: 'smooth' });
        else window.scrollTo({ top: nextY, left: window.scrollX || 0, behavior: 'instant' });
        return delta;
      };

      const viewH = activeRoot ? (activeRoot.clientHeight || 800) : (window.innerHeight || 800);
      const initialDelta = activeRoot
        ? ((target.getBoundingClientRect().top - activeRoot.getBoundingClientRect().top) - topOffset)
        : (target.getBoundingClientRect().top - topOffset);
      // Use instant scroll whenever chapters were just hydrated or leap > 1.5 viewports
      // (prevents smooth-scroll from terminating mid-document while diagrams/fonts settle).
      const useSmooth = Boolean(smooth) && hydratedCount === 0 && Math.abs(initialDelta) <= viewH * 1.5;
      spySuppressUntil = performance.now() + (useSmooth ? 750 : 400);
      alignToTarget(useSmooth ? 'smooth' : 'instant');
      if (scrollOverride && target.classList) {
        target.classList.remove('rsk-heading-flash');
        void target.offsetWidth;
        target.classList.add('rsk-heading-flash');
      }

      // Self-cancelling post-jump stability pin: keeps target locked for up to 3.5s if
      // diagrams, images, or KaTeX fonts above the target finish decoding after the jump.
      // Cancels immediately on the very first user scroll/touch/pointer/key input.
      {
        let pinActive = true;
        let pinRaf1 = 0;
        let pinRaf2 = 0;
        let pinStartTimer = 0;
        let pinTimer = 0;
        let ro = null;

        const stopPin = () => {
          if (!pinActive) return;
          pinActive = false;
          cancelAnimationFrame(pinRaf1);
          cancelAnimationFrame(pinRaf2);
          clearTimeout(pinStartTimer);
          clearTimeout(pinTimer);
          if (ro) { ro.disconnect(); ro = null; }
          containerEl.removeEventListener('load', onMediaLoad, true);
          window.removeEventListener('wheel', stopPin, { capture: true });
          window.removeEventListener('touchstart', stopPin, { capture: true });
          window.removeEventListener('pointerdown', stopPin, { capture: true });
          window.removeEventListener('keydown', onKeyCancel, { capture: true });
          if (jumpPinCleanup === stopPin) jumpPinCleanup = null;
        };

        const recheckPin = () => {
          if (!pinActive || aborted || !target.isConnected) {
            stopPin();
            return;
          }
          const liveOffset = scrollOverride ? 18 : computeStickyOffset();
          const currentTop = activeRoot
            ? (target.getBoundingClientRect().top - activeRoot.getBoundingClientRect().top)
            : target.getBoundingClientRect().top;
          const drift = currentTop - liveOffset;
          if (Math.abs(drift) > 4) {
            alignToTarget('instant');
          }
        };

        const onMediaLoad = () => { recheckPin(); };
        const onKeyCancel = (ev) => {
          if (/^(Arrow|Page|Home|End| )/.test(ev.key || '')) stopPin();
        };

        jumpPinCleanup = stopPin;
        window.addEventListener('wheel', stopPin, { passive: true, capture: true });
        window.addEventListener('touchstart', stopPin, { passive: true, capture: true });
        window.addEventListener('pointerdown', stopPin, { passive: true, capture: true });
        window.addEventListener('keydown', onKeyCancel, { passive: true, capture: true });

        const engagePin = () => {
          if (!pinActive || aborted) return;
          containerEl.addEventListener('load', onMediaLoad, true);
          if (typeof ResizeObserver === 'function') {
            ro = new ResizeObserver(() => recheckPin());
            ro.observe(containerEl);
          }
          pinRaf1 = requestAnimationFrame(() => {
            recheckPin();
            pinRaf2 = requestAnimationFrame(() => recheckPin());
          });
        };

        if (useSmooth) {
          pinStartTimer = setTimeout(engagePin, 480);
        } else {
          engagePin();
        }
        pinTimer = setTimeout(stopPin, 3500);
      }

      return true;
    };

    // Intercept internal Obsidian links inside the note body cleanly (no new tab reload!)
    containerEl.onclick = (ev) => {
      const a = ev.target?.closest?.('a[data-ref-jump-file], a[data-ref-jump-heading]');
      if (!a || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      if (typeof onLinkJump === 'function') {
        ev.preventDefault();
        onLinkJump(a.dataset.refJumpFile || '', a.dataset.refJumpHeading || '');
      }
    };

    const savedScrollTarget = Number(restoreScrollTop) > 0 ? Number(restoreScrollTop) : 0;
    const applySavedScroll = () => {
      if (aborted || !scrollRoot || !savedScrollTarget) return;
      scrollRoot.scrollTop = savedScrollTarget;
      requestAnimationFrame(() => {
        if (!aborted && scrollRoot.isConnected) scrollRoot.scrollTop = savedScrollTarget;
      });
    };

    if (!isLarge) {
      for (let i = 0; i < chunks.length; i++) hydrateIdx(i);
      if (initialHeading) jumpToHeading(initialHeading, false);
      else if (savedScrollTarget > 0) applySavedScroll();
    } else {
      // Frame 0: render intro + chapter 1 (and hydrate up to savedScrollTarget if restoring scroll!)
      hydrateIdx(0);
      if (chunks.length > 1) hydrateIdx(1);
      if (initialHeading) {
        jumpToHeading(initialHeading, false);
      } else if (savedScrollTarget > 0 && scrollRoot) {
        const neededH = savedScrollTarget + (scrollRoot.clientHeight || 800) + 420;
        for (let i = 2; i < chunks.length; i++) {
          if (scrollRoot.scrollHeight >= neededH) break;
          hydrateIdx(i);
        }
        applySavedScroll();
      }

      // Lazy hydrate approaching chapters via IntersectionObserver
      if ('IntersectionObserver' in window) {
        io = new IntersectionObserver((entries) => {
          for (const ent of entries) {
            if (ent.isIntersecting) {
              const i = Number(ent.target.dataset.chapterIdx);
              hydrateIdx(i);
              io?.unobserve(ent.target);
            }
          }
        }, { root: scrollRoot || null, rootMargin: '850px 0px' });
        sections.forEach((sec) => {
          if (sec.dataset.rendered !== '1') io.observe(sec);
        });
      }

      // Gentle idle hydration: 1 chapter per turn so scrolling on iPhone 13 Pro stays 60-120fps
      let nextIdleIdx = 0;
      const pumpIdle = () => {
        if (aborted) return;
        while (nextIdleIdx < chunks.length && sections[nextIdleIdx].dataset.rendered === '1') {
          nextIdleIdx++;
        }
        if (nextIdleIdx >= chunks.length) return;
        hydrateIdx(nextIdleIdx);
        nextIdleIdx++;
        idleTimer = setTimeout(pumpIdle, 45);
      };
      idleTimer = setTimeout(pumpIdle, 180);
    }

    // Throttled Scroll-Spy to highlight the active heading in the Outline tree without
    // forcing layout de-skipping across offscreen content-visibility:auto chapters!
    if (typeof onActiveHeading === 'function') {
      let spyTimer = 0;
      let lastSpyAt = 0;
      let lastBestHeading = '';
      const targetWin = scrollRoot || window;
      const runSpy = () => {
        spyTimer = 0;
        lastSpyAt = performance.now();
        if (aborted || lastSpyAt < spySuppressUntil) return;
        const rootTop = scrollRoot ? scrollRoot.getBoundingClientRect().top : computeStickyOffset();
        const viewLimit = (scrollRoot ? scrollRoot.clientHeight : window.innerHeight || 900) + rootTop + 120;
        let best = '';
        for (const sec of sections) {
          if (sec.dataset.rendered !== '1') continue;
          const sRect = sec.getBoundingClientRect();
          if (sRect.top > viewLimit) break;
          if (sRect.bottom < rootTop - 60) {
            const lastH = sec._lastSpyHeading || (sec._lastSpyHeading = sec.querySelector('h2[data-heading-title]')?.dataset.headingTitle || '');
            if (lastH) best = lastH;
            continue;
          }
          const hs = sec._spyHeadings || (sec._spyHeadings = [...sec.querySelectorAll('h2[data-heading-title], h3[data-heading-title], h4[data-heading-title]')]);
          for (const h of hs) {
            if (h.getBoundingClientRect().top <= rootTop + 96) {
              best = h.dataset.headingTitle || '';
            } else {
              break;
            }
          }
        }
        if (best && best !== lastBestHeading) {
          lastBestHeading = best;
          onActiveHeading(best);
        }
      };
      const onScroll = () => {
        if (spyTimer) return;
        const wait = Math.max(16, 120 - (performance.now() - lastSpyAt));
        spyTimer = setTimeout(runSpy, wait);
      };
      targetWin.addEventListener('scroll', onScroll, { passive: true });
      scrollCleanup = () => {
        targetWin.removeEventListener('scroll', onScroll);
        if (spyTimer) clearTimeout(spyTimer);
      };
    }

    return { abort, jumpToHeading };
  }

  // Slide-Over Course Reference Sidebar (ChatGPT + Obsidian smart multi-chapter drawer)
  let drawerNotes = [];
  let currentNoteFile = '';
  let drawerCourseMeta = null;
  let drawerContext = { question: null, bank: null };
  let drawerToc = [];
  let drawerIndex = null;
  let drawerSelectedHeading = '';
  let drawerCloseTimer = null;
  const REF_DRAWER_WIDTH_KEY = 'study-os-ref-sidebar-w';

  function isReferenceDrawerOpen() {
    const drawer = document.getElementById('ref-drawer');
    return Boolean(drawer && !drawer.hidden && drawer.classList.contains('is-open'));
  }

  function applySavedRefDrawerWidth() {
    const drawer = document.getElementById('ref-drawer');
    if (!drawer) return;
    try {
      const saved = Number(localStorage.getItem(REF_DRAWER_WIDTH_KEY) || 0);
      if (saved >= 260 && saved <= 580) {
        drawer.style.setProperty('--ref-drawer-w', `${Math.round(saved)}px`);
      }
    } catch {}
  }

  let drawerMode = 'needed'; // 'needed' | 'section'
  let drawerShowBg = false;
  let drawerTocOpen = false;
  let drawerRel = null;

  function shortSectionChipLabel(title) {
    const clean = cleanOutlineTitle(title || '');
    const m = clean.match(/^(\d+(?:\.\d+)?)\.?\s+(.*)$/);
    if (m) {
      const rest = m[2].length > 22 ? `${m[2].slice(0, 21).trim()}…` : m[2];
      return `${m[1]} ${rest}`;
    }
    return clean.length > 26 ? `${clean.slice(0, 25).trim()}…` : clean;
  }

  function setDrawerTocOpen(open, { preferActive = false } = {}) {
    drawerTocOpen = Boolean(open);
    const panel = document.getElementById('ref-drawer-toc-panel');
    const bodyEl = document.getElementById('ref-drawer-body');
    const browseBtn = document.getElementById('ref-drawer-browse-btn');
    const soloBtn = document.getElementById('ref-drawer-browse-solo');
    const filterEl = document.getElementById('ref-drawer-outline-filter');
    if (panel) panel.hidden = !drawerTocOpen;
    if (bodyEl) bodyEl.hidden = drawerTocOpen;
    browseBtn?.classList.toggle('active', drawerTocOpen);
    browseBtn?.setAttribute('aria-expanded', String(drawerTocOpen));
    soloBtn?.classList.toggle('active', drawerTocOpen);
    soloBtn?.setAttribute('aria-expanded', String(drawerTocOpen));
    if (drawerTocOpen) {
      renderDrawerOutline({ preferActive });
      setTimeout(() => filterEl?.focus(), 20);
    }
  }

  function focusReferenceDrawerSearch() {
    const drawer = document.getElementById('ref-drawer');
    if (!drawer || drawer.hidden) return false;
    setDrawerTocOpen(true, { preferActive: true });
    const filterEl = document.getElementById('ref-drawer-outline-filter');
    if (filterEl) {
      setTimeout(() => {
        filterEl.focus();
        filterEl.select?.();
      }, 25);
    }
    return true;
  }

  function renderDrawerOutline({ preferActive = false } = {}) {
    const treeEl = document.getElementById('ref-drawer-outline-tree');
    const filterEl = document.getElementById('ref-drawer-outline-filter');
    const toolsRow = document.getElementById('ref-drawer-search-tools');
    const modeTabs = document.getElementById('ref-drawer-mode-tabs');
    const neededBtn = document.getElementById('ref-drawer-needed-btn');
    const soloBtn = document.getElementById('ref-drawer-browse-solo');
    const jumpStrip = document.getElementById('ref-drawer-jump-strip');
    if (!treeEl) return;

    const drawerBodyIndex = drawerIndex?.file === currentNoteFile ? drawerIndex.index : null;
    const rel = drawerToc.length
      ? findRelevantReferenceHeadings(drawerContext.question, drawerCourseMeta, drawerToc, drawerContext.bank, drawerBodyIndex)
      : { primaryHeading: '', primaryChapterLine: null, primaryChapterTitle: '', coreHeadings: [], backgroundHeadings: [], relatedHeadings: new Set(), relatedChapterLines: new Set(), backgroundSet: new Set() };
    drawerRel = rel;
    const hasNeeded = Boolean(drawerContext.question && rel.coreHeadings.length > 0);
    if (modeTabs) modeTabs.hidden = !hasNeeded;
    if (soloBtn) soloBtn.hidden = hasNeeded || !drawerToc.length;
    if (neededBtn && hasNeeded) {
      const activeCount = rel.coreHeadings.length + (drawerShowBg ? rel.backgroundHeadings.length : 0);
      neededBtn.textContent = `Needed (${activeCount})`;
      neededBtn.classList.toggle('active', drawerMode === 'needed' && !drawerTocOpen);
    }

    if (jumpStrip) {
      if (hasNeeded && drawerMode === 'needed' && !drawerTocOpen) {
        const shownHeadings = drawerShowBg ? [...rel.coreHeadings, ...rel.backgroundHeadings] : rel.coreHeadings;
        const primaryNorm = normalizeHeadingForMatch(rel.primaryHeading);
        const chipsHtml = shownHeadings
          .map((h, idx) => {
            const isPrimary = Boolean(primaryNorm && normalizeHeadingForMatch(h) === primaryNorm);
            return `<button type="button" class="ref-jump-chip${isPrimary ? ' is-primary' : ''}${rel.backgroundSet.has(h) ? ' is-bg' : ''}" data-drawer-jump-idx="${idx}" title="${esc(cleanOutlineTitle(h))}">${esc(shortSectionChipLabel(h))}</button>`;
          })
          .join('');
        const bgToggle = rel.backgroundHeadings.length
          ? `<button type="button" class="ref-jump-chip is-bg-toggle${drawerShowBg ? ' active' : ''}" data-drawer-toggle-bg title="Toggle assumed background sections">${drawerShowBg ? 'Hide assumed' : `+${rel.backgroundHeadings.length} assumed`}</button>`
          : '';
        jumpStrip.innerHTML = `${chipsHtml}${bgToggle}`;
        jumpStrip.hidden = false;
        jumpStrip.querySelectorAll('[data-drawer-jump-idx]').forEach((btn) => {
          btn.onclick = () => {
            const target = document.querySelector(`#ref-drawer-body [data-ref-stream-idx="${btn.dataset.drawerJumpIdx}"]`);
            target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          };
        });
        jumpStrip.querySelector('[data-drawer-toggle-bg]')?.addEventListener('click', () => {
          drawerShowBg = !drawerShowBg;
          lastDrawerScrollState = null;
          loadDrawerSection(currentNoteFile, '', { forceNeeded: true });
        });
      } else if (!drawerTocOpen && drawerSelectedHeading && hasNeeded) {
        jumpStrip.innerHTML = `<span class="ref-current-crumb" title="${esc(cleanOutlineTitle(drawerSelectedHeading))}">${esc(cleanOutlineTitle(drawerSelectedHeading))}</span>`;
        jumpStrip.hidden = false;
      } else {
        jumpStrip.hidden = true;
      }
    }

    const filterVal = filterEl?.value || '';
    const sortMode = getRefSearchSort();
    const matchedRows = filterVal.trim()
      ? collectOutlineSearchMatches(drawerToc, {
          filter: filterVal,
          bodyIndex: drawerBodyIndex,
          primaryHeading: rel.primaryHeading,
          relatedHeadings: rel.relatedHeadings,
          sortMode,
        })
      : [];

    const openAllHitsStream = () => {
      if (!matchedRows.length) return;
      const headings = matchedRows.slice(0, 12).map((r) => r.title);
      drawerMode = 'search_stream';
      lastDrawerScrollState = null;
      setDrawerTocOpen(false);
      loadDrawerSection(currentNoteFile, '', { searchStreamHeadings: headings, query: filterVal });
    };

    if (toolsRow) {
      if (filterVal.trim()) {
        const allBtn = matchedRows.length >= 2
          ? `<button type="button" class="ref-search-stream-btn" id="ref-drawer-all-hits-btn" title="Show all ${Math.min(matchedRows.length, 12)} matching sections continuously (Shift+Enter)">All hits (${Math.min(matchedRows.length, 12)})</button>`
          : '';
        toolsRow.innerHTML = `
          <div class="ref-search-sort-group" role="group" aria-label="Sort search matches">
            <button type="button" class="ref-search-sort-btn${sortMode === 'chapter' ? ' active' : ''}" data-drawer-search-sort="chapter">By chapter</button>
            <button type="button" class="ref-search-sort-btn${sortMode === 'hits' ? ' active' : ''}" data-drawer-search-sort="hits">Most hits</button>
          </div>
          ${allBtn}
        `;
        toolsRow.hidden = false;
        toolsRow.querySelectorAll('[data-drawer-search-sort]').forEach((b) => {
          b.onclick = () => {
            setRefSearchSort(b.dataset.drawerSearchSort);
            renderDrawerOutline({ preferActive: false });
            filterEl?.focus();
          };
        });
        toolsRow.querySelector('#ref-drawer-all-hits-btn')?.addEventListener('click', openAllHitsStream);
      } else {
        toolsRow.innerHTML = '';
        toolsRow.hidden = true;
      }
    }

    const fullNoteRow = !filterVal
      ? `<div class="obs-outline-leaf depth-0"><button type="button" class="obs-outline-link depth-0${drawerMode === 'section' && !drawerSelectedHeading ? ' is-active' : ''}" data-outline-heading="" title="Full Note Overview"><span class="obs-outline-text">Full Note / All Chapters</span></button></div>`
      : '';
    treeEl.innerHTML = fullNoteRow + buildOutlineTreeHtml(drawerToc, {
      activeHeading: drawerMode === 'section' ? drawerSelectedHeading : '',
      primaryHeading: rel.primaryHeading,
      primaryChapterLine: rel.primaryChapterLine,
      relatedHeadings: rel.relatedHeadings,
      relatedChapterLines: rel.relatedChapterLines,
      backgroundHeadings: rel.backgroundSet,
      bodyIndex: drawerBodyIndex,
      filter: filterVal,
      collapsedByDefault: true,
      sortMode,
    });

    treeEl.querySelectorAll('[data-outline-heading]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const heading = btn.dataset.outlineHeading || '';
        drawerMode = 'section';
        lastDrawerScrollState = null;
        setDrawerTocOpen(false);
        loadDrawerSection(currentNoteFile, heading, { forceSection: true, query: filterVal });
      });
    });
    if (filterEl && treeEl) {
      const kbd = bindOutlineSearchKeyboard(filterEl, treeEl, {
        onEscape: () => setDrawerTocOpen(false),
        onAllHits: matchedRows.length >= 2 ? openAllHitsStream : null,
      });
      kbd.sync({ preferActive });
    }
  }

  async function openReferenceDrawer(courseMeta, targetFile = '', targetHeading = '', extraOpts = {}) {
    const drawer = document.getElementById('ref-drawer');
    const backdrop = document.getElementById('ref-backdrop');
    const courseSel = document.getElementById('ref-drawer-course-select');
    const noteSel = document.getElementById('ref-drawer-note-select');
    const bodyEl = document.getElementById('ref-drawer-body');
    const titleEl = document.getElementById('ref-drawer-title');
    const filterEl = document.getElementById('ref-drawer-outline-filter');
    const neededBtn = document.getElementById('ref-drawer-needed-btn');
    const browseBtn = document.getElementById('ref-drawer-browse-btn');
    const soloBtn = document.getElementById('ref-drawer-browse-solo');
    const tocClose = document.getElementById('ref-drawer-toc-close');

    const catalog = window.StudyApp?.getCatalog?.() || [];
    if (!courseMeta && catalog.length) courseMeta = catalog[0];
    drawerCourseMeta = courseMeta;
    drawerContext = {
      question: extraOpts?.question || null,
      bank: extraOpts?.bank || null,
    };
    drawerMode = drawerContext.question && !targetHeading ? 'needed' : 'section';
    drawerShowBg = false;
    drawerTocOpen = false;

    const obs = courseMeta?.obsidian || {};
    drawerNotes = [];
    if (obs.mainReference) drawerNotes.push({ label: 'Main Reference', file: obs.mainReference });
    if (obs.workedExamples) drawerNotes.push({ label: 'Worked Examples', file: obs.workedExamples });
    if (obs.practiceNote) drawerNotes.push({ label: 'Practice Note', file: obs.practiceNote });
    if (targetFile && !drawerNotes.some((n) => n.file === targetFile)) {
      drawerNotes.unshift({ label: targetFile.split('/').pop(), file: targetFile });
    }

    if (!drawerNotes.length) {
      toast('No reference note configured for this course.');
      return;
    }

    // Keep left-edge drawers mutually exclusive so Notes never stacks under Explorer or left-docked Adamlite
    window.StudyApp?.closeSiteExplorer?.();
    if (window.StudyAiTutor?.isOpen?.() && (window.StudyAiTutor?.getDockSide?.() === 'left' || window.innerWidth < 760)) {
      window.StudyAiTutor.close();
    }

    const openHubBtn = document.getElementById('ref-drawer-open-hub-btn');
    if (openHubBtn) {
      openHubBtn.hidden = Boolean(drawerContext.question);
      openHubBtn.onclick = () => {
        const targetCourseId = drawerCourseMeta?.courseId || '';
        const mainRefFile = drawerCourseMeta?.obsidian?.mainReference || '';
        const targetRefDoc = currentNoteFile || mainRefFile;
        const targetH = drawerSelectedHeading || targetHeading || '';
        closeReferenceDrawer();
        window.StudyApp?.navigate?.('references', {
          courseId: targetCourseId,
          refFile: mainRefFile || targetRefDoc,
          refDoc: targetRefDoc,
          heading: targetH,
        });
      };
    }

    // Course switcher: shown whenever opened outside an active exercise
    if (courseSel) {
      const coursesWithNotes = catalog.filter((c) => c?.obsidian?.mainReference);
      const showCoursePicker = !drawerContext.question && coursesWithNotes.length > 1;
      courseSel.hidden = !showCoursePicker;
      if (showCoursePicker) {
        courseSel.innerHTML = coursesWithNotes
          .map((c) => `<option value="${esc(c.courseId)}" ${c.courseId === courseMeta?.courseId ? 'selected' : ''}>${esc(c.code)} · ${esc(c.shortTitle || c.title)}</option>`)
          .join('');
        courseSel.onchange = () => {
          const nextCourse = catalog.find((c) => c.courseId === courseSel.value);
          if (nextCourse) openReferenceDrawer(nextCourse, '', '');
        };
      }
    }

    currentNoteFile = targetFile || drawerNotes[0].file;
    noteSel.innerHTML = drawerNotes
      .map((n) => `<option value="${esc(n.file)}" ${n.file === currentNoteFile ? 'selected' : ''}>${esc(n.label)}</option>`)
      .join('');
    noteSel.hidden = drawerNotes.length <= 1;
    if (filterEl) {
      filterEl.value = '';
      let drawerFilterTimer = 0;
      filterEl.oninput = () => {
        clearTimeout(drawerFilterTimer);
        if (!String(filterEl.value || '').trim()) {
          renderDrawerOutline();
          return;
        }
        drawerFilterTimer = setTimeout(() => renderDrawerOutline(), 65);
      };
    }
    if (neededBtn) {
      neededBtn.onclick = () => {
        drawerMode = 'needed';
        lastDrawerScrollState = null;
        setDrawerTocOpen(false);
        loadDrawerSection(currentNoteFile, '', { forceNeeded: true });
      };
    }
    const toggleBrowse = () => setDrawerTocOpen(!drawerTocOpen);
    if (browseBtn) browseBtn.onclick = toggleBrowse;
    if (soloBtn) soloBtn.onclick = toggleBrowse;
    if (tocClose) tocClose.onclick = () => setDrawerTocOpen(false);

    clearTimeout(drawerCloseTimer);
    applySavedRefDrawerWidth();
    setDrawerTocOpen(false);
    drawer.hidden = false;
    drawer.setAttribute('aria-hidden', 'false');
    backdrop.hidden = false;
    void drawer.offsetWidth;
    drawer.classList.add('is-open');
    backdrop.classList.add('is-open');
    document.getElementById('run-ref-btn')?.setAttribute('aria-expanded', 'true');

    titleEl.textContent = `${courseMeta?.shortTitle || 'Course'} · Notes`;
    window.StudyWebTelemetry?.track?.('feature_use', 'ref_drawer');
    if (courseMeta?.courseId) window.StudyWebTelemetry?.track?.('notes_open', String(courseMeta.courseId));

    // If re-opening the exact same course/file/question without an explicit heading jump,
    // restore the user's exact scroll position & mode instead of resetting to top!
    const nextCtxKey = `${courseMeta?.courseId || ''}|${currentNoteFile}|${drawerContext.question?.id || ''}`;
    const canRestoreScroll = Boolean(
      !targetHeading
      && lastDrawerScrollState
      && lastDrawerScrollState.ctxKey === nextCtxKey
    );
    if (canRestoreScroll && bodyEl.children.length > 0 && lastDrawerScrollState.rendered) {
      drawerMode = lastDrawerScrollState.mode || drawerMode;
      drawerSelectedHeading = lastDrawerScrollState.selectedHeading || '';
      drawerShowBg = Boolean(lastDrawerScrollState.showBg);
      const savedTop = lastDrawerScrollState.scrollTop || 0;
      requestAnimationFrame(() => {
        bodyEl.scrollTop = savedTop;
        requestAnimationFrame(() => { bodyEl.scrollTop = savedTop; });
      });
    } else {
      const restoreTop = canRestoreScroll ? (lastDrawerScrollState.scrollTop || 0) : 0;
      if (canRestoreScroll) {
        drawerMode = lastDrawerScrollState.mode || drawerMode;
        drawerShowBg = Boolean(lastDrawerScrollState.showBg);
      }
      bodyEl.innerHTML = '<p class="muted">Loading course note…</p>';
      await loadDrawerSection(
        currentNoteFile,
        canRestoreScroll && drawerMode === 'section' ? (lastDrawerScrollState.selectedHeading || '') : targetHeading,
        {
          restoreScrollTop: restoreTop,
          hasSavedScroll: canRestoreScroll && Boolean(lastDrawerScrollState?.hasSavedScroll),
          forceSection: canRestoreScroll && drawerMode === 'section',
        }
      );
    }

    noteSel.onchange = () => {
      currentNoteFile = noteSel.value;
      lastDrawerScrollState = null;
      setDrawerTocOpen(false);
      loadDrawerSection(currentNoteFile, '', { forceNeeded: Boolean(drawerContext.question) });
    };
  }

  let lastDrawerScrollState = null;

  async function syncReferenceDrawerForQuestion(courseMeta, question, bank) {
    if (!isReferenceDrawerOpen() || !courseMeta || !question) return;
    await openReferenceDrawer(
      courseMeta,
      question.obsidianLink?.file || '',
      '',
      { question, bank }
    );
  }

  function scrollContainerToPrimaryRef(scrollEl) {
    if (!scrollEl) return false;
    const primaryEl = scrollEl.querySelector('[data-ref-primary="1"]');
    if (!primaryEl) return false;
    const delta = primaryEl.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top;
    const nextTop = Math.max(0, Math.round(scrollEl.scrollTop + delta - 6));
    scrollEl.scrollTop = nextTop;
    return true;
  }

  function renderContinuousNeededSectionsHtml(sections = [], { backgroundHeadings = [], showBg = false, isDrawer = false, primaryHeading = '', toc = [], searchStreamQuery = '' } = {}) {
    const attrExpand = isDrawer ? 'data-drawer-expand-heading' : 'data-inline-expand-heading';
    const attrShowBg = isDrawer ? 'data-drawer-show-bg' : 'data-inline-show-bg';
    const attrBrowse = isDrawer ? 'data-drawer-open-toc' : 'data-inline-open-toc';
    const attrStreamJump = isDrawer ? 'data-drawer-stream-jump' : 'data-inline-stream-jump';
    const attrOpenMap = isDrawer ? 'data-drawer-open-toc' : 'data-inline-open-map';
    const primaryNorm = normalizeHeadingForMatch(primaryHeading);

    // Map needed section normalized titles -> stream index so sibling pills can scroll smoothly if already loaded
    const streamIdxByNorm = new Map();
    sections.forEach((sec, idx) => {
      const h1 = normalizeHeadingForMatch(sec.heading || '');
      const h2 = normalizeHeadingForMatch(sec.title || '');
      if (h1 && !streamIdxByNorm.has(h1)) streamIdxByNorm.set(h1, idx);
      if (h2 && !streamIdxByNorm.has(h2)) streamIdxByNorm.set(h2, idx);
    });

    // Build top curriculum bridge banner showing which chapters this question connects
    const seenChapters = [];
    const seenChapterKeys = new Set();
    const secHierarchies = sections.map((sec) => {
      const ctx = Array.isArray(toc) && toc.length
        ? lookupSectionHierarchy(toc, sec.title || sec.heading || '', sec.chapterHeading || '')
        : null;
      if (ctx?.chapter && !sec.isBackground) {
        const key = normalizeHeadingForMatch(ctx.chapter.title);
        if (key && !seenChapterKeys.has(key)) {
          seenChapterKeys.add(key);
          seenChapters.push(ctx.chapter);
        }
      }
      return ctx;
    });

    let bridgeBarHtml = '';
    if (searchStreamQuery) {
      const jumpChips = sections
        .map((sec, idx) => `<button type="button" class="ref-bridge-chip" ${attrStreamJump}="${idx}" title="${esc(cleanOutlineTitle(sec.title || sec.heading || ''))}">${esc(shortSectionChipLabel(sec.title || sec.heading || ''))}</button>`)
        .join('');
      bridgeBarHtml = `<div class="ref-bridge-bar is-search-stream" role="region" aria-label="Search matches stream">
        <div class="ref-bridge-row">
          <span class="ref-bridge-kicker">All hits (${sections.length}) · “${esc(searchStreamQuery)}”</span>
          <button type="button" class="ref-bridge-map-btn" ${attrBrowse} title="Back to search results">← Search</button>
        </div>
        <div class="ref-bridge-chips" style="margin-top:6px">${jumpChips}</div>
      </div>`;
    } else if (seenChapters.length >= 2) {
      const chips = seenChapters
        .map((ch) => `<button type="button" class="ref-bridge-chip" ${attrExpand}="${esc(ch.title)}" title="Open full chapter: ${esc(ch.label)}">${esc(ch.shortLabel)}</button>`)
        .join('<span class="ref-bridge-arrow" aria-hidden="true">↔</span>');
      bridgeBarHtml = `<div class="ref-bridge-bar" role="region" aria-label="Curriculum connections">
        <div class="ref-bridge-row">
          <span class="ref-bridge-kicker">Connects ${seenChapters.length} chapters</span>
          <div class="ref-bridge-chips">${chips}</div>
          <button type="button" class="ref-bridge-map-btn" ${attrOpenMap} title="View full course hierarchy map">Map</button>
        </div>
      </div>`;
    } else if (seenChapters.length === 1) {
      const ch = seenChapters[0];
      bridgeBarHtml = `<div class="ref-bridge-bar is-single" role="region" aria-label="Chapter context">
        <div class="ref-bridge-row">
          <span class="ref-bridge-kicker">Ch. ${ch.chapterIdx + 1}/${ch.totalChapters}</span>
          <button type="button" class="ref-bridge-chip" ${attrExpand}="${esc(ch.title)}" title="Open full chapter: ${esc(ch.label)}">${esc(ch.label)}</button>
          <button type="button" class="ref-bridge-map-btn" ${attrOpenMap} title="View full course hierarchy map">Map</button>
        </div>
      </div>`;
    }

    const blocks = sections.map((sec, idx) => {
      const ctx = secHierarchies[idx];
      const parentChTitle = ctx?.chapter?.title || sec.chapterHeading || '';
      const parentChLabel = ctx?.chapter?.label || (sec.chapterHeading ? cleanOutlineTitle(sec.chapterHeading) : '');
      const hasDistinctParent = Boolean(parentChTitle && normalizeHeadingForMatch(parentChTitle) !== normalizeHeadingForMatch(sec.title || sec.heading || ''));
      const chBtn = hasDistinctParent
        ? `<button type="button" class="ref-stream-expand-btn" ${attrExpand}="${esc(parentChTitle)}" title="Expand full chapter: ${esc(parentChLabel)}">Full Ch. ↗</button>`
        : '';
      const isBg = sec.isBackground;
      const isPrimary = Boolean(!isBg && primaryNorm && (
        normalizeHeadingForMatch(sec.heading || '') === primaryNorm
        || normalizeHeadingForMatch(sec.title || '') === primaryNorm
      ));
      const posBadge = ctx && !ctx.isChapterRoot && ctx.subtopics.length > 1
        ? `<span class="ref-stream-pos" title="Subsection ${ctx.subIdx + 1} of ${ctx.subtopics.length} in ${esc(parentChLabel)}">${ctx.subIdx + 1}/${ctx.subtopics.length}</span>`
        : '';
      const parentTrailHtml = hasDistinctParent
        ? `<div class="ref-stream-parent-row">
             <button type="button" class="ref-stream-parent-btn" ${attrExpand}="${esc(parentChTitle)}" title="Expand full parent chapter: ${esc(parentChLabel)}">${esc(parentChLabel)}</button>
             <span class="ref-stream-parent-sep" aria-hidden="true">›</span>
             ${posBadge}
           </div>`
        : '';

      // Compact Sibling Concept Rail: shows where this snippet sits alongside its chapter peers
      let siblingRailHtml = '';
      if (ctx && !ctx.isChapterRoot && ctx.subtopics.length >= 2) {
        const sibPills = ctx.subtopics.map((sub, sIdx) => {
          const isCur = sIdx === ctx.subIdx;
          const sNorm = normalizeHeadingForMatch(sub.title);
          const streamTargetIdx = streamIdxByNorm.get(sNorm);
          const isOtherNeeded = !isCur && streamTargetIdx !== undefined;
          if (isCur) {
            return `<span class="ref-sibling-pill is-current" aria-current="true" title="Currently reading: ${esc(sub.label)}">${esc(sub.shortLabel)}</span>`;
          }
          if (isOtherNeeded) {
            return `<button type="button" class="ref-sibling-pill is-needed-sibling" ${attrStreamJump}="${streamTargetIdx}" title="Also needed for this question — jump to ${esc(sub.label)}">${esc(sub.shortLabel)}</button>`;
          }
          return `<button type="button" class="ref-sibling-pill" ${attrExpand}="${esc(sub.title)}" title="Open sibling topic: ${esc(sub.label)}">${esc(sub.shortLabel)}</button>`;
        }).join('');
        siblingRailHtml = `<div class="ref-sibling-rail" role="navigation" aria-label="Chapter subtopics">${sibPills}</div>`;
      }

      return `<section class="ref-stream-section${isBg ? ' is-bg-section' : ''}${isPrimary ? ' is-primary-section' : ''}" data-ref-stream-idx="${idx}"${isPrimary ? ' data-ref-primary="1"' : ''}>
        <div class="ref-stream-head">
          ${parentTrailHtml}
          <div class="ref-stream-divider">
            <span class="ref-stream-badge${isBg ? ' is-bg' : ''}${isPrimary ? ' is-primary' : ''}">${searchStreamQuery ? `Hit ${idx + 1}` : isBg ? 'Assumed' : isPrimary ? 'Primary' : 'Needed'}</span>
            <span class="ref-stream-label">${esc(cleanOutlineTitle(sec.title || sec.heading))}</span>
            ${chBtn}
          </div>
          ${siblingRailHtml}
        </div>
        <div class="ref-stream-body">${renderMarkdownWithMath(sec.markdown || '')}</div>
      </section>`;
    }).join('');

    const bgFooter = backgroundHeadings.length && !showBg
      ? `<div class="ref-bg-footer">
           <div class="ref-bg-footer-copy">
             <strong>Assumed background hidden</strong>
             <small class="muted">${esc(backgroundHeadings.map((h) => cleanOutlineTitle(h)).join(' · '))}</small>
           </div>
           <button type="button" class="mini-tool-btn" ${attrShowBg}>Show inline</button>
         </div>`
      : '';
    const browseFooter = `<div class="ref-stream-footer-actions">
      <button type="button" class="mini-tool-btn" ${attrBrowse}>Expand past needed · Browse all chapters</button>
    </div>`;
    return `${bridgeBarHtml}${blocks}${bgFooter}${browseFooter}`;
  }

  async function loadDrawerSection(relFile, heading, opts = {}) {
    const bodyEl = document.getElementById('ref-drawer-body');
    const uriEl = document.getElementById('ref-drawer-obsidian-uri');
    uriEl.hidden = true;
    try {
      let data = window.StudyApp?.fetchReferenceSection
        ? await window.StudyApp.fetchReferenceSection(relFile, heading || '')
        : await (await fetch(`/api/obsidian/section?file=${encodeURIComponent(relFile)}&heading=${encodeURIComponent(heading || '')}`)).json();
      if (data.obsidianUri) {
        uriEl.href = data.obsidianUri;
        uriEl.hidden = false;
      }
      if (!data.available) {
        bodyEl.innerHTML = `<p class="muted">${esc(data.error || 'Could not read reference note.')}</p>`;
        return;
      }

      drawerToc = data.toc || [];
      if (!heading || drawerIndex?.file !== relFile) {
        const full = heading ? await window.StudyApp.fetchReferenceSection(relFile, '').catch(() => null) : data;
        if (full?.available) drawerIndex = { file: relFile, index: referenceIndex(full.markdown, drawerToc) };
      }
      const rel = drawerContext.question && drawerToc.length
        ? findRelevantReferenceHeadings(drawerContext.question, drawerCourseMeta, drawerToc, drawerContext.bank, drawerIndex?.file === relFile ? drawerIndex.index : null)
        : null;
      const searchStreamList = Array.isArray(opts.searchStreamHeadings) && opts.searchStreamHeadings.length
        ? opts.searchStreamHeadings
        : null;
      if (searchStreamList && window.StudyApp?.fetchReferenceSections) {
        drawerMode = 'search_stream';
        drawerSelectedHeading = '';
        const bundle = await window.StudyApp.fetchReferenceSections(relFile, searchStreamList);
        if (bundle?.available && bundle.sections?.length) {
          renderDrawerOutline();
          bodyEl.innerHTML = renderContinuousNeededSectionsHtml(bundle.sections, {
            backgroundHeadings: [],
            showBg: false,
            isDrawer: true,
            primaryHeading: rel?.primaryHeading || '',
            toc: drawerToc,
            searchStreamQuery: opts.query || '',
          });
          bodyEl.querySelectorAll('[data-drawer-stream-jump]').forEach((btn) => {
            btn.onclick = () => {
              const rawIdx = String(btn.dataset.drawerStreamJump || '').trim();
              const target = bodyEl.querySelector(`[data-ref-stream-idx="${CSS.escape(rawIdx)}"]`);
              target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            };
          });
          bodyEl.querySelectorAll('[data-drawer-expand-heading]').forEach((btn) => {
            btn.onclick = () => {
              drawerMode = 'section';
              lastDrawerScrollState = null;
              loadDrawerSection(currentNoteFile, btn.dataset.drawerExpandHeading, { forceSection: true, query: opts.query || '' });
            };
          });
          bodyEl.querySelector('[data-drawer-open-toc]')?.addEventListener('click', () => setDrawerTocOpen(true, { preferActive: true }));
          window.StudyRefConcepts?.attach?.(bodyEl, {
            file: currentNoteFile,
            toc: drawerToc,
            onJump: (jumpHeading) => {
              drawerMode = 'section';
              lastDrawerScrollState = null;
              loadDrawerSection(currentNoteFile, jumpHeading, { forceSection: true });
            },
          });
          bodyEl.scrollTop = 0;
          if (opts.query) requestAnimationFrame(() => highlightReference(bodyEl, opts.query));
          return;
        }
      }

      const useNeededStream = Boolean(
        !opts.forceSection
        && (opts.forceNeeded || (!heading && drawerMode === 'needed'))
        && rel && rel.coreHeadings.length > 0
      );

      if (useNeededStream && window.StudyApp?.fetchReferenceSections) {
        drawerMode = 'needed';
        drawerSelectedHeading = '';
        const targetList = drawerShowBg ? [...rel.coreHeadings, ...rel.backgroundHeadings] : rel.coreHeadings;
        const bundle = await window.StudyApp.fetchReferenceSections(relFile, targetList);
        if (bundle?.available && bundle.sections?.length) {
          const tagged = bundle.sections.map((s) => ({ ...s, isBackground: rel.backgroundSet.has(s.heading) }));
          renderDrawerOutline();
          bodyEl.innerHTML = renderContinuousNeededSectionsHtml(tagged, {
            backgroundHeadings: rel.backgroundHeadings,
            showBg: drawerShowBg,
            isDrawer: true,
            primaryHeading: rel.primaryHeading,
            toc: drawerToc,
          });
          bodyEl.querySelectorAll('[data-drawer-stream-jump]').forEach((btn) => {
            btn.onclick = () => {
              const rawIdx = String(btn.dataset.drawerStreamJump || '').trim();
              const target = bodyEl.querySelector(`[data-ref-stream-idx="${CSS.escape(rawIdx)}"]`);
              target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            };
          });
          bodyEl.querySelectorAll('[data-drawer-expand-heading]').forEach((btn) => {
            btn.onclick = () => {
              drawerMode = 'section';
              lastDrawerScrollState = null;
              loadDrawerSection(currentNoteFile, btn.dataset.drawerExpandHeading, { forceSection: true });
            };
          });
          bodyEl.querySelector('[data-drawer-show-bg]')?.addEventListener('click', () => {
            drawerShowBg = true;
            lastDrawerScrollState = null;
            loadDrawerSection(currentNoteFile, '', { forceNeeded: true });
          });
          bodyEl.querySelector('[data-drawer-open-toc]')?.addEventListener('click', () => setDrawerTocOpen(true));
          window.StudyRefConcepts?.attach?.(bodyEl, {
            file: currentNoteFile,
            toc: drawerToc,
            onJump: (jumpHeading) => {
              drawerMode = 'section';
              lastDrawerScrollState = null;
              loadDrawerSection(currentNoteFile, jumpHeading, { forceSection: true });
            },
          });
          if (opts.hasSavedScroll) {
            const targetScroll = Math.max(0, Number(opts.restoreScrollTop) || 0);
            bodyEl.scrollTop = targetScroll;
            requestAnimationFrame(() => { if (bodyEl.isConnected) bodyEl.scrollTop = targetScroll; });
          } else {
            bodyEl.scrollTop = 0;
            scrollContainerToPrimaryRef(bodyEl);
            requestAnimationFrame(() => { if (bodyEl.isConnected) scrollContainerToPrimaryRef(bodyEl); });
          }
          return;
        }
      }

      drawerMode = 'section';
      drawerSelectedHeading = data.selectedHeading || heading || '';
      renderDrawerOutline();

      const targetScroll = opts.hasSavedScroll ? Math.max(0, Number(opts.restoreScrollTop) || 0) : 0;
      renderNoteProgressive(bodyEl, data.markdown || '', {
        scrollRoot: bodyEl,
        initialHeading: '',
        restoreScrollTop: targetScroll,
        conceptFile: currentNoteFile,
        conceptToc: drawerToc,
        onLinkJump: (jumpFile, jumpHeading) => {
          lastDrawerScrollState = null;
          const sameNote = !jumpFile || jumpFile.toLowerCase().includes(currentNoteFile.replace(/\.md$/i, '').toLowerCase());
          if (sameNote && jumpHeading) {
            loadDrawerSection(currentNoteFile, jumpHeading, { forceSection: true });
          } else if (jumpFile) {
            currentNoteFile = jumpFile.endsWith('.md') ? jumpFile : `${jumpFile}.md`;
            loadDrawerSection(currentNoteFile, jumpHeading, { forceSection: true });
          }
        },
      });
      bodyEl.scrollTop = targetScroll;
      if (opts.query) requestAnimationFrame(() => highlightReference(bodyEl, opts.query));
      if (targetScroll > 0) {
        requestAnimationFrame(() => { if (bodyEl.isConnected) bodyEl.scrollTop = targetScroll; });
      }
    } catch (err) {
      bodyEl.innerHTML = `<p class="muted">Reference section unavailable: use "Open in Obsidian" above if running locally.</p>`;
    }
  }

  function closeReferenceDrawer() {
    const drawer = document.getElementById('ref-drawer');
    const backdrop = document.getElementById('ref-backdrop');
    const bodyEl = document.getElementById('ref-drawer-body');
    if (!drawer) return;
    if (bodyEl && drawerCourseMeta) {
      lastDrawerScrollState = {
        ctxKey: `${drawerCourseMeta.courseId || ''}|${currentNoteFile || ''}|${drawerContext?.question?.id || ''}`,
        mode: drawerMode,
        selectedHeading: drawerSelectedHeading,
        showBg: drawerShowBg,
        scrollTop: bodyEl.scrollTop || 0,
        hasSavedScroll: true,
        rendered: bodyEl.children.length > 0 && !bodyEl.textContent?.includes('Loading course note'),
      };
    }
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    backdrop?.classList.remove('is-open');
    if (!document.body.classList.contains('runner-split-ref')) {
      document.getElementById('run-ref-btn')?.setAttribute('aria-expanded', 'false');
    }
    clearTimeout(drawerCloseTimer);
    drawerCloseTimer = setTimeout(() => {
      if (!drawer.classList.contains('is-open')) {
        drawer.hidden = true;
        if (backdrop) backdrop.hidden = true;
      }
    }, 210);
  }

  let lightboxState = { zoom: 1, tx: 0, ty: 0, onAction: null, token: 0, rafId: 0, settleTimer: 0 };

  function clampLightboxPan() {
    const img = document.getElementById('img-lightbox-target');
    const stage = document.getElementById('img-lightbox-stage');
    if (!img || !stage || lightboxState.zoom <= 1.01) {
      lightboxState.tx = 0;
      lightboxState.ty = 0;
      return;
    }
    const baseW = img.offsetWidth || 0;
    const baseH = img.offsetHeight || 0;
    const stageW = stage.clientWidth || window.innerWidth;
    const stageH = stage.clientHeight || window.innerHeight;
    if (!baseW || !baseH) return;
    const maxTx = Math.max(0, (baseW * lightboxState.zoom - stageW) / 2 + 48);
    const maxTy = Math.max(0, (baseH * lightboxState.zoom - stageH) / 2 + 48);
    lightboxState.tx = Math.max(-maxTx, Math.min(maxTx, lightboxState.tx));
    lightboxState.ty = Math.max(-maxTy, Math.min(maxTy, lightboxState.ty));
  }

  function flushLightboxTransform() {
    lightboxState.rafId = 0;
    const img = document.getElementById('img-lightbox-target');
    const stage = document.getElementById('img-lightbox-stage');
    const resetBtn = document.getElementById('img-lightbox-zoom-reset');
    if (!img) return;
    if (lightboxState.zoom <= 1.01) {
      lightboxState.zoom = 1;
      lightboxState.tx = 0;
      lightboxState.ty = 0;
      img.style.transform = '';
    } else {
      clampLightboxPan();
      img.style.transform = `translate3d(${lightboxState.tx.toFixed(2)}px, ${lightboxState.ty.toFixed(2)}px, 0) scale(${lightboxState.zoom.toFixed(4)})`;
    }
    stage?.classList.toggle('is-zoomed', lightboxState.zoom > 1.01);
    if (resetBtn) {
      resetBtn.hidden = lightboxState.zoom <= 1.01;
      resetBtn.textContent = `${Math.round(lightboxState.zoom * 100)}% · Reset`;
    }
  }

  function markLightboxInteracting() {
    const stage = document.getElementById('img-lightbox-stage');
    if (!stage) return;
    stage.classList.add('is-interacting');
    clearTimeout(lightboxState.settleTimer);
    lightboxState.settleTimer = setTimeout(() => {
      stage.classList.remove('is-interacting');
    }, 180);
  }

  function applyLightboxTransform(immediate = false) {
    if (immediate) {
      if (lightboxState.rafId) {
        cancelAnimationFrame(lightboxState.rafId);
        lightboxState.rafId = 0;
      }
      flushLightboxTransform();
      return;
    }
    markLightboxInteracting();
    if (!lightboxState.rafId) {
      lightboxState.rafId = requestAnimationFrame(flushLightboxTransform);
    }
  }

  function setLightboxZoom(nextZoom, clientX, clientY) {
    const stage = document.getElementById('img-lightbox-stage');
    const prev = lightboxState.zoom;
    const clamped = Math.max(1, Math.min(4.5, Number(nextZoom) || 1));
    if (clamped <= 1.01) {
      lightboxState.zoom = 1;
      lightboxState.tx = 0;
      lightboxState.ty = 0;
      applyLightboxTransform();
      return;
    }
    if (stage && Number.isFinite(clientX) && Number.isFinite(clientY)) {
      const r = stage.getBoundingClientRect();
      const cx = clientX - (r.left + r.width / 2);
      const cy = clientY - (r.top + r.height / 2);
      const ratio = clamped / prev;
      lightboxState.tx = cx - (cx - lightboxState.tx) * ratio;
      lightboxState.ty = cy - (cy - lightboxState.ty) * ratio;
    }
    lightboxState.zoom = clamped;
    clampLightboxPan();
    applyLightboxTransform();
  }

  function openLightbox(src, alt = '', opts = {}) {
    const box = document.getElementById('img-lightbox');
    const img = document.getElementById('img-lightbox-target');
    const capEl = document.getElementById('img-lightbox-caption');
    const actBtn = document.getElementById('img-lightbox-action-btn');
    if (!box || !img || !src) return;
    const tok = ++lightboxState.token;
    lightboxState.zoom = 1;
    lightboxState.tx = 0;
    lightboxState.ty = 0;
    lightboxState.onAction = typeof opts?.onAction === 'function' ? opts.onAction : null;
    img.src = src;
    img.alt = alt || 'Fullscreen figure';
    img.classList.toggle('is-pdf-surface', Boolean(opts?.isPdf));
    img.classList.toggle('is-pdf-inverted', Boolean(opts?.inverted));
    if (capEl) capEl.textContent = opts?.caption || alt || '';
    if (actBtn) {
      if (opts?.actionLabel && lightboxState.onAction) {
        actBtn.textContent = opts.actionLabel;
        actBtn.hidden = false;
      } else {
        actBtn.hidden = true;
      }
    }
    applyLightboxTransform(true);
    box.hidden = false;
    if (typeof box.showPopover === 'function') {
      try {
        if (box.matches(':popover-open')) box.hidePopover();
        box.showPopover();
      } catch { /* fallback to fixed z-index positioning if popover unsupported */ }
    }
    window.StudyWebTelemetry?.track?.('feature_use', opts?.isPdf ? 'lightbox_pdf' : 'lightbox_img');
    if (opts?.upgradePromise && typeof opts.upgradePromise.then === 'function') {
      opts.upgradePromise.then((hiResSrc) => {
        if (hiResSrc && lightboxState.token === tok && !box.hidden) {
          img.src = hiResSrc;
        }
      }).catch(() => {});
    }
  }

  function closeLightbox() {
    const box = document.getElementById('img-lightbox');
    if (box) {
      if (typeof box.hidePopover === 'function') {
        try {
          if (box.matches(':popover-open')) box.hidePopover();
        } catch { /* ignore */ }
      }
      box.hidden = true;
    }
    lightboxState.zoom = 1;
    lightboxState.tx = 0;
    lightboxState.ty = 0;
    lightboxState.onAction = null;
    lightboxState.token++;
    clearTimeout(lightboxState.settleTimer);
    document.getElementById('img-lightbox-stage')?.classList.remove('is-interacting');
    applyLightboxTransform(true);
  }

  // ---------------------------------------------------------------------------
  // Universal Non-Pausable 75-Minute Working Session Clock + 1:5 Recovery Break
  // ---------------------------------------------------------------------------
  const WORK_CAP_SEC = 75 * 60; // Hard 75:00 working interval cap
  const WORK_WAVE_KEY = 'study-os-work-wave-v1';
  const WORK_TAB_KEY = 'study-os-work-tab-v1';
  let workTickHandle = null;

  function setWorkTabFlag(active) {
    try {
      if (active) sessionStorage.setItem(WORK_TAB_KEY, '1');
      else sessionStorage.removeItem(WORK_TAB_KEY);
    } catch {}
  }

  const osloDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Oslo' });

  function localDayKey(d = new Date()) {
    try {
      return osloDayFmt.format(d);
    } catch {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
  }

  function snapshotDayToHistory(st) {
    if (!st || !st.dayKey || !/^\d{4}-\d{2}-\d{2}$/.test(st.dayKey)) return;
    if (!st.dayHistory || typeof st.dayHistory !== 'object') st.dayHistory = {};
    const tel = st.dayKey === localDayKey() ? getTodayTelemetryTotals() : null;
    const activeSec = Math.round(Math.max(Number(st.backendActiveFloorSec) || 0, tel ? tel.prodSec : 0));
    const screenSec = tel && tel.trackedSec >= 60
      ? Math.round(Math.max(tel.trackedSec, activeSec + tel.driftSec))
      : Math.round(Math.max(Number(st.dayScreenSec) || 0, activeSec));
    const offScreenSec = Math.round(Math.max(Number(st.dayOffScreenSec) || 0, Number(st.backendAwayFloorSec) || 0, tel ? (tel.td.awaySec || 0) + (tel.td.breakSec || 0) : 0));
    if (screenSec > 0 || activeSec > 0 || offScreenSec > 0) {
      st.dayHistory[st.dayKey] = {
        screenSec,
        offScreenSec,
        activeSec,
        breaks: Math.max(0, Number(st.dayBreaks) || 0),
      };
    }
    const keys = Object.keys(st.dayHistory).sort();
    while (keys.length > 60) {
      delete st.dayHistory[keys.shift()];
    }
  }

  function formatDurationShort(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const totalMin = Math.floor(s / 60);
    if (totalMin < 60) return `${totalMin}m`;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }

  function loadWorkState() {
    const today = localDayKey();
    const fallback = {
      dayKey: today,
      mode: 'idle', // 'idle' | 'working' | 'break'
      waveStartedAtMs: null,
      wavePausedOffsetMs: 0,
      wavePausedSinceMs: null,
      wavePauseReason: '',
      breakStartedAtMs: null,
      breakEndsAtMs: null,
      devPausedAtMs: null,
      breakTotalSec: 300,
      breakBankedSec: 0,
      lastWaveSec: 0,
      dayBankedSec: 0,
      dayWaves: 0,
      dayScreenSec: 0,
      dayOffScreenSec: 0,
      dayBreaks: 0,
      dayBreakSec: 0,
      totalBreaks: 0,
      totalBreakSec: 0,
      lastBreakAtMs: 0,
      backendActiveFloorSec: 0,
      backendAwayFloorSec: 0,
      ledgerSchemaVer: 2,
      dayHistory: {},
    };
    try {
      const raw = JSON.parse(localStorage.getItem(WORK_WAVE_KEY));
      if (!raw || typeof raw !== 'object') return fallback;
      const st = { ...fallback, ...raw, dayHistory: raw.dayHistory && typeof raw.dayHistory === 'object' ? { ...raw.dayHistory } : {} };
      const now = st.devPausedAtMs || Date.now();
      // One-time v2 self-heal: clear phantom banked wave hours (old bug credited +75m on abandoned/rolled-over waves)
      if (Number(raw.ledgerSchemaVer || 0) < 2) {
        st.ledgerSchemaVer = 2;
        st.dayBankedSec = 0;
        st.backendActiveFloorSec = 0;
        if (st.dayKey === today) {
          st.dayScreenSec = 0;
          if (st.dayHistory[today]) delete st.dayHistory[today];
        }
      }
      if (st.dayKey !== today) {
        snapshotDayToHistory(st);
        st.dayKey = today;
        st.mode = 'idle';
        st.waveStartedAtMs = null;
        st.wavePausedOffsetMs = 0;
        st.wavePausedSinceMs = null;
        st.wavePauseReason = '';
        st.breakStartedAtMs = null;
        st.breakEndsAtMs = null;
        st.breakBankedSec = 0;
        st.dayBankedSec = 0;
        st.dayWaves = 0;
        st.dayScreenSec = 0;
        st.dayOffScreenSec = 0;
        st.dayBreaks = 0;
        st.dayBreakSec = 0;
        st.backendActiveFloorSec = 0;
        st.backendAwayFloorSec = 0;
      }
      // Clear stale or closed-tab working wave so opening Study-OS fresh NEVER auto-starts a 75m session!
      if (!st.devPausedAtMs && st.mode === 'working' && st.waveStartedAtMs) {
        let sameWorkTab = false;
        try { sameWorkTab = sessionStorage.getItem(WORK_TAB_KEY) === '1'; } catch {}
        const lastSeen = Number(st.lastSavedAtMs || st.waveStartedAtMs || 0);
        const staleGapMs = Math.max(0, now - lastSeen);
        const isStaleSession =
          (!sameWorkTab && staleGapMs > 120_000) ||
          staleGapMs > 600_000 ||
          (now - st.waveStartedAtMs > (WORK_CAP_SEC + 5400) * 1000);
        if (isStaleSession) {
          const pausedMs =
            (Number(st.wavePausedOffsetMs) || 0) +
            (st.wavePausedSinceMs ? Math.max(0, lastSeen - st.wavePausedSinceMs) : 0);
          const priorElapsed = Math.min(
            WORK_CAP_SEC,
            Math.max(0, Math.floor((lastSeen - st.waveStartedAtMs - pausedMs) / 1000))
          );
          if (priorElapsed >= 60) {
            st.dayBankedSec = (Number(st.dayBankedSec) || 0) + priorElapsed;
            st.dayWaves = (Number(st.dayWaves) || 0) + 1;
            st.lastWaveSec = priorElapsed;
          }
          st.mode = 'idle';
          st.waveStartedAtMs = null;
          st.wavePausedOffsetMs = 0;
          st.wavePausedSinceMs = null;
          st.wavePauseReason = '';
        }
      }
      if (st.mode === 'break' && st.breakEndsAtMs && now - st.breakEndsAtMs > 3600 * 1000) {
        const cap = Math.max(0, Number(st.breakTotalSec) || 300);
        const already = Math.max(0, Number(st.breakBankedSec) || 0);
        const delta = Math.max(0, cap - already);
        st.totalBreakSec = (Number(st.totalBreakSec) || 0) + delta;
        st.mode = 'idle';
        st.breakStartedAtMs = null;
        st.breakEndsAtMs = null;
        st.breakBankedSec = 0;
      }
      // Never leave a working session stuck in a non-manual focus auto-pause
      if (!st.devPausedAtMs && st.mode === 'working' && st.wavePausedSinceMs && st.wavePauseReason !== 'manual') {
        st.wavePausedOffsetMs = (Number(st.wavePausedOffsetMs) || 0) + Math.max(0, now - st.wavePausedSinceMs);
        st.wavePausedSinceMs = null;
        st.wavePauseReason = '';
      }
      return st;
    } catch {
      return fallback;
    }
  }

  // Personal Dev Mode (Admin / Local Sandbox: freezes scores, break timer, drafts & cloud sync)
  const DEV_MODE_KEY = 'study-os-dev-mode-v1';
  let devModeActive = false;
  try {
    const devParam = new URLSearchParams(location.search).get('dev');
    if (devParam === '1') sessionStorage.setItem(DEV_MODE_KEY, '1');
    else if (devParam === '0') sessionStorage.removeItem(DEV_MODE_KEY);
    devModeActive = sessionStorage.getItem(DEV_MODE_KEY) === '1';
  } catch {}

  function isLocalHost() {
    try {
      return ['localhost', '127.0.0.1', '::1'].includes(location.hostname);
    } catch {
      return false;
    }
  }

  const devMode = {
    isActive() {
      return devModeActive;
    },
    isAllowed() {
      if (devModeActive) return true;
      if (window.StudyCommunity?.isAdmin?.()) return true;
      if (window.StudyApp?.isStaticMode?.() === false) return true;
      if (document.documentElement.dataset.studyMode !== 'web' && isLocalHost()) return true;
      return false;
    },
    syncUi() {
      document.body.classList.toggle('dev-mode-active', devModeActive);
      document.getElementById('settings-dev-mode-row').hidden = !this.isAllowed();
      document.getElementById('settings-dev-mode-toggle').checked = devModeActive;
    },
    setActive(enabled) {
      const next = Boolean(enabled);
      if (next === devModeActive) {
        this.syncUi();
        return;
      }
      if (next && !this.isAllowed()) return;
      if (window.StudyRunner?.isSaving?.()) {
        this.syncUi();
        toast(tr('Wait for the current answer or session to finish saving.', 'Vent til gjeldende svar eller økt er ferdig lagret.'));
        return;
      }
      if (next) {
        window.StudyApp?.flushPendingDrafts?.();
        freezeDevClocks();
      }
      devModeActive = next;
      try {
        if (next) sessionStorage.setItem(DEV_MODE_KEY, '1');
        else sessionStorage.removeItem(DEV_MODE_KEY);
      } catch {}
      if (!next) {
        resumeDevClocks();
      } else {
        document.getElementById('break-modal')?.close?.();
      }
      window.StudyRunner?.onDevModeChange?.(next);
      renderWorkClockDom();
      window.StudyApp?.onDevModeChange?.(next);
      toast(
        next
          ? tr('Dev Mode ON · Study timers and tracking paused.', 'Utviklermodus PÅ · Studietidtakere og sporing er pauset.')
          : tr('Dev Mode OFF · Real progress & timers restored.', 'Utviklermodus AV · Ekte fremgang og tidtakere gjenopprettet.')
      );
    },
    toggle() {
      this.setActive(!devModeActive);
      return devModeActive;
    },
  };

  let telemetryLedger = null;
  let workState = loadWorkState();
  let expiredBreakShown = null;
  let lastEveningAccess = false;
  let lastScreenTickMs = Date.now();
  let lastScreenSaveMs = 0;

  // ---------------------------------------------------------------------------
  // TIER 1 VERIFIABLE TELEMETRY LEDGER (Multi-Tab Leader Lock + 5m Oslo Buckets + Device Rollup)
  // ---------------------------------------------------------------------------
  const DEVICE_ID_KEY = 'study-os-device-id-v1';
  const TELEMETRY_LEDGER_KEY = 'study-os-telemetry-ledger-v1';
  const LEADER_LEASE_KEY = 'study-os-leader-lease-v1';
  const TAB_ID = `tab_${Math.random().toString(36).slice(2, 10)}`;
  const AFK_IDLE_THRESHOLD_MS = 180_000; // 3 minutes without interaction when not in Paper/IDE mode
  let lastUserInteractionMs = Date.now();
  let paperModeActive = false;
  let lastTelemetrySaveMs = 0;

  const deviceId = (() => {
    try {
      let existing = localStorage.getItem(DEVICE_ID_KEY);
      if (existing && /^dev_[a-z0-9]{6,16}$/.test(existing)) return existing;
      const ua = /iphone|ipad|android/i.test(navigator.userAgent || '') ? 'm' : 'd';
      existing = `dev_${ua}${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
      localStorage.setItem(DEVICE_ID_KEY, existing);
      return existing;
    } catch {
      return `dev_ephem${Math.random().toString(36).slice(2, 7)}`;
    }
  })();

  const osloBucketFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Oslo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

  function currentOslo5mBucketKey(now = Date.now()) {
    try {
      const parts = osloBucketFmt.formatToParts(new Date(now));
      const get = (t) => parts.find((p) => p.type === t)?.value || '00';
      const minNum = Math.floor(Number(get('minute')) / 5) * 5;
      return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${String(minNum).padStart(2, '0')}`;
    } catch {
      return new Date(now).toISOString().slice(0, 16);
    }
  }

  function emptyDayTelemetry() {
    return {
      solvingSec: 0,
      readingSec: 0,
      appBrowseSec: 0,
      afkIdleSec: 0,
      awaySec: 0,
      breakSec: 0,
      extStudySec: 0,
      extDistractSec: 0,
      extOtherSec: 0,
      courseSec: {},
    };
  }

  function loadTelemetryLedger() {
    try {
      const raw = JSON.parse(localStorage.getItem(TELEMETRY_LEDGER_KEY) || '{}');
      return {
        version: 1,
        byDevice: raw.byDevice && typeof raw.byDevice === 'object' ? raw.byDevice : {},
        buckets: raw.buckets && typeof raw.buckets === 'object' ? raw.buckets : {},
      };
    } catch {
      return { version: 1, byDevice: {}, buckets: {} };
    }
  }

  telemetryLedger = loadTelemetryLedger();

  function saveTelemetryLedger() {
    if (devModeActive) return;
    try {
      // Prune 5m buckets to rolling 48h (576 buckets) & daily rollups to 60 days per device
      const bKeys = Object.keys(telemetryLedger.buckets).sort();
      while (bKeys.length > 576) delete telemetryLedger.buckets[bKeys.shift()];
      for (const dev of Object.keys(telemetryLedger.byDevice)) {
        const dMap = telemetryLedger.byDevice[dev];
        if (!dMap || typeof dMap !== 'object') continue;
        const dKeys = Object.keys(dMap).sort();
        while (dKeys.length > 60) delete dMap[dKeys.shift()];
      }
      localStorage.setItem(TELEMETRY_LEDGER_KEY, JSON.stringify(telemetryLedger));
      lastTelemetrySaveMs = Date.now();
    } catch {}
  }

  // Multi-tab Leader Election (BroadcastChannel + localStorage lease) so open tabs never double-count
  let leaderChan = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      leaderChan = new BroadcastChannel('study-os-telemetry-leader-v1');
    }
  } catch {}

  let cachedLeaderState = { isLeader: true, checkedAt: 0, focused: false };

  function claimOrVerifyLeader(now = Date.now()) {
    try {
      const focused = !document.hidden && document.hasFocus();
      // Throttle synchronous localStorage parse+write to every 3s unless focus state changed
      if (now - cachedLeaderState.checkedAt < 3000 && cachedLeaderState.focused === focused) {
        return cachedLeaderState.isLeader;
      }
      const raw = JSON.parse(localStorage.getItem(LEADER_LEASE_KEY) || 'null');
      const expired = !raw || !raw.tabId || now - Number(raw.ts || 0) > 6500;
      if (raw?.tabId === TAB_ID || expired || (focused && !raw?.focused)) {
        localStorage.setItem(LEADER_LEASE_KEY, JSON.stringify({ tabId: TAB_ID, ts: now, focused }));
        cachedLeaderState = { isLeader: true, checkedAt: now, focused };
        return true;
      }
      cachedLeaderState = { isLeader: false, checkedAt: now, focused };
      return false;
    } catch {
      return true;
    }
  }

  window.addEventListener('beforeunload', () => {
    try {
      const raw = JSON.parse(localStorage.getItem(LEADER_LEASE_KEY) || 'null');
      if (raw?.tabId === TAB_ID) localStorage.removeItem(LEADER_LEASE_KEY);
      saveTelemetryLedger();
    } catch {}
  });

  // Track real human input passively (throttled) to distinguish genuine reading/solving vs AFK idle
  let lastTouchStamp = 0;
  const markUserActivity = () => {
    const now = Date.now();
    if (now - lastTouchStamp < 1000) return;
    lastTouchStamp = now;
    lastUserInteractionMs = now;
  };
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach((evName) => {
    window.addEventListener(evName, markUserActivity, { passive: true, capture: true });
  });

  // Ingest opt-in Tier 2 Chrome Extension category telemetry (Study / Distract / Other)
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const msg = event.data;
    if (msg?.type !== 'STUDY_OS_EXT_TELEMETRY' || !msg.daily || typeof msg.daily !== 'object') return;
    if (devModeActive) return;
    if (!telemetryLedger.byDevice[deviceId]) telemetryLedger.byDevice[deviceId] = {};
    let updated = false;
    for (const [dayKey, vals] of Object.entries(msg.daily)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey) || !vals || typeof vals !== 'object') continue;
      const cur = telemetryLedger.byDevice[deviceId][dayKey] || emptyDayTelemetry();
      const nStudy = Math.min(86400, Math.max(Number(cur.extStudySec) || 0, Math.round(Number(vals.studySec) || 0)));
      const nDist = Math.min(86400, Math.max(Number(cur.extDistractSec) || 0, Math.round(Number(vals.distractSec) || 0)));
      const nOther = Math.min(86400, Math.max(Number(cur.extOtherSec) || 0, Math.round(Number(vals.otherSec) || 0)));
      if (nStudy !== cur.extStudySec || nDist !== cur.extDistractSec || nOther !== cur.extOtherSec) {
        cur.extStudySec = nStudy;
        cur.extDistractSec = nDist;
        cur.extOtherSec = nOther;
        telemetryLedger.byDevice[deviceId][dayKey] = cur;
        updated = true;
      }
    }
    if (updated) saveTelemetryLedger();
  });

  function classifyTelemetryState(now = Date.now()) {
    if (workState.mode === 'break') return { state: 'breakSec', courseId: '' };
    const inRunner = !document.getElementById('view-runner')?.hidden;
    const activeCourseId = inRunner ? (window.StudyRunner?.getActiveCourseId?.() || '') : '';
    const ideExempt = Boolean(window.StudyRunner?.isIdeCodingFocusExempt?.());
    const docVisible = !document.hidden;
    const docFocused = docVisible && (document.hasFocus() || document.activeElement?.tagName === 'IFRAME');

    if (ideExempt || (paperModeActive && (inRunner || workState.mode === 'working'))) {
      return { state: 'solvingSec', courseId: activeCourseId };
    }
    if (!docFocused) {
      const deskCat = window.StudyDesktopControl?.getLiveStudyCategory?.() || '';
      if (deskCat === 'deep_study') return { state: 'solvingSec', courseId: activeCourseId };
      if (deskCat === 'reading_notes') return { state: 'readingSec', courseId: '' };
      return workState.mode === 'working' ? { state: 'awaySec', courseId: '' } : { state: '', courseId: '' };
    }
    if (now - lastUserInteractionMs >= AFK_IDLE_THRESHOLD_MS) {
      return { state: 'afkIdleSec', courseId: '' };
    }
    if (inRunner) {
      return { state: 'solvingSec', courseId: activeCourseId };
    }
    const inNotes = !document.getElementById('view-references')?.hidden
      || Boolean(document.getElementById('ref-drawer') && !document.getElementById('ref-drawer').hidden);
    if (inNotes) {
      return { state: 'readingSec', courseId: '' };
    }
    return { state: 'appBrowseSec', courseId: '' };
  }

  function recordTelemetryTick(dtSec, now = Date.now()) {
    if (dtSec <= 0 || dtSec > 60 || devModeActive) return;
    const { state, courseId } = classifyTelemetryState(now);
    if (!state) return;
    const todayKey = localDayKey(now);
    if (!telemetryLedger.byDevice[deviceId]) telemetryLedger.byDevice[deviceId] = {};
    const dayEntry = telemetryLedger.byDevice[deviceId][todayKey] || emptyDayTelemetry();
    dayEntry[state] = Math.min(86400, (Number(dayEntry[state]) || 0) + dtSec);
    if (state === 'solvingSec' && courseId) {
      if (!dayEntry.courseSec || typeof dayEntry.courseSec !== 'object') dayEntry.courseSec = {};
      dayEntry.courseSec[courseId] = Math.min(86400, (Number(dayEntry.courseSec[courseId]) || 0) + dtSec);
    }
    telemetryLedger.byDevice[deviceId][todayKey] = dayEntry;

    // Immutable 5-minute Oslo bucket log
    const bKey = currentOslo5mBucketKey(now);
    const bEntry = telemetryLedger.buckets[bKey] || { s: 0, r: 0, a: 0, i: 0, w: 0, b: 0 };
    const shortMap = { solvingSec: 's', readingSec: 'r', appBrowseSec: 'a', afkIdleSec: 'i', awaySec: 'w', breakSec: 'b' };
    const bk = shortMap[state];
    if (bk) bEntry[bk] = Math.min(300, Math.round(((Number(bEntry[bk]) || 0) + dtSec) * 10) / 10);
    telemetryLedger.buckets[bKey] = bEntry;
  }

  function aggregateTelemetryByDay() {
    const out = {};
    for (const dMap of Object.values(telemetryLedger.byDevice || {})) {
      if (!dMap || typeof dMap !== 'object') continue;
      for (const [dayKey, entry] of Object.entries(dMap)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey) || !entry || typeof entry !== 'object') continue;
        const acc = out[dayKey] || emptyDayTelemetry();
        acc.solvingSec += Math.round(Number(entry.solvingSec) || 0);
        acc.readingSec += Math.round(Number(entry.readingSec) || 0);
        acc.appBrowseSec += Math.round(Number(entry.appBrowseSec) || 0);
        acc.afkIdleSec += Math.round(Number(entry.afkIdleSec) || 0);
        acc.awaySec += Math.round(Number(entry.awaySec) || 0);
        acc.breakSec += Math.round(Number(entry.breakSec) || 0);
        // Extension browser-wide totals are broadcast to every Study-OS origin on the same browser;
        // deduplicate with Math.max across origins instead of summing so Desktop + Web never multiply them.
        acc.extStudySec = Math.max(acc.extStudySec, Math.round(Number(entry.extStudySec) || 0));
        acc.extDistractSec = Math.max(acc.extDistractSec, Math.round(Number(entry.extDistractSec) || 0));
        acc.extOtherSec = Math.max(acc.extOtherSec, Math.round(Number(entry.extOtherSec) || 0));
        if (entry.courseSec && typeof entry.courseSec === 'object') {
          for (const [cid, sec] of Object.entries(entry.courseSec)) {
            acc.courseSec[cid] = (acc.courseSec[cid] || 0) + Math.round(Number(sec) || 0);
          }
        }
        out[dayKey] = acc;
      }
    }
    return out;
  }

  function saveWorkState(allowDevPause = false) {
    if (devModeActive && !allowDevPause) return;
    try {
      const now = Date.now();
      workState.lastSavedAtMs = now;
      snapshotDayToHistory(workState);
      localStorage.setItem(WORK_WAVE_KEY, JSON.stringify(workState));
      lastScreenSaveMs = now;
    } catch {}
  }

  function freezeDevClocks(now = Date.now()) {
    if (workState.devPausedAtMs) return;
    settleActiveBreak(now);
    workState.devPausedAtMs = now;
    saveWorkState(true);
  }

  function resumeDevClocks(now = Date.now()) {
    if (!workState.devPausedAtMs) return;
    const pausedMs = Math.max(0, now - workState.devPausedAtMs);
    for (const field of ['waveStartedAtMs', 'wavePausedSinceMs', 'breakStartedAtMs', 'breakEndsAtMs']) {
      if (workState[field]) workState[field] += pausedMs;
    }
    workState.devPausedAtMs = null;
    lastScreenTickMs = now;
    saveWorkState();
  }

  function settleActiveBreak(now = Date.now()) {
    if (workState.mode !== 'break' || !workState.breakStartedAtMs) return;
    const elapsed = Math.max(0, Math.floor((now - workState.breakStartedAtMs) / 1000));
    const cap = Math.max(60, Number(workState.breakTotalSec) || 300);
    const capped = Math.min(elapsed, cap);
    if (capped >= 30 && !workState.breakCounted) {
      workState.totalBreaks = (Number(workState.totalBreaks) || 0) + 1;
      workState.dayBreaks = (Number(workState.dayBreaks) || 0) + 1;
      workState.lastBreakAtMs = now;
      workState.breakCounted = true;
      window.StudyCommunity?.queueStatsSync?.();
    }
    const already = Math.max(0, Number(workState.breakBankedSec) || 0);
    const delta = Math.max(0, capped - already);
    if (delta > 0) {
      workState.totalBreakSec = (Number(workState.totalBreakSec) || 0) + delta;
      workState.dayBreakSec = (Number(workState.dayBreakSec) || 0) + delta;
      workState.breakBankedSec = already + delta;
    }
  }

  function computeBreakStats(now = Date.now()) {
    now = workState.devPausedAtMs || now;
    let extraSec = 0;
    let pendingCount = 0;
    if (workState.mode === 'break' && workState.breakStartedAtMs) {
      const elapsed = Math.max(0, Math.floor((now - workState.breakStartedAtMs) / 1000));
      const cap = Math.max(60, Number(workState.breakTotalSec) || 300);
      const capped = Math.min(elapsed, cap);
      extraSec = Math.max(0, capped - (Number(workState.breakBankedSec) || 0));
      if (capped >= 30 && !workState.breakCounted) pendingCount = 1;
    }
    const totalBreaks = Math.max(0, (Number(workState.totalBreaks) || 0) + pendingCount);
    const totalBreakSec = Math.max(0, (Number(workState.totalBreakSec) || 0) + extraSec);
    const dayBreaks = Math.max(0, (Number(workState.dayBreaks) || 0) + pendingCount);
    const dayBreakSec = Math.max(0, (Number(workState.dayBreakSec) || 0) + extraSec);
    return {
      totalBreaks,
      totalBreakMinutes: Math.round(totalBreakSec / 60),
      dayBreaks,
      dayBreakMinutes: Math.round(dayBreakSec / 60),
      avgBreakMinutes: totalBreaks ? Math.round((totalBreakSec / 60 / totalBreaks) * 10) / 10 : 0,
      lastBreakAtMs: Math.max(0, Number(workState.lastBreakAtMs) || 0),
    };
  }

  function getTodayTelemetryTotals() {
    if (!telemetryLedger) {
      const empty = emptyDayTelemetry();
      return { td: empty, prodSec: 0, driftSec: 0, trackedSec: 0 };
    }
    const byDay = aggregateTelemetryByDay();
    const td = byDay[localDayKey()] || emptyDayTelemetry();
    const prodSec = (td.solvingSec || 0) + (td.readingSec || 0) + (td.extStudySec || 0);
    const driftSec = (td.appBrowseSec || 0) + (td.afkIdleSec || 0) + (td.extDistractSec || 0);
    return { td, prodSec, driftSec, trackedSec: prodSec + driftSec };
  }

  function getVerifiedTodayActiveSec() {
    const { prodSec } = getTodayTelemetryTotals();
    return Math.round(Math.max(Number(workState.backendActiveFloorSec) || 0, prodSec));
  }

  function computeScreenStats(now = Date.now()) {
    const { td, prodSec, driftSec, trackedSec } = getTodayTelemetryTotals();
    const activeFloor = Math.max(Number(workState.backendActiveFloorSec) || 0, prodSec);
    const awayFloor = Math.max(Number(workState.backendAwayFloorSec) || 0, (td.awaySec || 0) + (td.breakSec || 0));
    const screenSec = trackedSec >= 60
      ? Math.round(Math.max(trackedSec, activeFloor + driftSec))
      : Math.round(Math.max(Number(workState.dayScreenSec) || 0, activeFloor));
    const offScreenSec = Math.round(Math.max(Number(workState.dayOffScreenSec) || 0, awayFloor));
    return {
      screenSec,
      offScreenSec,
      screenLabel: formatDurationShort(screenSec),
      offScreenLabel: formatDurationShort(offScreenSec),
    };
  }

  function currentWaveElapsedSec(now = Date.now()) {
    now = workState.devPausedAtMs || now;
    if (workState.mode !== 'working' || !workState.waveStartedAtMs) return 0;
    const pausedMs =
      (Number(workState.wavePausedOffsetMs) || 0) +
      (workState.wavePausedSinceMs ? Math.max(0, now - workState.wavePausedSinceMs) : 0);
    return Math.min(WORK_CAP_SEC, Math.max(0, Math.floor((now - workState.waveStartedAtMs - pausedMs) / 1000)));
  }

  function recommendedWaveBreakMin(elapsedSec = currentWaveElapsedSec()) {
    return Math.max(3, Math.min(15, Math.round(elapsedSec / 300)));
  }

  const osloClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Oslo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });

  function eveningBreakAccess(now = Date.now()) {
    const parts = osloClock.formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value || 0);
    const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    const mins = h * 60 + m;
    return mins >= 18 * 60 && mins < 22 * 60 + 30;
  }

  function renderBreakPerformanceHtml({
    current,
    rows = [],
    todayFocusMin = 0,
    todayBreakMin = 0,
    todayWaves = 1,
    benchmark = null,
  } = {}) {
    if (!current) return '';
    const prev = rows[1] || null;
    const accPct = (r) => (r && r.count > 0 ? Math.round((100 * r.score) / r.count) : null);
    const beatPctOf = (r) => (r && r.count > 0 ? Math.round((100 * Number(r.beatAi || 0)) / r.count) : null);
    const cleanPctOf = (r) => {
      if (!r || r.count <= 0) return null;
      const c = Number.isFinite(r.clean) ? r.clean : Math.max(0, r.count - Math.max(r.hints || 0, r.refs || 0));
      return Math.round((100 * c) / r.count);
    };
    const waveUpiOf = (r) => {
      if (!r || r.count <= 0) return null;
      const par = Number(r.parSec || 0);
      const act = Number(r.activeSec || 0);
      if (par <= 0 || act <= 0) return null;
      const accFrac = Math.max(0, Math.min(1, Number(r.score || 0) / r.count));
      const paceRatio = Math.max(0.25, Math.min(1.35, par / act));
      const cleanFrac = Math.max(0, Math.min(1, (cleanPctOf(r) ?? 100) / 100));
      return Math.round(Math.max(0, Math.min(135, 100 * (0.45 * accFrac + 0.35 * paceRatio + 0.20 * cleanFrac))));
    };

    const curAcc = accPct(current);
    const prevAcc = accPct(prev);
    const curUpi = waveUpiOf(current);
    const prevUpi = waveUpiOf(prev);
    const curBeat = Number(current.beatAi || 0);
    const curBeatPct = beatPctOf(current);
    const curCleanPct = cleanPctOf(current);
    const curHints = Number(current.hints || 0);
    const curRefs = Number(current.refs || 0);

    const b7 = benchmark?.last7 || {};
    const bToday = benchmark?.today || {};
    const bOverall = benchmark?.overall || {};
    const benchAcc = Number.isFinite(b7.accPct) ? b7.accPct : null;
    const benchBeat = Number.isFinite(b7.beatAiPct) ? b7.beatAiPct : null;
    const benchUpi = Number.isFinite(b7.upi) ? b7.upi : (Number.isFinite(bOverall.upi) ? bOverall.upi : null);
    const benchTag = b7.isFallbackOverall ? tr('all-time', 'totalt') : tr('7d', '7d');
    const dailyTargetMin = Math.max(60, Number(bToday.targetMin || 270));
    const effTodayFocusMin = todayFocusMin > 0 ? todayFocusMin : Math.max(0, Number(bToday.activeMin || 0));
    const targetPct = Math.min(100, Math.round((effTodayFocusMin / dailyTargetMin) * 100));

    const fmtDeltaPill = (diff, suffix, unit = '%') => {
      if (diff == null || !Number.isFinite(diff)) return '';
      const cls = diff > 0 ? 'is-up' : diff < 0 ? 'is-down' : 'is-flat';
      const arrow = diff > 0 ? '↑' : diff < 0 ? '↓' : '•';
      const sign = diff > 0 ? '+' : '';
      return `<span class="break-delta ${cls}">${sign}${diff}${unit} ${arrow} ${esc(suffix)}</span>`;
    };

    const prevDeltaPill = curAcc != null && prevAcc != null
      ? fmtDeltaPill(curAcc - prevAcc, tr('vs prev', 'vs forrige'))
      : '';
    const benchAccDeltaPill = curAcc != null && benchAcc != null
      ? fmtDeltaPill(curAcc - benchAcc, `${tr('vs', 'vs')} ${benchTag} (${benchAcc}%)`)
      : '';
    const benchBeatDeltaPill = curBeatPct != null && benchBeat != null
      ? fmtDeltaPill(curBeatPct - benchBeat, `${tr('vs', 'vs')} ${benchTag} ${benchBeat}%`)
      : '';
    const waveUpiPill = curUpi != null
      ? (() => {
          const d7 = benchUpi != null ? curUpi - benchUpi : null;
          const cls = d7 != null ? (d7 >= 3 ? 'is-up' : d7 <= -5 ? 'is-down' : 'is-flat') : (curUpi >= 80 ? 'is-up' : curUpi >= 60 ? 'is-flat' : 'is-down');
          const vsStr = d7 != null ? ` (${d7 >= 0 ? '+' : ''}${d7} vs ${benchTag} ${benchUpi})` : (prevUpi != null ? ` (${curUpi - prevUpi >= 0 ? '+' : ''}${curUpi - prevUpi} vs prev)` : '');
          return `<span class="break-delta ${cls}" title="${esc(tr('Time- & closed-book-adjusted Wave UPI (45% acc + 35% speed vs par + 20% closed-book)', 'Tids- og hjelpemiddeljustert økt-UPI (45% nøyaktighet + 35% tempo mot par + 20% uten hjelp)'))}">UPI ${curUpi}${esc(vsStr)}</span>`;
        })()
      : '';

    // Verdict status badge (uses Time-Adjusted Wave UPI when speed + par data exist, so fast closed-book waves aren't penalized vs slow open-book waves!)
    let verdictText = tr('Focus block', 'Fokusøkt');
    let verdictCls = 'is-neutral';
    if (curUpi != null && benchUpi != null && curAcc != null && benchAcc != null) {
      const upiDiff = curUpi - benchUpi;
      const accDiff = curAcc - benchAcc;
      if (accDiff >= 5 && upiDiff >= 0) {
        verdictText = tr(`Above 7d avg · UPI ${curUpi}`, `Over 7d-snitt · UPI ${curUpi}`);
        verdictCls = 'is-up';
      } else if (upiDiff >= 5) {
        verdictText = tr(`Strong pace-adj. UPI ${curUpi}`, `Sterk tidsjustert UPI ${curUpi}`);
        verdictCls = 'is-up';
      } else if (accDiff >= 5) {
        verdictText = tr(`Above 7d avg · UPI ${curUpi}`, `Over 7d-snitt · UPI ${curUpi}`);
        verdictCls = 'is-steady';
      } else if (upiDiff <= -6 && accDiff <= -5) {
        verdictText = tr(`Below 7d baseline · UPI ${curUpi}`, `Under 7d-snitt · UPI ${curUpi}`);
        verdictCls = 'is-down';
      } else {
        verdictText = tr(`On 7d baseline · UPI ${curUpi}`, `På 7d-snitt · UPI ${curUpi}`);
        verdictCls = 'is-steady';
      }
    } else if (curAcc != null && benchAcc != null) {
      const diff = curAcc - benchAcc;
      if (diff >= 5) {
        verdictText = tr('Above 7d avg', 'Over 7d-snitt');
        verdictCls = 'is-up';
      } else if (diff <= -5) {
        verdictText = tr('Below 7d baseline', 'Under 7d-snitt');
        verdictCls = 'is-down';
      } else {
        verdictText = tr('On 7d baseline', 'På 7d-snitt');
        verdictCls = 'is-steady';
      }
    } else if (curAcc != null) {
      verdictText = curAcc >= 80 ? tr('Strong wave', 'Sterk økt') : curAcc >= 60 ? tr('Solid wave', 'Solid økt') : tr('Needs review', 'Trenger rep.');
      verdictCls = curAcc >= 80 ? 'is-up' : curAcc >= 60 ? 'is-steady' : 'is-down';
    }

    // SVG Accuracy Ring Gauge (r=32 inside 78x78 box -> 58px clear inner diameter so "100%" has crisp padding)
    const ringR = 32;
    const ringCirc = 2 * Math.PI * ringR;
    const ringVal = curAcc != null ? Math.max(0, Math.min(100, curAcc)) : 0;
    const ringOffset = ringCirc * (1 - ringVal / 100);
    const ringTone = curAcc == null ? 'is-empty' : curAcc >= 80 ? 'is-good' : curAcc >= 60 ? 'is-warn' : 'is-bad';
    let benchNotchSvg = '';
    if (benchAcc != null) {
      const angleRad = (benchAcc / 100) * 2 * Math.PI;
      const x1 = (39 + (ringR - 4.2) * Math.cos(angleRad)).toFixed(1);
      const y1 = (39 + (ringR - 4.2) * Math.sin(angleRad)).toFixed(1);
      const x2 = (39 + (ringR + 4.2) * Math.cos(angleRad)).toFixed(1);
      const y2 = (39 + (ringR + 4.2) * Math.sin(angleRad)).toFixed(1);
      benchNotchSvg = `<line class="break-ring-bench-tick" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><title>${esc(`${benchTag} avg: ${benchAcc}%`)}</title></line>`;
    }

    const correctEst = current.count > 0 ? Math.round((Number(current.score || 0)) * 10) / 10 : 0;
    const gradedSub = current.count > 0
      ? `${Number.isInteger(correctEst) ? correctEst : correctEst.toFixed(1)}/${current.count} ${tr('graded', 'rettet')}`
      : tr('No graded items', 'Ingen rettede oppgaver');

    const beatBarPct = curBeatPct ?? 0;
    const cleanBarPct = curCleanPct ?? 0;
    const beatBenchTick = benchBeat != null
      ? `<span class="break-bullet-bench" style="left:${Math.max(2, Math.min(98, benchBeat))}%" title="${esc(`${benchTag} avg: ${benchBeat}%`)}"></span>`
      : '';
    const cleanMeta = current.count > 0
      ? `${curHints} ${tr('hints', 'hint')} · ${curRefs} ${tr('refs', 'ref')}`
      : tr('No aids logged', 'Ingen hjelpemidler');

    // Pace / per-question speed insight
    let paceSub = `${current.count} ${tr('items', 'oppg.')}`;
    if (current.count > 0) {
      const avgSecPerQ = Number(current.activeSec || 0) > 0
        ? Math.round(Number(current.activeSec) / current.count)
        : Math.round(Number(current.seconds || 0) / current.count);
      if (Number(current.parSec || 0) > 0 && Number(current.activeSec || 0) > 0) {
        const deltaQ = Math.round((Number(current.activeSec) - Number(current.parSec)) / current.count);
        paceSub = `${clockSec(avgSecPerQ)}/Q (${deltaQ <= 0 ? `${deltaQ}s` : `+${deltaQ}s`} par)`;
      } else if (avgSecPerQ > 0) {
        paceSub = `${clockSec(avgSecPerQ)}/Q ${tr('avg', 'snitt')}`;
      }
    }

    const ratioLbl = todayBreakMin > 0
      ? `${(effTodayFocusMin / todayBreakMin).toFixed(1)}:1`
      : `${effTodayFocusMin}m / 0m`;
    const ratioSub = benchUpi != null
      ? `${benchTag} UPI ${benchUpi}${bOverall.streakDays > 0 ? ` · ${bOverall.streakDays}d` : ''}`
      : (bOverall.streakDays > 0 ? `${bOverall.streakDays}d ${tr('streak', 'rekke')}` : `${todayWaves} ${todayWaves === 1 ? tr('wave', 'økt') : tr('waves', 'økter')}`);

    // Multi-wave SVG accuracy & time-adjusted UPI trajectory sparkline (oldest -> newest) + 7d horizontal benchmark line
    const gradedSeries = rows.slice(0, 8).reverse().filter((r) => r.count > 0);
    let trendSvgHtml = '';
    if (gradedSeries.length >= 2) {
      const W = 472;
      const H = 74;
      const padX = 28;
      const padTop = 18;
      const padBot = 16;
      const plotW = W - padX * 2;
      const plotH = H - padTop - padBot;
      const allVals = [];
      gradedSeries.forEach((r) => {
        const pct = accPct(r);
        if (pct != null) allVals.push(pct);
        const upi = waveUpiOf(r);
        if (upi != null) allVals.push(Math.min(100, upi));
      });
      if (benchAcc != null) allVals.push(benchAcc);
      const minPlot = allVals.length ? Math.min(...allVals) : 0;
      const yMin = minPlot >= 50 ? Math.max(0, Math.min(40, Math.floor((minPlot - 10) / 10) * 10)) : 0;
      const ySpan = Math.max(20, 100 - yMin);
      const valToY = (v) => padTop + ((100 - Math.max(yMin, Math.min(100, v))) / ySpan) * plotH;
      const pts = gradedSeries.map((r, i) => {
        const pct = accPct(r) ?? 0;
        const upi = waveUpiOf(r);
        const x = padX + (gradedSeries.length === 1 ? plotW / 2 : (i / (gradedSeries.length - 1)) * plotW);
        const y = valToY(pct);
        const upiY = upi != null ? valToY(Math.min(100, upi)) : null;
        return { x, y, pct, upi, upiY, r, isLatest: i === gradedSeries.length - 1 };
      });
      const polyPts = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      const areaPts = `${pts[0].x.toFixed(1)},${(H - padBot).toFixed(1)} ${polyPts} ${pts[pts.length - 1].x.toFixed(1)},${(H - padBot).toFixed(1)}`;
      const upiPtsArr = pts.filter((p) => p.upiY != null);
      const upiLineSvg = upiPtsArr.length >= 2
        ? `<polyline class="break-spark-upi-line" points="${upiPtsArr.map((p) => `${p.x.toFixed(1)},${p.upiY.toFixed(1)}`).join(' ')}" />`
          + upiPtsArr.map((p) => `<circle class="break-spark-upi-dot" cx="${p.x.toFixed(1)}" cy="${p.upiY.toFixed(1)}" r="2.6"><title>${esc(`Time-adj. UPI ${p.upi}`)}</title></circle>`).join('')
        : '';
      let benchLineSvg = '';
      if (benchAcc != null) {
        const by = valToY(benchAcc).toFixed(1);
        benchLineSvg = `<line class="break-spark-bench" x1="${padX}" y1="${by}" x2="${W - padX}" y2="${by}" />`;
      }
      const dotsSvg = pts.map((p) => {
        const lbl = p.isLatest ? tr('This wave', 'Denne økten') : new Date(p.r.end).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        const tip = `${lbl}: ${p.pct}%${p.upi != null ? ` · UPI ${p.upi}` : ''} (n=${p.r.count} · ${clockSec(p.r.seconds)})`;
        const sampleR = Math.min(5.0, (p.isLatest ? 3.8 : 2.6) + Math.min(1.2, Math.log2(Math.max(1, p.r.count)) * 0.4));
        return `<circle class="break-spark-dot${p.isLatest ? ' is-latest' : ''}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${sampleR.toFixed(1)}"><title>${esc(tip)}</title></circle>`;
      }).join('');
      const firstPt = pts[0];
      const lastPt = pts[pts.length - 1];
      const firstBlockedAbove = firstPt.upiY != null && firstPt.upiY < firstPt.y && (firstPt.y - firstPt.upiY) < 22;
      const firstLblY = (firstPt.pct <= yMin + 18 || firstBlockedAbove) ? Math.min(H - 2, firstPt.y + 13.5) : Math.max(10, firstPt.y - 8);
      let lastLabelsSvg = '';
      if (lastPt.upiY != null && upiPtsArr.length >= 2 && Math.abs(lastPt.y - lastPt.upiY) >= 5) {
        if (lastPt.upiY < lastPt.y) {
          // UPI sits above Accuracy -> put UPI label above indigo dot, Accuracy label below green dot
          const upiLblY = Math.max(10, lastPt.upiY - 7);
          const accLblY = Math.min(H - 2, lastPt.y + 13.5);
          lastLabelsSvg = `
            <text class="break-spark-val is-upi" x="${lastPt.x.toFixed(1)}" y="${upiLblY.toFixed(1)}" text-anchor="middle">${lastPt.upi}</text>
            <text class="break-spark-val is-latest" x="${lastPt.x.toFixed(1)}" y="${accLblY.toFixed(1)}" text-anchor="middle">${lastPt.pct}%</text>
          `;
        } else {
          // Accuracy sits above UPI -> put Accuracy label above green dot, UPI label below indigo dot
          const accLblY = Math.max(10, lastPt.y - 8);
          const upiLblY = Math.min(H - 2, lastPt.upiY + 13.5);
          lastLabelsSvg = `
            <text class="break-spark-val is-latest" x="${lastPt.x.toFixed(1)}" y="${accLblY.toFixed(1)}" text-anchor="middle">${lastPt.pct}%</text>
            <text class="break-spark-val is-upi" x="${lastPt.x.toFixed(1)}" y="${upiLblY.toFixed(1)}" text-anchor="middle">${lastPt.upi}</text>
          `;
        }
      } else {
        const lastLblY = lastPt.pct <= yMin + 18 ? Math.min(H - 2, lastPt.y + 13.5) : Math.max(10, lastPt.y - 8);
        lastLabelsSvg = `<text class="break-spark-val is-latest" x="${lastPt.x.toFixed(1)}" y="${lastLblY.toFixed(1)}" text-anchor="middle">${lastPt.pct}%</text>`;
      }
      const labelsSvg = `
        <text class="break-spark-val" x="${firstPt.x.toFixed(1)}" y="${firstLblY.toFixed(1)}" text-anchor="middle">${firstPt.pct}%</text>
        ${lastLabelsSvg}
      `;
      const legendHtml = upiPtsArr.length >= 2
        ? ` <span class="break-spark-legend is-acc"><i class="is-acc"></i>${tr('Acc', 'Nøy.')}</span><span class="break-spark-legend"><i class="is-upi"></i>UPI</span>`
        : '';
      trendSvgHtml = `
        <div class="break-trend-card">
          <div class="break-trend-head">
            <span>${tr('Wave trajectory', 'Utvikling per økt')} (${gradedSeries.length})${legendHtml}</span>
            ${benchAcc != null ? `<span class="break-trend-bench-lbl">${esc(`${benchTag} avg ${benchAcc}%`)}</span>` : ''}
          </div>
          <svg class="break-spark-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(tr('Accuracy and time-adjusted UPI trend across recent study waves', 'Nøyaktighets- og tidsjustert UPI-trend over siste økter'))}">
            <polygon class="break-spark-area" points="${areaPts}" />
            ${benchLineSvg}
            ${upiLineSvg}
            <polyline class="break-spark-line" points="${polyPts}" />
            ${dotsSvg}
            ${labelsSvg}
          </svg>
        </div>
      `;
    }

    const fmtRow = (r, label, rowCls = '') => {
      const a = accPct(r);
      const u = waveUpiOf(r);
      const b = r.count > 0 ? `${Number(r.beatAi || 0)}/${r.count}` : '—';
      const cl = cleanPctOf(r);
      return `<tr${rowCls ? ` class="${rowCls}"` : ''}><th scope="row">${esc(label)}</th><td>${esc(clockSec(r.seconds))}</td><td>${r.count}</td><td>${a != null ? `${a}%` : '—'}</td><td>${u != null ? u : '—'}</td><td>${esc(b)}</td><td>${cl != null ? `${cl}%` : '—'}</td><td>${r.hints || 0}/${r.refs || 0}</td></tr>`;
    };
    const benchRowHtml = benchAcc != null
      ? `<tr class="break-bench-row"><th scope="row">${esc(`${benchTag} ${tr('benchmark', 'snitt')}`)}</th><td>${b7.avgDailyMinutes ? `${b7.avgDailyMinutes}m/d` : '—'}</td><td>${b7.count || '—'}</td><td>${benchAcc}%</td><td>${benchUpi != null ? benchUpi : '—'}</td><td>${benchBeat != null ? `${benchBeat}%` : '—'}</td><td>—</td><td>—</td></tr>`
      : '';
    const tableHtml = (tbody) => `<div class="break-table-wrap"><table><thead><tr><th>${tr('Session', 'Økt')}</th><th>${tr('Focus', 'Fokus')}</th><th>${tr('Qs', 'Oppg.')}</th><th>${tr('Acc', 'Nøy.')}</th><th title="${esc(tr('Time- & closed-book-adjusted score', 'Tids- og hjelpemiddeljustert skår'))}">UPI</th><th>${tr('Beat AI', 'Slo KI')}</th><th>${tr('Clean', 'Uten hj.')}</th><th>${tr('H/R', 'H/R')}</th></tr></thead><tbody>${tbody}</tbody></table></div>`;
    const compareBody = rows.length > 1 || benchAcc != null
      ? tableHtml(
          fmtRow(current, tr('This wave', 'Denne økten'), 'is-current-wave')
          + benchRowHtml
          + rows.slice(1).map((r) => fmtRow(r, new Date(r.end).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))).join('')
        )
      : `<small class="muted">${tr('Previous waves will appear here after your next break.', 'Tidligere økter vises her etter neste pause.')}</small>`;

    const courseChip = current.courseCode
      ? `<span class="break-course-chip">${esc(current.courseCode)}</span>`
      : '';

    return `
      <div class="break-debrief-head">
        <div class="break-debrief-title-wrap">
          <span>${tr('Session Debrief', 'Øktoppsummering')} · ${tr('Wave', 'Økt')} #${todayWaves}</span>
          ${courseChip}
        </div>
        <span class="break-verdict-pill ${verdictCls}">${esc(verdictText)}</span>
      </div>

      <div class="break-hero-grid">
        <div class="break-ring-card">
          <div class="break-ring-wrap">
            <svg class="break-ring-svg ${ringTone}" viewBox="0 0 78 78" width="78" height="78" aria-hidden="true">
              <circle class="break-ring-track" cx="39" cy="39" r="${ringR}" />
              <circle class="break-ring-fill" cx="39" cy="39" r="${ringR}" stroke-dasharray="${ringCirc.toFixed(2)}" stroke-dashoffset="${ringOffset.toFixed(2)}" />
              ${benchNotchSvg}
            </svg>
            <div class="break-ring-center">
              <strong${curAcc != null && curAcc >= 100 ? ' class="is-three-digit"' : ''}>${curAcc != null ? `${curAcc}%` : '—'}</strong>
            </div>
          </div>
          <div class="break-ring-meta">
            <span class="break-metric-eyebrow">${tr('Accuracy', 'Nøyaktighet')}</span>
            <small class="break-metric-sub">${esc(gradedSub)}</small>
            <div class="break-delta-stack">
              ${prevDeltaPill}
              ${benchAccDeltaPill}
              ${waveUpiPill}
            </div>
          </div>
        </div>

        <div class="break-bullet-card">
          <div class="break-bullet-row">
            <div class="break-bullet-top">
              <span class="break-metric-eyebrow">${tr('Beat AI Pace', 'Slo KI-tempo')}</span>
              <strong>${current.count > 0 ? `${curBeat}/${current.count} (${curBeatPct}%)` : '—'}</strong>
            </div>
            <div class="break-bullet-track">
              <div class="break-bullet-fill is-beat" style="width:${beatBarPct}%"></div>
              ${beatBenchTick}
            </div>
            <div class="break-bullet-foot">
              ${benchBeatDeltaPill || `<small class="muted">${benchBeat != null ? `${esc(benchTag)} ${benchBeat}%` : tr('Speed vs AI par', 'Tempo mot KI-par')}</small>`}
            </div>
          </div>

          <div class="break-bullet-row">
            <div class="break-bullet-top">
              <span class="break-metric-eyebrow">${tr('Closed-Book', 'Uten hjelp')}</span>
              <strong>${curCleanPct != null ? `${curCleanPct}%` : '—'}</strong>
            </div>
            <div class="break-bullet-track">
              <div class="break-bullet-fill ${curCleanPct != null && curCleanPct < 100 ? 'is-aided' : 'is-clean'}" style="width:${cleanBarPct}%"></div>
            </div>
            <div class="break-bullet-foot">
              <small class="muted">${esc(cleanMeta)}</small>
            </div>
          </div>
        </div>
      </div>

      <div class="break-mini-strip">
        <div class="break-mini-card">
          <small>${tr('Focus Block', 'Fokusøkt')}</small>
          <b>${esc(clockSec(current.seconds))}</b>
          <span class="break-mini-sub">${esc(paceSub)}</span>
        </div>
        <div class="break-mini-card">
          <small>${tr('Today Focus', 'Fokus i dag')}</small>
          <b>${effTodayFocusMin}m <span class="break-mini-dim">/ ${dailyTargetMin}m</span></b>
          <div class="break-today-bar"><div class="break-today-bar-fill" style="width:${targetPct}%"></div></div>
        </div>
        <div class="break-mini-card">
          <small>${tr('Work:Break', 'Arbeid:Pause')}</small>
          <b>${esc(ratioLbl)}</b>
          <span class="break-mini-sub">${esc(ratioSub)}</span>
        </div>
      </div>

      ${trendSvgHtml}

      <details class="break-compare-details">
        <summary>${tr('Wave history & 7-day benchmark', 'Økthistorikk og 7-dagers snitt')}${rows.length > 1 ? ` (${rows.length})` : ''}</summary>
        ${compareBody}
      </details>
    `;
  }

  function showBreakModalUi() {
    const dialog = document.getElementById('break-modal');
    const panel = document.getElementById('break-performance');
    if (panel && workState.mode === 'break') {
      const rows = waveHistory();
      const current = rows[0];
      const matchesBreak = current && (
        current.end === workState.breakStartedAtMs
        || Math.abs(current.end - (workState.breakStartedAtMs || 0)) < 120_000
      );
      panel.hidden = !matchesBreak;
      if (!panel.hidden && panel.dataset.end !== String(current.end)) {
        panel.dataset.end = String(current.end);
        const { td } = getTodayTelemetryTotals();
        const syncedInAppFocusMin = Math.round(((td?.solvingSec || 0) + (td?.readingSec || 0)) / 60);
        const todayFocusMin = Math.max(Math.round((workState.dayBankedSec || 0) / 60), syncedInAppFocusMin);
        const brkStats = computeBreakStats();
        const syncedBreakMin = Math.round((td?.breakSec || 0) / 60);
        const todayBreakMin = Math.max(0, Number(brkStats.dayBreakMinutes || 0), syncedBreakMin);
        const todayKeyNow = localDayKey();
        const todayWaveRowsCount = rows.filter((r) => localDayKey(r.end) === todayKeyNow).length;
        const todayWaves = Math.max(1, Number(workState.dayWaves || 0), todayWaveRowsCount);
        const benchmark = window.StudyApp?.getBreakBenchmark?.() || null;
        panel.innerHTML = renderBreakPerformanceHtml({
          current,
          rows,
          todayFocusMin,
          todayBreakMin,
          todayWaves,
          benchmark,
        });
      }
    }
    if (!dialog.open) {
      dialog.showModal();
      document.getElementById('break-resume-btn')?.focus?.({ preventScroll: true });
    }
  }

  const historyKey = 'study-os-break-history-v1';
  let recentWaves = [];
  function waveHistory() {
    try {
      const raw = localStorage.getItem(historyKey);
      if (raw) {
        const rows = JSON.parse(raw);
        if (Array.isArray(rows)) return rows.filter(r => r && Number.isFinite(r.end) && Number.isFinite(r.seconds)).slice(0, 15);
      }
    } catch {}
    return recentWaves;
  }
  const workClock = {
    recordAttempt(attempt) {
      if (workState.mode !== 'working' || !Number.isFinite(attempt.qualityAccuracy)) return;
      if (workState.metrics?.start !== workState.waveStartedAtMs) {
        workState.metrics = { start: workState.waveStartedAtMs, count: 0, score: 0, beatAi: 0, clean: 0, hints: 0, refs: 0, activeSec: 0, parSec: 0, courseCode: '' };
      }
      const m = workState.metrics;
      const usedHint = Number(attempt.hintsUsed) || 0;
      const usedRef = Boolean(attempt.refUsed);
      m.count++;
      m.score += attempt.qualityAccuracy;
      m.beatAi = (m.beatAi || 0) + (attempt.beatAi ? 1 : 0);
      m.clean = (m.clean || 0) + (!usedHint && !usedRef && !attempt.aiAssisted ? 1 : 0);
      m.hints += usedHint;
      m.refs += Number(usedRef);
      m.activeSec = (m.activeSec || 0) + Math.max(0, Number(attempt.activeSec || 0));
      m.parSec = (m.parSec || 0) + Math.max(0, Number(attempt.aiParSec || attempt.parSec || 0));
      if (attempt.courseCode) m.courseCode = String(attempt.courseCode);
      saveWorkState();
    },
    MAX_SEC: WORK_CAP_SEC,
    canUseBreakTools(now = Date.now()) {
      if (devModeActive) return true;
      return eveningBreakAccess(now) || (!workState.devPausedAtMs && workState.mode === 'break' && workState.breakEndsAtMs > now);
    },
    getState() {
      return {
        ...workState,
        elapsedSec: currentWaveElapsedSec(),
        recommendedBreakMin: recommendedWaveBreakMin(),
      };
    },
    ensureWorking() {
      if (devModeActive) {
        renderWorkClockDom();
        return;
      }
      resumeDevClocks();
      if (workState.mode === 'working' && workState.waveStartedAtMs) {
        if (workState.wavePausedSinceMs && workState.wavePauseReason !== 'manual') {
          this.setPaused(false);
        }
        renderWorkClockDom();
        return;
      }
      workState.dayKey = localDayKey();
      workState.mode = 'working';
      workState.waveStartedAtMs = Date.now();
      workState.wavePausedOffsetMs = 0;
      workState.wavePausedSinceMs = null;
      workState.wavePauseReason = '';
      workState.breakEndsAtMs = null;
      setWorkTabFlag(true);
      saveWorkState();
      document.getElementById('break-modal').close();
      soundMasker.syncWithWorkMode('working');
      renderWorkClockDom();
    },
    setPaused(paused, reason = 'auto') {
      if (devModeActive || workState.devPausedAtMs) return;
      if (workState.mode !== 'working' || !workState.waveStartedAtMs) return;
      const now = Date.now();
      if (paused) {
        if (!workState.wavePausedSinceMs) {
          workState.wavePausedSinceMs = now;
          workState.wavePauseReason = reason;
          saveWorkState();
          renderWorkClockDom();
        }
      } else if (workState.wavePausedSinceMs) {
        workState.wavePausedOffsetMs =
          (Number(workState.wavePausedOffsetMs) || 0) + Math.max(0, now - workState.wavePausedSinceMs);
        workState.wavePausedSinceMs = null;
        workState.wavePauseReason = '';
        saveWorkState();
        renderWorkClockDom();
      }
    },
    toggleManualPause() {
      if (devModeActive || workState.devPausedAtMs) {
        toast(tr('Dev Mode ON — focus timer is frozen.', 'Dev-modus PÅ — fokustimeren er fryst.'));
        return false;
      }
      if (workState.mode === 'break') {
        toast(tr('Already on break.', 'Du er allerede i pause.'));
        return false;
      }
      if (workState.mode !== 'working' || !workState.waveStartedAtMs) {
        toast(tr('No active focus timer — click Start 75m first.', 'Ingen aktiv fokusøkt — klikk Start 75m først.'));
        return false;
      }
      const keyLbl = (window.StudyRunner?.getShortcutKey?.('pause') || 'p').toUpperCase();
      if (workState.wavePausedSinceMs) {
        const durSec = Math.max(0, Math.round((Date.now() - workState.wavePausedSinceMs) / 1000));
        this.setPaused(false);
        window.StudyCommunity?.syncPresence?.();
        toast(
          durSec >= 1
            ? tr(`Timer resumed (${clockSec(durSec)} paused)`, `Klokken gjenopptatt (${clockSec(durSec)} pauset)`)
            : tr('Timer resumed', 'Klokken gjenopptatt')
        );
        return true;
      }
      this.setPaused(true, 'manual');
      window.StudyCommunity?.syncPresence?.();
      toast(
        tr(
          `Timer paused · Press ${keyLbl} to resume`,
          `Klokken satt på pause · Trykk ${keyLbl} for å fortsette`
        )
      );
      return true;
    },
    triggerBreak(isAutoCap = false) {
      if (devModeActive) {
        toast('Dev Mode ON — break timer & break score are frozen.');
        return;
      }
      resumeDevClocks();
      const now = Date.now();
      if (workState.mode === 'break') settleActiveBreak(now);
      const elapsed = workState.mode === 'working' ? (isAutoCap ? WORK_CAP_SEC : currentWaveElapsedSec(now)) : 0;
      const breakMin = isAutoCap ? 15 : recommendedWaveBreakMin(elapsed);
      if (workState.mode === 'working') {
        workState.dayBankedSec = (workState.dayBankedSec || 0) + elapsed;
        workState.dayWaves = (workState.dayWaves || 0) + 1;
        workState.lastWaveSec = elapsed;
        const metrics = workState.metrics?.start === workState.waveStartedAtMs ? workState.metrics : {};
        recentWaves = [{ count: 0, score: 0, beatAi: 0, clean: 0, hints: 0, refs: 0, ...metrics, end: now, seconds: elapsed }, ...waveHistory()].slice(0, 10);
        try { localStorage.setItem(historyKey, JSON.stringify(recentWaves)); } catch {}
        delete workState.metrics;
      }
      workState.mode = 'break';
      workState.waveStartedAtMs = null;
      workState.wavePausedOffsetMs = 0;
      workState.wavePausedSinceMs = null;
      workState.wavePauseReason = '';
      workState.breakStartedAtMs = now;
      workState.breakBankedSec = 0;
      workState.breakCounted = false;
      workState.breakTotalSec = breakMin * 60;
      workState.breakEndsAtMs = now + breakMin * 60 * 1000;
      saveWorkState();
      window.StudyRunner?.onBreakStateChange?.(true);
      window.StudyCommunity?.queueStatsSync?.();
      soundMasker.syncWithWorkMode('break');
      renderWorkClockDom();
      showBreakModalUi();
    },
    startNextInterval() {
      if (devModeActive) {
        document.getElementById('break-modal')?.close?.();
        return;
      }
      resumeDevClocks();
      const now = Date.now();
      settleActiveBreak(now);
      workState.dayKey = localDayKey();
      workState.mode = 'working';
      workState.waveStartedAtMs = now;
      workState.wavePausedOffsetMs = 0;
      workState.wavePausedSinceMs = null;
      workState.wavePauseReason = '';
      workState.breakStartedAtMs = null;
      workState.breakEndsAtMs = null;
      workState.breakBankedSec = 0;
      setWorkTabFlag(true);
      saveWorkState();
      document.getElementById('break-modal').close();
      window.StudyRunner?.onBreakStateChange?.(false);
      window.StudyCommunity?.queueStatsSync?.();
      soundMasker.syncWithWorkMode('working');
      renderWorkClockDom();
    },
    endSession() {
      if (devModeActive) {
        document.getElementById('break-modal')?.close?.();
        return;
      }
      resumeDevClocks();
      const now = Date.now();
      settleActiveBreak(now);
      if (workState.mode === 'working' && workState.waveStartedAtMs) {
        const elapsed = currentWaveElapsedSec(now);
        if (elapsed >= 60) {
          workState.dayBankedSec = (workState.dayBankedSec || 0) + elapsed;
          workState.dayWaves = (Number(workState.dayWaves) || 0) + 1;
        }
      }
      workState.mode = 'idle';
      workState.waveStartedAtMs = null;
      workState.wavePausedOffsetMs = 0;
      workState.wavePausedSinceMs = null;
      workState.wavePauseReason = '';
      workState.breakStartedAtMs = null;
      workState.breakEndsAtMs = null;
      workState.breakBankedSec = 0;
      setWorkTabFlag(false);
      saveWorkState();
      document.getElementById('break-modal').close();
      window.StudyRunner?.onBreakStateChange?.(false, true);
      window.StudyCommunity?.queueStatsSync?.();
      soundMasker.syncWithWorkMode('idle');
      renderWorkClockDom();
    },
    addBreakSeconds(sec = 60) {
      if (devModeActive || workState.devPausedAtMs || workState.mode !== 'break') return;
      const now = Date.now();
      const base = Math.max(now, workState.breakEndsAtMs || now);
      workState.breakEndsAtMs = base + sec * 1000;
      workState.breakTotalSec = (workState.breakTotalSec || 300) + sec;
      if (!workState.breakStartedAtMs) workState.breakStartedAtMs = now;
      saveWorkState();
      window.StudyCommunity?.queueStatsSync?.();
      renderWorkClockDom();
    },
    syncBackendToday(todayActiveMin = 0, todayAwayMin = 0) {
      if (devModeActive || workState.devPausedAtMs) return;
      workState.backendActiveFloorSec = Math.round(Math.max(0, Number(todayActiveMin) || 0) * 60);
      workState.backendAwayFloorSec = Math.max(
        Number(workState.backendAwayFloorSec) || 0,
        Math.round(Math.max(0, Number(todayAwayMin) || 0) * 60)
      );
      const scr = computeScreenStats();
      workState.dayScreenSec = scr.screenSec;
      workState.dayOffScreenSec = scr.offScreenSec;
      saveWorkState();
      renderWorkClockDom();
    },
    getScreenStats() {
      return computeScreenStats();
    },
    getScreenHistory() {
      const hist = workState.dayHistory && typeof workState.dayHistory === 'object'
        ? { ...workState.dayHistory }
        : {};
      const todayKey = localDayKey();
      const live = computeScreenStats();
      const liveActiveSec = getVerifiedTodayActiveSec();
      hist[todayKey] = {
        screenSec: live.screenSec,
        offScreenSec: live.offScreenSec,
        activeSec: liveActiveSec,
        breaks: Math.max(0, Number(workState.dayBreaks) || 0),
      };
      return hist;
    },
    mergeScreenHistory(incoming) {
      if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return 0;
      if (!workState.dayHistory || typeof workState.dayHistory !== 'object') workState.dayHistory = {};
      const todayKey = localDayKey();
      let changed = 0;
      for (const [dayKey, entry] of Object.entries(incoming)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey) || !entry || typeof entry !== 'object') continue;
        const incScreen = Math.min(86400, Math.max(0, Math.round(Number(entry.screenSec) || 0)));
        const incOff = Math.min(86400, Math.max(0, Math.round(Number(entry.offScreenSec) || 0)));
        const incAct = Math.min(86400, Math.max(0, Math.round(Number(entry.activeSec) || 0)));
        const incBreaks = Math.min(200, Math.max(0, Math.round(Number(entry.breaks) || 0)));
        if (incScreen === 0 && incOff === 0 && incAct === 0 && incBreaks === 0) continue;

        const cur = workState.dayHistory[dayKey] || { screenSec: 0, offScreenSec: 0, activeSec: 0, breaks: 0 };
        const next = {
          screenSec: Math.max(Number(cur.screenSec) || 0, incScreen),
          offScreenSec: Math.max(Number(cur.offScreenSec) || 0, incOff),
          activeSec: Math.max(Number(cur.activeSec) || 0, incAct),
          breaks: Math.max(Number(cur.breaks) || 0, incBreaks),
        };
        if (
          next.screenSec !== (Number(cur.screenSec) || 0) ||
          next.offScreenSec !== (Number(cur.offScreenSec) || 0) ||
          next.activeSec !== (Number(cur.activeSec) || 0) ||
          next.breaks !== (Number(cur.breaks) || 0)
        ) {
          workState.dayHistory[dayKey] = next;
          changed++;
        }

        if (dayKey === todayKey && workState.dayKey === todayKey && !devModeActive && !workState.devPausedAtMs) {
          // Never adopt legacy cloud screenHistory.activeSec into backendActiveFloorSec (verified attempts & telemetry ledger are authoritative)
          if (incOff > (Number(workState.dayOffScreenSec) || 0)) {
            workState.dayOffScreenSec = incOff;
            changed++;
          }
          if (incBreaks > (Number(workState.dayBreaks) || 0)) {
            workState.dayBreaks = incBreaks;
            changed++;
          }
        }
      }
      const keys = Object.keys(workState.dayHistory).sort();
      while (keys.length > 60) delete workState.dayHistory[keys.shift()];
      if (changed > 0) {
        saveWorkState();
        renderWorkClockDom();
      }
      return changed;
    },
    getBreakStats() {
      return computeBreakStats();
    },
    getDeviceId() {
      return deviceId;
    },
    isPaperMode() {
      return paperModeActive;
    },
    setPaperMode(enabled) {
      paperModeActive = Boolean(enabled);
      lastUserInteractionMs = Date.now();
      toast(paperModeActive ? 'Paper / IDE Mode ON — off-screen solving counts as active study.' : 'Paper / IDE Mode OFF.');
      return paperModeActive;
    },
    getWaveHistory() {
      return waveHistory();
    },
    mergeWaveHistory(incoming) {
      if (!Array.isArray(incoming) || !incoming.length) return 0;
      const existing = waveHistory();
      const combined = [...existing, ...incoming]
        .filter((r) => r && Number.isFinite(Number(r.end)) && Number(r.end) > 0 && Number.isFinite(Number(r.seconds)))
        .sort((a, b) => Number(b.end) - Number(a.end));
      const merged = [];
      for (const row of combined) {
        const end = Math.round(Number(row.end));
        const dup = merged.find((m) => Math.abs(Number(m.end) - end) <= 5000);
        if (!dup) {
          merged.push({ ...row, end });
        } else if (Number(row.count || 0) > Number(dup.count || 0)
          || (Number(row.count || 0) === Number(dup.count || 0) && Number(row.seconds || 0) > Number(dup.seconds || 0))) {
          Object.assign(dup, { ...row, end });
        }
        if (merged.length >= 15) break;
      }
      const prevJson = JSON.stringify(existing);
      const nextJson = JSON.stringify(merged);
      if (prevJson === nextJson) return 0;
      recentWaves = merged;
      try { localStorage.setItem(historyKey, nextJson); } catch {}
      return Math.max(1, merged.length - existing.length);
    },
    getTelemetryByDevice() {
      return telemetryLedger.byDevice || {};
    },
    getTelemetrySummary() {
      const byDay = aggregateTelemetryByDay();
      const todayKey = localDayKey();
      const today = byDay[todayKey] || emptyDayTelemetry();
      const productiveSec = today.solvingSec + today.readingSec + today.extStudySec;
      const trackedSec = today.solvingSec + today.readingSec + today.appBrowseSec + today.afkIdleSec + today.extStudySec + today.extDistractSec;
      const honestEfficiencyPct = trackedSec >= 60 ? Math.min(100, Math.round((productiveSec / trackedSec) * 100)) : null;
      return {
        deviceId,
        deviceCount: Object.keys(telemetryLedger.byDevice || {}).length || 1,
        paperMode: paperModeActive,
        todayKey,
        today,
        honestEfficiencyPct,
        byDay,
        bucketCount: Object.keys(telemetryLedger.buckets || {}).length,
      };
    },
    mergeTelemetryByDevice(incoming) {
      if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return 0;
      let changed = 0;
      for (const [dev, dMap] of Object.entries(incoming)) {
        if (typeof dev !== 'string' || !/^dev_[a-z0-9_-]{4,24}$/i.test(dev) || !dMap || typeof dMap !== 'object') continue;
        if (!telemetryLedger.byDevice[dev]) telemetryLedger.byDevice[dev] = {};
        for (const [dayKey, inc] of Object.entries(dMap)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey) || !inc || typeof inc !== 'object') continue;
          const cur = telemetryLedger.byDevice[dev][dayKey] || emptyDayTelemetry();
          const fields = ['solvingSec', 'readingSec', 'appBrowseSec', 'afkIdleSec', 'awaySec', 'breakSec', 'extStudySec', 'extDistractSec', 'extOtherSec'];
          let rowChanged = false;
          for (const f of fields) {
            const val = Math.min(86400, Math.max(0, Math.round(Number(inc[f]) || 0)));
            if (val > (Number(cur[f]) || 0)) {
              cur[f] = val;
              rowChanged = true;
            }
          }
          if (inc.courseSec && typeof inc.courseSec === 'object') {
            if (!cur.courseSec || typeof cur.courseSec !== 'object') cur.courseSec = {};
            for (const [cid, sec] of Object.entries(inc.courseSec)) {
              const v = Math.min(86400, Math.max(0, Math.round(Number(sec) || 0)));
              if (v > (Number(cur.courseSec[cid]) || 0)) {
                cur.courseSec[cid] = v;
                rowChanged = true;
              }
            }
          }
          if (rowChanged) {
            telemetryLedger.byDevice[dev][dayKey] = cur;
            changed++;
          }
        }
      }
      if (changed > 0) saveTelemetryLedger();
      return changed;
    },
    exportTelemetryJson() {
      return {
        format: 'study-os-telemetry-v1',
        exportedAt: new Date().toISOString(),
        timezone: 'Europe/Oslo',
        deviceId,
        byDevice: telemetryLedger.byDevice || {},
        aggregatedByDay: aggregateTelemetryByDay(),
        buckets5m: telemetryLedger.buckets || {},
        screenHistory: this.getScreenHistory(),
      };
    },
    isFlowClockless() {
      try { return localStorage.getItem('study-os-flow-clockless-v1') === '1'; } catch { return false; }
    },
    setFlowClockless(enabled) {
      try { localStorage.setItem('study-os-flow-clockless-v1', enabled ? '1' : '0'); } catch {}
      renderWorkClockDom();
    },
    toggleFlowClockless() {
      const next = !this.isFlowClockless();
      this.setFlowClockless(next);
      toast(
        next
          ? 'Timeless Flow Mode on — clock hidden until you take a break.'
          : 'Session clock restored (MM:SS / 75m).'
      );
      return next;
    },
    checkSweetSpotBoundary() {
      if (!this.isFlowClockless() || workState.mode !== 'working' || !workState.waveStartedAtMs || workState.wavePausedSinceMs) {
        return false;
      }
      const elSec = currentWaveElapsedSec();
      if (elSec < 55 * 60 || elSec >= WORK_CAP_SEC) return false;
      if (workState._sweetSpotNudgedWave === workState.waveStartedAtMs) return false;
      workState._sweetSpotNudgedWave = workState.waveStartedAtMs;
      toast('Sweet spot reached. Take a break when you’re ready.');
      return true;
    },
  };

  function bindWorkPillFlowToggle(el) {
    if (!el || el.dataset.flowToggleBound) return;
    el.dataset.flowToggleBound = '1';
    el.style.cursor = 'pointer';
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.addEventListener('click', () => {
      if (devModeActive || workState.devPausedAtMs || workState.mode === 'break') return;
      workClock.toggleFlowClockless();
    });
    el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        if (devModeActive || workState.devPausedAtMs || workState.mode === 'break') return;
        workClock.toggleFlowClockless();
      }
    });
  }

  function renderWorkClockDom() {
    const now = Date.now();
    devMode.syncUi();
    if (devModeActive || workState.devPausedAtMs) {
      lastScreenTickMs = now;
      const gPill = document.getElementById('global-work-pill');
      const rPill = document.getElementById('run-work-pill');
      const pausedAt = workState.devPausedAtMs || now;
      const timerSec = workState.mode === 'break'
        ? Math.max(0, Math.ceil((workState.breakEndsAtMs - pausedAt) / 1000))
        : currentWaveElapsedSec(pausedAt);
      const frozenTip = 'Study timers are paused for Dev Mode.';
      [gPill, rPill].forEach((p) => {
        if (!p) return;
        p.className = 'live-clock-pill non-interactive flow-pill-warn';
        p.textContent = `Dev paused · ${clockSec(timerSec)}`;
        p.title = frozenTip;
      });
      ['global-work-action-btn', 'run-break-btn'].forEach((id) => {
        const button = document.getElementById(id);
        button.textContent = devModeActive ? 'Timers paused' : 'Resume timers';
        button.title = frozenTip;
      });
      document.querySelector('main').inert = false;
      document.getElementById('global-header').inert = false;
      document.getElementById('runner-header').inert = false;
      return;
    }
    const todayKey = localDayKey();
    if (workState.dayKey !== todayKey) {
      snapshotDayToHistory(workState);
      workState.dayKey = todayKey;
      workState.mode = 'idle';
      workState.waveStartedAtMs = null;
      workState.wavePausedOffsetMs = 0;
      workState.wavePausedSinceMs = null;
      workState.wavePauseReason = '';
      workState.breakStartedAtMs = null;
      workState.breakEndsAtMs = null;
      workState.breakBankedSec = 0;
      workState.dayBankedSec = 0;
      workState.dayWaves = 0;
      workState.dayScreenSec = 0;
      workState.dayOffScreenSec = 0;
      workState.dayBreaks = 0;
      workState.dayBreakSec = 0;
      workState.backendActiveFloorSec = 0;
      workState.backendAwayFloorSec = 0;
    }
    if (workState.mode === 'break') settleActiveBreak(now);

    const dtMs = Math.max(0, now - lastScreenTickMs);
    lastScreenTickMs = now;
    const isLeader = claimOrVerifyLeader(now);
    if (isLeader && dtMs > 0 && dtMs <= 60000) {
      const dtSec = dtMs / 1000;
      const docFocused =
        !document.hidden && (document.hasFocus() || document.activeElement?.tagName === 'IFRAME');
      const inBreak = workState.mode === 'break';
      const isWavePaused = Boolean(workState.wavePausedSinceMs);
      if ((docFocused && !inBreak && !isWavePaused) || (paperModeActive && workState.mode === 'working' && !isWavePaused)) {
        workState.dayScreenSec = (Number(workState.dayScreenSec) || 0) + dtSec;
      } else if (inBreak || (workState.mode === 'working' && isWavePaused)) {
        workState.dayOffScreenSec = (Number(workState.dayOffScreenSec) || 0) + dtSec;
      }
      recordTelemetryTick(dtSec, now);
      if (now - lastScreenSaveMs >= 10000) {
        saveWorkState();
      }
      if (now - lastTelemetrySaveMs >= 15000) {
        saveTelemetryLedger();
      }
    }

    // Auto-enforce 75:00 hard cap on active working time across the entire app
    if (workState.mode === 'working' && workState.waveStartedAtMs && !workState.wavePausedSinceMs) {
      if (currentWaveElapsedSec(now) >= WORK_CAP_SEC) {
        workClock.triggerBreak(true);
        return;
      }
    }

    const gPill = document.getElementById('global-work-pill');
    const gBtn = document.getElementById('global-work-action-btn');
    const rPill = document.getElementById('run-work-pill');
    const rBtn = document.getElementById('run-break-btn');
    const cdEl = document.getElementById('break-countdown-lbl');

    const syncEl = (el, { cls, txt, tip, hidden } = {}) => {
      if (!el) return;
      if (hidden !== undefined && el.hidden !== hidden) el.hidden = hidden;
      if (cls !== undefined && el.className !== cls) el.className = cls;
      if (txt !== undefined && el.textContent !== txt) el.textContent = txt;
      if (tip !== undefined && el.title !== tip) el.title = tip;
    };

    const scr = computeScreenStats(now);
    const homeScrEl = document.getElementById('home-screen-today-val');
    if (homeScrEl && homeScrEl.textContent !== scr.screenLabel) homeScrEl.textContent = scr.screenLabel;
    const homeOffEl = document.getElementById('home-offscreen-today-val');
    if (homeOffEl && homeOffEl.textContent !== scr.offScreenLabel) homeOffEl.textContent = scr.offScreenLabel;
    const setScrEl = document.getElementById('settings-screen-val');
    if (setScrEl && setScrEl.textContent !== scr.screenLabel) setScrEl.textContent = scr.screenLabel;
    const analyticsView = document.getElementById('view-analytics');
    if (analyticsView && !analyticsView.hidden && window.StudyMetrics?.updateLiveTiles) {
      window.StudyMetrics.updateLiveTiles(scr, getVerifiedTodayActiveSec());
    }

    const clockless = workClock.isFlowClockless();
    if (workState.mode === 'working') {
      const elSec = currentWaveElapsedSec(now);
      const bMin = recommendedWaveBreakMin(elSec);
      const isPaused = Boolean(workState.wavePausedSinceMs);
      const flowZoneLabel = elSec >= 55 * 60
        ? tr('Sweet Spot ★', 'Gullsonen ★')
        : elSec >= 20 * 60
        ? tr('In Flow', 'I flytsone')
        : tr('Flow · Warm-up', 'Flyt · Oppvarming');
      const cls = isPaused
        ? 'live-clock-pill flow-pill-warn'
        : 'live-clock-pill' +
          (elSec >= 65 * 60 ? ' flow-pill-warn' : elSec >= 45 * 60 ? ' flow-pill-prime' : '') +
          (clockless ? ' is-flow-clockless' : '');
      const txt = isPaused
        ? (clockless ? tr('Flow · Paused', 'Flyt · Pauset') : tr(`Paused ${clockSec(elSec)}`, `Pauset ${clockSec(elSec)}`))
        : (clockless ? flowZoneLabel : `${clockSec(elSec)} / 75m`);
      const tip = clockless
        ? tr('Timeless Flow · click to show clock', 'Tidløs flyt · klikk for å vise klokken')
        : isPaused
        ? workState.wavePauseReason === 'manual'
          ? tr(
              `Session paused manually (${clockSec(elSec)} elapsed) — press P to resume · Click to hide clock · Screen today: ${scr.screenLabel}`,
              `Økt pauset manuelt (${clockSec(elSec)}) — trykk P for å fortsette · Klikk for å skjule klokke · Skjermtid i dag: ${scr.screenLabel}`
            )
          : tr(
              `Session paused (${workState.wavePauseReason || 'focus away'} · ${clockSec(elSec)} elapsed) — resumes on focus · Click to hide clock · Screen today: ${scr.screenLabel}`,
              `Økt pauset (${workState.wavePauseReason || 'uten fokus'} · ${clockSec(elSec)}) — gjenopptas ved fokus · Klikk for å skjule klokke · Skjermtid i dag: ${scr.screenLabel}`
            )
        : tr(
            `75m working interval (click to hide clock in Timeless Flow Mode) · 15m break at 75:00 · Screen today: ${scr.screenLabel} · Off-screen: ${scr.offScreenLabel}`,
            `75m arbeidsøkt (klikk for å skjule klokken i Tidløs flyt) · 15m pause ved 75:00 · Skjermtid i dag: ${scr.screenLabel}`
          );
      const brkTxt = clockless ? tr('Break', 'Pause') : tr(`Break (${bMin}m)`, `Pause (${bMin}m)`);
      const brkTip = clockless ? tr('Take a break', 'Ta en pause') : tr(`Take scaled 1:5 off-screen break (${bMin}m)`, `Ta skalert 1:5-pause borte fra skjermen (${bMin}m)`);
      if (gPill) {
        bindWorkPillFlowToggle(gPill);
        syncEl(gPill, { hidden: false, cls, txt, tip });
      }
      if (rPill) {
        bindWorkPillFlowToggle(rPill);
        syncEl(rPill, { cls, txt, tip });
      }
      if (gBtn) {
        if (gBtn.classList.contains('flow-pill-warn')) gBtn.classList.remove('flow-pill-warn');
        syncEl(gBtn, { txt: brkTxt, tip: brkTip });
      }
      if (rBtn) {
        syncEl(rBtn, { txt: brkTxt, tip: brkTip });
      }
    } else if (workState.mode === 'break') {
      const remSec = Math.max(0, Math.ceil(((workState.breakEndsAtMs || now) - now) / 1000));
      const txt = remSec > 0 ? tr(`Break ${clockSec(remSec)}`, `Pause ${clockSec(remSec)}`) : tr('Break ended', 'Pause ferdig');
      const tip = tr(
        `Off-screen recovery break · Screen today: ${scr.screenLabel} · Off-screen: ${scr.offScreenLabel}`,
        `Hvilepause borte fra skjermen · Skjermtid i dag: ${scr.screenLabel} · Av skjerm: ${scr.offScreenLabel}`
      );
      syncEl(gPill, { cls: 'live-clock-pill non-interactive flow-pill-warn', txt, tip, hidden: true });
      syncEl(rPill, { cls: 'live-clock-pill non-interactive flow-pill-warn', txt, tip });
      if (gBtn) {
        if (!gBtn.classList.contains('flow-pill-warn')) gBtn.classList.add('flow-pill-warn');
        syncEl(gBtn, { txt, tip: `${tip} · ${tr('Click for break controls', 'Klikk for pausekontroller')}` });
      }
      syncEl(rBtn, {
        txt: remSec > 0 ? tr('In Break', 'I pause') : tr('Break ended', 'Pause ferdig'),
        tip: tr('Open break controls', 'Åpne pausekontroller'),
      });
      const cdVal = remSec ? clockSec(remSec) : '00:00';
      if (cdEl && cdEl.textContent !== cdVal) cdEl.textContent = cdVal;
    } else {
      const cls = clockless
        ? 'live-clock-pill idle-work-pill is-flow-clockless'
        : 'live-clock-pill non-interactive idle-work-pill';
      const txt = clockless ? tr('Timeless Flow', 'Tidløs flyt') : '0:00 / 75m';
      const tip = clockless
        ? tr('Timeless Flow active · click to show session clock', 'Tidløs flyt aktiv · klikk for å vise øktklokken')
        : tr(
            `Accumulated screen time today: ${scr.screenLabel} · Off-screen (breaks/away): ${scr.offScreenLabel}. Auto-starts 75m interval when you begin any run.`,
            `Skjermtid i dag: ${scr.screenLabel} · Av skjerm (pauser/borte): ${scr.offScreenLabel}. Starter 75m-økt automatisk når du begynner å øve.`
          );
      if (gPill && clockless) bindWorkPillFlowToggle(gPill);
      if (rPill && clockless) bindWorkPillFlowToggle(rPill);
      syncEl(gPill, { hidden: false, cls, txt, tip });
      syncEl(rPill, { cls, txt, tip });
      const startTxt = clockless ? tr('Start Flow', 'Start flyt') : tr('Start 75m', 'Start 75m');
      if (gBtn) {
        if (gBtn.classList.contains('flow-pill-warn')) gBtn.classList.remove('flow-pill-warn');
        syncEl(gBtn, { txt: startTxt, tip });
      }
      syncEl(rBtn, { txt: startTxt, tip });
    }
    const evening = eveningBreakAccess(now);
    const breakDialog = document.getElementById('break-modal');
    if (!evening && lastEveningAccess && workState.mode !== 'break') {
      breakDialog.close();
    }
    if (lastEveningAccess !== evening) breakDialog.setAttribute('closedby', evening ? 'closerequest' : 'none');
    lastEveningAccess = evening;
    const canUseBreakTools = workClock.canUseBreakTools(now);
    const breakEnded = workState.mode === 'break' && !canUseBreakTools;
    const isWorking = workState.mode === 'working';
    const inExamBreak = Boolean(window.StudyRunner?.isInExam?.());
    const endSession = canUseBreakTools && workState.mode !== 'idle';
    const community = document.getElementById('break-community-btn');
    document.getElementById('evening-break-tools-btn').hidden = !evening;
    document.getElementById('break-tool-list').hidden = !canUseBreakTools;
    document.getElementById('break-footer').hidden = !(endSession || evening);
    document.getElementById('break-close-btn').hidden = !evening;
    document.getElementById('break-add-1m').hidden = evening;
    const add5Btn = document.getElementById('break-add-5m');
    if (add5Btn) add5Btn.hidden = evening;
    document.getElementById('break-end-session-btn').hidden = !endSession;
    document.getElementById('break-resume-btn').textContent = isWorking
      ? (inExamBreak ? tr('Resume exam', 'Fortsett eksamen') : tr('Continue studying', 'Fortsett å studere'))
      : (inExamBreak ? tr('Resume exam', 'Fortsett eksamen') : tr('Start next 75 min', 'Start neste 75 min'));
    community.hidden = !canUseBreakTools || !window.StudyCommunity?.enabled || Boolean(window.StudyRooms?.running());
    community.textContent = document.getElementById('view-community').hidden ? tr('Community', 'Fellesskap') : tr('Back to Community', 'Tilbake til Fellesskap');
    cdEl.hidden = evening;
    document.getElementById('break-modal-title').textContent = evening ? tr('Evening break tools', 'Kveldspause-verktøy')
      : breakEnded ? (inExamBreak ? tr('Exam break ended', 'Eksamenspause ferdig') : tr('Break ended', 'Pause ferdig'))
      : (inExamBreak ? tr('Exam break', 'Eksamenspause') : tr('Study break', 'Studiepause'));
    const lastWaveSec = Math.max(0, Math.round(Number(workState.lastWaveSec) || 0));
    const workedMin = Math.round(lastWaveSec / 60);
    const workedPhraseEn = lastWaveSec > 0 && lastWaveSec < 900
      ? `${Math.floor(lastWaveSec / 60)}m ${String(lastWaveSec % 60).padStart(2, '0')}s`
      : workedMin ? `${workedMin} ${workedMin === 1 ? 'minute' : 'minutes'}` : '';
    const workedPhraseNb = lastWaveSec > 0 && lastWaveSec < 900
      ? `${Math.floor(lastWaveSec / 60)}m ${String(lastWaveSec % 60).padStart(2, '0')}s`
      : workedMin ? `${workedMin} ${workedMin === 1 ? 'minutt' : 'minutter'}` : '';
    document.getElementById('break-ratio-note').textContent = evening ? tr('Available 18:00–22:30 Oslo time.', 'Tilgjengelig 18:00–22:30 norsk tid.')
      : breakEnded
        ? (inExamBreak
            ? tr('Exam countdown is paused. Add more time or resume your exam.', 'Eksamensnedtellingen er pauset. Legg til mer tid eller fortsett eksamen.')
            : tr('Add a minute to reopen break tools, or start your next session.', 'Legg til et minutt for å åpne pauseverktøy igjen, eller start neste økt.'))
      : inExamBreak
        ? tr(
            `Exam countdown & question timer are paused.${workedPhraseEn ? ` After ${workedPhraseEn} of study.` : ''}`,
            `Eksamensnedtelling og oppgavetidtaker er pauset.${workedPhraseNb ? ` Etter ${workedPhraseNb} med øving.` : ''}`
          )
      : workedPhraseEn
        ? tr(`After ${workedPhraseEn} of study.`, `Etter ${workedPhraseNb} med øving.`)
      : tr('Take a moment before your next session.', 'Ta et lite pusterom før neste økt.');
    document.querySelector('main').inert = breakEnded;
    document.getElementById('global-header').inert = breakEnded;
    document.getElementById('runner-header').inert = breakEnded;
    if (breakEnded && expiredBreakShown !== workState.breakEndsAtMs) {
      expiredBreakShown = workState.breakEndsAtMs;
      closeSettings();
      showBreakModalUi();
      document.getElementById('break-add-1m').focus();
    }
    window.StudyCommunity?.clockTick?.();
    window.StudyLayout?.clockTick?.();
    window.StudySets?.clockTick?.();
    window.StudyRooms?.clockTick?.();
  }

  // ---------------------------------------------------------------------------
  // Low-Fatigue Procedural Background Sound Masking (Web Audio API)
  // ---------------------------------------------------------------------------
  const SOUND_PREFS_KEY = 'study-os-sound-v1';
  const SOUND_PRESETS = {
    brown: {
      id: 'brown',
      name: 'Deep Brown',
      short: 'Brown',
      rms: 0.185,
      desc: 'Deep -6 dB/oct rumble · masks room noise with minimal ear fatigue over 75m blocks.',
    },
    speech: {
      id: 'speech',
      name: 'Speech Blocker',
      short: 'Speech',
      rms: 0.112,
      desc: 'Vocal-band contour (180 Hz–3 kHz) · blocks nearby library chatter at lower volume.',
    },
    pink: {
      id: 'pink',
      name: 'Warm Pink',
      short: 'Pink',
      rms: 0.125,
      desc: 'Balanced -3 dB/oct spectrum with smoothed highs · even full-room acoustic cover.',
    },
    rain: {
      id: 'rain',
      name: 'Soft Rain',
      short: 'Rain',
      rms: 0.122,
      desc: 'Steady filtered rainfall with slow organic breeze modulation · prevents static fatigue.',
    },
    cabin: {
      id: 'cabin',
      name: 'Cabin Hum',
      short: 'Cabin',
      rms: 0.19,
      desc: 'Low-frequency airframe cocoon · masks footsteps, doors, HVAC & desk thuds.',
    },
    gamma40: {
      id: 'gamma40',
      name: 'Brown + 40Hz',
      short: '40Hz',
      rms: 0.175,
      desc: 'Deep brown noise bed + subtle stereo 40 Hz binaural offset (best with headphones).',
    },
  };

  function loadSoundPrefs() {
    const defaults = {
      preset: 'brown',
      volume: 38,
      tone: 52,
      muteOnBreak: true,
      enabled: false,
    };
    try {
      const raw = JSON.parse(localStorage.getItem(SOUND_PREFS_KEY));
      if (!raw || typeof raw !== 'object') return defaults;
      return {
        preset: SOUND_PRESETS[raw.preset] ? raw.preset : 'brown',
        volume: Math.max(0, Math.min(100, Number(raw.volume ?? 38))),
        tone: Math.max(0, Math.min(100, Number(raw.tone ?? 52))),
        muteOnBreak: raw.muteOnBreak !== undefined ? Boolean(raw.muteOnBreak) : true,
        enabled: Boolean(raw.enabled),
      };
    } catch {
      return defaults;
    }
  }

  function makeBiquadFilterFn(type, fc, Q, gainDb, sr) {
    const safeFc = Math.max(20, Math.min(sr * 0.44, fc));
    const w0 = (2 * Math.PI * safeFc) / sr;
    const cosw = Math.cos(w0);
    const sinw = Math.sin(w0);
    const alpha = sinw / (2 * Math.max(0.1, Q));
    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;

    if (type === 'lowpass') {
      b0 = (1 - cosw) * 0.5;
      b1 = 1 - cosw;
      b2 = (1 - cosw) * 0.5;
      a0 = 1 + alpha;
      a1 = -2 * cosw;
      a2 = 1 - alpha;
    } else if (type === 'highpass') {
      b0 = (1 + cosw) * 0.5;
      b1 = -(1 + cosw);
      b2 = (1 + cosw) * 0.5;
      a0 = 1 + alpha;
      a1 = -2 * cosw;
      a2 = 1 - alpha;
    } else if (type === 'bandpass') {
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
      a0 = 1 + alpha;
      a1 = -2 * cosw;
      a2 = 1 - alpha;
    } else if (type === 'peaking') {
      const A = Math.pow(10, (gainDb || 0) / 40);
      b0 = 1 + alpha * A;
      b1 = -2 * cosw;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cosw;
      a2 = 1 - alpha / A;
    }

    const b0n = b0 / a0;
    const b1n = b1 / a0;
    const b2n = b2 / a0;
    const a1n = a1 / a0;
    const a2n = a2 / a0;
    let z1 = 0;
    let z2 = 0;
    return (x) => {
      const y = b0n * x + z1;
      z1 = b1n * x - a1n * y + z2;
      z2 = b2n * x - a2n * y;
      return y;
    };
  }

  function toneSliderToHz(toneVal) {
    const t = Math.max(0, Math.min(100, Number(toneVal) || 0)) / 100;
    return Math.round(360 * Math.pow(8200 / 360, t));
  }

  function toneDescriptor(toneVal) {
    const hz = toneSliderToHz(toneVal);
    const khz = hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : `${hz} Hz`;
    const feel = toneVal < 30 ? 'Deep' : toneVal < 68 ? 'Warm' : 'Open';
    return `${feel} · ${khz}`;
  }

  function volumeToLinearGain(volPct) {
    const v = Math.max(0, Math.min(100, Number(volPct) || 0)) / 100;
    return 0.58 * Math.pow(v, 1.75);
  }

  const soundMasker = (() => {
    let prefs = loadSoundPrefs();
    let audioCtx = null;
    let hpBus = null;
    let lpTone = null;
    let masterGain = null;
    let activeVoice = null;
    let isPlaying = false;
    let suspendedForBreak = false;
    let waitingForGesture = false;
    let gestureUnlockBound = false;
    const bufferCache = new Map();

    function armGestureUnlock() {
      if (gestureUnlockBound) return;
      gestureUnlockBound = true;
      const unlock = () => {
        if (!isPlaying) {
          disarm();
          return;
        }
        if (!ensureContext()) {
          disarm();
          return;
        }
        const finishStart = () => {
          waitingForGesture = false;
          if (isPlaying && !suspendedForBreak) {
            if (!activeVoice || activeVoice.presetId !== prefs.preset) mountPresetVoice(prefs.preset);
            rampMasterGain(volumeToLinearGain(prefs.volume), 0.25);
          }
          updateDom();
          disarm();
        };
        if (audioCtx.state === 'running') {
          finishStart();
          return;
        }
        audioCtx.resume().then(() => {
          if (audioCtx && audioCtx.state === 'running') finishStart();
        }).catch(() => {});
      };
      const disarm = () => {
        if (!gestureUnlockBound) return;
        gestureUnlockBound = false;
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
        window.removeEventListener('touchstart', unlock, true);
      };
      window.addEventListener('pointerdown', unlock, true);
      window.addEventListener('keydown', unlock, true);
      window.addEventListener('touchstart', unlock, true);
    }

    function savePrefs() {
      try {
        localStorage.setItem(SOUND_PREFS_KEY, JSON.stringify(prefs));
      } catch {}
    }

    function ensureContext() {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
        hpBus = audioCtx.createBiquadFilter();
        hpBus.type = 'highpass';
        hpBus.frequency.value = 38;
        hpBus.Q.value = 0.707;

        lpTone = audioCtx.createBiquadFilter();
        lpTone.type = 'lowpass';
        lpTone.frequency.value = toneSliderToHz(prefs.tone);
        lpTone.Q.value = 0.65;

        masterGain = audioCtx.createGain();
        masterGain.gain.value = 0;

        hpBus.connect(lpTone);
        lpTone.connect(masterGain);
        masterGain.connect(audioCtx.destination);
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    }

    function synthesizeChannelRaw(kind, totalSamples, sr) {
      const out = new Float32Array(totalSamples);
      const warmup = 4096;
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let brown = 0;
      let dropEnv = 0;
      const dropDecay = Math.exp(-1 / (0.014 * sr));

      const nextPink = (w) => {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        const p = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
        b6 = w * 0.115926;
        return p * 0.11;
      };

      let chain = [];
      if (kind === 'brown') {
        chain = [
          makeBiquadFilterFn('highpass', 42, 0.707, 0, sr),
          makeBiquadFilterFn('lowpass', 1150, 0.65, 0, sr),
        ];
      } else if (kind === 'speech') {
        chain = [
          makeBiquadFilterFn('highpass', 165, 0.707, 0, sr),
          makeBiquadFilterFn('peaking', 520, 0.85, 4.5, sr),
          makeBiquadFilterFn('peaking', 1380, 0.95, 5.0, sr),
          makeBiquadFilterFn('lowpass', 2950, 0.8, 0, sr),
          makeBiquadFilterFn('lowpass', 3600, 0.7, 0, sr),
        ];
      } else if (kind === 'pink') {
        chain = [
          makeBiquadFilterFn('highpass', 45, 0.707, 0, sr),
          makeBiquadFilterFn('lowpass', 3800, 0.65, 0, sr),
        ];
      } else if (kind === 'rain') {
        chain = [
          makeBiquadFilterFn('highpass', 85, 0.707, 0, sr),
          makeBiquadFilterFn('lowpass', 4300, 0.65, 0, sr),
        ];
      } else if (kind === 'cabin') {
        chain = [
          makeBiquadFilterFn('highpass', 36, 0.707, 0, sr),
          makeBiquadFilterFn('peaking', 68, 2.6, 4.2, sr),
          makeBiquadFilterFn('peaking', 136, 2.2, 2.8, sr),
          makeBiquadFilterFn('lowpass', 480, 0.75, 0, sr),
        ];
      }
      const dropBand = kind === 'rain' ? makeBiquadFilterFn('bandpass', 1750, 0.8, 0, sr) : null;

      for (let i = -warmup; i < totalSamples; i++) {
        const w = Math.random() * 2 - 1;
        let x = 0;
        if (kind === 'brown' || kind === 'cabin') {
          brown = (brown + 0.022 * w) / 1.022;
          x = brown * 3.2;
        } else if (kind === 'rain') {
          const p = nextPink(w);
          if (Math.random() < 0.0022) {
            dropEnv = Math.min(1, dropEnv + 0.28 + Math.random() * 0.35);
          } else {
            dropEnv *= dropDecay;
          }
          const pat = dropBand(w) * dropEnv * 0.55;
          x = p * 0.82 + pat;
        } else {
          x = nextPink(w);
        }

        for (let f = 0; f < chain.length; f++) {
          x = chain[f](x);
        }
        if (i >= 0) out[i] = x;
      }
      return out;
    }

    function getBufferForPreset(presetId) {
      const baseKind = presetId === 'gamma40' ? 'brown' : presetId;
      const cacheKey = `${baseKind}:${audioCtx.sampleRate}`;
      if (bufferCache.has(cacheKey)) return bufferCache.get(cacheKey);

      const sr = audioCtx.sampleRate;
      const loopSec = 18;
      const fadeSec = 2;
      const loopSamples = Math.floor(loopSec * sr);
      const fadeSamples = Math.floor(fadeSec * sr);
      const totalSamples = loopSamples + fadeSamples;

      const rawL = synthesizeChannelRaw(baseKind, totalSamples, sr);
      const rawR = synthesizeChannelRaw(baseKind, totalSamples, sr);

      const buf = audioCtx.createBuffer(2, loopSamples, sr);
      const chL = buf.getChannelData(0);
      const chR = buf.getChannelData(1);

      // Equal-power seamless loop crossfade + natural cushioned stereo width (74%)
      const sideScale = 0.74;
      let sumSq = 0;
      let sumL = 0;
      let sumR = 0;

      for (let i = 0; i < loopSamples; i++) {
        let l = rawL[i];
        let r = rawR[i];
        if (i < fadeSamples) {
          const theta = (i / fadeSamples) * Math.PI * 0.5;
          const c = Math.cos(theta);
          const s = Math.sin(theta);
          l = c * rawL[loopSamples + i] + s * rawL[i];
          r = c * rawR[loopSamples + i] + s * rawR[i];
        }
        const mid = 0.5 * (l + r);
        const side = 0.5 * (l - r) * sideScale;
        const outL = mid + side;
        const outR = mid - side;
        chL[i] = outL;
        chR[i] = outR;
        sumL += outL;
        sumR += outR;
      }

      const meanL = sumL / loopSamples;
      const meanR = sumR / loopSamples;
      for (let i = 0; i < loopSamples; i++) {
        chL[i] -= meanL;
        chR[i] -= meanR;
        sumSq += chL[i] * chL[i] + chR[i] * chR[i];
      }

      const curRms = Math.sqrt(sumSq / (2 * loopSamples)) || 1e-6;
      const targetRms = SOUND_PRESETS[presetId]?.rms || 0.15;
      const scale = targetRms / curRms;

      for (let i = 0; i < loopSamples; i++) {
        chL[i] = Math.tanh(chL[i] * scale * 1.1) / 1.1;
        chR[i] = Math.tanh(chR[i] * scale * 1.1) / 1.1;
      }

      bufferCache.set(cacheKey, buf);
      return buf;
    }

    function stopVoiceHandle(voice, fadeSec = 0.26) {
      if (!voice || !audioCtx) return;
      const now = audioCtx.currentTime;
      try {
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
        voice.gain.gain.linearRampToValueAtTime(0, now + fadeSec);
      } catch {}
      setTimeout(() => {
        voice.nodes.forEach((n) => {
          try {
            if (typeof n.stop === 'function') n.stop();
          } catch {}
          try {
            n.disconnect();
          } catch {}
        });
      }, Math.ceil((fadeSec + 0.06) * 1000));
    }

    function mountPresetVoice(presetId) {
      if (!ensureContext()) return;
      const prev = activeVoice;
      const now = audioCtx.currentTime;

      const vGain = audioCtx.createGain();
      vGain.gain.setValueAtTime(0, now);
      vGain.gain.linearRampToValueAtTime(1, now + 0.28);
      vGain.connect(hpBus);

      const src = audioCtx.createBufferSource();
      src.buffer = getBufferForPreset(presetId);
      src.loop = true;
      const nodes = [src, vGain];

      if (presetId === 'rain') {
        // Ultra-slow organic breeze modulation so steady rain never feels static
        const breezeFilter = audioCtx.createBiquadFilter();
        breezeFilter.type = 'peaking';
        breezeFilter.frequency.value = 1100;
        breezeFilter.Q.value = 0.7;
        breezeFilter.gain.value = 0;

        const lfo = audioCtx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.value = 0.072;
        const lfoDepth = audioCtx.createGain();
        lfoDepth.gain.value = 2.2;
        lfo.connect(lfoDepth);
        lfoDepth.connect(breezeFilter.gain);

        src.connect(breezeFilter);
        breezeFilter.connect(vGain);
        lfo.start(now);
        nodes.push(breezeFilter, lfo, lfoDepth);
      } else {
        src.connect(vGain);
      }

      if (presetId === 'gamma40') {
        // Subtle 40 Hz stereo gamma binaural offset (200 Hz L / 240 Hz R) tucked under brown noise
        const makeTone = (freq, panVal) => {
          const osc = audioCtx.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = freq;
          const g = audioCtx.createGain();
          g.gain.value = 0.02;
          osc.connect(g);
          if (typeof audioCtx.createStereoPanner === 'function') {
            const pan = audioCtx.createStereoPanner();
            pan.pan.value = panVal;
            g.connect(pan);
            pan.connect(vGain);
            nodes.push(osc, g, pan);
          } else {
            g.connect(vGain);
            nodes.push(osc, g);
          }
          osc.start(now);
        };
        makeTone(200, -0.75);
        makeTone(240, 0.75);
      }

      src.start(now);
      activeVoice = { presetId, gain: vGain, nodes };
      if (prev) stopVoiceHandle(prev, 0.28);
    }

    function rampMasterGain(targetVal, rampSec = 0.28) {
      if (!audioCtx || !masterGain) return;
      const now = audioCtx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(masterGain.gain.value, now);
      masterGain.gain.linearRampToValueAtTime(targetVal, now + rampSec);
    }

    function updateDom() {
      const presetMeta = SOUND_PRESETS[prefs.preset] || SOUND_PRESETS.brown;
      const toggleEl = document.getElementById('settings-sound-toggle');
      if (toggleEl) toggleEl.checked = Boolean(isPlaying && !suspendedForBreak);

      const statusEl = document.getElementById('sound-status-lbl');
      if (statusEl) {
        statusEl.setAttribute('data-no-i18n', '');
        statusEl.textContent = !isPlaying
          ? tr(`Off · ${presetMeta.name}`, `Av · ${presetMeta.name}`)
          : suspendedForBreak
          ? tr(`Auto-muted for 1:5 break · ${presetMeta.name}`, `Dempet i 1:5-pause · ${presetMeta.name}`)
          : waitingForGesture
          ? tr(`Resuming on first tap · ${presetMeta.name} · ${prefs.volume}%`, `Starter ved første trykk · ${presetMeta.name} · ${prefs.volume}%`)
          : tr(`Playing · ${presetMeta.name} · ${prefs.volume}%`, `Spiller · ${presetMeta.name} · ${prefs.volume}%`);
      }
      const presetValEl = document.getElementById('settings-sound-preset-val');
      if (presetValEl) presetValEl.textContent = presetMeta.name;

      const descEl = document.getElementById('sound-preset-desc');
      if (descEl) descEl.textContent = presetMeta.desc;

      document.querySelectorAll('[data-sound-preset]').forEach((el) => {
        el.classList.toggle('active', el.dataset.soundPreset === prefs.preset);
      });

      const volSlider = document.getElementById('sound-vol-slider');
      const volLbl = document.getElementById('sound-vol-lbl');
      if (volSlider && Number(volSlider.value) !== prefs.volume) volSlider.value = String(prefs.volume);
      if (volLbl) volLbl.textContent = `${prefs.volume}%`;

      const toneSlider = document.getElementById('sound-tone-slider');
      const toneLbl = document.getElementById('sound-tone-lbl');
      if (toneSlider && Number(toneSlider.value) !== prefs.tone) toneSlider.value = String(prefs.tone);
      if (toneLbl) toneLbl.textContent = toneDescriptor(prefs.tone);

      const breakChk = document.getElementById('sound-break-mute');
      if (breakChk) breakChk.checked = Boolean(prefs.muteOnBreak);

      updateSettingsIndicators();
    }

    return {
      play(presetId = prefs.preset, opts = {}) {
        const persist = opts.persist !== false;
        const silentFail = Boolean(opts.silentFail);
        if (SOUND_PRESETS[presetId]) prefs.preset = presetId;
        if (persist) prefs.enabled = true;
        savePrefs();
        if (!ensureContext()) {
          if (!silentFail) toast('Web Audio is not supported in this browser.');
          return;
        }
        suspendedForBreak = Boolean(!persist && prefs.muteOnBreak && workState.mode === 'break');
        if (!isPlaying || !activeVoice || activeVoice.presetId !== prefs.preset) {
          mountPresetVoice(prefs.preset);
        }
        isPlaying = true;
        waitingForGesture = audioCtx.state === 'suspended';
        if (waitingForGesture) {
          armGestureUnlock();
          audioCtx.resume().then(() => {
            if (audioCtx && audioCtx.state === 'running') {
              waitingForGesture = false;
              if (isPlaying && !suspendedForBreak) {
                rampMasterGain(volumeToLinearGain(prefs.volume), 0.28);
              }
              updateDom();
            }
          }).catch(() => {});
        }
        if (!suspendedForBreak) {
          rampMasterGain(volumeToLinearGain(prefs.volume), 0.3);
        } else {
          rampMasterGain(0, 0.05);
        }
        updateDom();
      },
      restoreFromPrefs() {
        if (!prefs.enabled) return false;
        // Defer AudioContext creation until first user gesture when browser autoplay policy blocks boot audio
        // so Chrome emits zero autoplay warnings while keeping the switch ON and resuming seamlessly on first tap.
        const hasGesture = Boolean(navigator.userActivation?.hasBeenActive);
        if (!hasGesture && !audioCtx) {
          isPlaying = true;
          suspendedForBreak = Boolean(prefs.muteOnBreak && workState.mode === 'break');
          waitingForGesture = true;
          armGestureUnlock();
          updateDom();
          return true;
        }
        this.play(prefs.preset, { persist: false, silentFail: true });
        return true;
      },
      stop(opts = {}) {
        isPlaying = false;
        suspendedForBreak = false;
        waitingForGesture = false;
        if (!opts.keepPref) {
          prefs.enabled = false;
          savePrefs();
        }
        rampMasterGain(0, 0.25);
        if (activeVoice) {
          stopVoiceHandle(activeVoice, 0.25);
          activeVoice = null;
        }
        updateDom();
      },
      toggle() {
        if (isPlaying && !suspendedForBreak) {
          this.stop();
          return false;
        }
        this.play(prefs.preset);
        return true;
      },
      isActive() {
        return Boolean(isPlaying && !suspendedForBreak);
      },
      setPreset(presetId) {
        if (!SOUND_PRESETS[presetId]) return;
        prefs.preset = presetId;
        savePrefs();
        this.play(presetId);
      },
      setVolume(volPct) {
        prefs.volume = Math.max(0, Math.min(100, Math.round(Number(volPct) || 0)));
        savePrefs();
        if (isPlaying && !suspendedForBreak) {
          rampMasterGain(volumeToLinearGain(prefs.volume), 0.08);
        }
        updateDom();
      },
      setTone(toneVal) {
        prefs.tone = Math.max(0, Math.min(100, Math.round(Number(toneVal) || 0)));
        savePrefs();
        if (audioCtx && lpTone) {
          lpTone.frequency.setTargetAtTime(toneSliderToHz(prefs.tone), audioCtx.currentTime, 0.04);
        }
        updateDom();
      },
      setMuteOnBreak(flag) {
        prefs.muteOnBreak = Boolean(flag);
        savePrefs();
        if (isPlaying) {
          if (prefs.muteOnBreak && workState.mode === 'break') {
            suspendedForBreak = true;
            rampMasterGain(0, 0.4);
          } else if (!prefs.muteOnBreak && suspendedForBreak) {
            suspendedForBreak = false;
            rampMasterGain(volumeToLinearGain(prefs.volume), 0.35);
          }
        }
        updateDom();
      },
      syncWithWorkMode(mode) {
        if (!isPlaying) return;
        if (mode === 'idle') {
          this.stop();
          return;
        }
        if (mode === 'break' && prefs.muteOnBreak) {
          suspendedForBreak = true;
          rampMasterGain(0, 0.55);
          updateDom();
        } else if (mode === 'working' && suspendedForBreak) {
          suspendedForBreak = false;
          if (!activeVoice) mountPresetVoice(prefs.preset);
          rampMasterGain(volumeToLinearGain(prefs.volume), 0.45);
          updateDom();
        }
      },
      getSummaryLabel() {
        const p = SOUND_PRESETS[prefs.preset] || SOUND_PRESETS.brown;
        return `${p.name} (${prefs.volume}%)`;
      },
      renderUi: updateDom,
    };
  })();

  // ---------------------------------------------------------------------------
  // iOS-Style Settings Sheet
  // ---------------------------------------------------------------------------
  let soundDrawerExpanded = false;

  function setSoundDrawerExpanded(expanded) {
    const panel = document.getElementById('settings-sound-panel');
    const btn = document.getElementById('settings-sound-expand-btn');
    if (!panel || !btn) return;
    panel.hidden = !expanded;
    btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    btn.classList.toggle('is-expanded', Boolean(expanded));
  }

  function filterSettingsRows(rawQuery) {
    const body = document.getElementById('settings-body');
    if (!body) return;
    const q = String(rawQuery || '').trim().toLowerCase();
    const soundPanel = document.getElementById('settings-sound-panel');
    const items = body.querySelectorAll('[data-settings-item]');
    let visibleCount = 0;

    items.forEach((el) => {
      if (!q) {
        el.classList.remove('ios-search-hidden');
        if (!el.hidden) visibleCount += 1;
        return;
      }
      const hay = `${el.dataset.settingsItem || ''} ${el.textContent || ''}`.toLowerCase();
      const matched = hay.includes(q);
      el.classList.toggle('ios-search-hidden', !matched);
      if (el === soundPanel) {
        setSoundDrawerExpanded(matched);
      }
      if (matched && !el.hidden) visibleCount += 1;
    });

    if (!q) {
      setSoundDrawerExpanded(soundDrawerExpanded);
    }

    body.querySelectorAll('[data-settings-group]').forEach((group) => {
      const hasVisible = [...group.querySelectorAll('[data-settings-item]')].some(
        (el) => !el.hidden && !el.classList.contains('ios-search-hidden')
      );
      group.classList.toggle('ios-search-hidden', !hasVisible);
    });

    const empty = document.getElementById('settings-search-empty');
    if (empty) empty.hidden = !q || visibleCount > 0;
  }

  function updateSettingsIndicators() {
    const soundOn = soundMasker.isActive();
    const tutorOn = Boolean(window.StudyTutor?.isSharing?.());
    const anyLive = soundOn || tutorOn;
    document.querySelectorAll('.settings-active-dot').forEach((dot) => {
      dot.hidden = !anyLive;
    });
    const tutorVal = document.getElementById('settings-tutor-value');
    if (tutorVal) {
      tutorVal.setAttribute('data-no-i18n', '');
      tutorVal.textContent = tutorOn ? tr('Live', 'Aktiv') : tr('Off', 'Av');
      tutorVal.classList.toggle('ios-val-live', tutorOn);
    }
    const layoutVal = document.getElementById('settings-layout-value');
    if (layoutVal && window.StudyLayout?.getActiveTitle) {
      layoutVal.textContent = window.StudyLayout.getActiveTitle();
    }
    const layoutSub = document.getElementById('settings-layout-sub');
    if (layoutSub) {
      layoutSub.setAttribute('data-no-i18n', '');
      layoutSub.textContent = workClock.canUseBreakTools()
        ? tr('Customize visible metrics & difficulty labels', 'Tilpass synlige nøkkeltall og vanskelighetsgrader')
        : tr('Opens during breaks or 18:00–22:30 Oslo', 'Åpner i pauser eller 18:00–22:30 Oslo');
    }
  }

  function openSettings() {
    const dialog = document.getElementById('settings-dialog');
    if (!dialog) return;
    const search = document.getElementById('settings-search');
    if (search) search.value = '';
    filterSettingsRows('');
    applyTheme();
    soundMasker.renderUi();
    updateSettingsIndicators();
    const wfAutoCheckEl = document.getElementById('settings-wf-auto-check');
    if (wfAutoCheckEl && window.StudyRunner?.isWfAutoCheckEnabled) {
      wfAutoCheckEl.checked = Boolean(window.StudyRunner.isWfAutoCheckEnabled());
    }
    const mathAutoEl = document.getElementById('settings-math-par-answers');
    if (mathAutoEl && window.StudyRunner?.isMathParAutoRevealEnabled) {
      mathAutoEl.checked = Boolean(window.StudyRunner.isMathParAutoRevealEnabled());
    }
    const copyHiddenSolEl = document.getElementById('settings-copy-hidden-sol');
    if (copyHiddenSolEl && window.StudyQuestionCopy?.isCopyHiddenSolutionEnabled) {
      copyHiddenSolEl.checked = Boolean(window.StudyQuestionCopy.isCopyHiddenSolutionEnabled());
    }
    const spacingGuardEl = document.getElementById('settings-spacing-guard');
    if (spacingGuardEl && window.StudyRunner?.isSpacingGuardEnabled) {
      spacingGuardEl.checked = Boolean(window.StudyRunner.isSpacingGuardEnabled());
    }
    window.StudyApp?.syncSettingsRows?.();
    window.StudyCommunity?.renderSettingsSchoolMajor?.();
    if (!dialog.open) {
      dialog.showModal();
      dialog.focus({ preventScroll: true });
    }
    const body = document.getElementById('settings-body');
    if (body) body.scrollTop = 0;
  }

  function closeSettings() {
    window.StudyApp?.cancelShortcutCapture?.();
    const dialog = document.getElementById('settings-dialog');
    if (dialog?.open) dialog.close();
  }

  function bindGlobalChrome() {
    applyTheme();
    document.querySelectorAll('#settings-theme-seg [data-theme-val]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.themeVal || 'system';
        setTheme(next);
        toast(
          next === 'system'
            ? (getSystemTheme() === 'dark' ? tr('Appearance: System (Dark)', 'Utseende: System (Mørk)') : tr('Appearance: System (Light)', 'Utseende: System (Lys)'))
            : (next === 'dark' ? tr('Appearance: Dark', 'Utseende: Mørk') : tr('Appearance: Light', 'Utseende: Lys'))
        );
      });
    });
    if (!systemThemeListenerBound && window.matchMedia) {
      systemThemeListenerBound = true;
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const onSystemThemeChange = () => {
        const p = getThemePrefs();
        if (normalizeThemeMode(p.theme) === 'system') applyTheme(p);
      };
      if (mql.addEventListener) mql.addEventListener('change', onSystemThemeChange);
      else if (mql.addListener) mql.addListener(onSystemThemeChange);
    }
    document.getElementById('settings-pdf-dark-toggle')?.addEventListener('change', (ev) => {
      setPdfDark(ev.target.checked);
    });
    document.getElementById('settings-hide-study-help')?.addEventListener('change', (ev) => {
      const prefs = { ...getThemePrefs(), hideStudyHelp: ev.target.checked };
      saveThemePrefs(prefs);
      applyTheme(prefs);
      filterSettingsRows(document.getElementById('settings-search').value);
    });
    document.getElementById('ref-drawer-close')?.addEventListener('click', closeReferenceDrawer);
    document.getElementById('ref-backdrop')?.addEventListener('click', closeReferenceDrawer);
    const refResizer = document.getElementById('ref-drawer-resizer');
    if (refResizer) {
      refResizer.addEventListener('pointerdown', (ev) => {
        const drawer = document.getElementById('ref-drawer');
        if (!drawer) return;
        ev.preventDefault();
        refResizer.setPointerCapture(ev.pointerId);
        drawer.classList.add('is-resizing');
        const onMove = (mEv) => {
          const leftEdge = Math.round(drawer.getBoundingClientRect().left || 0);
          const maxW = Math.min(580, Math.round((window.innerWidth - leftEdge) * 0.88));
          const clamped = Math.max(260, Math.min(maxW, Math.round(mEv.clientX - leftEdge)));
          drawer.style.setProperty('--ref-drawer-w', `${clamped}px`);
        };
        const onUp = () => {
          drawer.classList.remove('is-resizing');
          refResizer.removeEventListener('pointermove', onMove);
          refResizer.removeEventListener('pointerup', onUp);
          refResizer.removeEventListener('pointercancel', onUp);
          const cur = parseInt(drawer.style.getPropertyValue('--ref-drawer-w'), 10);
          if (cur >= 260) {
            try { localStorage.setItem(REF_DRAWER_WIDTH_KEY, String(cur)); } catch {}
          }
        };
        refResizer.addEventListener('pointermove', onMove);
        refResizer.addEventListener('pointerup', onUp);
        refResizer.addEventListener('pointercancel', onUp);
      });
    }
    const lbBox = document.getElementById('img-lightbox');
    const lbStage = document.getElementById('img-lightbox-stage');
    const lbImg = document.getElementById('img-lightbox-target');
    document.getElementById('img-lightbox-close')?.addEventListener('click', closeLightbox);
    // Capture-phase Escape ensures Top-Layer lightbox closes first without dismissing an underlying <dialog> or popover
    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && lbBox && !lbBox.hidden) {
        closeLightbox();
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    }, true);
    document.getElementById('img-lightbox-zoom-reset')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      setLightboxZoom(1);
    });
    document.getElementById('img-lightbox-action-btn')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const fn = lightboxState.onAction;
      closeLightbox();
      fn?.();
    });
    if (lbBox && lbStage && lbImg) {
      let lbPanMoved = false;
      lbStage.addEventListener('click', (ev) => {
        if (lbPanMoved) { lbPanMoved = false; return; }
        if (ev.target === lbStage || ev.target === lbBox) closeLightbox();
      });
      lbImg.addEventListener('dblclick', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        setLightboxZoom(lightboxState.zoom > 1.15 ? 1 : 2.1, ev.clientX, ev.clientY);
      });
      // Trackpad pinch-to-zoom (ctrlKey/metaKey wheel on macOS/Windows/Linux) + pan wheel
      let lbGestureStart = null;
      lbStage.addEventListener('wheel', (ev) => {
        if (ev.ctrlKey || ev.metaKey) {
          ev.preventDefault();
          ev.stopPropagation();
          if (lbGestureStart != null) return;
          const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? lbStage.clientHeight : 1;
          const clampedDy = Math.max(-70, Math.min(70, ev.deltaY * unit));
          setLightboxZoom(lightboxState.zoom * Math.exp(-clampedDy / 145), ev.clientX, ev.clientY);
        } else if (lightboxState.zoom > 1.01) {
          ev.preventDefault();
          ev.stopPropagation();
          lightboxState.tx -= ev.deltaX;
          lightboxState.ty -= ev.deltaY;
          clampLightboxPan();
          applyLightboxTransform();
        }
      }, { passive: false });
      // Safari trackpad pinch gesture events
      lbStage.addEventListener('gesturestart', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        lbGestureStart = lightboxState.zoom;
      }, { passive: false });
      lbStage.addEventListener('gesturechange', (ev) => {
        if (lbGestureStart == null || !Number.isFinite(ev.scale)) return;
        ev.preventDefault();
        ev.stopPropagation();
        setLightboxZoom(lbGestureStart * ev.scale, ev.clientX, ev.clientY);
      }, { passive: false });
      lbStage.addEventListener('gestureend', (ev) => {
        if (lbGestureStart == null) return;
        ev.preventDefault();
        ev.stopPropagation();
        lbGestureStart = null;
      }, { passive: false });
      // Two-finger touch pinch in fullscreen lightbox
      let lbTouchDist = 0;
      let lbTouchZoom = 1;
      lbStage.addEventListener('touchstart', (ev) => {
        if (ev.touches.length === 2) {
          lbTouchDist = Math.hypot(
            ev.touches[0].clientX - ev.touches[1].clientX,
            ev.touches[0].clientY - ev.touches[1].clientY
          );
          lbTouchZoom = lightboxState.zoom;
        }
      }, { passive: true });
      lbStage.addEventListener('touchmove', (ev) => {
        if (ev.touches.length === 2 && lbTouchDist > 0) {
          ev.preventDefault();
          const d = Math.hypot(
            ev.touches[0].clientX - ev.touches[1].clientX,
            ev.touches[0].clientY - ev.touches[1].clientY
          );
          const midX = (ev.touches[0].clientX + ev.touches[1].clientX) / 2;
          const midY = (ev.touches[0].clientY + ev.touches[1].clientY) / 2;
          setLightboxZoom(lbTouchZoom * (d / lbTouchDist), midX, midY);
        }
      }, { passive: false });
      // Smooth 2D pointer drag-to-pan when zoomed in
      lbStage.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || lightboxState.zoom <= 1.01) return;
        if (ev.target !== lbImg && ev.target !== lbStage) return;
        ev.preventDefault();
        const startX = ev.clientX;
        const startY = ev.clientY;
        const baseTx = lightboxState.tx;
        const baseTy = lightboxState.ty;
        const pid = ev.pointerId;
        lbPanMoved = false;
        lbStage.classList.add('is-panning');
        try { lbStage.setPointerCapture?.(pid); } catch {}
        const onMove = (mEv) => {
          const dx = mEv.clientX - startX;
          const dy = mEv.clientY - startY;
          if (!lbPanMoved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) lbPanMoved = true;
          lightboxState.tx = baseTx + dx;
          lightboxState.ty = baseTy + dy;
          applyLightboxTransform();
        };
        const onUp = () => {
          lbStage.classList.remove('is-panning');
          try { lbStage.releasePointerCapture?.(pid); } catch {}
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      });
    }

    // iOS Settings Sheet Triggers & Controls
    ['hdr-settings-btn', 'run-settings-btn'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', openSettings);
    });
    document.getElementById('settings-close-btn')?.addEventListener('click', closeSettings);
    const settingsDialog = document.getElementById('settings-dialog');
    settingsDialog?.addEventListener('close', () => {
      window.StudyApp?.cancelShortcutCapture?.();
    });
    // Universal click-outside backdrop dismissal for all non-lockout <dialog> modals
    // Verifies BOTH pointerdown and click occurred outside the dialog box so text-selection drags never dismiss.
    let backdropDownDialog = null;
    const isPointOutsideDialog = (dlg, ev) => {
      if (!dlg || ev.target !== dlg) return false;
      const r = dlg.getBoundingClientRect();
      if (!r || (!r.width && !r.height)) return false;
      return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
    };
    document.addEventListener('pointerdown', (ev) => {
      const dlg = ev.target instanceof HTMLDialogElement && ev.target.open ? ev.target : null;
      backdropDownDialog = dlg && isPointOutsideDialog(dlg, ev) ? dlg : null;
    }, true);
    document.addEventListener('click', (ev) => {
      const dlg = backdropDownDialog;
      backdropDownDialog = null;
      if (!dlg || !dlg.open || ev.target !== dlg) return;
      if (!isPointOutsideDialog(dlg, ev)) return;
      if (dlg.hasAttribute('data-no-backdrop-close')) return;
      if (dlg.id === 'break-modal' && !eveningBreakAccess()) return;
      if (dlg === settingsDialog) {
        closeSettings();
        return;
      }
      dlg.close();
    });
    document.getElementById('settings-search')?.addEventListener('input', (ev) => {
      filterSettingsRows(ev.target.value);
    });
    document.getElementById('settings-sound-expand-btn')?.addEventListener('click', () => {
      soundDrawerExpanded = !soundDrawerExpanded;
      setSoundDrawerExpanded(soundDrawerExpanded);
    });
    document.getElementById('settings-tour-btn')?.addEventListener('click', () => {
      closeSettings();
      window.StudySpotlightTour?.start?.({ force: true, autoVoice: true });
    });
    document.getElementById('settings-playbook-btn')?.addEventListener('click', () => {
      closeSettings();
      window.StudyPlaybook?.open?.();
    });
    document.getElementById('settings-feedback-btn')?.addEventListener('click', () => {
      closeSettings();
      window.StudyCommunity?.openFeedbackDialog?.();
    });
    document.getElementById('settings-layout-btn')?.addEventListener('click', () => {
      closeSettings();
      window.StudyLayout.open(false);
    });
    document.getElementById('settings-fullscreen-toggle')?.addEventListener('change', () => {
      window.StudyRunner?.toggleFullscreen?.();
    });
    document.getElementById('settings-wf-auto-check')?.addEventListener('change', (ev) => {
      window.StudyRunner?.setWfAutoCheckEnabled?.(ev.target.checked);
    });
    document.getElementById('settings-math-par-answers')?.addEventListener('change', (ev) => {
      window.StudyRunner?.setMathParAutoRevealEnabled?.(ev.target.checked);
    });
    document.getElementById('settings-copy-hidden-sol')?.addEventListener('change', (ev) => {
      const on = Boolean(ev.target.checked);
      window.StudyQuestionCopy?.setCopyHiddenSolutionEnabled?.(on);
      toast(on
        ? tr('Hidden solution included on page copy (Practice Mode).', 'Skjult løsning inkluderes ved sidekopiering (øvingsmodus).')
        : tr('Hidden solution excluded on page copy.', 'Skjult løsning utelates ved sidekopiering.'));
    });
    document.getElementById('settings-spacing-guard')?.addEventListener('change', (ev) => {
      window.StudyRunner?.setSpacingGuardEnabled?.(ev.target.checked);
    });
    document.querySelectorAll('#settings-autopause-seg [data-autopause-val]').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.StudyRunner?.setAutoPauseMode?.(btn.dataset.autopauseVal);
      });
    });

    // Background Sound Masking Controls (inside Settings)
    soundMasker.renderUi();
    soundMasker.restoreFromPrefs();
    document.getElementById('settings-sound-toggle')?.addEventListener('change', (ev) => {
      if (ev.target.checked) {
        soundMasker.play();
      } else {
        soundMasker.stop();
      }
    });
    document.querySelectorAll('[data-sound-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundMasker.setPreset(btn.dataset.soundPreset);
      });
    });
    document.getElementById('sound-vol-slider')?.addEventListener('input', (ev) => {
      soundMasker.setVolume(ev.target.value);
    });
    document.getElementById('sound-tone-slider')?.addEventListener('input', (ev) => {
      soundMasker.setTone(ev.target.value);
    });
    document.getElementById('sound-break-mute')?.addEventListener('change', (ev) => {
      soundMasker.setMuteOnBreak(ev.target.checked);
    });

    // Personal Dev Mode toggle (Admin / Local Sandbox)
    document.getElementById('settings-dev-mode-toggle').addEventListener('change', (event) => {
      devMode.setActive(event.currentTarget.checked);
    });
    devMode.syncUi();

    // Universal 75m Session + 1:5 Break controls
    const onWorkActionClick = (ev) => {
      if (devModeActive) {
        toast(tr('Dev Mode ON — real work & break timers are frozen.', 'Utviklermodus PÅ — ekte arbeids- og pausetidtakere er frosset.'));
        return;
      }
      if (workState.devPausedAtMs) {
        resumeDevClocks();
        renderWorkClockDom();
        if (workState.mode === 'break') showBreakModalUi();
        return;
      }
      const fromRunnerBreakBtn = ev?.currentTarget?.id === 'run-break-btn';
      if (workState.mode === 'working' || (fromRunnerBreakBtn && workState.mode === 'idle')) {
        workClock.triggerBreak(false);
      } else if (workState.mode === 'break') {
        showBreakModalUi();
      } else {
        workClock.ensureWorking();
        toast(tr('75m working interval started (1:5 recovery break at cap).', '75m arbeidsøkt startet (1:5-pause ved full økt).'));
      }
    };
    document.getElementById('global-work-action-btn')?.addEventListener('click', onWorkActionClick);
    document.getElementById('run-break-btn')?.addEventListener('click', onWorkActionClick);
    document.getElementById('break-add-1m')?.addEventListener('click', () => {
      workClock.addBreakSeconds(60);
    });
    document.getElementById('break-add-5m')?.addEventListener('click', () => {
      workClock.addBreakSeconds(300);
    });
    const breakDialog = document.getElementById('break-modal');
    breakDialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !eveningBreakAccess()) event.preventDefault();
    });
    breakDialog.addEventListener('cancel', (event) => {
      if (!eveningBreakAccess()) event.preventDefault();
    });
    document.getElementById('evening-break-tools-btn')?.addEventListener('click', showBreakModalUi);
    document.getElementById('break-close-btn')?.addEventListener('click', () => {
      breakDialog.close();
    });
    document.getElementById('break-layout-btn')?.addEventListener('click', () => window.StudyLayout.open(true));
    document.getElementById('break-sets-btn')?.addEventListener('click', () => {
      if (!workClock.canUseBreakTools()) return;
      breakDialog.close();
      if (!document.getElementById('view-runner').hidden) document.getElementById('run-exit-btn').click();
      window.StudyApp.navigate('home');
      const sets = document.getElementById('my-study-sets');
      sets.open = true;
      sets.scrollIntoView({ block: 'start' });
    });
    document.getElementById('break-community-btn')?.addEventListener('click', () => {
      if (!workClock.canUseBreakTools() || window.StudyRooms?.running()) return;
      breakDialog.close();
      if (!document.getElementById('view-community').hidden) return;
      if (!document.getElementById('view-runner').hidden) document.getElementById('run-exit-btn').click();
      window.StudyApp.navigate('community');
    });
    document.getElementById('break-resume-btn')?.addEventListener('click', () => {
      if (workState.mode === 'working') breakDialog.close();
      else workClock.startNextInterval();
    });
    document.getElementById('break-end-session-btn')?.addEventListener('click', () => {
      workClock.endSession();
      toast(tr('Working session ended.', 'Arbeidsøkt avsluttet.'));
    });

    window.addEventListener('studyos:langchange', () => {
      applyTheme();
      soundMasker.renderUi();
      updateSettingsIndicators();
      renderWorkClockDom();
      const sDlg = document.getElementById('settings-dialog');
      if (sDlg?.open) {
        filterSettingsRows(document.getElementById('settings-search')?.value || '');
      }
    });

    // Sync across tabs & persist screen time on blur/hide
    window.addEventListener('storage', (ev) => {
      if (ev.key === WORK_WAVE_KEY) {
        workState = loadWorkState();
        renderWorkClockDom();
      }
    });
    document.addEventListener('visibilitychange', () => {
      renderWorkClockDom();
      saveWorkState();
    });
    window.addEventListener('pagehide', () => {
      renderWorkClockDom();
      saveWorkState();
    });

    if (devModeActive) freezeDevClocks();
    renderWorkClockDom();
    if (!workState.devPausedAtMs && workState.mode === 'break' && (workState.breakEndsAtMs || 0) > Date.now()) {
      showBreakModalUi();
    }
    clearInterval(workTickHandle);
    workTickHandle = setInterval(renderWorkClockDom, 1000);

    // GPU-composited (0-reflow, 120fps) inline markdown image zoom + 2D pan + 1-click fullscreen lightbox
    const INLINE_ZOOM_MIN = 1;
    const INLINE_ZOOM_MAX = 4;
    const inlineZoomStates = new WeakMap();

    function isZoomableMarkdownImg(img) {
      if (!img || img.tagName !== 'IMG' || !img.src) return false;
      if (img.closest('.pdf-figure') || img.closest('a[href]')) return false;
      const w = img.clientWidth || img.naturalWidth || 0;
      return w === 0 || w >= 48;
    }

    function getInlineZoomState(frame) {
      let st = inlineZoomStates.get(frame);
      if (!st) {
        st = {
          scale: 1,
          tx: 0,
          ty: 0,
          rafId: 0,
          settleTimer: 0,
          cachedRect: null,
          cachedRectAt: 0,
          suppressClickUntil: 0,
        };
        inlineZoomStates.set(frame, st);
      }
      return st;
    }

    function getViewportRect(frame, viewport, force = false) {
      const st = getInlineZoomState(frame);
      const now = performance.now();
      if (!force && st.cachedRect && (now - st.cachedRectAt) < 120 && st.cachedRect.width > 0) {
        return st.cachedRect;
      }
      const r = viewport.getBoundingClientRect();
      st.cachedRect = r;
      st.cachedRectAt = now;
      return r;
    }

    function clampInlinePan(vw, vh, scale, tx, ty) {
      if (scale <= 1.005 || vw <= 0 || vh <= 0) return { tx: 0, ty: 0 };
      const minTx = Math.min(0, vw - vw * scale);
      const minTy = Math.min(0, vh - vh * scale);
      return {
        tx: Math.max(minTx, Math.min(0, tx)),
        ty: Math.max(minTy, Math.min(0, ty)),
      };
    }

    function flushInlineZoom(frame) {
      const st = getInlineZoomState(frame);
      st.rafId = 0;
      const viewport = frame.querySelector('.md-img-zoom-viewport');
      const img = viewport?.querySelector('img');
      if (!viewport || !img) return;
      const isZoomed = st.scale > 1.02;
      if (!isZoomed) {
        st.scale = 1;
        st.tx = 0;
        st.ty = 0;
        img.style.transform = '';
      } else {
        const rect = getViewportRect(frame, viewport, false);
        const clamped = clampInlinePan(rect.width, rect.height, st.scale, st.tx, st.ty);
        st.tx = clamped.tx;
        st.ty = clamped.ty;
        img.style.transform = `translate3d(${st.tx.toFixed(2)}px, ${st.ty.toFixed(2)}px, 0) scale(${st.scale.toFixed(4)})`;
      }
      frame.dataset.zoomScale = st.scale.toFixed(3);
      frame.classList.toggle('is-zoomed', isZoomed);
      const outBtn = frame.querySelector('[data-md-zoom-act="out"]');
      const resetBtn = frame.querySelector('[data-md-zoom-act="reset"]');
      const inBtn = frame.querySelector('[data-md-zoom-act="in"]');
      if (outBtn) outBtn.disabled = !isZoomed;
      if (inBtn) inBtn.disabled = st.scale >= INLINE_ZOOM_MAX - 0.02;
      if (resetBtn) {
        resetBtn.hidden = !isZoomed;
        const pctLabel = `${Math.round(st.scale * 100)}% ↺`;
        if (resetBtn.textContent !== pctLabel) resetBtn.textContent = pctLabel;
      }
    }

    function scheduleInlineZoom(frame, interacting = true) {
      const st = getInlineZoomState(frame);
      if (interacting) {
        frame.classList.add('is-interacting');
        clearTimeout(st.settleTimer);
        st.settleTimer = setTimeout(() => {
          frame.classList.remove('is-interacting');
          st.cachedRect = null;
        }, 180);
      }
      if (!st.rafId) {
        st.rafId = requestAnimationFrame(() => flushInlineZoom(frame));
      }
    }

    function applyPinchImgScale(frame, nextScale, clientX, clientY) {
      if (!frame) return;
      const viewport = frame.querySelector('.md-img-zoom-viewport');
      const img = viewport?.querySelector('img');
      if (!viewport || !img) return;
      const st = getInlineZoomState(frame);
      const prev = st.scale || 1;
      const clamped = Math.max(INLINE_ZOOM_MIN, Math.min(INLINE_ZOOM_MAX, Number(nextScale) || 1));
      if (clamped <= 1.02) {
        st.scale = 1;
        st.tx = 0;
        st.ty = 0;
        st.cachedRect = null;
        scheduleInlineZoom(frame, false);
        frame.classList.remove('is-interacting');
        return;
      }
      const rect = getViewportRect(frame, viewport, false);
      const vw = rect.width || img.clientWidth || 1;
      const vh = rect.height || img.clientHeight || 1;
      const mx = Number.isFinite(clientX) ? Math.max(0, Math.min(vw, clientX - rect.left)) : vw / 2;
      const my = Number.isFinite(clientY) ? Math.max(0, Math.min(vh, clientY - rect.top)) : vh / 2;
      const u = (mx - st.tx) / prev;
      const v = (my - st.ty) / prev;
      const nextPos = clampInlinePan(vw, vh, clamped, mx - u * clamped, my - v * clamped);
      st.scale = clamped;
      st.tx = nextPos.tx;
      st.ty = nextPos.ty;
      scheduleInlineZoom(frame, true);
    }

    function ensurePinchImgWrap(img) {
      const existing = img.closest('.md-img-zoom-frame');
      if (existing) return existing;
      const frame = document.createElement('span');
      frame.className = 'md-img-zoom-frame';
      frame.dataset.zoomScale = '1';
      const bar = document.createElement('span');
      bar.className = 'md-img-zoom-bar';
      const outBtn = document.createElement('button');
      outBtn.type = 'button';
      outBtn.className = 'md-img-zoom-btn';
      outBtn.dataset.mdZoomAct = 'out';
      outBtn.title = 'Zoom out';
      outBtn.setAttribute('aria-label', 'Zoom out');
      outBtn.textContent = '−';
      outBtn.disabled = true;
      const resetBtn = document.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'md-img-zoom-btn md-img-zoom-pct';
      resetBtn.dataset.mdZoomAct = 'reset';
      resetBtn.title = 'Reset image zoom to 100%';
      resetBtn.textContent = '100% ↺';
      resetBtn.hidden = true;
      const inBtn = document.createElement('button');
      inBtn.type = 'button';
      inBtn.className = 'md-img-zoom-btn';
      inBtn.dataset.mdZoomAct = 'in';
      inBtn.title = 'Zoom in';
      inBtn.setAttribute('aria-label', 'Zoom in');
      inBtn.textContent = '+';
      const fullBtn = document.createElement('button');
      fullBtn.type = 'button';
      fullBtn.className = 'md-img-zoom-btn';
      fullBtn.dataset.mdZoomAct = 'fullscreen';
      fullBtn.title = 'Open fullscreen viewer';
      fullBtn.setAttribute('aria-label', 'Open fullscreen viewer');
      fullBtn.innerHTML = icon('maximize', { size: 13 });
      bar.append(outBtn, resetBtn, inBtn, fullBtn);
      const viewport = document.createElement('span');
      viewport.className = 'md-img-zoom-viewport';
      img.replaceWith(frame);
      img.draggable = false;
      viewport.appendChild(img);
      frame.append(bar, viewport);
      getInlineZoomState(frame);

      outBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const cur = getInlineZoomState(frame).scale || 1;
        applyPinchImgScale(frame, cur <= 1.32 ? 1 : cur / 1.35);
      });
      inBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const cur = getInlineZoomState(frame).scale || 1;
        applyPinchImgScale(frame, cur < 1.05 ? 1.55 : cur * 1.35);
      });
      resetBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        applyPinchImgScale(frame, 1);
      });
      fullBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (img.src) openLightbox(img.src, img.alt);
      });

      // Double-click while zoomed resets smoothly to 100%
      viewport.addEventListener('dblclick', (ev) => {
        if (!frame.classList.contains('is-zoomed')) return;
        ev.preventDefault();
        ev.stopPropagation();
        applyPinchImgScale(frame, 1);
      });

      // Click-and-hold 2D drag-to-pan while zoomed in (pure GPU transform, 0 reflow)
      viewport.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || !frame.classList.contains('is-zoomed')) return;
        if (ev.pointerType === 'touch') return;
        ev.preventDefault();
        const st = getInlineZoomState(frame);
        const rect = getViewportRect(frame, viewport, true);
        const startX = ev.clientX;
        const startY = ev.clientY;
        const startTx = st.tx;
        const startTy = st.ty;
        const pid = ev.pointerId;
        let moved = false;
        viewport.classList.add('is-panning');
        try { viewport.setPointerCapture?.(pid); } catch {}
        const onMove = (mEv) => {
          const dx = mEv.clientX - startX;
          const dy = mEv.clientY - startY;
          if (!moved && Math.hypot(dx, dy) > 3) moved = true;
          const next = clampInlinePan(rect.width, rect.height, st.scale, startTx + dx, startTy + dy);
          st.tx = next.tx;
          st.ty = next.ty;
          scheduleInlineZoom(frame, true);
        };
        const onUp = () => {
          viewport.classList.remove('is-panning');
          try { viewport.releasePointerCapture?.(pid); } catch {}
          if (moved) st.suppressClickUntil = Date.now() + 350;
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      });

      // Touch two-finger pinch-to-zoom + 1-finger pan when zoomed
      let touchMode = '';
      let touchDist0 = 0;
      let touchScale0 = 1;
      let touchX0 = 0;
      let touchY0 = 0;
      let touchTx0 = 0;
      let touchTy0 = 0;
      viewport.addEventListener('touchstart', (ev) => {
        const st = getInlineZoomState(frame);
        if (ev.touches.length === 2) {
          touchMode = 'pinch';
          touchDist0 = Math.hypot(
            ev.touches[0].clientX - ev.touches[1].clientX,
            ev.touches[0].clientY - ev.touches[1].clientY
          );
          touchScale0 = st.scale || 1;
          getViewportRect(frame, viewport, true);
        } else if (ev.touches.length === 1 && st.scale > 1.02) {
          touchMode = 'pan';
          touchX0 = ev.touches[0].clientX;
          touchY0 = ev.touches[0].clientY;
          touchTx0 = st.tx;
          touchTy0 = st.ty;
          getViewportRect(frame, viewport, true);
        } else {
          touchMode = '';
        }
      }, { passive: true });
      viewport.addEventListener('touchmove', (ev) => {
        const st = getInlineZoomState(frame);
        if (touchMode === 'pinch' && ev.touches.length === 2 && touchDist0 > 0) {
          ev.preventDefault();
          const d = Math.hypot(
            ev.touches[0].clientX - ev.touches[1].clientX,
            ev.touches[0].clientY - ev.touches[1].clientY
          );
          const midX = (ev.touches[0].clientX + ev.touches[1].clientX) / 2;
          const midY = (ev.touches[0].clientY + ev.touches[1].clientY) / 2;
          applyPinchImgScale(frame, touchScale0 * (d / touchDist0), midX, midY);
        } else if (touchMode === 'pan' && ev.touches.length === 1 && st.scale > 1.02) {
          ev.preventDefault();
          const rect = getViewportRect(frame, viewport, false);
          const dx = ev.touches[0].clientX - touchX0;
          const dy = ev.touches[0].clientY - touchY0;
          const next = clampInlinePan(rect.width, rect.height, st.scale, touchTx0 + dx, touchTy0 + dy);
          st.tx = next.tx;
          st.ty = next.ty;
          scheduleInlineZoom(frame, true);
        }
      }, { passive: false });
      viewport.addEventListener('touchend', () => {
        touchMode = '';
      }, { passive: true });

      return frame;
    }

    // Wrap eligible markdown images proactively on hover (before click/pinch) with zero layout shift
    document.addEventListener('pointerover', (ev) => {
      if (ev.buttons) return;
      const t = ev.target;
      if (t && t.tagName === 'IMG' && t.closest?.('.markdown-body') && !t.closest('.md-img-zoom-frame') && isZoomableMarkdownImg(t)) {
        ensurePinchImgWrap(t);
      }
    }, { passive: true });

    // Pinch-to-scale reference text size (shows more lines/formulas in narrow split-screen without shrinking the app)
    const REF_TEXT_SCALE_KEY = 'study-os-ref-text-scale-v1';
    let refTextScale = (() => {
      try {
        const saved = Number(localStorage.getItem(REF_TEXT_SCALE_KEY));
        return Number.isFinite(saved) && saved >= 0.7 && saved <= 1.45 ? saved : 1;
      } catch {
        return 1;
      }
    })();
    document.documentElement.style.setProperty('--ref-text-scale', refTextScale.toFixed(3));
    let refZoomPill = null;
    let refZoomPillTimer = null;
    let refScaleSaveTimer = null;
    let refScaleRaf = 0;

    function showRefZoomPill(targetEl) {
      if (!refZoomPill) {
        refZoomPill = document.createElement('button');
        refZoomPill.type = 'button';
        refZoomPill.className = 'ref-text-zoom-pill';
        refZoomPill.title = 'Click to reset Reference text size to 100%';
        refZoomPill.addEventListener('click', () => {
          applyRefTextScale(1, null);
        });
        document.body.appendChild(refZoomPill);
      }
      const pct = Math.round(refTextScale * 100);
      refZoomPill.textContent = pct === 100 ? 'Reference text · 100%' : `Reference text · ${pct}% · Reset ↺`;
      if (targetEl?.getBoundingClientRect) {
        const r = targetEl.getBoundingClientRect();
        refZoomPill.style.top = `${Math.max(12, Math.round(r.top + 10))}px`;
        refZoomPill.style.left = `${Math.max(12, Math.round(r.right - 185))}px`;
      }
      refZoomPill.hidden = false;
      clearTimeout(refZoomPillTimer);
      refZoomPillTimer = setTimeout(() => {
        if (refZoomPill) refZoomPill.hidden = true;
      }, pct === 100 ? 1100 : 2800);
    }

    function applyRefTextScale(nextScale, anchorEl) {
      let clamped = Math.max(0.7, Math.min(1.45, Number(nextScale) || 1));
      if (Math.abs(clamped - 1) < 0.025) clamped = 1;
      refTextScale = clamped;
      if (!refScaleRaf) {
        refScaleRaf = requestAnimationFrame(() => {
          refScaleRaf = 0;
          document.documentElement.style.setProperty('--ref-text-scale', refTextScale.toFixed(3));
          showRefZoomPill(anchorEl);
        });
      }
      clearTimeout(refScaleSaveTimer);
      refScaleSaveTimer = setTimeout(() => {
        try { localStorage.setItem(REF_TEXT_SCALE_KEY, refTextScale.toFixed(3)); } catch {}
      }, 220);
    }

    let mdGestureFrame = null;
    let mdGestureBase = 1;
    let refGesturePane = null;
    let refGestureBase = 1;
    let activeWheelPinchFrame = null;
    let activeWheelPinchUntil = 0;

    function resolveZoomFrameFromTarget(target) {
      const existing = target?.closest?.('.md-img-zoom-frame');
      if (existing) return existing;
      const img = target?.closest?.('.markdown-body img');
      if (img && isZoomableMarkdownImg(img)) return ensurePinchImgWrap(img);
      return null;
    }

    document.addEventListener('wheel', (ev) => {
      // Ignore while fullscreen lightbox is open (handled by #img-lightbox-stage)
      if (!document.getElementById('img-lightbox')?.hidden) return;
      if (ev.ctrlKey || ev.metaKey) {
        if (mdGestureFrame || refGesturePane) {
          ev.preventDefault();
          return;
        }
        const now = performance.now();
        let frame = resolveZoomFrameFromTarget(ev.target);
        if (!frame && activeWheelPinchFrame && activeWheelPinchFrame.isConnected && now < activeWheelPinchUntil) {
          frame = activeWheelPinchFrame;
        }
        if (frame) {
          ev.preventDefault();
          activeWheelPinchFrame = frame;
          activeWheelPinchUntil = now + 240;
          const st = getInlineZoomState(frame);
          const unit = ev.deltaMode === 1 ? 16 : 1;
          const clampedDy = Math.max(-70, Math.min(70, ev.deltaY * unit));
          applyPinchImgScale(frame, (st.scale || 1) * Math.exp(-clampedDy / 145), ev.clientX, ev.clientY);
          return;
        }
        const refPane = ev.target?.closest?.('.runner-pane-ref-scroll, .ref-drawer-body');
        if (refPane) {
          ev.preventDefault();
          const unit = ev.deltaMode === 1 ? 16 : 1;
          const clampedDy = Math.max(-70, Math.min(70, ev.deltaY * unit));
          applyRefTextScale(refTextScale * Math.exp(-clampedDy / 220), refPane);
        }
        return;
      }

      // Smooth two-finger trackpad pan inside a zoomed inline image (chaining cleanly to page scroll at vertical edges)
      const zoomedFrame = ev.target?.closest?.('.md-img-zoom-frame.is-zoomed');
      if (!zoomedFrame) return;
      const viewport = zoomedFrame.querySelector('.md-img-zoom-viewport');
      if (!viewport) return;
      const st = getInlineZoomState(zoomedFrame);
      if (st.scale <= 1.02) return;
      const rect = getViewportRect(zoomedFrame, viewport, false);
      const unit = ev.deltaMode === 1 ? 16 : 1;
      const dx = ev.deltaX * unit;
      const dy = ev.deltaY * unit;
      const next = clampInlinePan(rect.width, rect.height, st.scale, st.tx - dx, st.ty - dy);
      const movedX = Math.abs(next.tx - st.tx) > 0.25;
      const movedY = Math.abs(next.ty - st.ty) > 0.25;
      const mostlyHorizontal = Math.abs(dx) > Math.abs(dy) * 1.15 && Math.abs(dx) > 0.5;
      if (movedX || movedY || mostlyHorizontal) {
        ev.preventDefault();
        st.tx = next.tx;
        st.ty = next.ty;
        scheduleInlineZoom(zoomedFrame, true);
      }
    }, { passive: false });

    document.addEventListener('gesturestart', (ev) => {
      if (!document.getElementById('img-lightbox')?.hidden) return;
      const frame = resolveZoomFrameFromTarget(ev.target);
      if (frame) {
        ev.preventDefault();
        mdGestureFrame = frame;
        mdGestureBase = getInlineZoomState(frame).scale || 1;
        return;
      }
      const refPane = ev.target?.closest?.('.runner-pane-ref-scroll, .ref-drawer-body');
      if (refPane) {
        ev.preventDefault();
        refGesturePane = refPane;
        refGestureBase = refTextScale;
      }
    }, { passive: false });
    document.addEventListener('gesturechange', (ev) => {
      if (mdGestureFrame && Number.isFinite(ev.scale)) {
        ev.preventDefault();
        applyPinchImgScale(mdGestureFrame, mdGestureBase * ev.scale, ev.clientX, ev.clientY);
      } else if (refGesturePane && Number.isFinite(ev.scale)) {
        ev.preventDefault();
        applyRefTextScale(refGestureBase * ev.scale, refGesturePane);
      }
    }, { passive: false });
    document.addEventListener('gestureend', () => {
      mdGestureFrame = null;
      refGesturePane = null;
    }, { passive: true });

    // Click on unzoomed figure or markdown image -> fullscreen lightbox (never hijacks while zoomed in!)
    document.addEventListener('click', (e) => {
      if (e.target?.closest?.('.md-img-zoom-bar')) return;
      const figImg = e.target?.closest?.('.pdf-figure:not([data-pdf-excerpt]) img');
      if (figImg && figImg.src) {
        openLightbox(figImg.src, figImg.alt, { isPdf: true });
        return;
      }

      const mdImg = e.target?.closest?.('.markdown-body img');
      if (mdImg && isZoomableMarkdownImg(mdImg)) {
        const zoomFrame = mdImg.closest('.md-img-zoom-frame');
        if (zoomFrame) {
          const st = getInlineZoomState(zoomFrame);
          if (zoomFrame.classList.contains('is-zoomed') || st.suppressClickUntil > Date.now()) {
            return;
          }
        }
        openLightbox(mdImg.src, mdImg.alt);
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!document.getElementById('img-lightbox')?.hidden) {
          closeLightbox();
          e.preventDefault();
          return;
        }
        const zoomedFrames = document.querySelectorAll('.md-img-zoom-frame.is-zoomed');
        if (zoomedFrames.length) {
          zoomedFrames.forEach((f) => applyPinchImgScale(f, 1));
          e.preventDefault();
          return;
        }
        if (isReferenceDrawerOpen()) {
          closeReferenceDrawer();
          e.preventDefault();
          return;
        }
        if (
          document.body.classList.contains('in-runner')
          && document.body.classList.contains('runner-split-ref')
          && !document.querySelector('dialog[open]')
          && !document.querySelector('[popover]:popover-open:not(#toast)')
          && !document.getElementById('draft-media-menu')?.open
          && document.getElementById('checkin-modal')?.hidden !== false
        ) {
          window.StudyRunner?.closeDockedReference?.();
          e.preventDefault();
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
      const keyLower = e.key.toLowerCase();
      if (keyLower === 'm') {
        const on = soundMasker.toggle();
        toast(on ? `${tr('Sound', 'Lyd')}: ${soundMasker.getSummaryLabel()}` : tr('Sound off', 'Lyd av'));
        e.preventDefault();
      } else if (e.key === ',' && !document.querySelector('dialog[open]')) {
        openSettings();
        e.preventDefault();
      } else if (
        !e.repeat
        && !document.querySelector('dialog[open]')
        && !window.StudySpotlightTour?.isActive?.()
        && !document.body.classList.contains('in-runner')
        && document.getElementById('view-runner')?.hidden !== false
      ) {
        const pauseKey = typeof window.StudyRunner?.getShortcutKey === 'function'
          ? window.StudyRunner.getShortcutKey('pause')
          : 'p';
        if (pauseKey && keyLower === pauseKey) {
          workClock.toggleManualPause();
          e.preventDefault();
        }
      }
    });

    initStudyUiEnhancers();
  }

  // ---------------------------------------------------------------------------
  // Study-OS UI Enhancers: Exam Failure/Retry Controls, WISEflow Logistics Sync,
  // & Blurred Access Lock Gates (safe, idempotent, zero-emoji SVG icons)
  // ---------------------------------------------------------------------------
  const ACCESS_GATE_DISMISS_KEY = 'study-os-access-gate-dismissed-v1';
  let isApplyingEnhancers = false;
  let enhancerRaf = 0;
  let enhancerObserver = null;

  function openAccessUnlockFlow(kind = 'canvas') {
    if (kind === 'code') {
      const btn = document.getElementById('btn-member-library');
      if (btn && typeof btn.onclick === 'function') {
        btn.click();
        return;
      }
      const dlg = document.getElementById('member-dialog');
      if (dlg && typeof dlg.showModal === 'function') {
        if (!dlg.open) dlg.showModal();
        return;
      }
      window.StudyApp?.openBiSyncHub?.();
      return;
    }
    if (kind === 'materials') {
      window.StudyApp?.openBiSyncHub?.({ focusMaterials: true });
      return;
    }
    if (typeof window.StudyApp?.openBiSyncHub === 'function') {
      window.StudyApp.openBiSyncHub();
      return;
    }
    const dlg = document.getElementById('canvas-sync-dialog');
    if (dlg && typeof dlg.showModal === 'function' && !dlg.open) dlg.showModal();
  }

  function getAccessLockState() {
    const isStatic = Boolean(window.StudyApp?.isStaticMode?.());
    if (!isStatic) return null;
    if (window.StudyCommunity?.me?.()?.isAdmin) return null;
    const syncSt = window.StudyApp?.getBiSyncStatus?.() || null;
    const hasCanvasSync = Boolean(syncSt?.hasEverSynced);
    const archiveEnabled = Boolean(window.StudyMembers?.enabled);
    const hasArchivePass = !archiveEnabled || Boolean(window.StudyMembers?.isUnlocked?.());
    const missingCanvas = !hasCanvasSync;
    const missingArchive = archiveEnabled && !hasArchivePass;
    if (!missingCanvas && !missingArchive) return null;
    return { missingCanvas, missingArchive, hasCanvasSync, hasArchivePass };
  }

  function renderAccessLockGateHtml({ context = 'course', courseCode = '', courseTitle = '', compact = false } = {}) {
    const st = getAccessLockState();
    if (!st) return '';
    const badges = [];
    if (st.missingCanvas) {
      badges.push(`<span class="access-lock-pill is-missing-canvas">${icon('alert', { size: 11 })} ${esc(tr('Missing Canvas sync', 'Mangler Canvas-synk'))}</span>`);
    }
    if (st.missingArchive) {
      badges.push(`<span class="access-lock-pill is-missing-archive">${icon('lock', { size: 11 })} ${esc(tr('Missing BI archive access', 'Mangler BI-arkivtilgang'))}</span>`);
    }

    const courseCtx = [courseCode, courseTitle].filter(Boolean).join(' · ');
    const headline = st.missingCanvas && st.missingArchive
      ? tr('Unlock original BI PDFs, figures & Canvas files', 'Lås opp originale BI-PDF-er, figurer og Canvas-filer')
      : st.missingCanvas
      ? tr('Connect Canvas to sync your courses & PDFs', 'Koble til Canvas for å synke fag og PDF-er')
      : tr('Unlock BI archive PDFs & worked solutions', 'Lås opp BI-arkivets PDF-er og løsningsforslag');

    const desc = st.missingCanvas && st.missingArchive
      ? tr(
          'Practice questions stay open, while original exam PDFs and handouts stay locked until you sync Canvas or enter a class access code.',
          'Øvingsoppgaver er åpne, mens originale eksamens-PDF-er og filer er låst til du synker Canvas eller legger inn tilgangskode.'
        )
      : st.missingCanvas
      ? tr(
          'Run a 30-second Canvas sync to pull your live course files, assignment deadlines, and inline PDF pages.',
          'Kjør en 30-sekunders Canvas-synk for å hente emnefiler, frister og innebygde PDF-sider.'
        )
      : tr(
          'Enter your class access code (e.g. BI2026) or drop your own downloaded PDFs privately in this browser.',
          'Skriv inn klassens tilgangskode (f.eks. BI2026) eller slipp dine egne nedlastede PDF-er privat i nettleseren.'
        );

    const primaryAction = st.missingCanvas
      ? { kind: 'canvas', label: tr('Sync Canvas Now →', 'Synk Canvas nå →') }
      : { kind: 'code', label: tr('Enter Access Code →', 'Skriv inn tilgangskode →') };
    const secondaryAction = st.missingCanvas && st.missingArchive
      ? { kind: 'code', label: tr('Unlock with Access Code', 'Lås opp med kode') }
      : st.missingArchive
      ? { kind: 'materials', label: tr('Attach Local PDF', 'Legg til lokal PDF') }
      : null;

    const previewHeader = courseCtx || (context === 'exams'
      ? 'Official BI Past Exam · Worked Solution PDF'
      : 'Course Source PDF · Exam Figures & Handouts');

    return `
      <aside class="access-lock-gate${compact ? ' is-compact' : ''}" data-access-lock-gate="${esc(context)}" aria-label="${esc(headline)}">
        <div class="access-lock-preview" aria-hidden="true">
          <div class="access-lock-preview-head">
            <span class="access-lock-preview-tag">${esc(previewHeader)}</span>
            <span class="access-lock-preview-page">PDF p. 4 / 12</span>
          </div>
          <div class="access-lock-preview-lines">
            <div class="access-lock-line is-title"></div>
            <div class="access-lock-line is-wide"></div>
            <div class="access-lock-line is-med"></div>
            <div class="access-lock-preview-grid">
              <div class="access-lock-box"><span>Exhibit 2.1 · Income Statement</span></div>
              <div class="access-lock-box"><span>Worked Rubric · Step 1–4</span></div>
            </div>
          </div>
        </div>
        <div class="access-lock-overlay">
          <div class="access-lock-icon-badge" aria-hidden="true">${icon('lock', { size: 17 })}</div>
          <div class="access-lock-copy">
            <div class="access-lock-pills">${badges.join('')}</div>
            <strong class="access-lock-title">${esc(headline)}</strong>
            <p class="access-lock-desc">${esc(desc)}</p>
          </div>
          <div class="access-lock-actions">
            <button type="button" class="primary-btn access-lock-cta" data-access-lock-cta="${esc(primaryAction.kind)}">${esc(primaryAction.label)}</button>
            ${secondaryAction ? `<button type="button" class="ghost-btn access-lock-secondary" data-access-lock-cta="${esc(secondaryAction.kind)}">${esc(secondaryAction.label)}</button>` : ''}
            <button type="button" class="mini-tool-btn access-lock-dismiss" data-access-lock-dismiss="1" aria-label="${esc(tr('Dismiss access notice for this session', 'Skjul melding for denne økten'))}" title="${esc(tr('Dismiss for this session', 'Skjul for denne økten'))}">${icon('x', { size: 13 })}</button>
          </div>
        </div>
      </aside>
    `;
  }

  function bindAccessLockGateEvents(gateEl) {
    if (!gateEl || gateEl.dataset.lockBound === '1') return;
    gateEl.dataset.lockBound = '1';
    gateEl.querySelectorAll('[data-access-lock-cta]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openAccessUnlockFlow(btn.dataset.accessLockCta || 'canvas');
      });
    });
    gateEl.querySelector('[data-access-lock-dismiss]')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      try { sessionStorage.setItem(ACCESS_GATE_DISMISS_KEY, '1'); } catch {}
      document.querySelectorAll('[data-access-lock-gate]').forEach((el) => el.remove());
    });
  }

  function enhanceAccessLockGates() {
    let dismissed = false;
    try { dismissed = sessionStorage.getItem(ACCESS_GATE_DISMISS_KEY) === '1'; } catch {}
    const st = dismissed ? null : getAccessLockState();
    if (!st) {
      document.querySelectorAll('[data-access-lock-gate]').forEach((el) => el.remove());
      return;
    }

    const sig = `${st.missingCanvas ? '1' : '0'}:${st.missingArchive ? '1' : '0'}`;

    // 1. Course Explorer view
    const coursePanel = document.querySelector('#course-explorer-root > .panel');
    if (coursePanel) {
      const existing = coursePanel.querySelector('[data-access-lock-gate="course"]');
      if (!existing || existing.dataset.lockSig !== sig) {
        if (existing) existing.remove();
        const headingText = coursePanel.querySelector('h2')?.textContent?.trim() || '';
        const parts = headingText.split('·').map((s) => s.trim());
        const html = renderAccessLockGateHtml({
          context: 'course',
          courseCode: parts[0] || '',
          courseTitle: parts.slice(1).join(' · ') || '',
          compact: false,
        });
        if (html) {
          const wrap = document.createElement('div');
          wrap.innerHTML = html.trim();
          const gate = wrap.firstElementChild;
          if (gate) {
            gate.dataset.lockSig = sig;
            const anchor = coursePanel.querySelector('.exp-status-tabs');
            if (anchor) anchor.before(gate);
            else coursePanel.appendChild(gate);
            bindAccessLockGateEvents(gate);
          }
        }
      }
    }

    // 2. Exams Hub view
    const examsRoot = document.getElementById('exams-hub-root');
    if (examsRoot && examsRoot.querySelector('.exam-course-card')) {
      const existing = examsRoot.querySelector('[data-access-lock-gate="exams"]');
      if (!existing || existing.dataset.lockSig !== sig) {
        if (existing) existing.remove();
        const html = renderAccessLockGateHtml({ context: 'exams', compact: true });
        if (html) {
          const wrap = document.createElement('div');
          wrap.innerHTML = html.trim();
          const gate = wrap.firstElementChild;
          if (gate) {
            gate.dataset.lockSig = sig;
            const firstCourse = examsRoot.querySelector('.exam-course-card');
            if (firstCourse) firstCourse.before(gate);
            else examsRoot.appendChild(gate);
            bindAccessLockGateEvents(gate);
          }
        }
      }
    }
  }

  function resolveExamFailureSummary(courseId, examId) {
    const cid = String(courseId || '');
    const eid = String(examId || '');
    if (!cid || !eid) return null;

    if (typeof window.StudyRunner?.getExamFailureSummary === 'function') {
      try {
        const raw = window.StudyRunner.getExamFailureSummary(cid, eid);
        if (raw && typeof raw === 'object') {
          const failedIds = Array.isArray(raw.failedIds) ? raw.failedIds.filter(Boolean) : [];
          const aiAssistedIds = Array.isArray(raw.aiAssistedIds) ? raw.aiAssistedIds.filter(Boolean) : [];
          const recentAiIds = Array.isArray(raw.recentAiIds) ? raw.recentAiIds.filter(Boolean) : [];
          return {
            failedIds,
            aiAssistedIds,
            recentAiIds,
            hoursSinceLatestAi: Number.isFinite(Number(raw.hoursSinceLatestAi)) ? Number(raw.hoursSinceLatestAi) : null,
            totalQuestions: Math.max(0, Number(raw.totalQuestions || 0)),
            passedCount: Math.max(0, Number(raw.passedCount || 0)),
            completedAttempts: Math.max(0, Number(raw.completedAttempts || 0)),
            flawless: Boolean(raw.flawless),
            hasCompletedAttempt: Boolean(raw.hasCompletedAttempt),
            bestGrade: raw.bestGrade ?? null,
            lastCompletedAt: raw.lastCompletedAt,
            attemptedAt: raw.attemptedAt,
            lastRetryMs: raw.lastRetryMs,
            pendingRetry: raw.pendingRetry,
            isMidRetry: Boolean(raw.isMidRetry),
            fromRunner: true,
          };
        }
      } catch {}
    }

    // Safe local fallback when StudyRunner.getExamFailureSummary is unavailable
    const resMap = window.StudyApp?.getExamResultsMap?.() || {};
    const saved = resMap[`${cid}:${eid}`] || null;
    const paused = window.StudyRunner?.getRun?.() || null;
    const isPausedSame = Boolean(
      paused
      && !paused.paperSubmitted
      && paused.mode === 'exam'
      && paused.courseMeta?.courseId === cid
      && String(paused.examCollectionId || '') === eid
    );
    const completedAttempts = Number(saved?.completedAttempts || 0);
    const hasCompletedAttempt = completedAttempts > 0
      || Boolean(saved && Number(saved.gradedCount || 0) > 0 && Number(saved.totalCount || 0) > 0 && Number(saved.gradedCount) >= Number(saved.totalCount));
    const failedIds = Array.isArray(saved?.failedIds) ? saved.failedIds.filter(Boolean) : [];
    const aiAssistedIds = Array.isArray(saved?.aiAssistedIds) ? saved.aiAssistedIds.filter(Boolean) : [];
    const totalQuestions = Math.max(0, Number(saved?.totalCount || 0));
    const passedCount = Math.max(0, Number(saved?.passedCount ?? (totalQuestions ? totalQuestions - failedIds.length : 0)));
    const isMidRetry = Boolean(
      (isPausedSame && (paused?.retryFailedOnly || !hasCompletedAttempt))
      || saved?.isMidRetry
    );
    return {
      failedIds,
      aiAssistedIds,
      recentAiIds: [],
      hoursSinceLatestAi: null,
      totalQuestions,
      passedCount,
      hasCompletedAttempt,
      bestGrade: saved?.bestPct != null && hasCompletedAttempt
        ? (window.StudyApp?.gradeFromPct?.(Number(saved.bestPct)) || null)
        : null,
      isMidRetry,
      fromRunner: false,
    };
  }

  function normalizeGradeObj(bestGrade) {
    if (!bestGrade) return null;
    if (typeof bestGrade === 'string') {
      const m = bestGrade.trim().match(/^([A-F])(?:\s*[·•:-]\s*(\d{1,3})%?)?/i);
      if (!m) return null;
      const letter = m[1].toUpperCase();
      return {
        letter,
        pct: m[2] != null ? Number(m[2]) : null,
        cls: `grade-${letter.toLowerCase()}`,
      };
    }
    if (typeof bestGrade === 'object' && bestGrade.letter) {
      const letter = String(bestGrade.letter).trim().toUpperCase();
      if (!/^[A-F]$/.test(letter)) return null;
      return {
        letter,
        pct: Number.isFinite(Number(bestGrade.pct)) ? Math.round(Number(bestGrade.pct)) : null,
        cls: bestGrade.cls || `grade-${letter.toLowerCase()}`,
      };
    }
    return null;
  }

  async function launchExamCardRun({ courseId, examId, title, durMin, onlyQuestionIds = null, retryFailedOnly = false, freshExamSit = false, lastCompletedAt = '', examDateIso = '' }) {
    try {
      const catalog = window.StudyApp?.getCatalog?.() || [];
      const courseMeta = catalog.find((c) => c.courseId === courseId) || null;
      const bank = typeof window.StudyApp?.ensureCourseBank === 'function'
        ? await window.StudyApp.ensureCourseBank(courseId)
        : null;
      const colObj = (bank?.collections || []).find((c) => String(c.id) === String(examId)) || null;
      const allCollQids = (bank?.questions || [])
        .filter((q) => q.available !== false && String(q.collectionId) === String(examId))
        .map((q) => q.id);
      const targetIds = Array.isArray(onlyQuestionIds) && onlyQuestionIds.length
        ? onlyQuestionIds
        : allCollQids;
      if (!targetIds.length) {
        toast('No questions available for that exam run.');
        return;
      }
      let examStyle = 'guided';
      try {
        examStyle = localStorage.getItem('study-os-exam-style-v1') === 'blind' ? 'blind' : 'guided';
      } catch {}
      const resolvedDur = Number(durMin || colObj?.durationMinutes || courseMeta?.examInfo?.durationMinutes || 180);
      const baseTitle = title || colObj?.title || 'Exam';
      const payload = {
        courseId,
        examId,
        courseMeta,
        bank,
        questionIds: allCollQids.length ? allCollQids : targetIds,
        fullExamQuestionIds: allCollQids.length ? allCollQids : targetIds,
        mode: 'exam',
        examStyle: retryFailedOnly ? 'guided' : examStyle,
        examCollectionId: colObj?.id || examId,
        examTitle: retryFailedOnly ? `${baseTitle} · Retry Failed` : baseTitle,
        durationMinutes: resolvedDur,
        retryFailedOnly: Boolean(retryFailedOnly),
        profile: 'exam',
        lastCompletedAt: lastCompletedAt || '',
        examDateIso: examDateIso || courseMeta?.examInfo?.date || '',
      };
      if (!retryFailedOnly) {
        payload.freshExamSit = Boolean(freshExamSit);
      }
      if (retryFailedOnly && Array.isArray(onlyQuestionIds) && onlyQuestionIds.length) {
        payload.onlyQuestionIds = [...onlyQuestionIds];
      }
      if (typeof window.StudyRunner?.startRun !== 'function') {
        toast('Exam runner is still loading — try again in a moment.');
        return;
      }
      const res = window.StudyRunner.startRun(payload);
      if (res === null) return;
      if (retryFailedOnly) {
        const curRun = window.StudyRunner.getRun?.();
        const count = curRun?.questionIds?.length || targetIds.length;
        const skipped = Number(curRun?.retrySkippedCooling || 0);
        const verb = curRun?.retryContinuing ? 'Resuming' : (skipped > 0 ? 'Continuing' : 'Retrying');
        const noun = curRun?.retryContinuing ? 'untouched retry' : 'failed / AI-assisted';
        toast(`${verb} ${count} ${noun} task${count === 1 ? '' : 's'}${skipped > 0 ? ` · ${skipped} recently attempted left to cool` : ''}.`);
      } else if (freshExamSit) {
        toast('Fresh exam retake started — previous attempt saved in history.');
      }
    } catch (err) {
      toast(err?.message || 'Could not start exam run.');
    }
  }

  function enhanceExamCards(rootEl = document.getElementById('exams-hub-root')) {
    if (!rootEl) return;
    const cards = rootEl.querySelectorAll('.exam-pack-card[data-sit-course][data-sit-coll]');
    if (!cards.length) return;

    const GRADE_RANK = { A: 5, B: 4, C: 3, D: 2, E: 1, F: 0 };

    cards.forEach((card) => {
      const courseId = card.dataset.sitCourse || '';
      const examId = card.dataset.sitColl || '';
      if (!courseId || !examId) return;
      const summary = resolveExamFailureSummary(courseId, examId);
      if (!summary) return;

      const failCount = summary.failedIds.length;
      const aiCount = summary.aiAssistedIds.length;
      const bestG = normalizeGradeObj(summary.bestGrade);
      const compCount = Math.max(Number(summary.completedAttempts || 0), Number(card.dataset.sitCompCount || 0));
      const lastDoneIso = summary.lastCompletedAt || card.dataset.sitCompletedAt || summary.lastActivityAt || '';
      const examDateIso = card.dataset.sitExamDate || '';
      const spacingGuardOn = window.StudyRunner?.isSpacingGuardEnabled
        ? Boolean(window.StudyRunner.isSpacingGuardEnabled())
        : (() => {
            try { return JSON.parse(localStorage.getItem('study-os-runner-ui-v1') || '{}')?.spacingGuard !== false; }
            catch { return true; }
          })();
      const retry = spacingGuardOn
        ? window.StudyRunner?.retryWindow?.({ ...summary, completedAttempts: compCount }, summary.failedIds, courseId, examDateIso, lastDoneIso)
        : null;
      const retryAge = summary.lastRetryMs ? window.StudyCore?.formatTimeSinceCompact?.(summary.lastRetryMs) : '';
      const spacingStatus = retry?.next;
      const mixed = retry?.ready.length > 0 && retry.ready.length < failCount;
      const elapsedBucket = spacingStatus?.elapsedHours != null ? Math.floor(spacingStatus.elapsedHours * 60) : -1;
      const sig = [
        failCount,
        aiCount,
        summary.totalQuestions,
        summary.passedCount,
        compCount,
        summary.hasCompletedAttempt ? 1 : 0,
        summary.isMidRetry ? 1 : 0,
        bestG ? `${bestG.letter}:${bestG.pct ?? ''}` : '',
        summary.fromRunner ? 1 : 0,
        spacingGuardOn ? 1 : 0,
        spacingStatus?.state || 'none',
        elapsedBucket, retryAge, retry?.ready.length, retry?.continuing, summary.failedIds.join(','),
      ].join('|');

      if (card.dataset.studyosExamSig === sig) return;
      card.dataset.studyosExamSig = sig;

      const topRow = card.querySelector('.exam-pack-top');
      const medalEl = topRow?.querySelector('.exam-grade-medal') || null;
      const bodyEl = card.querySelector('.exam-pack-body');

      // 1. Fix stuck 'F' badge during mid-retry or incomplete exam attempt
      const shouldHideHardGrade = summary.isMidRetry || (summary.fromRunner && !summary.hasCompletedAttempt);
      if (shouldHideHardGrade) {
        const retryLabel = summary.isMidRetry && summary.totalQuestions > 0
          ? `Retry ${summary.passedCount}/${summary.totalQuestions}`
          : summary.passedCount > 0 && summary.totalQuestions > 0
          ? `In Progress · ${summary.passedCount}/${summary.totalQuestions}`
          : 'In Progress';
        if (medalEl) {
          const pill = document.createElement('span');
          pill.className = 'exam-status-pill is-prog exam-retry-status-pill';
          pill.dataset.examStatusOverride = '1';
          pill.textContent = retryLabel;
          pill.title = 'Complete the full exam attempt or finish retrying failed items to compute a final BI grade.';
          medalEl.replaceWith(pill);
        } else {
          const existingProgPill = topRow?.querySelector('.exam-status-pill');
          if (existingProgPill && summary.isMidRetry) {
            existingProgPill.className = 'exam-status-pill is-prog exam-retry-status-pill';
            existingProgPill.textContent = retryLabel;
          }
        }
        const stuckBestF = card.querySelector('.exam-best-label .exam-inline-grade.grade-f');
        if (stuckBestF) {
          const bestWrap = stuckBestF.closest('.exam-best-label');
          if (bestWrap) {
            bestWrap.className = 'exam-best-label muted';
            bestWrap.textContent = retryLabel;
          }
        }
        const progStat = card.querySelector('.exam-card-prog-stat strong');
        if (progStat && /^Grade\s+F\b/i.test(progStat.textContent || '')) {
          progStat.textContent = retryLabel;
        }
        const progFill = card.querySelector('.exam-prog-fill.grade-f');
        if (progFill) progFill.classList.remove('grade-f');
      } else if (summary.hasCompletedAttempt && bestG && failCount === 0 && medalEl) {
        const currentLetter = (medalEl.querySelector('b')?.textContent || '').trim().replace(/[^A-F]/gi, '').toUpperCase();
        if (currentLetter && (GRADE_RANK[bestG.letter] ?? -1) > (GRADE_RANK[currentLetter] ?? -1)) {
          medalEl.className = `exam-grade-medal ${bestG.cls}`;
          const star = bestG.letter === 'A' ? `${icon('star', { size: 11 })} ` : '';
          medalEl.innerHTML = `<b>${star}${esc(bestG.letter)}</b>${bestG.pct != null ? `<small>${bestG.pct}%</small>` : ''}`;
        }
      }

      card.querySelectorAll('.exam-retry-age').forEach((el) => el.remove());

      // 2. Motivating mastery / missed pill (avoid gloomy red spam on passing papers!)
      card.querySelectorAll('[data-exam-fail-badge]').forEach((el) => el.remove());
      const isPassingPaper = Boolean(summary.hasCompletedAttempt && bestG && bestG.letter !== 'F');
      if (failCount > 0 && bodyEl) {
        const badgeLabel = aiCount > 0 && aiCount >= failCount
          ? `${aiCount} AI-assisted · retry solo`
          : isPassingPaper
          ? `${failCount} left for 100% ★`
          : aiCount > 0
          ? `${failCount} to fix (${aiCount} AI)`
          : `${failCount} to review`;
        const hrsNote = summary.hoursSinceLatestAi != null
          ? ` · last AI assist ${Math.max(0, Math.round(summary.hoursSinceLatestAi))}h ago`
          : '';
        const badgeTip = `${failCount} task${failCount === 1 ? '' : 's'} remaining for 100% Flawless${aiCount > 0 ? ` (${aiCount} AI-assisted${hrsNote})` : ''}`;
        const pillWrap = document.createElement('div');
        pillWrap.className = 'exam-fail-row';
        pillWrap.dataset.examFailBadge = '1';
        const pillCls = isPassingPaper ? 'exam-to-perfect-pill' : 'exam-fail-pill';
        const pillIco = isPassingPaper ? icon('star', { size: 11 }) : icon('alert', { size: 11 });
        pillWrap.innerHTML = `<span class="${pillCls}" title="${esc(badgeTip)}">${pillIco} ${esc(badgeLabel)}</span>`;
        const metaEl = bodyEl.querySelector('.exam-pack-meta');
        if (metaEl) metaEl.after(pillWrap);
        else bodyEl.appendChild(pillWrap);
      }

      // 3. Motivating "Fix N → 100% ★" & "Retake #N" action bar
      card.querySelectorAll('.exam-card-quick-actions').forEach((el) => el.remove());
      const nextRunNum = Math.max(2, compCount + 1);
      const hasAttempted = Boolean(
        summary.hasCompletedAttempt
        || summary.passedCount > 0
        || failCount > 0
        || card.classList.contains('is-completed')
        || card.classList.contains('is-grade-a')
        || card.classList.contains('is-in-progress')
        || Boolean(card.querySelector('.exam-grade-medal'))
      );
      if (failCount > 0 || hasAttempted) {
        const actionsBar = document.createElement('div');
        actionsBar.className = 'exam-card-quick-actions';
        const btnHtml = [];
        if (failCount > 0) {
          const coolingCount = Math.max(0, failCount - (retry?.ready?.length ?? failCount));
          const effectiveReady = Boolean(retry?.continuing || mixed);
          const spState = effectiveReady ? 'ready' : (spacingStatus?.state || 'none');
          const spCls = spState !== 'none' ? ` is-${spState}` : '';
          const fixCls = `${isPassingPaper ? 'exam-fix-btn' : 'exam-retry-failed-btn'}${spCls}`;
          const fixLbl = retry?.continuing
            ? `Resume · ${retry.ready.length} untouched`
            : mixed
            ? `Continue · ${retry.ready.length} ready`
            : spState === 'cooling'
            ? `Fix ${failCount} · ${spacingStatus.pillSuffix}`
            : spState === 'ready'
            ? `Fix ${failCount} · Ready ★`
            : spState === 'due'
            ? `Fix ${failCount} · ${spacingStatus.pillSuffix}`
            : (isPassingPaper ? `Fix ${failCount} → 100% ★` : `Fix Missed (${failCount})`);
          const fixTip = retry?.continuing
            ? `Resume your ${retry.ready.length} untouched retry question${retry.ready.length === 1 ? '' : 's'}${coolingCount > 0 ? ` (${coolingCount} recently attempted skipped to cool)` : ''}.`
            : mixed
            ? `Continue with ${retry.ready.length} ready question${retry.ready.length === 1 ? '' : 's'} — ${coolingCount} recently retried item${coolingCount === 1 ? '' : 's'} left to cool.`
            : spacingStatus?.tooltip
            || `Retry ${failCount} missed question${failCount === 1 ? '' : 's'} blind`;
          btnHtml.push(`<button type="button" class="${fixCls}" data-exam-retry-failed="1" title="${esc(fixTip)}">${icon(spState === 'cooling' ? 'clock' : 'refresh', { size: 12 })} ${esc(fixLbl)}</button>`);
        }
        if (hasAttempted) {
          const retakeLbl = compCount > 0 ? `Retake #${nextRunNum}` : 'Fresh Sit';
          btnHtml.push(`<button type="button" class="exam-retake-btn" data-exam-retake="1">${icon('play', { size: 12 })} ${esc(retakeLbl)}</button>`);
        }
        actionsBar.innerHTML = btnHtml.join('');

        const stopAndHandle = (btn, handler) => {
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            ev.preventDefault();
            handler();
          });
          btn.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.stopPropagation();
              ev.preventDefault();
              handler();
            }
          });
        };

        const title = card.dataset.sitTitle || card.querySelector('.exam-pack-title')?.textContent?.trim() || 'Exam';
        const durMin = Number(card.dataset.sitDur || 0);

        const retryBtn = actionsBar.querySelector('[data-exam-retry-failed]');
        if (retryBtn) {
          stopAndHandle(retryBtn, () => launchExamCardRun({
            courseId,
            examId,
            title,
            durMin,
            onlyQuestionIds: summary.failedIds,
            retryFailedOnly: true,
            freshExamSit: false,
            lastCompletedAt: lastDoneIso,
            examDateIso,
          }));
        }
        const retakeBtn = actionsBar.querySelector('[data-exam-retake]');
        if (retakeBtn) {
          stopAndHandle(retakeBtn, () => launchExamCardRun({
            courseId,
            examId,
            title,
            durMin,
            onlyQuestionIds: null,
            retryFailedOnly: false,
            freshExamSit: true,
          }));
        }

        const ctaBox = card.querySelector('.exam-card-prog-cta');
        if (retryAge || retry?.continuing || mixed) {
          const coolingCount = Math.max(0, failCount - (retry?.ready?.length ?? failCount));
          const age = document.createElement('div');
          age.className = 'muted exam-retry-age';
          const parts = [];
          if (retryAge) parts.push(`${icon('clock', { size: 11 })}<span>Retried ${esc(retryAge)}</span>`);
          if (retry?.continuing) parts.push(`<span class="retry-split-chip">${retry.ready.length} untouched</span>`);
          else if (mixed) parts.push(`<span class="retry-split-chip">${retry.ready.length} ready</span>`);
          if (coolingCount > 0 && (retry?.continuing || mixed)) {
            parts.push(`<span class="retry-cool-chip">${coolingCount} cooling</span>`);
          }
          age.innerHTML = parts.join('');
          if (ctaBox) ctaBox.before(age);
          else card.appendChild(age);
        }
        if (ctaBox) ctaBox.before(actionsBar);
        else card.appendChild(actionsBar);
      }
    });
  }

  function triggerWiseflowLogisticsSync(btn) {
    if (btn && btn.disabled) return;
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.classList.add('is-syncing');
      btn.innerHTML = `${icon('refresh', { size: 12, cls: 'is-spin' })} ${esc(tr('Syncing…', 'Synker…'))}`;
    }

    let settled = false;
    const finish = (msg) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onReply);
      clearTimeout(fallbackTimer);
      if (btn) {
        btn.disabled = false;
        btn.classList.remove('is-syncing');
        if (origHtml) btn.innerHTML = origHtml;
      }
      if (msg) toast(msg, 4200);
    };

    const requestId = `wf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const onReply = (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const d = event.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'STUDYOS_WISEFLOW_LOGISTICS') {
        // Handled & toasted directly by StudyApp's bridge listener — just clear loading state
        finish('');
        scheduleStudyUiEnhancements();
        return;
      }
      if (
        d.type === 'STUDYOS_WISEFLOW_SYNC_ACK'
        || d.type === 'STUDYOS_WISEFLOW_SYNC_RESULT'
        || d.type === 'STUDYOS_WISEFLOW_SYNC_COMPLETE'
        || d.type === 'STUDY_OS_SYNC_COMPLETE'
      ) {
        if (d.ok === false || d.error) {
          finish(d.error || tr('Could not sync WISEflow — sign in to WISEflow in Chrome and try again.', 'Kunne ikke synke WISEflow — logg inn på WISEflow i Chrome og prøv igjen.'));
        } else {
          finish(tr('WISEflow exam logistics synced.', 'WISEflow eksamenslogistikk synket.'));
        }
      }
    };

    window.addEventListener('message', onReply);
    const hasExt = Boolean(document.documentElement.dataset.studyOsSyncExt);
    const fallbackTimer = setTimeout(() => {
      finish(
        hasExt
          ? tr('Update the Study-OS Chrome extension to enable 1-click WISEflow sync — or click Log Seat to enter it manually.', 'Oppdater Study-OS Chrome-utvidelsen for 1-klikks WISEflow-synk — eller klikk Logg plass.')
          : tr('Install the Study-OS Chrome extension to sync WISEflow seats automatically — or click Log Seat to add manually.', 'Installer Study-OS Chrome-utvidelsen for automatisk WISEflow-synk — eller klikk Logg plass.')
      );
    }, hasExt ? 3500 : 1200);

    try {
      window.postMessage(
        { source: 'studyos-page', type: 'STUDYOS_REQUEST_WISEFLOW_SYNC', requestId },
        window.location.origin
      );
    } catch {
      finish(tr('Could not message the Study-OS extension. Try clicking Log Seat instead.', 'Kunne ikke kontakte Study-OS-utvidelsen. Prøv Logg plass i stedet.'));
    }
  }

  function enhanceLogisticsStrips() {
    const strips = document.querySelectorAll('.exam-logistics-strip:not([hidden])');
    if (!strips.length) return;
    strips.forEach((strip) => {
      strip.querySelectorAll('.el-card .el-actions').forEach((actions) => {
        if (actions.querySelector('[data-sync-wiseflow]')) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'el-btn el-btn-sync-wiseflow';
        btn.dataset.syncWiseflow = '1';
        if (!document.getElementById('btn-sync-wiseflow-logistics')) {
          btn.id = 'btn-sync-wiseflow-logistics';
        }
        btn.title = tr('Sync room, seat & candidate number from WISEflow via Study-OS Chrome extension', 'Synk rom, plass og kandidatnummer fra WISEflow via Study-OS Chrome-utvidelsen');
        btn.innerHTML = `${icon('refresh', { size: 12 })} ${esc(tr('Sync WISEflow', 'Synk WISEflow'))}`;
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          triggerWiseflowLogisticsSync(btn);
        });
        const verifyBtn = actions.querySelector('.el-btn-verify');
        if (verifyBtn) verifyBtn.after(btn);
        else actions.prepend(btn);
      });
    });
  }

  function refreshStudyUiEnhancements() {
    if (isApplyingEnhancers) return;
    isApplyingEnhancers = true;
    try {
      enhanceExamCards();
      enhanceLogisticsStrips();
      enhanceAccessLockGates();
    } catch {} finally {
      isApplyingEnhancers = false;
    }
  }

  function scheduleStudyUiEnhancements() {
    if (isApplyingEnhancers || enhancerRaf) return;
    enhancerRaf = requestAnimationFrame(() => {
      enhancerRaf = 0;
      refreshStudyUiEnhancements();
    });
  }

  function initStudyUiEnhancers() {
    if (enhancerObserver) return;
    const host = document.getElementById('main-content') || document.body;
    if (!host || typeof MutationObserver === 'undefined') {
      refreshStudyUiEnhancements();
      return;
    }
    enhancerObserver = new MutationObserver((mutations) => {
      if (isApplyingEnhancers) return;
      for (const m of mutations) {
        const t = m.target;
        if (!(t instanceof Element)) continue;
        if (
          t.closest('#exams-hub-root, #course-explorer-root, .exam-logistics-strip')
          || t.id === 'view-home'
          || t.id === 'view-exams'
          || t.id === 'view-course'
          || t.id === 'main-content'
        ) {
          scheduleStudyUiEnhancements();
          return;
        }
      }
    });
    enhancerObserver.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden'],
    });
    window.addEventListener('message', (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const t = event.data?.type;
      if (t === 'STUDY_OS_SYNC_COMPLETE' || t === 'STUDYOS_WISEFLOW_LOGISTICS' || t === 'STUDYOS_WISEFLOW_SYNC_COMPLETE' || t === 'STUDYOS_WISEFLOW_SYNC_RESULT') {
        scheduleStudyUiEnhancements();
      }
    });
    scheduleStudyUiEnhancements();
  }

  function formatSyncAge(rawTs, nowMs = Date.now()) {
    const ms = typeof rawTs === 'number' ? rawTs : Date.parse(String(rawTs || ''));
    if (!Number.isFinite(ms) || ms <= 0) return null;
    const isNb = (typeof window !== 'undefined' && window.StudyI18n?.getLang?.() === 'nb');
    const loc = isNb ? 'nb-NO' : 'en-GB';
    const pick = (en, nb) => (isNb ? nb : en);
    const diffMs = Math.max(0, Number(nowMs) - ms);
    const diffMin = Math.floor(diffMs / 60_000);
    let short = '';
    if (diffMin < 2) {
      short = pick('just now', 'akkurat nå');
    } else if (diffMin < 60) {
      short = pick(`${diffMin}m ago`, `for ${diffMin}m siden`);
    } else if (diffMin < 24 * 60) {
      short = pick(`${Math.floor(diffMin / 60)}h ago`, `for ${Math.floor(diffMin / 60)}t siden`);
    } else {
      const days = Math.floor(diffMin / (24 * 60));
      const hrs = Math.floor((diffMin % (24 * 60)) / 60);
      short = hrs > 0 && days < 60
        ? pick(`${days}d ${hrs}h ago`, `for ${days}d ${hrs}t siden`)
        : pick(`${days}d ago`, `for ${days}d siden`);
    }
    let full = '';
    try {
      full = `${pick('Last synced', 'Sist synket')} ${new Intl.DateTimeFormat(loc, {
        timeZone: 'Europe/Oslo',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(ms))} Oslo`;
    } catch {
      full = `${pick('Last synced', 'Sist synket')} ${short}`;
    }
    return { short, full, ms };
  }

  const PUBLIC_SHARE_ORIGIN = 'https://studyos.no';
  function publicShareOrigin() {
    const host = String(window.location?.hostname || '').toLowerCase();
    const isLocal = !host || host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || window.location?.protocol === 'file:';
    return isLocal ? PUBLIC_SHARE_ORIGIN : window.location.origin;
  }
  function publicShareBase() {
    const origin = publicShareOrigin();
    if (origin !== window.location.origin) return `${origin}/`;
    const p = window.location.pathname || '/';
    return `${origin}${p === '/index.html' ? '/' : p}`;
  }

  function renderInlineMath(text) {
    const raw = String(text ?? '');
    if (!raw || (!raw.includes('$') && !raw.includes('\\('))) return esc(raw);
    const cache = renderInlineMath._cache || (renderInlineMath._cache = new Map());
    const katexReady = window.katex ? '1' : '0';
    const key = `${katexReady}:${raw}`;
    const hit = cache.get(key);
    if (hit !== undefined) {
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    const re = /\$(?!\s)([^$\n]+?)(?<!\s)\$|\\\(([^\n]+?)\\\)/g;
    let out = '';
    let last = 0;
    let m;
    while ((m = re.exec(raw)) !== null) {
      out += esc(raw.slice(last, m.index));
      const tex = (m[1] ?? m[2] ?? '').trim();
      // Preserve bare currency ranges like "$1,200/seat ... $950/seat" or "$50 to $80" if the match looks like prose between two prices
      const isCurrencyProse = m[1] !== undefined && looksLikeCurrencyProse(tex);
      if (isCurrencyProse || !tex) {
        out += esc(m[0]);
      } else if (window.katex) {
        try {
          out += window.katex.renderToString(tex, { displayMode: false, throwOnError: false, strict: false });
        } catch {
          out += `<code>${esc(tex)}</code>`;
        }
      } else {
        out += `<code>${esc(tex)}</code>`;
      }
      last = m.index + m[0].length;
    }
    out += esc(raw.slice(last));
    if (cache.size >= 600) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, out);
    return out;
  }

  return {
    esc,
    icon,
    publicShareOrigin,
    publicShareBase,
    examLabel,
    clockSec,
    minLabel,
    formatSyncAge,
    headingSlug,
    cleanOutlineTitle,
    renderInlineMath,
    renderMermaidFlowchartHtml,
    renderMarkdownWithMath,
    renderNoteProgressive,
    findRelevantReferenceHeadings,
    buildOutlineTreeHtml,
    bindOutlineSearchKeyboard,
    collectOutlineSearchMatches,
    evaluateOutlineSearchMatch,
    getRefSearchSort,
    setRefSearchSort,
    buildTocChapterTree,
    lookupSectionHierarchy,
    renderConceptMapHtml,
    renderBreakPerformanceHtml,
    referenceIndex,
    highlightReference,
    renderContinuousNeededSectionsHtml,
    shortSectionChipLabel,
    toast,
    applyTheme,
    setTheme,
    getThemeMode,
    toggleTheme,
    togglePdfDark,
    openSettings,
    closeSettings,
    updateSettingsIndicators,
    openReferenceDrawer,
    closeReferenceDrawer,
    isReferenceDrawerOpen,
    focusReferenceDrawerSearch,
    syncReferenceDrawerForQuestion,
    openLightbox,
    closeLightbox,
    scrollContainerToPrimaryRef,
    normalizeHeadingForMatch,
    bindGlobalChrome,
    enhanceExamCards,
    enhanceLogisticsStrips,
    enhanceAccessLockGates,
    renderAccessLockGateHtml,
    triggerWiseflowLogisticsSync,
    refreshStudyUiEnhancements,
    workClock,
    devMode,
    soundMasker,
  };
})());
