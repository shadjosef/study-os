/**
 * First-party, cookie-free web usage, pre-exam spike & cohort retention warehouse for Study-OS (EU D1).
 *
 * Privacy & Retention Architecture:
 * - Zero cookies, zero localStorage tracking IDs, zero stored IP addresses or emails.
 * - Same-day uniqueness uses SHA-256(osloDay | dailySalt | ip | uaBucket).slice(0, 24).
 * - `dailySalt` rotates every Europe/Oslo day and previous days' salts are deleted,
 *   making hashes cryptographically unlinkable across days and irreversible to any IP.
 * - Raw daily visitor hashes (`web_daily_visitors`) expire after 90 Oslo days and raw hourly
 *   visitor hashes (`web_hourly_visitors`) expire after 30 Oslo days — ONLY AFTER rolling up
 *   into permanent, strictly anonymous aggregate tables (`web_daily_archive`, `web_hourly_metrics`,
 *   `web_hourly_courses`, `web_daily_events`, `question_telemetry_agg`) which are NEVER pruned!
 * - Strictly disabled for localhost / Desktop Edition anonymous web beacons (Desktop Edition
 *   authenticated sync & presence still log into `profile_daily_activity` with `desktop` surface).
 */

const ALLOWED_EVENTS = new Set([
  'page_view',
  'tab_view',
  'course_open',
  'notes_open',
  'run_start',
  'run_exit',
  'question_attempt',
  'run_complete',
  'solution_reveal',
  'box_check',
  'hint_open',
  'feature_use',
  'link_land',
  'active_sec',
  'client_error',
  'auth_open',
  'signup',
  'desktop_download',
  'copy_question',
  'cwv',
  // High-signal product & spike events
  'search_intent',
  'pad_event',
  'tour_event',
  'exam_paper',
  'share_action',
  'ai_event',
]);

const BOT_UA_RE = /bot\b|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|discordbot|headlesschrome|lighthouse|pagespeed|curl\/|wget\/|python-requests|go-http-client|uptime|pingdom|datadog/i;
const COUNTRY_RE = /^[A-Z]{2}$/;
const COURSE_ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const QID_RE = /^[a-z0-9][a-z0-9_.:-]{0,63}$/i;

const osloDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Oslo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const osloHourFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Oslo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

const encoder = new TextEncoder();
const toHex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

let cachedSaltDay = '';
let cachedSaltVal = '';
let warehouseSchemaReady = false;
let lastPeakCheckMs = 0;

export function formatOsloDay(ms = Date.now()) {
  try {
    return osloDateFmt.format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function formatOsloDayHour(ms = Date.now()) {
  try {
    const parts = osloHourFmt.formatToParts(new Date(ms));
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    const dayOslo = `${map.year}-${map.month}-${map.day}`;
    const rawHour = Number(map.hour);
    const hourOslo = Number.isFinite(rawHour) ? ((rawHour % 24) + 24) % 24 : 0;
    return { dayOslo, hourOslo };
  } catch {
    const d = new Date(ms);
    return { dayOslo: d.toISOString().slice(0, 10), hourOslo: d.getUTCHours() };
  }
}

export function osloDayOffset(daysAgo, now = Date.now()) {
  return formatOsloDay(now - daysAgo * 86_400_000);
}

export function normalizePathDim(raw) {
  if (typeof raw !== 'string') return '/';
  let s = raw.trim().split('?')[0].split('#')[0];
  if (!s) return '/';
  if (!s.startsWith('/')) s = '/' + s;
  s = s.replace(/\/{2,}/g, '/').replace(/[^A-Za-z0-9/_.-]/g, '').slice(0, 80);
  if (s === '/index.html') return '/';
  return s || '/';
}

export function normalizeDim(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().replace(/[^a-z0-9/:._-]/g, '').slice(0, 64);
}

export function normalizeCourseId(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  return COURSE_ID_RE.test(cleaned) ? cleaned : '';
}

export function normalizeQuestionId(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 64);
  return QID_RE.test(cleaned) ? cleaned : '';
}

export function normalizeClientSurface(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'desktop' || s === 'mobile' || s === 'tablet' || s === 'web' || s === 'pad') return s;
  return 'web';
}

export function normalizeReferrerHost(raw, selfHost = 'studyos.no') {
  if (typeof raw !== 'string') return 'direct';
  const trimmed = raw.trim();
  if (!trimmed) return 'direct';
  try {
    const u = trimmed.includes('://') ? new URL(trimmed) : new URL('https://' + trimmed);
    const host = (u.hostname || '').toLowerCase().replace(/^www\./, '');
    if (!host || host === selfHost || host.endsWith('.' + selfHost) || host === 'localhost' || host === '127.0.0.1') {
      return 'direct';
    }
    return host.replace(/[^a-z0-9.-]/g, '').slice(0, 64) || 'direct';
  } catch {
    return 'direct';
  }
}

export function detectDeviceClass(ua, widthHint) {
  const s = String(ua || '');
  if (/ipad|tablet|playbook|silk/i.test(s) || (/android/i.test(s) && !/mobile/i.test(s))) return 'tablet';
  if (/mobi|iphone|ipod|android|phone/i.test(s)) return 'mobile';
  const w = Number(widthHint);
  if (Number.isFinite(w) && w > 0) {
    if (w < 640) return 'mobile';
    if (w < 1024) return 'tablet';
  }
  return 'desktop';
}

function uaFamilyBucket(ua) {
  const s = String(ua || '');
  const browser = /edg\//i.test(s) ? 'edge'
    : /vivaldi/i.test(s) ? 'vivaldi'
    : /opr\/|opera/i.test(s) ? 'opera'
    : /firefox|fxios/i.test(s) ? 'firefox'
    : /chrome|crios/i.test(s) ? 'chrome'
    : /safari/i.test(s) ? 'safari'
    : 'other';
  const os = /iphone|ipad|ipod/i.test(s) ? 'ios'
    : /android/i.test(s) ? 'android'
    : /mac os x|macintosh/i.test(s) ? 'mac'
    : /windows/i.test(s) ? 'win'
    : /linux/i.test(s) ? 'linux'
    : 'other';
  return `${browser}:${os}`;
}

export async function ensureSpikeWarehouseTables(db) {
  if (warehouseSchemaReady || !db) return;
  try {
    const ddl = [
      `CREATE TABLE IF NOT EXISTS web_daily_archive (
        day_oslo TEXT PRIMARY KEY,
        anon INTEGER NOT NULL DEFAULT 0,
        authed INTEGER NOT NULL DEFAULT 0,
        total INTEGER NOT NULL DEFAULT 0,
        started_run INTEGER NOT NULL DEFAULT 0,
        attempted INTEGER NOT NULL DEFAULT 0,
        opened_auth INTEGER NOT NULL DEFAULT 0,
        signed_up INTEGER NOT NULL DEFAULT 0,
        read_notes INTEGER NOT NULL DEFAULT 0,
        active_sec INTEGER NOT NULL DEFAULT 0,
        total_events INTEGER NOT NULL DEFAULT 0,
        desktop_visitors INTEGER NOT NULL DEFAULT 0,
        mobile_visitors INTEGER NOT NULL DEFAULT 0,
        tablet_visitors INTEGER NOT NULL DEFAULT 0,
        peak_concurrent INTEGER NOT NULL DEFAULT 0,
        peak_working INTEGER NOT NULL DEFAULT 0,
        ai_prompts INTEGER NOT NULL DEFAULT 0,
        new_profiles INTEGER NOT NULL DEFAULT 0,
        dau_authed INTEGER NOT NULL DEFAULT 0,
        top_courses_json TEXT NOT NULL DEFAULT '[]',
        top_referrers_json TEXT NOT NULL DEFAULT '[]',
        countries_json TEXT NOT NULL DEFAULT '[]',
        updated_at INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS web_hourly_metrics (
        day_oslo TEXT NOT NULL,
        hour_oslo INTEGER NOT NULL,
        unique_visitors INTEGER NOT NULL DEFAULT 0,
        anon_visitors INTEGER NOT NULL DEFAULT 0,
        authed_visitors INTEGER NOT NULL DEFAULT 0,
        requests INTEGER NOT NULL DEFAULT 0,
        page_views INTEGER NOT NULL DEFAULT 0,
        runs_started INTEGER NOT NULL DEFAULT 0,
        runs_completed INTEGER NOT NULL DEFAULT 0,
        questions_attempted INTEGER NOT NULL DEFAULT 0,
        questions_pass INTEGER NOT NULL DEFAULT 0,
        questions_miss INTEGER NOT NULL DEFAULT 0,
        hints_opened INTEGER NOT NULL DEFAULT 0,
        solution_reveals INTEGER NOT NULL DEFAULT 0,
        notes_opens INTEGER NOT NULL DEFAULT 0,
        signups INTEGER NOT NULL DEFAULT 0,
        auth_opens INTEGER NOT NULL DEFAULT 0,
        active_sec INTEGER NOT NULL DEFAULT 0,
        ai_prompts INTEGER NOT NULL DEFAULT 0,
        pad_events INTEGER NOT NULL DEFAULT 0,
        client_errors INTEGER NOT NULL DEFAULT 0,
        desktop_events INTEGER NOT NULL DEFAULT 0,
        mobile_events INTEGER NOT NULL DEFAULT 0,
        tablet_events INTEGER NOT NULL DEFAULT 0,
        peak_concurrent INTEGER NOT NULL DEFAULT 0,
        peak_working INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day_oslo, hour_oslo)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_web_hourly_metrics_day ON web_hourly_metrics(day_oslo DESC, hour_oslo DESC)`,
      `CREATE TABLE IF NOT EXISTS web_hourly_visitors (
        day_oslo TEXT NOT NULL,
        hour_oslo INTEGER NOT NULL,
        visitor_hash TEXT NOT NULL,
        auth_state TEXT NOT NULL DEFAULT 'anon',
        first_seen_at INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day_oslo, hour_oslo, visitor_hash)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_web_hourly_visitors_day ON web_hourly_visitors(day_oslo, hour_oslo)`,
      `CREATE TABLE IF NOT EXISTS web_hourly_courses (
        day_oslo TEXT NOT NULL,
        hour_oslo INTEGER NOT NULL,
        course_id TEXT NOT NULL,
        runs_started INTEGER NOT NULL DEFAULT 0,
        attempts INTEGER NOT NULL DEFAULT 0,
        pass_count INTEGER NOT NULL DEFAULT 0,
        miss_count INTEGER NOT NULL DEFAULT 0,
        notes_opens INTEGER NOT NULL DEFAULT 0,
        active_sec INTEGER NOT NULL DEFAULT 0,
        ai_prompts INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day_oslo, hour_oslo, course_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_web_hourly_courses_day ON web_hourly_courses(day_oslo DESC, hour_oslo DESC)`,
      `CREATE TABLE IF NOT EXISTS question_telemetry_agg (
        course_id TEXT NOT NULL,
        question_id TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        pass_count INTEGER NOT NULL DEFAULT 0,
        miss_count INTEGER NOT NULL DEFAULT 0,
        hints INTEGER NOT NULL DEFAULT 0,
        reveals INTEGER NOT NULL DEFAULT 0,
        total_active_sec INTEGER NOT NULL DEFAULT 0,
        last_seen_at INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (course_id, question_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_question_telemetry_course ON question_telemetry_agg(course_id, attempts DESC)`,
      `CREATE TABLE IF NOT EXISTS profile_daily_activity (
        day_oslo TEXT NOT NULL,
        profile_id TEXT NOT NULL,
        first_seen_at INTEGER NOT NULL DEFAULT 0,
        last_seen_at INTEGER NOT NULL DEFAULT 0,
        presence_pings INTEGER NOT NULL DEFAULT 0,
        sync_count INTEGER NOT NULL DEFAULT 0,
        ai_prompts INTEGER NOT NULL DEFAULT 0,
        study_minutes_snapshot INTEGER NOT NULL DEFAULT 0,
        completed_snapshot INTEGER NOT NULL DEFAULT 0,
        attempts_snapshot INTEGER NOT NULL DEFAULT 0,
        accuracy_snapshot INTEGER NOT NULL DEFAULT 0,
        surfaces_csv TEXT NOT NULL DEFAULT '',
        last_course TEXT NOT NULL DEFAULT '',
        last_activity TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (day_oslo, profile_id)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_profile_daily_activity_profile ON profile_daily_activity(profile_id, day_oslo DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_profile_daily_activity_day ON profile_daily_activity(day_oslo DESC)`,
    ];
    if (typeof db.batch === 'function') {
      await db.batch(ddl.map((s) => db.prepare(s)));
    } else {
      for (const s of ddl) await db.prepare(s).run();
    }
    warehouseSchemaReady = true;
  } catch {
    // Non-fatal in mock/read-only environments
  }
}

