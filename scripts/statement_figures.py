"""Reads figures that are actually printed in a document. A figure that is not found stays None; nothing is assumed."""
import re

MONTHS = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus', 'september', 'oktober', 'november', 'desember']
MONTH_KEYS = {m[:3]: i for i, m in enumerate(MONTHS)}
MONTH_KEYS.update({'may': 4, 'aug': 7, 'ags': 7, 'agt': 7, 'oct': 9, 'dec': 11})

NUM = r'\(?\s*[-−+]?\s*\d[\d.,]*\s*\)?'
QUALIFIER = r'(?:jumlah|total)\s+'

# Ordered from the most to the least specific label
LABELS = {
    'ca': [QUALIFIER + r'aset\s+lancar', r'aset\s+lancar', r'(?:total\s+)?current\s+assets'],
    'nca': [QUALIFIER + r'aset\s+tidak\s+lancar', r'aset\s+tidak\s+lancar', r'(?:total\s+)?non[- ]current\s+assets'],
    'cl': [QUALIFIER + r'(?:liabilitas|kewajiban)\s+(?:jangka\s+pendek|lancar)', r'(?:liabilitas|kewajiban)\s+(?:jangka\s+pendek|lancar)', r'(?:total\s+)?current\s+liabilities'],
    'ltl': [QUALIFIER + r'(?:liabilitas|kewajiban)\s+jangka\s+panjang', r'(?:liabilitas|kewajiban)\s+jangka\s+panjang', r'(?:total\s+)?(?:long[- ]term|non[- ]current)\s+liabilities'],
    'ta': [QUALIFIER + r'(?:aset|aktiva)(?!\s+(?:tidak|lancar|tetap))', r'total\s+assets'],
    'tl': [QUALIFIER + r'(?:liabilitas|kewajiban)(?!\s+(?:jangka|lancar|dan|&))', r'total\s+liabilities(?!\s+(?:and|&))'],
    'eq': [QUALIFIER + r'ekuitas', r'ekuitas', r'total\s+equity'],
    'sales': [r'penjualan\s+(?:neto|bersih)', r'pendapatan\s+(?:usaha|neto|bersih)', QUALIFIER + r'pendapatan(?!\s+(?:lain|keuangan|bunga))',
              r'pendapatan\s+dari\s+kontrak\s+dengan\s+pelanggan', r'penjualan(?!\s+(?:efek|aset))', r'pendapatan(?!\s+(?:lain|keuangan|bunga|yang|diterima|komprehensif|sewa|dari|masih))', r'omzet', r'omset', r'(?:net\s+)?(?:revenues?|sales)',
              r'pendapatan\s+bunga(?:\s+dan\s+(?:syariah|bagi\s+hasil))?'],  # lenders have no sales line
    'cogs': [r'beban\s+pokok(?:\s+(?:penjualan|pendapatan))?', r'harga\s+pokok\s+penjualan', r'hpp', r'cogs', r'cost\s+of\s+(?:goods\s+sold|sales|revenues?)'],
    'grossProfit': [r'laba\s+(?:bruto|kotor)', r'gross\s+profit'],
    'opex': [QUALIFIER + r'beban\s+(?:usaha|operasional)', r'beban\s+(?:usaha|operasional)', r'biaya\s+operasional', r'opex', r'operating\s+expenses'],
    'opProf': [r'laba\s*(?:\(rugi\))?\s*(?:usaha|operasional|operasi)', r'operating\s+profit', r'ebit'],
    'assoc': [r'bagian\s+(?:atas\s+)?laba\s+(?:neto\s+)?(?:dari\s+)?entitas\s+asosiasi'],
    'forex': [r'laba\s*(?:\(rugi\))?\s*selisih\s+kurs'],
    'interest': [r'beban\s+(?:bunga|keuangan)', r'interest\s+expenses?', r'finance\s+costs?'],
    'ebt': [r'laba\s*(?:\(rugi\))?\s*sebelum\s+(?:beban\s+)?pajak', r'profit\s+before\s+(?:income\s+)?tax'],
    'netProfit': [r'laba\s*(?:\(rugi\))?\s*(?:bersih|neto)(?!\s+(?:sebelum|per\s+saham))', r'laba\s*(?:\(rugi\))?\s*(?:tahun|periode)\s+berjalan', r'net\s+(?:income|profit)'],
    'arAct': [r'piutang\s+usaha\s+(?:-\s*)?pihak\s+ketiga', r'piutang\s+usaha', r'piutang\s+(?:pihak\s+ketiga|realisasi)', r'piutang(?!\s+(?:lain|jasa|kegiatan|pajak|bunga))', r'(?:trade|accounts)\s+receivables?', r'receivables'],
    'arTar': [r'(?:pagu|target)\s+rkap', r'(?:target|rkap|anggaran)\s+piutang'],
}
ALWAYS_POSITIVE = {'cogs', 'opex', 'interest'}


