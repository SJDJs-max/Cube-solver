import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { createContinuousSearch } from '../src/continuous-search.mjs';
import { searchProfile } from '../src/search-profiles.mjs';
import { validateResult } from '../src/search-task.mjs';
import { formatSolutionText } from '../web/solution-text.mjs';
import { solutionRows } from '../web/result-view.mjs';
import '../web/vendor/algSpeed.js';

S.setMccFn(globalThis.algSpeed);
const raw=JSON.parse(fs.readFileSync(new URL('../web/public/data.json',import.meta.url)));
raw.cfop=JSON.parse(fs.readFileSync(new URL('../web/public/cfop.json',import.meta.url)));
const tables=S.prepareTables(raw);
const options={...searchProfile(1),color:'D',target:'full',xcross:0,mode:'zb',objective:'htm',
  faces:[...'URFDLBr'],preMaxDepth:2,maxRot:4,resultCount:10,seedResults:[],reuseResults:false};
const chainScramble="B2 D2 F2 D F2 B2 D' B2 D R D B D' B2 D2 B' U L2 D2 B'";
const pairScramble="U D U2 R2 B' R' B R' D'";
const madePair=pairScramble+" R U R'";
const finish="D R U R2 F R F' D'";
const moves=r=>r.steps.map(s=>s.alg).filter(Boolean).join(' ');
function solve(scramble,override={},data=tables) {
  const opts={...options,...override};
  const {results,archive}=solveTargetAware(scramble,data,opts.color,opts);
  const candidates=[...results,...archive].flatMap(r=>[r,...r.equivalents||[]]);
  for (const r of candidates) assert(validateResult(scramble,r,{...opts,humanF2L:true}),moves(r));
  return candidates;
}

// Search receives only the scramble. The reconstruction is checked afterward.
const chain=solve(chainScramble,{target:'f2l',maxHtm:14});
const repeated='D '+Array(4).fill("R U' R' y'").join(' ')+" D'";
const hand=chain.find(r=>r.inspection==='' && moves(r)===repeated);
assert(hand && hand.htm===14 && hand.rot===4);
assert.deepEqual(hand.steps[0].slotOrder,[1,2,4,8]);
const rows=solutionRows(hand);
assert.deepEqual(rows.map(s=>[s.stage,s.keyhole,s.alg,s.endMove]),[
  ['F2L',true,"D R U' R' y'",5],['F2L',true,"R U' R' y'",9],
  ['F2L',true,"R U' R' y'",13],['F2L',true,"R U' R' y' D'",18]]);
assert.deepEqual(formatSolutionText(chainScramble,hand).split('\n').slice(2),rows.map(s=>s.alg+'  //keyhole'));
assert(chain.some(r=>r.htm===14 && r.rot===0 && r.steps.some(s=>s.insertions?.length===4)));
assert(!validateResult(chainScramble,hand,{...options,target:'f2l',maxRot:3}));

const pseudo=solve(pairScramble,{maxHtm:8}).find(r=>moves(r)===finish && r.steps.some(s=>s.stage==='PseudoZBLS'));
assert(pseudo && pseudo.htm===8);
const corner=solve(madePair,{maxHtm:11}).find(r=>moves(r)==="R U' R' "+finish && r.steps[0].stage==='KeyholeSetup');
assert(corner && corner.htm===11);
assert(!validateResult(madePair,{...corner,steps:corner.steps.slice(1)},options));
assert(!validateResult(pairScramble,{...pseudo,steps:[{...pseudo.steps[0],alg:finish.slice(0,-3)}]},options));

// Non-skip LLs distinguish true EO and OLS goals from a lucky full solve.
const sune="R U R' U R U2 R'", uPerm="R U' R U R U R U' R' U' R2";
const afterCross=solve(sune+' '+chainScramble+' F');
assert(afterCross[0].htm<=22 && afterCross.some(r=>r.htm<=22 && r.steps[0].stage==='Cross' &&
  r.steps.some(s=>s.insertions?.length===4) && r.steps.some(s=>s.stage==='ZBLL')));
