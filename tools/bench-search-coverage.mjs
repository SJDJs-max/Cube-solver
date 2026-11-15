// Fixed budget comparison against the snapshot taken before coverage changes.
// node tools/bench-search-coverage.mjs before|after|holdout [count=30] [start=0]
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { algSpeed } from './mcc.mjs';
const phase = process.argv[2] || 'after', count = Number(process.argv[3] || 30), startIndex = Number(process.argv[4] || 0);
const base = phase === 'before' ? 'D:/dsh_workspace/cube-backups/cube-backup-20261104-search-coverage/src/' : new URL('../src/', import.meta.url).href;
const moduleURL = name => base.startsWith('file:') ? new URL(name, base).href : pathToFileURL(base + name).href;
const S = await import(moduleURL('solver.mjs'));
const { solveTargetAware } = await import(moduleURL('search-planner.mjs'));
const { validateResult } = await import(moduleURL('search-task.mjs'));
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
const pool = JSON.parse(fs.readFileSync('web/public/wca-cubing.json', 'utf8')).scrambles;
S.setMccFn(algSpeed);
const tables = S.prepareTables(raw), rows = [];
const file = `docs/search-coverage-${phase}.json`;
const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sourceHashes = Object.fromEntries(['solver.mjs', 'search-planner.mjs', 'search-task.mjs', 'orientation.mjs'].map(name => [name, digest(new URL(moduleURL(name)))]));
const dataHashes = Object.fromEntries(['data.json', 'cfop.json', 'wca-cubing.json'].map(name => [name, digest('web/public/' + name)]));
for (let index = startIndex; index < Math.min(pool.length, startIndex + count); index++) for (const target of ['f2l', 'full']) {
  const color = ['U', 'D', 'R', 'L', 'F', 'B'][index % 6], mode = index % 2 ? 'cfop' : 'zb';
  const opts = { target, color, mode, xcross: 2, objective: 'htm', maxRot: 4, preMaxDepth: 12,
    beam: 8, genPerState: 4, resultCount: 3, deterministic: true, reuseResults: false,
    nodeLimit: 2000000, maxMacroNodes: 6000, maxLlEvaluations: 600 };
  const start = performance.now(), reply = solveTargetAware(pool[index], tables, color, opts);
  for (const result of reply.results) if (!validateResult(pool[index], result, { ...opts, humanF2L: true })) throw new Error(`invalid ${index}/${target}`);
  const { nodes, generatedRoots, evaluatedRoots, macroNodes, llEvaluations, rejectedResults } = reply.diagnostics;
  const row = { index, target, color, mode, htm: reply.results[0]?.htm ?? null, mcc: reply.results[0]?.mcc ?? null,
    returned: reply.results.length, ms: Math.round(performance.now() - start), nodes, generatedRoots, evaluatedRoots, macroNodes, llEvaluations, rejectedResults };
  rows.push(row); console.log(JSON.stringify(row));
  fs.writeFileSync(file, JSON.stringify({ phase, date: '2026-11-04', startIndex, count, sourceHashes, dataHashes, nodeVersion: process.version,
    work: '2M root nodes / 6000 macro nodes / 600 LL evaluations; deterministic; default candidate width', rows }, null, 2) + '\n');
}
