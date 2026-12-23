# Chrome Web Store Listing — Study-OS Sync

> Last Updated: 2026-12-23 (v1.9.2 · Chrome Web Store ID: `fmicoggjnplakkankhdjfdebbclohmih`)

## Store Listing

**Extension Name** [REQUIRED]
Study-OS Sync

**Short Description** [REQUIRED]
One-click & auto-sync for Canvas LMS, Studentweb, BI Portal, WISEflow/Inspera, TimeEdit/TP timetables & Ed.

**Detailed Description** [REQUIRED]
<!-- NOTE: Never include a comma-separated list of university names/acronyms in the CWS Description — Chrome Web Store flags acronym lists as Keyword Spam (Yellow Argon). -->
Study-OS Sync connects your already signed-in university Canvas LMS, Studentweb, BI Student Portal, WISEflow/Inspera exam portal, TimeEdit or TP class timetable, and Ed Discussion tabs directly to your Study-OS dashboard in one click.

Key Features
• Multi-university Canvas sync: works across Norwegian universities and colleges as well as any Instructure Canvas institution, syncing your enrolled courses, module topics, and assignment deadlines.
• Studentweb & exam-portal sync: optionally imports your registered courses, official exam dates, rooms, and exam-format metadata directly from your signed-in Studentweb, WISEflow, or Inspera tabs without storing credentials.
• Timetable & discussion sync: imports class schedules from TimeEdit and Norwegian TP timetables, plus course categories and non-private Q&A posts from Ed Discussion and BI Student Portal.
• Automatic background refresh: stays up to date whenever you open your signed-in school tabs (Canvas, BI Portal, and Ed every 12 hours; timetables every 3 days), with a one-click pause toggle anytime.
• Official syllabus & exam archive links: links directly to official university course pages and past-exam portals without downloading or re-hosting copyrighted exam PDFs.
• Local in-browser PDF viewing & optional Desktop Vault Mirror: opens your Canvas lecture slides using your existing browser session so copyrighted course files never leave your device, and optionally mirrors Markdown course summaries, deadlines, and delta-synced course files directly over localhost (`127.0.0.1:8765`) to your own Study-OS Desktop folder.
• Opt-in on-device focus stats: when explicitly enabled in the popup, tracks daily Study, Distraction, and Other category totals locally without storing URLs, page titles, or browsing history.
• Optional community course catalog: you can toggle off sharing non-personal course codes and module headings anytime; your personal deadlines, events, and timetable always stay private.

How to Use It
1. Sign in at studyos.no, open Sync Canvas, and click Connect extension.
2. Open your signed-in Canvas, BI Portal, TimeEdit/TP, or Ed Discussion tab and click Sync in the extension popup.

Privacy & Security
Study-OS Sync runs strictly through your existing signed-in browser tabs and never asks for your school username, password, or Feide login. Canvas cookies and Ed Discussion session tokens are never stored or sent to Study-OS servers, course PDFs stay local on your device, and opt-in focus stats store only daily numeric totals locally.

Support
Visit https://studyos.no/welcome.html for an overview, setup guides, school requests, or bug reports.

**Category** [REQUIRED]
Productivity

**Single Purpose** [REQUIRED]
Syncs a student's signed-in university courses, assignment deadlines, class timetables, official exam rooms/logistics, Ed Discussion threads, and optional local study-focus totals into their Study-OS workspace (cloud or optional local Desktop companion).

**Primary Language** [REQUIRED]
English

