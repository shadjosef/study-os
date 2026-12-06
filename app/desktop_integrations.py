#!/usr/bin/env python3
"""Optional Local Desktop Integrations & Safe Self-Updater for Study-OS Desktop.

Kept strictly separate from `app/desktop_tracker.py` so `desktop_tracker.py` maintains
its verifiable zero-network-imports AST guarantee.

Capabilities (all strictly local/opt-in, stdlib-only, zero third-party packages):
  1. ActivityWatchAdapter:
     - Auto-detects a local ActivityWatch server (`http://127.0.0.1:5600/api/0/`) on loopback only.
     - Supplies fast frontmost-app + AFK idle probes to `DesktopTracker` without spawning macOS
       `osascript` processes when ActivityWatch is running; gracefully falls back to native OS probes.
     - Summarizes today's ActivityWatch app usage locally (app names + category durations only).
  2. read_screentime_archive():
     - Strictly read-only (`mode=ro`) SQLite reader for `~/Documents/ScreenTimeArchive/screentime_history.sqlite`.
     - Gracefully returns `{available: false}` when absent (Windows/Linux/users without Archiver).
  3. Desktop Release Version Check & SHA-256 Verified Safe Self-Updater:
     - Compares local `app/VERSION` against GitHub Releases (`shadjosef/study-os`).
     - Downloads ONLY official `https://github.com/shadjosef/study-os/releases/...` archives,
       verifies SHA-256 against `SHA256SUMS.txt`, rejects path traversal/symlinks, and STRICTLY
       NEVER touches or overwrites `data/`.
"""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import sys
import tempfile
import threading
import time
from typing import Any, Callable
import urllib.error
import urllib.parse
import urllib.request
from zipfile import ZipFile

from desktop_tracker import (
    CATEGORY_ORDER,
    DEFAULT_CATEGORIES,
    probe_os_activity,
    sanitize_app_name,
)
from tz import oslo_tz

OSLO_TZ = oslo_tz()
APP_DIR = Path(__file__).resolve().parent
REPO_ROOT = APP_DIR.parent
VERSION_FILE = APP_DIR / "VERSION"

DEFAULT_AW_BASE_URL = "http://127.0.0.1:5600"
DEFAULT_SCREENTIME_DB = Path.home() / "Documents" / "ScreenTimeArchive" / "screentime_history.sqlite"
GITHUB_REPO = "shadjosef/study-os"
GITHUB_LATEST_RELEASE_API = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"
TRUSTED_RELEASE_PREFIX = f"https://github.com/{GITHUB_REPO}/releases/"
TRUSTED_ASSET_HOSTS = frozenset({
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
})

_AW_TIMEOUT_SEC = 0.85
_AW_BUCKET_TTL_SEC = 60.0
_AW_OFFLINE_BACKOFF_SEC = 15.0
_UPDATE_CACHE_TTL_SEC = 1800.0

_BUNDLE_NAME_MAP: dict[str, str] = {
    "com.google.chrome": "Google Chrome",
    "com.apple.safari": "Safari",
    "company.thebrowser.browser": "Arc",
    "com.brave.browser": "Brave Browser",
    "org.mozilla.firefox": "Firefox",
    "com.microsoft.vscode": "VS Code",
    "com.todesktop.230313mzl4w4u92": "Cursor",
    "com.google.antigravity": "Antigravity",
    "com.exafunction.windsurf": "Windsurf",
    "md.obsidian": "Obsidian",
    "com.apple.preview": "Preview",
    "com.apple.terminal": "Terminal",
    "com.googlecode.iterm2": "iTerm2",
    "dev.warp.warp-stable": "Warp",
    "com.mitchellh.ghostty": "Ghostty",
    "com.microsoft.excel": "Microsoft Excel",
    "com.microsoft.word": "Microsoft Word",
    "com.microsoft.powerpoint": "Microsoft PowerPoint",
    "com.apple.iwork.numbers": "Numbers",
    "com.apple.finder": "Finder",
    "com.apple.mobilesms": "Messages",
    "com.hnc.discord": "Discord",
    "com.tinyspeck.slackmacgap": "Slack",
    "com.spotify.client": "Spotify",
    "net.whatsapp.whatsapp": "WhatsApp",
    "ru.keepcoder.telegram": "Telegram",
    "com.openai.chat": "ChatGPT",
    "com.anthropic.claudefordesktop": "Claude",
    "notion.id": "Notion",
    "net.ankiweb.dtop": "Anki",
    "com.apple.notes": "Apple Notes",
    "com.apple.ical": "Calendar",
    "com.apple.mail": "Mail",
    "com.apple.systempreferences": "System Settings",
    "com.apple.activitymonitor": "Activity Monitor",
}

_SEMVER_RE = re.compile(r"v?(\d+)\.(\d+)\.(\d+)")


def read_app_version(version_path: Path = VERSION_FILE) -> str:
    try:
        raw = version_path.read_text(encoding="utf-8").strip()
        return raw if raw else "1.3.0"
    except OSError:
        return "1.3.0"


