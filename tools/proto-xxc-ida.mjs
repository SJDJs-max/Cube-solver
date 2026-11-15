// Prototype: IDA* for XCross/XXCross with exact 4-piece distance tables
// (cross = 4 edges, pair-pair = 2 corners + 2 edges), frame-normalized.
// Feasibility probe for replacing the path-enumerating DFS.
// Run: node tools/proto-xxc-ida.mjs [18|45] [slotA slotB] [maxDepth] [nodeBudget]
import { performance } from 'node:perf_hooks';
import * as C from '../src/cube.mjs';
import { centersAfter } from '../src/centers.mjs';

const MODE = process.argv[2] || '45';
const SLOT_A = +(process.argv[3] ?? 0), SLOT_B = +(process.argv[4] ?? 1);
const MAXD = +(process.argv[5] ?? 12);
const BUDGET = +(process.argv[6] ?? 30_000_000);
const COLLECT = process.argv[7] === 'collect';
const MAXALGS = +(process.argv[8] ?? 5000);
const { cleanAlg } = await import('../src/solver.mjs');
const { algSpeed } = await import('./mcc.mjs');
// Physical (white-bottom) token for a search-frame token. The worker does the
// same conversion before computing MCC / displaying the alg.
function toPhysical(token) {
  const key = C.stateKey(C.reframe(C.applyAlg(C.solvedState(), token), 'x2'));
  return [...C.MOVES.keys()].find(t => C.stateKey(C.applyAlg(C.solvedState(), t)) === key);
}

const TOKENS_ALL = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]));
const TOKENS = MODE === '18' ? TOKENS_ALL.filter(t => 'URFDLB'.includes(t[0]) && t.length <= 2) : TOKENS_ALL;
const MOVES = TOKENS.map(t => C.MOVES.get(t));
const NM = TOKENS.length;

// ---- center frames and frame-normalized moves (same construction as presearch.mjs) ----
const ORI = [], FRAME = new Map(), NEXT_FRAME = [];
{
  const queue = [''];
  for (let i = 0; i < queue.length; i++) {
    const seq = queue[i], key = JSON.stringify(centersAfter(seq));
    if (FRAME.has(key)) continue;
    FRAME.set(key, ORI.length); ORI.push(seq);
    for (const r of ['x', 'x2', "x'", 'y', 'y2', "y'", 'z', 'z2', "z'"]) queue.push([seq, r].filter(Boolean).join(' '));
  }
  for (const seq of ORI) for (const t of TOKENS) NEXT_FRAME.push(FRAME.get(JSON.stringify(centersAfter([seq, t].filter(Boolean).join(' ')))));
}
const NORMAL_MOVES = new Map();
for (let f = 0; f < ORI.length; f++) for (let m = 0; m < NM; m++) {
  const next = NEXT_FRAME[f * NM + m];
  const alg = [ORI[f], TOKENS[m], C.invertAlg(ORI[next])].filter(Boolean).join(' ');
  NORMAL_MOVES.set(C.stateKey(C.applyAlg(C.solvedState(), alg)), alg.split(/\s+/).filter(Boolean).map(t => C.MOVES.get(t)));
}
const NORM_MOVES = [...NORMAL_MOVES.values()];
const NORM_LEN = NORM_MOVES.length;

const CROSS = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
const SLOTS = [
  { c: C.CORNER.DFR, e: C.EDGE.FR }, { c: C.CORNER.DLF, e: C.EDGE.FL },
  { c: C.CORNER.DBL, e: C.EDGE.BL }, { c: C.CORNER.DRB, e: C.EDGE.BR },
];

