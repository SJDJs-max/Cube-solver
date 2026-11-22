// Check actual complete solutions, including the saved candidates displayed by
// the UI. Each fixed scramble/method starts in its own process.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { searchProfile } from '../src/search-profiles.mjs';
import { validateResult } from '../src/search-task.mjs';
import { viewAt, faceletColors, completedSlots } from '../web/cube-view.mjs';
import { solutionRows } from '../web/result-view.mjs';
import '../web/vendor/algSpeed.js';

const read=name=>JSON.parse(fs.readFileSync(new URL('../web/public/'+name,import.meta.url)));
const pool=read('wca-cubing.json');
const preAudit=process.argv.includes('--presolves');
const preCases=[[77,'U',1,'zb'],[80,'D',2,'cfop'],[83,'R',2,'zb'],[86,'U',1,'cfop'],[89,'D',1,'zb'],[92,'R',2,'cfop'],
  [94,'U',2,'zb'],[97,'D',1,'cfop'],[98,'R',2,'cfop']];
const indices=preAudit?preCases.map(c=>c[0]):Array.from({length:16},(_,i)=>60+i);
const modes=['zb','cfop'];
const xcross=process.argv.includes('--xxcross')?2:0;
const measure=process.argv.includes('--measure');
const objective=process.argv.includes('--mcc')?'mcc':'htm';

function techniques(r) {
  const found=new Set();
  for (const s of r.steps) {
    if (s.emptySlot) found.add('emptySlot');
    if (s.stage==='Keyhole' && s.insertions?.length>=2) found.add('chainedKeyhole');
    if (s.stage==='Keyhole' && s.insertions?.length===4) found.add('fourInsertions');
    if (s.stage==='Keyhole' && s.partial) found.add('earlyClose');
    if (s.source==='keyhole-presolve') {
      found.add('keyholePreSolve');
      if (s.technique==='pseudo pair') found.add('pseudoPairPreSolve');
    }
    if (s.stage==='PseudoZBLS' || s.stage==='PseudoOLS' || s.stage==='KeyholeSetup') found.add(s.stage);
    if (/ZBLS$/.test(s.stage) && ['表外','现场搜索','全场搜索'].includes(s.caseId)) found.add('computedZBLS');
    if (/OLS$/.test(s.stage) && ['表外','自动'].includes(s.caseId)) found.add('computedOLS');
  }
  return [...found];
}

function run(index,mode) {
  assert(indices.includes(index) && modes.includes(mode));
  S.setMccFn(globalThis.algSpeed);
  const raw=read('data.json'); raw.cfop=read('cfop.json');
  const scramble=pool.scrambles[index];
  const cfg=preAudit?preCases.find(c=>c[0]===index):null;
  const target=preAudit && process.argv.includes('--pre-only')?'cross':'full';
  const opts={...searchProfile(2),color:cfg?.[1]||'U',target,xcross:cfg?.[2]??xcross,preMaxDepth:12,maxRot:4,
    maxHtm:0,objective,mode,faces:[...'URFDLBr'],compute:true,extensions:mode==='cfop'?['vls']:[],
    resultCount:10,reuseResults:false,seedResults:[]};
  const tables=S.prepareTables(raw), start=performance.now();
  let firstMs=null;
  if (measure) opts.onCandidate=()=>{firstMs??=Math.round(performance.now()-start);};
  const {results,archive,diagnostics}=solveTargetAware(scramble,tables,opts.color,opts);
  const wallMs=Math.round(performance.now()-start);
  const unique=new Set(), hits={};
  function inspect(r,rank) {
    const execution=[r.inspection,...r.steps.map(s=>s.alg)].filter(Boolean).join(' ');
    assert.equal([r.inspection,...solutionRows(r).map(s=>s.alg)].filter(Boolean).join(' '),execution);
    if (!unique.has(execution)) {
      const alg=[scramble,execution].join(' '), {st,centers}=viewAt(alg), faces=faceletColors(st,centers);
      if (target==='full') assert(Object.values(faces).every(face=>face.every(color=>color===face[4])),execution);
      else assert(centers.D===opts.color && [1,3,5,7].every(i=>faces.D[i]===centers.D) &&
        [...'FRBL'].every(f=>faces[f][7]===centers[f]) && completedSlots(alg).length>=opts.xcross,execution);
      unique.add(execution);
    }
    assert(validateResult(scramble,r,{...opts,humanF2L:true}),execution);
    for (const key of techniques(r)) {
      const hit=hits[key]??={rank:null};
      if (rank && (!hit.rank || rank<hit.rank)) hit.rank=rank;
      const other=objective==='htm'?'mcc':'htm';
      if (!hit.steps || r[objective]<hit[objective] || (r[objective]===hit[objective] && r[other]<hit[other])) {
        Object.assign(hit,{htm:r.htm,mcc:r.mcc,inspection:r.inspection,
          steps:r.steps.map(s=>({stage:s.stage,alg:s.alg,logicalAlg:s.logicalAlg,technique:s.technique,caseId:s.caseId,borrowedSlots:s.borrowedSlots,insertions:s.insertions}))});
      }
    }
  }
  results.forEach((r,i)=>inspect(r,i+1));
  for (const r of [...results.flatMap(r=>r.equivalents||[]),...archive]) inspect(r,null);
  const digest=text=>createHash('sha256').update(text).digest('hex').slice(0,24);
  const hand=r=>digest([r.inspection,...r.steps.map(s=>s.alg)].filter(Boolean).join(' '));
  return {index,mode,color:opts.color,target,xcross:opts.xcross,scramble,ranked:results.length,bestHtm:results[0]?.htm??null,verifiedExecutions:unique.size,hits,
    ...(measure?{wallMs,firstMs,searchMs:diagnostics.ms,slotSearch:diagnostics.slotSearch,
      top:results.map(r=>({htm:r.htm,mcc:r.mcc,hand:hand(r)})),hands:[...unique].map(digest)}:{})};
}

