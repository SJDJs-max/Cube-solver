// Direct bounded XC/XXC search with face, wide and slice moves. Cube-center
// orientation is part of the state; rotations are free in the move metric.
// Pair pattern databases are built with the full move set, so their distances
// are lower bounds even when a user restricts allowed moves.
import * as C from './cube.mjs';
import { centersAfter, correctCenterOrientation } from './centers.mjs';

const CROSS = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
const SLOTS = [
  { name: 'FR', c: C.CORNER.DFR, e: C.EDGE.FR }, { name: 'FL', c: C.CORNER.DLF, e: C.EDGE.FL },
  { name: 'BL', c: C.CORNER.DBL, e: C.EDGE.BL }, { name: 'BR', c: C.CORNER.DRB, e: C.EDGE.BR },
];
const COLOR_ROT = { U: 'x2', D: '', F: "x'", B: 'x', R: 'z', L: "z'" };
const TOKENS = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]));
const MOVES = TOKENS.map(t => C.MOVES.get(t));
const NM = TOKENS.length;
const INV = t => t.endsWith('2') ? t : t.endsWith("'") ? t.slice(0, -1) : t + "'";
const ORI = [], FRAME = new Map(), NEXT_FRAME = [];
const queue = [''];
for (let i = 0; i < queue.length; i++) {
  const seq = queue[i], key = JSON.stringify(centersAfter(seq));
  if (FRAME.has(key)) continue;
  FRAME.set(key, ORI.length); ORI.push(seq);
  for (const r of ['x', 'x2', "x'", 'y', 'y2', "y'", 'z', 'z2', "z'"]) queue.push([seq, r].filter(Boolean).join(' '));
}
for (const seq of ORI) for (const t of TOKENS) NEXT_FRAME.push(FRAME.get(JSON.stringify(centersAfter([seq, t].filter(Boolean).join(' ')))));
const NORMAL_MOVES = new Map();
for (let f = 0; f < ORI.length; f++) for (let m = 0; m < NM; m++) {
  const next = NEXT_FRAME[f * NM + m];
  const alg = [ORI[f], TOKENS[m], C.invertAlg(ORI[next])].filter(Boolean).join(' ');
  NORMAL_MOVES.set(C.stateKey(C.applyAlg(C.solvedState(), alg)), alg.split(/\s+/).filter(Boolean).map(t => C.MOVES.get(t)));
}
const NORM_MOVES = [...NORMAL_MOVES.values()];
const COORDS = new Map(), DISTANCES = new Map(), JOINT = new Map();
function pieceCoords(kind, piece) {
  const key = `${kind}${piece}`;
  if (COORDS.has(key)) return COORDS.get(key);
  const positions = kind === 'c' ? 'pc' : 'pe';
  const indices = new Int16Array((kind === 'c' ? 8 : 12) * 24).fill(-1);
  const states = [[piece, 0]]; indices[piece * 24] = 0;
  for (let i = 0; i < states.length; i++) for (const mv of MOVES) {
    const [pos, rot] = states[i], np = mv[positions][pos], nr = np === pos ? rot : mv.pr[rot], idx = np * 24 + nr;
    if (indices[idx] === -1) { indices[idx] = states.length; states.push([np, nr]); }
  }
  if (states.length !== 24) throw new Error(`unexpected piece coordinates: ${key} ${states.length}`);
  const next = new Uint8Array(24 * NM);
  states.forEach(([pos, rot], i) => MOVES.forEach((mv, m) => {
    const np = mv[positions][pos], nr = np === pos ? rot : mv.pr[rot];
    next[i * NM + m] = indices[np * 24 + nr];
  }));
  const applyPiece = (pos, rot, moves) => {
    for (const mv of moves) { const np = mv[positions][pos]; if (np !== pos) rot = mv.pr[rot]; pos = np; }
    return indices[pos * 24 + rot];
  };
  const normMoves = new Uint8Array(24 * NORM_MOVES.length);
  for (let i = 0; i < 24; i++) for (let m = 0; m < NORM_MOVES.length; m++) normMoves[i * NORM_MOVES.length + m] = applyPiece(...states[i], NORM_MOVES[m]);
  const normalize = new Uint8Array(ORI.length * 24);
  for (let f = 0; f < ORI.length; f++) {
    const inverse = C.invertAlg(ORI[f]).split(/\s+/).filter(Boolean).map(t => C.MOVES.get(t));
    for (let i = 0; i < 24; i++) normalize[f * 24 + i] = applyPiece(...states[i], inverse);
  }
  const data = { kind, piece, indices, next, normMoves, normalize };
  COORDS.set(key, data); return data;
}
function pattern(a, b) {
  const key = `${a.kind}${a.piece}|${b.kind}${b.piece}`;
  if (DISTANCES.has(key)) return DISTANCES.get(key);
  const dist = new Uint8Array(24 * 24 * 24).fill(255), todo = new Uint16Array(dist.length);
  let head = 0, tail = 0;
  const coord = (st, p) => p.indices[(p.kind === 'c' ? st.cpos[p.piece] : st.epos[p.piece]) * 24 + (p.kind === 'c' ? st.crot[p.piece] : st.erot[p.piece])];
  for (let f = 0; f < ORI.length; f++) {
    const st = C.applyAlg(C.solvedState(), ORI[f]);
    const index = (f * 24 + coord(st, a)) * 24 + coord(st, b);
    if (dist[index] === 255) { dist[index] = 0; todo[tail++] = index; }
  }
  while (head < tail) {
    const idx = todo[head++], b0 = idx % 24, a0 = Math.floor(idx / 24) % 24, f = Math.floor(idx / 576), d = dist[idx] + 1;
    for (let m = 0; m < NM; m++) {
      const next = (NEXT_FRAME[f * NM + m] * 24 + a.next[a0 * NM + m]) * 24 + b.next[b0 * NM + m];
      if (dist[next] === 255) { dist[next] = d; todo[tail++] = next; }
    }
  }
  const data = { a, b, dist, coord }; DISTANCES.set(key, data); return data;
}
function value(st, frame, table) {
  const a = table.coord(st, table.a), b = table.coord(st, table.b);
  return table.dist[(frame * 24 + a) * 24 + b];
}
// A pair plus two cross edges, projected into the current center frame. The
// complete normalized move set is closed under rotations and all actions cost
// one, so these distances remain admissible with wide/slice moves.
function jointPattern(slot, group) {
  const key = `${slot}:${group}`;
  if (JOINT.has(key)) return JOINT.get(key);
  const sl = SLOTS[slot], edges = group ? CROSS.slice(2) : CROSS.slice(0, 2);
  const pieces = [pieceCoords('e', edges[0]), pieceCoords('e', edges[1]), pieceCoords('c', sl.c), pieceCoords('e', sl.e)];
  const size = 24 ** 4, dist = new Uint8Array(size).fill(255), todo = new Uint32Array(size);
  let head = 0, tail = 1; dist[0] = 0; todo[0] = 0;
  while (head < tail) {
    const idx = todo[head++], a = Math.floor(idx / 13824), b = Math.floor(idx / 576) % 24, c = Math.floor(idx / 24) % 24, d = idx % 24;
    const depth = dist[idx] + 1;
    for (let m = 0; m < NORM_MOVES.length; m++) {
      const n = ((pieces[0].normMoves[a * NORM_MOVES.length + m] * 24 + pieces[1].normMoves[b * NORM_MOVES.length + m]) * 24 + pieces[2].normMoves[c * NORM_MOVES.length + m]) * 24 + pieces[3].normMoves[d * NORM_MOVES.length + m];
      if (dist[n] === 255) { dist[n] = depth; todo[tail++] = n; }
    }
  }
  const result = { pieces, dist }; JOINT.set(key, result); return result;
}
function jointValue(st, frame, table) {
  let idx = 0;
  for (const p of table.pieces) {
    const pos = p.kind === 'c' ? st.cpos[p.piece] : st.epos[p.piece];
    const rot = p.kind === 'c' ? st.crot[p.piece] : st.erot[p.piece];
    idx = idx * 24 + p.normalize[frame * 24 + p.indices[pos * 24 + rot]];
  }
  return table.dist[idx];
}
function normalized(st, frame) { return C.applyAlg(C.cloneState(st), C.invertAlg(ORI[frame])); }
function solvedPair(st, s) { return st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0; }
function crossSolved(st) { return CROSS.every(e => st.epos[e] === e && st.erot[e] === 0); }

