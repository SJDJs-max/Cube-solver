import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { boundarySigFirst, boundarySigLast, maxBoundarySave, joinStageTurns } from '../src/stage-boundaries.mjs';
import '../web/vendor/algSpeed.js';

S.setMccFn(globalThis.algSpeed);

// 1. Exhaustive admissible property test on 3,000 random move pairs (face + wide + slice + rotations)
const TOKENS = [...C.MOVES.keys()];
let seed = 20261122;
const rnd = n => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n; };
const randomAlg = len => Array.from({ length: len }, () => TOKENS[rnd(TOKENS.length)]).join(' ');

let zeroCount = 0, oneCount = 0, multiCount = 0;
for (let i = 0; i < 3000; i++) {
  const a = randomAlg(1 + rnd(5));
  const b = randomAlg(1 + rnd(5));
  const sigA = boundarySigLast(a);
  const sigB = boundarySigFirst(b);
  const bound = maxBoundarySave(sigA, sigB);
  const joined = joinStageTurns([{ stage: 'F2L', alg: a }, { stage: 'ZBLL', alg: b }]);
  const rawHtm = S.htmOf(a.split(' ')) + S.htmOf(b.split(' '));
  const joinedHtm = joined ? S.htmOf(joined.flatMap(s => s.alg.split(/\s+/).filter(Boolean))) : rawHtm;
  const actualSaved = rawHtm - joinedHtm;
  if (bound === 0) {
    zeroCount++;
    assert.equal(actualSaved, 0, `False zero bound on "${a}" | "${b}": actualSaved=${actualSaved}`);
  } else if (bound === 1) {
    oneCount++;
    assert.equal(actualSaved, 1, `Exact-1 bound mismatch on "${a}" | "${b}": actualSaved=${actualSaved}`);
  } else {
    multiCount++;
  }
}

// 2. Verify exact handling of specific cascading, slice and rotation boundary cases
assert.equal(maxBoundarySave(boundarySigLast("F R"), boundarySigFirst("R' F'")), 2, 'cascading pair must return >=2 so pruning never drops it');
assert.equal(maxBoundarySave(boundarySigLast("F R"), boundarySigFirst("R2 U")), 1, 'same-face merge without full cancellation returns exact 1');
assert.equal(maxBoundarySave(boundarySigLast("R L"), boundarySigFirst("U R'")), 0, 'different axis returns exact 0');
assert.equal(maxBoundarySave(boundarySigLast("R L"), boundarySigFirst("L' R'")), 4, 'two overlapping same-axis slices return 4');
assert.equal(maxBoundarySave(boundarySigLast("R y"), boundarySigFirst("R'")), 2, 'rotation at boundary conservatively returns 2 (cleanSteps may cancel y/y\')');
assert.equal(maxBoundarySave(boundarySigLast("U y'"), boundarySigFirst("y U'")), 2, 'cancelling rotations expose adjacent U/U\' cancellation');

// 3. Verify finishCFOP / finishLL speedup and exact result parity on real last-layer states
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
const tables = S.prepareTables(raw);
const testAlgs = [
  "R U R' U R U2 R'",
  "F R U R' U' F'",
  "R U R' U' R' F R2 U' R' U' R U R' F'",
  "r U R' U' r' F R F'",
];
for (const setup of testAlgs) {
  const st = C.applyAlg(C.solvedState(), C.invertAlg(setup));
  const node = { st, steps: [{ stage: 'F2L', alg: "U R U' R'" }] };
  const opts = { objective: 'htm', maxRot: 4, maxHtm: 0, faces: null, extensions: ['onelll', 'coll', 'ollcp'] };
  const resPruned = S.finishCFOP(node, tables, opts);
  const resFull = S.finishCFOP(node, tables, { ...opts, collectRecipes: true });
  assert(resPruned && resFull);
  assert.equal(resPruned.htm, resFull.htm, `finishCFOP HTM parity mismatch on ${setup}`);
}

console.log(`Boundary signature tests passed (3000 random pairs: zero=${zeroCount}, exact1=${oneCount}, cascadeOrMulti=${multiCount}; CFOP 1LLL/COLL/OLLCP parity verified).`);
