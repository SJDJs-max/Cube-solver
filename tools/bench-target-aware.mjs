// Offline fixed-work comparison against the compatibility root pipeline.
// The shared cubie/macros already include correctness fixes; this is not a
// frozen checkout of the previous release. Root node budget is equal, macro
// and LL work are bounded and reported separately. No global-optimal claim.
// node tools/bench-target-aware.mjs [count=30] [root-nodes=2000000] [output]
import fs from 'node:fs';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { validateResult } from '../src/search-task.mjs';
import { algSpeed } from './mcc.mjs';

const count = Number(process.argv[2]) || 30, nodes = Number(process.argv[3]) || 2000000;
const output = process.argv[4] || 'docs/target-aware-benchmark.json';
const targets = process.argv[5] === 'full' ? ['full'] : process.argv[5] === 'f2l' ? ['f2l'] : ['f2l', 'full'];
const pool = JSON.parse(fs.readFileSync(new URL('../web/public/wca-cubing.json', import.meta.url), 'utf8')).scrambles;
const raw = JSON.parse(fs.readFileSync(new URL('../web/public/data.json', import.meta.url), 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync(new URL('../web/public/cfop.json', import.meta.url), 'utf8'));
S.setMccFn(algSpeed); const tables = S.prepareTables(raw), rows = [];
for (let i = 0; i < count; i++) for (const target of targets) {
  const scramble = pool[i], color = ['U', 'D', 'R', 'L', 'F', 'B'][i % 6], mode = i % 2 ? 'cfop' : 'zb';
  const common = { target, color, xcross: 2, objective: 'htm', mode, faces: null, maxRot: 4,
    preMaxDepth: 12, beam: 8, macroPerState: 4, genPerState: 4, resultCount: 3,
    humanF2L: true, maxMacroNodes: 6000, maxLlEvaluations: 600 };
  const row = { index: i, target, mode, color, scramble };
  for (const engine of i % 2 ? ['target-aware', 'legacy'] : ['legacy', 'target-aware']) {
    const started = performance.now(), ds = [], work = { macroNodes: 0, llEvaluations: 0 };
    let results, diag;
    if (engine === 'target-aware') {
      const reply = solveTargetAware(scramble, tables, color, { ...common, deterministic: true, reuseResults: false, nodeLimit: nodes });
      results = reply.results; diag = reply.diagnostics;
    } else {
      results = S.solveManyWithColor(scramble, tables, color, { ...common, engine: 'legacy', diagnostics: ds,
        useExactPreSolve: false, directWide: true, preSearchNodes: Math.floor(nodes / 2),
        preSolveNodeBudgets: { 2: Math.floor(nodes / 12) }, searchStats: work });
      diag = { ...work, nodes: ds.reduce((n, d) => n + (d.kind === 'face' ? d.combos.reduce((v, c) => v + c.nodes, 0) : d.nodes || 0), 0) };
    }
    for (const r of results) if (!validateResult(scramble, r, common)) throw new Error(`invalid ${engine} result at ${i}/${target}`);
    row[engine] = { htm: results[0]?.htm ?? null, mcc: results[0]?.mcc ?? null,
      ms: Math.round(performance.now() - started), rootNodes: diag.nodes,
      macroNodes: diag.macroNodes, llEvaluations: diag.llEvaluations, llMs: Math.round(diag.llMs || 0),
      warmupMs: diag.warmupMs || 0, results: results.length };
  }
  rows.push(row); console.log(JSON.stringify(row));
  fs.writeFileSync(output, JSON.stringify({ date: '2026-11-03', count, rootNodeBudget: nodes,
    scope: 'fixed root-work, current compatibility root pipeline vs target-aware; macro/LL work separately bounded; cold/elapsed times reported', rows }, null, 2) + '\n');
}
const summaries = {};
for (const target of targets) {
  const group = rows.filter(r => r.target === target);
  const summary = Object.fromEntries(['legacy', 'target-aware'].map(engine => {
    const solved = group.map(r => r[engine]).filter(r => r.htm !== null), times = solved.map(r => r.ms).sort((a, b) => a - b);
    return [engine, { solved: solved.length, total: group.length,
      meanHtm: solved.length ? +(solved.reduce((n, r) => n + r.htm, 0) / solved.length).toFixed(2) : null,
      p50ms: times[Math.floor(times.length * 0.5)] ?? null, p95ms: times[Math.min(times.length - 1, Math.floor(times.length * 0.95))] ?? null }];
  }));
  const paired = group.filter(r => r.legacy.htm !== null && r['target-aware'].htm !== null);
  summaries[target] = { engines: summary, paired: { count: paired.length,
    legacyMeanHtm: +(paired.reduce((n, r) => n + r.legacy.htm, 0) / paired.length).toFixed(2),
    targetAwareMeanHtm: +(paired.reduce((n, r) => n + r['target-aware'].htm, 0) / paired.length).toFixed(2),
    improvedHtm: paired.filter(r => r['target-aware'].htm < r.legacy.htm).length,
    equalHtm: paired.filter(r => r['target-aware'].htm === r.legacy.htm).length,
    regressedHtm: paired.filter(r => r['target-aware'].htm > r.legacy.htm).length } };
  console.log('SUMMARY', target, JSON.stringify(summary));
}
fs.writeFileSync(output, JSON.stringify({ date: '2026-11-03', count, rootNodeBudget: nodes,
  scope: 'fixed root-work, current compatibility root pipeline vs target-aware; macro/LL work separately bounded; cold/elapsed times reported',
  processPeakRssMb: +(process.resourceUsage().maxRSS / 1024).toFixed(1), summaries, rows }, null, 2) + '\n');
