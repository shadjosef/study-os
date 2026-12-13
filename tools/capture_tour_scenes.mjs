#!/usr/bin/env node
/**
 * Captures 17 real, razor-sharp retina Study-OS UI scenes from live Desktop (http://127.0.0.1:8765/)
 * for the Screen-Studio zoomy Interactive Walkthrough, and compresses them to crisp WebP via cwebp.
 *
 * Non-destructive: uses an isolated temporary Chromium profile and never mutates saved Study-OS data.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'app', 'public', 'img', 'tour');
const BASE_URL = process.env.STUDY_OS_URL || 'http://127.0.0.1:8765';
const ADMIN_TOKEN_PATH = path.join(os.homedir(), '.config', 'study-os', 'admin-token');

async function loadPlaywright() {
  const candidates = [
    path.join(os.homedir(), '.npm-global', 'lib', 'node_modules', 'playwright', 'index.mjs'),
    path.join(os.homedir(), '.npm-global', 'lib', 'node_modules', 'playwright', 'index.js'),
    'playwright',
  ];
  for (const c of candidates) {
    try {
      const mod = await import(c.startsWith('/') ? pathToFileURL(c).href : c);
      return mod.default || mod;
    } catch {}
  }
  throw new Error('Could not load Playwright module.');
}

function saveWebp(pngPath, webpPath) {
  execFileSync('cwebp', ['-quiet', '-q', '86', '-m', '6', '-resize', '1280', '0', pngPath, '-o', webpPath]);
  try { fs.unlinkSync(pngPath); } catch {}
  return fs.statSync(webpPath).size;
}

async function waitQuiet(page, ms = 450) {
  await page.waitForTimeout(ms);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const pw = await loadPlaywright();
  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const browser = await pw.chromium.launch({
    executablePath: fs.existsSync(chromePath) ? chromePath : undefined,
    headless: true,
    args: ['--disable-gpu-sandbox', '--font-render-hinting=none'],
  });

  const adminToken = fs.existsSync(ADMIN_TOKEN_PATH) ? fs.readFileSync(ADMIN_TOKEN_PATH, 'utf8').trim() : '';

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
  });
  const page = await context.newPage();

  await page.addInitScript(({ tok }) => {
    try {
      localStorage.setItem('study-os-theme-v2', JSON.stringify({ theme: 'light', pdfDark: true }));
      localStorage.setItem('study-os-lang-v1', 'en');
      localStorage.setItem('study-os-spotlight-tour-v2', 'done');
      localStorage.setItem('study-os-ref-o-tip-v1', '1');
      localStorage.setItem('study-os-welcome-dismissed-v1', '1');
      sessionStorage.setItem('study-os-demo', '1');
      if (tok) localStorage.setItem('study-os-community-profile', tok);
    } catch {}
  }, { tok: adminToken });

  const results = [];
  const snap = async (name) => {
    const tmpPng = path.join(OUT_DIR, `${name}.tmp.png`);
    const outWebp = path.join(OUT_DIR, `${name}.webp`);
    await page.screenshot({ path: tmpPng, fullPage: false });
    const bytes = saveWebp(tmpPng, outWebp);
    results.push({ name: `${name}.webp`, bytes });
    console.log(`  ✓ img/tour/${name}.webp (${Math.round(bytes / 1024)} KB)`);
  };

  console.log(`Capturing Study-OS retina scenes from ${BASE_URL}...`);
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForSelector('#up-next-hero', { timeout: 15_000 });
  await waitQuiet(page, 1800);

  await page.evaluate(() => {
    document.querySelectorAll('dialog[open]').forEach((d) => {
      try { d.close(); } catch {}
    });
    // Hide floating continuity handoff toast purely visually during clean tour scene capture
    const st = document.createElement('style');
    st.textContent = '.study-pad-handoff, #study-pad-handoff-bar { display: none !important; }';
    document.head.appendChild(st);
  });
  await waitQuiet(page, 300);

  // 1A: Home Command Center (clean beauty framing)
  await page.evaluate(() => {
    const debt = document.querySelector('.sched-debt-banner');
    if (debt) debt.style.display = 'none';
    window.scrollTo(0, 0);
  });
  await waitQuiet(page, 250);
  await snap('home-1');

  // 1B: Command-K Quick Jump Palette open over Home
  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
  });
  await waitQuiet(page, 450);
  const palInput = page.locator('dialog[open] input[type="search"], dialog[open] input[type="text"]').first();
  if (await palInput.isVisible().catch(() => false)) {
    await palInput.fill('EXC 3460');
    await waitQuiet(page, 450);
  }
  await snap('home-2');
  await page.keyboard.press('Escape').catch(() => {});
  await waitQuiet(page, 250);

  // 2A / 2B / 2C: REAL Exercise Runner (MCQ!) -> Press O Split-Screen Reference -> Map & Instant MCQ Answer!
  // Open Exams -> click an EXC 3460 Guided Practice mock so we get a crisp MCQ with 1-5 choices AND rich OB Reference!
  await page.evaluate(async () => {
    await window.StudyApp?.navigate?.('exams');
    window.scrollTo(0, 0);
  });
  await waitQuiet(page, 700);
  // Switch Exams mode to Guided Practice so Split Reference opens freely (unblocked by closed-book exam lock!)
  await page.evaluate(() => {
    const guided = document.querySelector('[data-exam-style="guided"]');
    if (guided) guided.click();
  });
  await waitQuiet(page, 300);
  // Launch an EXC 3460 practice run (or click Official BI Sample Exam Guided)
  const sampleBtn = page.locator('#exams-root .exam-course-card').filter({ hasText: 'EXC 3460' }).locator('button:has-text("Start"), button:has-text("Retry"), button:has-text("Practice"), button:has-text("Review"), button:has-text("Open")').first();
  if (await sampleBtn.isVisible().catch(() => false)) {
    await sampleBtn.click();
    await waitQuiet(page, 800);
  }
  const runnerVisible = await page.locator('#view-runner:not([hidden])').isVisible().catch(() => false);
  if (!runnerVisible) {
    await page.evaluate(async () => { await window.StudyApp?.navigate?.('home'); });
    await waitQuiet(page, 400);
    await page.locator('#hero-active-block').click();
  }
  await page.waitForSelector('#view-runner:not([hidden])', { timeout: 12_000 }).catch(() => {});
  await waitQuiet(page, 900);

  // Scene 2A: Runner clean solo view (inline reference CLOSED)
  await page.evaluate(() => {
    if (document.body.classList.contains('runner-split-ref')) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', bubbles: true, cancelable: true }));
    }
    const tip = document.getElementById('runner-ref-o-tip');
    if (tip) tip.remove();
  });
  await waitQuiet(page, 400);
  await snap('ref-o-1');

  // Scene 2B: Press 'o' to expand REAL Split-Screen Reference side-by-side!
  await page.keyboard.press('o');
  await waitQuiet(page, 850);
  const splitNow = await page.evaluate(() => document.body.classList.contains('runner-split-ref'));
  if (!splitNow) {
    await page.evaluate(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', bubbles: true, cancelable: true }));
    });
    await waitQuiet(page, 750);
  }
  await snap('ref-o-2');

  // Scene 2C: Click REAL Map tab inside Split Reference + select an MCQ choice visually (zero backend write)
  await page.evaluate(() => {
    const mapBtn = [...document.querySelectorAll('button')]
      .find((b) => /^map$/i.test((b.textContent || '').trim()) && b.offsetParent !== null);
    if (mapBtn) mapBtn.click();
    const mcqOpts = [...document.querySelectorAll('.mcq-opt, .mcq-choice, .mcq-option, [data-mcq-choice], .answer-choice')];
    if (mcqOpts[1]) mcqOpts[1].classList.add('selected', 'is-selected', 'correct', 'is-correct');
  });
  await waitQuiet(page, 600);
  await snap('ref-o-3');

  // Scene 8A: Adamlite AI Tutor side drawer open right beside the live Runner!
  await page.evaluate(() => {
    // Close split-ref first so Runner + Adamlite look crisp and balanced
    if (document.body.classList.contains('runner-split-ref')) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', bubbles: true, cancelable: true }));
    }
  });
  await waitQuiet(page, 300);
  await page.evaluate(() => {
    window.StudyAiTutor?.open?.();
    if (!document.querySelector('#ai-tutor-pane:not([hidden])')) {
      document.getElementById('hdr-al-btn')?.click?.();
    }
  });
  await waitQuiet(page, 650);
  await snap('tools-1');
  await page.evaluate(() => { window.StudyAiTutor?.close?.(); });
  await waitQuiet(page, 250);

  // Return cleanly to Home without saving ephemeral run state
  await page.evaluate(async () => {
    try { window.StudyRunner?.discardPausedRun?.(); } catch {}
    await window.StudyApp?.navigate?.('home');
  });
  await waitQuiet(page, 500);

  // Scene 3A: Focus Engine Bar running wave
  await page.evaluate(() => {
    const debt = document.querySelector('.sched-debt-banner');
    if (debt) debt.style.display = 'none';
    const pill = document.getElementById('global-work-pill');
    if (pill) pill.classList.add('is-working', 'active');
    const lbl = document.getElementById('global-work-lbl');
    if (lbl) lbl.textContent = '48:20 / 50m';
    const act = document.getElementById('global-work-action-btn');
    if (act) act.textContent = 'Take 10m break';
    window.scrollTo(0, 0);
  });
  await waitQuiet(page, 250);
  await snap('timer-1');

  // Scene 3B: Real Visual Break Session Debrief Modal (with Accuracy Ring, 7d benchmark tick, Beat-AI & wave sparkline!)
  await page.evaluate(() => {
    const modal = document.getElementById('break-modal');
    const perf = document.getElementById('break-performance');
    const cd = document.getElementById('break-countdown-lbl');
    const ratio = document.getElementById('break-ratio-note');
    if (cd) cd.textContent = '09:42';
    if (ratio) ratio.textContent = 'Earned 10m off-screen break · 5.9:1 work:break ratio';
    if (perf && window.StudyUI?.renderBreakPerformanceHtml) {
      perf.hidden = false;
      perf.innerHTML = window.StudyUI.renderBreakPerformanceHtml({
        current: {
          seconds: 3000,
          elapsedSec: 3000,
          focusMin: 50,
          count: 18,
          score: 15,
          beatAi: 14,
          clean: 16,
          hints: 1,
          refs: 1,
          label: 'Wave 3 (Current)',
        },
        rows: [
          { seconds: 3000, elapsedSec: 3000, focusMin: 50, count: 18, score: 15, beatAi: 14, clean: 16, label: 'Wave 3' },
          { seconds: 3000, elapsedSec: 3000, focusMin: 50, count: 16, score: 12, beatAi: 11, clean: 13, label: 'Wave 2' },
          { seconds: 2520, elapsedSec: 2520, focusMin: 42, count: 14, score: 10, beatAi: 9, clean: 11, label: 'Wave 1' },
        ],
        todayFocusMin: 142,
        todayBreakMin: 24,
        todayWaves: 3,
        benchmark: {
          last7: { accPct: 76, beatAiPct: 68, cleanPct: 79, upi: 81 },
          today: { activeMin: 142, targetMin: 270 },
          overall: { accPct: 75, upi: 81 },
        },
      });
    }
    if (modal && !modal.open) modal.showModal();
  });
  await waitQuiet(page, 450);
  await snap('timer-2');
  await page.evaluate(() => {
    const modal = document.getElementById('break-modal');
    if (modal?.open) modal.close();
  });
  await waitQuiet(page, 250);

  // Scene 4A & 4B: WISEflow Exams Hub Hero + Course Exam Papers
  await page.evaluate(async () => {
    await window.StudyApp?.navigate?.('exams');
    window.scrollTo(0, 0);
  });
  await waitQuiet(page, 700);
  await snap('exams-1');

  await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#exams-root .exam-course-card')];
    const target = cards.find((c) => /EXC 3460|Organizational Behavior/i.test(c.textContent || '')) || cards[0];
    if (target) {
      const y = target.getBoundingClientRect().top + window.scrollY - 78;
      window.scrollTo(0, Math.max(260, y));
    } else {
      window.scrollTo(0, 420);
    }
  });
  await waitQuiet(page, 400);
  await snap('exams-2');

  // Scene 5A & 5B: Full 3-Pane Living Notes (EXC 3460) + Outline Search with hits + Concept Bridge Card
  await page.evaluate(async () => {
    await window.StudyApp?.navigate?.('references');
    window.scrollTo(0, 0);
  });
  await waitQuiet(page, 900);
  // Click EXC 3460 in the left Notes sidebar
  const obRefItem = page.locator('#references-root button, #references-root [role="button"], #references-root li').filter({ hasText: 'EXC 3460' }).first();
  if (await obRefItem.isVisible().catch(() => false)) {
    await obRefItem.click();
    await waitQuiet(page, 900);
  }
  const outlineSearch = page.locator('#ref-outline-search');
  if (await outlineSearch.isVisible().catch(() => false)) {
    // Use a term guaranteed to match in whichever course sheet is active (OB: Leadership, Econ: Inflation)
    const isOb = await page.evaluate(() => /EXC\s*3460|Organizational Behavior/i.test(document.querySelector('#references-root h1, #references-root .obs-doc-sheet')?.textContent || ''));
    await outlineSearch.fill(isOb ? 'Leadership' : 'Inflation');
    await waitQuiet(page, 400);
  }
  await snap('notes-1');

  if (await outlineSearch.isVisible().catch(() => false)) {
    await outlineSearch.fill('');
    await waitQuiet(page, 300);
  }
  // Open a real Concept Bridge Card over the notes!
  await page.evaluate(() => {
    const links = [...document.querySelectorAll('#references-root .ref-concept-link')];
    const target = links[1] || links[0];
    if (target) target.scrollIntoView({ behavior: 'instant', block: 'center' });
  });
  await waitQuiet(page, 250);
  const conceptLink = page.locator('#references-root .ref-concept-link').nth(1);
  if (await conceptLink.isVisible().catch(() => false)) {
    await conceptLink.click({ force: true });
  } else {
    const firstLink = page.locator('#references-root .ref-concept-link').first();
    if (await firstLink.isVisible().catch(() => false)) await firstLink.click({ force: true });
  }
  await waitQuiet(page, 600);
  await snap('notes-2');
  await page.keyboard.press('Escape').catch(() => {});
  await waitQuiet(page, 200);

  // Scene 6A & 6B: Metrics Command Hero + 12-Week Consistency Heatmap & Topic Mastery
  await page.evaluate(async () => {
    await window.StudyApp?.navigate?.('analytics');
    window.scrollTo(0, 0);
  });
  await waitQuiet(page, 800);
  await snap('metrics-1');

  await page.evaluate(() => {
    const heat = document.querySelector('#analytics-root .mc-heatmap-card, #analytics-root [id*="heatmap"], #analytics-root .mc-section:nth-of-type(2)');
    if (heat) {
      const y = heat.getBoundingClientRect().top + window.scrollY - 76;
      window.scrollTo(0, Math.max(460, y));
    } else {
      window.scrollTo(0, 640);
    }
  });
  await waitQuiet(page, 450);
  await snap('metrics-2');

  // Scene 7A (Live Leaderboard) & Scene 7B (Study Together & Rated BI Duels) — clean student-facing framing!
  await page.evaluate(async () => {
    await window.StudyApp?.navigate?.('community');
    window.scrollTo(0, 0);
  });
  await waitQuiet(page, 900);
  const startBreakBtn = page.locator('#community-root button:has-text("Start a break")').first();
  if (await startBreakBtn.isVisible().catch(() => false)) {
    await startBreakBtn.click();
    await waitQuiet(page, 400);
    await page.evaluate(() => {
      const bm = document.getElementById('break-modal');
      if (bm?.open) bm.close();
      window.StudyCommunity?.render?.();
    });
    await waitQuiet(page, 1300);
  }
  // Scroll directly to the Live Leaderboard for Scene 7A!
  await page.evaluate(() => {
    const lb = document.querySelector('#community-leaderboard-mount, #community-root [id*="leaderboard"]');
    if (lb) {
      const y = lb.getBoundingClientRect().top + window.scrollY - 76;
      window.scrollTo(0, Math.max(480, y));
    } else {
      window.scrollTo(0, 620);
    }
  });
  await waitQuiet(page, 450);
  await snap('community-1');

  // Scroll to Study Together & Rated BI Duels card (hiding admin-only strip cleanly) for Scene 7B!
  await page.evaluate(() => {
    const rooms = document.querySelector('#community-rooms-card, #community-social .rooms-card, .rooms-hero');
    const heading = [...document.querySelectorAll('#community-root h2, #community-root h3')]
      .find((h) => /Study Together/i.test(h.textContent || ''));
    const target = rooms || heading?.closest('.panel, section');
    if (target) {
      const y = target.getBoundingClientRect().top + window.scrollY - 76;
      window.scrollTo(0, Math.max(200, y));
    } else {
      window.scrollTo(0, 260);
    }
  });
  await waitQuiet(page, 450);
  await snap('community-2');

  // Scene 8B: Settings Sheet (Canvas / TimeEdit / WISEflow Sync & Walkthrough Replay)
  await page.evaluate(async () => {
    await window.StudyApp?.navigate?.('home');
    document.getElementById('hdr-settings-btn')?.click?.();
  });
  await waitQuiet(page, 500);
  await page.evaluate(() => {
    const body = document.getElementById('settings-body');
    if (body) body.scrollTop = 980;
  });
  await waitQuiet(page, 300);
  await snap('tools-2');

  await browser.close();

  const totalKb = Math.round(results.reduce((s, r) => s + r.bytes, 0) / 1024);
  console.log(`Captured ${results.length} retina WebP scenes (total ${totalKb} KB) into ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
