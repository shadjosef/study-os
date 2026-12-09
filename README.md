<div align="center">

<br/>

<a href="https://studyos.no/">
  <img src="docs/screenshots/brand-icon.png" alt="Study-OS" width="116" height="116" />
</a>

<h1>Study-OS</h1>

<p>
  <strong>The university study workbench; an open-source, local-first workspace for verified exams, course notes, timetables, and Canvas sync.</strong><br/>
  Practice past exam problems beside comprehensive reference sheets, fill interactive accounting worksheets with instant feedback, pace against AI-Par timers, and sync Canvas &amp; TimeEdit in one click.<br/>
  Web · macOS · Windows · Linux · Chrome Extension · VS Code
</p>

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-147d64?style=flat-square&labelColor=334155" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/built%20with-Rust%2FWASM%20%C2%B7%20Zero--dep%20JS%20%C2%B7%20Python-147d64?style=flat-square&labelColor=334155" alt="Built with Rust/WASM, zero-dep JS & Python" /><br/>
  <img src="https://img.shields.io/badge/runs%20on-Web%20%C2%B7%20macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-147d64?style=flat-square&labelColor=334155" alt="Runs on Web, macOS, Windows, Linux" />
  <img src="https://img.shields.io/badge/tests-235%20passing-0f5f4c?style=flat-square&labelColor=334155" alt="235 automated tests passing" /><br/>
  <img src="https://img.shields.io/badge/local--first-EU%20GDPR-0f5f4c?style=flat-square&labelColor=334155" alt="Local-first EU GDPR" />
  <a href="https://github.com/shadjosef/study-os/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/shadjosef/study-os/ci.yml?style=flat-square&label=CI&labelColor=334155" alt="Study-OS CI" /></a>
  <a href="https://github.com/shadjosef/study-os/actions/workflows/pages.yml"><img src="https://img.shields.io/github/actions/workflow/status/shadjosef/study-os/pages.yml?style=flat-square&label=Pages&labelColor=334155" alt="Deploy Static Hub" /></a>
</p>

<p>
  <a href="https://studyos.no/"><img src="https://img.shields.io/badge/OPEN%20STUDYOS.NO-147d64?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Open Study-OS on studyos.no" /></a>
  <a href="https://github.com/shadjosef/study-os/releases/latest"><img src="https://img.shields.io/github/v/release/shadjosef/study-os?style=for-the-badge&label=DOWNLOAD%20DESKTOP&color=334155&labelColor=1e293b" alt="Download Latest Study-OS Desktop Edition" /></a>
</p>

<p>
  <a href="https://studyos.no/"><strong>Open Study-OS</strong></a> ·
  <a href="https://studyos.no/welcome.html"><strong>Interactive Tour</strong></a> ·
  <a href="https://studyos.no/notes.html">Course Notes</a> ·
  <a href="https://studyos.no/bi-canvas-timeedit-sync.html">Chrome Extension</a> ·
  <a href="docs/DESKTOP_TELEMETRY.md">Desktop Edition</a> ·
  <a href="https://studyos.no/universities.html">21 Universities</a> ·
  <a href="https://studyos.no/norsk.html">Norsk</a>
</p>

<br/>

<a href="https://studyos.no/welcome.html">
  <img src="app/public/og-image.png" alt="Study-OS — Built with Rust. Engineered for exam speed: 1,776+ practice questions, 9 courses, 10 sheets, 120Hz Rust Pad, and Liquid Glass mobile" width="900" />
</a>

<p><sub>Study-OS on desktop &amp; mobile — 1,776+ real university exam questions, sub-millisecond Rust ⌘K search, 120Hz tablet ink studio, Liquid Glass 5-tab mobile dock, and 1-click Canvas + WISEflow sync.</sub></p>

</div>

> [!NOTE]
> **Built with Rust & WebAssembly in Oslo for university exam season.** Study-OS is free, ad-free, and open source (`MIT`). Works out of the box with **1,776+ curated BI Norwegian Business School exercises across 9 courses** (including Spring 2027 `EBA 1180` & `EBA 2904`), `<1ms` Rust `⌘K` search (`39 KB`), **120Hz Rust Pad Ink Studio** (`49 KB`) with Solo Math & Phone AI Companion, and connects to **all 21 Norwegian universities & colleges** (BI, NTNU, UiO, NHH, UiB, UiA, OsloMet, UiS, UiT, USN, NMBU, HVL, Kristiania, Nord, INN, HiØ, MF, VID, AHO, NIH, KHiO) plus any `*.instructure.com` Canvas school.

