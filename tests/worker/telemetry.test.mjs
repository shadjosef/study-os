import test from 'node:test';
import assert from 'node:assert/strict';

import worker from '../../community/worker.mjs';
import {
  computeDailyVisitorHash,
  detectDeviceClass,
  formatOsloDay,
  formatOsloDayHour,
  getAdminSpikeReport,
  getAdminTelemetrySummary,
  getAdminWarehouseExport,
  normalizeDim,
  normalizePathDim,
  normalizeReferrerHost,
  recordAiActivity,
  recordPresenceSpike,
  recordServerSignup,
  recordSyncActivity,
  resetTelemetrySaltCacheForTest,
  rollupDailyArchive,
  rollupHourlyVisitors,
} from '../../community/telemetry.mjs';

const ALLOWED_ORIGIN = 'https://studyos.no';
const WORKER_URL = 'https://study-os-community.example.workers.dev';

function makeTelemetryMockDb() {
  const settings = new Map();
  const visitors = new Map();
  const events = new Map();
  const queries = [];

  return {
    settings,
    visitors,
    events,
    queries,
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
        async first() {
          queries.push({ op: 'first', sql, bound });
          if (sql.includes('FROM community_settings WHERE key = ?')) {
            const val = settings.get(bound[0]);
            return val !== undefined ? { value: val } : null;
          }
          return null;
        },
        async all() {
          queries.push({ op: 'all', sql, bound });
          if (sql.includes('FROM web_daily_visitors') && sql.includes('GROUP BY day_oslo')) {
            const minDay = bound[0];
            const byDay = new Map();
            for (const row of visitors.values()) {
              if (row.day_oslo < minDay) continue;
              const cur = byDay.get(row.day_oslo) || {
                day: row.day_oslo, anon: 0, authed: 0, total: 0,
                startedRun: 0, attempted: 0, openedAuth: 0, signedUp: 0, totalEvents: 0,
                activeSec: 0, readNotes: 0,
              };
              if (row.auth_state === 'authed') cur.authed += 1;
              else cur.anon += 1;
              cur.total += 1;
              cur.startedRun += row.has_run;
              cur.attempted += row.has_attempt;
              cur.openedAuth += row.has_auth_open;
              cur.signedUp += row.has_signup;
              cur.totalEvents += row.events;
              cur.activeSec += row.active_sec || 0;
              cur.readNotes += row.has_notes || 0;
              byDay.set(row.day_oslo, cur);
            }
            return { results: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)) };
          }
          if (sql.includes('FROM web_daily_events')) {
            const minDay = bound[0];
            const agg = new Map();
            for (const row of events.values()) {
              if (row.day_oslo < minDay) continue;
              const k = `${row.event}\0${row.dim}`;
              const cur = agg.get(k) || { event: row.event, dim: row.dim, anon: 0, authed: 0, total: 0 };
              if (row.auth_state === 'authed') cur.authed += row.count;
              else cur.anon += row.count;
              cur.total += row.count;
              agg.set(k, cur);
            }
            return { results: [...agg.values()].sort((a, b) => b.total - a.total) };
          }
          if (sql.includes('GROUP BY referrer_host')) {
            const minDay = bound[0];
            const map = new Map();
            for (const row of visitors.values()) {
              if (row.day_oslo < minDay) continue;
              map.set(row.referrer_host, (map.get(row.referrer_host) || 0) + 1);
            }
            return { results: [...map.entries()].map(([host, visitors]) => ({ host, visitors })) };
          }
          if (sql.includes('GROUP BY country')) {
            const minDay = bound[0];
            const map = new Map();
            for (const row of visitors.values()) {
              if (row.day_oslo < minDay) continue;
              map.set(row.country, (map.get(row.country) || 0) + 1);
            }
            return { results: [...map.entries()].map(([country, visitors]) => ({ country, visitors })) };
          }
          if (sql.includes('GROUP BY device')) {
            const minDay = bound[0];
            const map = new Map();
            for (const row of visitors.values()) {
              if (row.day_oslo < minDay) continue;
              const cur = map.get(row.device) || {
                device: row.device, visitors: 0, startedRun: 0, attempted: 0, readNotes: 0, signedUp: 0, activeSec: 0,
              };
              cur.visitors += 1;
              cur.startedRun += row.has_run || 0;
              cur.attempted += row.has_attempt || 0;
              cur.readNotes += row.has_notes || 0;
              cur.signedUp += row.has_signup || 0;
              cur.activeSec += row.active_sec || 0;
              map.set(row.device, cur);
            }
            return { results: [...map.values()] };
          }
          return { results: [] };
        },
        async run() {
          queries.push({ op: 'run', sql, bound });
          if (sql.includes('INSERT OR IGNORE INTO community_settings')) {
            if (!settings.has(bound[0])) settings.set(bound[0], bound[1]);
          } else if (sql.includes("DELETE FROM community_settings WHERE key LIKE 'telemetry_salt_%'")) {
            for (const k of [...settings.keys()]) {
              if (k.startsWith('telemetry_salt_') && k < bound[0]) settings.delete(k);
            }
          } else if (sql.includes('INSERT INTO web_daily_visitors')) {
            const [day_oslo, visitor_hash, country, device, auth_state, first_path, referrer_host, first_seen_at, last_seen_at, evCnt, has_run, has_attempt, has_auth_open, has_signup, active_sec = 0, has_notes = 0] = bound;
            const k = `${day_oslo}|${visitor_hash}`;
            const prev = visitors.get(k);
            if (!prev) {
              visitors.set(k, {
                day_oslo, visitor_hash, country, device, auth_state, first_path, referrer_host,
                first_seen_at, last_seen_at, events: evCnt, has_run, has_attempt, has_auth_open, has_signup,
                active_sec, has_notes,
              });
            } else {
              prev.auth_state = prev.auth_state === 'authed' || auth_state === 'authed' ? 'authed' : 'anon';
              prev.last_seen_at = last_seen_at;
              prev.events += evCnt;
              prev.has_run = Math.max(prev.has_run, has_run);
              prev.has_attempt = Math.max(prev.has_attempt, has_attempt);
              prev.has_auth_open = Math.max(prev.has_auth_open, has_auth_open);
              prev.has_signup = Math.max(prev.has_signup, has_signup);
              prev.active_sec = (prev.active_sec || 0) + (active_sec || 0);
              prev.has_notes = Math.max(prev.has_notes || 0, has_notes || 0);
            }
          } else if (sql.includes('INSERT INTO web_daily_events')) {
            const [day_oslo, event, dim, auth_state, delta, last_seen_at] = bound;
            const k = `${day_oslo}|${event}|${dim}|${auth_state}`;
            const prev = events.get(k);
            if (!prev) events.set(k, { day_oslo, event, dim, auth_state, count: delta, last_seen_at });
            else {
              prev.count += delta;
              prev.last_seen_at = last_seen_at;
            }
          }
          return { meta: { changes: 1 } };
        },
      };
      return stmt;
    },
  };
}