// A two-trigger offset closes with three real pairs. The remaining real
// slot and LL must be completed and replayed in the selected method.
for (const [mode,top,last,ll] of [['zb',sune,'ZBLS','ZBLL'],['cfop',uPerm,'OLS','PLL']]) {
  const scramble=top+' '+C.invertAlg("D L U L' F U F' D' R U R2 F R F'");
  const candidates=solve(scramble,{mode,extensions:mode==='cfop'?['vls']:[]});
  const mixed=candidates.find(r=>r.htm<=(mode==='zb'?21:25) && r.steps.some(s=>s.partial && s.insertions.length===2) &&
    r.steps.some(s=>s.stage===last) && r.steps.some(s=>s.stage===ll));
  assert(mixed,mode+' early close');
  const rows=solutionRows(mixed).filter(s=>s.partial);
  assert.deepEqual(rows.map(s=>s.newPairs),[0,3]);
  assert(!validateResult(scramble,{...mixed,steps:mixed.steps.map(s=>s.partial?{...s,newPairs:1}:s)},options));
}
// Independent left/right triggers and the four-slot case both need a real LL.
for (const [scramble,mode,n,ll] of [
  [uPerm+' '+C.invertAlg("D2 R U R' L' U2 L D2"),'cfop',2,'PLL'],
  [sune+' '+chainScramble,'zb',4,'ZBLL']]) {
  const full=solve(scramble,{mode,extensions:mode==='cfop'?['vls']:[]});
  assert(full.some(r=>r.steps.some(s=>s.insertions?.length===n) && r.steps.some(s=>s.stage===ll)),scramble);
}
assert(solve(sune+' '+C.invertAlg(finish)).some(r=>r.steps.some(s=>s.stage==='PseudoZBLS')&&r.steps.some(s=>s.stage==='ZBLL')));
assert(solve(uPerm+' '+C.invertAlg(finish),{mode:'cfop',extensions:['vls']})
  .some(r=>r.steps.some(s=>s.stage==='PseudoOLS')&&r.steps.some(s=>s.stage==='PLL')));
const mirrored=C.invertAlg("D2 L' U' L2 F' L' F D2");
assert(solve(mirrored,{maxHtm:8}).some(r=>r.htm<=8 && r.steps.some(s=>s.opening==='D2')));

// The shallow ordinary pass can generate the insertion itself in both modes.
const noLS={...raw,cfop:{...raw.cfop,vlsBase:[]},zbls:{fr:{},fl:{}}}, bare=S.prepareTables(noLS);
for (const [mode,stage] of [['zb','ZBLS'],['cfop','OLS']]) {
  const c=solve(C.invertAlg("R U R2 F R F'"),{mode,maxHtm:6,extensions:['vls']},bare);
  assert(c.some(r=>r.steps.some(s=>s.stage===stage && s.source==='slot-search' && s.caseId==='表外')));
}
const emptyScramble=C.invertAlg("R' U2 R U F U F'");
const empty=solve(emptyScramble,{target:'f2l',maxHtm:7}).find(r=>r.steps.some(s=>s.emptySlot && s.borrowedSlots?.includes('BR')));
assert(empty && formatSolutionText(emptyScramble,empty).includes('empty BR'));

const session=createContinuousSearch(madePair,tables,'D',{...options,bootstrap:false,maxHtm:11});
try {
  const end=performance.now()+5000;
  let found;
  do {
    const snap=session.step(30);
    found=[...snap.results,...session.archiveCandidates()].find(r=>r.steps.some(s=>s.stage==='KeyholeSetup')&&r.htm<=11);
    if (snap.finished) break;
  } while (!found && performance.now()<end);
  assert(found && validateResult(madePair,found,options),'cold extreme corner-first result');
} finally { session.dispose(); }
console.log('Ordinary 14/8/11 HTM, four physical checkpoints, genuine ZBLL/PLL continuations, mirrored D2, empty BR, table-free endings and cold extreme verified.');
