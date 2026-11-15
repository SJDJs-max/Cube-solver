import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';

const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const scramble = "F' L U' D2 F2 R' F2 D' U L D B2 D' R' B' U L2 F";
for (const k of [2, 3]) {
  const result = S.solveWithColor(scramble, tables, 'D', { xcross: k, beam: 12, crossCand: 3 });
  assert(result, `no full solution for ${k}-pair cross`);
  assert.equal(result.steps[0].stage, `${'X'.repeat(k)}Cross`);
  const st = C.applyAlg(C.solvedState(), scramble);
  C.applyAlg(st, result.steps[0].alg);
  assert([C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB].every(e => st.epos[e] === e && st.erot[e] === 0));
  assert(S.SLOTS.filter(s => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0).length >= k);
  for (const step of result.steps.slice(1)) C.applyAlg(st, step.alg);
  assert(C.isSolved(st));
  console.log(`${result.steps[0].stage}: ${result.htm} HTM, complete solution verified`);
}
