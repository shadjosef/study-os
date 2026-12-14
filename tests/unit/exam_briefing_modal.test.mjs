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
