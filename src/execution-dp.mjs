// Unified post-cross execution optimizer (Global 4-state Yaw + Multi-Variant
// Formula Selection + Boundary Cancellation + Cross-Stage Flow Continuity DP).
// Preserves the exact physical cube trajectory and move-set/rotation constraints.
import * as C from './cube.mjs';
import { centersSolved } from './centers.mjs';
import { logicalSteps, boundarySigFirst, boundarySigLast, maxBoundarySave, EMPTY_SIG } from './stage-boundaries.mjs';

const OPT_STAGES = new Set(['F2L', 'ZBLS', 'OLS', 'ZBLL', 'OLL', 'PLL', 'COLL', 'OLLCP', '1LLL', 'AUF', '转体']);
const YAW_TOKS = ['', 'y', 'y2', "y'"];
const YAW_POW = t => (t === 'y' ? 1 : t === 'y2' ? 2 : t === "y'" ? 3 : -1);
const SOLVED_KEY = C.stateKey(C.solvedState());
const AUF_LIST = ['', 'U', "U'", 'U2'];

function firstMoveFace(alg) {
  for (let i = 0; i < alg.length; i++) {
    const ch = alg[i];
    if (ch !== ' ') return ch;
  }
  return '';
}

function lastMoveFace(alg) {
  for (let i = alg.length - 1; i >= 0; i--) {
    const ch = alg[i];
    if (ch !== ' ' && ch !== "'" && ch !== '2') return ch;
  }
  return '';
}

// Smoothness heuristic between adjacent stage boundary moves (when rotationless
// and not cancelling). Rewards RU->RU / LU->LU flow and nudges away from
// regrip-heavy F/B/D -> opposite-hand transitions.
function flowTransitionCost(prevFace, nextFace) {
  if (!prevFace || !nextFace) return 0;
  const p = prevFace.toUpperCase(), n = nextFace.toUpperCase();
  if ((p === 'R' || p === 'U') && (n === 'R' || n === 'U')) return -0.15;
  if ((p === 'L' || p === 'U') && (n === 'L' || n === 'U')) return -0.15;
  if ((p === 'F' || p === 'B') && (n === 'B' || n === 'D')) return 0.35;
  if (p === 'B' || n === 'B') return 0.2;
  return 0;
}

// Lookup physically identical alternative formulas for terminal LL stages
// (ZBLL / PLL / 1LLL) without changing any downstream piece or AUF.
function sameStateLLAlts(stage, bodyAlg, tables, llKey, faces) {
  if (!tables || !bodyAlg) return [];
  const table = stage === 'ZBLL' ? tables.zbll
    : stage === 'PLL' ? tables.cfop?.pll
    : stage === '1LLL' ? tables.cfop?.onelll
    : null;
  if (!table) return [];
  let invSt;
  try {
    invSt = C.applyAlg(C.solvedState(), C.invertAlg(bodyAlg));
  } catch {
    return [];
  }
  const out = [];
  const seen = new Set([bodyAlg]);
  for (const pre of AUF_LIST) {
    const st = pre ? C.applyAlg(C.cloneState(invSt), pre) : invSt;
    const list = table.get(llKey(st));
    if (!list || !list.length) continue;
    for (let i = 0; i < list.length && out.length < 4; i++) {
      const m = list[i];
      if (!m || !m.alg || m.rot) continue;
      if (faces) {
        let ok = true;
        for (const f of m.faces) if (!faces.has(f)) { ok = false; break; }
        if (!ok) continue;
      }
      const cand = pre ? `${pre} ${m.alg}` : m.alg;
      if (seen.has(cand)) continue;
      if (!centersSolved(cand)) continue;
      const check = C.applyAlg(C.cloneState(invSt), cand);
      if (C.stateKey(check) === SOLVED_KEY) {
        seen.add(cand);
        out.push(cand);
      }
    }
  }
  return out;
}

