"""Generate the flagship SEO-safe, scroll-choreographed showcase landing page (`/welcome.html`).

SEO & Performance guarantees:
- 100% static semantic HTML at T=0ms (zero blank client-only DOM; Googlebot & AI crawlers read every word).
- Loads lightweight `seo.css` + `showcase.css` (~6 KB) and tiny zero-dep `showcase.js` (progressive enhancement).
- Instant-LCP `poster="./media/poster-*.png"` on every `<video>`, lazy viewport-aware playback, VP9 WebM + H.264 MP4 sources.
- Rich `@graph` JSON-LD (`WebApplication`, `VideoObject`, `BreadcrumbList`, `FAQPage`) + `/welcome.md` GEO mirror.
"""

from __future__ import annotations

import hashlib
import json
from html import escape
from pathlib import Path
from typing import Any


SHOWCASE_FAQS: list[tuple[str, str]] = [
    (
        "Is Study-OS completely free for students?",
        "Yes. Study-OS is 100% free, ad-free, and MIT open source. Your progress is stored locally in your browser with optional EU-hosted cloud sync, and there are no paywalls on practice problems, reference sheets, or 1v1 duels.",
    ),
    (
        "Which universities and LMS platforms work with Study-OS?",
        "Study-OS works out of the box with 1,185+ curated BI Norwegian Business School exercises and connects in 1 click to Canvas LMS, TimeEdit, TP, and Ed Discussion across 13+ Norwegian universities (BI, NTNU, UiO, NHH, UiB, UiA, OsloMet, UiS, UiT, USN, NMBU, HVL, Kristiania) plus any *.instructure.com school worldwide.",
    ),
    (
        "How do 1v1 Async 24h Duels work if my friends study at different times?",
        "Click Duel on any classmate from the leaderboard, profile card, or Side Chat. Choose Play Now (24h Challenge) to run your 5-minute 6-question sprint immediately — your classmate gets a challenge card in Side Chat and has 24 hours to play the exact same randomized question set on their own 5-minute clock before real Elo settles automatically.",
    ),
    (
        "Can other students see my study metrics or what I am currently studying?",
        "Your live studying subject and compact study metrics card (streak, 7-day hours, Beat-AI %, 14-day sparkline) are public by default so classmates can compare progress, and you can switch them to Hidden in 1 click anytime from your profile.",
    ),
    (
        "Does Study-OS work offline and on tablets or laptops?",
        "Yes. Study-OS installs as an offline-ready PWA on macOS, Windows, Linux, iPad, Android tablets (including split-screen note-taking + Tablet Snap), and phones, with an optional open-source Desktop Edition for local OS telemetry.",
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


def generate_showcase_page(
    out_dir: Path,
    *,
    base_url: str = "https://studyos.no",
    seo_css_root: str = "./seo.css",
    total_qs: int = 1185,
    total_refs: int = 6,
    ext_version: str = "1.7.2",
    today_iso: str = "2026-11-29",
) -> str:
    """Write `dist/welcome.html` and return its canonical URL for sitemap registration."""
    base = base_url.rstrip("/")
    page_url = f"{base}/welcome.html"
    md_url = f"{base}/welcome.md"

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

    ld_graph: dict[str, Any] = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Study-OS Workspace", "item": f"{base}/"},
                    {"@type": "ListItem", "position": 2, "name": "Interactive Showcase & Tour", "item": page_url},
                ],
            },
            {
                "@type": "WebPage",
                "@id": f"{page_url}#webpage",
                "url": page_url,
                "name": "Study-OS · Interactive Tour, 1v1 Duels, AI Tutor & Exam Workspace",
                "description": (
                    f"Explore Study-OS in action: {total_qs:,}+ verified university exam problems, auto-graded accounting "
                    "worksheets, right-docked Adamlite AI & Side Chat, 1v1 Async 24h Duels, and 1-click Canvas sync."
                ),
                "dateModified": today_iso,
                "inLanguage": "en",
                "isPartOf": {"@id": f"{base}/#website"},
            },
            {
                "@type": "VideoObject",
                "name": "Study-OS Live Workspace, Side Chat & 1v1 Exam Duels Walkthrough",
                "description": (
                    "15-second live demo of Study-OS showing auto-graded accounting worksheets, sharing exercises to "
                    "Side Chat, public study metrics profiles, chess-style leaderboard, and 1v1 24h Async Duels."
                ),
                "thumbnailUrl": f"{base}/media/poster-hero.png",
                "contentUrl": f"{base}/media/hero-reel.mp4",
                "uploadDate": f"{today_iso}T10:00:00+01:00",
                "duration": "PT15S",
                "publisher": {
                    "@type": "Organization",
                    "name": "Study-OS",
                    "logo": {"@type": "ImageObject", "url": f"{base}/pwa/study-os-192.png"},
                },
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": q,
                        "acceptedAnswer": {"@type": "Answer", "text": a},
                    }
                    for q, a in SHOWCASE_FAQS
                ],
            },
        ],
    }

    faqs_html = "\n".join(
        f"""        <details class="seo-faq-item">
          <summary>{escape(q)}</summary>
          <p>{escape(a)}</p>
        </details>"""
        for q, a in SHOWCASE_FAQS
    )

    html = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>Study-OS · Interactive Tour, 1v1 Duels, AI Tutor &amp; Exam Workspace</title>
  <meta name="description" content="Watch Study-OS in action: {total_qs:,}+ university exam problems, auto-graded accounting worksheets, right-docked Adamlite AI &amp; Side Chat, 1v1 Async 24h Duels, and 1-click Canvas sync.">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="{page_url}">
  <link rel="alternate" type="text/markdown" href="{md_url}" title="Study-OS Showcase Markdown version">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:url" content="{page_url}">
  <meta property="og:title" content="Study-OS · The University Exam Workspace Built for Deep Focus">
  <meta property="og:description" content="Auto-graded accounting worksheets, right-docked Adamlite AI &amp; classmate chat, 1v1 24h Async Duels, and 1-click Canvas + TimeEdit sync — 100% free and open source.">
  <meta property="og:image" content="{base}/og-image.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="Study-OS · Interactive Tour, 1v1 Duels &amp; Exam Workspace">
  <meta name="twitter:description" content="Watch Study-OS in action: {total_qs:,}+ exam tasks, interactive accounting sheets, Side Chat, 24h Async Duels, and Canvas sync.">
  <meta name="twitter:image" content="{base}/og-image.png">
  <link rel="icon" href="./favicon.ico" sizes="48x48">
  <link rel="icon" type="image/png" href="./pwa/favicon-96.png" sizes="96x96">
  <link rel="apple-touch-icon" href="./pwa/study-os-192.png">
  <link rel="stylesheet" href="{seo_css_root}">
  <link rel="stylesheet" href="{showcase_css}">
  <script type="application/ld+json">{json.dumps(ld_graph, ensure_ascii=False)}</script>
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to main content</a>
  <div class="sc-progress-bar" aria-hidden="true"><div class="sc-progress-fill" id="sc-progress-fill"></div></div>

  <div class="sc-shell">
    <header>
      <nav class="sc-nav" aria-label="Primary navigation">
        <a class="sc-brand" href="./" data-enter-workspace>
          <img src="./pwa/favicon-48.png" alt="Study-OS" width="28" height="28">
          <span>Study-OS</span>
        </a>
        <div class="sc-nav-links">
          <a href="#features">Features</a>
          <a href="#social-chat">Share &amp; Chat</a>
          <a href="#duels">1v1 Duels</a>
          <a href="./bi-oslo.html">BI Oslo</a>
          <a href="./universities.html">13+ Unis</a>
          <a href="./compare.html">Compare</a>
        </div>
        <div class="sc-nav-cta">
          <a class="sc-btn-primary" style="padding:8px 16px;font-size:13.5px" href="./" data-enter-workspace>Open Workspace →</a>
        </div>
      </nav>
    </header>

    <main id="main-content" tabindex="-1">
      <!-- HERO STAGE -->
      <section class="sc-hero" aria-labelledby="showcase-hero-title">
        <div class="sc-hero-aura" aria-hidden="true"></div>
        <div class="sc-kicker" data-reveal>
          <span class="sc-kicker-dot" aria-hidden="true"></span>
          <span>Built in Oslo · Free, Open-Source &amp; Local-First</span>
        </div>
        <h1 id="showcase-hero-title" data-reveal>
          The university exam workspace <span class="sc-grad-text">built to beat the clock.</span>
        </h1>
        <p class="sc-hero-lead" data-reveal>
          Practice {total_qs:,}+ real exam problems beside auto-matched reference sheets, auto-grade accounting worksheets, share tasks straight into Side Chat, and challenge classmates to rated 1v1 duels — all synced with Canvas &amp; TimeEdit in 1 click.
        </p>
        <div class="sc-hero-actions" data-reveal>
          <a class="sc-btn-primary" href="./" data-enter-workspace>Launch Study-OS Free →</a>
          <a class="sc-btn-ghost" href="./bi-oslo.html">Browse BI Oslo Courses</a>
          <a class="sc-btn-ghost" href="./universities.html">13+ Norwegian Universities</a>
        </div>
        <div class="sc-trust-strip" data-reveal>
          <span>✓ 0 kr forever · Zero ads</span>
          <span>✓ EU GDPR · Local-first PWA</span>
          <span>✓ Chrome Sync v{escape(ext_version)}</span>
          <span>✓ Google, Microsoft &amp; GitHub login</span>
        </div>

        <!-- INTERACTIVE STAGE SWITCHER -->
        <div class="sc-switcher-tabs" role="tablist" aria-label="Choose live feature clip" data-reveal>
          <button type="button" class="sc-tab-btn is-active" role="tab" aria-selected="true"
            data-hero-clip="reel"
            data-clip-webm="{hero_webm}" data-clip-mp4="{hero_mp4}" data-clip-poster="{hero_poster}"
            data-clip-caption="Live Walkthrough · Worksheets → Side Chat → 1v1 Duel">
            ✦ Full 15s Tour
          </button>
          <button type="button" class="sc-tab-btn" role="tab" aria-selected="false"
            data-hero-clip="workspace"
            data-clip-webm="{ws_webm}" data-clip-mp4="{ws_mp4}" data-clip-poster="{ws_poster}"
            data-clip-caption="3-Pane Exam Workspace · Auto-Graded Cash Flow + Adamlite AI">
            📐 Worksheets &amp; AI
          </button>
          <button type="button" class="sc-tab-btn" role="tab" aria-selected="false"
            data-hero-clip="social"
            data-clip-webm="{soc_webm}" data-clip-mp4="{soc_mp4}" data-clip-poster="{soc_poster}"
            data-clip-caption="Share Exercise → Right-Side Chat + Public Profile Metrics">
            💬 Share &amp; Side Chat
          </button>
          <button type="button" class="sc-tab-btn" role="tab" aria-selected="false"
            data-hero-clip="duels"
            data-clip-webm="{duel_webm}" data-clip-mp4="{duel_mp4}" data-clip-poster="{duel_poster}"
            data-clip-caption="Chess-Style Leaderboard + 1v1 24h Async Duel (+16 Elo)">
            ⚔️ 1v1 Duels &amp; Elo
          </button>
        </div>

        <div class="sc-cinema-frame" data-reveal>
          <div class="sc-browser-chrome">
            <div class="sc-dots" aria-hidden="true"><i></i><i></i><i></i></div>
            <span class="sc-url-pill">https://studyos.no/</span>
            <span>Live interactive UI recording</span>
          </div>
          <div class="sc-video-wrap">
            <video id="sc-hero-video" data-sc-video autoplay muted loop playsinline preload="metadata" poster="{hero_poster}" width="1280" height="720">
              <source src="{hero_webm}" type="video/webm">
              <source src="{hero_mp4}" type="video/mp4">
            </video>
            <div class="sc-video-badge" id="sc-hero-badge">Live Walkthrough · Worksheets → Side Chat → 1v1 Duel</div>
            <button type="button" class="sc-video-ctrl" data-video-toggle="sc-hero-video" aria-label="Pause or play hero video">Pause</button>
          </div>
        </div>
      </section>

      <!-- ANIMATED STATS STRIP -->
      <section class="sc-stats-grid" aria-label="Study-OS highlights" data-reveal>
        <div class="sc-stat-card">
          <strong class="sc-stat-num" data-count-to="{total_qs}" data-count-suffix="+">{total_qs:,}+</strong>
          <span class="sc-stat-label">Verified Exam &amp; Course Problems</span>
        </div>
        <div class="sc-stat-card">
          <strong class="sc-stat-num" data-count-to="13" data-count-suffix="+">13+</strong>
          <span class="sc-stat-label">Norwegian Universities + Any Canvas</span>
        </div>
        <div class="sc-stat-card">
          <strong class="sc-stat-num" data-count-to="36" data-count-suffix="">36</strong>
          <span class="sc-stat-label">Randomized 1v1 Duel Generators</span>
        </div>
        <div class="sc-stat-card">
          <strong class="sc-stat-num" data-count-to="0" data-count-suffix=" kr">0 kr</strong>
          <span class="sc-stat-label">Forever Free · Open Source (MIT)</span>
        </div>
      </section>

      <!-- STORY 1: 3-PANE WORKSPACE & ADAMLITE AI -->
      <section class="sc-section" id="features" aria-labelledby="feat-ws-title">
        <div class="sc-sec-head" data-reveal>
          <span class="sc-story-tag">Deep Focus Workspace</span>
          <h2 id="feat-ws-title">Every tool you need on one screen — zero tab chaos.</h2>
          <p>Stop bouncing between Canvas PDFs, formula sheets, spreadsheets, and ChatGPT. Study-OS locks your notes, exam sheet, pace timer, and AI tutor side by side.</p>
        </div>

        <article class="sc-story-row" data-reveal>
          <div class="sc-story-copy">
            <span class="sc-story-tag">01 · Interactive Worksheets &amp; Adamlite AI</span>
            <h3>Auto-graded accounting statements + context-aware AI tutor</h3>
            <p>Fill multi-line balance sheets, cash-flow statements, and WISEflow FLOWmulti drills directly in the runner. Every slot checks immediately against calibrated ±2% tolerance and compares your speed to <strong>Adamlite Par</strong>.</p>
            <ul class="sc-bullet-list">
              <li>Instant right/wrong slot grading, exact expected values &amp; exam pitfall callouts</li>
              <li>Right-docked <strong>Adamlite AI</strong> reads your active question, notes &amp; tablet handwriting via Pad Snap</li>
              <li>Auto-matched semester reference sheets ({total_refs} complete guides) beside every problem</li>
            </ul>
            <a class="sc-btn-ghost" href="./?view=exams" rel="nofollow" data-enter-workspace>Try a WISEflow Mock →</a>
          </div>
          <div class="sc-story-media">
            <div class="sc-video-wrap">
              <video id="sc-vid-ws" data-sc-video muted loop playsinline preload="none" poster="{ws_poster}" width="1280" height="720">
                <source src="{ws_webm}" type="video/webm">
                <source src="{ws_mp4}" type="video/mp4">
              </video>
              <button type="button" class="sc-video-ctrl" data-video-toggle="sc-vid-ws" aria-label="Pause or play workspace clip">Pause</button>
            </div>
          </div>
        </article>

        <!-- STORY 2: SHARE EXERCISE, SIDE CHAT & PUBLIC METRICS -->
        <article class="sc-story-row is-rev" id="social-chat" data-reveal>
          <div class="sc-story-copy">
            <span class="sc-story-tag">02 · Share Tasks, Side Chat &amp; Live Study Presence</span>
            <h3>Send any problem to a classmate &amp; inspect live study metrics</h3>
            <p>Stuck on a brutal cash-flow question? Send it straight from the runner. The right-docked <strong>Adamlite | Chat</strong> drawer slides open with shared task history, live classmate status, and clickable study profiles — while keeping social chat politely locked during focus waves.</p>
            <ul class="sc-bullet-list">
              <li>Unified right-side <strong>Adamlite | Chat</strong> drawer keeps shared tasks, DMs &amp; duel history in one place</li>
              <li>See what classmates are actively studying (e.g. <code>EXC 3430 · Cash Flow</code>) in real time</li>
              <li>Public-by-default opt-out <strong>Study Metrics Cards</strong> (streak, 7d hours, Beat-AI %, 14-day sparkline)</li>
            </ul>
            <a class="sc-btn-ghost" href="./?view=community" rel="nofollow" data-enter-workspace>Open Community Hub →</a>
          </div>
          <div class="sc-story-media">
            <div class="sc-video-wrap">
              <video id="sc-vid-soc" data-sc-video muted loop playsinline preload="none" poster="{soc_poster}" width="1280" height="720">
                <source src="{soc_webm}" type="video/webm">
                <source src="{soc_mp4}" type="video/mp4">
              </video>
              <button type="button" class="sc-video-ctrl" data-video-toggle="sc-vid-soc" aria-label="Pause or play side chat clip">Pause</button>
            </div>
          </div>
        </article>

        <!-- STORY 3: 1v1 ASYNC 24H DUELS & CHESS LEADERBOARD -->
        <article class="sc-story-row" id="duels" data-reveal>
          <div class="sc-story-copy">
            <span class="sc-story-tag">03 · 1v1 Async 24h Duels &amp; Chess-Style Elo</span>
            <h3>Challenge classmates anytime — even on different schedules</h3>
            <p>Turn exam drills into competitive sprints. Climb chess-style titles (<strong>GM / IM / FM / CM</strong>), play your 6 randomized calculations right now, and let your classmate beat your ghost run anytime within 24 hours for real <strong>Elo</strong> ratings.</p>
            <ul class="sc-bullet-list">
              <li><strong>⚡ Play Now · 24h Async Duels</strong> + break-aware Live 5-minute Duels</li>
              <li>36 fresh procedural templates across Accounting, Economics, Maths &amp; Mixed BI</li>
              <li>Full post-match answer review, head-to-head history &amp; 1-click rematches in Side Chat</li>
            </ul>
            <a class="sc-btn-primary" href="./?view=community" rel="nofollow" data-enter-workspace>Claim Your Rank &amp; Duel →</a>
          </div>
          <div class="sc-story-media">
            <div class="sc-video-wrap">
              <video id="sc-vid-duels" data-sc-video muted loop playsinline preload="none" poster="{duel_poster}" width="1280" height="720">
                <source src="{duel_webm}" type="video/webm">
                <source src="{duel_mp4}" type="video/mp4">
              </video>
              <button type="button" class="sc-video-ctrl" data-video-toggle="sc-vid-duels" aria-label="Pause or play duels clip">Pause</button>
            </div>
          </div>
        </article>
      </section>

      <!-- BENTO CAPABILITIES GRID -->
      <section class="sc-section" aria-labelledby="bento-title">
        <div class="sc-sec-head" data-reveal>
          <span class="sc-story-tag">Built for Real Semesters</span>
          <h2 id="bento-title">Everything else that makes exam week calmer</h2>
          <p>Zero bloat, zero subscriptions, and full ownership of your study data.</p>
        </div>
        <div class="sc-bento">
          <div class="sc-bento-card" data-reveal>
            <span class="sc-bento-ico" aria-hidden="true">🔌</span>
            <h3>1-Click Canvas, TimeEdit &amp; Ed Sync</h3>
            <p>Manifest V3 browser extension reads your already-logged-in university tabs without ever seeing your Feide password. <a href="./bi-canvas-timeedit-sync.html">Setup guide →</a></p>
          </div>
          <div class="sc-bento-card" data-reveal>
            <span class="sc-bento-ico" aria-hidden="true">📅</span>
            <h3>Circadian Schedule &amp; Study Debt</h3>
            <p>Protects 8h sleep and your weekly paid work hours, slotting High-dlPFC analytical work into peak morning focus while rolling missed blocks cleanly.</p>
          </div>
          <div class="sc-bento-card" data-reveal>
            <span class="sc-bento-ico" aria-hidden="true">📄</span>
            <h3>Private Local PDF Vault (260 MB)</h3>
            <p>Drop lecture slides and textbooks straight into Study-OS for split-screen reading with dark mode and instant search — files never leave your browser.</p>
          </div>
          <div class="sc-bento-card" data-reveal>
            <span class="sc-bento-ico" aria-hidden="true">📈</span>
            <h3>FSRS-5 Retention &amp; SHA-256 Exports</h3>
            <p>12-week Oslo consistency heatmap, reconciled focus efficiency, 14-day due forecast, and verifiable JSON/CSV exports you own forever.</p>
          </div>
          <div class="sc-bento-card" data-reveal>
            <span class="sc-bento-ico" aria-hidden="true">📱</span>
            <h3>Tablet Split-Screen &amp; Pad Snap</h3>
            <p>Write math or T-accounts by hand on Xiaomi Pad or iPad and snap handwritten steps straight to Adamlite for line-by-line checking.</p>
          </div>
          <div class="sc-bento-card" data-reveal>
            <span class="sc-bento-ico" aria-hidden="true">🎓</span>
            <h3>Norwegian ECTS GPA Calculator</h3>
            <p>Model A–E grades across your entire bachelor or master degree with exact 7.5 ECTS weighting. <a href="./gpa-calculator.html">Open calculator →</a></p>
          </div>
        </div>
      </section>

      <!-- FAQ -->
      <section class="sc-section" aria-labelledby="faq-title" data-reveal>
        <div class="sc-sec-head">
          <span class="sc-story-tag">Questions Answered</span>
          <h2 id="faq-title">Frequently asked questions</h2>
        </div>
        <div class="seo-faq-list">
{faqs_html}
        </div>
      </section>

      <!-- BOTTOM CTA -->
      <section class="sc-cta-banner" data-reveal>
        <h2>Ready to upgrade your next study block?</h2>
        <p>Start practicing in 3 seconds with zero signup wall — or sign in with Google, Microsoft, or GitHub to sync across devices and join the leaderboard.</p>
        <div class="sc-hero-actions" style="margin-bottom:0">
          <a class="sc-btn-primary" href="./" data-enter-workspace>Open Study-OS Workspace →</a>
          <a class="sc-btn-ghost" href="https://github.com/shadjosef/study-os" target="_blank" rel="noopener">View Source on GitHub ↗</a>
        </div>
      </section>
    </main>

    <footer class="seo-foot">
      <div class="seo-foot-links">
        <a href="./">Workspace</a>
        <a href="./bi-oslo.html">BI Oslo</a>
        <a href="./norsk.html" lang="nb">Norsk</a>
        <a href="./universities.html">Universities</a>
        <a href="./wiseflow-practice.html">WISEflow</a>
        <a href="./gpa-calculator.html">GPA Calculator</a>
        <a href="./bi-canvas-timeedit-sync.html">Canvas Sync</a>
        <a href="./notes.html">Notes</a>
        <a href="./compare.html">Compare</a>
        <a href="./privacy.html">Privacy</a>
        <a href="./terms.html">Terms</a>
      </div>
      <p class="muted" style="margin:8px 0 0;font-size:12.5px">Study-OS · Independent open-source university study workspace built in Oslo (MIT License).</p>
    </footer>
  </div>

  <script defer src="{showcase_js}"></script>
</body>
</html>
"""
    (out_dir / "welcome.html").write_text(html, encoding="utf-8")
    return page_url
