import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { validateResult, compareResults } from '../src/search-task.mjs';
import { algSpeed } from './mcc.mjs';
S.setMccFn(algSpeed);
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
const tables = S.prepareTables(raw);
const scramble = "U L' D2 L2 D' R2 F2 D B2 U2 F2 R2 L' F' L2 F' L R' B2";
const opts = { color: 'R', target: 'full', mode: 'zb', xcross: 1, xcrossMarked: true,
  objective: 'htm', maxRot: 4, preMaxDepth: 12, beam: 20, resultCount: 5,
  genPerState: 4, nodeLimit: 20000000, reuseResults: false, budgetMs: 10000 };
// Automatic discovery must run before any directed replay warms its caches.
const timed = process.argv.includes('--timed'), searchOpts = { ...opts, deterministic: !timed };
const reply = solveTargetAware(scramble, tables, 'R', searchOpts);
const { combos, ...diagnostics } = reply.diagnostics;
fs.writeFileSync(`docs/search-coverage-23step${timed ? '-timed' : ''}.json`, JSON.stringify({ opts: searchOpts, result: reply.results[0], diagnostics }, null, 2) + '\n');
assert(reply.results.length && reply.results[0].htm <= 23, `automatic discovery: ${reply.results[0]?.htm}, ${JSON.stringify(diagnostics)}`);
assert(reply.results.every(r => r.searchMode === 'automatic' && r.preSolveSource !== 'verified-input'));
for (const r of reply.results) assert(validateResult(scramble, r, { ...opts, humanF2L: true }));
console.log('Automatic cold search:', reply.results[0].htm, reply.results[0].inspection, reply.results[0].steps.map(s => s.alg).join(' / '));
const provided = solveTargetAware(scramble, tables, 'R', { ...opts, deterministic: true,
  preSolveInput: { inspection: 'x z', alg: "L2 D2 U' B2 D'" } });
assert(provided.results.length && provided.results[0].htm <= 23, `provided continuation: ${provided.results[0]?.htm}`);
for (const r of provided.results) assert(validateResult(scramble, r, { ...opts, humanF2L: true }));
console.log('Default continuation recovers', provided.results[0].htm);
// An independent CFOP regression: wider insertion coverage must not squeeze
// the slightly longer intermediate pair out before its short LL is evaluated.
const pool = JSON.parse(fs.readFileSync('web/public/wca-cubing.json', 'utf8')).scrambles;
const cfopOpts = { ...opts, color: 'B', mode: 'cfop', xcross: 2, xcrossMarked: false,
  beam: 8, deterministic: true, nodeLimit: 2000000 };
const cfop = solveTargetAware(pool[11], tables, 'B', cfopOpts);
assert(cfop.results.length && cfop.results[0].htm <= 31, `CFOP intermediate coverage: ${cfop.results[0]?.htm}`);
for (const r of cfop.results) assert(validateResult(pool[11], r, { ...cfopOpts, humanF2L: true }));
console.log('CFOP intermediate coverage:', cfop.results[0].htm);
for (const mode of ['zb', 'cfop']) {
  const short = "R U R' F U F'";
  const mccOpts = { ...opts, color: 'D', mode, xcrossMarked: false, objective: 'mcc',
    maxRot: 0, faces: new Set('URFDLB'), preMaxDepth: 5, beam: 8, resultCount: 3,
    deterministic: true, nodeLimit: 200000, maxLlEvaluations: 100 };
  const reply = solveTargetAware(short, tables, 'D', mccOpts);
  assert(reply.results.length);
  for (const r of reply.results) assert(validateResult(short, r, { ...mccOpts, humanF2L: true }));
  for (let i = 1; i < reply.results.length; i++) assert(compareResults(reply.results[i - 1], reply.results[i], 'mcc') <= 0);
  console.log(mode, 'MCC order and physical validity:', reply.results[0].mcc);
}
