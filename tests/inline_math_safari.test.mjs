import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const renderSrc = fs.readFileSync(new URL('../app/public/js/render.js', import.meta.url), 'utf8');
const appSrc = fs.readFileSync(new URL('../app/public/js/app.js', import.meta.url), 'utf8');

function extractFn(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Missing function ${name}`);
  let depth = 0;
  let i = src.indexOf('{', start);
  for (; i < src.length; i++) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`Unclosed function ${name}`);
}

const escMatch = renderSrc.match(/const esc = [\s\S]*?;\n/);
assert.ok(escMatch, 'Missing const esc helper in render.js');
const escFn = escMatch[0];
const currencyFn = extractFn(renderSrc, 'looksLikeCurrencyProse');
const renderInlineMathFn = extractFn(renderSrc, 'renderInlineMath');
const attachFigsFn = extractFn(appSrc, 'attachReferencedFigures');

function runRenderInlineMath(input, withKatex = true) {
  const sandbox = {
    window: withKatex
      ? { katex: { renderToString: (tex) => `<span class="katex-mock">${tex}</span>` } }
      : {},
  };
  vm.runInNewContext(`${escFn}\n${currencyFn}\n${renderInlineMathFn}\nglobalThis.out = renderInlineMath(${JSON.stringify(input)});`, sandbox);
  return sandbox.out;
}

test('renderInlineMath renders $...$ and \\(...\\) in question titles while escaping HTML/XSS', () => {
  const title = 'Tutoring 15–16 · Tangent Slope of $x^2 e^{2-x} - e\\ln(\\sqrt{e})$ (MC S2016)';
  const html = runRenderInlineMath(title, true);
  assert.match(html, /<span class="katex-mock">x\^2 e\^\{2-x\} - e\\ln\(\\sqrt\{e\}\)<\/span>/);
  assert.ok(!html.includes('$x^2'), 'Raw dollar delimiters should be replaced');

  const parenHtml = runRenderInlineMath('Find \\(f\'(2)\\) cleanly', true);
  assert.match(parenHtml, /<span class="katex-mock">f'\(2\)<\/span>/);

  const xssHtml = runRenderInlineMath('<img src=x onerror=alert(1)> $a+b$', true);
  assert.ok(xssHtml.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!xssHtml.includes('<img '));
});

test('renderInlineMath preserves bare currency prose (including /seat, /hr, M/B suffixes) and degrades safely without KaTeX', () => {
  const currency = 'Price rises from $50 to $80 per unit';
  assert.equal(runRenderInlineMath(currency, true), currency);

  const m33 = 'After reading about a $1,200/seat luxury platform, a buyer happily accepts $950/seat despite a $650 benchmark.';
  assert.equal(runRenderInlineMath(m33, true), m33);

  const hourly = 'Ainsley earns $15/hr vs senior $30/hr.';
  assert.equal(runRenderInlineMath(hourly, true), hourly);

  const mathBeta = 'Autonomous motivation predicts adaptive outcomes ($\\beta = .58$) and $0 < p < 1$.';
  const renderedBeta = runRenderInlineMath(mathBeta, true);
  assert.match(renderedBeta, /<span class="katex-mock">\\beta = \.58<\/span>/);
  assert.match(renderedBeta, /<span class="katex-mock">0 < p < 1<\/span>/);

  const noKatex = runRenderInlineMath('Solve $x^2 = 4$', false);
  assert.equal(noKatex, 'Solve <code>x^2 = 4</code>');
});

test('attachReferencedFigures auto-attaches referenced chapter diagrams into focused subsections', () => {
  const sandbox = {};
  const fullMd = [
    '## 2. Organizational Culture',
    '![Organizational Culture Iceberg and Groysberg 8 Culture Styles](./static-data/vault-assets/EXC3460-Obsidian/EXC3460-support/assets/02-culture-styles-iceberg.svg)',
    '*Figure 2.1: (a) Culture Iceberg; (b) Groysberg et al. (2018) Eight Culture Styles.*',
    '',
    '### 2.6 Groysberg et al. (2018): Eight Culture Styles',
    'Groysberg mapped organizational cultures along two orthogonal dimensions (*Figure 2.1b*):',
  ].join('\n');
  const sliceMd = [
    '### 2.6 Groysberg et al. (2018): Eight Culture Styles',
    'Groysberg mapped organizational cultures along two orthogonal dimensions (*Figure 2.1b*):',
  ].join('\n');
  vm.runInNewContext(`${attachFigsFn}\nglobalThis.out = attachReferencedFigures(${JSON.stringify(fullMd)}, ${JSON.stringify(sliceMd)});`, sandbox);
  assert.ok(sandbox.out.includes('02-culture-styles-iceberg.svg'), 'Should auto-attach Figure 2.1 SVG for Figure 2.1b reference');
  assert.ok(sandbox.out.includes('*Figure 2.1:'), 'Should preserve Figure 2.1 caption');
});

test('Safari/iPadOS/Firefox sync hub detection and -webkit-backdrop-filter coverage', () => {
  assert.ok(appSrc.includes('detectBrowserSyncProfile'), 'app.js should include detectBrowserSyncProfile');
  assert.ok(appSrc.includes('bi-safari-ics-url'), 'app.js should render direct .ics URL sync for Safari');
  assert.ok(appSrc.includes('bi-safari-ics-file'), 'app.js should support offline .ics upload for Safari');

  const css = fs.readFileSync(new URL('../app/public/styles.css', import.meta.url), 'utf8').split('\n');
  let missing = 0;
  for (let i = 0; i < css.length; i++) {
    if (/(?<!-webkit-)backdrop-filter\s*:/.test(css[i])) {
      const win = css.slice(Math.max(0, i - 2), Math.min(css.length, i + 3)).join('\n');
      if (!win.includes('-webkit-backdrop-filter')) missing += 1;
    }
  }
  assert.equal(missing, 0, 'Every backdrop-filter rule in styles.css should have a -webkit-backdrop-filter prefix');
});
