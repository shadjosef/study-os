import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const parser = require('../app/public/js/exam-pdf-parser.js');

test('parseExamPdfPages extracts Norwegian exam metadata, strips headers/footers, and computes par times', () => {
  const pages = [
    {
      page: 1,
      text: [
        'Universitetet i Agder - Eksamen BED-100 Høst 2024',
        'Varighet: 4 timer · Hjelpemidler: Godkjent kalkulator',
        'Oppgave 1 (30%)',
        'Bedriften Nordlys AS har følgende balanse og resultatregnskap for 2024.',
        'a) Beregn egenkapitalandel og likviditetsgrad 1.',
        'b) Diskuter avskrivning og varelager etter FIFO.',
        'Side 1 av 3',
      ].join('\n'),
    },
    {
      page: 2,
      text: [
        'Universitetet i Agder - Eksamen BED-100 Høst 2024',
        'Oppgave 2 (40%)',
        'Vurder et investeringsprosjekt med nåverdi (NPV) og internrente (IRR).',
        'a) Beregn prosjektets NPV ved 8 % diskonteringsrente.',
        'b) Finn annuiteten for kontantstrømmen.',
        'c) Diskuter følsomhet i WACC.',
        'Side 2 av 3',
      ].join('\n'),
    },
    {
      page: 3,
      text: [
        'Universitetet i Agder - Eksamen BED-100 Høst 2024',
        'Oppgave 3 (30%)',
        'Analyser dekningsbidrag, bidragskalkyle og nullpunkt for produktlinjen.',
        'Side 3 av 3',
      ].join('\n'),
    },
  ];

  const res = parser.parseExamPdfPages(pages, { fileName: 'BED-100_Host_2024.pdf', school: 'UiA' });

  assert.equal(res.meta.language, 'nb');
  assert.equal(res.meta.courseCode, 'BED-100');
  assert.equal(res.meta.durationMin, 240);
  assert.match(res.meta.semester, /Høst 2024/i);
  assert.equal(res.questions.length, 3);

  // Running headers/footers must be stripped from question text
  for (const q of res.questions) {
    assert.ok(!/Side \d+ av 3/.test(q.promptMarkdown), 'page footer should be stripped');
    assert.ok(!/Universitetet i Agder - Eksamen BED-100/.test(q.promptMarkdown), 'running header should be stripped');
  }

  // Par-time proportional to 30% / 40% / 30% of 240 min -> 72 / 96 / 72
  assert.equal(res.questions[0].weightPct, 30);
  assert.equal(res.questions[0].estMin, 72);
  assert.equal(res.questions[1].weightPct, 40);
  assert.equal(res.questions[1].estMin, 96);
  assert.equal(res.questions[1].difficulty, 3);
  assert.equal(res.questions[2].estMin, 72);
});

test('parseExamPdfPages detects MCQ options and pairSolutionPdfPages extracts answer keys', () => {
  const examPages = [
    {
      page: 1,
      text: [
        'ECON 2200 Spring 2025 · 3 hours · Multiple Choice Exam',
        'Question 1',
        'In a Cournot duopoly equilibrium, what happens to market output compared to monopoly?',
        'A) Output decreases and price increases',
        'B) Output increases and price decreases',
        'C) Output stays identical to monopoly',
        'D) Deadweight loss becomes zero',
        '',
        'Question 2',
        'Which policy directly shifts the IS curve to the right in an open economy?',
        'A) Contractionary monetary policy',
        'B) Higher lump-sum taxes',
        'C) Expansionary fiscal policy (higher government spending)',
        'D) Lower autonomous investment',
      ].join('\n'),
    },
  ];

  const parsed = parser.parseExamPdfPages(examPages, { fileName: 'ECON2200_Spring_2025.pdf' });
  assert.equal(parsed.meta.language, 'en');
  assert.equal(parsed.meta.durationMin, 180);
  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].kind, 'mcq');
  assert.equal(parsed.questions[0].options.length, 4);
  assert.equal(parsed.questions[0].answerUnverified, true);
  assert.equal(parsed.questions[1].kind, 'mcq');

  const solutionPages = [
    {
      page: 1,
      text: [
        'Solution Key ECON 2200 Spring 2025',
        'Question 1',
        'Correct answer: B. Strategic competition raises aggregate output above monopoly.',
        '',
        'Question 2',
        'Correct answer: C. Government spending expands aggregate demand at every interest rate.',
      ].join('\n'),
    },
  ];

  const paired = parser.pairSolutionPdfPages(parsed.questions, solutionPages);
  assert.equal(paired.matchedCount, 2);
  assert.equal(paired.questions[0].answerIndex, 1);
  assert.equal(paired.questions[0].answerUnverified, false);
  assert.match(paired.questions[0].solutionMarkdown, /Strategic competition/);
  assert.equal(paired.questions[1].answerIndex, 2);
  assert.equal(paired.questions[1].answerUnverified, false);
});

test('extractCopyrightSafeBlueprint strips 100% of verbatim question and solution text', () => {
  const sentinelPrompt = 'UNIQUE_COPYRIGHTED_SENTINEL_PROMPT_XYZ987';
  const sentinelSolution = 'UNIQUE_COPYRIGHTED_SENTINEL_SOLUTION_QWE654';
  const parsed = parser.parseExamPdfPages([
    {
      page: 1,
      text: [
        'TMA4100 Høst 2024 · 4 timer',
        `Oppgave 1 (50%)\n${sentinelPrompt}\nDeriver funksjonen og finn stasjonære punkter.`,
        `Oppgave 2 (50%)\nBeregn det bestemte integralet ved delvis integrasjon.`,
      ].join('\n'),
    },
  ]);
  parsed.questions[0].solutionMarkdown = sentinelSolution;

  const bp = parser.extractCopyrightSafeBlueprint(parsed, { courseCode: 'TMA4100', school: 'NTNU' });
  assert.ok(bp, 'blueprint should be generated');
  assert.equal(bp.schemaVersion, 1);
  assert.equal(bp.courseCode, 'TMA4100');
  assert.equal(bp.school, 'NTNU');
  assert.equal(bp.durationMin, 240);
  assert.equal(bp.questionCount, 2);
  assert.equal(bp.mcqPct, 0);
  assert.equal(bp.writtenPct, 100);
  assert.ok(Array.isArray(bp.topics) && bp.topics.length >= 2);

  const serialized = JSON.stringify(bp);
  assert.ok(!serialized.includes(sentinelPrompt), 'verbatim prompt must NEVER appear in blueprint');
  assert.ok(!serialized.includes(sentinelSolution), 'verbatim solution must NEVER appear in blueprint');
});
