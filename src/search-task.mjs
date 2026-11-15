import * as C from './cube.mjs';
import { COLOR_ROT, reframeState, whiteDown } from './orientation.mjs';
import { correctCenterOrientation } from './centers.mjs';

export const SLOT_PIECES = [
  { name: 'FR', c: 4, e: 8 }, { name: 'FL', c: 5, e: 9 },
  { name: 'BL', c: 6, e: 10 }, { name: 'BR', c: 7, e: 11 },
];
export const popcount = mask => ((mask & 1) !== 0) + ((mask & 2) !== 0) + ((mask & 4) !== 0) + ((mask & 8) !== 0);
export const solvedMask = st => SLOT_PIECES.reduce((mask, s, i) => mask | (st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0 ? 1 << i : 0), 0);
export const crossSolved = st => [4, 5, 6, 7].every(e => st.epos[e] === e && st.erot[e] === 0);
export const tokensOf = alg => String(alg || '').split(/\s+/).filter(Boolean);
export const isRotation = t => /^[xyz](2|')?$/.test(t);

// The single-rotation-per-step rule protects invented Cross/F2L/insertion
// macros, where a step is synthesized rather than looked up.  Whole last-layer
// formulas are table entries and may carry their own inner regrips.
// OLS tables (VLS/WV/SV/CLS) may keep an internal regrip; such steps are marked
// `internalRotation` and allowed, while invented Cross/F2L/ZBLS macros stay
// limited to one rotation per step.
const ROTATION_LIMITED_STAGES = new Set(['F2L', 'ZBLS']);
export function stageRotationLimited(step) {
  const stage = (step && step.stage) || '';
  return stage.endsWith('Cross') || ROTATION_LIMITED_STAGES.has(stage);
}
export function allowedAlgorithm(alg, faces) {
  return tokensOf(alg).every(t => C.MOVES.has(t) && (isRotation(t) || faces === null || faces === undefined || faces.has(t[0])));
}
export function normalizeTask(opts = {}) {
  const depth = Number(opts.preMaxDepth ?? opts.maxDepth ?? 12);
  return { ...opts, target: opts.target || 'full', objective: opts.objective === 'mcc' ? 'mcc' : 'htm',
    faces: opts.faces == null ? null : new Set(opts.faces),
    preMaxDepth: Number.isFinite(depth) && depth >= 1 ? Math.min(18, Math.trunc(depth)) : 12,
    maxRot: opts.maxRot ?? 4, maxHtm: opts.maxHtm ?? 0,
    xcross: opts.xcross ?? opts.k ?? 0, resultCount: Math.max(1, Math.min(50, opts.resultCount || 1)),
  };
}
export function compareResults(a, b, objective = a.objective || b.objective || 'htm') {
  return (objective === 'mcc' ? (a.mcc - b.mcc) || (a.htm - b.htm) : (a.htm - b.htm) || (a.mcc - b.mcc))
    || ((a.penalty || 0) - (b.penalty || 0))
    || String(a.inspection || '').localeCompare(String(b.inspection || ''))
    || a.steps.map(s => s.alg).join(' ').localeCompare(b.steps.map(s => s.alg).join(' '));
}

// A short, recognizable insertion grammar for computed macros. Longer and
// empty-/multi-slot insertions come from the verified library. This gate is
// independent of the score; fewer moves never legalize an arbitrary sequence.
export function humanInsertion(alg) {
  const ts = tokensOf(alg).filter(t => !isRotation(t));
  const stripU = list => { const out = list.slice(); while (out[0]?.[0] === 'U') out.shift(); while (out.at(-1)?.[0] === 'U') out.pop(); return out; };
  const body = stripU(ts);
  if (!body.length) return ts.length <= 1;
  const inv = t => C.invertAlg(t);
  const trigger = p => p.length === 3 && 'RLFBrlfb'.includes(p[0][0]) && p[1][0] === 'U' && p[2] === inv(p[0]);
  if (trigger(body)) return true;
  // Two recognized triggers with optional U setup, or the standard 4-move
  // R/U/F (and yaw-equivalent) insertion commutator.
  if (body.length === 4 && body[2] === inv(body[0]) && body[3] === inv(body[1]) &&
      'RLFB'.includes(body[0][0]) && 'URFLB'.includes(body[1][0])) return true;
  for (let i = 3; i < body.length; i++) if (trigger(stripU(body.slice(0, i))) && trigger(stripU(body.slice(i)))) return true;
  return false;
}

// Check the displayed physical execution, independently of a generator's
// internal color frame and masks. Inspection is free; execution rotations are
// counted. Return false rather than accepting an out-of-set cached result.
export function validateResult(scramble, result, opts = {}) {
  const task = normalizeTask(opts), color = result.color || opts.color || 'D';
  if (!Object.hasOwn(COLOR_ROT, color) || tokensOf(result.inspection).some(t => !isRotation(t))) return false;
  let path = [scramble, result.inspection].filter(Boolean).join(' '), previous = 0, sawRoot = false, rootPairs = 0, markedSeen = false;
  let htm = 0, rot = 0;
  for (const step of result.steps) {
    if (!allowedAlgorithm(step.alg, task.faces)) return false;
    const ts = tokensOf(step.alg), stageRot = ts.filter(isRotation).length;
    if (stageRot > 1 && stageRotationLimited(step)) return false;
    htm += ts.filter(t => !isRotation(t)).length; rot += stageRot;
    path = [path, step.alg].filter(Boolean).join(' ');
    const normalized = reframeState(C.applyAlg(C.solvedState(), correctCenterOrientation(path)), COLOR_ROT[color]);
    if (step.stage.endsWith('Cross') || step.stage === 'F2L' || step.stage === 'ZBLS') {
      const mask = solvedMask(normalized);
      if (!crossSolved(normalized) || (mask & previous) !== previous) return false;
      if (step.stage.endsWith('Cross')) {
        const required = result.preSolvePairs ?? Math.max(0, task.xcross);
        if (popcount(mask) < required || ts.filter(t => !isRotation(t)).length > task.preMaxDepth || !whiteDown(color, path)) return false;
        sawRoot = true;
        rootPairs = popcount(mask);
      }
      if (step.stage === 'F2L') {
        if (mask === previous) return false;
        if (step.marked && (ts.filter(t => !isRotation(t)).length > 4 || ts.every(isRotation))) return false;
        if (step.marked) markedSeen = true;
        // The human-insertion grammar is a display heuristic, not a validity
        // check: a short computed insertion that already passes the physical
        // checks (cross intact, new pair completed) is still a legal solve.
        // Keep the heuristic for longer macros only.
        const shortInsertion = ts.filter(t => !isRotation(t)).length <= 5;
        if (task.humanF2L && !step.marked && step.source !== 'f2l-library' && !humanInsertion(step.alg) && step.source !== 'recognized-variant' && !shortInsertion) return false;
      }
      previous = mask;
    }
  }
  if (rot > task.maxRot || (task.maxHtm > 0 && htm > task.maxHtm)) return false;
  const final = reframeState(C.applyAlg(C.solvedState(), correctCenterOrientation(path)), COLOR_ROT[color]);
  const initial = reframeState(C.applyAlg(C.solvedState(), scramble), COLOR_ROT[color]);
  const required = Math.max(0, result.preSolvePairs ?? task.xcross);
  if (!sawRoot && !(crossSolved(initial) && popcount(solvedMask(initial)) >= required)) return false;
  if (task.xcrossMarked && !markedSeen && (sawRoot ? rootPairs : popcount(solvedMask(initial))) < required + 1) return false;
  if (task.target === 'cross') return crossSolved(final) && popcount(solvedMask(final)) >= Math.max(0, result.preSolvePairs ?? task.xcross)
    && (!task.xcrossMarked || result.steps.some(s => s.marked) || popcount(solvedMask(final)) >= task.xcross + 1) && whiteDown(color, path);
  if (task.target === 'f2l') {
    return crossSolved(final) && solvedMask(final) === 15 && (sawRoot || (crossSolved(initial) && popcount(solvedMask(initial)) >= Math.max(0, task.xcross)));
  }
  return C.isSolved(C.applyAlg(C.solvedState(), correctCenterOrientation(path)));
}
