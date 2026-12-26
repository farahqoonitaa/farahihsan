"""Turns scanned PDF pages into table text with the text recognition built into macOS. Runs offline."""
import json
import math
import os
import re
import statistics
import subprocess
import sys
import time

MAX_PAGES = 60
TIME_LIMIT = 200  # seconds for the whole document
WORKERS = 3
UNREADABLE = '?'  # stands in for an amount that could not be read with certainty
SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'read_scan.js')
AMOUNT = re.compile(r'^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$|^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$|^\d{1,3}(?:[.,]\d{1,2})?$|^\d{4}$')


def available():
    return sys.platform == 'darwin' and os.path.exists('/usr/bin/osascript')


def clean_amount(text, confidence):
    """None: not an amount. UNREADABLE: an amount, but not certain enough to use."""
    raw = re.sub(r'(?<=[\d.,:])[OoQ]+(?=[\d.,:)]|$)', lambda m: '0' * len(m.group(0)), text.strip())
    if '%' in raw or len(re.findall(r'\d', raw)) < 3 or re.search(r'[A-Za-z]{2,}', re.sub(r'^(?:Rp|USD|IDR)\.?', '', raw)):
        return None
    if re.match(r'^\D?\d{1,2}[-/.\s]\d{1,2}[-/.\s](?:19|20)?\d{2}$', raw):
        return None
    if confidence < 0.5:
        return UNREADABLE
    negative = '(' in raw or ')' in raw or bool(re.match(r'^[-−–]\s*\d', raw))
    s = re.sub(r'^(?:Rp|USD|IDR)\.?', '', raw)
    s = re.sub(r'^[^\d]+|[^\d]+$', '', s)
    # A dot is often seen as a colon, a space or both
    s = re.sub(r'(?<=\d)\s*[.:;·\s]\s*(?=\d)', '.', s)
    if not AMOUNT.match(s):
        return UNREADABLE
    return f'({s})' if negative else s


def _skew(points):
    """Slope of the text lines: the one that packs the boxes into the fewest rows."""
    best, best_score = 0.0, -1
    for step in range(-50, 51):
        slope = math.tan(math.radians(step / 10))
        rows = {}
        for x, y in points:
            key = (y - x * slope) / 3
            low = math.floor(key)
            rows[low] = rows.get(low, 0) + (1 - key + low)
            rows[low + 1] = rows.get(low + 1, 0) + key - low
        score = sum(v * v for v in rows.values()) - abs(step) * 0.001
        if score > best_score:
            best, best_score = slope, score
    return best


def layout(page):
    """Rebuilds the rows of a page. Cells are separated by wide gaps, as in a digital PDF."""
    items = []
    for text, conf, x1, y1, x2, y2, height in page['boxes']:
        items.append({'text': text.strip(), 'conf': conf, 'x1': x1, 'x2': x2, 'y': (y1 + y2) / 2, 'h': height, 'amount': clean_amount(text, conf)})
    if not items:
        return ''
    slope = _skew([((i['x1'] + i['x2']) / 2, i['y']) for i in items])
    for i in items:
        i['y'] -= (i['x1'] + i['x2']) / 2 * slope
    items.sort(key=lambda i: i['y'])
    limit = max(3.0, statistics.median(i['h'] for i in items) * 0.45)
    rows = []
    for item in items:
        if rows and item['y'] - statistics.mean(i['y'] for i in rows[-1]) <= limit:
            rows[-1].append(item)
        else:
            rows.append([item])

    # Amounts are right-aligned. A row with one amount under the second column is missing its first one.
    pairs = []
    for row in rows:
        edges = sorted(i['x2'] for i in row if i['amount'] and len(re.findall(r'\d', i['text'])) >= 4)
        if len(edges) >= 2:
            pairs.append(edges[:2])
    first = statistics.median(p[0] for p in pairs) if pairs else None
    second = statistics.median(p[1] for p in pairs) if pairs else None

    lines = []
    for row in rows:
        row.sort(key=lambda i: i['x1'])
        amounts = [i for i in row if i['amount'] and len(re.findall(r'\d', i['text'])) >= 4]
        cells = []
        for i in row:
            if len(pairs) >= 2 and len(amounts) == 1 and i is amounts[0] and abs(i['x2'] - second) < abs(i['x2'] - first):
                cells.append(UNREADABLE)
            cells.append(i['amount'] or i['text'])
        lines.append('    '.join(cells))
    return '\n'.join(lines)


def read_pages(file_path, numbers):
    """Returns ({page number: text}, [page numbers that were not read])."""
    wanted = numbers[:MAX_PAGES]
    texts = {}
    if wanted and available():
        deadline = time.time() + TIME_LIMIT
        groups = [g for g in (wanted[i::WORKERS] for i in range(WORKERS)) if g]
        jobs = [subprocess.Popen(['/usr/bin/osascript', '-l', 'JavaScript', SCRIPT, os.path.abspath(file_path), ','.join(map(str, g))],
                                 stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) for g in groups]
        for job in jobs:
            try:
                output, _ = job.communicate(timeout=max(1, deadline - time.time()))
            except subprocess.TimeoutExpired:
                job.kill()
                output, _ = job.communicate()
            for line in (output or b'').decode('utf-8', errors='ignore').splitlines():
                try:
                    page = json.loads(line)
                except ValueError:
                    continue
                texts[page['page']] = layout(page)
    return texts, [n for n in numbers if n not in texts]
