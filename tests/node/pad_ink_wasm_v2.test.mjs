import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const BRIDGE_PATH = path.join(REPO_ROOT, 'app', 'public', 'js', 'pad-ink-wasm.js');
const WASM_PATH = path.join(REPO_ROOT, 'app', 'public', 'wasm', 'pad_ink_engine.wasm');

function loadInkBridge() {
  const code = fs.readFileSync(BRIDGE_PATH, 'utf8');
  const ctx = {
    window: {},
    globalThis: {},
    WebAssembly,
    Float32Array,
    Uint32Array,
    Math,
    Number,
    Array,
    Object,
    Map,
    String,
    Boolean,
  };
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInNewContext(code, ctx, { filename: 'pad-ink-wasm.js' });
  return ctx.StudyPadInkEngine;
}

test('pad_ink_engine.wasm v2 stateful scene, 1000-stroke query, eraser, lasso & >128-pt RDP', async () => {
  const engine = loadInkBridge();
  const wasmBytes = fs.readFileSync(WASM_PATH);
  const res = await engine.initFromBytes(wasmBytes);
  assert.equal(res.backend, 'rust-wasm');
  assert.equal(engine.isWasmReady(), true);

  // 1. Insert 1,000 strokes across a 20x50 infinite canvas grid
  engine.sceneClear();
  for (let i = 0; i < 1000; i++) {
    const col = i % 20;
    const row = Math.floor(i / 20);
    const ox = col * 120;
    const oy = row * 120;
    const pts = [];
    for (let k = 0; k < 12; k++) {
      pts.push([ox + k * 7, oy + Math.sin(k * 0.5) * 8, 3.6]);
    }
    engine.sceneUpsert(i + 1, pts, 3.6);
  }

  // 2. Viewport culling query should return only the strokes inside [0..380, 0..380]
  const t0 = performance.now();
  const vis = engine.sceneQueryViewport(0, 0, 380, 380);
  const dtViewport = performance.now() - t0;
  assert.ok(vis.length > 0 && vis.length <= 24, `Expected small viewport subset, got ${vis.length}`);
  assert.ok(dtViewport < 5, `Viewport query too slow: ${dtViewport.toFixed(2)}ms`);

  // 3. Circle eraser hit test should hit stroke #1 at (20, 0) and miss far away
  const hits = engine.sceneHitCircle(21, 0, 14);
  assert.ok(hits.includes(1), `Expected stroke 1 to be hit, got ${JSON.stringify(hits)}`);
  const misses = engine.sceneHitCircle(99999, 99999, 14);
  assert.equal(misses.length, 0);

  // 4. Remove stroke #1 and confirm it is gone from eraser queries
  engine.sceneRemove(1);
  const afterRemove = engine.sceneHitCircle(21, 0, 14);
  assert.ok(!afterRemove.includes(1));

  // 5. Lasso query over stroke #2 region [100..220, -30..40]
  const lassoHits = engine.sceneQueryLasso([
    [100, -30],
    [220, -30],
    [220, 40],
    [100, 40],
  ]);
  assert.ok(lassoHits.includes(2), `Expected stroke 2 inside lasso, got ${JSON.stringify(lassoHits)}`);

  // 6. RDP simplification preserves > 128 vertices on a complex high-frequency zigzag
  const zigzag = [];
  for (let i = 0; i < 320; i++) {
    zigzag.push([i * 12, (i % 2 === 0 ? 0 : 40), 3.6]);
  }
  const simplified = engine.simplifyStroke(zigzag, 0.5);
  assert.ok(simplified.length > 150, `Expected >150 kept vertices, got ${simplified.length}`);

  // 7. Zero-alloc ribbon tessellation produces closed outline polygon
  const poly = engine.tessellateRibbon(
    [[0, 0, 3], [20, 10, 4], [45, 5, 3.5], [70, 20, 2.8]],
    3.6,
    'fountain',
    0.22
  );
  assert.ok(poly && poly.length >= 16, 'Expected closed ribbon polygon');
});