function inferCourseFromEvent(ev, dim, explicitCourse) {
  const direct = normalizeCourseId(explicitCourse || '');
  if (direct) return direct;
  if (!dim) return '';
  if (ev === 'course_open' || ev === 'notes_open') return normalizeCourseId(dim);
  if (ev === 'run_start') {
    const parts = dim.split(':');
    return normalizeCourseId(parts[parts.length - 1] || '');
  }
  if (ev === 'active_sec') {
    const parts = dim.split(':');
    if (parts.length >= 2 && (parts[0] === 'runner' || parts[0] === 'notes' || parts[0] === 'course')) {
      if (parts[1] !== 'hub' && parts[1] !== 'drawer') return normalizeCourseId(parts[1]);
    }
    return '';
  }
  if (ev === 'hint_open' || ev === 'solution_reveal' || ev === 'run_exit' || ev === 'exam_paper') {
    const first = dim.split(':')[0] || '';
    if (first && first !== 'course' && first !== 'unknown') return normalizeCourseId(first);
  }
  return '';
}

export async function rollupHourlyVisitors(db, now = Date.now(), { minDay = '', maxDay = '' } = {}) {
  await ensureSpikeWarehouseTables(db);
  try {
    const minD = String(minDay || '');
    const maxD = String(maxDay || '');
    const res = await db.prepare(`
      SELECT day_oslo, hour_oslo,
        COUNT(*) AS unique_visitors,
        SUM(CASE WHEN auth_state = 'anon' THEN 1 ELSE 0 END) AS anon_visitors,
        SUM(CASE WHEN auth_state = 'authed' THEN 1 ELSE 0 END) AS authed_visitors
      FROM web_hourly_visitors
      WHERE (? = '' OR day_oslo >= ?) AND (? = '' OR day_oslo <= ?)
      GROUP BY day_oslo, hour_oslo
    `).bind(minD, minD, maxD, maxD).all();
    const rows = res?.results || [];
    if (!rows.length) return 0;
    const stmts = rows.map((r) => db.prepare(`
      INSERT INTO web_hourly_metrics(day_oslo, hour_oslo, unique_visitors, anon_visitors, authed_visitors, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(day_oslo, hour_oslo) DO UPDATE SET
        unique_visitors = MAX(web_hourly_metrics.unique_visitors, excluded.unique_visitors),
        anon_visitors = MAX(web_hourly_metrics.anon_visitors, excluded.anon_visitors),
        authed_visitors = MAX(web_hourly_metrics.authed_visitors, excluded.authed_visitors),
        updated_at = MAX(web_hourly_metrics.updated_at, excluded.updated_at)
    `).bind(
      String(r.day_oslo), Number(r.hour_oslo || 0),
      Number(r.unique_visitors || 0), Number(r.anon_visitors || 0), Number(r.authed_visitors || 0),
      now
    ));
    if (typeof db.batch === 'function') await db.batch(stmts);
    else await Promise.all(stmts.map((s) => s.run()));
    return rows.length;
  } catch {
    return 0;
  }
}

