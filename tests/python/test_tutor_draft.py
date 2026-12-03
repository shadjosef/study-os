#!/usr/bin/env python3
"""Unit & HTTP tests for LiveTutor draft-paste bridge (/api/tutor/draft)."""
from __future__ import annotations

import http.client
from http.server import ThreadingHTTPServer
import json
from pathlib import Path
import sys
import threading
import time
import unittest

ROOT = Path(__file__).resolve().parents[2]
APP_DIR = ROOT / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import server as study_server  # noqa: E402
from tutor_bridge import LiveTutor  # noqa: E402

TAB_ID = "11111111-2222-3333-4444-555555555555"


class LiveTutorDraftUnitTests(unittest.TestCase):
    def test_queue_peek_dedupe_and_ttl(self) -> None:
        tutor = LiveTutor(lease_sec=60.0)
        tutor.update({
            "tab": TAB_ID,
            "activity": 1000,
            "state": {"mode": "practice", "courseId": "eba1181", "questionId": "EBA1181-2024H-Q9"},
        })

        queued = tutor.queue_draft("f''(x) = 0 => x = ln 7, +/- sqrt(0.5)")
        self.assertEqual(queued["seq"], 1)
        self.assertEqual(queued["questionId"], "EBA1181-2024H-Q9")
        self.assertFalse(queued["replace"])

        peek1 = tutor.peek_draft(0)
        self.assertIsNotNone(peek1)
        assert peek1 is not None
        self.assertEqual(peek1["seq"], 1)
        self.assertEqual(peek1["text"], "f''(x) = 0 => x = ln 7, +/- sqrt(0.5)")

        # Already consumed seq returns None
        self.assertIsNone(tutor.peek_draft(1))

        # Stale (>120s) expires automatically
        tutor._pending_draft["mono"] = time.monotonic() - 121.0  # type: ignore[index]
        self.assertIsNone(tutor.peek_draft(0))

    def test_blocks_blind_exam_and_empty_text(self) -> None:
        tutor = LiveTutor(lease_sec=60.0)
        tutor.update({"tab": TAB_ID, "activity": 1000, "state": {"mode": "blind"}})
        with self.assertRaises(ValueError):
            tutor.queue_draft("some answer")

        tutor.update({
            "tab": TAB_ID,
            "activity": 2000,
            "state": {"mode": "practice", "courseId": "eba1181", "questionId": "Q2"},
        })
        with self.assertRaises(ValueError):
            tutor.queue_draft("   ")


class TutorDraftHttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), study_server.StudyOSHandler)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def _req(self, method: str, path: str, body: dict | None = None, headers: dict[str, str] | None = None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        hdrs = {"Host": f"127.0.0.1:{self.port}"}
        payload = None
        if body is not None:
            payload = json.dumps(body).encode("utf-8")
            hdrs["Content-Type"] = "application/json"
        if headers:
            hdrs.update(headers)
        conn.request(method, path, body=payload, headers=hdrs)
        resp = conn.getresponse()
        raw = resp.read().decode("utf-8", errors="replace")
        res_headers = dict(resp.getheaders())
        conn.close()
        return resp.status, res_headers, raw

    def test_cors_preflight_and_origin_enforcement(self) -> None:
        # 1. OPTIONS preflight from https://studyos.no allows GET + Private Network
        status, headers, _ = self._req(
            "OPTIONS",
            "/api/tutor/draft?after=0",
            headers={
                "Origin": "https://studyos.no",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Private-Network": "true",
            },
        )
        self.assertEqual(status, 204)
        self.assertEqual(headers.get("Access-Control-Allow-Origin"), "https://studyos.no")
        self.assertEqual(headers.get("Access-Control-Allow-Methods"), "GET, OPTIONS")
        self.assertEqual(headers.get("Access-Control-Allow-Private-Network"), "true")

        # 2. Untrusted web origin is rejected on GET and POST
        status_evil, _, _ = self._req("GET", "/api/tutor/draft?after=0", headers={"Origin": "https://evil.example"})
        self.assertEqual(status_evil, 403)
        status_web_post, _, _ = self._req(
            "POST",
            "/api/tutor/draft",
            body={"text": "injected"},
            headers={"Origin": "https://studyos.no"},
        )
        self.assertEqual(status_web_post, 403)

        # 3. Local MCP POST succeeds and https://studyos.no GET receives the draft
        status_live, _, _ = self._req(
            "POST",
            "/api/tutor/live",
            body={
                "tab": TAB_ID,
                "activity": 1000,
                "state": {"mode": "practice", "courseId": "eba1181", "questionId": "Q-9"},
            },
            headers={"Origin": "https://studyos.no"},
        )
        self.assertEqual(status_live, 200)

        status_post, _, raw_post = self._req(
            "POST",
            "/api/tutor/draft",
            body={"text": "x = ln 7; concave on (-sqrt(0.5), sqrt(0.5))", "replace": True},
        )
        self.assertEqual(status_post, 200)
        posted = json.loads(raw_post)
        self.assertTrue(posted["ok"])
        seq = posted["draft"]["seq"]
        self.assertEqual(posted["draft"]["questionId"], "Q-9")

        status_get, get_headers, raw_get = self._req(
            "GET",
            "/api/tutor/draft?after=0",
            headers={"Origin": "https://studyos.no"},
        )
        self.assertEqual(status_get, 200)
        self.assertEqual(get_headers.get("Access-Control-Allow-Origin"), "https://studyos.no")
        got = json.loads(raw_get)
        self.assertEqual(got["draft"]["seq"], seq)
        self.assertIn("x = ln 7", got["draft"]["text"])

        status_get2, _, raw_get2 = self._req(
            "GET",
            f"/api/tutor/draft?after={seq}",
            headers={"Origin": "https://studyos.no"},
        )
        self.assertEqual(status_get2, 200)
        self.assertIsNone(json.loads(raw_get2)["draft"])


if __name__ == "__main__":
    unittest.main()
