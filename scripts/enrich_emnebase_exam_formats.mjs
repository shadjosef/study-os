#!/usr/bin/env node
/**
 * Enriches app/public/emnebase.json with real official university exam formats &
 * percentage weightings using Study-OS's own verified allowlisted parsers in
 * community/exam_format.mjs (NTNU 1150, UiO 1110, UiB 1120, OsloMet 1175, UiA 1171,
 * plus BI Oslo verified seeds).
 *
 * Safe, resumable, and bounded concurrency (zero guessed/fabricated formats).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchExamFormat } from '../community/exam_format.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.resolve(__dirname, '../app/public/emnebase.json');
const LIVE_INSTS = new Set(['1150', '1120', '1110', '1175', '1171', '8241']);
const CONCURRENCY = Number(process.env.CONCURRENCY || 14);
const OVERWRITE = process.env.OVERWRITE === '1';

function compactExamFormat(res) {
  if (!res || res.ok !== true || !res.shortLabel) return null;
  const out = {
    shortLabel: res.shortLabel,
    primaryType: res.primaryType || 'school',
    isHomeExam: Boolean(res.isHomeExam),
  };
  if (Number.isFinite(res.homeExamPct) && res.homeExamPct > 0) out.homeExamPct = res.homeExamPct;
  if (res.duration) out.duration = res.duration;
  if (res.aids) out.aids = res.aids;
  if (Array.isArray(res.parts) && res.parts.length) out.parts = res.parts;
  if (res.summary) out.summary = res.summary;
  if (res.officialUrl) out.officialUrl = res.officialUrl;
  if (res.source) out.source = res.source;
  return out;
}

async function main() {
  const raw = await fs.readFile(DATA_PATH, 'utf8');
  const payload = JSON.parse(raw);
  const courses = Array.isArray(payload.courses) ? payload.courses : [];

  const targets = courses.filter((c) => {
    if (!LIVE_INSTS.has(String(c.inst))) return false;
    if (!OVERWRITE && c.examFormat && c.examFormat.shortLabel) return false;
    return true;
  });

  console.log(`Loaded ${courses.length} courses. Enriching ${targets.length} live-supported courses (concurrency=${CONCURRENCY})...`);

  const stats = { ok: 0, miss: 0, err: 0, byInst: {} };
  let idx = 0;
  const startedAt = Date.now();

  async function worker() {
    while (idx < targets.length) {
      const i = idx++;
      const c = targets[i];
      const inst = String(c.inst);
      stats.byInst[inst] ||= { ok: 0, miss: 0 };
      try {
        const res = await fetchExamFormat(inst, c.code, { bypassEdgeCache: true });
        const compact = compactExamFormat(res);
        if (compact) {
          c.examFormat = compact;
          stats.ok++;
          stats.byInst[inst].ok++;
        } else {
          stats.miss++;
          stats.byInst[inst].miss++;
        }
      } catch {
        stats.err++;
        stats.byInst[inst].miss++;
      }
      const done = stats.ok + stats.miss + stats.err;
      if (done % 100 === 0 || done === targets.length) {
        const sec = ((Date.now() - startedAt) / 1000).toFixed(1);
        console.log(`Progress ${done}/${targets.length} (${sec}s) — enriched: ${stats.ok}, miss: ${stats.miss}, err: ${stats.err}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  const totalWithFmt = courses.filter((c) => c.examFormat && c.examFormat.shortLabel).length;
  payload.examFormatEnrichedAt = new Date().toISOString();
  payload.examFormatCount = totalWithFmt;

  const tmpPath = `${DATA_PATH}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(payload), 'utf8');
  await fs.rename(tmpPath, DATA_PATH);

  console.log('DONE! Total courses with official examFormat:', totalWithFmt, '/', courses.length);
  console.log('Breakdown:', JSON.stringify(stats.byInst, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
