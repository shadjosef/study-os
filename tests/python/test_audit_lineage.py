import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "tools"))

import audit_canvas_sync  # noqa: E402


class TestCanvasLineageAuditor(unittest.TestCase):
    def test_persistent_first_seen_ledger_stale_sheet_and_priority_coverage(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            archive = root / "Canvas-Archive"
            course_dir = archive / "Mathematics II--1182" / "Files"
            course_dir.mkdir(parents=True)
            old_pdf = course_dir / "10001--Lecture 1 Integration.pdf"
            old_pdf.write_bytes(b"%PDF-1.4 old")
            # Set old mtime (2026-12-01)
            os.utime(old_pdf, (1796083200, 1796083200))

            bank_path = root / "math2-1182.json"
            bank_path.write_text(
                json.dumps(
                    {
                        "courseId": "math2-1182",
                        "code": "EBA 1182",
                        "title": "Mathematics for Data Science II",
                        "semester": "Spring 2027",
                        "topics": [
                            {"id": "1", "title": "Integration"},
                            {"id": "2", "title": "Lagrange Multipliers"},
                        ],
                        "collections": [{"id": "c1", "title": "Sim 1", "kind": "mock_exam"}],
                        "questions": [
                            {
                                "id": "math2-1182:q1",
                                "topicId": "1",
                                "collectionId": "c1",
                                "origin": "mock_exam",
                                "hints": ["Hint"],
                                "obsidianLink": {"heading": "1.1"},
                                "solutionMarkdown": "Done",
                                "sourceRefs": [{"canvasFileId": "10001"}],
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            ref_meta = {"file": "eba1182-spring-starter.md", "updatedAt": "2026-12-07"}
            ledger_path = root / "source_lineage.json"
            ledger = audit_canvas_sync.load_lineage_ledger(ledger_path)

            # Run 1: discovers old_pdf at T1; sheet is fresh (mtime 2026-12-01 < sheet 2026-12-07); Topic 2 uncovered in Exam Priority
            r1 = audit_canvas_sync.audit_course(
                "math2-1182",
                bank_path,
                archive,
                root / "desktop_courses",
                set(),
                ref_meta=ref_meta,
                ledger=ledger,
                now_iso="2026-12-07T18:00:00+00:00",
            )
            audit_canvas_sync.save_lineage_ledger(ledger_path, ledger, "2026-12-07T18:00:00+00:00")
            self.assertEqual(r1["archivePresent"], True)
            self.assertEqual(len(r1["newlyDiscoveredFiles"]), 1)
            self.assertEqual(r1["sheetFreshness"]["sheetStale"], False)
            self.assertEqual(r1["examPriorityCoverage"]["uncoveredTopicsCount"], 1)
            self.assertEqual(r1["examPriorityCoverage"]["uncoveredTopics"][0]["topicId"], "2")

            # Add a newer Mock Exam PDF with mtime 2027-02-10 (> sheet 2026-12-07)
            new_exam = course_dir / "20002--May 2027 Mock Exam.pdf"
            new_exam.write_bytes(b"%PDF-1.4 new exam")
            os.utime(new_exam, (1802304000, 1802304000))

            # Run 2: old_pdf keeps T1 firstSeenAt; new_exam flagged as newly discovered, unimported exam & sheetStale=True!
            ledger2 = audit_canvas_sync.load_lineage_ledger(ledger_path)
            r2 = audit_canvas_sync.audit_course(
                "math2-1182",
                bank_path,
                archive,
                root / "desktop_courses",
                set(),
                ref_meta=ref_meta,
                ledger=ledger2,
                now_iso="2027-02-11T09:00:00+00:00",
            )
            self.assertEqual(len(r2["newlyDiscoveredFiles"]), 1)
            self.assertEqual(r2["newlyDiscoveredFiles"][0]["fileId"], "20002")
            self.assertEqual(len(r2["unimportedExamFiles"]), 1)
            self.assertEqual(r2["sheetFreshness"]["sheetStale"], True)
            self.assertEqual(r2["sheetFreshness"]["newerCanvasFilesCount"], 1)
            self.assertEqual(
                ledger2["files"]["math2-1182::file::10001"]["firstSeenAt"],
                "2026-12-07T18:00:00+00:00",
            )
            self.assertEqual(
                ledger2["files"]["math2-1182::file::20002"]["firstSeenAt"],
                "2027-02-11T09:00:00+00:00",
            )


if __name__ == "__main__":
    unittest.main()
