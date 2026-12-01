#!/usr/bin/env bash
# Study-OS 1-Click Linux Launcher
set -u

SOURCE="${BASH_SOURCE[0]}"
while [ -L "$SOURCE" ]; do
  DIR="$(cd -P "$(dirname "$SOURCE")" >/dev/null 2>&1 && pwd)"
  SOURCE="$(readlink "$SOURCE")"
  [[ "$SOURCE" != /* ]] && SOURCE="$DIR/$SOURCE"
done
SCRIPT_DIR="$(cd -P "$(dirname "$SOURCE")" >/dev/null 2>&1 && pwd)"

if [[ ! -f "$SCRIPT_DIR/app/server.py" ]]; then
  echo "Error: Could not find app/server.py next to OPEN_STUDY_OS.sh ($SCRIPT_DIR)." >&2
  echo "Keep OPEN_STUDY_OS.sh inside the extracted Study-OS-Desktop folder." >&2
  exit 1
fi

PYTHON_BIN=""
for candidate in \
  "$(command -v python3 2>/dev/null || true)" \
  "/usr/bin/python3" \
  "/usr/local/bin/python3" \
  "$(command -v python 2>/dev/null || true)"; do
  if [[ -n "$candidate" && -x "$candidate" ]]; then
    if "$candidate" -c 'import sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)' >/dev/null 2>&1 </dev/null; then
      PYTHON_BIN="$candidate"
      break
    fi
  fi
done

if [[ -z "$PYTHON_BIN" ]]; then
  echo "Error: Study-OS requires Python 3.9 or newer." >&2
  echo "Install it via your package manager, for example:" >&2
  echo "  Debian / Ubuntu: sudo apt update && sudo apt install -y python3" >&2
  echo "  Fedora:          sudo dnf install -y python3" >&2
  echo "  Arch:            sudo pacman -S python" >&2
  echo "" >&2
  echo "Tip: You can also install the auto-updating Desktop App directly at https://studyos.no/" >&2
  exit 1
fi

echo "Starting Study-OS from: $SCRIPT_DIR"
echo "Using Python: $PYTHON_BIN"
cd "$SCRIPT_DIR" || exit 1
exec "$PYTHON_BIN" "$SCRIPT_DIR/app/server.py" --open "$@"
