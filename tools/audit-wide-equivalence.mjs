import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { centersAfter } from '../src/centers.mjs';

const rotations = [], queue = [''], seen = new Set();
for (let i = 0; i < queue.length; i++) {
  const rot = queue[i], key = JSON.stringify(centersAfter(rot));
  if (seen.has(key)) continue;
  seen.add(key); rotations.push(rot);
  for (const r of ['x', 'y', 'z']) queue.push([rot, r].filter(Boolean).join(' '));
}
const fingerprint = alg => `${C.stateKey(C.applyAlg(C.solvedState(), alg))}|${JSON.stringify(centersAfter(alg))}`;
for (const [a, b] of [["L' U L", "r' F r"], ["L' U' L", "r' F' r"], ["L R'", "x' r R'"], ['L2', 'x2 r2']]) {
  assert.equal(fingerprint(a), fingerprint(b), `${a} = ${b}`);
  assert.equal(S.htmOf(a.split(' ')), S.htmOf(b.split(' ')));
  const variants = S.rotationExchangeVariants({ alg: a }, { maxRot: 4, faces: null });
  assert(variants.some(v => v.alg === b), `missing ${b}`);
  for (const prefix of ['', 'U R2']) for (const suffix of ['', 'F2 D']) {
    assert.equal(fingerprint([prefix, a, suffix].filter(Boolean).join(' ')), fingerprint([prefix, b, suffix].filter(Boolean).join(' ')));
  }
  console.log(`${a} = ${b}: verified`);
}
const goal = fingerprint('r F');
const matches = [];
for (const pre of rotations) for (const post of rotations) {
  const alg = [pre, 'L U', post].filter(Boolean).join(' ');
  if (fingerprint(alg) === goal) matches.push({ pre, post });
}
console.log(JSON.stringify({ rotations: rotations.length, matches }));
console.log('r F = x2 L U x\':', fingerprint('r F') === fingerprint("x2 L U x'"));
console.log('L U = x2 r F x:', fingerprint('L U') === fingerprint('x2 r F x'));
for (const [alg, allowed] of [['r F', new Set(['L', 'U'])], ['L U', new Set(['r', 'F'])]]) {
  for (const prefix of ['', 'R U2']) for (const suffix of ['', "B' U2"]) {
    const original = [prefix, alg, suffix].filter(Boolean).join(' ');
    const expectedFaces = new Set([...allowed, 'R', 'U', 'B']);
    const alternatives = S.rotationExchangeVariants({ alg: original }, { maxRot: 2, faces: expectedFaces });
    assert.equal(alternatives.length, 1, original);
    assert.equal(fingerprint(alternatives[0].alg), fingerprint(original));
  }
  assert.equal(S.rotationExchangeVariants({ alg }, { maxRot: 0, faces: null }).length, 0);
}
const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const roots = S.solveManyWithColor('L2', tables, 'D', { target: 'cross', xcross: 0, faces: new Set(['r']), maxRot: 1, resultCount: 1, ergo: false });
assert(roots.length && roots[0].steps[0].alg === 'x2 r2', 'L2 proxy not used in restricted Cross search');
assert.equal(roots[0].htm, 1);
console.log('Restricted Cross search: x2 r2, 1 HTM');
const opening = S.solveManyWithColor("R L'", tables, 'D', { target: 'cross', xcross: 0, faces: new Set(['r', 'R']), maxRot: 1, resultCount: 10, crossCand: 20, ergo: false });
assert(opening.some(r => r.steps.some(s => s.alg === "x' r R'")), 'L R\' proxy not used in restricted Cross search');
console.log("Restricted Cross search: x' r R', 2 HTM");