def to_number(raw, dot_decimal=False):
    s = str(raw).strip()
    negative = s.startswith('(') or bool(re.match(r'^\(?\s*[-−]', s))
    s = re.sub(r'[^\d.,]', '', s).strip('.,')
    if not s:
        return None
    if dot_decimal:
        s = s.replace(',', '')
    elif '.' in s and ',' in s:
        thousands, decimal = ('.', ',') if s.rfind(',') > s.rfind('.') else (',', '.')
        s = s.replace(thousands, '').replace(decimal, '.')
    elif re.match(r'^[1-9]\d{0,2}(?:[.,]\d{3})+$', s):
        s = re.sub(r'[.,]', '', s)
    else:
        s = s.replace(',', '.')
    try:
        value = float(s)
    except ValueError:
        return None
    return -value if negative else value


def writes_decimals_with_dot(text):
    """True when the document writes 208.53, so 850.500 there is 850,5 and not 850 thousand."""
    dots = re.findall(r'(?<![\d.,])\d{2,}\.\d{2}(?![\d.,]*\d)', text or '')
    return len(dots) >= 2 and not re.search(r'\d,\d{1,2}(?!\d)|\d\.\d{3}\.\d{3}', text)


def _amounts(text, dot_decimal):
    """Amounts at the start of a table cell area. Percentages, years and note references are not amounts."""
    # References to notes (2e,9 or 21a) are not amounts, and a dash alone in its column means zero
    text = re.sub(r'(?<![\w.,])\d{1,2}[a-z](?:\s*,\s*\d{1,2}[a-z]?)*(?![\w.])', lambda m: ' ' * len(m.group(0)), text)
    text = re.sub(r'(?<=\s\s)[-−–](?=\s{2,}|\s*$)', '0', text)
    found = []
    for m in re.finditer(NUM, text):
        raw = m.group(0).strip()
        if re.match(r'\s*(?:%|persen|x\b)', text[m.end():]):
            continue
        if re.match(r'^(?:19|20)\d{2}$', raw):
            continue
        value = to_number(raw, dot_decimal)
        if value is not None:
            found.append((m.start(), raw, value))
    if len(found) >= 2 and re.match(r'^[1-9]\d?$', found[0][1]) and (len(found) >= 3 or abs(found[1][2]) >= 100):
        found = found[1:]
    return found


# Their first two columns are last year's actual and the budget, not this year and last year
OTHER_COLUMNS = re.compile(r'realisasi\s+anggaran|realisasi\s+(?:dan|vs|terhadap)\s+(?:anggaran|rkap)|laba\s+(?:\(?rugi\)?\s+)?per\s+(?:unit|segmen)', re.IGNORECASE)


def statement_pages(texts):
    kept = [t for t in texts if not OTHER_COLUMNS.search('\n'.join([l for l in t.split('\n') if l.strip() and not l.startswith('---')][:8]))]
    return kept or texts