export function optimizeExecutionVariants(result, options = {}, helpers, tables = null) {
  if (!result || !result.steps || !result.steps.length) return [];
  const { conjAlg, mccOf, htmOf, cleanSteps, scoreExecution, boundaryExecution, stageRotationLimited, isRot, rotCount, llKey } = helpers;
  const steps = logicalSteps(result.steps);
  let startIdx = steps.length;
  while (startIdx > 0) {
    const s = steps[startIdx - 1];
    if (!OPT_STAGES.has(s.stage) || s.userPrefix || s.opening || s.correction || s.source === 'keyhole-presolve') break;
    if (s.stage === '转体' && s.alg.split(/\s+/).filter(Boolean).some(t => YAW_POW(t) < 0)) break;
    startIdx--;
  }
  const suffixRaw = steps.slice(startIdx);
  if (!suffixRaw.length) return [];

  const prefix = steps.slice(0, startIdx);
  let prefixRot = 0;
  let prefixLastAlg = '';
  for (const s of prefix) {
    const toks = s.alg.split(/\s+/).filter(Boolean);
    if (!s.userPrefix) prefixRot += rotCount(toks);
    if (toks.length) prefixLastAlg = s.alg;
  }
  const prefixLastSig = prefixLastAlg ? boundarySigLast(prefixLastAlg) : EMPTY_SIG;
  const prefixLastFace = prefixLastAlg ? lastMoveFace(prefixLastAlg) : '';

  // Normalize suffix steps into pure bodies with original absolute yaw grips,
  // enriching LL stages with verified physically identical formula variants.
  const items = [];
  let curYaw = 0;
  for (const s of suffixRaw) {
    const toks = s.alg.split(/\s+/).filter(Boolean);
    if (!toks.length) continue;
    if (s.stage === '转体') {
      for (const t of toks) { const p = YAW_POW(t); if (p >= 0) curYaw = (curYaw + p) & 3; }
      continue;
    }
    let a = 0, b = toks.length, leadY = 0, trailY = 0;
    while (a < b && YAW_POW(toks[a]) >= 0) leadY = (leadY + YAW_POW(toks[a++])) & 3;
    while (b > a && YAW_POW(toks[b - 1]) >= 0) trailY = (trailY + YAW_POW(toks[--b])) & 3;
    const body = toks.slice(a, b);
    const origGrip = (curYaw + leadY) & 3;
    curYaw = (origGrip + trailY) & 3;
    if (!body.length) continue;

    const isAuf = s.stage === 'AUF' || body.every(t => t[0] === 'U');
    const bodyAlg0 = body.join(' ');
    const hasInnerRot = body.some(isRot);
    const fixed = !isAuf && (hasInnerRot || !centersSolved(bodyAlg0));

    // Gather base forms (original + verified table alternatives for LL stages)
    const baseBodies = [body];
    if (!isAuf && !fixed && tables && llKey) {
      const alts = sameStateLLAlts(s.stage, bodyAlg0, tables, llKey, options.faces);
      for (const alt of alts) baseBodies.push(alt.split(/\s+/).filter(Boolean));
    }

    const optionsByGrip = [[], [], [], []];
    const seenByGrip = [new Set(), new Set(), new Set(), new Set()];
    for (const base of baseBodies) {
      for (let g = 0; g < 4; g++) {
        if (fixed && g !== origGrip) continue;
        let rew;
        if (isAuf || g === origGrip) {
          rew = base;
        } else {
          const d = (g - origGrip + 4) & 3;
          rew = conjAlg(base, (4 - d) & 3);
          if (!rew) continue;
        }
        if (options.faces && rew.some(t => !isRot(t) && !options.faces.has(t[0]))) continue;
        const alg = rew.join(' ');
        if (seenByGrip[g].has(alg)) continue;
        seenByGrip[g].add(alg);
        const htm = htmOf(rew);
        const mcc = alg ? mccOf(alg, rew) : 0;
        let innerRot = 0;
        for (let k = 0; k < rew.length; k++) if (isRot(rew[k])) innerRot++;
        optionsByGrip[g].push({
          body: rew,
          alg,
          htm,
          mcc,
          innerRot,
          firstSig: boundarySigFirst(alg),
          lastSig: boundarySigLast(alg),
          firstFace: firstMoveFace(alg),
          lastFace: lastMoveFace(alg),
        });
      }
    }
    if (!optionsByGrip.some(list => list.length)) return [];
    items.push({ step: s, origGrip, isAuf, optionsByGrip });
  }
  if (!items.length || !items.some(it => !it.isAuf)) return [];

  const maxRot = options.maxRot ?? 4;
  const isMcc = options.objective === 'mcc';
  const cancelWeight = isMcc ? 1.4 : 3.2;

  // DP: beam of top 3 paths per yaw grip (0..3) at each step.
  let states = [
    [{ grip: 0, rot: prefixRot, cost: 0, lastSig: prefixLastSig, lastFace: prefixLastFace, choices: [] }],
    [], [], [],
  ];
  for (const it of items) {
    const nextStates = [[], [], [], []];
    for (let prevG = 0; prevG < 4; prevG++) {
      const bucket = states[prevG];
      for (let bi = 0; bi < bucket.length; bi++) {
        const st = bucket[bi];
        for (let g = 0; g < 4; g++) {
          const opts = it.optionsByGrip[g];
          if (!opts.length) continue;
          const delta = it.isAuf ? 0 : (g - prevG + 4) & 3;
          const nextGrip = it.isAuf ? prevG : g;
          const rotCost = delta === 0 ? 0 : delta === 2 ? 3.5 : 1.0;
          for (let oi = 0; oi < opts.length; oi++) {
            const opt = opts[oi];
            const addRot = (delta ? 1 : 0) + opt.innerRot;
            if (st.rot + addRot > maxRot) continue;
            if (delta && opt.innerRot && stageRotationLimited(it.step)) continue;
            const save = delta === 0 ? maxBoundarySave(st.lastSig, opt.firstSig) : 0;
            const flow = delta === 0 && save === 0 ? flowTransitionCost(st.lastFace, opt.firstFace) : 0;
            const stepCost = isMcc ? opt.mcc : (opt.htm * 2.4 + opt.mcc * 0.25);
            const cost = st.cost + rotCost + stepCost + flow - save * cancelWeight;
            nextStates[nextGrip].push({
              grip: nextGrip,
              rot: st.rot + addRot,
              cost,
              lastSig: opt.lastSig,
              lastFace: opt.lastFace,
              choices: st.choices.concat({ delta, alg: opt.alg, step: it.step }),
            });
          }
        }
      }
    }
    for (let g = 0; g < 4; g++) {
      if (nextStates[g].length > 3) {
        nextStates[g].sort((a, b) => a.cost - b.cost || a.rot - b.rot);
        nextStates[g].length = 3;
      }
    }
    states = nextStates;
  }

  const allPaths = states.flat().sort((a, b) => a.cost - b.cost || a.rot - b.rot);
  if (!allPaths.length) return [];
  const origSig = steps.map(s => s.alg).join(' | ');
  const seen = new Set([origSig]);
  const out = [];
  for (const p of allPaths) {
    const rebuilt = prefix.slice();
    for (const c of p.choices) {
      const rotTok = YAW_TOKS[c.delta];
      const alg = rotTok ? (c.alg ? rotTok + ' ' + c.alg : rotTok) : c.alg;
      rebuilt.push({ ...c.step, alg });
    }
    const cleaned = cleanSteps(rebuilt);
    const sig = cleaned.map(s => s.alg).join(' | ');
    if (!seen.has(sig)) {
      seen.add(sig);
      const scored = scoreExecution(cleaned, options);
      if (scored) out.push(scored);
    }
    const joined = boundaryExecution(cleaned, options);
    if (joined) {
      const jsig = joined.steps.map(s => s.alg).join(' | ');
      if (!seen.has(jsig)) { seen.add(jsig); out.push(joined); }
    }
    if (out.length >= 4) break;
  }
  return out;
}
