"""Finds every company written with the prefix PT or CV, wherever it stands in a document."""
import re
from collections import Counter

PREFIX = re.compile(r'(?<![\w/&-])(PT|Pt|P\.\s?T|CV|Cv|C\.\s?V)(?:\.\s*|\s+|(?=["“]))(?=[\s"“(]*[A-Z0-9])')
STATUS = re.compile(r'^\((?:persero|perseroda|perseroan\s+daerah)\)', re.IGNORECASE)
JOINERS = {'and', '&', 'of', 'dan'}
# Capitalised words that follow a company name without being part of it
AFTER = set('''lanjutan continued direktur direksi komisaris para pemegang shareholders rp usd idr sebagai the no nomor entitas anak subsidiary subsidiaries
 catatan notes laporan januari februari maret april mei juni juli agustus september oktober november desember january february march may june july august october december
 mr mrs ms sdr sdri bapak ibu tuan nyonya dimiliki owned akta deed jumlah total per tanggal dated saldo balance pihak perjanjian agreement yang untuk pada dengan dalam dan atau adalah oleh dari ini
 its their this these by for in on at to with under pokok principal fasilitas facility jaminan collateral unit related berelasi neraca periode halaman alamat npwp telp direktorat
 tahun tahap tranche mtn konsolidasi shares des sep consolidated no.sk pendapatan beban laba rugi aset liabilitas ekuitas piutang utang kas penjualan modal posisi analisis kinerja tinjauan ringkasan'''.split())
# These words make a different company, not a neighbouring table column
DISTINCT = {'SYARIAH', 'SHARIA', 'INDONESIA', 'INTERNATIONAL', 'INTERNASIONAL', 'DAN', 'AND', 'OF', '&'}
GENERIC = {'', 'BANK', 'BPR', 'BPRS', 'BPD', 'ASURANSI', 'PERUSAHAAN', 'BANK PEMBANGUNAN', 'BANK PEMBANGUNAN DAERAH', 'BPD DAERAH', 'BPD DAERAH ISTIMEWA', 'TBK', 'PERSERO'}


def key_of(name):
    """The same company with or without (Persero), Tbk and dots."""
    name = re.sub(r'\((?:persero|perseroda)\)|\btbk\b|\bpersero\b', ' ', name, flags=re.IGNORECASE)
    return re.sub(r'\s+', ' ', re.sub(r'[^A-Z0-9&]+', ' ', re.sub(r"['’]", '', name).upper())).strip()


def _read(tail, flowing):
    """(words, number of words before a line break or None, ended at a line break)."""
    words, breaks, pos = [], None, 0
    tail = re.sub(r'^[\s"“]+', '', tail)
    while pos < len(tail) and len(words) < 12:
        gap = re.match(r'\s*', tail[pos:]).group(0)
        newline = '\n' in gap
        if words and not newline and not flowing and ('\t' in gap or len(gap) > 1):
            break
        rest = tail[pos + len(gap):]
        if newline and (not flowing or gap.count('\n') > 1 or breaks is not None):
            return words, breaks, True
        status = STATUS.match(rest)
        if status and words:
            words.append('(Persero)' if 'persero)' in status.group(0).lower() else '(Perseroda)')
            pos += len(gap) + status.end()
            if newline:
                breaks = len(words) - 1
            continue
        token = re.match(r'[^\s|]+', rest)
        if not token:
            return words, breaks, True
        raw = token.group(0)
        if raw[0] in '("“' or PREFIX.match(rest):
            return words, breaks, newline
        core = re.match(r"[A-Za-z0-9&][\w&.'’/+-]*", raw)
        if not core:
            break
        core = re.sub(r"(?<=\w)['’]s$|(?<=[a-z]{2})\d$", '', core.group(0).rstrip(".'’/-"))
        low = core.lower()
        joins = low in JOINERS
        if joins:
            nxt = re.match(r"[^\s|]+\s+([A-Z][\w.'’-]*)", rest)
            region = low != 'dan' or re.search(r'\b(?:daerah|bpd)\b', ' '.join(words), re.IGNORECASE)
            if not words or not nxt or not region or nxt.group(1).lower().rstrip('.') in AFTER | {'pt', 'cv', 'bank'}:
                return words, breaks, newline
        elif not (core[0].isupper() or core[0].isdigit()):
            return words, breaks, newline
        elif words and (low in AFTER or low.startswith('no.') or (low == 'bank' and words[0].upper() in ('BPR', 'BPRS')) or re.match(r'^\d+([.,]\d+)*%?$', raw.rstrip(',.;)'))):
            return words, breaks, newline
        if newline:
            breaks = len(words)
        words.append(core)
        pos += len(gap) + token.end()
        if low == 'tbk':
            break
        if raw[len(core):]:
            # "Indonesia, Tbk" goes on; any other punctuation ends the name
            tbk = re.match(r'\s*(Tbk|TBK)\b', tail[pos:])
            if raw[len(core):] == ',' and tbk:
                words.append('Tbk')
            break
    return words, breaks, pos >= len(tail)


