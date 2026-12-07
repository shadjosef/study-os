# Publishing **Study-OS Sync** to the Chrome Web Store

This guide summarizes the upload steps for `canvas-sync-extension/` (**v1.8.0**, Manifest V3, live Chrome Web Store ID `fmicoggjnplakkankhdjfdebbclohmih`). For the canonical, always-up-to-date copy-paste Store Listing, permission justifications, and privacy disclosures, use [`canvas-sync-extension/CHROMEWEBSTORE.md`](../canvas-sync-extension/CHROMEWEBSTORE.md).

---

## 1. Upload Package & Graphic Assets

| Asset | Exact path | Notes |
| --- | --- | --- |
| **Extension ZIP** | `https://studyos.no/downloads/study-os-sync-extension.zip` (built by `python3 tools/build_public_site.py` or `bash canvas-sync-extension/package-extension.sh`) | Manifest V3 (`v1.8.0`), `icons/` included, `store-assets/` excluded |
| **Store Icon (128×128)** | `canvas-sync-extension/icons/icon-128.png` | Bundled in ZIP and ready for CWS Store Icon |
| **Small Promo Tile (440×280)** | `canvas-sync-extension/store-assets/promo-small-440x280.png` | 24-bit RGB PNG, no transparency |
| **Marquee Promo Tile (1400×560)** | `canvas-sync-extension/store-assets/promo-marquee-1400x560.png` | 24-bit RGB PNG, no transparency |
| **Screenshots 1–5 (1280×800)** | `canvas-sync-extension/store-assets/screenshot-*.png` | 24-bit RGB PNGs (Popup, 3-Pane Workspace, Past Exams Hub, Emnebase, 120Hz Pad Studio) |
| **Animated Demo GIF** | `canvas-sync-extension/store-assets/study-os-sync-demo.gif` | 10-second Screen-Studio zoom-in click walkthrough |

> **Tip:** To rebuild a fresh ZIP locally at any time:
> ```bash
> python3 tools/build_public_site.py --out /tmp/study-os-cws-dist
> open /tmp/study-os-cws-dist/downloads/
> ```

---

## 2. One-Time Chrome Web Store Developer Registration

1. Open **https://chrome.google.com/webstore/devconsole** signed in to the Google account that will own the extension.
2. Pay the one-time **\$5 USD** Chrome Web Store developer registration fee (if not already registered).
3. In **Account**, set a contact email (e.g. `contact@studyos.no` or your developer email) and verify it.
4. Click **+ New Item** → upload `study-os-sync-extension.zip`.

---

## 3. Store Listing Fields (Copy-Paste)

- **Name:** `Study-OS Sync`
- **Summary (132 chars max):**
  `One-click & auto-sync for Canvas LMS, Studentweb, BI Portal, WISEflow/Inspera, TimeEdit/TP timetables & Ed.`
- **Detailed Description:** Copy verbatim from [`canvas-sync-extension/CHROMEWEBSTORE.md`](../canvas-sync-extension/CHROMEWEBSTORE.md) (keeps all 21 Norwegian universities supported without tripping Chrome Web Store keyword-spam filters).
- **Category:** `Productivity`
- **Language:** `English`
- **Homepage URL:** `https://studyos.no/welcome.html`
- **Support URL:** `https://studyos.no/welcome.html#faq`
- **Privacy Policy URL:** `https://studyos.no/privacy.html`

---

## 4. Privacy Practices Tab (Copy-Paste Justifications)

### Single Purpose Description
```text
Sync the signed-in student's BI Canvas courses/deadlines, TimeEdit timetable events, and Ed Discussion course titles from open browser tabs into their paired Study-OS account on click or via an opt-in, rate-limited tab-load refresh (12h Canvas/Ed, 72h TimeEdit).
```

### Permission Justifications

- **`scripting`:**
  ```text
  Injects small collector functions into the user's already open BI Canvas, TimeEdit, or Ed Discussion tab when the user clicks "Sync" in the popup (or when the user's opt-in 12h/72h auto-sync toggle refreshes an already signed-in BI tab), reading course titles, assignment deadlines, timetable events, and Ed course categories via same-origin requests without touching cookies or credentials.
  ```
- **`storage`:**
  ```text
  Stores the user's Study-OS pairing token (issued after pasting a one-time 6-character code from studyos.no), display nickname, and public/private sharing toggle locally in chrome.storage.local.
  ```
- **Host permissions (`canvas.bi.no`, `cloud.timeedit.net`, `*.edstem.org`, `shadjosef-study-os.shadjosef-study-os.workers.dev`):**
  ```text
  Explicitly scoped to the three BI Norwegian Business School student portals (BI Canvas, TimeEdit, and Ed Discussion) so the extension can detect open tabs and run on-demand collectors only on those origins, plus the Study-OS Cloudflare Worker API endpoint where the synced course/schedule JSON payload is uploaded for the user's paired Study-OS profile. Localhost (http://127.0.0.1/*) is strictly an optional_host_permission for local desktop development.
  ```
- **Are you using remote code?**
  - Select **No, I am not using remote code.** (All JavaScript is bundled in `background.js` and `popup.js`; zero external scripts or `eval`.)

### Data Usage Disclosures
- Check **Website content** (specifically user-initiated course names, module titles, assignment due dates, timetable events, and Ed thread titles sent to Study-OS when the user clicks Sync).
- Check **Authentication information** ONLY if prompted for the Study-OS pairing token stored in `chrome.storage.local` (note: zero Canvas/BI credentials or cookies are ever collected).
- Certify all 3 Limited Use checkboxes:
  - [x] I do not sell or transfer user data to third parties, outside of the approved use cases
  - [x] I do not use or transfer user data for purposes that are unrelated to the item's single purpose
  - [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

### Reviewer Test Instructions (Distribution / Testing Notes)
```text
This extension is built for BI Norwegian Business School students who have active accounts on canvas.bi.no, cloud.timeedit.net, and edstem.org.
To verify the pairing flow without BI student credentials:
1. Open https://studyos.no, sign in (or join with a nickname), and click "Sync BI" on the home screen.
2. Click "Generate 6-character code" and paste the code into the Study-OS Sync extension popup to confirm pairing succeeds.
3. The extension does not run any background scraping; syncing only activates when the user opens one of the three BI portals and explicitly clicks the Sync button.
```

---

## 5. After Approval

Once Google approves the listing (~1–3 business days):
1. Copy your published Chrome Web Store URL (`https://chromewebstore.google.com/detail/study-os-sync/<EXTENSION_ID>`).
2. Update the `Install extension` button in `app/public/js/app.js` (`openSyncBiModal`) to link straight to the Chrome Web Store page (keeping the `.zip` download as a fallback for developers).
