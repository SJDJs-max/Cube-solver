import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';

const rotations = ['', 'x', "x'", 'x2', 'y', "y'", 'y2', 'z', "z'", 'z2'];
const scramble = "R U F2 L' D B";
for (const rotation of rotations) {
  const state = C.applyAlg(C.solvedState(), scramble);
  const frame = C.reframe(state, rotation);
  assert(C.isSolved(C.reframe(C.solvedState(), rotation)), `solved ${rotation}`);
  assert.equal(C.stateKey(C.reframe(frame, C.invertAlg(rotation))), C.stateKey(state), `round trip ${rotation}`);
  // Rotating the physical cube, applying a local move, then undoing the
  // inspection must agree with changing reference frames around that move.
  for (const move of ['U', 'R', 'F', 'D', 'L', 'B']) {
    const local = C.applyAlg(C.cloneState(frame), move);
    const unframed = C.reframe(local, C.invertAlg(rotation));
    const physical = C.applyAlg(C.cloneState(state), [rotation, move, C.invertAlg(rotation)].filter(Boolean));
    assert.equal(C.stateKey(unframed), C.stateKey(physical), `${rotation} ${move}`);
  }
}
console.log('Reference frame tests passed');
