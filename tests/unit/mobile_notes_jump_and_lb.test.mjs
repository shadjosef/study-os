import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('renderNoteProgressive hydrates all preceding chapters 0..cIdx, matches heading lines only, and pins post-jump scroll', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/render.js'), 'utf8');
  assert.match(src, /const maxHydrate = Math\.min\(chunks\.length - 1, cIdx \+ 1\);\s*for \(let i = 0; i <= maxHydrate; i\+\+\)/);
  assert.match(src, /function renderNoteProgressive/);
  assert.match(src, /const computeStickyOffset = \(\) =>/);
  assert.match(src, /const useSmooth = Boolean\(smooth\) && hydratedCount === 0 && Math\.abs\(initialDelta\) <= viewH \* 1\.5/);
  assert.match(src, /\/\^#\{1,4\}\\s\+\(\.\+\)\$\/gm/, 'Pass 2 heading lookup must match actual Markdown headings only, never prose/TOC mentions');
  assert.match(src, /if \(!target && scope !== containerEl\) \{[\s\S]*?hydrateIdx\(i\)/, 'Fallback hydrates all remaining chapters if predicted chunk lacked target');
  assert.match(src, /pinStartTimer = setTimeout\(engagePin, 480\);/);
  assert.match(src, /pinTimer = setTimeout\(stopPin, 3500\);/);
  assert.match(src, /containerEl\._cancelJumpPin = cancelJumpPin;/);
  assert.match(src, /root\._cancelJumpPin\?\.\(\);/);
});

test('Chat uses Discord layout across Community/DM/AnonDM with GIF picker, emoji picker, reactions, and no pre-wrap DM bubble stretch', () => {
  const css = fs.readFileSync(path.resolve(process.cwd(), 'app/public/styles.css'), 'utf8');
  const dmBubbleMatch = css.match(/\.sc-dm-bubble\s*\{[^}]+\}/);
  assert.ok(dmBubbleMatch, '.sc-dm-bubble exists');
  assert.doesNotMatch(dmBubbleMatch[0], /white-space:\s*pre-wrap/, '.sc-dm-bubble must not use pre-wrap (stretches indented HTML newlines)');
  assert.match(css, /\.sc-dc-msg,\s*\.sc-dc-msg\.sc-comm-msg\s*\{\s*display:\s*block;/);
  assert.match(css, /\.sc-dc-msg\.is-grouped/);
  assert.match(css, /\.sc-day-divider/);
  assert.match(css, /\.sc-dc-reply-spine/);
  assert.match(css, /\.sc-gif-card/);
  assert.match(css, /\.sc-media-popover/);
  assert.match(css, /\.sc-reactions-bar/);
  assert.match(css, /\.sc-spoiler\.is-revealed/);

  const tutorJs = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/ai-tutor.js'), 'utf8');
  assert.match(tutorJs, /function sanitizeGifUrl\(/);
  assert.match(tutorJs, /function renderDiscordBodyHtml\(/);
  assert.match(tutorJs, /function renderReactionsBarHtml\(/);
  assert.match(tutorJs, /function renderChatMediaPopoverHtml\(/);
  assert.match(tutorJs, /function isJumbojiText\(/);
  assert.match(tutorJs, /id="sc-open-gif-btn"/);
  assert.match(tutorJs, /id="sc-open-emoji-btn"/);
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
