/* Study-OS Showcase Scroll & Video Choreography (zero deps, 100% SEO-safe progressive enhancement) */
'use strict';

(() => {
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reducedMotion) {
    document.documentElement.classList.add('sc-motion-ready');
  }

  // 1. Scroll progress hairline
  const fill = document.getElementById('sc-progress-fill');
  if (fill) {
    const updateProgress = () => {
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const pct = Math.max(0, Math.min(100, (window.scrollY / max) * 100));
      fill.style.width = `${pct.toFixed(2)}%`;
    };
    window.addEventListener('scroll', updateProgress, { passive: true });
    updateProgress();
  }

  // 2. Smooth IntersectionObserver scroll reveals
  const revealEls = [...document.querySelectorAll('[data-reveal]')];
  if (!reducedMotion && 'IntersectionObserver' in window && revealEls.length) {
    const revObs = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revObs.unobserve(entry.target);
        }
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    revealEls.forEach((el) => revObs.observe(el));
    // Guarantee above-the-fold reveals immediately
    requestAnimationFrame(() => {
      revealEls.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.top < window.innerHeight * 0.92) el.classList.add('is-visible');
      });
    });
  } else {
    revealEls.forEach((el) => el.classList.add('is-visible'));
  }

  // 3. Animated KPI stat counters on scroll-in
  const countEls = [...document.querySelectorAll('[data-count-to]')];
  const runCounter = (el) => {
    const target = Number(el.dataset.countTo || 0);
    const suffix = el.dataset.countSuffix || '';
    const prefix = el.dataset.countPrefix || '';
    if (!Number.isFinite(target) || reducedMotion) {
      el.textContent = `${prefix}${target.toLocaleString('en-US')}${suffix}`;
      return;
    }
    const start = performance.now();
    const dur = 850;
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - (1 - t) ** 3;
      const val = Math.round(target * eased);
      el.textContent = `${prefix}${val.toLocaleString('en-US')}${suffix}`;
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

  // 4. Interactive Hero Stage Switcher (swap clips instantly + highlight pill)
  const heroVideo = document.getElementById('sc-hero-video');
  const heroBadge = document.getElementById('sc-hero-badge');
  const heroTabs = [...document.querySelectorAll('[data-hero-clip]')];
  if (heroVideo && heroTabs.length) {
    const switchClip = (btn) => {
      const webm = btn.dataset.clipWebm || '';
      const mp4 = btn.dataset.clipMp4 || '';
      const poster = btn.dataset.clipPoster || '';
      const caption = btn.dataset.clipCaption || '';
      heroTabs.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      });
      if (poster) heroVideo.setAttribute('poster', poster);
      if (heroBadge && caption) heroBadge.textContent = caption;
      const sources = heroVideo.querySelectorAll('source');
      if (sources[0] && webm) sources[0].src = webm;
      if (sources[1] && mp4) sources[1].src = mp4;
      heroVideo.load();
      if (!reducedMotion) {
        heroVideo.play().catch(() => {});
      }
    };
    heroTabs.forEach((btn) => btn.addEventListener('click', () => switchClip(btn)));
  }

  // 5. Viewport-aware lazy video playback (only plays clips currently visible — silky battery + CPU)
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
    }, { threshold: 0.25 });
    videos.forEach((v) => vObs.observe(v));
  }

  // 6. Pause / Play micro-buttons on every clip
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
        btn.textContent = 'Play';
      }
    });
  });

  // 7. Mark welcome page visited so returning students know they've toured it
  document.querySelectorAll('[data-enter-workspace]').forEach((a) => {
    a.addEventListener('click', () => {
      try { localStorage.setItem('study-os-welcome-dismissed-v1', '1'); } catch {}
    });
  });
})();
