import * as C from './cube.mjs';
import * as S from './solver.mjs';
import { centersSolved } from './centers.mjs';
import { solveMeetInMiddle as meetInMiddle, solveLastSlot as searchWideLastSlot, solveDirect as searchDirectSolved, solveMultislot as searchMultislot } from './endgame-service.mjs';
import { nissPresolveRoots } from './niss-presolve.mjs';
import { createSlotSearch } from './slot-search.mjs';
import { COLOR_ROT } from './orientation.mjs';
import { crossSolved, effectivePreFaces, solvedMask, popcount, tokensOf, allowedAlgorithm } from './search-task.mjs';

const powers = ['', '2', "'"];
const eoDone = st => [0,1,2,3].every(e => C.edgeOri(st,e) === 0);
const oriented = st => eoDone(st) && [0,1,2,3].every(c => C.cornerOri(st,c) === 0);

function insertions(faces) {
  const list = [];
  for (const side of 'RLFBrlfb') for (const turn of [side, side+"'"]) for (const u of ['U',"U'",'U2'])
    list.push([turn,u,C.invertAlg(turn)].join(' '));
  for (const sledge of ["R' F R F'","L F' L' F","F R' F' R","F' L F L'"]) list.push(sledge);
  return list.filter(a => allowedAlgorithm(a,faces));
}

export function* keyholeRoots(state, slots, correction, task) {
  const preFaces = effectivePreFaces(task);
  if (!allowedAlgorithm(correction,preFaces)) return;
  const moves = S.FACE_TOKENS.filter(t => allowedAlgorithm(t,preFaces));
  const limit = Math.min(task.preMaxDepth, task.maxHtm || Infinity);
  const seen = new Set();
  const radius=slots.length>1 ? 4 : 3;
  const search = meetInMiddle(state,{goal:'pseudo',slots,correction,moves,reverseDepth:Math.min(radius,limit),
    forwardDepth:radius,maxDepth:limit,maxHits:16,nodeLimit:slots.length>1?45000:6000});
  for (const event of search) {
    if (event.hit === undefined) { yield event; continue; }
    const alg = event.hit, offset = C.applyAlg(C.cloneState(state),alg);
    for(const r of insertAtOffset(offset,alg,correction,slots,task,COLOR_ROT[task.color],seen))yield {root:r};
    if(seen.size>=8)return;
  }
}
function* insertAtOffset(offset,alg,correction,slots,task,inspection,seen) {
    if (crossSolved(offset)) return;
    const preFaces = effectivePreFaces(task);
    const aligned = C.applyAlg(C.cloneState(offset),correction), before = solvedMask(aligned);
    if (before === 15 || !crossSolved(aligned) || slots.some(i => !(before & (1<<i)))) return;
    const setups = !preFaces || preFaces.has('U') ? ['','U',"U'",'U2'] : [''];
    const triggers = insertions(preFaces);
    for (const setup of setups) for (const trigger of triggers) {
      const insertion=[setup,trigger].filter(Boolean).join(' ');
      const keyhole = insertion + ' ' + correction, end = C.applyAlg(C.cloneState(offset),keyhole), mask = solvedMask(end);
      if (!crossSolved(end) || (mask & before) !== before || mask === before || !centersSolved(keyhole)) continue;
      const key = C.stateKey(end);
      if (seen.has(key)) continue;
      seen.add(key);
      const steps = [{stage:'PseudoCross',alg,correction,actualPairs:popcount(before)},
        {stage:'Keyhole',alg:keyhole,newPairs:popcount(mask)-popcount(before)}];
      yield { alg: [alg,keyhole].filter(Boolean).join(' '), steps, state:end, mask, k:slots.length,
        frame:0, inspection, origin:'keyhole' };
      if (seen.size >= 8) return;
    }
}

