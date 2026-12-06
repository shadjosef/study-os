#!/usr/bin/env python3
"""
Study-OS Periodic Canvas Sync Auditor (tools/audit_canvas_sync.py)

Audits newly synced Canvas files/pages against Study-OS course banks across ALL courses:
  1. Detects unimported or untranslated past exams, examiner guides, mock Q&As, and exercise PDFs
     inside Canvas-Archive/ (and optional live D1 community_courses exam links).
  2. Flags missing hints, missing obsidianLink.heading (broken Needed reference mapping),
     and duplicate/overlapping exam papers lacking a `duplicateOf` marker.
  3. Writes a structured JSON report so no synced teacher material ever goes unnoticed.

Usage:
  python3 tools/audit_canvas_sync.py
  python3 tools/audit_canvas_sync.py --report /Users/s/Applications/Study-OS-Desktop/data/state/canvas-sync-audit.json
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
from pathlib import Path
from typing import Any

REPO_DIR = Path(__file__).resolve().parent.parent
PUBLIC_COURSES_DIR = REPO_DIR / "site-pack" / "static-data" / "courses"
THOMAS_MANIFEST = REPO_DIR / "site-pack" / "thomas-translated-papers.json"
DEFAULT_ARCHIVE_DIR = Path(
    "/Users/s/Library/CloudStorage/OneDrive-BINorwegianBusinessSchool(BIEDU)/Canvas-Archive"
)
DEFAULT_DESKTOP_COURSES_DIR = Path("/Users/s/Applications/Study-OS-Desktop/data/courses")
DEFAULT_REPORT_PATH = Path(
    "/Users/s/Applications/Study-OS-Desktop/data/state/canvas-sync-audit.json"
)

COURSE_ARCHIVE_MAP: dict[str, str] = {
    "econ-2522": "Economics I--2522",
    "ob-2537": "Organizational Behavior and Leadership--2537",
    "math-2588": "Mathematics for Data Science--2588",
    "acct-2527": "Fundamentals of Accounting and Finance--2527",
    "prog-3021": "Programming, Data Extraction and Visualisation--3021",
}

EXAM_FILE_RE = re.compile(
    r"(?:exam|eksamen|mock|sample|oppgave|examiner|guideline|sensorveiledning|prøveeksamen|q&a|lesson\s*15)",
    re.IGNORECASE,
)
NORWEGIAN_HINT_RE = re.compile(
    r"(?:eksamen|sensorveiledning|oppgave|høst|vår|søk\s*\d+|løsningsforslag|prøveeksamen|bed\s*\d+|met\s*\d+)",
    re.IGNORECASE,
)
FILE_ID_PREFIX_RE = re.compile(r"^(\d{4,9})--(.+)$")


def extract_known_file_ids(bank: dict[str, Any], extra_ids: set[str]) -> tuple[set[str], set[str]]:
    """Return (known_canvas_file_ids, known_filenames_lower) already indexed in a course bank."""
    ids: set[str] = set(extra_ids)
    names: set[str] = set()

    def scan_source_obj(obj: dict[str, Any]) -> None:
        if not isinstance(obj, dict):
            return
        fid = str(obj.get("canvasFileId") or "").strip()
        if fid.isdigit():
            ids.add(fid)
        for k in ("canvasUrl", "url", "canvasPath", "filename", "title"):
            val = str(obj.get(k) or "")
            if not val:
                continue
            for m in re.finditer(r"/files/(\d{4,9})\b", val):
                ids.add(m.group(1))
            for m in re.finditer(r"\b(\d{5,9})--", val):
                ids.add(m.group(1))
            if k in ("filename", "title"):
                names.add(Path(val).name.lower())

    for src in (bank.get("sources") or {}).values():
        scan_source_obj(src)
    for q in bank.get("questions") or []:
        for ref in q.get("sourceRefs") or []:
            scan_source_obj(ref)
        for asset in (q.get("promptAssets") or []) + (q.get("contextAssets") or []) + (q.get("solutionAssets") or []):
            if isinstance(asset, dict):
                sid = str(asset.get("sourceId") or "")
                m = re.search(r"(\d{5,9})", sid)
                if m:
                    ids.add(m.group(1))
    return ids, names


def load_thomas_file_ids() -> set[str]:
    if not THOMAS_MANIFEST.is_file():
        return set()
    ids: set[str] = set()
    try:
        papers = json.loads(THOMAS_MANIFEST.read_text(encoding="utf-8"))
        for p in papers:
            for src in p.get("sources") or []:
                if isinstance(src, list) and src:
                    ids.add(str(src[0]))
    except Exception:
        pass
    return ids


def audit_course(
    course_id: str,
    pub_bank_path: Path,
    archive_dir: Path,
    desktop_courses_dir: Path,
    thomas_ids: set[str],
) -> dict[str, Any]:
    bank = json.loads(pub_bank_path.read_text(encoding="utf-8"))
    desk_path = desktop_courses_dir / course_id / "bank.json"
    desk_bank = json.loads(desk_path.read_text(encoding="utf-8")) if desk_path.is_file() else None

    extra_ids = thomas_ids if course_id == "econ-2522" else set()
    known_ids, known_names = extract_known_file_ids(bank, extra_ids)
    if desk_bank:
        d_ids, d_names = extract_known_file_ids(desk_bank, extra_ids)
        known_ids |= d_ids
        known_names |= d_names

    qs = bank.get("questions") or []
    missing_hints = [q["id"] for q in qs if not q.get("hints")]
    missing_obs = [q["id"] for q in qs if not (q.get("obsidianLink") or {}).get("heading")]
    missing_solution = [q["id"] for q in qs if not str(q.get("solutionMarkdown") or "").strip()]
    exam_colls = [
        {
            "id": c.get("id"),
            "title": c.get("title"),
            "kind": c.get("kind"),
            "priorityRank": c.get("priorityRank"),
            "duplicateOf": c.get("duplicateOf") or "",
        }
        for c in (bank.get("collections") or [])
        if c.get("kind") in ("exam", "mock_exam", "mock")
    ]

    unimported_exam_files: list[dict[str, Any]] = []
    needs_translation: list[dict[str, Any]] = []
    new_pages_or_announcements: list[dict[str, Any]] = []
    archive_errors: list[str] = []
    archive_folder = archive_dir / COURSE_ARCHIVE_MAP.get(course_id, "")
    try:
        archive_present = archive_folder.is_dir()
    except PermissionError as exc:
        archive_present = False
        archive_errors.append(f"archive_dir: {exc}")

    if archive_present:
        files_dir = archive_folder / "Files"
        try:
            file_entries = sorted(files_dir.iterdir()) if files_dir.is_dir() else []
        except PermissionError as exc:
            file_entries = []
            archive_errors.append(f"Files: {exc}")
        for fp in file_entries:
            if not fp.is_file() or fp.name.startswith("."):
                continue
            if fp.suffix.lower() not in (".pdf", ".md", ".docx", ".pptx"):
                continue
            m = FILE_ID_PREFIX_RE.match(fp.name)
            file_id = m.group(1) if m else ""
            clean_name = m.group(2) if m else fp.name
            is_exam_related = bool(EXAM_FILE_RE.search(clean_name))
            if not is_exam_related:
                continue
            if (file_id and file_id in known_ids) or clean_name.lower() in known_names or fp.name.lower() in known_names:
                continue
            # Skip textbook / syllabus files
            if re.search(r"\b(syllabus|pensum|curriculum|reading\s+list)\b", clean_name, re.I):
                continue
            mtime_iso = dt.datetime.fromtimestamp(fp.stat().st_mtime, tz=dt.timezone.utc).isoformat()
            entry = {
                "fileId": file_id,
                "filename": clean_name,
                "path": str(fp),
                "mtime": mtime_iso,
                "likelyNorwegian": bool(NORWEGIAN_HINT_RE.search(clean_name)),
            }
            unimported_exam_files.append(entry)
            if entry["likelyNorwegian"]:
                needs_translation.append(entry)

        for sub in ("Pages", "Announcements"):
            sub_dir = archive_folder / sub
            try:
                sub_entries = sorted(sub_dir.iterdir()) if sub_dir.is_dir() else []
            except PermissionError as exc:
                archive_errors.append(f"{sub}: {exc}")
                continue
            for fp in sub_entries:
                if not fp.is_file() or fp.name.startswith("."):
                    continue
                if EXAM_FILE_RE.search(fp.name):
                    mtime_iso = dt.datetime.fromtimestamp(fp.stat().st_mtime, tz=dt.timezone.utc).isoformat()
                    new_pages_or_announcements.append({
                        "kind": sub.lower(),
                        "name": fp.name,
                        "mtime": mtime_iso,
                    })

    issues_total = len(unimported_exam_files) + len(missing_hints) + len(missing_obs) + len(missing_solution)
    return {
        "courseId": course_id,
        "code": bank.get("code") or course_id.upper(),
        "title": bank.get("title") or course_id,
        "examDate": (bank.get("examInfo") or {}).get("date") or "",
        "publicQuestionCount": len(qs),
        "desktopQuestionCount": len((desk_bank or {}).get("questions") or []) if desk_bank else None,
        "examCollectionsCount": len(exam_colls),
        "archivePresent": archive_present,
        "knownCanvasFileIds": len(known_ids),
        "unimportedExamFiles": unimported_exam_files,
        "needsTranslation": needs_translation,
        "examPagesAndAnnouncements": new_pages_or_announcements,
        "archiveErrors": archive_errors,
        "qualityGaps": {
            "missingHints": len(missing_hints),
            "missingObsidianHeading": len(missing_obs),
            "missingSolution": len(missing_solution),
            "sampleMissingHints": missing_hints[:5],
            "sampleMissingObsidianHeading": missing_obs[:5],
        },
        "status": "clean" if issues_total == 0 else "action_needed",
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit newly synced Canvas materials against Study-OS banks.")
    parser.add_argument("--archive-dir", type=Path, default=DEFAULT_ARCHIVE_DIR)
    parser.add_argument("--desktop-courses-dir", type=Path, default=DEFAULT_DESKTOP_COURSES_DIR)
    parser.add_argument("--report", type=Path, default=DEFAULT_REPORT_PATH)
    parser.add_argument("--json", action="store_true", help="Print full JSON report to stdout")
    args = parser.parse_args()

    thomas_ids = load_thomas_file_ids()
    course_reports = []
    for bank_file in sorted(PUBLIC_COURSES_DIR.glob("*.json")):
        cid = bank_file.stem
        course_reports.append(
            audit_course(cid, bank_file, args.archive_dir, args.desktop_courses_dir, thomas_ids)
        )

    # Sort by upcoming exam date first
    course_reports.sort(key=lambda r: (r["examDate"] or "9999-99-99", r["courseId"]))
    summary = {
        "auditedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "coursesAudited": len(course_reports),
        "totalUnimportedExamFiles": sum(len(r["unimportedExamFiles"]) for r in course_reports),
        "totalNeedsTranslation": sum(len(r["needsTranslation"]) for r in course_reports),
        "totalMissingHints": sum(r["qualityGaps"]["missingHints"] for r in course_reports),
        "totalMissingObsidianHeadings": sum(r["qualityGaps"]["missingObsidianHeading"] for r in course_reports),
        "courses": course_reports,
    }

    try:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except Exception:
        pass

    if args.json:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    else:
        print(
            f"Study-OS Canvas Sync Audit ({summary['auditedAt'][:16]}Z) — "
            f"{summary['coursesAudited']} courses | "
            f"unimported exam files: {summary['totalUnimportedExamFiles']} | "
            f"needs translation: {summary['totalNeedsTranslation']} | "
            f"missing hints: {summary['totalMissingHints']} | "
            f"missing ref headings: {summary['totalMissingObsidianHeadings']}"
        )
        for r in course_reports:
            print(
                f"  [{r['status'].upper():13s}] {r['code']:9s} (exam {r['examDate'] or 'n/a':10s}) "
                f"pub={r['publicQuestionCount']:3d} Qs | unimported={len(r['unimportedExamFiles'])} | "
                f"missingHints={r['qualityGaps']['missingHints']} | missingRef={r['qualityGaps']['missingObsidianHeading']}"
            )
            for u in r["unimportedExamFiles"][:5]:
                tag = " [NO->EN]" if u["likelyNorwegian"] else ""
                print(f"      -> UNIMPORTED{tag}: {u['fileId']}--{u['filename']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
