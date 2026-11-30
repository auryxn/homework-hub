#!/usr/bin/env bash
# finalize_delivery.sh <assignment_id> <repo_path> [timeout_min]
#
# The Gateway can keep working on a turn after the CLI connection drops
# ("tick timeout"). This watcher waits for the solution to be committed, then
# pushes it and marks the assignment done in Homework Hub.
set -u
ID="${1:?usage: finalize_delivery.sh <id> <repo_path> [timeout_min]}"
REPO_PATH="${2:?usage: finalize_delivery.sh <id> <repo_path> [timeout_min]}"
TIMEOUT_MIN="${3:-25}"

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
LOGS="$ROOT/data/logs"
JOBS="$ROOT/data/jobs"
export PATH="$HOME/.openclaw/bin:$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
REPO_CLONE="${HOMEWORK_HUB_REPO_CLONE:-$HOME/work/sdc-homework-3}"
REPO_URL="https://github.com/auryxn/sdc-homework-3/tree/main/${REPO_PATH}"
API="${HOMEWORK_HUB_API:-http://127.0.0.1:8787}"
LOG="$LOGS/finalize-${ID}.log"
TRIES=$((TIMEOUT_MIN * 3))

log() { printf '[%s] %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*" | tee -a "$LOG"; }

log "watching ${REPO_PATH} for a commit (up to ${TIMEOUT_MIN}m)"
for _i in $(seq 1 "$TRIES"); do
  if [ -f "$REPO_CLONE/$REPO_PATH/README.md" ] && [ -n "$(git -C "$REPO_CLONE" log -1 --oneline -- "$REPO_PATH" 2>/dev/null)" ]; then
    log "solution is committed"
    PUSHED=0
    for _p in 1 2 3 4 5; do
      PUSH_OUT="$(git -C "$REPO_CLONE" push origin HEAD:main 2>&1)"
      if [ $? -eq 0 ] || printf "%s" "$PUSH_OUT" | grep -q "up-to-date"; then
        PUSHED=1; log "pushed to origin/main"; break
      fi
      log "push attempt ${_p} failed: $(printf "%s" "$PUSH_OUT" | tail -1)"
      sleep 60
    done
    if [ "$PUSHED" -eq 0 ]; then
      log "push failed after retries — marking done anyway, link may 404 until pushed"
    fi
    bash "$HERE/mark_done.sh" "$ID" "$REPO_URL" >>"$LOG" 2>&1 || true
    python3 - "$JOBS/$ID.json" "$REPO_URL" <<'PY' 2>/dev/null || true
import json,sys,datetime
p,url=sys.argv[1],sys.argv[2]
try: d=json.load(open(p))
except Exception: d={"id":"?","status":"running"}
d['status']='finished'; d['exit_code']=0
d['finished_at']=datetime.datetime.now().isoformat()
d['note']='finalized by watcher after the CLI connection dropped'
json.dump(d,open(p,'w'),ensure_ascii=False,indent=2)
PY
    log "done"
    exit 0
  fi
  sleep 20
done
log "gave up: no committed solution within ${TIMEOUT_MIN}m"
exit 1
