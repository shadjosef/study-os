//! Study-OS Live Pad Studio v3 — Rust/WASM Vector Ink & Infinite-Canvas Geometry Engine.
//!
//! Zero external crate dependencies: compiles cleanly to a tiny (~20 KB) standalone
//! `wasm32-unknown-unknown` binary with flat f32 shared-memory buffers for zero-GC 120Hz drawing.
//!
//! Algorithms:
//! 1. Adaptive One-Euro Filter (Casiez et al., CHI 2012) for jitter-free slow math writing + <1ms fast strokes
//! 2. Variable-width ribbon polygon tessellation with Catmull-Rom smoothing, miter clamping & tapered nib caps
//! 3. Hold-to-snap geometric shape recognizer (Line, Arrow, Economics X-Y Axes, Circle, Ellipse, Rectangle, Triangle)
//! 4. Fast AABB + segment distance hit-testing for stroke eraser & ray-cast point-in-polygon lasso selection
//! 5. Ramer-Douglas-Peucker polyline decimation for compact storage & <20ms WebSocket ink sync

use core::cell::UnsafeCell;
use core::f32::consts::{PI, TAU};

struct WasmCell<T>(UnsafeCell<T>);
unsafe impl<T> Sync for WasmCell<T> {}

impl<T> WasmCell<T> {
    const fn new(v: T) -> Self {
        Self(UnsafeCell::new(v))
    }
    #[inline]
    fn get(&self) -> *mut T {
        self.0.get()
    }
}

pub const MAX_INPUT_PTS: usize = 4096;
pub const MAX_OUT_VERTS: usize = 24576;
pub const MAX_SHAPE_PTS: usize = 128;
pub const MAX_LASSO_PTS: usize = 1024;
pub const MAX_QUERY_OUT: usize = 4096;

// Shape recognition result codes
pub const SHAPE_NONE: i32 = 0;
pub const SHAPE_LINE: i32 = 1;
pub const SHAPE_ARROW: i32 = 2;
pub const SHAPE_AXES: i32 = 3;
pub const SHAPE_CIRCLE: i32 = 4;
pub const SHAPE_ELLIPSE: i32 = 5;
pub const SHAPE_RECT: i32 = 6;
pub const SHAPE_TRIANGLE: i32 = 7;

// Pen profile codes
pub const PEN_FOUNTAIN: u32 = 0;
pub const PEN_BALLPOINT: u32 = 1;
pub const PEN_PENCIL: u32 = 2;
pub const PEN_HIGHLIGHTER: u32 = 3;

// Flat zero-copy WASM scratch buffers (single-threaded WebAssembly execution)
static INPUT_BUF: WasmCell<[f32; MAX_INPUT_PTS * 3]> = WasmCell::new([0.0; MAX_INPUT_PTS * 3]);
static OUTPUT_BUF: WasmCell<[f32; MAX_OUT_VERTS * 2]> = WasmCell::new([0.0; MAX_OUT_VERTS * 2]);
static SHAPE_BUF: WasmCell<[f32; MAX_SHAPE_PTS * 3]> = WasmCell::new([0.0; MAX_SHAPE_PTS * 3]);
static RDP_BUF: WasmCell<[f32; MAX_INPUT_PTS * 3]> = WasmCell::new([0.0; MAX_INPUT_PTS * 3]);
static SHAPE_LEN: WasmCell<usize> = WasmCell::new(0);
static LASSO_BUF: WasmCell<[f32; MAX_LASSO_PTS * 2]> = WasmCell::new([0.0; MAX_LASSO_PTS * 2]);
static FILTERED_OUT: WasmCell<[f32; 4]> = WasmCell::new([0.0; 4]);
static QUERY_OUT_BUF: WasmCell<[u32; MAX_QUERY_OUT]> = WasmCell::new([0; MAX_QUERY_OUT]);

#[derive(Clone, Copy, Debug)]
struct LowPass {
    initialized: bool,
    y: f32,
}

impl LowPass {
    const fn new() -> Self {
        Self { initialized: false, y: 0.0 }
    }

    fn filter(&mut self, value: f32, alpha: f32) -> f32 {
        if !self.initialized {
            self.initialized = true;
            self.y = value;
            return value;
        }
        let a = alpha.clamp(0.01, 1.0);
        self.y = a * value + (1.0 - a) * self.y;
        self.y
    }
}

#[derive(Clone, Copy, Debug)]
struct OneEuro1D {
    min_cutoff: f32,
    beta: f32,
    d_cutoff: f32,
    x_filt: LowPass,
    dx_filt: LowPass,
}

impl OneEuro1D {
    const fn new(min_cutoff: f32, beta: f32, d_cutoff: f32) -> Self {
        Self {
            min_cutoff,
            beta,
            d_cutoff,
            x_filt: LowPass::new(),
            dx_filt: LowPass::new(),
        }
    }

    #[inline]
    fn alpha(dt: f32, cutoff: f32) -> f32 {
        let tau = 1.0 / (TAU * cutoff.max(0.001));
        1.0 / (1.0 + tau / dt.max(0.0005))
    }

    fn filter(&mut self, value: f32, dt: f32) -> f32 {
        let prev = if self.x_filt.initialized { self.x_filt.y } else { value };
        let dx = if self.x_filt.initialized { (value - prev) / dt.max(0.0005) } else { 0.0 };
        let edx = self.dx_filt.filter(dx, Self::alpha(dt, self.d_cutoff));
        let cutoff = self.min_cutoff + self.beta * edx.abs();
        self.x_filt.filter(value, Self::alpha(dt, cutoff))
    }
}

struct StylusFilterState {
    x: OneEuro1D,
    y: OneEuro1D,
    p: OneEuro1D,
    last_t_ms: f32,
    last_x: f32,
    last_y: f32,
    has_prev: bool,
    smooth_width: f32,
}

impl StylusFilterState {
    const fn new() -> Self {
        Self {
            x: OneEuro1D::new(2.2, 0.036, 2.2),
            y: OneEuro1D::new(2.2, 0.036, 2.2),
            p: OneEuro1D::new(2.5, 0.015, 1.5),
            last_t_ms: 0.0,
            last_x: 0.0,
            last_y: 0.0,
            has_prev: false,
            smooth_width: 3.6,
        }
    }

    fn reset(&mut self, min_cutoff: f32, beta: f32) {
        let mc = if min_cutoff > 0.1 { min_cutoff } else { 2.2 };
        let b = if beta >= 0.0 { beta } else { 0.036 };
        self.x = OneEuro1D::new(mc, b, 2.2);
        self.y = OneEuro1D::new(mc, b, 2.2);
        self.p = OneEuro1D::new(2.5, 0.015, 1.5);
        self.last_t_ms = 0.0;
        self.last_x = 0.0;
        self.last_y = 0.0;
        self.has_prev = false;
        self.smooth_width = 3.6;
    }

