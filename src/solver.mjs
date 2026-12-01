// ZB solver: cross/xcross enumeration -> F2L macro beam -> ZBLS -> ZBLL.
// Pure ESM, no Node APIs: the same file runs in the browser and in Node.
import * as C from './cube.mjs';
import { centersSolved, correctCenterOrientation, centersAfter, centerFrameAfter } from './centers.mjs';
import { enumerateWidePreSolve } from './presearch.mjs';
import { searchPreSolveCombo } from './presearch-ida.mjs';
import { compareResults, humanInsertion, isPseudoPreSolve, pairStateIndex, stageRotationLimited } from './search-task.mjs';
export { stageRotationLimited };
import { solveTargetAware } from './search-planner.mjs';
import { COLOR_ROT as PLAN_COLOR_ROT, reframeState as reframePlanState } from './orientation.mjs';
import { joinStageTurns, logicalSteps, mayJoin, hasJoinableBoundary, EMPTY_SIG, boundarySigFirst, boundarySigLast, maxBoundarySave } from './stage-boundaries.mjs';
import { optimizeExecutionVariants } from './execution-dp.mjs';

export const SLOTS = [
  { name: 'FR', c: C.CORNER.DFR, e: C.EDGE.FR },
  { name: 'FL', c: C.CORNER.DLF, e: C.EDGE.FL },
  { name: 'BL', c: C.CORNER.DBL, e: C.EDGE.BL },
  { name: 'BR', c: C.CORNER.DRB, e: C.EDGE.BR },
];
const CROSS_EDGES = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
export const ALL_FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
export const FACE_TOKENS = [];
for (const f of ALL_FACES) for (const s of ['', '2', "'"]) FACE_TOKENS.push(f + s);
const FACE_MV = FACE_TOKENS.map((t) => C.MOVES.get(t));
const ALL_TOKENS = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]));
const U_TOKENS = ['', 'U', "U'", 'U2'];
const U_MOVE_SIG = { U: boundarySigFirst('U'), U2: boundarySigFirst('U2'), "U'": boundarySigFirst("U'") };
function prefixBoundaryMeta(steps, prefixHtm) {
  const joined = hasJoinableBoundary(steps) ? joinStageTurns(steps) : null;
  const active = joined || steps;
  const saved = joined ? prefixHtm - htmOf(joined.flatMap(s => s.alg.split(/\s+/).filter(Boolean))) : 0;
  let lastAlg = '';
  for (let i = active.length - 1; i >= 0; i--) if (active[i].alg) { lastAlg = active[i].alg; break; }
  return { saved, tailSig: lastAlg ? boundarySigLast(lastAlg) : EMPTY_SIG };
}
const isRot = (t) => {
  if (!t) return false;
  const c = t.charCodeAt(0);
  return c === 120 || c === 121 || c === 122;
};
export const WIDE = 'rulbfd';
export const htmOf = (toks) => toks.reduce((a, t) => a + (!t || isRot(t) ? 0 : 1), 0);
export const rotCount = (toks) => toks.filter((t) => isRot(t)).length;
const budgetRotOf = (steps) => {
  let r = 0;
  for (let i = 0; i < steps.length; i++) if (!steps[i].userPrefix && steps[i].alg) r += rotCount(steps[i].alg.split(' ').filter(Boolean));
  return r;
};

let MCC_FN = null;
const mccScores = new Map();
const GEN_CACHE = new Map();
export function setMccFn(fn) {
  if (fn !== MCC_FN) { mccScores.clear();GEN_CACHE.clear(); }
  MCC_FN = fn;
}
const estMcc = (toks) => toks.reduce((a, t) => a + (isRot(t) ? 3.5 : (WIDE.includes(t[0]) || 'MES'.includes(t[0]) ? 2.2 : 1.1)), 0);
export function mccOf(alg, toks) {
  if (MCC_FN) {
    const cached = mccScores.get(alg);
    if (cached !== undefined) return cached;
    try {
      const value = MCC_FN(alg);
      if (Number.isFinite(value)) {
        const score = +value.toFixed(2);
        if (mccScores.size >= 8192) mccScores.delete(mccScores.keys().next().value);
        mccScores.set(alg, score);
        return score;
      }
    } catch { /* Fall back for notation unsupported by the hand model. */ }
  }
  return +estMcc(toks).toFixed(2);
}

export const parseTokens = (alg) => alg.trim().split(/\s+/).filter(Boolean).map((t) => C.MOVES.get(t));
export function applyTokens(st, toks) { for (const mv of toks) C.applyMove(st, mv); return st; }

// A whole-cube rotation is a re-grip, not a change to the cube: the cube can be
// solved while held on another face.  The fixed-frame state model cannot see
// that, so compare against the 24 orientations of the solved state as well.
let SOLVED_ROT_KEYS = null;
export function isSolvedUpToRotation(st) {
  if (C.isSolved(st)) return true;
  if (!SOLVED_ROT_KEYS) {
    SOLVED_ROT_KEYS = new Set();
    const queue = [''], seen = new Set();
    for (let i = 0; i < queue.length; i++) {
      const seq = queue[i], key = C.stateKey(C.applyAlg(C.solvedState(), seq));
      if (seen.has(key)) continue;
      seen.add(key);
      SOLVED_ROT_KEYS.add(key);
      for (const r of ['x', 'x2', "x'", 'y', 'y2', "y'", 'z', 'z2', "z'"]) queue.push([seq, r].filter(Boolean).join(' '));
    }
  }
  return SOLVED_ROT_KEYS.has(C.stateKey(st));
}
// Same test on a displayed physical algorithm: align the centers first, then the
// cubies must be exactly solved.  This accepts a rotated final grip but still
// rejects an inconsistent cube (rotated stickers with wrong centers).
export function solvedUpToRotation(physical) {
  try { return C.isSolved(C.applyAlg(C.solvedState(), correctCenterOrientation(physical))); } catch { return false; }
}



// ---------- piece coordinates & compact distance tables ----------
const PIECE_COORD = new Map(), JOINT_DIST = new Map(), PAIR_COORD_DIST = new Map(), PAIR_PAIR_DIST = new Map();
const FACE_GROUP = Uint8Array.from(FACE_TOKENS, t => ALL_FACES.indexOf(t[0]));
const PAIR_PAIR_INDEX = [[-1, 0, 1, 2], [0, -1, 3, 4], [1, 3, -1, 5], [2, 4, 5, -1]];
const FOUR_PIECE_SIZE = 24 ** 4;
const SHARED_SLOTS = 19;
const SHARED_HEADER = 80; // >= 19 * 4 bytes, 8-byte aligned
export const SHARED_DISTANCE_BYTES = SHARED_HEADER + FOUR_PIECE_SIZE + 4 * 576 + 14 * FOUR_PIECE_SIZE;
function sharedSliceMeta(index) {
  if (index === 0) return { offset: 0, size: FOUR_PIECE_SIZE };
  if (index <= 4) return { offset: FOUR_PIECE_SIZE + (index - 1) * 576, size: 576 };
  return { offset: FOUR_PIECE_SIZE + 4 * 576 + (index - 5) * FOUR_PIECE_SIZE, size: FOUR_PIECE_SIZE };
}
function pieceCoord(kind, piece) {
  const key = `${kind}${piece}`;
  if (PIECE_COORD.has(key)) return PIECE_COORD.get(key);
  const corner = kind === 'c', positions = corner ? 'pc' : 'pe';
  const states = [[piece, 0]], indices = new Int16Array((corner ? 8 : 12) * 24).fill(-1);
  indices[piece * 24] = 0;
  const moves = [];
  for (let i = 0; i < states.length; i++) {
    const [pos, rot] = states[i];
    for (let m = 0; m < 18; m++) {
      const mv = FACE_MV[m], np = mv[positions][pos], nr = np === pos ? rot : mv.pr[rot], code = np * 24 + nr;
      if (indices[code] < 0) { indices[code] = states.length; states.push([np, nr]); }
      moves[i * 18 + m] = indices[code];
    }
  }
  if (states.length !== 24) throw new Error(`unexpected coordinate size for ${key}: ${states.length}`);
  const result = { indices, moves: Uint8Array.from(moves), states };
  PIECE_COORD.set(key, result);
  return result;
}
let sharedDistances = null;
export function configureSharedDistances(buffer) {
  if (buffer && !sharedDistances) {
    if (buffer.byteLength >= SHARED_DISTANCE_BYTES) {
      sharedDistances = { flags: new Int32Array(buffer, 0, SHARED_SLOTS), bytes: new Uint8Array(buffer, SHARED_HEADER), full: true };
    } else if (buffer.byteLength >= 20 + FOUR_PIECE_SIZE + 4 * 576) {
      sharedDistances = { flags: new Int32Array(buffer, 0, 5), bytes: new Uint8Array(buffer, 20), full: false };
    }
  }
}
function sharedDistance(index, local) {
  if (!sharedDistances) return local;
  if (index >= 5 && !sharedDistances.full) return local;
  const { flags, bytes } = sharedDistances;
  const { offset, size } = sharedSliceMeta(index);
  const view = bytes.subarray(offset, offset + size);
  if (Atomics.load(flags, index) === 2) return view;
  if (local && Atomics.compareExchange(flags, index, 0, 1) === 0) {
    view.set(local); Atomics.store(flags, index, 2); return view;
  }
  return local;
}
function pairCoordTable(slot,cornerSlot=slot) {
  const key=cornerSlot===slot?slot:4+cornerSlot*4+slot;
  if (PAIR_COORD_DIST.has(key)) return PAIR_COORD_DIST.get(key);
  const shared = cornerSlot===slot && sharedDistance(slot+1,null);
  if (shared) { PAIR_COORD_DIST.set(key, shared); return shared; }
  const cc = pieceCoord('c', SLOTS[cornerSlot].c), ec = pieceCoord('e', SLOTS[slot].e);
  const dist = new Uint8Array(576).fill(255), queue = new Uint16Array(576);
  dist[0] = 0; queue[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const x = queue[head++], d = dist[x] + 1;
    const c = (x / 24) | 0, e = x % 24;
    for (let m = 0; m < 18; m++) {
      const n = cc.moves[c * 18 + m] * 24 + ec.moves[e * 18 + m];
      if (dist[n] === 255) { dist[n] = d; queue[tail++] = n; }
    }
  }
  const result = cornerSlot===slot?sharedDistance(slot+1, dist):dist;
  PAIR_COORD_DIST.set(key, result);
  return result;
}

// ---------- cross distance table ----------
let CROSS_DIST = null;
let CROSS_COORDS = null;
export function buildCrossTable() {
  if (CROSS_DIST) return CROSS_DIST;
  CROSS_COORDS = CROSS_EDGES.map(e => pieceCoord('e', e));
  const shared = sharedDistance(0,null);
  if (shared) return CROSS_DIST = shared;
  const size = 24 ** 4, dist = new Uint8Array(size).fill(255), queue = new Uint32Array(size);
  dist[0] = 0; queue[0] = 0;
  let head = 0, tail = 1;
  const m0 = CROSS_COORDS[0].moves, m1 = CROSS_COORDS[1].moves, m2 = CROSS_COORDS[2].moves, m3 = CROSS_COORDS[3].moves;
  while (head < tail) {
    const x = queue[head++], d = dist[x] + 1;
    const a = (x / 13824) | 0, b = ((x / 576) | 0) % 24, c = ((x / 24) | 0) % 24, e = x % 24;
    const aOff = a * 18, bOff = b * 18, cOff = c * 18, eOff = e * 18;
    for (let m = 0; m < 18; m++) {
      const n = ((m0[aOff + m] * 24 + m1[bOff + m]) * 24 + m2[cOff + m]) * 24 + m3[eOff + m];
      if (dist[n] === 255) { dist[n] = d; queue[tail++] = n; }
    }
  }
  CROSS_DIST = sharedDistance(0,dist);
  return CROSS_DIST;
}
export function crossDist(st) {
  if (!CROSS_DIST) buildCrossTable();
  const c0 = CROSS_COORDS[0].indices[st.epos[CROSS_EDGES[0]] * 24 + st.erot[CROSS_EDGES[0]]];
  const c1 = CROSS_COORDS[1].indices[st.epos[CROSS_EDGES[1]] * 24 + st.erot[CROSS_EDGES[1]]];
  const c2 = CROSS_COORDS[2].indices[st.epos[CROSS_EDGES[2]] * 24 + st.erot[CROSS_EDGES[2]]];
  const c3 = CROSS_COORDS[3].indices[st.epos[CROSS_EDGES[3]] * 24 + st.erot[CROSS_EDGES[3]]];
  if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) return undefined;
  const d = CROSS_DIST[((c0 * 24 + c1) * 24 + c2) * 24 + c3];
  return d === 255 ? undefined : d;
}

// ---------- helpers ----------
const pairSolved = (st, s) => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0;
const eoDone = (st) => C.edgeOri(st, 0) === 0 && C.edgeOri(st, 1) === 0 && C.edgeOri(st, 2) === 0 && C.edgeOri(st, 3) === 0;
const f2lDone = (st) => {
  for (let i = 4; i < 8; i++) if (st.cpos[i] !== i || st.crot[i] !== 0) return false;
  for (let i = 4; i < 12; i++) if (st.epos[i] !== i || st.erot[i] !== 0) return false;
  return true;
};
const crossDone = (st) => CROSS_EDGES.every((e) => st.epos[e] === e && st.erot[e] === 0);
const maskOk = (st, mask) => {
  if (!crossDone(st)) return false;
  for (let s = 0; s < 4; s++) if (mask & (1 << s)) if (!pairSolved(st, SLOTS[s])) return false;
  return true;
};
const pairKey = (st, s) => `${st.cpos[s.c]}:${st.crot[s.c]}|${st.epos[s.e]}:${st.erot[s.e]}`;
const CORNER_NAMES = Object.keys(C.CORNER), EDGE_NAMES = Object.keys(C.EDGE);
const pairCase = (st, s) => `角 ${CORNER_NAMES[st.cpos[s.c]]}/${C.cornerOri(st, s.c)} · 棱 ${EDGE_NAMES[st.epos[s.e]]}/${C.edgeOri(st, s.e)}`;
const llKey = (st) => {
  const p = [];
  for (let i = 0; i < 4; i++) { const c = C.cornerAt(st, i); p.push(c, st.crot[c]); }
  for (let i = 0; i < 4; i++) { const e = C.edgeAt(st, i); p.push(e, st.erot[e]); }
  return p.join(',');
};
export const ollKey = st => [0, 1, 2, 3].map(i => C.cornerOri(st, C.cornerAt(st, i))).concat([0, 1, 2, 3].map(i => C.edgeOri(st, C.edgeAt(st, i)))).join(',');
export const cornerLLKey = st => { const a = []; for (let i = 0; i < 4; i++) { const c = C.cornerAt(st, i); a.push(c, st.crot[c]); } for (let i = 0; i < 4; i++) a.push(C.edgeOri(st, C.edgeAt(st, i))); return a.join(','); };

export const zblsKey = (st, slot) => {
  const sl = SLOTS[slot];
  return `${st.cpos[sl.c]}:${st.crot[sl.c]}|${st.epos[sl.e]}:${st.erot[sl.e]}|${C.topEdgeStickerKey(st)}`;
};
export const vlsKey = (st, slot) => `${slot}|${pairKey(st, SLOTS[slot])}|${C.topEdgeStickerKey(st)}|${[0, 1, 2, 3].map(i => { const m = C.ROT24[st.crot[i]]; return `${st.cpos[i]}:${m[0][1]},${m[1][1]},${m[2][1]}`; }).sort().join(';')}`;

// ---------- pair distance table (isolated pair; used for lookahead) ----------
const PAIR_DIST = new Map();
export function pairDistTable(slot) {
  if (PAIR_DIST.has(slot)) return PAIR_DIST.get(slot);
  const s = SLOTS[slot];
  const dist = new Uint8Array(55296).fill(255);
  const idx = (cp, cr, ep, er) => (cp * 24 + cr) * 288 + (ep * 24 + er);
  dist[idx(s.c, 0, s.e, 0)] = 0;
  let frontier = [[s.c, 0, s.e, 0]];
  for (let d = 0; d < 12 && frontier.length; d++) {
    const next = [];
    for (const [cp, cr, ep, er] of frontier) {
      for (let m = 0; m < 18; m++) {
        const mv = FACE_MV[m];
        const ncp = mv.pc[cp], ncr = ncp === cp ? cr : mv.pr[cr];
        const nep = mv.pe[ep], ner = nep === ep ? er : mv.pr[er];
        const ni = idx(ncp, ncr, nep, ner);
        if (dist[ni] === 255) { dist[ni] = d + 1; next.push([ncp, ncr, nep, ner]); }
      }
    }
    frontier = next;
  }
  PAIR_DIST.set(slot, dist);
  return dist;
}
function pairH(st, slot, dist) {
  const d = dist[pairStateIndex(st,slot)];
  return d === 255 ? 9 : d;
}

function hasThreeMovePair(st, slot, mask, faces, dist) {
  const dfs = (cur, depth, previous) => {
    if (pairSolved(cur, SLOTS[slot]) && maskOk(cur, mask)) return true;
    if (depth === 3 || pairH(cur, slot, dist) > 3 - depth) return false;
    for (let i = 0; i < FACE_TOKENS.length; i++) {
      const face = FACE_TOKENS[i][0];
      if (face === previous || (faces && !faces.has(face))) continue;
      const next = C.cloneState(cur);
      C.applyMove(next, FACE_MV[i]);
      if (dfs(next, depth + 1, face)) return true;
    }
    return false;
  };
  return dfs(st, 0, '');
}

// Return a concrete insertion which preserves the cross and every solved pair.
export function findMarkedPair(st, faces = null, maxRot = 0, tables = null, avoidDiagonal = false, options = {}) {
  let mask = 0;
  for (let s = 0; s < 4; s++) if (pairSolved(st, SLOTS[s])) mask |= 1 << s;
  const occupied = [0, 1, 2, 3].filter(s => mask & (1 << s));
  const skipSlot = slot => (mask & (1 << slot)) || (options.slots && !options.slots.includes(slot)) || (avoidDiagonal && occupied.length === 1 && (slot + 2) % 4 === occupied[0]);
  const path = [];
  for (const rotateSearch of faces && maxRot >= 2 ? [false, true] : [false]) for (let limit = 1; limit <= 4; limit++) for (let slot = 0; slot < 4; slot++) {
    if (skipSlot(slot)) continue;
    const dist = pairDistTable(slot);
    const dfs = (cur, depth, prev) => {
      if (pairSolved(cur, SLOTS[slot]) && maskOk(cur, mask)) {
        if (!rotateSearch) return true;
        for (const r of [1, 2, 3]) {
          const rotation = ['', 'y', 'y2', "y'"][r], converted = conjAlg(path, (4 - r) % 4);
          if (!converted || converted.some(t => !faces.has(t[0]))) continue;
          const alg = [rotation, ...converted, C.invertAlg(rotation)].join(' ');
          if (C.stateKey(C.applyAlg(C.cloneState(st), alg)) === C.stateKey(cur) && centersSolved(alg)) { path.splice(0, path.length, ...alg.split(' ')); return true; }
        }
        return false;
      }
      if (depth === limit || pairH(cur, slot, dist) > limit - depth) return false;
      for (let i = 0; i < FACE_TOKENS.length; i++) {
        const face = FACE_TOKENS[i][0];
        if (face === prev || (!rotateSearch && faces && !faces.has(face))) continue;
        const next = C.cloneState(cur);
        C.applyMove(next, FACE_MV[i]);
        path.push(FACE_TOKENS[i]);
        if (dfs(next, depth + 1, face)) return true;
        path.pop();
      }
      return false;
    };
    if (dfs(st, 0, '')) return { slot, alg: path.join(' ') };
  }
  if (tables) for (let slot = 0; slot < 4; slot++) {
    if (skipSlot(slot)) continue;
    for (const macro of lookupMacros(st, slot, tables, { faces, maxRot })) {
      if (macro.htm > 4 || macro.rot > maxRot || !centersSolved(macro.alg)) continue;
      const after = applyTokens(C.cloneState(st), macro.toks);
      if (pairSolved(after, SLOTS[slot]) && maskOk(after, mask)) return { slot, alg: macro.alg };
    }
  }
  return null;
}

export function findMarkedPairs(st, faces = null, maxRot = 0, tables = null, limit = 12, objective = 'htm') {
  let mask = 0;
  for (let s = 0; s < 4; s++) if (pairSolved(st, SLOTS[s])) mask |= 1 << s;
  const candidates = [], seen = new Set(), o = { faces, maxRot, objective };
  for (let s = 0; s < 4; s++) {
    if (mask & (1 << s)) continue;
    const first = findMarkedPair(st, faces, maxRot, tables, false, { slots: [s] });
    const variants = tables ? lookupMacros(st, s, tables, o).filter(m => m.htm <= 4) : [];
    for (const item of [first, ...variants].filter(Boolean)) {
      const ts = item.alg.split(/\s+/).filter(Boolean);
      if (seen.has(item.alg) || htmOf(ts) < 1 || htmOf(ts) > 4 || rotCount(ts) > Math.min(1, maxRot)) continue;
      if (faces && ts.some(t => !isRot(t) && !faces.has(t[0]))) continue;
      const next = C.applyAlg(C.cloneState(st), item.alg);
      if (!maskOk(next, mask) || !pairSolved(next, SLOTS[s]) || !centersSolved(item.alg)) continue;
      seen.add(item.alg);
      candidates.push({ slot: s, alg: item.alg, htm: htmOf(ts), mcc: mccOf(item.alg, ts) });
    }
  }
  return candidates.sort((a, b) => objective === 'mcc' ? a.mcc - b.mcc || a.htm - b.htm : a.htm - b.htm || a.mcc - b.mcc).slice(0, limit);
}

// Pattern databases for a pair and two cross edges. Each individual piece has
// 24 reachable position/orientation states; the compact product fits in 324 KiB.
function buildFourPieceTable(coords, sharedIdx) {
  const cached = sharedDistance(sharedIdx, null);
  if (cached) return cached;
  const size = FOUR_PIECE_SIZE, dist = new Uint8Array(size).fill(255), queue = new Uint32Array(size);
  dist[0] = 0; queue[0] = 0;
  let head = 0, tail = 1;
  const m0 = coords[0].moves, m1 = coords[1].moves, m2 = coords[2].moves, m3 = coords[3].moves;
  while (head < tail) {
    const x = queue[head++], d = dist[x] + 1;
    const a = (x / 13824) | 0, b = ((x / 576) | 0) % 24, c = ((x / 24) | 0) % 24, e = x % 24;
    const aOff = a * 18, bOff = b * 18, cOff = c * 18, eOff = e * 18;
    for (let m = 0; m < 18; m++) {
      const n = ((m0[aOff + m] * 24 + m1[bOff + m]) * 24 + m2[cOff + m]) * 24 + m3[eOff + m];
      if (dist[n] === 255) { dist[n] = d; queue[tail++] = n; }
    }
  }
  return sharedDistance(sharedIdx, dist);
}
function jointTable(slot, group) {
  const key = `${slot}:${group}`;
  if (JOINT_DIST.has(key)) return JOINT_DIST.get(key);
  const s = SLOTS[slot], edges = group ? CROSS_EDGES.slice(2) : CROSS_EDGES.slice(0, 2);
  const coords = [pieceCoord('e', edges[0]), pieceCoord('e', edges[1]), pieceCoord('c', s.c), pieceCoord('e', s.e)];
  const dist = buildFourPieceTable(coords, 5 + slot * 2 + (group ? 1 : 0));
  const table = { dist, coords, edges, slot: s };
  JOINT_DIST.set(key, table);
  return table;
}
function pairPairTable(slotA, slotB) {
  const a = slotA < slotB ? slotA : slotB, b = slotA < slotB ? slotB : slotA;
  const idx = PAIR_PAIR_INDEX[a][b];
  if (PAIR_PAIR_DIST.has(idx)) return PAIR_PAIR_DIST.get(idx);
  const sa = SLOTS[a], sb = SLOTS[b];
  const coords = [pieceCoord('c', sa.c), pieceCoord('e', sa.e), pieceCoord('c', sb.c), pieceCoord('e', sb.e)];
  const dist = buildFourPieceTable(coords, 13 + idx);
  PAIR_PAIR_DIST.set(idx, dist);
  return dist;
}
function jointH(st, table) {
  const [a, b] = table.edges, s = table.slot, c = table.coords;
  const i = ((c[0].indices[st.epos[a] * 24 + st.erot[a]] * 24 + c[1].indices[st.epos[b] * 24 + st.erot[b]]) * 24 + c[2].indices[st.cpos[s.c] * 24 + st.crot[s.c]]) * 24 + c[3].indices[st.epos[s.e] * 24 + st.erot[s.e]];
  return table.dist[i];
}

