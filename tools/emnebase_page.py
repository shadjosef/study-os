"""Generate Study-OS Emnebase (`/emnebase.html` + `/emnebase.md`) and per-course HK-dir DBH grade cards.

Uses official Norwegian public higher education statistics from HK-dir DBH
(Tabell 308 Karakterer & Tabell 208 Emner, published under NLOD).
"""

from __future__ import annotations

import hashlib
from html import escape
import json
from pathlib import Path
from typing import Any


EMNEBASE_FAQS: list[tuple[str, str]] = [
    (
        "Hvor kommer karakterstatistikken og strykprosenten fra?",
        "Alle karakterfordelinger (A–F, bestått/ikke bestått, snitt og strykprosent) hentes direkte fra HK-dir sin åpne nasjonale database for høyere utdanning (DBH, Tabell 308 og Tabell 208) under Norsk lisens for offentlige data (NLOD).",
    ),
    (
        "Hvilke universiteter og høyskoler er med i Study-OS Emnebase?",
        "Study-OS Emnebase dekker de 1 600 mest populære emnene på tvers av BI Oslo, NTNU, UiO, UiB, UiA, NHH, OsloMet og UiT (med 5-års utvikling fra 2021–2025), koblet direkte til gratis øvingsoppgaver og Canvas Sync.",
    ),
    (
        "Hvordan fungerer anonym eksamenskarakter-sammenligning?",
        "Når eksamensresultatene kommer kan du legge inn karakteren din anonymt for å se nøyaktig persentil mot offisiell HK-dir DBH-statistikk og låse opp sanntidsfordeling for årets kull (flere måneder før DBH oppdateres). Innsendingen lagres kun med en kryptert enveis-hash (HMAC-SHA-256) uten navn, e-post eller IP, og kull-fordelingen låses først opp når minst 5 studenter har rapportert (k-anonymitet).",
    ),
    (
        "Hvordan finner jeg billigste pensumbok (eller gratis bibliotekutgave)?",
        "Klikk «Pensum» på et hvilket som helst emne for å sjekke gratis utlån/e-bok hos universitetsbiblioteket ditt på Oria.no, gratis digital utgave på Nasjonalbiblioteket (NB.no API), brukte bøker på Bookis og Finn.no, samt nypris hos Akademika og Adlibris.",
    ),
    (
        "Kan jeg øve på eksamensoppgaver for emnene her?",
        "Ja. Emner merket «Study-OS Øvingsbank» (som EXC 3430 / BØK 3430, EXC 3420 / SØK 3420, EBA 1180/1181, EXC 3460 og EBA 3400) åpner direkte i interaktive oppgaver og tidsstyrte WISEflow-prøveeksamener. For andre emner kan du koble til Canvas med ett klikk og lage et eget oppgavesett og formelark på sekunder.",
    ),
]

EMNEBASE_FAQS_EN: list[tuple[str, str]] = [
    (
        "Where do the grade statistics and fail rates come from?",
        "All grade distributions (A–F, pass/fail, average grade, and fail rate) are sourced directly from HK-dir's open national higher education database (DBH, Table 308 and Table 208) under the Norwegian Licence for Open Government Data (NLOD).",
    ),
    (
        "Which universities and colleges are included in Study-OS Emnebase?",
        "Study-OS Emnebase covers the 1,600 most popular courses across BI Oslo, NTNU, UiO, UiB, UiA, NHH, OsloMet, and UiT (with 5-year trends from 2021–2025), linked directly to free practice questions and Canvas Sync.",
    ),
    (
        "How does anonymous exam grade comparison work?",
        "When exam results are released, you can submit your grade anonymously to see your exact percentile against official HK-dir DBH statistics and unlock this year's live cohort distribution (months before DBH updates). Submissions are stored only with a keyed one-way hash (HMAC-SHA-256) with no name, email, or IP, and cohort distributions unlock only once at least 5 students have reported (k-anonymity).",
    ),
    (
        "How do I find the cheapest textbook (or a free library edition)?",
        "Click “Reading List” on any course to check free loans/e-books at your university library via Oria.no, free digital editions at the National Library of Norway (NB.no API), secondhand books on Bookis and Finn.no, and new prices at Norli, ARK, Akademika, and Adlibris.",
    ),
    (
        "Can I practice exam questions for the courses listed here?",
        "Yes. Courses marked “Study-OS Practice Bank” (such as EXC 3430 / BØK 3430, EXC 3420 / SØK 3420, EBA 1180/1181, EXC 3460, and EBA 3400) open directly into interactive problems and timed WISEflow mock exams. For any other course, you can connect Canvas in one click to build your own study set and formula sheet in seconds.",
    ),
]

_GRADE_BAR_COLORS = ("#10b981", "#14b8a6", "#3b82f6", "#f59e0b", "#f97316", "#ef4444")


def _bi_attrs(nb: str, en: str) -> str:
    """Return paired declarative `data-i18n-nb` + `data-i18n-en` attributes for bidirectional `i18n.js`."""
    return f'data-i18n-nb="{escape(nb, quote=True)}" data-i18n-en="{escape(en, quote=True)}"'


def _bi_attr(attr: str, nb: str, en: str) -> str:
    """Return paired declarative `data-i18n-<attr>-nb` + `data-i18n-<attr>-en` attributes."""
    return f'data-i18n-{attr}-nb="{escape(nb, quote=True)}" data-i18n-{attr}-en="{escape(en, quote=True)}"'


def _lang_pill_nb_html() -> str:
    """Render the shared hairline `EN | NO` toggle with NO active by default on Norwegian SSR pages."""
    return (
        '<div class="seo-lang-pill" data-no-i18n role="group" aria-label="Language">'
        '<button type="button" data-set-lang="en" aria-pressed="false">EN</button>'
        '<button type="button" data-set-lang="nb" class="is-active" aria-pressed="true">NO</button>'
        '</div>'
    )


def _asset_version_hash(path: Path) -> str:
    """Return 8-char SHA-256 cache-busting hash if `path` exists, else empty string."""
    if not path.is_file():
        return ""
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()[:8]
    except Exception:
        return ""


def _safe_app_url(raw: Any) -> str:
    s = str(raw or "").strip()
    if s.startswith("./") or (s.startswith("/") and not s.startswith(("//", "/\\"))) or s.startswith("https://"):
        return s
    return "./?view=course"


def _grade_css_class(grade: str) -> str:
    g = str(grade or "").strip().upper()
    if g in ("A", "B", "C", "D", "E", "F"):
        return f"grade-{g.lower()}"
    if g in ("BESTÅTT", "PASS", "B/IB"):
        return "grade-pass"
    return "grade-fail"


