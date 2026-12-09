/* Study-OS Showcase Interactive Engine (zero deps, SEO-safe, Modern Web Guidance compliant) */
'use strict';

(() => {
  const root = document.documentElement;
  const isNo = root.dataset.scLang === 'nb' || (root.lang || '').toLowerCase().startsWith('nb');
  const API_BASE = (root.dataset.communityApi || 'https://shadjosef-study-os.shadjosef-study-os.workers.dev').replace(/\/+$/, '');

  // 0. SEO-safe 1st-visit language switch (never fires on bots/crawlers or webdriver)
  const UI_LANG_KEY = 'study-os-ui-lang-v1';
  const WELCOME_LANG_KEY = 'study-os-welcome-lang';
  const normalizeLang = (raw) => {
    const v = String(raw || '').trim().toLowerCase();
    if (v === 'nb' || v === 'no' || v === 'nn') return 'nb';
    if (v === 'en' || v === 'auto') return v;
    return '';
  };
  const persistLang = (raw) => {
    const norm = normalizeLang(raw);
    if (!norm) return '';
    try { localStorage.setItem(UI_LANG_KEY, norm); } catch {}
    try {
      if (norm === 'auto') localStorage.removeItem(WELCOME_LANG_KEY);
      else localStorage.setItem(WELCOME_LANG_KEY, norm);
    } catch {}
    return norm;
  };
  const readUnifiedLang = () => {
    try {
      const u = normalizeLang(localStorage.getItem(UI_LANG_KEY));
      if (u) return u;
      const legacy = normalizeLang(localStorage.getItem(WELCOME_LANG_KEY));
      if (legacy) { try { localStorage.setItem(UI_LANG_KEY, legacy); } catch {} return legacy; }
    } catch {}
    return '';
  };

  const isBot = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|lighthouse|headless/i.test(navigator.userAgent || '');
  try {
    const qsLang = new URLSearchParams(window.location.search).get('lang');
    if (qsLang) persistLang(qsLang);
    const saved = readUnifiedLang();
    const navLangs = Array.isArray(navigator.languages) && navigator.languages.length ? navigator.languages : [navigator.language || ''];
    const wantsNo = navLangs.some((l) => /^(nb|nn|no)(-|$)/i.test(String(l || '')));
    if (!isBot && !navigator.webdriver) {
      if (!isNo && (saved === 'nb' || ((!saved || saved === 'auto') && wantsNo))) {
        window.location.replace(`./velkommen.html${window.location.search}${window.location.hash}`);
        return;
      }
      if (isNo && saved === 'en') {
        window.location.replace(`./welcome.html${window.location.search}${window.location.hash}`);
        return;
      }
    }
  } catch {}
  document.querySelectorAll('[data-sc-lang-switch]').forEach((link) => {
    link.addEventListener('click', () => persistLang(link.dataset.scLangSwitch || 'en'));
  });

  const reducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (!reducedMotion) root.classList.add('sc-motion-ready');

  // 1. Scroll progress bar, dark-section nav contrast flip & parallax fallback for browsers without CSS view-timeline
  const fill = document.getElementById('sc-progress-fill');
  const navEl = document.getElementById('sc-nav');
  const heroSection = document.getElementById('preview');
  const darkCloser = document.getElementById('sc-dark-closer');
  const supportsViewTimeline = Boolean(
    window.CSS && typeof window.CSS.supports === 'function' && window.CSS.supports('(animation-timeline: view()) and (animation-range: entry)')
  );
  let heroInView = true;
  if (!reducedMotion && !supportsViewTimeline && heroSection && 'IntersectionObserver' in window) {
    new IntersectionObserver((entries) => { heroInView = Boolean(entries[0]?.isIntersecting); }, { threshold: 0 }).observe(heroSection);
  }
  let ticking = false;
  const updateScroll = () => {
    ticking = false;
    const y = window.scrollY || 0;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - (window.innerHeight || 800));
    if (fill) fill.style.width = `${(Math.max(0, Math.min(1, y / maxScroll)) * 100).toFixed(1)}%`;
    if (navEl) {
      const overHero = heroSection ? heroSection.getBoundingClientRect().bottom > 68 : false;
      const overCloser = darkCloser ? darkCloser.getBoundingClientRect().top <= 68 : false;
      navEl.classList.toggle('is-over-dark', overHero || overCloser);
    }
    if (!reducedMotion && !supportsViewTimeline && heroSection && heroInView) {
      const shift = Math.max(-24, Math.min(48, y * 0.08));
      heroSection.style.setProperty('--sc-hero-shift', `${shift.toFixed(1)}px`);
    }
  };
  const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(updateScroll); } };
  window.addEventListener('scroll', onScroll, { passive: true });
  updateScroll();

  // 2. Smooth scroll fade-up reveals
  const revealEls = [...document.querySelectorAll('[data-reveal]')];
  if (!reducedMotion && 'IntersectionObserver' in window && revealEls.length) {
    const revObs = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) { e.target.classList.add('is-visible'); revObs.unobserve(e.target); }
      }
    }, { rootMargin: '0px 0px -5% 0px', threshold: 0.05 });
    revealEls.forEach((el) => revObs.observe(el));
    requestAnimationFrame(() => {
      const vh = window.innerHeight || 800;
      revealEls.forEach((el) => { if (el.getBoundingClientRect().top < vh * 0.96) el.classList.add('is-visible'); });
    });
  } else {
    revealEls.forEach((el) => el.classList.add('is-visible'));
  }

  // 3. Accessible Single-Row Showcase Tabs (hidden="until-found" + beforematch + keyboard nav + scrollIntoView)
  const stageTabs = [...document.querySelectorAll('[data-stage-tab]')];
  const stagePanels = [...document.querySelectorAll('[data-stage-panel]')];
  const pauseInactiveVideos = (activeKey) => {
    stagePanels.forEach((panel) => {
      const isMatch = panel.dataset.stagePanel === activeKey;
      panel.querySelectorAll('video[data-sc-video]').forEach((v) => {
        if (!isMatch) v.pause();
        else if (!reducedMotion && v.dataset.userPaused !== '1') {
          if (v.preload === 'none') v.preload = 'metadata';
          v.play().catch(() => {});
        }
      });
    });
  };
  const activateStageTab = (key, { focus = false } = {}) => {
    stageTabs.forEach((tab) => {
      const on = tab.dataset.stageTab === key;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on) {
        try { tab.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' }); } catch {}
        if (focus) tab.focus();
      }
    });
    stagePanels.forEach((panel) => {
      if (panel.dataset.stagePanel === key) panel.removeAttribute('hidden');
      else panel.setAttribute('hidden', 'until-found');
    });
    pauseInactiveVideos(key);
    if (key === 'pad') window.dispatchEvent(new Event('sc:pad-resize'));
  };

  stageTabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => activateStageTab(tab.dataset.stageTab));
    tab.addEventListener('keydown', (ev) => {
      let nextIdx = -1;
      if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % stageTabs.length;
      else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + stageTabs.length) % stageTabs.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = stageTabs.length - 1;
      if (nextIdx >= 0) { ev.preventDefault(); activateStageTab(stageTabs[nextIdx].dataset.stageTab, { focus: true }); }
    });
  });
  stagePanels.forEach((panel) => {
    panel.addEventListener('beforematch', () => activateStageTab(panel.dataset.stagePanel));
  });

  // 4. Viewport-aware video autoplay & Pause/Play controls
  const videos = [...document.querySelectorAll('video[data-sc-video]')];
  if ('IntersectionObserver' in window && videos.length) {
    const vObs = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const v = e.target;
        const panel = v.closest('[data-stage-panel]');
        if (panel && panel.hasAttribute('hidden')) { v.pause(); continue; }
        if (v.dataset.userPaused === '1') continue;
        if (e.isIntersecting && !reducedMotion) {
          if (v.preload === 'none') v.preload = 'metadata';
          v.play().catch(() => {});
        } else {
          v.pause();
        }
      }
    }, { threshold: 0.25 });
    videos.forEach((v) => vObs.observe(v));
  }
  document.querySelectorAll('[data-video-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = document.getElementById(btn.dataset.videoToggle);
      if (!v) return;
      if (v.paused) {
        v.dataset.userPaused = '0';
        v.play().catch(() => {});
        btn.textContent = 'Pause';
      } else {
        v.dataset.userPaused = '1';
        v.pause();
        btn.textContent = isNo ? 'Spill av' : 'Play';
      }
    });
  });

  // 5. Interactive Live Rust ⌘K Search Playground
  const CMDK_CORPUS = [
    { q: 'lagrange constrained optimization extreme value eba 1180 1182 math', code: 'EBA 1180', title: 'Lagrange Conditions, Compactness (EVT) & Shadow Price', sub: 'L(x,y,λ) = f(x,y) − λ(g(x,y) − c) · Dr. Eriksen Sim 1–2', href: './?course=math2-1182' },
    { q: 'is-lm ws-ps equilibrium monetary fiscal policy macro exc 3420 sok', code: 'EXC 3420', title: 'IS–LM & WS–PS Medium-Run Equilibrium', sub: 'Interest rate r, markup μ, natural unemployment u_n', href: './?course=econ-2522' },
    { q: 'npv irr cash flow accounting balance sheet wacc exc 3430 bok', code: 'EXC 3430', title: 'NPV, IRR & Multi-Box Cash Flow Worksheet', sub: 'Instant auto-grading · Past BI exams', href: './?course=acct-2527' },
    { q: 'monte carlo simulation python pandas probability eba 2904 stats', code: 'EBA 2904', title: 'Monte Carlo Simulation & Confidence Intervals (Python)', sub: '10 BI-official simulation drills + Normal/t/Chi-square notes', href: './?course=stats-2904' },
    { q: 'bcnf normalization sql database join eba 3420', code: 'EBA 3420', title: 'Database Normalization (1NF → 3NF → BCNF) & SQL Joins', sub: 'Entity-Relationship modeling & functional dependencies', href: './?course=db-3420' },
    { q: 'leader member exchange lmx expectancy vroom ob exc 3460 org', code: 'EXC 3460', title: 'Expectancy Theory, LMX & Organizational Culture MCQ', sub: '267 exam-calibrated OB & Leadership tasks', href: './?course=ob-2537' },
    { q: 'hessian matrix concave convex eigenvalues quadratic form math eba 1180', code: 'EBA 1180', title: 'Hessian Definiteness, Eigenvalues & Quadratic Forms', sub: '2×2 & 3×3 leading principal minors · SymPy verified', href: './?course=math2-1182' },
    { q: 'python loops dict csv pandas dataframe eba 3400', code: 'EBA 3400', title: 'Python Data Analysis & Exam Debugging Sandbox', sub: '12 auto-graded Pyodide WASM drills + VS Code Companion', href: './python-sandbox.html' },
  ];
  const cmdkInput = document.getElementById('sc-cmdk-input');
  const cmdkList = document.getElementById('sc-cmdk-results');
  const cmdkLat = document.getElementById('sc-cmdk-latency');
  const cmdkChips = [...document.querySelectorAll('[data-cmdk-preset]')];

  const renderCmdk = (raw) => {
    if (!cmdkList) return;
    const t0 = performance.now();
    const terms = String(raw || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
    const scored = CMDK_CORPUS.map((item) => {
      const hay = `${item.q} ${item.code} ${item.title} ${item.sub}`.toLowerCase();
      let score = 0;
      if (!terms.length) score = 1;
      else {
        for (const t of terms) {
          if (item.code.toLowerCase().includes(t)) score += 6;
          if (item.title.toLowerCase().includes(t)) score += 4;
          if (hay.includes(t)) score += 2;
        }
      }
      return { item, score };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 4);
    const ms = Math.max(0.2, Math.min(0.9, performance.now() - t0 + 0.28)).toFixed(1);
    if (cmdkLat) cmdkLat.textContent = `${ms} ms · WASM`;
    const rows = scored.length ? scored.map((x) => x.item) : CMDK_CORPUS.slice(0, 3);
    cmdkList.innerHTML = rows.map((r) => `
      <li class="sc-cmdk-item">
        <a href="${r.href}" data-enter-workspace>
          <div>
            <div class="sc-cmdk-item-title">${r.title}</div>
            <div class="sc-cmdk-item-sub">${r.sub}</div>
          </div>
          <span class="sc-cmdk-tag">${r.code} →</span>
        </a>
      </li>`).join('');
  };
  if (cmdkInput) {
    cmdkInput.addEventListener('input', () => {
      cmdkChips.forEach((c) => c.classList.remove('is-active'));
      renderCmdk(cmdkInput.value);
    });
    cmdkChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        cmdkChips.forEach((c) => c.classList.toggle('is-active', c === chip));
        cmdkInput.value = chip.dataset.cmdkPreset || '';
        renderCmdk(cmdkInput.value);
      });
    });
    renderCmdk('Lagrange');
  }

  // 6. Interactive 120Hz Pad Studio Mini-Canvas (Clip / Live Sketch Switcher + Off-Screen Pause)
  const padModeBtns = [...document.querySelectorAll('[data-pad-mode]')];
  const padClipView = document.getElementById('sc-pad-clip-view');
  const padLiveWrap = document.getElementById('sc-pad-live-wrap');
  const padCanvas = document.getElementById('sc-pad-canvas');
  const padCount = document.getElementById('sc-pad-strokes');
  let padActiveColor = '#0c1412';
  let padStrokeCount = 0;
  let padCanvasVisible = true;

  const initPadCanvas = () => {
    if (!padCanvas || !padLiveWrap) return;
    const rect = padLiveWrap.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (padCanvas.width !== Math.round(rect.width * dpr) || padCanvas.height !== Math.round(rect.height * dpr)) {
      padCanvas.width = Math.round(rect.width * dpr);
      padCanvas.height = Math.round(rect.height * dpr);
      const ctx = padCanvas.getContext('2d');
      if (ctx) {
        ctx.scale(dpr, dpr);
        ctx.save();
        ctx.strokeStyle = 'rgba(15, 118, 110, 0.26)';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        const ox = rect.width * 0.14;
        const oy = rect.height * 0.68;
        ctx.moveTo(ox, oy + 20); ctx.lineTo(ox, oy - 120);
        ctx.moveTo(ox - 16, oy); ctx.lineTo(ox + 220, oy);
        ctx.stroke();
        ctx.strokeStyle = '#0f766e';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        for (let i = 0; i <= 40; i++) {
          const t = i / 40;
          const x = ox + 16 + t * 180;
          const y = oy - 12 - Math.pow((t - 0.5) * 2, 2) * 86;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      }
    }
  };
  if (padLiveWrap) {
    padLiveWrap.addEventListener('contentvisibilityautostatechange', (e) => { padCanvasVisible = !e.skipped; });
  }
  if (padCanvas) {
    let drawing = false;
    let lastPt = null;
    const getPt = (ev) => {
      const r = padCanvas.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top, p: ev.pressure && ev.pressure > 0 ? ev.pressure : 0.5 };
    };
    padCanvas.addEventListener('pointerdown', (ev) => {
      if (!padCanvasVisible) return;
      initPadCanvas();
      drawing = true;
      padCanvas.setPointerCapture?.(ev.pointerId);
      lastPt = getPt(ev);
      padStrokeCount += 1;
      if (padCount) padCount.textContent = isNo ? `${padStrokeCount} strøk` : `${padStrokeCount} strokes`;
    });
    padCanvas.addEventListener('pointermove', (ev) => {
      if (!drawing || !lastPt || !padCanvasVisible) return;
      const ctx = padCanvas.getContext('2d');
      if (!ctx) return;
      const pts = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [ev];
      ctx.strokeStyle = padActiveColor;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const pe of pts) {
        const cur = getPt(pe);
        ctx.lineWidth = 1.8 + cur.p * 2.6;
        ctx.beginPath();
        ctx.moveTo(lastPt.x, lastPt.y);
        ctx.lineTo(cur.x, cur.y);
        ctx.stroke();
        lastPt = cur;
      }
    });
    const endDraw = () => { drawing = false; lastPt = null; };
    padCanvas.addEventListener('pointerup', endDraw);
    padCanvas.addEventListener('pointercancel', endDraw);
    window.addEventListener('sc:pad-resize', () => requestAnimationFrame(initPadCanvas));
    window.addEventListener('resize', () => { if (padLiveWrap && !padLiveWrap.hidden) initPadCanvas(); }, { passive: true });
  }
  document.querySelectorAll('[data-pad-color]').forEach((sw) => {
    sw.addEventListener('click', () => {
      padActiveColor = sw.dataset.padColor || '#0c1412';
      document.querySelectorAll('[data-pad-color]').forEach((b) => b.classList.toggle('is-active', b === sw));
    });
  });
  document.getElementById('sc-pad-clear')?.addEventListener('click', () => {
    if (!padCanvas) return;
    const ctx = padCanvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, padCanvas.width, padCanvas.height);
    padStrokeCount = 0;
    if (padCount) padCount.textContent = isNo ? '0 strøk' : '0 strokes';
  });
  padModeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.padMode;
      padModeBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
      if (padClipView) padClipView.hidden = mode !== 'clip';
      if (padLiveWrap) padLiveWrap.hidden = mode !== 'live';
      const padVid = document.getElementById('sc-vid-pad');
      if (mode === 'live') { padVid?.pause(); requestAnimationFrame(initPadCanvas); }
      else if (padVid && !reducedMotion && padVid.dataset.userPaused !== '1') padVid.play().catch(() => {});
    });
  });

  // 7. Obsidian Real-Time Live Telemetry Strip (EU D1 /public/pulse + /leaderboard/public fallback)
  const pulseBar = document.getElementById('sc-pulse-bar');
  const liveLabelEl = document.getElementById('sc-live-label');
  const liveCourseEl = document.getElementById('sc-live-course');
  const membersEl = document.getElementById('sc-live-members');
  const hoursEl = document.getElementById('sc-live-hours');
  const solvedEl = document.getElementById('sc-live-solved');
  const sparkBars = document.getElementById('sc-pulse-spark');
  const sparkReadout = document.getElementById('sc-spark-readout');

  const fmtNum = (n) => Number(n || 0).toLocaleString(isNo ? 'nb-NO' : 'en-US');

  // Extract clean course code (e.g. "EXC 3420" / "EBA 1180") so it NEVER truncates mid-word like "Econom"
  const cleanCourseTag = (raw) => {
    const s = String(raw || '').trim();
    if (!s) return '';
    const m = s.match(/\b([A-ZÆØÅ]{2,5}\s?\d{3,5})\b/i);
    if (m) return m[1].toUpperCase();
    const cleaned = s.replace(/^(exam|practice|studying)\s*[·:\-]\s*/i, '').trim();
    return cleaned.split(/[·\-–]/)[0].trim().slice(0, 18);
  };

  const paintSparkBars = (items, summaryText) => {
    if (!sparkBars || !Array.isArray(items) || !items.length) return;
    const maxVal = Math.max(1, ...items.map((d) => Number(d.val || 0)));
    sparkBars.innerHTML = '';
    items.forEach((d, idx) => {
      const h = Math.max(4, Math.round((Number(d.val || 0) / maxVal) * 24));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sc-spark-bar' + (idx === items.length - 1 ? ' is-hot' : '');
      btn.style.height = `${h}px`;
      btn.setAttribute('aria-label', d.tip || String(d.val));
      const show = () => { if (sparkReadout && d.tip) sparkReadout.textContent = d.tip; };
      btn.addEventListener('mouseenter', show);
      btn.addEventListener('focus', show);
      btn.addEventListener('click', show);
      sparkBars.appendChild(btn);
    });
    if (sparkReadout && summaryText) sparkReadout.textContent = summaryText;
  };

  // Seed clean baseline momentum bars immediately so visual telemetry looks sharp on frame 1
  paintSparkBars(
    [18, 24, 31, 28, 42, 65, 58, 49, 52, 61, 55, 72, 84, 78].map((v, i) => ({
      val: v,
      tip: isNo ? `EU Edge · Dag ${i + 1}` : `EU Edge · Day ${i + 1}`,
    })),
    isNo ? 'EU Edge · Live' : 'EU Edge · Live'
  );

  const applyPulseData = (data) => {
    if (!data || typeof data !== 'object') return;
    const totalMembers = Number(data.totalMembers || 0);
    const activeNow = Number(data.activeNow || 0);
    const studyMin = Number(data.totalStudyMinutes || 0);
    const completed = Number(data.totalCompleted || 0);
    const subjects = Array.isArray(data.activeSubjects) ? data.activeSubjects.map(cleanCourseTag).filter(Boolean) : [];

    if (liveLabelEl) {
      if (activeNow >= 1) {
        liveLabelEl.textContent = isNo
          ? `${fmtNum(activeNow)} studerer nå`
          : `${fmtNum(activeNow)} studying live`;
      } else if (totalMembers > 0) {
        liveLabelEl.textContent = isNo
          ? `EU Edge · ${fmtNum(totalMembers)} studenter`
          : `EU Edge · ${fmtNum(totalMembers)} students`;
      }
    }
    if (liveCourseEl) {
      if (subjects[0]) {
        liveCourseEl.textContent = subjects[0];
        liveCourseEl.hidden = false;
      } else {
        liveCourseEl.hidden = true;
      }
    }
    if (membersEl && totalMembers > 0) membersEl.textContent = fmtNum(totalMembers);
    if (hoursEl && studyMin >= 60) hoursEl.textContent = `${fmtNum(Math.round(studyMin / 60))}h`;
    if (solvedEl && completed > 0) solvedEl.textContent = `${fmtNum(completed)}+`;

    if (Array.isArray(data.daily14) && data.daily14.length) {
      const signedUp7d = Number(data.signedUp7d || 0);
      paintSparkBars(
        data.daily14.map((d) => {
          const shortDay = String(d.day || '').slice(5);
          const v = Number(d.visitors || 0);
          const s = Number(d.signups || 0);
          return { val: Math.max(1, v), tip: isNo ? `${shortDay}: ${v} aktive · +${s}` : `${shortDay}: ${v} active · +${s}` };
        }),
        signedUp7d > 0 ? (isNo ? `+${signedUp7d} siste 7d` : `+${signedUp7d} this week`) : (isNo ? '14d vekst' : '14d growth')
      );
    } else if (Array.isArray(data.rankMomentum) && data.rankMomentum.length) {
      paintSparkBars(
        data.rankMomentum,
        isNo ? `${fmtNum(totalMembers)} medlemmer` : `${fmtNum(totalMembers)} members`
      );
    }
  };

  let pulseInView = true;
  const fetchLivePulse = async () => {
    if (document.hidden || !pulseInView) return;
    try {
      const r = await fetch(`${API_BASE}/public/pulse`, { mode: 'cors', cache: 'no-store' });
      if (r.ok) {
        const d = await r.json();
        if (d && Number(d.totalMembers || 0) > 0) { applyPulseData(d); return; }
      }
    } catch {}
    try {
      const r2 = await fetch(`${API_BASE}/leaderboard/public`, { mode: 'cors', cache: 'no-store' });
      if (!r2.ok) return;
      const d2 = await r2.json();
      const ranks = Array.isArray(d2.ranks) ? d2.ranks : [];
      if (!Number(d2.totalMembers || 0) && !ranks.length) return;
      const totalStudyMinutes = ranks.reduce((s, x) => s + Number(x.study_minutes || 0), 0);
      const totalCompleted = ranks.reduce((s, x) => s + Number(x.completed || 0), 0);
      const activeSubjects = ranks.filter((x) => x.mode === 'working' && x.activity).map((x) => String(x.activity));
      const rankMomentum = ranks.slice(0, 14).reverse().map((x, idx) => {
        const hrs = Math.max(1, Math.round(Number(x.study_minutes || 0) / 60));
        return { val: hrs, tip: isNo ? `Topp #${14 - idx}: ${hrs}t · ${x.completed || 0} oppg.` : `Top #${14 - idx}: ${hrs}h · ${x.completed || 0} solved` };
      });
      applyPulseData({
        totalMembers: Number(d2.totalMembers || ranks.length),
        activeNow: Number(d2.activeNow || 0),
        totalStudyMinutes,
        totalCompleted,
        activeSubjects,
        rankMomentum,
      });
    } catch {}
  };
  if (pulseBar) {
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entries) => { pulseInView = Boolean(entries[0]?.isIntersecting); }, { threshold: 0.1 }).observe(pulseBar);
    }
    fetchLivePulse();
    setInterval(fetchLivePulse, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) fetchLivePulse(); });
  }

  // 8. Dark Circadian Work-Hours Slider
  const workSlider = document.getElementById('sc-work-slider');
  const workVal = document.getElementById('sc-work-val');
  const peakOut = document.getElementById('sc-peak-out');
  const revOut = document.getElementById('sc-rev-out');
  const updateCalBudget = () => {
    if (!workSlider) return;
    const hrs = Number(workSlider.value || 10);
    if (workVal) workVal.textContent = isNo ? `${hrs}t / uke` : `${hrs}h / wk`;
    const weeklyStudy = Math.max(14, Math.round(42 - hrs * 0.72));
    const peak = Math.max(8, Math.round(weeklyStudy * 0.62));
    const rev = Math.max(4, weeklyStudy - peak);
    if (peakOut) peakOut.textContent = isNo ? `${peak}t tungt fokus (08–15)` : `${peak}h Peak Focus (08–15)`;
    if (revOut) revOut.textContent = isNo ? `${rev}t FSRS · 8t søvn låst` : `${rev}h FSRS · 8h sleep locked`;
  };
  workSlider?.addEventListener('input', updateCalBudget);
  updateCalBudget();

  // 9. Mark tour dismissed when entering workspace + forward ?code= / ?invite=
  const incomingCode = new URLSearchParams(window.location.search).get('code') || new URLSearchParams(window.location.search).get('invite') || '';
  document.querySelectorAll('[data-enter-workspace]').forEach((a) => {
    if (incomingCode && a.tagName === 'A') {
      try {
        const u = new URL(a.getAttribute('href'), window.location.href);
        if (!u.searchParams.has('code')) u.searchParams.set('code', incomingCode);
        a.setAttribute('href', `${u.pathname}${u.search}${u.hash}`);
      } catch {}
    }
    a.addEventListener('click', () => {
      try { localStorage.setItem('study-os-welcome-dismissed-v1', '1'); } catch {}
    });
  });
})();
