# Homework Hub

> Часть портфолио: [auryxn.codes](https://auryxn.codes) — репозиторий сайта [site-admin](https://github.com/auryxn/site-admin).

> Локальное веб-приложение для управления учебными заданиями из Microsoft Teams: сводит все дедлайны в одну доску и автоматически запускает агентов, которые решают задания.

## Что это (простыми словами)

Homework Hub — это лёгкий локальный сервер и веб-страница, которые собирают все твои задания из Microsoft Teams в один понятный список и помогают их выполнять.

- **Сбор заданий.** Скрипт-сканер раз в день (в 21:00) подключается к уже открытому в браузере Teams (через CDP), вытаскивает задания из вкладок «предстоящие / просроченные / выполненные» и сохраняет их в локальный JSON-файл.
- **Доска.** В браузере на `http://127.0.0.1:8787` видно карточки заданий: по дедлайну и по статусу, отдельная вкладка «просрочено». У каждого задания — своя страница с описанием, файлами и ссылкой на исходник в Teams.
- **Выполнение через агента.** Кнопка «Начать выполнять» запускает в фоне настоящего OpenClaw-агента по предмету: он читает задание, готовит решение, коммитит и пушит его в репозиторий `sdc-homework-3`, после чего помечает задание выполненным и присылает уведомление в Telegram. Прогресс агента транслируется прямо в интерфейс (лог в реальном времени).

Для кого: студент, у которого задания размазаны по Teams и который хочет видеть дедлайны в одном месте и частично автоматизировать выполнение.

## Возможности (реальные фичи)

- **Веб-доска заданий:** группировка по дате дедлайна и по статусу, вкладка просроченных, поиск/детали на отдельной странице.
- **Статусы:** `not_started` (не начато), `in_progress` (в работе), `done` (выполнено); «просрочено» вычисляется на лету (дедлайн прошёл, а статус не `done`).
- **Единый источник правды:** `data/assignments.json` — задания, статус, предмет, дедлайн, баллы, файлы, ссылка на репозиторий.
- **Автоматический скан Teams** (`scripts/scan_teams_app.sh`) через **приложение Microsoft Teams** (CDP `:9222`), с распознаванием предмета по названию курса/задания; браузерный `scan_teams.mjs` остаётся запасным вариантом.
- **Запуск агента-исполнителя** (`scripts/spawn_agent.sh`) — реальный OpenClaw-агент с сессией по предмету; прогресс стримится в `data/logs/agent-<id>.log`, статус — в `data/jobs/<id>.json`.
- **Потоковый лог агента** в UI (`/api/assignments/:id/log?stream=1`, SSE) и живой статус (`/api/assignments/:id/status`).
- **Агент учитывает вложения:** при нажатии «Начать выполнять» сервер передаёт исполнителю название, дедлайн, баллы, полное описание и список прикреплённых файлов с абсолютными путями; в промпте отдельно указано читать их ДО решения.
- **Файлы:** на странице задания — «＋ Добавить файлы» (выбор или drag&drop, несколько сразу), скачивание и удаление; файлы лежат в `data/files/<id>/`.
- **Кнопки на карточке:** «Начать выполнять», «Отметить выполненным» (с привязкой ссылки на репозиторий), **«✎ Редактировать»** — встроенный редактор прямо на странице задания (название, предмет, курс, дедлайн, баллы, статус, описание, ссылки на репозиторий и Teams), сброс, удаление, скачивание лога.
- **Профили предметов** (`agents-subjects/*.md`) — контекст, заметки и единый гайд по стилю решений (`STYLE.md`: соразмерность усилий заданию, без кода для теоретических задач).
- **Расписание:** launchd-задача `com.auryxn.homeworkhub` запускает `daily_scan.sh` ежедневно в 21:00; `setup_wake.sh` готовит plist и подсказки `pmset` для пробуждения Mac.

## Стек

- **Backend:** Node.js без внешних зависимостей — только стандартная библиотека (`http`, `fs/promises`, `child_process`), JSON-хранилище с атомарной записью (temp-файл + `rename`).
- **Frontend:** статический HTML/CSS/JS (`web/`), без сборщиков и фреймворков.
- **Сканер Teams:** Node ESM (`scan_teams.mjs`) через CDP/WebSocket, чтение React-fiber пропсов карточек заданий.
- **Вспомогательное:** Python 3 (`import_teams.py` — импорт из выгрузки), bash-скрипты, launchd (macOS), OpenClaw-агенты.
- **Внешнее:** публичный репозиторий `https://github.com/auryxn/sdc-homework-3`.

## Установка и запуск

Требования: Node.js, браузер OpenClaw с залогиненным Teams (для сканера), `gh` авторизован (для агентов).

```bash
cd projects/homework-hub

# Запустить сервер (без зависимостей — ставить нечего)
node server/server.js
# по умолчанию: http://127.0.0.1:8787  (host 127.0.0.1, порт 8787)

# Открыть интерфейс в браузере
open http://127.0.0.1:8787
```

Переменные окружения сервера:

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `PORT` | `8787` | порт HTTP-сервера |
| `HOST` | `127.0.0.1` | адрес прослушивания (локально) |

### Скан заданий из Teams

```bash
# основной путь: приложение Microsoft Teams (CDP на :9222)
bash scripts/scan_teams_app.sh            # обычный скан
bash scripts/scan_teams_app.sh --dry      # распарсить, но не писать
bash scripts/scan_teams_app.sh --enrich   # + подтянуть инструкции
bash scripts/scan_teams_app.sh --files    # + скачать вложения и вытащить текст в описание

# запасной путь: браузер OpenClaw с залогиненным Teams (CDP на :18800)
node scripts/scan_teams.mjs --dry

# или целиком ежедневная процедура (поднять сервер + скан + сводка)
bash scripts/daily_scan.sh
```

### Автозапуск (macOS, launchd)

```bash
# 1) сам сервер: KeepAlive, поднимается при логине и после падений
cp ~/.openclaw/workspace/projects/homework-hub/scripts/com.auryxn.homeworkhub.server.plist ~/Library/LaunchAgents/
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.auryxn.homeworkhub.server.plist

# 2) ежедневный скан Teams в 21:00
cp scripts/com.auryxn.homeworkhub.plist ~/Library/LaunchAgents/
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.auryxn.homeworkhub.plist

# опционально: разбудить Mac перед сканом
bash scripts/setup_wake.sh   # печатает команды pmset, сам ничего не загружает
```

### Полезные утилиты

```bash
bash scripts/mark_done.sh <assignment_id> <repo_url>   # отметить выполненным
bash scripts/spawn_agent.sh <id> <subject> <title>     # запустить агента вручную
```

### Основные API-эндпоинты

| Метод | Путь | Что делает |
|---|---|---|
| GET | `/api/health` | проверка живости сервера |
| GET | `/api/assignments` | список заданий (с вычисленным `overdue`) |
| POST | `/api/assignments` | создать/обновить задание (использует сканер) |
| GET | `/api/assignments/:id` | одно задание |
| PUT | `/api/assignments/:id` | **правка задания из UI** (title, subject, course, due, points, status, description, repo_url, teams_url; остальные поля не трогаются) |
| POST | `/api/assignments/:id/files?name=<файл>` | **загрузка файла** к заданию (тело — сырые байты, до 50 МБ) |
| DELETE | `/api/assignments/:id/files?name=<файл>` | удалить вложенный файл |
| GET | `/files/<path>` | скачивание/просмотр вложенного файла |
| POST | `/api/assignments/:id/start` | перевести в `in_progress` и запустить агента |
| POST | `/api/assignments/:id/done` | отметить выполненным (+ `repo_url`) |
| POST | `/api/assignments/:id/reset` | сбросить в `not_started` |
| DELETE | `/api/assignments/:id` | удалить задание |
| GET | `/api/assignments/:id/log` | хвост лога агента (`?tail=N`, `?stream=1` — SSE) |
| GET | `/api/assignments/:id/status` | живой статус из файла job |
| GET | `/api/subjects` | агрегаты по предметам |

## Структура проекта

```
homework-hub/
├── server/server.js               # HTTP-сервер: статика + JSON API, запуск агентов
├── web/                           # интерфейс: index.html, assignment.html, agent.html, app.js, style.css
├── data/
│   ├── assignments.json           # главный файл заданий (источник правды)
│   ├── jobs/<id>.json             # состояние job'а агента (pid, статус, длительность)
│   ├── logs/                      # логи сервера, ежедневного скана и агентов
│   └── agent-queue.txt            # очередь запусков агентов
├── agents-subjects/               # по файлу на предмет + STYLE.md (гайд по стилю решений)
├── scripts/
│   ├── scan_teams_app.sh          # сканер через приложение Teams (CDP :9222)
│   ├── teams_app_cdp.mjs          # helper: открыть Assignments в приложении
│   ├── scan_teams.mjs             # сканер заданий Teams через CDP (браузер)
│   ├── download_teams_files.mjs   # скачивание вложений через приложение Teams
│   ├── enrich_descriptions_from_files.py  # текст из PDF/MD → описание задания
│   ├── daily_scan.sh              # ежедневная процедура (21:00)
│   ├── spawn_agent.sh             # запуск OpenClaw-агента по заданию
│   ├── mark_done.sh               # отметить задание выполненным
│   ├── import_teams.py            # импорт заданий из выгрузки
│   ├── setup_wake.sh              # генерация plist + подсказки pmset
│   └── com.auryxn.homeworkhub.plist  # launchd-задача на 21:00
├── screenshots/                   # скриншоты интерфейса
└── README.md
```

## Правила репозитория решений

- База: `sdc-homework-3/<subject>/<task-slug>/README.md`.
- **Java: код обязателен** — рядом с README всегда лежит исходник `.java` (или архив проекта `.zip`), рабочий и компилируемый через `javac`. Правило зашито в `scripts/spawn_agent.sh` (блок `CODE_RULE`) и в `agents-subjects/multithread-java.md`.

## Статус

**Рабочий инструмент (используется ежедневно)** — на 2026-10-16.

Сервер, доска, сканер Teams, запуск агентов и ежедневное расписание работают. Задания реально собираются и выполняются агентами, ссылки на решения привязываются к карточкам. Локальное использование, без авторизации (CORS ограничен localhost). Публичный репозиторий решений: `https://github.com/auryxn/sdc-homework-3`.
