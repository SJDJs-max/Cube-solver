// Deterministic exact-depth sampling. Wall time is a measurement, never the
// stop condition. The actual root/continuation work counters are reported.
// node tools/measure-root-sampling.mjs [nodes-per-combo] [depth] [output.json]
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { solvedMask, popcount, validateResult } from '../src/search-task.mjs';
import { algSpeed } from './mcc.mjs';

const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const nodes = Number(process.argv[2]) || 5_000_000, depth = Number(process.argv[3]) || 11;
S.setMccFn(algSpeed);
const tables = S.prepareTables(JSON.parse(fs.readFileSync(new URL('../web/public/data.json', import.meta.url), 'utf8')));
S.buildCrossTable(); for (let s = 0; s < 4; s++) S.pairDistTable(s);
const root = C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2');
const records = [];
for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) {
  const diagnostics = [], started = performance.now();
  const roots = S.enumerateXCrosses(root, null, 2, 200, 0, nodes, depth, false, diagnostics, { slots: [a, b], minDepth: depth });
  const counts = {}, shortTail = [], sampled = [];
  for (const r of roots) {
    const st = C.applyAlg(C.cloneState(root), r.alg), count = popcount(solvedMask(st));
    counts[count] = (counts[count] || 0) + 1;
    if (count >= 3) {
      const result = S.continueFromPreSolve(st, { ...r, crossKind: 2 }, tables, { target: 'f2l', beam: 6 });
      if (result) {
        result.inspection = 'x2'; result.color = 'U'; result.preSolvePairs = 2;
        if (validateResult(scramble, result, { target: 'f2l', xcross: 2, humanF2L: true, preMaxDepth: depth })) shortTail.push(result);
      }
    }
  }
  // Include an evenly spaced sample of two-pair roots rather than silently
  // interpreting unassessed tails as failures.
  for (const index of [...new Set(Array.from({ length: Math.min(8, roots.length) }, (_, i) => Math.floor(i * roots.length / Math.min(8, roots.length))))]) {
    const r = roots[index], st = C.applyAlg(C.cloneState(root), r.alg);
    const result = S.continueFromPreSolve(st, { ...r, crossKind: 2 }, tables, { target: 'f2l', beam: 6 });
    sampled.push({ index, htm: result?.htm ?? null });
  }
  const best = shortTail.sort((a, b) => a.htm - b.htm || a.mcc - b.mcc)[0];
  const record = { slots: [a, b], depth, diagnostics, actualPairCounts: counts,
    completeShortTails: shortTail.length, shortTailBest: best ? { htm: best.htm, steps: best.steps } : null,
    sampledContinuations: sampled, elapsedMs: Math.round(performance.now() - started) };
  records.push(record); console.log(JSON.stringify(record));
}
if (process.argv[4]) fs.writeFileSync(process.argv[4], JSON.stringify({ scramble, inspection: 'x2', faces: 'face turns for roots; verified human macros for continuations', nodeBudgetPerCombo: nodes, records }, null, 2) + '\n');
