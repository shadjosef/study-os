"""Tests for normalized international grade shards and SEO page generation."""
from __future__ import annotations

import json
from pathlib import Path
import re
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))

import intl_seo_pages  # noqa: E402


class InternationalGradesTests(unittest.TestCase):
    def test_grade_shards_manifest_and_schema(self) -> None:
        gdir = ROOT / "app" / "public" / "data" / "grades"
        idx_path = gdir / "index.json"
        self.assertTrue(idx_path.is_file(), "index.json must exist")
        idx = json.loads(idx_path.read_text(encoding="utf-8"))
        self.assertGreaterEqual(idx["totalShards"], 12)
        self.assertGreaterEqual(idx["totalCourses"], 2500)
        self.assertIn("norway", idx["baselines"])
        self.assertIn("biOslo", idx["baselines"])
        self.assertIn("uia", idx["baselines"])

        shard_ids = {s["shardId"] for s in idx["shards"]}
        for required in (
            "no", "ca-ubc", "us-uiuc", "us-utexas", "us-purdue", "us-ucsb", "us-umd",
            "uk-programs", "dk-programs", "de-programs", "nl-programs", "au-programs",
        ):
            self.assertIn(required, shard_ids)
            sp = gdir / f"{required}.json"
            self.assertTrue(sp.is_file(), f"Missing shard file {sp}")
            data = json.loads(sp.read_text(encoding="utf-8"))
            self.assertGreater(len(data["courses"]), 0, f"Empty shard {required}")
            if required in ("uk-programs", "dk-programs", "de-programs", "nl-programs", "au-programs"):
                self.assertEqual(data["granularity"], "benchmark")
            else:
                self.assertEqual(data["granularity"], "course")
            for c in data["courses"][:20]:
                self.assertGreaterEqual(float(c["ectsNormalizedAvg"]), 0.0)
                self.assertLessEqual(float(c["ectsNormalizedAvg"]), 5.0)
                self.assertGreaterEqual(float(c["topBandPct"]), 0.0)
                self.assertLessEqual(float(c["topBandPct"]), 100.0)
                self.assertGreaterEqual(float(c["passRate"]), 0.0)
                self.assertLessEqual(float(c["passRate"]), 100.0)
                self.assertEqual(len(c["normDist"]), 6)

    def test_seo_css_stays_under_25kb(self) -> None:
        seo_css = ROOT / "app" / "public" / "seo.css"
        self.assertLessEqual(seo_css.stat().st_size, 25 * 1024, "seo.css must stay <= 25 KB")

    def test_generate_intl_seo_pages_enforces_seo_budgets(self) -> None:
        gdir = ROOT / "app" / "public" / "data" / "grades"
        with tempfile.TemporaryDirectory() as td:
            out = Path(td)
            entries = intl_seo_pages.generate_intl_seo_pages(
                out_dir=out,
                base="https://studyos.no",
                seo_css_root="./seo.css",
                seo_css_sub="../seo.css",
                i18n_js_root="./js/i18n.js",
                i18n_js_sub="../js/i18n.js",
                seo_theme_script="",
                today_iso="2026-12-06",
                grades_dir=gdir,
            )
            self.assertEqual(len(entries), 15)
            html_files = sorted(out.rglob("*.html"))
            self.assertEqual(len(html_files), 15)
            md_files = sorted(out.rglob("*.md"))
            self.assertEqual(len(md_files), 15)

            for hf in html_files:
                txt = hf.read_text(encoding="utf-8")
                m_title = re.search(r"<title>([^<]+)</title>", txt)
                m_desc = re.search(r'<meta name="description" content="([^"]+)"', txt)
                self.assertIsNotNone(m_title, f"Missing title in {hf}")
                self.assertIsNotNone(m_desc, f"Missing description in {hf}")
                title_plain = m_title.group(1).replace("&amp;", "&")
                desc_plain = m_desc.group(1).replace("&amp;", "&")
                self.assertLessEqual(len(title_plain), 60, f"Title > 60 in {hf}: {title_plain}")
                self.assertLessEqual(len(desc_plain), 160, f"Desc > 160 in {hf}: {desc_plain}")
                self.assertIn("application/ld+json", txt)
                self.assertIn("intl-grades.css", txt)


if __name__ == "__main__":
    unittest.main()
