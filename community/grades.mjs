// Anonymous, cryptographically unlinkable exam grade & course rating aggregation
// - Zero PII stored (no profile_id, no email, no IP, no nickname in course_grade_reports)
// - Deduplication uses HMAC-SHA-256(server_pepper, subject:inst:code:term) so students can
//   update their own grade (e.g. after klage på karakter) without double-counting or linkability
// - Enforces k-anonymity (min 5 reports per term before showing grade distribution;
//   min 3 reports before showing student difficulty/workload/relevance averages)

const encoder = new TextEncoder();
const INST_RE = /^[0-9]{3,6}$/;
const COURSE_CODE_RE = /^[A-ZÆØÅ0-9-]{2,20}$/;
const TERM_RE = /^20[2-3][0-9]-(?:H|V)$/;
const VALID_GRADES = new Set(['A', 'B', 'C', 'D', 'E', 'F', 'PASS', 'FAIL']);
const GRADE_POINTS = { A: 5, B: 4, C: 3, D: 2, E: 1, F: 0 };
const SEED_RE = /^[A-Za-z0-9_-]{16,96}$/;
const ALLOWED_STUDYOS_BUCKETS = new Set([0, 10, 50, 100]);

export const GRADE_K_THRESHOLD = 5;
export const RATING_K_THRESHOLD = 3;

function toHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacSha256Hex(pepper, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return toHex(new Uint8Array(sig));
}

export function normalizeCourseCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .slice(0, 20);
}

function cleanRating(val) {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isInteger(n) || n < 1 || n > 5) return NaN;
  return n;
}

function cleanScorePct(val) {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 100) return NaN;
  return Math.round(n * 10) / 10;
}