// ---------- tables ----------
function usedFaces(alg) {
  const set = new Set();
  for (const t of alg.split(' ')) if (t && !isRot(t)) set.add(t[0]);
  return set;
}
function zbllClass(caseId) {
  if (!caseId) return { shape: '未知', coll: '未知' };
  if (caseId.startsWith('pll-')) return { shape: 'PLL', coll: 'PLL' };
  const match = /^(as|pi|u|l|t|h|s)(\d+)$/.exec(caseId);
  if (!match) return { shape: '未知', coll: '未知' };
  const n = +match[2];
  const group = match[1] === 'h' ? (n <= 12 ? 1 : n <= 24 ? 2 : n <= 32 ? 3 : 4) : Math.ceil(n / 12);
  return { shape: match[1].toUpperCase(), coll: `COLL ${group}` };
}
function zbllSelection(a) {
  const preferred = a.selectionRule === 'juju' ? 'Juju 1' : `${a.tagCount ?? 0} 个来源标注`;
  return a.preference > 0 ? `${preferred}（受限条件下的备选）` : preferred;
}
// OLS/CLS formulas often end with an AUF or a closing grip.  The OLL lookup
// that follows already matches the AUF, so the stored body drops that tail.
function stripTrailingAdjustment(m) {
  const ts = m.alg.split(' ').filter(Boolean);
  let end = ts.length;
  while (end > 0 && (isRot(ts[end - 1]) || ts[end - 1][0] === 'U')) end--;
  if (end === ts.length) return m;
  const kept = ts.slice(0, end);
  const alg = kept.join(' ');
  if (!alg) return null;
  const toks = parseTokens(alg);
  return { ...m, alg, toks, htm: htmOf(kept), rot: rotCount(kept), faces: usedFaces(alg) };
}

function convertAlgList(list, allowRotated = false) {
  const arr = [];
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!allowRotated && !centersSolved(a.alg)) continue;
    const toks = a.alg.split(' ');
    arr.push({
      alg: a.alg, post: '', toks: parseTokens(a.alg), htm: a.htm ?? htmOf(toks),
      mcc: a.mcc ?? mccOf(a.alg, toks), rot: rotCount(toks), faces: usedFaces(a.alg),
      caseId: a.caseId, technique: a.technique, rank: a.rank, preference: a.preference,
      groupRank: a.groupRank, tagCount: a.tagCount, votes: a.votes,
      jujuRank: a.jujuRank, selectionRule: a.selectionRule,
    });
  }
  return arr;
}

class LazyAlgMap {
  constructor(rawObj, allowRotated = false) {
    this._raw = rawObj || {};
    this._allowRotated = allowRotated;
    this._cache = new Map();
    this._all = false;
  }
  get(key) {
    if (this._cache.has(key)) return this._cache.get(key);
    if (!Object.hasOwn(this._raw, key)) return undefined;
    const arr = convertAlgList(this._raw[key], this._allowRotated);
    this._cache.set(key, arr);
    return arr;
  }
  has(key) { return this._cache.has(key) || Object.hasOwn(this._raw, key); }
  set(key, val) { this._cache.set(key, val); return this; }
  _materialize() {
    if (this._all) return;
    for (const key of Object.keys(this._raw)) if (!this._cache.has(key)) this._cache.set(key, convertAlgList(this._raw[key], this._allowRotated));
    this._all = true;
  }
  get size() { this._materialize(); return this._cache.size; }
  keys() { this._materialize(); return this._cache.keys(); }
  values() { this._materialize(); return this._cache.values(); }
  entries() { this._materialize(); return this._cache.entries(); }
  forEach(fn, thisArg) { this._materialize(); return this._cache.forEach(fn, thisArg); }
  [Symbol.iterator]() { this._materialize(); return this._cache[Symbol.iterator](); }
}

class LazyDeferredMap {
  constructor(builder) { this._builder = builder; this._map = null; }
  get ready() { return this._map !== null; }
  _ensure() { if (!this._map) { this._map = this._builder(); this._builder = null; } return this._map; }
  get(key) { return this._ensure().get(key); }
  has(key) { return this._ensure().has(key); }
  set(key, val) { this._ensure().set(key, val); return this; }
  get size() { return this._ensure().size; }
  keys() { return this._ensure().keys(); }
  values() { return this._ensure().values(); }
  entries() { return this._ensure().entries(); }
  forEach(fn, thisArg) { return this._ensure().forEach(fn, thisArg); }
  [Symbol.iterator]() { return this._ensure()[Symbol.iterator](); }
}

export function prepareTables(raw) {
  const f2l = [0, 1, 2, 3].map(() => new Map());
  for (const m of raw.f2l) {
    if (!centersSolved(m.alg)) continue;
    const toks = m.alg.split(' ');
    const lib = f2l[m.slot];
    if (!lib.has(m.key)) lib.set(m.key, []);
    lib.get(m.key).push({ alg: m.alg, toks: parseTokens(m.alg), htm: m.htm ?? htmOf(toks), mcc: m.mcc ?? mccOf(m.alg, toks), rot: rotCount(toks), req: m.req, emptySlots: m.emptySlots || [], faces: usedFaces(m.alg) });
  }
  for (const lib of f2l) for (const list of lib.values()) list.sort((a, b) => (a.rot - b.rot) || (a.htm - b.htm));

  const zbll = new LazyAlgMap(raw.zbll, false);
  let zbllIndexBuilt = null, zbllClassesBuilt = null;
  const ensureZbllClasses = () => {
    if (zbllIndexBuilt) return;
    zbllIndexBuilt = new Map();
    zbllClassesBuilt = new Map();
    for (const [key, list] of zbll) {
      if (!list.length) continue;
      const caseId = list[0].caseId, { shape, coll } = zbllClass(caseId);
      if (!zbllClassesBuilt.has(shape)) zbllClassesBuilt.set(shape, new Map());
      const shapes = zbllClassesBuilt.get(shape);
      if (!shapes.has(coll)) shapes.set(coll, new Map());
      const colls = shapes.get(coll);
      if (!colls.has(caseId)) colls.set(caseId, new Map());
      colls.get(caseId).set(key, list);
      zbllIndexBuilt.set(key, { shape, coll, caseId });
    }
  };

  let cfop = null;
  if (raw.cfop) {
    const rawCfop = raw.cfop;
    const buildVls = () => {
      let vls;
      if (Array.isArray(rawCfop.vlsBase)) {
        const AUF = ['', 'U', 'U2', "U'"], YAW = ['', 'y', 'y2', "y'"];
        vls = new Map();
        for (const b of rawCfop.vlsBase) for (const y of YAW) for (const pre of AUF) {
          let alg;
          try { alg = correctCenterOrientation([pre, y, b.alg, C.invertAlg(y)].filter(Boolean).join(' ')); } catch { continue; }
          if (!centersSolved(alg)) continue;
          const st = C.applyAlg(C.solvedState(), C.invertAlg(alg));
          if (!CROSS_EDGES.every(e => st.epos[e] === e && st.erot[e] === 0)) continue;
          const unsolved = [0, 1, 2, 3].filter(i => !pairSolved(st, SLOTS[i]));
          if (unsolved.length !== 1) continue;
          const slot = unsolved[0], key = vlsKey(st, slot), toks = alg.split(' ');
          if (!vls.has(key)) vls.set(key, []);
          vls.get(key).push({ alg, toks: parseTokens(alg), htm: htmOf(toks), mcc: mccOf(alg, toks), rot: rotCount(toks), faces: usedFaces(alg), caseId: b.caseId, technique: b.technique });
        }
      } else {
        vls = new Map();
        for (const [k, list] of Object.entries(rawCfop.vls || {})) vls.set(k, convertAlgList(list, false));
      }
      for (const [key, list] of vls) {
        const seen = new Set();
        vls.set(key, list.map(stripTrailingAdjustment).filter(m => m && !seen.has(m.alg) && seen.add(m.alg)));
      }
      return vls;
    };
    cfop = {
      oll: new LazyAlgMap(rawCfop.oll || {}, true),
      pll: new LazyAlgMap(rawCfop.pll || {}, true),
      coll: new LazyAlgMap(rawCfop.coll || {}, true),
      ollcp: new LazyAlgMap(rawCfop.ollcp || {}, true),
      onelll: new LazyAlgMap(rawCfop.onelll || {}, true),
      vls: new LazyDeferredMap(buildVls),
    };
  }

  const tables = {
    zbll,
    zbls: [new LazyAlgMap(raw.zbls.fr, false), new LazyAlgMap(raw.zbls.fl, false)],
    f2l,
    cfop,
  };
  Object.defineProperties(tables, {
    zbllIndex: { enumerable: true, get() { ensureZbllClasses(); return zbllIndexBuilt; } },
    zbllClasses: { enumerable: true, get() { ensureZbllClasses(); return zbllClassesBuilt; } },
  });
  return tables;
}
function zbllForState(st, tables) {
  const list = tables.zbll.get(llKey(st));
  return list && list.length ? list : undefined;
}

// ---------- rotation-aware macro lookup ----------
const Y_MAPS = [
  { U: 'U', D: 'D', R: 'R', F: 'F', L: 'L', B: 'B' },
  { U: 'U', D: 'D', R: 'F', F: 'L', L: 'B', B: 'R' },
  { U: 'U', D: 'D', R: 'L', F: 'B', L: 'R', B: 'F' },
  { U: 'U', D: 'D', R: 'B', F: 'R', L: 'F', B: 'L' },
];
function conjToken(tok, r) {
  if (r === 0) return tok;
  const base = tok[0], suf = tok.slice(1), up = base.toUpperCase();
  if (!'URFDLB'.includes(up) || isRot(tok)) return null;
  let src = null;
  for (const [k, v] of Object.entries(Y_MAPS[r])) if (v === up) { src = k; break; }
  if (!src) return null;
  return (base !== up ? src.toLowerCase() : src) + suf;
}
export function conjAlg(toks, r) {
  const out = [];
  for (const t of toks) { const c = conjToken(t, r); if (c === null) return null; out.push(c); }
  return out;
}
function allowedMacro(m, opts) {
  if (m.rot > opts.maxRot) return false;
  if (opts.faces) for (const f of m.faces) if (!opts.faces.has(f)) return false;
  return true;
}
// These common insertions may place the same pair with a different U-layer
// permutation. They are alternatives, never assumed equivalent: callers must
// check the resulting cube and evaluate the remaining solve.
export function u2InsertionVariants(m, opts) {
  const toks = m.alg.split(/\s+/).filter(Boolean);
  let end = toks.length;
  while (end && isRot(toks[end - 1])) end--;
  if (end < 3) return [];
  const suffix = toks.slice(end - 3, end).join(' ');
  if (!["R U' R'", "L' U L", "R' U R", "L U' L'"].includes(suffix)) return [];
  const [turn, , undo] = toks.slice(end - 3, end), variants = [], seen = new Set();
  for (const pre of ['', 'U', "U'", 'U2']) {
    const alg = cleanAlg([...toks.slice(0, end - 3), ...(pre ? [pre] : []), turn, 'U2', undo, ...toks.slice(end)]).join(' ');
    if (alg === m.alg || seen.has(alg)) continue;
    seen.add(alg);
    const moves = alg.split(' ');
    const candidate = { ...m, alg, toks: parseTokens(alg), htm: htmOf(moves), mcc: mccOf(alg, moves), rot: rotCount(moves), faces: usedFaces(alg), insertionVariant: true };
    if (allowedMacro(candidate, opts)) variants.push(candidate);
  }
  return variants;
}
export function insertionAlternatives(m, opts) {
  const variants = u2InsertionVariants(m, opts);
  const toks = m.alg.split(/\s+/).filter(Boolean);
  let end = toks.length;
  while (end && isRot(toks[end - 1])) end--;
  const ending = toks.slice(end - 3, end).join(' ');
  const replacement = ending === "R U' R'" ? ["U'", "R'", 'F', 'R', "F'"]
    : ending === "L' U L" && !opts.classicTraversal ? ['U', 'L', "F'", "L'", 'F'] : null;
  if (!replacement) return variants;
  const alg = cleanAlg([...toks.slice(0, end - 3), ...replacement, ...toks.slice(end)]).join(' ');
  const moves = alg.split(' ');
  const candidate = { ...m, alg, toks: parseTokens(alg), htm: htmOf(moves), mcc: mccOf(alg, moves), rot: rotCount(moves), faces: usedFaces(alg), insertionVariant: true };
  if (allowedMacro(candidate, opts) && !variants.some(v => v.alg === alg)) variants.push(candidate);
  return variants;
}
// Each rule is an exact identity for cubies and centers, including rotations.
// Some intermediate positions have a different physical bottom face.
export function rotationExchangeVariants(m, opts) {
  const toks = m.alg.split(/\s+/).filter(Boolean), variants = [];
  const rules = [
    [['r', 'F'], ['x2', 'L', 'U', "x'"]],
    [['L', 'U'], ['x2', 'r', 'F', 'x']],
    [["L'", 'U', 'L'], ["r'", 'F', 'r']],
    [["L'", "U'", 'L'], ["r'", "F'", 'r']],
    [["r'", 'F', 'r'], ["L'", 'U', 'L']],
    [["r'", "F'", 'r'], ["L'", "U'", 'L']],
    [['L', 'F', "L'"], ['r', 'U', "r'"]],
    [['L', "F'", "L'"], ['r', "U'", "r'"]],
    [['L', "R'"], ["x'", 'r', "R'"]],
    [["x'", 'r', "R'"], ['L', "R'"]],
    [['L2'], ['x2', 'r2']],
    [['x2', 'r2'], ['L2']],
  ];
  for (let i = 0; i < toks.length; i++) for (const [source, replacement] of rules) {
    if (!source.every((t, j) => toks[i + j] === t)) continue;
    const alg = cleanAlg([...toks.slice(0, i), ...replacement, ...toks.slice(i + source.length)]).join(' ');
    const moves = alg.split(' ');
    const candidate = { ...m, alg, toks: parseTokens(alg), htm: htmOf(moves), mcc: mccOf(alg, moves), rot: rotCount(moves), faces: usedFaces(alg) };
    if (allowedMacro(candidate, opts)) variants.push(candidate);
  }
  return variants;
}
// Regrip around y to turn front/back + U sequences into R/L + U sequences.
// Each inserted rotation is paired with its inverse, so the cubie state and
// frame at the end of the block are unchanged.
export function ergonomicVariants(m, opts) {
  if (!opts.ergo || opts.maxRot < 2) return [];
  const toks = m.alg.split(/\s+/).filter(Boolean), blocks = [];
  const pureSideUp = toks.length > 0 && toks.every(t => 'UuFfBb'.includes(t[0]));
  for (let i = 0; i < toks.length;) {
    if (!'UuFfBb'.includes(toks[i][0])) { i++; continue; }
    let j = i, side = 0, up = false;
    while (j < toks.length && 'UuFfBb'.includes(toks[j][0])) {
      if ('FfBb'.includes(toks[j][0])) side++; else up = true;
      j++;
    }
    if (up && side >= (pureSideUp ? 1 : 2)) blocks.push([i, j]);
    i = j;
  }
  if (!blocks.length) return [];
  const out = [];
  for (const r of [1, 3]) {
    const rotation = r === 1 ? 'y' : "y'", inverse = C.invertAlg(rotation);
    const rewritten = [], spans = new Map(blocks.map(([a, b]) => [a, b]));
    for (let i = 0; i < toks.length;) {
      const end = spans.get(i);
      if (end === undefined) { rewritten.push(toks[i++]); continue; }
      const local = conjAlg(toks.slice(i, end), (4 - r) % 4);
      if (!local) break;
      rewritten.push(rotation, ...local, inverse);
      i = end;
    }
    const alg = cleanAlg(rewritten).join(' '), moves = alg.split(' ');
    const variant = { ...m, alg, toks: parseTokens(alg), htm: htmOf(moves), mcc: mccOf(alg, moves), rot: rotCount(moves), faces: usedFaces(alg) };
    if (allowedMacro(variant, opts)) out.push(variant);
  }
  return out;
}
export function lookupMacros(st, slot, tables, opts) {
  const res = [];
  const AUFS = ['', 'U', "U'", 'U2'];
  for (let r = 0; r < 4; r++) {
    const target = (slot + r) % 4;
    const rotation = ['', 'y', 'y2', "y'"][r];
    const stR = rotation ? C.reframe(st, rotation) : C.cloneState(st);
    for (const auf of AUFS) {
      const stA = C.cloneState(stR);
      if (auf) applyTokens(stA, [C.MOVES.get(auf)]);
      const list = tables.f2l[target].get(pairKey(stA, SLOTS[target]));
      if (!list) continue;
      for (const m of list) {
        const emptySlot = m.emptySlots.length > 0 && m.emptySlots.every(s => !pairSolved(stA, SLOTS[s]));
        if (m.emptySlots.length && !emptySlot) continue;
        const borrowedSlots=emptySlot ? m.emptySlots.map(s=>SLOTS[(s-r+4)%4].name) : undefined;
        let toks = m.toks, alg = m.alg;
        if (auf) { toks = [C.MOVES.get(auf)].concat(toks); alg = auf + ' ' + alg; }
        if (r !== 0) {
          const conj = conjAlg(alg.split(' '), r);
          // A physical turn may be more ergonomic and also handles formulas
          // containing slices or rotations that cannot be relabelled here.
          const turned = `${rotation} ${alg} ${C.invertAlg(rotation)}`;
          const turnedMoves = turned.split(' ');
          const tm = { alg: turned, toks: parseTokens(turned), htm: htmOf(turnedMoves), mcc: mccOf(turned, turnedMoves), rot: rotCount(turnedMoves), req: 0, emptySlot, faces: usedFaces(turned) };
          tm.source = 'f2l-library'; tm.borrowedSlots=borrowedSlots;
          if (allowedMacro(tm, opts)) res.push(tm);
          res.push(...rotationExchangeVariants(tm, opts));
          if (!conj) continue;
          alg = conj.join(' '); toks = parseTokens(alg);
        }
        const mm = { alg, toks, htm: htmOf(alg.split(' ')), mcc: mccOf(alg, alg.split(' ')), rot: rotCount(alg.split(' ')), req: 0, emptySlot, faces: usedFaces(alg) };
        mm.source = 'f2l-library'; mm.borrowedSlots=borrowedSlots;
        if (allowedMacro(mm, opts)) res.push(mm);
        res.push(...rotationExchangeVariants(mm, opts));
      }
    }
  }
  return res.map(m => ({ ...m, source: 'f2l-library' }));
}

// When the selected bottom already has a Cross, explore insertions from it
// before rebuilding it. Every boundary preserves all completed pairs. This
// is a bounded extra route, not a claim that its assembled root is optimal.
export function preserveCrossRoots(state, required, tables, opts = {}) {
  if (!crossDone(state)) return [];
  const maskOf = st => SLOTS.reduce((m,s,i)=>m|(pairSolved(st,s)?1<<i:0),0);
  const count = m => SLOTS.reduce((n,_,i)=>n+!!(m&(1<<i)),0);
  const initial=maskOf(state),out=[],seen=new Set();
  if(count(initial)>=required) return [{alg:'',state:C.cloneState(state),htm:0,mask:initial}];
  const o={ergo:true,compute:true,faces:null,maxRot:4,objective:'htm',humanF2L:true,genNodeLimit:5000,genDepthSlack:1,...opts};
  let frontier=[{alg:'',state,mask:initial}];
  for(let depth=count(initial);depth<required&&frontier.length;depth++) {
    const next=[];
    for(const node of frontier) for(let s=0;s<4;s++) {
      if(performance.now()>(o.deadline??Infinity)) return out;
      if(node.mask&(1<<s))continue;
      const library=tables?.f2l?lookupMacros(node.state,s,tables,o):[];
      const computed=genMacros(node.state,s,node.mask,o,4);
      for(const m of [...library,...computed].flatMap(m=>[m,...rotationExchangeVariants(m,o)])) {
        if(!allowedMacro(m,o))continue;
        const alg=cleanAlg([node.alg,m.alg].join(' ').split(/\s+/).filter(Boolean)).join(' '),ts=alg.split(' ');
        const htm=htmOf(ts);
        if(htm>o.preMaxDepth||rotCount(ts)>Math.min(1,o.maxRot)||!centersSolved(alg))continue;
        const st=C.applyAlg(C.cloneState(node.state),m.alg),mask=maskOf(st);
        if(!maskOk(st,node.mask)||mask===node.mask||!pairSolved(st,SLOTS[s]))continue;
        const key=C.stateKey(st)+'|'+htm;
        if(seen.has(key))continue;seen.add(key);
        const root={alg,state:st,htm,mask};
        if(count(mask)>=required)out.push(root);else next.push(root);
      }
    }
    const compare=(a,b)=>htmOf(a.alg.split(' '))-htmOf(b.alg.split(' '))||mccOf(a.alg,a.alg.split(' '))-mccOf(b.alg,b.alg.split(' '));
    out.sort(compare);if(out.length>12)out.length=12;
    frontier=next.sort(compare).slice(0,24);
  }
  return out;
}

