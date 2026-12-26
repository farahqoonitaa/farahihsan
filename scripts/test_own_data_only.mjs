// A report from any other company must never be answered or filled in with the sample companies' figures.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const geminiClient = require('../src/engine/geminiClient');
const openAiClient = require('../src/engine/openAiClient');
const ragEngine = require('../src/engine/ragEngine');
const { parseDocument } = require('../src/engine/documentParser');

let passed = 0, failed = 0;
const check = (ok, name) => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}`); };
const SAMPLE = /Era Permata|\bEPS\b|Pesonna|\bPOJ\b|Pindo|DAAZ|301[.,]2|347[.,]18|40[.,]49|185[.,]00|61[.,]42|31[.,]45|32[.,]91|2[.,]5415|0[.,]96x|24\.4 Miliar/i;
const QUESTIONS = ['3 temuan utama apa saja', 'rumus', 'berapa rtc piutang', 'apakah dividen aman', 'jelaskan growth gap opex', 'kenapa temuan kedua berbahaya',
  'kalo rtc 70% gmn?', 'kalau piutang 50 miliar gimana', 'kualitas laba', 'z-score', 'der konsolidasi', 'nci', 'bagaimana mitigasi piutangnya', 'kenapa merah', 'ringkas laporan'];
const own = { entityName: 'PT Zeta Uji Nusantara', period: '31 Maret 2026', currency: 'Rp Miliar', revCY: 512, revPY: 401, ca: 107, cl: 203, findings: ['Current ratio 0,53x di bawah 1,00x'] };

// An empty key keeps every call offline
geminiClient.apiKey = ''; openAiClient.apiKey = '';
for (const mode of ['pengendali', 'non_pengendali', 'investasi']) {
  const bad = [];
  for (const q of QUESTIONS) for (const client of [geminiClient, openAiClient]) {
    const full = await client.askCopilot(q, { ...own, mode });
    const empty = await client.askCopilot(q, { mode });
    if (SAMPLE.test(full.answer) || !full.answer.includes('PT Zeta Uji') || !full.answer.includes('512')) bad.push(q);
    if (SAMPLE.test(empty.answer)) bad.push(`${q} (tanpa angka)`);
    if (full.ragCitations.some(c => SAMPLE.test(`${c.source} ${c.text}`))) bad.push(`${q} (kutipan)`);
  }
  check(bad.length === 0, `${mode}: ${QUESTIONS.length} questions use the report's own figures ${bad.length ? '— ' + [...new Set(bad)].join('; ') : ''}`);
}
const calc = (await geminiClient.askCopilot('ringkas', own)).answer;
check(calc.includes('0,53x') && calc.includes('27,68%') && calc.includes('-96'), 'Ratios are calculated from the figures sent');
check((await geminiClient.askCopilot('ringkas', { entityName: 'PT Kosong' })).answer.includes('Belum ada angka'), 'No figures: the answer says so');
// The page sends these names; a figure it sends must never be reported as missing
const page = (await geminiClient.askCopilot('ringkas', { entityName: 'PT Zeta Uji', revenue: 501, operatingProfit: 52, netIncome: 81, currentAssets: 103, currentLiabilities: 204, totalAssets: 905, totalLiabilities: 406, equity: 487, receivablesAct: 78, receivablesRKAP: 69 })).answer;
check(['501', '52', '81', '103', '204', '905', '406', '487', '78', '69'].every(n => page.includes(n)), 'Every figure the page sends appears in the answer');
const share = async text => (await parseDocument({ fileName: 'LK.txt', textContent: `PT Zeta Uji\nMonitoring saham minoritas${text}\nLaba bersih 80,00 50,00\n` })).financials.minorityPct;
check((await share('')) === null && (await share(' sebesar 2,5%')) === 2.5, 'The minority share is read from the report, never assumed');
const sample = (await geminiClient.askCopilot('rincikan 3 temuan', { mode: 'pengendali', isSample: true })).answer;
check(sample.startsWith('**Data contoh:**') && sample.includes('Era Permata'), 'Sample data still works and is labelled');
check(!QUESTIONS.some(q => SAMPLE.test(ragEngine.buildGroundedContext(q, null, false))), 'Text sent to an online AI leaves out the sample companies');

for (const [fileName, name] of [['laporan EPS 2026.xyz', 'PT Zeta Uji'], ['Laporan_Permata.xyz', 'PT Permata Hijau Abadi'], ['Laporan POJ.xyz', 'PT Zeta Uji'], ['ilovepdf_merged (1).xyz', 'PT Zeta Uji'], ['Pindo.xyz', 'PT Pindo Jaya Makmur'], ['Laporan_Keuangan_PT_A.xyz', 'PT Zeta Uji']]) {
  const res = await parseDocument({ fileName, textContent: `${name}\nCatatan rapat direksi tanpa angka.` });
  check(!/BENCHMARK/.test(res.financials.sourceType) && !SAMPLE.test(JSON.stringify(res.financials)) && !/216,88|9\.564\.776|347,18/.test(JSON.stringify(res.thoughtTrace)), `"${fileName}" without figures gets no preset figures`);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
