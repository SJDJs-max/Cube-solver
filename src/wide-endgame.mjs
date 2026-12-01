// Orbit-aware wide/slice/face IDA* endgame solver & 4-move reverse solved ball.
// Adapts the orbit-aware PDB, OrientationBound and dead-end memoization design
// so wide/slice moves (r/l/f/M/S) keep tight admissible lower bounds across all
// 24 holding frames instead of collapsing to unconstrained outer-face bounds.
import * as C from './cube.mjs';
import { centersAfter } from './centers.mjs';
import { DOWN_FRAMES } from './orientation.mjs';
import { crossSolved, solvedMask, topEdgesOriented, topOriented } from './search-task.mjs';
import { runWideIdaWasm, isWasmReady } from './wasm-ida.mjs';
export { isWasmReady };

const CROSS_EDGES = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
const SLOTS = [
  { name: 'FR', c: C.CORNER.DFR, e: C.EDGE.FR },
  { name: 'FL', c: C.CORNER.DLF, e: C.EDGE.FL },
  { name: 'BL', c: C.CORNER.DBL, e: C.EDGE.BL },
  { name: 'BR', c: C.CORNER.DRB, e: C.EDGE.BR },
];

// ---- 24 holding frames ----
const ORI = [], FRAME = new Map();
{
  const q = [''];
  for (let i = 0; i < q.length; i++) {
    const seq = q[i], key = JSON.stringify(centersAfter(seq));
    if (FRAME.has(key)) continue;
    FRAME.set(key, ORI.length); ORI.push(seq);
    for (const r of ['x', 'x2', "x'", 'y', 'y2', "y'", 'z', 'z2', "z'"]) q.push([seq, r].filter(Boolean).join(' '));
  }
}
const FRAME0 = FRAME.get(JSON.stringify(centersAfter('')));
const ORI_INV_MOVES = ORI.map(seq => C.invertAlg(seq).split(/\s+/).filter(Boolean).map(t => C.MOVES.get(t)));
const DOWN_FRAME_MASK = DOWN_FRAMES.reduce((m, f) => m | (1 << f), 0);

// ---- EO (2048) & CO (2187) reference indexing (fixed logical D/U frame) ----
const FACE_NORMAL = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] };
const mulMV = (m, v) => [0, 1, 2].map(i => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);
const crossV = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dotV = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const refNormal = faces => { for (const f of ['U', 'D', 'F', 'B', 'R', 'L']) if (faces.includes(f)) return FACE_NORMAL[f]; };

function cornerTwistAt(st, pos) {
  const piece = C.cornerAt(st, pos);
  const up = refNormal(C.CORNER_FACES[pos]);
  const sticker = mulMV(C.ROT24[st.crot[piece]], refNormal(C.CORNER_FACES[piece]));
  if (Math.abs(dotV(sticker, up)) === 1) return 0;
  return dotV(crossV(up, sticker), C.CORNER_POS[pos]) > 0 ? 1 : 2;
}
function edgeFlipAt(st, pos) {
  const piece = C.edgeAt(st, pos);
  const ref = refNormal(C.EDGE_FACES[pos]);
  const sticker = mulMV(C.ROT24[st.erot[piece]], refNormal(C.EDGE_FACES[piece]));
  return Math.abs(dotV(sticker, ref)) === 1 ? 0 : 1;
}
function eoIndexOf(st) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = (v << 1) | edgeFlipAt(st, i);
  return v;
}
function coIndexOf(st) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = v * 3 + cornerTwistAt(st, i);
  return v;
}

// ---- Single-piece 24-state coordinate maps ----
const ALL_NON_ROT = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]));
const ALL_NON_ROT_MV = ALL_NON_ROT.map(t => C.MOVES.get(t));
const PIECES = new Map();
function basePiece(kind, home) {
  const key = `${kind}${home}`;
  if (PIECES.has(key)) return PIECES.get(key);
  const posField = kind === 'c' ? 'pc' : 'pe';
  const indices = new Int16Array((kind === 'c' ? 8 : 12) * 24).fill(-1);
  const states = [[home, 0]]; indices[home * 24] = 0;
  for (let i = 0; i < states.length; i++) for (const mv of ALL_NON_ROT_MV) {
    const [pos, rot] = states[i], np = mv[posField][pos], nr = np === pos ? rot : mv.pr[rot], idx = np * 24 + nr;
    if (indices[idx] === -1) { indices[idx] = states.length; states.push([np, nr]); }
  }
  const apply = (pos, rot, alg) => {
    for (const mv of alg) { const np = mv[posField][pos]; if (np !== pos) rot = mv.pr[rot]; pos = np; }
    return indices[pos * 24 + rot];
  };
  const normalize = new Uint8Array(ORI.length * 24);
  for (let f = 0; f < ORI.length; f++) {
    const inv = ORI_INV_MOVES[f];
    for (let i = 0; i < 24; i++) normalize[f * 24 + i] = apply(states[i][0], states[i][1], inv);
  }
  const data = { kind, home, indices, apply, normalize, states };
  PIECES.set(key, data);
  return data;
}
function pieceCoordOf(piece, st) {
  const pos = piece.kind === 'c' ? st.cpos[piece.home] : st.epos[piece.home];
  const rot = piece.kind === 'c' ? st.crot[piece.home] : st.erot[piece.home];
  return piece.indices[pos * 24 + rot];
}

