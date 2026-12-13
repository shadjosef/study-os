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

    def test_desktop_outline_preserves_nested_search_targets_and_lines(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            vault = Path(tmp)
            note = "# Course\n## Chapter\n### Topic\n#### A model\nContent\n#### Next\nOther"
            (vault / "Example.md").write_text(note, encoding="utf-8")
            with mock.patch.dict("os.environ", {"STUDY_OS_OBSIDIAN_VAULT": str(vault)}):
                result = obsidian_sync.extract_reference_section(vault, "Example.md", "A model")
            self.assertEqual(result["toc"], obsidian_sync.parse_headings(note))
            self.assertEqual(result["toc"][3], {"level": 4, "title": "A model", "line": 3})
            self.assertEqual(result["markdown"].strip(), "#### A model\nContent")

    def test_mock_questions_open_the_matching_concept(self) -> None:
        data = Path(__file__).resolve().parents[2] / "site-pack" / "static-data"
        bank = json.loads((data / "courses" / "ob-2537.json").read_text(encoding="utf-8"))
        doc = json.loads(next((data / "references").glob("exc3460*leadership.json")).read_text(encoding="utf-8"))
        self.assertEqual(doc["toc"], obsidian_sync.parse_headings(doc["markdown"]))
        prompts = {q["localId"]: q for q in bank["questions"]}
        lines = doc["markdown"].splitlines()
        for qid, term in {"M36": "intrinsic task motivation", "M140": "behavioral change",
                          "M154": "wheel", "M156": "grapevine", "M181": "relational attribution",
                          "M195": "adhocracy", "M197": "paraphrasing"}.items():
            heading = prompts[qid]["obsidianLink"]["heading"]
            entry = next(h for h in doc["toc"] if h["title"] == heading)
            start = entry["line"]
            end = next((h["line"] for h in doc["toc"] if h["line"] > start and h["level"] <= entry["level"]), len(lines))
            self.assertIn(term, " ".join(lines[start + 1:end]).lower(), qid)

    def test_extract_reference_section_full_note_is_never_truncated_at_160_lines_or_80_toc(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            vault = root / "Obsidian Vault"
            note_dir = vault / "EXC3460-Obsidian"
            note_dir.mkdir(parents=True)
            note_file = note_dir / "LongNote.md"
            blocks = ["# Long Reference Note"]
            for i in range(1, 96):
                blocks.append(f"## {i}. Section {i}\nBody line A for section {i}.\nBody line B for section {i}.\n")
            blocks.append("## 96. Final Chapter\nFINAL_SENTINEL_MARKER_AT_END")
            note_file.write_text("\n".join(blocks), encoding="utf-8")
            study_root = root / "study-os"
            study_root.mkdir()
            with mock.patch.dict("os.environ", {"STUDY_OS_OBSIDIAN_VAULT": str(vault)}):
                res = obsidian_sync.extract_reference_section(
                    study_root, "EXC3460-Obsidian/LongNote.md", ""
                )
            self.assertTrue(res["available"])
            self.assertIn("FINAL_SENTINEL_MARKER_AT_END", res["markdown"])
            self.assertGreaterEqual(len(res["toc"]), 96)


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
            self.assertEqual(ob["questionCount"], 417)
            self.assertEqual(ob["officialCount"], 45)
            self.assertEqual(ob["aiSyntheticCount"], 372)
            self.assertEqual(ob["bookCount"], 0)
            self.assertEqual(ob.get("nonFlagshipSyntheticCount", 0), 0)
            ob_ranks = {col["id"]: col.get("priorityRank") for col in ob["collections"]}
            self.assertEqual(ob_ranks["sample-exam"], 1)
            self.assertEqual(ob_ranks["wiseflow-mock-nov19-blueprint"], 2)
            self.assertEqual(ob_ranks["nov19-mock-25"], 3)
            self.assertEqual(ob_ranks["wiseflow-mock-1"], 4)
            self.assertEqual(ob_ranks["wiseflow-mock-2"], 5)
            self.assertEqual(ob_ranks["wiseflow-mock-3"], 6)
            self.assertEqual(ob_ranks["wiseflow-mock-4"], 7)
            self.assertEqual(ob_ranks["wiseflow-mock-5"], 8)
            self.assertEqual(ob_ranks["tech-structure"], 9)
            self.assertEqual(ob_ranks["lesson-8"], 10)
            self.assertEqual(ob_ranks["bi-2026-slide-drills"], 11)
            self.assertEqual(ob_ranks["robbins-async-drills"], 12)

            # Verify OB reference questionCount synced too
            ob_ref = next(r for r in boot["references"] if r.get("courseId") == "ob-2537")
            self.assertEqual(ob_ref["questionCount"], 417)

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

            self.assertGreaterEqual(summary["coursesExported"], 9)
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

            # Verify reworked prog-3021 & 4 Spring 2027 courses in dist build
            prog = by_cid["prog-3021"]
            self.assertEqual(prog["questionCount"], 138)
            self.assertEqual(prog["officialCount"], 73)
            self.assertEqual(prog["aiSyntheticCount"], 65)
            prog_ranks = {col["id"]: col.get("priorityRank") for col in prog["collections"]}
            self.assertEqual(prog_ranks["exam-2026s-1"], 1)
            self.assertEqual(prog_ranks["exam-2025h-2"], 2)
            self.assertEqual(prog_ranks["exam-2025h-1"], 3)
            self.assertTrue((out_dir / "courses" / "prog-3021.html").is_file())

            for sp_cid, expected_n in (
                ("math2-1182", 90),
                ("stats-2904", 40),
                ("db-3420", 30),
                ("ethics-3520", 25),
            ):
                sp = by_cid[sp_cid]
                self.assertEqual(sp["semester"], "Spring 2027")
                self.assertEqual(sp["termStage"], "upcoming_spring")
                self.assertEqual(sp["questionCount"], expected_n)
                self.assertEqual(sp["aiSyntheticCount"], expected_n)
                self.assertTrue((out_dir / "courses" / f"{sp_cid}.html").is_file())
                self.assertTrue((out_dir / "courses" / f"{sp_cid}.md").is_file())

            ob = by_cid["ob-2537"]
            self.assertEqual(ob["questionCount"], 417)
            self.assertEqual(ob["officialCount"], 45)
            self.assertEqual(ob["aiSyntheticCount"], 372)
            self.assertEqual(ob.get("nonFlagshipSyntheticCount", 0), 0)
            ob_ranks = {col["id"]: col.get("priorityRank") for col in ob["collections"]}
            self.assertEqual(ob_ranks["sample-exam"], 1)
            self.assertEqual(ob_ranks["wiseflow-mock-nov19-blueprint"], 2)
            self.assertEqual(ob_ranks["wiseflow-mock-2"], 5)
            self.assertEqual(ob_ranks["wiseflow-mock-3"], 6)
            self.assertEqual(ob_ranks["wiseflow-mock-4"], 7)
            self.assertEqual(ob_ranks["wiseflow-mock-5"], 8)
            self.assertEqual(ob_ranks["tech-structure"], 9)
            self.assertEqual(ob_ranks["lesson-8"], 10)
            self.assertEqual(ob_ranks["bi-2026-slide-drills"], 11)
            self.assertEqual(ob_ranks["robbins-async-drills"], 12)

            ob_html = (out_dir / "courses" / "ob-2537.html").read_text(encoding="utf-8")
            self.assertIn("45 official · 372 AI mock", ob_html)
            ob_md = (out_dir / "courses" / "ob-2537.md").read_text(encoding="utf-8")
            self.assertIn("417", ob_md)
            self.assertIn("372", ob_md)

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

    def test_prog3021_rework_and_spring_2027_courses_integrity(self) -> None:
        pack_static = REPO_ROOT / "site-pack" / "static-data"
        boot = json.loads((pack_static / "bootstrap.json").read_text(encoding="utf-8"))
        by_cid = {c["courseId"]: c for c in boot["catalog"]}
        refs_by_cid = {r["courseId"]: r for r in boot["references"] if r.get("courseId")}

        targets = [
            ("prog-3021", "Autumn 2026", None, 138),
            ("math2-1182", "Spring 2027", "upcoming_spring", 90),
            ("stats-2904", "Spring 2027", "upcoming_spring", 40),
            ("db-3420", "Spring 2027", "upcoming_spring", 30),
            ("ethics-3520", "Spring 2027", "upcoming_spring", 25),
        ]

        for cid, exp_sem, exp_stage, exp_qs in targets:
            self.assertIn(cid, by_cid, f"{cid} missing from bootstrap catalog")
            self.assertIn(cid, refs_by_cid, f"{cid} missing from bootstrap references")
            bank = json.loads((pack_static / "courses" / f"{cid}.json").read_text(encoding="utf-8"))
            self.assertEqual(bank["semester"], exp_sem)
            if exp_stage:
                self.assertEqual(bank.get("termStage"), exp_stage)
                self.assertEqual(by_cid[cid].get("termStage"), exp_stage)
            qs = bank["questions"]
            self.assertEqual(len(qs), exp_qs, f"{cid} expected {exp_qs} questions")
            self.assertEqual(len({q["id"] for q in qs}), exp_qs, f"{cid} duplicate question IDs")
            prompts = {" ".join(str(q.get("promptMarkdown") or "").lower().split()) for q in qs}
            self.assertEqual(len(prompts), exp_qs, f"{cid} duplicate prompts detected")

            # Every collection must have a unique integer priorityRank
            ranks = [c.get("priorityRank") for c in bank["collections"]]
            self.assertTrue(all(isinstance(r, int) for r in ranks), f"{cid} missing priorityRank")
            self.assertEqual(len(set(ranks)), len(ranks), f"{cid} duplicate priorityRank")

            # Curated Spring 2027 & reworked synthetic exercises must stamp Gemini 4 Neon XHigh (never stale Gemini 3.1 Pro)
            raw_bank_txt = (pack_static / "courses" / f"{cid}.json").read_text(encoding="utf-8")
            self.assertNotIn("Gemini 3.1 Pro", raw_bank_txt, f"{cid} has stale Gemini 3.1 Pro label")
            self.assertNotIn("gemini-3.1-pro", raw_bank_txt, f"{cid} has stale gemini-3.1-pro modelId")
            neon_qs = [q for q in qs if (q.get("provenance") or {}).get("llmModelId") == "gemini-4-neon-xhigh"]
            if exp_stage == "upcoming_spring":
                self.assertEqual(len(neon_qs), exp_qs, f"{cid} must stamp every synthetic Q as gemini-4-neon-xhigh")
            else:
                self.assertGreaterEqual(len(neon_qs), 28, f"{cid} reworked tasks must stamp gemini-4-neon-xhigh")

            # Every obsidianLink.heading & topic obsidianHeading must match real heading in static ref JSON
            main_ref = bank["obsidian"]["mainReference"]
            ref_path = pack_static / "references" / f"{bps.ref_slug(main_ref)}.json"
            self.assertTrue(ref_path.is_file(), f"Missing static reference JSON {ref_path}")
            ref_doc = json.loads(ref_path.read_text(encoding="utf-8"))
            self.assertEqual(ref_doc["file"], main_ref)
            valid_headings = {
                obsidian_sync.normalize_heading_match(h["title"])
                for h in (ref_doc.get("toc") or [])
            }
            for t in bank["topics"]:
                self.assertIn(
                    obsidian_sync.normalize_heading_match(t["obsidianHeading"]),
                    valid_headings,
                    f"{cid} topic {t['id']} heading unmatched",
                )
            mcqs = []
            for q in qs:
                ol = q.get("obsidianLink") or {}
                self.assertIn(
                    obsidian_sync.normalize_heading_match(ol.get("heading", "")),
                    valid_headings,
                    f"{cid} {q['id']} heading unmatched: {ol.get('heading')!r}",
                )
                if q.get("kind") == "mcq":
                    mcqs.append(q)

            # MCQ option-length ratio audit (0.90–1.15)
            ratios = [
                len(q["options"][q["answerIndex"]])
                / (
                    sum(len(o) for i, o in enumerate(q["options"]) if i != q["answerIndex"])
                    / (len(q["options"]) - 1)
                )
                for q in mcqs
            ]
            mean_ratio = sum(ratios) / len(ratios)
            self.assertGreaterEqual(mean_ratio, 0.90, f"{cid} MCQ mean ratio too low: {mean_ratio:.3f}")
            self.assertLessEqual(mean_ratio, 1.15, f"{cid} MCQ mean ratio too high: {mean_ratio:.3f}")

        # Verify prog-3021 preserved legacy IDs & added Exam 1 + Chapter drills
        prog_bank = json.loads((pack_static / "courses" / "prog-3021.json").read_text(encoding="utf-8"))
        prog_ids = {q["id"] for q in prog_bank["questions"]}
        for legacy_id in (
            "prog-3021:F1.1", "prog-3021:MA-1", "prog-3021:MB-1", "prog-3021:DBG-1",
            "prog-3021:OM-1", "prog-3021:PV-1", "prog-3021:MCQ-1", "prog-3021:E25H2-1",
            "prog-3021:E24H2-1", "prog-3021:M2.1",
        ):
            self.assertIn(legacy_id, prog_ids)
        prog_colls = {c["id"] for c in prog_bank["collections"]}
        for new_col in (
            "exam-2026s-1", "exam-2025h-1", "exam-2024h-1",
            "ch02-09-python-drills", "ch11-13-pandas-drills", "ch14-16-viz-ts-drills",
        ):
            self.assertIn(new_col, prog_colls)

        # Verify EBA 1180 Spring (math2-1182) dr-eriksen.no syllabus alignment & SVG figures
        math2_ref = json.loads((pack_static / "references" / "eba1182-spring-starter.json").read_text(encoding="utf-8"))
        self.assertIn("dr-eriksen.no/teaching/EBA1180/", math2_ref["markdown"])
        for fig_name in (
            "01-consumer-producer-surplus.svg",
            "02-area-between-curves.svg",
            "03-level-curves-compact-region.svg",
            "04-lagrange-tangency-unbounded.svg",
            "05-hessian-contours.svg",
        ):
            fig_path = pack_static / "vault-assets" / "math-spring-reference" / "figures" / fig_name
            self.assertTrue(fig_path.is_file(), f"Missing Spring Math SVG figure {fig_path}")
            self.assertIn(fig_name, math2_ref["markdown"])

    def test_attach_referenced_figures_includes_groysberg_diagram_in_focused_section(self) -> None:
        full_md = (
            "## 2. Organizational Culture\n"
            "![Culture Iceberg and Groysberg](assets/02-culture-styles-iceberg.svg)\n"
            "*Figure 2.1: (a) Culture Iceberg; (b) Groysberg et al. (2018) Eight Culture Styles.*\n\n"
            "### 2.6 Groysberg et al. (2018): Eight Culture Styles\n"
            "Groysberg mapped organizational cultures along two orthogonal dimensions (*Figure 2.1b*):\n"
            "- Independence vs Interdependence\n"
        )
        slice_md = (
            "### 2.6 Groysberg et al. (2018): Eight Culture Styles\n"
            "Groysberg mapped organizational cultures along two orthogonal dimensions (*Figure 2.1b*):\n"
            "- Independence vs Interdependence"
        )
        enriched = obsidian_sync.attach_referenced_figures(full_md, slice_md)
        self.assertIn("02-culture-styles-iceberg.svg", enriched)
        self.assertIn("*Figure 2.1:", enriched)
        # Idempotent: calling again does not duplicate the image
        self.assertEqual(obsidian_sync.attach_referenced_figures(full_md, enriched), enriched)

    def test_reference_sheets_and_banks_obey_typography_and_math_safety_rules(self) -> None:
        import re
        pack_static = REPO_ROOT / "site-pack" / "static-data"
        # 1. Non-coding reference sheets must not contain LaTeX inside backticks or excessive prose backtick spam
        for ref_path in sorted((pack_static / "references").glob("*.json")):
            doc = json.loads(ref_path.read_text(encoding="utf-8"))
            md = doc.get("markdown") or ""
            no_fences = re.sub(r"```[\s\S]*?```", "", md)
            ticks = re.findall(r"`([^`\n]+)`", no_fences)
            latex_ticks = [t for t in ticks if re.search(r"\\(?:beta|alpha|gamma|delta|sigma|lambda|frac|sum|int|times|cdot|leq|geq|neq|approx|to|rightarrow)\b", t)]
            self.assertEqual(
                latex_ticks,
                [],
                f"{ref_path.name}: LaTeX expression trapped inside backticks: {latex_ticks}",
            )
            if not any(tag in ref_path.name for tag in ("eba3400", "eba3420", "eba2904")):
                prose_ticks = [
                    t for t in ticks
                    if not re.search(r"\.(?:pdf|md|svg|png|webp|css|py|json|html|js)\b|[=<>_{}\[\]\\]", t, re.I)
                ]
                self.assertLessEqual(
                    len(prose_ticks),
                    120,
                    f"{ref_path.name}: excessive prose backtick spam ({len(prose_ticks)} inline code spans)",
                )
        # 2. No question bank may contain unescaped currency pairs ($1,200/seat ... $950/seat) that break KaTeX
        for bank_path in sorted((pack_static / "courses").glob("*.json")):
            bank = json.loads(bank_path.read_text(encoding="utf-8"))
            for q in bank.get("questions", []):
                for field in ("promptMarkdown", "contextMarkdown", "solutionMarkdown", "pitfall"):
                    val = q.get(field) or ""
                    if not isinstance(val, str):
                        continue
                    stripped = re.sub(r"```[\s\S]*?```|`[^`\n]+`", "", val)
                    for ln in stripped.splitlines():
                        self.assertIsNone(
                            re.search(r"(?<!\\)\$\d[\d,.]*(?:[/\s][^\n$]{2,140})(?<!\\)\$\d", ln),
                            f"{bank_path.name} {q.get('id')}.{field}: unescaped currency pair risks KaTeX corruption: {ln[:120]}",
                        )


if __name__ == "__main__":
    unittest.main()