def load_emnebase_data(repo_root: Path) -> dict[str, Any] | None:
    p = repo_root / "app" / "public" / "emnebase.json"
    if not p.is_file():
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def render_course_dbh_card_html(course_id: str, emnebase: dict[str, Any] | None) -> str:
    """Return a clean SSR official HK-dir DBH grade card for `/courses/<course_id>.html`."""
    if not emnebase or not isinstance(emnebase.get("courses"), list):
        return ""
    matched = [
        c for c in emnebase["courses"]
        if isinstance(c.get("practice"), dict) and c["practice"].get("courseId") == course_id
    ]
    if not matched:
        return ""
    # Prefer English/primary BI course code or highest candidate count
    matched.sort(key=lambda c: (0 if str(c.get("code", "")).startswith(("EXC", "EBA")) else 1, -int(c.get("total") or 0)))
    c = matched[0]
    dist = c.get("dist") or []
    labels = ["A", "B", "C", "D", "E", "F"]
    bars_html = ""
    if c.get("scale") == "A-F" and len(dist) == 6:
        tot = max(1, sum(dist))
        mx = max(1, max(dist))
        cols = []
        for idx, cnt in enumerate(dist):
            pct = round((cnt / tot) * 100)
            h = max(2, round((cnt / mx) * 34))
            bg = _GRADE_BAR_COLORS[idx]
            cols.append(
                f'<div style="display:flex;flex-direction:column;align-items:center;gap:3px;width:22px" title="{labels[idx]}: {cnt} ({pct}%)">'
                f'<span style="font-size:10px;color:var(--muted)">{pct}%</span>'
                f'<div style="display:flex;align-items:flex-end;height:36px;width:14px">'
                f'<div style="width:100%;height:{h}px;border-radius:4px 4px 0 0;background:{bg}"></div>'
                f'</div>'
                f'<strong style="font-size:11px">{labels[idx]}</strong>'
                f'</div>'
            )
        bars_html = (
            f'<div style="display:flex;align-items:flex-end;gap:6px;padding:10px 12px;border-radius:12px;background:color-mix(in srgb,var(--ink) 3%,transparent)" '
            f'aria-label="Official grade distribution A to F" {_bi_attr("aria-label", "Offisiell karakterfordeling A til F", "Official grade distribution A to F")}>{"".join(cols)}</div>'
        )

    also_note = ""
    if len(matched) > 1:
        alt = matched[1]
        alt_code = str(alt["code"])
        also_note = (
            f' · <span {_bi_attrs(f"Norsk parallell {alt_code}: snitt", f"Norwegian parallel {alt_code}: avg")}>Norwegian parallel {escape(alt_code)}: avg</span> '
            f'<strong>{escape(str(alt["grade"]))}</strong>, '
            f'<span {_bi_attrs("stryk", "fail")}>fail</span> '
            f'<strong>{float(alt["failPct"]):.1f}%</strong>'
        )

    years = "–".join(str(y) for y in (emnebase.get("years") or ["2023", "2025"])[:: max(1, len(emnebase.get("years") or ["2023", "2025"]) - 1)])
    fail_pct = float(c.get("failPct") or 0)
    fail_style = "color:var(--bad, var(--ink));font-weight:700" if fail_pct >= 15 else "color:inherit;font-weight:700"
    avg_paren = f' ({float(c["avg"]):.2f} / 5.0)' if c.get("avg") is not None else ''
    median_summary = ""
    if c.get("scale") == "A-F" and len(dist) == 6 and sum(dist) > 0:
        tot_af = sum(dist)
        pts_af = [5, 4, 3, 2, 1, 0]
        pos_lo = (tot_af + 1) // 2
        pos_hi = (tot_af // 2) + 1
        cum_af = 0
        i_lo = i_hi = 5
        got_lo = got_hi = False
        for idx, cnt in enumerate(dist):
            cum_af += int(cnt or 0)
            if not got_lo and cum_af >= pos_lo:
                i_lo = idx
                got_lo = True
            if not got_hi and cum_af >= pos_hi:
                i_hi = idx
                got_hi = True
        med_lbl = labels[i_lo] if i_lo == i_hi else f"{labels[i_lo]}/{labels[i_hi]}"
        med_pts = (pts_af[i_lo] + pts_af[i_hi]) / 2.0
        pass_tot = sum(int(x or 0) for x in dist[:5])
        pass_avg_str = ""
        if pass_tot > 0:
            pass_avg = sum(int(dist[i] or 0) * pts_af[i] for i in range(5)) / pass_tot
            pass_avg_str = f' · <span {_bi_attrs("bestått-snitt (A–E)", "pass avg (A–E)")}>pass avg (A–E)</span> <strong>{pass_avg:.2f}</strong>'
        median_summary = (
            f'<span {_bi_attrs(f"vurderte kandidater ({years}) er mediankarakteren", f"graded candidates ({years}), median grade is")}>graded candidates ({escape(years)}), median grade is</span> '
            f'<strong>{escape(med_lbl)} ({med_pts:.1f})</strong>{pass_avg_str} '
            f'(<span {_bi_attrs("alle inkl. F", "all avg")}>all avg</span> {escape(str(c.get("grade")))}{avg_paren})'
        )
    else:
        median_summary = (
            f'<span {_bi_attrs(f"vurderte kandidater ({years}) er snittkarakteren", f"graded candidates ({years}), average grade is")}>graded candidates ({escape(years)}), average grade is</span> '
            f'<strong>{escape(str(c.get("grade")))}</strong>{avg_paren}'
        )
    code_str = str(c["code"])
    return f"""    <section class="panel seo-card" style="margin-bottom:16px">
        <span class="eyebrow" {_bi_attrs(f"Offisiell karakterstatistikk · HK-dir DBH ({years})", f"Official Grade Statistics · HK-dir DBH ({years})")}>Official Grade Statistics · HK-dir DBH ({escape(years)})</span>
        <div class="dbh-inline-card" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;margin-top:4px">
          <div style="flex:1 1 280px">
            <h2 style="margin:0 0 6px" {_bi_attrs(f"{code_str} Karakterfordeling og strykprosent", f"{code_str} Grade Distribution & Fail Rate")}>{escape(code_str)} Grade Distribution &amp; Fail Rate</h2>
            <p class="muted" style="margin:0 0 8px;font-size:14px">
              <span {_bi_attrs("Blant", "Across")}>Across</span> <strong>{int(c.get("total") or 0):,}</strong> {median_summary} <span {_bi_attrs("med", "with a")}>with a</span> <strong style="{fail_style}">{fail_pct:.1f}% <span {_bi_attrs("strykprosent", "fail rate")}>fail rate</span></strong>{also_note}.
            </p>
            <div class="seo-cta-row" style="margin:0">
              <a class="ghost-btn" href="../emnebase.html?q={escape(code_str, quote=True)}&amp;report=1" {_bi_attrs("Logg eksamenskarakter (anonymt) & 5-års trend →", "Log exam grade (anon) & 5-yr trend →")}>Log exam grade (anon) &amp; 5-yr trend →</a>
              <a class="ghost-btn" href="../emnebase.html?q={escape(code_str, quote=True)}" {_bi_attrs("Pensum & Emnebase →", "Reading List & Course Directory →")}>Reading List &amp; Course Directory →</a>
            </div>
          </div>
          {bars_html}
        </div>
      </section>
"""


def generate_emnebase_page(
    *,
    out_dir: Path,
    base: str,
    seo_css_root: str,
    seo_theme_script: str,
    emnebase: dict[str, Any] | None,
    today_iso: str,
) -> tuple[str, str, str]:
    """Generate `emnebase.html` and `emnebase.md` in `out_dir`. Returns `(url, prio, freq)` for sitemap."""
    courses = (emnebase or {}).get("courses") or []
    insts = (emnebase or {}).get("institutions") or []
    years = (emnebase or {}).get("years") or ["2021", "2022", "2023", "2024", "2025"]
    total_courses = len(courses)
    total_courses_fmt = f"{total_courses:,}".replace(",", "\u00a0")
    total_courses_en = f"{total_courses:,}"
    total_unis = len(insts) or 8
    year_span_cnt = len(years) or 5
    year_start = str(years[0])
    year_end = str(years[-1])

    eb_css_v = _asset_version_hash(out_dir / "emnebase.css")
    eb_css_href = f"./emnebase.css?v={eb_css_v}" if eb_css_v else "./emnebase.css"
    intl_css_v = _asset_version_hash(out_dir / "intl-grades.css")
    intl_css_href = f"./intl-grades.css?v={intl_css_v}" if intl_css_v else "./intl-grades.css"
    i18n_js_v = _asset_version_hash(out_dir / "js" / "i18n.js")
    i18n_js_src = f"./js/i18n.js?v={i18n_js_v}" if i18n_js_v else "./js/i18n.js"
    scales_js_v = _asset_version_hash(out_dir / "js" / "core" / "grade-scales.js")
    scales_js_src = f"./js/core/grade-scales.js?v={scales_js_v}" if scales_js_v else "./js/core/grade-scales.js"
    eb_js_v = _asset_version_hash(out_dir / "js" / "emnebase.js")
    eb_js_src = f"./js/emnebase.js?v={eb_js_v}" if eb_js_v else "./js/emnebase.js"
    intl_js_v = _asset_version_hash(out_dir / "js" / "intl-grades.js")
    intl_js_src = f"./js/intl-grades.js?v={intl_js_v}" if intl_js_v else "./js/intl-grades.js"

    # Build clean SSR top-12 preview rows inside initial HTML so search engines index real stats immediately
    ssr_preview_parts = []
    for c in courses[:12]:
        cred_s = str(c.get("credits") or 7.5)
        scale_s = str(c.get("scale") or "A-F")
        scale_en = "Pass/Fail" if scale_s == "B/IB" else scale_s
        fail_s = f"{float(c.get('failPct') or 0):.1f}%"
        tot_n = int(c.get("total") or 0)
        ssr_preview_parts.append(
            f'<article class="eb-card">'
            f'<div class="eb-card-main">'
            f'<div class="eb-card-badges"><span class="eb-code-pill">{escape(str(c["code"]))}</span><span class="eb-uni-pill">{escape(str(c["school"]))}</span>'
            + (f'<span class="eb-exam-fmt-pill">{escape(str(c["examFormat"]["shortLabel"]))}</span>' if isinstance(c.get("examFormat"), dict) and c["examFormat"].get("shortLabel") else '')
            + f'</div>'
            f'<h2 class="eb-title">{escape(str(c["name"]))}</h2>'
            f'<p class="eb-sub" {_bi_attrs(f"{cred_s} stp · {scale_s}", f"{cred_s} ECTS · {scale_en}")}>{escape(cred_s)} stp · {escape(scale_s)}</p>'
            f'</div>'
            f'<div class="eb-stats"><div class="eb-grade-summary">'
            f'<span class="eb-grade-letter eb-grade-badge {_grade_css_class(str(c.get("grade") or ""))}">{escape(str(c["grade"]))}</span>'
            f'<span class="eb-fail-pct{" is-high" if float(c.get("failPct") or 0) >= 15 else ""}" {_bi_attrs(f"Stryk {fail_s}", f"Fail {fail_s}")}>Stryk {fail_s}</span>'
            f'<span class="eb-cand-cnt" {_bi_attrs(f"{tot_n} kand.", f"{tot_n} candidates")}>{tot_n} kand.</span>'
            f'</div></div>'
            f'<div class="eb-actions"><a class="ghost-btn" href="{escape(_safe_app_url(c["practice"]["appUrl"]) if c.get("practice") else "./?view=course", quote=True)}" rel="nofollow" {_bi_attrs("Åpne i Study-OS →", "Open in Study-OS →")}>Åpne i Study-OS →</a></div>'
            f'</article>\n'
        )
    ssr_preview = "".join(ssr_preview_parts)

    faq_html = "".join(
        f'        <details class="seo-faq-item"><summary {_bi_attrs(q, q_en)}>{escape(q)}</summary><p {_bi_attrs(a, a_en)}>{escape(a)}</p></details>\n'
        for (q, a), (q_en, a_en) in zip(EMNEBASE_FAQS, EMNEBASE_FAQS_EN)
    )

    json_ld = json.dumps({
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "WebPage",
                "@id": f"{base}/emnebase.html#webpage",
                "url": f"{base}/emnebase.html",
                "name": "Emnebase & Karakterstatistikk Norge — BI, NTNU, UiO, UiB, UiA, NHH, OsloMet, UiT | Study-OS",
                "description": f"Søk i {total_courses} norske universitetsemner med offisiell HK-dir DBH karakterfordeling (A–F), strykprosent, pensumbøker (Oria, NB.no, Bookis, Finn.no) og gratis eksamensøving.",
                "image": f"{base}/og-image-nb.png?v=3",
                "inLanguage": "nb-NO",
                "dateModified": today_iso,
                "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
                "publisher": {
                    "@type": "Organization",
                    "name": "Study-OS",
                    "url": f"{base}/",
                    "logo": {
                        "@type": "ImageObject",
                        "url": f"{base}/pwa/icon-192-v2.png",
                        "width": 192,
                        "height": 192,
                    },
                },
            },
            {
                "@type": "Dataset",
                "name": f"Norsk Emnebase & Karakterstatistikk (HK-dir DBH {year_start}–{year_end})",
                "description": "Offisiell karakterfordeling (A–F og bestått/ikke bestått) og strykprosent hentet fra Direktoratet for høyere utdanning og kompetanse (HK-dir DBH Tabell 308 & 208) under NLOD.",
                "license": "https://data.norge.no/nlod/no/2.0",
                "creator": {"@type": "Organization", "name": "HK-dir (DBH) / Study-OS"},
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                    for q, a in EMNEBASE_FAQS
                ],
            },
        ],
    }, ensure_ascii=False).replace("</", "<\\/")

    page_url = f"{base}/emnebase.html"
    md_url = f"{base}/emnebase.md"

    html = f"""<!doctype html>
<html lang="nb" data-i18n-source="nb" data-community-api="https://shadjosef-study-os.shadjosef-study-os.workers.dev">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Emnebase — Karakterstatistikk &amp; Stryk % | Study-OS</title>
  <meta name="description" content="Søk i {total_courses} emner fra BI, NTNU, UiO, UiB, UiA, NHH, OsloMet og UiT. Se offisiell karakterfordeling (A–F), strykprosent (HK-dir DBH) og pensumbøker.">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="{escape(page_url, quote=True)}">
  <link rel="alternate" type="text/markdown" href="{escape(md_url, quote=True)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:title" content="Emnebase — Karakterstatistikk &amp; Stryk % | Study-OS">
  <meta property="og:description" content="Offisiell karakterstatistikk (HK-dir DBH), strykprosent, lovlig pensumsøk (Oria, NB.no, Bookis, Finn.no) og gratis eksamensøving for {total_unis} norske universiteter.">
  <meta property="og:url" content="{escape(page_url, quote=True)}">
  <meta property="og:image" content="{escape(base, quote=True)}/og-image-nb.png?v=3">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="Emnebase &amp; Karakterstatistikk Norge · Study-OS">
  <meta name="twitter:description" content="Offisiell HK-dir DBH karakterstatistikk, strykprosent og lovlig pensumsøk for 8 norske universiteter.">
  <meta name="twitter:image" content="{escape(base, quote=True)}/og-image-nb.png?v=3">
  <link rel="shortcut icon" href="/favicon.ico?v=3">
  <link rel="icon" href="/favicon.ico?v=3" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-48-v3.png" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-96-v3.png" sizes="96x96">
  <link rel="icon" type="image/png" href="/pwa/favicon-192-v3.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/pwa/icon-192-v2.png">
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <link rel="stylesheet" href="{escape(eb_css_href, quote=True)}">
  <link rel="stylesheet" href="{escape(intl_css_href, quote=True)}">
  {seo_theme_script}
  <script type="application/ld+json">{json_ld}</script>
</head>
<body>
  <a class="skip-link" href="#main-content" {_bi_attrs("Hopp til hovedinnhold", "Skip to main content")}>Hopp til hovedinnhold</a>
  <div class="seo-shell">
    <header>
      <nav class="seo-nav" aria-label="Hovednavigasjon" {_bi_attr("aria-label", "Hovednavigasjon", "Main navigation")}>
        <div class="seo-cta-row">
          <a class="ghost-btn" href="./" {_bi_attrs("← Åpne Study-OS", "← Open Study-OS")}>← Åpne Study-OS</a>
          <a class="ghost-btn" href="./tidligere-eksamener.html" {_bi_attrs("Tidligere eksamener", "Past Exams")}>Tidligere eksamener</a>
          <a class="ghost-btn" href="./norsk.html" {_bi_attrs("Norsk guide", "Norwegian Guide")}>Norsk guide</a>
          <a class="ghost-btn" href="./gpa-calculator.html" {_bi_attrs("Karaktersnitt", "GPA Calculator")}>Karaktersnitt</a>
          <a class="ghost-btn" href="./exchange-gpa-converter.html" {_bi_attrs("Utveksling GPA", "Exchange GPA")}>Utveksling GPA</a>
          <a class="ghost-btn" href="./grades/index.html" {_bi_attrs("Globale karakterer", "Global Grades")}>Globale karakterer</a>
          <a class="ghost-btn" href="./universities.html" {_bi_attrs("Universiteter", "Universities")}>Universiteter</a>
        </div>
        <div class="seo-nav-right">
          <span class="badge">HK-dir DBH · NLOD</span>
          {_lang_pill_nb_html()}
        </div>
      </nav>
    </header>

    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero" style="margin-bottom:16px">
        <span class="eyebrow" {_bi_attrs(f"Offisiell HK-dir DBH-data ({year_start}–{year_end}) · {total_unis} norske universiteter", f"Official HK-dir DBH data ({year_start}–{year_end}) · {total_unis} Norwegian universities")}>Offisiell HK-dir DBH-data ({escape(year_start)}–{escape(year_end)}) · {total_unis} norske universiteter</span>
        <h1 {_bi_attrs("Emnebase & karakterstatistikk", "Course Directory & Grade Stats")}>Emnebase &amp; karakterstatistikk</h1>
        <p class="seo-lead" style="margin:6px 0 0">
          <span {_bi_attrs("Sammenlign offisielle karakterfordelinger (A–F), 5-års utvikling og strykprosent på tvers av", "Compare official grade distributions (A–F), 5-year trends, and fail rates across")}>Sammenlign offisielle karakterfordelinger (A–F), 5-års utvikling og strykprosent på tvers av</span> <strong {_bi_attrs(f"{total_courses_fmt} emner", f"{total_courses_en} courses")}>{escape(total_courses_fmt)} emner</strong> <span {_bi_attrs("fra BI Oslo, NTNU, UiO, UiB, UiA, NHH, OsloMet og UiT — sammenlign emner side-om-side, legg inn egen eksamenskarakter 100% anonymt, finn gratis bibliotek/NB.no eller laveste bokpris, og øv gratis til eksamen.", "from BI Oslo, NTNU, UiO, UiB, UiA, NHH, OsloMet, and UiT — compare courses side by side, log your own exam grade 100% anonymously, find free library/NB.no editions or the lowest book price, and practice for exams for free.")}>fra BI Oslo, NTNU, UiO, UiB, UiA, NHH, OsloMet og UiT — sammenlign emner side-om-side, legg inn egen eksamenskarakter 100% anonymt, finn gratis bibliotek/NB.no eller laveste bokpris, og øv gratis til eksamen.</span>
        </p>
        <div class="eb-hero-kpis" aria-label="Nøkkeltall for Study-OS Emnebase" {_bi_attr("aria-label", "Nøkkeltall for Study-OS Emnebase", "Key figures for Study-OS Emnebase")}>
          <span class="eb-hero-kpi"><strong {_bi_attrs(f"{total_courses_fmt} emner", f"{total_courses_en} courses")}>{escape(total_courses_fmt)} emner</strong></span>
          <span class="eb-hero-kpi"><strong {_bi_attrs(f"{total_unis} universiteter", f"{total_unis} universities")}>{total_unis} universiteter</strong></span>
          <span class="eb-hero-kpi"><strong {_bi_attrs(f"{year_span_cnt} år ({year_start}–{year_end})", f"{year_span_cnt} years ({year_start}–{year_end})")}>{year_span_cnt} år ({escape(year_start)}–{escape(year_end)})</strong></span>
          <span class="eb-hero-kpi is-accent"><strong {_bi_attrs("8 land · Utveksling & Sommerskole", "8 countries · Exchange & Summer")}>8 land · Utveksling &amp; Sommerskole</strong></span>
        </div>
      </article>

      <nav class="intl-mode-bar" aria-label="Velg Emnebase-modus" {_bi_attr("aria-label", "Velg Emnebase-modus", "Select Emnebase mode")}>
        <div class="intl-mode-tabs" role="group">
          <button type="button" class="intl-mode-btn is-active" data-intl-mode="norway" aria-pressed="true" {_bi_attrs("Norge (HK-dir DBH)", "Norway (HK-dir DBH)")}>Norge (HK-dir DBH)</button>
          <button type="button" class="intl-mode-btn" data-intl-mode="intl" aria-pressed="false">
            <span {_bi_attrs("Utveksling & Sommerskole EV", "Exchange & Summer EV")}>Utveksling &amp; Sommerskole EV</span>
            <span class="intl-pill-badge" {_bi_attrs("8 land", "8 countries")}>8 land</span>
          </button>
          <button type="button" class="intl-mode-btn" data-intl-mode="compare" aria-pressed="false" {_bi_attrs("Sammenlign land & uni", "Compare Countries")}>Sammenlign land &amp; uni</button>
        </div>
        <div class="intl-mode-links">
          <a class="ghost-btn" style="font-size:12.5px;padding:6px 10px" href="./exchange-gpa-converter.html" {_bi_attrs("Utvekslings-GPA →", "Exchange GPA →")}>Utvekslings-GPA →</a>
          <a class="ghost-btn" style="font-size:12.5px;padding:6px 10px" href="./grades/index.html" {_bi_attrs("Land- og uni-guider →", "Country Guides →")}>Land- og uni-guider →</a>
        </div>
      </nav>

      <section id="intl-explorer-panel" class="intl-section" hidden aria-label="Internasjonal Emnebase og utvekslings-EV" {_bi_attr("aria-label", "Internasjonal Emnebase og utvekslings-EV", "International Course Directory & Exchange EV Finder")}>
        <div class="panel seo-card intl-controls-card" style="margin-bottom:0">
          <div class="eb-search-row">
            <div class="eb-search-wrap">
              <svg class="eb-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
              <input type="search" id="intl-search" class="eb-search-input" autocomplete="off" aria-label="Søk i internasjonale utvekslingsemner" {_bi_attr("aria-label", "Søk i internasjonale utvekslingsemner", "Search international exchange courses")} placeholder="Søk emnekode, emnenavn eller universitet (f.eks. ECON, FIN, UBC, UIUC)…" {_bi_attr("placeholder", "Søk emnekode, emnenavn eller universitet (f.eks. ECON, FIN, UBC, UIUC)…", "Search course code, title, or university (e.g. ECON, FIN, UBC, UIUC)…")}>
            </div>
            <select id="intl-subject" class="eb-select" aria-label="Filtrer på fagområde" {_bi_attr("aria-label", "Filtrer på fagområde", "Filter by subject area")}>
              <option value="all" {_bi_attrs("Alle fagområder", "All subjects")}>Alle fagområder</option>
            </select>
            <select id="intl-sort" class="eb-select" aria-label="Sorter internasjonale emner" {_bi_attr("aria-label", "Sorter internasjonale emner", "Sort international courses")}>
              <option value="ev_desc" {_bi_attrs("Høyest Exchange EV-score", "Highest Exchange EV Score")}>Høyest Exchange EV-score</option>
              <option value="top_desc" {_bi_attrs("Høyest A-andel (toppkarakter)", "Highest Top-Band (A) %")}>Høyest A-andel (toppkarakter)</option>
              <option value="ects_desc" {_bi_attrs("Høyest normalisert ECTS-snitt", "Highest Normalized ECTS Avg")}>Høyest normalisert ECTS-snitt</option>
              <option value="fail_asc" {_bi_attrs("Lavest strykprosent", "Lowest Fail Rate")}>Lavest strykprosent</option>
              <option value="cands_desc" {_bi_attrs("Flest studenter / seksjoner", "Most Students / Sections")}>Flest studenter / seksjoner</option>
            </select>
            <label class="intl-toggle-label">
              <input type="checkbox" id="intl-summer-only">
              <span {_bi_attrs("Kun sommerskole", "Summer Term Only")}>Kun sommerskole</span>
            </label>
            <label class="intl-toggle-label">
              <input type="checkbox" id="intl-courses-only">
              <span {_bi_attrs("Skjul skalareferanser", "Hide Benchmarks")}>Skjul skalareferanser</span>
            </label>
          </div>
          <div id="intl-country-chips" class="intl-chip-row" role="group" aria-label="Filtrer på land" {_bi_attr("aria-label", "Filtrer på land", "Filter by country")}></div>
          <div id="intl-uni-chips" class="intl-chip-row" role="group" aria-label="Filtrer på universitet" {_bi_attr("aria-label", "Filtrer på universitet", "Filter by university")}></div>
          <div id="intl-partner-chips" class="intl-chip-row" role="group" aria-label="Filtrer på norsk utvekslingspartner" {_bi_attr("aria-label", "Filtrer på norsk utvekslingspartner", "Filter by Nordic exchange partner")}></div>
          <div id="intl-baseline-strip" class="intl-baseline-strip" aria-live="polite"></div>
        </div>
        <div id="intl-list" class="intl-list"></div>
        <div style="text-align:center;margin:8px 0 12px">
          <button type="button" class="ghost-btn" id="intl-load-more" hidden {_bi_attrs("Vis flere emner", "Show more courses")}>Vis flere emner</button>
        </div>
      </section>

      <section id="intl-comparator-panel" class="intl-section" hidden aria-label="Sammenlign land og universiteter" {_bi_attr("aria-label", "Sammenlign land og universiteter", "Country & University Grade Comparator")}>
        <div class="panel seo-card" style="margin-bottom:0">
          <span class="eyebrow" {_bi_attrs("Normalisert karakterstrenghet · Utveksling & utfall", "Normalized Grading Strictness · Exchange & Outcomes")}>Normalisert karakterstrenghet · Utveksling &amp; utfall</span>
          <h2 style="margin:4px 0 6px" {_bi_attrs("Sammenlign land og universiteter side-om-side", "Compare Countries & Universities Side-by-Side")}>Sammenlign land og universiteter side-om-side</h2>
          <p class="muted" style="margin:0 0 12px;font-size:13.5px" {_bi_attrs("Velg 2–4 land eller universiteter for å sammenligne normalisert ECTS-snitt, A-andel, strykprosent, fagområde-forskjeller og offisielle karriere-/fullføringstall (HK-dir DBH, U.S. College Scorecard, UK HESA).", "Select 2–4 countries or universities to compare normalized ECTS averages, top-band (A) share, fail rates, subject-matched grading differences, and official completion/earnings outcomes (HK-dir DBH, U.S. College Scorecard, UK HESA).")}>Velg 2–4 land eller universiteter for å sammenligne normalisert ECTS-snitt, A-andel, strykprosent, fagområde-forskjeller og offisielle karriere-/fullføringstall (HK-dir DBH, U.S. College Scorecard, UK HESA).</p>
          <div id="cmp-shard-selector" class="cmp-selector-grid" role="group" aria-label="Velg land og universiteter" {_bi_attr("aria-label", "Velg land og universiteter", "Select countries and universities")}></div>
        </div>
        <div id="cmp-cards-grid" class="cmp-cards-grid"></div>
        <div class="panel seo-card" style="margin-bottom:0">
          <h3 style="margin:0 0 8px" {_bi_attrs("Fagområde-matrise (normalisert ECTS · A-andel · stryk)", "Subject-Matched Matrix (Normalized ECTS · Top-Band A% · Fail %)")}>Fagområde-matrise (normalisert ECTS · A-andel · stryk)</h3>
          <div id="cmp-subject-matrix" class="intl-table-wrap"></div>
        </div>
      </section>

      <section id="eb-norway-controls" class="panel seo-card eb-controls" aria-label="Søk og filtrer emner" {_bi_attr("aria-label", "Søk og filtrer emner", "Search and filter courses")}>
        <div class="eb-search-row">
          <div class="eb-search-wrap">
            <svg class="eb-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            <input type="search" id="eb-search" class="eb-search-input" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="eb-autocomplete" aria-autocomplete="list" aria-label="Søk etter emnekode, emnenavn eller bok" {_bi_attr("aria-label", "Søk etter emnekode, emnenavn eller bok", "Search by course code, course name, or book")} placeholder="Søk emnekode, emnenavn eller bok (trykk / for å søke)…" {_bi_attr("placeholder", "Søk emnekode, emnenavn eller bok (trykk / for å søke)…", "Search course code, course name, or book (press / to search)…")}>
            <button type="button" id="eb-search-clear" class="eb-search-clear" aria-label="Tøm søk" {_bi_attr("aria-label", "Tøm søk", "Clear search")} hidden>&times;</button>
            <div id="eb-autocomplete" class="eb-autocomplete" role="listbox" aria-label="Hurtigforslag" {_bi_attr("aria-label", "Hurtigforslag", "Quick suggestions")} hidden></div>
          </div>
          <select id="eb-format" class="eb-select eb-select-format" aria-label="Filtrer på eksamensform" {_bi_attr("aria-label", "Filtrer på eksamensform", "Filter by exam format")}>
            <option value="all" {_bi_attrs("Alle eksamensformer", "All exam formats")}>Alle eksamensformer</option>
            <option value="home" {_bi_attrs("Hjemmeeksamen", "Home Exam")}>Hjemmeeksamen</option>
            <option value="school" {_bi_attrs("Skoleeksamen", "School Exam")}>Skoleeksamen</option>
            <option value="portfolio" {_bi_attrs("Mappe / Oppgave", "Portfolio / Assignment")}>Mappe / Oppgave</option>
            <option value="oral" {_bi_attrs("Muntlig", "Oral")}>Muntlig</option>
            <option value="mixed" {_bi_attrs("Delt vurdering", "Split Assessment")}>Delt vurdering</option>
          </select>
          <select id="eb-scale" class="eb-select eb-select-scale" aria-label="Filtrer på karakterskala" {_bi_attr("aria-label", "Filtrer på karakterskala", "Filter by grading scale")}>
            <option value="all" {_bi_attrs("Alle skalaer", "All scales")}>Alle skalaer</option>
            <option value="A-F">A–F</option>
            <option value="B/IB" {_bi_attrs("Bestått / IB", "Pass / Fail")}>Bestått / IB</option>
          </select>
          <select id="eb-sort" class="eb-select" aria-label="Sorter emner" {_bi_attr("aria-label", "Sorter emner", "Sort courses")}>
            <option value="popular" {_bi_attrs("Mest populære", "Most popular")}>Mest populære</option>
            <option value="practice_first" {_bi_attrs("Study-OS øving først", "Study-OS practice first")}>Study-OS øving først</option>
            <option value="fail_desc" {_bi_attrs("Høyest strykprosent", "Highest fail rate")}>Høyest strykprosent</option>
            <option value="hardest" {_bi_attrs("Lavest snitt", "Lowest avg grade")}>Lavest snitt</option>
            <option value="easiest" {_bi_attrs("Høyest snitt", "Highest avg grade")}>Høyest snitt</option>
            <option value="most_rated" {_bi_attrs("Flest studentvurderinger", "Most student ratings")}>Flest studentvurderinger</option>
            <option value="alpha" {_bi_attrs("Alfabetisk A–Å", "Alphabetical A–Z")}>Alfabetisk A–Å</option>
          </select>
          <button type="button" id="eb-share-link" class="ghost-btn eb-share-btn" title="Kopier lenke til gjeldende filter og søk" {_bi_attr("title", "Kopier lenke til gjeldende filter og søk", "Copy link to current filters and search")} {_bi_attrs("Kopier lenke", "Copy link")}>Kopier lenke</button>
        </div>
        <div class="eb-pills" id="eb-uni-pills" role="group" aria-label="Filtrer på universitet" {_bi_attr("aria-label", "Filtrer på universitet", "Filter by university")}></div>
        <div class="eb-pills eb-major-pills" id="eb-major-pills" role="group" aria-label="Filtrer på fagområde" {_bi_attr("aria-label", "Filtrer på fagområde", "Filter by subject area")}></div>
        <div id="eb-summary-strip" class="eb-summary-strip" aria-live="polite"></div>
        <div class="eb-meta-row">
          <span id="eb-match-count" {_bi_attrs(f"Laster {total_courses} emner fra offisiell HK-dir DBH-statistikk…", f"Loading {total_courses_en} courses from official HK-dir DBH statistics…")}>Laster {total_courses} emner fra offisiell HK-dir DBH-statistikk…</span>
          <span><span {_bi_attrs("Kilde:", "Source:")}>Kilde:</span> <a href="https://dbh.hkdir.no/" target="_blank" rel="noopener">HK-dir DBH (NLOD) ↗</a></span>
        </div>
      </section>

      <section id="eb-list" class="eb-list" aria-label="Emneliste" {_bi_attr("aria-label", "Emneliste", "Course list")}>
{ssr_preview}      </section>

      <div style="text-align:center;margin:16px 0 24px">
        <button type="button" class="ghost-btn" id="eb-load-more" {_bi_attrs("Vis flere emner", "Show more courses")} hidden>Vis flere emner</button>
      </div>

      <section style="margin-bottom:16px">
        <h2 style="margin:0 0 8px" {_bi_attrs("Ofte stilte spørsmål om karakterstatistikk og pensum", "Frequently asked questions about grade statistics & reading lists")}>Ofte stilte spørsmål om karakterstatistikk og pensum</h2>
        <div class="seo-faq">
{faq_html}        </div>
      </section>

      <aside id="eb-compare-bar" class="eb-compare-bar" hidden aria-label="Sammenlign emner" {_bi_attr("aria-label", "Sammenlign emner", "Compare courses")}></aside>
    </main>

    <footer class="seo-foot">
      <span {_bi_attrs("Study-OS · Uavhengig studentprosjekt i Norge · Karakterdata fra HK-dir DBH (NLOD).", "Study-OS · Independent student project in Norway · Grade data from HK-dir DBH (NLOD).")}>Study-OS · Uavhengig studentprosjekt i Norge · Karakterdata fra HK-dir DBH (NLOD).</span>
      <nav aria-label="Bunnavigasjon" {_bi_attr("aria-label", "Bunnavigasjon", "Footer navigation")}>
        <a href="./">App</a>
        <a href="./velkommen.html" lang="nb">Omvisning</a>
        <a href="./welcome.html">Tour (EN)</a>
        <a href="./tidligere-eksamener.html" {_bi_attrs("Tidligere eksamener", "Past Exams")}>Tidligere eksamener</a>
        <a href="./norsk.html" lang="nb">Norsk</a>
        <a href="./bi-oslo.html">BI Oslo</a>
        <a href="./universities.html" {_bi_attrs("Universiteter", "Universities")}>Universiteter</a>
        <a href="./uni/canvas-lms.html">Canvas LMS</a>
        <a href="./gpa-calculator.html" {_bi_attrs("Karaktersnitt", "GPA Calculator")}>Karaktersnitt</a>
        <a href="./exchange-gpa-converter.html" {_bi_attrs("Utveksling GPA", "Exchange GPA")}>Utveksling GPA</a>
        <a href="./grades/index.html" {_bi_attrs("Globale karakterer", "Global Grades")}>Globale karakterer</a>
        <a href="./wiseflow-practice.html">WISEflow</a>
        <a href="./notes.html" {_bi_attrs("Notater", "Notes")}>Notater</a>
        <a href="./privacy.html" {_bi_attrs("Personvern", "Privacy")}>Personvern</a>
        <a href="./terms.html" {_bi_attrs("Vilkår", "Terms")}>Vilkår</a>
      </nav>
    </footer>
  </div>
  <script src="{escape(i18n_js_src, quote=True)}" defer></script>
  <script src="{escape(scales_js_src, quote=True)}" defer></script>
  <script src="{escape(eb_js_src, quote=True)}" defer></script>
  <script src="{escape(intl_js_src, quote=True)}" defer></script>
</body>
</html>
"""
    (out_dir / "emnebase.html").write_text(html, encoding="utf-8")

    # Pure-Markdown GEO mirror (`/emnebase.md`)
    top_rows = "\n".join(
        f"| {c['school']} | `{c['code']}` | {c['name']} | {c.get('grade')} | {float(c.get('failPct') or 0):.1f}% | {int(c.get('total') or 0)} |"
        for c in courses[:30]
    )
    faq_md = "\n\n".join(f"### {q}\n{a}" for q, a in EMNEBASE_FAQS)
    md = f"""# Study-OS Emnebase — Offisiell Norsk Karakterstatistikk & Pensum

- **Canonical page:** {page_url}
- **Markdown mirror:** {md_url}
- **Language:** nb-NO
- **Updated:** {today_iso}
- **Data source:** HK-dir DBH (Tabell 308 Karakterer & Tabell 208 Emner, NLOD) · {year_start}–{year_end}
- **Coverage:** {total_courses} courses across {total_unis} Norwegian universities (BI Oslo, NTNU, UiO, UiB, UiA, NHH, OsloMet, UiT)

> **Kort oppsummert:** Søk i offisielle karakterfordelinger (A–F), strykprosent og lovlig pensumsøk (Oria universitetsbibliotek, NB.no, Bookis, Finn.no, Akademika, Adlibris) for norske universiteter og høyskoler — koblet direkte til gratis eksamensøving på Study-OS.

## Utvalgte emner (HK-dir DBH {year_start}–{year_end})

| Lærested | Emnekode | Emnenavn | Snitt | Stryk % | Kandidater |
| --- | --- | --- | --- | --- | --- |
{top_rows}

## Ofte stilte spørsmål

{faq_md}
"""
    (out_dir / "emnebase.md").write_text(md, encoding="utf-8")

    return (page_url, "0.9", "weekly")


