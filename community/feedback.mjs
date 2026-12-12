// User Feedback & In-Exercise Bug Reports (stored in Cloudflare D1)

const ALLOWED_CATEGORIES = new Set(['idea', 'bug', 'course', 'prompt', 'other']);
const ID_RE = /^[0-9a-f-]{36}$/;
const SCREENSHOT_RE = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]{16,420000}$/;
export const MAX_FEEDBACK_SHOTS = 4;
export const MAX_FEEDBACK_SHOTS_TOTAL_CHARS = 860_000;

function parseStoredScreenshots(raw) {
  const txt = String(raw || '').trim();
  if (!txt) return [];
  if (txt.startsWith('[')) {
    try {
      const arr = JSON.parse(txt);
      if (Array.isArray(arr)) {
        return arr.filter((s) => typeof s === 'string' && SCREENSHOT_RE.test(s)).slice(0, MAX_FEEDBACK_SHOTS);
      }
    } catch {}
    return [];
  }
  return SCREENSHOT_RE.test(txt) ? [txt] : [];
}

function cleanText(raw, maxLen) {
  return String(raw || '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanMeta(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '';
  const picked = {};
  const fields = [
    ['courseId', 64],
    ['courseCode', 32],
    ['collectionId', 64],
    ['questionId', 120],
    ['questionTitle', 120],
    ['questionIndex', 24],
    ['kind', 24],
    ['topicId', 32],
    ['mode', 24],
    ['examStyle', 24],
    ['retryMode', 16],
    ['questionStatus', 24],
    ['attemptCount', 12],
    ['revealed', 12],
    ['readerTab', 24],
    ['splitRatio', 24],
    ['pdfSource', 120],
    ['pdfPage', 16],
    ['pdfZoom', 16],
    ['contextCardOpen', 12],
    ['aiModel', 64],
    ['aiFallback', 120],
    ['aiThinking', 24],
    ['aiByok', 24],
    ['padPaired', 24],
    ['hostMode', 24],
    ['lang', 16],
    ['clientTime', 40],
    ['timezone', 48],
    ['url', 160],
    ['viewport', 24],
    ['theme', 16],
    ['lastError', 240],
  ];
  for (const [k, max] of fields) {
    if (raw[k] != null && String(raw[k]).trim()) {
      picked[k] = cleanText(raw[k], max);
    }
  }
  if (!Object.keys(picked).length) return '';
  let serialized = JSON.stringify(picked);
  if (serialized.length > 2600) {
    const keys = Object.keys(picked);
    while (keys.length && serialized.length > 2600) {
      delete picked[keys.pop()];
      serialized = JSON.stringify(picked);
    }
  }
  return Object.keys(picked).length ? serialized : '';
}

export async function handleFeedback({ request, path, db, me, isAdmin, now, data, reply }) {
  if (path === '/feedback' && request.method === 'GET') {
    if (isAdmin) {
      // A routine inbox check should not need to download 80 reports'
      // worth of screenshots. Keep the existing web client's default shape.
      const params = new URL(request.url).searchParams;
      const compact = params.get('attachments') === 'none';
      const status = params.get('status');
      const id = params.get('id');
      if (id !== null && !ID_RE.test(id)) return reply({ error: 'Invalid feedback id.' }, 400);
      if (status !== null && !['open', 'done'].includes(status)) return reply({ error: 'Invalid status.' }, 400);
      const { results } = await db.prepare(`
        SELECT id, profile_id AS profileId, nickname, category, message,
               page_context AS pageContext,
               CASE WHEN ? = 1 THEN NULL ELSE screenshot_data END AS screenshotData,
               CASE WHEN screenshot_data != '' THEN 1 ELSE 0 END AS hasScreenshot,
               meta_json AS metaJson, status, created_at AS createdAt
        FROM user_feedback
        WHERE (? IS NULL OR status = ?) AND (? IS NULL OR id = ?)
        ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, created_at DESC, id DESC
        LIMIT 80
      `).bind(compact ? 1 : 0, status, status, id, id).all();
      const items = (results || []).map((row) => {
        let meta = null;
        if (row.metaJson) {
          try { meta = JSON.parse(row.metaJson); } catch {}
        }
        const shots = parseStoredScreenshots(row.screenshotData);
        return {
          id: row.id,
          profileId: row.profileId,
          nickname: row.nickname,
          category: row.category,
          message: row.message,
          pageContext: row.pageContext || '',
          ...(compact ? { hasScreenshot: Boolean(row.hasScreenshot) } : { screenshotData: shots[0] || '', screenshots: shots }),
          meta,
          status: row.status,
          createdAt: row.createdAt,
        };
      });
      return reply({ isAdmin: true, items });
    }
    const { results } = await db.prepare(`
      SELECT id, category, message, page_context AS pageContext,
             CASE WHEN screenshot_data != '' THEN 1 ELSE 0 END AS hasScreenshot,
             status, created_at AS createdAt
      FROM user_feedback
      WHERE profile_id = ?
      ORDER BY created_at DESC
      LIMIT 20
    `).bind(me.id).all();
    return reply({ isAdmin: false, items: results || [] });
  }

  if (path === '/feedback' && request.method === 'POST') {
    const rawCat = String(data?.category || '');
    const category = rawCat === 'prompt'
      ? (isAdmin ? 'prompt' : 'idea')
      : (ALLOWED_CATEGORIES.has(rawCat) ? rawCat : 'idea');
    const message = cleanText(data?.message, 1500);
    const pageContext = cleanText(data?.page, 160);
    const rawShots = [];
    if (Array.isArray(data?.screenshots)) {
      const cleanedShots = data.screenshots
        .filter((s) => typeof s === 'string' && s.trim())
        .map((s) => s.trim());
      if (cleanedShots.length > MAX_FEEDBACK_SHOTS) {
        return reply({ error: `Attach up to ${MAX_FEEDBACK_SHOTS} screenshots per report.` }, 400);
      }
      rawShots.push(...cleanedShots);
    }
    if (!rawShots.length && typeof data?.screenshot === 'string' && data.screenshot.trim()) {
      rawShots.push(data.screenshot.trim());
    }
    const validShots = [];
    let totalShotChars = 0;
    for (const s of rawShots) {
      if (!SCREENSHOT_RE.test(s)) {
        return reply({ error: 'Each screenshot must be a PNG, JPEG, or WebP image under 300 KB.' }, 400);
      }
      if (totalShotChars + s.length > MAX_FEEDBACK_SHOTS_TOTAL_CHARS) {
        return reply({ error: 'Combined screenshots exceed the ~650 KB total cap across up to 4 images.' }, 400);
      }
      totalShotChars += s.length;
      validShots.push(s);
    }
    const screenshot = validShots.length === 0
      ? ''
      : validShots.length === 1
      ? validShots[0]
      : JSON.stringify(validShots);
    const metaJson = cleanMeta(data?.meta);
    if (message.length < (validShots.length ? 2 : 4)) {
      return reply({ error: 'Write a short note so we know what to fix.' }, 400);
    }

    // Gentle spam guard: max 10 reports per hour per non-admin user
    if (!isAdmin) {
      const recent = await db.prepare(
        'SELECT COUNT(*) AS n FROM user_feedback WHERE profile_id = ? AND created_at > ?'
      ).bind(me.id, now - 3_600_000).first();
      if (Number(recent?.n || 0) >= 10) {
        return reply({ error: 'You have sent several reports this hour. Try again a little later.' }, 429);
      }
    }

    const id = crypto.randomUUID();
    await db.prepare(`
      INSERT INTO user_feedback(id, profile_id, nickname, category, message, page_context, screenshot_data, meta_json, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
    `).bind(id, me.id, me.nickname || 'Student', category, message, pageContext, screenshot, metaJson, now).run();

    return reply({
      ok: true,
      item: {
        id,
        category,
        message,
        hasScreenshot: validShots.length > 0,
        screenshotCount: validShots.length,
        status: 'open',
        createdAt: now,
      },
    }, 201);
  }

  if (path === '/admin/feedback' && request.method === 'POST') {
    if (!isAdmin) return reply({ error: 'Admin access required.' }, 403);
    const id = String(data?.id || '').trim();
    const action = String(data?.action || '').trim();
    if (!ID_RE.test(id)) return reply({ error: 'Invalid feedback id.' }, 400);

    if (action === 'delete') {
      await db.prepare('DELETE FROM user_feedback WHERE id = ?').bind(id).run();
      return reply({ ok: true });
    }
    if (action === 'done' || action === 'open') {
      await db.prepare('UPDATE user_feedback SET status = ? WHERE id = ?').bind(action, id).run();
      return reply({ ok: true });
    }
    return reply({ error: 'Unknown feedback action.' }, 400);
  }

  return reply({ error: 'Method not allowed.' }, 405);
}
