'use strict';

/**
 * Study-OS Flagship Interactive Spotlight & Narrated Voiceover Guided Tour
 * Zero-dependency onboarding walkthrough that smoothly glides a spotlight cutout
 * across real views, teaches the `O` split-screen Reference shortcut and key
 * Study-OS workflows, and includes a slow, clear Voiceover + Auto-Play Video Mode.
 */
window.StudySpotlightTour = (() => {
  const STORAGE_KEY = 'study-os-spotlight-tour-v2';
  const VOICE_PREF_KEY = 'study-os-tour-voice-pref-v1';
  const { esc } = window.StudyUI || { esc: (s) => String(s ?? '') };

  let active = false;
  let stepIndex = 0;
  let stepToken = 0;
  let overlayEl = null;
  let ringEl = null;
  let cardEl = null;
  let activeTargetEl = null;
  let restoreView = 'home';
  let rafRepos = 0;
  let autoAdvanceTimer = 0;

  // Voiceover playback state
  let voiceEnabled = false;
  let autoPlayMode = false;
  let voiceSpeaking = false;
  let voiceRate = 0.94;
  let activeAudioEl = null;
  let activeUtterance = null;

  const isNb = () => (typeof window !== 'undefined' && window.StudyI18n?.getLang?.() === 'nb');
  const t = (en, nb) => (isNb() ? nb : en);

  function loadVoicePrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(VOICE_PREF_KEY) || '{}');
      if (saved && typeof saved === 'object') {
        if (typeof saved.rate === 'number' && saved.rate >= 0.75 && saved.rate <= 1.35) {
          voiceRate = saved.rate;
        }
      }
    } catch {}
  }

  function saveVoicePrefs() {
    try {
      localStorage.setItem(VOICE_PREF_KEY, JSON.stringify({ rate: voiceRate }));
    } catch {}
  }

  function getSteps() {
    return [
      {
        id: 'home',
        nav: 'home',
        badge: t('Command Center', 'Kommandosenter'),
        selector: '#up-next-hero',
        fallbackSelector: '#view-home',
        title: t('Welcome to Study-OS — Start in 1 Click', 'Velkommen til Study-OS — Start med 1 klikk'),
        body: t(
          'Your command center automatically picks your highest-priority exam block — or jump straight into any course below for active-recall drills and past papers.',
          'Kommandosenteret velger automatisk din viktigste eksamensøkt — eller hopp rett inn i et emne under for aktiv gjenkalling og tidligere eksamener.'
        ),
        voiceScript: t(
          'Welcome to Study O S. This is your Command Center. At the top, Study O S recommends your highest priority block based on your upcoming exams and memory decay. You can start studying in one click, or pick any course below.',
          'Velkommen til Study O S. Dette er kommandosenteret ditt. Øverst foreslår Study O S den viktigste økten din basert på eksamensdatoer og repetisjon, slik at du kommer i gang med ett klikk.'
        ),
        shortcuts: [
          { key: '⌘K', label: t('Quick jump anywhere', 'Hurtighopp overalt') },
        ],
        placement: 'bottom',
      },
      {
        id: 'reference-o',
        nav: 'home',
        badge: t('Pro Workflow · Press O', 'Proff-arbeidsflyt · Trykk O'),
        selector: '#up-next-hero, #global-header',
        fallbackSelector: '#view-home',
        title: t('Press O inside any question to expand Reference', 'Trykk O i enhver oppgave for å åpne Referanse'),
        body: t(
          'Inside the Exercise Runner, press O anytime to open your structured course Reference side-by-side — showing Needed sections, a visual Chapter Map, and ↑↓ Search. Use 1–5 for instant MCQ answers and N for Next.',
          'Inne i oppgaveløseren kan du trykke O når som helst for å åpne strukturert Referanse side om side — med Nødvendige seksjoner, visuelt Kapittelkart og piltast-søk. Bruk 1–5 for flervalg og N for Neste.'
        ),
        voiceScript: t(
          'Here is the single biggest power move in Study O S. Whenever you are solving a question or mock exam, press the letter O on your keyboard. That instantly expands your course reference sheet side by side, showing only the exact sections needed for that question, plus a visual chapter map and arrow-key search. You can also press numbers one through five to answer multiple choice questions, H for a hint, and N to move to the next question.',
          'Her er det viktigste hurtigtrikset i Study O S. Når du løser en oppgave eller prøveeksamen, trykker du bare bokstaven O på tastaturet. Da åpnes referansearket side om side med akkurat de seksjonene du trenger, et visuelt kapittelkart og hurtigsøk med piltastene.'
        ),
        shortcuts: [
          { key: 'O', label: t('Toggle split Reference', 'Åpne/lukk Referanse'), highlight: true },
          { key: '1–5', label: t('Answer MCQ', 'Velg svar') },
          { key: 'N', label: t('Next question', 'Neste oppgave') },
          { key: 'H', label: t('1-step hint', 'Ett stegs hint') },
          { key: 'P', label: t('Pause clock', 'Pause klokke') },
        ],
        visualDemo: 'runner-ref-o',
        placement: 'bottom',
      },
      {
        id: 'timer',
        nav: 'home',
        badge: t('Focus Engine & Debrief', 'Fokusmotor & Oppsummering'),
        selector: '#global-work-action-btn',
        fallbackSelector: '#global-work-pill',
        title: t('Deep focus waves & visual Break Debrief', 'Dype fokusøkter og visuell pause-oppsummering'),
        body: t(
          'Run clean 50m or 75m focus waves. Every earned break shows an instant visual Session Debrief comparing your accuracy ring, Beat-AI pace, and wave trend directly against your 7-day benchmark.',
          'Kjør rene 50- eller 75-minutters fokusøkter. Hver opptjente pause gir en visuell oppsummering som sammenligner nøyaktighet, tempo mot KI og utvikling rett mot 7-dagers snittet ditt.'
        ),
        voiceScript: t(
          'At the top bar is your Focus Engine. Run clean fifty or seventy-five minute waves, and when you take an earned break, Study O S displays a visual Session Debrief with your accuracy ring, pace against A I par, and a wave trend chart compared directly to your seven-day benchmark.',
          'Øverst finner du fokusmotoren. Kjør økter på femti eller syttifem minutter, og få en visuell pause-oppsummering med nøyaktighetsring, tempo mot KI og trendlinje mot sjudagers-snittet ditt.'
        ),
        placement: 'bottom',
      },
      {
        id: 'exams',
        nav: 'exams',
        badge: t('WISEflow Simulator', 'WISEflow-simulator'),
        selector: '#exams-root .exams-hero, #exams-root .exam-course-card, #exams-root',
        fallbackSelector: '[data-nav="exams"]',
        title: t('Timed WISEflow exams, Aids & Retry Failed', 'Tidsstyrte WISEflow-eksamener, hjelpemidler & Repetisjon'),
        body: t(
          'Sit authentic timed papers in Blind Exam or Guided Practice mode, check permitted exam aids & dictionary rules per course, and use Retry Failed with science-backed spacing to clear red items cleanly.',
          'Ta realistiske eksamener i Blind- eller Øvingsmodus, se tillatte hjelpemidler og ordbokregler per emne, og bruk Prøv feil på nytt med smart repetisjon.'
        ),
        voiceScript: t(
          'In the Exams tab, you can sit full timed WISEflow exams in either strict Blind Mode or Guided Practice. Each course shows permitted exam aids and dictionary rules, and after any exam you can retry only the questions you missed while preserving your personal best grade.',
          'I Eksamen-fanen kan du ta tidsstyrte WISEflow-eksamener i blind modus eller øvingsmodus, se tillatte hjelpemidler per fag, og ta kun feilbesvarte oppgaver på nytt.'
        ),
        placement: 'bottom',
      },
      {
        id: 'notes',
        nav: 'references',
        badge: t('Living Notes & PDFs', 'Notater & PDF-er'),
        selector: '#references-root .obs-doc-sheet, #references-root .ref-workbench, #references-root',
        fallbackSelector: '[data-nav="references"]',
        title: t('Structured KaTeX sheets, ↑↓ Search & Sources', 'Strukturerte KaTeX-ark, ↑↓-søk og Kilder'),
        body: t(
          'Browse full semester reference sheets with instant ↑↓ + Enter outline search, toggle inline source citations on or off for distraction-free reading, and attach your own Canvas or textbook PDFs privately.',
          'Les komplette referanseark med hurtigsøk via piltaster og Enter, skru kildehenvisninger av eller på for rolig lesing, og legg til egne Canvas- eller lærebok-PDF-er lokalt.'
        ),
        voiceScript: t(
          'The Notes tab holds your complete reference library. Use the outline search with up and down arrow keys and Enter to jump anywhere instantly, toggle inline source citations off whenever you want clean reading, or attach local course P D Fs privately inside your browser.',
          'Notatfanen samler hele pensumbiblioteket ditt. Bruk piltastene og Enter i søkefeltet for å hoppe rett til et tema, eller skru av kildehenvisninger for roligere lesing.'
        ),
        shortcuts: [
          { key: '↑ ↓', label: t('Navigate search hits', 'Bla i søketreff') },
          { key: '↵', label: t('Jump to section', 'Hopp til seksjon') },
        ],
        placement: 'bottom',
      },
      {
        id: 'metrics',
        nav: 'analytics',
        badge: t('Readiness & Memory', 'Beredskap & Minne'),
        selector: '#mc-exam-forecast-card, #analytics-root .mc-hero, #analytics-root',
        fallbackSelector: '[data-nav="analytics"]',
        title: t('Track UPI, FSRS memory & exam grade forecast', 'Følg UPI, FSRS-minne og karakterprognose'),
        body: t(
          'Monitor your real Universal Productivity Index, forgetting curve, topic weak spots, and closed-book independence so you know which chapters move your exam grade fastest.',
          'Se din virkelige produktivitetsindeks, glemmekurve, svakeste temaer og prestasjon uten hjelpemidler, slik at du ser hvilke kapitler som løfter karakteren raskest.'
        ),
        voiceScript: t(
          'Your Metrics dashboard tracks pure objective performance: your Universal Productivity Index, spaced-repetition memory curve, weakest lessons, and closed-book readiness before exam day.',
          'Metrikk-oversikten sporer kun objektive tall: produktivitetsindeks, repetisjonskurve, svakeste temaer og eksamensberedskap uten hjelpemidler.'
        ),
        placement: 'bottom',
      },
      {
        id: 'community',
        nav: 'community',
        badge: t('Live Community', 'Fellesskap'),
        selector: '#community-leaderboard-mount, #community-social, #community-root',
        fallbackSelector: '[data-nav="community"]',
        title: t('Leaderboard, Study Pods & Course Sharing', 'Toppliste, lesegrupper og deling'),
        body: t(
          'Sort the live leaderboard by Active, Hours, or Accuracy, join Study Together pods with classmates, and share custom question playlists in 1 click.',
          'Sorter topplisten etter Aktiv nå, Timer eller Nøyaktighet, bli med i lesegrupper og del oppgavesett med medstudenter med ett klikk.'
        ),
        voiceScript: t(
          'In Community, you can sort the live leaderboard by who is studying right now, total hours, or accuracy, join Study Together pods, and share question playlists with classmates.',
          'I Fellesskap kan du sortere topplisten etter aktive studenter, timer eller nøyaktighet, og dele oppgavesett med medstudenter.'
        ),
        placement: 'bottom',
        waitMs: 320,
      },
      {
        id: 'tools',
        nav: 'home',
        badge: t('AI, Pad & Sync', 'KI, Nettbrett & Synk'),
        selector: '#hdr-settings-btn',
        fallbackSelector: '#hdr-al-btn',
        title: t('Adamlite AI, Canvas Sync, Live Pad & Replay', 'Adamlite KI, Canvas-synk, Live Pad & Start på nytt'),
        body: t(
          'Open Adamlite for Socratic hints and written answer audits, pair your tablet for live handwriting checks, connect BI Canvas & TimeEdit in Settings, or replay this voiced tour anytime.',
          'Åpne Adamlite for hint og vurdering av skriftlige svar, koble til nettbrett for live håndskrift, synk Canvas og TimeEdit i Innstillinger, eller spill av denne omvisningen igjen når som helst.'
        ),
        voiceScript: t(
          'Finally, in the top right you have Adamlite A I for step-by-step hints and written audits, plus Settings to connect your Canvas, timetable, and WISEflow browser extension. You can replay this guided voice tour anytime from Settings. Good luck — let us start studying.',
          'Til slutt finner du Adamlite KI øverst til høyre for hint og vurderinger, og Innstillinger for å koble til Canvas, timeplan og WISEflow. Du kan alltid spille av denne omvisningen på nytt fra Innstillinger. Lykke til med lesingen!'
        ),
        placement: 'bottom',
      },
    ];
  }

  function hasSeen() {
    try { return localStorage.getItem(STORAGE_KEY) === 'done'; } catch { return false; }
  }

  function markSeen() {
    try { localStorage.setItem(STORAGE_KEY, 'done'); } catch {}
  }

  function reset() {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem('study-os-ref-o-tip-v1');
    } catch {}
  }

  function pickBestSpeechVoice(langCode) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices?.() || [];
    if (!voices.length) return null;
    const wantNb = langCode === 'nb';
    const matching = voices.filter((v) => {
      const l = String(v.lang || '').toLowerCase();
      return wantNb ? (l.startsWith('nb') || l.startsWith('no')) : l.startsWith('en');
    });
    const pool = matching.length ? matching : voices;
    const scoreVoice = (v) => {
      const name = String(v.name || '').toLowerCase();
      const lang = String(v.lang || '').toLowerCase();
      let score = 0;
      if (/natural|neural|wavenet|studio|premium|enhanced|siri/i.test(name)) score += 60;
      if (/google/i.test(name)) score += 38;
      if (wantNb && /nora|henrik|ingrid/i.test(name)) score += 30;
      if (!wantNb && /samantha|ava|zoe|allison|serena|daniel|jamie|aria|jenny/i.test(name)) score += 28;
      if (!wantNb && (lang === 'en-us' || lang === 'en-gb')) score += 12;
      if (v.localService) score += 6;
      if (/compact|espeak|fred|albert|bad news|bells|boing|bubbles|cellos|whisper|zarvox/i.test(name)) score -= 80;
      return score;
    };
    return [...pool].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] || null;
  }

  function stopVoice({ keepEnabled = true } = {}) {
    clearTimeout(autoAdvanceTimer);
    autoAdvanceTimer = 0;
    voiceSpeaking = false;
    if (!keepEnabled) {
      voiceEnabled = false;
      autoPlayMode = false;
    }
    if (activeAudioEl) {
      try {
        activeAudioEl.pause();
        activeAudioEl.src = '';
      } catch {}
      activeAudioEl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    activeUtterance = null;
    syncVoiceUiState();
  }

  function syncVoiceUiState() {
    if (!cardEl) return;
    const voiceBtn = cardEl.querySelector('#study-tour-voice-btn');
    const autoBtn = cardEl.querySelector('#study-tour-autoplay-btn');
    const speedBtn = cardEl.querySelector('#study-tour-speed-btn');
    const waveEl = cardEl.querySelector('.tour-voice-wave');
    if (voiceBtn) {
      voiceBtn.classList.toggle('is-active', voiceEnabled || voiceSpeaking);
      voiceBtn.setAttribute('aria-pressed', String(voiceEnabled || voiceSpeaking));
      const lbl = voiceBtn.querySelector('[data-voice-lbl]');
      if (lbl) {
        lbl.textContent = voiceSpeaking
          ? t('Pause voice', 'Pause stemme')
          : voiceEnabled
          ? t('Replay voice', 'Spill igjen')
          : t('Voice guide', 'Stemmeguide');
      }
    }
    if (autoBtn) {
      autoBtn.classList.toggle('is-active', autoPlayMode);
      autoBtn.setAttribute('aria-pressed', String(autoPlayMode));
    }
    if (speedBtn) {
      speedBtn.textContent = `${voiceRate.toFixed(2).replace(/0$/, '')}×`;
    }
    if (waveEl) {
      waveEl.classList.toggle('is-speaking', voiceSpeaking);
    }
  }

  function onNarrationEnded(myToken, stepsCount) {
    if (!active || myToken !== stepToken) return;
    voiceSpeaking = false;
    syncVoiceUiState();
    if (autoPlayMode && stepIndex < stepsCount - 1) {
      clearTimeout(autoAdvanceTimer);
      autoAdvanceTimer = setTimeout(() => {
        if (active && autoPlayMode && myToken === stepToken) {
          goToStep(stepIndex + 1);
        }
      }, 900);
    } else if (autoPlayMode && stepIndex >= stepsCount - 1) {
      autoPlayMode = false;
      syncVoiceUiState();
    }
  }

  function speakStep(step, myToken, stepsCount) {
    stopVoice({ keepEnabled: true });
    if (!voiceEnabled || !step?.voiceScript) return;

    const langCode = isNb() ? 'nb' : 'en';
    const audioBase = typeof window !== 'undefined' && typeof window.STUDY_OS_TOUR_AUDIO_BASE === 'string'
      ? window.STUDY_OS_TOUR_AUDIO_BASE.replace(/\/$/, '')
      : '';

    const speakWithWebSpeech = () => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
        voiceEnabled = false;
        autoPlayMode = false;
        window.StudyUI?.toast?.(t('Voiceover is not supported in this browser.', 'Stemmeguide støttes ikke i denne nettleseren.'));
        syncVoiceUiState();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(step.voiceScript);
        utt.lang = langCode === 'nb' ? 'nb-NO' : 'en-US';
        utt.rate = voiceRate;
        utt.pitch = 1.0;
        const bestVoice = pickBestSpeechVoice(langCode);
        if (bestVoice) utt.voice = bestVoice;
        utt.onstart = () => {
          if (!active || myToken !== stepToken) return;
          voiceSpeaking = true;
          syncVoiceUiState();
        };
        utt.onend = () => onNarrationEnded(myToken, stepsCount);
        utt.onerror = () => {
          if (!active || myToken !== stepToken) return;
          voiceSpeaking = false;
          syncVoiceUiState();
        };
        activeUtterance = utt;
        voiceSpeaking = true;
        syncVoiceUiState();
        window.speechSynthesis.speak(utt);
      } catch {
        voiceSpeaking = false;
        syncVoiceUiState();
      }
    };

    if (audioBase) {
      const audio = new Audio(`${audioBase}/${langCode}/step-${encodeURIComponent(step.id)}.mp3`);
      audio.playbackRate = voiceRate;
      activeAudioEl = audio;
      audio.onplay = () => {
        if (!active || myToken !== stepToken) return;
        voiceSpeaking = true;
        syncVoiceUiState();
      };
      audio.onended = () => onNarrationEnded(myToken, stepsCount);
      audio.onerror = () => {
        if (activeAudioEl === audio) activeAudioEl = null;
        speakWithWebSpeech();
      };
      audio.play().catch(() => {
        if (activeAudioEl === audio) activeAudioEl = null;
        speakWithWebSpeech();
      });
      return;
    }

    speakWithWebSpeech();
  }

  function isVisibleRect(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  }

  function findTarget(step) {
    const selectors = [step.selector, step.fallbackSelector].filter(Boolean);
    for (const sel of selectors) {
      const list = document.querySelectorAll(sel);
      for (const el of list) {
        if (isVisibleRect(el)) return el;
      }
    }
    return null;
  }

  function clearTargetHighlight() {
    if (activeTargetEl && activeTargetEl.isConnected) {
      activeTargetEl.classList.remove('tour-spotlight-target');
    }
    activeTargetEl = null;
  }

  function ensureOverlay() {
    if (overlayEl && overlayEl.isConnected) return;
    overlayEl = document.createElement('div');
    overlayEl.id = 'study-tour-overlay';
    overlayEl.className = 'study-tour-overlay';
    overlayEl.setAttribute('aria-hidden', 'false');

    ringEl = document.createElement('div');
    ringEl.id = 'study-tour-ring';
    ringEl.className = 'study-tour-ring';
    ringEl.setAttribute('aria-hidden', 'true');

    cardEl = document.createElement('section');
    cardEl.id = 'study-tour-popover';
    cardEl.className = 'study-tour-popover';
    cardEl.setAttribute('role', 'dialog');
    cardEl.setAttribute('aria-modal', 'true');
    cardEl.setAttribute('aria-labelledby', 'study-tour-title');
    cardEl.tabIndex = -1;

    overlayEl.appendChild(ringEl);
    overlayEl.appendChild(cardEl);
    document.body.appendChild(overlayEl);

    overlayEl.addEventListener('click', (ev) => {
      if (ev.target === overlayEl) finish(true);
    });
  }

  function positionSpotlightAndCard(target, step) {
    if (!overlayEl || !ringEl || !cardEl) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = vw < 640 ? 6 : 10;

    let rect = null;
    if (target && isVisibleRect(target)) {
      const raw = target.getBoundingClientRect();
      const maxH = Math.min(Math.max(120, vh * 0.42), 360);
      const clampedTop = Math.max(8, Math.min(raw.top, vh - 80));
      const clampedLeft = Math.max(8, Math.min(raw.left, vw - 40));
      const clampedW = Math.max(36, Math.min(raw.width, vw - clampedLeft - 8));
      const clampedH = Math.max(32, Math.min(raw.height, maxH, vh - clampedTop - 8));
      rect = {
        top: Math.max(4, clampedTop - pad),
        left: Math.max(4, clampedLeft - pad),
        width: Math.min(vw - 8, clampedW + pad * 2),
        height: Math.min(vh - 8, clampedH + pad * 2),
      };
      rect.bottom = rect.top + rect.height;
      rect.right = rect.left + rect.width;
    }

    if (rect) {
      ringEl.classList.remove('is-centered');
      ringEl.style.top = `${Math.round(rect.top)}px`;
      ringEl.style.left = `${Math.round(rect.left)}px`;
      ringEl.style.width = `${Math.round(rect.width)}px`;
      ringEl.style.height = `${Math.round(rect.height)}px`;
    } else {
      ringEl.classList.add('is-centered');
      ringEl.style.top = `${Math.round(vh * 0.5)}px`;
      ringEl.style.left = `${Math.round(vw * 0.5)}px`;
      ringEl.style.width = '0px';
      ringEl.style.height = '0px';
    }

    cardEl.style.maxWidth = `${Math.min(420, vw - 24)}px`;
    const cardRect = cardEl.getBoundingClientRect();
    const cw = cardRect.width || Math.min(410, vw - 24);
    const ch = cardRect.height || 260;
    const gap = 14;

    let top = Math.round((vh - ch) / 2);
    let left = Math.round((vw - cw) / 2);

    if (rect) {
      const spaceBelow = vh - rect.bottom - gap;
      const spaceAbove = rect.top - gap;
      if (step.placement !== 'top' && spaceBelow >= ch + 12) {
        top = Math.round(rect.bottom + gap);
      } else if (spaceAbove >= ch + 12) {
        top = Math.round(rect.top - ch - gap);
      } else {
        top = Math.max(12, Math.min(vh - ch - 14, Math.round(rect.bottom + gap)));
      }
      const centerX = rect.left + rect.width / 2 - cw / 2;
      left = Math.max(12, Math.min(vw - cw - 12, Math.round(centerX)));
    }

    cardEl.style.top = `${Math.max(10, Math.min(vh - ch - 10, top))}px`;
    cardEl.style.left = `${Math.max(10, Math.min(vw - cw - 10, left))}px`;
  }

  function renderVisualDemoHtml(demoId) {
    if (demoId !== 'runner-ref-o') return '';
    return `
      <div class="tour-ref-demo" aria-hidden="true">
        <div class="tour-ref-demo-pane is-ref">
          <div class="tour-ref-demo-bar">
            <span class="tour-ref-pill is-on">Needed</span>
            <span class="tour-ref-pill">Map</span>
            <span class="tour-ref-pill">Search ↑↓</span>
          </div>
          <div class="tour-ref-demo-lines">
            <span class="is-accent"></span>
            <span></span>
            <span class="is-short"></span>
          </div>
        </div>
        <div class="tour-ref-demo-key">
          <kbd>O</kbd>
          <small>${esc(t('expands', 'åpner'))}</small>
        </div>
        <div class="tour-ref-demo-pane is-q">
          <div class="tour-ref-demo-bar">
            <span class="tour-ref-pill">Question · 1–5</span>
          </div>
          <div class="tour-ref-demo-lines">
            <span></span>
            <span class="is-short"></span>
          </div>
        </div>
      </div>
    `;
  }

  function renderCard(step, idx, steps) {
    const total = steps.length;
    const isLast = idx === total - 1;
    const dotsHtml = steps.map((s, i) =>
      `<button type="button" class="tour-dot${i === idx ? ' is-active' : i < idx ? ' is-done' : ''}" data-tour-jump="${i}" aria-label="${esc(`${t('Step', 'Steg')} ${i + 1}: ${s.title}`)}" title="${esc(s.title)}"></button>`
    ).join('');

    const shortcutsHtml = Array.isArray(step.shortcuts) && step.shortcuts.length
      ? `<div class="tour-kbd-row">${step.shortcuts.map((sc) =>
          `<span class="tour-kbd-chip${sc.highlight ? ' is-highlight' : ''}"><kbd>${esc(sc.key)}</kbd><span>${esc(sc.label)}</span></span>`
        ).join('')}</div>`
      : '';

    const demoHtml = renderVisualDemoHtml(step.visualDemo);

    cardEl.innerHTML = `
      <div class="tour-card-top">
        <div class="tour-card-meta">
          <span class="badge live">${esc(step.badge)}</span>
          <span class="tour-step-count">${idx + 1} / ${total}</span>
        </div>
        <div class="tour-voice-bar">
          <button type="button" class="tour-voice-btn${voiceEnabled || voiceSpeaking ? ' is-active' : ''}" id="study-tour-voice-btn" aria-pressed="${voiceEnabled || voiceSpeaking ? 'true' : 'false'}" title="${esc(t('Listen to a slow voiceover explanation of this feature', 'Lytt til en rolig stemmeguide for denne funksjonen'))}">
            <span class="tour-voice-wave${voiceSpeaking ? ' is-speaking' : ''}" aria-hidden="true"><i></i><i></i><i></i></span>
            <span data-voice-lbl>${esc(voiceSpeaking ? t('Pause voice', 'Pause stemme') : voiceEnabled ? t('Replay voice', 'Spill igjen') : t('Voice guide', 'Stemmeguide'))}</span>
          </button>
          <button type="button" class="tour-voice-mini${autoPlayMode ? ' is-active' : ''}" id="study-tour-autoplay-btn" aria-pressed="${autoPlayMode ? 'true' : 'false'}" title="${esc(t('Auto-advance through every feature like a narrated walkthrough video', 'Gå automatisk gjennom alle funksjoner som en guidet video'))}">${esc(t('Auto-play', 'Auto-spill'))}</button>
          <button type="button" class="tour-voice-mini" id="study-tour-speed-btn" title="${esc(t('Narration speed', 'Fortellerhastighet'))}">${voiceRate.toFixed(2).replace(/0$/, '')}×</button>
          <button type="button" class="mini-tool-btn tour-close-x" id="study-tour-close" aria-label="${esc(t('Skip tour', 'Hopp over omvisning'))}">×</button>
        </div>
      </div>
      <h2 id="study-tour-title" class="tour-card-title">${esc(step.title)}</h2>
      <p class="tour-card-body">${esc(step.body)}</p>
      ${demoHtml}
      ${shortcutsHtml}
      <div class="tour-card-foot">
        <div class="tour-dots" role="tablist" aria-label="${esc(t('Tour steps', 'Omvisningssteg'))}">${dotsHtml}</div>
        <div class="tour-card-actions">
          ${idx > 0
            ? `<button type="button" class="ghost-btn tour-btn" id="study-tour-prev">${esc(t('← Back', '← Tilbake'))}</button>`
            : `<button type="button" class="ghost-btn tour-btn" id="study-tour-skip">${esc(t('Skip', 'Hopp over'))}</button>`}
          <button type="button" class="primary-btn tour-btn" id="study-tour-next">${esc(isLast ? t('Start Studying →', 'Begynn å lese →') : t('Next →', 'Neste →'))}</button>
        </div>
      </div>
    `;

    cardEl.querySelector('#study-tour-close')?.addEventListener('click', () => finish(true));
    cardEl.querySelector('#study-tour-skip')?.addEventListener('click', () => finish(true));
    cardEl.querySelector('#study-tour-prev')?.addEventListener('click', () => {
      autoPlayMode = false;
      goToStep(stepIndex - 1);
    });
    cardEl.querySelector('#study-tour-next')?.addEventListener('click', () => {
      autoPlayMode = false;
      if (isLast) finish(false);
      else goToStep(stepIndex + 1);
    });
    cardEl.querySelectorAll('[data-tour-jump]').forEach((dot) => {
      dot.addEventListener('click', () => {
        autoPlayMode = false;
        goToStep(Number(dot.dataset.tourJump || 0));
      });
    });
    cardEl.querySelector('#study-tour-voice-btn')?.addEventListener('click', () => {
      if (voiceSpeaking) {
        stopVoice({ keepEnabled: false });
      } else {
        voiceEnabled = true;
        speakStep(step, stepToken, total);
      }
    });
    cardEl.querySelector('#study-tour-autoplay-btn')?.addEventListener('click', () => {
      autoPlayMode = !autoPlayMode;
      if (autoPlayMode) {
        voiceEnabled = true;
        speakStep(step, stepToken, total);
      } else {
        stopVoice({ keepEnabled: false });
      }
      syncVoiceUiState();
    });
    cardEl.querySelector('#study-tour-speed-btn')?.addEventListener('click', () => {
      const speeds = [0.85, 0.94, 1.05, 1.15];
      const nextIdx = (speeds.findIndex((s) => Math.abs(s - voiceRate) < 0.03) + 1) % speeds.length;
      voiceRate = speeds[nextIdx];
      saveVoicePrefs();
      syncVoiceUiState();
      if (voiceSpeaking) speakStep(step, stepToken, total);
    });
  }

  function scheduleReposition() {
    if (!active) return;
    cancelAnimationFrame(rafRepos);
    rafRepos = requestAnimationFrame(() => {
      if (!active) return;
      const steps = getSteps();
      const step = steps[stepIndex];
      if (!step) return;
      const target = activeTargetEl && isVisibleRect(activeTargetEl) ? activeTargetEl : findTarget(step);
      positionSpotlightAndCard(target, step);
    });
  }

  function onKeyDown(ev) {
    if (!active) return;
    const steps = getSteps();
    if (ev.key === 'Escape') {
      ev.preventDefault();
      finish(true);
    } else if (ev.key === 'ArrowRight' || (ev.key === 'Enter' && document.activeElement?.closest('#study-tour-popover') && document.activeElement.id === 'study-tour-next')) {
      ev.preventDefault();
      autoPlayMode = false;
      if (stepIndex >= steps.length - 1) finish(false);
      else goToStep(stepIndex + 1);
    } else if (ev.key === 'ArrowLeft' && stepIndex > 0) {
      ev.preventDefault();
      autoPlayMode = false;
      goToStep(stepIndex - 1);
    }
  }

  async function goToStep(idx) {
    if (!active) return;
    const steps = getSteps();
    const clamped = Math.max(0, Math.min(steps.length - 1, idx));
    stepIndex = clamped;
    const myToken = ++stepToken;
    const step = steps[clamped];

    stopVoice({ keepEnabled: true });
    clearTargetHighlight();

    if (step.nav && typeof window.StudyApp?.navigate === 'function') {
      try {
        await window.StudyApp.navigate(step.nav);
      } catch {}
    }
    if (!active || myToken !== stepToken) return;

    const waitMs = Number(step.waitMs || 120);
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    if (!active || myToken !== stepToken) return;

    let target = findTarget(step);
    if (!target && step.nav === 'community') {
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (!active || myToken !== stepToken) return;
      target = findTarget(step);
    }

    if (target) {
      const rect = target.getBoundingClientRect();
      const needsScroll = rect.top < 72 || rect.top > window.innerHeight * 0.55;
      if (needsScroll && !target.closest('#global-header')) {
        try {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          await new Promise((resolve) => setTimeout(resolve, 260));
        } catch {}
      }
      if (!active || myToken !== stepToken) return;
      activeTargetEl = target;
      target.classList.add('tour-spotlight-target');
    }

    renderCard(step, clamped, steps);
    cardEl.classList.remove('is-pop');
    void cardEl.offsetWidth;
    cardEl.classList.add('is-pop');
    positionSpotlightAndCard(target, step);

    setTimeout(() => {
      if (active && myToken === stepToken) scheduleReposition();
    }, 220);

    if (voiceEnabled) {
      speakStep(step, myToken, steps.length);
    }

    window.requestAnimationFrame(() => {
      cardEl?.querySelector('#study-tour-next')?.focus?.({ preventScroll: true });
    });
  }

  function finish(skipped = false) {
    if (!active) return;
    active = false;
    stepToken++;
    stopVoice({ keepEnabled: false });
    markSeen();
    clearTargetHighlight();
    window.removeEventListener('resize', scheduleReposition);
    window.removeEventListener('scroll', scheduleReposition, true);
    document.removeEventListener('keydown', onKeyDown, true);
    if (overlayEl) {
      overlayEl.classList.remove('is-visible');
      const elToRemove = overlayEl;
      overlayEl = null;
      ringEl = null;
      cardEl = null;
      setTimeout(() => elToRemove.remove(), 200);
    }
    if (restoreView && restoreView !== 'runner' && typeof window.StudyApp?.navigate === 'function') {
      const cur = window.StudyApp.getCurrentView?.() || '';
      if (cur !== restoreView) {
        window.StudyApp.navigate(restoreView).catch(() => {});
      }
    }
    if (!skipped) {
      window.StudyUI?.toast?.(t('Tour complete — press O inside any exercise for split-screen Reference!', 'Omvisning ferdig — trykk O i enhver oppgave for Referanse side om side!'));
    }
  }

  function start({ force = false, autoVoice = false } = {}) {
    if (active) return false;
    if (!force && hasSeen()) return false;
    const runnerEl = document.getElementById('view-runner');
    if (runnerEl && !runnerEl.hidden) return false;
    if (!force && document.querySelector('dialog[open]')) return false;

    loadVoicePrefs();
    window.StudyUI?.closeSettings?.();
    restoreView = window.StudyApp?.getCurrentView?.() || 'home';
    active = true;
    stepIndex = 0;
    voiceEnabled = Boolean(autoVoice);
    autoPlayMode = Boolean(autoVoice);

    ensureOverlay();
    window.addEventListener('resize', scheduleReposition);
    window.addEventListener('scroll', scheduleReposition, true);
    document.addEventListener('keydown', onKeyDown, true);

    window.requestAnimationFrame(() => {
      overlayEl?.classList.add('is-visible');
    });
    goToStep(0);
    return true;
  }

  function maybeStartAfterSignup() {
    if (hasSeen() || active) return;
    setTimeout(() => {
      const runnerEl = document.getElementById('view-runner');
      if (runnerEl && !runnerEl.hidden) return;
      if (document.querySelector('dialog[open]')) return;
      start({ force: false });
    }, 650);
  }

  return {
    start,
    finish,
    reset,
    maybeStartAfterSignup,
    getSteps,
    isActive: () => active,
    hasSeen,
  };
})();