<p align="center">
  <a href="#walkthrough">Walkthrough</a> ·
  <a href="#verified-exercises--interactive-worksheets">Verified Exercises</a> ·
  <a href="#comprehensive-reference-sheets">Reference Sheets</a> ·
  <a href="#adaptive-schedule--calendar-sync">Schedule &amp; Calendar</a> ·
  <a href="#metrics-telemetry--opt-in-desktop-control">Metrics &amp; Desktop</a> ·
  <a href="#leaderboard-study-pods--1v1-duels">Leaderboard</a> ·
  <a href="#1-click-canvas-timeedit--ed-sync">Canvas Sync</a> ·
  <a href="#vs-code-companion-ai-tutor--mcp">VS Code &amp; MCP</a> ·
  <a href="#how-its-built">How it's built</a> ·
  <a href="#get-started">Get started</a>
</p>

---

## Walkthrough

<p align="center">
  <a href="https://studyos.no/">
    <img src="docs/screenshots/study-os-demo.gif" alt="Live interactive walkthrough of Study-OS — verified exercises, live timer vs AI Par, accounting fill-in-the-slots grading, comprehensive reference sheets, TimeEdit calendar schedule, and leaderboard" width="880" />
  </a>
</p>
<p align="center"><sub>Live recording: scrolling verified past-exam exercises, racing the AI-Par timer, filling &amp; grading accounting slots, opening context-matched reference sheets, inspecting the TimeEdit-synced schedule, and browsing the live leaderboard.</sub></p>

---

## Verified Exercises & Interactive Worksheets

<p align="center">
  <img src="docs/screenshots/exercises-verified-light.png" alt="Study-OS verified exercises table showing Exam Priority, Tutoring, Book, and AI sources with DLPFC difficulty and AI-Par horizons" width="880" />
</p>
<p align="center"><sub>Verified question bank with source provenance (Past Exams, Tutoring, Book Exercises, AI Practice), difficulty tiers, and Learn/Exam AI-Par pacing targets.</sub></p>

- **1,776+ curated exercises across 9 subjects** (Economics, Accounting & Finance, OB & Leadership, Python, Mathematics I & II / Spring `EBA 1180`, Statistics & Monte Carlo `EBA 2904`, Databases `EBA 3420`, and AI Ethics `EBA 3520`). Filter by source (`Real BI Tasks Only`, `Past Exams`, `Exercises & Tutoring`, `Book Exercises`, `AI Practice`), topic, worksheet format, or cognitive difficulty (`High / Med / Low DLPFC`).
- **Rust + WebAssembly instant feel.** Sub-millisecond `⌘K` full-text search via `studyos_search.wasm` (`39 KB`), **120Hz Live Pad Studio** (`/snap.html?solo=1`) powered by `pad_ink_engine.wasm` (`49 KB`) with Solo Pad Math Mode, Cloudflare Durable Objects (`PadRoomDO`) PC mirroring & Phone AI Vision, and local `PdfCraft WASM` up to `260 MB` per PDF.
- **Fill-in-the-slot accounting worksheets.** Enter numeric answers directly into structured multi-part statements and get instant right/wrong grading, exact expected values, exam pitfalls, and worked solutions.
- **Live counting timer vs. AI Par.** Every question runs a live pace bar comparing your elapsed time against the calibrated `Adamlite Par` horizon (`Beat-AI` accuracy-gated mastery + FSRS-5 spaced repetition).
- **Light and dark themes, both designed to be easy on the eyes for long sessions.**

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/home-light.png" alt="Study-OS Home Hub in crisp Light Mode with course completion progress bars and next exam countdown" /><br/>
      <sub>Course Hub in light mode with live mastery bars and exam countdowns</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/workspace-dark.png" alt="Study-OS 3-Pane Workspace in Dark Mode showing Economics KaTeX reference notes beside the exam task and answer pane" /><br/>
      <sub>3-pane workspace in dark mode with KaTeX notes open beside the task</sub>
    </td>
  </tr>
</table>

---

## Comprehensive Reference Sheets

<p align="center">
  <img src="docs/screenshots/notes-reference-light.png" alt="Study-OS Course Reference Notes Hub showing 3-column chapter outline, syllabus coverage, and structured worked examples" width="880" />
