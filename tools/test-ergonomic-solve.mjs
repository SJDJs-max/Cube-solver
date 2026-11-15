import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { verifySolution } from './verify-solution.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';

S.setMccFn(a => algSpeed(normalizeAlg(a)));
const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const scramble = C.invertAlg("F U F'");
const result = S.solveWithColor(scramble, tables, 'D', { crossCand: 1, crossSlack: 0, maxRot: 4, wMcc: 0.5 });
assert(result);
verifySolution(scramble, result);
const lastSlot = result.steps.find(s => s.stage === 'ZBLS' || s.stage === 'F2L');
assert(lastSlot, 'no F2L/ZBLS stage');
console.log(result.steps.map(s => `${s.stage}: ${s.alg}`).join('\n'));
assert(/y/.test(lastSlot.alg), `expected a y regrip for F/U case, got ${lastSlot.alg}`);
assert(/[RLrl]/.test(lastSlot.alg), `expected R/L moves after regrip, got ${lastSlot.alg}`);
for (const weight of [0, 1]) {
  const alternative = S.solveWithColor(scramble, tables, 'D', { crossCand: 1, crossSlack: 0, maxRot: 4, wMcc: weight });
  assert(alternative);
  verifySolution(scramble, alternative);
  const step = alternative.steps.find(s => s.stage === 'ZBLS' || s.stage === 'F2L');
  assert(/y/.test(step.alg) && /[RLrl]/.test(step.alg), `weight ${weight}: ${step.alg}`);
}
const restricted = S.solveWithColor(scramble, tables, 'D', { crossCand: 1, crossSlack: 0, maxRot: 0, faces: new Set(['F', 'U']), wMcc: 0.5 });
assert(restricted, 'F/U case must remain solvable when rotations are forbidden');
verifySolution(scramble, restricted);
assert.equal(restricted.rot, 0);
assert(restricted.steps.flatMap(s => s.alg.split(/\s+/)).every(t => 'FU'.includes(t[0])));
console.log('FU fallback respects the no-rotation move restrictions');
