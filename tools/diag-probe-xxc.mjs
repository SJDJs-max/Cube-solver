// Diagnostic probe: how far can the current exhaustive presearch actually go?
// Run: node tools/diag-probe-xxc.mjs
import { performance } from 'node:perf_hooks';
import * as C from '../src/cube.mjs';
import { enumerateWidePreSolve, widePreSolveLowerBound } from '../src/presearch.mjs';

const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const root = C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2');

console.log('--- lower bounds for XXC (k=2) ---');
const labels = ['FR+FL', 'FR+BL', 'FR+BR', 'FL+BL', 'FL+BR', 'BL+BR'];
const masks = [0b0011, 0b0101, 0b1001, 0b0110, 0b1010, 0b1100];
masks.forEach((mask, i) => {
  const t0 = performance.now();
  const h = widePreSolveLowerBound(root, mask);
  console.log(labels[i].padEnd(6), 'h =', h, `(${Math.round(performance.now() - t0)} ms)`);
});
console.log('h(mask=0, cross) =', widePreSolveLowerBound(root, 0));

for (const depth of [6, 7, 8, 9, 10]) {
  const t0 = performance.now();
  const res = enumerateWidePreSolve(root, {
    exhaustive: true, k: 2, maxDepth: depth, allFrames: false,
    faces: new Set(['U', 'R', 'F', 'D', 'L', 'B']),
    collect: false,
  });
  const d = res.diagnostics;
  console.log(`depth<=${depth}: nodes=${d.nodes} completed=${d.completedDepth} last=${d.lastDepth} solutions=${d.solutions} stopped=${d.stopped} ms=${Math.round(performance.now() - t0)}`);
}
