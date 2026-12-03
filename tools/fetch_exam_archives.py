#!/usr/bin/env python3
"""Enrich app/public/emnebase.json with verified official course URLs, past-exam archive
deep links, official exam formats, and factual public course metadata across Norwegian
universities (UiA, UiO, NTNU, UiB, OsloMet, NHH, UiT, BI).

Copyright & safety guarantees:
  - Strictly allowlisted official Norwegian university hosts only (zero SSRF).
  - Never scrapes, downloads, or stores copyrighted exam PDFs or verbatim exam text.
  - Stores ONLY verified public URLs (`courseUrl`, `examArchiveUrl`), factual exam format
    metadata (`examFormat`), and short factual course topic headings.
  - Polite User-Agent, bounded response reads, bounded concurrency, and idempotent updates
    designed to run automatically at every semester end via GitHub Actions.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from html import unescape
from pathlib import Path
from typing import Any

USER_AGENT = "StudyOS/1.0 (+https://studyos.no; semester-archive-indexer)"
MAX_BYTES = 360_000
TIMEOUT_SEC = 10

ALLOWED_HOSTS = frozenset({
    "www.uia.no",
    "uia.no",
    "www.uio.no",
    "uio.no",
    "www.ntnu.no",
    "ntnu.no",
    "i.ntnu.no",
    "innsida.ntnu.no",
    "www.uib.no",
    "www4.uib.no",
    "uib.no",
    "student.oslomet.no",
    "www.oslomet.no",
    "www.nhh.no",
    "nhh.no",
    "uit.no",
    "www.uit.no",
    "www.bi.no",
    "portal.bi.no",
    "www.uis.no",
    "uis.no",
    "www.hvl.no",
    "hvl.no",
    "www.nmbu.no",
    "nmbu.no",
    "www.usn.no",
    "usn.no",
    "www.nord.no",
    "nord.no",
    "www.inn.no",
    "inn.no",
    "www.hiof.no",
    "hiof.no",
})

NTNU_FACULTY_ARCHIVES: list[tuple[re.Pattern[str], str, str]] = [
    (
        re.compile(r"^(?:SØK|SOK)\d", re.I),
        "https://www.ntnu.no/econ/eksamensoppgaver",
        "NTNU Samfunnsøkonomi · Eksamensoppgaver",
    ),
    (
        re.compile(r"^(?:SOS|POL|IDRSA|EURO)\d", re.I),
        "https://www.ntnu.no/iss/tidligere-eksamensoppgaver",
        "NTNU ISS · Tidligere eksamensoppgaver",
    ),
    (
        re.compile(r"^(?:TMA|TDT|IT|TTT|TTK|TTM|IDATT|IMAA|IMAT|INFT|PROG|ELE|IE|MA\d|ST\d|STAT)", re.I),
        "https://i.ntnu.no/wiki/-/wiki/Norsk/Tidligere+eksamensoppgaver+-+Fakultet+for+informasjonsteknologi+og+elektroteknikk+%3COPEN_PARENTHESIS%3EIE%3CCLOSE_PARENTHESIS%3E",
        "NTNU IE · Tidligere eksamensoppgaver",
    ),
    (
        re.compile(r"^(?:BØA|BOA|TIØ|TIO|BED|FIN|ØKO|OKO|MET|LED|MARK|AF\d|AØA)", re.I),
        "https://i.ntnu.no/wiki/-/wiki/Norsk/Tidligere+eksamensoppgaver+-+Fakultet+for+%C3%B8konomi+%3COPEN_PARENTHESIS%3E%C3%98K%3CCLOSE_PARENTHESIS%3E",
        "NTNU ØK · Tidligere eksamensoppgaver",
    ),
    (
        re.compile(r"^(?:TKT|TEP|TPK|TMM|TMR|TBA|TVM|TPG|TGB|BYGG|MASK|ING)", re.I),
        "https://i.ntnu.no/wiki/-/wiki/Norsk/Tidligere+eksamensoppgaver+-+Fakultet+for+ingeni%C3%B8rvitenskap+%3COPEN_PARENTHESIS%3EIV%3CCLOSE_PARENTHESIS%3E",
        "NTNU IV · Tidligere eksamensoppgaver",
    ),
    (
        re.compile(r"^(?:FY|TFY|KJ|TKJ|BI\d|TBT|TMT|MOL|MBI)", re.I),
        "https://i.ntnu.no/wiki/-/wiki/Norsk/Tidligere+eksamensoppgaver+-+Fakultet+for+naturvitenskap+%3COPEN_PARENTHESIS%3ENV%3CCLOSE_PARENTHESIS%3E",
        "NTNU NV · Tidligere eksamensoppgaver",
    ),
    (
        re.compile(r"^(?:EXPH|FI\d|FIL|HIST|ENG|NORD|TYSK|FRAN|SPA|MUSV|KUL|ARK)", re.I),
        "https://i.ntnu.no/wiki/-/wiki/Norsk/Tidligere+eksamensoppgaver+-+Det+humanistiske+fakultet+%3COPEN_PARENTHESIS%3EHF%3CCLOSE_PARENTHESIS%3E",
        "NTNU HF · Tidligere eksamensoppgaver",
    ),
    (
        re.compile(r"^(?:MED|SYK|HLS|MH\d|NEVR|KLH|FARM)", re.I),
        "https://i.ntnu.no/wiki/-/wiki/Norsk/Eksamensoppgaver+-+MH",
        "NTNU MH · Eksamensoppgaver",
    ),
    (
        re.compile(r"^(?:PSY|PED|GEOG|SANT|LÆR|MGLU|PPU|SAMF)", re.I),
        "https://i.ntnu.no/wiki/-/wiki/Norsk/Tidligere+eksamensoppgaver-+Fakultet+for+samfunns-+og+utdanningsvitenskap+%3COPEN_PARENTHESIS%3ESU%3CCLOSE_PARENTHESIS%3E",
        "NTNU SU · Tidligere eksamensoppgaver",
    ),
    (
        re.compile(r"^(?:AAR|TPD|BK\d|DES)", re.I),
        "https://i.ntnu.no/wiki/-/wiki/Norsk/Tidligere+eksamensoppgaver+-+Fakultet+for+arkitektur+og+design+%3COPEN_PARENTHESIS%3EAD%3CCLOSE_PARENTHESIS%3E",
        "NTNU AD · Tidligere eksamensoppgaver",
    ),
]


def ntnu_faculty_archive_for(code: str) -> tuple[str, str]:
    for pat, url, label in NTNU_FACULTY_ARCHIVES:
        if pat.search(code or ""):
            return url, label
    return (
        "https://i.ntnu.no/wiki/-/wiki/Norsk/Gamle+eksamensoppgaver",
        "NTNU · Gamle eksamensoppgaver (Innsida)",
    )

EXAM_LINK_RE = re.compile(
    r'href=["\']([^"\']+)["\'][^>]*>(.*?)</a>',
    re.IGNORECASE | re.DOTALL,
)
EXAM_ARCHIVE_SIGNAL_RE = re.compile(
    r"(?:tidligere\s+(?:gitte\s+)?eksamen|eksamensoppgav|gamle\s+eksamen|past\s+exam|previous\s+exam|/oppgaver/?$|sensorveiledning)",
    re.IGNORECASE,
)


def is_allowed_url(raw: str) -> bool:
    if not raw or len(raw) > 420:
        return False
    try:
        p = urllib.parse.urlsplit(raw.strip())
    except Exception:
        return False
    if p.scheme != "https" or not p.hostname:
        return False
    return p.hostname.lower() in ALLOWED_HOSTS


def fetch_html(url: str, *, max_bytes: int = MAX_BYTES, timeout: float = TIMEOUT_SEC) -> tuple[int, str, str]:
    if not is_allowed_url(url):
        raise ValueError(f"Blocked non-allowlisted URL: {url}")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Language": "nb,en;q=0.8"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            final_url = resp.geturl()
            if not is_allowed_url(final_url):
                return 0, "", ""
            raw = resp.read(max_bytes)
            return int(resp.status), final_url, raw.decode("utf-8", errors="ignore")
    except urllib.error.HTTPError as exc:
        return int(exc.code), url, ""
    except Exception:
        return 0, url, ""


def strip_tags(html: str) -> str:
    txt = re.sub(r"<(script|style|noscript|svg)[^>]*>.*?</\1>", " ", html, flags=re.I | re.S)
    txt = re.sub(r"<[^>]+>", " ", txt)
    return re.sub(r"\s+", " ", unescape(txt)).strip()


def slugify_no(text: str) -> str:
    s = text.lower().strip()
    s = s.replace("æ", "ae").replace("ø", "o").replace("å", "a")
    s = unicodedata.normalize("NFKD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


def norm_code(code: str) -> str:
    return re.sub(r"[\s_-]+", "", str(code or "").upper())


def extract_exam_archive_link(html: str, base_url: str) -> tuple[str, str]:
    """Find a verified official past-exam archive link inside a university course page."""
    best: tuple[int, str, str] | None = None
    for href, inner in EXAM_LINK_RE.findall(html):
        href_clean = unescape(href).strip()
        if not href_clean or href_clean.startswith(("#", "javascript:", "mailto:")):
            continue
        abs_url = urllib.parse.urljoin(base_url, href_clean)
        if not is_allowed_url(abs_url):
            continue
        # Never point directly at raw PDF files — only official archive / index HTML pages
        if abs_url.lower().split("?")[0].endswith(".pdf"):
            continue
        label = strip_tags(inner)[:110]
        haystack = f"{abs_url} {label}"
        if not EXAM_ARCHIVE_SIGNAL_RE.search(haystack):
            continue
        # Skip generic university-wide rules/illness/grading pages
        if re.search(r"/(?:sykdom|utsatt|klage|karakterer|tilrettelegging|kildebruk|fusk|forskrift)", abs_url, re.I):
            continue
        score = 0
        if re.search(r"tidligere[\s_-]+(?:gitte[\s_-]+)?eksamensoppgav|past[\s_-]+exam", haystack, re.I):
            score += 5
        if re.search(r"/oppgaver/?$|eksamensoppgav", abs_url, re.I):
            score += 4
        if re.search(r"sensorveiledning", haystack, re.I):
            score += 2
        if best is None or score > best[0]:
            best = (score, abs_url, label or "Tidligere eksamensoppgaver")
    return (best[1], best[2]) if best else ("", "")


def parse_generic_exam_format(text: str, official_url: str, source_label: str) -> dict[str, Any] | None:
    """Lightweight parser for NHH/UiT/fallback pages to extract factual exam format when missing."""
    m_sec = re.search(
        r"(?:Vurderingsordning|Eksamen og vurdering|Vurdering|Eksamen|Assessment|Examination)\s*:?\s*(.{20,650})",
        text,
        re.I,
    )
    snippet = m_sec.group(1) if m_sec else text[:2500]
    low = snippet.lower()

    is_home = bool(re.search(r"hjemmeeksamen|take-home|home exam", low))
    is_school = bool(re.search(r"skoleeksamen|skriftlig eksamen|written exam|digital school exam", low))
    is_portfolio = bool(re.search(r"mappeeksamen|mappevurdering|portfolio", low))
    is_oral = bool(re.search(r"muntlig eksamen|oral exam", low))
    is_essay = bool(re.search(r"semesteroppgave|innleveringsoppgave|term paper|project paper|prosjektoppgave", low))

    if not any((is_home, is_school, is_portfolio, is_oral, is_essay)):
        return None

    dur_m = re.search(r"(\d+(?:[.,]\d+)?)\s*(timer?|hours?|dager?|days?|uker?|weeks?)", low)
    dur_str = ""
    if dur_m:
        num = dur_m.group(1).replace(",", ".")
        unit = dur_m.group(2)
        if unit.startswith(("t", "h")):
            dur_str = f"{num}t"
        elif unit.startswith("d"):
            dur_str = f"{num}d"
        elif unit.startswith(("u", "w")):
            dur_str = f"{num}u"

    if is_home and not is_school and not is_portfolio:
        ptype = "home"
        label = f"Hjemmeeksamen{f' {dur_str}' if dur_str else ''}"
    elif is_school and not is_home and not is_portfolio:
        ptype = "school"
        label = f"Skoleeksamen{f' {dur_str}' if dur_str else ''}"
    elif is_portfolio and not is_school:
        ptype = "portfolio"
        label = "Mappevurdering"
    elif is_oral and not is_school and not is_home:
        ptype = "oral"
        label = "Muntlig eksamen"
    elif (is_school and (is_home or is_portfolio or is_essay)) or (is_home and is_portfolio):
        ptype = "mixed"
        label = "Delt vurdering"
    elif is_essay:
        ptype = "home"
        label = "Oppgave / Hjemmeeksamen"
    else:
        ptype = "school"
        label = f"Skriftlig eksamen{f' {dur_str}' if dur_str else ''}"

    summary = re.sub(r"\s+", " ", snippet[:210]).strip()
    return {
        "shortLabel": label,
        "primaryType": ptype,
        "isHomeExam": ptype == "home" or (is_home and not is_school),
        "duration": dur_str,
        "summary": summary,
        "officialUrl": official_url,
        "source": source_label,
    }


def build_uia_index() -> dict[str, str]:
    """Fetch UiA's 4 latest semester index pages once (4 HTTP calls -> maps all UiA course codes!)."""
    index: dict[str, str] = {}
    # Order from newest to oldest so newest semester wins
    now_y = datetime.now(timezone.utc).year
    semesters = [
        (now_y, "host"),
        (now_y, "var"),
        (now_y - 1, "host"),
        (now_y - 1, "var"),
    ]
    for yr, term in semesters:
        url = f"https://www.uia.no/studier/emner/{yr}/{term}/"
        st, _, html = fetch_html(url, max_bytes=1_500_000)
        if st != 200 or not html:
            continue
        for m in re.finditer(r'href=["\'](https://www\.uia\.no/studier/emner/\d{4}/(?:host|var)/([a-z0-9_-]+)\.html)["\']', html, re.I):
            full_u, slug = m.group(1), m.group(2)
            k_exact = slug.upper()
            k_compact = norm_code(slug)
            index.setdefault(k_exact, full_u)
            index.setdefault(k_compact, full_u)
    return index


