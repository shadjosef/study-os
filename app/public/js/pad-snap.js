/* Study-OS Live Pad / Goodnotes Snap Relay, Client-Side Ink Auto-Crop & Pure-JS SVG QR Code
 * Zero external dependencies — works on both https://studyos.no/ and Desktop Edition (127.0.0.1:8765).
 */
'use strict';

window.StudyPadSnap = (() => {
  const DEFAULT_API = 'https://shadjosef-study-os.shadjosef-study-os.workers.dev';
  const SESSION_KEY = 'study-os-pad-relay-v1';
  const PAIR_TTL_MS = 30 * 24 * 3600_000;
  const MAX_RELAY_B64_LEN = 340_000;

  function getApiBase() {
    const raw = String(document.documentElement?.dataset?.communityApi || '').trim();
    return (raw || DEFAULT_API).replace(/\/+$/, '');
  }

  function getSnapPageOrigin() {
    const proto = location.protocol;
    const host = location.hostname;
    if (proto === 'https:') return location.origin;
    // Desktop loopback (http://127.0.0.1:8765) pairs via https://studyos.no/snap.html so any iPad on campus Wi-Fi can open it!
    if (host === '127.0.0.1' || host === 'localhost') return 'https://studyos.no';
    return location.origin;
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
  // 3. HOST PAIRING SESSION & AUTO-PULL RELAY (Used by Laptop Study-OS Runner)
  // ---------------------------------------------------------------------------
  let session = null;
  let pollTimer = null;
  let pollInFlight = false;
  let onSnapCallback = null;

  function loadStoredSession() {
    if (session && session.expiresAt > Date.now()) return session;
    try {
      let rawStr = localStorage.getItem(SESSION_KEY);
      if (!rawStr) {
        // Migrate any legacy sessionStorage pairing seamlessly
        rawStr = sessionStorage.getItem(SESSION_KEY);
        if (rawStr) {
          localStorage.setItem(SESSION_KEY, rawStr);
          sessionStorage.removeItem(SESSION_KEY);
        }
      }
      const raw = JSON.parse(rawStr || 'null');
      if (raw && raw.code && raw.hostToken && raw.pushKey && Number(raw.expiresAt) > Date.now() + 60_000) {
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
      if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next));
      else {
        localStorage.removeItem(SESSION_KEY);
        sessionStorage.removeItem(SESSION_KEY);
      }
    } catch {}
  }

  async function postRelay(endpoint, body) {
    const res = await fetch(`${getApiBase()}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || `Pad relay HTTP ${res.status}`);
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
    const compactKey = hexToBase64Url(sess.pushKey);
    // 50-byte URL fits QR Version 3 (29x29 fat modules — scans reliably even on older iPad cameras)
    return `${getSnapPageOrigin()}/s/#${sess.code}${compactKey}`;
  }

  function readLiveSnapshot() {
    try {
      const snap = window.StudyRunner?.getPadQuestionSnapshot?.();
      return snap && typeof snap === 'object' ? snap : null;
    } catch {
      return null;
    }
  }

  function buildContextPayload(opts = {}) {
    const snap = opts.activeState !== undefined ? opts.activeState : readLiveSnapshot();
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
    if (existing) {
      updateContext(payload, { force: true });
      return { ...existing, pairUrl: buildPairUrl(existing) };
    }
    const created = await postRelay('/pad/session', payload);
    const next = {
      code: created.code,
      hostToken: created.hostToken,
      pushKey: created.pushKey,
      expiresAt: Number(created.expiresAt) || (Date.now() + PAIR_TTL_MS),
      lastSeq: 0,
      lastActionSeq: 0,
    };
    saveStoredSession(next);
    return { ...next, pairUrl: buildPairUrl(next) };
  }

  let lastCtxSig = '';
  function updateContext(opts = {}, { force = false } = {}) {
    const sess = loadStoredSession();
    if (!sess) return;
    const payload = buildContextPayload(opts);
    let stateSig = '';
    if (payload.activeState !== undefined) {
      try { stateSig = JSON.stringify(payload.activeState); } catch {}
    }
    const sig = `${sess.code}|${payload.activeCourse}|${payload.activeTitle}|${stateSig}`;
    if (!force && sig === lastCtxSig) return;
    lastCtxSig = sig;
    postRelay('/pad/context', {
      code: sess.code,
      hostToken: sess.hostToken,
      ...payload,
    }).then((res) => {
      if (res?.expiresAt && Number(res.expiresAt) > Number(sess.expiresAt || 0)) {
        sess.expiresAt = Number(res.expiresAt);
        saveStoredSession(sess);
      }
    }).catch(() => {});
  }

  function syncActiveQuestion({ force = false } = {}) {
    const sess = loadStoredSession();
    if (!sess) return;
    const snap = readLiveSnapshot();
    if (!snap) return;
    updateContext({
      activeTitle: snap.title || '',
      activeCourse: snap.course || '',
      activeState: snap,
    }, { force });
  }

  async function pollOnce() {
    const sess = loadStoredSession();
    const runnerEl = document.getElementById('view-runner');
    if (!sess || pollInFlight || document.hidden || (runnerEl && runnerEl.hidden)) return;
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
        sess.lastSeq = Number(res.snapSeq);
        dirty = true;
        saveStoredSession(sess);
        dirty = false;
        if (typeof onSnapCallback === 'function') {
          onSnapCallback(res.snap);
        }
      }
      const incomingActionSeq = Number(res?.actionSeq || res?.action?.seq || 0);
      if (res?.action && incomingActionSeq > Number(sess.lastActionSeq || 0)) {
        sess.lastActionSeq = incomingActionSeq;
        saveStoredSession(sess);
        dirty = false;
        try {
          await window.StudyRunner?.applyPadAction?.(res.action);
        } catch {}
        syncActiveQuestion({ force: true });
        setTimeout(() => { syncActiveQuestion(); }, 180);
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
    onSnapCallback = cb;
    const sess = loadStoredSession();
    if (!sess) return;
    if (pollTimer && pollSessionCode === sess.code) return;
    if (pollTimer) clearInterval(pollTimer);
    pollSessionCode = sess.code;
    pollTimer = setInterval(pollOnce, 1800);
    pollOnce();
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    pollSessionCode = '';
  }

  function disconnect() {
    stopPolling();
    lastCtxSig = '';
    saveStoredSession(null);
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

  return {
    PAIR_TTL_MS,
    getApiBase,
    hexToBase64Url,
    base64UrlToHex,
    renderQrSvg,
    buildQrMatrix,
    processHandwritingImage,
    ensureSession,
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
