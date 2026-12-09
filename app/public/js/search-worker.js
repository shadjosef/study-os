/* Study-OS Global Command Palette (⌘K) — Off-Main-Thread Rust/WASM Search Worker
 * Loads /wasm/studyos_search.wasm (~39 KB zero-dep Rust binary) and indexes all
 * 1,405+ practice questions, reference notes, courses, and 1,600 Emnebase courses
 * lazily on first ⌘K open with <2ms fuzzy + Norwegian-diacritic-folded queries.
 */
'use strict';

let wasmExports = null;
let wasmMemory = null;
let inView = null;
let outView = null;
let maxInBytes = 65536;
let maxResults = 64;
let backend = 'js-fallback';

const encoder = new TextEncoder();
const docsById = new Map();
const seenKeys = new Set();
let nextDocId = 1;
const counts = { courses: 0, notes: 0, questions: 0, emnebase: 0 };

// Pure-JS fallback index (used only if WebAssembly is unavailable)
const jsDocs = [];

function refreshViews() {
  if (!wasmExports || !wasmMemory) return false;
  const buf = wasmMemory.buffer;
  if (!inView || inView.buffer !== buf) {
    maxInBytes = typeof wasmExports.search_max_in_bytes === 'function' ? wasmExports.search_max_in_bytes() : 65536;
    maxResults = typeof wasmExports.search_max_results === 'function' ? wasmExports.search_max_results() : 64;
    inView = new Uint8Array(buf, wasmExports.search_in_ptr(), maxInBytes);
    outView = new Uint32Array(buf, wasmExports.search_out_ptr(), maxResults * 2);
  }
  return true;
}

