#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# daily_scan.sh — runs at 21:00 daily via launchd (see setup_wake.sh).
#
# 1. ensures the Homework Hub server is up (best effort),
# 2. runs the Teams desktop-app scanner (scan_teams_app.sh), which uses the
#    installed Microsoft Teams app over CDP and upserts assignments into
#    data/assignments.json,
# 3. logs everything to data/logs/daily_scan.log.
#
# NOTE: requires the new Microsoft Teams desktop app installed and logged in.
# The wrapper starts it with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222
# if CDP is not already available.
# ---------------------------------------------------------------------------
set -u

# launchd starts with a minimal PATH — make node/openclaw reachable.
export PATH="$HOME/.openclaw/bin:$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
LOGS="$ROOT/data/logs"
mkdir -p "$LOGS"

LOG="$LOGS/daily_scan.log"
TS="$(date '+%Y-%m-%dT%H:%M:%S%z')"
API="${HOMEWORK_HUB_API:-http://127.0.0.1:8787}"

log() { printf '[%s] %s\n' "$TS" "$*" | tee -a "$LOG"; }

log "daily scan start"

# 1. Server up? (start if needed)
if ! curl -s --max-time 3 "$API/api/health" >/dev/null 2>&1; then
  log "server not responding — starting it"
  ( cd "$ROOT" && PORT=8787 nohup node server/server.js >>"$LOGS/server.log" 2>&1 & )
  sleep 2
fi
HEALTH="$(curl -s --max-time 3 "$API/api/health" || true)"
log "server health: ${HEALTH:-<unreachable>}"

# 2. Teams desktop-app scan (launches app with CDP if needed).
#    ВАЖНО: только Upcoming и Past due. Вкладку Completed не читаем —
#    там уже сданные задания, и они не должны попадать в работу.
if command -v node >/dev/null 2>&1; then
  SCAN_OUT="$(bash "$HERE/scan_teams_app.sh" --enrich --enrich-limit 20 --files 2>&1)"
  RC=$?
  echo "$SCAN_OUT" >> "$LOG"
  log "scan exit=$RC"
else
  log "node not found — cannot scan"
fi

# 2b. Выполнить все невыполненные задания (AUTO_RUN_PENDING=0 чтобы выключить)
if [ "${AUTO_RUN_PENDING:-1}" = "1" ]; then
  # 2b0. Оценки из Teams (Completed) — только чтение
if [ "${SCAN_GRADES:-1}" = "1" ]; then
  node "$HERE/scan_grades.mjs" >> "$LOG" 2>&1 && log "grades scan ok" || log "grades scan failed"
fi

log "auto run pending assignments"
  bash "$HERE/auto_run_pending.sh" 2>&1 | tail -40 >> "$LOG"
fi

# 2c. Прикрепить ссылки и сдать в Teams (AUTO_TURN_IN=0 чтобы только прикреплять)
log "submit completed (turn_in=${AUTO_TURN_IN:-1})"
AUTO_TURN_IN="${AUTO_TURN_IN:-1}" bash "$HERE/submit_completed.sh" 2>&1 | tail -20 >> "$LOG"

# 3. Summary counts
if [ -f "$ROOT/data/assignments.json" ]; then
  COUNTS="$(python3 - "$ROOT/data/assignments.json" <<'PY' 2>/dev/null || true
import json,sys,collections
d=json.load(open(sys.argv[1]))
c=collections.Counter(a.get('status') for a in d['assignments'])
print('total',len(d['assignments']),dict(c))
PY
)"
  log "counts: ${COUNTS:-<n/a>}"
fi

log "daily scan done"
exit 0

# 3b. Обновить .ics
python3 "$HERE/make_ics.py" 60 >> "$LOG" 2>&1 || true
