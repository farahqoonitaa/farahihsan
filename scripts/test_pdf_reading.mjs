// PDFs must be read from their content: right company, right numbers, and no figure that is not printed in the file.
import { createRequire } from 'module';
import fs from 'fs';
import { execFileSync } from 'child_process';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { parseDocument } = createRequire(import.meta.url)('../src/engine/documentParser');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kajian-pdf-'));
let failed = 0;
const check = (ok, name) => { console.log(`${ok ? '✅ PASS' : '❌ FAIL'}: ${name}`); if (!ok) failed++; };

function makePdf(name, heading, rows) {
  const esc = t => t.replace(/([()\\])/g, '\\$1');
  const cells = heading.map((t, i) => [50, 800 - i * 16, t]).concat(rows.flatMap(([l, a, b], i) => [[50, 740 - i * 16, l], [300, 740 - i * 16, a], [430, 740 - i * 16, b]]));
  const content = `BT /F1 10 Tf\n${cells.map(([x, y, t]) => `1 0 0 1 ${x} ${y} Tm (${esc(t)}) Tj\n`).join('')}ET`;
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>', `<</Length ${content.length}>>stream\n${content}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  const file = path.join(tmp, name);
  fs.writeFileSync(file, out, 'latin1');
  return file;
}
const read = file => parseDocument({ fileName: path.basename(file), filePath: file });

