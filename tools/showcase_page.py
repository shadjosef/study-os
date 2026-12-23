"""Generate the compact, high-craft bilingual showcase pages (`/welcome.html` EN + `/velkommen.html` NB).

Design & SEO principles:
- Compact startup-grade restraint (Linear/Raycast aesthetic): zero bloated repetition, zero bland light-gray boxes.
- Above the fold: Rust + WebAssembly speed positioning + flagship 60fps interactive showcase frame
  (12s 60fps Tour, live interactive ⌘K Rust Search playground, 120Hz In-House GoodNotes Pad clip + live drawable canvas,
  3-Pane Exam Runner clip, and Duels/Exams Mastery clip) + Obsidian dark-glass live EU D1 telemetry dashboard strip.
- Compact 6-card Obsidian Dark-Glass Visual Bento grid featuring real framed UI visuals (In-House 120Hz GoodNotes Studio,
  Gamified Past Exams & BI Grades, Rust/WASM specs, 1-Click Canvas + WISEflow v1.9.0 Sync Console, Adamlite AI + MCP terminal,
  and Circadian Planner + 1v1 Elo Duels).
- Dual static pages with bidirectional `hreflang="en"` / `hreflang="nb"` / `hreflang="x-default"`,
  `VideoObject` + `WebPage` + `BreadcrumbList` + `FAQPage` JSON-LD, and `/welcome.md` + `/velkommen.md` GEO mirrors.
"""

from __future__ import annotations

import hashlib
import json
from html import escape
from pathlib import Path
from typing import Any


SHOWCASE_FAQS: list[tuple[str, str]] = [
    (
        "What parts of Study-OS run in Rust / WebAssembly?",
        "Full-text ⌘K search runs on a 39 KB Rust/WASM trigram index (studyos_search.wasm, sub-millisecond queries across your synced courses, notes, and banks). The 120Hz Live Pad Studio renders pressure strokes via a 49 KB Rust engine (pad_ink_engine.wasm), and private PDF viewing/editing runs client-side in Rust PdfCraft WASM up to 260 MB per file — zero server uploads.",
    ),
    (
        "How does Study-OS scale across universities?",
        "Every student who syncs Canvas adds copyright-safe course structure (deduplicated syllabus topics, official university exam/syllabus links, and parsed exam formats) to a shared catalog across all 21 Norwegian universities and *.instructure.com. Courses auto-verify once 3 classmates sync, Reference Sheets deduplicate per course at $0 cost for classmates, and post-exam WISEflow MCQ keys cache as one-way SHA-256 hashes.",
    ),
    (
        "How does 1-click Canvas, WISEflow & TimeEdit sync (v1.9.2) protect my password?",
        "The Manifest V3 Chrome Extension reads courses, deadlines, TimeEdit/TP timetables, Studentweb, and WISEflow/Inspera exam details strictly inside your already-signed-in browser tabs. It never sees or stores your Feide/university password, works across all 21 Norwegian universities plus any *.instructure.com school, and keeps course PDFs privately on your device.",
    ),
    (
        "Is Study-OS really 100% free and GDPR compliant?",
        "Yes — 0 NOK, zero ads, and open source (MIT). You can drill exams, read KaTeX notes, use the 120Hz Pad Studio, and check 1,600+ official HK-dir DBH grade distributions offline with no login. Optional cross-device sync, Passkeys/Google Sign-In, and 1v1 Duels run on Cloudflare Workers + EU D1 with zero tracking cookies.",
    ),
]

