"""Generate the flagship SEO-safe, Brilliant-inspired bilingual showcase landing pages (`/welcome.html` EN + `/velkommen.html` NB).

Design & SEO principles:
- Instant BI / BBA / Economics relevance at top + universal student positioning for ANY Canvas (`*.instructure.com`) school worldwide.
- Emphasizes Zero AI Slop (real exercises pulled from lectures, past exams, Canvas, textbooks, Ed Discussion & TimeEdit; student-maintained
  curriculum reference sheets built with frontier reasoning models), Beat the AI Par pacing, Adamlite (Hydrogen 4) + Adamlite Synced,
  Auto-Reveal worked answers, 3-hour Trial Exams, live GPA & Grade Estimates (A-F) from Metrics, Adaptive Calendar, Mobile PWA, Side Chat,
  and 1v1 Async 24h Duels.
- Dual static pages with bidirectional `hreflang="en"` / `hreflang="nb"` / `hreflang="x-default"`, clean `EN | NO` pill switcher,
  SEO-safe 1st-visit browser language auto-switch (never fires on bots/crawlers), `VideoObject` + `WebPage` + `BreadcrumbList` + `FAQPage`
  JSON-LD, and `/welcome.md` + `/velkommen.md` GEO mirrors.
"""

from __future__ import annotations

import hashlib
import json
from html import escape
from pathlib import Path
from typing import Any


SHOWCASE_FAQS: list[tuple[str, str]] = [
    (
        "Are the exercises real university exam problems or generic AI-generated tasks?",
        "Real curriculum problems first. Study-OS organizes exercises directly from university lectures, past exams, Canvas assignments, textbook sets, tutoring sheets, Ed Discussion, and TimeEdit — every item is tagged with its exact source, paired with student-maintained curriculum reference sheets built with frontier reasoning models, and clearly marks any optional AI mock drills separately.",
    ),
    (
        "Does Study-OS work at my university, even if I am not at BI or in Norway?",
        "Yes. While Study-OS was built for BI, BBA, and Economics students with 1,185+ ready-to-drill curated problems, the 1-click Study-OS Sync Chrome Extension works on any Instructure Canvas university (*.instructure.com) worldwide — pulling your own courses, deadlines, timetables, and letting you drop private local PDFs up to 260 MB per file.",
    ),
    (
        "What does 'Beat the AI' mean and how does Adamlite (Hydrogen 4) work?",
        "Every problem carries a live calibrated AI-Par target pace bar — finish accurately ahead of the bar to score a Beat-the-AI mastery win. Whenever you want help, Adamlite (powered by Hydrogen 4) reads your exact question and matching reference notes via an explicit [Context] toggle pill, and Auto-Reveal lets you inspect worked solutions on demand.",
    ),
    (
        "How does 1-click Canvas & timetable sync protect my university password?",
        "The Manifest V3 Chrome Extension reads courses, deadlines, and TimeEdit/TP timetables strictly from your already-signed-in browser tabs — it never asks for, sees, or stores your university or Feide password, and copyrighted course PDFs stay privately in your browser's local IndexedDB.",
    ),
    (
        "How do 1v1 Async 24h Duels and live GPA / grade estimates work?",
        "Challenge any classmate from the leaderboard, profile card, or Side Chat: play your 5-minute, 6-question sprint now and give them 24 hours to beat your ghost run for real Elo. Meanwhile, the Metrics Tab combines your verified accuracy, Beat-the-AI rate, and FSRS-5 mastery into live course grade estimates (A-F) and GPA projections.",
    ),
]

SHOWCASE_FAQS_NO: list[tuple[str, str]] = [
    (
        "Er oppgavene ekte universitetseksamener eller generisk AI-slop?",
        "Ekte pensumoppgaver først. Study-OS samler oppgaver direkte fra forelesninger, tidligere eksamener, Canvas-innleveringer, pensumbøker, øvingstimer, Ed Discussion og TimeEdit — hver oppgave merkes med nøyaktig kilde, kobles til studentvedlikeholdte formelark bygget på pensum med toppmodeller, og holder eventuelle AI-øvingsoppgaver tydelig adskilt.",
    ),
    (
        "Funker Study-OS på mitt universitet, selv om jeg ikke går på BI?",
        "Ja. Study-OS er bygget for BI-, BBA- og økonomistudenter med over 1 185 ferdige pensumoppgaver, men Study-OS Sync Chrome-utvidelsen funker med 1 klikk på alle Canvas-universiteter (*.instructure.com) verden over — inkludert NTNU, NHH, UiO, UiA, UiB, OsloMet — og lar deg slippe egne PDF-er opptil 260 MB helt lokalt.",
    ),
    (
        "Hva betyr «Beat the AI» og hvordan fungerer Adamlite (Hydrogen 4)?",
        "Hver oppgave har en kalibrert AI-Par tidslinje — løser du riktig før tiden går ut scorer du en Beat-the-AI-seier. Trenger du hjelp leser Adamlite (drevet av Hydrogen 4) akkurat den oppgaven og pensumnotatene du ser på via [Context]-bryteren, og med Auto-Reveal får du trinnvis fasit når du vil.",
    ),
    (
        "Hvordan beskytter 1-klikks Canvas- og TimeEdit-synk passordet mitt?",
        "Chrome-utvidelsen leser fag, frister og TimeEdit/TP-timeplaner kun fra fanene du allerede er innlogget i. Den ber aldri om, ser aldri og lagrer aldri BI- eller Feide-passordet ditt, og kurs-PDF-er blir liggende helt privat i nettleserens lokale IndexedDB.",
    ),
    (
        "Hvordan fungerer 1v1-dueller (24t) og live karakter- og snittestimat?",
        "Utfordre en medstudent fra topplisten eller Side Chat: spill din 5-minutters sprint med 6 oppgaver nå, så får de 24 timer på å slå resultatet ditt for ekte Elo-rating. Samtidig beregner Metrics-fanen live karakterestimat (A–F) og karaktersnitt (GPA) basert på ekte treffsikkerhet, Beat-the-AI % og FSRS-5.",
    ),
]


def _asset_hash(out_dir: Path, rel: str) -> str:
    p = out_dir / rel
    if not p.is_file():
        return ""
    return hashlib.sha256(p.read_bytes()).hexdigest()[:8]


def _v_url(out_dir: Path, rel: str) -> str:
    h = _asset_hash(out_dir, rel)
    return f"./{rel}?v={h}" if h else f"./{rel}"


