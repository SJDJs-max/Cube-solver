import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import { htmOf } from '../src/solver.mjs';
import fs from 'node:fs';

for (const move of C.MOVES.keys()) {
  assert.equal(htmOf([move]), 'xyz'.includes(move[0]) ? 0 : 1, move);
}
assert.equal(htmOf(['r', 'U', 'M2', "S'", 'x', "y'", 'z2']), 4);
assert.equal(htmOf([]), 0);
const data = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
for (const alg of [...data.f2l, ...Object.values(data.zbll).flat(), ...Object.values(data.zbls.fr).flat(), ...Object.values(data.zbls.fl).flat()]) {
  assert.equal(alg.htm, htmOf(alg.alg.split(' ')), alg.alg);
}
console.log('All 54 moves: face, wide, slice = 1; cube rotations = 0');
