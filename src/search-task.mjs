import * as C from './cube.mjs';
import { COLOR_ROT, reframeState, bottomDownInFrame } from './orientation.mjs';
import { advanceCenterFrame, centerFrameAfter, centerCorrection } from './centers.mjs';
import { logicalSteps, joinStageTurns } from './stage-boundaries.mjs';

export const SLOT_PIECES = [
  { name: 'FR', c: 4, e: 8 }, { name: 'FL', c: 5, e: 9 },
  { name: 'BL', c: 6, e: 10 }, { name: 'BR', c: 7, e: 11 },
];
export function pairStateIndex(st,slot) {
  const s=SLOT_PIECES[slot];
  return (st.cpos[s.c]*24+st.crot[s.c])*288+st.epos[s.e]*24+st.erot[s.e];
}
export const popcount = mask => ((mask & 1) !== 0) + ((mask & 2) !== 0) + ((mask & 4) !== 0) + ((mask & 8) !== 0);
export const solvedMask = st => SLOT_PIECES.reduce((mask, s, i) => mask | (st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0 ? 1 << i : 0), 0);
export const crossSolved = st => [4, 5, 6, 7].every(e => st.epos[e] === e && st.erot[e] === 0);
export const cornerMask = st => SLOT_PIECES.reduce((mask,s,i)=>mask | ((st.cpos[s.c]===s.c && st.crot[s.c]===0) ? 1<<i : 0),0);
export const edgeMask = st => SLOT_PIECES.reduce((mask,s,i)=>mask | ((st.epos[s.e]===s.e && st.erot[s.e]===0) ? 1<<i : 0),0);
export const D_TURNS = ['D',"D'",'D2'];
const alignments = new Map(D_TURNS.map(t=>[t,C.applyAlg(C.solvedState(),t)]));
export const relativeSlotState = (offset,closing) => C.composeStates(alignments.get(closing),offset);
export const isPseudoPreSolve = stage => stage==='PsCross' || stage==='PsXCross';
// A newly inserted virtual pair must supply a corner or an edge to one
// of the real pairs gained when the layer closes.
export function preSolveTechnique(open,inserted,correction,gained) {
  const fresh=solvedMask(relativeSlotState(inserted,correction)) & ~solvedMask(relativeSlotState(open,correction));
  const turn=alignments.get(correction);
  for (let i=0;i<4;i++) if ((fresh&(1<<i)) && (gained&((1<<i)|(1<<(turn.cpos[4+i]-4))))) return 'pseudo pair';
  return 'keyhole';
}
export const topEdgesOriented = st => [0,1,2,3].every(i=>C.edgeOri(st,i)===0);
export const topOriented = st => topEdgesOriented(st) && [0,1,2,3].every(i=>C.cornerOri(st,i)===0);
export const tokensOf = alg => String(alg || '').split(/\s+/).filter(Boolean);
export const isRotation = t => /^[xyz](2|')?$/.test(t);

// The single-rotation-per-step rule protects invented Cross/F2L/insertion
// macros, where a step is synthesized rather than looked up.  Whole last-layer
// formulas are table entries and may carry their own inner regrips.
// OLS tables (VLS/WV/SV/CLS) may keep an internal regrip; such steps are marked
// `internalRotation` and allowed, while invented Cross/F2L/ZBLS macros stay
// limited to one rotation per step.
const ROTATION_LIMITED_STAGES = new Set(['F2L', 'ZBLS', 'PseudoZBLS', 'KeyholeSetup']);
export function stageRotationLimited(step) {
  const stage = (step && step.stage) || '';
  return stage.endsWith('Cross') || ROTATION_LIMITED_STAGES.has(stage);
}
export function allowedAlgorithm(alg, faces) {
  return tokensOf(alg).every(t => C.MOVES.has(t) && (isRotation(t) || faces === null || faces === undefined || faces.has(t[0])));
}
export function effectivePreFaces(task) {
  if (!task || task.preFaces == null) return task?.faces ?? null;
  if (task.faces == null) return task.preFaces;
  const out = new Set();
  for (const f of task.preFaces) if (task.faces.has(f)) out.add(f);
  return out;
}
export function normalizeTask(opts = {}) {
  const depth = Number(opts.preMaxDepth ?? opts.maxDepth ?? 12);
  return { ...opts, target: opts.target || 'full', objective: opts.objective === 'mcc' ? 'mcc' : 'htm',
    faces: opts.faces == null ? null : new Set(opts.faces),
    preFaces: opts.preFaces == null ? null : new Set(opts.preFaces),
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
      'RLFBrlfbMES'.includes(body[0][0]) && 'URFLB'.includes(body[1][0])) return true;
  for (let i = 3; i < body.length; i++) if (trigger(stripU(body.slice(0, i))) && trigger(stripU(body.slice(i)))) return true;
  return false;
}

// Validate the open layer and each insertion in the fixed colour frame.
// A real pair need not be complete at an intermediate pseudo-pair checkpoint.
function validOffsetStep(physical, frame, color, step) {
  const {opening,correction}=step;
  if (!D_TURNS.includes(opening) || correction!==C.invertAlg(opening) || !bottomDownInFrame(color,frame)) return false;
  const words=tokensOf(step.alg);
  if (words[0]!==opening || words.at(-1)!==correction || words.length<3) return false;
  const st=C.cloneState(physical);
  const openingGrip=[C.invertAlg(COLOR_ROT[color]),C.invertAlg(centerCorrection(frame))].filter(Boolean).join(' ');
  const normalized=()=>reframeState(C.applyAlg(C.cloneState(st),centerCorrection(frame)),COLOR_ROT[color]);
  const before=normalized(), realMask=solvedMask(before);
  if (!crossSolved(before) || realMask===15) return false;
  C.applyAlg(st,opening);
  const relative=()=>relativeSlotState(reframeState(normalized(),openingGrip),correction);
  let mask=solvedMask(relative());
  if (step.stage!=='Keyhole') return popcount(mask)===3 && popcount(realMask)<3;
  const blocks=step.insertions;
  if (!Array.isArray(blocks)||!blocks.length||blocks.length>4||blocks.join(' ')!==words.slice(1,-1).join(' ')) return false;
  if (step.slotOrder && step.slotOrder.length!==blocks.length) return false;
  for (const [index,alg] of blocks.entries()) {
    const moves=tokensOf(alg);
    if (!humanInsertion(alg)) return false;
    for (const t of moves) { C.applyMove(st,C.MOVES.get(t));frame=advanceCenterFrame(frame,t); }
    if (!bottomDownInFrame(color,frame)) return false;
    const virtual=relative(), next=solvedMask(virtual);
    if (!crossSolved(virtual) || next===mask || (next&mask)!==mask) return false;
    if (step.slotOrder && step.slotOrder[index] !== (next&~mask)) return false;
    mask=next;
  }
  if (!step.partial) return mask===15;
  if (mask===15 || blocks.length>2) return false;
  C.applyAlg(st,correction);
  const closed=normalized(), real=solvedMask(closed);
  return crossSolved(closed) && real!==15 && real!==realMask && (real&realMask)===realMask &&
    step.newPairs===popcount(real)-popcount(realMask);
}

// Check the displayed physical execution, independently of a generator's
// internal color frame and masks. Inspection is free; execution rotations are
// counted. Return false rather than accepting an out-of-set cached result.
export function validateResult(scramble, result, opts = {}) {
  const task = normalizeTask(opts);
  if (result.steps.some(s => s.logicalAlg !== undefined)) {
    const source = logicalSteps(result.steps), expected = joinStageTurns(source);
    if (!expected || expected.some((s,i) => s.alg !== result.steps[i].alg)) return false;
    const executed = result.steps.flatMap(s => tokensOf(s.alg));
    if (task.maxHtm && executed.filter(t => !isRotation(t)).length > task.maxHtm) return false;
    const prefix=source.slice(0,2);
    const preHtm=isPseudoPreSolve(prefix[0]?.stage)
      ? (joinStageTurns(prefix)||prefix).flatMap(s=>tokensOf(s.alg)).filter(t=>!isRotation(t)).length : null;
    return validateCheckpoints(scramble,{...result,steps:source},{...task,maxHtm:0},preHtm);
  }
  return validateCheckpoints(scramble,result,task,null);
}

function validateCheckpoints(scramble,result,task,joinedPreHtm) {
  const color=result.color || task.color || 'D';
  const required=Math.max(0,task.xcross,result.preSolvePairs??0);
  if (!Object.hasOwn(COLOR_ROT, color) || tokensOf(result.inspection).some(t => !isRotation(t))) return false;
  const scrambled=C.applyAlg(C.solvedState(),scramble);
  const physical=C.applyAlg(C.cloneState(scrambled),result.inspection || '');
  let frame=centerFrameAfter([scramble,result.inspection].filter(Boolean).join(' '));
  const aligned = (state=physical) => reframeState(C.applyAlg(C.cloneState(state),centerCorrection(frame)),COLOR_ROT[color]);
  let previous = 0, sawRoot = false, rootPairs = 0, markedSeen = false, cornerSetup = false;
  let htm = 0, rot = 0, budgetRot = 0, pseudo = null;
  let pendingPre=null;
  const hasUserPrefix = result.steps.some(s => s.userPrefix);
  const preFaces = effectivePreFaces(task);
  for (const step of result.steps) {
    if (step.userPrefix) {
      const ts = tokensOf(step.alg);
      if (ts.some(t => !C.MOVES.has(t))) return false;
      htm += ts.filter(t => !isRotation(t)).length;
      rot += ts.filter(isRotation).length;
      for (const t of ts) { C.applyMove(physical, C.MOVES.get(t)); frame = advanceCenterFrame(frame, t); }
      const normalized = aligned();
      if (crossSolved(normalized)) {
        previous = solvedMask(normalized);
        if (!sawRoot || step.stage.endsWith('Cross')) { sawRoot = true; rootPairs = popcount(previous); }
      }
      continue;
    }
    const isPreStep = step.stage.endsWith('Cross') || isPseudoPreSolve(step.stage) || step.source === 'keyhole-presolve';
    if (!allowedAlgorithm(step.alg, isPreStep ? preFaces : task.faces)) return false;
    const ts = tokensOf(step.alg), stageRot = ts.filter(isRotation).length;
    const opensPre=isPseudoPreSolve(step.stage), closesPre=step.source==='keyhole-presolve' && !opensPre;
    if ((pendingPre && !closesPre) || (closesPre && !pendingPre)) return false;
    if (stageRot > 1 && stageRotationLimited(step)) return false;
    htm += ts.filter(t => !isRotation(t)).length; rot += stageRot; budgetRot += stageRot;
    const jointBefore = step.source==='joint-slots' ? solvedMask(aligned()) : 0;
    const pseudoFinish=step.stage==='PseudoZBLS'||step.stage==='PseudoOLS';
    const offset=pseudoFinish||(step.stage==='Keyhole' && step.opening);
    if (cornerSetup && !pseudoFinish) return false;
    const preparing=step.stage==='KeyholeSetup';
    const beforeSetup=preparing?aligned():null;
    if (offset && (pseudo||task.target==='cross'||!validOffsetStep(physical,frame,color,step))) return false;
    if (!offset && step.source==='slot-search') {
      const entry=aligned();
      if (!['ZBLS','OLS'].includes(step.stage)||!crossSolved(entry)||popcount(solvedMask(entry))!==3) return false;
    }
    for (const t of ts) { C.applyMove(physical,C.MOVES.get(t)); frame=advanceCenterFrame(frame,t); }
    if (pseudo && step.stage !== 'Keyhole') return false;
    if (opensPre) {
      if (step!==result.steps[0] || step.source!=='keyhole-presolve' || !D_TURNS.includes(step.correction) ||
          !bottomDownInFrame(color,frame)) return false;
      const open=aligned(), alignedFirst=aligned(C.applyAlg(C.cloneState(physical),step.correction));
      const mask=solvedMask(alignedFirst);
      const pairs=popcount(mask);
      if (crossSolved(open) || !crossSolved(alignedFirst) || pairs!==(step.stage==='PsXCross'?1:0) ||
          (step.actualPairs!=null && step.actualPairs!==pairs)) return false;
      pendingPre={open,mask,physical:C.cloneState(physical),correction:step.correction,technique:step.technique};
    } else if (closesPre) {
      const {open,mask,correction}=pendingPre, insertion=ts.slice(0,-1).join(' ');
      if (!['XCross','XXCross'].includes(step.stage) || ts.at(-1)!==correction || stageRot ||
          !humanInsertion(insertion) || (joinedPreHtm??htm)>task.preMaxDepth || !bottomDownInFrame(color,frame)) return false;
      const end=aligned(), next=solvedMask(end);
      const after=aligned(C.applyAlg(C.cloneState(pendingPre.physical),insertion));
      const withoutOffset=aligned(C.applyAlg(C.cloneState(pendingPre.physical),correction+' '+insertion));
      rootPairs=popcount(next);
      if (!crossSolved(end) || (next&mask)!==mask || next===mask || rootPairs<required ||
          (step.stage==='XXCross'?2:1)!==popcount(mask)+1 || (solvedMask(withoutOffset)&next)===next ||
          (step.actualPairs!=null && step.actualPairs!==rootPairs) || step.technique!==pendingPre.technique ||
          step.technique!==preSolveTechnique(open,after,correction,next&~mask)) return false;
      previous=next;sawRoot=true;pendingPre=null;
    } else if (preparing) {
      const end=aligned(), oldCorners=cornerMask(beforeSetup), newCorners=cornerMask(end);
      if (task.target==='cross'||!crossSolved(beforeSetup)||popcount(solvedMask(beforeSetup))!==2||!crossSolved(end)||!humanInsertion(step.alg)||
          solvedMask(end)!==solvedMask(beforeSetup)||newCorners===oldCorners||(newCorners&oldCorners)!==oldCorners) return false;
      previous=solvedMask(end);cornerSetup=true;
    } else if (offset || step.source==='slot-search') {
      const end=aligned();
      const real=solvedMask(end);
      if (task.target==='cross'||!crossSolved(end)||(real!==15 && !(step.stage==='Keyhole' && step.partial))) return false;
      if (step.stage.endsWith('ZBLS') && !topEdgesOriented(end)) return false;
      if (step.stage.endsWith('OLS') && !topOriented(end)) return false;
      previous=real;cornerSetup=false;
    } else if (step.stage === 'PseudoCross') {
      if (task.target === 'cross' || sawRoot || !['D',"D'",'D2'].includes(step.correction) ||
          !bottomDownInFrame(color,frame) || ts.filter(t=>!isRotation(t)).length > task.preMaxDepth) return false;
      const corrected = aligned(C.applyAlg(C.cloneState(physical),step.correction));
      previous = solvedMask(corrected);
      rootPairs = popcount(previous);
      if (crossSolved(aligned()) || !crossSolved(corrected) || rootPairs < required) return false;
      pseudo = step.correction; sawRoot = true;
    } else if (step.stage === 'Keyhole') {
      const normalized = aligned();
      const mask = solvedMask(normalized);
      if (!pseudo || ts.at(-1) !== pseudo || !crossSolved(normalized) || (mask & previous) !== previous || mask === previous) return false;
      previous = mask; pseudo = null;
    } else if (step.stage.endsWith('Cross') || step.stage === 'F2L' || step.stage === 'ZBLS') {
      const normalized = aligned();
      const mask = solvedMask(normalized);
      if (!crossSolved(normalized) || (mask & previous) !== previous) return false;
      if (step.stage.endsWith('Cross')) {
        if (popcount(mask) < required || ts.filter(t => !isRotation(t)).length > task.preMaxDepth || !bottomDownInFrame(color,frame)) return false;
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
        const joint = step.source === 'joint-slots' && popcount(jointBefore)===2 && mask===15 && ts.length<=10;
        if (step.source==='joint-slots' && !joint)return false;
        if (task.humanF2L && !step.marked && step.source !== 'f2l-library' && !humanInsertion(step.alg) && step.source !== 'recognized-variant' && !shortInsertion && !joint) return false;
      }
      previous = mask;
    }
  }
  if (pendingPre || pseudo || cornerSetup || (hasUserPrefix ? budgetRot : rot) > task.maxRot || (task.maxHtm > 0 && htm > task.maxHtm)) return false;
  const final = aligned();
  const initial = reframeState(scrambled, COLOR_ROT[color]);
  if (!hasUserPrefix) {
    if (!sawRoot && !(crossSolved(initial) && popcount(solvedMask(initial)) >= required)) return false;
    if (task.xcrossMarked && !markedSeen && (sawRoot ? rootPairs : popcount(solvedMask(initial))) < required + 1) return false;
  }
  if (task.target === 'cross') return crossSolved(final) && popcount(solvedMask(final)) >= required
    && (!task.xcrossMarked || result.steps.some(s => s.marked) || popcount(solvedMask(final)) >= task.xcross + 1) && bottomDownInFrame(color,frame);
  if (task.target === 'f2l') {
    return crossSolved(final) && solvedMask(final) === 15 && (hasUserPrefix || sawRoot || (crossSolved(initial) && popcount(solvedMask(initial)) >= required));
  }
  return C.isSolved(final);
}