PAST_EXAMS_FAQS: list[tuple[str, str]] = [
    (
        "Hvor finner jeg offisielle tidligere eksamensoppgaver og sensorveiledninger?",
        "Offentlige universiteter og høyskoler publiserer tidligere eksamensoppgaver på sine emnesider og eksamensarkiver (blant annet UiO sine tidligere-eksamensoppgaver-sider, NTNU sin eksamenswiki, BI sin eksamensportal, samt direkte emnesider hos UiB, UiA, NHH, OsloMet og UiT). Study-OS samler verifiserte direkte lenker for 1 600 emner på tvers av 8 læresteder.",
    ),
    (
        "Kan jeg gjøre om min egen eksamens-PDF til en tidsstyrt prøveeksamen i Study-OS?",
        "Ja. Last ned eksamens-PDF-en (og gjerne sensorveiledningen) fra universitetet ditt og åpne den i Study-OS sin lokale PDF-importer. All parsing skjer 100 % privat i din egen nettleser til personlig eksamensøving (Åndsverkloven § 26) — ingen eksamens-PDF eller oppgavetekst lastes opp til våre servere.",
    ),
    (
        "Hva er et anonymt Exam Blueprint, og hvordan hjelper det medstudenter?",
        "Når du øver på en lokal eksamens-PDF kan du valgfritt dele et helt anonymt Exam Blueprint: kun tidsramme, andel flervalg/skriftlig og tema-vekting i prosent (aldri eksamensfilen eller oppgaveteksten). Fremtidige studenter i samme emne kan da med ett klikk lage helt originale øvingsoppgaver vektet etter hva som faktisk kommer på eksamen.",
    ),
    (
        "Hvor ofte oppdateres lenkene og karakterstatistikken på denne siden?",
        "Lenkene til offisielle emnesider, eksamensarkiver og eksamensformer kontrolleres automatisk hvert semester (juni og desember) mot universitetenes egne sider, og karakterfordelingene hentes fra HK-dir DBH (NLOD).",
    ),
]

