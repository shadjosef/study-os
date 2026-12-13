#!/usr/bin/env python3
"""Study-OS Local-First API & Static Web Server.

Zero external pip dependencies required (pure Python 3.9+ stdlib).
Persists all progress, FSRS memory states, attempts, and session check-ins
directly into OneDrive (`Study-OS/data/`) for cross-PC sync and AI agent access.
"""
from __future__ import annotations

import argparse
import copy
from datetime import datetime, timedelta, tzinfo
import glob
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import mimetypes
mimetypes.add_type("application/wasm", ".wasm")
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import threading
from typing import Any
import urllib.parse
import webbrowser

APP_DIR = Path(__file__).resolve().parent
ROOT_DIR = APP_DIR.parent
PUBLIC_DIR = APP_DIR / "public"
DATA_DIR = Path(os.environ.get("STUDY_OS_DATA_DIR") or (ROOT_DIR / "data")).expanduser().resolve()

if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

from analytics import (  # noqa: E402
    build_full_analytics,
    compute_attempt_metrics,
    read_jsonl,
    update_fsrs_card,
)
from calendar_sync import (  # noqa: E402
    build_auto_queue_for_block,
    load_fallback_from_canvas_archive,
    refresh_calendar_cache,
)
from canvas_bridge import (  # noqa: E402
    COURSE_DOCUMENT_TYPES,
    MAX_DOCUMENT_BYTES,
    add_canvas_document,
    canvas_course_documents,
    canvas_resync,
    import_courses_from_canvas_archive,
    inspect_canvas_archive,
    install_demo_course,
    launch_canvas_resync,
    resolve_canvas_archive,
    save_settings,
)
from canvas_browser import CanvasBrowser, MAX_SNAPSHOT_BYTES, extension_origin  # noqa: E402
from pad_local_ws import (  # noqa: E402
    LocalPadHub,
    connect_usb_wired_pad,
    get_usb_bridge_status,
)
from desktop_integrations import (  # noqa: E402
    ActivityWatchAdapter,
    build_accountability_coach,
    get_update_status,
    perform_self_update,
    read_app_version,
    read_screentime_archive,
)
from desktop_tracker import DesktopTracker  # noqa: E402
from dlpfc import (  # noqa: E402
    classify_intrinsic_dlpfc,
    effective_dlpfc_tier,
)
from obsidian_sync import (  # noqa: E402
    attach_referenced_figures,
    discover_reference_library,
    extract_reference_section,
    make_obsidian_uri,
    vault_root,
    write_obsidian_dashboard,
)
from timetable_planner import (  # noqa: E402
    default_schedule_prefs,
    export_blocks_to_ics,
    fetch_timeedit_ics,
    generate_adaptive_schedule,
    load_custom_schedule,
    parse_ics_events,
    parse_universal_schedule_payload,
    save_custom_schedule,
)
from tutor_bridge import LiveTutor, with_source_links  # noqa: E402
from tz import oslo_tz  # noqa: E402
from vault_mirror import (  # noqa: E402
    HARD_MAX_FILE_MB,
    MAX_SYNC_JSON_BYTES,
    VaultMirror,
)

OSLO_TZ = oslo_tz()
STATE_LOCK = threading.RLock()
MAX_JSON_BODY_BYTES = 8 * 1024 * 1024  # 8 MiB JSON request body cap
LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}
LOOPBACK_CLIENT_IPS = {"127.0.0.1", "::1", "::ffff:127.0.0.1"}


class PayloadTooLargeError(ValueError):
    """Raised when a client request exceeds the allowed byte limit."""


class ProgressUnavailableError(RuntimeError):
    """An existing progress file could not be read safely."""


class BadRequestError(ValueError):
    """Raised when a client request body or parameter is malformed."""


_FLAGSHIP_MODEL_RE = re.compile(
    r"\b(4\s*neon|neon\s*xhigh|gemini\s*4\s*(?:neon|pro|ultra)|gemini\s*3(?:\.\d)?\s*pro|"
    r"gemini\s*2\.5\s*pro|claude[\s-]*(?:opus|4(?:\.\d)?[\s-]*opus)|gpt-5(?:\.\d)?[\s-]*pro|o3-pro|o1-pro)\b",
    re.I,
)
_UNLOGGED_MODEL_RE = re.compile(
    r"unlogged|legacy|unknown|calibrated from|your own ai|shared link|shared set|quick cards|mcp",
    re.I,
)


def _classify_model_tier(model_name: str | None, explicit_tier: str | None = None) -> str:
    exp = str(explicit_tier or "").strip().lower()
    if exp in {"flagship", "standard", "unlogged"}:
        return exp
    s = str(model_name or "").strip()
    if not s or _UNLOGGED_MODEL_RE.search(s):
        return "unlogged"
    if _FLAGSHIP_MODEL_RE.search(s):
        return "flagship"
    return "standard"


def _infer_question_synth_model(q: dict[str, Any]) -> tuple[bool, str | None, str | None, str]:
    existing = q.get("provenance") if isinstance(q.get("provenance"), dict) else {}
    origin = str(q.get("origin") or "")
    cat = str(existing.get("category") or "")
    is_synth = (
        bool(existing.get("synthetic"))
        or origin in {"mock_exam", "synthetic_drill"}
        or cat in {"ai_mock", "ai_synthetic"}
    )
    if not is_synth:
        return False, None, None, ""
    col_id = str(q.get("collectionId") or "")
    model = existing.get("llmModel") or q.get("generatedBy") or q.get("llmModel") or q.get("modelLabel")
    if not model:
        if col_id == "WF-MOCK-D":
            model = "Gemini (Antigravity)"
        elif re.fullmatch(r"WF-MOCK-[ABC]", col_id):
            model = "AI Builder + Gemini (Antigravity format)"
        else:
            model = "LLM-generated (legacy — model unlogged)"
    model_id = existing.get("llmModelId") or q.get("llmModelId") or q.get("modelId")
    tier = _classify_model_tier(str(model), existing.get("modelTier") or q.get("modelTier"))
    return True, str(model), (str(model_id) if model_id else None), tier


def _summarize_collection_provenance(col: dict[str, Any], c_qs: list[dict[str, Any]]) -> dict[str, Any]:
    existing = col.get("provenance") if isinstance(col.get("provenance"), dict) else {}
    buckets: dict[tuple[str, str], dict[str, Any]] = {}
    synth_n = 0
    non_flagship_n = 0
    for q in c_qs:
        is_s, m_name, m_id, m_tier = _infer_question_synth_model(q)
        if not is_s or not m_name:
            continue
        synth_n += 1
        if m_tier != "flagship":
            non_flagship_n += 1
        key = (m_name, m_id or "")
        if key not in buckets:
            item: dict[str, Any] = {"model": m_name, "count": 0, "tier": m_tier}
            if m_id:
                item["modelId"] = m_id
            buckets[key] = item
        buckets[key]["count"] += 1
    task_models = sorted(buckets.values(), key=lambda x: (-x["count"], x["model"]))
    total_n = len(c_qs)
    is_col_synth = bool(existing.get("synthetic")) if "synthetic" in existing else (
        col.get("kind") in {"mock_exam", "mock", "drill"} or (total_n > 0 and synth_n == total_n)
    )
    col_model = existing.get("llmModel") or col.get("generatedBy") or col.get("llmModel")
    if not col_model and is_col_synth and task_models:
        col_model = task_models[0]["model"]
    col_model_id = existing.get("llmModelId") or col.get("llmModelId") or col.get("modelId")
    col_tier = _classify_model_tier(str(col_model or ""), existing.get("modelTier") or col.get("modelTier")) if is_col_synth else None
    out: dict[str, Any] = {
        **existing,
        "synthetic": is_col_synth,
        "llmModel": str(col_model) if col_model else existing.get("llmModel"),
        "totalTasks": total_n,
        "syntheticTasks": synth_n,
        "officialTasks": max(0, total_n - synth_n),
        "taskModels": task_models,
        "hasNonFlagship": bool(non_flagship_n > 0 or (is_col_synth and col_tier != "flagship")),
        "nonFlagshipCount": non_flagship_n,
    }
    if col_tier:
        out["modelTier"] = col_tier
    if col_model_id:
        out["llmModelId"] = str(col_model_id)
    return out


def _summarize_course_synth_models(qs: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], int]:
    buckets: dict[tuple[str, str], dict[str, Any]] = {}
    non_flagship_n = 0
    for q in qs:
        is_s, m_name, m_id, m_tier = _infer_question_synth_model(q)
        if not is_s or not m_name:
            continue
        if m_tier != "flagship":
            non_flagship_n += 1
        key = (m_name, m_id or "")
        if key not in buckets:
            item: dict[str, Any] = {"model": m_name, "count": 0, "tier": m_tier}
            if m_id:
                item["modelId"] = m_id
            buckets[key] = item
        buckets[key]["count"] += 1
    return sorted(buckets.values(), key=lambda x: (-x["count"], x["model"])), non_flagship_n


def _parse_iso_aware(raw: Any, default_tz: tzinfo = OSLO_TZ) -> datetime | None:
    if not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    try:
        dt = datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
        return dt.replace(tzinfo=default_tz) if dt.tzinfo is None else dt
    except ValueError:
        return None


def _parse_finite_float(val: Any, default: float, field: str) -> float:
    if val is None or val == "":
        return default
    if isinstance(val, bool):
        raise BadRequestError(f"Invalid numeric value for '{field}'.")
    try:
        num = float(val)
    except (TypeError, ValueError, OverflowError) as exc:
        raise BadRequestError(f"Invalid numeric value for '{field}'.") from exc
    if not math.isfinite(num):
        raise BadRequestError(f"Non-finite value for '{field}'.")
    return num


def _parse_finite_int(val: Any, default: int, field: str) -> int:
    if val is None or val == "":
        return default
    if isinstance(val, bool):
        raise BadRequestError(f"Invalid integer value for '{field}'.")
    try:
        num = float(val)
    except (TypeError, ValueError, OverflowError) as exc:
        raise BadRequestError(f"Invalid integer value for '{field}'.") from exc
    if not math.isfinite(num):
        raise BadRequestError(f"Non-finite value for '{field}'.")
    return int(num)


def atomic_write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.{os.getpid()}.{threading.get_ident()}.tmp"
    try:
        tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        tmp.replace(path)
    except OSError:
        tmp.unlink(missing_ok=True)
        raise


