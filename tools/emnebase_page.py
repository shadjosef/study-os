"""Generate Study-OS Emnebase (`/emnebase.html` + `/emnebase.md`) and per-course HK-dir DBH grade cards.

Uses official Norwegian public higher education statistics from HK-dir DBH
(Tabell 308 Karakterer & Tabell 208 Emner, published under NLOD).
"""

from __future__ import annotations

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
        "Klikk «Pensum & priser» på et hvilket som helst emne for å sjekke gratis utlån/e-bok hos universitetsbiblioteket ditt på Oria.no, gratis digital utgave på Nasjonalbiblioteket (NB.no API), brukte bøker på Bookis og Finn.no, samt nypris hos Akademika og Adlibris.",
    ),
    (
        "Kan jeg øve på eksamensoppgaver for emnene her?",
        "Ja. Emner merket «Study-OS Øvingsbank» (som EXC 3430 / BØK 3430, EXC 3420 / SØK 3420, EBA 1180/1181, EXC 3460 og EBA 3400) åpner direkte i interaktive oppgaver og tidsstyrte WISEflow-prøveeksamener. For andre emner kan du koble til Canvas med ett klikk og lage et eget oppgavesett og formelark på sekunder.",
    ),
]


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
            bg = "#dc2626" if idx == 5 else "var(--accent)"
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
    fail_color = "#b91c1c" if fail_pct >= 15 else "inherit"
    return f"""    <section class="panel seo-card" style="margin-bottom:16px">
        <span class="eyebrow">Official Grade Statistics · HK-dir DBH ({escape(years)})</span>
        <div class="dbh-inline-card" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;margin-top:4px">
          <div style="flex:1 1 280px">
            <h2 style="margin:0 0 6px">{escape(str(c["code"]))} Grade Distribution &amp; Fail Rate</h2>
            <p class="muted" style="margin:0 0 8px;font-size:14px">
              Across <strong>{int(c.get("total") or 0):,}</strong> graded candidates ({escape(years)}), average grade is <strong>{escape(str(c.get("grade")))}</strong>{f' ({float(c["avg"]):.2f} / 5.0)' if c.get("avg") is not None else ''} with a <strong style="color:{fail_color}">{fail_pct:.1f}% fail rate (stryk)</strong>{also_note}.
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
    years = (emnebase or {}).get("years") or ["2023", "2024", "2025"]
    total_courses = len(courses)
    total_unis = len(insts) or 8

    # Build clean SSR top-12 preview rows inside initial HTML so search engines index real stats immediately
    ssr_preview = "".join(
        f'<article class="eb-card">'
        f'<div class="eb-card-main">'
        f'<div class="eb-card-badges"><span class="eb-code-pill">{escape(str(c["code"]))}</span><span class="eb-uni-pill">{escape(str(c["school"]))}</span></div>'
        f'<h2 class="eb-title">{escape(str(c["name"]))}</h2>'
        f'<p class="eb-sub">{escape(str(c.get("credits") or 7.5))} stp · {escape(str(c.get("scale") or "A-F"))}</p>'
        f'</div>'
        f'<div class="eb-stats"><div class="eb-grade-summary">'
        f'<span class="eb-grade-letter">{escape(str(c["grade"]))}</span>'
        f'<span class="eb-fail-pct">Stryk {float(c.get("failPct") or 0):.1f}%</span>'
        f'<span class="eb-cand-cnt">{int(c.get("total") or 0)} kand.</span>'
        f'</div></div>'
        f'<div class="eb-actions"><a class="ghost-btn" href="{escape(str(c["practice"]["appUrl"] if c.get("practice") else "./?view=course"), quote=True)}" rel="nofollow">Åpne i Study-OS →</a></div>'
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
                "inLanguage": "nb-NO",
                "dateModified": today_iso,
            },
            {
                "@type": "Dataset",
                "name": "Norsk Emnebase & Karakterstatistikk (HK-dir DBH 2023–2025)",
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
    }, ensure_ascii=False)

    page_url = f"{base}/emnebase.html"
    md_url = f"{base}/emnebase.md"

    html = f"""<!doctype html>
