#!/usr/bin/env bash
# Scan Teams Assignments through the Microsoft Teams desktop app.
# Requires the new Teams app installed at /Applications/Microsoft Teams.app.
set -u
# launchd runs with a minimal PATH; keep node from ~/.local/bin reachable.
export PATH="$HOME/.openclaw/bin:$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
HERE="$(cd "$(dirname "$0")" && pwd)"
CDP="http://127.0.0.1:9222"

if ! curl -s --max-time 2 "$CDP/json/version" >/dev/null 2>&1; then
  echo "[teams-app] starting Microsoft Teams with CDP..."
  if pgrep -x MSTeams >/dev/null 2>&1; then
    osascript -e 'tell application "Microsoft Teams" to quit' >/dev/null 2>&1 || true
    sleep 4
  fi
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9222"     nohup "/Applications/Microsoft Teams.app/Contents/MacOS/MSTeams" >/tmp/teams-app-cdp.log 2>&1 &
  # Teams needs a while to boot and open the CDP port; wait up to ~60s.
  for _i in $(seq 1 12); do
    sleep 5
    curl -s --max-time 2 "$CDP/json/version" >/dev/null 2>&1 && break
  done
fi

if ! curl -s --max-time 2 "$CDP/json/version" >/dev/null 2>&1; then
  echo "[teams-app] CDP is not available on :9222"
  exit 1
fi

WITH_FILES=0
for arg in "$@"; do
  [ "$arg" = "--files" ] && WITH_FILES=1
done

node "$HERE/teams_app_cdp.mjs" ensure-assignments || exit 1
CDP_URL="$CDP" node "$HERE/scan_teams.mjs" "$@"
RC=$?
if [ "$WITH_FILES" = "1" ] && [ "$RC" -eq 0 ]; then
  node "$HERE/download_teams_files.mjs"
  if [ -x "$HOME/.openclaw/workspace/.venv-pdf/bin/python" ]; then
    "$HOME/.openclaw/workspace/.venv-pdf/bin/python" "$HERE/enrich_descriptions_from_files.py"
  elif command -v python3 >/dev/null 2>&1; then
    python3 "$HERE/enrich_descriptions_from_files.py"
  fi
fi
exit "$RC"
