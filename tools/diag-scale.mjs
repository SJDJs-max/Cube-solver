// Measure how the exhaustive presearch scales with move set / frame starts.
// Run: node tools/diag-scale.mjs
// Note: the 45-move/1-frame depth-9 case is intentionally omitted; it does not
// finish in a reasonable time (the depth-8 case is already 7.3M nodes).
import { performance } from 'node:perf_hooks';
import * as C from '../src/cube.mjs';
import { enumerateWidePreSolve } from '../src/presearch.mjs';

const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const root = C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2');
const FACE18 = new Set(['U', 'R', 'F', 'D', 'L', 'B']);
const WIDE = new Set(['U', 'R', 'F', 'D', 'L', 'B', 'r', 'l', 'u', 'd', 'f', 'b', 'M', 'E', 'S']);

function run(label, { depth, faces, frames }) {
  const t0 = performance.now();
  const res = enumerateWidePreSolve(root, {
    exhaustive: true, k: 2, maxDepth: depth, allFrames: frames, faces, collect: false,
  });
  const d = res.diagnostics;
  console.log(`${label}: nodes=${d.nodes} completed=${d.completedDepth} solutions=${d.solutions} stopped=${d.stopped} ms=${Math.round(performance.now() - t0)}`);
}

run('18moves/1frame d9', { depth: 9, faces: FACE18, frames: false });
run('45moves/1frame d7', { depth: 7, faces: WIDE, frames: false });
run('45moves/1frame d8', { depth: 8, faces: WIDE, frames: false });
run('18moves/24frame d8', { depth: 8, faces: FACE18, frames: true });
run('45moves/24frame d7', { depth: 7, faces: WIDE, frames: true });
