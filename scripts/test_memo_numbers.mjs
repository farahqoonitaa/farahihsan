#!/usr/bin/env node
// Every memo about an uploaded report gets its own number, and keeps it
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
let failed = 0;
const check = (ok, label) => { console.log(`${ok ? '✅ PASS' : '❌ FAIL'}: ${label}`); if (!ok) failed++; };
const code = html.slice(html.indexOf('    const MEMO_CODES ='), html.indexOf('    // The number as it stands in the memo'));

const store = {};
let now = new Date(2026, 11, 26);
const reports = {};
class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [now.getTime()])); } }
const sandbox = { Date: FakeDate, JSON, Math, Object, String, computeSchemeFigures: s => reports[s], localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } };
vm.createContext(sandbox);
vm.runInContext(`${code}; this.get = getMemoNumber;`, sandbox);
const memo = (scheme, entity, period, opts) => { reports[scheme] = { entity, period }; return sandbox.get(scheme, opts).number; };

check(memo('investasi', 'PT Alfa', '30 Juni 2026', {}) === 'ND-001/KI-INV/XII/2026' && !Object.keys(store).length, 'Format ND-001/KI-INV/XII/2026, and looking does not use up a number');
check(memo('investasi', 'PT Alfa', '30 Juni 2026', { assign: true }) === 'ND-001/KI-INV/XII/2026', 'Opening the memo reserves the number');
check(memo('investasi', 'PT Alfa Beta', '30 Juni 2026', { assign: true }) === 'ND-001/KI-INV/XII/2026', 'Correcting the name keeps the reserved number');
check(memo('investasi', 'PT Alfa Beta', '30 Juni 2026', { issue: true }) === 'ND-001/KI-INV/XII/2026', 'Exporting uses the number shown');
check(memo('investasi', 'PT Gama', '30 Juni 2026', { issue: true }) === 'ND-002/KI-INV/XII/2026', 'Another company gets the next number');
check(memo('pengendali', 'PT Gama', '30 Juni 2026', { issue: true }) === 'ND-003/KI-PENG/XII/2026', 'Another analysis gets its own number and code');
check(memo('investasi', 'pt alfa  beta', '30 Juni 2026', { assign: true }) === 'ND-001/KI-INV/XII/2026', 'The same report keeps its number when it is uploaded again');
check(memo('nonpengendali', 'PT Gama', '31 Maret 2026', { assign: true }) === 'ND-004/KI-MON/XII/2026', 'Non-Pengendali has its own code');
now = new Date(2027, 0, 2);
check(memo('investasi', 'PT Delta', '31 Desember 2026', { issue: true }) === 'ND-001/KI-INV/I/2027', 'Numbering starts again each year');
check(!html.includes('belum diberi nomor'), 'No memo says that its number is missing');
if (failed) { console.log(`❌ ${failed} failed`); process.exit(1); }
