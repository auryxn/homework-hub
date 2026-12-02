#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# spawn_agent.sh <assignment_id> <subject> <title>
#
# Launched detached by the Homework Hub server when the user clicks
# "Начать выполнять". Runs a real OpenClaw subject agent that:
#   1. reads + solves the assignment,
#   2. commits the result to sdc-homework-3/<subject-folder>/<slug>/,
#   3. marks the assignment done in Homework Hub (+ repo link),
#   4. notifies the user on Telegram.
#
# Progress is streamed to data/logs/agent-<id>.log (the UI tails it), and the
# job file data/jobs/<id>.json is updated with pid/session/finish info.
# ---------------------------------------------------------------------------
set -u

ID="${1:?usage: spawn_agent.sh <id> <subject> <title>}"
SUBJECT="${2:-unknown}"
DESC="${3:-}"

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
LOGS="$ROOT/data/logs"
JOBS="$ROOT/data/jobs"
mkdir -p "$LOGS" "$JOBS"

LOG="$LOGS/agent-${ID}.log"
JOB="$JOBS/${ID}.json"
QUEUE="$ROOT/data/agent-queue.txt"
API="${HOMEWORK_HUB_API:-http://127.0.0.1:8787}"
TS="$(date '+%Y-%m-%dT%H:%M:%S%z')"

log() { printf '[%s] %s\n' "$TS" "$*"; echo; }

log "=== agent start id=${ID} subject=${SUBJECT} ==="
log "title: ${DESC}"

# Subject -> repo folder (keep in sync with server.js SUBJECTS + README).
case "$SUBJECT" in
  "Basics of IP Law")      FOLDER="basics-of-ip-law" ;;
  "OS And Syst Software")  FOLDER="os-and-syst-software" ;;
  "Machine Learning")      FOLDER="machine-learning" ;;
  "Soft Engineering")      FOLDER="soft-engineering" ;;
  "Multithread Java")      FOLDER="multithread-java" ;;
  *)                       FOLDER="$(printf '%s' "$SUBJECT" | tr 'A-Z ' 'a-z-' | tr -cd 'a-z0-9-')" ;;
esac
REPO_PATH="${FOLDER}/${ID}"
REPO_URL="https://github.com/auryxn/sdc-homework-3/tree/main/${REPO_PATH}"
log "repo_path: ${REPO_PATH}"

# Single working copy of the solutions repo. Agents must use exactly this path,
# otherwise they invent their own clones (e.g. the stale ~/.tmp-sdc-hw).
REPO_CLONE="${HOMEWORK_HUB_REPO_CLONE:-$HOME/work/sdc-homework-3}"
export PATH="$HOME/.openclaw/bin:$HOME/.local/bin:$PATH"
if [ -d "$REPO_CLONE/.git" ]; then
  git -C "$REPO_CLONE" pull --ff-only --quiet >/dev/null 2>&1 || true
else
  mkdir -p "$(dirname "$REPO_CLONE")"
  git clone https://github.com/auryxn/sdc-homework-3.git "$REPO_CLONE" >/dev/null 2>&1 || true
fi
log "repo_clone: ${REPO_CLONE}"

printf '%s\t%s\t%s\t%s\n' "$TS" "$ID" "$SUBJECT" "$REPO_PATH" >> "$QUEUE"

# --- Real OpenClaw agent invocation ----------------------------------------
SESSION_KEY="agent:main:subject-${FOLDER}"
HERE_ROOT="$(cd "$ROOT/.." && pwd)"

# --- attachments from Teams / uploads (paths passed by the server) ----------
FILES_JSON="${HOMEWORK_HUB_FILES:-[]}"
FILES_BLOCK="$(printf '%s' "$FILES_JSON" | node -e '
let raw="";process.stdin.on("data",d=>raw+=d).on("end",()=>{
  let list=[];try{list=JSON.parse(raw||"[]")}catch(_){}
  if(!Array.isArray(list)||!list.length){console.log("(вложений нет)");return}
  console.log(list.map(f=>"- "+f.path+"  ("+Math.round((f.size||0)/1024)+" КБ)").join("\n"));
});' 2>/dev/null)"
[ -z "$FILES_BLOCK" ] && FILES_BLOCK="(вложений нет)"
DESCRIPTION_TEXT="${HOMEWORK_HUB_DESC:-<пусто>}"
DUE_TEXT="${HOMEWORK_HUB_DUE:-не указан}"
POINTS_TEXT="${HOMEWORK_HUB_POINTS:-не указаны}"

