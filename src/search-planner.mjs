// Target-aware sampling retains the established depth/slot ordering. Root
// stacks and sliced continuations survive both budget pauses and mode changes.
import * as C from './cube.mjs';
import * as S from './solver.mjs';
import { preSolveLowerBound, createPreSolveCursor } from './presearch-ida.mjs';
import { createTargetSearch } from './search-session.mjs';
import { COLOR_ROT, ORIENTATIONS, DOWN_FRAMES, reframeState, simplifyRotation, orientationIndex, executionVariants, executionAutomaton, bottomDownInFrame } from './orientation.mjs';
import { correctCenterOrientation, centerFrameAfter } from './centers.mjs';
import { representativeMoveSubsets } from './search-portfolio.mjs';
import { createCandidateArchive } from './candidate-archive.mjs';
import { createSlotSearch, recordSlotRank } from './slot-search.mjs';
import { createKeyholePreSolveSearch } from './keyhole-presolve.mjs';
import { normalizeTask, effectivePreFaces, crossSolved, solvedMask, popcount, pairStateIndex, compareResults, validateResult, tokensOf, isRotation } from './search-task.mjs';

const ALL = [...C.MOVES.keys()].filter(t => !isRotation(t));
const CACHE = new Map();
export function slotCombinations(k) {
  const out = [];
  for (let mask = 0; mask < 16; mask++) if (popcount(mask) === k) out.push([0, 1, 2, 3].filter(s => mask & (1 << s)));
  return out;
}
export function preSolveBranches(task) {
  return task.xcross === -1
    ? [{ k: 0 }, { k: 1 }, { k: 1, marked: true }, { k: 2 }, { k: 2, marked: true }]
    : [{ k: task.xcross, marked: !!task.xcrossMarked }];
}
const pairEstimate = (st, slot) => S.pairDistTable(slot)[pairStateIndex(st,slot)];
const rootEstimate = root => {
  // This sum is a scheduling heuristic, NOT an admissible pruning bound.
  let h = root.htm;
  for (let s = 0; s < 4; s++) if (!(root.mask & (1 << s))) h += pairEstimate(root.state, s);
  return h;
};

