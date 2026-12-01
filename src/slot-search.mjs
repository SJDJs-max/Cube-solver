import * as C from './cube.mjs';
import * as S from './solver.mjs';
import { centersSolved } from './centers.mjs';
import { solveMeetInMiddle, solveLastSlot, probeDirectSolved } from './endgame-service.mjs';
import { joinStageTurns } from './stage-boundaries.mjs';
import { COLOR_ROT, simplifyRotation } from './orientation.mjs';
import { D_TURNS, SLOT_PIECES, allowedAlgorithm, cornerMask, crossSolved, edgeMask, pairStateIndex, popcount,
  relativeSlotState, solvedMask, tokensOf, topEdgesOriented, topOriented } from './search-task.mjs';

const YAW = ['', 'y', 'y2', "y'"];
const AUF = ['', 'U', "U'", 'U2'];
const triggers = [];
const pairTriggers=SLOT_PIECES.map(()=>new Map());
const preserves=new Uint32Array(16);
for (const side of 'RLFB') for (const open of [side,side+"'"]) for (const up of AUF.slice(1)) {
  const alg=[open,up,C.invertAlg(open)].join(' ');
  const inverse=C.applyAlg(C.solvedState(),C.invertAlg(alg)), untouched=solvedMask(inverse), bit=1<<triggers.length;
  for (let mask=0;mask<16;mask++) if ((mask&untouched)===mask) preserves[mask]|=bit;
  for (let slot=0;slot<4;slot++) if (!(untouched&(1<<slot))) {
    const index=pairStateIndex(inverse,slot), entries=pairTriggers[slot];
    entries.set(index,(entries.get(index)||0)|bit);
  }
  triggers.push({alg,moves:alg.split(' ').map(t=>C.MOVES.get(t))});
}

// Each inverse trigger specifies the exact corner and edge it can insert.
// A lookup costs at most four pair coordinates, including on a bare Cross.
function advancingTriggers(st,mask) {
  let available=0;
  for (let slot=0;slot<4;slot++) if (!(mask&(1<<slot)))
    available|=pairTriggers[slot].get(pairStateIndex(st,slot))||0;
  return available&preserves[mask];
}
export function* shortPairTriggers(st,mask) {
  for (let bits=advancingTriggers(st,mask);bits;bits&=bits-1) yield triggers[31-Math.clz32(bits&-bits)];
}
// In the offset frame the target corner and middle edge can have different
// side colours. Ordinary pair and last-slot tables now address that pair.
function offsetViews(st) {
  return D_TURNS.map(opening=>{
    const correction=C.invertAlg(opening);
    const virtual=relativeSlotState(C.applyAlg(C.cloneState(st),opening),correction);
    return {opening,correction,virtual,mask:solvedMask(virtual)};
  });
}

function* grips(blocks,task) {
  if (blocks.every(b=>allowedAlgorithm(b,task.faces))) yield blocks;
  if (blocks.length<2 || !task.maxRot) return;
  for (const side of ['R','L']) {
    const frames=blocks.map(b=>YAW.findIndex((_,f)=>S.conjAlg([b[0]],(4-f)%4)?.[0]===side));
    if (frames.includes(-1)) continue;
    const turned=blocks.map((b,i)=>{
      const relabel=S.conjAlg(tokensOf(b),(4-frames[i])%4);
      return [i===0?YAW[frames[i]]:'',...relabel,YAW[((frames[i+1]||0)-frames[i]+4)%4]].filter(Boolean).join(' ');
    });
    if (turned.join(' ')!==blocks.join(' ') && turned.every(b=>allowedAlgorithm(b,task.faces)) &&
        S.rotCount(tokensOf(turned.join(' ')))<=task.maxRot) yield turned;
  }
}