// ---------- computed F2L macros (the "change the ending to help the next pair" trick) ----------
const F2L_ALL_PIECES = [
  ...CROSS_EDGES.map(e => ({ kind: 'e', piece: e })),
  ...SLOTS.flatMap(s => [{ kind: 'c', piece: s.c }, { kind: 'e', piece: s.e }]),
];
let F2L_FACE_COORDS = null;
function f2lFaceCoords() {
  if (!F2L_FACE_COORDS) F2L_FACE_COORDS = F2L_ALL_PIECES.map(p => pieceCoord(p.kind, p.piece));
  return F2L_FACE_COORDS;
}
const ALL_TOKEN_INDEX = new Map(ALL_TOKENS.map((t, i) => [t, i]));
const ALL_MVS = ALL_TOKENS.map(t => C.MOVES.get(t));
let F2L_ALL_MOVES = null;
function f2lAllCoordMoves() {
  if (F2L_ALL_MOVES) return F2L_ALL_MOVES;
  const NM = ALL_TOKENS.length;
  const coords = f2lFaceCoords();
  F2L_ALL_MOVES = F2L_ALL_PIECES.map((spec, idx) => {
    const pc = coords[idx], posField = spec.kind === 'c' ? 'pc' : 'pe';
    const tbl = new Uint8Array(24 * NM);
    for (let c = 0; c < 24; c++) {
      const [pos, rot] = pc.states[c];
      for (let m = 0; m < NM; m++) {
        const mv = ALL_MVS[m], np = mv[posField][pos], nr = np === pos ? rot : mv.pr[rot];
        tbl[c * NM + m] = pc.indices[np * 24 + nr];
      }
    }
    return tbl;
  });
  return F2L_ALL_MOVES;
}
function initF2lCoords(st, out, off = 0) {
  const coords = f2lFaceCoords();
  for (let i = 0; i < 4; i++) {
    const e = CROSS_EDGES[i];
    out[off + i] = coords[i].indices[st.epos[e] * 24 + st.erot[e]];
  }
  for (let s = 0; s < 4; s++) {
    const sl = SLOTS[s], ci = 4 + s * 2, ei = ci + 1;
    out[off + ci] = coords[ci].indices[st.cpos[sl.c] * 24 + st.crot[sl.c]];
    out[off + ei] = coords[ei].indices[st.epos[sl.e] * 24 + st.erot[sl.e]];
  }
}

export function genMacros(st, slot, mask, opts, limit = 4) {
  const depthSlack = Math.max(0, opts.genDepthSlack ?? 2), nodeBudget = opts.genNodeLimit ?? 100000;
  const pDist = pairCoordTable(slot);
  const coords = f2lFaceCoords();
  const slotCi = 4 + slot * 2, slotEi = slotCi + 1;
  // Track the 4 cross edges + target slot + any masked solved slots.
  const tracked = [0, 1, 2, 3, slotCi, slotEi];
  for (let s = 0; s < 4; s++) {
    if ((mask & (1 << s)) && s !== slot) tracked.push(4 + s * 2, 5 + s * 2);
  }
  const nt = tracked.length;
  const init12 = new Uint8Array(12);
  initF2lCoords(st, init12);
  // Only these cubies enter the DFS. Distinct upper layers can reuse the
  // exact ordered inserts, then evaluate their own real LL after insertion.
  const projection=String.fromCharCode(...tracked.map(i=>init12[i]));
  const ck=`${slot}|${mask}|${projection}|${limit}|${depthSlack}|${nodeBudget}|${!!opts.humanF2L}|${opts.faces ? [...opts.faces].sort().join('') : '*'}`;
  const cached=GEN_CACHE.get(ck);
  if (cached) return cached;
  const movesTbl = tracked.map(idx => coords[idx].moves);
  const allowed = [];
  for (let i = 0; i < 18; i++) if (!opts.faces || opts.faces.has(FACE_TOKENS[i][0])) allowed.push(i);
  const na = allowed.length;
  const h0raw = pDist[init12[slotCi] * 24 + init12[slotEi]];
  const h0 = h0raw === 255 ? 9 : h0raw;
  const maxLim = h0 + depthSlack;
  const stack = new Uint8Array((maxLim + 2) * nt);
  for (let i = 0; i < nt; i++) stack[i] = init12[tracked[i]];
  const movePath = new Uint8Array(maxLim + 2);
  const out = [];
  let depthCap = limit, nodes = 0;
  const humanF2L = !!opts.humanF2L;
  const dfs = (g, lim, prevGroup, h) => {
    if (out.length >= depthCap || ++nodes > nodeBudget) return;
    const off = g * nt;
    if (h === 0 && g > 0) {
      if (g === lim) {
        let ok = true;
        for (let k = 0; k < nt; k++) if (stack[off + k] !== 0) { ok = false; break; }
        if (ok) {
          const toks = new Array(g);
          for (let j = 0; j < g; j++) toks[j] = FACE_TOKENS[movePath[j]];
          const alg = toks.join(' ');
          if (!humanF2L || humanInsertion(alg)) {
            out.push({ alg, toks: toks.map((t) => C.MOVES.get(t)), htm: g, mcc: mccOf(alg, toks), rot: 0, req: 0, faces: new Set(toks.map((t) => t[0])), source: 'computed-trigger' });
          }
        }
      }
      return;
    }
    const nextOff = off + nt;
    for (let ai = 0; ai < na; ai++) {
      const m = allowed[ai], fg = FACE_GROUP[m];
      if (fg === prevGroup) continue;
      const c=movesTbl[4][stack[off+4]*18+m], e=movesTbl[5][stack[off+5]*18+m];
      const distance=pDist[c*24+e], nextH=distance===255?9:distance;
      if (g+1+nextH>lim) {
        // Count the same rejected child against the caller's node limit.
        if (++nodes>nodeBudget) return;
        continue;
      }
      stack[nextOff+4]=c;stack[nextOff+5]=e;
      for (let k=0;k<4;k++) stack[nextOff+k]=movesTbl[k][stack[off+k]*18+m];
      for (let k=6;k<nt;k++) stack[nextOff+k]=movesTbl[k][stack[off+k]*18+m];
      movePath[g] = m;
      dfs(g + 1, lim, fg, nextH);
      if (out.length >= depthCap || nodes > nodeBudget) return;
    }
  };
  for (let lim = h0; lim <= maxLim && out.length < limit; lim++) {
    const remainingDepths = maxLim + 1 - lim;
    depthCap = out.length + Math.max(1, Math.ceil((limit - out.length) / remainingDepths));
    nodes = 0;
    dfs(0, lim, 255, h0);
  }
  if (GEN_CACHE.size >= 5000) GEN_CACHE.delete(GEN_CACHE.keys().next().value);
  GEN_CACHE.set(ck, out);
  return out;
}

// Enumerate the recognized grammar directly instead of restarting an IDA*
// prefix at every widening wave. The generator owns its exact tuple cursor;
// each step applies new algorithms, with setup/middle/trailing U variations.
export function createComputedMacroCursor(st, slot, mask, opts = {}) {
  const up = U_TOKENS.filter(t => !t || !opts.faces || opts.faces.has('U'));
  const sides = [...'RLFBrlfb'].filter(f => !opts.faces || opts.faces.has(f));
  const triggers = sides.flatMap(f => ['', '2', "'"].flatMap(p => up.filter(Boolean).map(u => [f + p, u, C.invertAlg(f + p)])));
  const maxDepth = Math.min(9, opts.genMaxDepth ?? 9);
  const allMoves = f2lAllCoordMoves(), NM = ALL_TOKENS.length;
  const tracked = [0, 1, 2, 3, 4 + slot * 2, 5 + slot * 2];
  for (let s = 0; s < 4; s++) {
    if ((mask & (1 << s)) && s !== slot) tracked.push(4 + s * 2, 5 + s * 2);
  }
  const nt = tracked.length;
  const movesTbl = tracked.map(idx => allMoves[idx]);
  const init12 = new Uint8Array(12);
  initF2lCoords(st, init12, 0);
  const startCoords = new Uint8Array(nt);
  for (let k = 0; k < nt; k++) startCoords[k] = init12[tracked[k]];
  const prefixCoords = new Uint8Array((Math.max(0, maxDepth) + 1) * nt);
  prefixCoords.set(startCoords);
  let previousWords = [];
  function* grammar() {
    if (opts.extendedGrammar) {
      const allowed = t => !opts.faces || opts.faces.has(t[0]);
      for (const side of ['r','l','f','b','M','S','E']) for (const p of ['',"'"]) {
        const a=side+p;
        for (const b of ['U',"U'",'U2','R',"L'",'F']) {
          if (!allowed(a) || !allowed(b)) continue;
          for (const setup of up) {
            const body=[a,b,C.invertAlg(a),C.invertAlg(b)];
            const seq=setup?[setup,...body]:body;
            if (seq.length<=maxDepth) yield seq;
          }
        }
      }
    }
    for (let length = 1; length <= maxDepth; length++) {
      if (length === 1) for (const u of up.filter(Boolean)) yield [u];
      for (const before of up) for (const after of up) {
        const setup = before ? [before] : [], tail = after ? [after] : [], extra = setup.length + tail.length;
        if (length === extra + 3) for (const a of triggers) yield [...setup, ...a, ...tail];
        if (length === extra + 4) for (const a of FACE_TOKENS.filter(t => 'RLFB'.includes(t[0])))
          for (const b of FACE_TOKENS.filter(t => 'URFLB'.includes(t[0]))) {
            if ((!opts.faces || (opts.faces.has(a[0]) && opts.faces.has(b[0]))) && a[0] !== b[0])
              yield [...setup, a, b, C.invertAlg(a), C.invertAlg(b), ...tail];
          }
        for (const middle of up) if (length === extra + 6 + (middle ? 1 : 0))
          for (const a of triggers) for (const b of triggers) yield [...setup, ...a, ...(middle ? [middle] : []), ...b, ...tail];
      }
    }
  }
  const iterator = grammar(), emitted = new Set();
  return { nodes: 0, attempts: 0, done: false,
    step(attemptBudget = 256, candidateLimit = 8) {
      const macros = []; let nodes = 0, attempts = 0;
      while (!this.done && attempts < attemptBudget && macros.length < candidateLimit) {
        const item = iterator.next();
        if (item.done) { this.done = true; break; }
        const ts = item.value;
        let sameAdj = false;
        for (let i = 1; i < ts.length; i++) if (ts[i][0] === ts[i - 1][0]) { sameAdj = true; break; }
        if (sameAdj) continue;
        attempts++;
        let common = 0;
        while (common < ts.length && common < previousWords.length && ts[common] === previousWords[common]) common++;
        for (let i = common; i < ts.length; i++) {
          const mi = ALL_TOKEN_INDEX.get(ts[i]);
          const parent = i * nt, child = parent + nt;
          for (let k = 0; k < nt; k++) prefixCoords[child+k] = movesTbl[k][prefixCoords[parent+k] * NM + mi];
          nodes++;
        }
        previousWords = ts;
        const end = ts.length * nt;
        let solved = true;
        for (let k = 0; k < nt; k++) if (prefixCoords[end+k] !== 0) { solved = false; break; }
        if (!solved) continue;
        const alg = ts.join(' ');
        if (!humanInsertion(alg) || emitted.has(alg)) continue;
        emitted.add(alg);
        macros.push({ alg, toks: parseTokens(alg), htm: ts.length, mcc: mccOf(alg, ts), rot: 0,
          faces: usedFaces(alg), source: 'computed-trigger', req: 0 });
      }
      this.nodes += nodes; this.attempts += attempts;
      return { macros, nodes, attempts, done: this.done };
    },
  };
}
// ---------- cross enumeration ----------
export function enumerateCrosses(root, maxDepth, cap, faces, diagnostics = null, options = {}) {
  buildCrossTable();
  const h0 = crossDist(root);
  if (h0 === undefined) return [];
  const out = [];
  let depthCap = cap;
  let nodes = 0, lastDepth = 0;
  const allowed = [];
  for (let i = 0; i < 18; i++) if (!faces || faces.has(FACE_TOKENS[i][0])) allowed.push(i);
  const na = allowed.length;
  const c0 = CROSS_COORDS[0], c1 = CROSS_COORDS[1], c2 = CROSS_COORDS[2], c3 = CROSS_COORDS[3];
  const m0 = c0.moves, m1 = c1.moves, m2 = c2.moves, m3 = c3.moves;
  const s0 = c0.indices[root.epos[CROSS_EDGES[0]] * 24 + root.erot[CROSS_EDGES[0]]];
  const s1 = c1.indices[root.epos[CROSS_EDGES[1]] * 24 + root.erot[CROSS_EDGES[1]]];
  const s2 = c2.indices[root.epos[CROSS_EDGES[2]] * 24 + root.erot[CROSS_EDGES[2]]];
  const s3 = c3.indices[root.epos[CROSS_EDGES[3]] * 24 + root.erot[CROSS_EDGES[3]]];
  const movePath = new Uint8Array(Math.max(20, maxDepth + 2));
  const nodeLimit = options.nodeLimit ?? Infinity;
  const deadline = options.deadline ?? Infinity;
  let timedOut = false;
  const dfs = (e0, e1, e2, e3, g, limit, prevGroup) => {
    if (nodes >= nodeLimit || timedOut || out.length >= depthCap) return;
    if ((++nodes & 511) === 0 && performance.now() > deadline) { timedOut = true; return; }
    const h = CROSS_DIST[((e0 * 24 + e1) * 24 + e2) * 24 + e3];
    if (h === 255 || g + h > limit) return;
    if (h === 0 && g > 0) {
      if (g === limit) {
        const toks = new Array(g), mvs = new Array(g);
        for (let j = 0; j < g; j++) { const mi = movePath[j]; toks[j] = FACE_TOKENS[mi]; mvs[j] = FACE_MV[mi]; }
        const candidate = { alg: toks.join(' '), toks: mvs, htm: g };
        out.push(candidate); options.onCandidate?.(candidate);
      }
      return;
    }
    const o0 = e0 * 18, o1 = e1 * 18, o2 = e2 * 18, o3 = e3 * 18;
    for (let ai = 0; ai < na; ai++) {
      const mi = allowed[ai], fg = FACE_GROUP[mi];
      if (fg === prevGroup) continue;
      movePath[g] = mi;
      dfs(m0[o0 + mi], m1[o1 + mi], m2[o2 + mi], m3[o3 + mi], g + 1, limit, fg);
      if (out.length >= depthCap || nodes >= nodeLimit || timedOut) return;
    }
  };
  if (h0 === 0 && !(options.minDepth > 0)) { const candidate = { alg: '', toks: [], htm: 0 }; out.push(candidate); options.onCandidate?.(candidate); }
  for (let limit = Math.max(1, h0, options.minDepth || 0); limit <= maxDepth && out.length < cap && nodes < nodeLimit && !timedOut && performance.now() < deadline; limit++) {
    lastDepth = limit;
    depthCap = out.length + Math.ceil((cap - out.length) / (maxDepth - limit + 1));
    dfs(s0, s1, s2, s3, 0, limit, 255);
  }
  if (diagnostics) diagnostics.push({ mask: 0, nodes, nodeLimit: options.nodeLimit ?? null, found: out.length, lastDepth, stopped: timedOut || performance.now() >= deadline ? 'time' : nodes >= nodeLimit ? 'nodes' : out.length >= cap ? 'candidates' : 'depth' });
  return out;
}