SHOWCASE_FAQS_NO: list[tuple[str, str]] = [
    (
        "Hva i Study-OS kjører i Rust og WebAssembly?",
        "⌘K-hurtigsøk kjører på en 39 KB Rust/WASM trigram-indeks (studyos_search.wasm) med under 1 ms søketid på tvers av synkroniserte emner, notater og oppgaver. 120Hz Live Pad Studio tegner pennestrøk via en 49 KB Rust-motor (pad_ink_engine.wasm), og privat PDF-lesing/redigering kjører lokalt i Rust PdfCraft WASM opptil 260 MB per fil — null serveropplasting.",
    ),
    (
        "Hvordan skalerer Study-OS på tvers av universiteter?",
        "Hver student som synker Canvas legger til opphavsrettstrygg emnestruktur (dedupliserte pensumtemaer, offisielle eksamenslenker og eksamensformat) i en felles katalog for alle 21 norske universiteter og *.instructure.com. Emner verifiseres automatisk når 3 medstudenter synker, formelark deles uten duplikater, og WISEflow-fasiter caches som enveis SHA-256-hasher.",
    ),
    (
        "Hvordan beskytter 1-klikks Canvas-, WISEflow- og TimeEdit-synk (v1.9.2) passordet mitt?",
        "Chrome-utvidelsen (Manifest V3) leser emner, frister, TimeEdit/TP-timeplaner, Studentweb og WISEflow/Inspera-eksamener direkte fra fanene du allerede er innlogget i. Den ser eller lagrer aldri Feide-passordet ditt, fungerer på alle 21 norske universiteter pluss alle *.instructure.com-skoler, og lagrer kurs-PDF-er privat på enheten din.",
    ),
    (
        "Er Study-OS virkelig 100 % gratis og GDPR-trygt?",
        "Ja — 0 kr, null reklame og åpen kildekode (MIT). Du kan løse eksamener, lese KaTeX-formelark, bruke 120Hz Pad Studio og slå opp 1 600+ offisielle HK-dir DBH-karakterfordelinger helt uten innlogging. Valgfri skysynk, Passkeys/Google-innlogging og 1v1-dueller kjører på Cloudflare Workers + EU D1 uten sporingscookies.",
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


def _build_copy(lang: str, *, total_qs: int, total_refs: int, ext_version: str) -> dict[str, Any]:
    qs_en = f"{total_qs:,}"
    qs_no = f"{total_qs:,}".replace(",", " ")
    if lang == "nb":
        return {
            "html_lang": "nb",
            "data_lang": "nb",
            "filename": "velkommen.html",
            "md_filename": "velkommen.md",
            "other_filename": "welcome.html",
            "title": "Study-OS — Bygget i Rust · Gratis eksamensverktøy",
            "meta_desc": f"Gratis eksamensverktøy i Rust/WASM: {qs_no}+ ekte oppgaver, <1ms ⌘K-søk, 120Hz nettbrett-blekk og 1-klikks Canvas + WISEflow-synk (v{ext_version}).",
            "og_title": "Study-OS — Bygget i Rust · Laget for eksamensfart",
            "og_desc": f"{qs_no}+ ekte eksamensoppgaver, 120Hz Rust Pad Studio, <1ms søk og 1-klikks Canvas + WISEflow-synk — 100 % gratis.",
            "crumb_name": "Oversikt (NO)",
            "video_name": "Study-OS 60fps omvisning: Rust ⌘K-søk, 120Hz Pad Studio, eksamensløser og toppliste",
            "video_desc": "Jevn 60fps produktomvisning av Study-OS med sub-millisekund Rust/WASM-søk, innebygd 120Hz nettbrett-blekk, eksamensbank med karakterer og live toppliste.",
            "skip": "Hopp til hovedinnhold",
            "nav_preview": "Forhåndsvisning",
            "nav_features": "Rust & Funksjoner",
            "nav_faq": "Spørsmål",
            "nav_open": "Åpne appen →",
            "kicker_rust": "Rust + WebAssembly",
            "kicker_rest": "<1ms søk · 120Hz blekk · Gratis & Åpen kildekode",
            "hero_h1": 'Bygget i Rust.<br><span class="sc-accent">Laget for eksamensfart.</span>',
            "hero_lead": f"{qs_no}+ ekte eksamensoppgaver, innebygd 120Hz GoodNotes-lerret, <1ms ⌘K-søk og 1-klikks Canvas-synk — rett i nettleseren.",
            "cta_primary": "Åpne Study-OS →",
            "cta_secondary": f"Synk Canvas v{ext_version} →",
            "stage_meta": "studyos.no · 60fps · 0 ms lag",
            "tabs": [
                ("tour", "12s Omvisning", ""),
                ("cmdk", "⌘K Rust-søk", "Live"),
                ("pad", "120Hz Pad Studio", "Tegn selv"),
                ("runner", "3-Panels Løser", ""),
                ("duels", "Dueller & Eksamener", ""),
            ],
            "tour_cap": "Rust ⌘K · 120Hz Pad Studio · Eksamensmedaljer · 3-Panels Løser",
            "runner_cap": "Ekte BI-eksamen · Live Sprint AI-Par · Hurtigtaster 1–4 / S / O",
            "pad_cap": "49 KB Rust pad_ink_engine.wasm · Solo-matte + Phone AI Vision",
            "duels_cap": "Live toppliste · Eksamensmestring A–F · Adaptiv studieplan",
            "pause_lbl": "Pause",
            "cmdk_placeholder": f"Søk i {qs_no}+ oppgaver, formler og kurs…",
            "pad_mode_clip": "Se 60fps-klipp",
            "pad_mode_live": "Tegn live ✎",
            "pad_open_full": "Åpne full Pad Studio ↗",
            "pad_hud": "RUST WASM · Prøv å skrive en formel",
            "pad_clear": "Tøm",
            "pulse_init": "EU Edge live",
            "pulse_sub": "Sanntid fra Cloudflare D1 · 21 universiteter",
            "pulse_members_lbl": "Studenter",
            "pulse_hours_lbl": "Studietid",
            "pulse_solved_lbl": "Løste oppg.",
            "pulse_bank_lbl": "Ekte oppgaver",
            "bento_eyebrow": "Arkitektur & nyheter",
            "bento_h2": "Bare det som faktisk gjør deg raskere.",
            "bento_p": "Ingen reklame, ingen betalingsmur og null oppblåst studie-slop — bygget med Rust/WASM og lokalt personvern.",
            "c1_tag": "Rust → WebAssembly",
            "c1_h3": "Øyeblikkelig respons på hvert tastetrykk",
            "c1_p": "Null server-ventetid mellom søk, pennestrøk og 260 MB PDF-er. Tre kompakte Rust/WASM-moduler gjør jobben lokalt i nettleseren.",
            "c1_s1": ("studyos_search.wasm", "39 KB", "<1 ms trigram ⌘K-søk"),
            "c1_s2": ("pad_ink_engine.wasm", "49 KB", "120Hz vektor-blekk"),
            "c1_s3": ("PdfCraft WASM", "260 MB", "Lokale PDF-er · 0 opplasting"),
            "c1_b1": "Rust WASM ⌘K",
            "c1_b2": "Vanlig JS-skann",
            "c2_tag": "Innebygd GoodNotes · 120Hz",
            "c2_h3": "120Hz Pad Studio & Phone AI",
            "c2_p": "Skriv på Xiaomi Pad eller iPad med offline symbolsk matte-kladdebok (diff, solve, npv), speil live til PC via Durable Objects, eller send utsnitt rett til Phone AI.",
            "c2_vis_alt": "Study-OS 120Hz Live Pad Studio med matriseoppgave, Rust-blekk og symbolsk Math Scratchpad",
            "c2_link": "Start Live Pad Studio →",
            "c3_tag": f"{qs_no}+ ekte oppgaver · {total_refs} formelark",
            "c3_h3": "Ekte eksamener & karakter-mestring",
            "c3_p": "Kildemerkede tidligere eksamener (inkludert vårpensum EBA 1180 & EBA 2904 Monte Carlo) med BI-karaktermedaljer (A–F), 100% Flawless-merker og 1 600+ DBH-emner.",
            "c3_vis_alt": "Study-OS eksamensoversikt med karaktermedaljer, Flawless-status og progresjon",
            "c3_link": "Utforsk eksamener & Emnebase →",
            "c4_tag": f"Study-OS Sync v{ext_version} · Manifest V3",
            "c4_h3": "1-klikks Canvas, WISEflow & TimeEdit",
            "c4_p": "Leser emner, frister, forelesninger og eksamensinfo rett fra åpne faner. Null Feide-passord, null cookie-kopiering — virker på alle 21 norske universiteter.",
            "c4_nodes": [
                ("Canvas LMS", "21 NO + *.instructure.com"),
                ("WISEflow / Inspera", f"Auto-pull v{ext_version[:3]}"),
                ("TimeEdit / TP", ".ics Forelesninger"),
                ("AI-hvelv & PDF", "260 MB lokalt"),
            ],
            "c4_link": "Se oppsett på 30 sekunder →",
            "c5_tag": "AI, Briefer & Utviklerbro",
            "c5_h3": "Adamlite AI, Eksamensbriefer & MCP",
            "c5_p": "Kontekstbevisst veileder med [Context]-bryter, skreddersydde 24t eksamensbriefer, automatisk Cloudflare-reserve og BYOK — pluss 1-klikks lokal MCP-server.",
            "c5_link": "Se AI & verktøysammenligning →",
            "c6_tag": "Døgnrytme · Liquid Glass Mobil · 1v1 Elo",
            "c6_h3": "Studieplan, Mobil & 1v1-dueller",
            "c6_p": "Låser 8t søvn, legger tung regning til morgentopp og lar deg følge live Aktiv-toppliste og 1v1 Elo-dueller — med ny Liquid Glass mobilmeny.",
            "c6_vis_alt": "Study-OS live toppliste med GM-titler, Elo-rating og studiestatus",
            "c6_work_lbl": "Deltidsjobb / uke",
            "c6_link": "Åpne Timeplan & Dueller →",
            "faq_eyebrow": "Kort oppsummert",
            "faq_h2": "Ofte stilte spørsmål",
            "closer_h2": "Klar for en raskere eksamensperiode?",
            "closer_p": "Ingen konto kreves. Åpne arbeidsrommet, test Rust ⌘K-søk eller synk Canvas på 30 sekunder.",
            "closer_cta": "Åpne Study-OS gratis →",
            "footer_desc": "Åpen, reklamefri og lokal-først studieplattform bygget med Rust & WebAssembly i Oslo.",
            "f_cols": ["Kom i gang", "Universiteter & Verktøy", "Åpenhet"],
            "f_links_1": [
                ("./", "Åpne Study-OS"),
                ("./snap.html?solo=1", "120Hz Pad Studio"),
                ("./notes.html", f"Formelark ({total_refs})"),
                ("./wiseflow-practice.html", "WISEflow-simulator"),
                ("./bi-canvas-timeedit-sync.html", f"Canvas Sync v{ext_version}"),
            ],
            "f_links_2": [
                ("./bi-oslo.html", "BI Oslo-guide"),
                ("./norsk.html", "Study-OS Norge"),
                ("./universities.html", "21 Universiteter"),
                ("./emnebase.html", "Emnebase (DBH)"),
                ("./gpa-calculator.html", "Karakterkalkulator"),
                ("./grades/index.html", "Globale karakterer"),
                ("./exchange-gpa-converter.html", "Utveksling GPA"),
                ("./python-sandbox.html", "Python-øving"),
                ("./tidligere-eksamener.html", "Tidligere eksamener"),
            ],
            "f_links_3": [
                ("./compare.html", "Sammenlign verktøy"),
                ("./welcome.html", "English version"),
                ("./velkommen.md", "Markdown-speil (.md)"),
                ("./privacy.html", "Personvern (GDPR)"),
                ("./terms.html", "Vilkår"),
                ("https://github.com/shadjosef/study-os", "GitHub (MIT) ↗"),
            ],
            "footer_loc": "Oslo, Norge · Rust + WASM · 0 kr",
        }

    return {
        "html_lang": "en",
        "data_lang": "en",
        "filename": "welcome.html",
        "md_filename": "welcome.md",
        "other_filename": "velkommen.html",
        "title": "Study-OS — Built with Rust · Free Exam Workbench",
        "meta_desc": f"Free Rust/WASM university exam workbench: {qs_en}+ real problems, <1ms ⌘K search, 120Hz tablet ink, and 1-click Canvas + WISEflow sync (v{ext_version}).",
        "og_title": "Study-OS — Built with Rust · Engineered for Exam Speed",
        "og_desc": f"{qs_en}+ real exam problems, 120Hz Rust Pad Studio, <1ms search, and 1-click Canvas + WISEflow sync — 100% free.",
        "crumb_name": "Overview (EN)",
        "video_name": "Study-OS 60fps tour: Rust ⌘K search, 120Hz Pad Studio, exam mastery & live leaderboard",
        "video_desc": "Smooth 60fps walkthrough of Study-OS featuring sub-millisecond Rust/WASM search, in-house 120Hz tablet ink studio, real past exams with grade medals, and live leaderboard.",
        "skip": "Skip to main content",
        "nav_preview": "Preview",
        "nav_features": "Rust & Features",
        "nav_faq": "FAQ",
        "nav_open": "Open App →",
        "kicker_rust": "Rust + WebAssembly",
        "kicker_rest": "<1ms Search · 120Hz Ink · Free & Open Source",
        "hero_h1": 'Built with Rust.<br><span class="sc-accent">Engineered for exam speed.</span>',
        "hero_lead": f"{qs_en}+ real university exam problems, in-house 120Hz GoodNotes canvas, <1ms ⌘K search, and 1-click Canvas sync — right in your browser.",
        "cta_primary": "Open Study-OS →",
        "cta_secondary": f"Sync Canvas v{ext_version} →",
        "stage_meta": "studyos.no · 60fps · zero lag",
        "tabs": [
            ("tour", "12s Tour", ""),
            ("cmdk", "⌘K Rust Search", "Live"),
            ("pad", "120Hz Pad Ink", "Try It"),
            ("runner", "3-Pane Runner", ""),
            ("duels", "Duels & Exams", ""),
        ],
        "tour_cap": "Rust ⌘K · 120Hz Pad Studio · BI Grade Medals · 3-Pane Runner",
        "runner_cap": "Real BI Past Exam · Live Sprint AI-Par · Keyboard 1–4 / S / O",
        "pad_cap": "49 KB Rust pad_ink_engine.wasm · Solo Math + Phone AI Vision",
        "duels_cap": "Live Leaderboard · Exam Mastery A–F · Adaptive Circadian Schedule",
        "pause_lbl": "Pause",
        "cmdk_placeholder": f"Search {qs_en}+ exam tasks, formulas & courses…",
        "pad_mode_clip": "Watch 60fps Clip",
        "pad_mode_live": "Draw Live ✎",
        "pad_open_full": "Open Full Pad Studio ↗",
        "pad_hud": "RUST WASM · Sketch a curve or formula",
        "pad_clear": "Clear",
        "pulse_init": "EU Edge live",
        "pulse_sub": "Real-time Cloudflare D1 · 21 NO universities",
        "pulse_members_lbl": "Students",
        "pulse_hours_lbl": "Study Time",
        "pulse_solved_lbl": "Solved",
        "pulse_bank_lbl": "Curated Qs",
        "bento_eyebrow": "Architecture & Novel Features",
        "bento_h2": "Only what actually makes you faster.",
        "bento_p": "Zero ads, zero paywalls, zero bloated study-app slop — built on Rust/WASM and local-first privacy.",
        "c1_tag": "Rust → WebAssembly",
        "c1_h3": "Instant feel at every keystroke",
        "c1_p": "Zero round-trip lag across search, stylus ink, and 260 MB PDFs. Three tiny compiled Rust/WASM modules do the heavy lifting locally on your device.",
        "c1_s1": ("studyos_search.wasm", "39 KB", "<1 ms trigram ⌘K search"),
        "c1_s2": ("pad_ink_engine.wasm", "49 KB", "120Hz vector ink engine"),
        "c1_s3": ("PdfCraft WASM", "260 MB", "Local PDFs · 0 uploads"),
        "c1_b1": "Rust WASM ⌘K",
        "c1_b2": "Vanilla JS scan",
        "c2_tag": "In-House GoodNotes · 120Hz",
        "c2_h3": "120Hz Pad Studio & Phone AI",
        "c2_p": "Write on Xiaomi Pad or iPad with an offline symbolic math scratchpad (diff, solve, npv), mirror live to PC over Durable Objects, or beam ink straight to Phone AI.",
        "c2_vis_alt": "Study-OS 120Hz Live Pad Studio with linear algebra matrix question, Rust fountain ink, and symbolic Math Scratchpad",
        "c2_link": "Launch Live Pad Studio →",
        "c3_tag": f"{qs_en}+ real problems · {total_refs} reference sheets",
        "c3_h3": "Real exams & BI grade mastery",
        "c3_p": "Source-tagged past BI exams (including Spring 2027 EBA 1180 & EBA 2904 Monte Carlo) with live BI grade medals (A–F), 100% Flawless badges, and 1,600+ official DBH courses.",
        "c3_vis_alt": "Study-OS Exams Hub showing Grade A medals, Flawless badges, and paper mastery pips",
        "c3_link": "Explore Exams & Emnebase →",
        "c4_tag": f"Study-OS Sync v{ext_version} · Manifest V3",
        "c4_h3": "1-Click Canvas, WISEflow & TimeEdit",
        "c4_p": "Reads courses, deadlines, timetables, and exam logistics strictly from open tabs. Zero Feide passwords, zero cookie copying — works on all 21 NO unis & *.instructure.com.",
        "c4_nodes": [
            ("Canvas LMS", "21 NO + *.instructure.com"),
            ("WISEflow / Inspera", f"Auto-pull v{ext_version[:3]}"),
            ("TimeEdit / TP", ".ics Lectures"),
            ("AI Vault & PDFs", "260 MB Local"),
        ],
        "c4_link": "30-second setup guide →",
        "c5_tag": "AI, Briefings & Developer Bridge",
        "c5_h3": "Adamlite AI, Pre-Exam Briefings & MCP",
        "c5_p": "Context-aware Socratic tutor with [Context] toggle, tailored 24h pre-exam gap briefings, automatic Cloudflare fallback & BYOK — plus 1-click local MCP server.",
        "c5_link": "Compare tools & AI setup →",
        "c6_tag": "Circadian · Liquid Glass Mobile · 1v1 Elo",
        "c6_h3": "Adaptive Planner, Mobile & 1v1 Duels",
        "c6_p": "Locks 8h sleep, slots heavy math/econ into morning peak focus, and brings live Active leaderboards & 1v1 Elo Duels to our Liquid Glass mobile dock.",
        "c6_vis_alt": "Study-OS Live Community Leaderboard showing GM podium, Elo ratings, and live studying status",
        "c6_work_lbl": "Part-time work / wk",
        "c6_link": "Open Schedule & Duels →",
        "faq_eyebrow": "Quick Answers",
        "faq_h2": "Frequently asked questions",
        "closer_h2": "Ready for a faster exam season?",
        "closer_p": "No sign-up required. Open the workspace, test Rust ⌘K search, or sync Canvas in 30 seconds.",
        "closer_cta": "Open Study-OS Free →",
        "footer_desc": "Open-source, ad-free, local-first university workbench built with Rust & WebAssembly in Oslo.",
        "f_cols": ["Get Started", "Universities & Tools", "Open & Private"],
        "f_links_1": [
            ("./", "Open Study-OS"),
            ("./snap.html?solo=1", "120Hz Pad Studio"),
            ("./notes.html", f"Formula Sheets ({total_refs})"),
            ("./wiseflow-practice.html", "WISEflow Simulator"),
            ("./bi-canvas-timeedit-sync.html", f"Canvas Sync v{ext_version}"),
        ],
        "f_links_2": [
            ("./bi-oslo.html", "BI Oslo Guide"),
            ("./norsk.html", "Study-OS Norsk"),
            ("./universities.html", "21 Universities"),
            ("./emnebase.html", "Emnebase (DBH)"),
            ("./gpa-calculator.html", "GPA Calculator"),
            ("./grades/index.html", "Global Grades"),
            ("./exchange-gpa-converter.html", "Exchange GPA"),
            ("./python-sandbox.html", "Python Sandbox"),
            ("./tidligere-eksamener.html", "Past Exam Archives"),
        ],
        "f_links_3": [
            ("./compare.html", "Compare Tools"),
            ("./velkommen.html", "Norsk versjon"),
            ("./welcome.md", "Markdown Mirror (.md)"),
            ("./privacy.html", "Privacy (GDPR)"),
            ("./terms.html", "Terms"),
            ("https://github.com/shadjosef/study-os", "GitHub (MIT) ↗"),
        ],
        "footer_loc": "Oslo, Norway · Rust + WASM · 0 NOK",
    }


def _footer_col(heading: str, links: list[tuple[str, str]]) -> str:
    items = []
    for href, label in links:
        ext_attr = ' target="_blank" rel="noopener"' if href.startswith("http") else ""
        ws_attr = " data-enter-workspace" if href in ("./", "./snap.html?solo=1") else ""
        items.append(f'          <li><a href="{escape(href, quote=True)}"{ext_attr}{ws_attr}>{escape(label)}</a></li>')
    return (
        '      <div class="sc-footer-col">\n'
        f"        <h4>{escape(heading)}</h4>\n"
        "        <ul>\n"
        + "\n".join(items)
        + "\n        </ul>\n      </div>"
    )


def _bento_icon_html(out_dir: Path, stem: str, size: int = 64) -> str:
    webp = _v_url(out_dir, f"media/{stem}.webp")
    png = _v_url(out_dir, f"media/{stem}.png")
    return (
        f'<picture class="sc-card-3d-icon" aria-hidden="true">'
        f'<source srcset="{webp}" type="image/webp">'
        f'<img src="{png}" alt="" width="{size}" height="{size}" loading="lazy" decoding="async">'
        f"</picture>"
    )


def _render_showcase_variant(
    out_dir: Path,
    *,
    lang: str,
    base_url: str,
    seo_css_root: str,
    total_qs: int,
    total_refs: int,
    ext_version: str,
    today_iso: str,
) -> str:
    base = base_url.rstrip("/")
    c = _build_copy(lang, total_qs=total_qs, total_refs=total_refs, ext_version=ext_version)
    page_url = f"{base}/{c['filename']}"
    en_url = f"{base}/welcome.html"
    nb_url = f"{base}/velkommen.html"
    og_image_url = f"{base}/{'og-image-nb.png' if lang == 'nb' else 'og-image.png'}?v=4"

    showcase_css = _v_url(out_dir, "showcase.css")
    showcase_js = _v_url(out_dir, "js/showcase.js")

    hero_webm = _v_url(out_dir, "media/hero-reel.webm")
    hero_mp4 = _v_url(out_dir, "media/hero-reel.mp4")
    hero_poster = _v_url(out_dir, "media/poster-hero.png")
    hero_poster_webp = _v_url(out_dir, "media/poster-hero.webp")

    hero_backdrop_webp = _v_url(out_dir, "media/hero-backdrop.webp")
    hero_backdrop_jpg = _v_url(out_dir, "media/hero-backdrop.jpg")
    brand_s_webp = _v_url(out_dir, "media/brand-s-crystal.webp")
    brand_s_png = _v_url(out_dir, "media/brand-s-crystal.png")

    ws_webm = _v_url(out_dir, "media/clip-workspace.webm")
    ws_mp4 = _v_url(out_dir, "media/clip-workspace.mp4")
    ws_poster = _v_url(out_dir, "media/poster-workspace.png")

    pad_webm = _v_url(out_dir, "media/clip-pad.webm")
    pad_mp4 = _v_url(out_dir, "media/clip-pad.mp4")
    pad_poster = _v_url(out_dir, "media/poster-pad.png")
    pad_poster_webp = _v_url(out_dir, "media/poster-pad.webp")

    duel_webm = _v_url(out_dir, "media/clip-duels.webm")
    duel_mp4 = _v_url(out_dir, "media/clip-duels.mp4")
    duel_poster = _v_url(out_dir, "media/poster-duels.png")

    exams_poster = _v_url(out_dir, "media/poster-exams.png") if (out_dir / "media/poster-exams.png").is_file() else ws_poster
    exams_poster_webp = _v_url(out_dir, "media/poster-exams.webp") if (out_dir / "media/poster-exams.webp").is_file() else ""

    faqs = SHOWCASE_FAQS_NO if lang == "nb" else SHOWCASE_FAQS
    json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "WebPage",
                "name": c["title"],
                "url": page_url,
                "description": c["meta_desc"],
                "inLanguage": c["html_lang"],
                "dateModified": today_iso,
                "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
                "primaryImageOfPage": {"@type": "ImageObject", "url": og_image_url},
            },
            {
                "@type": "VideoObject",
                "name": c["video_name"],
                "description": c["video_desc"],
                "thumbnailUrl": f"{base}/media/poster-hero.png",
                "contentUrl": f"{base}/media/hero-reel.mp4",
                "uploadDate": f"{today_iso}T09:00:00+01:00",
                "duration": "PT12S",
                "inLanguage": c["html_lang"],
                "isFamilyFriendly": True,
                "publisher": {
                    "@type": "Organization",
                    "name": "Study-OS",
                    "url": f"{base}/",
                    "logo": {"@type": "ImageObject", "url": f"{base}/pwa/icon-192-v2.png", "width": 192, "height": 192},
                },
            },
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Study-OS", "item": f"{base}/"},
                    {"@type": "ListItem", "position": 2, "name": c["crumb_name"], "item": page_url},
                ],
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                    for q, a in faqs
                ],
            },
        ],
    }

    tabs_html = []
    for idx, (key, label, badge) in enumerate(c["tabs"]):
        sel = "true" if idx == 0 else "false"
        tidx = "0" if idx == 0 else "-1"
        pill = f' <span class="sc-tab-pill">{escape(badge)}</span>' if badge else ""
        tabs_html.append(
            f'            <button type="button" class="sc-stage-tab" role="tab" id="sc-tab-{key}" '
            f'aria-selected="{sel}" aria-controls="sc-panel-{key}" tabindex="{tidx}" data-stage-tab="{key}">'
            f"{escape(label)}{pill}</button>"
        )

    faqs_html = "\n".join(
        f"          <details>\n            <summary>{escape(q)}</summary>\n            <p>{escape(a)}</p>\n          </details>"
        for q, a in faqs
    )
    c4_nodes = "".join(
        f'<div class="sc-sync-node"><strong>{escape(n[0])}</strong><span>{escape(n[1])}</span></div>'
        for n in c["c4_nodes"]
    )
    en_cls = "is-active" if lang == "en" else ""
    nb_cls = "is-active" if lang == "nb" else ""
    qs_display = f"{total_qs:,}".replace(",", " ") if lang == "nb" else f"{total_qs:,}"

    html = f"""<!doctype html>
<html lang="{c['html_lang']}" data-sc-lang="{c['data_lang']}" data-community-api="https://shadjosef-study-os.shadjosef-study-os.workers.dev">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>{escape(c['title'])}</title>
  <meta name="description" content="{escape(c['meta_desc'], quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="{escape(page_url, quote=True)}">
  <link rel="alternate" hreflang="en" href="{escape(en_url, quote=True)}">
  <link rel="alternate" hreflang="nb" href="{escape(nb_url, quote=True)}">
  <link rel="alternate" hreflang="x-default" href="{escape(en_url, quote=True)}">
  <link rel="alternate" type="text/markdown" href="{base}/{c['md_filename']}" title="Study-OS Markdown Mirror">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:locale" content="{'nb_NO' if lang == 'nb' else 'en_GB'}">
  <meta property="og:url" content="{escape(page_url, quote=True)}">
  <meta property="og:title" content="{escape(c['og_title'], quote=True)}">
  <meta property="og:description" content="{escape(c['og_desc'], quote=True)}">
  <meta property="og:image" content="{og_image_url}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(c['og_title'], quote=True)}">
  <meta name="twitter:description" content="{escape(c['og_desc'], quote=True)}">
  <meta name="twitter:image" content="{og_image_url}">
  <meta name="theme-color" content="#060b0a">
  <link rel="preload" as="image" href="{hero_backdrop_webp}" type="image/webp" fetchpriority="high">
  <link rel="preload" as="image" href="{hero_poster_webp}" type="image/webp" fetchpriority="high">
  <link rel="shortcut icon" href="/favicon.ico?v=3">
  <link rel="icon" href="/favicon.ico?v=3" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-48-v3.png" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-96-v3.png" sizes="96x96">
  <link rel="icon" type="image/png" href="/pwa/favicon-192-v3.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/pwa/icon-192-v2.png">
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <link rel="stylesheet" href="{escape(showcase_css, quote=True)}">
  <script type="application/ld+json">{json.dumps(json_ld, ensure_ascii=False)}</script>
</head>
<body class="sc-body">
  <a class="skip-link" href="#main-content">{escape(c['skip'])}</a>
  <div class="sc-progress" aria-hidden="true"><span class="sc-progress-fill" id="sc-progress-fill"></span></div>

  <header class="sc-nav is-over-dark" id="sc-nav">
    <nav class="sc-nav-inner" aria-label="Primary navigation">
      <a class="sc-brand" href="./" data-enter-workspace>
        <picture>
          <source srcset="{brand_s_webp}" type="image/webp">
          <img src="{brand_s_png}" alt="Study-OS" width="26" height="26">
        </picture>
        <span>Study-OS</span>
      </a>
      <div class="sc-nav-links">
        <a href="#preview">{escape(c['nav_preview'])}</a>
        <a href="#features">{escape(c['nav_features'])}</a>
        <a href="#faq">{escape(c['nav_faq'])}</a>
      </div>
      <div class="sc-nav-actions">
        <div class="sc-lang-pill" role="group" aria-label="Language switcher">
          <a href="./welcome.html" class="{en_cls}" data-sc-lang-switch="en" lang="en">EN</a>
          <a href="./velkommen.html" class="{nb_cls}" data-sc-lang-switch="nb" lang="nb">NO</a>
        </div>
        <a class="sc-btn-primary sc-btn-sm" href="./" data-enter-workspace>{escape(c['nav_open'])}</a>
      </div>
    </nav>
  </header>

  <main id="main-content" tabindex="-1">
    <!-- BAND 1: OBSIDIAN PARALLAX HERO + 60FPS INTERACTIVE SHOWCASE WINDOW + LIVE TELEMETRY -->
    <section class="sc-hero" id="preview">
      <div class="sc-hero-parallax" aria-hidden="true">
        <picture>
          <source srcset="{hero_backdrop_webp}" type="image/webp">
          <img src="{hero_backdrop_jpg}" alt="" width="1600" height="900" fetchpriority="high" decoding="async">
        </picture>
      </div>
      <div class="sc-inner sc-hero-inner">
        <div class="sc-hero-head">
          <div class="sc-hero-emblem" aria-hidden="true">
            <picture>
              <source srcset="{brand_s_webp}" type="image/webp">
              <img src="{brand_s_png}" alt="" width="76" height="76" fetchpriority="high" decoding="async">
            </picture>
          </div>
          <div class="sc-kicker">
            <span class="sc-kicker-rust">{escape(c['kicker_rust'])}</span>
            <span class="sc-kicker-sep" aria-hidden="true">·</span>
            <span>{escape(c['kicker_rest'])}</span>
          </div>
          <h1>{c['hero_h1']}</h1>
          <p class="sc-hero-lead">{escape(c['hero_lead'])}</p>
          <div class="sc-hero-actions">
            <a class="sc-btn-primary" href="./" data-enter-workspace>{escape(c['cta_primary'])}</a>
            <a class="sc-btn-ghost" href="./bi-canvas-timeedit-sync.html">{escape(c['cta_secondary'])}</a>
          </div>
        </div>

        <!-- FLAGSHIP 60FPS INTERACTIVE SHOWCASE WINDOW -->
        <div class="sc-stage-frame">
          <div class="sc-stage-chrome">
            <span class="sc-win-dots" aria-hidden="true"><i></i><i></i><i></i></span>
            <div class="sc-stage-tabs" role="tablist" focusgroup="tablist nomemory" aria-label="Study-OS interactive product previews">
{chr(10).join(tabs_html)}
            </div>
            <span class="sc-stage-meta">{escape(c['stage_meta'])}</span>
          </div>

          <div class="sc-stage-panels">
            <!-- Panel 1: 12s 60fps Tour (eager above-the-fold) -->
            <div class="sc-stage-panel" role="tabpanel" id="sc-panel-tour" aria-labelledby="sc-tab-tour" data-stage-panel="tour">
              <div class="sc-stage-panel-inner">
                <div class="sc-video-box">
                  <video id="sc-vid-tour" data-sc-video muted loop playsinline preload="metadata" poster="{hero_poster}" width="1280" height="720">
                    <source src="{hero_webm}" type="video/webm">
                    <source src="{hero_mp4}" type="video/mp4">
                  </video>
                  <div class="sc-video-bar">
                    <span class="sc-video-caption">{escape(c['tour_cap'])}</span>
                    <button type="button" class="sc-video-ctrl" data-video-toggle="sc-vid-tour">{escape(c['pause_lbl'])}</button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Panel 2: Live Interactive Rust ⌘K Search Playground -->
            <div class="sc-stage-panel" role="tabpanel" id="sc-panel-cmdk" aria-labelledby="sc-tab-cmdk" data-stage-panel="cmdk" hidden="until-found">
              <div class="sc-stage-panel-inner sc-cmdk-stage">
                <div class="sc-cmdk-box">
                  <div class="sc-cmdk-input-row">
                    <span class="sc-cmdk-kbd">⌘K</span>
                    <input type="search" id="sc-cmdk-input" class="sc-cmdk-input" value="Lagrange" placeholder="{escape(c['cmdk_placeholder'], quote=True)}" aria-label="Interactive Rust search demo" autocomplete="off" spellcheck="false">
                    <span class="sc-cmdk-latency" id="sc-cmdk-latency">0.3 ms · WASM</span>
                  </div>
                  <div class="sc-cmdk-chips" aria-label="Quick search presets">
                    <button type="button" class="sc-cmdk-chip is-active" data-cmdk-preset="Lagrange">Lagrange</button>
                    <button type="button" class="sc-cmdk-chip" data-cmdk-preset="IS-LM">IS-LM</button>
                    <button type="button" class="sc-cmdk-chip" data-cmdk-preset="NPV">NPV / Cash Flow</button>
                    <button type="button" class="sc-cmdk-chip" data-cmdk-preset="Monte Carlo">Monte Carlo</button>
                    <button type="button" class="sc-cmdk-chip" data-cmdk-preset="BCNF">BCNF / SQL</button>
                  </div>
                  <ul class="sc-cmdk-results" id="sc-cmdk-results"></ul>
                </div>
              </div>
            </div>

            <!-- Panel 3: 120Hz In-House GoodNotes Pad Studio (60fps Clip + Live Drawable Canvas) -->
            <div class="sc-stage-panel" role="tabpanel" id="sc-panel-pad" aria-labelledby="sc-tab-pad" data-stage-panel="pad" hidden="until-found">
              <div class="sc-stage-panel-inner">
                <div class="sc-pad-modebar">
                  <div class="sc-pad-toggle" role="group" aria-label="Pad preview mode">
                    <button type="button" class="is-active" data-pad-mode="clip">{escape(c['pad_mode_clip'])}</button>
                    <button type="button" data-pad-mode="live">{escape(c['pad_mode_live'])}</button>
                  </div>
                  <a class="sc-card-link" style="margin:0" href="./snap.html?solo=1" data-enter-workspace>{escape(c['pad_open_full'])}</a>
                </div>
                <div id="sc-pad-clip-view" class="sc-video-box">
                  <video id="sc-vid-pad" data-sc-video muted loop playsinline loading="lazy" preload="none" poster="{pad_poster}" width="1280" height="720">
                    <source src="{pad_webm}" type="video/webm">
                    <source src="{pad_mp4}" type="video/mp4">
                  </video>
                  <div class="sc-video-bar">
                    <span class="sc-video-caption">{escape(c['pad_cap'])}</span>
                    <button type="button" class="sc-video-ctrl" data-video-toggle="sc-vid-pad">{escape(c['pause_lbl'])}</button>
                  </div>
                </div>
                <div id="sc-pad-live-wrap" class="sc-pad-live-wrap" hidden>
                  <canvas id="sc-pad-canvas" aria-label="Interactive mini ink canvas"></canvas>
                  <div class="sc-pad-hud">
                    <span class="sc-pad-pill">{escape(c['pad_hud'])} · <strong id="sc-pad-strokes">0</strong></span>
                    <div class="sc-pad-tools">
                      <button type="button" class="sc-pad-swatch is-active" data-pad-color="#0c1412" style="background:#0c1412" aria-label="Black ink"></button>
                      <button type="button" class="sc-pad-swatch" data-pad-color="#0f766e" style="background:#0f766e" aria-label="Teal ink"></button>
                      <button type="button" class="sc-pad-swatch" data-pad-color="#2563eb" style="background:#2563eb" aria-label="Blue ink"></button>
                      <button type="button" class="sc-pad-swatch" data-pad-color="#d95d39" style="background:#d95d39" aria-label="Rust ink"></button>
                      <button type="button" class="sc-pad-clear" id="sc-pad-clear">{escape(c['pad_clear'])}</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Panel 4: 3-Pane Exam Runner -->
            <div class="sc-stage-panel" role="tabpanel" id="sc-panel-runner" aria-labelledby="sc-tab-runner" data-stage-panel="runner" hidden="until-found">
              <div class="sc-stage-panel-inner">
                <div class="sc-video-box">
                  <video id="sc-vid-runner" data-sc-video muted loop playsinline loading="lazy" preload="none" poster="{ws_poster}" width="1280" height="720">
                    <source src="{ws_webm}" type="video/webm">
                    <source src="{ws_mp4}" type="video/mp4">
                  </video>
                  <div class="sc-video-bar">
                    <span class="sc-video-caption">{escape(c['runner_cap'])}</span>
                    <button type="button" class="sc-video-ctrl" data-video-toggle="sc-vid-runner">{escape(c['pause_lbl'])}</button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Panel 5: Duels, Leaderboard & Exam Mastery -->
            <div class="sc-stage-panel" role="tabpanel" id="sc-panel-duels" aria-labelledby="sc-tab-duels" data-stage-panel="duels" hidden="until-found">
              <div class="sc-stage-panel-inner">
                <div class="sc-video-box">
                  <video id="sc-vid-duels" data-sc-video muted loop playsinline loading="lazy" preload="none" poster="{duel_poster}" width="1280" height="720">
                    <source src="{duel_webm}" type="video/webm">
                    <source src="{duel_mp4}" type="video/mp4">
                  </video>
                  <div class="sc-video-bar">
                    <span class="sc-video-caption">{escape(c['duels_cap'])}</span>
                    <button type="button" class="sc-video-ctrl" data-video-toggle="sc-vid-duels">{escape(c['pause_lbl'])}</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- OBSIDIAN LIVE TELEMETRY & MOMENTUM DASHBOARD BAR -->
        <div class="sc-pulse-bar" id="sc-pulse-bar" aria-label="Live Study-OS community telemetry">
          <div class="sc-pulse-live-col">
            <div class="sc-pulse-live">
              <span class="sc-live-dot" aria-hidden="true"></span>
              <span id="sc-live-label">{escape(c['pulse_init'])}</span>
              <span class="sc-pulse-course-tag" id="sc-live-course" hidden></span>
            </div>
            <span class="sc-pulse-sub">{escape(c['pulse_sub'])}</span>
          </div>
          <div class="sc-pulse-kpis">
            <div class="sc-pulse-kpi is-accent"><strong id="sc-live-members">104</strong><span>{escape(c['pulse_members_lbl'])}</span></div>
            <div class="sc-pulse-kpi"><strong id="sc-live-hours">238h+</strong><span>{escape(c['pulse_hours_lbl'])}</span></div>
            <div class="sc-pulse-kpi"><strong id="sc-live-solved">1,580+</strong><span>{escape(c['pulse_solved_lbl'])}</span></div>
            <div class="sc-pulse-kpi"><strong>{qs_display}</strong><span>{escape(c['pulse_bank_lbl'])}</span></div>
          </div>
          <div class="sc-pulse-spark-wrap" id="sc-pulse-spark-wrap">
            <div class="sc-pulse-spark" id="sc-pulse-spark" role="group" aria-label="Live student study momentum"></div>
            <span class="sc-spark-readout" id="sc-spark-readout">EU Edge · Live</span>
          </div>
        </div>
      </div>
    </section>

    <!-- BAND 2: OBSIDIAN VISUAL BENTO GRID (Zero Bland White Boxes!) -->
    <section class="sc-section" id="features" aria-labelledby="bento-title">
      <div class="sc-inner">
        <div class="sc-sec-head" data-reveal>
          <div>
            <span class="sc-eyebrow">{escape(c['bento_eyebrow'])}</span>
            <h2 id="bento-title">{escape(c['bento_h2'])}</h2>
          </div>
          <p>{escape(c['bento_p'])}</p>
        </div>

        <div class="sc-bento">
          <!-- Card 1: Built with Rust -> WebAssembly (Span 7) -->
          <article class="sc-card span-7 is-rust" data-reveal>
            <div>
              <div class="sc-card-head">
                <div>
                  <span class="sc-card-tag">{escape(c['c1_tag'])}</span>
                  <h3>{escape(c['c1_h3'])}</h3>
                </div>
                {_bento_icon_html(out_dir, 'bento-rust-3d', 64)}
              </div>
              <p>{escape(c['c1_p'])}</p>
            </div>
            <div class="sc-rust-specs">
              <div class="sc-rust-spec">
                <code>{escape(c['c1_s1'][0])}</code>
                <strong>{escape(c['c1_s1'][1])}</strong>
                <span>{escape(c['c1_s1'][2])}</span>
              </div>
              <div class="sc-rust-spec">
                <code>{escape(c['c1_s2'][0])}</code>
                <strong>{escape(c['c1_s2'][1])}</strong>
                <span>{escape(c['c1_s2'][2])}</span>
              </div>
              <div class="sc-rust-spec">
                <code>{escape(c['c1_s3'][0])}</code>
                <strong>{escape(c['c1_s3'][1])}</strong>
                <span>{escape(c['c1_s3'][2])}</span>
              </div>
            </div>
            <div class="sc-bench-bars" aria-label="Search query latency comparison">
              <div class="sc-bench-row">
                <span>{escape(c['c1_b1'])}</span>
                <div class="sc-bench-track"><div class="sc-bench-fill" style="width:6%"></div></div>
                <strong style="color:#5eead4">0.4 ms</strong>
              </div>
              <div class="sc-bench-row">
                <span>{escape(c['c1_b2'])}</span>
                <div class="sc-bench-track"><div class="sc-bench-fill is-slow" style="width:94%"></div></div>
                <span>42 ms</span>
              </div>
            </div>
          </article>

          <!-- Card 2: In-House 120Hz GoodNotes Studio with Real Visual Preview (Span 5) -->
          <article class="sc-card span-5" data-reveal>
            <div>
              <div class="sc-card-head">
                <div>
                  <span class="sc-card-tag">{escape(c['c2_tag'])}</span>
                  <h3>{escape(c['c2_h3'])}</h3>
                </div>
                {_bento_icon_html(out_dir, 'bento-pad-3d', 64)}
              </div>
              <p>{escape(c['c2_p'])}</p>
            </div>
            <div class="sc-card-visual">
              <picture>
                <source srcset="{pad_poster_webp}" type="image/webp">
                <img src="{pad_poster}" alt="{escape(c['c2_vis_alt'], quote=True)}" width="1280" height="720" loading="lazy" decoding="async">
              </picture>
              <div class="sc-card-vis-badges">
                <span class="sc-vis-badge">49 KB RUST</span>
                <span class="sc-vis-badge">fx SOLVER</span>
                <span class="sc-vis-badge">PHONE AI</span>
              </div>
            </div>
            <a class="sc-card-link" href="./snap.html?solo=1" data-enter-workspace>{escape(c['c2_link'])}</a>
          </article>

          <!-- Card 3: Real Past Exams & BI Grade Mastery Visual Card (Span 5) -->
          <article class="sc-card span-5" data-reveal>
            <div>
              <div class="sc-card-head">
                <div>
                  <span class="sc-card-tag">{escape(c['c3_tag'])}</span>
                  <h3>{escape(c['c3_h3'])}</h3>
                </div>
                {_bento_icon_html(out_dir, 'bento-exams-3d', 64)}
              </div>
              <p>{escape(c['c3_p'])}</p>
            </div>
            <div class="sc-card-visual">
              <picture>
                {f'<source srcset="{exams_poster_webp}" type="image/webp">' if exams_poster_webp else ''}
                <img src="{exams_poster}" alt="{escape(c['c3_vis_alt'], quote=True)}" width="1280" height="720" loading="lazy" decoding="async">
              </picture>
              <div class="sc-card-vis-badges">
                <span class="sc-vis-badge">★ GRADE A · 93%</span>
                <span class="sc-vis-badge">1,600+ DBH</span>
              </div>
            </div>
            <a class="sc-card-link" href="./emnebase.html">{escape(c['c3_link'])}</a>
          </article>

          <!-- Card 4: 1-Click Canvas, WISEflow & TimeEdit Sync Console (Span 7) -->
          <article class="sc-card span-7" data-reveal>
            <div>
              <div class="sc-card-head">
                <div>
                  <span class="sc-card-tag">{escape(c['c4_tag'])}</span>
                  <h3>{escape(c['c4_h3'])}</h3>
                </div>
                {_bento_icon_html(out_dir, 'bento-sync-3d', 64)}
              </div>
              <p>{escape(c['c4_p'])}</p>
            </div>
            <div class="sc-sync-flow">{c4_nodes}</div>
            <a class="sc-card-link" href="./bi-canvas-timeedit-sync.html">{escape(c['c4_link'])}</a>
          </article>

          <!-- Card 5: Adamlite AI + Pre-Exam Briefings + Desktop MCP Terminal (Span 6) -->
          <article class="sc-card" data-reveal>
            <div>
              <div class="sc-card-head">
                <div>
                  <span class="sc-card-tag">{escape(c['c5_tag'])}</span>
                  <h3>{escape(c['c5_h3'])}</h3>
                </div>
                {_bento_icon_html(out_dir, 'bento-ai-3d', 64)}
              </div>
              <p>{escape(c['c5_p'])}</p>
            </div>
            <div class="sc-code-mini" aria-label="Study-OS local MCP bridge example">
              <div><span class="m">$</span> <span class="k">uv run</span> tools/study_os_mcp.py</div>
              <div><span class="k">✓</span> Claude · Cursor · Antigravity · Socratic Mode</div>
              <div><span class="k">✓</span> 24h Pre-Exam Briefings · BYOK · Cloudflare Fallback</div>
            </div>
            <a class="sc-card-link" href="./compare.html">{escape(c['c5_link'])}</a>
          </article>

          <!-- Card 6: Circadian dlPFC + Liquid Glass Mobile + 1v1 Elo Duels (Span 6) -->
          <article class="sc-card" data-reveal>
            <div>
              <div class="sc-card-head">
                <div>
                  <span class="sc-card-tag">{escape(c['c6_tag'])}</span>
                  <h3>{escape(c['c6_h3'])}</h3>
                </div>
                {_bento_icon_html(out_dir, 'bento-duels-3d', 64)}
              </div>
              <p>{escape(c['c6_p'])}</p>
            </div>
            <div class="sc-cal-mini">
              <div class="sc-cal-top">
                <label for="sc-work-slider">{escape(c['c6_work_lbl'])}</label>
                <span id="sc-work-val" style="color:#5eead4">10h / wk</span>
              </div>
              <input type="range" id="sc-work-slider" min="0" max="40" step="2" value="10">
              <div class="sc-cal-out">
                <span id="sc-peak-out">22h Peak Focus (08–15)</span>
                <span id="sc-rev-out">13h FSRS · 8h sleep locked</span>
              </div>
            </div>
            <a class="sc-card-link" href="./?view=schedule" rel="nofollow" data-enter-workspace>{escape(c['c6_link'])}</a>
          </article>
        </div>
      </div>
    </section>

    <!-- BAND 3: CRISP 4-ITEM FAQ + DARK CLOSER -->
    <section class="sc-faq-section" id="faq" aria-labelledby="faq-title">
      <div class="sc-inner" data-reveal>
        <div class="sc-sec-head" style="margin-bottom:16px">
          <div>
            <span class="sc-eyebrow">{escape(c['faq_eyebrow'])}</span>
            <h2 id="faq-title">{escape(c['faq_h2'])}</h2>
          </div>
        </div>
        <div class="sc-faq-list">
{faqs_html}
        </div>
      </div>
    </section>

    <section class="sc-closer" id="sc-dark-closer" aria-labelledby="closer-title">
      <div class="sc-closer-bg" aria-hidden="true">
        <picture>
          <source srcset="{hero_backdrop_webp}" type="image/webp">
          <img src="{hero_backdrop_jpg}" alt="" width="1600" height="900" loading="lazy" decoding="async">
        </picture>
      </div>
      <div class="sc-inner sc-closer-inner" data-reveal>
        <h2 id="closer-title">{escape(c['closer_h2'])}</h2>
        <p>{escape(c['closer_p'])}</p>
        <div class="sc-hero-actions">
          <a class="sc-closer-btn" href="./" data-enter-workspace>{escape(c['closer_cta'])}</a>
          <a class="sc-btn-ghost" style="background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.2);color:#fff !important" href="https://github.com/shadjosef/study-os" target="_blank" rel="noopener">GitHub (MIT) ↗</a>
        </div>
      </div>
    </section>
  </main>

  <footer class="sc-footer-dark">
    <div class="sc-footer-grid">
      <div>
        <a class="sc-footer-brand" href="./" data-enter-workspace>
          <picture>
            <source srcset="{brand_s_webp}" type="image/webp">
            <img src="{brand_s_png}" alt="Study-OS" width="26" height="26">
          </picture>
          <span>Study-OS</span>
        </a>
        <p style="margin:0;font-size:13px;line-height:1.55;max-width:280px">{escape(c['footer_desc'])}</p>
      </div>
{_footer_col(c['f_cols'][0], c['f_links_1'])}
{_footer_col(c['f_cols'][1], c['f_links_2'])}
{_footer_col(c['f_cols'][2], c['f_links_3'])}
    </div>
    <div class="sc-footer-bottom">
      <span>Study-OS · MIT Open Source · Updated {escape(today_iso)}</span>
      <span>{escape(c['footer_loc'])}</span>
    </div>
  </footer>

  <script src="{escape(showcase_js, quote=True)}" defer></script>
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
    total_qs: int = 1926,
    total_refs: int = 10,
    ext_version: str = "1.9.2",
    today_iso: str = "2026-12-07",
) -> tuple[str, str]:
    """Write `dist/welcome.html` (EN) and `dist/velkommen.html` (NB) and return `(en_url, nb_url)`."""
    en_url = _render_showcase_variant(
        out_dir,
        lang="en",
        base_url=base_url,
        seo_css_root=seo_css_root,
        total_qs=total_qs,
        total_refs=total_refs,
        ext_version=ext_version,
        today_iso=today_iso,
    )
    nb_url = _render_showcase_variant(
        out_dir,
        lang="nb",
        base_url=base_url,
        seo_css_root=seo_css_root,
        total_qs=total_qs,
        total_refs=total_refs,
        ext_version=ext_version,
        today_iso=today_iso,
    )
    return en_url, nb_url
