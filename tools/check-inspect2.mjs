import { inspectPreSolve } from '../src/presearch.mjs';
const s = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
for (const alg of ["R B U B2 R2 U' F U'", "R B U B2 R2 U' F U' x2", "x2 R F D F2 R2 D' B D'"]) {
  try { console.log(alg, inspectPreSolve(s, '', alg, 'U')); } catch(e) { console.log(alg, 'err', e.message); }
}
