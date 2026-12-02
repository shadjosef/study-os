import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import worker from '../../community/worker.mjs';
import {
  cleanExamBlueprint,
  mergeExamBlueprints,
  ensureCommunityCourseColumns,
} from '../../community/courses.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const SCHEMA_SQL = await fs.readFile(path.join(REPO_ROOT, 'community/schema.sql'), 'utf8');

const ALLOWED_ORIGIN = 'https://studyos.no';
const WORKER_URL = 'https://study-os-community.example.workers.dev';

async function sha256Hex(str) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function createSqliteD1(schemaSql = SCHEMA_SQL) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schemaSql);

  function wrapStatement(sql, bound = []) {
    return {
      _sql: sql,
      _bound: bound,
      bind(...args) {
        return wrapStatement(sql, args);
      },
      async first() {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...bound);
        return row === undefined ? null : { ...row };
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const rows = stmt.all(...bound).map((r) => ({ ...r }));
        return { results: rows };
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const res = stmt.run(...bound);
        return { meta: { changes: Number(res?.changes || 0) } };
      },
    };
  }

  return {
    sqlite,
    prepare(sql) {
      return wrapStatement(sql, []);
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) {
        if (/^\s*SELECT\b/i.test(s._sql)) out.push(await s.all());
        else out.push(await s.run());
      }
      return out;
    },
  };
}

function makeEnv(db) {
  return {
    DB: db,
    WEB_ORIGIN: ALLOWED_ORIGIN,
  };
}

test('cleanExamBlueprint strictly strips non-structural verbatim fields', () => {
  const dirty = {
    schemaVersion: 1,
    examFormat: 'Skoleeksamen 4t',
    durationMin: 240,
    language: 'nb',
    semester: 'Høst 2024',
    questionCount: 4,
    mcqPct: 25,
    writtenPct: 75,
    promptMarkdown: 'SECRET VERBATIM EXAM TEXT MUST BE DROPPED',
    solutionMarkdown: 'SECRET VERBATIM SOLUTION MUST BE DROPPED',
    questions: [{ prompt: 'SHOULD NOT SURVIVE' }],
    topics: [
      { name: 'Finansregnskap & årsregnskap', weightPct: 50, rawText: 'DROP ME' },
      { name: 'Finansmatematikk & nåverdi', weightPct: 50 },
    ],
  };

  const cleaned = cleanExamBlueprint(dirty);
  assert.ok(cleaned);
  assert.equal(cleaned.durationMin, 240);
  assert.equal(cleaned.mcqPct, 25);
  assert.equal(cleaned.writtenPct, 75);
  assert.deepEqual(cleaned.semesters, ['Høst 2024']);
  assert.equal(cleaned.topics.length, 2);

  const rawJson = JSON.stringify(cleaned);
  assert.ok(!rawJson.includes('SECRET VERBATIM'));
  assert.ok(!rawJson.includes('SHOULD NOT SURVIVE'));
  assert.ok(!rawJson.includes('DROP ME'));
  assert.ok(!('questions' in cleaned));
  assert.ok(!('promptMarkdown' in cleaned));
});

test('mergeExamBlueprints computes multi-semester consensus weights and examHits', () => {
  const first = mergeExamBlueprints(null, {
    durationMin: 180,
    language: 'nb',
    semester: 'Høst 2024',
    questionCount: 4,
    mcqPct: 20,
    topics: [
      { name: 'Derivasjon & optimalisering', weightPct: 60 },
      { name: 'Finansmatematikk & nåverdi', weightPct: 40 },
    ],
  }, 1_700_000_000_000);

  assert.equal(first.sampleCount, 1);

  const merged = mergeExamBlueprints(first, {
    durationMin: 240,
    language: 'nb',
    semester: 'Vår 2025',
    questionCount: 6,
    mcqPct: 40,
    topics: [
      { name: 'Derivasjon & optimalisering', weightPct: 40 },
      { name: 'Integrasjon & differensialligninger', weightPct: 60 },
    ],
  }, 1_700_000_100_000);

  assert.equal(merged.sampleCount, 2);
  assert.equal(merged.durationMin, 210);
  assert.equal(merged.questionCount, 5);
  assert.equal(merged.mcqPct, 30);
  assert.equal(merged.writtenPct, 70);
  assert.deepEqual(merged.semesters, ['Høst 2024', 'Vår 2025']);

  // Recurring topic should rank #1 with examHits === 2 and averaged weight (60+40)/2 = 50%
  assert.equal(merged.topics[0].name, 'Derivasjon & optimalisering');
  assert.equal(merged.topics[0].examHits, 2);
  assert.equal(merged.topics[0].weightPct, 50);
});

