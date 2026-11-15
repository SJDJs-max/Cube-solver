import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { centersAfter } from '../src/centers.mjs';
import { verifySolution } from './verify-solution.mjs';

const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const scramble = process.argv.slice(2).join(' ') || "R U F2 L' D B";
for (const k of [0, 1, 2, 3]) {
  const list = S.solveManyWithColor(scramble, tables, 'D', { target: 'cross', xcross: k, resultCount: 10, crossCand: 10, beam: 12 });
  assert(list.length, `no ${k}-pair cross`);
  if (k === 0) assert(list.length > 1, 'expected multiple distinct cross candidates');
  if (k === 0 && process.argv.length === 2) assert(list.some(r => r.planningBonus > 0), 'three-move pair preference not observed');
  assert.equal(new Set(list.map(r => r.steps.map(s => s.alg).join(' '))).size, list.length);
  for (const result of list) {
    const st = C.applyAlg(C.solvedState(), [scramble, ...result.steps.map(s => s.alg)].join(' '));
    assert([C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB].every(e => st.epos[e] === e && st.erot[e] === 0));
    assert(S.SLOTS.filter(s => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0).length >= k);
  }
  console.log(`${k}-pair cross: ${list.length} distinct validated results`);
}
const f2ls = S.solveManyWithColor(scramble, tables, 'D', { target: 'f2l', resultCount: 5, crossCand: 8, beam: 20 });
assert(f2ls.length, 'no F2L result');
for (const result of f2ls) {
  const st = C.applyAlg(C.solvedState(), [scramble, ...result.steps.map(s => s.alg)].join(' '));
  assert(S.SLOTS.every(s => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0));
  assert([C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB].every(e => st.epos[e] === e && st.erot[e] === 0));
  assert(result.steps.every(s => s.stage !== 'ZBLS' && s.stage !== 'ZBLL'));
}
console.log(`F2L: ${f2ls.length} validated results`);
for (const color of ['U', 'F', 'B', 'R', 'L']) {
  for (const target of ['cross', 'f2l']) {
    const result = S.solveManyWithColor(scramble, tables, color, { target, resultCount: 1, beam: 12, crossCand: 3 })[0];
    assert(result, `${color} ${target}`);
    const st = C.reframe(C.applyAlg(C.solvedState(), scramble), result.inspection);
    for (const step of result.steps) C.applyAlg(st, step.alg);
    assert([C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB].every(e => st.epos[e] === e && st.erot[e] === 0), `${color} ${target} cross`);
    if (target === 'f2l') assert(S.SLOTS.every(s => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0), `${color} F2L`);
  }
}
console.log('Partial targets verified for all six colors');
const full = S.solveManyWithColor(scramble, tables, 'D', { target: 'full', resultCount: 5, crossCand: 5, beam: 12 });
assert(full.length > 1 && full.length <= 5, 'full solve should expose multiple real candidates');
for (const candidate of full) {
  verifySolution(scramble, candidate);
  assert(candidate.steps.every(s => S.rotCount(s.alg.split(/\s+/)) <= 1), 'stage has more than one rotation');
}
console.log(`Full solve: ${full.length} distinct validated candidates`);
const original = [{ stage: 'F2L', alg: "R y'" }, { stage: 'ZBLS', alg: 'y2 U' }];
const cleaned = S.cleanSteps(original);
assert.equal(cleaned.map(s => s.alg).join(' '), 'R y U');
const before = original.map(s => s.alg).join(' '), after = cleaned.map(s => s.alg).join(' ');
assert.equal(C.stateKey(C.applyAlg(C.solvedState(), before)), C.stateKey(C.applyAlg(C.solvedState(), after)));
assert.deepEqual(centersAfter(before), centersAfter(after));
console.log('Cross-stage rotations preserve cubies and centers');
const one = S.humanPenalty([{ stage: 'F2L', alg: "R U R'", newPairs: 1 }]);
const multi = S.humanPenalty([{ stage: 'F2L', alg: "R U R'", newPairs: 2 }]);
assert.equal(multi, one - 1);
console.log('Multi-slot completion gets the intended modest score bonus');
const equivalent = [
  { score: 3, htm: 2, steps: [{ stage: 'Cross', alg: 'R R' }] },
  { score: 2, htm: 1, steps: [{ stage: 'Cross', alg: 'R2' }] },
  { score: 4, htm: 1, steps: [{ stage: 'Cross', alg: 'L2' }] },
  { score: 5, htm: 1, steps: [{ stage: 'Cross', alg: 'R2 y' }] },
];
const unique = S.deduplicateSolutions('', equivalent);
assert.equal(unique.length, 2);
assert.equal(unique[0].steps[0].alg, 'R2');
console.log('Equivalent stage states keep the better solution');