    fn step(&mut self, raw_x: f32, raw_y: f32, raw_p: f32, t_ms: f32, base_size: f32, profile: u32) -> [f32; 4] {
        let dt = if self.has_prev {
            ((t_ms - self.last_t_ms) * 0.001).clamp(0.002, 0.12)
        } else {
            1.0 / 120.0
        };
        let fx = self.x.filter(raw_x, dt);
        let fy = self.y.filter(raw_y, dt);
        let clamped_p = if raw_p.is_finite() && raw_p > 0.001 { raw_p.clamp(0.04, 1.0) } else { 0.5 };
        let fp = self.p.filter(clamped_p, dt);

        let speed_px_ms = if self.has_prev {
            let dx = fx - self.last_x;
            let dy = fy - self.last_y;
            let dt_ms = (t_ms - self.last_t_ms).max(1.0);
            (dx * dx + dy * dy).sqrt() / dt_ms
        } else {
            0.0
        };

        let sz = base_size.clamp(0.6, 80.0);
        let target_w = match profile {
            PEN_HIGHLIGHTER => sz,
            PEN_BALLPOINT => {
                // Crisp steady width with gentle pressure nuance (ideal for dense math & T-accounts)
                let p_factor = 0.86 + fp * 0.28;
                sz * p_factor
            }
            PEN_PENCIL => {
                // Expressive graphite response
                let p_factor = 0.55 + fp.powf(0.85) * 0.85;
                let v_factor = (1.0 - (speed_px_ms * 0.06).min(0.18)).max(0.80);
                sz * p_factor * v_factor
            }
            _ => {
                // PEN_FOUNTAIN: lush Goodnotes/Rnote fountain nib physics (pressure + velocity thinning)
                let p_factor = 0.42 + fp.powf(0.78) * 1.18;
                let v_factor = (1.08 - (speed_px_ms * 0.16).min(0.36)).max(0.68);
                sz * p_factor * v_factor
            }
        };

        if !self.has_prev {
            self.smooth_width = target_w;
            self.has_prev = true;
        } else {
            self.smooth_width = self.smooth_width * 0.55 + target_w * 0.45;
        }
        self.last_t_ms = t_ms;
        self.last_x = fx;
        self.last_y = fy;

        [fx, fy, fp, self.smooth_width.max(0.5)]
    }
}

static STYLUS_FILTER: WasmCell<StylusFilterState> = WasmCell::new(StylusFilterState::new());

// ---------------------------------------------------------------------------
// Exported Zero-Copy Buffer Accessors
// ---------------------------------------------------------------------------

#[no_mangle]
pub extern "C" fn ink_input_ptr() -> *mut f32 {
    INPUT_BUF.get() as *mut f32
}

#[no_mangle]
pub extern "C" fn ink_output_ptr() -> *const f32 {
    OUTPUT_BUF.get() as *const f32
}

#[no_mangle]
pub extern "C" fn ink_shape_out_ptr() -> *const f32 {
    SHAPE_BUF.get() as *const f32
}

#[no_mangle]
pub extern "C" fn ink_rdp_out_ptr() -> *const f32 {
    RDP_BUF.get() as *const f32
}

#[no_mangle]
pub extern "C" fn ink_query_out_ptr() -> *const u32 {
    QUERY_OUT_BUF.get() as *const u32
}

#[no_mangle]
pub extern "C" fn ink_max_query_out() -> usize {
    MAX_QUERY_OUT
}

#[no_mangle]
pub extern "C" fn ink_shape_out_count() -> usize {
    unsafe { *SHAPE_LEN.get() }
}

#[no_mangle]
pub extern "C" fn ink_lasso_ptr() -> *mut f32 {
    LASSO_BUF.get() as *mut f32
}

#[no_mangle]
pub extern "C" fn ink_filtered_ptr() -> *const f32 {
    FILTERED_OUT.get() as *const f32
}

#[no_mangle]
pub extern "C" fn ink_max_input_pts() -> usize {
    MAX_INPUT_PTS
}

// ---------------------------------------------------------------------------
// 1. Adaptive One-Euro Filter API
// ---------------------------------------------------------------------------

#[no_mangle]
pub extern "C" fn ink_filter_reset(min_cutoff: f32, beta: f32) {
    unsafe {
        (*STYLUS_FILTER.get()).reset(min_cutoff, beta);
    }
}

#[no_mangle]
pub extern "C" fn ink_filter_step(
    raw_x: f32,
    raw_y: f32,
    raw_p: f32,
    t_ms: f32,
    base_size: f32,
    profile: u32,
) -> f32 {
    unsafe {
        let out = (*STYLUS_FILTER.get()).step(raw_x, raw_y, raw_p, t_ms, base_size, profile);
        *FILTERED_OUT.get() = out;
        out[3]
    }
}

// ---------------------------------------------------------------------------
// 2. Variable-Width Ribbon Polygon Tessellation (Rnote / perfect-freehand style)
// ---------------------------------------------------------------------------

#[derive(Clone, Copy)]
struct Pt3 {
    x: f32,
    y: f32,
    w: f32,
}

struct TessScratch {
    pts: Vec<Pt3>,
    dense: Vec<Pt3>,
    cum_len: Vec<f32>,
    left: Vec<(f32, f32)>,
    right: Vec<(f32, f32)>,
    radii: Vec<f32>,
}

impl TessScratch {
    const fn new() -> Self {
        Self {
            pts: Vec::new(),
            dense: Vec::new(),
            cum_len: Vec::new(),
            left: Vec::new(),
            right: Vec::new(),
            radii: Vec::new(),
        }
    }
}

static TESS_SCRATCH: WasmCell<TessScratch> = WasmCell::new(TessScratch::new());

#[inline]
fn hypot2(dx: f32, dy: f32) -> f32 {
    (dx * dx + dy * dy).sqrt()
}