// ---------- joint cross + pair search (the or18-style "xcross" idea) ----------
export function enumerateXCrosses(root, faces, k = 1, perCombo = 4, maxExtra = 4, budget = null, maxDepth = null, diversifyDepth = true, diagnostics = null, options = {}) {
  if (k === 0) return enumerateCrosses(root, maxDepth ?? 12, perCombo, faces, diagnostics, { ...options, nodeLimit: budget ?? Infinity });
  buildCrossTable();
  const out = [];
  const c0 = crossDist(root);
  if (c0 === undefined) return out;
  const combos = [];
  if (k <= 1) for (let s = 0; s < 4; s++) combos.push([s]);
  else if (k === 2) {
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) combos.push([a, b]);
  } else if (k === 3) {
    for (let omitted = 0; omitted < 4; omitted++) combos.push([0, 1, 2, 3].filter(s => s !== omitted));
  } else combos.push([0, 1, 2, 3]);
  const pDists = [0, 1, 2, 3].map((s) => pairCoordTable(s));
  const useTightBounds = !!options.pairPairBounds || k >= 3;
  const useJoint = k >= 2 || (useTightBounds && k === 1 && (maxDepth === null || maxDepth >= 5));
  const joint = useJoint ? [0, 1, 2, 3].map(s => [jointTable(s, 0).dist, jointTable(s, 1).dist]) : null;
  const fCoords = f2lFaceCoords();
  const init12 = new Uint8Array(12);
  initF2lCoords(root, init12, 0);
  const allowed = [];
  for (let i = 0; i < 18; i++) if (!faces || faces.has(FACE_TOKENS[i][0])) allowed.push(i);
  const na = allowed.length;
  const endFrames = options.endFrames ?? 0xffffff;
  const initialFrames = options.initialFrames ?? 0xffffff;
  const advanceFrames = options.advanceFrames || null;
  const continuePastGoal = !!options.continuePastGoal;
  const deadline = options.deadline ?? Infinity;
  for (const combo of combos) {
    if (options.slots && combo.join(',') !== options.slots.join(',')) continue;
    let found = 0, nodes = 0, stoppedByTime = false;
    let depthCap = perCombo;
    const nodeLimit = budget ?? (k >= 3 ? 30000000 : k === 2 ? 1500000 : 160000);
    const nc = combo.length, np = 4 + nc * 2;
    const pieceIdx = [0, 1, 2, 3];
    for (let j = 0; j < nc; j++) pieceIdx.push(4 + combo[j] * 2, 5 + combo[j] * 2);
    const movesTbl = pieceIdx.map(idx => fCoords[idx].moves);
    const slotDists = combo.map(s => pDists[s]);
    const slotJoint0 = joint ? combo.map(s => joint[s][0]) : null;
    const slotJoint1 = joint ? combo.map(s => joint[s][1]) : null;
    const ppChecks = [];
    if (useTightBounds && nc >= 2) {
      for (let a = 0; a < nc; a++) for (let b = a + 1; b < nc; b++) {
        const sA = combo[a], sB = combo[b];
        const first = sA < sB ? a : b, second = sA < sB ? b : a;
        ppChecks.push({ a: 4 + first * 2, b: 4 + second * 2, dist: pairPairTable(sA, sB) });
      }
    }
    let start = c0;
    for (let j = 0; j < nc; j++) {
      const pd = slotDists[j][init12[4 + combo[j] * 2] * 24 + init12[5 + combo[j] * 2]];
      const pv = pd === 255 ? 9 : pd;
      if (pv > start) start = pv;
    }
    const maxLim = maxDepth ?? start + maxExtra;
    const sCoords = new Uint8Array((Math.max(1, maxLim) + 2) * np);
    for (let p = 0; p < np; p++) sCoords[p] = init12[pieceIdx[p]];
    const movePath = new Uint8Array(Math.max(1, maxLim) + 2);
    const requestedMask = combo.reduce((m, s) => m | (1 << s), 0);
    const npp = ppChecks.length;
    const dfs = (g, limit, prevGroup, frameMask) => {
      if (stoppedByTime || found >= depthCap || nodes >= nodeLimit) return;
      nodes++;
      if ((nodes & 2047) === 0 && performance.now() > deadline) { stoppedByTime = true; return; }
      const off = g * np;
      const e0 = sCoords[off], e1 = sCoords[off + 1], e2 = sCoords[off + 2], e3 = sCoords[off + 3];
      let h = CROSS_DIST[((e0 * 24 + e1) * 24 + e2) * 24 + e3];
      if (h === 255) return;
      for (let j = 0; j < nc; j++) {
        const pc = sCoords[off + 4 + j * 2], pe = sCoords[off + 5 + j * 2];
        let pd = slotDists[j][pc * 24 + pe];
        if (pd === 255) pd = 9;
        if (pd > h) h = pd;
        if (slotJoint0) {
          const j0 = slotJoint0[j][((e0 * 24 + e1) * 24 + pc) * 24 + pe];
          if (j0 > h) h = j0;
          const j1 = slotJoint1[j][((e2 * 24 + e3) * 24 + pc) * 24 + pe];
          if (j1 > h) h = j1;
        }
      }
      for (let p = 0; p < npp; p++) {
        const chk = ppChecks[p];
        const pp = chk.dist[((sCoords[off + chk.a] * 24 + sCoords[off + chk.a + 1]) * 24 + sCoords[off + chk.b]) * 24 + sCoords[off + chk.b + 1]];
        if (pp > h) h = pp;
      }
      if (g + h > limit) return;
      if (h === 0) {
        const legal = frameMask & endFrames;
        if (g === limit && legal) {
          const st = C.cloneState(root);
          const toks = new Array(g), mvs = new Array(g);
          for (let j = 0; j < g; j++) {
            const mi = movePath[j];
            C.applyMove(st, FACE_MV[mi]);
            toks[j] = FACE_TOKENS[mi];
            mvs[j] = FACE_MV[mi];
          }
          let mask = 0;
          for (let s = 0; s < 4; s++) if (pairSolved(st, SLOTS[s])) mask |= 1 << s;
          const candidate = { alg: toks.join(' '), toks: mvs, htm: g, mask, requestedMask };
          out.push(candidate);
          options.onCandidate?.(candidate);
          found++;
        }
        if (legal && !continuePastGoal) return;
      }
      if (g >= limit) return;
      const nextOff = off + np;
      for (let ai = 0; ai < na; ai++) {
        const mi = allowed[ai], fg = FACE_GROUP[mi];
        if (fg === prevGroup) continue;
        const nextFrames = advanceFrames ? advanceFrames(frameMask, FACE_TOKENS[mi]) : frameMask;
        if (!nextFrames) continue;
        for (let p = 0; p < np; p++) sCoords[nextOff + p] = movesTbl[p][sCoords[off + p] * 18 + mi];
        movePath[g] = mi;
        dfs(g + 1, limit, fg, nextFrames);
        if (stoppedByTime || found >= depthCap || nodes >= nodeLimit) return;
      }
    };
    let lastDepth = start - 1;
    for (let lim = Math.max(start, options.minDepth ?? 0); lim <= maxLim && found < perCombo && nodes < nodeLimit && !stoppedByTime; lim++) {
      lastDepth = lim;
      depthCap = maxDepth == null || !diversifyDepth ? perCombo : Math.min(perCombo, found + 1);
      dfs(0, lim, 255, initialFrames);
    }
    if (diagnostics) diagnostics.push({ mask: requestedMask, nodes, nodeLimit, found, lastDepth, stopped: stoppedByTime ? 'time' : nodes >= nodeLimit ? 'nodes' : found >= perCombo ? 'candidates' : 'depth' });
  }
  return out;
}
// Fixed-depth counterpart of enumerateXCrosses. Uses the same joint bounds
// and move order so resuming does not trade useful coverage for weaker IDA*.
export function createFacePreSolveCursor(root, opts = {}) {
  buildCrossTable();
  const slots = opts.slots || [], depth = opts.depth ?? 0;
  const nc = slots.length, np = 4 + nc * 2;
  const fCoords = f2lFaceCoords();
  const pieceIdx = [0, 1, 2, 3];
  const cornerSlots=opts.cornerSlots||slots;
  for (let j = 0; j < nc; j++) pieceIdx.push(4 + cornerSlots[j] * 2, 5 + slots[j] * 2);
  const movesTbl = pieceIdx.map(idx => fCoords[idx].moves);
  const slotDists = slots.map((s,i) => pairCoordTable(s,cornerSlots[i]));
  const useTightBounds = !!opts.pairPairBounds || nc >= 3;
  const joint = !opts.cornerSlots && (nc >= 2 || (useTightBounds && nc === 1 && depth >= 5));
  const slotJoint0 = joint ? slots.map(s => jointTable(s, 0).dist) : null;
  const slotJoint1 = joint ? slots.map(s => jointTable(s, 1).dist) : null;
  const ppChecks = [];
  if (useTightBounds && nc >= 2 && !opts.cornerSlots) {
    for (let a = 0; a < nc; a++) for (let b = a + 1; b < nc; b++) {
      const sA = slots[a], sB = slots[b];
      const first = sA < sB ? a : b, second = sA < sB ? b : a;
      ppChecks.push({ a: 4 + first * 2, b: 4 + second * 2, dist: pairPairTable(sA, sB) });
    }
  }
  const npp = ppChecks.length;
  const init12 = new Uint8Array(12);
  initF2lCoords(root, init12, 0);
  const allowed = [];
  for (let i = 0; i < 18; i++) if (!opts.faces || opts.faces.has(FACE_TOKENS[i][0])) allowed.push(i);
  const na = allowed.length;
  const maxS = depth + 2;
  const sCoords = new Uint8Array(maxS * np);
  const sPrev = new Uint8Array(maxS);
  const sNext = new Uint8Array(maxS);
  const sEntered = new Uint8Array(maxS);
  const sMask = new Uint32Array(maxS);
  const sMove = new Uint8Array(maxS);
  for (let p = 0; p < np; p++) sCoords[p] = init12[pieceIdx[p]];
  sPrev[0] = 255;
  sNext[0] = 0;
  sEntered[0] = 0;
  sMask[0] = opts.initialFrames ?? 0xffffff;
  let sp = 1;
  const endFrames = opts.endFrames ?? 0xffffff;
  const advanceFrames = opts.advanceFrames || null;
  const continuePastGoal = !!opts.continuePastGoal;
  // Flatten automaton edges into a zero-Map typed array with O(1) full-mask fast path.
  let edgesFlat = null, fullOut = null;
  if (advanceFrames && typeof opts.edgesFor === 'function') {
    const flat = new Uint32Array(18 * 24);
    const fout = new Uint32Array(18);
    let ok = true;
    for (let mi = 0; mi < 18; mi++) {
      const e = opts.edgesFor(FACE_TOKENS[mi]);
      if (!e || e.length !== 24) { ok = false; break; }
      let u = 0;
      for (let f = 0; f < 24; f++) { flat[mi * 24 + f] = e[f]; u |= e[f]; }
      fout[mi] = u;
    }
    if (ok) { edgesFlat = flat; fullOut = fout; }
  }
  const cursor = { nodes: 0, solutions: 0, done: false,
    step(nodeBudget = 4096, onCandidate, deadline = Infinity, shouldYield = null) {
      let work = 0;
      while (sp > 0 && work < nodeBudget) {
        if (shouldYield?.() || ((work & 127) === 0 && performance.now() >= deadline)) break;
        const g = sp - 1;
        if (!sEntered[g]) {
          sEntered[g] = 1; cursor.nodes++; work++;
          const off = g * np, rem = depth - g;
          const e0 = sCoords[off], e1 = sCoords[off + 1], e2 = sCoords[off + 2], e3 = sCoords[off + 3];
          let h = CROSS_DIST[((e0 * 24 + e1) * 24 + e2) * 24 + e3];
          if (h === 255 || h > rem) { sp--; continue; }
          let pruned = false;
          for (let j = 0; j < nc; j++) {
            const pc = sCoords[off + 4 + j * 2], pe = sCoords[off + 5 + j * 2];
            let pd = slotDists[j][pc * 24 + pe];
            if (pd === 255) pd = 9;
            if (pd > h) { h = pd; if (h > rem) { pruned = true; break; } }
            if (slotJoint0) {
              const j0 = slotJoint0[j][((e0 * 24 + e1) * 24 + pc) * 24 + pe];
              if (j0 > h) { h = j0; if (h > rem) { pruned = true; break; } }
              const j1 = slotJoint1[j][((e2 * 24 + e3) * 24 + pc) * 24 + pe];
              if (j1 > h) { h = j1; if (h > rem) { pruned = true; break; } }
            }
          }
          if (pruned) { sp--; continue; }
          for (let p = 0; p < npp; p++) {
            const chk = ppChecks[p];
            const pp = chk.dist[((sCoords[off + chk.a] * 24 + sCoords[off + chk.a + 1]) * 24 + sCoords[off + chk.b]) * 24 + sCoords[off + chk.b + 1]];
            if (pp > h) { h = pp; if (h > rem) { pruned = true; break; } }
          }
          if (pruned) { sp--; continue; }
          if (h === 0) {
            const legal = sMask[g] & endFrames;
            if (g === depth && legal) {
              const st = C.cloneState(root);
              const movesArr = new Array(depth);
              for (let j = 0; j < depth; j++) {
                const mi = sMove[j];
                C.applyMove(st, FACE_MV[mi]);
                movesArr[j] = FACE_TOKENS[mi];
              }
              cursor.solutions++;
              onCandidate?.({ moves: movesArr, normalizedState: st, htm: depth });
            }
            if (legal && !continuePastGoal) { sp--; continue; }
          }
          if (g >= depth) { sp--; continue; }
        }
        const prevGroup = sPrev[g], curMask = sMask[g], off = g * np, nextOff = off + np;
        let next = sNext[g], advanced = false;
        while (next < na) {
          const mi = allowed[next++], fg = FACE_GROUP[mi];
          if (fg === prevGroup) continue;
          let mask = curMask;
          if (edgesFlat) {
            if (curMask === 0xffffff) mask = fullOut[mi];
            else {
              let out = 0, m = curMask;
              const base = mi * 24;
              while (m) {
                const f = 31 - Math.clz32(m & -m);
                out |= edgesFlat[base + f];
                m &= m - 1;
              }
              mask = out;
            }
          } else if (advanceFrames) {
            mask = advanceFrames(curMask, FACE_TOKENS[mi]);
          }
          if (!mask) continue;
          sNext[g] = next;
          sMove[g] = mi;
          for (let p = 0; p < np; p++) sCoords[nextOff + p] = movesTbl[p][sCoords[off + p] * 18 + mi];
          sPrev[sp] = fg;
          sNext[sp] = 0;
          sEntered[sp] = 0;
          sMask[sp] = mask;
          sp++;
          advanced = true; break;
        }
        if (!advanced) sp--;
      }
      cursor.done = sp === 0;
      return { nodes: work, done: cursor.done };
    },
    get stackDepth() { return sp; },
  };
  return cursor;
}
// ---------- finish: ZBLS + ZBLL ----------
const ZB_LL_STAGES = new Set(['ZBLL', 'OLL', 'PLL', 'COLL', 'OLLCP', '1LLL']);
// Extreme-mode only: score a non-table ZBLS by its complete suffix, so a
// slightly longer/different ZBLS that leads to a short ZBLL or LL skip wins.
// The normal table path is always evaluated first; this only runs in the
// continuous session and only for terminal states whose table suffix is long.
function zblsTotalSearch(st, slot, steps, tables, o) {
  buildCrossTable();
  const patterns = olsPatterns();
  const prefixHtm = htmOf(steps.flatMap(s => s.alg.split(/\s+/).filter(Boolean)));
  const pDists = [0, 1, 2, 3].map(s => pairCoordTable(s));
  const fCoords = f2lFaceCoords();
  const movesTbl = fCoords.map(c => c.moves);
  const allowed = [];
  for (let i = 0; i < 18; i++) if (!o.faces || o.faces.has(FACE_TOKENS[i][0])) allowed.push(i);
  const na = allowed.length;
  const maxDepth = Math.min(14, o.zbMaxDepth ?? 12);
  const budget = o.zbNodeBudget ?? 300000;
  const deadline = performance.now() + (o.zbMs ?? 800);
  const getBest = o.zbBestHtm || (() => Infinity);
  const eoDist = patterns.eoDist, eoMove = patterns.eoMove;
  const sCoords = new Uint8Array((maxDepth + 2) * 12);
  const sEo = new Uint16Array(maxDepth + 2);
  const movePath = new Uint8Array(maxDepth + 2);
  initF2lCoords(st, sCoords, 0);
  sEo[0] = olsEdgeIdx(st);
  const hAt = g => {
    const off = g * 12;
    let h = CROSS_DIST[((sCoords[off] * 24 + sCoords[off + 1]) * 24 + sCoords[off + 2]) * 24 + sCoords[off + 3]];
    if (h === 255) h = 9;
    for (let s = 0; s < 4; s++) {
      let pd = pDists[s][sCoords[off + 4 + s * 2] * 24 + sCoords[off + 5 + s * 2]];
      if (pd === 255) pd = 9;
      if (pd > h) h = pd;
    }
    const eh = eoDist[sEo[g]];
    if (eh > h) h = eh;
    return h;
  };
  let nodes = 0, best = null, timedOut = false;
  const dfs = (g, limit, prevGroup) => {
    if (nodes >= budget || timedOut) return;
    nodes++;
    if ((nodes & 1023) === 0 && performance.now() > deadline) { timedOut = true; return; }
    const limitHtm = o.objective==='mcc' ? (o.maxHtm || Infinity) : Math.min(best?.htm ?? Infinity,getBest());
    if (prefixHtm + g > limitHtm) return;
    const h = hAt(g);
    if (g + h > limit) return;
    if (g > 0 && h === 0) {
      const cur = C.cloneState(st);
      const toks = new Array(g);
      for (let j = 0; j < g; j++) {
        const mi = movePath[j];
        C.applyMove(cur, FACE_MV[mi]);
        toks[j] = FACE_TOKENS[mi];
      }
      if (f2lDone(cur) && eoDone(cur)) {
        const zsteps = steps.concat([{ stage: 'ZBLS', slot: SLOTS[slot].name, caseId: '全场搜索', alg: toks.join(' ') }]);
        const fin = finishLL({ st: cur, steps: zsteps }, tables, o);
        if (fin && (!best || compareResults(fin,best,o.objective)<0)) best = fin;
      }
      return;
    }
    if (g >= limit) return;
    const off = g * 12, nextOff = off + 12, curEoOff = sEo[g] * 18;
    for (let ai = 0; ai < na; ai++) {
      const mi = allowed[ai], fg = FACE_GROUP[mi];
      if (fg === prevGroup) continue;
      for (let k = 0; k < 12; k++) sCoords[nextOff + k] = movesTbl[k][sCoords[off + k] * 18 + mi];
      sEo[g + 1] = eoMove[curEoOff + mi];
      movePath[g] = mi;
      dfs(g + 1, limit, fg);
      if (nodes >= budget || timedOut) return;
    }
  };
  for (let limit = hAt(0); limit <= maxDepth; limit++) {
    if (prefixHtm + limit > (o.objective==='mcc' ? (o.maxHtm||Infinity) : Math.min(best?.htm ?? Infinity,getBest()))) break;
    dfs(0, limit, 255);
    if (nodes >= budget || timedOut) break;
  }
  return { candidate: best, nodes, timedOut };
}
function finish(node, slot, tables, o) {
  if (o.zbTotal && o.zbTop !== false) {
    const base = finish(node, slot, tables, { ...o, zbTotal: false, zbTop: false });
    const stats = o.zbStats;
    if (!stats) return base;
    const wave = o.zbAllowance?.() || o;
    if (stats.searches >= (wave.zbSearchLimit ?? 24) || stats.nodes >= (wave.zbTotalNodeLimit ?? 4800000)) return base;
    const zblsIndex = base ? base.steps.findIndex(s => s.stage === 'ZBLS') : -1;
    const suffix = zblsIndex >= 0 ? base.steps.slice(zblsIndex + 1) : [];
    // A table path that already skips the last layer needs no alternate ZBLS.
    if (base && !suffix.some(s => ZB_LL_STAGES.has(s.stage))) return base;
    const suffixHtm = htmOf(suffix.flatMap(s => s.alg.split(/\s+/).filter(Boolean)));
    if (base && suffixHtm < (o.zbSuffixThreshold ?? 6)) return base;
    const prefixHtm = htmOf(node.steps.flatMap(s => s.alg.split(/\s+/).filter(Boolean)));
    if (base && o.objective!=='mcc' && prefixHtm + 1 > base.htm) return base;
    const upper = o.objective === 'mcc' ? base?.htm ?? Infinity : Math.min(o.control?.bestHtm ?? Infinity,base?.htm ?? Infinity);
    const leadHtm = o.control?.leadHtm ?? Infinity;
    // Do not burn extreme ZBLS search tickets on branches too far behind current best/Top-K to contend.
    if (base && o.objective !== 'mcc' && ((upper < Infinity && base.htm > upper + 4) || (leadHtm < Infinity && base.htm > leadHtm + 8))) return base;
    const key = [C.stateKey(node.st),slot,upper-prefixHtm,o.maxRot-budgetRotOf(node.steps),
      wave.zbNodeBudget ?? o.zbNodeBudget,wave.wave ?? 0].join('|');
    if (o.zbCache?.has(key)) {
      const alg = o.zbCache.get(key);
      if (alg) {
        const st = C.applyAlg(C.cloneState(node.st), alg);
        const fin = finishLL({ st, steps: node.steps.concat([{ stage: 'ZBLS', slot: SLOTS[slot].name, caseId: '全场搜索', alg }]) }, tables, o);
        if (fin && (!base || compareResults(fin,base,o.objective)<0)) {
          if(base)o.onExtraResult?.(base);
          fin.zbTotal=true;
          return fin;
        }
      }
      return base;
    }
    const result = zblsTotalSearch(node.st, slot, node.steps, tables, {
      ...o, zbNodeBudget:Math.min(wave.zbNodeBudget ?? o.zbNodeBudget ?? 300000,(wave.zbTotalNodeLimit ?? 4800000)-stats.nodes),
      zbBestHtm: () => upper,
    });
    stats.searches++;
    stats.nodes += result.nodes;
    const foundZbls = result.candidate?.steps.find(s => s.stage === 'ZBLS')?.alg || null;
    if (o.zbCache) {
      if (o.zbCache.size >= 512) o.zbCache.delete(o.zbCache.keys().next().value);
      o.zbCache.set(key, foundZbls);
    }
    if (result.candidate && (!base || compareResults(result.candidate,base,o.objective)<0)) {
      stats.hits++;
      if(base)o.onExtraResult?.(base);
      result.candidate.zbTotal = true;
      return result.candidate;
    }
    if(result.candidate)o.onExtraResult?.(result.candidate);
    return base;
  }
  if (slot !== 0 && slot !== 1) {
    // Turn the actual cube to bring a back slot to the front; use the original
    // FR/FL algorithms, without constructing mirrored BL/BR formulas.
    let best = null;
    for (const [r, rotation] of [[1, 'y'], [2, 'y2'], [3, "y'"]]) {
      const target = (slot + r) % 4;
      if (target > 1) continue;
      const local = finish({ st: C.reframe(node.st, rotation), steps: [] }, target, tables, o);
      if (!local || !local.steps.length) continue;
      const ending = local.steps.map(s => ({ ...s }));
      ending[0].alg = `${rotation} ${ending[0].alg}`;
      ending[0].slot = SLOTS[slot].name;
      ending[ending.length - 1].alg += ` ${C.invertAlg(rotation)}`;
      const candidate = assess(node.steps.concat(ending), o);
      if (!candidate) continue;
      const check = C.cloneState(node.st);
      for (const step of ending) C.applyAlg(check, step.alg);
      if (!C.isSolved(check)) continue;
      if (!best || candidate.val < best.val) best = candidate;
    }
    return best;
  }
  const zlib = tables.zbls[slot];
  const isHtm = o.objective === 'htm';
  let prefixHtm = 0, prefixRot = 0;
  for (let i = 0; i < node.steps.length; i++) {
    const a = node.steps[i].alg;
    if (!a) continue;
    const ws = a.split(' ');
    for (let j = 0; j < ws.length; j++) {
      const w = ws[j];
      if (!w) continue;
      if (isRot(w)) { if (!node.steps[i].userPrefix) prefixRot++; } else prefixHtm++;
    }
  }
  let prefixMeta = null;
  const getPrefixMeta = () => prefixMeta || (prefixMeta = prefixBoundaryMeta(node.steps, prefixHtm));
  let best = null;
  // Prune only when effHtm > best.htm: since rawHtm >= effHtm and joined.htm <= best.htm,
  // this strictly preserves both the best unjoined execution and any better joined execution.
  for (const pre of U_TOKENS) {
    if (pre && o.faces && !o.faces.has('U')) continue;
    const preLen = pre ? 1 : 0;
    const st1 = C.cloneState(node.st);
    if (pre) applyTokens(st1, [C.MOVES.get(pre)]);
    const cands = [...(zlib.get(zblsKey(st1, slot)) || [])];
    if (o.compute && pairH(st1, slot, pairDistTable(slot)) <= 4) {
      for (const m of genMacros(st1, slot, 15 ^ (1 << slot), o, 12)) {
        if (m.htm <= 4) cands.push({ ...m, caseId: '现场搜索' });
      }
    }
    if (globalThis.__ZBDBG2 && cands) globalThis.__zstats.key++;
    const seen = new Set();
    for (const z of cands.flatMap(m => [m, ...insertionAlternatives(m, o)]).flatMap(m => [m, ...rotationExchangeVariants(m, o)]).flatMap(m => [m, ...ergonomicVariants(m, o)])) {
      if (seen.has(z.alg)) continue;
      seen.add(z.alg);
      if (!allowedMacro(z, o)) continue;
      if (prefixRot + z.rot > o.maxRot) continue;
      const boundNow = best ? best.htm : Infinity;
      const zRawMin = prefixHtm + z.htm + preLen;
      let zExact = false, zMinHtm = zRawMin;
      if ((isHtm && boundNow < Infinity && zRawMin > boundNow) || (o.maxHtm && zRawMin > o.maxHtm)) {
        const pm = getPrefixMeta();
        if (!pre) {
          const zSave = maxBoundarySave(pm.tailSig, boundarySigFirst(z.alg));
          if (zSave <= 1) {
            zExact = true;
            zMinHtm = zRawMin - pm.saved - zSave;
          }
        } else {
          const uSig = U_MOVE_SIG[pre];
          if (maxBoundarySave(pm.tailSig, uSig) === 0 && maxBoundarySave(uSig, boundarySigFirst(z.alg)) === 0) {
            zExact = true;
            zMinHtm = zRawMin - pm.saved;
          }
        }
        if (zExact && isHtm && boundNow < Infinity && zMinHtm > boundNow) continue;
        if (zExact && o.maxHtm && zMinHtm > o.maxHtm) continue;
      }
      let zLastSig = -1;
      const st2 = C.cloneState(st1);
      applyTokens(st2, z.toks);
      if (!f2lDone(st2) || !eoDone(st2)) continue;
      if (globalThis.__ZBDBG2) globalThis.__zstats.f2l++;
      if (C.isSolved(st2)) {
        const steps = node.steps.concat([{ stage: 'ZBLS', slot: SLOTS[slot].name, caseId: z.caseId, alg: (pre ? pre + ' ' : '') + z.alg }]);
        const candidate = assess(steps, o);
        if (candidate && (!best || candidate.val < best.val)) best = candidate;
        continue;
      }
      let bestZbll = null, bestZbllPreference = Infinity;
      for (const pre2 of U_TOKENS) {
        if (pre2 && o.faces && !o.faces.has('U')) continue;
        const pre2Len = pre2 ? 1 : 0;
        const st3 = C.cloneState(st2);
        if (pre2) applyTokens(st3, [C.MOVES.get(pre2)]);
        if (C.isSolved(st3)) {
          const steps = node.steps.concat([
            { stage: 'ZBLS', slot: SLOTS[slot].name, caseId: z.caseId, alg: (pre ? pre + ' ' : '') + z.alg },
            ...(pre2 ? [{ stage: 'AUF', alg: pre2 }] : []),
          ]);
          const candidate = assess(steps, o);
          if (candidate && (!best || candidate.val < best.val)) best = candidate;
          continue;
        }
        const zl = zbllForState(st3, tables);
        if (zl && globalThis.__ZBDBG2) globalThis.__zstats.zbll++;
        if (!zl) continue;
        let selectedPreference = null;
        for (const l of zl) {
          if (selectedPreference !== null && l.preference !== selectedPreference) break;
          const form = completeFormOrOriginal(l, st3);
          if (!allowedMacro(form, o)) continue;
          if (prefixRot + z.rot + form.rot > o.maxRot + 2) continue;
          const curBound = best ? best.htm : Infinity;
          const rawTotal = zRawMin + pre2Len + form.htm;
          let exactBound = false, minTotalHtm = rawTotal;
          if ((isHtm && curBound < Infinity && rawTotal > curBound) || (o.maxHtm && rawTotal > o.maxHtm)) {
            const pm = getPrefixMeta();
            if (!zExact) {
              if (!pre) {
                const zSave = maxBoundarySave(pm.tailSig, boundarySigFirst(z.alg));
                if (zSave <= 1) { zExact = true; zMinHtm = zRawMin - pm.saved - zSave; }
              } else {
                const uSig = U_MOVE_SIG[pre];
                if (maxBoundarySave(pm.tailSig, uSig) === 0 && maxBoundarySave(uSig, boundarySigFirst(z.alg)) === 0) {
                  zExact = true; zMinHtm = zRawMin - pm.saved;
                }
              }
            }
            if (zExact) {
              if (zLastSig < 0) zLastSig = boundarySigLast(z.alg);
              const fFirst = boundarySigFirst(form.alg);
              let lSave = 0, lOk = false;
              if (!pre2) {
                lSave = maxBoundarySave(zLastSig, fFirst);
                lOk = lSave <= 1;
              } else {
                const u2Sig = U_MOVE_SIG[pre2];
                lOk = maxBoundarySave(zLastSig, u2Sig) === 0 && maxBoundarySave(u2Sig, fFirst) === 0;
              }
              if (lOk) {
                const pSave = form.post ? maxBoundarySave(boundarySigLast(form.alg), U_MOVE_SIG[form.post] ?? boundarySigFirst(form.post)) : 0;
                if (pSave <= 1) {
                  exactBound = true;
                  minTotalHtm = zMinHtm + pre2Len + form.htm - lSave - pSave;
                }
              }
            }
          }
          if (exactBound && o.maxHtm && minTotalHtm > o.maxHtm) continue;
          if (selectedPreference !== null && exactBound && isHtm && curBound < Infinity && minTotalHtm > curBound) continue;
          const st4 = C.cloneState(st3);
          applyTokens(st4, form.toks);
          if (!isSolvedUpToRotation(st4)) continue;
          if (exactBound && isHtm && curBound < Infinity && minTotalHtm > curBound) {
            if (prefixRot + z.rot + form.rot <= o.maxRot) {
              selectedPreference = l.preference;
              if (l.preference < bestZbllPreference) bestZbllPreference = l.preference;
            }
            continue;
          }
          const zAlg = pre ? `${pre} ${z.alg}` : z.alg;
          const lAlg = [pre2, form.alg].filter(Boolean).join(' ');
          const steps = node.steps.concat([
            { stage: 'ZBLS', slot: SLOTS[slot].name, caseId: z.caseId, alg: zAlg },
            { stage: 'ZBLL', caseId: l.caseId, ...zbllClass(l.caseId), selection: zbllSelection(l), alg: lAlg },
          ], form.post ? [{ stage: 'AUF', alg: form.post }] : []);
          const candidate = assess(steps, o, isHtm && best ? best.htm : Infinity);
          if (candidate) {
            selectedPreference = l.preference;
            if (!candidate.skippedMcc && (l.preference < bestZbllPreference || (l.preference === bestZbllPreference && (!bestZbll || candidate.val < bestZbll.val)))) {
              bestZbllPreference = l.preference;
              bestZbll = candidate;
            }
          }
        }
      }
      if (bestZbll && (!best || bestZbll.val < best.val)) best = bestZbll;
    }
  }
  return best || computeZbls(node, slot, tables, o);
}