function cleanStudyOsBucket(val) {
  const n = Number(val || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (ALLOWED_STUDYOS_BUCKETS.has(n)) return n;
  if (n >= 100) return 100;
  if (n >= 50) return 50;
  if (n >= 10) return 10;
  return 0;
}

function letterFromAvg(avg) {
  if (avg >= 4.5) return 'A';
  if (avg >= 3.5) return 'B';
  if (avg >= 2.5) return 'C';
  if (avg >= 1.5) return 'D';
  if (avg >= 0.5) return 'E';
  return 'F';
}

async function loadCourseGradeStats(db, inst, courseCode) {
  const [gradeRowsRes, ratingRow] = await Promise.all([
    db.prepare(`
      SELECT term, grade, COUNT(*) AS cnt, AVG(score_pct) AS avg_score
      FROM course_grade_reports
      WHERE inst = ? AND course_code = ?
      GROUP BY term, grade
      ORDER BY term DESC
    `).bind(inst, courseCode).all(),
    db.prepare(`
      SELECT
        COUNT(*) AS total_reports,
        COUNT(difficulty) AS diff_n,
        AVG(difficulty) AS avg_diff,
        COUNT(workload) AS work_n,
        AVG(workload) AS avg_work,
        COUNT(relevance) AS rel_n,
        AVG(relevance) AS avg_rel
      FROM course_grade_reports
      WHERE inst = ? AND course_code = ?
    `).bind(inst, courseCode).first(),
  ]);

  const byTerm = new Map();
  for (const r of (gradeRowsRes.results || [])) {
    const term = String(r.term || '');
    const grade = String(r.grade || '');
    const cnt = Number(r.cnt || 0);
    if (!term || !cnt) continue;
    if (!byTerm.has(term)) {
      byTerm.set(term, { term, total: 0, afTotal: 0, failCount: 0, weightedSum: 0, grades: { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, PASS: 0, FAIL: 0 }, scoreSum: 0, scoreCount: 0 });
    }
    const bucket = byTerm.get(term);
    bucket.total += cnt;
    if (grade in bucket.grades) bucket.grades[grade] += cnt;
    if (grade in GRADE_POINTS) {
      bucket.afTotal += cnt;
      bucket.weightedSum += GRADE_POINTS[grade] * cnt;
      if (grade === 'F') bucket.failCount += cnt;
    } else if (grade === 'FAIL') {
      bucket.failCount += cnt;
    }
    if (r.avg_score !== null && r.avg_score !== undefined && Number.isFinite(Number(r.avg_score))) {
      bucket.scoreSum += Number(r.avg_score) * cnt;
      bucket.scoreCount += cnt;
    }
  }

  const terms = [...byTerm.values()]
    .sort((a, b) => b.term.localeCompare(a.term))
    .map((t) => {
      if (t.total < GRADE_K_THRESHOLD) {
        return {
          term: t.term,
          total: t.total,
          unlocked: false,
          needed: GRADE_K_THRESHOLD - t.total,
        };
      }
      const avg = t.afTotal > 0 ? Math.round((t.weightedSum / t.afTotal) * 100) / 100 : null;
      const failPct = t.total > 0 ? Math.round((t.failCount / t.total) * 1000) / 10 : 0;
      return {
        term: t.term,
        total: t.total,
        unlocked: true,
        avg,
        grade: avg !== null ? letterFromAvg(avg) : 'B/IB',
        failPct,
        avgScorePct: t.scoreCount >= GRADE_K_THRESHOLD ? Math.round((t.scoreSum / t.scoreCount) * 10) / 10 : null,
        dist: t.afTotal >= t.total / 2
          ? { A: t.grades.A, B: t.grades.B, C: t.grades.C, D: t.grades.D, E: t.grades.E, F: t.grades.F }
          : { PASS: t.grades.PASS, FAIL: t.grades.FAIL },
      };
    });

  const diffN = Number(ratingRow?.diff_n || 0);
  const workN = Number(ratingRow?.work_n || 0);
  const relN = Number(ratingRow?.rel_n || 0);
  const ratingMax = Math.max(diffN, workN, relN);
  const ratings = ratingMax >= RATING_K_THRESHOLD
    ? {
        unlocked: true,
        count: ratingMax,
        difficulty: diffN >= RATING_K_THRESHOLD ? Math.round(Number(ratingRow.avg_diff) * 10) / 10 : null,
        workload: workN >= RATING_K_THRESHOLD ? Math.round(Number(ratingRow.avg_work) * 10) / 10 : null,
        relevance: relN >= RATING_K_THRESHOLD ? Math.round(Number(ratingRow.avg_rel) * 10) / 10 : null,
      }
    : {
        unlocked: false,
        count: ratingMax,
        needed: Math.max(0, RATING_K_THRESHOLD - ratingMax),
      };

  return {
    inst,
    courseCode,
    totalReports: Number(ratingRow?.total_reports || 0),
    kThreshold: GRADE_K_THRESHOLD,
    ratingThreshold: RATING_K_THRESHOLD,
    terms,
    ratings,
  };
}

export async function handlePublicGrades({ path, request, url, db, env, now, data, headers, digest, tokenPattern, reply }) {
  if (path === '/grades/course' && request.method === 'GET') {
    const inst = String(url.searchParams.get('inst') || '').trim();
    const courseCode = normalizeCourseCode(url.searchParams.get('code') || '');
    if (!INST_RE.test(inst) || !COURSE_CODE_RE.test(courseCode)) {
      return reply({ error: 'Provide a valid institution code and course code.' }, 400);
    }
    const stats = await loadCourseGradeStats(db, inst, courseCode);
    return Response.json(
      { ...stats, now },
      { status: 200, headers: { ...headers, 'Cache-Control': 'public, max-age=15' } }
    );
  }

  if (path === '/grades/summary' && request.method === 'GET') {
    const { results } = await db.prepare(`
      SELECT
        inst,
        course_code AS courseCode,
        COUNT(*) AS totalReports,
        COUNT(difficulty) AS diffN,
        AVG(difficulty) AS avgDiff,
        COUNT(workload) AS workN,
        AVG(workload) AS avgWork,
        COUNT(relevance) AS relN,
        AVG(relevance) AS avgRel
      FROM course_grade_reports
      GROUP BY inst, course_code
      HAVING COUNT(*) >= 1
      ORDER BY COUNT(*) DESC
      LIMIT 400
    `).all();

    const courses = {};
    for (const r of (results || [])) {
      const key = `${r.inst}:${r.courseCode}`;
      const diffN = Number(r.diffN || 0);
      const workN = Number(r.workN || 0);
      const relN = Number(r.relN || 0);
      courses[key] = {
        totalReports: Number(r.totalReports || 0),
        difficulty: diffN >= RATING_K_THRESHOLD ? Math.round(Number(r.avgDiff) * 10) / 10 : null,
        workload: workN >= RATING_K_THRESHOLD ? Math.round(Number(r.avgWork) * 10) / 10 : null,
        relevance: relN >= RATING_K_THRESHOLD ? Math.round(Number(r.avgRel) * 10) / 10 : null,
      };
    }
    return Response.json(
      { courses, kThreshold: GRADE_K_THRESHOLD, ratingThreshold: RATING_K_THRESHOLD, now },
      { status: 200, headers: { ...headers, 'Cache-Control': 'public, max-age=30' } }
    );
  }

  if (path === '/grades/report' && request.method === 'POST') {
    const inst = String(data?.inst || '').trim();
    const courseCode = normalizeCourseCode(data?.courseCode || data?.code || '');
    const term = String(data?.term || '').trim().toUpperCase();
    const grade = String(data?.grade || '').trim().toUpperCase();

    if (!INST_RE.test(inst)) {
      return reply({ error: 'Invalid institution code.' }, 400);
    }
    if (!COURSE_CODE_RE.test(courseCode)) {
      return reply({ error: 'Invalid course code.' }, 400);
    }
    if (!TERM_RE.test(term)) {
      return reply({ error: 'Select a valid exam term (e.g. 2026-H or 2026-V).' }, 400);
    }
    if (!VALID_GRADES.has(grade)) {
      return reply({ error: 'Select a valid grade (A–F or PASS/FAIL).' }, 400);
    }

    const scorePct = cleanScorePct(data?.scorePct);
    const difficulty = cleanRating(data?.difficulty);
    const workload = cleanRating(data?.workload);
    const relevance = cleanRating(data?.relevance);
    if (Number.isNaN(scorePct) || Number.isNaN(difficulty) || Number.isNaN(workload) || Number.isNaN(relevance)) {
      return reply({ error: 'Score must be 0–100 and ratings must be integers 1–5.' }, 400);
    }
    const studyosBucket = cleanStudyOsBucket(data?.studyosQuestions);

    // Derive an unlinkable subject key: signed-in profile ID if Bearer token valid,
    // otherwise browser-generated random clientSeed. Neither is ever stored in the DB.
    let subjectKey = '';
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (tokenPattern && tokenPattern.test(token)) {
      const tokenHash = await digest(token);
      let row = await db.prepare('SELECT id FROM profiles WHERE token_hash = ?').bind(tokenHash).first();
      if (!row) {
        row = await db.prepare(`
          SELECT profiles.id
          FROM profile_sessions
          JOIN profiles ON profiles.id = profile_sessions.profile_id
          WHERE profile_sessions.token_hash = ?
        `).bind(tokenHash).first();
      }
      if (row?.id) subjectKey = `acct:${row.id}`;
    }

    if (!subjectKey) {
      const seed = typeof data?.clientSeed === 'string' ? data.clientSeed.trim() : '';
      if (!SEED_RE.test(seed)) {
        return reply({ error: 'Missing anonymous session seed.' }, 400);
      }
      subjectKey = `anon:${seed}`;
    }

    const pepper = String(env?.GRADE_PEPPER || env?.JOIN_PROOF || 'study-os-anon-grades-pepper-v1');
    const dedupeHash = await hmacSha256Hex(pepper, `grade-v1:${subjectKey}:${inst}:${courseCode}:${term}`);

    await db.prepare(`
      INSERT INTO course_grade_reports(
        dedupe_hash, inst, course_code, term, grade, score_pct,
        difficulty, workload, relevance, studyos_bucket, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(dedupe_hash) DO UPDATE SET
        grade = excluded.grade,
        score_pct = excluded.score_pct,
        difficulty = COALESCE(excluded.difficulty, course_grade_reports.difficulty),
        workload = COALESCE(excluded.workload, course_grade_reports.workload),
        relevance = COALESCE(excluded.relevance, course_grade_reports.relevance),
        studyos_bucket = MAX(course_grade_reports.studyos_bucket, excluded.studyos_bucket),
        updated_at = excluded.updated_at
    `).bind(
      dedupeHash, inst, courseCode, term, grade, scorePct,
      difficulty, workload, relevance, studyosBucket, now
    ).run();

    const stats = await loadCourseGradeStats(db, inst, courseCode);
    return reply({
      ok: true,
      anonymized: true,
      term,
      grade,
      stats,
    }, 201);
  }

  return reply({ error: 'Method not allowed.' }, 405);
}