/// Core pure-Rust ribbon tessellation reusing caller-owned `TessScratch` buffers (zero per-call allocs!).
fn tessellate_ribbon_with_scratch(
    input: &[f32],
    point_count: usize,
    base_size: f32,
    profile: u32,
    streamline: f32,
    out: &mut [f32],
    sc: &mut TessScratch,
) -> usize {
    let n = point_count.min(input.len() / 3);
    let max_verts = out.len() / 2;
    if n == 0 || max_verts < 16 {
        return 0;
    }

    // Collect & streamline input samples while dropping micro-duplicates
    let sl = streamline.clamp(0.0, 0.85);
    sc.pts.clear();
    for i in 0..n {
        let x = input[i * 3];
        let y = input[i * 3 + 1];
        let w = input[i * 3 + 2];
        if !x.is_finite() || !y.is_finite() {
            continue;
        }
        let clean_w = if w.is_finite() && w > 0.2 { w } else { base_size.max(0.8) };
        if let Some(prev) = sc.pts.last().copied() {
            let d = hypot2(x - prev.x, y - prev.y);
            if d < 0.35 && i + 1 < n {
                continue;
            }
            if sl > 0.01 && i + 1 < n {
                let keep = 1.0 - sl;
                sc.pts.push(Pt3 {
                    x: prev.x + (x - prev.x) * keep,
                    y: prev.y + (y - prev.y) * keep,
                    w: prev.w * 0.35 + clean_w * 0.65,
                });
            } else {
                sc.pts.push(Pt3 { x, y, w: clean_w });
            }
        } else {
            sc.pts.push(Pt3 { x, y, w: clean_w });
        }
    }

    if sc.pts.is_empty() {
        return 0;
    }

    // Single dot / tap -> crisp 14-vertex circle
    if sc.pts.len() == 1 || (sc.pts.len() == 2 && hypot2(sc.pts[1].x - sc.pts[0].x, sc.pts[1].y - sc.pts[0].y) < 0.4) {
        let c = sc.pts[0];
        let r = (c.w * 0.5).max(0.5);
        let segs = 14usize.min(max_verts);
        for i in 0..segs {
            let ang = (i as f32) * TAU / (segs as f32);
            out[i * 2] = c.x + ang.cos() * r;
            out[i * 2 + 1] = c.y + ang.sin() * r;
        }
        return segs;
    }

    // Midpoint quadratic subdivision for razor-sharp curves at 500% zoom
    sc.dense.clear();
    sc.dense.push(sc.pts[0]);
    for i in 1..sc.pts.len().saturating_sub(1) {
        let p0 = sc.pts[i - 1];
        let p1 = sc.pts[i];
        let p2 = sc.pts[i + 1];
        let m1x = (p0.x + p1.x) * 0.5;
        let m1y = (p0.y + p1.y) * 0.5;
        let m2x = (p1.x + p2.x) * 0.5;
        let m2y = (p1.y + p2.y) * 0.5;
        let seg_len = hypot2(p1.x - p0.x, p1.y - p0.y) + hypot2(p2.x - p1.x, p2.y - p1.y);
        if seg_len > 3.5 && sc.dense.len() + 3 < 3600 {
            let qx = 0.25 * m1x + 0.5 * p1.x + 0.25 * m2x;
            let qy = 0.25 * m1y + 0.5 * p1.y + 0.25 * m2y;
            sc.dense.push(Pt3 { x: m1x, y: m1y, w: (p0.w + p1.w) * 0.5 });
            sc.dense.push(Pt3 { x: qx, y: qy, w: p1.w });
        } else {
            sc.dense.push(p1);
        }
    }
    sc.dense.push(*sc.pts.last().unwrap());

    // Cumulative arc length for natural fountain/pencil end tapering
    let m = sc.dense.len();
    sc.cum_len.clear();
    sc.cum_len.push(0.0);
    for i in 1..m {
        let prev = sc.cum_len[i - 1];
        sc.cum_len.push(prev + hypot2(sc.dense[i].x - sc.dense[i - 1].x, sc.dense[i].y - sc.dense[i - 1].y));
    }
    let total_len = sc.cum_len[m - 1].max(0.001);

    let (taper_start, taper_end) = match profile {
        PEN_FOUNTAIN => ((base_size * 2.4).min(total_len * 0.22), (base_size * 3.0).min(total_len * 0.26)),
        PEN_PENCIL => ((base_size * 1.4).min(total_len * 0.16), (base_size * 2.0).min(total_len * 0.20)),
        PEN_BALLPOINT => ((base_size * 0.7).min(total_len * 0.08), (base_size * 0.9).min(total_len * 0.10)),
        _ => (0.0, 0.0),
    };

    sc.left.clear();
    sc.right.clear();
    sc.radii.clear();
    let mut prev_tx = 1.0f32;
    let mut prev_ty = 0.0f32;

    for i in 0..m {
        let (dx, dy) = if i == 0 {
            (sc.dense[1].x - sc.dense[0].x, sc.dense[1].y - sc.dense[0].y)
        } else if i + 1 == m {
            (sc.dense[m - 1].x - sc.dense[m - 2].x, sc.dense[m - 1].y - sc.dense[m - 2].y)
        } else {
            (sc.dense[i + 1].x - sc.dense[i - 1].x, sc.dense[i + 1].y - sc.dense[i - 1].y)
        };
        let len = hypot2(dx, dy);
        let (tx, ty) = if len > 1e-4 {
            let t = (dx / len, dy / len);
            prev_tx = t.0;
            prev_ty = t.1;
            t
        } else {
            (prev_tx, prev_ty)
        };

        let nx = -ty;
        let ny = tx;

        let mut r = (sc.dense[i].w * 0.5).max(0.35);
        if taper_start > 0.01 && sc.cum_len[i] < taper_start {
            let t = (sc.cum_len[i] / taper_start).clamp(0.0, 1.0);
            let ease = 0.42 + 0.58 * (t * (2.0 - t));
            r *= ease;
        }
        let dist_end = total_len - sc.cum_len[i];
        if taper_end > 0.01 && dist_end < taper_end {
            let t = (dist_end / taper_end).clamp(0.0, 1.0);
            let ease = 0.32 + 0.68 * (t * (2.0 - t));
            r *= ease;
        }
        sc.radii.push(r);
        sc.left.push((sc.dense[i].x + nx * r, sc.dense[i].y + ny * r));
        sc.right.push((sc.dense[i].x - nx * r, sc.dense[i].y - ny * r));
    }

    // Assemble closed outline: start cap -> left edge -> end cap -> reversed right edge
    let mut v = 0usize;
    let mut push_vert = |x: f32, y: f32| {
        if v < max_verts {
            out[v * 2] = x;
            out[v * 2 + 1] = y;
            v += 1;
        }
    };

    let p0 = sc.dense[0];
    let r0 = sc.radii[0];
    let start_ang = (sc.dense[1].y - sc.dense[0].y).atan2(sc.dense[1].x - sc.dense[0].x);
    let cap_steps = 6usize;
    for s in 1..cap_steps {
        let frac = (s as f32) / (cap_steps as f32);
        let ang = start_ang - PI * 0.5 - frac * PI;
        push_vert(p0.x + ang.cos() * r0, p0.y + ang.sin() * r0);
    }

    for &(lx, ly) in &sc.left {
        push_vert(lx, ly);
    }

    let plast = sc.dense[m - 1];
    let rlast = sc.radii[m - 1];
    let end_ang = (sc.dense[m - 1].y - sc.dense[m - 2].y).atan2(sc.dense[m - 1].x - sc.dense[m - 2].x);
    for s in 1..cap_steps {
        let frac = (s as f32) / (cap_steps as f32);
        let ang = end_ang + PI * 0.5 - frac * PI;
        push_vert(plast.x + ang.cos() * rlast, plast.y + ang.sin() * rlast);
    }

    for &(rx, ry) in sc.right.iter().rev() {
        push_vert(rx, ry);
    }

    v
}

/// Core pure-Rust ribbon tessellation (public helper for unit tests).
pub fn tessellate_ribbon_slice(
    input: &[f32],
    point_count: usize,
    base_size: f32,
    profile: u32,
    streamline: f32,
    out: &mut [f32],
) -> usize {
    let mut sc = TessScratch::new();
    tessellate_ribbon_with_scratch(input, point_count, base_size, profile, streamline, out, &mut sc)
}

#[no_mangle]
pub extern "C" fn ink_tessellate_ribbon(
    point_count: usize,
    base_size: f32,
    profile: u32,
    streamline: f32,
) -> usize {
    unsafe {
        let input = &*INPUT_BUF.get();
        let output = &mut *OUTPUT_BUF.get();
        let sc = &mut *TESS_SCRATCH.get();
        tessellate_ribbon_with_scratch(input, point_count, base_size, profile, streamline, output, sc)
    }
}