test('telemetry normalizers sanitize paths, dimensions, referrers, and devices cleanly', () => {
  assert.equal(normalizePathDim('/index.html?foo=1#bar'), '/');
  assert.equal(normalizePathDim('/bi-oslo.html?utm_source=ig'), '/bi-oslo.html');
  assert.equal(normalizePathDim('courses/acct-2527.html<script>'), '/courses/acct-2527.htmlscript');
  assert.equal(normalizeDim('Practice:ACCT-2527!@#'), 'practice:acct-2527');
  assert.equal(normalizeReferrerHost('https://www.google.com/search?q=bi+oslo'), 'google.com');
  assert.equal(normalizeReferrerHost('https://studyos.no/bi-oslo.html', 'studyos.no'), 'direct');
  assert.equal(normalizeReferrerHost('http://127.0.0.1:8765/'), 'direct');
  assert.equal(detectDeviceClass('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 390), 'mobile');
  assert.equal(detectDeviceClass('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 820), 'tablet');
  assert.equal(detectDeviceClass('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)', 1440), 'desktop');
});

test('daily visitor hashes are deterministic within a day, unlinkable across days, and never store raw IPs', async () => {
  resetTelemetrySaltCacheForTest();
  const db = makeTelemetryMockDb();
  const ip = '203.0.113.42';
  const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36';
  const h1 = await computeDailyVisitorHash(db, '2026-11-26', ip, ua);
  const h2 = await computeDailyVisitorHash(db, '2026-11-26', ip, ua);
  assert.equal(h1, h2);
  assert.equal(h1.length, 24);
  assert.ok(!h1.includes(ip));

  const hNextDay = await computeDailyVisitorHash(db, '2026-11-27', ip, ua);
  assert.notEqual(h1, hNextDay);
  // Old day salt must be purged automatically on rotation!
  assert.equal(db.settings.has('telemetry_salt_2026-11-26'), false);
  assert.equal(db.settings.has('telemetry_salt_2026-11-27'), true);
});

test('POST /t rejects untrusted origins and oversized bodies, filters bots, and aggregates anonymous funnel cleanly', async () => {
  resetTelemetrySaltCacheForTest();
  const db = makeTelemetryMockDb();
  const env = { WEB_ORIGIN: ALLOWED_ORIGIN, DB: db };

  // 1. Untrusted origin rejected with 403
  const badOrigin = await worker.fetch(new Request(`${WORKER_URL}/t`, {
    method: 'POST',
    headers: { Origin: 'https://evil.example', 'Content-Type': 'text/plain', 'User-Agent': 'Mozilla/5.0 Chrome/126' },
    body: JSON.stringify({ events: [{ event: 'page_view', dim: '/' }] }),
  }), env);
  assert.equal(badOrigin.status, 403);

  // 2. Oversized body (> 4096 bytes) rejected with 413
  const tooBig = await worker.fetch(new Request(`${WORKER_URL}/t`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'text/plain', 'User-Agent': 'Mozilla/5.0 Chrome/126' },
    body: JSON.stringify({ events: [{ event: 'page_view', dim: 'x'.repeat(5000) }] }),
  }), env);
  assert.equal(tooBig.status, 413);

  // 3. Bot UA silently ignored (204, zero DB writes)
  const botRes = await worker.fetch(new Request(`${WORKER_URL}/t`, {
    method: 'POST',
    headers: { Origin: ALLOWED_ORIGIN, 'Content-Type': 'text/plain', 'User-Agent': 'Googlebot/2.1', 'CF-Connecting-IP': '198.51.100.1' },
    body: JSON.stringify({ events: [{ event: 'page_view', dim: '/' }] }),
  }), env);
  assert.equal(botRes.status, 204);
  assert.equal(db.visitors.size, 0);

  // 4. Anonymous human visitor sends text/plain beacon (no preflight), starts run, attempts 2 Qs
  const humanUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';
  const req1 = new Request(`${WORKER_URL}/t`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      'Content-Type': 'text/plain;charset=UTF-8',
      'User-Agent': humanUa,
      'CF-Connecting-IP': '198.51.100.77',
    },
    body: JSON.stringify({
      auth: 'anon',
      path: '/bi-oslo.html',
      ref: 'https://www.google.com/search?q=bi+study+os',
      w: 1440,
      events: [
        { event: 'page_view', dim: '/bi-oslo.html' },
        { event: 'course_open', dim: 'acct-2527' },
        { event: 'run_start', dim: 'practice:acct-2527' },
        { event: 'question_attempt', dim: 'worksheet:pass' },
        { event: 'question_attempt', dim: 'worksheet:miss' },
        { event: 'active_sec', dim: 'notes:acct-2527', val: 45 },
        { event: 'active_sec', dim: 'runner:acct-2527', val: 90 },
        { event: 'run_exit', dim: 'acct-2527:partial' },
        { event: 'feature_use', dim: 'swap_home' },
        { event: 'link_land', dim: 'course:acct-2527:ch' },
        { event: 'box_check', dim: 'auto_ok' },
        { event: 'cwv', dim: 'lcp:good:/bi-oslo.html' },
        { event: 'cwv', dim: 'cls:good:/bi-oslo.html' },
        { event: 'not_allowed_event', dim: 'drop_me' },
      ],
    }),
  });
  Object.defineProperty(req1, 'cf', { value: { country: 'NO' } });
  const ok1 = await worker.fetch(req1, env);
  assert.equal(ok1.status, 204);
  assert.equal(db.visitors.size, 1);

  // Verify zero raw IP stored anywhere in DB
  for (const row of db.visitors.values()) {
    assert.ok(!JSON.stringify(row).includes('198.51.100.77'));
    assert.equal(row.country, 'NO');
    assert.equal(row.referrer_host, 'google.com');
    assert.equal(row.auth_state, 'anon');
    assert.equal(row.has_run, 1);
    assert.equal(row.has_attempt, 1);
  }

  // 5. Admin summary reports exact counts & 14-day Oslo series
  const summary = await getAdminTelemetrySummary(db, Date.now());
  assert.equal(summary.todayDay, formatOsloDay(Date.now()));
  assert.equal(summary.today.anon, 1);
  assert.equal(summary.today.authed, 0);
  assert.equal(summary.today.startedRun, 1);
  assert.equal(summary.today.attempted, 1);
  assert.equal(summary.today.activeSec, 135);
  assert.equal(summary.today.readNotes, 1);
  assert.equal(summary.events30d.questionsAttempted.anon, 2);
  assert.equal(summary.activeBySurface[0].surface, 'runner');
  assert.equal(summary.activeBySurface[0].total, 90);
  assert.equal(summary.runExits[0].dim, 'acct-2527:partial');
  assert.equal(summary.features[0].dim, 'swap_home');
  assert.equal(summary.linkLands[0].dim, 'course:acct-2527:ch');
  assert.equal(summary.boxCheckBreakdown[0].dim, 'auto_ok');
  assert.ok(summary.cwvVitals.some((r) => r.dim === 'lcp:good:/bi-oslo.html' && r.total === 1));
  assert.ok(summary.cwvVitals.some((r) => r.dim === 'cls:good:/bi-oslo.html' && r.total === 1));
  assert.equal(summary.deviceFunnel[0].device, 'desktop');
  assert.equal(summary.deviceFunnel[0].activeSec, 135);
  assert.equal(summary.topPages[0].dim, '/bi-oslo.html');
  assert.equal(summary.topReferrers[0].host, 'google.com');
  assert.equal(summary.countries[0].country, 'NO');
  assert.equal(summary.daily14.length, 14);
});

