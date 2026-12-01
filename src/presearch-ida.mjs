// Exact pre-solve search for Cross / XCross / XXCross.
//
// The search uses exact distances for two disjoint groups of goal pieces:
//   - cross: 4 cross edges
//   - pair group: 2 corners + 2 edges (one pair for XCross, two pairs for XXCross)
// and runs IDA* in a single color frame with canonical move ordering.  Unlike
// the legacy enumerateWidePreSolve() this never enumerates raw action
// sequences, never starts 24 times, and never uses a redundant move pair.
//
// Distances are built with frame-normalized moves, so wide/slice moves are
// first-class and center orientation is handled by the final free rotation.
import * as C from './cube.mjs';
import { centersAfter } from './centers.mjs';
import { DOWN_FRAMES } from './orientation.mjs';
import { stepPresearchWasm, isPresearchWasmReady } from './wasm-presearch.mjs';
export { isPresearchWasmReady };

const CROSS = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
export const SLOTS = [
  { name: 'FR', c: C.CORNER.DFR, e: C.EDGE.FR },
  { name: 'FL', c: C.CORNER.DLF, e: C.EDGE.FL },
  { name: 'BL', c: C.CORNER.DBL, e: C.EDGE.BL },
  { name: 'BR', c: C.CORNER.DRB, e: C.EDGE.BR },
];

const ALL_TOKENS = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]));
const ALL_MOVES = ALL_TOKENS.map(t => C.MOVES.get(t));
const isPlainFace = t => t.length <= 2 && 'URFDLB'.includes(t[0]);
const faceAxis = t => ('RL'.includes(t[0]) ? 0 : 'UD'.includes(t[0]) ? 1 : 'FB'.includes(t[0]) ? 2 : -1);
const faceOrder = { R: 0, L: 1, U: 0, D: 1, F: 0, B: 1 };

// ---- center frames (token independent) ----
const ORI = [], FRAME = new Map();
{
  const queue = [''];
  for (let i = 0; i < queue.length; i++) {
    const seq = queue[i], key = JSON.stringify(centersAfter(seq));
    if (FRAME.has(key)) continue;
    FRAME.set(key, ORI.length); ORI.push(seq);
    for (const r of ['x', 'x2', "x'", 'y', 'y2', "y'", 'z', 'z2', "z'"]) queue.push([seq, r].filter(Boolean).join(' '));
  }
}
const FRAME0 = FRAME.get(JSON.stringify(centersAfter('')));

// All 45 piece coordinate maps are reused across move sets.
const PIECES = new Map();
function basePiece(kind, home) {
  const key = `${kind}${home}`;
  if (PIECES.has(key)) return PIECES.get(key);
  const positions = kind === 'c' ? 'pc' : 'pe';
  const indices = new Int16Array((kind === 'c' ? 8 : 12) * 24).fill(-1);
  const states = [[home, 0]]; indices[home * 24] = 0;
  for (let i = 0; i < states.length; i++) for (const mv of ALL_MOVES) {
    const [pos, rot] = states[i], np = mv[positions][pos], nr = np === pos ? rot : mv.pr[rot], idx = np * 24 + nr;
    if (indices[idx] === -1) { indices[idx] = states.length; states.push([np, nr]); }
  }
  if (states.length !== 24) throw new Error(`piece ${key}: expected 24 states, got ${states.length}`);
  const apply = (pos, rot, alg) => {
    for (const mv of alg) { const np = mv[positions][pos]; if (np !== pos) rot = mv.pr[rot]; pos = np; }
    return indices[pos * 24 + rot];
  };
  const normalize = new Uint8Array(ORI.length * 24);
  for (let f = 0; f < ORI.length; f++) {
    const inverse = C.invertAlg(ORI[f]).split(/\s+/).filter(Boolean).map(t => C.MOVES.get(t));
    for (let i = 0; i < 24; i++) normalize[f * 24 + i] = apply(states[i][0], states[i][1], inverse);
  }
  const data = { kind, home, indices, apply, normalize, states };
  PIECES.set(key, data);
  return data;
}

