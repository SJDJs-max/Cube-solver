// Quantify frame-start and solution duplication in exhaustive presearch.
// Run: node tools/diag-frames.mjs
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
    exhaustive: true, k: 2, maxDepth: depth, allFrames: frames, faces, collect: true,
  });
  const d = res.diagnostics;
  const algs = new Set(res.roots.map(r => r.alg));
  const keys = new Set(res.roots.map(r => `${r.inspection}|${r.moves}`));
  console.log(`${label}: nodes=${d.nodes} solutions=${d.solutions} uniqueAlg=${algs.size} uniqueInsp+alg=${keys.size} ms=${Math.round(performance.now() - t0)}`);
}
run('18/1 d8', { depth: 8, faces: FACE18, frames: false });
run('18/24 d8', { depth: 8, faces: FACE18, frames: true });
run('45/1 d7', { depth: 7, faces: WIDE, frames: false });
run('45/24 d7', { depth: 7, faces: WIDE, frames: true });