HEADINGS = {
    'balance': r'(?:laporan\s+)?posisi\s+keuangan|neraca\b|(?:consolidated\s+)?statements?\s+of\s+financial\s+position',
    'income': r'(?:laporan\s+)?laba\s*(?:\(?rugi\)?|/\s*rugi)|(?:consolidated\s+)?statements?\s+of\s+(?:profit|income)',
    'cash': r'(?:laporan\s+)?arus\s+kas|(?:consolidated\s+)?statements?\s+of\s+cash',
    'equity': r'(?:laporan\s+)?perubahan\s+ekuitas|(?:consolidated\s+)?statements?\s+of\s+changes',
}
PARENT_ONLY = re.compile(r'entitas\s+induk\s+saja|informasi\s+keuangan\s+tambahan|parent\s+(?:entity|company)\s+only', re.IGNORECASE)
BALANCE_FIELDS = ('ca', 'nca', 'cl', 'ltl', 'ta', 'tl', 'eq', 'arAct')
INCOME_FIELDS = ('sales', 'cogs', 'grossProfit', 'opex', 'opProf', 'assoc', 'forex', 'interest', 'ebt', 'netProfit')


def _statement(text):
    """Which primary statement a page holds, from its title. None for notes, letters and other pages."""
    lines = [l.strip() for l in text.split('\n') if l.strip() and not l.startswith('---')]
    if sum(1 for l in lines if len(re.findall(r'\d{1,3}(?:[.,]\d{3})+', l)) >= 2) < 5:
        return None
    for line in lines[:9]:
        if re.match(r'catatan\s+atas|notes\s+to', line, re.IGNORECASE):
            return None
        for kind, pattern in HEADINGS.items():
            if re.match(pattern, line, re.IGNORECASE):
                return kind
    return None


def primary_pages(texts):
    """{'balance': [...], 'income': [...]} for a full report. Empty when both statements are not clearly titled."""
    kinds = [_statement(t) for t in texts]
    found = {}
    for kind in ('balance', 'income'):
        hits = [i for i, k in enumerate(kinds) if k == kind]
        group = [i for i in hits if not PARENT_ONLY.search('\n'.join(texts[i].split('\n')[:14]))] or hits
        found[kind] = group
    return found if found['balance'] and found['income'] else {}


def _extract_statements(texts, unreadable, source):
    """In a full report the figures come from the statements themselves, never from a note, a segment table or the cash flow."""
    primary = primary_pages(texts)
    if not primary:
        return None
    out = {}
    for kind, fields in (('balance', BALANCE_FIELDS), ('income', INCOME_FIELDS)):
        own_source, own_unreadable, pages = {}, set(), primary[kind]
        figures = extract_figures([texts[i] for i in pages], unreadable=own_unreadable, source=own_source)
        for key, value in figures.items():
            if (key[:-2] if key.endswith('PY') else key) in fields:
                out[key] = value
                source[key] = pages[own_source.get(key, 0)]
        unreadable.update(u for u in own_unreadable if u in fields)
    # Without the totals the titles were misleading, so read the document the usual way
    if not ('ta' in out or 'eq' in out) or not ('sales' in out or 'netProfit' in out):
        source.clear()
        unreadable.clear()
        return None
    target = extract_figures(texts, source=(target_source := {}))
    if 'arTar' in target:
        out['arTar'], source['arTar'] = target['arTar'], target_source['arTar']
    return out


def extract_from_pages(texts):
    """Reads the statements page by page, because a report can switch between full rupiah and thousands.

    Returns (figures, currency label, note, fields printed but not legible)."""
    texts = statement_pages(texts)
    unreadable, source = set(), {}
    figures = _extract_statements(texts, unreadable, source)
    if figures is None:
        figures = extract_figures(texts, unreadable=unreadable, source=source)
    everything = '\n'.join(texts)
    fallback = detect_currency(everything, figures)
    by_page = {}
    for key, value in figures.items():
        by_page.setdefault(source.get(key, 0), {})[key] = value
    out, labels, notes = {}, set(), []
    for page, values in by_page.items():
        own = texts[page]
        label, divisor, note = detect_currency(own, values) if stated_unit(own) or max(abs(v) for v in values.values()) >= 1e10 else fallback
        labels.add(label)
        notes += [note] if note else []
        out.update({k: (v / divisor, label) for k, v in values.items()})
    currency = fallback[0] if not labels else (labels.pop() if len(labels) == 1 else 'Rp Miliar (IDR)')
    if currency == 'Rp Miliar (IDR)':
        out = {k: (v / 1000 if label == 'Rp Juta (IDR)' else v, label) for k, (v, label) in out.items()}
    return {k: round(v, 4) for k, (v, _) in out.items()}, currency, (notes[0] if notes else None), sorted(unreadable - set(figures))