function moveSetInfo(tokens) {
  const key = tokens.join(' ');
  if (!MOVE_INFO.has(key)) {
    const moves = tokens.map(t => C.MOVES.get(t));
    const nextFrame = new Uint8Array(ORI.length * tokens.length);
    for (let f = 0; f < ORI.length; f++) for (let i = 0; i < tokens.length; i++) {
      nextFrame[f * tokens.length + i] = FRAME.get(JSON.stringify(centersAfter([ORI[f], tokens[i]].filter(Boolean).join(' '))));
    }
    // Rotation closure of the allowed set, normalized to frame 0. Each entry
    // costs one HTM move; rotations are free.
    const normMap = new Map();
    for (let f = 0; f < ORI.length; f++) for (let i = 0; i < tokens.length; i++) {
      const next = nextFrame[f * tokens.length + i];
      const alg = [ORI[f], tokens[i], C.invertAlg(ORI[next])].filter(Boolean).join(' ');
      const stKey = C.stateKey(C.applyAlg(C.solvedState(), alg));
      if (!normMap.has(stKey)) normMap.set(stKey, alg.split(/\s+/).filter(Boolean).map(t => C.MOVES.get(t)));
    }
    const normMoves = [...normMap.values()];
    const rawMoveCache = new Map();
    const invRawMoveCache = new Map();
    const revFrame = Array.from({ length: ORI.length }, () => []);
    for (let f = 0; f < ORI.length; f++) for (let m = 0; m < tokens.length; m++) {
      revFrame[nextFrame[f * tokens.length + m]].push(f, m);
    }
    const rawMovesFor = piece => {
      const pKey = `${piece.kind}${piece.home}`;
      let tbl = rawMoveCache.get(pKey);
      if (!tbl) {
        const NM = moves.length, posField = piece.kind === 'c' ? 'pc' : 'pe';
        tbl = new Uint8Array(24 * NM);
        const inv = new Uint8Array(24 * NM);
        for (let c = 0; c < 24; c++) {
          const [pos, rot] = piece.states[c];
          for (let m = 0; m < NM; m++) {
            const mv = moves[m], np = mv[posField][pos], nr = np === pos ? rot : mv.pr[rot];
            const nc = piece.indices[np * 24 + nr];
            tbl[c * NM + m] = nc;
            inv[nc * NM + m] = c;
          }
        }
        rawMoveCache.set(pKey, tbl);
        invRawMoveCache.set(pKey, inv);
      }
      return tbl;
    };
    const invRawMovesFor = piece => {
      rawMovesFor(piece);
      return invRawMoveCache.get(`${piece.kind}${piece.home}`);
    };
    const buildSkip = (preserveMoveOrder, isMcc) => {
      const NM = tokens.length;
      const skip = new Uint8Array((NM + 1) * NM);
      for (let p = 0; p < NM; p++) {
        const prev = tokens[p];
        for (let i = 0; i < NM; i++) {
          const tok = tokens[i];
          if (tok[0] === prev[0]) { skip[p * NM + i] = 1; continue; }
          if (!preserveMoveOrder && !isMcc && isPlainFace(tok) && isPlainFace(prev) &&
              faceAxis(tok) === faceAxis(prev) && faceAxis(tok) >= 0 && faceOrder[prev] > faceOrder[tok]) {
            skip[p * NM + i] = 1;
          }
        }
      }
      return skip;
    };
    const skipDefault = buildSkip(false, false);
    const skipMcc = buildSkip(false, true);
    const skipPreserve = buildSkip(true, false);
    const hasWideOrSlice = tokens.some(t => !isPlainFace(t));
    MOVE_INFO.set(key, { tokens, moves, nextFrame, revFrame, normMoves, normKey: [...normMap.keys()].sort().join('|'),
      rawMovesFor, invRawMovesFor, hasWideOrSlice, skipDefault, skipMcc, skipPreserve });
  }
  return MOVE_INFO.get(key);
}
const MOVE_INFO = new Map();

function pieceNormMoves(piece, normMoves) {
  const out = new Uint8Array(24 * normMoves.length);
  for (let i = 0; i < 24; i++) for (let m = 0; m < normMoves.length; m++) {
    out[i * normMoves.length + m] = piece.apply(piece.states[i][0], piece.states[i][1], normMoves[m]);
  }
  return out;
}

