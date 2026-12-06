#!/usr/bin/env python3
"""
Study-OS Community Curriculum Curation CLI (pure Python stdlib, zero pip deps).

Designed for the creator's local editorial workflow (e.g. in Antigravity):
  1. `queue`          — Inspect live synced community courses (UiA, BI, NTNU, etc.),
                        existing Reference Sheets, and pending contributions ranked by demand.
  2. `validate-sheet` — Validate a Reference Sheet Markdown file (structure, KaTeX, watermark guard).
  3. `validate-set`   — Validate an original synthetic practice set JSON (schema, math fields, quality score).
  4. `publish-sheet`  — Validate & publish a ★ Verified Reference Sheet to live Study-OS (zero duplicates).
  5. `publish-set`    — Validate, submit & publish an approved original synthetic practice set live.

Uses only public course metadata/emnebeskrivelser and original authored material.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

DEFAULT_API = os.environ.get(
    "STUDY_OS_COMMUNITY_API",
    "https://shadjosef-study-os.shadjosef-study-os.workers.dev",
).rstrip("/")
DEFAULT_ORIGIN = os.environ.get("STUDY_OS_ORIGIN", "https://studyos.no")
TOKEN_FILE = Path.home() / ".config" / "study-os" / "admin-token"


def resolve_admin_token(explicit: str = "") -> str:
    if explicit and explicit.strip():
        return explicit.strip()
    env_tok = os.environ.get("STUDY_OS_ADMIN_TOKEN", "").strip()
    if env_tok:
        return env_tok
    try:
        if TOKEN_FILE.is_file():
            return TOKEN_FILE.read_text(encoding="utf-8").strip()
    except OSError:
        pass
    return ""

WATERMARK_RE = re.compile(
    r"\b(studocu|lOMoARcPSD|coursehero|course\s*hero|chegg\.com|"
    r"downloaded\s+by\s+[^\n]{2,60}\(|all\s+rights\s+reserved\s+©\s*(pearson|mcgraw|wiley|cengage|elsevier))\b",
    re.IGNORECASE,
)

TOPIC_FILE_EXT_RE = re.compile(r"\.(?:pdf|pptx?|docx?|xlsx?|csv|zip|md|txt)\b", re.IGNORECASE)
TOPIC_LEAD_NOISE_RE = re.compile(
    r"^(?:(?:week|uke|module|modul|lecture|forelesning|session|tema|topic|chapter|kapittel|kap|"
    r"part|del|unit|section|øving|seminar|lab|class|dag|day|fagdag)"
    r"(?:\s+\d+(?:\.\d+)*\s*[:.\-–—)]*\s*|\s*[:.\-–—)]+\s*)|"
    r"\d{1,2}(?:\.\d{1,2})*(?:\s*[:.\-–—)]+\s*|\s+))+",
    re.IGNORECASE,
)
TOPIC_YEAR_TERM_RE = re.compile(
    r"\b(?:20\d{2}|(?:høst|vår|fall|autumn|spring|sommer|summer)\s*(?:20)?\d{2}|(?:20)?\d{2}[hv])\b",
    re.IGNORECASE,
)
TOPIC_PAREN_META_RE = re.compile(
    r"\(\s*(?:updated|rev(?:ised)?|v\d+|ny|new|draft|final|slides?|notes?|handout|forelesning|pdf|20\d{2}|[hv]\d{2}|\d{2}[hv])\s*\)",
    re.IGNORECASE,
)
TOPIC_TRAIL_NOISE_RE = re.compile(r"\b(?:slides?|notes?|handout|forelesning|pdf|pptx?|v\d+)\s*$", re.IGNORECASE)


def normalize_topic_fingerprint(raw: str) -> str:
    """Semantic fingerprint for multi-year cohort topic comparison (ignores week/year/filename noise)."""
    base = re.sub(r"\s+", " ", str(raw or "").strip())[:120]
    if not base:
        return ""
    fallback = re.sub(r"[^a-z0-9æøå]+", " ", base.lower()).strip()
    s = TOPIC_FILE_EXT_RE.sub(" ", base)
    s = TOPIC_PAREN_META_RE.sub(" ", s)
    s = re.sub(r"[_/]+", " ", s)
    s = TOPIC_LEAD_NOISE_RE.sub("", s)
    s = TOPIC_YEAR_TERM_RE.sub(" ", s)
    s = re.sub(r"\s+", " ", s).strip()
    without_trail = TOPIC_TRAIL_NOISE_RE.sub("", s).strip()
    if len(without_trail) >= 3:
        s = without_trail
    fp = re.sub(r"[^a-z0-9æøå]+", " ", s.lower()).strip()
    return fp if len(fp) >= 2 else fallback


def compute_topic_delta(course_topics: list[str], covered_topics: list[str]) -> dict[str, Any]:
    """Compare newly synced cohort topics against existing curated topics (semantic diff, not filename)."""
    covered_fps = {normalize_topic_fingerprint(t) for t in (covered_topics or []) if normalize_topic_fingerprint(t)}
    seen_new: set[str] = set()
    added: list[str] = []
    for t in (course_topics or []):
        fp = normalize_topic_fingerprint(t)
        if not fp or fp in covered_fps or fp in seen_new:
            continue
        seen_new.add(fp)
        added.append(str(t).strip())
    denom = max(1, len(covered_fps)) if covered_fps else 0
    delta_pct = round(len(added) / denom, 3) if denom else (1.0 if added else 0.0)
    needs_update = bool(covered_fps) and bool(added) and (delta_pct >= 0.20 or len(added) >= 2)
    return {
        "addedTopics": added,
        "addedCount": len(added),
        "coveredCount": len(covered_fps),
        "deltaPct": delta_pct,
        "needsSyllabusUpdate": needs_update,
    }


def validate_sheet_markdown(markdown: str) -> tuple[bool, list[str], dict[str, Any]]:
    """Validate a Study-OS Reference Sheet Markdown document."""
    errors: list[str] = []
    text = (markdown or "").strip()
    if len(text) < 400:
        errors.append("Reference sheet is too short (< 400 chars).")
    if WATERMARK_RE.search(text):
        errors.append("Blocked: detected third-party copyright/Studocu watermark text.")
    h1s = re.findall(r"^#\s+.+$", text, flags=re.MULTILINE)
    h2s = re.findall(r"^##\s+(.+)$", text, flags=re.MULTILINE)
    if not h1s:
        errors.append("Missing top-level `# Course Title` heading.")
    if len(h2s) < 3:
        errors.append("Expected at least 3 `##` sections (e.g. Course Index, topics, Exam Strategy).")
    if "<script" in text.lower():
        errors.append("Raw `<script>` tags are not allowed.")
    # Check balanced display-math fences `$$`
    display_fences = len(re.findall(r"(?<!\\)\$\$", text))
    if display_fences % 2 != 0:
        errors.append(f"Unbalanced display math `$$` delimiters ({display_fences} found).")

    stats = {
        "chars": len(text),
        "h2Count": len(h2s),
        "sections": h2s[:15],
        "hasTable": bool(re.search(r"^\|.+\|\s*$", text, flags=re.MULTILINE)),
    }
    return (len(errors) == 0, errors, stats)


def validate_synthetic_set(data: Any) -> tuple[bool, list[str], dict[str, Any]]:
    """Validate an original synthetic practice set JSON structure and score quality."""
    errors: list[str] = []
    questions = data.get("questions") if isinstance(data, dict) else data
    if not isinstance(questions, list) or len(questions) < 3:
        return (False, ["Practice set must contain a `questions` array with at least 3 items."], {"score": 0, "count": 0})

    valid_count = 0
    hints_count = 0
    rich_sols = 0
    topics: set[str] = set()
    kinds: set[str] = set()

    for idx, q in enumerate(questions, start=1):
        if not isinstance(q, dict):
            errors.append(f"Q{idx}: must be an object.")
            continue
        prompt = str(q.get("promptMarkdown") or q.get("prompt") or "").strip()
        sol = str(q.get("solutionMarkdown") or q.get("solution") or "").strip()
        hint = str(q.get("hint") or "").strip()
        if len(prompt) < 15:
            errors.append(f"Q{idx}: promptMarkdown too short.")
            continue
        if len(sol) < 20:
            errors.append(f"Q{idx}: solutionMarkdown too short.")
            continue
        if WATERMARK_RE.search(prompt) or WATERMARK_RE.search(sol):
            errors.append(f"Q{idx}: detected third-party watermark text.")
            continue
        opts = q.get("options")
        kind = str(q.get("kind") or "written").strip().lower()
        if kind == "mcq" or isinstance(opts, list):
            if not isinstance(opts, list) or len(opts) < 2:
                errors.append(f"Q{idx}: MCQ must have at least 2 options.")
                continue
            ans = q.get("answerIndex")
            if not isinstance(ans, int) or ans < 0 or ans >= len(opts):
                errors.append(f"Q{idx}: invalid answerIndex {ans!r} for {len(opts)} options.")
                continue
            kind = "mcq"
        wf = q.get("wiseflowFields")
        if wf is not None:
            if not isinstance(wf, list):
                errors.append(f"Q{idx}: wiseflowFields must be a list.")
                continue
            for f_idx, fld in enumerate(wf, start=1):
                if not isinstance(fld, dict) or not str(fld.get("label") or "").strip():
                    errors.append(f"Q{idx}.wf[{f_idx}]: missing label.")
                    continue
                try:
                    float(fld.get("expected"))
                except (TypeError, ValueError):
                    errors.append(f"Q{idx}.wf[{f_idx}]: expected must be numeric.")
        valid_count += 1
        if len(hint) >= 10:
            hints_count += 1
        if len(sol) >= 80:
            rich_sols += 1
        topics.add(str(q.get("topic") or "general").strip().lower())
        kinds.add(kind)

    score = 0
    if valid_count:
        score += min(35, round((valid_count / 10) * 35))
        score += min(20, round((hints_count / valid_count) * 20))
        score += min(25, round((rich_sols / valid_count) * 25))
        score += min(12, len(topics) * 4)
        score += 8 if len(kinds) >= 2 else 4
        score = max(0, min(100, score))

    stats = {
        "count": valid_count,
        "topics": len(topics),
        "kinds": sorted(kinds),
        "hints": hints_count,
        "richSolutions": rich_sols,
        "score": score,
    }
    return (len(errors) == 0 and valid_count >= 3, errors, stats)


def api_request(
    path: str,
    *,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    token: str = "",
    api_base: str = DEFAULT_API,
) -> dict[str, Any]:
    url = f"{api_base}{path}"
    headers = {
        "Origin": DEFAULT_ORIGIN,
        "Accept": "application/json",
        "User-Agent": "Study-OS-Curate-CLI/1.0",
    }
    if token:
        headers["Authorization"] = f"Bearer {token}"
    body = None
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        detail = err.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"HTTP {err.code} on {method} {path}: {detail}") from err


def cmd_queue(args: argparse.Namespace) -> int:
    courses_res = api_request("/courses", api_base=args.api)
    sheets_res = api_request("/reference-sheets", api_base=args.api)
    approved_res = api_request("/contributions/approved", api_base=args.api)

    courses = courses_res.get("courses") or []
    sheets = sheets_res.get("sheets") or []
    approved = approved_res.get("sets") or []

    sheets_by_key = {str(s.get("courseKey") or "").upper(): s for s in sheets}
    sheets_by_code = {re.sub(r"[^A-Z0-9ÆØÅ]", "", str(s.get("code") or "").upper()): s for s in sheets if s.get("code")}
    approved_by_code: dict[str, int] = {}
    for s in approved:
        nc = re.sub(r"[^A-Z0-9ÆØÅ]", "", str(s.get("code") or "").upper())
        if nc:
            approved_by_code[nc] = approved_by_code.get(nc, 0) + int(s.get("questionCount") or 0)

    BUILTIN_CODES = {"EXC3420", "EXC3430", "EXC3460", "EBA3400", "EBA1181"}
    queue_rows = []
    for c in courses:
        code = str(c.get("code") or "").strip()
        norm_code = re.sub(r"[^A-Z0-9ÆØÅ]", "", code.upper())
        if norm_code in BUILTIN_CODES and not getattr(args, "include_builtin", False):
            continue
        ck = str(c.get("courseKey") or c.get("id") or "").upper()
        sh = sheets_by_key.get(ck) or (sheets_by_code.get(norm_code) if norm_code else None)
        sheet_status = sh.get("status") if sh else "missing"
        q_count = approved_by_code.get(norm_code, 0)
        course_topics = c.get("topics") or []
        sheet_topics = (sh.get("topics") or []) if sh else []
        topic_diff = compute_topic_delta(course_topics, sheet_topics) if sheet_status == "verified" else {
            "addedTopics": [], "addedCount": 0, "coveredCount": len(sheet_topics), "deltaPct": 0.0, "needsSyllabusUpdate": False
        }
        needs_update = bool(topic_diff["needsSyllabusUpdate"])
        needs_work = sheet_status != "verified" or q_count == 0 or needs_update
        bp = c.get("examBlueprint") if isinstance(c.get("examBlueprint"), dict) else None
        queue_rows.append({
            "courseKey": ck or norm_code,
            "school": c.get("school") or "",
            "code": code,
            "title": c.get("title") or "",
            "students": int(c.get("contributorCount") or 1),
            "topics": len(course_topics),
            "sheetStatus": sheet_status,
            "approvedQs": q_count,
            "hasBlueprint": bool(bp),
            "blueprintSamples": int((bp or {}).get("sampleCount") or 0),
            "needsUpdate": needs_update,
            "addedTopics": topic_diff["addedTopics"],
            "syllabusDeltaPct": topic_diff["deltaPct"],
            "needsWork": needs_work,
        })

    queue_rows.sort(key=lambda r: (not r["needsWork"], not r["hasBlueprint"], r["sheetStatus"] == "verified" and not r["needsUpdate"], -r["students"], r["code"]))

    pending_contribs = []
    if args.token:
        try:
            admin_res = api_request("/admin/contributions", token=args.token, api_base=args.api)
            pending_contribs = [c for c in (admin_res.get("contributions") or []) if c.get("status") in ("pending", "synthesized")]
        except Exception as exc:
            print(f"[warn] Could not load admin contributions: {exc}", file=sys.stderr)

    if args.json:
        print(json.dumps({"courses": queue_rows, "pendingContributions": pending_contribs}, indent=2, ensure_ascii=False))
        return 0

    print(f"Study-OS Community Curation Queue ({len(queue_rows)} active synced courses)\n")
    for r in queue_rows:
        if r["needsUpdate"] and r["sheetStatus"] == "verified":
            flag = "SYLLABUS DELTA"
        elif r["needsWork"]:
            flag = "NEEDS CURATION"
        else:
            flag = "COMPLETE ★"
        delta_note = (
            f" | +{len(r['addedTopics'])} new ({int(round(r['syllabusDeltaPct'] * 100))}%)"
            if r["needsUpdate"] else ""
        )
        print(
            f"  [{flag:14}] {r['school'] or 'Other':8} | {r['code'] or '—':10} | "
            f"{r['title'][:42]:42} | {r['students']} student(s) | "
            f"sheet={r['sheetStatus']:8} | Qs={r['approvedQs']}{delta_note}"
        )
    if pending_contribs:
        print(f"\nPending student contributions ({len(pending_contribs)}):")
        for c in pending_contribs:
            print(f"  - {c['id']} [{c['status']}] {c['school']} {c['code']} — {c['title']} (score={c.get('quality_score', 0)})")
    return 0


def cmd_context(args: argparse.Namespace) -> int:
    """Fetch ALL synced course context (modules, existing sheet, contributions) for deep curation."""
    want = re.sub(r"[^A-Z0-9_-]", "", args.course_key.upper())
    want_code = re.sub(r"[^A-Z0-9ÆØÅ]", "", args.course_key.upper())
    courses = (api_request("/courses", api_base=args.api).get("courses") or [])
    matched_course = None
    for c in courses:
        ck = str(c.get("courseKey") or c.get("id") or "").upper()
        nc = re.sub(r"[^A-Z0-9ÆØÅ]", "", str(c.get("code") or "").upper())
        if ck == want or (nc and nc == want_code):
            matched_course = c
            break
    sheet = None
    try:
        key_for_sheet = (
            (matched_course.get("courseKey") or matched_course.get("id")) if matched_course else want
        ) or want
        sheet = api_request(f"/reference-sheets/{key_for_sheet}", api_base=args.api).get("sheet")
    except Exception:
        sheet = None
    approved = [
        s for s in (api_request("/contributions/approved", api_base=args.api).get("sets") or [])
        if str(s.get("courseKey") or "").upper() == want
        or re.sub(r"[^A-Z0-9ÆØÅ]", "", str(s.get("code") or "").upper()) == want_code
    ]
    pending = []
    if args.token:
        try:
            all_c = api_request("/admin/contributions", token=args.token, api_base=args.api).get("contributions") or []
            pending = [
                c for c in all_c
                if str(c.get("course_key") or "").upper() == want
                or re.sub(r"[^A-Z0-9ÆØÅ]", "", str(c.get("code") or "").upper()) == want_code
            ]
        except Exception:
            pass
    syllabus_diff = None
    if matched_course:
        covered_topics = list((sheet or {}).get("topics") or [])
        if not covered_topics and sheet and sheet.get("markdown"):
            covered_topics = re.findall(r"^##\s+(.+)$", str(sheet.get("markdown") or ""), flags=re.MULTILINE)
        syllabus_diff = compute_topic_delta(matched_course.get("topics") or [], covered_topics)

    # Enrich with local emnebase.json official deep links, past-exam archive URL & DBH exam stats
    emnebase_match = None
    try:
        eb_path = Path(__file__).resolve().parents[1] / "app" / "public" / "emnebase.json"
        if eb_path.is_file():
            eb_data = json.loads(eb_path.read_text(encoding="utf-8"))
            target_codes = {want_code}
            if matched_course and matched_course.get("code"):
                target_codes.add(re.sub(r"[^A-Z0-9ÆØÅ]", "", str(matched_course["code"]).upper()))
            target_school = str((matched_course or {}).get("school") or "").strip().lower()
            for item in (eb_data.get("courses") or []):
                ic = re.sub(r"[^A-Z0-9ÆØÅ]", "", str(item.get("code") or "").upper())
                if ic not in target_codes:
                    continue
                if target_school and str(item.get("school") or "").strip().lower() == target_school:
                    emnebase_match = item
                    break
                if emnebase_match is None:
                    emnebase_match = item
    except Exception:
        emnebase_match = None

    print(json.dumps({
        "course": matched_course,
        "examBlueprint": (matched_course or {}).get("examBlueprint"),
        "examFormat": (matched_course or {}).get("examFormat") or (emnebase_match or {}).get("examFormat"),
        "examLinks": (matched_course or {}).get("examLinks") or [],
        "emnebase": emnebase_match,
        "existingSheet": sheet,
        "syllabusDiff": syllabus_diff,
        "approvedSets": approved,
        "adminContributions": pending,
    }, indent=2, ensure_ascii=False))
    return 0


def cmd_validate_sheet(args: argparse.Namespace) -> int:
    md = Path(args.file).read_text(encoding="utf-8")
    ok, errs, stats = validate_sheet_markdown(md)
    print(json.dumps({"ok": ok, "errors": errs, "stats": stats}, indent=2, ensure_ascii=False))
    return 0 if ok else 1


def cmd_validate_set(args: argparse.Namespace) -> int:
    data = json.loads(Path(args.file).read_text(encoding="utf-8"))
    ok, errs, stats = validate_synthetic_set(data)
    print(json.dumps({"ok": ok, "errors": errs, "stats": stats}, indent=2, ensure_ascii=False))
    return 0 if ok else 1


def cmd_publish_sheet(args: argparse.Namespace) -> int:
    token = resolve_admin_token(args.token)
    if not token:
        print(f"Error: set STUDY_OS_ADMIN_TOKEN, save token in {TOKEN_FILE}, or pass --token.", file=sys.stderr)
        return 2
    md = Path(args.file).read_text(encoding="utf-8")
    ok, errs, stats = validate_sheet_markdown(md)
    if not ok:
        print(f"Validation failed: {errs}", file=sys.stderr)
        return 1
    topics = [t.strip() for t in (args.topics or "").split(",") if t.strip()]
    if not topics:
        # Put synced Canvas module topics first so they stay inside the server's topic cap,
        # then append any extra H2 sections from the Reference Sheet.
        try:
            all_courses = api_request("/courses", api_base=args.api).get("courses") or []
            want_k = re.sub(r"[^A-Z0-9_-]", "", args.key.upper())
            for c in all_courses:
                ck = str(c.get("courseKey") or c.get("id") or "").upper()
                if ck == want_k:
                    for t in (c.get("topics") or []):
                        ts = str(t or "").strip()
                        if ts and ts not in topics:
                            topics.append(ts)
                    break
        except Exception:
            pass
        for sec in stats.get("sections", []):
            s = str(sec or "").strip()
            if s and s not in topics:
                topics.append(s)
    topics = topics[:40]
    res = api_request(
        "/admin/reference-sheets",
        method="POST",
        token=token,
        api_base=args.api,
        payload={
            "courseKey": args.key,
            "school": args.school,
            "code": args.code,
            "title": args.title,
            "language": args.lang,
            "topics": topics,
            "markdown": md,
            "modelLabel": args.label,
        },
    )
    print(json.dumps({"ok": True, "courseKey": res.get("sheet", {}).get("courseKey"), "status": res.get("sheet", {}).get("status")}, indent=2))
    return 0


def cmd_publish_set(args: argparse.Namespace) -> int:
    token = resolve_admin_token(args.token)
    if not token:
        print(f"Error: set STUDY_OS_ADMIN_TOKEN, save token in {TOKEN_FILE}, or pass --token.", file=sys.stderr)
        return 2
    raw = json.loads(Path(args.file).read_text(encoding="utf-8"))
    ok, errs, stats = validate_synthetic_set(raw)
    if not ok:
        print(f"Validation failed: {errs}", file=sys.stderr)
        return 1
    questions = raw.get("questions") if isinstance(raw, dict) else raw
    sub = api_request(
        "/contributions/submit",
        method="POST",
        token=token,
        api_base=args.api,
        payload={
            "kind": "study_set",
            "courseKey": args.key,
            "school": args.school,
            "code": args.code,
            "courseTitle": args.course_title or args.title,
            "title": args.title,
            "language": args.lang,
            "questions": questions,
            "attestedOriginal": True,
        },
    )
    cid = sub.get("id")
    if not cid:
        print(f"Unexpected submit response: {sub}", file=sys.stderr)
        return 1
    app_res = api_request(
        "/admin/contributions",
        method="POST",
        token=token,
        api_base=args.api,
        payload={"id": cid, "action": "approve"},
    )
    print(json.dumps({"ok": True, "id": cid, "deduplicated": sub.get("deduplicated"), "qualityScore": app_res.get("qualityScore"), "questionCount": app_res.get("questionCount")}, indent=2))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Study-OS Community Curriculum Curation CLI")
    parser.add_argument("--api", default=DEFAULT_API, help="Study-OS Community Worker API base URL")
    parser.add_argument("--token", default=resolve_admin_token(), help="Admin Bearer token")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_q = sub.add_parser("queue", help="Show prioritized curation queue of synced community courses")
    p_q.add_argument("--json", action="store_true", help="Emit machine-readable JSON")
    p_q.add_argument("--include-builtin", action="store_true", help="Also include the 5 built-in BI courses")
    p_q.set_defaults(func=cmd_queue)

    p_ctx = sub.add_parser("context", help="Dump all available synced context, sheets & contributions for one course")
    p_ctx.add_argument("course_key", help="Course key or code (e.g. UIA-BE111 or BE111)")
    p_ctx.set_defaults(func=cmd_context)

    p_vs = sub.add_parser("validate-sheet", help="Validate a Reference Sheet Markdown file")
    p_vs.add_argument("file", help="Path to Markdown file")
    p_vs.set_defaults(func=cmd_validate_sheet)

    p_vq = sub.add_parser("validate-set", help="Validate an original synthetic practice set JSON")
    p_vq.add_argument("file", help="Path to JSON file")
    p_vq.set_defaults(func=cmd_validate_set)

    p_ps = sub.add_parser("publish-sheet", help="Validate & publish a Verified Reference Sheet")
    p_ps.add_argument("file", help="Path to Markdown file")
    p_ps.add_argument("--key", required=True, help="Canonical course key (e.g. UIA-BE111)")
    p_ps.add_argument("--school", default="", help="School name (e.g. UiA)")
    p_ps.add_argument("--code", required=True, help="Course code (e.g. BE-111)")
    p_ps.add_argument("--title", required=True, help="Course title")
    p_ps.add_argument("--lang", default="nb", choices=["nb", "en"])
    p_ps.add_argument("--topics", default="", help="Comma-separated topics (defaults to H2 headings)")
    p_ps.add_argument("--label", default="Study-OS Verified", help="Badge label")
    p_ps.set_defaults(func=cmd_publish_sheet)

    p_pq = sub.add_parser("publish-set", help="Validate & publish an approved original synthetic practice set")
    p_pq.add_argument("file", help="Path to JSON file")
    p_pq.add_argument("--key", required=True, help="Canonical course key (e.g. UIA-BE111)")
    p_pq.add_argument("--school", default="", help="School name (e.g. UiA)")
    p_pq.add_argument("--code", required=True, help="Course code (e.g. BE-111)")
    p_pq.add_argument("--title", required=True, help="Practice set title")
    p_pq.add_argument("--course-title", default="", help="Course title")
    p_pq.add_argument("--lang", default="nb", choices=["nb", "en"])
    p_pq.set_defaults(func=cmd_publish_set)

    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
