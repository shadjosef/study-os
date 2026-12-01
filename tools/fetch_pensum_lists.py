#!/usr/bin/env python3
"""Pre-populate verified official multi-year pensum lists into app/public/emnebase.json.

Official public data sources (zero pip dependencies — Python stdlib only):
  1. BI Oslo (8241): BI Talis Aspire (https://binorway.rl.talis.com/)
  2. Public Norwegian universities (NTNU, UiO, UiB, UiA, NHH, OsloMet, UiT):
     Sikt Open Leganto API (https://gw-sikt.intark.uh-it.no/leganto-open-api)
     Rate-limited politely to <= 4 req/sec (0.28s spacing).
"""

from __future__ import annotations

import argparse
import csv
import html
import io
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

TALIS_BASE = "https://binorway.rl.talis.com"
LEGANTO_BASE = "https://gw-sikt.intark.uh-it.no/leganto-open-api"
USER_AGENT = "Study-OS-Pensum-ETL/1.0 (+https://studyos.no)"
LEGANTO_SLEEP_SEC = 0.28
MAX_BOOKS_PER_TERM = 12
MAX_TERMS = 2
MAX_LEGANTO_CANDIDATES = 6

INST_META: dict[str, dict[str, str]] = {
    "8241": {"school": "BI Oslo", "source": "talis", "slug": "bi"},
    "1150": {"school": "NTNU", "source": "leganto", "slug": "ntnu"},
    "1110": {"school": "UiO", "source": "leganto", "slug": "uio"},
    "1120": {"school": "UiB", "source": "leganto", "slug": "uib"},
    "1171": {"school": "UiA", "source": "leganto", "slug": "uia"},
    "1240": {"school": "NHH", "source": "leganto", "slug": "nhh"},
    "1175": {"school": "OsloMet", "source": "leganto", "slug": "oslomet"},
    "1130": {"school": "UiT", "source": "leganto", "slug": "uit"},
}

BI_SLUG_ALIASES: dict[str, list[str]] = {
    "eba1181": ["eba1180"],
    "eba1182": ["eba1180"],
    "eba2904": ["exc2904"],
}

OPEN_OER_HOSTS = {
    "core-econ.org",
    "www.core-econ.org",
    "py4e.com",
    "www.py4e.com",
    "open.umn.edu",
    "openstax.org",
    "www.openstax.org",
    "greenteapress.com",
    "www.greenteapress.com",
    "runestone.academy",
    "ocw.mit.edu",
    "oercommons.org",
    "www.oercommons.org",
    "libretexts.org",
}

RDF_USES_LIST = "http://purl.org/vocab/resourcelist/schema#usesList"
RDF_LAST_UPDATED = "http://purl.org/vocab/resourcelist/schema#lastUpdated"
RDF_LAST_PUBLISHED = "http://purl.org/vocab/resourcelist/schema#lastPublished"
RDF_SIOC_NAME = "http://rdfs.org/sioc/spec/name"
RDF_HAS_TIME_PERIOD = "http://lists.talis.com/schema/temp#hasTimePeriod"
RDF_DCTERMS_TITLE = "http://purl.org/dc/terms/title"
RDF_TP_START_DATE = "http://lists.talis.com/schema/temp#startDate"

REQUIRED_RE = re.compile(r"\b(?:obligatorisk|compulsory|essential|required|kjernepensum|hovedpensum)\b", re.I)
RECOMMENDED_RE = re.compile(
    r"\b(?:anbefalt|recommended|optional|valgfri(?:tt|e)?|tillegg(?:slitteratur)?|støttelitteratur|supplementary|background|videre\s+lesning)\b",
    re.I,
)
PLACEHOLDER_TITLE_RE = re.compile(
    r"^(?:the\s+syllabus|syllabus\s+(?:in|for)\s+this\s+course|pensum\s+(?:for|i)\s+dette\s+(?:kurset|emnet)|"
    r"pensum\s+(?:vil\s+bli|blir|publiseres|legges\s+ut)|pensumliste\s+(?:vil\s+bli|blir|publiseres)|"
    r"litteratur(?:liste)?\s+(?:vil\s+bli|blir|publiseres)|ingen\s+fast(?:e)?\s+pensumb|"
    r"see\s+canvas|se\s+canvas|det\s+er\s+ikke\s+satt\s+opp)",
    re.I,
)
PLACEHOLDER_BODY_RE = re.compile(
    r"(?:available\s+digitally\s+in\s+canvas|tilgjengelig\s+digitalt\s+i\s+canvas|"
    r"made\s+available\s+(?:digitally|throughout\s+the\s+semester)|"
    r"gjort\s+tilgjengelig\s+(?:digitalt|underveis)|publiseres\s+i\s+canvas|legges\s+ut\s+i\s+canvas)",
    re.I,
)
CORPORATE_AUTHOR_RE = re.compile(
    r"\b(?:as|asa|ltd|inc|llc|gmbh|university|universitet|institutt|institute|departement|ministry|"
    r"forlag|press|publishing|foundation|organization|organisation|committee|association|society|core\s+econ)\b",
    re.I,
)

EDITION_WORDS = {
    "first": "1", "second": "2", "third": "3", "fourth": "4", "fifth": "5",
    "sixth": "6", "seventh": "7", "eighth": "8", "ninth": "9", "tenth": "10",
    "eleventh": "11", "twelfth": "12", "thirteenth": "13", "fourteenth": "14", "fifteenth": "15",
    "første": "1", "andre": "2", "tredje": "3", "fjerde": "4", "femte": "5",
    "sjette": "6", "sjuende": "7", "syvende": "7", "åttende": "8", "niende": "9", "tiende": "10",
}