// ---------------------------------------------------------------------------
// 3. Ramer-Douglas-Peucker Polyline Simplification
// ---------------------------------------------------------------------------

fn dist_sq_point_to_seg(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    let vx = bx - ax;
    let vy = by - ay;
    let l2 = vx * vx + vy * vy;
    if l2 <= 1e-6 {
        let dx = px - ax;
        let dy = py - ay;
        return dx * dx + dy * dy;
    }
    let t = (((px - ax) * vx + (py - ay) * vy) / l2).clamp(0.0, 1.0);
    let proj_x = ax + t * vx;
    let proj_y = ay + t * vy;
    let dx = px - proj_x;
    let dy = py - proj_y;
    dx * dx + dy * dy
}

fn rdp_indices(pts: &[(f32, f32)], eps: f32) -> Vec<usize> {
    let n = pts.len();
    if n <= 2 {
        return (0..n).collect();
    }
    let eps_sq = eps * eps;
    let mut keep = vec![false; n];
    keep[0] = true;
    keep[n - 1] = true;
    let mut stack: Vec<(usize, usize)> = vec![(0, n - 1)];

    while let Some((start, end)) = stack.pop() {
        if end <= start + 1 {
            continue;
        }
        let (ax, ay) = pts[start];
        let (bx, by) = pts[end];
        let mut max_d2 = -1.0f32;
        let mut max_idx = start;
        for i in (start + 1)..end {
            let d2 = dist_sq_point_to_seg(pts[i].0, pts[i].1, ax, ay, bx, by);
            if d2 > max_d2 {
                max_d2 = d2;
                max_idx = i;
            }
        }
        if max_d2 > eps_sq {
            keep[max_idx] = true;
            stack.push((start, max_idx));
            stack.push((max_idx, end));
        }
    }

    let mut out = Vec::new();
    for (i, &k) in keep.iter().enumerate() {
        if k {
            out.push(i);
        }
    }
    out
}

/// Simplifies `[x, y, w]` in `INPUT_BUF` into dedicated `RDP_BUF` (up to `MAX_INPUT_PTS = 4096` — zero 128-pt truncation!).
/// Returns simplified point count written to `ink_rdp_out_ptr()`.
#[no_mangle]
pub extern "C" fn ink_simplify_rdp(point_count: usize, epsilon: f32) -> usize {
    unsafe {
        let input = &*INPUT_BUF.get();
        let rdp = &mut *RDP_BUF.get();
        let shape = &mut *SHAPE_BUF.get();
        let n = point_count.min(MAX_INPUT_PTS);
        if n <= 2 {
            for i in 0..n {
                rdp[i * 3] = input[i * 3];
                rdp[i * 3 + 1] = input[i * 3 + 1];
                rdp[i * 3 + 2] = input[i * 3 + 2];
                if i < MAX_SHAPE_PTS {
                    shape[i * 3] = input[i * 3];
                    shape[i * 3 + 1] = input[i * 3 + 1];
                    shape[i * 3 + 2] = input[i * 3 + 2];
                }
            }
            *SHAPE_LEN.get() = n;
            return n;
        }
        let mut xy = Vec::with_capacity(n);
        for i in 0..n {
            xy.push((input[i * 3], input[i * 3 + 1]));
        }
        let idxs = rdp_indices(&xy, epsilon.max(0.15));
        let c = idxs.len().min(MAX_INPUT_PTS);
        for (out_i, &src_i) in idxs.iter().take(c).enumerate() {
            let x = input[src_i * 3];
            let y = input[src_i * 3 + 1];
            let w = input[src_i * 3 + 2];
            rdp[out_i * 3] = x;
            rdp[out_i * 3 + 1] = y;
            rdp[out_i * 3 + 2] = w;
            if out_i < MAX_SHAPE_PTS {
                shape[out_i * 3] = x;
                shape[out_i * 3 + 1] = y;
                shape[out_i * 3 + 2] = w;
            }
        }
        *SHAPE_LEN.get() = c;
        c
    }
}

// ---------------------------------------------------------------------------
// 4. Hold-to-Snap Geometric Shape Recognizer (Goodnotes + Rnote + Econ Axes)
// ---------------------------------------------------------------------------

fn snap_angle_cardinal(x0: f32, y0: f32, x1: f32, y1: f32) -> (f32, f32) {
    let dx = x1 - x0;
    let dy = y1 - y0;
    let len = hypot2(dx, dy);
    if len < 1.0 {
        return (x1, y1);
    }
    let ang = dy.atan2(dx);
    let snap_step = PI / 4.0; // 45 deg increments (0, 45, 90, 135, 180)
    let nearest = (ang / snap_step).round() * snap_step;
    if (ang - nearest).abs() <= 7.5 * PI / 180.0 {
        (x0 + nearest.cos() * len, y0 + nearest.sin() * len)
    } else {
        (x1, y1)
    }
}

fn push_interpolated_line(out: &mut Vec<(f32, f32)>, a: (f32, f32), b: (f32, f32), steps: usize) {
    let s = steps.max(1);
    for i in 1..=s {
        let t = (i as f32) / (s as f32);
        out.push((a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t));
    }
}

