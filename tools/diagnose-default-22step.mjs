// Automatic discovery only; no known prefix or full solution is injected.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { algSpeed } from './mcc.mjs';
import { validateResult } from '../src/search-task.mjs';
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const modes = process.argv.includes('--all-modes') ? ['auto', 'zb', 'cfop'] : ['auto'];
const deterministic = process.argv.includes('--deterministic');
const versions = [
  ['current', new URL('../src/', import.meta.url).href],
  ['before-coverage', new URL('../../cube-backups/cube-backup-20261104-search-coverage/src/', import.meta.url).href],
];
const rows = [];
for (const [version, base] of versions) {
  const S = await import(new URL('solver.mjs', base).href);
  const { solveTargetAware } = await import(new URL('search-planner.mjs', base).href);
  S.setMccFn(algSpeed);
  const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
  raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
  const tables = S.prepareTables(raw);
  for (const mode of modes) {
    const opts = { target: 'full', xcross: 2, mode, objective: 'htm', color: 'U', maxRot: 4,
      maxHtm: 0, preMaxDepth: 12, beam: 20, genPerState: 4, resultCount: 10,
      budgetMs: 10000, nodeLimit: 20000000, reuseResults: false, deterministic, extensions: [] };
    const seenSkips = [];
    const reply = solveTargetAware(scramble, tables, 'U', { ...opts, onCandidate: r => {
      if (r.htm <= 22 && !r.steps.some(s => ['ZBLL', 'OLL', 'PLL', 'COLL', 'OLLCP', '1LLL'].includes(s.stage))) seenSkips.push(r);
    } });
    for (const r of reply.results) if (!validateResult(scramble, r, { ...opts, humanF2L: true })) throw new Error('invalid result');
    const { combos, ...diagnostics } = reply.diagnostics;
    rows.push({ version, opts, results: reply.results, seenSkips, diagnostics });
    fs.writeFileSync(`docs/default-22step-diagnostic${deterministic ? '-deterministic' : ''}.json`, JSON.stringify({ scramble, rows }, null, 2) + '\n');
    console.log(JSON.stringify({ version, mode, best: reply.results[0], seenSkips: seenSkips.length, roots: diagnostics.evaluatedRoots, ll: diagnostics.llEvaluations, nodes: diagnostics.nodes }));
  }
}
