import * as C from './cube.mjs';
import * as S from './solver.mjs';
import { COLOR_ROT, ORIENTATIONS, YAW_FRAMES, executionAutomaton, executionVariants, simplifyRotation } from './orientation.mjs';
import { D_TURNS, SLOT_PIECES, allowedAlgorithm, crossSolved, effectivePreFaces, pairStateIndex, popcount, preSolveTechnique, solvedMask, tokensOf, topEdgesOriented, topOriented } from './search-task.mjs';
import { joinStageTurns, logicalSteps } from './stage-boundaries.mjs';
import { shortPairTriggers } from './slot-search.mjs';

const turns=['U',"U'",'U2'];
const patterns=new Map();
function offsetPattern(correction) {
  if (patterns.has(correction)) return patterns.get(correction);
  const opening=C.invertAlg(correction);
  const index=SLOT_PIECES.map(()=>new Map()), triggers=[];
  for (const side of 'RLFB') for (const face of [side,side+"'"]) for (const u of turns)
    triggers.push([face,u,C.invertAlg(face)].join(' '));
  triggers.push("R' F R F'","L F' L' F","F R' F' R","F' L F L'");
  for (const setup of ['',...turns]) for (const trigger of triggers) {
    const alg=[setup,trigger].filter(Boolean).join(' ');
    const inverse=C.applyAlg(C.solvedState(),C.invertAlg([opening,alg,correction].join(' ')));
    const untouched=solvedMask(inverse);
    const entry={alg,untouched,post:!setup && tokensOf(trigger).length===3?C.invertAlg(tokensOf(trigger)[1]):''};
    for (let slot=0;slot<4;slot++) if (!(untouched&(1<<slot))) {
      const key=pairStateIndex(inverse,slot), list=index[slot].get(key);
      if (list) list.push(entry);else index[slot].set(key,[entry]);
    }
  }
  const pattern={correction,index,close:C.applyAlg(C.solvedState(),correction),open:C.applyAlg(C.solvedState(),opening)};
  patterns.set(correction,pattern);
  return pattern;
}

const lengthOf=steps=>steps.reduce((n,s)=>n+S.htmOf(tokensOf(s.alg)),0);
const source='keyhole-presolve';
function preSteps(k,head,insert,correction,technique,mask) {
  return [{stage:k===2?'PsXCross':'PsCross',alg:head,correction,source,technique,actualPairs:k-1},
    {stage:k===2?'XXCross':'XCross',alg:insert+' '+correction,source,technique,actualPairs:popcount(mask)}];
}

