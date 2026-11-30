#!/usr/bin/env python3
"""Fill empty/short assignment descriptions from downloaded attachments."""
import json, re
from pathlib import Path
from pypdf import PdfReader

HUB = Path.home() / '.openclaw/workspace/projects/homework-hub'
DATA = HUB / 'data/assignments.json'

def resolve_file(f):
    p = f.get('path') or ''
    if p.startswith('data/'):
        return HUB / p
    return HUB / 'data' / p

def extract_text(path):
    suffix = path.suffix.lower()
    if suffix == '.pdf':
        reader = PdfReader(str(path))
        parts = []
        for page in reader.pages:
            parts.append(page.extract_text() or '')
        return chr(10).join(parts)
    if suffix in ('.md', '.txt', '.sql', '.csv', '.json'):
        return path.read_text(encoding='utf-8', errors='ignore')
    return ''

def clean(text):
    text = text.replace(chr(13), chr(10))
    text = re.sub(r'[ 	]+', ' ', text)
    text = re.sub(r' *' + chr(10) + ' *', chr(10), text)
    text = re.sub(r'(?:' + chr(10) + r'){3,}', chr(10) + chr(10), text)
    return text.strip()

def main():
    data = json.loads(DATA.read_text(encoding='utf-8'))
    changed = 0
    for a in data['assignments']:
        desc = (a.get('description') or '').strip()
        if len(desc) >= 300:
            continue
        files = a.get('files') or []
        for f in files:
            path = resolve_file(f)
            if not path.exists():
                continue
            try:
                text = clean(extract_text(path))
            except Exception:
                continue
            if len(text) < 40:
                continue
            a['description'] = text[:6000]
            a['updated_at'] = __import__('datetime').datetime.now(__import__('datetime').timezone.utc).isoformat().replace('+00:00', 'Z')
            print('enriched', a['id'], 'from', path.name, 'chars', len(a['description']))
            changed += 1
            break
    DATA.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
    print('changed', changed)

if __name__ == '__main__':
    main()
