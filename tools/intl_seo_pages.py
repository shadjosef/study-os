"""Generate Study-OS International Grade SEO Funnel & Exchange GPA Converter pages.

Generates:
  - `/exchange-gpa-converter.html` (+ `.md`) — Interactive 8-scale converter & exchange semester simulator
  - `/grades/index.html` (+ `.md`)           — Global University Grade Explorer & Country Comparator Hub
  - `/grades/<country>/<slug>.html` (+ `.md`) — Dedicated static university/country SEO landing pages:
      * `/grades/ca/ubc.html`
      * `/grades/us/uiuc.html`
      * `/grades/us/utexas.html`
      * `/grades/us/purdue.html`
      * `/grades/us/ucsb.html`
      * `/grades/us/umd.html`
      * `/grades/uk/index.html`
      * `/grades/dk/index.html`
      * `/grades/no/index.html`

Hard invariants enforced at generation time:
  - Every `<title>` <= 60 characters
  - Every `<meta name="description">` <= 160 characters
  - Uses dedicated `intl-grades.css` alongside `seo.css` (never bloats `seo.css`)
  - Zero raw emojis; full bilingual EN <-> NO toggle via `js/i18n.js`
  - 100% real data read directly from `app/public/data/grades/*.json`
"""
from __future__ import annotations

import hashlib
from html import escape
import json
from pathlib import Path
from typing import Any
from urllib.parse import quote


SHARD_PAGE_CONFIG: dict[str, dict[str, str]] = {
    "ca-ubc": {
        "rel_path": "grades/ca/ubc.html",
        "title": "UBC Grade Distribution & Summer Exchange Stats | Study-OS",
        "desc": "Explore 450 real UBC Vancouver courses (incl. 143 Summer Session) with A-rates, fail rates, and Norwegian ECTS conversion arbitrage.",
        "h1_en": "UBC Vancouver Grade Distribution & Summer Exchange Stats",
        "h1_nb": "UBC Vancouver karakterfordeling & sommerskole-statistikk",
        "eyebrow_en": "Canada · Official UBC PAIR Registrar Data (2024W–2025W)",
        "eyebrow_nb": "Canada · Offisiell UBC PAIR karakterstatistikk (2024W–2025W)",
    },
    "us-uiuc": {
        "rel_path": "grades/us/uiuc.html",
        "title": "UIUC Grade Distribution & BI Exchange Stats | Study-OS",
        "desc": "Compare 450 real UIUC courses (incl. 103 Summer) with official FOIA A-rates, College Scorecard outcomes, and BI Oslo ECTS conversion.",
        "h1_en": "UIUC Grade Distribution & BI Oslo Exchange Arbitrage",
        "h1_nb": "UIUC karakterfordeling & utveksling fra BI Oslo",
        "eyebrow_en": "United States · Official UIUC FOIA Dataset · BI Oslo Partner",
        "eyebrow_nb": "USA · Offisiell UIUC FOIA-data · BI Oslo-partner",
    },
    "us-utexas": {
        "rel_path": "grades/us/utexas.html",
        "title": "UTexas Grades & UT Austin Grade Distribution | Study-OS",
        "desc": "Search UTexas grades across 268 UT Austin & McCombs courses (FOIA data): average GPA, A-rates, fail rates & ECTS conversion — free.",
        "h1_en": "UTexas (UT Austin) Grade Distribution & GPA Lookup",
        "h1_nb": "UTexas (UT Austin) karakterfordeling & BI utveksling",
        "eyebrow_en": "United States · UTexas (UT Austin) FOIA Registrar Data · BI Partner",
        "eyebrow_nb": "USA · UTexas (UT Austin) FOIA-data · BI Oslo-partner",
    },
    "us-purdue": {
        "rel_path": "grades/us/purdue.html",
        "title": "Purdue Grade Distribution & Summer Courses | Study-OS",
        "desc": "Analyze 350 Purdue courses (151 Summer) from BoilerGrades FOIA data: normalized ECTS averages, top-band A-rates, and fail rates.",
        "h1_en": "Purdue University Grade Distribution & Summer Session Stats",
        "h1_nb": "Purdue University karakterfordeling & sommerskole",
        "eyebrow_en": "United States · BoilerGrades FOIA Dataset (2023–2026)",
        "eyebrow_nb": "USA · BoilerGrades FOIA-data (2023–2026)",
    },
    "us-ucsb": {
        "rel_path": "grades/us/ucsb.html",
        "title": "UCSB Grade Distribution (Daily Nexus & PRA) | Study-OS",
        "desc": "Search 300 UCSB courses (193 Summer) from Daily Nexus & California PRA grade distributions: average GPA, A-rates, fail rates & ECTS.",
        "h1_en": "UC Santa Barbara Grade Distribution & Summer Session EV",
        "h1_nb": "UC Santa Barbara karakterfordeling & sommerskole-EV",
        "eyebrow_en": "United States · UCSB Daily Nexus / Public Records Act Dataset",
        "eyebrow_nb": "USA · UCSB Daily Nexus / offentlig karakterstatistikk",
    },
    "us-umd": {
        "rel_path": "grades/us/umd.html",
        "title": "UMD Grade Distribution & PlanetTerp GPA Data | Study-OS",
        "desc": "Search UMD College Park course grades from PlanetTerp & UMD PIA data: ECON, BMGT, CMSC, STAT & MATH GPA averages, pass rates & ECTS.",
        "h1_en": "UMD College Park Grade Distribution & Exchange Stats",
        "h1_nb": "UMD College Park karakterfordeling & utvekslingsdata",
        "eyebrow_en": "United States · PlanetTerp Public API (UMD Registrar PIA)",
        "eyebrow_nb": "USA · PlanetTerp offentlig API (UMD-statistikk)",
    },
    "uk-programs": {
        "rel_path": "grades/uk/index.html",
        "title": "UK University Grades (HESA) & ECTS Conversion | Study-OS",
        "desc": "Official UK HESA 2024/25 degree classifications (29.7% First, 48.8% 2:1), £30k graduate outcomes, and BI Oslo UK partner ECTS guide.",
        "h1_en": "UK Honours Grading (HESA 2024/25) & ECTS Conversion Guide",
        "h1_nb": "Storbritannia Honours-karakterer (HESA) & ECTS-omregning",
        "eyebrow_en": "United Kingdom · Official HESA Degree & Outcomes Benchmark",
        "eyebrow_nb": "Storbritannia · Offisiell HESA-referanse & BI-partnere",
    },
    "dk-programs": {
        "rel_path": "grades/dk/index.html",
        "title": "Denmark 7-Point Scale (CBS, DTU) to ECTS | Study-OS",
        "desc": "Official Danish UFM 7-trinsskalaen (12=A, 10=B, 7=C) conversion guide for CBS ISUP Summer, Aarhus, Aalborg, SDU, and DTU students.",
        "h1_en": "Denmark 7-Point Scale (7-trinsskalaen) & BI / UiA Guide",
        "h1_nb": "Danmark 7-trinsskalaen (CBS, Aarhus, AAU, DTU) & ECTS",
        "eyebrow_en": "Denmark · Official UFM 1-to-1 Nordic ECTS Scale Benchmark",
        "eyebrow_nb": "Danmark · Offisiell UFM 1-til-1 nordisk ECTS-skala",
    },
    "de-programs": {
        "rel_path": "grades/de/index.html",
        "title": "Germany 1.0-5.0 Grades (Mannheim, TUM) to ECTS | Study-OS",
        "desc": "Convert German inverted 1.0-5.0 grades to Norwegian ECTS for BI Oslo & UiA partners Mannheim, Konstanz, WHU, TUM, and FH Kiel.",
        "h1_en": "Germany 1.0–5.0 Grading (Mannheim, Konstanz, WHU & TUM)",
        "h1_nb": "Tyskland 1,0–5,0 karakterskala (Mannheim, Konstanz, WHU)",
        "eyebrow_en": "Germany · Official KMK 1.0–5.0 Inverted Scale · BI & UiA Partners",
        "eyebrow_nb": "Tyskland · Offisiell KMK 1,0–5,0-skala · BI & UiA-partnere",
    },
    "nl-programs": {
        "rel_path": "grades/nl/index.html",
        "title": "Netherlands 1-10 Grades (RSM, Groningen) ECTS | Study-OS",
        "desc": "Official Dutch Nuffic 1-10 grading guide & ECTS conversion for BI Oslo and UiA exchange partners RSM Erasmus, Groningen & Twente.",
        "h1_en": "Netherlands 1–10 Grading (RSM, Groningen, Twente & Tilburg)",
        "h1_nb": "Nederland 1–10 karakterskala (RSM, Groningen, Twente)",
        "eyebrow_en": "Netherlands · Official Nuffic 1–10 Scale · BI & UiA Partners",
        "eyebrow_nb": "Nederland · Offisiell Nuffic 1–10-skala · BI & UiA-partnere",
    },
    "au-programs": {
        "rel_path": "grades/au/index.html",
        "title": "Australia Grades (USyd, UNSW, Bond) to ECTS | Study-OS",
        "desc": "Official Australian HD/D/C/P to Norwegian ECTS guide for BI Oslo and UiA exchange partners USyd, UNSW, UTS, Adelaide, and Bond.",
        "h1_en": "Australia HD/D/C/P Grading (USyd, UNSW, UTS & Bond)",
        "h1_nb": "Australia HD/D/C/P karakterskala (USyd, UNSW, UTS, Bond)",
        "eyebrow_en": "Australia · Official AQF Grading Standard · BI & UiA Partners",
        "eyebrow_nb": "Australia · Offisiell AQF-skala · BI & UiA-partnere",
    },
    "no": {
        "rel_path": "grades/no/index.html",
        "title": "Norway University Grades (HK-dir DBH) Overview | Study-OS",
        "desc": "Official HK-dir DBH baseline across 1,299 Norwegian A-F courses (BI 2.83, UiA 2.88, National 2.91 avg ECTS, 14.1% A-rate).",
        "h1_en": "Norway University Grade Baseline (HK-dir DBH · BI & UiA)",
        "h1_nb": "Norsk karakterstatistikk — nasjonal referanse (HK-dir DBH)",
        "eyebrow_en": "Norway · HK-dir DBH National, BI Oslo & UiA Baselines",
        "eyebrow_nb": "Norge · HK-dir DBH nasjonal, BI Oslo & UiA-referanse",
    },
}