---

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `icons/icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 PNG (24-bit RGB) | ✅ Ready | `store-assets/screenshot-1280x800.png` |
| Screenshot 2 (3-Pane Workspace) | 1280×800 PNG (24-bit RGB) | ✅ Ready | `store-assets/screenshot-2-workspace-1280x800.png` |
| Screenshot 3 (Home Dashboard & Exam Formats) | 1280×800 PNG (24-bit RGB) | ✅ Ready | `store-assets/screenshot-3-home-1280x800.png` |
| Screenshot 4 (Emnebase DBH Grade Explorer) | 1280×800 PNG (24-bit RGB) | ✅ Ready | `store-assets/screenshot-4-emnebase-1280x800.png` |
| Screenshot 5 (120Hz Pad Studio) | 1280×800 PNG (24-bit RGB) | ✅ Ready | `store-assets/screenshot-5-pad-studio-1280x800.png` |
| Small Promo Tile [RECOMMENDED] | 440×280 PNG (24-bit RGB) | ✅ Ready | `store-assets/promo-small-440x280.png` |
| Marquee Promo Tile [OPTIONAL] | 1400×560 PNG (24-bit RGB) | ✅ Ready | `store-assets/promo-marquee-1400x560.png` |
| Demo Animation (web/docs only, excluded from ZIP) | — | ✅ Ready | `store-assets/study-os-sync-demo.gif` |

---

## Permissions Justification

| Permission | Type | Justification |
|---|---|---|
| `scripting` | `permissions` | Runs lightweight read-only extraction inside the student's already signed-in Canvas LMS, BI Student Portal, Studentweb, WISEflow/Inspera exam portal, TimeEdit/TP timetable, and Ed Discussion tabs when syncing, so Study-OS never needs school passwords or API keys. |
| `storage` | `permissions` | Stores the Study-OS pairing token, display nickname, auto-sync preference, community-catalog opt-in, last synced timestamps, optional local daily focus category totals, cached WISEflow exam logistics handoff, and opt-in localhost Vault Mirror settings/token on-device (`chrome.storage.local` / `chrome.storage.session`). |
| `alarms` | `permissions` | Schedules reliable periodic checks when the user opts into on-device study focus category totals (30-second sampling) and clears sync-confirmation badges cleanly after background sleep. |
| `tabs` | `optional_permissions` | Requested **only** if the student explicitly turns on "On-device Focus Telemetry" in the popup; inspects only the active tab's hostname in memory to increment a local Study/Distraction/Other counter without ever saving URLs, paths, or page titles. |
| `https://canvas.bi.no/*`, `https://*.instructure.com/*`, `https://canvas.uia.no/*`, `https://mitt.uib.no/*`, `https://canvas.uio.no/*`, `https://canvas.ntnu.no/*`, `https://canvas.oslomet.no/*`, `https://canvas.nhh.no/*`, `https://canvas.uis.no/*`, `https://canvas.uit.no/*`, `https://canvas.usn.no/*`, `https://canvas.nmbu.no/*`, `https://canvas.hvl.no/*`, `https://canvas.kristiania.no/*`, `https://canvas.nord.no/*`, `https://canvas.inn.no/*`, `https://canvas.hiof.no/*`, `https://canvas.vid.no/*`, `https://canvas.mf.no/*`, `https://canvas.aho.no/*`, `https://canvas.nih.no/*`, `https://canvas.khio.no/*` | `host_permissions` | Detects open Canvas LMS tabs across all 21 Norwegian universities & colleges and Instructure Canvas schools, reads active course titles, module headings, official syllabus/exam archive links, and assignment deadlines, and fetches Canvas PDF lecture slides locally inside the browser (or to the user's opt-in localhost Study-OS Desktop Vault). |
| `https://portal.bi.no/*` | `host_permissions` | Read-only DOM extraction inside the student's already signed-in BI Student Portal tab to sync enrolled courses, official BI deadlines, campus events, and direct official links to BI's "Tidligere eksamensoppgaver" archive without ever downloading or re-hosting PDFs. |
| `https://instructure-uploads-fra.s3.eu-central-1.amazonaws.com/*`, `https://instructure-uploads-eu.s3.eu-west-1.amazonaws.com/*`, `https://instructure-uploads-eu.s3.amazonaws.com/*`, `https://instructure-uploads.s3.amazonaws.com/*` | `host_permissions` | Canvas redirects file downloads to temporary signed Instructure S3 URLs (EU Frankfurt, EU Ireland, and global buckets); allows following those redirects to return course files strictly to the student's local `studyos.no` tab or opt-in localhost Study-OS Desktop Vault without ever uploading copyrighted files to Study-OS servers. |
| `https://cloud.timeedit.net/*`, `https://tp.educloud.no/*`, `https://tp.uio.no/*` | `host_permissions` | Detects open TimeEdit or Norwegian TP timetable tabs and reads their `.ics` / iCal schedule feeds to populate the student's Study-OS class schedule. |
| `https://edstem.org/*`, `https://eu.edstem.org/*`, `https://us.edstem.org/*`, `https://au.edstem.org/*` | `host_permissions` | Detects signed-in Ed Discussion tabs and reads enrolled course titles, categories, and recent non-private course Q&A threads/replies. Any in-tab Ed session token is read strictly in memory to query Ed's own regional API and is never saved or sent to Study-OS servers. |
| `https://shadjosef-study-os.shadjosef-study-os.workers.dev/*` | `host_permissions` | Official Study-OS backend API used to exchange a one-time pairing code (via one-click Connect extension or manual 6-char fallback) and sync course metadata, deadlines, timetables, exam logistics, and Ed threads to the student's Study-OS account. |
| `http://127.0.0.1/*` | `optional_host_permissions` | Strictly optional local-only permission requested **only** if a student explicitly enables "Auto-sync local AI Vault (OneDrive / Desktop)" or connects a local Study-OS Desktop companion on `127.0.0.1:8765` to mirror Markdown course indexes, wiki pages, announcements, timetables, Ed threads, and delta-synced course files directly to their chosen local folder. |
| `https://fsweb.no/*`, `https://studentweb.uio.no/*`, `https://europe.wiseflow.net/*`, `https://*.wiseflow.net/*`, `https://*.inspera.no/*`, `https://inspera.oslomet.no/*` | `optional_host_permissions` | Requested **only** when a student clicks Sync or Pull WISEflow Exam Seats for a Studentweb, WISEflow, or Inspera exam-portal tab; performs read-only extraction of enrolled courses, official exam dates/rooms/seating, and exam-format metadata strictly inside the student's existing signed-in browser tab without storing credentials or downloading copyrighted papers. |
| `https://studyos.no/*` | `content_scripts` & `externally_connectable` | Bridges the Study-OS web app with the extension so a signed-in student can connect in one click, pull local Canvas PDFs into their browser viewer, receive synced WISEflow exam seats, and read local opt-in focus minute totals. |

