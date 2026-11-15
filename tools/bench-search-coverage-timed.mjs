// Observe quality under the actual strength-3 time and node ceilings.
import fs from 'node:fs';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { validateResult } from '../src/search-task.mjs';
import * as B from '../../cube-backups/cube-backup-20261104-search-coverage/src/solver.mjs';
import { solveTargetAware as solveBefore } from '../../cube-backups/cube-backup-20261104-search-coverage/src/search-planner.mjs';
import { algSpeed } from './mcc.mjs';
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
S.setMccFn(algSpeed); B.setMccFn(algSpeed);
const tables = S.prepareTables(raw), beforeTables = B.prepareTables(raw);
const pool = JSON.parse(fs.readFileSync('web/public/wca-cubing.json', 'utf8')).scrambles, rows = [];
for (let index = 0; index < 6; index++) {
  const color = ['U', 'D', 'R', 'L', 'F', 'B'][index], mode = index % 2 ? 'cfop' : 'zb';
  const opts = { target: 'full', xcross: 2, mode, objective: 'htm', maxRot: 4, preMaxDepth: 12,
    beam: 20, genPerState: 4, resultCount: 3, reuseResults: false, nodeLimit: 20000000, budgetMs: 10000 };
  const row = { index, color, mode };
  for (const phase of index % 2 ? ['after', 'before'] : ['before', 'after']) {
    const reply = phase === 'after' ? solveTargetAware(pool[index], tables, color, opts) : solveBefore(pool[index], beforeTables, color, opts);
    for (const r of reply.results) if (!validateResult(pool[index], r, { ...opts, humanF2L: true })) throw new Error(`invalid ${index}/${phase}`);
    row[phase] = { htm: reply.results[0]?.htm ?? null, mcc: reply.results[0]?.mcc ?? null,
      ms: reply.diagnostics.ms, nodes: reply.diagnostics.nodes, evaluated: reply.diagnostics.evaluatedRoots, ll: reply.diagnostics.llEvaluations };
  }
  rows.push(row); console.log(JSON.stringify(row));
  fs.writeFileSync('docs/search-coverage-timed.json', JSON.stringify({ date: '2026-11-04', note: 'Alternating before/after order; same 10s hot search / 20M nodes / 600 LL ceilings. Time-budget results depend on device and load.', opts, rows }, null, 2) + '\n');
}
