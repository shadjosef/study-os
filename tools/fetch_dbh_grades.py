#!/usr/bin/env python3
"""Fetch official Norwegian university grade distributions & course metadata from HK-dir DBH API.

Data source: Direktoratet for høyere utdanning og kompetanse (HK-dir) — DBH
Tables:
  - Tabell 308: Karakterer (aggregert) — A–F & Bestått/Ikke bestått grade distributions
  - Tabell 208: Emner — Official Emnenavn, Studiepoeng, Fakultet/Avdeling, Semestre
License: Norsk lisens for offentlige data (NLOD) — 100% open public government data.
Zero external dependencies (Python stdlib only).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path
from typing import Any

DBH_API_URL = "https://dbh.hkdir.no/api/Tabeller/hentJSONTabellData"
YEARS_GRADES = ["2021", "2022", "2023", "2024", "2025"]
RECENT_YEARS = {"2023", "2024", "2025"}
YEARS_META = ["2024", "2025"]

INSTITUTIONS: list[dict[str, str]] = [
    {"code": "8241", "short": "BI Oslo", "name": "Handelshøyskolen BI", "oria": "https://bi.oria.no", "slug": "bi-oslo", "examUrl": "https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/"},
    {"code": "1150", "short": "NTNU", "name": "Norges teknisk-naturvitenskapelige universitet", "oria": "https://ntnu.oria.no", "slug": "ntnu", "examUrl": "https://www.ntnu.no/studier/emner/{code}"},
    {"code": "1110", "short": "UiO", "name": "Universitetet i Oslo", "oria": "https://uio.oria.no", "slug": "uio", "examUrl": "https://www.uio.no/studier/emner/alle/?query={code}"},
    {"code": "1120", "short": "UiB", "name": "Universitetet i Bergen", "oria": "https://uib.oria.no", "slug": "uib", "examUrl": "https://www.uib.no/emne/{code}"},
    {"code": "1171", "short": "UiA", "name": "Universitetet i Agder", "oria": "https://uia.oria.no", "slug": "uia", "examUrl": "https://www.uia.no/studier/emner/?q={code}"},
    {"code": "1240", "short": "NHH", "name": "Norges handelshøyskole", "oria": "https://nhh.oria.no", "slug": "nhh", "examUrl": "https://www.nhh.no/en/search/?q={code}"},
    {"code": "1175", "short": "OsloMet", "name": "OsloMet – storbyuniversitetet", "oria": "https://oslomet.oria.no", "slug": "oslomet", "examUrl": "https://student.oslomet.no/studier/-/studieinfo/emne/{code}"},
    {"code": "1130", "short": "UiT", "name": "UiT Norges arktiske universitet", "oria": "https://uit.oria.no", "slug": "uit", "examUrl": "https://uit.no/utdanning/emner?search={code}"},
]

# Study-OS built-in courses mapped to normalized DBH codes (including Norwegian/English aliases)
STUDY_OS_PRACTICE_LINKS: dict[str, dict[str, Any]] = {
    "8241:EXC3420": {"courseId": "econ-2522", "questions": 329, "url": "/courses/econ-2522.html", "appUrl": "/?course=econ-2522"},
    "8241:SØK3420": {"courseId": "econ-2522", "questions": 329, "url": "/courses/econ-2522.html", "appUrl": "/?course=econ-2522"},
    "8241:SOK3420": {"courseId": "econ-2522", "questions": 329, "url": "/courses/econ-2522.html", "appUrl": "/?course=econ-2522"},
    "8241:EXC3430": {"courseId": "acct-2527", "questions": 350, "url": "/courses/acct-2527.html", "appUrl": "/?course=acct-2527"},
    "8241:BØK3430": {"courseId": "acct-2527", "questions": 350, "url": "/courses/acct-2527.html", "appUrl": "/?course=acct-2527"},
    "8241:BOK3430": {"courseId": "acct-2527", "questions": 350, "url": "/courses/acct-2527.html", "appUrl": "/?course=acct-2527"},
    "8241:EXC3460": {"courseId": "ob-2537", "questions": 267, "url": "/courses/ob-2537.html", "appUrl": "/?course=ob-2537"},
    "8241:ORG3460": {"courseId": "ob-2537", "questions": 267, "url": "/courses/ob-2537.html", "appUrl": "/?course=ob-2537"},
    "8241:EBA3400": {"courseId": "prog-3021", "questions": 138, "url": "/courses/prog-3021.html", "appUrl": "/?course=prog-3021"},
    "8241:EBA1181": {"courseId": "math-2588", "questions": 299, "url": "/courses/math-2588.html", "appUrl": "/?course=math-2588"},
    "8241:EBA1180": {"courseId": "math-2588", "questions": 299, "url": "/courses/math-2588.html", "appUrl": "/?course=math-2588"},
    "8241:EBA1182": {"courseId": "math2-1182", "questions": 90, "url": "/courses/math2-1182.html", "appUrl": "/?course=math2-1182"},
    "8241:EBA2904": {"courseId": "stats-2904", "questions": 40, "url": "/courses/stats-2904.html", "appUrl": "/?course=stats-2904"},
    "8241:EBA3420": {"courseId": "db-3420", "questions": 30, "url": "/courses/db-3420.html", "appUrl": "/?course=db-3420"},
    "8241:EBA3520": {"courseId": "ethics-3520", "questions": 25, "url": "/courses/ethics-3520.html", "appUrl": "/?course=ethics-3520"},
}

# Known public syllabus textbooks (100% legal metadata + open-access free OER flags where applicable)
VERIFIED_PENSUM: dict[str, list[dict[str, Any]]] = {
    "8241:EXC3420": [
        {"title": "The Economy 2.0: Microeconomics & Macroeconomics", "author": "CORE Econ", "isbn": "", "freeOerUrl": "https://www.core-econ.org/the-economy/", "note": "100% gratis open-access (CORE Econ)"},
    ],
    "8241:SØK3420": [
        {"title": "The Economy 2.0: Microeconomics & Macroeconomics", "author": "CORE Econ", "isbn": "", "freeOerUrl": "https://www.core-econ.org/the-economy/", "note": "100% gratis open-access (CORE Econ)"},
    ],
    "8241:EXC3430": [
        {"title": "Accounting and Finance for Non-Specialists (12th ed.)", "author": "Peter Atrill & Eddie McLaney", "isbn": "9781292411552"},
    ],
    "8241:BØK3430": [
        {"title": "Accounting and Finance for Non-Specialists (12th ed.)", "author": "Peter Atrill & Eddie McLaney", "isbn": "9781292411552"},
    ],
    "8241:EXC3460": [
        {"title": "Organizational Behavior (Global Edition)", "author": "Stephen P. Robbins & Timothy A. Judge", "isbn": "9781292450056"},
    ],
    "8241:EBA1181": [
        {"title": "Essential Mathematics for Economic Analysis (6th ed.)", "author": "Knut Sydsæter, Peter Hammond, Arne Strøm & Andrés Carvajal", "isbn": "9781292359281"},
    ],
    "8241:EBA1180": [
        {"title": "Essential Mathematics for Economic Analysis (6th ed.)", "author": "Knut Sydsæter, Peter Hammond, Arne Strøm & Andrés Carvajal", "isbn": "9781292359281"},
    ],
    "8241:EBA3400": [
        {"title": "Python for Everybody: Exploring Data in Python 3", "author": "Charles R. Severance", "isbn": "9781530051120", "freeOerUrl": "https://www.py4e.com/book", "note": "100% gratis open-access (py4e.com)"},
    ],
    "8241:EBA1182": [
        {"title": "Essential Mathematics for Economic Analysis (7th ed.)", "author": "Knut Sydsæter, Peter Hammond, Arne Strøm & Andrés Carvajal", "isbn": "9781292755755"},
    ],
    "8241:EBA2904": [
        {"title": "Introduction to the Practice of Statistics (10th ed.)", "author": "David S. Moore, George P. McCabe & Bruce A. Craig", "isbn": "9781319244446"},
    ],
    "8241:EXC2904": [
        {"title": "Introduction to the Practice of Statistics (10th ed.)", "author": "David S. Moore, George P. McCabe & Bruce A. Craig", "isbn": "9781319244446"},
    ],
    "8241:EBA3420": [
        {"title": "Fundamentals of Database Systems (7th ed.)", "author": "Ramez Elmasri & Shamkant B. Navathe", "isbn": "9781292097619"},
        {"title": "Concise Guide to Databases: A Practical Introduction (2nd ed.)", "author": "Konstantinos Domdouzis & Peter Lake", "isbn": "9783030422233"},
    ],
    "8241:EBA3520": [
        {"title": "Big Data's Disparate Impact & The Ethics of Algorithms (BI Talis Anthology)", "author": "Barocas & Selbst; Mittelstadt et al.; Winner; Thomson; Cate", "isbn": ""},
    ],
    "1171:BE111": [
        {"title": "Grunnleggende regnskap", "author": "Trond Kristoffersen", "isbn": "9788245040609"},
    ],
    "1171:SE112": [
        {"title": "Innføring i samfunnsøkonomi", "author": "UiA Pensumliste", "isbn": ""},
    ],
}

PINNED_CODES = {
    "EXC3420", "SØK3420", "EXC3430", "BØK3430", "EXC3460", "ORG3460", "EBA3400", "EBA1181", "EBA1180",
    "EBA1182", "EBA2904", "EXC2904", "EBA3420", "EBA3520",
    "FORK2910", "EXC3401", "BE111", "ME001", "ORG109", "ORG126", "SE112", "TFL126",
    "EXPH0300", "TDT4110", "TMA4100", "TIØ4252", "BBAN4001", "EXPHIL03", "IN1000", "BED1", "SAM1",
}

GRADE_WEIGHTS = {"A": 5.0, "B": 4.0, "C": 3.0, "D": 2.0, "E": 1.0, "F": 0.0}


def dbh_post(payload: dict[str, Any], timeout: int = 45) -> list[dict[str, Any]]:
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        DBH_API_URL,
        data=body,
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "Study-OS-Emnebase-ETL/1.0 (+https://studyos.no)",
        },
        method="POST",
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8")
                if not raw.strip():
                    return []
                data = json.loads(raw)
                return data if isinstance(data, list) else []
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            if attempt == 2:
                raise RuntimeError(f"DBH request failed after 3 attempts: {exc}") from exc
            time.sleep(1.5 * (attempt + 1))
    return []


def clean_course_code(raw_code: str, inst_code: str) -> str:
    """Normalize DBH emnekoder (e.g. EXPH0300-1 -> EXPH0300, BE-111-1 -> BE-111, BI EXC34301 -> EXC3430)."""
    s = str(raw_code or "").strip().upper()
    # Strip trailing DBH version suffix like -1, -2, -A
    s = re.sub(r"-\d+$", "", s)
    # BI Oslo appends a 1-digit exam-variant suffix on many 4-digit course codes (e.g. BØK34301 -> BØK3430, EBA11811 -> EBA1181)
    if inst_code == "8241":
        m = re.match(r"^([A-ZÆØÅ]{2,5})(\d{4})\d$", s)
        if m:
            s = f"{m.group(1)}{m.group(2)}"
    return s


def norm_key(code: str) -> str:
    return re.sub(r"[^A-Z0-9ÆØÅ]", "", code.upper())


def letter_from_avg(avg: float) -> str:
    if avg >= 4.5:
        return "A"
    if avg >= 3.5:
        return "B"
    if avg >= 2.5:
        return "C"
    if avg >= 1.5:
        return "D"
    if avg >= 0.5:
        return "E"
    return "F"


def fetch_institution(inst: dict[str, str], top_n: int = 120) -> list[dict[str, Any]]:
    inst_code = inst["code"]
    print(f"  -> Fetching {inst['short']} ({inst_code}) grades (Tabell 308)...", file=sys.stderr)
    grade_rows = dbh_post({
        "tabell_id": 308,
        "api_versjon": 1,
        "statuslinje": "N",
        "kodetekst": "N",
        "groupBy": ["Institusjonskode", "Emnekode", "Årstall", "Karakter"],
        "filter": [
            {"variabel": "Institusjonskode", "selection": {"filter": "item", "values": [inst_code]}},
            {"variabel": "Årstall", "selection": {"filter": "item", "values": YEARS_GRADES}},
        ],
    })

    # Aggregate by normalized display course code
    agg: dict[str, dict[str, Any]] = {}
    raw_to_clean: dict[str, str] = {}
    for row in grade_rows:
        raw_code = str(row.get("Emnekode") or "").strip()
        if not raw_code:
            continue
        code = clean_course_code(raw_code, inst_code)
        raw_to_clean[raw_code.upper()] = code
        kar = str(row.get("Karakter") or "").strip().upper()
        cnt = int(float(row.get("Antall kandidater totalt") or 0))
        yr = str(row.get("Årstall") or "").strip()
        if cnt <= 0:
            continue
        entry = agg.setdefault(code, {
            "code": code,
            "norm": norm_key(code),
            "rawCodes": set(),
            "grades": defaultdict(int),
            "passCount": 0,
            "failPfCount": 0,
            "recentGrades": defaultdict(int),
            "recentPass": 0,
            "recentFailPf": 0,
            "byYear": {},
            "years": set(),
        })
        entry["rawCodes"].add(raw_code.upper())
        if yr:
            entry["years"].add(yr)
            yb = entry["byYear"].setdefault(yr, {"grades": defaultdict(int), "pass": 0, "fail": 0})
            if kar in GRADE_WEIGHTS:
                yb["grades"][kar] += cnt
            elif kar == "G":
                yb["pass"] += cnt
            elif kar == "H":
                yb["fail"] += cnt
        is_recent = yr in RECENT_YEARS
        if kar in GRADE_WEIGHTS:
            entry["grades"][kar] += cnt
            if is_recent:
                entry["recentGrades"][kar] += cnt
        elif kar == "G":
            entry["passCount"] += cnt
            if is_recent:
                entry["recentPass"] += cnt
        elif kar == "H":
            entry["failPfCount"] += cnt
            if is_recent:
                entry["recentFailPf"] += cnt

    # Fetch official course names & credits from DBH Tabell 208 (2024-2025)
    print(f"  -> Fetching {inst['short']} ({inst_code}) metadata (Tabell 208)...", file=sys.stderr)
    meta_rows = dbh_post({
        "tabell_id": 208,
        "api_versjon": 1,
        "statuslinje": "N",
        "kodetekst": "J",
        "variabler": ["*"],
        "filter": [
            {"variabel": "Institusjonskode", "selection": {"filter": "item", "values": [inst_code]}},
            {"variabel": "Årstall", "selection": {"filter": "item", "values": YEARS_META}},
        ],
    })

    meta_by_code: dict[str, dict[str, Any]] = {}
    for row in meta_rows:
        raw_code = str(row.get("Emnekode") or "").strip().upper()
        if not raw_code:
            continue
        code = raw_to_clean.get(raw_code) or clean_course_code(raw_code, inst_code)
        name = str(row.get("Emnenavn") or "").strip()
        if not name:
            continue
        cur = meta_by_code.setdefault(code, {
            "name": name,
            "credits": None,
            "dept": "",
            "semesters": set(),
            "latestYear": 0,
        })
        yr_num = int(row.get("Årstall") or 0)
        if yr_num >= cur["latestYear"]:
            cur["name"] = name
            cur["latestYear"] = yr_num
            dept = str(row.get("Avdelingsnavn") or "").strip()
            if dept:
                cur["dept"] = dept
            try:
                sp = float(str(row.get("Studiepoeng") or "").replace(",", "."))
                if 0 < sp <= 120:
                    cur["credits"] = round(sp, 1)
            except ValueError:
                pass
        sem = str(row.get("Semesternavn") or "").strip()
        if sem in ("Vår", "Høst"):
            cur["semesters"].add(sem)

    records: list[dict[str, Any]] = []
    for code, entry in agg.items():
        # Prefer recent 3-year window (2023-2025) for headline stats; fall back to full 5-year window
        rg = entry["recentGrades"]
        r_af = sum(rg.get(k, 0) for k in ("A", "B", "C", "D", "E", "F"))
        r_pf = entry["recentPass"] + entry["recentFailPf"]
        use_recent = (r_af + r_pf) >= 5
        g = rg if use_recent else entry["grades"]
        af_total = r_af if use_recent else sum(entry["grades"].get(k, 0) for k in ("A", "B", "C", "D", "E", "F"))
        pass_cnt = entry["recentPass"] if use_recent else entry["passCount"]
        fail_pf_cnt = entry["recentFailPf"] if use_recent else entry["failPfCount"]
        pf_total = pass_cnt + fail_pf_cnt
        total = af_total + pf_total
        norm = entry["norm"]
        lookup_key = f"{inst_code}:{norm}"
        is_pinned = norm in PINNED_CODES or lookup_key in STUDY_OS_PRACTICE_LINKS
        if total < 10 and not is_pinned:
            continue

        meta = meta_by_code.get(code)
        if not meta and not is_pinned:
            continue

        is_af = af_total >= pf_total and af_total > 0
        if is_af:
            weighted_sum = sum(g.get(k, 0) * GRADE_WEIGHTS[k] for k in ("A", "B", "C", "D", "E", "F"))
            avg_num = round(weighted_sum / af_total, 2)
            avg_letter = letter_from_avg(avg_num)
            fail_pct = round((g.get("F", 0) / af_total) * 100.0, 1)
            dist = [g.get(k, 0) for k in ("A", "B", "C", "D", "E", "F")]
            scale = "A-F"
        else:
            avg_num = None
            avg_letter = "Bestått"
            fail_pct = round((fail_pf_cnt / max(1, pf_total)) * 100.0, 1)
            dist = [pass_cnt, fail_pf_cnt]
            scale = "B/IB"

        # Compact 5-year official trend: [year_int, avg_float_or_None, fail_pct, candidates]
        hist: list[list[Any]] = []
        for yr_str in sorted(entry["byYear"].keys()):
            yb = entry["byYear"][yr_str]
            yg = yb["grades"]
            y_af = sum(yg.get(k, 0) for k in ("A", "B", "C", "D", "E", "F"))
            y_pf = yb["pass"] + yb["fail"]
            y_tot = y_af + y_pf
            if y_tot < 3:
                continue
            if y_af >= y_pf and y_af > 0:
                y_avg = round(sum(yg.get(k, 0) * GRADE_WEIGHTS[k] for k in ("A", "B", "C", "D", "E", "F")) / y_af, 2)
                y_fail = round((yg.get("F", 0) / y_af) * 100.0, 1)
            else:
                y_avg = None
                y_fail = round((yb["fail"] / max(1, y_pf)) * 100.0, 1)
            hist.append([int(yr_str), y_avg, y_fail, y_tot])

        sems = sorted(meta["semesters"]) if meta else []
        sem_label = "Vår og høst" if len(sems) >= 2 else (sems[0] if sems else "")

        rec: dict[str, Any] = {
            "id": f"{inst['slug']}-{norm.lower()}",
            "inst": inst_code,
            "school": inst["short"],
            "code": code,
            "name": (meta["name"] if meta else code)[:130],
            "credits": meta["credits"] if meta else 7.5,
            "dept": (meta["dept"] if meta else "")[:90],
            "sem": sem_label,
            "scale": scale,
            "total": total,
            "avg": avg_num,
            "grade": avg_letter,
            "failPct": fail_pct,
            "dist": dist,
            "hist": hist,
        }
        if lookup_key in STUDY_OS_PRACTICE_LINKS:
            rec["practice"] = STUDY_OS_PRACTICE_LINKS[lookup_key]
        if lookup_key in VERIFIED_PENSUM:
            rec["pensum"] = VERIFIED_PENSUM[lookup_key]
        records.append(rec)

    # Always keep pinned Study-OS & community courses, plus top N by total candidates
    pinned = [r for r in records if norm_key(r["code"]) in PINNED_CODES or r.get("practice") or r.get("pensum")]
    pinned_ids = {r["id"] for r in pinned}
    others = [r for r in records if r["id"] not in pinned_ids]
    others.sort(key=lambda r: (-r["total"], r["code"]))
    selected = pinned + others[: max(0, top_n - len(pinned))]
    selected.sort(key=lambda r: (0 if r.get("practice") else 1, -r["total"], r["code"]))
    print(f"  OK {inst['short']}: kept {len(selected)} courses (from {len(records)} active)", file=sys.stderr)
    return selected


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch official HK-dir DBH grade distributions for Study-OS Emnebase.")
    parser.add_argument(
        "--out",
        default=str(Path(__file__).resolve().parent.parent / "app" / "public" / "emnebase.json"),
        help="Output JSON file path",
    )
    parser.add_argument("--top-per-uni", type=int, default=200, help="Max courses per university")
    args = parser.parse_args()

    all_courses: list[dict[str, Any]] = []
    inst_summary: list[dict[str, Any]] = []

    for inst in INSTITUTIONS:
        items = fetch_institution(inst, top_n=args.top_per_uni)
        all_courses.extend(items)
        inst_summary.append({
            "code": inst["code"],
            "short": inst["short"],
            "name": inst["name"],
            "slug": inst["slug"],
            "oria": inst["oria"],
            "examUrl": inst.get("examUrl", ""),
            "count": len(items),
        })

    payload = {
        "source": "HK-dir DBH (Tabell 308 & 208 · NLOD)",
        "sourceUrl": "https://dbh.hkdir.no/",
        "years": YEARS_GRADES,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "totalCourses": len(all_courses),
        "institutions": inst_summary,
        "courses": all_courses,
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    size_kb = out_path.stat().st_size / 1024.0
    print(f"Wrote {len(all_courses)} courses across {len(inst_summary)} universities to {out_path} ({size_kb:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
