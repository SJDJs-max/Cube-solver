import * as C from './cube.mjs';
import * as S from './solver.mjs';
import { createPreSolveCursor, preSolveLowerBound } from './presearch-ida.mjs';
import { preSolveBranches, slotCombinations } from './search-planner.mjs';
import { centerFrameAfter } from './centers.mjs';
import { COLOR_ROT, ORIENTATIONS, reframeState, simplifyRotation, orientationIndex, executionVariants, executionAutomaton, rotatedExecutions, sameEndExecutions } from './orientation.mjs';
import { normalizeTask, effectivePreFaces, tokensOf, isRotation, solvedMask, crossSolved, popcount, validateResult, compareResults } from './search-task.mjs';
import { searchProfile } from './search-profiles.mjs';
import { representativeMoveSubsets } from './search-portfolio.mjs';
import { logicalSteps } from './stage-boundaries.mjs';
import { createCreativeSearch } from './creative-search.mjs';
import { createCandidateArchive } from './candidate-archive.mjs';
import { recordSlotRank } from './slot-search.mjs';
import { createKeyholePreSolveSearch } from './keyhole-presolve.mjs';

export function createTargetSearch(scramble, tables, color, options = {}) {
  const task = normalizeTask({ ...options, color, humanF2L: true });
  if (!['full', 'f2l', 'cross'].includes(task.target)) throw new Error('unknown continuous target');
  const profile = searchProfile(options.effort || 3);
  const began = performance.now(), canonical = reframeState(C.applyAlg(C.solvedState(), scramble), COLOR_ROT[color]);
  S.buildCrossTable(); for (let s = 0; s < 4; s++) S.pairDistTable(s);
  const preFaces = effectivePreFaces(task);
  const moves = [...C.MOVES.keys()].filter(t => !isRotation(t) && (!preFaces || preFaces.has(t[0])));
  const automaton = executionAutomaton(preFaces), branches = preSolveBranches(task);
  const ks = [...new Set(branches.map(b => b.k))], modes = task.target === 'full' && task.mode === 'auto' ? ['zb', 'cfop'] : [task.mode === 'cfop' ? 'cfop' : 'zb'];
  const inherited = options.normalState;
  const jobs = [], queued = [], active = [], contexts = new Map(), closed = new Map();
  const intake = inherited?.roots?.slice() || [];
  // One physical root may emit several execution frames in one cursor step.
  // Hold the remainder until a slot opens; never advance that cursor meanwhile.
  const waitingFrames = [];
  const llCache = inherited?.llCache || new Map();
  let keyholePre=inherited?.keyholePre;
  let preTurn=0;
  let localBound = Infinity, peerBound = Infinity, sharedBound = null;
  const resultGroups = new Map(), results = [], bestControl = {
    get bestHtm() { return task.objective === 'htm' ? Math.min(localBound, peerBound, sharedBound ? Atomics.load(sharedBound,0) : Infinity) : Infinity; },
    set bestHtm(value) { localBound = value; }
  };
  const archive = inherited?.archive || createCandidateArchive(Math.max(48,task.resultCount),r=>S.solutionPlanKey(scramble,r));
  const acceptedExecutions=new Set();
  let revision=0, rankedRevision=-1, rankedCount=0, ranked=[];
  let extreme = false, creative = null, shard = 0, shardCount = 1;
  const zbStats = { searches: 0, nodes: 0, hits: 0 };
  const zbCache = new Map();
  let memoryControl = options.memoryControl || { labelRecords: 0,
    labelCapacity: options.continuousTotalLabelCapacity ?? profile.continuousTotalLabelCapacity };
  const defaults = { kind: 'continuous', target: task.target, color, nodes: 0, macroNodes: 0,
    macroCandidates: 0, llEvaluations: 0, generatedRoots: 0, distinctRoots: 0,
    equivalentRoots: 0, dominatedStates: 0, equivalentStates: 0, tasksCompleted: 0,
    libraryAttempts: 0, computedAttempts: 0, alternativeAttempts: 0, emptySlotAttempts: 0, multiSlotAttempts: 0,
    resultsFound: 0, invalidResults: 0, evaluatedRoots: 0, continuationSwitches: 0, lastImprovementMs: 0, ms: 0,
    warmupMs: 0, stopped: null, bootstrapMs: 0, bootstrapNodes: 0,
    computedNodes: 0, uniqueMacroStates: 0, resumedNormal: !!inherited, resumedContinuations: 0 };
  // Inherited beam generators hold this same counter object. Do not clone it.
  const stats = inherited?.stats || defaults;
  for (const [key,value] of Object.entries(defaults)) if (stats[key] === undefined) stats[key] = value;
  stats.kind = 'continuous'; stats.color = color; stats.stopped = null;
  delete stats.combos;
  const capacity = options.continuousRootCapacity ?? profile.continuousRootCapacity;
  const activeCapacity = options.continuousActiveRoots ?? profile.continuousActiveRoots;
  const closedCapacity = options.continuousClosedCapacity ?? profile.continuousClosedCapacity;
  const poolCapacity = options.resultPoolCapacity ?? profile.resultPoolCapacity;
  let jobIndex = 0, wideJobIndex = 0, rootFamilyTurn = 0, activeIndex = 0, schedulingTurn = 0, finished = false, workMs = inherited?.stats.ms || 0;
  const contextKey = root => `${C.stateKey(root.state)}|${root.k}|${root.htm}|${S.rotCount(tokensOf(root.alg))}|${root.frame}|${centerFrameAfter(root.alg)}|${task.objective === 'mcc' ? root.alg : ''}`;
  const inheritedByKey = new Map();
  const physicalStates = new Set();
  const sharedBestHtm = new Map();
  const leadingGrips = new Map();
  const observeState = state => {
    const key = ['', 'y', 'y2', "y'"].map(r => C.stateKey(reframeState(state, r))).sort()[0];
    if (physicalStates.has(key)) return;
    if (physicalStates.size >= closedCapacity) { stats.physicalCoverageSaturated = true; return; }
    physicalStates.add(key); stats.uniqueMacroStates = physicalStates.size;
  };
  for (const record of inherited?.continuations || []) {
    const key = contextKey(record.root);
    if (!inheritedByKey.has(key)) inheritedByKey.set(key, []);
    inheritedByKey.get(key).push(record);
  }
  const liveBeams = new Set((inherited?.continuations || []).filter(r => !r.item.done).map(r => r.cursor));
  // A paused beam owns its entire next-layer map, not just a label. Bound
  // those maps separately; inherited owners are retained, never restarted,
  // while leaving headroom for newly discovered roots when capacity isn't fixed.
  const liveBeamCapacity = options.continuousLiveBeamCapacity != null
    ? Math.max(options.continuousLiveBeamCapacity, liveBeams.size)
    : Math.max(activeCapacity * 2, liveBeams.size + Math.min(8, activeCapacity));
  intake.sort((a,b) => Number(inheritedByKey.has(contextKey(b))) - Number(inheritedByKey.has(contextKey(a))));
  const accept = (r, root = null, mode = r?.mode, refine = true) => {
    if (!r) return;
    const candidate = { ...r, steps: r.steps.map(s => ({ ...s })), color, target: task.target,
      objective: task.objective, inspection: root?.inspection ?? r.inspection ?? COLOR_ROT[color],
      preSolvePairs: root?.k ?? r.preSolvePairs ?? Math.max(0, task.xcross),
      preSolveSource: root?.origin ?? r.preSolveSource, actualRootMask: root?.mask ?? r.actualRootMask,
      mode: mode || 'zb', searchMode: task.preSolveInput ? 'provided' : 'automatic', engine: 'continuous', provedOptimal: false,
      proofScope: 'ongoing human-macro search', mccProved: false };
    const alg = candidate.steps.map(s => s.alg).join(' '), ts = tokensOf(alg);
    const execution = [candidate.mode,candidate.inspection,candidate.preSolvePairs,...candidate.steps.map(s=>
      [s.stage,s.slot,s.marked,s.logicalAlg,s.alg].join(':'))].join('|');
    if(!candidate.equivalents?.length && acceptedExecutions.has(execution))return;
    candidate.htm = S.htmOf(ts); candidate.rot = S.rotCount(ts); candidate.mcc = S.mccOf(alg, ts);
    candidate.penalty = S.humanPenalty(candidate.steps);
    candidate.score = task.objective === 'mcc' ? candidate.mcc * 1e6 + candidate.htm * 1e3 : candidate.htm * 1e6 + candidate.mcc * 1e3;
    if (!validateResult(scramble, candidate, task)) { stats.invalidResults++; return; }
    if(acceptedExecutions.size>=8192)acceptedExecutions.delete(acceptedExecutions.values().next().value);
    acceptedExecutions.add(execution);
    if(archive.considers(candidate))archive.add(candidate);
    candidate.equivalents = (candidate.equivalents || []).filter(e => validateResult(scramble, e, task));
    const key = S.solutionPlanKey(scramble, candidate), prior = resultGroups.get(key);
    if (prior) {
      const variants = prior.equivalents?.map(e=>e.steps.map(s=>s.alg).join(' ')).join('|');
      const grouped = S.deduplicateSolutions(scramble, [prior, candidate], 1)[0];
      if (grouped === prior) {
        if(variants !== prior.equivalents?.map(e=>e.steps.map(s=>s.alg).join(' ')).join('|'))revision++;
        return;
      }
      results.splice(results.indexOf(prior), 1);
    }
    const previousBest = results[0];
    resultGroups.set(key, candidate); results.push(candidate);
    results.sort((a, b) => compareResults(a, b, task.objective));
    if (results.length > poolCapacity) {
      const dropped = results.pop(); resultGroups.delete(S.solutionPlanKey(scramble, dropped));
    }
    const rank=results.indexOf(candidate)+1;
    if (rank>0 && rank<=Math.max(12,task.resultCount*2)) archive.promote(candidate,rank);
    recordSlotRank(candidate,rank,task.resultCount,stats.slotSearch);
    stats.resultsFound++;
    revision++;
    if (!previousBest || compareResults(results[0], previousBest, task.objective) < 0) stats.lastImprovementMs = Math.round(performance.now() - began);
    bestControl.bestHtm = results.length >= task.resultCount ? results[task.resultCount - 1].htm : Infinity;
    bestControl.leadHtm = results[0]?.htm ?? Infinity;
    options.onCandidate?.(candidate);
    if (extreme && refine && results[0]===candidate && (!previousBest || compareResults(candidate,previousBest,task.objective)<0)) {
      const cross=candidate.steps[0];
      if (root && !task.preSolveInput && cross?.stage.endsWith('Cross') && cross.stage!=='PseudoCross') {
        const alg=cross.logicalAlg??cross.alg, key=candidate.inspection+'|'+alg;
        if (!leadingGrips.has(key)) {
          const frame=orientationIndex(C.invertAlg(COLOR_ROT[color])+' '+candidate.inspection);
          if (leadingGrips.size>=64) leadingGrips.delete(leadingGrips.keys().next().value);
          leadingGrips.set(key,sameEndExecutions(alg,frame,preFaces));
        }
        for (const grip of leadingGrips.get(key)) {
          const inspection=simplifyRotation(COLOR_ROT[color]+' '+ORIENTATIONS[grip.initialFrame]);
          if (grip.alg!==alg || inspection!==candidate.inspection)
            replayAlias(candidate,{...root,alg:grip.alg,inspection},mode,false);
        }
      }
      const lead=results[0];
      for (const better of S.regrippedFinishes(lead,task)) accept({...lead,...better,equivalents:[]},null,lead.mode,false);
      for (const variant of S.yawExecutionVariants(lead,task,tables)) accept({...lead,...variant,equivalents:[]},null,lead.mode,false);
    }
  };
  const estimate = root => {
    let score = root.htm;
    for (let s = 0; s < 4; s++) if (!(root.mask & (1 << s))) {
      const p = S.SLOTS[s], d = S.pairDistTable(s);
      score += d[(root.state.cpos[p.c] * 24 + root.state.crot[p.c]) * 288 + root.state.epos[p.e] * 24 + root.state.erot[p.e]];
    }
    return score;
  };
  function replayAlias(candidate,alias,mode,refine=true) {
    const original = candidate.steps.some(s => s.logicalAlg !== undefined) ? logicalSteps(candidate.steps) : candidate.steps;
    const steps = original[0]?.stage.endsWith('Cross')
      ? S.cleanSteps([{ ...original[0], alg: alias.alg }, ...original.slice(1)]) : original;
    accept({ ...candidate, steps }, alias, mode,refine);
    const shorter = S.boundaryExecution(steps, task);
    if (shorter) accept({ ...candidate, ...shorter }, alias, mode,refine);
  }
  const addRoot = (alg, state, inspection, k, frame, origin, imported = false) => {
    const mask = solvedMask(state);
    if (!crossSolved(state) || popcount(mask) < k) return;
    if (!imported) stats.generatedRoots++;
    const htm = S.htmOf(tokensOf(alg)), rot = S.rotCount(tokensOf(alg));
    const root = { alg, state, inspection, k, frame, origin, mask, htm };
    const key = contextKey(root);
    if (closed.has(key)) {
      stats.equivalentRoots++;
      for (const sample of closed.get(key)) replayAlias(sample,root,sample.mode);
      return;
    }
    if (contexts.has(key)) {
      stats.equivalentRoots++;
      const group = contexts.get(key);
      if (!group.aliases.some(r => r.inspection === inspection && r.alg === alg)) {
        group.aliases.push(root);
        group.aliases.sort((a, b) => S.mccOf(a.alg, tokensOf(a.alg)) - S.mccOf(b.alg, tokensOf(b.alg)));
        group.aliases.length = Math.min(3, group.aliases.length);
        for (const sample of group.tails) {
          replayAlias(sample,root,sample.mode);
        }
      }
      return;
    }
    if (contexts.size >= capacity) {
      waitingFrames.push(root);
      return;
    }
    root.estimate = estimate(root);
    creative?.observeRoot(root);
    const group = { key, root, aliases: [root], branchIndex: 0, modeIndex: 0, markIndex: 0,
      markLists: new Map(), iterator: null, tails: [], tailIndex: new Map(), turnEvents: 0, started: false, created: stats.distinctRoots++,
      inherited: inheritedByKey.get(key)?.slice() || [], phase: 'beam', pendingEvent: null,
      turns: 0, improvements: 0, bestScore: Infinity, furthestMask:popcount(root.mask),
      completed: new Set((inheritedByKey.get(key) || []).map(r => `${r.mode}|${r.cr.marked?.alg || ''}`)) };
    contexts.set(key, group); queued.push(group);
  };
  for (const seed of options.seedResults || []) accept(seed);
  const maxDepth = task.maxHtm > 0 ? Math.min(task.preMaxDepth, task.maxHtm) : task.preMaxDepth;
  const allFace = moves.every(t => 'URFDLB'.includes(t[0]));
  if (inherited) for (const job of inherited.jobs) jobs.push({ ...job, cursor: job.cursor || null });
  else if (moves.length && !task.preSolveInput) for (const k of ks) for (const slots of slotCombinations(k)) {
    const lower = preSolveLowerBound(canonical, { k, slots, moves });
    for (let depth = lower; depth <= maxDepth; depth++) {
      jobs.push({ family: 'face', k, slots, depth, frame: 0, cursor: null, complete: false });
      if (!allFace) for (let frame = 0; frame < ORIENTATIONS.length; frame++) jobs.push({ family: 'wide', k, slots, depth, frame, cursor: null, complete: false });
    }
  }
  jobs.sort((a, b) => (a.family === 'face' ? 0 : 1) - (b.family === 'face' ? 0 : 1) || a.depth - b.depth || a.frame - b.frame);
  // A second family permits paths that pass through an earlier completed
  // pre-solve. These are real longer roots, independently resumable.
  if (!task.preSolveInput) for (const k of ks) for (const slots of slotCombinations(k)) {
    const lower = preSolveLowerBound(canonical, { k, slots, moves });
    for (let depth = lower + 1; depth <= maxDepth; depth++) jobs.push({ family: 'extended-face', k, slots, depth, frame: 0, cursor: null, complete: false, extended: true });
  }
  if(!task.preSolveInput) for(const faces of representativeMoveSubsets(preFaces)) for(const k of ks) for(const slots of slotCombinations(k)) {
    const lower=preSolveLowerBound(canonical,{k,slots,moves});
    for(let depth=lower;depth<=maxDepth;depth++)jobs.push({family:'subset-face',k,slots,depth,frame:0,faces,automaton:executionAutomaton(faces),cursor:null,complete:false});
  }
  const asymmetric=preFaces && ['URFDLB','urfdlb','MES'].some(set=>[...set].some(f=>preFaces.has(f)) && [...set].some(f=>!preFaces.has(f)));
  if (!task.preSolveInput && task.maxRot > 0 && (asymmetric || task.objective==='mcc')) {
    for (const k of ks) for (const slots of slotCombinations(k)) {
      const lower = preSolveLowerBound(canonical,{k,slots,moves:S.FACE_TOKENS});
      for(let depth=Math.max(2,lower);depth<=maxDepth;depth++)
        jobs.push({family:'rotation',k,slots,depth,frame:0,cursor:null,complete:false});
    }
  }
  for (const job of jobs) {
    const descriptor = [job.family,job.k,job.slots.join(''),job.depth,job.frame,[...(job.faces||[])].sort().join('')].join('/');
    let hash=0; for(const ch of descriptor)hash=(Math.imul(hash,31)+ch.charCodeAt(0))>>>0;
    job.partition=hash;
  }
  let ownedJobs=jobs, faceJobs = jobs.filter(j => j.family !== 'wide'), wideJobs = jobs.filter(j => j.family === 'wide');
  if (!inherited && crossSolved(canonical)) for (const k of ks)
    for(const root of S.preserveCrossRoots(canonical,k,tables,task))
      addRoot(root.alg,root.state,COLOR_ROT[color],k,0,root.alg?'preserved-cross':'already-complete');
  const startIterator = group => {
    while (group.inherited.length) {
      const record = group.inherited.shift();
      if (record.item.done) continue;
      group.started = true; group.mode = record.mode;
      group.iterator = record.cursor; group.pendingEvent = record.item;
      record.forward = r => collect(group, r);
      stats.resumedContinuations++;
      return true;
    }
    while (group.branchIndex < branches.filter(b => b.k === group.root.k).length) {
      const branch = branches.filter(b => b.k === group.root.k)[group.branchIndex];
      if (!group.markLists.has(group.branchIndex)) group.markLists.set(group.branchIndex,
        branch.marked && popcount(group.root.mask) < branch.k + 1
          ? S.findMarkedPairs(group.root.state, task.faces, task.maxRot, tables, options.markedVariants ?? 12, task.objective) : [null]);
      const marks = group.markLists.get(group.branchIndex);
      if (group.markIndex >= marks.length) { group.branchIndex++; group.markIndex = 0; group.modeIndex = 0; continue; }
      if (group.modeIndex >= modes.length) { group.markIndex++; group.modeIndex = 0; continue; }
      const mode = modes[group.modeIndex], root = group.root;
      if (group.phase === 'beam' && group.completed.has(`${mode}|${marks[group.markIndex]?.alg || ''}`)) { group.modeIndex++; continue; }
      if (group.phase === 'beam' && liveBeams.size >= liveBeamCapacity) return 'blocked';
      group.modeIndex++;
      if (!group.started) { group.started = true; stats.evaluatedRoots++; }
      const rootSteps = [{ stage: `${'X'.repeat(root.k)}Cross`, alg: root.alg, actualPairs: popcount(root.mask), source: 'joint-presearch' }];
      group.mode = mode;
      const cursor = group.phase === 'beam' ? S.continueFromPreSolveBeamCursor : S.continueFromPreSolveCursor;
      group.iterator = cursor(root.state, { alg: root.alg, htm: root.htm,
        mask: root.mask, crossKind: root.k, marked: marks[group.markIndex], rootSteps }, tables,
        { ...task, mode, beam: options.beam ?? profile.beam,
          macroPerState: options.macroPerState ?? profile.macroPerState,
          genPerState: options.genPerState ?? profile.genPerState,
          searchStats: group.phase === 'beam' ? stats : null, onBeamResult: r => collect(group, r), onExtraResult:r=>collect(group,r),
          llCache, llCacheCapacity: options.llCacheCapacity ?? profile.llCacheCapacity,
          continuousLabelCapacity: options.continuousLabelCapacity ?? profile.continuousLabelCapacity, control: bestControl, memoryControl,
          sharedBestHtm, continuousClosedCapacity: closedCapacity,
          extendedGrammar: extreme,
          ...(extreme && mode === 'zb' && task.target === 'full' ? {
            zbTotal: true, zbStats, zbCache,
            zbAllowance: () => {
              const wave = Math.floor(workMs/15000);
              return {wave,zbSearchLimit:(wave+1)*(options.zbTotalSearchLimit ?? profile.zbTotalSearchLimit),
                zbTotalNodeLimit:(wave+1)*(options.zbTotalNodeLimit ?? profile.zbTotalNodeLimit),
                zbNodeBudget:options.zbTotalNodeBudget ?? profile.zbTotalNodeBudget};
            },
            zbSearchLimit: options.zbTotalSearchLimit ?? profile.zbTotalSearchLimit,
            zbNodeBudget: options.zbTotalNodeBudget ?? profile.zbTotalNodeBudget,
            zbTotalNodeLimit: options.zbTotalNodeLimit ?? profile.zbTotalNodeLimit,
            zbMaxDepth: options.zbTotalMaxDepth ?? profile.zbTotalMaxDepth,
            zbSuffixThreshold: options.zbTotalSuffixThreshold ?? profile.zbTotalSuffixThreshold,
          } : {}) });
      if (group.phase === 'beam') liveBeams.add(group.iterator);
      return true;
    }
    if (group.phase === 'beam' && task.target !== 'cross') {
      group.phase = 'broad'; group.branchIndex = group.markIndex = group.modeIndex = 0;
      return startIterator(group);
    }
    return false;
  };
  const tailKey = r => [r.mode,...r.steps.map(s=>[s.stage,s.slot,s.marked,s.correction,s.source,s.logicalAlg??s.alg].join(':'))].join('|');
  const collect = (group, candidate) => {
    const sample = { ...candidate, mode: group.mode };
    const progress = task.objective === 'mcc' ? candidate.mcc : candidate.htm;
    if (progress < group.bestScore) { group.bestScore = progress; group.improvements++; }
    const key=tailKey(sample), previous=group.tailIndex.get(key);
    if (!previous || compareResults(sample,previous,task.objective)<0) {
      if (previous) group.tails.splice(group.tails.indexOf(previous),1);
      group.tailIndex.set(key,sample);
      group.tails.push(sample); group.tails.sort((a,b) => compareResults(a,b,task.objective));
      if (group.tails.length > profile.tailCandidateCapacity) group.tailIndex.delete(tailKey(group.tails.pop()));
    }
    // Every alias receives both the original and the joined execution on
    // first discovery. An alias registered later replays the retained tails.
    if (previous && !candidate.equivalents?.length) return;
    for (const alias of group.aliases) replayAlias(candidate,alias,group.mode);
  };
  const activate = () => {
    while (active.length < activeCapacity && queued.length) {
      // Alternate low estimated cost with FIFO coverage, without deleting roots.
      const fifo = schedulingTurn++ % 4 === 3;
      const exploration = Math.log(2 + schedulingTurn);
      let pick = -1, lowest = Infinity;
      for (let i = 0; i < queued.length; i++) {
        const g = queued[i];
        if (!g.iterator && !g.inherited.length && g.phase !== 'broad' && !g.completed.size && liveBeams.size >= liveBeamCapacity) continue;
        const visits = 1 + g.turns;
        const priority = g.root.estimate + 2 * Math.log2(visits)
          - (extreme ? 3 * (g.improvements / visits + Math.sqrt(2 * exploration / visits)) : 0);
        if (fifo || priority < lowest) { pick = i; lowest = priority; }
        if (fifo) break;
      }
      if (pick < 0) break;
      const group = queued.splice(pick,1)[0];
      active.push(group);
    }
  };
  const retireGroup = group => {
    if (group.iterator) {
      liveBeams.delete(group.iterator);
      group.iterator.return?.();
      group.iterator = null;
    }
    for (const rec of group.inherited) {
      liveBeams.delete(rec.cursor);
      rec.cursor?.return?.();
    }
    group.inherited.length = 0;
    closed.set(group.key, group.tails);
    contexts.delete(group.key);
  };
  const reclaimColdRoot = () => {
    if (!queued.length || closed.size >= closedCapacity) return false;
    let pick = -1, worstScore = -Infinity;
    for (let i = 0; i < queued.length; i++) {
      const g = queued[i];
      const hopeless = task.objective === 'htm' && g.root.htm > bestControl.bestHtm;
      if (!hopeless && (g.turns < 2 || g.inherited.length > 0)) continue;
      const sc = (hopeless ? 1e6 : 0) + g.root.estimate + g.turns * 3 + (g.phase === 'broad' ? 4 : 0);
      if (sc > worstScore) { worstScore = sc; pick = i; }
    }
    if (pick < 0) return false;
    const [victim] = queued.splice(pick, 1);
    retireGroup(victim);
    stats.retiredRoots = (stats.retiredRoots || 0) + 1;
    return true;
  };
  const advanceContinuation = () => {
    activate(); if (!active.length) return false;
    activeIndex %= active.length;
    const group = active[activeIndex];
    const started = group.iterator ? true : startIterator(group);
    if (started === 'blocked') {
      group.turns++; active.splice(activeIndex,1); queued.push(group); return true;
    }
    if (!started) {
      closed.set(group.key, group.tails); contexts.delete(group.key); active.splice(activeIndex, 1); stats.tasksCompleted++; return true;
    }
    const item = group.iterator.next();
    group.pendingEvent = null;
    if (item.done) {
      if (item.value) collect(group, item.value);
      liveBeams.delete(group.iterator); group.iterator = null;
    }
    else {
      const event = item.value;
      if(event.mask!==undefined && popcount(event.mask)>group.furthestMask) {
        group.improvements+=popcount(event.mask)-group.furthestMask;
        group.furthestMask=popcount(event.mask);
      }
      if (event.kind === 'memory-limit') { stats.stopped = 'memory'; finished = true; return true; }
      if (event.kind === 'macro-node') stats.macroNodes++;
      if (event.state && ['macro-node','macro-request'].includes(event.kind)) observeState(event.state);
      if (creative && event.steps) creative.observe({st:event.state,mask:event.mask,steps:event.steps},group.root,group.mode);
      if (event.kind === 'computed-progress') stats.computedNodes += event.nodes;
      if (event.kind === 'macro-candidate') {
        stats.macroCandidates++;
        if (event.source === 'f2l-library') stats.libraryAttempts++;
        if (event.source === 'computed-trigger') stats.computedAttempts++;
        if (event.source === 'recognized-variant') stats.alternativeAttempts++;
        if (event.emptySlot) stats.emptySlotAttempts++;
        if (event.multiSlot) stats.multiSlotAttempts++;
      }
      if (event.kind === 'll-evaluated') stats.llEvaluations++;
      if (event.kind === 'll-cache-hit' && group.phase !== 'beam') stats.llCacheHits = (stats.llCacheHits || 0) + 1;
      if (event.kind === 'll-prefix-rescore' && group.phase !== 'beam') stats.llPrefixRescores=(stats.llPrefixRescores||0)+1;
      if (event.kind === 'equivalent') stats.equivalentStates++;
      if (event.kind === 'dominated') stats.dominatedStates++;
      if (event.candidate) collect(group, event.candidate);
    }
    // A large subtree must not occupy an active slot until fully exhausted.
    // Rotate its live iterator back to the queue; later it resumes at next().
    if (++group.turnEvents >= (options.continuousTurnEvents ?? 64) && queued.length) {
      group.turnEvents = 0; group.turns++; active.splice(activeIndex, 1); queued.push(group); stats.continuationSwitches++;
    } else activeIndex++;
    activeIndex %= Math.max(1, active.length);
    return true;
  };
  const advanceRoot = deadline => {
    if (contexts.size >= capacity && (waitingFrames.length || intake.length || ownedJobs.some(j => !j.complete))) {
      for (let r = 0; r < 4 && contexts.size >= capacity; r++) if (!reclaimColdRoot()) break;
    }
    const pending = waitingFrames.length ? waitingFrames : intake;
    if (pending.length && contexts.size < capacity) {
      for (let i = 0; i < 24 && pending.length && contexts.size < capacity; i++) {
        const root = pending.shift();
        addRoot(root.alg, root.state, root.inspection, root.k, root.frame, root.origin, true);
      }
      return true;
    }
    if (!jobs.length || contexts.size >= capacity) return false;
    let job = null, laterRotation=null;
    // Wide execution has 24 frame jobs per depth. Equal weight per job would
    // starve normalized face search; reserve three quarters for that channel.
    const preferWide = rootFamilyTurn++ % 4 === 3;
    const primary = preferWide ? wideJobs : faceJobs, secondary = preferWide ? faceJobs : wideJobs;
    for (let i = 0; i < primary.length + secondary.length; i++) {
      const family = i < primary.length ? primary : secondary;
      const wide = family === wideJobs;
      const next = family[(wide ? wideJobIndex++ : jobIndex++) % family.length];
      if (next.complete) continue;
      if(next.family==='rotation' && S.ALL_FACES.every(f=>!preFaces||preFaces.has(f)) && workMs<15000) {
        laterRotation ||= next;
        continue;
      }
      job = next; break;
    }
    job ||= laterRotation;
    if (!job) return false;
    const face = job.family !== 'wide';
    if (!job.cursor) job.cursor = (face ? S.createFacePreSolveCursor : createPreSolveCursor)(canonical, { k: job.k, slots: job.slots,
      depth: job.depth, moves: face ? S.FACE_TOKENS : moves,
      initialFrame: job.frame, endDown: !face, objective: task.objective,
      continuePastGoal: !!job.extended,
      mixedBounds: !face && extreme && job.depth >= 8 && workMs >= 4000,
      pairPairBounds: face && (extreme || job.k >= 3),
      ...(face && job.family !== 'rotation' ? job.automaton||automaton : {}) });
    const part = job.cursor.step(options.rootQuantum ?? 2048, r => {
      if (face) for (const v of (job.family==='rotation'?rotatedExecutions:executionVariants)(r.moves.join(' '), job.faces||preFaces)) {
        addRoot(v.alg, reframeState(r.normalizedState, ORIENTATIONS[v.endFrame]),
          simplifyRotation([COLOR_ROT[color], ORIENTATIONS[v.initialFrame]].filter(Boolean).join(' ')), job.k, v.endFrame,
          job.family==='rotation'?'internal-rotation':'continuous-face');
      } else addRoot(r.moves.join(' '), reframeState(r.normalizedState, ORIENTATIONS[r.endFrame]),
        simplifyRotation([COLOR_ROT[color], ORIENTATIONS[job.frame]].filter(Boolean).join(' ')), job.k, r.endFrame, 'continuous-wide');
    }, deadline, () => contexts.size >= capacity);
    stats.nodes += part.nodes;
    if (part.done) { job.complete = true; job.cursor = null; }
    return true;
  };
  stats.warmupMs = (inherited?.stats.warmupMs || 0) + Math.round(performance.now() - began);
  let workTurn = 0, lastCreativeHits = 0, lastCreativeNodes = 0;
  const advancePre=deadline=>{
    if (!keyholePre) return false;
    const start=performance.now();
    let scanned=++preTurn%3===1 ? keyholePre.scan(2048,deadline,9) : 0;
    const advanced=performance.now()<deadline && keyholePre.step((r,root,mode)=>accept(r,root,mode,false));
    if (!advanced && !scanned && keyholePre.canScan(9)) scanned=keyholePre.scan(2048,deadline,9);
    stats.nodes+=scanned;
    if (advanced || scanned) keyholePre.stats.ms+=performance.now()-start;
    return !!(advanced||scanned||performance.now()>=deadline);
  };
  const session = {
    step(milliseconds = 30) {
      if (finished) return session.snapshot();
      const stepStarted = performance.now(), deadline = stepStarted + Math.max(1, milliseconds);
      creative?.advanceInitial(Math.min(deadline,stepStarted+3));
      while (!finished && performance.now() < deadline) {
        if (closed.size >= closedCapacity) { stats.stopped = 'memory'; finished = true; break; }
        const rootsTurn = workTurn++ % 4 === 0;
        let creativeTurn = false;
        if (creative) {
          const c=stats.creative, slots=stats.slotSearch;
          const hits=c.pseudoRoots+c.jointHits+c.wideHits+slots.rankGains;
          const nodes=c.nodes+slots.nodes;
          if (hits !== lastCreativeHits) { lastCreativeHits=hits; lastCreativeNodes=nodes; }
          const spent=nodes-lastCreativeNodes;
          const interval = (workMs < 15000 ? 16 : workMs < 60000 ? 8 : 5) * (spent > 96000 ? 4 : spent > 32000 ? 2 : 1);
          creativeTurn = workTurn % interval === 0;
        }
        const advanced = (extreme && workTurn%17===0 && advancePre(deadline)) || (creativeTurn && creative.step()) ||
          (rootsTurn ? advanceRoot(deadline) || advanceContinuation() : advanceContinuation() || advanceRoot(deadline)) ||
          creative?.step() || (extreme && advancePre(deadline));
        if (!advanced) {
          const drained = !contexts.size && !waitingFrames.length && !intake.length && ownedJobs.every(j=>j.complete);
          stats.stopped = stats.retiredRoots || !drained ? 'bounded' : 'exhausted';
          finished = true; break;
        }
      }
      workMs += performance.now() - stepStarted;
      return session.snapshot();
    },
    snapshot() {
      stats.ms = Math.round(workMs);
      if(rankedRevision!==revision || rankedCount!==task.resultCount){
        if (task.target !== 'cross') {
          const topSlice = results.slice(0, Math.min(results.length, Math.max(task.resultCount, 8)));
          for (const cand of topSlice) {
            if (cand._yawOpt) continue;
            cand._yawOpt = true;
            for (const variant of S.yawExecutionVariants(cand, task, tables)) {
              accept({ ...cand, ...variant, equivalents: [] }, null, cand.mode, false);
            }
          }
        }
        ranked=S.deduplicateSolutions(scramble,results,task.resultCount).map(r=>({...r,equivalents:r.equivalents?.slice()}));
        rankedCount=task.resultCount;rankedRevision=revision;
      }
      return { results:ranked, finished,
        diagnostics: { ...stats, queuedRoots: queued.length, activeRoots: active.length,
          retainedRootContexts: contexts.size, rootCapacity: capacity, closedContexts: closed.size, inheritedRootsPending: intake.length, pendingFrames: waitingFrames.length,
          retainedLabels: memoryControl.labelRecords, labelCapacity: memoryControl.labelCapacity,
          retainedLlEntries: llCache.size,
          liveBeamCursors: liveBeams.size, liveBeamCapacity,
          rootJobs: ownedJobs.length, completedRootJobs: ownedJobs.filter(j => j.complete).length,
          retainedStacks: ownedJobs.filter(j => j.cursor && !j.cursor.done).length,
          zbTotal: { ...zbStats, cached: zbCache.size, enabled: extreme },
          bestHtm: results[0]?.htm, bestMcc: results[0]?.mcc, coverageComplete: finished && stats.stopped === 'exhausted' } };
    },
    resume() { return session; },
    archiveCandidates() { return archive.results(); },
    setExtreme() {
      extreme = true;
      keyholePre??=createKeyholePreSolveSearch(canonical,tables,{...task,llCache});
      if (keyholePre) stats.keyholePreSolve=keyholePre.stats;
      if (!creative && task.target !== 'cross') {
        creative=createCreativeSearch(canonical,tables,{...task,llCache},branches,accept,stats,inherited?.slotSearch,Boolean(keyholePre));
        for (const g of contexts.values()) if (!g.root.alg) creative.observeRoot(g.root);
      }
      return session;
    },
    setShard(index, total, buffer) {
      shard=index; shardCount=total;
      const owns = j => (shard === 0 && j.cursor) || j.partition % shardCount === shard;
      ownedJobs=jobs.filter(owns);faceJobs=ownedJobs.filter(j=>j.family!=='wide');wideJobs=ownedJobs.filter(j=>j.family==='wide');
      creative?.setShard(index,total);
      keyholePre?.setShard?.(index,total);
      sharedBound = buffer ? new Int32Array(buffer) : null;
      return session;
    },
    setPeerBound(value) { peerBound = Number.isFinite(value) ? value : Infinity; },
    setBootstrap(milliseconds, nodes) { stats.bootstrapMs = milliseconds; stats.bootstrapNodes = nodes; },
    setResultCount(count) {
      task.resultCount = Math.max(1, Math.min(50, Number(count) || 1));
      bestControl.bestHtm = results.length >= task.resultCount ? results[task.resultCount - 1].htm : Infinity;
    bestControl.leadHtm = results[0]?.htm ?? Infinity;
    },
    setMemoryControl(shared) {
      if ((memoryControl.labelRecords || 0) !== 0) throw new Error('cannot transfer active label ownership');
      memoryControl = shared;
    },
    dispose() {
      for (const group of new Set([...queued,...active])) group.iterator?.return();
      for (const record of inherited?.continuations || []) record.cursor.return();
      queued.length = active.length = intake.length = waitingFrames.length = jobs.length = 0;
      contexts.clear(); closed.clear(); finished = true; stats.stopped = 'disposed';
      liveBeams.clear(); zbCache.clear(); sharedBestHtm.clear(); leadingGrips.clear(); creative?.dispose();
      keyholePre?.dispose();
      if (!creative) inherited?.slotSearch?.dispose();
    },
  };
  return session;
}
