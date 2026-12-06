#!/usr/bin/env python3
"""Seamless 1-command sync from Study-OS git repository -> local Study-OS Desktop installation.

Strictly updates code, public web assets, tools allowlist, docs, examples, and site-pack
while NEVER modifying, deleting, or overwriting `<target>/data/`.

Usage:
  python3 tools/sync_desktop.py
  python3 tools/sync_desktop.py --target "$HOME/Applications/Study-OS-Desktop"
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import shutil
import sys

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_TARGET = Path.home() / "Applications" / "Study-OS-Desktop"

ALLOWED_TOOLS = {"cli.py", "study_os_mcp.py", "study-os-vscode"}
EXCLUDED_DIRS = {".git", "__pycache__", "community", "pdfcraft", ".pytest_cache"}
EXCLUDED_SUFFIXES = {".pyc", ".pyo", ".DS_Store"}

SYNC_ITEMS = [
    "app",
    "tools",
    "docs",
    "examples",
    "site-pack/static-data",
    "site-pack/community.json",
    "Study OS.app",
    "OPEN_STUDY_OS.command",
    "LICENSE",
    "README.md",
    "SECURITY.md",
]


def should_skip(rel: Path) -> bool:
    parts = rel.parts
    if not parts:
        return True
    # Hard safety wall: never touch root personal `data/` (public `app/public/data/grades/` is allowed)
    if parts[0] == "data":
        return True
    if any(p in EXCLUDED_DIRS for p in parts):
        return True
    if any(p.startswith(".") for p in parts):
        return True
    if rel.name == ".DS_Store" or rel.suffix in EXCLUDED_SUFFIXES:
        return True
    if parts[0] == "tools" and (len(parts) < 2 or parts[1] not in ALLOWED_TOOLS):
        return True
    return False


def sync_desktop_install(repo_root: Path, target_dir: Path) -> dict[str, int | str]:
    src_root = Path(repo_root).resolve()
    dst_root = Path(target_dir).expanduser().resolve()
    if src_root == dst_root:
        raise ValueError("Source repository and Desktop target directory cannot be identical.")
    if not (src_root / "app" / "server.py").is_file():
        raise FileNotFoundError(f"Invalid Study-OS repository root: {src_root}")

    dst_root.mkdir(parents=True, exist_ok=True)
    data_guard = dst_root / "data"
    copied = 0
    skipped = 0

    for item_name in SYNC_ITEMS:
        src_item = src_root / item_name
        if not src_item.exists():
            continue
        if src_item.is_file():
            rel = src_item.relative_to(src_root)
            dst_file = (dst_root / rel).resolve()
            if not dst_file.is_relative_to(dst_root) or dst_file == data_guard or data_guard in dst_file.parents:
                raise ValueError(f"Refusing write outside allowed Desktop path: {dst_file}")
            dst_file.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src_item, dst_file)
            if rel.suffix in (".command", ".sh") and sys.platform != "win32":
                os.chmod(dst_file, 0o755)
            copied += 1
            continue

        for src_file in sorted(src_item.rglob("*")):
            if not src_file.is_file():
                continue
            rel = src_file.relative_to(src_root)
            if should_skip(rel):
                skipped += 1
                continue
            dst_file = (dst_root / rel).resolve()
            if not dst_file.is_relative_to(dst_root) or dst_file == data_guard or data_guard in dst_file.parents:
                raise ValueError(f"Refusing write into user data/: {dst_file}")
            dst_file.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src_file, dst_file)
            if (src_file.stat().st_mode & 0o111) and sys.platform != "win32":
                try:
                    os.chmod(dst_file, 0o755)
                except OSError:
                    pass
            copied += 1

    version = ""
    vfile = dst_root / "app" / "VERSION"
    if vfile.is_file():
        version = vfile.read_text(encoding="utf-8").strip()

    return {
        "target": str(dst_root),
        "filesSynced": copied,
        "filesSkipped": skipped,
        "version": version,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Sync Study-OS repo into local Study-OS Desktop install safely.")
    parser.add_argument("--target", default=str(DEFAULT_TARGET), help="Target Study-OS Desktop directory")
    args = parser.parse_args()
    summary = sync_desktop_install(ROOT_DIR, Path(args.target))
    print(
        f"Synced Study-OS Desktop v{summary['version']} -> {summary['target']} "
        f"({summary['filesSynced']} files synced, data/ untouched)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
