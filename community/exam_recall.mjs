// Collective Post-Exam Reconstruction Board (stored in EU Cloudflare D1)
// Allows students (signed-in or anonymous) to submit remembered questions, numbers,
// subparts, and clarifications right after an exam so future cohorts get a full worked set.

const ALLOWED_EXAMS = new Set(['exc3430-2026-fall']);
const ALLOWED_SLOTS = new Set([
  'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10', 'Q11', 'Q12',
  'MCQ', 'GENERAL',
]);
const ID_RE = /^[0-9a-f-]{36}$/;

function cleanText(raw, maxLen) {
  return String(raw || '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanAuthor(raw) {
  const s = cleanText(raw, 24).replace(/\s+/g, ' ');
  return s.length >= 2 ? s : 'Anonymous';
}

export async function handlePublicExamRecall({ request, url, db, now, data, headers, digest, tokenPattern, reply }) {
  if (request.method === 'GET') {
    const examKey = String(url.searchParams.get('exam') || 'exc3430-2026-fall').trim();
    if (!ALLOWED_EXAMS.has(examKey)) {
      return reply({ error: 'Unknown exam campaign.' }, 404);
    }
    const { results } = await db.prepare(`
      SELECT id, slot, author, note, created_at AS createdAt
      FROM exam_recall_entries
      WHERE exam_key = ? AND status = 'visible'
      ORDER BY created_at DESC
      LIMIT 200
    `).bind(examKey).all();

    const entries = results || [];
    const slotCounts = {};
    for (const row of entries) {
      slotCounts[row.slot] = (slotCounts[row.slot] || 0) + 1;
    }
    return Response.json(
      {
        examKey,
        totalEntries: entries.length,
        slotCounts,
        entries,
        now,
      },
      { status: 200, headers: { ...headers, 'Cache-Control': 'public, max-age=10' } }
    );
  }

  if (request.method === 'POST') {
    const examKey = String(data?.examKey || 'exc3430-2026-fall').trim();
    if (!ALLOWED_EXAMS.has(examKey)) {
      return reply({ error: 'Unknown exam campaign.' }, 400);
    }
    const slot = String(data?.slot || '').trim().toUpperCase();
    if (!ALLOWED_SLOTS.has(slot)) {
      return reply({ error: 'Select a valid question slot (Q1–Q12, MCQ, or General).' }, 400);
    }
    const note = cleanText(data?.note, 2000);
    if (note.length < 4) {
      return reply({ error: 'Please share a few more details (at least 4 characters).' }, 400);
    }

    // Optional profile attribution if a valid Bearer token is sent
    let profileId = '';
    let author = cleanAuthor(data?.author);
    const anon = Boolean(data?.anonymous);
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (tokenPattern && tokenPattern.test(token)) {
      const tokenHash = await digest(token);
      let row = await db.prepare('SELECT id, nickname FROM profiles WHERE token_hash = ?').bind(tokenHash).first();
      if (!row) {
        row = await db.prepare(`
          SELECT profiles.id, profiles.nickname
          FROM profile_sessions
          JOIN profiles ON profiles.id = profile_sessions.profile_id
          WHERE profile_sessions.token_hash = ?
        `).bind(tokenHash).first();
      }
      if (row) {
        profileId = row.id;
        if (!anon && (!data?.author || !String(data.author).trim())) {
          author = cleanAuthor(row.nickname);
        }
      }
    }
    if (anon) author = 'Anonymous';

    // Rate-limit signed-in students per profile (20/hr) and anonymous bursts per hashed IP (40/hr for campus Wi-Fi NAT)
    const rawIp = (request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown').split(',')[0].trim();
    const ipHash = await digest(`exam-recall:${rawIp}`);
    if (profileId) {
      const recentProfile = await db.prepare(
        'SELECT COUNT(*) AS n FROM exam_recall_entries WHERE profile_id = ? AND created_at > ?'
      ).bind(profileId, now - 3_600_000).first();
      if (Number(recentProfile?.n || 0) >= 20) {
        return reply({ error: 'You have submitted several notes this hour — thank you! Try again later.' }, 429);
      }
    } else {
      const recent = await db.prepare(
        'SELECT COUNT(*) AS n FROM exam_recall_entries WHERE ip_hash = ? AND created_at > ?'
      ).bind(ipHash, now - 3_600_000).first();
      if (Number(recent?.n || 0) >= 40) {
        return reply({ error: 'Lots of submissions from this network right now — sign in or try again shortly.' }, 429);
      }
    }

    // Prevent accidental double-click duplicates within 10 minutes
    const dup = await db.prepare(
      'SELECT id, slot, author, note, created_at AS createdAt FROM exam_recall_entries WHERE exam_key = ? AND slot = ? AND note = ? AND created_at > ? LIMIT 1'
    ).bind(examKey, slot, note, now - 600_000).first();
    if (dup) {
      return reply({ ok: true, duplicate: true, entry: dup }, 200);
    }

    const id = crypto.randomUUID();
    await db.prepare(`
      INSERT INTO exam_recall_entries(id, exam_key, slot, author, profile_id, note, ip_hash, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'visible', ?)
    `).bind(id, examKey, slot, author, profileId, note, ipHash, now).run();

    return reply({
      ok: true,
      entry: { id, slot, author, note, createdAt: now },
    }, 201);
  }

  return reply({ error: 'Method not allowed.' }, 405);
}

export async function handleAdminExamRecall({ request, db, isAdmin, data, reply }) {
  if (!isAdmin) return reply({ error: 'Admin access required.' }, 403);
  if (request.method === 'GET') {
    const { results } = await db.prepare(`
      SELECT id, exam_key AS examKey, slot, author, profile_id AS profileId, note, status, created_at AS createdAt
      FROM exam_recall_entries
      ORDER BY created_at DESC
      LIMIT 300
    `).all();
    return reply({ items: results || [] });
  }
  if (request.method === 'POST') {
    const id = String(data?.id || '').trim();
    const action = String(data?.action || '').trim();
    if (!ID_RE.test(id)) return reply({ error: 'Invalid entry id.' }, 400);
    if (action === 'delete') {
      await db.prepare('DELETE FROM exam_recall_entries WHERE id = ?').bind(id).run();
      return reply({ ok: true });
    }
    if (action === 'hide' || action === 'show') {
      const nextStatus = action === 'hide' ? 'hidden' : 'visible';
      await db.prepare('UPDATE exam_recall_entries SET status = ? WHERE id = ?').bind(nextStatus, id).run();
      return reply({ ok: true, status: nextStatus });
    }
    return reply({ error: 'Unknown action.' }, 400);
  }
  return reply({ error: 'Method not allowed.' }, 405);
}