CONVERTER_FAQS: list[tuple[str, str, str, str]] = [
    (
        "How does a US 3.7 GPA (A-) convert to Norwegian ECTS grades?",
        "Hvordan omregnes en amerikansk 3.7 GPA (A-) til norsk ECTS-karakter?",
        "At most Norwegian universities (including BI Oslo, UiO, and NTNU), a US A (4.0) converts to A (5.0), A- (3.7) sits at the A / high-B boundary (~4.6 ECTS), B+ (3.3) maps to B (4.0), and B- (2.7) maps to C (3.0). Because top US public universities often award A-range grades to 45–66% of students vs ~14–15% in Norway, exchange students frequently experience strong positive grade arbitrage.",
        "Ved de fleste norske universiteter (inkludert BI Oslo, UiO og NTNU) tilsvarer US A (4.0) norsk A (5.0), A- (3.7) ligger på grensen mellom A og sterk B (~4.6 ECTS), B+ (3.3) tilsvarer B (4.0), og B- (2.7) tilsvarer C (3.0). Siden mange amerikanske universiteter gir A-karakterer til 45–66 % mot ~14–15 % i Norge, gir utveksling ofte betydelig positiv karakter-arbitrasje.",
    ),
    (
        "How does the Danish 7-point scale (7-trinsskalaen) transfer to Norway?",
        "Hvordan overføres dansk 7-trinsskalaen til norsk A–F?",
        "Denmark's 7-trinsskalaen was legally designed for exact 1-to-1 ECTS equivalence: 12 = A, 10 = B, 7 = C, 4 = D, 02 = E, and 00 / -3 = F. There is zero conversion loss when taking exchange or summer courses at CBS (ISUP), Aarhus, SDU, or DTU.",
        "Danmarks 7-trinsskala er juridisk utformet for 1-til-1 overføring mot ECTS: 12 = A, 10 = B, 7 = C, 4 = D, 02 = E og 00 / -3 = F. Dermed får du null omregningstap ved utveksling eller sommerskole på CBS (ISUP), Aarhus, SDU eller DTU.",
    ),
    (
        "How do UK First-Class (70%+) and 2:1 (60–69%) degrees convert to ECTS?",
        "Hvordan omregnes britisk First (70%+) og 2:1 (60–69%) til ECTS?",
        "Under standard UK-to-ECTS benchmarks (NOKUT / Norwegian business schools), 70%+ (First-Class Honours, awarded to 29.7% of UK graduates in HESA 2024/25) maps to A, 60–69% (Upper Second 2:1, 48.8% of grads) maps to B, 50–59% (2:2) maps to C/D, and 40–49% (Third) maps to E.",
        "Etter vanlig UK-til-ECTS-praksis (NOKUT / norske handelshøyskoler) tilsvarer 70%+ (First-Class, 29,7 % av britiske kandidater i HESA 2024/25) norsk A, 60–69% (2:1, 48,8 %) tilsvarer B, 50–59% (2:2) tilsvarer C/D, og 40–49% (Third) tilsvarer E.",
    ),
    (
        "Are German and Dutch grades really inverted or stricter at the top?",
        "Er tyske og nederlandske karakterer strengere i toppen?",
        "Yes. Germany uses an inverted 1.0 (best) to 5.0 (fail) scale where 1.0–1.5 maps to A and 4.0 is the minimum pass. The Netherlands uses 1–10 where 5.5 is a pass and 8.0+ (Cum Laude) maps to A — grades above 8.5 are very rare.",
        "Ja. Tyskland bruker en omvendt skala fra 1,0 (best) til 5,0 (stryk) der 1,0–1,5 tilsvarer A og 4,0 er bestått. Nederland bruker 1–10 der 5,5 er bestått og 8,0+ (Cum Laude) tilsvarer A — karakterer over 8,5 er svært sjeldne.",
    ),
]


def _bi_attrs(en: str, nb: str) -> str:
    return f'data-i18n-en="{escape(en, quote=True)}" data-i18n-nb="{escape(nb, quote=True)}"'


def _lang_pill_en_html() -> str:
    return (
        '<div class="seo-lang-pill" data-no-i18n role="group" aria-label="Language">'
        '<button type="button" data-set-lang="en" class="is-active" aria-pressed="true">EN</button>'
        '<button type="button" data-set-lang="nb" aria-pressed="false">NO</button>'
        "</div>"
    )


def _asset_hash(path: Path) -> str:
    if not path.is_file():
        return ""
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()[:8]
    except Exception:
        return ""


def _rel_prefix(rel_path: str) -> str:
    depth = len(Path(rel_path).parts) - 1
    return "../" * depth if depth > 0 else "./"


def _stacked_bar(pcts: list[float]) -> str:
    cls_list = ("intl-seg-a", "intl-seg-b", "intl-seg-c", "intl-seg-d", "intl-seg-e", "intl-seg-f")
    labels = ("A", "B", "C", "D", "E", "F")
    segs = []
    for idx, val in enumerate(pcts[:6]):
        p = max(0.0, float(val or 0.0))
        if p >= 0.4:
            segs.append(f'<div class="{cls_list[idx]}" style="width:{p:.1f}%" title="{labels[idx]}: {p:.1f}%"></div>')
    return f'<div class="intl-stacked-bar" aria-label="Normalized A-F grade distribution">{"".join(segs)}</div>'


def _assert_seo_budgets(title: str, desc: str, label: str) -> None:
    if len(title) > 60:
        raise ValueError(f"SEO title too long ({len(title)} > 60 chars) for {label}: {title!r}")
    if len(desc) > 160:
        raise ValueError(f"SEO description too long ({len(desc)} > 160 chars) for {label}: {desc!r}")


def _head_html(
    *,
    title: str,
    desc: str,
    canonical: str,
    md_url: str,
    base: str,
    prefix: str,
    seo_css_href: str,
    intl_css_href: str,
    i18n_js_src: str,
    seo_theme_script: str,
    json_ld: dict[str, Any],
) -> str:
    _assert_seo_budgets(title, desc, canonical)
    ld_str = json.dumps(json_ld, ensure_ascii=False).replace("</", "<\\/")
    return f"""<!doctype html>
<html lang="en" data-i18n-source="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{escape(title)}</title>
  <meta name="description" content="{escape(desc, quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="{escape(canonical, quote=True)}">
  <link rel="alternate" type="text/markdown" href="{escape(md_url, quote=True)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:title" content="{escape(title, quote=True)}">
  <meta property="og:description" content="{escape(desc, quote=True)}">
  <meta property="og:url" content="{escape(canonical, quote=True)}">
  <meta property="og:image" content="{escape(base, quote=True)}/og-image.png?v=3">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(title, quote=True)}">
  <meta name="twitter:description" content="{escape(desc, quote=True)}">
  <meta name="twitter:image" content="{escape(base, quote=True)}/og-image.png?v=3">
  <link rel="shortcut icon" href="/favicon.ico?v=3">
  <link rel="icon" type="image/png" href="/pwa/favicon-48-v3.png" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-96-v3.png" sizes="96x96">
  <link rel="apple-touch-icon" href="/pwa/icon-192-v2.png">
  <link rel="stylesheet" href="{escape(seo_css_href, quote=True)}">
  <link rel="stylesheet" href="{escape(intl_css_href, quote=True)}">
  {seo_theme_script}
  <script src="{escape(i18n_js_src, quote=True)}" defer></script>
  <script type="application/ld+json">{ld_str}</script>
</head>"""