def _build_copy(lang: str, *, total_qs: int, ext_version: str) -> dict[str, Any]:
    if lang == "nb":
        return {
            "html_lang": "nb",
            "data_lang": "nb",
            "filename": "velkommen.html",
            "md_filename": "velkommen.md",
            "other_filename": "welcome.html",
            "title": "Study-OS · Gratis eksamensworkspace for BI, BBA & alle Canvas-universiteter",
            "meta_desc": f"Laget for BI-, BBA- og økonomistudenter — funker med alle Canvas-universiteter. {total_qs:,}+ ekte eksamens- og forelesningsoppgaver, 1-klikks Canvas/TimeEdit-synk, Adamlite (Hydrogen 4), live karakterestimat og 1v1-dueller.",
            "og_title": "Study-OS · Ekte eksamensoppgaver, 1-klikks Canvas-synk, Adamlite & 1v1-dueller",
            "og_desc": "Null AI-slop: ekte forelesninger, tidligere eksamener, Canvas, Ed Discussion & TimeEdit i ett arbeidsrom — 100 % gratis og åpen kildekode.",
            "crumb_name": "Interaktiv omvisning (NO)",
            "video_name": "Study-OS 15-sekunders omvisning: Eksamensbank, arbeidsark, Adamlite Hydrogen 4, Metrics & 1v1-duell",
            "video_desc": "15-sekunders live demo av Study-OS med ekte oppgavebank, 3-spalters regnskapsoppgave med automatisk retting, Adamlite (Hydrogen 4), Metrics, kalender og 1v1 24t-duell.",
            "skip": "Hopp til hovedinnhold",
            "nav_tour": "15s Tour",
            "nav_courses": "Pensum & Sync",
            "nav_features": "Funksjoner",
            "nav_duels": "1v1-dueller",
            "nav_compare": "Sammenlign",
            "nav_sync": "Canvas-synk",
            "nav_start": "Åpne gratis",
            "kicker": "Laget for BI, BBA & ØkAd · Funker med alle Canvas-universiteter · Gratis",
            "h1_a": "Ditt personlige arbeidsrom for ",
            "h1_b": "ekte eksamenstrening.",
            "hero_lead": "Ekte oppgaver fra <strong>forelesninger, alle tidligere eksamener, Canvas, Ed Discussion og TimeEdit</strong> — null generisk AI-slop. Synk ditt Canvas-universitet med 1 klikk, løs interaktive arbeidsark med <strong>Auto-Reveal</strong> og <strong>Adamlite (Hydrogen 4)</strong>, følg live karakterestimat og slå medstudenter i 1v1-dueller.",
            "cta_primary": "Åpne Study-OS Gratis →",
            "cta_secondary": "1-klikks Canvas-synk",
            "trust": [
                "✓ Laget av studenter · Null AI-slop",
                "✓ Alle <code>*.instructure.com</code> Canvas-skoler",
                "✓ 0 kr for alltid · Null reklame",
                "✓ Private lokale PDF-er (260 MB)",
            ],
            "fan": [
                ("1-klikks synk", "BI & alle Canvas-skoler", False, [("Canvas LMS", "✓ Synket", True), ("TimeEdit & Ed", "Live", False), ("Null passord", "Lokalt", False)]),
                ("Null AI-slop", "Ekte pensum & eksamener", False, [("Tidligere eksamen", "Kildemerket", True), ("Forelesning + Bok", "Verifisert", True), ("Studentvedlikeholdt", "Oppdatert", False)]),
                ("Adamlite · Hydrogen 4", "Kontekstbevisst AI-veileder", True, [("🛡 Context PÅ · T2.1", "", False), ("Gross profit = 74 000 ✓", "", False), ("→ Slo AI-par med 1m 22s", "", False)]),
                ("Beat the AI", "Live eksamensfart & fasit", False, [("Du: 1m 42s", "Par 3m 00s ✓", True), ("Auto-Reveal", "Trinnvis fasit", False), ("3t prøveeksamen", "Blind / Guidet", False)]),
                ("Metrics & snitt", "Live karakter- & GPA-estimat", False, [("Estimert karakter", "A (92 %)", True), ("Fokus-effektivitet", "90 %", True), ("FSRS-5 14 dager", "Prognose", False)]),
                ("1v1-dueller (24t)", "Slå spøkelsesrunder", False, [("🏆 Seier 6–4", "+16 Elo", True), ("GM · 1 468 Elo", "14 kamper", False), ("Samme 6 oppgaver", "5 min", False)]),
            ],
            "tour_tag": "Se alt kjøre live",
            "tour_h2": "15 sekunder gjennom hele det ekte arbeidsrommet",
            "tour_p": "Ingen falske mockups — hvert klipp er tatt opp rett inne i Study-OS med ekte pensumoppgaver, formler og 1v1-dueller.",
            "chrome_label": "Live interaktivt opptak · 24fps",
            "tabs_clip": [
                ("reel", "✦ Full 15s Tour", "15s Tour · Hjem → Eksamensbank → Lee Company + Hydrogen 4 → Metrics & Kalender → 1v1-duell"),
                ("workspace", "📐 Arbeidsark & Hydrogen 4", "3-spalters arbeidsrom · Lee Company automatisk retting + Auto-Reveal + Adamlite (Hydrogen 4)"),
                ("social", "💬 Deling & Side Chat", "Del oppgave → Høyre Side Chat + offentlig studiemetrikk-kort"),
                ("duels", "⚔️ 1v1-dueller & Elo", "Sjakk-toppliste + 1v1 24t-duell (+16 Elo seier)"),
            ],
            "pause_lbl": "Pause",
            "subj_tag": "Bygget for BI, BBA & alle Canvas-studenter",
            "subj_h2": f"Fra dine egne Canvas-fag til {total_qs:,}+ ekte pensumoppgaver",
            "subj_p": "Koble til hvilket som helst <code>*.instructure.com</code>-universitet med 1 klikk for å hente egne fag, frister og forelesninger — eller hopp rett inn i ferdige eksamensbanker.",
            "topic_tabs": [
                ("canvas", "Canvas-synk Ext"),
                ("curriculum", "Ekte pensum & Beat the AI"),
                ("adamlite", "Adamlite (Hydrogen 4)"),
                ("metrics", "Metrics & Snittestimat"),
                ("calendar", "Kalender & Mobil"),
            ],
            "p_canvas": {
                "tag": f"Study-OS Sync Chrome-utvidelse v{ext_version}",
                "h3": "1-klikks synk for BI og alle Canvas-universiteter",
                "bullets": [
                    "Funker på alle <code>*.instructure.com</code>-skoler",
                    "Henter fag, moduler og innleveringsfrister",
                    "TimeEdit & TP <code>.ics</code> forelesningstimeplan",
                    "Ed Discussion spørsmål og diskusjonslenker",
                    "Privat lokalt PDF-hvelv (260 MB per fil)",
                    "Aldri deling av BI- eller Feide-passord",
                    "Oppdaterer stille når du åpner Canvas",
                    "Støtter Chrome, Brave, Edge og Arc",
                ],
                "cta": "Legg til fra Chrome Web Store ↗",
                "cta_href": "https://chromewebstore.google.com/detail/study-os-sync/fmicoggjnplakkankhdjfdebbclohmih",
                "cta_ext": True,
                "box_h4": "Slik funker 1-klikks synk uten passord",
                "rows": [
                    ("1. Legg til fra Chrome Web Store", "1 klikk", True),
                    ("2. Klikk «Connect extension» i appen", "Null klipp/lim", True),
                    ("3. Henter Canvas, TimeEdit & Ed", "Auto-planlagt", True),
                    ("4. Kurs-PDF-er blir hos deg", "Kun IndexedDB", False),
                ],
                "foot": 'Bygget for BI, BBA og studenter verden over — pluss ferdig oppsett for <a href="./universities.html">13+ norske universiteter</a>.',
            },
            "p_curr": {
                "tag": f"{total_qs:,}+ kildemerkede oppgaver · Null AI-slop",
                "h3": "Ekte forelesninger, tidligere eksamener, Auto-Reveal & Beat the AI",
                "bullets": [
                    "Oppgaver fra forelesninger, eksamener & Canvas",
                    "Formelark bygget på pensum med toppmodeller",
                    "Vedlikeholdt av studenter med kilde-tags",
                    "<strong>Beat the AI</strong>: slå kalibrert AI-Par tidslinje",
                    "<strong>Auto-Reveal</strong>: trinnvis fasit når du vil",
                    "<strong>3-timers prøveeksamen</strong> (Blind & Guidet)",
                    "Regnskap, Økonomi, Matte & Python-retting",
                    "Nøyaktig ±2 % toleranse og fortegnssjekk",
                ],
                "cta": "Åpne ekte oppgavebank →",
                "try_h4": "Test live retting & Beat the AI her",
                "try_q": "Faste kostnader er <strong>240 000</strong>, salgspris er <strong>120</strong>/enhet og variabel kostnad er <strong>70</strong>/enhet. Hva er nullpunktet i antall enheter?",
                "try_ph": "Prøv å skrive 4800…",
                "try_btn": "Sjekk ✓",
                "try_status": "Øyeblikkelig ±2 %-retting med live Beat-the-AI Par-fart.",
            },
            "p_adam": {
                "tag": "Hydrogen 4 Chatbot + Live Agent-synk",
                "h3": "Adamlite (Hydrogen 4) & Adamlite Synced (MCP + Tablet)",
                "bullets": [
                    "Drevet av <strong>Hydrogen 4</strong> med eksakt oppgavekontekst",
                    "Tydelig <code>[🛡 Context]</code> PÅ/AV-bryter over chatten",
                    "Leser aktiv oppgave + automatisk matchet formelark",
                    "Avslører aldri fasit før du ber om det",
                    "<strong>Adamlite Synced (MCP)</strong> til VS Code & AI-agenter",
                    "<strong>Tablet Snap QR</strong> for håndskrevet matte/regnskap",
                    "Auto-beskjæring av iPad- og Android-notater",
                    "Gratis innebygd kvote eller egen API-nøkkel",
                ],
                "cta": "Åpne Adamlite i appen →",
                "box_h4": "Live kontekst — null klipp og lim",
                "rows": [
                    ("🛡 Context PÅ · Hydrogen 4", "Leser oppgaven", True),
                    ("Tablet Snap QR (4t økt)", "Auto-beskjæring", True),
                    ("Adamlite Synced (MCP)", "IDE & Agent klar", True),
                    ("Blind eksamensmodus", "Auto-slått av ✓", False),
                ],
                "foot": "Adamlite vet alltid hvilken eksamensoppgave, hvilket formelark og hvilket regnestykke du jobber med.",
            },
            "p_met": {
                "tag": "Institusjonell analyse & karakterprognose",
                "h3": "Metrics-fane med live karakterestimat (A–F) & GPA-prognose",
                "bullets": [
                    "Live <strong>eksamenskarakter-estimat (A–F)</strong> per fag",
                    "<strong>GPA / karaktersnitt-prognose</strong> fra ekte økter",
                    "Fokus-effektivitet % (null oppblåste timer)",
                    "Beat-the-AI % og vektet UPI-mestring",
                    "12-ukers konsistens-heatmap",
                    "FSRS-5 14-dagers repetisjonsprognose",
                    "Offentlig studiekort (1-klikks skjul)",
                    "Verifiserbar SHA-256 JSON & CSV-eksport",
                ],
                "cta": "Se Metrics-fanen →",
                "box_h4": "Hva Metrics-fanen beregner live",
                "rows": [
                    ("Estimert eksamenskarakter", "A / B · Live GPA", True),
                    ("Aktiv løsning vs skjermdrift", "90 % effektivitet", True),
                    ("Beat the AI Par-rate", "84 % · UPI 124", True),
                    ("FSRS-5 neste 14 dager", "Auto-prognose", False),
                ],
                "foot": "Null spøkelsestimer — forlatte faner blåser aldri opp studietiden eller karakterestimatet ditt.",
            },
            "p_cal": {
                "tag": "Døgnrytme-kalender + Mobil/Nettbrett PWA",
                "h3": "Kalender som tilpasser seg jobb, forelesninger og søvn",
                "bullets": [
                    "Live TimeEdit / TP / Google <code>.ics</code>-synk",
                    "Låser automatisk 8 timer søvn hver natt",
                    "Ukeslider for deltidsjobb og verv",
                    "Tunge regnefag i morgentopp (dypt fokus)",
                    "Synlig <strong>Study Debt</strong>-kø ved tapte økter",
                    "1-klikks «Ferdig tidlig ✓»-kreditt",
                    "Offline PWA på iPhone, Android og iPad",
                    "Eksporter studieplanen rett til din kalender",
                ],
                "cta": "Åpne Schedule Studio →",
                "slider_h4": "Prøv døgnrytme-budsjettet",
                "slider_lbl": "Betalt deltidsjobb per uke:",
                "slider_val": "10t / uke",
                "slider_peak_lbl": "Tungt analytisk fokus",
                "slider_peak_val": "22t tungt fokus (08:00–15:00)",
                "slider_rev_lbl": "Lett repetisjon + hvile",
                "slider_rev_val": "13t FSRS-repetisjon · 8t søvn låst",
                "slider_foot": "Dra slideren — Study-OS balanserer automatisk uken rundt forelesninger og jobb.",
            },
            "feat_tag": "Nyskapende funksjoner laget for studenter",
            "feat_h2": "Seks gjennombrudd du ikke finner i Canvas, Notion eller Quizlet",
            "feat_p": "Alt henger sammen — Canvas-utvidelsen mater kalenderen, ekte eksamensoppgaver synker live til Hydrogen 4, og øktene dine regner ut ekte karakterestimat.",
            "s1": (
                f"01 · Canvas Sync Chrome-utvidelse (v{ext_version})",
                "Ett klikk henter Canvas, forelesninger, TimeEdit & Ed Discussion",
                "Installer <strong>Study-OS Sync</strong> rett fra Chrome Web Store og klikk <strong>Connect extension</strong> inne i Study-OS — ingen manuell kode eller ZIP. Hver gang du åpner Canvas (<code>*.instructure.com</code>), TimeEdit, TP eller Ed Discussion, holdes emner, frister og forelesningsblokker stille oppdatert.",
                [
                    "Funker for <strong>BI, BBA og alle Canvas-universiteter</strong> — null passord eller cookies deles",
                    "Pensum-PDF-er blir 100 % privat i nettleserens IndexedDB-hvelv (aldri lastet opp)",
                    "Kobler emner automatisk og lar deg gjøre egne slides om til øvingssett",
                ],
                "Legg til Chrome-utvidelsen ↗",
            ),
            "s2": (
                "02 · Null AI-slop · Adamlite (Hydrogen 4), Beat the AI & Auto-Reveal",
                "Ekte pensumoppgaver, student-formelark og kontekstbevisst Hydrogen 4",
                "Hver oppgave er hentet fra <strong>ekte forelesninger, tidligere eksamener, Canvas og pensumbøker</strong> — paret med kuraterte formelark bygget på pensum med toppmodeller og vedlikeholdt av studenter. Slå <strong>Beat the AI</strong>-tidslinjen, bruk <strong>Auto-Reveal</strong> for fasit, øv på <strong>3-timers prøveeksamener</strong>, eller spør <strong>Adamlite (Hydrogen 4)</strong> & <strong>Adamlite Synced</strong>.",
                [
                    "Tydelig <strong>[🛡 Context]</strong>-bryter viser nøyaktig hvilken oppgave + notat Hydrogen 4 leser",
                    "<strong>Beat the AI</strong> & <strong>Auto-Reveal</strong>: mål eksamensfart og sjekk trinnvis fasit i 1 klikk",
                    "<strong>Adamlite Synced</strong>: koble VS Code / AI-agenter (MCP) og håndskrevne nettbrettnotater (Tablet Snap QR)",
                ],
                "Prøv arbeidsark & Hydrogen 4 →",
            ),
            "s3": (
                "03 · Adaptiv kalender, Study Debt & Mobil/Nettbrett PWA",
                "Døgnrytme-planlegging som passer rundt jobb, forelesninger og mobil",
                "Still inn når du våkner og hvor mange timer du jobber i uken. Study-OS låser 8 timer søvn, henter TimeEdit/TP-forelesninger og Canvas-frister, legger tunge økter i morgentoppen og ruller tapte blokker ryddig inn i <strong>Study Debt</strong>.",
                ["💻 Web & Desktop", "📱 iPhone & Android PWA", "✍️ iPad & Nettbrett Split-Screen"],
                [
                    "Fullfør kommende økter tidlig (<code>Ferdig tidlig ✓</code>) eller tilgi gammel Study Debt i 1 klikk",
                    "Installer som offline mobil- og nettbrettapp rett fra Safari eller Chrome — null App Store-lås",
                ],
                "Åpne Schedule Studio →",
            ),
            "s4": (
                "04 · Metrics-fane · Live karakter- & GPA-estimat + FSRS-5",
                "Ærlig fokus-effektivitet, live karakterestimat (A–F) og 14-dagers prognose",
                "De fleste studie-apper blåser opp timer når en fane står åpen. Study-OS skiller ekte oppgaveløsning fra skjermdrift, måler <strong>Beat the AI %</strong>, beregner <strong>live eksamenskarakter- og GPA-estimat</strong> fra metrikken din, og tegner 12-ukers heatmap.",
                [
                    "Live <strong>karakterestimat (A–F)</strong>, GPA-prognose, UPI-mestring og FSRS-5 14-dagers repetisjon",
                    "Valgfri åpen kildekode <strong>Desktop Edition</strong> måler lokalt app-fokus (null keylogging)",
                    "1-klikks <strong>SHA-256 JSON</strong> & CSV-eksport som du eier 100 % selv",
                ],
                "Utforsk Metrics-fanen →",
            ),
            "s5": (
                "05 · Del oppgaver, Side Chat & Live studiestatus",
                "Send enhver oppgave til en venn og sammenlign live studiemetrikk",
                "Send én enkelt oppgave eller en hel spilleliste rett fra oppgavevisningen. Høyre <strong>Adamlite | Chat</strong>-skuff åpner seg med delte oppgaver, live studiestatus og klikkbare profilkort — mens sosial chat holdes høflig låst under fokusøkter.",
                [
                    "Samlet <strong>Adamlite | Chat</strong>-skuff på høyre side for delte oppgaver, DM og dueller",
                    "Se hva venner øver på akkurat nå (f.eks. <code>EXC 3430 · Lee Company</code>)",
                    "Klikkbare <strong>Studiemetrikk-kort</strong> (streak, 7d timer, Beat-AI %, 14-dagers graf)",
                ],
                "Åpne Community Hub →",
            ),
            "s6": (
                "06 · 1v1-dueller (24t) & Sjakk-inspirert Elo-toppliste",
                "Utfordre medstudenter når som helst — selv med ulik timeplan",
                "Gjør eksamensdrilling til en kjapp konkurranse. Klatre gjennom sjakk-titler (<strong>GM / IM / FM / CM</strong>), fullfør 6 randomiserte oppgaver nå, og gi medstudenten 24 timer på å slå spøkelsesrunden din for ekte <strong>Elo</strong>.",
                [
                    "<strong>⚡ Spill nå · 24t Async-dueller</strong> + pausebevisste Live 5-minutters dueller",
                    "36 ferske oppgavegeneratorer i Regnskap, Økonomi, Matte og Miks",
                    "Full fasitgjennomgang etter kampen, innbyrdes statistikk og 1-klikks revansje i Side Chat",
                ],
                "Ta plassen din på topplisten →",
            ),
            "deck_tag": "Bygget for hele semesteret",
            "deck_h2": "Ett arbeidsrom fra uke 1 til eksamensmorgenen",
            "deck_p": "Klikk på et kort for å se hvordan Study-OS erstatter fem spredte student-apper.",
            "deck": [
                ("🔌", "1-klikks Canvas-synk", "BI & alle Canvas-skoler", "Hent fag, frister, forelesninger og Ed Discussion rett fra innloggede faner med ett klikk — helt uten å dele passord."),
                ("📚", "Null AI-slop pensum", "Forelesning + Eksamen", "Øv på ekte tidligere eksamener, øvingsark og studentvedlikeholdte formelark bygget på pensum — med Auto-Reveal og 3t prøveeksamen."),
                ("📄", "Privat PDF-hvelv", "260 MB offline leser", "Slipp 260 MB pensumbøker og gamle eksamener rett i Study-OS med split-screen, mørk modus og fulltekstsøk — null opplasting."),
                ("📈", "Metrics & GPA-estimat", "Karakter A–F & FSRS-5", "Se ekte fokustimer, Beat-the-AI %, live karakter- og GPA-estimat, 12-ukers heatmap og SHA-256 eksport du eier selv."),
                ("🎓", "Norsk ECTS-kalkulator", "Gratis uten innlogging", "Regn ut vektet karaktersnitt (A=5 til E=1) og se nøyaktig hvilke karakterer du trenger for MSc, siviløkonom eller utveksling."),
            ],
            "stats": [
                (total_qs, "+", "Ekte verifiserte eksamensoppgaver"),
                (260, " MB", "Private offline PDF-er per fil"),
                (36, "", "1v1-duell generatorer i regnskap/matte"),
                (0, " kr", "Gratis for alltid · Åpen kildekode"),
            ],
            "faq_tag": "Ofte stilte spørsmål",
            "faq_h2": "Spørsmål og svar",
            "closer_h2": "Det roligste eksamensrommet du kommer til å bruke er klart nå.",
            "closer_p": "Begynn å øve på 3 sekunder uten innloggingsmur — eller koble til BI / Canvas-skolen din og logg inn gratis med Google eller Passkey.",
            "closer_cta": "Start gratis nå →",
            "footer_desc": "Åpen kildekode, lokal-først eksamensplattform laget i Oslo for BI, BBA og alle Canvas-studenter verden over.",
            "f_cols": ("Produkt", "Universiteter & Verktøy", "Åpenhet & Personvern"),
            "f_links_1": [
                ("./", "Åpne arbeidsrommet", True),
                ("./bi-canvas-timeedit-sync.html", "1-klikks Canvas-synk", False),
                ("./wiseflow-practice.html", "3t Prøveeksamen (WISEflow)", False),
                ("./notes.html", "Formelark & Kursnotater", False),
                ("./compare.html", "Sammenlign alternativer", False),
            ],
            "f_links_2": [
                ("./universities.html", "Støttede skoler & Canvas", False),
                ("./bi-oslo.html", "BI Oslo kursoversikt", False),
                ("./gpa-calculator.html", "Karaktersnittkalkulator (ECTS)", False),
                ("./norsk.html", "Study-OS Norge guide", False),
                ("./welcome.html", "English Showcase", False),
            ],
            "f_links_3": [
                ("./privacy.html", "Personvern (GDPR)", False),
                ("./terms.html", "Bruksvilkår", False),
                ("./velkommen.md", "Markdown / AI-speil (.md)", False),
                ("https://github.com/shadjosef/study-os", "GitHub-kildekode (MIT) ↗", False),
            ],
            "footer_bottom": f"Study-OS · Gratis, reklamefri &amp; åpen kildekode (MIT) · Oppdatert {today_iso_placeholder}",
            "footer_loc": "Oslo, Norge · EU GDPR-hosting",
            "faqs": SHOWCASE_FAQS_NO,
        }

    # English (default)
    return {
        "html_lang": "en",
        "data_lang": "en",
        "filename": "welcome.html",
        "md_filename": "welcome.md",
        "other_filename": "velkommen.html",
        "title": "Study-OS · Built for BI, BBA & Any Canvas University · AI Tutor, Metrics & 1v1 Duels",
        "meta_desc": f"Built for BI, BBA & Economics students and works with any Canvas university. {total_qs:,}+ real past-exam & lecture problems (zero AI slop), 1-click Canvas/TimeEdit sync, Adamlite (Hydrogen 4), Beat the AI, live GPA estimates & 1v1 duels.",
        "og_title": "Study-OS · Real University Exam Workspace for BI, BBA & Any Canvas School",
        "og_desc": "Zero AI slop: real lectures, past exams, Canvas, Ed Discussion & TimeEdit in one free workspace with Adamlite (Hydrogen 4), Auto-Reveal, live GPA estimates & 1v1 24h Duels.",
        "crumb_name": "Interactive Showcase & Tour",
        "video_name": "Study-OS 15-Second Tour: Real Exam Bank, 3-Pane Worksheets, Adamlite Hydrogen 4, Metrics & 1v1 Duel",
        "video_desc": "15-second live tour of Study-OS covering real past-exam and lecture banks, auto-graded accounting worksheets, Adamlite (Hydrogen 4), Metrics GPA estimates, Adaptive Calendar, and 1v1 24h Duels.",
        "skip": "Skip to main content",
        "nav_tour": "15s Tour",
        "nav_courses": "Curriculum & Sync",
        "nav_features": "Features",
        "nav_duels": "1v1 Duels",
        "nav_compare": "Compare",
        "nav_sync": "Canvas Sync",
        "nav_start": "Get started",
        "kicker": "Built for BI, BBA & Economics · Works with any Canvas university · Free",
        "h1_a": "Your personal workspace for ",
        "h1_b": "real university exams.",
        "hero_lead": "Real problems from <strong>lectures, every past exam, Canvas, Ed Discussion &amp; TimeEdit</strong> — zero generic AI slop. Pair any Canvas university in 1 click, auto-grade worksheets with <strong>Auto-Reveal</strong> &amp; <strong>Adamlite (Hydrogen 4)</strong>, track live GPA estimates, and race classmates in 1v1 duels.",
        "cta_primary": "Open Study-OS Free →",
        "cta_secondary": "1-Click Canvas Sync",
        "trust": [
            "✓ Student-maintained · Zero AI slop",
            "✓ Any <code>*.instructure.com</code> Canvas school",
            "✓ 0 kr forever · Zero ads",
            "✓ Private local PDFs (260 MB)",
        ],
        "fan": [
            ("1-Click Sync", "BI & Any Canvas School", False, [("Canvas LMS", "✓ Synced", True), ("TimeEdit & Ed", "Live", False), ("Zero passwords", "Local", False)]),
            ("Zero AI Slop", "Real Exams & Lectures", False, [("Past Exams", "Source-tagged", True), ("Lecture + Book", "Verified", True), ("Ref Sheets", "Student-curated", False)]),
            ("Adamlite · Hydrogen 4", "Context-Aware AI Tutor", True, [("🛡 Context ON · T2.1", "", False), ("Gross profit = 74,000 ✓", "", False), ("→ Beat AI Par by 1m 22s", "", False)]),
            ("Beat the AI", "Live Exam Pace & Reveal", False, [("You: 1m 42s", "Par 3m 00s ✓", True), ("Auto-Reveal", "Worked steps", False), ("3h Trial Exam", "Blind / Guided", False)]),
            ("Metrics & GPA", "Live Grade Estimates", False, [("Projected Grade", "A (92%)", True), ("Focus Efficiency", "90%", True), ("FSRS-5 14d", "Forecast", False)]),
            ("1v1 Async Duels", "Beat Ghost Runs (24h)", False, [("🏆 Victory 6–4", "+16 Elo", True), ("GM · 1,468 Elo", "14M", False), ("Same 6 Qs", "5 min", False)]),
        ],
        "tour_tag": "See It Running Live",
        "tour_h2": "15 seconds inside the real student workspace",
        "tour_p": "Zero mockups or fake renders — every clip is recorded straight inside Study-OS with real curriculum worksheets, reference sheets, metrics, and 1v1 duels.",
        "chrome_label": "Live interactive UI recording · 24fps",
        "tabs_clip": [
            ("reel", "✦ Full 15s Tour", "15s Tour · Home → Real Course Bank → Lee Company + Hydrogen 4 → Metrics & Calendar → 1v1 Duel"),
            ("workspace", "📐 Worksheets & Hydrogen 4", "3-Pane Exam Workspace · Auto-Graded Lee Company + Auto-Reveal + Adamlite (Hydrogen 4)"),
            ("social", "💬 Share & Side Chat", "Share Exercise → Right-Side Chat + Public Study Metrics Profile"),
            ("duels", "⚔️ 1v1 Duels & Elo", "Chess-Style Leaderboard + 1v1 24h Async Duel (+16 Elo Victory)"),
        ],
        "pause_lbl": "Pause",
        "subj_tag": "Built for BI, BBA & Any Canvas Student Worldwide",
        "subj_h2": f"From your own Canvas courses to {total_qs:,}+ real curriculum problems",
        "subj_p": "Sync any <code>*.instructure.com</code> school in 1 click to bring in your lectures, Canvas assignments, Ed forums &amp; TimeEdit schedule — or drill verified exam banks immediately.",
        "topic_tabs": [
            ("canvas", "Canvas Sync Ext"),
            ("curriculum", "Real Curriculum & Beat AI"),
            ("adamlite", "Adamlite (Hydrogen 4)"),
            ("metrics", "Metrics & GPA Estimates"),
            ("calendar", "Calendar & Mobile"),
        ],
        "p_canvas": {
            "tag": f"Study-OS Sync Chrome Extension v{ext_version}",
            "h3": "1-click sync for BI and any Canvas university student",
            "bullets": [
                "Works on any <code>*.instructure.com</code> school",
                "Pulls courses, modules &amp; deadlines",
                "TimeEdit &amp; TP <code>.ics</code> lecture timetables",
                "Ed Discussion Q&amp;A course links",
                "Private local PDF vault (260 MB/file)",
                "Zero university passwords ever shared",
                "Auto-refreshes quietly when Canvas opens",
                "Chrome, Brave, Edge &amp; Arc supported",
            ],
            "cta": "Add from Chrome Web Store ↗",
            "cta_href": "https://chromewebstore.google.com/detail/study-os-sync/fmicoggjnplakkankhdjfdebbclohmih",
            "cta_ext": True,
            "box_h4": "How 1-click Canvas Sync works",
            "rows": [
                ("1. Add from Chrome Web Store", "1 click", True),
                ("2. Click Connect extension in app", "No copy/paste", True),
                ("3. Maps Canvas, TimeEdit & Ed", "Auto-scheduled", True),
                ("4. Course PDFs stay local", "IndexedDB only", False),
            ],
            "foot": 'Built for BI, BBA &amp; students worldwide — plus pre-mapped syllabus hubs for <a href="./universities.html">13+ Norwegian universities</a>.',
        },
        "p_curr": {
            "tag": f"{total_qs:,}+ Source-Tagged Problems · Zero AI Slop",
            "h3": "Real lectures, past exams, Beat the AI, Auto-Reveal &amp; 3h Trial Exams",
            "bullets": [
                "Sourced from lectures, past exams &amp; Canvas",
                "Curriculum ref sheets built with frontier models",
                "Maintained by students with source tags",
                "<strong>Beat the AI</strong>: race a calibrated live Par bar",
                "<strong>Auto-Reveal</strong>: worked answers on demand",
                "<strong>3-Hour Trial Exams</strong> (Blind &amp; Guided)",
                "Accounting, Economics, Maths &amp; Python grading",
                "Exact ±2% tolerance + cash-flow sign warnings",
            ],
            "cta": "Open Real Problem Bank →",
            "try_h4": "Test live grading &amp; Beat the AI right here",
            "try_q": "Fixed costs are <strong>240,000</strong>, selling price is <strong>120</strong>/unit, and variable cost is <strong>70</strong>/unit. What is break-even volume in units?",
            "try_ph": "Try typing 4800…",
            "try_btn": "Check ✓",
            "try_status": "Instant ±2% tolerance grading with live Beat-the-AI Par pacing.",
        },
        "p_adam": {
            "tag": "Hydrogen 4 Chatbot + Live Agent Sync",
            "h3": "Adamlite (Hydrogen 4) &amp; Adamlite Synced (MCP + Tablet)",
            "bullets": [
                "Powered by <strong>Hydrogen 4</strong> with live question context",
                "Explicit <code>[🛡 Context]</code> ON/OFF pill above chat",
                "Reads active problem + matched formula sheet",
                "Never leaks spoilers before you ask",
                "<strong>Adamlite Synced (MCP)</strong> for VS Code &amp; AI agents",
                "<strong>Tablet Snap QR</strong> for handwritten iPad/Android work",
                "Auto-crops ink math &amp; T-accounts cleanly",
                "Built-in free daily quota or bring your own key",
            ],
            "cta": "Open Adamlite in Workspace →",
            "box_h4": "Live Context — Zero Copy-Paste",
            "rows": [
                ("🛡 Context ON · Hydrogen 4", "Reads active Q", True),
                ("Tablet Snap QR (4h session)", "Ink auto-crop", True),
                ("Adamlite Synced (MCP)", "IDE &amp; Agent ready", True),
                ("Blind Exam Mode", "Auto-disabled ✓", False),
            ],
            "foot": "Your AI tutor always knows the exact exam problem, curriculum reference sheet, and step you are working on.",
        },
        "p_met": {
            "tag": "Full-Visibility Study Analytics &amp; Grade Projections",
            "h3": "Metrics Tab with live exam grade (A–F) &amp; GPA estimates",
            "bullets": [
                "Live <strong>exam grade estimate (A–F)</strong> per course",
                "<strong>GPA projection</strong> powered by real sessions",
                "Reconciled Focus Efficiency % (zero drift)",
                "Beat-the-AI % &amp; UPI weighted mastery",
                "12-week consistency heatmap",
                "FSRS-5 14-day spaced review forecast",
                "Public-by-default opt-out profile card",
                "Verifiable SHA-256 JSON &amp; CSV exports",
            ],
            "cta": "Inspect Metrics Tab →",
            "box_h4": "What the Metrics Tab calculates live",
            "rows": [
                ("Projected Exam Grade", "A / B · Live GPA", True),
                ("Active Study vs Screen Drift", "90% Efficiency", True),
                ("Beat the AI Par Rate", "84% · UPI 124", True),
                ("FSRS-5 Due Next 14 Days", "Auto-forecast", False),
            ],
            "foot": "Zero phantom hours — abandoned tabs never inflate your study totals or grade estimates.",
        },
        "p_cal": {
            "tag": "Circadian Planning + Mobile/Tablet PWA",
            "h3": "Calendar that adapts to paid work, lectures &amp; sleep",
            "bullets": [
                "Live TimeEdit / TP / Google <code>.ics</code> sync",
                "Protects 8 hours of sleep automatically",
                "Weekly paid work-hours budget slider",
                "Deep Focus math/acct in peak morning",
                "Transparent <strong>Study Debt</strong> rollover stack",
                "1-click “Done early ✓” credit",
                "Offline PWA on iPhone, Android &amp; iPad",
                "Export study plan back to any calendar",
            ],
            "cta": "Open Schedule Studio →",
            "slider_h4": "Try the Circadian Budget Slider",
            "slider_lbl": "Weekly paid work / part-time job:",
            "slider_val": "10h / wk",
            "slider_peak_lbl": "Peak analytical budget",
            "slider_peak_val": "22h Peak Deep Focus (08:00–15:00)",
            "slider_rev_lbl": "Lighter review + rest",
            "slider_rev_val": "13h Evening FSRS Review · 8h Sleep Locked",
            "slider_foot": "Drag the slider — Study-OS automatically rebalances your week around classes and work.",
        },
        "feat_tag": "Novel Capabilities Built for Real Students",
        "feat_h2": "Six breakthroughs you won&rsquo;t find in Canvas, Notion, or Quizlet",
        "feat_p": "Every piece talks to the next — your Canvas extension feeds your circadian calendar, real past-exam tasks sync live to Hydrogen 4, and your sessions power live grade &amp; GPA estimates.",
        "s1": (
            f"01 · Canvas Sync Chrome Extension (v{ext_version})",
            "One click pulls Canvas, lectures, TimeEdit &amp; Ed Discussion",
            "Add <strong>Study-OS Sync</strong> straight from the Chrome Web Store and click <strong>Connect extension</strong> inside Study-OS — zero ZIP installs or manual codes. Whenever you open Canvas (<code>*.instructure.com</code>), TimeEdit, TP, or Ed Discussion, your courses, assignment deadlines, and lecture blocks stay silently up to date.",
            [
                "Works for <strong>BI, BBA &amp; any Canvas university worldwide</strong> — zero school passwords exported",
                "Course PDFs stay 100% private in your browser&rsquo;s IndexedDB vault (never uploaded to servers)",
                "Auto-matches overlapping subjects &amp; lets you turn your own slides into study sets",
            ],
            "Add Chrome Extension ↗",
        ),
        "s2": (
            "02 · Zero AI Slop · Adamlite (Hydrogen 4), Beat the AI &amp; Auto-Reveal",
            "Real exam problems, student-curated ref sheets &amp; Hydrogen 4 AI",
            "Every problem comes straight from <strong>real lectures, past exams, Canvas, and textbooks</strong> — paired with curriculum-grounded reference sheets built using frontier reasoning models and maintained by students. Race the live <strong>Beat the AI</strong> Par bar, trigger <strong>Auto-Reveal</strong> worked steps, sit <strong>3-hour Trial Exams</strong>, or ask <strong>Adamlite (Hydrogen 4)</strong> &amp; <strong>Adamlite Synced</strong>.",
            [
                "Explicit <strong>[🛡 Context]</strong> toggle pill shows the exact attached exercise + curriculum notes",
                "<strong>Beat the AI</strong> &amp; <strong>Auto-Reveal</strong>: measure real exam speed &amp; unlock worked steps on demand",
                "<strong>Adamlite Synced</strong>: live MCP bridge to VS Code/agents + <strong>Tablet Snap QR</strong> ink auto-crop",
            ],
            "Try Worksheets &amp; Hydrogen 4 →",
        ),
        "s3": (
            "03 · Adaptive Calendar, Study Debt &amp; Mobile/Tablet PWA",
            "Circadian study blocks that fit lectures, paid work &amp; every screen",
            "Set your wake-up time and weekly paid work hours. Study-OS locks in 8 hours of sleep, imports your TimeEdit / TP lectures and Canvas deadlines, slots heavy problems into peak morning focus, and rolls missed blocks cleanly into visible <strong>Study Debt</strong>.",
            ["💻 Web &amp; Desktop", "📱 iPhone &amp; Android PWA", "✍️ iPad &amp; Tablet Split-Screen"],
            [
                "Finish upcoming blocks early (<code>Done early ✓</code>) or forgive overdue debt in 1 click",
                "Install as an offline-ready mobile &amp; tablet app directly from Safari or Chrome — zero App Store lock-in",
            ],
            "Open Schedule Studio →",
        ),
        "s4": (
            "04 · Metrics Tab · Live Grade &amp; GPA Estimates + FSRS-5",
            "Honest focus efficiency, projected exam grades (A–F) &amp; 14-day forecasts",
            "Most study trackers inflate hours when you leave a tab open. Study-OS reconciles active problem-solving against screen drift, tracks your <strong>Beat the AI %</strong>, calculates <strong>live exam grade &amp; GPA estimates</strong> from real mastery, and plots a 12-week heatmap.",
            [
                "Live <strong>exam grade estimates (A–F)</strong>, GPA projections, UPI mastery &amp; FSRS-5 14-day forecast",
                "Optional open-source <strong>Desktop Edition</strong> adds local OS app focus tracking (zero keylogging)",
                "1-click <strong>SHA-256 Telemetry JSON</strong> &amp; RFC-4180 CSV exports you completely own",
            ],
            "Explore Metrics Tab →",
        ),
        "s5": (
            "05 · Share Exercises, Side Chat &amp; Live Study Presence",
            "Send any task to a friend &amp; check live study metrics",
            "Send a single question or filtered playlist straight from the runner. The right-docked <strong>Adamlite | Chat</strong> drawer slides open with shared task history, live classmate activity, and clickable study profiles — while keeping social chat politely locked during focus blocks.",
            [
                "Unified right-side <strong>Adamlite | Chat</strong> drawer keeps shared tasks, DMs &amp; duel history together",
                "See what friends are studying right now (e.g. <code>EXC 3430 · Lee Company</code>)",
                "Public-by-default opt-out <strong>Study Metrics Cards</strong> (streak, 7d hours, Beat-AI %, 14-day sparkline)",
            ],
            "Open Community Hub →",
        ),
        "s6": (
            "06 · 1v1 Async 24h Duels &amp; Chess-Style Elo",
            "Challenge classmates anytime — even on different schedules",
            "Turn exam drills into competitive sprints. Climb chess-style titles (<strong>GM / IM / FM / CM</strong>), finish your 6 randomized problems right now, and give your classmate 24 hours to beat your ghost run for real <strong>Elo</strong>.",
            [
                "<strong>⚡ Play Now · 24h Async Duels</strong> + break-aware Live 5-minute Duels",
                "36 fresh procedural generators across Accounting, Economics, Maths &amp; Mixed tracks",
                "Full post-match answer review, head-to-head stats &amp; 1-click rematches in Side Chat",
            ],
            "Claim Your Rank &amp; Duel →",
        ),
        "deck_tag": "Built for Real Semesters",
        "deck_h2": "One workspace from Week 1 to exam morning",
        "deck_p": "Click any workflow card to inspect how Study-OS replaces five scattered student apps.",
        "deck": [
            ("🔌", "1-Click Canvas Sync", "BI & any Canvas school", "Sync every course, assignment deadline, TimeEdit lecture, and Ed Discussion link straight from signed-in tabs — zero passwords shared."),
            ("📚", "Zero AI Slop Bank", "Past Exams + Lectures", "Drill real past exams, lectures, and student-maintained curriculum reference sheets built with frontier models — plus Auto-Reveal and 3h Trial Exams."),
            ("📄", "Private Local PDF Vault", "260 MB offline reader", "Drop 260 MB textbooks and past exams straight into Study-OS for split-screen reading with dark mode, full search, and zero server uploads."),
            ("📈", "Metrics & GPA Estimates", "Grade A–F & FSRS-5", "Track real study hours vs. drift, Beat-the-AI %, live exam grade & GPA estimates, 12-week heatmaps, and verifiable SHA-256 exports."),
            ("🎓", "ECTS GPA Calculator", "Free zero-login tool", "Model your entire degree average with exact ECTS credit weights (A=5 to E=1) and plan the exact grades you need for MSc or exchange."),
        ],
        "stats": [
            (total_qs, "+", "Real Source-Tagged Exam Problems"),
            (260, " MB", "Private Offline PDFs per File"),
            (36, "", "Randomized 1v1 Duel Generators"),
            (0, " kr", "Forever Free · Open Source"),
        ],
        "faq_tag": "Questions Answered",
        "faq_h2": "Frequently asked questions",
        "closer_h2": "The calmest exam workspace you&rsquo;ll ever use is ready now.",
        "closer_p": "Start practicing in 3 seconds with zero signup wall — or connect BI / your Canvas university and sign in free with Google or Passkey.",
        "closer_cta": "Get started free →",
        "footer_desc": "Open-source, local-first university study workspace built in Oslo for BI, BBA &amp; any Canvas student worldwide.",
        "f_cols": ("Product", "Universities &amp; Tools", "Transparency &amp; Open Source"),
        "f_links_1": [
            ("./", "Open Workspace", True),
            ("./bi-canvas-timeedit-sync.html", "1-Click Canvas Sync", False),
            ("./wiseflow-practice.html", "3h Trial Exam Simulator", False),
            ("./notes.html", "Formula &amp; Course Notes", False),
            ("./compare.html", "Compare Alternatives", False),
        ],
        "f_links_2": [
            ("./universities.html", "Supported Schools &amp; Canvas", False),
            ("./bi-oslo.html", "BI Oslo Course Hub", False),
            ("./gpa-calculator.html", "ECTS GPA Calculator", False),
            ("./velkommen.html", "Norsk forside (NB)", False),
            ("./norsk.html", "Study-OS på norsk", False),
        ],
        "f_links_3": [
            ("./privacy.html", "Privacy Policy (GDPR)", False),
            ("./terms.html", "Terms of Use", False),
            ("./welcome.md", "Markdown / AI Mirror (.md)", False),
            ("https://github.com/shadjosef/study-os", "GitHub Source (MIT) ↗", False),
        ],
        "footer_bottom": f"Study-OS · Free, ad-free &amp; open source (MIT) · Updated {today_iso_placeholder}",
        "footer_loc": "Oslo, Norway · EU GDPR hosting",
        "faqs": SHOWCASE_FAQS,
    }


