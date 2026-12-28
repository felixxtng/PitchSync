#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ ! -x .venv/bin/python ]]; then
  echo 'First run: bash setup.sh --ai'
  exit 1
fi
exec .venv/bin/python run.py
