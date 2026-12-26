#!/usr/bin/env node
// Every company written with PT or CV must be found, by its full name and without neighbouring words
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { parseDocument } = require(path.join(root, 'src/engine/documentParser.js'));
let failed = 0;
const check = (ok, label) => { console.log(`${ok ? '✅ PASS' : '❌ FAIL'}: ${label}`); if (!ok) failed++; };
const py = 'import sys,json; sys.path.insert(0, sys.argv[1]); from company_names import find_companies; c,u=find_companies(json.load(sys.stdin)); print(json.dumps([[x["name"],x["count"],x["pages"]] for x in c]))';
const find = pages => JSON.parse(execFileSync('python3', ['-c', py, path.join(root, 'scripts')], { input: JSON.stringify(pages), encoding: 'utf8' }));
const names = pages => find(pages).map(c => c[0]).sort();
const same = (pages, want, label) => { const got = names(pages); check(JSON.stringify(got) === JSON.stringify([...want].sort()), `${label}${JSON.stringify(got) === JSON.stringify([...want].sort()) ? '' : ` (got ${got.join('; ')})`}`); };
const flow = (...texts) => texts.map((t, i) => ({ page: i + 1, flow: t, text: t }));

same(flow('CV Maju Jaya menjual kepada CV. Sumber Rejeki, C.V. Tiga Putra dan P.T. Karya Baru.'), ['CV Maju Jaya', 'CV Sumber Rejeki', 'CV Tiga Putra', 'PT Karya Baru'], 'PT and CV, with or without dots');
same(flow('Perjanjian antara PT Bank Rakyat Indonesia (Persero) Tbk dan PT Astra Agro Lestari, Tbk telah berakhir.'), ['PT Bank Rakyat Indonesia (Persero) Tbk', 'PT Astra Agro Lestari Tbk'], '(Persero) and Tbk stay with the name');
same(flow('Perusahaan memperoleh pinjaman dari PT Bank\nMega Tbk. Pinjaman kedua diperoleh dari PT\nMitra Bisnis Madani pada tahun 2026.'), ['PT Bank Mega Tbk', 'PT Mitra Bisnis Madani'], 'A name broken over two lines is joined');
same(flow('PT Karya Digital Madani 47,000% (1.028)\nPT Madani Maju Bersama 32,000% 155\nPT Bank Mega Syariah 10.000\nPT Bank Mega 12.000'), ['PT Karya Digital Madani', 'PT Madani Maju Bersama', 'PT Bank Mega Syariah', 'PT Bank Mega'], 'Table rows: figures are left out and similar banks stay separate');
same(flow('PT Mitra Niaga Madani (PT MNM) didirikan. PT MNM bergerak di bidang dagang.'), ['PT Mitra Niaga Madani'], 'A short form counts as the same company');
same([{ page: 1, text: 'PT Alfa Beta     120.000     CV Gamma     Jakarta' }], ['PT Alfa Beta', 'CV Gamma'], 'Columns separated by wide gaps');
same(flow('Rapat menyetujui CV pelamar dan opt out. Sept 2026.'), [], 'Ordinary words are not companies');
same(flow("PT ABC menerbitkan laporan. PT ABC's report was issued."), ['PT ABC'], "A possessive 's is not part of the name");
const three = find(flow('PT Alfa Beta hadir.', 'Tanpa nama.', 'PT ALFA BETA dan PT Alfa Beta setuju.'));
check(three.length === 1 && three[0][1] === 3 && String(three[0][2]) === '1,3', 'Mentions and pages are counted, whatever the capitals');

const res = await parseDocument({ fileName: 'LK.txt', textContent: 'PT Zeta Uji Nusantara\nLaporan Keuangan 31 Maret 2026\nPiutang CV Sinar Terang 10,00 9,00\nUtang PT Bank Contoh Raya Tbk 20,00 18,00\nLaba bersih 80,00 50,00\n' });
const all = res.allDetectedEntities.map(e => e.name);
check(/Zeta Uji Nusantara/.test(res.entityName) && ['CV Sinar Terang', 'PT Bank Contoh Raya Tbk'].every(n => all.includes(n)) && all.length === 3, `The reader lists all of them next to the reporting company (${all.join('; ')})`);
const pindo = (await parseDocument({ fileName: 'expected output for the investment analysis.pdf', filePath: path.join(root, 'expected output for the investment analysis.pdf') })).allDetectedEntities.map(e => e.name);
check(new Set(pindo).size === pindo.length, `No company is listed twice (${pindo.join('; ')})`);
if (failed) { console.log(`❌ ${failed} failed`); process.exit(1); }
