import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { createContinuousSearch } from '../src/continuous-search.mjs';
import { createCreativeSearch, keyholeRoots } from '../src/creative-search.mjs';
import { meetInMiddle } from '../src/endgame-search.mjs';
import { executionVariants, rotatedExecutions } from '../src/orientation.mjs';
import { createPreSolveCursor } from '../src/presearch-ida.mjs';
import { normalizeTask, solvedMask, validateResult } from '../src/search-task.mjs';
import { joinStageTurns } from '../src/stage-boundaries.mjs';
import { solutionRows } from '../web/result-view.mjs';
import { createCandidateArchive } from '../src/candidate-archive.mjs';
import '../web/vendor/algSpeed.js';

S.setMccFn(globalThis.algSpeed);
const raw = JSON.parse(fs.readFileSync(new URL('../web/public/data.json',import.meta.url)));
raw.cfop = JSON.parse(fs.readFileSync(new URL('../web/public/cfop.json',import.meta.url)));
const tables = S.prepareTables(raw);
const task = normalizeTask({color:'D',mode:'zb',target:'full',objective:'htm',maxRot:4,xcross:0});
const stateAfter = alg => C.applyAlg(C.solvedState(),alg);
const pairExample="R U' R'", perm="R U' R U R U R U' R' U' R2";
const inserts=S.genMacros(stateAfter(pairExample),0,14,{humanF2L:true,faces:null},4);
assert(inserts.length);
assert.strictEqual(S.genMacros(stateAfter(perm+' '+pairExample),0,14,{humanF2L:true,faces:null},4),inserts);
// A former representative can be outside both the first and the best three
// grips for its plan. Preserve it through the worker/browser JSON round trip.
const bank=createCandidateArchive(48,()=> 'same plan');
for (let i=10;i>=0;i--) {
  const r={color:'D',mode:'zb',objective:'htm',inspection:'',htm:2*i+1,mcc:2*i+1,
    steps:[{stage:'F2L',alg:"U U' ".repeat(i)+'R'}]};
  bank.add(r);
  if (i===7) bank.promote(r,4);
}
const restored=createCandidateArchive(48,()=> 'same plan');
for (const r of JSON.parse(JSON.stringify(bank.results()))) if (restored.considers(r)) restored.add(r);
assert(restored.results().some(r=>r.htm===15 && r.archiveRank===4));
const root = (st,alg) => ({alg,htm:S.htmOf(alg.split(' ')),mask:solvedMask(st),crossKind:0,rootSteps:[{stage:'Cross',alg}]});

const steps=[{stage:'F2L',alg:"L' U L"},{stage:'ZBLS',alg:"L U2 F"}];
const joined=joinStageTurns(steps);
assert.deepEqual(joined.map(s=>s.alg),["L' U L2",'U2 F']);
assert.equal(C.stateKey(stateAfter(joined.map(s=>s.alg).join(' '))),C.stateKey(stateAfter(steps.map(s=>s.alg).join(' '))));
assert.deepEqual(joinStageTurns([{alg:'F U R'},{alg:''},{alg:"R' U' B"}]).map(s=>s.alg),['F','','B']);
assert.deepEqual(joinStageTurns([{alg:'U R'},{alg:"L R' F"}]).map(s=>s.alg),['U','L F']);
// Mark only the surviving move, even across commuting turns or an empty row.
const display = steps => solutionRows({inspection:'y',steps:joinStageTurns(steps)});
const repeated = display([{stage:'F2L',alg:'F2 U F'},{stage:'ZBLS',alg:'B F U'}]);
assert.deepEqual(repeated.map(s=>[s.alg,s.underlined]),[['F2 U F2',[2]],['B U',[]]]);
const vanished = display([{alg:'F U R'},{alg:'R'},{alg:"R2 U' B"}]);
assert.deepEqual(vanished.map(s=>[s.alg,s.underlined]),[['F',[]],['',[]],['B',[]]]);
const acrossOffset = display([{stage:'Cross',alg:'D'},
  {stage:'Keyhole',opening:'D',insertions:["R U R'","L U L'"],correction:"D'",alg:"D R U R' L U L' D'"},
  {stage:'AUF',alg:"D'"}]);
assert.deepEqual(acrossOffset.map(s=>[s.alg,s.underlined,s.endMove]),
  [['D2',[0],2],["R U R'",[],5],["L U L' D2",[3],9],['',[],9]]);
assert(S.insertionAlternatives({alg:"L' U L"},{maxRot:0}).some(m=>m.alg==="U L F' L' F"));

