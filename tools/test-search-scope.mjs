import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { verifySolution } from './verify-solution.mjs';

const state = C.applyAlg(C.solvedState(), 'R U');
S.buildCrossTable();
for (const k of [1, 2, 3, 4]) {
  const maxDepth = 6 + 3 * k;
  const roots = S.enumerateXCrosses(state, null, k, 12, 0, 200000, maxDepth);
  assert(roots.length && roots.every(r => r.htm <= maxDepth));
  assert(new Set(roots.map(r => r.htm)).size > 1, `${k}: missing longer candidates`);
  console.log(`${'X'.repeat(k)}Cross: <= ${maxDepth} HTM; sampled depths ${[...new Set(roots.map(r => r.htm))].join(', ')}`);
}
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
const tables = S.prepareTables(raw);
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
// Keep the deeper branches short in this regression; XXCross uses the same
// budget and search settings in both calls.
const opts = { target: 'full', maxRot: 4, beam: 8, crossCand: 4, resultCount: 1, wMcc: 0.5, preSolveNodeBudgets: { 3: 2000, 4: 2000 } };
const xxc = S.solveManyWithColor(scramble, tables, 'U', { ...opts, xcross: 2 })[0];
const any = S.solveManyWithColor(scramble, tables, 'U', { ...opts, xcross: -1 })[0];
assert(xxc && any);
verifySolution(scramble, xxc, 2);
verifySolution(scramble, any);
assert(any.score <= xxc.score, `unrestricted ${any.score} is worse than XXCross ${xxc.score}`);
console.log(`XXCross ${xxc.htm} HTM (score ${xxc.score}); unrestricted ${any.htm} HTM (score ${any.score})`);
