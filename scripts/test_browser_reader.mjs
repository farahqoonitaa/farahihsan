// The published page has no server. It must notice that, never upload the report, and read it with the same reader.
import fs from 'fs';
import vm from 'vm';
import { execFileSync } from 'child_process';

let passed = 0, failed = 0;
const check = (ok, name) => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}`); };
const root = new URL('../', import.meta.url).pathname;

const packed = JSON.parse(execFileSync('python3', ['-c', `
import json, sys, zipfile
z = zipfile.ZipFile(sys.argv[1] + 'public/reader/reader.zip')
own = ['parse_document.py', 'scan_reader.py', 'company_names.py', 'statement_figures.py']
print(json.dumps({'same': [n for n in own if z.read(n) == open(sys.argv[1] + 'scripts/' + n, 'rb').read()], 'names': z.namelist()}))`, root], { encoding: 'utf-8' }));
check(packed.same.length === 4, 'reader.zip holds the current reader (if not: python3 scripts/build_browser_reader.py)');
check(['pypdf/__init__.py', 'openpyxl/__init__.py', 'et_xmlfile/__init__.py'].every(n => packed.names.includes(n)), 'The PDF and Excel libraries are packed');

const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
check(!/href="\/api\//.test(html), 'No link on the page needs the server');
const code = html.slice(html.indexOf('    const READ_FAILURES = {'), html.indexOf('    async function parseSingleFileForSchemeWorkflow'));

const run = async (behave, isPdf = true) => {
  const seen = { posts: 0, workers: 0, stopped: 0, read: [], file: null };
  class Worker {
    constructor() { seen.workers++; }
    postMessage(m) { setTimeout(() => behave(m, data => this.onmessage({ data }), this, seen), 0); }
    terminate() { seen.stopped++; }
  }
  const ctx = { window: { location: { protocol: 'https:' } }, document: { getElementById: () => null }, navigator: { hardwareConcurrency: 8 }, appState: {}, console: { warn() {} }, Worker, AbortController, clearTimeout,
    setTimeout: (fn, ms) => ms >= 180000 ? setTimeout(fn, 300) : setTimeout(fn, ms), fetch: async (url, opts) => { if (opts && opts.method === 'POST') seen.posts++; return { ok: false, status: 404 }; } };
  vm.runInNewContext(`${code}; this.send = sendFileToReader;`, ctx);
  return { seen, res: await ctx.send({ file: { name: 'a.pdf' }, fileName: 'a.pdf', fileBase64: 'x', textContent: '' }, isPdf) };
};
const reader = pages => (m, reply, _, seen) => {
  if (m.job === 'open') return reply({ done: pages });
  if (m.job === 'read') { const rows = []; for (let i = m.first; i < m.total; i += m.step) { rows.push([i, '', '']); reply({ page: true }); } return reply({ done: rows }); }
  seen.read = m.rows ? Array.from(m.rows, r => r[0]).sort((a, b) => a - b) : null;
  reply({ done: { success: true, entityName: 'PT Zeta Uji' } });
};

let r = await run(reader(255));
check(r.res.parseResult.entityName === 'PT Zeta Uji' && r.seen.posts === 0, 'Without a server the report is read here and never uploaded');
check(r.seen.workers === 4 && r.seen.read.length === 255 && r.seen.read.every((n, i) => n === i), 'A long PDF is shared by 4 workers and every page is read once');
check(r.seen.stopped === 4, 'The workers are closed afterwards');
r = await run(reader(3));
check(r.seen.workers === 1 && r.seen.read.length === 3, 'A short PDF uses one worker');
r = await run(reader(0), false);
check(r.seen.workers === 1 && r.seen.read === null && r.res.parseResult, 'An Excel file goes straight to the reader');
check((await run((m, reply) => reply({ failed: 'engine' }))).res.failure === 'engine', 'The reader cannot be loaded: reported as such');
check((await run((m, reply, w) => w.onerror())).res.failure === 'offline', 'The reader file is missing: reported as not connected');
check((await run(() => {})).res.failure === 'timeout', 'Nothing moves for a long time: reported as too long');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
