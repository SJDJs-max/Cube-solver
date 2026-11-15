import * as C from './cube.mjs';
import * as S from './solver.mjs';
import { createPreSolveCursor, preSolveLowerBound } from './presearch-ida.mjs';
import { preSolveBranches, slotCombinations } from './search-planner.mjs';
import { centersAfter } from './centers.mjs';
import { COLOR_ROT, ORIENTATIONS, reframeState, simplifyRotation, executionVariants, executionAutomaton } from './orientation.mjs';
import { normalizeTask, tokensOf, isRotation, solvedMask, crossSolved, popcount, validateResult, compareResults } from './search-task.mjs';
import { searchProfile } from './search-profiles.mjs';
import { representativeMoveSubsets } from './search-portfolio.mjs';

export function createTargetSearch(scramble, tables, color, options = {}) {
  const task = normalizeTask({ ...options, color, humanF2L: true });
  if (!['full', 'f2l', 'cross'].includes(task.target)) throw new Error('unknown continuous target');
  const profile = searchProfile(options.effort || 3);
  const began = performance.now(), canonical = reframeState(C.applyAlg(C.solvedState(), scramble), COLOR_ROT[color]);
  S.buildCrossTable(); for (let s = 0; s < 4; s++) S.pairDistTable(s);
  const moves = [...C.MOVES.keys()].filter(t => !isRotation(t) && (!task.faces || task.faces.has(t[0])));
  const automaton = executionAutomaton(task.faces), branches = preSolveBranches(task);
  const ks = [...new Set(branches.map(b => b.k))], modes = task.target === 'full' && task.mode === 'auto' ? ['zb', 'cfop'] : [task.mode === 'cfop' ? 'cfop' : 'zb'];
  const inherited = options.normalState;
  const jobs = [], queued = [], active = [], contexts = new Map(), closed = new Map();
  const intake = inherited?.roots?.slice() || [];
  const llCache = inherited?.llCache || new Map();
  const resultGroups = new Map(), results = [], bestControl = { bestHtm: Infinity };
  let extreme = false;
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
  const contextKey = root => `${C.stateKey(root.state)}|${root.k}|${root.htm}|${S.rotCount(tokensOf(root.alg))}|${root.frame}|${JSON.stringify(centersAfter(root.alg))}|${task.objective === 'mcc' ? root.alg : ''}`;
  const inheritedByKey = new Map();
  const physicalStates = new Set();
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
  // those maps separately; inherited owners are retained, never restarted.
  const liveBeamCapacity = Math.max(options.continuousLiveBeamCapacity ?? activeCapacity * 2, liveBeams.size);
  intake.sort((a,b) => Number(inheritedByKey.has(contextKey(b))) - Number(inheritedByKey.has(contextKey(a))));
  const accept = (r, root = null, mode = r?.mode) => {
    if (!r) return;
    const candidate = { ...r, steps: r.steps.map(s => ({ ...s })), color, target: task.target,
      objective: task.objective, inspection: root?.inspection ?? r.inspection ?? COLOR_ROT[color],
      preSolvePairs: root?.k ?? r.preSolvePairs ?? Math.max(0, task.xcross),
      preSolveSource: root?.origin ?? r.preSolveSource, actualRootMask: root?.mask ?? r.actualRootMask,
      mode: mode || 'zb', searchMode: task.preSolveInput ? 'provided' : 'automatic', engine: 'continuous', provedOptimal: false,
      proofScope: 'ongoing human-macro search', mccProved: false };
    const alg = candidate.steps.map(s => s.alg).join(' '), ts = tokensOf(alg);
    candidate.htm = S.htmOf(ts); candidate.rot = S.rotCount(ts); candidate.mcc = S.mccOf(alg, ts);
    candidate.penalty = S.humanPenalty(candidate.steps);
    candidate.score = task.objective === 'mcc' ? candidate.mcc * 1e6 + candidate.htm * 1e3 : candidate.htm * 1e6 + candidate.mcc * 1e3;
    if (!validateResult(scramble, candidate, task)) { stats.invalidResults++; return; }
    candidate.equivalents = (candidate.equivalents || []).filter(e => validateResult(scramble, e, task));
    const key = S.solutionPlanKey(scramble, candidate), prior = resultGroups.get(key);
    if (prior) {
      const grouped = S.deduplicateSolutions(scramble, [prior, candidate], 1)[0];
      if (grouped === prior) return;
      results.splice(results.indexOf(prior), 1);
    }
    const previousBest = results[0];
    resultGroups.set(key, candidate); results.push(candidate);
    results.sort((a, b) => compareResults(a, b, task.objective));
    if (results.length > poolCapacity) {
      const dropped = results.pop(); resultGroups.delete(S.solutionPlanKey(scramble, dropped));
    }
    stats.resultsFound++;
    if (!previousBest || compareResults(results[0], previousBest, task.objective) < 0) stats.lastImprovementMs = Math.round(performance.now() - began);
    bestControl.bestHtm = results[0]?.htm ?? Infinity;
    options.onCandidate?.(candidate);
  };
  const estimate = root => {
    let score = root.htm;
    for (let s = 0; s < 4; s++) if (!(root.mask & (1 << s))) {
      const p = S.SLOTS[s], d = S.pairDistTable(s);
      score += d[(root.state.cpos[p.c] * 24 + root.state.crot[p.c]) * 288 + root.state.epos[p.e] * 24 + root.state.erot[p.e]];
    }
    return score;
  };
  const addRoot = (alg, state, inspection, k, frame, origin, imported = false) => {
    const mask = solvedMask(state);
    if (!crossSolved(state) || popcount(mask) < k) return;
    if (!imported) stats.generatedRoots++;
    const htm = S.htmOf(tokensOf(alg)), rot = S.rotCount(tokensOf(alg));
    const root = { alg, state, inspection, k, frame, origin, mask, htm };
    const key = contextKey(root);
    if (closed.has(key)) {
      stats.equivalentRoots++;
      for (const sample of closed.get(key)) accept({ ...sample,
        steps: S.cleanSteps([{ ...sample.steps[0], alg }, ...sample.steps.slice(1)]) }, root, sample.mode);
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
          accept({ ...sample, steps: S.cleanSteps([{ ...sample.steps[0], alg }, ...sample.steps.slice(1)]) }, root, sample.mode);
        }
      }
      return;
    }
    root.estimate = estimate(root);
    const group = { key, root, aliases: [root], branchIndex: 0, modeIndex: 0, markIndex: 0,
      markLists: new Map(), iterator: null, tails: [], turnEvents: 0, started: false, created: stats.distinctRoots++,
      inherited: inheritedByKey.get(key)?.slice() || [], phase: 'beam', pendingEvent: null,
      turns: 0,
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
  if(!task.preSolveInput) for(const faces of representativeMoveSubsets(task.faces)) for(const k of ks) for(const slots of slotCombinations(k)) {
    const lower=preSolveLowerBound(canonical,{k,slots,moves});
    for(let depth=lower;depth<=maxDepth;depth++)jobs.push({family:'subset-face',k,slots,depth,frame:0,faces,automaton:executionAutomaton(faces),cursor:null,complete:false});
  }
  const faceJobs = jobs.filter(j => j.family !== 'wide'), wideJobs = jobs.filter(j => j.family === 'wide');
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
          searchStats: group.phase === 'beam' ? stats : null, onBeamResult: r => collect(group, r),
          llCache, llCacheCapacity: options.llCacheCapacity ?? profile.llCacheCapacity,
          continuousLabelCapacity: options.continuousLabelCapacity ?? profile.continuousLabelCapacity, control: bestControl, memoryControl,
          ...(extreme && mode === 'zb' && task.target === 'full' ? {
            zbTotal: true, zbStats, zbCache,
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
  const collect = (group, candidate) => {
    const sample = { ...candidate, mode: group.mode };
    if (!group.tails.some(t => t.steps.map(s => s.alg).join(' ') === sample.steps.map(s => s.alg).join(' '))) {
      group.tails.push(sample); group.tails.sort((a,b) => compareResults(a,b,task.objective));
      if (group.tails.length > profile.tailCandidateCapacity) group.tails.length = profile.tailCandidateCapacity;
    }
    for (const alias of group.aliases) accept({ ...candidate,
      steps: S.cleanSteps([{ ...candidate.steps[0], alg: alias.alg }, ...candidate.steps.slice(1)]) }, alias, group.mode);
  };
  const activate = () => {
    while (active.length < activeCapacity && queued.length) {
      // Alternate low estimated cost with FIFO coverage, without deleting roots.
      const priority = g => g.root.estimate + 2 * Math.log2(1 + g.turns);
      const ready = queued.map((g,i)=>({g,i})).filter(({g}) => g.iterator || g.inherited.some(r=>!r.item.done) ||
        g.phase === 'broad' || g.completed.size || liveBeams.size < liveBeamCapacity);
      if (!ready.length) break;
      if (schedulingTurn++ % 4 !== 3) ready.sort((a,b)=>priority(a.g)-priority(b.g));
      const group = queued.splice(ready[0].i,1)[0];
      active.push(group);
    }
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
      if (event.kind === 'memory-limit') { stats.stopped = 'memory'; finished = true; return true; }
      if (event.kind === 'macro-node') stats.macroNodes++;
      if (event.state && ['macro-node','macro-request'].includes(event.kind)) observeState(event.state);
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
    if (intake.length && contexts.size < capacity) {
      for (let i = 0; i < 24 && intake.length && contexts.size < capacity; i++) {
        const root = intake.shift();
        addRoot(root.alg, root.state, root.inspection, root.k, root.frame, root.origin, true);
      }
      return true;
    }
    if (!jobs.length || contexts.size >= capacity) return false;
    let job = null;
    // Wide execution has 24 frame jobs per depth. Equal weight per job would
    // starve normalized face search; reserve three quarters for that channel.
    const preferWide = rootFamilyTurn++ % 4 === 3;
    const primary = preferWide ? wideJobs : faceJobs, secondary = preferWide ? faceJobs : wideJobs;
    for (let i = 0; i < primary.length + secondary.length; i++) {
      const family = i < primary.length ? primary : secondary;
      const wide = family === wideJobs;
      const next = family[(wide ? wideJobIndex++ : jobIndex++) % family.length];
      if (!next.complete) { job = next; break; }
    }
    if (!job) return false;
    const face = job.family !== 'wide';
    if (!job.cursor) job.cursor = (face ? S.createFacePreSolveCursor : createPreSolveCursor)(canonical, { k: job.k, slots: job.slots,
      depth: job.depth, moves: face ? S.FACE_TOKENS : moves,
      initialFrame: job.frame, endDown: !face, objective: task.objective,
      continuePastGoal: !!job.extended,
      ...(face ? job.automaton||automaton : {}) });
    const part = job.cursor.step(options.rootQuantum ?? 2048, r => {
      if (face) for (const v of executionVariants(r.moves.join(' '), job.faces||task.faces)) {
        addRoot(v.alg, reframeState(r.normalizedState, ORIENTATIONS[v.endFrame]),
          simplifyRotation([COLOR_ROT[color], ORIENTATIONS[v.initialFrame]].filter(Boolean).join(' ')), job.k, v.endFrame, 'continuous-face');
      } else addRoot(r.moves.join(' '), reframeState(r.normalizedState, ORIENTATIONS[r.endFrame]),
        simplifyRotation([COLOR_ROT[color], ORIENTATIONS[job.frame]].filter(Boolean).join(' ')), job.k, r.endFrame, 'continuous-wide');
    }, deadline, () => contexts.size >= capacity);
    stats.nodes += part.nodes;
    if (part.done) { job.complete = true; job.cursor = null; }
    return true;
  };
  stats.warmupMs = (inherited?.stats.warmupMs || 0) + Math.round(performance.now() - began);
  let workTurn = 0;
  const session = {
    step(milliseconds = 30) {
      if (finished) return session.snapshot();
      const stepStarted = performance.now(), deadline = stepStarted + Math.max(1, milliseconds);
      while (!finished && performance.now() < deadline) {
        if (closed.size >= closedCapacity) { stats.stopped = 'memory'; finished = true; break; }
        const rootsTurn = workTurn++ % 4 === 0;
        const advanced = rootsTurn ? advanceRoot(deadline) || advanceContinuation() : advanceContinuation() || advanceRoot(deadline);
        if (!advanced) { stats.stopped = 'exhausted'; finished = true; break; }
      }
      workMs += performance.now() - stepStarted;
      return session.snapshot();
    },
    snapshot() {
      stats.ms = Math.round(workMs);
      return { results: S.deduplicateSolutions(scramble, results, task.resultCount), finished,
        diagnostics: { ...stats, queuedRoots: queued.length, activeRoots: active.length,
          retainedRootContexts: contexts.size, rootCapacity: capacity, closedContexts: closed.size, inheritedRootsPending: intake.length,
          retainedLabels: memoryControl.labelRecords, labelCapacity: memoryControl.labelCapacity,
          retainedLlEntries: llCache.size,
          liveBeamCursors: liveBeams.size, liveBeamCapacity,
          rootJobs: jobs.length, completedRootJobs: jobs.filter(j => j.complete).length,
          retainedStacks: jobs.filter(j => j.cursor && !j.cursor.done).length,
          zbTotal: { ...zbStats, cached: zbCache.size, enabled: extreme },
          bestHtm: results[0]?.htm, bestMcc: results[0]?.mcc, coverageComplete: finished && stats.stopped === 'exhausted' } };
    },
    resume() { return session; },
    setExtreme() { extreme = true; return session; },
    setBootstrap(milliseconds, nodes) { stats.bootstrapMs = milliseconds; stats.bootstrapNodes = nodes; },
    setResultCount(count) { task.resultCount = Math.max(1, Math.min(50, Number(count) || 1)); },
    setMemoryControl(shared) {
      if ((memoryControl.labelRecords || 0) !== 0) throw new Error('cannot transfer active label ownership');
      memoryControl = shared;
    },
    dispose() {
      for (const group of new Set([...queued,...active])) group.iterator?.return();
      for (const record of inherited?.continuations || []) record.cursor.return();
      queued.length = active.length = intake.length = jobs.length = 0;
      contexts.clear(); closed.clear(); finished = true; stats.stopped = 'disposed';
      liveBeams.clear(); zbCache.clear();
    },
  };
  return session;
}
