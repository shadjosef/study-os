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
const renderInlineMathFn = extractFn(renderSrc, 'renderInlineMath');

function runRenderInlineMath(input, withKatex = true) {
  const sandbox = {
    window: withKatex
      ? { katex: { renderToString: (tex) => `<span class="katex-mock">${tex}</span>` } }
      : {},
  };
  vm.runInNewContext(`${escFn}\n${renderInlineMathFn}\nglobalThis.out = renderInlineMath(${JSON.stringify(input)});`, sandbox);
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

test('renderInlineMath preserves bare currency prose and degrades safely without KaTeX', () => {
  const currency = 'Price rises from $50 to $80 per unit';
  const html = runRenderInlineMath(currency, true);
  assert.equal(html, currency);

  const noKatex = runRenderInlineMath('Solve $x^2 = 4$', false);
  assert.equal(noKatex, 'Solve <code>x^2 = 4</code>');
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