def parse_semver(raw: str) -> tuple[int, int, int]:
    m = _SEMVER_RE.search(str(raw or ""))
    if not m:
        return (0, 0, 0)
    return (int(m.group(1)), int(m.group(2)), int(m.group(3)))


def is_newer_version(latest: str, current: str) -> bool:
    return parse_semver(latest) > parse_semver(current)


def humanize_bundle_id(app_id: str) -> str:
    raw = str(app_id or "").strip()
    if not raw:
        return "Unknown"
    low = raw.lower()
    if low in _BUNDLE_NAME_MAP:
        return _BUNDLE_NAME_MAP[low]
    if "." in raw and " " not in raw:
        tail = raw.rsplit(".", 1)[-1]
        if tail and tail.lower() not in {"app", "desktop", "client", "mac", "macos"}:
            return sanitize_app_name(tail.replace("-", " ")) or raw
    return sanitize_app_name(raw) or raw


def classify_app_category(app_name: str, categories: dict[str, list[str]] | None = None) -> str:
    cats = categories or DEFAULT_CATEGORIES
    key = sanitize_app_name(app_name).lower()
    if key.endswith((".exe", ".app")):
        key = key[:-4]
    if not key:
        return "other"
    if "study-os" in key or "study os" in key:
        return "deep_study"
    for cat in ("deep_study", "reading_notes", "browser", "distraction"):
        for item in cats.get(cat) or []:
            cand = sanitize_app_name(item).lower()
            if cand.endswith((".exe", ".app")):
                cand = cand[:-4]
            if cand and (key == cand or cand in key):
                return cat
    return "other"


def _is_loopback_http_url(url: str) -> bool:
    parsed = urllib.parse.urlsplit(url)
    return parsed.scheme == "http" and parsed.hostname in {"127.0.0.1", "localhost", "::1"}


def _parse_iso_dt(raw: Any) -> datetime | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    s = raw.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


