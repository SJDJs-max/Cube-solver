import { deduplicateSolutions, SHARED_DISTANCE_BYTES } from '../src/solver.mjs';
import { createRuntimeGuard, detectCpuProfile } from '../src/cpu-governor.mjs';
import { hydrateDistanceBuffer, persistDistanceBuffer } from './pdb-store.mjs';

const PDB_CACHE_KEY = `pdb-v1-${SHARED_DISTANCE_BYTES}`;

// Each lane owns its workers' normal/continuous cursors for their whole life.
// Only immutable tables, ranked answers and proven per-colour top-K bounds cross lanes.
export class SearchPool {
  constructor(env = {}) {
    this.profile = detectCpuProfile(env);
    this.width = this.profile.maxWorkers;
    this.workers = [];
    this.pending = new Set();
    this.closed = false;
    this.guard = createRuntimeGuard({ hidden: typeof document !== 'undefined' ? document.hidden : false });
    this.guardTimer = null;
    this.visibilityHandler = null;
    this.distances = this.profile.crossOriginIsolated
      ? new SharedArrayBuffer(SHARED_DISTANCE_BYTES) : undefined;
    this.pdbReady = this.distances ? hydrateDistanceBuffer(this.distances, PDB_CACHE_KEY).catch(() => false) : Promise.resolve(false);
  }
  worker(i) {
    return this.workers[i] ||= new Worker(new URL('./solver-worker.mjs',import.meta.url), {type:'module'});
  }
  broadcastGuard(state) {
    if (this.closed || !this.active?.length) return;
    for (const w of this.active) {
      w.postMessage({ command: 'cpu-guard', sliceMs: state.sliceMs, cooldownMs: state.cooldownMs, mode: state.mode });
    }
  }
  startGuard() {
    this.stopGuard();
    this.guard.setHidden(typeof document !== 'undefined' ? document.hidden : false);
    this.broadcastGuard(this.guard.state());
    const intervalMs = 400;
    let expected = performance.now() + intervalMs;
    const tick = () => {
      if (this.closed || this.pauseRequested) { this.guardTimer = null; return; }
      const now = performance.now();
      const res = this.guard.observeDrift(now - expected);
      if (res.changed) this.broadcastGuard(res.state);
      expected = performance.now() + intervalMs;
      this.guardTimer = setTimeout(tick, intervalMs);
    };
    this.guardTimer = setTimeout(tick, intervalMs);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this.visibilityHandler = () => {
        const res = this.guard.setHidden(document.hidden);
        if (res.changed) this.broadcastGuard(res.state);
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }
  }
  stopGuard() {
    if (this.guardTimer !== null) { clearTimeout(this.guardTimer); this.guardTimer = null; }
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
  }
  async solveColors(scramble, colors, opts, seeds, update) {
    await this.pdbReady;
    const groups = this.groups(colors, this.profile.multiColorWorkers);
    await Promise.all(groups.map(async (group,i) => {
      const worker = this.worker(i);
      for (const color of group) {
        if (this.closed) return;
        const reply = await new Promise((resolve,reject) => {
          this.pending.add(resolve);
          worker.onerror = e => reject(Error(e.message || 'Solver worker error'));
          worker.onmessage = ({data}) => {
            if (this.closed) return;
            if (data.error) { reject(Error(data.error)); return; }
            update(color,data);
            if (!data.progress) { this.pending.delete(resolve); resolve(data); }
          };
          worker.postMessage({scramble,color,opts:{...opts,seedResults:seeds(color),distanceBuffer:this.distances}});
        });
        if (!reply || this.closed) return;
      }
    }));
    if (this.distances && !this.closed) persistDistanceBuffer(this.distances, PDB_CACHE_KEY).catch(() => {});
  }
  groups(colors, maxConcurrency = this.width) {
    const n = Math.max(1, Math.min(maxConcurrency, colors.length));
    return Array.from({length:n},(_,i)=>colors.filter((_,j)=>j%n===i));
  }
  postMessage(message) {
    if (this.closed) return;
    if (message.command !== 'continuous-start') {
      if (message.command === 'continuous-pause') { this.pauseRequested=true; this.stopGuard(); }
      if (message.command === 'continuous-resume') { this.pauseRequested=false; this.startGuard(); }
      if (message.command === 'continuous-end') this.stopGuard();
      for (const w of this.active || []) w.postMessage(message);
      return;
    }
    const {colors,opts,scramble}=message, groups=this.groups(colors, this.profile.multiColorWorkers);
    const split=colors.length===1 && this.profile.extremeShards>1 && opts.target!=='cross' && !opts.preSolveInput;
    const shardTotal=split?this.profile.extremeShards:1;
    if(split)for(let s=1;s<shardTotal;s++)groups.push([colors[0]]);
    const snapshots=new Array(groups.length), archives=new Array(groups.length);
    let workStarted=performance.now(), elapsed=0;
    const shared = split && this.distances ? new Int32Array(new SharedArrayBuffer(4)) : null;
    if(shared)shared[0]=2147483647;
    let lastBound=Infinity;
    this.pauseRequested=false;
    this.active=groups.map((_,i)=>this.worker(i));
    this.guard.reset();
    this.startGuard();
    const initialGuard = this.guard.state();
    groups.forEach((assigned,i)=>{
      const worker=this.active[i];
      worker.onerror=e=>this.onerror?.(e);
      worker.onmessage=({data})=>{
        if(this.closed)return;
        if(data.error){this.stopGuard();this.onmessage?.({data});return;}
        snapshots[i]=data;
        if(data.archive)archives[i]=data.archive;
        const available=snapshots.filter(Boolean);
        if(this.pauseRequested && (available.length!==groups.length||available.some(s=>!s.paused&&!s.finished)))return;
        if(!this.pauseRequested && available.some(s=>s.paused&&!s.finished))return;
        const rows=available.flatMap(s=>s.diagnostics||[]);
        const diagnostics=colors.flatMap(color=>{
          const ds=rows.filter(d=>d.color===color);
          if(!ds.length)return [];
          const sum={...ds[0]};
          for(const key of ['nodes','llEvaluations','llCacheHits','macroNodes','macroCandidates','distinctRoots','generatedRoots','evaluatedRoots','equivalentRoots','retainedLabels','labelCapacity','rootCapacity','activeRoots','queuedRoots','retainedRootContexts','rootJobs','completedRootJobs','retainedStacks','tasksCompleted','continuationSwitches','retiredRoots'])
            sum[key]=ds.reduce((n,d)=>n+(d[key]||0),0);
          sum.ms=Math.max(...ds.map(d=>d.ms||0));sum.workers=ds.length;
          sum.coverageComplete=ds.length===shardTotal&&ds.every(d=>d.coverageComplete);
          if(ds.some(d=>d.stopped==='memory'))sum.stopped='memory';
          else if(ds.some(d=>d.stopped==='bounded'))sum.stopped='bounded';
          if(ds.some(d=>d.zbTotal))sum.zbTotal={
            enabled:ds.some(d=>d.zbTotal?.enabled),
            ...Object.fromEntries(['nodes','searches','hits','cached'].map(k=>[k,ds.reduce((n,d)=>n+(d.zbTotal?.[k]||0),0)]))
          };
          if(ds.some(d=>d.creative))sum.creative=Object.fromEntries(['nodes','pseudoRoots','jointHits','wideHits','probes'].map(k=>[k,ds.reduce((n,d)=>n+(d.creative?.[k]||0),0)]));
          const slots=ds.find(d=>d.slotSearch)?.slotSearch;
          if(slots)sum.slotSearch=Object.fromEntries(Object.keys(slots).map(k=>[k,ds.reduce((n,d)=>n+(d.slotSearch?.[k]||0),0)]));
          return [sum];
        });
        const all=available.flatMap(s=>s.results||[]);
        const results=split?deduplicateSolutions(scramble,all,opts.resultCount):all;
        if(split && opts.objective==='htm' && results.length>=opts.resultCount) {
          const bound=results[opts.resultCount-1].htm;
          if(bound<lastBound){
            lastBound=bound;
            if(shared)Atomics.store(shared,0,bound);
            else for(const w of this.active)w.postMessage({command:'peer-bound',color:colors[0],htm:bound});
          }
        }
        const finished=available.length===groups.length&&available.every(s=>s.finished);
        if(finished)this.stopGuard();
        if(this.pauseRequested && workStarted!==null){elapsed+=performance.now()-workStarted;workStarted=null;}
        if(!this.pauseRequested&&workStarted===null)workStarted=performance.now();
        const cpuGuard={...this.guard.state(),workers:groups.length,maxWorkers:this.profile.maxWorkers,cores:this.profile.cores,tier:this.profile.tier};
        this.onmessage?.({data:{continuous:true,progress:true,results,diagnostics,paused:this.pauseRequested,finished,cpuGuard,
          ...(data.archive?{archive:archives.flatMap(a=>a||[])}:{}),elapsedMs:elapsed+(workStarted===null?0:performance.now()-workStarted),
          initializing:diagnostics.length<colors.length?colors.find(c=>!diagnostics.some(d=>d.color===c)):undefined}});
      };
      const fraction=split?shardTotal:groups.length;
      const limits={};
      for(const k of ['continuousRootCapacity','continuousClosedCapacity','continuousTotalLabelCapacity','continuousActiveRoots'])
        if(opts[k])limits[k]=Math.max(1,Math.floor(opts[k]/fraction));
      worker.postMessage({...message,colors:assigned,opts:{...opts,...limits,distanceBuffer:this.distances,
        boundBuffer:shared?.buffer,shardIndex:split?i:0,shardCount:shardTotal,
        sliceMs:initialGuard.sliceMs,cooldownMs:initialGuard.cooldownMs}});
    });
  }
  terminate() {
    this.closed=true;
    this.stopGuard();
    for(const w of this.workers)w.terminate();
    for(const resolve of this.pending)resolve(null);
    this.workers=[]; this.pending.clear();
  }
}
