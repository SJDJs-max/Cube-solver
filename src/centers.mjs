import { MOVES, ROT24, invertAlg } from './cube.mjs';

// Physical centers, indexed by their original color. Slice and wide moves
// rotate centers, even though the cubie-only state has no center fields.
const normals = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
const axes = { x: [0, 0], y: [1, 0], z: [2, 0], M: [0, 0], E: [1, 0], S: [2, 0], r: [0, 1], l: [0, -1], u: [1, 1], d: [1, -1], f: [2, 1], b: [2, -1] };

function applyCenterToken(centers, token) {
  const spec = axes[token[0]];
  if (!spec) return centers;
  const [axis, side] = spec, m = ROT24[MOVES.get(token).pr[0]];
  const out = centers.map(n => n.slice());
  for (let i = 0; i < out.length; i++) {
    const n = out[i];
    if ('xyz'.includes(token[0]) || (side === 0 ? n[axis] === 0 : n[axis] * side >= 0)) {
      out[i] = m.map(row => row[0] * n[0] + row[1] * n[1] + row[2] * n[2]);
    }
  }
  return out;
}

// Precompute all 24 center orientations and O(1) per-token integer transitions.
const FRAME_CENTERS = [];
const FRAME_ROT = [];
const FRAME_INV = [];
const FRAME_BY_KEY = new Map();
{
  const queue = [{ seq: '', centers: normals.map(n => n.slice()) }];
  for (let i = 0; i < queue.length; i++) {
    const { seq, centers } = queue[i];
    const key = JSON.stringify(centers);
    if (FRAME_BY_KEY.has(key)) continue;
    FRAME_BY_KEY.set(key, FRAME_CENTERS.length);
    FRAME_CENTERS.push(centers);
    FRAME_ROT.push(seq);
    FRAME_INV.push(invertAlg(seq));
    for (const r of ['x', "x'", 'x2', 'y', "y'", 'y2', 'z', "z'", 'z2']) {
      queue.push({ seq: seq ? `${seq} ${r}` : r, centers: applyCenterToken(centers, r) });
    }
  }
}

const CENTER_TOKENS = [...MOVES.keys()].filter(t => axes[t[0]] !== undefined);
const CENTER_TOKEN_ID = new Map(CENTER_TOKENS.map((t, i) => [t, i]));
const NCT = CENTER_TOKENS.length;
const CENTER_NEXT = new Uint8Array(FRAME_CENTERS.length * NCT);
for (let f = 0; f < FRAME_CENTERS.length; f++) {
  for (let i = 0; i < NCT; i++) {
    const next = applyCenterToken(FRAME_CENTERS[f], CENTER_TOKENS[i]);
    const id = FRAME_BY_KEY.get(JSON.stringify(next));
    CENTER_NEXT[f * NCT + i] = id === undefined ? 255 : id;
  }
}

export function advanceCenterFrame(frame, word) {
  const id = CENTER_TOKEN_ID.get(word);
  return id === undefined ? frame : CENTER_NEXT[frame * NCT + id];
}
export function centerFrameAfter(alg) {
  let frame = 0;
  if (!alg) return 0;
  const s = String(alg), len = s.length;
  let i = 0;
  while (i < len) {
    while (i < len && s.charCodeAt(i) <= 32) i++;
    if (i >= len) break;
    let j = i + 1;
    while (j < len && s.charCodeAt(j) > 32) j++;
    const c0 = s[i];
    if (axes[c0] !== undefined) {
      const tok = s.slice(i, j);
      const id = CENTER_TOKEN_ID.get(tok);
      if (id !== undefined) {
        frame = CENTER_NEXT[frame * NCT + id];
        if (frame === 255) throw new Error('invalid center orientation');
      }
    }
    i = j;
  }
  return frame;
}

export function centersAfter(alg) {
  return FRAME_CENTERS[centerFrameAfter(alg)].map(n => n.slice());
}

export function centersSolved(alg) {
  return centerFrameAfter(alg) === 0;
}
export const centerCorrection = frame => FRAME_INV[frame];

export function correctCenterOrientation(alg) {
  const frame = centerFrameAfter(alg);
  const inv = FRAME_INV[frame];
  if (!inv) return alg || '';
  return alg ? `${alg} ${inv}` : inv;
}