test('Permanent spike warehouse captures hourly buckets, per-course load, question psychometrics, peak concurrency, server signups & never prunes web_daily_events', async () => {
  resetTelemetrySaltCacheForTest();
  const hourlyMetrics = new Map();
  const hourlyVisitors = new Map();
  const hourlyCourses = new Map();
  const qAgg = new Map();
  const dailyArchive = new Map();
  const dailyActivity = new Map();
  const dailyEvents = new Map();
  const dailyVisitors = new Map();
  const settings = new Map();
  const deletedSql = [];

  const db = {
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) { bound = args; return stmt; },
        async first() {
          if (sql.includes('FROM community_settings WHERE key = ?')) {
            const v = settings.get(bound[0]);
            return v !== undefined ? { value: v } : null;
          }
          if (sql.includes('FROM presence')) {
            return { activeNow: 18, workingNow: 14 };
          }
          if (sql.includes('FROM profile_daily_activity WHERE day_oslo = ?')) {
            const cur = dailyActivity.get(`${bound[0]}|${bound[1]}`);
            return cur ? { surfaces_csv: cur.surfaces_csv } : null;
          }
          if (sql.includes('SELECT COUNT(*) AS n FROM web_daily_archive')) {
            return { n: dailyArchive.size };
          }
          return null;
        },
        async all() {
          if (sql.includes('FROM web_hourly_visitors')) {
            const byKey = new Map();
            for (const r of hourlyVisitors.values()) {
              const k = `${r.day_oslo}|${r.hour_oslo}`;
              const c = byKey.get(k) || { day_oslo: r.day_oslo, hour_oslo: r.hour_oslo, unique_visitors: 0, anon_visitors: 0, authed_visitors: 0 };
              c.unique_visitors += 1;
              if (r.auth_state === 'authed') c.authed_visitors += 1;
              else c.anon_visitors += 1;
              byKey.set(k, c);
            }
            return { results: [...byKey.values()] };
          }
          if (sql.includes('FROM web_hourly_metrics') && sql.includes('GROUP BY day_oslo')) {
            const byD = new Map();
            for (const r of hourlyMetrics.values()) {
              const c = byD.get(r.day_oslo) || { day_oslo: r.day_oslo, peak_concurrent: 0, peak_working: 0, ai_prompts: 0 };
              c.peak_concurrent = Math.max(c.peak_concurrent, r.peak_concurrent || 0);
              c.peak_working = Math.max(c.peak_working, r.peak_working || 0);
              c.ai_prompts += r.ai_prompts || 0;
              byD.set(r.day_oslo, c);
            }
            return { results: [...byD.values()] };
          }
          if (sql.includes('FROM web_hourly_metrics')) {
            return { results: [...hourlyMetrics.values()] };
          }
          if (sql.includes('FROM web_hourly_courses')) {
            return {
              results: [...hourlyCourses.values()].map((r) => ({
                day: r.day_oslo, hour: r.hour_oslo, courseId: r.course_id,
                runsStarted: r.runs_started, attempts: r.attempts, passCount: r.pass_count,
                missCount: r.miss_count, notesOpens: r.notes_opens, activeSec: r.active_sec, aiPrompts: r.ai_prompts,
              })),
            };
          }
          if (sql.includes('FROM question_telemetry_agg')) {
            return {
              results: [...qAgg.values()].map((r) => ({
                courseId: r.course_id, questionId: r.question_id, attempts: r.attempts,
                passCount: r.pass_count, missCount: r.miss_count, hints: r.hints,
                reveals: r.reveals, totalActiveSec: r.total_active_sec, lastSeenAt: r.last_seen_at,
              })),
            };
          }
          if (sql.includes('FROM web_daily_archive')) {
            return { results: [...dailyArchive.values()] };
          }
          if (sql.includes('FROM web_daily_visitors') && sql.includes('GROUP BY day_oslo') && !sql.includes('referrer_host') && !sql.includes('country')) {
            const byD = new Map();
            for (const r of dailyVisitors.values()) {
              const c = byD.get(r.day_oslo) || {
                day_oslo: r.day_oslo, anon: 0, authed: 0, total: 0, started_run: 0, attempted: 0,
                opened_auth: 0, signed_up: 0, read_notes: 0, active_sec: 0, total_events: 0,
                desktop_visitors: 0, mobile_visitors: 0, tablet_visitors: 0,
              };
              c.total += 1;
              if (r.auth_state === 'authed') c.authed += 1; else c.anon += 1;
              c.started_run += r.has_run || 0;
              c.attempted += r.has_attempt || 0;
              c.active_sec += r.active_sec || 0;
              if (r.device === 'desktop') c.desktop_visitors += 1;
              byD.set(r.day_oslo, c);
            }
            return { results: [...byD.values()] };
          }
          if (sql.includes('FROM profile_daily_activity') && sql.includes('GROUP BY day_oslo')) {
            const byD = new Map();
            for (const r of dailyActivity.values()) byD.set(r.day_oslo, (byD.get(r.day_oslo) || 0) + 1);
            return { results: [...byD.entries()].map(([day_oslo, dau_authed]) => ({ day_oslo, dau_authed })) };
          }
          if (sql.includes('FROM profile_daily_activity')) {
            return { results: [...dailyActivity.values()] };
          }
          return { results: [] };
        },
        async run() {
          if (sql.startsWith('DELETE')) deletedSql.push(sql);
          if (sql.includes('INSERT OR IGNORE INTO community_settings')) {
            if (!settings.has(bound[0])) settings.set(bound[0], bound[1]);
          } else if (sql.includes('INSERT INTO web_daily_visitors')) {
            const [day_oslo, visitor_hash, country, device, auth_state, first_path, referrer_host, first_seen_at, last_seen_at, evCnt, has_run, has_attempt, has_auth_open, has_signup, active_sec, has_notes] = bound;
            dailyVisitors.set(`${day_oslo}|${visitor_hash}`, {
              day_oslo, visitor_hash, country, device, auth_state, first_path, referrer_host,
              first_seen_at, last_seen_at, events: evCnt, has_run, has_attempt, has_auth_open, has_signup, active_sec, has_notes,
            });
          } else if (sql.includes('INSERT INTO web_hourly_visitors')) {
            const [day_oslo, hour_oslo, visitor_hash, auth_state, first_seen_at] = bound;
            hourlyVisitors.set(`${day_oslo}|${hour_oslo}|${visitor_hash}`, { day_oslo, hour_oslo, visitor_hash, auth_state, first_seen_at });
          } else if (sql.includes('INSERT INTO web_hourly_metrics') && sql.includes('page_views')) {
            const [day_oslo, hour_oslo, pv, rs, rc, qa, qp, qm, ho, sr, no, su, ao, asec, pad, ce, de, me, te, upd] = bound;
            const k = `${day_oslo}|${hour_oslo}`;
            const cur = hourlyMetrics.get(k) || {
              day_oslo, hour_oslo, unique_visitors: 0, anon_visitors: 0, authed_visitors: 0,
              requests: 0, page_views: 0, runs_started: 0, runs_completed: 0,
              questions_attempted: 0, questions_pass: 0, questions_miss: 0, hints_opened: 0,
              solution_reveals: 0, notes_opens: 0, signups: 0, auth_opens: 0, active_sec: 0,
              ai_prompts: 0, pad_events: 0, client_errors: 0, desktop_events: 0, mobile_events: 0,
              tablet_events: 0, peak_concurrent: 0, peak_working: 0, updated_at: 0,
            };
            cur.requests += 1; cur.page_views += pv; cur.runs_started += rs; cur.runs_completed += rc;
            cur.questions_attempted += qa; cur.questions_pass += qp; cur.questions_miss += qm;
            cur.hints_opened += ho; cur.solution_reveals += sr; cur.notes_opens += no;
            cur.signups += su; cur.auth_opens += ao; cur.active_sec += asec; cur.pad_events += pad;
            cur.client_errors += ce; cur.desktop_events += de; cur.mobile_events += me; cur.tablet_events += te;
            cur.updated_at = upd;
            hourlyMetrics.set(k, cur);
          } else if (sql.includes('INSERT INTO web_hourly_metrics') && sql.includes('peak_concurrent')) {
            const [day_oslo, hour_oslo, pc, pw, upd] = bound;
            const k = `${day_oslo}|${hour_oslo}`;
            const cur = hourlyMetrics.get(k) || { day_oslo, hour_oslo, peak_concurrent: 0, peak_working: 0, ai_prompts: 0, signups: 0, unique_visitors: 0, anon_visitors: 0, authed_visitors: 0 };
            cur.peak_concurrent = Math.max(cur.peak_concurrent || 0, pc);
            cur.peak_working = Math.max(cur.peak_working || 0, pw);
            cur.updated_at = upd;
            hourlyMetrics.set(k, cur);
          } else if (sql.includes('INSERT INTO web_hourly_metrics') && sql.includes('ai_prompts')) {
            const [day_oslo, hour_oslo, upd] = bound;
            const k = `${day_oslo}|${hour_oslo}`;
            const cur = hourlyMetrics.get(k) || { day_oslo, hour_oslo, ai_prompts: 0 };
            cur.ai_prompts = (cur.ai_prompts || 0) + 1;
            cur.updated_at = upd;
            hourlyMetrics.set(k, cur);
          } else if (sql.includes('INSERT INTO web_hourly_metrics') && sql.includes('unique_visitors')) {
            const [day_oslo, hour_oslo, uv, av, auv, upd] = bound;
            const k = `${day_oslo}|${hour_oslo}`;
            const cur = hourlyMetrics.get(k) || { day_oslo, hour_oslo };
            cur.unique_visitors = Math.max(cur.unique_visitors || 0, uv);
            cur.anon_visitors = Math.max(cur.anon_visitors || 0, av);
            cur.authed_visitors = Math.max(cur.authed_visitors || 0, auv);
            cur.updated_at = upd;
            hourlyMetrics.set(k, cur);
          } else if (sql.includes('INSERT INTO web_hourly_courses') && sql.includes('runs_started')) {
            const [day_oslo, hour_oslo, course_id, rs, att, pc, mc, no, asec, upd] = bound;
            const k = `${day_oslo}|${hour_oslo}|${course_id}`;
            const cur = hourlyCourses.get(k) || { day_oslo, hour_oslo, course_id, runs_started: 0, attempts: 0, pass_count: 0, miss_count: 0, notes_opens: 0, active_sec: 0, ai_prompts: 0 };
            cur.runs_started += rs; cur.attempts += att; cur.pass_count += pc; cur.miss_count += mc;
            cur.notes_opens += no; cur.active_sec += asec; cur.updated_at = upd;
            hourlyCourses.set(k, cur);
          } else if (sql.includes('INSERT INTO web_hourly_courses') && sql.includes('ai_prompts')) {
            const [day_oslo, hour_oslo, course_id, upd] = bound;
            const k = `${day_oslo}|${hour_oslo}|${course_id}`;
            const cur = hourlyCourses.get(k) || { day_oslo, hour_oslo, course_id, runs_started: 0, attempts: 0, pass_count: 0, miss_count: 0, notes_opens: 0, active_sec: 0, ai_prompts: 0 };
            cur.ai_prompts += 1; cur.updated_at = upd;
            hourlyCourses.set(k, cur);
          } else if (sql.includes('INSERT INTO question_telemetry_agg')) {
            const [course_id, question_id, att, pc, mc, h, r, sec, upd] = bound;
            const k = `${course_id}|${question_id}`;
            const cur = qAgg.get(k) || { course_id, question_id, attempts: 0, pass_count: 0, miss_count: 0, hints: 0, reveals: 0, total_active_sec: 0, last_seen_at: 0 };
            cur.attempts += att; cur.pass_count += pc; cur.miss_count += mc;
            cur.hints += h; cur.reveals += r; cur.total_active_sec += sec; cur.last_seen_at = upd;
            qAgg.set(k, cur);
          } else if (sql.includes('INSERT INTO web_daily_archive') && sql.includes('desktop_visitors')) {
            const [day_oslo, anon, authed, total, sr, att, oa, su, rn, asec, te, dv, mv, tv, pc, pw, aip, dau, tc, tr, ct, upd] = bound;
            dailyArchive.set(day_oslo, {
              day_oslo, anon, authed, total, started_run: sr, attempted: att, opened_auth: oa, signed_up: su,
              read_notes: rn, active_sec: asec, total_events: te, desktop_visitors: dv, mobile_visitors: mv,
              tablet_visitors: tv, peak_concurrent: pc, peak_working: pw, ai_prompts: aip, dau_authed: dau,
              top_courses_json: tc, top_referrers_json: tr, countries_json: ct, updated_at: upd,
            });
          } else if (sql.includes('INSERT INTO profile_daily_activity')) {
            const [day_oslo, profile_id] = bound;
            const k = `${day_oslo}|${profile_id}`;
            const cur = dailyActivity.get(k) || { day_oslo, profile_id, surfaces_csv: 'web', sync_count: 0, presence_pings: 0, ai_prompts: 0 };
            if (sql.includes('presence_pings')) { cur.presence_pings += 1; cur.surfaces_csv = bound[4]; }
            if (sql.includes('sync_count')) { cur.sync_count += 1; cur.surfaces_csv = bound[8]; }
            if (sql.includes('ai_prompts')) { cur.ai_prompts += 1; }
            dailyActivity.set(k, cur);
          } else if (sql.includes('INSERT INTO web_daily_events')) {
            const [day_oslo, event, dim, auth_state, delta] = bound;
            const k = `${day_oslo}|${event}|${dim}|${auth_state}`;
            dailyEvents.set(k, (dailyEvents.get(k) || 0) + (typeof delta === 'number' ? delta : 1));
          }
          return { meta: { changes: 1 } };
        },
      };
      return stmt;
    },
  };

  const env = { WEB_ORIGIN: ALLOWED_ORIGIN, DB: db };
  const now = Date.now();
  const { dayOslo, hourOslo } = formatOsloDayHour(now);
  assert.ok(hourOslo >= 0 && hourOslo <= 23);

  // Send rich client telemetry with question psychometrics + Pad + Tour + Search intent
  const req = new Request(`${WORKER_URL}/t`, {
    method: 'POST',
    headers: {
      Origin: ALLOWED_ORIGIN,
      'Content-Type': 'text/plain;charset=UTF-8',
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Chrome/126.0',
      'CF-Connecting-IP': '198.51.100.88',
    },
    body: JSON.stringify({
      auth: 'authed',
      path: '/',
      w: 1440,
      events: [
        { event: 'run_start', dim: 'exam:ob-2537', course: 'ob-2537' },
        { event: 'exam_paper', dim: 'ob-2537:mock4:blind', course: 'ob-2537' },
        { event: 'question_attempt', dim: 'mcq:miss', course: 'ob-2537', qid: 'ob-q27', sec: 64 },
        { event: 'hint_open', dim: 'ob-2537:mcq', course: 'ob-2537', qid: 'ob-q27' },
        { event: 'pad_event', dim: 'pair_open', course: 'ob-2537' },
        { event: 'tour_event', dim: 'guide_open:pad' },
        { event: 'search_intent', dim: 'emnebase:exc3460' },
        { event: 'active_sec', dim: 'runner:ob-2537', val: 120 },
      ],
    }),
  });
  Object.defineProperty(req, 'cf', { value: { country: 'NO' } });
  const res = await worker.fetch(req, env);
  assert.equal(res.status, 204);

  // Verify server-side hooks: presence peak concurrency, Desktop sync surface, AI prompt & server signup
  await recordPresenceSpike({ db, profileId: 'p1', mode: 'working', activity: 'EXC 3460 Mock #4', client: 'desktop', now });
  await recordSyncActivity({ db, profileId: 'p1', studyMinutes: 240, completed: 42, attempts: 50, accuracy: 84, client: 'desktop', now });
  await recordAiActivity({ db, profileId: 'p1', courseId: 'ob-2537', now });
  await recordServerSignup({ db, profileId: 'p2', method: 'oauth_google', client: 'mobile', now });

  // Verify daily salt rotation NEVER deletes web_daily_events!
  assert.equal(deletedSql.some((s) => s.includes('DELETE FROM web_daily_events')), false);

  // Verify spike report & full warehouse export
  const spike = await getAdminSpikeReport(db, now, { hours: 48 });
  assert.equal(spike.peakConcurrent, 18);
  assert.equal(spike.peakWorking, 14);
  assert.equal(spike.hardestQuestions.length, 1);
  assert.equal(spike.hardestQuestions[0].courseId, 'ob-2537');
  assert.equal(spike.hardestQuestions[0].questionId, 'ob-q27');
  assert.equal(spike.hardestQuestions[0].missRatePct, 100);
  assert.equal(spike.hardestQuestions[0].hints, 1);
  assert.equal(spike.hardestQuestions[0].avgActiveSec, 64);

  const curCourseHr = spike.hourlyCourses.find((r) => r.courseId === 'ob-2537' && r.day === dayOslo && r.hour === hourOslo);
  assert.ok(curCourseHr);
  assert.equal(curCourseHr.runsStarted, 1);
  assert.equal(curCourseHr.attempts, 1);
  assert.equal(curCourseHr.missCount, 1);
  assert.equal(curCourseHr.activeSec, 120);
  assert.equal(curCourseHr.aiPrompts, 1);

  const rolledH = await rollupHourlyVisitors(db, now);
  assert.ok(rolledH >= 1);
  const rolledD = await rollupDailyArchive(db, now);
  assert.ok(rolledD >= 1);

  const wh = await getAdminWarehouseExport(db, now, { days: 365, hours: 72 });
  assert.equal(wh.schemaVersion, 2);
  assert.ok(wh.retentionPolicy.permanentAggregates.includes('web_daily_archive'));
  assert.ok(wh.retentionPolicy.permanentAggregates.includes('web_daily_events'));
  assert.ok(wh.dailyArchive.some((d) => d.day === dayOslo && d.peakConcurrent === 18));
  assert.ok(dailyActivity.get(`${dayOslo}|p1`)?.surfaces_csv?.includes('desktop'));
});
