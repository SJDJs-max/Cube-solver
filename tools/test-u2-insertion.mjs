import assert from 'node:assert/strict';
import * as S from '../src/solver.mjs';

const options = { maxRot: 4, faces: null };
for (const [original, expected] of [
  ["R U' R'", "U R U2 R'"],
  ["L' U L", "U L' U2 L"],
  ["R' U R", "U R' U2 R"],
  ["L U' L'", "U L U2 L'"],
]) {
  const variants = S.u2InsertionVariants({ alg: original }, options);
  assert(variants.some(x => x.alg === expected), `${original}: missing ${expected}`);
  assert(variants.every(x => x.htm === S.htmOf(x.alg.split(' '))));
}
const rotated = S.u2InsertionVariants({ alg: "y2 U2 L' U L" }, options);
assert(rotated.some(x => x.alg === "y2 U L' U2 L"), 'missing example with combined U moves');
const restricted = S.u2InsertionVariants({ alg: "R U' R'" }, { maxRot: 0, faces: new Set(['R']) });
assert.equal(restricted.length, 0, 'U2 must respect the allowed move set');
assert.equal(S.u2InsertionVariants({ alg: 'R U R' }, options).length, 0);
const extra = S.insertionAlternatives({ alg: "R U' R'" }, options);
assert(extra.some(x => x.alg === "U' R' F R F'"), 'missing additional F insertion');
assert(!S.insertionAlternatives({ alg: "R U' R'" }, { maxRot: 0, faces: new Set(['R', 'U']) }).some(x => x.alg.includes('F')), 'additional insertion must respect face restrictions');
assert(S.insertionAlternatives({ alg: "y R U' R' y'" }, options).some(x => x.alg === "y U' R' F R F' y'"), 'additional insertion should preserve surrounding rotations');
console.log('Four insertion endings, additional F insertion, rotations and move restrictions verified');
