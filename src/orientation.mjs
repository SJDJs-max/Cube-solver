import * as C from './cube.mjs';
import { centersAfter, centerFrameAfter } from './centers.mjs';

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
const FRAME_TO_ORI = new Uint8Array(24);
const WHITE_DOWN_TABLE = new Uint8Array(24 * 6);
for (let i = 0; i < ORIENTATIONS.length; i++) {
  const f = centerFrameAfter(ORIENTATIONS[i]);
  FRAME_TO_ORI[f] = i;
  const cs = centersAfter(ORIENTATIONS[i]);
  for (let c = 0; c < 6; c++) {
    if (cs[c][0] === 0 && cs[c][1] === -1 && cs[c][2] === 0) WHITE_DOWN_TABLE[f * 6 + c] = 1;
  }
}
export const orientationIndex = alg => FRAME_TO_ORI[centerFrameAfter(alg)];
export const simplifyRotation = alg => ORIENTATIONS[orientationIndex(alg)];
export function reframeState(state, alg) {
  let out = C.cloneState(state);
  for (const r of alg.split(/\s+/).filter(Boolean)) out = C.reframe(out, r);
  return out;
}
export const DOWN_FRAMES = ORIENTATIONS.map((s, i) => centersAfter(s)[1].join(',') === '0,-1,0' ? i : -1).filter(i => i >= 0);
export const YAW_FRAMES = ['', 'y', 'y2', "y'"];
export const whiteDown = (color, alg) => WHITE_DOWN_TABLE[centerFrameAfter(alg) * 6 + C.COLOR_NAMES.indexOf(color)] === 1;
export const bottomDownInFrame = (color, frame) => WHITE_DOWN_TABLE[frame * 6 + C.COLOR_NAMES.indexOf(color)] === 1;

const EXECUTION_MAPS = new Map();
const EXECUTIONS = new Map();
const ACTION_KEYS = new Map([...C.MOVES.keys()].map(t=>[t,C.stateKey(C.applyAlg(C.solvedState(),t))]));
const actionKey = t => ACTION_KEYS.get(t) ?? C.stateKey(C.applyAlg(C.solvedState(),t));
const facesKey = faces => faces===null ? '*' : [...faces].sort().join('');
// A normalized physical action and its actual display-frame executions are
// different objects. This transducer searches only allowed display tokens,
// tracking center changes (including wide/slice moves) and free inspection.
// It avoids repeating the same physical face search in 24 coordinate frames.
function executionMaps(faces,key=facesKey(faces)) {
  let maps = EXECUTION_MAPS.get(key);
  if (!maps) {
    const allowed = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]) && (faces === null || faces.has(t[0])));
    maps = ORIENTATIONS.map(() => new Map());
    for (let f = 0; f < ORIENTATIONS.length; f++) for (const token of allowed) {
      const next = orientationIndex([ORIENTATIONS[f], token].filter(Boolean).join(' '));
      const alg = [ORIENTATIONS[f], token, C.invertAlg(ORIENTATIONS[next])].filter(Boolean).join(' ');
      const action = C.stateKey(C.applyAlg(C.solvedState(), alg));
      if (!maps[f].has(action)) maps[f].set(action, []);
      maps[f].get(action).push({ token, next, cost: 'rufldbMES'.includes(token[0]) ? 0.1 : 0 });
    }
    EXECUTION_MAPS.set(key, maps);
  }
  return maps;
}
function executionsFor(actions,maps,limit,endFrame) {
  let paths = ORIENTATIONS.map((_, f) => ({ start: f, frame: f, alg: '', cost: 0 }));
  for (const action of actions) {
    const nextPaths = new Map();
    for (const path of paths) for (const transition of maps[path.frame].get(action) || []) {
      const signature=path.start*24+transition.next, cost=path.cost+transition.cost;
      const current=nextPaths.get(signature);
      if (!current || cost<current.cost) nextPaths.set(signature,{start:path.start,frame:transition.next,
        alg:path.alg ? path.alg+' '+transition.token : transition.token,cost});
    }
    paths = [...nextPaths.values()];
    if (!paths.length) return [];
  }
  return paths.filter(p => endFrame===undefined ? DOWN_FRAMES.includes(p.frame) : p.frame===endFrame).sort((a, b) => a.cost - b.cost || a.start - b.start || a.frame - b.frame)
    .slice(0, limit).map(p => ({ alg: p.alg, initialFrame: p.start, endFrame: p.frame }));
}
export function executionVariants(normalizedAlg, faces = null, limit = 24) {
  const allowed=facesKey(faces), key=[allowed,limit,normalizedAlg].join('|');
  let grips=EXECUTIONS.get(key);
  if (!grips) {
    const actions=normalizedAlg.split(/\s+/).filter(Boolean).map(actionKey);
    grips=executionsFor(actions,executionMaps(faces,allowed),limit);
    if (EXECUTIONS.size>=512) EXECUTIONS.delete(EXECUTIONS.keys().next().value);
    EXECUTIONS.set(key,grips);
  }
  return grips.map(g=>({...g}));
}
// The rest of a discovered solve can be replayed verbatim from the same
// physical position and grip after an alternative free inspection.
export function sameEndExecutions(alg,frame,faces) {
  const actions=[];
  for (const token of alg.split(' ').filter(Boolean)) {
    const next=orientationIndex(ORIENTATIONS[frame]+' '+token);
    if (!'xyz'.includes(token[0])) {
      const action=[ORIENTATIONS[frame],token,C.invertAlg(ORIENTATIONS[next])].filter(Boolean).join(' ');
      actions.push(C.stateKey(C.applyAlg(C.solvedState(),action)));
    }
    frame=next;
  }
  return executionsFor(actions,executionMaps(faces),24,frame);
}

