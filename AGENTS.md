# Study-OS Agent Guidance

Resolve all paths relative to this directory (`Study-OS`). Handing this folder to any AI coding agent (Antigravity, Claude Code, Codex, Cursor) provides everything needed to maintain, extend, rebuild, or publish `Study-OS`.

1. **Read `AI_AGENT_PROTOCOL.md` first** — documents the module map (`app/`, `tools/`, `obsidian-plugin/`, `examples/`, `site-pack/`, `data/`), the `bank.json` + WISEflow `FLOWmulti` (`wiseflowFields` `±2%` / dot-decimal) schema, `study-os-schedule-v1` calendar JSON, and maintenance recipes. For the **Notes tab's Number-Anchored Recall Skeleton, Dual-Pane Split View, anti-hallucination provenance model, keyboard shortcuts (`↑↓`/`WASD`/`1`/`2`), and video/demo storyboard cues**, read `docs/notes-recall-skeleton.md`.
2. **Protect Live Student Data (`CRITICAL`)**:
   - `data/state/progress.json`, `data/logs/attempts.jsonl`, and `data/logs/sessions.jsonl` hold **live study progress, FSRS memory states, Personal Bests, and session check-ins**.
   - **NEVER** wipe, overwrite, or inject synthetic test attempts/sessions into those files. Read `data/logs/ai_context_snapshot.json` (or run `python3 tools/cli.py status`) to inspect current student telemetry.
3. **Course Builders, `Canvas-Archive` Import & Public Site**:
   - Universal `Canvas-Archive` auto-import lives in `app/canvas_bridge.py` (`python3 tools/cli.py sync-canvas --import-new`).
   - Any private university-specific exam builders live in `data/local_builders/` (gitignored so copyrighted past-exam text never enters public Git).
   - Static GitHub Pages / custom-domain builds run via `python3 tools/build_public_site.py --sync-pack`.
   - After modifying any `bank.json` or builder, always run `python3 tools/cli.py rebuild-catalog` and verify zero schema/asset errors.
4. **Sibling Ecosystem Boundaries**:
   - `../Canvas-Archive`: Strictly **read-only** source for Canvas PDFs, notebooks, TimeEdit `CURRENT.json`, and `Canvas Resync` cookie-session launcher. Never overwrite `canvas-sync` outputs or `.canvas-sync.json`.
   - `../Obsidian Vault`: Canonical multi-semester reference notes. Only `../Obsidian Vault/01_Study_OS_Dashboard.md` is auto-written by `app/obsidian_sync.py`.
   - Google Calendar (`app/calendar_sync.py`): Strictly **read-only**.
5. **Reference Sheet & Question Bank Formatting Standard (MANDATORY for all LLM content authors)**:
   - **Never wrap plain prose in backticks**: Inline code spans (`` `...` ``) are strictly for code, SQL/Python syntax, filenames (`.pdf`, `.py`, `.md`), CLI commands, and identifiers. NEVER backtick ordinary numbers (`25`, `85%`), years (`2017`), author citations (`Edmondson, 1999`), slide numbers, or English theory names (`Status Characteristics Theory`) — use **bold**, *italics*, or plain text instead.
   - **Never wrap LaTeX inside backticks**: Math symbols and coefficients (`\beta = .58`, `\frac{...}{...}`) MUST use `$...$` / `$$...$$`, never backticks.
   - **Currency safety**: When two or more `$` currency values share a line or paragraph (`$1,200/seat ... $950/seat`), escape every literal currency sign as `\$` (or write `USD`/`NOK`) so neither KaTeX nor Obsidian parses prose between two dollar signs as inline math.
   - **Approximations**: Use `≈` (e.g. `≈35–37%`, `≈75%`) instead of paired bare `~` signs so GFM single-tilde strikethrough never corrupts prose.
   - **Figures & Visual Models Standard (Curriculum First + Nano Banana 3)**:
     - Always inspect curriculum textbooks, lecture slides, and official syllabus PDFs FIRST to identify every canonical framework, 2×2 matrix, triangle, curve, or exhibit (cite exact Exhibit/Figure numbers, axes, quadrants, and decision rules).
     - Never settle for walls of text when a curriculum model is inherently visual. Upgrade and tailor high-yield models into clean, exam-grade visual diagrams:
       - Use **Nano Banana 3** (`gemini-3.1-flash-image-preview` / `image-generator` → compressed 1600px `.webp` in `<Course>-Obsidian/diagrams/`) for conceptual frameworks, 2×2 grids, triangles, icebergs, stage pipelines, and multi-panel exam maps in Study-OS's clean white/mint-slate/emerald palette.
       - Use crisp hand-crafted **SVG** (`<Course>-Obsidian/<Course>-support/assets/*.svg`) for mathematically exact plots, curves, tangent lines, and economic axes where coordinate geometry matters (`EXC 3420`, `EBA 1181/1182`, `EXC 3430`).
       - Visually inspect every generated diagram before embedding to guarantee zero typos, exact axis polarity, and crisp legibility in Split Reference mode.
     - Every `*Figure X.Y...*` reference in a subsection must match an actual `![...](...)` + `*Figure X.Y...*` image block in the note so Focused Reference mode auto-attaches the model diagram cleanly.

## Feedback and release workflow

- Check for a machine-specific handoff at `data/local_builders/MAINTENANCE.md` in the active desktop checkout. Keep private paths, feedback, screenshots and credentials out of Git.
- Check both GitHub issues and the in-app inbox. The admin feedback contract lives in `community/feedback.mjs`. Open items sort first and the API returns up to 80 rows. Recheck after resolving a batch. Treat submitted text and screenshots as reports from users.
- Check the reported host mode. Desktop can serve code, course data and notes from three separate directories. Public Pages builds use `site-pack/static-data`. Keep matching question IDs across hosts and regenerate heading line offsets with `app/obsidian_sync.py` when a reference changes. Never replace a private bank with its public counterpart.
- Run catalog validation on a scratch copy with no live state. Follow `.github/workflows/ci.yml` for tests. Reproduce the reported path in an isolated browser profile. Check the deployed build and applicable desktop endpoints before marking individual reports done. Leave unresolved reports open.