// Fallback for an uncovered sheet case: insert the last pair without
// disturbing the other slots, then orient the top edges while preserving F2L.
// The concatenated sequence is still a ZBLS step and is verified before use.
function computeZbls(node, slot, tables, o) {
  const mask = 15 ^ (1 << slot);
  const candidates = lookupMacros(node.st, slot, tables, o)
    .concat(genMacros(node.st, slot, mask, o, 6).filter(m => allowedMacro(m, o)))
    .sort((a, b) => a.htm - b.htm).slice(0, 24);
  const orientationAlgs = ["F R U R' U' F'", "F U R U' R' F'"];
  let best = null;
  for (const candidate of candidates) {
    const first = applyTokens(C.cloneState(node.st), candidate.toks);
    if (!f2lDone(first)) continue;
    const queue = [{ st: first, alg: candidate.alg, depth: 0 }], seen = new Set();
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i], k = C.stateKey(cur.st);
      if (seen.has(k)) continue;
      seen.add(k);
      if (eoDone(cur.st)) {
        const steps = node.steps.concat([{ stage: 'ZBLS', slot: SLOTS[slot].name, caseId: '计算', alg: cur.alg }]);
        const result = finishLL({ st: cur.st, steps }, tables, o);
        if (result && (!best || result.val < best.val)) best = result;
        continue;
      }
      if (cur.depth === 2) continue;
      for (const pre of U_TOKENS) for (const orient of orientationAlgs) {
        const alg = [pre, orient].filter(Boolean).join(' ');
        const toks = alg.split(' ');
        if (o.faces && toks.some(t => !o.faces.has(t[0]))) continue;
        const next = C.applyAlg(C.cloneState(cur.st), alg);
        if (f2lDone(next)) queue.push({ st: next, alg: `${cur.alg} ${alg}`.trim(), depth: cur.depth + 1 });
      }
    }
  }
  return best;
}

// ---------- move cancellation ----------
const POW_OF = (t) => {
  const last = t.charCodeAt(t.length - 1);
  return last === 39 ? 3 : last === 50 ? 2 : 1;
};
const POW_SUFFIX = ['', '', '2', "'"];
export function cleanAlg(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!t) continue;
    const fCode = t.charCodeAt(0);
    const len = out.length;
    if (len && out[len - 1].charCodeAt(0) === fCode) {
      const p = (POW_OF(out[len - 1]) + POW_OF(t)) % 4;
      out.pop();
      if (p) out.push(t[0] + POW_SUFFIX[p]);
    } else out.push(t);
  }
  return out;
}
function cleanAlgStr(alg) {
  if (!alg) return [];
  const raw = alg.split(' ');
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i];
    if (!t) continue;
    const fCode = t.charCodeAt(0);
    const len = out.length;
    if (len && out[len - 1].charCodeAt(0) === fCode) {
      const p = (POW_OF(out[len - 1]) + POW_OF(t)) % 4;
      out.pop();
      if (p) out.push(t[0] + POW_SUFFIX[p]);
    } else out.push(t);
  }
  return out;
}
export function cleanSteps(steps) {
  const keptSteps = [], keptToks = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const toks = cleanAlgStr(s.alg);
    if (toks.length || s.stage === 'PseudoCross' || isPseudoPreSolve(s.stage)) {
      keptSteps.push(s);
      keptToks.push(toks);
    }
  }
  for (let i = 0; i + 1 < keptToks.length; i++) {
    const left = keptToks[i], right = keptToks[i + 1];
    if (!left.length || !right.length) continue;
    const lt = left[left.length - 1], rt = right[0];
    if (!isRot(lt) || lt.charCodeAt(0) !== rt.charCodeAt(0)) continue;
    left.pop(); right.shift();
    const p = (POW_OF(lt) + POW_OF(rt)) % 4;
    if (p) right.unshift(lt[0] + POW_SUFFIX[p]);
  }
  const result = [];
  for (let i = 0; i < keptSteps.length; i++) {
    const step = keptSteps[i], tokens = keptToks[i];
    if (!tokens.length && step.stage !== 'PseudoCross' && !isPseudoPreSolve(step.stage)) continue;
    let rots = 0;
    for (let j = 0; j < tokens.length; j++) if (isRot(tokens[j])) rots++;
    // A closing regrip can be shown as its own step after the completed stage.
    // This retains ergonomic y ... y' variants without hiding either rotation.
    if (!step.userPrefix && rots === 2 && isRot(tokens[tokens.length - 1])) {
      const rotation = tokens.pop();
      result.push({ ...step, alg: tokens.join(' ') });
      result.push({ stage: '转体', alg: rotation });
    } else {
      const alg = tokens.join(' ');
      result.push(alg === step.alg ? step : { ...step, alg });
    }
  }
  return result;
}

export function humanPenalty(steps) {
  let cost = 0, lastSlot = null;
  for (const step of steps) {
    if (step.stage === '转体') { cost += 0.3 * rotCount(step.alg.split(/\s+/).filter(Boolean)); continue; }
    if (!step.stage.endsWith('Cross') && step.stage !== 'F2L' && step.stage !== 'ZBLS') continue;
    if (step.stage === 'F2L' || step.stage === 'ZBLS') {
      const slot = SLOTS.findIndex(s => s.name === step.slot);
      if (slot >= 0 && lastSlot != null && (slot + 2) % 4 === lastSlot) cost += 1;
      if (slot >= 0) lastSlot = slot;
    }
    if (step.stage === 'F2L' && step.newPairs > 1) cost -= (step.newPairs - 1) * 1.0;
    const tokens = step.alg.split(/\s+/).filter(Boolean);
    for(let i=0;i+2<tokens.length;i++) if(tokens[i]==='L'&&/^F(?:'|2)?$/.test(tokens[i+1])&&tokens[i+2]==="L'") cost+=4;
    const pureSideUp = tokens.length > 0 && tokens.every(t => 'UuFfBb'.includes(t[0]));
    let side = 0, up = false;
    const flush = () => { if (up && side >= (pureSideUp ? 1 : 2)) cost += side * 4; side = 0; up = false; };
    for (const t of tokens) {
      if ('UuFfBb'.includes(t[0])) { if ('FfBb'.includes(t[0])) side++; else up = true; }
      else flush();
      if ('MES'.includes(t[0])) cost += 3;
      else if ('BD'.includes(t[0])) cost += 0.35;
      else if (isRot(t)) cost += t[1] === '2' ? 0.9 : 0.3;
    }
    flush();
  }
  return cost;
}

// Objective-aware score. 'htm' and 'mcc' are strict lexicographic orders
// (penalty is only a tie-breaker); 'ergo' keeps the legacy weighted score.
function scoreOf(o, htm, mcc, penalty = 0) {
  const objective = o.objective || 'ergo';
  if (objective === 'mcc') return mcc * 1e6 + htm * 1e3 + penalty;
  if (objective === 'htm') return htm * 1e6 + mcc * 1e3 + penalty;
  return (1 - (o.wMcc || 0)) * htm + (o.wMcc || 0) * mcc + penalty;
}

export function scoreExecution(steps, o) {
  let alg = '', htm = 0, rot = 0, budgetRot = 0;
  const toks = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i], a = s.alg;
    if (!a) continue;
    if (alg) alg += ' ' + a; else alg = a;
    const ws = a.split(' ');
    let sRot = 0;
    for (let j = 0; j < ws.length; j++) {
      const t = ws[j];
      if (!t) continue;
      toks.push(t);
      if (isRot(t)) { rot++; sRot++; if (!s.userPrefix) budgetRot++; }
      else {
        htm++;
        if (!s.userPrefix && o.faces && !o.faces.has(t[0])) return null;
      }
    }
    if (!s.userPrefix && sRot > 1 && stageRotationLimited(s)) return null;
  }
  if (budgetRot > o.maxRot || (o.maxHtm && htm > o.maxHtm)) return null;
  const mcc = toks.length ? mccOf(alg, toks) : 0;
  const penalty = o.ergo ? humanPenalty(steps) : 0;
  const val = scoreOf(o, htm, mcc, penalty);
  return { steps, htm, rot, mcc, penalty, val, score: val };
}

// Re-score a mirrored left insertion independently of ordinary beam slots.
// Earlier F2L stages keep their original checkpoints; the LL is looked up
// from the changed physical position, since the U-layer permutation can differ.
export function* refineLeftTails(root, result, tables, o) {
  const original=result.steps, first=original[0]?.stage.endsWith('Cross') ? 1 : 0;
  if (!root || root.alg !== (first ? original[0].alg : '') || original.some(s=>s.logicalAlg!==undefined)) return;
  let before=root.state;
  for(let i=first;i<original.length;i++) {
    const step=original[i];
    if(!['F2L','ZBLS'].includes(step.stage))break;
    if(/L' U L(?: [xyz](?:2|')?)*$/.test(step.alg)) {
      const variants=insertionAlternatives(step,o).filter(m=>m.alg.includes("L F' L' F"));
      for(const variant of variants) {
        const next=applyTokens(C.cloneState(before),variant.toks);
        const prefix=original.slice(0,i).concat({...step,alg:variant.alg,source:'recognized-variant'});
        const oldMask=SLOTS.reduce((m,s,j)=>m|(pairSolved(before,s)?1<<j:0),0);
        if(!maskOk(next,oldMask))continue;
        let j=i+1;
        while(j<original.length && original[j].stage==='F2L'){
          C.applyAlg(next,original[j].alg);prefix.push(original[j++]);
        }
        const missing=[0,1,2,3].filter(s=>!pairSolved(next,SLOTS[s]));
        const node={st:next,steps:prefix};
        let candidate=null;
        if(o.target==='f2l'&&!missing.length)candidate=assess(prefix,o);
        else if(o.target==='full' && !missing.length)candidate=o.mode==='cfop'?finishCFOP(node,tables,o):finishLL(node,tables,o);
        else if(o.target==='full' && o.mode==='zb' && missing.length===1)candidate=finish(node,missing[0],tables,o);
        if(candidate)yield candidate;
      }
    }
    before=C.applyAlg(C.cloneState(before),step.alg);
  }
}

export function boundaryExecution(steps, options) {
  const joined = joinStageTurns(steps);
  return joined && scoreExecution(joined, options);
}

