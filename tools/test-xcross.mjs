import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';

S.buildCrossTable();
const scramble = process.argv.slice(2).join(' ') || 'D';
const root = C.applyAlg(C.solvedState(), scramble);
for (const k of [1, 2, 3]) {
  const results = S.enumerateXCrosses(root, null, k, 1, k === 3 ? 8 : 4);
  assert(results.length, `no ${k}-pair cross found`);
  for (const result of results) {
    const state = C.applyAlg(C.cloneState(root), result.alg);
    for (const edge of [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB]) assert(state.epos[edge] === edge && state.erot[edge] === 0);
    const pairs = S.SLOTS.filter(s => state.cpos[s.c] === s.c && state.crot[s.c] === 0 && state.epos[s.e] === s.e && state.erot[s.e] === 0).length;
    assert(pairs >= k, `expected ${k} pairs, got ${pairs}`);
    assert.equal(result.mask.toString(2).replaceAll('0', '').length, k);
  }
  console.log(`${k}-pair cross: ${results.length} valid candidates`);
}