// Represent a physical face sequence with one paid change of grip strictly
// inside the sequence. A free inspection may precede the entire execution.
export function rotatedExecutions(alg, faces, limit = 8) {
  const words = alg.split(' ').filter(Boolean);
  if (words.length < 2) return [];
  const maps = executionMaps(faces);
  const rotations = [...C.MOVES.keys()].filter(t => 'xyz'.includes(t[0]));
  const actions = words.map(actionKey);
  const out = [];
  // Keep one witness per start/end frame and spent rotation resource.
  for (let start = 0; start < 24 && out.length < limit; start++) {
    let paths = new Map([[start, []]]);
    for (let i = 0; i < actions.length && paths.size; i++) {
      const next = new Map();
      for (const [key, path] of paths) {
        const frame = key % 24, used = key >= 24;
        const extend = (f, rotation) => {
          for (const edge of maps[f].get(actions[i]) || []) {
            const target = edge.next + (used || rotation ? 24 : 0);
            if (!next.has(target)) next.set(target, rotation ? [...path, rotation, edge.token] : [...path, edge.token]);
          }
        };
        extend(frame, '');
        if (i && !used) for (const r of rotations) extend(orientationIndex(ORIENTATIONS[frame] + ' ' + r), r);
      }
      paths = next;
    }
    for (const [key, path] of paths) if (key >= 24 && DOWN_FRAMES.includes(key - 24)) {
      out.push({ alg: path.join(' '), initialFrame: start, endFrame: key - 24 });
      if (out.length >= limit) break;
    }
  }
  return out;
}

export function executionAutomaton(faces = null) {
  const maps = executionMaps(faces);
  const transitions = new Map();
  for (const token of [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]))) {
    const action=actionKey(token);
    transitions.set(token,{edges:maps.map(map => (map.get(action) || []).reduce((mask, edge) => mask | (1 << edge.next), 0)),cache:new Map()});
  }
  return {
    initialFrames: (1 << 24) - 1,
    endFrames: DOWN_FRAMES.reduce((mask, frame) => mask | (1 << frame), 0),
    edgesFor(token) { return transitions.get(token)?.edges || null; },
    advanceFrames(mask, token) {
      const {edges,cache}=transitions.get(token), known=cache.get(mask);
      if (known!==undefined) return known;
      let out = 0, remaining = mask;
      while (remaining) {
        const bit = remaining & -remaining, frame = 31 - Math.clz32(bit);
        out |= edges[frame]; remaining ^= bit;
      }
      cache.set(mask, out);
      return out;
    },
  };
}
