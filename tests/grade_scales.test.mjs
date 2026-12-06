import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const scales = require(path.join(ROOT, 'app/public/js/core/grade-scales.js'));

test('all 8 international grading scales are registered with valid bounds', () => {
  const expected = ['NO_AF', 'US_4', 'CA_UBC', 'UK_HON', 'DK_7', 'DE_5', 'NL_10', 'AU_7'];
  for (const id of expected) {
    assert.ok(scales.SCALES[id], `Missing scale ${id}`);
    assert.ok(Array.isArray(scales.SCALES[id].points) && scales.SCALES[id].points.length >= 5);
    assert.ok(Array.isArray(scales.SCALES[id].table) && scales.SCALES[id].table.length >= 4);
  }
});

test('Denmark 7-trinsskalaen maps 1-to-1 to Norwegian ECTS', () => {
  assert.equal(scales.toEctsNormalized('DK_7', 12), 5.0);
  assert.equal(scales.toEctsNormalized('DK_7', 10), 4.0);
  assert.equal(scales.toEctsNormalized('DK_7', 7), 3.0);
  assert.equal(scales.toEctsNormalized('DK_7', 4), 2.0);
  assert.equal(scales.toEctsNormalized('DK_7', 2), 1.0);
  assert.equal(scales.toEctsNormalized('DK_7', 0), 0.0);
  assert.equal(scales.toEctsNormalized('DK_7', -3), 0.0);
  assert.equal(scales.fromEctsNormalized('DK_7', 4.0), 10);
});

test('US 4.0, Canada UBC %, UK Honours, Dutch 1-10, and Australia convert accurately', () => {
  assert.equal(scales.toEctsNormalized('US_4', 4.0), 5.0);
  assert.equal(scales.toEctsNormalized('US_4', 3.7), 4.6);
  assert.equal(scales.toEctsNormalized('US_4', 3.3), 4.0);
  assert.equal(scales.ectsLetterFromAvg(scales.toEctsNormalized('US_4', 3.7)), 'A');

  assert.equal(scales.toEctsNormalized('CA_UBC', 85), 4.85);
  assert.equal(scales.toEctsNormalized('CA_UBC', 80), 4.5);
  assert.equal(scales.toEctsNormalized('CA_UBC', 50), 1.0);

  assert.equal(scales.toEctsNormalized('UK_HON', 70), 4.7);
  assert.equal(scales.toEctsNormalized('UK_HON', 65), 4.2);
  assert.equal(scales.toEctsNormalized('UK_HON', 40), 1.0);

  assert.equal(scales.toEctsNormalized('NL_10', 8.0), 4.7);
  assert.equal(scales.toEctsNormalized('NL_10', 5.5), 1.0);

  assert.equal(scales.toEctsNormalized('AU_7', 85), 4.8);
  assert.equal(scales.toEctsNormalized('AU_7', 50), 1.0);
});

test('German inverted scale (1.0 best -> 5.0 fail) works in both directions', () => {
  assert.equal(scales.toEctsNormalized('DE_5', 1.0), 5.0);
  assert.equal(scales.toEctsNormalized('DE_5', 2.0), 4.0);
  assert.equal(scales.toEctsNormalized('DE_5', 4.0), 1.0);
  assert.equal(scales.toEctsNormalized('DE_5', 5.0), 0.0);
  // Inverse: ECTS 5.0 -> 1.0, ECTS 4.0 -> 2.0, ECTS 0.0 -> 5.0
  assert.equal(scales.fromEctsNormalized('DE_5', 5.0), 1.0);
  assert.equal(scales.fromEctsNormalized('DE_5', 4.0), 2.0);
  assert.equal(scales.fromEctsNormalized('DE_5', 0.0), 5.0);
});

test('convertGrade returns full cross-scale payload and handles invalid inputs safely', () => {
  const res = scales.convertGrade('US_4', 'NO_AF', 3.7);
  assert.ok(res);
  assert.equal(res.ectsNormalizedAvg, 4.6);
  assert.equal(res.ectsLetter, 'A');
  assert.equal(res.converted, 4.6);
  assert.equal(scales.convertGrade('NO_SUCH_SCALE', 'NO_AF', 3.0), null);
  assert.equal(scales.convertGrade('US_4', 'NO_AF', Number.NaN), null);
});

test('computeExchangeEvScore and computeArbitrageDelta reward high-A low-fail courses', () => {
  const highEv = { ectsNormalizedAvg: 4.5, topBandPct: 72, passRate: 98.5, failPct: 1.5, candidates: 800 };
  const strict = { ectsNormalizedAvg: 2.3, topBandPct: 9, passRate: 76.0, failPct: 24.0, candidates: 800 };
  const evHigh = scales.computeExchangeEvScore(highEv);
  const evStrict = scales.computeExchangeEvScore(strict);
  assert.ok(evHigh > 85 && evHigh <= 100, `Expected high EV > 85, got ${evHigh}`);
  assert.ok(evStrict < 45, `Expected strict EV < 45, got ${evStrict}`);

  const baseline = { ectsNormalizedAvg: 2.83, topBandPct: 15.2, failPct: 11.6 };
  const arbPos = scales.computeArbitrageDelta(highEv, baseline);
  assert.equal(arbPos.tier, 'strong_positive');
  assert.ok(arbPos.topDeltaPp > 50);
  assert.ok(arbPos.ectsDelta > 1.5);

  const arbStrict = scales.computeArbitrageDelta(strict, baseline);
  assert.equal(arbStrict.tier, 'strict');
});

test('intl-grades.js guarantees zero fetches on default Norway emnebase load', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app/public/js/intl-grades.js'), 'utf-8');
  // ensureManifest is only invoked inside renderIntlView / renderCompareView, never unconditionally on load
  const initSection = src.slice(src.indexOf('function initFromUrl()'));
  assert.match(initSection, /urlMode === 'intl'/);
  assert.match(initSection, /urlMode === 'compare'/);
  assert.doesNotMatch(initSection, /ensureManifest\s*\(/);
});
