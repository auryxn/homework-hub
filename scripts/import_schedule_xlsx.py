#!/usr/bin/env python3
"""
Parse the EGU Informatics timetable .xlsx (weeks W05..W08 style blocks) and POST
the resulting classes to Homework Hub as /api/schedule items.

Layout of the sheet: blocks of two weeks side by side. Each block has a heading
row (W05 / W06), a day row `26/10 Пнд (Mon)`, then time rows `08:30-10:00`.
Classes sit at the intersection of a time row and the week's column group
(C..F for the left week, J..M for the right week).

Usage:
  python3 scripts/import_schedule_xlsx.py "/path/to/Informatics 3 (05-08 недели).xlsx" [--base http://127.0.0.1:8787] [--dry]
  python3 scripts/import_schedule_xlsx.py --dump "/path/..."     # print parsed items only
"""
import argparse
import datetime as dt
import os
import json
import re
import sys
import urllib.request
import zipfile
from xml.etree import ElementTree as ET

NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'

# Timetable names -> Homework Hub subject names.
SUBJECT_MAP = {
    'Machine Learning': 'Machine Learning',
    'Operational Systems and System Software': 'OS And Syst Software',
    'Software System Engineering': 'Soft Engineering',
    'Basics of Intellectual Property Law': 'Basics of IP Law',
    'Multithreading (JA)': 'Multithread Java',
    'Web Development with .NET': 'Web Dev .NET',
    'Modern Backend Development with Node.JS': 'Backend Node.js',
}

KIND_MAP = {
    'lecture': 'лекция',
    'practice': 'практика',
    'lab': 'лабораторная',
    'seminar': 'семинар',
}

WEEKDAYS = {
    'пнд': 0, 'mon': 0, 'втр': 1, 'tue': 2, 'срд': 2, 'wed': 2,
}


def col_of(ref):
    return re.match(r'[A-Z]+', ref).group()


def read_sheet(path):
    z = zipfile.ZipFile(path)
    shared = []
    if 'xl/sharedStrings.xml' in z.namelist():
        for si in ET.fromstring(z.read('xl/sharedStrings.xml')).findall(NS + 'si'):
            shared.append(''.join(t.text or '' for t in si.iter(NS + 't')))
    sheet_name = 'xl/worksheets/sheet1.xml'
    sheet = ET.fromstring(z.read(sheet_name))
    rows = {}
    for row in sheet.iter(NS + 'row'):
        n = int(row.get('r'))
        cells = {}
        for c in row:
            ref = c.get('r')
            col = col_of(ref)
            t = c.get('t')
            v = c.find(NS + 'v')
            if t == 's' and v is not None:
                val = shared[int(v.text)]
            elif t == 'inlineStr':
                val = ''.join(x.text or '' for x in c.iter(NS + 't'))
            elif v is not None:
                val = v.text
            else:
                continue
            val = (val or '').strip()
            if val:
                cells[col] = val
        if cells:
            rows[n] = cells
    return rows


def build_items(rows):
    """Walk the sheet top-down, tracking the current date per side (left/right week)."""
    items = []
    current = {'L': None, 'R': None}
    # Last kind seen per side, because practice/lecture is only written on the left group.
    last_kind = {'L': '', 'R': None}
    for n in sorted(rows):
        cells = rows[n]
        if any(re.fullmatch(r'W\d{2}', v) for v in cells.values()) or 'Date' in cells.values():
            continue
        if 'A' in cells and re.match(r'\d{1,2}/\d{1,2}', cells['A']):
            d, mo = map(int, re.match(r'(\d{1,2})/(\d{1,2})', cells['A']).groups())
            current['L'] = dt.date(2026, mo, d)
        if 'H' in cells and re.match(r'\d{1,2}/\d{1,2}', cells['H']):
            d, mo = map(int, re.match(r'(\d{1,2})/(\d{1,2})', cells['H']).groups())
            current['R'] = dt.date(2026, mo, d)
        if 'B' not in cells:
            continue
        tm = re.match(r'(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})', cells['B'])
        if not tm:
            continue
        t_from, t_to = tm.groups()
        start_t, end_t = dt.time.fromisoformat(t_from), dt.time.fromisoformat(t_to)

        # ---- left week (columns C..F) ----
        if 'F' in cells:
            last_kind['L'] = cells['F'].strip()
        if cells.get('D') and current['L']:
            course = cells['D'].strip()
            items.append({
                'date': current['L'].isoformat(),
                'start': dt.datetime.combine(current['L'], start_t).isoformat(),
                'end': dt.datetime.combine(current['L'], end_t).isoformat(),
                'course': course,
                'subject': SUBJECT_MAP.get(course, course),
                'groups': (cells.get('E') or '').strip(),
                'kind': last_kind['L'],
                'room': (cells.get('C') or '').strip(),
            })

        # ---- right week (columns J..M) ----
        if cells.get('K') and current['R']:
            course = cells['K'].strip()
            kind = (cells.get('M') or last_kind['L'] or '').strip()
            items.append({
                'date': current['R'].isoformat(),
                'start': dt.datetime.combine(current['R'], start_t).isoformat(),
                'end': dt.datetime.combine(current['R'], end_t).isoformat(),
                'course': course,
                'subject': SUBJECT_MAP.get(course, course),
                'groups': (cells.get('L') or '').strip(),
                'kind': kind,
                'room': (cells.get('J') or '').strip(),
            })
    return items


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('xlsx')
    ap.add_argument('--base', default='http://127.0.0.1:8787')
    ap.add_argument('--dry', action='store_true')
    ap.add_argument('--dump', action='store_true', help='print parsed JSON and exit')
    ap.add_argument('--me', default='0', help="group number to keep for split practices ('0' = all, '1' or '2')")
    a = ap.parse_args()

    rows = read_sheet(a.xlsx)
    items = build_items(rows)
    if a.dump:
        print(json.dumps(items, ensure_ascii=False, indent=1))
        return

    # Optional: keep only my group's practice (lectures are 'группа 1, 2').
    me = (a.me or '0').strip()
    if me in ('1', '2'):
        def is_mine(g):
            g = g or ''
            return g == 'группа ' + me or 'специализация' in g or '1, 2' in g or not g
        items = [it for it in items if is_mine(it['groups'])]

    # dedupe by (date,start,subject)
    seen, uniq = set(), []
    for it in sorted(items, key=lambda x: (x['date'], x['start'])):
        key = (it['date'], it['start'], it['subject'])
        if key in seen:
            continue
        seen.add(key)
        uniq.append(it)

    if a.dry:
        print(json.dumps(uniq, ensure_ascii=False, indent=1))
        return

    payload = {
        'classes': uniq,
        'replace_weeks': True,
        'source_file': os.path.basename(a.xlsx),
    }
    body = json.dumps(payload, ensure_ascii=False).encode()
    req = urllib.request.Request(a.base + '/api/schedule', data=body,
                                headers={'Content-Type': 'application/json'}, method='POST')
    with urllib.request.urlopen(req) as r:
        print(r.read().decode())


if __name__ == '__main__':
    main()