pub fn recognize_shape_points(raw: &[(f32, f32)]) -> (i32, Vec<(f32, f32)>) {
    let n = raw.len();
    if n < 5 {
        return (SHAPE_NONE, Vec::new());
    }

    let mut min_x = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut min_y = f32::INFINITY;
    let mut max_y = f32::NEG_INFINITY;
    let mut path_len = 0.0f32;
    for i in 0..n {
        let (x, y) = raw[i];
        if x < min_x { min_x = x; }
        if x > max_x { max_x = x; }
        if y < min_y { min_y = y; }
        if y > max_y { max_y = y; }
        if i > 0 {
            path_len += hypot2(x - raw[i - 1].0, y - raw[i - 1].1);
        }
    }

    let bw = (max_x - min_x).max(1.0);
    let bh = (max_y - min_y).max(1.0);
    let diag = hypot2(bw, bh);
    if diag < 26.0 || path_len < 30.0 {
        return (SHAPE_NONE, Vec::new());
    }

    let p_start = raw[0];
    let p_end = raw[n - 1];
    let chord = hypot2(p_end.0 - p_start.0, p_end.1 - p_start.1);
    let is_closed = chord <= (diag * 0.30).max(24.0) && path_len >= diag * 1.9;

    // A. Open shapes: Straight Line or Economics/Math X-Y Axes
    if !is_closed {
        // 1. Straight line check
        let mut max_dev = 0.0f32;
        for &(x, y) in raw {
            let d = dist_sq_point_to_seg(x, y, p_start.0, p_start.1, p_end.0, p_end.1).sqrt();
            if d > max_dev {
                max_dev = d;
            }
        }
        if chord / path_len >= 0.90 && max_dev <= (chord * 0.08).max(8.0) {
            let snapped_end = snap_angle_cardinal(p_start.0, p_start.1, p_end.0, p_end.1);
            let mut pts = vec![p_start];
            push_interpolated_line(&mut pts, p_start, snapped_end, 10);
            return (SHAPE_LINE, pts);
        }

        // 2. Economics / Math L-shaped X-Y Axes check (1 crisp ~90 deg corner)
        let rdp = rdp_indices(raw, diag * 0.075);
        if rdp.len() == 3 {
            let a = raw[rdp[0]];
            let b = raw[rdp[1]];
            let c = raw[rdp[2]];
            let v1 = (a.0 - b.0, a.1 - b.1);
            let v2 = (c.0 - b.0, c.1 - b.1);
            let l1 = hypot2(v1.0, v1.1);
            let l2 = hypot2(v2.0, v2.1);
            if l1 >= diag * 0.25 && l2 >= diag * 0.25 {
                let cos_ang = ((v1.0 * v2.0 + v1.1 * v2.1) / (l1 * l2)).clamp(-1.0, 1.0);
                let ang_deg = cos_ang.acos() * 180.0 / PI;
                if (68.0..=112.0).contains(&ang_deg) {
                    // Check if legs are nearly vertical + horizontal -> crisp 90 deg coordinate axes!
                    let v1_vert = v1.1.abs() > v1.0.abs() * 2.0;
                    let v2_horiz = v2.0.abs() > v2.1.abs() * 2.0;
                    let v1_horiz = v1.0.abs() > v1.1.abs() * 2.0;
                    let v2_vert = v2.1.abs() > v2.0.abs() * 2.0;
                    if (v1_vert && v2_horiz) || (v1_horiz && v2_vert) {
                        let corner = b;
                        let sa = if v1_vert { (corner.0, a.1) } else { (a.0, corner.1) };
                        let sc = if v2_horiz { (c.0, corner.1) } else { (corner.0, c.1) };
                        let mut pts = vec![sa];
                        push_interpolated_line(&mut pts, sa, corner, 8);
                        push_interpolated_line(&mut pts, corner, sc, 8);
                        return (SHAPE_AXES, pts);
                    }
                }
            }
        }

        // 3. Arrow check (straight shaft + small sharp head hook at the end)
        if rdp.len() == 3 || rdp.len() == 4 {
            let shaft_start = raw[rdp[0]];
            let tip = raw[rdp[1]];
            let shaft_len = hypot2(tip.0 - shaft_start.0, tip.1 - shaft_start.1);
            let tail_len = hypot2(p_end.0 - tip.0, p_end.1 - tip.1);
            if shaft_len >= diag * 0.62 && tail_len >= 8.0 && tail_len <= shaft_len * 0.42 {
                let s_end = snap_angle_cardinal(shaft_start.0, shaft_start.1, tip.0, tip.1);
                let ang = (s_end.1 - shaft_start.1).atan2(s_end.0 - shaft_start.0);
                let head_len = (shaft_len * 0.14).clamp(11.0, 26.0);
                let spread = 28.0 * PI / 180.0;
                let w1 = (s_end.0 - (ang - spread).cos() * head_len, s_end.1 - (ang - spread).sin() * head_len);
                let w2 = (s_end.0 - (ang + spread).cos() * head_len, s_end.1 - (ang + spread).sin() * head_len);
                let mut pts = vec![shaft_start];
                push_interpolated_line(&mut pts, shaft_start, s_end, 8);
                push_interpolated_line(&mut pts, s_end, w1, 3);
                push_interpolated_line(&mut pts, w1, s_end, 2);
                push_interpolated_line(&mut pts, s_end, w2, 3);
                return (SHAPE_ARROW, pts);
            }
        }

        return (SHAPE_NONE, Vec::new());
    }

    // B. Closed shapes: Circle / Ellipse vs Triangle vs Rectangle
    let cx = (min_x + max_x) * 0.5;
    let cy = (min_y + max_y) * 0.5;
    let rx = (bw * 0.5).max(1.0);
    let ry = (bh * 0.5).max(1.0);

    // Ellipse radial fit error
    let mut sum_err_sq = 0.0f32;
    for &(x, y) in raw {
        let nx = (x - cx) / rx;
        let ny = (y - cy) / ry;
        let r = hypot2(nx, ny);
        let err = r - 1.0;
        sum_err_sq += err * err;
    }
    let ellipse_rms = (sum_err_sq / (n as f32)).sqrt();

    // Polygon simplification (RDP)
    let rdp = rdp_indices(raw, diag * 0.068);
    // Drop closing vertex if very close to start vertex
    let mut corners: Vec<(f32, f32)> = rdp.iter().map(|&i| raw[i]).collect();
    if corners.len() >= 3 {
        let first = corners[0];
        let last = *corners.last().unwrap();
        if hypot2(first.0 - last.0, first.1 - last.1) < diag * 0.24 {
            corners.pop();
        }
    }

    // Check Rectangle/Square (4 corners, high fit to bbox edges, worse fit to ellipse)
    let mut rect_err_sq = 0.0f32;
    for &(x, y) in raw {
        let d_edge = (x - min_x).abs()
            .min((x - max_x).abs())
            .min((y - min_y).abs())
            .min((y - max_y).abs());
        let norm_d = d_edge / (rx.min(ry));
        rect_err_sq += norm_d * norm_d;
    }
    let rect_rms = (rect_err_sq / (n as f32)).sqrt();

    if corners.len() == 3 && ellipse_rms > 0.14 {
        let a = corners[0];
        let b = corners[1];
        let c = corners[2];
        // Verify non-degenerate triangle
        let area2 = ((b.0 - a.0) * (c.1 - a.1) - (b.1 - a.1) * (c.0 - a.0)).abs();
        if area2 > bw * bh * 0.18 {
            let mut pts = vec![a];
            push_interpolated_line(&mut pts, a, b, 6);
            push_interpolated_line(&mut pts, b, c, 6);
            push_interpolated_line(&mut pts, c, a, 6);
            return (SHAPE_TRIANGLE, pts);
        }
    }

    if rect_rms <= 0.17 && (rect_rms < ellipse_rms * 0.92 || corners.len() == 4) && corners.len() >= 4 && corners.len() <= 5 {
        let aspect = bw / bh;
        let (x0, y0, x1, y1) = if (0.85..=1.18).contains(&aspect) {
            let side = (bw + bh) * 0.5;
            (cx - side * 0.5, cy - side * 0.5, cx + side * 0.5, cy + side * 0.5)
        } else {
            (min_x, min_y, max_x, max_y)
        };
        let tl = (x0, y0);
        let tr = (x1, y0);
        let br = (x1, y1);
        let bl = (x0, y1);
        let mut pts = vec![tl];
        push_interpolated_line(&mut pts, tl, tr, 6);
        push_interpolated_line(&mut pts, tr, br, 6);
        push_interpolated_line(&mut pts, br, bl, 6);
        push_interpolated_line(&mut pts, bl, tl, 6);
        return (SHAPE_RECT, pts);
    }

    if ellipse_rms <= 0.21 {
        let aspect = rx / ry;
        let is_circle = (0.78..=1.28).contains(&aspect);
        let (erx, ery) = if is_circle {
            let r = (rx + ry) * 0.5;
            (r, r)
        } else {
            (rx, ry)
        };
        let segs = 48usize;
        let mut pts = Vec::with_capacity(segs + 1);
        for i in 0..=segs {
            let ang = (i as f32) * TAU / (segs as f32);
            pts.push((cx + ang.cos() * erx, cy + ang.sin() * ery));
        }
        return (if is_circle { SHAPE_CIRCLE } else { SHAPE_ELLIPSE }, pts);
    }

    (SHAPE_NONE, Vec::new())
}