# (total, parts, sentence)
SUMS = [
    ('ta', ('ca', 'nca'), 1, 'Total aset tidak sama dengan aset lancar + aset tidak lancar'),
    ('tl', ('cl', 'ltl'), 1, 'Total liabilitas tidak sama dengan jangka pendek + jangka panjang'),
    ('ta', ('tl', 'eq'), 1, 'Total aset tidak sama dengan liabilitas + ekuitas'),
    ('grossProfit', ('sales', 'cogs'), -1, 'Laba bruto tidak sama dengan pendapatan - beban pokok'),
    ('opProf', ('grossProfit', 'opex'), -1, 'Laba usaha tidak sama dengan laba bruto - beban usaha'),
]


def failed_sums(figures):
    """Totals that do not add up. In a scan this usually means a digit was misread."""
    out = []
    for suffix in ('', 'PY'):
        for total, (a, b), sign, sentence in SUMS:
            t, x, y = (figures.get(k + suffix) for k in (total, a, b))
            if None not in (t, x, y) and abs(t - (x + sign * y)) > max(0.02, abs(t) * 0.0005):
                out.append(sentence + (' (tahun pembanding)' if suffix else ''))
    return out


def extract_figures(text, dot_decimal=False, unreadable=None, source=None):
    """`text` is one string or a list of page texts. `source` receives the page index of each figure."""
    pages = text if isinstance(text, list) else [text or '']
    text = '\n'.join(pages)
    dot_decimal = dot_decimal or writes_decimals_with_dot(text)
    numbered = [(n, l.strip()) for n, page in enumerate(pages) for l in page.split('\n') if l.strip()]
    lines = [l for _, l in numbered]
    page_of = [n for n, _ in numbered]
    out = {}
    for field, labels in LABELS.items():
        single, single_page, blocked = None, 0, False
        for label in labels:
            # The label must open the line, so sentences that merely mention it are not read as table rows
            opening = re.compile(r'^(?:[\W_]*(?:\d{1,2}|[ivx]{1,4}|[a-z])[.)]\s+)?[\W_]*' + label + r'\b', re.IGNORECASE)
            for i, line in enumerate(lines):
                m = opening.match(line)
                if not m:
                    continue
                rest = line[m.end():]
                # An illegible amount may not be replaced by its neighbour or by a vaguer row
                if re.match(r'^[^\d?]{0,30}(?:\s\d{1,2}[a-z]?\s+)?\s*\?(?:\s|$)', rest):
                    blocked = True
                    break
                rest = rest.split('?')[0]
                amounts = _amounts(rest, dot_decimal)
                if amounts:
                    words = re.sub(r'\([^)\d]*\)|rp|idr|usd|us\$|\b(?:19|20)\d{2}\b', '', rest[:amounts[0][0]], flags=re.IGNORECASE)
                    if len(re.sub(r'[^A-Za-z]', '', words)) > 20:
                        continue
                elif not re.search(r'[A-Za-z0-9]', rest):
                    # One cell per line: the values follow on their own lines
                    cells = []
                    for nxt in lines[i + 1:i + 4]:
                        if not re.match(r'^(?:Rp|USD)?\s*' + NUM + r'$', nxt):
                            break
                        cells.append(nxt)
                    amounts = _amounts('   '.join(cells), dot_decimal)
                if not amounts:
                    continue
                values = [a[2] for a in amounts[:2]]
                if field in ALWAYS_POSITIVE:
                    values = [abs(v) for v in values]
                if len(values) == 2:
                    out[field], out[field + 'PY'] = values
                    if source is not None:
                        source[field] = source[field + 'PY'] = page_of[i]
                    break
                if single is None:
                    single, single_page = values[0], page_of[i]
            if field in out or blocked:
                break
        if field not in out and blocked:
            if unreadable is not None:
                unreadable.add(field)
        elif field not in out and single is not None:
            out[field] = single
            if source is not None:
                source[field] = single_page
    return out


