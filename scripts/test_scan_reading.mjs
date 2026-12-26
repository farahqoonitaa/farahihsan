// Scanned pages: rebuild the rows, use only amounts that are certain, and say what was left out.
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const { pythonWithReaders, parseDocument } = createRequire(import.meta.url)('../src/engine/documentParser');
let failed = 0;
const check = (ok, name) => { console.log(`${ok ? '✅ PASS' : '❌ FAIL'}: ${name}`); if (!ok) failed++; };

const code = `
import sys, json
sys.dont_write_bytecode = True
sys.path.insert(0, ${JSON.stringify(dir)})
import scan_reader as s, statement_figures as f
slope = 0.03
def page(title, rows):
    boxes, y = [[title, 1, 40, 60, 200, 60, 12]], 100
    for label, a, b in rows:
        for text, x1, x2 in ((label, 40, 180), (a, 325, 400), (b, 445, 520)):
            if text:
                t, c = text if isinstance(text, tuple) else (text, 1)
                boxes.append([t, c, x1, y + x1 * slope, x2, y + x2 * slope, 12])
        y += 17
    return s.layout({'boxes': boxes})
bal = page('NERACA (dalam Rupiah)', [('Jumlah Aset Lancar', '52.630:118.204', '48.101.220.000'), ('Jumlah Aset Tidak Lancar', '65.170.402.118', '60.002.115.500'), ('JUMLAH ASET', '117.800 520.322', '108.103.335.500'),
  ('Jumlah Kewajiban Jangka Pendek', ('32.120.660.007', 0.3), '80.400.000.000'), ('Jumlah Kewajiban', '', '89.500.000.000'), ('Jumlah Ekuitas', '17.299.760.315', '18.603.335.500')])
bud = page('REALISASI ANGGARAN (dalam ribuan Rupiah)', [('Pendapatan Usaha', '111.000.000', '310.000.000'), ('Beban Usaha', '22.000.000', '30.000.000')])
pl = page('LABA RUGI (dalam ribuan Rupiah)', [('Pendapatan Usaha', '216.880.455', '164.980.300'), ('Beban Usaha', '(28.530.118)', '(16.890.774)')])
fig, cur, note, bad = f.extract_from_pages([bud, bal, pl])
print(json.dumps({'fig': fig, 'cur': cur, 'bad': bad, 'sums': f.failed_sums({'ta': 118, 'ca': 52, 'nca': 65}), 'fine': f.failed_sums({'ta': 117, 'ca': 52, 'nca': 65}),
  'amounts': [s.clean_amount(*a) for a in (('9:876.543.210', 1), ('1.17.800.520.322', 1), ('(181.300.200.000)', 1), ('31-Aug-26', 1), ('12,5%', 1), ('80.400.000.OOO', 1), ('93.120', 0.3))]}))
`;
const r = JSON.parse(execFileSync(pythonWithReaders(), ['-c', code], { encoding: 'utf-8' }));
check(r.fig.ca === 52.6301 && r.fig.caPY === 48.1012 && r.fig.ta === 117.8005 && r.fig.eq === 17.2998, 'Rows of a crooked page are put back together');
check(r.fig.cl === undefined && r.bad.includes('cl'), 'An uncertain amount is left out and reported');
check(r.fig.tl === undefined && r.bad.includes('tl'), "A missing amount is not replaced by last year's");
check(r.fig.sales === 216.8805 && r.fig.opex === 28.5301 && r.cur === 'Rp Miliar (IDR)', 'Full rupiah and thousands are combined in one unit, and the budget table is not read as a comparison');
check(r.sums.length === 1 && r.fine.length === 0, 'Totals that do not add up are reported');
check(JSON.stringify(r.amounts) === JSON.stringify(['9.876.543.210', '?', '(181.300.200.000)', null, null, '80.400.000.000', '?']), 'Amounts are cleaned, and doubtful ones refused');

// The real recogniser only exists on macOS
if (process.platform === 'darwin') {
  const res = await parseDocument({ fileName: 'scan_neraca.pdf', filePath: path.join(dir, 'fixtures/scan_neraca.pdf') });
  const f = res.financials;
  check(res.entityName === 'PT Contoh Pindai Abadi' && res.period === '31 Agustus 2026', 'Scanned PDF: company and period');
  check(f.ca === 52.6301 && f.cl === 93.1207 && f.totalAssetsCY === 117.8005 && f.totalLiabCY === 100.5008 && f.equityCY === 17.2998, 'Scanned PDF: balance sheet');
  check(/hasil pindai/.test(res.scanNote || ''), 'Scanned PDF: the user is asked to compare with the original');
}

if (failed) { console.log(`❌ ${failed} failed`); process.exit(1); }
console.log('All scan reading checks passed');