def _nav_html(prefix: str, badge_en: str, badge_nb: str) -> str:
    return f"""    <header>
      <nav class="seo-nav" aria-label="Main navigation">
        <div class="seo-cta-row">
          <a class="ghost-btn" href="{prefix}" {_bi_attrs("← Open Study-OS", "← Åpne Study-OS")}>← Open Study-OS</a>
          <a class="ghost-btn" href="{prefix}emnebase.html?mode=intl" {_bi_attrs("Exchange EV Finder", "Utveksling EV")}>Exchange EV Finder</a>
          <a class="ghost-btn" href="{prefix}emnebase.html?mode=compare" {_bi_attrs("Country Comparator", "Sammenlign land")}>Country Comparator</a>
          <a class="ghost-btn" href="{prefix}exchange-gpa-converter.html" {_bi_attrs("Exchange GPA Converter", "Utveksling GPA")}>Exchange GPA Converter</a>
          <a class="ghost-btn" href="{prefix}python-sandbox.html" {_bi_attrs("Python Sandbox", "Python-øving")}>Python Sandbox</a>
          <a class="ghost-btn" href="{prefix}grades/index.html" {_bi_attrs("All Universities", "Alle universiteter")}>All Universities</a>
        </div>
        <div class="seo-nav-right">
          <span class="badge" {_bi_attrs(badge_en, badge_nb)}>{escape(badge_en)}</span>
          {_lang_pill_en_html()}
        </div>
      </nav>
    </header>"""


def _footer_html(prefix: str) -> str:
    return f"""    <footer class="seo-foot">
      <span {_bi_attrs("Study-OS · Free open university grade data & exam workspace.", "Study-OS · Gratis åpen karakterstatistikk og eksamensverktøy.")}>Study-OS · Free open university grade data &amp; exam workspace.</span>
      <nav aria-label="Footer navigation">
        <a href="{prefix}">App</a>
        <a href="{prefix}welcome.html" {_bi_attrs("Tour", "Omvisning")}>Tour</a>
        <a href="{prefix}velkommen.html" lang="nb">Omvisning (NO)</a>
        <a href="{prefix}emnebase.html" {_bi_attrs("Emnebase", "Emnebase")}>Emnebase</a>
        <a href="{prefix}grades/index.html" {_bi_attrs("Global Grades", "Globale karakterer")}>Global Grades</a>
        <a href="{prefix}exchange-gpa-converter.html" {_bi_attrs("Exchange Converter", "Utvekslingskalkulator")}>Exchange Converter</a>
        <a href="{prefix}python-sandbox.html" {_bi_attrs("Python Sandbox", "Python-øving")}>Python Sandbox</a>
        <a href="{prefix}gpa-calculator.html" {_bi_attrs("Norwegian GPA", "Karaktersnitt")}>Norwegian GPA</a>
        <a href="{prefix}universities.html" {_bi_attrs("Universities", "Universiteter")}>Universities</a>
        <a href="{prefix}uni/canvas-lms.html">Canvas LMS</a>
        <a href="{prefix}privacy.html" {_bi_attrs("Privacy", "Personvern")}>Privacy</a>
        <a href="{prefix}terms.html" {_bi_attrs("Terms", "Vilkår")}>Terms</a>
      </nav>
    </footer>"""


def _generate_converter_page(
    *,
    out_dir: Path,
    base: str,
    seo_css_root: str,
    intl_css_root: str,
    i18n_js_root: str,
    scales_js_root: str,
    conv_js_root: str,
    seo_theme_script: str,
    today_iso: str,
) -> tuple[str, str, str]:
    title = "Exchange GPA Converter: US, UK, Canada, DK to ECTS | Study-OS"
    if len(title) > 60:
        title = "Exchange GPA Converter: US, UK, CA, DK to ECTS | Study-OS"
    desc = "Free instant grade converter for US 4.0, UBC %, UK Honours, Danish 7-trinns, German 1-5, Dutch 1-10 & Australian scales to Norwegian ECTS."
    canonical = f"{base}/exchange-gpa-converter.html"
    md_url = f"{base}/exchange-gpa-converter.md"

    json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "WebApplication",
                "@id": f"{canonical}#app",
                "name": "Study-OS Exchange GPA & Grade Converter",
                "url": canonical,
                "description": desc,
                "applicationCategory": "EducationalApplication",
                "operatingSystem": "All",
                "isAccessibleForFree": True,
                "offers": {"@type": "Offer", "price": "0", "priceCurrency": "NOK"},
                "dateModified": today_iso,
            },
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Study-OS", "item": f"{base}/"},
                    {"@type": "ListItem", "position": 2, "name": "Global Grades", "item": f"{base}/grades/index.html"},
                    {"@type": "ListItem", "position": 3, "name": "Exchange GPA Converter", "item": canonical},
                ],
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q_en, "acceptedAnswer": {"@type": "Answer", "text": a_en}}
                    for q_en, _q_nb, a_en, _a_nb in CONVERTER_FAQS
                ],
            },
        ],
    }

    faq_html = "".join(
        f'          <details class="seo-faq-item"><summary {_bi_attrs(q_en, q_nb)}>{escape(q_en)}</summary><p {_bi_attrs(a_en, a_nb)}>{escape(a_en)}</p></details>\n'
        for q_en, q_nb, a_en, a_nb in CONVERTER_FAQS
    )

    head = _head_html(
        title=title,
        desc=desc,
        canonical=canonical,
        md_url=md_url,
        base=base,
        prefix="./",
        seo_css_href=seo_css_root,
        intl_css_href=intl_css_root,
        i18n_js_src=i18n_js_root,
        seo_theme_script=seo_theme_script,
        json_ld=json_ld,
    )

    html = f"""{head}
<body>
  <a class="skip-link" href="#main-content" {_bi_attrs("Skip to main content", "Hopp til hovedinnhold")}>Skip to main content</a>
  <div class="seo-shell">
{_nav_html("./", "8 Grading Scales · Free", "8 karakterskalaer · Gratis")}
    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero" style="margin-bottom:16px">
        <span class="eyebrow" {_bi_attrs("Exchange & Summer School Tool · 8 Official Scales", "Utveksling & sommerskole · 8 offisielle skalaer")}>Exchange &amp; Summer School Tool · 8 Official Scales</span>
        <h1 {_bi_attrs("International Exchange GPA &amp; ECTS Grade Converter", "Internasjonal karakterkalkulator &amp; utvekslings-GPA")}>International Exchange GPA &amp; ECTS Grade Converter</h1>
        <p class="seo-lead" {_bi_attrs("Convert grades instantly between USA 4.0 GPA, Canada UBC %, UK Honours (First / 2:1), Denmark 7-trinsskalaen, Norway ECTS (A–F), Germany 1.0–5.0, Netherlands 1–10, and Australia — and simulate a full exchange semester.", "Omregn karakterer umiddelbart mellom USA 4.0 GPA, Canada UBC %, UK Honours (First / 2:1), Danmark 7-trinsskalaen, Norge ECTS (A–F), Tyskland 1.0–5.0, Nederland 1–10 og Australia — og simuler et helt utvekslingssemester.")}>Convert grades instantly between USA 4.0 GPA, Canada UBC %, UK Honours (First / 2:1), Denmark 7-trinsskalaen, Norway ECTS (A–F), Germany 1.0–5.0, Netherlands 1–10, and Australia — and simulate a full exchange semester.</p>
      </article>

      <section class="panel seo-card" style="margin-bottom:16px" aria-label="Instant Grade Converter">
        <div id="conv-course-banner" class="intl-baseline-strip" style="margin-bottom:12px" hidden></div>
        <div class="conv-grid">
          <div class="conv-field">
            <label for="conv-from" {_bi_attrs("Host / Source Grading Scale", "Fra karakterskala")}>Host / Source Grading Scale</label>
            <select id="conv-from" class="conv-select"></select>
          </div>
          <div class="conv-field">
            <label for="conv-val" {_bi_attrs("Grade Value", "Karakterverdi")}>Grade Value</label>
            <input id="conv-val" type="number" step="0.1" value="3.7" class="conv-input">
            <span id="conv-range-hint" class="muted" style="font-size:12px"></span>
          </div>
          <div class="conv-field">
            <label for="conv-to" {_bi_attrs("Target Scale", "Til karakterskala")}>Target Scale</label>
            <select id="conv-to" class="conv-select"></select>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px">
          <button type="button" id="conv-swap" class="ghost-btn" {_bi_attrs("Swap Scales ⇄", "Bytt skalaer ⇄")}>Swap Scales ⇄</button>
          <div id="conv-presets" class="intl-chip-row" role="group" aria-label="Common exchange grade presets"></div>
        </div>
        <div id="conv-results" style="margin-top:12px" aria-live="polite"></div>
      </section>

      <section class="panel seo-card" style="margin-bottom:16px" aria-label="Exchange Semester Simulator">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">
          <div>
            <span class="eyebrow" {_bi_attrs("Weighted Multi-Course Planner", "Vektet semesterplanlegger")}>Weighted Multi-Course Planner</span>
            <h2 style="margin:2px 0 0" {_bi_attrs("Exchange Semester ECTS Simulator", "Simuler utvekslingssemester (ECTS-snitt)")}>Exchange Semester ECTS Simulator</h2>
          </div>
          <button type="button" id="conv-sim-add" class="primary-btn" {_bi_attrs("+ Add Course", "+ Legg til emne")}>+ Add Course</button>
        </div>
        <div id="conv-sim-rows"></div>
        <div id="conv-sim-summary" aria-live="polite"></div>
      </section>

      <section class="panel seo-card" style="margin-bottom:16px" aria-label="Conversion Reference Table">
        <h2 style="margin:0 0 10px" {_bi_attrs("Official Scale Conversion Table", "Offisiell omregningstabell")}>Official Scale Conversion Table</h2>
        <div id="conv-scale-table" class="intl-table-wrap"></div>
        <div class="seo-cta-row" style="margin-top:14px">
          <a class="primary-btn" href="./emnebase.html?mode=intl" {_bi_attrs("Browse High-EV Exchange Courses →", "Finn High-EV utvekslingsemner →")}>Browse High-EV Exchange Courses →</a>
          <a class="ghost-btn" href="./gpa-calculator.html" {_bi_attrs("Norwegian ECTS GPA Calculator", "Norsk karaktersnitt-kalkulator")}>Norwegian ECTS GPA Calculator</a>
          <a class="ghost-btn" href="./" {_bi_attrs("Practice Free in Study-OS →", "Øv gratis i Study-OS →")}>Practice Free in Study-OS →</a>
        </div>
      </section>

      <section style="margin-bottom:16px">
        <h2 style="margin:0 0 8px" {_bi_attrs("Exchange Grade Conversion FAQ", "Ofte stilte spørsmål om karakteromregning")}>Exchange Grade Conversion FAQ</h2>
        <div class="seo-faq">
{faq_html}        </div>
      </section>
    </main>
{_footer_html("./")}
  </div>
  <script src="{escape(scales_js_root, quote=True)}" defer></script>
  <script src="{escape(conv_js_root, quote=True)}" defer></script>
</body>
</html>
"""
    (out_dir / "exchange-gpa-converter.html").write_text(html, encoding="utf-8")

    faq_md = "\n\n".join(f"### {q}\n{a}" for q, _qn, a, _an in CONVERTER_FAQS)
    md = f"""# Study-OS International Exchange GPA & ECTS Grade Converter

- **Canonical page:** {canonical}
- **Markdown mirror:** {md_url}
- **Updated:** {today_iso}
- **Supported scales:** Norway ECTS (A–F, 0–5), USA GPA (0.0–4.0), Canada UBC %, UK Honours (First / 2:1 / 2:2 / Third), Denmark 7-trinsskalaen (-3 to 12), Germany (1.0–5.0 inverted), Netherlands (1–10), Australia (HD / D / C / P).

## Quick Anchor Equivalents

| Norwegian ECTS | USA 4.0 GPA | Canada UBC % | UK Honours | Denmark 7-trinns | Germany 1–5 |
| --- | --- | --- | --- | --- | --- |
| **A (5.0)** | 4.0 (A / A+) | 85–100% | 70%+ (First) | 12 | 1.0–1.5 |
| **A / B+ (4.6)** | 3.7 (A-) | 80–84% | 68–70% | 11 | 1.5–1.7 |
| **B (4.0)** | 3.3 (B+) | 76–79% | 60–69% (2:1) | 10 | 2.0 |
| **C (3.0)** | 2.7 (B-) | 68–71% | 50–59% (2:2) | 7 | 2.8 |
| **D (2.0)** | 2.0 (C) | 60–63% | 45–49% | 4 | 3.4 |
| **E (1.0)** | 1.0 (D) | 50–54% | 40–44% (Third) | 02 | 4.0 |
| **F (0.0)** | 0.0 (F) | <50% | <40% (Fail) | 00 / -3 | 5.0 |

## Frequently Asked Questions

{faq_md}
"""
    (out_dir / "exchange-gpa-converter.md").write_text(md, encoding="utf-8")
    return (canonical, "0.9", "weekly")