</p>
<p align="center"><sub>Course-aligned semester reference sheets with chapter outline, formula finder, worked flagship problems, and instant search.</sub></p>

- **Auto-matched `Needed` notes inside the runner.** While solving any problem, open the left reference rail (`O`) to jump straight to the exact chapter sections, balance-sheet layouts, and KaTeX derivations required for that question.
- **Full semester coverage, fast to scan.** Organized by lecture sequence with worked examples, diagrams, and companion audit tables — readable standalone on the web or offline as a PWA.
- **Private inline PDF reader.** Powered by a client-side PdfCraft WASM viewer and IndexedDB vault (up to 260 MB) so your own textbooks, slides, and synced Canvas PDFs open right inside the workspace without ever touching a server.

---

## Adaptive Schedule & Calendar Sync

<p align="center">
  <img src="docs/screenshots/schedule-calendar-light.png" alt="Study-OS Schedule Studio with TimeEdit synced classes, work-hour slider, Canvas deadlines, and circadian study queue" width="880" />
</p>
<p align="center"><sub>Schedule Studio with live TimeEdit lecture sync, weekly paid-work adjustment, Canvas assignment deadlines, and circadian dlPFC study blocks.</sub></p>

- **Calendar-integrated study planning.** Sync lectures automatically from **TimeEdit / TP** (`.ics`) alongside **Canvas** assignment deadlines, and export your planned study blocks back to `.ics`.
- **Circadian `High / Med / Low-dlPFC` slotting.** Set your wake-up time (with 8h sleep protected) and weekly paid work hours (`0–45h/wk`); Study-OS schedules heavy analytical blocks in peak morning focus and lighter recall in the evening.
- **Early completion & Study Debt rollover.** Finish upcoming blocks ahead of schedule (`Done early ✓`), or let missed blocks roll transparently into a visible **Study Debt** stack until cleared.

---

## Metrics, Telemetry & Opt-In Desktop Control

<p align="center">
  <img src="docs/screenshots/metrics-telemetry-light.png" alt="Study-OS Metrics and Telemetry dashboard showing reconciled Oslo focus efficiency, UPI score, AI-Par pace, data sources strip, and SHA-256 JSON/CSV export" width="880" />
</p>
<p align="center"><sub>Institutional-grade Oslo telemetry with reconciled focus efficiency, 12-week consistency heatmap, FSRS-5 14-day review forecast, peak Oslo hour profile, and verifiable SHA-256 JSON &amp; CSV exports.</sub></p>

- **Full-visibility analytics & data ownership.** Track active study hours vs. screen drift, UPI score, Pace vs. AI Par, 12-week Oslo consistency heatmap, FSRS-5 retention & 14-day due load, and peak study hours — with 1-click **SHA-256 Telemetry JSON** and **RFC-4180 CSV** exports.
- **Opt-In Open-Source Desktop Edition (`app/desktop_tracker.py`).** Want OS-level app telemetry across VS Code, Excel, Obsidian, and PDFs plus an opt-in **Focus Shield**? Run locally on `127.0.0.1:8765` (off by default, AST-verified zero network imports, zero keylogging/screenshots, 1-click Pause/Incognito, live `sourceSha256` verification, and SLSA-attested GitHub Releases with `SHA256SUMS.txt`). See [`docs/DESKTOP_TELEMETRY.md`](docs/DESKTOP_TELEMETRY.md).

---

## Leaderboard, Study Pods & 1v1 Duels

<p align="center">
  <img src="docs/screenshots/leaderboard-light.png" alt="Study-OS Community Chess-style Leaderboard showing GM/IM/FM titles, live working status, school badges, and accuracy" width="880" />
</p>
<p align="center"><sub>Chess-style public leaderboard with GM / IM / FM titles, live study presence, university &amp; major badges, and timed break rooms.</sub></p>

- **Chess-style progression (`GM / IM / FM / CM`), Live `Active` Sort & Mobile Cards.** Earn titles from verified study hours, completed questions, and accuracy — sort live by `Overall`, `Hours`, `Accuracy`, `Active` (with exact "Active 2m ago" presence), or `ELO` on desktop or inside our **Liquid Glass 5-tab mobile dock** (`Home · Exams · Notes · Community · More`).
- **1v1 Async 24h Duels, Live Duels & Unified Side Chat.** Play your 6 randomized calculations right now and let a classmate beat your ghost run within 24 hours for real Elo across 36 procedural templates (Maths, Accounting, Economics & Mixed BI) — or share filtered question playlists directly into the right-docked **Adamlite | Chat** drawer.

