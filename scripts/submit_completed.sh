#!/usr/bin/env bash
# submit_completed.sh [--turn-in]
#
# Для каждого выполненного задания со ссылкой на репозиторий:
#   - открывает нужное задание в Teams по teams_id,
#   - Attach -> Link -> прикрепляет ссылку,
#   - с --turn-in (или AUTO_TURN_IN=1) нажимает Turn in.
#
# Результаты пишутся в data/submissions.json, чтобы не сдавать дважды.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
export PATH="$HOME/.openclaw/bin:$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

AUTO_TURN_IN="${AUTO_TURN_IN:-0}"
[ "${1:-}" = "--turn-in" ] && AUTO_TURN_IN=1

DATA="$ROOT/data/assignments.json"
SUB="$ROOT/data/submissions.json"
LOG="$ROOT/data/logs/submit.log"
[ -f "$SUB" ] || echo '{}' > "$SUB"
TMP="$(mktemp)"

MODE="dry"
[ "$AUTO_TURN_IN" = "1" ] && MODE="turnin"
FRESH_HOURS="${FRESH_HOURS:-12}"
python3 "$HERE/submit_plan.py" "$DATA" "$SUB" "$ROOT/data/jobs" "$FRESH_HOURS" "$MODE" > "$TMP"
if [ ! -s "$TMP" ]; then
  echo "[submit] nothing to submit" | tee -a "$LOG"
  rm -f "$TMP"
  exit 0
fi

while IFS=$'\t' read -r id teams_id class_id title repo_url; do
  [ -z "$id" ] && continue
  ARGS=""
  [ "$AUTO_TURN_IN" = "1" ] && ARGS="--turn-in"
  echo "[submit] $id -> $repo_url ($ARGS)" | tee -a "$LOG"
  if node "$HERE/teams_submit.mjs" "$id" "$teams_id" "$class_id" "$title" "$repo_url" $ARGS >> "$LOG" 2>&1; then
    python3 - "$SUB" "$id" "$repo_url" "$AUTO_TURN_IN" <<'PY'
import json, sys, datetime
sub, i, url, mode = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
d = json.load(open(sub))
d[i] = {"repo_url": url, "turn_in": mode == "1", "at": datetime.datetime.now().isoformat(timespec="seconds")}
json.dump(d, open(sub, "w"), ensure_ascii=False, indent=2)
PY
  else
    echo "[submit] $id FAILED" | tee -a "$LOG"
  fi
done < "$TMP"
rm -f "$TMP"
echo "[submit] done" | tee -a "$LOG"
