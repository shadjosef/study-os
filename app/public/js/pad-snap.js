/* Study-OS Live Pad Studio v2 — Zero-QR Account Auto-Pair, Real-Time WebSocket
 * Vector Ink Mirroring, Client-Side Ink Auto-Crop & Pure-JS SVG QR Code
 * Zero external dependencies — works on both https://studyos.no/ and Desktop Edition (127.0.0.1:8765).
 */
'use strict';

(typeof window !== 'undefined' ? window : globalThis).StudyPadSnap = (() => {
  const DEFAULT_API = 'https://shadjosef-study-os.shadjosef-study-os.workers.dev';
  const SESSION_KEY = 'study-os-pad-relay-v1';
  const PROFILE_TOKEN_KEY = 'study-os-community-profile';
  const PAIR_TTL_MS = 30 * 24 * 3600_000;
  const MAX_RELAY_B64_LEN = 340_000;
  const WS_PING_MS = 25_000;
  const WS_RECONNECT_BASE_MS = 1_000;
  const WS_RECONNECT_MAX_MS = 10_000;
  const CTX_HTTP_THROTTLE_MS = 1_200;
  const INK_COORD_MAX = 10_000;
  const MAX_STROKES_PER_Q = 1_200;
  const MAX_POINTS_PER_STROKE = 6_000;
  const CURSOR_TTL_MS = 2_500;

  function getApiBase() {
    const raw = typeof document !== 'undefined'
      ? String(document.documentElement?.dataset?.communityApi || '').trim()
      : '';
    return (raw || DEFAULT_API).replace(/\/+$/, '');
  }

  function getSnapPageOrigin() {
    if (typeof location === 'undefined') return 'https://studyos.no';
    const proto = location.protocol;
    const host = location.hostname;
    if (proto === 'https:') return location.origin;
    // Desktop loopback (http://127.0.0.1:8765) pairs via https://studyos.no/snap.html so any iPad/tablet on campus Wi-Fi can open it!
    if (host === '127.0.0.1' || host === 'localhost') return 'https://studyos.no';
    return location.origin;
  }

  function getAuthToken() {
    try {
      return typeof localStorage !== 'undefined'
        ? String(localStorage.getItem(PROFILE_TOKEN_KEY) || '').trim()
        : '';
    } catch {
      return '';
    }
  }

  function getAuthHeaders() {
    const tok = getAuthToken();
    return tok ? { Authorization: `Bearer ${tok}` } : {};
  }

  function tokenFingerprint(tok) {
    const s = String(tok || '');
    if (!s) return '';
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `${s.length}:${(h >>> 0).toString(36)}`;
  }

  // ---------------------------------------------------------------------------
  // 1. PURE-JS ISO/IEC 18004 QR CODE GENERATOR (Byte Mode, ECC Level L, V1-V6)
  //    Supports up to 134 UTF-8 bytes (our #c=XXXXXX&k=32hex URL is ~69 bytes -> V4).
  // ---------------------------------------------------------------------------
  const QR_SPEC = [
    null,
    { ver: 1, size: 21, dataBytes: 19, ecBytes: 7, blocks: 1, align: [] },
    { ver: 2, size: 25, dataBytes: 34, ecBytes: 10, blocks: 1, align: [6, 18] },
    { ver: 3, size: 29, dataBytes: 55, ecBytes: 15, blocks: 1, align: [6, 22] },
    { ver: 4, size: 33, dataBytes: 80, ecBytes: 20, blocks: 1, align: [6, 26] },
    { ver: 5, size: 37, dataBytes: 108, ecBytes: 26, blocks: 1, align: [6, 30] },
    { ver: 6, size: 41, dataBytes: 136, ecBytes: 18, blocks: 2, align: [6, 34] },
  ];

  // GF(256) with primitive polynomial 0x11d
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGenerator(deg) {
    let poly = [1];
    for (let i = 0; i < deg; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecLen) {
    const gen = rsGenerator(ecLen);
    const out = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ out[0];
      out.copyWithin(0, 1);
      out[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) {
          out[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return out;
  }

  function buildQrMatrix(text) {
    const bytes = new TextEncoder().encode(String(text));
    const spec = QR_SPEC.find((s) => s && bytes.length + 2 <= s.dataBytes);
    if (!spec) throw new Error('QR payload too long');

    // Encode Byte mode bitstream: 0100 + 8-bit length + bytes + terminator + pad bytes
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(bytes.length, 8);
    for (const b of bytes) pushBits(b, 8);
    const maxBits = spec.dataBytes * 8;
    pushBits(0, Math.min(4, maxBits - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);
    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (bits.length < maxBits) {
      pushBits(padBytes[padIdx % 2], 8);
      padIdx++;
    }

    const codewords = new Uint8Array(spec.dataBytes);
    for (let i = 0; i < spec.dataBytes; i++) {
      let v = 0;
      for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
      codewords[i] = v;
    }

    // Interleave blocks (V1-V5 have 1 block; V6-L has 2 equal 68-byte blocks)
    const blockDataLen = Math.floor(spec.dataBytes / spec.blocks);
    const dataBlocks = [];
    const ecBlocks = [];
    for (let b = 0; b < spec.blocks; b++) {
      const chunk = codewords.slice(b * blockDataLen, (b + 1) * blockDataLen);
      dataBlocks.push(chunk);
      ecBlocks.push(rsRemainder(chunk, spec.ecBytes));
    }
    const finalBytes = [];
    for (let i = 0; i < blockDataLen; i++) {
      for (let b = 0; b < spec.blocks; b++) finalBytes.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < spec.ecBytes; i++) {
      for (let b = 0; b < spec.blocks; b++) finalBytes.push(ecBlocks[b][i]);
    }

    const n = spec.size;
    const mat = Array.from({ length: n }, () => new Uint8Array(n));
    const fixed = Array.from({ length: n }, () => new Uint8Array(n));
    const setMod = (r, c, dark) => {
      if (r < 0 || c < 0 || r >= n || c >= n) return;
      mat[r][c] = dark ? 1 : 0;
      fixed[r][c] = 1;
    };

    // Finder patterns + separators
    const drawFinder = (tr, tc) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = tr + dr;
          const c = tc + dc;
          if (r < 0 || c < 0 || r >= n || c >= n) continue;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const dark = inBox && (
            dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
          );
          setMod(r, c, dark);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, n - 7);
    drawFinder(n - 7, 0);

    // Alignment patterns
    for (const r of spec.align) {
      for (const c of spec.align) {
        if (fixed[r][c]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            setMod(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
          }
        }
      }
    }

    // Timing patterns + dark module
    for (let i = 8; i < n - 8; i++) {
      if (!fixed[6][i]) setMod(6, i, i % 2 === 0);
      if (!fixed[i][6]) setMod(i, 6, i % 2 === 0);
    }
    setMod(n - 8, 8, true);

    // Reserve format info bits
    for (let i = 0; i <= 8; i++) {
      if (!fixed[8][i]) fixed[8][i] = 1;
      if (!fixed[i][8]) fixed[i][8] = 1;
    }
    for (let i = n - 8; i < n; i++) {
      fixed[8][i] = 1;
      fixed[i][8] = 1;
    }

    // Place data bits (zigzag upward/downward from right to left)
    let bitIdx = 0;
    const totalDataBits = finalBytes.length * 8;
    let upward = true;
    for (let col = n - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (let step = 0; step < n; step++) {
        const row = upward ? n - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = col - dx;
          if (fixed[row][c]) continue;
          let dark = false;
          if (bitIdx < totalDataBits) {
            dark = Boolean((finalBytes[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1);
            bitIdx++;
          }
          mat[row][c] = dark ? 1 : 0;
        }
      }
      upward = !upward;
    }

    // Evaluate mask 0..7 and pick lowest penalty
    const maskFn = [
      (r, c) => (r + c) % 2 === 0,
      (r) => r % 2 === 0,
      (_, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
    ];

    const formatBitsFor = (maskId) => {
      // ECC Level L = 01
      const data5 = (0b01 << 3) | maskId;
      let rem = data5 << 10;
      for (let i = 14; i >= 10; i--) {
        if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
      }
      return ((data5 << 10) | rem) ^ 0x5412;
    };

    const applyMaskAndFormat = (maskId) => {
      const grid = mat.map((row) => row.slice());
      const fn = maskFn[maskId];
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (!fixed[r][c] && fn(r, c)) grid[r][c] ^= 1;
        }
      }
      const fmt = formatBitsFor(maskId);
      const getF = (i) => (fmt >>> i) & 1;
      for (let i = 0; i <= 5; i++) grid[8][i] = getF(14 - i);
      grid[8][7] = getF(8);
      grid[8][8] = getF(7);
      grid[7][8] = getF(6);
      for (let i = 0; i <= 5; i++) grid[5 - i][8] = getF(5 - i);
      for (let i = 0; i <= 7; i++) grid[8][n - 1 - i] = getF(i);
      for (let i = 0; i <= 6; i++) grid[n - 1 - i][8] = getF(14 - i);
      return grid;
    };

    const scoreGrid = (g) => {
      let score = 0;
      for (let r = 0; r < n; r++) {
        let runR = 1;
        let runC = 1;
        for (let c = 1; c < n; c++) {
          if (g[r][c] === g[r][c - 1]) runR++;
          else { if (runR >= 5) score += 3 + (runR - 5); runR = 1; }
          if (g[c][r] === g[c - 1][r]) runC++;
          else { if (runC >= 5) score += 3 + (runC - 5); runC = 1; }
        }
        if (runR >= 5) score += 3 + (runR - 5);
        if (runC >= 5) score += 3 + (runC - 5);
      }
      for (let r = 0; r < n - 1; r++) {
        for (let c = 0; c < n - 1; c++) {
          const v = g[r][c];
          if (v === g[r][c + 1] && v === g[r + 1][c] && v === g[r + 1][c + 1]) score += 3;
        }
      }
      return score;
    };

    let bestGrid = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const cand = applyMaskAndFormat(m);
      const sc = scoreGrid(cand);
      if (sc < bestScore) { bestScore = sc; bestGrid = cand; }
    }
    return bestGrid;
  }

  function renderQrSvg(text, pxSize = 204) {
    const grid = buildQrMatrix(text);
    const n = grid.length;
    const quiet = 4;
    const total = n + quiet * 2;
    let d = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (grid[r][c]) d += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${pxSize}" height="${pxSize}" shape-rendering="crispEdges" role="img" aria-label="QR code to pair iPad or phone"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${d}" fill="#000000"/></svg>`;
  }

  // ---------------------------------------------------------------------------
  // 2. SMART CLIENT-SIDE INK AUTO-CROPPER (Goodnotes, Notability, Paper)
  //    Trims blank light/cream/dark margins + ignores faint ruled/grid lines.
  // ---------------------------------------------------------------------------
  async function loadDrawableFromBlob(blob) {
    if (typeof createImageBitmap === 'function') {
      try { return await createImageBitmap(blob); } catch {}
    }
    return await new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not decode image.')); };
      img.src = url;
    });
  }

  function detectInkCropBox(canvas) {
    const w = canvas.width;
    const h = canvas.height;
    if (w < 80 || h < 80) return null;

    // Downsample to <= 320px analysis grid for instant (< 8ms) ink detection
    const scale = Math.min(1, 320 / Math.max(w, h));
    const sw = Math.max(32, Math.round(w * scale));
    const sh = Math.max(32, Math.round(h * scale));
    const probe = document.createElement('canvas');
    probe.width = sw;
    probe.height = sh;
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    pctx.drawImage(canvas, 0, 0, sw, sh);
    const data = pctx.getImageData(0, 0, sw, sh).data;

    // Estimate paper background color from interior samples (robust against dark/light Goodnotes & StarNote toolbars)
    const sampleR = [];
    const sampleG = [];
    const sampleB = [];
    const stepX = Math.max(1, Math.floor(sw / 16));
    const stepY = Math.max(1, Math.floor(sh / 16));
    for (let y = Math.floor(sh * 0.14); y < Math.floor(sh * 0.88); y += stepY) {
      for (let x = Math.floor(sw * 0.1); x < Math.floor(sw * 0.9); x += stepX) {
        const idx = (y * sw + x) * 4;
        sampleR.push(data[idx]);
        sampleG.push(data[idx + 1]);
        sampleB.push(data[idx + 2]);
      }
    }
    if (!sampleR.length) return null;
    const sortedR = [...sampleR].sort((a, b) => a - b);
    const sortedG = [...sampleG].sort((a, b) => a - b);
    const sortedB = [...sampleB].sort((a, b) => a - b);
    const mid = sortedR.length >> 1;
    const bgR = sortedR[mid];
    const bgG = sortedG[mid];
    const bgB = sortedB[mid];

    // Check uniformity of paper background on actual paired RGB pixels (skip auto-crop on uneven real-world photos)
    let bgMatches = 0;
    for (let i = 0; i < sampleR.length; i++) {
      const dist = Math.abs(sampleR[i] - bgR) + Math.abs(sampleG[i] - bgG) + Math.abs(sampleB[i] - bgB);
      if (dist <= 42) bgMatches++;
    }
    if (bgMatches / sampleR.length < 0.48) return null;

    // Build binary ink mask (threshold 78 Manhattan distance filters faint ruled/grid lines cleanly)
    const mask = new Uint8Array(sw * sh);
    const rowCounts = new Uint16Array(sh);
    const colCounts = new Uint16Array(sw);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const idx = (y * sw + x) * 4;
        const dist = Math.abs(data[idx] - bgR) + Math.abs(data[idx + 1] - bgG) + Math.abs(data[idx + 2] - bgB);
        if (dist >= 78) {
          mask[y * sw + x] = 1;
          rowCounts[y]++;
          colCounts[x]++;
        }
      }
    }

    // Suppress full-width horizontal toolbars/rules (> 72% solid across row) and vertical gutters
    const rowLimit = Math.round(sw * 0.72);
    const colLimit = Math.round(sh * 0.72);
    // Strip dense edge toolbars on all 4 sides (Goodnotes top ribbon, StarNote/Notein bottom & side docks)
    let startY = 0;
    const topBand = Math.floor(sh * 0.12);
    let topToolbarRows = 0;
    for (let y = 0; y < topBand; y++) {
      if (rowCounts[y] > sw * 0.35) topToolbarRows++;
    }
    if (topToolbarRows >= 3) startY = topBand;

    let endY = sh;
    const bottomBandStart = Math.floor(sh * 0.88);
    let bottomToolbarRows = 0;
    for (let y = bottomBandStart; y < sh; y++) {
      if (rowCounts[y] > sw * 0.35) bottomToolbarRows++;
    }
    if (bottomToolbarRows >= 3) endY = bottomBandStart;

    let startX = 0;
    const leftBand = Math.floor(sw * 0.10);
    let leftDockCols = 0;
    for (let x = 0; x < leftBand; x++) {
      if (colCounts[x] > sh * 0.35) leftDockCols++;
    }
    if (leftDockCols >= 3) startX = leftBand;

    let endX = sw;
    const rightBandStart = Math.floor(sw * 0.90);
    let rightDockCols = 0;
    for (let x = rightBandStart; x < sw; x++) {
      if (colCounts[x] > sh * 0.35) rightDockCols++;
    }
    if (rightDockCols >= 3) endX = rightBandStart;

    let minX = sw;
    let maxX = -1;
    let minY = sh;
    let maxY = -1;
    let inkPixels = 0;
    for (let y = startY; y < endY; y++) {
      if (rowCounts[y] > rowLimit) continue;
      for (let x = startX; x < endX; x++) {
        if (colCounts[x] > colLimit) continue;
        if (mask[y * sw + x]) {
          inkPixels++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (inkPixels < 12 || maxX <= minX || maxY <= minY) return null;

    const padX = Math.max(10, Math.round((maxX - minX) * 0.08));
    const padY = Math.max(10, Math.round((maxY - minY) * 0.1));
    const cx = Math.max(0, Math.floor((minX - padX) / scale));
    const cy = Math.max(0, Math.floor((minY - padY) / scale));
    const cr = Math.min(w, Math.ceil((maxX + padX + 1) / scale));
    const cb = Math.min(h, Math.ceil((maxY + padY + 1) / scale));
    const cw = cr - cx;
    const ch = cb - cy;

    // Only crop if we meaningfully trim margins AND keep a sensible box
    if (cw < 80 || ch < 60) return null;
    if (cw * ch > w * h * 0.92) return null;
    return { x: cx, y: cy, w: cw, h: ch };
  }

  async function processHandwritingImage(blob, { autoCrop = true, maxEdge = 1200, quality = 0.84 } = {}) {
    const drawable = await loadDrawableFromBlob(blob);
    const origW = drawable.width || drawable.naturalWidth || 0;
    const origH = drawable.height || drawable.naturalHeight || 0;
    if (!origW || !origH) throw new Error('Empty image.');

    // Step 1: draw full source scaled to at most 1800px for crisp cropping
    const workScale = Math.min(1, 1800 / Math.max(origW, origH));
    const workCanvas = document.createElement('canvas');
    workCanvas.width = Math.max(1, Math.round(origW * workScale));
    workCanvas.height = Math.max(1, Math.round(origH * workScale));
    const wctx = workCanvas.getContext('2d');
    wctx.fillStyle = '#ffffff';
    wctx.fillRect(0, 0, workCanvas.width, workCanvas.height);
    wctx.drawImage(drawable, 0, 0, workCanvas.width, workCanvas.height);
    if (typeof drawable.close === 'function') {
      try { drawable.close(); } catch {}
    }

    const crop = autoCrop ? detectInkCropBox(workCanvas) : null;
    const sx = crop ? crop.x : 0;
    const sy = crop ? crop.y : 0;
    const sw = crop ? crop.w : workCanvas.width;
    const sh = crop ? crop.h : workCanvas.height;

    const outScale = Math.min(1, maxEdge / Math.max(sw, sh));
    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.max(1, Math.round(sw * outScale));
    outCanvas.height = Math.max(1, Math.round(sh * outScale));
    const octx = outCanvas.getContext('2d');
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    octx.drawImage(workCanvas, sx, sy, sw, sh, 0, 0, outCanvas.width, outCanvas.height);

    let q = quality;
    let finalCanvas = outCanvas;
    let dataUrl = finalCanvas.toDataURL('image/jpeg', q);
    while (dataUrl.length > MAX_RELAY_B64_LEN && q > 0.46) {
      q -= 0.1;
      dataUrl = finalCanvas.toDataURL('image/jpeg', q);
    }
    // Guarantee relay byte cap even on ultra-dense camera photos
    let shrinkPass = 0;
    while (dataUrl.length > MAX_RELAY_B64_LEN && shrinkPass < 3) {
      shrinkPass++;
      const tiny = document.createElement('canvas');
      tiny.width = Math.max(240, Math.round(finalCanvas.width * 0.74));
      tiny.height = Math.max(240, Math.round(finalCanvas.height * 0.74));
      const tctx = tiny.getContext('2d');
      tctx.fillStyle = '#ffffff';
      tctx.fillRect(0, 0, tiny.width, tiny.height);
      tctx.drawImage(finalCanvas, 0, 0, tiny.width, tiny.height);
      finalCanvas = tiny;
      dataUrl = finalCanvas.toDataURL('image/jpeg', Math.max(0.45, q - shrinkPass * 0.08));
    }
    return {
      dataUrl,
      width: finalCanvas.width,
      height: finalCanvas.height,
      cropped: Boolean(crop),
      bytes: Math.round((dataUrl.length * 3) / 4),
    };
  }

  // ---------------------------------------------------------------------------
  // 2B. PURE LIVE VECTOR INK REDUCER, RENDERER & EXPORTER (0..10000 Normalized)
  // ---------------------------------------------------------------------------
  let strokesByQKey = {};
  let liveCursor = null;
  let mirrorInkLayer = null;

  function clampNum(n, lo, hi) {
    return n < lo ? lo : n > hi ? hi : n;
  }

  function normalizeQKey(raw) {
    const s = String(raw || '').trim();
    return s ? s.slice(0, 96) : 'default';
  }

  function sanitizeInkPoint(pt) {
    if (Array.isArray(pt)) {
      if (pt.length < 2) return null;
      const x = Number(pt[0]);
      const y = Number(pt[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      const w10Raw = pt.length >= 3 ? Number(pt[2]) : NaN;
      const w10 = Number.isFinite(w10Raw) && w10Raw > 0 ? clampNum(Math.round(w10Raw), 2, 2000) : 36;
      return [clampNum(Math.round(x), 0, INK_COORD_MAX), clampNum(Math.round(y), 0, INK_COORD_MAX), w10];
    }
    if (pt && typeof pt === 'object') {
      const x = Number(pt.x);
      const y = Number(pt.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      const w10Raw = Number(pt.w10 ?? (Number.isFinite(Number(pt.w)) ? Number(pt.w) * 10 : NaN));
      const w10 = Number.isFinite(w10Raw) && w10Raw > 0 ? clampNum(Math.round(w10Raw), 2, 2000) : 36;
      return [clampNum(Math.round(x), 0, INK_COORD_MAX), clampNum(Math.round(y), 0, INK_COORD_MAX), w10];
    }
    return null;
  }

  function sanitizeInkPointsList(rawPts) {
    if (!Array.isArray(rawPts) || !rawPts.length) return [];
    const out = [];
    for (let i = 0; i < rawPts.length && out.length < MAX_POINTS_PER_STROKE; i++) {
      const p = sanitizeInkPoint(rawPts[i]);
      if (p) out.push(p);
    }
    return out;
  }

  const VALID_INK_TOOLS = new Set(['pen', 'fountain', 'ballpoint', 'pencil', 'highlighter', 'eraser', 'shape']);

  function sanitizeStroke(raw, fallbackId = '') {
    if (!raw || typeof raw !== 'object') return null;
    const rawTool = typeof raw.tool === 'string' ? raw.tool.trim().toLowerCase() : 'pen';
    const tool = VALID_INK_TOOLS.has(rawTool) ? rawTool : 'pen';
    const color = typeof raw.color === 'string' && raw.color.trim()
      ? raw.color.trim().slice(0, 32)
      : (tool === 'highlighter' ? '#facc15' : '#0f172a');
    const defaultSize = tool === 'highlighter' ? 18 : tool === 'eraser' ? 20 : 3.6;
    const sizeNum = Number(raw.size);
    const w10Num = Number(raw.w10);
    const size = Number.isFinite(sizeNum) && sizeNum > 0
      ? clampNum(sizeNum, 0.5, 160)
      : (Number.isFinite(w10Num) && w10Num > 0 ? clampNum(w10Num / 10, 0.5, 160) : defaultSize);
    const rawPts = Array.isArray(raw.pts) ? raw.pts : (raw.pt ? [raw.pt] : []);
    const pts = sanitizeInkPointsList(rawPts);
    const id = String(raw.id || raw.strokeId || fallbackId || `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`).slice(0, 64);
    return { id, tool, color, size, pts, done: Boolean(raw.done) };
  }

  function readInkBucket(store, qKey) {
    const raw = store instanceof Map ? store.get(qKey) : store?.[qKey];
    if (Array.isArray(raw)) {
      return { strokes: raw, redo: [] };
    }
    if (raw && typeof raw === 'object') {
      return {
        strokes: Array.isArray(raw.strokes) ? raw.strokes : [],
        redo: Array.isArray(raw.redo) ? raw.redo : [],
      };
    }
    return { strokes: [], redo: [] };
  }

  function cloneStoreWithBucket(store, qKey, bucket) {
    if (store instanceof Map) {
      const nextMap = new Map(store);
      nextMap.set(qKey, bucket);
      return nextMap;
    }
    return { ...(store && typeof store === 'object' ? store : {}), [qKey]: bucket };
  }

  function hydrateInkStore(baseStore, inkByQKey) {
    let next = baseStore instanceof Map
      ? new Map(baseStore)
      : { ...(baseStore && typeof baseStore === 'object' ? baseStore : {}) };
    if (!inkByQKey || typeof inkByQKey !== 'object') return next;
    const entries = inkByQKey instanceof Map ? [...inkByQKey.entries()] : Object.entries(inkByQKey);
    for (const [rawKey, rawVal] of entries) {
      const qKey = normalizeQKey(rawKey);
      const rawStrokes = Array.isArray(rawVal)
        ? rawVal
        : (rawVal && typeof rawVal === 'object' && Array.isArray(rawVal.strokes) ? rawVal.strokes : []);
      const rawRedo = rawVal && typeof rawVal === 'object' && Array.isArray(rawVal.redo) ? rawVal.redo : [];
      const strokes = rawStrokes.slice(-MAX_STROKES_PER_Q).map((s, idx) => sanitizeStroke(s, `sync_${idx}`)).filter(Boolean);
      const redo = rawRedo.slice(-MAX_STROKES_PER_Q).map((s, idx) => sanitizeStroke(s, `redo_${idx}`)).filter(Boolean);
      next = cloneStoreWithBucket(next, qKey, { strokes, redo });
    }
    return next;
  }

  function applyInkEvent(store, msg) {
    const baseStore = store instanceof Map
      ? store
      : (store && typeof store === 'object' ? store : {});
    if (!msg || typeof msg !== 'object') return baseStore;
    const type = String(msg.type || '').trim();
    if (!type) return baseStore;

    if (type === 'ink_sync' && msg.inkByQKey && typeof msg.inkByQKey === 'object') {
      return hydrateInkStore(baseStore, msg.inkByQKey);
    }

    const qKey = normalizeQKey(msg.qKey || msg.questionKey || msg.questionId || 'default');
    const bucket = readInkBucket(baseStore, qKey);
    const strokes = bucket.strokes.slice();
    const redo = bucket.redo.slice();

    if (type === 'ink_start') {
      const src = msg.stroke && typeof msg.stroke === 'object'
        ? {
            ...msg.stroke,
            id: msg.stroke.id || msg.id || msg.strokeId,
            pts: Array.isArray(msg.stroke.pts)
              ? msg.stroke.pts
              : (Array.isArray(msg.pts)
                  ? msg.pts
                  : (msg.stroke.pt ? [msg.stroke.pt] : (msg.pt ? [msg.pt] : []))),
          }
        : {
            id: msg.id || msg.strokeId,
            tool: msg.tool,
            color: msg.color,
            size: msg.size,
            w10: msg.w10,
            pts: Array.isArray(msg.pts) ? msg.pts : (msg.pt ? [msg.pt] : []),
            done: false,
          };
      const st = sanitizeStroke(src);
      if (!st) return baseStore;
      const existingIdx = strokes.findIndex((item) => item && item.id === st.id);
      if (existingIdx >= 0) {
        strokes[existingIdx] = st;
      } else {
        if (strokes.length >= MAX_STROKES_PER_Q) strokes.shift();
        strokes.push(st);
      }
      return cloneStoreWithBucket(baseStore, qKey, { strokes, redo: [] });
    }

    if (type === 'ink_pts') {
      const targetId = String(msg.id || msg.strokeId || '').trim();
      const extraPts = sanitizeInkPointsList(Array.isArray(msg.pts) ? msg.pts : (msg.pt ? [msg.pt] : []));
      if (!extraPts.length) return baseStore;
      let idx = -1;
      if (targetId) {
        for (let i = strokes.length - 1; i >= 0; i--) {
          if (strokes[i]?.id === targetId) { idx = i; break; }
        }
      } else if (strokes.length > 0) {
        idx = strokes.length - 1;
      }
      if (idx < 0) {
        const created = sanitizeStroke({
          id: targetId || undefined,
          tool: msg.tool,
          color: msg.color,
          size: msg.size,
          w10: msg.w10,
          pts: extraPts,
          done: false,
        });
        if (!created) return baseStore;
        if (strokes.length >= MAX_STROKES_PER_Q) strokes.shift();
        strokes.push(created);
        return cloneStoreWithBucket(baseStore, qKey, { strokes, redo: [] });
      }
      const prev = strokes[idx];
      const mergedPts = prev.pts.length + extraPts.length <= MAX_POINTS_PER_STROKE
        ? prev.pts.concat(extraPts)
        : prev.pts.concat(extraPts).slice(0, MAX_POINTS_PER_STROKE);
      strokes[idx] = { ...prev, pts: mergedPts };
      return cloneStoreWithBucket(baseStore, qKey, { strokes, redo });
    }

    if (type === 'ink_end') {
      const targetId = String(msg.id || msg.strokeId || msg.stroke?.id || '').trim();
      const tailPts = sanitizeInkPointsList(
        Array.isArray(msg.pts) ? msg.pts : (msg.pt ? [msg.pt] : (Array.isArray(msg.stroke?.pts) ? msg.stroke.pts : []))
      );
      let idx = -1;
      if (targetId) {
        for (let i = strokes.length - 1; i >= 0; i--) {
          if (strokes[i]?.id === targetId) { idx = i; break; }
        }
      } else if (strokes.length > 0) {
        idx = strokes.length - 1;
      }
      if (idx >= 0) {
        const prev = strokes[idx];
        const mergedPts = tailPts.length && !msg.stroke
          ? prev.pts.concat(tailPts).slice(0, MAX_POINTS_PER_STROKE)
          : (msg.stroke && tailPts.length >= prev.pts.length ? tailPts : prev.pts);
        strokes[idx] = { ...prev, pts: mergedPts, done: true };
        return cloneStoreWithBucket(baseStore, qKey, { strokes, redo });
      }
      if (msg.stroke && typeof msg.stroke === 'object') {
        const st = sanitizeStroke({ ...msg.stroke, id: targetId || msg.stroke.id, done: true });
        if (st && st.pts.length) {
          if (strokes.length >= MAX_STROKES_PER_Q) strokes.shift();
          strokes.push(st);
          return cloneStoreWithBucket(baseStore, qKey, { strokes, redo: [] });
        }
      }
      return baseStore;
    }

    if (type === 'ink_undo') {
      if (Array.isArray(msg.strokes)) {
        const nextStrokes = msg.strokes.slice(-MAX_STROKES_PER_Q).map((s, idx) => sanitizeStroke(s, `undo_${idx}`)).filter(Boolean);
        return cloneStoreWithBucket(baseStore, qKey, { strokes: nextStrokes, redo });
      }
      if (!strokes.length) return baseStore;
      const targetId = String(msg.id || msg.strokeId || '').trim();
      let removed = null;
      if (targetId) {
        const idx = strokes.findIndex((s) => s?.id === targetId);
        if (idx >= 0) {
          removed = strokes.splice(idx, 1)[0];
        }
      } else {
        removed = strokes.pop();
      }
      if (!removed) return baseStore;
      redo.push(removed);
      return cloneStoreWithBucket(baseStore, qKey, { strokes, redo });
    }

    if (type === 'ink_redo') {
      if (Array.isArray(msg.strokes)) {
        const nextStrokes = msg.strokes.slice(-MAX_STROKES_PER_Q).map((s, idx) => sanitizeStroke(s, `redo_${idx}`)).filter(Boolean);
        return cloneStoreWithBucket(baseStore, qKey, { strokes: nextStrokes, redo: [] });
      }
      if (msg.stroke && typeof msg.stroke === 'object') {
        const st = sanitizeStroke({ ...msg.stroke, done: true });
        if (!st) return baseStore;
        const filteredRedo = redo.filter((item) => item?.id !== st.id);
        if (strokes.length >= MAX_STROKES_PER_Q) strokes.shift();
        strokes.push(st);
        return cloneStoreWithBucket(baseStore, qKey, { strokes, redo: filteredRedo });
      }
      if (!redo.length) return baseStore;
      const restored = redo.pop();
      if (!restored) return baseStore;
      if (strokes.length >= MAX_STROKES_PER_Q) strokes.shift();
      strokes.push(restored);
      return cloneStoreWithBucket(baseStore, qKey, { strokes, redo });
    }

    if (type === 'ink_clear') {
      return cloneStoreWithBucket(baseStore, qKey, { strokes: [], redo: [] });
    }

    if (type === 'ink_sync') {
      const nextStrokes = Array.isArray(msg.strokes)
        ? msg.strokes.slice(-MAX_STROKES_PER_Q).map((s, idx) => sanitizeStroke(s, `sync_${idx}`)).filter(Boolean)
        : [];
      const nextRedo = Array.isArray(msg.redo)
        ? msg.redo.slice(-MAX_STROKES_PER_Q).map((s, idx) => sanitizeStroke(s, `redo_${idx}`)).filter(Boolean)
        : [];
      return cloneStoreWithBucket(baseStore, qKey, { strokes: nextStrokes, redo: nextRedo });
    }

    return baseStore;
  }

  function projectInkPoint(pt, width, height) {
    const safeW = Math.max(1, Number(width) || 1);
    const safeH = Math.max(1, Number(height) || 1);
    const xRaw = Array.isArray(pt) ? Number(pt[0]) : Number(pt?.x);
    const yRaw = Array.isArray(pt) ? Number(pt[1]) : Number(pt?.y);
    const w10Raw = Array.isArray(pt) ? Number(pt[2]) : Number(pt?.w10);
    const x = (clampNum(Number.isFinite(xRaw) ? xRaw : 0, 0, INK_COORD_MAX) / INK_COORD_MAX) * safeW;
    const y = (clampNum(Number.isFinite(yRaw) ? yRaw : 0, 0, INK_COORD_MAX) / INK_COORD_MAX) * safeH;
    const wUnits = (Number.isFinite(w10Raw) && w10Raw > 0 ? w10Raw : 36) / 10;
    const w = Math.max(0.75, wUnits * (safeW / 1000));
    return { x, y, w };
  }

  function getLiveInkStrokes(qKey) {
    const key = normalizeQKey(qKey);
    return readInkBucket(strokesByQKey, key).strokes;
  }

  function getLiveCursor() {
    return liveCursor ? { ...liveCursor } : null;
  }

  let inkWasmBooted = false;
  let mirrorGridCache = { key: '', pattern: null };
  function ensureMirrorInkWasm() {
    if (inkWasmBooted) return;
    const eng = typeof window !== 'undefined' ? window.StudyPadInkEngine : null;
    if (!eng || typeof eng.init !== 'function') return;
    inkWasmBooted = true;
    eng.init('./wasm/pad_ink_engine.wasm').catch(() => { inkWasmBooted = false; });
  }

  function configureMirrorStrokeCtx(ctx, stroke) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (stroke.tool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#000000';
      ctx.fillStyle = '#000000';
    } else if (stroke.tool === 'highlighter') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.34;
      ctx.strokeStyle = stroke.color || '#facc15';
      ctx.fillStyle = stroke.color || '#facc15';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = stroke.tool === 'pencil' ? 0.84 : 1;
      ctx.strokeStyle = stroke.color || '#0f172a';
      ctx.fillStyle = stroke.color || '#0f172a';
    }
  }

  function drawNormalizedStroke(ctx, stroke, cssW, cssH) {
    const rawPts = stroke?.pts;
    if (!Array.isArray(rawPts) || !rawPts.length) return;
    ctx.save();
    configureMirrorStrokeCtx(ctx, stroke);
    const widthScale = cssW / 1000;
    const fallbackW = Math.max(0.8, (Number(stroke.size) || (stroke.tool === 'highlighter' ? 18 : stroke.tool === 'eraser' ? 20 : 3.6)) * widthScale);

    if (rawPts.length === 1) {
      const p0 = projectInkPoint(rawPts[0], cssW, cssH);
      const r = Math.max(0.8, (p0.w || fallbackW) * 0.5);
      ctx.beginPath();
      ctx.arc(p0.x, p0.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    // Rust/WASM closed variable-width ribbon Path2D cache (10-30x faster Live Ink Mirror!)
    const eng = typeof window !== 'undefined' ? window.StudyPadInkEngine : null;
    if (
      stroke.tool !== 'highlighter'
      && stroke.tool !== 'eraser'
      && typeof Path2D === 'function'
      && eng?.isWasmReady?.()
      && typeof eng.buildRibbonPath2D === 'function'
    ) {
      const cacheKey = `${cssW}x${cssH}:${rawPts.length}:${stroke.done ? 1 : 0}`;
      if (stroke._mirrorPathKey !== cacheKey || !stroke._mirrorPath) {
        const projected = new Array(rawPts.length);
        for (let i = 0; i < rawPts.length; i++) {
          const p = projectInkPoint(rawPts[i], cssW, cssH);
          projected[i] = [p.x, p.y, p.w || fallbackW];
        }
        const profile = stroke.tool === 'ballpoint' || stroke.tool === 'pencil' ? stroke.tool : 'fountain';
        stroke._mirrorPath = eng.buildRibbonPath2D(projected, fallbackW, profile, 0.18);
        stroke._mirrorPathKey = cacheKey;
      }
      if (stroke._mirrorPath) {
        ctx.fill(stroke._mirrorPath);
        ctx.restore();
        return;
      }
    }

    const pts = rawPts.map((pt) => projectInkPoint(pt, cssW, cssH));

    // Highlighter: single continuous quadratic path so overlapping segments stay uniform
    if (stroke.tool === 'highlighter') {
      ctx.lineWidth = Math.max(2, pts[0].w || fallbackW);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) * 0.5;
        const my = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Pen & Eraser: smooth pressure-variable quadratic Bézier segments
    let prevMidX = pts[0].x;
    let prevMidY = pts[0].y;
    for (let i = 1; i < pts.length; i++) {
      const curr = pts[i];
      const next = pts[i + 1];
      const midX = next ? (curr.x + next.x) * 0.5 : curr.x;
      const midY = next ? (curr.y + next.y) * 0.5 : curr.y;
      ctx.lineWidth = Math.max(0.75, curr.w || fallbackW);
      ctx.beginPath();
      ctx.moveTo(prevMidX, prevMidY);
      ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
      ctx.stroke();
      prevMidX = midX;
      prevMidY = midY;
    }
    ctx.restore();
  }

  function renderLiveInkCanvas(canvasEl, qKey, { darkMode = false, showGrid = true, cursor } = {}) {
    if (!canvasEl || typeof canvasEl.getContext !== 'function') return { strokeCount: 0, width: 0, height: 0 };
    const key = normalizeQKey(qKey);
    const strokes = getLiveInkStrokes(key);

    const rect = typeof canvasEl.getBoundingClientRect === 'function'
      ? canvasEl.getBoundingClientRect()
      : { width: 0, height: 0 };
    const cssW = Math.max(120, Math.round(rect.width || canvasEl.clientWidth || 640));
    const cssH = Math.max(75, Math.round(rect.height || canvasEl.clientHeight || Math.round((cssW * 10) / 16)));
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2.5) : 1;
    const pxW = Math.max(1, Math.round(cssW * dpr));
    const pxH = Math.max(1, Math.round(cssH * dpr));

    if (canvasEl.width !== pxW || canvasEl.height !== pxH) {
      canvasEl.width = pxW;
      canvasEl.height = pxH;
    }

    const ctx = canvasEl.getContext('2d');
    if (!ctx) return { strokeCount: strokes.length, width: cssW, height: cssH };
    ensureMirrorInkWasm();

    // 1. Crisp paper background + cached tiled dot grid pattern
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = darkMode ? '#f7f9fb' : '#ffffff';
    ctx.fillRect(0, 0, cssW, cssH);
    if (showGrid) {
      const step = Math.max(16, Math.round(cssW / 28));
      const dotCol = darkMode ? 'rgba(15, 23, 42, 0.14)' : 'rgba(15, 23, 42, 0.13)';
      if (typeof document !== 'undefined' && typeof document.createElement === 'function' && typeof ctx.createPattern === 'function') {
        const gKey = `${step}|${darkMode ? 1 : 0}`;
        if (mirrorGridCache.key !== gKey || !mirrorGridCache.pattern) {
          const tile = document.createElement('canvas');
          tile.width = step;
          tile.height = step;
          const tctx = tile.getContext('2d');
          if (tctx) {
            tctx.fillStyle = dotCol;
            tctx.fillRect(0, 0, 1.25, 1.25);
            mirrorGridCache = { key: gKey, pattern: ctx.createPattern(tile, 'repeat') };
          }
        }
        if (mirrorGridCache.pattern) {
          ctx.fillStyle = mirrorGridCache.pattern;
          ctx.fillRect(step, step, Math.max(0, cssW - step), Math.max(0, cssH - step));
        }
      } else {
        ctx.fillStyle = dotCol;
        for (let y = step; y < cssH; y += step) {
          for (let x = step; x < cssW; x += step) {
            ctx.fillRect(x, y, 1.25, 1.25);
          }
        }
      }
    }
    ctx.restore();

    // 2. Render strokes onto a dedicated offscreen ink layer (Saber-style: highlighters strictly underneath pen ink!)
    if (strokes.length > 0) {
      const renderOrdered = (targetCtx) => {
        for (let i = 0; i < strokes.length; i++) {
          if (strokes[i]?.tool === 'highlighter') drawNormalizedStroke(targetCtx, strokes[i], cssW, cssH);
        }
        for (let i = 0; i < strokes.length; i++) {
          if (strokes[i]?.tool !== 'highlighter') drawNormalizedStroke(targetCtx, strokes[i], cssW, cssH);
        }
      };
      if (!mirrorInkLayer && typeof document !== 'undefined' && typeof document.createElement === 'function') {
        mirrorInkLayer = document.createElement('canvas');
      }
      if (mirrorInkLayer) {
        if (mirrorInkLayer.width !== pxW || mirrorInkLayer.height !== pxH) {
          mirrorInkLayer.width = pxW;
          mirrorInkLayer.height = pxH;
        }
        const lctx = mirrorInkLayer.getContext('2d');
        if (lctx) {
          lctx.save();
          lctx.setTransform(1, 0, 0, 1, 0, 0);
          lctx.clearRect(0, 0, pxW, pxH);
          lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderOrdered(lctx);
          lctx.restore();

          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(mirrorInkLayer, 0, 0);
          ctx.restore();
        }
      } else {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderOrdered(ctx);
        ctx.restore();
      }
    }

    // 3. Subtle live stylus tip indicator when cursor is recent (< 2.5s)
    const activeCur = cursor !== undefined
      ? cursor
      : (liveCursor && liveCursor.qKey === key ? liveCursor : null);
    if (activeCur && (Date.now() - Number(activeCur.at || 0)) < CURSOR_TTL_MS) {
      const pt = projectInkPoint([activeCur.x, activeCur.y, 36], cssW, cssH);
      const isDown = Boolean(activeCur.down);
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isDown ? 8.5 : 6, 0, Math.PI * 2);
      ctx.fillStyle = isDown ? 'rgba(15, 118, 110, 0.22)' : 'rgba(15, 118, 110, 0.14)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isDown ? 3.2 : 2.3, 0, Math.PI * 2);
      ctx.fillStyle = activeCur.tool === 'eraser' ? '#dc2626' : '#0f766e';
      ctx.fill();
      ctx.restore();
    }

    return { strokeCount: strokes.length, width: cssW, height: cssH };
  }

  async function exportLiveInkPng(qKey, { maxEdge = 1360, quality = 0.88 } = {}) {
    const key = normalizeQKey(qKey);
    const strokes = getLiveInkStrokes(key);
    if (!strokes.length) {
      throw new Error('No live handwritten ink strokes on this question yet.');
    }
    const expW = Math.max(1200, Math.min(1800, Number(maxEdge) || 1360));
    const expH = Math.round((expW * 10) / 16);

    const inkLayer = document.createElement('canvas');
    inkLayer.width = expW;
    inkLayer.height = expH;
    const ictx = inkLayer.getContext('2d');
    for (let i = 0; i < strokes.length; i++) {
      drawNormalizedStroke(ictx, strokes[i], expW, expH);
    }

    const paperCanvas = document.createElement('canvas');
    paperCanvas.width = expW;
    paperCanvas.height = expH;
    const pctx = paperCanvas.getContext('2d');
    pctx.fillStyle = '#ffffff';
    pctx.fillRect(0, 0, expW, expH);
    pctx.drawImage(inkLayer, 0, 0);

    const blob = await new Promise((resolve) => paperCanvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Could not export live ink canvas.');
    const processed = await processHandwritingImage(blob, {
      autoCrop: true,
      maxEdge,
      quality,
    });
    return {
      dataUrl: processed.dataUrl,
      width: processed.width,
      height: processed.height,
      cropped: processed.cropped,
      bytes: processed.bytes,
      name: 'live-pad-ink.jpg',
    };
  }

  // ---------------------------------------------------------------------------
  // 3. HOST PAIRING SESSION, REAL-TIME WEBSOCKET & D1 POLLING FALLBACK
  // ---------------------------------------------------------------------------
  let session = null;
  let pollTimer = null;
  let pollInFlight = false;
  let onSnapCallback = null;
  let autoEnsurePromise = null;
  let autoEnsureLastFailAt = 0;

  let ws = null;
  let wsCode = '';
  let wsConnected = false;
  let wsConnecting = false;
  let wsDesired = false;
  let wsPingTimer = null;
  let wsReconnectTimer = null;
  let wsReconnectAttempt = 0;
  let wsUnsupportedCode = '';
  let padOnline = false;
  let companionOnline = false;
  let peerCounts = { host: 0, pad: 0, companion: 0 };

  // Parallel 0ms Wired USB-C Direct Local WebSocket (Desktop 127.0.0.1:8765 <-> Xiaomi Pad 8 via adb reverse)
  let localWs = null;
  let localWsConnected = false;
  let localWsConnecting = false;
  let localWsPingTimer = null;
  let localWsReconnectTimer = null;
  let localPadOnline = false;
  let localPeerCounts = { host: 0, pad: 0 };

  function canUseLocalWired() {
    if (typeof location === 'undefined' || typeof WebSocket !== 'function') return false;
    if (typeof document !== 'undefined' && document.documentElement?.dataset?.studyMode === 'web') return false;
    const host = String(location.hostname || '');
    if (host !== '127.0.0.1' && host !== 'localhost') return false;
    if (/\/(?:snap\.html|s\/?)$/i.test(String(location.pathname || ''))) return false;
    return true;
  }

  function closeLocalWiredSocket() {
    if (localWsPingTimer) { clearInterval(localWsPingTimer); localWsPingTimer = null; }
    if (localWsReconnectTimer) { clearTimeout(localWsReconnectTimer); localWsReconnectTimer = null; }
    localWsConnecting = false;
    const prev = localWs;
    localWs = null;
    const wasOn = localWsConnected || localPadOnline;
    localWsConnected = false;
    localPadOnline = false;
    localPeerCounts = { host: 0, pad: 0 };
    if (prev) {
      try {
        prev.onopen = null;
        prev.onmessage = null;
        prev.onerror = null;
        prev.onclose = null;
        if (prev.readyState === 0 || prev.readyState === 1) prev.close(1000, 'local_close');
      } catch {}
    }
    if (wasOn) emitPresenceAndStatus();
  }

  function openLocalWiredSocket() {
    if (!canUseLocalWired() || !wsDesired) return false;
    if (localWs && (localWs.readyState === 0 || localWs.readyState === 1)) return true;
    if (localWsConnecting) return true;
    localWsConnecting = true;
    try {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const sock = new WebSocket(`${proto}//${location.host}/pad/local-ws?role=host`);
      localWs = sock;
      sock.onopen = () => {
        if (localWs !== sock) return;
        localWsConnecting = false;
        localWsConnected = true;
        localPeerCounts = { host: Math.max(1, localPeerCounts.host), pad: localPeerCounts.pad };
        if (localWsPingTimer) clearInterval(localWsPingTimer);
        localWsPingTimer = setInterval(() => {
          if (localWs === sock && sock.readyState === 1) {
            try { sock.send('ping'); } catch {}
          }
        }, WS_PING_MS);
        const snap = readLiveSnapshot();
        if (snap) {
          try {
            sock.send(JSON.stringify({
              type: 'context',
              activeTitle: snap.title || '',
              activeCourse: snap.course || '',
              activeState: snap,
            }));
          } catch {}
        }
        emitPresenceAndStatus();
      };
      sock.onmessage = (ev) => {
        if (localWs !== sock) return;
        handleWsMessage(ev?.data, { fromLocalWired: true });
      };
      sock.onerror = () => {};
      sock.onclose = () => {
        if (localWs !== sock) return;
        localWs = null;
        localWsConnecting = false;
        localWsConnected = false;
        localPadOnline = false;
        localPeerCounts = { host: 0, pad: 0 };
        if (localWsPingTimer) { clearInterval(localWsPingTimer); localWsPingTimer = null; }
        emitPresenceAndStatus();
        if (wsDesired && canUseLocalWired() && !localWsReconnectTimer) {
          localWsReconnectTimer = setTimeout(() => {
            localWsReconnectTimer = null;
            openLocalWiredSocket();
          }, 2500);
        }
      };
      return true;
    } catch {
      localWsConnecting = false;
      return false;
    }
  }

  async function getUsbStatus() {
    if (!canUseLocalWired() || typeof fetch !== 'function') return { ok: false, adbAvailable: false, devices: [] };
    try {
      const res = await fetch('/api/pad/usb-status', { credentials: 'same-origin' });
      return await res.json().catch(() => ({ ok: false }));
    } catch {
      return { ok: false, adbAvailable: false, devices: [] };
    }
  }

  async function connectUsbWired({ launch = true } = {}) {
    if (!canUseLocalWired() || typeof fetch !== 'function') {
      throw new Error('USB-C 0ms mode requires Study-OS Desktop on http://127.0.0.1:8765.');
    }
    const res = await fetch('/api/pad/usb-connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ launch: Boolean(launch) }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.ok) {
      throw new Error(json?.error || `USB-C bridge error (HTTP ${res.status})`);
    }
    wsDesired = true;
    openLocalWiredSocket();
    setTimeout(() => { syncActiveQuestion({ force: true }); }, 150);
    return json;
  }
  let rtCallbacks = {
    onSnap: null,
    onAction: null,
    onInk: null,
    onPresence: null,
    onStatus: null,
  };
  const recentActionKeys = new Map();
  let ctxHttpThrottleTimer = null;
  let pendingCtxHttpBody = null;
  let lastCtxHttpAt = 0;

  function loadStoredSession() {
    if (session && session.expiresAt > Date.now()) return session;
    try {
      if (typeof localStorage === 'undefined') {
        session = null;
        return null;
      }
      let rawStr = localStorage.getItem(SESSION_KEY);
      if (!rawStr && typeof sessionStorage !== 'undefined') {
        // Migrate any legacy sessionStorage pairing seamlessly
        rawStr = sessionStorage.getItem(SESSION_KEY);
        if (rawStr) {
          localStorage.setItem(SESSION_KEY, rawStr);
          sessionStorage.removeItem(SESSION_KEY);
        }
      }
      const raw = JSON.parse(rawStr || 'null');
      if (raw && raw.code && raw.hostToken && (raw.pushKey || raw.accountBound) && Number(raw.expiresAt) > Date.now() + 60_000) {
        if (!Number.isSafeInteger(Number(raw.lastSeq))) raw.lastSeq = 0;
        if (!Number.isSafeInteger(Number(raw.lastActionSeq))) raw.lastActionSeq = 0;
        session = raw;
        return session;
      }
    } catch {}
    session = null;
    return null;
  }

  function saveStoredSession(next) {
    session = next;
    try {
      if (typeof localStorage === 'undefined') return;
      if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next));
      else {
        localStorage.removeItem(SESSION_KEY);
        if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(SESSION_KEY);
      }
    } catch {}
  }

  async function postRelay(endpoint, body, { includeAuth = false } = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...(includeAuth ? getAuthHeaders() : {}),
    };
    const res = await fetch(`${getApiBase()}${endpoint}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json?.error || `Pad relay HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return json;
  }

  function hexToBase64Url(hexStr) {
    const clean = String(hexStr || '').toLowerCase().replace(/[^0-9a-f]/g, '');
    if (!clean || clean.length % 2 !== 0) return clean;
    let bin = '';
    for (let i = 0; i < clean.length; i += 2) {
      bin += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16));
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToHex(b64u) {
    const clean = String(b64u || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!clean) return '';
    try {
      const padded = clean.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((clean.length + 3) % 4);
      const bin = atob(padded);
      let out = '';
      for (let i = 0; i < bin.length; i++) {
        out += bin.charCodeAt(i).toString(16).padStart(2, '0');
      }
      return out;
    } catch {
      return '';
    }
  }

  function buildPairUrl(sess) {
    if (!sess?.code || !sess?.pushKey) return `${getSnapPageOrigin()}/snap.html`;
    const compactKey = hexToBase64Url(sess.pushKey);
    // 50-byte URL fits QR Version 3 (29x29 fat modules — scans reliably even on older iPad cameras)
    return `${getSnapPageOrigin()}/s/#${sess.code}${compactKey}`;
  }

  function getCompanionUrl(sess) {
    const target = sess && typeof sess === 'object' ? sess : loadStoredSession();
    const code = String(target?.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const key = String(target?.pushKey || target?.key || '').trim();
    if (!code || !key) return `${getSnapPageOrigin()}/companion.html`;
    return `${getSnapPageOrigin()}/companion.html#c=${encodeURIComponent(code)}&k=${encodeURIComponent(key)}`;
  }

  function readMathScratchpadSummary() {
    try {
      const root = typeof window !== 'undefined' ? window : globalThis;
      const raw = root.__studyPadMathSummary;
      if (typeof raw === 'function') {
        return String(raw() || '').trim().slice(0, 1800);
      }
      if (typeof raw === 'string') {
        return raw.trim().slice(0, 1800);
      }
      if (Array.isArray(raw)) {
        return raw.map((item) => String(item || '').trim()).filter(Boolean).join('\n').slice(0, 1800);
      }
    } catch {}
    return '';
  }

  function attachMathScratchpad(snap) {
    if (!snap || typeof snap !== 'object') return snap;
    const summary = readMathScratchpadSummary();
    if (!summary || snap.mathScratchpad) return snap;
    return { ...snap, mathScratchpad: summary };
  }

  function readLiveSnapshot() {
    try {
      const root = typeof window !== 'undefined' ? window : globalThis;
      const snap = root.StudyRunner?.getPadQuestionSnapshot?.();
      return snap && typeof snap === 'object' ? attachMathScratchpad(snap) : null;
    } catch {
      return null;
    }
  }

  function buildContextPayload(opts = {}) {
    const rawSnap = opts.activeState !== undefined ? opts.activeState : readLiveSnapshot();
    const snap = rawSnap && typeof rawSnap === 'object' ? attachMathScratchpad(rawSnap) : rawSnap;
    const activeTitle = String(opts.activeTitle || snap?.title || '').trim();
    const activeCourse = String(opts.activeCourse || snap?.course || '').trim();
    const payload = { activeTitle, activeCourse };
    if (snap !== null && snap !== undefined) {
      payload.activeState = snap;
    } else if (opts.activeState === null) {
      payload.activeState = null;
    }
    return payload;
  }

  async function ensureSession({ activeTitle = '', activeCourse = '', activeState, forceNew = false } = {}) {
    const payload = buildContextPayload({ activeTitle, activeCourse, activeState });
    const existing = forceNew ? null : loadStoredSession();
    // If we already have a full QR-capable session (with pushKey), reuse immediately without network roundtrip
    if (existing && existing.pushKey) {
      updateContext(payload, { force: true });
      return { ...existing, pairUrl: buildPairUrl(existing) };
    }
    const authTok = getAuthToken();
    const created = await postRelay('/pad/session', {
      ...payload,
      ...(forceNew ? { forceNew: true } : {}),
    }, { includeAuth: true });
    const sameCode = Boolean(existing && existing.code === created.code);
    const next = {
      code: created.code,
      hostToken: created.hostToken,
      pushKey: created.pushKey || (sameCode ? existing.pushKey : '') || '',
      expiresAt: Number(created.expiresAt) || (Date.now() + PAIR_TTL_MS),
      lastSeq: sameCode ? Number(existing.lastSeq || 0) : 0,
      lastActionSeq: sameCode ? Number(existing.lastActionSeq || 0) : 0,
      accountSig: authTok ? tokenFingerprint(authTok) : '',
      accountBound: Boolean(authTok),
    };
    saveStoredSession(next);
    wsUnsupportedCode = '';
    return { ...next, pairUrl: buildPairUrl(next) };
  }

  async function autoEnsureAccountSession(opts = {}) {
    const authTok = getAuthToken();
    if (!authTok) return null;
    const sig = tokenFingerprint(authTok);
    const existing = loadStoredSession();
    if (existing && existing.accountSig === sig) {
      updateContext(buildContextPayload(opts));
      return { ...existing, pairUrl: buildPairUrl(existing) };
    }
    if (autoEnsurePromise) return autoEnsurePromise;
    if (!opts.force && Date.now() - autoEnsureLastFailAt < 15_000) {
      return existing ? { ...existing, pairUrl: buildPairUrl(existing) } : null;
    }
    autoEnsurePromise = (async () => {
      try {
        const payload = buildContextPayload(opts);
        // Preserve any already-paired tablet's pushKey when re-attaching a signed-in PC to its single account room!
        const created = await postRelay('/pad/session', {
          ...payload,
          preservePushKey: true,
        }, { includeAuth: true });
        if (!created?.code || !created?.hostToken) {
          return existing ? { ...existing, pairUrl: buildPairUrl(existing) } : null;
        }
        const sameCode = Boolean(existing && existing.code === created.code);
        const next = {
          code: created.code,
          hostToken: created.hostToken,
          pushKey: created.pushKey || (sameCode ? existing.pushKey : '') || '',
          expiresAt: Number(created.expiresAt) || (Date.now() + PAIR_TTL_MS),
          lastSeq: sameCode ? Number(existing.lastSeq || 0) : 0,
          lastActionSeq: sameCode ? Number(existing.lastActionSeq || 0) : 0,
          accountSig: sig,
          accountBound: true,
        };
        saveStoredSession(next);
        wsUnsupportedCode = '';
        autoEnsureLastFailAt = 0;
        return { ...next, pairUrl: buildPairUrl(next) };
      } catch {
        autoEnsureLastFailAt = Date.now();
        return existing ? { ...existing, pairUrl: buildPairUrl(existing) } : null;
      } finally {
        autoEnsurePromise = null;
      }
    })();
    return autoEnsurePromise;
  }

  function flushHttpContext(body, sess) {
    lastCtxHttpAt = Date.now();
    postRelay('/pad/context', body, { includeAuth: true }).then((res) => {
      if (res?.expiresAt && sess && Number(res.expiresAt) > Number(sess.expiresAt || 0)) {
        sess.expiresAt = Number(res.expiresAt);
        saveStoredSession(sess);
      }
    }).catch(() => {});
  }

  function scheduleThrottledHttpContext(body, sess) {
    pendingCtxHttpBody = { body, sess };
    const elapsed = Date.now() - lastCtxHttpAt;
    if (elapsed >= CTX_HTTP_THROTTLE_MS && !ctxHttpThrottleTimer) {
      const next = pendingCtxHttpBody;
      pendingCtxHttpBody = null;
      flushHttpContext(next.body, next.sess);
      return;
    }
    if (ctxHttpThrottleTimer) return;
    const waitMs = Math.max(200, CTX_HTTP_THROTTLE_MS - elapsed);
    ctxHttpThrottleTimer = setTimeout(() => {
      ctxHttpThrottleTimer = null;
      if (!pendingCtxHttpBody) return;
      const next = pendingCtxHttpBody;
      pendingCtxHttpBody = null;
      flushHttpContext(next.body, next.sess);
    }, waitMs);
  }

  function sendWsJson(obj) {
    const encoded = JSON.stringify(obj);
    let sent = false;
    if (localWsConnected && localWs && localWs.readyState === 1) {
      try { localWs.send(encoded); sent = true; } catch {}
    }
    if (wsConnected && ws && ws.readyState === 1) {
      try { ws.send(encoded); sent = true; } catch {}
    }
    return sent;
  }

  let lastCtxSig = '';
  function updateContext(opts = {}, { force = false } = {}) {
    const sess = loadStoredSession();
    const hasLocal = Boolean(localWsConnected && localWs && localWs.readyState === 1);
    if (!sess && !hasLocal) return;
    const payload = buildContextPayload(opts);
    let stateSig = '';
    if (payload.activeState !== undefined) {
      try { stateSig = JSON.stringify(payload.activeState); } catch {}
    }
    const sig = `${sess?.code || 'local'}|${payload.activeCourse}|${payload.activeTitle}|${stateSig}`;
    if (!force && sig === lastCtxSig) return;
    lastCtxSig = sig;
    if (hasLocal || (wsConnected && ws && ws.readyState === 1)) {
      sendWsJson({
        type: 'context',
        activeTitle: payload.activeTitle,
        activeCourse: payload.activeCourse,
        activeState: payload.activeState ?? null,
      });
      if (sess) {
        scheduleThrottledHttpContext({
          code: sess.code,
          hostToken: sess.hostToken,
          ...payload,
        }, sess);
      }
      return;
    }
    if (sess) {
      flushHttpContext({
        code: sess.code,
        hostToken: sess.hostToken,
        ...payload,
      }, sess);
    }
  }

  function syncActiveQuestion({ force = false } = {}) {
    const sess = loadStoredSession();
    const hasLocal = Boolean(localWsConnected && localWs && localWs.readyState === 1);
    if (!sess && !hasLocal) return;
    const snap = readLiveSnapshot();
    if (!snap) return;
    updateContext({
      activeTitle: snap.title || '',
      activeCourse: snap.course || '',
      activeState: snap,
    }, { force });
  }

  function isPadOnline() {
    return Boolean(padOnline || localPadOnline);
  }

  function isRealtimeConnected() {
    return Boolean((wsConnected && ws && ws.readyState === 1) || (localWsConnected && localWs && localWs.readyState === 1));
  }

  function getPeerStatus() {
    const sess = loadStoredSession();
    const wiredLive = Boolean(localWsConnected && localPadOnline);
    const anyPad = Boolean(padOnline || localPadOnline);
    const anyWs = isRealtimeConnected();
    return {
      paired: Boolean(sess || wiredLive),
      wired: wiredLive,
      localReady: Boolean(localWsConnected),
      code: sess?.code || (wiredLive ? 'USB0MS' : ''),
      accountBound: Boolean(sess?.accountBound),
      wsConnected: anyWs,
      padOnline: anyPad,
      companionOnline: Boolean(companionOnline),
      host: Math.max(peerCounts.host, localPeerCounts.host, anyWs ? 1 : 0),
      pad: (peerCounts.pad || 0) + (localPeerCounts.pad || 0),
      companion: peerCounts.companion || 0,
      mode: wiredLive ? 'usb' : (anyWs ? 'ws' : (sess ? 'poll' : 'off')),
    };
  }

  function emitPresenceAndStatus() {
    const st = getPeerStatus();
    try {
      rtCallbacks.onPresence?.({
        host: st.host,
        pad: st.pad,
        companion: st.companion,
        padOnline: st.padOnline,
        companionOnline: st.companionOnline,
        wsConnected: st.wsConnected,
      });
    } catch {}
    try {
      rtCallbacks.onStatus?.(st);
    } catch {}
  }

  function isDuplicateEphemeralAction(act) {
    const now = Date.now();
    for (const [k, ts] of recentActionKeys.entries()) {
      if (now - ts > 3000) recentActionKeys.delete(k);
    }
    const key = `${act?.type || ''}|${act?.questionId || ''}|${act?.displayIndex ?? ''}|${act?.at || ''}`;
    if (act?.at && recentActionKeys.has(key)) return true;
    if (act?.at) recentActionKeys.set(key, now);
    return false;
  }

  async function dispatchIncomingAction(act, incomingSeq = 0) {
    if (!act || typeof act !== 'object') return;
    const sess = loadStoredSession();
    const seq = Number(incomingSeq || act.seq || 0);
    if (sess && seq > 0) {
      if (seq <= Number(sess.lastActionSeq || 0)) return;
      sess.lastActionSeq = seq;
      saveStoredSession(sess);
    } else if (isDuplicateEphemeralAction(act)) {
      return;
    }
    try {
      if (typeof rtCallbacks.onAction === 'function') {
        await rtCallbacks.onAction(act);
      } else {
        const root = typeof window !== 'undefined' ? window : globalThis;
        await root.StudyRunner?.applyPadAction?.(act);
      }
    } catch {}
    syncActiveQuestion({ force: true });
    setTimeout(() => { syncActiveQuestion(); }, 180);
  }

  function dispatchIncomingSnap(rawSnap, incomingSeq = 0) {
    if (!rawSnap || typeof rawSnap !== 'object' || !rawSnap.dataUrl) return;
    const sess = loadStoredSession();
    const seq = Number(incomingSeq || rawSnap.seq || 0);
    if (sess && seq > 0) {
      if (seq <= Number(sess.lastSeq || 0)) return;
      sess.lastSeq = seq;
      saveStoredSession(sess);
    }
    const normalized = {
      ...rawSnap,
      autoOcr: Boolean(rawSnap.autoOcr),
    };
    const handler = typeof rtCallbacks.onSnap === 'function' ? rtCallbacks.onSnap : onSnapCallback;
    if (typeof handler === 'function') {
      try { handler(normalized); } catch {}
    }
  }

  function resolveWsUrl(ticketRes, sess) {
    const rawUrl = String(ticketRes?.wsUrl || ticketRes?.url || '').trim();
    const wsBase = getApiBase().replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
    if (rawUrl) {
      if (/^wss?:\/\//i.test(rawUrl)) return rawUrl;
      if (/^https?:\/\//i.test(rawUrl)) {
        return rawUrl.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
      }
      if (rawUrl.startsWith('/')) return `${wsBase}${rawUrl}`;
      return `${wsBase}/${rawUrl}`;
    }
    if (ticketRes?.ticket && sess?.code) {
      const wsPath = typeof ticketRes.wsPath === 'string' && ticketRes.wsPath.startsWith('/')
        ? ticketRes.wsPath
        : '/pad/ws';
      return `${wsBase}${wsPath}?code=${encodeURIComponent(sess.code)}&ticket=${encodeURIComponent(ticketRes.ticket)}`;
    }
    return '';
  }

  function clearWsTimers() {
    if (wsPingTimer) {
      clearInterval(wsPingTimer);
      wsPingTimer = null;
    }
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
  }

  function closeRealtimeSocket({ keepDesired = false } = {}) {
    if (!keepDesired) wsDesired = false;
    clearWsTimers();
    wsConnecting = false;
    const prevSocket = ws;
    ws = null;
    wsCode = '';
    const wasConnected = wsConnected || padOnline || companionOnline;
    wsConnected = false;
    padOnline = false;
    companionOnline = false;
    peerCounts = { host: 0, pad: 0, companion: 0 };
    if (prevSocket) {
      try {
        prevSocket.onopen = null;
        prevSocket.onmessage = null;
        prevSocket.onerror = null;
        prevSocket.onclose = null;
        if (prevSocket.readyState === 0 || prevSocket.readyState === 1) {
          prevSocket.close(1000, 'client_close');
        }
      } catch {}
    }
    if (wasConnected) emitPresenceAndStatus();
  }

  function scheduleWsReconnect() {
    if (!wsDesired || wsReconnectTimer) return;
    const sess = loadStoredSession();
    if (!sess || wsUnsupportedCode === sess.code) return;
    const delay = Math.min(WS_RECONNECT_MAX_MS, WS_RECONNECT_BASE_MS * Math.pow(2, Math.min(wsReconnectAttempt, 5)));
    wsReconnectAttempt++;
    wsReconnectTimer = setTimeout(() => {
      wsReconnectTimer = null;
      if (!wsDesired) return;
      openRealtimeSocket();
    }, delay);
  }

  function handleWsMessage(rawData, { fromLocalWired = false } = {}) {
    if (typeof rawData !== 'string') return;
    if (rawData === 'pong' || rawData === 'ping') return;
    let msg = null;
    try { msg = JSON.parse(rawData); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    const type = String(msg.type || '');
    if (type === 'pong') return;

    if (type === 'hello') {
      const hostCnt = Math.max(1, Number(msg.peers?.host ?? msg.host ?? 1));
      const padCnt = Math.max(0, Number(msg.peers?.pad ?? msg.pad ?? 0));
      const compCnt = Math.max(0, Number(msg.peers?.companion ?? msg.companion ?? 0));
      if (fromLocalWired) {
        localPeerCounts = { host: hostCnt, pad: padCnt };
        localPadOnline = padCnt > 0;
      } else {
        peerCounts = { host: hostCnt, pad: padCnt, companion: compCnt };
        padOnline = padCnt > 0;
        companionOnline = compCnt > 0 || Boolean(msg.peers?.companionOnline ?? msg.companionOnline);
      }
      if (msg.inkByQKey && typeof msg.inkByQKey === 'object') {
        strokesByQKey = hydrateInkStore(strokesByQKey, msg.inkByQKey);
        try {
          rtCallbacks.onInk?.({
            type: 'hello',
            qKey: '',
            strokes: null,
            strokesByQKey,
            cursor: liveCursor,
          });
        } catch {}
      }
      emitPresenceAndStatus();
      return;
    }

    if (type === 'presence') {
      const hostCnt = Math.max(1, Number(msg.host ?? msg.peers?.host ?? 1));
      const padCnt = Math.max(0, Number(msg.pad ?? msg.peers?.pad ?? 0));
      const compCnt = Math.max(0, Number(msg.companion ?? msg.peers?.companion ?? 0));
      if (fromLocalWired) {
        const wasOffline = !localPadOnline;
        localPeerCounts = { host: hostCnt, pad: padCnt };
        localPadOnline = padCnt > 0;
        if (wasOffline && localPadOnline) {
          syncActiveQuestion({ force: true });
        }
      } else {
        peerCounts = { host: hostCnt, pad: padCnt, companion: compCnt };
        padOnline = padCnt > 0;
        companionOnline = compCnt > 0 || Boolean(msg.companionOnline ?? msg.peers?.companionOnline);
      }
      emitPresenceAndStatus();
      return;
    }

    if (
      type === 'ink_start' || type === 'ink_pts' || type === 'ink_end' ||
      type === 'ink_undo' || type === 'ink_redo' || type === 'ink_clear' || type === 'ink_sync'
    ) {
      if (fromLocalWired && !localPadOnline) {
        localPadOnline = true;
        localPeerCounts = { host: Math.max(1, localPeerCounts.host), pad: Math.max(1, localPeerCounts.pad) };
        emitPresenceAndStatus();
      } else if (!fromLocalWired && !padOnline) {
        padOnline = true;
        peerCounts = { host: Math.max(1, peerCounts.host), pad: Math.max(1, peerCounts.pad) };
        emitPresenceAndStatus();
      }
      strokesByQKey = applyInkEvent(strokesByQKey, msg);
      const qKey = normalizeQKey(msg.qKey || msg.questionKey || msg.questionId || 'default');
      const curStrokes = getLiveInkStrokes(qKey);
      if (type === 'ink_start' || type === 'ink_pts') {
        const ptsSrc = Array.isArray(msg.pts) ? msg.pts
          : (Array.isArray(msg.stroke?.pts) ? msg.stroke.pts : (msg.pt ? [msg.pt] : []));
        const lastRaw = ptsSrc.length ? ptsSrc[ptsSrc.length - 1] : null;
        const lastPt = lastRaw ? sanitizeInkPoint(lastRaw) : null;
        if (lastPt) {
          liveCursor = {
            qKey,
            x: lastPt[0],
            y: lastPt[1],
            down: true,
            tool: String(msg.tool || msg.stroke?.tool || 'pen'),
            at: Date.now(),
          };
        }
      } else if (type === 'ink_end' && liveCursor && liveCursor.qKey === qKey) {
        liveCursor = { ...liveCursor, down: false, at: Date.now() };
      } else if (type === 'ink_clear' && liveCursor && liveCursor.qKey === qKey) {
        liveCursor = null;
      }
      try {
        rtCallbacks.onInk?.({
          type,
          qKey,
          strokes: curStrokes,
          cursor: liveCursor && liveCursor.qKey === qKey ? { ...liveCursor } : null,
          msg,
        });
      } catch {}
      return;
    }

    if (type === 'cursor') {
      const qKey = normalizeQKey(msg.qKey || msg.questionKey || msg.questionId || 'default');
      if (msg.visible === false) {
        if (!liveCursor || liveCursor.qKey === qKey) liveCursor = null;
      } else {
        const x = clampNum(Math.round(Number(msg.x) || 0), 0, INK_COORD_MAX);
        const y = clampNum(Math.round(Number(msg.y) || 0), 0, INK_COORD_MAX);
        liveCursor = {
          qKey,
          x,
          y,
          down: Boolean(msg.down),
          tool: String(msg.tool || 'pen'),
          at: Date.now(),
        };
      }
      if (!padOnline) {
        padOnline = true;
        peerCounts = { host: Math.max(1, peerCounts.host), pad: Math.max(1, peerCounts.pad) };
        emitPresenceAndStatus();
      }
      try {
        rtCallbacks.onInk?.({
          type: 'cursor',
          qKey,
          strokes: getLiveInkStrokes(qKey),
          cursor: liveCursor ? { ...liveCursor } : null,
        });
      } catch {}
      return;
    }

    if (type === 'action') {
      const act = msg.action && typeof msg.action === 'object' ? msg.action : msg;
      dispatchIncomingAction(act, Number(msg.actionSeq || act.seq || msg.seq || 0));
      return;
    }

    if (type === 'snap') {
      const rawSnap = msg.snap && typeof msg.snap === 'object'
        ? { ...msg.snap, autoOcr: Boolean(msg.snap.autoOcr || msg.autoOcr) }
        : { ...msg, autoOcr: Boolean(msg.autoOcr) };
      dispatchIncomingSnap(rawSnap, Number(msg.snapSeq || rawSnap.seq || msg.seq || 0));
    }
  }

  async function openRealtimeSocket() {
    const sess = loadStoredSession();
    if (!sess || !wsDesired) return false;
    if (typeof WebSocket !== 'function') return false;
    if (wsUnsupportedCode === sess.code) return false;
    if (ws && wsCode === sess.code && (ws.readyState === 0 || ws.readyState === 1)) return true;
    if (wsConnecting && wsCode === sess.code) return true;

    if (ws && wsCode !== sess.code) {
      closeRealtimeSocket({ keepDesired: true });
    }

    wsConnecting = true;
    wsCode = sess.code;
    try {
      const ticketRes = await postRelay('/pad/ws-ticket', {
        code: sess.code,
        hostToken: sess.hostToken,
      }, { includeAuth: true });
      if (!wsDesired || loadStoredSession()?.code !== sess.code) {
        wsConnecting = false;
        return false;
      }
      if (!ticketRes || ticketRes.wsSupported === false || !ticketRes.ticket) {
        wsUnsupportedCode = sess.code;
        wsConnecting = false;
        emitPresenceAndStatus();
        return false;
      }
      const wsUrl = resolveWsUrl(ticketRes, sess);
      if (!wsUrl) {
        wsUnsupportedCode = sess.code;
        wsConnecting = false;
        return false;
      }

      const sock = new WebSocket(wsUrl);
      ws = sock;

      sock.onopen = () => {
        if (ws !== sock) return;
        wsConnecting = false;
        wsConnected = true;
        wsReconnectAttempt = 0;
        peerCounts = { host: Math.max(1, peerCounts.host), pad: peerCounts.pad };
        clearWsTimers();
        wsPingTimer = setInterval(() => {
          if (ws === sock && sock.readyState === 1) {
            try { sock.send('ping'); } catch {}
          }
        }, WS_PING_MS);
        // Push current active exercise context immediately over WS (< 30ms)
        const snap = readLiveSnapshot();
        if (snap) {
          sendWsJson({
            type: 'context',
            activeTitle: snap.title || '',
            activeCourse: snap.course || '',
            activeState: snap,
          });
        }
        emitPresenceAndStatus();
      };

      sock.onmessage = (ev) => {
        if (ws !== sock) return;
        handleWsMessage(ev?.data);
      };

      sock.onerror = () => {
        // Close event handles cleanup & reconnect backoff
      };

      sock.onclose = (ev) => {
        if (ws !== sock) return;
        ws = null;
        wsConnecting = false;
        wsConnected = false;
        padOnline = false;
        companionOnline = false;
        peerCounts = { host: 0, pad: 0, companion: 0 };
        clearWsTimers();
        if (ev?.code === 4004 || ev?.code === 4404) {
          disconnect();
          return;
        }
        emitPresenceAndStatus();
        if (wsDesired) {
          scheduleWsReconnect();
          if (pollTimer) pollOnce();
        }
      };

      return true;
    } catch (err) {
      wsConnecting = false;
      const msgStr = String(err?.message || '');
      if (err?.status === 404 && /expired/i.test(msgStr)) {
        disconnect();
        return false;
      }
      if (err?.status === 404 || err?.status === 501 || /unknown pad relay/i.test(msgStr)) {
        // Backend does not expose WS yet: gracefully remain on D1 polling without disconnecting
        wsUnsupportedCode = sess.code;
        emitPresenceAndStatus();
        return false;
      }
      scheduleWsReconnect();
      return false;
    }
  }

  function ensureFallbackPollInterval(sess) {
    if (!sess) return;
    if (pollTimer && pollSessionCode === sess.code) return;
    if (pollTimer) clearInterval(pollTimer);
    pollSessionCode = sess.code;
    pollTimer = setInterval(pollOnce, 1800);
    if (!isRealtimeConnected()) pollOnce();
  }

  function connectRealtime({ onSnap, onAction, onInk, onPresence, onStatus } = {}) {
    if (onSnap !== undefined) {
      rtCallbacks.onSnap = onSnap;
      onSnapCallback = onSnap;
    }
    if (onAction !== undefined) rtCallbacks.onAction = onAction;
    if (onInk !== undefined) rtCallbacks.onInk = onInk;
    if (onPresence !== undefined) rtCallbacks.onPresence = onPresence;
    if (onStatus !== undefined) rtCallbacks.onStatus = onStatus;

    const sess = loadStoredSession();
    const canLocal = canUseLocalWired();
    if (!sess && !canLocal) return false;

    wsDesired = true;
    if (canLocal) openLocalWiredSocket();
    if (sess) {
      ensureFallbackPollInterval(sess);
      openRealtimeSocket();
    }
    return true;
  }

  async function pollOnce() {
    const sess = loadStoredSession();
    const runnerEl = typeof document !== 'undefined' ? document.getElementById('view-runner') : null;
    if (
      !sess ||
      pollInFlight ||
      isRealtimeConnected() ||
      (typeof document !== 'undefined' && document.hidden) ||
      (runnerEl && runnerEl.hidden)
    ) {
      return;
    }
    pollInFlight = true;
    try {
      const res = await postRelay('/pad/pull', {
        code: sess.code,
        hostToken: sess.hostToken,
        after: Number(sess.lastSeq || 0),
        afterAction: Number(sess.lastActionSeq || 0),
      });
      let dirty = false;
      if (res?.expiresAt && Number(res.expiresAt) > Number(sess.expiresAt || 0)) {
        sess.expiresAt = Number(res.expiresAt);
        dirty = true;
      }
      if (res?.snap?.dataUrl && Number(res.snapSeq) > Number(sess.lastSeq || 0)) {
        dirty = false;
        dispatchIncomingSnap(res.snap, Number(res.snapSeq));
      }
      const incomingActionSeq = Number(res?.actionSeq || res?.action?.seq || 0);
      if (res?.action && incomingActionSeq > Number(sess.lastActionSeq || 0)) {
        dirty = false;
        await dispatchIncomingAction(res.action, incomingActionSeq);
      } else if (incomingActionSeq > Number(sess.lastActionSeq || 0) && !res?.action) {
        sess.lastActionSeq = incomingActionSeq;
        dirty = true;
      }
      if (dirty) saveStoredSession(sess);
    } catch (err) {
      if (/expired|404/i.test(String(err?.message || ''))) {
        disconnect();
      }
    } finally {
      pollInFlight = false;
    }
  }

  let pollSessionCode = '';
  function startPolling(cb) {
    if (typeof cb === 'function') {
      onSnapCallback = cb;
      rtCallbacks.onSnap = cb;
    }
    const sess = loadStoredSession();
    if (!sess) return;
    wsDesired = true;
    ensureFallbackPollInterval(sess);
    openRealtimeSocket();
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    pollSessionCode = '';
    if (ctxHttpThrottleTimer) {
      clearTimeout(ctxHttpThrottleTimer);
      ctxHttpThrottleTimer = null;
    }
    pendingCtxHttpBody = null;
    closeRealtimeSocket({ keepDesired: false });
    closeLocalWiredSocket();
  }

  function disconnect() {
    stopPolling();
    lastCtxSig = '';
    wsUnsupportedCode = '';
    strokesByQKey = {};
    liveCursor = null;
    recentActionKeys.clear();
    saveStoredSession(null);
    emitPresenceAndStatus();
  }

  function getActiveSession() {
    const s = loadStoredSession();
    return s ? { ...s, pairUrl: buildPairUrl(s) } : null;
  }

  // ---------------------------------------------------------------------------
  // 4. BROWSER-NATIVE LIVE WINDOW / iPAD PEEK (getDisplayMedia)
  //    Zero Tailscale, zero ADB, zero copy-paste: pick Goodnotes/Notability Mac
  //    window, QuickTime USB-C iPad mirror, AirPlay/Sidecar, or scrcpy once,
  //    then grab auto-cropped frames with 1 click or Alt+P!
  // ---------------------------------------------------------------------------
  let livePeekStream = null;
  let livePeekVideo = null;
  let livePeekLabel = '';
  let livePeekOnEnded = null;

  function canLivePeek() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) return false;
    try {
      if (window.innerWidth <= 760 && window.matchMedia?.('(pointer: coarse)').matches) return false;
    } catch {}
    return true;
  }

  function isLivePeekActive() {
    return Boolean(livePeekStream && livePeekStream.getVideoTracks().some((t) => t.readyState === 'live'));
  }

  function getLivePeekLabel() {
    return isLivePeekActive() ? (livePeekLabel || 'iPad / Window') : '';
  }

  function stopLivePeek() {
    const cb = livePeekOnEnded;
    livePeekOnEnded = null;
    if (livePeekStream) {
      try { livePeekStream.getTracks().forEach((t) => t.stop()); } catch {}
      livePeekStream = null;
    }
    if (livePeekVideo) {
      try { livePeekVideo.srcObject = null; } catch {}
      livePeekVideo = null;
    }
    livePeekLabel = '';
    if (typeof cb === 'function') {
      try { cb(); } catch {}
    }
  }

  async function startLivePeek({ onEnded } = {}) {
    if (!canLivePeek()) {
      throw new Error('Live Window Peek requires a desktop browser (Chrome, Safari, Edge, or Arc).');
    }
    stopLivePeek();
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { cursor: 'never' },
      audio: false,
    });
    const track = stream.getVideoTracks()[0];
    if (!track) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('No video window was selected.');
    }
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play().catch(() => {});
    await new Promise((resolve) => {
      if (video.videoWidth > 0) return resolve();
      const t = setTimeout(resolve, 1200);
      video.addEventListener('loadedmetadata', () => { clearTimeout(t); resolve(); }, { once: true });
    });
    livePeekStream = stream;
    livePeekVideo = video;
    livePeekLabel = String(track.label || 'iPad / Window').slice(0, 36);
    livePeekOnEnded = typeof onEnded === 'function' ? onEnded : null;
    track.addEventListener('ended', () => stopLivePeek(), { once: true });
    return { label: livePeekLabel };
  }

  async function captureLivePeekFrame({ autoCrop = true, maxEdge = 1360, quality = 0.86 } = {}) {
    if (!isLivePeekActive() || !livePeekVideo) {
      throw new Error('Live Peek is not connected. Click Live Peek to pick your iPad or Goodnotes window.');
    }
    const vw = livePeekVideo.videoWidth || 0;
    const vh = livePeekVideo.videoHeight || 0;
    if (vw < 40 || vh < 40) {
      throw new Error('Waiting for window video frame — make sure your iPad/Goodnotes window is not minimized.');
    }
    const c = document.createElement('canvas');
    c.width = vw;
    c.height = vh;
    const ctx = c.getContext('2d');
    ctx.drawImage(livePeekVideo, 0, 0, vw, vh);
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) throw new Error('Could not grab frame from window.');
    const processed = await processHandwritingImage(blob, { autoCrop, maxEdge, quality });
    return {
      ...processed,
      name: 'live-peek.jpg',
      label: livePeekLabel || 'iPad / Window',
    };
  }

  // ---------------------------------------------------------------------------
  // 5. PC -> TABLET CONTINUITY HANDOFF POPUP (Zero-QR Account Auto-Sync)
  //    Read-only /pad/account-status check: when signed in on tablet/secondary
  //    device and PC is active on a task, offers a 1-tap jump straight to /snap.html.
  // ---------------------------------------------------------------------------
  const HANDOFF_DISMISS_KEY = 'study-os-pad-handoff-dismissed';
  let handoffLastCheckAt = 0;
  let handoffInFlight = false;
  let handoffEl = null;

  async function checkAccountStatus() {
    if (!getAuthToken()) return null;
    try {
      return await postRelay('/pad/account-status', {}, { includeAuth: true });
    } catch {
      return null;
    }
  }

  function removeContinuityBanner() {
    if (handoffEl && handoffEl.parentNode) {
      try {
        if (typeof handoffEl.hidePopover === 'function' && handoffEl.matches?.(':popover-open')) {
          handoffEl.hidePopover();
        }
      } catch {}
      handoffEl.parentNode.removeChild(handoffEl);
    }
    handoffEl = null;
  }

  function showContinuityBanner(status) {
    if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return;
    const runnerEl = document.getElementById('view-runner');
    if (runnerEl && !runnerEl.hidden) {
      removeContinuityBanner();
      return;
    }
    const code = String(status?.code || '').trim();
    if (!code) return;
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(HANDOFF_DISMISS_KEY) === code) return;
    } catch {}

    removeContinuityBanner();
    const isNb = String(document.documentElement?.lang || '').toLowerCase().startsWith('nb')
      || String(document.documentElement?.lang || '').toLowerCase().startsWith('no');
    const course = String(status.activeCourse || '').trim();
    const title = String(status.activeTitle || '').trim();
    const subtitle = [course, title].filter(Boolean).join(' · ') || (isNb ? 'Aktiv oppgave på PC' : 'Active exercise on PC');

    if (!document.getElementById('study-pad-handoff-style') && document.head) {
      const style = document.createElement('style');
      style.id = 'study-pad-handoff-style';
      style.textContent = `
        .study-pad-handoff{position:fixed;left:50%;bottom:max(18px,env(safe-area-inset-bottom,18px));transform:translateX(-50%);z-index:9400;display:flex;align-items:center;gap:12px;max-width:min(94vw,540px);padding:10px 12px 10px 14px;border-radius:999px;background:rgba(15,23,21,0.92);color:#f3faf7;border:1px solid rgba(52,211,153,0.38);box-shadow:0 16px 40px rgba(0,0,0,0.32),inset 0 1px 0 rgba(255,255,255,0.08);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);font:500 13px/1.35 -apple-system,BlinkMacSystemFont,"Inter",sans-serif;margin:0;inset:auto auto max(18px,env(safe-area-inset-bottom,18px)) 50%}
        .study-pad-handoff-dot{width:8px;height:8px;border-radius:50%;background:#34d399;box-shadow:0 0 0 4px rgba(52,211,153,0.2);flex-shrink:0}
        .study-pad-handoff-copy{min-width:0;flex:1;display:flex;flex-direction:column;gap:1px}
        .study-pad-handoff-kicker{font-size:11px;font-weight:700;letter-spacing:0.03em;text-transform:uppercase;color:#6ee7b7}
        .study-pad-handoff-sub{font-size:12.5px;color:#e5f3ee;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px}
        .study-pad-handoff-cta{display:inline-flex;align-items:center;gap:6px;padding:7px 13px;border-radius:999px;background:#10b981;color:#052019;font-size:12.5px;font-weight:700;text-decoration:none;white-space:nowrap;flex-shrink:0;transition:transform 140ms ease-out,background-color 140ms ease-out}
        .study-pad-handoff-cta:hover{background:#34d399}
        .study-pad-handoff-cta:active{transform:scale(0.97)}
        .study-pad-handoff-cta:focus-visible,.study-pad-handoff-close:focus-visible{outline:2px solid #6ee7b7;outline-offset:2px}
        .study-pad-handoff-close{width:28px;height:28px;border-radius:999px;border:0;background:rgba(255,255,255,0.08);color:#cbd5e1;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0}
        .study-pad-handoff-close:hover{background:rgba(255,255,255,0.16);color:#ffffff}
        @media (prefers-reduced-motion:reduce){.study-pad-handoff-cta{transition:none}}
      `;
      document.head.appendChild(style);
    }

    const bar = document.createElement('div');
    bar.id = 'study-pad-handoff-pill';
    bar.className = 'study-pad-handoff';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', isNb ? 'Live Pad klar på PC' : 'Live Pad active on PC');
    if (typeof HTMLElement !== 'undefined' && Object.prototype.hasOwnProperty.call(HTMLElement.prototype, 'popover')) {
      bar.setAttribute('popover', 'manual');
    }

    const dot = document.createElement('span');
    dot.className = 'study-pad-handoff-dot';
    dot.setAttribute('aria-hidden', 'true');

    const copy = document.createElement('div');
    copy.className = 'study-pad-handoff-copy';
    const kicker = document.createElement('span');
    kicker.className = 'study-pad-handoff-kicker';
    kicker.textContent = status.hostOnline
      ? (isNb ? 'Live på PC nå' : 'Live on PC now')
      : (isNb ? 'Nylig aktiv på PC' : 'Active on PC');
    const sub = document.createElement('span');
    sub.className = 'study-pad-handoff-sub';
    sub.textContent = subtitle;
    copy.appendChild(kicker);
    copy.appendChild(sub);

    const cta = document.createElement('a');
    cta.className = 'study-pad-handoff-cta';
    cta.href = '/snap.html';
    cta.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/></svg><span>${isNb ? 'Åpne Live Pad →' : 'Open Live Pad →'}</span>`;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'study-pad-handoff-close';
    closeBtn.setAttribute('aria-label', isNb ? 'Lukk varsel' : 'Dismiss');
    closeBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';
    closeBtn.addEventListener('click', () => {
      try {
        if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(HANDOFF_DISMISS_KEY, code);
      } catch {}
      removeContinuityBanner();
    });

    bar.appendChild(dot);
    bar.appendChild(copy);
    bar.appendChild(cta);
    bar.appendChild(closeBtn);
    document.body.appendChild(bar);
    handoffEl = bar;
    try {
      if (typeof bar.showPopover === 'function') bar.showPopover();
    } catch {}
  }

  // ---------------------------------------------------------------------------
  // 5B. PHONE AI COMPANION QR MODAL (Apple Liquid Glass <dialog closedby="any">)
  //     Callable from both main Study-OS Runner and snap.html!
  // ---------------------------------------------------------------------------
  let companionDialogEl = null;
  let companionCopyTimer = null;
  let companionLastStatusMsg = '';

  function legacyCopyText(text) {
    if (typeof document === 'undefined' || !document.body) return false;
    const prevFocus = document.activeElement;
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0;pointer-events:none';
    document.body.appendChild(field);
    field.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      field.remove();
      try { prevFocus?.focus?.({ preventScroll: true }); } catch {}
    }
  }

  function ensureCompanionModalStyles() {
    if (typeof document === 'undefined' || !document.head) return;
    if (document.getElementById('study-companion-modal-style')) return;
    const style = document.createElement('style');
    style.id = 'study-companion-modal-style';
    style.textContent = `
      dialog.study-companion-dialog{margin:auto;padding:0;border:1px solid var(--glass-edge,rgba(17,22,21,0.1));border-radius:26px;width:min(92vw,396px);max-height:min(90dvh,660px);background:var(--glass-bg-strong,rgba(255,255,255,0.92));color:var(--ink,#111615);box-shadow:0 28px 72px rgba(9,13,12,0.28),inset 0 1px 0 rgba(255,255,255,0.85);backdrop-filter:blur(24px) saturate(185%);-webkit-backdrop-filter:blur(24px) saturate(185%);overflow:auto;font:500 14px/1.48 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,sans-serif}
      dialog.study-companion-dialog:modal{overscroll-behavior:contain}
      dialog.study-companion-dialog::backdrop{background:rgba(9,13,12,0.48);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);overflow:hidden;overscroll-behavior:contain}
      html[data-theme="dark"] dialog.study-companion-dialog{background:rgba(19,27,24,0.92);color:#eff4f2;border-color:rgba(255,255,255,0.14);box-shadow:0 30px 76px rgba(0,0,0,0.62),inset 0 1px 0 rgba(255,255,255,0.1)}
      @media (prefers-color-scheme:dark){:root:not([data-theme="light"]) dialog.study-companion-dialog{background:rgba(19,27,24,0.92);color:#eff4f2;border-color:rgba(255,255,255,0.14)}}
      .sc-modal-body{padding:20px 20px 22px;display:flex;flex-direction:column;gap:14px}
      .sc-modal-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
      .sc-modal-kicker{font-size:11px;font-weight:750;letter-spacing:0.08em;text-transform:uppercase;color:var(--accent,#0f6e57);margin:0 0 2px}
      .sc-modal-title{margin:0;font-size:19px;font-weight:720;letter-spacing:-0.02em;line-height:1.2}
      .sc-modal-sub{margin:4px 0 0;font-size:13px;color:var(--muted,#4e5c59);line-height:1.45}
      .sc-modal-close{min-width:44px;min-height:44px;border-radius:999px;border:1px solid var(--line,rgba(17,22,21,0.1));background:var(--panel-alt,rgba(17,22,21,0.05));color:inherit;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;transition:background-color 140ms ease,transform 100ms ease}
      .sc-modal-close:hover{background:var(--accent-soft,rgba(15,110,87,0.12))}
      .sc-modal-close:active{transform:scale(0.95)}
      .sc-modal-close:focus-visible,.sc-modal-btn:focus-visible{outline:2.5px solid var(--focus-ring,#0f6e57);outline-offset:2px}
      .sc-modal-qr-wrap{display:flex;flex-direction:column;align-items:center;gap:10px;padding:16px;border-radius:20px;background:var(--panel-alt,rgba(15,23,21,0.04));border:1px solid var(--line,rgba(17,22,21,0.08))}
      .sc-modal-qr-box{width:220px;height:220px;padding:10px;border-radius:18px;background:#ffffff;box-shadow:0 8px 24px rgba(15,23,21,0.1);display:flex;align-items:center;justify-content:center}
      .sc-modal-qr-box svg{width:200px;height:200px;display:block;border-radius:8px}
      .sc-modal-code-row{display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;background:var(--panel,#ffffff);border:1px solid var(--line,rgba(17,22,21,0.1));font-size:12.5px;color:var(--muted,#4e5c59)}
      .sc-modal-code{font-family:ui-monospace,"SF Mono",Menlo,monospace;font-size:15px;font-weight:750;letter-spacing:0.16em;color:var(--ink,#111615);font-variant-numeric:tabular-nums}
      .sc-modal-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      .sc-modal-btn{min-height:44px;padding:10px 14px;border-radius:14px;font:650 13.5px/1.2 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",sans-serif;display:inline-flex;align-items:center;justify-content:center;gap:7px;cursor:pointer;text-decoration:none;border:1px solid var(--line,rgba(17,22,21,0.12));background:var(--panel,#ffffff);color:var(--ink,#111615);transition:transform 100ms ease,background-color 140ms ease}
      .sc-modal-btn:active{transform:scale(0.97)}
      .sc-modal-btn.is-primary{background:var(--accent,#0f6e57);border-color:var(--accent,#0f6e57);color:#ffffff}
      html[data-theme="dark"] .sc-modal-btn.is-primary{color:#091512}
      .sc-modal-status{min-height:18px;text-align:center;font-size:12.5px;font-weight:600;color:var(--accent,#0f6e57);opacity:0;transition:opacity 160ms ease}
      .sc-modal-status.is-show{opacity:1}
      .sc-modal-status.is-err{color:var(--bad,#b91c34)}
      .sc-modal-note{margin:0;font-size:11.5px;line-height:1.45;color:var(--muted,#4e5c59);text-align:center}
      @media (prefers-reduced-motion:reduce){.sc-modal-close,.sc-modal-btn,.sc-modal-status{transition:none}}
    `;
    document.head.appendChild(style);
  }

  function openCompanionModal(sessInput) {
    if (typeof document === 'undefined' || !document.body) return null;
    ensureCompanionModalStyles();

    if (companionDialogEl && companionDialogEl.parentNode) {
      try { if (companionDialogEl.open) companionDialogEl.close(); } catch {}
      companionDialogEl.remove();
    }

    const dlg = document.createElement('dialog');
    dlg.id = 'study-companion-modal';
    dlg.className = 'study-companion-dialog';
    dlg.setAttribute('closedby', 'any');
    dlg.setAttribute('aria-labelledby', 'sc-modal-title');

    // Mandatory fallback for browsers without <dialog closedby="any"> (Safari)
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      dlg.addEventListener('click', (event) => {
        if (event.target !== dlg) return;
        const rect = dlg.getBoundingClientRect();
        const inside = (
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width
        );
        if (!inside) dlg.close();
      });
    }

    const body = document.createElement('div');
    body.className = 'sc-modal-body';

    const head = document.createElement('div');
    head.className = 'sc-modal-head';
    const titleWrap = document.createElement('div');
    const kicker = document.createElement('p');
    kicker.className = 'sc-modal-kicker';
    kicker.textContent = 'Phone AI Companion';
    const title = document.createElement('h2');
    title.id = 'sc-modal-title';
    title.className = 'sc-modal-title';
    title.textContent = 'Scan with your phone';
    const sub = document.createElement('p');
    sub.className = 'sc-modal-sub';
    sub.textContent = 'Mirror this question + live Pad ink on iPhone or Android for 1-tap ChatGPT, Claude, Gemini & Adamlite Vision.';
    titleWrap.append(kicker, title, sub);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sc-modal-close';
    closeBtn.setAttribute('aria-label', 'Close Phone AI Companion modal');
    closeBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';
    closeBtn.addEventListener('click', () => dlg.close());
    head.append(titleWrap, closeBtn);

    const qrWrap = document.createElement('div');
    qrWrap.className = 'sc-modal-qr-wrap';
    const qrBox = document.createElement('div');
    qrBox.className = 'sc-modal-qr-box';
    qrBox.textContent = 'Generating QR…';

    const codeRow = document.createElement('div');
    codeRow.className = 'sc-modal-code-row';
    const codeLbl = document.createElement('span');
    codeLbl.textContent = 'Room Code';
    const codeVal = document.createElement('span');
    codeVal.className = 'sc-modal-code';
    codeVal.textContent = '------';
    codeRow.append(codeLbl, codeVal);
    qrWrap.append(qrBox, codeRow);

    const actions = document.createElement('div');
    actions.className = 'sc-modal-actions';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'sc-modal-btn';
    copyBtn.textContent = 'Copy Companion Link';

    const openLink = document.createElement('a');
    openLink.className = 'sc-modal-btn is-primary';
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';
    openLink.textContent = 'Open Companion';
    openLink.href = getCompanionUrl(sessInput);

    actions.append(copyBtn, openLink);

    const statusLive = document.createElement('div');
    statusLive.className = 'sc-modal-status';
    statusLive.setAttribute('role', 'status');

    const note = document.createElement('p');
    note.className = 'sc-modal-note';
    note.textContent = 'Read-only companion link · contains your private room key · never interrupts Pad or laptop sync.';

    body.append(head, qrWrap, actions, statusLive, note);
    dlg.appendChild(body);
    document.body.appendChild(dlg);
    companionDialogEl = dlg;

    let currentUrl = '';

    const announce = (msg, isErr = false) => {
      if (companionCopyTimer) clearTimeout(companionCopyTimer);
      let nextMsg = msg;
      if (nextMsg === companionLastStatusMsg) nextMsg += '\u00A0';
      companionLastStatusMsg = nextMsg;
      statusLive.textContent = '';
      statusLive.classList.toggle('is-err', isErr);
      statusLive.classList.add('is-show');
      requestAnimationFrame(() => { statusLive.textContent = nextMsg; });
      companionCopyTimer = setTimeout(() => {
        statusLive.classList.remove('is-show');
        statusLive.textContent = '';
      }, 2400);
    };

    const hydrate = (targetSess) => {
      const code = String(targetSess?.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const key = String(targetSess?.pushKey || targetSess?.key || '').trim();
      currentUrl = getCompanionUrl({ code, pushKey: key });
      codeVal.textContent = code ? `${code.slice(0, 3)} ${code.slice(3)}` : '------';
      openLink.href = currentUrl;
      try {
        qrBox.innerHTML = renderQrSvg(currentUrl, 200);
      } catch {
        qrBox.textContent = code || 'Open link below';
      }
    };

    copyBtn.addEventListener('click', async () => {
      if (!currentUrl) return;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(currentUrl);
        } else if (!legacyCopyText(currentUrl)) {
          throw new Error('Copy failed');
        }
        announce('Copied companion link');
      } catch {
        if (legacyCopyText(currentUrl)) announce('Copied companion link');
        else announce('Could not copy link', true);
      }
    });

    const initialSess = (sessInput && typeof sessInput === 'object' && sessInput.code)
      ? sessInput
      : loadStoredSession();

    if (initialSess && initialSess.code && (initialSess.pushKey || initialSess.key)) {
      hydrate(initialSess);
    } else {
      ensureSession().then((ready) => {
        if (dlg.isConnected) hydrate(ready);
      }).catch((err) => {
        if (dlg.isConnected) {
          qrBox.textContent = 'Could not create room';
          announce(err?.message || 'Could not initialize pairing room', true);
        }
      });
    }

    if (typeof dlg.showModal === 'function') {
      dlg.showModal();
    } else {
      dlg.setAttribute('open', '');
    }
    return dlg;
  }

  async function maybeShowContinuityHandoff({ force = false } = {}) {
    if (typeof location !== 'undefined' && /\/(?:snap\.html|companion\.html|s\/?)$/i.test(String(location.pathname || ''))) return null;
    if (typeof document !== 'undefined') {
      const runnerEl = document.getElementById('view-runner');
      if (runnerEl && !runnerEl.hidden) {
        removeContinuityBanner();
        return null;
      }
      if (document.hidden) return null;
    }
    if (!getAuthToken()) return null;
    if (handoffInFlight) return null;
    if (!force && Date.now() - handoffLastCheckAt < 12_000) return null;
    handoffInFlight = true;
    handoffLastCheckAt = Date.now();
    try {
      const status = await checkAccountStatus();
      if (!status?.ok || !status.hasActivePc || !status.code) {
        removeContinuityBanner();
        return status;
      }
      // Never show the PC->Tablet handoff pill on the exact same PC browser that already hosts this room!
      const localHost = loadStoredSession();
      if (localHost && localHost.code === status.code) {
        removeContinuityBanner();
        return status;
      }
      const freshMs = Date.now() - Number(status.updatedAt || 0);
      if (status.hostOnline || (status.updatedAt > 0 && freshMs >= 0 && freshMs < 15 * 60_000)) {
        showContinuityBanner(status);
      } else {
        removeContinuityBanner();
      }
      return status;
    } finally {
      handoffInFlight = false;
    }
  }

  let handoffInitialized = false;
  function initContinuityHandoff() {
    if (handoffInitialized) return;
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    if (typeof location !== 'undefined' && /\/(?:snap\.html|companion\.html|s\/?)$/i.test(String(location.pathname || ''))) return;
    handoffInitialized = true;
    const run = () => { maybeShowContinuityHandoff(); };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => setTimeout(run, 900), { once: true });
    } else {
      setTimeout(run, 900);
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) maybeShowContinuityHandoff();
    });
  }

  // Automatically arm PC -> Tablet Continuity Handoff on the main web app
  initContinuityHandoff();

  return {
    PAIR_TTL_MS,
    INK_COORD_MAX,
    getApiBase,
    getAuthHeaders,
    hexToBase64Url,
    base64UrlToHex,
    renderQrSvg,
    buildQrMatrix,
    getCompanionUrl,
    openCompanionModal,
    getPadQuestionSnapshot: readLiveSnapshot,
    pushActiveContext: updateContext,
    processHandwritingImage,
    applyInkEvent,
    projectInkPoint,
    renderLiveInkCanvas,
    exportLiveInkPng,
    getLiveInkStrokes,
    getLiveCursor,
    isPadOnline,
    isRealtimeConnected,
    getPeerStatus,
    canUseLocalWired,
    getUsbStatus,
    connectUsbWired,
    ensureSession,
    autoEnsureAccountSession,
    checkAccountStatus,
    maybeShowContinuityHandoff,
    connectRealtime,
    updateContext,
    syncActiveQuestion,
    startPolling,
    stopPolling,
    disconnect,
    getActiveSession,
    canLivePeek,
    isLivePeekActive,
    getLivePeekLabel,
    startLivePeek,
    captureLivePeekFrame,
    stopLivePeek,
  };
})();