// Returns coordinate maps for one piece: coord[pos*24+rot] = 0..23, next[coord*NM+m],
// normMoves[coord*NORM_LEN+m], normalize[frame*24+coord].
function makePiece(kind, home) {
  const positions = kind === 'c' ? 'pc' : 'pe';
  const indices = new Int16Array((kind === 'c' ? 8 : 12) * 24).fill(-1);
  const states = [[home, 0]]; indices[home * 24] = 0;
  for (let i = 0; i < states.length; i++) for (const mv of MOVES) {
    const [pos, rot] = states[i], np = mv[positions][pos], nr = np === pos ? rot : mv.pr[rot], idx = np * 24 + nr;
    if (indices[idx] === -1) { indices[idx] = states.length; states.push([np, nr]); }
  }
  if (states.length !== 24) throw new Error(`piece ${kind}${home}: ${states.length} states`);
  const apply = (pos, rot, alg) => {
    for (const mv of alg) { const np = mv[positions][pos]; if (np !== pos) rot = mv.pr[rot]; pos = np; }
    return indices[pos * 24 + rot];
  };
  const normMoves = new Uint8Array(24 * NORM_LEN);
  for (let i = 0; i < 24; i++) for (let m = 0; m < NORM_LEN; m++) normMoves[i * NORM_LEN + m] = apply(states[i][0], states[i][1], NORM_MOVES[m]);
  const normalize = new Uint8Array(ORI.length * 24);
  for (let f = 0; f < ORI.length; f++) {
    const inverse = C.invertAlg(ORI[f]).split(/\s+/).filter(Boolean).map(t => C.MOVES.get(t));
    for (let i = 0; i < 24; i++) normalize[f * 24 + i] = apply(states[i][0], states[i][1], inverse);
  }
  return { kind, piece: home, indices, normMoves, normalize };
}
function buildTable(pieces, label) {
  const t0 = performance.now();
  const size = 24 ** pieces.length;
  const dist = new Uint8Array(size).fill(255);
  const todo = new Uint32Array(size);
  const mul = pieces.map((_, i) => 24 ** (pieces.length - 1 - i));
  let head = 0, tail = 1; dist[0] = 0; todo[0] = 0;
  while (head < tail) {
    const idx = todo[head++], d = dist[idx] + 1;
    const c0 = Math.floor(idx / mul[0]) % 24, c1 = Math.floor(idx / mul[1]) % 24;
    const c2 = Math.floor(idx / mul[2]) % 24, c3 = Math.floor(idx / mul[3]) % 24;
    const cs = [c0, c1, c2, c3];
    for (let m = 0; m < NORM_LEN; m++) {
      const n = pieces[0].normMoves[cs[0] * NORM_LEN + m] * mul[0] + pieces[1].normMoves[cs[1] * NORM_LEN + m] * mul[1]
        + pieces[2].normMoves[cs[2] * NORM_LEN + m] * mul[2] + pieces[3].normMoves[cs[3] * NORM_LEN + m] * mul[3];
      if (dist[n] === 255) { dist[n] = d; todo[tail++] = n; }
    }
  }
  let maxD = 0; for (let i = 0; i < size; i++) if (dist[i] !== 255 && dist[i] > maxD) maxD = dist[i];
  console.log(`table ${label}: ${tail}/${size} states, maxD=${maxD}, ${Math.round(performance.now() - t0)} ms`);
  return { dist, mul };
}

const crossPieces = CROSS.map(e => makePiece('e', e));
const pairPieces = [makePiece('c', SLOTS[SLOT_A].c), makePiece('e', SLOTS[SLOT_A].e), makePiece('c', SLOTS[SLOT_B].c), makePiece('e', SLOTS[SLOT_B].e)];
const crossTable = buildTable(crossPieces, 'cross');
const pairTable = buildTable(pairPieces, 'pairs');

function pieceCoord(look, st) {
  const pos = look.kind === 'c' ? st.cpos[look.piece] : st.epos[look.piece];
  const rot = look.kind === 'c' ? st.crot[look.piece] : st.erot[look.piece];
  return look.indices[pos * 24 + rot];
}
function hOf(st, frame) {
  let v = 0;
  for (const look of crossPieces) v = (v * 24) + look.normalize[frame * 24 + pieceCoord(look, st)];
  const hc = crossTable.dist[v];
  let w = 0;
  for (const look of pairPieces) w = (w * 24) + look.normalize[frame * 24 + pieceCoord(look, st)];
  const hp = pairTable.dist[w];
  return hc > hp ? hc : hp;
}