function publishInitialGrips(candidate,root,mode,task,accept) {
  const step=candidate.steps[0];
  if (task.preSolveInput || root.alg || !root.state || candidate.steps.length!==1 || !step?.insertions) return;
  for (let f=1;f<4;f++) {
    const blocks=step.insertions.map(b=>tokensOf(b).map(t=>t[0]==='y'?t:S.conjAlg([t],(4-f)%4)[0]).join(' '));
    const alg=[step.opening,...blocks,step.correction].join(' ');
    const slotOrder=step.slotOrder.map(mask=>((mask<<f)|(mask>>(4-f)))&15);
    const alternate=S.scoreExecution([{...step,alg,insertions:blocks,slotOrder}],task);
    if (alternate && alternate.mcc<candidate.mcc) {
      const inspection=simplifyRotation([root.inspection,YAW[f]].filter(Boolean).join(' '));
      accept(alternate,{...root,inspection,state:C.reframe(root.state,YAW[f]),
        mask:((root.mask<<f)|(root.mask>>(4-f)))&15},mode);
    }
  }
}

// Only a strictly larger set of solved virtual pairs can extend a chain.
// Four insertions therefore suffice to exhaust this trigger grammar.
function* insertionChains(view,task,includeGrips=true) {
  let nodes=0;
  function* extend(st,mask,path,slotOrder) {
    if (mask===15) {
      if (path.length) {
        if (includeGrips) { for (const blocks of grips(path,task)) yield {blocks,slotOrder}; }
        else if (path.every(b=>allowedAlgorithm(b,task.faces))) yield {blocks:path,slotOrder,st};
      }
      return;
    }
    if (path.length===1 || path.length===2) yield {partial:true,blocks:path,slotOrder};
    for (let bits=advancingTriggers(st,mask);bits;bits&=bits-1) {
      const t=triggers[31-Math.clz32(bits&-bits)];
      if (!task.maxRot && !allowedAlgorithm(t.alg,task.faces)) continue;
      if (++nodes%128===0) yield {nodes:128};
      const after=S.applyTokens(C.cloneState(st),t.moves), next=solvedMask(after);
      yield* extend(after,next,[...path,t.alg],[...slotOrder,next&~mask]);
    }
  }
  yield* extend(view.virtual,view.mask,[],[]);
  if (nodes%128) yield {nodes:nodes%128};
}

function* slotTable(st,slot,mode,tables,task,allowCold) {
  if (mode==='cfop') {
    if (!tables.cfop || !task.extensions?.includes('vls')) return;
    if (allowCold || tables.cfop.vls.ready!==false) {
      for (const entry of tables.cfop.vls.get(S.vlsKey(st,slot))||[]) yield entry.alg;
    }
  }
  // An EO insertion can also orient all four corners. The ZBLS index is
  // immediately available, including while the VLS index is still cold.
  let borrowed=0;
  for (let f=0;f<4;f++) {
    const target=(slot+f)%4;
    if (target>1) continue;
    const local=C.reframe(st,YAW[f]);
    for (const u of AUF) {
      const key=S.zblsKey(C.applyAlg(C.cloneState(local),u),target);
      for (const entry of tables.zbls[target].get(key)||[]) {
        if (mode==='cfop' && borrowed++>=24) return;
        const words=tokensOf([u,entry.alg].filter(Boolean).join(' '));
        const relabeled=S.conjAlg(words,f);
        yield relabeled ? relabeled.join(' ') : [YAW[f],...words,C.invertAlg(YAW[f])].filter(Boolean).join(' ');
      }
    }
  }
}

