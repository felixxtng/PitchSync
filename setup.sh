#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v ffmpeg >/dev/null; then
  echo "FFmpeg missing. On macOS, run: brew install python@3.11 ffmpeg"
  exit 1
fi
if [[ ! -x .venv/bin/python ]]; then
  py=""
  for name in python3.11 python3.12 python3; do
    if command -v "$name" >/dev/null && "$name" -c 'import sys; assert (3,11)<=sys.version_info[:2]<=(3,12)' 2>/dev/null; then
      py="$name"
      break
    fi
  done
  if [[ -z "$py" ]]; then
    echo "Install Python 3.11 or 3.12. On macOS, run: brew install python@3.11"
    exit 1
  fi
  "$py" -m venv .venv
fi
py=.venv/bin/python
"$py" -m pip install --upgrade pip
"$py" -m pip install -r requirements.txt
if [[ "${1:-}" = "--ai" ]]; then
  "$py" -m pip install -r requirements-ai.txt
  "$py" -m backend.models
fi
echo 'PitchSync is ready. Start it with: bash start.sh'