export function inspectPreSolve(scramble, inspection, alg, color) {
  if (!Object.hasOwn(COLOR_ROT, color)) throw new Error('未知底色');
  const normalize = text => String(text || '').split(/\s+/).filter(Boolean).map(t => t.replace(/(?:2'|'2)$/, '2')).join(' ');
  scramble = normalize(scramble); inspection = normalize(inspection); alg = normalize(alg);
  if (!alg) throw new Error('请输入要检查的预解');
  const rotationTokens = C.parseAlg(inspection);
  if (rotationTokens.some(t => !'xyz'.includes(t[0]))) throw new Error('观察转体只能包含 x、y、z');
  const tokens = C.parseAlg(alg), path = [scramble, inspection, alg].filter(Boolean).join(' ');
  const correction = correctCenterOrientation(path).slice(path.length).trim();
  const st = C.reframe(C.applyAlg(C.applyAlg(C.solvedState(), path), correction), COLOR_ROT[color]);
  const pairs = SLOTS.filter(s => solvedPair(st, s)).map(s => s.name);
  return { cross: crossSolved(st), pairs, htm: tokens.filter(t => !'xyz'.includes(t[0])).length, rotations: tokens.filter(t => 'xyz'.includes(t[0])).length, wideOrSlice: tokens.filter(t => 'rulbfdMES'.includes(t[0])) };
}