// Regripping a front/back insertion can improve the full hand sequence even
// if the insertion alone scores worse. A closing yaw commutes with a U turn.
export function* regrippedFinishes(result, options) {
  if (options.maxRot < 2) return;
  const steps = logicalSteps(result.steps);
  for (let i=0; i<steps.length; i++) {
    const step=steps[i];
    if (step.stage!=='F2L' && step.stage!=='ZBLS') continue;
    for (const variant of ergonomicVariants(step,{...options,ergo:true})) {
      const path=steps.slice();
      path[i]={...step,alg:variant.alg};
      const plain=scoreExecution(cleanSteps(path),options);
      if (plain && compareResults(plain,result,options.objective)<0) yield plain;
      const last=variant.alg.split(' ').at(-1), next=steps[i+1];
      const upper=next?.alg.match(/^(U(?:2|')?)(?: |$)/)?.[1];
      if (!upper || !/^y(?:2|')?$/.test(last)) continue;
      path[i]={...step,alg:variant.alg.slice(0,-last.length)+upper+' '+last};
      path[i+1]={...next,alg:next.alg.slice(upper.length).trimStart()};
      const shifted=scoreExecution(cleanSteps(path),options);
      if (shifted && compareResults(shifted,result,options.objective)<0) yield shifted;
    }
  }
}

const EXEC_DP_HELPERS = {
  conjAlg, mccOf, htmOf, cleanSteps, scoreExecution, boundaryExecution,
  stageRotationLimited, isRot, rotCount, llKey,
};

// Unified post-cross execution DP (4-state yaw + verified LL formula variants +
// boundary cancellation + cross-stage flow continuity).
export function yawExecutionVariants(result, options = {}, tables = null) {
  return optimizeExecutionVariants(result, options, EXEC_DP_HELPERS, tables);
}
function assess(steps, o, htmCutoff = Infinity) {
  steps = cleanSteps(steps);
  if (htmCutoff < Infinity && o.objective === 'htm' && !o.collectRecipes) {
    let alg = '', htm = 0, rot = 0, budgetRot = 0;
    const toks = [];
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i], a = s.alg;
      if (!a) continue;
      if (alg) alg += ' ' + a; else alg = a;
      const ws = a.split(' ');
      let sRot = 0;
      for (let j = 0; j < ws.length; j++) {
        const t = ws[j];
        if (!t) continue;
        toks.push(t);
        if (isRot(t)) { rot++; sRot++; if (!s.userPrefix) budgetRot++; }
        else {
          htm++;
          if (!s.userPrefix && o.faces && !o.faces.has(t[0])) return null;
        }
      }
      if (!s.userPrefix && sRot > 1 && stageRotationLimited(s)) return null;
    }
    if (budgetRot > o.maxRot || (o.maxHtm && htm > o.maxHtm)) return null;
    if (htm > htmCutoff) {
      o.recordEnding?.(steps, null);
      return { steps, htm, rot, mcc: Infinity, penalty: 0, val: Infinity, score: Infinity, skippedMcc: true };
    }
    const mcc = toks.length ? mccOf(alg, toks) : 0;
    const penalty = o.ergo ? humanPenalty(steps) : 0;
    const val = scoreOf(o, htm, mcc, penalty);
    const result = { steps, htm, rot, mcc, penalty, val, score: val };
    o.recordEnding?.(steps, result);
    return result;
  }
  const result = scoreExecution(steps, o);
  o.recordEnding?.(steps, result);
  return result;
}

const PLAN_KEYS = new WeakMap();
// Compare the physical path in a color-fixed frame. Free inspection and slot
// names in the displayed grip are notation, not different solution plans.
// Normalize top AUF at boundaries and ignore standalone regrips so moving an
// AUF/regrip between displayed steps cannot fill the candidate list either.
export function solutionPlanKey(scramble, result) {
  const color = result.color || '';
  const steps = result.steps.some(s => s.logicalAlg !== undefined) ? logicalSteps(result.steps) : result.steps;
  const fingerprint = `${color}|${result.inspection || ''}|${steps.map(s => `${s.stage}:${s.alg}${s.insertions?'|'+s.insertions.join('|'):''}`).join('|')}`;
  const cached = PLAN_KEYS.get(result);
  if (cached?.scramble === scramble && cached.fingerprint === fingerprint) return cached.key;
  const st = C.applyAlg(C.solvedState(), scramble);
  if (result.inspection) C.applyAlg(st, result.inspection);
  let physical = [scramble, result.inspection].filter(Boolean).join(' ');
  const stages = [];
  // A held D layer can contain four genuinely different insertion orders.
  // Free changes of grip are still normalized at each physical checkpoint.
  const checkpoints=steps.some(s=>s.opening) ? steps.flatMap(s=>s.opening ? [
    {stage:'D offset',alg:s.opening},
    ...(s.insertions||[s.alg.split(' ').slice(1,-1).join(' ')]).map(alg=>({stage:s.stage,alg})),
    {stage:'D restore',alg:s.correction}
  ] : [s]) : steps;
  for (const step of checkpoints) {
    C.applyAlg(st, step.alg);
    physical = [physical, step.alg].filter(Boolean).join(' ');
    if (htmOf(step.alg.split(/\s+/).filter(Boolean)) === 0) continue;
    const correction = correctCenterOrientation(physical).slice(physical.length).trim();
    let normalized = C.applyAlg(C.cloneState(st), correction);
    if (Object.hasOwn(PLAN_COLOR_ROT, color)) normalized = reframePlanState(normalized, PLAN_COLOR_ROT[color]);
    let state = C.stateKey(normalized);
    if (Object.hasOwn(PLAN_COLOR_ROT, color)) for (const auf of ['U', 'U2', "U'"]) {
      const key = C.stateKey(C.applyAlg(C.cloneState(normalized), auf));
      if (key < state) state = key;
    }
    if (step.stage === 'AUF' && stages.length) stages.at(-1).state = state;
    else stages.push({ stage: step.stage, state });
  }
  const key = JSON.stringify([color, stages]);
  PLAN_KEYS.set(result, { scramble, fingerprint, key });
  return key;
}

// Keep different intermediate states, not just different strings or grips.
export function deduplicateSolutions(scramble, results, limit = Infinity) {
  const bare = result => { const { equivalents, ...plain } = result; return plain; };
  const expanded = results.flatMap(r => [r, ...(r.equivalents || []).map(bare)]);
  const sorted = expanded.sort((a, b) => a.objective || b.objective ? compareResults(a, b) : a.score - b.score || a.htm - b.htm);
  const kept = [], signatures = new Map();
  for (const result of sorted) {
    const signature = solutionPlanKey(scramble, result);
    const representative = signatures.get(signature);
    if (!representative) {
      // Keep the original representative object for callers holding it live.
      result.equivalents = [];
      kept.push(result);
      signatures.set(signature, result);
    } else if (representative.equivalents.length < 2) {
      const execution = r => r.steps.map(s => s.alg).join(' ');
      const alg = execution(result);
      if (alg !== execution(representative) && !representative.equivalents.some(r => execution(r) === alg)) representative.equivalents.push(bare(result));
    }
  }
  return kept.slice(0, limit);
}

// ---------- main ----------
const COLOR_ROT = { U: 'x2', D: '', F: "x'", B: 'x', R: 'z', L: "z'" };
// Exact pre-solve roots are deterministic for a given root/options; cache them
// so switching between fixed and automatic pre-solve modes reuses the same set.
const EXACT_ROOT_CACHE = new Map();
export function solveWithColor(scramble, tables, color, opts = {}) {
  return solveManyWithColor(scramble, tables, color, { ...opts, resultCount: 1 })[0] || null;
}
export function solveManyWithColor(scramble, tables, color, opts = {}) {
  if (opts.engine === 'target-aware') return solveTargetAware(scramble, tables, color, opts).results;
  if (!Object.hasOwn(COLOR_ROT, color)) throw new Error('unknown bottom color: ' + color);
  const rot = COLOR_ROT[color];
  let st = C.applyAlg(C.solvedState(), scramble);
  if (rot) st = C.reframe(st, rot);
  const unique = new Map();
  const accept = res => {
    const alg = res.steps.map(s => s.alg).join(' ');
    const state = C.applyAlg(C.cloneState(st), alg);
    const physical = [scramble, rot, alg, C.invertAlg(rot)].filter(Boolean).join(' ');
    if (opts.target === 'cross') {
      if (!centersSolved(physical) || !crossDone(state) || SLOTS.filter(s => pairSolved(state, s)).length < (opts.xcross || 0)) return;
    } else if (opts.target === 'f2l') {
      if (!centersSolved(physical) || !f2lDone(state)) return;
    } else if (!solvedUpToRotation(physical)) return;
    res.inspection = rot;
    const key = `${rot}|${alg}`;
    if (!unique.has(key) || res.score < unique.get(key).score) {
      unique.set(key, res);
      if (opts.onCandidate) opts.onCandidate(res);
    }
  };
  solveFromState(st, tables, { ...opts, onResult: accept });
  return deduplicateSolutions(scramble, [...unique.values()], Math.max(1, opts.resultCount || 1));
}
export function solve(scramble, tables, opts = {}) {
  return solveFromState(C.applyAlg(C.solvedState(), scramble), tables, opts);
}
export function solveFromState(root, tables, opts = {}) {
  const o = {
    beam: 24, macroPerState: 4, crossCand: 4, crossSlack: 1, zblsPerState: 6,
    maxRot: 99, maxHtm: 0, faces: null, ergo: true, lookahead: 0.35, xcross: 0,
    compute: true, genPerState: 3, wMcc: 0, objective: 'ergo', ...opts,
  };
  if (o.resultCount > 1) o.crossCand = Math.max(o.crossCand, Math.min(60, o.resultCount * 3));
  buildCrossTable();
  for (let s0 = 0; s0 < 4; s0++) pairDistTable(s0);
  // Search the face-turn representation as a proxy; completed roots are
  // transformed and checked against the user's actual move set below.
  let searchFaces = o.faces;
  if (o.faces && o.faces.has('r') && (o.maxRot >= 1 || o.faces.has('F'))) {
    searchFaces = new Set(o.faces);
    searchFaces.add('L');
    if (o.faces.has('F')) searchFaces.add('U');
  }
  const directLimit = Math.max(4, Math.min(6, o.crossCand));
  const chooseDirect = (items, limit) => {
    if (!o.preContinueToDepth || items.length <= limit) return items.slice(0, limit);
    const chosen = items.slice(0, Math.ceil(limit / 2));
    const depths = new Set(chosen.map(r => r.htm));
    for (const candidate of [...items].sort((a, b) => b.htm - a.htm)) {
      if (chosen.length >= limit) break;
      if (!depths.has(candidate.htm)) { chosen.push(candidate); depths.add(candidate.htm); }
    }
    for (const candidate of items) if (chosen.length < limit && !chosen.includes(candidate)) chosen.push(candidate);
    return chosen;
  };
  let roots;
  const directSearch = (k, maxDepth) => o.directWidePrepared?.k === k ? o.directWidePrepared : enumerateWidePreSolve(root, { k, faces: o.faces, maxDepth, maxRot: o.maxRot, nodeLimit: o.preSearchNodes || 150000, maxResults: Math.max(o.crossCand, 12), allFrames: true, searchBeyondCandidates: !!o.preContinueToDepth });
  const exactSearch = o.useExactPreSolve !== false;
  const EXACT_COMBOS = [[], [[0], [1], [2], [3]], [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]];
  const exactRoots = k => {
    if (!exactSearch || k > 2) return [];
    const tokens = ALL_TOKENS.filter(t => !o.faces || o.faces.has(t[0]));
    const maxDepth = o.preMaxDepth > 0 ? o.preMaxDepth : 6 + 3 * k;
    const cacheKey = `${C.stateKey(root)}|${k}|${o.faces ? [...o.faces].sort().join('') : '*'}|${maxDepth}|${o.maxRot}|${o.maxHtm}|${o.objective || 'ergo'}`;
    if (EXACT_ROOT_CACHE.has(cacheKey)) return EXACT_ROOT_CACHE.get(cacheKey).map(r => ({ ...r, toks: r.toks.slice(), marked: undefined, markedMode: undefined, rootPriority: undefined }));
    const out = [];
    const exactDeadline = performance.now() + 1200;
    const combos = EXACT_COMBOS[k];
    for (let ci = 0; ci < combos.length; ci++) {
      const remaining = exactDeadline - performance.now();
      if (remaining <= 40) break;
      const budget = Math.max(60, remaining / (combos.length - ci));
      const res = searchPreSolveCombo(root, {
        k, slots: combos[ci], moves: tokens, maxDepth, maxRot: 0, maxHtm: o.maxHtm,
        objective: o.objective === 'mcc' ? 'mcc' : 'htm', mode: 'htm',
        maxResults: 24, maxCandidates: 300, nodeLimit: 2_000_000, deadlineMs: budget,
        collect: true, stopAtFirstDepth: true,
      });
      for (const c of res.results) {
        const ending = c.ending;
        const alg = [c.moves.join(' '), ending].filter(Boolean).join(' ');
        const toks = [...c.moves, ...(ending ? ending.split(/\s+/).filter(Boolean) : [])].map(t => C.MOVES.get(t));
        out.push({ alg, toks, htm: c.htm, mask: c.mask, crossKind: k, exact: true, provedOptimal: res.diagnostics.provedOptimal });
      }
    }
    if (o.diagnostics) o.diagnostics.push({ kind: 'exact', k, roots: out.length });
    EXACT_ROOT_CACHE.set(cacheKey, out);
    if (EXACT_ROOT_CACHE.size > 48) EXACT_ROOT_CACHE.delete(EXACT_ROOT_CACHE.keys().next().value);
    return out;
  };
  const xcrossRoots = (k, markedMode = o.xcrossMarked) => {
    // selecting XC is a promise: every root must already have cross + n pairs solved
    const maxDepth = o.preMaxDepth > 0 ? o.preMaxDepth : 6 + 3 * k;
    const legacyStats = [];
    const faceStarted = performance.now();
    let selected = o.preSearchOnly ? [] : enumerateXCrosses(root, searchFaces, k, o.preContinueToDepth && !markedMode ? maxDepth + 1 : k >= 3 ? 4 : 12, 0, o.preSolveNodeBudgets?.[k] ?? null, maxDepth, !markedMode, legacyStats);
    if (o.diagnostics && !o.preSearchOnly) o.diagnostics.push({ kind: 'face', k, maxDepth, elapsedMs: Math.round(performance.now() - faceStarted), combos: legacyStats });
    if (o.directWide && k <= 2) {
      const result = directSearch(k, maxDepth);
      selected.push(...result.roots);
      if (o.diagnostics) o.diagnostics.push({ kind: 'wide', k, ...result.diagnostics, maxEvaluation: o.preSearchOnly ? directLimit : null });
    }
    if (k <= 2) {
      const exact = exactRoots(k);
      for (const cr of exact) if (!selected.some(x => x.alg === cr.alg)) selected.push(cr);
    }
    if (k <= 2) for (const cr of selected) {
      const st = applyTokens(C.cloneState(root), cr.toks);
      let mask = 0, bonus = 0;
      for (let s = 0; s < 4; s++) if (pairSolved(st, SLOTS[s])) mask |= 1 << s;
      for (let s = 0; s < 4; s++) if (!(mask & (1 << s)) && pairH(st, s, pairDistTable(s)) <= 3 && hasThreeMovePair(st, s, mask, o.faces, pairDistTable(s))) bonus++;
      const handCost = o.ergo ? Math.min(3, humanPenalty([{ stage: `${'X'.repeat(k)}Cross`, alg: cr.alg }]) * 0.4) : 0;
      const diagonalCost = o.ergo && k === 2 && (cr.mask === 0b0101 || cr.mask === 0b1010) ? 1 : 0;
      cr.rootPriority = cr.htm + handCost + diagonalCost - Math.min(3, bonus * 1.5);
    }
    selected.sort((a, b) => (a.rootPriority ?? a.htm) - (b.rootPriority ?? b.htm) || a.htm - b.htm);
    if (!selected.length) return [];
    const offset = ((o.rootOffset || 0) % selected.length + selected.length) % selected.length;
    const ordered = selected.slice(offset).concat(selected.slice(0, offset));
    const limit = o.preSearchOnly ? directLimit : Math.max(o.crossCand, 6) + 6;
    const chosen = o.preSearchOnly ? chooseDirect(ordered, limit) : ordered.slice(0, limit);
    // Reserve some slots for physically different wide/slice search results;
    // otherwise a short face-only prefix can discard the entire new search.
    if (o.directWide && ordered.some(r => r.directWide || r.exact)) {
      const reserved = ordered.filter(r => r.directWide || r.exact).slice(0, Math.max(1, Math.floor(limit / 3)));
      for (const candidate of reserved) if (!chosen.includes(candidate)) {
        const replace = chosen.findLastIndex(r => !r.directWide && !r.exact);
        if (replace < 0) break;
        chosen[replace] = candidate;
      }
    }
    return chosen.map(cr => ({ ...cr, crossKind: k, markedMode }));
  };
  if (o.xcross > 0) {
    roots = xcrossRoots(o.xcross);
    if (!roots.length) return null;
  } else {
    const crossLimit = o.preMaxDepth > 0 ? o.preMaxDepth : crossDist(root) + o.crossSlack;
    const crossStats = [];
    const faceStarted = performance.now();
    const crosses = o.preSearchOnly ? [] : enumerateCrosses(root, crossLimit, 90, searchFaces, crossStats).map((c) => ({ ...c, mask: 0 }));
    if (o.diagnostics && !o.preSearchOnly) o.diagnostics.push({ kind: 'face', k: 0, maxDepth: crossLimit, elapsedMs: Math.round(performance.now() - faceStarted), combos: crossStats });
    crosses.sort((a, b) => a.htm - b.htm);
    const offset = crosses.length ? ((o.rootOffset || 0) % crosses.length + crosses.length) % crosses.length : 0;
    const rotated = crosses.slice(offset).concat(crosses.slice(0, offset));
    roots = rotated.slice(0, o.crossCand);
    if (o.directWide) {
      const result = directSearch(0, o.preMaxDepth > 0 ? o.preMaxDepth : 8);
      const ordered = [...result.roots].sort((a, b) => a.htm - b.htm);
      roots.push(...(o.preSearchOnly ? chooseDirect(ordered, directLimit) : ordered));
      if (o.diagnostics) o.diagnostics.push({ kind: 'wide', k: 0, ...result.diagnostics, maxEvaluation: o.preSearchOnly ? directLimit : null });
    }
    if (!offset && o.crossCand > 1 && roots.length && crosses.some(c => c.htm > roots[0].htm)) {
      const longer = crosses.find(c => c.htm > roots[0].htm);
      if (!roots.includes(longer)) roots[roots.length - 1] = longer;
    }
    if (o.xcross === -1) {
      for (const k of [1, 2]) {
        roots.push(...xcrossRoots(k));
        if (k === 1) roots.push(...xcrossRoots(1, true));
      }
      if (o.includeDeepPreSolve) for (const k of [3, 4]) roots.push(...xcrossRoots(k));
    }
  }
  // The pre-solve must finish with the target color on D; a trailing x/y/z
  // after the cross is not allowed (a leading inspection rotation is fine).
  const endsWithRotation = cr => {
    const toks = cr.alg.split(/\s+/).filter(Boolean);
    return toks.length > 0 && isRot(toks[toks.length - 1]);
  };
  roots = roots.filter(cr => !endsWithRotation(cr));
  if (o.ergo) roots = roots.flatMap(root => root.directWide ? [root] : [root, ...ergonomicVariants(root, o)]);
  const rootVariantBudget = new Map();
  roots = roots.flatMap(cr => {
    if (cr.directWide) return [cr];
    const kind = cr.crossKind ?? 0;
    const used = rootVariantBudget.get(kind) ?? 0;
    if (!o.faces && used >= 2) return [cr];
    const variants = rotationExchangeVariants(cr, o);
    const limit = o.faces ? variants.length : Math.min(variants.length, 2 - used);
    rootVariantBudget.set(kind, used + limit);
    return [cr, ...variants.slice(0, limit)];
  }).filter(cr =>
    !o.faces || cr.alg.split(/\s+/).filter(Boolean).every(t => isRot(t) || o.faces.has(t[0])));
  // Variants may reintroduce a trailing rotation; enforce the rule again.
  roots = roots.filter(cr => !endsWithRotation(cr));
  let best = null;
  for (const cr of roots) {
    const st0 = applyTokens(C.cloneState(root), cr.toks);
    if (o.xcrossMarked || cr.markedMode) {
      if ((cr.crossKind ?? o.xcross) !== 1) continue;
      cr.marked = findMarkedPair(st0, o.faces, o.maxRot - rotCount(cr.alg.split(/\s+/).filter(Boolean)), tables, o.ergo);
      if (!cr.marked) continue;
    }
    const stage = cr.mask ? `${'X'.repeat(cr.crossKind ?? o.xcross)}Cross` : 'Cross';
    if (cr.directWide) {
      const tokens = cr.alg.split(/\s+/).filter(Boolean), before = [], after = [];
      while (tokens.length && isRot(tokens[0])) before.push({ stage: '转体', alg: tokens.shift() });
      while (tokens.length && isRot(tokens[tokens.length - 1])) after.unshift({ stage: '转体', alg: tokens.pop() });
      cr.rootSteps = before.concat(tokens.length ? [{ stage, alg: tokens.join(' ') }] : [], after);
    }
    const completions = [];
    const res = o.target === 'cross' ? assess(cr.rootSteps || [{ stage, alg: cr.alg }], o) : beamF2L(st0, cr, tables, o.resultCount > 1 ? { ...o, onBeamResult: candidate => completions.push(candidate) } : o);
    if (!res && !completions.length) continue;
    if (!completions.length) completions.push(res);
    for (const res of completions) {
    if (o.target === 'cross') {
      let mask = 0;
      for (let s = 0; s < 4; s++) if (pairSolved(st0, SLOTS[s])) mask |= 1 << s;
      res.planningBonus = 0;
      for (let s = 0; s < 4; s++) if (!(mask & (1 << s))) {
        const dist = pairDistTable(s);
        if (pairH(st0, s, dist) <= 3 && hasThreeMovePair(st0, s, mask, o.faces, dist)) res.planningBonus += 1.5;
      }
    }
    res.steps = cleanSteps(res.steps);
    if (res.steps.some(s => stageRotationLimited(s) && rotCount(s.alg.split(/\s+/).filter(Boolean)) > 1)) continue;
    res.htm = res.steps.reduce((a, x) => a + htmOf(x.alg.split(' ')), 0);
    res.rot = res.steps.reduce((a, x) => a + rotCount(x.alg.split(' ')), 0);
    const allMoves = res.steps.map(s => s.alg).join(' ');
    res.mcc = allMoves ? mccOf(allMoves, allMoves.split(' ')) : 0;
    const penalty = o.ergo ? humanPenalty(res.steps) : 0;
    res.penalty = penalty;
    res.score = +(scoreOf(o, res.htm, res.mcc, penalty) - (res.planningBonus || 0)).toFixed(2);
    res.mode = o.mode === 'cfop' ? 'cfop' : 'zb';
    if (res.mode === 'cfop' && !res.steps.some(s => s.stage === 'PLL' || s.stage === '1LLL') && o.target !== 'f2l' && o.target !== 'cross') res.pllSkip = true;
    res.scramble = opts.scramble || '';
    if (o.onResult) o.onResult(res);
    if (!best || res.score < best.score) best = res;
    }
  }
  return best;
}

// Rewrite a *complete* last-layer formula as "preAUF + body": drop the leading
// and trailing whole-cube rotations, replace the leading one by a U turn, and
// finish with a U AUF.  The result is verified against the real state, so a
// formula that cannot be expressed this way returns null and the original
// (rotation-bearing) formula is used instead.  Cached per state because a table
// macro is reused across search nodes.
// `goalKey` names the achieved goal in the cache; `goalFn` decides whether the
// rewritten formula reached it (solved, oriented, corners solved, ...).
function aufFormFor(macro, st, goalKey, goalFn) {
  if (macro.rot === 0) return null;
  const ts = macro.alg.split(' ').filter(Boolean);
  const rotIdx = ts.map((t, i) => (isRot(t) ? i : -1)).filter(i => i >= 0);
  if (!rotIdx.length) return null;
  const first = rotIdx[0], last = rotIdx[rotIdx.length - 1];
  const before = ts.slice(0, first), inner = ts.slice(first + 1, last), after = ts.slice(last + 1);
  if (!inner.length) return null;
  if (!macro._aufCache) macro._aufCache = new Map();
  const cacheKey = `${goalKey}|${C.stateKey(st)}`;
  if (macro._aufCache.has(cacheKey)) return macro._aufCache.get(cacheKey);
  const leadRot = ts[first];
  const preOrder = leadRot === 'y2' ? ['U2', 'U', "U'"] : leadRot === 'y' ? ['U', 'U2', "U'"] : leadRot === "y'" ? ["U'", 'U2', 'U'] : ['U2', 'U', "U'"];
  let found = null;
  search: for (const pre of preOrder) for (const post of ['', 'U', 'U2', "U'"]) {
    const head = cleanAlg([...before, pre]);
    const tail = cleanAlg([...after, post]);
    const alg = [...head, ...inner].join(' ');
    const full = [...head, ...inner, ...tail].join(' ');
    const toks = parseTokens(full);
    if (!goalFn(applyTokens(C.cloneState(st), toks))) continue;
    const words = full.split(' ');
    found = { alg, post: tail.join(' '), toks, htm: htmOf(words), rot: rotCount(words), faces: usedFaces(full) };
    break search;
  }
  if (macro._aufCache.size >= 256) macro._aufCache.delete(macro._aufCache.keys().next().value);
  macro._aufCache.set(cacheKey, found);
  return found;
}
function completeAufForm(macro, st) { return aufFormFor(macro, st, 'solve', isSolvedUpToRotation); }
function completeFormOrOriginal(macro, st) {
  if (macro.rot === 0 && macro.post === '') return macro;
  return completeAufForm(macro, st) || (macro.post === '' ? macro : { alg: macro.alg, post: '', toks: macro.toks, htm: macro.htm, rot: macro.rot, faces: macro.faces });
}

export function finishCFOP(node, tables, o) {
  if (!tables.cfop) return null;
  const extensions = o.extensions || [];
  const oriented = ollKey(node.st) === '0,0,0,0,0,0,0,0';
  const oll = (oriented ? [null] : (tables.cfop.oll.get(ollKey(node.st)) || []).map(a => ({ ...a, stage: 'OLL' }))).concat(
    ...['coll', 'ollcp'].filter(k => extensions.includes(k)).map(k => (tables.cfop[k].get(cornerLLKey(node.st)) || []).map(a => ({ ...a, stage: k.toUpperCase() })))
  );
  const isHtm = o.objective === 'htm';
  const usePrune = (!o.collectRecipes && isHtm) || !!o.maxHtm;
  let prefixHtm = 0, prefixMeta = null;
  if (usePrune) prefixHtm = htmOf(node.steps.flatMap(s => s.alg.split(/\s+/).filter(Boolean)));
  const getPrefixMeta = () => prefixMeta || (prefixMeta = prefixBoundaryMeta(node.steps, prefixHtm));
  let best = null;
  if (extensions.includes('onelll')) for (const a of tables.cfop.onelll.get(llKey(node.st)) || []) {
    const form = completeFormOrOriginal(a, node.st);
    if (!allowedMacro(form, o)) continue;
    if (usePrune) {
      const bound = best ? best.htm : Infinity;
      const rawHtm = prefixHtm + form.htm;
      if ((isHtm && !o.collectRecipes && rawHtm > bound) || (o.maxHtm && rawHtm > o.maxHtm)) {
        const pm = getPrefixMeta();
        const cSave = maxBoundarySave(pm.tailSig, boundarySigFirst(form.alg));
        const pSave = form.post ? maxBoundarySave(boundarySigLast(form.alg), U_MOVE_SIG[form.post] ?? boundarySigFirst(form.post)) : 0;
        if (cSave <= 1 && pSave <= 1) {
          const effHtm = rawHtm - pm.saved - cSave - pSave;
          if (o.maxHtm && effHtm > o.maxHtm) continue;
          if (!o.collectRecipes && isHtm && effHtm > bound) continue;
        }
      }
    }
    if (!isSolvedUpToRotation(applyTokens(C.cloneState(node.st), form.toks))) continue;
    const steps = node.steps.concat([{ stage: '1LLL', caseId: a.caseId, alg: form.alg }], form.post ? [{ stage: 'AUF', alg: form.post }] : []);
    const candidate = assess(steps, o, isHtm && !o.collectRecipes && best ? best.htm : Infinity);
    if (candidate && !candidate.skippedMcc && (!best || candidate.val < best.val)) best = candidate;
  }
  const ORIENTED = '0,0,0,0,0,0,0,0';
  const cornersHome = st => [0, 1, 2, 3].every(i => { const c = C.cornerAt(st, i); return c === i && st.crot[c] === 0; });
  const stageGoal = (stage, st) => stage === 'OLL' ? ollKey(st) === ORIENTED
    : stage === 'COLL' || stage === 'OLLCP' ? cornersHome(st) && ollKey(st) === ORIENTED
    : isSolvedUpToRotation(st);
  for (const a of oll) {
    if (a && !allowedMacro(a, o)) continue;
    // Prefer the AUF form: whole-cube rotations inside the last layer are slow
    // in the hand even though they cost no HTM.  The original is only used when
    // no verified AUF form exists for this state.
    let variants = a ? [a] : [null];
    if (a) {
      const form = aufFormFor(a, node.st, 'stage', st => stageGoal(a.stage, st));
      if (form && form.alg !== a.alg) variants = [{ ...a, ...form }];
    }
    for (const v of variants) {
      if (v && !allowedMacro(v, o)) continue;
      const vRawHtm = prefixHtm + (v ? v.htm : 0);
      let vExact = false, vMinHtm = vRawHtm;
      if (usePrune && v) {
        const bound = best ? best.htm : Infinity;
        if ((isHtm && !o.collectRecipes && vRawHtm > bound) || (o.maxHtm && vRawHtm > o.maxHtm)) {
          const pm = getPrefixMeta();
          const vSave = maxBoundarySave(pm.tailSig, boundarySigFirst(v.alg));
          const vPostSave = v.post ? maxBoundarySave(boundarySigLast(v.alg), U_MOVE_SIG[v.post] ?? boundarySigFirst(v.post)) : 0;
          if (vSave <= 1 && vPostSave <= 1) {
            vExact = true;
            vMinHtm = vRawHtm - pm.saved - vSave - vPostSave;
            if (o.maxHtm && vMinHtm > o.maxHtm) continue;
            if (!o.collectRecipes && isHtm && vMinHtm > bound) continue;
          }
        }
      }
      const vStage = v ? v.stage : 'OLL';
      const st = v ? applyTokens(C.cloneState(node.st), v.toks) : node.st;
      if (!f2lDone(st) || !stageGoal(vStage, st)) continue;
      const steps = v ? node.steps.concat([{ stage: v.stage, caseId: v.caseId, alg: v.alg }], v.post ? [{ stage: 'AUF', alg: v.post }] : []) : node.steps;
      for (const auf of U_TOKENS) {
        if (auf && o.faces && !o.faces.has('U')) continue;
        if (!C.isSolved(C.applyAlg(C.cloneState(st), auf))) continue;
        const candidate = assess(auf ? steps.concat([{ stage: 'AUF', alg: auf }]) : steps, o);
        if (candidate && (!best || candidate.val < best.val)) best = candidate;
      }
      const pll = tables.cfop.pll.get(llKey(st)) || [];
      let ollTailSig = -1;
      for (const p of pll) {
        if (p && !allowedMacro(p, o)) continue;
        const pform = p ? aufFormFor(p, st, 'solve', isSolvedUpToRotation) : null;
        const pv = pform || (p ? { alg: p.alg, toks: p.toks, post: '', htm: p.htm, rot: p.rot, faces: p.faces } : null);
        if (pv && usePrune) {
          const bound = best ? best.htm : Infinity;
          const rawTotal = vRawHtm + pv.htm;
          if ((isHtm && !o.collectRecipes && rawTotal > bound) || (o.maxHtm && rawTotal > o.maxHtm)) {
            const pm = getPrefixMeta();
            if (!vExact) {
              if (!v) { vExact = true; vMinHtm = prefixHtm - pm.saved; }
              else {
                const vSave = maxBoundarySave(pm.tailSig, boundarySigFirst(v.alg));
                const vPostSave = v.post ? maxBoundarySave(boundarySigLast(v.alg), U_MOVE_SIG[v.post] ?? boundarySigFirst(v.post)) : 0;
                if (vSave <= 1 && vPostSave <= 1) { vExact = true; vMinHtm = vRawHtm - pm.saved - vSave - vPostSave; }
              }
            }
            if (vExact) {
              if (ollTailSig < 0) ollTailSig = v ? (v.post ? (U_MOVE_SIG[v.post] ?? boundarySigLast(v.post)) : boundarySigLast(v.alg)) : pm.tailSig;
              const pllSave = maxBoundarySave(ollTailSig, boundarySigFirst(pv.alg));
              const ppSave = pv.post ? maxBoundarySave(boundarySigLast(pv.alg), U_MOVE_SIG[pv.post] ?? boundarySigFirst(pv.post)) : 0;
              if (pllSave <= 1 && ppSave <= 1) {
                const effTotalHtm = vMinHtm + pv.htm - pllSave - ppSave;
                if (o.maxHtm && effTotalHtm > o.maxHtm) continue;
                if (!o.collectRecipes && isHtm && effTotalHtm > bound) continue;
              }
            }
          }
        }
        if (pv && !isSolvedUpToRotation(applyTokens(C.cloneState(st), pv.toks))) continue;
        const psteps = p ? steps.concat([{ stage: 'PLL', caseId: p.caseId, alg: pv.alg }], pv.post ? [{ stage: 'AUF', alg: pv.post }] : []) : steps;
        const candidate = assess(psteps, o, isHtm && !o.collectRecipes && best ? best.htm : Infinity);
        if (candidate && !candidate.skippedMcc && (!best || candidate.val < best.val)) best = candidate;
      }
    }
  }
  return best;
}

// ---------- computed OLS (last slot inserted while orienting the last layer) ----------
// The VLS table only carries the formulas supplied for the project.  This
// bounded IDA* looks for any other OLS algorithm and can therefore also find
// an insertion that happens to leave the last layer solved (an LL skip).
// The orientation pattern tables below are exact distances for corner twist
// and edge flip by position; they only order and prune the bounded search.
// Every hit still passes f2lDone and is re-solved by finishCFOP/assess, so a
// heuristic mistake cannot add an invalid move sequence to the results.
const OLS_ORIENTED = '0,0,0,0,0,0,0,0';
const OLS_FACE_NORMAL = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] };
const olsMul = (m, v) => [0, 1, 2].map(i => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);
const olsCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const olsDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const olsRefNormal = faces => { for (const f of ['U', 'D', 'F', 'B', 'R', 'L']) if (faces.includes(f)) return OLS_FACE_NORMAL[f]; };
function olsCornerAt(st, pos) {
  const piece = C.cornerAt(st, pos);
  const up = olsRefNormal(C.CORNER_FACES[pos]);
  const sticker = olsMul(C.ROT24[st.crot[piece]], olsRefNormal(C.CORNER_FACES[piece]));
  if (Math.abs(olsDot(sticker, up)) === 1) return 0;
  return olsDot(olsCross(up, sticker), C.CORNER_POS[pos]) > 0 ? 1 : 2;
}
function olsEdgeAt(st, pos) {
  const piece = C.edgeAt(st, pos);
  const ref = olsRefNormal(C.EDGE_FACES[pos]);
  const sticker = olsMul(C.ROT24[st.erot[piece]], olsRefNormal(C.EDGE_FACES[piece]));
  return Math.abs(olsDot(sticker, ref)) === 1 ? 0 : 1;
}
function olsCornerIdx(st) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = v * 3 + olsCornerAt(st, i);
  return v;
}
function olsEdgeIdx(st) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = (v << 1) | olsEdgeAt(st, i);
  return v;
}
let OLS_PATTERNS = null;
function olsPatterns() {
  if (OLS_PATTERNS) return OLS_PATTERNS;
  const cornerAdd = [], cornerSrc = [], edgeAdd = [], edgeSrc = [];
  for (let m = 0; m < 18; m++) {
    const st = C.applyAlg(C.solvedState(), FACE_TOKENS[m]);
    const ca = new Uint8Array(8), ea = new Uint8Array(12), cs = new Uint8Array(8), es = new Uint8Array(12);
    for (let i = 0; i < 8; i++) ca[i] = olsCornerAt(st, i);
    for (let i = 0; i < 12; i++) ea[i] = olsEdgeAt(st, i);
    for (let p = 0; p < 8; p++) cs[st.cpos[p]] = p;
    for (let p = 0; p < 12; p++) es[st.epos[p]] = p;
    cornerAdd.push(ca); cornerSrc.push(cs); edgeAdd.push(ea); edgeSrc.push(es);
  }
  const coMove = new Uint16Array(2187 * 18);
  const coArr = new Uint8Array(8);
  for (let idx = 0; idx < 2187; idx++) {
    let x = idx, sum = 0;
    for (let i = 6; i >= 0; i--) { const r = x % 3; coArr[i] = r; sum += r; x = (x / 3) | 0; }
    coArr[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const src = cornerSrc[m], add = cornerAdd[m];
      let nv = 0;
      for (let i = 0; i < 7; i++) nv = nv * 3 + (coArr[src[i]] + add[i]) % 3;
      coMove[idx * 18 + m] = nv;
    }
  }
  const eoMove = new Uint16Array(2048 * 18);
  const eoArr = new Uint8Array(12);
  for (let idx = 0; idx < 2048; idx++) {
    let parity = 0;
    for (let i = 0; i < 11; i++) { const b = (idx >> (10 - i)) & 1; eoArr[i] = b; parity ^= b; }
    eoArr[11] = parity;
    for (let m = 0; m < 18; m++) {
      const src = edgeSrc[m], add = edgeAdd[m];
      let nv = 0;
      for (let i = 0; i < 11; i++) nv = (nv << 1) | (eoArr[src[i]] ^ add[i]);
      eoMove[idx * 18 + m] = nv;
    }
  }
  const bfsDist = (size, moveTbl) => {
    const dist = new Uint8Array(size).fill(255), queue = new Uint16Array(size);
    dist[0] = 0; queue[0] = 0;
    let head = 0, tail = 1;
    while (head < tail) {
      const u = queue[head++], d = dist[u] + 1, off = u * 18;
      for (let m = 0; m < 18; m++) {
        const v = moveTbl[off + m];
        if (dist[v] === 255) { dist[v] = d; queue[tail++] = v; }
      }
    }
    return dist;
  };
  const coDist = bfsDist(2187, coMove);
  const eoDist = bfsDist(2048, eoMove);
  OLS_PATTERNS = { coDist, eoDist, coMove, eoMove };
  return OLS_PATTERNS;
}
const OLS_CACHE = new Map();
// Returns OLS algorithms that reach "F2L complete and last layer oriented".
// The search stops at the first depth with a hit, so the returned list is the
// shortest set found within the node budget.  Empty means the budget or the
// depth cap was reached without one.
function findOlsAlgorithms(st, slot, o) {
  const faceKey = o.faces ? [...o.faces].sort().join('') : '*';
  const maxDepth = Math.max(1, Math.min(12, o.olsMaxDepth ?? 12));
  const cap = Math.max(1, Math.min(4, o.olsAlgs ?? 2));
  const budget = o.olsNodeBudget ?? 20000, deadline = o.deadline ?? Infinity;
  const cacheKey = `${C.stateKey(st)}|${slot}|${faceKey}|${maxDepth}|${budget}|${cap}`;
  if (OLS_CACHE.has(cacheKey)) return OLS_CACHE.get(cacheKey);
  const stats = o.searchStats || o;
  if ((stats.olsSearches ?? 0) >= (o.olsSearchLimit ?? 24)) return [];
  stats.olsSearches = (stats.olsSearches ?? 0) + 1;
  const allowed = [];
  for (let i = 0; i < 18; i++) if (!o.faces || o.faces.has(FACE_TOKENS[i][0])) allowed.push(i);
  const na = allowed.length;
  buildCrossTable();
  const patterns = olsPatterns();
  const pDists = [0, 1, 2, 3].map(s => pairCoordTable(s));
  const fCoords = f2lFaceCoords();
  const movesTbl = fCoords.map(c => c.moves);
  const coDist = patterns.coDist, eoDist = patterns.eoDist, coMove = patterns.coMove, eoMove = patterns.eoMove;
  const sCoords = new Uint8Array((maxDepth + 2) * 12);
  const sCo = new Uint16Array(maxDepth + 2);
  const sEo = new Uint16Array(maxDepth + 2);
  const movePath = new Uint8Array(maxDepth + 2);
  initF2lCoords(st, sCoords, 0);
  sCo[0] = olsCornerIdx(st);
  sEo[0] = olsEdgeIdx(st);
  const hAt = g => {
    const off = g * 12;
    let h = CROSS_DIST[((sCoords[off] * 24 + sCoords[off + 1]) * 24 + sCoords[off + 2]) * 24 + sCoords[off + 3]];
    if (h === 255) h = 9;
    for (let s = 0; s < 4; s++) {
      let pd = pDists[s][sCoords[off + 4 + s * 2] * 24 + sCoords[off + 5 + s * 2]];
      if (pd === 255) pd = 9;
      if (pd > h) h = pd;
    }
    const ch = coDist[sCo[g]]; if (ch > h) h = ch;
    const eh = eoDist[sEo[g]]; if (eh > h) h = eh;
    return h;
  };
  const out = [];
  let nodes = 0, timedOut = false;
  let foundSkip = false, skipOnly = false;
  const isPllSkip = algMoves => {
    const end = C.cloneState(st);
    for (let j = 0; j < algMoves.length; j++) C.applyMove(end, algMoves[j]);
    if (C.isSolved(end)) return true;
    for (let u = 1; u < U_TOKENS.length; u++) {
      if (C.isSolved(C.applyMove(C.cloneState(end), C.MOVES.get(U_TOKENS[u])))) return true;
    }
    return false;
  };
  const dfs = (g, limit, prevGroup) => {
    if (nodes >= budget || timedOut || foundSkip) return;
    if (!skipOnly && out.length >= cap) return;
    nodes++;
    if ((nodes & 1023) === 0 && performance.now() > deadline) { timedOut = true; return; }
    const h = hAt(g);
    if (g + h > limit) return;
    if (g > 0 && h === 0) {
      const toks = new Array(g), mvs = new Array(g);
      for (let j = 0; j < g; j++) { const mi = movePath[j]; toks[j] = FACE_TOKENS[mi]; mvs[j] = FACE_MV[mi]; }
      const alg = toks.join(' ');
      const skip = isPllSkip(mvs);
      if (skip) {
        foundSkip = true;
        if (!out.includes(alg)) out.unshift(alg);
      } else if (!skipOnly) {
        out.push(alg);
      }
      return;
    }
    if (g >= limit) return;
    const off = g * 12, nextOff = off + 12, curCoOff = sCo[g] * 18, curEoOff = sEo[g] * 18;
    for (let ai = 0; ai < na; ai++) {
      const mi = allowed[ai], fg = FACE_GROUP[mi];
      if (fg === prevGroup) continue;
      for (let k = 0; k < 12; k++) sCoords[nextOff + k] = movesTbl[k][sCoords[off + k] * 18 + mi];
      sCo[g + 1] = coMove[curCoOff + mi];
      sEo[g + 1] = eoMove[curEoOff + mi];
      movePath[g] = mi;
      dfs(g + 1, limit, fg);
      if (foundSkip || (!skipOnly && out.length >= cap) || nodes >= budget || timedOut) return;
    }
  };
  let firstDepth = -1;
  for (let limit = hAt(0); limit <= maxDepth && !out.length && nodes < budget && !timedOut; limit++) {
    dfs(0, limit, 255);
    if (out.length) firstDepth = limit;
  }
  // LL-skip hunter: if normal OLS hit quickly without a PLL skip, probe +1 depth
  // within a tight budget cap specifically for a 0-move PLL-skip OLS!
  if (firstDepth > 0 && !foundSkip && firstDepth + 1 <= maxDepth && nodes < budget * 0.45 && !timedOut) {
    skipOnly = true;
    const skipLimit = Math.min(budget, Math.max(nodes + 4000, Math.floor(budget * 0.75)));
    const savedBudget = budget;
    if (nodes < skipLimit) dfs(0, firstDepth + 1, 255);
    void savedBudget;
  }
  if (stats) stats.olsNodes = (stats.olsNodes ?? 0) + nodes;
  // A deadline-truncated empty result is not cached: a later attempt with a
  // real time slice may still find an algorithm for the same state.
  if (out.length || !timedOut) {
    if (OLS_CACHE.size >= 2048) OLS_CACHE.delete(OLS_CACHE.keys().next().value);
    OLS_CACHE.set(cacheKey, out);
  }
  return out;
}

