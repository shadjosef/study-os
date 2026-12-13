#!/usr/bin/env node
/**
 * Study-OS Course Factory CLI (for Gemini 4 Neon Extra High)
 *
 * Streamlines turning ANY newly synced Norwegian/international university course into a
 * verified Reference Sheet & Practice Bank with minimal context window overhead:
 *
 * Commands:
 *   node tools/course_factory.mjs inbox [--school UiA] [--json]
 *       Lists newly synced courses, sync deltas, official Sikt Leganto / BI Talis textbook
 *       ISBN-13s, student-uploaded PDFs, AND checks your local Study-OS-Vault/Books/ folder
 *       so you know which textbooks you already have vs which ISBNs to drop in first.
 *
 *   node tools/course_factory.mjs pack <COURSE_CODE> [--out <file.md>]
 *       Builds a compact, token-optimized Context Pack for Gemini 4 Neon Extra High combining
 *       synced modules/exam links, official ISBNs, attached PDFs, and local textbook TOC.
 *
 *   node tools/course_factory.mjs publish-sheet <COURSE_CODE> <FILE.md> [--model "Gemini 4 Neon XHigh"]
 *       Validates markdown quality (H2/H3 structure, zero unparsed bold+italic traps),
 *       publishes directly to Study-OS D1 (`POST /admin/reference-sheets`), and marks
 *       synced `course_artifacts` covered via `POST /admin/lineage/mark-covered`.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handlePublicPensum } from '../community/pensum.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const COMMUNITY_DIR = path.join(REPO_ROOT, 'community');
const BUILTIN_COURSES_DIR = path.join(REPO_ROOT, 'site-pack', 'static-data', 'courses');
const API_BASE = process.env.STUDY_OS_API || 'https://shadjosef-study-os.shadjosef-study-os.workers.dev';
const ADMIN_TOKEN_PATH = path.join(os.homedir(), '.config', 'study-os', 'admin-token');
const DEFAULT_BOOKS_DIRS = [
  path.join(os.homedir(), 'Library', 'CloudStorage', 'OneDrive-BINorwegianBusinessSchool(BIEDU)', 'Study-OS-Vault', 'Books'),
  path.join(os.homedir(), 'Downloads'),
];

const SCHOOL_TO_INST = Object.freeze({
  bi: '8241',
  'bi oslo': '8241',
  'bi norwegian business school': '8241',
  'handelshøyskolen bi': '8241',
  ntnu: '1150',
  uio: '1110',
  uib: '1120',
  uia: '1171',
  nhh: '1240',
  oslomet: '1175',
  uit: '1130',
  usn: '1176',
  hvl: '0263',
  nmbu: '1173',
  uis: '1160',
  nord: '1174',
  kristiania: '8232',
});

function normCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
}

function resolveInst(school) {
  const key = String(school || '').trim().toLowerCase();
  if (!key) return '';
  if (Object.hasOwn(SCHOOL_TO_INST, key)) return SCHOOL_TO_INST[key];
  for (const [k, v] of Object.entries(SCHOOL_TO_INST)) {
    if (key.includes(k)) return v;
  }
  return '';
}

function readAdminToken() {
  if (process.env.STUDYOS_ADMIN_TOKEN) return process.env.STUDYOS_ADMIN_TOKEN.trim();
  if (fs.existsSync(ADMIN_TOKEN_PATH)) return fs.readFileSync(ADMIN_TOKEN_PATH, 'utf8').trim();
  return '';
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

function loadBuiltInCodes() {
  const codes = new Set();
  if (!fs.existsSync(BUILTIN_COURSES_DIR)) return codes;
  for (const fname of fs.readdirSync(BUILTIN_COURSES_DIR)) {
    if (!fname.endsWith('.json')) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(BUILTIN_COURSES_DIR, fname), 'utf8'));
      const rawCode = normCode(data?.courseCode || data?.code);
      if (rawCode) codes.add(rawCode);
      for (const alias of Array.isArray(data?.aliases) ? data.aliases : []) {
        const clean = normCode(alias);
        if (clean) codes.add(clean);
      }
    } catch {}
  }
  return codes;
}

function listLocalBookFiles() {
  const out = [];
  for (const dir of DEFAULT_BOOKS_DIRS) {
    if (!fs.existsSync(dir)) continue;
    try {
      for (const name of fs.readdirSync(dir)) {
        if (!/\.(pdf|epub)$/i.test(name)) continue;
        out.push({ name, fullPath: path.join(dir, name), lower: name.toLowerCase() });
      }
    } catch {}
  }
  return out;
}

function matchLocalBook(book, localFiles) {
  const isbn = String(book.isbn || '').replace(/[^0-9Xx]/g, '');
  const titleWords = String(book.title || '')
    .toLowerCase()
    .replace(/[^a-z0-9æøå\s]+/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);
  const authorLast = String(book.author || '').split(/[,&;]/)[0].trim().toLowerCase().split(/\s+/).pop() || '';
  for (const lf of localFiles) {
    if (isbn && isbn.length >= 10 && lf.lower.includes(isbn.toLowerCase())) return lf;
    const wordHits = titleWords.filter((w) => lf.lower.includes(w)).length;
    if (wordHits >= 2 && (!authorLast || authorLast.length < 4 || lf.lower.includes(authorLast))) return lf;
  }
  return null;
}

function extractPdfOutlinePreview(pdfPath) {
  try {
    const script = [
      'import sys',
      'from pypdf import PdfReader',
      'r = PdfReader(sys.argv[1])',
      'print(f"Pages: {len(r.pages)}")',
      'def walk(items, depth=0):',
      '  out = []',
      '  for it in items:',
      '    if isinstance(it, list): out.extend(walk(it, depth+1))',
      '    else:',
      '      t = getattr(it, "title", None) or (it.get("/Title") if isinstance(it, dict) else "")',
      '      if t: out.append(("  "*min(depth,2)) + "- " + str(t).strip())',
      '  return out',
      'try:',
      '  lines = walk(r.outline or [])[:60]',
      '  for l in lines: print(l)',
      'except Exception: pass',
    ].join('\n');
    return execFileSync('python3', ['-c', script, pdfPath], { encoding: 'utf8', timeout: 8000 }).trim();
  } catch {
    return '';
  }
}

async function fetchPensum(inst, code) {
  if (!inst || !code) return { ok: false, term: '', books: [], note: '' };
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
    return { ok: false, term: '', books: [], note: String(err?.message || err) };
  }
}

function loadCourseRows() {
  const courses = queryD1(`
    SELECT c.course_key, c.code, c.title, c.school, c.contributor_count, c.sync_count,
           c.first_seen_at, c.last_seen_at, c.last_changed_at, c.topics_json, c.exam_links_json, c.syllabus_url,
           s.status AS sheet_status, s.model_label AS sheet_model, s.updated_at AS sheet_updated_at,
           length(s.markdown) AS sheet_bytes
    FROM community_courses c
    LEFT JOIN community_reference_sheets s ON s.course_key = c.course_key
    WHERE c.status <> 'rejected' AND trim(c.code) <> ''
    ORDER BY c.contributor_count DESC, c.last_seen_at DESC
    LIMIT 120;
  `);
  const mats = queryD1(`
    SELECT course_code, title, size_bytes, created_at
    FROM user_materials
    WHERE complete = 1 AND trim(course_code) <> ''
    ORDER BY created_at DESC LIMIT 300;
  `);
  const matsByCode = new Map();
  for (const m of mats) {
    const k = normCode(m.course_code);
    if (!k) continue;
    const arr = matsByCode.get(k) || [];
    arr.push(m);
    matsByCode.set(k, arr);
  }
  return { courses, matsByCode };
}

async function cmdInbox(args) {
  const builtIn = loadBuiltInCodes();
  const localBooks = listLocalBookFiles();
  const { courses, matsByCode } = loadCourseRows();
  const schoolFilter = (args.school || '').toLowerCase();
  const queue = [];

  for (const r of courses) {
    const clean = normCode(r.code);
    if (!args.includeBuiltin && builtIn.has(clean)) continue;
    if (schoolFilter && !String(r.school || '').toLowerCase().includes(schoolFilter)) continue;

    const inst = resolveInst(r.school);
    const pensum = args.skipPensum ? { ok: false, term: '', books: [] } : await fetchPensum(inst, clean);
    const matchedBooks = pensum.books.map((b) => {
      const localHit = matchLocalBook(b, localBooks);
      return { ...b, localPdf: localHit ? localHit.fullPath : '' };
    });
    const cloudMats = matsByCode.get(clean) || [];
    const hasSheet = Number(r.sheet_bytes || 0) > 0;
    const isFlagship = /gemini\s*(3\.1|4)|neon/i.test(String(r.sheet_model || ''));
    const hasLocalOrCloudPdf = cloudMats.length > 0 || matchedBooks.some((b) => b.localPdf);
    const stage = !hasSheet
      ? (hasLocalOrCloudPdf ? 'book_ready' : 'needs_isbn_check')
      : (!isFlagship ? 'needs_flagship_upgrade' : 'fresh');
    queue.push({
      courseKey: r.course_key,
      code: r.code,
      title: r.title,
      school: r.school || 'Unknown',
      instCode: inst,
      contributors: Number(r.contributor_count || 0),
      sheetStatus: r.sheet_status || 'missing',
      sheetModel: r.sheet_model || '',
      sheetKb: Math.round(Number(r.sheet_bytes || 0) / 1024),
      stage,
      cloudMaterials: cloudMats.map((m) => m.title),
      books: matchedBooks,
    });
  }

  if (args.json) {
    console.log(JSON.stringify({ generatedAt: new Date().toISOString(), count: queue.length, queue }, null, 2));
    return;
  }

  console.log(`Study-OS Course Factory Inbox (${queue.length} synced non-built-in courses)\n`);
  for (const item of queue) {
    console.log(`• [${item.school}] ${item.code} — ${item.title} (${item.stage})`);
    console.log(`  Students: ${item.contributors} | Sheet: ${item.sheetStatus}${item.sheetKb ? ` (${item.sheetKb} KB · ${item.sheetModel || 'legacy'})` : ''} | Cloud PDFs: ${item.cloudMaterials.length}`);
    if (item.cloudMaterials.length) {
      console.log(`    Cloud uploads: ${item.cloudMaterials.slice(0, 4).join(', ')}`);
    }
    if (item.books.length) {
      for (const b of item.books) {
        console.log(`    - [${b.required ? 'REQUIRED' : 'rec'}] ${b.title}${b.isbn ? ` | ISBN: ${b.isbn}` : ''}${b.localPdf ? ` | LOCAL PDF: ${path.basename(b.localPdf)}` : ' | drop PDF needed'}`);
      }
    } else {
      console.log('    - Official pensum: none on Leganto/Talis (slides/compendium only)');
    }
  }
}

async function cmdPack(codeArg, args) {
  const target = normCode(codeArg);
  if (!target) throw new Error('Usage: node tools/course_factory.mjs pack <COURSE_CODE> [--out path.md]');
  const localBooks = listLocalBookFiles();
  const { courses, matsByCode } = loadCourseRows();
  const row = courses.find((r) => normCode(r.code) === target || normCode(r.course_key).endsWith(target));
  if (!row) throw new Error(`Course "${codeArg}" not found in D1 community_courses.`);

  const inst = resolveInst(row.school);
  const pensum = await fetchPensum(inst, normCode(row.code));
  let topics = [];
  let examLinks = [];
  try { topics = JSON.parse(row.topics_json || '[]'); } catch {}
  try { examLinks = JSON.parse(row.exam_links_json || '[]'); } catch {}
  const cloudMats = matsByCode.get(normCode(row.code)) || [];

  const bookLines = [];
  const outlineBlocks = [];
  for (const b of pensum.books) {
    const localHit = matchLocalBook(b, localBooks);
    bookLines.push(`- [${b.required ? 'REQUIRED' : 'recommended'}] **${b.title}**${b.author ? ` — ${b.author}` : ''}${b.isbn ? ` | ISBN-13: \`${b.isbn}\`` : ''}${localHit ? ` | Local PDF: \`${localHit.fullPath}\`` : ''}`);
    if (localHit && localHit.fullPath.toLowerCase().endsWith('.pdf')) {
      const tocPreview = extractPdfOutlinePreview(localHit.fullPath);
      if (tocPreview) {
        outlineBlocks.push(`### Local Book TOC · ${path.basename(localHit.fullPath)}\n\`\`\`\n${tocPreview}\n\`\`\``);
      }
    }
  }

  const md = [
    `# Gemini 4 Neon Extra High — Study-OS Course Context Pack`,
    ``,
    `- **Course:** ${row.code} — ${row.title}`,
    `- **Course Key:** \`${row.course_key}\``,
    `- **Institution:** ${row.school || 'Unknown'}${inst ? ` (DBH ${inst})` : ''}`,
    `- **Contributors:** ${row.contributor_count || 1} | **Current Sheet:** ${row.sheet_status || 'missing'}${row.sheet_model ? ` (${row.sheet_model})` : ''}`,
    `- **Syllabus URL:** ${row.syllabus_url || '(none)'}`,
    ``,
    `## 1. Official Reading List & Textbook ISBNs (${pensum.term || 'Latest'})`,
    ...(bookLines.length ? bookLines : ['- No textbook ISBNs listed on Sikt Leganto / BI Talis (course relies on slides/compendium).']),
    ``,
    `## 2. Synced Canvas / Portal Topics (${topics.length})`,
    ...(topics.length ? topics.map((t, i) => `${i + 1}. ${t}`) : ['- (no modules synced yet)']),
    ``,
    `## 3. Synced Past Exam & Syllabus Links (${examLinks.length})`,
    ...(examLinks.length ? examLinks.slice(0, 20).map((l) => `- ${typeof l === 'string' ? l : `${l.title || 'Link'}: ${l.url || ''}`}`) : ['- (none synced)']),
    ``,
    `## 4. Uploaded Student / Admin PDFs (${cloudMats.length})`,
    ...(cloudMats.length ? cloudMats.map((m) => `- ${m.title} (${Math.round((Number(m.size_bytes || 0)) / 1024)} KB)`) : ['- (none uploaded yet)']),
    ...(outlineBlocks.length ? ['', '## 5. Extracted Local Textbook Outlines', ...outlineBlocks] : []),
    ``,
    `## 6. Output Spec for Study-OS (Zero Hardcoding, Full Compatibility)`,
    `1. Write in the **course's native exam language** (Norwegian Bokmål/Nynorsk or English) with bilingual exam terms where helpful.`,
    `2. Use clean numbered \`## 1. Chapter Title\` and \`### 1.1 Subtopic Title\` headings so Study-OS **Needed** body-matching, **Map**, **Concept Bridges**, and **Cmd+F Search** work automatically.`,
    `3. Avoid CommonMark nested bold+italic punctuation traps (\`**...(*italic!*)**:\`); put italics outside bold or use clean \`— *note*\`.`,
    `4. Include **Look-Alike Traps** (\`> [!warning] Look-Alike Trap\`), core formulas/laws, and inline source citations (hidden cleanly behind Study-OS's \`Sources\` toggle).`,
    `5. Publish directly via: \`node tools/course_factory.mjs publish-sheet ${row.code} <sheet.md> --model "Gemini 4 Neon XHigh"\``,
    ``,
  ].join('\n');

  if (args.out) {
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
    fs.writeFileSync(args.out, md, 'utf8');
    console.log(`Wrote Gemini 4 Neon Context Pack -> ${args.out} (${md.length} chars)`);
  } else {
    console.log(md);
  }
}

export function validateReferenceMarkdown(markdown) {
  const text = String(markdown || '').trim();
  const errors = [];
  const warnings = [];
  if (text.length < 400) errors.push(`Markdown too short (${text.length} chars; expected >= 400).`);
  const h2Count = (text.match(/^##\s+.+/gm) || []).length;
  const h3Count = (text.match(/^###\s+.+/gm) || []).length;
  if (h2Count < 2) errors.push(`Expected at least 2 H2 chapters (found ${h2Count}).`);
  if (h3Count < 2) warnings.push(`Only ${h3Count} H3 subchapters found — adding H3s improves Needed-section precision.`);
  const nestedBold = text.match(/\*\*[^*\n]{2,140}\*[^*\n]{2,80}[!?.)]\*\)\*\*/g) || [];
  if (nestedBold.length) warnings.push(`Found ${nestedBold.length} nested bold+italic patterns (auto-handled by renderer, recommend simplifying).`);
  return { ok: errors.length === 0, errors, warnings, h2Count, h3Count, bytes: Buffer.byteLength(text, 'utf8') };
}