function* terminalInsertions(st,mask,mode,tables,task,budget) {
  const slot=[0,1,2,3].find(i=>!(mask&(1<<i)));
  const goal=mode==='cfop'?'oll':'eo', seen=new Set();
  const seeds=[];
  function check(alg,origin) {
    alg=S.cleanAlg(tokensOf(alg)).join(' ');
    if (!alg || seen.has(alg) || !allowedAlgorithm(alg,task.faces) || !centersSolved(alg)) return;
    seen.add(alg);
    const end=C.applyAlg(C.cloneState(st),alg);
    if (crossSolved(end) && solvedMask(end)===15 && (goal==='oll'?topOriented(end):topEdgesOriented(end)))
      return {alg,origin};
  }
  // An exact short skip must get a chance even if many EO-only suffixes
  // project to the same key but leave a long ZBLL or PLL.
  const faces=S.FACE_TOKENS.filter(t=>allowedAlgorithm(t,task.faces));
  const narrow=task.faces && task.faces.size<=4;
  const moves=narrow ? [...C.MOVES.keys()].filter(t=>!'xyz'.includes(t[0])&&allowedAlgorithm(t,task.faces)) : faces;
  const radius=Math.min(3,Math.ceil(budget.depth/2));
  const table=budget.min===1 ? slotTable(st,slot,mode,tables,task,task.compute===false) : [];
  for (const alg of table) {
    const hit=check(alg,'table');
    if (hit) yield hit;
  }
  if (budget.depth<1 || task.compute===false) return;
  const seedKeys=new Set();
  for (const m of S.lookupMacros(st,slot,tables,task)) {
    if (m.rot || m.htm>budget.depth || !centersSolved(m.alg)) continue;
    const words=S.cleanAlg(tokensOf(m.alg)), key=words.join(' ');
    if (seedKeys.has(key)) continue;
    seedKeys.add(key); seeds.push(words);
    const hit=words.length>=budget.min && check(key,'search');
    if (hit) yield hit;
  }
  if (narrow && moves.some(t => !'URFDLB'.includes(t[0]))) {
    const res = solveLastSlot(st, {
      mode: mode === 'cfop' ? 'ols' : 'zbls',
      moves,
      minDepth: budget.min,
      maxDepth: budget.depth,
      requireWide: false,
      nodeLimit: Math.min(budget.nodes, 36000),
      maxHits: budget.hits,
    });
    yield { nodes: res.nodes };
    res.hits.sort((a, b) => Number(b.llSkip) - Number(a.llSkip) || a.htm - b.htm);
    for (const h of res.hits) {
      const hit = check(h.alg, 'search');
      if (hit) yield hit;
    }
    return;
  }
  // Fast O(1)-ball direct LL-skip probe shared with creative-search before heavier MITM.
  if (budget.depth >= 5 && moves.every(t => 'URFDLB'.includes(t[0]))) {
    const direct = probeDirectSolved(st, moves, {
      reverseRadius: Math.min(4, Math.ceil(budget.depth / 2)),
      forwardDepth: Math.min(3, Math.max(1, budget.depth - 4)),
      nodeLimit: Math.min(2500, Math.floor(budget.nodes / 6)),
      maxHits: 2,
    });
    yield { nodes: direct.nodes };
    for (const h of direct.hits) {
      if (h.htm >= budget.min && h.htm <= budget.depth) {
        const hit = check(h.alg, 'search');
        if (hit) yield hit;
      }
    }
  }
  for (const target of ['solved',goal]) {
    for (const ev of solveMeetInMiddle(st,{goal:target,moves,reverseDepth:radius,forwardDepth:budget.depth-radius,
      minDepth:budget.min,maxDepth:budget.depth,nodeLimit:budget.nodes,maxHits:budget.hits,forwardMacros:()=>seeds})) {
      if (ev.hit===undefined) { yield ev; continue; }
      const hit=check(ev.hit,'search');
      if (hit) yield hit;
    }
  }
}

