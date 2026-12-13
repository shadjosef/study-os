"""High-intent multi-university SEO hubs, free GPA calculator micro-tool, and honest comparison page.

Design principles (2026 SEO / GEO best practices):
- Every university page carries genuinely unique data (exact LMS host, timetable platform & .ics flow,
  exam platform, real local course codes mapped to Study-OS practice banks, bilingual Norwegian + English FAQs).
- Extractable Atomic Content Units (ACUs), structured tables, and JSON-LD (WebApplication, HowTo,
  FAQPage, BreadcrumbList, CollectionPage, ItemList) for Google Search, Google AI Overviews, ChatGPT Search,
  and Perplexity.
- Lightweight `seo.css` (< 25 KB) instead of the 318 KB SPA bundle for instant LCP/FCP on mobile.
- Tight hub-and-spoke + sibling internal linking (zero orphan pages) and clean `/uni/index.html` fallback.
- Pure single-language SSR HTML per page (`lang="nb"` or `lang="en"`) paired with declarative
  `data-i18n-en` / `data-i18n-nb` attributes and the shared `EN | NO` `.seo-lang-pill` (`js/i18n.js`).
"""

from __future__ import annotations

from datetime import datetime, timezone
import json
from html import escape
from pathlib import Path
from typing import Any


CHROME_WEB_STORE_URL = "https://chromewebstore.google.com/detail/study-os-sync/fmicoggjnplakkankhdjfdebbclohmih"


def lang_pill_html(source_lang: str = "en") -> str:
    """Render the shared hairline `EN | NO` toggle wired automatically by `js/i18n.js`."""
    en_attr = ' class="is-active" aria-pressed="true"' if source_lang == "en" else ' aria-pressed="false"'
    nb_attr = ' class="is-active" aria-pressed="true"' if source_lang == "nb" else ' aria-pressed="false"'
    return (
        '<div class="seo-lang-pill" data-no-i18n role="group" aria-label="Language">'
        f'<button type="button" data-set-lang="en"{en_attr}>EN</button>'
        f'<button type="button" data-set-lang="nb"{nb_attr}>NO</button>'
        "</div>"
    )


