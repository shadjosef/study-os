#!/usr/bin/env python3
"""External Production QA & Live Link-Health Verifier for Study-OS.

Audits the deployed production site (https://studyos.no), Cloudflare Community
Worker API, live emnebase.json coverage, and a cross-university sample of
verified official course & past-exam archive links.

Usage:
  python3 tools/external_qa.py
  python3 tools/external_qa.py --site https://studyos.no --sample-per-inst 2
"""

from __future__ import annotations

import argparse
import concurrent.futures
import html as html_lib
import json
import re
import ssl
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from typing import Any

DEFAULT_SITE = "https://studyos.no"
DEFAULT_WORKER = "https://shadjosef-study-os.shadjosef-study-os.workers.dev"
USER_AGENT = "Study-OS-ExternalQA/1.0 (+https://studyos.no/)"

TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
META_DESC_RE = re.compile(
    r'<meta\s+[^>]*name=["\']description["\'][^>]*content=["\']([^"\']*)["\']'
    r'|<meta\s+[^>]*content=["\']([^"\']*)["\'][^>]*name=["\']description["\']',
    re.IGNORECASE,
)
META_ROBOTS_RE = re.compile(
    r'<meta\s+[^>]*name=["\']robots["\'][^>]*content=["\']([^"\']*)["\']'
    r'|<meta\s+[^>]*content=["\']([^"\']*)["\'][^>]*name=["\']robots["\']',
    re.IGNORECASE,
)


def fetch(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: bytes | None = None,
    timeout: float = 15.0,
) -> tuple[int, str, bytes]:
    hdrs = {"User-Agent": USER_AGENT, **(headers or {})}
    req = urllib.request.Request(url, data=body, headers=hdrs, method=method)
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            return resp.status, resp.geturl(), resp.read()
    except urllib.error.HTTPError as exc:
        try:
            payload = exc.read()
        except Exception:
            payload = b""
        return exc.code, url, payload
    except Exception as exc:
        return 0, url, str(exc).encode("utf-8", errors="ignore")


def extract_title(html: str) -> str:
    m = TITLE_RE.search(html)
    return html_lib.unescape(re.sub(r"\s+", " ", m.group(1)).strip()) if m else ""


def extract_meta(regex: re.Pattern[str], html: str) -> str:
    m = regex.search(html)
    if not m:
        return ""
    return html_lib.unescape((m.group(1) or m.group(2) or "").strip())