function buildTable(pieces, normMoves) {
  const len = pieces.length, size = 24 ** len;
  const dist = new Uint8Array(size).fill(255);
  const todo = new Uint32Array(size);
  const mul = pieces.map((_, i) => 24 ** (len - 1 - i));
  const norm = pieces.map(p => pieceNormMoves(p, normMoves));
  let head = 0, tail = 1; dist[0] = 0; todo[0] = 0;
  while (head < tail) {
    const idx = todo[head++], d = dist[idx] + 1;
    const cs = mul.map((m, i) => Math.floor(idx / m) % 24);
    for (let m = 0; m < normMoves.length; m++) {
      let n = 0;
      for (let i = 0; i < len; i++) n += norm[i][cs[i] * normMoves.length + m] * mul[i];
      if (dist[n] === 255) { dist[n] = d; todo[tail++] = n; }
    }
  }
  return { pieces, dist, mul, size, reach: tail };
}

const TABLE_CACHE = new Map();
const GROUP_CACHE = new Map();
const ORBIT_CACHE = new Map();
function sharedTable(pieces, info) {
  const key = pieces.map(p => `${p.kind}${p.home}`).join(',') + '|' + info.normKey;
  if (!GROUP_CACHE.has(key)) GROUP_CACHE.set(key, buildTable(pieces, info.normMoves));
  return GROUP_CACHE.get(key);
}
// 24-frame orbit-aware 2-piece reverse-BFS PDB (13,824 bytes, ~1.5 ms).
// Eliminates lower-bound collapse on restricted wide/slice move sets (e.g. URFDLBr)
// by respecting exact frame transitions and legal terminal DOWN_FRAMES.
function sharedOrbitPairTable(p0, p1, info, endDown) {
  const key = `${p0.kind}${p0.home},${p1.kind}${p1.home}|${endDown ? 1 : 0}|${info.tokens.join(' ')}`;
  const cached = ORBIT_CACHE.get(key);
  if (cached) return cached;
  const NM = info.tokens.length;
  const inv0 = info.invRawMovesFor(p0), inv1 = info.invRawMovesFor(p1);
  const revFrame = info.revFrame;
  const size = 24 * 576;
  const dist = new Uint8Array(size).fill(255);
  const todo = new Uint16Array(size);
  let head = 0, tail = 0;
  const goalFrames = endDown ? DOWN_FRAMES : Array.from({ length: 24 }, (_, f) => f);
  for (const f of goalFrames) {
    let s0 = -1, s1 = -1;
    const fOff = f * 24;
    for (let c = 0; c < 24; c++) {
      if (p0.normalize[fOff + c] === 0) s0 = c;
      if (p1.normalize[fOff + c] === 0) s1 = c;
    }
    if (s0 >= 0 && s1 >= 0) {
      const idx = (f * 24 + s0) * 24 + s1;
      dist[idx] = 0;
      todo[tail++] = idx;
    }
  }
  while (head < tail) {
    const idx = todo[head++], d = dist[idx] + 1;
    const c1 = idx % 24, tmp = (idx - c1) / 24, c0 = tmp % 24, f2 = (tmp - c0) / 24;
    const rev = revFrame[f2];
    const b0 = c0 * NM, b1 = c1 * NM;
    for (let i = 0; i < rev.length; i += 2) {
      const pf = rev[i], m = rev[i + 1];
      const nidx = (pf * 24 + inv0[b0 + m]) * 24 + inv1[b1 + m];
      if (dist[nidx] === 255) { dist[nidx] = d; todo[tail++] = nidx; }
    }
  }
  const entry = { pieces: [p0, p1], dist };
  ORBIT_CACHE.set(key, entry);
  return entry;
}
const DOWN_FRAME_MASK = DOWN_FRAMES.reduce((m, f) => m | (1 << f), 0);

function buildCoordPlan(t) {
  const pieces = t.cross.pieces.slice();
  const add = p => {
    let idx = pieces.indexOf(p);
    if (idx < 0) { idx = pieces.length; pieces.push(p); }
    return idx;
  };
  const pairSpecs = t.pairs.map(pair => ({
    dist: pair.dist,
    idx: pair.pieces.map(add),
  }));
  const orbitSpecs = (t.orbits || []).map(orb => ({
    dist: orb.dist,
    i0: add(orb.pieces[0]),
    i1: add(orb.pieces[1]),
  }));
  const rawMoves = pieces.map(p => t.info.rawMovesFor(p));
  const norms = pieces.map(p => p.normalize);
  return { pieces, np: pieces.length, rawMoves, norms, crossDist: t.cross.dist, pairSpecs, orbitSpecs };
}

