import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const mathSrc = fs.readFileSync(new URL('../../app/public/js/pad-math-engine.js', import.meta.url), 'utf8');
const snapHtml = fs.readFileSync(new URL('../../app/public/snap.html', import.meta.url), 'utf8');
const MathEngine = require('../../app/public/js/pad-math-engine.js');

const { evaluateLine, evaluateNotebook, checkEquivalent, toLatex, createScope } = MathEngine;

function approx(actual, expected, eps = 1e-6) {
  assert.ok(
    typeof actual === 'number' && Math.abs(actual - expected) <= eps,
    `Expected ${actual} to be within ${eps} of ${expected}`
  );
}

test('Arithmetic, operator precedence, right-associative power, unary, factorial, percent', () => {
  assert.equal(evaluateLine('2 + 3 * 4').value, 14);
  assert.equal(evaluateLine('(2 + 3) * 4').value, 20);
  assert.equal(evaluateLine('2^3^2').value, 512);
  assert.equal(evaluateLine('-3^2').value, -9);
  assert.equal(evaluateLine('(-3)^2').value, 9);
  approx(evaluateLine('2^-3').value, 0.125);
  assert.equal(evaluateLine('5!').value, 120);
  assert.equal(evaluateLine('0!').value, 1);
  assert.equal(evaluateLine('2 * 4!').value, 48);
  approx(evaluateLine('12.5%').value, 0.125);
  approx(evaluateLine('200 * 15%').value, 30);
  approx(evaluateLine('3,14 + 2,86').value, 6);
  approx(evaluateLine('12,5% * 80').value, 10);
  approx(evaluateLine('√16 + √(9)').value, 7);
  approx(evaluateLine('3 × 4 ÷ 2 − 1').value, 5);
});

test('Implicit multiplication, constants, variables, user functions, ans & multi-line notebooks', () => {
  approx(evaluateLine('2pi').value, 2 * Math.PI);
  approx(evaluateLine('2π').value, 2 * Math.PI);
  approx(evaluateLine('e^2').value, Math.exp(2));
  approx(evaluateLine('2e^1').value, 2 * Math.E);
  assert.equal(evaluateLine('3(2 + 4)').value, 18);
  assert.equal(evaluateLine('(3 + 1)(5 - 2)').value, 12);

  const nb = evaluateNotebook(`
    # Define variables & function
    a = 5
    b = 2a + 3
    f(x) = x^3 - 3x
    f(2)
    ans + b
    f'(2)
  `);
  assert.equal(nb.ok, true);
  assert.equal(nb.scope.vars.a, 5);
  assert.equal(nb.scope.vars.b, 13);
  assert.equal(nb.lines.find((l) => l.input.includes('f(2)')).value, 2);
  assert.equal(nb.lines.find((l) => l.input.includes('ans + b')).value, 15);
  approx(nb.lines.find((l) => l.input.includes("f'(2)")).value, 9);
  assert.ok(nb.summary.includes('a = 5'));
});

test('Built-in math, trig, log, combinatorics functions', () => {
  approx(evaluateLine('sin(pi / 2)').value, 1);
  approx(evaluateLine('cos(0)').value, 1);
  approx(evaluateLine('tan(pi / 4)').value, 1);
  approx(evaluateLine('asin(1)').value, Math.PI / 2);
  approx(evaluateLine('acos(0)').value, Math.PI / 2);
  approx(evaluateLine('atan(1)').value, Math.PI / 4);
  approx(evaluateLine('sinh(0)').value, 0);
  approx(evaluateLine('cosh(0)').value, 1);
  approx(evaluateLine('tanh(0)').value, 0);
  approx(evaluateLine('ln(e^3)').value, 3);
  approx(evaluateLine('log(e^2)').value, 2);
  approx(evaluateLine('log(8, 2)').value, 3);
  approx(evaluateLine('log10(1000)').value, 3);
  approx(evaluateLine('log2(32)').value, 5);
  approx(evaluateLine('exp(0)').value, 1);
  approx(evaluateLine('sqrt(81)').value, 9);
  approx(evaluateLine('cbrt(27)').value, 3);
  assert.equal(evaluateLine('abs(-42)').value, 42);
  assert.equal(evaluateLine('floor(3.9)').value, 3);
  assert.equal(evaluateLine('ceil(3.1)').value, 4);
  assert.equal(evaluateLine('round(3.14159, 2)').value, 3.14);
  assert.equal(evaluateLine('min(8, 2, 5, -3)').value, -3);
  assert.equal(evaluateLine('max(8, 2, 5, -3)').value, 8);
  assert.equal(evaluateLine('nCr(5, 2)').value, 10);
  assert.equal(evaluateLine('comb(10, 3)').value, 120);
  assert.equal(evaluateLine('nPr(5, 2)').value, 20);
  assert.equal(evaluateLine('perm(6, 3)').value, 120);
});

