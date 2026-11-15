import * as C from '../src/cube.mjs';
import { centersAfter } from '../src/centers.mjs';
import assert from 'node:assert/strict';
const frames = [], queue = [''], seen = new Map();
for (let i = 0; i < queue.length; i++) {
  const s = queue[i], k = JSON.stringify(centersAfter(s));
  if (seen.has(k)) continue;
  seen.set(k, frames.length); frames.push(s);
  for (const m of ['x', 'x2', "x'", 'y', 'y2', "y'", 'z', 'z2', "z'"]) queue.push([s, m].filter(Boolean).join(' '));
}
const moves = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]));
const transforms = new Map();
for (const frame of frames) for (const move of moves) {
  const prefix = [frame, move].filter(Boolean).join(' ');
  const next = frames[seen.get(JSON.stringify(centersAfter(prefix)))];
  const alg = [prefix, C.invertAlg(next)].filter(Boolean).join(' ');
  transforms.set(C.stateKey(C.applyAlg(C.solvedState(), alg)), alg);
}
console.log(`${frames.length} frames × ${moves.length} moves = ${transforms.size} distinct normalized transformations`);
for (const alg of transforms.values()) assert(transforms.has(C.stateKey(C.applyAlg(C.solvedState(), C.invertAlg(alg)))), `missing inverse: ${alg}`);