export async function rollupDailyArchive(db, now = Date.now(), { minDay = '', maxDay = '' } = {}) {
  await ensureSpikeWarehouseTables(db);
  try {
    const minD = String(minDay || '');
    const maxD = String(maxDay || '');

    const [visAgg, hrAgg, dauAgg, refAgg, ctryAgg, courseAgg] = await Promise.all([
      db.prepare(`
        SELECT day_oslo,
          SUM(CASE WHEN auth_state = 'anon' THEN 1 ELSE 0 END) AS anon,
          SUM(CASE WHEN auth_state = 'authed' THEN 1 ELSE 0 END) AS authed,
          COUNT(*) AS total,
          SUM(has_run) AS started_run,
          SUM(has_attempt) AS attempted,
          SUM(has_auth_open) AS opened_auth,
          SUM(has_signup) AS signed_up,
          SUM(COALESCE(has_notes, 0)) AS read_notes,
          SUM(COALESCE(active_sec, 0)) AS active_sec,
          SUM(events) AS total_events,
          SUM(CASE WHEN device = 'desktop' THEN 1 ELSE 0 END) AS desktop_visitors,
          SUM(CASE WHEN device = 'mobile' THEN 1 ELSE 0 END) AS mobile_visitors,
          SUM(CASE WHEN device = 'tablet' THEN 1 ELSE 0 END) AS tablet_visitors
        FROM web_daily_visitors
        WHERE (? = '' OR day_oslo >= ?) AND (? = '' OR day_oslo <= ?)
        GROUP BY day_oslo
        ORDER BY day_oslo ASC
      `).bind(minD, minD, maxD, maxD).all().catch(() => ({ results: [] })),
      db.prepare(`
        SELECT day_oslo,
          MAX(peak_concurrent) AS peak_concurrent,
          MAX(peak_working) AS peak_working,
          SUM(ai_prompts) AS ai_prompts
        FROM web_hourly_metrics
        WHERE (? = '' OR day_oslo >= ?) AND (? = '' OR day_oslo <= ?)
        GROUP BY day_oslo
      `).bind(minD, minD, maxD, maxD).all().catch(() => ({ results: [] })),
      db.prepare(`
        SELECT day_oslo, COUNT(*) AS dau_authed
        FROM profile_daily_activity
        WHERE (? = '' OR day_oslo >= ?) AND (? = '' OR day_oslo <= ?)
        GROUP BY day_oslo
      `).bind(minD, minD, maxD, maxD).all().catch(() => ({ results: [] })),
      db.prepare(`
        SELECT day_oslo, referrer_host AS host, COUNT(*) AS visitors
        FROM web_daily_visitors
        WHERE (? = '' OR day_oslo >= ?) AND (? = '' OR day_oslo <= ?)
        GROUP BY day_oslo, referrer_host
      `).bind(minD, minD, maxD, maxD).all().catch(() => ({ results: [] })),
      db.prepare(`
        SELECT day_oslo, country, COUNT(*) AS visitors
        FROM web_daily_visitors
        WHERE (? = '' OR day_oslo >= ?) AND (? = '' OR day_oslo <= ?)
        GROUP BY day_oslo, country
      `).bind(minD, minD, maxD, maxD).all().catch(() => ({ results: [] })),
      db.prepare(`
        SELECT day_oslo, dim AS course, SUM(count) AS total
        FROM web_daily_events
        WHERE event = 'course_open' AND (? = '' OR day_oslo >= ?) AND (? = '' OR day_oslo <= ?)
        GROUP BY day_oslo, dim
      `).bind(minD, minD, maxD, maxD).all().catch(() => ({ results: [] })),
    ]);

    const hrMap = new Map((hrAgg?.results || []).map((r) => [String(r.day_oslo), r]));
    const dauMap = new Map((dauAgg?.results || []).map((r) => [String(r.day_oslo), Number(r.dau_authed || 0)]));
    const refsByDay = new Map();
    for (const r of (refAgg?.results || [])) {
      const d = String(r.day_oslo || '');
      if (!d) continue;
      if (!refsByDay.has(d)) refsByDay.set(d, []);
      refsByDay.get(d).push({ host: String(r.host || 'direct'), visitors: Number(r.visitors || 0) });
    }
    const ctryByDay = new Map();
    for (const r of (ctryAgg?.results || [])) {
      const d = String(r.day_oslo || '');
      if (!d) continue;
      if (!ctryByDay.has(d)) ctryByDay.set(d, []);
      ctryByDay.get(d).push({ country: String(r.country || 'XX'), visitors: Number(r.visitors || 0) });
    }
    const coursesByDay = new Map();
    for (const r of (courseAgg?.results || [])) {
      const d = String(r.day_oslo || '');
      if (!d || !r.course) continue;
      if (!coursesByDay.has(d)) coursesByDay.set(d, []);
      coursesByDay.get(d).push({ course: String(r.course), opens: Number(r.total || 0) });
    }

    const daysSet = new Set();
    for (const r of (visAgg?.results || [])) if (r.day_oslo) daysSet.add(String(r.day_oslo));
    for (const k of hrMap.keys()) daysSet.add(k);
    for (const k of dauMap.keys()) daysSet.add(k);

    const visMap = new Map((visAgg?.results || []).map((r) => [String(r.day_oslo), r]));
    const stmts = [];
    for (const day of daysSet) {
      const v = visMap.get(day) || {};
      const h = hrMap.get(day) || {};
      const dau = dauMap.get(day) || 0;
      const topRefs = (refsByDay.get(day) || []).sort((a, b) => b.visitors - a.visitors).slice(0, 8);
      const topCtry = (ctryByDay.get(day) || []).sort((a, b) => b.visitors - a.visitors).slice(0, 8);
      const topCourses = (coursesByDay.get(day) || []).sort((a, b) => b.opens - a.opens).slice(0, 10);
      stmts.push(
        db.prepare(`
          INSERT INTO web_daily_archive(
            day_oslo, anon, authed, total, started_run, attempted, opened_auth, signed_up,
            read_notes, active_sec, total_events, desktop_visitors, mobile_visitors, tablet_visitors,
            peak_concurrent, peak_working, ai_prompts, dau_authed,
            top_courses_json, top_referrers_json, countries_json, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(day_oslo) DO UPDATE SET
            anon = MAX(web_daily_archive.anon, excluded.anon),
            authed = MAX(web_daily_archive.authed, excluded.authed),
            total = MAX(web_daily_archive.total, excluded.total),
            started_run = MAX(web_daily_archive.started_run, excluded.started_run),
            attempted = MAX(web_daily_archive.attempted, excluded.attempted),
            opened_auth = MAX(web_daily_archive.opened_auth, excluded.opened_auth),
            signed_up = MAX(web_daily_archive.signed_up, excluded.signed_up),
            read_notes = MAX(web_daily_archive.read_notes, excluded.read_notes),
            active_sec = MAX(web_daily_archive.active_sec, excluded.active_sec),
            total_events = MAX(web_daily_archive.total_events, excluded.total_events),
            desktop_visitors = MAX(web_daily_archive.desktop_visitors, excluded.desktop_visitors),
            mobile_visitors = MAX(web_daily_archive.mobile_visitors, excluded.mobile_visitors),
            tablet_visitors = MAX(web_daily_archive.tablet_visitors, excluded.tablet_visitors),
            peak_concurrent = MAX(web_daily_archive.peak_concurrent, excluded.peak_concurrent),
            peak_working = MAX(web_daily_archive.peak_working, excluded.peak_working),
            ai_prompts = MAX(web_daily_archive.ai_prompts, excluded.ai_prompts),
            dau_authed = MAX(web_daily_archive.dau_authed, excluded.dau_authed),
            top_courses_json = CASE WHEN excluded.top_courses_json <> '[]' THEN excluded.top_courses_json ELSE web_daily_archive.top_courses_json END,
            top_referrers_json = CASE WHEN excluded.top_referrers_json <> '[]' THEN excluded.top_referrers_json ELSE web_daily_archive.top_referrers_json END,
            countries_json = CASE WHEN excluded.countries_json <> '[]' THEN excluded.countries_json ELSE web_daily_archive.countries_json END,
            updated_at = excluded.updated_at
        `).bind(
          day,
          Number(v.anon || 0), Number(v.authed || 0), Number(v.total || 0),
          Number(v.started_run || 0), Number(v.attempted || 0), Number(v.opened_auth || 0), Number(v.signed_up || 0),
          Number(v.read_notes || 0), Number(v.active_sec || 0), Number(v.total_events || 0),
          Number(v.desktop_visitors || 0), Number(v.mobile_visitors || 0), Number(v.tablet_visitors || 0),
          Number(h.peak_concurrent || 0), Number(h.peak_working || 0), Number(h.ai_prompts || 0), dau,
          JSON.stringify(topCourses), JSON.stringify(topRefs), JSON.stringify(topCtry), now
        )
      );
    }
    if (!stmts.length) return 0;
    // Chunk D1 batches safely at 40 statements
    for (let i = 0; i < stmts.length; i += 40) {
      const slice = stmts.slice(i, i + 40);
      if (typeof db.batch === 'function') await db.batch(slice);
      else await Promise.all(slice.map((s) => s.run()));
    }
    return stmts.length;
  } catch {
    return 0;
  }
}

async function getDailySalt(db, dayOslo) {
  if (cachedSaltDay === dayOslo && cachedSaltVal) return cachedSaltVal;
  const key = `telemetry_salt_${dayOslo}`;
  const existing = await db.prepare('SELECT value FROM community_settings WHERE key = ?').bind(key).first();
  if (existing?.value) {
    cachedSaltDay = dayOslo;
    cachedSaltVal = String(existing.value);
    return cachedSaltVal;
  }
  const fresh = toHex(crypto.getRandomValues(new Uint8Array(24)));
  await db.prepare('INSERT OR IGNORE INTO community_settings(key, value) VALUES (?, ?)')
    .bind(key, fresh).run();
  const row = await db.prepare('SELECT value FROM community_settings WHERE key = ?').bind(key).first();
  const winner = String(row?.value || fresh);
  cachedSaltDay = dayOslo;
  cachedSaltVal = winner;

  // Daily privacy rotation:
  // 1) Archive daily & hourly rollups into permanent warehouse tables BEFORE expiring raw hashes!
  // 2) Delete expired salts (>today), raw hourly visitor hashes (>30d), and raw daily visitor hashes (>90d).
  // 3) NEVER delete `web_daily_events`, `web_daily_archive`, `web_hourly_metrics`, `web_hourly_courses`,
  //    `question_telemetry_agg`, or `profile_daily_activity`!
  const nowMs = Date.now();
  const cutoff90d = osloDayOffset(90, nowMs);
  const cutoff30d = osloDayOffset(30, nowMs);
  await rollupHourlyVisitors(db, nowMs, { maxDay: dayOslo }).catch(() => {});
  await rollupDailyArchive(db, nowMs, { maxDay: dayOslo }).catch(() => {});
  await Promise.all([
    db.prepare("DELETE FROM community_settings WHERE key LIKE 'telemetry_salt_%' AND key < ?").bind(key).run().catch(() => {}),
    db.prepare('DELETE FROM web_daily_visitors WHERE day_oslo < ?').bind(cutoff90d).run().catch(() => {}),
    db.prepare('DELETE FROM web_hourly_visitors WHERE day_oslo < ?').bind(cutoff30d).run().catch(() => {}),
  ]);
  return winner;
}

export async function computeDailyVisitorHash(db, dayOslo, ip, ua) {
  const salt = await getDailySalt(db, dayOslo);
  const material = `${dayOslo}|${salt}|${ip || 'unknown'}|${uaFamilyBucket(ua)}`;
  const buf = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(material)));
  return toHex(buf).slice(0, 24);
}

export function resetTelemetrySaltCacheForTest() {
  cachedSaltDay = '';
  cachedSaltVal = '';
  warehouseSchemaReady = false;
  lastPeakCheckMs = 0;
}

function mergeSurfaceCsv(prevCsv, surface) {
  const norm = normalizeClientSurface(surface);
  const items = new Set(String(prevCsv || '').split(',').map((s) => s.trim()).filter(Boolean));
  items.add(norm);
  return [...items].sort().join(',').slice(0, 48);
}