function tablesFor(k, slots, tokens, mixed = false, endDown = false) {
  const key = `${k}|${slots.join(',')}|${tokens.join(' ')}|${mixed}|${endDown}`;
  if (TABLE_CACHE.has(key)) return TABLE_CACHE.get(key);
  const info = moveSetInfo(tokens);
  const crossPieces = CROSS.map(e => basePiece('e', e));
  const cross = sharedTable(crossPieces, info);
  const pairs = [];
  if (k === 1) {
    const sl = SLOTS[slots[0]];
    pairs.push(sharedTable([basePiece('c', sl.c), basePiece('e', sl.e)], info));
  } else if (k >= 2) {
    for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
      const a = SLOTS[slots[i]], b = SLOTS[slots[j]];
      pairs.push(sharedTable([basePiece('c', a.c), basePiece('e', a.e), basePiece('c', b.c), basePiece('e', b.e)], info));
    }
  }
  if (mixed) for (const slot of slots) {
    const pair = SLOTS[slot];
    for (const start of [0, 2]) pairs.push(sharedTable([crossPieces[start], crossPieces[start + 1],
      basePiece('c', pair.c), basePiece('e', pair.e)], info));
  }
  const orbits = [];
  // Orbit-aware 2-piece PDBs prevent lower-bound collapse on restricted wide/slice
  // move sets (where missing outer faces constrain frame parity). When all 6
  // outer faces are already available, the 4-piece cross & pair-pair PDBs dominate.
  if (info.hasWideOrSlice && new Set(tokens.filter(isPlainFace).map(t => t[0])).size < 6) {
    orbits.push(sharedOrbitPairTable(crossPieces[0], crossPieces[1], info, endDown));
    orbits.push(sharedOrbitPairTable(crossPieces[2], crossPieces[3], info, endDown));
    for (const slot of slots) {
      const sl = SLOTS[slot];
      orbits.push(sharedOrbitPairTable(basePiece('c', sl.c), basePiece('e', sl.e), info, endDown));
    }
  }
  const data = { k, slots, info, cross, pair: pairs[0] || null, pairs, orbits };
  data.plan = buildCoordPlan(data);
  TABLE_CACHE.set(key, data);
  return data;
}

function hFromCoords(coords, off, frame, plan, rem = 255) {
  const fOff = frame * 24, norms = plan.norms;
  let h = plan.crossDist[
    ((norms[0][fOff + coords[off]] * 24 + norms[1][fOff + coords[off + 1]]) * 24 +
      norms[2][fOff + coords[off + 2]]) * 24 + norms[3][fOff + coords[off + 3]]
  ];
  if (h > rem) return h;
  const specs = plan.pairSpecs;
  for (let s = 0; s < specs.length; s++) {
    const sp = specs[s], idx = sp.idx;
    let v;
    if (idx.length === 2) {
      v = norms[idx[0]][fOff + coords[off + idx[0]]] * 24 + norms[idx[1]][fOff + coords[off + idx[1]]];
    } else {
      v = ((norms[idx[0]][fOff + coords[off + idx[0]]] * 24 + norms[idx[1]][fOff + coords[off + idx[1]]]) * 24 +
        norms[idx[2]][fOff + coords[off + idx[2]]]) * 24 + norms[idx[3]][fOff + coords[off + idx[3]]];
    }
    const hp = sp.dist[v];
    if (hp > h) { h = hp; if (h > rem) return h; }
  }
  const orbs = plan.orbitSpecs;
  if (orbs.length) {
    const fBase = frame * 576;
    for (let o = 0; o < orbs.length; o++) {
      const ob = orbs[o];
      const ho = ob.dist[fBase + coords[off + ob.i0] * 24 + coords[off + ob.i1]];
      if (ho > h) { h = ho; if (h > rem) return h; }
    }
  }
  return h;
}

