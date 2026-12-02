#!/usr/bin/env python3
"""Generate data/study.ics: classes (alarm 2h before) + assignment deadlines (1 day before)."""
import json
import os
import sys
from datetime import datetime, timedelta, timezone

ROOT = os.environ.get("STUDY_DATA", os.path.expanduser("~/.openclaw/workspace/projects/homework-hub/data"))
SCHEDULE = os.path.join(ROOT, "schedule.json")
ASSIGN = os.path.join(ROOT, "assignments.json")
OUT = os.path.join(ROOT, "study.ics")
DAYS = int(sys.argv[1]) if len(sys.argv) > 1 else 60


def fold(line):
    out = []
    while len(line.encode("utf-8")) > 72:
        cut = 72
        while len(line[:cut].encode("utf-8")) > 72:
            cut -= 1
        out.append(line[:cut])
        line = " " + line[cut:]
    out.append(line)
    return "\r\n".join(out)


def esc(s):
    return str(s or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def main():
    now = datetime.now()
    horizon = now + timedelta(days=DAYS)
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Study Studio//RU", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Study Studio"]
    stamp = now.strftime("%Y%m%dT%H%M%S")

    if os.path.isfile(SCHEDULE):
        for c in json.load(open(SCHEDULE)).get("classes", []):
            start = datetime.fromisoformat(c["start"])
            end = datetime.fromisoformat(c["end"])
            if not (now <= start <= horizon):
                continue
            uid = "class-" + start.strftime("%Y%m%dT%H%M") + "-" + str(abs(hash(c["subject"])) % 100000) + "@study"
            lines += [
                "BEGIN:VEVENT",
                "UID:" + uid,
                "DTSTAMP:" + stamp,
                "DTSTART:" + start.strftime("%Y%m%dT%H%M%S"),
                "DTEND:" + end.strftime("%Y%m%dT%H%M%S"),
                fold("SUMMARY:" + esc(c["subject"]) + (" · " + esc(c["room"]) if c.get("room") else "")),
                fold("LOCATION:" + esc(c.get("room") or "")),
                fold("DESCRIPTION:" + esc(c.get("course") or "")),
                "BEGIN:VALARM",
                "TRIGGER:-PT2H",
                "ACTION:DISPLAY",
                fold("DESCRIPTION:" + esc("Через 2 часа: " + c["subject"])),
                "END:VALARM",
                "END:VEVENT",
            ]

    if os.path.isfile(ASSIGN):
        for a in json.load(open(ASSIGN)).get("assignments", []):
            if a.get("status") == "done" or not a.get("due"):
                continue
            due = datetime.fromisoformat(a["due"].replace("Z", "+00:00")).astimezone().replace(tzinfo=None)
            if not (now <= due <= horizon):
                continue
            lines += [
                "BEGIN:VEVENT",
                "UID:due-" + a["id"] + "@study",
                "DTSTAMP:" + stamp,
                "DTSTART:" + due.strftime("%Y%m%dT%H%M%S"),
                "DTEND:" + (due + timedelta(minutes=30)).strftime("%Y%m%dT%H%M%S"),
                fold("SUMMARY:" + esc("Дедлайн · " + a["title"])),
                fold("DESCRIPTION:" + esc(a.get("subject") or "")),
                "BEGIN:VALARM",
                "TRIGGER:-P1D",
                "ACTION:DISPLAY",
                fold("DESCRIPTION:" + esc("Завтра дедлайн: " + a["title"])),
                "END:VALARM",
                "END:VEVENT",
            ]

    lines.append("END:VCALENDAR")
    open(OUT, "w", encoding="utf-8", newline="").write("\r\n".join(lines) + "\r\n")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
