// One cold process per scramble. The stored fingerprints never enter the solver.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { validateResult } from '../src/search-task.mjs';
import '../web/vendor/algSpeed.js';

const cases=JSON.parse(fs.readFileSync(new URL('../data/phase2-candidate-baseline.json',import.meta.url))).cases;
const releaseRanks=JSON.parse(fs.readFileSync(new URL('../data/phase2-release-ranked.json',import.meta.url))).cases;
const id=process.argv.slice(2).find(a=>!a.startsWith('--'));
if(!id) {
  for(const c of cases.filter(c=>c.options.deterministic || process.argv.includes('--timed'))) {
    const run=spawnSync(process.execPath,[fileURLToPath(import.meta.url),c.id],{stdio:'inherit',windowsHide:true});
    assert.equal(run.status,0,c.id);
  }
} else {
  const c=cases.find(c=>c.id===id);
  assert(c,'unknown case');
  const digest=s=>createHash('sha256').update(s).digest('hex').slice(0,32);
  S.setMccFn(globalThis.algSpeed);
  const raw=JSON.parse(fs.readFileSync(new URL('../web/public/data.json',import.meta.url)));
  raw.cfop=JSON.parse(fs.readFileSync(new URL('../web/public/cfop.json',import.meta.url)));
  const {results,archive}=solveTargetAware(c.scramble,S.prepareTables(raw),c.color,{...c.options,seedResults:[],reuseResults:false});
  const pool=[...results,...archive].flatMap(r=>[r,...r.equivalents||[]]);
  const execution=r=>digest([r.inspection,...r.steps.map(s=>s.alg)].join('|'));
  const plans=new Map(), hands=new Set();
  const atLeast=(a,b)=>a && (a.htm<b.htm || (a.htm===b.htm && a.mcc<=b.mcc));
  for(const r of pool) {
    assert(validateResult(c.scramble,r,{...c.options,color:c.color,humanF2L:true}),id+' invalid archived solution');
    const key=digest(S.solutionPlanKey(c.scramble,r));
    if(!plans.has(key) || atLeast(r,plans.get(key)))plans.set(key,r);
    hands.add(execution(r));
  }
  const retained=c.ranked.filter(r=>atLeast(plans.get(r.plan),r)).length;
  const original=c.ranked.filter(r=>hands.has(r.execution)).length;
  const ranked=c.ranked.filter((r,i)=>atLeast(results[i],r)).length;
  console.log(`${id}  ${c.ranked[0].htm} → ${results[0]?.htm} HTM, MCC ${c.ranked[0].mcc} → ${results[0]?.mcc}, ranks ${ranked}/${c.ranked.length}, plans ${retained}, original executions ${original}`);
  if(c.releaseBest)assert(atLeast(results[0],c.releaseBest),id+' regressed from the published best');
  assert.equal(retained,c.ranked.length,id+' lost a competitive plan');
  assert.equal(ranked,c.ranked.length,id+' lost rank quality');
  assert.equal(original,c.ranked.length,id+' lost an original execution');
  for (const r of releaseRanks[id]||[]) {
    assert(atLeast(results[r.rank-1],r),id+' regressed from the 0.2.0 rank '+r.rank);
    assert(atLeast(plans.get(r.plan),r) && hands.has(r.execution),id+' lost the 0.2.0 execution at rank '+r.rank);
  }
}
