#!/usr/bin/env python3
"""Print TSV: id, teams_id, class_id, title, repo_url for FRESH assignments only.

usage: submit_plan.py <assignments.json> <submissions.json> <jobs_dir> <hours> [turnin]

Сдаём только то, что наш агент доделал за последние <hours> часов.
Всё, что уже лежало в "done" раньше, не трогаем.
"""
import json
import os
import sys
from datetime import datetime, timedelta

data = json.load(open(sys.argv[1]))
EXCLUDE = set()
exclude_path = os.path.join(os.path.dirname(os.path.abspath(sys.argv[1])), "submit-exclude.json")
if os.path.isfile(exclude_path):
    try:
        EXCLUDE = set(json.load(open(exclude_path)).get("ids", []))
    except Exception:
        EXCLUDE = set()
done = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else {}
jobs_dir = sys.argv[3] if len(sys.argv) > 3 else ""
hours = int(sys.argv[4]) if len(sys.argv) > 4 else 12
mode = sys.argv[5] if len(sys.argv) > 5 else "dry"

cutoff = datetime.now() - timedelta(hours=hours)


def fresh(assignment_id):
    path = os.path.join(jobs_dir, assignment_id + ".json")
    if not os.path.isfile(path):
        return False
    try:
        job = json.load(open(path))
    except Exception:
        return False
    if job.get("status") != "finished":
        return False
    stamp = job.get("finished_at")
    if not stamp:
        return False
    try:
        when = datetime.fromisoformat(stamp.replace("Z", "").split("+")[0])
    except Exception:
        return False
    return when >= cutoff


for a in data.get("assignments", []):
    if a.get("status") != "done":
        continue
    if a.get("id") in EXCLUDE:
        continue
    if not a.get("teams_id") or not a.get("class_id") or not a.get("repo_url"):
        continue
    if not a.get("due"):
        continue  # без дедлайна не сдаём
    prev = done.get(a["id"])
    if prev and not (mode == "turnin" and not prev.get("turn_in")):
        continue
    if prev and prev.get("turn_in"):
        continue
    if not fresh(a["id"]):
        continue
    print("\t".join([a["id"], a["teams_id"], a["class_id"], (a.get("title") or "").replace("\t", " "), a["repo_url"]]))