// Additional search has its own sliced frontier. It never replaces a beam
// entry or consumes an ordinary last-layer evaluation ticket.
export function createCreativeSearch(state, tables, task, branches, accept, stats, inheritedSlots, hasKeyholePre = false) {
  const roots = [], endings = [], recent = new Set(), sources = [];
  const slotSearch=inheritedSlots?.setExtreme() || createSlotSearch(tables,task,true);
  stats.slotSearch=slotSearch.stats;
  const ordinary = S.FACE_TOKENS.filter(t => allowedAlgorithm(t,task.faces));
  const extra = [...'rlufbdMES'].flatMap(f => powers.map(p => f+p)).filter(t => allowedAlgorithm(t,task.faces));
  const preFaces = effectivePreFaces(task);
  if (task.target !== 'cross' && !task.preSolveInput && !task.xcrossMarked && (!preFaces || preFaces.has('D'))) {
    // Avoid duplicating D/D'/D2 scans already owned by keyhole-presolve for k=1,2.
    const ks = [...new Set(branches.map(b => b.k).filter(k => k < 4 && (!hasKeyholePre || (k !== 1 && k !== 2))))];
    for (const k of ks) for (const correction of ['D',"D'",'D2'])
      for (let mask=0;mask<16;mask++) if (popcount(mask)===k)
        sources.push(keyholeRoots(state,[0,1,2,3].filter(i=>mask&(1<<i)),correction,task));
  }
  // Full-scramble NISS presolve channel (Extreme mode only, bounded slice).
  if (task.target !== 'cross' && !task.preSolveInput && !task.xcrossMarked) {
    const minNissK = Math.max(1, Math.min(2, ...branches.map(b => b.k || 1)));
    sources.push(nissPresolveRoots(state, minNissK, task));
  }
  let turn=0, slotTurn=0, initialMs=0;
  const offsetSeeds=new Set();
  const kinds = stats.creative = { nodes:0, pseudoRoots:0, jointHits:0, wideHits:0, nissHits:0, nissRoots:0, probes:0 };
  const submit = (r, root, mode) => {
    if (!r) return;
    accept(r,root,mode);
    const joined = S.boundaryExecution(r.steps,task);
    if (joined) accept(joined,root,mode);
  };
  function* finishFrom(root, mode, state, steps) {
    const alg=steps.map(s=>s.alg).filter(Boolean).join(' ');
    const release = r => submit(r,root,mode);
    const cursor=S.continueFromPreSolveBeamCursor(state,{alg,htm:S.htmOf(tokensOf(alg)),mask:solvedMask(state),crossKind:root.k,rootSteps:steps},
      tables,{...task,mode,beam:8,genPerState:2,onBeamResult:release,onExtraResult:release});
    let item;
    do { item=cursor.next(); if (!item.done) yield {}; } while(!item.done);
    if (item.value) release(item.value);
  }
  function* probe(node, root, mode, wide) {
    const count=popcount(node.mask), joint=count===2;
    const goal=task.target==='f2l'?'f2l':mode==='zb'?'eo':'oll';
    const moves=wide?ordinary.concat(extra):ordinary;
    kinds.probes++;
    // Unified Orbit-Aware IDA* for 3-pair wide/slice ZBLS & OLS (reaches 8-9 HTM cleanly)
    if (wide && count === 3 && task.target !== 'f2l') {
      const res = searchWideLastSlot(node.st, {
        mode: mode === 'zb' ? 'zbls' : 'ols',
        moves,
        minDepth: 1,
        maxDepth: 9,
        requireWide: true,
        nodeLimit: 48000,
        maxHits: 6,
      });
      yield { nodes: res.nodes };
      const stage = mode === 'zb' ? 'ZBLS' : 'OLS';
      const slotName = S.SLOTS.filter((_, i) => !(node.mask & (1 << i))).map(s => s.name).join('+');
      // Prioritize LL-skip hits first!
      res.hits.sort((a, b) => Number(b.llSkip) - Number(a.llSkip) || a.htm - b.htm);
      for (const h of res.hits) {
        if (!centersSolved(h.alg)) continue;
        const end = C.applyAlg(C.cloneState(node.st), h.alg);
        if (!crossSolved(end) || solvedMask(end) !== 15 ||
            (goal === 'eo' && !eoDone(end)) || (goal === 'oll' && !oriented(end))) continue;
        kinds.wideHits++;
        const step = { stage, alg: h.alg, caseId: h.llSkip ? 'wide/LL-skip' : 'wide/slice', source: 'recognized-variant', newPairs: 1, slot: slotName };
        yield* finishFrom(root, mode, end, node.steps.concat(step));
      }
      return;
    }
    // 4-move reverse solved ball collision for direct 1-look last-slot -> solved (7-8 HTM)
    // Plus lightweight Inverse-Endgame NISS (<=8% budget): since H_3pair is a subgroup,
    // invertState(node.st) preserves the exact same 3 solved pairs; inverting any solved
    // hit yields a valid forward LL-skip insertion!
    if (!wide && count === 3 && task.target === 'full') {
      const direct = searchDirectSolved(node.st, { moves: ordinary, reverseRadius: 4, forwardDepth: 3, nodeLimit: 6000, maxHits: 3 });
      yield { nodes: direct.nodes };
      const stage = mode === 'zb' ? 'ZBLS' : 'OLS';
      const slotName = S.SLOTS.filter((_, i) => !(node.mask & (1 << i))).map(s => s.name).join('+');
      for (const h of direct.hits) {
        if (!h.alg || !centersSolved(h.alg)) continue;
        const end = C.applyAlg(C.cloneState(node.st), h.alg);
        if (!C.isSolved(end)) continue;
        const step = { stage, alg: h.alg, caseId: 'LL-skip', source: 'recognized-variant', newPairs: 1, slot: slotName };
        const scored = S.scoreExecution(S.cleanSteps(node.steps.concat(step)), task);
        if (scored) submit(scored, root, mode);
      }
      if ((kinds.probes % 12) === 1) {
        const invSt = C.invertState(node.st);
        const nissMoves = extra.length ? ordinary.concat(extra) : ordinary;
        const niss = searchWideLastSlot(invSt, {
          mode: mode === 'zb' ? 'zbls' : 'ols',
          moves: nissMoves,
          minDepth: 1,
          maxDepth: 7,
          requireWide: false,
          nodeLimit: 8000,
          maxHits: 4,
        });
        yield { nodes: niss.nodes };
        for (const h of niss.hits) {
          if (!h.llSkip || !h.alg) continue;
          const fwdAlg = C.invertAlg(h.alg);
          if (!allowedAlgorithm(fwdAlg, task.faces) || !centersSolved(fwdAlg)) continue;
          const end = C.applyAlg(C.cloneState(node.st), fwdAlg);
          if (!C.isSolved(end)) continue;
          kinds.nissHits++;
          const step = { stage, alg: fwdAlg, caseId: 'NISS/LL-skip', source: 'recognized-variant', newPairs: 1, slot: slotName };
          const scored = S.scoreExecution(S.cleanSteps(node.steps.concat(step)), task);
          if (scored) submit(scored, root, mode);
        }
      }
      return;
    }
    // Fast 2-slot multislotting micro-search (solves 3rd slot while setting up
    // 4th slot as <=3-move ready/marked or solving both slots simultaneously).
    if (!wide && joint) {
      const ms = searchMultislot(node.st, node.mask, {
        moves: ordinary,
        maxDepth: 5,
        readyMax: 3,
        preferEo: mode === 'zb' && task.target === 'full',
        nodeLimit: 3600,
        maxHits: 4,
      });
      yield { nodes: ms.nodes };
      for (const h of ms.hits) {
        if (!h.alg || !centersSolved(h.alg)) continue;
        const solvedNames = S.SLOTS.filter((_, i) => !(node.mask & (1 << i)) && (h.mask & (1 << i))).map(s => s.name).join('+');
        const step = {
          stage: 'F2L',
          alg: h.alg,
          caseId: h.bothSolved ? 'L2S' : 'Multislot',
          source: h.bothSolved ? 'joint-slots' : 'recognized-variant',
          newPairs: h.newPairs,
          slot: solvedNames,
        };
        if (h.bothSolved) kinds.jointHits++;
        yield* finishFrom(root, mode, h.endState, node.steps.concat(step));
      }
    }
    const radius=wide && moves.length>27 ? 2 : wide ? 3 : 4;
    function* forwardMacros() {
      const seen=new Set(), allowed=new Set(moves);
      for(let slot=0;slot<4;slot++)if(!(node.mask & (1<<slot)))
        for(const m of S.lookupMacros(node.st,slot,tables,{...task,ergo:false})) {
          if(seen.has(m.alg)||m.htm>6||m.rot||(m.req & node.mask))continue;
          seen.add(m.alg);
          const words=tokensOf(m.alg);
          if(words.every(t=>allowed.has(t)))yield words;
        }
    }
    const search=meetInMiddle(node.st,{goal,moves,reverseDepth:radius,forwardDepth:4,maxDepth:Math.min(10,6+radius),
      forwardMacros,lowerBound:wide?null:S.crossDist,maxHits:8,nodeLimit:wide?24000:65000});
    for(const event of search) {
      if(event.hit===undefined){yield event;continue;}
      const alg=event.hit;
      if (!alg || (wide && !tokensOf(alg).some(t => extra.includes(t)))) continue;
      const end=C.applyAlg(C.cloneState(node.st),alg);
      if(!centersSolved(alg)||!crossSolved(end)||solvedMask(end)!==15 ||
          (goal==='eo'&&!eoDone(end))||(goal==='oll'&&!oriented(end)))continue;
      if(joint)kinds.jointHits++;
      if(wide)kinds.wideHits++;
      const stage=joint||task.target==='f2l'?'F2L':mode==='zb'?'ZBLS':'OLS';
      const step={stage,alg,caseId:joint?'L2S':wide?'wide/slice':'search',source:joint?'joint-slots':'recognized-variant',
        newPairs:4-count,slot:S.SLOTS.filter((_,i)=>!(node.mask&(1<<i))).map(s=>s.name).join('+')};
      yield* finishFrom(root,mode,end,node.steps.concat(step));
    }
  }
  return {
    advanceInitial(deadline) {
      if (initialMs>=80) return;
      const start=performance.now();
      while (performance.now()<deadline && slotSearch.step(submit,true)) {}
      initialMs+=performance.now()-start;
    },
    setShard(index,total) {
      if(total>1)for(let i=sources.length-1;i>=0;i--)if(i%total!==index)sources.splice(i,1);
    },
    observeRoot(root) {
      const start={st:root.state,mask:root.mask,steps:root.alg?[{stage:'X'.repeat(root.k)+'Cross',alg:root.alg}]:[]};
      for (const mode of task.mode==='auto'?['zb','cfop']:[task.mode||'zb']) slotSearch.observe(start,root,mode);
      if(task.preSolveInput || task.xcrossMarked || task.target==='cross' || roots.length>=8)return;
      const words=tokensOf(root.alg), idx=words.findLastIndex(t=>t[0]!=='U');
      if(idx<0 || words[idx][0]!=='D')return;
      const correction=words[idx], prefix=words.filter((_,i)=>i!==idx).join(' ');
      const key=[root.frame,prefix,correction].join('|');
      if(offsetSeeds.has(key))return;
      if(offsetSeeds.size>=512)offsetSeeds.delete(offsetSeeds.values().next().value);
      offsetSeeds.add(key);
      const offset=C.applyAlg(C.cloneState(root.state),C.invertAlg(correction));
      const slots=[0,1,2,3].filter(i=>root.mask&(1<<i)).slice(0,root.k);
      function* extend() {
        for(const r of insertAtOffset(offset,prefix,correction,slots,task,root.inspection,new Set())) {
          kinds.pseudoRoots++;
          for(const m of task.mode==='auto'?['zb','cfop']:[task.mode])yield* finishFrom(r,m,r.state,r.steps);
          yield {};
        }
      }
      roots.push(extend());
    },
    observe(node,root,mode) {
      slotSearch.observe(node,root,mode);
      const count=popcount(node.mask);
      if (task.target==='cross'||count<2||count>3||endings.length>=12||
          (count===3&&mode==='cfop'&&!(task.extensions||[]).includes('vls')&&task.target!=='f2l'))return;
      const key=[mode,C.stateKey(node.st),node.steps.map(s=>s.alg).join(' ')].join('|');
      if(recent.has(key))return;
      if(recent.size>=2048)recent.delete(recent.values().next().value);
      recent.add(key);
      if(count===2)endings.push(probe(node,root,mode,false));
      else if(count===3 && task.target==='full')endings.push(probe(node,root,mode,false));
      if(extra.length)endings.push(probe(node,root,mode,true));
    },
    step() {
      if (slotTurn++%3===0 && slotSearch.step(submit)) return true;
      const queues=[endings,roots,sources];
      for(let i=0;i<3;i++) {
        const q=queues[turn++%3];
        if(!q.length)continue;
        if(q===sources && roots.length>=12)continue;
        // Finish building one pseudo pattern before opening another one.
        const cursor=q===sources?q[0]:q.shift(), item=cursor.next();
        if(item.done){if(q===sources)q.shift();}
        else {
          if(q!==sources)q.push(cursor);
          const event=item.value;
          kinds.nodes+=event.nodes||0;
          if(event.root){
            if (event.root.origin === 'niss') kinds.nissRoots++;
            else kinds.pseudoRoots++;
            const r=event.root;
            for(const m of task.mode==='auto'?['zb','cfop']:[task.mode]) roots.push(finishFrom(r,m,r.state,r.steps));
          }
        }
        return true;
      }
      return slotSearch.step(submit);
    },
    dispose(){for(const cursor of [...roots,...endings,...sources])cursor.return?.();roots.length=endings.length=sources.length=0;recent.clear();slotSearch.dispose();}
  };
}