def _generate_grades_hub(
    *,
    out_dir: Path,
    base: str,
    manifest: dict[str, Any],
    seo_css_sub: str,
    intl_css_sub: str,
    i18n_js_sub: str,
    seo_theme_script: str,
    today_iso: str,
) -> tuple[str, str, str]:
    title = "Global University Grade Explorer & Comparator | Study-OS"
    desc = "Compare normalized university grades, A-rates, fail rates & BI/UiA exchange EV across Norway, USA, Canada, UK, Denmark, Germany, NL & AU."
    canonical = f"{base}/grades/index.html"
    md_url = f"{base}/grades/index.md"
    shards = manifest.get("shards") or []
    no_ref = (manifest.get("baselines") or {}).get("norway") or {}
    no_ects = float(no_ref.get("ectsNormalizedAvg") or 2.91)
    no_top = float(no_ref.get("topBandPct") or 14.1)

    cards_html = []
    md_rows = []
    for sh in shards:
        sid = sh["shardId"]
        cfg = SHARD_PAGE_CONFIG.get(sid)
        if not cfg:
            continue
        rel = cfg["rel_path"]
        href = f"../{rel}"
        s = sh.get("summary") or {}
        ects = float(s.get("ectsNormalizedAvg") or 0.0)
        top_p = float(s.get("topBandPct") or 0.0)
        fail_p = float(s.get("failPct") or 0.0)
        summer_n = int(s.get("summerCourses") or 0)
        cnt = int(s.get("courseCount") or 0)
        d_top = round(top_p - no_top, 1)
        d_ects = round(ects - no_ects, 2)
        partners = ", ".join((sh.get("exchangePartnerOf") or [])[:4])
        bench_tag = '<span class="intl-benchmark-pill">Benchmark</span>' if sh.get("granularity") == "benchmark" else ""
        arb_html = (
            '<span class="intl-arb-pill is-neutral">Norwegian HK-dir DBH baseline</span>'
            if sid == "no"
            else f'<span class="intl-arb-pill {"is-strong" if d_top >= 20 else ("is-pos" if d_top >= 8 else "is-neutral")}">{"+" if d_top >= 0 else ""}{d_top:.1f} pp A · {"+" if d_ects >= 0 else ""}{d_ects:.2f} ECTS vs NO</span>'
        )
        cards_html.append(f"""        <article class="grades-hub-card">
          <div>
            <div class="intl-card-badges">
              <span class="intl-country-tag">{escape(str(sh["country"]))}</span>
              {bench_tag}
              {f'<span class="intl-summer-pill">{summer_n} Summer</span>' if summer_n else ''}
            </div>
            <h2 style="margin:4px 0 4px;font-size:18px"><a href="{escape(href, quote=True)}" style="color:inherit;text-decoration:none">{escape(str(sh["institution"]))}</a></h2>
            <p class="muted" style="margin:0 0 8px;font-size:12.5px">{escape(str(sh.get("city") or ""))} · {cnt:,} entries · Partners: {escape(partners)}</p>
            <div style="margin-bottom:10px">{arb_html}</div>
            <div class="cmp-kpi-grid" style="margin-bottom:10px">
              <div class="cmp-kpi"><span class="cmp-kpi-label">Normalized ECTS</span><span class="cmp-kpi-val">{ects:.2f} / 5</span></div>
              <div class="cmp-kpi"><span class="cmp-kpi-label">Top-Band (A) %</span><span class="cmp-kpi-val">{top_p:.1f}%</span></div>
              <div class="cmp-kpi"><span class="cmp-kpi-label">Pass Rate</span><span class="cmp-kpi-val">{100.0 - fail_p:.1f}%</span></div>
              <div class="cmp-kpi"><span class="cmp-kpi-label">Scale</span><span class="cmp-kpi-val" style="font-size:13.5px">{escape(str(sh.get("scale") or ""))}</span></div>
            </div>
            {_stacked_bar(s.get("normDistPct") or [0, 0, 0, 0, 0, 0])}
          </div>
          <div class="seo-cta-row" style="margin:0">
            <a class="primary-btn" style="font-size:12.5px;padding:7px 11px" href="{escape(href, quote=True)}">View Grade Guide →</a>
            <a class="ghost-btn" style="font-size:12.5px;padding:7px 11px" href="../emnebase.html?mode=intl&amp;shard={escape(sid, quote=True)}">Explore Courses</a>
          </div>
        </article>""")
        md_rows.append(
            f"| {sh['country']} | [{sh['shortName']}]({base}/{rel.replace('.html', '.md')}) | {cnt} | {ects:.2f} | {top_p:.1f}% | {fail_p:.1f}% | {summer_n} | {partners} |"
        )

    json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "CollectionPage",
                "@id": f"{canonical}#webpage",
                "name": title,
                "url": canonical,
                "description": desc,
                "dateModified": today_iso,
                "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
            },
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Study-OS", "item": f"{base}/"},
                    {"@type": "ListItem", "position": 2, "name": "Global Grades", "item": canonical},
                ],
            },
        ],
    }

    head = _head_html(
        title=title,
        desc=desc,
        canonical=canonical,
        md_url=md_url,
        base=base,
        prefix="../",
        seo_css_href=seo_css_sub,
        intl_css_href=intl_css_sub,
        i18n_js_src=i18n_js_sub,
        seo_theme_script=seo_theme_script,
        json_ld=json_ld,
    )

    total_records = int(manifest.get("totalCourses") or 0)
    html = f"""{head}
<body>
  <a class="skip-link" href="#main-content" {_bi_attrs("Skip to main content", "Hopp til hovedinnhold")}>Skip to main content</a>
  <div class="seo-shell">
{_nav_html("../", f"8 Countries · {total_records:,} Records", f"8 land · {total_records:,} oppføringer")}
    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero" style="margin-bottom:16px">
        <span class="eyebrow" {_bi_attrs("International Emnebase · BI Oslo & UiA Exchange EV", "Internasjonal Emnebase · BI Oslo & UiA Utveksling EV")}>International Emnebase · BI Oslo &amp; UiA Exchange EV</span>
        <h1 {_bi_attrs("Global University Grade Distributions &amp; Exchange Comparator", "Internasjonale karakterfordelinger &amp; utvekslings-comparator")}>Global University Grade Distributions &amp; Exchange Comparator</h1>
        <p class="seo-lead" {_bi_attrs("Official registrar datasets and national scales across 8 countries (Norway HK-dir DBH, Canada UBC, USA UIUC/UT Austin/Purdue/UCSB/UMD, UK HESA, Denmark UFM, Germany KMK, Netherlands Nuffic, Australia AQF) normalized to one 0–5 ECTS scale for BI Oslo, UiA, and Nordic students.", "Offisielle universitetsdata og nasjonale skalaer på tvers av 8 land (Norge, Canada, USA, UK, Danmark, Tyskland, Nederland og Australia) normalisert til én 0–5 ECTS-skala for BI Oslo, UiA og nordiske studenter.")}>Official registrar datasets and national scales across 8 countries (Norway HK-dir DBH, Canada UBC, USA UIUC/UT Austin/Purdue/UCSB/UMD, UK HESA, Denmark UFM, Germany KMK, Netherlands Nuffic, Australia AQF) normalized to one 0–5 ECTS scale for BI Oslo, UiA, and Nordic students.</p>
        <div class="seo-cta-row">
          <a class="primary-btn" href="../emnebase.html?mode=intl&amp;partner=BI%20Oslo" {_bi_attrs("BI Oslo Exchange Finder →", "BI Oslo utvekslings-EV →")}>BI Oslo Exchange Finder →</a>
          <a class="ghost-btn" href="../emnebase.html?mode=intl&amp;partner=UiA" {_bi_attrs("UiA Exchange Finder →", "UiA utvekslings-EV →")}>UiA Exchange Finder →</a>
          <a class="ghost-btn" href="../emnebase.html?mode=compare" {_bi_attrs("Side-by-Side Country Comparator", "Sammenlign land side-om-side")}>Side-by-Side Country Comparator</a>
          <a class="ghost-btn" href="../exchange-gpa-converter.html" {_bi_attrs("8-Scale Exchange GPA Converter", "8-skala utvekslingskalkulator")}>8-Scale Exchange GPA Converter</a>
        </div>
      </article>

      <section class="grades-hub-grid" aria-label="Countries and universities">
{"".join(cards_html)}
      </section>
    </main>
{_footer_html("../")}
  </div>
</body>
</html>
"""
    (out_dir / "grades").mkdir(parents=True, exist_ok=True)
    (out_dir / "grades" / "index.html").write_text(html, encoding="utf-8")

    md = f"""# Global University Grade Distributions & Exchange Comparator — Study-OS

- **Canonical page:** {canonical}
- **Markdown mirror:** {md_url}
- **Updated:** {today_iso}
- **Total normalized records:** {total_records:,} across {len(shards)} university/country shards (NO, US, CA, UK, DK)

## Normalized Comparison Overview

| Country | Institution / Benchmark | Entries | Normalized ECTS (0–5) | Top-Band (A) % | Fail % | Summer Courses | Nordic Exchange Partners |
| --- | --- | --- | --- | --- | --- | --- | --- |
{chr(10).join(md_rows)}

## Interactive Tools
- [Exchange & Summer School High-EV Finder]({base}/emnebase.html?mode=intl)
- [Country & University Comparator]({base}/emnebase.html?mode=compare)
- [8-Scale Exchange GPA Converter]({base}/exchange-gpa-converter.html)
- [Norwegian ECTS GPA Calculator]({base}/gpa-calculator.html)
"""
    (out_dir / "grades" / "index.md").write_text(md, encoding="utf-8")
    return (canonical, "0.9", "weekly")