UNIVERSITIES: list[dict[str, Any]] = [
    {
        "slug": "uia",
        "lang": "nb",
        "short": "UiA",
        "name": "Universitetet i Agder (UiA)",
        "name_en": "University of Agder (UiA)",
        "city": "Kristiansand & Grimstad",
        "geo_region": "NO-42",
        "geo_placename": "Kristiansand, Norway",
        "canvas_host": "uia.instructure.com",
        "canvas_url": "https://uia.instructure.com/",
        "timetable_name": "TP (Timeplanleggingssystemet)",
        "timetable_url": "https://tp.educloud.no/uia/",
        "exam_platform": "Inspera Assessment & WISEflow",
        "program_focus": "Økonomi og administrasjon (ØkAd), finans, teknologi og ledelse",
        "program_focus_en": "Business & Economics (ØkAd), Finance, Technology & Leadership",
        "title": "Canvas UiA, TP-timeplan & WISEflow — Gratis | Study-OS",
        "desc": (
            "Direkte til Canvas UiA (uia.instructure.com), TP-timeplan & WISEflow: "
            "1-klikks synk, karakterstatistikk, gamle eksamener & 1 900+ oppgaver."
        ),
        "desc_en": (
            "Direct Canvas UiA (uia.instructure.com), TP timetable & WISEflow hub: "
            "1-click sync, official grade stats, past exams & 1,900+ drills."
        ),
        "lead_en": (
            "Connect your University of Agder Canvas courses and TP timetable in 30 seconds — with automatic "
            "syllabus matching for UiA ØkAd subjects, WISEflow/Inspera mock prep, instant inline PDF reading, and AI tutoring."
        ),
        "lead_nb": (
            "Koble til uia.instructure.com, TP-timeplanen fra tp.educloud.no/uia og WISEflow/Inspera-øving med 1 klikk — uten UiA-passord. "
            "Study-OS kobler automatisk UiA ØkAd-emner til over 1 900 ferdige øvingsoppgaver og formelnotater."
        ),
        "course_mappings": [
            ("BED-100", "Bedriftsøkonomi", "acct-2527", "Accounting & Finance", "Bidragskalkyle, balanse, kontantstrøm, investering og finansiering"),
            ("MA-155", "Matematikk for økonomer", "math-2588", "Mathematics", "Derivasjon, elastisitet, Lagrange-optimalisering og finansmatte"),
            ("SE-100", "Samfunnsøkonomi", "econ-2522", "Economics I", "Tilbud/etterspørsel, markedssvikt, monopol, BNP og inflasjon"),
            ("ORG-100", "Organisasjon og ledelse", "ob-2537", "OB & Leadership", "Ledelsesteori, motivasjon, organisasjonsstruktur og kultur"),
            ("ME-100", "Metode / Statistikk", "math-2588", "Mathematics & Quant", "Kvantitativ metode, sannsynlighet, regresjon og tolkning"),
        ],
        "course_mappings_en": [
            ("Business Economics", "Contribution margin, balance sheet, cash flows, investment & financing"),
            ("Mathematics for Economists", "Derivatives, elasticity, Lagrange optimization & financial math"),
            ("Economics", "Supply & demand, market failure, monopoly, GDP & inflation"),
            ("Organization & Leadership", "Leadership theory, motivation, organizational structure & culture"),
            ("Research Methods / Statistics", "Quantitative methods, probability, regression & interpretation"),
        ],
        "timetable_steps": [
            "Logg inn på UiA Canvas (uia.instructure.com) og åpne tp.educloud.no/uia (Min timeplan).",
            "Installer Study-OS Sync og koble utvidelsen til kontoen din fra Sync Canvas på studyos.no.",
            "Klikk Sync i utvidelsen — emner, frister og forelesninger fra TP legges rett inn i ukeplanen din.",
            "Alternativt: klikk Abonnér i TP, kopier iCal-lenken (.ics) og lim den inn i Schedule Studio på studyos.no.",
        ],
        "timetable_steps_en": [
            "Sign in to UiA Canvas (uia.instructure.com) and open tp.educloud.no/uia (My Timetable).",
            "Install Study-OS Sync and connect the extension to your account from Sync Canvas on studyos.no.",
            "Click Sync in the extension — courses, deadlines, and TP lectures flow straight into your weekly plan.",
            "Alternatively: click Subscribe in TP, copy the iCal (.ics) URL, and paste it into Schedule Studio on studyos.no.",
        ],
        "faqs": [
            (
                "Virker Study-OS Sync med uia.instructure.com (UiA Canvas)?",
                "Ja. Study-OS Sync v{ext_version} støtter uia.instructure.com og canvas.uia.no automatisk, leser aktive UiA-emnekoder (som BED-100, MA-155, SE-100 og ORG-100) via din allerede innloggede nettleserfane, og lagrer aldri Feide-passordet ditt.",
            ),
            (
                "Hvordan synker jeg UiA sin TP-timeplan (tp.educloud.no/uia)?",
                "Study-OS støtter både direkte 1-klikks synk fra en åpen tp.educloud.no/uia-fane i Chrome-utvidelsen og innliming av TP sin Abonnér/iCal-lenke inne i Schedule-fanen på studyos.no.",
            ),
            (
                "Hvilke øvingsoppgaver passer for UiA Økonomi og administrasjon (ØkAd)?",
                "Når du synker UiA-emnene dine, kobler Study-OS automatisk Bedriftsøkonomi (BED-100) til Accounting & Finance, Matematikk for økonomer (MA-155) til Mathematics, Samfunnsøkonomi (SE-100) til Economics I, og Organisasjon og ledelse (ORG-100) til OB & Leadership.",
            ),
            (
                "Kan jeg lese egne UiA-forelesningsnotater og eksamens-PDF-er i Study-OS?",
                "Ja. Du kan dra og slippe ubegrenset med lokale PDF-er (opptil 260 MB per fil privat i nettleseren) og få øyeblikkelig side-ved-side PDF-visning med søk og mørk modus.",
            ),
            (
                "Hvordan øver jeg til WISEflow- og Inspera-eksamen på UiA?",
                "Bruk eksamensmodus på studyos.no for 3-timers tidsstyrte prøveeksamener uten hint, eller slipp dine egne tidligere UiA-eksamens-PDF-er i timer-modusen for å trene i reelt WISEflow- og Inspera-tempo.",
            ),
        ],
        "faqs_en": [
            (
                "Does Study-OS Sync work with uia.instructure.com (UiA Canvas)?",
                "Yes. Study-OS Sync v{ext_version} natively supports uia.instructure.com and canvas.uia.no, reads active UiA course codes (like BED-100, MA-155, SE-100, and ORG-100) from your already signed-in tab, and never stores your Feide password.",
            ),
            (
                "How do I sync my UiA TP timetable (tp.educloud.no/uia)?",
                "Study-OS supports both 1-click sync from an open tp.educloud.no/uia tab in the Chrome extension and pasting TP's Subscribe/iCal (.ics) link directly inside the Schedule tab on studyos.no.",
            ),
            (
                "Which practice banks match UiA Business & Economics (ØkAd)?",
                "When you sync your UiA courses, Study-OS automatically maps Business Economics (BED-100) to Accounting & Finance, Mathematics for Economists (MA-155) to Mathematics, Economics (SE-100) to Economics I, and Organization & Leadership (ORG-100) to OB & Leadership.",
            ),
            (
                "Can I read my own UiA lecture slides and past exam PDFs inside Study-OS?",
                "Yes. Drop unlimited local PDFs (up to 260 MB per file privately inside your browser) for instant split-screen PDF viewing with full-text search and dark mode.",
            ),
            (
                "How do I practice for WISEflow and Inspera exams at UiA?",
                "Use Exams mode on studyos.no for timed 3-hour blind mock papers with no hints, or drop your own downloaded UiA past-exam PDFs directly into the exam timer to drill under real WISEflow and Inspera conditions.",
            ),
        ],
    },
    {
        "slug": "ntnu",
        "lang": "nb",
        "short": "NTNU",
        "name": "NTNU (Trondheim, Gjøvik & Ålesund)",
        "name_en": "NTNU (Trondheim, Gjøvik & Ålesund)",
        "city": "Trondheim, Gjøvik & Ålesund",
        "geo_region": "NO-50",
        "geo_placename": "Trondheim, Norway",
        "canvas_host": "ntnu.instructure.com",
        "canvas_url": "https://ntnu.instructure.com/",
        "timetable_name": "TP (tp.educloud.no/ntnu)",
        "timetable_url": "https://tp.educloud.no/ntnu/",
        "exam_platform": "Inspera Assessment",
        "program_focus": "Indøk (TIØ), Samfunnsøkonomi (SØK), ØkAd (BØA), Data & Matte (TDT/TMA)",
        "program_focus_en": "Indøk (TIØ), Economics (SØK), Business (BØA), CS & Math (TDT/TMA)",
        "title": "NTNU Canvas, TP & Tidligere Eksamener (DBH) | Study-OS",
        "desc": (
            "Synk NTNU Canvas & TP-timeplan i 1 klikk. Se karakterstatistikk, tidligere "
            "eksamensoppgaver og øv gratis til SØK1001, BØA1100, TIØ4120 og TMA4100."
        ),
        "desc_en": (
            "Sync NTNU Canvas & TP timetable in 1 click. Check official grade stats, past exam archives, "
            "and practice free for SØK1001, BØA1100, TIØ4120, and TMA4100."
        ),
        "lead_en": (
            "Sync your NTNU Canvas courses and TP timetable into an adaptive circadian study plan, pair your local "
            "lecture PDFs for instant inline viewing, and drill overlapping Economics, Finance, Python, and Calculus topics."
        ),
        "lead_nb": (
            "Samle NTNU-timeplanen fra TP, oppgavefrister, egne PDF-notater og tidsstyrte 50-minutters økter på ett sted. "
            "Automatisk gjenkjenning av norske emnekoder med ÆØÅ som SØK1001, BØA1100 og TIØ4120."
        ),
        "course_mappings": [
            ("BØA1100 / TIØ4120", "Finansregnskap & Bedriftsøkonomi", "acct-2527", "Accounting & Finance", "Regnskapsanalyse, nåverdi, kapitalkostnad og kontantstrøm"),
            ("SØK1001 / SØK1002", "Mikro- og makroøkonomi", "econ-2522", "Economics I", "Konsument-/produsentteori, velferdsøkonomi og makromodeller"),
            ("TMA4100 / MA0001", "Matematikk / Kalkulus", "math-2588", "Mathematics", "Derivasjon, integrasjon, optimering og funksjoner av flere variabler"),
            ("TDT4100 / ITGK", "Python & Programmering", "prog-3021", "Programming & Data", "Python-datastrukturer, filbehandling, Pandas og feilsøking"),
        ],
        "course_mappings_en": [
            ("Financial Accounting & Business Economics", "Financial statement analysis, NPV, cost of capital & cash flows"),
            ("Microeconomics & Macroeconomics", "Consumer/producer theory, welfare economics & macro models"),
            ("Mathematics / Calculus", "Derivatives, integration, optimization & multivariable calculus"),
            ("Python & Programming", "Python data structures, file I/O, Pandas & debugging"),
        ],
        "timetable_steps": [
            "Åpne ntnu.instructure.com (dersom emnet bruker Canvas) og din personlige timeplan på tp.educloud.no/ntnu.",
            "Installer Study-OS Sync og koble utvidelsen til kontoen din fra Sync Canvas på studyos.no.",
            "Klikk Sync for å hente forelesninger fra TP og frister inn i Schedule Studio — eller lim inn TP sin .ics-lenke direkte.",
            "Slipp forelesningsslides og tidligere eksamener fra Blackboard/Canvas rett inn for lynrask split-screen PDF-lesing.",
        ],
        "timetable_steps_en": [
            "Open ntnu.instructure.com (if your course uses Canvas) and your personal timetable at tp.educloud.no/ntnu.",
            "Install Study-OS Sync and connect the extension to your account from Sync Canvas on studyos.no.",
            "Click Sync to import TP lectures and deadlines into Schedule Studio — or paste your TP .ics feed URL directly.",
            "Drop lecture slides and past exams from Blackboard or Canvas for instant split-screen local PDF reading.",
        ],
        "faqs": [
            (
                "Fungerer Study-OS for NTNU-studenter når noen emner bruker Blackboard?",
                "Ja! Selv om emnet ditt ligger i Blackboard, kan du synke hele NTNU-timeplanen fra tp.educloud.no/ntnu (.ics eller 1-klikk), slippe alle nedlastede PDF-er/øvinger privat i nettleseren, og bruke alle 1 900+ øvingsoppgavene og AI-veilederen gratis.",
            ),
            (
                "Støtter Study-OS norske emnekoder med Æ, Ø og Å som SØK1001 og TIØ4120?",
                "Ja. Emnekode-parseren i Study-OS Sync v{ext_version} støtter ÆØÅ (SØK1001, BØA1100, TIØ4120) og kobler emnene dine til relevante oppgavebanker automatisk.",
            ),
            (
                "Hvor rask er PDF-leseren for store NTNU-kompendier og pensumbøker?",
                "Study-OS bruker lokal IndexedDB-lagring (opptil 260 MB per PDF) med LRU side-caching og innebygd fulltekstsøk, slik at sidebytte skjer på få millisekunder uten opplasting til eksterne servere.",
            ),
        ],
        "faqs_en": [
            (
                "Does Study-OS work for NTNU students when some courses use Blackboard?",
                "Yes! Even when a course is hosted on Blackboard, you can sync your full NTNU timetable from tp.educloud.no/ntnu (.ics or 1-click), drop downloaded PDFs privately in your browser, and use all 1,900+ practice exercises and the AI tutor for free.",
            ),
            (
                "Does Study-OS support Norwegian course codes with Æ, Ø, and Å like SØK1001 and TIØ4120?",
                "Yes. The course-code parser in Study-OS Sync v{ext_version} handles ÆØÅ codes (SØK1001, BØA1100, TIØ4120) and automatically maps them to relevant practice banks.",
            ),
            (
                "How fast is the PDF viewer for large NTNU compendiums and textbooks?",
                "Study-OS stores files in local browser IndexedDB (up to 260 MB per PDF) with LRU page caching and built-in full-text search, turning pages in milliseconds with zero server uploads.",
            ),
        ],
    },
    {
        "slug": "uio",
        "lang": "nb",
        "short": "UiO",
        "name": "Universitetet i Oslo (UiO)",
        "name_en": "University of Oslo (UiO)",
        "city": "Oslo (Blindern)",
        "geo_region": "NO-03",
        "geo_placename": "Oslo, Norway",
        "canvas_host": "uio.instructure.com",
        "canvas_url": "https://uio.instructure.com/",
        "timetable_name": "TP UiO (tp.uio.no)",
        "timetable_url": "https://tp.uio.no/",
        "exam_platform": "Inspera Assessment",
        "program_focus": "Samfunnsøkonomi (ECON), Informatikk (IN1000), Matematikk (MAT1100)",
        "program_focus_en": "Economics (ECON), Computer Science (IN1000), Mathematics (MAT1100)",
        "title": "UiO Canvas, TP & Tidligere Eksamensoppgaver | Study-OS",
        "desc": (
            "Synk UiO Canvas & tp.uio.no i 1 klikk. Direkte lenker til tidligere "
            "eksamensoppgaver, karakterstatistikk og gratis øving for ECON1210, IN1000 & MAT1100."
        ),
        "desc_en": (
            "Sync UiO Canvas & tp.uio.no in 1 click. Direct links to past exam papers, official grade stats, "
            "and free practice for ECON1210, IN1000, and MAT1100."
        ),
        "lead_en": (
            "Built in Oslo for Blindern and Oslo students: 1-click UiO Canvas & tp.uio.no timetable sync, "
            "spaced-repetition exam drills for Economics, Python, and Calculus, plus instant side-by-side PDFs."
        ),
        "lead_nb": (
            "Laget i Oslo: synk uio.instructure.com / canvas.uio.no og timeplanen fra tp.uio.no med 1 klikk. "
            "Få oversikt over obligatoriske innleveringer, døgnrytmebasert leseplan og over 1 900 øvingsoppgaver."
        ),
        "course_mappings": [
            ("ECON1210 / ECON1310", "Mikro- og makroøkonomi", "econ-2522", "Economics I", "Markedslikevekt, elastisitet, monopol, finans- og pengepolitikk"),
            ("IN1000 / IN1900", "Introduksjon til programmering (Python)", "prog-3021", "Programming & Data", "Python-løkker, funksjoner, lister, ordbøker og databehandling"),
            ("MAT1100 / MAT1001", "Kalkulus & Matematikk", "math-2588", "Mathematics", "Derivasjon, optimalisering, flere variabler og rekker"),
        ],
        "course_mappings_en": [
            ("Microeconomics & Macroeconomics", "Market equilibrium, elasticity, monopoly, fiscal & monetary policy"),
            ("Introduction to Programming (Python)", "Python loops, functions, lists, dictionaries & data processing"),
            ("Calculus & Mathematics", "Derivatives, optimization, multivariable functions & series"),
        ],
        "timetable_steps": [
            "Hold uio.instructure.com (eller canvas.uio.no) og tp.uio.no åpne i nettleseren din.",
            "Installer Study-OS Sync og koble utvidelsen til kontoen din fra Sync Canvas på studyos.no.",
            "Klikk Sync for å hente alle aktive UiO-emner, oblig-frister og forelesninger fra tp.uio.no.",
            "Planlegg studieøkter automatisk rundt forelesninger og deltidsjobb i Schedule Studio.",
        ],
        "timetable_steps_en": [
            "Keep uio.instructure.com (or canvas.uio.no) and tp.uio.no open in your browser.",
            "Install Study-OS Sync and connect the extension to your account from Sync Canvas on studyos.no.",
            "Click Sync to import all active UiO courses, mandatory assignment deadlines, and tp.uio.no lectures.",
            "Automatically schedule study blocks around lectures and part-time work inside Schedule Studio.",
        ],
        "faqs": [
            (
                "Støtter Study-OS både canvas.uio.no og uio.instructure.com?",
                "Ja. Begge domenene gjenkjennes automatisk som UiO i Study-OS Sync v{ext_version}, og alle lenker til emner og obliger går direkte tilbake til ditt UiO Canvas.",
            ),
            (
                "Kan jeg importere timeplanen min fra tp.uio.no?",
                "Ja! Study-OS godtar både 1-klikks synk fra en åpen tp.uio.no-fane og direkte innliming av iCal/.ics-lenken fra Mine studier / TP.",
            ),
            (
                "Koster Study-OS noe for UiO-studenter?",
                "Nei, Study-OS er 100 % gratis uten reklame eller sporingscookies, og alle data lagres under europeiske GDPR-regler.",
            ),
        ],
        "faqs_en": [
            (
                "Does Study-OS support both canvas.uio.no and uio.instructure.com?",
                "Yes. Both domains are automatically recognized as UiO in Study-OS Sync v{ext_version}, and all course and assignment links point directly back to your UiO Canvas.",
            ),
            (
                "Can I import my timetable from tp.uio.no?",
                "Yes! Study-OS accepts both 1-click sync from an open tp.uio.no tab and direct pasting of your My Studies / TP iCal (.ics) feed link.",
            ),
            (
                "Does Study-OS cost anything for UiO students?",
                "No. Study-OS is 100% free with zero ads or tracking cookies, and optional cloud sync follows European GDPR rules.",
            ),
        ],
    },
    {
        "slug": "nhh",
        "lang": "nb",
        "short": "NHH",
        "name": "Norges Handelshøyskole (NHH)",
        "name_en": "NHH Norwegian School of Economics",
        "city": "Bergen",
        "geo_region": "NO-46",
        "geo_placename": "Bergen, Norway",
        "canvas_host": "nhh.instructure.com",
        "canvas_url": "https://nhh.instructure.com/",
        "timetable_name": "TimeEdit (cloud.timeedit.net)",
        "timetable_url": "https://cloud.timeedit.net/",
        "exam_platform": "WISEflow",
        "program_focus": "Økonomi og administrasjon (BED, SAM, MET, SOL, FIE)",
        "program_focus_en": "Economics & Business Administration (BED, SAM, MET, SOL, FIE)",
        "title": "TimeEdit NHH, Canvas & WISEflow-øving (BED) | Study-OS",
        "desc": (
            "Gratis for NHH-studenter: 1-klikk TimeEdit & Canvas-synk, karakterstatistikk "
            "(BED1/BED2, SAM1, MET1), WISEflow-simulator og egne gamle eksamens-PDF-er."
        ),
        "desc_en": (
            "Free for NHH Bergen students: 1-click TimeEdit & Canvas sync, official grade stats "
            "(BED1/BED2, SAM1, MET1), WISEflow exam simulator, and your own past exam PDFs."
        ),
        "lead_en": (
            "1-click NHH Canvas & TimeEdit sync paired with timed WISEflow exam simulations, accounting & economics "
            "question banks, instant inline PDF reading, and a Norwegian ECTS GPA planner."
        ),
        "lead_nb": (
            "Perfekt for NHH-studenter i Bergen: 1-klikks synk med NHH Canvas og TimeEdit, WISEflow-eksamensmodus "
            "med ±2 % avrundingsregler, samt over 1 900 øvingsoppgaver i regnskap, finans, samfunnsøkonomi og matte."
        ),
        "course_mappings": [
            ("BED1 / BED2 / BED10", "Finansregnskap & Bedriftsøkonomi", "acct-2527", "Accounting & Finance", "Balanse, resultat, kontantstrøm, investeringsanalyse og finansiering"),
            ("SAM1 / SAM2", "Mikro- og makroøkonomi", "econ-2522", "Economics I", "Tilbud/etterspørsel, markedsmakt, IS-LM og pengepolitikk"),
            ("MET1 / MET2", "Matematikk & Statistikk for økonomer", "math-2588", "Mathematics", "Flervariabel kalkulus, Lagrange, optimering og kvantitativ metode"),
            ("SOL1 / SOL2", "Strategi, organisasjon og ledelse", "ob-2537", "OB & Leadership", "Organisasjonsatferd, ledelse, motivasjon og strategi"),
        ],
        "course_mappings_en": [
            ("Financial Accounting & Business Economics", "Balance sheet, income statement, cash flows, capital budgeting & finance"),
            ("Microeconomics & Macroeconomics", "Supply & demand, market power, IS-LM & monetary policy"),
            ("Mathematics & Statistics for Economists", "Multivariable calculus, Lagrange optimization & quantitative methods"),
            ("Strategy, Organization & Leadership", "Organizational behavior, leadership, motivation & strategy"),
        ],
        "timetable_steps": [
            "Åpne nhh.instructure.com (eller canvas.nhh.no) og TimeEdit-timeplanen din i Chrome/Brave/Edge.",
            "Installer Study-OS Sync og koble utvidelsen til kontoen din fra Sync Canvas på studyos.no.",
            "Klikk Sync for å importere NHH-emner, frister og TimeEdit-forelesninger automatisk.",
            "Bruk WISEflow-eksamensmodus (3 timer, ingen hint) og sjekk målsnittet ditt i vår gratis karakterkalkulator.",
        ],
        "timetable_steps_en": [
            "Open nhh.instructure.com (or canvas.nhh.no) and your TimeEdit timetable in Chrome, Brave, or Edge.",
            "Install Study-OS Sync and connect the extension to your account from Sync Canvas on studyos.no.",
            "Click Sync to automatically import NHH courses, assignment deadlines, and TimeEdit lectures.",
            "Use WISEflow exam mode (3 hours, blind no-hint) and track your MSc target average in our free GPA calculator.",
        ],
        "faqs": [
            (
                "Fungerer WISEflow-eksamenssimulatoren for NHH-fag?",
                "Ja. Simulatoren trener tidsstyring på 3-timers WISEflow-eksamener med desimalpunktum, minustegn for utbetalinger og ±2 % toleranse på flerfelt-oppgaver i regnskap og finans.",
            ),
            (
                "Gjenkjenner Study-OS NHH-emnekoder som BED10, FIE400 og SAM2?",
                "Ja. Study-OS Sync v{ext_version} støtter NHH sine Canvas-domener (nhh.instructure.com / canvas.nhh.no), TimeEdit .ics-strømmer og kobler økonomi- og finansfag rett til relevante oppgavebanker.",
            ),
        ],
        "faqs_en": [
            (
                "Does the WISEflow exam simulator work for NHH courses?",
                "Yes. The simulator trains 3-hour WISEflow exam pacing with dot-decimal inputs, leading minus signs for cash outflows, and ±2% numeric tolerance on multi-box accounting and finance sheets.",
            ),
            (
                "Does Study-OS recognize NHH course codes like BED10, FIE400, and SAM2?",
                "Yes. Study-OS Sync v{ext_version} supports NHH Canvas domains (nhh.instructure.com / canvas.nhh.no) and TimeEdit .ics feeds, matching economics and finance courses directly to relevant practice banks.",
            ),
        ],
    },
    {
        "slug": "uib",
        "lang": "nb",
        "short": "UiB",
        "name": "Universitetet i Bergen (Mitt UiB)",
        "name_en": "University of Bergen (Mitt UiB)",
        "city": "Bergen",
        "geo_region": "NO-46",
        "geo_placename": "Bergen, Norway",
        "canvas_host": "mitt.uib.no",
        "canvas_url": "https://mitt.uib.no/",
        "timetable_name": "TP UiB (tp.educloud.no/uib)",
        "timetable_url": "https://tp.educloud.no/uib/",
        "exam_platform": "Inspera Assessment",
        "program_focus": "Samfunnsøkonomi (ECON), Informatikk (INF100), Matematikk (MAT111), Org (AORG)",
        "program_focus_en": "Economics (ECON), Informatics (INF100), Mathematics (MAT111), Org Science (AORG)",
        "title": "Mitt UiB, TP-timeplan & Karakterstatistikk | Study-OS",
        "desc": (
            "Direkte til Mitt UiB & TP-timeplan + 1-klikks synk. Se karakterstatistikk "
            "(stryk %), tidligere eksamener og gratis oppgaver for ECON110, INF100 & MAT111."
        ),
        "desc_en": (
            "Direct Mitt UiB (mitt.uib.no) & TP timetable + 1-click sync. Check official grade stats "
            "(fail %), past exams, and free practice drills for ECON110, INF100 & MAT111."
        ),
        "lead_en": (
            "Full native support for Mitt UiB (mitt.uib.no) and UiB's TP timetable: pull courses, modules, and "
            "deadlines in 1 click without sharing Feide passwords, plus 1,900+ overlapping practice drills."
        ),
        "lead_nb": (
            "Full støtte for mitt.uib.no (UiB sitt egne Canvas-domene) og TP-timeplanen. "
            "Hent emner, moduler og innleveringsfrister på sekunder — helt privat og gratis."
        ),
        "course_mappings": [
            ("ECON110 / ECON130", "Mikro- og makroøkonomi", "econ-2522", "Economics I", "Markedsteori, elastisiteter, velferd og makroøkonomi"),
            ("INF100", "Grunnkurs i programmering (Python)", "prog-3021", "Programming & Data", "Python-grunnlag, datastrukturer, analyse og visualisering"),
            ("MAT111 / MAT101", "Grunnkurs i matematikk", "math-2588", "Mathematics", "Derivasjon, optimering og funksjonsanalyse"),
            ("AORG100", "Organisasjon og ledelse", "ob-2537", "OB & Leadership", "Organisasjonsteori, ledelse og beslutningsprosesser"),
        ],
        "course_mappings_en": [
            ("Microeconomics & Macroeconomics", "Market theory, elasticity, welfare & macroeconomics"),
            ("Introduction to Programming (Python)", "Python fundamentals, data structures, analysis & visualization"),
            ("Calculus & Mathematics", "Derivatives, optimization & function analysis"),
            ("Organization & Leadership", "Organizational theory, leadership & decision processes"),
        ],
        "timetable_steps": [
            "Logg inn på mitt.uib.no og åpne timeplanen din i TP (tp.educloud.no/uib).",
            "Installer Study-OS Sync og koble utvidelsen til kontoen din fra Sync Canvas på studyos.no.",
            "Klikk Sync for å overføre aktive UiB-emner, frister og forelesninger til Study-OS.",
        ],
        "timetable_steps_en": [
            "Sign in to mitt.uib.no and open your timetable in TP (tp.educloud.no/uib).",
            "Install Study-OS Sync and connect the extension to your account from Sync Canvas on studyos.no.",
            "Click Sync to transfer active UiB courses, deadlines, and lectures into Study-OS.",
        ],
        "faqs": [
            (
                "Hvorfor fungerer Study-OS med mitt.uib.no når andre Canvas-utvidelser feiler?",
                "Mange Canvas-utvidelser sjekker bare *.instructure.com og glemmer UiB sitt domene mitt.uib.no. Study-OS Sync v{ext_version} har eksplisitt tillatelse og gjenkjenning for mitt.uib.no.",
            ),
            (
                "Kan jeg synke både Mitt UiB og TP-timeplanen samtidig?",
                "Ja. Ha begge fanene åpne og klikk Sync én gang — så hentes både Canvas-emner/frister og TP-forelesninger parallelt.",
            ),
        ],
        "faqs_en": [
            (
                "Why does Study-OS work with mitt.uib.no when other Canvas extensions fail?",
                "Many Canvas extensions only match *.instructure.com and miss UiB's custom mitt.uib.no host. Study-OS Sync v{ext_version} includes explicit host permission and auto-detection for mitt.uib.no.",
            ),
            (
                "Can I sync both Mitt UiB and my TP timetable at the same time?",
                "Yes. Keep both tabs open and click Sync once — both Canvas courses/deadlines and TP lectures are imported in parallel.",
            ),
        ],
    },
    {
        "slug": "oslomet",
        "lang": "nb",
        "short": "OsloMet",
        "name": "OsloMet — Storbyuniversitetet",
        "name_en": "OsloMet — Oslo Metropolitan University",
        "city": "Oslo (Pilestredet & Kjeller)",
        "geo_region": "NO-03",
        "geo_placename": "Oslo, Norway",
        "canvas_host": "oslomet.instructure.com",
        "canvas_url": "https://oslomet.instructure.com/",
        "timetable_name": "TP / TimeEdit OsloMet",
        "timetable_url": "https://tp.educloud.no/oslomet/",
        "exam_platform": "Inspera Assessment & WISEflow",
        "program_focus": "Økonomi og administrasjon (ADØK / ØA), Anvendt datateknologi (DATA1100)",
        "program_focus_en": "Business & Economics (ADØK / ØA), Applied Computer Technology (DATA1100)",
        "title": "Canvas OsloMet, Timeplan & Karakterstatistikk | Study-OS",
        "desc": (
            "Direkte til Canvas OsloMet (oslomet.instructure.com) & timeplan + 1-klikks synk. "
            "Se karakterstatistikk, tidligere eksamener og gratis oppgaver for ADØK & DATA."
        ),
        "desc_en": (
            "Direct Canvas OsloMet (oslomet.instructure.com) & timetable + 1-click sync. "
            "Check official grade stats, past exams, and free exercises for ADØK & DATA."
        ),
        "lead_en": (
            "1-click OsloMet Canvas & timetable sync for Pilestredet and Kjeller students — automatically matching "
            "ØkAd (ADØK/ØA) and IT (DATA) courses to 1,900+ active-recall questions and formula sheets."
        ),
        "lead_nb": (
            "Synk oslomet.instructure.com og timeplanen din inn i Study-OS i 1 klikk. "
            "Støtter norske emnekoder som ADØK1100 og ØA1100, pluss lokal side-ved-side PDF-lesing."
        ),
        "course_mappings": [
            ("ADØK1100 / ØA1100", "Bedriftsøkonomi & Finansregnskap", "acct-2527", "Accounting & Finance", "Regnskap, kostnadskalkyler, budsjettering og investering"),
            ("ADØK / Samfunnsøkonomi", "Mikro- og makroøkonomi", "econ-2522", "Economics I", "Markedsmekanismer, elastisitet og makroøkonomi"),
            ("DATA1100 / Programmering", "Programmering & Data", "prog-3021", "Programming & Data", "Python, databehandling, algoritmer og visualisering"),
            ("MEF1000 / Metode", "Matematikk & Kvantitativ metode", "math-2588", "Mathematics", "Derivasjon, optimalisering og statistiske modeller"),
        ],
        "course_mappings_en": [
            ("Business Economics & Financial Accounting", "Accounting, cost calculations, budgeting & investment"),
            ("Microeconomics & Macroeconomics", "Market mechanisms, elasticity & macroeconomics"),
            ("Programming & Data", "Python, data processing, algorithms & visualization"),
            ("Mathematics & Quantitative Methods", "Derivatives, optimization & statistical models"),
        ],
        "timetable_steps": [
            "Logg inn på oslomet.instructure.com (eller canvas.oslomet.no) og åpne timeplanen din.",
            "Installer Study-OS Sync og koble utvidelsen til kontoen din fra Sync Canvas på studyos.no.",
            "Klikk Sync én gang — emner, frister og undervisningstidspunkt holdes automatisk oppdatert.",
        ],
        "timetable_steps_en": [
            "Sign in to oslomet.instructure.com (or canvas.oslomet.no) and open your timetable.",
            "Install Study-OS Sync and connect the extension to your account from Sync Canvas on studyos.no.",
            "Click Sync once — courses, assignment deadlines, and lecture times stay updated automatically.",
        ],
        "faqs": [
            (
                "Virker Study-OS Sync med oslomet.instructure.com og norske emnekoder som ADØK1100?",
                "Ja. Study-OS Sync v{ext_version} støtter både oslomet.instructure.com og canvas.oslomet.no samt emnekoder med Æ, Ø og Å.",
            ),
            (
                "Kan OsloMet ØkAd-studenter bruke regnskaps- og økonomioppgavene i Study-OS?",
                "Ja! Kjernetemaene i norsk ØkAd (regnskap, bidragskalkyler, investering, mikro/makro, matematikk og organisasjonsatferd) er felles på tvers av OsloMet, BI, UiA og NHH.",
            ),
        ],
        "faqs_en": [
            (
                "Does Study-OS Sync work with oslomet.instructure.com and Norwegian course codes like ADØK1100?",
                "Yes. Study-OS Sync v{ext_version} supports both oslomet.instructure.com and canvas.oslomet.no as well as course codes containing Æ, Ø, and Å.",
            ),
            (
                "Can OsloMet ØkAd students use the accounting and economics drills in Study-OS?",
                "Yes! Core Norwegian business and economics topics (accounting, contribution margin, capital budgeting, micro/macro, math, and organizational behavior) overlap directly across OsloMet, BI, UiA, and NHH.",
            ),
        ],
    },
    {
        "slug": "canvas-lms",
        "lang": "en",
        "short": "Any Canvas LMS",
        "name": "Any Canvas LMS University (*.instructure.com)",
        "name_nb": "Alle Canvas LMS-universiteter (*.instructure.com)",
        "city": "Worldwide (Instructure Canvas)",
        "geo_region": "NO",
        "geo_placename": "Global / Norway",
        "canvas_host": "*.instructure.com",
        "canvas_url": "https://studyos.no/",
        "timetable_name": "TimeEdit, TP, Google Calendar & Apple Calendar (.ics)",
        "timetable_url": "https://studyos.no/?view=schedule",
        "exam_platform": "Canvas Quizzes, WISEflow, Inspera & Written Exams",
        "program_focus": "Economics, Accounting & Finance, Calculus, Python, Organizational Behavior & Custom PDFs",
        "program_focus_nb": "Økonomi, regnskap og finans, kalkulus, Python, organisasjonsatferd og egne PDF-er",
        "title": "Free Canvas LMS Sync & Exam Prep Workspace | Study-OS",
        "desc": (
            "Sync any Instructure Canvas (*.instructure.com) courses, modules & deadlines into a free "
            "study workspace with inline PDFs, FSRS & AI tutor."
        ),
        "desc_nb": (
            "Synk alle Instructure Canvas (*.instructure.com)-emner, moduler og frister inn i et gratis "
            "studieverktøy med lokal PDF-leser, FSRS og AI-veileder."
        ),
        "lead_en": (
            "Works with any university running Instructure Canvas (*.instructure.com): pull active courses, syllabus "
            "modules, and assignment deadlines in 1 click using your already signed-in tab — zero OAuth admin approval, "
            "zero passwords, and 100% free."
        ),
        "lead_nb": (
            "Bruker skolen din Canvas (*.instructure.com)? Study-OS Sync oppdager automatisk Canvas-fanen din, "
            "henter emner, moduler og frister med 1 klikk — uten passord eller admin-godkjenning."
        ),
        "course_mappings": [
            ("ACCT / FIN", "Financial Accounting & Corporate Finance", "acct-2527", "Accounting & Finance", "Balance sheets, cash flows, ratios, depreciation, NPV/IRR"),
            ("ECON 101 / 102", "Microeconomics & Macroeconomics", "econ-2522", "Economics I", "Supply & demand, elasticity, market structures, GDP & inflation"),
            ("MATH / CALC", "Calculus & Applied Mathematics", "math-2588", "Mathematics", "Derivatives, chain rule, multivariable optimization & Lagrange"),
            ("CS / PYTHON", "Python Programming & Data Analysis", "prog-3021", "Programming & Data", "Python fundamentals, Pandas data cleaning & visualization"),
            ("MGMT / OB", "Organizational Behavior & Leadership", "ob-2537", "OB & Leadership", "Leadership models, motivation, culture, power & teams"),
        ],
        "course_mappings_nb": [
            ("Finansregnskap & Bedriftsøkonomi", "Balanse, kontantstrøm, nøkkeltall, avskrivninger og NPV/IRR"),
            ("Mikro- og makroøkonomi", "Tilbud/etterspørsel, elastisitet, markedsformer, BNP og inflasjon"),
            ("Kalkulus & Anvendt matematikk", "Derivasjon, kjerneregelen, flervariabel optimering og Lagrange"),
            ("Python-programmering & Dataanalyse", "Python-grunnlag, datavask i Pandas og visualisering"),
            ("Organisasjonsatferd & Ledelse", "Ledelsesmodeller, motivasjon, kultur, makt og team"),
        ],
        "timetable_steps": [
            "Open your university's signed-in Canvas tab (any https://*.instructure.com or custom Norwegian Canvas host).",
            "Add Study-OS Sync and connect it to your account from Sync Canvas on studyos.no.",
            "Click Sync once — Study-OS auto-detects your school, imports active courses, modules & due dates, and refreshes quietly in the background.",
            "Drop your own lecture slides, past exams, or textbooks (up to 260 MB/PDF locally) for instant split-screen reading with in-PDF search.",
        ],
        "timetable_steps_nb": [
            "Åpne skolens innloggede Canvas-fane (hvilken som helst https://*.instructure.com eller norsk Canvas-domene).",
            "Legg til Study-OS Sync og koble den til kontoen din fra Sync Canvas på studyos.no.",
            "Klikk Sync én gang — Study-OS gjenkjenner lærestedet ditt automatisk, henter emner, moduler og frister, og holder dem oppdatert.",
            "Slipp egne forelesningsslides, tidligere eksamener eller pensumbøker (opptil 260 MB/PDF lokalt) for lynrask side-ved-side PDF-lesing med søk.",
        ],
        "faqs": [
            (
                "Does Study-OS Sync require my university IT department to approve an OAuth app?",
                "No. Study-OS Sync v{ext_version} runs inside your already signed-in browser tab using standard Canvas REST API same-origin requests. It never asks for your school password or copies cookies, so any student at any Canvas university can use it immediately.",
            ),
            (
                "How does Study-OS handle copyrighted university PDFs and textbooks?",
                "Study-OS never uploads or shares university PDFs publicly. Files you drop (up to 260 MB per PDF) stay strictly private inside your browser's local IndexedDB storage with instant inline rendering and in-PDF search.",
            ),
            (
                "Does it work with Google Calendar, Apple Calendar, TimeEdit, and TP?",
                "Yes. You can import any .ics timetable from Google Calendar, Apple Calendar, TimeEdit, or Norwegian TP, and Study-OS automatically builds a two-week circadian study plan around your classes and work hours.",
            ),
        ],
        "faqs_nb": [
            (
                "Krever Study-OS Sync at IT-avdelingen ved universitetet godkjenner en OAuth-app?",
                "Nei. Study-OS Sync v{ext_version} kjører lokalt i din allerede innloggede nettleserfane med vanlige same-origin Canvas API-kall. Utvidelsen ber aldri om skolepassordet ditt og kopierer aldri cookies.",
            ),
            (
                "Hvordan håndterer Study-OS opphavsrettsbeskyttede PDF-er og pensumbøker?",
                "Study-OS laster aldri opp eller deler PDF-ene dine offentlig. Filer du slipper inn (opptil 260 MB per PDF) lagres strengt privat lokalt i nettleserens IndexedDB med umiddelbar visning og fulltekstsøk.",
            ),
            (
                "Fungerer det med Google Calendar, Apple Calendar, TimeEdit og TP?",
                "Ja. Du kan importere enhver .ics-timeplan fra Google Calendar, Apple Calendar, TimeEdit eller norsk TP, og Study-OS bygger en to-ukers døgnrytmebasert leseplan rundt forelesninger og deltidsjobb.",
            ),
        ],
    },
]