def find_companies(pages):
    """[{name, prefix, count, pages, lines}] ordered by number of mentions, and the mentions that name nobody."""
    seen = []
    for page in pages:
        flowing = bool(page.get('flow'))
        text = page.get('flow') or page.get('text') or ''
        widths = sorted(len(l.strip()) for l in text.split('\n') if len(l.strip()) >= 30)
        full = widths[len(widths) // 2] * 0.75 if widths else 40
        for m in PREFIX.finditer(text):
            words, breaks, at_end = _read(text[m.end():m.end() + 260], flowing)
            start, end = text.rfind('\n', 0, m.start()) + 1, text.find('\n', m.end())
            line = text[start:end if end >= 0 else len(text)]
            seen.append({'prefix': 'CV' if m.group(1)[0].upper() == 'C' else 'PT', 'words': words, 'breaks': breaks, 'at_end': at_end,
                         'page': page.get('page', 1), 'line': re.sub(r'\s+', ' ', line).strip()[:160], 'wide': len(line.strip()) >= full})

    # Names written on one line settle how far a name broken over two lines goes
    sure = Counter(key_of(' '.join(s['words'])) for s in seen if s['breaks'] is None and not s['at_end'])
    for s in seen:
        if s['breaks'] is None:
            continue
        head, options = s['words'][:s['breaks']], [s['words'][:n] for n in range(len(s['words']), s['breaks'], -1)]
        known = next((o for o in options if sure[key_of(' '.join(o))]), None)
        if known:
            s['words'] = known
        elif key_of(' '.join(head)) not in GENERIC and (sure[key_of(' '.join(head))] or not s['wide']) :
            s['words'] = head

    # PT Mitra Bisnis Madani (PT MBM): the short form is the same company
    alias, everything = {}, '\n'.join(re.sub(r'\s+', ' ', p.get('flow') or p.get('text') or '') for p in pages)
    keys = {key_of(' '.join(s['words'])) for s in seen}
    for m in re.finditer(r'\bPT\.? ([A-Z][^()"“”]{3,70}?)(?: \(Persero\))?(?:,? Tbk\.?)? \(\s*["“”\']*(?:PT )?([A-Z][A-Z ]{1,9}?)["“”\']*\s*\)', everything):
        long, short = key_of(re.split(r'\bPT\.? ', m.group(1))[-1]), key_of(m.group(2))
        letters = iter(long.replace(' ', ''))
        if short in keys and long in keys and len(long) > len(short) and long[0] == short[0] and all(c in letters for c in short.replace(' ', '')):
            alias.setdefault(short, long)

    groups, unnamed = {}, []
    for s in seen:
        k = key_of(' '.join(s['words']))
        k = alias.get(k, k)
        if k in GENERIC:
            unnamed.append(s)
        else:
            groups.setdefault((s['prefix'], k), []).append(s)
    # A name cut off by the end of a line or page belongs to the only longer name that starts with it
    for g in sorted(groups, key=lambda g: len(g[1])):
        if all(s['at_end'] for s in groups[g]) and not sure[g[1]]:
            longer = [o for o in groups if o != g and o[0] == g[0] and o[1].startswith(g[1] + ' ')]
            if longer:
                groups[max(longer, key=lambda o: len(groups[o]))].extend(groups.pop(g))
    # Odd spacing can cut a name short although its line shows the longer one
    for g in sorted(groups, key=lambda g: len(g[1])):
        longer = [o for o in groups if o[0] == g[0] and o[1].startswith(g[1] + ' ') and all(f' {o[1]} ' in f" {key_of(s['line'])} " for s in groups[g])]
        if longer:
            groups[max(longer, key=lambda o: len(o[1]))].extend(groups.pop(g))
    # In a table the next column can stick to a name: PT Mitra Niaga Madani Jakarta Persewaan
    for g in sorted(groups, key=lambda g: -len(g[1])):
        parts = g[1].split(' ')
        for n in range(len(parts) - 1, 0, -1):
            base = ' '.join(parts[:n])
            owner = (g[0], alias.get(base, base))
            if parts[n] in DISTINCT or owner not in groups or owner == g or not (n >= 3 or base in alias):
                continue
            if len(groups[owner]) > len(groups[g]) or base in alias:
                groups[owner].extend(groups.pop(g))
                break
    out = []
    for (prefix, k), found in groups.items():
        spellings = Counter(' '.join(s['words']) for s in found if key_of(' '.join(s['words'])) == k)
        best = max(spellings, key=lambda n: (not re.sub(r'\(.*?\)', '', n).isupper() or len(n) < 6, spellings[n], len(n))) if spellings else k.title()
        out.append({'name': f'{prefix} {best}', 'key': k, 'prefix': prefix, 'count': len(found), 'pages': sorted({s['page'] for s in found}),
                    'lines': [(s['page'], s['line']) for s in found[:3]]})
    return sorted(out, key=lambda c: (-c['count'], c['name'])), unnamed
