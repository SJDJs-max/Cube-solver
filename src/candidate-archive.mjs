import { compareResults } from './search-task.mjs';

// Display quotas and pruning thresholds must not erase a good execution in
// the other objective, or the original of a newly joined execution.
export function createCandidateArchive(capacity = 64, planKey = null) {
  const banks = new Map();
  function buckets(r) {
    const extra = r.steps[0]?.source==='keyhole-presolve' ? 'keyhole-presolve' :
      r.steps.some(s=>s.partial && s.stage==='Keyhole') ? 'mixed-keyhole' :
      r.steps.some(s=>s.opening||s.source==='slot-search') ? 'offset/last-slot' :
      r.steps.some(s => s.logicalAlg !== undefined || ['PseudoCross','Keyhole'].includes(s.stage) || s.source==='joint-slots');
    const key = [r.color,r.mode,extra].join('/');
    if (!banks.has(key)) banks.set(key,{htm:[],mcc:[]});
    return banks.get(key);
  }
  const competitive = (r,list,metric) => list.length < capacity || compareResults(r,list.at(-1).ranked[0].result,metric) < 0;
  const identity = r => [r.inspection,...r.steps.map(s=>s.alg)].join('|');
  // Remember competitive representatives separately from the three example
  // grips. Worker transfers and browser reloads carry their best observed rank.
  const promotedLimit=Math.max(4,Math.ceil(capacity/4));
  function promote(r,rank) {
    if (!Number.isInteger(rank) || rank<1 || rank>capacity) return;
    const bucket=buckets(r), execution=identity(r), key=planKey?planKey(r):execution;
    const {equivalents,...plain}=r;
    const hand={execution,result:{...plain,archiveRank:rank}};
    for (const metric of ['htm','mcc']) {
      const entry=bucket[metric].find(e=>e.key===key);
      if (!entry) continue;
      const list=entry.promoted??=[];
      const index=list.findIndex(h=>h.execution===execution);
      if (index>=0) {
        if (list[index].result.archiveRank<=rank) continue;
        list.splice(index,1);
      }
      list.push(hand);
      list.sort((a,b)=>a.result.archiveRank-b.result.archiveRank||compareResults(a.result,b.result,metric));
      if (list.length>promotedLimit) list.pop();
    }
  }
  return {
    hasKeyholePreSolve() { return [...banks].some(([key,b])=>key.endsWith('/keyhole-presolve') && b.htm.length>0); },
    considers(r) { const b=buckets(r); return !!r.archiveRank || competitive(r,b.htm,'htm') || competitive(r,b.mcc,'mcc'); },
    promote,
    add(r) {
      const b=buckets(r), execution=identity(r);
      const key=planKey ? planKey(r) : execution;
      const {equivalents,...result}=r;
      const hand={execution,result};
      for (const metric of ['htm','mcc']) {
        const list=b[metric];
        if (!competitive(r,list,metric)) continue;
        let entry=list.find(e=>e.key===key);
        if (!entry) {
          entry={key,first:[],ranked:[]};
          list.push(entry);
        }
        // Preserve early executions even if later grips score better. Emit
        // them first so a browser reload reconstructs the same small sample.
        if (entry.first.length<3 && !entry.first.some(h=>h.execution===execution)) entry.first.push(hand);
        const index=entry.ranked.findIndex(h=>h.execution===execution);
        if (index>=0 && compareResults(entry.ranked[index].result,r,metric)<=0) continue;
        if (index>=0) entry.ranked.splice(index,1);
        const best=entry.ranked[0];
        entry.ranked.push(hand);
        entry.ranked.sort((a,b)=>compareResults(a.result,b.result,metric));
        if (entry.ranked.length>3) entry.ranked.pop();
        if (entry.ranked[0]!==best) list.sort((a,b)=>compareResults(a.ranked[0].result,b.ranked[0].result,metric));
        if (list.length>capacity) list.pop();
      }
      if (r.archiveRank) promote(r,r.archiveRank);
    },
    results() {
      const seen=new Map();
      for(const bank of banks.values())for(const entry of [...bank.htm,...bank.mcc]) {
        for(const hand of [...entry.first,...entry.ranked,...(entry.promoted||[])]) {
          const key=hand.result.color+'|'+hand.execution, previous=seen.get(key);
          if (!previous?.archiveRank || hand.result.archiveRank<previous.archiveRank) seen.set(key,hand.result);
        }
      }
      return [...seen.values()];
    }
  };
}