function coordOf(piece, st) {
  const pos = piece.kind === 'c' ? st.cpos[piece.home] : st.epos[piece.home];
  const rot = piece.kind === 'c' ? st.crot[piece.home] : st.erot[piece.home];
  return piece.indices[pos * 24 + rot];
}
function packNorm(pieces, st, frame) {
  let v = 0;
  for (const p of pieces) v = v * 24 + p.normalize[frame * 24 + coordOf(p, st)];
  return v;
}
function hOf(st, frame, t) {
  const hc = t.cross.dist[packNorm(t.cross.pieces, st, frame)];
  let h = hc;
  for (const pair of t.pairs) {
    const hp = pair.dist[packNorm(pair.pieces, st, frame)];
    if (hp > h) h = hp;
  }
  return h;
}

function solvedMask(st) {
  let mask = 0;
  for (let s = 0; s < 4; s++) {
    const sl = SLOTS[s];
    if (st.cpos[sl.c] === sl.c && st.crot[sl.c] === 0 && st.epos[sl.e] === sl.e && st.erot[sl.e] === 0) mask |= 1 << s;
  }
  return mask;
}

// The target key needs the exact pair slots, not the first k slots.
function targetKeyFor(st, mask, slots) {
  const parts = [];
  for (const e of CROSS) parts.push(st.epos[e], st.erot[e]);
  for (const s of slots) {
    const sl = SLOTS[s];
    parts.push(st.cpos[sl.c], st.crot[sl.c], st.epos[sl.e], st.erot[sl.e]);
  }
  return parts.join(',') + '#' + mask;
}

const rotCount = alg => alg.split(/\s+/).filter(t => t && 'xyz'.includes(t[0])).length;

/**
 * Search one pair combination.
 *
 * opts:
 *   k            0 | 1 | 2
 *   slots        array of slot indexes (length k)
 *   moves        allowed token strings (default: all 45)
 *   maxDepth     hard HTM cap (required)
 *   maxRot       max rotation tokens in the final free rotation (default 4)
 *   maxHtm       hard HTM cap (0 = maxDepth)
 *   objective    'htm' | 'mcc'
 *   maxResults   stop after this many candidates at the first depth (HTM mode);
 *                for MCC mode, total candidate cap (default 200000)
 *   mode         'htm' | 'mcc'
 *   nodeLimit    default 50_000_000
 *   deadlineMs   default 15000
 *   onCandidate  stream callback
 *   onProgress   progress callback
 */
