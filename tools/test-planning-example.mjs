import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { normalizeAlg, algSpeed } from './mcc.mjs';
import { centersAfter, correctCenterOrientation } from '../src/centers.mjs';
import { verifySolution } from './verify-solution.mjs';

const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const originalPrefix = "R D2 F' R2 D L2 U F' U D F y R' U' R U2 L U L'";
const prefixState = C.applyAlg(C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2'), originalPrefix);
const endings = [];
for (const alternative of ["y2 U2 L' U L", "U L' U2 L", "y2 U L' U2 L"]) {
  const path = `${originalPrefix} ${alternative}`;
  const correction = correctCenterOrientation(path).slice(path.length).trim();
  const st = C.applyAlg(C.applyAlg(C.cloneState(prefixState), alternative), correction);
  const pairs = S.SLOTS.filter(s => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0).length;
  const eo = [0, 1, 2, 3].every(i => C.edgeOri(st, i) === 0);
  endings.push({ pairs, eo, key: C.stateKey(st) });
  console.log(`Given ZBLS alternative ${alternative}: ${pairs} pairs, EO ${eo}`);
}
assert(endings[0].pairs === 4 && endings[0].eo && endings[2].pairs === 4 && endings[2].eo);
assert.notEqual(endings[0].key, endings[2].key, 'different insertions should lead to different last-layer states');
assert(S.u2InsertionVariants({ alg: "y2 U2 L' U L" }, { maxRot: 4, faces: null }).some(m => m.alg === "y2 U L' U2 L"), 'U2 candidate was not generated for the original ZBLS');
const classic = ["U' r' R2 U' R2' D' R2 U R' U' D'", "R' U' R", "L' U' L", "R' U R U R' U2' R U R D R' U2 R D' R'"] .map(normalizeAlg);
assert.equal(S.htmOf(classic.flatMap(x => x.split(' '))), 32);
const rotations = [''];
const seen = new Set();
for (let i = 0; i < rotations.length; i++) {
  const rot = rotations[i], key = JSON.stringify(centersAfter(rot));
  if (seen.has(key)) continue;
  seen.add(key);
  for (const r of ['x', 'y', 'z']) rotations.push([rot, r].filter(Boolean).join(' '));
}
const matching = rotations.filter(rot => {
  const alg = [scramble, rot, ...classic].filter(Boolean).join(' ');
  return C.isSolved(C.applyAlg(C.solvedState(), correctCenterOrientation(alg)));
});
console.log('Classic example matching inspection:', matching);
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
S.setMccFn(a => algSpeed(normalizeAlg(a)));
const tables = S.prepareTables(raw);
const options = { xcross: 2, maxRot: 4, beam: 20, crossCand: 4, resultCount: 10, wMcc: 0.5, compute: true, genPerState: 3 };
const result = S.solveManyWithColor(scramble, tables, 'U', options)[0];
assert(result, 'no XXCross + ZB result');
verifySolution(scramble, result, 2);
assert(result.htm <= 32, `planning example regressed to ${result.htm} moves`);
console.log('Computed solution:', result.htm, result.mcc, result.steps.map(s => `${s.stage}: ${s.alg}`).join(' / '));
