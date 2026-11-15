// Separate validation pool; do not tune on these outputs and then call the
// same pool a blind test. Every returned algorithm is independently checked.
// node tools/stability-target-aware.mjs [start=30] [count=30] [nodes=2000000]
import fs from 'node:fs';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { validateResult } from '../src/search-task.mjs';
import { algSpeed } from './mcc.mjs';
const start = Number(process.argv[2]) || 30, count = Number(process.argv[3]) || 30, nodes = Number(process.argv[4]) || 2000000;
const pool = JSON.parse(fs.readFileSync(new URL('../web/public/wca-cubing.json', import.meta.url), 'utf8')).scrambles;
const raw = JSON.parse(fs.readFileSync(new URL('../web/public/data.json', import.meta.url), 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync(new URL('../web/public/cfop.json', import.meta.url), 'utf8'));
S.setMccFn(algSpeed); const tables = S.prepareTables(raw), rows = [];
for (let i = start; i < Math.min(pool.length, start + count); i++) for (const target of ['f2l', 'full']) {
  const color = ['U', 'D', 'R', 'L', 'F', 'B'][i % 6], mode = i % 2 ? 'zb' : 'cfop';
  const opts = { target, color, mode, xcross: 2, preMaxDepth: 12, maxRot: 4, objective: 'htm',
    deterministic: true, reuseResults: false, nodeLimit: nodes, resultCount: 3, beam: 8 };
  const reply = solveTargetAware(pool[i], tables, color, opts);
  for (const result of reply.results) if (!validateResult(pool[i], result, { ...opts, humanF2L: true })) throw new Error(`invalid result ${i}/${target}`);
  const row = { index: i, target, color, mode, htm: reply.results[0]?.htm ?? null, mcc: reply.results[0]?.mcc ?? null,
    returned: reply.results.length, rootNodes: reply.diagnostics.nodes, llEvaluations: reply.diagnostics.llEvaluations };
  rows.push(row); console.log(JSON.stringify(row));
  fs.writeFileSync('docs/target-aware-holdout.json', JSON.stringify({ date: '2026-11-03', start, count, nodes, rows }, null, 2) + '\n');
}
const summary = Object.fromEntries(['f2l', 'full'].map(target => {
  const list = rows.filter(r => r.target === target);
  return [target, { solved: list.filter(r => r.htm !== null).length, total: list.length, validatedResults: list.reduce((n, r) => n + r.returned, 0) }];
}));
fs.writeFileSync('docs/target-aware-holdout.json', JSON.stringify({ date: '2026-11-03', start, count, nodes, summary, rows }, null, 2) + '\n');
console.log('SUMMARY', JSON.stringify(summary));
