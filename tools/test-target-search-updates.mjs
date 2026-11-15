import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import {solveTargetAware} from '../src/search-planner.mjs';
import {createContinuousSearch} from '../src/continuous-search.mjs';
import {validateResult,solvedMask,crossSolved} from '../src/search-task.mjs';
import {representativeMoveSubsets} from '../src/search-portfolio.mjs';
import {preferredExecutions,resultNotes} from '../web/result-view.mjs';
import '../web/vendor/algSpeed.js';
S.setMccFn(globalThis.algSpeed);
const raw=JSON.parse(fs.readFileSync('web/public/data.json'));raw.cfop=JSON.parse(fs.readFileSync('web/public/cfop.json'));
const tables=S.prepareTables(raw),report={date:'2026-11-06',cases:[]};
const base={target:'cross',xcross:1,preMaxDepth:6,maxRot:4,maxHtm:0,objective:'htm',resultCount:10,
  deterministic:true,nodeLimit:300000,reuseResults:false,seedResults:[]};
const normal=solveTargetAware('R U F',tables,'D',base);
assert(normal.results.length>1);
assert(new Set(normal.results.map(r=>S.solutionPlanKey('R U F',r))).size===normal.results.length);
assert(normal.results.every(r=>validateResult('R U F',r,base)));
assert(normal.results.some(r=>r.htm>normal.results[0].htm),'sample genuinely distinct deeper plans');
assert(normal.diagnostics.provedOptimal,'deeper samples must retain shortest-tier proof');
const one=solveTargetAware('R U F',tables,'D',{...base,resultCount:1});
assert.equal(one.diagnostics.nodes,normal.diagnostics.nodes,'display count must not change search work');
assert.equal(one.results[0].htm,normal.results[0].htm);
report.cases.push({case:'Cross alternatives',results:normal.results.length,htm:normal.results.map(r=>r.htm),nodes:normal.diagnostics.nodes});
const session=normal.session,before=session.snapshot();
assert(before.diagnostics.resumedNormal);
let after=before;
for(let i=0;i<100&&after.diagnostics.nodes===before.diagnostics.nodes;i++)after=session.step(10);
assert(after.diagnostics.nodes>before.diagnostics.nodes,'extreme explores additional root nodes');
assert(after.results.every(r=>validateResult('R U F',r,base)));
assert.deepEqual(session.snapshot(),session.snapshot());session.dispose();
for(const marked of [false,true]) {
  const opts={...base,xcrossMarked:marked,preMaxDepth:5,bootstrap:false};
  const run=createContinuousSearch("R U R' F U F'",tables,'D',opts);
  let snap;
  for(let i=0;i<100;i++){snap=run.step(10);if(snap.results.length)break;}
  assert(snap.results.length,JSON.stringify(snap.diagnostics));
  assert(snap.results.every(r=>validateResult("R U R' F U F'",r,opts)));run.dispose();
}
const ready="R U R'",state=C.applyAlg(C.solvedState(),ready);
assert(crossSolved(state));assert.equal(solvedMask(state),14);
const roots=S.preserveCrossRoots(state,4,tables,{...base,preMaxDepth:6});
assert(roots.length);assert(roots.every(r=>crossSolved(r.state)&&solvedMask(r.state)===15));
const preserved=solveTargetAware(ready,tables,'D',{...base,xcross:4});
assert(preserved.results.some(r=>r.preSolveSource==='preserved-cross'));
assert(preserved.results.every(r=>validateResult(ready,r,{...base,xcross:4})));
assert(resultNotes({...preserved.results[0],target:'f2l'},ready).includes('XXXCross skip'));
const twoMarkedScramble="R U R' U L' U L";
assert(resultNotes({color:'D',target:'cross',steps:[]},twoMarkedScramble).includes('标态×2'));
assert(resultNotes({color:'D',target:'full',steps:[]},'').includes('LL skip'));
const sune="R U R' U R U2 R'";
assert(resultNotes({color:'D',target:'full',mode:'cfop',steps:[{stage:'OLL',alg:C.invertAlg(sune)}]},sune).includes('PLL skip'));
report.cases.push({case:'preserve existing Cross',htm:preserved.results[0].htm,origin:preserved.results[0].preSolveSource});
for(const middle of ['F',"F'"])assert.equal(C.stateKey(C.applyAlg(C.solvedState(),`L ${middle} L'`)),C.stateKey(C.applyAlg(C.solvedState(),`r ${middle==='F'?'U':"U'"} r'`)));
const r={color:'D',target:'cross',objective:'htm',inspection:'',preSolvePairs:0,
  steps:[{stage:'Cross',alg:"L F L'"}]};
const scramble=C.invertAlg("L F L'");
const preferred=preferredExecutions(scramble,r,{...base,xcross:0,faces:new Set('ULFr'),maxRot:4});
assert(preferred.steps.some(s=>s.alg==="r U r'"));
assert(validateResult(scramble,preferred,{...base,xcross:0,faces:new Set('ULFr')}));
const restricted=preferredExecutions(scramble,r,{...base,xcross:0,faces:new Set('LF'),maxRot:0});
assert(!restricted.steps.some(s=>s.alg.includes('r')));
const mcc=preferredExecutions(scramble,r,{...base,xcross:0,faces:null,maxRot:4,objective:'mcc'});
assert(Number.isFinite(mcc.mcc));
assert(mcc.mcc<=preferred.mcc,'MCC-first must preserve actual MCC ordering');
const fu="F U F'",fuScramble=C.invertAlg(fu),fuResult={...r,steps:[{stage:'Cross',alg:fu}]};
const ru=preferredExecutions(fuScramble,fuResult,{...base,xcross:0,faces:null,maxRot:4});
assert(ru.steps.some(s=>/y/.test(s.alg)&&/[RL]/.test(s.alg)),'prefer yaw and RU/LU over FU/BU');
assert(validateResult(fuScramble,ru,{...base,xcross:0,faces:null,maxRot:4}));
const oneYaw=preferredExecutions(fuScramble,fuResult,{...base,xcross:0,faces:null,maxRot:1});
assert(oneYaw.rot===1&&oneYaw.steps.some(s=>/y/.test(s.alg)));
const noYaw=preferredExecutions(fuScramble,fuResult,{...base,xcross:0,faces:null,maxRot:0});
assert.equal(noYaw.rot,0);
const subsets=representativeMoveSubsets(new Set('URFDLBrlMES'));
assert(subsets.length<=2&&subsets.length>0);assert(subsets.every(s=>[...s].every(f=>'URFDLBrlMES'.includes(f))));
// Small seeded random executions, separate from the known-best witnesses.
let rng=20261106;
for(let i=0;i<8;i++) {
  const ts=[];for(let j=0;j<4;j++){rng=(Math.imul(rng,1664525)+1013904223)>>>0;ts.push(['R','U',"F'",'L2','D'][rng%5]);}
  const alg=ts.join(' '),opts={...base,xcross:i%2,preMaxDepth:5,nodeLimit:100000};
  const reply=solveTargetAware(alg,tables,'D',opts);
  assert(reply.results.length,alg);assert(reply.results.every(r=>validateResult(alg,r,opts)),alg);
  report.cases.push({case:'seeded random',scramble:alg,best:reply.results[0].htm,count:reply.results.length});
}
fs.writeFileSync('docs/target-search-verification-2026-11-06.json',JSON.stringify(report,null,2)+'\n');
console.log('Cross alternatives/proof, real continuous Cross/marked, preserved roots, exact ergonomic rewrites, constraints and 8 seeded random cases passed.');