export async function recordPresenceSpike({ db, profileId, mode, activity = '', client = 'web', now = Date.now() }) {
  if (!db || !profileId) return;
  try {
    await ensureSpikeWarehouseTables(db);
    const { dayOslo, hourOslo } = formatOsloDayHour(now);
    const surface = normalizeClientSurface(client);
    const cleanAct = String(activity || '').trim().slice(0, 64);

    // 1. Update permanent per-day logged-in member activity ledger
    const prev = await db.prepare('SELECT surfaces_csv FROM profile_daily_activity WHERE day_oslo = ? AND profile_id = ?')
      .bind(dayOslo, profileId).first().catch(() => null);
    const surfacesCsv = mergeSurfaceCsv(prev?.surfaces_csv || '', surface);

    const stmts = [
      db.prepare(`
        INSERT INTO profile_daily_activity(
          day_oslo, profile_id, first_seen_at, last_seen_at, presence_pings, surfaces_csv, last_activity
        )
        VALUES (?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(day_oslo, profile_id) DO UPDATE SET
          last_seen_at = MAX(profile_daily_activity.last_seen_at, excluded.last_seen_at),
          presence_pings = profile_daily_activity.presence_pings + 1,
          surfaces_csv = excluded.surfaces_csv,
          last_activity = CASE WHEN excluded.last_activity <> '' THEN excluded.last_activity ELSE profile_daily_activity.last_activity END
      `).bind(dayOslo, profileId, now, now, surfacesCsv, cleanAct),
    ];

    // 2. Capture peak concurrent & peak working high-water mark (throttled to <=1 count query / 30s per isolate)
    if (mode !== 'idle' && (now - lastPeakCheckMs >= 30_000 || lastPeakCheckMs === 0)) {
      lastPeakCheckMs = now;
      const conc = await db.prepare(`
        SELECT
          SUM(CASE WHEN expires_at > ? AND mode IN ('working', 'break')
            AND (mode <> 'break' OR break_ends_at > ?) THEN 1 ELSE 0 END) AS activeNow,
          SUM(CASE WHEN expires_at > ? AND mode = 'working' THEN 1 ELSE 0 END) AS workingNow
        FROM presence
      `).bind(now, now, now).first().catch(() => null);
      const activeNow = Number(conc?.activeNow || 0);
      const workingNow = Number(conc?.workingNow || 0);
      if (activeNow > 0 || workingNow > 0) {
        stmts.push(
          db.prepare(`
            INSERT INTO web_hourly_metrics(day_oslo, hour_oslo, peak_concurrent, peak_working, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(day_oslo, hour_oslo) DO UPDATE SET
              peak_concurrent = MAX(web_hourly_metrics.peak_concurrent, excluded.peak_concurrent),
              peak_working = MAX(web_hourly_metrics.peak_working, excluded.peak_working),
              updated_at = excluded.updated_at
          `).bind(dayOslo, hourOslo, activeNow, workingNow, now)
        );
      }
    }

    if (typeof db.batch === 'function') await db.batch(stmts);
    else await Promise.all(stmts.map((s) => s.run()));
  } catch {}
}

export async function recordSyncActivity({
  db, profileId, studyMinutes = 0, completed = 0, attempts = 0, accuracy = 0, client = 'web', now = Date.now(),
}) {
  if (!db || !profileId) return;
  try {
    await ensureSpikeWarehouseTables(db);
    const { dayOslo } = formatOsloDayHour(now);
    const prev = await db.prepare('SELECT surfaces_csv FROM profile_daily_activity WHERE day_oslo = ? AND profile_id = ?')
      .bind(dayOslo, profileId).first().catch(() => null);
    const surfacesCsv = mergeSurfaceCsv(prev?.surfaces_csv || '', client);
    await db.prepare(`
      INSERT INTO profile_daily_activity(
        day_oslo, profile_id, first_seen_at, last_seen_at, sync_count,
        study_minutes_snapshot, completed_snapshot, attempts_snapshot, accuracy_snapshot, surfaces_csv
      )
      VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
      ON CONFLICT(day_oslo, profile_id) DO UPDATE SET
        last_seen_at = MAX(profile_daily_activity.last_seen_at, excluded.last_seen_at),
        sync_count = profile_daily_activity.sync_count + 1,
        study_minutes_snapshot = MAX(profile_daily_activity.study_minutes_snapshot, excluded.study_minutes_snapshot),
        completed_snapshot = MAX(profile_daily_activity.completed_snapshot, excluded.completed_snapshot),
        attempts_snapshot = MAX(profile_daily_activity.attempts_snapshot, excluded.attempts_snapshot),
        accuracy_snapshot = CASE WHEN excluded.attempts_snapshot >= profile_daily_activity.attempts_snapshot THEN excluded.accuracy_snapshot ELSE profile_daily_activity.accuracy_snapshot END,
        surfaces_csv = excluded.surfaces_csv
    `).bind(
      dayOslo, profileId, now, now,
      Math.max(0, Math.round(Number(studyMinutes || 0))),
      Math.max(0, Math.round(Number(completed || 0))),
      Math.max(0, Math.round(Number(attempts || 0))),
      Math.max(0, Math.min(100, Math.round(Number(accuracy || 0)))),
      surfacesCsv
    ).run();
  } catch {}
}

export async function recordAiActivity({ db, profileId = '', courseId = '', now = Date.now() }) {
  if (!db) return;
  try {
    await ensureSpikeWarehouseTables(db);
    const { dayOslo, hourOslo } = formatOsloDayHour(now);
    const cId = normalizeCourseId(courseId || '');
    const stmts = [
      db.prepare(`
        INSERT INTO web_hourly_metrics(day_oslo, hour_oslo, ai_prompts, updated_at)
        VALUES (?, ?, 1, ?)
        ON CONFLICT(day_oslo, hour_oslo) DO UPDATE SET
          ai_prompts = web_hourly_metrics.ai_prompts + 1,
          updated_at = excluded.updated_at
      `).bind(dayOslo, hourOslo, now),
    ];
    if (cId) {
      stmts.push(
        db.prepare(`
          INSERT INTO web_hourly_courses(day_oslo, hour_oslo, course_id, ai_prompts, updated_at)
          VALUES (?, ?, ?, 1, ?)
          ON CONFLICT(day_oslo, hour_oslo, course_id) DO UPDATE SET
            ai_prompts = web_hourly_courses.ai_prompts + 1,
            updated_at = excluded.updated_at
        `).bind(dayOslo, hourOslo, cId, now)
      );
    }
    if (profileId) {
      stmts.push(
        db.prepare(`
          INSERT INTO profile_daily_activity(day_oslo, profile_id, first_seen_at, last_seen_at, ai_prompts, last_course)
          VALUES (?, ?, ?, ?, 1, ?)
          ON CONFLICT(day_oslo, profile_id) DO UPDATE SET
            last_seen_at = MAX(profile_daily_activity.last_seen_at, excluded.last_seen_at),
            ai_prompts = profile_daily_activity.ai_prompts + 1,
            last_course = CASE WHEN excluded.last_course <> '' THEN excluded.last_course ELSE profile_daily_activity.last_course END
        `).bind(dayOslo, profileId, now, now, cId)
      );
    }
    if (typeof db.batch === 'function') await db.batch(stmts);
    else await Promise.all(stmts.map((s) => s.run()));
  } catch {}
}

export async function recordServerSignup({ db, profileId, method = 'unknown', client = 'web', now = Date.now() }) {
  if (!db || !profileId) return;
  try {
    await ensureSpikeWarehouseTables(db);
    const { dayOslo, hourOslo } = formatOsloDayHour(now);
    const cleanMethod = normalizeDim(method || 'unknown') || 'unknown';
    const surface = normalizeClientSurface(client);
    const stmts = [
      db.prepare(`
        INSERT INTO web_daily_events(day_oslo, event, dim, auth_state, count, last_seen_at)
        VALUES (?, 'signup_server', ?, 'authed', 1, ?)
        ON CONFLICT(day_oslo, event, dim, auth_state) DO UPDATE SET
          count = web_daily_events.count + 1,
          last_seen_at = excluded.last_seen_at
      `).bind(dayOslo, cleanMethod, now),
      db.prepare(`
        INSERT INTO web_hourly_metrics(day_oslo, hour_oslo, signups, updated_at)
        VALUES (?, ?, 1, ?)
        ON CONFLICT(day_oslo, hour_oslo) DO UPDATE SET
          signups = web_hourly_metrics.signups + 1,
          updated_at = excluded.updated_at
      `).bind(dayOslo, hourOslo, now),
      db.prepare(`
        INSERT INTO web_daily_archive(day_oslo, new_profiles, updated_at)
        VALUES (?, 1, ?)
        ON CONFLICT(day_oslo) DO UPDATE SET
          new_profiles = web_daily_archive.new_profiles + 1,
          updated_at = excluded.updated_at
      `).bind(dayOslo, now),
      db.prepare(`
        INSERT INTO profile_daily_activity(day_oslo, profile_id, first_seen_at, last_seen_at, surfaces_csv)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(day_oslo, profile_id) DO UPDATE SET
          last_seen_at = MAX(profile_daily_activity.last_seen_at, excluded.last_seen_at)
      `).bind(dayOslo, profileId, now, now, surface),
    ];
    if (typeof db.batch === 'function') await db.batch(stmts);
    else await Promise.all(stmts.map((s) => s.run()));
  } catch {}
}