_last_leganto_ts = 0.0


def norm_code(code: str) -> str:
    return re.sub(r"[\s\-_]+", "", str(code or "").strip().upper())


def clean_text(raw: Any, max_len: int = 200) -> str:
    if raw is None:
        return ""
    s = str(raw)
    if "<" in s and ">" in s:
        s = re.sub(r"<[^>]*>", " ", s)
    if "&" in s:
        s = html.unescape(s)
    s = re.sub(r"[\x00-\x1f\x7f]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s[:max_len].strip()


def sanitize_https_url(raw: str) -> str:
    s = str(raw or "").strip()
    if not s or len(s) > 2048 or re.search(r"[\x00-\x1f\x7f\s]", s):
        return ""
    try:
        parsed = urllib.parse.urlparse(s)
        if parsed.scheme != "https" or not parsed.netloc or "@" in parsed.netloc:
            return ""
        return s
    except ValueError:
        return ""


def is_open_oer_url(raw: str) -> bool:
    u = sanitize_https_url(raw)
    if not u:
        return False
    host = (urllib.parse.urlparse(u).hostname or "").lower()
    return host in OPEN_OER_HOSTS


def to_bi_slug(code: str) -> str:
    s = str(code or "").strip().lower()
    s = s.replace("æ", "ae").replace("ø", "o").replace("å", "a")
    return re.sub(r"[^a-z0-9]", "", s)


def get_bi_slug_candidates(code: str) -> list[str]:
    primary = to_bi_slug(code)
    if not primary:
        return []
    out = [primary]
    for alias in BI_SLUG_ALIASES.get(primary, []):
        if alias not in out:
            out.append(alias)
    return out


def extract_isbn13(raw: Any) -> str:
    if raw is None:
        return ""
    parts = raw if isinstance(raw, (list, tuple)) else re.split(r"[;,|]+", str(raw))
    for part in parts:
        compact = re.sub(r"[\s-]+", "", str(part or "").strip())
        m = re.search(r"(?:^|\D)(97[89]\d{10})(?=$|\D)", compact)
        if m:
            return m.group(1)
    return ""


def clean_pub_year(raw: Any) -> str:
    if raw is None:
        return ""
    m = re.search(r"\b((?:19|20)\d{2})\b", str(raw))
    return m.group(1) if m else ""


def format_single_author(raw: str) -> str:
    cleaned = re.sub(r"[,;:\s]+$", "", clean_text(raw, 80)).strip()
    if not cleaned:
        return ""
    parts = cleaned.split(",")
    if len(parts) == 2 and not CORPORATE_AUTHOR_RE.search(cleaned):
        last, first = parts[0].strip(), parts[1].strip()
        if last and first and not re.search(r"\d", first) and len(first) <= 40:
            return re.sub(r"\s+", " ", f"{first} {last}").strip()
    return cleaned


def format_author_list(raw_list: list[str]) -> str:
    seen: set[str] = set()
    authors: list[str] = []
    for raw in raw_list:
        if not raw:
            continue
        for piece in re.split(r"\s*;\s*", str(raw)):
            formatted = format_single_author(piece)
            if not formatted:
                continue
            key = formatted.lower()
            if key in seen:
                continue
            seen.add(key)
            authors.append(formatted)
            if len(authors) >= 2:
                break
        if len(authors) >= 2:
            break
    return " & ".join(authors)[:120]


def normalize_title_stem(title: str) -> str:
    cleaned = clean_text(title, 200).lower()
    if not cleaned:
        return ""
    if ":" in cleaned:
        before = cleaned.split(":", 1)[0]
        if len(re.sub(r"[^a-z0-9æøå]", "", before)) >= 6:
            cleaned = before
    return re.sub(r"[^a-z0-9æøå]", "", cleaned)


def normalize_edition_key(edition: str) -> str:
    s = clean_text(edition, 60).lower()
    if not s:
        return ""
    m = re.search(r"\b(\d{1,2})(?:st|nd|rd|th|\.|/e)?\b", s)
    if m:
        return m.group(1)
    for word, num in EDITION_WORDS.items():
        if re.search(rf"\b{re.escape(word)}\b", s):
            return num
    return re.sub(r"[^a-z0-9æøå]", "", s)


def is_placeholder_entry(title: str, isbn: str, author: str) -> bool:
    if not title:
        return True
    if PLACEHOLDER_TITLE_RE.search(title):
        return True
    if not isbn and not author and len(title) >= 90 and PLACEHOLDER_BODY_RE.search(title):
        return True
    return False


def http_get(url: str, *, is_leganto: bool = False, accept: str = "*/*", timeout: int = 18) -> tuple[int, str]:
    global _last_leganto_ts
    for attempt in range(3):
        if is_leganto:
            now = time.monotonic()
            wait = LEGANTO_SLEEP_SEC - (now - _last_leganto_ts)
            if wait > 0:
                time.sleep(wait)
            _last_leganto_ts = time.monotonic()
        req = urllib.request.Request(
            url,
            headers={"User-Agent": USER_AGENT, "Accept": accept},
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.status, resp.read().decode("utf-8-sig", errors="replace")
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return 404, ""
            if exc.code == 429 and attempt < 2:
                time.sleep(2.0 * (attempt + 1))
                continue
            if exc.code >= 500 and attempt < 2:
                time.sleep(1.2 * (attempt + 1))
                continue
            return exc.code, ""
        except (urllib.error.URLError, TimeoutError):
            if attempt < 2:
                time.sleep(1.2 * (attempt + 1))
                continue
            return 0, ""
    return 0, ""


def parse_ris(text: str) -> list[dict[str, Any]]:
    if not text or not text.strip():
        return []
    records: list[dict[str, Any]] = []
    cur: dict[str, Any] | None = None
    last_tag = ""
    multi_tags = {"AU", "A1", "SN", "N1", "UR"}

    def flush() -> None:
        nonlocal cur, last_tag
        if not cur:
            return
        title = clean_text(cur.get("TI") or cur.get("T1") or "", 220)
        part_of = clean_text(cur.get("T2") or cur.get("BT") or "", 180)
        isbn = extract_isbn13(cur.get("SN") or [])
        author = format_author_list((cur.get("AU") or []) + (cur.get("A1") or []))
        oer_url = next((u for u in (cur.get("UR") or []) if is_open_oer_url(u)), "")
        if title or isbn:
            records.append({
                "type": clean_text(cur.get("TY") or "", 20).upper(),
                "title": title,
                "partOf": part_of,
                "author": author,
                "isbn": isbn,
                "edition": clean_text(cur.get("ET") or "", 60),
                "pubYear": clean_pub_year(cur.get("PY") or cur.get("Y1") or ""),
                "publisher": clean_text(cur.get("PB") or "", 120),
                "importanceRaw": clean_text(cur.get("U1") or "", 80),
                "localControlNumber": clean_text(cur.get("U3") or "", 64),
                "note": clean_text(" ".join(cur.get("N1") or []), 160),
                "freeOerUrl": oer_url,
            })
        cur = None
        last_tag = ""

    for raw_line in text.splitlines():
        m = re.match(r"^([A-Z0-9]{2})\s{1,2}-\s?(.*)$", raw_line)
        if m:
            tag, val = m.group(1), m.group(2).strip()
            if tag == "ER":
                flush()
                continue
            if cur is None:
                cur = {}
            elif tag == "TY" and "TY" in cur:
                flush()
                cur = {}
            if tag in multi_tags:
                cur.setdefault(tag, [])
                if val:
                    cur[tag].append(val)
            elif tag not in cur and val:
                cur[tag] = val
            last_tag = tag
        elif cur and last_tag and raw_line.strip():
            cont = raw_line.strip()
            if last_tag in multi_tags and cur.get(last_tag):
                cur[last_tag][-1] += " " + cont
            elif isinstance(cur.get(last_tag), str):
                cur[last_tag] += " " + cont
    flush()
    return records


def classify_bi_importance(raw: str) -> tuple[bool, str]:
    s = clean_text(raw, 80)
    if REQUIRED_RE.search(s):
        return True, "Obligatorisk"
    if RECOMMENDED_RE.search(s):
        return False, "Anbefalt"
    return False, "Pensum"


def classify_leganto_importance(section_name: str, tags: Any) -> tuple[bool, str]:
    parts = [clean_text(section_name, 120)] if section_name else []
    tag_list = tags if isinstance(tags, list) else (tags.get("citation_tag", []) if isinstance(tags, dict) else [])
    for t in tag_list:
        val = t if isinstance(t, str) else (t.get("value") or t.get("desc") or "")
        if val:
            parts.append(clean_text(val, 80))
    combined = " ".join(parts)
    if RECOMMENDED_RE.search(combined):
        return False, "Anbefalt"
    if REQUIRED_RE.search(combined):
        return True, "Obligatorisk"
    return True, "Pensum"


def dedupe_and_sort_books(books: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: set[str] = set()
    deduped: list[dict[str, Any]] = []
    for b in books:
        if not b or not b.get("title"):
            continue
        key = (
            f"isbn:{b['isbn']}"
            if b.get("isbn")
            else f"title:{normalize_title_stem(b['title'])}|ed:{normalize_edition_key(b.get('edition', ''))}"
        )
        if key in seen:
            continue
        seen.add(key)
        deduped.append(b)
    indexed = list(enumerate(deduped))
    indexed.sort(key=lambda pair: (0 if pair[1].get("required") else 1, 0 if pair[1].get("isbn") else 1, pair[0]))
    return [b for _, b in indexed[:MAX_BOOKS_PER_TERM]]


def merge_bi_csv_and_ris(csv_text: str, ris_text: str) -> tuple[list[dict[str, Any]], str]:
    csv_rows: list[dict[str, str]] = []
    if csv_text and csv_text.strip():
        reader = csv.DictReader(io.StringIO(csv_text))
        for row in reader:
            if row and any((v or "").strip() for v in row.values()):
                csv_rows.append(row)
    ris_rows = parse_ris(ris_text)
    used_ris: set[int] = set()
    raw_books: list[dict[str, Any]] = []
    list_note = ""

    def find_ris(csv_isbn: str, csv_stem: str, lcn: str) -> int:
        if lcn:
            for i, r in enumerate(ris_rows):
                if i not in used_ris and r["localControlNumber"] == lcn:
                    return i
        if csv_isbn:
            for i, r in enumerate(ris_rows):
                if i not in used_ris and r["isbn"] == csv_isbn:
                    return i
        if csv_stem:
            for i, r in enumerate(ris_rows):
                if i not in used_ris and normalize_title_stem(r["title"]) == csv_stem:
                    return i
        return -1

    for row in csv_rows:
        title = clean_text(row.get("Title") or "", 220)
        csv_isbn = extract_isbn13([row.get("ISBN13") or "", row.get("ISBN10") or ""])
        lcn = clean_text(row.get("Local Control Number") or "", 64)
        ris_idx = find_ris(csv_isbn, normalize_title_stem(title), lcn)
        ris = ris_rows[ris_idx] if ris_idx >= 0 else None
        if ris_idx >= 0:
            used_ris.add(ris_idx)

        final_title = title or (ris["title"] if ris else "")
        isbn = csv_isbn or (ris["isbn"] if ris else "")
        author = ris["author"] if ris else ""
        if not final_title:
            continue
        if is_placeholder_entry(final_title, isbn, author):
            if not list_note:
                list_note = clean_text(final_title, 220)
            continue

        req, imp = classify_bi_importance(row.get("Importance") or (ris["importanceRaw"] if ris else ""))
        part_of = clean_text(row.get("Part of") or (ris["partOf"] if ris else ""), 140)
        note = clean_text(row.get("Note for Student") or (ris["note"] if ris else ""), 160)
        if not note and part_of and normalize_title_stem(part_of) != normalize_title_stem(final_title):
            note = clean_text(f"Fra: {part_of}", 160)

        book: dict[str, Any] = {
            "title": final_title,
            "author": author,
            "isbn": isbn,
            "edition": ris["edition"] if ris else "",
            "pubYear": ris["pubYear"] if ris else "",
            "publisher": ris["publisher"] if ris else "",
            "required": req,
            "importance": imp,
            "note": note,
        }
        if ris and ris.get("freeOerUrl"):
            book["freeOerUrl"] = ris["freeOerUrl"]
        raw_books.append(book)

    for i, ris in enumerate(ris_rows):
        if i in used_ris or not ris["title"]:
            continue
        if is_placeholder_entry(ris["title"], ris["isbn"], ris["author"]):
            if not list_note:
                list_note = clean_text(ris["title"], 220)
            continue
        req, imp = classify_bi_importance(ris["importanceRaw"])
        note = ris["note"]
        if not note and ris["partOf"] and normalize_title_stem(ris["partOf"]) != normalize_title_stem(ris["title"]):
            note = clean_text(f"Fra: {ris['partOf']}", 160)
        book = {
            "title": ris["title"],
            "author": ris["author"],
            "isbn": ris["isbn"],
            "edition": ris["edition"],
            "pubYear": ris["pubYear"],
            "publisher": ris["publisher"],
            "required": req,
            "importance": imp,
            "note": note,
        }
        if ris.get("freeOerUrl"):
            book["freeOerUrl"] = ris["freeOerUrl"]
        raw_books.append(book)

    return dedupe_and_sort_books(raw_books), list_note


def parse_bi_time_period(tp_title: str, fallback_iso: str = "") -> tuple[str, int, str]:
    tp = clean_text(tp_title, 80)
    m = re.search(r"\b(20\d{2})\s*[-–/]\s*(20\d{2})\b", tp)
    if m:
        return f"{m.group(1)}–{m.group(2)}", int(m.group(1)), "HØST/VÅR"
    m2 = re.search(r"\b(20\d{2})\b", tp)
    if m2:
        sem = "VÅR" if re.search(r"vår|spring", tp, re.I) else ("HØST" if re.search(r"høst|autumn|fall", tp, re.I) else "HØST/VÅR")
        label = m2.group(1) if sem == "HØST/VÅR" else f"{m2.group(1)} {sem}"
        return label, int(m2.group(1)), sem
    yr = clean_pub_year(fallback_iso)
    if yr:
        return yr, int(yr), "HØST/VÅR"
    return "2026–2027", 2026, "HØST/VÅR"


def extract_talis_uuid(uri: str) -> str:
    m = re.search(r"/lists/([0-9A-Fa-f-]{36})(?:\.[a-z]+)?(?:[?#]|$)", str(uri or ""))
    return m.group(1) if m else ""


def first_rdf_val(node: dict[str, Any] | None, pred: str) -> str:
    if not isinstance(node, dict):
        return ""
    arr = node.get(pred)
    if isinstance(arr, list) and arr and isinstance(arr[0], dict):
        return str(arr[0].get("value") or "")
    return ""


def parse_bi_course_rdf(rdf: dict[str, Any], slug: str) -> list[dict[str, Any]]:
    list_uris: list[str] = []
    seen_uris: set[str] = set()
    for subject, node in rdf.items():
        if not isinstance(node, dict):
            continue
        uses = node.get(RDF_USES_LIST)
        if not isinstance(uses, list):
            continue
        if "/courses/" not in subject.lower():
            continue
        for item in uses:
            val = item.get("value") if isinstance(item, dict) else ""
            if val and val not in seen_uris:
                seen_uris.add(val)
                list_uris.append(val)

    lists: list[dict[str, Any]] = []
    for uri in list_uris:
        uuid = extract_talis_uuid(uri)
        if not uuid:
            continue
        lnode = rdf.get(uri) or next((v for k, v in rdf.items() if f"/lists/{uuid.lower()}" in k.lower()), {})
        last_pub = first_rdf_val(lnode, RDF_LAST_PUBLISHED)
        last_upd = first_rdf_val(lnode, RDF_LAST_UPDATED)
        tp_uri = first_rdf_val(lnode, RDF_HAS_TIME_PERIOD)
        tp_node = rdf.get(tp_uri) if tp_uri else None
        tp_title = first_rdf_val(tp_node, RDF_DCTERMS_TITLE)
        tp_start = first_rdf_val(tp_node, RDF_TP_START_DATE)
        label, year, sem = parse_bi_time_period(tp_title, tp_start or last_pub or last_upd)
        lists.append({
            "uuid": uuid,
            "label": label,
            "year": year,
            "semester": sem,
            "publishedAt": last_pub or last_upd,
            "readingListUrl": f"{TALIS_BASE}/lists/{uuid}.html",
        })

    lists.sort(key=lambda x: (x["year"], x["publishedAt"]), reverse=True)
    selected: list[dict[str, Any]] = []
    seen_labels: set[str] = set()
    for item in lists:
        key = item["label"] or item["uuid"]
        if key in seen_labels:
            continue
        seen_labels.add(key)
        selected.append(item)
        if len(selected) >= MAX_TERMS:
            break
    return selected


def matches_bi_search_title(title: str, slug: str) -> bool:
    norm_t = title.strip().lower().replace("æ", "ae").replace("ø", "o").replace("å", "a")
    m = re.match(r"^([a-z]{2,6})\s*[-_]?\s*(\d{3,5}[a-z]?)(?=$|[^a-z0-9])", norm_t)
    return bool(m and f"{m.group(1)}{m.group(2)}" == slug)


def fetch_bi_pensum(code: str) -> dict[str, Any]:
    candidates = get_bi_slug_candidates(code)
    selected: list[dict[str, Any]] = []
    for slug in candidates:
        st, body = http_get(f"{TALIS_BASE}/courses/{urllib.parse.quote(slug)}.json", accept="application/json")
        if st == 200 and body:
            try:
                rdf = json.loads(body)
                if isinstance(rdf, dict):
                    selected = parse_bi_course_rdf(rdf, slug)
                    if selected:
                        break
            except json.JSONDecodeError:
                pass

    if not selected:
        st, body = http_get(f"{TALIS_BASE}/search.json?q={urllib.parse.quote(code)}", accept="application/json")
        if st == 200 and body:
            try:
                sj = json.loads(body)
                raw_results = (sj.get("lists") or {}).get("results") or []
                found: list[dict[str, Any]] = []
                for item in raw_results:
                    title = clean_text(item.get("title") or "", 180)
                    if not any(matches_bi_search_title(title, s) for s in candidates):
                        continue
                    uuid = extract_talis_uuid(item.get("link") or "")
                    if not uuid:
                        continue
                    last_upd = clean_text(item.get("lastUpdated") or "", 64)
                    label, year, sem = parse_bi_time_period(item.get("timePeriodTitle") or "", last_upd)
                    found.append({
                        "uuid": uuid,
                        "label": label,
                        "year": year,
                        "semester": sem,
                        "publishedAt": last_upd,
                        "readingListUrl": f"{TALIS_BASE}/lists/{uuid}.html",
                    })
                found.sort(key=lambda x: (x["year"], x["publishedAt"]), reverse=True)
                seen_l: set[str] = set()
                for item in found:
                    k = item["label"] or item["uuid"]
                    if k in seen_l:
                        continue
                    seen_l.add(k)
                    selected.append(item)
                    if len(selected) >= MAX_TERMS:
                        break
            except json.JSONDecodeError:
                pass

    terms: list[dict[str, Any]] = []
    for lm in selected[:MAX_TERMS]:
        st_csv, csv_text = http_get(f"{TALIS_BASE}/lists/{lm['uuid']}.csv")
        st_ris, ris_text = http_get(f"{TALIS_BASE}/lists/{lm['uuid']}.ris")
        if st_csv != 200 and st_ris != 200:
            continue
        books, _ = merge_bi_csv_and_ris(csv_text if st_csv == 200 else "", ris_text if st_ris == 200 else "")
        if books:
            terms.append({
                "label": lm["label"],
                "year": lm["year"],
                "semester": lm["semester"],
                "readingListUrl": lm["readingListUrl"],
                "books": books,
            })

    return {
        "source": "talis",
        "readingListUrl": terms[0]["readingListUrl"] if terms else (selected[0]["readingListUrl"] if selected else ""),
        "terms": terms,
    }


def matches_leganto_code(leganto_code: str, target_code: str) -> bool:
    if not leganto_code:
        return False
    parts = [p for p in re.split(r"[\s\-_]+", target_code.strip().upper()) if p]
    if not parts:
        return False
    pat_parts = []
    for part in parts:
        m = re.match(r"^([A-ZÆØÅ]+)(\d+[A-ZÆØÅ0-9]*)$", part)
        if m:
            pat_parts.append(f"{re.escape(m.group(1))}-?{re.escape(m.group(2))}")
        else:
            pat_parts.append(re.escape(part))
    sep = r"[-\s]?"
    regex = re.compile(rf"(^|[_\-\s]){sep.join(pat_parts)}([_\-\s]|$)", re.I)
    return bool(regex.search(leganto_code.strip().upper()))


def parse_leganto_term(course: dict[str, Any]) -> tuple[int, str, float, str, int]:
    code_str = str(course.get("code") or "").upper()
    year = 0
    m_yr = re.search(r"\b(20\d{2})\b", str(course.get("year") or ""))
    if m_yr:
        year = int(m_yr.group(1))
    else:
        m_c = re.search(r"(?:^|[_-])(20\d{2})(?:[HV]|[_-]|$)", code_str)
        if m_c:
            year = int(m_c.group(1))
        else:
            m_s = re.search(r"\b(20\d{2})\b", str(course.get("start_date") or course.get("name") or ""))
            if m_s:
                year = int(m_s.group(1))

    sem = ""
    for t in (course.get("term") or []):
        v = f"{t.get('value', '')} {t.get('desc', '')}".upper()
        if any(k in v for k in ("AUTUMN", "HØST", "HOST", "FALL")):
            sem = "HØST"
            break
        if any(k in v for k in ("SPRING", "VÅR", "VAR")):
            sem = "VÅR"
            break
        if any(k in v for k in ("SUMMER", "SOMMER")):
            sem = "SOMMER"
            break
    if not sem:
        if re.search(r"HØST|HOST|\b20\d{2}H\b|_H_", code_str):
            sem = "HØST"
        elif re.search(r"VÅR|VAR|\b20\d{2}V\b|_V_", code_str):
            sem = "VÅR"

    order = 2.0 if sem == "HØST" else (1.5 if sem == "SOMMER" else (1.0 if sem == "VÅR" else 0.0))
    label = " ".join(x for x in (str(year) if year else "", sem) if x) or "Gjeldende"
    is_primary = 1 if re.search(r"_1_20\d{2}_", code_str) else 0
    return year, sem, order, label, is_primary


def alternate_hyphen_code(code: str) -> str:
    if "-" in code:
        return code.replace("-", "")
    m = re.match(r"^([A-ZÆØÅ]{2,6})(\d{2,6}[A-ZÆØÅ0-9]*)$", code.upper())
    return f"{m.group(1)}-{m.group(2)}" if m else ""


def fetch_leganto_pensum(inst: str, code: str) -> dict[str, Any]:
    slug = INST_META[inst]["slug"]

    def query_courses(q_code: str) -> list[dict[str, Any]]:
        url = f"{LEGANTO_BASE}/courses?institution={urllib.parse.quote(slug)}&q=code~{urllib.parse.quote(q_code)}&limit=30"
        st, body = http_get(url, is_leganto=True, accept="application/json")
        if st != 200 or not body:
            return []
        try:
            data = json.loads(body)
            return data.get("course") or []
        except json.JSONDecodeError:
            return []

    courses = query_courses(code)
    matched = [c for c in courses if matches_leganto_code(str(c.get("code") or ""), code)]
    if not matched:
        alt = alternate_hyphen_code(code)
        if alt and alt != code:
            courses2 = query_courses(alt)
            matched = [c for c in courses2 if matches_leganto_code(str(c.get("code") or ""), code)]

    annotated = []
    for c in matched:
        if not c.get("id"):
            continue
        yr, sem, order, label, is_primary = parse_leganto_term(c)
        annotated.append((yr, order, is_primary, label, sem, c))
    annotated.sort(key=lambda x: (x[0], x[1], x[2]), reverse=True)

    terms: list[dict[str, Any]] = []
    collected_years: set[int] = set()
    inspected = 0

    for yr, _order, _prim, label, sem, c in annotated:
        if len(terms) >= MAX_TERMS or inspected >= MAX_LEGANTO_CANDIDATES:
            break
        if yr and yr in collected_years:
            continue
        inspected += 1
        rl_url = f"{LEGANTO_BASE}/courses/{urllib.parse.quote(str(c['id']))}/reading-lists?institution={urllib.parse.quote(slug)}"
        st_rl, b_rl = http_get(rl_url, is_leganto=True, accept="application/json")
        if st_rl != 200 or not b_rl:
            continue
        try:
            rls = json.loads(b_rl).get("reading_list") or []
        except json.JSONDecodeError:
            continue
        valid_rl = next((r for r in rls if isinstance(r, dict) and str(r.get("id") or "").strip()), None)
        if not valid_rl:
            continue

        cit_url = (
            f"{LEGANTO_BASE}/courses/{urllib.parse.quote(str(c['id']))}"
            f"/reading-lists/{urllib.parse.quote(str(valid_rl['id']))}/citations?institution={urllib.parse.quote(slug)}&limit=30"
        )
        st_c, b_c = http_get(cit_url, is_leganto=True, accept="application/json")
        if st_c != 200 or not b_c:
            continue
        try:
            cits = json.loads(b_c).get("citation") or []
        except json.JSONDecodeError:
            continue

        raw_books: list[dict[str, Any]] = []
        for ci in cits:
            if not isinstance(ci, dict):
                continue
            meta = ci.get("metadata") or {}
            title = clean_text(meta.get("title") or meta.get("article_title") or meta.get("chapter_title") or "", 220)
            isbn = extract_isbn13([meta.get("isbn") or "", meta.get("eisbn") or ""])
            author = format_author_list([meta.get("author") or "", meta.get("additional_person_name") or ""])
            if not title or is_placeholder_entry(title, isbn, author):
                continue
            section_name = (ci.get("section_info") or {}).get("name") or ""
            req, imp = classify_leganto_importance(section_name, ci.get("citation_tags"))
            raw_books.append({
                "title": title,
                "author": author,
                "isbn": isbn,
                "edition": clean_text(meta.get("edition") or "", 60),
                "pubYear": clean_pub_year(meta.get("year") or meta.get("publication_date") or ""),
                "publisher": clean_text(meta.get("publisher") or "", 120),
                "required": req,
                "importance": imp,
                "note": clean_text(ci.get("public_note") or "", 160),
            })

        books = dedupe_and_sort_books(raw_books)
        if not books:
            continue
        if yr:
            collected_years.add(yr)
        terms.append({
            "label": label,
            "year": yr,
            "semester": sem,
            "readingListUrl": "",
            "books": books,
        })

    return {"source": "leganto", "readingListUrl": "", "terms": terms}


def books_match_for_diff(cur: dict[str, Any], prev: dict[str, Any]) -> bool:
    c_isbn = extract_isbn13(cur.get("isbn") or "")
    p_isbn = extract_isbn13(prev.get("isbn") or "")
    if c_isbn and p_isbn:
        if c_isbn == p_isbn:
            return True
        c_stem = normalize_title_stem(cur.get("title") or "")
        p_stem = normalize_title_stem(prev.get("title") or "")
        c_ed = normalize_edition_key(cur.get("edition") or "")
        p_ed = normalize_edition_key(prev.get("edition") or "")
        return bool(c_stem and c_stem == p_stem and c_ed and p_ed and c_ed == p_ed)
    c_stem = normalize_title_stem(cur.get("title") or "")
    p_stem = normalize_title_stem(prev.get("title") or "")
    if not c_stem or c_stem != p_stem:
        return False
    c_ed = normalize_edition_key(cur.get("edition") or "")
    p_ed = normalize_edition_key(prev.get("edition") or "")
    if c_ed and p_ed and c_ed != p_ed:
        return False
    return True


def compute_year_diff(terms: list[dict[str, Any]]) -> dict[str, Any]:
    if not terms:
        return {"status": "none", "summary": ""}
    if len(terms) == 1 or not terms[1].get("books"):
        return {
            "status": "single_year",
            "summary": f"Offisiell pensumliste for {terms[0]['label']}.",
        }
    cur_books = terms[0]["books"]
    prev_books = terms[1]["books"]
    matched_prev: set[int] = set()
    added = 0
    for cb in cur_books:
        c_isbn = extract_isbn13(cb.get("isbn") or "")
        match_idx = -1
        if c_isbn:
            for i, pb in enumerate(prev_books):
                if i not in matched_prev and extract_isbn13(pb.get("isbn") or "") == c_isbn:
                    match_idx = i
                    break
        if match_idx < 0:
            for i, pb in enumerate(prev_books):
                if i not in matched_prev and books_match_for_diff(cb, pb):
                    match_idx = i
                    break
        if match_idx >= 0:
            matched_prev.add(match_idx)
        else:
            added += 1
    removed = len(prev_books) - len(matched_prev)
    prev_label = terms[1]["label"]
    if added == 0 and removed == 0:
        return {
            "status": "unchanged",
            "summary": f"Samme pensumbøker som i {prev_label} — trygt å kjøpe brukt!",
        }
    return {
        "status": "updated",
        "summary": f"Pensum endret siden {prev_label} ({added} ny, {removed} utgått) — sjekk utgave før du kjøper brukt.",
    }


def merge_curated_oer(live_books: list[dict[str, Any]], existing_books: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Preserve freeOerUrl (and open-access note fallback) from existing curated pensum entries."""
    if not existing_books:
        return live_books
    curated_oer = [b for b in existing_books if isinstance(b, dict) and sanitize_https_url(b.get("freeOerUrl") or "")]
    if not curated_oer:
        return live_books

    for book in live_books:
        b_isbn = extract_isbn13(book.get("isbn") or "")
        b_stem = normalize_title_stem(book.get("title") or "")
        for cur in curated_oer:
            c_isbn = extract_isbn13(cur.get("isbn") or "")
            c_stem = normalize_title_stem(cur.get("title") or "")
            if b_isbn and c_isbn:
                if b_isbn != c_isbn:
                    continue
                matched = True
            elif b_stem and c_stem and (b_stem == c_stem or (len(b_stem) >= 8 and len(c_stem) >= 8 and (b_stem in c_stem or c_stem in b_stem))):
                matched = True
            else:
                matched = False
            if matched:
                if b_isbn and c_isbn and b_isbn == c_isbn:
                    book["freeOerUrl"] = sanitize_https_url(cur["freeOerUrl"])
                elif not sanitize_https_url(book.get("freeOerUrl") or ""):
                    book["freeOerUrl"] = sanitize_https_url(cur["freeOerUrl"])
                if not book.get("note") and cur.get("note"):
                    book["note"] = clean_text(cur["note"], 160)
                break
    return live_books


def compact_book_for_json(book: dict[str, Any], *, minimal: bool = False) -> dict[str, Any]:
    out: dict[str, Any] = {
        "title": book.get("title", ""),
        "author": book.get("author", ""),
        "isbn": book.get("isbn", ""),
        "required": bool(book.get("required", True)),
    }
    if book.get("edition"):
        out["edition"] = book["edition"]
    if book.get("pubYear"):
        out["pubYear"] = book["pubYear"]
    if not minimal:
        if book.get("publisher"):
            out["publisher"] = book["publisher"]
        if book.get("importance"):
            out["importance"] = book["importance"]
        if book.get("note"):
            out["note"] = book["note"]
        if book.get("freeOerUrl"):
            out["freeOerUrl"] = book["freeOerUrl"]
    return out


def extract_major_track_targets(major_tracks_path: Path) -> list[tuple[str, str, str | None]]:
    """Extract unique (inst, code, dbhCode) entries from app/public/js/major-tracks.js."""
    src = major_tracks_path.read_text(encoding="utf-8")
    start = src.index("const MAJOR_TRACKS = [")
    end = src.index("];", start) + 2
    block = src[start:end]

    targets: list[tuple[str, str, str | None]] = []
    seen: set[tuple[str, str]] = set()
    for chunk in re.split(r"\{\s*id:\s*'", block)[1:]:
        m_inst = re.search(r"inst:\s*'(\d+)'", chunk)
        if not m_inst:
            continue
        inst = m_inst.group(1)
        for m in re.finditer(r"\{\s*code:\s*'([^']+)'(?:,\s*dbhCode:\s*'([^']+)')?", chunk):
            code, dbh = m.group(1), m.group(2)
            for c_val in (code, dbh):
                if not c_val:
                    continue
                key = (inst, norm_code(c_val))
                if key not in seen:
                    seen.add(key)
                    targets.append((inst, c_val, dbh if c_val == code else None))
    return targets


def main() -> int:
    repo_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(description="Enrich app/public/emnebase.json with official multi-year pensum lists.")
    parser.add_argument("--emnebase", default=str(repo_root / "app" / "public" / "emnebase.json"))
    parser.add_argument("--major-tracks", default=str(repo_root / "app" / "public" / "js" / "major-tracks.js"))
    parser.add_argument("--dry-run", action="store_true", help="Fetch and report stats without writing emnebase.json")
    args = parser.parse_args()

    emnebase_path = Path(args.emnebase)
    tracks_path = Path(args.major_tracks)

    data = json.loads(emnebase_path.read_text(encoding="utf-8"))
    courses: list[dict[str, Any]] = data.get("courses") or []
    index: dict[tuple[str, str], dict[str, Any]] = {
        (str(c.get("inst") or ""), norm_code(str(c.get("code") or ""))): c
        for c in courses
    }

    track_targets = extract_major_track_targets(tracks_path)
    # Resolve unique matched courses in emnebase.json
    matched_targets: list[tuple[str, str, dict[str, Any]]] = []
    seen_ids: set[str] = set()
    for inst, code, dbh_code in track_targets:
        course = index.get((inst, norm_code(code)))
        if not course and dbh_code:
            course = index.get((inst, norm_code(dbh_code)))
        if not course:
            continue
        cid = str(course.get("id") or f"{inst}:{course.get('code')}")
        if cid in seen_ids:
            continue
        seen_ids.add(cid)
        matched_targets.append((inst, str(course.get("code") or code), course))

    print(
        f"Loaded {len(courses)} courses; {len(track_targets)} unique major-track entries -> "
        f"{len(matched_targets)} matched courses in emnebase.json.",
        file=sys.stderr,
    )

    populated = 0
    multi_year = 0
    preserved_curated = 0
    empty_live = 0

    for idx, (inst, code, course) in enumerate(matched_targets, 1):
        meta = INST_META.get(inst)
        if not meta:
            continue
        existing_pensum = course.get("pensum") if isinstance(course.get("pensum"), list) else []
        res = fetch_bi_pensum(code) if meta["source"] == "talis" else fetch_leganto_pensum(inst, code)
        terms = res.get("terms") or []

        if terms:
            cur_term = terms[0]
            cur_books = merge_curated_oer(cur_term["books"], existing_pensum)
            course["pensum"] = [compact_book_for_json(b, minimal=False) for b in cur_books]
            diff = compute_year_diff(terms)

            pensum_meta: dict[str, Any] = {
                "term": cur_term["label"],
                "diffStatus": diff["status"],
                "source": res["source"],
            }
            if len(terms) >= 2 and terms[1].get("books"):
                prev_term = terms[1]
                course["prevPensum"] = {
                    "term": prev_term["label"],
                    "books": [compact_book_for_json(b, minimal=True) for b in prev_term["books"]],
                }
                pensum_meta["prevTerm"] = prev_term["label"]
                multi_year += 1
            else:
                course.pop("prevPensum", None)

            if diff.get("summary"):
                pensum_meta["diffSummary"] = diff["summary"]
            if res.get("readingListUrl"):
                pensum_meta["readingListUrl"] = res["readingListUrl"]
            course["pensumMeta"] = pensum_meta
            populated += 1
            print(
                f"  [{idx}/{len(matched_targets)}] OK {meta['school']} {code}: "
                f"{len(cur_books)} books ({cur_term['label']}, diff={diff['status']})",
                file=sys.stderr,
            )
        else:
            empty_live += 1
            if existing_pensum:
                preserved_curated += 1
                print(
                    f"  [{idx}/{len(matched_targets)}] KEEP {meta['school']} {code}: "
                    f"preserved {len(existing_pensum)} curated book(s)",
                    file=sys.stderr,
                )
            else:
                print(
                    f"  [{idx}/{len(matched_targets)}] -- {meta['school']} {code}: no public reading list",
                    file=sys.stderr,
                )

    total_with_pensum = sum(1 for c in courses if isinstance(c.get("pensum"), list) and len(c["pensum"]) > 0)
    print(
        f"\nSummary: populated={populated}/{len(matched_targets)} live ({multi_year} multi-year diffs), "
        f"preserved_curated={preserved_curated}, empty_live={empty_live}, total_courses_with_pensum={total_with_pensum}",
        file=sys.stderr,
    )

    if not args.dry_run:
        serialized = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
        emnebase_path.write_text(serialized, encoding="utf-8")
        size_kb = emnebase_path.stat().st_size / 1024.0
        print(f"Wrote {emnebase_path} ({size_kb:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