async function cmdPublishSheet(codeArg, fileArg, args) {
  const token = readAdminToken();
  if (!token) throw new Error('Missing admin token (~/.config/study-os/admin-token or STUDYOS_ADMIN_TOKEN).');
  if (!codeArg || !fileArg) throw new Error('Usage: node tools/course_factory.mjs publish-sheet <COURSE_CODE> <FILE.md> [--model "Gemini 4 Neon XHigh"]');
  const markdown = fs.readFileSync(fileArg, 'utf8');
  const check = validateReferenceMarkdown(markdown);
  if (!check.ok) throw new Error(`Validation failed:\n- ${check.errors.join('\n- ')}`);
  if (check.warnings.length) console.warn('Warnings:', check.warnings.join(' | '));

  const { courses } = loadCourseRows();
  const target = normCode(codeArg);
  const row = courses.find((r) => normCode(r.code) === target || normCode(r.course_key).endsWith(target));
  const courseKey = args.courseKey || row?.course_key || target;
  const code = args.code || row?.code || codeArg.toUpperCase();
  const title = args.title || row?.title || code;
  const school = args.school || row?.school || '';
  const modelLabel = args.model || 'Gemini 4 Neon XHigh';

  const res = await fetch(`${API_BASE}/admin/reference-sheets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      action: 'upsert',
      courseKey,
      code,
      title,
      school,
      markdown,
      status: 'verified',
      modelLabel,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Publish failed (${res.status}): ${body.error || JSON.stringify(body)}`);

  await fetch(`${API_BASE}/admin/lineage/mark-covered`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ courseKey, scope: 'sheet' }),
  }).catch(() => {});

  console.log(`Published verified sheet for ${code} (${courseKey}) · ${Math.round(check.bytes / 1024)} KB · ${check.h2Count} H2 / ${check.h3Count} H3 · ${modelLabel}`);
}

function parseCli(argv) {
  const cmd = argv[2] || 'inbox';
  const positional = [];
  const flags = {};
  for (let i = 3; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') flags.json = true;
    else if (a === '--skip-pensum') flags.skipPensum = true;
    else if (a === '--include-builtin') flags.includeBuiltin = true;
    else if (a.startsWith('--') && argv[i + 1]) {
      const k = a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      flags[k] = argv[++i];
    } else {
      positional.push(a);
    }
  }
  return { cmd, positional, flags };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { cmd, positional, flags } = parseCli(process.argv);
  const run = cmd === 'inbox'
    ? cmdInbox(flags)
    : cmd === 'pack'
    ? cmdPack(positional[0], flags)
    : cmd === 'publish-sheet'
    ? cmdPublishSheet(positional[0], positional[1], flags)
    : Promise.reject(new Error(`Unknown command "${cmd}". Use: inbox | pack <CODE> | publish-sheet <CODE> <FILE.md>`));
  run.catch((err) => {
    console.error(err?.message || String(err));
    process.exit(1);
  });
}
