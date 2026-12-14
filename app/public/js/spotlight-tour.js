'use strict';

/**
 * Study-OS Flagship Screen-Studio Cinema Walkthrough & Gemini Neural Voiceover (v3)
 *
 * Features:
 * - Multi-frame retina Study-OS screenshots with 60fps GPU pan & zoom ("zoomy" Ken Burns camera),
 *   cross-zoom scene transitions, animated cursor + click ripple, and floating 3D keycap HUD pills.
 * - Studio-grade Gemini 4 Live TTS pre-rendered MP3 narration (EN & NB, -16 LUFS broadcast
 *   normalized) with live Cloudflare Worker `/ai/tts` fallback, interactive scrubber, speed control,
 *   and Auto-Play product-video mode.
 */
window.StudySpotlightTour = (() => {
  const STORAGE_KEY = 'study-os-spotlight-tour-v3';
  const FEAT_STORAGE_PREFIX = 'study-os-feat-tour-v1:';
  const VOICE_PREF_KEY = 'study-os-tour-voice-pref-v1';
  const DEFAULT_AUDIO_BASE = './audio/tour';
  const DEFAULT_IMG_BASE = './img/tour';
  const { esc } = window.StudyUI || { esc: (s) => String(s ?? '') };

  let active = false;
  let pendingStart = false;
  let isContextualMode = false;
  let activeFeatureId = '';
  let activeOnClose = null;
  let activeOnConfirm = null;
  let activeSteps = [];
  let stepIndex = 0;
  let stepToken = 0;
  let overlayEl = null;
  let cardEl = null;
  let restoreView = 'home';
  let rafTimeline = 0;
  let autoAdvanceTimer = 0;
  let stageResizeObs = null;
  let stageRefs = null;

  // Audio & visual timeline state
  let voiceEnabled = false;
  let autoPlayMode = false;
  let voiceSpeaking = false;
  let voiceBlockedHint = false;
  let voiceSourceLabel = 'Gemini 4 TTS';
  let voiceRate = 1.0;
  let activeAudioEl = null;
  let activeAudioBlobUrl = '';
  let activeUtterance = null;
  let previewStartMs = 0;
  let previewOffsetFrac = 0;
  let lastRenderedSceneIdx = -1;
  let preloadedUrls = new Set();

  const isNb = () => (typeof window !== 'undefined' && window.StudyI18n?.getLang?.() === 'nb');
  const t = (en, nb) => (isNb() ? nb : en);

  function loadVoicePrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(VOICE_PREF_KEY) || '{}');
      if (saved && typeof saved === 'object') {
        if (typeof saved.rate === 'number' && saved.rate >= 0.85 && saved.rate <= 1.35) {
          // Migrate old robotic 0.94 Web Speech rate cleanly to natural 1.0x studio rate
          voiceRate = Math.abs(saved.rate - 0.94) < 0.01 ? 1.0 : saved.rate;
        }
      }
    } catch {}
  }

  function saveVoicePrefs() {
    try {
      localStorage.setItem(VOICE_PREF_KEY, JSON.stringify({ rate: voiceRate }));
    } catch {}
  }

  function fmtSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function getSteps() {
    const imgBase = (typeof window !== 'undefined' && typeof window.STUDY_OS_TOUR_IMG_BASE === 'string')
      ? window.STUDY_OS_TOUR_IMG_BASE.replace(/\/$/, '')
      : DEFAULT_IMG_BASE;

    return [
      {
        id: 'home',
        nav: 'home',
        badge: t('Command Center', 'Kommandosenter'),
        title: t('Start Your Highest-Impact Session in 1 Click', 'Start din viktigste økt med 1 klikk'),
        body: t(
          'Your command center prioritizes your next study block automatically from exam dates and memory decay — or press ⌘K anywhere to jump straight to any topic.',
          'Kommandosenteret prioriterer neste økt automatisk etter eksamensdato og glemmekurve — eller trykk ⌘K overalt for å hoppe rett til et tema.'
        ),
        voiceScript: t(
          'Welcome to Study-OS — your exam command center. At the top, your highest-impact study block is queued automatically from your exam dates and memory decay, ready in one click. Need to jump straight to any topic or past paper? Press Command K anywhere for sub-millisecond search.',
          'Velkommen til Study-OS — kommandosenteret ditt før eksamen. Øverst ligger den viktigste studieøkten din klar med ett klikk, prioritert etter eksamensdato og repetisjon. Vil du hoppe rett til et tema eller en tidligere eksamen? Trykk Kommando K når som helst for lynraskt søk.'
        ),
        previewCycleSec: 11,
        shortcuts: [
          { key: '⌘K', label: t('Quick jump anywhere', 'Hurtighopp overalt'), highlight: true },
        ],
        scenes: [
          {
            img: `${imgBase}/home-1.webp`,
            at: 0.0,
            caption: t('Priority Exam Queue', 'Prioritert eksamenskø'),
            camStart: { scale: 1.02, x: 0, y: 2 },
            camEnd: { scale: 1.24, x: 0, y: 12 },
            cursor: { from: [28, 44], to: [51.6, 22.2], clickAt: 0.56 },
          },
          {
            img: `${imgBase}/home-2.webp`,
            at: 0.54,
            caption: t('Sub-1ms ⌘K Search', 'Lynraskt ⌘K-søk'),
            camStart: { scale: 1.06, x: 0, y: 6 },
            camEnd: { scale: 1.28, x: 2, y: 12 },
            cursor: { from: [60, 32], to: [45.0, 24.0], clickAt: 0.52 },
            keycap: { key: '⌘K', label: t('Quick Jump', 'Hurtighopp'), pulseAt: 0.14 },
          },
        ],
      },
      {
        id: 'reference-o',
        nav: 'home',
        visualDemo: 'runner-ref-o',
        badge: t('Pro Workflow · Press O', 'Proff-arbeidsflyt · Trykk O'),
        title: t('Press O Inside Any Question for Split Reference', 'Trykk O i enhver oppgave for delt Referanse'),
        body: t(
          'Press O while solving to glide your structured Reference sheet open side-by-side — filtered to Needed sections with a visual Chapter Map, then tap 1–5 for instant MCQ answers and N for Next.',
          'Trykk O mens du løser oppgaver for å åpne strukturert Referanse side om side — filtrert til Nødvendige seksjoner og Kapittelkart, og bruk 1–5 for svar og N for Neste.'
        ),
        voiceScript: t(
          'Here is the single biggest speed upgrade in Study-OS. Inside any question or mock exam, press the letter O on your keyboard. Your course reference sheet expands smoothly side by side — auto-filtered to the exact Needed sections, complete with a visual Chapter Map and arrow-key search. Then tap keys one through five to answer multiple choice instantly, and press N for Next.',
          'Her er det største hurtigtrikset i hele Study-OS. Inne i hvilken som helst oppgave eller prøveeksamen trykker du bare bokstaven O på tastaturet. Da åpnes referansearket side om side — filtrert til akkurat de Nødvendige seksjonene, med visuelt Kapittelkart og piltast-søk. Bruk tastene én til fem for å svare lynraskt på flervalg, og trykk N for neste oppgave.'
        ),
        previewCycleSec: 13.5,
        shortcuts: [
          { key: 'O', label: t('Split Reference', 'Delt Referanse'), highlight: true },
          { key: '1–5', label: t('Answer MCQ', 'Velg svar') },
          { key: 'N', label: t('Next question', 'Neste oppgave') },
          { key: 'H', label: t('Hint', 'Hint') },
          { key: 'P', label: t('Pause', 'Pause') },
        ],
        scenes: [
          {
            img: `${imgBase}/ref-o-1.webp`,
            at: 0.0,
            caption: t('1. Inside Exercise Runner', '1. Inne i oppgaveløseren'),
            camStart: { scale: 1.0, x: 0, y: 0 },
            camEnd: { scale: 1.18, x: 10, y: 8 },
            cursor: { from: [28, 34], to: [4.0, 14.0], clickAt: 0.68 },
            keycap: { key: 'O', label: t('Press O to expand Reference', 'Trykk O for å åpne Referanse'), pulseAt: 0.42 },
          },
          {
            img: `${imgBase}/ref-o-2.webp`,
            at: 0.28,
            caption: t('2. Split Reference Opens Live', '2. Delt Referanse åpnes direkte'),
            camStart: { scale: 1.06, x: 4, y: 4 },
            camEnd: { scale: 1.3, x: 14, y: 10 },
            cursor: { from: [28, 32], to: [10.2, 16.7], clickAt: 0.48 },
            keycap: { key: 'O', label: t('Needed · Map · Search ↑↓', 'Nødvendig · Kart · Søk ↑↓'), pulseAt: 0.12 },
          },
          {
            img: `${imgBase}/ref-o-3.webp`,
            at: 0.68,
            caption: t('3. Chapter Map & Instant 1–5 / N Flow', '3. Kapittelkart & 1–5 / N-flyt'),
            camStart: { scale: 1.04, x: 4, y: 4 },
            camEnd: { scale: 1.26, x: 12, y: 8 },
            cursor: { from: [32, 34], to: [12.8, 29.6], clickAt: 0.46 },
            keycap: { key: '1–5 · N', label: t('Instant MCQ & Next', 'Lynraskt svar og Neste'), pulseAt: 0.22 },
          },
        ],
      },
      {
        id: 'timer',
        nav: 'home',
        badge: t('Focus Engine & Debrief', 'Fokusmotor & Oppsummering'),
        title: t('50m / 75m Focus Waves & Visual Break Debrief', '50m / 75m fokusøkter og visuell pause-oppsummering'),
        body: t(
          'Run clean 50m or 75m focus waves with noise masking. Every earned break shows an instant visual Session Debrief comparing your accuracy ring and wave trend against your 7-day benchmark.',
          'Kjør rene 50- eller 75-minutters fokusøkter med lydmaskering. Hver opptjente pause gir en visuell oppsummering mot 7-dagers snittet ditt.'
        ),
        voiceScript: t(
          'Lock into clean fifty or seventy-five minute focus waves from the top bar, paired with warm noise masking. Every time you finish a wave and take an earned break, Study-OS opens a visual Session Debrief — showing your accuracy ring, Beat A I pace, and wave trend compared directly against your seven-day benchmark.',
          'Start rene fokusøkter på femti eller syttifem minutter rett fra topplinjen, gjerne med rolig bakgrunnslyd. Hver gang du tar en opptjent pause, viser Study-OS en visuell oppsummering — med nøyaktighetsring, tempo mot KI-målet og trendkurve rett mot sjudagers-snittet ditt.'
        ),
        previewCycleSec: 11,
        shortcuts: [
          { key: 'M', label: t('Background sound', 'Bakgrunnslyd') },
        ],
        scenes: [
          {
            img: `${imgBase}/timer-1.webp`,
            at: 0.0,
            caption: t('Live Focus Wave Timer', 'Aktiv fokusøkt i topplinjen'),
            camStart: { scale: 1.04, x: -4, y: 8 },
            camEnd: { scale: 1.38, x: -16, y: 18 },
            cursor: { from: [62, 18], to: [85.8, 4.2], clickAt: 0.54 },
          },
          {
            img: `${imgBase}/timer-2.webp`,
            at: 0.44,
            caption: t('Visual Break Debrief vs 7d Avg', 'Pause-oppsummering mot 7d snitt'),
            camStart: { scale: 1.06, x: 0, y: 2 },
            camEnd: { scale: 1.28, x: 4, y: 4 },
            cursor: { from: [62, 24], to: [34.5, 37.5], clickAt: 0.55 },
          },
        ],
      },
      {
        id: 'exams',
        nav: 'exams',
        badge: t('WISEflow Simulator', 'WISEflow-simulator'),
        title: t('Timed WISEflow Papers, Exam Aids & Retry Failed', 'Tidsstyrte WISEflow-prøver, hjelpemidler & Repetisjon'),
        body: t(
          'Sit authentic timed exams in Blind Exam or Guided Practice mode, check permitted exam aids & dictionary rules per course, and click Retry Failed to clear only missed questions.',
          'Ta realistiske eksamener i Blind- eller Øvingsmodus, se tillatte hjelpemidler per fag, og klikk Prøv feil på nytt for å rydde opp i kun feilbesvarte oppgaver.'
        ),
        voiceScript: t(
          'In the Exams hub, sit realistic timed WISEflow mock papers in either strict Blind Mode or Guided Practice. Every course shows permitted exam aids and dictionary rules upfront, tracks your personal best grade on the B I scale, and lets you click Retry Failed to clear only the red questions you missed.',
          'I Eksamen-fanen tar du realistiske tidsstyrte WISEflow-prøver i streng Blind-modus eller Øvingsmodus. Hvert emne viser tillatte hjelpemidler og ordbokregler, lagrer bestenoteringen din på karakterskalaen, og lar deg klikke Prøv feil på nytt for å rydde opp i kun de røde oppgavene.'
        ),
        previewCycleSec: 11,
        scenes: [
          {
            img: `${imgBase}/exams-1.webp`,
            at: 0.0,
            caption: t('BI Grade Scale & Permitted Aids', 'Karakterskala & tillatte hjelpemidler'),
            camStart: { scale: 1.02, x: -2, y: 6 },
            camEnd: { scale: 1.24, x: -10, y: 12 },
            cursor: { from: [44, 34], to: [76.1, 18.6], clickAt: 0.52 },
          },
          {
            img: `${imgBase}/exams-2.webp`,
            at: 0.5,
            caption: t('Blind Mode & Retry Failed', 'Blind-modus & Prøv feil på nytt'),
            camStart: { scale: 1.04, x: 4, y: 0 },
            camEnd: { scale: 1.24, x: 12, y: -2 },
            cursor: { from: [42, 42], to: [15.6, 56.0], clickAt: 0.54 },
          },
        ],
      },
      {
        id: 'notes',
        nav: 'references',
        badge: t('Living Notes & Concept Web', 'Notater & Begrepsnett'),
        title: t('KaTeX Notes, ↑↓ Outline Search & Concept Bridges', 'KaTeX-notater, ↑↓-søk og Begrepsbroer'),
        body: t(
          'Jump through full semester sheets with ↑↓ + Enter search, toggle inline sources off for distraction-free reading, and click dotted concept links to see cross-chapter connections.',
          'Hopp lynraskt i pensumark med ↑↓ og Enter, skru av kilder for rolig lesing, og klikk stiplede begreper for å se sammenhenger på tvers av kapitler.'
        ),
        voiceScript: t(
          'The Notes tab holds your complete living reference sheets with crisp math rendering. Search the outline using up and down arrows plus Enter to jump instantly, toggle inline source citations off for calm reading, and click any dotted concept link to open a Concept Bridge showing how theories connect across chapters.',
          'Notatfanen samler komplette, levende referanseark med skarp matematikkvisning. Bruk piltastene og Enter i søkefeltet for å hoppe direkte til rett seksjon, skru av kildehenvisninger for rolig lesing, og klikk på stiplede begreper for å se hvordan teoriene henger sammen på tvers av kapitler.'
        ),
        previewCycleSec: 11.5,
        shortcuts: [
          { key: '↑ ↓', label: t('Navigate hits', 'Bla i treff'), highlight: true },
          { key: '↵', label: t('Jump to section', 'Hopp til seksjon') },
        ],
        scenes: [
          {
            img: `${imgBase}/notes-1.webp`,
            at: 0.0,
            caption: t('3-Pane Notes & ↑↓ Outline Search', '3-spalters notater & ↑↓-søk'),
            camStart: { scale: 1.02, x: -2, y: 2 },
            camEnd: { scale: 1.28, x: -14, y: 12 },
            cursor: { from: [56, 38], to: [89.4, 17.2], clickAt: 0.5 },
            keycap: { key: '↑ ↓ ↵', label: t('Instant Outline Jump', 'Hurtighopp i oversikt'), pulseAt: 0.35 },
          },
          {
            img: `${imgBase}/notes-2.webp`,
            at: 0.5,
            caption: t('Cross-Chapter Concept Bridge', 'Begrepsbro på tvers av kapitler'),
            camStart: { scale: 1.08, x: 0, y: 0 },
            camEnd: { scale: 1.32, x: 0, y: 0 },
            cursor: { from: [66, 28], to: [50.0, 48.0], clickAt: 0.45 },
          },
        ],
      },
      {
        id: 'metrics',
        nav: 'analytics',
        badge: t('Readiness & FSRS Memory', 'Beredskap & FSRS-minne'),
        title: t('UPI Score, Forgetting Curve & Weak-Spot Matrix', 'UPI-score, glemmekurve og svakeste temaer'),
        body: t(
          'Track purely objective performance: Universal Productivity Index, FSRS memory retention, 12-week consistency heatmap, and topic weak spots that move your exam grade fastest.',
          'Følg kun objektive prestasjonstall: produktivitetsindeks, FSRS-minne, 12-ukers aktivitetskart og svakeste temaer før eksamen.'
        ),
        voiceScript: t(
          'Your Metrics dashboard keeps every number purely objective — no fluffy check-ins. Track your Universal Productivity Index, spaced-repetition forgetting curve, twelve-week consistency heatmap, and topic mastery matrix so you always see which chapters move your exam grade fastest.',
          'Metrikk-oversikten viser kun objektive tall — ingen unødvendig synsing. Følg produktivitetsindeksen din, glemmekurven i repetisjonssystemet, tolv-ukers aktivitetskart og mestringsmatrisen, slik at du alltid ser hvilke kapitler som løfter karakteren raskest.'
        ),
        previewCycleSec: 11,
        scenes: [
          {
            img: `${imgBase}/metrics-1.webp`,
            at: 0.0,
            caption: t('UPI & Exam Readiness Forecast', 'UPI & karakterprognose'),
            camStart: { scale: 1.02, x: 0, y: 6 },
            camEnd: { scale: 1.24, x: 0, y: 10 },
            cursor: { from: [32, 38], to: [51.5, 25.0], clickAt: 0.52 },
          },
          {
            img: `${imgBase}/metrics-2.webp`,
            at: 0.5,
            caption: t('12-Week Heatmap & Weakest Chapters', '12-ukers kart & svakeste kapitler'),
            camStart: { scale: 1.04, x: 0, y: 4 },
            camEnd: { scale: 1.26, x: 0, y: 8 },
            cursor: { from: [68, 22], to: [49.5, 34.5], clickAt: 0.55 },
          },
        ],
      },
      {
        id: 'community',
        nav: 'community',
        badge: t('Live Community & Pods', 'Fellesskap & Lesegrupper'),
        title: t('Live Leaderboard, Study Pods & 1-Click Sharing', 'Toppliste, lesegrupper og deling med 1 klikk'),
        body: t(
          'Click Active, Hours, or Accuracy directly in the leaderboard header to sort live, join Study Together pods with classmates, and share custom question playlists in 1 click.',
          'Klikk Aktiv, Timer eller Nøyaktighet rett i topplisten for å sortere direkte, bli med i lesegrupper og del oppgavesett med ett klikk.'
        ),
        voiceScript: t(
          'During earned breaks, jump into Community to see who is studying live. Click Active, Hours, or Accuracy right in the leaderboard header to re-sort instantly, join Study Together pods with classmates, or share any custom question playlist in one click.',
          'I opptjente pauser kan du åpne Fellesskap og se hvem som leser akkurat nå. Klikk på Aktiv, Timer eller Nøyaktighet i topplisten for å sortere direkte, bli med i lesegrupper med medstudenter, eller del oppgavesett med ett klikk.'
        ),
        previewCycleSec: 11,
        scenes: [
          {
            img: `${imgBase}/community-1.webp`,
            at: 0.0,
            caption: t('Live Sortable Leaderboard', 'Live sorterbar toppliste'),
            camStart: { scale: 1.02, x: -4, y: 6 },
            camEnd: { scale: 1.28, x: -12, y: 14 },
            cursor: { from: [52, 24], to: [77.2, 14.5], clickAt: 0.48 },
          },
          {
            img: `${imgBase}/community-2.webp`,
            at: 0.52,
            caption: t('Study Together Pods & Playlist Sharing', 'Lesegrupper & oppgavedeling'),
            camStart: { scale: 1.04, x: 0, y: 2 },
            camEnd: { scale: 1.24, x: 4, y: 4 },
            cursor: { from: [62, 28], to: [42.5, 40.5], clickAt: 0.52 },
          },
        ],
      },
      {
        id: 'tools',
        nav: 'home',
        badge: t('Adamlite AI, Pad & Sync', 'Adamlite KI, Nettbrett & Synk'),
        title: t('Adamlite Socratic Tutor, Live Pad & Canvas Sync', 'Adamlite KI, live håndskrift og Canvas-synk'),
        body: t(
          'Press T anytime for Adamlite AI hints and strict written audits, pair your tablet for live handwriting checks, connect BI Canvas & WISEflow in Settings, or replay this studio tour anytime.',
          'Trykk T når som helst for Adamlite KI-hint og skriftlige vurderinger, koble til nettbrett, synk Canvas og WISEflow i Innstillinger, eller spill omvisningen igjen.'
        ),
        voiceScript: t(
          'Finally, press T anytime for Adamlite A I — giving Socratic hints, handwriting checks from your tablet, and strict written answer audits. And open Settings to pair the Canvas, TimeEdit, and WISEflow browser extension, or replay this studio walkthrough anytime. You are all set — let us go crush your next exam.',
          'Til slutt kan du trykke T når som helst for Adamlite KI — med sokratiske hint, håndskriftsjekk fra nettbrettet og streng vurdering av skriftlige svar. I Innstillinger kobler du til Canvas-, TimeEdit- og WISEflow-utvidelsen, og kan spille av denne omvisningen igjen når som helst. Alt er klart — lykke til med neste eksamen!'
        ),
        previewCycleSec: 12,
        shortcuts: [
          { key: 'T', label: t('Open Adamlite AI', 'Åpne Adamlite KI'), highlight: true },
          { key: ',', label: t('Settings & Sync', 'Innstillinger & Synk') },
        ],
        scenes: [
          {
            img: `${imgBase}/tools-1.webp`,
            at: 0.0,
            caption: t('Adamlite AI Socratic Tutor & Audits', 'Adamlite KI-veileder & vurdering'),
            camStart: { scale: 1.02, x: -4, y: -2 },
            camEnd: { scale: 1.26, x: -14, y: -6 },
            cursor: { from: [64, 52], to: [86.0, 67.5], clickAt: 0.48 },
            keycap: { key: 'T', label: t('Adamlite AI Tutor', 'Adamlite KI'), pulseAt: 0.16 },
          },
          {
            img: `${imgBase}/tools-2.webp`,
            at: 0.52,
            caption: t('Fullscreen, Settings & Canvas Sync', 'Fullskjerm, Innstillinger & Synk'),
            camStart: { scale: 1.04, x: 0, y: -2 },
            camEnd: { scale: 1.24, x: -4, y: -8 },
            cursor: { from: [42, 42], to: [66.8, 75.5], clickAt: 0.54 },
          },
        ],
      },
    ];
  }

  function getFeatureGuides() {
    const imgBase = (typeof window !== 'undefined' && typeof window.STUDY_OS_TOUR_IMG_BASE === 'string')
      ? window.STUDY_OS_TOUR_IMG_BASE.replace(/\/$/, '')
      : DEFAULT_IMG_BASE;
    const baseSteps = getSteps();
    const byId = Object.fromEntries(baseSteps.map((s) => [s.id, s]));

    return {
      pad: {
        id: 'feature-pad',
        badge: t('Live Pad Studio', 'Live Pad Studio'),
        title: t('120Hz Tablet Ink, Live PC Mirror & 1-Tap AI OCR', '120Hz håndskrift, PC-speiling og KI-sjekk med 1 klikk'),
        body: t(
          'Scan the QR once (or bookmark studyos.no/snap.html for Zero-QR auto-pair). Write math & accounting on your iPad or Android tablet — your ink mirrors live to PC and Adamlite checks every step in 1 click.',
          'Skann QR-koden én gang (eller bokmerk studyos.no/snap.html for automatisk tilkobling). Skriv matte og regnskap på nettbrettet — håndskriften speiles direkte til PC og Adamlite sjekker hvert steg.'
        ),
        voiceScript: t(
          'Welcome to Study O S Live Pad Studio. Scan the high-contrast Q R code once — or bookmark study o s dot no slash snap dot html on your iPad or Android tablet for zero-Q R auto-pair. Write math, accounting, or graphs at one hundred twenty hertz with your stylus; your ink mirrors live onto your computer, and one tap on Ask Adamlite checks every step and transcribes your working straight into your answer box.',
          'Velkommen til Study O S Live Pad Studio. Skann Q R-koden én gang — eller bokmerk study o s punktum no skråstrek snap punktum html på iPad eller Android-nettbrett for automatisk tilkobling uten Q R. Skriv matte, regnskap eller grafer i hundre og tjue hertz med pennen; håndskriften speiles direkte til PC-en, og med ett klikk på Spør Adamlite får du sjekket hvert steg og overført utregningen rett inn i svarfeltet.'
        ),
        previewCycleSec: 18,
        ctaLabel: t('Start Pairing →', 'Koble til nettbrett →'),
        shortcuts: [
          { key: 'Alt+P', label: t('Live Peek & Check', 'Live Peek & sjekk'), highlight: true },
          { key: '120Hz', label: t('Stylus Canvas', 'Penn-lerret') },
        ],
        scenes: [
          {
            img: `${imgBase}/pad-1.webp`,
            at: 0.0,
            caption: t('1. Scan QR Once or Zero-QR Auto-Pair', '1. Skann QR én gang eller Zero-QR'),
            camStart: { scale: 1.02, x: -4, y: -4 },
            camEnd: { scale: 1.28, x: -12, y: -10 },
            cursor: { from: [54, 46], to: [74.5, 72.5], clickAt: 0.5 },
            keycap: { key: 'QR', label: t('30-day tablet pairing', '30-dagers paring'), pulseAt: 0.18 },
          },
          {
            img: `${imgBase}/pad-2.webp`,
            at: 0.34,
            caption: t('2. Write at 120Hz & Tap Submit Ink → PC', '2. Skriv i 120Hz og send til PC'),
            camStart: { scale: 1.02, x: 0, y: -2 },
            camEnd: { scale: 1.24, x: -2, y: -12 },
            cursor: { from: [36, 48], to: [55.0, 94.5], clickAt: 0.56 },
            keycap: { key: '120Hz', label: t('Rust Infinite Canvas', 'Rust uendelig lerret'), pulseAt: 0.22 },
          },
          {
            img: `${imgBase}/pad-3.webp`,
            at: 0.68,
            caption: t('3. Instant PC Mirror & Adamlite Step Check', '3. PC-speiling & Adamlite-sjekk'),
            camStart: { scale: 1.04, x: -6, y: -2 },
            camEnd: { scale: 1.3, x: -14, y: -6 },
            cursor: { from: [58, 42], to: [80.3, 62.2], clickAt: 0.5 },
            keycap: { key: 'Alt+P', label: t('Ask Adamlite OCR', 'Adamlite håndskriftsjekk'), pulseAt: 0.2 },
          },
        ],
      },
      'ref-peek': {
        id: 'feature-ref-peek',
        badge: t('Split Reference & Side Peek', 'Delt Referanse & Sidevisning'),
        title: t('Auto-Collapsed Review Layout & Horizontal Connection Peek', 'Smart gjennomgangsvisning & horisontale begrepskoblinger'),
        body: t(
          'Press O to open Reference beside any question. After you answer, the prompt tucks below Worked Solution so you can click any concept link to open the linked chapter side-by-side with a clickable breadcrumb trail.',
          'Trykk O for å åpne Referanse ved siden av oppgaven. Når du har svart, foldes oppgaven ned under løsningen slik at du kan klikke begreper og lese koblede kapitler side om side med brødsmulesti.'
        ),
        voiceScript: t(
          'Here is the fastest way to connect theories while reviewing. Press O inside any question to open your Reference sheet side by side. Once you answer, the question prompt tucks neatly beneath the Worked Solution so your Reference gets the full screen. Click any dotted concept link or Connection chip to slide open the linked chapter right beside your current section — with a clickable breadcrumb trail so you never lose your place.',
          'Her er den raskeste måten å se sammenhenger i pensum mens du øver. Trykk O i hvilken som helst oppgave for å åpne Referansearket side om side. Når du har svart, foldes oppgaveteksten pent ned under løsningsforslaget slik at referansen får hele bredden. Klikk på et stiplet begrep eller en tilkobling for å åpne det koblede kapittelet rett ved siden av — med klikkbar brødsmulesti så du aldri mister tråden.'
        ),
        previewCycleSec: 17,
        ctaLabel: t('Back to Study →', 'Tilbake til lesing →'),
        shortcuts: [
          { key: 'O', label: t('Split Reference', 'Delt Referanse'), highlight: true },
          { key: '⌘F', label: t('In-app Search', 'Søk i referanse') },
          { key: 'Esc', label: t('Close side peek', 'Lukk sidevisning') },
        ],
        scenes: [
          {
            img: `${imgBase}/ref-o-1.webp`,
            at: 0.0,
            caption: t('1. Press O Inside Any Exercise', '1. Trykk O i enhver oppgave'),
            camStart: { scale: 1.0, x: 0, y: 0 },
            camEnd: { scale: 1.2, x: 10, y: 8 },
            cursor: { from: [28, 34], to: [4.0, 14.0], clickAt: 0.62 },
            keycap: { key: 'O', label: t('Expand Split Reference', 'Åpne delt Referanse'), pulseAt: 0.35 },
          },
          {
            img: `${imgBase}/ref-o-2.webp`,
            at: 0.32,
            caption: t('2. Needed Sections & Chapter Map', '2. Nødvendige seksjoner & Kapittelkart'),
            camStart: { scale: 1.04, x: 4, y: 4 },
            camEnd: { scale: 1.28, x: 14, y: 10 },
            cursor: { from: [28, 32], to: [10.2, 16.7], clickAt: 0.48 },
            keycap: { key: '⌘F', label: t('Search inside notes', 'Søk i notater'), pulseAt: 0.2 },
          },
          {
            img: `${imgBase}/ref-peek-1.webp`,
            at: 0.64,
            caption: t('3. Horizontal Connection Peek & Trail', '3. Horisontal sidevisning & sti'),
            camStart: { scale: 1.02, x: 0, y: 2 },
            camEnd: { scale: 1.26, x: 4, y: 8 },
            cursor: { from: [22, 48], to: [42.2, 25.5], clickAt: 0.5 },
            keycap: { key: 'Esc', label: t('Close peek anytime', 'Lukk sidevisning'), pulseAt: 0.24 },
          },
        ],
      },
      exams: { ...byId.exams, nav: null, ctaLabel: t('Back to Exams →', 'Tilbake til eksamener →') },
      notes: { ...byId.notes, nav: null, ctaLabel: t('Back to Notes →', 'Tilbake til notater →') },
      adamlite: { ...byId.tools, nav: null, ctaLabel: t('Back to Adamlite →', 'Tilbake til Adamlite →') },
    };
  }

  function seenStorageKey() {
    try {
      const pid = String(window.StudyCommunity?.getCurrentProfile?.()?.id || '').trim();
      if (pid) return `${STORAGE_KEY}:${pid}`;
    } catch {}
    return STORAGE_KEY;
  }

  function isEstablishedReturningProfile(prof) {
    if (!prof || typeof prof !== 'object') return false;
    if (Number(prof.completed || 0) >= 1) return true;
    if (Number(prof.attempts || 0) >= 1) return true;
    if (Number(prof.study_minutes || 0) >= 5) return true;
    if (Number(prof.break_count || 0) >= 1) return true;
    const created = Number(prof.createdAt || prof.created_at || 0);
    if (created > 0 && (Date.now() - created) > 12 * 3600 * 1000) return true;
    return false;
  }

  function hasSeen() {
    try {
      const key = seenStorageKey();
      if (localStorage.getItem(key) === 'done') return true;
      const prof = window.StudyCommunity?.getCurrentProfile?.();
      if (isEstablishedReturningProfile(prof)) {
        localStorage.setItem(key, 'done');
        return true;
      }
      return false;
    } catch { return false; }
  }

  function markSeen() {
    try {
      localStorage.setItem(seenStorageKey(), 'done');
      localStorage.setItem(STORAGE_KEY, 'done');
    } catch {}
  }

  function reset() {
    try {
      localStorage.removeItem(seenStorageKey());
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem('study-os-spotlight-tour-v2');
      localStorage.removeItem('study-os-ref-o-tip-v1');
      Object.keys(getFeatureGuides()).forEach((fid) => {
        try { localStorage.removeItem(`${FEAT_STORAGE_PREFIX}${fid}`); } catch {}
      });
    } catch {}
  }

  function preloadStepAssets(step) {
    if (!step || typeof window === 'undefined') return;
    const langCode = isNb() ? 'nb' : 'en';
    const audioBase = typeof window.STUDY_OS_TOUR_AUDIO_BASE === 'string'
      ? window.STUDY_OS_TOUR_AUDIO_BASE.replace(/\/$/, '')
      : DEFAULT_AUDIO_BASE;

    for (const sc of step.scenes || []) {
      if (sc?.img && !preloadedUrls.has(sc.img)) {
        preloadedUrls.add(sc.img);
        try {
          const im = new Image();
          im.decoding = 'async';
          im.src = sc.img;
          if (typeof im.decode === 'function') im.decode().catch(() => {});
        } catch {}
      }
    }
    const mp3Url = `${audioBase}/${langCode}/step-${encodeURIComponent(step.id)}.mp3`;
    if (!preloadedUrls.has(mp3Url) && typeof Audio !== 'undefined') {
      preloadedUrls.add(mp3Url);
      try {
        const a = new Audio();
        a.preload = 'metadata';
        a.src = mp3Url;
      } catch {}
    }
  }

  function cleanupAudioBlob() {
    if (activeAudioBlobUrl) {
      try { URL.revokeObjectURL(activeAudioBlobUrl); } catch {}
      activeAudioBlobUrl = '';
    }
  }

  function stopVoice({ keepEnabled = true } = {}) {
    clearTimeout(autoAdvanceTimer);
    autoAdvanceTimer = 0;
    voiceSpeaking = false;
    voiceBlockedHint = false;
    if (!keepEnabled) {
      voiceEnabled = false;
      autoPlayMode = false;
    }
    if (activeAudioEl) {
      try {
        activeAudioEl.onplay = null;
        activeAudioEl.onpause = null;
        activeAudioEl.onended = null;
        activeAudioEl.onerror = null;
        activeAudioEl.pause();
        activeAudioEl.src = '';
      } catch {}
      activeAudioEl = null;
    }
    cleanupAudioBlob();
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
    const engineBadge = cardEl.querySelector('#study-tour-engine-badge');
    const playOverlay = cardEl.querySelector('#study-tour-play-overlay');

    if (voiceBtn) {
      voiceBtn.classList.toggle('is-active', voiceSpeaking);
      voiceBtn.setAttribute('aria-pressed', String(voiceSpeaking));
      const lbl = voiceBtn.querySelector('[data-voice-lbl]');
      if (lbl) {
        lbl.textContent = voiceSpeaking
          ? t('Pause', 'Pause')
          : activeAudioEl && activeAudioEl.currentTime > 0 && !activeAudioEl.ended
          ? t('Resume', 'Fortsett')
          : t('Play voice', 'Spill stemme');
      }
    }
    if (autoBtn) {
      autoBtn.classList.toggle('is-active', autoPlayMode);
      autoBtn.setAttribute('aria-pressed', String(autoPlayMode));
    }
    if (speedBtn) {
      speedBtn.textContent = `${voiceRate.toFixed(2).replace(/\.?0+$/, '')}×`;
    }
    if (waveEl) {
      waveEl.classList.toggle('is-speaking', voiceSpeaking);
    }
    if (engineBadge) {
      engineBadge.textContent = voiceSourceLabel;
    }
    if (playOverlay) {
      playOverlay.hidden = !voiceBlockedHint;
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
      }, 950);
    } else if (autoPlayMode && stepIndex >= stepsCount - 1) {
      autoPlayMode = false;
      syncVoiceUiState();
    }
  }

  async function tryWorkerGeminiTts(step, langCode) {
    const api = document.documentElement?.dataset?.communityApi || '';
    const token = (() => {
      try { return localStorage.getItem('study-os-community-profile') || ''; } catch { return ''; }
    })();
    if (!api || !token || !step?.voiceScript) return null;
    const res = await fetch(`${api}/ai/tts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: step.voiceScript,
        lang: langCode,
        voice: 'Kore',
      }),
      credentials: 'omit',
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size < 1000) return null;
    return {
      url: URL.createObjectURL(blob),
      model: res.headers.get('X-StudyOS-TTS-Model') || 'gemini-4-live',
    };
  }

  function attachAndPlayAudio(audio, myToken, stepsCount, { onLoadFail } = {}) {
    audio.playbackRate = voiceRate;
    activeAudioEl = audio;
    let started = false;
    audio.onplay = () => {
      if (!active || myToken !== stepToken) return;
      started = true;
      voiceBlockedHint = false;
      voiceSpeaking = true;
      syncVoiceUiState();
    };
    audio.onpause = () => {
      if (!active || myToken !== stepToken) return;
      if (!audio.ended) {
        voiceSpeaking = false;
        syncVoiceUiState();
      }
    };
    audio.onended = () => onNarrationEnded(myToken, stepsCount);
    audio.onerror = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      if (!started && typeof onLoadFail === 'function') onLoadFail();
    };
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        if (!active || myToken !== stepToken) return;
        const name = String(err?.name || '');
        if (name === 'NotAllowedError') {
          // Browser blocked unmuted autoplay — keep studio clip loaded and show 1-click Play button
          voiceSpeaking = false;
          voiceBlockedHint = true;
          syncVoiceUiState();
          return;
        }
        if (activeAudioEl === audio) activeAudioEl = null;
        if (typeof onLoadFail === 'function') onLoadFail();
      });
    }
  }

  function pickBestSpeechVoice(langCode) {
    try {
      const voices = window.speechSynthesis?.getVoices?.() || [];
      if (!voices.length) return null;
      const prefix = langCode === 'nb' ? /^(nb|no|nn)/i : /^en/i;
      const matching = voices.filter((v) => prefix.test(String(v.lang || '')));
      const pool = matching.length ? matching : voices;
      return pool.find((v) => /premium|enhanced|natural|neural|samantha|ava|nora|henrik|google/i.test(String(v.name || ''))) || pool[0] || null;
    } catch {
      return null;
    }
  }

  function speakWithWebSpeechFallback(step, langCode, myToken, stepsCount) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      voiceEnabled = false;
      autoPlayMode = false;
      syncVoiceUiState();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(step.voiceScript);
      utt.lang = langCode === 'nb' ? 'nb-NO' : 'en-US';
      const chosen = pickBestSpeechVoice(langCode);
      if (chosen) utt.voice = chosen;
      utt.rate = voiceRate;
      utt.pitch = 1.0;
      utt.onstart = () => {
        if (!active || myToken !== stepToken) return;
        voiceSourceLabel = t('Browser Voice', 'Nettleserstemme');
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
  }

  function speakStep(step, myToken, stepsCount) {
    stopVoice({ keepEnabled: true });
    if (!voiceEnabled || !step?.voiceScript) return;

    const langCode = isNb() ? 'nb' : 'en';
    const audioBase = typeof window !== 'undefined' && typeof window.STUDY_OS_TOUR_AUDIO_BASE === 'string'
      ? window.STUDY_OS_TOUR_AUDIO_BASE.replace(/\/$/, '')
      : DEFAULT_AUDIO_BASE;
    const mp3Url = `${audioBase}/${langCode}/step-${encodeURIComponent(step.id)}.mp3`;

    voiceSourceLabel = 'Gemini 4 TTS';
    syncVoiceUiState();

    const fallbackToLiveWorkerOrSpeech = () => {
      if (!active || myToken !== stepToken || !voiceEnabled) return;
      tryWorkerGeminiTts(step, langCode)
        .then((live) => {
          if (!active || myToken !== stepToken || !voiceEnabled) {
            if (live?.url) try { URL.revokeObjectURL(live.url); } catch {}
            return;
          }
          if (live?.url) {
            cleanupAudioBlob();
            activeAudioBlobUrl = live.url;
            voiceSourceLabel = /^gemini-4/i.test(String(live.model || '')) ? 'Gemini 4 TTS' : 'Gemini TTS';
            const liveAudio = new Audio(live.url);
            attachAndPlayAudio(liveAudio, myToken, stepsCount, {
              onLoadFail: () => speakWithWebSpeechFallback(step, langCode, myToken, stepsCount),
            });
          } else {
            speakWithWebSpeechFallback(step, langCode, myToken, stepsCount);
          }
        })
        .catch(() => {
          if (active && myToken === stepToken && voiceEnabled) {
            speakWithWebSpeechFallback(step, langCode, myToken, stepsCount);
          }
        });
    };

    if (typeof Audio !== 'undefined') {
      const audio = new Audio(mp3Url);
      audio.preload = 'auto';
      attachAndPlayAudio(audio, myToken, stepsCount, { onLoadFail: fallbackToLiveWorkerOrSpeech });
    } else {
      fallbackToLiveWorkerOrSpeech();
    }
  }

  function getTimelineProgress(step, nowMs) {
    if (activeAudioEl && Number.isFinite(activeAudioEl.duration) && activeAudioEl.duration > 0.2) {
      const cur = Math.max(0, Math.min(activeAudioEl.duration, activeAudioEl.currentTime || 0));
      return {
        frac: cur / activeAudioEl.duration,
        curSec: cur,
        durSec: activeAudioEl.duration,
        fromAudio: true,
      };
    }
    const cycleSec = Number(step?.previewCycleSec || 11);
    const elapsedSec = ((nowMs - previewStartMs) / 1000) * voiceRate;
    const rawFrac = (previewOffsetFrac + elapsedSec / cycleSec) % 1;
    const frac = rawFrac < 0 ? rawFrac + 1 : rawFrac;
    return {
      frac,
      curSec: frac * cycleSec,
      durSec: cycleSec,
      fromAudio: false,
    };
  }

  function easeInOutCubic(x) {
    const t0 = Math.max(0, Math.min(1, x));
    return t0 < 0.5 ? 4 * t0 * t0 * t0 : 1 - Math.pow(-2 * t0 + 2, 3) / 2;
  }

  function easeOutCubic(x) {
    const t0 = Math.max(0, Math.min(1, x));
    return 1 - Math.pow(1 - t0, 3);
  }

  function tickCinemaFrame(nowMs) {
    if (!active || !stageRefs) return;
    const step = stageRefs.step;
    if (!step) return;

    const scenes = stageRefs.scenes;
    const tl = getTimelineProgress(step, nowMs);

    // GPU-only scaleX progress bars (zero per-frame layout reflow!)
    const scaleXVal = `scaleX(${tl.frac.toFixed(4)})`;
    if (stageRefs.scrubFill) stageRefs.scrubFill.style.transform = scaleXVal;
    if (stageRefs.stageBar) stageRefs.stageBar.style.transform = scaleXVal;

    // 1Hz throttled timestamp string (avoids 60Hz text layout & paint!)
    if (stageRefs.timeEl) {
      const nextTimeStr = tl.fromAudio
        ? `${fmtSec(tl.curSec)} / ${fmtSec(tl.durSec)}`
        : `${stageRefs.previewLabel} · ${fmtSec(tl.curSec)}`;
      if (nextTimeStr !== stageRefs.lastTimeStr) {
        stageRefs.lastTimeStr = nextTimeStr;
        stageRefs.timeEl.textContent = nextTimeStr;
      }
    }

    // Resolve active scene & local normalized progress [0..1] inside this scene
    if (scenes.length) {
      let activeIdx = 0;
      for (let i = 0; i < scenes.length; i++) {
        if (tl.frac >= Number(scenes[i].at || 0)) activeIdx = i;
      }
      const sc = scenes[activeIdx];
      const startAt = Number(sc.at || 0);
      const endAt = activeIdx < scenes.length - 1 ? Number(scenes[activeIdx + 1].at || 1) : 1.0;
      const span = Math.max(0.05, endAt - startAt);
      const localT = Math.max(0, Math.min(1, (tl.frac - startAt) / span));
      const eased = easeInOutCubic(localT);

      // Compute active scene camera zoom & clamped pan
      const s0 = sc.camStart || { scale: 1.0, x: 0, y: 0 };
      const s1 = sc.camEnd || { scale: 1.18, x: 0, y: 0 };
      const scale = Math.max(1.0, s0.scale + (s1.scale - s0.scale) * eased);
      const rawX = s0.x + (s1.x - s0.x) * eased;
      const rawY = s0.y + (s1.y - s0.y) * eased;
      const maxShift = Math.max(0, ((scale - 1) / (2 * scale)) * 100);
      const tx = Math.max(-maxShift, Math.min(maxShift, rawX));
      const ty = Math.max(-maxShift, Math.min(maxShift, rawY));

      // Apply GPU transform strictly to active scene layer image (zero querySelector!)
      if (lastRenderedSceneIdx !== activeIdx) {
        for (let i = 0; i < stageRefs.layers.length; i++) {
          stageRefs.layers[i].classList.toggle('is-active', i === activeIdx);
        }
      }
      const activeImg = stageRefs.imgs[activeIdx];
      if (activeImg) {
        activeImg.style.transform = `scale(${scale.toFixed(4)}) translate3d(${tx.toFixed(2)}%, ${ty.toFixed(2)}%, 0)`;
      }

      // Project true screenshot-space cursor through the EXACT camera matrix onto GPU translate3d(px, px, 0)
      const cursorEl = stageRefs.cursorEl;
      if (cursorEl) {
        if (sc.cursor && stageRefs.stageW > 0 && stageRefs.stageH > 0) {
          const clickAt = Number(sc.cursor.clickAt ?? 0.52);
          const travelU = easeOutCubic(Math.min(1, localT / Math.max(0.24, clickAt)));
          const fx = sc.cursor.from[0];
          const fy = sc.cursor.from[1];
          const gx = sc.cursor.to[0];
          const gy = sc.cursor.to[1];
          // Subtle natural human quadratic Bézier arc from `from` -> `to`, then locked dead-center on `to`!
          const midX = (fx + gx) * 0.5 + (gy - fy) * 0.08;
          const midY = (fy + gy) * 0.5 - Math.abs(gx - fx) * 0.07;
          const inv = 1 - travelU;
          const px = inv * inv * fx + 2 * inv * travelU * midX + travelU * travelU * gx;
          const py = inv * inv * fy + 2 * inv * travelU * midY + travelU * travelU * gy;

          // Exact projection under CSS `scale(S) translate3d(tx%, ty%, 0)` with origin (50%, 50%)
          const vxPct = 50 + scale * (px + tx - 50);
          const vyPct = 50 + scale * (py + ty - 50);
          const vxPx = Math.max(4, Math.min(stageRefs.stageW - 6, (vxPct / 100) * stageRefs.stageW));
          const vyPx = Math.max(4, Math.min(stageRefs.stageH - 6, (vyPct / 100) * stageRefs.stageH));
          if (cursorEl.hidden) cursorEl.hidden = false;
          cursorEl.style.transform = `translate3d(${vxPx.toFixed(1)}px, ${vyPx.toFixed(1)}px, 0)`;

          const clicking = localT >= clickAt && localT <= clickAt + 0.16;
          if (clicking !== stageRefs.lastClicking) {
            stageRefs.lastClicking = clicking;
            cursorEl.classList.toggle('is-clicking', clicking);
          }
        } else if (!cursorEl.hidden) {
          cursorEl.hidden = true;
        }
      }

      // Update floating 3D keycap HUD pill
      const keyHud = stageRefs.keyHud;
      if (keyHud) {
        if (sc.keycap) {
          const pulseAt = Number(sc.keycap.pulseAt ?? 0.25);
          const pressed = localT >= pulseAt && localT <= pulseAt + 0.24;
          if (keyHud.hidden) keyHud.hidden = false;
          if (lastRenderedSceneIdx !== activeIdx) {
            keyHud.innerHTML = `<kbd>${esc(sc.keycap.key)}</kbd><span>${esc(sc.keycap.label)}</span>`;
          }
          if (pressed !== stageRefs.lastPressed) {
            stageRefs.lastPressed = pressed;
            keyHud.classList.toggle('is-pressed', pressed);
          }
        } else if (!keyHud.hidden) {
          keyHud.hidden = true;
        }
      }

      // Update scene caption & pills on scene transition only
      if (lastRenderedSceneIdx !== activeIdx) {
        lastRenderedSceneIdx = activeIdx;
        if (stageRefs.capEl) stageRefs.capEl.textContent = sc.caption || '';
        for (let i = 0; i < stageRefs.scenePills.length; i++) {
          const on = i === activeIdx;
          stageRefs.scenePills[i].classList.toggle('is-active', on);
          stageRefs.scenePills[i].setAttribute('aria-pressed', String(on));
        }
      }
    }

    rafTimeline = requestAnimationFrame(tickCinemaFrame);
  }

  function seekToFraction(frac) {
    const clamped = Math.max(0, Math.min(0.99, Number(frac) || 0));
    lastRenderedSceneIdx = -1;
    if (activeAudioEl && Number.isFinite(activeAudioEl.duration) && activeAudioEl.duration > 0.2) {
      activeAudioEl.currentTime = clamped * activeAudioEl.duration;
    } else {
      previewStartMs = performance.now();
      previewOffsetFrac = clamped;
    }
  }

  function ensureOverlay() {
    if (overlayEl && overlayEl.isConnected) return;
    overlayEl = document.createElement('div');
    overlayEl.id = 'study-tour-overlay';
    overlayEl.className = 'study-tour-overlay is-cinema';
    overlayEl.setAttribute('aria-hidden', 'false');

    cardEl = document.createElement('section');
    cardEl.id = 'study-tour-popover';
    cardEl.className = 'study-tour-popover is-cinema';
    cardEl.setAttribute('role', 'dialog');
    cardEl.setAttribute('aria-modal', 'true');
    cardEl.setAttribute('aria-labelledby', 'study-tour-title');
    cardEl.tabIndex = -1;

    overlayEl.appendChild(cardEl);
    document.body.appendChild(overlayEl);

    overlayEl.addEventListener('click', (ev) => {
      if (ev.target === overlayEl) finish(true);
    });
  }

  function renderCard(step, idx, steps) {
    const total = steps.length;
    const isLast = idx === total - 1;
    const scenes = Array.isArray(step.scenes) ? step.scenes : [];
    lastRenderedSceneIdx = -1;

    const dotsHtml = total > 1
      ? steps.map((s, i) =>
          `<button type="button" class="tour-dot${i === idx ? ' is-active' : i < idx ? ' is-done' : ''}" data-tour-jump="${i}" aria-label="${esc(`${t('Step', 'Steg')} ${i + 1}: ${s.title}`)}" title="${esc(s.title)}"></button>`
        ).join('')
      : `<span class="muted" style="font-size:11.5px;font-weight:600">${esc(t('Feature Quick Guide', 'Hurtigguide'))}</span>`;

    const shortcutsHtml = Array.isArray(step.shortcuts) && step.shortcuts.length
      ? `<div class="tour-kbd-row">${step.shortcuts.map((sc) =>
          `<span class="tour-kbd-chip${sc.highlight ? ' is-highlight' : ''}"><kbd>${esc(sc.key)}</kbd><span>${esc(sc.label)}</span></span>`
        ).join('')}</div>`
      : '';

    const sceneLayersHtml = scenes.map((sc, i) => `
      <div class="tour-scene-layer${i === 0 ? ' is-active' : ''}" data-scene-idx="${i}">
        <img src="${esc(sc.img)}" alt="${esc(sc.caption || step.title)}" decoding="async" loading="eager">
      </div>
    `).join('');

    const scenePillsHtml = scenes.length > 1
      ? `<div class="tour-scene-pills" role="group" aria-label="${esc(t('Demo scenes', 'Demo-scener'))}">
          ${scenes.map((sc, i) =>
            `<button type="button" class="tour-scene-pill${i === 0 ? ' is-active' : ''}" data-scene-jump="${i}" aria-pressed="${i === 0 ? 'true' : 'false'}" title="${esc(sc.caption || '')}">${i + 1}</button>`
          ).join('')}
        </div>`
      : '';

    cardEl.innerHTML = `
      <div class="tour-cinema-head">
        <div class="tour-card-meta">
          <span class="badge live">${esc(step.badge)}</span>
          ${total > 1 ? `<span class="tour-step-count">${idx + 1} / ${total}</span>` : ''}
        </div>
        <button type="button" class="mini-tool-btn tour-close-x" id="study-tour-close" aria-label="${esc(t('Close walkthrough', 'Lukk omvisning'))}">×</button>
      </div>

      <div class="tour-cinema-stage" id="study-tour-stage">
        <div class="tour-cinema-chrome" aria-hidden="true">
          <span class="tour-chrome-dot"></span><span class="tour-chrome-dot"></span><span class="tour-chrome-dot"></span>
          <span class="tour-chrome-url">studyos.no · ${esc(step.badge)}</span>
        </div>
        <div class="tour-cinema-viewport" id="study-tour-viewport">
          ${sceneLayersHtml}
          <div class="tour-cursor" id="study-tour-cursor" hidden aria-hidden="true">
            <svg class="tour-cursor-svg" viewBox="0 0 24 24" width="22" height="22" fill="none">
              <path d="M5 3.5L18.5 12.2L12.1 13.7L9.3 19.6L5 3.5Z" fill="#0f172a" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>
            </svg>
            <span class="tour-cursor-ripple"></span>
          </div>
          <div class="tour-keyhud" id="study-tour-keyhud" hidden aria-hidden="true"></div>
          <button type="button" class="tour-play-overlay" id="study-tour-play-overlay" hidden>
            <span class="tour-play-tri" aria-hidden="true">▶</span>
            <span>${esc(t('Play Gemini 4 Voice', 'Spill Gemini 4-stemme'))}</span>
          </button>
          <div class="tour-stage-hud-bottom">
            <span class="tour-scene-caption" id="study-tour-scene-caption">${esc(scenes[0]?.caption || '')}</span>
            ${scenePillsHtml}
          </div>
          <div class="tour-stage-progress-track" aria-hidden="true">
            <div class="tour-stage-progress-fill" id="study-tour-stage-progress"></div>
          </div>
        </div>
      </div>

      <div class="tour-audio-deck">
        <button type="button" class="tour-voice-btn${voiceSpeaking ? ' is-active' : ''}" id="study-tour-voice-btn" aria-pressed="${voiceSpeaking ? 'true' : 'false'}" title="${esc(t('Play or pause Gemini Studio voiceover (Space)', 'Spill eller pause Gemini-stemmeguide (Mellomrom)'))}">
          <span class="tour-voice-wave${voiceSpeaking ? ' is-speaking' : ''}" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
          <span data-voice-lbl>${esc(voiceSpeaking ? t('Pause', 'Pause') : t('Play voice', 'Spill stemme'))}</span>
        </button>
        <button type="button" class="tour-scrub" id="study-tour-scrub" aria-label="${esc(t('Seek walkthrough timeline', 'Spol i omvisningen'))}">
          <span class="tour-scrub-track"><span class="tour-scrub-fill" id="study-tour-scrub-fill"></span></span>
        </button>
        <span class="tour-time" id="study-tour-time">0:00</span>
        <span class="tour-engine-badge" id="study-tour-engine-badge">${esc(voiceSourceLabel)}</span>
        <button type="button" class="tour-voice-mini${autoPlayMode ? ' is-active' : ''}" id="study-tour-autoplay-btn" aria-pressed="${autoPlayMode ? 'true' : 'false'}" title="${esc(t('Auto-advance through every feature like a narrated video', 'Gå automatisk gjennom alle stegene som en guidet video'))}">${esc(t('Auto-play', 'Auto-spill'))}</button>
        <button type="button" class="tour-voice-mini" id="study-tour-speed-btn" title="${esc(t('Playback speed', 'Avspillingshastighet'))}">${voiceRate.toFixed(2).replace(/\.?0+$/, '')}×</button>
      </div>

      <div class="tour-copy-block">
        <h2 id="study-tour-title" class="tour-card-title">${esc(step.title)}</h2>
        <p class="tour-card-body">${esc(step.body)}</p>
        ${shortcutsHtml}
      </div>

      <div class="tour-card-foot">
        <div class="tour-dots" role="tablist" aria-label="${esc(t('Tour steps', 'Omvisningssteg'))}">${dotsHtml}</div>
        <div class="tour-card-actions">
          ${idx > 0
            ? `<button type="button" class="ghost-btn tour-btn" id="study-tour-prev">${esc(t('← Back', '← Tilbake'))}</button>`
            : `<button type="button" class="ghost-btn tour-btn" id="study-tour-skip">${esc(total === 1 ? t('Close', 'Lukk') : t('Skip', 'Hopp over'))}</button>`}
          <button type="button" class="primary-btn tour-btn" id="study-tour-next">${esc(isLast ? (step.ctaLabel || t('Start Studying →', 'Begynn å lese →')) : t('Next →', 'Neste →'))}</button>
        </div>
      </div>
    `;

    // Cache all animated stage DOM refs once per step (zero querySelector inside rAF!)
    if (stageResizeObs) {
      try { stageResizeObs.disconnect(); } catch {}
      stageResizeObs = null;
    }
    const viewportEl = cardEl.querySelector('#study-tour-viewport');
    const layers = [...cardEl.querySelectorAll('.tour-scene-layer')];
    const imgs = layers.map((l) => l.querySelector('img'));
    imgs.forEach((im) => {
      if (im && typeof im.decode === 'function') im.decode().catch(() => {});
    });
    const vpRect = viewportEl ? viewportEl.getBoundingClientRect() : { width: 640, height: 400 };
    stageRefs = {
      step,
      scenes,
      viewportEl,
      stageW: vpRect.width || 640,
      stageH: vpRect.height || 400,
      layers,
      imgs,
      cursorEl: cardEl.querySelector('#study-tour-cursor'),
      keyHud: cardEl.querySelector('#study-tour-keyhud'),
      capEl: cardEl.querySelector('#study-tour-scene-caption'),
      scenePills: [...cardEl.querySelectorAll('[data-scene-jump]')],
      scrubFill: cardEl.querySelector('#study-tour-scrub-fill'),
      stageBar: cardEl.querySelector('#study-tour-stage-progress'),
      timeEl: cardEl.querySelector('#study-tour-time'),
      previewLabel: t('Preview', 'Forhåndsvisning'),
      lastTimeStr: '',
      lastClicking: false,
      lastPressed: false,
    };
    if (viewportEl && typeof ResizeObserver !== 'undefined') {
      stageResizeObs = new ResizeObserver((entries) => {
        const cr = entries[0]?.contentRect;
        if (cr && stageRefs && cr.width > 0 && cr.height > 0) {
          stageRefs.stageW = cr.width;
          stageRefs.stageH = cr.height;
        }
      });
      stageResizeObs.observe(viewportEl);
    }

    cardEl.querySelector('#study-tour-close')?.addEventListener('click', () => finish(true));
    cardEl.querySelector('#study-tour-skip')?.addEventListener('click', () => finish(true));
    cardEl.querySelector('#study-tour-prev')?.addEventListener('click', () => {
      goToStep(stepIndex - 1);
    });
    cardEl.querySelector('#study-tour-next')?.addEventListener('click', () => {
      if (isLast) {
        const confirmCb = activeOnConfirm;
        activeOnConfirm = null;
        if (typeof confirmCb === 'function') {
          try { confirmCb(); } catch {}
        }
        finish(false);
      } else {
        goToStep(stepIndex + 1);
      }
    });
    cardEl.querySelectorAll('[data-tour-jump]').forEach((dot) => {
      dot.addEventListener('click', () => {
        goToStep(Number(dot.dataset.tourJump || 0));
      });
    });
    cardEl.querySelectorAll('[data-scene-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sIdx = Number(btn.dataset.sceneJump || 0);
        const targetScene = scenes[sIdx];
        if (targetScene) seekToFraction(Number(targetScene.at || 0) + 0.005);
      });
    });
    cardEl.querySelector('#study-tour-scrub')?.addEventListener('click', (ev) => {
      const rect = ev.currentTarget.getBoundingClientRect();
      if (rect.width > 0) {
        seekToFraction((ev.clientX - rect.left) / rect.width);
      }
    });

    const togglePlayVoice = () => {
      if (voiceSpeaking && activeAudioEl) {
        activeAudioEl.pause();
        voiceSpeaking = false;
        syncVoiceUiState();
        return;
      }
      if (!voiceSpeaking && activeAudioEl && !activeAudioEl.ended && activeAudioEl.src) {
        voiceEnabled = true;
        voiceBlockedHint = false;
        activeAudioEl.playbackRate = voiceRate;
        activeAudioEl.play().catch(() => speakStep(step, stepToken, total));
        return;
      }
      if (voiceSpeaking) {
        stopVoice({ keepEnabled: false });
      } else {
        voiceEnabled = true;
        speakStep(step, stepToken, total);
      }
    };

    cardEl.querySelector('#study-tour-voice-btn')?.addEventListener('click', togglePlayVoice);
    cardEl.querySelector('#study-tour-play-overlay')?.addEventListener('click', togglePlayVoice);

    cardEl.querySelector('#study-tour-autoplay-btn')?.addEventListener('click', () => {
      autoPlayMode = !autoPlayMode;
      if (autoPlayMode && !voiceSpeaking) {
        voiceEnabled = true;
        speakStep(step, stepToken, total);
      }
      syncVoiceUiState();
    });
    cardEl.querySelector('#study-tour-speed-btn')?.addEventListener('click', () => {
      const speeds = [0.9, 1.0, 1.15, 1.3];
      const nextIdx = (speeds.findIndex((s) => Math.abs(s - voiceRate) < 0.04) + 1) % speeds.length;
      voiceRate = speeds[nextIdx];
      saveVoicePrefs();
      if (activeAudioEl) {
        try { activeAudioEl.playbackRate = voiceRate; } catch {}
      }
      syncVoiceUiState();
    });
  }

  function onKeyDown(ev) {
    if (!active) return;
    const steps = activeSteps.length ? activeSteps : getSteps();
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      finish(true);
    } else if (ev.key === ' ' && !ev.target?.closest?.('input, textarea, select')) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      cardEl?.querySelector('#study-tour-voice-btn')?.click();
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (stepIndex >= steps.length - 1) finish(false);
      else goToStep(stepIndex + 1);
    } else if (ev.key === 'ArrowLeft' && stepIndex > 0) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      goToStep(stepIndex - 1);
    }
  }

  async function goToStep(idx) {
    if (!active) return;
    const steps = activeSteps.length ? activeSteps : getSteps();
    const clamped = Math.max(0, Math.min(steps.length - 1, idx));
    stepIndex = clamped;
    const myToken = ++stepToken;
    const step = steps[clamped];

    stopVoice({ keepEnabled: true });
    previewStartMs = performance.now();
    previewOffsetFrac = 0;

    // Quietly transition real workspace view behind the frosted cinema backdrop (full tour only)
    if (!isContextualMode && step.nav && typeof window.StudyApp?.navigate === 'function') {
      window.StudyApp.navigate(step.nav).catch(() => {});
    }
    if (!active || myToken !== stepToken) return;

    renderCard(step, clamped, steps);
    cardEl.classList.remove('is-pop');
    void cardEl.offsetWidth;
    cardEl.classList.add('is-pop');

    // Preload next step's retina scenes and Gemini TTS clip for zero-latency transitions
    if (clamped + 1 < steps.length) {
      preloadStepAssets(steps[clamped + 1]);
    }

    if (voiceEnabled) {
      speakStep(step, myToken, steps.length);
    }

    cancelAnimationFrame(rafTimeline);
    rafTimeline = requestAnimationFrame(tickCinemaFrame);
  }

  function finish(skipped = false) {
    if (!active) return;
    const wasContextual = isContextualMode;
    const featId = activeFeatureId;
    const onCloseCb = activeOnClose;
    active = false;
    isContextualMode = false;
    activeFeatureId = '';
    activeOnClose = null;
    activeOnConfirm = null;
    activeSteps = [];
    stageRefs = null;
    if (stageResizeObs) {
      try { stageResizeObs.disconnect(); } catch {}
      stageResizeObs = null;
    }
    stepToken++;
    cancelAnimationFrame(rafTimeline);
    rafTimeline = 0;
    stopVoice({ keepEnabled: false });
    if (wasContextual && featId) {
      try { localStorage.setItem(`${FEAT_STORAGE_PREFIX}${featId}`, 'done'); } catch {}
      try { window.StudyWebTelemetry?.track?.('tour_event', `guide_${skipped ? 'skip' : 'complete'}:${featId}`); } catch {}
    } else {
      markSeen();
      try { window.StudyWebTelemetry?.track?.('tour_event', skipped ? 'skip' : 'complete'); } catch {}
    }
    document.removeEventListener('keydown', onKeyDown, true);
    if (overlayEl) {
      overlayEl.classList.remove('is-visible');
      const elToRemove = overlayEl;
      overlayEl = null;
      cardEl = null;
      setTimeout(() => elToRemove.remove(), 220);
    }
    if (!wasContextual && restoreView && restoreView !== 'runner' && typeof window.StudyApp?.navigate === 'function') {
      const cur = window.StudyApp.getCurrentView?.() || '';
      if (cur !== restoreView) {
        window.StudyApp.navigate(restoreView).catch(() => {});
      }
    }
    if (!wasContextual && !skipped) {
      window.StudyUI?.toast?.(t('Tour complete — press O inside any exercise for split-screen Reference!', 'Omvisning ferdig — trykk O i enhver oppgave for Referanse side om side!'));
    }
    if (typeof onCloseCb === 'function') {
      setTimeout(() => { try { onCloseCb({ skipped }); } catch {} }, 120);
    }
    if (!wasContextual) {
      setTimeout(() => {
        try { window.StudyApp?.onSpotlightTourClosed?.(); } catch {}
      }, 280);
    }
  }

  function start({ force = false, autoVoice = true } = {}) {
    if (active) return false;
    pendingStart = false;
    if (!force && hasSeen()) return false;
    const runnerEl = document.getElementById('view-runner');
    if (runnerEl && !runnerEl.hidden) return false;
    if (!force && document.querySelector('dialog[open]')) return false;

    loadVoicePrefs();
    window.StudyUI?.closeSettings?.();
    restoreView = window.StudyApp?.getCurrentView?.() || 'home';
    isContextualMode = false;
    activeFeatureId = '';
    activeOnClose = null;
    activeSteps = getSteps();
    active = true;
    stepIndex = 0;
    voiceEnabled = Boolean(autoVoice);
    autoPlayMode = Boolean(autoVoice);

    ensureOverlay();
    document.addEventListener('keydown', onKeyDown, true);

    window.requestAnimationFrame(() => {
      overlayEl?.classList.add('is-visible');
    });
    goToStep(0);
    try { window.StudyWebTelemetry?.track?.('tour_event', 'start'); } catch {}
    return true;
  }

  function hasSeenFeature(featureId) {
    try {
      return localStorage.getItem(`${FEAT_STORAGE_PREFIX}${featureId}`) === 'done';
    } catch { return false; }
  }

  function openFeatureGuide(featureId, { autoVoice = true, onClose = null, onConfirm = null, ctaLabel = '' } = {}) {
    if (active) return false;
    const guides = getFeatureGuides();
    const baseGuide = guides[featureId];
    if (!baseGuide) return false;
    const guide = ctaLabel ? { ...baseGuide, ctaLabel } : baseGuide;

    loadVoicePrefs();
    isContextualMode = true;
    activeFeatureId = String(featureId);
    activeOnClose = typeof onClose === 'function' ? onClose : null;
    activeOnConfirm = typeof onConfirm === 'function' ? onConfirm : null;
    activeSteps = [guide];
    active = true;
    stepIndex = 0;
    voiceEnabled = Boolean(autoVoice);
    autoPlayMode = false;

    ensureOverlay();
    document.addEventListener('keydown', onKeyDown, true);
    window.requestAnimationFrame(() => {
      overlayEl?.classList.add('is-visible');
    });
    goToStep(0);
    try { window.StudyWebTelemetry?.track?.('tour_event', `guide_open:${activeFeatureId}`); } catch {}
    return true;
  }

  function maybeShowFeatureGuide(featureId, opts = {}) {
    if (active || hasSeenFeature(featureId)) return false;
    return openFeatureGuide(featureId, opts);
  }

  function maybeStartAfterSignup({ isNewAccount = false } = {}) {
    if (active) return;
    if (!isNewAccount && hasSeen()) return;
    try {
      if (new URLSearchParams(window.location.search).get('desktop_auth') === '1') return;
    } catch {}
    pendingStart = true;

    const launchOrWait = () => {
      try {
        if (new URLSearchParams(window.location.search).get('desktop_auth') === '1') {
          pendingStart = false;
          return;
        }
      } catch {}
      const runnerEl = document.getElementById('view-runner');
      if (runnerEl && !runnerEl.hidden) {
        pendingStart = false;
        return;
      }
      const openDialog = document.querySelector('dialog[open]');
      if (openDialog) {
        // Never silently abort forever when another onboarding dialog (e.g. Passkey/Sync) is open:
        // wait cleanly for that dialog to close, then launch the Cinema Walkthrough.
        if (typeof openDialog.addEventListener === 'function') {
          openDialog.addEventListener('close', () => {
            setTimeout(launchOrWait, 220);
          }, { once: true });
        }
        return;
      }
      pendingStart = false;
      start({ force: Boolean(isNewAccount), autoVoice: true });
    };

    setTimeout(launchOrWait, 260);
  }

  return {
    start,
    openFeatureGuide,
    maybeShowFeatureGuide,
    hasSeenFeature,
    getFeatureGuides,
    finish,
    reset,
    maybeStartAfterSignup,
    getSteps,
    isActive: () => active,
    isPendingOrUnseen: () => active || pendingStart || !hasSeen(),
    hasSeen,
  };
})();