#[no_mangle]
pub extern "C" fn ink_recognize_shape(point_count: usize, base_size: f32) -> i32 {
    unsafe {
        let input = &*INPUT_BUF.get();
        let shape = &mut *SHAPE_BUF.get();
        let n = point_count.min(MAX_INPUT_PTS);
        if n < 5 {
            *SHAPE_LEN.get() = 0;
            return SHAPE_NONE;
        }
        let mut raw = Vec::with_capacity(n);
        for i in 0..n {
            raw.push((input[i * 3], input[i * 3 + 1]));
        }
        let (kind, pts) = recognize_shape_points(&raw);
        if kind == SHAPE_NONE || pts.is_empty() {
            *SHAPE_LEN.get() = 0;
            return SHAPE_NONE;
        }
        let w = base_size.clamp(0.8, 48.0);
        let c = pts.len().min(MAX_SHAPE_PTS);
        for i in 0..c {
            shape[i * 3] = pts[i].0;
            shape[i * 3 + 1] = pts[i].1;
            shape[i * 3 + 2] = w;
        }
        *SHAPE_LEN.get() = c;
        kind
    }
}

// ---------------------------------------------------------------------------
// 5. Spatial Hit-Testing (Stroke Eraser) & Lasso Point-in-Polygon Selection
// ---------------------------------------------------------------------------

#[no_mangle]
pub extern "C" fn ink_hit_test_stroke(point_count: usize, qx: f32, qy: f32, radius: f32) -> i32 {
    unsafe {
        let input = &*INPUT_BUF.get();
        let n = point_count.min(MAX_INPUT_PTS);
        if n == 0 {
            return 0;
        }
        let r_base = radius.max(1.0);
        if n == 1 {
            let x0 = input[0];
            let y0 = input[1];
            let w0 = input[2].max(1.0);
            let r = r_base + w0 * 0.5;
            let dx = qx - x0;
            let dy = qy - y0;
            return if dx * dx + dy * dy <= r * r { 1 } else { 0 };
        }
        for i in 0..(n - 1) {
            let ax = input[i * 3];
            let ay = input[i * 3 + 1];
            let aw = input[i * 3 + 2].max(1.0);
            let bx = input[(i + 1) * 3];
            let by = input[(i + 1) * 3 + 1];
            let bw = input[(i + 1) * 3 + 2].max(1.0);
            let r = r_base + aw.max(bw) * 0.5;
            // Fast segment AABB reject
            if qx < ax.min(bx) - r || qx > ax.max(bx) + r || qy < ay.min(by) - r || qy > ay.max(by) + r {
                continue;
            }
            if dist_sq_point_to_seg(qx, qy, ax, ay, bx, by) <= r * r {
                return 1;
            }
        }
        0
    }
}

pub fn point_in_polygon(px: f32, py: f32, poly: &[(f32, f32)]) -> bool {
    let n = poly.len();
    if n < 3 {
        return false;
    }
    let mut inside = false;
    let mut j = n - 1;
    for i in 0..n {
        let (xi, yi) = poly[i];
        let (xj, yj) = poly[j];
        let crosses = (yi > py) != (yj > py);
        if crosses {
            let x_int = (xj - xi) * (py - yi) / ((yj - yi) + 1e-12) + xi;
            if px < x_int {
                inside = !inside;
            }
        }
        j = i;
    }
    inside
}

#[no_mangle]
pub extern "C" fn ink_stroke_in_lasso(stroke_pt_count: usize, lasso_pt_count: usize) -> i32 {
    unsafe {
        let input = &*INPUT_BUF.get();
        let lasso = &*LASSO_BUF.get();
        let sn = stroke_pt_count.min(MAX_INPUT_PTS);
        let ln = lasso_pt_count.min(MAX_LASSO_PTS);
        if sn == 0 || ln < 3 {
            return 0;
        }
        let mut poly = Vec::with_capacity(ln);
        let mut min_x = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        let mut min_y = f32::INFINITY;
        let mut max_y = f32::NEG_INFINITY;
        for i in 0..ln {
            let x = lasso[i * 2];
            let y = lasso[i * 2 + 1];
            poly.push((x, y));
            if x < min_x { min_x = x; }
            if x > max_x { max_x = x; }
            if y < min_y { min_y = y; }
            if y > max_y { max_y = y; }
        }

        let mut inside_count = 0usize;
        let mut cx = 0.0f32;
        let mut cy = 0.0f32;
        let step = (sn / 48).max(1);
        let mut sampled = 0usize;
        let mut i = 0usize;
        while i < sn {
            let x = input[i * 3];
            let y = input[i * 3 + 1];
            cx += x;
            cy += y;
            sampled += 1;
            if x >= min_x && x <= max_x && y >= min_y && y <= max_y && point_in_polygon(x, y, &poly) {
                inside_count += 1;
            }
            i += step;
        }
        if sampled == 0 {
            return 0;
        }
        if inside_count * 100 >= sampled * 45 {
            return 1;
        }
        let mx = cx / (sampled as f32);
        let my = cy / (sampled as f32);
        if point_in_polygon(mx, my, &poly) { 1 } else { 0 }
    }
}

// ---------------------------------------------------------------------------
// 6. Stateful Linear-Memory Ink Scene & Spatial AABB Index (v2 120fps Engine)
// ---------------------------------------------------------------------------

struct SceneStroke {
    id: u32,
    min_x: f32,
    min_y: f32,
    max_x: f32,
    max_y: f32,
    pts: Vec<f32>, // flat [x0, y0, w0, ...]
}

struct InkScene {
    strokes: Vec<SceneStroke>,
}

impl InkScene {
    const fn new() -> Self {
        Self { strokes: Vec::new() }
    }

    fn clear(&mut self) {
        self.strokes.clear();
    }

    fn upsert(&mut self, id: u32, raw: &[f32], point_count: usize) -> usize {
        let n = point_count.min(raw.len() / 3);
        if n == 0 {
            self.remove(id);
            return self.strokes.len();
        }
        let mut min_x = f32::INFINITY;
        let mut min_y = f32::INFINITY;
        let mut max_x = f32::NEG_INFINITY;
        let mut max_y = f32::NEG_INFINITY;
        let mut max_w = 1.0f32;
        let mut pts = Vec::with_capacity(n * 3);
        for i in 0..n {
            let x = raw[i * 3];
            let y = raw[i * 3 + 1];
            let w = raw[i * 3 + 2].max(0.5);
            if !x.is_finite() || !y.is_finite() {
                continue;
            }
            if x < min_x { min_x = x; }
            if y < min_y { min_y = y; }
            if x > max_x { max_x = x; }
            if y > max_y { max_y = y; }
            if w > max_w { max_w = w; }
            pts.push(x);
            pts.push(y);
            pts.push(w);
        }
        if pts.is_empty() {
            self.remove(id);
            return self.strokes.len();
        }
        let pad = max_w * 0.6 + 2.0;
        let item = SceneStroke {
            id,
            min_x: min_x - pad,
            min_y: min_y - pad,
            max_x: max_x + pad,
            max_y: max_y + pad,
            pts,
        };
        if let Some(slot) = self.strokes.iter_mut().find(|s| s.id == id) {
            *slot = item;
        } else {
            self.strokes.push(item);
        }
        self.strokes.len()
    }

