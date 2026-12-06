/* Study-OS Live Pad Studio v3 — Rust/WASM Vector Ink Engine Bridge
 * Loads /wasm/pad_ink_engine.wasm (45 KB zero-dep Rust binary) with zero-copy
 * Float32Array shared memory views + transparent pure-JS fallback while loading.
 */
'use strict';

(typeof window !== 'undefined' ? window : globalThis).StudyPadInkEngine = (() => {
  const PEN_PROFILE = Object.freeze({
    fountain: 0,
    pen: 0,
    ballpoint: 1,
    pencil: 2,
    highlighter: 3,
    shape: 1,
  });

  const SHAPE_META = Object.freeze({
    1: { id: 'line', en: 'Line', nb: 'Linje' },
    2: { id: 'arrow', en: 'Arrow', nb: 'Pil' },
    3: { id: 'axes', en: 'X-Y Axes', nb: 'Koordinatakser' },
    4: { id: 'circle', en: 'Circle', nb: 'Sirkel' },
    5: { id: 'ellipse', en: 'Ellipse', nb: 'Ellipse' },
    6: { id: 'rect', en: 'Rectangle', nb: 'Rektangel' },
    7: { id: 'triangle', en: 'Triangle', nb: 'Trekant' },
  });

  let wasmExports = null;
  let wasmMemory = null;
  let maxInputPts = 4096;
  let loadPromise = null;
  let backend = 'js-fallback';

  // Cached typed-array views (refreshed automatically if WASM memory grows)
  let cachedBuf = null;
  let inputView = null;
  let outputView = null;
  let shapeOutView = null;
  let rdpOutView = null;
  let lassoView = null;
  let filteredView = null;
  let queryOutView = null;
  let maxQueryOut = 4096;

  // JS-fallback AABB mirror (only used if WASM is still loading)
  const jsSceneMap = new Map();

  function refreshViews() {
    if (!wasmExports || !wasmMemory) return false;
    if (cachedBuf === wasmMemory.buffer && inputView) return true;
    const buf = wasmMemory.buffer;
    cachedBuf = buf;
    const inPtr = wasmExports.ink_input_ptr();
    const outPtr = wasmExports.ink_output_ptr();
    const shapePtr = wasmExports.ink_shape_out_ptr();
    const rdpPtr = typeof wasmExports.ink_rdp_out_ptr === 'function' ? wasmExports.ink_rdp_out_ptr() : shapePtr;
    const lassoPtr = wasmExports.ink_lasso_ptr();
    const filtPtr = wasmExports.ink_filtered_ptr();
    inputView = new Float32Array(buf, inPtr, maxInputPts * 3);
    outputView = new Float32Array(buf, outPtr, 24576 * 2);
    shapeOutView = new Float32Array(buf, shapePtr, 128 * 3);
    rdpOutView = new Float32Array(buf, rdpPtr, (rdpPtr === shapePtr ? 128 : maxInputPts) * 3);
    lassoView = new Float32Array(buf, lassoPtr, 1024 * 2);
    filteredView = new Float32Array(buf, filtPtr, 4);
    if (typeof wasmExports.ink_query_out_ptr === 'function') {
      maxQueryOut = typeof wasmExports.ink_max_query_out === 'function' ? wasmExports.ink_max_query_out() : 4096;
      queryOutView = new Uint32Array(buf, wasmExports.ink_query_out_ptr(), maxQueryOut);
    } else {
      queryOutView = null;
    }
    return true;
  }

  function profileCode(toolOrProfile) {
    const k = String(toolOrProfile || 'fountain').toLowerCase();
    return Object.prototype.hasOwnProperty.call(PEN_PROFILE, k) ? PEN_PROFILE[k] : 0;
  }

  async function initFromBytes(bytes) {
    if (typeof WebAssembly === 'undefined') return { backend };
    const result = await WebAssembly.instantiate(bytes, {});
    const inst = result.instance || result;
    const exp = inst.exports;
    if (exp && exp.memory && typeof exp.ink_tessellate_ribbon === 'function') {
      wasmExports = exp;
      wasmMemory = exp.memory;
      maxInputPts = typeof exp.ink_max_input_pts === 'function' ? exp.ink_max_input_pts() : 4096;
      cachedBuf = null;
      refreshViews();
      backend = 'rust-wasm';
    }
    return { backend };
  }

  async function init(wasmUrl = '/wasm/pad_ink_engine.wasm') {
    if (backend === 'rust-wasm' && wasmExports) return { backend };
    if (loadPromise) return loadPromise;
    if (typeof WebAssembly === 'undefined' || typeof fetch !== 'function') {
      return { backend };
    }
    loadPromise = (async () => {
      try {
        const res = await fetch(wasmUrl, { credentials: 'same-origin' });
        if (!res.ok) throw new Error(`WASM HTTP ${res.status}`);
        if (typeof WebAssembly.instantiateStreaming === 'function') {
          try {
            const streamed = await WebAssembly.instantiateStreaming(res.clone(), {});
            const exp = streamed.instance?.exports;
            if (exp && exp.memory && typeof exp.ink_tessellate_ribbon === 'function') {
              wasmExports = exp;
              wasmMemory = exp.memory;
              maxInputPts = typeof exp.ink_max_input_pts === 'function' ? exp.ink_max_input_pts() : 4096;
              cachedBuf = null;
              refreshViews();
              backend = 'rust-wasm';
              return { backend };
            }
          } catch {
            // Fall back cleanly if MIME header is not application/wasm
          }
        }
        const buf = await res.arrayBuffer();
        return await initFromBytes(buf);
      } catch {
        backend = 'js-fallback';
        return { backend };
      } finally {
        loadPromise = null;
      }
    })();
    return loadPromise;
  }

  // -------------------------------------------------------------------------
  // Pure-JS Fallback State (used only during the ~15ms initial WASM fetch)
  // -------------------------------------------------------------------------
  let jsFilt = { init: false, x: 0, y: 0, p: 0.5, w: 3.6, t: 0 };

  function resetFilter(minCutoff = 2.2, beta = 0.036) {
    jsFilt = { init: false, x: 0, y: 0, p: 0.5, w: 3.6, t: 0 };
    if (wasmExports) {
      wasmExports.ink_filter_reset(minCutoff, beta);
    }
  }

  function filterStep(rawX, rawY, rawPressure, tMs, baseSize, toolOrProfile) {
    const pCode = profileCode(toolOrProfile);
    if (wasmExports && refreshViews()) {
      wasmExports.ink_filter_step(rawX, rawY, rawPressure, tMs, baseSize, pCode);
      refreshViews();
      return {
        x: filteredView[0],
        y: filteredView[1],
        pressure: filteredView[2],
        width: filteredView[3],
      };
    }
    const p = Number.isFinite(rawPressure) && rawPressure > 0.001 ? Math.max(0.04, Math.min(1, rawPressure)) : 0.5;
    const sz = Math.max(0.6, Math.min(80, Number(baseSize) || 3.6));
    const targetW = pCode === 3 ? sz : (pCode === 1 ? sz * (0.86 + p * 0.28) : sz * (0.48 + Math.pow(p, 0.8) * 1.05));
    if (!jsFilt.init) {
      jsFilt = { init: true, x: rawX, y: rawY, p, w: targetW, t: tMs };
    } else {
      jsFilt.x = jsFilt.x * 0.25 + rawX * 0.75;
      jsFilt.y = jsFilt.y * 0.25 + rawY * 0.75;
      jsFilt.p = jsFilt.p * 0.4 + p * 0.6;
      jsFilt.w = jsFilt.w * 0.55 + targetW * 0.45;
      jsFilt.t = tMs;
    }
    return { x: jsFilt.x, y: jsFilt.y, pressure: jsFilt.p, width: Math.max(0.5, jsFilt.w) };
  }

  function writeInputPoints(pts, defaultWidth = 3.6) {
    if (!refreshViews()) return 0;
    const n = Math.min(pts.length, maxInputPts);
    for (let i = 0; i < n; i++) {
      const pt = pts[i];
      inputView[i * 3] = pt[0];
      inputView[i * 3 + 1] = pt[1];
      inputView[i * 3 + 2] = pt.length >= 3 && pt[2] > 0 ? pt[2] : defaultWidth;
    }
    return n;
  }

  function tessellateRibbon(pts, baseSize = 3.6, toolOrProfile = 'fountain', streamline = 0.22) {
    if (!Array.isArray(pts) || pts.length === 0) return null;
    if (wasmExports && refreshViews()) {
      const n = writeInputPoints(pts, baseSize);
      const verts = wasmExports.ink_tessellate_ribbon(n, baseSize, profileCode(toolOrProfile), streamline);
      if (verts <= 0) return null;
      refreshViews();
      return outputView.subarray(0, verts * 2);
    }
    return null;
  }

  function buildRibbonPath2D(pts, baseSize = 3.6, toolOrProfile = 'fountain', streamline = 0.22) {
    if (typeof Path2D !== 'function' || !Array.isArray(pts) || pts.length === 0) return null;
    const poly = tessellateRibbon(pts, baseSize, toolOrProfile, streamline);
    if (!poly || poly.length < 6) return null;
    const path = new Path2D();
    path.moveTo(poly[0], poly[1]);
    for (let i = 2; i < poly.length; i += 2) {
      path.lineTo(poly[i], poly[i + 1]);
    }
    path.closePath();
    return path;
  }

  function fillRibbon(ctx, pts, baseSize = 3.6, toolOrProfile = 'fountain', streamline = 0.22) {
    if (!ctx || !Array.isArray(pts) || pts.length === 0) return false;
    const poly = tessellateRibbon(pts, baseSize, toolOrProfile, streamline);
    if (poly && poly.length >= 6) {
      ctx.beginPath();
      ctx.moveTo(poly[0], poly[1]);
      for (let i = 2; i < poly.length; i += 2) {
        ctx.lineTo(poly[i], poly[i + 1]);
      }
      ctx.closePath();
      ctx.fill();
      return true;
    }
    // Graceful JS fallback when WASM hasn't initialized yet
    if (pts.length === 1) {
      const r = Math.max(0.6, (pts[0][2] || baseSize) * 0.5);
      ctx.beginPath();
      ctx.arc(pts[0][0], pts[0][1], r, 0, Math.PI * 2);
      ctx.fill();
      return true;
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    let prevX = pts[0][0];
    let prevY = pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      const cur = pts[i];
      const next = pts[i + 1];
      const mx = next ? (cur[0] + next[0]) * 0.5 : cur[0];
      const my = next ? (cur[1] + next[1]) * 0.5 : cur[1];
      ctx.lineWidth = Math.max(0.75, cur[2] || baseSize);
      ctx.beginPath();
      ctx.moveTo(prevX, prevY);
      ctx.quadraticCurveTo(cur[0], cur[1], mx, my);
      ctx.stroke();
      prevX = mx;
      prevY = my;
    }
    return true;
  }

  function recognizeShape(pts, baseSize = 3.6) {
    if (!Array.isArray(pts) || pts.length < 5) return null;
    if (wasmExports && refreshViews()) {
      const n = writeInputPoints(pts, baseSize);
      const kind = wasmExports.ink_recognize_shape(n, baseSize);
      if (kind <= 0) return null;
      const count = wasmExports.ink_shape_out_count();
      if (count < 2) return null;
      refreshViews();
      const snapped = [];
      for (let i = 0; i < count; i++) {
        snapped.push([
          Math.round(shapeOutView[i * 3] * 10) / 10,
          Math.round(shapeOutView[i * 3 + 1] * 10) / 10,
          Math.round(shapeOutView[i * 3 + 2] * 100) / 100,
        ]);
      }
      const meta = SHAPE_META[kind] || { id: 'shape', en: 'Shape', nb: 'Form' };
      return { kind, ...meta, pts: snapped };
    }
    return null;
  }

  function simplifyStroke(pts, epsilon = 0.65) {
    if (!Array.isArray(pts) || pts.length <= 3) return pts;
    if (wasmExports && refreshViews()) {
      const n = writeInputPoints(pts, pts[0]?.[2] || 3.6);
      const count = wasmExports.ink_simplify_rdp(n, epsilon);
      if (count >= 2 && count < pts.length) {
        refreshViews();
        const src = rdpOutView || shapeOutView;
        const limit = Math.min(count, Math.floor(src.length / 3));
        const out = [];
        for (let i = 0; i < limit; i++) {
          out.push([
            Math.round(src[i * 3] * 10) / 10,
            Math.round(src[i * 3 + 1] * 10) / 10,
            Math.round(src[i * 3 + 2] * 100) / 100,
          ]);
        }
        return out;
      }
    }
    return pts;
  }

  // -------------------------------------------------------------------------
  // Stateful Rust Linear-Memory Scene Engine (v2 120fps Viewport/Eraser/Lasso)
  // -------------------------------------------------------------------------
  function computeJsAabb(pts, pad = 6) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const x = pts[i][0], y = pts[i][1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad, pts };
  }

  function sceneClear() {
    jsSceneMap.clear();
    if (wasmExports && typeof wasmExports.ink_scene_clear === 'function') {
      wasmExports.ink_scene_clear();
    }
  }

  function sceneUpsert(strokeNumId, pts, defaultWidth = 3.6) {
    const id = strokeNumId >>> 0;
    if (!id || !Array.isArray(pts) || !pts.length) {
      sceneRemove(id);
      return;
    }
    jsSceneMap.set(id, computeJsAabb(pts, (defaultWidth || 3.6) + 2));
    if (wasmExports && typeof wasmExports.ink_scene_upsert === 'function' && refreshViews()) {
      const n = writeInputPoints(pts, defaultWidth);
      wasmExports.ink_scene_upsert(id, n);
    }
  }

  function sceneRemove(strokeNumId) {
    const id = strokeNumId >>> 0;
    jsSceneMap.delete(id);
    if (wasmExports && typeof wasmExports.ink_scene_remove === 'function') {
      wasmExports.ink_scene_remove(id);
    }
  }

  function sceneRebuild(items) {
    sceneClear();
    if (!Array.isArray(items)) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item && item.numId && Array.isArray(item.pts) && item.pts.length) {
        sceneUpsert(item.numId, item.pts, item.size || 3.6);
      }
    }
  }

  function sceneQueryViewport(vLeft, vTop, vRight, vBottom) {
    if (wasmExports && typeof wasmExports.ink_scene_query_viewport === 'function' && refreshViews() && queryOutView) {
      const count = wasmExports.ink_scene_query_viewport(vLeft, vTop, vRight, vBottom);
      refreshViews();
      return queryOutView.subarray(0, count);
    }
    const out = [];
    for (const [id, box] of jsSceneMap.entries()) {
      if (box.maxX >= vLeft && box.minX <= vRight && box.maxY >= vTop && box.minY <= vBottom) {
        out.push(id);
      }
    }
    return out;
  }

  function sceneHitCircle(qx, qy, radius = 14) {
    if (wasmExports && typeof wasmExports.ink_scene_hit_circle === 'function' && refreshViews() && queryOutView) {
      const count = wasmExports.ink_scene_hit_circle(qx, qy, radius);
      refreshViews();
      return Array.from(queryOutView.subarray(0, count));
    }
    const out = [];
    for (const [id, box] of jsSceneMap.entries()) {
      if (qx < box.minX - radius || qx > box.maxX + radius || qy < box.minY - radius || qy > box.maxY + radius) continue;
      if (hitTestStroke(box.pts, qx, qy, radius)) out.push(id);
    }
    return out;
  }

  function sceneQueryLasso(lassoPts) {
    if (!Array.isArray(lassoPts) || lassoPts.length < 3) return [];
    if (wasmExports && typeof wasmExports.ink_scene_query_lasso === 'function' && refreshViews() && queryOutView) {
      const ln = Math.min(lassoPts.length, 1024);
      for (let i = 0; i < ln; i++) {
        lassoView[i * 2] = lassoPts[i][0];
        lassoView[i * 2 + 1] = lassoPts[i][1];
      }
      const count = wasmExports.ink_scene_query_lasso(ln);
      refreshViews();
      return Array.from(queryOutView.subarray(0, count));
    }
    const out = [];
    for (const [id, box] of jsSceneMap.entries()) {
      if (strokeInLasso(box.pts, lassoPts)) out.push(id);
    }
    return out;
  }

  function hitTestStroke(pts, qx, qy, radius = 14) {
    if (!Array.isArray(pts) || !pts.length) return false;
    if (wasmExports && refreshViews()) {
      const n = writeInputPoints(pts, pts[0]?.[2] || 3.6);
      return wasmExports.ink_hit_test_stroke(n, qx, qy, radius) === 1;
    }
    const r2 = radius * radius;
    for (let i = 0; i < pts.length; i++) {
      const dx = pts[i][0] - qx;
      const dy = pts[i][1] - qy;
      if (dx * dx + dy * dy <= r2) return true;
    }
    return false;
  }

  function strokeInLasso(pts, lassoPts) {
    if (!Array.isArray(pts) || !pts.length || !Array.isArray(lassoPts) || lassoPts.length < 3) return false;
    if (wasmExports && refreshViews()) {
      const sn = writeInputPoints(pts, pts[0]?.[2] || 3.6);
      const ln = Math.min(lassoPts.length, 1024);
      for (let i = 0; i < ln; i++) {
        lassoView[i * 2] = lassoPts[i][0];
        lassoView[i * 2 + 1] = lassoPts[i][1];
      }
      return wasmExports.ink_stroke_in_lasso(sn, ln) === 1;
    }
    // Pure JS ray-casting fallback
    let inside = 0;
    const step = Math.max(1, Math.floor(pts.length / 32));
    let sampled = 0;
    for (let k = 0; k < pts.length; k += step) {
      const px = pts[k][0];
      const py = pts[k][1];
      sampled++;
      let hit = false;
      for (let i = 0, j = lassoPts.length - 1; i < lassoPts.length; j = i++) {
        const xi = lassoPts[i][0], yi = lassoPts[i][1];
        const xj = lassoPts[j][0], yj = lassoPts[j][1];
        if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi) {
          hit = !hit;
        }
      }
      if (hit) inside++;
    }
    return sampled > 0 && inside / sampled >= 0.45;
  }

  return {
    PEN_PROFILE,
    SHAPE_META,
    init,
    initFromBytes,
    isWasmReady: () => backend === 'rust-wasm',
    getBackend: () => backend,
    resetFilter,
    filterStep,
    tessellateRibbon,
    buildRibbonPath2D,
    fillRibbon,
    recognizeShape,
    simplifyStroke,
    hitTestStroke,
    strokeInLasso,
    sceneClear,
    sceneUpsert,
    sceneRemove,
    sceneRebuild,
    sceneQueryViewport,
    sceneHitCircle,
    sceneQueryLasso,
  };
})();