<html lang="nb" data-community-api="https://shadjosef-study-os.shadjosef-study-os.workers.dev">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Emnebase &amp; Karakterstatistikk Norge (BI, NTNU, UiO, UiA, NHH) · Study-OS</title>
  <meta name="description" content="Søk i {total_courses} emner fra BI Oslo, NTNU, UiO, UiB, UiA, NHH, OsloMet og UiT. Se offisiell karakterfordeling (A–F), strykprosent (HK-dir DBH), finn gratis eller billigste pensumbok og øv gratis til eksamen.">
  <link rel="canonical" href="{escape(page_url, quote=True)}">
  <link rel="alternate" type="text/markdown" href="{escape(md_url, quote=True)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="Emnebase &amp; Karakterstatistikk Norge · Study-OS">
  <meta property="og:description" content="Offisiell karakterstatistikk (HK-dir DBH), strykprosent, lovlig pensumsøk (Oria, NB.no, Bookis, Finn.no) og gratis eksamensøving for {total_unis} norske universiteter.">
  <meta property="og:url" content="{escape(page_url, quote=True)}">
  <meta property="og:image" content="{escape(base, quote=True)}/og-image.png">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="Emnebase &amp; Karakterstatistikk Norge · Study-OS">
  <meta name="twitter:description" content="Offisiell HK-dir DBH karakterstatistikk, strykprosent og lovlig pensumsøk for 8 norske universiteter.">
  <meta name="twitter:image" content="{escape(base, quote=True)}/og-image.png">
  <link rel="icon" type="image/png" href="./pwa/favicon-48.png">
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <link rel="stylesheet" href="./emnebase.css">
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
          <a class="ghost-btn" href="./norsk.html">Norsk guide</a>
          <a class="ghost-btn" href="./gpa-calculator.html">Karaktersnitt</a>
          <a class="ghost-btn" href="./universities.html">Universiteter</a>
        </div>
        <span class="badge">HK-dir DBH · NLOD</span>
      </nav>
    </header>

    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero" style="margin-bottom:16px">
        <span class="eyebrow">Offisiell HK-dir DBH-data ({escape(years[0])}–{escape(years[-1])}) · {total_unis} norske universiteter</span>
        <h1>Emnebase, karakterstatistikk og pensum</h1>
        <p class="seo-lead" style="margin:6px 0 0">
          Sammenlign offisielle karakterfordelinger (A–F), 5-års utvikling og strykprosent på tvers av <strong>{total_courses:,} emner</strong> fra BI Oslo, NTNU, UiO, UiB, UiA, NHH, OsloMet og UiT — legg inn egen eksamenskarakter 100% anonymt, finn gratis bibliotek/NB.no eller laveste bokpris, og øv gratis til eksamen.
        </p>
      </article>

      <section class="panel seo-card eb-controls" aria-label="Søk og filtrer emner">
        <div class="eb-search-row">
          <input type="search" id="eb-search" class="eb-search-input" aria-label="Søk etter emnekode, emnenavn eller bok" placeholder="Søk emnekode eller navn (f.eks. EXC 3430, EXPH0300, BE-111, TDT4110)…">
          <select id="eb-sort" class="eb-select" aria-label="Sorter emner">
            <option value="popular">Mest populære (kandidater)</option>
            <option value="practice_first">Study-OS øving først</option>
            <option value="fail_desc">Høyest strykprosent</option>
            <option value="hardest">Lavest karaktersnitt</option>
            <option value="easiest">Høyest karaktersnitt</option>
          </select>
        </div>
        <div class="eb-pills" id="eb-uni-pills" role="group" aria-label="Filtrer på universitet"></div>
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
    </main>

    <footer class="seo-foot">
      <span>Study-OS · Uavhengig studentprosjekt i Norge · Karakterdata fra HK-dir DBH (NLOD).</span>
      <nav aria-label="Bunnavigasjon">
        <a href="./">App</a>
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
  <script src="./js/emnebase.js" defer></script>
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
- **Data source:** HK-dir DBH (Tabell 308 Karakterer & Tabell 208 Emner, NLOD) · {years[0]}–{years[-1]}
- **Coverage:** {total_courses} courses across {total_unis} Norwegian universities (BI Oslo, NTNU, UiO, UiB, UiA, NHH, OsloMet, UiT)

> **Kort oppsummert:** Søk i offisielle karakterfordelinger (A–F), strykprosent og lovlig pensumsøk (Oria universitetsbibliotek, NB.no, Bookis, Finn.no, Akademika, Adlibris) for norske universiteter og høyskoler — koblet direkte til gratis eksamensøving på Study-OS.

## Utvalgte emner (HK-dir DBH {years[0]}–{years[-1]})

| Lærested | Emnekode | Emnenavn | Snitt | Stryk % | Kandidater |
| --- | --- | --- | --- | --- | --- |
{top_rows}

## Ofte stilte spørsmål

{faq_md}
"""
    (out_dir / "emnebase.md").write_text(md, encoding="utf-8")

    return (page_url, "0.9", "weekly")
