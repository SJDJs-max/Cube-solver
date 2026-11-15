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
    MOVE_INFO.set(key, { tokens, moves, nextFrame, normMoves, normKey: [...normMap.keys()].sort().join('|') });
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
function sharedTable(pieces, info) {
  const key = pieces.map(p => `${p.kind}${p.home}`).join(',') + '|' + info.normKey;
  if (!GROUP_CACHE.has(key)) GROUP_CACHE.set(key, buildTable(pieces, info.normMoves));
  return GROUP_CACHE.get(key);
}
function tablesFor(k, slots, tokens) {
  const key = `${k}|${slots.join(',')}|${tokens.join(' ')}`;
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
  const data = { k, slots, info, cross, pair: pairs[0] || null, pairs };
  TABLE_CACHE.set(key, data);
  return data;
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
  const t = tablesFor(k, slots, tokens);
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

  const emit = (st, frame, g) => {
    if (opts.endDown && !DOWN_FRAMES.includes(frame)) return;
    const correction = C.invertAlg(ORI[frame]);
    const ending = opts.endDown ? '' : correction;
    if (rotCount(ending) > maxRot) return;
    const finalSt = correction ? C.applyAlg(C.cloneState(st), correction) : st;
    const mask = solvedMask(finalSt);
    const key = targetKeyFor(finalSt, mask, slots);
    if (firstDepth === null) firstDepth = g;
    const candidate = {
      k, slots, mask, targetKey: key, htm: g, ending,
      moves: path.slice(), frame,
      tokens: path.slice(),
      provedOptimal: false,
      initialFrame, endFrame: frame,
      normalizedState: opts.endDown ? C.cloneState(finalSt) : undefined,
    };
    diagnostics.solutions++;
    if (collect) results.push(candidate);
    opts.onCandidate?.(candidate);
    if (diagnostics.solutions >= maxCandidates) { diagnostics.stopped = 'candidates'; stop = true; }
  };

  const dfs = (st, frame, g, limit, prev) => {
    if (stop) return;
    if (nodes >= nodeLimit) { diagnostics.stopped = 'nodes'; stop = true; return; }
    if ((++nodes & 2047) === 0) {
      if (performance.now() > deadline) { diagnostics.stopped = 'time'; stop = true; return; }
      opts.onProgress?.(diagnostics);
    }
    const h = hOf(st, frame, t);
    if (g + h > limit) return;
    if (h === 0) {
      if (g === limit) emit(st, frame, g);
      if (!opts.continuePastGoal || g === limit) return;
    }
    if (g >= limit) return;
    for (let i = 0; i < NM; i++) {
      const tok = tokens[i];
      if (tok[0] === prev[0]) continue;
      if (!opts.preserveMoveOrder && objective !== 'mcc' && isPlainFace(tok) && isPlainFace(prev) && faceAxis(tok) === faceAxis(prev) && faceAxis(tok) >= 0) {
        if (faceOrder[prev] > faceOrder[tok]) continue;
      }
      const next = C.applyMove(C.cloneState(st), info.moves[i]);
      path.push(tok);
      dfs(next, info.nextFrame[frame * NM + i], g + 1, limit, tok);
      path.pop();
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
    dfs(C.cloneState(initialState), initialFrame, 0, d, '');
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
  const t = tablesFor(k, slots, tokens);
  return hOf(root, FRAME0, t);
}

// A fixed-depth DFS cursor. Every entered node is visited once across step()
// calls; the exact stack, move cursor and frame mask remain in this object.
// Its lifetime belongs to one continuous-search session, not a global cache.
export function createPreSolveCursor(root, opts = {}) {
  const k = opts.k ?? 0, slots = opts.slots ?? Array.from({ length: k }, (_, i) => i);
  if (k < 0 || k > 4 || slots.length !== k || new Set(slots).size !== k || slots.some(s => !SLOTS[s])) throw new Error('invalid pre-solve slots');
  const tokens = opts.moves == null ? ALL_TOKENS : opts.moves.slice(), t = tablesFor(k, slots, tokens);
  const initialFrame = opts.initialFrame ?? FRAME0, depth = Math.max(0, opts.depth ?? 0);
  const initialState = C.applyAlg(C.cloneState(root), ORI[initialFrame]);
  const stack = [{ st: initialState, frame: initialFrame, mask: opts.initialFrames ?? 0xffffff, g: 0, previous: '', entered: false, next: 0 }];
  const path = [];
  const cursor = { nodes: 0, solutions: 0, done: false, depth,
    step(nodeBudget = 4096, onCandidate = null, deadline = Infinity, shouldYield = null) {
      let work = 0;
      const pop = () => { stack.pop(); if (path.length) path.pop(); };
      while (stack.length && work < nodeBudget) {
        if (shouldYield?.()) break;
        if ((work & 127) === 0 && performance.now() >= deadline) break;
        const cur = stack.at(-1);
        if (!cur.entered) {
          cur.entered = true; cursor.nodes++; work++;
          const h = hOf(cur.st, cur.frame, t);
          if (h > depth - cur.g) { pop(); continue; }
          if (h === 0) {
            const legalEnd = (!opts.endDown || DOWN_FRAMES.includes(cur.frame)) && (cur.mask & (opts.endFrames ?? 0xffffff));
            if (cur.g === depth && legalEnd) {
              const correction = C.invertAlg(ORI[cur.frame]);
              const normalizedState = correction ? C.applyAlg(C.cloneState(cur.st), correction) : C.cloneState(cur.st);
              cursor.solutions++;
              onCandidate?.({ k, slots, htm: depth, moves: path.slice(), tokens: path.slice(),
                mask: solvedMask(normalizedState), normalizedState, initialFrame, endFrame: cur.frame });
            }
            if (legalEnd && !opts.continuePastGoal) { pop(); continue; }
          }
          if (cur.g >= depth) { pop(); continue; }
        }
        let advanced = false;
        while (cur.next < tokens.length) {
          const i = cur.next++, token = tokens[i], previous = cur.previous;
          if (token[0] === previous[0]) continue;
          if (!opts.preserveMoveOrder && opts.objective !== 'mcc' && isPlainFace(token) && isPlainFace(previous) &&
              faceAxis(token) === faceAxis(previous) && faceAxis(token) >= 0 && faceOrder[previous] > faceOrder[token]) continue;
          const mask = opts.advanceFrames ? opts.advanceFrames(cur.mask, token) : cur.mask;
          if (!mask) continue;
          const st = C.applyMove(C.cloneState(cur.st), t.info.moves[i]);
          path.push(token);
          stack.push({ st, frame: t.info.nextFrame[cur.frame * tokens.length + i], mask,
            g: cur.g + 1, previous: token, entered: false, next: 0 });
          advanced = true; break;
        }
        if (!advanced) pop();
      }
      cursor.done = stack.length === 0;
      return { nodes: work, done: cursor.done, solutions: cursor.solutions };
    },
    get stackDepth() { return stack.length; },
  };
  return cursor;
}
