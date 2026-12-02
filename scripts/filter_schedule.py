#!/usr/bin/env python3
"""Apply personal schedule rules: drop Saturdays, on Friday keep only selected subjects."""
import json
import os
from datetime import datetime

ROOT = os.environ.get("STUDY_DATA", os.path.expanduser("~/.openclaw/workspace/projects/homework-hub/data"))
SCHEDULE = os.path.join(ROOT, "schedule.json")
RULES = os.path.join(ROOT, "schedule-rules.json")

DEFAULT_RULES = {
    "drop_weekdays": [5],
    "keep_only": {
        "4": ["Multithread Java"]
    }
}


def main():
    rules = DEFAULT_RULES
    if os.path.isfile(RULES):
        rules = json.load(open(RULES))
    else:
        json.dump(rules, open(RULES, "w"), ensure_ascii=False, indent=2)

    data = json.load(open(SCHEDULE))
    kept, dropped = [], 0
    for c in data.get("classes", []):
        dt = datetime.fromisoformat(c["start"])
        if dt.weekday() in rules.get("drop_weekdays", []):
            dropped += 1
            continue
        only = rules.get("keep_only", {}).get(str(dt.weekday()))
        if only and not any(s.lower() in (c.get("subject") or "").lower() for s in only):
            dropped += 1
            continue
        kept.append(c)

    data["classes"] = kept
    data.setdefault("meta", {})["filtered_at"] = datetime.now().isoformat(timespec="seconds")
    data["meta"]["dropped"] = dropped
    json.dump(data, open(SCHEDULE, "w"), ensure_ascii=False, indent=2)
    print(f"kept {len(kept)}, dropped {dropped}")


if __name__ == "__main__":
    main()