test('Symbolic diff(): polynomials, product, quotient, chain rule, ln, exp, sin/cos, sqrt, numeric eval', () => {
  const poly = evaluateLine('diff(x^3 - 3x^2 + 2x - 7, x)');
  assert.equal(poly.ok, true);
  assert.equal(checkEquivalent(poly.symbolic, '3x^2 - 6x + 2').equivalent, true);

  const chainSin = evaluateLine('diff(sin(2x), x)');
  assert.equal(chainSin.ok, true);
  assert.equal(checkEquivalent(chainSin.symbolic, '2*cos(2x)').equivalent, true);

  const chainCos = evaluateLine('diff(cos(x^2), x)');
  assert.equal(chainCos.ok, true);
  assert.equal(checkEquivalent(chainCos.symbolic, '-2*x*sin(x^2)').equivalent, true);

  const prod = evaluateLine('diff(x * exp(x), x)');
  assert.equal(prod.ok, true);
  assert.equal(checkEquivalent(prod.symbolic, 'exp(x) + x*exp(x)').equivalent, true);

  const quot = evaluateLine('diff(x / (x + 1), x)');
  assert.equal(quot.ok, true);
  assert.equal(checkEquivalent(quot.symbolic, '1 / (x + 1)^2').equivalent, true);

  const logChain = evaluateLine('diff(ln(x^2 + 1), x)');
  assert.equal(logChain.ok, true);
  assert.equal(checkEquivalent(logChain.symbolic, '2x / (x^2 + 1)').equivalent, true);

  const sq = evaluateLine('diff(sqrt(3x + 1), x)');
  assert.equal(sq.ok, true);
  assert.equal(checkEquivalent(sq.symbolic, '3 / (2*sqrt(3x + 1))').equivalent, true);

  // Numeric derivative at a point
  approx(evaluateLine('diff(x^3 - 3x, x, 2)').value, 9);

  // Higher-order derivative & user-defined function differentiation
  const sc = createScope();
  evaluateLine('f(x) = x^4 - 2x^2', sc);
  const d1 = evaluateLine('diff(f(x), x)', sc);
  assert.equal(checkEquivalent(d1.symbolic, '4x^3 - 4x').equivalent, true);
  const d2 = evaluateLine('diff(diff(x^4, x), x)');
  assert.equal(checkEquivalent(d2.symbolic, '12x^2').equivalent, true);
});

test('Symbolic simplify() and LaTeX formatting', () => {
  const s1 = evaluateLine('simplify(0*x + 1*x + x^0 + x^1 + 2x)');
  assert.equal(s1.ok, true);
  assert.equal(checkEquivalent(s1.symbolic, '4x + 1').equivalent, true);

  const tex = toLatex('(x^2 + 1) / sqrt(x)');
  assert.ok(tex.includes('\\frac'));
  assert.ok(tex.includes('\\sqrt'));
});

