/* Study-OS Pure Core Module: International University Grade Normalization,
 * Exchange Grade-Conversion Arbitrage & High-EV Scoring Engine.
 *
 * UMD-lite (works both in browser via window.StudyGradeScales and in Node via require()).
 * Zero external dependencies.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.StudyGradeScales = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * Supported grading scales with official conversion reference points to Norwegian ECTS (0.0 - 5.0, A=5 .. F=0)
   * and US 4.0 GPA. Breakpoints are piecewise-linearly interpolated for continuous inputs.
   *
   * Sources:
   *  - Norway: HK-dir / UHR official ECTS scale (A=5, B=4, C=3, D=2, E=1, F=0)
   *  - USA: Standard 4.0 GPA (Fulbright Norway / BI Oslo / UiO conversion guidance)
   *  - Canada (UBC): Official UBC Vancouver Calendar percentage scale (90+ A+, 85-89 A, 80-84 A-, 50 pass)
   *  - UK: Official UK Honours (70+ First, 60-69 2:1, 50-59 2:2, 40-49 Third, <40 Fail)
   *  - Denmark: Official UFM 7-trinsskalaen (12=A, 10=B, 7=C, 4=D, 02=E, 00=Fx, -3=F)
   *  - Germany: Standard Bavarian/ECTS 1.0 (best) to 5.0 (fail), pass <= 4.0
   *  - Netherlands: Dutch 1-10 scale (pass 5.5, 8.0+ Cum Laude / A)
   *  - Australia: Australian percentage/grade bands (85+ HD, 75-84 D, 65-74 C, 50-64 P, <50 F)
   */
  const SCALES = Object.freeze({
    NO_AF: {
      id: 'NO_AF',
      label: 'Norway / ECTS (A–F · 0–5)',
      labelNb: 'Norge / ECTS (A–F · 0–5)',
      shortLabel: 'ECTS (0–5)',
      min: 0,
      max: 5,
      step: 0.1,
      higherIsBetter: true,
      unit: '/ 5.0',
      passThreshold: 1.0,
      topBandThreshold: 4.5,
      // [rawValue, ects0to5]
      points: [
        [0.0, 0.0],
        [1.0, 1.0],
        [2.0, 2.0],
        [3.0, 3.0],
        [4.0, 4.0],
        [5.0, 5.0],
      ],
      table: [
        { raw: 'A (5.0)', ects: 'A', ectsNum: 5.0, usGpa: '4.0', desc: 'Excellent (top ~10–15%)' },
        { raw: 'B (4.0)', ects: 'B', ectsNum: 4.0, usGpa: '3.5', desc: 'Very good' },
        { raw: 'C (3.0)', ects: 'C', ectsNum: 3.0, usGpa: '2.8', desc: 'Good (average performance)' },
        { raw: 'D (2.0)', ects: 'D', ectsNum: 2.0, usGpa: '2.1', desc: 'Satisfactory' },
        { raw: 'E (1.0)', ects: 'E', ectsNum: 1.0, usGpa: '1.3', desc: 'Sufficient (minimum pass)' },
        { raw: 'F (0.0)', ects: 'F', ectsNum: 0.0, usGpa: '0.0', desc: 'Fail' },
      ],
    },
    US_4: {
      id: 'US_4',
      label: 'USA GPA (0.0–4.0)',
      labelNb: 'USA GPA (0.0–4.0)',
      shortLabel: 'US 4.0',
      min: 0,
      max: 4.0,
      step: 0.05,
      higherIsBetter: true,
      unit: 'GPA',
      passThreshold: 1.0,
      topBandThreshold: 3.7,
      // Standard BI Oslo / Nordic ECTS conversion anchors:
      // 4.0 (A/A+) -> 5.0 (A), 3.7 (A-) -> 4.6, 3.3 (B+) -> 4.0 (B), 3.0 (B) -> 3.5,
      // 2.7 (B-) -> 3.0 (C), 2.0 (C) -> 2.0 (D), 1.0 (D) -> 1.0 (E), 0.0 (F) -> 0.0 (F)
      points: [
        [0.0, 0.0],
        [1.0, 1.0],
        [2.0, 2.0],
        [2.7, 3.0],
        [3.3, 4.0],
        [3.7, 4.6],
        [4.0, 5.0],
      ],
      table: [
        { raw: 'A+ / A (4.0)', ects: 'A', ectsNum: 5.0, usGpa: '4.0', desc: 'Maps to Norwegian A' },
        { raw: 'A- (3.7)', ects: 'A / B+', ectsNum: 4.6, usGpa: '3.7', desc: 'High B / A boundary (major exchange arbitrage!)' },
        { raw: 'B+ (3.3)', ects: 'B', ectsNum: 4.0, usGpa: '3.3', desc: 'Maps to Norwegian B' },
        { raw: 'B (3.0)', ects: 'B- / C+', ectsNum: 3.5, usGpa: '3.0', desc: 'Upper C / B boundary' },
        { raw: 'B- (2.7)', ects: 'C', ectsNum: 3.0, usGpa: '2.7', desc: 'Maps to Norwegian C' },
        { raw: 'C+ / C (2.0–2.3)', ects: 'D', ectsNum: 2.0, usGpa: '2.0', desc: 'Maps to Norwegian D' },
        { raw: 'D (1.0)', ects: 'E', ectsNum: 1.0, usGpa: '1.0', desc: 'Minimum pass (Norwegian E)' },
        { raw: 'F (0.0)', ects: 'F', ectsNum: 0.0, usGpa: '0.0', desc: 'Fail' },
      ],
    },
    CA_UBC: {
      id: 'CA_UBC',
      label: 'Canada · UBC Percentage (0–100%)',
      labelNb: 'Canada · UBC prosent (0–100%)',
      shortLabel: 'UBC %',
      min: 0,
      max: 100,
      step: 1,
      higherIsBetter: true,
      unit: '%',
      passThreshold: 50,
      topBandThreshold: 80,
      // Official UBC Calendar: 90-100 A+, 85-89 A, 80-84 A-, 76-79 B+, 72-75 B, 68-71 B-, 60-67 C/C+, 50-54 D, <50 F
      points: [
        [0, 0.0],
        [49, 0.5],
        [50, 1.0],
        [60, 2.0],
        [68, 3.0],
        [76, 4.0],
        [80, 4.5],
        [85, 4.85],
        [90, 5.0],
        [100, 5.0],
      ],
      table: [
        { raw: '90–100% (A+)', ects: 'A', ectsNum: 5.0, usGpa: '4.0', desc: 'First-class distinction (Norwegian A)' },
        { raw: '85–89% (A)', ects: 'A', ectsNum: 4.9, usGpa: '3.9', desc: 'Strong Norwegian A' },
        { raw: '80–84% (A-)', ects: 'A / B+', ectsNum: 4.5, usGpa: '3.7', desc: 'A- at UBC often transfers as A or B' },
        { raw: '76–79% (B+)', ects: 'B', ectsNum: 4.0, usGpa: '3.3', desc: 'Norwegian B' },
        { raw: '68–75% (B- / B)', ects: 'C / B-', ectsNum: 3.3, usGpa: '2.9', desc: 'Norwegian C to B-' },
        { raw: '60–67% (C / C+)', ects: 'D / C-', ectsNum: 2.3, usGpa: '2.2', desc: 'Norwegian D' },
        { raw: '50–59% (D / C-)', ects: 'E', ectsNum: 1.3, usGpa: '1.3', desc: 'Pass (Norwegian E)' },
        { raw: '0–49% (F)', ects: 'F', ectsNum: 0.0, usGpa: '0.0', desc: 'Fail' },
      ],
    },
    UK_HON: {
      id: 'UK_HON',
      label: 'UK Honours (0–100% · First / 2:1 / 2:2)',
      labelNb: 'Storbritannia Honours (0–100% · First / 2:1)',
      shortLabel: 'UK %',
      min: 0,
      max: 100,
      step: 1,
      higherIsBetter: true,
      unit: '%',
      passThreshold: 40,
      topBandThreshold: 70,
      // Official UK Honours -> Norwegian ECTS (NOKUT / BI / UiO standard):
      // 70+ First -> A (4.7-5.0), 60-69 2:1 -> B (3.8-4.4), 50-59 2:2 -> C/D (2.5-3.4), 40-49 Third -> E (1.0-2.0), <40 Fail -> F
      points: [
        [0, 0.0],
        [39, 0.4],
        [40, 1.0],
        [50, 2.5],
        [60, 3.8],
        [65, 4.2],
        [70, 4.7],
        [80, 5.0],
        [100, 5.0],
      ],
      table: [
        { raw: '70–100% (First)', ects: 'A', ectsNum: 4.85, usGpa: '3.9–4.0', desc: 'First-Class Honours (29.7% of UK grads, HESA 24/25)' },
        { raw: '60–69% (2:1)', ects: 'B', ectsNum: 4.1, usGpa: '3.4–3.7', desc: 'Upper Second-Class (48.8% of UK grads — standard top-master entry)' },
        { raw: '50–59% (2:2)', ects: 'C / D', ectsNum: 3.0, usGpa: '2.7–3.0', desc: 'Lower Second-Class (18.6% of UK grads)' },
        { raw: '40–49% (Third)', ects: 'E / D', ectsNum: 1.5, usGpa: '1.7–2.0', desc: 'Third-Class / Pass (2.9% of UK grads)' },
        { raw: '< 40% (Fail)', ects: 'F', ectsNum: 0.0, usGpa: '0.0', desc: 'Fail' },
      ],
    },
    DK_7: {
      id: 'DK_7',
      label: 'Denmark · 7-trinsskalaen (−3 to 12)',
      labelNb: 'Danmark · 7-trinsskalaen (−3 til 12)',
      shortLabel: 'DK 7-trinns',
      min: -3,
      max: 12,
      step: 0.5,
      higherIsBetter: true,
      unit: '/ 12',
      passThreshold: 2,
      topBandThreshold: 12,
      // Official UFM Denmark <-> ECTS 1-to-1 legal mapping: 12=A(5), 10=B(4), 7=C(3), 4=D(2), 02=E(1), 00/-3=F(0)
      points: [
        [-3, 0.0],
        [0, 0.0],
        [2, 1.0],
        [4, 2.0],
        [7, 3.0],
        [10, 4.0],
        [12, 5.0],
      ],
      table: [
        { raw: '12 (Fremragende)', ects: 'A', ectsNum: 5.0, usGpa: '4.0', desc: 'Official 1-to-1 ECTS A (UFM target: 10%)' },
        { raw: '10 (Fortrinlig)', ects: 'B', ectsNum: 4.0, usGpa: '3.5', desc: 'Official 1-to-1 ECTS B (UFM target: 25%)' },
        { raw: '7 (God)', ects: 'C', ectsNum: 3.0, usGpa: '2.8', desc: 'Official 1-to-1 ECTS C (UFM target: 30%)' },
        { raw: '4 (Jævn)', ects: 'D', ectsNum: 2.0, usGpa: '2.1', desc: 'Official 1-to-1 ECTS D (UFM target: 25%)' },
        { raw: '02 (Tilstrækkelig)', ects: 'E', ectsNum: 1.0, usGpa: '1.3', desc: 'Official 1-to-1 ECTS E (UFM target: 10%)' },
        { raw: '00 / −3', ects: 'F', ectsNum: 0.0, usGpa: '0.0', desc: 'Fail (Fx / F)' },
      ],
    },
    DE_5: {
      id: 'DE_5',
      label: 'Germany · 1.0 (Best) to 5.0 (Fail)',
      labelNb: 'Tyskland · 1.0 (best) til 5.0 (stryk)',
      shortLabel: 'DE 1–5',
      min: 1.0,
      max: 5.0,
      step: 0.1,
      higherIsBetter: false,
      unit: 'DE',
      passThreshold: 4.0,
      topBandThreshold: 1.5,
      // Inverted scale: sorted ascending by rawValue (1.0 -> 5.0 ECTS, 5.0 -> 0.0 ECTS)
      points: [
        [1.0, 5.0],
        [1.5, 4.6],
        [2.0, 4.0],
        [2.5, 3.4],
        [3.0, 2.7],
        [3.5, 1.9],
        [4.0, 1.0],
        [5.0, 0.0],
      ],
      table: [
        { raw: '1.0–1.5 (Sehr gut)', ects: 'A', ectsNum: 4.8, usGpa: '3.8–4.0', desc: 'Very good (Norwegian A)' },
        { raw: '1.6–2.5 (Gut)', ects: 'B', ectsNum: 3.9, usGpa: '3.3–3.7', desc: 'Good (Norwegian B)' },
        { raw: '2.6–3.5 (Befriedigend)', ects: 'C / D', ectsNum: 2.6, usGpa: '2.3–2.9', desc: 'Satisfactory (Norwegian C–D)' },
        { raw: '3.6–4.0 (Ausreichend)', ects: 'E', ectsNum: 1.2, usGpa: '1.3–1.7', desc: 'Sufficient (minimum pass)' },
        { raw: '5.0 (Nicht bestanden)', ects: 'F', ectsNum: 0.0, usGpa: '0.0', desc: 'Fail' },
      ],
    },
    NL_10: {
      id: 'NL_10',
      label: 'Netherlands · 1–10 Scale',
      labelNb: 'Nederland · 1–10-skala',
      shortLabel: 'NL 1–10',
      min: 1.0,
      max: 10.0,
      step: 0.1,
      higherIsBetter: true,
      unit: '/ 10',
      passThreshold: 5.5,
      topBandThreshold: 8.0,
      // Dutch grading is notoriously strict at the top (8.0+ = Cum Laude / A, 7.0-7.9 = B, 6.0-6.9 = C/D, 5.5 = pass)
      points: [
        [1.0, 0.0],
        [5.4, 0.5],
        [5.5, 1.0],
        [6.0, 2.0],
        [6.8, 3.0],
        [7.5, 4.0],
        [8.0, 4.7],
        [9.0, 5.0],
        [10.0, 5.0],
      ],
      table: [
        { raw: '8.0–10.0 (Zeer goed / Cum Laude)', ects: 'A', ectsNum: 4.85, usGpa: '3.9–4.0', desc: 'Rare top distinction in Dutch unis' },
        { raw: '7.5–7.9 (Ruim voldoende+)', ects: 'B', ectsNum: 4.2, usGpa: '3.5–3.7', desc: 'Strong Norwegian B' },
        { raw: '6.5–7.4 (Voldoende / Goed)', ects: 'C', ectsNum: 3.1, usGpa: '2.8–3.2', desc: 'Typical Dutch class median' },
        { raw: '6.0–6.4 (Voldoende)', ects: 'D', ectsNum: 2.1, usGpa: '2.1–2.4', desc: 'Norwegian D' },
        { raw: '5.5–5.9 (Min. voldoende)', ects: 'E', ectsNum: 1.2, usGpa: '1.3–1.7', desc: 'Minimum pass (5.5)' },
        { raw: '< 5.5 (Onvoldoende)', ects: 'F', ectsNum: 0.0, usGpa: '0.0', desc: 'Fail' },
      ],
    },
    AU_7: {
      id: 'AU_7',
      label: 'Australia · Percentage (HD / D / C / P)',
      labelNb: 'Australia · Prosent (HD / D / C / P)',
      shortLabel: 'AU %',
      min: 0,
      max: 100,
      step: 1,
      higherIsBetter: true,
      unit: '%',
      passThreshold: 50,
      topBandThreshold: 85,
      // Australia: 85-100 HD -> A, 75-84 D -> B, 65-74 Credit -> C, 50-64 Pass -> D/E, <50 Fail -> F
      points: [
        [0, 0.0],
        [49, 0.5],
        [50, 1.0],
        [60, 2.0],
        [65, 3.0],
        [75, 4.0],
        [85, 4.8],
        [95, 5.0],
        [100, 5.0],
      ],
      table: [
        { raw: '85–100% (HD · High Distinction)', ects: 'A', ectsNum: 4.9, usGpa: '4.0', desc: 'Norwegian A' },
        { raw: '75–84% (D · Distinction)', ects: 'B', ectsNum: 4.2, usGpa: '3.5–3.7', desc: 'Norwegian B' },
        { raw: '65–74% (C · Credit)', ects: 'C', ectsNum: 3.3, usGpa: '2.9–3.2', desc: 'Norwegian C' },
        { raw: '50–64% (P · Pass)', ects: 'D / E', ectsNum: 1.8, usGpa: '1.7–2.2', desc: 'Norwegian D–E' },
        { raw: '< 50% (F · Fail)', ects: 'F', ectsNum: 0.0, usGpa: '0.0', desc: 'Fail' },
      ],
    },
  });

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function round2(v) {
    return Math.round(Number(v || 0) * 100) / 100;
  }

  function interpPiecewise(points, x) {
    if (!Array.isArray(points) || !points.length) return 0;
    if (x <= points[0][0]) return points[0][1];
    const last = points[points.length - 1];
    if (x >= last[0]) return last[1];
    for (let i = 0; i < points.length - 1; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[i + 1];
      if (x >= x0 && x <= x1) {
        if (x1 === x0) return y1;
        const frac = (x - x0) / (x1 - x0);
        return y0 + frac * (y1 - y0);
      }
    }
    return last[1];
  }

  function inversePiecewise(points, y, higherIsBetter) {
    if (!Array.isArray(points) || !points.length) return 0;
    // Build monotonic (y -> x) pairs sorted ascending by y
    const pairs = points
      .map(([x, py]) => [py, x])
      .sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : (higherIsBetter ? a[1] - b[1] : b[1] - a[1])));
    // Collapse flat plateaus on y (e.g. 90% and 100% both -> 5.0): keep the lower/entry raw threshold for higherIsBetter
    const dedup = [];
    for (const [py, px] of pairs) {
      if (dedup.length && Math.abs(dedup[dedup.length - 1][0] - py) < 1e-9) {
        continue;
      }
      dedup.push([py, px]);
    }
    return interpPiecewise(dedup, y);
  }

  function toEctsNormalized(scaleId, rawVal) {
    const spec = SCALES[scaleId];
    const num = Number(rawVal);
    if (!spec || !Number.isFinite(num)) return null;
    const clamped = clamp(num, spec.min, spec.max);
    return round2(clamp(interpPiecewise(spec.points, clamped), 0, 5));
  }

  function fromEctsNormalized(scaleId, ectsVal) {
    const spec = SCALES[scaleId];
    const num = Number(ectsVal);
    if (!spec || !Number.isFinite(num)) return null;
    const clamped = clamp(num, 0, 5);
    const out = inversePiecewise(spec.points, clamped, spec.higherIsBetter);
    return round2(clamp(out, spec.min, spec.max));
  }

  function ectsLetterFromAvg(ectsVal) {
    const n = Number(ectsVal);
    if (!Number.isFinite(n)) return '—';
    if (n >= 4.5) return 'A';
    if (n >= 3.5) return 'B';
    if (n >= 2.5) return 'C';
    if (n >= 1.5) return 'D';
    if (n >= 0.75) return 'E';
    return 'F';
  }

  function convertGrade(fromScaleId, toScaleId, rawVal) {
    const ects = toEctsNormalized(fromScaleId, rawVal);
    if (ects === null) return null;
    const target = fromEctsNormalized(toScaleId, ects);
    if (target === null) return null;
    return {
      fromScale: fromScaleId,
      toScale: toScaleId,
      input: Number(rawVal),
      ectsNormalizedAvg: ects,
      ectsLetter: ectsLetterFromAvg(ects),
      converted: target,
      usGpa: fromEctsNormalized('US_4', ects),
      dkGrade: fromEctsNormalized('DK_7', ects),
      ukPct: fromEctsNormalized('UK_HON', ects),
    };
  }

  /**
   * Compute a transparent 0-100 "Exchange High-EV Score" for ranking exchange/summer electives:
   *  - 45% Normalized ECTS grade generosity (0-5 -> 0-45)
   *  - 35% Top-band (A-equivalent / 12 / First) probability (0-80%+ -> 0-35)
   *  - 15% Low fail-risk / pass safety (passRate 50-100% -> 0-15)
   *  - 5%  Sample size reliability bonus (log10 candidates)
   */
  function computeExchangeEvScore(course) {
    if (!course || typeof course !== 'object') return 0;
    const ects = clamp(Number(course.ectsNormalizedAvg ?? 0), 0, 5);
    const topBand = clamp(Number(course.topBandPct ?? 0), 0, 100);
    const passRate = clamp(Number(course.passRate ?? (100 - Number(course.failPct ?? 0))), 0, 100);
    const cands = Math.max(0, Number(course.candidates ?? 0));

    const ectsPts = (ects / 5.0) * 45;
    const topPts = clamp(topBand / 75, 0, 1) * 35;
    const passPts = clamp((passRate - 50) / 50, 0, 1) * 15;
    const samplePts = cands > 0 ? clamp(Math.log10(cands + 1) / 3.2, 0, 1) * 5 : 0;
    return Math.round((ectsPts + topPts + passPts + samplePts) * 10) / 10;
  }

  /**
   * Compute grade-conversion arbitrage delta between an international course and a Norwegian/home baseline.
   */
  function computeArbitrageDelta(course, baseline) {
    const baseTop = Number(baseline?.topBandPct ?? 15.0);
    const baseEcts = Number(baseline?.ectsNormalizedAvg ?? 3.1);
    const baseFail = Number(baseline?.failPct ?? 9.0);
    const cTop = Number(course?.topBandPct ?? 0);
    const cEcts = Number(course?.ectsNormalizedAvg ?? 0);
    const cFail = Number(course?.failPct ?? 0);
    const topDeltaPp = Math.round((cTop - baseTop) * 10) / 10;
    const ectsDelta = round2(cEcts - baseEcts);
    const failDeltaPp = Math.round((cFail - baseFail) * 10) / 10;
    const tier =
      topDeltaPp >= 20 && ectsDelta >= 0.7
        ? 'strong_positive'
        : topDeltaPp >= 8 || ectsDelta >= 0.35
        ? 'positive'
        : topDeltaPp <= -10 || ectsDelta <= -0.45
        ? 'strict'
        : 'neutral';
    return {
      topDeltaPp,
      ectsDelta,
      failDeltaPp,
      tier,
    };
  }

  function formatRawGrade(scaleId, rawAvg) {
    const n = Number(rawAvg);
    if (!Number.isFinite(n)) return '—';
    switch (scaleId) {
      case 'US_4':
        return `${n.toFixed(2)} GPA`;
      case 'CA_UBC':
      case 'UK_HON':
      case 'AU_7':
        return `${n.toFixed(1)}%`;
      case 'DK_7':
        return `${n.toFixed(1)} / 12`;
      case 'DE_5':
        return `${n.toFixed(2)} DE`;
      case 'NL_10':
        return `${n.toFixed(1)} / 10`;
      case 'NO_AF':
      default:
        return `${ectsLetterFromAvg(n)} (${n.toFixed(2)})`;
    }
  }

  return {
    SCALES,
    toEctsNormalized,
    fromEctsNormalized,
    ectsLetterFromAvg,
    convertGrade,
    computeExchangeEvScore,
    computeArbitrageDelta,
    formatRawGrade,
  };
});