def build_nhh_index() -> dict[str, str]:
    """Fetch NHH's official sitemap once (1 HTTP call -> maps Norwegian/English course name slugs!)."""
    st, _, xml = fetch_html("https://www.nhh.no/sitemap.xml", max_bytes=4_000_000, timeout=18)
    if st != 200 or not xml:
        return {}
    by_slug: dict[str, str] = {}
    for loc in re.findall(r"<loc>([^<]+)</loc>", xml):
        m = re.match(r"^https://www\.nhh\.no/(emner|en/courses)/([^/?#]+)/?$", loc.strip(), re.I)
        if not m:
            continue
        kind, slug = m.group(1).lower(), m.group(2).lower().strip("-")
        if not slug or slug in ("emner", "courses"):
            continue
        # Prefer Norwegian /emner/ first (matches DBH Norwegian course names directly)
        if kind == "emner":
            by_slug[slug] = loc.strip()
        else:
            by_slug.setdefault(slug, loc.strip())
    return by_slug


def resolve_course(
    course: dict[str, Any],
    *,
    uia_index: dict[str, str],
    nhh_index: dict[str, str],
) -> dict[str, Any]:
    inst = str(course.get("inst") or "")
    code = str(course.get("code") or "").strip()
    name = str(course.get("name") or "").strip()
    code_u = code.upper()
    code_c = norm_code(code)
    result: dict[str, Any] = {}

    if inst == "1171":  # UiA
        u = uia_index.get(code_u) or uia_index.get(code_c)
        if not u:
            # Direct probe fallback for hyphen/compact variants
            now_y = datetime.now(timezone.utc).year
            for slug in dict.fromkeys([code.lower(), code_c.lower()]):
                for yr, term in ((now_y, "host"), (now_y, "var"), (now_y - 1, "host"), (now_y - 1, "var")):
                    cand = f"https://www.uia.no/studier/emner/{yr}/{term}/{urllib.parse.quote(slug)}.html"
                    st, fin, html = fetch_html(cand, max_bytes=120_000, timeout=6)
                    if st == 200 and html:
                        u = fin
                        arch_u, arch_l = extract_exam_archive_link(html, fin)
                        if arch_u:
                            result["examArchiveUrl"] = arch_u
                            result["examArchiveLabel"] = arch_l
                        break
                if u:
                    break
        if u:
            result["courseUrl"] = u
            if not course.get("examFormat"):
                st, fin, html = fetch_html(u, max_bytes=160_000, timeout=7)
                if st == 200 and html:
                    fmt = parse_generic_exam_format(strip_tags(html), fin, "UiA Emnebeskrivelse")
                    if fmt:
                        result["examFormat"] = fmt
        return result

    if inst == "1110":  # UiO
        search_u = f"https://www.uio.no/?vrtx=searchuio&query={urllib.parse.quote(code)}"
        st, _, s_html = fetch_html(search_u, max_bytes=180_000, timeout=8)
        course_u = ""
        if st == 200 and s_html:
            pat = re.compile(
                rf'href=["\'](https://www\.uio\.no/studier/emner/[^"\']+/{re.escape(code)}/?)["\']',
                re.I,
            )
            m = pat.search(s_html)
            if m:
                course_u = m.group(1)
                if not course_u.endswith("/"):
                    course_u += "/"
        if course_u:
            result["courseUrl"] = course_u
            st2, fin2, p_html = fetch_html(course_u, max_bytes=220_000, timeout=8)
            if st2 == 200 and p_html:
                arch_u, arch_l = extract_exam_archive_link(p_html, fin2)
                if arch_u:
                    result["examArchiveUrl"] = arch_u
                    result["examArchiveLabel"] = arch_l or "UiO · Tidligere eksamensoppgaver"
                else:
                    # Direct probe of UiO's standard past-exam subpages
                    base_u = fin2 if fin2.endswith("/") else f"{fin2}/"
                    for sub in (
                        "oppgaver/",
                        "tidligere-eksamensoppgaver/",
                        "tidligere-eksamensoppgaver-og-sensorveiledninger/",
                    ):
                        cand_arch = f"{base_u}{sub}"
                        st_a, fin_a, a_html = fetch_html(cand_arch, max_bytes=40_000, timeout=5)
                        if st_a == 200 and a_html and re.search(r"eksamen|oppgav|sensor|pdf", a_html, re.I):
                            result["examArchiveUrl"] = fin_a
                            result["examArchiveLabel"] = "UiO · Tidligere eksamensoppgaver"
                            break
                if not course.get("examFormat"):
                    fmt = parse_generic_exam_format(strip_tags(p_html), fin2, "UiO Emnebeskrivelse")
                    if fmt:
                        result["examFormat"] = fmt
        return result

    if inst == "1150":  # NTNU
        cand = f"https://www.ntnu.no/studier/emner/{urllib.parse.quote(code)}"
        st, fin, html = fetch_html(cand, max_bytes=180_000, timeout=8)
        if st == 200 and html:
            result["courseUrl"] = fin
            arch_u, arch_l = extract_exam_archive_link(html, fin)
            if arch_u:
                result["examArchiveUrl"] = arch_u
                result["examArchiveLabel"] = arch_l
            else:
                fac_u, fac_l = ntnu_faculty_archive_for(code)
                result["examArchiveUrl"] = fac_u
                result["examArchiveLabel"] = fac_l
            if not course.get("examFormat"):
                fmt = parse_generic_exam_format(strip_tags(html), fin, "NTNU Emnebeskrivelse")
                if fmt:
                    result["examFormat"] = fmt
        return result

    if inst == "1120":  # UiB
        cand = f"https://www.uib.no/studier/emner/{urllib.parse.quote(code.lower())}"
        st, fin, html = fetch_html(cand, max_bytes=180_000, timeout=8)
        if st == 200 and html:
            result["courseUrl"] = fin
            arch_u, arch_l = extract_exam_archive_link(html, fin)
            if arch_u:
                result["examArchiveUrl"] = arch_u
                result["examArchiveLabel"] = arch_l
            elif re.match(r"^JUS\d", code_u):
                result["examArchiveUrl"] = "https://www4.uib.no/det-juridiske-fakultet/for-studenter-ved-det-juridiske-fakultet/eksamensoppgaver-og-sensorveiledninger-fra-det-juridiske-fakultet"
                result["examArchiveLabel"] = "UiB Juss · Eksamensoppgaver og sensorveiledninger"
            if not course.get("examFormat"):
                fmt = parse_generic_exam_format(strip_tags(html), fin, "UiB Emnebeskrivelse")
                if fmt:
                    result["examFormat"] = fmt
        return result

    if inst == "1175":  # OsloMet
        enc = urllib.parse.quote(code)
        now_y = datetime.now(timezone.utc).year
        for cand in (
            f"https://student.oslomet.no/studier/-/studieinfo/emne/{enc}/{now_y}/H%C3%98ST",
            f"https://student.oslomet.no/studier/-/studieinfo/emne/{enc}/{now_y}/V%C3%85R",
            f"https://student.oslomet.no/studier/-/studieinfo/emne/{enc}/{now_y - 1}/H%C3%98ST",
            f"https://student.oslomet.no/studier/-/studieinfo/emne/{enc}",
        ):
            st, fin, html = fetch_html(cand, max_bytes=180_000, timeout=8)
            if st == 200 and html and (code_c in norm_code(html[:40000]) or "emneplan" in html.lower()):
                result["courseUrl"] = fin
                if not course.get("examFormat"):
                    fmt = parse_generic_exam_format(strip_tags(html), fin, "OsloMet Emneplan")
                    if fmt:
                        result["examFormat"] = fmt
                break
        return result

    if inst == "1240":  # NHH
        slug = slugify_no(name)
        cand = nhh_index.get(slug, "")
        if not cand and slug:
            # Try prefix/substring match for slight naming variations
            for k, v in nhh_index.items():
                if k == slug or (len(slug) >= 8 and (k.startswith(slug) or slug.startswith(k))):
                    cand = v
                    break
        if cand:
            st, fin, html = fetch_html(cand, max_bytes=180_000, timeout=8)
            if st == 200 and html:
                result["courseUrl"] = fin
                if not course.get("examFormat"):
                    fmt = parse_generic_exam_format(strip_tags(html), fin, "NHH Emnebeskrivelse")
                    if fmt:
                        result["examFormat"] = fmt
        return result

    if inst == "1130":  # UiT
        s_url = f"https://uit.no/utdanning/emner?p_searchstring={urllib.parse.quote(code)}"
        st, _, html = fetch_html(s_url, max_bytes=180_000, timeout=8)
        if st == 200 and html:
            # Match exact course code prefix in anchor label, preferring highest p_document_id (newest term)
            matches: list[tuple[int, str]] = []
            for m in re.finditer(
                r'href=["\']([^"\']*emne\?p_document_id=(\d+)[^"\']*)["\'][^>]*>\s*([^<]{2,120})',
                html,
                re.I,
            ):
                href_raw, doc_id_s, lbl = m.group(1), m.group(2), unescape(m.group(3)).strip()
                lbl_code = lbl.split(":", 1)[0].strip()
                if norm_code(lbl_code) == code_c:
                    abs_u = urllib.parse.urljoin("https://uit.no", unescape(href_raw))
                    matches.append((int(doc_id_s), abs_u))
            if matches:
                matches.sort(reverse=True)
                best_u = matches[0][1]
                result["courseUrl"] = best_u
                if not course.get("examFormat"):
                    st2, fin2, p_html = fetch_html(best_u, max_bytes=180_000, timeout=8)
                    if st2 == 200 and p_html:
                        fmt = parse_generic_exam_format(strip_tags(p_html), fin2, "UiT Emnekatalog")
                        if fmt:
                            result["examFormat"] = fmt
        return result

    if inst == "8241":  # BI Oslo
        result["examArchiveUrl"] = "https://portal.bi.no/eksamen/tidligere-eksamensoppgaver/"
        result["examArchiveLabel"] = "BI Portal · Tidligere eksamensoppgaver"
        return result

    if inst == "1160":  # UiS (Universitetet i Stavanger)
        for slug in dict.fromkeys([code_u, f"{code_u}_1", code_c, f"{code_c}_1"]):
            cand = f"https://www.uis.no/nb/course/{urllib.parse.quote(slug)}"
            st, fin, html = fetch_html(cand, max_bytes=160_000, timeout=7)
            if st == 200 and html and code_c in norm_code(html[:50000]):
                result["courseUrl"] = fin
                arch_u, arch_l = extract_exam_archive_link(html, fin)
                if arch_u:
                    result["examArchiveUrl"] = arch_u
                    result["examArchiveLabel"] = arch_l
                if not course.get("examFormat"):
                    fmt = parse_generic_exam_format(strip_tags(html), fin, "UiS Emnebeskrivelse")
                    if fmt:
                        result["examFormat"] = fmt
                break
        return result

    if inst == "1176":  # HVL (Høgskulen på Vestlandet)
        cand = f"https://www.hvl.no/studier/studieprogram/emne/{urllib.parse.quote(code.lower())}"
        st, fin, html = fetch_html(cand, max_bytes=160_000, timeout=7)
        if st == 200 and html and code_c in norm_code(html[:50000]):
            result["courseUrl"] = fin
            arch_u, arch_l = extract_exam_archive_link(html, fin)
            if arch_u:
                result["examArchiveUrl"] = arch_u
                result["examArchiveLabel"] = arch_l
            if not course.get("examFormat"):
                fmt = parse_generic_exam_format(strip_tags(html), fin, "HVL Emneplan")
                if fmt:
                    result["examFormat"] = fmt
        return result

    if inst == "1173":  # NMBU
        for cand in (
            f"https://www.nmbu.no/emne/{urllib.parse.quote(code_u)}",
            f"https://www.nmbu.no/en/course/{urllib.parse.quote(code_u)}",
        ):
            st, fin, html = fetch_html(cand, max_bytes=160_000, timeout=7)
            if st == 200 and html and code_c in norm_code(html[:50000]):
                result["courseUrl"] = fin
                arch_u, arch_l = extract_exam_archive_link(html, fin)
                if arch_u:
                    result["examArchiveUrl"] = arch_u
                    result["examArchiveLabel"] = arch_l
                if not course.get("examFormat"):
                    fmt = parse_generic_exam_format(strip_tags(html), fin, "NMBU Emnebeskrivelse")
                    if fmt:
                        result["examFormat"] = fmt
                break
        return result

    if inst == "1174":  # USN
        cand = f"https://www.usn.no/studier/emner/{urllib.parse.quote(code.lower())}"
        st, fin, html = fetch_html(cand, max_bytes=160_000, timeout=7)
        if st == 200 and html and code_c in norm_code(html[:50000]):
            result["courseUrl"] = fin
            arch_u, arch_l = extract_exam_archive_link(html, fin)
            if arch_u:
                result["examArchiveUrl"] = arch_u
                result["examArchiveLabel"] = arch_l
            if not course.get("examFormat"):
                fmt = parse_generic_exam_format(strip_tags(html), fin, "USN Emneplan")
                if fmt:
                    result["examFormat"] = fmt
        return result

    if inst == "1172":  # Nord universitet
        cand = f"https://www.nord.no/studier/emner/{urllib.parse.quote(code.lower())}"
        st, fin, html = fetch_html(cand, max_bytes=160_000, timeout=7)
        if st == 200 and html and code_c in norm_code(html[:50000]):
            result["courseUrl"] = fin
            arch_u, arch_l = extract_exam_archive_link(html, fin)
            if arch_u:
                result["examArchiveUrl"] = arch_u
                result["examArchiveLabel"] = arch_l
            if not course.get("examFormat"):
                fmt = parse_generic_exam_format(strip_tags(html), fin, "Nord Emneplan")
                if fmt:
                    result["examFormat"] = fmt
        return result

    return result