export function searchPreSolveCombo(root, opts = {}) {
  const k = opts.k ?? 0;
  const slots = opts.slots ?? Array.from({ length: k }, (_, i) => i);
  if (k < 0 || k > 4 || slots.length !== k || new Set(slots).size !== k || slots.some(s => !SLOTS[s])) throw new Error('invalid pre-solve slots');
  const tokens = opts.moves == null ? ALL_TOKENS : opts.moves.slice();
  const t = tablesFor(k, slots, tokens, !!opts.mixedBounds, !!opts.endDown);
  const info = t.info;
  const NM = tokens.length;
  const maxDepth = Math.max(0, opts.maxDepth ?? (k === 0 ? 8 : k === 1 ? 10 : 12));
  const maxHtm = opts.maxHtm > 0 ? Math.min(maxDepth, opts.maxHtm) : maxDepth;
  const maxRot = opts.maxRot ?? 4;
  const objective = opts.objective === 'mcc' ? 'mcc' : 'htm';
  const nodeLimit = opts.nodeLimit ?? 50_000_000;
  const deadline = performance.now() + (opts.deadlineMs ?? 15000);
  const initialFrame = opts.initialFrame ?? FRAME0;
  const initialState = C.applyAlg(C.cloneState(root), ORI[initialFrame]);
  const collect = opts.collect !== false;
  const maxCandidates = opts.maxCandidates ?? (opts.mode === 'mcc' ? 100000 : 200000);
  const results = [];
  const diagnostics = {
    kind: 'ida', k, slots, maxDepth, maxRot, objective,
    nodes: 0, solutions: 0, completedDepth: -1, lastDepth: -1,
    provedDepth: -1, provedOptimal: false, complete: false, stopped: 'depth',
    ms: 0, htm: null, results: 0,
  };
  const started = performance.now();
  let stop = false;
  const path = [];
  let nodes = 0;
  let firstDepth = null;

  const plan = t.plan, np = plan.np, rawMoves = plan.rawMoves, nextFrameTbl = info.nextFrame;
  const skipTbl = opts.preserveMoveOrder ? info.skipPreserve : objective === 'mcc' ? info.skipMcc : info.skipDefault;
  const maxStack = maxHtm + 2;
  const sCoords = new Uint8Array(maxStack * np);
  const movePath = new Uint8Array(maxStack);
  for (let p = 0; p < np; p++) sCoords[p] = coordOf(plan.pieces[p], initialState);

  const reconstruct = g => {
    const st = C.cloneState(initialState);
    const mvs = info.moves;
    for (let j = 0; j < g; j++) C.applyMove(st, mvs[movePath[j]]);
    return st;
  };
  const pathTokens = g => {
    const out = new Array(g);
    for (let j = 0; j < g; j++) out[j] = tokens[movePath[j]];
    return out;
  };

  const emit = (frame, g) => {
    if (opts.endDown && !(DOWN_FRAME_MASK & (1 << frame))) return;
    const correction = C.invertAlg(ORI[frame]);
    const ending = opts.endDown ? '' : correction;
    if (rotCount(ending) > maxRot) return;
    const st = reconstruct(g);
    const finalSt = correction ? C.applyAlg(C.cloneState(st), correction) : st;
    const mask = solvedMask(finalSt);
    const key = targetKeyFor(finalSt, mask, slots);
    if (firstDepth === null) firstDepth = g;
    const movesArr = pathTokens(g);
    const candidate = {
      k, slots, mask, targetKey: key, htm: g, ending,
      moves: movesArr, frame,
      tokens: movesArr.slice(),
      provedOptimal: false,
      initialFrame, endFrame: frame,
      normalizedState: opts.endDown ? C.cloneState(finalSt) : undefined,
    };
    diagnostics.solutions++;
    if (collect) results.push(candidate);
    opts.onCandidate?.(candidate);
    if (diagnostics.solutions >= maxCandidates) { diagnostics.stopped = 'candidates'; stop = true; }
  };

  const dfs = (frame, g, limit, prevIdx) => {
    if (stop) return;
    if (nodes >= nodeLimit) { diagnostics.stopped = 'nodes'; stop = true; return; }
    if ((++nodes & 2047) === 0) {
      if (performance.now() > deadline) { diagnostics.stopped = 'time'; stop = true; return; }
      opts.onProgress?.(diagnostics);
    }
    const off = g * np;
    const rem = limit - g;
    const h = hFromCoords(sCoords, off, frame, plan, rem);
    if (h > rem) return;
    if (h === 0) {
      if (g === limit) emit(frame, g);
      if (!opts.continuePastGoal || g === limit) return;
    }
    if (g >= limit) return;
    const skipOff = prevIdx * NM, fOff = frame * NM, nextOff = off + np;
    for (let i = 0; i < NM; i++) {
      if (skipTbl[skipOff + i]) continue;
      for (let p = 0; p < np; p++) sCoords[nextOff + p] = rawMoves[p][sCoords[off + p] * NM + i];
      movePath[g] = i;
      dfs(nextFrameTbl[fOff + i], g + 1, limit, i);
      if (stop) return;
    }
  };

  // Find the first depth with a solution (HTM optimality), then either stop or
  // keep enumerating deeper for the MCC candidate pool.
  let found = false;
  let lastComplete = -1;
  const minDepth = Math.max(0, opts.minDepth ?? 0);
  for (let d = minDepth; d <= maxHtm && !stop; d++) {
    diagnostics.lastDepth = d;
    const before = diagnostics.solutions;
    dfs(initialFrame, 0, d, NM);
    const got = diagnostics.solutions - before;
    const exhausted = !stop;
    if (exhausted) lastComplete = d;
    if (got > 0) {
      found = true;
      diagnostics.htm ??= d;
      if (objective === 'htm') {
        if (diagnostics.solutions >= (opts.maxResults ?? Infinity)) break;
        if (opts.stopAtFirstDepth !== false) break;
      }
    }
  }
  diagnostics.completedDepth = lastComplete;
  diagnostics.provedDepth = minDepth === 0 ? (diagnostics.htm != null ? diagnostics.htm - 1 : lastComplete) : -1;
  diagnostics.provedOptimal = minDepth === 0 && diagnostics.htm != null && lastComplete >= diagnostics.htm - 1;
  diagnostics.complete = minDepth === 0 && !stop && lastComplete >= maxHtm;
  diagnostics.stopped = stop ? diagnostics.stopped : 'depth';
  diagnostics.nodes = nodes;
  diagnostics.ms = Math.round(performance.now() - started);
  diagnostics.results = results.length;
  for (const candidate of results) candidate.provedOptimal = diagnostics.provedOptimal && candidate.htm === diagnostics.htm;
  return { results, diagnostics };
}