def find_period(text):
    dates = []
    pattern = r'\b(\d{1,2})[\s-]+(' + '|'.join(list(MONTH_KEYS)) + r')[a-z]*[\s.-]+(20\d{2})\b'
    for m in re.finditer(pattern, (text or '').lower()):
        day, month = int(m.group(1)), MONTH_KEYS[m.group(2)]
        if 1 <= day <= 31:
            dates.append((int(m.group(3)), month, day))
    if not dates:
        return None
    ends = [d for d in dates if d[2] >= 28] or dates
    main = max(ends, key=lambda d: (ends.count(d), -ends.index(d)))
    label = lambda d: f"{d[2]} {MONTHS[d[1]].capitalize()} {d[0]}"
    year_end = (main[0] - 1, 11, 31)
    # A 31 December headline with an interim date in the same report is the comparative, not the period
    later = [d for d in ends if d[0] == main[0] + 1 and d[1] < 11]
    if main[1:] == (11, 31) and later:
        year_end, main = main, max(later, key=later.count)
    return label(main) + (f" dan {label(year_end)}" if year_end in dates and year_end != main else '')


def stated_unit(text):
    """ribu, juta, mili(ar) or penuh, when the page says which unit its amounts are in."""
    low = (text or '').lower()
    m = re.search(r'\b(ribuan|jutaan|miliaran|ribu|juta|miliar)\s+(?:dolar|rupiah|usd|rp)\b', low)
    if m:
        return m.group(1)[:4]
    if re.search(r'\brp\.?\s*[\'.]?000\b', low):
        return 'ribu'
    return 'penuh' if re.search(r'\b(?:dalam|disajikan\s+dalam)\s+rupiah\b|\brupiah\s+penuh\b', low) else None


def detect_currency(text, figures):
    """Returns (currency label, divisor, note). Statements in full rupiah are shown in Rp Miliar."""
    low = (text or '').lower()
    usd = len(re.findall(r'\busd|us\$|\bdolar\b', low))
    idr = len(re.findall(r'\brupiah\b|\brp|\bidr\b', low))
    is_usd = usd > idr
    unit = stated_unit(text)
    biggest = max([abs(v) for v in figures.values()] or [0])
    if is_usd:
        if not unit and biggest >= 1e8:
            return "Ribuan Dolar AS (USD '000)", 1e3, None
        return ("Juta Dolar AS (USD)" if unit == 'juta' else "Ribuan Dolar AS (USD '000)"), 1, None
    if unit == 'penuh' or (biggest >= 1e10 and unit not in ('ribu', 'juta')):
        return 'Rp Miliar (IDR)', 1e9, None
    if unit == 'ribu':
        return 'Rp Miliar (IDR)', 1e6, None
    if unit == 'juta' or (not unit and 'juta' in low):
        return 'Rp Juta (IDR)', 1, None
    if not unit and biggest >= 1e4:
        # Rp 10.000 miliar and up is implausible for these reports, so the unstated unit is a smaller one
        name, divisor = ('ribuan', 1e6) if biggest >= 1e8 else ('jutaan', 1e3)
        return 'Rp Miliar (IDR)', divisor, f"Satuan tidak disebutkan di dokumen. Angka dibaca sebagai {name} rupiah; periksa kembali."
    return 'Rp Miliar (IDR)', 1, None


def _company_key(name):
    words = re.sub(r'^(?:PT|CV|UD)\.?\s+', '', name, flags=re.IGNORECASE).split()
    if not words:
        return None
    generic = {'bank', 'asuransi', 'era', 'karya', 'sumber', 'maju', 'indo', 'graha', 'mitra', 'multi'}
    return ' '.join(words[:2] if words[0].lower() in generic else words[:1]).lower()