// Compare two cold runs without rerunning either search or exposing a
// reference hand to the solver. Report time separately from rank quality.
function compareAudits(before,after) {
  assert.deepEqual([before.source,before.indices,before.budgetMs,before.xcross,before.objective||'htm'],
    [after.source,after.indices,after.budgetMs,after.xcross,after.objective||'htm'],'incompatible audit settings');
  const metric=before.objective||'htm', second=metric==='htm'?'mcc':'htm';
  const rows=before.cases.map((old,i)=>{
    const now=after.cases[i];
    assert(now && old.index===now.index && old.mode===now.mode && old.scramble===now.scramble,'different case or order');
    assert.deepEqual([old.color??'U',old.target??'full',old.xcross??before.xcross],
      [now.color??'U',now.target??'full',now.xcross??after.xcross],'different presolve settings');
    assert(old.top && now.hands,'both audits need --measure');
    const hands=new Set(now.hands), lost=[], worse=[];
    let improved=0;
    for (const [j,prior] of old.top.entries()) {
      if (!hands.has(prior.hand)) lost.push(j+1);
      const current=now.top[j];
      const change=current?(current[metric]-prior[metric] || current[second]-prior[second]):1;
      if (change<0) improved++;
      if (change>0) worse.push(j+1);
    }
    return {index:old.index,mode:old.mode,oldRanks:old.ranked,newRanks:now.ranked,improved,worse,lost,
      firstMs:[old.firstMs,now.firstMs],wallMs:[old.wallMs,now.wallMs]};
  });
  assert.equal(rows.length,after.cases.length);
  const timings=field=>[0,1].map(i=>{
    const times=rows.map(c=>c[field][i]).filter(v=>v!=null).sort((a,b)=>a-b);
    if (!times.length) return null;
    const quantile=q=>times[Math.ceil(q*times.length)-1];
    return {mean:Math.round(times.reduce((a,b)=>a+b,0)/times.length),median:quantile(.5),p95:quantile(.95)};
  });
  return {settings:rows.length,solved:[rows.filter(c=>c.oldRanks).length,rows.filter(c=>c.newRanks).length],
    originalRanks:rows.reduce((n,c)=>n+c.oldRanks,0),improvedRanks:rows.reduce((n,c)=>n+c.improved,0),
    worseRanks:rows.reduce((n,c)=>n+c.worse.length,0),missingHands:rows.reduce((n,c)=>n+c.lost.length,0),
    firstMs:timings('firstMs'),wallMs:timings('wallMs'),casesToInspect:rows.filter(c=>c.worse.length||c.lost.length)};
}

if (process.argv[2]==='--compare') {
  const inputs=process.argv.slice(3).map(p=>{
    const bytes=fs.readFileSync(p);
    const encoding=bytes[0]===0xff && bytes[1]===0xfe?'utf16le':'utf8';
    return JSON.parse(bytes.toString(encoding).replace(/^\uFEFF/,''));
  });
  assert.equal(inputs.length,2,'usage: --compare before.json after.json');
  console.log(JSON.stringify(compareAudits(...inputs),null,2));
} else if (process.argv[2]==='--case') {
  console.log(JSON.stringify(run(Number(process.argv[3]),process.argv[4])));
} else {
  const cases=[];
  const jobs=preAudit?preCases.flatMap(([i,,,m])=>[[i,m,true],[i,m,false]]):indices.flatMap(i=>modes.map(m=>[i,m,false]));
  for (const [i,mode,preOnly] of jobs) {
    const r=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--case',String(i),mode,...process.argv.slice(2),...(preOnly?['--pre-only']:[])],
      {encoding:'utf8',windowsHide:true});
    if (r.status!==0) throw Error(r.stderr || String(r.error));
    cases.push(JSON.parse(r.stdout));
  }
  console.log(JSON.stringify({source:pool.source,indices,xcross,objective,budgetMs:searchProfile(2).budgetMs,cases},null,2));
}