export function widePreSolveLowerBound(st, mask = 0) {
  const edges = CROSS.map(e => pieceCoords('e', e)), tables = [];
  for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) tables.push(pattern(edges[a], edges[b]));
  for (let i = 0; i < 4; i++) if (mask & (1 << i)) tables.push(pattern(pieceCoords('c', SLOTS[i].c), pieceCoords('e', SLOTS[i].e)));
  const frame = FRAME.get(JSON.stringify(centersAfter('')));
  const joint = [];
  for (let i = 0; i < 4; i++) if (mask & (1 << i)) for (let group = 0; group < 2; group++) joint.push(jointPattern(i, group));
  return Math.max(...tables.map(t => value(st, frame, t)), ...joint.map(t => jointValue(st, frame, t)));
}

export function enumerateWidePreSolve(root, opts = {}) {
  const k = Math.max(0, Math.min(4, opts.k || 0)), maxDepth = opts.maxDepth ?? 6 + 3 * k;
  // Exhaustive mode enumerates action sequences, not just distinct states.
  // The legacy solver remains budgeted until its integration is redesigned.
  const exhaustive = opts.exhaustive === true;
  const nodeLimit = exhaustive ? Infinity : Math.max(1, opts.nodeLimit ?? 200000);
  const maxResults = exhaustive ? Infinity : Math.max(1, opts.maxResults ?? 24);
  const maxRot = opts.maxRot ?? (exhaustive ? Infinity : 4), faces = opts.faces || null;
  const allowed = TOKENS.map((t, i) => !faces || faces.has(t[0]) ? i : -1).filter(i => i >= 0);
  const edges = CROSS.map(e => pieceCoords('e', e));
  const crossPatterns = [];
  for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) crossPatterns.push(pattern(edges[a], edges[b]));
  const pairPatterns = SLOTS.map(s => pattern(pieceCoords('c', s.c), pieceCoords('e', s.e)));
  const jointPatterns = k ? SLOTS.map((_, s) => [jointPattern(s, 0), jointPattern(s, 1)]) : [];
  const roots = [], rootKeys = [], signatures = new Map(), counts = { nodes: 0, maxDepth, lastDepth: -1, completedDepth: -1, nodeLimit, stopped: 'depth', framesTried: 0, rotationsFiltered: 0, solutions: 0, candidatesSeen: 0 };
  const paths = [];
  const combos = [];
  for (let mask = 0; mask < 16; mask++) if ([0, 1, 2, 3].filter(i => mask & (1 << i)).length === k) combos.push(mask);
  const frameStarts = opts.frameIndexes ? opts.frameIndexes.map(i => ORI[i]).filter(s => s !== undefined) : opts.allFrames === false ? [''] : ORI;
  const estimate = (st, frame, mask) => {
    let h = 0;
    for (const t of crossPatterns) h = Math.max(h, value(st, frame, t));
    for (let i = 0; i < 4; i++) if (mask & (1 << i)) {
      h = Math.max(h, value(st, frame, pairPatterns[i]));
      for (const t of jointPatterns[i]) h = Math.max(h, jointValue(st, frame, t));
    }
    return h;
  };
  const emit = (st, frame, mask, start) => {
    const ending = C.invertAlg(ORI[frame]);
    const alg = [start, ...paths, ending].filter(Boolean).join(' ');
    const toks = alg.split(/\s+/).filter(Boolean);
    const rotations = toks.filter(t => 'xyz'.includes(t[0])).length;
    if (rotations > maxRot) { counts.rotationsFiltered++; return; }
    const s = normalized(st, frame);
    if (!crossSolved(s) || SLOTS.some((sl, i) => (mask & (1 << i)) && !solvedPair(s, sl))) return;
    counts.candidatesSeen++;
    if (exhaustive) {
      // A path may solve more than k slots. Emit only for its first matching
      // mask, without retaining every previously seen action sequence.
      const solvedMask = SLOTS.reduce((bits, slot, i) => bits | (solvedPair(s, slot) ? 1 << i : 0), 0);
      if (mask !== combos.find(m => (m & solvedMask) === m)) return;
      const candidate = { alg, inspection: start, moves: paths.join(' '), toks: toks.map(t => C.MOVES.get(t)), htm: paths.length, mask, crossKind: k, directWide: true };
      counts.solutions++;
      if (opts.collect !== false) roots.push(candidate);
      opts.onCandidate?.(candidate);
      return;
    }
    const key = `${mask}|${C.stateKey(s)}`;
    const quality = paths.length * 10 + rotations;
    const previous = signatures.get(key);
    if (previous && previous.quality <= quality) return;
    const candidate = { alg, toks: toks.map(t => C.MOVES.get(t)), htm: paths.length, mask, crossKind: k, directWide: true };
    let index = previous?.index;
    if (index === undefined && roots.length >= maxResults) {
      if (!opts.searchBeyondCandidates || roots.some(r => r.htm === candidate.htm)) return;
      const depthCounts = new Map();
      for (const r of roots) depthCounts.set(r.htm, (depthCounts.get(r.htm) || 0) + 1);
      index = roots.findIndex(r => depthCounts.get(r.htm) > 1);
      if (index < 0) index = roots.findIndex(r => r.htm === Math.min(...roots.map(x => x.htm)));
      signatures.delete(rootKeys[index]);
    }
    if (index === undefined) { index = roots.length; roots.push(candidate); }
    else roots[index] = candidate;
    rootKeys[index] = key;
    signatures.set(key, { index, quality });
  };
  const full = () => !opts.searchBeyondCandidates && roots.length >= maxResults;
  for (let depth = 0; depth <= maxDepth && counts.nodes < nodeLimit && !full(); depth++) {
    counts.lastDepth = depth;
    for (const start of frameStarts) {
      const rotations = start.split(/\s+/).filter(Boolean).length;
      if (rotations > maxRot) continue;
      const frame = FRAME.get(JSON.stringify(centersAfter(start)));
      const initial = C.applyAlg(C.cloneState(root), start);
      counts.framesTried++;
      for (const mask of combos) {
        const dfs = (st, frameId, remaining, previous) => {
          if (counts.nodes >= nodeLimit || full()) return;
          counts.nodes++;
          if (exhaustive && opts.onProgress && counts.nodes % 100000 === 0) opts.onProgress({ ...counts });
          const h = estimate(st, frameId, mask);
          if (h === 255 || h > remaining) return;
          if (remaining === 0) { if (h === 0) emit(st, frameId, mask, start); return; }
          for (const i of allowed) {
            const token = TOKENS[i];
            // Optional diagnostic: follow a supplied prefix through this same DFS.
            if (opts.tracePath && token !== opts.tracePath[paths.length]) continue;
            if (!exhaustive && token[0] === previous) continue;
            const next = C.applyMove(C.cloneState(st), MOVES[i]);
            paths.push(token);
            dfs(next, NEXT_FRAME[frameId * NM + i], remaining - 1, token[0]);
            paths.pop();
            if (counts.nodes >= nodeLimit || full()) return;
          }
        };
        dfs(initial, frame, depth, '');
        if (counts.nodes >= nodeLimit || full()) break;
      }
      if (counts.nodes >= nodeLimit || full()) break;
    }
    if (counts.nodes < nodeLimit && !full()) {
      counts.completedDepth = depth;
      if (exhaustive) opts.onProgress?.({ ...counts });
    }
  }
  if (!exhaustive) counts.solutions = roots.length;
  if (counts.nodes >= nodeLimit) counts.stopped = 'nodes';
  else if (full()) counts.stopped = 'candidates';
  return { roots, diagnostics: counts };
}