// Target 12 F2L pieces: 4 cross edges + 4 (corner, edge) slots
const F2L_PIECES = [
  ...CROSS_EDGES.map(e => basePiece('e', e)),
  ...SLOTS.flatMap(s => [basePiece('c', s.c), basePiece('e', s.e)]),
];

// ---- Orbit-Aware Move Projection & PDBs (inspired by pattern.cpp project_moves) ----
const isPlainFace = t => t.length <= 2 && 'URFDLB'.includes(t[0]);
const faceAxis = t => ('RL'.includes(t[0]) ? 0 : 'UD'.includes(t[0]) ? 1 : 'FB'.includes(t[0]) ? 2 : -1);
const faceOrder = { R: 0, L: 1, U: 0, D: 1, F: 0, B: 1 };

function buildOrientationDelta(algMoves) {
  const st = C.solvedState();
  for (const mv of algMoves) C.applyMove(st, mv);
  const coAdd = new Uint8Array(8), coSrc = new Uint8Array(8);
  const eoAdd = new Uint8Array(12), eoSrc = new Uint8Array(12);
  for (let i = 0; i < 8; i++) coAdd[i] = cornerTwistAt(st, i);
  for (let i = 0; i < 12; i++) eoAdd[i] = edgeFlipAt(st, i);
  for (let p = 0; p < 8; p++) coSrc[st.cpos[p]] = p;
  for (let p = 0; p < 12; p++) eoSrc[st.epos[p]] = p;
  return { coAdd, coSrc, eoAdd, eoSrc };
}

function applyEoDelta(idx, delta, tmp) {
  let x = idx, sum = 0;
  for (let i = 10; i >= 0; i--) { const b = x & 1; tmp[i] = b; sum ^= b; x >>= 1; }
  tmp[11] = sum;
  const src = delta.eoSrc, add = delta.eoAdd;
  let nv = 0;
  for (let i = 0; i < 11; i++) nv = (nv << 1) | (tmp[src[i]] ^ add[i]);
  return nv;
}

function applyCoDelta(idx, delta, tmp) {
  let x = idx, sum = 0;
  for (let i = 6; i >= 0; i--) { const r = x % 3; tmp[i] = r; sum += r; x = (x / 3) | 0; }
  tmp[7] = (3 - (sum % 3)) % 3;
  const src = delta.coSrc, add = delta.coAdd;
  let nv = 0;
  for (let i = 0; i < 7; i++) nv = nv * 3 + ((tmp[src[i]] + add[i]) % 3);
  return nv;
}

