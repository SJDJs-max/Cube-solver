import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { centersSolved } from '../src/centers.mjs';

const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const scramble = process.argv.slice(2).join(' ') || "R U F2 L' D B";
for (const color of ['U', 'D', 'F', 'B', 'R', 'L']) {
  const result = S.solveWithColor(scramble, tables, color, { beam: 12, crossCand: 3 });
  assert(result, `no solution for ${color}`);
  const alg = [scramble, result.inspection, ...result.steps.map(s => s.alg), C.invertAlg(result.inspection)].filter(Boolean).join(' ');
  assert(C.isSolved(C.applyAlg(C.solvedState(), alg)), `invalid solution for ${color}: ${alg}`);
  assert(centersSolved(alg), `centers do not match for ${color}: ${alg}`);
  console.log(`${color}: ${result.htm} HTM, ${result.inspection || 'no inspection'}, ${result.steps.map(s => s.stage).join(' → ')}`);
}
