/**
 * Study-OS Bilingual UI Engine (Norwegian Bokmål `nb` & English `en`)
 * Zero dependencies. Auto-detects Norwegian system/browser locale (`nb`/`nn`/`no`),
 * supports explicit user override (`auto` | `nb` | `en`) & `?lang=no|en`, and
 * safely translates UI chrome without touching math, code, or course question content.
 */
window.StudyI18n = (() => {
  'use strict';

  const STORAGE_KEY = 'study-os-ui-lang-v1';
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'TEXTAREA', 'SVG', 'MATH', 'KBD', 'TEMPLATE']);
  const SKIP_SELECTOR = '.markdown-body, .katex, .katex-display, [data-no-i18n], .ed-feed-snippet, .ed-reply-body, .ai-msg-body';

  /** Exact trimmed UI string map (English -> Norwegian Bokmål) */
  const NB_EXACT = Object.freeze({
    // Top Navigation & Global Chrome
    'Home': 'Hjem',
    'Notes': 'Notater',
    'Exams': 'Eksamener',
    'Courses': 'Emner',
    'Schedule': 'Timeplan',
    'Metrics': 'Statistikk',
    'Community': 'Fellesskap',
    'Room': 'Rom',
    'Settings': 'Innstillinger',
    'Chat': 'Chat',
    'Sign in': 'Logg inn',
    'Sign out': 'Logg ut',
    'Start 75m': 'Start 75m',
    'Break tools': 'Pauseverktøy',
    'Resume Exam →': 'Fortsett eksamen →',
    'Skip to main content': 'Hopp til hovedinnhold',
    'EXPLORER': 'UTFORSKER',

    // Home Hub & Focus Controls
    'Study by subject': 'Studer etter emne',
    'STUDY-OS · FREE BI OSLO & NORWAY CANVAS WORKSPACE': 'STUDY-OS · GRATIS STUDIEPLATTFORM FOR BI OSLO OG NORGE',
    'Mock exams': 'Prøveeksamener',
    'Course notes': 'Emnenotater',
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
    'Explain this step': 'Forklar dette steget',
    'Why is my sign wrong?': 'Hvorfor er fortegnet feil?',
    'Show formula from notes': 'Vis formel fra notatene',
    'Open Formula Notes': 'Åpne formelnotater',
    'Open Built-In Formula Notes Instead': 'Åpne innebygde formelnotater i stedet',
    'Drop / Choose PDF': 'Slipp / velg PDF',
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
    'Active Courses': 'Aktive emner',
    'Your Courses': 'Dine emner',
    'Community Courses': 'Fellesskapsemner',
    'Community Synced Courses': 'Synkede fellesskapsemner',
    'Synced Courses': 'Synkede emner',
    'Next exam': 'Neste eksamen',
    'Next Exam': 'Neste eksamen',
    'Done': 'Fullført',
    'Revisit': 'Repeter',
    'In Progress': 'Pågår',
    'Uncomplete': 'Ikke startet',
    'Not started': 'Ikke startet',
    'New': 'Ny',
    'Practice': 'Øving',
    'Open course': 'Åpne emne',
    'Study Sets': 'Studiesett',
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
    'Quick Jump': 'Hurtigsøk',

    // Exams Hub
    'WISEflow & Past Exam Simulator · Target A (85%+)': 'WISEflow- og eksamenssimulator · Mål A (85%+)',
    'Mock exams and past papers': 'Prøveeksamener og tidligere eksamener',
    'Click any paper to play or resume. MCQs & FLOWmulti sheets are auto-graded; written, math & Python papers compute a live BI letter grade (A–F) from your verified rubric steps.': 'Klikk på en eksamen for å starte eller fortsette. Flervalg og FLOWmulti rettes automatisk; skriftlige, matte- og Python-oppgaver beregner karakter (A–F) fra sjekkpunktene dine.',
    'Past Exams Only': 'Kun tidligere eksamener',
    'BI past papers ↗': 'Tidligere BI-eksamener ↗',
    'Reference': 'Pensumnotat',
    '2026 Exam Recall & Solutions': '2026 Eksamensdugnad og fasit',
    'Full Past Exam': 'Hel tidligere eksamen',
    'No completed attempt yet': 'Ingen fullførte forsøk ennå',
    'Click any paper to sit or continue · real BI exam papers': 'Klikk på et sett for å starte eller fortsette · ekte tidligere eksamener',
    'EXAM MODE:': 'EKSAMENSMODUS:',
    'DELIVERY MODE:': 'EKSAMENSMODUS:',
    'Guided · Instant Check': 'Veiledet · Sjekk svar',
    'Strict Blind · 3h Sim': 'Streng blind · 3t sim',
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
    '0 Study Debt ✓': '0 etterslep ✓',
    'No study blocks yet — click Generate AI Plan (Hydrogen) or Instant Offline Plan above.': 'Ingen studieøkter ennå — klikk Lag KI-plan (Hydrogen) eller Rask lokal plan over.',
    'Set your weekly work hours and wake-up time, then generate a realistic 2-week plan around your synced classes — protecting 8h sleep and placing hard problems during peak morning focus.': 'Still inn arbeidstimer per uke og oppvåkningstid, og lag en realistisk 2-ukersplan rundt forelesningene dine — med 8t søvn beskyttet og de vanskeligste oppgavene når fokuset er på topp.',
    'Shifts, workouts or priorities': 'Vakter, trening eller prioriteringer',
    '(optional — used by Gemini 4 Hydrogen)': '(valgfritt — brukes av Gemini 4 Hydrogen)',
    'WHEN': 'NÅR',
    'COURSE': 'EMNE',
    'TOPIC & FOCUS': 'TEMA OG FOKUS',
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
    'Community': 'Fellesskap',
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

    // Exercise Runner
    'Check Answer': 'Sjekk svar',
    'Check Answers': 'Sjekk svar',
    'Check': 'Sjekk',
    'Reveal Solution': 'Vis løsning',
    'Solution': 'Løsning',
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
    'Report issue': 'Rapporter feil',
    'Screenshot': 'Skjermbilde',
    'Send': 'Send',
    'Again': 'Igjen',
    'Good': 'Bra',
    'Used AI': 'Brukte KI',
    'Used AI ✓': 'Brukte KI ✓',
    'Tablet / Phone QR': 'Nettbrett / Mobil QR',
    'Tablet QR': 'Nettbrett-QR',
    'Live Peek': 'Live-visning',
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
    'Log Score Only': 'Lagre poeng',
    'Update Score Only': 'Oppdater poeng',
    'Paper submitted': 'Besvarelse levert',
    'Two misses in a row': 'To feil på rad',
    'Take a break': 'Ta en pause',
    'Exam Priority': 'Eksamensprioritet',

    // Adamlite AI Tutor
    'Explain simply': 'Forklar enkelt',
    'Walk me through': 'Gå gjennom steg for steg',
    'Check my work': 'Sjekk arbeidet mitt',
    'Quiz me': 'Test meg',
    'New chat': 'Ny samtale',
    'Clear': 'Tøm',
    'Close': 'Lukk',

    // Settings & Auth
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
    'No matching settings.': 'Ingen treff i innstillinger.',
    'Continue with Google': 'Fortsett med Google',
    'Continue with Microsoft': 'Fortsett med Microsoft',
    'Continue with GitHub': 'Fortsett med GitHub',
    'Create account with a class code': 'Opprett konto med klassekode',
    'Start studying': 'Start øving',
    'Save profile': 'Lagre profil',
    'Profile': 'Profil',
    'Cancel': 'Avbryt',
    'Save': 'Lagre',
    'Delete': 'Slett',
    'Close (Esc)': 'Lukk (Esc)',

    // Placeholders
    'Search Ed posts & replies…': 'Søk i Ed-innlegg og svar…',
    'Filter courses, notes, tools…': 'Filtrer emner, notater, verktøy…',
    'Jump to a course, note, exam, or setting…': 'Hopp til emne, notat, eksamen eller innstilling…',
    'Enter number': 'Skriv inn tall',
    'Type your final expression, numbers, or steps here…': 'Skriv svaret, tallene eller utregningen din her…',
    'Optional quick numbers or notes…': 'Valgfrie tall eller notater…',
    'Search settings…': 'Søk i innstillinger…',
    'Ask Adamlite anything…': 'Spør Adamlite om hva som helst…',
  });

  /** Dynamic template translations (English -> Norwegian Bokmål) */
  const NB_PATTERNS = [
    [/^Question (\d+) of (\d+)$/, 'Oppgave $1 av $2'],
    [/^Show (\d+) more \((\d+) left\)$/, 'Vis $1 til ($2 igjen)'],
    [/^(\d+) posts?$/, '$1 innlegg'],
    [/^Synced (.+)$/, 'Synket $1'],
    [/^All \((\d+)\)$/, 'Alle ($1)'],
    [/^Not Completed \((\d+)\)$/, 'Ikke fullført ($1)'],
    [/^Completed \((\d+)\)$/, 'Fullført ($1)'],
    [/^Needs A \((\d+)\)$/, 'Mangler A ($1)'],
    [/^A-Grades \((\d+)\)$/, 'A-karakterer ($1)'],
    [/^OFFICIAL BI PAST EXAMS \((\d+)\)$/i, 'TIDLIGERE BI-EKSAMENER ($1)'],
    [/^Active Schedule & Study Debt \((\d+) shown\)$/, 'Aktiv studieplan og etterslep ($1 vist)'],
    [/^(\d+) done$/, '$1 fullført'],
    [/^Next exam · (.+?) in (.+)$/, 'Neste eksamen · $1 om $2'],
    [/^(\d+) active subjects · ([\d,]+) practice questions · (\d+) formula sheets · WISEflow mocks & Canvas sync$/, '$1 aktive emner · $2 øvingsoppgaver · $3 formelark · WISEflow-prøver og Canvas-synk'],
    [/^Exam Qs \((\d+)%\)$/, 'Eksamensoppg. ($1%)'],
    [/^(\d+) words?$/, '$1 ord'],
    [/^(\d+) \/ (\d+) answered$/, '$1 / $2 besvart'],
    [/^✓ Got It & Next →$/, '✓ Riktig og neste →'],
    [/^✓ Got It & Finish$/, '✓ Riktig og fullfør'],
    [/^✓ Got It Right \(100%\) & Next →$/, '✓ Helt riktig (100%) og neste →'],
    [/^✓ Got It Right \(100%\) & Finish$/, '✓ Helt riktig (100%) og fullfør'],
    [/^Revisit & Next →$/, 'Repeter og neste →'],
    [/^Revisit & Finish$/, 'Repeter og fullfør'],
    [/^Log Checked & Next →$/, 'Lagre avkryssede og neste →'],
    [/^Log Checked & Finish$/, 'Lagre avkryssede og fullfør'],
    [/^Break \((\d+m)\)$/, 'Pause ($1)'],
    [/^TimeEdit synced · (\d+) class(?:es)?$/, 'TimeEdit synket · $1 økt(er)'],
    [/^(\d+) repl(?:y|ies) ▾$/, '$1 svar ▾'],
    [/^Hide repl(?:y|ies) ▴$/, 'Skjul svar ▴'],
    [/^Staff answer \((\d+)\) ▾$/, 'Fagstabsvar ($1) ▾'],
    [/^0\.5× Light$/, '0,5× Lett'],
    [/^1\.0× Balanced$/, '1,0× Balansert'],
    [/^1\.5× High Priority$/, '1,5× Høy prioritet'],
    [/^2\.0× Exam Sprint$/, '2,0× Eksamensspurt'],
  ];

  const origTextMap = new WeakMap();
  const origAttrMap = new WeakMap();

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

  function readSavedMode() {
    try {
      const sp = new URLSearchParams(window.location.search);
      const q = (sp.get('lang') || '').toLowerCase();
      if (q === 'no' || q === 'nb' || q === 'nn') return 'nb';
      if (q === 'en') return 'en';
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'nb' || saved === 'en' || saved === 'auto') return saved;
    } catch {}
    return 'auto';
  }

  let mode = readSavedMode();
  let effectiveLang = mode === 'auto' ? detectSystemLang() : mode;
  let observer = null;
  let rafScheduled = false;
  let pendingRoots = new Set();

  function translateString(raw) {
    if (!raw || typeof raw !== 'string') return raw;
    const trimmed = raw.trim();
    if (!trimmed) return raw;
    let out = NB_EXACT[trimmed];
    if (!out) {
      for (let i = 0; i < NB_PATTERNS.length; i += 1) {
        const [rx, repl] = NB_PATTERNS[i];
        if (rx.test(trimmed)) {
          out = trimmed.replace(rx, repl);
          break;
        }
      }
    }
    if (!out || out === trimmed) return raw;
    const lead = raw.slice(0, raw.indexOf(trimmed));
    const trail = raw.slice(raw.indexOf(trimmed) + trimmed.length);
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

  function processElementAttrs(el, toNb) {
    if (shouldSkipElement(el)) return;
    const attrs = ['placeholder', 'aria-label', 'title'];
    let saved = origAttrMap.get(el);
    for (const attr of attrs) {
      if (!el.hasAttribute(attr)) continue;
      const cur = el.getAttribute(attr);
      if (toNb) {
        const base = saved && attr in saved ? saved[attr] : cur;
        const translated = translateString(base);
        if (translated !== base) {
          if (!saved) { saved = {}; origAttrMap.set(el, saved); }
          if (!(attr in saved)) saved[attr] = base;
          if (cur !== translated) el.setAttribute(attr, translated);
        }
      } else if (saved && attr in saved) {
        if (cur !== saved[attr]) el.setAttribute(attr, saved[attr]);
      }
    }
  }

  function processTextNode(node, toNb) {
    const parent = node.parentElement;
    if (!parent || shouldSkipElement(parent)) return;
    const cur = node.nodeValue;
    if (!cur || !cur.trim()) return;
    if (toNb) {
      const base = origTextMap.has(node) ? origTextMap.get(node) : cur;
      const translated = translateString(base);
      if (translated !== base) {
        if (!origTextMap.has(node)) origTextMap.set(node, base);
        if (cur !== translated) node.nodeValue = translated;
      }
    } else if (origTextMap.has(node)) {
      const orig = origTextMap.get(node);
      if (cur !== orig) node.nodeValue = orig;
    }
  }

  function applyDom(root = document.body) {
    if (!root) return;
    const toNb = effectiveLang === 'nb';
    if (root.nodeType === 1) processElementAttrs(root, toNb);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let n = walker.nextNode();
    while (n) {
      if (n.nodeType === 1) {
        processElementAttrs(n, toNb);
      } else if (n.nodeType === 3) {
        processTextNode(n, toNb);
      }
      n = walker.nextNode();
    }
  }

  function flushPending() {
    rafScheduled = false;
    if (effectiveLang !== 'nb') {
      pendingRoots.clear();
      return;
    }
    const roots = [...pendingRoots];
    pendingRoots.clear();
    for (const r of roots) {
      if (r && r.isConnected) applyDom(r);
    }
  }

  function scheduleRoot(node) {
    if (effectiveLang !== 'nb' || !node) return;
    const target = node.nodeType === 1 ? node : node.parentElement;
    if (!target || shouldSkipElement(target)) return;
    pendingRoots.add(target);
    if (!rafScheduled) {
      rafScheduled = true;
      requestAnimationFrame(flushPending);
    }
  }

  function syncObserver() {
    if (effectiveLang === 'nb') {
      if (!observer && document.body) {
        observer = new MutationObserver((mutations) => {
          for (const m of mutations) {
            if (m.type === 'childList') {
              for (const added of m.addedNodes) scheduleRoot(added);
            } else if (m.type === 'characterData') {
              scheduleRoot(m.target);
            }
          }
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      }
    } else if (observer) {
      observer.disconnect();
      observer = null;
      pendingRoots.clear();
    }
  }

  function syncControlsUi() {
    const html = document.documentElement;
    html.lang = effectiveLang;
    html.dataset.uiLang = effectiveLang;
    html.dataset.uiLangMode = mode;

    const hdrBtn = document.getElementById('hdr-lang-btn');
    if (hdrBtn) {
      hdrBtn.innerHTML = `<span class="${effectiveLang === 'nb' ? 'is-on' : ''}">NO</span><span class="lang-sep" aria-hidden="true">/</span><span class="${effectiveLang === 'en' ? 'is-on' : ''}">EN</span>`;
      hdrBtn.setAttribute('aria-label', effectiveLang === 'nb' ? 'Bytt språk til engelsk (EN)' : 'Switch language to Norwegian (NO)');
      hdrBtn.title = effectiveLang === 'nb' ? 'Språk: Norsk (klikk for engelsk)' : 'Language: English (click for Norwegian)';
    }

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
    const normalized = (nextMode === 'nb' || nextMode === 'no') ? 'nb' : nextMode === 'en' ? 'en' : 'auto';
    mode = normalized;
    effectiveLang = mode === 'auto' ? detectSystemLang() : mode;
    if (persist) {
      try { localStorage.setItem(STORAGE_KEY, mode); } catch {}
      try { window.StudyWebTelemetry?.track?.('feature_use', `lang:${effectiveLang}`); } catch {}
    }
    syncObserver();
    syncControlsUi();
    applyDom(document.body);
    try {
      window.dispatchEvent(new CustomEvent('studyos:langchange', { detail: { lang: effectiveLang, mode } }));
    } catch {}
  }

  function toggleLang() {
    setMode(effectiveLang === 'nb' ? 'en' : 'nb', true);
  }

  function t(en, nb) {
    if (effectiveLang === 'nb') return nb || translateString(en);
    return en;
  }

  function init() {
    syncControlsUi();
    syncObserver();
    if (effectiveLang === 'nb') applyDom(document.body);

    document.getElementById('hdr-lang-btn')?.addEventListener('click', toggleLang);
    document.getElementById('settings-lang-seg')?.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('[data-lang-val]');
      if (!btn) return;
      setMode(btn.dataset.langVal, true);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }

  return {
    getLang: () => effectiveLang,
    getMode: () => mode,
    setLang: (lang) => setMode(lang, true),
    toggle: toggleLang,
    t,
    applyDom,
  };
})();