def _generate_shard_page(
    *,
    out_dir: Path,
    base: str,
    shard: dict[str, Any],
    manifest: dict[str, Any],
    seo_css_href: str,
    intl_css_href: str,
    i18n_js_src: str,
    seo_theme_script: str,
    today_iso: str,
) -> tuple[str, str, str]:
    sid = shard["shardId"]
    cfg = SHARD_PAGE_CONFIG[sid]
    rel_path = cfg["rel_path"]
    prefix = _rel_prefix(rel_path)
    canonical = f"{base}/{rel_path}"
    md_rel = rel_path.replace(".html", ".md")
    md_url = f"{base}/{md_rel}"

    summary = shard.get("summary") or {}
    courses = shard.get("courses") or []
    outcomes = shard.get("outcomes") or {}
    source = shard.get("source") or {}
    is_bench = shard.get("granularity") == "benchmark"
    no_ref = (manifest.get("baselines") or {}).get("norway") or {}
    bi_ref = (manifest.get("baselines") or {}).get("biOslo") or {}

    ects_avg = float(summary.get("ectsNormalizedAvg") or 0.0)
    top_pct = float(summary.get("topBandPct") or 0.0)
    fail_pct = float(summary.get("failPct") or 0.0)
    summer_cnt = int(summary.get("summerCourses") or 0)
    d_bi_top = round(top_pct - float(bi_ref.get("topBandPct") or 15.2), 1)
    d_bi_ects = round(ects_avg - float(bi_ref.get("ectsNormalizedAvg") or 2.83), 2)

    top_ev = sorted(courses, key=lambda c: (-float(c.get("evScore") or 0), -float(c.get("topBandPct") or 0)))[:15]
    summer_top = sorted(
        [c for c in courses if c.get("summerAvailable")],
        key=lambda c: (-float(c.get("evScore") or 0), -float(c.get("topBandPct") or 0)),
    )[:10]
    toughest = [] if is_bench else sorted(
        courses,
        key=lambda c: (float(c.get("ectsNormalizedAvg") or 5.0), -float(c.get("failPct") or 0)),
    )[:8]

    def _course_rows_html(items: list[dict[str, Any]]) -> str:
        rows = []
        for c in items:
            sim_url = f"{prefix}exchange-gpa-converter.html?from={quote(str(c.get('scale') or 'US_4'))}&val={quote(str(c.get('rawAvg') or ''))}&code={quote(str(c.get('code') or ''))}"
            n_txt = f"{int(c.get('candidates') or 0):,}" if int(c.get("candidates") or 0) > 0 else (f"{int(c.get('sections') or 0)} sec." if int(c.get("sections") or 0) > 0 else "Benchmark")
            summer_tag = ' <span class="intl-summer-pill">Summer</span>' if c.get("summerAvailable") else ""
            rows.append(
                f"<tr>"
                f"<td><strong>{escape(str(c['code']))}</strong>{summer_tag}</td>"
                f"<td>{escape(str(c['title']))}</td>"
                f"<td><strong>{escape(str(c.get('rawAvgLabel') or ''))}</strong></td>"
                f"<td><strong>{escape(str(c.get('ectsLetter') or ''))}</strong> ({float(c.get('ectsNormalizedAvg') or 0):.2f})</td>"
                f"<td>{float(c.get('topBandPct') or 0):.1f}%</td>"
                f"<td>{float(c.get('failPct') or 0):.1f}%</td>"
                f"<td>{escape(n_txt)}</td>"
                f"<td><a class=\"ghost-btn\" style=\"font-size:11.5px;padding:4px 8px\" href=\"{escape(sim_url, quote=True)}\">Convert →</a></td>"
                f"</tr>"
            )
        return "".join(rows)

    outcomes_lines = []
    if outcomes.get("graduationRatePct") is not None:
        outcomes_lines.append(f"6-Year Completion Rate (U.S. College Scorecard): <strong>{outcomes['graduationRatePct']}%</strong>")
    if outcomes.get("medianEarnings10YrUsd") is not None:
        outcomes_lines.append(f"10-Year Median Earnings: <strong>${int(outcomes['medianEarnings10YrUsd']):,}</strong>")
    if outcomes.get("admissionRatePct") is not None:
        outcomes_lines.append(f"Undergraduate Admission Rate: <strong>{outcomes['admissionRatePct']}%</strong>")
    if outcomes.get("medianSalaryGbp") is not None:
        outcomes_lines.append(f"UK Graduate Median Salary (HESA): <strong>£{int(outcomes['medianSalaryGbp']):,}</strong>")
    if outcomes.get("workOrStudyPct") is not None:
        outcomes_lines.append(f"In Work or Further Study (HESA): <strong>{outcomes['workOrStudyPct']}%</strong>")
    if outcomes.get("biOsloEctsAvg") is not None:
        outcomes_lines.append(f"BI Oslo Baseline (196 A–F courses): <strong>{outcomes['biOsloEctsAvg']} ECTS · {outcomes['biOsloTopBandPct']}% A · {outcomes['biOsloFailPct']}% fail</strong>")
    if outcomes.get("uiaEctsAvg") is not None:
        outcomes_lines.append(f"UiA Baseline (161 A–F courses): <strong>{outcomes['uiaEctsAvg']} ECTS · {outcomes['uiaTopBandPct']}% A · {outcomes['uiaFailPct']}% fail</strong>")
    if outcomes.get("notes"):
        outcomes_lines.append(escape(str(outcomes["notes"])))

    outcomes_section = ""
    if outcomes_lines:
        outcomes_section = f"""      <section class="panel seo-card" style="margin-bottom:16px">
        <span class="eyebrow">Official Outcomes &amp; Context</span>
        <p style="margin:6px 0 0;line-height:1.6">{" &nbsp;·&nbsp; ".join(outcomes_lines)}</p>
      </section>
"""

    summer_section = ""
    if summer_top and not is_bench:
        summer_section = f"""      <section class="panel seo-card" style="margin-bottom:16px">
        <span class="eyebrow">Summer School High-EV Highlights ({summer_cnt} Summer Courses)</span>
        <h2 style="margin:4px 0 10px">Top Summer Session Courses at {escape(str(shard["shortName"]))}</h2>
        <div class="intl-table-wrap">
          <table class="intl-table">
            <thead><tr><th>Code</th><th>Course Title</th><th>Local Avg</th><th>ECTS</th><th>Top (A) %</th><th>Fail %</th><th>Sample</th><th>Simulate</th></tr></thead>
            <tbody>{_course_rows_html(summer_top)}</tbody>
          </table>
        </div>
      </section>
"""

    toughest_section = ""
    if toughest:
        toughest_section = f"""      <section class="panel seo-card" style="margin-bottom:16px">
        <span class="eyebrow">Strictest / Lowest-Average Courses</span>
        <h2 style="margin:4px 0 10px">Hardest Courses to Watch Out For at {escape(str(shard["shortName"]))}</h2>
        <div class="intl-table-wrap">
          <table class="intl-table">
            <thead><tr><th>Code</th><th>Course Title</th><th>Local Avg</th><th>ECTS</th><th>Top (A) %</th><th>Fail %</th><th>Sample</th><th>Simulate</th></tr></thead>
            <tbody>{_course_rows_html(toughest)}</tbody>
          </table>
        </div>
      </section>
"""

    sibling_links = "".join(
        f'<a class="ghost-btn" href="{prefix}{escape(scfg["rel_path"], quote=True)}">{escape(scfg["title"].split("|")[0].split("&")[0].strip())}</a>'
        for k, scfg in SHARD_PAGE_CONFIG.items()
        if k != sid
    )

    page_faqs = [
        (
            f"Where does {shard['shortName']} grade data come from?",
            f"All figures on this page come directly from {source.get('name', 'official public higher-education statistics')} ({source.get('years', 'latest release')}, {source.get('license', 'open data')}).",
        ),
        (
            f"How do {shard['shortName']} grades compare to Norwegian universities (BI Oslo / HK-dir DBH)?",
            f"{shard['shortName']} averages {ects_avg:.2f} / 5.0 normalized ECTS with {top_pct:.1f}% top-band (A-equivalent) grades and {fail_pct:.1f}% fail rate, compared to Norway's HK-dir DBH average of {float(no_ref.get('ectsNormalizedAvg') or 2.91):.2f} ECTS ({float(no_ref.get('topBandPct') or 14.1):.1f}% A-rate).",
        ),
        (
            f"Can Nordic exchange students attend {shard['shortName']}?",
            f"Verified Nordic partner ties listed include: {', '.join(shard.get('exchangePartnerOf') or ['Open visiting / exchange'])}. {shard.get('summerProgram') or 'Check your home international office for current semester seats.'}",
        ),
    ]

    json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "WebPage",
                "@id": f"{canonical}#webpage",
                "name": cfg["title"],
                "url": canonical,
                "description": cfg["desc"],
                "dateModified": today_iso,
                "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
            },
            {
                "@type": "Dataset",
                "name": f"{shard['institution']} Normalized Grade Statistics",
                "description": cfg["desc"],
                "creator": {"@type": "Organization", "name": str(source.get("name") or "Study-OS")},
            },
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Study-OS", "item": f"{base}/"},
                    {"@type": "ListItem", "position": 2, "name": "Global Grades", "item": f"{base}/grades/index.html"},
                    {"@type": "ListItem", "position": 3, "name": str(shard["shortName"]), "item": canonical},
                ],
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                    for q, a in page_faqs
                ],
            },
        ],
    }

    head = _head_html(
        title=cfg["title"],
        desc=cfg["desc"],
        canonical=canonical,
        md_url=md_url,
        base=base,
        prefix=prefix,
        seo_css_href=seo_css_href,
        intl_css_href=intl_css_href,
        i18n_js_src=i18n_js_src,
        seo_theme_script=seo_theme_script,
        json_ld=json_ld,
    )

    arb_banner = ""
    if sid != "no":
        arb_banner = (
            f'<div style="margin-top:10px">'
            f'<span class="intl-arb-pill {"is-strong" if d_bi_top >= 20 else ("is-pos" if d_bi_top >= 8 else "is-neutral")}">'
            f'{"+" if d_bi_top >= 0 else ""}{d_bi_top:.1f} pp A-rate · {"+" if d_bi_ects >= 0 else ""}{d_bi_ects:.2f} ECTS vs BI Oslo baseline (2.83)</span>'
            f"</div>"
        )

    faq_html = "".join(
        f'          <details class="seo-faq-item"><summary>{escape(q)}</summary><p>{escape(a)}</p></details>\n'
        for q, a in page_faqs
    )

    html = f"""{head}
<body>
  <a class="skip-link" href="#main-content" {_bi_attrs("Skip to main content", "Hopp til hovedinnhold")}>Skip to main content</a>
  <div class="seo-shell">
{_nav_html(prefix, f"{shard['country']} · {shard['scale']}", f"{shard['country']} · {shard['scale']}")}
    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero" style="margin-bottom:16px">
        <span class="eyebrow" {_bi_attrs(cfg["eyebrow_en"], cfg["eyebrow_nb"])}>{escape(cfg["eyebrow_en"])}</span>
        <h1 {_bi_attrs(cfg["h1_en"], cfg["h1_nb"])}>{escape(cfg["h1_en"])}</h1>
        <p class="seo-lead">{escape(cfg["desc"])}</p>
        {arb_banner}
        <div class="cmp-kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-top:14px">
          <div class="cmp-kpi"><span class="cmp-kpi-label">Normalized ECTS Avg</span><span class="cmp-kpi-val">{ects_avg:.2f} / 5.0</span></div>
          <div class="cmp-kpi"><span class="cmp-kpi-label">Top-Band (A) %</span><span class="cmp-kpi-val">{top_pct:.1f}%</span></div>
          <div class="cmp-kpi"><span class="cmp-kpi-label">Pass Rate</span><span class="cmp-kpi-val">{100.0 - fail_pct:.1f}%</span></div>
          <div class="cmp-kpi"><span class="cmp-kpi-label">Courses / Entries</span><span class="cmp-kpi-val">{len(courses):,}</span></div>
          <div class="cmp-kpi"><span class="cmp-kpi-label">Summer Offerings</span><span class="cmp-kpi-val">{summer_cnt:,}</span></div>
        </div>
        <div style="margin-top:12px">
          {_stacked_bar(summary.get("normDistPct") or [0, 0, 0, 0, 0, 0])}
        </div>
        <div class="seo-cta-row" style="margin-top:14px">
          <a class="primary-btn" href="{prefix}emnebase.html?mode=intl&amp;shard={escape(sid, quote=True)}">Filter All {escape(str(shard["shortName"]))} Courses →</a>
          <a class="ghost-btn" href="{prefix}emnebase.html?mode=compare&amp;compare=no,{escape(sid, quote=True)},ca-ubc,us-uiuc">Compare vs Norway &amp; Peers</a>
          <a class="ghost-btn" href="{prefix}exchange-gpa-converter.html?from={escape(str(shard.get('scale') or 'US_4'), quote=True)}">Open {escape(str(shard.get("scale") or ""))} Converter</a>
        </div>
      </article>

{outcomes_section}      <section class="panel seo-card" style="margin-bottom:16px">
        <span class="eyebrow">{"Official Programme & Partner Benchmarks" if is_bench else "Ranked by Study-OS Exchange EV Score"}</span>
        <h2 style="margin:4px 0 10px">{"Verified Benchmarks & Exchange Partners" if is_bench else f"Top High-EV Courses at {escape(str(shard['shortName']))}"}</h2>
        <div class="intl-table-wrap">
          <table class="intl-table">
            <thead><tr><th>Code</th><th>Title</th><th>Local Avg</th><th>ECTS</th><th>Top (A) %</th><th>Fail %</th><th>Sample</th><th>Simulate</th></tr></thead>
            <tbody>{_course_rows_html(top_ev)}</tbody>
          </table>
        </div>
        <p class="muted" style="margin:10px 0 0;font-size:12.5px">Source: <a href="{escape(str(source.get('url') or '#'), quote=True)}" target="_blank" rel="noopener">{escape(str(source.get('name') or 'Official Open Data'))} ↗</a> ({escape(str(source.get('years') or ''))}).</p>
      </section>

{summer_section}{toughest_section}      <section class="panel seo-card" style="margin-bottom:16px">
        <h2 style="margin:0 0 10px">Explore Other Countries &amp; Exchange Hubs</h2>
        <div class="seo-cta-row" style="margin:0">{sibling_links}</div>
      </section>

      <section style="margin-bottom:16px">
        <h2 style="margin:0 0 8px">Frequently Asked Questions</h2>
        <div class="seo-faq">
{faq_html}        </div>
      </section>
    </main>
{_footer_html(prefix)}
  </div>
</body>
</html>
"""
    target_html = out_dir / rel_path
    target_html.parent.mkdir(parents=True, exist_ok=True)
    target_html.write_text(html, encoding="utf-8")

    md_table = "\n".join(
        f"| `{c['code']}` | {c['title']} | {c.get('rawAvgLabel')} | {c.get('ectsLetter')} ({float(c.get('ectsNormalizedAvg') or 0):.2f}) | {float(c.get('topBandPct') or 0):.1f}% | {float(c.get('failPct') or 0):.1f}% | {'Yes' if c.get('summerAvailable') else 'No'} |"
        for c in top_ev
    )
    faq_md = "\n\n".join(f"### {q}\n{a}" for q, a in page_faqs)
    md = f"""# {cfg["h1_en"]}

- **Canonical page:** {canonical}
- **Markdown mirror:** {md_url}
- **Updated:** {today_iso}
- **Institution:** {shard["institution"]} ({shard.get("city", "")})
- **Scale:** `{shard["scale"]}` · **Granularity:** `{shard.get("granularity", "course")}`
- **Normalized ECTS Avg:** {ects_avg:.2f} / 5.0 · **Top-Band (A) %:** {top_pct:.1f}% · **Pass Rate:** {100.0 - fail_pct:.1f}% · **Summer Courses:** {summer_cnt}
- **Source:** {source.get("name", "")} ({source.get("years", "")})

## Top Courses / Benchmarks

| Code | Title | Local Avg | Normalized ECTS | Top (A) % | Fail % | Summer |
| --- | --- | --- | --- | --- | --- | --- |
{md_table}

## Frequently Asked Questions

{faq_md}
"""
    (out_dir / md_rel).write_text(md, encoding="utf-8")
    return (canonical, "0.85", "weekly")