    fn remove(&mut self, id: u32) -> usize {
        if let Some(idx) = self.strokes.iter().position(|s| s.id == id) {
            self.strokes.remove(idx);
        }
        self.strokes.len()
    }

    fn query_viewport(&self, vl: f32, vt: f32, vr: f32, vb: f32, out: &mut [u32]) -> usize {
        let mut count = 0usize;
        let cap = out.len();
        for s in &self.strokes {
            if s.max_x < vl || s.min_x > vr || s.max_y < vt || s.min_y > vb {
                continue;
            }
            if count < cap {
                out[count] = s.id;
                count += 1;
            }
        }
        count
    }

    fn hit_circle(&self, qx: f32, qy: f32, radius: f32, out: &mut [u32]) -> usize {
        let r_base = radius.max(1.0);
        let mut count = 0usize;
        let cap = out.len();
        for s in &self.strokes {
            if qx < s.min_x - r_base || qx > s.max_x + r_base || qy < s.min_y - r_base || qy > s.max_y + r_base {
                continue;
            }
            let n = s.pts.len() / 3;
            let mut hit = false;
            if n == 1 {
                let r = r_base + s.pts[2] * 0.5;
                let dx = qx - s.pts[0];
                let dy = qy - s.pts[1];
                hit = dx * dx + dy * dy <= r * r;
            } else {
                for i in 0..(n - 1) {
                    let ax = s.pts[i * 3];
                    let ay = s.pts[i * 3 + 1];
                    let aw = s.pts[i * 3 + 2];
                    let bx = s.pts[(i + 1) * 3];
                    let by = s.pts[(i + 1) * 3 + 1];
                    let bw = s.pts[(i + 1) * 3 + 2];
                    let r = r_base + aw.max(bw) * 0.5;
                    if qx < ax.min(bx) - r || qx > ax.max(bx) + r || qy < ay.min(by) - r || qy > ay.max(by) + r {
                        continue;
                    }
                    if dist_sq_point_to_seg(qx, qy, ax, ay, bx, by) <= r * r {
                        hit = true;
                        break;
                    }
                }
            }
            if hit && count < cap {
                out[count] = s.id;
                count += 1;
            }
        }
        count
    }

    fn query_lasso(&self, poly: &[(f32, f32)], out: &mut [u32]) -> usize {
        if poly.len() < 3 {
            return 0;
        }
        let mut lmin_x = f32::INFINITY;
        let mut lmax_x = f32::NEG_INFINITY;
        let mut lmin_y = f32::INFINITY;
        let mut lmax_y = f32::NEG_INFINITY;
        for &(x, y) in poly {
            if x < lmin_x { lmin_x = x; }
            if x > lmax_x { lmax_x = x; }
            if y < lmin_y { lmin_y = y; }
            if y > lmax_y { lmax_y = y; }
        }
        let mut count = 0usize;
        let cap = out.len();
        for s in &self.strokes {
            if s.max_x < lmin_x || s.min_x > lmax_x || s.max_y < lmin_y || s.min_y > lmax_y {
                continue;
            }
            let sn = s.pts.len() / 3;
            let step = (sn / 48).max(1);
            let mut inside = 0usize;
            let mut sampled = 0usize;
            let mut cx = 0.0f32;
            let mut cy = 0.0f32;
            let mut i = 0usize;
            while i < sn {
                let x = s.pts[i * 3];
                let y = s.pts[i * 3 + 1];
                cx += x;
                cy += y;
                sampled += 1;
                if x >= lmin_x && x <= lmax_x && y >= lmin_y && y <= lmax_y && point_in_polygon(x, y, poly) {
                    inside += 1;
                }
                i += step;
            }
            if sampled == 0 {
                continue;
            }
            let selected = (inside * 100 >= sampled * 45)
                || point_in_polygon(cx / (sampled as f32), cy / (sampled as f32), poly);
            if selected && count < cap {
                out[count] = s.id;
                count += 1;
            }
        }
        count
    }
}

static INK_SCENE: WasmCell<InkScene> = WasmCell::new(InkScene::new());

#[no_mangle]
pub extern "C" fn ink_scene_clear() {
    unsafe { (*INK_SCENE.get()).clear(); }
}

#[no_mangle]
pub extern "C" fn ink_scene_count() -> usize {
    unsafe { (*INK_SCENE.get()).strokes.len() }
}

#[no_mangle]
pub extern "C" fn ink_scene_upsert(stroke_id: u32, point_count: usize) -> usize {
    unsafe {
        let input = &*INPUT_BUF.get();
        (*INK_SCENE.get()).upsert(stroke_id, input, point_count.min(MAX_INPUT_PTS))
    }
}

#[no_mangle]
pub extern "C" fn ink_scene_remove(stroke_id: u32) -> usize {
    unsafe { (*INK_SCENE.get()).remove(stroke_id) }
}

#[no_mangle]
pub extern "C" fn ink_scene_query_viewport(vl: f32, vt: f32, vr: f32, vb: f32) -> usize {
    unsafe {
        let out = &mut *QUERY_OUT_BUF.get();
        (*INK_SCENE.get()).query_viewport(vl, vt, vr, vb, out)
    }
}

#[no_mangle]
pub extern "C" fn ink_scene_hit_circle(qx: f32, qy: f32, radius: f32) -> usize {
    unsafe {
        let out = &mut *QUERY_OUT_BUF.get();
        (*INK_SCENE.get()).hit_circle(qx, qy, radius, out)
    }
}

#[no_mangle]
pub extern "C" fn ink_scene_query_lasso(lasso_pt_count: usize) -> usize {
    unsafe {
        let lasso = &*LASSO_BUF.get();
        let ln = lasso_pt_count.min(MAX_LASSO_PTS);
        if ln < 3 {
            return 0;
        }
        let mut poly = Vec::with_capacity(ln);
        for i in 0..ln {
            poly.push((lasso[i * 2], lasso[i * 2 + 1]));
        }
        let out = &mut *QUERY_OUT_BUF.get();
        (*INK_SCENE.get()).query_lasso(&poly, out)
    }
}

