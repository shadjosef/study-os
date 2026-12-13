#!/usr/bin/env python3
"""Download and archive a full Study-OS Analytics & Pre-Exam Spike Warehouse snapshot locally.

Usage:
  python3 tools/backup_analytics_warehouse.py [--days 365] [--hours 336] [--out /path/to/dir]

Automatically backfills all historical days in D1 (`web_daily_archive`) on export and saves a
timestamped JSON snapshot (never containing emails, IPs, or session tokens) to OneDrive (when
present) or `~/.study-os-analytics-archive/` for future BI/Pandas/investor/exam-spike analysis.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import urllib.request
from pathlib import Path

DEFAULT_API = "https://shadjosef-study-os.shadjosef-study-os.workers.dev"
TOKEN_PATH = Path.home() / ".config" / "study-os" / "admin-token"


def default_archive_dir() -> Path:
    cloud_root = Path.home() / "Library" / "CloudStorage"
    if cloud_root.exists():
        for entry in sorted(cloud_root.iterdir()):
            if entry.is_dir() and "OneDrive" in entry.name:
                target = entry / "Study-OS" / "analytics-warehouse"
                target.mkdir(parents=True, exist_ok=True)
                return target
    fallback = Path.home() / ".study-os-analytics-archive"
    fallback.mkdir(parents=True, exist_ok=True)
    return fallback


def main() -> int:
    parser = argparse.ArgumentParser(description="Export Study-OS permanent analytics & pre-exam spike warehouse")
    parser.add_argument("--api", default=DEFAULT_API)
    parser.add_argument("--days", type=int, default=365)
    parser.add_argument("--hours", type=int, default=336)
    parser.add_argument("--out", default="")
    args = parser.parse_args()

    if not TOKEN_PATH.exists():
        print(f"ERROR: Missing admin token at {TOKEN_PATH}", file=sys.stderr)
        return 1
    token = TOKEN_PATH.read_text(encoding="utf-8").strip()
    url = f"{args.api.rstrip('/')}/admin/analytics/export?days={args.days}&hours={args.hours}"
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {token}",
            "Origin": "https://studyos.no",
            "User-Agent": "StudyOS-WarehouseBackup/1.0",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        payload = json.loads(resp.read().decode("utf-8"))

    wh = payload.get("warehouse") or payload
    out_dir = Path(args.out).expanduser() if args.out else default_archive_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y-%m-%d_%H%M")
    out_file = out_dir / f"studyos-warehouse-{stamp}.json"
    latest_file = out_dir / "latest.json"
    serialized = json.dumps(wh, indent=2, ensure_ascii=False)
    out_file.write_text(serialized, encoding="utf-8")
    latest_file.write_text(serialized, encoding="utf-8")

    daily = wh.get("dailyArchive") or []
    spike = wh.get("spikeReport") or {}
    mem = wh.get("memberTotals") or {}
    bf = wh.get("backfillStatus") or {}
    print(f"Saved snapshot -> {out_file} ({len(serialized) // 1024} KB)")
    print(f"Members: {mem.get('totalMembers', 0)} | Archived days: {len(daily)} (backfilled={bf.get('dailyArchiveDaysUpserted', 0)})")
    print(f"Spike window ({spike.get('hours', 0)}h): peak_concurrent={spike.get('peakConcurrent', 0)}, peak_working={spike.get('peakWorking', 0)}, hardest_qs={len(spike.get('hardestQuestions') or [])}")
    if daily:
        top_days = sorted(daily, key=lambda d: (d.get("total", 0), d.get("activeSec", 0)), reverse=True)[:5]
        print("Top 5 spike days:")
        for d in top_days:
            print(f"  {d['day']}: {d['total']} visitors ({d['anon']} anon / {d['authed']} authed), {round(d['activeSec']/60, 1)}m active, {d['signedUp']} signups, peak={d.get('peakConcurrent', 0)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
