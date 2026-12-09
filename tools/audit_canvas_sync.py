#!/usr/bin/env python3
"""
Study-OS Periodic Canvas Sync & Source Lineage Auditor (tools/audit_canvas_sync.py)

Backtracks every synced Canvas file/page/announcement against Study-OS course banks,
Reference Sheets, and Exam Priority coverage across ALL courses (Autumn & Spring):
  1. Maintains a persistent timestamped file ledger (`source_lineage.json`) recording
     `firstSeenAt` (never overwritten), `lastSeenAt`, `mtime`, `sizeBytes`, and coverage
     flags so you can backtrack exactly when new teacher files entered Study-OS.
  2. Auto-detects unimported/untranslated past exams, examiner guides, mock Q&As, and
     lecture PDFs across Canvas-Archive/ (auto-matching both Autumn & Spring courses).
  3. Compares Canvas file timestamps against each course's Reference Sheet (`updatedAt`)
     to flag stale sheets needing a refresh.
  4. Audits Exam Priority coverage across every syllabus topic (flagging uncovered topics).
  5. Optional `--cloud` mode pulls live Cloudflare D1 `/admin/lineage` deltas & stale
     Community Reference Sheets into the same structured report.

Usage:
  python3 tools/audit_canvas_sync.py
  python3 tools/audit_canvas_sync.py --cloud --days 30
  python3 tools/audit_canvas_sync.py --report /Users/s/Applications/Study-OS-Desktop/data/state/canvas-sync-audit.json
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

REPO_DIR = Path(__file__).resolve().parent.parent
PUBLIC_STATIC_DIR = REPO_DIR / "site-pack" / "static-data"
PUBLIC_COURSES_DIR = PUBLIC_STATIC_DIR / "courses"
PUBLIC_BOOTSTRAP_PATH = PUBLIC_STATIC_DIR / "bootstrap.json"
THOMAS_MANIFEST = REPO_DIR / "site-pack" / "thomas-translated-papers.json"
DEFAULT_VAULT_COURSES_DIR = Path(
    "/Users/s/Library/CloudStorage/OneDrive-BINorwegianBusinessSchool(BIEDU)/Study-OS-Vault/courses"
)
LEGACY_ARCHIVE_DIR = Path(
    "/Users/s/Library/CloudStorage/OneDrive-BINorwegianBusinessSchool(BIEDU)/Canvas-Archive"
)
DEFAULT_ARCHIVE_DIR = (
    DEFAULT_VAULT_COURSES_DIR if DEFAULT_VAULT_COURSES_DIR.is_dir() else LEGACY_ARCHIVE_DIR
)
DEFAULT_DESKTOP_COURSES_DIR = Path("/Users/s/Applications/Study-OS-Desktop/data/courses")
DEFAULT_STATE_DIR = Path("/Users/s/Applications/Study-OS-Desktop/data/state")
DEFAULT_REPORT_PATH = DEFAULT_STATE_DIR / "canvas-sync-audit.json"
DEFAULT_LINEAGE_PATH = DEFAULT_STATE_DIR / "source_lineage.json"
DEFAULT_CLOUD_API = "https://shadjosef-study-os.shadjosef-study-os.workers.dev"
DEFAULT_ADMIN_TOKEN_FILE = Path.home() / ".study-os-admin-token"

COURSE_ARCHIVE_MAP: dict[str, str] = {
    "econ-2522": "Economics I--2522",
    "ob-2537": "Organizational Behavior and Leadership--2537",
    "math-2588": "Mathematics for Data Science--2588",
    "acct-2527": "Fundamentals of Accounting and Finance--2527",
    "prog-3021": "Programming, Data Extraction and Visualisation--3021",
}

EXAM_FILE_RE = re.compile(
    r"(?:exam|eksamen|mock|sample|oppgave|examiner|guideline|sensorveiledning|prøveeksamen|proveeksamen|q&a|lesson\s*15)",
    re.IGNORECASE,
)
NORWEGIAN_HINT_RE = re.compile(
    r"(?:eksamen|sensorveiledning|oppgave|høst|vår|søk\s*\d+|løsningsforslag|prøveeksamen|bed\s*\d+|met\s*\d+)",
    re.IGNORECASE,
)
FILE_ID_PREFIX_RE = re.compile(r"^(\d{4,9})--(.+)$")
OFFICIAL_PRIORITY_ORIGINS = {"past_exam", "tutoring", "lecture", "exercise", "reading", "reading_submission", "course_exercise", "assignment"}


def _parse_iso_ts(raw: str) -> float:
    s = str(raw or "").strip()
    if not s:
        return 0.0
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        s = f"{s}T23:59:59+00:00"
    try:
        parsed = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.timestamp()
    except ValueError:
        return 0.0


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


def load_reference_index(bootstrap_path: Path = PUBLIC_BOOTSTRAP_PATH) -> dict[str, dict[str, Any]]:
    """Map courseId -> reference sheet metadata from bootstrap.json."""
    out: dict[str, dict[str, Any]] = {}
    if not bootstrap_path.is_file():
        return out
    try:
        boot = json.loads(bootstrap_path.read_text(encoding="utf-8"))
        for r in boot.get("references") or []:
            cid = str(r.get("courseId") or "").strip()
            if cid and cid not in out:
                out[cid] = r
    except Exception:
        pass
    return out


def resolve_archive_folder(course_id: str, bank: dict[str, Any], archive_dir: Path) -> Path | None:
    """Resolve explicit or auto-matched Study-OS-Vault / Canvas-Archive directory for Autumn & Spring courses."""
    scan_root = archive_dir / "courses" if (archive_dir / "courses").is_dir() else archive_dir
    mapped = COURSE_ARCHIVE_MAP.get(course_id)
    if mapped:
        cand = scan_root / mapped
        try:
            if cand.is_dir():
                return cand
        except PermissionError:
            return cand
    try:
        if not scan_root.is_dir():
            return None
        claimed_folders = set(COURSE_ARCHIVE_MAP.values())
        code_norm = re.sub(r"[^a-z0-9]", "", str(bank.get("code") or "").lower())
        title_norm = re.sub(r"[^a-z0-9]", "", str(bank.get("title") or "").lower())
        suffix_id = course_id.split("-")[-1] if "-" in course_id else ""
        # Exact Canvas course-ID suffix match works cleanly across both Study-OS-Vault and Canvas-Archive
        if suffix_id.isdigit() and len(suffix_id) >= 4:
            for d in sorted(scan_root.iterdir()):
                if d.is_dir() and not d.name.startswith(".") and d.name.endswith(f"--{suffix_id}"):
                    return d
        for d in sorted(scan_root.iterdir()):
            if not d.is_dir() or d.name.startswith(".") or d.name in claimed_folders:
                continue
            dn = re.sub(r"[^a-z0-9]", "", d.name.lower())
            if code_norm and len(code_norm) >= 5 and code_norm in dn:
                return d
            if title_norm and len(title_norm) >= 12 and dn.startswith(title_norm[:20]):
                return d
    except PermissionError:
        return None
    return None


def compute_exam_priority_coverage(bank: dict[str, Any]) -> dict[str, Any]:
    """Audit how many syllabus topics have Exam Priority questions (official or syllabus-gap)."""
    topics = bank.get("topics") or []
    qs = bank.get("questions") or []
    col_by_id = {c.get("id"): c for c in (bank.get("collections") or []) if isinstance(c, dict)}

    official_by_topic: dict[str, int] = {}
    ai_by_topic: dict[str, int] = {}
    for q in qs:
        tid = str(q.get("topicId") or "")
        if not tid:
            continue
        col = col_by_id.get(q.get("collectionId")) or {}
        origin = str(q.get("origin") or col.get("kind") or "").lower()
        is_synth = bool(q.get("synthetic") or (q.get("provenance") or {}).get("synthetic") or origin in ("mock_exam", "synthetic_drill"))
        if not is_synth and (origin in OFFICIAL_PRIORITY_ORIGINS or origin in ("exam", "past_exam")):
            official_by_topic[tid] = official_by_topic.get(tid, 0) + 1
        else:
            ai_by_topic[tid] = ai_by_topic.get(tid, 0) + 1

    uncovered_topics: list[dict[str, str]] = []
    syllabus_gap_topics: list[dict[str, str]] = []
    official_covered = 0
    for t in topics:
        tid = str(t.get("id") or "")
        title = str(t.get("title") or f"Topic {tid}")
        if official_by_topic.get(tid, 0) > 0:
            official_covered += 1
        elif ai_by_topic.get(tid, 0) > 0:
            syllabus_gap_topics.append({"topicId": tid, "title": title})
        else:
            uncovered_topics.append({"topicId": tid, "title": title})

    return {
        "totalTopics": len(topics),
        "officialPriorityTopics": official_covered,
        "syllabusGapTopicsCount": len(syllabus_gap_topics),
        "uncoveredTopicsCount": len(uncovered_topics),
        "uncoveredTopics": uncovered_topics[:10],
    }


def load_lineage_ledger(path: Path) -> dict[str, Any]:
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("files"), dict):
                return data
        except Exception:
            pass
    return {"version": 1, "createdAt": dt.datetime.now(dt.timezone.utc).isoformat(), "updatedAt": "", "files": {}, "events": []}


def save_lineage_ledger(path: Path, ledger: dict[str, Any], now_iso: str) -> None:
    ledger["updatedAt"] = now_iso
    ledger["events"] = list(ledger.get("events") or [])[-200:]
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.{os.getpid()}.tmp"
    tmp.write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def audit_course(
    course_id: str,
    pub_bank_path: Path,
    archive_dir: Path,
    desktop_courses_dir: Path,
    thomas_ids: set[str],
    ref_meta: dict[str, Any] | None = None,
    ledger: dict[str, Any] | None = None,
    now_iso: str = "",
) -> dict[str, Any]:
    now_iso = now_iso or dt.datetime.now(dt.timezone.utc).isoformat()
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

    sheet_updated_at = str((ref_meta or {}).get("updatedAt") or "")
    sheet_ts = _parse_iso_ts(sheet_updated_at)

    unimported_exam_files: list[dict[str, Any]] = []
    needs_translation: list[dict[str, Any]] = []
    new_pages_or_announcements: list[dict[str, Any]] = []
    newly_discovered_files: list[dict[str, Any]] = []
    newer_than_sheet_files: list[dict[str, Any]] = []
    archive_errors: list[str] = []

    archive_folder = resolve_archive_folder(course_id, bank, archive_dir)
    try:
        archive_present = bool(archive_folder and archive_folder.is_dir())
    except PermissionError as exc:
        archive_present = False
        archive_errors.append(f"archive_dir: {exc}")

    ledger_files = ledger["files"] if isinstance(ledger, dict) and isinstance(ledger.get("files"), dict) else None
    total_archive_files = 0

    if archive_present and archive_folder is not None:
        files_dir = next(
            (archive_folder / name for name in ("files", "Files") if (archive_folder / name).is_dir()),
            archive_folder / "Files",
        )
        try:
            file_entries = sorted(files_dir.iterdir()) if files_dir.is_dir() else []
        except PermissionError as exc:
            file_entries = []
            archive_errors.append(f"Files: {exc}")
        for fp in file_entries:
            if not fp.is_file() or fp.name.startswith("."):
                continue
            if fp.suffix.lower() not in (".pdf", ".md", ".docx", ".pptx", ".ipynb", ".py"):
                continue
            total_archive_files += 1
            m = FILE_ID_PREFIX_RE.match(fp.name)
            file_id = m.group(1) if m else ""
            clean_name = m.group(2) if m else fp.name
            stat = fp.stat()
            mtime_ts = stat.st_mtime
            mtime_iso = dt.datetime.fromtimestamp(mtime_ts, tz=dt.timezone.utc).isoformat()
            is_exam_related = bool(EXAM_FILE_RE.search(clean_name))
            is_syllabus = bool(re.search(r"\b(syllabus|pensum|curriculum|reading\s+list)\b", clean_name, re.I))
            in_bank = bool((file_id and file_id in known_ids) or clean_name.lower() in known_names or fp.name.lower() in known_names)
            newer_than_sheet = bool(sheet_ts > 0 and mtime_ts > sheet_ts + 3600)

            l_key = f"{course_id}::file::{file_id or fp.name.lower()}"
            first_seen_at = now_iso
            is_new_discovery = False
            if ledger_files is not None:
                prev_rec = ledger_files.get(l_key)
                if isinstance(prev_rec, dict) and prev_rec.get("firstSeenAt"):
                    first_seen_at = str(prev_rec["firstSeenAt"])
                else:
                    is_new_discovery = True
                ledger_files[l_key] = {
                    "courseId": course_id,
                    "kind": "file",
                    "fileId": file_id,
                    "filename": clean_name,
                    "sizeBytes": stat.st_size,
                    "mtime": mtime_iso,
                    "firstSeenAt": first_seen_at,
                    "lastSeenAt": now_iso,
                    "isExamRelevant": is_exam_related or is_syllabus,
                    "inBank": in_bank,
                    "newerThanSheet": newer_than_sheet,
                }
                if is_new_discovery:
                    newly_discovered_files.append({
                        "fileId": file_id,
                        "filename": clean_name,
                        "mtime": mtime_iso,
                        "firstSeenAt": first_seen_at,
                        "isExamRelevant": is_exam_related or is_syllabus,
                        "inBank": in_bank,
                    })

            if newer_than_sheet and (is_exam_related or is_syllabus or not in_bank):
                newer_than_sheet_files.append({
                    "fileId": file_id,
                    "filename": clean_name,
                    "mtime": mtime_iso,
                    "firstSeenAt": first_seen_at,
                    "inBank": in_bank,
                })

            if not is_exam_related or in_bank or is_syllabus:
                continue
            entry = {
                "fileId": file_id,
                "filename": clean_name,
                "path": str(fp),
                "mtime": mtime_iso,
                "firstSeenAt": first_seen_at,
                "likelyNorwegian": bool(NORWEGIAN_HINT_RE.search(clean_name)),
            }
            unimported_exam_files.append(entry)
            if entry["likelyNorwegian"]:
                needs_translation.append(entry)

        for sub in ("Pages", "Announcements"):
            sub_dir = next(
                (archive_folder / name for name in (sub.lower(), sub) if (archive_folder / name).is_dir()),
                archive_folder / sub,
            )
            try:
                sub_entries = sorted(sub_dir.iterdir()) if sub_dir.is_dir() else []
            except PermissionError as exc:
                archive_errors.append(f"{sub}: {exc}")
                continue
            for fp in sub_entries:
                if not fp.is_file() or fp.name.startswith("."):
                    continue
                if EXAM_FILE_RE.search(fp.name):
                    mtime_ts = fp.stat().st_mtime
                    mtime_iso = dt.datetime.fromtimestamp(mtime_ts, tz=dt.timezone.utc).isoformat()
                    l_key = f"{course_id}::{sub.lower()}::{fp.name.lower()}"
                    first_seen_at = now_iso
                    if ledger_files is not None:
                        prev_rec = ledger_files.get(l_key)
                        if isinstance(prev_rec, dict) and prev_rec.get("firstSeenAt"):
                            first_seen_at = str(prev_rec["firstSeenAt"])
                        ledger_files[l_key] = {
                            "courseId": course_id,
                            "kind": sub.lower(),
                            "filename": fp.name,
                            "mtime": mtime_iso,
                            "firstSeenAt": first_seen_at,
                            "lastSeenAt": now_iso,
                            "isExamRelevant": True,
                        }
                    new_pages_or_announcements.append({
                        "kind": sub.lower(),
                        "name": fp.name,
                        "mtime": mtime_iso,
                        "firstSeenAt": first_seen_at,
                    })

    if ledger is not None and newly_discovered_files:
        ledger.setdefault("events", []).append({
            "at": now_iso,
            "courseId": course_id,
            "addedFilesCount": len(newly_discovered_files),
            "sample": [f["filename"] for f in newly_discovered_files[:8]],
        })

    priority_cov = compute_exam_priority_coverage(bank)
    sheet_stale = bool(ref_meta and len(newer_than_sheet_files) > 0)
    issues_total = (
        len(unimported_exam_files)
        + len(missing_hints)
        + len(missing_obs)
        + len(missing_solution)
        + priority_cov["uncoveredTopicsCount"]
        + (1 if sheet_stale else 0)
    )
    return {
        "courseId": course_id,
        "code": bank.get("code") or course_id.upper(),
        "title": bank.get("title") or course_id,
        "semester": bank.get("semester") or "",
        "examDate": (bank.get("examInfo") or {}).get("date") or "",
        "publicQuestionCount": len(qs),
        "desktopQuestionCount": len((desk_bank or {}).get("questions") or []) if desk_bank else None,
        "examCollectionsCount": len(exam_colls),
        "archivePresent": archive_present,
        "totalArchiveFiles": total_archive_files,
        "knownCanvasFileIds": len(known_ids),
        "newlyDiscoveredFiles": newly_discovered_files,
        "unimportedExamFiles": unimported_exam_files,
        "needsTranslation": needs_translation,
        "examPagesAndAnnouncements": new_pages_or_announcements,
        "sheetFreshness": {
            "hasReferenceSheet": bool(ref_meta),
            "sheetFile": (ref_meta or {}).get("file") or "",
            "sheetUpdatedAt": sheet_updated_at,
            "newerCanvasFilesCount": len(newer_than_sheet_files),
            "newerCanvasFiles": newer_than_sheet_files[:10],
            "sheetStale": sheet_stale,
        },
        "examPriorityCoverage": priority_cov,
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


def fetch_cloud_lineage(api_base: str, token: str, days: int = 30) -> dict[str, Any]:
    if not token:
        return {"ok": False, "error": "Missing STUDY_OS_ADMIN_TOKEN (~/.study-os-admin-token)."}
    req = urllib.request.Request(
        f"{api_base.rstrip('/')}/admin/lineage?days={max(1, int(days))}",
        headers={
            "Authorization": f"Bearer {token}",
            "Origin": "https://studyos.no",
            "Accept": "application/json",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return {"ok": False, "error": f"HTTP {exc.code}"}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit newly synced Canvas materials & lineage against Study-OS banks, Reference Sheets, and Exam Priority.")
    parser.add_argument("--archive-dir", type=Path, default=DEFAULT_ARCHIVE_DIR)
    parser.add_argument("--desktop-courses-dir", type=Path, default=DEFAULT_DESKTOP_COURSES_DIR)
    parser.add_argument("--report", type=Path, default=DEFAULT_REPORT_PATH)
    parser.add_argument("--lineage-db", type=Path, default=DEFAULT_LINEAGE_PATH)
    parser.add_argument("--cloud", action="store_true", help="Also pull live D1 /admin/lineage sync deltas & stale community sheets")
    parser.add_argument("--api", default=DEFAULT_CLOUD_API)
    parser.add_argument("--days", type=int, default=30)
    parser.add_argument("--json", action="store_true", help="Print full JSON report to stdout")
    args = parser.parse_args()

    now_iso = dt.datetime.now(dt.timezone.utc).isoformat()
    thomas_ids = load_thomas_file_ids()
    ref_index = load_reference_index()
    ledger = load_lineage_ledger(args.lineage_db)

    course_reports = []
    for bank_file in sorted(PUBLIC_COURSES_DIR.glob("*.json")):
        cid = bank_file.stem
        course_reports.append(
            audit_course(
                cid,
                bank_file,
                args.archive_dir,
                args.desktop_courses_dir,
                thomas_ids,
                ref_meta=ref_index.get(cid),
                ledger=ledger,
                now_iso=now_iso,
            )
        )

    try:
        save_lineage_ledger(args.lineage_db, ledger, now_iso)
    except Exception:
        pass

    course_reports.sort(key=lambda r: (r["examDate"] or "9999-99-99", r["courseId"]))
    summary: dict[str, Any] = {
        "auditedAt": now_iso,
        "coursesAudited": len(course_reports),
        "trackedArchiveFiles": len(ledger.get("files") or {}),
        "totalNewlyDiscoveredFiles": sum(len(r["newlyDiscoveredFiles"]) for r in course_reports),
        "totalUnimportedExamFiles": sum(len(r["unimportedExamFiles"]) for r in course_reports),
        "totalNeedsTranslation": sum(len(r["needsTranslation"]) for r in course_reports),
        "totalStaleSheets": sum(1 for r in course_reports if r["sheetFreshness"]["sheetStale"]),
        "totalUncoveredPriorityTopics": sum(r["examPriorityCoverage"]["uncoveredTopicsCount"] for r in course_reports),
        "totalMissingHints": sum(r["qualityGaps"]["missingHints"] for r in course_reports),
        "totalMissingObsidianHeadings": sum(r["qualityGaps"]["missingObsidianHeading"] for r in course_reports),
        "courses": course_reports,
    }

    if args.cloud:
        tok = os.environ.get("STUDY_OS_ADMIN_TOKEN", "").strip()
        if not tok and DEFAULT_ADMIN_TOKEN_FILE.is_file():
            tok = DEFAULT_ADMIN_TOKEN_FILE.read_text(encoding="utf-8").strip()
        summary["cloudLineage"] = fetch_cloud_lineage(args.api, tok, days=args.days)

    try:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except Exception:
        pass

    if args.json:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    else:
        print(
            f"Study-OS Canvas & Lineage Audit ({summary['auditedAt'][:16]}Z) — "
            f"{summary['coursesAudited']} courses | tracked files: {summary['trackedArchiveFiles']} | "
            f"new since last run: {summary['totalNewlyDiscoveredFiles']} | "
            f"unimported exams: {summary['totalUnimportedExamFiles']} | "
            f"stale sheets: {summary['totalStaleSheets']} | "
            f"uncovered priority topics: {summary['totalUncoveredPriorityTopics']}"
        )
        for r in course_reports:
            sf = r["sheetFreshness"]
            ep = r["examPriorityCoverage"]
            sheet_tag = "STALE" if sf["sheetStale"] else (sf["sheetUpdatedAt"] or "none")
            print(
                f"  [{r['status'].upper():13s}] {r['code']:9s} (exam {r['examDate'] or 'n/a':10s}) "
                f"pub={r['publicQuestionCount']:3d} Qs | new={len(r['newlyDiscoveredFiles'])} | "
                f"unimported={len(r['unimportedExamFiles'])} | sheet={sheet_tag:10s} | "
                f"prioTopics={ep['officialPriorityTopics']}+{ep['syllabusGapTopicsCount']}/{ep['totalTopics']}"
            )
            for u in r["unimportedExamFiles"][:5]:
                tag = " [NO->EN]" if u["likelyNorwegian"] else ""
                print(f"      -> UNIMPORTED{tag}: {u['fileId']}--{u['filename']} (seen {u['firstSeenAt'][:10]})")
            for nf in sf["newerCanvasFiles"][:3]:
                print(f"      -> NEWER THAN SHEET: {nf['filename']} (mtime {nf['mtime'][:10]} > sheet {sf['sheetUpdatedAt']})")
        if args.cloud:
            cl = summary.get("cloudLineage") or {}
            if cl.get("ok"):
                cs = cl.get("summary") or {}
                print(
                    f"Cloud D1 Lineage ({args.days}d): {cs.get('totalCourses', 0)} courses | "
                    f"stale sheets: {cs.get('staleSheets', 0)} | "
                    f"uncovered exam files: {cs.get('coursesWithUncoveredExamFiles', 0)} | "
                    f"sync events: {cs.get('recentEventCount', 0)}"
                )
            else:
                print(f"Cloud D1 Lineage skipped: {cl.get('error', 'unknown')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