const ORBIT_INFO_CACHE = new Map();
function orbitInfoFor(tokens) {
  const key = tokens.join(' ');
  if (ORBIT_INFO_CACHE.has(key)) return ORBIT_INFO_CACHE.get(key);
  const NM = tokens.length;
  const moves = tokens.map(t => C.MOVES.get(t));
  const nextFrame = new Uint8Array(24 * NM);
  for (let f = 0; f < 24; f++) for (let m = 0; m < NM; m++) {
    nextFrame[f * NM + m] = FRAME.get(JSON.stringify(centersAfter([ORI[f], tokens[m]].filter(Boolean).join(' '))));
  }
  // Reachable frames from FRAME0 (no free mid-solve rotations, so each reachable frame is its own orbit)
  const orbitOfFrame = new Int8Array(24).fill(-1);
  const reached = [FRAME0];
  orbitOfFrame[FRAME0] = 0;
  for (let head = 0; head < reached.length; head++) {
    const f = reached[head];
    for (let m = 0; m < NM; m++) {
      const nf = nextFrame[f * NM + m];
      if (orbitOfFrame[nf] < 0) {
        orbitOfFrame[nf] = reached.length;
        reached.push(nf);
      }
    }
  }
  const orbitCount = reached.length;
  let goalOrbitMask = 0;
  for (let o = 0; o < orbitCount; o++) {
    if (DOWN_FRAME_MASK & (1 << reached[o])) goalOrbitMask |= (1 << o);
  }

  // Build normalized logical transitions per (orbit, move):
  // Forward in logical space from frame f with move m gives delta = ORI[f] * m * inv(ORI[nf]).
  // Deduplicate unique normalized logical effects across (oFrom, oTo) to keep tables compact & fast.
  const effectKeyToId = new Map();
  const effects = []; // { algMoves, invMoves, delta, invDelta, pieceStep[12] }
  const edgeEffectId = new Uint16Array(orbitCount * NM);
  const edgeNextOrbit = new Uint8Array(orbitCount * NM);
  const reverseFromOrbit = Array.from({ length: orbitCount }, () => []);
  const revSeen = Array.from({ length: orbitCount }, () => new Set());

  for (let oFrom = 0; oFrom < orbitCount; oFrom++) {
    const f = reached[oFrom];
    for (let m = 0; m < NM; m++) {
      const nf = nextFrame[f * NM + m];
      const oTo = orbitOfFrame[nf];
      edgeNextOrbit[oFrom * NM + m] = oTo;
      const alg = [ORI[f], tokens[m], C.invertAlg(ORI[nf])].filter(Boolean).join(' ');
      const st = C.applyAlg(C.solvedState(), alg);
      const ek = C.stateKey(st);
      let eid = effectKeyToId.get(ek);
      if (eid === undefined) {
        eid = effects.length;
        effectKeyToId.set(ek, eid);
        const algMoves = alg.split(/\s+/).filter(Boolean).map(t => C.MOVES.get(t));
        const invMoves = C.invertAlg(alg).split(/\s+/).filter(Boolean).map(t => C.MOVES.get(t));
        const delta = buildOrientationDelta(algMoves);
        const invDelta = buildOrientationDelta(invMoves);
        const pieceStep = F2L_PIECES.map(p => {
          const tbl = new Uint8Array(24);
          for (let c = 0; c < 24; c++) tbl[c] = p.apply(p.states[c][0], p.states[c][1], algMoves);
          return tbl;
        });
        const invPieceStep = F2L_PIECES.map(p => {
          const tbl = new Uint8Array(24);
          for (let c = 0; c < 24; c++) tbl[c] = p.apply(p.states[c][0], p.states[c][1], invMoves);
          return tbl;
        });
        effects.push({ algMoves, invMoves, delta, invDelta, pieceStep, invPieceStep });
      }
      edgeEffectId[oFrom * NM + m] = eid;
      const rk = `${oFrom}:${eid}`;
      if (!revSeen[oTo].has(rk)) {
        revSeen[oTo].add(rk);
        reverseFromOrbit[oTo].push({ fromOrbit: oFrom, eid });
      }
    }
  }

  // Forward EO/CO move tables indexed by [eid * 2048 + eo] (only unique logical effects!)
  const NE = effects.length;
  const eoMove = new Uint16Array(NE * 2048);
  const coMove = new Uint16Array(NE * 2187);
  const tmp12 = new Uint8Array(12), tmp8 = new Uint8Array(8);
  for (let eid = 0; eid < NE; eid++) {
    const d = effects[eid].delta;
    const eoBase = eid * 2048, coBase = eid * 2187;
    for (let i = 0; i < 2048; i++) eoMove[eoBase + i] = applyEoDelta(i, d, tmp12);
    for (let i = 0; i < 2187; i++) coMove[coBase + i] = applyCoDelta(i, d, tmp8);
  }

  // Orbit-aware EO PDB (2048 * orbitCount bytes, <= 48 KB)
  const eoDist = new Uint8Array(2048 * orbitCount).fill(255);
  {
    const q = new Uint32Array(2048 * orbitCount);
    let head = 0, tail = 0;
    for (let o = 0; o < orbitCount; o++) if (goalOrbitMask & (1 << o)) {
      eoDist[o] = 0; q[tail++] = o;
    }
    while (head < tail) {
      const flat = q[head++], d = eoDist[flat] + 1;
      const oTo = flat % orbitCount, eo = (flat / orbitCount) | 0;
      const revs = reverseFromOrbit[oTo];
      for (let r = 0; r < revs.length; r++) {
        const { fromOrbit, eid } = revs[r];
        const prevEo = applyEoDelta(eo, effects[eid].invDelta, tmp12);
        const idx = prevEo * orbitCount + fromOrbit;
        if (eoDist[idx] === 255) { eoDist[idx] = d; q[tail++] = idx; }
      }
    }
  }

  // Orbit-aware CO PDB (2187 * orbitCount bytes, <= 51 KB)
  const coDist = new Uint8Array(2187 * orbitCount).fill(255);
  {
    const q = new Uint32Array(2187 * orbitCount);
    let head = 0, tail = 0;
    for (let o = 0; o < orbitCount; o++) if (goalOrbitMask & (1 << o)) {
      coDist[o] = 0; q[tail++] = o;
    }
    while (head < tail) {
      const flat = q[head++], d = coDist[flat] + 1;
      const oTo = flat % orbitCount, co = (flat / orbitCount) | 0;
      const revs = reverseFromOrbit[oTo];
      for (let r = 0; r < revs.length; r++) {
        const { fromOrbit, eid } = revs[r];
        const prevCo = applyCoDelta(co, effects[eid].invDelta, tmp8);
        const idx = prevCo * orbitCount + fromOrbit;
        if (coDist[idx] === 255) { coDist[idx] = d; q[tail++] = idx; }
      }
    }
  }

  // Orbit-aware 2-piece PDB builder (576 * orbitCount <= 13.5 KB each):
  // groups: cross0=(0,1), cross1=(2,3), slot0=(4,5), slot1=(6,7), slot2=(8,9), slot3=(10,11)
  const pairPdbs = [];
  for (let g = 0; g < 6; g++) {
    const pA = g * 2, pB = g * 2 + 1;
    const dist = new Uint8Array(576 * orbitCount).fill(255);
    const q = new Uint32Array(576 * orbitCount);
    let head = 0, tail = 0;
    for (let o = 0; o < orbitCount; o++) if (goalOrbitMask & (1 << o)) {
      dist[o] = 0; q[tail++] = o;
    }
    while (head < tail) {
      const flat = q[head++], d = dist[flat] + 1;
      const oTo = flat % orbitCount, code = (flat / orbitCount) | 0;
      const cA = (code / 24) | 0, cB = code % 24;
      const revs = reverseFromOrbit[oTo];
      for (let r = 0; r < revs.length; r++) {
        const { fromOrbit, eid } = revs[r];
        const eff = effects[eid];
        const prevCode = eff.invPieceStep[pA][cA] * 24 + eff.invPieceStep[pB][cB];
        const idx = prevCode * orbitCount + fromOrbit;
        if (dist[idx] === 255) { dist[idx] = d; q[tail++] = idx; }
      }
    }
    pairPdbs.push(dist);
  }

  // Move pruning table (same-face & commutative opposite-face ordering)
  const skipTbl = new Uint8Array((NM + 1) * NM);
  for (let p = 0; p < NM; p++) {
    const prev = tokens[p];
    for (let i = 0; i < NM; i++) {
      const tok = tokens[i];
      if (tok[0] === prev[0]) { skipTbl[p * NM + i] = 1; continue; }
      if (isPlainFace(tok) && isPlainFace(prev) && faceAxis(tok) === faceAxis(prev) && faceAxis(tok) >= 0 && faceOrder[prev] > faceOrder[tok]) {
        skipTbl[p * NM + i] = 1;
      }
    }
  }

  // Fast raw piece step table indexed by [p * (NE * 24) + eid * 24 + coord]
  const pieceStepFlat = Array.from({ length: 12 }, (_, p) => {
    const arr = new Uint8Array(NE * 24);
    for (let eid = 0; eid < NE; eid++) arr.set(effects[eid].pieceStep[p], eid * 24);
    return arr;
  });

  const info = {
    tokens, moves, NM, orbitCount, reached, orbitOfFrame, goalOrbitMask,
    edgeEffectId, edgeNextOrbit, eoMove, coMove, eoDist, coDist, pairPdbs,
    skipTbl, pieceStepFlat,
  };
  if (ORBIT_INFO_CACHE.size >= 16) ORBIT_INFO_CACHE.delete(ORBIT_INFO_CACHE.keys().next().value);
  ORBIT_INFO_CACHE.set(key, info);
  return info;
}