def append_jsonl(path: Path, row: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    line = json.dumps(row, ensure_ascii=False) + "\n"
    with path.open("a", encoding="utf-8") as fh:
        fh.write(line)


def update_latest_attempt_jsonl(
    path: Path,
    question_id: str,
    attempt_at: str,
    updater: Any,
) -> dict[str, Any] | None:
    """Atomically patch the latest matching attempt row for question_id in attempts.jsonl."""
    if not path.is_file() or not question_id:
        return None
    raw_lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    target_idx = -1
    target_obj: dict[str, Any] | None = None
    fallback_idx = -1
    fallback_obj: dict[str, Any] | None = None
    for idx in range(len(raw_lines) - 1, -1, -1):
        line = raw_lines[idx].strip()
        if not line:
            continue
        try:
            obj = json.loads(line)
        except ValueError:
            continue
        if not isinstance(obj, dict) or obj.get("questionId") != question_id:
            continue
        if fallback_idx < 0:
            fallback_idx = idx
            fallback_obj = obj
        if attempt_at and str(obj.get("timestamp") or "") == attempt_at:
            target_idx = idx
            target_obj = obj
            break
    if target_idx < 0:
        target_idx = fallback_idx
        target_obj = fallback_obj
    if target_idx < 0 or target_obj is None:
        return None
    updated = updater(dict(target_obj))
    if not isinstance(updated, dict):
        return None
    raw_lines[target_idx] = json.dumps(updated, ensure_ascii=False)
    tmp = path.parent / f".{path.name}.{os.getpid()}.{threading.get_ident()}.tmp"
    try:
        tmp.write_text("\n".join(raw_lines) + "\n", encoding="utf-8")
        tmp.replace(path)
    except OSError:
        tmp.unlink(missing_ok=True)
        raise
    return updated


def merge_course_practice(bank: dict[str, Any], supplement: dict[str, Any]) -> dict[str, Any]:
    """Append bundled practice without replacing any matching items in the main bank."""
    if not bank.get("courseId") or bank.get("courseId") != supplement.get("courseId"):
        return bank
    merged = dict(bank)
    main_exam = bank.get("examInfo") or {}
    if not main_exam.get("date") and (supplement.get("examInfo") or {}).get("date"):
        merged["examInfo"] = {**main_exam, **supplement["examInfo"]}
    for field in ("topics", "collections", "questions"):
        entries = list(bank.get(field) or [])
        ids = {entry.get("id") for entry in entries if isinstance(entry, dict) and entry.get("id") is not None}
        for entry in supplement.get(field, []) or []:
            if isinstance(entry, dict) and entry.get("id") is not None and entry["id"] not in ids:
                entries.append(entry)
                ids.add(entry["id"])
        merged[field] = entries
    return merged


class StudyStore:
    def __init__(self, root: Path, data_dir: Path | None = None) -> None:
        self.root = root
        env_data = os.environ.get("STUDY_OS_DATA_DIR")
        self.data_dir = data_dir or (Path(env_data).expanduser().resolve() if env_data else (root / "data"))
        self.courses_dir = self.data_dir / "courses"
        self.progress_path = self.data_dir / "state" / "progress.json"
        self.calendar_path = self.data_dir / "state" / "calendar_cache.json"
        self.account_owner_path = self.data_dir / "state" / "account_owner.json"
        self.attempts_path = self.data_dir / "logs" / "attempts.jsonl"
        self.sessions_path = self.data_dir / "logs" / "sessions.jsonl"
        self.catalog_path = self.data_dir / "catalog.json"
        self._bank_cache: dict[str, tuple[tuple[Any, ...], dict[str, Any]]] = {}
        self._catalog_banks: dict[str, dict[str, Any]] = {}
        self._catalog_cache: list[dict[str, Any]] | None = None
        self._catalog_signature = None
        self._progress_seen = self.progress_path.exists()
        self._desktop_tracker: DesktopTracker | None = None
        self._activity_watch: ActivityWatchAdapter = ActivityWatchAdapter()

    def get_desktop_tracker(self) -> DesktopTracker:
        with STATE_LOCK:
            if self._desktop_tracker is None:
                self._desktop_tracker = DesktopTracker(
                    data_dir=self.data_dir,
                    probe_fn=self._activity_watch.probe_with_fallback,
                )
            return self._desktop_tracker

    def get_activity_watch(self) -> ActivityWatchAdapter:
        return self._activity_watch

    def stop_desktop_tracker(self) -> None:
        with STATE_LOCK:
            tracker = self._desktop_tracker
            self._desktop_tracker = None
        if tracker is not None:
            tracker.stop()

    def load_progress(self) -> dict[str, Any]:
        # Only a new installation starts empty. A sync conflict or partial
        # write must never turn the next autosave into a full progress reset.
        try:
            raw = self.progress_path.read_text(encoding="utf-8")
        except FileNotFoundError as exc:
            if self._progress_seen or self.progress_path.is_symlink():
                raise ProgressUnavailableError from exc
            return {"version": 1, "updatedAt": datetime.now(OSLO_TZ).isoformat(), "records": {}}
        except (OSError, UnicodeError) as exc:
            raise ProgressUnavailableError from exc
        self._progress_seen = True
        try:
            data = json.loads(raw)
        except ValueError as exc:
            raise ProgressUnavailableError from exc
        if not isinstance(data, dict) or not isinstance(data.get("records"), dict):
            raise ProgressUnavailableError
        return data

    def save_progress(self, state: dict[str, Any]) -> None:
        state["updatedAt"] = datetime.now(OSLO_TZ).isoformat()
        atomic_write_json(self.progress_path, state)
        self._progress_seen = True

    def load_account_owner(self) -> dict[str, Any] | None:
        if not self.account_owner_path.is_file():
            return None
        try:
            raw = json.loads(self.account_owner_path.read_text(encoding="utf-8"))
            if isinstance(raw, dict) and str(raw.get("profileId") or "").strip():
                return {
                    "profileId": str(raw["profileId"]).strip()[:120],
                    "nickname": str(raw.get("nickname") or "").strip()[:60],
                    "boundAt": str(raw.get("boundAt") or ""),
                }
        except (OSError, ValueError):
            return None
        return None

    def save_account_owner(self, profile_id: str, nickname: str = "", force: bool = False) -> tuple[bool, dict[str, Any] | None]:
        pid = str(profile_id or "").strip()[:120]
        if not pid:
            return False, self.load_account_owner()
        existing = self.load_account_owner()
        if existing and existing.get("profileId") != pid and not force:
            return False, existing
        owner = {
            "profileId": pid,
            "nickname": str(nickname or (existing.get("nickname") if existing else "") or "").strip()[:60],
            "boundAt": (existing.get("boundAt") if existing and not force else "") or datetime.now(OSLO_TZ).isoformat(),
        }
        atomic_write_json(self.account_owner_path, owner)
        return True, owner

    def load_course_bank(self, course_id: str) -> dict[str, Any] | None:
        if (
            not isinstance(course_id, str)
            or not course_id
            or course_id in (".", "..")
            or ".." in course_id
            or "/" in course_id
            or "\\" in course_id
            or "\x00" in course_id
            or not re.fullmatch(r"[A-Za-z0-9._-]{1,80}", course_id)
        ):
            return None
        courses_root = self.courses_dir.resolve()
        bank_file: Path | None = None
        try:
            cand = (courses_root / course_id / "bank.json").resolve()
            if courses_root in cand.parents and cand.is_file():
                bank_file = cand
        except OSError:
            bank_file = None

        # Turnkey Desktop fallback: load bundled copyright-safe public course pack when no custom bank exists in data/courses/
        if bank_file is None:
            bundled_root = (self.root / "site-pack" / "static-data" / "courses").resolve()
            try:
                bundled = (bundled_root / f"{course_id}.json").resolve()
                if bundled_root in bundled.parents and bundled.is_file():
                    bank_file = bundled
            except OSError:
                bank_file = None

        if bank_file is None:
            return None
        supplement_file = self.root / "examples" / "math-2588" / "bank.json"
        has_supplement = course_id == "math-2588" and supplement_file.is_file() and bank_file.parent.parent == courses_root
        signature = (
            str(bank_file),
            self._file_signature(bank_file),
            self._file_signature(supplement_file) if has_supplement else None,
        )
        cached = self._bank_cache.get(course_id)
        if cached and cached[0] == signature:
            return cached[1]
        try:
            bank = json.loads(bank_file.read_text(encoding="utf-8"))
        except Exception:
            return None
        if has_supplement:
            try:
                supplement = json.loads(supplement_file.read_text(encoding="utf-8"))
                bank = merge_course_practice(bank, supplement)
            except (OSError, ValueError, TypeError, KeyError):
                # The local bank is usable even while OneDrive copies the supplement.
                return bank
        self._bank_cache[course_id] = (signature, bank)
        return bank

    @staticmethod
    def _file_signature(path: Path) -> tuple[int, int, int, int] | None:
        try:
            stat = path.stat()
        except FileNotFoundError:
            return None
        return stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns

    def discover_courses(self) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
        courses_by_id: dict[str, dict[str, Any]] = {}
        if self.courses_dir.is_dir():
            for sub in sorted(self.courses_dir.iterdir()):
                if not sub.is_dir():
                    continue
                bank = self.load_course_bank(sub.name)
                if bank and bank.get("courseId"):
                    courses_by_id[bank["courseId"]] = bank

        # Turnkey Desktop fallback: expose bundled copyright-safe public courses if not already overridden in data/courses/
        bundled_dir = self.root / "site-pack" / "static-data" / "courses"
        if bundled_dir.is_dir():
            for jf in sorted(bundled_dir.glob("*.json")):
                cid = jf.stem
                if cid in courses_by_id:
                    continue
                bank = self.load_course_bank(cid)
                if bank and bank.get("courseId"):
                    courses_by_id[bank["courseId"]] = bank

        # load_course_bank reuses a bank object only while the source file
        # and its supplement are unchanged. Keep strong references so an
        # edited bank or a switch to the bundled fallback always invalidates.
        if (self._catalog_cache is not None
                and self._catalog_banks.keys() == courses_by_id.keys()
                and all(self._catalog_banks[k] is bank for k, bank in courses_by_id.items())
                and self._catalog_signature is not None
                and self._catalog_signature == self._file_signature(self.catalog_path)):
            return copy.deepcopy(self._catalog_cache), courses_by_id

        # Order nicely: Economics, Accounting, Mathematics, OB, Programming, then any future courses
        preferred = ["econ-2522", "acct-2527", "math-2588", "ob-2537", "prog-3021"]
        ordered_ids = [cid for cid in preferred if cid in courses_by_id] + [
            cid for cid in sorted(courses_by_id.keys()) if cid not in preferred
        ]

        catalog: list[dict[str, Any]] = []
        for cid in ordered_ids:
            b = courses_by_id[cid]
            qs = [q for q in b.get("questions", []) if q.get("available", True)]
            groups: dict[str, list[dict[str, Any]]] = {}
            for question in qs:
                groups.setdefault(str(question.get("collectionId") or ""), []).append(question)
            synthetic_models, non_flagship_count = _summarize_course_synth_models(qs)
            obs = b.get("obsidian") or {}
            main_ref = obs.get("mainReference") or ""
            catalog.append(
                {
                    "courseId": cid,
                    "canvasId": b.get("canvasId", ""),
                    "code": b.get("code", cid.upper()),
                    "title": b.get("title", cid),
                    "shortTitle": b.get("shortTitle") or b.get("title", cid),
                    "semester": b.get("semester", "Autumn 2026"),
                    "color": b.get("color", "#28654d"),
                    "examInfo": b.get("examInfo") or {},
                    "questionCount": len(qs),
                    "mcqCount": sum(1 for q in qs if q.get("kind") == "mcq"),
                    "writtenOrCalcCount": sum(1 for q in qs if q.get("kind") != "mcq"),
                    "hardCount": sum(1 for q in qs if int(q.get("difficulty") or 2) >= 3),
                    "highDlpfcCount": sum(1 for q in qs if (q.get("dlpfcBase") or classify_intrinsic_dlpfc(q)[0]) == 3),
                    "medDlpfcCount": sum(1 for q in qs if (q.get("dlpfcBase") or classify_intrinsic_dlpfc(q)[0]) == 2),
                    "lowDlpfcCount": sum(1 for q in qs if (q.get("dlpfcBase") or classify_intrinsic_dlpfc(q)[0]) == 1),
                    "longHorizonCount": sum(
                        1
                        for q in qs
                        if q.get("kind") != "mcq"
                        and float(((q.get("pacing") or {}).get("learning") or {}).get("target") or 0) >= 8.0
                    ),
                    "flowmultiCount": sum(1 for q in qs if q.get("wiseflowFields")),
                    "officialCount": sum(1 for q in qs if not _infer_question_synth_model(q)[0] and q.get("origin") != "textbook"),
                    "bookCount": sum(1 for q in qs if q.get("origin") == "textbook"),
                    "aiSyntheticCount": sum(1 for q in qs if _infer_question_synth_model(q)[0]),
                    "syntheticModels": synthetic_models,
                    "nonFlagshipSyntheticCount": non_flagship_count,
                    "topicCount": len(b.get("topics") or []),
                    "topics": b.get("topics") or [],
                    "collections": [
                        {
                            **col,
                            "questionIds": [q["id"] for q in c_qs],
                            "questionCount": len(c_qs),
                            "provenance": _summarize_collection_provenance(col, c_qs),
                            "gradingMode": (
                                "auto"
                                if (
                                    c_qs
                                    and all(q.get("kind") == "mcq" or q.get("wiseflowFields") or q.get("numericCheck") for q in c_qs)
                                )
                                else (
                                    "mixed"
                                    if any(q.get("kind") == "mcq" or q.get("wiseflowFields") or q.get("numericCheck") for q in c_qs)
                                    else "rubric"
                                )
                            ),
                        }
                        for col in (b.get("collections") or [])
                        for c_qs in [groups.get(str(col.get("id") or ""), [])]
                    ],
                    "obsidian": obs,
                    "obsidianMainReference": main_ref,
                    "obsidianUri": make_obsidian_uri(obs.get("vault") or "Obsidian Vault", main_ref) if main_ref else "",
                }
            )

        atomic_write_json(self.catalog_path, {"version": 1, "updatedAt": datetime.now(OSLO_TZ).isoformat(), "courses": catalog})
        self._catalog_cache = copy.deepcopy(catalog)
        self._catalog_banks = courses_by_id.copy()
        self._catalog_signature = self._file_signature(self.catalog_path)
        return catalog, courses_by_id

    def load_or_refresh_calendar(
        self,
        force: bool = False,
        courses_by_id: dict[str, dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        custom = load_custom_schedule(self.data_dir)
        if custom.get("enabled") and custom.get("blocks"):
            return refresh_calendar_cache(
                self.root, days_ahead=14, data_dir=self.data_dir, courses_by_id=courses_by_id
            )
        if not force and self.calendar_path.is_file():
            try:
                cached = json.loads(self.calendar_path.read_text(encoding="utf-8"))
                updated_dt = _parse_iso_aware(cached.get("updatedAt"))
                if updated_dt is not None:
                    age_min = (datetime.now(OSLO_TZ) - updated_dt).total_seconds() / 60.0
                    if age_min < 120 and cached.get("blocks"):
                        return cached
            except Exception:
                pass
        return refresh_calendar_cache(
            self.root, days_ahead=14, data_dir=self.data_dir, courses_by_id=courses_by_id
        )

    def load_bundled_references_meta(self) -> list[dict[str, Any]]:
        boot_file = self.root / "site-pack" / "static-data" / "bootstrap.json"
        if not boot_file.is_file():
            return []
        try:
            payload = json.loads(boot_file.read_text(encoding="utf-8"))
            refs = payload.get("references")
            return refs if isinstance(refs, list) else []
        except Exception:
            return []

    def extract_bundled_reference_section(self, rel_file: str, heading_query: str = "") -> dict[str, Any] | None:
        refs_dir = (self.root / "site-pack" / "static-data" / "references").resolve()
        if not refs_dir.is_dir():
            return None
        want = rel_file.strip().lstrip("/\\")
        if not want or "\x00" in want:
            return None
        doc = None
        for jf in sorted(refs_dir.glob("*.json")):
            try:
                parsed = json.loads(jf.read_text(encoding="utf-8"))
            except Exception:
                continue
            if str(parsed.get("file") or "").lstrip("/\\") == want:
                doc = parsed
                break
        if not isinstance(doc, dict):
            return None
        markdown = str(doc.get("markdown") or "")
        toc = doc.get("toc") if isinstance(doc.get("toc"), list) else []
        selected_heading = ""
        slice_md = markdown
        if heading_query and markdown:
            lines = markdown.splitlines()
            headings = []
            for idx, ln in enumerate(lines):
                m = re.match(r"^(#{1,6})\s+(.+?)\s*$", ln)
                if m:
                    headings.append({"level": len(m.group(1)), "title": m.group(2).strip(), "line": idx})
            q_norm = re.sub(r"\s+", " ", heading_query.strip().lower().lstrip("#").strip())
            norm_titles = [re.sub(r"\s+", " ", h["title"].lower()) for h in headings]
            match_idx = None
            for idx, t_norm in enumerate(norm_titles):
                if t_norm == q_norm:
                    match_idx = idx
                    break
            if match_idx is None:
                for idx, t_norm in enumerate(norm_titles):
                    if q_norm and q_norm in t_norm:
                        match_idx = idx
                        break
            if match_idx is None:
                for idx, t_norm in enumerate(norm_titles):
                    if len(t_norm) >= 10 and t_norm in q_norm:
                        match_idx = idx
                        break
            if match_idx is not None:
                h_obj = headings[match_idx]
                selected_heading = h_obj["title"]
                start_line = h_obj["line"]
                end_line = len(lines)
                for nxt in headings[match_idx + 1 :]:
                    if nxt["level"] <= h_obj["level"]:
                        end_line = nxt["line"]
                        break
                slice_md = "\n".join(lines[start_line:end_line]).strip()
                slice_md = attach_referenced_figures(markdown, slice_md)
        return {
            "available": True,
            "bundled": True,
            "file": want,
            "selectedHeading": selected_heading,
            "toc": toc,
            "markdown": slice_md,
            "obsidianUri": "",
        }

    def build_bootstrap(self, force_calendar: bool = False) -> dict[str, Any]:
        with STATE_LOCK:
            catalog, courses_by_id = self.discover_courses()
            progress = self.load_progress()
            cal = self.load_or_refresh_calendar(force=force_calendar, courses_by_id=courses_by_id)
            sessions = read_jsonl(self.sessions_path, max_lines=200)
            completed_event_ids = {
                s.get("calendarEventId")
                for s in sessions
                if s.get("calendarEventId")
                and (int(s.get("reviewedCount") or 0) > 0 or float(s.get("activeSec") or 0) >= 60.0)
            }
            analytics = build_full_analytics(self.root, courses_by_id, progress, data_dir=self.data_dir)
            today_high_min = float((analytics.get("dlpfcBudget") or {}).get("todayHighMinutes") or 0.0)

            now = datetime.now(OSLO_TZ)
            debt_cutoff = now - timedelta(days=14)
            now_iso = now.isoformat()
            enriched_blocks: list[dict[str, Any]] = []
            for b in cal.get("blocks") or []:
                b_copy = dict(b)
                b_copy["completed"] = b.get("eventId") in completed_event_ids
                # Determine live vs upcoming vs past (overdue debt if uncompleted within 14d)
                is_recent_debt = False
                st = _parse_iso_aware(b.get("startIso"))
                en = _parse_iso_aware(b.get("endIso"))
                if st is not None and en is not None:
                    if st - (en - st) * 0.25 <= now <= en:
                        b_copy["timingState"] = "live_now"
                    elif now < st:
                        b_copy["timingState"] = "upcoming"
                    else:
                        b_copy["timingState"] = "past"
                        is_recent_debt = (not b_copy["completed"]) and en >= debt_cutoff
                else:
                    b_copy["timingState"] = "upcoming"

                if b_copy.get("blockKind") in ("study_block", "recall_sprint") and (
                    b_copy["timingState"] != "past" or is_recent_debt
                ):
                    b_copy["autoQueue"] = build_auto_queue_for_block(
                        b_copy, courses_by_id, progress.get("records") or {}, today_high_min
                    )
                enriched_blocks.append(b_copy)

            # Keep Obsidian Dashboard fresh!
            try:
                write_obsidian_dashboard(self.root, catalog, analytics, enriched_blocks, sessions, data_dir=self.data_dir)
            except Exception:
                pass

            sched_cfg = load_custom_schedule(self.data_dir)
            refs_list = discover_reference_library(self.root, catalog, self.data_dir)
            if not refs_list:
                refs_list = self.load_bundled_references_meta()
            return {
                "serverTime": now_iso,
                "timezone": "Europe/Oslo",
                "mode": "local",
                "catalog": catalog,
                "references": refs_list,
                "canvasArchive": inspect_canvas_archive(self.root, self.data_dir, courses_by_id),
                "scheduleConfig": {
                    "enabled": bool(sched_cfg.get("enabled")),
                    "source": sched_cfg.get("source") or "",
                    "prefs": sched_cfg.get("prefs") or default_schedule_prefs(),
                    "estimate": sched_cfg.get("estimate"),
                },
                "progress": progress,
                "accountOwner": self.load_account_owner(),
                "calendar": {
                    "updatedAt": cal.get("updatedAt"),
                    "source": cal.get("source"),
                    "estimate": cal.get("estimate"),
                    "blocks": enriched_blocks,
                },
                "analytics": analytics,
                "recentSessions": sessions[-25:][::-1],
            }


STORE = StudyStore(ROOT_DIR)
LIVE_TUTOR = LiveTutor()
LOCAL_PAD_HUB = LocalPadHub()
CANVAS_BROWSER = CanvasBrowser(STORE.data_dir / "state" / "canvas-browser.json", atomic_write_json)
CANVAS_BROWSER_API = "/api/canvas/browser/"
CANVAS_EXTENSION_ROUTES = {CANVAS_BROWSER_API + "link", CANVAS_BROWSER_API + "snapshot"}
VAULT_MIRROR = VaultMirror(STORE.data_dir, ROOT_DIR)
VAULT_MIRROR_API = "/api/vault-mirror/"
VAULT_MIRROR_EXTENSION_ROUTES = {
    VAULT_MIRROR_API + "status",
    VAULT_MIRROR_API + "pair",
    VAULT_MIRROR_API + "sync",
    VAULT_MIRROR_API + "file",
    VAULT_MIRROR_API + "schedule",
    VAULT_MIRROR_API + "portal",
    VAULT_MIRROR_API + "ed",
}
VAULT_MIRROR_WEB_BRIDGE_ROUTES = {
    VAULT_MIRROR_API + "status",
    VAULT_MIRROR_API + "config",
    VAULT_MIRROR_API + "migrate-legacy",
}
DESKTOP_BRIDGE_GET_ROUTES = frozenset({
    "/api/desktop/status",
    "/api/desktop/export",
    "/api/desktop/external-telemetry",
    "/api/desktop/update-status",
})
DESKTOP_BRIDGE_POST_ROUTES = frozenset({
    "/api/desktop/config",
    "/api/desktop/self-update",
})


def read_source_links(data_dir: Path | None = None) -> dict:
    base_dir = data_dir if data_dir is not None else STORE.data_dir
    path = base_dir / "state" / "question-source-links.json"
    try:
        links = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    if not isinstance(links, dict):
        raise ValueError("Could not read the saved question source links.")
    return links


class StudyOSHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm",
        ".mjs": "text/javascript",
    }

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        srv = kwargs.get("server") or (args[2] if len(args) >= 3 else None)
        pub_dir = getattr(srv, "public_dir", PUBLIC_DIR)
        super().__init__(*args, directory=str(pub_dir), **kwargs)

    def _store(self) -> StudyStore:
        return getattr(self.server, "store", STORE)

    def _public_dir(self) -> Path:
        return Path(getattr(self.server, "public_dir", PUBLIC_DIR)).resolve()

    def _live_tutor(self) -> LiveTutor:
        return getattr(self.server, "live_tutor", LIVE_TUTOR)

    def _local_pad_hub(self) -> LocalPadHub:
        return getattr(self.server, "local_pad_hub", LOCAL_PAD_HUB)

    def _canvas_browser(self) -> CanvasBrowser:
        return getattr(self.server, "canvas_browser", CANVAS_BROWSER)

    def _vault_mirror(self) -> VaultMirror:
        vm = getattr(self.server, "vault_mirror", None)
        if vm is not None:
            return vm
        store = self._store()
        if store is STORE:
            return VAULT_MIRROR
        return VaultMirror(store.data_dir, store.root)

    def _desktop_tracker(self) -> DesktopTracker:
        tracker = getattr(self.server, "desktop_tracker", None)
        if tracker is not None:
            return tracker
        return self._store().get_desktop_tracker()

    def _trusted_local_origins(self) -> set[str]:
        port = self.server.server_address[1]
        origins = {
            f"http://127.0.0.1:{port}",
            f"http://localhost:{port}",
            f"http://[::1]:{port}",
            "app://obsidian.md",
        }
        if port == 80:
            origins.update({"http://127.0.0.1", "http://localhost", "http://[::1]"})
        return origins

    def _trusted_tutor_web_origins(self) -> frozenset[str]:
        return frozenset({"https://studyos.no", "https://shadjosef.github.io"})

    def log_message(self, fmt: str, *args: Any) -> None:
        # Quiet clean logging
        if os.environ.get("STUDY_OS_VERBOSE") == "1":
            super().log_message(fmt, *args)

    def end_headers(self) -> None:
        # Baseline browser hardening headers on every response
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        # Allow local Obsidian Desktop plugin (`app://obsidian.md`) & localhost access only (no wildcard '*')
        route = urllib.parse.urlsplit(self.path).path
        origin = self.headers.get("Origin")
        if route.startswith(CANVAS_BROWSER_API):
            if route in CANVAS_EXTENSION_ROUTES:
                self.send_header("Vary", "Origin")
                if self.is_loopback_request() and extension_origin(origin):
                    self.send_header("Access-Control-Allow-Origin", origin)
                    self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
                    self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
        elif route.startswith(VAULT_MIRROR_API):
            self.send_header("Vary", "Origin")
            if route in VAULT_MIRROR_EXTENSION_ROUTES and self.is_loopback_request() and extension_origin(origin):
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header(
                    "Access-Control-Allow-Headers",
                    "Authorization, Content-Type, X-StudyOS-Course-Id, X-StudyOS-File-Id, X-StudyOS-Filename, X-StudyOS-Updated-At",
                )
            elif route in VAULT_MIRROR_WEB_BRIDGE_ROUTES and self.is_loopback_request() and origin in self._trusted_tutor_web_origins():
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                if (self.headers.get("Access-Control-Request-Private-Network") or "").strip().lower() == "true":
                    self.send_header("Access-Control-Allow-Private-Network", "true")
            elif origin and self.is_valid_host() and origin in self._trusted_local_origins():
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
        elif route == "/api/tutor/live" and self.command in ("POST", "OPTIONS"):
            if self.is_loopback_request() and origin in self._trusted_tutor_web_origins():
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                if (self.headers.get("Access-Control-Request-Private-Network") or "").strip().lower() == "true":
                    self.send_header("Access-Control-Allow-Private-Network", "true")
        elif route == "/api/tutor/draft" and self.command in ("GET", "OPTIONS"):
            if self.is_loopback_request() and origin in self._trusted_tutor_web_origins():
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                if (self.headers.get("Access-Control-Request-Private-Network") or "").strip().lower() == "true":
                    self.send_header("Access-Control-Allow-Private-Network", "true")
        elif (
            (route in DESKTOP_BRIDGE_GET_ROUTES and self.command in ("GET", "OPTIONS"))
            or (route in DESKTOP_BRIDGE_POST_ROUTES and self.command in ("POST", "OPTIONS"))
        ):
            allowed_methods = "POST, OPTIONS" if route in DESKTOP_BRIDGE_POST_ROUTES else "GET, OPTIONS"
            if self.is_loopback_request() and origin in self._trusted_tutor_web_origins():
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Methods", allowed_methods)
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                if (self.headers.get("Access-Control-Request-Private-Network") or "").strip().lower() == "true":
                    self.send_header("Access-Control-Allow-Private-Network", "true")
            elif origin and self.is_valid_host() and origin in self._trusted_local_origins():
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Methods", allowed_methods)
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
        elif not route.startswith("/api/tutor/") and route not in {
            "/api/canvas/sync", "/api/canvas/add-file", "/api/canvas/documents", "/api/canvas-file"
        }:
            if origin and self.is_valid_host() and origin in self._trusted_local_origins():
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def list_directory(self, path: str | os.PathLike[str]) -> None:
        self.send_json({"error": "Forbidden"}, status=403)
        return None

    def _validate_static_request(self) -> bool:
        raw_route = urllib.parse.urlsplit(self.path).path
        once = urllib.parse.unquote(raw_route)
        twice = urllib.parse.unquote(once)
        for cand in (raw_route, once, twice):
            if "\x00" in cand or "\\" in cand:
                return False
            if any(seg == ".." for seg in cand.split("/")):
                return False
        public_root = self._public_dir()
        translated = Path(self.translate_path(self.path))
        try:
            resolved = translated.resolve()
        except OSError:
            return False
        if resolved != public_root and public_root not in resolved.parents:
            return False
        if resolved.is_dir():
            for idx_name in ("index.html", "index.htm"):
                idx_file = resolved / idx_name
                if idx_file.exists():
                    try:
                        idx_resolved = idx_file.resolve()
                    except OSError:
                        return False
                    if public_root not in idx_resolved.parents:
                        return False
                    break
        return True

    def do_OPTIONS(self) -> None:
        if not self.is_valid_host():
            self.send_json({"error": "Invalid Host header."}, status=403)
            return
        self.send_response(HTTPStatus.NO_CONTENT)
        self.end_headers()

    def do_HEAD(self) -> None:
        if not self.is_valid_host():
            self.send_response(HTTPStatus.FORBIDDEN)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        route = urllib.parse.urlsplit(self.path).path
        if route.startswith("/api/"):
            self.send_response(HTTPStatus.METHOD_NOT_ALLOWED)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if not self._validate_static_request():
            self.send_response(HTTPStatus.FORBIDDEN)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        super().do_HEAD()

    def send_json(self, payload: Any, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_file_path(self, file_path: Path) -> None:
        if not file_path.is_file():
            self.send_json({"error": "File not found"}, status=404)
            return
        ctype, _ = mimetypes.guess_type(str(file_path))
        if file_path.suffix.lower() == ".pdf":
            ctype = "application/pdf"
        with file_path.open("rb") as source:
            size = os.fstat(source.fileno()).st_size
            start, stop = 0, size
            is_pdf = ctype == "application/pdf"
            byte_range = re.fullmatch(r"bytes=([0-9]{0,20})-([0-9]{0,20})", self.headers.get("Range", "")) if is_pdf else None
            if byte_range and (byte_range[1] or byte_range[2]):
                if byte_range[1]:
                    start = int(byte_range[1])
                    if byte_range[2]:
                        stop = min(size, int(byte_range[2]) + 1)
                else:
                    start = max(0, size - int(byte_range[2]))
                if start >= stop:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                self.send_response(206)
                self.send_header("Content-Range", f"bytes {start}-{stop - 1}/{size}")
            else:
                self.send_response(200)
            self.send_header("Content-Type", ctype or "application/octet-stream")
            if is_pdf:
                self.send_header("Accept-Ranges", "bytes")
            if file_path.suffix.lower() in {".pdf", ".png", ".jpg", ".jpeg", ".svg", ".webp"}:
                self.send_header("Content-Disposition", "inline; filename*=UTF-8''" + urllib.parse.quote(file_path.name))
            self.send_header("Content-Length", str(stop - start))
            self.end_headers()
            source.seek(start)
            try:
                remaining = stop - start
                while remaining and (chunk := source.read(min(remaining, 1024 * 1024))):
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def read_json_body(self, max_bytes: int = MAX_JSON_BODY_BYTES) -> dict[str, Any]:
        if self.headers.get("Transfer-Encoding"):
            raise BadRequestError("Transfer-Encoding is not supported; include Content-Length.")
        raw_len = self.headers.get("Content-Length")
        if raw_len is None or raw_len.strip() == "":
            return {}
        try:
            length = int(raw_len.strip())
        except ValueError as exc:
            raise BadRequestError("Invalid Content-Length header.") from exc
        if length < 0:
            raise BadRequestError("Invalid Content-Length header.")
        if length == 0:
            return {}
        if length > max_bytes:
            self.close_connection = True
            raise PayloadTooLargeError(f"Request body exceeds {max_bytes} bytes limit.")
        raw = self.rfile.read(length)
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise BadRequestError("Request body must be valid UTF-8.") from exc
        try:
            parsed = json.loads(text)
        except (ValueError, RecursionError) as exc:
            raise BadRequestError("Malformed JSON payload.") from exc
        if not isinstance(parsed, dict):
            raise BadRequestError("JSON body must be an object.")
        return parsed

    def do_GET(self) -> None:
        if not self.is_valid_host():
            self.send_json({"error": "Invalid Host header."}, status=403)
            return
        try:
            self._handle_get()
        except (BrokenPipeError, ConnectionResetError):
            pass
        except BadRequestError as exc:
            self.send_json({"error": str(exc)}, status=400)
        except ProgressUnavailableError:
            self.send_json({
                "code": "progress_unavailable",
                "error": "Progress could not be read. Saving is paused to protect your work. Check the local progress file or its sync status, then retry.",
            }, status=503)
        except Exception:
            self.send_json({"error": "Internal server error."}, status=500)

    def _handle_get(self) -> None:
        store = self._store()
        parsed = urllib.parse.urlsplit(self.path)
        route = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if route == "/api/ping":
            self.send_json({"ok": True, "service": "study-os", "version": read_app_version()})
            return

        if route == "/pad/local-ws":
            if not self.is_loopback_request():
                self.send_json({"error": "Wired local Live Pad WebSocket requires loopback / USB-C tunnel."}, status=403)
                return
            origin = (self.headers.get("Origin") or "").strip()
            allowed_ws_origins = self._trusted_local_origins() | self._trusted_tutor_web_origins()
            if origin and origin not in allowed_ws_origins:
                self.send_json({"error": "Untrusted Origin for local Live Pad WebSocket."}, status=403)
                return
            role = (qs.get("role") or ["pad"])[0]
            self._local_pad_hub().handle_upgrade(self, role=role)
            return

        if route == "/api/pad/usb-status":
            if not self.is_desktop_bridge_request(require_origin=False):
                self.send_json({"error": "USB-C Pad status is available from local Study-OS only."}, status=403)
                return
            port = int(getattr(self.server, "server_port", 8765) or 8765)
            self.send_json(get_usb_bridge_status(port=port, hub=self._local_pad_hub()))
            return

        if route == "/api/desktop/status":
            if not self.is_desktop_bridge_request(require_origin=False):
                self.send_json({"error": "Desktop telemetry is available from local Study-OS only."}, status=403)
                return
            self.send_json(self._desktop_tracker().status())
            return

        if route == "/api/desktop/external-telemetry":
            if not self.is_desktop_bridge_request(require_origin=False):
                self.send_json({"error": "Desktop external telemetry is available from local Study-OS only."}, status=403)
                return
            cfg = self._desktop_tracker().get_config()
            cats = cfg.get("categories") if isinstance(cfg, dict) else None
            aw_adapter = getattr(self.server, "activity_watch", None) or self._store().get_activity_watch()
            st_db_override = getattr(self.server, "screentime_db_path", None)
            aw_sum = aw_adapter.get_today_summary(categories=cats)
            st_sum = read_screentime_archive(st_db_override, categories=cats)
            dt_status = self._desktop_tracker().status()
            coach = build_accountability_coach(
                aw_summary=aw_sum,
                st_summary=st_sum,
                attempts_path=self._store().attempts_path,
                desktop_today=dt_status.get("today") if isinstance(dt_status, dict) else None,
            )
            self.send_json({
                "ok": True,
                "activityWatch": aw_sum,
                "screenTimeArchive": st_sum,
                "accountabilityCoach": coach,
            })
            return

        if route == "/api/desktop/update-status":
            if not self.is_desktop_bridge_request(require_origin=False):
                self.send_json({"error": "Desktop update status is available from local Study-OS only."}, status=403)
                return
            force_check = (qs.get("force") == ["1"])
            self.send_json(get_update_status(root_dir=self._store().root, force=force_check))
            return

        if route == "/api/desktop/export":
            if not self.is_desktop_bridge_request(require_origin=False):
                self.send_json({"error": "Desktop telemetry export is available from local Study-OS only."}, status=403)
                return
            bundle = self._desktop_tracker().export_audit_bundle()
            body = json.dumps(bundle, ensure_ascii=False, indent=2).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Disposition", 'attachment; filename="study-os-desktop-telemetry.json"')
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        if route == CANVAS_BROWSER_API + "status":
            if not self.is_local_canvas_request(require_origin=False):
                self.send_json({"error": "Open Canvas Browser Sync in desktop Study-OS."}, status=403)
                return
            try:
                with STATE_LOCK:
                    result = self._canvas_browser().status()
            except (ValueError, OSError):
                self.send_json({"error": "Study-OS could not read the saved Canvas sync."}, status=503)
                return
            self.send_json(result)
            return

        if route == VAULT_MIRROR_API + "status":
            origin = self.headers.get("Origin") or ""
            allowed = self.is_desktop_bridge_request(require_origin=False) or (
                self.is_loopback_request() and extension_origin(origin)
            )
            if not allowed:
                self.send_json({"error": "Vault Mirror status is available locally only."}, status=403)
                return
            try:
                with STATE_LOCK:
                    result = self._vault_mirror().status(origin=origin if extension_origin(origin) else "")
            except (ValueError, OSError):
                self.send_json({"error": "Study-OS could not read local Vault Mirror status."}, status=503)
                return
            self.send_json(result)
            return

        if route == "/api/tutor/draft":
            origin = self.headers.get("Origin")
            allowed_draft = self.is_local_canvas_request(require_origin=False) or (
                self.is_loopback_request() and origin in self._trusted_tutor_web_origins()
            )
            if not allowed_draft:
                self.send_json({"error": "Connect from the desktop Study-OS app."}, status=403)
                return
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            try:
                after = max(0, int((query.get("after") or ["0"])[0]))
            except (TypeError, ValueError):
                after = 0
            self.send_json({"ok": True, "draft": self._live_tutor().peek_draft(after)})
            return

        if route in ("/api/tutor/live", "/api/tutor/config"):
            if not self.is_local_canvas_request(require_origin=False):
                self.send_json({"error": "Connect from the desktop Study-OS app."}, status=403)
                return
            if route.endswith("/live"):
                self.send_json(self._live_tutor().current())
            else:
                uv_bin = shutil.which("uv") or str(Path.home() / ".local" / "bin" / "uv")
                if not Path(uv_bin).exists():
                    uv_bin = "uv"
                self.send_json({
                    "script": str(ROOT_DIR / "tools" / "study_os_mcp.py"),
                    "port": self.server.server_address[1],
                    "uv": uv_bin,
                })
            return

        if route == "/api/pad/status":
            if not self.is_local_canvas_request(require_origin=False):
                self.send_json({"error": "Connect from the desktop Study-OS app."}, status=403)
                return
            probe = (qs.get("probe") or ["0"])[0] == "1"
            self.send_json(self.pad_bridge_status(probe=probe))
            return

        if route == "/api/pad/goodnotes/status":
            if not self.is_local_canvas_request(require_origin=False):
                self.send_json({"error": "Connect from the desktop Study-OS app."}, status=403)
                return
            self.send_json(self.goodnotes_backup_status())
            return

        if route == "/api/pad/goodnotes/latest":
            if not self.is_local_canvas_request(require_origin=False):
                self.send_json({"error": "Connect from the desktop Study-OS app."}, status=403)
                return
            self.handle_goodnotes_latest_pdf()
            return

        if route == "/api/bootstrap":
            force_cal = (qs.get("refresh_calendar") or ["0"])[0] == "1"
            self.send_json(store.build_bootstrap(force_calendar=force_cal))
            return

        if route.startswith("/api/course/"):
            cid = urllib.parse.unquote(route[len("/api/course/") :]).strip("/")
            bank = store.load_course_bank(cid)
            if not bank:
                self.send_json({"error": f"Course '{cid}' not found"}, status=404)
                return
            try:
                links = read_source_links(store.data_dir)
            except (OSError, ValueError):
                links = {}
            self.send_json(with_source_links(bank, links))
            return

        if route.startswith("/api/course-asset/"):
            raw_rest = route[len("/api/course-asset/") :]
            rest = urllib.parse.unquote(raw_rest).lstrip("/")
            if "\x00" in rest or "\\" in rest or any(seg == ".." for seg in rest.split("/")):
                self.send_json({"error": "Forbidden"}, status=403)
                return
            parts = rest.split("/", 1)
            if len(parts) != 2:
                self.send_json({"error": "Invalid asset path"}, status=400)
                return
            cid, rel = parts
            if (
                not cid
                or cid in (".", "..")
                or ".." in cid
                or not re.fullmatch(r"[A-Za-z0-9._-]{1,80}", cid)
                or not rel
            ):
                self.send_json({"error": "Forbidden"}, status=403)
                return
            courses_root = store.courses_dir.resolve()
            c_root = (courses_root / cid).resolve()
            if courses_root not in c_root.parents:
                self.send_json({"error": "Forbidden"}, status=403)
                return
            target = (c_root / rel).resolve()
            if c_root not in target.parents or courses_root not in target.parents:
                self.send_json({"error": "Forbidden"}, status=403)
                return
            self.send_file_path(target)
            return

        if route == "/api/obsidian/section":
            rel_file = (qs.get("file") or [""])[0]
            heading = (qs.get("heading") or [""])[0]
            if not rel_file or "\x00" in rel_file:
                self.send_json({"available": False, "error": "Missing file parameter"}, status=400)
                return
            section = extract_reference_section(store.root, rel_file, heading, data_dir=store.data_dir)
            if not section.get("available"):
                bundled = store.extract_bundled_reference_section(rel_file, heading)
                if bundled:
                    section = bundled
            self.send_json(section)
            return

        if route.startswith("/static-data/vault-assets/"):
            raw_rel = urllib.parse.unquote(route[len("/static-data/vault-assets/") :]).lstrip("/")
            if not raw_rel or "\x00" in raw_rel or "\\" in raw_rel or any(seg == ".." for seg in raw_rel.split("/")):
                self.send_json({"error": "Forbidden"}, status=403)
                return
            assets_root = (store.root / "site-pack" / "static-data" / "vault-assets").resolve()
            if not assets_root.is_dir():
                self.send_json({"error": "Not found"}, status=404)
                return
            try:
                target = (assets_root / raw_rel).resolve()
            except OSError:
                self.send_json({"error": "Forbidden"}, status=403)
                return
            if assets_root not in target.parents or not target.is_file():
                self.send_json({"error": "Not found"}, status=404)
                return
            self.send_file_path(target)
            return

        if route == "/api/vault-asset":
            rel_path = (qs.get("path") or [""])[0].strip().lstrip("/\\")
            from_dir = (qs.get("from") or [""])[0].strip()
            open_native = (qs.get("open") or ["0"])[0] == "1"
            if not rel_path or "\x00" in rel_path or "\x00" in from_dir:
                self.send_json({"error": "Invalid vault asset path"}, status=400)
                return
            if open_native and not self.is_local_canvas_request(require_origin=False):
                self.send_json({"error": "Open vault assets from local Study-OS."}, status=403)
                return
            v_root = vault_root(store.root, store.data_dir).resolve()
            if not v_root.is_dir():
                self.send_json({"error": "Vault asset not found"}, status=404)
                return
            candidates = []
            if from_dir:
                candidates.append((v_root / from_dir / rel_path).resolve())
            candidates.append((v_root / rel_path).resolve())
            # Obsidian shortest-path attachment lookup fallback
            fname = Path(rel_path).name
            resolved_match: Path | None = None
            for cand in candidates:
                if cand.is_file() and v_root in cand.parents:
                    resolved_match = cand
                    break
            if (
                not resolved_match
                and fname
                and fname not in (".", "..")
                and "/" not in fname
                and "\\" not in fname
                and not any(ch in fname for ch in "*?[]")
            ):
                for match in v_root.rglob(glob.escape(fname)):
                    if match.name != fname or ".obsidian" in match.parts:
                        continue
                    try:
                        resolved_cand = match.resolve()
                    except OSError:
                        continue
                    if resolved_cand.is_file() and v_root in resolved_cand.parents:
                        resolved_match = resolved_cand
                        break
            if not resolved_match:
                self.send_json({"error": "Vault asset not found"}, status=404)
                return
            if open_native:
                if sys.platform == "darwin":
                    subprocess.Popen(["open", str(resolved_match)])
                elif os.name == "nt":
                    os.startfile(str(resolved_match))  # type: ignore[attr-defined]
                elif opener := shutil.which("xdg-open"):
                    subprocess.Popen([opener, str(resolved_match)])
                self.send_json({"ok": True, "opened": str(resolved_match)})
                return
            self.send_file_path(resolved_match)
            return

        if route == "/api/canvas-file":
            rel_path = (qs.get("path") or [""])[0].strip().lstrip("/\\")
            open_native = (qs.get("open") or ["0"])[0] == "1"
            if not rel_path or "\x00" in rel_path:
                self.send_json({"error": "Invalid Canvas file path"}, status=400)
                return
            if open_native and not self.is_local_canvas_request(require_origin=False):
                self.send_json({"error": "Open Canvas files from local Study-OS."}, status=403)
                return
            archive_root = resolve_canvas_archive(store.root, store.data_dir)
            if archive_root is None:
                self.send_json({"error": "Canvas-Archive not configured or not found"}, status=404)
                return
            archive_root = archive_root.resolve()
            target = (archive_root / rel_path).resolve()
            if not target.is_file() or archive_root not in target.parents:
                self.send_json({"error": "Original Canvas file not found"}, status=404)
                return
            if open_native:
                if sys.platform == "darwin":
                    subprocess.Popen(["open", str(target)])
                elif os.name == "nt":
                    os.startfile(str(target))  # type: ignore[attr-defined]
                elif opener := shutil.which("xdg-open"):
                    subprocess.Popen([opener, str(target)])
                self.send_json({"ok": True, "opened": str(target)})
                return
            self.send_file_path(target)
            return

        if route == "/api/canvas/status":
            with STATE_LOCK:
                _, courses_by_id = store.discover_courses()
            self.send_json(inspect_canvas_archive(store.root, store.data_dir, courses_by_id))
            return

        if route == "/api/canvas/documents":
            if not self.is_local_canvas_request(require_origin=False):
                self.send_json({"error": "Open course files from local Study-OS."}, status=403)
                return
            archive = resolve_canvas_archive(store.root, store.data_dir)
            canvas_id = (qs.get("course") or [""])[0]
            tutoring = qs.get("for") == ["tutor"]
            self.send_json({"files": canvas_course_documents(archive, canvas_id, tutoring=tutoring) if archive else []})
            return

        if route == "/api/schedule/export.ics":
            boot = store.build_bootstrap(force_calendar=False)
            ics_body = export_blocks_to_ics(boot.get("calendar", {}).get("blocks") or []).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/calendar; charset=utf-8")
            self.send_header("Content-Disposition", 'attachment; filename="study-os-schedule.ics"')
            self.send_header("Content-Length", str(len(ics_body)))
            self.end_headers()
            self.wfile.write(ics_body)
            return

        if route == "/api/export-backup":
            with STATE_LOCK:
                payload = {
                    "exportedAt": datetime.now(OSLO_TZ).isoformat(),
                    "format": "study-os-backup-v1",
                    "progress": store.load_progress(),
                    "attempts": read_jsonl(store.attempts_path, max_lines=20000),
                    "sessions": read_jsonl(store.sessions_path, max_lines=5000),
                }
            self.send_json(payload)
            return

        if route.startswith("/api/"):
            self.send_json({"error": "Unknown API endpoint"}, status=404)
            return

        if not self._validate_static_request():
            self.send_json({"error": "Forbidden"}, status=403)
            return

        if route in ("/", "/index.html"):
            idx_path = self._public_dir() / "index.html"
            if idx_path.is_file():
                html_text = idx_path.read_text(encoding="utf-8")
                attrs = ['data-study-mode="local"']
                comm_cfg = store.root / "site-pack" / "community.json"
                if comm_cfg.is_file():
                    try:
                        raw_api = str(json.loads(comm_cfg.read_text(encoding="utf-8")).get("api") or "").strip().rstrip("/")
                        parsed_api = urllib.parse.urlsplit(raw_api)
                        if (
                            parsed_api.scheme == "https"
                            and parsed_api.hostname
                            and not parsed_api.username
                            and not parsed_api.password
                            and not parsed_api.query
                            and not parsed_api.fragment
                        ):
                            safe_api = raw_api.replace("&", "&amp;").replace('"', "&quot;")
                            attrs.append(f'data-community-api="{safe_api}"')
                    except Exception:
                        pass
                if "<html " in html_text:
                    html_text = html_text.replace("<html ", f"<html {' '.join(attrs)} ", 1)
                body = html_text.encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return

        # Serve SPA static files
        super().do_GET()

    def is_loopback_request(self) -> bool:
        port = self.server.server_address[1]
        host = (self.headers.get("Host") or "").strip().lower()
        allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}", f"[::1]:{port}"}
        if port == 80:
            allowed_hosts.update({"127.0.0.1", "localhost", "[::1]"})
        return self.client_address[0] in LOOPBACK_CLIENT_IPS and host in allowed_hosts

    def is_valid_host(self) -> bool:
        if self.headers.get("Host") is None:
            return self.client_address[0] in LOOPBACK_CLIENT_IPS
        return self.is_loopback_request()

    def is_allowed_post_origin(self) -> bool:
        if not self.is_valid_host():
            return False
        origin = self.headers.get("Origin")
        if origin is not None:
            return origin in self._trusted_local_origins()
        sec_fetch_site = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
        return sec_fetch_site != "cross-site"

    def is_local_canvas_request(self, *, require_origin: bool = True) -> bool:
        origin = self.headers.get("Origin")
        host = (self.headers.get("Host") or "").strip().lower()
        sec_fetch_site = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
        return self.is_loopback_request() and (
            (origin is not None and origin.lower() == f"http://{host}")
            or (origin is None and not require_origin and sec_fetch_site != "cross-site")
        )

    def is_desktop_bridge_request(self, *, require_origin: bool = False) -> bool:
        origin = self.headers.get("Origin")
        return self.is_local_canvas_request(require_origin=require_origin) or (
            self.is_loopback_request() and origin in self._trusted_tutor_web_origins()
        )

    def handle_desktop_config(self) -> None:
        origin = self.headers.get("Origin")
        allowed = self.is_allowed_post_origin() or (
            self.is_loopback_request() and origin in self._trusted_tutor_web_origins()
        )
        if not allowed:
            self.send_json({"error": "Cross-origin POST requests are forbidden."}, status=403)
            return
        if self.headers.get_content_type() != "application/json":
            raise BadRequestError("Content-Type must be application/json.")
        body = self.read_json_body(max_bytes=65_536)
        try:
            updated = self._desktop_tracker().update_config(body)
        except ValueError as exc:
            raise BadRequestError(str(exc)) from exc
        self.send_json(updated)

    def handle_desktop_self_update(self) -> None:
        origin = self.headers.get("Origin")
        allowed = self.is_allowed_post_origin() or (
            self.is_loopback_request() and origin in self._trusted_tutor_web_origins()
        )
        if not allowed:
            self.send_json({"error": "Cross-origin POST requests are forbidden."}, status=403)
            return
        if self.headers.get_content_type() != "application/json":
            raise BadRequestError("Content-Type must be application/json.")
        _body = self.read_json_body(max_bytes=4096)
        try:
            result = perform_self_update(root_dir=self._store().root)
        except ValueError as exc:
            self.send_json({"ok": False, "error": str(exc)}, status=400)
            return
        except Exception as exc:
            self.send_json({"ok": False, "error": f"Desktop update failed: {exc}"}, status=502)
            return
        self.send_json(result)

    def handle_canvas_browser(self, route: str) -> None:
        action = route[len(CANVAS_BROWSER_API):]
        if action not in ("code", "disconnect", "link", "snapshot"):
            self.send_json({"error": "Unknown Canvas Browser Sync action."}, status=404)
            return
        origin = self.headers.get("Origin")
        if route in CANVAS_EXTENSION_ROUTES:
            allowed = self.is_loopback_request() and extension_origin(origin)
        else:
            allowed = self.is_local_canvas_request()
        if not allowed:
            self.send_json({"error": "Open Canvas Browser Sync in desktop Study-OS."}, status=403)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            limit = MAX_SNAPSHOT_BYTES if action == "snapshot" else 4096
            if length > limit:
                self.close_connection = True
                self.send_json({"error": "Oversized Canvas Browser Sync request."}, status=413)
                return
            if length <= 0 or self.headers.get_content_type() != "application/json":
                raise BadRequestError("Invalid Canvas Browser Sync request.")
            payload = self.read_json_body(max_bytes=limit)
        except PayloadTooLargeError:
            self.send_json({"error": "Oversized Canvas Browser Sync request."}, status=413)
            return
        except (ValueError, RecursionError):
            self.send_json({"error": "Invalid Canvas Browser Sync request."}, status=400)
            return
        try:
            with STATE_LOCK:
                cb = self._canvas_browser()
                if action == "code":
                    result = cb.issue_code()
                elif action == "disconnect":
                    result = cb.disconnect()
                elif action == "link":
                    result = cb.link(origin, payload.get("code"))
                else:
                    result = cb.import_snapshot(origin, self.headers.get("Authorization", ""), payload)
        except PermissionError as exc:
            self.send_json({"error": str(exc)}, status=403)
            return
        except (ValueError, OverflowError) as exc:
            self.send_json({"error": str(exc)}, status=400)
            return
        except OSError:
            self.send_json({"error": "Study-OS could not save the Canvas sync. Try again."}, status=503)
            return
        self.send_json(result)

    def handle_vault_mirror(self, route: str) -> None:
        action = route[len(VAULT_MIRROR_API):]
        if action not in ("config", "migrate-legacy", "pair", "sync", "file", "schedule", "portal", "ed"):
            self.send_json({"error": "Unknown Vault Mirror action."}, status=404)
            return
        origin = self.headers.get("Origin") or ""
        vm = self._vault_mirror()

        # Desktop UI / studyos.no localhost bridge config routes
        if action in ("config", "migrate-legacy"):
            allowed = self.is_local_canvas_request() or (
                self.is_loopback_request() and origin in self._trusted_tutor_web_origins()
            )
            if not allowed:
                self.send_json({"error": "Configure Local Study-OS Vault from Study-OS Desktop."}, status=403)
                return
            if self.headers.get_content_type() != "application/json":
                self.send_json({"error": "Content-Type must be application/json."}, status=400)
                return
            try:
                payload = self.read_json_body(max_bytes=16_384)
            except PayloadTooLargeError:
                self.send_json({"error": "Request body too large."}, status=413)
                return
            except (ValueError, BadRequestError) as exc:
                self.send_json({"error": str(exc)}, status=400)
                return
            try:
                with STATE_LOCK:
                    if action == "config":
                        result = vm.configure(payload)
                    else:
                        raw_legacy = str(payload.get("legacyPath") or "").strip()
                        legacy_dir = Path(raw_legacy).expanduser().resolve() if raw_legacy else None
                        if legacy_dir is None:
                            home = Path.home()
                            candidates: list[Path] = []
                            cs = home / "Library" / "CloudStorage"
                            if cs.is_dir():
                                candidates.extend(p / "Canvas-Archive" for p in sorted(cs.glob("OneDrive*")))
                            candidates.extend(p / "Canvas-Archive" for p in sorted(home.glob("OneDrive*")) if p.is_dir())
                            candidates.extend([home / "Canvas-Archive", self._store().root.parent / "Canvas-Archive"])
                            legacy_dir = next((c.resolve() for c in candidates if c.is_dir()), None)
                        if legacy_dir is None or not legacy_dir.is_dir():
                            self.send_json({"error": "No legacy Canvas-Archive folder found to migrate."}, status=404)
                            return
                        result = vm.import_legacy_canvas_archive(legacy_dir)
            except PermissionError as exc:
                self.send_json({"error": str(exc)}, status=403)
                return
            except ValueError as exc:
                self.send_json({"error": str(exc)}, status=400)
                return
            except OSError as exc:
                self.send_json({"error": f"Vault operation failed: {exc}"}, status=503)
                return
            self.send_json(result)
            return

        # Extension-only loopback routes
        if not (self.is_loopback_request() and extension_origin(origin)):
            self.send_json({"error": "Vault Mirror sync is only allowed from the Study-OS Chrome extension."}, status=403)
            return

        if action == "pair":
            try:
                if int(self.headers.get("Content-Length", "0") or "0") > 4096:
                    self.send_json({"error": "Oversized pair request."}, status=413)
                    return
                if int(self.headers.get("Content-Length", "0") or "0") > 0:
                    _ = self.read_json_body(max_bytes=4096)
                with STATE_LOCK:
                    result = vm.pair_extension(origin)
            except PermissionError as exc:
                self.send_json({"error": str(exc)}, status=403)
                return
            except (ValueError, BadRequestError) as exc:
                self.send_json({"error": str(exc)}, status=400)
                return
            self.send_json(result)
            return

        auth = self.headers.get("Authorization", "")
        if action == "file":
            try:
                with STATE_LOCK:
                    cfg = vm.verify_extension(origin, auth)
            except PermissionError as exc:
                self.send_json({"error": str(exc)}, status=403)
                return
            if self.headers.get("Transfer-Encoding"):
                self.send_json({"error": "Transfer-Encoding is not supported."}, status=400)
                return
            try:
                size = int(self.headers.get("Content-Length", "-1"))
            except ValueError:
                self.send_json({"error": "Invalid Content-Length."}, status=400)
                return
            max_bytes = min(int(cfg.get("maxFileMb") or 50), HARD_MAX_FILE_MB) * 1024 * 1024
            if size <= 0:
                self.send_json({"error": "Empty file body."}, status=400)
                return
            if size > max_bytes:
                self.close_connection = True
                self.send_json({"error": f"File exceeds {cfg.get('maxFileMb', 50)} MB vault mirror limit."}, status=413)
                return
            course_id = (self.headers.get("X-StudyOS-Course-Id") or "").strip()
            file_id = (self.headers.get("X-StudyOS-File-Id") or "").strip()
            raw_fname = (self.headers.get("X-StudyOS-Filename") or "").strip()
            updated_at = (self.headers.get("X-StudyOS-Updated-At") or "").strip()
            try:
                filename = urllib.parse.unquote(raw_fname, errors="strict")
            except Exception:
                self.send_json({"error": "Invalid X-StudyOS-Filename header."}, status=400)
                return
            self.connection.settimeout(45)
            chunks: list[bytes] = []
            remaining = size
            while remaining > 0:
                chunk = self.rfile.read(min(remaining, 1024 * 1024))
                if not chunk:
                    self.send_json({"error": "Incomplete file upload."}, status=400)
                    return
                chunks.append(chunk)
                remaining -= len(chunk)
            raw_bytes = b"".join(chunks)
            try:
                with STATE_LOCK:
                    result = vm.save_course_file(
                        course_id=course_id,
                        file_id=file_id,
                        filename=filename,
                        raw_bytes=raw_bytes,
                        updated_at=updated_at,
                    )
            except PermissionError as exc:
                self.send_json({"error": str(exc)}, status=403)
                return
            except ValueError as exc:
                self.send_json({"error": str(exc)}, status=400)
                return
            except OSError as exc:
                self.send_json({"error": f"Could not write vault file: {exc}"}, status=503)
                return
            self.send_json(result, status=201)
            return

        # JSON sync actions: sync, schedule, portal, ed
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length > MAX_SYNC_JSON_BYTES:
                self.close_connection = True
                self.send_json({"error": "Oversized Vault Mirror sync payload."}, status=413)
                return
            if length <= 0 or self.headers.get_content_type() != "application/json":
                raise BadRequestError("Content-Type must be application/json.")
            payload = self.read_json_body(max_bytes=MAX_SYNC_JSON_BYTES)
        except PayloadTooLargeError:
            self.send_json({"error": "Oversized Vault Mirror sync payload."}, status=413)
            return
        except (ValueError, BadRequestError, RecursionError) as exc:
            self.send_json({"error": str(exc)}, status=400)
            return
        try:
            with STATE_LOCK:
                vm.verify_extension(origin, auth)
                if action == "sync":
                    result = vm.sync_canvas_snapshot(payload)
                elif action == "schedule":
                    result = vm.sync_schedule_portal("timeedit", payload)
                elif action == "portal":
                    result = vm.sync_schedule_portal("portal", payload)
                else:
                    result = vm.sync_ed_threads(payload)
        except PermissionError as exc:
            self.send_json({"error": str(exc)}, status=403)
            return
        except ValueError as exc:
            self.send_json({"error": str(exc)}, status=400)
            return
        except OSError as exc:
            self.send_json({"error": f"Could not write to Study-OS Vault: {exc}"}, status=503)
            return
        self.send_json(result)
        store = self._store()
        if not self.is_local_canvas_request():
            self.send_json({"error": "Open Canvas Sync from the local Study-OS app."}, status=403)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length > 16384:
                self.close_connection = True
                self.send_json({"error": "Canvas Sync request is too large."}, status=413)
                return
            if length <= 0 or self.headers.get_content_type() != "application/json":
                raise ValueError
            body = self.read_json_body(max_bytes=16384)
            if body.get("action") not in ("status", "start"):
                raise ValueError
            options = None
            if body["action"] == "start":
                mode = body.get("mode", "canvas")
                if mode not in ("canvas", "ed", "both"):
                    raise ValueError
                options = {"session": ""}
                if mode != "ed":
                    session = body.get("session")
                    if not isinstance(session, str) or not session.strip():
                        raise ValueError
                    options["session"] = session.strip()
                if mode != "canvas":
                    token = body.get("edToken", "")
                    region = body.get("edRegion", "eu")
                    remember = body.get("rememberEd", False)
                    if not isinstance(token, str) or region not in ("eu", "us", "au") or not isinstance(remember, bool):
                        raise ValueError
                    options.update(
                        ed_token=token.strip(), ed_region=region, ed_only=(mode == "ed"),
                        ed_include=True, ed_remember=(remember and bool(token.strip())),
                    )
        except PayloadTooLargeError:
            self.send_json({"error": "Canvas Sync request is too large."}, status=413)
            return
        except ValueError:
            self.send_json({"error": "Invalid Canvas Sync request."}, status=400)
            return
        archive = resolve_canvas_archive(store.root, store.data_dir)
        if archive is None:
            self.send_json({"error": "Connect your Canvas-Archive folder first."}, status=404)
            return
        status, result = canvas_resync(archive, options)
        self.send_json(result, status=status)

    def handle_canvas_add_file(self) -> None:
        store = self._store()
        if not self.is_local_canvas_request():
            self.send_json({"error": "Add books and PDFs from local Study-OS."}, status=403)
            return
        try:
            size = int(self.headers.get("Content-Length", "-1"))
            if size > MAX_DOCUMENT_BYTES:
                self.close_connection = True
                self.send_json({"error": "File exceeds the 200 MB upload limit."}, status=413)
                return
            canvas_id = self.headers.get("X-Study-Course", "")
            encoded_name = self.headers.get("X-Study-Name", "")
            name = urllib.parse.unquote(encoded_name, errors="strict")
            if (
                size <= 0
                or self.headers.get("Transfer-Encoding")
                or self.headers.get_content_type() != "application/octet-stream"
                or not re.fullmatch(r"(?:local-)?[0-9]{1,20}", canvas_id)
                or not name or name.startswith(".") or "/" in name or "\\" in name or any(ord(ch) < 32 for ch in name)
                or Path(name).suffix.lower() not in COURSE_DOCUMENT_TYPES
            ):
                raise ValueError
        except ValueError:
            self.send_json({"error": "Choose a PDF, EPUB or PowerPoint file up to 200 MB."}, status=400)
            return
        archive = resolve_canvas_archive(store.root, store.data_dir)
        if archive is None:
            self.send_json({"error": "Connect your Canvas-Archive folder first."}, status=404)
            return
        self.connection.settimeout(35)
        status, result = add_canvas_document(archive, canvas_id, encoded_name, self.rfile, size)
        self.send_json(result, status=status)

    def _resolve_pad_bridge(self) -> tuple[str, str] | None:
        """Locate an installed local pad-study-mcp venv Python + script (zero extra deps in Study-OS)."""
        candidates: list[Path] = []
        env_dir = os.environ.get("PAD_STUDY_MCP_DIR", "").strip()
        if env_dir:
            candidates.append(Path(env_dir).expanduser())
        home = Path.home()
        candidates.extend([
            home / ".gemini" / "antigravity" / "scratch" / "pad-study-mcp",
            home / "pad-study-mcp",
            ROOT_DIR.parent / "pad-study-mcp",
        ])
        for folder in candidates:
            script = folder / "pad_study_mcp.py"
            if not script.is_file():
                continue
            for py_rel in (Path(".venv/bin/python"), Path(".venv/Scripts/python.exe")):
                py_bin = folder / py_rel
                if py_bin.is_file():
                    return str(py_bin), str(script)
        cli = shutil.which("pad-study-mcp")
        if cli:
            cli_dir = Path(cli).resolve().parent
            for py_name in ("python", "python3", "python.exe"):
                py_bin = cli_dir / py_name
                if py_bin.is_file():
                    return str(py_bin), ""
        return None

    def pad_bridge_status(self, probe: bool = False) -> dict[str, Any]:
        resolved = self._resolve_pad_bridge()
        if not resolved:
            return {"available": False, "reason": "pad-study-mcp not installed locally."}
        if not probe:
            return {"available": True}
        py_bin, script_path = resolved
        code = (
            "import json, sys; "
            "sys.path.insert(0, sys.argv[1]) if sys.argv[1] else None; "
            "import pad_study_mcp as m; "
            "print(m.pad_status())"
        )
        script_dir = str(Path(script_path).parent) if script_path else ""
        try:
            proc = subprocess.run(
                [py_bin, "-c", code, script_dir],
                capture_output=True, text=True, timeout=6, check=False,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                info = json.loads(proc.stdout.strip().splitlines()[-1])
                return {"available": True, **info}
        except (OSError, subprocess.TimeoutExpired, ValueError):
            pass
        return {"available": True, "online": False}

    def handle_pad_snap(self) -> None:
        if not self.is_local_canvas_request():
            self.send_json({"ok": False, "error": "Open the local Desktop Study-OS app first."}, status=403)
            return
        resolved = self._resolve_pad_bridge()
        if not resolved:
            self.send_json({"ok": False, "status": "not_installed", "error": "Install pad-study-mcp to snap directly from your Android tablet."})
            return
        py_bin, script_path = resolved
        code = (
            "import json, sys; "
            "sys.path.insert(0, sys.argv[1]) if sys.argv[1] else None; "
            "import pad_study_mcp as m; "
            "blocks = m.pad_peek(auto_crop=True, max_size=1200, allow_any_app=False); "
            "meta = json.loads(blocks[0].text) if blocks else {'status':'error'}; "
            "img = blocks[1].data if len(blocks) > 1 and getattr(blocks[1], 'data', None) else ''; "
            "mime = getattr(blocks[1], 'mimeType', 'image/jpeg') if len(blocks) > 1 else 'image/jpeg'; "
            "print(json.dumps({'meta': meta, 'image': img, 'mime': mime}))"
        )
        script_dir = str(Path(script_path).parent) if script_path else ""
        try:
            proc = subprocess.run(
                [py_bin, "-c", code, script_dir],
                capture_output=True, text=True, timeout=14, check=False,
            )
        except subprocess.TimeoutExpired:
            self.send_json({"ok": False, "status": "timeout", "error": "Tablet capture timed out — check Tailscale or USB connection."})
            return
        except OSError as exc:
            self.send_json({"ok": False, "status": "error", "error": str(exc)})
            return
        if proc.returncode != 0 or not proc.stdout.strip():
            self.send_json({"ok": False, "status": "error", "error": "Could not capture from tablet — run pad-study-mcp doctor to check ADB."})
            return
        try:
            out = json.loads(proc.stdout.strip().splitlines()[-1])
        except ValueError:
            self.send_json({"ok": False, "status": "error", "error": "Invalid capture output from pad-study-mcp."})
            return
        meta = out.get("meta") if isinstance(out.get("meta"), dict) else {}
        status = str(meta.get("status") or "error")
        img_b64 = str(out.get("image") or "")
        mime = str(out.get("mime") or "image/jpeg")
        if status == "ok" and img_b64:
            size = meta.get("image_size") if isinstance(meta.get("image_size"), list) else [0, 0]
            self.send_json({
                "ok": True,
                "status": "ok",
                "app": str(meta.get("app") or "Tablet"),
                "canvasHash": str(meta.get("canvas_hash") or ""),
                "width": int(size[0]) if len(size) > 0 else 0,
                "height": int(size[1]) if len(size) > 1 else 0,
                "bytes": int(meta.get("bytes") or 0),
                "elapsedMs": int(meta.get("elapsed_ms") or 0),
                "dataUrl": f"data:{mime};base64,{img_b64}",
            })
            return
        friendly = {
            "offline": "Tablet is offline — check Tailscale or USB cable.",
            "screen_off_or_locked": "Unlock your tablet screen before snapping.",
            "skipped_non_study_app": "Open StarNote, Notein, or another note app on your tablet first.",
            "untrusted_covisible_app": "Close non-study split-screen windows on your tablet first (privacy guard).",
            "blocked_for_privacy": "Blocked by tablet privacy guard (sensitive or FLAG_SECURE window visible).",
            "state_unverified": "Could not verify tablet lock state — try again.",
        }.get(status, str(meta.get("reason") or "Could not snap tablet canvas."))
        self.send_json({"ok": False, "status": status, "error": friendly})

    def _goodnotes_config_path(self) -> Path:
        return self._store().data_dir / "pad_config.json"

    def _resolve_goodnotes_folder(self) -> Path | None:
        """Locate configured or standard local Goodnotes / Notability Auto-Backup PDF folder."""
        cfg_file = self._goodnotes_config_path()
        if cfg_file.is_file():
            try:
                cfg = json.loads(cfg_file.read_text(encoding="utf-8"))
                custom = str(cfg.get("goodnotesFolder") or "").strip()
                if custom:
                    p = Path(custom).expanduser().resolve()
                    if p.is_dir():
                        return p
            except (OSError, ValueError):
                pass
        home = Path.home()
        candidates = [
            home / "Library" / "CloudStorage",
            home / "OneDrive",
            home / "Google Drive",
            home / "Dropbox",
            home / "Library" / "Mobile Documents" / "com~apple~CloudDocs",
        ]
        subnames = ("GoodNotes", "Goodnotes", "GoodNotes Backup", "Notability")
        for base in candidates:
            if not base.is_dir():
                continue
            for sub in subnames:
                direct = base / sub
                if direct.is_dir():
                    return direct.resolve()
            if base.name == "CloudStorage":
                try:
                    for child in base.iterdir():
                        if not child.is_dir():
                            continue
                        for sub in subnames:
                            nested = child / sub
                            if nested.is_dir():
                                return nested.resolve()
                except OSError:
                    pass
        return None

    def _find_latest_goodnotes_pdf(self, folder: Path) -> Path | None:
        best_path: Path | None = None
        best_mtime = -1.0
        root_real = folder.resolve()
        scanned = 0
        try:
            for item in root_real.rglob("*.pdf"):
                scanned += 1
                if scanned > 600:
                    break
                if item.name.startswith(".") or not item.is_file():
                    continue
                try:
                    real = item.resolve()
                    real.relative_to(root_real)
                    st = real.stat()
                    if st.st_size <= 0 or st.st_size > 40 * 1024 * 1024:
                        continue
                    if st.st_mtime > best_mtime:
                        best_mtime = st.st_mtime
                        best_path = real
                except (OSError, ValueError):
                    continue
        except OSError:
            return None
        return best_path

    def goodnotes_backup_status(self) -> dict[str, Any]:
        folder = self._resolve_goodnotes_folder()
        if not folder:
            return {"available": False}
        latest = self._find_latest_goodnotes_pdf(folder)
        return {
            "available": latest is not None,
            "folder": str(folder),
            "latestFile": latest.name if latest else "",
            "latestMtime": int(latest.stat().st_mtime * 1000) if latest else 0,
        }

    def handle_goodnotes_config(self) -> None:
        if not self.is_local_canvas_request():
            self.send_json({"error": "Open the local Desktop Study-OS app first."}, status=403)
            return
        body = self.read_json_body(max_bytes=8_192)
        raw = str(body.get("folder") or "").strip()
        if raw:
            target = Path(raw).expanduser().resolve()
            if not target.is_dir():
                self.send_json({"error": "Folder does not exist on this computer."}, status=400)
                return
            saved_val = str(target)
        else:
            saved_val = ""
        cfg_file = self._goodnotes_config_path()
        cfg_file.parent.mkdir(parents=True, exist_ok=True)
        cfg_file.write_text(json.dumps({"goodnotesFolder": saved_val}, indent=2), encoding="utf-8")
        self.send_json({"ok": True, **self.goodnotes_backup_status()})

    def handle_goodnotes_latest_pdf(self) -> None:
        folder = self._resolve_goodnotes_folder()
        if not folder:
            self.send_json({"error": "No Goodnotes or Notability Auto-Backup folder detected."}, status=404)
            return
        latest = self._find_latest_goodnotes_pdf(folder)
        if not latest:
            self.send_json({"error": "No PDF files found inside your Goodnotes / Notability backup folder yet."}, status=404)
            return
        try:
            raw = latest.read_bytes()
        except OSError:
            self.send_json({"error": "Could not read latest Goodnotes backup PDF."}, status=503)
            return
        safe_name = re.sub(r'[^A-Za-z0-9._ -]+', '_', latest.name)[:80] or 'goodnotes.pdf'
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "application/pdf")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("X-Goodnotes-File", safe_name)
        self.end_headers()
        self.wfile.write(raw)

    def handle_tutor(self, route: str) -> None:
        origin = self.headers.get("Origin")
        allowed = self.is_local_canvas_request() or (
            route == "/api/tutor/live"
            and self.is_loopback_request()
            and origin in self._trusted_tutor_web_origins()
        )
        if not allowed:
            self.send_json({"error": "Open the local Study-OS app first."}, status=403)
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size > 420_000:
                self.close_connection = True
                self.send_json({"error": "Tutor request exceeds size limit."}, status=413)
                return
            if size <= 0 or self.headers.get_content_type() != "application/json":
                raise ValueError("Invalid tutor request.")
            body = self.read_json_body(max_bytes=420_000)
            if route.endswith("/live"):
                self._live_tutor().update(body)
            else:
                self.save_source_link(body)
        except PayloadTooLargeError:
            self.send_json({"error": "Tutor request exceeds size limit."}, status=413)
            return
        except (OSError, ValueError) as error:
            self.send_json({"error": str(error) if isinstance(error, ValueError) else "Could not save the source link."},
                           status=400)
            return
        self.send_json({"ok": True})

    def save_source_link(self, body: dict) -> None:
        store = self._store()
        course_id, question_id = body.get("courseId"), body.get("questionId")
        if not isinstance(course_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", course_id):
            raise ValueError("Choose a course.")
        bank = store.load_course_bank(course_id) or {}
        if not any(q["id"] == question_id for q in bank.get("questions", [])):
            raise ValueError("Choose an exercise in this course.")
        path = body.get("path", "")
        archive = resolve_canvas_archive(store.root, store.data_dir)
        if path:
            page = body.get("page")
            if type(page) is not int or not 1 <= page <= 50_000 or not archive:
                raise ValueError("Choose a PDF and enter its page number.")
            files = canvas_course_documents(archive, str(bank.get("canvasId") or ""))
            source = next((file for file in files if file["path"] == path and file["kind"] == "pdf"), None)
            if not source:
                raise ValueError("Choose a PDF already in this course's local library.")
        with STATE_LOCK:
            links = read_source_links(store.data_dir)
            if path:
                links[question_id] = {"path": source["path"], "title": source["name"], "page": page}
            else:
                links.pop(question_id, None)
            atomic_write_json(store.data_dir / "state" / "question-source-links.json", links)

    def do_POST(self) -> None:
        if not self.is_valid_host():
            self.send_json({"error": "Invalid Host header."}, status=403)
            return
        try:
            self._handle_post()
        except (BrokenPipeError, ConnectionResetError):
            pass
        except PayloadTooLargeError:
            self.send_json({"error": "Request body too large."}, status=413)
        except BadRequestError as exc:
            self.send_json({"error": str(exc)}, status=400)
        except ProgressUnavailableError:
            self.send_json({
                "code": "progress_unavailable",
                "error": "Progress could not be read. Saving is paused to protect your work. Check the local progress file or its sync status, then retry.",
            }, status=503)
        except Exception:
            self.send_json({"error": "Internal server error."}, status=500)

    def _handle_post(self) -> None:
        store = self._store()
        parsed = urllib.parse.urlsplit(self.path)
        route = parsed.path

        if route == "/api/tutor/draft":
            if not self.is_local_canvas_request(require_origin=False):
                self.send_json({"error": "Only local MCP or Desktop Study-OS can queue a draft."}, status=403)
                return
            try:
                body = self.read_json_body(max_bytes=32_000)
                queued = self._live_tutor().queue_draft(
                    str(body.get("text") or ""),
                    replace=bool(body.get("replace")),
                    question_id=str(body.get("questionId") or ""),
                )
            except (PayloadTooLargeError, ValueError) as error:
                self.send_json({"error": str(error)}, status=400)
                return
            self.send_json({"ok": True, "draft": queued})
            return

        if route in ("/api/tutor/live", "/api/tutor/source-link"):
            self.handle_tutor(route)
            return

        if route == "/api/pad/snap":
            self.handle_pad_snap()
            return

        if route == "/api/pad/usb-connect":
            if not self.is_desktop_bridge_request(require_origin=True):
                self.send_json({"error": "USB-C wired bridge can only be triggered from local Study-OS."}, status=403)
                return
            body = self.read_json_body(max_bytes=8_192)
            port = int(getattr(self.server, "server_port", 8765) or 8765)
            launch = bool(body.get("launch", True))
            res = connect_usb_wired_pad(port=port, launch=launch, hub=self._local_pad_hub())
            self.send_json(res, status=200 if res.get("ok") else 400)
            return

        if route == "/api/pad/goodnotes/config":
            self.handle_goodnotes_config()
            return

        if route.startswith(CANVAS_BROWSER_API):
            self.handle_canvas_browser(route)
            return

        if route.startswith(VAULT_MIRROR_API):
            self.handle_vault_mirror(route)
            return

        if route == "/api/canvas/sync":
            self.handle_canvas_sync()
            return

        if route == "/api/canvas/add-file":
            self.handle_canvas_add_file()
            return

        if route == "/api/desktop/config":
            self.handle_desktop_config()
            return

        if route == "/api/desktop/self-update":
            self.handle_desktop_self_update()
            return

        if not self.is_allowed_post_origin():
            self.send_json({"error": "Cross-origin POST requests are forbidden."}, status=403)
            return

        body = self.read_json_body()

        if route == "/api/calendar/refresh":
            self.send_json(store.build_bootstrap(force_calendar=True))
            return

        if route == "/api/canvas/config":
            save_settings(
                store.data_dir,
                {
                    "canvasArchivePath": str(body.get("canvasArchivePath") or "").strip(),
                    "obsidianVaultPath": str(body.get("obsidianVaultPath") or "").strip(),
                },
            )
            self.send_json(store.build_bootstrap(force_calendar=False))
            return

        if route == "/api/canvas/open-resync":
            archive_dir = resolve_canvas_archive(store.root, store.data_dir)
            if archive_dir is None:
                self.send_json({"ok": False, "error": "Canvas-Archive folder not found."}, status=404)
                return
            res = launch_canvas_resync(archive_dir)
            self.send_json(res, status=200 if res.get("ok") else 400)
            return

        if route == "/api/canvas/import":
            with STATE_LOCK:
                if body.get("action") == "demo":
                    res = install_demo_course(store.root, store.data_dir)
                else:
                    _, courses_by_id = store.discover_courses()
                    sel_ids = body.get("canvasIds")
                    res = import_courses_from_canvas_archive(
                        store.root,
                        store.data_dir,
                        courses_by_id,
                        selected_canvas_ids=sel_ids if isinstance(sel_ids, list) else None,
                        overwrite=bool(body.get("overwrite", False)),
                    )
                boot = store.build_bootstrap(force_calendar=False)
            self.send_json({**res, "bootstrap": boot}, status=200 if res.get("ok") else 400)
            return

        if route == "/api/schedule/generate":
            if not self.is_local_canvas_request(require_origin=False):
                self.send_json({"error": "Open the local Study-OS app to generate this schedule."}, status=403)
                return
            with STATE_LOCK:
                _, courses_by_id = store.discover_courses()
                prog = store.load_progress()
                cur_cfg = load_custom_schedule(store.data_dir)
                incoming_prefs = body.get("prefs")
                if incoming_prefs is not None and not isinstance(incoming_prefs, dict):
                    raise BadRequestError("Invalid schedule preferences.")
                prefs = {**default_schedule_prefs(), **(cur_cfg.get("prefs") or {}), **(incoming_prefs or {})}
                ics_text = str(body.get("icsText") or "").strip()
                te_url = str(prefs.get("timeeditUrl") or "").strip()

                fixed_events: list[dict[str, Any]] = []
                try:
                    if ics_text:
                        fixed_events = parse_ics_events(ics_text)
                        if not fixed_events:
                            raise ValueError("No calendar events found.")
                    elif te_url:
                        fetched_ics = fetch_timeedit_ics(te_url)
                        fixed_events = parse_ics_events(fetched_ics)
                    elif cur_cfg.get("fixedEvents"):
                        fixed_events = cur_cfg["fixedEvents"]
                    else:
                        # Use Canvas-Archive TimeEdit snapshot if available
                        fb = load_fallback_from_canvas_archive(store.root, data_dir=store.data_dir, courses_by_id=courses_by_id)
                        fixed_events = [
                            {
                                "id": b["eventId"],
                                "summary": b["summary"],
                                "location": b.get("location", ""),
                                "start": b["startIso"],
                                "end": b["endIso"],
                            }
                            for b in fb
                        ]
                except Exception as exc:
                    self.send_json({"ok": False, "error": f"TimeEdit .ics error: {exc}"}, status=400)
                    return

                try:
                    gen = generate_adaptive_schedule(
                        fixed_events=fixed_events,
                        courses_by_id=courses_by_id,
                        progress_state=prog,
                        prefs=prefs,
                        days_ahead=14,
                    )
                except (ValueError, TypeError, OverflowError) as exc:
                    self.send_json({"error": str(exc)}, status=400)
                    return
                save_custom_schedule(
                    store.data_dir,
                    {
                        "enabled": True,
                        "source": "timeedit_auto_scheduler",
                        "prefs": prefs,
                        "estimate": gen["estimate"],
                        "blocks": gen["blocks"],
                        "fixedEvents": fixed_events if ics_text or cur_cfg.get("fixedEvents") and not te_url else [],
                    },
                )
                boot = store.build_bootstrap(force_calendar=True)
            study_count = sum(b["blockKind"] in ("study_block", "recall_sprint") for b in gen["blocks"])
            self.send_json({"ok": True, "estimate": gen["estimate"], "blockCount": len(gen["blocks"]), "studyCount": study_count, "bootstrap": boot})
            return

        if route == "/api/schedule/import-llm":
            with STATE_LOCK:
                if body.get("action") == "reset":
                    cur = load_custom_schedule(store.data_dir)
                    cur["enabled"] = False
                    cur.pop("fixedEvents", None)
                    save_custom_schedule(store.data_dir, cur)
                    boot = store.build_bootstrap(force_calendar=True)
                    self.send_json({"ok": True, "reset": True, "bootstrap": boot})
                    return

                raw_payload = str(body.get("payload") or "")
                _, courses_by_id = store.discover_courses()
                try:
                    blocks = parse_universal_schedule_payload(raw_payload, courses_by_id)
                except Exception as exc:
                    self.send_json({"ok": False, "error": str(exc)}, status=400)
                    return

                cur = load_custom_schedule(store.data_dir)
                cur.update(
                    {
                        "enabled": True,
                        "source": "llm_universal_import",
                        "blocks": blocks,
                    }
                )
                save_custom_schedule(store.data_dir, cur)
                boot = store.build_bootstrap(force_calendar=True)
            self.send_json({"ok": True, "blockCount": len(blocks), "bootstrap": boot})
            return

        if route == "/api/progress/status":
            # Mark 1 or multiple questions as not_started (uncomplete!), in_progress, done, revisit, or reset
            raw_qids = body.get("questionIds")
            if raw_qids is not None:
                if not isinstance(raw_qids, list) or len(raw_qids) > 5000:
                    raise BadRequestError("questionIds must be a list of IDs.")
                qids = [str(x) for x in raw_qids if x]
            elif body.get("questionId"):
                qids = [str(body["questionId"])]
            else:
                qids = []
            new_status = str(body.get("status") or "not_started")
            reset_work = bool(body.get("resetWork", False))
            if new_status not in ("not_started", "in_progress", "done", "revisit"):
                self.send_json({"error": "Invalid status"}, status=400)
                return
            with STATE_LOCK:
                prog = store.load_progress()
                recs = prog.setdefault("records", {})
                now_iso = datetime.now(OSLO_TZ).isoformat()
                for qid in qids:
                    rec = recs.setdefault(str(qid), {})
                    rec["status"] = new_status
                    if new_status == "done":
                        rec["aiAssisted"] = False
                    rec["updatedAt"] = now_iso
                    if reset_work or new_status == "not_started":
                        if reset_work:
                            for k in ("savedDraft", "savedChoice", "savedWiseflow", "checkedRubricIndices", "activeElapsedSec", "hintsUsed"):
                                rec.pop(k, None)
                            rec["draftResetAt"] = now_iso
                store.save_progress(prog)
                _, courses_by_id = store.discover_courses()
                analytics = build_full_analytics(store.root, courses_by_id, prog, data_dir=store.data_dir)
            self.send_json({"ok": True, "updated": len(qids), "status": new_status, "analytics": analytics})
            return

        if route == "/api/progress/draft":
            qid = str(body.get("questionId") or "")
            if not qid:
                self.send_json({"error": "Missing questionId"}, status=400)
                return
            hints_used = _parse_finite_int(body.get("hintsUsed"), 0, "hintsUsed") if "hintsUsed" in body else None
            active_elapsed = (
                round(_parse_finite_float(body.get("activeElapsedSec"), 0.0, "activeElapsedSec"), 1)
                if "activeElapsedSec" in body
                else None
            )
            with STATE_LOCK:
                prog = store.load_progress()
                rec = prog.setdefault("records", {}).setdefault(qid, {})
                if "draft" in body:
                    rec["savedDraft"] = str(body["draft"] or "")
                if "choice" in body:
                    rec["savedChoice"] = body["choice"]
                if "wiseflowAnswers" in body and isinstance(body["wiseflowAnswers"], dict):
                    rec["savedWiseflow"] = body["wiseflowAnswers"]
                if "checkedRubricIndices" in body:
                    rec["checkedRubricIndices"] = body["checkedRubricIndices"]
                if hints_used is not None:
                    rec["hintsUsed"] = hints_used
                if active_elapsed is not None:
                    rec["activeElapsedSec"] = active_elapsed
                if "profile" in body:
                    rec["lastProfile"] = str(body["profile"])
                has_wf = any(str(v).strip() != "" for v in (rec.get("savedWiseflow") or {}).values())
                has_work = bool(rec.get("savedDraft", "").strip() or rec.get("savedChoice") is not None or has_wf)
                if has_work:
                    rec.pop("draftResetAt", None)
                if (rec.get("status") in (None, "not_started")) and has_work:
                    rec["status"] = "in_progress"
                rec["updatedAt"] = datetime.now(OSLO_TZ).isoformat()
                store.save_progress(prog)
            self.send_json({"ok": True})
            return

        if route == "/api/attempt":
            qid = str(body.get("questionId") or "")
            cid = str(body.get("courseId") or "")
            if not qid or not cid:
                self.send_json({"error": "Missing questionId or courseId"}, status=400)
                return

            ai_assisted = bool(body.get("aiAssisted", False))
            ai_assisted_source = str(body.get("aiAssistedSource") or "")[:32]
            assisted = bool(body.get("assisted", False) or ai_assisted)
            active_sec = _parse_finite_float(body.get("activeSec"), 1.0, "activeSec")
            ai_par_sec = _parse_finite_float(body.get("aiParSec"), 120.0, "aiParSec")
            hints_used = _parse_finite_int(body.get("hintsUsed"), 0, "hintsUsed")
            hint_handicap_sec = _parse_finite_float(body.get("hintHandicapSec"), 30.0, "hintHandicapSec")
            quality_accuracy = _parse_finite_float(body.get("qualityAccuracy"), 0.0, "qualityAccuracy")
            focus_switch_count = _parse_finite_int(body.get("focusSwitchCount"), 0, "focusSwitchCount")
            away_elapsed_sec = round(_parse_finite_float(body.get("awayElapsedSec"), 0.0, "awayElapsedSec"), 1)
            manual_pause_count = _parse_finite_int(body.get("manualPauseCount"), 0, "manualPauseCount")

            metrics = compute_attempt_metrics(
                active_sec=active_sec,
                ai_par_sec=ai_par_sec,
                hints_used=hints_used,
                hint_handicap_sec=hint_handicap_sec,
                quality_accuracy=quality_accuracy,
                assisted=assisted,
            )
            default_grade = 1 if ai_assisted else metrics["suggestedFsrsGrade"]
            fsrs_grade = _parse_finite_int(body.get("fsrsGrade"), default_grade, "fsrsGrade")
            now = datetime.now(OSLO_TZ)

            with STATE_LOCK:
                prog = store.load_progress()
                rec = prog.setdefault("records", {}).setdefault(qid, {})
                prev_fsrs = dict(rec["fsrs"]) if isinstance(rec.get("fsrs"), dict) else None
                rec["prevFsrsSnapshot"] = prev_fsrs
                rec["fsrs"] = update_fsrs_card(prev_fsrs, fsrs_grade, now)
                rec["attemptCount"] = int(rec.get("attemptCount") or 0) + 1
                rec["lastAttemptAt"] = now.isoformat()
                rec["lastAttempt"] = metrics
                if body.get("draft") is not None:
                    draft_str = str(body["draft"])
                    if draft_str.strip() or not body.get("freshExamSit"):
                        rec["savedDraft"] = draft_str
                    if draft_str.strip():
                        rec.pop("draftResetAt", None)
                if body.get("choice") is not None:
                    rec["savedChoice"] = body["choice"]
                    rec.pop("draftResetAt", None)
                if isinstance(body.get("wiseflowAnswers"), dict):
                    has_incoming_wf = any(str(v).strip() != "" for v in body["wiseflowAnswers"].values())
                    if has_incoming_wf or not body.get("freshExamSit"):
                        rec["savedWiseflow"] = body["wiseflowAnswers"]
                    if has_incoming_wf:
                        rec.pop("draftResetAt", None)
                if body.get("checkedRubricIndices") is not None:
                    rec["checkedRubricIndices"] = body["checkedRubricIndices"]

                # Automatic status update (preserve prior 'done' on fresh exam retakes so completed bars never drop!)
                explicit_status = body.get("explicitStatus")
                is_fresh_retake = bool(body.get("freshExamSit"))
                prev_status = rec.get("status")
                if explicit_status in ("not_started", "in_progress", "done", "revisit"):
                    rec["status"] = explicit_status
                elif ai_assisted:
                    rec["status"] = "done" if (is_fresh_retake and prev_status == "done") else "revisit"
                else:
                    rec["status"] = "done" if (metrics["qualityAccuracy"] >= 0.75 or (is_fresh_retake and prev_status == "done")) else "revisit"

                if ai_assisted:
                    rec["aiAssisted"] = True
                    rec["lastAiAssistedAt"] = now.isoformat()
                    rec["aiAssistedCount"] = int(rec.get("aiAssistedCount") or 0) + 1
                elif not assisted and metrics["qualityAccuracy"] >= 0.75:
                    rec["aiAssisted"] = False

                if metrics["beatAi"]:
                    rec["beatAiCount"] = int(rec.get("beatAiCount") or 0) + 1
                if not ai_assisted and metrics["qualityAccuracy"] >= 0.85:
                    prev_pb = rec.get("pbEffectiveSec")
                    if prev_pb is None or metrics["effectiveSec"] < float(prev_pb):
                        rec["pbEffectiveSec"] = metrics["effectiveSec"]

                store.save_progress(prog)

                _, courses_by_id = store.discover_courses()
                q_obj = None
                if cid in courses_by_id:
                    for cand_q in courses_by_id[cid].get("questions") or []:
                        if cand_q.get("id") == qid:
                            q_obj = cand_q
                            break
                raw_dlpfc = body.get("dlpfcTier")
                if not isinstance(raw_dlpfc, bool) and raw_dlpfc in (1, 2, 3):
                    dlpfc_tier = int(raw_dlpfc)
                elif q_obj is not None:
                    dlpfc_tier = effective_dlpfc_tier(q_obj, prev_fsrs and {"status": "done", "fsrs": prev_fsrs} or None)[0]
                else:
                    dlpfc_tier = 1 if body.get("kind") == "mcq" else 2

                raw_switches = body.get("focusSwitches")
                clean_switches = raw_switches[-25:] if isinstance(raw_switches, list) else []

                attempt_row = {
                    "timestamp": now.isoformat(),
                    "sessionId": body.get("sessionId") or "",
                    "courseId": cid,
                    "questionId": qid,
                    "topicId": str(body.get("topicId") or ""),
                    "kind": str(body.get("kind") or "mcq"),
                    "dlpfcTier": dlpfc_tier,
                    "profile": str(body.get("profile") or "learning"),
                    "hintsUsed": hints_used,
                    "assisted": assisted,
                    "aiAssisted": ai_assisted,
                    "aiAssistedSource": ai_assisted_source,
                    "fsrsGrade": fsrs_grade,
                    "focusSwitchCount": focus_switch_count,
                    "awayElapsedSec": away_elapsed_sec,
                    "manualPauseCount": manual_pause_count,
                    "focusSwitches": clean_switches,
                    **metrics,
                }
                append_jsonl(store.attempts_path, attempt_row)

                analytics = build_full_analytics(store.root, courses_by_id, prog, data_dir=store.data_dir)

            self.send_json(
                {
                    "ok": True,
                    "attempt": attempt_row,
                    "record": rec,
                    "analytics": analytics,
                }
            )
            return

        if route == "/api/progress/difficulty":
            # Optional 1-click perceived difficulty / FSRS override (`fsrsGrade` in 1..4 or `personalDifficulty` in 1..3)
            qid = str(body.get("questionId") or "")
            if not qid:
                self.send_json({"error": "Missing questionId"}, status=400)
                return
            grade_raw = body.get("fsrsGrade")
            pdiff_raw = body.get("personalDifficulty")
            parsed_grade = max(1, min(4, _parse_finite_int(grade_raw, 3, "fsrsGrade"))) if grade_raw is not None else None
            parsed_pdiff = (
                None
                if pdiff_raw in (None, 0, "auto", "")
                else max(1, min(3, _parse_finite_int(pdiff_raw, 2, "personalDifficulty")))
            )
            now = datetime.now(OSLO_TZ)
            with STATE_LOCK:
                prog = store.load_progress()
                rec = prog.setdefault("records", {}).setdefault(qid, {})
                if parsed_grade is not None:
                    base_fsrs = rec.get("prevFsrsSnapshot") if "prevFsrsSnapshot" in rec else rec.get("fsrs")
                    rec["fsrs"] = update_fsrs_card(base_fsrs, parsed_grade, now)
                    rec["lastUserGrade"] = parsed_grade
                    # Map FSRS grade (1=Again, 2=Hard, 3=Good, 4=Easy) -> personalDifficulty (3=Hard, 2=Standard, 1=Easy)
                    rec["personalDifficulty"] = 3 if parsed_grade in (1, 2) else (1 if parsed_grade == 4 else 2)
                    if parsed_grade == 1 or (rec.get("aiAssisted") and parsed_grade == 2):
                        rec["status"] = "revisit"
                    elif parsed_grade in (3, 4) and rec.get("status") == "revisit":
                        rec["status"] = "done"
                elif pdiff_raw is not None:
                    if pdiff_raw in (0, "auto", ""):
                        rec.pop("personalDifficulty", None)
                    else:
                        rec["personalDifficulty"] = parsed_pdiff
                rec["updatedAt"] = now.isoformat()
                store.save_progress(prog)
                _, courses_by_id = store.discover_courses()
                analytics = build_full_analytics(store.root, courses_by_id, prog, data_dir=store.data_dir)
            self.send_json({"ok": True, "record": rec, "analytics": analytics})
            return

        if route == "/api/progress/ai-assisted":
            qid = str(body.get("questionId") or "")
            if not qid:
                self.send_json({"error": "Missing questionId"}, status=400)
                return
            flag = bool(body.get("aiAssisted", False))
            now = datetime.now(OSLO_TZ)
            with STATE_LOCK:
                prog = store.load_progress()
                rec = prog.setdefault("records", {}).setdefault(qid, {})
                was_ai = bool(rec.get("aiAssisted"))
                rec["aiAssisted"] = flag
                base_fsrs = rec.get("prevFsrsSnapshot") if "prevFsrsSnapshot" in rec else rec.get("fsrs")
                last_att = rec.get("lastAttempt") if isinstance(rec.get("lastAttempt"), dict) else {}
                try:
                    last_q_acc = float(last_att.get("qualityAccuracy", 1.0))
                except (TypeError, ValueError):
                    last_q_acc = 1.0
                if flag:
                    rec["status"] = "revisit"
                    rec["lastAiAssistedAt"] = str(body.get("attemptTimestamp") or now.isoformat())
                    if not was_ai:
                        rec["aiAssistedCount"] = int(rec.get("aiAssistedCount") or 0) + 1
                    rec["fsrs"] = update_fsrs_card(base_fsrs, 1, now)
                else:
                    if was_ai and int(rec.get("aiAssistedCount") or 0) > 0:
                        rec["aiAssistedCount"] = max(0, int(rec.get("aiAssistedCount") or 0) - 1)
                    if rec.get("status") == "revisit" and last_q_acc >= 0.75 and int(rec.get("lastUserGrade") or 3) >= 2:
                        rec["status"] = "done"
                    rec["fsrs"] = update_fsrs_card(base_fsrs, 3 if last_q_acc >= 0.85 else 2, now)
                rec["updatedAt"] = now.isoformat()
                store.save_progress(prog)
                _, courses_by_id = store.discover_courses()
                analytics = build_full_analytics(store.root, courses_by_id, prog, data_dir=store.data_dir)
            self.send_json({"ok": True, "record": rec, "analytics": analytics})
            return

        if route == "/api/progress/audit":
            qid = str(body.get("questionId") or "").strip()
            if not qid:
                self.send_json({"error": "Missing questionId"}, status=400)
                return
            audited_acc = max(0.0, min(1.0, round(_parse_finite_float(body.get("auditedAccuracy"), 0.0, "auditedAccuracy"), 3)))
            raw_checked = body.get("checkedRubricIndices")
            clean_checked: list[int] | None = None
            if isinstance(raw_checked, list):
                seen_idx: set[int] = set()
                clean_checked = []
                for x in raw_checked:
                    if isinstance(x, bool):
                        continue
                    try:
                        iv = int(x)
                    except (TypeError, ValueError):
                        continue
                    if 0 <= iv < 32 and iv not in seen_idx:
                        seen_idx.add(iv)
                        clean_checked.append(iv)
                clean_checked.sort()
            raw_missed = body.get("missedIndices")
            clean_missed = [int(x) for x in raw_missed if not isinstance(x, bool) and isinstance(x, (int, float)) and 0 <= int(x) < 32] if isinstance(raw_missed, list) else []
            verdict = str(body.get("verdict") or "adjusted")[:32]
            req_status = str(body.get("newStatus") or "")
            model_label = str(body.get("modelLabel") or "Adamlite")[:80]
            summary_txt = str(body.get("summary") or "")[:400]
            attempt_at = str(body.get("attemptAt") or "").strip()
            now = datetime.now(OSLO_TZ)
            audited_at = str(body.get("auditedAt") or now.isoformat())
            audit_id = str(body.get("auditId") or f"aud_{int(now.timestamp())}")[:64]

            with STATE_LOCK:
                prog = store.load_progress()
                rec = prog.setdefault("records", {}).setdefault(qid, {})
                if clean_checked is not None:
                    rec["checkedRubricIndices"] = clean_checked
                is_ai_assisted = bool(rec.get("aiAssisted"))
                if is_ai_assisted:
                    target_status = "revisit"
                elif req_status in ("done", "revisit"):
                    target_status = req_status
                else:
                    target_status = "done" if audited_acc >= 0.75 else "revisit"
                rec["status"] = target_status
                if target_status == "done" and not is_ai_assisted:
                    rec["clearCount"] = max(1, int(rec.get("clearCount") or 0))

                rec["lastAudit"] = {
                    "id": audit_id,
                    "auditedAt": audited_at,
                    "modelLabel": model_label,
                    "auditedAccuracy": audited_acc,
                    "verdict": verdict,
                    "summary": summary_txt,
                    "missedIndices": clean_missed,
                }

                beat_ai_delta = 0

                def _patch_attempt(att: dict[str, Any]) -> dict[str, Any]:
                    nonlocal beat_ai_delta
                    prev_acc = att.get("qualityAccuracy")
                    if "selfAccuracyBeforeAudit" not in att and isinstance(prev_acc, (int, float)):
                        att["selfAccuracyBeforeAudit"] = round(float(prev_acc), 3)
                    prev_beat = bool(att.get("beatAi"))
                    att_active = max(1.0, float(att.get("activeSec") or 1.0))
                    att_par = max(1.0, float(att.get("aiParSec") or 120.0))
                    att_hints = max(0, int(att.get("hintsUsed") or 0))
                    att_handicap = max(0.0, float(att.get("hintHandicapSec") or 30.0))
                    att_assisted = bool(att.get("assisted") or att.get("aiAssisted") or is_ai_assisted)
                    recalc = compute_attempt_metrics(
                        active_sec=att_active,
                        ai_par_sec=att_par,
                        hints_used=att_hints,
                        hint_handicap_sec=att_handicap,
                        quality_accuracy=audited_acc,
                        assisted=att_assisted,
                    )
                    new_beat = bool(recalc["beatAi"])
                    if bool(att.get("profile") == "exam" and att.get("refUsed") and not att.get("openBookExam")):
                        new_beat = False
                    if prev_beat != new_beat:
                        beat_ai_delta = 1 if new_beat else -1
                    att["qualityAccuracy"] = audited_acc
                    att["beatAi"] = new_beat
                    att["paceRatio"] = min(1.0, float(recalc["paceRatio"]))
                    att["verificationTier"] = "ai_audited"
                    if clean_checked is not None:
                        att["checkedRubricIndices"] = clean_checked
                    att["auditedBy"] = model_label
                    att["auditedAt"] = audited_at
                    att["auditSummary"] = summary_txt
                    return att

                updated_attempt = update_latest_attempt_jsonl(store.attempts_path, qid, attempt_at, _patch_attempt)
                if isinstance(rec.get("lastAttempt"), dict):
                    rec["lastAttempt"]["qualityAccuracy"] = audited_acc
                    rec["lastAttempt"]["verificationTier"] = "ai_audited"
                    if updated_attempt is not None:
                        rec["lastAttempt"]["beatAi"] = updated_attempt["beatAi"]
                        rec["lastAttempt"]["paceRatio"] = updated_attempt["paceRatio"]
                if beat_ai_delta != 0:
                    rec["beatAiCount"] = max(0, int(rec.get("beatAiCount") or 0) + beat_ai_delta)

                base_fsrs = rec.get("prevFsrsSnapshot") if "prevFsrsSnapshot" in rec else rec.get("fsrs")
                fsrs_grade = 1 if (target_status == "revisit" or verdict == "demoted") else (3 if audited_acc >= 0.9 else 2)
                rec["fsrs"] = update_fsrs_card(base_fsrs, fsrs_grade, now)
                rec["personalDifficulty"] = 3 if fsrs_grade == 1 else 2
                rec["updatedAt"] = now.isoformat()
                store.save_progress(prog)
                _, courses_by_id = store.discover_courses()
                analytics = build_full_analytics(store.root, courses_by_id, prog, data_dir=store.data_dir)
            self.send_json({"ok": True, "record": rec, "attempt": updated_attempt, "analytics": analytics})
            return

        if route == "/api/session":
            now = datetime.now(OSLO_TZ)
            wall_sec = max(1.0, _parse_finite_float(body.get("wallSec"), 60.0, "wallSec"))
            active_sec = max(0.0, _parse_finite_float(body.get("activeSec"), 0.0, "activeSec"))
            focus_density = round(min(1.0, active_sec / wall_sec), 3) if wall_sec > 0 else 0.85
            avg_q = _parse_finite_float(body.get("avgAccuracy"), 0.0, "avgAccuracy")
            avg_pr = _parse_finite_float(body.get("avgPaceRatio"), 0.0, "avgPaceRatio")
            reviewed_count = _parse_finite_int(body.get("reviewedCount"), 0, "reviewedCount")
            beat_ai_count = _parse_finite_int(body.get("beatAiCount"), 0, "beatAiCount")
            focus_switch_count = _parse_finite_int(body.get("focusSwitchCount"), 0, "focusSwitchCount")
            away_sec = round(max(0.0, _parse_finite_float(body.get("awaySec"), 0.0, "awaySec")), 1)
            high_dlpfc_sec = round(max(0.0, _parse_finite_float(body.get("highDlpfcSec"), 0.0, "highDlpfcSec")), 1)

            upi = (
                round(100.0 * (0.45 * avg_q + 0.35 * min(avg_pr, 1.35) + 0.20 * focus_density))
                if reviewed_count > 0
                else None
            )

            session_row = {
                "sessionId": body.get("sessionId") or f"ses-{int(now.timestamp())}",
                "startedAt": body.get("startedAt") or now.isoformat(),
                "endedAt": now.isoformat(),
                "courseId": body.get("courseId") or "mixed",
                "topicIds": body.get("topicIds") or [],
                "profile": body.get("profile") or "learning",
                "calendarEventId": body.get("calendarEventId") or "",
                "calendarSummary": body.get("calendarSummary") or "",
                "reviewedCount": reviewed_count,
                "beatAiCount": beat_ai_count,
                "activeSec": round(active_sec, 1),
                "wallSec": round(wall_sec, 1),
                "focusDensity": focus_density,
                "focusSwitchCount": focus_switch_count,
                "awaySec": away_sec,
                "highDlpfcSec": high_dlpfc_sec,
                "avgAccuracy": round(avg_q, 3),
                "avgPaceRatio": round(avg_pr, 3),
                "upi": upi,
                "checkIn": body.get("checkIn") or None,
            }

            with STATE_LOCK:
                prog = store.load_progress()
                catalog, courses_by_id = store.discover_courses()
                append_jsonl(store.sessions_path, session_row)
                analytics = build_full_analytics(store.root, courses_by_id, prog, data_dir=store.data_dir)
                cal = store.load_or_refresh_calendar(force=False, courses_by_id=courses_by_id)
                sessions = read_jsonl(store.sessions_path, max_lines=200)
                try:
                    write_obsidian_dashboard(store.root, catalog, analytics, cal.get("blocks") or [], sessions, data_dir=store.data_dir)
                except Exception:
                    pass

            self.send_json({"ok": True, "session": session_row, "analytics": analytics})
            return

        if route == "/api/account-owner":
            pid = str(body.get("profileId") or "").strip()
            nick = str(body.get("nickname") or "").strip()
            force = bool(body.get("force"))
            if not pid:
                self.send_json({"ok": False, "error": "Missing profileId"}, status=400)
                return
            with STATE_LOCK:
                bound, owner = store.save_account_owner(pid, nick, force=force)
            if not bound:
                self.send_json(
                    {"ok": False, "conflict": True, "owner": owner, "error": "Desktop study files belong to another account."},
                    status=409,
                )
                return
            self.send_json({"ok": True, "owner": owner})
            return

        if route == "/api/sync-merge":
            # Non-destructive bi-directional merge from Study-OS Cloud backup into local data/.
            merged_records = 0
            added_attempts = 0
            added_sessions = 0
            with STATE_LOCK:
                req_pid = str(body.get("profileId") or "").strip()
                owner = store.load_account_owner()
                if req_pid and owner and owner.get("profileId") and owner["profileId"] != req_pid:
                    self.send_json(
                        {"ok": False, "conflict": True, "owner": owner, "error": "Desktop study files belong to another account."},
                        status=409,
                    )
                    return
                prog = store.load_progress()
                recs = prog.setdefault("records", {})
                src_prog = body.get("progress")
                src_recs = src_prog.get("records") if isinstance(src_prog, dict) else None
                if isinstance(src_recs, dict):
                    for raw_qid, incoming in src_recs.items():
                        if not isinstance(incoming, dict):
                            continue
                        qid = str(raw_qid)
                        existing = recs.get(qid)
                        if not isinstance(existing, dict):
                            recs[qid] = incoming
                            merged_records += 1
                            continue
                        inc_att = int(incoming.get("attemptCount") or incoming.get("attempts") or 0)
                        cur_att = int(existing.get("attemptCount") or existing.get("attempts") or 0)
                        inc_ts = str(incoming.get("updatedAt") or incoming.get("lastAttemptAt") or "")
                        cur_ts = str(existing.get("updatedAt") or existing.get("lastAttemptAt") or "")
                        if inc_att > cur_att or (inc_att == cur_att and inc_ts > cur_ts):
                            merged = {**existing, **incoming}
                            if not merged.get("savedDraft") and existing.get("savedDraft"):
                                merged["savedDraft"] = existing["savedDraft"]
                            recs[qid] = merged
                            merged_records += 1
                    store.save_progress(prog)

                src_attempts = body.get("attempts")
                if isinstance(src_attempts, list) and src_attempts:
                    existing_attempts = read_jsonl(store.attempts_path, max_lines=25000)
                    seen_att = {
                        (str(a.get("timestamp") or a.get("ts") or ""), str(a.get("questionId") or ""), str(a.get("sessionId") or ""))
                        for a in existing_attempts
                        if isinstance(a, dict)
                    }
                    for att in src_attempts:
                        if not isinstance(att, dict) or not att.get("questionId"):
                            continue
                        key = (str(att.get("timestamp") or att.get("ts") or ""), str(att.get("questionId") or ""), str(att.get("sessionId") or ""))
                        if key in seen_att:
                            continue
                        seen_att.add(key)
                        append_jsonl(store.attempts_path, att)
                        added_attempts += 1

                src_sessions = body.get("sessions")
                if isinstance(src_sessions, list) and src_sessions:
                    existing_sessions = read_jsonl(store.sessions_path, max_lines=8000)
                    seen_sess = {
                        str(s.get("sessionId") or s.get("startedAt") or "")
                        for s in existing_sessions
                        if isinstance(s, dict)
                    }
                    for sess in src_sessions:
                        if not isinstance(sess, dict):
                            continue
                        sk = str(sess.get("sessionId") or sess.get("startedAt") or "")
                        if not sk or sk in seen_sess:
                            continue
                        seen_sess.add(sk)
                        append_jsonl(store.sessions_path, sess)
                        added_sessions += 1

            self.send_json({
                "ok": True,
                "mergedRecords": merged_records,
                "addedAttempts": added_attempts,
                "addedSessions": added_sessions,
            })
            return

        if route == "/api/import-legacy":
            # Supports both Study-OS backups and legacy `Economics I Original Questions.html` exports!
            imported = 0
            with STATE_LOCK:
                prog = store.load_progress()
                recs = prog.setdefault("records", {})
                if body.get("format") == "study-os-backup-v1" and isinstance(body.get("progress"), dict):
                    src_recs = body["progress"].get("records") or {}
                    if isinstance(src_recs, dict):
                        for qid, r in src_recs.items():
                            if isinstance(r, dict):
                                recs[str(qid)] = r
                                imported += 1
                elif isinstance(body.get("records"), dict):
                    # Legacy Economics I Original Questions (`econ-originals-v1`)
                    for old_id, r in body["records"].items():
                        if not isinstance(r, dict):
                            continue
                        new_id = old_id if ":" in old_id else f"econ-2522:{old_id}"
                        dst = recs.setdefault(new_id, {})
                        st = r.get("status")
                        if not st:
                            if r.get("self") == "retry" or r.get("correct") is False:
                                st = "revisit"
                            elif r.get("self") == "solved" or r.get("correct") is True:
                                st = "done"
                            elif r.get("savedDraft") or r.get("savedChoice") is not None:
                                st = "in_progress"
                            else:
                                st = "not_started"
                        dst["status"] = st
                        if r.get("savedDraft"):
                            dst["savedDraft"] = r["savedDraft"]
                        if r.get("savedChoice") is not None:
                            dst["savedChoice"] = r["savedChoice"]
                        imported += 1
                store.save_progress(prog)
            self.send_json({"ok": True, "importedRecords": imported})
            return

        self.send_json({"error": "Unknown API endpoint"}, status=404)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run Study-OS local server.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--open", action="store_true", help="Open browser on start")
    args = parser.parse_args()

    if args.host.strip().lower() not in LOOPBACK_HOSTS:
        parser.error("Study-OS only binds to loopback hosts (127.0.0.1, localhost, or ::1).")

    url = f"http://{args.host}:{args.port}"
    try:
        server = ThreadingHTTPServer((args.host, args.port), StudyOSHandler)
    except OSError:
        # Already running on this port! Just open browser if requested.
        print(f"Study-OS is already running at {url}")
        if args.open:
            webbrowser.open(url)
        return

    print(f"Study-OS running at {url}")
    print(f"Data directory (OneDrive-synced): {DATA_DIR}")
    if args.open:
        threading.Timer(0.35, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Study-OS server.")
    finally:
        STORE.stop_desktop_tracker()
        server.server_close()


if __name__ == "__main__":
    main()