// Solve an offset Cross with k-1 pairs before attempting the insertion.
// In the virtual cube, real slot i needs corner D^-1(i) and middle edge i.
// The regular face cursor can therefore use its Cross PDB and a 576-entry
// corner/edge table. Only successful prefixes need full-cube executions.
export function createKeyholePreSolveSearch(canonical,tables,task) {
  const preFaces=effectivePreFaces(task);
  const ks=task.xcross===-1?[1,2]:[task.xcross];
  if (task.preSolveInput || !ks.some(k=>k===1||k===2) || (preFaces && !preFaces.has('D'))) return null;
  const initial=popcount(solvedMask(canonical));
  if (crossSolved(canonical) && (initial===4 || (task.target==='cross' && initial>=Math.max(...ks)+Number(!!task.xcrossMarked)))) return null;
  const maxDepth=Math.min(task.preMaxDepth,task.maxHtm||Infinity);
  const allViews=D_TURNS.map(c=>{
    const pattern=offsetPattern(c), st=C.composeStates(pattern.close,canonical);
    return {...pattern,st,lower:S.crossDist(st)};
  });
  let views=allViews, extreme=false;
  const restricted=preFaces && ![...'URFDLB'].every(f=>preFaces.has(f));
  const automaton=restricted?executionAutomaton(preFaces):{};
  const waiting=new Map(), seen=new Set(), active=[], tails=[], beams=[];
  const stats={nodes:0,checkpoints:0,constructions:0,published:0,refinedRoots:0,refineMs:0,ms:0};
  let level=-1, jobs=[], tick=0;
  function queue(view,k,head,virtual) {
    const off=C.composeStates(view.open,virtual), aligned=C.applyAlg(C.cloneState(off),view.correction);
    const before=solvedMask(aligned);
    if (popcount(before)!==k-1) return;
    stats.checkpoints++;
    const candidates=new Set();
    for (let slot=0;slot<4;slot++) if (!(before&(1<<slot))) {
      for (const entry of view.index[slot].get(pairStateIndex(aligned,slot))||[]) candidates.add(entry);
    }
    for (const entry of candidates) {
      if ((entry.untouched&before)!==before) continue;
      const inserted=C.applyAlg(C.cloneState(off),entry.alg);
      const end=C.applyAlg(C.cloneState(inserted),view.correction), mask=solvedMask(end);
      if ((mask&before)!==before || popcount(mask)<k) continue;
      if ((solvedMask(C.applyAlg(C.cloneState(aligned),entry.alg))&mask)===mask) continue;
      const technique=preSolveTechnique(off,inserted,view.correction,mask&~before);
      const key=[k,view.correction,C.stateKey(off),entry.alg].join('|');
      if (seen.has(key)) continue;
      const steps=preSteps(k,head,entry.alg,view.correction,technique,mask);
      const htm=lengthOf(joinStageTurns(steps)||steps);
      let estimate=htm;
      if (task.target!=='cross') {
        for (let s=0;s<4;s++) if (!(mask&(1<<s))) estimate+=S.pairDistTable(s)[pairStateIndex(end,s)];
        if (!shortPairTriggers(end,mask).next().done) estimate-=2;
      }
      const prior=waiting.get(key);
      if (prior && prior.estimate<=estimate) continue;
      if (!prior && waiting.size>=48) {
        let worst;
        for (const p of waiting.values()) if (!worst || p.estimate>worst.estimate) worst=p;
        if (worst.estimate<=estimate) continue;
        waiting.delete(worst.key);
      }
      waiting.set(key,{key,k,head,entry,correction:view.correction,technique,end,mask,estimate});
      if (!prior) stats.constructions++;
    }
  }
  function scan(allowance,deadline,depthLimit,enough=Infinity) {
    let used=0;
    while (used<allowance && stats.constructions<enough && performance.now()<deadline) {
      if (!jobs.length) {
        if (level>=Math.min(maxDepth,depthLimit)) break;
        level++;
        for (const v of views) if (v.lower<=level) for (const k of ks) {
          for (const slot of k===2?[0,1,2,3]:[-1]) jobs.push({v,k,slot,cursor:null});
        }
        continue;
      }
      const job=jobs.shift(), {v,k,slot}=job;
      job.cursor??=S.createFacePreSolveCursor(v.st,{...automaton,depth:level,
        slots:k===2?[slot]:[],cornerSlots:k===2?[v.open.cpos[slot+4]-4]:[]});
      const item=job.cursor.step(Math.min(2048,allowance-used),r=>queue(v,k,r.moves.join(' '),r.normalizedState),deadline);
      used+=item.nodes;
      if (!item.done) jobs.push(job);
    }
    stats.nodes+=used;
    return used;
  }

  function* executions(plan) {
    const {k,entry,mask,correction,technique}=plan;
    const variants=executionVariants(plan.head,preFaces);
    const groups=[];
    for (const post of ['',...(entry.post?[entry.post]:[])]) {
      const insert=[entry.alg,post].filter(Boolean).join(' ');
      const end=post?C.applyAlg(C.cloneState(plan.end),post):plan.end;
      const hands=[];
      for (const v of variants) {
        const yaw=YAW_FRAMES.indexOf(ORIENTATIONS[v.endFrame]);
        if (yaw<0) continue;
        const local=S.conjAlg(tokensOf(insert),(4-yaw)%4).join(' ');
        if (!allowedAlgorithm(local,preFaces)) continue;
        const steps=preSteps(k,v.alg,local,correction,technique,mask);
        const joined=joinStageTurns(steps), htm=lengthOf(joined||steps);
        if (htm>maxDepth) continue;
        const actual=(joined||steps).map(s=>s.alg).filter(Boolean).join(' ');
        const mcc=S.mccOf(actual,tokensOf(actual));
        const state=C.reframe(end,YAW_FRAMES[yaw]);
        hands.push({state,mask:solvedMask(state),k,htm,mcc,steps,alg:steps.map(s=>s.alg).filter(Boolean).join(' '),
          inspection:simplifyRotation([COLOR_ROT[task.color],ORIENTATIONS[v.initialFrame]].filter(Boolean).join(' ')),origin:source});
      }
      hands.sort((a,b)=>task.objective==='mcc'?a.mcc-b.mcc||a.htm-b.htm:a.htm-b.htm||a.mcc-b.mcc);
      groups.push(hands.slice(0,3));
    }
    for (let i=0;i<3;i++) for (const group of groups) if (group[i]) yield group[i];
  }
  function publish(result,root,mode,accept) {
    const steps=result.steps.some(s=>s.logicalAlg!==undefined)?logicalSteps(result.steps):result.steps;
    const joined=S.boundaryExecution(steps,task);
    if (joined) { accept(joined,root,mode);stats.published++; }
    if (lengthOf(steps.slice(0,2))>task.preMaxDepth) return;
    const raw=S.scoreExecution(steps,task);
    if (raw) { accept(raw,root,mode);stats.published++; }
  }
  function* continueRoot(root,mode,mark) {
    const opts={...task,mode,maxHtm:0};
    // A short, visible next pair is useful even on a locally longer pre-solve.
    // Finish these actual trigger chains before the more expensive beam.
    if (!mark && task.compute!==false) {
      const queue=[{st:root.state,mask:root.mask,steps:root.steps}], finished=[];
      for (let i=0;i<queue.length && i<16 && finished.length<6;i++) {
        const node=queue[i];
        for (const u of ['',...turns]) {
          const st=u?C.applyAlg(C.cloneState(node.st),u):node.st;
          for (const t of shortPairTriggers(st,node.mask)) {
            const alg=[u,t.alg].filter(Boolean).join(' ');
            if (!allowedAlgorithm(alg,preFaces)) continue;
            const end=S.applyTokens(C.cloneState(st),t.moves), mask=solvedMask(end);
            const terminal=mask===15, full=terminal && task.target==='full';
            if (full && mode==='zb' && !topEdgesOriented(end)) continue;
            const stage=full && mode==='zb'?'ZBLS':full && task.extensions?.includes('vls') && topOriented(end)?'OLS':'F2L';
            const slot=SLOT_PIECES.find((_,j)=>(mask&~node.mask)&(1<<j)).name;
            const steps=node.steps.concat({stage,slot,alg,caseId:'短插入',source:'computed-trigger',newPairs:popcount(mask)-popcount(node.mask)});
            if (terminal) finished.push({st:end,steps,estimate:full?S.estimateSlotFinish(end,steps,null,tables,opts):lengthOf(steps)});
            else if (queue.length<24) queue.push({st:end,mask,steps});
          }
        }
        if (i%4===3) yield null;
      }
      finished.sort((a,b)=>a.estimate-b.estimate);
      for (const n of finished.slice(0,3)) {
        const r=task.target==='f2l'?S.scoreExecution(n.steps,opts):S.lastLayerProbe(n,undefined,tables,opts).run().best;
        if (r) yield r;
      }
    }
    yield 'beam';
    const found=[], collect=r=>found.push(r);
    const extensions=(task.extensions||[]).filter(e=>extreme||e!=='vls'||tables.cfop?.vls.ready!==false);
    const cursor=S.continueFromPreSolveBeamCursor(root.state,{...root,rootSteps:root.steps,crossKind:root.k,marked:mark},
      tables,{...task,mode,extensions,maxHtm:0,compute:extreme&&task.compute!==false,beam:extreme?6:2,macroPerState:extreme?4:2,targetAwareFeedback:false,
        onBeamResult:collect,onExtraResult:collect});
    const sent=new Set();
    try {
      for (;;) {
        const item=cursor.next();
        if (item.done && item.value) collect(item.value);
        for (const r of found) {
          const key=r.steps.map(s=>s.alg).join('|');
          if (!sent.has(key)) {sent.add(key);yield r;}
        }
        found.length=0;
        if (item.done) return;
        yield null;
      }
    } finally { cursor.return(); }
  }
  const continued=new Map();
  function rootEstimate(root) {
    let est=root.htm;
    for (let s=0;s<4;s++) if (!(root.mask&(1<<s))) est+=S.pairDistTable(s)[pairStateIndex(root.state,s)];
    const hasShort=!shortPairTriggers(root.state,root.mask).next().done;
    if (hasShort) est-=2;
    return {est,hasShort};
  }
  function consume(root,accept) {
    const needsMark=task.xcrossMarked && popcount(root.mask)<=root.k;
    const marks=needsMark?S.findMarkedPairs(root.state,task.faces,task.maxRot,tables,2,task.objective):[null];
    if (task.target==='cross') {
      for (const mark of marks) {
        const steps=mark?root.steps.concat({stage:'F2L',slot:S.SLOTS[mark.slot].name,marked:true,alg:mark.alg}):root.steps;
        publish({steps},root,'zb',accept);
      }
      return;
    }
    for (const mode of task.mode==='auto'?['zb','cfop']:[task.mode||'zb']) for (const mark of marks) {
      const key=[mode,root.k,C.stateKey(root.state),mark?.alg||''].join('|');
      const previous=continued.get(key);
      if (previous) {
        if (previous.root.alg===root.alg && previous.root.inspection===root.inspection) continue;
        const signature=root.inspection+'|'+root.alg;
        if (previous.aliases.has(signature) || previous.aliases.size>=2) continue;
        previous.aliases.set(signature,root);
        if (previous.tail) publish({steps:root.steps.concat(previous.tail)},root,mode,accept);
        continue;
      }
      if (continued.size>=256) continued.delete(continued.keys().next().value);
      const {est,hasShort}=rootEstimate(root);
      const job={root,mode,mark,aliases:new Map(),tail:null,score:Infinity,bestHtm:Infinity,estimate:est,hasShort,refined:false,
        cursor:tails.length<8?continueRoot(root,mode,mark):null};
      continued.set(key,job);
      if (job.cursor) tails.push(job);
    }
  }
  function recordResult(job,r,accept) {
    publish(r,job.root,job.mode,accept);
    if (r.htm<job.bestHtm) job.bestHtm=r.htm;
    const logical=logicalSteps(r.steps);
    if (r.val<job.score && job.root.steps.every((s,i)=>s.alg===logical[i]?.alg)) {
      job.score=r.val;job.tail=logical.slice(2);
      for (const alias of job.aliases.values()) publish({steps:alias.steps.concat(job.tail)},alias,job.mode,accept);
    }
  }
  function step(accept) {
    tick++;
    const rootsAvailable=active.length || waiting.size;
    // Try visible, short follow-ups on several constructions before a single
    // library/LL lookup can spend the slice. Expensive cursors keep their place.
    const channel=beams.length && (tick%12===0 || (!tails.length && !rootsAvailable)) ? beams :
      tails.length && (tails.length>=8 || tick%3!==0 || !rootsAvailable) ? tails : null;
    if (channel) {
      const job=channel.shift(), item=job.cursor.next();
      if (item.value==='beam') {
        if (beams.length<8) beams.push(job);else job.cursor.return();
      } else if (!item.done) {
        channel.push(job);
        if (item.value) recordResult(job,item.value,accept);
      }
      return true;
    }
    if (waiting.size && active.length<3) {
      let best;
      for (const p of waiting.values()) if (!best || p.estimate<best.estimate) best=p;
      waiting.delete(best.key);
      if (seen.size>=512) seen.delete(seen.values().next().value);
      seen.add(best.key);active.push(executions(best));
    }
    const cursor=active.shift();
    if (!cursor) return false;
    const item=cursor.next();
    if (!item.done) {active.push(cursor);consume(item.value,accept);}
    return true;
  }
  function refineTopRoots(accept, opts = {}) {
    if (task.target==='cross') return 0;
    const started=performance.now();
    const deadline=opts.deadline ?? (started + 200);
    const maxRoots=opts.maxRoots ?? 3;
    const beamWidth=opts.beam ?? 12;
    const macroPerState=opts.macroPerState ?? 4;
    const genPerState=opts.genPerState ?? 4;
    const maxLl=opts.maxLlEvaluations ?? 48;
    const maxMacro=opts.maxMacroNodes ?? 240;
    // Materialize a few top waiting plans if initial pass did not reach them.
    let pulled=0;
    while (continued.size<maxRoots*2 && pulled<6 && performance.now()<deadline) {
      if (!active.length && waiting.size) {
        let best;
        for (const p of waiting.values()) if (!best || p.estimate<best.estimate) best=p;
        waiting.delete(best.key);
        if (seen.size>=512) seen.delete(seen.values().next().value);
        seen.add(best.key);active.push(executions(best));
      }
      const cursor=active.shift();
      if (!cursor) break;
      const item=cursor.next();
      if (!item.done) { active.push(cursor); consume(item.value,accept); }
      pulled++;
    }
    // Select distinct aligned cube states with highest upside (low estimate,
    // short next pair, and no strong full solution found yet).
    const pool=[...continued.values()].filter(j=>!j.refined);
    pool.sort((a,b)=>{
      const sa=a.estimate+(a.bestHtm<Infinity?Math.max(0,44-a.bestHtm)*0.2:0);
      const sb=b.estimate+(b.bestHtm<Infinity?Math.max(0,44-b.bestHtm)*0.2:0);
      return sa-sb || a.root.htm-b.root.htm;
    });
    const picked=[], pickedStates=new Set();
    for (const job of pool) {
      if (picked.length>=maxRoots) break;
      const sk=`${job.mode}|${C.stateKey(job.root.state)}`;
      if (pickedStates.has(sk)) continue;
      pickedStates.add(sk);
      picked.push(job);
    }
    let refined=0;
    for (let i=0;i<picked.length && performance.now()<deadline;i++) {
      const job=picked[i];
      job.refined=true;
      const remaining=deadline-performance.now();
      const sliceDeadline=Math.min(deadline,performance.now()+Math.max(30,remaining/(picked.length-i)));
      const found=[], collect=r=>found.push(r);
      const localStats={macroNodes:0,llEvaluations:0};
      const cursor=S.continueFromPreSolveBeamCursor(job.root.state,
        {...job.root,rootSteps:job.root.steps,crossKind:job.root.k,marked:job.mark},
        tables,{...task,mode:job.mode,extensions:task.extensions||[],maxHtm:task.maxHtm||0,
          compute:task.compute!==false,beam:beamWidth,macroPerState,genPerState,
          searchStats:localStats,maxMacroNodes:maxMacro,maxLlEvaluations:maxLl,
          deadline:sliceDeadline,targetAwareFeedback:false,
          onBeamResult:collect,onExtraResult:collect});
      const sent=new Set();
      try {
        while (performance.now()<sliceDeadline) {
          const item=cursor.next();
          if (item.done && item.value) collect(item.value);
          for (const r of found) {
            const k=r.steps.map(s=>s.alg).join('|');
            if (!sent.has(k)) { sent.add(k); recordResult(job,r,accept); }
          }
          found.length=0;
          if (item.done) break;
          if ((item.value?.kind==='ll-request' && localStats.llEvaluations>=maxLl) ||
              (item.value?.kind==='macro-request' && localStats.macroNodes>=maxMacro)) break;
        }
      } finally { cursor.return(); }
      refined++;
      stats.refinedRoots++;
    }
    stats.refineMs+=Math.round(performance.now()-started);
    return refined;
  }
  function setShard(index, total) {
    extreme=true;
    if (total>1 && level<0) {
      views=allViews.filter((_,i)=>i%total===index);
    }
  }
  return {stats,scan,step,refineTopRoots,setShard,canScan:limit=>jobs.length>0 || (views.length>0 && level<Math.min(limit,maxDepth)),dispose() {
    for (const j of [...tails,...beams]) j.cursor?.return();
    for (const c of active) c.return();
    jobs.length=tails.length=beams.length=active.length=0;waiting.clear();seen.clear();continued.clear();
  }};
}