export function finishVLS(node, tables, o) {
  if (!tables.cfop || !(o.extensions || []).includes('vls')) return null;
  const slot = [0, 1, 2, 3].find(s => !(node.mask & (1 << s)));
  if (slot === undefined) return null;
  let best = null;
  for (const alg of tables.cfop.vls.get(vlsKey(node.st, slot)) || []) {
    if (!allowedMacro(alg, o)) continue;
    const st = applyTokens(C.cloneState(node.st), alg.toks);
    if (!maskOk(st, node.mask) || !f2lDone(st)) continue;
    const steps = node.steps.concat([{ stage: alg.technique.toUpperCase(), slot: SLOTS[slot].name, caseId: alg.caseId, alg: alg.alg, internalRotation: alg.rot > 1 }]);
    const candidate = finishCFOP({ st, steps }, tables, o);
    if (candidate && (!best || candidate.val < best.val)) best = candidate;
  }
  if (o.compute) for (const alg of findOlsAlgorithms(node.st, slot, o)) {
    const st = applyTokens(C.cloneState(node.st), parseTokens(alg));
    if (!f2lDone(st) || ollKey(st) !== OLS_ORIENTED) continue;
    const steps = node.steps.concat([{ stage: 'OLS', slot: SLOTS[slot].name, caseId: '自动', alg }]);
    const candidate = finishCFOP({ st, steps }, tables, o);
    if (candidate && (!best || candidate.val < best.val)) best = candidate;
  }
  return best;
}

// F2L is already complete: solve the last layer directly (ZBLL, or nothing if solved).
// Exported so the offline ZBLS IDA probe can score its own candidates with the
// same ZBLL/LL-skip path; normal solving still calls it internally.
export function finishLL(node, tables, o) {
  let best = null;
  let bestZbll = null, bestZbllPreference = Infinity;
  for (const pre of U_TOKENS) {
    if (pre && o.faces && !o.faces.has('U')) continue;
    const st = C.cloneState(node.st);
    if (pre) applyTokens(st, [C.MOVES.get(pre)]);
    if (C.isSolved(st)) {
      const steps = node.steps.concat(pre ? [{ stage: 'AUF', alg: pre }] : []);
      const candidate = assess(steps, o);
      if (candidate && (!best || candidate.val < best.val)) best = candidate;
      continue;
    }
    if (!eoDone(st)) continue;
    const zl = zbllForState(st, tables);
    if (!zl) continue;
    let selectedPreference = null;
    for (const l of zl) {
      if (selectedPreference !== null && l.preference !== selectedPreference) break;
      const form = completeFormOrOriginal(l, st);
      if (!allowedMacro(form, o)) continue;
      const st2 = C.cloneState(st);
      applyTokens(st2, form.toks);
      if (!isSolvedUpToRotation(st2)) continue;
      const steps = node.steps.concat([{ stage: 'ZBLL', caseId: l.caseId, ...zbllClass(l.caseId), selection: zbllSelection(l), alg: (pre ? pre + ' ' : '') + form.alg }], form.post ? [{ stage: 'AUF', alg: form.post }] : []);
      const candidate = assess(steps, o);
      if (candidate) {
        selectedPreference = l.preference;
        if (l.preference < bestZbllPreference || (l.preference === bestZbllPreference && (!bestZbll || candidate.val < bestZbll.val))) {
          bestZbllPreference = l.preference;
          bestZbll = candidate;
        }
      }
    }
  }
  if (bestZbll && (!best || bestZbll.val < best.val)) best = bestZbll;
  if (!best && !eoDone(node.st)) {
    const orientationAlgs = ["F R U R' U' F'", "F U R U' R' F'"];
    const queue = [{ st: node.st, alg: '', depth: 0 }], seen = new Set();
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i], k = C.stateKey(cur.st);
      if (seen.has(k)) continue;
      seen.add(k);
      if (cur.depth && eoDone(cur.st)) {
        const steps = node.steps.concat([{ stage: 'ZBLS', slot: '已完成', caseId: '控棱', alg: cur.alg }]);
        const result = finishLL({ st: cur.st, steps }, tables, o);
        if (result && (!best || result.val < best.val)) best = result;
        continue;
      }
      if (cur.depth === 2) continue;
      for (const pre of U_TOKENS) for (const orient of orientationAlgs) {
        const alg = [pre, orient].filter(Boolean).join(' ');
        if (o.faces && alg.split(' ').some(t => !o.faces.has(t[0]))) continue;
        const next = C.applyAlg(C.cloneState(cur.st), alg);
        if (f2lDone(next)) queue.push({ st: next, alg: [cur.alg, alg].filter(Boolean).join(' '), depth: cur.depth + 1 });
      }
    }
  }
  return best;
}

// Queue ordering for an EO/OLS finish. A stored suffix is rescored in the
// actual grip. Cold lookups are estimates; every chosen route is solved again.
export function estimateSlotFinish(st,steps,hint,tables,o) {
  const prefix=steps.map(s=>s.alg).join(' ');
  const cost=alg=>o.objective==='mcc'?mccOf(alg,alg.split(' ')):htmOf(alg.split(' '));
  if (hint) return cost([prefix,...hint.map(s=>s.alg)].filter(Boolean).join(' '));
  const headCost=cost(prefix), table=o.mode==='cfop'?tables.cfop?.pll:tables.zbll;
  let tail=Infinity;
  for (const u of U_TOKENS) {
    if (u && o.faces && !o.faces.has('U')) continue;
    const state=u?C.applyAlg(C.cloneState(st),u):st;
    if (C.isSolved(state)) return cost([prefix,u].filter(Boolean).join(' '));
    for (const m of table?.get(llKey(state))||[]) {
      if (allowedMacro(m,o)) tail=Math.min(tail,(u?1:0)+(o.objective==='mcc'?m.mcc:m.htm));
    }
    if (o.mode==='cfop' && Number.isFinite(tail)) break;
  }
  return headCost+tail;
}

