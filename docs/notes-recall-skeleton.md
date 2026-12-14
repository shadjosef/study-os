# Notes Tab: Number-Anchored Recall Skeleton & Dual-Pane Notes Guide

> **Canonical Feature Reference for AI Agents, Product Demos, Walkthrough Videos & Developers.**
> Scoped strictly to the **`Notes` tab (`#view-references`)** — intentionally absent from `Home`, `Exams`, and `Runner`.

---

## 1. Purpose & Learning Science

**Number-Anchored Recall Skeleton** transforms any Study-OS Reference Sheet into a **collapsed-by-default active-recall framework tree** paired side-by-side with the live Reference Notes.

- **Why it works (Cued Free Recall):** Instead of passively re-reading walls of text (which creates an illusion of mastery), each collapsed row shows **only** the structural count badge (e.g. `3`, `4`, `3+4`, `1+3+4`) and framework title (e.g. *Fiedler's Contingency Model*, *Four-Tier Risk Pyramid*, *ACID Transaction Properties*). The student recites all $N$ items from memory first, then expands to check the exact items, inspect the **Exam Trap**, and self-grade `✓ Nailed` or `↻ Retry`.
- **Interleaving:** `Shuffle` mixes frameworks across chapters so retrieval does not rely on chapter-order cues.
- **Telemetry-Driven Weak Focus:** Automatically highlights sections where the student has open revisits or `< 75%` accuracy in `boot.analytics.topicMatrix[courseId]`.

---

## 2. Architecture & File Map

| File | Responsibility |
|---|---|
| `app/public/js/ref-skeleton.js` | UMD module (`window.StudyRefSkeleton` / CommonJS). Holds curated packs (`CURATED_SKELETONS`), the strict deterministic Markdown extractor (`extractFrameworksFromMarkdown`), strict JSON import validator (`parseAndValidateFrameworkImport`), anti-hallucination AI prompt generator (`buildStrictExtractionPrompt`), and interactive Notes controller (`createController`). |
| `app/public/ref-skeleton.css` | Dedicated stylesheet using Study-OS theme variables (`--bg`, `--panel`, `--panel-alt`, `--ink`, `--muted`, `--line`, `--accent`, `--good`, `--warn`). Handles wide default Notes (`1760px`), Dual-Pane Split layout (`1920px`), sticky `.ref-reader-bar` topbar clearance + curtain mask, draggable `.rsk-split-divider`, KaTeX/table overflow safety, and Spotlight single-cursor highlight styling. |
| `app/public/js/app.js` | Wires `#ref-skeleton-btn`, `#ref-reader-stage`, `#rsk-split-divider`, `#ref-split-notes-col`, `#rsk-split-notes-bar`, and `getWeakSectionsForCourse()` inside `renderReferencesHub` across all three sheet origins (built-in, private local sheets, and Community sheets). Auto-collapses/restores Notes sidebars on Dual Split toggle and cleans up `body.has-skeleton-split` when navigating away from `Notes`. |
| `app/public/js/render.js` | `jumpToHeading(headingStr, smooth, scrollOverride)` accepts an optional 3rd parameter `scrollOverride` (`#ref-split-notes-scroll`) so Dual-Pane jumps hydrate chapters `0..cIdx+1`, scroll **only** the right-hand Notes pane without disturbing the window or left Skeleton scroll, and trigger the `.rsk-heading-flash` highlight pulse. |
| `app/public/index.html` | Loads `./ref-skeleton.css` after `./styles.css` and `./js/ref-skeleton.js` (deferred) next to `./js/ref-sources.js`. |
| `tools/build_public_site.py` | Minifies `ref-skeleton.css` (`_CSS_MINIFY_TARGETS`) and serves `js/ref-skeleton.js` via Stale-While-Revalidate (`sw_swr_only_js`) so offline SW precache stays lean. |
| `tests/node/ref_skeleton.test.mjs` | Unit tests verifying curated `EXC 3460` heading parity (`62/62` verbatim TOC matches), anti-hallucination prose/code rejection, fast extraction across all 17 bundled sheets, JSON import validation, and Notes-only wiring. |

---

## 3. Three-Tier Anti-Hallucination Provenance Model

Study-OS **never invents fake numbered counts from ordinary narrative prose**. Every sheet resolves cleanly into one of three transparent tiers:

1. **Tier 1 — `Curated · Verified` (`mode: 'curated'`):**
   - Hand-verified against BI lectures, textbooks, and async cases, with every card's `heading` verified verbatim against the sheet's TOC for pixel-accurate `Notes` sync.
   - Currently ships **`EXC 3460 — Organizational Behavior and Leadership`** (**62 frameworks** across Lessons 1–14, `exc3460-obsidian/exc3460 - organizational behavior and leadership.md`).
   - **Adding a new curated course:** Add an entry under `CURATED_SKELETONS[normalizedDocKey]` in `app/public/js/ref-skeleton.js` and add a verbatim TOC-heading parity assertion in `tests/node/ref_skeleton.test.mjs`.
2. **Tier 2 — `Auto-Extracted from Notes` (`mode: 'auto'`):**
   - Runs deterministically in `< 5ms` on any other built-in, Community, or Private sheet's Markdown via `extractFrameworksFromMarkdown()`.
   - Strictly extracts **only** three verifiable structures:
     - **Explicit contiguous ordered lists** (`1. ... 2. ... N.` with `2 <= N <= 10`, skipping links/syllabus dumps).
     - **Named concept/model Markdown tables** (`2 <= rows <= 9`, skipping indices, schedules, numeric/currency example rows).
     - **Count-matched or strictly bold-term bulleted frameworks** under headings containing framework nouns (`types`, `stages`, `pillars`, `principles`, `properties`, `articles`, etc.).
   - Strips fenced code blocks, skips administrative/practice/worked-example sections, and pulls nearby `> [!warning]` / `> [!danger]` callouts as authentic `Exam Trap` notes.
3. **Tier 3 — Honest Empty State & Custom Builder (`mode: 'empty'` / `'custom_only'`):**
   - When a note has zero explicit frameworks (e.g., practice packs or narrative essays), displays an honest notice (`No Verified Numbered Frameworks Yet`) explaining nothing was invented.
   - Provides **`+ Add`** inline composer AND **`AI Import`**:
     - **Step 1 (`Copy Strict Anti-Hallucination Prompt`):** Copies a prompt pre-filled with the active course code, title, and headings enforcing zero prose fabrication.
     - **Step 2 (`Verify & Import`):** Parses raw or fenced JSON, strictly rejects malformed or `< 2`-item cards, and persists verified custom frameworks per sheet in `localStorage`.

### LocalStorage Keys
- `study-os-ref-skeleton-state-v1` — per-sheet `{ [frameworkId]: 'nailed' | 'retry' }` mastery marks.
- `study-os-ref-skeleton-custom-v1` — per-sheet user-added / JSON-imported custom frameworks.
- `study-os-ref-skeleton-split-pref-v1` — desktop Dual-Pane Split on/off preference (`'1'` default ON at `>= 1120px`, `'0'` solo mode).
- `study-os-ref-skeleton-split-ratio-v1` — dragged Left/Right pane percentage (`28`–`66`, default `42`).

---

## 4. Core UX Invariants (Do Not Break!)

1. **Collapsed by Default:** Every framework starts collapsed (`activeOpenId = ''`). Never reveal items until explicitly opened.
2. **Single-Accordion Auto-Collapse:** At most **1 framework** is expanded at a time. Opening a new framework auto-collapses the previous one. Marking **`✓ Nailed`** or **`↻ Retry`** marks the card **and auto-collapses it** so the next row glides straight into place.
3. **Zero Redundant Row Clutter:**
   - Collapsed rows show **only**: `[Count]`, `Title`, `[Section Pill]`, status icon (`✓`/`↻`), and `+`/`−`. No per-row `Notes →` buttons, no dead `Viewing` pills, no bottom `Collapse` buttons.
   - Expanded cards place **`✓ Nailed`** and **`↻ Retry`** right-aligned directly underneath the **`+`/`−`** expand toggle (Fitts's Law — minimal vertical drop, zero horizontal mouse sweep).
4. **Unified Spotlight / Linear Single-Cursor Highlight:**
   - Strictly **one** row is highlighted (`.is-kbd-focus`) at any moment. Native CSS `:hover` on cards is intentionally disabled.
   - Pressing navigation keys enters keyboard mode (`kbdNavActive = true`), completely ignoring a stationary mouse cursor. Moving the mouse `> 4px` transfers that exact single highlight smoothly to the hovered card.
5. **Dual-Pane Split Workspace (Desktop `>= 1120px`):**
   - Reuses Study-OS's Runner Split architecture: two elevated sticky-height cards separated by a **draggable `.rsk-split-divider`** (double-click resets to `42% / 58%`).
   - Expanding any framework in Split Mode **automatically syncs & scrolls** the right-hand Notes pane to that framework's exact heading (with `.rsk-heading-flash` pulse and overflow-safe `.katex-display` / `table` scrolling).
   - Entering Split Mode auto-collapses the left `Notes` file tree and right `Outline` sidebar to reclaim up to `1920px` width, restoring the user's exact sidebar states on exit.
   - On mobile/narrow viewports (`< 1120px`), gracefully falls back to single-pane Skeleton + full-width `Notes ↗` jump with `0px` horizontal overflow.
6. **Wide Default Notes & Sticky Topbar Clearance:**
   - Default `Notes` tab container expands to `min(1760px, calc(100vw - 72px))` on desktop.
   - `.ref-reader-bar` sticks cleanly at `top: calc(var(--notes-header-height, 64px) + 12px)` with a `::before` backdrop curtain so scrolled content never merges behind the floating Liquid Glass `.topbar`.

---

## 5. Complete Keyboard Shortcuts (Active Inside Recall Skeleton)

All shortcuts automatically disable while typing in `<input>`, `<textarea>`, `<select>`, `contentEditable`, or whenever any `<dialog open>` modal is visible.

| Key(s) | Action | Notes |
|---|---|---|
| `↓` · `S` · `J` | Highlight **next** row (stays collapsed — no spoilers) | Works with arrows, left-hand **WASD**, or Vim `J/K` |
| `↑` · `W` · `K` | Highlight **previous** row (stays collapsed) | Seamless one-handed left-hand loop with `1`/`2` |
| `→` · `D` | **Expand** highlighted row & auto-sync right Notes | Idempotent open (never accidentally collapses) |
| `←` · `A` · `Esc` | **Collapse** open row (keeps row highlighted) | Clean blind reset |
| `Enter` · `Space` | **Toggle** expand / collapse on highlighted row | Syncs right Notes when opening |
| `1` | Mark **`✓ Nailed`** → collapse → highlight next row | Next row stays collapsed for true blind recall |
| `2` | Mark **`↻ Retry`** → collapse → highlight next row | Queues card into the `Retry` filter |
| `N` | Toggle **Dual-Pane Split Notes** on / off | Desktop `>= 1120px` only |
| `⌘F` · `Ctrl+F` · `/` | Full-text **Search across collapsed items, traps & titles** | Intercepts native find (which cannot see inside collapsed frameworks). Press `↓`/`↑` to pick a match, `Enter` to reveal + sync right Notes + `<mark>` highlight matches, `Esc` to clear. Press `⌘F` twice for native browser find. |

---

## 6. Video, Visual & Spotlight Tour Demo Script Cues

When generating promotional videos, feature visuals, or Spotlight Tour steps showcasing **Notes → Recall Skeleton**, highlight this exact 4-beat flow (15–20 seconds total):

1. **Beat 1 — 1-Click Transform:** Start in `Notes` on `EXC 3460` (wide 1760px layout) → click **`Skeleton 62`** in the sticky reader bar → workspace cleanly expands into the **Dual-Pane Split View** (collapsed Skeleton Tree left, full Notes right).
2. **Beat 2 — Zero-Spoiler Keyboard Recall:** Tap `↓` / `S` twice (show the single Spotlight highlight gliding across collapsed rows without peeking), recite in head, then tap `Enter` / `D` → row expands revealing numbered items + amber **Exam Trap**, while the **right Notes pane auto-scrolls and flashes** directly to the matching section + diagram.
3. **Beat 3 — Frictionless Grading Loop:** Tap `1` (`✓ Nailed`) or `2` (`↻ Retry`) → card turns green/amber, progress bar advances, card auto-collapses, and the highlight advances cleanly to the next collapsed framework. Briefly drag the center divider handle to showcase smooth resizing.
4. **Beat 4 — Anti-Hallucination Trust:** Switch to another course (`EXC 3420` or `EBA 3520`) showing `Auto-Extracted from Notes`, or a sparse sheet showing the honest empty state + `AI Import` strict verification prompt.
