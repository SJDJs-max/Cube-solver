import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';

const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const scramble = C.invertAlg("F R U R' U' F'");
const result = S.solveWithColor(scramble, tables, 'D', { crossCand: 1, crossSlack: 0 });
assert(result, 'F2L-complete state with unoriented edges must be solvable');
assert(result.steps.some(s => s.stage === 'ZBLS' && s.caseId === '控棱'));
assert(C.isSolved(C.applyAlg(C.solvedState(), [scramble, ...result.steps.map(s => s.alg)].join(' '))));
console.log('Already-solved F2L with unsolved edge orientation passed');
