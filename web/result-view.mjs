import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { correctCenterOrientation } from '../src/centers.mjs';
import { validateResult, solvedMask, crossSolved, popcount, compareResults } from '../src/search-task.mjs';
import { COLOR_ROT, reframeState } from '../src/orientation.mjs';
import { faceletColors } from './cube-view.mjs';

const rotation=t=>/^[xyz](2|')?$/.test(t);
const tokens=alg=>String(alg||'').trim().split(/\s+/).filter(Boolean);
const canonical=alg=>C.stateKey(C.applyAlg(C.solvedState(),correctCenterOrientation(alg)));
const presentations=new WeakSet();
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
  let steps=result.steps.flatMap(aufSteps);
  while(steps.length) {
    const last=steps.at(-1),ts=tokens(last.alg);
    while(ts.length&&rotation(ts.at(-1))) ts.pop();
    if(!ts.length) {steps.pop();continue;}
    steps[steps.length-1]={...last,alg:ts.join(' ')};break;
  }
  const opts={...result,target:result.target||'full',xcross:result.preSolvePairs??0,
    preMaxDepth:18,maxHtm:0,maxRot:Infinity,faces:null,humanF2L:false,xcrossMarked:false};
  // A standalone pre-solve still has to end with the requested bottom down.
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
    for(const step of result.steps) {
      path=[path,step.alg].filter(Boolean).join(' ');const after=state();
      if(step.stage.endsWith('Cross')||['F2L','ZBLS'].includes(step.stage))observeMarked(after);
      if(['F2L','ZBLS'].includes(step.stage)&&popcount(solvedMask(after))-popcount(solvedMask(before))>=2)multi=true;
      if(crossSolved(after)&&solvedMask(after)===15&&!['OLL','PLL','ZBLL','COLL','OLLCP','1LLL','AUF'].includes(step.stage))lastF2L=after;
      if(['OLL','COLL','OLLCP'].includes(step.stage)&&['','U',"U'",'U2'].some(auf=>C.isSolved(C.applyAlg(C.cloneState(after),auf))))pllSkip=true;
      before=after;
    }
    physical={llSkip:lastF2L&&['','U',"U'",'U2'].some(auf=>C.isSolved(C.applyAlg(C.cloneState(lastF2L),auf))),
      ollSkip:lastF2L&&faceletColors(lastF2L).U.every(c=>c==='U'),pllSkip};
    if(multi)notes.push('多组入槽');
    if(maxMarked>=2)notes.push(`标态×${maxMarked}`);
  }
  if(result.target==='full') {
    if(physical?physical.llSkip:!stages.some(s=>['ZBLL','OLL','PLL','COLL','OLLCP','1LLL'].includes(s))) notes.push('LL skip');
    else {
      if(physical?physical.pllSkip:result.pllSkip) notes.push('PLL skip');
      if(result.mode==='cfop' && stages.includes('PLL') && (physical?physical.ollSkip:!stages.some(s=>['OLL','COLL','OLLCP','1LLL'].includes(s)))) notes.push('OLL skip');
    }
    for(const s of ['COLL','OLLCP','1LLL','VLS','WV','SV','CLS','OLS']) if(stages.includes(s)) notes.push(s);
  }
  if(result.steps.some(s=>s.marked)&&!notes.some(n=>n.startsWith('标态×'))) notes.push('标态');
  if(result.provedOptimal) notes.push('步数最优');
  const text=notes.join(' · ');if(scramble!==null)notesCache.set(result,{scramble,notes:text});return text;
}
