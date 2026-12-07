"""Targeted unit tests for obsidian_sync backtick heading matching and build_public_site
bootstrap recomputation & Thomas translated paper written prompts.
"""
from __future__ import annotations

import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parents[2]
APP_DIR = REPO_ROOT / "app"
TOOLS_DIR = REPO_ROOT / "tools"
for _p in (str(APP_DIR), str(TOOLS_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import build_public_site as bps  # noqa: E402
import obsidian_sync  # noqa: E402


class TestObsidianHeadingNormalization(unittest.TestCase):
    def test_normalize_heading_match_strips_backticks_hashes_and_whitespace(self) -> None:
        raw_md_heading = "4.6 Psychological Safety × Accountability (`Edmondson, 1999`)"
        plain_query = "4.6 Psychological Safety × Accountability (Edmondson, 1999)"
        self.assertEqual(
            obsidian_sync.normalize_heading_match(raw_md_heading),
            obsidian_sync.normalize_heading_match(plain_query),
        )
        self.assertEqual(
            obsidian_sync.normalize_heading_match(f"###   {raw_md_heading}  "),
            "4.6 psychological safety × accountability (edmondson, 1999)",
        )

    def test_extract_reference_section_matches_backtick_heading(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            vault = root / "Obsidian Vault"
            note_dir = vault / "EXC3460-Obsidian"
            note_dir.mkdir(parents=True)
            note_file = note_dir / "EXC3460 - Organizational Behavior and Leadership.md"
            note_file.write_text(
                "---\ntitle: OB Reference\n---\n"
                "# Organizational Behavior\n\n"
                "### 4.5 Team Norms\nNorms content.\n\n"
                "### 4.6 Psychological Safety × Accountability (`Edmondson, 1999`)\n"
                "High safety + high accountability = Learning Zone.\n\n"
                "### 4.7 Conflict Management\nConflict content.\n",
                encoding="utf-8",
            )
            study_root = root / "study-os"
            study_root.mkdir()
            with mock.patch.dict("os.environ", {"STUDY_OS_OBSIDIAN_VAULT": str(vault)}):
                res = obsidian_sync.extract_reference_section(
                    study_root,
                    "EXC3460-Obsidian/EXC3460 - Organizational Behavior and Leadership.md",
                    "4.6 Psychological Safety × Accountability (Edmondson, 1999)",
                )
            self.assertTrue(res["available"])
            self.assertEqual(
                res["selectedHeading"],
                "4.6 Psychological Safety × Accountability (`Edmondson, 1999`)",
            )
            self.assertIn("Learning Zone", res["markdown"])
            self.assertNotIn("Conflict content", res["markdown"])
            self.assertNotIn("Norms content", res["markdown"])


class TestBuildPublicSiteBootstrapAndThomas(unittest.TestCase):
    def test_sync_bootstrap_recomputes_counts_and_preserves_priority_rank(self) -> None:
        pack_static = REPO_ROOT / "site-pack" / "static-data"
        self.assertTrue((pack_static / "bootstrap.json").is_file())

        with tempfile.TemporaryDirectory() as tmp:
            static_dir = Path(tmp) / "static-data"
            shutil.copytree(pack_static, static_dir)
            boot = json.loads((static_dir / "bootstrap.json").read_text(encoding="utf-8"))

            # Simulate stale bootstrap.json counts & missing priorityRank (like OB 45 + 75 != 145)
            for entry in boot["catalog"]:
                if entry["courseId"] == "ob-2537":
                    entry["officialCount"] = 45
                    entry["aiSyntheticCount"] = 75
                    entry["lowDlpfcCount"] = 26
                    entry["medDlpfcCount"] = 68
                    entry["highDlpfcCount"] = 26
                    for col in entry.get("collections") or []:
                        col.pop("priorityRank", None)

            bps.sync_bootstrap_catalog_from_courses(static_dir, boot)

            by_cid = {c["courseId"]: c for c in boot["catalog"]}
            for cid, c in by_cid.items():
                q_total = c["questionCount"]
                self.assertEqual(
                    c["officialCount"] + c["bookCount"] + c["aiSyntheticCount"],
                    q_total,
                    f"{cid}: official + book + ai must equal questionCount",
                )
                self.assertEqual(
                    c["officialCount"] + c["textbookCount"] + c["aiSyntheticCount"],
                    q_total,
                    f"{cid}: official + textbookCount + ai must equal questionCount",
                )
                self.assertEqual(
                    c["lowDlpfcCount"] + c["medDlpfcCount"] + c["highDlpfcCount"],
                    q_total,
                    f"{cid}: low + med + high DLPFC must equal questionCount",
                )

            # Verify OB exact counts & priorityRank preservation
            ob = by_cid["ob-2537"]
            self.assertEqual(ob["questionCount"], 267)
            self.assertEqual(ob["officialCount"], 45)
            self.assertEqual(ob["aiSyntheticCount"], 222)
            self.assertEqual(ob["bookCount"], 0)
            ob_ranks = {col["id"]: col.get("priorityRank") for col in ob["collections"]}
            self.assertEqual(ob_ranks["sample-exam"], 1)
            self.assertEqual(ob_ranks["wiseflow-mock-nov19-blueprint"], 2)
            self.assertEqual(ob_ranks["nov19-mock-25"], 3)
            self.assertEqual(ob_ranks["wiseflow-mock-1"], 4)
            self.assertEqual(ob_ranks["bi-2026-slide-drills"], 5)
            self.assertEqual(ob_ranks["wiseflow-mock-2"], 6)
            self.assertEqual(ob_ranks["robbins-async-drills"], 7)

            # Verify OB reference questionCount synced too
            ob_ref = next(r for r in boot["references"] if r.get("courseId") == "ob-2537")
            self.assertEqual(ob_ref["questionCount"], 267)

            # Verify Econ priorityRank preservation
            econ = by_cid["econ-2522"]
            econ_ranks = {col["id"]: col.get("priorityRank") for col in econ["collections"]}
            self.assertEqual(econ_ranks["E26S"], 2)
            self.assertEqual(econ_ranks["E25F"], 3)
            self.assertEqual(econ_ranks["E25S"], 4)
            self.assertEqual(econ_ranks["E24F"], 5)
            self.assertEqual(econ_ranks["E24S"], 13)
            self.assertEqual(econ_ranks["E23F"], 14)

    def test_sync_bootstrap_preserves_custom_collection_fields(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            static_dir = Path(tmp) / "static-data"
            courses_dir = static_dir / "courses"
            courses_dir.mkdir(parents=True)
            bank = {
                "courseId": "demo-101",
                "code": "DEMO 101",
                "title": "Demo Course",
                "topics": [{"id": "1", "title": "Intro"}],
                "collections": [
                    {
                        "id": "exam-1",
                        "title": "Autumn Exam",
                        "kind": "exam",
                        "priorityRank": 1,
                        "duplicateOf": "exam-0",
                        "examMinutes": 180,
                        "verified": True,
                    }
                ],
                "questions": [
                    {
                        "id": "demo-101:q1",
                        "collectionId": "exam-1",
                        "origin": "original_exam",
                        "kind": "mcq",
                        "dlpfcBase": 1,
                        "available": True,
                    },
                    {
                        "id": "demo-101:q2",
                        "collectionId": "exam-1",
                        "origin": "textbook",
                        "kind": "written",
                        "dlpfcBase": 2,
                        "available": True,
                    },
                    {
                        "id": "demo-101:q3",
                        "collectionId": "exam-1",
                        "origin": "mock_exam",
                        "kind": "written",
                        "dlpfcBase": 3,
                        "available": True,
                    },
                ],
            }
            (courses_dir / "demo-101.json").write_text(json.dumps(bank), encoding="utf-8")
            boot = {"catalog": [{"courseId": "demo-101", "questionCount": 999, "collections": []}], "references": []}

            bps.sync_bootstrap_catalog_from_courses(static_dir, boot)
            entry = boot["catalog"][0]
            self.assertEqual(entry["questionCount"], 3)
            self.assertEqual(entry["officialCount"], 1)
            self.assertEqual(entry["bookCount"], 1)
            self.assertEqual(entry["textbookCount"], 1)
            self.assertEqual(entry["aiSyntheticCount"], 1)
            self.assertEqual(
                entry["officialCount"] + entry["textbookCount"] + entry["aiSyntheticCount"],
                entry["questionCount"],
            )
            col = entry["collections"][0]
            self.assertEqual(col["id"], "exam-1")
            self.assertEqual(col["title"], "Autumn Exam")
            self.assertEqual(col["kind"], "exam")
            self.assertEqual(col["questionCount"], 3)
            self.assertEqual(col["priorityRank"], 1)
            self.assertEqual(col["duplicateOf"], "exam-0")
            self.assertEqual(col["examMinutes"], 180)
            self.assertIs(col["verified"], True)

    def test_thomas_written_questions_never_inherit_mcq_prompt_boilerplate(self) -> None:
        pack_static = REPO_ROOT / "site-pack" / "static-data"
        with tempfile.TemporaryDirectory() as tmp:
            static_dir = Path(tmp) / "static-data"
            shutil.copytree(pack_static, static_dir)
            boot = json.loads((static_dir / "bootstrap.json").read_text(encoding="utf-8"))

            bps.add_thomas_translated_papers(static_dir, boot)

            econ_bank = json.loads((static_dir / "courses" / "econ-2522.json").read_text(encoding="utf-8"))
            thomas_qs = [q for q in econ_bank["questions"] if str(q.get("collectionId", "")).startswith("E-THOMAS-")]
            mcq_qs = [q for q in thomas_qs if q["kind"] == "mcq"]
            written_qs = [q for q in thomas_qs if q["kind"] == "written"]

            self.assertGreater(len(mcq_qs), 0)
            self.assertGreater(len(written_qs), 0)

            for q in mcq_qs:
                self.assertIn("Select the matching option letter (A–D).", q["promptMarkdown"])
                self.assertNotIn("in writing below", q["promptMarkdown"])

            for q in written_qs:
                self.assertIn("in writing below.", q["promptMarkdown"])
                self.assertNotIn("multiple choice", q["promptMarkdown"].lower())
                self.assertNotIn("select the letter", q["promptMarkdown"].lower())

    def test_ci_static_hydration_build_recomputes_bootstrap_and_course_pages(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "dist"
            absent_dir = Path(tmp) / "absent"
            with mock.patch.object(bps.STORE, "courses_dir", absent_dir), mock.patch.object(
                bps, "vault_root", return_value=absent_dir
            ):
                summary = bps.build_site(out_dir)

            self.assertGreaterEqual(summary["coursesExported"], 5)
            dist_boot = json.loads((out_dir / "static-data" / "bootstrap.json").read_text(encoding="utf-8"))
            by_cid = {c["courseId"]: c for c in dist_boot["catalog"]}

            for cid, c in by_cid.items():
                self.assertEqual(
                    c["officialCount"] + c["bookCount"] + c["aiSyntheticCount"],
                    c["questionCount"],
                    f"dist bootstrap {cid} count mismatch",
                )
                self.assertEqual(
                    c["lowDlpfcCount"] + c["medDlpfcCount"] + c["highDlpfcCount"],
                    c["questionCount"],
                    f"dist bootstrap {cid} DLPFC count mismatch",
                )

            ob = by_cid["ob-2537"]
            self.assertEqual(ob["questionCount"], 267)
            self.assertEqual(ob["officialCount"], 45)
            self.assertEqual(ob["aiSyntheticCount"], 222)
            ob_ranks = {col["id"]: col.get("priorityRank") for col in ob["collections"]}
            self.assertEqual(ob_ranks["sample-exam"], 1)
            self.assertEqual(ob_ranks["wiseflow-mock-nov19-blueprint"], 2)
            self.assertEqual(ob_ranks["bi-2026-slide-drills"], 5)
            self.assertEqual(ob_ranks["wiseflow-mock-2"], 6)
            self.assertEqual(ob_ranks["robbins-async-drills"], 7)

            ob_html = (out_dir / "courses" / "ob-2537.html").read_text(encoding="utf-8")
            self.assertIn("45 official · 222 AI mock", ob_html)
            ob_md = (out_dir / "courses" / "ob-2537.md").read_text(encoding="utf-8")
            self.assertIn("267", ob_md)
            self.assertIn("222", ob_md)

            econ = by_cid["econ-2522"]
            econ_ranks = {col["id"]: col.get("priorityRank") for col in econ["collections"]}
            self.assertEqual(econ_ranks["E-THOMAS-222372"], 1)
            self.assertEqual(econ_ranks["E26S"], 2)

            econ_bank = json.loads((out_dir / "static-data" / "courses" / "econ-2522.json").read_text(encoding="utf-8"))
            thomas_written = [
                q for q in econ_bank["questions"]
                if str(q.get("collectionId", "")).startswith("E-THOMAS-") and q.get("kind") == "written"
            ]
            self.assertGreater(len(thomas_written), 0)
            for q in thomas_written:
                self.assertIn("in writing below.", q["promptMarkdown"])
                self.assertNotIn("multiple choice", q["promptMarkdown"].lower())


if __name__ == "__main__":
    unittest.main()
