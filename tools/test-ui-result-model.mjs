import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import {puzzles} from '../web/vendor/cubing/puzzles/index.js';
import {faceletColors,viewAt,completedSlots} from '../web/cube-view.mjs';
import {presentResult,rankByColor,resultType} from '../web/result-view.mjs';
import {validateResult} from '../src/search-task.mjs';
import {formatSolutionText} from '../web/solution-text.mjs';
import '../web/vendor/algSpeed.js';
S.setMccFn(globalThis.algSpeed);

// Independent reference: vendored cubing.js KPuzzle permutations and its SVG
// sticker IDs/coordinates. No coordinates or move matrices from our renderer.
const loader=puzzles['3x3x3'],kpuzzle=await loader.kpuzzle(),svg=await loader.svg();
const names={white:'U',yellow:'D',red:'R',orange:'L',limegreen:'F','#26f':'B'};
const stickers=[...svg.matchAll(/<use\s+id="((\w+)-l(\d+)-o(\d+))"[^>]*transform="translate\(([-\d.]+),([-\d.]+)\)"[^>]*style="fill:\s*([^";]+)"/g)]
  .map(([,id,orbit,loc,ori,x,y,fill])=>({id,orbit,loc:+loc,ori:+ori,x:+x,y:+y,color:names[fill]}))
  .filter(s=>s.orbit!=='CENTERS'||s.ori===0);
assert.equal(stickers.length,54);
const home=new Map(stickers.map(s=>[s.id,s.color]));
const centers=stickers.filter(s=>s.orbit==='CENTERS'); assert.equal(centers.length,6);
function reference(alg) {
  const pattern=kpuzzle.defaultPattern().applyAlg(alg).patternData,out=Object.fromEntries(C.COLOR_NAMES.map(f=>[f,Array(9)]));
  for(const s of stickers) {
    const center=centers.find(c=>Math.abs(c.x-s.x)<=1.01&&Math.abs(c.y-s.y)<=1.01); assert(center);
    const orbit=pattern[s.orbit],n=s.orbit==='CORNERS'?3:s.orbit==='EDGES'?2:1;
    const source=(s.ori-orbit.orientation[s.loc]+n)%n;
    out[center.color][(Math.round(s.y-center.y)+1)*3+Math.round(s.x-center.x)+1]=home.get(`${s.orbit}-l${orbit.pieces[s.loc]}-o${source}`);
  }
  return out;
}
const check=alg=>{const v=viewAt(alg);assert.deepEqual(faceletColors(v.st,v.centers),reference(alg),alg||'solved');};
check('');
for(const move of C.MOVES.keys()) check(move);
let seed=20261105,alg='';const moves=[...C.MOVES.keys()];
for(let i=0;i<120;i++) {
  seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
  alg+=(alg?' ':'')+moves[(seed>>>0)%moves.length];check(alg);
}
console.log('All 54 stickers match independent cubing.js SVG/KPuzzle for every move and 120 mixed prefixes.');
assert.deepEqual(completedSlots(''),['FR','FL','BL','BR']);
assert.deepEqual(completedSlots("R U R'"),['FL','BL','BR']);
assert.deepEqual(completedSlots("R U R' y"),['FR','BL','BR']);
assert.deepEqual(completedSlots('x y z'),['FR','FL','BL','BR']);
console.log('Actual ending-frame slot names verified, including yaw and inspection.');

const scramble='R U',base={target:'full',preSolvePairs:0,color:'D',mode:'cfop',objective:'htm',inspection:''};
for(const steps of [
  [{stage:'Cross',alg:"U' R' U"},{stage:'AUF',alg:"U' y"}],
  [{stage:'Cross',alg:"U' R'"},{stage:'PLL',alg:'y x'}],
  [{stage:'Cross',alg:"U' R'"},{stage:'AUF',alg:"U y U' y'"},{stage:'转体',alg:'x z'}],
  [{stage:'Cross',alg:"U' R'"},{stage:'PLL',alg:"x' F"},{stage:'AUF',alg:"x U'"}],
]) {
  const raw={...base,steps}; assert(validateResult(scramble,raw,{...raw,maxRot:10}));
  const shown=presentResult(scramble,raw);
  assert(validateResult(scramble,shown,{...shown,maxRot:10}));
  assert(!/^[xyz](2|')?$/.test(shown.steps.at(-1)?.alg.split(' ').at(-1)||''));
  assert(shown.steps.filter(s=>s.stage==='AUF').every(s=>s.alg.split(' ').every(t=>/^U(2|')?$/.test(t))));
  const words=shown.steps.flatMap(s=>s.alg.split(' ')); assert.equal(shown.htm,S.htmOf(words)); assert.equal(shown.rot,S.rotCount(words));
  assert.equal(shown.mcc,S.mccOf(words.join(' '),words)); assert.equal(presentResult(scramble,shown),shown);
  assert(formatSolutionText(scramble,raw).split('\n').filter(l=>l.includes('//auf')).every(l=>/^U(2|')?\s+\/\/auf$/.test(l)));
}
for(const c of JSON.parse(fs.readFileSync('data/solver-regression-cases.json')).cases) {
  const r=presentResult(c.scramble,{...c.reference,...c.options,color:c.color,preSolvePairs:c.options.xcross});
  assert(validateResult(c.scramble,r,c.options));assert.equal(r.htm,c.reference.htm);
}
const planA={...base,steps:[{stage:'Cross',alg:"U' R' U"},{stage:'AUF',alg:"U' y"}]};
const planB={...base,color:'U',inspection:'x2',steps:[{stage:'Cross',alg:"D' R'"}]};
const ranked=rankByColor(scramble,[planA,planB],1,['D','U']);
assert.deepEqual(ranked.map(r=>r.color),['D','U']);
assert.equal(resultType({...planA,target:'f2l'}),'F2L');
const bottomRegrip={...base,color:'B',target:'cross',steps:[{stage:'Cross',alg:"F' x"}]};
assert(validateResult('F',bottomRegrip,bottomRegrip));
assert.equal(presentResult('F',bottomRegrip).steps[0].alg,"F' x",'a standalone Cross must still finish with its requested bottom down');
console.log('Terminal regrips, pure AUF, copied execution, scoring and per-color quotas verified; classic witnesses remain valid.');
fs.writeFileSync('docs/ui-result-model-verification-2026-11-05.json',JSON.stringify({date:'2026-11-05',
  reference:'Vendored cubing.js 3x3x3 KPuzzle + standard SVG sticker coordinates',
  checkedStates:1+C.MOVES.size+120,stickersPerState:54,checkedFacelets:(1+C.MOVES.size+120)*54,
  endingFrameSlotCases:4,terminalExecutionCases:4,classicWitnesses:4,
  standaloneCrossBottomPreserved:true,perColorQuotaIndependent:true},null,2)+'\n');
