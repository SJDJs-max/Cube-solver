import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { validateResult } from '../src/search-task.mjs';
import '../web/vendor/algSpeed.js';
const cases=JSON.parse(fs.readFileSync('data/solver-budget-regressions.json')).cases,id=process.argv[2];
if(!id) {
  for(const c of cases) {
    const run=spawnSync(process.execPath,[fileURLToPath(import.meta.url),c.id],{stdio:'inherit',windowsHide:true});
    assert.equal(run.status,0,c.id);
  }
} else {
  const c=cases.find(c=>c.id===id);assert(c);S.setMccFn(globalThis.algSpeed);
  const raw=JSON.parse(fs.readFileSync('web/public/data.json'));raw.cfop=JSON.parse(fs.readFileSync('web/public/cfop.json'));
  const opts={...c.options,reuseResults:false,seedResults:[],deterministic:true};
  const reply=solveTargetAware(c.scramble,S.prepareTables(raw),c.color,opts);
  assert(reply.results[0]?.htm<=c.expectedMaxHtm,`${id}: ${reply.results[0]?.htm} > ${c.expectedMaxHtm}`);
  assert(reply.diagnostics.llEvaluations<=600);assert(reply.diagnostics.nodes<=2000000);
  assert(reply.diagnostics.resumedContinuations>0);
  for(const r of reply.results.flatMap(r=>[r,...r.equivalents||[]])) assert(validateResult(c.scramble,r,{...opts,humanF2L:true}));
  assert(validateResult(c.scramble,c.best,{...opts,humanF2L:true}));
  fs.writeFileSync(`docs/regression-${id}-2026-11-05.json`,JSON.stringify(reply,null,2)+'\n');
  console.log(`${id}: ${reply.results[0].htm} HTM, ${reply.diagnostics.llEvaluations}/600 LL, live refinements ${reply.diagnostics.resumedContinuations}`);
}