today_iso_placeholder = "__TODAY_ISO__"


def _render_showcase_variant(
    out_dir: Path,
    *,
    lang: str,
    base_url: str,
    seo_css_root: str,
    total_qs: int,
    ext_version: str,
    today_iso: str,
) -> str:
    base = base_url.rstrip("/")
    c = _build_copy(lang, total_qs=total_qs, ext_version=ext_version)
    en_url = f"{base}/welcome.html"
    nb_url = f"{base}/velkommen.html"
    page_url = nb_url if lang == "nb" else en_url
    md_url = f"{base}/{c['md_filename']}"

    showcase_css = _v_url(out_dir, "showcase.css")
    showcase_js = _v_url(out_dir, "js/showcase.js")

    hero_webm = _v_url(out_dir, "media/hero-reel.webm")
    hero_mp4 = _v_url(out_dir, "media/hero-reel.mp4")
    hero_poster = _v_url(out_dir, "media/poster-hero.png")

    ws_webm = _v_url(out_dir, "media/clip-workspace.webm")
    ws_mp4 = _v_url(out_dir, "media/clip-workspace.mp4")
    ws_poster = _v_url(out_dir, "media/poster-workspace.png")

    soc_webm = _v_url(out_dir, "media/clip-share-chat.webm")
    soc_mp4 = _v_url(out_dir, "media/clip-share-chat.mp4")
    soc_poster = _v_url(out_dir, "media/poster-social.png")

    duel_webm = _v_url(out_dir, "media/clip-duels.webm")
    duel_mp4 = _v_url(out_dir, "media/clip-duels.mp4")
    duel_poster = _v_url(out_dir, "media/poster-duels.png")

    ext_gif = _v_url(out_dir, "media/ext-sync-demo.gif")
    sched_png = _v_url(out_dir, "media/shot-schedule.png")
    metrics_png = _v_url(out_dir, "media/shot-metrics.png")

    clip_assets = {
        "reel": (hero_webm, hero_mp4, hero_poster),
        "workspace": (ws_webm, ws_mp4, ws_poster),
        "social": (soc_webm, soc_mp4, soc_poster),
        "duels": (duel_webm, duel_mp4, duel_poster),
    }

    ld_graph: dict[str, Any] = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Study-OS Workspace", "item": f"{base}/"},
                    {"@type": "ListItem", "position": 2, "name": c["crumb_name"], "item": page_url},
                ],
            },
            {
                "@type": "WebPage",
                "@id": f"{page_url}#webpage",
                "url": page_url,
                "name": c["title"],
                "description": c["meta_desc"],
                "image": f"{base}/og-image.png?v=2",
                "dateModified": today_iso,
                "inLanguage": c["html_lang"],
                "isPartOf": {"@id": f"{base}/#website"},
            },
            {
                "@type": "VideoObject",
                "name": c["video_name"],
                "description": c["video_desc"],
                "thumbnailUrl": f"{base}/media/poster-hero.png",
                "contentUrl": f"{base}/media/hero-reel.mp4",
                "uploadDate": f"{today_iso}T10:00:00+01:00",
                "duration": "PT15S",
                "publisher": {
                    "@type": "Organization",
                    "name": "Study-OS",
                    "logo": {"@type": "ImageObject", "url": f"{base}/pwa/icon-192-v2.png", "width": 192, "height": 192},
                },
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                    for q, a in c["faqs"]
                ],
            },
        ],
    }

    # Build card fan
    fan_cards_html: list[str] = []
    for eyebrow, title, is_dark, rows in c["fan"]:
        if is_dark:
            body_html = (
                f'            <div class="sc-fan-visual is-dark">\n'
                f'              <div>{rows[0][0]}</div>\n'
                f'              <div style="color:#6ee7b7">{rows[1][0]}</div>\n'
                f'              <div style="color:#cbd5e1">{rows[2][0]}</div>\n'
                f'            </div>'
            )
        else:
            r_html = "\n".join(
                f'              <div class="sc-mini-row{" is-ok" if ok else ""}"><span>{lhs}</span><span>{rhs}</span></div>'
                for lhs, rhs, ok in rows
            )
            body_html = f'            <div class="sc-fan-visual">\n{r_html}\n            </div>'
        fan_cards_html.append(
            f"""          <div class="sc-fan-card">
            <span class="sc-fan-eyebrow">{eyebrow}</span>
            <span class="sc-fan-title">{title}</span>
{body_html}
          </div>"""
        )

    # Build clip switcher tabs
    clip_tabs_html: list[str] = []
    for idx, (key, label, caption) in enumerate(c["tabs_clip"]):
        w, m, p = clip_assets[key]
        act = " is-active" if idx == 0 else ""
        sel = "true" if idx == 0 else "false"
        clip_tabs_html.append(
            f"""          <button type="button" class="sc-tab-btn{act}" role="tab" aria-selected="{sel}"
            data-hero-clip="{key}"
            data-clip-webm="{w}" data-clip-mp4="{m}" data-clip-poster="{p}"
            data-clip-caption="{escape(caption)}">
            {label}
          </button>"""
        )

    topic_tabs_html = "\n".join(
        f'          <button type="button" class="sc-tab-btn{" is-active" if i == 0 else ""}" role="tab" aria-selected="{"true" if i == 0 else "false"}" data-topic-tab="{k}">{lbl}</button>'
        for i, (k, lbl) in enumerate(c["topic_tabs"])
    )

    def _bullets(items: list[str], cls: str = "sc-bullet-list") -> str:
        return f'            <ul class="{cls}">\n' + "\n".join(f"              <li>{it}</li>" for it in items) + "\n            </ul>"

    def _mini_rows(rows: list[tuple[str, str, bool]]) -> str:
        return "\n".join(
            f'              <div class="sc-mini-row{" is-ok" if ok else ""}"><span>{a}</span><span>{b}</span></div>'
            for a, b, ok in rows
        )

    deck_html = "\n".join(
        f"""            <article class="sc-deck-card{" is-active" if i == 2 else ""}" data-deck-idx="{i}">
              <p class="sc-deck-quote">{escape(quote)}</p>
              <div class="sc-deck-meta">
                <span class="sc-deck-ico" aria-hidden="true">{ico}</span>
                <div><strong>{escape(t)}</strong><small>{escape(sub)}</small></div>
              </div>
            </article>"""
        for i, (ico, t, sub, quote) in enumerate(c["deck"])
    )
    deck_dots = "\n".join(
        f'            <button type="button" data-deck-dot="{i}"{" class=\"is-active\"" if i == 2 else ""} aria-label="{escape(t)}"></button>'
        for i, (_, t, _, _) in enumerate(c["deck"])
    )
    stats_html = "\n".join(
        f"""          <div class="sc-stat-card">
            <strong class="sc-stat-num" data-count-to="{num}" data-count-suffix="{escape(suf)}">{num:,}{escape(suf)}</strong>
            <span class="sc-stat-label">{escape(lbl)}</span>
          </div>"""
        for num, suf, lbl in c["stats"]
    )
    faqs_html = "\n".join(
        f"""        <details class="seo-faq-item">
          <summary>{escape(q)}</summary>
          <p>{escape(a)}</p>
        </details>"""
        for q, a in c["faqs"]
    )

    def _footer_col(heading: str, links: list[tuple[str, str, bool]]) -> str:
        lis = []
        for href, text, enter in links:
            ext = ' target="_blank" rel="noopener"' if href.startswith("http") else ""
            ent = " data-enter-workspace" if enter else ""
            lis.append(f'          <li><a href="{href}"{ent}{ext}>{text}</a></li>')
        return f'      <div class="sc-footer-col">\n        <h3>{heading}</h3>\n        <ul>\n' + "\n".join(lis) + "\n        </ul>\n      </div>"

    p_can = c["p_canvas"]
    p_cur = c["p_curr"]
    p_adm = c["p_adam"]
    p_met = c["p_met"]
    p_cal = c["p_cal"]
    s1, s2, s3, s4, s5, s6 = c["s1"], c["s2"], c["s3"], c["s4"], c["s5"], c["s6"]
    footer_bottom = c["footer_bottom"].replace(today_iso_placeholder, today_iso)

    en_active = " is-active" if lang != "nb" else ""
    nb_active = " is-active" if lang == "nb" else ""

    html = f"""<!doctype html>
<html lang="{c['html_lang']}" data-sc-lang="{c['data_lang']}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>{escape(c['title'])}</title>
  <meta name="description" content="{escape(c['meta_desc'])}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="{page_url}">
  <link rel="alternate" hreflang="en" href="{en_url}">
  <link rel="alternate" hreflang="nb" href="{nb_url}">
  <link rel="alternate" hreflang="x-default" href="{en_url}">
  <link rel="alternate" type="text/markdown" href="{md_url}" title="Study-OS Showcase Markdown version">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:url" content="{page_url}">
  <meta property="og:title" content="{escape(c['og_title'])}">
  <meta property="og:description" content="{escape(c['og_desc'])}">
  <meta property="og:image" content="{base}/og-image.png?v=2">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(c['og_title'])}">
  <meta name="twitter:description" content="{escape(c['og_desc'])}">
  <meta name="twitter:image" content="{base}/og-image.png?v=2">
  <link rel="shortcut icon" href="/favicon.ico?v=2">
  <link rel="icon" href="/favicon.ico?v=2" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/icon-48-v2.png" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/icon-96-v2.png" sizes="96x96">
  <link rel="icon" type="image/png" href="/pwa/icon-192-v2.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/pwa/icon-192-v2.png">
  <link rel="stylesheet" href="{seo_css_root}">
  <link rel="stylesheet" href="{showcase_css}">
  <script type="application/ld+json">{json.dumps(ld_graph, ensure_ascii=False)}</script>
</head>
<body class="sc-body">
  <a class="skip-link" href="#main-content">{escape(c['skip'])}</a>
  <div class="sc-progress-bar" aria-hidden="true"><div class="sc-progress-fill" id="sc-progress-fill"></div></div>

  <!-- Living ambient background orbs that glide softly with scroll -->
  <div class="sc-ambient-canvas" aria-hidden="true">
    <div class="sc-orb sc-orb-1"></div>
    <div class="sc-orb sc-orb-2"></div>
    <div class="sc-orb sc-orb-3"></div>
  </div>

  <!-- Floating frosted pill navbar with EN | NO toggle -->
  <header class="sc-nav-wrap">
    <nav class="sc-nav" id="sc-nav" aria-label="Primary navigation">
      <a class="sc-brand" href="./" data-enter-workspace>
        <img src="./pwa/icon-48-v2.png" alt="Study-OS" width="26" height="26">
        <span>Study-OS</span>
      </a>
      <div class="sc-nav-links">
        <a href="#live-tour">{escape(c['nav_tour'])}</a>
        <a href="#subjects">{escape(c['nav_courses'])}</a>
        <a href="#features">{escape(c['nav_features'])}</a>
        <a href="#duels">{escape(c['nav_duels'])}</a>
        <a href="./compare.html">{escape(c['nav_compare'])}</a>
      </div>
      <div class="sc-nav-cta">
        <div class="sc-lang-pill" role="group" aria-label="Language">
          <a href="./welcome.html" class="{en_active.strip()}" data-sc-lang-switch="en" hreflang="en">EN</a>
          <a href="./velkommen.html" class="{nb_active.strip()}" data-sc-lang-switch="nb" hreflang="nb">NO</a>
        </div>
        <a class="sc-nav-signin" href="./bi-canvas-timeedit-sync.html">{escape(c['nav_sync'])}</a>
        <a class="sc-nav-start" href="./" data-enter-workspace>{escape(c['nav_start'])}</a>
      </div>
    </nav>
  </header>

  <main id="main-content" tabindex="-1">
    <!-- BAND 1: EDITORIAL HERO + 3D TILTED SCROLLING CARD FAN -->
    <section class="sc-band sc-band-hero" data-band-bg="#fafaf7" aria-labelledby="showcase-hero-title">
      <div class="sc-inner sc-hero">
        <div class="sc-kicker" data-reveal>
          <span class="sc-kicker-dot" aria-hidden="true"></span>
          <span>{escape(c['kicker'])}</span>
        </div>
        <h1 id="showcase-hero-title" data-reveal data-delay="1">
          {c['h1_a']}<span class="sc-grad-text">{c['h1_b']}</span>
        </h1>
        <p class="sc-hero-lead" data-reveal data-delay="2">
          {c['hero_lead']}
        </p>
        <div class="sc-hero-actions" data-reveal data-delay="3">
          <a class="sc-btn-primary" href="./" data-enter-workspace>{escape(c['cta_primary'])}</a>
          <a class="sc-btn-ghost" href="./bi-canvas-timeedit-sync.html">{escape(c['cta_secondary'])}</a>
        </div>
        <div class="sc-trust-strip" data-reveal data-delay="3">
          {"".join(f"<span>{t}</span>" for t in c["trust"])}
        </div>
      </div>

      <!-- Brilliant-style 3D tilted card fan gliding horizontally on scroll -->
      <div class="sc-fan-stage" id="sc-fan-stage" aria-label="Interactive study capabilities preview" data-reveal>
        <div class="sc-fan-track">
{chr(10).join(fan_cards_html)}
        </div>
      </div>
    </section>

    <!-- BAND 2: INTERACTIVE LIVE VIDEO STAGE -->
    <section class="sc-band" id="live-tour" data-band-bg="#ffffff" aria-labelledby="live-tour-title">
      <div class="sc-inner">
        <div class="sc-sec-head" data-reveal>
          <span class="sc-story-tag">{escape(c['tour_tag'])}</span>
          <h2 id="live-tour-title">{escape(c['tour_h2'])}</h2>
          <p>{escape(c['tour_p'])}</p>
        </div>

        <div class="sc-switcher-tabs" role="tablist" aria-label="Choose live feature clip" data-reveal>
{chr(10).join(clip_tabs_html)}
        </div>

        <div class="sc-cinema-frame" data-reveal>
          <div class="sc-browser-chrome">
            <div class="sc-dots" aria-hidden="true"><i></i><i></i><i></i></div>
            <span class="sc-url-pill">https://studyos.no/</span>
            <span>{escape(c['chrome_label'])}</span>
          </div>
          <div class="sc-video-wrap">
            <video id="sc-hero-video" data-sc-video autoplay muted loop playsinline preload="metadata" poster="{hero_poster}" width="1280" height="720">
              <source src="{hero_webm}" type="video/webm">
              <source src="{hero_mp4}" type="video/mp4">
            </video>
            <div class="sc-video-badge" id="sc-hero-badge">{escape(c['tabs_clip'][0][2])}</div>
            <button type="button" class="sc-video-ctrl" data-video-toggle="sc-hero-video" aria-label="Pause or play tour video">{escape(c['pause_lbl'])}</button>
          </div>
        </div>
      </div>
    </section>

    <!-- BAND 3: BRILLIANT-STYLE INTERACTIVE CAPABILITY & CURRICULUM EXPLORER -->
    <section class="sc-band" id="subjects" data-band-bg="#f5f5f0" aria-labelledby="subjects-title">
      <div class="sc-inner">
        <div class="sc-sec-head" data-reveal>
          <span class="sc-story-tag">{escape(c['subj_tag'])}</span>
          <h2 id="subjects-title">{escape(c['subj_h2'])}</h2>
          <p>{c['subj_p']}</p>
        </div>

        <div class="sc-switcher-tabs" role="tablist" aria-label="Choose study capability" data-reveal>
{topic_tabs_html}
        </div>

        <div class="sc-topic-card" data-reveal>
          <!-- Panel 1: Universal Canvas Sync Chrome Extension -->
          <div class="sc-topic-panel" data-topic-panel="canvas">
            <span class="sc-story-tag">{escape(p_can['tag'])}</span>
            <h3 style="margin:0;font-size:22px">{p_can['h3']}</h3>
{_bullets(p_can['bullets'], 'sc-topic-cols')}
            <a class="sc-btn-primary" style="padding:11px 22px;font-size:14px" href="{p_can['cta_href']}" target="_blank" rel="noopener">{escape(p_can['cta'])}</a>
          </div>
          <div class="sc-topic-panel" data-topic-panel="canvas">
            <div class="sc-topic-preview">
              <h4>{p_can['box_h4']}</h4>
{_mini_rows(p_can['rows'])}
              <p class="muted" style="margin:4px 0 0;font-size:12.5px">{p_can['foot']}</p>
            </div>
          </div>

          <!-- Panel 2: Real Curriculum, Zero AI Slop, Beat the AI, Auto-Reveal & Interactive Grading -->
          <div class="sc-topic-panel" data-topic-panel="curriculum" hidden>
            <span class="sc-story-tag">{escape(p_cur['tag'])}</span>
            <h3 style="margin:0;font-size:22px">{p_cur['h3']}</h3>
{_bullets(p_cur['bullets'], 'sc-topic-cols')}
            <a class="sc-btn-primary" style="padding:11px 22px;font-size:14px" href="./?view=exams" rel="nofollow" data-enter-workspace>{escape(p_cur['cta'])}</a>
          </div>
          <div class="sc-topic-panel" data-topic-panel="curriculum" hidden>
            <div class="sc-topic-preview sc-widget-box">
              <h4>{p_cur['try_h4']}</h4>
              <p style="margin:0;font-size:13.5px;color:#273330;line-height:1.45">{p_cur['try_q']}</p>
              <div class="sc-try-row">
                <input class="sc-try-input" id="sc-try-be-input" inputmode="decimal" placeholder="{escape(p_cur['try_ph'])}" aria-label="Break-even units">
                <button type="button" class="sc-try-btn" id="sc-try-be-btn">{escape(p_cur['try_btn'])}</button>
              </div>
              <div class="sc-try-status" id="sc-try-be-status" role="status">{escape(p_cur['try_status'])}</div>
            </div>
          </div>

          <!-- Panel 3: Adamlite (Hydrogen 4) + Adamlite Synced -->
          <div class="sc-topic-panel" data-topic-panel="adamlite" hidden>
            <span class="sc-story-tag">{escape(p_adm['tag'])}</span>
            <h3 style="margin:0;font-size:22px">{p_adm['h3']}</h3>
{_bullets(p_adm['bullets'], 'sc-topic-cols')}
            <a class="sc-btn-primary" style="padding:11px 22px;font-size:14px" href="./" data-enter-workspace>{escape(p_adm['cta'])}</a>
          </div>
          <div class="sc-topic-panel" data-topic-panel="adamlite" hidden>
            <div class="sc-topic-preview">
              <h4>{p_adm['box_h4']}</h4>
{_mini_rows(p_adm['rows'])}
              <p class="muted" style="margin:4px 0 0;font-size:12.5px">{p_adm['foot']}</p>
            </div>
          </div>

          <!-- Panel 4: Metrics Tab, Live Grade & GPA Estimates + FSRS-5 -->
          <div class="sc-topic-panel" data-topic-panel="metrics" hidden>
            <span class="sc-story-tag">{escape(p_met['tag'])}</span>
            <h3 style="margin:0;font-size:22px">{p_met['h3']}</h3>
{_bullets(p_met['bullets'], 'sc-topic-cols')}
            <a class="sc-btn-primary" style="padding:11px 22px;font-size:14px" href="./?view=metrics" rel="nofollow" data-enter-workspace>{escape(p_met['cta'])}</a>
          </div>
          <div class="sc-topic-panel" data-topic-panel="metrics" hidden>
            <div class="sc-topic-preview">
              <h4>{p_met['box_h4']}</h4>
{_mini_rows(p_met['rows'])}
              <p class="muted" style="margin:4px 0 0;font-size:12.5px">{p_met['foot']}</p>
            </div>
          </div>

          <!-- Panel 5: Adaptive Calendar & Mobile PWA (Interactive Slider) -->
          <div class="sc-topic-panel" data-topic-panel="calendar" hidden>
            <span class="sc-story-tag">{escape(p_cal['tag'])}</span>
            <h3 style="margin:0;font-size:22px">{p_cal['h3']}</h3>
{_bullets(p_cal['bullets'], 'sc-topic-cols')}
            <a class="sc-btn-primary" style="padding:11px 22px;font-size:14px" href="./?view=schedule" rel="nofollow" data-enter-workspace>{escape(p_cal['cta'])}</a>
          </div>
          <div class="sc-topic-panel" data-topic-panel="calendar" hidden>
            <div class="sc-topic-preview sc-widget-box">
              <h4>{p_cal['slider_h4']}</h4>
              <label class="sc-slider-row" for="sc-work-slider">
                <span>{escape(p_cal['slider_lbl'])}</span>
                <span id="sc-work-val" style="color:var(--sc-emerald)">{escape(p_cal['slider_val'])}</span>
              </label>
              <input class="sc-range" id="sc-work-slider" type="range" min="0" max="35" step="5" value="10">
              <div class="sc-mini-row is-ok"><span>{escape(p_cal['slider_peak_lbl'])}</span><span id="sc-peak-out">{escape(p_cal['slider_peak_val'])}</span></div>
              <div class="sc-mini-row"><span>{escape(p_cal['slider_rev_lbl'])}</span><span id="sc-rev-out">{escape(p_cal['slider_rev_val'])}</span></div>
              <p class="muted" style="margin:2px 0 0;font-size:12px">{escape(p_cal['slider_foot'])}</p>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- BAND 4: 6 NOVEL FEATURE VISUAL STORIES (SCROLL-SCRUBBED LIFT & FADE-UP) -->
    <section class="sc-band" id="features" data-band-bg="#eef6f2" aria-labelledby="feat-ws-title">
      <div class="sc-inner">
        <div class="sc-sec-head" data-reveal>
          <span class="sc-story-tag">{escape(c['feat_tag'])}</span>
          <h2 id="feat-ws-title">{c['feat_h2']}</h2>
          <p>{c['feat_p']}</p>
        </div>

        <!-- 01: Canvas Sync Chrome Extension -->
        <article class="sc-story-row" data-reveal data-scrub>
          <div class="sc-story-copy">
            <span class="sc-story-tag">{escape(s1[0])}</span>
            <h3>{s1[1]}</h3>
            <p>{s1[2]}</p>
{_bullets(s1[3])}
            <div style="display:flex;gap:10px;flex-wrap:wrap">
              <a class="sc-btn-primary" style="padding:11px 20px;font-size:14px" href="https://chromewebstore.google.com/detail/study-os-sync/fmicoggjnplakkankhdjfdebbclohmih" target="_blank" rel="noopener">{escape(s1[4])}</a>
              <a class="sc-btn-ghost" style="padding:11px 18px;font-size:14px" href="./bi-canvas-timeedit-sync.html">Sync Guide →</a>
            </div>
          </div>
          <div class="sc-story-media">
            <div class="sc-img-frame">
              <img src="{ext_gif}" alt="Study-OS Sync Chrome Extension 1-click pairing for Canvas LMS, TimeEdit, TP, and Ed Discussion" width="1280" height="800" loading="lazy">
            </div>
          </div>
        </article>

        <!-- 02: Zero AI Slop + Adamlite (Hydrogen 4) + Beat the AI + Auto-Reveal -->
        <article class="sc-story-row is-rev" data-reveal data-scrub>
          <div class="sc-story-copy">
            <span class="sc-story-tag">{escape(s2[0])}</span>
            <h3>{s2[1]}</h3>
            <p>{s2[2]}</p>
{_bullets(s2[3])}
            <a class="sc-btn-ghost" href="./?view=exams" rel="nofollow" data-enter-workspace>{escape(s2[4])}</a>
          </div>
          <div class="sc-story-media">
            <div class="sc-video-wrap">
              <video id="sc-vid-ws" data-sc-video muted loop playsinline preload="none" poster="{ws_poster}" width="1280" height="720">
                <source src="{ws_webm}" type="video/webm">
                <source src="{ws_mp4}" type="video/mp4">
              </video>
              <button type="button" class="sc-video-ctrl" data-video-toggle="sc-vid-ws" aria-label="Pause or play workspace clip">{escape(c['pause_lbl'])}</button>
            </div>
          </div>
        </article>

        <!-- 03: Adaptive Calendar, Study Debt & Mobile PWA -->
        <article class="sc-story-row" id="calendar" data-reveal data-scrub>
          <div class="sc-story-copy">
            <span class="sc-story-tag">{escape(s3[0])}</span>
            <h3>{s3[1]}</h3>
            <p>{s3[2]}</p>
            <div class="sc-device-pills">
              {"".join(f'<span class="sc-device-pill">{p}</span>' for p in s3[3])}
            </div>
{_bullets(s3[4])}
            <a class="sc-btn-ghost" href="./?view=schedule" rel="nofollow" data-enter-workspace>{escape(s3[5])}</a>
          </div>
          <div class="sc-story-media">
            <div class="sc-img-frame">
              <img src="{sched_png}" alt="Study-OS Adaptive Circadian Calendar with TimeEdit classes, work-hour slider, Canvas deadlines, and Study Debt" width="1280" height="720" loading="lazy">
            </div>
          </div>
        </article>

        <!-- 04: Metrics Tab & Live GPA/Grade Estimates -->
        <article class="sc-story-row is-rev" id="metrics" data-reveal data-scrub>
          <div class="sc-story-copy">
            <span class="sc-story-tag">{escape(s4[0])}</span>
            <h3>{s4[1]}</h3>
            <p>{s4[2]}</p>
{_bullets(s4[3])}
            <a class="sc-btn-ghost" href="./?view=metrics" rel="nofollow" data-enter-workspace>{escape(s4[4])}</a>
          </div>
          <div class="sc-story-media">
            <div class="sc-img-frame">
              <img src="{metrics_png}" alt="Study-OS Metrics Tab showing projected exam grade, GPA estimate, focus efficiency, Beat-the-AI Par, 12-week heatmap, and FSRS-5 forecast" width="1280" height="720" loading="lazy">
            </div>
          </div>
        </article>

        <!-- 05: Share Exercises, Side Chat & Live Presence -->
        <article class="sc-story-row" id="social-chat" data-reveal data-scrub>
          <div class="sc-story-copy">
            <span class="sc-story-tag">{escape(s5[0])}</span>
            <h3>{s5[1]}</h3>
            <p>{s5[2]}</p>
{_bullets(s5[3])}
            <a class="sc-btn-ghost" href="./?view=community" rel="nofollow" data-enter-workspace>{escape(s5[4])}</a>
          </div>
          <div class="sc-story-media">
            <div class="sc-video-wrap">
              <video id="sc-vid-soc" data-sc-video muted loop playsinline preload="none" poster="{soc_poster}" width="1280" height="720">
                <source src="{soc_webm}" type="video/webm">
                <source src="{soc_mp4}" type="video/mp4">
              </video>
              <button type="button" class="sc-video-ctrl" data-video-toggle="sc-vid-soc" aria-label="Pause or play side chat clip">{escape(c['pause_lbl'])}</button>
            </div>
          </div>
        </article>

        <!-- 06: 1v1 Async 24h Duels & Chess-Style Elo -->
        <article class="sc-story-row is-rev" id="duels" data-reveal data-scrub>
          <div class="sc-story-copy">
            <span class="sc-story-tag">{escape(s6[0])}</span>
            <h3>{s6[1]}</h3>
            <p>{s6[2]}</p>
{_bullets(s6[3])}
            <a class="sc-btn-primary" href="./?view=community" rel="nofollow" data-enter-workspace>{escape(s6[4])}</a>
          </div>
          <div class="sc-story-media">
            <div class="sc-video-wrap">
              <video id="sc-vid-duels" data-sc-video muted loop playsinline preload="none" poster="{duel_poster}" width="1280" height="720">
                <source src="{duel_webm}" type="video/webm">
                <source src="{duel_mp4}" type="video/mp4">
              </video>
              <button type="button" class="sc-video-ctrl" data-video-toggle="sc-vid-duels" aria-label="Pause or play duels clip">{escape(c['pause_lbl'])}</button>
            </div>
          </div>
        </article>
      </div>
    </section>

    <!-- BAND 5: BRILLIANT-STYLE DEPTH-STACKED 5-CARD WORKFLOW DECK + LIVE STATS -->
    <section class="sc-band" data-band-bg="#fafaf7" aria-labelledby="deck-title">
      <div class="sc-inner">
        <div class="sc-sec-head" data-reveal>
          <span class="sc-story-tag">{escape(c['deck_tag'])}</span>
          <h2 id="deck-title">{escape(c['deck_h2'])}</h2>
          <p>{escape(c['deck_p'])}</p>
        </div>

        <div class="sc-deck-wrap" data-reveal>
          <div class="sc-deck" role="region" aria-label="Study-OS core workflows">
{deck_html}
          </div>
          <div class="sc-deck-dots" aria-label="Choose workflow card">
{deck_dots}
          </div>
        </div>

        <div class="sc-stats-grid" style="margin-top:40px" data-reveal>
{stats_html}
        </div>
      </div>
    </section>

    <!-- BAND 6: QUESTIONS ANSWERED -->
    <section class="sc-band" data-band-bg="#ffffff" aria-labelledby="faq-title">
      <div class="sc-inner" data-reveal>
        <div class="sc-sec-head">
          <span class="sc-story-tag">{escape(c['faq_tag'])}</span>
          <h2 id="faq-title">{escape(c['faq_h2'])}</h2>
        </div>
        <div class="seo-faq-list" style="max-width:820px;margin:0 auto">
{faqs_html}
        </div>
      </div>
    </section>

    <!-- BAND 7: FULL-BLEED DARK CINEMATIC CLOSER -->
    <section class="sc-band-closer" id="sc-dark-closer" data-band-bg="#070d0b" aria-labelledby="closer-title">
      <div class="sc-inner" data-reveal>
        <h2 id="closer-title">{c['closer_h2']}</h2>
        <p>{escape(c['closer_p'])}</p>
        <div class="sc-hero-actions" style="margin-bottom:0">
          <a class="sc-closer-btn" href="./" data-enter-workspace>{escape(c['closer_cta'])}</a>
          <a class="sc-btn-ghost" style="background:rgba(255,255,255,0.1);border-color:rgba(255,255,255,0.24);color:#fff !important" href="https://github.com/shadjosef/study-os" target="_blank" rel="noopener">GitHub (MIT) ↗</a>
        </div>
      </div>
    </section>
  </main>

  <!-- PURE-BLACK MULTI-COLUMN EDITORIAL FOOTER -->
  <footer class="sc-footer-dark">
    <div class="sc-footer-grid">
      <div>
        <a class="sc-footer-brand" href="./" data-enter-workspace>
          <img src="./pwa/icon-48-v2.png" alt="Study-OS" width="26" height="26" style="border-radius:7px">
          <span>Study-OS</span>
        </a>
        <p style="margin:0;font-size:13.5px;line-height:1.55;max-width:280px">{c['footer_desc']}</p>
      </div>
{_footer_col(c['f_cols'][0], c['f_links_1'])}
{_footer_col(c['f_cols'][1], c['f_links_2'])}
{_footer_col(c['f_cols'][2], c['f_links_3'])}
    </div>
    <div class="sc-footer-bottom">
      <span>{footer_bottom}</span>
      <span>{escape(c['footer_loc'])}</span>
    </div>
  </footer>

  <script src="{showcase_js}" defer></script>
</body>
</html>
"""
    (out_dir / c["filename"]).write_text(html, encoding="utf-8")
    return page_url


def generate_showcase_page(
    out_dir: Path,
    *,
    base_url: str = "https://studyos.no",
    seo_css_root: str = "./seo.css",
    total_qs: int = 1185,
    total_refs: int = 6,
    ext_version: str = "1.7.3",
    today_iso: str = "2026-12-01",
) -> tuple[str, str]:
    """Write `dist/welcome.html` (EN) and `dist/velkommen.html` (NB) and return `(en_url, nb_url)`."""
    en_url = _render_showcase_variant(
        out_dir,
        lang="en",
        base_url=base_url,
        seo_css_root=seo_css_root,
        total_qs=total_qs,
        ext_version=ext_version,
        today_iso=today_iso,
    )
    nb_url = _render_showcase_variant(
        out_dir,
        lang="nb",
        base_url=base_url,
        seo_css_root=seo_css_root,
        total_qs=total_qs,
        ext_version=ext_version,
        today_iso=today_iso,
    )
    return en_url, nb_url
