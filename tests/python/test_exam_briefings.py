import unittest
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))

import generate_exam_briefings as geb  # noqa: E402


def make_synthetic_ob_bank():
    topics_by_id = {}
    qs_by_topic = {}
    qs_by_id = {}
    for num in range(1, 15):
        tid = str(num)
        topics_by_id[tid] = {"id": tid, "number": num, "title": f"Lesson {num}: OB Topic {num}"}
        tqs = []
        for idx in range(1, 5):
            qid = f"ob-2537:L{num}-Q{idx}"
            q = {
                "id": qid,
                "topicId": tid,
                "kind": "mcq",
                "origin": "original_exam" if idx == 1 else "mock_exam",
                "title": f"Mock Q{idx} for Lesson {num}",
                "promptMarkdown": f"Question prompt for Lesson {num} item {idx}",
                "tags": ["mcq"],
            }
            tqs.append(q)
            qs_by_id[qid] = q
        # Include 1 legacy written question on Lesson 12 to prove MCQ-only drill filtering
        if num == 12:
            wq = {
                "id": "ob-2537:L12-WRITTEN",
                "topicId": tid,
                "kind": "written",
                "origin": "original_exercise",
                "title": "Legacy Written Q",
                "promptMarkdown": "Write an essay.",
                "tags": ["written"],
            }
            tqs.append(wq)
            qs_by_id[wq["id"]] = wq
        qs_by_topic[tid] = tqs
    return topics_by_id, qs_by_id, qs_by_topic


class TestExamBriefings(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        bank_path = ROOT / "data" / "courses" / "ob-2537" / "bank.json"
        if bank_path.exists():
            _, cls.topics_by_id, cls.qs_by_topic = geb.load_bank(bank_path)
            cls.qs_by_id = {q["id"]: q for tlist in cls.qs_by_topic.values() for q in tlist}
        else:
            cls.topics_by_id, cls.qs_by_id, cls.qs_by_topic = make_synthetic_ob_bank()

    def test_cohort_filter_excludes_other_schools_and_empty_ghosts(self):
        ok_uia, r_uia = geb.should_receive_briefing({"school": "UiA", "activity": ""}, {"progress": {"records": {}}}, "ob-2537", "EXC 3460")
        self.assertFalse(ok_uia)
        self.assertIn("other_school", r_uia)

        ok_ghost, _ = geb.should_receive_briefing({"school": "", "activity": ""}, {}, "ob-2537", "EXC 3460")
        self.assertFalse(ok_ghost)

        ok_bi, r_bi = geb.should_receive_briefing({"school": "BI Oslo", "activity": ""}, {}, "ob-2537", "EXC 3460")
        self.assertTrue(ok_bi)
        self.assertEqual(r_bi, "bi_oslo_student")

        ok_act, r_act = geb.should_receive_briefing(
            {"school": "", "activity": "Exam · EXC 3460 · OB & Leadership"}, {}, "ob-2537", "EXC 3460"
        )
        self.assertTrue(ok_act)
        self.assertEqual(r_act, "course_activity")

    def test_ob_tailored_briefing_prioritizes_revisit_and_mcq_only_drills(self):
        t12_mcqs = [q for q in self.qs_by_topic["12"] if q.get("kind") == "mcq"]
        t6_mcqs = [q for q in self.qs_by_topic["6"] if q.get("kind") == "mcq"]
        payload = {
            "progress": {
                "records": {
                    t12_mcqs[0]["id"]: {"status": "revisit", "attemptCount": 2},
                    t12_mcqs[1]["id"]: {"status": "revisit", "attemptCount": 1},
                    t6_mcqs[0]["id"]: {"status": "done", "attemptCount": 1},
                }
            }
        }
        b = geb.build_user_briefing(
            {"nickname": "TestStudent", "accuracy": 72, "completed": 50},
            payload,
            self.topics_by_id,
            self.qs_by_id,
            self.qs_by_topic,
            "ob-2537",
            "EXC 3460",
        )
        self.assertEqual(b["courseId"], "ob-2537")
        self.assertEqual(b["topicLabel"], "Lesson")
        self.assertEqual(b["gaps"][0]["topicId"], "12")
        self.assertEqual(b["gaps"][0]["gapKind"], "fix_first")
        self.assertIsNotNone(b["examRules"])
        self.assertIn("I prefer not to answer", b["examRules"]["warning"])
        self.assertGreaterEqual(len(b["drillQuestionIds"]), 10)
        for qid in b["drillQuestionIds"]:
            self.assertEqual(self.qs_by_id[qid].get("kind"), "mcq")
        self.assertIn(t12_mcqs[0]["id"], b["drillQuestionIds"])

    def test_ob_generic_fallback_for_zero_progress_bi_student(self):
        b = geb.build_user_briefing(
            {"nickname": "NewBI", "accuracy": 0, "completed": 0},
            {},
            self.topics_by_id,
            self.qs_by_id,
            self.qs_by_topic,
            "ob-2537",
            "EXC 3460",
        )
        self.assertEqual(b["stats"]["courseDone"], 0)
        self.assertEqual(len(b["gaps"]), 4)
        self.assertEqual(len(b["modelAnswers"]), 4)
        self.assertEqual(len(b["drillQuestionIds"]), 12)
        self.assertIn("survival briefing", b["headline"].lower())


if __name__ == "__main__":
    unittest.main()
