import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { centersAfter } from '../src/centers.mjs';

for (const alg of ["F U F'", "F U", "B U' B'", "U F U' F' R U R'", "f U f'"]) {
  const variants = S.ergonomicVariants({ alg }, { ergo: true, maxRot: 8, faces: null });
  assert.equal(variants.length, 2, alg);
  const expected = C.applyAlg(C.solvedState(), alg);
  for (const variant of variants) {
    assert.equal(C.stateKey(C.applyAlg(C.solvedState(), variant.alg)), C.stateKey(expected), `${alg} / ${variant.alg}`);
    assert.deepEqual(centersAfter(variant.alg), centersAfter(alg));
    assert(variant.alg.includes('y'));
    assert(S.humanPenalty([{ stage: 'F2L', alg: variant.alg }]) < S.humanPenalty([{ stage: 'F2L', alg }]));
    console.log(`${alg} -> ${variant.alg}`);
  }
}
assert.equal(S.ergonomicVariants({ alg: "F U F'" }, { ergo: true, maxRot: 0 }).length, 0);
assert.equal(S.ergonomicVariants({ alg: "F U F'" }, { ergo: true, maxRot: 4, faces: new Set(['F', 'U']) }).length, 0);
assert.equal(S.ergonomicVariants({ alg: "R U R'" }, { ergo: true, maxRot: 4 }).length, 0);
