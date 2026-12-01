import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { correctCenterOrientation } from '../src/centers.mjs';
import { validateResult, solvedMask, crossSolved, popcount, compareResults } from '../src/search-task.mjs';
import { COLOR_ROT, reframeState } from '../src/orientation.mjs';
import { faceletColors } from './cube-view.mjs';
import { logicalSteps, joinStageTurns } from '../src/stage-boundaries.mjs';

const rotation=t=>/^[xyz](2|')?$/.test(t);
const tokens=alg=>String(alg||'').trim().split(/\s+/).filter(Boolean);
const canonical=alg=>C.stateKey(C.applyAlg(C.solvedState(),correctCenterOrientation(alg)));
const presentations=new WeakSet();
const rowCache=new WeakMap();

// A borrowed layer can be open across several displayed F2L rows. The
// solver still validates its original checkpoints when ranking or restoring it.
export function solutionRows(result) {
  if (!result) return [];
  if (rowCache.has(result)) return rowCache.get(result);
  const steps=result.steps, trace=steps.map(()=>[]), cancels=steps.map(()=>[]);
  if (steps.some(s=>s.logicalAlg!==undefined)) {
    joinStageTurns(logicalSteps(steps),
      (stage,index,joined)=>trace[stage].push({index,joined}),
      (stage,index,word)=>cancels[stage].push({index,word}));
  }
  const rows=[];
  let move=tokens(result.inspection).length;
  steps.forEach((step,i)=>{
    const isInsertion=step.stage==='Keyhole';
    const asF2L=isInsertion || step.stage==='KeyholeSetup';
    const blocks=isInsertion && step.insertions?.length ? step.insertions.map((alg,j)=>[
      j===0 && step.opening, alg, j===step.insertions.length-1 && step.correction
    ].filter(Boolean).join(' ')) : [step.logicalAlg??step.alg];
    const words=tokens(step.alg), owners=trace[i], stageCancels=cancels[i].slice().sort((a,b)=>a.index-b.index);
    let at=0, cAt=0, logicalStart=0, logicalEnd=0;
    for (const [part,block] of blocks.entries()) {
      logicalStart=logicalEnd;
      logicalEnd+=tokens(block).length;
      const start=at, underlined=[], rowTokens=[];
      const partActual=[];
      while (at<words.length && (part===blocks.length-1 || (owners[at]?.index??at)<logicalEnd)) {
        const rel=at-start;
        if (owners[at]?.joined) underlined.push(rel);
        partActual.push({ index: owners[at]?.index ?? (logicalStart + rel), word: words[at], rel, joined: !!owners[at]?.joined });
        at++;
      }
      const partCancels=[];
      while (cAt<stageCancels.length && (part===blocks.length-1 || stageCancels[cAt].index<logicalEnd)) {
        partCancels.push(stageCancels[cAt++]);
      }
      if (partCancels.length) {
        let ai=0, ci=0;
        while (ai<partActual.length || ci<partCancels.length) {
          if (ci<partCancels.length && (ai>=partActual.length || partCancels[ci].index < partActual[ai].index)) {
            rowTokens.push({ text: partCancels[ci++].word, cancelled: true });
          } else {
            const cur = partActual[ai++];
            rowTokens.push({ text: cur.word, moveIdx: move + cur.rel + 1, joined: cur.joined, cancelled: false });
          }
        }
      }
      const endMove=move+at-start;
      rows.push({...step,stage:asF2L?'F2L':step.stage,sourceStage:step.stage,keyhole:asF2L||!!step.opening||step.source==='keyhole-presolve',
        ...(step.partial && part<blocks.length-1?{newPairs:0}:{}),
        alg:words.slice(start,at).join(' '),logicalAlg:block,underlined,
        ...(rowTokens.length ? { displayTokens: rowTokens } : {}),
        startMove:move,endMove});
      move=endMove;
    }
  });
  if (presentations.has(result)) rowCache.set(result,rows);
  return rows;
}
function aufSteps(step) {
  const ts=tokens(step.alg);
  if(step.stage!=='AUF'||!ts.some(rotation)) return [{...step}];
  const key=canonical(ts.join(' '));
  for(const alg of ['', 'U', "U'", 'U2']) if(canonical(alg)===key) return alg?[{...step,alg}]:[];
  // A necessary regrip before an AUF remains a separate middle step. Only
  // terminal orientation is free; deleting rotations before moves is unsafe.
  const groups=[];
  for(const t of ts) {
    const stage=rotation(t)?'转体':'AUF';
    if(groups.at(-1)?.stage===stage) groups.at(-1).alg+=' '+t;
    else groups.push({...step,stage,alg:t});
  }
  return groups;
}
export function presentResult(scramble,result) {
  if(!result||presentations.has(result)) return result;
  const joined=result.steps.some(s=>s.logicalAlg!==undefined);
  let steps=(joined?logicalSteps(result.steps):result.steps).flatMap(aufSteps);
  while(steps.length) {
    const last=steps.at(-1),ts=tokens(last.alg);
    while(ts.length&&rotation(ts.at(-1))) ts.pop();
    if(!ts.length) {steps.pop();continue;}
    steps[steps.length-1]={...last,alg:ts.join(' ')};break;
  }
  const opts={...result,target:result.target||'full',xcross:result.preSolvePairs??0,
    preMaxDepth:18,maxHtm:0,maxRot:Infinity,faces:null,humanF2L:false,xcrossMarked:false};
  // A standalone pre-solve still has to end with the requested bottom down.
  if(joined)steps=joinStageTurns(steps)||steps;
  if(!validateResult(scramble,{...result,steps},opts)) steps=result.steps.map(s=>({...s}));
  const alg=steps.map(s=>s.alg).join(' '),ts=tokens(alg);
  const out={...result,steps,htm:S.htmOf(ts),rot:S.rotCount(ts),mcc:S.mccOf(alg,ts)};
  out.penalty=S.humanPenalty(steps);
  out.score=out.objective==='mcc'?out.mcc*1e6+out.htm*1e3+out.penalty:out.htm*1e6+out.mcc*1e3+out.penalty;
  out.val=out.score;
  if(result.equivalents) out.equivalents=result.equivalents.map(r=>presentResult(scramble,r));
  presentations.add(out);return out;
}
const variantsCache=new WeakMap();
export function preferredExecutions(scramble,result,opts) {
  const signature=JSON.stringify([scramble,opts.faces?[...opts.faces].sort():null,opts.maxRot,opts.maxHtm,opts.objective,opts.preMaxDepth,
    result.steps.map(s=>s.alg),result.equivalents?.map(r=>[r.inspection,...r.steps.map(s=>s.alg)])]);
  if(variantsCache.get(result)?.signature===signature)return variantsCache.get(result).result;
  const owner=result;
  result=presentResult(scramble,result);
  const variants=[result,...result.equivalents||[]],plan=S.solutionPlanKey(scramble,result);
  for(let i=0;i<result.steps.length&&variants.length<16;i++) {
    const step=result.steps[i];
    if(step.source==='keyhole-presolve')continue;
    if(!step.stage.endsWith('Cross')&&!['F2L','ZBLS'].includes(step.stage))continue;
    // A paired yaw may lose its terminal inverse when the target is already
    // complete. Generate it first, then enforce the actual displayed budget.
    for(const changed of [...S.rotationExchangeVariants(step,opts),...S.ergonomicVariants(step,{...opts,ergo:true,maxRot:Math.max(2,opts.maxRot??4)})]) {
      const steps=S.cleanSteps(result.steps.map((s,j)=>j===i?{...s,alg:changed.alg}:s));
      const r=presentResult(scramble,{...result,steps,equivalents:undefined});
      if(validateResult(scramble,r,opts)&&S.solutionPlanKey(scramble,r)===plan)variants.push(r);
    }
  }
  const byExecution=(a,b)=>opts.objective==='mcc'?compareResults(a,b,'mcc'):a.htm-b.htm||a.penalty-b.penalty||a.mcc-b.mcc;
  variants.sort(byExecution);
  const unique=[...new Map(variants.map(r=>[[r.inspection,...r.steps.map(s=>s.alg)].join('|'),r])).values()];
  const chosen={...unique[0],equivalents:unique.slice(1,3).map(({equivalents,...r})=>r)};
  presentations.add(chosen);variantsCache.set(owner,{signature,result:chosen});return chosen;
}
export function rankByColor(scramble,results,count=50,colorOrder=C.COLOR_NAMES,opts=null) {
  const colors=[...new Set([...colorOrder,...results.map(r=>r.color)])],out=[];
  for(const color of colors) {
    const group=results.filter(r=>r.color===color).flatMap(r=>[r,...r.equivalents||[]]).map(r=>presentResult(scramble,r));
    if(group.length) {
      let ranked=S.deduplicateSolutions(scramble,group,count);
      if(opts)ranked=ranked.map(r=>preferredExecutions(scramble,r,opts)).sort((a,b)=>compareResults(a,b,opts.objective));
      out.push(...ranked);
    }
  }
  return out;
}
export function resultType(result) {
  if(result.target==='f2l') return 'F2L';
  if(result.target==='cross') return `${'X'.repeat(Math.max(0,result.preSolvePairs||0))}Cross`;
  return result.mode==='cfop'?'CFOP':'ZB';
}
const notesCache=new WeakMap();
export function resultNotes(result,scramble=null) {
  if(scramble!==null&&notesCache.get(result)?.scramble===scramble)return notesCache.get(result).notes;
  const stages=result.steps.map(s=>s.stage),notes=[];
  if (result.steps[0]?.source==='keyhole-presolve') notes.push(result.steps[0].technique==='pseudo pair'?'伪对预解':'Keyhole 预解');
  if (result.steps.some(s=>s.emptySlot)) notes.push('借空槽');
  if (stages.includes('Keyhole')) notes.push('Keyhole');
  if (stages.includes('KeyholeSetup')) notes.push('先归角');
  for (const stage of ['PseudoZBLS','PseudoOLS']) if(stages.includes(stage)) notes.push(stage);
  let physical=null;
  if(scramble!==null&&COLOR_ROT[result.color]!==undefined) {
    let path=[scramble,result.inspection].filter(Boolean).join(' '),maxMarked=0,multi=false,lastF2L=null,pllSkip=false;
    const state=()=>reframeState(C.applyAlg(C.solvedState(),correctCenterOrientation(path)),COLOR_ROT[result.color]);
    const initial=state();
    if(crossSolved(initial)&&solvedMask(initial)===15)lastF2L=initial;
    if(crossSolved(initial)) {
      const pairs=popcount(solvedMask(initial));
      notes.push(pairs===4?'F2L skip':`${'X'.repeat(pairs)}Cross skip`);
    }
    let before=initial;
    const observeMarked=st=>{
      if(crossSolved(st)&&popcount(solvedMask(st))<=2) {
        const beforeMask=solvedMask(st);
        const markedMask=S.findMarkedPairs(st,null,0,null,12).reduce((mask,m)=>
          mask|(solvedMask(C.applyAlg(C.cloneState(st),m.alg))&~beforeMask),0);
        maxMarked=Math.max(maxMarked,popcount(markedMask));
      }
    };
    observeMarked(initial);
    const LL_STAGES = ['OLL','PLL','ZBLL','COLL','OLLCP','1LLL'];
    let sawLL = false;
    for(const step of result.steps) {
      if (LL_STAGES.includes(step.stage)) sawLL = true;
      path=[path,step.logicalAlg??step.alg].filter(Boolean).join(' ');const after=state();
      if(step.stage.endsWith('Cross')||['F2L','ZBLS'].includes(step.stage))observeMarked(after);
      if((step.opening||['F2L','ZBLS'].includes(step.stage))&&popcount(solvedMask(after))-popcount(solvedMask(before))>=2)multi=true;
      if(!sawLL && crossSolved(after)&&solvedMask(after)===15&&!LL_STAGES.includes(step.stage)&&step.stage!=='AUF')lastF2L=after;
      if(['OLL','COLL','OLLCP'].includes(step.stage)&&['','U',"U'",'U2'].some(auf=>C.isSolved(C.applyAlg(C.cloneState(after),auf))))pllSkip=true;
      before=after;
    }
    physical={llSkip:lastF2L&&['','U',"U'",'U2'].some(auf=>C.isSolved(C.applyAlg(C.cloneState(lastF2L),auf))),
      ollSkip:lastF2L&&faceletColors(lastF2L).U.every(c=>c==='U'),pllSkip};
    if(multi)notes.push('多组入槽');
    if(maxMarked>=2)notes.push(`标态×${maxMarked}`);
  }
  if(result.target==='full') {
    const hasLL = stages.some(s=>['ZBLL','OLL','PLL','COLL','OLLCP','1LLL'].includes(s));
    const hasOll = stages.some(s=>['OLL','COLL','OLLCP','1LLL'].includes(s));
    const hasPll = stages.includes('PLL');
    if(!hasLL && (physical ? physical.llSkip : true)) notes.push('LL skip');
    else {
      if(!hasPll && (physical ? physical.pllSkip : result.pllSkip)) notes.push('PLL skip');
      if(result.mode==='cfop' && hasPll && !hasOll && (physical ? physical.ollSkip : true)) notes.push('OLL skip');
    }
    for(const s of ['COLL','OLLCP','1LLL','VLS','WV','SV','CLS','OLS']) if(stages.includes(s)) notes.push(s);
  }
  if(result.steps.some(s=>s.marked)&&!notes.some(n=>n.startsWith('标态×'))) notes.push('标态');
  if(result.provedOptimal) notes.push('步数最优');
  const text=notes.join(' · ');if(scramble!==null)notesCache.set(result,{scramble,notes:text});return text;
}
// Heuristic inspection-friendliness score (0..100) for teaching/keyhole pre-solves.
// Penalizes early B turns, x/z flips, long pre-solves and deep multi-slot keyhole chains.
export function inspectionEase(result) {
  if (!result?.steps?.length) return { score: 100, label: '易观察' };
  const preSteps = [];
  for (const s of result.steps) {
    if (s.stage.endsWith('Cross') || s.stage === 'Keyhole' || s.stage === 'KeyholeSetup') preSteps.push(s);
    else if (preSteps.length) break;
  }
  const tokens = preSteps.flatMap(s => (s.alg || '').split(/\s+/).filter(Boolean));
  let score = 100;
  score -= Math.max(0, tokens.length - 6) * 5;
  for (const t of tokens.slice(0, 4)) if (t[0] === 'B' || t[0] === 'b') score -= 9;
  for (const t of tokens) {
    if (t[0] === 'B' || t[0] === 'b') score -= 4;
    if (t[0] === 'x' || t[0] === 'z') score -= 10;
    if ('MES'.includes(t[0])) score -= 5;
  }
  const keyholeRows = result.steps.filter(s => s.keyhole || s.stage === 'Keyhole' || s.source === 'keyhole-presolve').length;
  if (keyholeRows > 2) score -= (keyholeRows - 2) * 8;
  score = Math.max(0, Math.min(100, Math.round(score)));
  return { score, label: score >= 72 ? '易观察' : score >= 45 ? '中等' : '偏难' };
}
