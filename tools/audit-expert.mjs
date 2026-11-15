import * as C from '../src/cube.mjs';
import { centersAfter } from '../src/centers.mjs';
import assert from 'node:assert/strict';
import { htmOf } from '../src/solver.mjs';
import { normalizeAlg, algSpeed } from './mcc.mjs';

const examples = [
  [41, "F' L U' D2 F2 R' F2 D' U L D B2 D' R' B' U L2 F", "z2 y", "L F U' R' U R' F D y' R U' R2' U R y' R' U2' R U' R' U R U' R U2' R' r U' r' U' r U r' U R U2 R D r' U2 r D' R2'"],
  [40, "F' R' D' F D' R2 U R2 F2 L' F L2 D B' D2 R F R2", 'y2', "r' D' U2' L' U' R' y U' L U L' U R U R' U' L' U L y L' U2 L U2' L' U L U' r U2 R2' F R F' U2 r' R U R U' R' U"],
  [47, "D R' L' B R' D' R' U2 F' L D' B U' L2 U L' D2 L2", "y' x'", "R F2 U' D' R' U R' U' D2 R' U' R y U R' U' R D2 U y' U R U R' D2 U2 F U R U' R2' F' R U R' U2' R F U' R' U R U R' U R U' F' U"],
  [40, "B2 D2 U2 F L' B D' U2 B D2 R F2 D B L' D' F' U2", "y2 z'", "r2' F D' F D2 R' F R y R U R' y' R U R' U R U' R' U F' r U r' U2 r' F r U' R U R2' D' R U R' D R2 U2' R' U2"],
  [43, "D' U2 L D L F' U' F' D2 U R D2 U' B F U L'", "z'", "R' D' r U' D F' D R' u U2 L' U' L R' U' R U D' R U R' D U' F' U2 r' F r F U R' U2 R U2 R' F R U R' U' R' F' R2"],
];

// A solved cube may be held in any of the 24 orientations.
const queue = [{ state: C.solvedState(), alg: '' }], solvedKeys = new Map([[C.stateKey(queue[0].state), JSON.stringify(centersAfter(''))]]);
for (let i = 0; i < queue.length; i++) for (const r of ['x', 'y', 'z']) {
  const next = C.applyAlg(C.cloneState(queue[i].state), r), key = C.stateKey(next);
  const alg = [queue[i].alg, r].filter(Boolean).join(' ');
  if (!solvedKeys.has(key)) { solvedKeys.set(key, JSON.stringify(centersAfter(alg))); queue.push({ state: next, alg }); }
}
for (const [reported, scramble, inspection, raw] of examples) {
  const alg = normalizeAlg(raw);
  const full = [scramble, inspection, alg].join(' ');
  const state = C.applyAlg(C.solvedState(), full);
  const solvedUpToRotation = solvedKeys.get(C.stateKey(state)) === JSON.stringify(centersAfter(full));
  assert(solvedUpToRotation, `expert example ${reported} is not solved relative to its centers`);
  assert.equal(htmOf(alg.split(' ')), reported, `expert example ${reported}: step-count mismatch`);
  console.log(JSON.stringify({ reported, calculated: htmOf(alg.split(' ')), mcc: +algSpeed(alg).toFixed(2), tokensExcludingRotations: alg.split(' ').filter(t => !'xyz'.includes(t[0])).length, solvedUpToRotation }));
}
