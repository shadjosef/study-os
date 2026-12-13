#!/usr/bin/env node
// Admin CLI: Inspect non-built-in / foreign-school courses in Study-OS D1,
// compare against community_reference_sheets, and pull official public syllabus
// reading lists & ISBN-13s via Sikt Open Leganto / BI Talis (`community/pensum.mjs`).
//
// Usage:
//   node tools/foreign_course_queue.mjs
//   node tools/foreign_course_queue.mjs --school UiA
//   node tools/foreign_course_queue.mjs --json

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handlePublicPensum } from '../community/pensum.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const COMMUNITY_DIR = path.join(REPO_ROOT, 'community');
const BUILTIN_COURSES_DIR = path.join(REPO_ROOT, 'site-pack', 'static-data', 'courses');

const SCHOOL_TO_INST = Object.freeze({
  'bi': '8241',
  'bi oslo': '8241',
  'bi norwegian business school': '8241',
  'ntnu': '1150',
  'uio': '1110',
  'uib': '1120',
  'uia': '1171',
  'nhh': '1240',
  'oslomet': '1175',
  'uit': '1130',
});

function parseArgs(argv) {
  const out = { json: false, school: '', skipPensum: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--skip-pensum') out.skipPensum = true;
    else if (a === '--school' && argv[i + 1]) out.school = argv[++i];
  }
  return out;
}

function loadBuiltInCodes() {
  const codes = new Set();
  if (!fs.existsSync(BUILTIN_COURSES_DIR)) return codes;
  for (const fname of fs.readdirSync(BUILTIN_COURSES_DIR)) {
    if (!fname.endsWith('.json')) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(BUILTIN_COURSES_DIR, fname), 'utf8'));
      const rawCode = String(data?.courseCode || data?.code || '').replace(/\s+/g, '').toUpperCase();
      if (rawCode) codes.add(rawCode);
      for (const alias of Array.isArray(data?.aliases) ? data.aliases : []) {
        const clean = String(alias || '').replace(/\s+/g, '').toUpperCase();
        if (clean) codes.add(clean);
      }
    } catch {}
  }
  return codes;
}

function queryD1(sql) {
  const stdout = execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'study-os-community', '--remote', '--json', '--command', sql],
    { cwd: COMMUNITY_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const parsed = JSON.parse(stdout);
  return parsed?.[0]?.results || [];
}

function resolveInstCode(school) {
  const key = String(school || '').trim().toLowerCase();
  if (Object.hasOwn(SCHOOL_TO_INST, key)) return SCHOOL_TO_INST[key];
  for (const [k, v] of Object.entries(SCHOOL_TO_INST)) {
    if (key.includes(k)) return v;
  }
  return '';
}

async function fetchOfficialPensum(inst, code) {
  if (!inst || !code) return { ok: false, books: [], note: '' };
  const req = new Request(`https://studyos.internal/books/pensum?inst=${encodeURIComponent(inst)}&code=${encodeURIComponent(code)}`);
  const reply = (data, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
  try {
    const res = await handlePublicPensum({ request: req, url: new URL(req.url), env: {}, reply });
    const data = await res.json();
    const books = data?.current?.books || data?.terms?.[0]?.books || [];
    return {
      ok: Boolean(data?.ok),
      term: data?.current?.label || data?.terms?.[0]?.label || '',
      note: data?.note || '',
      books: books.map((b) => ({
        title: String(b.title || '').trim(),
        author: String(b.author || '').trim(),
        isbn: String(b.isbn || '').trim(),
        required: Boolean(b.required),
      })),
    };
  } catch (err) {
    return { ok: false, books: [], note: String(err?.message || err) };
  }
}

async function main() {
  const args = parseArgs(process.argv);
  const builtInCodes = loadBuiltInCodes();

  const courses = queryD1(`
    SELECT cc.course_key, cc.code, cc.title, cc.school, cc.verified,
           cc.contributor_count, cc.sync_count, cc.last_seen_at,
           length(cc.topics_json) AS topics_len,
           crs.status AS sheet_status,
           crs.model_label AS sheet_model,
           crs.source_synced_at AS sheet_source_synced_at,
           crs.updated_at AS sheet_updated_at,
           length(crs.markdown) AS sheet_md_len
    FROM community_courses cc
    LEFT JOIN community_reference_sheets crs ON crs.course_key = cc.course_key
    WHERE trim(cc.code) != ''
    ORDER BY cc.contributor_count DESC, cc.last_seen_at DESC
    LIMIT 100;
  `);

  const schoolNeedle = args.school.trim().toLowerCase();
  const queue = [];

  for (const row of courses) {
    const cleanCode = String(row.code || '').replace(/\s+/g, '').toUpperCase();
    const isBuiltIn = builtInCodes.has(cleanCode);
    if (isBuiltIn) continue;
    if (schoolNeedle && !String(row.school || '').toLowerCase().includes(schoolNeedle)) continue;

    const inst = resolveInstCode(row.school);
    const pensum = args.skipPensum
      ? { ok: false, books: [], note: 'skipped' }
      : await fetchOfficialPensum(inst, cleanCode);

    const hasSheet = Boolean(row.sheet_md_len && Number(row.sheet_md_len) > 0);
    const isFlagship = /gemini\s*(3\.1|4)|neon/i.test(String(row.sheet_model || ''));
    const priority = (!hasSheet ? 100 : !isFlagship ? 60 : 20)
      + Number(row.contributor_count || 0) * 10
      + (pensum.books.some((b) => b.isbn) ? 15 : 0);

    queue.push({
      courseKey: row.course_key,
      school: row.school || 'Unknown',
      instCode: inst,
      code: row.code,
      title: row.title,
      contributors: Number(row.contributor_count || 0),
      courseVerified: Boolean(row.verified),
      sheetStatus: row.sheet_status || 'missing',
      sheetModel: row.sheet_model || '',
      sheetBytes: Number(row.sheet_md_len || 0),
      sheetNeedsFlagshipUpgrade: !hasSheet || !isFlagship,
      hasPracticeBank: false,
      priority,
      pensumTerm: pensum.term || '',
      books: pensum.books,
    });
  }

  queue.sort((a, b) => b.priority - a.priority || a.courseKey.localeCompare(b.courseKey));

  if (args.json) {
    console.log(JSON.stringify({ generatedAt: new Date().toISOString(), count: queue.length, queue }, null, 2));
    return;
  }

  console.log(`Study-OS Foreign / Non-Built-In Course Queue (${queue.length} courses)\n`);
  for (const item of queue) {
    const sheetInfo = item.sheetBytes > 0
      ? `${item.sheetStatus} (${Math.round(item.sheetBytes / 1024)} KB · ${item.sheetModel || 'legacy'})`
      : 'MISSING';
    console.log(`• [${item.school}] ${item.code} — ${item.title}`);
    console.log(`  Contributors: ${item.contributors} | Sheet: ${sheetInfo} | Practice Bank: none | Flagship Upgrade: ${item.sheetNeedsFlagshipUpgrade ? 'YES' : 'done'}`);
    if (item.books.length) {
      for (const b of item.books) {
        const tag = b.required ? 'REQUIRED' : 'recommended';
        console.log(`    - (${tag}) ${b.title}${b.author ? ` — ${b.author}` : ''}${b.isbn ? ` | ISBN-13: ${b.isbn}` : ' | ISBN: n/a'}`);
      }
    } else {
      console.log('    - Official pensum: none listed on Leganto/Talis (slides/compendium only)');
    }
  }
}

main().catch((err) => {
  console.error(err?.stack || String(err));
  process.exit(1);
});