# ---------------------------------------------------------------------------
# 1. ActivityWatch Loopback Adapter (Auto-Detected Fast Probe & Today Summary)
# ---------------------------------------------------------------------------
class ActivityWatchAdapter:
    """Fast loopback client for local ActivityWatch (`aw-server-rust` / `aw-server`)."""

    def __init__(
        self,
        base_url: str = DEFAULT_AW_BASE_URL,
        *,
        timeout_sec: float = _AW_TIMEOUT_SEC,
        fetch_json_fn: Callable[[str, float], Any] | None = None,
    ) -> None:
        clean = str(base_url or DEFAULT_AW_BASE_URL).rstrip("/")
        if not _is_loopback_http_url(clean):
            raise ValueError("ActivityWatch URL must be a local loopback http://127.0.0.1 or localhost URL.")
        self.base_url = clean
        self.timeout_sec = max(0.15, float(timeout_sec))
        self._fetch_json = fetch_json_fn or self._default_fetch_json
        self._lock = threading.RLock()
        self._buckets_checked_at = 0.0
        self._offline_until = 0.0
        self._window_bucket: str | None = None
        self._afk_bucket: str | None = None
        self._last_source: str = "unknown"

    @staticmethod
    def _default_fetch_json(url: str, timeout: float) -> Any:
        req = urllib.request.Request(
            url,
            headers={"Accept": "application/json", "User-Agent": "Study-OS-Desktop/1.3"},
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status != 200:
                raise urllib.error.HTTPError(url, resp.status, "Non-200", resp.headers, None)
            return json.loads(resp.read().decode("utf-8", errors="replace"))

    def discover_buckets(self, *, force: bool = False) -> tuple[str | None, str | None]:
        now = time.monotonic()
        with self._lock:
            if not force:
                if now < self._offline_until:
                    return None, None
                if (now - self._buckets_checked_at) < _AW_BUCKET_TTL_SEC and (self._window_bucket or self._afk_bucket):
                    return self._window_bucket, self._afk_bucket

        try:
            data = self._fetch_json(f"{self.base_url}/api/0/buckets/", self.timeout_sec)
        except Exception:
            with self._lock:
                self._window_bucket = None
                self._afk_bucket = None
                self._offline_until = time.monotonic() + _AW_OFFLINE_BACKOFF_SEC
            return None, None

        win_b: str | None = None
        afk_b: str | None = None
        if isinstance(data, dict):
            win_cands: list[tuple[str, str]] = []
            afk_cands: list[tuple[str, str]] = []
            for bid, meta in data.items():
                if not isinstance(meta, dict):
                    continue
                btype = str(meta.get("type") or "")
                client = str(meta.get("client") or "")
                updated = str(meta.get("last_updated") or meta.get("created") or "")
                if btype == "currentwindow" or bid.startswith("aw-watcher-window"):
                    win_cands.append((updated, str(bid)))
                elif btype == "afkstatus" or client == "aw-watcher-afk" or bid.startswith("aw-watcher-afk"):
                    afk_cands.append((updated, str(bid)))
            if win_cands:
                win_cands.sort(reverse=True)
                win_b = win_cands[0][1]
            if afk_cands:
                afk_cands.sort(reverse=True)
                afk_b = afk_cands[0][1]

        with self._lock:
            self._window_bucket = win_b
            self._afk_bucket = afk_b
            self._buckets_checked_at = time.monotonic()
            self._offline_until = 0.0 if (win_b or afk_b) else (time.monotonic() + _AW_OFFLINE_BACKOFF_SEC)
            return win_b, afk_b

    def probe_aw_only(self) -> tuple[str | None, float] | None:
        """Query local ActivityWatch for `(frontmost_app, idle_sec)`. Returns `None` if AW is unavailable."""
        win_b, afk_b = self.discover_buckets()
        if not win_b:
            return None
        try:
            win_url = f"{self.base_url}/api/0/buckets/{urllib.parse.quote(win_b, safe='')}/events?limit=1"
            win_events = self._fetch_json(win_url, self.timeout_sec)
        except Exception:
            with self._lock:
                self._offline_until = time.monotonic() + _AW_OFFLINE_BACKOFF_SEC
            return None

        if not isinstance(win_events, list) or not win_events:
            return None
        latest = win_events[0] if isinstance(win_events[0], dict) else {}
        app_raw = (latest.get("data") or {}).get("app") if isinstance(latest.get("data"), dict) else ""
        app_name = sanitize_app_name(app_raw)

        # Ensure the latest AW event isn't stale (> 120s old without heartbeat)
        ts = _parse_iso_dt(latest.get("timestamp"))
        dur = float(latest.get("duration") or 0.0)
        if ts is not None:
            age = (datetime.now(timezone.utc) - (ts + timedelta(seconds=max(0.0, dur)))).total_seconds()
            if age > 180.0:
                return None

        idle_sec = 0.0
        if afk_b:
            try:
                afk_url = f"{self.base_url}/api/0/buckets/{urllib.parse.quote(afk_b, safe='')}/events?limit=1"
                afk_events = self._fetch_json(afk_url, self.timeout_sec)
                if isinstance(afk_events, list) and afk_events and isinstance(afk_events[0], dict):
                    afk_ev = afk_events[0]
                    afk_status = str((afk_ev.get("data") or {}).get("status") or "").lower()
                    if afk_status == "afk":
                        idle_sec = max(60.0, float(afk_ev.get("duration") or 60.0))
            except Exception:
                pass

        with self._lock:
            self._last_source = "activitywatch"
        return (app_name or None, idle_sec)

    def probe_with_fallback(self, platform_name: str | None = None) -> tuple[str | None, float]:
        """Use ActivityWatch if live (zero `osascript` spawns), else fall back to native OS probe."""
        aw_res = self.probe_aw_only()
        if aw_res is not None:
            return aw_res
        plat = platform_name or sys.platform
        with self._lock:
            self._last_source = "osascript" if plat == "darwin" else ("windows" if plat == "win32" else "native")
        return probe_os_activity(plat)

    def get_today_summary(
        self,
        *,
        categories: dict[str, list[str]] | None = None,
        now: datetime | None = None,
    ) -> dict[str, Any]:
        """Return local ActivityWatch connectivity + today's Oslo-day app/category breakdown."""
        win_b, afk_b = self.discover_buckets()
        if not win_b:
            return {
                "available": False,
                "url": self.base_url,
                "probeSource": self._last_source,
                "windowBucket": None,
                "afkBucket": None,
                "today": None,
            }

        ref_now = (now or datetime.now(OSLO_TZ)).astimezone(OSLO_TZ)
        day_start = ref_now.replace(hour=0, minute=0, second=0, microsecond=0)
        start_q = urllib.parse.quote(day_start.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"), safe="")
        end_q = urllib.parse.quote(ref_now.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"), safe="")

        try:
            url = (
                f"{self.base_url}/api/0/buckets/{urllib.parse.quote(win_b, safe='')}/events"
                f"?start={start_q}&end={end_q}&limit=10000"
            )
            events = self._fetch_json(url, max(self.timeout_sec, 1.5))
        except Exception as exc:
            return {
                "available": False,
                "url": self.base_url,
                "probeSource": self._last_source,
                "windowBucket": win_b,
                "afkBucket": afk_b,
                "error": str(exc),
                "today": None,
            }

        by_app: dict[str, float] = defaultdict(float)
        by_cat: dict[str, float] = {k: 0.0 for k in CATEGORY_ORDER}
        active_sec = 0.0
        event_count = 0

        if isinstance(events, list):
            for ev in events:
                if not isinstance(ev, dict):
                    continue
                dur = float(ev.get("duration") or 0.0)
                if dur <= 0.0 or dur > 43200.0:
                    continue
                data = ev.get("data") if isinstance(ev.get("data"), dict) else {}
                app_name = sanitize_app_name(data.get("app") or "")
                if not app_name:
                    continue
                event_count += 1
                by_app[app_name] += dur
                cat = classify_app_category(app_name, categories)
                by_cat[cat] = by_cat.get(cat, 0.0) + dur
                active_sec += dur

        afk_sec = 0.0
        if afk_b:
            try:
                afk_url = (
                    f"{self.base_url}/api/0/buckets/{urllib.parse.quote(afk_b, safe='')}/events"
                    f"?start={start_q}&end={end_q}&limit=5000"
                )
                afk_events = self._fetch_json(afk_url, max(self.timeout_sec, 1.5))
                if isinstance(afk_events, list):
                    for ev in afk_events:
                        if not isinstance(ev, dict):
                            continue
                        data = ev.get("data") if isinstance(ev.get("data"), dict) else {}
                        if str(data.get("status") or "").lower() == "afk":
                            dur = float(ev.get("duration") or 0.0)
                            if 0 < dur <= 86400.0:
                                afk_sec += dur
            except Exception:
                pass

        top_apps = sorted(
            (
                {
                    "app": app,
                    "sec": round(sec, 1),
                    "category": classify_app_category(app, categories),
                }
                for app, sec in by_app.items()
            ),
            key=lambda x: (-x["sec"], x["app"]),
        )[:10]

        return {
            "available": True,
            "url": self.base_url,
            "probeSource": "activitywatch",
            "windowBucket": win_b,
            "afkBucket": afk_b,
            "today": {
                "day": ref_now.strftime("%Y-%m-%d"),
                "eventCount": event_count,
                "activeSec": round(active_sec, 1),
                "afkSec": round(afk_sec, 1),
                "byCategory": {k: round(by_cat.get(k, 0.0), 1) for k in CATEGORY_ORDER},
                "topApps": top_apps,
            },
        }


# ---------------------------------------------------------------------------
# 2. Read-Only macOS ScreenTime Archiver SQLite Reader
# ---------------------------------------------------------------------------
def read_screentime_archive(
    db_path: Path | None = None,
    *,
    categories: dict[str, list[str]] | None = None,
) -> dict[str, Any]:
    """Read historical usage from `~/Documents/ScreenTimeArchive/screentime_history.sqlite` strictly read-only."""
    target = Path(db_path).expanduser() if db_path is not None else DEFAULT_SCREENTIME_DB
    if not target.is_file():
        return {"available": False, "dbPath": str(target)}

    uri = f"file:{urllib.parse.quote(str(target.resolve()))}?mode=ro"
    conn: sqlite3.Connection | None = None
    try:
        conn = sqlite3.connect(uri, uri=True, timeout=2.0)
        cur = conn.cursor()

        row = cur.execute(
            """
            SELECT
                COUNT(*),
                COALESCE(SUM(duration_sec), 0.0),
                MIN(local_date),
                MAX(local_date),
                COUNT(DISTINCT local_date)
            FROM sessions
            WHERE stream = '/app/usage'
            """
        ).fetchone()
        total_sessions = int(row[0] or 0) if row else 0
        total_hours = round(float(row[1] or 0.0) / 3600.0, 2) if row else 0.0
        first_date = str(row[2] or "") if row else ""
        last_date = str(row[3] or "") if row else ""
        tracked_days = int(row[4] or 0) if row else 0

        devices = [
            {
                "device": str(r[0] or "Unknown"),
                "hours": round(float(r[1] or 0.0) / 3600.0, 2),
                "sessions": int(r[2] or 0),
                "days": int(r[3] or 0),
            }
            for r in cur.execute(
                """
                SELECT device_model, SUM(duration_sec), COUNT(*), COUNT(DISTINCT local_date)
                FROM sessions
                WHERE stream = '/app/usage'
                GROUP BY device_model
                ORDER BY SUM(duration_sec) DESC
                """
            ).fetchall()
        ]

        raw_apps = cur.execute(
            """
            SELECT app_id, SUM(duration_sec)
            FROM sessions
            WHERE stream = '/app/usage'
            GROUP BY app_id
            ORDER BY SUM(duration_sec) DESC
            LIMIT 12
            """
        ).fetchall()
        top_apps = []
        for app_id, dur in raw_apps:
            friendly = humanize_bundle_id(str(app_id or ""))
            top_apps.append({
                "app": friendly,
                "bundleId": str(app_id or ""),
                "hours": round(float(dur or 0.0) / 3600.0, 2),
                "sec": round(float(dur or 0.0), 1),
                "category": classify_app_category(friendly, categories),
            })

        daily_rows = cur.execute(
            """
            SELECT local_date, ROUND(SUM(duration_sec) / 3600.0, 2)
            FROM sessions
            WHERE stream = '/app/usage'
            GROUP BY local_date
            ORDER BY local_date DESC
            LIMIT 14
            """
        ).fetchall()
        last_14_days = [
            {"day": str(r[0]), "hours": float(r[1] or 0.0)}
            for r in reversed(daily_rows)
        ]

        last_sync = ""
        try:
            sr = cur.execute("SELECT MAX(run_ts) FROM sync_runs").fetchone()
            if sr and sr[0]:
                last_sync = str(sr[0])
        except sqlite3.Error:
            pass

        return {
            "available": True,
            "dbPath": str(target),
            "totalSessions": total_sessions,
            "totalHours": total_hours,
            "firstDate": first_date,
            "lastDate": last_date,
            "trackedDays": tracked_days,
            "lastSyncAt": last_sync,
            "devices": devices,
            "topApps": top_apps,
            "last14Days": last_14_days,
        }
    except sqlite3.Error as exc:
        return {"available": False, "dbPath": str(target), "error": str(exc)}
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


# ---------------------------------------------------------------------------
# 3. Desktop Version Check & SHA-256 Verified Safe Self-Updater
# ---------------------------------------------------------------------------
_update_cache_lock = threading.RLock()
_update_cache_at = 0.0
_update_cache_payload: dict[str, Any] | None = None


def _platform_zip_name(platform_name: str | None = None) -> str:
    plat = platform_name or sys.platform
    if plat == "darwin":
        return "Study-OS-Desktop-macOS.zip"
    if plat == "win32":
        return "Study-OS-Desktop-Windows.zip"
    return "Study-OS-Desktop-Linux.zip"


def get_update_status(
    *,
    root_dir: Path = REPO_ROOT,
    platform_name: str | None = None,
    force: bool = False,
    fetch_json_fn: Callable[[str, float], Any] | None = None,
) -> dict[str, Any]:
    """Check GitHub latest release vs local `app/VERSION` (cached 30 min, non-blocking fallback)."""
    global _update_cache_at, _update_cache_payload

    current = read_app_version(root_dir / "app" / "VERSION")
    is_git_checkout = (root_dir / ".git").exists()
    zip_name = _platform_zip_name(platform_name)

    with _update_cache_lock:
        if (
            not force
            and fetch_json_fn is None
            and _update_cache_payload is not None
            and (time.monotonic() - _update_cache_at) < _UPDATE_CACHE_TTL_SEC
            and _update_cache_payload.get("currentVersion") == current
        ):
            return dict(_update_cache_payload)

    def _fetch(url: str, timeout: float) -> Any:
        req = urllib.request.Request(
            url,
            headers={"Accept": "application/vnd.github+json", "User-Agent": f"Study-OS-Desktop/{current}"},
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))

    loader = fetch_json_fn or _fetch
    try:
        rel = loader(GITHUB_LATEST_RELEASE_API, 3.5)
    except Exception as exc:
        return {
            "ok": False,
            "currentVersion": current,
            "latestVersion": None,
            "updateAvailable": False,
            "isGitCheckout": is_git_checkout,
            "platformZip": zip_name,
            "releasesUrl": f"https://github.com/{GITHUB_REPO}/releases",
            "error": str(exc),
        }

    tag = str(rel.get("tag_name") or "").strip() if isinstance(rel, dict) else ""
    latest = tag.lstrip("v") or current
    assets = rel.get("assets") if isinstance(rel, dict) and isinstance(rel.get("assets"), list) else []
    zip_url = ""
    sums_url = ""
    for asset in assets:
        if not isinstance(asset, dict):
            continue
        aname = str(asset.get("name") or "")
        dl = str(asset.get("browser_download_url") or "")
        if aname == zip_name:
            zip_url = dl
        elif aname == "SHA256SUMS.txt":
            sums_url = dl

    result = {
        "ok": True,
        "currentVersion": current,
        "latestVersion": latest,
        "latestTag": tag or f"v{latest}",
        "updateAvailable": is_newer_version(latest, current),
        "isGitCheckout": is_git_checkout,
        "platformZip": zip_name,
        "downloadUrl": zip_url or f"{TRUSTED_RELEASE_PREFIX}latest/download/{zip_name}",
        "checksumsUrl": sums_url or f"{TRUSTED_RELEASE_PREFIX}latest/download/SHA256SUMS.txt",
        "releaseUrl": str(rel.get("html_url") or f"https://github.com/{GITHUB_REPO}/releases") if isinstance(rel, dict) else f"https://github.com/{GITHUB_REPO}/releases",
        "publishedAt": str(rel.get("published_at") or "") if isinstance(rel, dict) else "",
        "releaseName": str(rel.get("name") or tag or "") if isinstance(rel, dict) else "",
    }
    if fetch_json_fn is None:
        with _update_cache_lock:
            _update_cache_at = time.monotonic()
            _update_cache_payload = dict(result)
    return result


def parse_sha256sums(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in str(text or "").splitlines():
        parts = line.strip().split()
        if len(parts) >= 2 and re.fullmatch(r"[0-9a-fA-F]{64}", parts[0]):
            out[parts[1].lstrip("*")] = parts[0].lower()
    return out


def _validate_trusted_release_url(url: str) -> None:
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "https" or parsed.hostname not in TRUSTED_ASSET_HOSTS:
        raise ValueError("Refusing to download update from untrusted host.")
    if parsed.hostname == "github.com" and not url.startswith(TRUSTED_RELEASE_PREFIX):
        raise ValueError("Refusing to download update outside official Study-OS releases.")


def _default_download_bytes(url: str, max_bytes: int = 120_000_000) -> bytes:
    _validate_trusted_release_url(url)
    req = urllib.request.Request(url, headers={"User-Agent": "Study-OS-Desktop-Updater/1.3"})
    with urllib.request.urlopen(req, timeout=30.0) as resp:
        final_url = resp.geturl()
        _validate_trusted_release_url(final_url)
        chunks: list[bytes] = []
        total = 0
        while True:
            buf = resp.read(256 * 1024)
            if not buf:
                break
            total += len(buf)
            if total > max_bytes:
                raise ValueError("Desktop update archive exceeds maximum allowed size.")
            chunks.append(buf)
        return b"".join(chunks)


def apply_verified_desktop_zip(
    root_dir: Path,
    zip_bytes: bytes,
    *,
    expected_sha256: str,
) -> dict[str, Any]:
    """Verify SHA-256 + path safety of a Study-OS Desktop ZIP and update code in-place WITHOUT touching `data/`."""
    root = Path(root_dir).resolve()
    if (root / ".git").exists():
        raise ValueError("Running from a git repository checkout — run `git pull` or `python3 tools/sync_desktop.py` instead.")

    actual_sha = hashlib.sha256(zip_bytes).hexdigest().lower()
    if not expected_sha256 or actual_sha != expected_sha256.lower():
        raise ValueError(f"SHA-256 mismatch: expected {expected_sha256}, got {actual_sha}.")

    allowed_top_items = {
        "app",
        "tools",
        "docs",
        "examples",
        "site-pack",
        "Study OS.app",
        "OPEN_STUDY_OS.command",
        "OPEN_STUDY_OS.cmd",
        "OPEN_STUDY_OS.sh",
        "LICENSE",
        "README.md",
        "SECURITY.md",
    }

    with tempfile.TemporaryDirectory(prefix="studyos-update-") as tmp:
        tmp_path = Path(tmp)
        zfile = tmp_path / "update.zip"
        zfile.write_bytes(zip_bytes)

        extracted_files: list[tuple[Path, Path, bool]] = []
        with ZipFile(zfile) as zf:
            infos = zf.infolist()
            if not infos:
                raise ValueError("Desktop update archive is empty.")
            has_server_py = False
            for info in infos:
                if info.is_dir():
                    continue
                # Block symlinks (Unix S_IFLNK = 0o120000)
                unix_mode = (info.external_attr >> 16) & 0o170000
                if unix_mode == 0o120000:
                    raise ValueError(f"Refusing symlink in update archive: {info.filename}")
                parts = Path(info.filename).parts
                if not parts or parts[0] in ("/", "\\") or ".." in parts:
                    raise ValueError(f"Unsafe path in update archive: {info.filename}")
                # Strip standard single top folder (`Study-OS-Desktop/...`)
                rel_parts = parts[1:] if parts[0] == "Study-OS-Desktop" else parts
                if not rel_parts:
                    continue
                # Hard safety wall: NEVER touch root `data/`
                if rel_parts[0] == "data":
                    raise ValueError(f"Update archive attempted to touch user data/: {info.filename}")
                if rel_parts[0] not in allowed_top_items:
                    continue
                rel = Path(*rel_parts)
                if rel.as_posix() == "app/server.py":
                    has_server_py = True
                staged = (tmp_path / "stage" / rel).resolve()
                if not staged.is_relative_to((tmp_path / "stage").resolve()):
                    raise ValueError(f"Path escape detected: {info.filename}")
                staged.parent.mkdir(parents=True, exist_ok=True)
                staged.write_bytes(zf.read(info))
                is_exec = bool((info.external_attr >> 16) & 0o111) or rel.suffix in (".command", ".sh")
                extracted_files.append((staged, root / rel, is_exec))

            if not has_server_py:
                raise ValueError("Invalid Study-OS Desktop archive: missing app/server.py.")

        updated_count = 0
        for src, dst, is_exec in extracted_files:
            # Extra defense-in-depth: never overwrite anything under <root>/data/
            dst_resolved = dst.resolve()
            if not dst_resolved.is_relative_to(root):
                raise ValueError(f"Refusing write outside Desktop root: {dst}")
            if dst_resolved == (root / "data") or (root / "data") in dst_resolved.parents:
                raise ValueError(f"Refusing write into user data/: {dst}")
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            if is_exec and sys.platform != "win32":
                try:
                    os.chmod(dst, 0o755)
                except OSError:
                    pass
            updated_count += 1

    new_version = read_app_version(root / "app" / "VERSION")
    return {
        "ok": True,
        "updatedVersion": new_version,
        "filesUpdated": updated_count,
        "sha256": actual_sha,
        "dataPreserved": True,
        "restartRequired": True,
    }


def perform_self_update(
    root_dir: Path = REPO_ROOT,
    *,
    platform_name: str | None = None,
    fetch_json_fn: Callable[[str, float], Any] | None = None,
    download_fn: Callable[[str], bytes] | None = None,
) -> dict[str, Any]:
    """Download latest verified GitHub Desktop ZIP, verify SHA256SUMS.txt, and update in-place."""
    status = get_update_status(
        root_dir=root_dir,
        platform_name=platform_name,
        force=True,
        fetch_json_fn=fetch_json_fn,
    )
    if not status.get("ok"):
        raise ValueError(f"Could not check latest GitHub release: {status.get('error') or 'network error'}")
    if status.get("isGitCheckout"):
        raise ValueError("Running from a git repository checkout — run `git pull` or `python3 tools/sync_desktop.py` instead.")

    dl = download_fn or _default_download_bytes
    sums_raw = dl(str(status["checksumsUrl"])).decode("utf-8", errors="replace")
    sums = parse_sha256sums(sums_raw)
    zip_name = str(status["platformZip"])
    expected_sha = sums.get(zip_name)
    if not expected_sha:
        raise ValueError(f"Missing checksum entry for {zip_name} in SHA256SUMS.txt.")

    zip_bytes = dl(str(status["downloadUrl"]))
    result = apply_verified_desktop_zip(root_dir, zip_bytes, expected_sha256=expected_sha)
    result["latestVersion"] = status.get("latestVersion")
    result["releaseUrl"] = status.get("releaseUrl")
    return result


# ---------------------------------------------------------------------------
# 4. Local Focus Accountability Coach (ActivityWatch + ScreenTime + Attempts)
# ---------------------------------------------------------------------------
def build_accountability_coach(
    *,
    aw_summary: dict[str, Any] | None,
    st_summary: dict[str, Any] | None,
    attempts_path: Path | None,
    desktop_today: dict[str, Any] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Reconcile real OS screen time (AW/Desktop/ScreenTime) against actual Study-OS exam output."""
    ref_now = (now or datetime.now(OSLO_TZ)).astimezone(OSLO_TZ)
    today_key = ref_now.strftime("%Y-%m-%d")
    cutoff_7d = ref_now - timedelta(days=7)

    # 1. Pick freshest OS activity source for today (ActivityWatch > DesktopTracker)
    os_source = "none"
    active_sec = 0.0
    deep_sec = 0.0
    distraction_sec = 0.0
    top_distraction_app = ""

    aw_today = (aw_summary or {}).get("today") if isinstance(aw_summary, dict) and aw_summary.get("available") else None
    if isinstance(aw_today, dict) and float(aw_today.get("activeSec") or 0.0) > 0:
        os_source = "activitywatch"
        active_sec = float(aw_today.get("activeSec") or 0.0)
        cats = aw_today.get("byCategory") or {}
        deep_sec = float(cats.get("deep_study") or 0.0) + float(cats.get("reading_notes") or 0.0)
        distraction_sec = float(cats.get("distraction") or 0.0)
        for item in aw_today.get("topApps") or []:
            if item.get("category") == "distraction":
                top_distraction_app = str(item.get("app") or "")
                break
    elif isinstance(desktop_today, dict) and float(desktop_today.get("activeSec") or 0.0) > 0:
        os_source = "desktop_tracker"
        active_sec = float(desktop_today.get("activeSec") or 0.0)
        cats = desktop_today.get("byCategory") or {}
        deep_sec = float(cats.get("deep_study") or 0.0) + float(cats.get("reading_notes") or 0.0)
        distraction_sec = float(cats.get("distraction") or 0.0)
        for item in desktop_today.get("topApps") or []:
            if item.get("category") == "distraction":
                top_distraction_app = str(item.get("app") or "")
                break

    deep_pct = round((deep_sec / active_sec) * 100.0, 1) if active_sec > 0 else None
    distraction_min = round(distraction_sec / 60.0, 1)

    # 2. Read Study-OS attempts (today + 7-day weak topic signal)
    today_attempts = 0
    today_acc_n = 0
    today_acc_sum = 0.0
    today_beat_ai = 0
    today_study_sec = 0.0
    topic_stats: dict[str, dict[str, Any]] = {}

    if attempts_path is not None and attempts_path.is_file():
        try:
            with attempts_path.open("r", encoding="utf-8") as fh:
                for raw_line in fh:
                    line = raw_line.strip()
                    if not line:
                        continue
                    try:
                        row = json.loads(line)
                    except ValueError:
                        continue
                    if not isinstance(row, dict):
                        continue
                    ts = _parse_iso_dt(row.get("timestamp") or row.get("ts") or row.get("createdAt"))
                    if ts is None:
                        continue
                    ts_oslo = ts.astimezone(OSLO_TZ)
                    acc = row.get("qualityAccuracy")
                    if acc is None:
                        acc = row.get("accuracy")
                    acc_val = float(acc) if (isinstance(acc, (int, float)) and not isinstance(acc, bool)) else None
                    if ts_oslo.strftime("%Y-%m-%d") == today_key:
                        today_attempts += 1
                        if acc_val is not None:
                            today_acc_n += 1
                            today_acc_sum += acc_val
                        if row.get("beatAi") or row.get("beat_ai"):
                            today_beat_ai += 1
                        dur_s = float(row.get("elapsedSec") or row.get("activeSec") or row.get("durationSec") or 0.0)
                        if 0 < dur_s < 7200:
                            today_study_sec += dur_s
                    if ts_oslo >= cutoff_7d and acc_val is not None:
                        cid = str(row.get("courseId") or "")
                        tid = str(row.get("topicId") or "")
                        if cid and tid:
                            tkey = f"{cid}:{tid}"
                            st = topic_stats.setdefault(tkey, {"courseId": cid, "topicId": tid, "n": 0, "accSum": 0.0})
                            st["n"] += 1
                            st["accSum"] += acc_val
        except OSError:
            pass

    today_acc_pct = round((today_acc_sum / today_acc_n) * 100.0, 1) if today_acc_n > 0 else None
    today_beat_ai_pct = round((today_beat_ai / today_attempts) * 100.0, 1) if today_attempts > 0 else None
    today_study_min = round(today_study_sec / 60.0, 1)

    weak_topics = sorted(
        (
            {
                "courseId": v["courseId"],
                "topicId": v["topicId"],
                "attempts7d": v["n"],
                "accuracyPct": round((v["accSum"] / v["n"]) * 100.0, 1),
            }
            for v in topic_stats.values()
            if v["n"] >= 2
        ),
        key=lambda x: (x["accuracyPct"], -x["attempts7d"]),
    )[:3]

    # 3. ScreenTime 14-day daily average context
    avg_daily_hours_14d = None
    if isinstance(st_summary, dict) and st_summary.get("available"):
        days = st_summary.get("last14Days") or []
        if days:
            avg_daily_hours_14d = round(sum(float(d.get("hours") or 0.0) for d in days) / len(days), 1)

    # 4. Synthesize verdict & concrete next actions
    if os_source == "none" and today_attempts == 0:
        verdict = "no_data"
        headline = "Start a study block or enable ActivityWatch to reconcile focus hours against exam accuracy."
    elif (deep_pct is not None and deep_pct >= 65.0 and distraction_min <= 10.0) and (today_acc_pct is None or today_acc_pct >= 72.0):
        verdict = "locked_in"
        headline = f"Locked in: {deep_pct:.0f}% deep-study screen ratio with {distraction_min:.0f}m distraction leak."
    elif distraction_min >= 20.0 or (deep_pct is not None and deep_pct < 45.0):
        verdict = "leaking"
        headline = f"Focus leak detected: {distraction_min:.0f}m in distraction apps ({top_distraction_app or 'mixed'}) · {deep_pct if deep_pct is not None else 0:.0f}% deep study."
    else:
        verdict = "solid"
        headline = f"Solid pace: {deep_pct if deep_pct is not None else 0:.0f}% deep study · {today_attempts} attempts today ({today_acc_pct if today_acc_pct is not None else 0:.0f}% acc)."

    actions: list[str] = []
    if distraction_min >= 10.0 and top_distraction_app:
        actions.append(f"Arm Focus Shield on {top_distraction_app} ({distraction_min:.0f}m leak today) during your next 50m study wave.")
    if weak_topics:
        wt = weak_topics[0]
        actions.append(f"Highest-EV drill next: {wt['courseId']} Topic {wt['topicId']} ({wt['accuracyPct']:.0f}% acc across {wt['attempts7d']} attempts in 7d).")
    if today_beat_ai_pct is not None and today_beat_ai_pct < 40.0 and today_attempts >= 5:
        actions.append(f"Today's Beat-AI pace is {today_beat_ai_pct:.0f}% — switch to timed 15m sprints on familiar items to sharpen exam speed.")
    if avg_daily_hours_14d is not None:
        actions.append(f"14-day ScreenTime baseline: {avg_daily_hours_14d:.1f}h/day across archived Mac/iOS sessions.")
    if not actions:
        actions.append("Run a 50/10 timed block and keep deep-study ratio above 70%.")

    return {
        "day": today_key,
        "osSource": os_source,
        "verdict": verdict,
        "headline": headline,
        "deepFocusPct": deep_pct,
        "activeOsMin": round(active_sec / 60.0, 1),
        "deepOsMin": round(deep_sec / 60.0, 1),
        "distractionMin": distraction_min,
        "topDistractionApp": top_distraction_app or None,
        "todayAttempts": today_attempts,
        "todayAccuracyPct": today_acc_pct,
        "todayBeatAiPct": today_beat_ai_pct,
        "todayStudyMin": today_study_min,
        "avgDailyHours14d": avg_daily_hours_14d,
        "weakTopics7d": weak_topics,
        "nextActions": actions[:3],
    }
