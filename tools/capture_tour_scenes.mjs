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
      localStorage.setItem('study-os-spotlight-tour-v3', 'done');
      localStorage.setItem('study-os-ref-o-tip-v1', '1');
      localStorage.setItem('study-os-welcome-dismissed-v1', '1');
      sessionStorage.setItem('study-os-demo', '1');
      if (tok) localStorage.setItem('study-os-community-profile', tok);
    } catch {}
  }, { tok: adminToken });

  const results = [];
  const targets = {};
  const measureCenter = async (fn, fallback = [50, 50]) => {
    try {
      const pt = await page.evaluate(fn);
      if (pt && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
        return [
          Math.max(4, Math.min(96, Math.round(pt[0] * 10) / 10)),
          Math.max(4, Math.min(96, Math.round(pt[1] * 10) / 10)),
        ];
      }
    } catch {}
    return fallback;
  };
  const snap = async (name, targetPt = null, fromPt = null) => {
    const tmpPng = path.join(OUT_DIR, `${name}.tmp.png`);
    const outWebp = path.join(OUT_DIR, `${name}.webp`);
    await page.screenshot({ path: tmpPng, fullPage: false });
    const bytes = saveWebp(tmpPng, outWebp);
    if (Array.isArray(targetPt)) {
      const to = [
        Math.max(4, Math.min(96, Math.round(targetPt[0] * 10) / 10)),
        Math.max(4, Math.min(96, Math.round(targetPt[1] * 10) / 10)),
      ];
      const from = Array.isArray(fromPt)
        ? [
            Math.max(4, Math.min(96, Math.round(fromPt[0] * 10) / 10)),
            Math.max(4, Math.min(96, Math.round(fromPt[1] * 10) / 10)),
          ]
        : [
            Math.max(12, Math.min(88, Math.round((to[0] + (to[0] > 55 ? -22 : 22)) * 10) / 10)),
            Math.max(14, Math.min(86, Math.round((to[1] + (to[1] > 50 ? -16 : 16)) * 10) / 10)),
          ];
      targets[name] = { from, to };
    }
    results.push({ name: `${name}.webp`, bytes });
    console.log(`  ✓ img/tour/${name}.webp (${Math.round(bytes / 1024)} KB)${targets[name] ? `  target=[${targets[name].to.join(', ')}]` : ''}`);
  };

  console.log(`Capturing Study-OS retina scenes from ${BASE_URL}...`);
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForSelector('#up-next-hero', { timeout: 15_000 });
  await waitQuiet(page, 1800);

  await page.evaluate(() => {
    document.querySelectorAll('dialog[open]').forEach((d) => {
      try { d.close(); } catch {}
    });
    // Hide floating continuity handoff toast & tour overlay purely visually during clean tour scene capture
    const st = document.createElement('style');
    st.textContent = '.study-pad-handoff, #study-pad-handoff-bar, #study-tour-overlay, #toast { display: none !important; }';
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
  const home1Pt = await measureCenter(() => {
    const el = document.querySelector('#hero-active-block .primary-btn, #up-next-hero .primary-btn, #hero-active-block');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [72, 26]);
  await snap('home-1', home1Pt, [34, 46]);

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
  const home2Pt = await measureCenter(() => {
    const el = document.querySelector('dialog[open] .cmd-item, dialog[open] [data-cmd-idx], dialog[open] input[type="search"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width * 0.42) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [48, 36]);
  await snap('home-2', home2Pt, [62, 24]);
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
  const refO1Pt = await measureCenter(() => {
    const el = document.querySelector('#run-ref-btn') || document.querySelector('.mcq-option');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [3, 18]);
  await snap('ref-o-1', refO1Pt, [32, 42]);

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
  const refO2Pt = await measureCenter(() => {
    const el = document.querySelector('#btn-inline-ref-map, #btn-inline-ref-needed, .ref-jump-chip.is-primary');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [16, 17]);
  await snap('ref-o-2', refO2Pt, [34, 34]);

  // Scene 2C: Click REAL Map tab inside Split Reference + select an MCQ choice visually (zero backend write)
  await page.evaluate(() => {
    const mapBtn = [...document.querySelectorAll('button')]
      .find((b) => /^map$/i.test((b.textContent || '').trim()) && b.offsetParent !== null);
    if (mapBtn) mapBtn.click();
    const mcqOpts = [...document.querySelectorAll('.mcq-opt, .mcq-choice, .mcq-option, [data-mcq-choice], .answer-choice')];
    if (mcqOpts[1]) mcqOpts[1].classList.add('selected', 'is-selected', 'correct', 'is-correct');
  });
  await waitQuiet(page, 600);
  const refO3Pt = await measureCenter(() => {
    const el = document.querySelector('.mcq-option.is-selected, .mcq-option.selected, .mcq-option:nth-of-type(2)');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width * 0.45) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [82, 34]);
  await snap('ref-o-3', refO3Pt, [26, 28]);

  // Scene 2D (Contextual Ref Peek Guide): Post-answer Task Collapse + Horizontal Side-by-Side Connection Peek!
  await page.evaluate(async () => {
    const boot = await (await fetch('/api/bootstrap')).json();
    const list = boot.catalog || boot.courses || [];
    const bank = await (await fetch('/api/course/ob-2537')).json();
    const courseMeta = list.find((c) => c.courseId === 'ob-2537') || bank;
    const q = (bank.questions || []).find((x) => x.id === 'ob-2537:M177') || bank.questions[0];
    window.StudyRunner?.startRun?.({
      courseMeta,
      bank,
      questionIds: [q.id],
      mode: 'practice',
      sandbox: true,
      examStyle: 'guided',
      profile: 'learning',
      bypassSpacingNudge: true,
    });
  });
  await waitQuiet(page, 700);
  await page.evaluate(() => {
    if (!document.body.classList.contains('runner-split-ref')) {
      document.getElementById('run-ref-btn')?.click?.();
    }
  });
  await waitQuiet(page, 700);
  const peekOpts = page.locator('.mcq-option, [data-mcq-idx]');
  if (await peekOpts.count() > 0) {
    await peekOpts.first().click().catch(() => {});
    await waitQuiet(page, 350);
    const checkBtn = page.locator('#btn-check-answer, #btn-primary-action, .foveal-action-bar .primary-btn').first();
    if (!(await page.locator('.runner-split-grid.is-review-ref').isVisible().catch(() => false)) && await checkBtn.isVisible().catch(() => false)) {
      await checkBtn.click().catch(() => {});
      await waitQuiet(page, 450);
    }
  }
  await page.evaluate(() => {
    const links = [...document.querySelectorAll('.runner-pane-ref-scroll .ref-concept-link')];
    const target = links.find((el) => /self-efficacy/i.test(el.textContent || '')) || links[0];
    if (target) {
      target.scrollIntoView({ behavior: 'instant', block: 'center' });
      target.click();
    }
  });
  await waitQuiet(page, 650);
  const refPeekPt = await measureCenter(() => {
    const el = document.querySelector('#inline-ref-peek-pane .runner-ref-peek-crumb.is-active, #inline-ref-peek-pane');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [44, 24]);
  await snap('ref-peek-1', refPeekPt, [20, 48]);

  // Scene 8A: Adamlite AI Tutor side drawer open right beside the live Runner!
  await page.evaluate(() => {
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
  const tools1Pt = await measureCenter(() => {
    const el = document.querySelector('#ai-tutor-pane textarea, #ai-tutor-pane .ai-composer-card, #ai-tutor-pane');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width * 0.45) / window.innerWidth) * 100, ((r.top + r.height * 0.5) / window.innerHeight) * 100];
  }, [82, 84]);
  await snap('tools-1', tools1Pt, [66, 44]);
  await page.evaluate(() => { window.StudyAiTutor?.close?.(); });
  await waitQuiet(page, 250);

  // Scenes PAD-1 & PAD-3: Written Math/Econ question -> Tablet QR Pairing Box & Live Ink Check!
  await page.evaluate(async () => {
    const boot = await (await fetch('/api/bootstrap')).json();
    const list = boot.catalog || boot.courses || [];
    const bank = await (await fetch('/api/course/econ-2522')).json();
    const courseMeta = list.find((c) => c.courseId === 'econ-2522') || bank;
    const q = (bank.questions || []).find((x) => x.kind !== 'mcq') || bank.questions[0];
    window.StudyRunner?.startRun?.({
      courseMeta,
      bank,
      questionIds: [q.id],
      mode: 'practice',
      sandbox: true,
      examStyle: 'guided',
      profile: 'learning',
      bypassSpacingNudge: true,
    });
  });
  await waitQuiet(page, 700);
  await page.evaluate(() => {
    const menu = document.getElementById('draft-media-menu');
    if (menu) menu.open = true;
    document.getElementById('btn-ipad-pair')?.click?.();
  });
  await waitQuiet(page, 900);
  const pad1Pt = await measureCenter(() => {
    const el = document.querySelector('#ipad-pair-box .ipad-pair-qr, #ipad-pair-box, #btn-ipad-pair');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [66, 56]);
  await snap('pad-1', pad1Pt, [84, 34]);

  // Scene PAD-3: Simulate captured handwritten ink card + Ask Adamlite to check CTA right inside Runner!
  await page.evaluate(() => {
    document.getElementById('btn-ipad-hide')?.click?.();
    const strip = document.getElementById('draft-images-strip');
    if (strip) {
      strip.hidden = false;
      const svg = encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="190" viewBox="0 0 320 190"><rect width="320" height="190" rx="12" fill="#fbfcf9"/><g stroke="#dce4de" stroke-width="1"><line x1="0" y1="38" x2="320" y2="38"/><line x1="0" y1="76" x2="320" y2="76"/><line x1="0" y1="114" x2="320" y2="114"/><line x1="0" y1="152" x2="320" y2="152"/></g><text x="20" y="33" font-family="Georgia,serif" font-style="italic" font-size="20" fill="#0f3d2e">MR = MC  =&gt;  420 - 8Q = 140</text><text x="20" y="71" font-family="Georgia,serif" font-style="italic" font-size="20" fill="#0f3d2e">8Q = 280  =&gt;  Q* = 35</text><text x="20" y="109" font-family="Georgia,serif" font-style="italic" font-size="20" fill="#0f766e">P* = 420 - 4(35) = 280</text><rect x="16" y="124" width="215" height="36" rx="8" fill="none" stroke="#10b981" stroke-width="2.5"/><text x="26" y="148" font-family="Georgia,serif" font-weight="bold" font-size="18" fill="#065f46">Profit = (280 - 140) * 35 = 4900</text></svg>`);
      strip.innerHTML = `<div class="draft-img-thumb"><button type="button" class="draft-img-open"><img src="data:image/svg+xml,${svg}" alt="Handwritten ink"><span class="draft-img-meta">Live Pad · 42 KB</span></button></div><button type="button" class="mini-tool-btn draft-img-ai-btn" id="btn-ask-adamlite-work">Ask Adamlite to check →</button>`;
    }
  });
  await waitQuiet(page, 350);
  const pad3Pt = await measureCenter(() => {
    const el = document.querySelector('#btn-ask-adamlite-work, #draft-images-strip');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [76, 56]);
  await snap('pad-3', pad3Pt, [58, 36]);

  // Scene PAD-2: Real 120Hz Live Pad Studio Canvas (/snap.html) in a dedicated clean page!
  const padPage = await context.newPage();
  await padPage.goto(`${BASE_URL}/snap.html#solo=1`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await padPage.waitForTimeout(900);
  await padPage.evaluate(() => {
    document.querySelectorAll('.canvas-hint').forEach((el) => { el.style.display = 'none'; });
    // Draw crisp simulated stylus math work directly onto visible canvas so students see live ink workflow
    const cvs = document.querySelector('canvas.ink-canvas, canvas#ink-canvas, canvas');
    if (cvs) {
      const ctx = cvs.getContext('2d');
      if (ctx) {
        const dpr = cvs.width / Math.max(1, cvs.clientWidth);
        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.fillStyle = '#0f3d2e';
        ctx.font = 'italic 600 28px Georgia, serif';
        ctx.fillText('1. First-Order Condition (MR = MC)', 120, 175);
        ctx.font = 'italic 26px Georgia, serif';
        ctx.fillStyle = '#1e293b';
        ctx.fillText('P(Q) = 420 − 4Q   ⇒   MR = 420 − 8Q', 140, 232);
        ctx.fillText('420 − 8Q = 140   ⇒   8Q = 280   ⇒   Q* = 35', 140, 290);
        ctx.fillStyle = '#0f766e';
        ctx.fillText('P* = 420 − 4(35) = 280', 140, 348);
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(126, 376, 495, 58, 12);
        ctx.stroke();
        ctx.font = 'bold 27px Georgia, serif';
        ctx.fillStyle = '#065f46';
        ctx.fillText('π* = (280 − 140) · 35 = 4,900  ✓', 146, 414);
        ctx.restore();
      }
    }
  });
  await padPage.waitForTimeout(300);
  const pad2Pt = await padPage.evaluate(() => {
    const el = document.querySelector('#btn-check-adamlite, #btn-snap-send, .send-btn, button[title*="Check"], button[title*="Send"], .float-pill-tray button');
    if (!el) return [50, 42];
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }).catch(() => [50, 42]);
  const pad2Tmp = path.join(OUT_DIR, 'pad-2.tmp.png');
  const pad2Out = path.join(OUT_DIR, 'pad-2.webp');
  await padPage.screenshot({ path: pad2Tmp, fullPage: false });
  const pad2Bytes = saveWebp(pad2Tmp, pad2Out);
  targets['pad-2'] = {
    from: [28, 36],
    to: [Math.round(pad2Pt[0] * 10) / 10, Math.round(pad2Pt[1] * 10) / 10],
  };
  results.push({ name: 'pad-2.webp', bytes: pad2Bytes });
  console.log(`  ✓ img/tour/pad-2.webp (${Math.round(pad2Bytes / 1024)} KB)  target=[${targets['pad-2'].to.join(', ')}]`);
  await padPage.close();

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
  const timer1Pt = await measureCenter(() => {
    const el = document.querySelector('#global-work-action-btn, #global-work-pill');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [64, 5]);
  await snap('timer-1', timer1Pt, [46, 22]);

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
          activeSec: 1800,
          parSec: 2100,
          focusMin: 50,
          count: 18,
          score: 15,
          beatAi: 14,
          clean: 16,
          hints: 1,
          refs: 1,
          courseCode: 'EXC 3460',
          label: 'Wave 3 (Current)',
        },
        rows: [
          { end: Date.now(), seconds: 3000, activeSec: 1800, parSec: 2100, count: 18, score: 15, beatAi: 14, clean: 16, hints: 1, refs: 1 },
          { end: Date.now() - 3600e3, seconds: 3000, activeSec: 2100, parSec: 2000, count: 16, score: 12, beatAi: 11, clean: 13, hints: 1, refs: 2 },
          { end: Date.now() - 7200e3, seconds: 2520, activeSec: 1900, parSec: 1800, count: 14, score: 10, beatAi: 9, clean: 11, hints: 2, refs: 1 },
        ],
        todayFocusMin: 142,
        todayBreakMin: 24,
        todayWaves: 3,
        benchmark: {
          last7: { accPct: 76, beatAiPct: 68, cleanPct: 79, upi: 81 },
          today: { activeMin: 142, targetMin: 270 },
          overall: { accPct: 75, upi: 81, streakDays: 5 },
        },
      });
    }
    if (modal && !modal.open) modal.showModal();
  });
  await waitQuiet(page, 450);
  const timer2Pt = await measureCenter(() => {
    const el = document.querySelector('#break-performance .break-ring-wrap, #break-performance .break-verdict-pill');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [40, 38]);
  await snap('timer-2', timer2Pt, [62, 24]);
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
  const exams1Pt = await measureCenter(() => {
    const el = document.querySelector('#exams-root [data-exam-style="blind"], #exams-root .exam-mode-pill, #exams-root .exam-course-card button');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [62, 22]);
  await snap('exams-1', exams1Pt, [34, 34]);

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
  const exams2Pt = await measureCenter(() => {
    const btns = [...document.querySelectorAll('#exams-root .exam-course-card button')].filter((b) => {
      const r = b.getBoundingClientRect();
      return r.top > 90 && r.bottom < window.innerHeight - 40 && r.width > 40;
    });
    const pick = btns.find((b) => /retry|start|resume/i.test(b.textContent || '')) || btns[0];
    if (!pick) return null;
    const r = pick.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [74, 48]);
  await snap('exams-2', exams2Pt, [52, 28]);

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
  const notes1Pt = await measureCenter(() => {
    const el = document.querySelector('#ref-outline-search, #references-root .obs-outline-link.is-active');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width * 0.55) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [85, 22]);
  await snap('notes-1', notes1Pt, [56, 38]);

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
  const notes2Pt = await measureCenter(() => {
    const el = document.querySelector('#ref-concept-popover .ref-concept-jump-btn, #ref-concept-popover');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [50, 48]);
  await snap('notes-2', notes2Pt, [66, 28]);
  await page.keyboard.press('Escape').catch(() => {});
  await waitQuiet(page, 200);

  // Scene 6A & 6B: Metrics Command Hero + 12-Week Consistency Heatmap & Topic Mastery
  await page.evaluate(async () => {
    await window.StudyApp?.navigate?.('analytics');
    window.scrollTo(0, 0);
  });
  await waitQuiet(page, 800);
  const metrics1Pt = await measureCenter(() => {
    const el = document.querySelector('#analytics-root .upi-card, #analytics-root .mc-kpi-card, #analytics-root .metric-card');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [32, 32]);
  await snap('metrics-1', metrics1Pt, [62, 42]);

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
  const metrics2Pt = await measureCenter(() => {
    const el = document.querySelector('#analytics-root .mc-heatmap-card, #analytics-root [id*="heatmap"], #analytics-root svg');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width * 0.52) / window.innerWidth) * 100, ((r.top + r.height * 0.45) / window.innerHeight) * 100];
  }, [46, 48]);
  await snap('metrics-2', metrics2Pt, [66, 26]);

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
  const comm1Pt = await measureCenter(() => {
    const el = document.querySelector('#community-root [data-lb-sort="hours"], #community-root .lb-sort-btn, #community-leaderboard-mount th');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [64, 24]);
  await snap('community-1', comm1Pt, [36, 38]);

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
  const comm2Pt = await measureCenter(() => {
    const el = document.querySelector('#community-rooms-card button.primary-btn, #community-social button.primary-btn');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width / 2) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [48, 52]);
  await snap('community-2', comm2Pt, [68, 30]);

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
  const tools2Pt = await measureCenter(() => {
    const el = document.querySelector('#settings-body button[id*="sync"], #settings-body .ios-row-btn');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return [((r.left + r.width * 0.5) / window.innerWidth) * 100, ((r.top + r.height / 2) / window.innerHeight) * 100];
  }, [50, 50]);
  await snap('tools-2', tools2Pt, [72, 28]);

  await browser.close();

  fs.writeFileSync(path.join(OUT_DIR, 'targets.json'), JSON.stringify(targets, null, 2) + '\n', 'utf8');
  const totalKb = Math.round(results.reduce((s, r) => s + r.bytes, 0) / 1024);
  console.log(`Captured ${results.length} retina WebP scenes (total ${totalKb} KB) + exact DOM targets.json into ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