// ---- move canonicalization ----
const LETTER = TOKENS.map(t => t[0]);
const AXIS = TOKENS.map(t => ('RL'.includes(t[0]) ? 0 : 'UD'.includes(t[0]) ? 1 : 'FB'.includes(t[0]) ? 2 : -1));
const FACE_ORDER = { R: 0, L: 1, U: 0, D: 1, F: 0, B: 1 };
const isPlainFace = t => t.length <= 2 && 'URFDLB'.includes(t[0]) && 'URFDLB'.includes(t[0]);
function allowedAfter(prev, i) {
  if (prev < 0) return true;
  if (LETTER[prev] === LETTER[i]) return false;
  if (isPlainFace(TOKENS[prev]) && isPlainFace(TOKENS[i]) && AXIS[prev] === AXIS[i] && AXIS[i] >= 0) {
    return FACE_ORDER[TOKENS[prev]] <= FACE_ORDER[TOKENS[i]];
  }
  return true;
}

const SCRAMBLE = process.argv[9] || "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const rootActual = C.reframe(C.applyAlg(C.solvedState(), SCRAMBLE), 'x2');
// The root was already reframed into the target color frame, so the search
// world starts with identity centers (the color rotation is not a search frame).
const rootFrame = FRAME.get(JSON.stringify(centersAfter('')));

let nodes = 0;
const seq = [];
const t0 = performance.now();
const sols = [];
let truncated = false;
function dfs(st, frame, g, limit, prev) {
  if (nodes >= BUDGET) { truncated = true; return false; }
  const hv = hOf(st, frame);
  if (g + hv > limit) return false;
  if (hv === 0) {
    // Only exact-length solutions that first reach the goal at `limit`.
    // Reaching the goal earlier and padding with detours is not a new solution.
    if (g > 0 && g === limit) {
      const physical = seq.map(t => toPhysical(t)).join(' ');
      const alg = cleanAlg(physical.split(/\s+/).filter(Boolean)).join(' ');
      sols.push({ alg, htm: g, mcc: +algSpeed(alg).toFixed(2) });
      if (!COLLECT) return true;
      if (sols.length >= MAXALGS) { truncated = true; return false; }
    }
    return false;
  }
  for (let i = 0; i < NM; i++) {
    if (!allowedAfter(prev, i)) continue;
    nodes++;
    const ns = C.applyMove(C.cloneState(st), MOVES[i]);
    seq.push(TOKENS[i]);
    if (dfs(ns, NEXT_FRAME[frame * NM + i], g + 1, limit, i)) { seq.pop(); return true; }
    seq.pop();
    if (nodes >= BUDGET || truncated) return false;
  }
  return false;
}

const h0 = hOf(rootActual, rootFrame);
console.log(`mode=${MODE} slots=${SLOT_A},${SLOT_B} h0=${h0} nodeBudget=${BUDGET} collect=${COLLECT}`);
for (let d = h0; d <= MAXD; d++) {
  nodes = 0; seq.length = 0; sols.length = 0; truncated = false;
  const t = performance.now();
  const ok = dfs(C.cloneState(rootActual), rootFrame, 0, d, -1);
  const ms = Math.round(performance.now() - t);
  if (COLLECT) {
    const byMcc = [...sols].sort((a, b) => a.mcc - b.mcc);
    console.log(`depth ${d}: solutions=${sols.length}${truncated ? '+' : ''} nodes=${nodes} ms=${ms} bestMcc=${sols.length ? byMcc[0].mcc : '-'}`);
    for (const s of byMcc.slice(0, 5)) console.log(`   mcc=${s.mcc} htm=${s.htm} ${s.alg}`);
    if (!truncated && d >= MAXD) break;
  } else {
    console.log(`depth ${d}: ${ok ? 'FOUND' : 'none'} nodes=${nodes} ms=${ms}`);
    if (ok) break;
  }
  if (performance.now() - t0 > 300_000) { console.log('time budget hit'); break; }
}
console.log(`total ${Math.round(performance.now() - t0)} ms`);
