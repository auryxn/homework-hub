#!/usr/bin/env bash
# auto_run_pending.sh — запускает агентов по всем невыполненным заданиям по очереди.
#
#   AUTO_RUN_LIMIT=5   сколько заданий максимум за прогон (0 = без лимита)
#   AUTO_RUN_MIN_DESC  минимальная длина описания, чтобы считать задание понятным
#
# Задания без описания и без вложений пропускаются: агент всё равно откажется.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
API="${HOMEWORK_HUB_API:-http://127.0.0.1:8787}"
LOG="$ROOT/data/logs/auto_run.log"
LIMIT="${AUTO_RUN_LIMIT:-0}"   # 0 = без лимита, делаем все невыполненные
MIN_DESC="${AUTO_RUN_MIN_DESC:-80}"

log() { printf '[%s] %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*" | tee -a "$LOG"; }

log "=== auto run start (limit=$LIMIT) ==="

PLAN="$(curl -s --max-time 10 "$API/api/assignments" | python3 "$HERE/pending_plan.py" "$MIN_DESC")"

if [ -z "$PLAN" ]; then
  log "нет подходящих заданий"
  exit 0
fi

COUNT=0
printf '%s\n' "$PLAN" | while IFS=$'\t' read -r id subject title; do
  [ -z "$id" ] && continue
  COUNT=$((COUNT + 1))
  if [ "$LIMIT" -gt 0 ] && [ "$COUNT" -gt "$LIMIT" ]; then
    log "лимит $LIMIT достигнут — остальные в следующий раз"
    break
  fi
  log "запуск: $id ($subject) — $title"
  bash "$HERE/spawn_agent.sh" "$id" "$subject" "$title" >> "$LOG" 2>&1

  # ждём завершения job (finished/failed), максимум 45 минут
  for _i in $(seq 1 180); do
    sleep 15
    STATUS="$(curl -s --max-time 5 "$API/api/assignments/$id/status" | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d.get("job_status") or "")' 2>/dev/null || true)"
    case "$STATUS" in
      finished|failed) log "$id -> $STATUS"; break ;;
    esac
  done
done

log "=== auto run done ==="
