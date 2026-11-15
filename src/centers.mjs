import { MOVES, ROT24, invertAlg } from './cube.mjs';

// Physical centers, indexed by their original color. Slice and wide moves
// rotate centers, even though the cubie-only state has no center fields.
const normals = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
const axes = { x: [0, 0], y: [1, 0], z: [2, 0], M: [0, 0], E: [1, 0], S: [2, 0], r: [0, 1], l: [0, -1], u: [1, 1], d: [1, -1], f: [2, 1], b: [2, -1] };
export function centersAfter(alg) {
  const centers = normals.map(n => n.slice());
  for (const token of alg.split(/\s+/).filter(Boolean)) {
    const spec = axes[token[0]];
    if (!spec) continue;
    const [axis, side] = spec, m = ROT24[MOVES.get(token).pr[0]];
    for (let i = 0; i < centers.length; i++) {
      const n = centers[i];
      if ('xyz'.includes(token[0]) || (side === 0 ? n[axis] === 0 : n[axis] * side >= 0)) {
        centers[i] = m.map(row => row[0] * n[0] + row[1] * n[1] + row[2] * n[2]);
      }
    }
  }
  return centers;
}
export function centersSolved(alg) {
  return centersAfter(alg).every((n, i) => n.every((v, j) => v === normals[i][j]));
}

let orientations;
export function correctCenterOrientation(alg) {
  if (!orientations) {
    orientations = new Map();
    const queue = [''];
    for (let i = 0; i < queue.length; i++) {
      const seq = queue[i], key = JSON.stringify(centersAfter(seq));
      if (orientations.has(key)) continue;
      orientations.set(key, seq);
      for (const rotation of ['x', "x'", 'x2', 'y', "y'", 'y2', 'z', "z'", 'z2']) queue.push([seq, rotation].filter(Boolean).join(' '));
    }
  }
  const rotation = orientations.get(JSON.stringify(centersAfter(alg)));
  if (rotation === undefined) throw new Error('invalid center orientation');
  return [alg, invertAlg(rotation)].filter(Boolean).join(' ');
}