# Java-задания: код в репозиторий обязателен (правило Лёши от 2026-10-23).
case "$SUBJECT" in
  *"Java"*) CODE_RULE="2a) ОБЯЗАТЕЛЬНО для Java: в папку задания кладётся не только README.md, но и файл(ы) с кодом (.java) — или архив проекта (.zip). Код должен быть рабочим и компилироваться (javac). В README — как запустить и пример вывода." ;;
  *)          CODE_RULE="2a) Код добавляй только если задание этого требует." ;;
esac

log "attachments: $(printf '%s' "$FILES_BLOCK" | head -20)"

read -r -d '' PROMPT <<PROMPT_EOF
Ты — предметный агент по "${SUBJECT}" в системе Homework Hub. Выполни задание полностью и самостоятельно, от начала до конца.

ЗАДАНИЕ (id=${ID})
Название: ${DESC}
Предмет: ${SUBJECT}
Дедлайн: ${DUE_TEXT}
Баллы: ${POINTS_TEXT}

ОПИСАНИЕ ЗАДАНИЯ (из Teams):
${DESCRIPTION_TEXT}

ВЛОЖЕНИЯ — ОБЯЗАТЕЛЬНО прочитай их ПЕРЕД решением (это файлы задания из Teams/загрузок пользователя):
${FILES_BLOCK}

ЧТЕНИЕ ФАЙЛОВ:
- .md / .txt / .csv — просто прочитай файл (read tool / cat).
- .pdf — pdftotext НЕ УСТАНОВЛЕН. Используй: /tmp/pdfenv/bin/python -c "from pypdf import PdfReader; r=PdfReader('ПУТЬ'); print('\n'.join(p.extract_text() or '' for p in r.pages))"  (готовый venv с pypdf уже есть). Если venv пропал — python3 -m venv /tmp/pdfenv && /tmp/pdfenv/bin/pip install pypdf.

Требования, критерии оценки и данные для решения бери в первую очередь из вложений и описания выше; они главнее твоих общих предположений о задании. Если вложение противоречит названию задания — приоритет у вложения. Если файл не читается — скажи об этом в итоге, а не игнорируй молча.

СТИЛЬ (ОБЯЗАТЕЛЬНО): прочитай сначала ${HERE_ROOT}/homework-hub/agents-subjects/STYLE.md и строго следуй ему. Кратко: масштаб решения = вес задания. Это студенческая работа, она должна выглядеть так, будто её сделал прилежный студент. НЕ переусложняй.

ТРЕБОВАНИЯ:
0) Если ОПИСАНИЕ ЗАДАНИЯ пустое и вложений нет — НЕ выдумывай задание. Остановись, верни короткий отчёт «нет описания/вложений», не коммить и не вызывай mark_done.
1) Изучи задание и подготовь решение, адекватное его объёму. Для простого концептуального задания (5-10 баллов) — ~1 страница текста и максимум 1-2 небольшие диаграммы. Код добавляй ТОЛЬКО если задание прямо требует написать код. Не делай папки diagrams/assets с рендером, mindmap, sequence+deployment+value и т.п. для простых заданий.
2) Соблюдай единый стиль всех решений. Рабочая копия репозитория sdc-homework-3: ${REPO_CLONE} — работай ТОЛЬКО в ней, другие клоны не создавай. Создай папку "${REPO_PATH}/" и положи туда README.md (задание + ответ по пунктам). Лишние файлы — только если их требует задание.
${CODE_RULE}
2b) Если в задании есть «Ask ChatGPT ... Share the result to chat», сгенерируй сам ответ, который дал бы ChatGPT, и добавь его в README отдельным блоком «ChatGPT result (for the assignment chat)». В Teams/чат ничего не отправляй — это делает пользователь.
Решение согласовано с другими заданиями: не дублируй, следи за консистентностью.
3) Закоммить и запушь в репо sdc-homework-3 https://github.com/auryxn/sdc-homework-3.git из ${REPO_CLONE} (gh авторизован под auryxn, лежит в $HOME/.openclaw/bin/gh). Целевая папка: ${REPO_PATH}/.
4) Обнови статус задания в Homework Hub. Вызови: bash ${HERE}/mark_done.sh "${ID}" "${REPO_URL}" (или POST ${API}/api/assignments/${ID}/done с {"repo_url":"${REPO_URL}"}). Это переведёт карточку в статус "Выполнено" и привяжет ссылку.
5) Верни короткий итог (5-8 строк) и ссылку на папку задания в репозитории.
PROMPT_EOF