// Fast FNV-1a-style 32-bit state hash for dead-end memoization (zero allocation)
function hashNode(coords, off, eo, co, orb, needCo) {
  let h = (2166136261 ^ orb ^ (eo << 5) ^ (needCo ? co << 16 : 0)) | 0;
  for (let p = 0; p < 12; p++) h = Math.imul(h ^ coords[off + p], 16777619);
  return h >>> 0;
}

/**
 * Orbit-aware wide/slice/face IDA* for last-slot ZBLS / OLS (and LL-skip hunting).
 *
 * opts:
 *   mode          'zbls' | 'ols'
 *   moves         array of allowed non-rotation move tokens
 *   minDepth      default 1
 *   maxDepth      default 9
 *   nodeLimit     default 80000
 *   maxHits       default 8
 *   requireWide   require at least one non-outer-face move in returned alg (default false)
 *   deadline      performance.now() timestamp (default Infinity)
 *   onHit         optional callback({ alg, endState, htm, llSkip }) -> return true to stop early
 */
export function searchWideLastSlot(st, opts = {}) {
  const rawTokens = (opts.moves || ALL_NON_ROT).filter(t => !'xyz'.includes(t[0]));
  if (!rawTokens.length) return { hits: [], nodes: 0 };
  const needCo = opts.mode === 'ols';
  const requireWide = !!opts.requireWide;
  // When searching specifically for wide/slice creative routes, explore wide/slice
  // moves first so tight budgets hit genuine wide algorithms immediately.
  const tokens = requireWide
    ? [...rawTokens.filter(t => !isPlainFace(t)), ...rawTokens.filter(t => isPlainFace(t))]
    : rawTokens;
  const info = orbitInfoFor(tokens);
  const { NM, orbitCount, goalOrbitMask, edgeEffectId, edgeNextOrbit, eoMove, coMove, eoDist, coDist, pairPdbs, skipTbl, pieceStepFlat } = info;
  const minDepth = Math.max(1, opts.minDepth ?? 1);
  const maxDepth = Math.max(minDepth, Math.min(12, opts.maxDepth ?? 9));
  const nodeLimit = opts.nodeLimit ?? 80000;
  const maxHits = opts.maxHits ?? 8;
  const deadline = opts.deadline ?? Infinity;
  const isWideMove = Uint8Array.from(tokens, t => (isPlainFace(t) ? 0 : 1));

  // Initial normalized coordinates (starting from FRAME0 -> orbit 0)
  const maxS = maxDepth + 2;
  const sCoords = new Uint8Array(maxS * 12);
  for (let p = 0; p < 12; p++) sCoords[p] = pieceCoordOf(F2L_PIECES[p], st);
  const initEo = eoIndexOf(st);
  const initCo = needCo ? coIndexOf(st) : 0;
  const movePath = new Uint8Array(maxS);

  const hits = [];
  const seenHits = new Set();
  let nodes = 0, stopped = false;

  const verifyHit = (g, orb, hasWide, pathArr) => {
    const cur = C.cloneState(st);
    const toks = new Array(g);
    for (let i = 0; i < g; i++) {
      const mi = pathArr[i];
      C.applyMove(cur, info.moves[mi]);
      toks[i] = tokens[mi];
    }
    const endFrame = info.reached[orb];
    const fix = ORI_INV_MOVES[endFrame];
    for (let i = 0; i < fix.length; i++) C.applyMove(cur, fix[i]);
    if (crossSolved(cur) && solvedMask(cur) === 15 && topEdgesOriented(cur) && (!needCo || topOriented(cur))) {
      const alg = toks.join(' ');
      if (!seenHits.has(alg)) {
        seenHits.add(alg);
        const llSkip = C.isSolved(cur) || ['U', "U'", 'U2'].some(u => C.isSolved(C.applyAlg(C.cloneState(cur), u)));
        const hit = { alg, endState: cur, endFrame, htm: g, llSkip, hasWide: !!hasWide };
        hits.push(hit);
        if (opts.onHit?.(hit) === true || hits.length >= maxHits) stopped = true;
      }
      return stopped ? 3 : 1;
    }
    return 0;
  };

  const hOf = (off, eo, co, orb) => {
    let h = eoDist[eo * orbitCount + orb];
    if (h === 255) return 255;
    if (needCo) {
      const hc = coDist[co * orbitCount + orb];
      if (hc > h) h = hc;
    }
    for (let g = 0; g < 6; g++) {
      const hp = pairPdbs[g][(sCoords[off + g * 2] * 24 + sCoords[off + g * 2 + 1]) * orbitCount + orb];
      if (hp > h) h = hp;
    }
    return h;
  };

  const h0 = hOf(0, initEo, initCo, 0);
  if (h0 <= maxDepth) {
    const startDepth = Math.max(minDepth, h0);
    // Fast linear-memory WebAssembly kernel (transparently falls back to JS if unavailable)
    if (!opts.forceJs && isWasmReady() && maxDepth <= 14) {
      const wasmRes = runWideIdaWasm(info, {
        initCoords: sCoords,
        initEo,
        initCo,
        isWideMove,
        minDepth: startDepth,
        maxDepth,
        nodeLimit,
        needCo,
        requireWide,
        verifyHit,
        deadline,
      });
      if (wasmRes) return { hits, nodes: wasmRes.nodes, backend: 'wasm' };
    }

    // Pure JS fallback (identical semantics & node count)
    const DEAD_SIZE = 1 << 16, DEAD_MASK = DEAD_SIZE - 1;
    const deadHash = new Uint32Array(DEAD_SIZE);
    const deadMeta = new Uint32Array(DEAD_SIZE);

    const dfs = (g, limit, orb, eo, co, prevIdx, hasWide) => {
      if (stopped) return false;
      nodes++;
      if ((nodes & 2047) === 0 && (nodes >= nodeLimit || performance.now() >= deadline)) {
        stopped = true; return false;
      }
      const off = g * 12;
      const rem = limit - g;
      const h = hOf(off, eo, co, orb);
      if (h > rem) return false;
      if (h === 0) {
        if (g === limit && (!requireWide || hasWide) && (goalOrbitMask & (1 << orb))) {
          return (verifyHit(g, orb, hasWide, movePath) & 1) !== 0;
        }
        if (g === limit) return false;
      }
      if (g >= limit) return false;

      let deadSlot = -1, dHash = 0, dMeta = 0;
      if (rem >= 2 && (!requireWide || hasWide)) {
        dHash = hashNode(sCoords, off, eo, co, orb, needCo);
        dMeta = ((rem & 15) << 16) | ((orb & 31) << 11) | (eo & 2047);
        deadSlot = (dHash ^ (dMeta * 31)) & DEAD_MASK;
        if (deadHash[deadSlot] === dHash && deadMeta[deadSlot] === dMeta) return false;
      }

      let foundAny = false;
      const skipOff = prevIdx * NM, edgeOff = orb * NM, nextOff = off + 12;
      for (let i = 0; i < NM; i++) {
        if (skipTbl[skipOff + i]) continue;
        const eid = edgeEffectId[edgeOff + i];
        const nextOrb = edgeNextOrbit[edgeOff + i];
        const nextEo = eoMove[eid * 2048 + eo];
        const nextCo = needCo ? coMove[eid * 2187 + co] : 0;
        const eidOff = eid * 24;
        for (let p = 0; p < 12; p++) sCoords[nextOff + p] = pieceStepFlat[p][eidOff + sCoords[off + p]];
        movePath[g] = i;
        if (dfs(g + 1, limit, nextOrb, nextEo, nextCo, i, hasWide | isWideMove[i])) foundAny = true;
        if (stopped) return foundAny;
      }
      if (!foundAny && deadSlot >= 0) {
        deadHash[deadSlot] = dHash;
        deadMeta[deadSlot] = dMeta;
      }
      return foundAny;
    };

    for (let d = startDepth; d <= maxDepth && !stopped; d++) {
      dfs(0, d, 0, initEo, initCo, NM, 0);
    }
  }
  return { hits, nodes, backend: 'js' };
}

