# Study-OS Browser Sync Extension (v1.9.0 · Canvas · WISEflow/Inspera · TimeEdit/TP · Ed · AI Vault)

One lightweight in-house Chrome extension (`v1.9.0`, Manifest V3) syncs your **Canvas LMS** courses & personal deadlines across all 21 Norwegian universities and any `*.instructure.com` campus, **WISEflow / Inspera** exam details, **Studentweb / BI Portal**, **TimeEdit / TP** timetables, and **Ed Discussion** directly to your **studyos.no** account — plus optional mirroring to your local desktop **Study-OS-Vault** folder — with zero password or cookie export and zero local Python server required for cloud sync.

## Install once (30 seconds)
[Add Study-OS Sync from the Chrome Web Store](https://chromewebstore.google.com/detail/study-os-sync/fmicoggjnplakkankhdjfdebbclohmih). You can pin it to your Chrome toolbar for easy access.

## Connect your account

Sign in at [studyos.no](https://studyos.no/), open **Sync Canvas**, and click **Connect extension**.
For older versions, use **Use a pairing code** and paste the code into the extension popup.
You can also enter a desktop connection code from `http://127.0.0.1:8765/canvas-connect.html` in the popup.

## One-click recurring sync
Click the **Study-OS Sync** icon while on any of these signed-in tabs:
- **BI Canvas (`https://canvas.bi.no`):** Syncs your active courses, module/syllabus topic headings, and personal assignment deadlines.
  - **Default-public deduplicated Community Courses:** By default, course codes, titles, and copyright-safe module headings are added/merged directly into the **Community Courses** catalog on `studyos.no` (deduplicated by course code — when another student refreshes the same course, it contributes to the existing course without creating duplicates). Uncheck *"Share course catalog to Community"* in the popup anytime to keep your courses private.
  - **Personal & copyright safety:** Your personal assignment deadlines stay private to your own account, and copyrighted course PDFs/books are **never** uploaded to public servers.
- **BI TimeEdit (`https://cloud.timeedit.net`):** Open your schedule view in TimeEdit and click **Study-OS Sync** — your timetable automatically syncs to **Schedule** on both desktop and phone so Study-OS plans study blocks around your real lectures, work hours, and sleep.
- **Ed Discussion (`https://eu.edstem.org` / `https://edstem.org`):** Links your active Ed Discussion courses directly onto matching Community courses by course code (no duplicate courses, no private posts uploaded).
