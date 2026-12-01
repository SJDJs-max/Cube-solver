import './vendor/algSpeed.js';
import * as S from '../src/solver.mjs';
import * as C from '../src/cube.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { createContinuousSearch } from '../src/continuous-search.mjs';
import { rankByColor } from './result-view.mjs';

S.setMccFn(alg => globalThis.algSpeed(alg));
let tables;
let continuousRun = null;
let pendingContinuousPause = false;
let pendingGuard = { sliceMs: 30, cooldownMs: 0 };
const retainedSessions = new Map();
let retainedScope = null;
const sessionKey = (scramble, color, opts) => JSON.stringify([scramble, color, opts.target || 'full',
  opts.xcross, !!opts.xcrossMarked, opts.mode, opts.objective, opts.maxRot, opts.maxHtm,
  opts.preMaxDepth, opts.faces ? [...opts.faces].sort() : null, opts.preFaces ? [...opts.preFaces].sort() : null, opts.extensions || [], opts.preSolveInput || null, opts.effort]);
function continuousReply(run, extra = {}) {
  const snapshots = [...run.sessions.values()].map(session => session.snapshot());
  const sendArchive = run.paused || extra.finished || performance.now()-(run.archiveSent||0)>2500;
  if(sendArchive)run.archiveSent=performance.now();
  self.postMessage({ continuous: true, progress: true, paused: run.paused,
    results: rankByColor(run.scramble, [...snapshots.flatMap(s => s.results), ...(run.initialResults || [])], run.opts.resultCount,run.colors),
    diagnostics: snapshots.map(s => s.diagnostics),
    ...(sendArchive?{archive:[...run.sessions.values()].flatMap(s=>s.archiveCandidates())}:{}), ...extra });
}
function pumpContinuous(run) {
  if (continuousRun !== run || run.paused) return;
  try {
    const color = run.colors[run.next++ % run.colors.length];
    if (!run.sessions.has(color)) {
      continuousReply(run, { initializing: color });
      const key = sessionKey(run.scramble, color, run.opts), retained = retainedSessions.get(key);
      if (retained) {
        retainedSessions.delete(key); retained.setResultCount(run.opts.resultCount); retained.setMemoryControl(run.memoryControl);
        run.sessions.set(color, createContinuousSearch(run.scramble, tables, color, { session: retained })
          .setShard(run.opts.shardIndex || 0,run.opts.shardCount || 1,run.opts.boundBuffer));
        continuousReply(run); run.sent = performance.now();
      } else {
      const seeds = (run.opts.seedResults || []).filter(r => r.color === color);
      let initializing = true;
      const session = createContinuousSearch(run.scramble, tables, color, { ...run.opts,
        memoryControl: run.memoryControl,
        continuousRootCapacity: Math.max(1, Math.floor((run.opts.continuousRootCapacity ?? 1024) / run.colors.length)),
        continuousActiveRoots: Math.max(1, Math.floor((run.opts.continuousActiveRoots ?? 8) / run.colors.length)),
        continuousClosedCapacity: Math.max(1, Math.floor((run.opts.continuousClosedCapacity ?? 50000) / run.colors.length)),
        seedResults: seeds, bootstrap: !seeds.length && !run.opts.shardIndex,
        onCandidate: r => {
          if (!initializing) return;
          run.initialResults = rankByColor(run.scramble, [...(run.initialResults || []), r], run.opts.resultCount,run.colors);
          if (performance.now() - run.sent > 180) { continuousReply(run, { initializing: color }); run.sent = performance.now(); }
        } });
      initializing = false; run.sessions.set(color, session.setShard(run.opts.shardIndex || 0,run.opts.shardCount || 1,run.opts.boundBuffer));
      continuousReply(run); run.sent = performance.now();
      }
    }
    run.sessions.get(color).step(run.sliceMs || 30);
    const snapshots = [...run.sessions.values()].map(s => s.snapshot());
    const finished = snapshots.some(s => s.diagnostics.stopped === 'memory') ||
      (run.sessions.size === run.colors.length && snapshots.every(s => s.finished));
    if (finished || performance.now() - run.sent > 180) {
      continuousReply(run, { finished }); run.sent = performance.now();
    }
    if (!finished) run.timer = setTimeout(() => pumpContinuous(run), run.cooldownMs || 0);
  } catch (error) { self.postMessage({ error: error.message || String(error), continuous: true }); }
}
const COLOR_ROT = { U: 'x2', D: '', F: "x'", B: 'x', R: 'z', L: "z'" };
async function parallelPreSearch(scramble, color, k, opts) {
  const started = performance.now();
  const frame = COLOR_ROT[color];
  let root = C.applyAlg(C.solvedState(), scramble);
  if (frame) root = C.reframe(root, frame);
  const count = Math.max(1, Math.min(24, opts.preThreads || 1));
  const budget = Math.max(1, opts.preSearchNodes || 150000);
  const maxResults = Math.max(opts.crossCand || 4, opts.resultCount > 1 ? Math.min(60, opts.resultCount * 3) : 0, 12);
  const tasks = [];
  for (let i = 0; i < count; i++) {
    const frameIndexes = Array.from({ length: 24 }, (_, f) => f).filter(f => f % count === i);
    if (!frameIndexes.length) continue;
    tasks.push(new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./presearch-worker.mjs', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => { worker.terminate(); data.error ? reject(new Error(data.error)) : resolve(data); };
      worker.onerror = event => { worker.terminate(); reject(new Error(event.message || '预解线程出错')); };
      worker.postMessage({ root, options: { k, faces: opts.faces ? [...opts.faces] : null, maxDepth: opts.preMaxDepth > 0 ? opts.preMaxDepth : k ? 6 + 3 * k : 8, maxRot: opts.maxRot, nodeLimit: Math.ceil(budget / count), maxResults: Math.max(1, Math.ceil(maxResults / count)), searchBeyondCandidates: !!opts.preContinueToDepth, frameIndexes } });
    }));
  }
  const parts = await Promise.all(tasks), roots = parts.flatMap(p => p.roots);
  const stats = parts.map(p => p.diagnostics);
  const stopped = stats.some(d => d.stopped === 'nodes') ? 'nodes' : stats.some(d => d.stopped === 'candidates') ? 'candidates' : 'depth';
  return { k, roots, diagnostics: { nodes: stats.reduce((n, d) => n + d.nodes, 0), nodeLimit: budget, maxDepth: stats[0].maxDepth, lastDepth: Math.max(...stats.map(d => d.lastDepth)), completedDepth: Math.min(...stats.map(d => d.completedDepth)), framesTried: stats.reduce((n, d) => n + d.framesTried, 0), rotationsFiltered: stats.reduce((n, d) => n + d.rotationsFiltered, 0), solutions: roots.length, threads: parts.length, elapsedMs: Math.round(performance.now() - started), stopped } };
}
self.onmessage = async ({ data }) => {
  try {
    if (data.command === 'continuous-pause' || data.command === 'continuous-resume') {
      pendingContinuousPause = data.command === 'continuous-pause';
      if (!continuousRun) return;
      continuousRun.paused = data.command === 'continuous-pause';
      clearTimeout(continuousRun.timer);
      continuousReply(continuousRun);
      if (!continuousRun.paused) continuousRun.timer = setTimeout(() => pumpContinuous(continuousRun), 0);
      return;
    }
    if (data.command === 'continuous-end') {
      if (continuousRun) { clearTimeout(continuousRun.timer); continuousReply(continuousRun, { finished: true, ended: true }); }
      continuousRun = null; return;
    }
    if (data.command === 'peer-bound') {
      continuousRun?.sessions.get(data.color)?.setPeerBound(data.htm); return;
    }
    if (data.command === 'cpu-guard') {
      const sliceMs = Math.max(8, Math.min(40, Number(data.sliceMs) || 30));
      const cooldownMs = Math.max(0, Math.min(120, Number(data.cooldownMs) || 0));
      pendingGuard = { sliceMs, cooldownMs };
      if (continuousRun) { continuousRun.sliceMs = sliceMs; continuousRun.cooldownMs = cooldownMs; }
      return;
    }
    S.configureSharedDistances(data.opts?.distanceBuffer);
    let dataWarmupMs = 0;
    if (!tables) {
      const loadStarted = performance.now();
      const response = await fetch('./public/data.json');
      if (!response.ok) throw new Error(`公式数据加载失败: ${response.status}`);
      const raw = await response.json();
      const cfop = await fetch('./public/cfop.json');
      if (cfop.ok) raw.cfop = await cfop.json();
      tables = S.prepareTables(raw);
      dataWarmupMs = Math.round(performance.now() - loadStarted);
    }
    const diagnostics = [];
    const opts = { ...data.opts, diagnostics, faces: data.opts.faces ? new Set(data.opts.faces) : null, preFaces: data.opts.preFaces ? new Set(data.opts.preFaces) : null };
    if (data.command === 'continuous-start') {
      if (continuousRun) clearTimeout(continuousRun.timer);
      const sliceMs = Math.max(8, Math.min(40, Number(opts.sliceMs ?? pendingGuard.sliceMs) || 30));
      const cooldownMs = Math.max(0, Math.min(120, Number(opts.cooldownMs ?? pendingGuard.cooldownMs) || 0));
      continuousRun = { scramble: data.scramble, colors: data.colors, opts, sessions: new Map(), next: 0, sent: 0, paused: pendingContinuousPause,
        sliceMs, cooldownMs,
        memoryControl: { labelRecords: 0, labelCapacity: opts.continuousTotalLabelCapacity ?? 75000 } };
      const matching = new Set(data.colors.map(color => sessionKey(data.scramble, color, opts)));
      for (const [key,session] of retainedSessions) if (!matching.has(key)) { session.dispose(); retainedSessions.delete(key); }
      continuousReply(continuousRun);
      continuousRun.timer = setTimeout(() => pumpContinuous(continuousRun), 0);
      return;
    }
    if ((opts.mode === 'cfop' || opts.mode === 'auto') && !tables.cfop) throw new Error('CFOP 公式数据未加载');
    if (opts.engine !== 'legacy') {
      const scope = sessionKey(data.scramble, null, opts);
      if (scope !== retainedScope) {
        for (const session of retainedSessions.values()) session.dispose();
        retainedSessions.clear(); retainedScope = scope;
      }
      const live = [], seen = new Set();
      let lastSent = 0;
      const onCandidate = result => {
        const key = `${result.inspection}|${result.steps.map(s => s.alg).join(' ')}`;
        if (seen.has(key)) return;
        seen.add(key);
        const distinct = S.deduplicateSolutions(data.scramble, [...live, result], Math.max(1, opts.resultCount || 1));
        live.splice(0, live.length, ...distinct);
      };
      const onProgress = d => {
        if (performance.now() - lastSent < 100) return;
        self.postMessage({ progress: true, results: live, diagnostics: [{ ...d, warmupMs: d.warmupMs + dataWarmupMs, dataWarmupMs }] }); lastSent = performance.now();
      };
      const reply = solveTargetAware(data.scramble, tables, data.color, { ...opts, onCandidate, onProgress });
      const diagnostic = { ...reply.diagnostics, warmupMs: reply.diagnostics.warmupMs + dataWarmupMs, dataWarmupMs };
      if (reply.session) {
        const key = sessionKey(data.scramble, data.color, opts);
        retainedSessions.get(key)?.dispose(); retainedSessions.set(key, reply.session);
        while (retainedSessions.size > 6) {
          const oldest = retainedSessions.keys().next().value;
          retainedSessions.get(oldest).dispose(); retainedSessions.delete(oldest);
        }
      }
      self.postMessage({ results: reply.results, archive:reply.archive, diagnostics: [diagnostic] });
      return;
    }
    // Cross and F2L targets stop before method-specific last-layer stages.
    const partial = opts.target === 'cross' || opts.target === 'f2l';
    const modes = opts.mode === 'auto' ? (partial ? ['zb'] : ['zb', 'cfop']) : [opts.mode];
    const crossModes = opts.xcross === -1 ? [{ xcross: 0 }, { xcross: 1 }, { xcross: 1, xcrossMarked: true }, { xcross: 2 }] : [{ xcross: opts.xcross, xcrossMarked: opts.xcrossMarked }];
    const all = [], wideCache = new Map();
    let sentDiagnostics = 0;
    let interimScore = Infinity;
    const onCandidate = result => {
      if (result.score >= interimScore) return;
      interimScore = result.score;
      self.postMessage({ progress: true, results: [result] });
    };
    for (const mode of modes) for (const branch of crossModes) {
      const before = diagnostics.length;
      let prepared = null;
      if (opts.directWide && branch.xcross >= 0 && branch.xcross <= 2) {
        const early = S.solveManyWithColor(data.scramble, tables, data.color, { ...opts, mode, ...branch, directWide: false, onCandidate });
        all.push(...early);
        self.postMessage({ progress: true, results: early, diagnostics: diagnostics.slice(before) });
        sentDiagnostics = diagnostics.length;
        if (!wideCache.has(branch.xcross)) wideCache.set(branch.xcross, await parallelPreSearch(data.scramble, data.color, branch.xcross, opts));
        prepared = wideCache.get(branch.xcross);
      }
      const results = S.solveManyWithColor(data.scramble, tables, data.color, { ...opts, mode, ...branch, preSearchOnly: !!prepared, directWidePrepared: prepared, onCandidate });
      all.push(...results);
      if (opts.xcross === -1) { self.postMessage({ progress: true, results, diagnostics: diagnostics.slice(sentDiagnostics) }); sentDiagnostics = diagnostics.length; }
    }
    const results = S.deduplicateSolutions(data.scramble, all, opts.resultCount);
    self.postMessage({ results, diagnostics: diagnostics.slice(sentDiagnostics) });
  } catch (error) {
    self.postMessage({ error: error.message || String(error) });
  }
};
