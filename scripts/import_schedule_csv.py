#!/usr/bin/env python3
"""Import the EHU timetable CSV (2 blocks per row: weeks side by side) into data/schedule.json."""
import csv
import json
import os
import re
import sys
from datetime import datetime, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "schedule.json")

SUBJECTS = [
    (r"machine learning", "Machine Learning"),
    (r"operational systems", "OS And Syst Software"),
    (r"operating systems", "OS And Syst Software"),
    (r"software system engineering", "Soft Engineering"),
    (r"software engineering", "Soft Engineering"),
    (r"sql|data processing|duomen", "SQL And Data Processing"),
    (r"intellectual property|ip law|intelektin", "Basics of IP Law"),
    (r"multithread|java", "Multithread Java"),
]


def subject_of(course):
    low = course.lower()
    for pattern, name in SUBJECTS:
        if re.search(pattern, low):
            return name
    return course


def parse_date(cell, year):
    m = re.match(r"(\d{1,2})/(\d{1,2})", cell)
    if not m:
        return None
    day, month = int(m.group(1)), int(m.group(2))
    return datetime(year, month, day)


def parse_slot(cell):
    m = re.match(r"(\d{1,2}:\d{2})-(\d{1,2}:\d{2})", cell)
    return (m.group(1), m.group(2)) if m else None


def main():
    if len(sys.argv) < 2:
        print("usage: import_schedule_csv.py <file.csv> [year]")
        return 2
    path = os.path.expanduser(sys.argv[1])
    year = int(sys.argv[2]) if len(sys.argv) > 2 else datetime.now().year

    rows = list(csv.reader(open(path, encoding="utf-8-sig")))
    classes = []
    for block in ((0, 1, 2, 3), (7, 8, 9, 10)):
        cur_date = None
        cur_slot = None
        for row in rows[5:]:
            cells = [row[c].strip() if len(row) > c else "" for c in block]
            date_cell, time_cell, room_cell, course_cell = cells
            if date_cell:
                d = parse_date(date_cell, year)
                if d:
                    cur_date = d
                    cur_slot = None
            slot = parse_slot(time_cell) if time_cell else None
            if slot:
                cur_slot = slot
            if cur_date and cur_slot and course_cell:
                start, end = cur_slot
                subject = subject_of(course_cell)
                classes.append({
                    "date": cur_date.strftime("%Y-%m-%d"),
                    "start": cur_date.strftime("%Y-%m-%d") + "T" + start + ":00",
                    "end": cur_date.strftime("%Y-%m-%d") + "T" + end + ":00",
                    "course": course_cell,
                    "subject": subject,
                    "groups": "",
                    "kind": "practice",
                    "room": room_cell,
                    "source": os.path.basename(path),
                })

    seen = set()
    uniq = []
    for c in classes:
        key = (c["start"], c["course"], c["room"])
        if key in seen:
            continue
        seen.add(key)
        uniq.append(c)

    existing = {"classes": [], "meta": {}}
    if os.path.isfile(OUT):
        try:
            existing = json.load(open(OUT))
        except Exception:
            pass

    merged = {(c["start"], c["course"], c["room"]): c for c in existing.get("classes", [])}
    for c in uniq:
        merged[(c["start"], c["course"], c["room"])] = c
    result = sorted(merged.values(), key=lambda c: c["start"])

    now = datetime.now()
    for c in result:
        start = datetime.fromisoformat(c["start"])
        end = datetime.fromisoformat(c["end"])
        c["id"] = c["start"][:10] + "__" + c["start"][11:16] + "__" + re.sub(r"[^a-z0-9]+", "-", c["subject"].lower()).strip("-")
        c["upcoming"] = end >= now
        c["running"] = start <= now <= end

    payload = {
        "classes": result,
        "meta": {
            "updated_at": now.isoformat(timespec="seconds"),
            "source_file": os.path.basename(path),
            "count": len(result),
        },
    }
    json.dump(payload, open(OUT, "w"), ensure_ascii=False, indent=2)
    print(f"imported {len(uniq)} new, total {len(result)} classes -> {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
