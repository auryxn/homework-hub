#!/usr/bin/env python3
"""Print id<TAB>subject<TAB>title for assignments worth running."""
import json
import sys

min_desc = int(sys.argv[1]) if len(sys.argv) > 1 else 80
data = json.load(sys.stdin)
items = data.get("assignments", data if isinstance(data, list) else [])
for a in items:
    if a.get("status") == "done":
        continue
    desc = (a.get("description") or "").strip()
    files = a.get("files") or []
    if len(desc) < min_desc and not files:
        continue
    print("	".join([a["id"], a.get("subject") or "", (a.get("title") or "").replace("	", " ")]))