def pages_of_company(pages, entities, company):
    """In a merged file, keep only the pages about `company`, so another company's figures are never credited to it."""
    full_text = '\n'.join(p.get('text', '') for p in pages)
    aliases = {}
    for m in re.finditer(r'\b(PT\s+[A-Z][\w.& ]{2,60}?)\s*\((?:PT\s+)?([A-Z]{2,6})\)', full_text):
        # PT Bank Rakyat Indonesia (BRI) is a short name; PT X (OTHER) or (TOTAL) is not
        short, name = m.group(2).lower(), re.sub(r'^PT\s+', '', m.group(1)).lower()
        letters = iter(re.sub(r'[^a-z]', '', name))
        if any(w.startswith(short[0]) for w in name.split()) and all(c in letters for c in short):
            aliases[_company_key(m.group(1))] = short
    key_of = lambda name: aliases.get(_company_key(name), _company_key(name))
    issuers = {key_of(e['name']) for e in entities if e.get('confidence') == 'HIGH' and 'Primary' in (e.get('role') or '')}
    own = key_of(company)
    issuers.add(own)
    issuers.discard(None)
    if len(issuers) < 2 or len(pages) < 2:
        return pages, []
    names = {k: [k] + [a for a, short in aliases.items() if short == k and a] for k in issuers}
    kept, owner = [], None
    for page in pages:
        low = page.get('text', '').lower()
        counts = {k: sum(len(re.findall(r'\b' + re.escape(n) + r'\b', low)) for n in ns) for k, ns in names.items()}
        # The company named in the page heading owns the page
        heading = ' '.join([l for l in low.split('\n') if l.strip()][:4])
        named = [k for k, ns in names.items() if any(re.search(r'\bpt\.?\s+(?:\w+\s+)?' + re.escape(n) + r'\b', heading) for n in ns)]
        best = named[0] if len(named) == 1 else max(counts, key=counts.get)
        if counts[best] > 0:
            owner = best
        if owner == own:
            kept.append(page)
    return kept, sorted(issuers - {own})


def read_metric_table(text):
    """Reads a metric catalogue whose columns are months (Jul-26, Aug-26). Uses the most recent month."""
    names = [('sales', r'pendapatan|revenue'), ('netProfit', r'laba\s+(?:tahun|bersih)|net\s+profit$'), ('nwc', r'working\s+capital|modal\s+kerja'), ('cr', r'current\s+ratio|rasio\s+lancar')]
    out, columns, period = {}, None, None
    for line in (text or '').split('\n'):
        heads = list(re.finditer(r'\b([A-Z][a-z]{2})-(\d{2})\b', line))
        if len(heads) >= 2 and re.match(r'^\s*ID\s', line) and all(h.group(1).lower() in MONTH_KEYS for h in heads):
            newest = max(heads, key=lambda h: (int(h.group(2)), MONTH_KEYS[h.group(1).lower()]))
            after = re.search(r'\s{2,}\S', line[newest.end():])
            columns = (newest.start(), newest.end() + after.end() - 1 if after else None)
            month = MONTH_KEYS[newest.group(1).lower()]
            period = f"{MONTHS[month].capitalize()} 20{newest.group(2)}"
            continue
        row = re.match(r'^\s*[A-Z]-\d+\s+(.+?)\s{2,}', line)
        if not columns or not row:
            continue
        cell = line[max(0, columns[0] - 2):columns[1]]
        m = re.search(r'([-−]?)\s*(?:Rp)?\s*(\d[\d.,]*)\s*(T|M|x)?', cell)
        if not m:
            continue
        # Cells are abbreviated (Rp1,512 T), so a comma is always the decimal mark
        value = float(m.group(2).strip('.,').replace('.', '').replace(',', '.'))
        value = value * (1000 if m.group(3) == 'T' else 1) * (-1 if m.group(1) else 1)
        for field, pattern in names:
            wants_ratio = field == 'cr'
            if field not in out and re.search(pattern, row.group(1), re.IGNORECASE) and (m.group(3) == 'x') == wants_ratio and (wants_ratio or m.group(3)):
                out[field] = round(value, 4)
    if out:
        m = re.search(r'piutang[^\n%]{0,60}?(\d+[.,]\d+)\s*%\s+terhadap', text, re.IGNORECASE)
        if m:
            out['rtc'] = to_number(m.group(1))
        out['period'] = period
    return out