function foldNorwegianJs(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/[øöóòô]/g, 'o')
    .replace(/[åäáàâ]/g, 'a')
    .replace(/[éèêë]/g, 'e')
    .replace(/[üúùû]/g, 'u')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanMathText(raw) {
  return String(raw || '')
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/\\mathbb\{([A-Z])\}/g, (_, ch) => ({ R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', E: '𝔼' }[ch] || ch))
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)')
    .replace(/\\sqrt\{([^{}]+)\}/g, '√($1)')
    .replace(/\\lambda\b/g, 'λ')
    .replace(/\\mu\b/g, 'μ')
    .replace(/\\pi\b/g, 'π')
    .replace(/\\sigma\b/g, 'σ')
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\gamma\b/g, 'γ')
    .replace(/\\delta\b/g, 'δ')
    .replace(/\\Delta\b/g, 'Δ')
    .replace(/\\theta\b/g, 'θ')
    .replace(/\\rho\b/g, 'ρ')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\le(?:q)?\b/g, '≤')
    .replace(/\\ge(?:q)?\b/g, '≥')
    .replace(/\\ne(?:q)?\b/g, '≠')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\times\b/g, '×')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\pm\b/g, '±')
    .replace(/\\(?:to|rightarrow)\b/g, '→')
    .replace(/\\(?:Rightarrow|implies)\b/g, '⇒')
    .replace(/\\partial\b/g, '∂')
    .replace(/\\sum\b/g, '∑')
    .replace(/\\int\b/g, '∫')
    .replace(/\\(?:text|mathrm|mathbf|operatorname)\{([^{}]+)\}/g, '$1')
    .replace(/\\ast\b/g, '∗')
    .replace(/\^\{\s*\*\s*\}/g, '∗')
    .replace(/\^\*/g, '∗')
    .replace(/\^\{([^{}]+)\}/g, '^($1)')
    .replace(/\^2\b/g, '²')
    .replace(/\^3\b/g, '³')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanSnippet(md, maxLen = 115) {
  const s = cleanMathText(
    String(md || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/(^|\n)\s*>\s*/g, ' ')
      .replace(/\*\*|__|~~/g, '')
      .replace(/[#`|]/g, ' ')
  );
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1).trimEnd()}…`;
}

function addDoc(doc) {
  if (!doc || !doc.title) return;
  const dedupeKey = doc.key || `${doc.kind}:${doc.title}`;
  if (seenKeys.has(dedupeKey)) return;
  seenKeys.add(dedupeKey);

  const docId = nextDocId++;
  const kind = Number(doc.kind || 0) & 0xff;
  const boost = Math.max(0, Math.min(65535, Number(doc.boost || 0) | 0));
  const titleStr = String(doc.title).slice(0, 220);
  const bodyStr = String(doc.body || '').slice(0, 480);

  docsById.set(docId, {
    docId,
    kind,
    group: doc.group || 'Results',
    title: doc.displayTitle || titleStr,
    sub: doc.sub || '',
    meta: doc.meta || {},
  });

  if (wasmExports && refreshViews()) {
    const tBytes = encoder.encode(titleStr);
    const bBytes = encoder.encode(bodyStr);
    const tLen = Math.min(tBytes.length, maxInBytes - 1);
    const bLen = Math.min(bBytes.length, Math.max(0, maxInBytes - tLen));
    inView.set(tBytes.subarray(0, tLen), 0);
    if (bLen > 0) inView.set(bBytes.subarray(0, bLen), tLen);
    wasmExports.search_add_doc(docId, kind, boost, tLen, bLen);
  } else {
    jsDocs.push({
      docId,
      kind,
      boost,
      title: foldNorwegianJs(titleStr),
      body: foldNorwegianJs(bodyStr),
    });
  }
}

async function initWasm(wasmUrl) {
  if (wasmExports) return backend;
  if (typeof WebAssembly === 'undefined') {
    backend = 'js-fallback';
    return backend;
  }
  try {
    const res = await fetch(wasmUrl, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    let inst = null;
    if (typeof WebAssembly.instantiateStreaming === 'function') {
      try {
        const streamed = await WebAssembly.instantiateStreaming(res.clone(), {});
        inst = streamed.instance;
      } catch {
        // Fallback when MIME is not application/wasm
      }
    }
    if (!inst) {
      const buf = await res.arrayBuffer();
      const resObj = await WebAssembly.instantiate(buf, {});
      inst = resObj.instance || resObj;
    }
    const exp = inst?.exports;
    if (exp && exp.memory && typeof exp.search_query === 'function') {
      wasmExports = exp;
      wasmMemory = exp.memory;
      inView = null;
      refreshViews();
      wasmExports.search_clear();
      backend = 'rust-wasm';
      return backend;
    }
  } catch {
    backend = 'js-fallback';
  }
  return backend;
}

function queryEngine(rawQ, limit = 16, kindFilter = -1) {
  const q = String(rawQ || '').trim();
  if (!q) return { hits: [], queryMs: 0 };
  const t0 = performance.now();
  const safeLimit = Math.max(1, Math.min(maxResults, Number(limit) || 16));
  const kf = Number.isFinite(kindFilter) ? (kindFilter | 0) : -1;

  const hits = [];
  if (wasmExports && refreshViews()) {
    const qBytes = encoder.encode(q.slice(0, 240));
    const qLen = Math.min(qBytes.length, maxInBytes);
    inView.set(qBytes.subarray(0, qLen), 0);
    const n = wasmExports.search_query(qLen, safeLimit, kf);
    refreshViews();
    for (let i = 0; i < n; i++) {
      const docId = outView[i * 2];
      const score = outView[i * 2 + 1];
      const rec = docsById.get(docId);
      if (rec) hits.push({ ...rec, score });
    }
  } else {
    const fq = foldNorwegianJs(q);
    const toks = fq.split(' ').filter(Boolean);
    const scored = [];
    for (let i = 0; i < jsDocs.length; i++) {
      const d = jsDocs[i];
      if (kf >= 0 && d.kind !== kf) continue;
      let sc = 0;
      let matched = 0;
      if (d.title.includes(fq)) sc += 140;
      else if (d.body.includes(fq)) sc += 55;
      for (const tok of toks) {
        if (d.title.includes(tok)) { sc += 55; matched++; }
        else if (d.body.includes(tok)) { sc += 22; matched++; }
      }
      if (matched === toks.length && sc > 0) {
        scored.push([sc + Math.floor(d.boost / 4), d.docId]);
      }
    }
    scored.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let i = 0; i < Math.min(safeLimit, scored.length); i++) {
      const rec = docsById.get(scored[i][1]);
      if (rec) hits.push({ ...rec, score: scored[i][0] });
    }
  }

  return {
    hits,
    queryMs: Math.round((performance.now() - t0) * 100) / 100,
  };
}

let indexingStarted = false;

async function indexAllSources(cfg) {
  if (indexingStarted) return;
  indexingStarted = true;
  const t0 = performance.now();

  const courses = Array.isArray(cfg.courses) ? cfg.courses : [];
  const references = Array.isArray(cfg.references) ? cfg.references : [];

  // 1. Index courses & reference metadata immediately (<1ms)
  for (const c of courses) {
    if (!c?.courseId) continue;
    addDoc({
      key: `course:${c.courseId}`,
      kind: 1,
      boost: 140,
      group: 'Courses',
      title: `${c.code || ''} ${c.title || ''} ${c.shortTitle || ''}`,
      displayTitle: `${c.code} · ${c.title}`,
      sub: `${c.questionCount || 0} questions · Topics & practice`,
      body: `${c.semester || ''} course topics practice exam`,
      meta: { type: 'course', courseId: c.courseId },
    });
    counts.courses++;
  }

  for (const r of references) {
    if (!r?.file) continue;
    addDoc({
      key: `note:${r.file}`,
      kind: 2,
      boost: 120,
      group: 'Course Notes',
      title: `${r.code || ''} ${r.title || ''}`,
      displayTitle: r.title || r.file,
      sub: `${r.code || 'Notes'} · ${r.semester || 'Reference sheet'}`,
      body: `${r.code || ''} notes formula reference sheet ${Array.isArray(r.headings) ? r.headings.join(' ') : ''}`,
      meta: { type: 'note', refFile: r.file },
    });
    counts.notes++;
  }

  // 2. Fetch & index all course question banks + Emnebase in parallel off the main thread!
  const tasks = [];

  for (const c of courses) {
    if (!c?.courseId) continue;
    const url = cfg.isStaticWeb
      ? `../static-data/courses/${encodeURIComponent(c.courseId)}.json`
      : `/api/course/${encodeURIComponent(c.courseId)}`;
    tasks.push(
      fetch(url, { credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : null))
        .then((bank) => {
          if (!bank || !Array.isArray(bank.questions)) return;
          const topicMap = new Map();
          for (const t of bank.topics || []) {
            if (t?.id != null) topicMap.set(String(t.id), String(t.title || t.name || ''));
          }
          const code = bank.code || c.code || '';
          for (const q of bank.questions) {
            if (!q?.id) continue;
            const topicLabel = topicMap.get(String(q.topicId ?? '')) || q.topic || '';
            const snippet = cleanSnippet(q.promptMarkdown || '', 110);
            const rawTitle = cleanMathText(q.title || '') || snippet || q.id;
            addDoc({
              key: `q:${q.id}`,
              kind: 3,
              boost: 24,
              group: 'Questions',
              title: `${code} ${rawTitle} ${topicLabel}`,
              displayTitle: `${code ? `${code} · ` : ''}${rawTitle}`,
              sub: snippet || `${topicLabel || 'Exercise'} · ${(q.kind || 'practice').toUpperCase()}`,
              body: `${topicLabel} ${cleanSnippet(q.promptMarkdown || '', 360)}`,
              meta: { type: 'question', courseId: c.courseId, qid: q.id },
            });
            counts.questions++;
          }
        })
        .catch(() => {})
    );
  }

  const emnebaseUrl = cfg.emnebaseUrl || '../emnebase.json';
  tasks.push(
    fetch(emnebaseUrl, { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const list = Array.isArray(data?.courses) ? data.courses : (Array.isArray(data) ? data : []);
        for (const item of list) {
          if (!item?.code || !item?.name) continue;
          const avgTxt = item.grade ? `Avg ${item.grade}` : '';
          const failTxt = Number.isFinite(Number(item.failPct)) ? `${Number(item.failPct).toFixed(1)}% fail` : '';
          const subParts = [item.school || '', avgTxt, failTxt, item.credits ? `${item.credits} ECTS` : ''].filter(Boolean);
          addDoc({
            key: `eb:${item.inst || ''}:${item.code}`,
            kind: 4,
            boost: 16,
            group: 'Emnebase',
            title: `${item.code} ${item.name}`,
            displayTitle: `${item.code} · ${item.name}`,
            sub: subParts.join(' · ') || 'Official DBH grade stats',
            body: `${item.school || ''} ${item.dept || ''} ${item.sem || ''} emnebase karakterer`,
            meta: {
              type: 'emnebase',
              code: item.code,
              inst: item.inst || '',
              name: item.name,
              school: item.school || '',
            },
          });
          counts.emnebase++;
        }
      })
      .catch(() => {})
  );

  await Promise.all(tasks);

  self.postMessage({
    type: 'indexed',
    backend,
    totalDocs: docsById.size,
    counts: { ...counts },
    indexMs: Math.round(performance.now() - t0),
  });
}

self.addEventListener('message', async (ev) => {
  const msg = ev.data || {};
  if (msg.type === 'init') {
    await initWasm(msg.wasmUrl || '../wasm/studyos_search.wasm');
    self.postMessage({ type: 'ready', backend });
    await indexAllSources(msg);
    return;
  }
  if (msg.type === 'add_docs' && Array.isArray(msg.docs)) {
    for (const d of msg.docs) addDoc(d);
    self.postMessage({ type: 'indexed', backend, totalDocs: docsById.size, counts: { ...counts } });
    return;
  }
  if (msg.type === 'query') {
    const res = queryEngine(msg.q, msg.limit, msg.kindFilter);
    self.postMessage({
      type: 'results',
      reqId: msg.reqId,
      q: msg.q,
      backend,
      totalDocs: docsById.size,
      ...res,
    });
  }
});