def run_qa(site: str, worker: str, sample_per_inst: int) -> tuple[list[str], list[str], dict[str, Any]]:
    site = site.rstrip("/")
    worker = worker.rstrip("/")
    passes: list[str] = []
    failures: list[str] = []
    summary: dict[str, Any] = {}

    def check(cond: bool, ok_msg: str, fail_msg: str) -> None:
        if cond:
            passes.append(ok_msg)
        else:
            failures.append(fail_msg)

    # 1. Core public pages & SEO metadata
    core_pages = [
        "/",
        "/emnebase.html",
        "/tidligere-eksamener.html",
        "/uni/uia.html",
        "/wiseflow-practice.html",
        "/bi-oslo.html",
        "/norsk.html",
        "/gpa-calculator.html",
        "/exchange-gpa-converter.html",
        "/python-sandbox.html",
        "/grades/index.html",
        "/grades/ca/ubc.html",
        "/grades/us/uiuc.html",
        "/grades/de/index.html",
        "/grades/nl/index.html",
        "/grades/au/index.html",
    ]
    for path in core_pages:
        code, _, raw = fetch(f"{site}{path}")
        html = raw.decode("utf-8", errors="replace")
        title = extract_title(html)
        desc = extract_meta(META_DESC_RE, html)
        check(code == 200, f"GET {path} -> 200", f"GET {path} -> HTTP {code}")
        check(
            bool(title) and len(title) <= 65,
            f"{path} title OK ({len(title)} chars)",
            f"{path} title invalid ({len(title)} chars): {title!r}",
        )
        check(
            bool(desc) and len(desc) <= 165,
            f"{path} description OK ({len(desc)} chars)",
            f"{path} description invalid ({len(desc)} chars)",
        )
        if path == "/":
            check(
                "data-nosnippet" in html,
                "Home HTML contains data-nosnippet guards",
                "Home HTML missing data-nosnippet guards",
            )
            check(
                "exam-pdf-parser.js" in html,
                "Home HTML loads exam-pdf-parser.js (Layer 2)",
                "Home HTML missing exam-pdf-parser.js script tag",
            )
            check(
                "favicon-48-v3.png" in html,
                "Home HTML references circular v3 favicon",
                "Home HTML missing v3 favicon reference",
            )
        if path == "/uni/uia.html":
            check(
                "emnebase.html" in html,
                "/uni/uia.html links internally to emnebase.html",
                "/uni/uia.html missing internal link to emnebase.html",
            )

    # 2. Noindex legal pages
    for legal_path in ("/terms.html", "/privacy.html"):
        code, _, raw = fetch(f"{site}{legal_path}")
        html = raw.decode("utf-8", errors="replace")
        robots = extract_meta(META_ROBOTS_RE, html).lower()
        check(
            code == 200 and "noindex" in robots,
            f"{legal_path} returns 200 with noindex ({robots})",
            f"{legal_path} missing noindex (HTTP {code}, robots={robots!r})",
        )

    # 3. Sitemap, robots, llms.txt, v3 favicon
    for asset_path in ("/robots.txt", "/llms.txt", "/pwa/favicon-48-v3.png"):
        code, _, raw = fetch(f"{site}{asset_path}")
        check(
            code == 200 and len(raw) > 20,
            f"Asset {asset_path} -> 200 ({len(raw)} bytes)",
            f"Asset {asset_path} failed (HTTP {code})",
        )

    sm_code, _, sm_raw = fetch(f"{site}/sitemap.xml")
    sm_urls: list[str] = []
    if sm_code == 200:
        try:
            root = ET.fromstring(sm_raw.decode("utf-8"))
            sm_urls = [
                el.text.strip()
                for el in root.findall(".//{http://www.sitemaps.org/schemas/sitemap/0.9}loc")
                if el.text
            ]
        except Exception as exc:
            failures.append(f"sitemap.xml XML parse error: {exc}")
    check(
        sm_code == 200 and len(sm_urls) >= 20,
        f"sitemap.xml -> 200 with {len(sm_urls)} URLs",
        f"sitemap.xml invalid (HTTP {sm_code}, {len(sm_urls)} URLs)",
    )
    check(
        any(u.endswith("/emnebase.html") for u in sm_urls),
        "sitemap.xml includes /emnebase.html",
        "sitemap.xml missing /emnebase.html",
    )
    check(
        not any(u.endswith("/terms.html") or u.endswith("/privacy.html") for u in sm_urls),
        "sitemap.xml excludes legal noindex pages",
        "sitemap.xml still contains terms.html or privacy.html",
    )

    # 4. Live emnebase.json coverage & external university link spot-check
    eb_code, _, eb_raw = fetch(f"{site}/emnebase.json")
    eb_courses: list[dict[str, Any]] = []
    if eb_code == 200:
        try:
            eb_data = json.loads(eb_raw.decode("utf-8"))
            eb_courses = eb_data.get("courses", []) if isinstance(eb_data, dict) else []
        except Exception as exc:
            failures.append(f"emnebase.json JSON parse error: {exc}")
    with_course_url = sum(1 for c in eb_courses if c.get("courseUrl"))
    with_archive_url = sum(1 for c in eb_courses if c.get("examArchiveUrl"))
    with_format = sum(1 for c in eb_courses if c.get("examFormat"))
    summary["emnebase"] = {
        "totalCourses": len(eb_courses),
        "verifiedCourseUrls": with_course_url,
        "verifiedExamArchiveUrls": with_archive_url,
        "examFormats": with_format,
    }
    check(
        len(eb_courses) >= 1500 and with_course_url >= 1100 and with_archive_url >= 450,
        f"Live emnebase.json OK ({len(eb_courses)} courses · {with_course_url} courseUrls · {with_archive_url} examArchives · {with_format} formats)",
        f"Live emnebase.json below threshold (courses={len(eb_courses)}, courseUrls={with_course_url}, archives={with_archive_url})",
    )

    # Cross-university live URL spot-check
    if eb_courses and sample_per_inst > 0:
        by_inst: dict[str, list[dict[str, Any]]] = {}
        for c in eb_courses:
            inst = str(c.get("inst") or "")
            url = c.get("examArchiveUrl") or c.get("courseUrl") or ""
            if inst and url.startswith("https://"):
                by_inst.setdefault(inst, []).append(c)

        sample_targets: list[tuple[str, str, str]] = []
        for inst, items in sorted(by_inst.items()):
            for item in items[:sample_per_inst]:
                url = item.get("examArchiveUrl") or item.get("courseUrl")
                sample_targets.append((inst, str(item.get("code") or ""), str(url)))

        def _probe(t: tuple[str, str, str]) -> tuple[str, str, str, int]:
            inst, code_s, url = t
            st, _, _ = fetch(url, timeout=12.0)
            return inst, code_s, url, st

        ok_links = 0
        bad_links: list[str] = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
            for inst, code_s, url, st in ex.map(_probe, sample_targets):
                if 200 <= st < 400:
                    ok_links += 1
                else:
                    bad_links.append(f"{inst}/{code_s} ({st}): {url}")
        summary["uniSample"] = {"checked": len(sample_targets), "ok": ok_links, "bad": bad_links}
        check(
            ok_links >= max(1, len(sample_targets) - 1),
            f"Live Norwegian uni link spot-check OK ({ok_links}/{len(sample_targets)} HTTP 200 across {len(by_inst)} schools)",
            f"Uni link spot-check failures ({ok_links}/{len(sample_targets)}): {bad_links}",
        )

    # 5. Cloudflare Community Worker checks (Layers 1 + 3)
    origin_hdr = {"Origin": site}
    lb_code, _, lb_raw = fetch(f"{worker}/leaderboard/public", headers=origin_hdr)
    check(
        lb_code == 200 and b'"ranks"' in lb_raw,
        "Worker GET /leaderboard/public -> 200",
        f"Worker GET /leaderboard/public failed (HTTP {lb_code})",
    )

    c_code, _, c_raw = fetch(f"{worker}/courses", headers=origin_hdr)
    courses_ok = False
    if c_code == 200:
        try:
            c_json = json.loads(c_raw.decode("utf-8"))
            courses_ok = isinstance(c_json.get("courses"), list)
            summary["workerCourses"] = len(c_json.get("courses", []))
        except Exception:
            courses_ok = False
    check(
        courses_ok,
        f"Worker GET /courses -> 200 ({summary.get('workerCourses', 0)} community courses)",
        f"Worker GET /courses failed (HTTP {c_code})",
    )

    ef_code, _, ef_raw = fetch(
        f"{worker}/courses/exam-format?inst=1171&code=EX-100",
        headers=origin_hdr,
    )
    check(
        ef_code == 200 and b"uia.no" in ef_raw,
        "Worker GET /courses/exam-format?inst=1171&code=EX-100 -> 200 (UiA resolver)",
        f"Worker GET /courses/exam-format failed (HTTP {ef_code})",
    )

    bp_code, _, _ = fetch(
        f"{worker}/courses/blueprint",
        method="POST",
        headers={**origin_hdr, "Content-Type": "application/json"},
        body=b'{"school":"UiA","code":"BED-100","blueprint":{}}',
    )
    check(
        bp_code == 401,
        "Worker POST /courses/blueprint -> 401 unauthenticated (endpoint live & auth-protected)",
        f"Worker POST /courses/blueprint unexpected HTTP {bp_code} (expected 401)",
    )

    return passes, failures, summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Study-OS External Production QA")
    parser.add_argument("--site", default=DEFAULT_SITE)
    parser.add_argument("--worker", default=DEFAULT_WORKER)
    parser.add_argument("--sample-per-inst", type=int, default=2)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    passes, failures, summary = run_qa(args.site, args.worker, args.sample_per_inst)
    if args.json:
        print(json.dumps({"passes": passes, "failures": failures, "summary": summary}, indent=2))
    else:
        print(f"=== Study-OS External QA ({args.site}) ===")
        for msg in passes:
            print(f"  [PASS] {msg}")
        for msg in failures:
            print(f"  [FAIL] {msg}")
        print(f"\nResult: {len(passes)} passed, {len(failures)} failed")
    return 0 if not failures else 1


if __name__ == "__main__":
    sys.exit(main())
