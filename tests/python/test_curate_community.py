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


if __name__ == "__main__":
    unittest.main()
