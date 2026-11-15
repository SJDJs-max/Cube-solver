import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { verifySolution } from './verify-solution.mjs';

const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const scramble = 'R U';
for (const target of ['cross', 'f2l', 'full']) {
  const result = S.solveManyWithColor(scramble, tables, 'D', { xcross: 4, target, resultCount: 1, beam: 8, crossCand: 2 })[0];
  assert(result, `no XXXXCross result for ${target}`);
  assert.equal(result.steps[0].stage, 'XXXXCross');
  const st = C.applyAlg(C.solvedState(), [scramble, result.steps[0].alg].join(' '));
  assert(S.SLOTS.every(s => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0));
  if (target === 'full') verifySolution(scramble, result, 4);
  console.log(`${target}: XXXXCross ${result.steps[0].alg}`);
}
const any = S.solveManyWithColor(scramble, tables, 'D', { xcross: -1, target: 'full', resultCount: 2, beam: 8, crossCand: 2 });
assert(any.length, 'unrestricted pre-solve did not return a result');
for (const result of any) verifySolution(scramble, result);
console.log(`unrestricted: ${any.length} validated results`);