export async function handleTelemetry({ request, db, env, now, data, headers }) {
  const noContent = () => new Response(null, { status: 204, headers });
  if (request.method !== 'POST') {
    return Response.json({ error: 'Method not allowed.' }, { status: 405, headers });
  }
  const ua = request.headers.get('User-Agent') || '';
  if (!ua || BOT_UA_RE.test(ua)) return noContent();

  // Soft per-browser rate-limit (keyed by IP + UA slice so campus Wi-Fi NAT never drops real students).
  const ip = request.headers.get('CF-Connecting-IP') || '';
  if (ip && env?.TELEMETRY_RATE_LIMIT) {
    try {
      const { success } = await env.TELEMETRY_RATE_LIMIT.limit({ key: `telemetry:${ip}:${ua.slice(0, 48)}` });
      if (!success) return noContent();
    } catch {}
  }

  const rawEvents = Array.isArray(data?.events)
    ? data.events.slice(0, 16)
    : (typeof data?.event === 'string' ? [{ event: data.event, dim: data.dim }] : []);
  if (!rawEvents.length) return noContent();

  const cleaned = [];
  for (const item of rawEvents) {
    if (!item || typeof item !== 'object') continue;
    const ev = typeof item.event === 'string' ? item.event.trim().toLowerCase() : '';
    if (!ALLOWED_EVENTS.has(ev)) continue;
    const dim = ev === 'page_view' ? normalizePathDim(item.dim || data?.path) : normalizeDim(item.dim || '');
    const rawVal = Number(item.val);
    const val = ev === 'active_sec'
      ? (Number.isFinite(rawVal) ? Math.max(1, Math.min(600, Math.round(rawVal))) : 15)
      : 1;
    const course = inferCourseFromEvent(ev, dim, item.course);
    const qid = normalizeQuestionId(item.qid || '');
    const rawSec = Number(item.sec);
    const sec = Number.isFinite(rawSec) && rawSec > 0 ? Math.min(3600, Math.round(rawSec)) : 0;
    cleaned.push({ event: ev, dim, val, course, qid, sec });
  }
  if (!cleaned.length) return noContent();

  const { dayOslo, hourOslo } = formatOsloDayHour(now);
  const authState = data?.auth === 'authed' ? 'authed' : 'anon';
  const rawCountry = String(request.cf?.country || '').toUpperCase();
  const country = COUNTRY_RE.test(rawCountry) ? rawCountry : 'XX';
  const device = detectDeviceClass(ua, data?.w);
  const firstPath = normalizePathDim(data?.path || cleaned.find((c) => c.event === 'page_view')?.dim || '/');
  const originHost = (() => {
    try { return new URL(request.headers.get('Origin') || 'https://studyos.no').hostname.replace(/^www\./, ''); }
    catch { return 'studyos.no'; }
  })();
  const referrerHost = normalizeReferrerHost(data?.ref || '', originHost);

  const hasRun = cleaned.some((c) => c.event === 'run_start') ? 1 : 0;
  const hasAttempt = cleaned.some((c) => c.event === 'question_attempt') ? 1 : 0;
  const hasAuthOpen = cleaned.some((c) => c.event === 'auth_open') ? 1 : 0;
  const hasSignup = cleaned.some((c) => c.event === 'signup') ? 1 : 0;
  const activeSecDelta = cleaned
    .filter((c) => c.event === 'active_sec')
    .reduce((sum, c) => sum + c.val, 0);
  const hasNotes = cleaned.some((c) =>
    c.event === 'notes_open'
    || (c.event === 'tab_view' && c.dim === 'references')
    || (c.event === 'active_sec' && c.dim.startsWith('notes'))
    || (c.event === 'feature_use' && c.dim === 'ref_drawer')
  ) ? 1 : 0;
  const nonActiveEvents = cleaned.filter((c) => c.event !== 'active_sec').length;

  // Aggregate hourly rollup deltas for this single batch
  let hrPageViews = 0;
  let hrRunsStarted = 0;
  let hrRunsCompleted = 0;
  let hrAttempts = 0;
  let hrPass = 0;
  let hrMiss = 0;
  let hrHints = 0;
  let hrReveals = 0;
  let hrNotes = 0;
  let hrSignups = 0;
  let hrAuthOpens = 0;
  let hrPadEvents = 0;
  let hrClientErrors = 0;

  const courseDeltas = new Map();
  const getCourseBucket = (cid) => {
    let b = courseDeltas.get(cid);
    if (!b) {
      b = { runsStarted: 0, attempts: 0, pass: 0, miss: 0, notes: 0, activeSec: 0 };
      courseDeltas.set(cid, b);
    }
    return b;
  };
  const qDeltas = new Map();
  const getQBucket = (cid, qid) => {
    const k = `${cid}\0${qid}`;
    let b = qDeltas.get(k);
    if (!b) {
      b = { cid, qid, attempts: 0, pass: 0, miss: 0, hints: 0, reveals: 0, activeSec: 0 };
      qDeltas.set(k, b);
    }
    return b;
  };

  for (const c of cleaned) {
    if (c.event === 'page_view') hrPageViews += 1;
    else if (c.event === 'run_start') {
      hrRunsStarted += 1;
      if (c.course) getCourseBucket(c.course).runsStarted += 1;
    } else if (c.event === 'run_complete') {
      hrRunsCompleted += 1;
    } else if (c.event === 'question_attempt') {
      const isPass = c.dim.endsWith(':pass') || c.dim.endsWith(':done');
      const isMiss = c.dim.endsWith(':miss') || c.dim.endsWith(':revisit');
      hrAttempts += 1;
      if (isPass) hrPass += 1;
      if (isMiss) hrMiss += 1;
      if (c.course) {
        const cb = getCourseBucket(c.course);
        cb.attempts += 1;
        if (isPass) cb.pass += 1;
        if (isMiss) cb.miss += 1;
      }
      if (c.course && c.qid) {
        const qb = getQBucket(c.course, c.qid);
        qb.attempts += 1;
        if (isPass) qb.pass += 1;
        if (isMiss) qb.miss += 1;
        if (c.sec > 0) qb.activeSec += c.sec;
      }
    } else if (c.event === 'hint_open') {
      hrHints += 1;
      if (c.course && c.qid) getQBucket(c.course, c.qid).hints += 1;
    } else if (c.event === 'solution_reveal') {
      hrReveals += 1;
      if (c.course && c.qid) getQBucket(c.course, c.qid).reveals += 1;
    } else if (c.event === 'notes_open') {
      hrNotes += 1;
      if (c.course) getCourseBucket(c.course).notes += 1;
    } else if (c.event === 'active_sec') {
      if (c.course) getCourseBucket(c.course).activeSec += c.val;
    } else if (c.event === 'signup') {
      hrSignups += 1;
    } else if (c.event === 'auth_open') {
      hrAuthOpens += 1;
    } else if (c.event === 'pad_event') {
      hrPadEvents += 1;
    } else if (c.event === 'client_error') {
      hrClientErrors += 1;
    }
  }

  try {
    await ensureSpikeWarehouseTables(db);
    const visitorHash = await computeDailyVisitorHash(db, dayOslo, ip, ua);
    const visitorStmt = db.prepare(`
      INSERT INTO web_daily_visitors(
        day_oslo, visitor_hash, country, device, auth_state, first_path, referrer_host,
        first_seen_at, last_seen_at, events, has_run, has_attempt, has_auth_open, has_signup,
        active_sec, has_notes
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(day_oslo, visitor_hash) DO UPDATE SET
        auth_state = CASE WHEN web_daily_visitors.auth_state = 'authed' OR excluded.auth_state = 'authed' THEN 'authed' ELSE 'anon' END,
        last_seen_at = excluded.last_seen_at,
        events = web_daily_visitors.events + excluded.events,
        has_run = MAX(web_daily_visitors.has_run, excluded.has_run),
        has_attempt = MAX(web_daily_visitors.has_attempt, excluded.has_attempt),
        has_auth_open = MAX(web_daily_visitors.has_auth_open, excluded.has_auth_open),
        has_signup = MAX(web_daily_visitors.has_signup, excluded.has_signup),
        active_sec = web_daily_visitors.active_sec + excluded.active_sec,
        has_notes = MAX(web_daily_visitors.has_notes, excluded.has_notes)
    `).bind(
      dayOslo, visitorHash, country, device, authState, firstPath, referrerHost,
      now, now, Math.max(nonActiveEvents, activeSecDelta > 0 ? 1 : 0),
      hasRun, hasAttempt, hasAuthOpen, hasSignup, activeSecDelta, hasNotes
    );

    const hourlyVisitorStmt = db.prepare(`
      INSERT INTO web_hourly_visitors(day_oslo, hour_oslo, visitor_hash, auth_state, first_seen_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(day_oslo, hour_oslo, visitor_hash) DO UPDATE SET
        auth_state = CASE WHEN web_hourly_visitors.auth_state = 'authed' OR excluded.auth_state = 'authed' THEN 'authed' ELSE 'anon' END
    `).bind(dayOslo, hourOslo, visitorHash, authState, now);

    const desktopEv = device === 'desktop' ? Math.max(1, nonActiveEvents) : 0;
    const mobileEv = device === 'mobile' ? Math.max(1, nonActiveEvents) : 0;
    const tabletEv = device === 'tablet' ? Math.max(1, nonActiveEvents) : 0;

    const hourlyMetricsStmt = db.prepare(`
      INSERT INTO web_hourly_metrics(
        day_oslo, hour_oslo, requests, page_views, runs_started, runs_completed,
        questions_attempted, questions_pass, questions_miss, hints_opened, solution_reveals,
        notes_opens, signups, auth_opens, active_sec, pad_events, client_errors,
        desktop_events, mobile_events, tablet_events, updated_at
      )
      VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(day_oslo, hour_oslo) DO UPDATE SET
        requests = web_hourly_metrics.requests + 1,
        page_views = web_hourly_metrics.page_views + excluded.page_views,
        runs_started = web_hourly_metrics.runs_started + excluded.runs_started,
        runs_completed = web_hourly_metrics.runs_completed + excluded.runs_completed,
        questions_attempted = web_hourly_metrics.questions_attempted + excluded.questions_attempted,
        questions_pass = web_hourly_metrics.questions_pass + excluded.questions_pass,
        questions_miss = web_hourly_metrics.questions_miss + excluded.questions_miss,
        hints_opened = web_hourly_metrics.hints_opened + excluded.hints_opened,
        solution_reveals = web_hourly_metrics.solution_reveals + excluded.solution_reveals,
        notes_opens = web_hourly_metrics.notes_opens + excluded.notes_opens,
        signups = web_hourly_metrics.signups + excluded.signups,
        auth_opens = web_hourly_metrics.auth_opens + excluded.auth_opens,
        active_sec = web_hourly_metrics.active_sec + excluded.active_sec,
        pad_events = web_hourly_metrics.pad_events + excluded.pad_events,
        client_errors = web_hourly_metrics.client_errors + excluded.client_errors,
        desktop_events = web_hourly_metrics.desktop_events + excluded.desktop_events,
        mobile_events = web_hourly_metrics.mobile_events + excluded.mobile_events,
        tablet_events = web_hourly_metrics.tablet_events + excluded.tablet_events,
        updated_at = excluded.updated_at
    `).bind(
      dayOslo, hourOslo, hrPageViews, hrRunsStarted, hrRunsCompleted,
      hrAttempts, hrPass, hrMiss, hrHints, hrReveals,
      hrNotes, hrSignups, hrAuthOpens, activeSecDelta, hrPadEvents, hrClientErrors,
      desktopEv, mobileEv, tabletEv, now
    );

    // Coalesce identical (event, dim) pairs inside the batch before upserting in one D1 batch round-trip.
    const counts = new Map();
    for (const c of cleaned) {
      const k = `${c.event}\0${c.dim}`;
      counts.set(k, (counts.get(k) || 0) + c.val);
    }
    const stmts = [visitorStmt, hourlyVisitorStmt, hourlyMetricsStmt];
    for (const [k, delta] of counts.entries()) {
      const [ev, dim] = k.split('\0');
      stmts.push(
        db.prepare(`
          INSERT INTO web_daily_events(day_oslo, event, dim, auth_state, count, last_seen_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(day_oslo, event, dim, auth_state) DO UPDATE SET
            count = web_daily_events.count + excluded.count,
            last_seen_at = excluded.last_seen_at
        `).bind(dayOslo, ev, dim, authState, delta, now)
      );
    }
    for (const [cid, cb] of courseDeltas.entries()) {
      stmts.push(
        db.prepare(`
          INSERT INTO web_hourly_courses(
            day_oslo, hour_oslo, course_id, runs_started, attempts, pass_count, miss_count,
            notes_opens, active_sec, updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(day_oslo, hour_oslo, course_id) DO UPDATE SET
            runs_started = web_hourly_courses.runs_started + excluded.runs_started,
            attempts = web_hourly_courses.attempts + excluded.attempts,
            pass_count = web_hourly_courses.pass_count + excluded.pass_count,
            miss_count = web_hourly_courses.miss_count + excluded.miss_count,
            notes_opens = web_hourly_courses.notes_opens + excluded.notes_opens,
            active_sec = web_hourly_courses.active_sec + excluded.active_sec,
            updated_at = excluded.updated_at
        `).bind(dayOslo, hourOslo, cid, cb.runsStarted, cb.attempts, cb.pass, cb.miss, cb.notes, cb.activeSec, now)
      );
    }
    for (const qb of qDeltas.values()) {
      stmts.push(
        db.prepare(`
          INSERT INTO question_telemetry_agg(
            course_id, question_id, attempts, pass_count, miss_count, hints, reveals,
            total_active_sec, last_seen_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(course_id, question_id) DO UPDATE SET
            attempts = question_telemetry_agg.attempts + excluded.attempts,
            pass_count = question_telemetry_agg.pass_count + excluded.pass_count,
            miss_count = question_telemetry_agg.miss_count + excluded.miss_count,
            hints = question_telemetry_agg.hints + excluded.hints,
            reveals = question_telemetry_agg.reveals + excluded.reveals,
            total_active_sec = question_telemetry_agg.total_active_sec + excluded.total_active_sec,
            last_seen_at = excluded.last_seen_at
        `).bind(qb.cid, qb.qid, qb.attempts, qb.pass, qb.miss, qb.hints, qb.reveals, qb.activeSec, now)
      );
    }
    if (typeof db.batch === 'function') {
      await db.batch(stmts);
    } else {
      await Promise.all(stmts.map((s) => s.run()));
    }
  } catch {
    // Telemetry must never surface errors or break client UX (e.g., before migration runs).
  }
  return noContent();
}