// ---- 4-Move Reverse Solved Ball (Last-Slot -> Solved direct collision!) ----
const SOLVED_BALL_CACHE = new Map();
function buildSolvedBall(tokens, radius = 4, maxStates = 52000) {
  const key = `${radius}|${maxStates}|${tokens.join(' ')}`;
  if (SOLVED_BALL_CACHE.has(key)) return SOLVED_BALL_CACHE.get(key);
  const moves = tokens.map(t => C.MOVES.get(t));
  const invTokens = tokens.map(t => C.invertAlg(t));
  const map = new Map();
  // Seed solved state + 4 AUF states at depth 0/1
  const root = C.solvedState();
  const rootKey = C.stateKey(root);
  map.set(rootKey, '');
  const queue = [{ st: root, alg: '', depth: 0, prev: '' }];
  for (let head = 0; head < queue.length && map.size < maxStates; head++) {
    const cur = queue[head];
    if (cur.depth >= radius) continue;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (cur.prev && t[0] === cur.prev) continue;
      // Apply inverse move backward from solved -> forward sequence is invTokens[i] + cur.alg
      const next = C.cloneState(cur.st);
      C.applyMove(next, moves[i]);
      const k = C.stateKey(next);
      if (map.has(k)) continue;
      const forwardAlg = cur.alg ? `${invTokens[i]} ${cur.alg}` : invTokens[i];
      map.set(k, forwardAlg);
      if (cur.depth + 1 < radius && map.size < maxStates) {
        queue.push({ st: next, alg: forwardAlg, depth: cur.depth + 1, prev: t[0] });
      }
    }
  }
  if (SOLVED_BALL_CACHE.size >= 8) SOLVED_BALL_CACHE.delete(SOLVED_BALL_CACHE.keys().next().value);
  SOLVED_BALL_CACHE.set(key, map);
  return map;
}