log "launching openclaw agent (session=${SESSION_KEY})"
START_MS=$(date +%s)

# Run the real agent detached-friendly; capture its JSON result in the log.
# The Hub may be started from an OpenClaw exec session; clear the nested-exec marker.
unset OPENCLAW_SHELL OPENCLAW_CLI
cd "$HERE_ROOT" && openclaw agent \
  --session-key "$SESSION_KEY" \
  --model "${HOMEWORK_AGENT_MODEL:-deepseek/deepseek-flash}" \
  --message "$PROMPT" \
  --timeout 1800 \
  --channel telegram --deliver --reply-to "${HOMEWORK_HUB_TG_TARGET:-1139547914}" \
  --json > "$LOG.agent.json" 2>&1
RC=$?
END_MS=$(date +%s)
DUR=$((END_MS - START_MS))

# Merge the agent's own JSON result into the log for a readable terminal view.
if [ -f "$LOG.agent.json" ]; then
  log "--- agent result (exit=${RC}, ${DUR}s) ---"
  cat "$LOG.agent.json" >> "$LOG"
  rm -f "$LOG.agent.json"
fi

log "=== agent finished id=${ID} exit=${RC} dur=${DUR}s ==="

# The CLI connection can drop (gateway "tick timeout") while the Gateway keeps
# running the turn. Do not trust the exit code alone: wait for a committed
# solution before declaring failure.
delivered() {
  [ -f "$REPO_CLONE/$REPO_PATH/README.md" ] || return 1
  [ -n "$(git -C "$REPO_CLONE" log -1 --oneline -- "$REPO_PATH" 2>/dev/null)" ] || return 1
  return 0
}
DELIVERED=0
if delivered; then DELIVERED=1; fi
if [ "$DELIVERED" -eq 0 ] && [ "$RC" -ne 0 ]; then
  log "agent CLI exited rc=${RC}; the Gateway may still be finishing this turn — watching for a committed solution (up to 20 min)"
  for _i in $(seq 1 60); do
    sleep 20
    if delivered; then DELIVERED=1; log "solution committed after $((_i * 20))s of watching"; break; fi
  done
fi
if [ "$RC" -ne 0 ] && [ "$DELIVERED" -eq 1 ]; then
  log "agent exited rc=${RC} but ${REPO_PATH} is committed — treating as delivered"
fi

# --- Write finish info back into the job file ------------------------------
if [ -f "$JOB" ]; then
  python3 - "$JOB" "$RC" "$DUR" "$DELIVERED" <<'PY' 2>/dev/null || true
import json,sys,datetime
p,rc,dur,delivered=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),sys.argv[4]=='1'
try: d=json.load(open(p))
except Exception: d={}
d['status']='finished' if (rc==0 or delivered) else 'failed'
d['exit_code']=rc
d['duration_s']=dur
d['finished_at']=datetime.datetime.now().isoformat()
json.dump(d,open(p,'w'),ensure_ascii=False,indent=2)
PY
fi

# --- Safety net: if agent didn't mark done, still surface the repo link -----
if [ "$RC" -eq 0 ] || [ "$DELIVERED" -eq 1 ]; then
  STATUS="$(curl -s --max-time 5 "$API/api/assignments/${ID}" | python3 -c 'import json,sys;print(json.load(sys.stdin).get("status",""))' 2>/dev/null || true)"
  if [ "$STATUS" != "done" ]; then
    log "agent did not mark done (status=${STATUS}); marking done with repo link"
    bash "$HERE/mark_done.sh" "$ID" "$REPO_URL" >> "$LOG" 2>&1 || true
  fi
fi

exit 0