function mergeHourlySeries(metricRows, visitorRows, hoursBack, now) {
  const mMap = new Map();
  for (const r of (metricRows || [])) {
    const k = `${r.day_oslo}|${Number(r.hour_oslo || 0)}`;
    mMap.set(k, r);
  }
  const vMap = new Map();
  for (const r of (visitorRows || [])) {
    const k = `${r.day_oslo}|${Number(r.hour_oslo || 0)}`;
    vMap.set(k, r);
  }
  const series = [];
  const totalSlots = Math.max(1, Math.min(720, Math.round(Number(hoursBack || 48))));
  const seenKeys = new Set();
  for (let i = totalSlots - 1; i >= 0; i--) {
    const slotMs = now - i * 3_600_000;
    const { dayOslo, hourOslo } = formatOsloDayHour(slotMs);
    const k = `${dayOslo}|${hourOslo}`;
    if (seenKeys.has(k)) continue; // DST fall-back guard
    seenKeys.add(k);
    const m = mMap.get(k) || {};
    const v = vMap.get(k) || {};
    series.push({
      day: dayOslo,
      hour: hourOslo,
      label: `${dayOslo.slice(5)} ${String(hourOslo).padStart(2, '0')}:00`,
      uniqueVisitors: Math.max(Number(m.unique_visitors || 0), Number(v.unique_visitors || 0)),
      anonVisitors: Math.max(Number(m.anon_visitors || 0), Number(v.anon_visitors || 0)),
      authedVisitors: Math.max(Number(m.authed_visitors || 0), Number(v.authed_visitors || 0)),
      requests: Number(m.requests || 0),
      pageViews: Number(m.page_views || 0),
      runsStarted: Number(m.runs_started || 0),
      runsCompleted: Number(m.runs_completed || 0),
      questionsAttempted: Number(m.questions_attempted || 0),
      questionsPass: Number(m.questions_pass || 0),
      questionsMiss: Number(m.questions_miss || 0),
      hintsOpened: Number(m.hints_opened || 0),
      solutionReveals: Number(m.solution_reveals || 0),
      notesOpens: Number(m.notes_opens || 0),
      signups: Number(m.signups || 0),
      authOpens: Number(m.auth_opens || 0),
      activeSec: Number(m.active_sec || 0),
      aiPrompts: Number(m.ai_prompts || 0),
      padEvents: Number(m.pad_events || 0),
      clientErrors: Number(m.client_errors || 0),
      desktopEvents: Number(m.desktop_events || 0),
      mobileEvents: Number(m.mobile_events || 0),
      tabletEvents: Number(m.tablet_events || 0),
      peakConcurrent: Number(m.peak_concurrent || 0),
      peakWorking: Number(m.peak_working || 0),
    });
  }
  return series;
}

export async function getAdminSpikeReport(db, now = Date.now(), { hours = 48 } = {}) {
  await ensureSpikeWarehouseTables(db);
  const clampedHours = Math.max(6, Math.min(720, Math.round(Number(hours || 48))));
  const minDay = formatOsloDay(now - (Math.ceil(clampedHours / 24) + 1) * 86_400_000);
  const [hrMetrics, hrVisitors, hrCourses, hardestQs] = await Promise.all([
    db.prepare(`
      SELECT * FROM web_hourly_metrics
      WHERE day_oslo >= ?
      ORDER BY day_oslo ASC, hour_oslo ASC
    `).bind(minDay).all().catch(() => ({ results: [] })),
    db.prepare(`
      SELECT day_oslo, hour_oslo,
        COUNT(*) AS unique_visitors,
        SUM(CASE WHEN auth_state = 'anon' THEN 1 ELSE 0 END) AS anon_visitors,
        SUM(CASE WHEN auth_state = 'authed' THEN 1 ELSE 0 END) AS authed_visitors
      FROM web_hourly_visitors
      WHERE day_oslo >= ?
      GROUP BY day_oslo, hour_oslo
    `).bind(minDay).all().catch(() => ({ results: [] })),
    db.prepare(`
      SELECT day_oslo AS day, hour_oslo AS hour, course_id AS courseId,
        runs_started AS runsStarted, attempts, pass_count AS passCount,
        miss_count AS missCount, notes_opens AS notesOpens,
        active_sec AS activeSec, ai_prompts AS aiPrompts
      FROM web_hourly_courses
      WHERE day_oslo >= ?
      ORDER BY day_oslo DESC, hour_oslo DESC, active_sec DESC
      LIMIT 320
    `).bind(minDay).all().catch(() => ({ results: [] })),
    db.prepare(`
      SELECT course_id AS courseId, question_id AS questionId,
        attempts, pass_count AS passCount, miss_count AS missCount,
        hints, reveals, total_active_sec AS totalActiveSec, last_seen_at AS lastSeenAt
      FROM question_telemetry_agg
      WHERE attempts >= 1
      ORDER BY miss_count DESC, hints DESC, attempts DESC
      LIMIT 40
    `).bind().all().catch(() => ({ results: [] })),
  ]);

  const hourly = mergeHourlySeries(hrMetrics?.results, hrVisitors?.results, clampedHours, now);
  const peakConcurrent = hourly.reduce((mx, r) => Math.max(mx, r.peakConcurrent), 0);
  const peakWorking = hourly.reduce((mx, r) => Math.max(mx, r.peakWorking), 0);
  const peakHourVisitors = hourly.reduce((best, r) => (r.uniqueVisitors > (best?.uniqueVisitors || 0) ? r : best), null);
  const peakHourActive = hourly.reduce((best, r) => (r.activeSec > (best?.activeSec || 0) ? r : best), null);

  return {
    hours: clampedHours,
    now,
    peakConcurrent,
    peakWorking,
    peakHourVisitors: peakHourVisitors ? { label: peakHourVisitors.label, uniqueVisitors: peakHourVisitors.uniqueVisitors } : null,
    peakHourActive: peakHourActive ? { label: peakHourActive.label, activeSec: peakHourActive.activeSec } : null,
    hourly,
    hourlyCourses: (hrCourses?.results || []).map((r) => ({
      day: String(r.day || ''),
      hour: Number(r.hour || 0),
      courseId: String(r.courseId || ''),
      runsStarted: Number(r.runsStarted || 0),
      attempts: Number(r.attempts || 0),
      passCount: Number(r.passCount || 0),
      missCount: Number(r.missCount || 0),
      notesOpens: Number(r.notesOpens || 0),
      activeSec: Number(r.activeSec || 0),
      aiPrompts: Number(r.aiPrompts || 0),
    })),
    hardestQuestions: (hardestQs?.results || []).map((r) => {
      const att = Math.max(1, Number(r.attempts || 0));
      return {
        courseId: String(r.courseId || ''),
        questionId: String(r.questionId || ''),
        attempts: Number(r.attempts || 0),
        passCount: Number(r.passCount || 0),
        missCount: Number(r.missCount || 0),
        missRatePct: Math.round((Number(r.missCount || 0) / att) * 100),
        hints: Number(r.hints || 0),
        reveals: Number(r.reveals || 0),
        avgActiveSec: Math.round(Number(r.totalActiveSec || 0) / att),
        lastSeenAt: Number(r.lastSeenAt || 0),
      };
    }),
  };
}