PAST_EXAMS_FAQS_EN: list[tuple[str, str]] = [
    (
        "Where can I find official past exam papers and examiner guidelines?",
        "Norwegian universities and business schools publish past exam papers on their course pages and exam archives (including UiO's past exam pages, NTNU's exam wiki, BI's student exam portal, and direct course pages at UiB, UiA, NHH, OsloMet, and UiT). Study-OS gathers verified direct links for 1,600 courses across 8 institutions.",
    ),
    (
        "Can I turn my own exam PDF into a timed mock exam in Study-OS?",
        "Yes. Download the exam PDF (and examiner guidelines if available) from your university and open it in Study-OS's local PDF importer. All parsing runs 100% privately in your own browser for personal exam practice (Norwegian Copyright Act § 26) — no exam PDF or question text is ever uploaded to our servers.",
    ),
    (
        "What is an anonymous Exam Blueprint, and how does it help fellow students?",
        "When you practice with a local exam PDF, you can optionally share a completely anonymous Exam Blueprint: only the time limit, MCQ/written split, and topic weighting percentages (never the exam file or question text). Future students in the same course can then generate brand-new original practice questions in one click weighted to what actually appears on the exam.",
    ),
    (
        "How often are the links and grade statistics on this page updated?",
        "Links to official course pages, exam archives, and exam formats are verified automatically every semester (June and December) against university pages, and grade distributions are sourced from HK-dir DBH (NLOD).",
    ),
]

