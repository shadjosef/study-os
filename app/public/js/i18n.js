/**
 * Study-OS Bidirectional Bilingual UI Engine (English `en` <-> Norwegian Bokmål `nb`)
 * Zero dependencies. Auto-detects Norwegian system/browser locale (`nb`/`nn`/`no`),
 * respects page native source language (`SOURCE_LANG`), protects SSR HTML from bot
 * auto-rewrites in `auto` mode, supports declarative `data-i18n-*` attributes,
 * migrates legacy language keys into `study-os-ui-lang-v1`, tracks fresh JS updates
 * safely via `{ orig, lastApplied }`, and translates UI chrome without touching math,
 * code, or course question content.
 */
window.StudyI18n = (() => {
  'use strict';

  const STORAGE_KEY = 'study-os-ui-lang-v1';
  const LEGACY_KEYS = ['study-os-welcome-lang', 'study-os-gpa-lang-v1'];
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'TEXTAREA', 'SVG', 'MATH', 'KBD', 'TEMPLATE']);
  const SKIP_SELECTOR = '.markdown-body, .katex, .katex-display, [data-no-i18n], .ed-feed-snippet, .ed-reply-body, .ai-msg-body';
  const TRANSLATABLE_ATTRS = ['placeholder', 'aria-label', 'title'];
  const BOT_UA_RE = /bot|crawl|spider|slurp|bingpreview|lighthouse|googleother/i;

  const SOURCE_LANG = (() => {
    try {
      const raw = String(document.documentElement?.dataset?.i18nSource || document.documentElement?.lang || 'en').toLowerCase();
      if (raw.startsWith('nb') || raw.startsWith('nn') || raw === 'no' || raw.startsWith('no-')) {
        return 'nb';
      }
    } catch {}
    return 'en';
  })();

  function normalizeLookup(raw) {
    return String(raw || '')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeMode(raw) {
    const v = String(raw || '').trim().toLowerCase();
    if (v === 'nb' || v === 'no' || v === 'nn' || v === 'nb-no' || v === 'no-no') return 'nb';
    if (v === 'en' || v === 'en-us' || v === 'en-gb') return 'en';
    if (v === 'auto') return 'auto';
    return '';
  }

  /** Exact normalized UI string map (English -> Norwegian Bokmål) */
  const NB_EXACT = Object.freeze({
    // Top Navigation & Global Chrome
    'Home': 'Hjem',
    'Notes': 'Notater',
    'Exams': 'Eksamener',
    'Courses': 'Emner',
    'Schedule': 'Timeplan',
    'Plan': 'Plan',
    'Metrics': 'Statistikk',
    'Community': 'Fellesskap',
    'More': 'Mer',
    'All views & tools': 'Alle visninger og verktøy',
    'All Sheets': 'Alle ark',
    'Focus Interval': 'Fokusøkt',
    'Quick Tools': 'Hurtigverktøy',
    'Active': 'Aktive',
    'Take Recovery Break': 'Ta pause',
    'Notes & Sheets': 'Notater og ark',
    'Resume paused run': 'Fortsett pauset økt',
    'Return to active Study Room': 'Tilbake til aktivt studierom',
    'Room': 'Rom',
    'Settings': 'Innstillinger',
    'Chat': 'Chat',
    'Sign in': 'Logg inn',
    'Sign out': 'Logg ut',
    'Sign Out': 'Logg ut',
    'Start 75m': 'Start 75m',
    'Break tools': 'Pauseverktøy',
    'Resume Exam →': 'Fortsett eksamen →',
    'Skip to main content': 'Hopp til hovedinnhold',
    'EXPLORER': 'UTFORSKER',
    'Explorer': 'Utforsker',
    'Hub': 'Oversikt',
    '← Hub': '← Oversikt',
    'Return to Hub': 'Tilbake til oversikten',
    'Open Settings': 'Åpne innstillinger',
    'Open Chat & Shared Tasks': 'Åpne chat og delte oppgaver',
    'Open Adamlite AI': 'Åpne Adamlite KI',
    'Quick Jump': 'Hurtigsøk',
    'Quick Search': 'Hurtigsøk',
    'Close Explorer (Esc)': 'Lukk utforsker (Esc)',
    'Reload / Canvas sync': 'Oppdater / Canvas-synk',
    'Profile and sign-in': 'Profil og innlogging',

    // Home Hub, Focus Controls & Exam-Day Logistics
    'Study by subject': 'Studer etter emne',
    'Study-OS · Free BI Oslo & Norway Canvas Workspace': 'Study-OS · Gratis studieplattform for BI Oslo og Norge',
    'Norway & Global Canvas LMS · Free Exam Prep Workspace': 'Norge og Canvas LMS · Gratis eksamensplattform',
    'Study-OS — Free Exam Prep, WISEflow & Canvas Sync': 'Study-OS — Gratis eksamensøving, WISEflow og Canvas-synk',
    'Study-OS · Free student exam-prep workspace · Norway': 'Study-OS · Gratis eksamensplattform for studenter · Norge',
    'Interactive Tour': 'Interaktiv omvisning',
    'BI Oslo Guide': 'BI Oslo-guide',
    'Supported Universities': 'Støttede universiteter',
    'Compare': 'Sammenlign',
    'WISEflow Exams': 'WISEflow-eksamener',
    'Universities': 'Universiteter',
    'GPA Calc': 'Karaktersnitt',
    'Privacy': 'Personvern',
    'Terms': 'Vilkår',
    'Mock exams': 'Prøveeksamener',
    'Course notes': 'Emnenotater',
    'Course Notes': 'Emnenotater',
    'Course Notes & Reference (O)': 'Emnenotater og pensum (O)',
    'Sync Canvas & Schedule': 'Synk Canvas og timeplan',
    'Topics': 'Temaer',
    'Low': 'Lav',
    'Med': 'Middels',
    'High': 'Høy',
    'First time on Study-OS?': 'Ny på Study-OS?',
    'Watch 15s Tour →': 'Se 15s omvisning →',
    "Took today's Accounting exam?": 'Tok du dagens regnskapseksamen?',
    'Help recreate all 12 questions for next year & check worked solutions for Q11–Q12.': 'Hjelp med å gjenskape alle 12 oppgavene til neste år og se løsningsforslag for Q11–Q12.',
    'Add what you remember →': 'Legg til det du husker →',
    'Q11–Q12 Solutions': 'Løsningsforslag Q11–Q12',
    'Start practicing': 'Start øving',
    'Start practicing →': 'Start øving →',
    'Quick 5m': 'Rask 5m',
    'Browse topics': 'Bla i temaer',
    'Open Formula Notes': 'Åpne formelnotater',
    'Open Built-In Formula Notes Instead': 'Åpne innebygde formelnotater i stedet',
    'Drop / Choose PDF': 'Slipp / velg PDF',
    'Sync / Drop PDFs': 'Synk / slipp PDF-er',
    'Sync Canvas': 'Synk Canvas',
    'Sync BI Canvas': 'Synk BI Canvas',
    'Sync Canvas & TimeEdit': 'Synk Canvas og TimeEdit',
    'All courses': 'Alle emner',
    'All': 'Alle',
    'Easy': 'Lett',
    'Medium': 'Middels',
    'Hard': 'Vanskelig',
    'Deep Focus': 'Dypt fokus',
    'Applied': 'Anvendt',
    'Light Review': 'Lett repetisjon',
    'Auto': 'Auto',
    'Focus': 'Fokus',
    'Energy': 'Energi',
    'Start Inertia': 'Startmotstand',
    'Active Courses': 'Aktive emner',
    'Your Courses': 'Dine emner',
    'Community Courses': 'Fellesskapsemner',
    'Community course directory': 'Fellesskapets emnekatalog',
    'Community Synced Courses': 'Synkede fellesskapsemner',
    'Synced Courses': 'Synkede emner',
    'Next exam': 'Neste eksamen',
    'Next Exam': 'Neste eksamen',
    'Done': 'Fullført',
    'Revisit': 'Repeter',
    'In Progress': 'Pågår',
    'Uncomplete': 'Ikke startet',
    'Not started': 'Ikke startet',
    'Not Started': 'Ikke startet',
    'New': 'Ny',
    'Practice': 'Øving',
    'Open course': 'Åpne emne',
    'Study Sets': 'Studiesett',
    'My Study Sets': 'Mine studiesett',
    'My study sets': 'Mine studiesett',
    'Create study set': 'Lag studiesett',
    'Build Study Set': 'Lag studiesett',
    'Community Sheets': 'Fellesskapsark',
    'Reference Sheet': 'Referanseark',
    '★ Reference Sheet': '★ Referanseark',
    '+ Ref Sheet': '+ Referanseark',
    'Generate Course Reference Sheet': 'Lag emne-referanseark',
    'Generate Reference Sheet': 'Lag referanseark',
    'Also contribute to Study-OS Community Library': 'Bidra også til Study-OS fellesskapsbibliotek',
    'Original & copyright-safe contribution': 'Originalt og opphavsrettssikkert bidrag',
    'Sync now': 'Synk nå',
    'Connect & sync': 'Koble til og synk',
    'Connect & sync now': 'Koble til og synk nå',
    'Sync open tabs now': 'Synk åpne faner nå',
    'Never': 'Aldri',
    'Welcome guide': 'Velkomstguide',
    'GPA Calculator': 'Karakterkalkulator',
    'Today': 'I dag',
    'Overview': 'Oversikt',
    'Leaderboard': 'Toppliste',
    'Dismiss': 'Lukk',
    'Bring your study plan here': 'Få studieplanen på mobilen',
    'Connect TimeEdit and Canvas on your computer, then use the same Study-OS profile on this phone.': 'Koble til TimeEdit og Canvas på PC-en, og bruk samme Study-OS-profil på denne mobilen.',

    // Exam-Day Logistics
    'Exam-Day Logistics': 'Eksamensdag og plassering',
    'Private to your account · auto-shows within 14d of exam': 'Privat på kontoen din · vises automatisk 14 dager før eksamen',
    'Log Exam Seat': 'Logg eksamensplass',
    'Edit Seat': 'Rediger plass',
    'Log Seat': 'Logg plass',
    'Seat': 'Plass',
    'Cand #': 'Kand.nr',
    'Exam': 'Eksamen',
    'Aids': 'Hjelpemidler',
    'Room & seat not logged yet': 'Rom og plass er ikke logget ennå',
    'Checked just now': 'Sjekket nå nettopp',
    'Private Exam-Day Card': 'Privat eksamenskort',
    'Edit Exam Room & Seat': 'Rediger eksamensrom og plass',
    'Log Exam Room & Seat': 'Logg eksamensrom og plass',
    'Saved privately in your browser & personal cloud backup — never shared publicly.': 'Lagres privat i nettleseren og din personlige skysikkerhetskopi — deles aldri offentlig.',
    'Paste from WISEflow / Inspera / Studentweb (auto-fills below)': 'Lim inn fra WISEflow / Inspera / Studentweb (fyller ut automatisk)',
    'Auto-fill': 'Fyll ut',
    'Course code': 'Emnekode',
    'Platform': 'Plattform',
    'Location / Room': 'Sted / Rom',

    // Exams Hub & Course Filters
    'WISEflow & Past Exam Simulator · Target A (85%+)': 'WISEflow- og eksamenssimulator · Mål A (85%+)',
    'Mock exams and past papers': 'Prøveeksamener og tidligere eksamener',
    'Click any paper to play or resume. MCQs & FLOWmulti sheets are auto-graded; written, math & Python papers compute a live BI letter grade (A–F) from your verified rubric steps.': 'Klikk på en eksamen for å starte eller fortsette. Flervalg og FLOWmulti rettes automatisk; skriftlige, matte- og Python-oppgaver beregner karakter (A–F) fra sjekkpunktene dine.',
    'Past Exams Only': 'Kun tidligere eksamener',
    'BI past papers ↗': 'Tidligere BI-eksamener ↗',
    'Reference': 'Pensumnotat',
    '2026 Exam Recall & Solutions': '2026 Eksamensdugnad og fasit',
    'Full Past Exam': 'Hel tidligere eksamen',
    'Partial Past Exam': 'Delvis tidligere eksamen',
    'Newest · Fresh Paper': 'Nyeste · Ferskt sett',
    'Fresh Translated': 'Nyoversatt',
    'Parallel Copy': 'Parallellsett',
    'Official BI Sample': 'Offisielt BI-eksempel',
    'Official Short Mock': 'Offisiell kort prøve',
    'Official Blueprint Mock': 'Offisiell mal-prøveeksamen',
    'AI Full Mock': 'KI hel prøveeksamen',
    'AI Rehearsal Mock': 'KI øvingsprøve',
    'Home Exam': 'Hjemmeeksamen',
    'School Exam': 'Skoleeksamen',
    'Portfolio': 'Mappevurdering',
    'Oral Exam': 'Muntlig eksamen',
    'Assignment': 'Innlevering',
    'Mixed Exam': 'Kombinert eksamen',
    'All Sources (Official First)': 'Alle kilder (offisielle først)',
    'Real BI Tasks Only (No AI)': 'Kun ekte BI-oppgaver (uten KI)',
    'BI Exercises & Tutoring': 'BI-øvinger og kollokvier',
    'Tutoring Sessions Only': 'Kun øvingstimer',
    'Lectures & Readings': 'Forelesninger og pensum',
    'Book Exercises (BYOB)': 'Bokoppgaver (egen bok)',
    'AI Mocks & Synthetics': 'KI-prøver og genererte oppgaver',
    'To Do (Unfinished)': 'Å gjøre (ikke fullført)',
    'All Statuses': 'Alle statuser',
    'Flagged Revisit': 'Flagget for repetisjon',
    'Revisit (Mistakes & AI-Assisted)': 'Repeter (feil og KI-hjelp)',
    'Due Review': 'Klar for repetisjon',
    'Completed (Replay)': 'Fullført (øv igjen)',
    'Up next': 'Neste ut',
    'Play Next 5 →': 'Start neste 5 →',
    'Play Next 10 →': 'Start neste 10 →',
    'Play All →': 'Start alle →',
    'Source': 'Kilde',
    'No completed attempt yet': 'Ingen fullførte forsøk ennå',
    'Click any paper to sit or continue · real BI exam papers': 'Klikk på et sett for å starte eller fortsette · ekte tidligere eksamener',
    'EXAM MODE:': 'EKSAMENSMODUS:',
    'DELIVERY MODE:': 'EKSAMENSMODUS:',
    'Exam mode:': 'Eksamensmodus:',
    'Guided · Instant Check': 'Veiledet · Sjekk svar',
    'Strict Blind · 3h Sim': 'Streng blind · 3t sim',
    'Strict Blind · Submit at End': 'Streng blind · Lever til slutt',
    'Guided Section Check': 'Veiledet · Sjekk svar',
    'Blind Exam Sit': 'Streng blind · 3t sim',
    'A-Grades Earned': 'A-karakterer oppnådd',
    'Completed Attempts': 'Fullførte forsøk',
    'Papers Completed': 'Fullførte eksamener',
    'Full Past Exams': 'Hele tidligere eksamener',
    'Avg Exam Grade': 'Snittkarakter',
    'BI Scale:': 'Karakterskala:',
    'Show all exams': 'Vis alle eksamener',
    'No exam papers match this filter yet.': 'Ingen eksamenssett passer dette filteret ennå.',
    'Build & Play →': 'Lag og start →',
    'Randomized Full Mock Exam': 'Tilfeldig prøveeksamen',
    'Custom Randomized Mock Exam': 'Tilfeldig prøveeksamen',
    'Retake': 'Ta på nytt',
    'Resume': 'Fortsett',
    'Start Exam': 'Start eksamen',
    'History': 'Historikk',
    'Attempts': 'Forsøk',
    'Exam Attempts': 'Eksamensforsøk',
    'Best Attempt & History': 'Beste forsøk og historikk',
    'Open Reference': 'Åpne pensumnotat',

    // Schedule Studio & Ed Discussion
    'Study schedule': 'Studieplan',
    'Sync TimeEdit / Ed': 'Synk TimeEdit / Ed',
    'Download .ics': 'Last ned .ics',
    'Reset': 'Tilbakestill',
    'Default timetable': 'Standard timeplan',
    'Imported .ics plan': 'Importert .ics-plan',
    'Adjust plan & weekly hours': 'Juster plan og ukentlige timer',
    'Edit plan ▾': 'Rediger plan ▾',
    'Paid work per week': 'Betalt arbeid per uke',
    'Wake-up time': 'Oppvåkningstid',
    'Generate AI Plan (Hydrogen)': 'Lag KI-plan (Hydrogen)',
    'Update AI Plan (Hydrogen)': 'Oppdater KI-plan (Hydrogen)',
    'Instant Offline Plan': 'Rask lokal plan',
    'Start next block →': 'Start neste økt →',
    'Clear debt block →': 'Ta igjen tapt økt →',
    'More options · Calendar .ics, study blocks & weights': 'Flere valg · Kalender .ics, studieøkter og vekting',
    'More options · Timetable .ics, rhythm, weights & external LLM': 'Flere valg · Timeplan .ics, rytme, vekting og ekstern KI',
    'Timetable & calendar import': 'Timeplan og kalenderimport',
    'Fine-tune blocks & weights': 'Finjuster økter og vekting',
    'Auto-adjust study hours from work & lectures': 'Tilpass studietimer automatisk etter jobb og forelesninger',
    'REST / OFF DAYS': 'HVILEDAGER',
    'Rest / Off Days': 'Hviledager',
    'Per-course weights': 'Vekting per emne',
    'Import from ChatGPT or Claude': 'Importer fra ChatGPT eller Claude',
    'Built-in AI': 'Innebygd KI',
    'Canvas Sync Reminders': 'Canvas-synkpåminnelser',
    'Advanced & Developer Tools': 'Avansert og utviklerverktøy',
    'Copy schedule prompt': 'Kopier plan-prompt',
    'Apply pasted JSON / .ics →': 'Bruk innlimt JSON / .ics →',
    'Upcoming Canvas deadlines': 'Kommende Canvas-frister',
    'Study Debt & Active Schedule': 'Etterslep og aktiv studieplan',
    'Active Schedule': 'Aktiv studieplan',
    'Click any study row to launch right away — complete upcoming blocks early, or clear rolled-over debt.': 'Klikk på en økt for å starte med én gang — fullfør kommende økter tidlig eller ta igjen etterslep.',
    '0 Study Debt': '0 etterslep',
    '0 Study Debt ✓': '0 etterslep ✓',
    'No study blocks yet — click Generate AI Plan (Hydrogen) or Instant Offline Plan above.': 'Ingen studieøkter ennå — klikk Lag KI-plan (Hydrogen) eller Rask lokal plan over.',
    'Set your weekly work hours and wake-up time, then generate a realistic 2-week plan around your synced classes — protecting 8h sleep and placing hard problems during peak morning focus.': 'Still inn arbeidstimer per uke og oppvåkningstid, og lag en realistisk 2-ukersplan rundt forelesningene dine — med 8t søvn beskyttet og de vanskeligste oppgavene når fokuset er på topp.',
    'Shifts, workouts or priorities': 'Vakter, trening eller prioriteringer',
    '(optional — used by Gemini 4 Hydrogen)': '(valgfritt — brukes av Gemini 4 Hydrogen)',
    'When': 'Når',
    'WHEN': 'NÅR',
    'Course': 'Emne',
    'COURSE': 'EMNE',
    'Topic & Focus': 'Tema og fokus',
    'TOPIC & FOCUS': 'TEMA OG FOKUS',
    'Focus Tier': 'Vanskelighetsgrad',
    'FOCUS TIER': 'VANSKELIGHETSGRAD',
    'Difficulty': 'Vanskelighetsgrad',
    'Difficulty:': 'Vanskelighetsgrad:',
    'To Do': 'Å gjøre',
    'Completed · Replay': 'Fullført · Øv på nytt',
    'Replay →': 'Øv igjen →',
    'Replay · ✓ Kept': 'Repetisjon · ✓ Beholdt',
    'By Chapter': 'Etter kapittel',
    'By Topic': 'Etter tema',
    'By Lesson': 'Etter leksjon',
    'All Universities': 'Alle universiteter',
    'More filters & options': 'Flere filtre og valg',
    'STATUS': 'STATUS',
    'Completed Blocks': 'Fullførte økter',
    'No study blocks scheduled yet.': 'Ingen studieøkter planlagt ennå.',
    'Ed Discussion': 'Ed Discussion',
    'Answered': 'Besvart',
    'Pinned': 'Festet',
    'Announcement': 'Kunngjøring',
    'Staff': 'Fagstab',
    'Answer': 'Svar',
    'Comment': 'Kommentar',
    'Read more': 'Les mer',
    'Show less': 'Vis mindre',
    'Show fewer': 'Vis færre',
    'Ask Adamlite': 'Spør Adamlite',
    'Open in Ed ↗': 'Åpne i Ed ↗',
    'No matching Ed posts.': 'Ingen treff i Ed-innlegg.',
    'Staff · Endorsed': 'Fagstab · Anbefalt',
    'Staff Answer': 'Svar fra fagstab',
    'Endorsed Answer': 'Anbefalt svar',
    '★ Staff · Endorsed': '★ Fagstab · Anbefalt',
    '★ Staff Answer': '★ Svar fra fagstab',
    '✓ Endorsed Answer': '✓ Anbefalt svar',

    // Exercise Runner & Workspace
    'You': 'Du',
    'Check Answer': 'Sjekk svar',
    'Check Answers': 'Sjekk svar',
    'Check': 'Sjekk',
    'Reveal Solution': 'Vis løsning',
    'Solution': 'Løsning',
    'Worked Solution': 'Løsningsforslag',
    'Worked Solutions (Q11–Q12 & T/F)': 'Løsningsforslag (Q11–Q12 og S/U)',
    'Examiner source': 'Sensorkilde',
    'Self-Verify Checklist': 'Egenvurderingssjekkliste',
    '+ Queue Similar': '+ Legg til lignende',
    'Numeric Check': 'Tallsjekk',
    'Needed': 'Relevant nå',
    'Primary': 'Hovedtema',
    'Assumed': 'Forutsatt',
    'Search': 'Søk',
    'Chapters': 'Kapitler',
    'Search / Chapters': 'Søk / Kapitler',
    'Full Note / All Chapters': 'Hele notatet / Alle kapitler',
    'Expand Ch. ↗': 'Utvid kap. ↗',
    'Trim': 'Beskjær',
    'Full page': 'Hel side',
    'Edit': 'Rediger',
    'Edit PDF': 'Rediger PDF',
    'Fit width': 'Tilpass bredde',
    'Trim margins': 'Beskjær marger',
    'Click to reset zoom to 100%': 'Klikk for å tilbakestille zoom til 100 %',
    'Current zoom (100%)': 'Gjeldende zoom (100 %)',
    'Shared Case Context & Figure': 'Felles case-kontekst og figur',
    'Shared Case Context': 'Felles case-kontekst',
    'Same setup as previous part': 'Samme oppsett som forrige deloppgave',
    'Drop PDF': 'Slipp PDF',
    'Unlock with code': 'Lås opp med kode',
    'Original BI sheet': 'Originalt BI-eksamensark',
    'Original BI sheet (PDF / scan)': 'Originalt BI-eksamensark (PDF / skann)',
    'Report Issue': 'Rapporter feil',
    'Report issue': 'Rapporter feil',
    'Next Question →': 'Neste oppgave →',
    'Next →': 'Neste →',
    'Finish Run': 'Avslutt økt',
    'Finish': 'Fullfør',
    '← Prev': '← Forrige',
    'End Run': 'Avslutt',
    'Submit Paper': 'Lever besvarelse',
    'Submit…': 'Lever…',
    'Save & Next →': 'Lagre og neste →',
    'Switch to Guided (Show Answers)': 'Bytt til veiledet (vis svar)',
    'Show answers (Guided)': 'Vis svar (veiledet)',
    'Flag': 'Flagg',
    'Flagged': 'Flagget',
    'Answers': 'Fasit',
    'Checkpoints': 'Sjekkpunkter',
    'Split': 'Delt',
    'Similar': 'Lignende',
    'Share': 'Del',
    'Task': 'Oppgave',
    'Source PDF': 'Kilde-PDF',
    'Source file': 'Kildefil',
    'Wide PDF': 'Bred PDF',
    'Wide Task': 'Bred oppgave',
    'Invert PDF': 'Inverter PDF',
    'Open in new tab ↗': 'Åpne i ny fane ↗',
    'Retry fresh': 'Start på nytt',
    'Status': 'Status',
    'Share / Study together': 'Del / Studer sammen',
    'Copy for Adamlite': 'Kopier til Adamlite',
    'Desktop MCP Tutor': 'Desktop MCP-veileder',
    'Auto-Check Boxes': 'Autosjekk felt',
    '1-Tap MCQ Check': '1-klikks flervalgssjekk',
    'Par Auto-Reveal Answers': 'Vis fasit ved måltid',
    'Swap Playlist': 'Bytt oppgavesett',
    'Same Tier': 'Samme nivå',
    'Screenshot': 'Skjermbilde',
    'Send': 'Send',
    'Again': 'Igjen',
    'Good': 'Bra',
    'Used AI': 'Brukte KI',
    'Used AI ✓': 'Brukte KI ✓',
    'Pad & Attach': 'Notatbrett og vedlegg',
    'Live Pad': 'Live Pad',
    'Live Peek': 'Live-visning',
    'Tablet / Phone QR': 'Nettbrett / Mobil QR',
    'Tablet QR': 'Nettbrett-QR',
    'Peek & Check': 'Skann og sjekk',
    'Auto-check': 'Autosjekk',
    'Snap work & check': 'Ta bilde og sjekk',
    'Ask Adamlite to check →': 'Be Adamlite sjekke →',
    'Paste': 'Lim inn',
    'Photo': 'Bilde',
    'Gallery': 'Galleri',
    'Add photo': 'Legg til bilde',
    'Add image': 'Legg til bilde',
    'Snap from Pad': 'Hent fra nettbrett',
    'Goodnotes PDF': 'Goodnotes PDF',
    'Reference Book': 'Referansebok',
    'Clean': 'Ren',
    'Clean (closed-book / 0 hints)': 'Ren (uten hjelpemidler / 0 hint)',
    'Copy link': 'Kopier lenke',
    'Disconnect': 'Koble fra',
    'Hide QR': 'Skjul QR',
    'Solve on Paper, Tablet, or Scratchpad': 'Løs på papir, nettbrett eller kladd',
    'Work on Paper or Scratchpad': 'Løs på papir eller kladd',
    'Active Recall Check': 'Aktiv gjenkalling',
    'Derivation · Self-Check': 'Utledning · Egenvurdering',
    'Self-Check': 'Egenvurdering',
    'Concept': 'Konsept',
    'Typed answer / scratchpad (no tablet needed)': 'Skriv svar / kladd (ingen nettbrett nødvendig)',
    'Optional typed notes / scratchpad': 'Valgfrie notater / kladd',
    'Got It & Next': 'Riktig og neste',
    'Log Checked': 'Lagre avkryssede',
    'Log Score Only': 'Lagre poeng',
    'Update Score Only': 'Oppdater poeng',
    'Hint': 'Hint',
    'Pause': 'Pause',
    'Paused': 'Pause',
    'Paper submitted': 'Besvarelse levert',
    'Two misses in a row': 'To feil på rad',
    'Take a break': 'Ta en pause',
    'Exam Priority': 'Eksamensprioritet',
    'Load PDF inline': 'Last PDF i vinduet',
    'Retry inline': 'Prøv på nytt',
    'Study-OS Sync Ready': 'Study-OS-synk klar',
    'BI Canvas Connected': 'BI Canvas tilkoblet',
    'Copyright-Safe Course Context': 'Opphavsrettssikker emnekontekst',
    'Grade written answers with your AI': 'Vurder skriftlige svar med KI',
    'Pause only for non-study interruptions — keep running while reading notes, asking AI, or discussing with classmates (that counts as focus time)': 'Sett bare på pause ved avbrudd utenom studier — la klokken gå mens du leser notater, spør KI eller diskuterer med medstudenter (det teller som fokus)',
    'Pause only for non-study interruptions — keep running while reading notes, asking AI, or discussing with classmates (that counts as focus time) (P)': 'Sett bare på pause ved avbrudd utenom studier — la klokken gå mens du leser notater, spør KI eller diskuterer med medstudenter (det teller som fokus) (P)',
    'Timer paused · Resume when back from interruption (reading notes & AI discussion count as focus)': 'Klokken er satt på pause · Fortsett når du er tilbake (notatlesing og KI-hjelp teller som fokus)',
    'Pause question timer': 'Sett oppgaveklokken på pause',
    'Resume question timer': 'Fortsett oppgaveklokken',
    'Target beaten': 'Målet slått',
    'Target reached': 'Måltid nådd',
    'Par reached': 'Måltid nådd',
    'Review': 'Gjennomgang',
    'Dev paused': 'Utviklerpause',

    // Keyboard Shortcuts (all 12 SHORTCUT_META items + UI)
    'Keyboard Shortcuts': 'Tastatursnarveier',
    'Reset defaults': 'Tilbakestill standard',
    'Restore default keyboard shortcuts': 'Tilbakestill standard tastatursnarveier',
    'Press key…': 'Trykk tast…',
    'Off': 'Av',
    'Answering': 'Besvarelse',
    'Study tools': 'Studieverktøy',
    'Navigation': 'Navigasjon',
    'Session': 'Økt',
    'Reveal solution': 'Vis løsning',
    'Show the worked solution & rubric': 'Vis løsningsforslag og vurderingssjekkliste',
    'Check / Next question': 'Sjekk / Neste oppgave',
    'Check answer or jump to the next question': 'Sjekk svar eller hopp til neste oppgave',
    'Check answer or move to the next question': 'Sjekk svar eller gå til neste oppgave',
    'Show hint': 'Vis hint',
    'Reveal the next Socratic hint': 'Vis neste stegvise hint',
    'Toggle reference notes': 'Vis/skjul emnenotater',
    'Open or minimize Course Notes (preserves scroll)': 'Åpne eller minimer emnenotater (husker rulleposisjon)',
    'Toggle Adamlite tutor': 'Vis/skjul Adamlite-veileder',
    'Open or close the side AI tutor': 'Åpne eller lukk KI-veilederen på siden',
    'Got It (100%) & Next': 'Helt riktig (100 %) og neste',
    'Confirm written answer after reveal': 'Bekreft skriftlig svar etter visning',
    'Flag Revisit & Next': 'Flagg repetisjon og neste',
    'Queue written question for retry after reveal': 'Sett skriftlig oppgave i repetisjonskø etter visning',
    'Flag question': 'Flagg oppgave',
    'Toggle revisit / exam review flag': 'Slå av/på flagg for repetisjon eller gjennomgang',
    'Focus / Split view': 'Fokus- / Delt visning',
    'Switch between focused and split workspace': 'Bytt mellom fokusert og delt arbeidsflate',
    'Course explorer': 'Emneutforsker',
    'Toggle the course & exam explorer sidebar': 'Åpne eller lukk sidepanelet for emner og eksamener',
    'Pause / Resume timer': 'Pause / Fortsett klokke',
    'Pause or resume the active exercise timer': 'Sett på pause eller fortsett aktiv oppgaveklokke',
    'Start study break': 'Start studiepause',
    'Off by default to prevent accidental triggers': 'Av som standard for å unngå tilfeldige trykk',
    'Click to rebind shortcut': 'Klikk for å endre snarvei',
    'Disable this shortcut': 'Deaktiver denne snarveien',
    'Built-in:': 'Innebygd:',
    'pick MCQ ·': 'velg flervalg ·',
    'reveal/check ·': 'vis/sjekk ·',
    'prev/next': 'forrige/neste',

    // Adamlite AI Tutor & Side Chat
    'Explain this step': 'Forklar dette steget',
    'Why is my sign wrong?': 'Hvorfor er fortegnet feil?',
    'Show formula from notes': 'Vis formel fra notatene',
    'Explain simply': 'Forklar enkelt',
    'Walk me through': 'Gå gjennom steg for steg',
    'Check my work': 'Sjekk arbeidet mitt',
    'Quiz me': 'Test meg',
    'Quiz me (3 Qs)': 'Test meg (3 spm)',
    'Find relevant §': 'Finn relevant §',
    'Check my subsumsjon': 'Sjekk subsumsjonen min',
    'Juridisk metode outline': 'Oppsett for juridisk metode',
    'Syllabus overview': 'Pensumoversikt',
    'Chats': 'Samtaler',
    '← Chats': '← Samtaler',
    'Back to Chats': 'Tilbake til samtaler',
    'New chat': 'Ny samtale',
    'Previous chats': 'Tidligere samtaler',
    'Adamlite settings': 'Adamlite-innstillinger',
    'Study context': 'Studiekontekst',
    'Context': 'Kontekst',
    'General': 'Generelt',
    'Sign in to use Adamlite': 'Logg inn for å bruke Adamlite',
    'API key': 'API-nøkkel',
    'Copy': 'Kopier',
    'Copied': 'Kopiert',
    'Copy response': 'Kopier svar',
    'Delete chat': 'Slett samtale',
    'Untitled chat': 'Samtale uten tittel',
    'Clear': 'Tøm',
    'Close': 'Lukk',
    'Study Chat & Shared Tasks': 'Studiechat og delte oppgaver',
    'Community Chat': 'Fellesskapschat',
    'Community Chat opens on break': 'Fellesskapschat åpner i pausen',
    '← Inbox': '← Innboks',
    'Sign in free →': 'Logg inn gratis →',
    'Try again': 'Prøv igjen',
    'Disabled during blind exam': 'Deaktivert under blind eksamen',

    // Settings, Soundscapes, Modals & Auth
    'Account & Sync': 'Konto og synk',
    'Sign In or Create Profile': 'Logg inn eller opprett profil',
    'Use Face ID / Touch ID passkey, device code, or invite': 'Bruk Face ID / Touch ID-passnøkkel, enhetskode eller invitasjon',
    'Sign-in & Devices': 'Innlogging og enheter',
    'Passkeys, Google, recovery keys and device codes': 'Passnøkler, Google, gjenopprettingsnøkler og enhetskoder',
    'Manage': 'Administrer',
    'Cloud Progress Sync': 'Skysynk av fremgang',
    'Syncs your progress, study sets & schedule across devices': 'Synkroniserer fremgang, studiesett og studieplan på tvers av enheter',
    'Sync': 'Synk',
    'Keep local practice progress on this browser': 'Behold lokal øvingsfremgang i denne nettleseren',
    'School & Major': 'Skole og studieretning',
    'Appearance': 'Utseende',
    'Language': 'Språk',
    'App Language': 'App-språk',
    'Following system appearance': 'Følger systemutseende',
    'Following system language': 'Følger systemspråk',
    'System': 'System',
    'Light': 'Lys',
    'Dark': 'Mørk',
    'Invert PDFs in Dark Mode': 'Inverter PDF-er i mørk modus',
    'Turns white exam excerpts dark': 'Gjør hvite eksamensutdrag mørke',
    'Hide shortcuts and help': 'Skjul snarveier og hjelp',
    'Hide on-screen shortcut tips, optional question help, and guides': 'Skjul hurtigtasttips, valgfri oppgavehjelp og veiledninger',
    'Layout Presets': 'Visningsoppsett',
    'Layout presets': 'Visningsoppsett',
    'Customize visible metrics & difficulty labels': 'Tilpass synlige tall og nivåmerkelapper',
    'Standard': 'Standard',
    'Focus & Sound': 'Fokus og lyd',
    'Background Sound': 'Bakgrunnslyd',
    'Soundscape & Tone': 'Lydbilde og klang',
    'Choose noise profile, volume & ear warmth': 'Velg lydprofil, volum og varme',
    'Deep Brown': 'Dyp brun støy',
    'Speech Blocker': 'Talemaskering',
    'Warm Pink': 'Varm rosa støy',
    'Soft Rain': 'Mykt regn',
    'Cabin Hum': 'Kabinsus',
    'Brown + 40Hz': 'Brun støy + 40 Hz',
    'Off · Deep Brown': 'Av · Dyp brun støy',
    'Volume': 'Volum',
    'Tone (Ear Warmth)': 'Tone (varme)',
    'Auto-mute during 1:5 breaks': 'Demp automatisk i 1:5-pauser',
    'Auto-Pause Timer': 'Automatisk pause',
    'Pause automatically when you leave the tab or window': 'Sett automatisk på pause når du forlater fanen eller vinduet',
    'Tab': 'Fane',
    'Win': 'Vindu',
    'Auto-check worksheet boxes': 'Autosjekk regnearkfelt',
    'Verifies numeric boxes ~2s after typing or on Tab in Practice Mode (no spoilers)': 'Sjekker tallfelt ~2 s etter skriving eller ved Tab i øvingsmodus (uten fasit)',
    'Auto-reveal answers by par time': 'Vis fasit automatisk ved måltid',
    'Gradually shows final answers (no steps, zero penalty) as par elapses': 'Viser sluttsvar gradvis (uten utregning, uten trekk) når måltiden løper ut',
    'Include hidden solution on page copy': 'Ta med skjult fasit ved sidekopiering',
    'Appends official solution on Alt+A / Cmd+A copy in Practice Mode without showing it on screen': 'Legger ved offisiell fasit ved Alt+A / Cmd+A i øvingsmodus uten å vise den på skjermen',
    'Adaptive spaced-retry guard': 'Tilpasset repetisjonssperre',
    'Adapts retry cooldowns to your exam date (long-term mastery → crunch compression). Turn off for instant Fix retries with no popups': 'Tilpasser ventetid før nytt forsøk etter eksamensdato. Slå av for umiddelbare forsøk uten varsler',
    'Fullscreen Mode': 'Fullskjermmodus',
    'Hide browser tabs & chrome while studying': 'Skjul nettleserfaner og verktøylinjer mens du studerer',
    'Open Current Question in Obsidian': 'Åpne aktiv oppgave i Obsidian',
    'Jump directly to the linked vault section': 'Hopp rett til koblet seksjon i hvelvet',
    'Adamlite & Integrations': 'Adamlite og integrasjoner',
    'Built-in AI study tutor & chat history': 'Innebygd KI-veileder og samtalehistorikk',
    'Show top-right quick-sync pill when a school tab is ready': 'Vis hurtigsynk-knapp øverst til høyre når en skolefane er klar',
    'Course Admin & PDF Links': 'Emneadmin og PDF-lenker',
    'Link local PDF pages to exercises': 'Koble lokale PDF-sider til oppgaver',
    'Pull updated slides, handouts & PDFs': 'Hent oppdaterte lysbilder, notater og PDF-er',
    'Sync Ed Discussion': 'Synk Ed Discussion',
    'Archive Q&A threads for offline search': 'Arkiver spørsmål og svar for lokalt søk',
    'Add Books & Course Files': 'Legg til bøker og emnefiler',
    'Import local PDFs, EPUBs or slides': 'Importer lokale PDF-er, EPUB-er eller lysbilder',
    'Canvas · TimeEdit · Ed Sync': 'Canvas · TimeEdit · Ed-synk',
    '1-click Chrome extension for Canvas, TimeEdit/TP & Ed': '1-klikks Chrome-utvidelse for Canvas, TimeEdit/TP og Ed',
    'Canvas Browser Sync': 'Canvas nettlesersynk',
    'Update courses and deadlines from Canvas': 'Oppdater emner og frister fra Canvas',
    'Sync Calendar': 'Synk kalender',
    'Refresh upcoming study blocks & lectures': 'Oppdater kommende studieøkter og forelesninger',
    'Canvas-Archive Folder': 'Canvas-arkivmappe',
    'Set local archive path': 'Velg lokal arkivsti',
    'Install as Desktop App': 'Installer som skrivebordsapp',
    '1-click app window · auto-updates from studyos.no': '1-klikks appvindu · oppdateres automatisk fra studyos.no',
    'Install': 'Installer',
    'Desktop App Setup': 'Oppsett av skrivebordsapp',
    'Local companion for Focus Shield, Obsidian & MCP': 'Lokal app for Focus Shield, Obsidian og MCP',
    'Data & Backup': 'Data og sikkerhetskopi',
    'Dev Mode': 'Utviklermodus',
    'Test exercises with real timers and progress paused': 'Test oppgaver med ekte klokker og fremgang satt på pause',
    'Private PDF Archive': 'Privat PDF-arkiv',
    'Open the encrypted archive with its key': 'Åpne det krypterte arkivet med nøkkelen din',
    'Locked': 'Låst',
    'Offline Copy': 'Frakoblet kopi',
    'Save notes & questions to this browser': 'Lagre notater og oppgaver i denne nettleseren',
    'About': 'Om Study-OS',
    'Interactive Walkthrough': 'Interaktiv omvisning',
    '30s spotlight tour of Courses, Exams, Metrics & Leaderboard': '30s omvisning i Emner, Eksamener, Statistikk og Toppliste',
    'Study Playbook': 'Studieguide',
    'Focus blocks, habits & study guides': 'Fokusøkter, vaner og studieveiledninger',
    'Send Feedback': 'Send tilbakemelding',
    'Report a bug, suggest a feature, or request a course': 'Rapporter feil, foreslå funksjoner eller ønsk et emne',
    "What's New": 'Hva er nytt',
    'Release notes & changelog': 'Versjonsnotater og endringslogg',
    'MCP, JSON backup & Desktop setup': 'MCP, JSON-sikkerhetskopi og skrivebordsoppsett',
    'Desktop MCP Live Share': 'Desktop MCP live-deling',
    'For Antigravity, Codex & Claude Desktop users': 'For brukere av Antigravity, Codex og Claude Desktop',
    'MCP Setup Guide': 'MCP-oppsettsguide',
    'Connect Antigravity, Codex or Claude Desktop': 'Koble til Antigravity, Codex eller Claude Desktop',
    'Export Backup': 'Eksporter sikkerhetskopi',
    'Download progress & schedule file': 'Last ned fil med fremgang og studieplan',
    'Import Backup': 'Importer sikkerhetskopi',
    'Restore or merge a saved backup file': 'Gjenopprett eller flett en lagret sikkerhetskopi',
    'No matching settings.': 'Ingen treff i innstillinger.',
    'Continue with Google': 'Fortsett med Google',
    'Continue with Microsoft': 'Fortsett med Microsoft',
    'Continue with GitHub': 'Fortsett med GitHub',
    'Create account with a class code': 'Opprett konto med klassekode',
    'Start studying': 'Start øving',
    'Start studying →': 'Start øving →',
    'Save profile': 'Lagre profil',
    'Profile': 'Profil',
    'Cancel': 'Avbryt',
    'Save': 'Lagre',
    'Delete': 'Slett',
    'Close (Esc)': 'Lukk (Esc)',
    'Close PDF': 'Lukk PDF',
    'Unlock course PDFs': 'Lås opp emne-PDF-er',
    'Unlock PDFs': 'Lås opp PDF-er',
    'Remember on this browser': 'Husk i denne nettleseren',
    'Hide': 'Skjul',
    'Show': 'Vis',

    // Check-In Modal & Break Modal
    '5-Second Al Telemetry Check-In': '5-sekunders øktsjekk',
    'Log session context (optional, 3 taps)': 'Logg kontekst for økten (valgfritt, 3 trykk)',
    'Correlates state with UPI and pace wins': 'Kobler dagsform med fremgang og tempo',
    '1 · Scattered': '1 · Urolig',
    '3 · Solid': '3 · Stabil',
    '5 · Deep Flow': '5 · Dyp flyt',
    '1 · Drained': '1 · Sliten',
    '3 · Normal': '3 · Normal',
    '5 · Sharp': '5 · Skarp',
    '1 · Zero Friction': '1 · Ingen friksjon',
    '2 · Easy': '2 · Lett',
    '3 · Moderate': '3 · Moderat',
    '4 · Procrastinated': '4 · Utsatt',
    '5 · Heavy Drag': '5 · Tung start',
    'Quick Context Tags': 'Hurtigmerker',
    'BI Library': 'BI-biblioteket',
    'Flow State': 'Flytsone',
    'Low Sleep': 'Lite søvn',
    'Phone Distraction': 'Mobildistraksjon',
    'Concept Gap': 'Kunnskapshull',
    'Post-Gym': 'Etter trening',
    'Save Without Check-In': 'Lagre uten innsjekk',
    'Save Session & Update Dashboard': 'Lagre økt og oppdater oversikt',
    'Study break': 'Studiepause',
    'Start next 75 min': 'Start neste 75 min',
    '+1 min': '+1 min',
    '+5 min': '+5 min',
    'Open Community': 'Åpne fellesskap',
    'End session': 'Avslutt økt',
    'Save and apply': 'Lagre og bruk',
    'Copy code': 'Kopier kode',
    'Load code': 'Last kode',

    // Community, Auth, Metrics, Official Grades, Journal, Rooms, Duels, Study Sets, Pensum
    'Welcome to Study-OS': 'Velkommen til Study-OS',
    'Desktop Edition · Local + Cloud': 'Desktop-utgave · Lokal + Sky',
    'Continue with studyos.no →': 'Fortsett med studyos.no →',
    'Enter 6-character device code or key': 'Skriv inn 6-tegns enhetskode eller nøkkel',
    'Connect Study-OS Desktop': 'Koble til Study-OS Desktop',
    'Approve Desktop Sign-In': 'Godkjenn Desktop-innlogging',
    'Manage on studyos.no ↗': 'Administrer på studyos.no ↗',
    'Open studyos.no ↗': 'Åpne studyos.no ↗',
    'Create account': 'Opprett konto',
    'Play voice': 'Spill stemme',
    'Play Gemini 4 Voice': 'Spill Gemini 4-stemme',
    'Cinema walkthrough & Gemini 4 voice (press O for Reference, Exams, AI & Sync)': 'Kino-omvisning med Gemini 4-stemme (trykk O for Referanse, Eksamen, KI & Synk)',
    'Auto-play': 'Auto-spill',
    'Community privacy & rules': 'Personvern og regler i fellesskapet',
    'Class code': 'Klassekode',
    'Device code': 'Enhetskode',
    'Preview first': 'Forhåndsvis først',
    '← Back': '← Tilbake',
    'Pick a study nickname': 'Velg et kallenavn',
    'Nickname': 'Kallenavn',
    'Class access code': 'Klassekode',
    'Continue →': 'Fortsett →',
    'Where do you study?': 'Hvor studerer du?',
    'More options (language & passkey)': 'Flere valg (språk og passnøkkel)',
    'Create free account →': 'Opprett gratis konto →',
    'Skip details & start studying': 'Hopp over og start øving',
    'Finish your profile': 'Fullfør profilen din',
    'More options (language)': 'Flere valg (språk)',
    'Recovery / key': 'Gjenoppretting / nøkkel',
    '6-character device code': '6-tegns enhetskode',
    'Link this device': 'Koble til denne enheten',
    'Recovery or profile key': 'Gjenopprettings- eller profilnøkkel',
    'Sign in with key': 'Logg inn med nøkkel',
    '+ Add Passkey': '+ Legg til passnøkkel',
    'Generate 5-min device code': 'Lag 5-min enhetskode',
    'Generate recovery key': 'Lag gjenopprettingsnøkkel',
    'Copy key': 'Kopier nøkkel',
    'Connected Sign-In Accounts': 'Tilkoblede innloggingskontoer',
    'Remove': 'Fjern',
    'Revoke': 'Tilbakekall',
    'Change': 'Endre',

    'Metrics & Telemetry': 'Statistikk og telemetri',
    'Export Telemetry JSON': 'Eksporter JSON',
    'Export CSV': 'Eksporter CSV',
    'Productivity & Efficiency Overview': 'Oversikt over produktivitet og effektivitet',
    '12-Week Oslo Consistency Heatmap': '12-ukers aktivitetskart (Oslo)',
    'Memory Retention & 14-Day Forecast': 'Hukommelse og 14-dagers prognose',
    'Peak Performance by Oslo Hour': 'Toppytelse per time (Oslo)',
    'Topic Hours Worked vs AI-Par Exam Target': 'Arbeidstimer per tema mot eksamensmål',
    'Study Hours vs Focus %': 'Studietimer mot fokus %',
    'Weighted Output vs AI-Par Pace': 'Vektet utbytte mot måltid',
    'Study Hours vs UPI Score': 'Studietimer mot UPI-score',
    'Active Work vs Screen Time': 'Aktivt arbeid mot skjermtid',
    'Hours Worked Breakdown': 'Fordeling av arbeidstimer',
    'Closed-Book Independence & Exam Aid Reliance': 'Selvstendighet uten hjelpemidler',
    'Performance by Course': 'Ytelse per emne',
    'Drill closed-book →': 'Øv uten hjelpemidler →',
    'Daily': 'Daglig',
    'Weekly': 'Ukentlig',
    'Monthly': 'Månedlig',
    'Lacking': 'Trenger mer øving',
    'Syllabus': 'Pensum',
    'Most worked': 'Mest jobbet med',
    'Beat AI': 'Slo måltid',
    'Time': 'Tid',

    'Official Exam Grades & Cohort Standing': 'Offisielle eksamenskarakterer og plassering',
    '+ Log any course': '+ Logg valgfritt emne',
    'Log grade →': 'Logg karakter →',
    'Pass/Fail': 'Bestått / Ikke bestått',
    'Skip': 'Hopp over',
    'Remove local record': 'Fjern lokal registrering',

    'Evening Debrief': 'Kveldsoppsummering',
    'Save Encrypted': 'Lagre kryptert',
    'Stop & Transcribe': 'Stopp og transkriber',
    'Retry mic': 'Prøv mikrofon igjen',
    'Transcribe': 'Transkriber',
    'Lock': 'Lås',
    'Export .md': 'Eksporter .md',

    'Study Together & BI Duels': 'Studer sammen og BI-dueller',
    'Start Study Together →': 'Start fellesøkt →',
    'Live Lobby': 'Aktiv lobby',
    'Refresh': 'Oppdater',
    'Join': 'Bli med',
    'Rated BI Duel Elo Leaderboard (Beta)': 'Rangert BI-duell Elo-toppliste (Beta)',
    'All sets & topics': 'Alle sett og temaer',
    'Select shown': 'Velg viste',
    'Copy invite link': 'Kopier invitasjonslenke',
    'Post to Global Chat': 'Del i felleschat',
    'Start round →': 'Start runde →',
    'Submit (Enter) →': 'Lever (Enter) →',
    'Finish early': 'Avslutt tidlig',
    'Lock in & finish': 'Lås svar og fullfør',
    'Your locked-in run': 'Din låste runde',
    'Copy 24h Link': 'Kopier 24t-lenke',
    'Keep Studying →': 'Fortsett å studere →',
    'Answer review': 'Svaroversikt',
    'Back to Community': 'Tilbake til fellesskap',
    'Post to Chat': 'Send til chat',
    'Start quiet sync': 'Start stille økt',
    'Open →': 'Åpne →',
    'Sync my current set to pod': 'Synk mitt sett til gruppen',
    'Pick exercises / Pod view →': 'Velg oppgaver / Gruppevisning →',
    'Leave pod': 'Forlat gruppe',
    'Study room': 'Studierom',
    'Study Together': 'Studer sammen',
    'Proceed to Duel →': 'Gå til duell →',
    'Not now': 'Ikke nå',
    'Decline': 'Avslå',
    'Proceed →': 'Fortsett →',
    'Choose opponent': 'Velg motstander',
    'Short note': 'Kort melding',
    'Start Duel →': 'Start duell →',
    'View Your Run': 'Se runden din',
    'View Review': 'Se gjennomgang',

    'Study Set Studio': 'Studiesett-studio',
    'Practice Mode': 'Øvingsmodus',
    'Start Practicing Now →': 'Start øving nå →',
    'Copy Share Link': 'Kopier delelenke',
    'Create Another': 'Lag et nytt',
    'Past Exam PDF': 'Tidligere eksamens-PDF',
    'Quick Cards': 'Hurtigkort',
    'Paper title': 'Tittel på settet',
    'School': 'Skole',
    'Timer (minutes)': 'Tid (minutter)',
    'Simulation mode': 'Simuleringsmodus',
    'Save Local Playlist': 'Lagre lokal spilleliste',
    'Use Your Own AI →': 'Bruk din egen KI →',
    'Course or topic title': 'Emne- eller tematittel',
    'Syllabus / Canvas modules': 'Pensum / Canvas-moduler',
    'Lecture notes or syllabus text': 'Forelesningsnotater eller pensumtekst',
    'Questions': 'Oppgaver',
    '6 questions': '6 oppgaver',
    '8 questions': '8 oppgaver',
    '12 questions': '12 oppgaver',
    'Format': 'Format',
    'Mixed MCQ + Written': 'Blandet flervalg + skriftlig',
    'MCQ only': 'Kun flervalg',
    'Written / Calc': 'Skriftlig / Regning',
    'Auto-match': 'Tilpass automatisk',
    'Check print NOK price': 'Sjekk bokpris i NOK',
    'Check live NOK price (Norli & ARK)': 'Sjekk pris i NOK (Norli og ARK)',
    'Check NOK': 'Sjekk NOK',

    // Worker & API Error Messages
    'Invalid request URL.': 'Ugyldig forespørsels-URL.',
    'Origin not allowed.': 'Kilde ikke tillatt.',
    'Method not allowed.': 'Metoden er ikke tillatt.',
    'Request too large.': 'Forespørselen er for stor.',
    'Invalid request.': 'Ugyldig forespørsel.',
    'Invalid leaderboard page.': 'Ugyldig side i topplisten.',
    'Invalid nickname.': 'Ugyldig kallenavn.',
    'Member not found.': 'Fant ikke medlemmet.',
    'Choose a nickname of 2–24 letters, numbers or spaces.': 'Velg et kallenavn på 2–24 bokstaver, tall eller mellomrom.',
    'That nickname is taken.': 'Det kallenavnet er allerede i bruk.',
    'That access code is no longer available.': 'Den tilgangskoden er ikke lenger tilgjengelig.',
    'Enter your profile key.': 'Skriv inn profilnøkkelen din.',
    'That profile key is invalid.': 'Profilnøkkelen er ugyldig.',
    'That access code has reached its usage limit.': 'Tilgangskoden har nådd bruksgrensen.',
    'Specify a member.': 'Velg et medlem.',
    'Invalid member ID.': 'Ugyldig medlems-ID.',
    'Choose a classmate and a valid Study-OS playlist link.': 'Velg en medstudent og en gyldig Study-OS-lenke.',
    'Classmate not found.': 'Fant ikke medstudenten.',
    'Could not send right now (rate limit or blocked).': 'Kunne ikke sende akkurat nå (grense nådd eller blokkert).',
    'Invalid share action.': 'Ugyldig delingshandling.',
    'Community opens on breaks or from 18:00 to 22:30 Oslo time, outside active study rooms.': 'Fellesskapet åpner i pauser eller fra kl. 18:00 til 22:30 (Oslo-tid), utenom aktive studierom.',
    'Enter a valid email address for monthly Study-OS digests.': 'Skriv inn en gyldig e-postadresse for månedlig Study-OS-oppsummering.',
    'Choose a preset avatar or upload a small PNG, JPEG, or WebP image.': 'Velg en standardavatar eller last opp et lite PNG-, JPEG- eller WebP-bilde.',
    'Invalid bio.': 'Ugyldig biografi.',
    'Keep your bio to 140 characters or fewer.': 'Hold biografien på 140 tegn eller færre.',
    'Invalid timer state.': 'Ugyldig klokketilstand.',
    'Write a message of up to 1,500 characters.': 'Skriv en melding på opptil 1 500 tegn.',
    'Could not send right now.': 'Kunne ikke sende akkurat nå.',
    'Invalid set.': 'Ugyldig studiesett.',
    'That set is unavailable.': 'Det studiesettet er ikke tilgjengelig.',
    'Use a title and 1–25 study questions (or 1–30 Q&A cards).': 'Bruk en tittel og 1–25 studieoppgaver (eller 1–30 spørsmål/svar-kort).',
    'Remove an existing set before sharing another.': 'Fjern et eksisterende sett før du deler et nytt.',
    'Invalid study totals.': 'Ugyldige studietall.',
    'Choose a recipient and write a message of up to 1,500 characters.': 'Velg en mottaker og skriv en melding på opptil 1 500 tegn.',
    'Invalid profile.': 'Ugyldig profil.',
    'Confirm that you want to delete your profile.': 'Bekreft at du vil slette profilen din.',
    'Unknown action.': 'Ukjent handling.',
    'Internal server error.': 'Intern serverfeil.',
    'Could not reach Adamlite right now.': 'Kunne ikke nå Adamlite akkurat nå.',

    // Placeholders & Input Prompts
    'Search Ed posts & replies…': 'Søk i Ed-innlegg og svar…',
    'Filter courses, notes, tools…': 'Filtrer emner, notater, verktøy…',
    'Jump to a course, note, exam, or setting…': 'Hopp til emne, notat, eksamen eller innstilling…',
    'Search concepts, formulas, question IDs…': 'Søk etter begreper, formler eller oppgave-ID…',
    'Search headings and text…': 'Søk i overskrifter og tekst…',
    'Search chapters & subchapters…': 'Søk i kapitler og delkapitler…',
    'Search text in this PDF…': 'Søk i teksten i denne PDF-en…',
    'Search in PDF': 'Søk i PDF',
    'Enter number': 'Skriv inn tall',
    'Type your final expression, numbers, or steps here…': 'Skriv svaret, tallene eller utregningen din her…',
    'Optional quick numbers or notes…': 'Valgfrie tall eller notater…',
    'Search settings': 'Søk i innstillinger',
    'Search settings…': 'Søk i innstillinger…',
    'Ask Adamlite…': 'Spør Adamlite…',
    'Ask Adamlite anything…': 'Spør Adamlite om hva som helst…',
  });

  /** Dynamic template translations (English -> Norwegian Bokmål) */
  const NB_PATTERNS = [
    [/^Question (\d+) of (\d+)$/, 'Oppgave $1 av $2'],
    [/^Show (\d+) more \((\d+) left\)$/, 'Vis $1 til ($2 igjen)'],
    [/^View all \((\d+)\)$/, 'Vis alle ($1)'],
    [/^(\d+) posts?$/, '$1 innlegg'],
    [/^Synced (.+)$/, 'Synket $1'],
    [/^Checked (\d+)m ago$/, 'Sjekket for $1 min siden'],
    [/^Checked (\d+)h ago$/, 'Sjekket for $1 t siden'],
    [/^Checked (\d+)d ago$/, 'Sjekket for $1 d siden'],
    [/^Verify in (.+)$/, 'Bekreft i $1'],
    [/^(\d+)d left$/, '$1 d igjen'],
    [/^All \((\d+)\)$/, 'Alle ($1)'],
    [/^Not Completed \((\d+)\)$/, 'Ikke fullført ($1)'],
    [/^Completed \((\d+)\)$/, 'Fullført ($1)'],
    [/^Needs A \((\d+)\)$/, 'Mangler A ($1)'],
    [/^A-Grades \((\d+)\)$/, 'A-karakterer ($1)'],
    [/^Needed \((\d+)\)$/, 'Relevant ($1)'],
    [/^OFFICIAL BI PAST EXAMS \((\d+)\)$/i, 'TIDLIGERE BI-EKSAMENER ($1)'],
    [/^Active Schedule & Study Debt \((\d+) shown\)$/, 'Aktiv studieplan og etterslep ($1 vist)'],
    [/^(\d+) done$/, '$1 fullført'],
    [/^Next exam · (.+?) in (.+)$/, 'Neste eksamen · $1 om $2'],
    [/^(\d+) active subjects · ([\d,]+) practice questions · (\d+) formula sheets · WISEflow mocks & Canvas sync$/, '$1 aktive emner · $2 øvingsoppgaver · $3 formelark · WISEflow-prøver og Canvas-synk'],
    [/^Exam Qs \((\d+)%\)$/, 'Eksamensoppg. ($1%)'],
    [/^(\d+) words?$/, '$1 ord'],
    [/^· target ~(\d+)[–-](\d+)w$/, '· mål ~$1–$2 ord'],
    [/^target ~(\d+)[–-](\d+)w$/, 'mål ~$1–$2 ord'],
    [/^(\d+)\s*\/\s*(\d+) checked$/, '$1/$2 avkrysset'],
    [/^(\d+) \/ (\d+) answered$/, '$1 / $2 besvart'],
    [/^Original BI sheet \((\d+) pages\)$/, 'Originalt BI-eksamensark ($1 sider)'],
    [/^Grade written answers with your AI \((\d+)\)$/, 'Vurder skriftlige svar med KI ($1)'],
    [/^Hint (\d+)\/(\d+)$/, 'Hint $1/$2'],
    [/^✓ Got It & Next →$/, '✓ Riktig og neste →'],
    [/^✓ Got It & Finish$/, '✓ Riktig og fullfør'],
    [/^✓ Got It Right \(100%\) & Next →$/, '✓ Helt riktig (100 %) og neste →'],
    [/^✓ Got It Right \(100%\) & Finish$/, '✓ Helt riktig (100 %) og fullfør'],
    [/^Revisit & Next →$/, 'Repeter og neste →'],
    [/^Revisit & Finish$/, 'Repeter og fullfør'],
    [/^Log Checked & Next →$/, 'Lagre avkryssede og neste →'],
    [/^Log Checked & Finish$/, 'Lagre avkryssede og fullfør'],
    [/^Break \((\d+m)\)$/, 'Pause ($1)'],
    [/^TimeEdit synced · (\d+) class(?:es)?$/, 'TimeEdit synket · $1 økt(er)'],
    [/^(\d+) repl(?:y|ies) ▾$/, '$1 svar ▾'],
    [/^Hide repl(?:y|ies) ▴$/, 'Skjul svar ▴'],
    [/^Staff answer \((\d+)\) ▾$/, 'Fagstabsvar ($1) ▾'],
    [/^Previous chats \((\d+)\)$/, 'Tidligere samtaler ($1)'],
    [/^Ready on (.+)$/, 'Klar for $1'],
    [/^0\.5× Light$/, '0,5× Lett'],
    [/^1\.0× Balanced$/, '1,0× Balansert'],
    [/^1\.5× High Priority$/, '1,5× Høy prioritet'],
    [/^2\.0× Exam Sprint$/, '2,0× Eksamensspurt'],
    [/^You can change your nickname once every 30 days\. Next change available on (.+)\.$/, 'Du kan endre kallenavn én gang hver 30. dag. Neste endring er mulig $1.'],
  ];

  /** Explicit Norwegian Bokmål -> English mappings for ambiguous keys & Norwegian-native pages */
  const EN_EXACT_OVERRIDES = {
    // Disambiguate NB values shared by multiple EN keys
    'Start øving': 'Start practicing',
    'Start øving →': 'Start practicing →',
    'Lag studiesett': 'Create study set',
    'Ikke startet': 'Not started',
    'Fullført': 'Done',
    'Pause': 'Paused',
    'Sjekk svar': 'Check Answer',
    'Logg ut': 'Sign out',
    'Lukk': 'Close',
    'Lagre': 'Save',
    'Avbryt': 'Cancel',
    'Rapporter feil': 'Report Issue',
    'Måltid nådd': 'Target reached',
    'Visningsoppsett': 'Layout Presets',
    'Mine studiesett': 'My Study Sets',
    'Emnenotater': 'Course Notes',
    'Klassekode': 'Class code',
    'Søk i innstillinger': 'Search settings',
    'Søk i innstillinger…': 'Search settings…',
    'Spør Adamlite…': 'Ask Adamlite…',
    'Skjul': 'Hide',
    'Vis': 'Show',
    'Middels': 'Medium',
    'Hjem': 'Home',
    'Notater': 'Notes',
    'Eksamener': 'Exams',
    'Emner': 'Courses',
    'Timeplan': 'Schedule',
    'Statistikk': 'Metrics',
    'Fellesskap': 'Community',
    'Innstillinger': 'Settings',
    'Logg inn': 'Sign in',
    'Norsk': 'Norwegian',

    // Norwegian-native SEO / Public Pages (emnebase.html, tidligere-eksamener.html, norsk.html)
    '← Åpne Study-OS': '← Open Study-OS',
    'Åpne i Study-OS →': 'Open in Study-OS →',
    'Start øving i Study-OS →': 'Start practicing in Study-OS →',
    'Norsk guide': 'Norwegian Guide',
    'Karaktersnitt': 'GPA Calculator',
    'Karaktersnitt Kalkulator': 'GPA Calculator',
    'Universiteter': 'Universities',
    'Emnebase, karakterstatistikk og pensum': 'Course Database, Grade Stats & Syllabus',
    'Søk emnekode, emnenavn eller bok (trykk / for å søke)…': 'Search course code, title or book (press / to search)…',
    'Søk etter emnekode, emnenavn eller bok': 'Search for course code, course name or book',
    'Tøm søk': 'Clear search',
    'Kopier lenke': 'Copy link',
    'Kopier lenke til gjeldende filter og søk': 'Copy link to current filter and search',
    'Vis flere emner': 'Show more courses',
    'Ofte stilte spørsmål om karakterstatistikk og pensum': 'Frequently asked questions about grade statistics and syllabi',
    'Gratis eksamensøving, Canvas-synk & WISEflow for norske studenter': 'Free exam prep, Canvas sync & WISEflow for Norwegian students',
    'Velg universitet (UiA, NTNU, UiO, NHH…)': 'Choose university (UiA, NTNU, UiO, NHH…)',
    'BI-emner og felles norske økonomi- og realfag': 'BI courses and common Norwegian business & STEM subjects',
    'Velg ditt universitet eller høyskole i Norge': 'Choose your university or college in Norway',
    'Tidligere eksamener': 'Past Exams',
    'Tidligere eksamener og løsningsforslag': 'Past Exams & Worked Solutions',
    'Alle læresteder': 'All institutions',
    'Alle universiteter og høyskoler': 'All universities & colleges',
    'Sorter etter': 'Sort by',
    'Mest populære': 'Most popular',
    'Høyest strykprosent': 'Highest fail rate',
    'Lavest strykprosent': 'Lowest fail rate',
    'Høyest snittkarakter': 'Highest average grade',
    'Flest kandidater': 'Most candidates',
    'Kun emner med pensum': 'Courses with syllabus only',
    'Kun emner med øvingsoppgaver': 'Courses with practice questions only',
    'Snittkarakter': 'Average grade',
    'Strykprosent': 'Fail rate',
    'Kandidater': 'Candidates',
    'Studiepoeng': 'ECTS credits',
    'Karakterfordeling': 'Grade distribution',
    'Pensumbøker': 'Textbooks & Syllabus',
    'Personvern': 'Privacy',
    'Vilkår': 'Terms',
    'Kilde:': 'Source:',
    'Hopp til hovedinnhold': 'Skip to main content',
  };

  /** Build reverse English dictionary automatically from unambiguous NB_EXACT entries + overrides */
  const EN_EXACT = (() => {
    const counts = new Map();
    const pairs = [];
    for (const [enKey, nbVal] of Object.entries(NB_EXACT)) {
      const nbNorm = normalizeLookup(nbVal);
      if (!nbNorm || nbNorm === enKey) continue;
      counts.set(nbNorm, (counts.get(nbNorm) || 0) + 1);
      pairs.push([nbNorm, enKey]);
    }
    const rev = {};
    for (const [nbNorm, enKey] of pairs) {
      if (counts.get(nbNorm) === 1 && !(nbNorm in rev)) {
        rev[nbNorm] = enKey;
      }
    }
    for (const [nbKey, enVal] of Object.entries(EN_EXACT_OVERRIDES)) {
      const nbNorm = normalizeLookup(nbKey);
      if (nbNorm) rev[nbNorm] = enVal;
    }
    return Object.freeze(rev);
  })();

  /** Dynamic template translations (Norwegian Bokmål -> English) */
  const EN_PATTERNS = [
    [/^Oppgave (\d+) av (\d+)$/, 'Question $1 of $2'],
    [/^Vis (\d+) til \((\d+) igjen\)$/, 'Show $1 more ($2 left)'],
    [/^Vis alle \((\d+)\)$/, 'View all ($1)'],
    [/^(\d+) innlegg$/, '$1 posts'],
    [/^Synket (.+)$/, 'Synced $1'],
    [/^Sjekket for (\d+) min siden$/, 'Checked $1m ago'],
    [/^Sjekket for (\d+) t siden$/, 'Checked $1h ago'],
    [/^Sjekket for (\d+) d siden$/, 'Checked $1d ago'],
    [/^Bekreft i (.+)$/, 'Verify in $1'],
    [/^(\d+) d igjen$/, '$1d left'],
    [/^Alle \((\d+)\)$/, 'All ($1)'],
    [/^Ikke fullført \((\d+)\)$/, 'Not Completed ($1)'],
    [/^Fullført \((\d+)\)$/, 'Completed ($1)'],
    [/^Mangler A \((\d+)\)$/, 'Needs A ($1)'],
    [/^A-karakterer \((\d+)\)$/, 'A-Grades ($1)'],
    [/^Relevant \((\d+)\)$/, 'Needed ($1)'],
    [/^TIDLIGERE BI-EKSAMENER \((\d+)\)$/i, 'OFFICIAL BI PAST EXAMS ($1)'],
    [/^(\d+) fullført$/, '$1 done'],
    [/^Neste eksamen · (.+?) om (.+)$/, 'Next exam · $1 in $2'],
    [/^(\d+) ord$/, '$1 words'],
    [/^· mål ~(\d+)[–-](\d+) ord$/, '· target ~$1–$2w'],
    [/^mål ~(\d+)[–-](\d+) ord$/, 'target ~$1–$2w'],
    [/^(\d+)\s*\/\s*(\d+) avkrysset$/, '$1/$2 checked'],
    [/^(\d+) \/ (\d+) besvart$/, '$1 / $2 answered'],
    [/^Originalt BI-eksamensark \((\d+) sider\)$/, 'Original BI sheet ($1 pages)'],
    [/^Vurder skriftlige svar med KI \((\d+)\)$/, 'Grade written answers with your AI ($1)'],
    [/^Pause \((\d+m)\)$/, 'Break ($1)'],
    [/^Tidligere samtaler \((\d+)\)$/, 'Previous chats ($1)'],
    [/^Klar for (.+)$/, 'Ready on $1'],
    [/^Stryk ([\d.,]+%)$/, 'Fail $1'],
    [/^([\d\s.,]+) kand\.$/, '$1 cand.'],
    [/^([\d.,]+) stp · (.+)$/, '$1 ECTS · $2'],
    [/^([\d.,]+) stp$/, '$1 ECTS'],
    [/^Viser (\d+) av (\d+) emner$/, 'Showing $1 of $2 courses'],
    [/^Du kan endre kallenavn én gang hver 30\. dag\. Neste endring er mulig (.+)\.$/, 'You can change your nickname once every 30 days. Next change available on $1.'],
  ];

  /** Map<Text, { orig: string, lastApplied: string }> */
  const origTextMap = new WeakMap();
  /** Map<Element, Record<string, { orig: string, lastApplied: string }>> */
  const origAttrMap = new WeakMap();

  function isBotUserAgent() {
    try {
      return BOT_UA_RE.test(navigator.userAgent || '');
    } catch {
      return false;
    }
  }

  function detectSystemLang() {
    try {
      const langs = Array.isArray(navigator.languages) && navigator.languages.length
        ? navigator.languages
        : [navigator.language || 'en'];
      for (const raw of langs) {
        const lower = String(raw || '').toLowerCase();
        if (lower.startsWith('nb') || lower.startsWith('nn') || lower === 'no' || lower.startsWith('no-')) {
          return 'nb';
        }
        if (lower.startsWith('en')) return 'en';
      }
    } catch {}
    return 'en';
  }

  function resolveEffectiveLang(curMode) {
    if (curMode === 'nb' || curMode === 'en') return curMode;
    if (isBotUserAgent()) return SOURCE_LANG;
    return detectSystemLang();
  }

  function readSavedMode() {
    try {
      const sp = new URLSearchParams(window.location.search);
      const q = normalizeMode(sp.get('lang'));
      if (q) {
        try { localStorage.setItem(STORAGE_KEY, q); } catch {}
        return q;
      }
      const saved = normalizeMode(localStorage.getItem(STORAGE_KEY));
      if (saved) return saved;
      for (const legacyKey of LEGACY_KEYS) {
        const leg = normalizeMode(localStorage.getItem(legacyKey));
        if (leg) {
          try { localStorage.setItem(STORAGE_KEY, leg); } catch {}
          return leg;
        }
      }
    } catch {}
    return 'auto';
  }

  let mode = readSavedMode();
  let effectiveLang = resolveEffectiveLang(mode);
  let observer = null;
  let rafScheduled = false;
  let pendingRoots = new Set();

  function translateString(raw, targetLang = effectiveLang) {
    if (!raw || typeof raw !== 'string') return raw;
    const trimmed = raw.trim();
    if (!trimmed) return raw;
    const key = normalizeLookup(trimmed);
    if (!key) return raw;
    const dict = targetLang === 'nb' ? NB_EXACT : EN_EXACT;
    const patterns = targetLang === 'nb' ? NB_PATTERNS : EN_PATTERNS;
    let out = dict[key];
    if (!out) {
      for (let i = 0; i < patterns.length; i += 1) {
        const [rx, repl] = patterns[i];
        if (rx.test(key)) {
          out = key.replace(rx, repl);
          break;
        }
      }
    }
    if (!out || out === key) return raw;
    const startIdx = raw.indexOf(trimmed);
    const lead = startIdx > 0 ? raw.slice(0, startIdx) : '';
    const trail = startIdx >= 0 ? raw.slice(startIdx + trimmed.length) : '';
    return `${lead}${out}${trail}`;
  }

  function shouldSkipElement(el) {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    try {
      if (el.closest(SKIP_SELECTOR)) return true;
    } catch {}
    return false;
  }

  function hasDeclarativeText(el) {
    return Boolean(el && el.nodeType === 1 && (el.hasAttribute('data-i18n-en') || el.hasAttribute('data-i18n-nb')));
  }

  function processDeclarativeElement(el, targetLang) {
    if (!el || el.nodeType !== 1) return;
    if (hasDeclarativeText(el)) {
      const attrName = targetLang === 'nb' ? 'data-i18n-nb' : 'data-i18n-en';
      if (el.hasAttribute(attrName)) {
        const val = el.getAttribute(attrName);
        if (el.textContent !== val) el.textContent = val;
      }
    }
    for (const attr of TRANSLATABLE_ATTRS) {
      const enAttr = `data-i18n-${attr}-en`;
      const nbAttr = `data-i18n-${attr}-nb`;
      if (el.hasAttribute(enAttr) || el.hasAttribute(nbAttr)) {
        const pick = targetLang === 'nb' ? nbAttr : enAttr;
        if (el.hasAttribute(pick)) {
          const val = el.getAttribute(pick);
          if (el.getAttribute(attr) !== val) el.setAttribute(attr, val);
        }
      }
    }
  }

  function processElementAttrs(el, targetLang) {
    if (shouldSkipElement(el)) return;
    processDeclarativeElement(el, targetLang);
    const shouldTranslate = targetLang !== SOURCE_LANG;
    let saved = origAttrMap.get(el);

    for (const attr of TRANSLATABLE_ATTRS) {
      if (el.hasAttribute(`data-i18n-${attr}-en`) || el.hasAttribute(`data-i18n-${attr}-nb`)) continue;
      if (!el.hasAttribute(attr)) {
        if (saved && attr in saved) delete saved[attr];
        continue;
      }
      const cur = el.getAttribute(attr);
      const entry = saved && saved[attr];

      if (shouldTranslate) {
        const base = entry && cur === entry.lastApplied ? entry.orig : cur;
        const translated = translateString(base, targetLang);
        if (translated !== base) {
          if (!saved) { saved = {}; origAttrMap.set(el, saved); }
          saved[attr] = { orig: base, lastApplied: translated };
          if (cur !== translated) el.setAttribute(attr, translated);
        } else if (entry && cur !== entry.lastApplied) {
          delete saved[attr];
        }
      } else if (entry) {
        if (cur === entry.lastApplied && cur !== entry.orig) {
          el.setAttribute(attr, entry.orig);
        }
        delete saved[attr];
      }
    }
  }

  function processTextNode(node, targetLang) {
    const parent = node.parentElement;
    if (!parent || shouldSkipElement(parent)) return;
    if (hasDeclarativeText(parent)) return;
    const cur = node.nodeValue;
    if (!cur || !cur.trim()) return;

    const shouldTranslate = targetLang !== SOURCE_LANG;
    const entry = origTextMap.get(node);

    if (shouldTranslate) {
      const base = entry && cur === entry.lastApplied ? entry.orig : cur;
      const translated = translateString(base, targetLang);
      if (translated !== base) {
        origTextMap.set(node, { orig: base, lastApplied: translated });
        if (cur !== translated) node.nodeValue = translated;
      } else if (entry && cur !== entry.lastApplied) {
        origTextMap.delete(node);
      }
    } else if (entry) {
      if (cur === entry.lastApplied && cur !== entry.orig) {
        node.nodeValue = entry.orig;
      }
      origTextMap.delete(node);
    }
  }

  function applyDom(root = document.body) {
    if (!root) return;
    if (root.nodeType === 1 && shouldSkipElement(root)) return;
    const targetLang = effectiveLang;
    if (root.nodeType === 1) processElementAttrs(root, targetLang);
    // Use FILTER_REJECT to prune entire .katex, .markdown-body, <code>, <pre>, <svg> subtrees in O(1)
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === 1) {
          if (SKIP_TAGS.has(node.tagName)) return NodeFilter.FILTER_REJECT;
          try {
            if (node.matches && node.matches(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
          } catch {}
          return NodeFilter.FILTER_ACCEPT;
        }
        return node.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });
    let n = walker.nextNode();
    while (n) {
      if (n.nodeType === 1) {
        processElementAttrs(n, targetLang);
      } else if (n.nodeType === 3) {
        processTextNode(n, targetLang);
      }
      n = walker.nextNode();
    }
    // Discard mutations caused synchronously by our own DOM updates
    if (observer && typeof observer.takeRecords === 'function') {
      try { observer.takeRecords(); } catch {}
    }
  }

  function flushPending() {
    rafScheduled = false;
    if (effectiveLang === SOURCE_LANG) {
      pendingRoots.clear();
      return;
    }
    const rawRoots = [...pendingRoots].filter((r) => r && r.isConnected);
    pendingRoots.clear();
    if (!rawRoots.length) return;
    // Deduplicate descendant roots already covered by an ancestor in the same batch
    const rootSet = new Set(rawRoots);
    const deduped = rawRoots.filter((r) => {
      let p = r.parentElement;
      while (p) {
        if (rootSet.has(p)) return false;
        p = p.parentElement;
      }
      return true;
    });
    for (const r of deduped) {
      applyDom(r);
    }
  }

  function scheduleRoot(node) {
    if (effectiveLang === SOURCE_LANG || !node) return;
    const target = node.nodeType === 1 ? node : node.parentElement;
    if (!target || shouldSkipElement(target)) return;
    pendingRoots.add(target);
    if (!rafScheduled) {
      rafScheduled = true;
      const raf = typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (fn) => setTimeout(fn, 0);
      raf(flushPending);
    }
  }

  function syncObserver() {
    if (effectiveLang !== SOURCE_LANG) {
      if (!observer && document.body && typeof MutationObserver === 'function') {
        observer = new MutationObserver((mutations) => {
          for (const m of mutations) {
            if (m.type === 'childList') {
              for (const added of m.addedNodes) scheduleRoot(added);
            } else if (m.type === 'characterData') {
              scheduleRoot(m.target);
            } else if (m.type === 'attributes') {
              scheduleRoot(m.target);
            }
          }
        });
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: TRANSLATABLE_ATTRS,
        });
      }
    } else if (observer) {
      observer.disconnect();
      observer = null;
      pendingRoots.clear();
    }
  }

  function syncControlsUi() {
    const html = document.documentElement;
    if (html) {
      html.lang = effectiveLang;
      html.dataset.uiLang = effectiveLang;
      html.dataset.uiLangMode = mode;
    }

    const hdrBtn = document.getElementById('hdr-lang-btn');
    if (hdrBtn) {
      hdrBtn.innerHTML = `<span class="${effectiveLang === 'nb' ? 'is-on' : ''}">NO</span><span class="lang-sep" aria-hidden="true"> / </span><span class="${effectiveLang === 'en' ? 'is-on' : ''}">EN</span>`;
      hdrBtn.setAttribute('aria-label', effectiveLang === 'nb' ? 'NO / EN — Bytt språk til engelsk' : 'NO / EN — Switch language to Norwegian');
      hdrBtn.title = effectiveLang === 'nb' ? 'Språk: Norsk (klikk for engelsk)' : 'Language: English (click for Norwegian)';
    }

    document.querySelectorAll('[data-i18n-toggle]').forEach((btn) => {
      if (btn.id === 'hdr-lang-btn') return;
      btn.innerHTML = `<span class="${effectiveLang === 'nb' ? 'is-on' : ''}">NO</span><span class="lang-sep" aria-hidden="true"> / </span><span class="${effectiveLang === 'en' ? 'is-on' : ''}">EN</span>`;
      btn.setAttribute('aria-label', effectiveLang === 'nb' ? 'NO / EN — Bytt språk til engelsk' : 'NO / EN — Switch language to Norwegian');
      btn.title = effectiveLang === 'nb' ? 'Språk: Norsk (klikk for engelsk)' : 'Language: English (click for Norwegian)';
    });

    document.querySelectorAll('[data-set-lang]').forEach((btn) => {
      const target = normalizeMode(btn.dataset.setLang);
      const active = target === effectiveLang;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const seg = document.getElementById('settings-lang-seg');
    if (seg) {
      seg.querySelectorAll('[data-lang-val]').forEach((btn) => {
        const active = btn.dataset.langVal === mode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }

    const sub = document.getElementById('settings-lang-sub');
    if (sub) {
      if (mode === 'auto') {
        sub.textContent = effectiveLang === 'nb'
          ? 'Følger systemspråk (Norsk)'
          : 'Following system language (English)';
      } else if (mode === 'nb') {
        sub.textContent = 'Norsk Bokmål';
      } else {
        sub.textContent = 'English';
      }
    }
  }

  function setMode(nextMode, persist = true) {
    const normalized = normalizeMode(nextMode) || 'auto';
    mode = normalized;
    effectiveLang = resolveEffectiveLang(mode);
    if (persist) {
      try { localStorage.setItem(STORAGE_KEY, mode); } catch {}
      try { window.StudyWebTelemetry?.track?.('feature_use', `lang:${effectiveLang}`); } catch {}
    }
    syncObserver();
    syncControlsUi();
    applyDom(document.body);
    try {
      window.dispatchEvent(new CustomEvent('studyos:langchange', { detail: { lang: effectiveLang, mode, sourceLang: SOURCE_LANG } }));
    } catch {}
  }

  function toggleLang() {
    setMode(effectiveLang === 'nb' ? 'en' : 'nb', true);
  }

  function t(en, nb) {
    if (effectiveLang === 'nb') return nb != null ? nb : translateString(en, 'nb');
    return en != null ? en : translateString(nb, 'en');
  }

  function translateNow(root = document.body) {
    applyDom(root);
  }

  function init() {
    syncControlsUi();
    syncObserver();
    if (effectiveLang !== SOURCE_LANG) applyDom(document.body);

    document.getElementById('hdr-lang-btn')?.addEventListener('click', toggleLang);
    document.querySelectorAll('[data-i18n-toggle]').forEach((btn) => {
      if (btn.id === 'hdr-lang-btn') return;
      btn.addEventListener('click', toggleLang);
    });
    document.getElementById('settings-lang-seg')?.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('[data-lang-val]');
      if (!btn) return;
      setMode(btn.dataset.langVal, true);
    });
    document.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('[data-set-lang]');
      if (!btn) return;
      const target = normalizeMode(btn.dataset.setLang);
      if (target && target !== effectiveLang) {
        setMode(target, true);
      } else if (target && mode !== target) {
        setMode(target, true);
      }
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
      init();
    }
  }

  return {
    getLang: () => effectiveLang,
    getMode: () => mode,
    getSourceLang: () => SOURCE_LANG,
    setLang: (lang) => setMode(lang, true),
    toggle: toggleLang,
    t,
    translateString,
    translateNow,
    applyDom,
  };
})();
