import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { correctCenterOrientation } from '../src/centers.mjs';

export function verifySolution(scramble, result, requiredPairs = 0) {
  const physical = [scramble, result.inspection, ...result.steps.map(s => s.alg), C.invertAlg(result.inspection)].filter(Boolean).join(' ');
  // A solve may end on a re-gripped cube: align the centers first, then the
  // cubies must be exactly solved.
  assert(C.isSolved(C.applyAlg(C.solvedState(), correctCenterOrientation(physical))), 'cube is not fully solved');
  const state = C.reframe(C.applyAlg(C.solvedState(), scramble), result.inspection);
  const pairDone = (st, s) => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0;
  let path = '', previous = [], sawCross = false, lastSlot = null;
  for (const step of result.steps) {
    C.applyAlg(state, step.alg);
    path = [path, step.alg].filter(Boolean).join(' ');
    const correction = correctCenterOrientation(path).slice(path.length).trim();
    const normalized = C.applyAlg(C.cloneState(state), correction);
    if (step.stage.endsWith('Cross') || step.stage === 'F2L' || step.stage === 'ZBLS') {
      assert([C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB].every(e => normalized.epos[e] === e && normalized.erot[e] === 0), `${step.stage}: cross disturbed`);
      assert(previous.every(s => pairDone(normalized, s)), `${step.stage}: solved pair disturbed`);
      previous = S.SLOTS.filter(s => pairDone(normalized, s));
      if (step.stage.endsWith('Cross')) {
        sawCross = true;
        assert(previous.length >= requiredPairs, `${step.stage}: insufficient pairs`);
        if (previous.length === 1) lastSlot = S.SLOTS.indexOf(previous[0]);
      }
    }
    if (step.stage === 'F2L' || step.stage === 'ZBLS') {
      const slot = S.SLOTS.findIndex(s => s.name === step.slot);
      if (slot >= 0) lastSlot = slot;
    }
    if (step.stage === 'F2L') assert(pairDone(normalized, S.SLOTS.find(s => s.name === step.slot)), `F2L ${step.slot} incomplete`);
    if (step.stage === 'ZBLS') assert(previous.length === 4 && [0, 1, 2, 3].every(e => C.edgeOri(normalized, e) === 0), 'ZBLS incomplete');
  }
  if (requiredPairs && !sawCross) {
    const initial = C.reframe(C.applyAlg(C.solvedState(), scramble), result.inspection);
    assert(S.SLOTS.filter(s => pairDone(initial, s)).length >= requiredPairs, 'missing required XCross');
  }
}