try {
  const [pindo, merged, rupiah, scan, other] = await Promise.all([
    read(path.join(root, 'expected output for the investment analysis.pdf')),
    read(path.join(root, 'ilovepdf_merged (1).pdf')),
    read(makePdf('LK_CBT.pdf', ['PT Cahaya Bintang Timur', 'Laporan Posisi Keuangan per 31 Maret 2026, dalam Rupiah penuh', 'Laba bersih 2026 membaik dan pendapatan usaha naik 25%.'], [
      ['Aset Lancar', '120.500.000.000', '99.000.000.000'], ['Jumlah Aset', '420.500.000.000', '379.000.000.000'], ['Jumlah Liabilitas', '200.000.000.000', '180.000.000.000'],
      ['Jumlah Liabilitas dan Ekuitas', '420.500.000.000', '379.000.000.000'], ['Jumlah Ekuitas', '220.500.000.000', '199.000.000.000'], ['Laba (Rugi) Bersih', '(1.250.000.000)', '9.000.000.000']])),
    read(makePdf('Laporan_PT_A.pdf', [], [])),
    read(makePdf('LK_Pindo_Q3.pdf', ['PT Pindo Deli Pulp and Paper Mills', 'Posisi 30 September 2026, dalam ribuan Dolar Amerika Serikat'], [['Penjualan neto', '50.500', '49.000'], ['Total aset', '500.000', '480.000']]))
  ]);

  let f = pindo.financials;
  check(pindo.entityName === 'PT Pindo Deli Pulp and Paper Mills' && pindo.period.startsWith('30 Juni 2026') && pindo.currency.includes('USD'), 'Investment PDF: company, period and currency');
  check(f.salesCY === 1084245 && f.salesPY === 1098987 && f.cogsCY === 791935 && f.opexCY === 138254 && f.netProfitCY === 455637 && f.interestCY === 89033, 'Investment PDF: income statement');
  check(f.ca === 3815764 && f.cl === 1944954 && f.totalAssetsCY === 9564776 && f.totalLiabCY === 4078921 && f.equityCY === 5485855 && f.footingDelta === 0, 'Investment PDF: balance sheet');

  f = merged.financials;
  check(merged.targetView === 'nonpengendali' && /POJ|Pesonna/.test(merged.entityName) && merged.period === 'Agustus 2026', 'Merged PDF: PT POJ, August 2026');
  check(f.rtc === 301.2 && f.nwc === -347.18 && f.cr === 0.52 && f.netIncome === 87.65 && f.revCY === 1512, 'Merged PDF: the ratios printed for August 2026');
  check(f.ca === null && f.totalAssetsCY === null, "Merged PDF: another company's balance sheet is not credited to POJ");

  f = rupiah.financials;
  check(rupiah.currency.includes('Miliar') && f.ca === 120.5 && f.totalAssetsCY === 420.5 && f.totalLiabCY === 200 && f.equityCY === 220.5, 'Full rupiah amounts are shown in Rp Miliar');
  check(f.niCY === -1.25, 'A loss in brackets is negative, and a sentence is not read as a table row');
  check(rupiah.period === '31 Maret 2026', 'The period comes from the document');

  const noUnit = await parseDocument({ fileName: 'LK.txt', textContent: 'PT Uji Satuan\nPENDAPATAN USAHA 21 850.500 720.000\nLABA BERSIH 24 6.080 4.620\n' });
  check(noUnit.financials.revCY === 850.5 && noUnit.financials.revPY === 720 && Boolean(noUnit.unitNote), 'Without a stated unit the scale is inferred and the user is told');
  const dotDecimal = await parseDocument({ fileName: 'LK2.txt', textContent: 'PT Uji Titik\nPendapatan Usaha 850.500 720.25\nBeban Usaha 208.53 156.89\n' });
  check(dotDecimal.financials.revCY === 850.5 && dotDecimal.financials.opexCY === 208.53, 'A document that writes decimals with a dot is read that way');

  check(Boolean(scan.readWarning) && scan.financials.revCY === null && scan.financials.ca === null, 'A scanned PDF gives a warning and no figures');
  check(other.financials.salesCY === 50500 && other.financials.netProfitCY === null && other.period === '30 September 2026', "A known company's new report uses its own figures");

  // A lender's full report: no current/non-current split, interest as revenue, note references, and later tables that repeat the same labels
  const row = (label, note, cy, py) => `${label.padEnd(50)}${note.padEnd(10)}${cy.padStart(16)}${py.padStart(16)}`;
  const head = title => ['PT UJI PEMBIAYAAN (PERSERO)', 'DAN ENTITAS ANAK', title, '30 SEPTEMBER 2026 DAN 2025', '(Disajikan dalam jutaan Rupiah)'];
  const lender = [
    [...head('LAPORAN POSISI KEUANGAN KONSOLIDASIAN'), row('Kas dan setara kas', '2d,4', '100.000', '90.000'), row('Piutang lain-lain', '2e,11', '8.000', '7.000'), row('Pinjaman yang diberikan - bersih', '2e,6', '890.000', '800.000'), row('Aset lain-lain', '2e,16', '2.000', '3.000'), row('JUMLAH ASET', '', '1.000.000', '900.000')],
    [...head('LAPORAN POSISI KEUANGAN KONSOLIDASIAN'), row('Utang bank', '2e,17', '600.000', '500.000'), row('Utang obligasi', '2e,19', '150.000', '160.000'), row('Jumlah Liabilitas', '', '750.000', '660.000'), row('Jumlah Ekuitas', '', '250.000', '240.000'), row('JUMLAH LIABILITAS DAN EKUITAS', '', '1.000.000', '900.000')],
    [...head('LAPORAN LABA RUGI KONSOLIDASIAN'), row('Pendapatan bunga dan syariah', '2r,31', '300.000', '280.000'), row('Beban bunga dan syariah', '2r,32', '(50.000)', '(55.000)'), row('Pendapatan dari jasa konsultasi', '2r', '6.000', '5.000'), row('Beban usaha', '2r,34', '(200.000)', '(190.000)'), row('LABA USAHA', '', '56.000', '40.000'), row('LABA PERIODE BERJALAN', '', '40.000', '30.000')],
    [...head('LAPORAN ARUS KAS KONSOLIDASIAN'), row('Penjualan efek - bersih', '2d,2e,5', '4.254.015', '3.795.785'), row('Penerimaan bunga', '2d', '290.000', '270.000'), row('Pembayaran pajak', '2d', '(9.000)', '(8.000)'), row('Penjualan aset tetap', '2d,13', '1.000', '2.000'), row('Kas akhir periode', '2d,4', '100.000', '90.000')],
    [...head('CATATAN ATAS LAPORAN KEUANGAN'), row('Penjualan', '', '11.000', '12.000'), row('Laba bersih', '', '5.000', '(6.000)'), row('Jumlah aset', '', '77.000', '66.000')]
  ].map(p => p.join('\n'));
  const py = `import sys,json; sys.path.insert(0, sys.argv[1]); import statement_figures as s; print(json.dumps(s.extract_from_pages(json.load(sys.stdin))[0]))`;
  const lf = JSON.parse(execFileSync('python3', ['-c', py, path.join(root, 'scripts')], { input: JSON.stringify(lender), encoding: 'utf8' }));
  check(lf.ta === 1000000 && lf.tl === 750000 && lf.eq === 250000, "Lender's report: totals come from the balance sheet, not from a note");
  check(lf.sales === 300000 && lf.salesPY === 280000 && lf.opex === 200000 && lf.interest === 50000 && lf.netProfit === 40000 && lf.netProfitPY === 30000, "Lender's report: income comes from the income statement, not from cash flow or segments");
  check(lf.arAct === undefined && lf.ca === undefined, "Lender's report: other receivables are not trade receivables, and nothing is invented for missing lines");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (failed) { console.log(`❌ ${failed} failed`); process.exit(1); }
console.log('All PDF reading checks passed');