---

## 1-Click Canvas, TimeEdit & Ed Sync

<p align="center">
  <img src="canvas-sync-extension/store-assets/screenshot-1280x800.png" alt="Study-OS Sync v1.8.0 Chrome Extension — 1-click multi-tab sync for Canvas LMS, Studentweb, BI Portal, WISEflow/Inspera, TimeEdit/TP and Ed Discussion" width="880" />
</p>
<p align="center"><sub><a href="https://chromewebstore.google.com/detail/study-os-sync/fmicoggjnplakkankhdjfdebbclohmih"><strong>Study-OS Sync on Chrome Web Store (v1.8.0 · Manifest V3)</strong></a> pulls courses, deadlines, timetables, exam-day logistics (WISEflow/Inspera/Studentweb), and private inline PDFs from your signed-in tabs with zero password or cookie export.</sub></p>

- **Install from Chrome Web Store & click Connect extension.** Works across all 21 Norwegian universities & colleges (Canvas LMS, Studentweb, BI Portal, WISEflow/Inspera, TimeEdit/TP) and any `*.instructure.com` Canvas instance (with optional 6-char manual fallback), quietly refreshing when you open a signed-in school tab.
- **Privacy by architecture.** Extension reads run strictly inside your active signed-in browser tab; copyrighted course PDFs stay locally in IndexedDB and never upload to Study-OS servers.

<details>
<summary><strong>Watch the 10-second pairing &amp; auto-sync walkthrough</strong></summary>
<p align="center">
  <img src="canvas-sync-extension/store-assets/study-os-sync-demo.gif" alt="Study-OS Sync 1-click Canvas, TimeEdit/TP and Ed Discussion walkthrough" width="740" />
</p>
</details>

---

## VS Code Companion, AI Tutor & MCP

- **VS Code / Antigravity / Cursor Companion (`v0.3.1`):** 1-click deep-link from coding exercises (`EBA 3400`) into exam-format `.ipynb` notebooks with automatic CSV dataset symlinks, top-of-cell per-subpart AI-Par CodeLens timers, and 1-click completion sync back to Study-OS.
- **Adamlite AI Tutor & Tailored Pre-Exam Briefings:** Docked inside the runner (`T`) with full task and reference-sheet awareness, plus personalized 24h pre-exam gap reports, full-mark blueprints, and 1-click "Drill My Gaps" launches.
- **Local MCP Server (`tools/study_os_mcp.py`):** Register via stdio (`uv run --script /path/to/Study-OS/tools/study_os_mcp.py`) to let AI clients search subjects/questions, read notes, inspect telemetry, preview/apply adaptive schedules, and generate shareable [study sets](docs/study-sets-mcp.md).

---

## How it's built

Zero frontend build step and zero runtime npm dependencies — pure ES modules, CSS custom properties, Python 3.9+ stdlib, and an EU edge sync layer running near `$0/mo`.

```mermaid
flowchart LR
  subgraph Client["Student Browser (Zero-Dependency Local-First PWA)"]
    SPA["Study-OS SPA\n3-Pane Runner · FSRS-5 · KaTeX · PdfCraft WASM"]
    IDB["IndexedDB Vault\nPrivate PDFs up to 260 MB"]
    EXT["Study-OS Sync v1.8.0\nChrome Web Store MV3"]
  end

  subgraph Campus["Signed-In University Portals (Same-Origin Only)"]
    CANVAS["Canvas LMS + Studentweb + WISEflow/Inspera\n(21 NO Unis & *.instructure.com)"]
    TT["TimeEdit & TP\n(.ics Timetables)"]
    ED["Ed Discussion"]
  end

  subgraph Edge["Static Hosting & EU Edge Backend"]
    GHP["GitHub Pages\nStatic SPA + SEO/GEO Mirrors + llms-full.txt"]
    CFW["Cloudflare Workers + D1 (EU)\nAuth · Cloud Sync · Leaderboard · Study Pods · AI"]
  end

  subgraph DevTools["IDE & Agent Integrations"]
    VSC["VS Code / Antigravity Companion v0.3.1\n(.ipynb Deep-Link + CodeLens Par HUD)"]
    MCP["Python MCP Server\n(tools/study_os_mcp.py)"]
  end

  EXT -->|"Same-origin read (zero cookies exported)"| Campus
  EXT -->|"Local-only PDF bytes"| IDB
  EXT -->|"One-click connected metadata sync"| CFW
  GHP --> SPA
  SPA <-->|"Cloud sync & real-time rooms"| CFW
  SPA <-->|"vscode:// & ?ide_complete=1"| VSC
  SPA <-->|"Local API (127.0.0.1:8765)"| MCP
```