function* routes(node,mode,tables,task,isDeep,deepOnly,views) {
  const mask=node.mask, n=popcount(mask), prefix=S.cleanSteps(node.steps);
  const llOpts={...task,mode,maxHtm:0};
  const lastSlotEnabled=mode!=='cfop' || task.extensions?.includes('vls');
  function finish(extra) {
    const body=extra.map(s=>s.alg).join(' ');
    if (!allowedAlgorithm(body,task.faces)) return;
    const st=C.applyAlg(C.cloneState(node.st),body);
    if (!centersSolved(body) || !crossSolved(st) || solvedMask(st)!==15) return;
    const steps=prefix.concat(extra);
    if (task.target==='f2l' || C.isSolved(st)) return S.scoreExecution(steps,task) || S.boundaryExecution(steps,task);
    const opts=task.maxHtm ? {...task,maxHtm:0} : task;
    const r=mode==='cfop' ? S.finishCFOP({st,steps},tables,opts) : S.finishLL({st,steps},tables,opts);
    return r && task.maxHtm && r.htm>task.maxHtm ? S.boundaryExecution(r.steps,task) : r;
  }
  const offsets=views || (n<=2 && allowedAlgorithm('D',task.faces) ? offsetViews(node.st) : []);
  const contexts=[];
  const preferred=new Set();
  if (views) {
    // At a newly found Cross, inspect direct chains across all three offsets
    // before spending the small extra budget on regrips or partial closures.
    const chains=[];
    for (const v of offsets) for (const entry of insertionChains(v,task,false)) {
      if (!entry.st) { if (entry.nodes>=128) yield {nodes:entry.nodes};continue; }
      const alg=[v.opening,...entry.blocks,v.correction].join(' ');
      // With the lower layers solved, the final D conjugation leaves the LL unchanged.
      const step={stage:'Keyhole',opening:v.opening,correction:v.correction,insertions:entry.blocks,
        slotOrder:entry.slotOrder,newPairs:4-n,alg};
      const words=tokensOf(alg);
      const estimate=task.target==='f2l'
        ? (task.objective==='mcc'?S.mccOf(alg,words):S.htmOf(words))
        : S.estimateSlotFinish(entry.st,prefix.concat(step),null,tables,llOpts);
      chains.push({step,estimate});
    }
    chains.sort((a,b)=>a.estimate-b.estimate);
    for (const {step} of chains) {
      preferred.add(step.alg);
      const candidate=finish([step]);
      if (candidate) yield {candidate,kind:'chains'};
    }
  }
  if (n<=2) for (const v of offsets) {
    if (lastSlotEnabled && popcount(v.mask)===3) contexts.push({v,setup:[]});
    if (deepOnly || task.compute===false) continue;
    // The four-slot case and the last-two-slot finish use the same physical
    // offset. A chain can fill several pseudo pairs before its single close.
    for (const entry of insertionChains(v,task)) {
      if (!entry.blocks) { yield entry; continue; }
      const {blocks,slotOrder}=entry;
      const alg=[v.opening,...blocks,v.correction].join(' ');
      if (preferred.has(alg)) continue;
      const step={stage:'Keyhole',opening:v.opening,correction:v.correction,insertions:blocks,slotOrder,newPairs:4-n,alg};
      if (entry.partial) {
        if (!allowedAlgorithm(alg,task.faces)) continue;
        const st=C.applyAlg(C.cloneState(node.st),alg), real=solvedMask(st);
        if (real!==15 && real!==mask && (real&mask)===mask && crossSolved(st)) {
          step.partial=true;step.newPairs=popcount(real)-n;
          yield {mixed:{st,mask:real,steps:prefix.concat(step)}};
        }
        continue;
      }
      const candidate=finish([step]);
      if (candidate) yield {candidate,kind:'chains'};
    }
    yield {};
  }
  // A setup may solve just a corner while the number of real pairs stays put.
  if (lastSlotEnabled && task.compute!==false && offsets.length && n===2) {
    const before=cornerMask(node.st), used=new Set();
    for (const t of triggers) {
      if (!allowedAlgorithm(t.alg,task.faces)) continue;
      const next=S.applyTokens(C.cloneState(node.st),t.moves), after=cornerMask(next);
      if (solvedMask(next)!==mask || after===before || (after&before)!==before || popcount(edgeMask(next))<3) continue;
      for (const v of offsetViews(next)) if (popcount(v.mask)===3) {
        const key=v.opening+C.stateKey(v.virtual);
        if (!used.has(key)) {
          used.add(key); contexts.push({v,setup:[{stage:'KeyholeSetup',alg:t.alg}]});
        }
      }
    }
  }
  if (lastSlotEnabled && n===3 && task.target==='full') contexts.push({v:{opening:'',correction:'',virtual:node.st,mask},setup:[]});
  function* tryEndings(v,setup,deep) {
    let depth=deep?8:6;
    const min=deep?7:1;
    if (task.maxHtm) {
      const before=prefix.concat(setup,v.opening?[{alg:v.opening}]:[]);
      const actual=joinStageTurns(before)||before;
      depth=Math.min(depth,task.maxHtm-S.htmOf(tokensOf(actual.map(s=>s.alg).join(' ')))-(v.correction?1:0));
    }
    if (depth<min) return;
    for (const e of terminalInsertions(v.virtual,v.mask,mode,tables,task,{min,depth,nodes:deep?30000:4200,hits:deep?8:4})) {
      if (!e.alg) { yield e; continue; }
      if (v.opening && (e.alg[0]==='D' || tokensOf(e.alg).at(-1)[0]==='D')) continue;
      const kind=mode==='cfop'?'OLS':'ZBLS', slot=S.SLOTS.find((_,i)=>!(v.mask&(1<<i))).name;
      const step={stage:v.opening?'Pseudo'+kind:kind,slot,caseId:e.origin==='table'?'表内':'表外',
        source:'slot-search',alg:[v.opening,e.alg,v.correction].filter(Boolean).join(' '),newPairs:4-n};
      if (v.opening) { step.opening=v.opening; step.correction=v.correction; }
      const extra=[...setup,step], kindInfo={kind:step.stage,origin:e.origin,setup:!!setup.length};
      if (v.opening && task.target==='full') {
        const st=C.applyAlg(C.cloneState(node.st),extra.map(s=>s.alg).join(' '));
        if (!crossSolved(st) || solvedMask(st)!==15) continue;
        const steps=prefix.concat(extra), info={st,steps,rot:S.rotCount(tokensOf(steps.map(s=>s.alg).join(' ')))};
        const probe=S.lastLayerProbe(info,undefined,tables,llOpts);
        yield {ending:info,estimate:S.estimateSlotFinish(st,steps,probe.hint,tables,llOpts),...kindInfo};
      } else {
        const candidate=finish(extra);
        if (candidate) yield {candidate,...kindInfo};
      }
    }
  }
  function* orderedEndings(deep) {
    if (!contexts.length) return;
    if (!contexts[0].v.opening || task.target!=='full') {
      for (const {v,setup} of contexts) yield* tryEndings(v,setup,deep);
      return;
    }
    const sources=contexts.map(({v,setup})=>tryEndings(v,setup,deep)), batch=[];
    function* publish() {
      batch.sort((a,b)=>a.estimate-b.estimate);
      for (const entry of batch) {
        const {st,steps}=entry.ending;
        const info={kind:entry.kind,origin:entry.origin,setup:entry.setup};
        if (C.isSolved(st)) {
          const candidate=S.scoreExecution(steps,task)||S.boundaryExecution(steps,task);
          if (candidate) yield {candidate,...info};
        } else {
          const probe=S.lastLayerProbe(entry.ending,undefined,tables,llOpts);
          const {best,joined}=probe.run();
          for (const candidate of [best,joined]) if (candidate && (!task.maxHtm || candidate.htm<=task.maxHtm))
            yield {candidate,...info,llHit:probe.cached};
        }
      }
      batch.length=0;
    }
    // Give each offset a turn, and publish before any long generated search.
    // A batch only changes order; remaining insertions keep their cursors.
    while (sources.length) {
      const entry=sources.shift(), item=entry.next();
      if (item.done) continue;
      sources.push(entry);
      if (item.value.ending) batch.push(item.value);
      if (batch.length>=4 || !item.value.ending || C.isSolved(item.value.ending.st)) yield* publish();
      if (!item.value.ending) yield item.value;
    }
    yield* publish();
  }
  if (!deepOnly) yield* orderedEndings(false);
  // A library insertion can also fill its borrowed slot. Check those direct
  // two-slot finishes even when the ordinary per-slot shortlist is full.
  if (!deepOnly && n===2) for (let slot=0;slot<4;slot++) if (!(mask&(1<<slot))) {
    const seen=new Set();
    for (const m of S.lookupMacros(node.st,slot,tables,task)) {
      if (!m.emptySlot || m.htm>10 || seen.has(m.alg)) continue;
      seen.add(m.alg);
      const step={stage:'F2L',slot:S.SLOTS[slot].name,alg:m.alg,source:'f2l-library',
        emptySlot:true,borrowedSlots:m.borrowedSlots,newPairs:2};
      const candidate=finish([step]);
      if (candidate) yield {candidate,kind:'emptySlots'};
    }
    yield {};
  }
  if (isDeep()) yield* orderedEndings(true);
}