test('solve(): linear, quadratic, cubic, and transcendental equations', () => {
  const lin = evaluateLine('solve(2x + 3 = 11, x)');
  assert.equal(lin.ok, true);
  assert.deepEqual(lin.roots, [4]);

  const quad = evaluateLine('solve(x^2 - 5x + 6 = 0, x)');
  assert.equal(quad.ok, true);
  assert.deepEqual(quad.roots, [2, 3]);

  const noReal = evaluateLine('solve(x^2 + 4 = 0, x)');
  assert.equal(noReal.ok, true);
  assert.deepEqual(noReal.roots, []);

  const cubic = evaluateLine('solve(x^3 - 6x^2 + 11x - 6 = 0, x)');
  assert.equal(cubic.ok, true);
  assert.equal(cubic.roots.length, 3);
  approx(cubic.roots[0], 1, 1e-4);
  approx(cubic.roots[1], 2, 1e-4);
  approx(cubic.roots[2], 3, 1e-4);

  const expEq = evaluateLine('solve(e^x = 5, x)');
  assert.equal(expEq.ok, true);
  assert.equal(expEq.roots.length, 1);
  approx(expEq.roots[0], Math.log(5), 1e-5);

  const lnEq = evaluateLine('solve(ln(x) = 2, x)');
  assert.equal(lnEq.ok, true);
  assert.equal(lnEq.roots.length, 1);
  approx(lnEq.roots[0], Math.exp(2), 1e-5);
});

test('integrate(): definite numeric integrals & basic symbolic antiderivatives', () => {
  approx(evaluateLine('integrate(x^2, x, 0, 3)').value, 9, 1e-8);
  approx(evaluateLine('integrate(sin(x), x, 0, pi)').value, 2, 1e-8);
  approx(evaluateLine('integrate(exp(x), x, 0, 1)').value, Math.E - 1, 1e-8);
  approx(evaluateLine('integrate(1 / x, x, 1, e)').value, 1, 1e-8);

  const anti1 = evaluateLine('integrate(3x^2 + 2x, x)');
  assert.equal(anti1.ok, true);
  assert.equal(checkEquivalent(anti1.symbolic, 'x^3 + x^2').equivalent, true);

  const anti2 = evaluateLine('integrate(cos(2x), x)');
  assert.equal(anti2.ok, true);
  assert.equal(checkEquivalent(anti2.symbolic, 'sin(2x) / 2').equivalent, true);
});

test('Matrices & Linear Algebra: arithmetic, transpose, det (1x1..4x4), inv, dot, norm, linsolve', () => {
  const sc = createScope();
  evaluateLine('A = [[1, 2], [3, 4]]', sc);
  evaluateLine('B = [[2, 0], [1, 2]]', sc);

  assert.equal(evaluateLine('det(A)', sc).value, -2);
  assert.equal(evaluateLine('det([[5]])').value, 5);
  assert.equal(evaluateLine('det([[1, 2, 3], [0, 1, 4], [5, 6, 0]])').value, 1);
  // 4x4 determinant via Gaussian elimination
  assert.equal(evaluateLine('det([[2, 0, 1, 0], [0, 3, 0, 1], [1, 0, 2, 0], [0, 1, 0, 3]])').value, 24);

  const mul = evaluateLine('A * B', sc);
  assert.equal(mul.ok, true);
  assert.deepEqual(mul.value.data, [[4, 4], [10, 8]]);

  const tr = evaluateLine('transpose(A)', sc);
  assert.deepEqual(tr.value.data, [[1, 3], [2, 4]]);

  const invProd = evaluateLine('A * inv(A)', sc);
  assert.equal(invProd.ok, true);
  approx(invProd.value.data[0][0], 1, 1e-9);
  approx(invProd.value.data[0][1], 0, 1e-9);
  approx(invProd.value.data[1][0], 0, 1e-9);
  approx(invProd.value.data[1][1], 1, 1e-9);

  assert.equal(evaluateLine('dot([1, 2, 3], [4, 5, 6])').value, 32);
  approx(evaluateLine('norm([3, 4])').value, 5);

  const sol = evaluateLine('linsolve([[2, 1], [1, -1]], [5, 1])');
  assert.equal(sol.ok, true);
  approx(sol.value.data[0], 2);
  approx(sol.value.data[1], 1);

  // Singular matrix fails cleanly
  const sing = evaluateLine('inv([[1, 2], [2, 4]])');
  assert.equal(sing.ok, false);
});

