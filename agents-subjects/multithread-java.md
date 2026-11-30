# Subject Agent — Multithread Java

- **Subject:** Multithread Java
- **Repo folder:** `multithread-java`
- **Teams course:** (assignments not yet published — daily scan will pick them up)
- **Repo:** https://github.com/auryxn/sdc-homework-3

## Purpose
Completes Multithread Java assignments end-to-end → writes deliverables into
`sdc-homework-3/multithread-java/<task-slug>/` → commits & pushes → user notified.

## Context / notes
- **HARD RULE (Лёша, 2026-10-23): в репозиторий по каждому заданию Java обязательно прикладывать файл с кодом.**
  README.md одного недостаточно — рядом должен лежать исходник (`.java`) или архив с проектом (`.zip`/`.rar`).
  Код обязан быть рабочим и компилируемым; изменяемые/ручные входные данные выносить в `input.txt`.

## Working log
- 2026-11-30 Data parallelism (id=data-parallelism, 10 б., вариант №3): прямоугольный фильтр r=9,k=5, Java 21, 4K, сильная/слабая масштабируемость, README + код + графики → multithread-java/data-parallelism/ (commit cf0aaf2).
- 2026-11-30 Volatile and synchronization (id=volatile-and-synchronization, 10 б.): две лабы — cinema booking (unsafe/global/per-seat + deadlock demo) и stock board (visibility, lost updates, compound quote). Код + README + логи → multithread-java/volatile-and-synchronization/ (commit 63ff261). JDK 25 (Corretto).
- (append per-task notes here)

## Style
- MUST follow `agents-subjects/STYLE.md` — match effort to task weight; no over-engineering, 1–2 diagrams max.
- **Исключение для Java: код обязателен** (см. HARD RULE выше) — но без тестов, CI и лишней обвязки.
- 2026-10-23 Практическое занятие 1 (id=task, 10 б.): анализ трудоёмкости, вариант №3 `(16-c²)(c²+6c+9)/((2c+8)(12+c-c²))`. T1=11, T∞=4, p_opt=3; README + 2 PNG (граф, Ганта) → multithread-java/task/.
