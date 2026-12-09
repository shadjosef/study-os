# Publishing **Study-OS Sync** to the Chrome Web Store

This guide summarizes the upload steps for `canvas-sync-extension/` (**v1.9.0**, Manifest V3, live Chrome Web Store ID `fmicoggjnplakkankhdjfdebbclohmih`). For the canonical, always-up-to-date copy-paste Store Listing, permission justifications, and privacy disclosures, use [`canvas-sync-extension/CHROMEWEBSTORE.md`](../canvas-sync-extension/CHROMEWEBSTORE.md).

---

## 1. Upload Package & Graphic Assets

| Asset | Exact path | Notes |
| --- | --- | --- |
| **Extension ZIP** | `https://studyos.no/downloads/study-os-sync-extension.zip` (built by `python3 tools/build_public_site.py` or `bash canvas-sync-extension/package-extension.sh`) | Manifest V3 (`v1.9.0`), `icons/` included, `store-assets/` excluded |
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

## 2. Uploading a New Version to Chrome Web Store

1. Open **https://chrome.google.com/webstore/devconsole** signed in to the Study-OS developer account.
2. Open the existing **Study-OS Sync** item (`fmicoggjnplakkankhdjfdebbclohmih`) → **Package** → **Upload new package**.
3. Upload the freshly built `study-os-sync-extension.zip` (or `study-os-sync-v1.9.0-clean.zip` from `bash canvas-sync-extension/package-extension.sh`).

---

## 3. Store Listing & Privacy Practices (Single Source of Truth)

To prevent version drift between docs and code, **all** copy-paste Chrome Web Store fields live exclusively in [`canvas-sync-extension/CHROMEWEBSTORE.md`](../canvas-sync-extension/CHROMEWEBSTORE.md):
- **Store Listing:** Name, Short Description (≤ 132 chars), keyword-spam-safe Detailed Description, Category (`Productivity`), Homepage (`https://studyos.no/welcome.html`), Support (`https://studyos.no/welcome.html#faq`), Privacy Policy (`https://studyos.no/privacy.html`).
- **Privacy Practices:** Single Purpose statement, full Permissions Justification table (all 21 Norwegian Canvas domains, BI Portal, Instructure S3 buckets, TimeEdit/TP, Ed Discussion, Study-OS Worker API, `content_scripts` on `studyos.no`, plus strictly optional `tabs`, `http://127.0.0.1/*` Local AI Vault Mirror, Studentweb, WISEflow, and Inspera), Data Use Certification, and Reviewer Testing Notes.
- **Are you using remote code?** Always select **No, I am not using remote code.** (100% bundled MV3 JavaScript; zero remote scripts or `eval`.)

---

## 5. After Approval

Once Google approves the listing (~1–3 business days):
1. Copy your published Chrome Web Store URL (`https://chromewebstore.google.com/detail/study-os-sync/<EXTENSION_ID>`).
2. Update the `Install extension` button in `app/public/js/app.js` (`openSyncBiModal`) to link straight to the Chrome Web Store page (keeping the `.zip` download as a fallback for developers).
