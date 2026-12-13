import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('renderNoteProgressive hydrates all preceding chapters 0..cIdx and pins post-jump scroll against layout shift', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/render.js'), 'utf8');
  assert.match(src, /const maxHydrate = Math\.min\(chunks\.length - 1, cIdx \+ 1\);\s*for \(let i = 0; i <= maxHydrate; i\+\+\)/);
  assert.match(src, /function renderNoteProgressive/);
  assert.match(src, /const computeStickyOffset = \(\) =>/);
  assert.match(src, /const useSmooth = Boolean\(smooth\) && hydratedCount === 0 && Math\.abs\(initialDelta\) <= viewH \* 2/);
  assert.match(src, /containerEl\._cancelJumpPin = cancelJumpPin;/);
  assert.match(src, /root\._cancelJumpPin\?\.\(\);/);
});

test('Notes mobile outline closes drawer BEFORE jumping and removes content-visibility height drift on .ref-chapter-block', () => {
  const appJs = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/app.js'), 'utf8');
  const clickIdx = appJs.indexOf("outlineTreeEl.querySelectorAll('[data-outline-heading]')");
  assert.ok(clickIdx > 0, 'outline click binding exists');
  const slice = appJs.slice(clickIdx, clickIdx + 700);
  const closePos = slice.indexOf('setOutlineDrawerMobile(false)');
  const jumpPos = slice.indexOf('activeReaderCtrl?.jumpToHeading?.');
  assert.ok(closePos > 0 && jumpPos > closePos, 'mobile outline drawer closes BEFORE jumpToHeading');
  assert.match(appJs, /document\.body\.classList\.toggle\('notes-drawer-open', anyOpen\)/);

  const css = fs.readFileSync(path.resolve(process.cwd(), 'app/public/styles.css'), 'utf8');
  const chapterBlockMatch = css.match(/\.ref-chapter-block\s*\{[^}]+\}/);
  assert.ok(chapterBlockMatch, '.ref-chapter-block rule exists');
  assert.doesNotMatch(chapterBlockMatch[0], /content-visibility:\s*auto/, '.ref-chapter-block must not use content-visibility:auto (causes 18,000px mobile jump drift)');
  assert.match(chapterBlockMatch[0], /contain:\s*layout style/);
});

test('Mobile Leaderboard uses spacious 3-column Olympic podium, horizontal 2-line rows, and full-width Runner drawer', () => {
  const commJs = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/community.js'), 'utf8');
  assert.match(commJs, /function compactPresenceInfo\(row, now\)/);
  assert.match(commJs, /data-lb-active-tab="\$\{esc\(tab\)\}"/);
  assert.doesNotMatch(commJs, /class="panel lb-arena-panel"[^>]*data-lb-tab=/, 'outer panel must not reuse data-lb-tab click selector');
  assert.match(commJs, /class="lb-mobile-sub"/);
  assert.match(commJs, /class="lb-mob-unit"/);
  assert.match(commJs, /const inner = e\.target\.closest\('\[data-open-member-nick\]'\);\s*if \(inner && inner !== el\) return;/);

  const css = fs.readFileSync(path.resolve(process.cwd(), 'app/public/styles.css'), 'utf8');
  assert.match(css, /\.lb-table tr\.lb-row td\.lb-col-rank\s*\{[\s\S]*?display:\s*flex;/);
  assert.match(css, /\.lb-table tr\.lb-row td\.lb-col-player\s*\{[\s\S]*?display:\s*block;/);
  assert.match(css, /\.lb-podium\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /body\.in-runner \.ref-drawer\s*\{\s*width:\s*100vw !important/);
  assert.match(css, /\.runner-ref-o-tip\s*\{\s*display:\s*none !important;/);
});
