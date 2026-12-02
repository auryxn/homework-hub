#!/usr/bin/env python3
"""Telegram-напоминания о парах за час до начала.

usage: class_reminders.py [--dry] [--window 60]
"""
import json
import os
import sqlite3
import sys
import urllib.request
from datetime import datetime, timedelta

DATA = os.environ.get("STUDY_DATA", os.path.expanduser("~/.openclaw/workspace/projects/homework-hub/data"))
STATE = os.path.join(DATA, "reminders.json")
TG_DB = os.path.expanduser("~/.openclaw/workspace/projects/tg-broadcast/data/tg.db")
CHAT = os.environ.get("REMINDER_CHAT", "8836986587")

args = sys.argv[1:]
DRY = "--dry" in args
WINDOW = 60
if "--window" in args:
    WINDOW = int(args[args.index("--window") + 1])


def token():
    try:
        con = sqlite3.connect(TG_DB)
        row = con.execute("select value from config where key='token'").fetchone()
        return row[0] if row else ""
    except Exception:
        return ""


def send(text):
    t = token()
    if not t:
        print("no bot token")
        return False
    data = json.dumps({"chat_id": CHAT, "text": text, "disable_web_page_preview": True}).encode()
    req = urllib.request.Request("https://api.telegram.org/bot" + t + "/sendMessage", data=data,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status == 200
    except Exception as e:
        print("send failed:", e)
        return False


def main():
    now = datetime.now()
    horizon = now + timedelta(minutes=WINDOW)
    state = json.load(open(STATE)) if os.path.isfile(STATE) else {}
    schedule = json.load(open(os.path.join(DATA, "schedule.json")))
    sent = 0
    for c in schedule.get("classes", []):
        start = datetime.fromisoformat(c["start"])
        if not (now <= start <= horizon):
            continue
        key = c.get("id") or c["start"]
        if state.get(key):
            continue
        mins = int((start - now).total_seconds() // 60)
        text = "⏰ Через " + str(mins) + " мин пара: " + c["subject"]
        if c.get("room"):
            text += " · " + c["room"]
        text += "\n" + start.strftime("%H:%M") + "–" + c["end"][11:16]
        if DRY:
            print("[dry]", text.replace("\n", " | "))
        else:
            if send(text):
                state[key] = now.isoformat(timespec="seconds")
                json.dump(state, open(STATE, "w"), ensure_ascii=False, indent=2)
                sent += 1
                print("sent:", text.splitlines()[0])
    print("sent", sent)


if __name__ == "__main__":
    main()