---

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** Yes

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|---|---|---|---|---|
| Personally identifiable info | No | No | Only a user-chosen Study-OS display nickname is stored locally | No |
| Health info | No | No | — | No |
| Financial info | No | No | — | No |
| Authentication info | Yes (Study-OS pairing token & optional localhost Vault token) | Study-OS cloud token sent only to `shadjosef-study-os.shadjosef-study-os.workers.dev`; optional Desktop/Vault token sent only to `127.0.0.1:8765` | Authenticates sync requests to the user's own Study-OS account or local Desktop Vault. Canvas cookies, Feide credentials, and Ed tokens are never stored or transmitted to Study-OS. | No |
| Personal communications | No | No | — | No |
| Location | No | No | — | No |
| Web history | No | No | School tab detection is scoped to listed domains; opt-in focus telemetry records only numeric daily category seconds locally (zero URLs or titles stored or uploaded) | No |
| User activity | Yes (opt-in local daily category seconds only) | No (stays 100% local in-browser) | Displays daily Study vs. Distraction category balance inside the user's own Study-OS dashboard | No |
| Website content | Yes (school course metadata, deadlines, `.ics` timetable, exam rooms/seats, and non-private Ed threads) | Sent to user's Study-OS account (`shadjosef-study-os.shadjosef-study-os.workers.dev`); Canvas PDFs & optional Vault Mirror files stay strictly local on-device (`127.0.0.1:8765` / browser) | Populates courses, deadlines, module headings, exam logistics, Ed Q&A, and timetable (toggleable community catalog sharing for non-personal course metadata can be disabled in one click) | No |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

---

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
`https://studyos.no/privacy.html`

---

## Reviewer Testing Notes

