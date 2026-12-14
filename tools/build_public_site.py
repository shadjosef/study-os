#!/usr/bin/env python3
"""Build a Static Public Web Bundle (`dist/`) of Study-OS for GitHub Pages / Custom Domains.

Bundles:
  1. The zero-build Study-OS Single-Page App (`app/public/*`).
  2. Multi-Semester Reference Sheets (`Obsidian Vault` Markdown + SVG diagrams),
     rewriting `/api/vault-asset` image links to static `./static-data/vault-assets/...`.
  3. Copyright-safe Practice & WISEflow FLOWmulti Simulator banks (`synthetic_drill`
     and `mock_exam` items without copyrighted PDF crops, plus `examples/demo-course`).
  4. Zero personal student progress, logs, or calendar events (each visitor's progress
     persists privately in their own browser's `localStorage`).

Usage:
  python3 tools/build_public_site.py                    # Builds ./dist
  python3 tools/build_public_site.py --cname studyos.me # Also writes ./dist/CNAME
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
from html import escape
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from typing import Any
from urllib.parse import quote, unquote, urlsplit
from zipfile import ZIP_DEFLATED, ZipFile

ROOT_DIR = Path(__file__).resolve().parent.parent
APP_DIR = ROOT_DIR / "app"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

from dlpfc import classify_intrinsic_dlpfc  # noqa: E402
from obsidian_sync import (  # noqa: E402
    discover_reference_library,
    parse_headings,
    rewrite_obsidian_markdown,
    strip_frontmatter,
    vault_root,
)
from server import STORE, merge_course_practice  # noqa: E402


def ref_slug(rel_file: str) -> str:
    stem = re.sub(r"\.md$", "", rel_file, flags=re.I).lower()
    return re.sub(r"[^a-z0-9]+", "-", stem).strip("-")


def rewrite_static_vault_assets(
    md_text: str,
    source_rel_file: str,
    v_root: Path,
    out_vault_assets_dir: Path,
) -> str:
    """Copy referenced Vault SVG/image assets into `dist/static-data/vault-assets/` and rewrite URLs."""
    rewritten = rewrite_obsidian_markdown(md_text, source_rel_file, v_root=v_root)

    def _replace_api_asset(m: re.Match[str]) -> str:
        alt = m.group(1)
        qs = m.group(2)
        params: dict[str, str] = {}
        for part in qs.split("&"):
            if "=" in part:
                k, v = part.split("=", 1)
                from urllib.parse import unquote
                params[k] = unquote(v)
        rel_path = params.get("path", "").lstrip("/\\")
        from_dir = params.get("from", "")
        candidates = []
        if from_dir:
            candidates.append((v_root / from_dir / rel_path).resolve())
        candidates.append((v_root / rel_path).resolve())
        resolved: Path | None = None
        for cand in candidates:
            if cand.is_file() and v_root in cand.parents:
                resolved = cand
                break
        if not resolved and rel_path:
            fname = Path(rel_path).name
            for hit in v_root.rglob(fname):
                if hit.is_file() and ".obsidian" not in hit.parts:
                    resolved = hit
                    break
        if not resolved:
            return m.group(0)
        rel_in_vault = resolved.relative_to(v_root).as_posix()
        dst = out_vault_assets_dir / rel_in_vault
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(resolved, dst)
        return f"![{alt}](./static-data/vault-assets/{rel_in_vault})"

    return re.sub(r"!\[([^\]]*)\]\(/api/vault-asset\?([^)]+)\)", _replace_api_asset, rewritten)


SOLUTION_DOC_RE = re.compile(
    r"solution|guideline|evaluation|examiner\s*guide|marking|eba11805l\.pdf|20\d\d[hv]_.*l\.pdf",
    re.I,
)
BOOK_SOURCE_RE = re.compile(r"textbook|atrill|mclaney|/Books/", re.I)


FLAGSHIP_MODEL_RE = re.compile(
    r"\b(4\s*neon|neon\s*xhigh|gemini\s*4\s*(?:neon|pro|ultra)|gemini\s*3(?:\.\d)?\s*pro|"
    r"gemini\s*2\.5\s*pro|claude[\s-]*(?:opus|4(?:\.\d)?[\s-]*opus)|gpt-5(?:\.\d)?[\s-]*pro|o3-pro|o1-pro)\b",
    re.I,
)
UNLOGGED_MODEL_RE = re.compile(
    r"unlogged|legacy|unknown|calibrated from|your own ai|shared link|shared set|quick cards|mcp",
    re.I,
)


def classify_model_tier(model_name: str | None, explicit_tier: str | None = None) -> str:
    """Classify an AI generation model as flagship, standard (non-flagship), or unlogged."""
    exp = str(explicit_tier or "").strip().lower()
    if exp in {"flagship", "standard", "unlogged"}:
        return exp
    s = str(model_name or "").strip()
    if not s or UNLOGGED_MODEL_RE.search(s):
        return "unlogged"
    if FLAGSHIP_MODEL_RE.search(s):
        return "flagship"
    return "standard"


def build_question_provenance(q: dict[str, Any], collections_by_id: dict[str, dict[str, Any]]) -> dict[str, Any]:
    """Attach explicit, honest provenance & LLM attribution metadata to every question."""
    existing = q.get("provenance") if isinstance(q.get("provenance"), dict) else {}
    origin = str(q.get("origin") or "")
    col_id = str(q.get("collectionId") or "")
    col_title = str((collections_by_id.get(col_id) or {}).get("title") or col_id)
    explicit_model = existing.get("llmModel") or q.get("generatedBy") or q.get("llmModel") or q.get("modelLabel")
    explicit_model_id = existing.get("llmModelId") or q.get("llmModelId") or q.get("modelId")
    explicit_tier = existing.get("modelTier") or q.get("modelTier")
    created_at = existing.get("createdAt") or q.get("generatedAt") or q.get("createdAt")

    if origin == "original_exam":
        return {
            "category": "past_exam",
            "label": "Past Exam",
            "synthetic": False,
            "llmModel": None,
            "sourceDetail": col_title,
        }
    if origin == "tutoring":
        return {
            "category": "tutoring",
            "label": "Tutoring Session",
            "synthetic": False,
            "llmModel": None,
            "sourceDetail": col_title,
        }
    if origin == "lecture":
        return {
            "category": "lecture",
            "label": "Lecture Set",
            "synthetic": False,
            "llmModel": None,
            "sourceDetail": col_title,
        }
    if origin == "reading_submission":
        return {
            "category": "reading",
            "label": "Reading Task",
            "synthetic": False,
            "llmModel": None,
            "sourceDetail": col_title,
        }
    if origin == "textbook":
        return {
            "category": "book",
            "label": "Book Exercise",
            "synthetic": False,
            "llmModel": None,
            "sourceDetail": col_title or "Atrill & McLaney (12th ed.)",
        }
    if origin == "mock_exam" or existing.get("category") == "ai_mock":
        if explicit_model:
            llm = str(explicit_model)
        elif col_id == "WF-MOCK-D":
            llm = "Gemini (Antigravity)"
        elif re.fullmatch(r"WF-MOCK-[ABC]", col_id):
            llm = "AI Builder + Gemini (Antigravity format)"
        else:
            llm = "LLM-generated (legacy — model unlogged)"
        out_mock: dict[str, Any] = {
            "category": "ai_mock",
            "label": str(existing.get("label") or "AI Mock Exam"),
            "synthetic": True,
            "llmModel": llm,
            "modelTier": classify_model_tier(llm, explicit_tier),
            "sourceDetail": col_title,
        }
        if explicit_model_id:
            out_mock["llmModelId"] = str(explicit_model_id)
        if created_at:
            out_mock["createdAt"] = str(created_at)
        return out_mock
    if origin == "synthetic_drill" or existing.get("category") == "ai_synthetic" or existing.get("synthetic"):
        llm = str(explicit_model) if explicit_model else "LLM-generated (legacy — model unlogged)"
        out_syn: dict[str, Any] = {
            "category": "ai_synthetic",
            "label": str(existing.get("label") or "AI Synthetic"),
            "synthetic": True,
            "llmModel": llm,
            "modelTier": classify_model_tier(llm, explicit_tier),
            "sourceDetail": col_title,
        }
        if explicit_model_id:
            out_syn["llmModelId"] = str(explicit_model_id)
        if created_at:
            out_syn["createdAt"] = str(created_at)
        return out_syn
    return {
        "category": "exercise",
        "label": "BI Exercise",
        "synthetic": False,
        "llmModel": None,
        "sourceDetail": col_title,
    }


def summarize_collection_provenance(
    col: dict[str, Any],
    col_qs: list[dict[str, Any]],
    collections_by_id: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    """Compute collection-level model + underlying synthetic task breakdown for hover/audit."""
    existing = col.get("provenance") if isinstance(col.get("provenance"), dict) else {}
    category_order = {
        "past_exam": 0,
        "exercise": 1,
        "tutoring": 1,
        "lecture": 2,
        "reading": 2,
        "book": 3,
        "ai_mock": 4,
        "ai_synthetic": 5,
    }
    best_rank = 99
    best_prov: dict[str, Any] | None = None
    model_buckets: dict[tuple[str, str], dict[str, Any]] = {}
    synthetic_tasks = 0
    non_flagship_count = 0

    for q in col_qs:
        qp = build_question_provenance(q, collections_by_id)
        r = category_order.get(str(qp.get("category") or "exercise"), 3)
        if r < best_rank:
            best_rank = r
            best_prov = qp
        if qp.get("synthetic"):
            synthetic_tasks += 1
            m_name = str(qp.get("llmModel") or "LLM-generated (legacy — model unlogged)")
            m_id = str(qp.get("llmModelId") or "")
            m_tier = classify_model_tier(m_name, qp.get("modelTier"))
            if m_tier != "flagship":
                non_flagship_count += 1
            key = (m_name, m_id)
            if key not in model_buckets:
                entry: dict[str, Any] = {"model": m_name, "count": 0, "tier": m_tier}
                if m_id:
                    entry["modelId"] = m_id
                model_buckets[key] = entry
            model_buckets[key]["count"] += 1

    task_models = sorted(model_buckets.values(), key=lambda x: (-x["count"], x["model"]))
    total_tasks = len(col_qs)
    official_tasks = max(0, total_tasks - synthetic_tasks)

    category = str(existing.get("category") or (best_prov or {}).get("category") or "exercise")
    label = str(existing.get("label") or (best_prov or {}).get("label") or "BI Exercise")
    is_synthetic = bool(existing.get("synthetic")) if "synthetic" in existing else (
        category in {"ai_mock", "ai_synthetic"} or (total_tasks > 0 and synthetic_tasks == total_tasks)
    )
    col_model = existing.get("llmModel") or col.get("generatedBy") or col.get("llmModel")
    if not col_model and is_synthetic:
        col_model = task_models[0]["model"] if task_models else (best_prov or {}).get("llmModel")
    col_model_id = existing.get("llmModelId") or col.get("llmModelId") or col.get("modelId")
    if not col_model_id and task_models and task_models[0].get("model") == col_model:
        col_model_id = task_models[0].get("modelId")
    col_tier = classify_model_tier(col_model, existing.get("modelTier") or col.get("modelTier")) if is_synthetic else None
    has_non_flagship = bool(
        non_flagship_count > 0 or (is_synthetic and col_tier != "flagship")
    )

    out: dict[str, Any] = {
        "category": category,
        "label": label,
        "synthetic": is_synthetic,
        "llmModel": str(col_model) if col_model else None,
        "totalTasks": total_tasks,
        "syntheticTasks": synthetic_tasks,
        "officialTasks": official_tasks,
        "taskModels": task_models,
        "hasNonFlagship": has_non_flagship,
        "nonFlagshipCount": non_flagship_count,
    }
    if col_tier:
        out["modelTier"] = col_tier
    if col_model_id:
        out["llmModelId"] = str(col_model_id)
    created_at = existing.get("createdAt") or col.get("generatedAt") or col.get("createdAt")
    if created_at:
        out["createdAt"] = str(created_at)
    return out


def summarize_course_synthetic_models(
    qs: list[dict[str, Any]],
    collections_by_id: dict[str, dict[str, Any]],
) -> tuple[list[dict[str, Any]], int]:
    """Summarize all synthetic question models across a course for pool hover & auditing."""
    buckets: dict[tuple[str, str], dict[str, Any]] = {}
    non_flagship = 0
    for q in qs:
        qp = build_question_provenance(q, collections_by_id)
        if not qp.get("synthetic"):
            continue
        m_name = str(qp.get("llmModel") or "LLM-generated (legacy — model unlogged)")
        m_id = str(qp.get("llmModelId") or "")
        m_tier = classify_model_tier(m_name, qp.get("modelTier"))
        if m_tier != "flagship":
            non_flagship += 1
        key = (m_name, m_id)
        if key not in buckets:
            entry: dict[str, Any] = {"model": m_name, "count": 0, "tier": m_tier}
            if m_id:
                entry["modelId"] = m_id
            buckets[key] = entry
        buckets[key]["count"] += 1
    return sorted(buckets.values(), key=lambda x: (-x["count"], x["model"])), non_flagship


def sanitize_public_sources(bank: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Convert raw local source paths into copyright-safe metadata & BI Canvas file pointers."""
    canvas_course_id = str(bank.get("canvasId") or "").strip()
    out: dict[str, dict[str, Any]] = {}
    for sid, meta in (bank.get("sources") or {}).items():
        if not isinstance(meta, dict):
            continue
        title = str(meta.get("title") or sid).strip()
        cpath = str(meta.get("canvasPath") or "").strip()
        vpath = str(meta.get("vaultPath") or "").strip()
        raw_path = cpath or vpath
        raw_name = Path(raw_path).name if raw_path else title
        id_match = re.match(r"^(\d{4,10})--(.+)$", raw_name)
        canvas_file_id = id_match.group(1) if id_match else ""
        clean_filename = id_match.group(2) if id_match else raw_name
        if "CliffsNotes" in clean_filename:
            clean_filename = "EXC_3430_Exam_2023.pdf"

        # Detect publisher textbook vs BI Canvas material (double-entry bookkeeping slides stay canvas)
        is_book = bool(
            (sid.lower().startswith("textbook") or "atrill" in title.lower() or "/Books/" in raw_path)
            and "excurse" not in title.lower()
        )
        kind = "book" if is_book else "canvas"
        canvas_url = ""
        if kind == "canvas":
            if canvas_course_id and canvas_file_id:
                canvas_url = f"https://canvas.bi.no/courses/{canvas_course_id}/files/{canvas_file_id}"
            elif canvas_course_id:
                canvas_url = f"https://canvas.bi.no/courses/{canvas_course_id}/files"
        is_solution = bool(SOLUTION_DOC_RE.search(f"{title} {clean_filename}"))
        out[str(sid)] = {
            "id": str(sid),
            "title": title,
            "filename": clean_filename,
            "kind": kind,
            "canvasCourseId": canvas_course_id if kind == "canvas" else "",
            "canvasFileId": canvas_file_id if kind == "canvas" else "",
            "canvasUrl": canvas_url,
            "isSolution": is_solution,
        }
    return out


