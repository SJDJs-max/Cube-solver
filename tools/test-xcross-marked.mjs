import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { verifySolution } from './verify-solution.mjs';

const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const scramble = "R U F2 L' D B";
for (const target of ['full', 'f2l']) {
  const result = S.solveManyWithColor(scramble, tables, 'D', { target, xcross: 1, xcrossMarked: true, resultCount: 3, beam: 16, crossCand: 8 })[0];
  assert(result, `no XC + marked result for ${target}`);
  assert.equal(result.steps[0].stage, 'XCross');
  const marked = result.steps.find(s => s.marked);
  assert(marked && S.htmOf(marked.alg.split(' ')) <= 4, 'missing short marked insertion');
  const cross = C.applyAlg(C.solvedState(), [scramble, result.steps[0].alg].join(' '));
  const solved = s => cross.cpos[s.c] === s.c && cross.crot[s.c] === 0 && cross.epos[s.e] === s.e && cross.erot[s.e] === 0;
  assert(S.SLOTS.filter(solved).length >= 1);
  assert(!solved(S.SLOTS.find(s => s.name === marked.slot)), 'marked pair was already solved');
  C.applyAlg(cross, marked.alg);
  assert(solved(S.SLOTS.find(s => s.name === marked.slot)), 'marked insertion did not solve the pair');
  if (target === 'full') verifySolution(scramble, result, 1);
  else assert(S.SLOTS.every(solved));
  console.log(`${target}: ${result.steps[0].alg} / ${marked.slot}: ${marked.alg}`);
}
const setup = C.applyAlg(C.solvedState(), C.invertAlg("F U F'"));
const rotated = S.findMarkedPair(setup, new Set(['R', 'U']), 2);
assert(rotated && /[xyz]/.test(rotated.alg), 'restricted RU insertion should support a regrip');
assert(S.htmOf(rotated.alg.split(' ')) <= 4);
assert(S.rotCount(rotated.alg.split(' ')) <= 2);
assert(rotated.alg.split(' ').every(t => 'RUxyz'.includes(t[0])));
console.log(`restricted RU marked pair: ${rotated.alg}`);
for (const color of ['U', 'D', 'R', 'L', 'F', 'B']) {
  const hardScramble = "R U R' F2 D L2 B' U2 F' D2 R2 B2 U F2 D' L B";
  const result = S.solveManyWithColor(hardScramble, tables, color, { xcross: 1, xcrossMarked: true, resultCount: 1, beam: 24, crossCand: 20 })[0];
  assert(result, `XC + marked failed for ${color}`);
  verifySolution(hardScramble, result, 1);
  const marked = result.steps.find(s => s.marked);
  assert(marked && S.htmOf(marked.alg.split(/\s+/)) <= 4, `${color} missing marked insertion`);
  console.log(`${color}: XC + ${marked.slot} marked`);
}