def _generate_python_sandbox_page(
    *,
    out_dir: Path,
    base: str,
    seo_css_root: str,
    intl_css_root: str,
    i18n_js_root: str,
    py_js_root: str,
    seo_theme_script: str,
    today_iso: str,
) -> tuple[str, str, str]:
    title = "Python Practice Sandbox (BI EBA 3400 & UiA) | Study-OS"
    desc = "Free in-browser Python 3.12 sandbox with 12 auto-graded exercises from Loops to NPV, CSV parsing & exam debugging for BI Oslo & UiA."
    canonical = f"{base}/python-sandbox.html"
    md_url = f"{base}/python-sandbox.md"

    py_faqs = [
        (
            "Does this Python sandbox run real Python without installing anything?",
            "Kjører denne Python-sandkassen ekte Python uten installasjon?",
            "Yes. When you click Run, Study-OS lazily loads Pyodide (Python 3.12 compiled to WebAssembly) directly inside your browser tab — zero server uploads, zero account required, works on Mac, Windows, Chromebook, and iPad.",
            "Ja. Når du klikker Kjør laster Study-OS inn Pyodide (Python 3.12 i WebAssembly) direkte i nettleseren din — ingen opplasting, ingen innlogging, virker på Mac, Windows, Chromebook og iPad.",
        ),
        (
            "Which BI Oslo and UiA courses does this Python catch-up track match?",
            "Hvilke BI Oslo- og UiA-emner passer dette Python-opplegget til?",
            "The 12 progressive exercises start right at the Loops chapter (for/while) and build through list comprehensions, functions (NPV & weighted ECTS GPA), dictionaries, CSV parsing, moving averages, and classic exam debugging — directly aligned with BI Oslo EBA 3400 (Programming & Data Analytics) and UiA DAT-100 / IKT-103 / ME-100.",
            "De 12 øvingsoppgavene starter rett på løkker (for/while) og bygger videre til list comprehensions, funksjoner (NPV & vektet ECTS), ordbøker, CSV-parsing, glidende gjennomsnitt og typiske eksamensfeil — direkte tilpasset BI Oslo EBA 3400 og UiA DAT-100 / IKT-103 / ME-100.",
        ),
    ]

    json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "WebApplication",
                "@id": f"{canonical}#app",
                "name": "Study-OS In-Browser Python Catch-Up Sandbox (BI Oslo & UiA)",
                "url": canonical,
                "description": desc,
                "applicationCategory": "EducationalApplication",
                "operatingSystem": "All",
                "isAccessibleForFree": True,
                "offers": {"@type": "Offer", "price": "0", "priceCurrency": "NOK"},
                "dateModified": today_iso,
            },
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Study-OS", "item": f"{base}/"},
                    {"@type": "ListItem", "position": 2, "name": "Python Sandbox", "item": canonical},
                ],
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q_en, "acceptedAnswer": {"@type": "Answer", "text": a_en}}
                    for q_en, _q_nb, a_en, _a_nb in py_faqs
                ],
            },
        ],
    }

    head = _head_html(
        title=title,
        desc=desc,
        canonical=canonical,
        md_url=md_url,
        base=base,
        prefix="./",
        seo_css_href=seo_css_root,
        intl_css_href=intl_css_root,
        i18n_js_src=i18n_js_root,
        seo_theme_script=seo_theme_script,
        json_ld=json_ld,
    )

    faq_html = "".join(
        f'          <details class="seo-faq-item"><summary {_bi_attrs(q_en, q_nb)}>{escape(q_en)}</summary><p {_bi_attrs(a_en, a_nb)}>{escape(a_en)}</p></details>\n'
        for q_en, q_nb, a_en, a_nb in py_faqs
    )

    html = f"""{head}
<body>
  <a class="skip-link" href="#main-content" {_bi_attrs("Skip to main content", "Hopp til hovedinnhold")}>Skip to main content</a>
  <div class="seo-shell">
{_nav_html("./", "Python 3.12 WASM · BI & UiA", "Python 3.12 WASM · BI & UiA")}
    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero" style="margin-bottom:16px">
        <span class="eyebrow" {_bi_attrs("Interactive Catch-Up Track · BI EBA 3400 & UiA DAT-100 / IKT-103", "Interaktivt opplegg · BI EBA 3400 & UiA DAT-100 / IKT-103")}>Interactive Catch-Up Track · BI EBA 3400 &amp; UiA DAT-100 / IKT-103</span>
        <h1 {_bi_attrs("In-Browser Python Catch-Up Sandbox (Loops to Exam Mastery)", "Python-sandkasse i nettleseren (Fra løkker til eksamensnivå)")}>In-Browser Python Catch-Up Sandbox (Loops to Exam Mastery)</h1>
        <p class="seo-lead" {_bi_attrs("Master Python from the Loops chapter up to next-semester exam speed with 12 auto-graded BI & UiA problems running real Python 3.12 locally in your browser (Pyodide WASM).", "Mestre Python fra løkke-kapittelet og helt opp til eksamensnivå med 12 automatisk rettede BI- og UiA-oppgaver som kjører ekte Python 3.12 lokalt i nettleseren.")}>Master Python from the Loops chapter up to next-semester exam speed with 12 auto-graded BI &amp; UiA problems running real Python 3.12 locally in your browser (Pyodide WASM).</p>
        <div class="seo-cta-row" style="margin-top:10px">
          <span id="py-progress-badge" class="badge">0 / 12 mastered</span>
          <a class="ghost-btn" href="./courses/prog-3021.html" {_bi_attrs("EBA 3400 Course Guide", "EBA 3400 Emneguide")}>EBA 3400 Course Guide</a>
          <a class="ghost-btn" href="./uni/uia.html" {_bi_attrs("UiA Study Hub", "UiA-guide")}>UiA Study Hub</a>
        </div>
      </article>

      <section class="py-layout" style="margin-bottom:16px" aria-label="Python interactive workspace">
        <aside class="panel seo-card" style="padding:12px">
          <h2 style="margin:0 0 8px;font-size:15px" {_bi_attrs("12-Step Catch-Up Curriculum", "12-stegs pensumstige")}>12-Step Catch-Up Curriculum</h2>
          <div id="py-ex-list" class="py-ex-list"></div>
        </aside>

        <div class="panel seo-card" style="display:grid;gap:10px">
          <div>
            <span id="py-active-mod" class="eyebrow">1 · Loops · BI EBA 3400 · UiA DAT-100</span>
            <h2 id="py-active-title" style="margin:3px 0 6px">Running Revenue Total (for loop)</h2>
            <p id="py-active-prompt" style="margin:0;line-height:1.55;font-size:14.5px">Write a function `positive_total(nums)` that sums strictly positive values.</p>
          </div>

          <label for="py-editor" class="muted" style="font-size:12px;font-weight:600" {_bi_attrs("Python 3.12 Editor (Tab = 4 spaces · Cmd/Ctrl + Enter = Run)", "Python 3.12-editor (Tab = 4 mellomrom · Cmd/Ctrl + Enter = Kjør)")}>Python 3.12 Editor (Tab = 4 spaces · Cmd/Ctrl + Enter = Run)</label>
          <textarea id="py-editor" class="py-editor" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"></textarea>

          <div class="seo-cta-row" style="margin:0">
            <button type="button" id="py-run-btn" class="primary-btn" {_bi_attrs("Run & Check Tests (⌘/Ctrl+Enter)", "Kjør & test (⌘/Ctrl+Enter)")}>Run &amp; Check Tests (⌘/Ctrl+Enter)</button>
            <button type="button" id="py-hint-btn" class="ghost-btn" {_bi_attrs("Hint", "Hint")}>Hint</button>
            <button type="button" id="py-sol-btn" class="ghost-btn" {_bi_attrs("Worked Solution", "Løsningsforslag")}>Worked Solution</button>
            <button type="button" id="py-reset-btn" class="ghost-btn" {_bi_attrs("Reset", "Tilbakestill")}>Reset</button>
            <button type="button" id="py-next-btn" class="ghost-btn" {_bi_attrs("Next Exercise →", "Neste oppgave →")}>Next Exercise →</button>
          </div>

          <div id="py-hint-box" class="intl-baseline-strip" hidden></div>
          <pre id="py-solution-box" class="py-code-box" hidden></pre>

          <div>
            <strong style="font-size:12.5px;display:block;margin-bottom:5px" {_bi_attrs("Test Results & Output", "Testresultater & utdata")}>Test Results &amp; Output</strong>
            <div id="py-output" class="py-output" aria-live="polite"></div>
          </div>
        </div>
      </section>

      <section style="margin-bottom:16px">
        <h2 style="margin:0 0 8px" {_bi_attrs("Python Sandbox FAQ", "Ofte stilte spørsmål")}>Python Sandbox FAQ</h2>
        <div class="seo-faq">
{faq_html}        </div>
      </section>
    </main>
{_footer_html("./")}
  </div>
  <script src="{escape(py_js_root, quote=True)}" defer></script>
</body>
</html>
"""
    (out_dir / "python-sandbox.html").write_text(html, encoding="utf-8")

    faq_md = "\n\n".join(f"### {q}\n{a}" for q, _qn, a, _an in py_faqs)
    md = f"""# Study-OS In-Browser Python Catch-Up Sandbox (BI Oslo EBA 3400 & UiA DAT-100 / IKT-103)

- **Canonical page:** {canonical}
- **Markdown mirror:** {md_url}
- **Updated:** {today_iso}
- **Runtime:** Python 3.12 via Pyodide WebAssembly (lazy-loaded on click, 100% private in browser)

## 12-Step Catch-Up Curriculum
1. **Loops (`for`, `while`):** Running Revenue Total, Compound Interest Years to Target
2. **Lists & Comprehensions:** Filter High-Margin Products, Clean & Deduplicate Course Codes
3. **Functions:** Net Present Value (NPV), Weighted Norwegian ECTS GPA
4. **Dictionaries & Grouping:** Grade Frequency Counter, Top Sales Region Aggregator
5. **Data Parsing & Analytics:** Clean CSV Mean with NA handling, Rolling Moving Average
6. **Exam Sprint & Debugging:** Classic Mutable Default + Off-By-One Bug Fix, Portfolio Return Summary

## Frequently Asked Questions

{faq_md}
"""
    (out_dir / "python-sandbox.md").write_text(md, encoding="utf-8")
    return (canonical, "0.85", "weekly")