---

## Get started

**Web & Auto-Updating Desktop App (recommended, zero install):** Open **[studyos.no](https://studyos.no/)** — works immediately without signing up, and installs as a native macOS, Windows, or Linux Desktop PWA (or Safari *File → Add to Dock*) that stays up to date automatically on every deploy.

### Desktop Setup

Run the optional open-source local companion on `127.0.0.1:8765` for OS-level app telemetry, Focus Shield, local Obsidian/Canvas folders, and MCP tooling — **100% Python 3.9+ stdlib with zero pip packages required on macOS, Windows, or Linux** (Windows includes a built-in `Europe/Oslo` DST fallback in `app/tz.py`, so `pip install tzdata` is no longer required):

```bash
git clone https://github.com/shadjosef/study-os.git
cd study-os
python3 app/server.py --open
```

Or download a SHA-256 verifiable archive from [GitHub Releases](https://github.com/shadjosef/study-os/releases/latest):
- **macOS:** `Study-OS-Desktop-macOS.zip` — open `Study OS.app` or `OPEN_STUDY_OS.command` (unsigned open-source app: right-click → **Open** on first run).
- **Windows:** `Study-OS-Desktop-Windows.zip` — double-click `OPEN_STUDY_OS.cmd` (click **More info → Run anyway** if SmartScreen prompts; no `pip install tzdata` needed).
- **Linux:** `Study-OS-Desktop-Linux.zip` — run `./OPEN_STUDY_OS.sh`.
- **Zero-Rebuild Live Bridge:** Keep using live **[studyos.no](https://studyos.no/)** or your installed PWA and click **Connect Local Companion (`127.0.0.1:8765`)** in **Metrics** to control Focus Shield and OS telemetry without ever updating or rebuilding the local companion.

*(See [Canvas Browser Sync](docs/canvas-browser-sync.md) and [`community/README.md`](community/README.md) for extension and backend details.)*

**Build, test, audit & CLI tools:**

```bash
node --test tests/core.test.mjs tests/analytics.test.mjs tests/metrics-reconcile.test.mjs tests/worker/security.test.mjs  # 75 zero-dep core, telemetry & edge-security tests
python3 -m unittest discover -s tests/python -v # 36 stdlib backend, desktop tracker, turnkey fallback, HTTP security & FSRS parity tests
python3 tools/cli.py rebuild-catalog            # Validate schemas, assets & refresh catalog
python3 tools/cli.py status                     # Print live UPI & course telemetry JSON
python3 tools/build_public_site.py --out dist   # Build static website bundle + PWA precache
python3 tools/seo_audit.py --dir dist           # Audit all 23 sitemap URLs, .md mirrors & llms-full.txt
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full system design, [`docs/DESKTOP_TELEMETRY.md`](docs/DESKTOP_TELEMETRY.md) for the verifiable local desktop tracker specification, [`CONTRIBUTING.md`](CONTRIBUTING.md) for local development & PR checks, and [`SECURITY.md`](SECURITY.md) for the local-first IndexedDB vault privacy model, WebAuthn/EU D1 architecture, and vulnerability reporting policy.

<details>
<summary><strong>Encrypted Member Library &amp; GitHub Pages Self-Hosting</strong></summary>

- **Member library:** Paste a shared access string on the website to decrypt local question banks and linked source excerpts in-browser (**Remember on this browser** stores a non-extractable key; **Lock full library** clears it). Build or rotate keys with `tools/build_member_library.py` (Python + `cryptography`, keeping key files outside Git) and publish `study-os-members.zip` to a GitHub prerelease referenced by `site-pack/member-archive.json`.
- **Self-hosting:** Run `python3 tools/build_public_site.py --sync-pack --cname yourdomain.me` and push to `main` — `.github/workflows/pages.yml` deploys automatically after `.github/workflows/ci.yml` passes Python `-Werror`, 35 Python backend/desktop tests, JS syntax, `tsc` JSDoc checks, 75 Node unit & edge-security tests, VSIX/MV3 validation, SEO/GEO audit, and 8-gate headless Chromium E2E tests (including A11y, CLS, mobile overflow & PWA Service Worker checks).

</details>
