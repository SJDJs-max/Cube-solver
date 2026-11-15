import * as C from './cube.mjs';
import { centersAfter } from './centers.mjs';

export const COLOR_ROT = { U: 'x2', D: '', F: "x'", B: 'x', R: 'z', L: "z'" };
const centerKey = alg => JSON.stringify(centersAfter(alg));
const indexes = new Map();
export const ORIENTATIONS = [];
const queue = [''];
for (let i = 0; i < queue.length; i++) {
  const alg = queue[i], key = centerKey(alg);
  if (indexes.has(key)) continue;
  indexes.set(key, ORIENTATIONS.length);
  ORIENTATIONS.push(alg);
  for (const r of ['x', 'x2', "x'", 'y', 'y2', "y'", 'z', 'z2', "z'"])
    queue.push([alg, r].filter(Boolean).join(' '));
}
export const orientationIndex = alg => indexes.get(centerKey(alg));
export const simplifyRotation = alg => ORIENTATIONS[orientationIndex(alg)];
export function reframeState(state, alg) {
  let out = C.cloneState(state);
  for (const r of alg.split(/\s+/).filter(Boolean)) out = C.reframe(out, r);
  return out;
}
export const DOWN_FRAMES = ORIENTATIONS.map((s, i) => centersAfter(s)[1].join(',') === '0,-1,0' ? i : -1).filter(i => i >= 0);
export const YAW_FRAMES = ['', 'y', 'y2', "y'"];
export const whiteDown = (color, alg) => centersAfter(alg)[C.COLOR_NAMES.indexOf(color)].join(',') === '0,-1,0';

const EXECUTION_MAPS = new Map();
// A normalized physical action and its actual display-frame executions are
// different objects. This transducer searches only allowed display tokens,
// tracking center changes (including wide/slice moves) and free inspection.
// It avoids repeating the same physical face search in 24 coordinate frames.
export function executionVariants(normalizedAlg, faces = null, limit = 24) {
  const key = faces === null ? '*' : [...faces].sort().join('');
  let maps = EXECUTION_MAPS.get(key);
  if (!maps) {
    const allowed = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]) && (faces === null || faces.has(t[0])));
    maps = ORIENTATIONS.map(() => new Map());
    for (let f = 0; f < ORIENTATIONS.length; f++) for (const token of allowed) {
      const next = orientationIndex([ORIENTATIONS[f], token].filter(Boolean).join(' '));
      const alg = [ORIENTATIONS[f], token, C.invertAlg(ORIENTATIONS[next])].filter(Boolean).join(' ');
      const action = C.stateKey(C.applyAlg(C.solvedState(), alg));
      if (!maps[f].has(action)) maps[f].set(action, []);
      maps[f].get(action).push({ token, next });
    }
    EXECUTION_MAPS.set(key, maps);
  }
  let paths = ORIENTATIONS.map((_, f) => ({ start: f, frame: f, tokens: [], cost: 0 }));
  for (const token of normalizedAlg.split(/\s+/).filter(Boolean)) {
    const action = C.stateKey(C.applyAlg(C.solvedState(), token)), nextPaths = new Map();
    for (const path of paths) for (const transition of maps[path.frame].get(action) || []) {
      const candidate = { start: path.start, frame: transition.next, tokens: [...path.tokens, transition.token],
        cost: path.cost + ('rufldbMES'.includes(transition.token[0]) ? 0.1 : 0) };
      const signature = `${candidate.start}/${candidate.frame}`;
      if (!nextPaths.has(signature) || candidate.cost < nextPaths.get(signature).cost) nextPaths.set(signature, candidate);
    }
    paths = [...nextPaths.values()];
    if (!paths.length) return [];
  }
  return paths.filter(p => DOWN_FRAMES.includes(p.frame)).sort((a, b) => a.cost - b.cost || a.start - b.start || a.frame - b.frame)
    .slice(0, limit).map(p => ({ alg: p.tokens.join(' '), initialFrame: p.start, endFrame: p.frame }));
}

export function executionAutomaton(faces = null) {
  executionVariants('', faces, 1); // Populate the shared transition maps.
  const maps = EXECUTION_MAPS.get(faces === null ? '*' : [...faces].sort().join(''));
  const transitions = new Map(), cache = new Map();
  for (const token of [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]))) {
    const action = C.stateKey(C.applyAlg(C.solvedState(), token));
    transitions.set(token, maps.map(map => (map.get(action) || []).reduce((mask, edge) => mask | (1 << edge.next), 0)));
  }
  return {
    initialFrames: (1 << 24) - 1,
    endFrames: DOWN_FRAMES.reduce((mask, frame) => mask | (1 << frame), 0),
    advanceFrames(mask, token) {
      const key = `${mask}/${token}`;
      if (cache.has(key)) return cache.get(key);
      const edges = transitions.get(token);
      let out = 0, remaining = mask;
      while (remaining) {
        const bit = remaining & -remaining, frame = 31 - Math.clz32(bit);
        out |= edges[frame]; remaining ^= bit;
      }
      cache.set(key, out);
      return out;
    },
  };
}