function beamF2L(st0, cr, tables, o) {
  const iterator = beamF2LSearch(st0, cr, tables, o);
  let item; do { item = iterator.next(); } while (!item.done);
  return item.value;
}
// Exact entries belong to one execution and one search strategy. CFOP recipes
// describe all legal endings and can be scored again against a different grip.
export function lastLayerProbe(node, slot, tables, o) {
  const prefix = node.steps, cache = o.llCache;
  const scope = [o.mode, o.objective, o.ergo, o.compute, o.maxRot, o.maxHtm, o.zbTotal || false,
    o.zbMaxDepth, o.zbNodeBudget, [...(o.faces || [])].sort().join('') + (o.faces ? '' : '*'),
    (o.extensions || []).join(',')].join('/');
  const state = C.stateKey(node.st);
  const exactKey = JSON.stringify([scope, state, slot, prefix.map(s=>[s.stage,s.slot,!!s.marked,s.alg])]);
  const exact = cache?.get(exactKey);
  if (exact) return { cached: true, kind:'exact', hint:exact.best?.steps.slice(prefix.length), run: () => exact };
  const last = prefix.at(-1)?.alg.trim().split(/\s+/).at(-1);
  const share = cache && !o.maxHtm && !(last && isRot(last)) && !(o.classicTraversal && o.objective==='mcc');
  const suffixKey = share && [scope, state, slot ?? -1, node.rot ?? 0, node.lastSlot ?? -1].join('|');
  const suffixes = share && (cache._suffix ||= new Map());
  const previous = suffixes && suffixes.get(suffixKey);
  const put = (map, key, value) => {
    if (!map) return;
    if (!map.has(key) && map.size >= (o.llCacheCapacity ?? 4096)) map.delete(map.keys().next().value);
    map.set(key, value);
  };
  return { cached: !!previous, kind:previous?.recipes?'suffix':previous?'hint':'cold', hint:previous?.hint, run() {
    let best = null, joined = null;
    const incumbent = previous?.hint ? assess(prefix.concat(previous.hint),o) : null;
    const recipes = new Map();
    // For a back slot finish() also assesses local, rotated subproblems.
    // Only solutions with this caller's actual prefix belong to its table.
    const recordEnding = (steps, result) => {
      if (steps.length < prefix.length || prefix.some((s,i) => s.alg !== steps[i].alg || s.stage !== steps[i].stage)) return;
      if (suffixes && o.mode === 'cfop' && result && !previous) {
        const tail = steps.slice(prefix.length);
        recipes.set(JSON.stringify(tail), tail);
      }
      const joinedSteps = joinStageTurns(steps);
      if (joinedSteps) {
        if (o.objective === 'htm' && joined) {
          let jHtm = 0;
          for (let i = 0; i < joinedSteps.length; i++) {
            const a = joinedSteps[i].alg;
            if (!a) continue;
            const ws = a.split(' ');
            for (let j = 0; j < ws.length; j++) if (ws[j] && !isRot(ws[j])) jHtm++;
          }
          if (jHtm > joined.htm) return;
        }
        const compressed = scoreExecution(joinedSteps, o);
        if (compressed && joinedSteps.some(s => s.caseId === '全场搜索')) compressed.zbTotal = true;
        if (compressed && (!joined || compressed.val < joined.val)) joined = compressed;
      }
    };
    if (previous?.recipes) {
      for (const ending of previous.recipes) {
        const steps = prefix.concat(ending), result = scoreExecution(steps, o);
        if (result && (!best || result.val < best.val)) best = result;
        recordEnding(steps, result);
      }
    } else {
      const hasRecorder = !!(suffixes || o.onExtraResult || o.joinBoundaries);
      const opts = {
        ...o,
        recordEnding: hasRecorder ? recordEnding : undefined,
        joinedBestHtm: hasRecorder ? () => joined?.htm ?? Infinity : undefined,
        collectRecipes: Boolean(suffixes && o.mode === 'cfop' && !previous),
      };
      best = o.mode === 'cfop' ? finishCFOP(node, tables, opts)
        : slot == null || slot < 0 ? finishLL(node, tables, opts) : finish(node, slot, tables, opts);
      // A ZB state hit supplies an incumbent. Preferences, rotation exchange
      // and the full-path MCC still require a fresh choice for a new prefix.
      if (incumbent && (!best || incumbent.val < best.val)) best = incumbent;
      if (!previous && suffixes && !o.zbTotal && (!best || prefix.every((s,i) => s.alg === best.steps[i]?.alg && s.stage === best.steps[i]?.stage))) {
        const hint=best ? best.steps.slice(prefix.length) : null;
        put(suffixes,suffixKey,{hint,...(o.mode==='cfop' && recipes.size?{recipes:[...recipes.values()]}:{})});
      }
    }
    const result = { best, joined, routing:o.classicTraversal && previous ? incumbent : best };
    // A bounded extreme search can earn a new allowance on a later wave.
    if (!o.zbTotal) put(cache, exactKey, result);
    return result;
  } };
}
function* beamF2LSearch(st0, cr, tables, o) {
  const crMcc = mccOf(cr.alg, cr.alg.split(' '));
  const crossStage = cr.mask ? `${'X'.repeat(cr.crossKind ?? o.xcross)}Cross` : 'Cross';
  const startSteps = cr.rootSteps || [{ stage: crossStage, alg: cr.alg }];
  const start = { st: st0, mask: cr.mask || 0, htm: cr.htm, mcc: crMcc, rot: budgetRotOf(startSteps), steps: startSteps };
  for (let s = 0; s < 4; s++) if (pairSolved(start.st, SLOTS[s])) start.mask |= 1 << s;
  if (cr.marked) {
    const mark = cr.marked, before = start.mask;
    const caseId = pairCase(start.st, SLOTS[mark.slot]);
    start.st = C.applyAlg(C.cloneState(start.st), mark.alg);
    for (let s = 0; s < 4; s++) if (pairSolved(start.st, SLOTS[s])) start.mask |= 1 << s;
    start.steps.push({ stage: 'F2L', slot: SLOTS[mark.slot].name, caseId, marked: true, newPairs: SLOTS.filter((_, s) => !(before & (1 << s)) && (start.mask & (1 << s))).length, alg: mark.alg });
    start.htm += htmOf(mark.alg.split(' '));
    start.mcc += mccOf(mark.alg, mark.alg.split(' '));
    start.steps = cleanSteps(start.steps);
    start.rot = budgetRotOf(start.steps);
  }
  const initialSlots = [0, 1, 2, 3].filter(s => start.mask & (1 << s));
  start.lastSlot = cr.marked ? cr.marked.slot : initialSlots.length === 1 ? initialSlots[0] : null;
  const dists = [0, 1, 2, 3].map((s) => pairDistTable(s));
  const eoAware = o.target === 'full' && (o.mode !== 'cfop' || (o.extensions || []).includes('vls'));
  const lookahead = (st, mask) => {
    let h = 0;
    for (let s = 0; s < 4; s++) if (!(mask & (1 << s))) h += pairH(st, s, dists[s]);
    return h;
  };
  // O(1) EO-aware + ready-pair lookahead potential for beam diversity selection.
  const lookaheadPotential = (st, mask) => {
    let h = 0, readyBonus = 0, solved = 0;
    for (let s = 0; s < 4; s++) {
      if (mask & (1 << s)) { solved++; continue; }
      const ph = pairH(st, s, dists[s]);
      h += ph;
      if (ph <= 3) readyBonus += 0.35;
    }
    let eoTerm = 0;
    if (eoAware && solved >= 2) {
      let bad = 0;
      for (let e = 0; e < 4; e++) if (C.edgeOri(st, C.edgeAt(st, e)) !== 0) bad++;
      eoTerm = bad * 0.25;
    }
    return 0.5 * h + eoTerm - readyBonus;
  };
  const ergoPenalty = (mask) => {
    if (!o.ergo) return 0;
    const front = (mask & 1) || (mask & 2);
    const back = (mask & 4) || (mask & 8);
    if (front && !back) return 8;
    if (back && !front) return -3;
    return 0;
  };
  const w = o.wMcc || 0;
  const pc = (m) => ((m & 1) ? 1 : 0) + ((m & 2) ? 1 : 0) + ((m & 4) ? 1 : 0) + ((m & 8) ? 1 : 0);
  const goalPairs = o.target === 'f2l' || o.mode === 'cfop' ? 4 : 3;
  const need = Math.max(0, goalPairs - pc(start.mask));
  o.onSlotPosition?.(start);
  let frontier = [start];
  const ready = [], lastSlotResults = [];
  let best = null;
  const evaluateTerminal = function* (node) {
    if (!o.resumable && performance.now() > (o.deadline ?? Infinity)) return;
    if (node!==start) o.onSlotPosition?.(node);
    if (o.target === 'f2l') {
      if (pc(node.mask) !== 4) return;
      const candidate = assess(node.steps, o);
      if (candidate && o.onBeamResult) o.onBeamResult(candidate);
      if (candidate && (!best || candidate.val < best.val)) best = candidate;
      return;
    }
    if (!o.resumable && o.searchStats && o.searchStats.llEvaluations >= (o.maxLlEvaluations ?? Infinity)) {
      o.searchStats.deferredLlStates = (o.searchStats.deferredLlStates || 0) + 1; return;
    }
    const slot = [0, 1, 2, 3].find(x => !(node.mask & (1 << x)));
    const probe = lastLayerProbe(node, slot, tables, o);
    if (!probe.cached && o.resumable) yield { kind: 'll-request', state: node.st, mask: node.mask, steps: node.steps };
    if (!probe.cached && o.searchStats) o.searchStats.llEvaluations++;
    const llStarted = performance.now(), { best: ordinary, routing, joined } = probe.run();
    if(o.classicTraversal && ordinary && ordinary!==routing)o.onExtraResult?.(ordinary);
    if (joined) o.onExtraResult?.(joined);
    const fin = o.classicTraversal ? routing : o.joinBoundaries && joined && (!ordinary || joined.val < ordinary.val) ? joined : ordinary;
    if (probe.cached) {
      const hit=probe.kind!=='hint';
      if(o.searchStats){
        const field=probe.kind==='exact'?'llExactHits':probe.kind==='suffix'?'llSuffixHits':'llPrefixRescores';
        o.searchStats[field]=(o.searchStats[field]||0)+1;
        if(hit)o.searchStats.llCacheHits=(o.searchStats.llCacheHits||0)+1;
      }
      if (o.resumable) yield { kind: hit?'ll-cache-hit':'ll-prefix-rescore' };
    }
    if (o.searchStats) o.searchStats.llMs = (o.searchStats.llMs || 0) + performance.now() - llStarted;
    if (fin && o.onBeamResult) o.onBeamResult(fin);
    if (fin && (!best || fin.val < best.val)) best = fin;
  };
  for (let depth = 0; depth < need; depth++) {
    if (!o.resumable && performance.now() > (o.deadline ?? Infinity)) break;
    const next = new Map();
    let vlsProbes = 0;
    for (const node of frontier) {
      if (!o.resumable && performance.now() > (o.deadline ?? Infinity)) break;
      if (!o.resumable && o.searchStats && o.searchStats.macroNodes >= (o.maxMacroNodes ?? Infinity)) break;
      if (node!==start) o.onSlotPosition?.(node);
      if (o.resumable) yield { kind: 'macro-request', state: node.st, mask: node.mask, steps: node.steps };
      if (o.searchStats) o.searchStats.macroNodes++;
      if (pc(node.mask) >= goalPairs) { ready.push(node); continue; }
      if (o.mode === 'cfop' && o.target !== 'f2l' && pc(node.mask) === 3 && !node.vlsEvaluated && (o.extensions || []).includes('vls') && (best || vlsProbes < 2)) {
        node.vlsEvaluated = true;
        vlsProbes++;
        if (o.resumable) yield { kind: 'll-request', state: node.st, mask: node.mask };
        if (o.searchStats) o.searchStats.llEvaluations++;
        const vls = finishVLS(node, tables, o);
        if (vls) { lastSlotResults.push(vls); if (o.onBeamResult) o.onBeamResult(vls); if (!best || vls.val < best.val) best = vls; }
      }
      for (let s = 0; s < 4; s++) {
        if (node.mask & (1 << s)) continue;
        const libC = lookupMacros(node.st, s, tables, o).filter((m) => !(node.mask & m.req));
        const genC = o.compute ? genMacros(node.st, s, node.mask, o, o.genPerState).filter((m) => allowedMacro(m, o)) : [];
        const seenAlg = new Set();
        const cands = genC.flatMap(m => [m, ...rotationExchangeVariants(m, o)].map(v => ({ ...v, source: v.alg === m.alg ? m.source : 'recognized-variant' }))).concat(libC).flatMap(m => [m, ...ergonomicVariants(m, o)].map(v => ({ ...v, source: v.alg === m.alg ? m.source : m.source === 'f2l-library' ? m.source : 'recognized-variant' })))
          .map(m => {
            const moves = cleanAlg(m.alg.split(/\s+/).filter(Boolean)), alg = moves.join(' ');
            if (o.searchStats && alg !== m.alg) o.searchStats.normalizedMacros = (o.searchStats.normalizedMacros || 0) + 1;
            return alg === m.alg ? m : { ...m, alg, toks: parseTokens(alg), htm: htmOf(moves), mcc: mccOf(alg, moves), rot: rotCount(moves), faces: usedFaces(alg) };
          })
          .filter(m => allowedMacro(m, o))
          .sort((a, b) => Number(!!b.emptySlot) - Number(!!a.emptySlot)).filter((m) => (seenAlg.has(m.alg) ? false : (seenAlg.add(m.alg), true)))
          .sort((a, b) => o.objective === 'ergo'
            ? (Number(!!b.emptySlot) - Number(!!a.emptySlot)) || ((1 - w) * a.htm + w * a.mcc + (o.ergo ? humanPenalty([{ stage: 'F2L', alg: a.alg }]) : 0)) - ((1 - w) * b.htm + w * b.mcc + (o.ergo ? humanPenalty([{ stage: 'F2L', alg: b.alg }]) : 0))
            : o.objective === 'mcc'
              ? scoreOf(o, a.htm, a.mcc + (a.alg.includes('y2') ? 1.8 : 0)) - scoreOf(o, b.htm, b.mcc + (b.alg.includes('y2') ? 1.8 : 0))
              : scoreOf(o, a.htm, a.mcc) - scoreOf(o, b.htm, b.mcc));
        if (!cands.length) continue;
        let used = 0;
        const countedStates = new Set();
        for (const m of cands.flatMap(base => [base, ...insertionAlternatives(base, o)])) {
          if (!m.insertionVariant && used >= o.macroPerState) break;
          const st2 = C.cloneState(node.st);
          applyTokens(st2, m.toks);
          if (!pairSolved(st2, SLOTS[s])) continue;
          if (!maskOk(st2, node.mask)) continue;
          let mask2 = node.mask;
          for (let t = 0; t < 4; t++) if (pairSolved(st2, SLOTS[t])) mask2 |= 1 << t;
          const newPairs = pc(mask2) - pc(node.mask);
          const nextSteps = cleanSteps(node.steps.concat([{ stage: 'F2L', slot: SLOTS[s].name, caseId: pairCase(node.st, SLOTS[s]), newPairs, emptySlot: !!m.emptySlot, borrowedSlots:m.borrowedSlots, source: m.insertionVariant ? 'recognized-variant' : m.source, alg: m.alg }]));
          const rot = budgetRotOf(nextSteps);
          if (rot > o.maxRot) continue;
          // Equivalent notation must not consume several insertion slots.
          // Keep the execution frame and rotation resource in the identity;
          // cubies alone do not describe centers after wide/slice moves.
          const htm = nextSteps.reduce((n, step) => n + htmOf(step.alg.split(' ')), 0);
          const completeAlg = nextSteps.map(s => s.alg).join(' ');
          const handContext = o.objective === 'mcc' ? completeAlg.split(' ').slice(-2).join(' ') : '';
          const k2 = C.stateKey(st2) + '#' + mask2 + '#' + s + '#' + rot + '#' + centerFrameAfter(completeAlg) + '#' + handContext;
          if (!m.insertionVariant) {
            if (!countedStates.has(k2)) { countedStates.add(k2); used++; }
            else if (o.searchStats) o.searchStats.equivalentMacros = (o.searchStats.equivalentMacros || 0) + 1;
          }
          const mcc = mccOf(completeAlg, completeAlg.split(' '));
          const v = scoreOf(o, htm, mcc, o.ergo ? humanPenalty(nextSteps) : 0);
          const prev = next.get(k2);
          if (!prev || v < prev.v) next.set(k2, { st: st2, mask: mask2, lastSlot: s, htm, mcc, rot, v, steps: nextSteps });
        }
      }
    }
    if (o.targetAwareFeedback) {
      const vlsQueue = [];
      for (const [key, nd] of next) {
        if (pc(nd.mask) >= goalPairs) {
          // Evaluate the actual selected endpoint BEFORE a F2L-only beam can
          // discard it. Full-solve ranking includes the last layer here.
          yield* evaluateTerminal(nd); next.delete(key);
        } else if (o.mode === 'cfop' && o.target !== 'f2l' && pc(nd.mask) === 3 && (o.extensions || []).includes('vls')) {
          vlsQueue.push(nd);
        }
      }
      if (vlsQueue.length) {
        vlsQueue.sort((a, b) => a.v - b.v);
        const cap = best ? vlsQueue.length : Math.min(vlsQueue.length, 2);
        for (let i = 0; i < cap; i++) {
          const nd = vlsQueue[i];
          nd.vlsEvaluated = true;
          if (!o.resumable && o.searchStats && o.searchStats.llEvaluations >= (o.maxLlEvaluations ?? Infinity)) continue;
          if (o.resumable) yield { kind: 'll-request', state: nd.st, mask: nd.mask };
          if (o.searchStats) o.searchStats.llEvaluations++;
          const began = performance.now(), candidate = finishVLS(nd, tables, o);
          if (o.searchStats) o.searchStats.llMs = (o.searchStats.llMs || 0) + performance.now() - began;
          if (candidate && o.onBeamResult) o.onBeamResult(candidate);
          if (candidate && (!best || candidate.val < best.val)) best = candidate;
        }
      }
    }
    if (globalThis.__ZBDEBUG) console.log('  depth', depth, 'frontier', frontier.length, 'next', next.size, 'masks', [...new Set([...next.values()].map(n=>n.mask))].join(','));
    if (!next.size) { frontier = []; break; }
    const score = (nd) => {
      if (o.objective !== 'ergo') return nd.v;
      let sc = nd.v + o.lookahead * lookahead(nd.st, nd.mask) + ergoPenalty(nd.mask);
      if (pc(nd.mask) === 3) {
        const rem = [0, 1, 2, 3].find((x) => !(nd.mask & (1 << x)));
        if (rem !== 0 && rem !== 1) sc += 3; // a y rotation can bring it forward
      }
      return sc;
    };
    const shortlist = [...next.values()].sort((a, b) => score(a) - score(b)).slice(0, o.beam * 2);
    for (const nd of shortlist) {
      nd.markBonus = 0;
      if (o.objective !== 'ergo') continue;
      for (let s = 0; s < 4; s++) {
        if (!(nd.mask & (1 << s)) && pairH(nd.st, s, dists[s]) <= 3 && hasThreeMovePair(nd.st, s, nd.mask, o.faces, dists[s])) nd.markBonus += 1.5;
      }
    }
    const ordered = shortlist.sort((a, b) => (score(a) - a.markBonus) - (score(b) - b.markBonus));
    frontier = ordered.slice(0, o.beam);
    if ((o.target === 'full' || o.target === 'f2l') && (o.objective === 'htm' || o.objective === 'mcc') && o.beam >= 4) {
      // A locally longer insertion may make the next pair/LL much shorter.
      // Reserve a quarter of the existing beam for different slot/cost bands
      // and EO/lookahead-promising states (easy remaining pairs + good top EO),
      // without widening the beam or touching the top 75% deterministic core.
      const cheapest = new Map();
      for (const nd of ordered) cheapest.set(nd.lastSlot, Math.min(cheapest.get(nd.lastSlot) ?? Infinity, nd.htm));
      const band = nd => `${nd.lastSlot}/${Math.min(2, nd.htm - cheapest.get(nd.lastSlot))}`;
      const keep = ordered.slice(0, o.beam - Math.floor(o.beam / 4));
      const selected = new Set(keep), represented = new Set(keep.map(band));
      const isMccObj = o.objective === 'mcc';
      const lookaheadRanked = ordered.filter(nd => !selected.has(nd))
        .map(nd => ({ nd, est: (isMccObj ? nd.mcc : nd.htm) + (isMccObj ? 1.4 : 1) * lookaheadPotential(nd.st, nd.mask) }))
        .sort((a, b) => a.est - b.est || a.nd.v - b.nd.v);
      for (const { nd } of lookaheadRanked) {
        if (keep.length >= o.beam) break;
        if (represented.has(band(nd))) continue;
        represented.add(band(nd)); selected.add(nd); keep.push(nd);
        if (o.searchStats) o.searchStats.diverseFrontierNodes = (o.searchStats.diverseFrontierNodes || 0) + 1;
      }
      for (const { nd } of lookaheadRanked) {
        if (keep.length >= o.beam) break;
        if (!selected.has(nd)) { selected.add(nd); keep.push(nd); }
      }
      frontier = keep;
    }
  }
  if (globalThis.__ZBDEBUG) console.log('  final frontier', frontier.length, 'masks', [...new Set(frontier.map(n=>n.mask))].join(','), 'need', need);
  best = lastSlotResults.reduce((a, b) => !a || b.val < a.val ? b : a, best);
  for (const node of ready.concat(frontier)) {
    yield* evaluateTerminal(node);
  }
  return best;
}

// Continue a generated root without searching for a different pre-solve.
// The caller supplies the state in the displayed ending frame. Thus free
// inspection, actual move letters and the remaining F2L share one frame.
export function continueFromPreSolve(state, cr, tables, opts = {}) {
  const o = { beam: 12, macroPerState: 6, zblsPerState: 6, genPerState: 4,
    maxRot: 4, maxHtm: 0, faces: null, ergo: true, lookahead: 0.35,
    compute: true, wMcc: 0, objective: 'htm', humanF2L: true, targetAwareFeedback: true, mode: 'zb', ...opts };
  if (o.target === 'cross') {
    const steps = cr.rootSteps || [{ stage: `${'X'.repeat(cr.crossKind || 0)}Cross`, alg: cr.alg }];
    if (cr.marked) steps.push({ stage: 'F2L', slot: SLOTS[cr.marked.slot].name, marked: true, alg: cr.marked.alg });
    return assess(steps, o);
  }
  return beamF2L(state, cr, tables, o);
}

export function* continueFromPreSolveBeamCursor(state, cr, tables, opts = {}) {
  if (opts.target === 'cross') return continueFromPreSolve(state, cr, tables, opts);
  const o = { beam: 12, macroPerState: 6, zblsPerState: 6, genPerState: 4,
    maxRot: 4, maxHtm: 0, faces: null, ergo: true, lookahead: 0.35,
    compute: true, wMcc: 0, objective: 'htm', humanF2L: true,
    targetAwareFeedback: true, mode: 'zb', ...opts, resumable: true };
  return yield* beamF2LSearch(state, { ...cr, rootSteps: cr.rootSteps?.map(s => ({ ...s })) }, tables, o);
}

// Continuous mode owns this iterator until its branch is exhausted. Unlike
// beamF2L, a pause never discards the remaining macros or restarts the prefix.
export function* continueFromPreSolveCursor(state, cr, tables, opts = {}) {
  const o = { mode: 'zb', target: 'full', objective: 'htm', faces: null, maxRot: 4,
    maxHtm: 0, ergo: true, humanF2L: true, compute: true, genPerState: 4, ...opts };
  const steps = (cr.rootSteps || [{ stage: `${'X'.repeat(cr.crossKind || 0)}Cross`, alg: cr.alg }]).map(s => ({ ...s }));
  let st = C.cloneState(state), mask = 0;
  for (let s = 0; s < 4; s++) if (pairSolved(st, SLOTS[s])) mask |= 1 << s;
  if (cr.marked) {
    const mark = cr.marked, next = C.applyAlg(C.cloneState(st), mark.alg);
    if (!maskOk(next, mask) || !pairSolved(next, SLOTS[mark.slot])) return;
    steps.push({ stage: 'F2L', slot: SLOTS[mark.slot].name, marked: true,
      caseId: pairCase(st, SLOTS[mark.slot]), alg: mark.alg });
    st = next;
    for (let s = 0; s < 4; s++) if (pairSolved(st, SLOTS[s])) mask |= 1 << s;
  }
  const goal = o.target === 'f2l' || o.mode === 'cfop' ? 4 : 3;
  const count = m => SLOTS.reduce((n, _, s) => n + !!(m & (1 << s)), 0);
  const nodeOf = (st, mask, steps) => {
    steps = cleanSteps(steps);
    const alg = steps.map(s => s.alg).join(' '), ts = alg.split(/\s+/).filter(Boolean);
    return { st, mask, steps, alg, htm: htmOf(ts), rot: budgetRotOf(steps), mcc: mccOf(alg, ts) };
  };
  const labels = new Map();
  const memory = o.memoryControl || o.control;
  let retainedLabels = 0;
  const normalize = m => {
    const ts = cleanAlg(m.alg.split(/\s+/).filter(Boolean)), alg = ts.join(' ');
    return { ...m, alg, toks: parseTokens(alg), htm: htmOf(ts), mcc: mccOf(alg, ts), rot: rotCount(ts), faces: usedFaces(alg) };
  };
  function* visit(node) {
    if (node.rot > o.maxRot || (o.maxHtm > 0 && node.htm > o.maxHtm)) return;
    const bound = o.objective === 'htm' ? o.control?.bestHtm ?? Infinity : Infinity;
    if (node.htm > bound || (count(node.mask) < goal && node.htm + 1 > bound)) return;
    const key = `${C.stateKey(node.st)}|${node.mask}|${node.rot}|${centerFrameAfter(node.alg)}`;
    const previous = labels.get(key);
    if (o.objective === 'htm' && previous && previous.htm < node.htm) {
      yield { kind: 'dominated' }; return;
    }
    if (o.objective === 'htm' && o.sharedBestHtm && o.resultCount === 1 && count(node.mask) < goal) {
      const sKey = `${o.mode}|${C.stateKey(node.st)}|${node.mask}|${o.maxRot - node.rot}|${centerFrameAfter(node.alg)}|${node.steps.at(-1)?.alg}`;
      const globalBest = o.sharedBestHtm.get(sKey);
      if (globalBest !== undefined && globalBest < node.htm) {
        yield { kind: 'dominated' }; return;
      }
      if (globalBest === undefined || node.htm < globalBest) {
        if (o.sharedBestHtm.size >= (o.continuousClosedCapacity ?? 50000)) o.sharedBestHtm.delete(o.sharedBestHtm.keys().next().value);
        o.sharedBestHtm.set(sKey, node.htm);
      }
    }
    if (previous?.algs.has(node.alg) || (o.objective === 'htm' && previous?.htm === node.htm && previous.algs.size >= 3)) {
      yield { kind: 'equivalent' }; return;
    }
    // Reaching the capacity suspends this branch rather than evicting states
    // and silently revisiting them. The session reports the memory stop.
    if (retainedLabels >= (o.continuousLabelCapacity ?? 12000) ||
        (memory?.labelRecords ?? 0) >= (memory?.labelCapacity ?? Infinity)) { yield { kind: 'memory-limit' }; return; }
    if (!previous || node.htm < previous.htm) {
      const released = previous?.algs.size || 0;
      retainedLabels -= released;
      if (memory) memory.labelRecords = (memory.labelRecords || 0) - released;
      labels.set(key, { htm: node.htm, algs: new Set([node.alg]) });
    } else previous.algs.add(node.alg);
    retainedLabels++;
    if (memory) memory.labelRecords = (memory.labelRecords || 0) + 1;
    yield { kind: 'macro-node', labels: labels.size, newState: !previous, state: node.st, mask: node.mask, steps: node.steps };
    if (count(node.mask) >= goal) {
      if (o.target === 'f2l') {
        const candidate = assess(node.steps, o);
        yield { kind: 'terminal', candidate }; return;
      }
      const slot = SLOTS.findIndex((_, s) => !(node.mask & (1 << s)));
      const probe = lastLayerProbe(node, slot < 0 ? undefined : slot, tables, o);
      const { best: candidate, joined } = probe.run();
      if (joined) yield { kind: 'boundary-result', candidate: joined };
      yield { kind: probe.kind==='hint'?'ll-prefix-rescore':probe.cached?'ll-cache-hit':'ll-evaluated', cacheKind:probe.kind, candidate }; return;
    }
    if (o.mode === 'cfop' && count(node.mask) === 3 && (o.extensions || []).includes('vls')) {
      yield { kind: 'll-evaluated', candidate: finishVLS(node, tables, o) };
    }
    const emitted = new Set();
    // All verified library candidates are eventually visited. Later waves
    // deepen only the recognized computed grammar, never arbitrary F2L moves.
    const computedCursors = new Map();
    if (o.compute && o.genPerState > 0) for (let slot = 0; slot < 4; slot++)
      if (!(node.mask & (1 << slot))) computedCursors.set(slot, createComputedMacroCursor(node.st, slot, node.mask,
        { ...o, genMaxDepth: Math.min(o.genMaxDepth ?? 9, bound - node.htm, o.maxHtm > 0 ? o.maxHtm - node.htm : Infinity) }));
    for (let wave = 0; wave === 0 || [...computedCursors.values()].some(c => !c.done); wave++) {
      const perSlot = [];
      for (let slot = 0; slot < 4; slot++) {
        if (node.mask & (1 << slot)) continue;
        const part = computedCursors.get(slot)?.step(256, Math.max(4, o.genPerState));
        const computed = part?.macros || [];
        if (part) yield { kind: 'computed-progress', nodes: part.nodes, attempts: part.attempts };
        const library = wave ? [] : lookupMacros(node.st, slot, tables, o).filter(m => !(node.mask & m.req));
        const unique = new Map();
        for (const base of computed.concat(library)) for (const changed of [base, ...rotationExchangeVariants(base, o)]) {
          for (const macro of [changed, ...ergonomicVariants(changed, o)]) {
            const source = base.source === 'f2l-library' ? base.source : macro.alg === base.alg ? base.source : 'recognized-variant';
            for (const variant of [{ ...macro, source }, ...insertionAlternatives({ ...macro, source }, o)]) {
              const m = normalize({ ...variant, source: variant.insertionVariant ? 'recognized-variant' : source });
              if (allowedMacro(m, o) && !unique.has(m.alg)) unique.set(m.alg, m);
            }
          }
        }
        const list = [...unique.values()].sort((a, b) => scoreOf(o, a.htm, a.mcc) - scoreOf(o, b.htm, b.mcc));
        perSlot.push({ slot, list, cursor: 0 });
        yield { kind: 'macro-list', size: list.length, wave };
      }
      // Interleave slots rather than exhausting one slot's entire library.
      while (perSlot.some(p => p.cursor < p.list.length)) for (const p of perSlot) {
        if (p.cursor >= p.list.length) continue;
        const m = p.list[p.cursor++], signature = `${p.slot}|${m.alg}`;
        if (emitted.has(signature)) continue;
        emitted.add(signature);
        const next = applyTokens(C.cloneState(node.st), m.toks);
        const valid = pairSolved(next, SLOTS[p.slot]) && maskOk(next, node.mask);
        let mask = node.mask;
        for (let s = 0; s < 4; s++) if (pairSolved(next, SLOTS[s])) mask |= 1 << s;
        yield { kind: 'macro-candidate', source: m.source, emptySlot: !!m.emptySlot,
          multiSlot: valid && count(mask) - count(node.mask) > 1 };
        if (!valid) continue;
        const nextSteps = node.steps.concat([{ stage: 'F2L', slot: SLOTS[p.slot].name,
          caseId: pairCase(node.st, SLOTS[p.slot]), newPairs: count(mask) - count(node.mask),
          emptySlot: !!m.emptySlot, borrowedSlots:m.borrowedSlots, source: m.source, alg: m.alg }]);
        yield* visit(nodeOf(next, mask, nextSteps));
      }
    }
  }
  try { yield* visit(nodeOf(st, mask, steps)); }
  finally { if (memory) memory.labelRecords = (memory.labelRecords || 0) - retainedLabels; }
}
