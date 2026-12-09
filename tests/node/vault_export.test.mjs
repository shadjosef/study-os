import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import os from 'node:os';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const vaultExport = require(path.join(ROOT, 'app', 'public', 'js', 'vault-export.js'));

test('buildVaultFiles creates AI-ready Markdown hierarchy, schedule, progress, and reference sheets', () => {
  const files = vaultExport.buildVaultFiles({
    boot: {
      catalog: [
        {
          courseId: 'ob-2537',
          canvasId: '2537',
          code: 'EXC 3460',
          title: 'Organizational Behavior and Leadership',
          semester: 'Autumn 2026',
          school: 'BI Oslo',
          questionCount: 267,
          examInfo: { date: '2026-12-14', format: '4h written digital exam' },
          topics: [{ title: 'Topic 1: Personality' }, { title: 'Topic 2: Motivation' }],
        },
      ],
      calendar: {
        blocks: [
          { start: '2026-12-10T09:00:00+01:00', courseCode: 'EXC 3460', summary: 'OB Mock Drill' },
        ],
      },
      progress: {
        records: {
          'ob-2537:Q1': { status: 'done', attempts: 1 },
          'ob-2537:Q2': { status: 'revisit', attempts: 2, lastAttemptAt: '2026-12-09T11:00:00Z' },
        },
      },
    },
    deadlines: [
      { courseCode: 'EXC 3460', title: 'Final Exam', dueAt: '2026-12-14 09:00', url: 'https://canvas.bi.no/courses/2537' },
    ],
    edThreads: [
      { courseCode: 'EXC 3460', title: 'Exam format Q', category: 'Exam', body: 'Is it open book?', staffAnswer: 'Closed book.' },
    ],
    examLogistics: [
      { courseCode: 'EXC 3460', examDate: '2026-12-14', timeRange: '09:00-13:00', room: 'B2-040', seat: '42', platform: 'WISEflow' },
    ],
    referenceSheets: [
      { id: 'exc3460-ob', code: 'EXC 3460', title: 'EXC 3460 OB Notes', markdown: '# EXC 3460\n\nBig Five OCEAN.' },
    ],
  });

  const byPath = new Map(files.map((f) => [f.path, f.data]));
  assert.ok(byPath.has('INDEX.md'));
  assert.ok(byPath.has('AGENTS.md'));
  assert.ok(byPath.has('vault-manifest.json'));
  assert.ok(byPath.has('schedule/upcoming.md'));
  assert.ok(byPath.has('schedule/schedule.json'));
  assert.ok(byPath.has('progress/study-summary.md'));
  assert.ok(byPath.has('reference-sheets/exc3460-ob.md'));

  const courseFolder = 'EXC3460-Organizational-Behavior-and-Leadership--2537';
  assert.ok(byPath.has(`courses/${courseFolder}/INDEX.md`));
  assert.ok(byPath.has(`courses/${courseFolder}/deadlines.md`));
  assert.ok(byPath.has(`courses/${courseFolder}/ed-discussion.md`));
  assert.ok(byPath.has(`courses/${courseFolder}/course.json`));

  assert.match(byPath.get('INDEX.md'), /EXC 3460/);
  assert.match(byPath.get('schedule/upcoming.md'), /B2-040/);
  assert.match(byPath.get('progress/study-summary.md'), /ob-2537:Q2/);
  assert.match(byPath.get(`courses/${courseFolder}/ed-discussion.md`), /Closed book/);
});

test('buildZipBytes creates a spec-compliant PKZIP archive readable by Python zipfile', () => {
  const entries = [
    { path: 'Study-OS-Vault/INDEX.md', data: '# Study-OS Vault\n\nÆØÅ Norwegian UTF-8 check.\n' },
    { path: 'Study-OS-Vault/AGENTS.md', data: vaultExport.AGENTS_MD },
    { path: 'Study-OS-Vault/courses/EXC3460/course.json', data: JSON.stringify({ code: 'EXC 3460' }) },
  ];
  const zipBytes = vaultExport.buildZipBytes(entries);
  assert.equal(zipBytes[0], 0x50); // 'P'
  assert.equal(zipBytes[1], 0x4b); // 'K'
  assert.equal(zipBytes[2], 0x03);
  assert.equal(zipBytes[3], 0x04);

  const tmpZip = path.join(os.tmpdir(), `study-os-vault-test-${Date.now()}.zip`);
  fs.writeFileSync(tmpZip, zipBytes);
  try {
    const out = execFileSync('python3', [
      '-c',
      'import json, sys, zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps({n: z.read(n).decode("utf-8") for n in z.namelist()}))',
      tmpZip,
    ], { encoding: 'utf8' });
    const parsed = JSON.parse(out);
    assert.equal(Object.keys(parsed).length, 3);
    assert.match(parsed['Study-OS-Vault/INDEX.md'], /ÆØÅ Norwegian UTF-8 check/);
    assert.equal(JSON.parse(parsed['Study-OS-Vault/courses/EXC3460/course.json']).code, 'EXC 3460');
  } finally {
    fs.rmSync(tmpZip, { force: true });
  }
});

test('SPA index.html and extension popup wire AI Vault Export & Auto-Mirror cleanly without emojis', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'app', 'public', 'index.html'), 'utf8');
  const lazyLoader = fs.readFileSync(path.join(ROOT, 'app', 'public', 'js', 'lazy-loader.js'), 'utf8');
  assert.match(indexHtml, /id="btn-ai-vault-export"/);
  assert.match(indexHtml, /src="\.\/js\/lazy-loader\.js"/);
  assert.match(lazyLoader, /makeProxy\('StudyVaultExport',\s*'vault-export\.js'/);

  const popupHtml = fs.readFileSync(path.join(ROOT, 'canvas-sync-extension', 'popup.html'), 'utf8');
  assert.match(popupHtml, /id="vault-mirror"/);
  assert.doesNotMatch(popupHtml, /[\u{1F300}-\u{1FAFF}]/u);
});