_UNI_ARCHIVE_CATALOG: list[dict[str, str]] = [
    {
        "inst": "8241",
        "slug": "bi",
        "short": "BI Oslo",
        "name": "Handelshøyskolen BI",
        "name_en": "BI Norwegian Business School",
        "archive_url": "https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/",
        "archive_label": "BI Tidligere eksamensoppgaver ↗",
        "archive_label_en": "BI Past Exam Papers ↗",
        "guide_url": "./bi-oslo.html",
        "note": "BI publiserer tidligere eksamener og sensorveiledninger i studentportalen (krever BI-innlogging for nedlasting). Study-OS har i tillegg 1 926+ ferdige oppgaver og WISEflow-simulator for 9 kurs.",
        "note_en": "BI publishes past exams and examiner guidelines in the student portal (requires BI login to download). Study-OS also includes 1,926+ ready-made practice questions and a WISEflow simulator across 9 courses.",
    },
    {
        "inst": "1150",
        "slug": "ntnu",
        "short": "NTNU",
        "name": "NTNU (Trondheim, Gjøvik & Ålesund)",
        "name_en": "NTNU (Trondheim, Gjøvik & Ålesund)",
        "archive_url": "https://i.ntnu.no/wiki/-/wiki/Norsk/Gamle+eksamensoppgaver",
        "archive_label": "NTNU Gamle eksamensoppgaver (Wiki) ↗",
        "archive_label_en": "NTNU Past Exam Papers (Wiki) ↗",
        "guide_url": "./uni/ntnu.html",
        "note": "200/200 NTNU-emner i Emnebase lenker direkte til verifiserte emnesider på ntnu.no og NTNU sin offisielle eksamensoversikt.",
        "note_en": "200/200 NTNU courses in Emnebase link directly to verified course pages on ntnu.no and NTNU's official exam overview.",
    },
    {
        "inst": "1110",
        "slug": "uio",
        "short": "UiO",
        "name": "Universitetet i Oslo (UiO)",
        "name_en": "University of Oslo (UiO)",
        "archive_url": "https://www.uio.no/studier/eksamen/",
        "archive_label": "UiO Eksamen & oppgavearkiver ↗",
        "archive_label_en": "UiO Exams & Paper Archives ↗",
        "guide_url": "./uni/uio.html",
        "note": "UiO har åpne sider med tidligere eksamensoppgaver og sensorveiledninger på mange emner — Study-OS lenker direkte til 96 verifiserte UiO-eksamensarkiver og 196 emnesider.",
        "note_en": "UiO offers open pages with past exam papers and examiner guidelines for many courses — Study-OS links directly to 96 verified UiO exam archives and 196 course pages.",
    },
    {
        "inst": "1120",
        "slug": "uib",
        "short": "UiB",
        "name": "Universitetet i Bergen (UiB)",
        "name_en": "University of Bergen (UiB)",
        "archive_url": "https://www.uib.no/studier/emner",
        "archive_label": "UiB Emnesider & eksamensinfo ↗",
        "archive_label_en": "UiB Course Pages & Exam Info ↗",
        "guide_url": "./uni/uib.html",
        "note": "180 verifiserte direkte UiB-emnesider med eksamensform, vurderingsordning og karakterstatistikk fra HK-dir DBH.",
        "note_en": "180 verified direct UiB course pages with exam formats, assessment structure, and HK-dir DBH grade statistics.",
    },
    {
        "inst": "1171",
        "slug": "uia",
        "short": "UiA",
        "name": "Universitetet i Agder (UiA)",
        "name_en": "University of Agder (UiA)",
        "archive_url": "https://www.uia.no/studier/emner/",
        "archive_label": "UiA Emnekatalog (2026) ↗",
        "archive_label_en": "UiA Course Catalogue (2026) ↗",
        "guide_url": "./uni/uia.html",
        "note": "Verifiserte direkte UiA-emnesider (uia.no/studier/emner/2026/...) med eksamensform, strykprosent og 1-klikks Canvas & TP-synk for ØkAd og realfag.",
        "note_en": "Verified direct UiA course pages (uia.no/studier/emner/2026/...) with exam format, fail rate, and 1-click Canvas & TP sync for business and STEM.",
    },
    {
        "inst": "1240",
        "slug": "nhh",
        "short": "NHH",
        "name": "Norges Handelshøyskole (NHH)",
        "name_en": "NHH Norwegian School of Economics",
        "archive_url": "https://www.nhh.no/studier/emner/",
        "archive_label": "NHH Emneoversikt ↗",
        "archive_label_en": "NHH Course Catalogue ↗",
        "guide_url": "./uni/nhh.html",
        "note": "165 verifiserte direkte NHH-emnesider (nhh.no/emner/...) med oppdatert vurderingsform, strykprosent og WISEflow-øvingsmodus.",
        "note_en": "165 verified direct NHH course pages (nhh.no/emner/...) with updated assessment format, fail rate, and WISEflow practice mode.",
    },
    {
        "inst": "1175",
        "slug": "oslomet",
        "short": "OsloMet",
        "name": "OsloMet — Storbyuniversitetet",
        "name_en": "OsloMet — Oslo Metropolitan University",
        "archive_url": "https://student.oslomet.no/studier/-/studieinfo/emne/",
        "archive_label": "OsloMet Emneplaner ↗",
        "archive_label_en": "OsloMet Course Descriptions ↗",
        "guide_url": "./uni/oslomet.html",
        "note": "200/200 verifiserte direkte OsloMet-emneplaner med vurderingsordning, karakterstatistikk og lokal PDF-eksamensmodus.",
        "note_en": "200/200 verified direct OsloMet course descriptions with assessment structure, grade statistics, and local PDF exam mode.",
    },
    {
        "inst": "1130",
        "slug": "uit",
        "short": "UiT",
        "name": "UiT Norges arktiske universitet",
        "name_en": "UiT The Arctic University of Norway",
        "archive_url": "https://uit.no/utdanning/emner",
        "archive_label": "UiT Emnekatalog ↗",
        "archive_label_en": "UiT Course Catalogue ↗",
        "guide_url": "./emnebase.html?uni=uit",
        "note": "192 verifiserte direkte UiT-emnesider koblet mot offisiell HK-dir DBH-karakterstatistikk og privat PDF-eksamenstimer.",
        "note_en": "192 verified direct UiT course pages paired with official HK-dir DBH grade statistics and a private PDF exam timer.",
    },
]


