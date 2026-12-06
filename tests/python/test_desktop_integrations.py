"""Unit & HTTP tests for ActivityWatch adapter, ScreenTime SQLite reader, Desktop self-updater, and sync_desktop.py."""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import http.client
from http.server import ThreadingHTTPServer
import io
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import threading
import unittest
from zipfile import ZipFile, ZipInfo

REPO_ROOT = Path(__file__).resolve().parents[2]
APP_DIR = REPO_ROOT / "app"
TOOLS_DIR = REPO_ROOT / "tools"
for p in (str(APP_DIR), str(TOOLS_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

import desktop_integrations as di  # noqa: E402
from desktop_tracker import DesktopTracker  # noqa: E402
import server as study_server  # noqa: E402
import sync_desktop  # noqa: E402


class TestDesktopIntegrations(unittest.TestCase):
    def test_activity_watch_loopback_validation_and_probe(self) -> None:
        with self.assertRaises(ValueError):
            di.ActivityWatchAdapter("https://evil.example.com")

        now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        responses = {
            "http://127.0.0.1:5600/api/0/buckets/": {
                "aw-watcher-window_mac": {"type": "currentwindow", "last_updated": now_iso},
                "aw-watcher-afk_mac": {"type": "afkstatus", "last_updated": now_iso},
            },
            "http://127.0.0.1:5600/api/0/buckets/aw-watcher-window_mac/events?limit=1": [
                {"timestamp": now_iso, "duration": 12.0, "data": {"app": "Cursor", "title": "secret"}}
            ],
            "http://127.0.0.1:5600/api/0/buckets/aw-watcher-afk_mac/events?limit=1": [
                {"timestamp": now_iso, "duration": 5.0, "data": {"status": "not-afk"}}
            ],
        }

        def fake_fetch(url: str, timeout: float):
            if url in responses:
                return responses[url]
            if "/aw-watcher-window_mac/events?" in url:
                return [
                    {"timestamp": now_iso, "duration": 1800.0, "data": {"app": "Cursor"}},
                    {"timestamp": now_iso, "duration": 600.0, "data": {"app": "Obsidian"}},
                    {"timestamp": now_iso, "duration": 300.0, "data": {"app": "Discord"}},
                ]
            if "/aw-watcher-afk_mac/events?" in url:
                return [{"timestamp": now_iso, "duration": 420.0, "data": {"status": "afk"}}]
            raise RuntimeError(f"Unexpected URL: {url}")

        aw = di.ActivityWatchAdapter("http://127.0.0.1:5600", fetch_json_fn=fake_fetch)
        probe = aw.probe_aw_only()
        self.assertEqual(probe, ("Cursor", 0.0))

        summary = aw.get_today_summary()
        self.assertTrue(summary["available"])
        self.assertEqual(summary["probeSource"], "activitywatch")
        self.assertEqual(summary["today"]["activeSec"], 2700.0)
        self.assertEqual(summary["today"]["afkSec"], 420.0)
        self.assertEqual(summary["today"]["byCategory"]["deep_study"], 1800.0)
        self.assertEqual(summary["today"]["byCategory"]["reading_notes"], 600.0)
        self.assertEqual(summary["today"]["byCategory"]["distraction"], 300.0)
        # Ensure window titles are never leaked in summary
        self.assertNotIn("secret", json.dumps(summary))

    def test_activity_watch_offline_graceful_degradation(self) -> None:
        def fail_fetch(url: str, timeout: float):
            raise ConnectionRefusedError("offline")

        aw = di.ActivityWatchAdapter("http://127.0.0.1:5600", fetch_json_fn=fail_fetch)
        self.assertIsNone(aw.probe_aw_only())
        summary = aw.get_today_summary()
        self.assertFalse(summary["available"])

    def test_screentime_archive_readonly_reader(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            missing = di.read_screentime_archive(Path(td) / "nope.sqlite")
            self.assertFalse(missing["available"])

            db_path = Path(td) / "screentime_history.sqlite"
            conn = sqlite3.connect(db_path)
            conn.executescript(
                """
                CREATE TABLE sessions (
                    event_key TEXT PRIMARY KEY,
                    stream TEXT NOT NULL,
                    device_id TEXT NOT NULL,
                    device_model TEXT NOT NULL,
                    app_id TEXT NOT NULL,
                    domain TEXT NOT NULL,
                    start_ts INTEGER NOT NULL,
                    end_ts INTEGER NOT NULL,
                    duration_sec REAL NOT NULL,
                    local_date TEXT NOT NULL,
                    iso_week TEXT NOT NULL,
                    year INTEGER NOT NULL
                );
                CREATE TABLE sync_runs (run_ts TEXT PRIMARY KEY, rows_scanned INT, rows_inserted INT, devices_seen TEXT);
                INSERT INTO sessions VALUES
                    ('k1', '/app/usage', 'd1', 'MacBookAir', 'com.google.Chrome', '', 100, 3700, 3600.0, '2026-12-05', '2026-W49', 2026),
                    ('k2', '/app/usage', 'd1', 'MacBookAir', 'md.obsidian', '', 4000, 5800, 1800.0, '2026-12-06', '2026-W49', 2026),
                    ('k3', '/app/usage', 'd2', 'iPhone', 'com.apple.MobileSMS', '', 6000, 6900, 900.0, '2026-12-06', '2026-W49', 2026);
                INSERT INTO sync_runs VALUES ('2026-12-06T15:00:00Z', 3, 3, 'MacBookAir,iPhone');
                """
            )
            conn.commit()
            conn.close()

            res = di.read_screentime_archive(db_path)
            self.assertTrue(res["available"])
            self.assertEqual(res["totalSessions"], 3)
            self.assertAlmostEqual(res["totalHours"], 1.75, places=2)
            self.assertEqual(len(res["devices"]), 2)
            self.assertEqual(res["topApps"][0]["app"], "Google Chrome")
            self.assertEqual(res["lastSyncAt"], "2026-12-06T15:00:00Z")

    def test_semver_and_verified_desktop_zip_self_update_preserves_data(self) -> None:
        self.assertTrue(di.is_newer_version("1.4.0", "1.3.0"))
        self.assertFalse(di.is_newer_version("1.3.0", "1.3.0"))
        self.assertFalse(di.is_newer_version("1.2.9", "1.3.0"))

        with tempfile.TemporaryDirectory() as td:
            install_root = Path(td) / "Study-OS-Desktop"
            (install_root / "app").mkdir(parents=True)
            (install_root / "app" / "VERSION").write_text("1.2.0\n", encoding="utf-8")
            (install_root / "app" / "server.py").write_text("# old\n", encoding="utf-8")
            (install_root / "data" / "state").mkdir(parents=True)
            (install_root / "data" / "state" / "progress.json").write_text('{"keep":true}\n', encoding="utf-8")

            # Build valid release ZIP
            buf = io.BytesIO()
            with ZipFile(buf, "w") as zf:
                zf.writestr("Study-OS-Desktop/app/server.py", "# updated v1.3.0\n")
                zf.writestr("Study-OS-Desktop/app/VERSION", "1.3.0\n")
            zip_bytes = buf.getvalue()
            sha = hashlib.sha256(zip_bytes).hexdigest()

            # Reject bad SHA-256
            with self.assertRaises(ValueError):
                di.apply_verified_desktop_zip(install_root, zip_bytes, expected_sha256="0" * 64)

            # Apply valid SHA-256 update
            out = di.apply_verified_desktop_zip(install_root, zip_bytes, expected_sha256=sha)
            self.assertTrue(out["ok"])
            self.assertEqual(out["updatedVersion"], "1.3.0")
            self.assertTrue(out["dataPreserved"])
            self.assertEqual((install_root / "app" / "server.py").read_text(encoding="utf-8"), "# updated v1.3.0\n")
            self.assertEqual(
                (install_root / "data" / "state" / "progress.json").read_text(encoding="utf-8"),
                '{"keep":true}\n',
            )

            # Reject archive attempting to touch data/ or path traversal
            evil_buf = io.BytesIO()
            with ZipFile(evil_buf, "w") as zf:
                zf.writestr("Study-OS-Desktop/app/server.py", "# ok\n")
                zf.writestr("Study-OS-Desktop/data/state/progress.json", '{"wiped":true}\n')
            evil_bytes = evil_buf.getvalue()
            with self.assertRaises(ValueError):
                di.apply_verified_desktop_zip(
                    install_root,
                    evil_bytes,
                    expected_sha256=hashlib.sha256(evil_bytes).hexdigest(),
                )

            # Reject symlink inside ZIP
            sym_buf = io.BytesIO()
            with ZipFile(sym_buf, "w") as zf:
                zf.writestr("Study-OS-Desktop/app/server.py", "# ok\n")
                zi = ZipInfo("Study-OS-Desktop/app/evil_link")
                zi.external_attr = (0o120777 << 16)
                zf.writestr(zi, "/etc/passwd")
            sym_bytes = sym_buf.getvalue()
            with self.assertRaises(ValueError):
                di.apply_verified_desktop_zip(
                    install_root,
                    sym_bytes,
                    expected_sha256=hashlib.sha256(sym_bytes).hexdigest(),
                )

    def test_sync_desktop_preserves_user_data(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            target = Path(td) / "Study-OS-Desktop"
            (target / "data" / "state").mkdir(parents=True)
            sentinel = target / "data" / "state" / "progress.json"
            sentinel.write_text('{"my_progress":42}\n', encoding="utf-8")

            summary = sync_desktop.sync_desktop_install(REPO_ROOT, target)
            self.assertGreater(int(summary["filesSynced"]), 20)
            self.assertEqual(summary["version"], di.read_app_version())
            self.assertTrue((target / "app" / "desktop_integrations.py").is_file())
            self.assertTrue((target / "app" / "public" / "data" / "grades" / "index.json").is_file())
            self.assertEqual(sentinel.read_text(encoding="utf-8"), '{"my_progress":42}\n')

    def test_server_external_telemetry_and_update_endpoints(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            data_dir = Path(td) / "data"
            tracker = DesktopTracker(
                data_dir=data_dir,
                probe_fn=lambda: ("Code", 0.0),
                hide_fn=lambda _: True,
                auto_start=False,
            )
            srv = ThreadingHTTPServer(("127.0.0.1", 0), study_server.StudyOSHandler)
            srv.desktop_tracker = tracker  # type: ignore[attr-defined]
            srv.activity_watch = di.ActivityWatchAdapter(
                "http://127.0.0.1:5600",
                fetch_json_fn=lambda u, t: (_ for _ in ()).throw(ConnectionRefusedError("offline")),
            )  # type: ignore[attr-defined]
            srv.screentime_db_path = Path(td) / "missing.sqlite"  # type: ignore[attr-defined]
            port = srv.server_address[1]
            thread = threading.Thread(target=srv.serve_forever, daemon=True)
            thread.start()
            try:
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
                conn.request("GET", "/api/desktop/external-telemetry")
                resp = conn.getresponse()
                self.assertEqual(resp.status, 200)
                payload = json.loads(resp.read().decode("utf-8"))
                self.assertTrue(payload["ok"])
                self.assertFalse(payload["activityWatch"]["available"])
                self.assertFalse(payload["screenTimeArchive"]["available"])
                self.assertIn("accountabilityCoach", payload)
                self.assertEqual(payload["accountabilityCoach"]["verdict"], "no_data")

                # Unit check build_accountability_coach with real AW + attempts JSONL
                att_file = data_dir / "logs" / "attempts.jsonl"
                att_file.parent.mkdir(parents=True, exist_ok=True)
                now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
                att_file.write_text(
                    "\n".join([
                        json.dumps({"timestamp": now_iso, "courseId": "econ-2522", "topicId": "5", "qualityAccuracy": 0.5, "beatAi": False, "activeSec": 180}),
                        json.dumps({"timestamp": now_iso, "courseId": "econ-2522", "topicId": "5", "qualityAccuracy": 0.6, "beatAi": True, "activeSec": 150}),
                    ]) + "\n",
                    encoding="utf-8",
                )
                coach = di.build_accountability_coach(
                    aw_summary={
                        "available": True,
                        "today": {
                            "activeSec": 3600.0,
                            "byCategory": {"deep_study": 2400.0, "reading_notes": 400.0, "distraction": 900.0},
                            "topApps": [{"app": "Discord", "category": "distraction", "sec": 900.0}],
                        },
                    },
                    st_summary={"available": True, "last14Days": [{"day": "2026-12-06", "hours": 6.0}]},
                    attempts_path=att_file,
                )
                self.assertEqual(coach["todayAttempts"], 2)
                self.assertEqual(coach["todayAccuracyPct"], 55.0)
                self.assertEqual(coach["distractionMin"], 15.0)
                self.assertEqual(coach["topDistractionApp"], "Discord")
                self.assertEqual(coach["weakTopics7d"][0]["topicId"], "5")
                self.assertEqual(coach["weakTopics7d"][0]["accuracyPct"], 55.0)
                self.assertTrue(any("Discord" in a for a in coach["nextActions"]))

                # Cross-origin evil site must be blocked (403)
                conn.request("GET", "/api/desktop/external-telemetry", headers={"Origin": "https://evil.example"})
                resp2 = conn.getresponse()
                self.assertEqual(resp2.status, 403)
                resp2.read()

                # Trusted studyos.no bridge origin is allowed
                conn.request("GET", "/api/desktop/external-telemetry", headers={"Origin": "https://studyos.no"})
                resp3 = conn.getresponse()
                self.assertEqual(resp3.status, 200)
                self.assertEqual(resp3.getheader("Access-Control-Allow-Origin"), "https://studyos.no")
                resp3.read()
                conn.close()
            finally:
                srv.shutdown()
                srv.server_close()
                tracker.stop()


if __name__ == "__main__":
    unittest.main()