test('Worker POST /courses/blueprint enforces auth, stores consensus blueprint, and exposes it on GET /courses', async () => {
  const db = createSqliteD1();
  await ensureCommunityCourseColumns(db);
  const env = makeEnv(db);
  const ctx = { waitUntil() {} };

  // 1. Unauthenticated request must fail with 401
  const unauthed = await worker.fetch(new Request(`${WORKER_URL}/courses/blueprint`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      school: 'UiA',
      code: 'BED-100',
      blueprint: { durationMin: 240, topics: [{ name: 'Finansregnskap', weightPct: 100 }] },
    }),
  }), env, ctx);
  assert.equal(unauthed.status, 401);

  // Create a valid authenticated profile session (soc1_ + 64 hex chars)
  const rawToken = 'soc1_' + 'a'.repeat(64);
  const tokenHash = await sha256Hex(rawToken);
  await db.prepare(
    `INSERT INTO profiles (id, token_hash, nickname, school, major, canvas_origin, tos_accepted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).bind('mem-bp-1', tokenHash, 'testerbp', 'UiA', 'ØkAd', 'https://uia.instructure.com', Date.now()).run();

  // 2. First blueprint submission creates/updates community course
  const res1 = await worker.fetch(new Request(`${WORKER_URL}/courses/blueprint`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${rawToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      school: 'UiA',
      code: 'BED-100',
      title: 'Bedriftsøkonomi',
      blueprint: {
        durationMin: 240,
        language: 'nb',
        semester: 'Høst 2024',
        questionCount: 4,
        mcqPct: 0,
        promptMarkdown: 'MUST_BE_STRIPPED_BY_SERVER',
        topics: [
          { name: 'Finansregnskap & årsregnskap', weightPct: 60 },
          { name: 'Finansmatematikk & nåverdi', weightPct: 40 },
        ],
      },
    }),
  }), env, ctx);
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.ok, true);
  assert.equal(body1.code, 'BED100');
  assert.equal(body1.examBlueprint.sampleCount, 1);
  assert.ok(!JSON.stringify(body1).includes('MUST_BE_STRIPPED_BY_SERVER'));

  // 3. Second blueprint submission merges consensus to sampleCount: 2
  const res2 = await worker.fetch(new Request(`${WORKER_URL}/courses/blueprint`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      Authorization: `Bearer ${rawToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      school: 'UiA',
      code: 'BED-100',
      title: 'Bedriftsøkonomi',
      blueprint: {
        durationMin: 240,
        language: 'nb',
        semester: 'Vår 2025',
        questionCount: 4,
        mcqPct: 20,
        topics: [
          { name: 'Finansregnskap & årsregnskap', weightPct: 50 },
          { name: 'Finansiering, kostnad & lønnsomhet', weightPct: 50 },
        ],
      },
    }),
  }), env, ctx);
  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assert.equal(body2.examBlueprint.sampleCount, 2);
  assert.equal(body2.examBlueprint.topics[0].name, 'Finansregnskap & årsregnskap');
  assert.equal(body2.examBlueprint.topics[0].examHits, 2);

  // 4. GET /courses exposes examBlueprint publicly for future students
  const listRes = await worker.fetch(new Request(`${WORKER_URL}/courses`, {
    method: 'GET',
    headers: { Origin: ALLOWED_ORIGIN },
  }), env, ctx);
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  const bedCourse = listBody.courses.find((c) => c.code === 'BED100');
  assert.ok(bedCourse, 'BED100 should appear in GET /courses');
  assert.ok(bedCourse.examBlueprint, 'examBlueprint must be exposed on GET /courses');
  assert.equal(bedCourse.examBlueprint.sampleCount, 2);
  assert.equal(bedCourse.examBlueprint.topics[0].examHits, 2);
});
