// Sample figures must never look like results: blank pages stay blank, samples are labelled, uploads show only their own numbers.
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
let failed = 0;
const check = (ok, name) => { console.log(`${ok ? '✅ PASS' : '❌ FAIL'}: ${name}`); if (!ok) failed++; };

// Markup
const dashboard = html.slice(html.indexOf('id="batchProcessingDashboard"'), html.indexOf('id="advancedExecutiveOptionsContainer"'));
check(!/3 Berkas|100% Berhasil|1 P • 1 I|PT_EPS|Pindo/.test(dashboard), 'Home dashboard has no hardcoded results');
check(dashboard.includes('id="batchEmptyState"'), 'Home dashboard has an empty state');
check(!html.includes('99.4%'), 'The invented 99.4% confidence is gone');
['viewPengendali', 'viewNonPengendali', 'viewInvestasi'].forEach(v => check(html.includes(`<section id="${v}" class="hidden" data-src="none">`), `${v} starts without data`));
['copyNotaDinasText', 'downloadNotaDinasDoc', 'printNotaDinas', 'printDetailedAnalysis'].forEach(fn => {
  const body = html.slice(html.indexOf(`function ${fn}(`), html.indexOf('\n    }\n', html.indexOf(`function ${fn}(`)));
  check(body.includes('hasExportableData(mode)') && body.includes('applySourceToClone('), `${fn} only exports what belongs to the current data`);
});

// Calculations, run on the shipped code
const grab = name => { const s = html.indexOf(`    function ${name}(`); return html.slice(s, html.indexOf('\n    }\n', s) + 7); };
const inputs = {};
const ctx = vm.createContext({
  appState: { dataSource: { pengendali: 'real' }, schemeFinancials: {}, uploadedFilesQueue: [] },
  document: { getElementById: id => (id in inputs ? { value: String(inputs[id]) } : null) }
});
const domStart = html.indexOf('    const SCHEME_DOM = {');
vm.runInContext(html.slice(domStart, html.indexOf('\n    };\n', domStart) + 8) + ['normalizeSchemeKey', 'getSchemeSource', 'isSampleQueueItem', 'dropSamplesBeforeRealUpload', 'computeFooting', 'computeSchemeFigures'].map(grab).join('\n'), ctx);

Object.assign(inputs, { in_p_entityName: 'PT Uji', in_p_currency: 'Rp Miliar (IDR)', in_p_revCY: 500, in_p_revPY: 400, in_p_opexCY: 150, in_p_opexPY: 90, in_p_ca: 100, in_p_cl: 200 });
let fig = vm.runInContext("computeSchemeFigures('pengendali')", ctx);
check(fig.entity === 'PT Uji' && Math.abs(fig.fields.growthGapPct - 41.6667) < 0.001, 'Growth gap is computed from the inputs');
check(fig.fields.netIncome === null && !/6,08|216,88/.test(JSON.stringify(fig)), 'A missing figure stays missing instead of using a sample');
check(fig.rows.at(-1).check.startsWith('Belum diuji'), 'Balance check is not claimed without a balance sheet');
ctx.appState.schemeFinancials.pengendali = { totalAssetsCY: 900, totalLiabCY: 400, equityCY: 480 };
fig = vm.runInContext("computeSchemeFigures('pengendali')", ctx);
check(fig.findings.some(r => /Selisih Rp 20 M/.test(r.finding)), 'An unbalanced balance sheet is reported');
Object.keys(inputs).forEach(k => delete inputs[k]);
fig = vm.runInContext("computeSchemeFigures('pengendali')", ctx);
check(fig.entity === '', 'An unknown company is not given the sample name');

ctx.appState.uploadedFilesQueue = [{ file: { __isSample: true } }, { file: {} }];
vm.runInContext('dropSamplesBeforeRealUpload([{}])', ctx);
check(ctx.appState.uploadedFilesQueue.length === 1, 'A real upload removes sample files from the queue');

if (failed) { console.log(`❌ ${failed} failed`); process.exit(1); }
console.log('All data source checks passed');