def generate_intl_seo_pages(
    *,
    out_dir: Path,
    base: str,
    seo_css_root: str,
    seo_css_sub: str,
    i18n_js_root: str,
    i18n_js_sub: str,
    seo_theme_script: str,
    today_iso: str,
    grades_dir: Path | None = None,
) -> list[tuple[str, str, str]]:
    """Generate `/exchange-gpa-converter.html`, `/python-sandbox.html`, `/grades/index.html`, and all `/grades/<country>/<uni>.html` pages."""
    gdir = grades_dir or (out_dir / "data" / "grades")
    idx_path = gdir / "index.json"
    if not idx_path.is_file():
        return []

    manifest = json.loads(idx_path.read_text(encoding="utf-8"))
    intl_css_v = _asset_hash(out_dir / "intl-grades.css")
    intl_css_root = f"./intl-grades.css?v={intl_css_v}" if intl_css_v else "./intl-grades.css"
    intl_css_sub = f"../intl-grades.css?v={intl_css_v}" if intl_css_v else "../intl-grades.css"
    intl_css_deep = f"../../intl-grades.css?v={intl_css_v}" if intl_css_v else "../../intl-grades.css"

    seo_css_v = _asset_hash(out_dir / "seo.css")
    seo_css_deep = f"../../seo.css?v={seo_css_v}" if seo_css_v else "../../seo.css"
    i18n_js_v = _asset_hash(out_dir / "js" / "i18n.js")
    i18n_js_deep = f"../../js/i18n.js?v={i18n_js_v}" if i18n_js_v else "../../js/i18n.js"

    scales_v = _asset_hash(out_dir / "js" / "core" / "grade-scales.js")
    scales_js_root = f"./js/core/grade-scales.js?v={scales_v}" if scales_v else "./js/core/grade-scales.js"
    conv_v = _asset_hash(out_dir / "js" / "exchange-converter.js")
    conv_js_root = f"./js/exchange-converter.js?v={conv_v}" if conv_v else "./js/exchange-converter.js"
    py_v = _asset_hash(out_dir / "js" / "python-sandbox.js")
    py_js_root = f"./js/python-sandbox.js?v={py_v}" if py_v else "./js/python-sandbox.js"

    sitemap_entries: list[tuple[str, str, str]] = []

    sitemap_entries.append(
        _generate_converter_page(
            out_dir=out_dir,
            base=base,
            seo_css_root=seo_css_root,
            intl_css_root=intl_css_root,
            i18n_js_root=i18n_js_root,
            scales_js_root=scales_js_root,
            conv_js_root=conv_js_root,
            seo_theme_script=seo_theme_script,
            today_iso=today_iso,
        )
    )

    sitemap_entries.append(
        _generate_python_sandbox_page(
            out_dir=out_dir,
            base=base,
            seo_css_root=seo_css_root,
            intl_css_root=intl_css_root,
            i18n_js_root=i18n_js_root,
            py_js_root=py_js_root,
            seo_theme_script=seo_theme_script,
            today_iso=today_iso,
        )
    )

    sitemap_entries.append(
        _generate_grades_hub(
            out_dir=out_dir,
            base=base,
            manifest=manifest,
            seo_css_sub=seo_css_sub,
            intl_css_sub=intl_css_sub,
            i18n_js_sub=i18n_js_sub,
            seo_theme_script=seo_theme_script,
            today_iso=today_iso,
        )
    )

    for sh_meta in manifest.get("shards") or []:
        sid = str(sh_meta.get("shardId") or "")
        if sid not in SHARD_PAGE_CONFIG:
            continue
        shard_file = gdir / str(sh_meta.get("file") or f"{sid}.json")
        if not shard_file.is_file():
            continue
        shard_full = json.loads(shard_file.read_text(encoding="utf-8"))
        sitemap_entries.append(
            _generate_shard_page(
                out_dir=out_dir,
                base=base,
                shard=shard_full,
                manifest=manifest,
                seo_css_href=seo_css_deep,
                intl_css_href=intl_css_deep,
                i18n_js_src=i18n_js_deep,
                seo_theme_script=seo_theme_script,
                today_iso=today_iso,
            )
        )

    return sitemap_entries