const ending = "F U F' U2 F U F' F R F' r U R' U' r' U2";
const before=stateAfter(C.invertAlg(ending)), shared=new Map();
function fromZb(cache,extreme) {
  const stats={searches:0,nodes:0,hits:0};
  const r=S.continueFromPreSolve(before,root(before,'U'),tables,{...task,llCache:cache,zbCache:new Map(),
    zbStats:stats,zbTotal:extreme,zbNodeBudget:600000});
  assert(validateResult(C.invertAlg(ending)+" U'",{...r,color:'D',preSolvePairs:0},task));
  return [r.htm,stats.searches];
}
assert.deepEqual(fromZb(shared,false),[18,0]);
assert.deepEqual(fromZb(shared,true),[17,1]);
assert.deepEqual(fromZb(new Map(),true),[17,1]);
const aa=stateAfter(C.invertAlg("x R' U R' D2 R U' R' D2 R2 x' U"));
const fromAa=(alg,cache)=>S.continueFromPreSolve(aa,root(aa,alg),tables,{...task,mode:'cfop',llCache:cache});
fromAa("R' L'",shared);
assert.equal(fromAa("L' R'",shared).mcc,16.5);
assert.equal(fromAa("L' R'",new Map()).mcc,16.5);

const classicScramble="U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const gripSteps=[{stage:'XXCross',alg:"U2 L' U' B' r R' F' D2 R"},
  {stage:'F2L',alg:"B' U2 B"},{stage:'ZBLS',alg:"U2 F U R' U' F' U R2 U R'"}];
const grip={steps:gripSteps,inspection:'x',color:'U',preSolvePairs:2,htm:22,mcc:36.7};
const gripTask={...task,color:'U',xcross:2};
assert([...S.regrippedFinishes(grip,gripTask)].some(v=>v.htm===22 && v.mcc===35.7 &&
  validateResult(classicScramble,{...grip,...v},gripTask)));

const pseudoScramble=C.invertAlg("R U R' D"), pseudoState=stateAfter(pseudoScramble);
const pseudo=[...keyholeRoots(pseudoState,[],'D',task)].find(e=>e.root)?.root;
assert(pseudo);
const pseudoResult=S.continueFromPreSolve(pseudo.state,{...root(pseudo.state,pseudo.alg),rootSteps:pseudo.steps},tables,task);
assert(validateResult(pseudoScramble,{...pseudoResult,color:'D',preSolvePairs:0},task));
assert(!validateResult(pseudoScramble,{...pseudoResult,color:'D',preSolvePairs:0},{...task,target:'cross'}));
const faces = new Set('UR');
assert.equal(executionVariants('R F U',faces).length,0);
const rotation=rotatedExecutions('R F U',faces,1)[0];
assert(rotation && validateResult(C.invertAlg('R F U'),{color:'D',inspection:'',preSolvePairs:0,
  steps:[{stage:'Cross',alg:rotation.alg}]},{...task,target:'cross',faces,maxRot:1}));

// Use the same terminal observer as the live session; prove the search and
// its published result, including a wide-only last slot, with a full replay.
for(const [solution,mode,moves,stage] of [
  ["R U R' L' U' L",'zb','URFDLB','F2L'],
  ["r' F r",'cfop','rF','OLS'],
  ["r' F r",'zb','rF','ZBLS']
]) {
  const scramble=C.invertAlg(solution), st=stateAfter(scramble), opts={...task,mode,faces:new Set(moves),extensions:['vls']};
  const received=[], stats={};
  const search=createCreativeSearch(st,tables,{...opts,preSolveInput:'test'},[],r=>received.push(r),stats);
  search.observe({st,mask:solvedMask(st),steps:[]},{...root(st,''),k:0,inspection:'',origin:'test'},mode);
  while(!received.length && search.step()) {}
  assert(received.some(r=>r.steps.some(s=>s.stage===stage)&&validateResult(scramble,{...r,color:'D',preSolvePairs:0},opts)),solution);
  search.dispose();
}
const restricted=meetInMiddle(stateAfter("F'"),{goal:'eo',moves:['U',"U'",'U2'],reverseDepth:2,forwardDepth:2});
assert(![...restricted].some(e=>e.hit));
const tiny=createContinuousSearch('R U',tables,'D',{...task,mode:'cfop',objective:'mcc',faces:[...'URFDLB'],preMaxDepth:2,
  bootstrap:false,genPerState:0,continuousRootCapacity:3,continuousActiveRoots:1,continuousTurnEvents:1,resultCount:50});
let snap;
do { snap=tiny.step(20); assert(snap.diagnostics.retainedRootContexts<=3); } while(!snap.finished);
assert(snap.diagnostics.retiredRoots>0 && !snap.diagnostics.coverageComplete);
tiny.dispose();
const classic=C.reframe(stateAfter(classicScramble),'x2');
function runPairs(mixedBounds) {
  const cursor=createPreSolveCursor(classic,{k:2,slots:[1,3],depth:8,mixedBounds}), algs=[];
  while(!cursor.done)cursor.step(1024,r=>algs.push(r.moves.join(' ')));
  return {nodes:cursor.nodes,algs};
}
const weak=runPairs(false), strong=runPairs(true);
assert.deepEqual(strong.algs,weak.algs);assert.equal(weak.algs.length,640);assert(strong.nodes<weak.nodes);
console.log(`Mixed distance table: ${weak.nodes} → ${strong.nodes} nodes, same ${strong.algs.length} executions in order.`);
console.log('Joined execution, mirrored insertion, warm/cold LL ranking, pseudo/keyhole, internal rotation, L2S, wide OLS/ZBLS and bounded-root reporting verified.');
