import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { createContinuousSearch } from '../src/continuous-search.mjs';
import { searchProfile } from '../src/search-profiles.mjs';
import { validateResult } from '../src/search-task.mjs';
import { joinStageTurns } from '../src/stage-boundaries.mjs';
import { completedSlots, faceletColors, viewAt } from '../web/cube-view.mjs';
import { solutionRows } from '../web/result-view.mjs';
import { formatSolutionText } from '../web/solution-text.mjs';
import '../web/vendor/algSpeed.js';

S.setMccFn(globalThis.algSpeed);
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url)));
const raw=read('../web/public/data.json');raw.cfop=read('../web/public/cfop.json');
const tables=S.prepareTables(raw);
const scramble=read('../data/solver-regression-cases.json').cases[0].scramble;
const opts={...searchProfile(2),color:'U',target:'cross',xcross:2,mode:'zb',objective:'htm',maxRot:4,
  preMaxDepth:12,maxHtm:0,faces:[...'URFDLBr'],compute:true,resultCount:10,reuseResults:false,seedResults:[]};
const inspection="x' z'", prefix="U' r' R2 U' R2 D' R";
const userSteps=[{stage:'PsXCross',source:'keyhole-presolve',technique:'keyhole',correction:"D'",alg:prefix},
  {stage:'XXCross',source:'keyhole-presolve',technique:'keyhole',alg:"R U R' U' D'"}];
const manual={color:'U',inspection,preSolvePairs:2,steps:userSteps};
const joined={...manual,steps:joinStageTurns(userSteps)};
assert(validateResult(scramble,manual,opts));
assert(!validateResult(scramble,manual,{...opts,preMaxDepth:11}));
assert(validateResult(scramble,joined,{...opts,preMaxDepth:11,maxHtm:11}));
assert(!validateResult(scramble,joined,{...opts,preMaxDepth:10}));
assert(!validateResult(scramble,{...manual,steps:userSteps.slice(0,1)},opts));
assert(!validateResult(scramble,{...manual,steps:[{...userSteps[0],technique:'pseudo pair'},userSteps[1]]},opts));
assert.deepEqual(completedSlots([scramble,inspection,prefix,"D'"].join(' ')),['BL']);
assert.deepEqual(completedSlots([scramble,inspection,...joined.steps.map(s=>s.alg)].join(' ')),['FR','BL']);
assert.deepEqual(solutionRows(joined)[0].underlined,[6]);
assert(formatSolutionText(scramble,{...joined,target:'cross'}).includes('//xxcross (keyhole)'));
// A weaker archived pre-solve cannot satisfy a stronger request.
const bare="R U R' L' U L F U2 F' B U' B'";
assert(!validateResult(bare,{color:'D',inspection:'',preSolvePairs:0,steps:[{stage:'Cross',alg:''}]},opts));

const all=o=>[...o.results,...o.archive].flatMap(r=>[r,...r.equivalents||[]]);
const isPre=r=>r.steps[0]?.source==='keyhole-presolve';
const classic=solveTargetAware(scramble,tables,'U',opts);
assert(classic.results[0].htm<=8);
assert(all(classic).some(r=>r.htm===11 && r.inspection===inspection && isPre(r) &&
  r.steps.map(s=>s.alg).join(' ')===joined.steps.map(s=>s.alg).join(' ')));
const classicFullOpts={...opts,target:'full'};
const classicFull=solveTargetAware(scramble,tables,'U',classicFullOpts);
assert(classicFull.results[0].htm<=22);
assert(all(classicFull).some(r=>isPre(r) && r.htm<=32 && r.inspection===inspection &&
  joined.steps.every((s,i)=>r.steps[i]?.alg===s.alg) && validateResult(scramble,r,classicFullOpts)));

const example="R U R' U R U2 R' L' U L2 U L2 U' L D R U' R L' F";
const fullOpts={...opts,color:'D',target:'full'};
const full=all(solveTargetAware(example,tables,'D',fullOpts)).find(r=>isPre(r) &&
  r.steps[1].technique==='pseudo pair' && r.steps.some(s=>s.stage==='ZBLL'));
assert(full && validateResult(example,full,fullOpts));
const end=viewAt([example,full.inspection,...full.steps.map(s=>s.alg)].join(' '));
assert(Object.values(faceletColors(end.st,end.centers)).every(f=>f.every(c=>c===f[4])));
const xc="R U R' U R U2 R' B' U B F' U F L' U' L R U R' F' U' F B' U2 B D' R' U' R U' B' L2";
const xcOpts={...opts,color:'D',xcross:1,preMaxDepth:7};
const cross=all(solveTargetAware(xc,tables,'D',xcOpts));
assert(cross.some(r=>isPre(r) && r.steps[0].stage==='PsCross' && r.steps[1].technique==='pseudo pair' && validateResult(xc,r,xcOpts)));
const session=createContinuousSearch(xc,tables,'D',{...xcOpts,bootstrap:false});
try {
  const until=performance.now()+4000;
  let found;
  do {
    const state=session.step(25);
    found=[...state.results,...session.archiveCandidates()].find(isPre);
    if (state.finished) break;
  } while (!found && performance.now()<until);
  assert(found && validateResult(xc,found,xcOpts));
} finally { session.dispose(); }
console.log('Joined PsXCross checkpoint, independent PsCross/pseudo-pair full solves and cold extreme pre-search passed.');
