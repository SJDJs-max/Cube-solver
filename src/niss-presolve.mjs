// Lightweight full-scramble NISS (Normal-Inverse Scramble Switch) presolve
// channel for Extreme mode. Probes shallow inverse-scramble setups P that form
// dense pseudo-blocks on S^-1, then bridges S -> target(P) so A + P^-1 yields
// genuine forward XCross / XXCross / XXXCross roots on S that pass all standard
// physical checkpoints.
import * as C from './cube.mjs';
import * as S from './solver.mjs';
import { centersSolved } from './centers.mjs';
import { COLOR_ROT } from './orientation.mjs';
import { crossSolved, effectivePreFaces, solvedMask, popcount, tokensOf, allowedAlgorithm } from './search-task.mjs';

const CROSS_EDGES = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
const FACE_AXIS = { R: 0, L: 0, U: 1, D: 1, F: 2, B: 2 };
const FACE_ORDER = { R: 0, L: 1, U: 0, D: 1, F: 0, B: 1 };

function crossEdgeCount(st) {
  let n = 0;
  for (let i = 0; i < 4; i++) {
    const e = CROSS_EDGES[i];
    if (st.epos[e] === e && st.erot[e] === 0) n++;
  }
  return n;
}

// Score how much Cross + F2L pair structure exists on the inverse state.
function inverseBlockScore(st) {
  const ce = crossEdgeCount(st);
  const pairs = popcount(solvedMask(st));
  // Bonus for adjacent/formed corner-edge pairs even if D cross isn't complete yet.
  return ce * 2 + pairs * 4;
}

// Probe shallow (1..2 move) inverse setups P on S^-1 that maximize block density.
function collectInversePremoves(invState, moves, maxSeeds = 10) {
  const baseScore = inverseBlockScore(invState);
  const scored = [];
  const moveObjs = moves.map(t => C.MOVES.get(t));

  for (let i = 0; i < moves.length; i++) {
    const t1 = moves[i];
    const st1 = C.applyMove(C.cloneState(invState), moveObjs[i]);
    const sc1 = inverseBlockScore(st1);
    if (sc1 > baseScore && sc1 >= 4) scored.push({ alg: t1, len: 1, score: sc1 });
    for (let j = 0; j < moves.length; j++) {
      const t2 = moves[j];
      if (t2[0] === t1[0]) continue;
      if (FACE_AXIS[t1[0]] === FACE_AXIS[t2[0]] && FACE_ORDER[t1[0]] > FACE_ORDER[t2[0]]) continue;
      const st2 = C.applyMove(C.cloneState(st1), moveObjs[j]);
      const sc2 = inverseBlockScore(st2);
      if (sc2 >= Math.max(baseScore + 3, 6)) scored.push({ alg: `${t1} ${t2}`, len: 2, score: sc2 - 0.35 });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.len - b.len);
  return scored.slice(0, maxSeeds);
}

/**
 * Sliced generator producing NISS-discovered forward roots on `state`.
 * Each yielded root is physically verified on `state` and respects `preFaces`
 * and `preMaxDepth`.
 */
export function* nissPresolveRoots(state, minPairs, task) {
  const preFaces = effectivePreFaces(task);
  const moves = S.FACE_TOKENS.filter(t => allowedAlgorithm(t, preFaces));
  if (!moves.length) return;
  const limit = Math.min(task.preMaxDepth, task.maxHtm || Infinity);
  if (limit < 3) return;

  const invState = C.invertState(state);
  const premoves = collectInversePremoves(invState, moves, 8);
  if (!premoves.length) return;

  const moveObjs = moves.map(t => C.MOVES.get(t));
  const inspection = COLOR_ROT[task.color];
  const seen = new Set();
  const minK = Math.max(1, Math.min(3, minPairs || 1));

  // Build a tiny 2-move forward neighborhood around S once (<= 325 states)
  // and collide it with 2-move reverse neighborhoods around each P-shifted goal.
  // Actually: testing S * A * P^-1 directly via a bounded 3-move DFS from S
  // guided by crossDist(S * A * P^-1) is super fast and needs zero extra tables!
  for (const pm of premoves) {
    const suffixAlg = C.invertAlg(pm.alg);
    if (!allowedAlgorithm(suffixAlg, preFaces)) continue;
    const suffixMoves = suffixAlg.split(' ').map(t => C.MOVES.get(t));
    const maxForward = Math.min(4, limit - pm.len);
    if (maxForward < 1) continue;

    let nodes = 0;
    const path = [];
    const found = [];
    const nodeCap = 2600;

    const dfs = (cur, depth, maxD, prevFace) => {
      if (nodes >= nodeCap || found.length >= 4) return;
      nodes++;
      if (depth === maxD) {
        const end = C.cloneState(cur);
        for (let k = 0; k < suffixMoves.length; k++) C.applyMove(end, suffixMoves[k]);
        if (!crossSolved(end)) return;
        const mask = solvedMask(end);
        const kCount = popcount(mask);
        if (kCount < minK) return;
        const rawToks = S.cleanAlg(path.concat(suffixAlg.split(' ')));
        if (rawToks.length > limit) return;
        const fullAlg = rawToks.join(' ');
        if (!fullAlg || !centersSolved(fullAlg) || !allowedAlgorithm(fullAlg, preFaces)) return;
        const key = C.stateKey(end);
        if (seen.has(key)) return;
        seen.add(key);
        const stage = `${'X'.repeat(Math.min(4, kCount))}Cross`;
        found.push({
          alg: fullAlg,
          steps: [{ stage, alg: fullAlg, source: 'niss-presolve' }],
          state: end,
          mask,
          k: Math.min(4, kCount),
          frame: 0,
          inspection,
          origin: 'niss',
        });
        return;
      }
      // Fast lower-bound prune on last move: crossDist after applying suffix
      if (depth === maxD - 1) {
        const chk = C.cloneState(cur);
        for (let k = 0; k < suffixMoves.length; k++) C.applyMove(chk, suffixMoves[k]);
        if (S.crossDist(chk) > 1 + pm.len) return;
      }
      for (let i = 0; i < moves.length; i++) {
        const t = moves[i], f = t[0];
        if (f === prevFace) continue;
        if (prevFace && FACE_AXIS[prevFace] === FACE_AXIS[f] && FACE_ORDER[prevFace] > FACE_ORDER[f]) continue;
        const next = C.applyMove(C.cloneState(cur), moveObjs[i]);
        path.push(t);
        dfs(next, depth + 1, maxD, f);
        path.pop();
        if (nodes >= nodeCap || found.length >= 4) return;
      }
    };

    for (let d = 1; d <= maxForward && nodes < nodeCap && found.length < 4; d++) {
      dfs(state, 0, d, '');
    }
    yield { nodes };
    for (const r of found) yield { root: r };
    if (seen.size >= 8) return;
  }
}