export function recordSlotRank(candidate,rank,count,stats) {
  if (stats && rank>0 && rank<=count && candidate.steps.some(s=>s.opening || s.source==='slot-search')) stats.rankGains++;
}

export function createSlotSearch(tables,task,deep=false) {
  const pending=[], seen=new Map(), crossJobs=[], mixedJobs=[], screened=new Set(), mixedSeen=new Map();
  task={...task,llCache:task.llCache||new Map()};
  const isDeep=()=>deep;
  const stats={positions:0,nodes:0,chains:0,emptySlots:0,PseudoZBLS:0,PseudoOLS:0,ZBLS:0,OLS:0,offTable:0,cornerSetups:0,
    screenedRoots:0,crossOpportunities:0,mixedStarts:0,earlyCloses:0,endingCacheHits:0,rankGains:0};
  let turn=0, deepTurn=0;
  function* continueMixed(node,root,mode,alg) {
    stats.mixedStarts++;
    const results=[], sent=new Set();
    const collect=r=>{
      const key=r.steps.map(s=>s.alg).join('|');
      if (!sent.has(key)) { sent.add(key);results.push(r); }
    };
    const extensions=(task.extensions||[]).filter(e=>e!=='vls'||tables.cfop?.vls.ready!==false);
    const cursor=S.continueFromPreSolveBeamCursor(node.st,{alg,htm:S.htmOf(tokensOf(alg)),mask:node.mask,
      crossKind:root.k,rootSteps:node.steps},tables,{...task,mode,extensions,compute:false,beam:3,macroPerState:2,genPerState:2,
      onBeamResult:collect,onExtraResult:collect});
    const direct=popcount(node.mask)===3 && task.target==='full' && (mode==='zb'||task.extensions?.includes('vls'))
      ? routes(node,mode,tables,task,()=>false,false) : null;
    let directDone=!direct, beamDone=false, ticks=0;
    try {
      while (!beamDone || !directDone) {
        if (!directDone && (beamDone || ticks++%3!==2)) {
          const item=direct.next();directDone=item.done;
          if (item.value?.candidate) collect(item.value.candidate);
          if (item.value?.nodes) yield {nodes:item.value.nodes};
        } else {
          const item=cursor.next();beamDone=item.done;
          if (beamDone && item.value) collect(item.value);
        }
        for (const candidate of results) yield {candidate,kind:'earlyCloses'};
        results.length=0;
        yield {};
      }
    } finally { cursor.return();direct?.return(); }
  }
  function offerMixed(node,root,mode) {
    const alg=node.steps.map(s=>s.alg).filter(Boolean).join(' '), words=tokensOf(alg), rot=S.rotCount(words);
    if (rot>task.maxRot) return;
    const htm=S.htmOf(words), mcc=S.mccOf(alg,words), cost=task.objective==='mcc'?mcc:htm;
    const key=[mode,root.inspection,C.stateKey(node.st),rot,words.slice(-2).join(' ')].join('|');
    const prior=mixedSeen.get(key);
    if (prior && prior.htm<=htm && prior.mcc<=mcc) return;
    let estimate=cost;
    for (let i=0;i<4;i++) if (!(node.mask&(1<<i))) estimate+=S.pairDistTable(i)[pairStateIndex(node.st,i)];
    if (mixedJobs.length>=12) {
      const worst=mixedJobs.findLastIndex(j=>!j.started);
      if (worst<0 || mixedJobs[worst].estimate<=estimate) return;
      const removed=mixedJobs.splice(worst,1)[0];
      removed.cursor.return();
      if (mixedSeen.get(removed.key)===removed.costs) mixedSeen.delete(removed.key);
    }
    if (mixedSeen.size>=512) mixedSeen.delete(mixedSeen.keys().next().value);
    const costs={htm,mcc};
    mixedSeen.set(key,costs);
    mixedJobs.push({root,mode,estimate,key,costs,cursor:continueMixed(node,root,mode,alg)});
    mixedJobs.sort((a,b)=>a.estimate-b.estimate);
  }
  function dispatch(value,job,accept) {
    stats.nodes+=value.nodes||0;
    if (value.mixed) offerMixed(value.mixed,job.root,job.mode);
    if (!value.candidate) return;
    stats[value.kind]++;
    if (value.origin==='search') stats.offTable++;
    if (value.setup) stats.cornerSetups++;
    if (value.llHit) stats.endingCacheHits++;
    accept(value.candidate,job.root,job.mode);
    if (value.kind==='chains') publishInitialGrips(value.candidate,job.root,job.mode,task,accept);
  }
  function stepExtra(accept) {
    const queue=crossJobs.length && (!mixedJobs.length || turn++%4!==3)?crossJobs:mixedJobs;
    const job=queue.shift();
    if (!job) return false;
    job.started=true;
    const {done,value}=job.cursor.next();
    if (!done) { queue.push(job);dispatch(value,job,accept); }
    return true;
  }
  return {
    stats,
    setExtreme() { deep=true; return this; },
    // These extra roots have their own queue. They never occupy one of the
    // ordinary last-two-slot shortlist entries or its time slice.
    offerCross(node,root,mode) {
      if (task.compute===false || (task.faces && !task.faces.has('D')) || crossJobs.length>=8 ||
          popcount(node.mask)>2 || !node.steps.length || !node.steps.every(s=>s.stage.endsWith('Cross')) ||
          !root.alg || (task.xcrossMarked && popcount(root.mask)<root.k+1)) return;
      const key=[mode,C.stateKey(node.st),root.inspection,root.alg].join('|');
      if (screened.has(key) || screened.size>=128) return;
      screened.add(key);stats.screenedRoots++;
      const views=offsetViews(node.st).filter(v=>advancingTriggers(v.virtual,v.mask));
      if (!views.length) return;
      stats.crossOpportunities++;
      crossJobs.push({root,mode,cursor:routes(node,mode,tables,task,isDeep,false,views)});
      // A free inspection yaw may leave the same Cross with a much shorter
      // PLL or ZBLL in the canonical grip. Relabel the entire prefix as well.
      if (!task.preSolveInput && root.inspection!==COLOR_ROT[task.color]) {
        const f=YAW.findIndex(y=>simplifyRotation([root.inspection,y].filter(Boolean).join(' '))===COLOR_ROT[task.color]);
        const words=f>0 && S.conjAlg(tokensOf(root.alg),(4-f)%4);
        if (words && allowedAlgorithm(words.join(' '),task.faces)) {
          const st=C.reframe(node.st,YAW[f]), alg=words.join(' '), inspection=COLOR_ROT[task.color];
          const otherKey=[mode,C.stateKey(st),inspection,alg].join('|');
          if (!screened.has(otherKey)) {
            screened.add(otherKey);
            const other={...root,alg,state:st,inspection,mask:solvedMask(st)};
            const start={st,mask:other.mask,steps:[{...node.steps[0],alg}]};
            crossJobs.unshift({root:other,mode,cursor:routes(start,mode,tables,task,isDeep,false,offsetViews(st))});
          }
        }
      }
      return true;
    },
    get extraPending() { return crossJobs.length+mixedJobs.length; },
    stepExtra,
    observe(node,root,mode) {
      if (task.target==='cross' || !node.steps || node.mask===15 || pending.length>=12) return;
      const initial=!root.alg && node.steps.every(s=>!s.alg);
      const count=popcount(node.mask);
      if (!initial && count<2 && !deep) return;
      if (count===2 && !initial && !deep && (popcount(cornerMask(node.st))<3 && popcount(edgeMask(node.st))<3)) return;
      if (task.xcrossMarked && !node.steps.some(s=>s.marked) && popcount(root.mask)<root.k+1) return;
      const key=mode+'|'+C.stateKey(node.st)+'|'+root.inspection+'|'+node.steps.map(s=>s.alg).join(' ');
      const earlier=seen.get(key);
      if (earlier && !(deep && earlier==='shallow')) return;
      if (seen.size>=512) seen.delete(seen.keys().next().value);
      seen.set(key,'pending');stats.positions++;
      pending.push({cursor:routes(node,mode,tables,task,isDeep,earlier==='shallow'),root,mode,key,
        focused:initial && root.inspection===COLOR_ROT[task.color] && !earlier});
      return true;
    },
    step(accept,focused=false) {
      if (deep && !focused && ++deepTurn%3===0 && stepExtra(accept)) return true;
      const index=focused?pending.findIndex(j=>j.focused):0, job=pending[index];
      if (!job) return !focused && deep && stepExtra(accept);
      const {done,value}=job.cursor.next();
      if (done||deep) pending.splice(index,1);
      if (done) seen.set(job.key,deep?'deep':'shallow');
      if (!done) {
        if (deep) pending.push(job);
        dispatch(value,job,accept);
      }
      return true;
    },
    dispose() {
      for (const queue of [pending,crossJobs,mixedJobs]) { for (const job of queue) job.cursor.return();queue.length=0; }
      seen.clear();screened.clear();mixedSeen.clear();
    }
  };
}