test('Finance, Economics & Statistics helpers: npv, pv, fv, pmt, cagr, gini, elast, mean, std, var, median', () => {
  // NPV with cf0 at t=0
  approx(evaluateLine('npv(0.10, -1000, 500, 700)').value, -1000 + 500 / 1.1 + 700 / 1.21, 1e-6);
  // PV / PMT / FV consistency
  const pvRes = evaluateLine('pv(0.05, 10, 1000)').value;
  approx(pvRes, 7721.734929, 1e-4);
  approx(evaluateLine(`pmt(0.05, 10, ${pvRes})`).value, 1000, 1e-4);
  approx(evaluateLine('fv(0.05, 10, 0, 1000)').value, 1000 * Math.pow(1.05, 10), 1e-4);
  approx(evaluateLine('cagr(100, 121, 2)').value, 0.1, 1e-8);
  approx(evaluateLine('gini(10, 10, 10)').value, 0, 1e-8);
  approx(evaluateLine('gini(0, 0, 0, 100)').value, 0.75, 1e-8);
  approx(evaluateLine('gini(10, 90)').value, 0.4, 1e-8);
  approx(evaluateLine('elast(-10, 2, 100, 20)').value, -1, 1e-8);

  // Statistics
  assert.equal(evaluateLine('sum(2, 4, 6, 8)').value, 20);
  assert.equal(evaluateLine('mean(2, 4, 6, 8)').value, 5);
  assert.equal(evaluateLine('median(10, 2, 8, 4)').value, 6);
  assert.equal(evaluateLine('median(10, 2, 8)').value, 8);
  approx(evaluateLine('var(2, 4, 4, 4, 5, 5, 7, 9)').value, 32 / 7, 1e-6);
  approx(evaluateLine('std(2, 4, 4, 4, 5, 5, 7, 9)').value, Math.sqrt(32 / 7), 1e-6);
});

test('checkEquivalent(): numeric tolerance, zero abs tol, symbolic equivalence, comma decimals, fractions, %, equations', () => {
  assert.equal(checkEquivalent('3,14', '3.14').equivalent, true);
  assert.equal(checkEquivalent('3/4', '0.75').equivalent, true);
  assert.equal(checkEquivalent('12.5%', '0.125').equivalent, true);
  assert.equal(checkEquivalent('12,5%', '1/8').equivalent, true);
  assert.equal(checkEquivalent('x = 4', '4').equivalent, true);
  assert.equal(checkEquivalent('4', 'x = 4').equivalent, true);
  assert.equal(checkEquivalent('2x = 8', 'x = 4').equivalent, true);
  assert.equal(checkEquivalent('101', '100', { tol: 0.02 }).equivalent, true);
  assert.equal(checkEquivalent('105', '100', { tol: 0.02 }).equivalent, false);
  assert.equal(checkEquivalent('0.00005', '0').equivalent, true);
  assert.equal(checkEquivalent('0.01', '0').equivalent, false);

  // Symbolic multi-point equivalence
  assert.equal(checkEquivalent('2*(x+1)', '2x+2').equivalent, true);
  assert.equal(checkEquivalent('(x+1)(x-1)', 'x^2 - 1').equivalent, true);
  assert.equal(checkEquivalent('sin(x)^2 + cos(x)^2', '1').equivalent, true);
  assert.equal(checkEquivalent('ln(x^2)', '2*ln(x)').equivalent, true);
  assert.equal(checkEquivalent('2x + 3', '2x + 4').equivalent, false);
  assert.equal(checkEquivalent('x + y', '2x').equivalent, false);

  // Invalid syntax returns ok: false, equivalent: false safely
  const bad = checkEquivalent('2 + * 3', '5');
  assert.equal(bad.ok, false);
  assert.equal(bad.equivalent, false);
});

