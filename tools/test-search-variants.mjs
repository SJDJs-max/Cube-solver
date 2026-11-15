import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';

S.buildCrossTable();
const scramble = "F' L U' D2 F2 R' F2 D' U L D B2 D' R' B' U L2 F";
const st = C.applyAlg(C.solvedState(), scramble), h = S.crossDist(st);
const crosses = S.enumerateCrosses(st, h + 1, 90, null);
assert(crosses.some(c => c.htm === h));
assert(crosses.some(c => c.htm === h + 1), 'no longer cross candidates retained');
for (const candidate of crosses) {
  const end = C.applyAlg(C.cloneState(st), candidate.alg);
  assert.equal(S.crossDist(end), 0);
}
console.log(`Cross alternatives include depths ${[...new Set(crosses.map(c => c.htm))].join(', ')}`);
