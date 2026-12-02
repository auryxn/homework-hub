#!/usr/bin/env python3
"""Print id<TAB>subject<TAB>title for assignments worth running."""
import json
import os
import sys

min_desc = int(sys.argv[1]) if len(sys.argv) > 1 else 80
data = json.load(sys.stdin)
EXCLUDE = set()
try:
    _ex = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'submit-exclude.json')
    if os.path.isfile(_ex):
        EXCLUDE = set(json.load(open(_ex)).get('ids', []))
except Exception:
    EXCLUDE = set()
items = data.get("assignments", data if isinstance(data, list) else [])
for a in items:
    if a.get("status") == "done" or a.get("id") in EXCLUDE:
        continue
    if not a.get("due"):
        continue  # без дедлайна не трогаем
    desc = (a.get("description") or "").strip()
    files = a.get("files") or []
    if len(desc) < min_desc and not files:
        continue
    print("	".join([a["id"], a.get("subject") or "", (a.get("title") or "").replace("	", " ")]))
