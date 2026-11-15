import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';

const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const scramble = "R U F2 L' D B";
const faces = new Set(['U', 'R', 'F', 'D', 'L', 'B']);
const opts = { maxRot: 0, maxHtm: 45, faces, beam: 20, crossCand: 4 };
const result = S.solveWithColor(scramble, tables, 'D', opts);
assert(result, 'expected a solution with face turns only');
const tokens = result.steps.flatMap(s => s.alg.split(/\s+/).filter(Boolean));
assert(tokens.every(t => faces.has(t[0])));
assert.equal(result.rot, 0);
assert(result.htm <= opts.maxHtm);
assert(C.isSolved(C.applyAlg(C.solvedState(), [scramble, ...tokens].join(' '))));
assert.equal(S.solveWithColor(scramble, tables, 'D', { ...opts, maxHtm: 1 }), null);
console.log(`Move set, rotation and length limits passed (${result.htm} HTM)`);

const ruWide = new Set(['R', 'U', 'r']);
const ruScramble = "R U R'";
const ru = S.solveWithColor(ruScramble, tables, 'D', { faces: ruWide, maxRot: 0, crossCand: 1, crossSlack: 0 });
assert(ru, 'expected an R / U / r solution');
assert(ru.steps.flatMap(s => s.alg.split(/\s+/)).every(t => ruWide.has(t[0])));
assert(C.isSolved(C.applyAlg(C.solvedState(), [ruScramble, ...ru.steps.map(s => s.alg)].join(' '))));
console.log('Restricted R / U / r move set passed');
