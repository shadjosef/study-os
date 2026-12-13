"""Unit and HTTP integration tests for Study-OS Local AI Vault Mirror (`app/vault_mirror.py`)."""
from __future__ import annotations

from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
APP_DIR = ROOT / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

from canvas_bridge import (  # noqa: E402
    _discover_archive_courses,
    canvas_course_documents,
    inspect_canvas_archive,
    looks_like_canvas_archive,
)
import server as srv  # noqa: E402
from vault_mirror import (  # noqa: E402
    VaultMirror,
    html_to_markdown,
    is_safe_vault_path,
    sanitize_filename,
)

TEST_EXT_ORIGIN = "chrome-extension://" + ("a" * 32)


class VaultMirrorCoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.home_tmp = Path(tempfile.mkdtemp(prefix="study_os_vault_test_", dir=Path.home()))
        self.addCleanup(lambda: shutil.rmtree(self.home_tmp, ignore_errors=True))
        self.data_dir = self.home_tmp / "data"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.vault_dir = self.home_tmp / "Study-OS-Vault"
        self.vm = VaultMirror(self.data_dir, ROOT)

    def test_html_to_markdown_and_sanitization(self) -> None:
        md = html_to_markdown("<h1>Exam Info</h1><p>Read <strong>Chapter 4</strong> &amp; <a href='https://bi.no/exam'>guide</a>.</p><script>alert(1)</script>")
        self.assertIn("Exam Info", md)
        self.assertIn("**Chapter 4**", md)
        self.assertIn("[guide](https://bi.no/exam)", md)
        self.assertNotIn("alert(1)", md)

        self.assertEqual(sanitize_filename("../../evil/path:name?.pdf"), "path_name_.pdf")
        self.assertFalse(is_safe_vault_path(Path("/etc/study-vault")))
        self.assertFalse(is_safe_vault_path(Path.home()))
        self.assertFalse(is_safe_vault_path(Path.home() / ".ssh" / "vault"))
        self.assertTrue(is_safe_vault_path(self.vault_dir))

    def test_configure_pair_sync_delta_and_books_preservation(self) -> None:
        st = self.vm.configure({
            "enabled": True,
            "vaultPath": str(self.vault_dir),
            "downloadFiles": True,
            "mirrorReferenceSheets": False,
        })
        self.assertTrue(st["enabled"])
        self.assertTrue((self.vault_dir / "AGENTS.md").is_file())
        self.assertTrue((self.vault_dir / "INDEX.md").is_file())
        self.assertTrue((self.vault_dir / "vault-manifest.json").is_file())

        with self.assertRaises(PermissionError):
            self.vm.pair_extension("https://evil.example")

        paired = self.vm.pair_extension(TEST_EXT_ORIGIN)
        token = paired["token"]
        self.assertTrue(len(token) >= 32)
        self.vm.verify_extension(TEST_EXT_ORIGIN, f"Bearer {token}")
        with self.assertRaises(PermissionError):
            self.vm.verify_extension(TEST_EXT_ORIGIN, "Bearer wrongtoken0000000000000000000000000")

        sync_res = self.vm.sync_canvas_snapshot({
            "canvasOrigin": "https://canvas.bi.no",
            "school": "BI Oslo",
            "courses": [
                {
                    "id": "2537",
                    "code": "EXC 3460",
                    "name": "Organizational Behavior and Leadership - Oslo",
                    "term": "Autumn 2026",
                    "syllabusHtml": "<h2>Assessment</h2><p>4-hour written digital exam (100%).</p>",
                    "topics": ["Topic 1: Personality", "Topic 2: Motivation"],
                    "assignments": [
                        {"name": "Final Exam", "dueAt": "2026-12-14T09:00:00Z", "points": 100, "url": "https://canvas.bi.no/courses/2537/assignments/1"},
                    ],
                    "announcements": [
                        {"title": "Exam Rooms Live", "postedAt": "2026-12-09T10:00:00Z", "messageHtml": "<p>Check WISEflow for seat.</p>"},
                    ],
                    "pages": [
                        {"title": "Course Outline", "urlSlug": "course-outline", "bodyHtml": "<p>Robbins &amp; Judge 19e.</p>"},
                    ],
                    "files": [
                        {"id": "101", "name": "Lecture 1 Intro.pdf", "size": 2048, "updatedAt": "2026-11-01T10:00:00Z"},
                        {"id": "102", "name": "malware.exe", "size": 500, "updatedAt": "2026-11-01T10:00:00Z"},
                    ],
                }
            ],
        })
        self.assertEqual(sync_res["coursesWritten"], 1)
        self.assertEqual(sync_res["pagesWritten"], 1)
        # malware.exe MUST be filtered out; only Lecture 1 Intro.pdf is needed!
        self.assertEqual(len(sync_res["neededFiles"]), 1)
        self.assertEqual(sync_res["neededFiles"][0]["fileId"], "101")

        course_dir = self.vault_dir / "courses" / "EXC3460-Organizational-Behavior-and-Leadership--2537"
        self.assertTrue((course_dir / "INDEX.md").is_file())
        self.assertTrue((course_dir / "syllabus.md").is_file())
        self.assertTrue((course_dir / "deadlines.md").is_file())
        self.assertTrue((course_dir / "announcements.md").is_file())
        self.assertTrue((course_dir / "pages" / "course-outline.md").is_file())

        # Place sacred user textbook inside books/
        book_path = course_dir / "books" / "Robbins_Judge_19e.pdf"
        book_path.write_bytes(b"%PDF-1.4\nBook content\n")

        # Save the mirrored PDF (first save -> action=added, second save -> action=updated)
        saved = self.vm.save_course_file(
            course_id="2537",
            file_id="101",
            filename="Lecture 1 Intro.pdf",
            raw_bytes=b"%PDF-1.4\nLecture 1\n",
            updated_at="2026-11-01T10:00:00Z",
        )
        self.assertTrue(saved["ok"])
        self.assertEqual(saved["action"], "added")
        self.assertEqual(saved["courseCode"], "EXC3460")
        self.assertEqual(saved["filename"], "Lecture 1 Intro.pdf")
        self.assertTrue((course_dir / "files" / "101--Lecture 1 Intro.pdf").is_file())
        self.assertTrue((self.vault_dir / "SYNC_LOG.md").is_file())
        sync_log = (self.vault_dir / "SYNC_LOG.md").read_text(encoding="utf-8")
        self.assertIn("Lecture 1 Intro.pdf", sync_log)
        self.assertIn("**NEW**", sync_log)
        self.assertTrue(any(c.get("name") == "Lecture 1 Intro.pdf" for c in self.vm.status()["recentChanges"]))

        saved_upd = self.vm.save_course_file(
            course_id="2537",
            file_id="101",
            filename="Lecture 1 Intro.pdf",
            raw_bytes=b"%PDF-1.4\nLecture 1 v2\n",
            updated_at="2026-11-02T10:00:00Z",
        )
        self.assertEqual(saved_upd["action"], "updated")
        # Restore original timestamp for delta-sync test below
        self.vm.save_course_file(
            course_id="2537",
            file_id="101",
            filename="Lecture 1 Intro.pdf",
            raw_bytes=b"%PDF-1.4\nLecture 1\n",
            updated_at="2026-11-01T10:00:00Z",
        )

        # Forbidden extension rejected
        with self.assertRaises(ValueError):
            self.vm.save_course_file(
                course_id="2537",
                file_id="102",
                filename="script.sh",
                raw_bytes=b"#!/bin/sh\n",
            )

        # Second sync with same updatedAt -> 0 neededFiles (delta sync!) & book still intact
        res2 = self.vm.sync_canvas_snapshot({
            "canvasOrigin": "https://canvas.bi.no",
            "school": "BI Oslo",
            "courses": [
                {
                    "id": "2537",
                    "code": "EXC 3460",
                    "name": "Organizational Behavior and Leadership - Oslo",
                    "files": [
                        {"id": "101", "name": "Lecture 1 Intro.pdf", "size": 19, "updatedAt": "2026-11-01T10:00:00Z"},
                    ],
                }
            ],
        })
        self.assertEqual(len(res2["neededFiles"]), 0)
        self.assertTrue(book_path.is_file())
        self.assertIn("Robbins_Judge_19e.pdf", (course_dir / "INDEX.md").read_text(encoding="utf-8"))

        # Schedule, portal, and Ed Discussion mirroring
        self.vm.sync_schedule_portal("portal", {
            "examLogistics": [
                {"courseCode": "EXC 3460", "examDate": "2026-12-14", "timeRange": "09:00-13:00", "room": "B2-040", "seat": "42", "platform": "WISEflow"},
            ]
        })
        self.assertIn("B2-040", (self.vault_dir / "schedule" / "upcoming.md").read_text(encoding="utf-8"))

        ed_res = self.vm.sync_ed_threads({
            "threads": [
                {"courseCode": "EXC 3460", "title": "Will Mintzberg be tested?", "category": "Exam", "body": "<p>Checking scope.</p>", "staffAnswer": "<p>Focus on Robbins Ch 15.</p>"},
            ]
        })
        self.assertEqual(ed_res["coursesUpdated"], 1)
        self.assertIn("Robbins Ch 15", (course_dir / "ed-discussion.md").read_text(encoding="utf-8"))

        # Verify canvas_bridge natively reads Study-OS-Vault!
        self.assertTrue(looks_like_canvas_archive(self.vault_dir))
        discovered = _discover_archive_courses(self.vault_dir)
        self.assertEqual(len(discovered), 1)
        self.assertEqual(discovered[0]["canvasId"], "2537")
        pdf_docs = canvas_course_documents(self.vault_dir, "2537", tutoring=False)
        self.assertEqual([d["name"] for d in pdf_docs], ["101--Lecture 1 Intro.pdf"])
        tutor_docs = canvas_course_documents(self.vault_dir, "2537", tutoring=True)
        tutor_names = {d["name"] for d in tutor_docs}
        self.assertIn("Robbins_Judge_19e.pdf", tutor_names)
        self.assertIn("101--Lecture 1 Intro.pdf", tutor_names)
        self.assertIn("INDEX.md", tutor_names)

        inspected = inspect_canvas_archive(self.home_tmp, self.data_dir)
        self.assertTrue(inspected["connected"])
        self.assertEqual(inspected["vaultFormat"], "study-os-vault-v1")
        self.assertTrue(inspected["timetableAvailable"])
        self.assertEqual(inspected["courses"][0]["code"], "EXC 3460")

    def test_legacy_canvas_archive_migration_is_non_destructive(self) -> None:
        legacy = self.home_tmp / "Canvas-Archive"
        cdir = legacy / "Economics I--2522"
        (cdir / "Books").mkdir(parents=True)
        (cdir / "Files").mkdir(parents=True)
        (cdir / "Pages").mkdir(parents=True)
        (cdir / "Announcements").mkdir(parents=True)
        (cdir / "Syllabus").mkdir(parents=True)

        (cdir / "Books" / "CORE_Econ.pdf").write_bytes(b"%PDF-1.4\nCORE\n")
        (cdir / "Files" / "555--EXC3420_Lecture1.pdf").write_bytes(b"%PDF-1.4\nL1\n")
        (cdir / "Files" / "partial.pdf.part").write_bytes(b"incomplete")
        (cdir / "Pages" / "Welcome--ab12cd34.html").write_text("<h1>Welcome</h1><p>Supply and demand.</p>", encoding="utf-8")
        (cdir / "Announcements" / "Room_Change.html").write_text("<p>Moved to Aud 1.</p>", encoding="utf-8")
        (cdir / "Syllabus" / "syllabus.html").write_text("<p>180 min exam.</p>", encoding="utf-8")

        self.vm.configure({
            "enabled": True,
            "vaultPath": str(self.vault_dir),
            "mirrorReferenceSheets": False,
        })
        res = self.vm.import_legacy_canvas_archive(legacy)
        self.assertEqual(res["coursesMigrated"], 1)
        self.assertEqual(res["filesCopied"], 1)
        self.assertEqual(res["booksCopied"], 1)
        self.assertEqual(res["pagesConverted"], 1)
        # Legacy intact
        self.assertTrue((cdir / "Books" / "CORE_Econ.pdf").is_file())
        # Vault populated & .part skipped
        dst = self.vault_dir / "courses" / "EXC3420-Economics-I--2522"
        self.assertTrue((dst / "books" / "CORE_Econ.pdf").is_file())
        self.assertTrue((dst / "files" / "555--EXC3420_Lecture1.pdf").is_file())
        self.assertFalse((dst / "files" / "partial.pdf.part").exists())
        self.assertIn("Supply and demand.", (dst / "pages" / "Welcome.md").read_text(encoding="utf-8"))
        self.assertIn("Moved to Aud 1.", (dst / "announcements.md").read_text(encoding="utf-8"))


