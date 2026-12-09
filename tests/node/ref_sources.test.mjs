import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const refSources = require(path.join(ROOT, 'app', 'public', 'js', 'ref-sources.js'));

test('isSourceCitationText matches inline slide, textbook, and exam citations with zero false positives', () => {
  // True positives (should hide in Clean Reading Mode)
  const shouldHide = [
    'Nov 19 Mock Q10',
    'Lesson 1',
    'R&J Ch. 1 p. 46',
    'R&J Ch. 15 pp. 535–541 + Sample Exam Q10',
    'CORE Ch. 1.8 & Lectures 1–2',
    'Fall 2024 Part 2 Q1 & Spring 2025 Part 2 Q2',
    '2025 autumn, P6',
    'EMEA §8.5, printed p. 313',
    'Lecture 12 Slide 8',
    'Whiteboard 6, Lecture 7 Problem',
    'De Molli | R&J 19e Ch. 16 & Ch. 5',
    'Lesson 8 Q3',
    'Source: Robbins & Judge 19e, Chapter 12',
    'Kilde: Forelesning 4 lysbilde 12',
  ];
  for (const s of shouldHide) {
    assert.equal(refSources.isSourceCitationText(s), true, `Expected citation match for: ${s}`);
  }

  // True negatives (must stay visible — definitions, math, exam rules, examples)
  const mustKeep = [
    'data',
    'absenteeism, lateness, turnover',
    'core job output quality and quantity',
    'MBWA',
    'Q2-Q1',
    'BI EBA 2904 Core Focus',
    'Spring 2027 Starter Reference',
    'Oslo, Autumn 2026',
    'Autumn EBA 11805 3h midterm counts 40%; both exams must be passed',
    'just as it did historically across 20th-century OECD countries in Spring 2024 Exam Part 3',
    'e.g., higher electricity price increases demand for solar panels, Fall 2025 Q8',
    'https://www.dr-eriksen.no/teaching/EBA1180/Exams/EBA11805-2026-05.pdf',
    'permitted aids: BI-approved calculator + pen & blank scratch paper',
    '"02/10/2026", "%d/%m/%Y"',
  ];
  for (const s of mustKeep) {
    assert.equal(refSources.isSourceCitationText(s), false, `Expected non-citation keep for: ${s}`);
  }
});

test('all Reference Reader views wire ref-sources.js and Clean Reading Mode CSS', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'app', 'public', 'index.html'), 'utf8');
  assert.match(indexHtml, /src="\.\/js\/ref-sources\.js"/);
  assert.match(indexHtml, /id="ref-drawer-sources-btn"/);

  const appJs = fs.readFileSync(path.join(ROOT, 'app', 'public', 'js', 'app.js'), 'utf8');
  assert.match(appJs, /id="ref-sources-btn"/);
  assert.match(appJs, /StudyRefSources\?\.attach/);

  const runnerJs = fs.readFileSync(path.join(ROOT, 'app', 'public', 'js', 'runner.js'), 'utf8');
  assert.match(runnerJs, /id="btn-inline-ref-sources"/);

  const css = fs.readFileSync(path.join(ROOT, 'app', 'public', 'styles.css'), 'utf8');
  assert.match(css, /\.obs-prose \.ref-src-cite\s*\{\s*display:\s*none;/);
  assert.match(css, /html\.ref-show-sources \.obs-prose \.ref-src-cite\s*\{/);
});