# Additional Norwegian Canvas hosts natively supported in canvas-sync-extension/manifest.json
EXTRA_NORWEGIAN_SCHOOLS: list[tuple[str, str, str, str]] = [
    ("Universitetet i Stavanger (UiS)", "canvas.uis.no", "TimeEdit / .ics", "Økonomi, ingeniør, data & samfunnsfag"),
    ("UiT Norges arktiske universitet", "canvas.uit.no", "TimeEdit / TP (.ics)", "Handelshøgskolen, realfag & informatikk"),
    ("Universitetet i Sørøst-Norge (USN)", "canvas.usn.no", "TimeEdit / .ics", "ØkAd, finans, IT & ledelse"),
    ("NMBU (Ås)", "canvas.nmbu.no", "TimeEdit / .ics", "Økonomi, datavitenskap & matematikk"),
    ("Høgskulen på Vestlandet (HVL)", "canvas.hvl.no", "TimeEdit / .ics", "Økonomi, ingeniør & datafag"),
    ("Høyskolen Kristiania", "canvas.kristiania.no", "TimeEdit / .ics", "Økonomi, ledelse, markedsføring & IT"),
]

EXTRA_NORWEGIAN_SCHOOLS_EN: list[tuple[str, str]] = [
    ("University of Stavanger (UiS)", "Economics, Engineering, CS & Social Sciences"),
    ("UiT The Arctic University of Norway", "Business School, Sciences & Informatics"),
    ("University of South-Eastern Norway (USN)", "Business (ØkAd), Finance, IT & Leadership"),
    ("NMBU (Ås)", "Economics, Data Science & Mathematics"),
    ("Western Norway University of Applied Sciences (HVL)", "Economics, Engineering & Computing"),
    ("Kristiania University College", "Economics, Leadership, Marketing & IT"),
]


GPA_FAQS: list[tuple[str, str]] = [
    (
        "Hvordan regnes karaktersnitt på universitet og høyskole i Norge (A–F)?",
        "I norsk høyere utdanning regnes karaktersnitt som et studiepoengvektet gjennomsnitt der A = 5, B = 4, C = 3, D = 2 og E = 1. Hver tallkarakter ganges med antall studiepoeng (f.eks. 7,5 eller 10 stp), summeres, og deles på totalt antall beståtte graderte studiepoeng.",
    ),
    (
        "Teller Bestått / Ikke bestått (Pass/Fail) på karaktersnittet?",
        "Nei. Emner vurdert med Bestått / Ikke bestått (som enkelte ex.phil.- eller praksisemner) gir studiepoeng, men inngår ikke i beregningen av karaktersnitt til masteropptak ved BI, NHH, NTNU, UiO eller UiA.",
    ),
    (
        "Hvilket karaktersnitt trenger man for masteropptak (MSc / siviløkonom)?",
        "De fleste norske masterprogrammer krever minimum C (2,5–3,0) som formelt minstekrav, mens populære programmer som siviløkonom / MSc på NHH, BI og NTNU ofte har konkurransepoeng rundt 3,7–4,3 (B-nivå). Bruk målsnitt-kalkulatoren over for å se hva du må få på gjenstående emner.",
    ),
    (
        "Lagres karakterene mine på en server?",
        "Nei. Alt beregnes lokalt i nettleseren din og lagres kun i din egen nettleser (localStorage) — ingen konto, ingen reklame, ingen sporing.",
    ),
]

GPA_FAQS_EN: list[tuple[str, str]] = [
    (
        "How is university GPA calculated in Norway (A–F ECTS scale)?",
        "In Norwegian higher education, GPA is an ECTS credit-weighted average where A = 5, B = 4, C = 3, D = 2, and E = 1. Each numerical grade is multiplied by its ECTS credits (e.g. 7.5 or 10 ECTS), summed, and divided by total passed graded credits.",
    ),
    (
        "Do Pass / Fail courses count toward your GPA?",
        "No. Courses graded Pass / Fail (such as certain ex.phil. or internship modules) award ECTS credits toward your degree, but are excluded from GPA calculations for MSc admission at BI, NHH, NTNU, UiO, and UiA.",
    ),
    (
        "What GPA do you need for MSc admission in Norway (BI, NHH, NTNU)?",
        "Most Norwegian MSc programs require a formal minimum of C (2.5–3.0), while competitive programs such as MSc / Siviløkonom at NHH, BI, and NTNU typically have admission cutoffs around 3.7–4.3 (B average). Use the target planner above to calculate what you need on remaining credits.",
    ),
    (
        "Are my grades saved on a server?",
        "No. Everything is calculated locally in your browser and saved only to your own browser storage (localStorage) — no account, no ads, and no tracking.",
    ),
]

COMPARE_FAQS: list[tuple[str, str]] = [
    (
        "Should I replace Notion or Obsidian with Study-OS?",
        "Not necessarily. Notion and Obsidian are still better for writing long-form essays, group project wikis, and personal note gardens. Study-OS shines during exam prep: syncing Canvas/TimeEdit/TP automatically, running timed WISEflow/active-recall sessions, reading PDFs side-by-side instantly, and tracking study debt.",
    ),
    (
        "How is Study-OS different from Anki or Quizlet?",
        "Anki is unbeatable for pure vocabulary/medical flashcard memorization. Study-OS uses FSRS spaced repetition like Anki, but adds multi-step calculation & WISEflow FLOWmulti worksheets, 1-click Canvas + TimeEdit/TP timetable sync, instant inline PDF pages, and circadian focus-tier scheduling.",
    ),
    (
        "Why is Study-OS free when Quizlet Plus, Studocu, and Norwegian exam portals charge monthly?",
        "Study-OS is an independent open-source student project built in Oslo with lightweight Cloudflare & static browser architecture (PDFs stay local in your browser), keeping operating costs near zero with no ads or paywalls.",
    ),
]

COMPARE_FAQS_NB: list[tuple[str, str]] = [
    (
        "Bør jeg erstatte Notion eller Obsidian med Study-OS?",
        "Ikke nødvendigvis. Notion og Obsidian er fortsatt best til lange oppgaver, gruppewikier og egne notatsamlinger. Study-OS skinner i eksamensoppkjøringen: automatisk Canvas/TimeEdit/TP-synk, tidsstyrte WISEflow- og aktiv-gjenkallingsøkter, lynrask side-ved-side PDF-lesing og sporing av studieetterslep.",
    ),
    (
        "Hvordan skiller Study-OS seg fra Anki og Quizlet?",
        "Anki er uovertruffen til ren glose- og medisinpugging med flashcards. Study-OS bruker FSRS-repetisjon som Anki, men legger til flertrinns regneoppgaver og WISEflow FLOWmulti-ark, 1-klikks Canvas- og TimeEdit/TP-synk, lokal PDF-leser og døgnrytmebasert studieplan.",
    ),
    (
        "Hvorfor er Study-OS gratis når Quizlet Plus, Studocu og norske eksamensportaler tar månedspris?",
        "Study-OS er et uavhengig åpen kildekode-prosjekt laget i Oslo med lettvekts Cloudflare- og lokal nettleserarkitektur (PDF-er blir liggende lokalt), som holder driftskostnadene nær null uten reklame eller betalingsmur.",
    ),
]


def _breadcrumb_ld(base: str, crumbs: list[tuple[str, str]]) -> dict[str, Any]:
    return {
        "@type": "BreadcrumbList",
        "itemListElement": [
            {
                "@type": "ListItem",
                "position": idx + 1,
                "name": name,
                "item": url if url.startswith("http") else f"{base}/{url.lstrip('/')}",
            }
            for idx, (name, url) in enumerate(crumbs)
        ],
    }


def _publisher_ld(base: str) -> dict[str, Any]:
    return {
        "@type": "Organization",
        "name": "Study-OS",
        "url": f"{base}/",
        "logo": {
            "@type": "ImageObject",
            "url": f"{base}/pwa/icon-192-v2.png",
            "width": 192,
            "height": 192,
        },
    }


def _fmt_faq_answer(ans: str, ext_version: str) -> str:
    return ans.replace("{ext_version}", ext_version)


