import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { validateResult } from '../src/search-task.mjs';
const scramble = "R' F' U F R";
const options = { target: 'f2l', xcross: 2, maxRot: 4, humanF2L: true };
const make = (alg, inspection = '', slot = 'BR') => ({ color: 'D', inspection, preSolvePairs: 2,
  objective: 'htm', htm: S.htmOf(alg.split(' ')), mcc: 10,
  steps: [{ stage: 'F2L', slot, source: 'f2l-library', alg }] });
const relabel = (alg, frame) => alg.split(' ').map(token => {
  const key = C.stateKey(C.applyAlg(C.solvedState(), token));
  const found = [...C.MOVES.keys()].find(t => C.stateKey(C.applyAlg(C.solvedState(), [frame, t, C.invertAlg(frame)].join(' '))) === key);
  assert(found); return found;
}).join(' ');
const first = make("U B U2 B'");
const rotated = make(relabel(first.steps[0].alg, 'y'), 'y', 'FR');
rotated.mcc = 9;
const closing = { ...rotated, steps: [...rotated.steps, { stage: '转体', alg: "y'" }], mcc: 12 };
const splitAuf = { ...make(first.steps[0].alg + ' U'), htm: 6, mcc: 12 };
splitAuf.steps.push({ stage: 'AUF', alg: "U'" });
for (const r of [first, rotated, closing, splitAuf]) assert(validateResult(scramble, r, options));
assert.equal(S.deduplicateSolutions(scramble, [first, splitAuf], 10).length, 1);
assert.equal(S.deduplicateSolutions(scramble, [first, closing, rotated], 10).length, 1);
assert.equal(S.deduplicateSolutions(scramble, [first, closing, rotated], 10)[0], rotated);
const group = S.deduplicateSolutions(scramble, [first, closing, rotated, splitAuf], 10)[0];
assert.equal(group.equivalents.length, 2, 'one representative plus at most two alternatives');
assert.doesNotThrow(() => JSON.stringify(group), 'equivalent groups must not contain cycles');
const different = make("R' F' U' F R");
assert(validateResult(scramble, different, options));
assert.equal(S.deduplicateSolutions(scramble, [first, rotated, different], 10).length, 2,
  'Different LL permutations after F2L are different paths, even when both finish F2L');
const old = JSON.parse(fs.readFileSync('docs/default-f2l-duplicates-before.json', 'utf8'));
const defaultScramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
assert.equal(old.results.length, 20);
assert(old.results.every(r => r.htm === 14));
const unique = S.deduplicateSolutions(defaultScramble, old.results, 20);
assert.equal(unique.length, 1, 'Twenty notational variants of the known 14-move F2L plan must collapse');
assert.equal(unique[0].equivalents.length, 2);
for (const r of old.results) assert(validateResult(defaultScramble, r, { target: 'f2l', xcross: 2, maxRot: 4, humanF2L: true }));
console.log('Cross-inspection/slot/regrip equivalence, best representative and genuinely different states passed; default 14-step variants 20 -> 1.');

// Full solves share a solved final state; their intermediate boundaries still
// distinguish genuinely different plans. Pure closing grips do not.
const fixtures = JSON.parse(fs.readFileSync('data/solver-regression-cases.json', 'utf8')).cases;
const fullCase = fixtures.find(c => c.id === 'white-full-22');
const main = { ...fullCase.reference, color: 'U', preSolvePairs: 2, objective: 'htm', mcc: 40 };
const grip = { ...main, steps: [...main.steps, {stage:'转体',alg:'y'}], mcc: 41 };
assert(validateResult(defaultScramble, main, fullCase.options));
assert(validateResult(defaultScramble, grip, fullCase.options));
const fullGroup = S.deduplicateSolutions(defaultScramble, [main, grip], 10);
assert.equal(fullGroup.length, 1); assert.equal(fullGroup[0].equivalents.length, 1);
console.log('Full-solve equivalent grips also collapse into one expandable group.');