// ---------------------------------------------------------------------------
// Native Rust Unit Tests (`cargo test`)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_one_euro_stabilizes_jitter_and_tracks_fast_motion() {
        let mut filt = StylusFilterState::new();
        filt.reset(2.2, 0.036);
        // Slow jitter around x=100
        let a = filt.step(100.0, 100.0, 0.6, 0.0, 4.0, PEN_FOUNTAIN);
        let b = filt.step(103.0, 100.0, 0.6, 8.0, 4.0, PEN_FOUNTAIN);
        assert!(b[0] > 100.0 && b[0] < 102.6, "slow jitter should be damped: {}", b[0]);
        assert!(a[3] > 2.0 && b[3] > 2.0);

        // Fast jump should ramp cutoff and track closely
        let c = filt.step(260.0, 100.0, 0.6, 16.0, 4.0, PEN_FOUNTAIN);
        assert!(c[0] > 210.0, "fast stroke must avoid noticeable lag: {}", c[0]);
    }

    #[test]
    fn test_ribbon_tessellation_emits_closed_outline() {
        let input = [
            10.0f32, 20.0, 4.0,
            40.0, 22.0, 5.2,
            80.0, 35.0, 4.8,
            130.0, 60.0, 3.6,
        ];
        let mut out = [0.0f32; 512];
        let verts = tessellate_ribbon_slice(&input, 4, 4.0, PEN_FOUNTAIN, 0.25, &mut out);
        assert!(verts >= 16, "expected smooth closed ribbon polygon, got {verts} verts");
        for i in 0..verts {
            assert!(out[i * 2].is_finite() && out[i * 2 + 1].is_finite());
        }
    }

    #[test]
    fn test_shape_recognition_line_axes_circle_rect_triangle() {
        // 1. Nearly horizontal line -> snaps to exact horizontal line
        let line: Vec<(f32, f32)> = (0..20)
            .map(|i| (10.0 + i as f32 * 10.0, 100.0 + (i as f32) * 0.25))
            .collect();
        let (kind, pts) = recognize_shape_points(&line);
        assert_eq!(kind, SHAPE_LINE);
        assert!((pts.last().unwrap().1 - 100.0).abs() < 0.01, "horizontal line should angle-snap");

        // 2. Economics Supply/Demand X-Y Axes (vertical down + horizontal right)
        let mut axes = Vec::new();
        for i in 0..15 {
            axes.push((50.0 + (i as f32 % 2.0) * 0.5, 40.0 + i as f32 * 10.0));
        }
        for i in 1..16 {
            axes.push((50.0 + i as f32 * 12.0, 180.0 + (i as f32 % 2.0) * 0.5));
        }
        let (axes_kind, axes_pts) = recognize_shape_points(&axes);
        assert_eq!(axes_kind, SHAPE_AXES);
        assert!(axes_pts.len() >= 10);

        // 3. Hand-drawn circle
        let circle: Vec<(f32, f32)> = (0..40)
            .map(|i| {
                let a = (i as f32) * TAU / 39.0;
                (200.0 + a.cos() * 60.0 + (a * 3.0).sin() * 2.0, 200.0 + a.sin() * 58.0)
            })
            .collect();
        let (c_kind, c_pts) = recognize_shape_points(&circle);
        assert_eq!(c_kind, SHAPE_CIRCLE);
        assert_eq!(c_pts.len(), 49);

        // 4. Hand-drawn rectangle
        let mut rect = Vec::new();
        for i in 0..10 { rect.push((10.0 + i as f32 * 16.0, 10.0)); }
        for i in 0..10 { rect.push((170.0, 10.0 + i as f32 * 10.0)); }
        for i in 0..10 { rect.push((170.0 - i as f32 * 16.0, 110.0)); }
        for i in 0..=10 { rect.push((10.0, 110.0 - i as f32 * 10.0)); }
        let (r_kind, _) = recognize_shape_points(&rect);
        assert_eq!(r_kind, SHAPE_RECT);

        // 5. Hand-drawn triangle
        let mut tri = Vec::new();
        let v0 = (100.0f32, 20.0f32);
        let v1 = (180.0f32, 160.0f32);
        let v2 = (20.0f32, 160.0f32);
        for i in 0..10 { let t = i as f32 / 10.0; tri.push((v0.0 + (v1.0 - v0.0) * t, v0.1 + (v1.1 - v0.1) * t)); }
        for i in 0..10 { let t = i as f32 / 10.0; tri.push((v1.0 + (v2.0 - v1.0) * t, v1.1 + (v2.1 - v1.1) * t)); }
        for i in 0..=10 { let t = i as f32 / 10.0; tri.push((v2.0 + (v0.0 - v2.0) * t, v2.1 + (v0.1 - v2.1) * t)); }
        let (t_kind, _) = recognize_shape_points(&tri);
        assert_eq!(t_kind, SHAPE_TRIANGLE);
    }

    #[test]
    fn test_point_in_polygon_lasso() {
        let sq = [(0.0, 0.0), (100.0, 0.0), (100.0, 100.0), (0.0, 100.0)];
        assert!(point_in_polygon(50.0, 50.0, &sq));
        assert!(!point_in_polygon(150.0, 50.0, &sq));
        assert!(!point_in_polygon(-10.0, 50.0, &sq));
    }

    #[test]
    fn test_stateful_scene_viewport_eraser_and_lasso_1000_strokes() {
        let mut scene = InkScene::new();
        for i in 0..1000u32 {
            let x0 = (i % 50) as f32 * 100.0;
            let y0 = (i / 50) as f32 * 100.0;
            let pts = [x0, y0, 3.6, x0 + 40.0, y0 + 20.0, 4.0, x0 + 80.0, y0 + 10.0, 3.2];
            scene.upsert(i + 1, &pts, 3);
        }
        assert_eq!(scene.strokes.len(), 1000);

        let mut out = [0u32; 256];
        let vis = scene.query_viewport(0.0, 0.0, 220.0, 120.0, &mut out);
        assert!(vis >= 4 && vis <= 12, "viewport query should cull 99% of strokes, got {vis}");

        let hits = scene.hit_circle(40.0, 20.0, 10.0, &mut out);
        assert_eq!(hits, 1);
        assert_eq!(out[0], 1);

        let lasso = [(-10.0, -10.0), (190.0, -10.0), (190.0, 60.0), (-10.0, 60.0)];
        let lhits = scene.query_lasso(&lasso, &mut out);
        assert_eq!(lhits, 2);

        scene.remove(1);
        assert_eq!(scene.strokes.len(), 999);
        assert_eq!(scene.hit_circle(40.0, 20.0, 10.0, &mut out), 0);
    }

    #[test]
    fn test_rdp_preserves_over_128_vertices() {
        // Zig-zag curve with 220 sharp peaks must NOT be truncated at 128 vertices!
        let mut raw = vec![0.0f32; 220 * 3];
        for i in 0..220 {
            raw[i * 3] = i as f32 * 12.0;
            raw[i * 3 + 1] = if i % 2 == 0 { 0.0 } else { 50.0 };
            raw[i * 3 + 2] = 3.5;
        }
        unsafe {
            let input = &mut *INPUT_BUF.get();
            input[..raw.len()].copy_from_slice(&raw);
        }
        let kept = ink_simplify_rdp(220, 0.5);
        assert_eq!(kept, 220, "RDP must not truncate strokes above 128 vertices");
    }
}