/**
 * Meet-in-the-middle direct-to-solved probe for 3-pair (or 2-pair) states.
 * Finds 1-look last-slot + LL-skip solves up to (forwardDepth + reverseRadius) moves.
 */
export function searchDirectSolved(st, opts = {}) {
  const allTokens = (opts.moves || [...C.MOVES.keys()].filter(t => 'URFDLB'.includes(t[0]))).filter(t => 'URFDLB'.includes(t[0]));
  if (!allTokens.length) return { hits: [], nodes: 0 };
  const radius = Math.min(4, Math.max(2, opts.reverseRadius ?? 3));
  const forwardMax = Math.min(4, Math.max(1, opts.forwardDepth ?? 4));
  const maxHits = opts.maxHits ?? 4;
  const nodeLimit = opts.nodeLimit ?? 15000;
  const deadline = opts.deadline ?? Infinity;
  const ball = buildSolvedBall(allTokens, radius, opts.ballLimit ?? 52000);
  const moves = allTokens.map(t => C.MOVES.get(t));
  const hits = [], seen = new Set();
  let nodes = 0, stopped = false;

  const checkHit = (cur, path) => {
    const tail = ball.get(C.stateKey(cur));
    if (tail === undefined) return;
    const alg = [path.join(' '), tail].filter(Boolean).join(' ');
    if (seen.has(alg)) return;
    seen.add(alg);
    hits.push({ alg, htm: alg ? alg.split(' ').length : 0 });
    if (hits.length >= maxHits) stopped = true;
  };

  const path = [];
  const dfs = (cur, depth, limit, prevFace) => {
    if (stopped) return;
    nodes++;
    if ((nodes & 511) === 0 && (nodes >= nodeLimit || performance.now() >= deadline)) { stopped = true; return; }
    if (depth === limit) { checkHit(cur, path); return; }
    for (let i = 0; i < allTokens.length; i++) {
      const t = allTokens[i], f = t[0];
      if (f === prevFace) continue;
      if (prevFace && faceAxis(t) === faceAxis(prevFace) && faceAxis(t) >= 0 && faceOrder[prevFace] > faceOrder[f]) continue;
      const next = C.cloneState(cur);
      C.applyMove(next, moves[i]);
      path.push(t);
      dfs(next, depth + 1, limit, f);
      path.pop();
      if (stopped) return;
    }
  };

  checkHit(st, path);
  for (let d = 1; d <= forwardMax && !stopped; d++) dfs(st, 0, d, '');
  hits.sort((a, b) => a.htm - b.htm);
  return { hits, nodes };
}