test('Security: no eval or Function() in source, and hostile inputs fail safely', () => {
  assert.equal(/\beval\s*\(/.test(mathSrc), false, 'pad-math-engine.js must not call eval()');
  assert.equal(/\bFunction\s*\(/.test(mathSrc), false, 'pad-math-engine.js must not call Function()');

  for (const hostile of [
    '__proto__',
    '__proto__ = 1',
    'constructor',
    'constructor()',
    'constructor("return 1")()',
    'prototype',
    'process.exit()',
    'process.exit(1)',
    'globalThis',
    'require("fs")',
    'toString()',
    '((((((((((((((((((((((((((((((((((((((((((((((((((((((((((((((((((((((1))))))))))))))))))))))))))))))))))))))))))))))))))))))))))))))))))))))',
    '999999!',
  ]) {
    const res = evaluateLine(hostile);
    assert.equal(res.ok, false, `Expected hostile input to fail safely: ${hostile}`);
    assert.ok(typeof res.error === 'string' && res.error.length > 0);
  }
});

test('Additional symbolic, matrix, domain edge cases & browser globalThis.StudyPadMath UMD check', () => {
  // Additional chain rule / exponential / trig / log derivatives
  assert.equal(checkEquivalent(evaluateLine('diff(e^(2x), x)').symbolic, '2*e^(2x)').equivalent, true);
  assert.equal(checkEquivalent(evaluateLine('diff(tan(x), x)').symbolic, '1 / cos(x)^2').equivalent, true);
  assert.equal(checkEquivalent(evaluateLine('diff(log(3x), x)').symbolic, '1 / x').equivalent, true);

  // Repeated quadratic root
  assert.deepEqual(evaluateLine('solve(x^2 - 2x + 1 = 0, x)').roots, [1]);

  // Matrix add/sub/scalar/power
  const sc = createScope();
  evaluateLine('M = [[2, 1], [0, 2]]', sc);
  assert.deepEqual(evaluateLine('M + M', sc).value.data, [[4, 2], [0, 4]]);
  assert.deepEqual(evaluateLine('3 * M - M', sc).value.data, [[4, 2], [0, 4]]);
  assert.deepEqual(evaluateLine('M^2', sc).value.data, [[4, 4], [0, 4]]);
  assert.ok(evaluateLine('M', sc).latex.includes('\\begin{bmatrix}'));

  // Domain sanity in checkEquivalent
  assert.equal(checkEquivalent('sqrt(x^2)', 'x').equivalent, false);
  assert.equal(checkEquivalent('sqrt(-x)', 'sqrt(x)').equivalent, false);
  assert.equal(checkEquivalent('215 000 / (1.10 * 0.10)', '1954545.45', { tol: 0.01 }).equivalent, true);

  // Browser global UMD check via vm sandbox
  const sandbox = { Math, Number, String, Boolean, Array, Object, Set, Map, RegExp, Error, Date, JSON };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(mathSrc, sandbox);
  assert.equal(typeof sandbox.StudyPadMath?.evaluateLine, 'function');
  assert.equal(sandbox.StudyPadMath.evaluateLine('2 + 2').value, 4);
});

test('snap.html Solo Mode, Inline Math Scratchpad & Phone AI Companion wiring', () => {
  assert.ok(snapHtml.includes('./vendor/katex.min.css'), 'snap.html should load vendored KaTeX CSS');
  assert.ok(snapHtml.includes('./vendor/katex.min.js'), 'snap.html should load vendored KaTeX JS');
  assert.ok(snapHtml.includes('./js/pad-math-engine.js'), 'snap.html should load pad-math-engine.js');
  assert.ok(snapHtml.includes('id="btn-solo-mode"'), 'snap.html should have Solo Study mode switch');
  assert.ok(snapHtml.includes('id="solo-picker-panel"'), 'snap.html should have Solo course/filter picker');
  assert.ok(snapHtml.includes('id="btn-math-pad"'), 'snap.html should have fx toolbar toggle');
  assert.ok(snapHtml.includes('id="math-dock"'), 'snap.html should have inline Math scratchpad dock');
  assert.ok(snapHtml.includes('studyos:pad-math-change'), 'snap.html should dispatch pad-math-change event');
  assert.ok(snapHtml.includes('__studyPadMathSummary'), 'snap.html should expose __studyPadMathSummary');
  assert.ok(snapHtml.includes('id="btn-phone-ai"'), 'snap.html should have Phone AI launch button');
  assert.ok(snapHtml.includes('id="companion-dialog"'), 'snap.html should have native companion dialog fallback');
  assert.ok(snapHtml.includes('study-os-web-state-v1'), 'snap.html should persist to study-os-web-state-v1');

  // Verify all inline scripts in snap.html parse cleanly with zero syntax errors
  const inlineScripts = [...snapHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(inlineScripts.length >= 2);
  for (const match of inlineScripts) {
    new vm.Script(match[1]);
  }
});
