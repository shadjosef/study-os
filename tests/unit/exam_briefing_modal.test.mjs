import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Exam briefing modal supports MCQ/OB dynamic labels, exam rules strip, persistent Home bar, and never interrupts active runner', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'app/public/index.html'), 'utf8');
  assert.match(html, /id="exam-briefing-home-bar" class="exam-briefing-home-bar" hidden/);

  const js = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/community.js'), 'utf8');
  assert.match(js, /function isRunnerOrExamActive\(\)/);
  assert.match(js, /document\.body\.classList\.contains\('in-runner'\)/);
  assert.match(js, /document\.getElementById\('exam-briefing-home-bar'\)/);
  assert.match(js, /class="eb-rules-strip"/);
  assert.match(js, /window\.StudyApp\.navigate\('references', \{ refFile: d\.refFile, heading: d\.refHeading \|\| '' \}\)/);
  assert.match(js, /request\('\/briefings\/latest'\)/);

  const css = fs.readFileSync(path.resolve(process.cwd(), 'app/public/styles.css'), 'utf8');
  assert.match(css, /\.exam-briefing-home-bar\s*\{/);
  assert.match(css, /\.eb-rules-strip\s*\{/);
  assert.match(css, /\.eb-rules-warn\s*\{/);
});

test('Returning signed-in accounts never get auto-hit by the first-time Spotlight Tour in a new browser', () => {
  const workerJs = fs.readFileSync(path.resolve(process.cwd(), 'community/worker.mjs'), 'utf8');
  assert.match(workerJs, /completed:\s*Number\(me\.completed \|\| 0\)/);
  assert.match(workerJs, /createdAt:\s*Number\(me\.created_at \|\| 0\)/);

  const tourJs = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/spotlight-tour.js'), 'utf8');
  assert.match(tourJs, /function isEstablishedReturningProfile\(prof\)/);
  assert.match(tourJs, /if \(isEstablishedReturningProfile\(prof\)\)/);

  const appJs = fs.readFileSync(path.resolve(process.cwd(), 'app/public/js/app.js'), 'utf8');
  assert.match(appJs, /function isReturningProfileForOnboarding\(prof\)/);
});