```text
Study-OS Sync connects a student's already signed-in university Canvas LMS, BI Student Portal, Studentweb, WISEflow/Inspera exam portal, TimeEdit/TP timetable, and Ed Discussion tabs to their Study-OS account (https://studyos.no) or optional local Study-OS Desktop app (127.0.0.1:8765).
To verify pairing without university student credentials:
1. Open https://studyos.no, sign in (or join with a display nickname), and click "Sync Canvas".
2. Click "Connect extension" and verify that the site reports the extension is connected.
3. Optional "On-device Focus Telemetry" is OFF by default and only requests Chrome's optional `tabs` permission if the user explicitly enables the checkbox in the popup; it increments local numeric Study/Distraction/Other category totals in chrome.storage.local without ever storing URLs or page titles.
4. Optional "Auto-sync local AI Vault (OneDrive / Desktop)" is OFF by default and only requests Chrome's optional `http://127.0.0.1/*` permission if the user explicitly enables it while running Study-OS Desktop locally on port 8765.
5. Optional Studentweb, WISEflow, and Inspera host permissions are requested only when clicking Sync or "Pull WISEflow Exam Seats".
6. When syncing an open Ed Discussion tab, any in-tab session token is used strictly in memory to query Ed's own regional API (courses and recent non-private Q&A threads) and is never persisted or sent to Study-OS servers.
```

---

## Distribution

**Visibility**: Public
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]
Study-OS

**Contact Email** [REQUIRED]
*(Active monitored email configured in Chrome Web Store Developer Dashboard)*

**Support URL / Email** [RECOMMENDED]
`https://studyos.no/welcome.html#faq`

**Homepage URL** [RECOMMENDED]
`https://studyos.no/welcome.html`

> **SEO Note:** Keep the Chrome Web Store Homepage URL pointed at `https://studyos.no/welcome.html` (the high-converting product overview for new visitors), while keeping `https://studyos.no/` as the un-redirected zero-login-wall interactive workspace (never auto-redirect signed-out visitors from `/` to `/welcome.html`, since Googlebot crawls signed-out and auto-redirecting hurts `/` indexing and shared-exam conversion).

---

## Version History

| Version | Date | Changes | Status |
|---|---|---|---|
| 1.9.1 | 2026-12-13 | Added itemized added/updated file changelog drawer inside the popup + chronological `SYNC_LOG.md` inside `Study-OS-Vault/` and subtle version badge in popup footer (zero new permissions). | Ready to Submit |
| 1.9.0 | 2026-12-09 | Scoped `content_scripts` strictly to `https://studyos.no/*` so `http://127.0.0.1/*` stays genuinely optional; added opt-in localhost-only Local AI Vault Mirror (`127.0.0.1:8765/api/vault-mirror/*`) with delta PDF/Markdown sync; added 1-click "Pull WISEflow Exam Seats" auto-extraction (`*.wiseflow.net`); hardened Canvas `while(1);` JSON parsing, strict origin/S3 allowlists, bridge frame/port validation, and clean disconnect storage wipe. | Superseded |
| 1.8.0 | 2026-12-03 | Added universal Norwegian Studentweb (`fsweb.no/studentweb`, `studentweb.uio.no`) and WISEflow / Inspera (`europe.wiseflow.net`, `*.inspera.no`) portal sync via `optional_host_permissions` (zero new mandatory install permissions); dynamic popup tile switches cleanly between `BI Portal` and `Studentweb` by school. | Published |
| 1.7.7 | 2026-12-01 | Regenerated all 5 toolbar/store icons (`16`, `24`, `32`, `48`, `128`) as crisp 32-bit RGBA rounded squircles; expanded universal Canvas & telemetry coverage to all 21 Norwegian universities (including `stavanger.instructure.com` -> UiS, Nord, INN, HiØ, VID, MF, AHO, NIH, KHiO, and Frankfurt S3 PDF uploads); added legal official past-exam & syllabus link discovery in Canvas sync; polished popup with Liquid Glass styling and SVG/CSS indicators. | Superseded |
| 1.7.1 | 2026-11-24 | Fixed CWS-blocking `manifest.json` description >132 chars (177 → 124 chars); fixed `focusTelemetryEnabled` missing from `status` storage fetch so the toggle persists in popup; added MV3 `chrome.storage.session` sync locks + alarm-backed stale badge clearing; converted all `onMessage` handlers to `async/await` with `try/catch`; guarded popup checkbox rejections; added `CHROMEWEBSTORE.md` & clean ZIP packaging script (`package-extension.sh`). | Superseded |
| 1.7.0 | 2026-11-23 | Added opt-in on-device Browser Focus Categories (`alarms` + optional `tabs` permission) bridged to Study-OS dashboard. | Superseded |
| 1.6.0 | 2026-11-21 | Multi-university Norwegian Canvas support, TP timetables, front-page topic fallback, and local Canvas PDF bridge. | Submitted / In Review |
| 1.5.1 | 2026-11-20 | Initial Chrome Web Store submission. | Superseded |
