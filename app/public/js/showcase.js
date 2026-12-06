/* Study-OS Showcase — Brilliant-inspired 60fps scroll motion, band morphing & interactive decks (zero deps, SEO-safe) */
'use strict';

(() => {
  const root = document.documentElement;
  const isNo = root.dataset.scLang === 'nb' || (root.lang || '').toLowerCase().startsWith('nb');

  // 0. SEO-safe 1st-visit system language helper (never fires for bots/crawlers or after explicit EN/NO click)
  const UI_LANG_KEY = 'study-os-ui-lang-v1';
  const WELCOME_LANG_KEY = 'study-os-welcome-lang';
  const normalizeLang = (raw) => {
    const v = String(raw || '').trim().toLowerCase();
    if (v === 'nb' || v === 'no' || v === 'nn') return 'nb';
    if (v === 'en') return 'en';
    if (v === 'auto') return 'auto';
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
      const unified = normalizeLang(localStorage.getItem(UI_LANG_KEY));
      if (unified) return unified;
      const legacy = normalizeLang(localStorage.getItem(WELCOME_LANG_KEY));
      if (legacy) {
        try { localStorage.setItem(UI_LANG_KEY, legacy); } catch {}
        return legacy;
      }
    } catch {}
    return '';
  };

  const isBot = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|lighthouse|headless/i.test(navigator.userAgent || '');
  try {
    const qsLang = new URLSearchParams(window.location.search).get('lang');
    if (qsLang) {
      persistLang(qsLang);
    }
    const savedLang = readUnifiedLang();
    const navLangs = Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages
      : [navigator.language || ''];
    const wantsNorwegian = navLangs.some((l) => /^(nb|nn|no)(-|$)/i.test(String(l || '')));
    if (!isBot && !navigator.webdriver) {
      if (!isNo && (savedLang === 'nb' || ((!savedLang || savedLang === 'auto') && wantsNorwegian))) {
        window.location.replace(`./velkommen.html${window.location.search}${window.location.hash}`);
        return;
      }
      if (isNo && savedLang === 'en') {
        window.location.replace(`./welcome.html${window.location.search}${window.location.hash}`);
        return;
      }
    }
  } catch {}
  document.querySelectorAll('[data-sc-lang-switch]').forEach((link) => {
    link.addEventListener('click', () => {
      persistLang(link.dataset.scLangSwitch || 'en');
    });
  });

  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reducedMotion) {
    root.classList.add('sc-motion-ready');
  }

  // 1. 60fps Scroll-Linked Engine (progress hairline + moving ambient orbs + horizontal card-fan glide + navbar over-dark detection)
  const fill = document.getElementById('sc-progress-fill');
  const fanStage = document.getElementById('sc-fan-stage');
  const navEl = document.getElementById('sc-nav');
  const darkBand = document.getElementById('sc-dark-closer');
  const bgBands = [...document.querySelectorAll('[data-band-bg]')];
  const scrubRows = [...document.querySelectorAll('[data-scrub]')];

  let ticking = false;
  const updateScroll = () => {
    ticking = false;
    const y = window.scrollY || 0;
    const vh = window.innerHeight || 800;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);
    const p = Math.max(0, Math.min(1, y / maxScroll));

    if (fill) fill.style.width = `${(p * 100).toFixed(2)}%`;

    if (!reducedMotion) {
      root.style.setProperty('--sc-scroll-p', p.toFixed(4));
      root.style.setProperty('--sc-orb-y', `${Math.round(y * 0.14)}px`);
      root.style.setProperty('--sc-orb2-y', `${Math.round(y * -0.11)}px`);

      // Subtle horizontal glide of the 3D tilted card fan as you scroll past the hero
      if (fanStage) {
        const rect = fanStage.getBoundingClientRect();
        const rel = (vh * 0.55 - rect.top) / (vh + rect.height);
        const clamped = Math.max(-0.5, Math.min(1.5, rel));
        const shiftPx = (clamped - 0.3) * -78;
        root.style.setProperty('--sc-fan-x', `${shiftPx.toFixed(1)}px`);
      }

      // Smooth Brilliant-style scroll-scrubbed perspective lift on each feature story row
      for (const row of scrubRows) {
        const r = row.getBoundingClientRect();
        if (r.bottom < -120 || r.top > vh + 120) continue;
        // 0 when entering from bottom -> 1 when comfortably in focus
        const prog = Math.max(0, Math.min(1, (vh * 0.96 - r.top) / (vh * 0.48)));
        const ease = 1 - (1 - prog) ** 3;
        row.style.setProperty('--scrub-y', `${((1 - ease) * 26).toFixed(1)}px`);
        row.style.setProperty('--scrub-rx', `${((1 - ease) * 3.2).toFixed(2)}deg`);
        row.style.setProperty('--scrub-sc', `${(0.972 + ease * 0.028).toFixed(4)}`);
      }
    }

    // Smoothly morph the whole page background color as each band crosses viewport center
    if (bgBands.length) {
      const mid = vh * 0.48;
      let activeBg = bgBands[0].dataset.bandBg;
      for (const band of bgBands) {
        const r = band.getBoundingClientRect();
        if (r.top <= mid) activeBg = band.dataset.bandBg;
      }
      if (activeBg) root.style.setProperty('--sc-bg-cur', activeBg);
    }

    // Flip frosted pill navbar to dark glass cleanly when scrolling over the dark bottom section
    if (navEl && darkBand) {
      const dr = darkBand.getBoundingClientRect();
      navEl.classList.toggle('is-over-dark', dr.top <= 68);
    }
  };

  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(updateScroll);
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  updateScroll();

  // 2. Smooth Scroll Fade-Up Reveals (re-checks above-the-fold immediately so LCP is instant)
  const revealEls = [...document.querySelectorAll('[data-reveal]')];
  if (!reducedMotion && 'IntersectionObserver' in window && revealEls.length) {
    const revObs = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revObs.unobserve(entry.target);
        }
      }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    revealEls.forEach((el) => revObs.observe(el));
    requestAnimationFrame(() => {
      const vh = window.innerHeight || 800;
      revealEls.forEach((el) => {
        if (el.getBoundingClientRect().top < vh * 0.94) el.classList.add('is-visible');
      });
    });
  } else {
    revealEls.forEach((el) => el.classList.add('is-visible'));
  }

  // 3. Animated KPI Stat Counters
  const countEls = [...document.querySelectorAll('[data-count-to]')];
  const runCounter = (el) => {
    const target = Number(el.dataset.countTo || 0);
    const suffix = el.dataset.countSuffix || '';
    const prefix = el.dataset.countPrefix || '';
    const numLocale = isNo ? 'nb-NO' : 'en-US';
    if (!Number.isFinite(target) || reducedMotion) {
      el.textContent = `${prefix}${target.toLocaleString(numLocale)}${suffix}`;
      return;
    }
    const start = performance.now();
    const dur = 820;
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - (1 - t) ** 3;
      el.textContent = `${prefix}${Math.round(target * eased).toLocaleString(numLocale)}${suffix}`;
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  if ('IntersectionObserver' in window && countEls.length) {
    const cObs = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          runCounter(e.target);
          cObs.unobserve(e.target);
        }
      }
    }, { threshold: 0.35 });
    countEls.forEach((el) => cObs.observe(el));
  }

  // 4. Interactive Hero 4-Clip Cinema Switcher
  const heroVideo = document.getElementById('sc-hero-video');
  const heroBadge = document.getElementById('sc-hero-badge');
  const heroTabs = [...document.querySelectorAll('[data-hero-clip]')];
  if (heroVideo && heroTabs.length) {
    heroTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        heroTabs.forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        if (btn.dataset.clipPoster) heroVideo.setAttribute('poster', btn.dataset.clipPoster);
        if (heroBadge && btn.dataset.clipCaption) heroBadge.textContent = btn.dataset.clipCaption;
        const sources = heroVideo.querySelectorAll('source');
        if (sources[0] && btn.dataset.clipWebm) sources[0].src = btn.dataset.clipWebm;
        if (sources[1] && btn.dataset.clipMp4) sources[1].src = btn.dataset.clipMp4;
        heroVideo.load();
        if (!reducedMotion) heroVideo.play().catch(() => {});
      });
    });
  }

  // 5. Brilliant-Style Interactive Topic / Canvas Course Switcher
  const topicTabs = [...document.querySelectorAll('[data-topic-tab]')];
  const topicPanels = [...document.querySelectorAll('[data-topic-panel]')];
  if (topicTabs.length && topicPanels.length) {
    topicTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const key = tab.dataset.topicTab;
        topicTabs.forEach((t) => {
          const on = t === tab;
          t.classList.toggle('is-active', on);
          t.setAttribute('aria-selected', String(on));
        });
        topicPanels.forEach((panel) => {
          panel.hidden = panel.dataset.topicPanel !== key;
        });
      });
    });
  }

  // 6. Brilliant-Style Depth-Stacked 5-Card Spotlight Deck
  const deckCards = [...document.querySelectorAll('[data-deck-idx]')];
  const deckDots = [...document.querySelectorAll('[data-deck-dot]')];
  if (deckCards.length) {
    let activeIdx = 2;
    const paintDeck = (idx) => {
      activeIdx = ((idx % deckCards.length) + deckCards.length) % deckCards.length;
      deckCards.forEach((card, i) => {
        const dist = Math.abs(i - activeIdx);
        card.classList.toggle('is-active', dist === 0);
        card.classList.toggle('is-near', dist === 1);
      });
      deckDots.forEach((dot, i) => {
        dot.classList.toggle('is-active', i === activeIdx);
        dot.setAttribute('aria-pressed', String(i === activeIdx));
      });
    };
    deckCards.forEach((c, i) => c.addEventListener('click', () => paintDeck(i)));
    deckDots.forEach((d, i) => d.addEventListener('click', () => paintDeck(i)));
    paintDeck(activeIdx);
  }

  // 7. Viewport-aware lazy video playback + Pause/Play toggles
  const videos = [...document.querySelectorAll('video[data-sc-video]')];
  if ('IntersectionObserver' in window && videos.length) {
    const vObs = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const v = e.target;
        if (v.dataset.userPaused === '1') continue;
        if (e.isIntersecting && !reducedMotion) {
          if (v.preload === 'none') v.preload = 'metadata';
          v.play().catch(() => {});
        } else {
          v.pause();
        }
      }
    }, { threshold: 0.22 });
    videos.forEach((v) => vObs.observe(v));
  }
  document.querySelectorAll('[data-video-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = document.getElementById(btn.dataset.videoToggle);
      if (!v) return;
      if (v.paused) {
        v.dataset.userPaused = '0';
        v.play().catch(() => {});
        btn.textContent = isNo ? 'Pause' : 'Pause';
      } else {
        v.dataset.userPaused = '1';
        v.pause();
        btn.textContent = isNo ? 'Spill av' : 'Play';
      }
    });
  });

  // 8. Interactive Brilliant-style mini-playgrounds (Live Break-Even Check + Circadian Work-Hours Slider)
  const tryInput = document.getElementById('sc-try-be-input');
  const tryBtn = document.getElementById('sc-try-be-btn');
  const tryStatus = document.getElementById('sc-try-be-status');
  const checkBreakEven = () => {
    if (!tryInput || !tryStatus) return;
    const raw = String(tryInput.value || '').trim().replace(/\s+/g, '').replace(',', '.');
    const num = Number(raw);
    if (!raw || !Number.isFinite(num)) {
      tryStatus.className = 'sc-try-status is-warn';
      tryStatus.textContent = isNo
        ? 'Tips: Faste kostnader (240 000) ÷ Dekningsbidrag (120 − 70 = 50)'
        : 'Hint: Fixed Costs (240,000) ÷ Contribution Margin (120 − 70 = 50)';
      return;
    }
    if (Math.abs(num - 4800) <= 96) {
      tryStatus.className = 'sc-try-status is-good';
      tryStatus.textContent = isNo
        ? '✓ Helt riktig (4 800 enheter) · +4 poeng · Du slo AI-par!'
        : '✓ Exact match (4,800 units) · +4 pts · You Beat the AI Par!';
    } else {
      tryStatus.className = 'sc-try-status is-warn';
      tryStatus.textContent = isNo
        ? `Ikke helt (${num}) — prøv 240 000 ÷ (120 − 70) = 4800`
        : `Not quite (${num}) — try 240,000 ÷ (120 − 70) = 4800`;
    }
  };
  tryBtn?.addEventListener('click', checkBreakEven);
  tryInput?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); checkBreakEven(); } });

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
    if (peakOut) peakOut.textContent = isNo ? `${peak}t tungt fokus (08:00–15:00)` : `${peak}h Peak Deep Focus (08:00–15:00)`;
    if (revOut) revOut.textContent = isNo ? `${rev}t FSRS-repetisjon · 8t søvn låst` : `${rev}h Evening FSRS Review · 8h Sleep Locked`;
  };
  workSlider?.addEventListener('input', updateCalBudget);
  updateCalBudget();

  // 9. Remember tour seen when entering workspace (+ forward optional ?code= / ?invite= param cleanly)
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
