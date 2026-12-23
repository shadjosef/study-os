<p align="center">
  <a href="https://studyos.no/">
    <img src="docs/screenshots/brand-icon.png" alt="Study-OS" width="112" height="112" />
  </a>
</p>

<h1 align="center">Study-OS</h1>

<p align="center">
  <b>Your university semester, minus the tab chaos.</b><br/>
  Sync Canvas once. Connect structured course notes, active-recall skeletons, exam practice, and deadlines — and scale the shared course workspace across your entire university.
</p>

<p align="center">
  <a href="https://studyos.no/"><img src="https://img.shields.io/badge/Open-studyos.no-0e7c64?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Open studyos.no" /></a>
  <a href="https://chromewebstore.google.com/detail/study-os-sync/fmicoggjnplakkankhdjfdebbclohmih"><img src="https://img.shields.io/badge/Chrome%20Sync-v1.9.2-1e293b?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Study-OS Sync v1.9.2 Chrome Extension" /></a>
  <a href="https://github.com/shadjosef/study-os/releases/latest"><img src="https://img.shields.io/github/v/release/shadjosef/study-os?style=for-the-badge&label=Desktop&color=334155&labelColor=1e293b" alt="Latest Desktop Release" /></a>
  <a href="https://github.com/shadjosef/study-os/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/shadjosef/study-os/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI" alt="Study-OS CI" /></a>
</p>
<p align="center">
  <img src="https://img.shields.io/badge/21%20NO%20Unis%20%2B-*.instructure.com-0e7c64?style=flat-square&labelColor=334155" alt="21 Norwegian Universities and any Instructure Canvas campus" />
  <img src="https://img.shields.io/badge/stack-Rust%2FWASM%20%C2%B7%20Zero--dep%20JS%20%C2%B7%20Python-0e7c64?style=flat-square&labelColor=334155" alt="Rust/WASM, zero-dependency JS, and Python stdlib" />
  <img src="https://img.shields.io/badge/privacy-Local--First%20EU%20GDPR-0f5f4c?style=flat-square&labelColor=334155" alt="Local-First EU GDPR" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0f5f4c?style=flat-square&labelColor=334155" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="https://studyos.no/"><strong>Open studyos.no</strong></a> ·
  <a href="https://studyos.no/welcome.html">Interactive Tour</a> ·
  <a href="#how-it-connects">How it connects</a> ·
  <a href="#how-it-scales-with-every-canvas-sync">How it scales</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="https://studyos.no/universities.html">21 Universities</a> ·
  <a href="https://studyos.no/norsk.html">Norsk</a>
</p>

<p align="center">
  <a href="https://studyos.no/">
    <img src="docs/screenshots/hero-connected-workspace.webp" alt="Study-OS 3-pane connected workspace showing auto-matched Reference Notes and Figure diagram open beside an active exam task with Target pace bar" width="100%" />
  </a>
</p>
<p align="center"><sub><b>Study-OS Workspace</b> · Auto-matched Reference Notes &amp; diagrams docked beside the active exam question (press <code>O</code>), with live target pace and instant verified checking.</sub></p>

<details>
<summary><b>Table of contents</b></summary>