function dayDiffOslo(dayA, dayB) {
  const a = Date.parse(`${dayA}T12:00:00Z`);
  const b = Date.parse(`${dayB}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return -1;
  return Math.round((b - a) / 86_400_000);
}

export async function computeCohortRetention(db, now = Date.now()) {
  await ensureSpikeWarehouseTables(db);
  try {
    const [profilesRes, actRes] = await Promise.all([
      db.prepare(`
        SELECT p.id,
          COALESCE(
            NULLIF(p.tos_accepted_at, 0),
            (SELECT MIN(ps.created_at) FROM profile_sessions ps WHERE ps.profile_id = p.id),
            (SELECT MIN(ol.created_at) FROM oauth_links ol WHERE ol.profile_id = p.id),
            0
          ) AS joined_at
        FROM profiles p
      `).all().catch(() => ({ results: [] })),
      db.prepare(`
        SELECT day_oslo, profile_id, surfaces_csv, sync_count, presence_pings, ai_prompts
        FROM profile_daily_activity
        ORDER BY day_oslo ASC
      `).all().catch(() => ({ results: [] })),
    ]);

    const todayDay = formatOsloDay(now);
    const activeDaysByProfile = new Map();
    const dauByDay = new Map();

    for (const row of (actRes?.results || [])) {
      const d = String(row.day_oslo || '');
      const pid = String(row.profile_id || '');
      if (!d || !pid) continue;
      if (!activeDaysByProfile.has(pid)) activeDaysByProfile.set(pid, new Set());
      activeDaysByProfile.get(pid).add(d);

      const cur = dauByDay.get(d) || { day: d, dau: 0, desktop: 0, web: 0, mobile: 0, tablet: 0, syncs: 0, aiPrompts: 0 };
      cur.dau += 1;
      const surfs = String(row.surfaces_csv || '').split(',').filter(Boolean);
      if (surfs.includes('desktop')) cur.desktop += 1;
      if (surfs.includes('mobile')) cur.mobile += 1;
      if (surfs.includes('tablet')) cur.tablet += 1;
      if (surfs.includes('web') || !surfs.length) cur.web += 1;
      cur.syncs += Number(row.sync_count || 0);
      cur.aiPrompts += Number(row.ai_prompts || 0);
      dauByDay.set(d, cur);
    }

    const cohorts = new Map();
    for (const p of (profilesRes?.results || [])) {
      const pid = String(p.id || '');
      let joinedAt = Number(p.joined_at || 0);
      const actDays = activeDaysByProfile.get(pid) || new Set();
      let joinDay = joinedAt > 0 ? formatOsloDay(joinedAt) : '';
      if (!joinDay && actDays.size) joinDay = [...actDays].sort()[0];
      if (!joinDay) continue;

      const c = cohorts.get(joinDay) || { joinDay, size: 0, d1: 0, d3: 0, d7: 0, d14: 0, d30: 0 };
      c.size += 1;
      let hit1 = false, hit3 = false, hit7 = false, hit14 = false, hit30 = false;
      for (const ad of actDays) {
        const delta = dayDiffOslo(joinDay, ad);
        if (delta >= 1 && delta <= 2) hit1 = true;
        if (delta >= 3 && delta <= 6) hit3 = true;
        if (delta >= 7 && delta <= 13) hit7 = true;
        if (delta >= 14 && delta <= 29) hit14 = true;
        if (delta >= 30) hit30 = true;
      }
      if (hit1) c.d1 += 1;
      if (hit3) c.d3 += 1;
      if (hit7) c.d7 += 1;
      if (hit14) c.d14 += 1;
      if (hit30) c.d30 += 1;
      cohorts.set(joinDay, c);
    }

    const cohortRows = [...cohorts.values()]
      .sort((a, b) => b.joinDay.localeCompare(a.joinDay))
      .slice(0, 60)
      .map((c) => ({
        ...c,
        ageDays: Math.max(0, dayDiffOslo(c.joinDay, todayDay)),
        d1Pct: c.size ? Math.round((c.d1 / c.size) * 100) : 0,
        d7Pct: c.size ? Math.round((c.d7 / c.size) * 100) : 0,
        d30Pct: c.size ? Math.round((c.d30 / c.size) * 100) : 0,
      }));

    return {
      cohorts: cohortRows,
      dailyActiveMembers: [...dauByDay.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-120),
    };
  } catch {
    return { cohorts: [], dailyActiveMembers: [] };
  }
}

export async function getAdminWarehouseExport(db, now = Date.now(), { days = 365, hours = 168 } = {}) {
  await ensureSpikeWarehouseTables(db);
  const clampedDays = Math.max(1, Math.min(1825, Math.round(Number(days || 365))));
  const clampedHours = Math.max(24, Math.min(720, Math.round(Number(hours || 168))));
  const minDay = osloDayOffset(clampedDays - 1, now);
  const { dayOslo, hourOslo } = formatOsloDayHour(now);

  // Ensure every historical day in `web_daily_visitors` and `web_hourly_visitors` is permanently rolled up first!
  const [hourlyRolled, dailyBackfilled] = await Promise.all([
    rollupHourlyVisitors(db, now, {}),
    rollupDailyArchive(db, now, {}),
  ]);

  const [archiveRes, eventsRes, spikeReport, retention, schoolRes, majorRes, totalMemRes] = await Promise.all([
    db.prepare(`
      SELECT * FROM web_daily_archive
      WHERE day_oslo >= ?
      ORDER BY day_oslo ASC
    `).bind(minDay).all().catch(() => ({ results: [] })),
    db.prepare(`
      SELECT day_oslo AS day, event, dim, auth_state AS authState, count
      FROM web_daily_events
      WHERE day_oslo >= ?
      ORDER BY day_oslo DESC, count DESC
      LIMIT 4000
    `).bind(minDay).all().catch(() => ({ results: [] })),
    getAdminSpikeReport(db, now, { hours: clampedHours }),
    computeCohortRetention(db, now),
    db.prepare(`
      SELECT COALESCE(NULLIF(TRIM(school), ''), 'unspecified') AS school, COUNT(*) AS members
      FROM profiles GROUP BY school ORDER BY members DESC LIMIT 30
    `).all().catch(() => ({ results: [] })),
    db.prepare(`
      SELECT COALESCE(NULLIF(TRIM(major), ''), 'unspecified') AS major, COUNT(*) AS members
      FROM profiles GROUP BY major ORDER BY members DESC LIMIT 30
    `).all().catch(() => ({ results: [] })),
    db.prepare(`
      SELECT COUNT(*) AS totalMembers,
        COALESCE(SUM(study_minutes), 0) AS totalStudyMinutes,
        COALESCE(SUM(completed), 0) AS totalCompleted,
        COALESCE(SUM(attempts), 0) AS totalAttempts
      FROM profiles
    `).first().catch(() => null),
  ]);

  const safeJsonParse = (s, fallback = []) => {
    try { return JSON.parse(String(s || '[]')); } catch { return fallback; }
  };

  return {
    schemaVersion: 2,
    exportedAt: new Date(now).toISOString(),
    todayDay: dayOslo,
    osloHour: hourOslo,
    retentionPolicy: {
      rawDailyVisitorHashesDays: 90,
      rawHourlyVisitorHashesDays: 30,
      permanentAggregates: [
        'web_daily_archive',
        'web_daily_events',
        'web_hourly_metrics',
        'web_hourly_courses',
        'question_telemetry_agg',
        'profile_daily_activity',
      ],
    },
    backfillStatus: {
      hourlyBucketsRolledUp: hourlyRolled,
      dailyArchiveDaysUpserted: dailyBackfilled,
    },
    memberTotals: {
      totalMembers: Number(totalMemRes?.totalMembers || 0),
      totalStudyMinutes: Number(totalMemRes?.totalStudyMinutes || 0),
      totalCompleted: Number(totalMemRes?.totalCompleted || 0),
      totalAttempts: Number(totalMemRes?.totalAttempts || 0),
      schools: (schoolRes?.results || []).map((r) => ({ school: String(r.school || ''), members: Number(r.members || 0) })),
      majors: (majorRes?.results || []).map((r) => ({ major: String(r.major || ''), members: Number(r.members || 0) })),
    },
    dailyArchive: (archiveRes?.results || []).map((r) => ({
      day: String(r.day_oslo || ''),
      anon: Number(r.anon || 0),
      authed: Number(r.authed || 0),
      total: Number(r.total || 0),
      startedRun: Number(r.started_run || 0),
      attempted: Number(r.attempted || 0),
      openedAuth: Number(r.opened_auth || 0),
      signedUp: Number(r.signed_up || 0),
      readNotes: Number(r.read_notes || 0),
      activeSec: Number(r.active_sec || 0),
      totalEvents: Number(r.total_events || 0),
      desktopVisitors: Number(r.desktop_visitors || 0),
      mobileVisitors: Number(r.mobile_visitors || 0),
      tabletVisitors: Number(r.tablet_visitors || 0),
      peakConcurrent: Number(r.peak_concurrent || 0),
      peakWorking: Number(r.peak_working || 0),
      aiPrompts: Number(r.ai_prompts || 0),
      newProfiles: Number(r.new_profiles || 0),
      dauAuthed: Number(r.dau_authed || 0),
      topCourses: safeJsonParse(r.top_courses_json, []),
      topReferrers: safeJsonParse(r.top_referrers_json, []),
      countries: safeJsonParse(r.countries_json, []),
    })),
    spikeReport,
    cohortRetention: retention.cohorts,
    dailyActiveMembers: retention.dailyActiveMembers,
    dailyEvents: (eventsRes?.results || []).map((r) => ({
      day: String(r.day || ''),
      event: String(r.event || ''),
      dim: String(r.dim || ''),
      authState: String(r.authState || 'anon'),
      count: Number(r.count || 0),
    })),
  };
}

export async function getAdminTelemetrySummary(db, now = Date.now()) {
  const todayDay = formatOsloDay(now);
  const start7d = osloDayOffset(6, now);
  const start14d = osloDayOffset(13, now);
  const start30d = osloDayOffset(29, now);
  try {
    const [dailyRows, eventRows, refRows, countryRows, deviceRows, spike48, archiveCntRow] = await Promise.all([
      db.prepare(`
        SELECT day_oslo AS day,
          SUM(CASE WHEN auth_state = 'anon' THEN 1 ELSE 0 END) AS anon,
          SUM(CASE WHEN auth_state = 'authed' THEN 1 ELSE 0 END) AS authed,
          COUNT(*) AS total,
          SUM(has_run) AS startedRun,
          SUM(has_attempt) AS attempted,
          SUM(has_auth_open) AS openedAuth,
          SUM(has_signup) AS signedUp,
          SUM(events) AS totalEvents,
          SUM(COALESCE(active_sec, 0)) AS activeSec,
          SUM(COALESCE(has_notes, 0)) AS readNotes
        FROM web_daily_visitors
        WHERE day_oslo >= ?
        GROUP BY day_oslo
        ORDER BY day_oslo ASC
      `).bind(start30d).all(),
      db.prepare(`
        SELECT event, dim,
          SUM(CASE WHEN auth_state = 'anon' THEN count ELSE 0 END) AS anon,
          SUM(CASE WHEN auth_state = 'authed' THEN count ELSE 0 END) AS authed,
          SUM(count) AS total
        FROM web_daily_events
        WHERE day_oslo >= ?
        GROUP BY event, dim
        ORDER BY total DESC
        LIMIT 300
      `).bind(start30d).all(),
      db.prepare(`
        SELECT referrer_host AS host, COUNT(*) AS visitors
        FROM web_daily_visitors
        WHERE day_oslo >= ?
        GROUP BY referrer_host
        ORDER BY visitors DESC
        LIMIT 10
      `).bind(start30d).all(),
      db.prepare(`
        SELECT country, COUNT(*) AS visitors
        FROM web_daily_visitors
        WHERE day_oslo >= ?
        GROUP BY country
        ORDER BY visitors DESC
        LIMIT 8
      `).bind(start30d).all(),
      db.prepare(`
        SELECT device,
          COUNT(*) AS visitors,
          SUM(has_run) AS startedRun,
          SUM(has_attempt) AS attempted,
          SUM(COALESCE(has_notes, 0)) AS readNotes,
          SUM(has_signup) AS signedUp,
          SUM(COALESCE(active_sec, 0)) AS activeSec
        FROM web_daily_visitors
        WHERE day_oslo >= ?
        GROUP BY device
      `).bind(start30d).all(),
      getAdminSpikeReport(db, now, { hours: 48 }).catch(() => null),
      db.prepare('SELECT COUNT(*) AS n FROM web_daily_archive').first().catch(() => null),
    ]);

    const byDay = new Map((dailyRows.results || []).map((r) => [r.day, {
      day: r.day,
      anon: Number(r.anon || 0),
      authed: Number(r.authed || 0),
      total: Number(r.total || 0),
      startedRun: Number(r.startedRun || 0),
      attempted: Number(r.attempted || 0),
      openedAuth: Number(r.openedAuth || 0),
      signedUp: Number(r.signedUp || 0),
      totalEvents: Number(r.totalEvents || 0),
      activeSec: Number(r.activeSec || 0),
      readNotes: Number(r.readNotes || 0),
    }]));

    const sumWindow = (minDay) => {
      const out = { anon: 0, authed: 0, total: 0, startedRun: 0, attempted: 0, openedAuth: 0, signedUp: 0, totalEvents: 0, activeSec: 0, readNotes: 0 };
      for (const [d, row] of byDay.entries()) {
        if (d >= minDay) {
          out.anon += row.anon;
          out.authed += row.authed;
          out.total += row.total;
          out.startedRun += row.startedRun;
          out.attempted += row.attempted;
          out.openedAuth += row.openedAuth;
          out.signedUp += row.signedUp;
          out.totalEvents += row.totalEvents;
          out.activeSec += row.activeSec;
          out.readNotes += row.readNotes;
        }
      }
      return out;
    };

    const daily14 = [];
    for (let i = 13; i >= 0; i--) {
      const d = osloDayOffset(i, now);
      const hit = byDay.get(d);
      daily14.push(hit || { day: d, anon: 0, authed: 0, total: 0, startedRun: 0, attempted: 0, openedAuth: 0, signedUp: 0, totalEvents: 0, activeSec: 0, readNotes: 0 });
    }

    const evs = eventRows.results || [];
    const pickTop = (eventName, limit = 8) => evs
      .filter((r) => r.event === eventName && r.dim)
      .sort((a, b) => Number(b.total || 0) - Number(a.total || 0))
      .slice(0, limit)
      .map((r) => ({ dim: r.dim, anon: Number(r.anon || 0), authed: Number(r.authed || 0), total: Number(r.total || 0) }));

    const sumEvent = (eventName) => evs
      .filter((r) => r.event === eventName)
      .reduce((acc, r) => ({
        anon: acc.anon + Number(r.anon || 0),
        authed: acc.authed + Number(r.authed || 0),
        total: acc.total + Number(r.total || 0),
      }), { anon: 0, authed: 0, total: 0 });

    const devices = { desktop: 0, mobile: 0, tablet: 0 };
    const deviceFunnel = [];
    for (const r of (deviceRows.results || [])) {
      const k = r.device === 'mobile' || r.device === 'tablet' ? r.device : 'desktop';
      devices[k] += Number(r.visitors || 0);
      deviceFunnel.push({
        device: k,
        visitors: Number(r.visitors || 0),
        startedRun: Number(r.startedRun || 0),
        attempted: Number(r.attempted || 0),
        readNotes: Number(r.readNotes || 0),
        signedUp: Number(r.signedUp || 0),
        activeSec: Number(r.activeSec || 0),
      });
    }
    deviceFunnel.sort((a, b) => b.visitors - a.visitors);

    // Aggregate active seconds by top-level surface category (runner, notes, course, exams, home, community, schedule, metrics, pdf)
    const surfaceTotals = new Map();
    for (const r of evs) {
      if (r.event !== 'active_sec' || !r.dim) continue;
      const cat = String(r.dim).split(':')[0] || 'other';
      const cur = surfaceTotals.get(cat) || { surface: cat, anon: 0, authed: 0, total: 0 };
      cur.anon += Number(r.anon || 0);
      cur.authed += Number(r.authed || 0);
      cur.total += Number(r.total || 0);
      surfaceTotals.set(cat, cur);
    }
    const activeBySurface = [...surfaceTotals.values()].sort((a, b) => b.total - a.total);

    return {
      todayDay,
      today: byDay.get(todayDay) || { day: todayDay, anon: 0, authed: 0, total: 0, startedRun: 0, attempted: 0, openedAuth: 0, signedUp: 0, totalEvents: 0, activeSec: 0, readNotes: 0 },
      last7d: sumWindow(start7d),
      last30d: sumWindow(start30d),
      daily14,
      windowStart14: start14d,
      events30d: {
        pageViews: sumEvent('page_view'),
        runsStarted: sumEvent('run_start'),
        questionsAttempted: sumEvent('question_attempt'),
        runsCompleted: sumEvent('run_complete'),
        desktopDownloads: sumEvent('desktop_download'),
        activeSec: sumEvent('active_sec'),
        clientErrors: sumEvent('client_error'),
        boxChecks: sumEvent('box_check'),
        hintsOpened: sumEvent('hint_open'),
        copies: sumEvent('copy_question'),
        padEvents: sumEvent('pad_event'),
        tourEvents: sumEvent('tour_event'),
        searchIntents: sumEvent('search_intent'),
        serverSignups: sumEvent('signup_server'),
      },
      activeBySurface,
      topActiveTargets: pickTop('active_sec', 10),
      runExits: pickTop('run_exit', 10),
      solutionReveals: pickTop('solution_reveal', 10),
      attemptOutcomes: pickTop('question_attempt', 12),
      boxCheckBreakdown: pickTop('box_check', 8),
      features: pickTop('feature_use', 16),
      padEvents: pickTop('pad_event', 10),
      tourEvents: pickTop('tour_event', 10),
      searchIntents: pickTop('search_intent', 12),
      examPapers: pickTop('exam_paper', 12),
      linkLands: pickTop('link_land', 10),
      clientErrors: pickTop('client_error', 10),
      cwvVitals: pickTop('cwv', 12),
      topPages: pickTop('page_view', 8),
      topTabs: pickTop('tab_view', 8),
      topCourses: pickTop('course_open', 8),
      topReferrers: (refRows.results || []).map((r) => ({ host: r.host || 'direct', visitors: Number(r.visitors || 0) })),
      countries: (countryRows.results || []).map((r) => ({ country: r.country || 'XX', visitors: Number(r.visitors || 0) })),
      devices,
      deviceFunnel,
      // New Pre-Exam Spike & Permanent Warehouse Intelligence
      archiveDaysCount: Number(archiveCntRow?.n || 0),
      hourly48: spike48?.hourly || [],
      peakConcurrent48h: Number(spike48?.peakConcurrent || 0),
      peakWorking48h: Number(spike48?.peakWorking || 0),
      peakHourVisitors48h: spike48?.peakHourVisitors || null,
      peakHourActive48h: spike48?.peakHourActive || null,
      hardestQuestions: (spike48?.hardestQuestions || []).slice(0, 12),
    };
  } catch {
    return null;
  }
}