/**
 * Fast 2-slot multislotting micro-search reusing orbit-aware pair PDBs.
 * Given a 2-pair state, searches short insertions (<= maxDepth) that solve a
 * 3rd slot while leaving the 4th slot solved (bothSolved) or <= readyMax moves
 * away (ready/marked), optionally prioritizing low top-layer bad-edge counts.
 */
export function searchMultislot(st, solvedSlotsMask, opts = {}) {
  const keep = [], rem = [];
  for (let s = 0; s < 4; s++) {
    if (solvedSlotsMask & (1 << s)) keep.push(s);
    else rem.push(s);
  }
  if (keep.length !== 2 || rem.length !== 2) return { hits: [], nodes: 0 };
  const tokens = (opts.moves || [...C.MOVES.keys()].filter(t => 'URFDLB'.includes(t[0]))).filter(t => !'xyz'.includes(t[0]));
  if (!tokens.length) return { hits: [], nodes: 0 };

  const info = orbitInfoFor(tokens);
  const { NM, orbitCount, goalOrbitMask, edgeEffectId, edgeNextOrbit, pairPdbs, skipTbl, pieceStepFlat } = info;
  const maxDepth = Math.max(1, Math.min(7, opts.maxDepth ?? 5));
  const readyMax = Math.max(0, Math.min(4, opts.readyMax ?? 3));
  const nodeLimit = opts.nodeLimit ?? 4000;
  const maxHits = opts.maxHits ?? 6;
  const preferEo = !!opts.preferEo;
  const deadline = opts.deadline ?? Infinity;

  const pCross0 = pairPdbs[0], pCross1 = pairPdbs[1];
  const pKeep0 = pairPdbs[2 + keep[0]], pKeep1 = pairPdbs[2 + keep[1]];
  const pRem0 = pairPdbs[2 + rem[0]], pRem1 = pairPdbs[2 + rem[1]];
  const k0a = 4 + keep[0] * 2, k0b = k0a + 1;
  const k1a = 4 + keep[1] * 2, k1b = k1a + 1;
  const r0a = 4 + rem[0] * 2, r0b = r0a + 1;
  const r1a = 4 + rem[1] * 2, r1b = r1a + 1;

  const maxS = maxDepth + 2;
  const sCoords = new Uint8Array(maxS * 12);
  for (let p = 0; p < 12; p++) sCoords[p] = pieceCoordOf(F2L_PIECES[p], st);
  const movePath = new Uint8Array(maxS);

  const hits = [], seen = new Set();
  let nodes = 0, stopped = false;

  const dfs = (g, limit, orb, prevIdx) => {
    if (stopped) return;
    nodes++;
    if ((nodes & 511) === 0 && (nodes >= nodeLimit || performance.now() >= deadline)) { stopped = true; return; }
    const off = g * 12, left = limit - g;
    let hk = pCross0[(sCoords[off] * 24 + sCoords[off + 1]) * orbitCount + orb];
    if (hk > left) return;
    const hc1 = pCross1[(sCoords[off + 2] * 24 + sCoords[off + 3]) * orbitCount + orb];
    if (hc1 > hk) { hk = hc1; if (hk > left) return; }
    const hkp0 = pKeep0[(sCoords[off + k0a] * 24 + sCoords[off + k0b]) * orbitCount + orb];
    if (hkp0 > hk) { hk = hkp0; if (hk > left) return; }
    const hkp1 = pKeep1[(sCoords[off + k1a] * 24 + sCoords[off + k1b]) * orbitCount + orb];
    if (hkp1 > hk) { hk = hkp1; if (hk > left) return; }

    const hr0 = pRem0[(sCoords[off + r0a] * 24 + sCoords[off + r0b]) * orbitCount + orb];
    const hr1 = pRem1[(sCoords[off + r1a] * 24 + sCoords[off + r1b]) * orbitCount + orb];
    const hSolve = hr0 < hr1 ? hr0 : hr1;
    if (hSolve > left) return;

    if (g === limit) {
      if (hk === 0 && hSolve === 0 && (goalOrbitMask & (1 << orb))) {
        const otherH = hr0 === 0 ? (hr1 === 0 ? 0 : hr1) : hr0;
        if (otherH <= readyMax) {
          const cur = C.cloneState(st);
          const toks = new Array(g);
          for (let i = 0; i < g; i++) {
            const mi = movePath[i];
            C.applyMove(cur, info.moves[mi]);
            toks[i] = tokens[mi];
          }
          const endFrame = info.reached[orb];
          const fix = ORI_INV_MOVES[endFrame];
          for (let i = 0; i < fix.length; i++) C.applyMove(cur, fix[i]);
          if (crossSolved(cur)) {
            const m2 = solvedMask(cur);
            if ((m2 & solvedSlotsMask) === solvedSlotsMask && m2 !== solvedSlotsMask) {
              const alg = toks.join(' ');
              if (!seen.has(alg)) {
                seen.add(alg);
                let badEdges = 0;
                for (let e = 0; e < 4; e++) if (C.edgeOri(cur, C.edgeAt(cur, e)) !== 0) badEdges++;
                const newPairs = ((m2 & 1) ? 1 : 0) + ((m2 & 2) ? 1 : 0) + ((m2 & 4) ? 1 : 0) + ((m2 & 8) ? 1 : 0) - 2;
                hits.push({ alg, endState: cur, htm: g, mask: m2, newPairs, otherH, badEdges, bothSolved: m2 === 15 });
                if (hits.length >= maxHits) stopped = true;
              }
            }
          }
        }
      }
      return;
    }

    const skipOff = prevIdx * NM, edgeOff = orb * NM, nextOff = off + 12;
    for (let i = 0; i < NM; i++) {
      if (skipTbl[skipOff + i]) continue;
      const eid = edgeEffectId[edgeOff + i];
      const nextOrb = edgeNextOrbit[edgeOff + i];
      const eidOff = eid * 24;
      for (let p = 0; p < 12; p++) sCoords[nextOff + p] = pieceStepFlat[p][eidOff + sCoords[off + p]];
      movePath[g] = i;
      dfs(g + 1, limit, nextOrb, i);
      if (stopped) return;
    }
  };

  for (let d = 1; d <= maxDepth && !stopped; d++) dfs(0, d, 0, NM);
  hits.sort((a, b) =>
    Number(b.bothSolved) - Number(a.bothSolved) ||
    a.otherH - b.otherH ||
    (preferEo ? a.badEdges - b.badEdges : 0) ||
    a.htm - b.htm
  );
  return { hits, nodes };
}