def build_question_source_refs(
    q: dict[str, Any],
    public_sources: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Build copyright-free source reference pointers (book pages / Canvas PDFs) without raw PDFs or image crops."""
    refs: list[dict[str, Any]] = []
    seen: set[tuple[str, int, str]] = set()

    def add_ref(sid: str, page: int, role: str, caption: str = "") -> None:
        meta = public_sources.get(str(sid))
        if not meta:
            return
        pg = max(1, int(page or 1))
        key = (meta["id"], pg, role)
        if key in seen:
            return
        seen.add(key)
        is_sol = role == "solution" or bool(meta.get("isSolution"))
        refs.append({
            "sourceId": meta["id"],
            "kind": meta["kind"],
            "title": meta["title"],
            "filename": meta["filename"],
            "page": pg,
            "role": role,
            "caption": caption or f"{meta['title']} · p. {pg}",
            "canvasCourseId": meta.get("canvasCourseId", ""),
            "canvasFileId": meta.get("canvasFileId", ""),
            "canvasUrl": meta.get("canvasUrl", ""),
            "isSolution": is_sol,
        })

    for role, field in (("context", "contextAssets"), ("prompt", "promptAssets"), ("solution", "solutionAssets")):
        for item in q.get(field) or []:
            if isinstance(item, dict) and item.get("sourceId"):
                add_ref(str(item["sourceId"]), int(item.get("page") or 1), role, str(item.get("caption") or ""))

    if q.get("sourceId") and str(q["sourceId"]) in public_sources:
        add_ref(str(q["sourceId"]), int(q.get("sourcePage") or 1), "prompt")
    if q.get("solutionSourceId") and str(q["solutionSourceId"]) in public_sources:
        add_ref(str(q["solutionSourceId"]), int(q.get("solutionPage") or 1), "solution")
    if not refs and q.get("collectionId"):
        col_id = str(q["collectionId"])
        col_source_aliases = {
            "sample-exam": "SAMPLE",
            "lesson-8": "L8",
            "tech-structure": "TECH",
            "diagnostics": "SLIDES",
            "debugging-practice": "DEBUG",
            "official-mock": "OFFMOCK",
            "pandas-viz-exam2": "L16_TS",
        }
        mapped_sid = col_id if col_id in public_sources else col_source_aliases.get(col_id, "")
        if mapped_sid and mapped_sid in public_sources:
            add_ref(mapped_sid, 1, "prompt")
    return refs


def filter_public_safe_bank(bank: dict[str, Any]) -> dict[str, Any] | None:
    """Build copyright-safe open bank for ALL users (signed-in & demo) with provenance & Canvas/BYOB source pointers.

    - Includes all structured questions across BI Past Exams, Exercises, Tutoring, Lectures, Readings,
      Textbook Study Index, and clearly labeled AI Mocks / Synthetics.
    - Strips ALL raw PDFs, slides, PNG page crops, local filesystem paths, and verbatim textbook prose.
    - Attaches explicit `provenance` (category + LLM model) and copyright-free `sourceRefs` so students
      unlock readable BI PDFs via Canvas Sync or drop their own textbook PDF locally in-browser.
    """
    raw_colls = bank.get("collections") or []
    collections_by_id = {str(c.get("id")): c for c in raw_colls if isinstance(c, dict) and c.get("id")}
    public_sources = sanitize_public_sources(bank)

    category_order = {
        "past_exam": 0,
        "exercise": 1,
        "tutoring": 1,
        "lecture": 2,
        "reading": 2,
        "book": 3,
        "ai_mock": 4,
        "ai_synthetic": 5,
    }

    safe_qs: list[dict[str, Any]] = []
    for q in bank.get("questions") or []:
        if not q.get("available", True):
            continue
        q_clean = dict(q)
        prov = build_question_provenance(q_clean, collections_by_id)
        refs = build_question_source_refs(q_clean, public_sources)

        # Remove copyrighted PDF/image crop paths & backend file refs
        q_clean["promptAssets"] = []
        q_clean["contextAssets"] = []
        q_clean["solutionAssets"] = []
        q_clean.pop("extraReference", None)
        q_clean["sources"] = {}
        q_clean["provenance"] = prov
        if refs:
            q_clean["sourceRefs"] = refs

        # Never redistribute verbatim textbook publisher text (Atrill & McLaney / Pearson)
        if prov["category"] == "book":
            book_ref = next((r for r in refs if r["kind"] == "book" and r["role"] != "solution"), None)
            sol_ref = next((r for r in refs if r["kind"] == "book" and r["role"] == "solution"), None)
            book_title = (book_ref or sol_ref or {}).get("title") or "Atrill & McLaney · Accounting and Finance for Non-Specialists (12th ed.)"
            p_hint = f"p. {book_ref['page']}" if book_ref else "matching chapter"
            s_hint = f" (answer reference: p. {sol_ref['page']})" if sol_ref else ""
            q_clean["promptMarkdown"] = (
                f"Complete **{q_clean.get('title') or q_clean.get('localId') or 'this textbook exercise'}** "
                f"from *{book_title}* (**{p_hint}**{s_hint}).\n\n"
                f"Use the **Source Context** dropzone below to attach your own PDF copy of the textbook — "
                f"Study-OS will jump straight to **{p_hint}** locally in your browser without uploading the file."
            )
            if not q_clean.get("solutionMarkdown") or len(str(q_clean.get("solutionMarkdown") or "")) > 520:
                sol_pg = f" (**p. {sol_ref['page']}**)" if sol_ref else ""
                q_clean["solutionMarkdown"] = (
                    f"Compare your working against the printed textbook answer in *{book_title}*"
                    f"{sol_pg} via your local PDF copy."
                )

        safe_qs.append(q_clean)

    if not safe_qs:
        return None

    # Sort collections so Official BI Past Exams & Course Sets always appear BEFORE AI Mocks / Synthetics
    used_colls = {q.get("collectionId") for q in safe_qs}
    coll_rank_map: dict[str, tuple[int, dict[str, Any]]] = {}
    for q in safe_qs:
        cid = str(q.get("collectionId") or "")
        p = q["provenance"]
        r = category_order.get(p["category"], 3)
        if cid not in coll_rank_map or r < coll_rank_map[cid][0]:
            coll_rank_map[cid] = (r, p)

    by_coll_safe: dict[str, list[dict[str, Any]]] = {}
    for q in safe_qs:
        cid_q = str(q.get("collectionId") or "")
        if cid_q:
            by_coll_safe.setdefault(cid_q, []).append(q)

    enriched_colls: list[dict[str, Any]] = []
    for idx, c in enumerate(raw_colls):
        cid = str(c.get("id") or "")
        if cid not in used_colls:
            continue
        c_copy = dict(c)
        rank, _prov = coll_rank_map.get(cid, (3, {"category": "exercise", "label": "BI Exercise", "synthetic": False, "llmModel": None}))
        c_copy["provenance"] = summarize_collection_provenance(c_copy, by_coll_safe.get(cid, []), collections_by_id)
        c_copy["_sortKey"] = (rank, idx)
        enriched_colls.append(c_copy)
    enriched_colls.sort(key=lambda c: c.pop("_sortKey"))

    out = dict(bank)
    out["collections"] = enriched_colls
    out["sources"] = public_sources
    out["questions"] = safe_qs
    return out


def build_catalog_entry(bank: dict[str, Any]) -> dict[str, Any]:
    qs = [q for q in (bank.get("questions") or []) if q.get("available", True)]
    obs = bank.get("obsidian") or {}
    main_ref = obs.get("mainReference") or ""
    synthetic_count = 0
    book_count = 0
    official_count = 0
    low_dlpfc = 0
    med_dlpfc = 0
    high_dlpfc = 0
    for q in qs:
        prov = q.get("provenance") or {}
        is_syn = bool(prov.get("synthetic")) or q.get("origin") in {"synthetic_drill", "mock_exam"}
        is_book = prov.get("category") == "book" or q.get("origin") == "textbook"
        if is_syn:
            synthetic_count += 1
        elif is_book:
            book_count += 1
        else:
            official_count += 1
        t = int(q.get("dlpfcBase") or classify_intrinsic_dlpfc(q)[0])
        t_clamped = min(3, max(1, t))
        if t_clamped == 1:
            low_dlpfc += 1
        elif t_clamped == 2:
            med_dlpfc += 1
        else:
            high_dlpfc += 1
    by_coll: dict[str, list[dict[str, Any]]] = {}
    for q in qs:
        cid_q = str(q.get("collectionId") or "")
        if cid_q:
            by_coll.setdefault(cid_q, []).append(q)
    collections_by_id = {str(c.get("id")): c for c in (bank.get("collections") or []) if c.get("id")}
    synthetic_models, non_flagship_synthetic_count = summarize_course_synthetic_models(qs, collections_by_id)
    enriched_collections: list[dict[str, Any]] = []
    for col in bank.get("collections") or []:
        c_item = dict(col)
        c_qs = by_coll.get(str(col.get("id") or ""), [])
        c_item["questionIds"] = [q["id"] for q in c_qs]
        c_item["questionCount"] = len(c_qs)
        c_item["provenance"] = summarize_collection_provenance(c_item, c_qs, collections_by_id)
        par_sum = 0.0
        for q in c_qs:
            p = q.get("pacing") or {}
            t_min = (p.get("exam") or {}).get("target") or (p.get("learning") or {}).get("target")
            par_sum += float(t_min) if isinstance(t_min, (int, float)) and t_min > 0 else (2.0 if q.get("kind") == "mcq" else 6.0)
        c_item["parMinutes"] = round(par_sum)
        enriched_collections.append(c_item)
    return {
        "courseId": bank["courseId"],
        "canvasId": bank.get("canvasId", ""),
        "code": bank.get("code", bank["courseId"].upper()),
        "title": bank.get("title", bank["courseId"]),
        "shortTitle": bank.get("shortTitle") or bank.get("title", bank["courseId"]),
        "semester": bank.get("semester", "Starter Pack"),
        "color": bank.get("color", "#28654d"),
        "examInfo": bank.get("examInfo") or {},
        "questionCount": len(qs),
        "officialCount": official_count,
        "bookCount": book_count,
        "textbookCount": book_count,
        "aiSyntheticCount": synthetic_count,
        "nonFlagshipSyntheticCount": non_flagship_synthetic_count,
        "syntheticModels": synthetic_models,
        "mcqCount": sum(1 for q in qs if q.get("kind") == "mcq"),
        "writtenOrCalcCount": sum(1 for q in qs if q.get("kind") != "mcq"),
        "hardCount": sum(1 for q in qs if int(q.get("difficulty") or 2) >= 3),
        "highDlpfcCount": high_dlpfc,
        "medDlpfcCount": med_dlpfc,
        "lowDlpfcCount": low_dlpfc,
        "flowmultiCount": sum(1 for q in qs if q.get("wiseflowFields")),
        "topicCount": len(bank.get("topics") or []),
        "topics": bank.get("topics") or [],
        "collections": enriched_collections,
        "obsidian": obs,
        "obsidianMainReference": main_ref,
        "obsidianUri": "",
    }


def sync_bootstrap_catalog_from_courses(static_dir: Path, bootstrap: dict[str, Any]) -> None:
    """Recompute every catalog course summary and collection list directly from merged
    `static-data/courses/<courseId>.json` banks so `bootstrap.json`, generated course pages,
    and `#view-exams` never drift out of sync with live course JSONs.
    """
    courses_dir = static_dir / "courses"
    if not courses_dir.is_dir():
        return
    qcount_by_cid: dict[str, int] = {}
    for entry in bootstrap.get("catalog") or []:
        cid = str(entry.get("courseId") or "").strip()
        if not cid:
            continue
        bank_path = courses_dir / f"{cid}.json"
        if not bank_path.is_file():
            continue
        try:
            bank_obj = json.loads(bank_path.read_text(encoding="utf-8"))
        except Exception:
            continue
        fresh = build_catalog_entry(bank_obj)
        entry.update(fresh)
        qcount_by_cid[cid] = int(fresh.get("questionCount") or 0)
    for ref in bootstrap.get("references") or []:
        rcid = str(ref.get("courseId") or "").strip()
        if rcid and rcid in qcount_by_cid:
            ref["questionCount"] = qcount_by_cid[rcid]


def add_bundled_practice(static_dir: Path, bootstrap: dict[str, Any]) -> None:
    """Include starter mathematics exercises in hosted builds and refreshed packs (ordered after official BI exams)."""
    bank_file = ROOT_DIR / "examples" / "math-2588" / "bank.json"
    starter = json.loads(bank_file.read_text(encoding="utf-8"))
    starter_colls = {str(c.get("id")): c for c in (starter.get("collections") or []) if c.get("id")}
    for q in starter.get("questions") or []:
        if "provenance" not in q:
            q["provenance"] = build_question_provenance(q, starter_colls)
    for c in starter.get("collections") or []:
        if "provenance" not in c:
            is_mock = c.get("kind") in {"mock_exam", "mock"} or "mock" in str(c.get("id") or "").lower()
            c["provenance"] = {
                "category": "ai_mock" if is_mock else "ai_synthetic",
                "label": "AI Mock Exam" if is_mock else "AI Synthetic",
                "synthetic": True,
                "llmModel": "LLM-generated (legacy — model unlogged)",
            }
    reference = next(
        (r for r in bootstrap["references"] if r["file"] == starter["obsidian"]["mainReference"]),
        None,
    )
    if reference is None:
        return
    course_id = starter["courseId"]
    course_file = static_dir / "courses" / f"{course_id}.json"
    if course_file.is_file():
        bank = json.loads(course_file.read_text(encoding="utf-8"))
        bank = merge_course_practice(bank, starter)
        # Keep Official BI Past Exams & Course Papers first, AI mocks/drills after
        bank["collections"] = sorted(
            bank.get("collections") or [],
            key=lambda c: (1 if (c.get("provenance") or {}).get("synthetic") else 0),
        )
    else:
        bank = starter
    prep_file = "math-reference/Autumn 2026 exam preparation.md"
    prep_markdown = bank_file.with_name("autumn-2026-prep.md").read_text(encoding="utf-8")
    prep = {"file": prep_file, "toc": parse_headings(prep_markdown), "markdown": prep_markdown}
    (static_dir / "references" / f"{ref_slug(prep_file)}.json").write_text(
        json.dumps(prep, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    companions = [c for c in reference.get("companions", []) if c["file"] != prep_file]
    reference["companions"] = [
        {"file": prep_file, "label": "Autumn 2026 exam preparation"}, *companions,
    ]
    bank["obsidian"].setdefault("practiceNote", prep_file)
    course_file.write_text(json.dumps(bank, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    entry = build_catalog_entry(bank)
    bootstrap["catalog"] = [c for c in bootstrap["catalog"] if c["courseId"] != course_id]
    bootstrap["catalog"].append(entry)
    reference["courseId"] = course_id
    reference["questionCount"] = entry["questionCount"]


def install_member_library(out_dir: Path, archive: Path) -> None:
    # The release asset contains only encrypted files and a small index. Enforce
    # its layout before copying anything into the publication directory.
    release = json.loads((ROOT_DIR / "site-pack" / "member-archive.json").read_text(encoding="utf-8"))
    fingerprint = hashlib.sha256()
    with archive.open("rb") as signed:
        for chunk in iter(lambda: signed.read(4 * 1024 * 1024), b""):
            fingerprint.update(chunk)
    if fingerprint.hexdigest() != release["sha256"]:
        raise ValueError("Encrypted member archive checksum does not match the release.")
    with ZipFile(archive) as package:
        entries = package.infolist()
        names = {entry.filename for entry in entries}
        if len(names) != len(entries) or "index.json" not in names:
            raise ValueError("Invalid member archive layout.")
        for entry in entries:
            if entry.filename != "index.json" and (
                not re.fullmatch(r"[0-9a-f]{36}\.enc", entry.filename) or entry.file_size < 28
            ):
                raise ValueError("Member archive contains an unexpected file.")
        index = json.loads(package.read("index.json"))
        if index.get("format") != 1 or f"{index.get('manifest')}.enc" not in names:
            raise ValueError("Missing encrypted member manifest.")
        if sum(entry.file_size for entry in entries) > 900_000_000:
            raise ValueError("Member archive is too large for Pages.")
        package.extractall(out_dir / "member-library")


def install_pdfcraft_web(out_dir: Path, archive: Path) -> None:
    """Verify and install the official storytold/pdfcraft web WASM build under out_dir/pdfcraft/.

    Kept outside git and excluded from offline-worker.js precache so initial Study-OS loads stay
    zero-bloat; downloaded lazily only when the user clicks 'Edit PDF'.
    """
    spec = json.loads((ROOT_DIR / "site-pack" / "pdfcraft-web.json").read_text(encoding="utf-8"))
    fingerprint = hashlib.sha256()
    with archive.open("rb") as fh:
        for chunk in iter(lambda: fh.read(4 * 1024 * 1024), b""):
            fingerprint.update(chunk)
    if fingerprint.hexdigest() != spec["sha256"]:
        raise ValueError(
            f"PdfCraft archive SHA-256 mismatch: expected {spec['sha256']}, got {fingerprint.hexdigest()}"
        )

    prefix = f"pdfcraft-web-{spec['version']}/"
    allowed_names = {"index.html", "LICENSE-APACHE", "LICENSE-MIT", "NOTICE"}
    allowed_exts = {".js", ".wasm", ".onnx", ".txt"}
    skip_names = {"README.md", "HOSTING.md", "_headers", ".htaccess"}

    dest_root = (out_dir / "pdfcraft").resolve()
    if dest_root.exists():
        shutil.rmtree(dest_root)
    dest_root.mkdir(parents=True, exist_ok=True)

    total_bytes = 0
    has_index = False
    with ZipFile(archive) as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            if not info.filename.startswith(prefix):
                raise ValueError(f"Unexpected PdfCraft archive entry: {info.filename}")
            rel_str = info.filename[len(prefix):]
            if not rel_str or rel_str.startswith("/") or ".." in Path(rel_str).parts:
                raise ValueError(f"Unsafe PdfCraft archive path: {info.filename}")
            if rel_str in skip_names:
                continue
            rel_path = Path(rel_str)
            if rel_str not in allowed_names and rel_path.suffix.lower() not in allowed_exts:
                raise ValueError(f"Unexpected file type in PdfCraft archive: {rel_str}")
            total_bytes += info.file_size
            if total_bytes > 160_000_000:
                raise ValueError("PdfCraft archive exceeds expected 160 MB static budget.")
            target = (dest_root / rel_path).resolve()
            if not target.is_relative_to(dest_root):
                raise ValueError(f"Path escape in PdfCraft archive: {rel_str}")
            target.parent.mkdir(parents=True, exist_ok=True)
            data = zf.read(info)
            if rel_str == "index.html":
                has_index = True
                # Strip integrity from <link rel="preload" as="fetch"> so Chromium logs 0 console warnings.
                html_text = data.decode("utf-8")
                html_text = re.sub(
                    r'(<link\s+rel="preload"[^>]*?)\s+integrity="[^"]*"([^>]*>)',
                    r"\1\2",
                    html_text,
                )
                if 'name="robots"' not in html_text.lower():
                    html_text = html_text.replace(
                        "<head>",
                        '<head>\n    <meta name="robots" content="noindex, nofollow" />',
                        1,
                    )
                target.write_text(html_text, encoding="utf-8")
            else:
                target.write_bytes(data)

    if not has_index:
        raise ValueError("PdfCraft archive is missing index.html.")


SEO_THEME_SCRIPT = """  <script>
    (function () {
      function syncTheme() {
        try {
          var raw = JSON.parse(localStorage.getItem('study-os-theme-v2') || 'null');
          var mode = raw && (raw.theme === 'light' || raw.theme === 'dark') ? raw.theme : 'system';
          var sysDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
          var effective = mode === 'system' ? (sysDark ? 'dark' : 'light') : mode;
          document.documentElement.dataset.theme = effective;
          document.documentElement.dataset.themeMode = mode;
          var m = document.getElementById('meta-theme-color');
          if (m) m.setAttribute('content', effective === 'dark' ? '#090d0c' : '#f3f5f7');
        } catch (e) {}
      }
      syncTheme();
      if (window.matchMedia) {
        var mql = window.matchMedia('(prefers-color-scheme: dark)');
        if (mql.addEventListener) mql.addEventListener('change', syncTheme);
        else if (mql.addListener) mql.addListener(syncTheme);
      }
      function syncLangPills(lang) {
        var cur = lang || (window.StudyI18n && window.StudyI18n.getLang ? window.StudyI18n.getLang() : (document.documentElement.lang || 'en'));
        var norm = /^nb|^nn|^no/i.test(cur) ? 'nb' : 'en';
        document.querySelectorAll('.seo-lang-pill [data-set-lang]').forEach(function (b) {
          var on = b.getAttribute('data-set-lang') === norm;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      }
      document.addEventListener('click', function (ev) {
        var pauseBtn = ev.target && ev.target.closest ? ev.target.closest('[data-demo-pause]') : null;
        if (pauseBtn) {
          var sel = pauseBtn.getAttribute('data-demo-pause') || '.bi-demo-viewport';
          var card = pauseBtn.closest ? pauseBtn.closest('.bi-demo-card') : null;
          var vp = card ? card.querySelector(sel) : null;
          if (vp && vp.classList) {
            var paused = vp.classList.toggle('is-paused');
            pauseBtn.textContent = paused ? 'Play' : 'Pause';
          }
          return;
        }
        var btn = ev.target && ev.target.closest ? ev.target.closest('.seo-lang-pill [data-set-lang]') : null;
        if (!btn) return;
        var next = btn.getAttribute('data-set-lang');
        if (window.StudyI18n && typeof window.StudyI18n.setLang === 'function') {
          if (window.StudyI18n.getLang() !== next || window.StudyI18n.getMode() !== next) {
            window.StudyI18n.setLang(next);
          }
          syncLangPills(next);
        }
      });
      window.addEventListener('studyos:langchange', function (ev) { syncLangPills(ev && ev.detail && ev.detail.lang); });
      document.addEventListener('DOMContentLoaded', function () { syncLangPills(); });
    })();
  </script>"""

SEO_PAGE_STYLE = """  <style>
    .seo-shell { max-width: 920px; margin: 0 auto; padding: clamp(16px, 4vw, 36px) 16px 56px; }
    .seo-nav { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 18px; }
    .seo-hero { padding: clamp(22px, 4vw, 34px); margin-bottom: 18px; }
    .seo-hero h1 { margin: 6px 0 10px; font-size: clamp(26px, 4vw, 36px); line-height: 1.15; letter-spacing: -0.025em; }
    .seo-lead { font-size: 16px; line-height: 1.55; color: var(--muted); max-width: 72ch; margin: 0 0 18px; }
    .seo-cta-row { display: flex; flex-wrap: wrap; gap: 10px; }
    .seo-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 18px 0 0; }
    .seo-stat { padding: 12px 14px; border-radius: 14px; background: var(--panel-alt); border: 1px solid var(--line); }
    .seo-stat strong { display: block; font-size: 20px; letter-spacing: -0.02em; }
    .seo-stat small { color: var(--muted); font-size: 12.5px; }
    .seo-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; margin: 14px 0 22px; }
    .seo-card { padding: 18px 20px; display: flex; flex-direction: column; justify-content: space-between; gap: 12px; }
    .seo-card h2, .seo-card h3 { margin: 4px 0 6px; font-size: 18px; }
    .seo-card p { margin: 0; font-size: 14px; line-height: 1.5; color: var(--muted); }
    .seo-topics { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; list-style: none; padding: 0; margin: 12px 0 0; }
    .seo-topics li { padding: 9px 12px; border-radius: 11px; background: var(--panel-alt); border: 1px solid var(--line); font-size: 13.5px; }
    .seo-faq { display: grid; gap: 12px; margin-top: 14px; }
    .seo-faq details { padding: 14px 16px; border-radius: 14px; background: var(--panel); border: 1px solid var(--line); }
    .seo-faq summary { font-weight: 600; cursor: pointer; }
    .seo-faq p { margin: 8px 0 0; line-height: 1.55; color: var(--muted); font-size: 14px; }
    .seo-foot { margin-top: 28px; padding-top: 16px; border-top: 1px solid var(--line); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; font-size: 13px; color: var(--muted); }
    .seo-foot nav { display: flex; flex-wrap: wrap; gap: 14px; }
    .seo-preview-media { margin: 18px 0 0; padding: 0; border-radius: 16px; overflow: hidden; border: 1px solid var(--line); background: #0b1312; }
    .seo-preview-media img { display: block; width: 100%; height: auto; }
  </style>"""

SEO_ICON_LINKS = """  <link rel="shortcut icon" href="/favicon.ico?v=3">
  <link rel="icon" href="/favicon.ico?v=3" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-48-v3.png" sizes="48x48">
  <link rel="icon" type="image/png" href="/pwa/favicon-96-v3.png" sizes="96x96">
  <link rel="icon" type="image/png" href="/pwa/favicon-192-v3.png" sizes="192x192">
  <link rel="apple-touch-icon" href="/pwa/icon-192-v2.png">"""

COURSE_NO_BLURBS: dict[str, str] = {
    "econ-2522": "Samfunnsøkonomi (SØK 3420 / EXC 3420 — mikroøkonomi og makroøkonomi) · Tidligere eksamener, øvingsoppgaver, kursnotater og WISEflow eksamensforberedelse for BI Oslo.",
    "acct-2527": "Finansregnskap og bedriftsøkonomi (BØK 3430 / EXC 3430) · Øv på 180-poengs WISEflow FLOWmulti-oppgaver, regnskapsanalyse og finansberegninger for BI Oslo.",
    "ob-2537": "Organisasjonsatferd og ledelse (ORG 3460 / EXC 3460) · Flervalgsoppgaver (MCQ), begrepsoversikt og tidsstyrt WISEflow-eksamenssimulator for BI Oslo.",
    "prog-3021": "Programmering, datauttrekk og visualisering i Python (EBA 3400 / EBA34005 — pandas, numpy, matplotlib, seaborn) · Øving til hjemmeeksamen i Jupyter Notebook ved BI Oslo.",
    "math-2588": "Matematikk for datavitenskap (EBA 1181 / EBA 1180 / EBA11805 / MET 1180) · Tidligere BI-eksamener, regneoppgaver, løsningsforslag og formelnotater for BI Oslo.",
}

COURSE_EN_BLURBS: dict[str, str] = {
    "econ-2522": "Economics I (EXC 3420 / SØK 3420 — microeconomics & macroeconomics) · Past BI exams, practice questions, formula sheets, and WISEflow exam prep for BI Oslo.",
    "acct-2527": "Accounting & Finance (EXC 3430 / BØK 3430) · Drill 180-point WISEflow FLOWmulti worksheets, financial statement analysis, and corporate finance calculations for BI Oslo.",
    "ob-2537": "Organizational Behavior & Leadership (EXC 3460 / ORG 3460) · Multiple-choice drills, theory summaries, and timed WISEflow exam simulations for BI Oslo.",
    "prog-3021": "Programming & Data Analysis in Python (EBA 3400 / EBA34005 — pandas, numpy, matplotlib, seaborn) · Practice for BI Oslo Jupyter Notebook home exams.",
    "math-2588": "Mathematics for Data Science (EBA 1181 / EBA 1180 / EBA11805 / MET 1180) · Past BI exams, worked calculus & linear algebra exercises, and KaTeX formula notes for BI Oslo.",
}

# Authentic BI Norwegian Business School equivalent & historical exam course codes
BI_COURSE_ALIASES: dict[str, dict[str, Any]] = {
    "econ-2522": {"noCode": "SØK 3420", "altCodes": ["SØK 3420", "Samfunnsøkonomi"]},
    "acct-2527": {"noCode": "BØK 3430", "altCodes": ["BØK 3430", "Finansregnskap og bedriftsøkonomi"]},
    "ob-2537": {"noCode": "ORG 3460", "altCodes": ["ORG 3460", "Organisasjonsatferd og ledelse"]},
    "prog-3021": {"noCode": "", "altCodes": ["EBA34005", "Python BI Oslo"]},
    "math-2588": {"noCode": "EBA 1180", "altCodes": ["EBA 1180", "EBA11805", "EBA 2910", "MET 1180"]},
}


def _extension_version() -> str:
    manifest = ROOT_DIR / "canvas-sync-extension" / "manifest.json"
    if manifest.is_file():
        try:
            ver = str(json.loads(manifest.read_text(encoding="utf-8")).get("version") or "").strip()
            if ver:
                return ver
        except Exception:
            pass
    return "1.9.0"


def _publisher_ld(base: str) -> dict[str, Any]:
    return {
        "@type": "Organization",
        "name": "Study-OS",
        "url": f"{base}/",
        "logo": {
            "@type": "ImageObject",
            "url": f"{base}/pwa/icon-192-v2.png",
            "width": 192,
            "height": 192,
        },
    }


def _course_code_pair(cid: str, code: str) -> str:
    no_code = str((BI_COURSE_ALIASES.get(cid) or {}).get("noCode") or "").strip()
    return f"{code} / {no_code}" if no_code and no_code != code else code


def _apply_static_a11y_landmarks(out_dir: Path) -> None:
    """Idempotently add skip-to-content links and top-level <header>/<main>/<footer/> landmarks to static SEO pages."""
    targets = [
        out_dir / "universities.html",
        out_dir / "gpa-calculator.html",
        out_dir / "compare.html",
        *sorted((out_dir / "uni").glob("*.html")),
    ]
    seo_shell_re = re.compile(
        r"<body>\s*<main class=\"seo-shell\">\s*(<nav class=\"seo-nav\"[^>]*>.*?</nav>)\s*(.*?)\s*(<footer class=\"seo-foot\">.*?</footer>)\s*</main>",
        re.S,
    )
    nf_shell_re = re.compile(r"<body>\s*<main class=\"nf-shell\">", re.S)

    for page_path in targets:
        if not page_path.is_file():
            continue
        raw = page_path.read_text(encoding="utf-8")
        if 'class="skip-link"' in raw and 'id="main-content"' in raw:
            continue
        is_nb = bool(re.search(r'<html\b[^>]*\blang="nb"', raw, re.I))
        skip_label = "Hopp til hovedinnhold" if is_nb else "Skip to main content"
        m = seo_shell_re.search(raw)
        if m:
            nav_html, main_body, footer_html = m.group(1), m.group(2), m.group(3)
            replacement = (
                f'<body>\n'
                f'  <a class="skip-link" href="#main-content" data-i18n-en="Skip to main content" data-i18n-nb="Hopp til hovedinnhold">{skip_label}</a>\n'
                f'  <div class="seo-shell">\n'
                f'    <header>\n'
                f'      {nav_html}\n'
                f'    </header>\n'
                f'    <main id="main-content" tabindex="-1">\n'
                f'      {main_body}\n'
                f'    </main>\n'
                f'    {footer_html}\n'
                f'  </div>'
            )
            updated = raw[:m.start()] + replacement + raw[m.end():]
            page_path.write_text(updated, encoding="utf-8")
            continue
        m_nf = nf_shell_re.search(raw)
        if m_nf:
            replacement = (
                f'<body>\n'
                f'  <a class="skip-link" href="#main-content" data-i18n-en="Skip to main content" data-i18n-nb="Hopp til hovedinnhold">{skip_label}</a>\n'
                f'  <main id="main-content" class="nf-shell" tabindex="-1">'
            )
            updated = raw[:m_nf.start()] + replacement + raw[m_nf.end():]
            page_path.write_text(updated, encoding="utf-8")


def generate_seo_pages(out_dir: Path, bootstrap: dict[str, Any], base_url: str = "https://studyos.no") -> list[str]:
    """Generate indexable static Oslo, multi-university & per-course HTML pages, GEO Markdown mirrors, and sitemap.xml."""
    from seo_pages import CHROME_WEB_STORE_URL, COMPARE_FAQS, GPA_FAQS, UNIVERSITIES, generate_growth_seo_pages, lang_pill_html
    from emnebase_page import generate_emnebase_page, generate_past_exams_page, load_emnebase_data, render_course_dbh_card_html

    emnebase_data = load_emnebase_data(ROOT_DIR)

    base = base_url.rstrip("/")
    catalog = bootstrap.get("catalog") or []
    references = bootstrap.get("references") or []
    total_qs = sum(int(c.get("questionCount") or 0) for c in catalog)
    total_qs_nb = f"{total_qs:,}".replace(",", " ")
    total_flowmulti = sum(int(c.get("flowmultiCount") or 0) for c in catalog)
    today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    ext_version = _extension_version()

    seo_css_file = out_dir / "seo.css"
    seo_css_v = hashlib.sha256(seo_css_file.read_bytes()).hexdigest()[:8] if seo_css_file.is_file() else ""
    seo_css_root = f"./seo.css?v={seo_css_v}" if seo_css_v else "./seo.css"
    seo_css_sub = f"../seo.css?v={seo_css_v}" if seo_css_v else "../seo.css"
    seo_css_abs = f"/seo.css?v={seo_css_v}" if seo_css_v else "/seo.css"

    seo_demos_file = out_dir / "seo-demos.css"
    seo_demos_v = hashlib.sha256(seo_demos_file.read_bytes()).hexdigest()[:8] if seo_demos_file.is_file() else ""
    seo_demos_css_root = f"./seo-demos.css?v={seo_demos_v}" if seo_demos_v else "./seo-demos.css"

    i18n_js_file = out_dir / "js" / "i18n.js"
    i18n_js_v = hashlib.sha256(i18n_js_file.read_bytes()).hexdigest()[:8] if i18n_js_file.is_file() else ""
    i18n_js_root = f"./js/i18n.js?v={i18n_js_v}" if i18n_js_v else "./js/i18n.js"
    i18n_js_sub = f"../js/i18n.js?v={i18n_js_v}" if i18n_js_v else "../js/i18n.js"
    i18n_js_abs = f"/js/i18n.js?v={i18n_js_v}" if i18n_js_v else "/js/i18n.js"

    # Stamp cache-busted seo.css and js/i18n.js onto static legal, 404 & utility HTML files copied from app/public/
    for static_name, css_target, i18n_target in (
        ("privacy.html", seo_css_root, i18n_js_root),
        ("terms.html", seo_css_root, i18n_js_root),
        ("404.html", seo_css_abs, i18n_js_abs),
        ("canvas-connect.html", seo_css_root, i18n_js_root),
        ("tutor-bridge.html", seo_css_root, i18n_js_root),
    ):
        sp = out_dir / static_name
        if sp.is_file():
            raw_s = sp.read_text(encoding="utf-8")
            raw_s = raw_s.replace('href="./seo.css"', f'href="{css_target}"').replace('href="/seo.css"', f'href="{css_target}"')
            raw_s = raw_s.replace('src="./js/i18n.js"', f'src="{i18n_target}"').replace('src="/js/i18n.js"', f'src="{i18n_target}"')
            sp.write_text(raw_s, encoding="utf-8")

    static_refs_dir = out_dir / "static-data" / "references"
    ref_toc_by_course: dict[str, list[str]] = {}
    for ref in references:
        r_cid = str(ref.get("courseId") or "").strip()
        rfile = str(ref.get("file") or "")
        if not r_cid or not rfile:
            continue
        rjson = static_refs_dir / f"{ref_slug(rfile)}.json"
        if rjson.is_file():
            try:
                rdata = json.loads(rjson.read_text(encoding="utf-8"))
                heads = []
                for h in (rdata.get("toc") or []):
                    ht = str(h.get("text") or h.get("title") or "").strip() if isinstance(h, dict) else str(h).strip()
                    ht = re.sub(r"[$*`]", "", ht).strip()
                    if ht and len(ht) >= 3:
                        heads.append(ht)
                if heads:
                    ref_toc_by_course[r_cid] = heads
            except Exception:
                pass

    courses_dir = out_dir / "courses"
    courses_dir.mkdir(parents=True, exist_ok=True)
    sitemap_urls: list[tuple[str, str, str]] = [
        (f"{base}/", "1.0", "weekly"),
        (f"{base}/bi-oslo.html", "0.9", "weekly"),
    ]

    # 1. Per-course static indexable pages (`/courses/<courseId>.html`)
    for course in catalog:
        cid = str(course.get("courseId") or "").strip()
        if not cid or not re.fullmatch(r"[a-z0-9-]+", cid):
            continue
        code = str(course.get("code") or cid.upper()).strip()
        code_pair = _course_code_pair(cid, code)
        alias_meta = BI_COURSE_ALIASES.get(cid) or {}
        alt_codes = list(alias_meta.get("altCodes") or [])
        title = str(course.get("title") or cid).strip()
        short_title = str(course.get("shortTitle") or title).strip()
        color = str(course.get("color") or "#1f6b58").strip()
        exam = course.get("examInfo") or {}
        exam_format = str(exam.get("format") or "Digital university exam").strip()
        exam_notes = str(exam.get("notes") or "").strip()
        exam_date = str(exam.get("date") or "").strip()
        duration = int(exam.get("durationMinutes") or 180)
        q_count = int(course.get("questionCount") or 0)
        off_c = int(course.get("officialCount") or 0)
        book_c = int(course.get("bookCount") or 0)
        ai_c = int(course.get("aiSyntheticCount") or 0)
        wf_c = int(course.get("flowmultiCount") or 0)
        high_c = int(course.get("highDlpfcCount") or 0)
        med_c = int(course.get("medDlpfcCount") or 0)
        low_c = int(course.get("lowDlpfcCount") or 0)

        raw_topics = course.get("topics") or []
        topic_entries: list[tuple[str, list[str]]] = []
        for t in raw_topics:
            if isinstance(t, dict):
                t_name = str(t.get("title") or t.get("name") or t.get("id") or "").strip()
                t_kws = [str(k).strip() for k in (t.get("keywords") or []) if str(k).strip()][:5]
                if t_name:
                    topic_entries.append((t_name, t_kws))
            else:
                t_name = str(t).strip()
                if t_name:
                    topic_entries.append((t_name, []))
        topic_names = [tn for tn, _ in topic_entries]

        no_blurb = COURSE_NO_BLURBS.get(
            cid,
            f"Øvingsoppgaver, kursnotater og WISEflow eksamensforberedelse for {code_pair} ved Handelshøyskolen BI i Oslo.",
        )
        en_blurb = COURSE_EN_BLURBS.get(
            cid,
            f"Practice questions, formula sheets, and WISEflow exam preparation for {code_pair} ({title}) at BI Norwegian Business School in Oslo.",
        )

        page_url = f"{base}/courses/{cid}.html"
        page_title = f"{code_pair} {short_title} — BI Exam | Study-OS"
        meta_desc = (
            f"Free {code_pair} ({short_title}) BI Oslo exam prep: {q_count} questions ({off_c} official BI tasks), "
            f"{len(topic_names)} topics, WISEflow mocks, notes & AI tutor."
        )
        course_faqs = [
            (
                f"How can I practice for {code_pair} ({title}) at BI Oslo?",
                f"Open {code} in Study-OS to drill {q_count} practice questions across {len(topic_names)} syllabus topics, run timed {duration}-minute WISEflow mock exams, read KaTeX formula notes, and ask the side-pane Adamlite AI Tutor for step-by-step guidance.",
            ),
            (
                f"What is the {code} exam format at BI Norwegian Business School?",
                f"{exam_format}. {exam_notes}" if exam_notes else f"{exam_format} ({duration} minutes).",
            ),
            (
                f"Does Study-OS include past BI exams and practice sets for {code_pair}?",
                f"Yes. {code_pair} on Study-OS includes {q_count} exercises ({off_c} from past BI exams and course problem sets"
                + (f", {book_c} textbook-indexed tasks" if book_c else "")
                + f", and {ai_c} clearly labeled AI mock exams), grouped by syllabus topic and difficulty — 100% free with no account required.",
            ),
            (
                f"Is {code} practice on Study-OS free?",
                "Yes. Study-OS is a free, independent open-source student project in Oslo with zero ads and works directly in your browser without requiring an account.",
            ),
        ]
        course_faqs_nb = [
            (
                f"Hvordan øver jeg til {code_pair} ({title}) på BI Oslo?",
                f"Åpne {code} i Study-OS for å løse {q_count} øvingsoppgaver fordelt på {len(topic_names)} pensumtemaer, kjøre tidsstyrte {duration}-minutters WISEflow-prøveeksamener, lese KaTeX-formelnotater og spørre Adamlite AI-veilederen underveis.",
            ),
            (
                f"Hva er eksamensformen i {code} på Handelshøyskolen BI?",
                f"{exam_format}. {exam_notes}" if exam_notes else f"{exam_format} ({duration} minutter).",
            ),
            (
                f"Har Study-OS tidligere eksamener og øvingsoppgaver for {code_pair}?",
                f"Ja. {code_pair} på Study-OS har {q_count} oppgaver ({off_c} fra tidligere BI-eksamener og oppgavesett"
                + (f", {book_c} pensumbok-indekserte oppgaver" if book_c else "")
                + f" og {ai_c} tydelig merkede AI-prøveeksamener), gruppert etter pensumtema og vanskelighetsgrad — helt gratis uten konto.",
            ),
            (
                f"Er øving til {code} på Study-OS gratis?",
                "Ja. Study-OS er et gratis, uavhengig åpen kildekode-prosjekt i Oslo uten reklame og fungerer direkte i nettleseren uten innlogging.",
            ),
        ]

        course_schema: dict[str, Any] = {
            "@type": "Course",
            "name": f"{code_pair} · {title}",
            "courseCode": code,
            "description": meta_desc,
            "url": page_url,
            "image": f"{base}/og-image.png?v=3",
            "inLanguage": ["en", "nb"],
            "isAccessibleForFree": True,
            "provider": _publisher_ld(base),
            "educationalLevel": "University / Bachelor",
            "about": topic_names[:14],
            "offers": {
                "@type": "Offer",
                "price": "0",
                "priceCurrency": "NOK",
                "category": "Free",
            },
        }
        if alt_codes:
            course_schema["alternateName"] = alt_codes

        json_ld = {
            "@context": "https://schema.org",
            "@graph": [
                {
                    "@type": "WebPage",
                    "@id": f"{page_url}#webpage",
                    "url": page_url,
                    "name": page_title,
                    "description": meta_desc,
                    "image": f"{base}/og-image.png?v=3",
                    "dateModified": today_iso,
                    "inLanguage": ["en", "nb"],
                    "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
                    "publisher": _publisher_ld(base),
                },
                course_schema,
                {
                    "@type": "FAQPage",
                    "mainEntity": [
                        {"@type": "Question", "name": fq, "acceptedAnswer": {"@type": "Answer", "text": fa}}
                        for fq, fa in course_faqs
                    ],
                },
                {
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        {"@type": "ListItem", "position": 1, "name": "Study-OS", "item": f"{base}/"},
                        {"@type": "ListItem", "position": 2, "name": "BI Oslo Courses", "item": f"{base}/bi-oslo.html"},
                        {"@type": "ListItem", "position": 3, "name": f"{code_pair} · {short_title}", "item": page_url},
                    ],
                },
            ],
        }
        course_faq_html = "".join(
            f'        <details><summary data-i18n-en="{escape(fq, quote=True)}" data-i18n-nb="{escape(course_faqs_nb[idx_f][0], quote=True)}">{escape(fq)}</summary>'
            f'<p data-i18n-en="{escape(fa, quote=True)}" data-i18n-nb="{escape(course_faqs_nb[idx_f][1], quote=True)}">{escape(fa)}</p></details>\n'
            for idx_f, (fq, fa) in enumerate(course_faqs)
        )
        other_links = "".join(
            f'<a class="ghost-btn" href="./{escape(str(oc["courseId"]), quote=True)}.html">'
            f'{escape(_course_code_pair(str(oc["courseId"]), str(oc.get("code", ""))))} · {escape(str(oc.get("shortTitle") or oc.get("title", "")))}</a>'
            for oc in catalog if oc.get("courseId") and oc.get("courseId") != cid
        )
        topics_html = (
            '<ul class="seo-topics">'
            + "".join(
                f"<li><strong>{escape(tn)}</strong>"
                + (f'<span class="seo-topic-kw">{escape(" · ".join(kws))}</span>' if kws else "")
                + "</li>"
                for tn, kws in topic_entries
            )
            + "</ul>"
            if topic_entries else '<p class="muted">Interactive practice questions and summary notes ready inside Study-OS.</p>'
        )

        # Real Past Exams & Exercise Collections table
        colls = [col for col in (course.get("collections") or []) if int(col.get("questionCount") or 0) > 0]
        coll_rows = "".join(
            f"""          <tr>
            <td><strong>{escape(str(col.get("title") or col.get("id") or ""))}</strong></td>
            <td><span class="badge">{escape(str((col.get("provenance") or {}).get("label") or col.get("kind") or "Practice"))}</span></td>
            <td>{int(col.get("questionCount") or 0)}</td>
            <td>{int(col.get("parMinutes") or 0)} min</td>
          </tr>\n"""
            for col in colls[:16]
        )
        collections_block = (
            f"""    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n-en="Past exams &amp; problem sets · {off_c} official · {ai_c} AI mock{f' · {wf_c} FLOWmulti' if wf_c else ''}" data-i18n-nb="Tidligere eksamener og oppgavesett · {off_c} offisielle · {ai_c} AI-prøver{f' · {wf_c} FLOWmulti' if wf_c else ''}">Past exams &amp; problem sets · {off_c} official · {ai_c} AI mock{f' · {wf_c} FLOWmulti' if wf_c else ''}</span>
      <h2 data-i18n-en="Past exam papers &amp; practice sets in {escape(code_pair, quote=True)}" data-i18n-nb="Tidligere eksamenssett og øvingsoppgaver i {escape(code_pair, quote=True)}">Past exam papers &amp; practice sets in {escape(code_pair)}</h2>
      <p data-i18n-en="Every exercise is tagged by origin so you can filter strictly for Real BI Tasks Only, Past Exams, or extra timed AI rehearsals:" data-i18n-nb="Hver oppgave er merket etter kilde slik at du kan filtrere på kun ekte BI-oppgaver, tidligere eksamener eller ekstra tidsstyrte prøveeksamener:">Every exercise is tagged by origin so you can filter strictly for <strong>Real BI Tasks Only</strong>, <strong>Past Exams</strong>, or extra timed AI rehearsals:</p>
      <div class="seo-table-wrap">
        <table class="seo-table">
          <thead>
            <tr>
              <th data-i18n-en="Exam Paper / Exercise Set" data-i18n-nb="Eksamenssett / Oppgavesett">Exam Paper / Exercise Set</th>
              <th data-i18n-en="Source" data-i18n-nb="Kilde">Source</th>
              <th data-i18n-en="Questions" data-i18n-nb="Oppgaver">Questions</th>
              <th data-i18n-en="Est. Par" data-i18n-nb="Est. tid">Est. Par</th>
            </tr>
          </thead>
          <tbody>
{coll_rows}          </tbody>
        </table>
      </div>
    </section>\n"""
            if coll_rows else ""
        )

        # Linked Formula / Reference Sheet TOC preview
        course_ref_heads = ref_toc_by_course.get(cid) or []
        ref_preview_block = (
            f"""    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n-en="Formula sheet &amp; semester reference · {len(course_ref_heads)} sections" data-i18n-nb="Formelark og pensumnotat · {len(course_ref_heads)} seksjoner">Formula sheet &amp; semester reference · {len(course_ref_heads)} sections</span>
      <h2 data-i18n-en="Course notes included for {escape(code_pair, quote=True)}" data-i18n-nb="Kursnotater inkludert for {escape(code_pair, quote=True)}">Course notes included for {escape(code_pair)}</h2>
      <ul class="seo-topics">{"".join(f"<li>{escape(h)}</li>" for h in course_ref_heads[:12])}</ul>
      <div class="seo-cta-row" style="margin-top:10px">
        <a class="ghost-btn" href="../notes.html" data-i18n-en="Browse all formula sheets" data-i18n-nb="Se alle formelark">Browse all formula sheets</a>
        <a class="ghost-btn" href="../?view=references" rel="nofollow" data-i18n-en="Open interactive Notes reader →" data-i18n-nb="Åpne interaktiv notatleser →">Open interactive Notes reader →</a>
      </div>
    </section>\n"""
            if course_ref_heads else ""
        )

        exam_block = f"""    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n-en="Exam format · Oslo / WISEflow" data-i18n-nb="Eksamensform · Oslo / WISEflow">Exam format · Oslo / WISEflow</span>
      <h2>{escape(exam_format)}</h2>
      <p>{escape(exam_notes or f'Timed {duration}-minute exam simulation available inside Study-OS Exams Hub.')}</p>
      {f'<p style="margin-top:8px"><strong data-i18n-en="Scheduled exam date:" data-i18n-nb="Eksamensdato:">Scheduled exam date:</strong> {escape(exam_date)} (Oslo time)</p>' if exam_date else ''}
    </section>"""

        alt_line = (
            f" Also covers Norwegian / historical BI course codes <code>{escape(', '.join(alt_codes))}</code>."
            if alt_codes else ""
        )
        alt_line_plain_en = f" Also covers Norwegian / historical BI course codes {', '.join(alt_codes)}." if alt_codes else ""
        alt_line_plain_nb = f" Dekker også norske / historiske BI-emnekoder {', '.join(alt_codes)}." if alt_codes else ""
        course_acu_en = (
            f"Free BI Oslo exam prep for {code_pair} ({title}) with {q_count} practice questions "
            f"({off_c} official past exams & course sets, {ai_c} AI mocks), {len(topic_names)} syllabus topics, "
            f"timed {duration}-minute WISEflow simulation, KaTeX formula sheets, and Adamlite AI Tutor.{alt_line_plain_en}"
        )
        course_acu_nb = (
            f"Gratis eksamensforberedelse på BI Oslo for {code_pair} ({title}) med {q_count} øvingsoppgaver "
            f"({off_c} fra tidligere eksamener og oppgavesett, {ai_c} AI-prøver), {len(topic_names)} pensumtemaer, "
            f"tidsstyrt {duration}-minutters WISEflow-simulator, KaTeX-formelark og Adamlite AI-veileder.{alt_line_plain_nb}"
        )

        course_html = f"""<!doctype html>
<html lang="en" data-i18n-source="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{escape(meta_desc, quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="geo.region" content="NO-03">
  <meta name="geo.placename" content="Oslo, Norway">
  <link rel="canonical" href="{escape(page_url, quote=True)}">
  <link rel="alternate" type="text/markdown" href="{base}/courses/{escape(cid, quote=True)}.md" title="{escape(code, quote=True)} Guide (Markdown)">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:locale" content="en_GB">
  <meta property="og:locale:alternate" content="nb_NO">
  <meta property="og:url" content="{escape(page_url, quote=True)}">
  <meta property="og:title" content="{escape(page_title, quote=True)}">
  <meta property="og:description" content="{escape(meta_desc, quote=True)}">
  <meta property="og:image" content="{base}/og-image.png?v=3">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="{escape(code_pair, quote=True)} {escape(title, quote=True)} exam prep on Study-OS">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(page_title, quote=True)}">
  <meta name="twitter:description" content="{escape(meta_desc, quote=True)}">
  <meta name="twitter:image" content="{base}/og-image.png?v=3">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
{SEO_THEME_SCRIPT}
  <title>{escape(page_title)}</title>
{SEO_ICON_LINKS}
  <link rel="stylesheet" href="{escape(seo_css_sub, quote=True)}">
  <script src="{escape(i18n_js_sub, quote=True)}" defer></script>
  <script type="application/ld+json">{json.dumps(json_ld, ensure_ascii=False)}</script>
</head>
<body>
  <a class="skip-link" href="#main-content" data-i18n-en="Skip to main content" data-i18n-nb="Hopp til hovedinnhold">Skip to main content</a>
  <div class="seo-shell">
    <header>
      <nav class="seo-nav" aria-label="Breadcrumb">
        <div class="seo-cta-row">
          <a href="../" class="ghost-btn" data-i18n-en="← Open Study-OS" data-i18n-nb="← Åpne Study-OS">← Open Study-OS</a>
          <a href="../bi-oslo.html" class="ghost-btn" data-i18n-en="BI Oslo Courses" data-i18n-nb="BI Oslo-emner">BI Oslo Courses</a>
          <a href="../wiseflow-practice.html" class="ghost-btn">WISEflow</a>
        </div>
        <div class="seo-nav-right">
          <span class="badge course-badge" style="--course-accent:{escape(color, quote=True)}">{escape(code_pair)} · Oslo, Norway</span>
          {lang_pill_html("en")}
        </div>
      </nav>
    </header>

    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero">
        <span class="eyebrow course-eyebrow" style="--course-accent:{escape(color, quote=True)}" data-i18n-en="{escape(code_pair, quote=True)} · BI Oslo Exam Preparation" data-i18n-nb="{escape(code_pair, quote=True)} · Eksamensforberedelse på BI Oslo">{escape(code_pair)} · BI Oslo Exam Preparation</span>
        <h1>{escape(code_pair)}: {escape(title)}</h1>
        <div class="seo-acu">
          <strong data-i18n-en="Quick summary:" data-i18n-nb="Kort oppsummert:">Quick summary:</strong>
          <span data-i18n-en="{escape(course_acu_en, quote=True)}" data-i18n-nb="{escape(course_acu_nb, quote=True)}">Free BI Oslo exam prep for <strong>{escape(code_pair)} ({escape(title)})</strong> with <strong>{q_count} practice questions</strong> ({off_c} official past exams &amp; course sets, {ai_c} AI mocks), <strong>{len(topic_names)} syllabus topics</strong>, timed {duration}-minute WISEflow simulation, KaTeX formula sheets, and Adamlite AI Tutor.{alt_line}</span>
        </div>
        <p class="seo-lead" data-i18n-en="{escape(en_blurb, quote=True)}" data-i18n-nb="{escape(no_blurb, quote=True)}">{escape(en_blurb)}</p>
        <div class="seo-cta-row">
          <a class="primary-btn btn-lg" href="../?course={escape(cid, quote=True)}" rel="nofollow" data-i18n-en="Start practicing {escape(code, quote=True)} →" data-i18n-nb="Start øving i {escape(code, quote=True)} →">Start practicing {escape(code)} →</a>
          <a class="ghost-btn btn-lg" href="../?view=exams&amp;course={escape(cid, quote=True)}" rel="nofollow" data-i18n-en="WISEflow Exam Mode" data-i18n-nb="WISEflow-eksamensmodus">WISEflow Exam Mode</a>
          <a class="ghost-btn btn-lg" href="../notes.html" data-i18n-en="Formula Sheets" data-i18n-nb="Formelark">Formula Sheets</a>
        </div>
        <div class="seo-stats">
          <div class="seo-stat"><strong>{q_count}</strong><small data-i18n-en="Practice questions" data-i18n-nb="Øvingsoppgaver">Practice questions</small></div>
          <div class="seo-stat"><strong>{off_c}</strong><small data-i18n-en="Official BI tasks &amp; exams" data-i18n-nb="Offisielle BI-oppgaver og eksamener">Official BI tasks &amp; exams</small></div>
          <div class="seo-stat"><strong>{duration} min</strong><small data-i18n-en="Timed exam simulation" data-i18n-nb="Tidsstyrt eksamenssimulering">Timed exam simulation</small></div>
          <div class="seo-stat"><strong>{high_c} / {med_c} / {low_c}</strong><small data-i18n-en="Deep / Applied / Light" data-i18n-nb="Dypt / Anvendt / Lett">Deep / Applied / Light</small></div>
        </div>
      </article>
{exam_block}
{render_course_dbh_card_html(cid, emnebase_data)}{collections_block}    <section class="panel seo-card" style="margin-bottom:16px">
        <span class="eyebrow" data-i18n-en="Syllabus coverage · {len(topic_names)} topics" data-i18n-nb="Pensumdekning · {len(topic_names)} temaer">Syllabus coverage · {len(topic_names)} topics</span>
        <h2 data-i18n-en="Topics &amp; key exam concepts in {escape(code_pair, quote=True)}" data-i18n-nb="Temaer og nøkkelbegreper til eksamen i {escape(code_pair, quote=True)}">Topics &amp; key exam concepts in {escape(code_pair)}</h2>
        {topics_html}
      </section>
{ref_preview_block}
      <section style="margin-bottom:16px">
        <h2 style="margin:0 0 6px" data-i18n-en="{escape(code_pair, quote=True)} Exam Prep FAQ" data-i18n-nb="{escape(code_pair, quote=True)} — Ofte stilte spørsmål">{escape(code_pair)} Exam Prep FAQ</h2>
        <div class="seo-faq">
{course_faq_html}        </div>
      </section>

      <section class="panel seo-card">
        <span class="eyebrow" data-i18n-en="More BI Oslo courses &amp; tools" data-i18n-nb="Flere BI Oslo-emner og verktøy">More BI Oslo courses &amp; tools</span>
        <h2 data-i18n-en="Other BI Oslo courses on Study-OS" data-i18n-nb="Andre BI Oslo-emner på Study-OS">Other BI Oslo courses on Study-OS</h2>
        <div class="seo-cta-row" style="margin-top:8px">
          {other_links}
          <a class="ghost-btn" href="../gpa-calculator.html" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
          <a class="ghost-btn" href="../emnebase.html" data-i18n-en="Course Grades &amp; Fail %" data-i18n-nb="Emnebase &amp; Stryk %">Course Grades &amp; Fail %</a>
          <a class="ghost-btn" href="../universities.html" data-i18n-en="All Universities" data-i18n-nb="Alle universiteter">All Universities</a>
        </div>
      </section>
    </main>

    <footer class="seo-foot">
      <span data-i18n-en="Study-OS · Independent student project in Oslo, Norway (not officially affiliated with BI Norwegian Business School)." data-i18n-nb="Study-OS · Uavhengig studentprosjekt i Oslo (ikke offisielt tilknyttet Handelshøyskolen BI).">Study-OS · Independent student project in Oslo, Norway (not officially affiliated with BI Norwegian Business School).</span>
      <nav aria-label="Footer links">
        <a href="../">App</a>
        <a href="../bi-oslo.html">BI Oslo</a>
        <a href="../norsk.html" lang="nb">Norsk</a>
        <a href="../universities.html" data-i18n-en="Universities" data-i18n-nb="Universiteter">Universities</a>
        <a href="../emnebase.html" data-i18n-en="Course Grades" data-i18n-nb="Emnebase">Course Grades</a>
        <a href="../wiseflow-practice.html">WISEflow</a>
        <a href="../gpa-calculator.html" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
        <a href="../bi-canvas-timeedit-sync.html">Canvas Sync</a>
        <a href="../notes.html" data-i18n-en="Notes" data-i18n-nb="Notater">Notes</a>
        <a href="../compare.html" data-i18n-en="Compare" data-i18n-nb="Sammenlign">Compare</a>
        <a href="../privacy.html" data-i18n-en="Privacy" data-i18n-nb="Personvern">Privacy</a>
        <a href="../terms.html" data-i18n-en="Terms" data-i18n-nb="Vilkår">Terms</a>
      </nav>
    </footer>
  </div>
</body>
</html>
"""
        (courses_dir / f"{cid}.html").write_text(course_html, encoding="utf-8")
        sitemap_urls.append((page_url, "0.85", "weekly"))

    # 1B. Clean `/courses/index.html` fallback (prevents GitHub Pages `/courses` -> `/courses/` 301->404 without cannibalizing `/bi-oslo.html`)
    courses_index_links = "".join(
        f'        <a class="ghost-btn" href="./{escape(str(c["courseId"]), quote=True)}.html">'
        f'{escape(_course_code_pair(str(c["courseId"]), str(c.get("code") or "")))} · {escape(str(c.get("shortTitle") or c.get("title") or ""))}</a>\n'
        for c in catalog if c.get("courseId")
    )
    courses_index_html = f"""<!doctype html>
<html lang="en" data-i18n-source="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, follow">
  <link rel="canonical" href="{base}/bi-oslo.html">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
{SEO_THEME_SCRIPT}
  <title>BI Oslo Course Guides · Study-OS</title>
{SEO_ICON_LINKS}
  <link rel="stylesheet" href="{escape(seo_css_sub, quote=True)}">
  <script src="{escape(i18n_js_sub, quote=True)}" defer></script>
</head>
<body>
  <a class="skip-link" href="#main-content" data-i18n-en="Skip to main content" data-i18n-nb="Hopp til hovedinnhold">Skip to main content</a>
  <div class="nf-shell">
    <header>
      <nav class="seo-nav" aria-label="Breadcrumb">
        <a href="../" class="ghost-btn" data-i18n-en="← Open Study-OS" data-i18n-nb="← Åpne Study-OS">← Open Study-OS</a>
        <div class="seo-nav-right">
          <span class="badge" data-i18n-en="BI Oslo Courses" data-i18n-nb="BI Oslo-emner">BI Oslo Courses</span>
          {lang_pill_html("en")}
        </div>
      </nav>
    </header>
    <main id="main-content" tabindex="-1">
      <article class="panel nf-card">
        <span class="eyebrow" data-i18n-en="Study-OS · Course Directory" data-i18n-nb="Study-OS · Emneoversikt">Study-OS · Course Directory</span>
        <h1 data-i18n-en="BI Oslo &amp; Core Course Guides" data-i18n-nb="BI Oslo- og kjerneemneguider">BI Oslo &amp; Core Course Guides</h1>
        <p class="muted" data-i18n-en="Select a course guide below or open the complete BI Oslo exam-prep hub." data-i18n-nb="Velg en emneguide under eller åpne hele BI Oslo-oversikten.">Select a course guide below or open the complete BI Oslo exam-prep hub.</p>
        <div class="nf-links">
          <a class="primary-btn" href="../bi-oslo.html" data-i18n-en="Open BI Oslo Hub →" data-i18n-nb="Åpne BI Oslo-guide →">Open BI Oslo Hub →</a>
{courses_index_links}        <a class="ghost-btn" href="../universities.html" data-i18n-en="All Universities" data-i18n-nb="Alle universiteter">All Universities</a>
        </div>
      </article>
    </main>
  </div>
</body>
</html>
"""
    (courses_dir / "index.html").write_text(courses_index_html, encoding="utf-8")

    # 2. Dedicated Oslo / Norway bilingual landing page (`/bi-oslo.html`)
    oslo_title = "BI Oslo Exam Prep, Course Notes & Past Exams | Study-OS"
    oslo_desc = (
        f"Free BI Oslo study hub: {total_qs:,} practice questions (EXC/SØK 3420, EXC/BØK 3430, EXC/ORG 3460, EBA 3400, EBA 1181), "
        f"past exams, formula sheets & GPA tools."
    )
    oslo_desc_nb = (
        "Gratis eksamensforberedelse for BI-studenter i Oslo (Nydalen): øvingsoppgaver for EXC/SØK 3420, "
        "EXC/BØK 3430, EXC/ORG 3460, EBA 3400 og EBA 1181/1180, kursnotater, WISEflow FLOWmulti-simulator, "
        "AI-veileder og 1-klikks BI Canvas/TimeEdit-synk."
    )
    course_cards_html = "".join(
        f"""      <article class="panel seo-card">
        <div>
          <span class="eyebrow course-eyebrow" style="--course-accent:{escape(str(c.get('color') or '#1f6b58'), quote=True)}">{escape(_course_code_pair(str(c['courseId']), str(c.get('code') or '')))} · {int(c.get('questionCount') or 0)} Qs</span>
          <h3>{escape(str(c.get('title') or ''))}</h3>
          <p data-i18n-en="{escape(COURSE_EN_BLURBS.get(str(c.get('courseId') or ''), str((c.get('examInfo') or {}).get('format') or '')), quote=True)}" data-i18n-nb="{escape(COURSE_NO_BLURBS.get(str(c.get('courseId') or ''), str((c.get('examInfo') or {}).get('format') or '')), quote=True)}">{escape(COURSE_EN_BLURBS.get(str(c.get('courseId') or ''), str((c.get('examInfo') or {}).get('format') or '')))}</p>
        </div>
        <div class="seo-cta-row">
          <a class="primary-btn" href="./courses/{escape(str(c['courseId']), quote=True)}.html" data-i18n-en="Course guide" data-i18n-nb="Emneguide">Course guide</a>
          <a class="ghost-btn" href="./?course={escape(str(c['courseId']), quote=True)}" rel="nofollow" data-i18n-en="Practice →" data-i18n-nb="Øv nå →">Practice →</a>
        </div>
      </article>\n"""
        for c in catalog if c.get("courseId")
    )
    nb_course_cards_html = "".join(
        f"""      <article class="panel seo-card">
        <div>
          <span class="eyebrow course-eyebrow" style="--course-accent:{escape(str(c.get('color') or '#1f6b58'), quote=True)}">{escape(_course_code_pair(str(c['courseId']), str(c.get('code') or '')))} · {int(c.get('questionCount') or 0)} oppg.</span>
          <h3>{escape(str(c.get('title') or ''))}</h3>
          <p data-i18n-nb="{escape(COURSE_NO_BLURBS.get(str(c.get('courseId') or ''), str((c.get('examInfo') or {}).get('format') or '')), quote=True)}" data-i18n-en="{escape(COURSE_EN_BLURBS.get(str(c.get('courseId') or ''), str((c.get('examInfo') or {}).get('format') or '')), quote=True)}">{escape(COURSE_NO_BLURBS.get(str(c.get('courseId') or ''), str((c.get('examInfo') or {}).get('format') or '')))}</p>
        </div>
        <div class="seo-cta-row">
          <a class="primary-btn" href="./courses/{escape(str(c['courseId']), quote=True)}.html" data-i18n-nb="Emneguide" data-i18n-en="Course guide">Emneguide</a>
          <a class="ghost-btn" href="./?course={escape(str(c['courseId']), quote=True)}" rel="nofollow" data-i18n-nb="Øv nå →" data-i18n-en="Practice →">Øv nå →</a>
        </div>
      </article>\n"""
        for c in catalog if c.get("courseId")
    )
    faq_items = [
        (
            "What is Study-OS for students in Oslo and at BI Norwegian Business School?",
            "Study-OS (studyos.no) is a free, independent study workspace built for students in Oslo — tailored to BI courses like EXC 3420 / SØK 3420, EXC 3430 / BØK 3430, EXC 3460 / ORG 3460, EBA 3400, and EBA 1181 / EBA 1180. It includes practice questions, KaTeX formula sheets, WISEflow exam mode, an AI tutor, and 1-click BI Canvas, TimeEdit, and Ed Discussion sync.",
        ),
        (
            "Does Study-OS simulate WISEflow FLOWmulti and BYOD exams?",
            "Yes. The Exams Hub includes timed exam simulations modeled on BI's 3-hour WISEflow FLOWmulti and BYOD digital school exams, complete with Oslo exam countdowns, difficulty tiers (Light Review, Applied, Deep Focus), and detailed review analytics.",
        ),
        (
            "How does 1-click BI Canvas, TimeEdit, and Ed Discussion sync work?",
            "Add Study-OS Sync and connect it to your account from Sync Canvas on studyos.no. Keep your signed-in BI Canvas, TimeEdit, or Ed tabs open and click Sync. The extension imports your courses, assignment deadlines, and class timetable without reading passwords or copying session cookies.",
        ),
        (
            "Is Study-OS free and GDPR-compliant in Norway?",
            "Yes. Study-OS is completely free, has zero ads or third-party tracking cookies, works offline in your browser without an account, and stores optional synced profiles on Cloudflare EU servers under Norway / EEA GDPR rules.",
        ),
    ]
    faq_items_nb = [
        (
            "Hva er Study-OS for studenter i Oslo og på Handelshøyskolen BI?",
            "Study-OS (studyos.no) er en gratis, uavhengig studieplattform laget for studenter i Oslo — spesielt tilpasset BI-emner som EXC 3420 / SØK 3420, EXC 3430 / BØK 3430, EXC 3460 / ORG 3460, EBA 3400 og EBA 1181 / EBA 1180. Du får øvingsoppgaver, kursnotater, WISEflow-eksamensmodus, AI-veileder og 1-klikks synk med BI Canvas, TimeEdit og Ed Discussion.",
        ),
        (
            "Simulerer Study-OS WISEflow FLOWmulti- og BYOD-eksamener?",
            "Ja. Eksamenshuben har tidsstyrte 3-timers prøveeksamener bygget etter BI sine WISEflow FLOWmulti- og BYOD-eksamener, komplett med nedtelling i Oslo-tid, vanskelighetsnivåer og feilanalyse.",
        ),
        (
            "Hvordan fungerer 1-klikks synk med BI Canvas, TimeEdit og Ed Discussion?",
            "Legg til Study-OS Sync og koble den til kontoen din fra Sync Canvas på studyos.no. Ha innloggede faner for BI Canvas, TimeEdit eller Ed åpne og klikk Sync. Utvidelsen henter emner, frister og forelesninger uten å lese passord eller kopiere cookies.",
        ),
        (
            "Er Study-OS gratis og i tråd med GDPR i Norge?",
            "Ja. Study-OS er helt gratis uten reklame eller sporingscookies, fungerer offline i nettleseren uten konto, og lagrer valgfrie synkede profiler på Cloudflare EU-servere under norsk / EØS GDPR.",
        ),
    ]
    oslo_json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Study-OS", "item": f"{base}/"},
                    {"@type": "ListItem", "position": 2, "name": "BI Oslo Guide", "item": f"{base}/bi-oslo.html"},
                ],
            },
            {
                "@type": "WebPage",
                "@id": f"{base}/bi-oslo.html#webpage",
                "url": f"{base}/bi-oslo.html",
                "name": oslo_title,
                "description": oslo_desc,
                "image": f"{base}/og-image.png?v=3",
                "dateModified": today_iso,
                "inLanguage": ["en", "nb"],
                "about": {"@type": "City", "name": "Oslo"},
                "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
                "publisher": _publisher_ld(base),
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                    for q, a in faq_items
                ],
            },
            {
                "@type": "ItemList",
                "name": "BI Oslo Courses on Study-OS",
                "itemListElement": [
                    {
                        "@type": "ListItem",
                        "position": idx + 1,
                        "name": f"{_course_code_pair(str(c['courseId']), str(c.get('code') or ''))} · {c.get('title', '')}",
                        "url": f"{base}/courses/{c['courseId']}.html",
                    }
                    for idx, c in enumerate(catalog) if c.get("courseId")
                ],
            },
        ],
    }
    faq_html = "".join(
        f"""        <details>
          <summary data-i18n-en="{escape(q, quote=True)}" data-i18n-nb="{escape(faq_items_nb[idx_f][0], quote=True)}">{escape(q)}</summary>
          <p data-i18n-en="{escape(a, quote=True)}" data-i18n-nb="{escape(faq_items_nb[idx_f][1], quote=True)}">{escape(a)}</p>
        </details>\n"""
        for idx_f, (q, a) in enumerate(faq_items)
    )
    oslo_html = f"""<!doctype html>
<html lang="en" data-i18n-source="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{escape(oslo_desc, quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="geo.region" content="NO-03">
  <meta name="geo.placename" content="Oslo, Norway">
  <meta name="geo.position" content="59.9483;10.7686">
  <meta name="ICBM" content="59.9483, 10.7686">
  <link rel="canonical" href="{base}/bi-oslo.html">
  <link rel="alternate" type="text/markdown" href="{base}/bi-oslo.md" title="BI Oslo Guide (Markdown)">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:locale" content="en_GB">
  <meta property="og:locale:alternate" content="nb_NO">
  <meta property="og:url" content="{base}/bi-oslo.html">
  <meta property="og:title" content="{escape(oslo_title, quote=True)}">
  <meta property="og:description" content="{escape(oslo_desc, quote=True)}">
  <meta property="og:image" content="{base}/og-image.png?v=3">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Study-OS BI Oslo Exam Prep, Course Notes and WISEflow Practice Workspace">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(oslo_title, quote=True)}">
  <meta name="twitter:description" content="{escape(oslo_desc, quote=True)}">
  <meta name="twitter:image" content="{base}/og-image.png?v=3">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
{SEO_THEME_SCRIPT}
  <title>{escape(oslo_title)}</title>
{SEO_ICON_LINKS}
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <link rel="stylesheet" href="{escape(seo_demos_css_root, quote=True)}">
  <script src="{escape(i18n_js_root, quote=True)}" defer></script>
  <script type="application/ld+json">{json.dumps(oslo_json_ld, ensure_ascii=False)}</script>
</head>
<body>
  <a class="skip-link" href="#main-content" data-i18n-en="Skip to main content" data-i18n-nb="Hopp til hovedinnhold">Skip to main content</a>
  <div class="seo-shell">
    <header>
      <nav class="seo-nav" aria-label="Breadcrumb">
        <div class="seo-cta-row">
          <a href="./" class="ghost-btn" data-i18n-en="← Open Study-OS App" data-i18n-nb="← Åpne Study-OS">← Open Study-OS App</a>
          <a href="./universities.html" class="ghost-btn" data-i18n-en="All Universities" data-i18n-nb="Alle universiteter">All Universities</a>
          <a href="./gpa-calculator.html" class="ghost-btn" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
        </div>
        <div class="seo-nav-right">
          <span class="badge" data-i18n-en="Oslo, Norway · BI Student Hub" data-i18n-nb="Oslo, Norge · BI-studenthub">Oslo, Norway · BI Student Hub</span>
          {lang_pill_html("en")}
        </div>
      </nav>
    </header>

    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero">
        <span class="eyebrow" data-i18n-en="Oslo · Handelshøyskolen BI · Independent Student Project" data-i18n-nb="Oslo · Handelshøyskolen BI · Uavhengig studentprosjekt">Oslo · Handelshøyskolen BI · Independent Student Project</span>
        <h1 data-i18n-en="BI Oslo Exam Prep, WISEflow Mock Exams &amp; Course Notes" data-i18n-nb="BI Oslo eksamensøving, WISEflow-prøveeksamener og kursnotater">BI Oslo Exam Prep, WISEflow Mock Exams &amp; Course Notes</h1>
        <p class="seo-lead" data-i18n-en="{escape(oslo_desc, quote=True)}" data-i18n-nb="{escape(oslo_desc_nb, quote=True)}">{escape(oslo_desc)}</p>
        <div class="seo-cta-row">
          <a class="primary-btn btn-lg" href="./" data-i18n-en="Launch Study-OS Workspace →" data-i18n-nb="Åpne Study-OS →">Launch Study-OS Workspace →</a>
          <a class="ghost-btn btn-lg" href="./wiseflow-practice.html" data-i18n-en="WISEflow Exam Simulator" data-i18n-nb="WISEflow-eksamenssimulator">WISEflow Exam Simulator</a>
          <a class="ghost-btn btn-lg" href="./notes.html" data-i18n-en="Browse Course Notes ({len(references)})" data-i18n-nb="Bla i kursnotater ({len(references)})">Browse Course Notes ({len(references)})</a>
          <a class="ghost-btn btn-lg" href="./gpa-calculator.html" data-i18n-en="BI GPA Calculator" data-i18n-nb="BI Karakterkalkulator">BI GPA Calculator</a>
        </div>
        <div class="seo-stats">
          <div class="seo-stat"><strong>{len(catalog)}</strong><small data-i18n-en="BI Oslo courses" data-i18n-nb="BI Oslo-emner">BI Oslo courses</small></div>
          <div class="seo-stat"><strong>{total_qs:,}</strong><small data-i18n-en="Practice questions" data-i18n-nb="Øvingsoppgaver">Practice questions</small></div>
          <div class="seo-stat"><strong>{len(references)}</strong><small data-i18n-en="Reference sheets" data-i18n-nb="Formelark og notater">Reference sheets</small></div>
          <div class="seo-stat"><strong data-i18n-en="100% Free" data-i18n-nb="100 % gratis">100% Free</strong><small data-i18n-en="No ads or trackers" data-i18n-nb="Ingen reklame eller sporing">No ads or trackers</small></div>
        </div>
        <figure class="seo-preview-media">
          <img src="./og-image.png?v=3" width="1200" height="630" alt="Study-OS BI Oslo Exam Prep, Course Notes and WISEflow Practice Workspace" loading="eager" fetchpriority="high" decoding="async">
        </figure>
      </article>

      <section class="bi-demo-card" style="margin-bottom:18px">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap">
          <span class="eyebrow" style="margin:0;padding:3px 9px;border-radius:999px;background:var(--accent-soft)" data-i18n-en="12s Walkthrough" data-i18n-nb="12s gjennomgang">12s Walkthrough</span>
          <strong style="font-size:14px" data-i18n-en="See the Rust-Powered 3-Pane Runner, KaTeX Notes &amp; 120Hz Pad in action" data-i18n-nb="Se den Rust-drevne 3-panels løseren, KaTeX-notater og 120Hz Pad i praksis">See the Rust-Powered 3-Pane Runner, KaTeX Notes &amp; 120Hz Pad in action</strong>
          <button type="button" class="bi-demo-pause" data-demo-pause=".ws-demo-viewport">Pause</button>
        </div>
        <div class="ws-demo-viewport" role="region" aria-label="Animated walkthrough of Study-OS 3-Pane Workspace, Rust Cmd-K search, context-matched notes, and solution review">
          <div class="ws-demo-camera">
            <div class="bi-demo-browser">
              <div class="bi-demo-chrome">
                <span class="bi-demo-dots"><i></i><i></i><i></i></span>
                <div class="bi-demo-tab active" style="display:inline-flex;align-items:center;gap:4px">
                  <img class="bi-demo-picon" src="./pwa/icon-48-v2.png" width="12" height="12" alt="" loading="lazy" decoding="async" style="width:12px;height:12px">
                  studyos.no · 3-Pane Runner
                </div>
                <div class="bi-demo-tab">⌘K Rust 0.4ms</div>
                <div class="bi-demo-tab">120Hz Pad</div>
                <div class="bi-demo-tab">FSRS-5</div>
              </div>
              <div class="ws-demo-grid">
                <div class="ws-demo-pane p-notes">
                  <span class="ws-demo-ptag">Needed Notes · KaTeX</span>
                  <div style="font-weight:700;color:#e2e8f0">Ch. 2 · Equilibrium &amp; Tax</div>
                  <div class="ws-demo-formula">P* = MC(Q*) · slope = -P_F/P_E</div>
                  <div style="color:#94a3b8;margin-top:4px">Auto-matched notes &amp; 260 MB PdfCraft WASM</div>
                </div>
                <div class="ws-demo-pane">
                  <span class="ws-demo-ptag">EXC 3420 · Past Exam</span>
                  <div style="font-weight:700;color:#f8fafc">Aluminium Market &amp; Tariff (a–e)</div>
                  <div style="color:#cbd5e1;margin-top:4px">Competitive market at P = $80; a 25% input tariff raises MC by 15%.</div>
                </div>
                <div class="ws-demo-pane p-ans">
                  <span class="ws-demo-ptag">Sprint Par &amp; Adamlite AI</span>
                  <div class="ws-demo-field"><span>Post-tariff MC: 92</span><i>✓</i></div>
                  <div class="ws-demo-field"><span>[Context] · Adamlite AI</span><i>✓</i></div>
                  <div class="ws-demo-checkbtn">Reveal Solution</div>
                  <div class="ws-demo-passed">✓ Mastered · Beat-AI Pace</div>
                </div>
              </div>
            </div>
            <div class="ws-demo-cursor" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="#ffffff" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round">
                <path d="M5 3l14 9-6.5 1.4L9 20z"></path>
              </svg>
              <span class="ws-demo-ripple"></span>
            </div>
          </div>
          <div class="bi-demo-caption">
            <span class="bi-demo-cap ws-demo-cap1">1. <b>&lt;1ms Rust ⌘K</b> jumps straight to KaTeX notes &amp; local PDFs</span>
            <span class="bi-demo-cap ws-demo-cap2">2. Solve on laptop or <b>120Hz Pad Studio</b> + ask <b>Adamlite AI</b></span>
            <span class="bi-demo-cap ws-demo-cap3">3. Track <b>FSRS-5 mastery</b>, A–F projections &amp; Canvas + WISEflow sync ✓</span>
          </div>
          <div class="bi-demo-progress"><i class="ws-demo-bar"></i></div>
        </div>
      </section>

      <section>
        <h2 style="margin:0 0 8px" data-i18n-en="BI Oslo Courses &amp; Exam Guides (EN / NO Codes)" data-i18n-nb="BI Oslo-emner og eksamensguider (EN / NO-koder)">BI Oslo Courses &amp; Exam Guides (EN / NO Codes)</h2>
        <div class="seo-grid">
{course_cards_html}        </div>
      </section>

      <section class="panel seo-card" style="margin-bottom:18px">
        <span class="eyebrow" data-i18n-en="Built for Oslo exam season" data-i18n-nb="Laget for eksamensperioden i Oslo">Built for Oslo exam season</span>
        <h2 data-i18n-en="Why BI Oslo students use Study-OS" data-i18n-nb="Hvorfor BI Oslo-studenter bruker Study-OS">Why BI Oslo students use Study-OS</h2>
        <ul class="seo-topics">
          <li data-i18n-en="WISEflow FLOWmulti &amp; BYOD timing: Practice under realistic 180-minute Oslo exam conditions with automatic score and speed tracking." data-i18n-nb="WISEflow FLOWmulti- og BYOD-tidtaking: Øv under realistiske 180-minutters eksamensforhold med automatisk poeng- og fartsmåling."><strong>WISEflow FLOWmulti &amp; BYOD timing:</strong> Practice under realistic 180-minute Oslo exam conditions with automatic score and speed tracking.</li>
          <li data-i18n-en="Circadian focus scheduling: Match Deep Focus synthesis problems to peak morning energy (08:00–15:00 Oslo) and lighter retrieval drills to evenings." data-i18n-nb="Døgnrytmebasert studieplan: Legg tunge regne- og caseoppgaver til formiddagen (08:00–15:00 Oslo) og lettere repetisjon på kvelden."><strong>Circadian focus scheduling:</strong> Match Deep Focus synthesis problems to peak morning energy (08:00–15:00 Oslo) and lighter retrieval drills to evenings.</li>
          <li data-i18n-en="1-click BI Canvas, WISEflow/Inspera, TimeEdit &amp; Ed sync: Pull courses, deadlines, lectures, and exam logistics straight from your open tabs with Study-OS Sync v{escape(ext_version, quote=True)} — zero cookie copying." data-i18n-nb="1-klikks synk med BI Canvas, WISEflow/Inspera, TimeEdit og Ed: Hent emner, frister, forelesninger og eksamensinfo rett fra åpne faner med Study-OS Sync v{escape(ext_version, quote=True)} — uten kopiering av cookies."><strong>1-click BI Canvas, WISEflow/Inspera, TimeEdit &amp; Ed sync:</strong> Pull courses, deadlines, lectures, and exam logistics straight from your open tabs with Study-OS Sync v{escape(ext_version)} — zero cookie copying.</li>
          <li data-i18n-en="Rust/WASM speed &amp; 120Hz Pad Studio: Sub-millisecond ⌘K search (39 KB Rust/WASM), 120Hz tablet ink (49 KB Rust/WASM) with live PC mirror &amp; Phone AI companion, local 260 MB PdfCraft WASM reader, and Adamlite AI + BYOK/MCP." data-i18n-nb="Rust/WASM-fart og 120Hz Pad Studio: Under 1 ms ⌘K-søk (39 KB Rust/WASM), 120Hz nettbrett-blekk (49 KB Rust/WASM) med live PC-speiling og Phone AI, lokal 260 MB PdfCraft WASM-leser og Adamlite AI + BYOK/MCP."><strong>Rust/WASM speed &amp; 120Hz Pad Studio:</strong> Sub-millisecond ⌘K search (39 KB Rust/WASM), 120Hz tablet ink (49 KB Rust/WASM) with live PC mirror &amp; Phone AI companion, local 260 MB PdfCraft WASM reader, and Adamlite AI + BYOK/MCP.</li>
        </ul>
        <div class="seo-cta-row" style="margin-top:10px">
          <a class="ghost-btn" href="./bi-canvas-timeedit-sync.html" data-i18n-en="BI Canvas &amp; TimeEdit Sync Guide" data-i18n-nb="BI Canvas &amp; TimeEdit-synkguide">BI Canvas &amp; TimeEdit Sync Guide</a>
          <a class="ghost-btn" href="./compare.html" data-i18n-en="Study-OS vs Notion, Anki &amp; Paid Portals" data-i18n-nb="Study-OS vs Notion, Anki og betalte portaler">Study-OS vs Notion, Anki &amp; Paid Portals</a>
          <a class="ghost-btn" href="./norsk.html" lang="nb">Les på norsk</a>
        </div>
      </section>

      <section>
        <h2 style="margin:0 0 6px" data-i18n-en="Frequently Asked Questions" data-i18n-nb="Ofte stilte spørsmål">Frequently Asked Questions</h2>
        <div class="seo-faq">
{faq_html}        </div>
      </section>
    </main>

    <footer class="seo-foot">
      <span data-i18n-en="Study-OS · Independent student project in Oslo, Norway (not officially affiliated with BI Norwegian Business School)." data-i18n-nb="Study-OS · Uavhengig studentprosjekt i Oslo (ikke offisielt tilknyttet Handelshøyskolen BI).">Study-OS · Independent student project in Oslo, Norway (not officially affiliated with BI Norwegian Business School).</span>
      <nav aria-label="Footer links">
        <a href="./" data-i18n-en="Home" data-i18n-nb="Hjem">Home</a>
        <a href="./welcome.html" data-i18n-en="Tour" data-i18n-nb="Omvisning">Tour</a>
        <a href="./universities.html" data-i18n-en="Universities" data-i18n-nb="Universiteter">Universities</a>
        <a href="./norsk.html" lang="nb">Norsk</a>
        <a href="./wiseflow-practice.html">WISEflow</a>
        <a href="./gpa-calculator.html" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
        <a href="./emnebase.html?mode=intl&amp;partner=BI%20Oslo" data-i18n-en="BI Exchange EV" data-i18n-nb="BI Utveksling EV">BI Exchange EV</a>
        <a href="./exchange-gpa-converter.html" data-i18n-en="Exchange GPA" data-i18n-nb="Utveksling GPA">Exchange GPA</a>
        <a href="./python-sandbox.html" data-i18n-en="Python Sandbox" data-i18n-nb="Python-øving">Python Sandbox</a>
        <a href="./grades/index.html" data-i18n-en="Global Grades" data-i18n-nb="Globale karakterer">Global Grades</a>
        <a href="./bi-canvas-timeedit-sync.html">BI Sync</a>
        <a href="./notes.html" data-i18n-en="Notes" data-i18n-nb="Notater">Notes</a>
        <a href="./compare.html" data-i18n-en="Compare" data-i18n-nb="Sammenlign">Compare</a>
        <a href="./privacy.html" data-i18n-en="Privacy" data-i18n-nb="Personvern">Privacy</a>
        <a href="./terms.html" data-i18n-en="Terms" data-i18n-nb="Vilkår">Terms</a>
      </nav>
    </footer>
  </div>
</body>
</html>
"""
    (out_dir / "bi-oslo.html").write_text(oslo_html, encoding="utf-8")

    # 3. Pure Norwegian Bokmål landing page (`/norsk.html`, lang="nb") — reciprocal hreflang with `/`
    nb_title = "Study-OS Norge — Eksamensøving, Emnebase & Canvas"
    nb_desc = (
        f"Gratis norsk studieplattform for BI, NTNU, UiO, NHH, UiA, UiB & OsloMet: {total_qs:,} oppgaver, "
        f"karakterstatistikk for 1 600 emner og egne eksamens-PDF-er."
    )
    nb_desc_en = (
        f"Free Norwegian study workspace for BI, NTNU, UiO, NHH, UiA, UiB & OsloMet: {total_qs:,} practice questions, "
        f"official grade statistics for 1,600 courses, and private past-exam PDF drills."
    )
    nb_faqs = [
        (
            "Hvilke BI-emner i Oslo støttes i Study-OS?",
            "Den åpne utgaven har øvingsoppgaver og notater for EXC 3420 / SØK 3420 (Economics I / samfunnsøkonomi), EXC 3430 / BØK 3430 (finansregnskap og bedriftsøkonomi), EXC 3460 / ORG 3460 (organisasjonsatferd og ledelse), EBA 3400 (Python-programmering og datavisualisering) og EBA 1181 / EBA 1180 (matematikk for datavitenskap). Du kan også synke alle dine egne Canvas-emner med 1 klikk.",
        ),
        (
            "Hvordan fungerer WISEflow FLOWmulti-simulatoren?",
            "I Exams-fanen kan du kjøre 3-timers tidsstyrte prøveeksamener som følger BI sine regler for desimalpunktum (.), minustegn for utbetalinger og ±2 % avrundingsmargin — med umiddelbar gjennomgang etter innlevering.",
        ),
        (
            "Hvordan synker jeg Canvas, TimeEdit/TP og Ed Discussion?",
            "Koble Chrome-utvidelsen Study-OS Sync til kontoen din fra Sync Canvas på studyos.no. Ha innloggede faner for Canvas, TimeEdit / TP eller Ed åpne, og klikk Sync for å oppdatere fag, frister og timeplan.",
        ),
        (
            "Er Study-OS gratis og trygt å bruke?",
            "Ja. Study-OS er et gratis, uavhengig studentprosjekt i Oslo uten reklame eller sporingscookies. Alt kan brukes lokalt i nettleseren uten konto, og valgfri profilsynk lagres innenfor EU/EØS (GDPR).",
        ),
    ]
    nb_faqs_en = [
        (
            "Which BI Oslo courses are included in Study-OS?",
            "The open edition includes practice questions and formula sheets for EXC 3420 / SØK 3420 (Economics I), EXC 3430 / BØK 3430 (Accounting & Finance), EXC 3460 / ORG 3460 (Organizational Behavior & Leadership), EBA 3400 (Python Programming & Data Visualization), and EBA 1181 / EBA 1180 (Mathematics for Data Science). You can also sync any of your own Canvas courses in 1 click.",
        ),
        (
            "How does the WISEflow FLOWmulti simulator work?",
            "In the Exams tab you can sit timed 3-hour mock exams following BI's dot-decimal (.), negative cash-outflow, and ±2% tolerance rules — with instant review analytics after submission.",
        ),
        (
            "How do I sync Canvas, TimeEdit/TP, and Ed Discussion?",
            "Connect the Study-OS Sync Chrome extension to your account from Sync Canvas on studyos.no. Keep your signed-in Canvas, TimeEdit / TP, or Ed tabs open and click Sync to refresh courses, deadlines, and lectures.",
        ),
        (
            "Is Study-OS free and safe to use?",
            "Yes. Study-OS is a free, independent student project in Oslo with zero ads or tracking cookies. Everything works locally in your browser without an account, and optional profile sync is stored in EU/EEA (GDPR).",
        ),
    ]
    nb_json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Study-OS", "item": f"{base}/"},
                    {"@type": "ListItem", "position": 2, "name": "Norsk", "item": f"{base}/norsk.html"},
                ],
            },
            {
                "@type": "WebPage",
                "@id": f"{base}/norsk.html#webpage",
                "url": f"{base}/norsk.html",
                "name": nb_title,
                "description": nb_desc,
                "image": f"{base}/og-image-nb.png?v=3",
                "dateModified": today_iso,
                "inLanguage": "nb",
                "about": {"@type": "Country", "name": "Norway"},
                "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
                "publisher": _publisher_ld(base),
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                    for q, a in nb_faqs
                ],
            },
        ],
    }
    nb_faq_html = "".join(
        f'        <details><summary data-i18n-nb="{escape(q, quote=True)}" data-i18n-en="{escape(nb_faqs_en[idx_f][0], quote=True)}">{escape(q)}</summary>'
        f'<p data-i18n-nb="{escape(a, quote=True)}" data-i18n-en="{escape(nb_faqs_en[idx_f][1], quote=True)}">{escape(a)}</p></details>\n'
        for idx_f, (q, a) in enumerate(nb_faqs)
    )
    nb_html = f"""<!doctype html>
<html lang="nb" data-i18n-source="nb">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{escape(nb_desc, quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="geo.region" content="NO-03">
  <meta name="geo.placename" content="Oslo, Norway">
  <meta name="geo.position" content="59.9483;10.7686">
  <link rel="canonical" href="{base}/norsk.html">
  <link rel="alternate" type="text/markdown" href="{base}/norsk.md" title="Study-OS på norsk (Markdown)">
  <link rel="alternate" hreflang="nb-NO" href="{base}/norsk.html">
  <link rel="alternate" hreflang="en" href="{base}/">
  <link rel="alternate" hreflang="x-default" href="{base}/">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:locale" content="nb_NO">
  <meta property="og:locale:alternate" content="en_GB">
  <meta property="og:url" content="{base}/norsk.html">
  <meta property="og:title" content="{escape(nb_title, quote=True)}">
  <meta property="og:description" content="{escape(nb_desc, quote=True)}">
  <meta property="og:image" content="{base}/og-image-nb.png?v=3">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Study-OS Norge — Gratis eksamensøving, Canvas-synk og WISEflow">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(nb_title, quote=True)}">
  <meta name="twitter:description" content="{escape(nb_desc, quote=True)}">
  <meta name="twitter:image" content="{base}/og-image-nb.png?v=3">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
{SEO_THEME_SCRIPT}
  <title>{escape(nb_title)}</title>
{SEO_ICON_LINKS}
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <script src="{escape(i18n_js_root, quote=True)}" defer></script>
  <script type="application/ld+json">{json.dumps(nb_json_ld, ensure_ascii=False)}</script>
</head>
<body>
  <a class="skip-link" href="#main-content" data-i18n-nb="Hopp til hovedinnhold" data-i18n-en="Skip to main content">Hopp til hovedinnhold</a>
  <div class="seo-shell">
    <header>
      <nav class="seo-nav" aria-label="Hovednavigasjon">
        <div class="seo-cta-row">
          <a href="./" class="ghost-btn" data-i18n-nb="← Åpne Study-OS" data-i18n-en="← Open Study-OS">← Åpne Study-OS</a>
          <a href="./bi-oslo.html" class="ghost-btn" lang="en">English BI Guide</a>
          <a href="./emnebase.html" class="ghost-btn" data-i18n-nb="Emnebase" data-i18n-en="Course Grades">Emnebase</a>
          <a href="./gpa-calculator.html" class="ghost-btn" data-i18n-nb="Karaktersnitt" data-i18n-en="GPA Calculator">Karaktersnitt</a>
        </div>
        <div class="seo-nav-right">
          <span class="badge" data-i18n-nb="Norge · Gratis uten betalingsmur" data-i18n-en="Norway · Free with no paywall">Norge · Gratis uten betalingsmur</span>
          {lang_pill_html("nb")}
        </div>
      </nav>
    </header>

    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero">
        <span class="eyebrow" data-i18n-nb="Norge · BI Oslo, UiA, NTNU, UiO, NHH, UiB &amp; OsloMet" data-i18n-en="Norway · BI Oslo, UiA, NTNU, UiO, NHH, UiB &amp; OsloMet">Norge · BI Oslo, UiA, NTNU, UiO, NHH, UiB &amp; OsloMet</span>
        <h1 data-i18n-nb="Gratis eksamensøving, karakterstatistikk &amp; Canvas-synk i Norge" data-i18n-en="Free Exam Prep, Grade Statistics &amp; Canvas Sync in Norway">Gratis eksamensøving, karakterstatistikk &amp; Canvas-synk i Norge</h1>
        <p class="seo-lead" data-i18n-nb="{escape(nb_desc, quote=True)}" data-i18n-en="{escape(nb_desc_en, quote=True)}">{escape(nb_desc)}</p>
        <div class="seo-cta-row">
          <a class="primary-btn btn-lg" href="./" data-i18n-nb="Start øving i Study-OS →" data-i18n-en="Start practicing in Study-OS →">Start øving i Study-OS →</a>
          <a class="ghost-btn btn-lg" href="./tidligere-eksamener.html" data-i18n-nb="Tidligere eksamensoppgaver" data-i18n-en="Past Exam Papers">Tidligere eksamensoppgaver</a>
          <a class="ghost-btn btn-lg" href="./emnebase.html" data-i18n-nb="Emnebase (1 600 emner)" data-i18n-en="Course Grades (1,600 Courses)">Emnebase (1 600 emner)</a>
          <a class="ghost-btn btn-lg" href="./grades/index.html" data-i18n-nb="Utveksling (8 land)" data-i18n-en="Exchange Grades (8 Countries)">Utveksling (8 land)</a>
          <a class="ghost-btn btn-lg" href="./python-sandbox.html" data-i18n-nb="Python-sandkasse" data-i18n-en="Python Sandbox">Python-sandkasse</a>
          <a class="ghost-btn btn-lg" href="./gpa-calculator.html" data-i18n-nb="Karaktersnittkalkulator" data-i18n-en="GPA Calculator">Karaktersnittkalkulator</a>
        </div>
        <div class="seo-stats">
          <div class="seo-stat"><strong>{len(catalog)}</strong><small data-i18n-nb="Komplette fagbanker" data-i18n-en="Full course banks">Komplette fagbanker</small></div>
          <div class="seo-stat"><strong>{total_qs_nb}</strong><small data-i18n-nb="Øvingsoppgaver" data-i18n-en="Practice questions">Øvingsoppgaver</small></div>
          <div class="seo-stat"><strong>{len(references)}</strong><small data-i18n-nb="Kursnotater &amp; formler" data-i18n-en="Formula sheets &amp; notes">Kursnotater &amp; formler</small></div>
          <div class="seo-stat"><strong>0 kr</strong><small data-i18n-nb="Ingen reklame" data-i18n-en="Zero ads">Ingen reklame</small></div>
        </div>
      </article>

      <section>
        <h2 style="margin:0 0 8px" data-i18n-nb="BI-emner og felles norske økonomi- og realfag" data-i18n-en="BI Courses &amp; Core Norwegian Economics, Math &amp; CS">BI-emner og felles norske økonomi- og realfag</h2>
        <div class="seo-grid">
{nb_course_cards_html}        </div>
      </section>

      <section class="panel seo-card" style="margin-bottom:18px">
        <span class="eyebrow" data-i18n-nb="1-klikks Canvas, TimeEdit &amp; TP-synk" data-i18n-en="1-Click Canvas, TimeEdit &amp; TP Sync">1-klikks Canvas, TimeEdit &amp; TP-synk</span>
        <h2 data-i18n-nb="Velg ditt universitet eller høyskole i Norge" data-i18n-en="Choose your university or college in Norway">Velg ditt universitet eller høyskole i Norge</h2>
        <p data-i18n-nb="Study-OS Sync v{escape(ext_version, quote=True)} kobler seg direkte til din innloggede Canvas- og timeplanfane uten Feide-passord:" data-i18n-en="Study-OS Sync v{escape(ext_version, quote=True)} connects straight to your signed-in Canvas and timetable tabs with zero Feide passwords:">Study-OS Sync v{escape(ext_version)} kobler seg direkte til din innloggede Canvas- og timeplanfane uten Feide-passord:</p>
        <div class="seo-cta-row" style="margin-top:8px">
          <a class="ghost-btn" href="./bi-oslo.html">BI Oslo</a>
          <a class="ghost-btn" href="./uni/uia.html">UiA Canvas, TP &amp; WISEflow</a>
          <a class="ghost-btn" href="./uni/ntnu.html">NTNU</a>
          <a class="ghost-btn" href="./uni/uio.html">UiO</a>
          <a class="ghost-btn" href="./uni/nhh.html">NHH TimeEdit &amp; Canvas</a>
          <a class="ghost-btn" href="./uni/uib.html">Mitt UiB &amp; TP</a>
          <a class="ghost-btn" href="./uni/oslomet.html">OsloMet Canvas</a>
          <a class="ghost-btn" href="./universities.html" data-i18n-nb="Alle universiteter →" data-i18n-en="All Universities →">Alle universiteter →</a>
        </div>
      </section>

      <section class="panel seo-card" style="margin-bottom:18px">
        <span class="eyebrow" data-i18n-nb="Smart studieteknikk i eksamensperioden" data-i18n-en="Smart exam-season study workflow">Smart studieteknikk i eksamensperioden</span>
        <h2 data-i18n-nb="Alt du trenger til eksamen samlet på ett sted" data-i18n-en="Everything you need for exam prep in one place">Alt du trenger til eksamen samlet på ett sted</h2>
        <ul class="seo-topics">
          <li data-i18n-nb="Nedtelling til eksamen i Oslo-tid: Se nøyaktig hvor mange dager, timer og minutter som gjenstår til hver eksamen." data-i18n-en="Live Oslo exam countdowns: Track exact days, hours, and minutes remaining until every scheduled exam."><strong>Nedtelling til eksamen i Oslo-tid:</strong> Se nøyaktig hvor mange dager, timer og minutter som gjenstår til hver eksamen.</li>
          <li data-i18n-nb="Døgnrytme og fokusnivåer: Planlegg krevende regne- og caseoppgaver på formiddagen (08:00–15:00) og lettere repetisjon på kvelden." data-i18n-en="Circadian focus scheduling: Place demanding quantitative and case problems in morning peak hours (08:00–15:00) and light review in the evening."><strong>Døgnrytme og fokusnivåer:</strong> Planlegg krevende regne- og caseoppgaver på formiddagen (08:00–15:00) og lettere repetisjon på kvelden.</li>
          <li data-i18n-nb="Egne pensum-PDF-er &amp; AI-veileder: Slipp egne forelesningsnotater (opptil 260 MB lokalt i nettleseren) og få hjelp av Adamlite AI rett ved siden av oppgaven." data-i18n-en="Private curriculum PDFs &amp; AI tutor: Drop your own lecture slides (up to 260 MB locally in your browser) and ask Adamlite AI right beside the exercise."><strong>Egne pensum-PDF-er &amp; AI-veileder:</strong> Slipp egne forelesningsnotater (opptil 260 MB lokalt i nettleseren) og få hjelp av Adamlite AI rett ved siden av oppgaven.</li>
          <li data-i18n-nb="Fungerer offline som app: Lagre fagene lokalt i nettleseren og øv videre på T-banen eller lesesalen uten nett." data-i18n-en="Works offline as an app: Cache your courses locally in the browser and keep practicing on the metro or in the library without internet."><strong>Fungerende offline som app:</strong> Lagre fagene lokalt i nettleseren og øv videre på T-banen eller lesesalen uten nett.</li>
        </ul>
      </section>

      <section>
        <h2 style="margin:0 0 6px" data-i18n-nb="Ofte stilte spørsmål" data-i18n-en="Frequently Asked Questions">Ofte stilte spørsmål</h2>
        <div class="seo-faq">
{nb_faq_html}        </div>
      </section>
    </main>

    <footer class="seo-foot">
      <span data-i18n-nb="Study-OS · Uavhengig studentprosjekt i Oslo (ikke offisielt tilknyttet Handelshøyskolen BI)." data-i18n-en="Study-OS · Independent student project in Oslo, Norway (not officially affiliated with BI Norwegian Business School).">Study-OS · Uavhengig studentprosjekt i Oslo (ikke offisielt tilknyttet Handelshøyskolen BI).</span>
      <nav aria-label="Bunnlenker">
        <a href="./" data-i18n-nb="Åpne app" data-i18n-en="Open App">Åpne app</a>
        <a href="./bi-oslo.html" lang="en">BI Oslo</a>
        <a href="./universities.html" data-i18n-nb="Universiteter" data-i18n-en="Universities">Universiteter</a>
        <a href="./emnebase.html" data-i18n-nb="Emnebase" data-i18n-en="Course Grades">Emnebase</a>
        <a href="./tidligere-eksamener.html" data-i18n-nb="Tidligere eksamener" data-i18n-en="Past Exams">Tidligere eksamener</a>
        <a href="./wiseflow-practice.html">WISEflow</a>
        <a href="./gpa-calculator.html" data-i18n-nb="Karaktersnitt" data-i18n-en="GPA Calculator">Karaktersnitt</a>
        <a href="./bi-canvas-timeedit-sync.html">Canvas Sync</a>
        <a href="./notes.html" data-i18n-nb="Notater" data-i18n-en="Notes">Notater</a>
        <a href="./compare.html" data-i18n-nb="Sammenlign" data-i18n-en="Compare">Sammenlign</a>
        <a href="./privacy.html" data-i18n-nb="Personvern" data-i18n-en="Privacy">Personvern</a>
        <a href="./terms.html" data-i18n-nb="Vilkår" data-i18n-en="Terms">Vilkår</a>
      </nav>
    </footer>
  </div>
</body>
</html>
"""
    (out_dir / "norsk.html").write_text(nb_html, encoding="utf-8")
    sitemap_urls.append((f"{base}/norsk.html", "0.9", "weekly"))

    # 4. WISEflow FLOWmulti & BYOD Simulator landing page (`/wiseflow-practice.html`)
    wf_title = "WISEflow BI — Free FLOWmulti & Exam Mocks | Study-OS"
    wf_desc = (
        f"Practice WISEflow BI & NHH exams free: {total_flowmulti} FLOWmulti tasks, {total_qs:,} BI problems, "
        f"3-hour timed mocks, dot-decimal (.) rules & local exam PDFs."
    )
    wf_faqs = [
        (
            "What formatting rules matter most on a BI WISEflow FLOWmulti exam?",
            "Always use a dot (.) as the decimal separator (never a comma), include a leading minus sign (-50) for cash outflows or negative balances, follow exact unit instructions (e.g., NOK thousands vs NOK), and keep intermediate calculations unrounded to stay safely inside the ±2% numeric tolerance.",
        ),
        (
            "How many WISEflow FLOWmulti questions are available on Study-OS?",
            f"Study-OS includes {total_flowmulti} interactive multi-box WISEflow FLOWmulti exercises (centered on EXC 3430 / BØK 3430 Accounting & Finance) plus full 180-minute timed exam papers across {len(catalog)} courses ({total_qs:,} total questions).",
        ),
        (
            "How do I prepare for a BI WISEflow exam day (europe.wiseflow.net)?",
            "Sign in with Feide at europe.wiseflow.net ahead of exam day to verify your FLOWlock browser and exam schedule, then rehearse a full 180-minute blind timed mock paper in Study-OS using dot-decimal (.) notation and leading minus signs (-).",
        ),
        (
            "Does Study-OS work for WISEflow exams at NHH, UiA, OsloMet, and USN?",
            "Yes. Any Norwegian university using WISEflow FLOWmulti or BYOD digital exams in accounting, corporate finance, economics, mathematics, or organizational behavior can use Study-OS's timed blind-exam mode for free.",
        ),
    ]
    wf_faqs_nb = [
        (
            "Hvilke formateringsregler er viktigst på en BI WISEflow FLOWmulti-eksamen?",
            "Bruk alltid punktum (.) som desimaltegn (aldri komma), sett minustegn foran negative kontantstrømmer (-50), følg nøyaktig enhetsangivelse (f.eks. hele kroner eller tusen kroner), og behold uavrundede mellomregninger for å ligge trygt innenfor ±2 % toleranse.",
        ),
        (
            "Hvor mange WISEflow FLOWmulti-oppgaver finnes i Study-OS?",
            f"Study-OS inneholder {total_flowmulti} interaktive flerfelt-oppgaver i WISEflow FLOWmulti (spesielt for EXC 3430 / BØK 3430) pluss hele 180-minutters tidsstyrte prøveeksamener på tvers av {len(catalog)} emner ({total_qs_nb} oppgaver totalt).",
        ),
        (
            "Hvordan forbereder jeg meg til BI WISEflow på eksamensdagen (europe.wiseflow.net)?",
            "Logg inn med Feide på europe.wiseflow.net i god tid før eksamen for å sjekke FLOWlock-nettleser og eksamensdato, og øv på en hel 180-minutters blind prøveeksamen i Study-OS med desimalpunktum (.) og minustegn (-).",
        ),
        (
            "Fungerer Study-OS for WISEflow-eksamener på NHH, UiA, OsloMet og USN?",
            "Ja. Alle norske universiteter og høyskoler som bruker WISEflow FLOWmulti eller digitale BYOD-eksamener i regnskap, finans, økonomi, matematikk eller organisasjon kan bruke Study-OS sin blinde eksamensmodus helt gratis.",
        ),
    ]
    wf_faq_html = "".join(
        f'        <details><summary data-i18n-en="{escape(q, quote=True)}" data-i18n-nb="{escape(wf_faqs_nb[idx_f][0], quote=True)}">{escape(q)}</summary>'
        f'<p data-i18n-en="{escape(a, quote=True)}" data-i18n-nb="{escape(wf_faqs_nb[idx_f][1], quote=True)}">{escape(a)}</p></details>\n'
        for idx_f, (q, a) in enumerate(wf_faqs)
    )
    wf_course_rows = "".join(
        f"""          <tr>
            <td><a href="./courses/{escape(str(c['courseId']), quote=True)}.html"><strong>{escape(_course_code_pair(str(c['courseId']), str(c.get('code') or '')))}</strong></a></td>
            <td>{escape(str(c.get('title') or ''))}</td>
            <td>{escape(str((c.get('examInfo') or {}).get('format') or 'Digital exam'))}</td>
            <td>{int(c.get('questionCount') or 0)} Qs</td>
          </tr>\n"""
        for c in catalog if c.get("courseId")
    )
    wf_json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Study-OS", "item": f"{base}/"},
                    {"@type": "ListItem", "position": 2, "name": "WISEflow Practice", "item": f"{base}/wiseflow-practice.html"},
                ],
            },
            {
                "@type": "WebPage",
                "@id": f"{base}/wiseflow-practice.html#webpage",
                "name": wf_title,
                "url": f"{base}/wiseflow-practice.html",
                "description": wf_desc,
                "image": f"{base}/og-image.png?v=3",
                "dateModified": today_iso,
                "inLanguage": ["en", "nb"],
                "about": ["WISEflow", "FLOWmulti", "BI Norwegian Business School", "Oslo exam preparation"],
                "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
                "publisher": _publisher_ld(base),
            },
            {
                "@type": "HowTo",
                "name": "How to avoid formatting errors on a WISEflow FLOWmulti digital exam",
                "totalTime": "PT5M",
                "step": [
                    {"@type": "HowToStep", "position": 1, "text": "Use a dot (.) as decimal separator in numeric boxes, never a Norwegian comma (,)."},
                    {"@type": "HowToStep", "position": 2, "text": "Enter negative cash outflows with a leading minus sign (e.g. -45000), never parentheses."},
                    {"@type": "HowToStep", "position": 3, "text": "Keep full intermediate decimal precision until the final entry to stay inside the ±2% tolerance band."},
                    {"@type": "HowToStep", "position": 4, "text": "Rehearse a full 180-minute blind timed paper in Study-OS Exams Hub before exam day."},
                ],
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                    for q, a in wf_faqs
                ],
            },
        ],
    }
    wf_acu_en = (
        f"Study-OS is a free, independent BI WISEflow & FLOWmulti exam simulator with {total_flowmulti} multi-box FLOWmulti worksheets "
        f"and {total_qs:,} practice questions across {len(catalog)} BI Oslo courses — enforcing dot-decimal (.) input, "
        f"leading minus outflows (-), ±2% tolerance, and blind 180-minute pacing (no login required)."
    )
    wf_acu_nb = (
        f"Study-OS er en gratis, uavhengig BI WISEflow- og FLOWmulti-eksamenssimulator med {total_flowmulti} flerfelt-oppgaver "
        f"og {total_qs_nb} øvingsoppgaver på tvers av {len(catalog)} BI Oslo-emner — med trening i desimalpunktum (.), "
        f"minustegn for utbetalinger (-), ±2 % toleranse og blind 180-minutters eksamensmodus (ingen innlogging)."
    )
    wf_lead_en = (
        "Practice for BI WISEflow exams with realistic 3-hour mock papers before exam day: master dot-decimal (.) formatting, "
        "negative cash outflows (-50), ±2% rounding tolerance, and exam pacing at BI Oslo, NHH, UiA, and OsloMet — 100% free with no login."
    )
    wf_lead_nb = (
        "Øv til BI WISEflow-eksamen med realistiske 3-timers prøveeksamener før eksamensdagen: lær reglene for desimalpunktum (.), "
        "negative kontantstrømmer (-50), avrundingsmargin (±2 %) og tidsstyring på BI Oslo, NHH, UiA og OsloMet — helt gratis uten innlogging."
    )
    wf_html = f"""<!doctype html>
<html lang="en" data-i18n-source="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{escape(wf_desc, quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="geo.region" content="NO-03">
  <meta name="geo.placename" content="Oslo, Norway">
  <link rel="canonical" href="{base}/wiseflow-practice.html">
  <link rel="alternate" type="text/markdown" href="{base}/wiseflow-practice.md" title="WISEflow Exam Simulator (Markdown)">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:locale" content="en_GB">
  <meta property="og:locale:alternate" content="nb_NO">
  <meta property="og:url" content="{base}/wiseflow-practice.html">
  <meta property="og:title" content="{escape(wf_title, quote=True)}">
  <meta property="og:description" content="{escape(wf_desc, quote=True)}">
  <meta property="og:image" content="{base}/og-image.png?v=3">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="WISEflow FLOWmulti and BYOD Exam Simulator on Study-OS">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(wf_title, quote=True)}">
  <meta name="twitter:description" content="{escape(wf_desc, quote=True)}">
  <meta name="twitter:image" content="{base}/og-image.png?v=3">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
{SEO_THEME_SCRIPT}
  <title>{escape(wf_title)}</title>
{SEO_ICON_LINKS}
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <script src="{escape(i18n_js_root, quote=True)}" defer></script>
  <script type="application/ld+json">{json.dumps(wf_json_ld, ensure_ascii=False)}</script>
</head>
<body>
  <a class="skip-link" href="#main-content" data-i18n-en="Skip to main content" data-i18n-nb="Hopp til hovedinnhold">Skip to main content</a>
  <div class="seo-shell">
    <header>
      <nav class="seo-nav" aria-label="Breadcrumb">
        <div class="seo-cta-row">
          <a href="./" class="ghost-btn" data-i18n-en="← Open Study-OS" data-i18n-nb="← Åpne Study-OS">← Open Study-OS</a>
          <a href="./bi-oslo.html" class="ghost-btn" data-i18n-en="BI Oslo Guide" data-i18n-nb="BI Oslo-guide">BI Oslo Guide</a>
          <a href="./gpa-calculator.html" class="ghost-btn" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
        </div>
        <div class="seo-nav-right">
          <span class="badge">WISEflow · FLOWmulti · Oslo</span>
          {lang_pill_html("en")}
        </div>
      </nav>
    </header>

    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero">
      <span class="eyebrow" data-i18n-en="BI WISEflow Practice · BI Oslo &amp; Norwegian Digital Exams" data-i18n-nb="BI WISEflow-øving · BI Oslo og norske digitale eksamener">BI WISEflow Practice · BI Oslo &amp; Norwegian Digital Exams</span>
      <h1 data-i18n-en="BI WISEflow Practice &amp; FLOWmulti Exam Simulator" data-i18n-nb="BI WISEflow-øving og FLOWmulti-eksamenssimulator">BI WISEflow Practice &amp; FLOWmulti Exam Simulator</h1>
      <div class="seo-acu">
        <strong data-i18n-en="Quick summary:" data-i18n-nb="Kort oppsummert:">Quick summary:</strong>
        <span data-i18n-en="{escape(wf_acu_en, quote=True)}" data-i18n-nb="{escape(wf_acu_nb, quote=True)}">Study-OS is a free, independent <strong>BI WISEflow &amp; FLOWmulti exam simulator</strong> with <strong>{total_flowmulti} multi-box FLOWmulti worksheets</strong> and <strong>{total_qs:,} practice questions</strong> across {len(catalog)} BI Oslo courses — enforcing dot-decimal (<code>.</code>) input, leading minus outflows (<code>-</code>), <code>±2%</code> tolerance, and blind 180-minute pacing (no login required).</span>
      </div>
      <p class="seo-lead" data-i18n-en="{escape(wf_lead_en, quote=True)}" data-i18n-nb="{escape(wf_lead_nb, quote=True)}">{escape(wf_lead_en)}</p>
      <div class="seo-cta-row">
        <a class="primary-btn btn-lg" href="./?view=exams" rel="nofollow" data-i18n-en="Launch WISEflow Exams Hub →" data-i18n-nb="Åpne WISEflow-eksamenshub →">Launch WISEflow Exams Hub →</a>
        <a class="ghost-btn btn-lg" href="./?import_exam=1" rel="nofollow" data-i18n-en="Practice Own Exam PDF →" data-i18n-nb="Øv på egen eksamens-PDF →">Practice Own Exam PDF →</a>
        <a class="ghost-btn btn-lg" href="./tidligere-eksamener.html" data-i18n-en="Past Exams" data-i18n-nb="Tidligere eksamener">Past Exams</a>
        <a class="ghost-btn btn-lg" href="./courses/acct-2527.html">EXC/BØK 3430 FLOWmulti</a>
      </div>
    </article>

    <section class="panel seo-card" style="margin-bottom:16px" id="wf-live-demo">
      <span class="eyebrow" data-i18n-en="Interactive Tryout · Zero Login Required" data-i18n-nb="Interaktiv prøvetest · Ingen innlogging">Interactive Tryout · Zero Login Required</span>
      <h2 data-i18n-en="Test BI WISEflow FLOWmulti Formatting Live (EXC / BØK 3430)" data-i18n-nb="Test BI WISEflow FLOWmulti-formatering live (EXC / BØK 3430)">Test BI WISEflow FLOWmulti Formatting Live (EXC / BØK 3430)</h2>
      <p>
        <strong>Mini-case:</strong> Nordic Tech AS buys a machine for <strong>NOK 200,000</strong> today (<code>t = 0</code>), generating <strong>NOK 120,000</strong> at <code>t = 1</code> and <strong>NOK 130,000</strong> at <code>t = 2</code> (discount rate <code>r = 10%</code>). Enter all three boxes using official WISEflow numeric rules (dot <code>.</code> decimal, leading <code>-</code> for cash outflows, <code>±2%</code> tolerance):
      </p>
      <div class="wf-demo-grid">
        <div class="wf-demo-field" data-wf-box="cf0">
          <label for="wf-in-cf0" data-i18n-en="1. Initial Cash Flow at t = 0 (NOK)" data-i18n-nb="1. Kontantstrøm ved t = 0 (NOK)">1. Initial Cash Flow at t = 0 (NOK)</label>
          <input id="wf-in-cf0" type="text" inputmode="text" placeholder="e.g. -200000" data-i18n-placeholder-en="e.g. -200000" data-i18n-placeholder-nb="f.eks. -200000" autocomplete="off">
          <span class="wf-demo-hint" id="wf-msg-cf0" data-i18n-en="Include sign for cash outflow" data-i18n-nb="Ta med fortegn for utbetaling">Include sign for cash outflow</span>
        </div>
        <div class="wf-demo-field" data-wf-box="pv">
          <label for="wf-in-pv" data-i18n-en="2. Present Value of Inflows (t = 1 &amp; t = 2)" data-i18n-nb="2. Nåverdi av innbetalinger (t = 1 og t = 2)">2. Present Value of Inflows (t = 1 &amp; t = 2)</label>
          <input id="wf-in-pv" type="text" inputmode="text" placeholder="e.g. 216528.93" data-i18n-placeholder-en="e.g. 216528.93" data-i18n-placeholder-nb="f.eks. 216528.93" autocomplete="off">
          <span class="wf-demo-hint" id="wf-msg-pv" data-i18n-en="Use dot (.) decimal, never comma" data-i18n-nb="Bruk punktum (.) som desimal, aldri komma">Use dot (.) decimal, never comma</span>
        </div>
        <div class="wf-demo-field" data-wf-box="npv">
          <label for="wf-in-npv" data-i18n-en="3. Net Present Value — NPV (NOK)" data-i18n-nb="3. Netto nåverdi — NPV (NOK)">3. Net Present Value — NPV (NOK)</label>
          <input id="wf-in-npv" type="text" inputmode="text" placeholder="e.g. 16528.93" data-i18n-placeholder-en="e.g. 16528.93" data-i18n-placeholder-nb="f.eks. 16528.93" autocomplete="off">
          <span class="wf-demo-hint" id="wf-msg-npv" data-i18n-en="±2% tolerance around exact NPV" data-i18n-nb="±2 % toleranse rundt eksakt NPV">±2% tolerance around exact NPV</span>
        </div>
      </div>
      <div class="seo-cta-row">
        <button type="button" class="primary-btn" id="wf-check-btn" data-i18n-en="Check FLOWmulti Answers" data-i18n-nb="Sjekk FLOWmulti-svar">Check FLOWmulti Answers</button>
        <button type="button" class="ghost-btn" id="wf-fill-btn" data-i18n-en="Show Worked Values" data-i18n-nb="Vis fasitverdier">Show Worked Values</button>
        <a class="ghost-btn" href="./?view=exams" rel="nofollow" data-i18n-en="Open All {total_flowmulti} FLOWmulti Worksheets →" data-i18n-nb="Åpne alle {total_flowmulti} FLOWmulti-oppgaver →">Open All {total_flowmulti} FLOWmulti Worksheets →</a>
      </div>
      <div class="gpa-result-banner" id="wf-demo-status" aria-live="polite" data-no-i18n>
        Try typing <code>200000</code> (missing minus) or <code>216528,93</code> (Norwegian comma) to see the exact WISEflow formatting pitfalls Study-OS catches.
      </div>
    </section>

    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n-en="Exam-day checklist · Avoid technical point loss" data-i18n-nb="Sjekkliste til eksamensdagen · Unngå teknisk poengtap">Exam-day checklist · Avoid technical point loss</span>
      <h2 data-i18n-en="WISEflow FLOWmulti Formatting Rules" data-i18n-nb="WISEflow FLOWmulti-formateringsregler">WISEflow FLOWmulti Formatting Rules</h2>
      <div class="seo-table-wrap">
        <table class="seo-table">
          <thead>
            <tr>
              <th data-i18n-en="Rule" data-i18n-nb="Regel">Rule</th>
              <th data-i18n-en="Correct Input" data-i18n-nb="Riktig format">Correct Input</th>
              <th data-i18n-en="Common Mistake to Avoid" data-i18n-nb="Vanlig feil å unngå">Common Mistake to Avoid</th>
            </tr>
          </thead>
          <tbody>
            <tr><td><strong>Decimal separator</strong></td><td><code>12.50</code> (dot)</td><td>Comma <code>12,50</code> (misparsed in numeric boxes)</td></tr>
            <tr><td><strong>Negative values / cash outflows</strong></td><td><code>-45000</code> (leading minus)</td><td>Parentheses <code>(45000)</code> or omitting the minus sign</td></tr>
            <tr><td><strong>Rounding tolerance</strong></td><td>Keep unrounded intermediates (<code>±2%</code>)</td><td>Rounding intermediate ratios to 1 decimal too early</td></tr>
            <tr><td><strong>180-minute pacing</strong></td><td>~1 min per point on 180-pt BI papers</td><td>Spending 45+ minutes stuck on Part 1 before Part 3 cases</td></tr>
            <tr><td><strong>FLOWlock / Device Monitor</strong></td><td>Test official WISEflow Demoflow ≥30 min early</td><td>Launching Lockdown Browser 2 minutes before start</td></tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n-en="Course-by-course simulation" data-i18n-nb="Simulering emne for emne">Course-by-course simulation</span>
      <h2 data-i18n-en="BI Oslo Digital Exam Formats on Study-OS" data-i18n-nb="Digitale BI Oslo-eksamensformer på Study-OS">BI Oslo Digital Exam Formats on Study-OS</h2>
      <div class="seo-table-wrap">
        <table class="seo-table">
          <thead>
            <tr>
              <th data-i18n-en="Course Code" data-i18n-nb="Emnekode">Course Code</th>
              <th data-i18n-en="Subject" data-i18n-nb="Emne">Subject</th>
              <th data-i18n-en="Exam Format" data-i18n-nb="Eksamensform">Exam Format</th>
              <th data-i18n-en="Bank Size" data-i18n-nb="Oppgavebank">Bank Size</th>
            </tr>
          </thead>
          <tbody>
{wf_course_rows}          </tbody>
        </table>
      </div>
    </section>

    <section class="panel seo-card" style="margin-bottom:16px">
      <span class="eyebrow" data-i18n-en="Built for BI WISEflow rules" data-i18n-nb="Bygget for BI sine WISEflow-regler">Built for BI WISEflow rules</span>
      <h2 data-i18n-en="What Study-OS trains before exam day" data-i18n-nb="Hva du trener på i Study-OS før eksamensdagen">What Study-OS trains before exam day</h2>
      <ul class="seo-topics">
        <li data-i18n-en="Multi-box FLOWmulti grading (EXC / BØK 3430): Trains dot-decimal input (. never comma), leading minus signs for outflows, and ±2% tolerance checks across multi-section accounting and finance exercises." data-i18n-nb="Flerfelt FLOWmulti-retting (EXC / BØK 3430): Trener desimalpunktum (. aldri komma), minustegn for utbetalinger og ±2 % toleransesjekk i regnskap og finans."><strong>Multi-box FLOWmulti grading (EXC / BØK 3430):</strong> Trains dot-decimal input (<code>.</code> never comma), leading minus signs for outflows, and ±2% tolerance checks across multi-section accounting and finance exercises.</li>
        <li data-i18n-en="Timed 180-minute exam clock: Full paper countdown paired with per-question pace telemetry so you never run out of time on Part 3 analytical cases." data-i18n-nb="Tidsstyrt 180-minutters eksamensklokke: Full nedtelling koblet til fartsindikator per oppgave slik at du ikke går tom for tid på del 3."><strong>Timed 180-minute exam clock:</strong> Full paper countdown paired with per-question pace telemetry so you never run out of time on Part 3 analytical cases.</li>
        <li data-i18n-en="No-hint blind exam mode: Hides solutions and hints until you click Submit Paper, then produces a full error breakdown by topic and cognitive tier." data-i18n-nb="Blind eksamensmodus uten hint: Skjuler fasit og hint til du leverer besvarelsen, og gir deretter full feilanalyse per tema."><strong>No-hint blind exam mode:</strong> Hides solutions and hints until you click <em>Submit Paper</em>, then produces a full error breakdown by topic and cognitive tier.</li>
        <li data-i18n-en="Live Oslo exam countdowns: Track exact days, hours, minutes, and seconds remaining to every upcoming BI Oslo exam date." data-i18n-nb="Nedtelling i Oslo-tid: Se nøyaktig dager, timer, minutter og sekunder til hver kommende BI Oslo-eksamen."><strong>Live Oslo exam countdowns:</strong> Track exact days, hours, minutes, and seconds remaining to every upcoming BI Oslo exam date.</li>
      </ul>
    </section>

    <section style="margin-bottom:16px">
      <h2 style="margin:0 0 6px" data-i18n-en="WISEflow Exam Prep FAQ" data-i18n-nb="Ofte stilte spørsmål om WISEflow-øving">WISEflow Exam Prep FAQ</h2>
      <div class="seo-faq">
{wf_faq_html}      </div>
    </section>
    </main>

    <footer class="seo-foot">
      <span data-i18n-en="Study-OS · Independent student project in Oslo, Norway." data-i18n-nb="Study-OS · Uavhengig studentprosjekt i Oslo, Norge.">Study-OS · Independent student project in Oslo, Norway.</span>
      <nav aria-label="Footer links">
        <a href="./">App</a>
        <a href="./bi-oslo.html">BI Oslo</a>
        <a href="./welcome.html" data-i18n-en="Tour" data-i18n-nb="Omvisning">Tour</a>
        <a href="./universities.html" data-i18n-en="Universities" data-i18n-nb="Universiteter">Universities</a>
        <a href="./norsk.html" lang="nb">Norsk</a>
        <a href="./gpa-calculator.html" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
        <a href="./emnebase.html?mode=intl&amp;partner=BI%20Oslo" data-i18n-en="BI Exchange EV" data-i18n-nb="BI Utveksling EV">BI Exchange EV</a>
        <a href="./exchange-gpa-converter.html" data-i18n-en="Exchange GPA" data-i18n-nb="Utveksling GPA">Exchange GPA</a>
        <a href="./python-sandbox.html" data-i18n-en="Python Sandbox" data-i18n-nb="Python-øving">Python Sandbox</a>
        <a href="./grades/index.html" data-i18n-en="Global Grades" data-i18n-nb="Globale karakterer">Global Grades</a>
        <a href="./bi-canvas-timeedit-sync.html">Canvas Sync</a>
        <a href="./notes.html" data-i18n-en="Notes" data-i18n-nb="Notater">Notes</a>
        <a href="./compare.html" data-i18n-en="Compare" data-i18n-nb="Sammenlign">Compare</a>
        <a href="./privacy.html" data-i18n-en="Privacy" data-i18n-nb="Personvern">Privacy</a>
        <a href="./terms.html" data-i18n-en="Terms" data-i18n-nb="Vilkår">Terms</a>
      </nav>
    </footer>
  </div>
  <script>
    (function () {{
      var SPEC = [
        {{ key: 'cf0', target: -200000, tol: 0.001, requireNeg: true }},
        {{ key: 'pv', target: 216528.93, tol: 0.02, requireNeg: false }},
        {{ key: 'npv', target: 16528.93, tol: 0.02, requireNeg: false }}
      ];
      function checkAll() {{
        var passed = 0;
        SPEC.forEach(function (item) {{
          var wrap = document.querySelector('[data-wf-box="' + item.key + '"]');
          var inp = document.getElementById('wf-in-' + item.key);
          var msg = document.getElementById('wf-msg-' + item.key);
          var raw = String(inp.value || '').trim();
          wrap.classList.remove('ok', 'bad');
          if (!raw) {{
            wrap.classList.add('bad');
            msg.textContent = 'Enter a numeric value first.';
            return;
          }}
          if (raw.indexOf(',') !== -1) {{
            wrap.classList.add('bad');
            msg.textContent = 'Comma detected — WISEflow numeric boxes require dot (.) decimals and no thousand commas.';
            return;
          }}
          if (/^\\(.*\\)$/.test(raw)) {{
            wrap.classList.add('bad');
            msg.textContent = 'Parentheses detected — use a leading minus sign (e.g. -200000) on WISEflow.';
            return;
          }}
          var cleaned = raw.replace(/\\s+/g, '');
          var num = Number(cleaned);
          if (!Number.isFinite(num)) {{
            wrap.classList.add('bad');
            msg.textContent = 'Enter digits only (no NOK text or currency symbols).';
            return;
          }}
          if (item.requireNeg && num > 0 && Math.abs(num - Math.abs(item.target)) <= Math.abs(item.target) * 0.02) {{
            wrap.classList.add('bad');
            msg.textContent = 'Missing minus sign! Cash outflows at t = 0 must be negative (-200000).';
            return;
          }}
          var diff = Math.abs(num - item.target);
          var allowed = Math.abs(item.target) * item.tol;
          if (diff <= allowed) {{
            wrap.classList.add('ok');
            msg.textContent = '✓ Accepted inside WISEflow ±2% band (exact: ' + item.target + ').';
            passed++;
          }} else {{
            wrap.classList.add('bad');
            msg.textContent = 'Outside ±2% tolerance — check discounting (120000/1.1 + 130000/1.1²).';
          }}
        }});
        var status = document.getElementById('wf-demo-status');
        if (passed === SPEC.length) {{
          status.innerHTML = '<strong>3/3 passed!</strong> Ready for full 3-hour papers? Open the <a href="./?view=exams" rel="nofollow">WISEflow Exams Hub →</a>';
        }} else {{
          status.textContent = passed + '/3 boxes accepted — fix the highlighted WISEflow rule(s) above and check again.';
        }}
      }}
      document.getElementById('wf-check-btn')?.addEventListener('click', checkAll);
      document.getElementById('wf-fill-btn')?.addEventListener('click', function () {{
        document.getElementById('wf-in-cf0').value = '-200000';
        document.getElementById('wf-in-pv').value = '216528.93';
        document.getElementById('wf-in-npv').value = '16528.93';
        checkAll();
      }});
    }})();
  </script>
</body>
</html>
"""
    (out_dir / "wiseflow-practice.html").write_text(wf_html, encoding="utf-8")
    sitemap_urls.append((f"{base}/wiseflow-practice.html", "0.85", "monthly"))

    # 5. Multi-School Canvas, TimeEdit/TP & Ed Discussion Sync landing page (`/bi-canvas-timeedit-sync.html`)
    sync_title = "BI Canvas, TimeEdit & TP 1-Click Sync | Study-OS"
    sync_desc = (
        f"Sync BI Canvas (bi.instructure.com), TimeEdit, TP & UiA/NTNU/UiO/NHH/UiB Canvas courses, "
        f"deadlines & timetables in 1 click — free, no password."
    )
    sync_faqs = [
        (
            f"Which universities work with Study-OS Sync v{ext_version}?",
            "Study-OS Sync works out of the box with BI Oslo (canvas.bi.no), UiA (uia.instructure.com & tp.educloud.no/uia), NTNU, UiO (canvas.uio.no & tp.uio.no), NHH, UiB (mitt.uib.no), OsloMet, UiS, UiT, USN, NMBU, HVL, Kristiania, and any university worldwide running Instructure Canvas (*.instructure.com).",
        ),
        (
            "Does Study-OS Sync need my school password or Feide credentials?",
            "Never. It runs locally inside your already signed-in Canvas, TimeEdit, TP, or Ed browser tab using same-origin browser requests and only transmits course codes, module titles, and private deadlines to your paired Study-OS account.",
        ),
        (
            "Does it support both TimeEdit and Norwegian TP (tp.educloud.no)?",
            "Yes. Study-OS Sync auto-detects both cloud.timeedit.net (BI, NHH, etc.) and tp.educloud.no / tp.uio.no (UiA, NTNU, UiO, UiB, OsloMet) and imports your lectures directly into your circadian study schedule.",
        ),
    ]
    sync_json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Study-OS", "item": f"{base}/"},
                    {"@type": "ListItem", "position": 2, "name": "Canvas & Timetable Sync", "item": f"{base}/bi-canvas-timeedit-sync.html"},
                ],
            },
            {
                "@type": "WebPage",
                "@id": f"{base}/bi-canvas-timeedit-sync.html#webpage",
                "url": f"{base}/bi-canvas-timeedit-sync.html",
                "name": sync_title,
                "description": sync_desc,
                "image": f"{base}/og-image.png?v=3",
                "dateModified": today_iso,
                "inLanguage": ["en", "nb"],
                "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
                "publisher": _publisher_ld(base),
            },
            {
                "@type": "SoftwareApplication",
                "name": "Study-OS Sync",
                "applicationCategory": "BrowserApplication",
                "operatingSystem": "Chrome, Brave, Edge, Vivaldi",
                "url": f"{base}/bi-canvas-timeedit-sync.html",
                "installUrl": CHROME_WEB_STORE_URL,
                "softwareVersion": ext_version,
                "isAccessibleForFree": True,
                "offers": {"@type": "Offer", "price": "0", "priceCurrency": "NOK"},
                "description": sync_desc,
            },
            {
                "@type": "HowTo",
                "name": "How to sync Canvas LMS, TimeEdit or TP, and Ed Discussion to Study-OS",
                "totalTime": "PT1M",
                "step": [
                    {"@type": "HowToStep", "position": 1, "text": f"Install Study-OS Sync v{ext_version} in Chrome, Brave, Edge, or Vivaldi."},
                    {"@type": "HowToStep", "position": 2, "text": "Sign in at studyos.no and connect the extension under Sync Canvas."},
                    {"@type": "HowToStep", "position": 3, "text": "Open your signed-in Canvas (e.g. canvas.bi.no, uia.instructure.com, mitt.uib.no, or any *.instructure.com) and TimeEdit/TP tab, then click Sync once."},
                    {"@type": "HowToStep", "position": 4, "text": "Drop any personal lecture PDFs or textbooks (up to 260 MB locally) to unlock instant inline side-by-side PDF viewing."},
                ],
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                    for q, a in sync_faqs
                ],
            },
        ],
    }
    sync_faqs_nb = [
        (
            f"Hvilke universiteter fungerer med Study-OS Sync v{ext_version}?",
            "Study-OS Sync fungerer rett ut av boksen med BI Oslo (canvas.bi.no), UiA (uia.instructure.com & tp.educloud.no/uia), NTNU, UiO (canvas.uio.no & tp.uio.no), NHH, UiB (mitt.uib.no), OsloMet, UiS, UiT, USN, NMBU, HVL, Kristiania og alle universiteter i verden som bruker Instructure Canvas (*.instructure.com).",
        ),
        (
            "Trenger Study-OS Sync skolepassordet mitt eller Feide-innlogging?",
            "Aldri. Utvidelsen kjører lokalt i din allerede innloggede Canvas-, TimeEdit-, TP- eller Ed-fane med vanlige same-origin kall og sender bare emnekoder, modultitler og private frister til din egen Study-OS-konto.",
        ),
        (
            "Støtter den både TimeEdit og norsk TP (tp.educloud.no)?",
            "Ja. Study-OS Sync gjenkjenner automatisk både cloud.timeedit.net (BI, NHH m.fl.) og tp.educloud.no / tp.uio.no (UiA, NTNU, UiO, UiB, OsloMet) og legger forelesningene rett inn i studieplanen din.",
        ),
    ]
    sync_desc_nb = (
        "Synkroniser aktive emner og frister fra Canvas (BI Oslo, UiA, NHH, UiO, NTNU, OsloMet, UiB, UiS, UiT, USN, NMBU, HVL og Kristiania), "
        "timeplanen din fra TimeEdit / TP og tråder fra Ed Discussion automatisk eller med 1 klikk — helt uten skolepassord."
    )
    sync_faq_html = "".join(
        f'        <details><summary data-i18n-en="{escape(q, quote=True)}" data-i18n-nb="{escape(sync_faqs_nb[idx_f][0], quote=True)}">{escape(q)}</summary>'
        f'<p data-i18n-en="{escape(a, quote=True)}" data-i18n-nb="{escape(sync_faqs_nb[idx_f][1], quote=True)}">{escape(a)}</p></details>\n'
        for idx_f, (q, a) in enumerate(sync_faqs)
    )
    sync_html = f"""<!doctype html>
<html lang="en" data-i18n-source="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{escape(sync_desc, quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="geo.region" content="NO-03">
  <meta name="geo.placename" content="Oslo, Norway">
  <link rel="canonical" href="{base}/bi-canvas-timeedit-sync.html">
  <link rel="alternate" type="text/markdown" href="{base}/bi-canvas-timeedit-sync.md" title="Canvas & Timetable Sync (Markdown)">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:locale" content="en_GB">
  <meta property="og:locale:alternate" content="nb_NO">
  <meta property="og:url" content="{base}/bi-canvas-timeedit-sync.html">
  <meta property="og:title" content="{escape(sync_title, quote=True)}">
  <meta property="og:description" content="{escape(sync_desc, quote=True)}">
  <meta property="og:image" content="{base}/og-image.png?v=3">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Study-OS Sync 1-Click Canvas, TimeEdit and TP Extension">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(sync_title, quote=True)}">
  <meta name="twitter:description" content="{escape(sync_desc, quote=True)}">
  <meta name="twitter:image" content="{base}/og-image.png?v=3">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
{SEO_THEME_SCRIPT}
  <title>{escape(sync_title)}</title>
{SEO_ICON_LINKS}
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <link rel="stylesheet" href="{escape(seo_demos_css_root, quote=True)}">
  <script src="{escape(i18n_js_root, quote=True)}" defer></script>
  <script type="application/ld+json">{json.dumps(sync_json_ld, ensure_ascii=False)}</script>
</head>
<body>
  <a class="skip-link" href="#main-content" data-i18n-en="Skip to main content" data-i18n-nb="Hopp til hovedinnhold">Skip to main content</a>
  <div class="seo-shell">
    <header>
      <nav class="seo-nav" aria-label="Breadcrumb">
        <div class="seo-cta-row">
          <a href="./" class="ghost-btn" data-i18n-en="← Open Study-OS" data-i18n-nb="← Åpne Study-OS">← Open Study-OS</a>
          <a href="./universities.html" class="ghost-btn" data-i18n-en="Universities" data-i18n-nb="Universiteter">Universities</a>
          <a href="./bi-oslo.html" class="ghost-btn" data-i18n-en="BI Oslo Guide" data-i18n-nb="BI Oslo-guide">BI Oslo Guide</a>
        </div>
        <div class="seo-nav-right">
          <span class="badge">Chrome Extension · v{escape(ext_version)} · Multi-School Auto-Sync + MV3</span>
          {lang_pill_html("en")}
        </div>
      </nav>
    </header>

    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero">
        <span class="eyebrow">Canvas LMS (BI · UiA · NHH · UiO · NTNU · UiB) · TimeEdit / TP · Ed</span>
        <h1 data-i18n-en="1-Click &amp; Auto Canvas, TimeEdit/TP &amp; Ed Sync" data-i18n-nb="1-klikks og automatisk Canvas-, TimeEdit/TP- og Ed-synk">1-Click &amp; Auto Canvas, TimeEdit/TP &amp; Ed Sync</h1>
        <p class="seo-lead" data-i18n-en="{escape(sync_desc, quote=True)}" data-i18n-nb="{escape(sync_desc_nb, quote=True)}">{escape(sync_desc)}</p>
        <div class="seo-cta-row">
          <a class="primary-btn btn-lg" href="./" data-i18n-en="Open Study-OS → Sync Canvas" data-i18n-nb="Åpne Study-OS → Synk Canvas">Open Study-OS → Sync Canvas</a>
          <a class="ghost-btn btn-lg" href="{CHROME_WEB_STORE_URL}" target="_blank" rel="noopener" data-i18n-en="Add Chrome extension" data-i18n-nb="Legg til Chrome-utvidelse">Add Chrome extension</a>
          <a class="ghost-btn btn-lg" href="./?view=schedule" rel="nofollow" data-i18n-en="Schedule Studio" data-i18n-nb="Timeplanstudio">Schedule Studio</a>
        </div>
      </article>

      <section class="bi-demo-card" style="margin-bottom:16px">
        <div class="row-between" style="margin-bottom:8px;gap:8px;flex-wrap:wrap">
          <div style="display:flex;align-items:center;gap:7px">
            <span class="badge live" data-i18n-en="10s Walkthrough · v{escape(ext_version, quote=True)}" data-i18n-nb="10s gjennomgang · v{escape(ext_version, quote=True)}">10s Walkthrough · v{escape(ext_version)}</span>
            <strong style="font-size:13.5px" data-i18n-en="Watch how 1-Click Canvas, WISEflow &amp; TimeEdit Auto-Sync works" data-i18n-nb="Se hvordan 1-klikks Canvas-, WISEflow- og TimeEdit-synk fungerer">Watch how 1-Click Canvas, WISEflow &amp; TimeEdit Auto-Sync works</strong>
          </div>
          <button type="button" class="bi-demo-pause" data-demo-pause=".bi-demo-viewport">Pause</button>
        </div>
        <div class="bi-demo-viewport" role="region" aria-label="Animated walkthrough of 1-click and auto Canvas, WISEflow, TimeEdit and Ed sync">
          <div class="bi-demo-camera">
            <div class="bi-demo-browser">
              <div class="bi-demo-chrome">
                <span class="bi-demo-dots"><i></i><i></i><i></i></span>
                <div class="bi-demo-tab active">studyos.no</div>
                <div class="bi-demo-tab">● canvas.bi.no</div>
                <div class="bi-demo-tab">● wiseflow.net</div>
                <div class="bi-demo-tab">● timeedit.net</div>
              </div>
              <div class="bi-demo-canvas">
                <div class="bi-demo-left">
                  <div class="bi-demo-eyebrow">Study-OS · Sync v{escape(ext_version)}</div>
                  <div class="bi-demo-h">Connect Study-OS Sync</div>
                  <div class="bi-demo-code-btn">Connect extension</div>
                  <div class="bi-demo-code-pill">Connected ✓</div>
                </div>
                <div class="bi-demo-popup">
                  <div class="bi-demo-phead">
                    <img class="bi-demo-picon" src="./pwa/icon-48-v2.png" width="16" height="16" alt="" loading="lazy" decoding="async">
                    <b>Study-OS Sync v{escape(ext_version)}</b>
                    <span class="bi-demo-ppill">4 tabs ready</span>
                  </div>
                  <div class="bi-demo-pchips">
                    <span>Canvas<i>● Ready</i></span>
                    <span>WISEflow<i>● Auto</i></span>
                    <span>TimeEdit<i>● Ready</i></span>
                  </div>
                  <div class="bi-demo-pbtn">Sync all open school tabs</div>
                  <div class="bi-demo-presults">
                    <div class="bi-demo-res r1">✓ Canvas: 5 courses, 18 deadlines</div>
                    <div class="bi-demo-res r2">✓ WISEflow/Inspera: Exam details pulled</div>
                    <div class="bi-demo-res r3">✓ TimeEdit/TP: 42 classes · Auto-sync ON</div>
                  </div>
                </div>
              </div>
            </div>
            <div class="bi-demo-cursor" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="#ffffff" stroke="#0f172a" stroke-width="1.8" stroke-linejoin="round">
                <path d="M5 3l14 9-6.5 1.4L9 20z"></path>
              </svg>
              <span class="bi-demo-ripple"></span>
            </div>
          </div>
          <div class="bi-demo-caption">
            <span class="bi-demo-cap c1">1. Click <b>Connect extension</b> on studyos.no</span>
            <span class="bi-demo-cap c2">2. Open Canvas, <b>WISEflow/Inspera</b> or TimeEdit &amp; click Sync</span>
            <span class="bi-demo-cap c3">3. <b>Courses, exams &amp; timetables</b> stay synced automatically ✓</span>
          </div>
          <div class="bi-demo-progress"><i></i></div>
        </div>
      </section>

      <section class="panel seo-card" style="margin-bottom:16px">
        <span class="eyebrow" data-i18n-en="How it works in 30 seconds" data-i18n-nb="Slik fungerer det på 30 sekunder">How it works in 30 seconds</span>
        <h2 data-i18n-en="Zero OAuth, zero passwords, zero cookie copying" data-i18n-nb="Ingen OAuth, ingen passord, ingen kopiering av cookies">Zero OAuth, zero passwords, zero cookie copying</h2>
        <ul class="seo-topics">
          <li data-i18n-en="1. Connect your account. Sign in at studyos.no and open Sync Canvas. Choose Connect extension or Use a pairing code for older versions." data-i18n-nb="1. Koble til kontoen din. Logg inn på studyos.no og åpne Synk Canvas. Velg Koble til utvidelse eller bruk paringskode for eldre versjoner."><strong>1. Connect your account.</strong> Sign in at <code>studyos.no</code> and open <strong>Sync Canvas</strong>. Choose <strong>Connect extension</strong> or <strong>Use a pairing code</strong> for older versions.</li>
          <li data-i18n-en="2. Keep your school tabs open: Leave your signed-in Canvas tab (canvas.bi.no, uia.instructure.com, mitt.uib.no, *.instructure.com), cloud.timeedit.net / tp.educloud.no, or edstem.org open in Chrome, Brave, Edge, or Vivaldi." data-i18n-nb="2. Hold skolefanene åpne: La din innloggede Canvas-fane (canvas.bi.no, uia.instructure.com, mitt.uib.no, *.instructure.com), cloud.timeedit.net / tp.educloud.no eller edstem.org stå åpen i Chrome, Brave, Edge eller Vivaldi."><strong>2. Keep your school tabs open:</strong> Leave your signed-in Canvas tab (<code>canvas.bi.no</code>, <code>uia.instructure.com</code>, <code>mitt.uib.no</code>, <code>*.instructure.com</code>), <code>cloud.timeedit.net</code> / <code>tp.educloud.no</code>, or <code>edstem.org</code> open in Chrome, Brave, Edge, or Vivaldi.</li>
          <li data-i18n-en="3. Click Sync once: Pulls active courses, module outlines, assignment due dates, and TimeEdit/TP class lectures into your private Study-OS schedule and course list." data-i18n-nb="3. Klikk Sync én gang: Henter aktive emner, moduloversikter, innleveringsfrister og TimeEdit/TP-forelesninger rett inn i din private Study-OS-timeplan."><strong>3. Click Sync once:</strong> Pulls active courses, module outlines, assignment due dates, and TimeEdit/TP class lectures into your private Study-OS schedule and course list.</li>
          <li data-i18n-en="4. Attach your own PDFs: Drop personal curriculum PDFs, lecture slides, or full textbooks (up to 260 MB locally) for instant inline split-screen PDF viewing with built-in search." data-i18n-nb="4. Legg til egne PDF-er: Slipp egne forelesningsslides eller hele pensumbøker (opptil 260 MB lokalt) for lynrask side-ved-side PDF-lesing med innebygd søk."><strong>4. Attach your own PDFs:</strong> Drop personal curriculum PDFs, lecture slides, or full textbooks (up to 260 MB locally) for instant inline split-screen PDF viewing with built-in search.</li>
        </ul>
        <div class="seo-cta-row" style="margin-top:12px">
          <a class="ghost-btn" href="./universities.html" data-i18n-en="All Universities" data-i18n-nb="Alle universiteter">All Universities</a>
          <a class="ghost-btn" href="./uni/uia.html" data-i18n-en="UiA Guide" data-i18n-nb="UiA-guide">UiA Guide</a>
          <a class="ghost-btn" href="./uni/ntnu.html" data-i18n-en="NTNU Guide" data-i18n-nb="NTNU-guide">NTNU Guide</a>
          <a class="ghost-btn" href="./uni/uio.html" data-i18n-en="UiO Guide" data-i18n-nb="UiO-guide">UiO Guide</a>
          <a class="ghost-btn" href="./uni/nhh.html" data-i18n-en="NHH Guide" data-i18n-nb="NHH-guide">NHH Guide</a>
          <a class="ghost-btn" href="./uni/uib.html" data-i18n-en="UiB Guide" data-i18n-nb="UiB-guide">UiB Guide</a>
          <a class="ghost-btn" href="./uni/oslomet.html" data-i18n-en="OsloMet Guide" data-i18n-nb="OsloMet-guide">OsloMet Guide</a>
          <a class="ghost-btn" href="./uni/canvas-lms.html" data-i18n-en="Any Canvas School" data-i18n-nb="Alle Canvas-skoler">Any Canvas School</a>
        </div>
      </section>

      <section style="margin-bottom:16px">
        <h2 style="margin:0 0 6px" data-i18n-en="Sync FAQ" data-i18n-nb="Ofte stilte spørsmål om synk">Sync FAQ</h2>
        <div class="seo-faq">
{sync_faq_html}        </div>
      </section>
    </main>

    <footer class="seo-foot">
      <span data-i18n-en="Study-OS · Independent open-source student project in Norway." data-i18n-nb="Study-OS · Uavhengig åpen kildekode-prosjekt i Norge.">Study-OS · Independent open-source student project in Norway.</span>
      <nav aria-label="Footer links">
        <a href="./">App</a>
        <a href="./universities.html" data-i18n-en="Universities" data-i18n-nb="Universiteter">Universities</a>
        <a href="./gpa-calculator.html" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
        <a href="./emnebase.html?mode=intl&amp;partner=BI%20Oslo" data-i18n-en="BI Exchange EV" data-i18n-nb="BI Utveksling EV">BI Exchange EV</a>
        <a href="./exchange-gpa-converter.html" data-i18n-en="Exchange GPA" data-i18n-nb="Utveksling GPA">Exchange GPA</a>
        <a href="./python-sandbox.html" data-i18n-en="Python Sandbox" data-i18n-nb="Python-øving">Python Sandbox</a>
        <a href="./grades/index.html" data-i18n-en="Global Grades" data-i18n-nb="Globale karakterer">Global Grades</a>
        <a href="./compare.html" data-i18n-en="Compare" data-i18n-nb="Sammenlign">Compare</a>
        <a href="./bi-oslo.html">BI Oslo</a>
        <a href="./norsk.html" lang="nb">Norsk</a>
        <a href="./wiseflow-practice.html">WISEflow</a>
        <a href="./notes.html" data-i18n-en="Notes" data-i18n-nb="Notater">Notes</a>
        <a href="./privacy.html" data-i18n-en="Privacy" data-i18n-nb="Personvern">Privacy</a>
        <a href="./terms.html" data-i18n-en="Terms" data-i18n-nb="Vilkår">Terms</a>
      </nav>
    </footer>
  </div>
</body>
</html>
"""
    (out_dir / "bi-canvas-timeedit-sync.html").write_text(sync_html, encoding="utf-8")
    sitemap_urls.append((f"{base}/bi-canvas-timeedit-sync.html", "0.85", "monthly"))

    # 6. Static Course Notes & Reference Sheets Directory (`/notes.html`)
    notes_title = "BI Oslo Course Notes & Formula Sheets | Study-OS"
    notes_desc = (
        f"Browse {len(references)} free BI Oslo KaTeX formula sheets & course notes for EXC 3420, EXC 3430, "
        f"EXC 3460, EBA 3400 Python & EBA 1181 Mathematics on Study-OS."
    )
    ref_cards_parts: list[str] = []
    ref_itemlist_elements: list[dict[str, Any]] = []
    for ref_idx, ref in enumerate(references):
        rfile = str(ref.get("file") or "")
        rtitle = str(ref.get("title") or rfile)
        rsub = str(ref.get("subtitle") or ref.get("semester") or "Reference Sheet")
        r_cid = str(ref.get("courseId") or "").strip()
        toc_items: list[str] = []
        rjson = static_refs_dir / f"{ref_slug(rfile)}.json"
        if rjson.is_file():
            try:
                rdata = json.loads(rjson.read_text(encoding="utf-8"))
                for h in (rdata.get("toc") or []):
                    htext = str(h.get("text") or h.get("title") or "").strip() if isinstance(h, dict) else str(h).strip()
                    htext = re.sub(r"[$*`]", "", htext).strip()
                    if htext and len(htext) >= 3:
                        toc_items.append(htext)
            except Exception:
                pass
        shown_toc = toc_items[:12]
        toc_html = (
            '<ul class="seo-topics">'
            + "".join(f"<li>{escape(h)}</li>" for h in shown_toc)
            + "</ul>"
            if shown_toc else ""
        )
        # Deduplicate companion entries by file path
        seen_comp: set[str] = set()
        comp_labels: list[str] = []
        for comp in (ref.get("companions") or []):
            c_file = str(comp.get("file") or "").strip()
            c_lbl = str(comp.get("label") or "").strip()
            if c_file and c_file not in seen_comp and c_lbl:
                seen_comp.add(c_file)
                comp_labels.append(c_lbl)
        comp_meta = f' · Includes: {", ".join(comp_labels)}' if comp_labels else ""
        note_qs = quote(rfile, safe="")
        course_btn = (
            f'<a class="ghost-btn" href="./courses/{escape(r_cid, quote=True)}.html" data-i18n-en="Course guide" data-i18n-nb="Emneguide">Course guide</a>'
            if r_cid else ""
        )
        ref_itemlist_elements.append({
            "@type": "ListItem",
            "position": ref_idx + 1,
            "name": rtitle,
            "url": f"{base}/courses/{r_cid}.html" if r_cid else f"{base}/notes.html",
        })
        ref_cards_parts.append(
            f"""    <section class="panel seo-card" style="margin-bottom:14px">
      <div class="seo-nav" style="margin-bottom:4px">
        <div>
          <span class="eyebrow">{escape(rsub)}{escape(comp_meta)}</span>
          <h2 style="margin:2px 0 0">{escape(rtitle)}</h2>
        </div>
        <div class="seo-cta-row">
          {course_btn}
          <a class="primary-btn" href="./?view=references&amp;note={note_qs}" rel="nofollow" data-i18n-en="Open notes →" data-i18n-nb="Åpne notater →">Open notes →</a>
        </div>
      </div>
      {toc_html}
    </section>\n"""
        )
    notes_json_ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Study-OS", "item": f"{base}/"},
                    {"@type": "ListItem", "position": 2, "name": "Course Notes", "item": f"{base}/notes.html"},
                ],
            },
            {
                "@type": "CollectionPage",
                "@id": f"{base}/notes.html#webpage",
                "name": notes_title,
                "url": f"{base}/notes.html",
                "description": notes_desc,
                "image": f"{base}/og-image.png?v=3",
                "dateModified": today_iso,
                "inLanguage": ["en", "nb"],
                "isPartOf": {"@type": "WebSite", "name": "Study-OS", "url": f"{base}/"},
                "publisher": _publisher_ld(base),
            },
            {
                "@type": "ItemList",
                "name": "Study-OS BI Oslo Course Reference Sheets",
                "itemListElement": ref_itemlist_elements,
            },
        ],
    }
    notes_desc_nb = (
        f"Utforsk {len(references)} gratis KaTeX-formelark og kursnotater for BI Oslo i EXC 3420, EXC 3430, "
        f"EXC 3460, EBA 3400 Python og EBA 1181 Matematikk på Study-OS."
    )
    notes_html = f"""<!doctype html>
<html lang="en" data-i18n-source="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="{escape(notes_desc, quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="geo.region" content="NO-03">
  <meta name="geo.placename" content="Oslo, Norway">
  <link rel="canonical" href="{base}/notes.html">
  <link rel="alternate" type="text/markdown" href="{base}/notes.md" title="Course Notes & Reference Hub (Markdown)">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Study-OS">
  <meta property="og:locale" content="en_GB">
  <meta property="og:locale:alternate" content="nb_NO">
  <meta property="og:url" content="{base}/notes.html">
  <meta property="og:title" content="{escape(notes_title, quote=True)}">
  <meta property="og:description" content="{escape(notes_desc, quote=True)}">
  <meta property="og:image" content="{base}/og-image.png?v=3">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Study-OS BI Oslo Course Notes, Formula Sheets and Reference Hub">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{escape(notes_title, quote=True)}">
  <meta name="twitter:description" content="{escape(notes_desc, quote=True)}">
  <meta name="twitter:image" content="{base}/og-image.png?v=3">
  <meta name="theme-color" id="meta-theme-color" content="#f3f5f7">
{SEO_THEME_SCRIPT}
  <title>{escape(notes_title)}</title>
{SEO_ICON_LINKS}
  <link rel="stylesheet" href="{escape(seo_css_root, quote=True)}">
  <script src="{escape(i18n_js_root, quote=True)}" defer></script>
  <script type="application/ld+json">{json.dumps(notes_json_ld, ensure_ascii=False)}</script>
</head>
<body>
  <a class="skip-link" href="#main-content" data-i18n-en="Skip to main content" data-i18n-nb="Hopp til hovedinnhold">Skip to main content</a>
  <div class="seo-shell">
    <header>
      <nav class="seo-nav" aria-label="Breadcrumb">
        <div class="seo-cta-row">
          <a href="./" class="ghost-btn" data-i18n-en="← Open Study-OS" data-i18n-nb="← Åpne Study-OS">← Open Study-OS</a>
          <a href="./bi-oslo.html" class="ghost-btn" data-i18n-en="BI Oslo Guide" data-i18n-nb="BI Oslo-guide">BI Oslo Guide</a>
          <a href="./wiseflow-practice.html" class="ghost-btn">WISEflow</a>
        </div>
        <div class="seo-nav-right">
          <span class="badge" data-i18n-en="{len(references)} Reference Sheets · KaTeX &amp; Diagrams" data-i18n-nb="{len(references)} formelark · KaTeX og figurer">{len(references)} Reference Sheets · KaTeX &amp; Diagrams</span>
          {lang_pill_html("en")}
        </div>
      </nav>
    </header>

    <main id="main-content" tabindex="-1">
      <article class="panel seo-hero">
        <span class="eyebrow" data-i18n-en="Multi-Semester Reference Hub · Oslo" data-i18n-nb="Notat- og formelbibliotek · Oslo">Multi-Semester Reference Hub · Oslo</span>
        <h1 data-i18n-en="BI Oslo Course Notes &amp; Formula Sheets" data-i18n-nb="BI Oslo kursnotater og formelark">BI Oslo Course Notes &amp; Formula Sheets</h1>
        <p class="seo-lead" data-i18n-en="{escape(notes_desc, quote=True)}" data-i18n-nb="{escape(notes_desc_nb, quote=True)}">{escape(notes_desc)}</p>
        <div class="seo-cta-row">
          <a class="primary-btn btn-lg" href="./?view=references" rel="nofollow" data-i18n-en="Open Interactive Notes Reader →" data-i18n-nb="Åpne interaktiv notatleser →">Open Interactive Notes Reader →</a>
          <a class="ghost-btn btn-lg" href="./bi-oslo.html" data-i18n-en="Browse Courses" data-i18n-nb="Bla i emner">Browse Courses</a>
          <a class="ghost-btn btn-lg" href="./gpa-calculator.html" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
        </div>
      </article>

{"".join(ref_cards_parts)}    </main>
    <footer class="seo-foot">
      <span data-i18n-en="Study-OS · Independent student project in Oslo, Norway." data-i18n-nb="Study-OS · Uavhengig studentprosjekt i Oslo, Norge.">Study-OS · Independent student project in Oslo, Norway.</span>
      <nav aria-label="Footer links">
        <a href="./">App</a>
        <a href="./bi-oslo.html">BI Oslo</a>
        <a href="./welcome.html" data-i18n-en="Tour" data-i18n-nb="Omvisning">Tour</a>
        <a href="./universities.html" data-i18n-en="Universities" data-i18n-nb="Universiteter">Universities</a>
        <a href="./norsk.html" lang="nb">Norsk</a>
        <a href="./wiseflow-practice.html">WISEflow</a>
        <a href="./gpa-calculator.html" data-i18n-en="GPA Calculator" data-i18n-nb="Karaktersnitt">GPA Calculator</a>
        <a href="./emnebase.html?mode=intl&amp;partner=BI%20Oslo" data-i18n-en="BI Exchange EV" data-i18n-nb="BI Utveksling EV">BI Exchange EV</a>
        <a href="./exchange-gpa-converter.html" data-i18n-en="Exchange GPA" data-i18n-nb="Utveksling GPA">Exchange GPA</a>
        <a href="./python-sandbox.html" data-i18n-en="Python Sandbox" data-i18n-nb="Python-øving">Python Sandbox</a>
        <a href="./grades/index.html" data-i18n-en="Global Grades" data-i18n-nb="Globale karakterer">Global Grades</a>
        <a href="./bi-canvas-timeedit-sync.html">Canvas Sync</a>
        <a href="./compare.html" data-i18n-en="Compare" data-i18n-nb="Sammenlign">Compare</a>
        <a href="./privacy.html" data-i18n-en="Privacy" data-i18n-nb="Personvern">Privacy</a>
        <a href="./terms.html" data-i18n-en="Terms" data-i18n-nb="Vilkår">Terms</a>
      </nav>
    </footer>
  </div>
</body>
</html>
"""
    (out_dir / "notes.html").write_text(notes_html, encoding="utf-8")
    sitemap_urls.append((f"{base}/notes.html", "0.8", "weekly"))

    # 6B. Multi-University Hubs (`/universities.html`, `/uni/*.html`), GPA Calculator (`/gpa-calculator.html`), and Comparison (`/compare.html`)
    growth_entries = generate_growth_seo_pages(
        out_dir=out_dir,
        base=base,
        total_qs=total_qs,
        ref_count=len(references),
        seo_theme_script=SEO_THEME_SCRIPT,
        seo_page_style="",
        catalog=catalog,
        ext_version=ext_version,
        seo_css_root=seo_css_root,
        seo_css_sub=seo_css_sub,
        i18n_js_root=i18n_js_root,
        i18n_js_sub=i18n_js_sub,
        today_iso=today_iso,
    )
    sitemap_urls.extend(growth_entries)

    # 6B2. Flagship SEO-Safe Bilingual Showcase & Video Tour (`/welcome.html` EN + `/velkommen.html` NB)
    from showcase_page import SHOWCASE_FAQS, SHOWCASE_FAQS_NO, generate_showcase_page
    welcome_url, velkommen_url = generate_showcase_page(
        out_dir=out_dir,
        base_url=base,
        seo_css_root=seo_css_root,
        total_qs=total_qs,
        total_refs=len(references),
        ext_version=ext_version,
        today_iso=today_iso,
    )
    sitemap_urls.append((welcome_url, "0.95", "weekly"))
    sitemap_urls.append((velkommen_url, "0.95", "weekly"))

    # 6B3. Official HK-dir DBH Norwegian Course & Grade Directory (`/emnebase.html` + `/emnebase.md`)
    emnebase_entry = generate_emnebase_page(
        out_dir=out_dir,
        base=base,
        seo_css_root=seo_css_root,
        seo_theme_script=SEO_THEME_SCRIPT,
        emnebase=emnebase_data,
        today_iso=today_iso,
    )
    sitemap_urls.append(emnebase_entry)

    # 6B4. Verified Norwegian Past-Exam Archives & Private PDF Simulator Hub (`/tidligere-eksamener.html` + `.md`)
    past_exams_entry = generate_past_exams_page(
        out_dir=out_dir,
        base=base,
        seo_css_root=seo_css_root,
        seo_theme_script=SEO_THEME_SCRIPT,
        emnebase=emnebase_data,
        today_iso=today_iso,
    )
    sitemap_urls.append(past_exams_entry)

    # 6B5. International Emnebase SEO Funnel (`/exchange-gpa-converter.html`, `/grades/index.html`, `/grades/<country>/<uni>.html`)
    from intl_seo_pages import generate_intl_seo_pages
    intl_entries = generate_intl_seo_pages(
        out_dir=out_dir,
        base=base,
        seo_css_root=seo_css_root,
        seo_css_sub=seo_css_sub,
        i18n_js_root=i18n_js_root,
        i18n_js_sub=i18n_js_sub,
        seo_theme_script=SEO_THEME_SCRIPT,
        today_iso=today_iso,
    )
    sitemap_urls.extend(intl_entries)

    # 6C. Ensure every generated university/tool SEO page has skip-to-content + top-level <header>/<main>/<footer/> landmarks
    _apply_static_a11y_landmarks(out_dir)

    # 7. AI Search / GEO Markdown mirrors (all public pages), `/llms.txt`, and `/llms-full.txt`
    from geo_markdown import generate_geo_markdown
    generate_geo_markdown(
        out_dir=out_dir,
        base=base,
        bootstrap=bootstrap,
        course_no_blurbs=COURSE_NO_BLURBS,
        universities=UNIVERSITIES,
        bi_oslo_faqs=faq_items,
        norsk_faqs=nb_faqs,
        sync_faqs=sync_faqs,
        gpa_faqs=GPA_FAQS,
        compare_faqs=COMPARE_FAQS,
        ext_version=ext_version,
        wiseflow_faqs=wf_faqs,
        showcase_faqs=SHOWCASE_FAQS,
        showcase_faqs_no=SHOWCASE_FAQS_NO,
    )

    # 8. Auto-generated XML Sitemap (`sitemap.xml`) with xhtml:link reciprocal hreflang pairs
    # Note: privacy.html and terms.html carry `noindex, follow` so legal boilerplate never hijacks brand SERPs.
    hreflang_pair = {f"{base}/", f"{base}/norsk.html"}
    hreflang_xml = (
        f'    <xhtml:link rel="alternate" hreflang="en" href="{escape(base)}/"/>\n'
        f'    <xhtml:link rel="alternate" hreflang="nb-NO" href="{escape(base)}/norsk.html"/>\n'
        f'    <xhtml:link rel="alternate" hreflang="x-default" href="{escape(base)}/"/>\n'
    )
    welcome_hreflang_pair = {f"{base}/welcome.html", f"{base}/velkommen.html"}
    welcome_hreflang_xml = (
        f'    <xhtml:link rel="alternate" hreflang="en" href="{escape(base)}/welcome.html"/>\n'
        f'    <xhtml:link rel="alternate" hreflang="nb" href="{escape(base)}/velkommen.html"/>\n'
        f'    <xhtml:link rel="alternate" hreflang="x-default" href="{escape(base)}/welcome.html"/>\n'
    )
    url_entries_parts: list[str] = []
    for loc, prio, freq in sitemap_urls:
        alts = (
            hreflang_xml
            if loc in hreflang_pair
            else (welcome_hreflang_xml if loc in welcome_hreflang_pair else "")
        )
        url_entries_parts.append(
            f"  <url>\n"
            f"    <loc>{escape(loc)}</loc>\n"
            f"{alts}"
            f"    <lastmod>{today_iso}</lastmod>\n"
            f"    <changefreq>{freq}</changefreq>\n"
            f"    <priority>{prio}</priority>\n"
            f"  </url>\n"
        )
    sitemap_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n'
        '        xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
        f"{''.join(url_entries_parts)}"
        "</urlset>\n"
    )
    (out_dir / "sitemap.xml").write_text(sitemap_xml, encoding="utf-8")
    return [loc for loc, _, _ in sitemap_urls]


def add_thomas_translated_papers(static_dir: Path, bootstrap: dict[str, Any]) -> None:
    """Add Canvas-linked translated exam cards without distributing the source PDFs or text."""
    manifest = ROOT_DIR / "site-pack" / "thomas-translated-papers.json"
    course_file = static_dir / "courses" / "econ-2522.json"
    if not manifest.is_file() or not course_file.is_file():
        return

    papers = json.loads(manifest.read_text(encoding="utf-8"))
    bank = json.loads(course_file.read_text(encoding="utf-8"))
    course_id = bank["courseId"]
    collections = {paper["id"] for paper in papers}
    bank["collections"] = [col for col in bank["collections"] if col["id"] not in collections]
    bank["questions"] = [q for q in bank["questions"] if q["collectionId"] not in collections]
    bank["sources"] = {
        key: source for key, source in bank.get("sources", {}).items() if not key.startswith("thomas-")
    }

    main_ref = str((bank.get("obsidian") or {}).get("mainReference") or "EXC3420-Obsidian/EXC3420 - Economics I.md")
    for paper in papers:
        collection_id = paper["id"]
        title = paper["title"]
        short_title = paper.get("shortTitle") or title
        col_entry: dict[str, Any] = {
            "id": collection_id, "title": title, "kind": "exam", "durationMinutes": 180,
            "translatedPractice": True,
        }
        if paper.get("priorityRank"):
            col_entry["priorityRank"] = int(paper["priorityRank"])
        if paper.get("duplicateOf"):
            col_entry["duplicateOf"] = str(paper["duplicateOf"])
        bank["collections"].append(col_entry)
        sources = {}
        for (file_id, filename), role in zip(paper["sources"], ("prompt", "solution")):
            source_id = f"thomas-{file_id}"
            sources[role] = {
                "sourceId": source_id, "kind": "canvas", "title": filename,
                "filename": filename, "canvasCourseId": "2522", "canvasFileId": str(file_id),
                "canvasUrl": f"https://canvas.bi.no/courses/2522/files/{file_id}",
                "isSolution": role == "solution", "role": role,
            }
            bank["sources"][source_id] = {"id": source_id, **sources[role]}

        for raw_row in paper["questions"]:
            part, number, topic, answer, prompt_pages, solution_pages, tier = raw_row[:7]
            extra = raw_row[7] if len(raw_row) > 7 and isinstance(raw_row[7], dict) else {}
            local_id = f"{collection_id}-{part}-{number}"
            label = f"Q{number}" if part != 3 else f"({number.lower()})"
            question_title = f"{short_title} · Part {part} · {label}"
            links = [
                {**sources[role], "page": page, "caption": f'{sources[role]["filename"]} · p. {page}'}
                for role, numbers in (("prompt", prompt_pages), ("solution", solution_pages))
                for page in numbers
            ]
            exam_url = sources["prompt"]["canvasUrl"]
            guide_url = sources["solution"]["canvasUrl"]
            prompt_q = f"Question {number}" if part != 3 else f"Question ({number.lower()})"
            if part == 1:
                prompt = (
                    f"Open the original paper and answer **Part {part}, {prompt_q}**. "
                    "Select the matching option letter (A–D).\n\n"
                    f"[Open paper in BI Canvas]({exam_url}?wrap=1)"
                )
            else:
                prompt = (
                    f"Open the original paper and answer **Part {part}, {prompt_q}** in writing below.\n\n"
                    f"[Open paper in BI Canvas]({exam_url}?wrap=1)"
                )
            solution = f"[Open the examiner guidelines in BI Canvas]({guide_url}?wrap=1)"
            if answer is not None:
                solution = f"**Examiner's marked answer: {'ABCD'[answer]}**\n\n" + solution
            if local_id == "E-THOMAS-222372-1-1":
                solution += (
                    "\n\nThomas flagged this question as open to two interpretations. "
                    "[Read the Canvas announcement](https://canvas.bi.no/courses/2522/discussion_topics/12748)."
                )
            q_obj: dict[str, Any] = {
                "id": f"{course_id}:{local_id}", "localId": local_id, "courseId": course_id,
                "collectionId": collection_id, "topicId": topic, "origin": "original_exam",
                "kind": "mcq" if part == 1 else "written", "difficulty": 2, "dlpfcBase": tier,
                "title": question_title, "promptMarkdown": prompt, "contextMarkdown": "",
                "solutionMarkdown": solution, "options": list("ABCD") if part == 1 else [],
                "answerIndex": answer, "sourceRefs": links,
                "hints": list(extra.get("hi") or []),
                "tags": list(extra.get("t") or []),
                "rubricChecks": [],
                "promptAssets": [], "contextAssets": [], "solutionAssets": [], "available": True,
                "provenance": {"category": "past_exam", "label": "Translated BI past exam", "synthetic": False},
            }
            if extra.get("h"):
                q_obj["obsidianLink"] = {"file": main_ref, "heading": str(extra["h"])}
            if extra.get("w"):
                q_obj["solutionWordCount"] = int(extra["w"])
            bank["questions"].append(q_obj)

    course_file.write_text(json.dumps(bank, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    entry = build_catalog_entry(bank)
    for original in bootstrap["catalog"]:
        if original["courseId"] == course_id:
            original.update(entry)
            break


_CSS_MINIFY_TARGETS = ("styles.css", "ref-skeleton.css", "seo.css", "seo-demos.css", "emnebase.css", "intl-grades.css", "showcase.css")

_LAZY_JS_FILES = (
    "metrics-charts.js",
    "desktop-control.js",
    "pensum-modal.js",
    "journal.js",
    "duels.js",
    "spotlight-tour.js",
    "exam-recall.js",
    "vault-export.js",
    "playbook.js",
    "pdfcraft-editor.js",
    "wiseflow-receipt-parser.js",
    "wiseflow-receipt-grader.js",
)


def minify_css_safe(css: str) -> str:
    """Pure-Python spec-safe CSS minifier (strips comments & excess whitespace while preserving strings, url(), and calc())."""
    out: list[str] = []
    i = 0
    n = len(css)
    in_str: str | None = None
    while i < n:
        ch = css[i]
        if in_str:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(css[i + 1])
                i += 2
                continue
            if ch == in_str:
                in_str = None
            i += 1
            continue
        if ch in ('"', "'"):
            in_str = ch
            out.append(ch)
            i += 1
            continue
        if ch == "/" and i + 1 < n and css[i + 1] == "*":
            end = css.find("*/", i + 2)
            if end == -1:
                break
            if i + 2 < n and css[i + 2] == "!":
                out.append(css[i : end + 2])
            i = end + 2
            continue
        if ch in " \t\r\n\f":
            j = i + 1
            while j < n and css[j] in " \t\r\n\f":
                j += 1
            prev = out[-1] if out else ""
            nxt = css[j] if j < n else ""
            # Never strip spaces around + / - (critical inside calc()) or between tokens/selectors
            if prev in "{};,>~" or nxt in "{};>~":
                pass
            else:
                out.append(" ")
            i = j
            continue
        out.append(ch)
        i += 1
    res = "".join(out)
    res = re.sub(r";\s*}", "}", res)
    return res.strip() + "\n"


def _minify_emitted_css(out_dir: Path) -> None:
    for rel in _CSS_MINIFY_TARGETS:
        fp = out_dir / rel
        if fp.is_file():
            raw = fp.read_text(encoding="utf-8")
            minified = minify_css_safe(raw)
            if minified and len(minified) < len(raw):
                fp.write_text(minified, encoding="utf-8")


def _find_esbuild_bin() -> str | None:
    env_bin = os.environ.get("STUDYOS_ESBUILD_BIN", "").strip()
    if env_bin and Path(env_bin).is_file():
        return env_bin
    found = shutil.which("esbuild")
    if found:
        return found
    for cand in (
        Path("/tmp/pw-ci/node_modules/.bin/esbuild"),
        ROOT_DIR / "node_modules" / ".bin" / "esbuild",
    ):
        if cand.is_file():
            return str(cand)
    return None


def _minify_emitted_js(out_dir: Path) -> None:
    """Minify emitted dist/js/**/*.js in-place via esbuild when available (keeps app/public/ source zero-build)."""
    esbuild_bin = _find_esbuild_bin()
    js_dir = out_dir / "js"
    if not esbuild_bin or not js_dir.is_dir():
        return
    targets = [
        str(p)
        for p in sorted(js_dir.rglob("*.js"))
        if p.is_file() and not p.name.endswith(".min.js")
    ]
    if not targets:
        return
    before_bytes = sum(Path(p).stat().st_size for p in targets)
    proc = subprocess.run(
        [
            esbuild_bin,
            *targets,
            "--minify",
            "--target=es2020",
            "--keep-names",
            "--legal-comments=none",
            "--allow-overwrite",
            f"--outbase={js_dir}",
            f"--outdir={js_dir}",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"esbuild JS minification failed: {proc.stderr.strip() or proc.stdout.strip()}")
    after_bytes = sum(Path(p).stat().st_size for p in targets)
    saved_kb = (before_bytes - after_bytes) / 1024
    pct = (1.0 - after_bytes / before_bytes) * 100 if before_bytes else 0.0
    print(f"Minified {len(targets)} JS files via esbuild: {before_bytes // 1024} KB -> {after_bytes // 1024} KB (-{saved_kb:.0f} KB / -{pct:.1f}%)")


def _build_lazy_hash_map(out_dir: Path) -> str:
    hashes: dict[str, str] = {}
    js_dir = out_dir / "js"
    for name in _LAZY_JS_FILES:
        fp = js_dir / name
        if fp.is_file():
            hashes[name] = hashlib.sha256(fp.read_bytes()).hexdigest()[:8]
    return escape(json.dumps(hashes, separators=(",", ":")), quote=True)


def finalize_site(
    out_dir: Path,
    bootstrap: dict[str, Any],
    member_archive: Path | None = None,
    pdfcraft_archive: Path | None = None,
) -> dict[str, Any]:
    static_dir = out_dir / "static-data"
    add_bundled_practice(static_dir, bootstrap)
    add_thomas_translated_papers(static_dir, bootstrap)
    sync_bootstrap_catalog_from_courses(static_dir, bootstrap)
    for ref in bootstrap["references"]:
        for entry in [ref, *ref.get("companions", [])]:
            path = static_dir / "references" / f"{ref_slug(entry['file'])}.json"
            note = json.loads(path.read_text(encoding="utf-8"))
            for asset in re.findall(r"!\[[^\]]*\]\(\./(static-data/vault-assets/[^)]+)\)", note["markdown"]):
                if not (out_dir / unquote(asset)).is_file():
                    raise ValueError(f"Missing figure {asset} in {entry['file']}")
    for course_entry in bootstrap.get("catalog", []):
        cid = course_entry.get("courseId")
        cfile = static_dir / "courses" / f"{cid}.json"
        if not cid or not cfile.is_file():
            continue
        cbank = json.loads(cfile.read_text(encoding="utf-8"))
        cqs = [q for q in cbank.get("questions", []) if q.get("available", True)]
        tier_ids = {"1": [], "2": [], "3": []}
        topic_map = {}
        for t_item in course_entry.get("topics", []):
            tid = str(t_item.get("id", ""))
            if tid:
                topic_map[tid] = {
                    "id": tid,
                    "title": t_item.get("title", f"Topic {tid}"),
                    "questionCount": 0,
                    "parMinutes": 0.0,
                    "questionIds": [],
                }
        for q in cqs:
            t = int(q.get("dlpfcBase") or classify_intrinsic_dlpfc(q)[0])
            t_clamped = min(3, max(1, t))
            tier_ids[str(t_clamped)].append(q["id"])
            tid = str(q.get("topicId", ""))
            if tid:
                if tid not in topic_map:
                    topic_map[tid] = {
                        "id": tid,
                        "title": f"Topic {tid}",
                        "questionCount": 0,
                        "parMinutes": 0.0,
                        "questionIds": [],
                    }
                raw_learn_min = float((q.get("pacing") or {}).get("learning", {}).get("target") or (2.0 if q.get("kind") == "mcq" else 6.0))
                if q.get("kind") == "mcq":
                    opts_list = q.get("options") or []
                    prompt_s = str(q.get("promptMarkdown") or "")
                    ctx_s = str(q.get("contextMarkdown") or "")
                    text_len = len(ctx_s) + len(prompt_s) + sum(len(str(o)) for o in opts_list)
                    is_pdf_ptr = (
                        len(opts_list) >= 2 and all(len(str(o).strip()) == 1 and str(o).strip().upper() in "ABCDEF" for o in opts_list)
                    ) or ("open the original paper" in prompt_s.lower())
                    eff_tier = max(t_clamped, 2) if is_pdf_ptr else t_clamped
                    eff_len = max(text_len, 520) if is_pdf_ptr else text_len
                    extra_cap = 35 if eff_tier == 1 else (45 if eff_tier == 2 else 55)
                    extra_s = min(extra_cap, round(max(0, eff_len - 140) / 14)) + (20 if (is_pdf_ptr or q.get("svgDiagram")) else 0)
                    base_s = 75 if eff_tier == 1 else (105 if eff_tier == 2 else 145)
                    max_s = 125 if eff_tier == 1 else (175 if eff_tier == 2 else 230)
                    learn_cap = max(raw_learn_min * 60.0, 150.0) if is_pdf_ptr else max(raw_learn_min * 60.0, float(base_s))
                    par_min = min(learn_cap, max_s, base_s + extra_s) / 60.0
                else:
                    par_min = max(1.0, raw_learn_min)
                tm = topic_map[tid]
                tm["questionCount"] += 1
                tm["parMinutes"] = round(tm["parMinutes"] + par_min, 1)
                tm["questionIds"].append(q["id"])
        course_entry["tierQuestionIds"] = tier_ids
        course_entry["lowDlpfcCount"] = len(tier_ids["1"])
        course_entry["medDlpfcCount"] = len(tier_ids["2"])
        course_entry["highDlpfcCount"] = len(tier_ids["3"])
        course_entry["topicStats"] = [v for v in topic_map.values() if v["questionCount"] > 0]
        by_coll_qids: dict[str, list[str]] = {}
        by_coll_par: dict[str, float] = {}
        by_coll_auto: dict[str, int] = {}
        by_coll_pts: dict[str, float] = {}
        for q in cqs:
            col_id = str(q.get("collectionId") or "")
            if not col_id:
                continue
            by_coll_qids.setdefault(col_id, []).append(q["id"])
            is_auto_q = (
                q.get("kind") == "mcq"
                or bool(q.get("wiseflowFields"))
                or bool(q.get("numericCheck"))
            )
            if is_auto_q:
                by_coll_auto[col_id] = by_coll_auto.get(col_id, 0) + 1
            q_pts = q.get("points")
            by_coll_pts[col_id] = by_coll_pts.get(col_id, 0.0) + (
                float(q_pts) if isinstance(q_pts, (int, float)) and q_pts > 0 else (2.0 if q.get("kind") == "mcq" else 10.0)
            )
            p = q.get("pacing") or {}
            t_min = (p.get("exam") or {}).get("target") or (p.get("learning") or {}).get("target")
            by_coll_par[col_id] = by_coll_par.get(col_id, 0.0) + (
                float(t_min) if isinstance(t_min, (int, float)) and t_min > 0 else (2.0 if q.get("kind") == "mcq" else 6.0)
            )
        enriched_colls = []
        for col in course_entry.get("collections") or []:
            c_copy = dict(col)
            cid_col = str(col.get("id") or "")
            qids_col = by_coll_qids.get(cid_col, [])
            q_n = len(qids_col)
            auto_n = by_coll_auto.get(cid_col, 0)
            c_copy["questionIds"] = qids_col
            c_copy["questionCount"] = q_n
            c_copy["parMinutes"] = round(by_coll_par.get(cid_col, 0.0))
            c_copy["totalPoints"] = round(by_coll_pts.get(cid_col, 0.0), 1)
            c_copy["gradingMode"] = (
                "auto" if q_n > 0 and auto_n == q_n else ("mixed" if auto_n > 0 else "rubric")
            )
            enriched_colls.append(c_copy)
        course_entry["collections"] = enriched_colls
    boot_bytes = (json.dumps(bootstrap, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    (static_dir / "bootstrap.json").write_bytes(boot_bytes)
    boot_hash = hashlib.sha256(boot_bytes).hexdigest()[:8]
    try:
        git_sha = subprocess.check_output(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=str(ROOT_DIR),
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=5,
        ).strip()
    except Exception:
        git_sha = ""
    build_version = re.sub(r"[^A-Za-z0-9._-]", "", git_sha)[:24] or boot_hash
    index = out_dir / "index.html"
    html = index.read_text(encoding="utf-8")
    member_marker = ' data-member-library="1"' if member_archive else ''
    pdfcraft_marker = ' data-pdfcraft="1"' if pdfcraft_archive else ''
    boot_marker = f' data-boot-v="{boot_hash}" data-build-version="{build_version}"'
    community_marker = ""
    config = ROOT_DIR / "site-pack" / "community.json"
    if config.is_file():
        endpoint = json.loads(config.read_text(encoding="utf-8"))["api"].rstrip("/")
        parsed = urlsplit(endpoint)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise ValueError("The community endpoint must be an HTTPS URL without credentials.")
        community_marker = f' data-community-api="{escape(endpoint, quote=True)}"'
    html = html.replace("<html ", f'<html data-study-mode="web"{boot_marker}{member_marker}{pdfcraft_marker}{community_marker} ', 1)
    skip_style = (
        '  <style>'
        '.skip-link{position:fixed;top:-120px;left:12px;z-index:10000;padding:10px 16px;border-radius:999px;'
        'background:var(--accent,#0f6e57);color:#fff;font:700 13.5px/1.2 -apple-system,BlinkMacSystemFont,"Inter",sans-serif;'
        'text-decoration:none;box-shadow:0 8px 24px rgba(0,0,0,.24)}'
        'html[data-theme="dark"] .skip-link{color:#091512}'
        '.skip-link:focus,.skip-link:focus-visible{top:12px;outline:3px solid var(--ink,#111615);outline-offset:2px}'
        '#main-content:focus{outline:none}'
        '</style>\n'
        if ".skip-link" not in html else ""
    )
    html = html.replace(
        "</head>",
        f'{skip_style}'
        '  <link rel="manifest" href="./app.webmanifest?v=2">\n'
        f'  <link rel="preload" href="./static-data/bootstrap.json?v={boot_hash}" as="fetch" crossorigin>\n'
        '</head>',
        1,
    )
    if 'class="skip-link"' not in html:
        html = html.replace(
            "<body>",
            '<body>\n  <a class="skip-link" href="#main-content">Skip to main content</a>',
            1,
        )
    if 'id="main-content"' not in html:
        html = html.replace(
            '<main class="container">',
            '<main id="main-content" class="container" tabindex="-1">',
            1,
        )

    _minify_emitted_css(out_dir)
    _minify_emitted_js(out_dir)
    out_root = out_dir.resolve()

    def _stamp_asset(match: re.Match[str]) -> str:
        attr, rel = match.group(1), match.group(2)
        target = (out_dir / rel).resolve()
        if not target.is_relative_to(out_root) or not target.is_file():
            return match.group(0)
        digest = hashlib.sha256(target.read_bytes()).hexdigest()[:8]
        return f'{attr}="./{rel}?v={digest}"'

    # Support both top-level `js/*.js` and nested module paths like `js/core/*.js`
    html = re.sub(
        r'(href|src)="\./((?:styles\.css|js/(?:[A-Za-z0-9._-]+/)*[A-Za-z0-9._-]+\.js))"',
        _stamp_asset,
        html,
    )
    lazy_hashes_attr = _build_lazy_hash_map(out_dir)
    html = re.sub(
        r'(<script\b[^>]*src="\./js/lazy-loader\.js(?:\?v=[0-9a-f]+)?"[^>]*)(>)',
        rf'\1 data-lazy-hashes="{lazy_hashes_attr}"\2',
        html,
        count=1,
    )
    index.write_text(html, encoding="utf-8")

    # Package the in-house Study-OS Sync Chrome extension (Manifest V3) for direct download / Chrome Web Store upload.
    ext_src = ROOT_DIR / "canvas-sync-extension"
    if ext_src.is_dir():
        dl_dir = out_dir / "downloads"
        dl_dir.mkdir(parents=True, exist_ok=True)
        zip_path = dl_dir / "study-os-sync-extension.zip"
        ext_skip_names = {"CHROMEWEBSTORE.md", "README.md", "Thumbs.db", ".DS_Store"}
        ext_skip_suffixes = {".sh", ".zip", ".map"}
        with ZipFile(zip_path, "w", compression=ZIP_DEFLATED) as zf:
            for item in sorted(ext_src.rglob("*")):
                rel_parts = item.relative_to(ext_src).parts
                if (
                    item.is_file()
                    and not any(part.startswith(".") for part in rel_parts)
                    and "store-assets" not in rel_parts
                    and item.name not in ext_skip_names
                    and item.suffix.lower() not in ext_skip_suffixes
                ):
                    zf.write(item, item.relative_to(ext_src).as_posix())

    # Generate static indexable Oslo & per-course SEO pages plus sitemap.xml
    seo_urls = generate_seo_pages(out_dir, bootstrap)

    # Inject lightweight GDPR-scrubbed Sentry EU crash reporter & first-party cookie-free telemetry
    # on all static SEO, tool, legal, and standalone app pages so zero pages are blind spots.
    telem_file = out_dir / "js" / "web-telemetry.js"
    err_rep_file = out_dir / "js" / "error-reporter.js"
    telem_hash = hashlib.sha256(telem_file.read_bytes()).hexdigest()[:8] if telem_file.is_file() else ""
    err_rep_hash = hashlib.sha256(err_rep_file.read_bytes()).hexdigest()[:8] if err_rep_file.is_file() else ""
    build_ver_marker = f' data-build-version="{build_version}"'
    if (community_marker and telem_hash) or err_rep_hash:
        for html_file in sorted(out_dir.rglob("*.html")):
            if html_file == index:
                continue
            rel_parts = html_file.relative_to(out_dir).parts
            if rel_parts and rel_parts[0] in {"downloads", "pdfcraft"}:
                continue
            prefix = "../" * (len(rel_parts) - 1) if len(rel_parts) > 1 else "./"
            page_txt = html_file.read_text(encoding="utf-8")
            changed = False
            if community_marker and "data-community-api=" not in page_txt and "<html " in page_txt:
                page_txt = page_txt.replace("<html ", f"<html{community_marker} ", 1)
                changed = True
            if "data-build-version=" not in page_txt and "<html " in page_txt:
                page_txt = page_txt.replace("<html ", f"<html{build_ver_marker} ", 1)
                changed = True
            if err_rep_hash and "error-reporter.js" not in page_txt and "</head>" in page_txt:
                page_txt = page_txt.replace(
                    "</head>",
                    f'  <script defer src="{prefix}js/error-reporter.js?v={err_rep_hash}"></script>\n</head>',
                    1,
                )
                changed = True
            if community_marker and telem_hash and "web-telemetry.js" not in page_txt and "</body>" in page_txt:
                page_txt = page_txt.replace(
                    "</body>",
                    f'  <script defer src="{prefix}js/web-telemetry.js?v={telem_hash}"></script>\n</body>',
                    1,
                )
                changed = True
            if changed:
                html_file.write_text(page_txt, encoding="utf-8")

    sw_src = APP_DIR / "public" / "offline-worker.js"
    uses_public_sw = sw_src.is_file()
    if not uses_public_sw:
        sw_src = ROOT_DIR / "tools" / "offline-worker.js"
    template = sw_src.read_bytes()
    fingerprint = hashlib.sha256(b"v2-option-b\0" + template)
    assets = []
    # Lean core-shell SW precache (~2.2 MB raw / ~550 KB gz): keep Option B icons,
    # offline shell (`index.html`, `404.html`, `styles.css`, `seo.css`, `bootstrap.json`),
    # and core boot JS precached. Secondary pages, lazy JS, WASM, and heavy banks cache
    # transparently on first use via Stale-While-Revalidate in `offline-worker.js`.
    seo_skip_files = {
        ".nojekyll", "CNAME", "offline-worker.js", "robots.txt", "sitemap.xml", "llms.txt", "llms-full.txt",
        "og-image.png", "og-image-nb.png", "welcome.html", "velkommen.html", "showcase.css", "bi-oslo.html", "norsk.html",
        "wiseflow-practice.html", "bi-canvas-timeedit-sync.html", "notes.html",
        "universities.html", "gpa-calculator.html", "exchange-gpa-converter.html", "python-sandbox.html", "compare.html",
        "7d4c9e2a8b1f4063a5e7c2d9f1b84e60.txt",
        "snap.html", "companion.html", "tidligere-eksamener.html", "canvas-connect.html", "tutor-bridge.html",
        "privacy.html", "terms.html", "intl-grades.css", "canvas-connect.css", "pdf-excerpts.json",
        "pad-manifest.json", "pad.webmanifest",
    }
    sw_swr_only_js = {
        "js/emnebase.js", "js/showcase.js", "js/metrics-charts.js", "js/desktop-control.js",
        "js/pensum-modal.js", "js/journal.js", "js/duels.js", "js/spotlight-tour.js",
        "js/exam-recall.js", "js/exam-pdf-parser.js", "js/pdf-reader.js", "js/pdfcraft-editor.js",
        "js/lovdata.js", "js/official-grades.js", "js/intl-grades.js", "js/exchange-converter.js",
        "js/python-sandbox.js", "js/canvas-connect.js", "js/tutor-bridge.js", "js/rooms.js",
        "js/study-sets.js", "js/pad-snap.js", "js/pad-ink-wasm.js", "js/pad-math-engine.js",
        "js/search-worker.js", "js/schedule-tools.js", "js/ai-tutor.js", "js/written-audit.js", "js/community.js",
        "js/runner.js", "js/members.js", "js/local-sources.js", "js/question-copy.js",
        "js/study-tutor.js", "js/major-tracks.js", "js/core/grade-scales.js",
        "js/playbook.js", "js/web-telemetry.js", "js/vault-export.js", "js/ref-sources.js", "js/ref-skeleton.js", "js/ref-concepts.js", "js/chat-e2ee.js",
        "js/wiseflow-receipt-parser.js", "js/wiseflow-receipt-grader.js",
    }
    for path in sorted(out_dir.rglob("*")):
        if path.is_file() and path.name not in seo_skip_files:
            if path.suffix.lower() in {".md", ".woff", ".ttf", ".txt"}:
                continue
            rel = path.relative_to(out_dir).as_posix()
            if (
                rel.startswith("downloads/")
                or rel.startswith("courses/")
                or rel.startswith("uni/")
                or rel.startswith("grades/")
                or rel.startswith("data/")
                or rel.startswith("pdfcraft/")
                or rel.startswith("media/")
                or rel.startswith("wasm/")
                or rel.startswith(".well-known/")
                or rel.startswith("vendor/pdfjs/")
                or rel.startswith("vendor/fonts/")
                or rel.startswith("static-data/courses/")
                or rel.startswith("static-data/references/")
                or rel.startswith("static-data/vault-assets/")
                or rel in sw_swr_only_js
                or rel in {
                    "static-data/emnebase.json",
                    "emnebase.json",
                    "emnebase.html",
                    "emnebase.css",
                    "seo-demos.css",
                    "vendor/ical-2.2.1.mjs",
                    "vendor/emojis.json",
                    "vendor/katex.min.js",
                    "vendor/katex.min.css",
                    "vendor/auto-render.min.js",
                }
            ):
                continue
            assets.append(quote(rel, safe="/"))
            fingerprint.update(rel.encode() + b"\0" + hashlib.sha256(path.read_bytes()).digest())
    sw_version = fingerprint.hexdigest()[:20]
    if uses_public_sw:
        sw_preamble = (
            f"self.__STUDY_OS_VERSION__ = {json.dumps(sw_version)};\n"
            f"self.__STUDY_OS_ASSETS__ = {json.dumps(assets)};\n"
        ).encode("utf-8")
    else:
        sw_preamble = (
            f"const VERSION = {json.dumps(sw_version)};\n"
            f"const ASSETS = {json.dumps(assets)};\n"
        ).encode("utf-8")
    (out_dir / "offline-worker.js").write_bytes(sw_preamble + template)
    if member_archive:
        install_member_library(out_dir, member_archive)
    if pdfcraft_archive:
        install_pdfcraft_web(out_dir, pdfcraft_archive)
    return {
        "outDir": str(out_dir),
        "coursesExported": len(bootstrap["catalog"]),
        "questionsExported": sum(c["questionCount"] for c in bootstrap["catalog"]),
        "referencesExported": len(bootstrap["references"]),
        "seoPages": len(seo_urls),
    }


def build_site(
    out_dir: Path,
    cname: str = "",
    member_archive: Path | None = None,
    pdfcraft_archive: Path | None = None,
) -> dict[str, Any]:
    if out_dir.exists():
        shutil.rmtree(out_dir)
    # Recursively copies all of app/public/, including nested app/public/js/** modules (e.g. js/core/)
    shutil.copytree(APP_DIR / "public", out_dir, ignore=shutil.ignore_patterns("pdfcraft"))
    (out_dir / ".nojekyll").write_text("", encoding="utf-8")
    if cname.strip():
        (out_dir / "CNAME").write_text(cname.strip() + "\n", encoding="utf-8")

    static_dir = out_dir / "static-data"
    pack_static = ROOT_DIR / "site-pack" / "static-data"

    has_local_courses = STORE.courses_dir.is_dir() and any(
        (sub / "bank.json").is_file() for sub in STORE.courses_dir.iterdir() if sub.is_dir()
    )
    v_root = vault_root(ROOT_DIR, STORE.data_dir)

    # In CI (GitHub Actions) where local OneDrive `data/` and `Obsidian Vault` are absent,
    # hydrate directly from the pre-exported copyright-safe `site-pack/static-data/` if present!
    if not has_local_courses and not v_root.is_dir() and (pack_static / "bootstrap.json").is_file():
        shutil.copytree(pack_static, static_dir, dirs_exist_ok=True)
        boot_saved = json.loads((static_dir / "bootstrap.json").read_text(encoding="utf-8"))
        # Always recompute per-course summaries, DLPFC counts, provenance, and collections
        # (incl. priorityRank, duplicateOf, examMinutes, verified) from live course JSONs.
        sync_bootstrap_catalog_from_courses(static_dir, boot_saved)
        return finalize_site(out_dir, boot_saved, member_archive, pdfcraft_archive)

    raw_catalog, courses_by_id = STORE.discover_courses()

    courses_out = static_dir / "courses"
    refs_out = static_dir / "references"
    vault_assets_out = static_dir / "vault-assets"
    courses_out.mkdir(parents=True, exist_ok=True)
    refs_out.mkdir(parents=True, exist_ok=True)
    vault_assets_out.mkdir(parents=True, exist_ok=True)

    public_banks: list[dict[str, Any]] = []

    for cid in [c["courseId"] for c in raw_catalog]:
        safe_b = filter_public_safe_bank(courses_by_id[cid])
        if safe_b:
            public_banks.append(safe_b)

    # Always include the interactive Demo Showcase if no local courses exist (e.g. GitHub Actions CI)
    demo_path = ROOT_DIR / "examples" / "demo-course" / "bank.json"
    if not public_banks and demo_path.is_file():
        public_banks.append(json.loads(demo_path.read_text(encoding="utf-8")))

    public_catalog: list[dict[str, Any]] = []
    for pb in public_banks:
        cid = pb["courseId"]
        (courses_out / f"{cid}.json").write_text(
            json.dumps(pb, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        public_catalog.append(build_catalog_entry(pb))

    # Export Multi-Semester Reference Sheets from Obsidian Vault (if present)
    refs_meta = discover_reference_library(ROOT_DIR, raw_catalog or public_catalog, STORE.data_dir)
    exported_refs: list[dict[str, Any]] = []
    exported_files: set[str] = set()

    def export_one_md(rel_file: str) -> bool:
        if not rel_file or rel_file in exported_files:
            return rel_file in exported_files
        md_path = v_root / rel_file
        if not md_path.is_file():
            return False
        raw_md = md_path.read_text(encoding="utf-8", errors="replace")
        body = strip_frontmatter(raw_md)
        clean_md = rewrite_static_vault_assets(body, rel_file, v_root, vault_assets_out)
        toc = parse_headings(clean_md)
        slug = ref_slug(rel_file)
        (refs_out / f"{slug}.json").write_text(
            json.dumps({"file": rel_file, "toc": toc, "markdown": clean_md}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        exported_files.add(rel_file)
        return True

    for r in refs_meta:
        if export_one_md(r["file"]):
            valid_comps = [c for c in (r.get("companions") or []) if export_one_md(c["file"])]
            r_pub = dict(r)
            r_pub["obsidianUri"] = ""
            r_pub["companions"] = valid_comps
            # Only keep courseId button if that course is in public_catalog
            if r_pub.get("courseId") and not any(c["courseId"] == r_pub["courseId"] for c in public_catalog):
                r_pub["courseId"] = ""
                r_pub["questionCount"] = 0
            exported_refs.append(r_pub)

    if not exported_refs and (pack_static / "bootstrap.json").is_file():
        pack_boot = json.loads((pack_static / "bootstrap.json").read_text(encoding="utf-8"))
        if (pack_static / "references").is_dir():
            shutil.copytree(pack_static / "references", refs_out, dirs_exist_ok=True)
        if (pack_static / "vault-assets").is_dir():
            shutil.copytree(pack_static / "vault-assets", vault_assets_out, dirs_exist_ok=True)
        exported_refs = list(pack_boot.get("references") or [])

    bootstrap_payload = {
        "serverTime": datetime.now(timezone.utc).isoformat(),
        "timezone": "Europe/Oslo",
        "mode": "static_web",
        "catalog": public_catalog,
        "references": exported_refs,
        "canvasArchive": {"connected": False, "courses": [], "unimportedCount": 0},
        "scheduleConfig": {"enabled": False, "prefs": {}},
        "progress": {"records": {}},
        "calendar": {"source": "static_web", "blocks": []},
        "analytics": {},
        "recentSessions": [],
    }
    return finalize_site(out_dir, bootstrap_payload, member_archive, pdfcraft_archive)


def main() -> int:
    parser = argparse.ArgumentParser(description="Build static public web bundle of Study-OS.")
    parser.add_argument("--out", default=str(ROOT_DIR / "dist"), help="Output directory (default: ./dist)")
    parser.add_argument("--cname", default="", help="Optional custom domain for GitHub Pages CNAME file")
    parser.add_argument("--member-archive", type=Path, help="Verified encrypted library release asset")
    parser.add_argument("--pdfcraft-archive", type=Path, help="Verified storytold/pdfcraft web release zip")
    parser.add_argument(
        "--sync-pack",
        action="store_true",
        help="Also snapshot copyright-safe static-data/ into ./site-pack/static-data for GitHub Pages CI",
    )
    args = parser.parse_args()

    out_path = Path(args.out).resolve()
    summary = build_site(
        out_path,
        cname=args.cname,
        member_archive=args.member_archive,
        pdfcraft_archive=args.pdfcraft_archive,
    )
    if args.sync_pack:
        pack_dst = ROOT_DIR / "site-pack" / "static-data"
        if pack_dst.exists():
            shutil.rmtree(pack_dst)
        pack_dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(out_path / "static-data", pack_dst)
        print(f"Synced public pack into {pack_dst}")
    print(
        f"Built static Study-OS site in {summary['outDir']} "
        f"({summary['coursesExported']} public courses, {summary['questionsExported']} copyright-safe Qs, "
        f"{summary['referencesExported']} reference sheets)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