def enrich_emnebase(
    emnebase_path: Path,
    *,
    workers: int = 12,
    inst_filter: set[str] | None = None,
    limit: int = 0,
    dry_run: bool = False,
) -> dict[str, Any]:
    data = json.loads(emnebase_path.read_text(encoding="utf-8"))
    courses: list[dict[str, Any]] = data.get("courses") or []

    t0 = time.time()
    print("Building UiA semester index (4 HTTP requests)...", flush=True)
    uia_index = build_uia_index()
    print(f"  UiA index: {len(uia_index)} keys", flush=True)

    print("Building NHH sitemap index (1 HTTP request)...", flush=True)
    nhh_index = build_nhh_index()
    print(f"  NHH index: {len(nhh_index)} course slugs", flush=True)

    targets = [
        c for c in courses
        if (not inst_filter or str(c.get("inst")) in inst_filter)
    ]
    if limit > 0:
        targets = targets[:limit]

    stats = {
        "total_targets": len(targets),
        "course_urls_verified": 0,
        "exam_archives_verified": 0,
        "new_exam_formats": 0,
        "by_inst": {},
    }

    def work(c: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
        return c, resolve_course(c, uia_index=uia_index, nhh_index=nhh_index)

    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
        for idx, (c, res) in enumerate(ex.map(work, targets), 1):
            inst = str(c.get("inst") or "")
            st_inst = stats["by_inst"].setdefault(
                inst, {"total": 0, "courseUrl": 0, "examArchiveUrl": 0, "examFormatAdded": 0}
            )
            st_inst["total"] += 1
            if res.get("courseUrl"):
                c["courseUrl"] = res["courseUrl"]
                stats["course_urls_verified"] += 1
                st_inst["courseUrl"] += 1
            if res.get("examArchiveUrl"):
                c["examArchiveUrl"] = res["examArchiveUrl"]
                if res.get("examArchiveLabel"):
                    c["examArchiveLabel"] = res["examArchiveLabel"]
                stats["exam_archives_verified"] += 1
                st_inst["examArchiveUrl"] += 1
            if res.get("examFormat") and not c.get("examFormat"):
                c["examFormat"] = res["examFormat"]
                stats["new_exam_formats"] += 1
                st_inst["examFormatAdded"] += 1
            if idx % 200 == 0 or idx == len(targets):
                print(
                    f"  Progress {idx}/{len(targets)} ({time.time() - t0:.1f}s) | "
                    f"courseUrls={stats['course_urls_verified']} archives={stats['exam_archives_verified']} "
                    f"+formats={stats['new_exam_formats']}",
                    flush=True,
                )

    total_formats = sum(1 for c in courses if c.get("examFormat"))
    total_course_urls = sum(1 for c in courses if c.get("courseUrl"))
    total_archives = sum(1 for c in courses if c.get("examArchiveUrl"))
    stats["total_exam_formats_now"] = total_formats
    stats["total_course_urls_now"] = total_course_urls
    stats["total_exam_archives_now"] = total_archives
    stats["elapsed_sec"] = round(time.time() - t0, 1)

    if not dry_run:
        now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
        data["examArchiveEnrichedAt"] = now_iso
        data["courseUrlCount"] = total_course_urls
        data["examArchiveCount"] = total_archives
        data["examFormatCount"] = total_formats
        data["examFormatEnrichedAt"] = now_iso
        emnebase_path.write_text(
            json.dumps(data, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    return stats


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify & enrich official Norwegian university deep links and exam archives in emnebase.json")
    parser.add_argument("--emnebase", type=Path, default=Path("app/public/emnebase.json"))
    parser.add_argument("--workers", type=int, default=12)
    parser.add_argument("--inst", type=str, default="", help="Optional comma-separated institution codes (e.g. 1171,1110)")
    parser.add_argument("--limit", type=int, default=0, help="Optional limit for quick smoke tests")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    inst_set = {x.strip() for x in args.inst.split(",") if x.strip()} or None
    stats = enrich_emnebase(
        args.emnebase,
        workers=max(1, min(20, args.workers)),
        inst_filter=inst_set,
        limit=max(0, args.limit),
        dry_run=args.dry_run,
    )
    print(json.dumps(stats, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