def stated_share(text):
    """The minority holding a report states, such as 'kepemilikan saham minoritas 2,5%'. None when it states none."""
    holder = r'(?:minoritas|non[- ]?pengendali|non[- ]?controlling)'
    m = re.search(holder + r'[^\n%\d]{0,50}(\d{1,2}(?:[.,]\d{1,4})?)\s*%', text, re.IGNORECASE) or \
        re.search(r'(?<![\d.,])(\d{1,2}(?:[.,]\d{1,4})?)\s*%\s*(?:kepemilikan|saham|penyertaan)?\s*(?:saham\s+)?' + holder, text, re.IGNORECASE)
    share = float(m.group(1).replace(',', '.')) if m else 0
    return share if 0 < share < 50 else None


def build_financials(fig):
    """One result with every name the three analysis pages use, whichever page the user picked."""
    g = fig.get
    calc = lambda ok, fn: round(fn(), 2) if ok else None
    both = lambda *k: all(g(x) is not None for x in k)
    sales, cogs, opex, ca, cl, ar, tar = (g(k) for k in ('sales', 'cogs', 'opex', 'ca', 'cl', 'arAct', 'arTar'))
    gross = g('grossProfit') if g('grossProfit') is not None else calc(both('sales', 'cogs'), lambda: sales - cogs)
    op = g('opProf') if g('opProf') is not None else calc(gross is not None and opex is not None, lambda: gross - opex)
    nwc = calc(both('ca', 'cl'), lambda: ca - cl) if both('ca', 'cl') else g('nwc')
    cr = calc(both('ca', 'cl') and cl, lambda: ca / cl) if both('ca', 'cl') else g('cr')
    rtc = calc(both('arAct', 'arTar') and tar, lambda: ar / tar * 100) if both('arAct', 'arTar') else g('rtc')
    growth = lambda k: (g(k) - g(k + 'PY')) / abs(g(k + 'PY')) * 100
    gap = calc(both('sales', 'salesPY', 'opex', 'opexPY') and g('salesPY') and g('opexPY'), lambda: growth('opex') - growth('sales'))
    return {
        'revCY': sales, 'revPY': g('salesPY'), 'salesCY': sales, 'salesPY': g('salesPY'),
        'cogsCY': cogs, 'grossProfitCY': gross, 'opexCY': opex, 'opexPY': g('opexPY'), 'opProfitCY': op,
        'assocIncomeCY': g('assoc'), 'forexGainCY': g('forex'), 'interestCY': g('interest'), 'ebtCY': g('ebt'),
        'niCY': g('netProfit'), 'netIncome': g('netProfit'), 'netProfitCY': g('netProfit'), 'netProfitPY': g('netProfitPY'),
        'ca': ca, 'currentAssets': ca, 'currentAssetsCY': ca, 'cl': cl, 'currentLiab': cl, 'currentLiabCY': cl,
        'totalAssetsCY': g('ta'), 'totalLiabCY': g('tl'), 'equityCY': g('eq'),
        'receivablesAct': ar, 'receivablesRKAP': tar, 'minorityPct': None,
        'nwc': nwc, 'cr': cr, 'currentRatio': cr, 'rtc': rtc, 'growthGap': gap,
        'reportedNwc': g('nwc'), 'reportedCr': g('cr'), 'reportedRtc': g('rtc'),
        'footingDelta': calc(both('ta', 'tl', 'eq'), lambda: g('ta') - g('tl') - g('eq')),
        'isDynamicallyExtracted': bool(fig),
        'sourceType': 'DYNAMIC_DOCUMENT_INGESTION' if fig else 'NO_FIGURES_FOUND',
    }
