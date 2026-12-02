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

_GRADE_BAR_COLORS = ("#10b981", "#14b8a6", "#3b82f6", "#f59e0b", "#f97316", "#ef4444")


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
        bars_html = f'<div style="display:flex;align-items:flex-end;gap:6px;padding:10px 12px;border-radius:12px;background:color-mix(in srgb,var(--ink) 3%,transparent)" aria-label="Offisiell karakterfordeling A til F">{"".join(cols)}</div>'

    also_note = ""
    if len(matched) > 1:
        alt = matched[1]
        also_note = f' · Norsk parallell {escape(str(alt["code"]))}: snitt <strong>{escape(str(alt["grade"]))}</strong>, stryk <strong>{float(alt["failPct"]):.1f}%</strong>'

    years = "–".join(str(y) for y in (emnebase.get("years") or ["2023", "2025"])[:: max(1, len(emnebase.get("years") or ["2023", "2025"]) - 1)])
    fail_pct = float(c.get("failPct") or 0)
    fail_style = "color:var(--bad, var(--ink));font-weight:700" if fail_pct >= 15 else "color:inherit;font-weight:700"
    return f"""    <section class="panel seo-card" style="margin-bottom:16px">
        <span class="eyebrow">Official Grade Statistics · HK-dir DBH ({escape(years)})</span>
        <div class="dbh-inline-card" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;margin-top:4px">
          <div style="flex:1 1 280px">
            <h2 style="margin:0 0 6px">{escape(str(c["code"]))} Grade Distribution &amp; Fail Rate</h2>
            <p class="muted" style="margin:0 0 8px;font-size:14px">
              Across <strong>{int(c.get("total") or 0):,}</strong> graded candidates ({escape(years)}), average grade is <strong>{escape(str(c.get("grade")))}</strong>{f' ({float(c["avg"]):.2f} / 5.0)' if c.get("avg") is not None else ''} with a <strong style="{fail_style}">{fail_pct:.1f}% fail rate (stryk)</strong>{also_note}.
            </p>
            <div class="seo-cta-row" style="margin:0">
              <a class="ghost-btn" href="../emnebase.html?q={escape(str(c['code']), quote=True)}&amp;report=1">Log exam grade (anon) &amp; 5-yr trend →</a>
              <a class="ghost-btn" href="../emnebase.html?q={escape(str(c['code']), quote=True)}">Pensum &amp; Emnebase →</a>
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
    total_unis = len(insts) or 8
    year_span_cnt = len(years) or 5
    year_start = str(years[0])
    year_end = str(years[-1])

    eb_css_v = _asset_version_hash(out_dir / "emnebase.css")
    eb_css_href = f"./emnebase.css?v={eb_css_v}" if eb_css_v else "./emnebase.css"
    eb_js_v = _asset_version_hash(out_dir / "js" / "emnebase.js")
    eb_js_src = f"./js/emnebase.js?v={eb_js_v}" if eb_js_v else "./js/emnebase.js"

    # Build clean SSR top-12 preview rows inside initial HTML so search engines index real stats immediately
    ssr_preview = "".join(
        f'<article class="eb-card">'
        f'<div class="eb-card-main">'
        f'<div class="eb-card-badges"><span class="eb-code-pill">{escape(str(c["code"]))}</span><span class="eb-uni-pill">{escape(str(c["school"]))}</span>'
        + (f'<span class="eb-exam-fmt-pill">{escape(str(c["examFormat"]["shortLabel"]))}</span>' if isinstance(c.get("examFormat"), dict) and c["examFormat"].get("shortLabel") else '')
        + f'</div>'
        f'<h2 class="eb-title">{escape(str(c["name"]))}</h2>'
        f'<p class="eb-sub">{escape(str(c.get("credits") or 7.5))} stp · {escape(str(c.get("scale") or "A-F"))}</p>'
        f'</div>'
        f'<div class="eb-stats"><div class="eb-grade-summary">'
        f'<span class="eb-grade-letter eb-grade-badge {_grade_css_class(str(c.get("grade") or ""))}">{escape(str(c["grade"]))}</span>'
        f'<span class="eb-fail-pct{" is-high" if float(c.get("failPct") or 0) >= 15 else ""}">Stryk {float(c.get("failPct") or 0):.1f}%</span>'
        f'<span class="eb-cand-cnt">{int(c.get("total") or 0)} kand.</span>'
        f'</div></div>'
        f'<div class="eb-actions"><a class="ghost-btn" href="{escape(_safe_app_url(c["practice"]["appUrl"]) if c.get("practice") else "./?view=course", quote=True)}" rel="nofollow">Åpne i Study-OS →</a></div>'
        f'</article>\n'
        for c in courses[:12]
    )

    faq_html = "".join(
        f'        <details class="seo-faq-item"><summary>{escape(q)}</summary><p>{escape(a)}</p></details>\n'
        for q, a in EMNEBASE_FAQS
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
                "image": f"{base}/og-image.png?v=2",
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
<html lang="nb" data-community-api="https://shadjosef-study-os.shadjosef-study-os.workers.dev">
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
  <meta property="og:image" content="{escape(base, quote=True)}/og-image.png?v=2">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="Emnebase &amp; Karakterstatistikk Norge · Study-OS">
  <meta name="twitter:description" content="Offisiell HK-dir DBH karakterstatistikk, strykprosent og lovlig pensumsøk for 8 norske universiteter.">
  <meta name="twitter:image" content="{escape(base, quote=True)}/og-image.png?v=2">
  <link rel="shortcut icon" href="/favicon.ico?v=3">
  <link rel="icon" href="/favicon.ico?v=3" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-48-v3.png" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-96-v3.png" sizes="96x96">
  <link rel="icon" type="image/png" href="/pwa/favicon-192-v3.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/pwa/icon-192-v2.png">
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <link rel="stylesheet" href="{escape(eb_css_href, quote=True)}">
  {seo_theme_script}
  <script type="application/ld+json">{json_ld}</script>
</head>
<body>
  <a class="skip-link" href="#main-content">Hopp til hovedinnhold</a>
  <div class="seo-shell">
    <header>
      <nav class="seo-nav" aria-label="Hovednavigasjon">
        <div class="seo-cta-row">
          <a class="ghost-btn" href="./">← Åpne Study-OS</a>
          <a class="ghost-btn" href="./tidligere-eksamener.html">Tidligere eksamener</a>
          <a class="ghost-btn" href="./norsk.html">Norsk guide</a>
          <a class="ghost-btn" href="./gpa-calculator.html">Karaktersnitt</a>
          <a class="ghost-btn" href="./universities.html">Universiteter</a>
        </div>
        <span class="badge">HK-dir DBH · NLOD</span>
      </nav>
    </header>

    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero" style="margin-bottom:16px">
        <span class="eyebrow">Offisiell HK-dir DBH-data ({escape(year_start)}–{escape(year_end)}) · {total_unis} norske universiteter</span>
        <h1>Emnebase, karakterstatistikk og pensum</h1>
        <p class="seo-lead" style="margin:6px 0 0">
          Sammenlign offisielle karakterfordelinger (A–F), 5-års utvikling og strykprosent på tvers av <strong>{escape(total_courses_fmt)} emner</strong> fra BI Oslo, NTNU, UiO, UiB, UiA, NHH, OsloMet og UiT — sammenlign emner side-om-side, legg inn egen eksamenskarakter 100% anonymt, finn gratis bibliotek/NB.no eller laveste bokpris, og øv gratis til eksamen.
        </p>
        <div class="eb-hero-kpis" aria-label="Nøkkeltall for Study-OS Emnebase">
          <span class="eb-hero-kpi"><strong>{escape(total_courses_fmt)} emner</strong></span>
          <span class="eb-hero-kpi"><strong>{total_unis} universiteter</strong></span>
          <span class="eb-hero-kpi"><strong>{year_span_cnt} år ({escape(year_start)}–{escape(year_end)})</strong></span>
          <span class="eb-hero-kpi is-accent"><strong>Gratis øving &amp; pensumsøk</strong></span>
        </div>
      </article>

      <section class="panel seo-card eb-controls" aria-label="Søk og filtrer emner">
        <div class="eb-search-row">
          <div class="eb-search-wrap">
            <svg class="eb-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            <input type="search" id="eb-search" class="eb-search-input" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="eb-autocomplete" aria-autocomplete="list" aria-label="Søk etter emnekode, emnenavn eller bok" placeholder="Søk emnekode, emnenavn eller bok (trykk / for å søke)…">
            <button type="button" id="eb-search-clear" class="eb-search-clear" aria-label="Tøm søk" hidden>&times;</button>
            <div id="eb-autocomplete" class="eb-autocomplete" role="listbox" aria-label="Hurtigforslag" hidden></div>
          </div>
          <select id="eb-format" class="eb-select eb-select-format" aria-label="Filtrer på eksamensform">
            <option value="all">Alle eksamensformer</option>
            <option value="home">Hjemmeeksamen</option>
            <option value="school">Skoleeksamen</option>
            <option value="portfolio">Mappe / Oppgave</option>
            <option value="oral">Muntlig</option>
            <option value="mixed">Delt vurdering</option>
          </select>
          <select id="eb-scale" class="eb-select eb-select-scale" aria-label="Filtrer på karakterskala">
            <option value="all">Alle skalaer</option>
            <option value="A-F">A–F</option>
            <option value="B/IB">Bestått / IB</option>
          </select>
          <select id="eb-sort" class="eb-select" aria-label="Sorter emner">
            <option value="popular">Mest populære</option>
            <option value="practice_first">Study-OS øving først</option>
            <option value="fail_desc">Høyest strykprosent</option>
            <option value="hardest">Lavest snitt</option>
            <option value="easiest">Høyest snitt</option>
            <option value="most_rated">Flest studentvurderinger</option>
            <option value="alpha">Alfabetisk A–Å</option>
          </select>
          <button type="button" id="eb-share-link" class="ghost-btn eb-share-btn" title="Kopier lenke til gjeldende filter og søk">Kopier lenke</button>
        </div>
        <div class="eb-pills" id="eb-uni-pills" role="group" aria-label="Filtrer på universitet"></div>
        <div class="eb-pills eb-major-pills" id="eb-major-pills" role="group" aria-label="Filtrer på fagområde"></div>
        <div id="eb-summary-strip" class="eb-summary-strip" aria-live="polite"></div>
        <div class="eb-meta-row">
          <span id="eb-match-count">Laster {total_courses} emner fra offisiell HK-dir DBH-statistikk…</span>
          <span>Kilde: <a href="https://dbh.hkdir.no/" target="_blank" rel="noopener">HK-dir DBH (NLOD) ↗</a></span>
        </div>
      </section>

      <section id="eb-list" class="eb-list" aria-label="Emneliste">
{ssr_preview}      </section>

      <div style="text-align:center;margin:16px 0 24px">
        <button type="button" class="ghost-btn" id="eb-load-more" hidden>Vis flere emner</button>
      </div>

      <section style="margin-bottom:16px">
        <h2 style="margin:0 0 8px">Ofte stilte spørsmål om karakterstatistikk og pensum</h2>
        <div class="seo-faq">
{faq_html}        </div>
      </section>

      <aside id="eb-compare-bar" class="eb-compare-bar" hidden aria-label="Sammenlign emner"></aside>
    </main>

    <footer class="seo-foot">
      <span>Study-OS · Uavhengig studentprosjekt i Norge · Karakterdata fra HK-dir DBH (NLOD).</span>
      <nav aria-label="Bunnavigasjon">
        <a href="./">App</a>
        <a href="./tidligere-eksamener.html">Tidligere eksamener</a>
        <a href="./norsk.html" lang="nb">Norsk</a>
        <a href="./bi-oslo.html">BI Oslo</a>
        <a href="./universities.html">Universiteter</a>
        <a href="./gpa-calculator.html">Karaktersnitt</a>
        <a href="./wiseflow-practice.html">WISEflow</a>
        <a href="./notes.html">Notater</a>
        <a href="./privacy.html">Personvern</a>
        <a href="./terms.html">Vilkår</a>
      </nav>
    </footer>
  </div>
  <script src="{escape(eb_js_src, quote=True)}" defer></script>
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

_UNI_ARCHIVE_CATALOG: list[dict[str, str]] = [
    {
        "inst": "8241",
        "slug": "bi",
        "short": "BI Oslo",
        "name": "Handelshøyskolen BI",
        "archive_url": "https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/",
        "archive_label": "BI Tidligere eksamensoppgaver ↗",
        "guide_url": "./bi-oslo.html",
        "note": "BI publiserer tidligere eksamener og sensorveiledninger i studentportalen (krever BI-innlogging for nedlasting). Study-OS har i tillegg 1 185 ferdige oppgaver og WISEflow-simulator for 5 kjernefag.",
    },
    {
        "inst": "1150",
        "slug": "ntnu",
        "short": "NTNU",
        "name": "NTNU (Trondheim, Gjøvik & Ålesund)",
        "archive_url": "https://i.ntnu.no/wiki/-/wiki/Norsk/Gamle+eksamensoppgaver",
        "archive_label": "NTNU Gamle eksamensoppgaver (Wiki) ↗",
        "guide_url": "./uni/ntnu.html",
        "note": "200/200 NTNU-emner i Emnebase lenker direkte til verifiserte emnesider på ntnu.no og NTNU sin offisielle eksamensoversikt.",
    },
    {
        "inst": "1110",
        "slug": "uio",
        "short": "UiO",
        "name": "Universitetet i Oslo (UiO)",
        "archive_url": "https://www.uio.no/studier/eksamen/",
        "archive_label": "UiO Eksamen & oppgavearkiver ↗",
        "guide_url": "./uni/uio.html",
        "note": "UiO har åpne sider med tidligere eksamensoppgaver og sensorveiledninger på mange emner — Study-OS lenker direkte til 96 verifiserte UiO-eksamensarkiver og 196 emnesider.",
    },
    {
        "inst": "1120",
        "slug": "uib",
        "short": "UiB",
        "name": "Universitetet i Bergen (UiB)",
        "archive_url": "https://www.uib.no/studier/emner",
        "archive_label": "UiB Emnesider & eksamensinfo ↗",
        "guide_url": "./uni/uib.html",
        "note": "180 verifiserte direkte UiB-emnesider med eksamensform, vurderingsordning og karakterstatistikk fra HK-dir DBH.",
    },
    {
        "inst": "1171",
        "slug": "uia",
        "short": "UiA",
        "name": "Universitetet i Agder (UiA)",
        "archive_url": "https://www.uia.no/studier/emner/",
        "archive_label": "UiA Emnekatalog (2026) ↗",
        "guide_url": "./uni/uia.html",
        "note": "Verifiserte direkte UiA-emnesider (uia.no/studier/emner/2026/...) med eksamensform, strykprosent og 1-klikks Canvas & TP-synk for ØkAd og realfag.",
    },
    {
        "inst": "1240",
        "slug": "nhh",
        "short": "NHH",
        "name": "Norges Handelshøyskole (NHH)",
        "archive_url": "https://www.nhh.no/studier/emner/",
        "archive_label": "NHH Emneoversikt ↗",
        "guide_url": "./uni/nhh.html",
        "note": "165 verifiserte direkte NHH-emnesider (nhh.no/emner/...) med oppdatert vurderingsform, strykprosent og WISEflow-øvingsmodus.",
    },
    {
        "inst": "1175",
        "slug": "oslomet",
        "short": "OsloMet",
        "name": "OsloMet — Storbyuniversitetet",
        "archive_url": "https://student.oslomet.no/studier/-/studieinfo/emne/",
        "archive_label": "OsloMet Emneplaner ↗",
        "guide_url": "./uni/oslomet.html",
        "note": "200/200 verifiserte direkte OsloMet-emneplaner med vurderingsordning, karakterstatistikk og lokal PDF-eksamensmodus.",
    },
    {
        "inst": "1130",
        "slug": "uit",
        "short": "UiT",
        "name": "UiT Norges arktiske universitet",
        "archive_url": "https://uit.no/utdanning/emner",
        "archive_label": "UiT Emnekatalog ↗",
        "guide_url": "./emnebase.html?uni=uit",
        "note": "192 verifiserte direkte UiT-emnesider koblet mot offisiell HK-dir DBH-karakterstatistikk og privat PDF-eksamenstimer.",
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
            fail = float(c.get("failPct") or 0)
            target_url = str(c.get("examArchiveUrl") or c.get("courseUrl") or u["archive_url"])
            link_lbl = "Eksamensarkiv ↗" if c.get("examArchiveUrl") else "Emneside ↗"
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
                f"<td><code>{escape(grade)}</code> · {fail:.1f}%</td>"
                f"<td>{escape(fmt_str)}</td>"
                f'<td><a href="{escape(target_url, quote=True)}" target="_blank" rel="noopener">{escape(link_lbl)}</a></td>'
                f'<td><a href="{escape(imp_href, quote=True)}" rel="nofollow">Øv PDF →</a></td>'
                "</tr>\n"
            )
            md_rows.append(f"| `{code}` | {name} | {grade} ({fail:.1f}% stryk) | {fmt_str} | [{link_lbl}]({target_url}) |")

        stat_bits = [f"{len(inst_courses)} emner"]
        if arch_cnt:
            stat_bits.append(f"{arch_cnt} eksamensarkiver")
        if direct_cnt:
            stat_bits.append(f"{direct_cnt} direkte emnesider")
        if fmt_cnt:
            stat_bits.append(f"{fmt_cnt} eksamensformer")

        uni_sections_html.append(f"""      <section class="panel seo-card" id="{escape(u['slug'])}" style="margin-bottom:16px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:6px">
          <div>
            <span class="eyebrow">{escape(u['short'])} · {' · '.join(stat_bits)}</span>
            <h2 style="margin:2px 0 4px">{escape(u['name'])} — Tidligere eksamener</h2>
          </div>
          <div class="seo-cta-row" style="margin:0">
            <a class="ghost-btn" href="{escape(u['archive_url'], quote=True)}" target="_blank" rel="noopener">{escape(u['archive_label'])}</a>
            <a class="ghost-btn" href="./emnebase.html?uni={escape(u['slug'], quote=True)}">Alle {escape(u['short'])}-emner →</a>
            <a class="ghost-btn" href="{escape(u['guide_url'], quote=True)}">{escape(u['short'])}-guide</a>
          </div>
        </div>
        <p class="muted" style="margin:0 0 10px;font-size:14px">{escape(u['note'])}</p>
        <div class="seo-table-wrap">
          <table class="seo-table">
            <thead>
              <tr>
                <th>Emnekode</th>
                <th>Emnenavn</th>
                <th>Snitt · Stryk</th>
                <th>Eksamensform</th>
                <th>Offisiell kilde</th>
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
        f"        <details><summary>{escape(q)}</summary><p>{escape(a)}</p></details>\n"
        for q, a in PAST_EXAMS_FAQS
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
<html lang="nb">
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
  <meta property="og:image" content="{escape(base, quote=True)}/og-image.png?v=2">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(title, quote=True)}">
  <meta name="twitter:description" content="{escape(desc, quote=True)}">
  <meta name="twitter:image" content="{escape(base, quote=True)}/og-image.png?v=2">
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
  <a class="skip-link" href="#main-content">Hopp til hovedinnhold</a>
  <div class="seo-shell">
    <header>
      <nav class="seo-nav" aria-label="Hovednavigasjon">
        <div class="seo-cta-row">
          <a class="ghost-btn" href="./">← Åpne Study-OS</a>
          <a class="ghost-btn" href="./emnebase.html">Emnebase (1 600 emner)</a>
          <a class="ghost-btn" href="./wiseflow-practice.html">WISEflow</a>
          <a class="ghost-btn" href="./gpa-calculator.html">Karaktersnitt</a>
        </div>
        <span class="badge">8 universiteter · Privat PDF-timer</span>
      </nav>
    </header>

    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero" style="margin-bottom:16px">
        <span class="eyebrow">Offisielle eksamensarkiver &amp; lokal eksamenssimulator · Norge</span>
        <h1>Tidligere eksamensoppgaver og sensorveiledninger</h1>
        <p class="seo-lead">
          Finn verifiserte direkte lenker til tidligere eksamensoppgaver og emnesider ved BI, NTNU, UiO, UiB, UiA, NHH, OsloMet og UiT — og åpne din egen nedlastede eksamens-PDF i en <strong>100 % privat tidsstyrt prøveeksamen</strong> rett i nettleseren (Åndsverkloven § 26).
        </p>
        <div class="seo-cta-row">
          <a class="primary-btn btn-lg" href="./?import_exam=1" rel="nofollow">Åpne egen eksamens-PDF i timer →</a>
          <a class="ghost-btn btn-lg" href="./emnebase.html">Søk i alle 1 600 emner (Emnebase)</a>
          <a class="ghost-btn btn-lg" href="./wiseflow-practice.html">BI WISEflow-simulator</a>
        </div>
        <div class="seo-stats">
          <div class="seo-stat"><strong>{verified_course_urls:,}</strong><small>Verifiserte emnesider</small></div>
          <div class="seo-stat"><strong>{verified_archives:,}</strong><small>Direkte eksamensarkiver</small></div>
          <div class="seo-stat"><strong>{verified_formats:,}</strong><small>Eksamensformer</small></div>
          <div class="seo-stat"><strong>100 % lokalt</strong><small>Ingen PDF-opplasting</small></div>
        </div>
        <div class="seo-cta-row" style="margin-top:12px" aria-label="Hopp til universitet">
{jump_pills}        </div>
      </article>

{"".join(uni_sections_html)}

      <section style="margin-bottom:16px">
        <h2 style="margin:0 0 8px">Ofte stilte spørsmål om tidligere eksamensoppgaver</h2>
        <div class="seo-faq">
{faq_html}        </div>
      </section>
    </main>

    <footer class="seo-foot">
      <span>Study-OS · Uavhengig studentprosjekt i Norge · Offisielle kilder &amp; privat nettleserøving.</span>
      <nav aria-label="Bunnavigasjon">
        <a href="./">App</a>
        <a href="./emnebase.html">Emnebase</a>
        <a href="./norsk.html" lang="nb">Norsk</a>
        <a href="./universities.html">Universiteter</a>
        <a href="./wiseflow-practice.html">WISEflow</a>
        <a href="./gpa-calculator.html">Karaktersnitt</a>
        <a href="./bi-oslo.html">BI Oslo</a>
        <a href="./privacy.html">Personvern</a>
        <a href="./terms.html">Vilkår</a>
      </nav>
    </footer>
  </div>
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