def generate_past_exams_page(
    *,
    out_dir: Path,
    base: str,
    seo_css_root: str,
    seo_theme_script: str,
    emnebase: dict[str, Any] | None,
    today_iso: str,
) -> tuple[str, str, str]:
    """Generate `/tidligere-eksamener.html` + `/tidligere-eksamener.md` from verified emnebase.json."""
    from urllib.parse import quote

    courses = list((emnebase or {}).get("courses") or [])
    by_inst: dict[str, list[dict[str, Any]]] = {}
    for c in courses:
        inst = str(c.get("inst") or "")
        if inst:
            by_inst.setdefault(inst, []).append(c)

    verified_course_urls = sum(1 for c in courses if c.get("courseUrl"))
    verified_archives = sum(1 for c in courses if c.get("examArchiveUrl"))
    verified_formats = sum(1 for c in courses if c.get("examFormat"))

    i18n_js_v = _asset_version_hash(out_dir / "js" / "i18n.js")
    i18n_js_src = f"./js/i18n.js?v={i18n_js_v}" if i18n_js_v else "./js/i18n.js"

    page_url = f"{base}/tidligere-eksamener.html"
    md_url = f"{base}/tidligere-eksamener.md"
    title = "Tidligere Eksamensoppgaver (BI, NTNU, UiO, UiA) | Study-OS"
    desc = (
        "Finn offisielle tidligere eksamensoppgaver og sensorveiledninger for BI, NTNU, UiO, "
        "UiB, UiA, NHH, OsloMet og UiT — og øv på egen eksamens-PDF i timer."
    )

    jump_pills = "".join(
        f'          <a class="ghost-btn" href="#{escape(u["slug"])}">{escape(u["short"])}</a>\n'
        for u in _UNI_ARCHIVE_CATALOG
    )

    uni_sections_html = []
    md_uni_sections = []
    for u in _UNI_ARCHIVE_CATALOG:
        inst_courses = by_inst.get(u["inst"], [])
        # Prefer courses with direct examArchiveUrl, then courseUrl, then highest candidate count
        ranked = sorted(
            inst_courses,
            key=lambda c: (
                0 if c.get("examArchiveUrl") else 1,
                0 if c.get("courseUrl") else 1,
                -int(c.get("total") or 0),
            ),
        )
        top_courses = ranked[:8]
        direct_cnt = sum(1 for c in inst_courses if c.get("courseUrl"))
        arch_cnt = sum(1 for c in inst_courses if c.get("examArchiveUrl"))
        fmt_cnt = sum(1 for c in inst_courses if c.get("examFormat"))

        rows_html = []
        md_rows = []
        for c in top_courses:
            code = str(c.get("code") or "")
            name = str(c.get("name") or "")
            grade = str(c.get("grade") or "—")
            grade_bi_attr = f' {_bi_attrs("Bestått", "Pass")}' if grade == "Bestått" else (f' {_bi_attrs("B/IB", "Pass/Fail")}' if grade == "B/IB" else '')
            fail = float(c.get("failPct") or 0)
            target_url = str(c.get("examArchiveUrl") or c.get("courseUrl") or u["archive_url"])
            link_lbl = "Eksamensarkiv ↗" if c.get("examArchiveUrl") else "Emneside ↗"
            link_lbl_en = "Exam Archive ↗" if c.get("examArchiveUrl") else "Course Page ↗"
            fmt_obj = c.get("examFormat") if isinstance(c.get("examFormat"), dict) else None
            fmt_str = str(fmt_obj.get("shortLabel") or "—") if fmt_obj else "—"
            imp_href = (
                f"./?import_exam=1&course_code={quote(code)}&school={quote(u['short'])}"
                f"&course_title={quote(name[:90])}"
            )
            rows_html.append(
                "              <tr>"
                f"<td><strong>{escape(code)}</strong></td>"
                f"<td>{escape(name)}</td>"
                f"<td><code{grade_bi_attr}>{escape(grade)}</code> · {fail:.1f}%</td>"
                f"<td>{escape(fmt_str)}</td>"
                f'<td><a href="{escape(target_url, quote=True)}" target="_blank" rel="noopener" {_bi_attrs(link_lbl, link_lbl_en)}>{escape(link_lbl)}</a></td>'
                f'<td><a href="{escape(imp_href, quote=True)}" rel="nofollow" {_bi_attrs("Øv PDF →", "Practice PDF →")}>Øv PDF →</a></td>'
                "</tr>\n"
            )
            md_rows.append(f"| `{code}` | {name} | {grade} ({fail:.1f}% stryk) | {fmt_str} | [{link_lbl}]({target_url}) |")

        stat_bits = [f"{len(inst_courses)} emner"]
        stat_bits_en = [f"{len(inst_courses)} courses"]
        if arch_cnt:
            stat_bits.append(f"{arch_cnt} eksamensarkiver")
            stat_bits_en.append(f"{arch_cnt} exam archives")
        if direct_cnt:
            stat_bits.append(f"{direct_cnt} direkte emnesider")
            stat_bits_en.append(f"{direct_cnt} direct course pages")
        if fmt_cnt:
            stat_bits.append(f"{fmt_cnt} eksamensformer")
            stat_bits_en.append(f"{fmt_cnt} exam formats")

        eyebrow_nb = f"{u['short']} · {' · '.join(stat_bits)}"
        eyebrow_en = f"{u['short']} · {' · '.join(stat_bits_en)}"
        uni_sections_html.append(f"""      <section class="panel seo-card" id="{escape(u['slug'])}" style="margin-bottom:16px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:6px">
          <div>
            <span class="eyebrow" {_bi_attrs(eyebrow_nb, eyebrow_en)}>{escape(eyebrow_nb)}</span>
            <h2 style="margin:2px 0 4px" {_bi_attrs(f"{u['name']} — Tidligere eksamener", f"{u['name_en']} — Past Exams")}>{escape(u['name'])} — Tidligere eksamener</h2>
          </div>
          <div class="seo-cta-row" style="margin:0">
            <a class="ghost-btn" href="{escape(u['archive_url'], quote=True)}" target="_blank" rel="noopener" {_bi_attrs(u['archive_label'], u['archive_label_en'])}>{escape(u['archive_label'])}</a>
            <a class="ghost-btn" href="./emnebase.html?uni={escape(u['slug'], quote=True)}" {_bi_attrs(f"Alle {u['short']}-emner →", f"All {u['short']} courses →")}>Alle {escape(u['short'])}-emner →</a>
            <a class="ghost-btn" href="{escape(u['guide_url'], quote=True)}" {_bi_attrs(f"{u['short']}-guide", f"{u['short']} Guide")}>{escape(u['short'])}-guide</a>
          </div>
        </div>
        <p class="muted" style="margin:0 0 10px;font-size:14px" {_bi_attrs(u['note'], u['note_en'])}>{escape(u['note'])}</p>
        <div class="seo-table-wrap">
          <table class="seo-table">
            <thead>
              <tr>
                <th {_bi_attrs("Emnekode", "Course Code")}>Emnekode</th>
                <th {_bi_attrs("Emnenavn", "Course Name")}>Emnenavn</th>
                <th {_bi_attrs("Snitt · Stryk", "Avg · Fail")}>Snitt · Stryk</th>
                <th {_bi_attrs("Eksamensform", "Exam Format")}>Eksamensform</th>
                <th {_bi_attrs("Offisiell kilde", "Official Source")}>Offisiell kilde</th>
                <th>Timer</th>
              </tr>
            </thead>
            <tbody>
{"".join(rows_html)}            </tbody>
          </table>
        </div>
      </section>
""")
        md_uni_sections.append(
            f"## {u['name']} ({u['short']})\n\n"
            f"- Offisiell oversikt: {u['archive_url']}\n"
            f"- Dekning: {' · '.join(stat_bits)}\n\n"
            "| Emnekode | Emnenavn | Snitt (Stryk %) | Eksamensform | Offisiell kilde |\n"
            "| --- | --- | --- | --- | --- |\n"
            + "\n".join(md_rows)
        )

    faq_html = "".join(
        f'        <details><summary {_bi_attrs(q, q_en)}>{escape(q)}</summary><p {_bi_attrs(a, a_en)}>{escape(a)}</p></details>\n'
        for (q, a), (q_en, a_en) in zip(PAST_EXAMS_FAQS, PAST_EXAMS_FAQS_EN)
    )
    json_ld = json.dumps(
        {
            "@context": "https://schema.org",
            "@graph": [
                {
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        {"@type": "ListItem", "position": 1, "name": "Study-OS", "item": f"{base}/"},
                        {"@type": "ListItem", "position": 2, "name": "Tidligere eksamensoppgaver", "item": page_url},
                    ],
                },
                {
                    "@type": "CollectionPage",
                    "@id": f"{page_url}#webpage",
                    "url": page_url,
                    "name": title,
                    "description": desc,
                    "dateModified": today_iso,
                    "inLanguage": "nb",
                    "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
                },
                {
                    "@type": "FAQPage",
                    "mainEntity": [
                        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                        for q, a in PAST_EXAMS_FAQS
                    ],
                },
            ],
        },
        ensure_ascii=False,
    )

    html = f"""<!doctype html>
<html lang="nb" data-i18n-source="nb">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{escape(title)}</title>
  <meta name="description" content="{escape(desc, quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="geo.region" content="NO">
  <meta name="geo.placename" content="Norway">
  <link rel="canonical" href="{escape(page_url, quote=True)}">
  <link rel="alternate" type="text/markdown" href="{escape(md_url, quote=True)}" title="Tidligere eksamensoppgaver (Markdown)">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:locale" content="nb_NO">
  <meta property="og:url" content="{escape(page_url, quote=True)}">
  <meta property="og:title" content="{escape(title, quote=True)}">
  <meta property="og:description" content="{escape(desc, quote=True)}">
  <meta property="og:image" content="{escape(base, quote=True)}/og-image-nb.png?v=3">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(title, quote=True)}">
  <meta name="twitter:description" content="{escape(desc, quote=True)}">
  <meta name="twitter:image" content="{escape(base, quote=True)}/og-image-nb.png?v=3">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
  {seo_theme_script}
  <link rel="shortcut icon" href="/favicon.ico?v=3">
  <link rel="icon" href="/favicon.ico?v=3" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-48-v3.png" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-96-v3.png" sizes="96x96">
  <link rel="icon" type="image/png" href="/pwa/favicon-192-v3.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/pwa/icon-192-v2.png">
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <script type="application/ld+json">{json_ld}</script>
</head>
<body>
  <a class="skip-link" href="#main-content" {_bi_attrs("Hopp til hovedinnhold", "Skip to main content")}>Hopp til hovedinnhold</a>
  <div class="seo-shell">
    <header>
      <nav class="seo-nav" aria-label="Hovednavigasjon" {_bi_attr("aria-label", "Hovednavigasjon", "Main navigation")}>
        <div class="seo-cta-row">
          <a class="ghost-btn" href="./" {_bi_attrs("← Åpne Study-OS", "← Open Study-OS")}>← Åpne Study-OS</a>
          <a class="ghost-btn" href="./emnebase.html" {_bi_attrs("Emnebase (1 600 emner)", "Course Directory (1,600 courses)")}>Emnebase (1 600 emner)</a>
          <a class="ghost-btn" href="./wiseflow-practice.html">WISEflow</a>
          <a class="ghost-btn" href="./gpa-calculator.html" {_bi_attrs("Karaktersnitt", "GPA Calculator")}>Karaktersnitt</a>
        </div>
        <div class="seo-nav-right">
          <span class="badge" {_bi_attrs("8 universiteter · Privat PDF-timer", "8 universities · Private PDF Timer")}>8 universiteter · Privat PDF-timer</span>
          {_lang_pill_nb_html()}
        </div>
      </nav>
    </header>

    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero" style="margin-bottom:16px">
        <span class="eyebrow" {_bi_attrs("Offisielle eksamensarkiver & lokal eksamenssimulator · Norge", "Official exam archives & local exam simulator · Norway")}>Offisielle eksamensarkiver &amp; lokal eksamenssimulator · Norge</span>
        <h1 {_bi_attrs("Tidligere eksamensoppgaver og sensorveiledninger", "Past Exam Papers & Examiner Guidelines")}>Tidligere eksamensoppgaver og sensorveiledninger</h1>
        <p class="seo-lead">
          <span {_bi_attrs("Finn verifiserte direkte lenker til tidligere eksamensoppgaver og emnesider ved BI, NTNU, UiO, UiB, UiA, NHH, OsloMet og UiT — og åpne din egen nedlastede eksamens-PDF i en", "Find verified direct links to past exam papers and course pages at BI, NTNU, UiO, UiB, UiA, NHH, OsloMet, and UiT — and open your own downloaded exam PDF in a")}>Finn verifiserte direkte lenker til tidligere eksamensoppgaver og emnesider ved BI, NTNU, UiO, UiB, UiA, NHH, OsloMet og UiT — og åpne din egen nedlastede eksamens-PDF i en</span> <strong {_bi_attrs("100 % privat tidsstyrt prøveeksamen", "100% private timed mock exam")}>100 % privat tidsstyrt prøveeksamen</strong> <span {_bi_attrs("rett i nettleseren (Åndsverkloven § 26).", "right in your browser (Norwegian Copyright Act § 26).")}>rett i nettleseren (Åndsverkloven § 26).</span>
        </p>
        <div class="seo-cta-row">
          <a class="primary-btn btn-lg" href="./?import_exam=1" rel="nofollow" {_bi_attrs("Åpne egen eksamens-PDF i timer →", "Open your own exam PDF in timer →")}>Åpne egen eksamens-PDF i timer →</a>
          <a class="ghost-btn btn-lg" href="./emnebase.html" {_bi_attrs("Søk i alle 1 600 emner (Emnebase)", "Search all 1,600 courses (Emnebase)")}>Søk i alle 1 600 emner (Emnebase)</a>
          <a class="ghost-btn btn-lg" href="./wiseflow-practice.html" {_bi_attrs("BI WISEflow-simulator", "BI WISEflow Simulator")}>BI WISEflow-simulator</a>
        </div>
        <div class="seo-stats">
          <div class="seo-stat"><strong>{verified_course_urls:,}</strong><small {_bi_attrs("Verifiserte emnesider", "Verified course pages")}>Verifiserte emnesider</small></div>
          <div class="seo-stat"><strong>{verified_archives:,}</strong><small {_bi_attrs("Direkte eksamensarkiver", "Direct exam archives")}>Direkte eksamensarkiver</small></div>
          <div class="seo-stat"><strong>{verified_formats:,}</strong><small {_bi_attrs("Eksamensformer", "Exam formats")}>Eksamensformer</small></div>
          <div class="seo-stat"><strong {_bi_attrs("100 % lokalt", "100% local")}>100 % lokalt</strong><small {_bi_attrs("Ingen PDF-opplasting", "No PDF upload")}>Ingen PDF-opplasting</small></div>
        </div>
        <div class="seo-cta-row" style="margin-top:12px" aria-label="Hopp til universitet" {_bi_attr("aria-label", "Hopp til universitet", "Jump to university")}>
{jump_pills}        </div>
      </article>

{"".join(uni_sections_html)}

      <section style="margin-bottom:16px">
        <h2 style="margin:0 0 8px" {_bi_attrs("Ofte stilte spørsmål om tidligere eksamensoppgaver", "Frequently asked questions about past exam papers")}>Ofte stilte spørsmål om tidligere eksamensoppgaver</h2>
        <div class="seo-faq">
{faq_html}        </div>
      </section>
    </main>

    <footer class="seo-foot">
      <span {_bi_attrs("Study-OS · Uavhengig studentprosjekt i Norge · Offisielle kilder & privat nettleserøving.", "Study-OS · Independent student project in Norway · Official sources & private browser practice.")}>Study-OS · Uavhengig studentprosjekt i Norge · Offisielle kilder &amp; privat nettleserøving.</span>
      <nav aria-label="Bunnavigasjon" {_bi_attr("aria-label", "Bunnavigasjon", "Footer navigation")}>
        <a href="./">App</a>
        <a href="./emnebase.html" {_bi_attrs("Emnebase", "Course Directory")}>Emnebase</a>
        <a href="./norsk.html" lang="nb">Norsk</a>
        <a href="./universities.html" {_bi_attrs("Universiteter", "Universities")}>Universiteter</a>
        <a href="./uni/canvas-lms.html">Canvas LMS</a>
        <a href="./wiseflow-practice.html">WISEflow</a>
        <a href="./gpa-calculator.html" {_bi_attrs("Karaktersnitt", "GPA Calculator")}>Karaktersnitt</a>
        <a href="./bi-oslo.html">BI Oslo</a>
        <a href="./privacy.html" {_bi_attrs("Personvern", "Privacy")}>Personvern</a>
        <a href="./terms.html" {_bi_attrs("Vilkår", "Terms")}>Vilkår</a>
      </nav>
    </footer>
  </div>
  <script src="{escape(i18n_js_src, quote=True)}" defer></script>
</body>
</html>
"""
    (out_dir / "tidligere-eksamener.html").write_text(html, encoding="utf-8")

    faq_md = "\n\n".join(f"### {q}\n{a}" for q, a in PAST_EXAMS_FAQS)
    md = f"""# Tidligere Eksamensoppgaver og Sensorveiledninger i Norge

- **Canonical page:** {page_url}
- **Markdown mirror:** {md_url}
- **Language:** nb-NO
- **Updated:** {today_iso}
- **Verified coverage:** {verified_course_urls} direct university course URLs · {verified_archives} direct exam archive URLs · {verified_formats} official exam formats across 8 Norwegian universities

> **Kort oppsummert:** Samlet oversikt over offisielle tidligere eksamensoppgaver for BI Oslo, NTNU, UiO, UiB, UiA, NHH, OsloMet og UiT, kombinert med en 100 % privat lokal PDF-eksamenstimer i nettleseren (Åndsverkloven § 26) og anonyme Exam Blueprints.

{chr(10).join(md_uni_sections)}

## Ofte stilte spørsmål

{faq_md}
"""
    (out_dir / "tidligere-eksamener.md").write_text(md, encoding="utf-8")

    return (page_url, "0.9", "weekly")