class VaultMirrorHttpTests(unittest.TestCase):
    def setUp(self) -> None:
        self.home_tmp = Path(tempfile.mkdtemp(prefix="study_os_vault_http_", dir=Path.home()))
        self.addCleanup(lambda: shutil.rmtree(self.home_tmp, ignore_errors=True))
        self.vault_dir = self.home_tmp / "Study-OS-Vault"
        self.store = srv.StudyStore(ROOT, data_dir=self.home_tmp / "data")
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), srv.StudyOSHandler)
        self.server.store = self.store
        self.server.vault_mirror = VaultMirror(self.store.data_dir, ROOT)
        self.port = self.server.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self._stop_server)

    def _stop_server(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)

    def _req(self, method: str, path: str, body: bytes | None = None, headers: dict[str, str] | None = None):
        req = urllib.request.Request(f"{self.base}{path}", data=body, method=method, headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8")), dict(resp.headers)
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8", errors="replace")
            try:
                parsed = json.loads(raw)
            except Exception:
                parsed = {"raw": raw}
            return err.code, parsed, dict(err.headers)

    def test_http_vault_mirror_lifecycle_and_auth_boundaries(self) -> None:
        # 1. Config rejected from random website origin
        code, _, _ = self._req(
            "POST",
            "/api/vault-mirror/config",
            json.dumps({"enabled": True, "vaultPath": str(self.vault_dir)}).encode(),
            {"Content-Type": "application/json", "Origin": "https://evil.example"},
        )
        self.assertEqual(code, 403)

        # 2. Config allowed from local Study-OS UI
        code, cfg_res, _ = self._req(
            "POST",
            "/api/vault-mirror/config",
            json.dumps({"enabled": True, "vaultPath": str(self.vault_dir), "mirrorReferenceSheets": False}).encode(),
            {"Content-Type": "application/json", "Origin": self.base},
        )
        self.assertEqual(code, 200)
        self.assertTrue(cfg_res["enabled"])

        # 3. Pair allowed from chrome-extension origin
        code, pair_res, hdrs = self._req(
            "POST",
            "/api/vault-mirror/pair",
            b"{}",
            {"Content-Type": "application/json", "Origin": TEST_EXT_ORIGIN},
        )
        self.assertEqual(code, 200)
        self.assertEqual(hdrs.get("Access-Control-Allow-Origin"), TEST_EXT_ORIGIN)
        token = pair_res["token"]

        # 4. Sync rejected without token
        code, _, _ = self._req(
            "POST",
            "/api/vault-mirror/sync",
            json.dumps({"courses": []}).encode(),
            {"Content-Type": "application/json", "Origin": TEST_EXT_ORIGIN},
        )
        self.assertEqual(code, 403)

        # 5. Sync succeeds with Bearer token
        code, sync_res, _ = self._req(
            "POST",
            "/api/vault-mirror/sync",
            json.dumps({
                "canvasOrigin": "https://canvas.bi.no",
                "school": "BI Oslo",
                "courses": [{"id": "2588", "code": "EBA 1181", "name": "Mathematics", "files": [{"id": "77", "name": "Week 1.pdf", "size": 16}]}],
            }).encode(),
            {"Content-Type": "application/json", "Origin": TEST_EXT_ORIGIN, "Authorization": f"Bearer {token}"},
        )
        self.assertEqual(code, 200)
        self.assertEqual(len(sync_res["neededFiles"]), 1)

        # 6. Binary file upload succeeds with Bearer token
        code, file_res, _ = self._req(
            "POST",
            "/api/vault-mirror/file",
            b"%PDF-1.4\nWeek 1\n",
            {
                "Content-Type": "application/octet-stream",
                "Origin": TEST_EXT_ORIGIN,
                "Authorization": f"Bearer {token}",
                "X-StudyOS-Course-Id": "2588",
                "X-StudyOS-File-Id": "77",
                "X-StudyOS-Filename": urllib.parse.quote("Week 1.pdf"),
                "X-StudyOS-Updated-At": "2026-12-09T10:00:00Z",
            },
        )
        self.assertEqual(code, 201)
        self.assertTrue(file_res["ok"])
        self.assertTrue((self.vault_dir / file_res["relPath"]).is_file())


if __name__ == "__main__":
    unittest.main()
