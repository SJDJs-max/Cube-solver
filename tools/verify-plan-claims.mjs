// Reproduce the headline claims of docs/xxc-optimization-plan.md.
// Run: node tools/verify-plan-claims.mjs
import * as C from '../src/cube.mjs';
import { enumerateWidePreSolve, inspectPreSolve } from '../src/presearch.mjs';
import { algSpeed } from './mcc.mjs';

const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const face8 = "R F D F2 R2 D' B D'";          // color frame, inspection x2
const wide8 = "l D B u2 L2 b' l u'";          // color frame, inspection x2, no trailing rotation
const eleven = "U' r' R2 U' R2 D' R2 U R' U' D'";
for (const [label, alg, insp] of [['face-8', face8, 'x2'], ['wide-8', wide8, 'x2'], ['11-move', eleven, "x' z'"]]) {
  const r = inspectPreSolve(scramble, insp, alg, 'U');
  console.log(`${label}: htm=${r.htm} cross=${r.cross} pairs=${r.pairs.join('/')} mcc=${algSpeed(alg)} wide=${r.wideOrSlice.join(' ')}`);
}
const root = C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2');
const faces = new Set(['U', 'R', 'F', 'D', 'L', 'B']);
for (const depth of [7, 8]) {
  const res = enumerateWidePreSolve(root, { exhaustive: true, k: 2, maxDepth: depth, allFrames: false, faces, collect: true });
  const flbr = res.roots.filter(r => r.mask === 0b1010);
  console.log(`old exhaustive 18/1 d${depth}: nodes=${res.diagnostics.nodes} all=${res.diagnostics.solutions} FL+BR=${flbr.length} minHtm=${flbr.length ? Math.min(...flbr.map(r => r.htm)) : '-'}`);
}