def generate_growth_seo_pages(
    out_dir: Path,
    base: str,
    total_qs: int,
    ref_count: int,
    seo_theme_script: str,
    seo_page_style: str = "",
    *,
    catalog: list[dict[str, Any]] | None = None,
    ext_version: str = "1.9.0",
    seo_css_root: str = "./seo.css",
    seo_css_sub: str = "../seo.css",
    i18n_js_root: str = "./js/i18n.js",
    i18n_js_sub: str = "../js/i18n.js",
    today_iso: str = "",
) -> list[tuple[str, str, str]]:
    """Generate multi-university hubs, free GPA calculator micro-tool, and honest comparison page.

    Returns list of (url, priority, changefreq) tuples to append to sitemap.xml.
    """
    today = today_iso or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    course_by_id = {str(c.get("courseId") or ""): c for c in (catalog or []) if c.get("courseId")}
    sitemap_entries: list[tuple[str, str, str]] = []
    uni_dir = out_dir / "uni"
    uni_dir.mkdir(parents=True, exist_ok=True)
    total_qs_nb = f"{total_qs:,}".replace(",", " ")

    # 1. Individual University Hub Pages (`/uni/<slug>.html`) — Unique Data Layer pSEO 2.0
    for uni in UNIVERSITIES:
        slug = uni["slug"]
        page_lang = uni.get("lang", "nb")
        is_nb = page_lang == "nb"
        og_locale = "nb_NO" if is_nb else "en_US"
        og_locale_alt = "en_GB" if is_nb else "nb_NO"
        page_url = f"{base}/uni/{slug}.html"
        siblings = [u for u in UNIVERSITIES if u["slug"] != slug]
        sibling_links = "".join(
            f'<a class="ghost-btn" href="./{escape(s["slug"], quote=True)}.html">{escape(s["short"])}</a>'
            for s in siblings
        )

        alt_mappings = uni.get("course_mappings_en" if is_nb else "course_mappings_nb") or []
        mapping_rows_parts: list[str] = []
        for idx_m, (code, cname, cid, bank_lbl, topics) in enumerate(uni["course_mappings"]):
            live_c = course_by_id.get(cid)
            live_qs = int(live_c.get("questionCount") or 0) if live_c else 0
            label_en = f"{bank_lbl} ({live_qs} Qs)" if live_qs else bank_lbl
            label_nb = f"{bank_lbl} ({live_qs} oppg.)" if live_qs else bank_lbl
            alt_cname, alt_topics = alt_mappings[idx_m] if idx_m < len(alt_mappings) else (cname, topics)
            if is_nb:
                cname_en, cname_nb = alt_cname, cname
                topics_en, topics_nb = alt_topics, topics
                cname_ssr, topics_ssr, bank_ssr = cname_nb, topics_nb, label_nb
            else:
                cname_en, cname_nb = cname, alt_cname
                topics_en, topics_nb = topics, alt_topics
                cname_ssr, topics_ssr, bank_ssr = cname_en, topics_en, label_en
            mapping_rows_parts.append(
                f"""          <tr>
            <td><strong>{escape(code)}</strong></td>
            <td data-i18n-en="{escape(cname_en, quote=True)}" data-i18n-nb="{escape(cname_nb, quote=True)}">{escape(cname_ssr)}</td>
            <td><a href="../courses/{escape(cid, quote=True)}.html" data-i18n-en="{escape(label_en, quote=True)}" data-i18n-nb="{escape(label_nb, quote=True)}">{escape(bank_ssr)}</a></td>
            <td data-i18n-en="{escape(topics_en, quote=True)}" data-i18n-nb="{escape(topics_nb, quote=True)}">{escape(topics_ssr)}</td>
          </tr>\n"""
            )
        mapping_rows = "".join(mapping_rows_parts)

        alt_steps = uni.get("timetable_steps_en" if is_nb else "timetable_steps_nb") or []
        steps_parts: list[str] = []
        for i, step in enumerate(uni["timetable_steps"]):
            alt_step = alt_steps[i] if i < len(alt_steps) else step
            step_nb, step_en = (step, alt_step) if is_nb else (alt_step, step)
            step_ssr = step_nb if is_nb else step_en
            lbl_ssr = f"Steg {i + 1}:" if is_nb else f"Step {i + 1}:"
            steps_parts.append(
                f'        <li><strong data-i18n-nb="Steg {i + 1}:" data-i18n-en="Step {i + 1}:">{lbl_ssr}</strong> '
                f'<span data-i18n-nb="{escape(step_nb, quote=True)}" data-i18n-en="{escape(step_en, quote=True)}">{escape(step_ssr)}</span></li>\n'
            )
        steps_html = "".join(steps_parts)

        resolved_faqs = [(q, _fmt_faq_answer(a, ext_version)) for q, a in uni["faqs"]]
        alt_faqs_raw = uni.get("faqs_en" if is_nb else "faqs_nb") or []
        resolved_alt_faqs = [(q, _fmt_faq_answer(a, ext_version)) for q, a in alt_faqs_raw]
        faq_parts: list[str] = []
        for idx_f, (q, a) in enumerate(resolved_faqs):
            aq, aa = resolved_alt_faqs[idx_f] if idx_f < len(resolved_alt_faqs) else (q, a)
            q_nb, q_en = (q, aq) if is_nb else (aq, q)
            a_nb, a_en = (a, aa) if is_nb else (aa, a)
            q_ssr, a_ssr = (q_nb, a_nb) if is_nb else (q_en, a_en)
            faq_parts.append(
                f'        <details><summary data-i18n-nb="{escape(q_nb, quote=True)}" data-i18n-en="{escape(q_en, quote=True)}">{escape(q_ssr)}</summary>'
                f'<p data-i18n-nb="{escape(a_nb, quote=True)}" data-i18n-en="{escape(a_en, quote=True)}">{escape(a_ssr)}</p></details>\n'
            )
        faq_html = "".join(faq_parts)

        tt_url = uni["timetable_url"]
        tt_rel = "noopener nofollow" if "?view=" in tt_url else "noopener"

        howto_name = (
            f"Slik synker du {uni['short']} Canvas og {uni['timetable_name']} til Study-OS"
            if is_nb
            else f"How to sync {uni['short']} Canvas and {uni['timetable_name']} to Study-OS"
        )
        json_ld = {
            "@context": "https://schema.org",
            "@graph": [
                _breadcrumb_ld(base, [
                    ("Study-OS", f"{base}/"),
                    ("Universiteter" if is_nb else "Universities", f"{base}/universities.html"),
                    (uni["short"], page_url),
                ]),
                {
                    "@type": "WebPage",
                    "@id": f"{page_url}#webpage",
                    "url": page_url,
                    "name": uni["title"],
                    "description": uni["desc"],
                    "image": f"{base}/{'og-image-nb.png' if is_nb else 'og-image.png'}?v=3",
                    "dateModified": today,
                    "inLanguage": ["nb", "en"] if is_nb else ["en", "nb"],
                    "about": [uni["name"], "Canvas LMS", uni["timetable_name"], "Eksamensøving" if is_nb else "Exam Preparation"],
                    "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
                    "publisher": _publisher_ld(base),
                },
                {
                    "@type": "HowTo",
                    "name": howto_name,
                    "totalTime": "PT1M",
                    "step": [
                        {"@type": "HowToStep", "position": i + 1, "text": step}
                        for i, step in enumerate(uni["timetable_steps"])
                    ],
                },
                {
                    "@type": "FAQPage",
                    "mainEntity": [
                        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                        for q, a in resolved_faqs
                    ],
                },
            ],
        }

        short_u = uni["short"]
        name_nb = uni.get("name_nb") or uni["name"]
        name_en = uni.get("name_en") or uni["name"]
        eyebrow_nb = f"{name_nb} · {uni['canvas_host']} · {uni['timetable_name']}"
        eyebrow_en = f"{name_en} · {uni['canvas_host']} · {uni['timetable_name']}"
        focus_nb = uni.get("program_focus_nb") or uni["program_focus"]
        focus_en = uni.get("program_focus_en") or uni["program_focus"]

        h1_nb = f"Study-OS for {short_u}-studenter — Canvas- og timeplansynk" if is_nb else "Study-OS for alle Canvas-universiteter — Canvas- og timeplansynk"
        h1_en = f"Study-OS for {short_u} Students — Canvas & Timetable Sync"
        acu_lbl_nb, acu_lbl_en = "Kort oppsummert:", "Quick summary:"
        acu_nb_plain = (
            f"Study-OS kobler seg direkte til {uni['canvas_host']} og {uni['timetable_name']} med 1 klikk "
            f"(uten passord), matcher {short_u}-emner til {total_qs_nb} gratis øvingsoppgaver og {ref_count} formelark, "
            f"og inkluderer lokal PDF-leser og AI-veileder."
        )
        acu_en_plain = (
            f"Study-OS connects directly to {uni['canvas_host']} and {uni['timetable_name']} in 1 click "
            f"(zero passwords copied), matches {short_u} courses to {total_qs:,} free practice questions and {ref_count} formula sheets, "
            f"and includes an instant inline PDF reader and AI tutor."
        )
        acu_ssr_inner = (
            f"Study-OS kobler seg direkte til <code>{escape(uni['canvas_host'])}</code> og <strong>{escape(uni['timetable_name'])}</strong> med 1 klikk "
            f"(uten passord), matcher {escape(short_u)}-emner til <strong>{total_qs_nb} gratis øvingsoppgaver</strong> og <strong>{ref_count} formelark</strong>, "
            f"og inkluderer lokal PDF-leser og AI-veileder."
            if is_nb
            else f"Study-OS connects directly to <code>{escape(uni['canvas_host'])}</code> and <strong>{escape(uni['timetable_name'])}</strong> in 1 click "
            f"(zero passwords copied), matches {escape(short_u)} courses to <strong>{total_qs:,} free practice questions</strong> &amp; <strong>{ref_count} formula sheets</strong>, "
            f"and includes an instant inline PDF reader and AI tutor."
        )

        emnebase_qs = f"?uni={slug}" if slug != "canvas-lms" else ""
        past_hash = f"#{slug}" if slug != "canvas-lms" else ""
        cta_emnebase_nb = f"{short_u} Emnebase & Stryk %" if slug != "canvas-lms" else "Emnebase & Stryk %"
        cta_emnebase_en = f"{short_u} Course Grades & Fail %" if slug != "canvas-lms" else "Course Grades & Fail %"

        courses_eyebrow_nb = f"Automatisk matchede øvingsbanker · {focus_nb}"
        courses_eyebrow_en = f"Auto-matched syllabus banks · {focus_en}"
        courses_h2_nb = f"Populære {short_u}-emner matchet i Study-OS" if is_nb else "Populære Canvas-emner matchet i Study-OS"
        courses_h2_en = f"Popular {short_u} courses matched on Study-OS"
        courses_p_nb = f"Når du synker {short_u} Canvas-fanen din, legger Study-OS emnene øverst på Hjem og kobler overlappende temaer direkte til våre interaktive oppgavebanker og formelark:"
        courses_p_en = f"When you sync your {short_u} Canvas tab, Study-OS places your courses right at the top of Home and links overlapping topics directly to our interactive practice banks & formula sheets:"

        setup_eyebrow_nb = f"Oppsett på 30 sekunder · {uni['exam_platform']}"
        setup_eyebrow_en = f"30-second setup · {uni['exam_platform']}"
        setup_h2_nb = f"Slik synker du {short_u} Canvas og {uni['timetable_name']}"
        setup_h2_en = f"How to sync {short_u} Canvas & {uni['timetable_name']}"

        faq_h2_nb = f"{short_u} — Ofte stilte spørsmål"
        faq_h2_en = f"{short_u} — Frequently Asked Questions"
        foot_nb = f"Study-OS · Uavhengig studentprosjekt i Norge (ikke offisielt tilknyttet {name_nb})."
        foot_en = f"Study-OS · Independent student project in Norway (not officially affiliated with {name_en})."

        html = f"""<!doctype html>
<html lang="{escape(page_lang, quote=True)}" data-i18n-source="{escape(page_lang, quote=True)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{escape(uni['desc'], quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="geo.region" content="{escape(uni['geo_region'], quote=True)}">
  <meta name="geo.placename" content="{escape(uni['geo_placename'], quote=True)}">
  <link rel="canonical" href="{escape(page_url, quote=True)}">
  <link rel="alternate" type="text/markdown" href="{base}/uni/{escape(slug, quote=True)}.md" title="{escape(short_u, quote=True)} Guide (Markdown)">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:locale" content="{og_locale}">
  <meta property="og:locale:alternate" content="{og_locale_alt}">
  <meta property="og:url" content="{escape(page_url, quote=True)}">
  <meta property="og:title" content="{escape(uni['title'], quote=True)}">
  <meta property="og:description" content="{escape(uni['desc'], quote=True)}">
  <meta property="og:image" content="{base}/{'og-image-nb.png' if is_nb else 'og-image.png'}?v=3">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Study-OS for {escape(short_u, quote=True)} — Canvas LMS and Timetable Sync">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(uni['title'], quote=True)}">
  <meta name="twitter:description" content="{escape(uni['desc'], quote=True)}">
  <meta name="twitter:image" content="{base}/{'og-image-nb.png' if is_nb else 'og-image.png'}?v=3">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
{seo_theme_script}
  <title>{escape(uni['title'])}</title>
  <link rel="shortcut icon" href="/favicon.ico?v=3">
  <link rel="icon" href="/favicon.ico?v=3" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-48-v3.png" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-96-v3.png" sizes="96x96">
  <link rel="icon" type="image/png" href="/pwa/favicon-192-v3.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/pwa/icon-192-v2.png">
  <link rel="stylesheet" href="{escape(seo_css_sub, quote=True)}">
  <script src="{escape(i18n_js_sub, quote=True)}" defer></script>
  <script type="application/ld+json">{json.dumps(json_ld, ensure_ascii=False)}</script>
</head>
<body>
  <main class="seo-shell">
    <nav class="seo-nav" aria-label="Breadcrumb">
      <div class="seo-cta-row">
        <a href="../" class="ghost-btn" data-i18n-nb="← Åpne Study-OS" data-i18n-en="← Open Study-OS">{'← Åpne Study-OS' if is_nb else '← Open Study-OS'}</a>
        <a href="../universities.html" class="ghost-btn" data-i18n-nb="Alle universiteter" data-i18n-en="All Universities">{'Alle universiteter' if is_nb else 'All Universities'}</a>
        <a href="../gpa-calculator.html" class="ghost-btn" data-i18n-nb="Karaktersnitt" data-i18n-en="GPA Calculator">{'Karaktersnitt' if is_nb else 'GPA Calculator'}</a>
      </div>
      <div class="seo-nav-right">
        <span class="badge">{escape(short_u)} · {escape(uni['city'])}</span>
        {lang_pill_html(page_lang)}
      </div>
    </nav>

    <article class="panel seo-hero">
      <span class="eyebrow" data-i18n-nb="{escape(eyebrow_nb, quote=True)}" data-i18n-en="{escape(eyebrow_en, quote=True)}">{escape(eyebrow_nb if is_nb else eyebrow_en)}</span>
      <h1 data-i18n-nb="{escape(h1_nb, quote=True)}" data-i18n-en="{escape(h1_en, quote=True)}">{escape(h1_nb if is_nb else h1_en)}</h1>
      <div class="seo-acu">
        <strong data-i18n-nb="{acu_lbl_nb}" data-i18n-en="{acu_lbl_en}">{acu_lbl_nb if is_nb else acu_lbl_en}</strong>
        <span data-i18n-nb="{escape(acu_nb_plain, quote=True)}" data-i18n-en="{escape(acu_en_plain, quote=True)}">{acu_ssr_inner}</span>
      </div>
      <p class="seo-lead" data-i18n-nb="{escape(uni['lead_nb'], quote=True)}" data-i18n-en="{escape(uni['lead_en'], quote=True)}">{escape(uni['lead_nb'] if is_nb else uni['lead_en'])}</p>
      <div class="seo-cta-row">
        <a class="primary-btn btn-lg" href="../" data-i18n-nb="Åpne Study-OS →" data-i18n-en="Open Study-OS Workspace →">{'Åpne Study-OS →' if is_nb else 'Open Study-OS Workspace →'}</a>
        <a class="ghost-btn btn-lg" href="../emnebase.html{escape(emnebase_qs, quote=True)}" data-i18n-nb="{escape(cta_emnebase_nb, quote=True)}" data-i18n-en="{escape(cta_emnebase_en, quote=True)}">{escape(cta_emnebase_nb if is_nb else cta_emnebase_en)}</a>
        <a class="ghost-btn btn-lg" href="../tidligere-eksamener.html{escape(past_hash, quote=True)}" data-i18n-nb="Tidligere eksamener" data-i18n-en="Past Exams">{'Tidligere eksamener' if is_nb else 'Past Exams'}</a>
        <a class="ghost-btn btn-lg" href="../?import_exam=1&amp;school={escape(short_u, quote=True)}" rel="nofollow" data-i18n-nb="Øv på eksamens-PDF" data-i18n-en="Practice Own Exam PDF">{'Øv på eksamens-PDF' if is_nb else 'Practice Own Exam PDF'}</a>
        <a class="ghost-btn btn-lg" href="{CHROME_WEB_STORE_URL}" target="_blank" rel="noopener">Chrome Sync</a>
      </div>
      <div class="seo-stats">
        <div class="seo-stat"><strong><a href="{escape(uni['canvas_url'], quote=True)}" target="_blank" rel="noopener">{escape(uni['canvas_host'])} ↗</a></strong><small data-i18n-nb="Offisiell Canvas-innlogging" data-i18n-en="Official Canvas login">{'Offisiell Canvas-innlogging' if is_nb else 'Official Canvas login'}</small></div>
        <div class="seo-stat"><strong><a href="{escape(tt_url, quote=True)}" target="_blank" rel="{tt_rel}">{escape(uni['timetable_name'].split(' ')[0])} ↗</a></strong><small data-i18n-nb="Offisiell timeplan (.ics / 1-klikk)" data-i18n-en="Official timetable (.ics / 1-click)">{'Offisiell timeplan (.ics / 1-klikk)' if is_nb else 'Official timetable (.ics / 1-click)'}</small></div>
        <div class="seo-stat"><strong>{total_qs_nb if is_nb else f'{total_qs:,}'}</strong><small data-i18n-nb="Øvingsoppgaver" data-i18n-en="Practice questions">{'Øvingsoppgaver' if is_nb else 'Practice questions'}</small></div>
        <div class="seo-stat"><strong>0 kr</strong><small data-i18n-nb="Gratis · GDPR EU · Ingen reklame" data-i18n-en="Free · GDPR EU · No ads">{'Gratis · GDPR EU · Ingen reklame' if is_nb else 'Free · GDPR EU · No ads'}</small></div>
      </div>
    </article>

    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n-nb="{escape(courses_eyebrow_nb, quote=True)}" data-i18n-en="{escape(courses_eyebrow_en, quote=True)}">{escape(courses_eyebrow_nb if is_nb else courses_eyebrow_en)}</span>
      <h2 data-i18n-nb="{escape(courses_h2_nb, quote=True)}" data-i18n-en="{escape(courses_h2_en, quote=True)}">{escape(courses_h2_nb if is_nb else courses_h2_en)}</h2>
      <p data-i18n-nb="{escape(courses_p_nb, quote=True)}" data-i18n-en="{escape(courses_p_en, quote=True)}">{escape(courses_p_nb if is_nb else courses_p_en)}</p>
      <div class="uni-table-wrap">
        <table class="uni-table">
          <thead>
            <tr>
              <th data-i18n-nb="{escape(short_u, quote=True)}-kode" data-i18n-en="{escape(short_u, quote=True)} Code">{escape(f'{short_u}-kode' if is_nb else f'{short_u} Code')}</th>
              <th data-i18n-nb="Emne" data-i18n-en="Course">{'Emne' if is_nb else 'Course'}</th>
              <th data-i18n-nb="Matchet Study-OS-bank" data-i18n-en="Matched Study-OS Bank">{'Matchet Study-OS-bank' if is_nb else 'Matched Study-OS Bank'}</th>
              <th data-i18n-nb="Overlappende eksamenstemaer" data-i18n-en="Overlapping Exam Topics">{'Overlappende eksamenstemaer' if is_nb else 'Overlapping Exam Topics'}</th>
            </tr>
          </thead>
          <tbody>
{mapping_rows}          </tbody>
        </table>
      </div>
    </section>

    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n-nb="{escape(setup_eyebrow_nb, quote=True)}" data-i18n-en="{escape(setup_eyebrow_en, quote=True)}">{escape(setup_eyebrow_nb if is_nb else setup_eyebrow_en)}</span>
      <h2 data-i18n-nb="{escape(setup_h2_nb, quote=True)}" data-i18n-en="{escape(setup_h2_en, quote=True)}">{escape(setup_h2_nb if is_nb else setup_h2_en)}</h2>
      <ol class="seo-steps">
{steps_html}      </ol>
      <div class="seo-cta-row" style="margin-top:12px">
        <a class="ghost-btn" href="{escape(uni['canvas_url'], quote=True)}" target="_blank" rel="noopener" data-i18n-nb="Åpne {escape(short_u, quote=True)} Canvas ↗" data-i18n-en="Open {escape(short_u, quote=True)} Canvas ↗">{escape(f'Åpne {short_u} Canvas ↗' if is_nb else f'Open {short_u} Canvas ↗')}</a>
        <a class="ghost-btn" href="{escape(tt_url, quote=True)}" target="_blank" rel="{tt_rel}" data-i18n-nb="Åpne {escape(uni['timetable_name'], quote=True)} ↗" data-i18n-en="Open {escape(uni['timetable_name'], quote=True)} ↗">{escape(f"Åpne {uni['timetable_name']} ↗" if is_nb else f"Open {uni['timetable_name']} ↗")}</a>
        <a class="ghost-btn" href="../bi-canvas-timeedit-sync.html" data-i18n-nb="Full utvidelsesguide" data-i18n-en="Full Extension Guide">{'Full utvidelsesguide' if is_nb else 'Full Extension Guide'}</a>
      </div>
    </section>

    <section style="margin-bottom:16px">
      <h2 style="margin:0 0 6px" data-i18n-nb="{escape(faq_h2_nb, quote=True)}" data-i18n-en="{escape(faq_h2_en, quote=True)}">{escape(faq_h2_nb if is_nb else faq_h2_en)}</h2>
      <div class="seo-faq">
{faq_html}      </div>
    </section>

    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n-nb="Støttede universiteter og verktøy" data-i18n-en="Supported universities &amp; tools">{'Støttede universiteter og verktøy' if is_nb else 'Supported universities &amp; tools'}</span>
      <h2 data-i18n-nb="Utforsk andre universitetsguider på Study-OS" data-i18n-en="Explore other university guides on Study-OS">{'Utforsk andre universitetsguider på Study-OS' if is_nb else 'Explore other university guides on Study-OS'}</h2>
      <div class="seo-cta-row" style="margin-top:8px">
        <a class="ghost-btn" href="../bi-oslo.html">BI Oslo</a>
        {sibling_links}
        <a class="ghost-btn" href="../emnebase.html" data-i18n-nb="Emnebase (1 600+ emner og eksamener)" data-i18n-en="Course Grades (1,600+ Courses &amp; Past Exams)">{'Emnebase (1 600+ emner og eksamener)' if is_nb else 'Course Grades (1,600+ Courses &amp; Past Exams)'}</a>
        <a class="ghost-btn" href="../emnebase.html?mode=intl&amp;partner={escape(uni['short'], quote=True)}" data-i18n-nb="Utveksling &amp; Sommerskole EV ({escape(uni['short'])})" data-i18n-en="Exchange &amp; Summer EV ({escape(uni['short'])})">{f'Utveksling & Sommerskole EV ({uni["short"]})' if is_nb else f'Exchange & Summer EV ({uni["short"]})'}</a>
        <a class="ghost-btn" href="../python-sandbox.html" data-i18n-nb="Python-øving i nettleseren" data-i18n-en="In-Browser Python Sandbox">{'Python-øving i nettleseren' if is_nb else 'In-Browser Python Sandbox'}</a>
        <a class="ghost-btn" href="../exchange-gpa-converter.html" data-i18n-nb="Utvekslings-GPA kalkulator" data-i18n-en="Exchange GPA Converter">{'Utvekslings-GPA kalkulator' if is_nb else 'Exchange GPA Converter'}</a>
        <a class="ghost-btn" href="../tidligere-eksamener.html" data-i18n-nb="Tidligere eksamensoppgaver" data-i18n-en="Past Exam Archives">{'Tidligere eksamensoppgaver' if is_nb else 'Past Exam Archives'}</a>
        <a class="ghost-btn" href="../wiseflow-practice.html" data-i18n-nb="WISEflow-eksamener" data-i18n-en="WISEflow Exams">{'WISEflow-eksamener' if is_nb else 'WISEflow Exams'}</a>
        <a class="ghost-btn" href="../compare.html">Study-OS vs Notion &amp; Anki</a>
      </div>
    </section>

    <footer class="seo-foot">
      <span data-i18n-nb="{escape(foot_nb, quote=True)}" data-i18n-en="{escape(foot_en, quote=True)}">{escape(foot_nb if is_nb else foot_en)}</span>
      <nav aria-label="{'Bunnlenker' if is_nb else 'Footer links'}">
        <a href="../">App</a>
        <a href="../{'velkommen.html' if is_nb else 'welcome.html'}" data-i18n-nb="Omvisning" data-i18n-en="Tour">{'Omvisning' if is_nb else 'Tour'}</a>
        <a href="../emnebase.html" data-i18n-nb="Emnebase" data-i18n-en="Course Grades">{'Emnebase' if is_nb else 'Course Grades'}</a>
        <a href="../tidligere-eksamener.html" data-i18n-nb="Tidligere eksamener" data-i18n-en="Past Exams">{'Tidligere eksamener' if is_nb else 'Past Exams'}</a>
        <a href="../universities.html" data-i18n-nb="Universiteter" data-i18n-en="Universities">{'Universiteter' if is_nb else 'Universities'}</a>
        <a href="../norsk.html" lang="nb">Norsk</a>
        <a href="../gpa-calculator.html" data-i18n-nb="Karaktersnitt" data-i18n-en="GPA Calculator">{'Karaktersnitt' if is_nb else 'GPA Calculator'}</a>
        <a href="../compare.html" data-i18n-nb="Sammenlign" data-i18n-en="Compare">{'Sammenlign' if is_nb else 'Compare'}</a>
        <a href="../bi-canvas-timeedit-sync.html">Canvas Sync</a>
        <a href="../notes.html" data-i18n-nb="Notater" data-i18n-en="Notes">{'Notater' if is_nb else 'Notes'}</a>
        <a href="../privacy.html" data-i18n-nb="Personvern" data-i18n-en="Privacy">{'Personvern' if is_nb else 'Privacy'}</a>
        <a href="../terms.html" data-i18n-nb="Vilkår" data-i18n-en="Terms">{'Vilkår' if is_nb else 'Terms'}</a>
      </nav>
    </footer>
  </main>
</body>
</html>
"""
        (uni_dir / f"{slug}.html").write_text(html, encoding="utf-8")
        sitemap_entries.append((page_url, "0.85", "weekly"))

    # 1B. Clean `/uni/index.html` fallback (prevents GitHub Pages `/uni` -> `/uni/` 301->404 without duplicating `/universities.html`)
    uni_index_links = "".join(
        f'        <a class="ghost-btn" href="./{escape(u["slug"], quote=True)}.html" '
        f'data-i18n-en="{escape(u.get("name_en") or u["name"], quote=True)}" '
        f'data-i18n-nb="{escape(u.get("name_nb") or u["name"], quote=True)}">'
        f'{escape(u.get("name_en") or u["name"])}</a>\n'
        for u in UNIVERSITIES
    )
    uni_index_html = f"""<!doctype html>
<html lang="en" data-i18n-source="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, follow">
  <link rel="canonical" href="{base}/universities.html">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
{seo_theme_script}
  <title>University Guides Directory · Study-OS</title>
  <link rel="shortcut icon" href="/favicon.ico?v=3">
  <link rel="icon" href="/favicon.ico?v=3" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-48-v3.png" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-96-v3.png" sizes="96x96">
  <link rel="icon" type="image/png" href="/pwa/favicon-192-v3.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/pwa/icon-192-v2.png">
  <link rel="stylesheet" href="{escape(seo_css_sub, quote=True)}">
  <script src="{escape(i18n_js_sub, quote=True)}" defer></script>
</head>
<body>
  <a class="skip-link" href="#main-content" data-i18n-en="Skip to main content" data-i18n-nb="Hopp til hovedinnhold">Skip to main content</a>
  <div class="nf-shell">
    <header>
      <nav class="seo-nav" aria-label="Breadcrumb">
        <a href="../" class="ghost-btn" data-i18n-en="← Open Study-OS" data-i18n-nb="← Åpne Study-OS">← Open Study-OS</a>
        <div class="seo-nav-right">
          <span class="badge" data-i18n-en="University Guides" data-i18n-nb="Universitetsguider">University Guides</span>
          {lang_pill_html("en")}
        </div>
      </nav>
    </header>
    <main id="main-content" tabindex="-1">
      <article class="panel nf-card">
        <span class="eyebrow" data-i18n-en="Study-OS · Supported Universities" data-i18n-nb="Study-OS · Støttede universiteter">Study-OS · Supported Universities</span>
        <h1 data-i18n-en="University Canvas &amp; Timetable Guides" data-i18n-nb="Canvas- og timeplanguider for universiteter">University Canvas &amp; Timetable Guides</h1>
        <p class="muted" data-i18n-en="Browse the full university compatibility directory or jump directly to your school guide below." data-i18n-nb="Se hele universitetsoversikten eller gå rett til guiden for ditt lærested under.">Browse the full university compatibility directory or jump directly to your school guide below.</p>
        <div class="nf-links">
          <a class="primary-btn" href="../universities.html" data-i18n-en="Open Full Universities Directory →" data-i18n-nb="Åpne full universitetsoversikt →">Open Full Universities Directory →</a>
          <a class="ghost-btn" href="../bi-oslo.html" data-i18n-en="BI Norwegian Business School (BI Oslo)" data-i18n-nb="Handelshøyskolen BI (BI Oslo)">BI Norwegian Business School (BI Oslo)</a>
{uni_index_links}        </div>
      </article>
    </main>
  </div>
</body>
</html>
"""
    (uni_dir / "index.html").write_text(uni_index_html, encoding="utf-8")

    # 2. Central Multi-University Hub (`/universities.html`)
    hub_title = "Supported Universities — Canvas & TP Sync | Study-OS"
    hub_desc = (
        f"Free Canvas LMS & TimeEdit/TP sync for BI, NTNU, UiO, NHH, UiA, UiB, OsloMet, UiS, UiT & any "
        f"*.instructure.com university — {total_qs:,} questions free."
    )
    hub_desc_nb = (
        f"Velg universitetet ditt under for oppsett av 1-klikks Canvas-synk (Study-OS Sync v{ext_version}), "
        f"TimeEdit / TP-timeplan og {total_qs_nb} matchede eksamensoppgaver — helt gratis uten skolepassord."
    )
    hub_cards = [
        f"""      <article class="panel seo-card">
        <div>
          <span class="eyebrow">canvas.bi.no · TimeEdit · WISEflow</span>
          <h3 data-i18n-en="BI Norwegian Business School (BI Oslo)" data-i18n-nb="Handelshøyskolen BI (BI Oslo)">BI Norwegian Business School (BI Oslo)</h3>
          <p data-i18n-en="5 full course banks (EXC 3420 / SØK 3420, EXC 3430 / BØK 3430, EXC 3460 / ORG 3460, EBA 3400, EBA 1181 / EBA 1180), {total_qs:,} questions, WISEflow FLOWmulti simulator, and 1-click BI Canvas/TimeEdit sync." data-i18n-nb="5 komplette oppgavebanker (EXC/SØK 3420, EXC/BØK 3430, EXC/ORG 3460, EBA 3400, EBA 1181/1180), {total_qs_nb} oppgaver, WISEflow FLOWmulti-simulator og 1-klikks BI Canvas/TimeEdit-synk.">5 full course banks (EXC 3420 / SØK 3420, EXC 3430 / BØK 3430, EXC 3460 / ORG 3460, EBA 3400, EBA 1181 / EBA 1180), {total_qs:,} questions, WISEflow FLOWmulti simulator, and 1-click BI Canvas/TimeEdit sync.</p>
        </div>
        <div class="seo-cta-row">
          <a class="primary-btn" href="./bi-oslo.html" data-i18n-en="BI Oslo Guide →" data-i18n-nb="BI Oslo-guide →">BI Oslo Guide →</a>
          <a class="ghost-btn" href="./wiseflow-practice.html">WISEflow</a>
        </div>
      </article>\n"""
    ]
    for u in UNIVERSITIES:
        card_name_en = u.get("name_en") or u["name"]
        card_name_nb = u.get("name_nb") or u["name"]
        card_desc_en = u.get("desc_en") or u["desc"]
        card_desc_nb = u.get("desc_nb") or u["desc"]
        hub_cards.append(
            f"""      <article class="panel seo-card">
        <div>
          <span class="eyebrow">{escape(u['canvas_host'])} · {escape(u['timetable_name'])}</span>
          <h3 data-i18n-en="{escape(card_name_en, quote=True)}" data-i18n-nb="{escape(card_name_nb, quote=True)}">{escape(card_name_en)}</h3>
          <p data-i18n-en="{escape(card_desc_en, quote=True)}" data-i18n-nb="{escape(card_desc_nb, quote=True)}">{escape(card_desc_en)}</p>
        </div>
        <div class="seo-cta-row">
          <a class="primary-btn" href="./uni/{escape(u['slug'], quote=True)}.html" data-i18n-en="{escape(u['short'], quote=True)} Guide →" data-i18n-nb="{escape(u['short'], quote=True)}-guide →">{escape(u['short'])} Guide →</a>
          <a class="ghost-btn" href="./" data-i18n-en="Open App" data-i18n-nb="Åpne app">Open App</a>
        </div>
      </article>\n"""
        )

    extra_school_rows = "".join(
        f'          <tr><td><strong data-i18n-en="{escape(EXTRA_NORWEGIAN_SCHOOLS_EN[i][0], quote=True)}" data-i18n-nb="{escape(name, quote=True)}">{escape(EXTRA_NORWEGIAN_SCHOOLS_EN[i][0])}</strong></td>'
        f"<td><code>{escape(host)}</code></td><td>{escape(tt)}</td>"
        f'<td data-i18n-en="{escape(EXTRA_NORWEGIAN_SCHOOLS_EN[i][1], quote=True)}" data-i18n-nb="{escape(focus, quote=True)}">{escape(EXTRA_NORWEGIAN_SCHOOLS_EN[i][1])}</td></tr>\n'
        for i, (name, host, tt, focus) in enumerate(EXTRA_NORWEGIAN_SCHOOLS)
    )

    hub_json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            _breadcrumb_ld(base, [("Study-OS", f"{base}/"), ("Universities", f"{base}/universities.html")]),
            {
                "@type": "CollectionPage",
                "name": hub_title,
                "url": f"{base}/universities.html",
                "description": hub_desc,
                "image": f"{base}/og-image.png?v=3",
                "dateModified": today,
                "inLanguage": ["en", "nb"],
                "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
                "publisher": _publisher_ld(base),
            },
            {
                "@type": "ItemList",
                "name": "Universities Supported by Study-OS Canvas & Timetable Sync",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "BI Oslo", "url": f"{base}/bi-oslo.html"},
                    *[
                        {"@type": "ListItem", "position": i + 2, "name": u["name"], "url": f"{base}/uni/{u['slug']}.html"}
                        for i, u in enumerate(UNIVERSITIES)
                    ],
                ],
            },
        ],
    }

    hub_html = f"""<!doctype html>
<html lang="en" data-i18n-source="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{escape(hub_desc, quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="geo.region" content="NO">
  <meta name="geo.placename" content="Norway">
  <link rel="canonical" href="{base}/universities.html">
  <link rel="alternate" type="text/markdown" href="{base}/universities.md" title="Supported Universities (Markdown)">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:locale" content="en_GB">
  <meta property="og:locale:alternate" content="nb_NO">
  <meta property="og:url" content="{base}/universities.html">
  <meta property="og:title" content="{escape(hub_title, quote=True)}">
  <meta property="og:description" content="{escape(hub_desc, quote=True)}">
  <meta property="og:image" content="{base}/og-image.png?v=3">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Study-OS Supported Norwegian and Global Canvas Universities">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(hub_title, quote=True)}">
  <meta name="twitter:description" content="{escape(hub_desc, quote=True)}">
  <meta name="twitter:image" content="{base}/og-image.png?v=3">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
{seo_theme_script}
  <title>{escape(hub_title)}</title>
  <link rel="shortcut icon" href="/favicon.ico?v=3">
  <link rel="icon" href="/favicon.ico?v=3" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-48-v3.png" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-96-v3.png" sizes="96x96">
  <link rel="icon" type="image/png" href="/pwa/favicon-192-v3.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/pwa/icon-192-v2.png">
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <script src="{escape(i18n_js_root, quote=True)}" defer></script>
  <script type="application/ld+json">{json.dumps(hub_json_ld, ensure_ascii=False)}</script>
</head>
<body>
  <main class="seo-shell">
    <nav class="seo-nav" aria-label="Breadcrumb">
      <div class="seo-cta-row">
        <a href="./" class="ghost-btn" data-i18n-en="← Open Study-OS" data-i18n-nb="← Åpne Study-OS">← Open Study-OS</a>
        <a href="./gpa-calculator.html" class="ghost-btn" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
        <a href="./compare.html" class="ghost-btn" data-i18n-en="Compare" data-i18n-nb="Sammenlign">Compare</a>
      </div>
      <div class="seo-nav-right">
        <span class="badge" data-i18n-en="Norway + Any *.instructure.com Canvas" data-i18n-nb="Norge + alle *.instructure.com Canvas">Norway + Any *.instructure.com Canvas</span>
        {lang_pill_html("en")}
      </div>
    </nav>

    <article class="panel seo-hero">
      <span class="eyebrow" data-i18n-en="Multi-University Directory · Canvas · TimeEdit · TP · Ed" data-i18n-nb="Universitetsoversikt · Canvas · TimeEdit · TP · Ed">Multi-University Directory · Canvas · TimeEdit · TP · Ed</span>
      <h1 data-i18n-en="Universities Supported by Study-OS" data-i18n-nb="Universiteter støttet av Study-OS">Universities Supported by Study-OS</h1>
      <p class="seo-lead" data-i18n-en="{escape(hub_desc, quote=True)}" data-i18n-nb="{escape(hub_desc_nb, quote=True)}">{escape(hub_desc)}</p>
      <div class="seo-cta-row">
        <a class="primary-btn btn-lg" href="./" data-i18n-en="Launch Study-OS →" data-i18n-nb="Åpne Study-OS →">Launch Study-OS →</a>
        <a class="ghost-btn btn-lg" href="./bi-canvas-timeedit-sync.html" data-i18n-en="Canvas Sync Extension (v{escape(ext_version, quote=True)})" data-i18n-nb="Canvas Sync-utvidelse (v{escape(ext_version, quote=True)})">Canvas Sync Extension (v{escape(ext_version)})</a>
        <a class="ghost-btn btn-lg" href="./gpa-calculator.html" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnittkalkulator">GPA Calculator</a>
      </div>
    </article>

    <section>
      <h2 style="margin:0 0 8px" data-i18n-en="Dedicated University Guides" data-i18n-nb="Egne universitetsguider">Dedicated University Guides</h2>
      <div class="seo-grid">
{"".join(hub_cards)}      </div>
    </section>

    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n-en="Built-in host support · Study-OS Sync v{escape(ext_version, quote=True)}" data-i18n-nb="Innebygd domenestøtte · Study-OS Sync v{escape(ext_version, quote=True)}">Built-in host support · Study-OS Sync v{escape(ext_version)}</span>
      <h2 data-i18n-en="More Norwegian Universities Supported Out of the Box" data-i18n-nb="Flere norske universiteter og høyskoler støttet rett ut av boksen">More Norwegian Universities Supported Out of the Box</h2>
      <p data-i18n-en="Study-OS Sync v{escape(ext_version, quote=True)} includes native Manifest V3 host permissions for all major Norwegian Canvas domains below — plus every global *.instructure.com school:" data-i18n-nb="Study-OS Sync v{escape(ext_version, quote=True)} har innebygd støtte for alle store norske Canvas-domener under — i tillegg til alle globale *.instructure.com-universiteter:">Study-OS Sync v{escape(ext_version)} includes native Manifest V3 host permissions for all major Norwegian Canvas domains below — plus every global <code>*.instructure.com</code> school:</p>
      <div class="seo-table-wrap">
        <table class="seo-table">
          <thead>
            <tr>
              <th data-i18n-en="Institution" data-i18n-nb="Lærested">Institution</th>
              <th data-i18n-en="Canvas LMS Host" data-i18n-nb="Canvas LMS-domene">Canvas LMS Host</th>
              <th data-i18n-en="Timetable" data-i18n-nb="Timeplan">Timetable</th>
              <th data-i18n-en="Overlapping Subjects" data-i18n-nb="Overlappende fagområder">Overlapping Subjects</th>
            </tr>
          </thead>
          <tbody>
{extra_school_rows}          </tbody>
        </table>
      </div>
      <div class="seo-cta-row" style="margin-top:10px">
        <a class="primary-btn" href="./bi-canvas-timeedit-sync.html" data-i18n-en="Install Sync Extension (v{escape(ext_version, quote=True)}) →" data-i18n-nb="Installer Sync-utvidelse (v{escape(ext_version, quote=True)}) →">Install Sync Extension (v{escape(ext_version)}) →</a>
        <a class="ghost-btn" href="./uni/canvas-lms.html" data-i18n-en="Any *.instructure.com Guide" data-i18n-nb="Guide for alle *.instructure.com">Any *.instructure.com Guide</a>
      </div>
    </section>

    <footer class="seo-foot">
      <span data-i18n-en="Study-OS · Independent open-source student workspace in Norway." data-i18n-nb="Study-OS · Uavhengig åpen kildekode-studieplattform i Norge.">Study-OS · Independent open-source student workspace in Norway.</span>
      <nav aria-label="Footer links">
        <a href="./">App</a>
        <a href="./welcome.html" data-i18n-en="Tour" data-i18n-nb="Omvisning">Tour</a>
        <a href="./velkommen.html" lang="nb">Omvisning (NO)</a>
        <a href="./emnebase.html" data-i18n-en="Course Grades" data-i18n-nb="Emnebase">Course Grades</a>
        <a href="./grades/index.html" data-i18n-en="Global Grades" data-i18n-nb="Globale karakterer">Global Grades</a>
        <a href="./exchange-gpa-converter.html" data-i18n-en="Exchange GPA" data-i18n-nb="Utveksling GPA">Exchange GPA</a>
        <a href="./bi-oslo.html">BI Oslo</a>
        <a href="./norsk.html" lang="nb">Norsk</a>
        <a href="./wiseflow-practice.html">WISEflow</a>
        <a href="./gpa-calculator.html" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
        <a href="./compare.html" data-i18n-en="Compare" data-i18n-nb="Sammenlign">Compare</a>
        <a href="./bi-canvas-timeedit-sync.html">Canvas Sync</a>
        <a href="./uni/canvas-lms.html">Canvas LMS</a>
        <a href="./notes.html" data-i18n-en="Notes" data-i18n-nb="Notater">Notes</a>
        <a href="./privacy.html" data-i18n-en="Privacy" data-i18n-nb="Personvern">Privacy</a>
        <a href="./terms.html" data-i18n-en="Terms" data-i18n-nb="Vilkår">Terms</a>
      </nav>
    </footer>
  </main>
</body>
</html>
"""
    (out_dir / "universities.html").write_text(hub_html, encoding="utf-8")
    sitemap_entries.append((f"{base}/universities.html", "0.9", "weekly"))

    # 3. Free Zero-Auth Micro-Tool Link Magnet: Norwegian University GPA / Karaktersnitt Calculator (`/gpa-calculator.html`)
    gpa_title = "Karaktersnitt & GPA-kalkulator (BI, NTNU, UiO, UiA) 2026"
    gpa_desc = (
        "Regn ut karaktersnitt og GPA gratis for BI, NTNU, UiO, NHH, UiA & UiB. "
        "Studiepoengvektet snitt (A=5–E=1), ECTS til 4.0-skala og målsnitt for master."
    )
    gpa_faqs = GPA_FAQS
    gpa_faq_html = "".join(
        f'        <details><summary data-i18n-nb="{escape(q_nb, quote=True)}" data-i18n-en="{escape(GPA_FAQS_EN[i][0], quote=True)}">{escape(q_nb)}</summary>'
        f'<p data-i18n-nb="{escape(a_nb, quote=True)}" data-i18n-en="{escape(GPA_FAQS_EN[i][1], quote=True)}">{escape(a_nb)}</p></details>\n'
        for i, (q_nb, a_nb) in enumerate(gpa_faqs)
    )
    gpa_json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            _breadcrumb_ld(base, [("Study-OS", f"{base}/"), ("Karaktersnitt Kalkulator", f"{base}/gpa-calculator.html")]),
            {
                "@type": "WebApplication",
                "name": "Study-OS Karaktersnitt Kalkulator (Norwegian University ECTS GPA Calculator)",
                "url": f"{base}/gpa-calculator.html",
                "applicationCategory": "EducationalApplication",
                "operatingSystem": "Web",
                "isAccessibleForFree": True,
                "dateModified": today,
                "inLanguage": ["nb", "en"],
                "description": gpa_desc,
                "image": f"{base}/og-image-nb.png?v=3",
                "offers": {"@type": "Offer", "price": "0", "priceCurrency": "NOK"},
                "publisher": _publisher_ld(base),
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                    for q, a in gpa_faqs
                ],
            },
        ],
    }

    gpa_html = f"""<!doctype html>
<html lang="nb" data-i18n-source="nb">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{escape(gpa_desc, quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="geo.region" content="NO">
  <meta name="geo.placename" content="Norway">
  <link rel="canonical" href="{base}/gpa-calculator.html">
  <link rel="alternate" type="text/markdown" href="{base}/gpa-calculator.md" title="Karaktersnitt Kalkulator (Markdown)">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:locale" content="nb_NO">
  <meta property="og:locale:alternate" content="en_GB">
  <meta property="og:url" content="{base}/gpa-calculator.html">
  <meta property="og:title" content="{escape(gpa_title, quote=True)}">
  <meta property="og:description" content="{escape(gpa_desc, quote=True)}">
  <meta property="og:image" content="{base}/og-image-nb.png?v=3">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Study-OS Karaktersnitt Kalkulator for norske universiteter og høyskoler">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(gpa_title, quote=True)}">
  <meta name="twitter:description" content="{escape(gpa_desc, quote=True)}">
  <meta name="twitter:image" content="{base}/og-image-nb.png?v=3">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
{seo_theme_script}
  <title>{escape(gpa_title)}</title>
  <link rel="shortcut icon" href="/favicon.ico?v=3">
  <link rel="icon" href="/favicon.ico?v=3" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-48-v3.png" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-96-v3.png" sizes="96x96">
  <link rel="icon" type="image/png" href="/pwa/favicon-192-v3.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/pwa/icon-192-v2.png">
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <script src="{escape(i18n_js_root, quote=True)}" defer></script>
  <script type="application/ld+json">{json.dumps(gpa_json_ld, ensure_ascii=False)}</script>
</head>
<body>
  <main class="seo-shell">
    <nav class="seo-nav" aria-label="Breadcrumb">
      <div class="seo-cta-row">
        <a href="./" class="ghost-btn" data-i18n-nb="← Åpne Study-OS" data-i18n-en="← Open Study-OS">← Åpne Study-OS</a>
        <a href="./universities.html" class="ghost-btn" data-i18n-nb="Universiteter" data-i18n-en="Universities">Universiteter</a>
        <a href="./compare.html" class="ghost-btn" data-i18n-nb="Sammenlign" data-i18n-en="Compare">Sammenlign</a>
      </div>
      <div class="seo-nav-right">
        <span class="badge">A=5 · B=4 · C=3 · D=2 · E=1 (ECTS)</span>
        <div class="seo-lang-pill" data-no-i18n role="group" aria-label="Language">
          <button type="button" id="gpa-lang-en" data-set-lang="en" data-gpa-lang="en" aria-pressed="false">EN</button>
          <button type="button" id="gpa-lang-no" data-set-lang="nb" data-gpa-lang="nb" class="is-active" aria-pressed="true">NO</button>
        </div>
      </div>
    </nav>

    <article class="panel seo-hero" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n="eyebrow" data-i18n-nb="Gratis verktøy · GPA Kalkulator BI &amp; Norske Universiteter (ECTS)" data-i18n-en="Free Tool · Norwegian ECTS &amp; GPA Calculator (BI &amp; Universities)">Gratis verktøy · GPA Kalkulator BI &amp; Norske Universiteter (ECTS)</span>
      <h1 data-i18n="h1" data-i18n-nb="Karaktersnitt &amp; GPA Kalkulator (BI &amp; Universitet)" data-i18n-en="ECTS GPA Calculator (BI Oslo &amp; Norwegian Universities)">Karaktersnitt &amp; GPA Kalkulator (BI &amp; Universitet)</h1>
      <p class="seo-lead" style="margin-bottom:12px" data-i18n="lead" data-i18n-nb="Vil du regne ut snitt på BI eller et norsk universitet? Beregn studiepoengvektet karaktersnitt (A = 5 til E = 1), omtrentlig 4.0-skala og nøyaktig hvilket snitt du trenger på gjenstående eksamener for masteropptak ved BI, NHH, UiA, NTNU, UiO, UiB eller OsloMet." data-i18n-en="Calculate your ECTS credit-weighted GPA (A = 5 down to E = 1), approximate US 4.0 conversion for exchange applications, and the exact average you need on remaining credits for MSc admission at BI, NHH, NTNU, UiO, UiA, UiB, or OsloMet.">
        Vil du regne ut snitt på BI eller et norsk universitet? Beregn studiepoengvektet karaktersnitt (A = 5 til E = 1), omtrentlig 4.0-skala og nøyaktig hvilket snitt du trenger på gjenstående eksamener for masteropptak ved BI, NHH, UiA, NTNU, UiO, UiB eller OsloMet.
      </p>

      <div class="seo-cta-row" style="margin-bottom:10px">
        <button type="button" class="ghost-btn" data-preset="bi" data-i18n-nb="BI Oslo (7,5 stp)" data-i18n-en="BI Oslo (7.5 ECTS)">BI Oslo (7,5 stp)</button>
        <button type="button" class="ghost-btn" data-preset="uia" data-i18n-nb="UiA ØkAd (7,5 stp)" data-i18n-en="UiA ØkAd (7.5 ECTS)">UiA ØkAd (7,5 stp)</button>
        <button type="button" class="ghost-btn" data-preset="ntnu" data-i18n-nb="NTNU (7,5 stp)" data-i18n-en="NTNU (7.5 ECTS)">NTNU (7,5 stp)</button>
        <button type="button" class="ghost-btn" data-preset="uio" data-i18n-nb="UiO (10 stp)" data-i18n-en="UiO (10 ECTS)">UiO (10 stp)</button>
        <button type="button" class="ghost-btn" data-preset="nhh" data-i18n-nb="NHH (7,5 stp)" data-i18n-en="NHH (7.5 ECTS)">NHH (7,5 stp)</button>
      </div>

      <div class="gpa-grid" aria-live="polite">
        <div class="gpa-kpi"><strong id="gpa-avg">—</strong><small data-i18n="kpiAvg" data-i18n-nb="Vektet snitt (A=5, E=1)" data-i18n-en="Weighted GPA (A=5, E=1)">Vektet snitt (A=5, E=1)</small></div>
        <div class="gpa-kpi"><strong id="gpa-letter">—</strong><small data-i18n="kpiLetter" data-i18n-nb="Tilsvarende bokstavkarakter" data-i18n-en="Equivalent letter grade">Tilsvarende bokstavkarakter</small></div>
        <div class="gpa-kpi"><strong id="gpa-credits" data-no-i18n>0 stp</strong><small data-i18n="kpiCredits" data-i18n-nb="Totale studiepoeng (ECTS)" data-i18n-en="Total ECTS credits">Totale studiepoeng (ECTS)</small></div>
        <div class="gpa-kpi"><strong id="gpa-us">—</strong><small data-i18n="kpiUs" data-i18n-nb="Ca. 4.0-skala (utveksling)" data-i18n-en="Approx. 4.0 scale (exchange)">Ca. 4.0-skala (utveksling)</small></div>
      </div>

      <div id="gpa-rows" data-no-i18n style="margin-top:12px"></div>
      <div class="seo-cta-row" style="margin-top:10px">
        <button type="button" class="primary-btn" id="gpa-add-row" data-i18n="addRow" data-i18n-nb="+ Legg til emne" data-i18n-en="+ Add course">+ Legg til emne</button>
        <button type="button" class="ghost-btn" id="gpa-copy-btn" data-i18n="copyBtn" data-i18n-nb="Kopier oppsummering" data-i18n-en="Copy summary">Kopier oppsummering</button>
        <button type="button" class="ghost-btn" id="gpa-reset-btn" data-i18n="resetBtn" data-i18n-nb="Nullstill" data-i18n-en="Reset">Nullstill</button>
      </div>
    </article>

    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n="goalEyebrow" data-i18n-nb="Masteropptak &amp; Målplanlegger" data-i18n-en="MSc Admission &amp; Target Planner">Masteropptak &amp; Målplanlegger</span>
      <h2 data-i18n="goalH2" data-i18n-nb="Hva må jeg få på resten av studiet for å nå målsnittet?" data-i18n-en="What average do I need on remaining courses to hit my goal?">Hva må jeg få på resten av studiet for å nå målsnittet?</h2>
      <div class="gpa-target-box">
        <label><span data-i18n="goalLabel" data-i18n-nb="Ønsket karaktersnitt (1.0 – 5.0)" data-i18n-en="Target GPA (1.0 – 5.0)">Ønsket karaktersnitt (1.0 – 5.0)</span>
          <input type="number" id="gpa-target" min="1" max="5" step="0.1" value="4.0">
        </label>
        <label><span data-i18n="remLabel" data-i18n-nb="Gjenstående graderte studiepoeng" data-i18n-en="Remaining graded ECTS credits">Gjenstående graderte studiepoeng</span>
          <input type="number" id="gpa-rem-ects" min="0" max="300" step="2.5" value="60">
        </label>
      </div>
      <div class="gpa-result-banner" id="gpa-target-out" data-no-i18n>Legg inn karakterene dine over for å beregne kravet for gjenstående emner.</div>
    </section>

    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n="scaleEyebrow" data-i18n-nb="Norsk karakterskala (Universitet &amp; Høyskole · ECTS)" data-i18n-en="Norwegian Grading Scale (Higher Education · ECTS)">Norsk karakterskala (Universitet &amp; Høyskole · ECTS)</span>
      <h2 data-i18n="scaleH2" data-i18n-nb="Slik regner du ut vektet karaktersnitt med studiepoeng" data-i18n-en="How ECTS credit-weighted GPA is calculated">Slik regner du ut vektet karaktersnitt med studiepoeng</h2>
      <p data-i18n="scaleDesc" data-no-i18n>Formelen for vektet snitt i norsk høyere utdanning er <code>SUM(tallkarakter × studiepoeng) / SUM(graderte studiepoeng)</code>. Emner med <strong>Bestått (P)</strong> gir studiepoeng, men ekskluderes fra telleren og nevneren.</p>
      <div class="seo-table-wrap">
        <table class="seo-table">
          <thead>
            <tr>
              <th data-i18n="thGrade" data-i18n-nb="Bokstavkarakter" data-i18n-en="Letter Grade">Bokstavkarakter</th>
              <th data-i18n="thVal" data-i18n-nb="Tallverdi" data-i18n-en="Points">Tallverdi</th>
              <th data-i18n="thCounts" data-i18n-nb="Teller på snittet?" data-i18n-en="Counts in GPA?">Teller på snittet?</th>
              <th data-i18n="thDesc" data-i18n-nb="Beskrivelse" data-i18n-en="Description">Beskrivelse</th>
            </tr>
          </thead>
          <tbody>
            <tr><td><strong>A</strong></td><td><code>5</code></td><td data-i18n="yes" data-i18n-nb="Ja" data-i18n-en="Yes">Ja</td><td data-i18n="dA" data-i18n-nb="Fremragende prestasjon" data-i18n-en="Excellent performance">Fremragende prestasjon</td></tr>
            <tr><td><strong>B</strong></td><td><code>4</code></td><td data-i18n="yes" data-i18n-nb="Ja" data-i18n-en="Yes">Ja</td><td data-i18n="dB" data-i18n-nb="Meget god prestasjon" data-i18n-en="Very good performance">Meget god prestasjon</td></tr>
            <tr><td><strong>C</strong></td><td><code>3</code></td><td data-i18n="yes" data-i18n-nb="Ja" data-i18n-en="Yes">Ja</td><td data-i18n="dC" data-i18n-nb="Jevnt god prestasjon" data-i18n-en="Good performance">Jevnt god prestasjon</td></tr>
            <tr><td><strong>D</strong></td><td><code>2</code></td><td data-i18n="yes" data-i18n-nb="Ja" data-i18n-en="Yes">Ja</td><td data-i18n="dD" data-i18n-nb="Nokså god prestasjon" data-i18n-en="Satisfactory performance">Nokså god prestasjon</td></tr>
            <tr><td><strong>E</strong></td><td><code>1</code></td><td data-i18n="yes" data-i18n-nb="Ja" data-i18n-en="Yes">Ja</td><td data-i18n="dE" data-i18n-nb="Tilstrekkelig prestasjon" data-i18n-en="Sufficient performance">Tilstrekkelig prestasjon</td></tr>
            <tr><td><strong>F</strong></td><td><code>0</code></td><td data-i18n="no" data-i18n-nb="Nei" data-i18n-en="No">Nei</td><td data-i18n="dF" data-i18n-nb="Ikke bestått" data-i18n-en="Fail">Ikke bestått</td></tr>
            <tr><td><strong data-i18n="passLbl" data-i18n-nb="Bestått (P)" data-i18n-en="Pass (P)">Bestått (P)</strong></td><td>—</td><td data-i18n="no" data-i18n-nb="Nei" data-i18n-en="No">Nei</td><td data-i18n="dP" data-i18n-nb="Gir studiepoeng, påvirker ikke snittet" data-i18n-en="Awards credits, does not affect GPA">Gir studiepoeng, påvirker ikke snittet</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n="ctaEyebrow" data-i18n-nb="Løft snittet før neste eksamen" data-i18n-en="Boost your GPA before the next exam">Løft snittet før neste eksamen</span>
      <h2 data-i18n="ctaH2" data-i18n-nb="Øv smartere med Study-OS (helt gratis)" data-i18n-en="Practice smarter with Study-OS (100% free)">Øv smartere med Study-OS (helt gratis)</h2>
      <p data-i18n="ctaDesc" data-i18n-nb="Synk emnene dine fra Canvas (BI, UiA, NTNU, UiO, NHH, UiB, OsloMet) og timeplanen fra TimeEdit / TP, øv på {total_qs_nb} oppgaver med FSRS-repetisjon, og les forelesnings-PDF-er rett ved siden av oppgaven." data-i18n-en="Sync your Canvas courses (BI, NTNU, NHH, UiO, UiA, or any Canvas university) and TimeEdit/TP timetable in 1 click, drill {total_qs:,}+ real exam problems with FSRS-5, and read local PDFs side by side.">Synk emnene dine fra Canvas (BI, UiA, NTNU, UiO, NHH, UiB, OsloMet) og timeplanen fra TimeEdit / TP, øv på {total_qs_nb} oppgaver med FSRS-repetisjon, og les forelesnings-PDF-er rett ved siden av oppgaven.</p>
      <div class="seo-cta-row" style="margin-top:10px">
        <a class="primary-btn" href="./" data-i18n="openApp" data-i18n-nb="Åpne Study-OS →" data-i18n-en="Open Study-OS →">Åpne Study-OS →</a>
        <a class="ghost-btn" href="./emnebase.html" data-i18n-nb="Emnebase (snitt &amp; stryk %)" data-i18n-en="Course Grades &amp; Fail %">Emnebase (snitt &amp; stryk %)</a>
        <a class="ghost-btn" href="./exchange-gpa-converter.html" data-i18n-nb="Utvekslings-GPA kalkulator (US/UK/DK)" data-i18n-en="Exchange GPA Converter (US/UK/DK)">Utvekslings-GPA kalkulator (US/UK/DK)</a>
        <a class="ghost-btn" href="./grades/index.html" data-i18n-nb="Globale karakterer (5 land)" data-i18n-en="Global Grades (5 Countries)">Globale karakterer (5 land)</a>
        <a class="ghost-btn" href="./tidligere-eksamener.html" data-i18n-nb="Tidligere eksamener" data-i18n-en="Past Exams">Tidligere eksamener</a>
        <a class="ghost-btn" href="./universities.html" data-i18n="pickUni" data-i18n-nb="Velg universitet" data-i18n-en="Choose university">Velg universitet</a>
        <a class="ghost-btn" href="./wiseflow-practice.html" data-i18n="wfBtn" data-i18n-nb="WISEflow Eksamen" data-i18n-en="WISEflow Exam Mode">WISEflow Eksamen</a>
      </div>
    </section>

    <section style="margin-bottom:16px">
      <h2 style="margin:0 0 6px" data-i18n="faqH2" data-i18n-nb="Ofte stilte spørsmål om karaktersnitt" data-i18n-en="Frequently asked questions (Norwegian ECTS)">Ofte stilte spørsmål om karaktersnitt</h2>
      <div class="seo-faq">
{gpa_faq_html}      </div>
    </section>

    <footer class="seo-foot">
      <span data-i18n-nb="Study-OS · Gratis studentverktøy i Norge · Ingen sporing eller reklame." data-i18n-en="Study-OS · Free student tool in Norway · No tracking or ads.">Study-OS · Gratis studentverktøy i Norge · Ingen sporing eller reklame.</span>
      <nav aria-label="Bunnlenker">
        <a href="./">App</a>
        <a href="./velkommen.html" lang="nb">Omvisning</a>
        <a href="./welcome.html">Tour (EN)</a>
        <a href="./emnebase.html" data-i18n-nb="Emnebase" data-i18n-en="Course Grades">Emnebase</a>
        <a href="./exchange-gpa-converter.html" data-i18n-nb="Utveksling GPA" data-i18n-en="Exchange GPA">Utveksling GPA</a>
        <a href="./grades/index.html" data-i18n-nb="Globale karakterer" data-i18n-en="Global Grades">Globale karakterer</a>
        <a href="./universities.html" data-i18n-nb="Universiteter" data-i18n-en="Universities">Universiteter</a>
        <a href="./bi-oslo.html">BI Oslo</a>
        <a href="./norsk.html" lang="nb">Norsk</a>
        <a href="./wiseflow-practice.html">WISEflow</a>
        <a href="./compare.html" data-i18n-nb="Sammenlign" data-i18n-en="Compare">Sammenlign</a>
        <a href="./notes.html" data-i18n-nb="Notater" data-i18n-en="Notes">Notater</a>
        <a href="./privacy.html" data-i18n-nb="Personvern" data-i18n-en="Privacy">Personvern</a>
        <a href="./terms.html" data-i18n-nb="Vilkår" data-i18n-en="Terms">Vilkår</a>
      </nav>
    </footer>
  </main>

  <script>
    (function () {{
      var STORAGE_KEY = 'study-os-gpa-calc-v1';
      var LANG_KEY = 'study-os-ui-lang-v1';
      var LEGACY_LANG_KEY = 'study-os-gpa-lang-v1';
      try {{
        var legacyLang = localStorage.getItem(LEGACY_LANG_KEY);
        if ((legacyLang === 'en' || legacyLang === 'nb') && !localStorage.getItem(LANG_KEY)) {{
          localStorage.setItem(LANG_KEY, legacyLang);
        }}
        if (legacyLang !== null) localStorage.removeItem(LEGACY_LANG_KEY);
      }} catch (e) {{}}

      var I18N = {{
        nb: {{
          title: 'Karaktersnitt & GPA-kalkulator (BI, NTNU, UiO, UiA) 2026',
          scaleDesc: 'Formelen for vektet snitt i norsk høyere utdanning er <code>SUM(tallkarakter × studiepoeng) / SUM(graderte studiepoeng)</code>. Emner med <strong>Bestått (P)</strong> gir studiepoeng, men ekskluderes fra telleren og nevneren.',
          copyBtn: 'Kopier oppsummering',
          copied: 'Kopiert ✓',
          unit: 'stp', passOpt: 'Bestått', phCourse: 'Emnekode / navn',
          ariaCourse: 'Emnenavn', ariaGrade: 'Karakter', ariaEcts: 'Studiepoeng (ECTS)', ariaRemove: 'Fjern emne',
          copyPrefix: 'Karaktersnitt (studyos.no/gpa-calculator.html): ',
          emptyGoal: 'Legg inn minst ett gradert emne over for å beregne kravet.',
          reachedGoal: function (g) {{ return 'Du har allerede nådd målsnittet på ' + g + '!'; }},
          needRem: 'Legg inn antall gjenstående studiepoeng for å beregne nødvendig snitt.',
          overMax: function (g, n, r, mp, ml) {{ return 'For <strong>' + g + '</strong> kreves ' + n + ' (over maks 5.0). Med bare A-er på resten (' + r + ' stp) ender du på <strong>' + mp + ' (' + ml + ')</strong>.'; }},
          aheadGoal: function (g) {{ return 'Du ligger allerede foran målet! Selv med E (1.0) på resten ender du over <strong>' + g + '</strong>.'; }},
          needAvg: function (g, gl, n, nl, r) {{ return 'For å nå <strong>' + g + ' (' + gl + ')</strong> totalt må du snitte <strong>' + n + ' (' + nl + ')</strong> på de neste <strong>' + r + ' stp</strong>.'; }}
        }},
        en: {{
          title: 'ECTS GPA Calculator (BI Oslo & Norwegian Universities) 2026',
          scaleDesc: 'The formula in Norwegian higher education is <code>SUM(grade points × ECTS) / SUM(graded ECTS)</code>. Courses graded <strong>Pass (P)</strong> award credits but are excluded from both numerator and denominator.',
          copyBtn: 'Copy summary',
          copied: 'Copied ✓',
          unit: 'ECTS', passOpt: 'Pass', phCourse: 'Course code / name',
          ariaCourse: 'Course name', ariaGrade: 'Grade', ariaEcts: 'ECTS credits', ariaRemove: 'Remove course',
          copyPrefix: 'ECTS GPA (studyos.no/gpa-calculator.html): ',
          emptyGoal: 'Add at least one graded course above to calculate your target.',
          reachedGoal: function (g) {{ return 'You have already reached your target GPA of ' + g + '!'; }},
          needRem: 'Enter your remaining graded ECTS credits to compute the required average.',
          overMax: function (g, n, r, mp, ml) {{ return 'Reaching <strong>' + g + '</strong> requires ' + n + ' (above max 5.0). With straight As on the remaining ' + r + ' ECTS, you finish at <strong>' + mp + ' (' + ml + ')</strong>.'; }},
          aheadGoal: function (g) {{ return 'You are already ahead of target! Even with E (1.0) on remaining credits you stay above <strong>' + g + '</strong>.'; }},
          needAvg: function (g, gl, n, nl, r) {{ return 'To reach <strong>' + g + ' (' + gl + ')</strong> overall, you need to average <strong>' + n + ' (' + nl + ')</strong> across your next <strong>' + r + ' ECTS</strong>.'; }}
        }}
      }};

      var isBot = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|lighthouse|headless/i.test(navigator.userAgent || '');
      var curLang = 'nb';
      try {{
        var qsLang = (new URLSearchParams(window.location.search).get('lang') || '').toLowerCase();
        if (qsLang === 'en' || qsLang === 'nb' || qsLang === 'no') {{
          curLang = qsLang === 'en' ? 'en' : 'nb';
          localStorage.setItem(LANG_KEY, curLang);
        }} else {{
          var savedLang = localStorage.getItem(LANG_KEY);
          if (savedLang === 'en' || savedLang === 'nb') {{
            curLang = savedLang;
          }} else if (!isBot && !navigator.webdriver) {{
            var navLangs = Array.isArray(navigator.languages) && navigator.languages.length ? navigator.languages : [navigator.language || ''];
            var wantsNo = navLangs.some(function (l) {{ return /^(nb|nn|no)(-|$)/i.test(String(l || '')); }});
            if (!wantsNo && navLangs[0]) curLang = 'en';
          }}
        }}
      }} catch (e) {{}}

      var POINTS = {{ A: 5, B: 4, C: 3, D: 2, E: 1, P: null }};
      var PRESETS = {{
        bi: [
          {{ name: 'EXC 3420 Economics I', ects: 7.5, grade: 'B' }},
          {{ name: 'EXC 3430 Accounting & Finance', ects: 7.5, grade: 'A' }},
          {{ name: 'EXC 3460 Org. Behavior & Leadership', ects: 7.5, grade: 'B' }},
          {{ name: 'EBA 3400 Programming & Data', ects: 7.5, grade: 'A' }}
        ],
        uia: [
          {{ name: 'BED-100 Bedriftsøkonomi', ects: 7.5, grade: 'B' }},
          {{ name: 'MA-155 Matematikk for økonomer', ects: 7.5, grade: 'A' }},
          {{ name: 'SE-100 Samfunnsøkonomi', ects: 7.5, grade: 'B' }},
          {{ name: 'ORG-100 Organisasjon og ledelse', ects: 7.5, grade: 'B' }}
        ],
        ntnu: [
          {{ name: 'TMA4100 Matematikk 1', ects: 7.5, grade: 'B' }},
          {{ name: 'TDT4100 Objektorientert prog.', ects: 7.5, grade: 'A' }},
          {{ name: 'SØK1001 Mikroøkonomi', ects: 7.5, grade: 'B' }},
          {{ name: 'EXPH0300 Examen philosophicum', ects: 7.5, grade: 'C' }}
        ],
        uio: [
          {{ name: 'ECON1210 Mikroøkonomi 1', ects: 10, grade: 'B' }},
          {{ name: 'IN1000 Introduksjon til prog.', ects: 10, grade: 'A' }},
          {{ name: 'EXPHIL03 Examen philosophicum', ects: 10, grade: 'B' }}
        ],
        nhh: [
          {{ name: 'BED1 Grunnleggende regnskap', ects: 7.5, grade: 'A' }},
          {{ name: 'SAM1 Mikroøkonomi', ects: 7.5, grade: 'B' }},
          {{ name: 'MET1 Matematikk for økonomer', ects: 7.5, grade: 'B' }},
          {{ name: 'SOL1 Strategi og ledelse', ects: 7.5, grade: 'B' }}
        ]
      }};

      var rows = [];
      try {{
        var saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        if (Array.isArray(saved) && saved.length) rows = saved;
      }} catch (e) {{}}
      if (!rows.length) rows = PRESETS.bi.map(function (r) {{ return Object.assign({{}}, r); }});

      var rowsEl = document.getElementById('gpa-rows');
      var targetEl = document.getElementById('gpa-target');
      var remEl = document.getElementById('gpa-rem-ects');

      function letterFor(avg) {{
        if (avg >= 4.5) return 'A';
        if (avg >= 3.5) return 'B';
        if (avg >= 2.5) return 'C';
        if (avg >= 1.5) return 'D';
        return 'E';
      }}

      function save() {{
        try {{ localStorage.setItem(STORAGE_KEY, JSON.stringify(rows)); }} catch (e) {{}}
      }}

      function applyLang(lang, persist) {{
        curLang = lang === 'en' ? 'en' : 'nb';
        if (persist) {{
          try {{ localStorage.setItem(LANG_KEY, curLang); }} catch (e) {{}}
        }}
        var t = I18N[curLang];
        document.documentElement.lang = curLang;
        if (!isBot) document.title = t.title;
        var scaleEl = document.querySelector('[data-i18n="scaleDesc"]');
        if (scaleEl) scaleEl.innerHTML = t.scaleDesc;
        document.querySelectorAll('[data-i18n-en],[data-i18n-nb]').forEach(function (el) {{
          var val = el.getAttribute(curLang === 'en' ? 'data-i18n-en' : 'data-i18n-nb');
          if (val !== null) el.textContent = val;
        }});
        var btnEn = document.getElementById('gpa-lang-en');
        var btnNo = document.getElementById('gpa-lang-no');
        if (btnEn && btnNo) {{
          btnEn.classList.toggle('is-active', curLang === 'en');
          btnNo.classList.toggle('is-active', curLang === 'nb');
          btnEn.setAttribute('aria-pressed', curLang === 'en' ? 'true' : 'false');
          btnNo.setAttribute('aria-pressed', curLang === 'nb' ? 'true' : 'false');
        }}
        render();
      }}

      function compute() {{
        var t = I18N[curLang];
        var weighted = 0, gradedEcts = 0, totalEcts = 0;
        rows.forEach(function (r) {{
          var e = Math.max(0, Number(r.ects) || 0);
          totalEcts += e;
          var p = POINTS[r.grade];
          if (typeof p === 'number' && e > 0) {{
            weighted += p * e;
            gradedEcts += e;
          }}
        }});
        var avg = gradedEcts > 0 ? weighted / gradedEcts : null;
        document.getElementById('gpa-avg').textContent = avg !== null ? avg.toFixed(2) : '—';
        document.getElementById('gpa-letter').textContent = avg !== null ? letterFor(avg) : '—';
        document.getElementById('gpa-credits').textContent = (Math.round(totalEcts * 10) / 10) + ' ' + t.unit;
        document.getElementById('gpa-us').textContent = avg !== null ? Math.min(4.0, Math.max(0, (avg - 1) * 0.75 + 1.0)).toFixed(2) : '—';

        var out = document.getElementById('gpa-target-out');
        var goal = Number(targetEl.value) || 4.0;
        var rem = Math.max(0, Number(remEl.value) || 0);
        if (avg === null) {{
          out.textContent = t.emptyGoal;
        }} else if (rem <= 0) {{
          out.textContent = avg >= goal ? t.reachedGoal(goal.toFixed(2)) : t.needRem;
        }} else {{
          var needed = ((goal * (gradedEcts + rem)) - weighted) / rem;
          if (needed > 5.0) {{
            var maxPossible = (weighted + 5 * rem) / (gradedEcts + rem);
            out.innerHTML = t.overMax(goal.toFixed(2), needed.toFixed(2), rem, maxPossible.toFixed(2), letterFor(maxPossible));
          }} else if (needed <= 1.0) {{
            out.innerHTML = t.aheadGoal(goal.toFixed(2));
          }} else {{
            out.innerHTML = t.needAvg(goal.toFixed(2), letterFor(goal), needed.toFixed(2), letterFor(needed), rem);
          }}
        }}
        save();
      }}

      function render() {{
        var t = I18N[curLang];
        rowsEl.innerHTML = '';
        rows.forEach(function (r, idx) {{
          var div = document.createElement('div');
          div.className = 'gpa-row';
          div.innerHTML =
            '<input type="text" value="' + String(r.name || '').replace(/"/g, '&quot;') + '" placeholder="' + t.phCourse + '" aria-label="' + t.ariaCourse + '">' +
            '<select aria-label="' + t.ariaGrade + '">' +
              ['A', 'B', 'C', 'D', 'E', 'P'].map(function (g) {{
                var lbl = g === 'P' ? t.passOpt : g + ' (' + POINTS[g] + ')';
                return '<option value="' + g + '"' + (r.grade === g ? ' selected' : '') + '>' + lbl + '</option>';
              }}).join('') +
            '</select>' +
            '<input type="number" min="0" max="60" step="0.5" value="' + (r.ects ?? 7.5) + '" aria-label="' + t.ariaEcts + '">' +
            '<button type="button" class="ghost-btn" style="padding:6px 0;text-align:center" aria-label="' + t.ariaRemove + '">×</button>';
          var inputs = div.querySelectorAll('input, select');
          inputs[0].oninput = function () {{ rows[idx].name = this.value; save(); }};
          inputs[1].onchange = function () {{ rows[idx].grade = this.value; compute(); }};
          inputs[2].oninput = function () {{ rows[idx].ects = Number(this.value) || 0; compute(); }};
          div.querySelector('button').onclick = function () {{ rows.splice(idx, 1); render(); compute(); }};
          rowsEl.appendChild(div);
        }});
        compute();
      }}

      document.querySelectorAll('[data-gpa-lang]').forEach(function (btn) {{
        btn.addEventListener('click', function () {{
          var next = this.getAttribute('data-gpa-lang');
          if (window.StudyI18n && typeof window.StudyI18n.setLang === 'function') {{
            if (window.StudyI18n.getLang() !== next || window.StudyI18n.getMode() !== next) {{
              window.StudyI18n.setLang(next);
            }}
            applyLang(next, false);
          }} else {{
            applyLang(next, true);
          }}
        }});
      }});
      window.addEventListener('studyos:langchange', function (ev) {{
        var next = ev && ev.detail && ev.detail.lang;
        if (next === 'en' || next === 'nb') applyLang(next, false);
      }});
      document.addEventListener('DOMContentLoaded', function () {{
        if (window.StudyI18n && typeof window.StudyI18n.getLang === 'function') {{
          var synced = window.StudyI18n.getLang();
          if (synced === 'en' || synced === 'nb') applyLang(synced, false);
        }}
      }});
      document.getElementById('gpa-add-row').onclick = function () {{
        rows.push({{ name: '', ects: 7.5, grade: 'B' }});
        render();
      }};
      document.getElementById('gpa-reset-btn').onclick = function () {{
        rows = [{{ name: '', ects: 7.5, grade: 'B' }}, {{ name: '', ects: 7.5, grade: 'B' }}];
        render();
      }};
      document.getElementById('gpa-copy-btn').onclick = function () {{
        var t = I18N[curLang];
        var txt = t.copyPrefix + document.getElementById('gpa-avg').textContent +
          ' (' + document.getElementById('gpa-letter').textContent + ') · ' + document.getElementById('gpa-credits').textContent;
        if (navigator.clipboard) navigator.clipboard.writeText(txt);
        this.textContent = t.copied;
        var b = this;
        setTimeout(function () {{ b.textContent = I18N[curLang].copyBtn; }}, 1800);
      }};
      document.querySelectorAll('[data-preset]').forEach(function (btn) {{
        btn.onclick = function () {{
          var list = PRESETS[this.dataset.preset];
          if (list) {{
            rows = list.map(function (r) {{ return Object.assign({{}}, r); }});
            render();
          }}
        }};
      }});
      targetEl.oninput = compute;
      remEl.oninput = compute;
      applyLang(curLang, false);
    }})();
  </script>
</body>
</html>
"""
    (out_dir / "gpa-calculator.html").write_text(gpa_html, encoding="utf-8")
    sitemap_entries.append((f"{base}/gpa-calculator.html", "0.9", "monthly"))

    # 4. Honest BOFU Comparison & Alternatives Page (`/compare.html`)
    cmp_title = "Study-OS vs Notion, Anki, Quizlet & Exam Portals (2026)"
    cmp_desc = (
        "Honest comparison of Study-OS vs Notion, Anki, Quizlet, Studocu & EnkelEksamen for Canvas LMS, "
        "TimeEdit/TP & WISEflow exam prep — including honest trade-offs."
    )
    cmp_desc_nb = (
        "Ærlig sammenligning av Study-OS mot Notion, Anki, Quizlet, Studocu og EnkelEksamen for Canvas LMS, "
        "TimeEdit/TP og WISEflow-eksamensøving — inkludert ærlige avveininger."
    )
    cmp_faqs = COMPARE_FAQS
    cmp_faq_html = "".join(
        f'        <details><summary data-i18n-en="{escape(q, quote=True)}" data-i18n-nb="{escape(COMPARE_FAQS_NB[i][0], quote=True)}">{escape(q)}</summary>'
        f'<p data-i18n-en="{escape(a, quote=True)}" data-i18n-nb="{escape(COMPARE_FAQS_NB[i][1], quote=True)}">{escape(a)}</p></details>\n'
        for i, (q, a) in enumerate(cmp_faqs)
    )
    cmp_json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            _breadcrumb_ld(base, [("Study-OS", f"{base}/"), ("Compare", f"{base}/compare.html")]),
            {
                "@type": "WebPage",
                "name": cmp_title,
                "url": f"{base}/compare.html",
                "description": cmp_desc,
                "image": f"{base}/og-image.png?v=3",
                "dateModified": today,
                "inLanguage": ["en", "nb"],
                "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
                "publisher": _publisher_ld(base),
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                    for q, a in cmp_faqs
                ],
            },
        ],
    }

    cmp_html = f"""<!doctype html>
<html lang="en" data-i18n-source="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{escape(cmp_desc, quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="{base}/compare.html">
  <link rel="alternate" type="text/markdown" href="{base}/compare.md" title="Study-OS Comparison (Markdown)">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:locale" content="en_GB">
  <meta property="og:locale:alternate" content="nb_NO">
  <meta property="og:url" content="{base}/compare.html">
  <meta property="og:title" content="{escape(cmp_title, quote=True)}">
  <meta property="og:description" content="{escape(cmp_desc, quote=True)}">
  <meta property="og:image" content="{base}/og-image.png?v=3">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Study-OS vs Notion, Anki, Quizlet, and Norwegian Exam Portals">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(cmp_title, quote=True)}">
  <meta name="twitter:description" content="{escape(cmp_desc, quote=True)}">
  <meta name="twitter:image" content="{base}/og-image.png?v=3">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
{seo_theme_script}
  <title>{escape(cmp_title)}</title>
  <link rel="shortcut icon" href="/favicon.ico?v=3">
  <link rel="icon" href="/favicon.ico?v=3" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-48-v3.png" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-96-v3.png" sizes="96x96">
  <link rel="icon" type="image/png" href="/pwa/favicon-192-v3.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/pwa/icon-192-v2.png">
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <script src="{escape(i18n_js_root, quote=True)}" defer></script>
  <script type="application/ld+json">{json.dumps(cmp_json_ld, ensure_ascii=False)}</script>
</head>
<body>
  <main class="seo-shell">
    <nav class="seo-nav" aria-label="Breadcrumb">
      <div class="seo-cta-row">
        <a href="./" class="ghost-btn" data-i18n-en="← Open Study-OS" data-i18n-nb="← Åpne Study-OS">← Open Study-OS</a>
        <a href="./universities.html" class="ghost-btn" data-i18n-en="Universities" data-i18n-nb="Universiteter">Universities</a>
        <a href="./gpa-calculator.html" class="ghost-btn" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
      </div>
      <div class="seo-nav-right">
        <span class="badge" data-i18n-en="Honest 2026 Comparison" data-i18n-nb="Ærlig 2026-sammenligning">Honest 2026 Comparison</span>
        {lang_pill_html("en")}
      </div>
    </nav>

    <article class="panel seo-hero">
      <span class="eyebrow" data-i18n-en="Canvas LMS &amp; Exam Prep Alternatives" data-i18n-nb="Alternativer for Canvas LMS og eksamensøving">Canvas LMS &amp; Exam Prep Alternatives</span>
      <h1 data-i18n-en="Study-OS vs Notion, Anki, Quizlet &amp; Paid Exam Portals" data-i18n-nb="Study-OS vs Notion, Anki, Quizlet og betalte eksamensportaler">Study-OS vs Notion, Anki, Quizlet &amp; Paid Exam Portals</h1>
      <p class="seo-lead" data-i18n-en="{escape(cmp_desc, quote=True)}" data-i18n-nb="{escape(cmp_desc_nb, quote=True)}">{escape(cmp_desc)}</p>
      <div class="seo-cta-row">
        <a class="primary-btn btn-lg" href="./" data-i18n-en="Try Study-OS Free (No Login Needed) →" data-i18n-nb="Prøv Study-OS gratis (ingen innlogging) →">Try Study-OS Free (No Login Needed) →</a>
        <a class="ghost-btn btn-lg" href="./bi-canvas-timeedit-sync.html" data-i18n-en="Canvas &amp; Timetable Sync" data-i18n-nb="Canvas- og timeplansynk">Canvas &amp; Timetable Sync</a>
        <a class="ghost-btn btn-lg" href="./wiseflow-practice.html" data-i18n-en="WISEflow Simulator" data-i18n-nb="WISEflow-simulator">WISEflow Simulator</a>
      </div>
    </article>

    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n-en="Feature-by-feature breakdown" data-i18n-nb="Funksjon for funksjon">Feature-by-feature breakdown</span>
      <h2 data-i18n-en="Quick comparison matrix" data-i18n-nb="Rask sammenligningsmatrise">Quick comparison matrix</h2>
      <div class="cmp-wrap">
        <table class="cmp-table">
          <thead>
            <tr>
              <th data-i18n-en="Capability" data-i18n-nb="Funksjon">Capability</th>
              <th>Study-OS</th>
              <th>Notion</th>
              <th>Anki</th>
              <th>Quizlet</th>
              <th data-i18n-en="Paid NO Exam Portals (Eksamensportalen / EnkelEksamen / Studocu)" data-i18n-nb="Betalte norske eksamensportaler (Eksamensportalen / EnkelEksamen / Studocu)">Paid NO Exam Portals (Eksamensportalen / EnkelEksamen / Studocu)</th>
            </tr>
          </thead>
          <tbody>
            <tr><td><strong>1-Click Canvas + WISEflow/Inspera Sync (21 NO Unis &amp; *.instructure.com)</strong></td><td class="cmp-yes" data-i18n-en="Built-in (v{escape(ext_version, quote=True)})" data-i18n-nb="Innebygd (v{escape(ext_version, quote=True)})">Built-in (v{escape(ext_version)})</td><td data-i18n-en="Manual / paid plugins" data-i18n-nb="Manuelt / betalte tillegg">Manual / paid plugins</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td></tr>
            <tr><td><strong>Rust/WASM &lt;1ms ⌘K Search &amp; 120Hz Tablet Ink Studio</strong></td><td class="cmp-yes" data-i18n-en="Built-in (39 KB + 49 KB WASM)" data-i18n-nb="Innebygd (39 KB + 49 KB WASM)">Built-in (39 KB + 49 KB WASM)</td><td data-i18n-en="Cloud search / no ink" data-i18n-nb="Skysøk / intet blekk">Cloud search / no ink</td><td data-i18n-en="Basic scratchpad" data-i18n-nb="Enkel skisse">Basic scratchpad</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td></tr>
            <tr><td><strong>TimeEdit &amp; Norwegian TP (.ics) Auto-Scheduler</strong></td><td class="cmp-yes" data-i18n-en="Built-in" data-i18n-nb="Innebygd">Built-in</td><td data-i18n-en="Manual calendar" data-i18n-nb="Manuell kalender">Manual calendar</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td></tr>
            <tr><td><strong>WISEflow FLOWmulti (±2% multi-box exam mode)</strong></td><td class="cmp-yes" data-i18n-en="Built-in" data-i18n-nb="Innebygd">Built-in</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td data-i18n-en="MCQ only" data-i18n-nb="Kun flervalg">MCQ only</td><td data-i18n-en="Partial / paid" data-i18n-nb="Delvis / betalt">Partial / paid</td></tr>
            <tr><td><strong>Instant Split-Screen PDF + In-PDF Search (up to 260 MB local)</strong></td><td class="cmp-yes" data-i18n-en="Built-in (local)" data-i18n-nb="Innebygd (lokal)">Built-in (local)</td><td data-i18n-en="5 MB free cap" data-i18n-nb="5 MB gratisgrense">5 MB free cap</td><td data-i18n-en="Add-ons" data-i18n-nb="Tillegg">Add-ons</td><td data-i18n-en="Paid upload" data-i18n-nb="Betalt opplasting">Paid upload</td><td data-i18n-en="Blurred / paywalled docs" data-i18n-nb="Slørede / betalingsmur">Blurred / paywalled docs</td></tr>
            <tr><td><strong>FSRS Spaced Repetition</strong></td><td class="cmp-yes" data-i18n-en="Built-in" data-i18n-nb="Innebygd">Built-in</td><td data-i18n-en="Manual" data-i18n-nb="Manuelt">Manual</td><td class="cmp-yes" data-i18n-en="Gold standard" data-i18n-nb="Gullstandard">Gold standard</td><td data-i18n-en="Basic (paywalled)" data-i18n-nb="Enkel (betalingsmur)">Basic (paywalled)</td><td data-i18n-en="Limited" data-i18n-nb="Begrenset">Limited</td></tr>
            <tr><td><strong>Long-Form Wiki &amp; Group Project Docs</strong></td><td data-i18n-en="Basic notes" data-i18n-nb="Enkle notater">Basic notes</td><td class="cmp-yes" data-i18n-en="Best-in-class" data-i18n-nb="Best i klassen">Best-in-class</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td></tr>
            <tr><td><strong>Pre-recorded Norwegian Video Courses</strong></td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td data-i18n-en="No" data-i18n-nb="Nei">No</td><td class="cmp-yes" data-i18n-en="Yes (EnkelEksamen)" data-i18n-nb="Ja (EnkelEksamen)">Yes (EnkelEksamen)</td></tr>
            <tr><td><strong data-i18n-en="Price for Full Features" data-i18n-nb="Pris for alle funksjoner">Price for Full Features</strong></td><td class="cmp-yes" data-i18n-en="100% Free (0 NOK)" data-i18n-nb="100 % gratis (0 kr)">100% Free (0 NOK)</td><td data-i18n-en="Freemium + paid AI" data-i18n-nb="Freemium + betalt AI">Freemium + paid AI</td><td class="cmp-yes" data-i18n-en="Free (iOS paid)" data-i18n-nb="Gratis (iOS betalt)">Free (iOS paid)</td><td data-i18n-en="Paywalled modes" data-i18n-nb="Betalingsmur">Paywalled modes</td><td data-i18n-en="Subscription / per-course fee" data-i18n-nb="Abonnement / per emne">Subscription / per-course fee</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n-en="Honest trade-offs" data-i18n-nb="Ærlige avveininger">Honest trade-offs</span>
      <h2 data-i18n-en="When you should pick another tool instead" data-i18n-nb="Når bør du heller velge et annet verktøy?">When you should pick another tool instead</h2>
      <ul class="seo-topics">
        <li data-i18n-en="Use Anki if you study medicine, languages, or anatomy and need 10,000+ atomic image-occlusion flashcards with heavy mobile-first review." data-i18n-nb="Bruk Anki hvis du studerer medisin, språk eller anatomi og trenger 10 000+ bilde- og glosekort med tung mobilrepetisjon."><strong>Use Anki</strong> if you study medicine, languages, or anatomy and need 10,000+ atomic image-occlusion flashcards with heavy mobile-first review.</li>
        <li data-i18n-en="Use Notion or Obsidian as your primary long-form lecture-note wiki, thesis outline, or group-assignment hub (Study-OS pairs nicely with Obsidian notes!)." data-i18n-nb="Bruk Notion eller Obsidian som hovedverktøy for lange forelesningsnotater, oppgaveskriving eller gruppeprosjekter (Study-OS fungerer flott sammen med Obsidian!)."><strong>Use Notion or Obsidian</strong> as your primary long-form lecture-note wiki, thesis outline, or group-assignment hub (Study-OS pairs nicely with Obsidian notes!).</li>
        <li data-i18n-en="Use EnkelEksamen if you specifically want paid Norwegian video lectures recorded from scratch for a course you missed completely." data-i18n-nb="Bruk EnkelEksamen hvis du spesifikt ønsker betalte norske videoforelesninger fra bunnen av for et emne du har gått glipp av."><strong>Use EnkelEksamen</strong> if you specifically want paid Norwegian video lectures recorded from scratch for a course you missed completely.</li>
        <li data-i18n-en="Use Study-OS when you want your Canvas deadlines, TimeEdit/TP classes, exam-format practice (Economics, Accounting, Finance, Math, Python &amp; OB), WISEflow FLOWmulti drills, instant side-by-side PDFs, and timed study blocks running in one free workspace." data-i18n-nb="Bruk Study-OS når du vil samle Canvas-frister, TimeEdit/TP-forelesninger, eksamensøving (økonomi, regnskap, finans, matte, Python og ledelse), WISEflow FLOWmulti, lokal PDF-leser og tidsstyrte studieøkter gratis på ett sted."><strong>Use Study-OS</strong> when you want your Canvas deadlines, TimeEdit/TP classes, exam-format practice (Economics, Accounting, Finance, Math, Python &amp; OB), WISEflow FLOWmulti drills, instant side-by-side PDFs, and timed study blocks running in one free workspace.</li>
      </ul>
    </section>

    <section style="margin-bottom:16px">
      <h2 style="margin:0 0 6px" data-i18n-en="Comparison FAQ" data-i18n-nb="Ofte stilte spørsmål om sammenligning">Comparison FAQ</h2>
      <div class="seo-faq">
{cmp_faq_html}      </div>
    </section>

    <footer class="seo-foot">
      <span data-i18n-en="Study-OS · Independent open-source student workspace." data-i18n-nb="Study-OS · Uavhengig åpen kildekode-studieplattform.">Study-OS · Independent open-source student workspace.</span>
      <nav aria-label="Footer links">
        <a href="./">App</a>
        <a href="./welcome.html" data-i18n-en="Tour" data-i18n-nb="Omvisning">Tour</a>
        <a href="./velkommen.html" lang="nb">Omvisning (NO)</a>
        <a href="./emnebase.html" data-i18n-en="Course Grades" data-i18n-nb="Emnebase">Course Grades</a>
        <a href="./grades/index.html" data-i18n-en="Global Grades" data-i18n-nb="Globale karakterer">Global Grades</a>
        <a href="./exchange-gpa-converter.html" data-i18n-en="Exchange GPA" data-i18n-nb="Utveksling GPA">Exchange GPA</a>
        <a href="./universities.html" data-i18n-en="Universities" data-i18n-nb="Universiteter">Universities</a>
        <a href="./gpa-calculator.html" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
        <a href="./bi-oslo.html">BI Oslo</a>
        <a href="./norsk.html" lang="nb">Norsk</a>
        <a href="./wiseflow-practice.html">WISEflow</a>
        <a href="./bi-canvas-timeedit-sync.html">Canvas Sync</a>
        <a href="./uni/canvas-lms.html">Canvas LMS</a>
        <a href="./notes.html" data-i18n-en="Notes" data-i18n-nb="Notater">Notes</a>
        <a href="./privacy.html" data-i18n-en="Privacy" data-i18n-nb="Personvern">Privacy</a>
        <a href="./terms.html" data-i18n-en="Terms" data-i18n-nb="Vilkår">Terms</a>
      </nav>
    </footer>
  </main>
</body>
</html>
"""
    (out_dir / "compare.html").write_text(cmp_html, encoding="utf-8")
    sitemap_entries.append((f"{base}/compare.html", "0.85", "monthly"))

    return sitemap_entries