export function preSolveInfo(k, slots) {
  return { k, slots, names: slots.map(s => SLOTS[s].name) };
}

export function preSolveLowerBound(root, opts = {}) {
  const k = opts.k ?? 0;
  const slots = opts.slots ?? Array.from({ length: k }, (_, i) => i);
  const tokens = opts.moves == null ? ALL_TOKENS : opts.moves.slice();
  const t = tablesFor(k, slots, tokens, !!opts.mixedBounds, !!opts.endDown);
  return hOf(root, FRAME0, t);
}

// A fixed-depth DFS cursor. Every entered node is visited once across step()
// calls; the exact stack, move cursor and frame mask remain in this object.
// Its lifetime belongs to one continuous-search session, not a global cache.
export function createPreSolveCursor(root, opts = {}) {
  const k = opts.k ?? 0, slots = opts.slots ?? Array.from({ length: k }, (_, i) => i);
  if (k < 0 || k > 4 || slots.length !== k || new Set(slots).size !== k || slots.some(s => !SLOTS[s])) throw new Error('invalid pre-solve slots');
  const tokens = opts.moves == null ? ALL_TOKENS : opts.moves.slice(), t = tablesFor(k, slots, tokens, !!opts.mixedBounds, !!opts.endDown);
  const info = t.info, NM = tokens.length, plan = t.plan, np = plan.np, rawMoves = plan.rawMoves, nextFrameTbl = info.nextFrame;
  const skipTbl = opts.preserveMoveOrder ? info.skipPreserve : opts.objective === 'mcc' ? info.skipMcc : info.skipDefault;
  const initialFrame = opts.initialFrame ?? FRAME0, depth = Math.max(0, opts.depth ?? 0);
  const initialState = C.applyAlg(C.cloneState(root), ORI[initialFrame]);
  const maxS = depth + 2;
  const sCoords = new Uint8Array(maxS * np);
  const sFrame = new Uint8Array(maxS);
  const sMask = new Uint32Array(maxS);
  const sPrev = new Uint8Array(maxS);
  const sNext = new Uint8Array(maxS);
  const sEntered = new Uint8Array(maxS);
  const sMove = new Uint8Array(maxS);
  for (let p = 0; p < np; p++) sCoords[p] = coordOf(plan.pieces[p], initialState);
  sFrame[0] = initialFrame;
  sMask[0] = opts.initialFrames ?? 0xffffff;
  sPrev[0] = NM;
  sNext[0] = 0;
  sEntered[0] = 0;
  let sp = 1;
  const endFrames = opts.endFrames ?? 0xffffff;
  const endDown = !!opts.endDown;
  const continuePastGoal = !!opts.continuePastGoal;
  const advanceFrames = opts.advanceFrames || null;
  // Flatten automaton 24-frame edge table once for zero-Map WASM transitions.
  let frameEdgesFlat = null;
  if (advanceFrames && typeof opts.edgesFor === 'function') {
    const flat = new Uint32Array(NM * 24);
    let ok = true;
    for (let i = 0; i < NM; i++) {
      const edges = opts.edgesFor(tokens[i]);
      if (!edges || edges.length !== 24) { ok = false; break; }
      flat.set(edges, i * 24);
    }
    if (ok) frameEdgesFlat = flat;
  }
  const canWasm = !opts.forceJs && isPresearchWasmReady() && (!advanceFrames || frameEdgesFlat !== null);

  const emitHit = (frame, moveArr, onCandidate, shouldYield) => {
    const st = C.cloneState(initialState);
    const mvs = info.moves;
    const movesArr = new Array(depth);
    for (let j = 0; j < depth; j++) {
      const mi = moveArr[j];
      C.applyMove(st, mvs[mi]);
      movesArr[j] = tokens[mi];
    }
    const correction = C.invertAlg(ORI[frame]);
    const normalizedState = correction ? C.applyAlg(st, correction) : st;
    cursor.solutions++;
    onCandidate?.({ k, slots, htm: depth, moves: movesArr, tokens: movesArr.slice(),
      mask: solvedMask(normalizedState), normalizedState, initialFrame, endFrame: frame });
    return shouldYield?.() ? 1 : 0;
  };

  const cursor = { nodes: 0, solutions: 0, done: false, depth,
    step(nodeBudget = 4096, onCandidate = null, deadline = Infinity, shouldYield = null) {
      let work = 0;
      if (canWasm && sp > 0 && nodeBudget > 0) {
        while (sp > 0 && work < nodeBudget) {
          if (shouldYield?.()) break;
          if (deadline < Infinity && performance.now() >= deadline) break;
          const maxChunk = (deadline < Infinity || shouldYield) ? 2048 : 0x3fffffff;
          const chunk = Math.min(maxChunk, nodeBudget - work);
          const res = stepPresearchWasm(plan, info, skipTbl, {
            sp, depth, endDown, downMask: DOWN_FRAME_MASK, endFrames, continuePastGoal,
            sCoords, sFrame, sMask, sPrev, sNext, sEntered, sMove,
            frameEdgesFlat, nodeBudget: chunk,
            onHit: (frame, moveView) => emitHit(frame, moveView, onCandidate, shouldYield),
          });
          if (!res) break;
          sp = res.sp;
          work += res.work;
          cursor.nodes += res.work;
          if (shouldYield?.()) break;
        }
        if (sp === 0 || work >= nodeBudget || shouldYield?.() || (deadline < Infinity && performance.now() >= deadline)) {
          cursor.done = sp === 0;
          return { nodes: work, done: cursor.done, solutions: cursor.solutions };
        }
      }
      while (sp > 0 && work < nodeBudget) {
        if (shouldYield?.()) break;
        if ((work & 127) === 0 && performance.now() >= deadline) break;
        const g = sp - 1;
        if (!sEntered[g]) {
          sEntered[g] = 1; cursor.nodes++; work++;
          const frame = sFrame[g];
          const rem = depth - g;
          const h = hFromCoords(sCoords, g * np, frame, plan, rem);
          if (h > rem) { sp--; continue; }
          if (h === 0) {
            const legalEnd = (!endDown || (DOWN_FRAME_MASK & (1 << frame))) && (sMask[g] & endFrames);
            if (g === depth && legalEnd) {
              emitHit(frame, sMove, onCandidate, null);
            }
            if (legalEnd && !continuePastGoal) { sp--; continue; }
          }
          if (g >= depth) { sp--; continue; }
        }
        const skipOff = sPrev[g] * NM;
        const off = g * np, nextOff = off + np, fOff = sFrame[g] * NM;
        const curMask = sMask[g];
        let next = sNext[g], advanced = false;
        while (next < NM) {
          const i = next++;
          if (skipTbl[skipOff + i]) continue;
          const mask = advanceFrames ? advanceFrames(curMask, tokens[i]) : curMask;
          if (!mask) continue;
          sNext[g] = next;
          sMove[g] = i;
          for (let p = 0; p < np; p++) sCoords[nextOff + p] = rawMoves[p][sCoords[off + p] * NM + i];
          sFrame[sp] = nextFrameTbl[fOff + i];
          sMask[sp] = mask;
          sPrev[sp] = i;
          sNext[sp] = 0;
          sEntered[sp] = 0;
          sp++;
          advanced = true; break;
        }
        if (!advanced) sp--;
      }
      cursor.done = sp === 0;
      return { nodes: work, done: cursor.done, solutions: cursor.solutions };
    },
    get stackDepth() { return sp; },
  };
  return cursor;
}
