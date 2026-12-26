// When the reader cannot be reached or stops halfway, the page must say so and retry. It must never blame the file.
import fs from 'fs';
import os from 'os';
import path from 'path';
import vm from 'vm';
import cp from 'child_process';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

let passed = 0, failed = 0;
const check = (ok, name) => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}`); };

const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const from = html.indexOf('    const READ_FAILURES = {'), to = html.indexOf('    async function parseSingleFileForSchemeWorkflow');
const load = fetch => {
  const ctx = { window: { location: { protocol: 'http:' } }, appState: { selectedScheme: 'investasi' }, AbortController, clearTimeout, console, fetch,
    setTimeout: (fn, ms) => setTimeout(fn, ms > 5000 ? ms : 0) };
  vm.runInNewContext(`${html.slice(from, to)}; this.send = sendFileToReader; this.mark = markReadFailure;`, ctx);
  return ctx;
};
const good = { ok: true, json: async () => ({ success: true, entityName: 'PT Zeta Uji' }) };
const lost = () => { throw new TypeError('Failed to fetch'); };

let calls = 0;
let page = load(async url => /healthz/.test(url) ? { ok: true } : ++calls === 1 ? lost() : good);
check((await page.send({}, true)).parseResult.entityName === 'PT Zeta Uji' && calls === 2, 'A lost connection is retried once and the file is read');
page = load(async () => lost());
check((await page.send({}, true)).failure === 'offline', 'No server: reported as not connected');
calls = 0;
page = load(async url => /healthz/.test(url) ? { ok: true } : (calls++, { ok: false, status: 500 }));
check((await page.send({}, true)).failure === 'error' && calls === 2, 'A server error is reported after one retry');
page = load(async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); });
check((await page.send({}, true)).failure === 'timeout', 'A reading that takes too long is reported as such');
for (const reason of ['offline', 'timeout', 'error', 'open']) {
  const r = page.mark({ targetView: 'pengendali', financials: { revCY: 1 } }, reason);
  check(r.readFailed === reason && r.readWarning && !/tidak terbaca/.test(r.readWarning) && r.financials.revCY === undefined && r.targetView === 'investasi', `"${reason}": clear message, no figures, no scheme guess`);
}

// The reader program stops: once is retried, twice is reported
const realExecFile = cp.execFile;
const pdf = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'reader-')), 'laporan.pdf');
fs.writeFileSync(pdf, '%PDF-1.7');
let stops = 0, runs = 0;
cp.execFile = (bin, args, opts, done) => { runs++; setImmediate(() => runs <= stops ? done(new Error('killed')) : done(null, JSON.stringify({ success: true, entityName: 'PT Zeta Uji', financials: { revCY: 512 } }))); };
const { parseDocument } = require('../src/engine/documentParser');
stops = 1;
let res = await parseDocument({ fileName: 'laporan.pdf', filePath: pdf });
check(runs === 2 && res.financials.revCY === 512 && !res.readFailed, 'The reader stops once: read again and figures found');
stops = 9; runs = 0;
res = await parseDocument({ fileName: 'laporan.pdf', filePath: pdf });
check(runs === 2 && res.readFailed === 'error' && res.financials.sourceType === 'NO_FIGURES_FOUND' && !/tidak terbaca/.test(res.readWarning), 'The reader stops twice: reported as stopped, not as an empty file');
cp.execFile = realExecFile;
fs.rmSync(path.dirname(pdf), { recursive: true });

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
