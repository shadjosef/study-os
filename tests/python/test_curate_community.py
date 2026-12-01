import unittest
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(ROOT / "tools"))

import curate_community as cc


class CurateCommunityTests(unittest.TestCase):
    def test_validate_sheet_markdown_accepts_clean_sheet(self):
        md = (
            "# BE-111 — Innføring i finansregnskap\n\n"
            "## Emneoversikt\n\n"
            "| # | Tema | Formler |\n|---|---|---|\n"
            "| 1 | Balanse | $E = EK + G$ |\n\n"
            "## Tema 1: Balanse og resultat\n\n"
            "Alle eiendeler finansieres av egenkapital eller gjeld.\n\n"
            "$$\\text{Eiendeler} = \\text{Egenkapital} + \\text{Gjeld}$$\n\n"
            "## Eksamensstrategi & vanlige feller\n\n"
            + ("Husk periodisering og skille mellom kostnad og utbetaling. " * 6)
        )
        ok, errs, stats = cc.validate_sheet_markdown(md)
        self.assertTrue(ok, f"Expected valid sheet, got errors: {errs}")
        self.assertTrue(stats["hasTable"])
        self.assertGreaterEqual(stats["h2Count"], 3)

    def test_validate_sheet_rejects_watermark_and_unbalanced_math(self):
        bad_wm = "# Title\n\n## A\n## B\n## C\nDownloaded by Ola (ola@uia.no) lOMoARcPSD from Studocu. " + ("text " * 100)
        ok, errs, _ = cc.validate_sheet_markdown(bad_wm)
        self.assertFalse(ok)
        self.assertTrue(any("watermark" in e.lower() for e in errs))

        bad_math = "# Title\n\n## A\n## B\n## C\n$$x + y = 1\n" + ("valid explanation line. " * 25)
        ok2, errs2, _ = cc.validate_sheet_markdown(bad_math)
        self.assertFalse(ok2)
        self.assertTrue(any("unbalanced" in e.lower() for e in errs2))

    def test_validate_synthetic_set_scores_and_guards(self):
        good_set = {
            "questions": [
                {
                    "title": "Balanse",
                    "kind": "mcq",
                    "topic": "Balanse",
                    "promptMarkdown": "Hvilken ligning beskriver alltid balansen i finansregnskap?",
                    "options": ["Eiendeler = Egenkapital + Gjeld", "Inntekt = Kostnad", "Gjeld = Kontanter", "Resultat = Balanse"],
                    "answerIndex": 0,
                    "hint": "Tenk på finansiering av eiendeler.",
                    "solutionMarkdown": "Grunnligningen er alltid Eiendeler = Egenkapital + Gjeld fordi hver krone i eiendeler er finansiert av eiere eller kreditorer.",
                },
                {
                    "title": "Avskrivning",
                    "kind": "calculation",
                    "topic": "Avskrivninger",
                    "promptMarkdown": "En maskin kjøpes for 120 000 kr, restverdi 20 000 kr, levetid 5 år. Beregn årlig lineær avskrivning.",
                    "wiseflowFields": [{"id": "dep", "label": "Årlig avskrivning", "expected": 20000, "points": 4}],
                    "hint": "(Kostpris − Restverdi) / Levetid.",
                    "solutionMarkdown": "Lineær avskrivning per år er $(120\\,000 - 20\\,000) / 5 = 20\\,000$ kr per år gjennom hele levetiden.",
                },
                {
                    "title": "Periodisering",
                    "kind": "written",
                    "topic": "Periodisering",
                    "promptMarkdown": "Forklar forskjellen på en utbetaling og en kostnad i finansregnskapet med et kort eksempel.",
                    "hint": "Sammenstillingsprinsippet handler om når ressursen forbrukes.",
                    "solutionMarkdown": "En utbetaling skjer når penger forlater bankkontoen, mens en kostnad regnskapsføres i perioden ressursen faktisk forbrukes (f.eks. forskuddsbetalt husleie).",
                },
            ]
        }
        ok, errs, stats = cc.validate_synthetic_set(good_set)
        self.assertTrue(ok, f"Expected valid synthetic set, got {errs}")
        self.assertGreaterEqual(stats["score"], 70)
        self.assertEqual(stats["count"], 3)

    def test_normalize_topic_fingerprint_collapses_noise_and_preserves_norwegian(self):
        self.assertEqual(cc.normalize_topic_fingerprint("Week 1: Balance Sheet (2026)"), "balance sheet")
        self.assertEqual(cc.normalize_topic_fingerprint("Module 1 - Balance Sheet 2027.pdf"), "balance sheet")
        self.assertEqual(cc.normalize_topic_fingerprint("1. Balance Sheet slides"), "balance sheet")
        self.assertEqual(cc.normalize_topic_fingerprint("Lecture_1_Balance_Sheet_2026.pdf"), "balance sheet")
        self.assertEqual(cc.normalize_topic_fingerprint("Forelesning 1: Balance Sheet (H26)"), "balance sheet")

        no_2026 = cc.normalize_topic_fingerprint("Uke 3: Årsregnskap, særskilt skatt og nøkkeltall (2026)")
        no_2027 = cc.normalize_topic_fingerprint("Modul 3 - Årsregnskap, særskilt skatt og nøkkeltall 2027.pptx")
        self.assertEqual(no_2026, "årsregnskap særskilt skatt og nøkkeltall")
        self.assertEqual(no_2027, no_2026)
        self.assertTrue(all(ch in no_2026 for ch in ("æ", "ø", "å")))

        self.assertEqual(cc.normalize_topic_fingerprint("1.2 Supply and Demand"), "supply and demand")
        self.assertEqual(cc.normalize_topic_fingerprint("Partial Derivatives"), "partial derivatives")
        self.assertEqual(cc.normalize_topic_fingerprint("Kapitalverdimodellen (CAPM)"), "kapitalverdimodellen capm")
        self.assertEqual(cc.normalize_topic_fingerprint("Labor Market Equilibrium"), "labor market equilibrium")
        self.assertEqual(cc.normalize_topic_fingerprint("Deling av overskudd"), "deling av overskudd")
        self.assertNotEqual(
            cc.normalize_topic_fingerprint("Balance Sheet"),
            cc.normalize_topic_fingerprint("Income Statement"),
        )
        self.assertEqual(cc.normalize_topic_fingerprint(""), "")
        self.assertEqual(cc.normalize_topic_fingerprint("   "), "")

    def test_compute_topic_delta_ignores_2026_to_2027_renames(self):
        covered_2026 = [
            "Week 1: Balance Sheet (2026)",
            "Week 2: Income Statement 2026",
            "Week 3: Cash Flow Analysis (H26)",
            "Week 4: Financial Ratios slides",
            "Uke 5: Årsregnskap og nøkkeltall (2026)",
        ]
        synced_2027 = [
            "Module 1 - Balance Sheet 2027.pdf",
            "Lecture_2_Income_Statement_2027.pptx",
            "3. Cash Flow Analysis Vår 27",
            "4. Financial Ratios handout",
            "Modul 5 - Årsregnskap og nøkkeltall 2027.pdf",
        ]
        diff = cc.compute_topic_delta(synced_2027, covered_2026)
        self.assertFalse(diff["needsSyllabusUpdate"])
        self.assertEqual(diff["addedTopics"], [])
        self.assertEqual(diff["addedCount"], 0)
        self.assertEqual(diff["coveredCount"], 5)
        self.assertEqual(diff["deltaPct"], 0.0)

    def test_compute_topic_delta_triggers_on_20pct_or_two_distinct_new_topics(self):
        # Case 1: >= 20% via 1 new topic out of 4 covered (25%) -> needsSyllabusUpdate == True
        covered_4 = [
            "Week 1: Balance Sheet (2026)",
            "Week 2: Income Statement (2026)",
            "Week 3: Cash Flow Analysis (2026)",
            "Week 4: Financial Ratios (2026)",
        ]
        diff_pct = cc.compute_topic_delta(
            [
                "Module 1 - Balance Sheet 2027.pdf",
                "Module 2 - Income Statement 2027.pdf",
                "Module 3 - Cash Flow Analysis 2027.pdf",
                "Module 4 - Financial Ratios 2027.pdf",
                "IFRS 18 Presentation",
            ],
            covered_4,
        )
        self.assertTrue(diff_pct["needsSyllabusUpdate"])
        self.assertEqual(diff_pct["addedTopics"], ["IFRS 18 Presentation"])
        self.assertEqual(diff_pct["addedCount"], 1)
        self.assertGreaterEqual(diff_pct["deltaPct"], 0.20)

        # Case 2: >= 2 distinct new topics even when deltaPct < 20% (2 / 12 = 16.7%)
        covered_12 = [f"Week {i}: Core Topic {chr(64 + i)} (2026)" for i in range(1, 13)]
        synced_12_plus_1 = [f"Module {i} - Core Topic {chr(64 + i)} 2027.pdf" for i in range(1, 13)] + [
            "AI Governance",
        ]
        diff_below = cc.compute_topic_delta(synced_12_plus_1, covered_12)
        self.assertFalse(diff_below["needsSyllabusUpdate"])
        self.assertEqual(diff_below["addedTopics"], ["AI Governance"])
        self.assertLess(diff_below["deltaPct"], 0.20)

        synced_12_plus_2 = synced_12_plus_1 + [
            "IFRS 18 Presentation",
            "Week 14: AI Governance (2027) slides",  # duplicate fingerprint of AI Governance
        ]
        diff_two = cc.compute_topic_delta(synced_12_plus_2, covered_12)
        self.assertTrue(diff_two["needsSyllabusUpdate"])
        self.assertEqual(diff_two["addedTopics"], ["AI Governance", "IFRS 18 Presentation"])
        self.assertEqual(diff_two["addedCount"], 2)
        self.assertEqual(diff_two["coveredCount"], 12)
        self.assertLess(diff_two["deltaPct"], 0.20)

        # Case 3: Empty covered_topics -> needsSyllabusUpdate == False
        diff_empty = cc.compute_topic_delta(["AI Governance", "IFRS 18 Presentation"], [])
        self.assertFalse(diff_empty["needsSyllabusUpdate"])
        self.assertEqual(diff_empty["coveredCount"], 0)
        self.assertEqual(diff_empty["addedTopics"], ["AI Governance", "IFRS 18 Presentation"])


if __name__ == "__main__":
    unittest.main()