- [Why Study-OS](#why-study-os)
- [How it connects](#how-it-connects)
- [How it scales with every Canvas Sync](#how-it-scales-with-every-canvas-sync)
- [Quick start](#quick-start)
- [Engineering & benchmarks](#engineering--benchmarks)

</details>

---

## Why Study-OS

**21 Norwegian universities + any `*.instructure.com` campus · `<1 ms` Rust `⌘K` search · 120Hz tablet ink · `0` runtime npm deps · `0 NOK` (`MIT`)**

<table>
  <tr>
    <td width="33%" valign="top">
      <b>Scales with Canvas Sync</b><br/>
      Every student who syncs Canvas builds the shared course graph, syllabus topics, exam formats, and deduplicated reference sheets for their school.
    </td>
    <td width="33%" valign="top">
      <b>One connected study loop</b><br/>
      Move seamlessly from Home → Notes &amp; Recall Skeleton → chapter-matched tasks → Split Notes (<code>O</code>) → Mastery &amp; Schedule without tab chaos.
    </td>
    <td width="33%" valign="top">
      <b>Rust + WASM native feel</b><br/>
      Sub-millisecond <code>⌘K</code> search (<code>39 KB</code> WASM), 120Hz stylus ink (<code>49 KB</code> WASM), and client-side <code>260 MB</code> PDF reading with zero npm runtime bloat.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <b>Local-first privacy</b><br/>
      Copyrighted Canvas PDFs stay in browser IndexedDB (<code>0</code> bytes uploaded). Extension reads run strictly inside signed-in tabs with zero password export.
    </td>
    <td width="33%" valign="top">
      <b>Exam-day rigor</b><br/>
      Timed WISEflow <code>FLOWmulti</code> worksheets (<code>±2%</code> numeric grading), blind exam mode, post-exam SHA-256 receipt grading, and FSRS-5 spaced repetition.
    </td>
    <td width="33%" valign="top">
      <b>Open &amp; auditable</b><br/>
      MIT licensed, <code>412</code> unit tests + Chromium E2E, EU-jurisdiction Cloudflare D1, and an optional zero-pip Python local companion (<code>127.0.0.1:8765</code>).
    </td>
  </tr>
</table>

---

## How it connects

University tools usually scatter your semester across Canvas, PDFs, notes apps, timetables, and quiz sites. Study-OS links them into **one four-step loop** so you always know where you are and what comes next:

```text
1. Home (Courses & Sync) ──▶ 2. Notes & Recall Skeleton ──▶ 3. Matching Practice + Split Notes (O) ──▶ 4. Summary & Adaptive Schedule
```

<p align="center">
  <a href="https://studyos.no/">
    <img src="docs/screenshots/study-os-flow.webp" alt="Animated walkthrough of the connected Study-OS workflow: Home -> Notes & Recall Skeleton -> Chapter-matched Practice Task with Split Reference (O) -> Run Summary & Adaptive Schedule" width="100%" />
  </a>
</p>
<p align="center"><sub><b>Full connected flow (real app capture)</b> · Home → Notes &amp; Recall Skeleton → <code>Practice L2 →</code> → Active Task + Split Notes (<code>O</code>) → Checked Solution → Run Summary &amp; Schedule.</sub></p>

<p align="center"><img src="docs/screenshots/flow-01-home.webp" alt="Study-OS Home Hub showing the 3-step connected workflow strip, Sync Canvas button, and Spring 2027 courses immediately visible above the fold" width="100%" /></p>
<p align="center"><sub><b>1. Home</b> · Clean entry point with the 3-step loop strip, 1-click <b>Sync Canvas</b>, and your active semester courses immediately visible above the fold.</sub></p>

<p align="center"><img src="docs/screenshots/flow-02-notes-skeleton.webp" alt="Study-OS Dual-Pane Notes &amp; Recall Skeleton showing Schein's Three Levels of Culture on the left auto-synced with 2.3 The Culture Iceberg on the right and a Practice L2 button" width="100%" /></p>
<p align="center"><sub><b>2. Notes &amp; Recall Skeleton</b> · Test yourself on collapsed numbered frameworks beside auto-synced diagrams, then click <b>Practice L2 →</b> to jump straight into matching tasks.</sub></p>

<p align="center"><img src="docs/screenshots/flow-03-task-split-ref.webp" alt="Study-OS Practice Task Runner with auto-matched Needed Reference Notes (2.1 Organizational Culture) open side-by-side via Notes (O)" width="100%" /></p>
<p align="center"><sub><b>3. Practice beside Notes (<code>O</code>)</b> · Every task links directly to its <code>Needed</code> reference sections, target solve pace, instant checking, and interactive accounting/math scratchpads.</sub></p>

<p align="center"><img src="docs/screenshots/flow-04-schedule.webp" alt="Study-OS Adaptive Schedule Studio showing circadian High, Med, and Low difficulty study blocks queued around lectures and paid work hours" width="100%" /></p>
<p align="center"><sub><b>4. Mastery &amp; Adaptive Schedule</b> · Finished runs feed FSRS-5 reviews, course mastery, and a circadian study queue built around your TimeEdit/TP classes and work hours.</sub></p>

<details>
<summary><b>Dark Mode &amp; additional surfaces (120Hz Pad Studio, Metrics, Community, VS Code &amp; MCP)</b></summary>

<p align="center"><img src="docs/screenshots/home-dark.webp" alt="Study-OS Home Hub in Dark Mode" width="100%" /></p>
<p align="center"><sub><b>Dark Mode</b> · Full light and dark themes across Home, Notes, Split Runner, Schedule, and Metrics, plus a 1-click <b>Calm Essentials</b> layout preset in Settings.</sub></p>

- **120Hz Rust Pad Ink Studio (`/snap.html?solo=1`):** `49 KB` WebAssembly spline stylus engine (`pad_ink_engine.wasm`) with live PC mirroring (`PadRoomDO`), Solo Math mode, and phone photo capture.
- **Metrics & Verifiable Exports:** Reconciled Oslo study hours, 12-week consistency heatmap, FSRS-5 14-day review forecast, HK-dir DBH grade distributions, and 1-click SHA-256 JSON / RFC-4180 CSV exports.
- **Community & 1v1 Duels:** Public leaderboard (`GM / IM / FM`), timed study pods, unified side chat, and 24-hour async Elo duels.
- **VS Code Companion (`v0.3.1`) & Local MCP Server (`tools/study_os_mcp.py`):** Deep-link coding tasks straight into `.ipynb` notebooks with per-cell pace HUDs, or query notes/schedules from AI coding agents over local stdio MCP.

</details>

---

## How it scales with every Canvas Sync

A static question bank only helps one class. Study-OS is built so **coverage compounds automatically with every student who connects Canvas** via **[Study-OS Sync v1.9.2](https://chromewebstore.google.com/detail/study-os-sync/fmicoggjnplakkankhdjfdebbclohmih)** (Chrome MV3):

<p align="center">
  <img src="docs/screenshots/canvas-scaling-flywheel.webp" alt="Study-OS Canvas Sync Network Effect diagram showing how Student #1 creates the canonical course graph, Student #3 auto-verifies it in SQL, and Students #2 to 1,000 get $0 deduplicated reference sheets and ~20ms SHA-256 WISEflow receipt grading while PDFs and timetables stay strictly private" width="100%" />
</p>
<p align="center"><sub><b>Canvas Sync Flywheel &amp; Privacy Boundary</b> · Copyrighted PDFs and personal schedules never leave your device/profile; copyright-safe course structure compounds across your university.</sub></p>

| Cohort Stage | What unlocks automatically in EU Cloudflare D1 |
| :--- | :--- |
| **Student #1 syncs Canvas** | Creates the canonical course (`NTNU-TDT4100`, `UIA-BE111`, `EXC3420`, etc.) with semantic-deduped syllabus topics, parsed exam format, and allowlisted official university exam/syllabus URLs. Live **BI Talis / Sikt Leganto Pensum** reading lists & **HK-dir DBH** grade stats connect immediately. |
| **Student #3 syncs same course** | SQL auto-verifies the course (`contributor_count >= 3 → verified = 1`), merges newly discovered topics/exam links without duplicating rows, and tracks newly unlocked Canvas modules & syllabus drift via `course_artifacts`. |
| **Every Classmate (`#2 → 1,000`)** | Instant `matchedCommunityAssets` handoff on sync: once any student generates a **Community Reference Sheet** (`course_key` PK), every classmate gets it instantaneously at `$0` LLM cost; multi-semester structural **Exam Blueprints** calibrate study focus, and **post-exam WISEflow MCQ keys** cache as one-way SHA-256 hashes (`~20 ms` grading even on shuffled papers). |

*(Built-in BI Oslo starter courses serve as the flagship reference implementation demonstrating full past-exam, worksheet, and Recall Skeleton depth — Canvas Sync extends the workspace across all 21 Norwegian universities and any `*.instructure.com` campus.)*

<details>
<summary><b>Strict privacy split: What stays private vs. what compounds for your school</b></summary>

| Stays Strictly Private (Your Browser / Profile) | Compounds Across Your University (EU D1) |
| :--- | :--- |
| **Copyrighted Canvas PDFs & slides** — fetched directly in-browser to local IndexedDB (`260 MB`/file) or optional local Desktop Vault; `0` bytes uploaded | **Deduplicated course catalog** (`community_courses`) — course codes, cleaned titles, merged syllabus topic headings & allowlisted official university URLs |
| **Personal deadlines, TimeEdit/TP `.ics` timetables & Ed threads** — stored strictly per `profile_id` | **Zero-duplicate Reference Sheets** (`community_reference_sheets`) — synthesized once per `course_key` from syllabus topics & structural blueprints |
| **Exam rooms, seats & candidate numbers** — WISEflow/Inspera/Studentweb logistics stay private to your account | **One-way SHA-256 WISEflow receipt hashes** (`mcq_grade_keys`) — zero raw exam prompts or answers persisted |
| **School login & session cookies** — extension reads only inside your already-signed-in tabs; zero passwords or cookies exported | **Official Pensum, DBH grades & anonymous cohort feedback** — edge-cached official university data, `k ≥ 5` anonymous grade stats & `k ≥ 3` difficulty/workload ratings |

</details>

---

## Quick start

### 1. Web & Auto-Updating Desktop PWA *(Recommended · Zero Install)*
1. Open **[studyos.no](https://studyos.no/)** — works immediately with no sign-up wall, and installs as a macOS/Windows/Linux PWA that auto-updates on every deploy.
2. Install **[Study-OS Sync v1.9.2](https://chromewebstore.google.com/detail/study-os-sync/fmicoggjnplakkankhdjfdebbclohmih)** (Chrome Web Store · Manifest V3) and click **Sync Canvas** while signed in to your university's Canvas, TimeEdit/TP, WISEflow/Inspera, or Ed tab.

### 2. Optional Local Desktop Companion *(Python 3.9+ stdlib · Zero `pip` dependencies)*
Run locally on `127.0.0.1:8765` if you want OS-level app telemetry across VS Code/Excel/Obsidian, opt-in Focus Shield, local Obsidian/Canvas folder sync, or the local MCP server:

```bash
git clone https://github.com/shadjosef/study-os.git
cd study-os
python3 app/server.py --open
```

<details>
<summary><b>Prebuilt Desktop archives (macOS 15+, Windows, Linux), Live Bridge &amp; Self-Hosting</b></summary>

Download SHA-256 verifiable archives from [GitHub Releases](https://github.com/shadjosef/study-os/releases/latest):
- **macOS (`Study-OS-Desktop-macOS.zip`):** Open `Study OS.app` or `OPEN_STUDY_OS.command`. Because prebuilt releases are unsigned open-source archives, on **macOS 15+ (Sequoia/Tahoe)** clear quarantine via `xattr -dr com.apple.quarantine "Study OS.app"` (or `xattr -dr com.apple.quarantine .` inside the unzipped folder if launching `OPEN_STUDY_OS.command`), allow once in **System Settings → Privacy & Security → Open Anyway**, or run directly from source with `python3 app/server.py --open`.
- **Windows (`Study-OS-Desktop-Windows.zip`):** Double-click `OPEN_STUDY_OS.cmd` (click **More info → Run anyway** if SmartScreen prompts; built-in `app/tz.py` Oslo DST fallback means zero `pip install tzdata` needed).
- **Linux (`Study-OS-Desktop-Linux.zip`):** Run `./OPEN_STUDY_OS.sh`.
- **Zero-Rebuild Live Bridge:** Keep using live **[studyos.no](https://studyos.no/)** and click **Connect Local Companion (`127.0.0.1:8765`)** inside **Metrics** to pair Focus Shield and OS telemetry without manually updating local web assets. See [`docs/DESKTOP_TELEMETRY.md`](docs/DESKTOP_TELEMETRY.md).
- **Self-hosting on GitHub Pages:** Run `python3 tools/build_public_site.py --sync-pack --cname yourdomain.me` and push to `main`. `.github/workflows/pages.yml` automatically builds, runs the 44-URL SEO/GEO audit, and deploys.

</details>

---

## Engineering & benchmarks

Zero frontend build step and zero runtime npm dependencies — pure ES modules, CSS custom properties, Rust/WASM hot paths, Python 3.9+ stdlib, and an EU Cloudflare Worker + D1 sync layer running near `$0/mo`.

| Subsystem | Verified Footprint & Behavior |
| :--- | :--- |
| **`⌘K` Search Engine (`search-wasm/`)** | `39 KB` Rust/WASM trigram index (`studyos_search.wasm`) · `< 1 ms` local query |
| **120Hz Pad Ink Engine (`pad-ink-wasm/`)** | `49 KB` Rust/WASM pressure-spline engine (`pad_ink_engine.wasm`) + `PadRoomDO` sync |
| **Frontend Runtime Dependencies** | `0` runtime npm dependencies · vanilla ES modules + UMD core (`app/public/js/core/`) |
| **Private Local PDF Reader** | Lazy Rust `PdfCraft WASM` + IndexedDB vault up to `260 MB`/file · `0` bytes uploaded |
| **Cached WISEflow Receipt Grading** | `~20 ms` / `$0` D1 hash-cache hits for classmates `#2..N` via one-way SHA-256 keys |
| **Static SEO & Core Web Vitals** | `13.4 KB` `seo.css` · `CLS < 0.01` · `0 px` mobile `390×844` overflow · `44` audited URLs |
| **Automated Verification** | `412` unit tests (`326` Node + `86` Python) · `tsc` JSDoc checks · `2` Chromium E2E suites |

```mermaid
flowchart LR
  subgraph Client["Student Browser (Local-First PWA · 0 npm deps)"]
    SPA["Study-OS SPA\nHome · Notes/Skeleton · Split Runner · FSRS-5 · Rust WASM"]
    IDB["IndexedDB Vault\nPrivate PDFs up to 260 MB"]
    EXT["Study-OS Sync v1.9.2\nChrome Web Store MV3"]
  end

  subgraph Campus["Signed-In University Portals (Same-Origin Only)"]
    CANVAS["Canvas LMS · Studentweb · WISEflow / Inspera\n(21 NO Unis + *.instructure.com)"]
    TT["TimeEdit / TP (.ics) & Ed Discussion"]
  end

  subgraph Edge["Static Hosting & EU Edge Backend"]
    GHP["GitHub Pages\nStatic SPA · 44 SEO/GEO Mirrors · llms-full.txt"]
    CFW["Cloudflare Workers + D1 (EU)\nCourse Graph · Lineage · Dedup Sheets · SHA-256 Receipt Cache"]
  end

  subgraph Local["Optional Local Companion & IDE Tools"]
    DESK["Python Stdlib Server (127.0.0.1:8765)\nOS Telemetry · Focus Shield · MCP Server"]
    VSC["VS Code / Antigravity Companion v0.3.1"]
  end

  EXT -->|"Same-origin read (0 passwords/cookies exported)"| Campus
  EXT -->|"Local-only PDF bytes"| IDB
  EXT -->|"Copyright-safe structure & personal sync"| CFW
  GHP --> SPA
  SPA <-->|"Cloud sync & real-time rooms"| CFW
  SPA <-->|"Opt-in localhost bridge"| DESK
  SPA <-->|"vscode:// & CodeLens Par HUD"| VSC
```

<details>
<summary><b>What's inside &amp; developer verification commands</b></summary>

| Component | Path | Role |
| :--- | :--- | :--- |
| **Web SPA & Core Logic** | `app/public/` · `app/public/js/core/` | Connected Home, Notes & Recall Skeleton (`ref-skeleton.js`), Split Runner, FSRS-5, Schedule, Metrics |
| **Rust / WASM Engines** | `search-wasm/` · `pad-ink-wasm/` | `39 KB` `<1 ms` trigram search + `49 KB` 120Hz tablet ink engine |
| **Chrome Extension (`v1.9.2`)** | `canvas-sync-extension/` | Same-origin MV3 sync for Canvas, Studentweb, WISEflow/Inspera, TimeEdit/TP, Ed & local Vault |
| **EU Edge Backend** | `community/` | Cloudflare Workers + D1 (`courses`, `lineage`, `reference_sheets`, `receipt_grader`, `pensum`, `exam_format`, `grades`, `duels`) |
| **Desktop Companion & MCP** | `app/` · `tools/study_os_mcp.py` | Zero-pip Python 3.9+ server, AST-verified zero-network `desktop_tracker.py`, Obsidian bridge & stdio MCP |
| **VS Code Companion (`v0.3.1`)** | `tools/study-os-vscode/` | `.ipynb` deep-link + per-subpart AI-Par CodeLens timers |

```bash
# Run all Node & Python unit tests
node --test $(find tests -name '*.test.mjs' -type f | sort) tests/community/universal_sync_test.mjs
python3 -m unittest discover -s tests/python -v

# Build static public site, run 44-URL SEO/GEO audit & Headless Chromium E2E
python3 tools/build_public_site.py --out dist
python3 tools/seo_audit.py --dir dist
node tools/smoke_test_e2e.mjs dist
node tests/e2e/extension_mv3_test.mjs

# Refresh local catalog & print telemetry snapshot
python3 tools/cli.py rebuild-catalog
python3 tools/cli.py status
```

Further documentation: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`docs/notes-recall-skeleton.md`](docs/notes-recall-skeleton.md) · [`docs/canvas-browser-sync.md`](docs/canvas-browser-sync.md) · [`docs/DESKTOP_TELEMETRY.md`](docs/DESKTOP_TELEMETRY.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`SECURITY.md`](SECURITY.md)

</details>
