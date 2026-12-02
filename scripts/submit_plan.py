#!/usr/bin/env python3
"""Print TSV: id, teams_id, class_id, title, repo_url for assignments to submit.

usage: submit_plan.py <assignments.json> <submissions.json> [turnin]
"""
import json
import sys

data = json.load(open(sys.argv[1]))
done = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else {}
mode = sys.argv[3] if len(sys.argv) > 3 else "dry"
for a in data.get("assignments", []):
    if a.get("status") != "done":
        continue
    if not a.get("teams_id") or not a.get("class_id") or not a.get("repo_url"):
        continue
    prev = done.get(a["id"])
    if prev:
        # уже прикрепляли; повторяем только чтобы нажать Turn in
        if not (mode == "turnin" and not prev.get("turn_in")):
            continue
    print("\t".join([a["id"], a["teams_id"], a["class_id"], (a.get("title") or "").replace("\t", " "), a["repo_url"]]))