export function solveTargetAware(scramble, tables, color, options = {}) {
  const task = normalizeTask({ ...options, color, humanF2L: true });
  const started = performance.now();
  if (!Object.hasOwn(COLOR_ROT, color)) throw new Error('unknown bottom color: ' + color);
  const branches = preSolveBranches(task);
  if (branches.some(b => b.k < 0 || b.k > 4)) throw new Error('invalid pre-solve level');
  const canonical = reframeState(C.applyAlg(C.solvedState(), scramble), COLOR_ROT[color]);
  const preFaces = effectivePreFaces(task);
  const moves = ALL.filter(t => preFaces === null || preFaces.has(t[0]));
  const faceMoves = moves.length ? S.FACE_TOKENS : [];
  const automaton = executionAutomaton(preFaces);
  const allFace = moves.every(t => 'URFDLB'.includes(t[0]));
  const frames = allFace ? DOWN_FRAMES : ORIENTATIONS.map((_, i) => i);
  const uniqueKs = [...new Set(branches.map(b => b.k))];
  const stats = { kind: 'target-aware', target: task.target, objective: task.objective,
    nodes: 0, generatedRoots: 0, evaluatedRoots: 0, rootAttempts: 0, rejectedResults: 0, validResults: 0,
    macroNodes: 0, llEvaluations: 0, framesTried: 0, frameIndexes: [], completedDepth: -1,
    provedDepth: -1, provedOptimal: false, complete: false, stopped: 'depth', combos: [],
    warmupMs: 0, ms: 0, maxDepth: task.preMaxDepth, k: task.xcross, evaluationsMs: 0 };
  const results = [], resultKeys = new Set(), rootKeys = new Set(), pending = [], resultPlans = new Map();
  const preResults=[], preKeys=new Set(), prePlans=new Map();
  const continuations = new Map(), rootRecords = [], deferred = [];
  const rootRecordCapacity = options.continuousClosedCapacity ?? 50000;
  const llCache = new Map();
  const resultCapacity = Math.max(1, options.resultPoolCapacity ?? 64);
  const archive = createCandidateArchive(Math.max(task.resultCount,48),r=>S.solutionPlanKey(scramble,r));
  const leftContexts=new Set();
  const validatedExecutions=new Set();
  const cacheKey = JSON.stringify([scramble, color, task.target, task.xcross, !!task.xcrossMarked,
    task.objective, task.mode || 'zb', task.extensions || [], task.preMaxDepth, task.preSolveInput || null,
    preFaces ? [...preFaces].sort() : null]);
  const acceptOne = (candidate, root, mode) => {
    if (!candidate) return;
    const teaching=candidate.steps[0]?.source==='keyhole-presolve';
    const pool=teaching?preResults:results, keys=teaching?preKeys:resultKeys, plans=teaching?prePlans:resultPlans;
    candidate = { ...candidate, steps: candidate.steps.map(s => ({ ...s })), color,
      inspection: root?.inspection ?? candidate.inspection ?? COLOR_ROT[color],
      objective: task.objective, mode: mode || candidate.mode || 'zb', target: task.target,
      preSolvePairs: root?.k ?? candidate.preSolvePairs ?? Math.max(0, task.xcross),
      actualRootMask: root?.mask ?? candidate.actualRootMask,
      preSolveSource: root?.origin ?? candidate.preSolveSource,
      searchMode: task.preSolveInput ? 'provided' : 'automatic',
      provedOptimal: false, mccProved: false, proofScope: 'bounded target search', engine: 'target-aware' };
    const ts = tokensOf(candidate.steps.map(s => s.alg).join(' '));
    const execution=[mode,candidate.inspection,candidate.preSolvePairs,...candidate.steps.map(s=>
      [s.stage,s.slot,s.marked,s.logicalAlg,s.alg].join(':'))].join('|');
    if(!candidate.equivalents?.length && validatedExecutions.has(execution))return;
    candidate.htm = S.htmOf(ts); candidate.rot = S.rotCount(ts);
    candidate.mcc = ts.length ? S.mccOf(ts.join(' '), ts) : 0;
    candidate.penalty = S.humanPenalty(candidate.steps);
    // Compatibility field only; all new comparisons use the tuple comparator.
    candidate.score = task.objective === 'mcc' ? candidate.mcc * 1e6 + candidate.htm * 1e3 + candidate.penalty : candidate.htm * 1e6 + candidate.mcc * 1e3 + candidate.penalty;
    const outside = pool.length >= resultCapacity && compareResults(candidate, pool.at(-1), task.objective) >= 0;
    const archived = archive.considers(candidate);
    if (outside && !archived) return;
    if (!validateResult(scramble, candidate, task)) { stats.rejectedResults++; return; }
    if(validatedExecutions.size>=8192)validatedExecutions.delete(validatedExecutions.values().next().value);
    validatedExecutions.add(execution);
    candidate.equivalents = (candidate.equivalents || []).filter(e => validateResult(scramble, e, task));
    if(archived)archive.add(candidate);
    if (outside) return;
    if (task.target === 'cross') {
      const path = [scramble, candidate.inspection, ...candidate.steps.map(s => s.alg)].filter(Boolean).join(' ');
      candidate.pairs = solvedMask(reframeState(C.applyAlg(C.solvedState(), correctCenterOrientation(path)), COLOR_ROT[color]));
    }
    const key = `${candidate.inspection}|${candidate.preSolvePairs}|${candidate.steps.map(s => s.alg).join(' ')}`;
    if (keys.has(key)) return;
    keys.add(key);
    const plan = S.solutionPlanKey(scramble, candidate), previous = plans.get(plan);
    if (previous && compareResults(candidate, previous, task.objective) >= 0) {
      S.deduplicateSolutions(scramble, [previous, candidate], 1);
      stats.equivalentResults = (stats.equivalentResults || 0) + 1; return;
    }
    if (previous) { S.deduplicateSolutions(scramble, [candidate, previous], 1); pool.splice(pool.indexOf(previous), 1); }
    plans.set(plan, candidate);
    pool.push(candidate); pool.sort((a, b) => compareResults(a, b, task.objective));
    if (pool.length > resultCapacity) {
      const removed = pool.pop(); plans.delete(S.solutionPlanKey(scramble, removed));
    }
    const rank=pool.indexOf(candidate)+1;
    if (rank>0 && rank<=Math.max(12,task.resultCount*2)) archive.promote(candidate,rank);
    recordSlotRank(candidate,rank,task.resultCount,stats.slotSearch);
    stats.validResults++;
    options.onCandidate?.(candidate);
    options.onProgress?.({ ...stats, bestHtm: results[0]?.htm, bestMcc: results[0]?.mcc });
  };
  const accept = (candidate, root, mode) => {
    if (!candidate) return;
    acceptOne(candidate, root, mode);
    const joined = S.boundaryExecution(candidate.steps, task);
    if (joined) acceptOne({ ...candidate, ...joined, equivalents: [] }, root, mode);
    if(root && leftContexts.size<8 && candidate.steps.some(s=>['F2L','ZBLS'].includes(s.stage)&&s.alg.includes("L' U L"))) {
      const key=mode+'|'+candidate.steps.filter(s=>s.stage==='F2L'||s.stage==='ZBLS').map(s=>s.alg).join('|')+'|'+root.alg;
      if(!leftContexts.has(key)) {
        leftContexts.add(key);
        for(const extra of S.refineLeftTails(root,candidate,tables,{...task,mode,compute:true})) {
          acceptOne(extra,root,mode);
          const cut=S.boundaryExecution(extra.steps,task);
          if(cut)acceptOne(cut,root,mode);
        }
      }
    }
  };
  for (const seed of [...(options.seedResults || []), ...(options.reuseResults === false ? [] : CACHE.get(cacheKey) || [])]) accept(seed);

  S.buildCrossTable(); for (let s = 0; s < 4; s++) S.pairDistTable(s);
  // Prewarm distance tables separately from the hot-search time budget. A
  // heuristic may use a relaxed set, execution always uses task.faces.
  const lowers = new Map();
  if (moves.length && !task.preSolveInput) for (const k of uniqueKs) for (const slots of slotCombinations(k)) {
    const lb = preSolveLowerBound(canonical, { k, slots, moves });
    lowers.set(`${k}|${slots}`, lb);
  }
  if (faceMoves.length && !task.preSolveInput) for (const k of uniqueKs) {
    S.enumerateXCrosses(canonical, new Set(faceMoves.map(t => t[0])), k, 1, 0, 0, 0, false);
  }
  stats.warmupMs = Math.round(performance.now() - started);
  const high = uniqueKs.some(k => k >= 3);
  const multiplier = high ? Math.max(1, Math.min(1.25, options.highOrderMultiplier ?? 1)) : 1;
  const nodeLimit = Math.floor((options.nodeLimit ?? options.preSearchNodes ?? 20_000_000) * multiplier);
  const budgetMs = (options.budgetMs ?? 10000) * multiplier;
  const deadline = options.deterministic ? Infinity : performance.now() + budgetMs;
  const keyholePre=createKeyholePreSolveSearch(canonical,tables,{...task,llCache});
  if (keyholePre) stats.keyholePreSolve=keyholePre.stats;
  let preTried=false;
  const tryKeyholePre=()=>{
    if (!keyholePre || preTried || performance.now()>=deadline) return;
    preTried=true;
    const started=performance.now(), budget=Math.min(80,budgetMs*.02), until=Math.min(deadline,started+budget);
    const allowance=Math.min(Math.floor(nodeLimit*.012),nodeLimit-stats.nodes);
    if (allowance<=0) return;
    const scanUntil=Math.min(until,started+budget*.45);
    let scanned=keyholePre.scan(allowance,scanUntil,7);
    if (keyholePre.stats.constructions<6) {
      const sparseAllowance=Math.min(Math.floor(nodeLimit*.036),nodeLimit-stats.nodes);
      scanned+=keyholePre.scan(sparseAllowance-scanned,scanUntil,8,6);
    }
    stats.nodes+=scanned;
    while (performance.now()<until && keyholePre.stats.published<160 && keyholePre.step(acceptOne)) {}
    keyholePre.stats.ms=Math.round(performance.now()-started);
  };
  const slots = task.target==='cross' ? null : createSlotSearch(tables,{...task,llCache});
  if (slots) stats.slotSearch=slots.stats;
  let slotWork=0, extraWork=0, normalOpen=true;
  const extraAllowance=Math.min(40,budgetMs*0.01);
  const initialSlotModes=new Set();
  // Give an already aligned starting Cross a short, immediate look. Elsewhere
  // these probes share a small slice of the ordinary wall-clock budget.
  const slotAllowance=Math.min(40,budgetMs*0.005);
  const advanceExtra=ms=>{
    if (!slots.extraPending || extraWork>=extraAllowance) return;
    const started=performance.now(), until=Math.min(deadline,started+ms,started+extraAllowance-extraWork);
    while (performance.now()<until && slots.stepExtra(accept)) {}
    extraWork+=performance.now()-started;
  };
  const observeSlots=(node,root,mode)=>{
    if (!normalOpen || !slots) return;
    let opportunity=false;
    if (root.alg && node.steps.length===1 && extraWork<extraAllowance) {
      const started=performance.now();
      opportunity=slots.offerCross(node,root,mode);
      extraWork+=performance.now()-started;
    }
    const initial=!root.alg && root.inspection===COLOR_ROT[color] && node.steps.every(s=>!s.alg) && !initialSlotModes.has(mode);
    if (initial || slotWork<slotAllowance) {
      const added=(initial||slots.stats.positions<16) && slots.observe(node,root,mode);
      if (initial && added) initialSlotModes.add(mode);
      const began=performance.now();
      const until=Math.min(deadline,began+(initial&&added?Math.min(120,budgetMs*0.06):Math.min(2,slotAllowance-slotWork)));
      while (performance.now()<until && slots.step(accept)) {}
      if (!initial) slotWork+=performance.now()-began;
    }
    advanceExtra(opportunity?4:1);
  };
  const maxEvaluations = options.maxRootEvaluations ?? (task.target === 'cross' && !task.xcrossMarked ? Infinity : 192);
  const continuationModes = task.target !== 'full' || task.mode !== 'auto' ? [task.mode === 'cfop' ? 'cfop' : 'zb'] : ['zb', 'cfop'];
  const maxMacroNodes = options.maxMacroNodes ?? 6000, maxLlEvaluations = options.maxLlEvaluations ?? 600;
  const evaluationsByDepth = new Map();
  const actualEvaluationsByDepth = new Map(), evaluatedContexts = new Set();
  const rootVisits = new Map();
  const continuationCache = new Map();
  const llByDepth = new Map();
  const llByScope = new Map();
  const llDepthQuota = Math.max(8, Math.ceil(maxLlEvaluations / 4));
  const depthEvaluationQuota = Math.max(4, Math.ceil(maxEvaluations / 4));
  let scheduledRoots = 0;
  let finishing = false;
  const addRoot = (alg, state, inspection, k, htm, initialFrame, origin, rootSteps = null) => {
    if (!rootSteps && preFaces && tokensOf(alg).some(t => !isRotation(t) && !preFaces.has(t[0]))) return;
    const mask = solvedMask(state);
    if (popcount(mask) < k) return;
    const key = `${inspection}|${k}|${alg}`;
    if (rootKeys.has(key)) return;
    rootKeys.add(key); stats.generatedRoots++;
    const root = { alg, state, inspection, k, htm, mask, initialFrame, origin, ...(rootSteps ? { rootSteps } : {}) };
    root.frame = orientationIndex([C.invertAlg(COLOR_ROT[color]), inspection, alg].filter(Boolean).join(' '));
    rootRecords.push(root);
    root.estimate = rootEstimate(root);
    // A scheduling group, not a proof of dominance: keep the actual display
    // state, root cost and remaining rotation resource. Alternate prefixes
    // still exist, but do not all precede an unvisited continuation state.
    root.context = `${C.stateKey(state)}|${k}|${htm}|${S.rotCount(tokensOf(alg))}`;
    if (task.target === 'cross' && !branches.some(b => b.k === k && b.marked)) evaluate(root, false);
    else pending.push(root);
  };
  const evaluate = (root, marked, stopAt = deadline) => {
    if (stats.rootAttempts >= maxEvaluations || performance.now() > stopAt || stats.macroNodes >= maxMacroNodes || stats.llEvaluations >= maxLlEvaluations) return;
    const began = performance.now(); stats.rootAttempts++;
    rootVisits.set(root.context, (rootVisits.get(root.context) || 0) + 1);
    stats.distinctRootContexts = rootVisits.size;
    evaluationsByDepth.set(root.htm, (evaluationsByDepth.get(root.htm) || 0) + 1);
    let marks = [null];
    if (marked && popcount(root.mask) < root.k + 1) marks = S.findMarkedPairs(root.state, task.faces, task.maxRot, tables, options.markedVariants ?? 4, task.objective);
    for (const mark of marks) for (const mode of continuationModes) {
      if (performance.now() > stopAt) break;
      const cr = { alg: root.alg, htm: root.htm, mask: root.mask, crossKind: root.k, marked: mark,
        rootSteps: root.rootSteps ? root.rootSteps.map(s => ({ ...s })) : [{ stage: `${'X'.repeat(root.k)}Cross`, alg: root.alg,
          actualPairs: popcount(root.mask), source: root.origin === 'verified-input' ? 'verified-input' : 'joint-presearch' }] };
      // Reuse sampled legal tails when HTM-equivalent roots reach the exact
      // same local state/resource context. Every reused full algorithm is
      // re-scored and physically revalidated with its new prefix. This is a
      // bounded candidate cache, never an optimality/dominance certificate.
      const continuationKey = JSON.stringify([C.stateKey(root.state), mode, task.target, mark?.alg || '',
        root.frame, task.maxRot, task.maxHtm > 0 ? task.maxHtm - root.htm : 0,
        task.objective === 'mcc' ? root.alg : 'htm-candidates']);
      const cached = continuationCache.get(continuationKey);
      if (cached) {
        stats.continuationCacheHits = (stats.continuationCacheHits || 0) + 1;
        for (const tail of cached) accept({ steps: S.cleanSteps([...cr.rootSteps, ...tail]) }, root, mode);
        continue;
      }
      const llScope = `${root.htm}/${mode}`;
      const scopeLl = finishing ? maxLlEvaluations - stats.llEvaluations : Math.max(0, Math.ceil(llDepthQuota / continuationModes.length) - (llByScope.get(llScope) || 0));
      // A wider insertion pool must not let one root spend the entire last-
      // layer allowance before other pre-solves get their first evaluation.
      const remainingLl = Math.min(scopeLl, Math.max(1, options.llInitialSlice ?? 8));
      if (task.target === 'full' && remainingLl <= 0) continue;
      if (!evaluatedContexts.has(root.context)) {
        evaluatedContexts.add(root.context); stats.evaluatedRoots++;
        actualEvaluationsByDepth.set(root.htm, (actualEvaluationsByDepth.get(root.htm) || 0) + 1);
      }
      const tails = [], tailKeys = new Set();
      let record;
      const collect = r => {
        if (record?.forward) { record.forward(r); return; }
        if (record) record.bestHtm = Math.min(record.bestHtm ?? Infinity, r.htm ?? Infinity);
        accept(r, root, mode);
        const prefixLen = root.rootSteps ? root.rootSteps.length : (root.alg ? 1 : 0);
        const tail = r.steps.slice(prefixLen).map(s => ({ ...s }));
        const key = tail.map(s => s.alg).join(' ');
        if (!tailKeys.has(key)) {
          tailKeys.add(key); tails.push({ tail, result: r });
          tails.sort((a, b) => compareResults(a.result, b.result, task.objective));
          const capacity = options.tailCandidateCapacity ?? 32;
          if (tails.length > capacity) tails.length = capacity;
        }
      };
      const beforeLl = stats.llEvaluations;
      const cursor = S.continueFromPreSolveBeamCursor(root.state, cr, tables, {
        ...task, mode, classicTraversal:true, humanF2L: true, beam: options.beam ?? 12, macroPerState: options.macroPerState ?? 6,
        onSlotPosition:slots ? node=>observeSlots(node,root,mode) : null,
        genPerState: options.genPerState ?? 4, searchStats: stats, maxMacroNodes,
        maxLlEvaluations: Math.min(maxLlEvaluations, beforeLl + remainingLl), deadline: stopAt,
        onBeamResult: collect, onExtraResult: r => acceptOne(r, root, mode), llCache, llCacheCapacity: options.llCacheCapacity ?? 4096,
      });
      record = { root, cr, mode, cursor, item: null, collect, visits: 0 };
      record.item = cursor.next();
      continuations.set(continuationKey, record);
      const slice = () => {
        while (!record.item.done && performance.now() < stopAt) {
          const kind = record.item.value.kind;
          if ((kind === 'll-request' && stats.llEvaluations >= Math.min(maxLlEvaluations, beforeLl + remainingLl)) ||
              (kind === 'macro-request' && stats.macroNodes >= maxMacroNodes)) break;
          record.item = cursor.next();
        }
        if (record.item.done && record.item.value) collect(record.item.value);
      };
      slice();
      if (!record.item.done) deferred.push(record);
      llByDepth.set(root.htm, (llByDepth.get(root.htm) || 0) + stats.llEvaluations - beforeLl);
      llByScope.set(llScope, (llByScope.get(llScope) || 0) + stats.llEvaluations - beforeLl);
      // Presence records the live owner even when its first slice found no
      // answer. Reusing a sample never marks the underlying search exhausted.
      continuationCache.set(continuationKey, tails.map(t => t.tail));
    }
    stats.evaluationsMs += performance.now() - began;
  };
  const drain = (count, stopAt = deadline) => {
    const localOrder = (a, b) => a.estimate - b.estimate || b.mask - a.mask || a.htm - b.htm || a.alg.localeCompare(b.alg);
    const diverseOrder = (a, b) => (rootVisits.get(a.context) || 0) - (rootVisits.get(b.context) || 0) || localOrder(a, b);
    for (let i = 0; i < count && pending.length && performance.now() < stopAt; i++) {
      // Reserve one in four choices for coverage. Keeping the other choices
      // cost-directed avoids spending the whole budget on expensive new tails.
      pending.sort(scheduledRoots++ % 4 === 3 ? diverseOrder : localOrder);
      const index = finishing ? 0 : pending.findIndex(r => (evaluationsByDepth.get(r.htm) || 0) < depthEvaluationQuota);
      if (index < 0) break;
      const root = pending.splice(index, 1)[0];
      if (root.rootSteps) evaluate(root, false, stopAt);
      else for (const branch of branches.filter(b => b.k === root.k)) evaluate(root, branch.marked, stopAt);
    }
    // Capacity is independent of the number of displayed results.
    const capacity = Math.max(1, Math.trunc(options.pendingRootCapacity ?? 512));
    if (pending.length > capacity) {
      pending.sort(localOrder);
      const costCount = Math.floor(capacity * 0.75), retained = pending.slice(0, costCount);
      const selected = new Set(retained), contexts = new Set(retained.map(r => r.context));
      for (const root of pending.slice(costCount).sort(diverseOrder)) {
        if (retained.length >= capacity) break;
        if (contexts.has(root.context)) continue;
        contexts.add(root.context); selected.add(root); retained.push(root);
      }
      for (const root of pending) {
        if (retained.length >= capacity) break;
        if (!selected.has(root)) retained.push(root);
      }
      stats.pendingRootsDeferred = (stats.pendingRootsDeferred || 0) + pending.length - retained.length;
      pending.splice(0, pending.length, ...retained);
    }
  };

  if (task.preSolveInput) {
    const input = task.preSolveInput;
    const inspection = String(input.inspection || '').trim();
    if (Array.isArray(input.steps) && input.steps.length) {
      const cleanPrefix = input.steps.map(s => {
        const toks = tokensOf(s.alg).map(t => t.replace(/(?:2'|'2)$/, '2'));
        if (toks.some(t => !C.MOVES.has(t))) throw new Error('指定分支前缀包含无效转动');
        return { ...s, userPrefix: true, alg: toks.join(' ') };
      });
      let alg = cleanPrefix.map(s => s.alg).filter(Boolean).join(' ');
      let path = [scramble, inspection, alg].filter(Boolean).join(' ');
      const normalized = reframeState(C.applyAlg(C.solvedState(), correctCenterOrientation(path)), COLOR_ROT[color]);
      if (!crossSolved(normalized)) throw new Error('指定分支前缀未完成十字');
      if (!bottomDownInFrame(color, centerFrameAfter(path))) {
        const alignRot = ['x', "x'", 'z', "z'", 'x2'].find(r => bottomDownInFrame(color, centerFrameAfter(`${path} ${r}`)));
        if (alignRot) {
          cleanPrefix.push({ stage: '转体', alg: alignRot, userPrefix: true });
          alg = cleanPrefix.map(s => s.alg).filter(Boolean).join(' ');
          path = [scramble, inspection, alg].filter(Boolean).join(' ');
        }
      }
      const endFrame = orientationIndex([C.invertAlg(COLOR_ROT[color]), inspection, alg].filter(Boolean).join(' '));
      const rootState = reframeState(normalized, ORIENTATIONS[endFrame]);
      const actualPairs = popcount(solvedMask(rootState));
      addRoot(alg, rootState, inspection, actualPairs, S.htmOf(tokensOf(alg)), 0, 'verified-input', cleanPrefix);
    } else {
      const alg = tokensOf(input.alg).map(t => t.replace(/(?:2'|'2)$/, '2')).join(' ');
      const path = [scramble, inspection, alg].filter(Boolean).join(' ');
      const normalized = reframeState(C.applyAlg(C.solvedState(), correctCenterOrientation(path)), COLOR_ROT[color]);
      const k = task.xcross < 0 ? Math.min(2, popcount(solvedMask(normalized))) : task.xcross;
      const witness = { color, inspection, preSolvePairs: k, steps: [{ stage: `${'X'.repeat(k)}Cross`, alg }] };
      if (!validateResult(scramble, witness, { ...task, target: 'cross', xcross: k, xcrossMarked: false })) throw new Error('指定预解不符合底色、预解级别、步数或动作集合');
      const endFrame = orientationIndex([C.invertAlg(COLOR_ROT[color]), inspection, alg].filter(Boolean).join(' '));
      addRoot(alg, reframeState(normalized, ORIENTATIONS[endFrame]), inspection, k, S.htmOf(tokensOf(alg)), 0, 'verified-input');
    }
  } else if (crossSolved(canonical)) for (const k of uniqueKs) {
    for(const root of S.preserveCrossRoots(canonical,k,tables,{...task,deadline}))
      addRoot(root.alg,root.state,COLOR_ROT[color],k,root.htm,0,root.alg?'preserved-cross':'already-complete');
  }
  drain(4);
  const jobs = [];
  const maxDepth = task.maxHtm > 0 ? Math.min(task.preMaxDepth, task.maxHtm) : task.preMaxDepth;
  const subsets=representativeMoveSubsets(preFaces);
  // A small depth-diverse scout retains the useful part of the old sampler:
  // visit several depths before dense enumeration at one depth. It shares
  // the same work budget and legal execution automaton with the main search.
  if (!task.preSolveInput && faceMoves.length) {
    const blocks = uniqueKs.reduce((n, k) => n + slotCombinations(k).length, 0);
    const defaultScout = task.target === 'full' && nodeLimit >= 10_000_000 && budgetMs >= 5000 ? 0.15 : 0;
    const scoutQuota = Math.floor(nodeLimit * Math.max(0, Math.min(0.25, options.scoutFraction ?? defaultScout)) / Math.max(1, blocks));
    for (const k of uniqueKs) for (const slots of slotCombinations(k)) {
      if (scoutQuota < 1 || stats.nodes >= nodeLimit || performance.now() >= deadline) continue;
      const ds = [];
      S.enumerateXCrosses(canonical, null, k, 12, 0, scoutQuota, maxDepth, true, ds, {
        ...automaton, slots, deadline,
        onCandidate: r => {
          const normalized = C.applyAlg(C.cloneState(canonical), r.alg);
          for (const v of executionVariants(r.alg, preFaces)) addRoot(v.alg,
            reframeState(normalized, ORIENTATIONS[v.endFrame]),
            simplifyRotation([COLOR_ROT[color], ORIENTATIONS[v.initialFrame]].filter(Boolean).join(' ')),
            k, r.htm, v.initialFrame, 'depth-scout');
        },
      });
      stats.nodes += Math.min(scoutQuota, ds[0]?.nodes || 0);
      stats.scoutNodes = (stats.scoutNodes || 0) + (ds[0]?.nodes || 0);
      drain(2);
      tryKeyholePre();
    }
  }
  // Borrow a small part of the root-node budget for subset orderings. All
  // results still pass the original superset constraints and share one pool.
  if(!task.preSolveInput&&nodeLimit>=1_000_000) for(const subset of subsets) {
    const subsetAutomaton=executionAutomaton(subset);
    const blocks=uniqueKs.reduce((n,k)=>n+slotCombinations(k).length,0);
    const quota=Math.floor(nodeLimit*.02/Math.max(1,subsets.length*blocks));
    for(const k of uniqueKs) for(const slots of slotCombinations(k)) {
      if(stats.nodes>=nodeLimit||performance.now()>=deadline)break;
      const ds=[];
      S.enumerateXCrosses(canonical,null,k,8,0,Math.min(quota,nodeLimit-stats.nodes),maxDepth,true,ds,{
        ...subsetAutomaton,slots,deadline,onCandidate:r=>{
          const normalized=C.applyAlg(C.cloneState(canonical),r.alg);
          for(const v of executionVariants(r.alg,subset))addRoot(v.alg,reframeState(normalized,ORIENTATIONS[v.endFrame]),
            simplifyRotation([COLOR_ROT[color],ORIENTATIONS[v.initialFrame]].filter(Boolean).join(' ')),k,r.htm,v.initialFrame,'subset-scout');
        }
      });
      stats.nodes+=ds[0]?.nodes||0;stats.subsetScoutNodes=(stats.subsetScoutNodes||0)+(ds[0]?.nodes||0);
      drain(1);
    }
  }
  for (let depth = 0; depth <= maxDepth && !task.preSolveInput; depth++) for (const k of uniqueKs) {
    for (let fi = 0; fi < frames.length; fi++) for (const slots of slotCombinations(k)) {
      if (depth < (lowers.get(`${k}|${slots}`) ?? 0)) continue;
      const frame = frames[fi];
      if (faceMoves.length && frame === 0) jobs.push({ family: 'face', k, slots, depth, frame, quota: options.nodeQuantum ?? 250_000, cap: 128, complete: false });
      // Face-only spaces are already covered above, including all four yaw.
      if (!allFace && moves.length) jobs.push({ family: 'wide', k, slots, depth, frame, quota: options.wideQuantum ?? 20_000, cap: 64, complete: false });
    }
  }
  // The normalized channel covers all legal inspection frames through its
  // automaton. Give every depth/slot block one small visit before spending
  // the remainder on frame-specific slice/wide paths and larger retries.
  jobs.sort((a, b) => (a.family === 'face' ? 0 : 1) - (b.family === 'face' ? 0 : 1));
  const framesTried = new Set();
  let pass = 0;
  const plainCross = task.target === 'cross' && !task.xcrossMarked && task.objective === 'htm';
  // Display count never changes search work. Sample up to two extra HTM
  // layers for genuinely different plans, after all shorter proof jobs.
  const crossDepthLimit = () => results[0] ? results[0].htm +
    (plainCross && results[0].htm > 0 && results.length < 12 ? 2 : 0) : Infinity;
  const keyholeTailReserve = () => {
    if (options.deterministic || !keyholePre || task.target === 'cross' || !keyholePre.stats.constructions || !results.length || budgetMs < 4000) return 0;
    const preBest = preResults[0]?.htm ?? Infinity;
    return preBest > results[0].htm + 4 ? Math.min(110, budgetMs * 0.022) : 0;
  };
  while (jobs.some(j => !j.complete) && stats.nodes < nodeLimit && performance.now() < deadline - keyholeTailReserve() && rootRecords.length < rootRecordCapacity) {
    if (results.length || pass>0) tryKeyholePre();
    for (const job of jobs) {
      if (job.complete) continue;
      if (stats.nodes >= nodeLimit || performance.now() >= deadline - keyholeTailReserve() || rootRecords.length >= rootRecordCapacity) break;
      // Root HTM is already part of the displayed structured solution; with
      // nonnegative remaining stage costs a longer root cannot beat this
      // target's known HTM. This bound does not apply to MCC optimization.
      if (task.objective === 'htm' && results[0] && job.depth > crossDepthLimit()) continue;
      // Once a standalone target has a shorter solution, longer root depths
      // cannot improve HTM. MCC/marked/F2L/full retain the deeper blocks.
      if (task.target === 'cross' && !task.xcrossMarked && task.objective === 'htm' && results[0] && job.depth >= results[0].htm &&
          jobs.some(j => j.depth < results[0].htm && !j.complete)) continue;
      framesTried.add(job.frame);
      const quota = Math.min(job.quota, nodeLimit - stats.nodes);
      const inspection = simplifyRotation([COLOR_ROT[color], ORIENTATIONS[job.frame]].filter(Boolean).join(' '));
      let diag;
      {
        if (!job.cursor) job.cursor = (job.family === 'face' ? S.createFacePreSolveCursor : createPreSolveCursor)(canonical, {
          k: job.k, slots: job.slots, depth: job.depth, moves: job.family === 'face' ? faceMoves : moves,
          initialFrame: job.frame, endDown: job.family !== 'face', objective: task.objective,
          pairPairBounds: task.target === 'cross' || job.k >= 3,
          ...(job.family === 'face' ? automaton : {}),
        });
        if (job.family === 'face') for (let f = 0; f < ORIENTATIONS.length; f++) framesTried.add(f);
        let emitted = 0;
        const part = job.cursor.step(quota, r => {
          emitted++;
          if (job.family === 'face') for (const v of executionVariants(r.moves.join(' '), preFaces)) addRoot(v.alg,
            reframeState(r.normalizedState, ORIENTATIONS[v.endFrame]),
            simplifyRotation([COLOR_ROT[color], ORIENTATIONS[v.initialFrame]].filter(Boolean).join(' ')),
            job.k, r.htm, v.initialFrame, 'normalized-face');
          else addRoot(r.moves.join(' '), reframeState(r.normalizedState, ORIENTATIONS[r.endFrame]), inspection, job.k, r.htm, job.frame, 'wide');
        }, deadline, () => emitted >= job.cap);
        diag = { nodes: part.nodes, found: emitted, stopped: part.done ? 'depth' : emitted >= job.cap ? 'candidates' : 'nodes' };
      }
      stats.nodes += Math.min(quota, diag.nodes);
      job.complete = diag.stopped === 'depth';
      job.quota *= 2; job.cap *= 2;
      job.nodes = (job.nodes || 0) + diag.nodes;
      job.roots = diag.found ?? diag.solutions ?? 0;
      drain(options.evaluationsPerBlock ?? 1, deadline - keyholeTailReserve());
      if (results.length) tryKeyholePre();
      stats.framesTried = framesTried.size;
      stats.frameIndexes = [...framesTried];
    }
    if (++pass >= (options.maxPasses ?? 8)) break;
    // Avoid spinning on deliberately skipped depths after an HTM result.
    if (task.target === 'cross' && !task.xcrossMarked && task.objective === 'htm' && results[0] &&
        jobs.every(j => j.complete || j.depth > crossDepthLimit())) break;
  }
  tryKeyholePre();
  const finishDeadline = deadline - keyholeTailReserve();
  finishing = true;
  if (performance.now() < finishDeadline) drain(pending.length, finishDeadline);
  // Lend unused first-pass allowance to live continuations, retaining next()
  // positions. No pre-solve or macro prefix is searched again for this pass.
  let refinements = 0;
  const needsKeyholeRefine = !!(keyholePre && task.target !== 'cross' && keyholePre.stats.constructions > 0);
  const deferredDeadline = deadline - keyholeTailReserve();
  while (deferred.length && stats.llEvaluations < maxLlEvaluations && stats.macroNodes < maxMacroNodes && performance.now() < deferredDeadline) {
    if (refinements % 4 !== 3) deferred.sort((a,b) =>
      ((a.bestHtm ?? Infinity) + a.visits) - ((b.bestHtm ?? Infinity) + b.visits) || a.root.estimate - b.root.estimate);
    const record = deferred.shift(), before = stats.llEvaluations;
    const slice = Math.min(maxLlEvaluations, before + Math.min(options.llPerContinuation ?? 32, 8 * (2 + record.visits++)));
    while (!record.item.done && performance.now() < deferredDeadline) {
      if ((record.item.value.kind === 'll-request' && stats.llEvaluations >= slice) ||
          (record.item.value.kind === 'macro-request' && stats.macroNodes >= maxMacroNodes)) break;
      record.item = record.cursor.next();
    }
    if (record.item.done && record.item.value) record.collect(record.item.value);
    if (!record.item.done) deferred.push(record);
    llByDepth.set(record.root.htm, (llByDepth.get(record.root.htm) || 0) + stats.llEvaluations - before);
    stats.resumedContinuations = ++refinements;
  }
  if (slots) {
    advanceExtra(extraAllowance);
    slots.stats.extraMs=Math.round(extraWork);
  }
  if (needsKeyholeRefine && performance.now() < deadline) {
    const refineBudget = Math.min(260, Math.max(80, budgetMs * 0.055));
    const refineDeadline = Math.min(deadline, performance.now() + refineBudget);
    keyholePre.refineTopRoots(acceptOne, {
      deadline: refineDeadline,
      maxRoots: preResults.length ? 3 : 2,
      beam: Math.min(12, options.beam ?? 12),
      macroPerState: Math.min(4, options.macroPerState ?? 4),
      genPerState: Math.min(4, options.genPerState ?? 4),
      maxLlEvaluations: 48,
      maxMacroNodes: 240,
    });
  }
  // A good teaching variation must not fill the ordinary search's quota for
  // distinct Cross plans. Combine the two rankings after its depth sweep.
  if (preResults.length) results.splice(0,results.length,...S.deduplicateSolutions(scramble,results.concat(preResults),resultCapacity));
  const relevant = jobs.filter(j => !results[0] || j.depth < results[0].htm);
  const rotationClosed = preFaces === null || ['URFDLB', 'urfdlb', 'MES'].every(group => [...group].every(f => !preFaces.has(f)) || [...group].every(f => preFaces.has(f)));
  stats.executionRotationsSearched = 0;
  stats.provedOptimal = !task.preSolveInput && (task.maxRot === 0 || rotationClosed) && task.target === 'cross' && !task.xcrossMarked && task.objective === 'htm' && !!results[0] && relevant.every(j => j.complete);
  stats.provedDepth = stats.provedOptimal ? results[0].htm - 1 : -1;
  stats.rootCoverageComplete = jobs.every(j => j.complete);
  stats.complete = task.target === 'cross' && !task.xcrossMarked && !task.preSolveInput && stats.rootCoverageComplete;
  stats.stopped = rootRecords.length >= rootRecordCapacity ? 'memory' : performance.now() >= deadline ? 'time' :
    stats.llEvaluations >= maxLlEvaluations ? 'll-budget' : stats.macroNodes >= maxMacroNodes ? 'macro-budget' :
    stats.nodes >= nodeLimit ? 'nodes' : stats.complete ? 'depth' : 'coverage';
  stats.ms = Math.round(performance.now() - started - stats.warmupMs);
  stats.evaluationsMs = Math.round(stats.evaluationsMs);
  stats.rootAttemptsByDepth = Object.fromEntries(evaluationsByDepth);
  stats.retainedRootRecords = rootRecords.length;
  stats.evaluationsByDepth = Object.fromEntries(actualEvaluationsByDepth);
  stats.llEvaluationsByDepth = Object.fromEntries(llByDepth);
  stats.combos = jobs.map(j => ({ family: j.family, k: j.k, slots: j.slots, depth: j.depth, frame: j.frame, nodes: j.nodes || 0, roots: j.roots || 0, complete: j.complete }));
  if (stats.provedOptimal) for (const r of results) if (r.htm === results[0].htm) { r.provedOptimal = true; r.proofScope = 'all legal inspection frames and slot combinations below HTM'; }
  // Post-pass global yaw optimization (eliminate avoidable y2, flexible RU/LU-gen)
  // on top candidates without disturbing hot-search sampling or original retention.
  if (task.target !== 'cross') {
    const snapshotTop = results.slice(0, Math.min(results.length, Math.max(task.resultCount, 12)));
    for (const cand of snapshotTop) {
      for (const variant of S.yawExecutionVariants(cand, task, tables)) {
        acceptOne({ ...cand, ...variant, equivalents: [] }, null, cand.mode);
      }
    }
  }
  if (options.reuseResults !== false) CACHE.set(cacheKey, results.slice());
  if (CACHE.size > 16) CACHE.delete(CACHE.keys().next().value);
  options.diagnostics?.push(stats);
  options.onProgress?.({ ...stats });
  normalOpen=false;
  const reply = { results: S.deduplicateSolutions(scramble, results, task.resultCount),
    diagnostics: { ...stats,...(slots?{slotSearch:{...slots.stats}}:{}) } };
  Object.defineProperty(reply,'archive',{value:archive.results()});
  Object.defineProperty(reply, 'session', { get() {
    if (!reply._session) Object.defineProperty(reply, '_session', { value: createTargetSearch(scramble, tables, color, {
      ...options, onCandidate: null, onProgress: null, seedResults: results,
      normalState: { stats, roots: rootRecords, continuations: [...continuations.values()], jobs, llCache, archive, slotSearch:slots, keyholePre },
    }) });
    return reply._session;
  } });
  return reply;
}
