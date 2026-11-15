// Frozen validation indices 60/61 of the offline WCA pool. After this run
// these are regression samples, never a fresh holdout for later tuning.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { searchProfile } from '../src/search-profiles.mjs';
import { validateResult } from '../src/search-task.mjs';
import '../web/vendor/algSpeed.js';
const caseId = process.argv[2], effort = Number(process.argv[3] || 5);
const pool = JSON.parse(fs.readFileSync('web/public/wca-cubing.json','utf8')).scrambles;
const cases = [60,61].flatMap(i => ['f2l','full'].map(target => ({ id: `pool-${i}-${target}`, index:i,
  scramble: pool[i], color: i === 60 ? 'U' : 'R', options: {target,xcross:2,mode:'auto',objective:'htm',preMaxDepth:12,maxRot:4} })));
if (!caseId) {
  fs.writeFileSync('data/strength5-validation-cases.json', JSON.stringify({frozenAt:'2026-11-04',cases},null,2)+'\n');
  for (const c of cases) for (const level of [3,5]) {
    const run = spawnSync(process.execPath,[fileURLToPath(import.meta.url),c.id,String(level)],{stdio:'inherit',windowsHide:true});
    assert.equal(run.status,0);
  }
} else {
  const c = cases.find(c=>c.id===caseId); assert(c);
  S.setMccFn(alg=>globalThis.algSpeed(alg));
  const raw = JSON.parse(fs.readFileSync('web/public/data.json','utf8'));
  raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json','utf8'));
  const tables = S.prepareTables(raw), opts = {...c.options,...searchProfile(effort),resultCount:10,faces:null,seedResults:[],reuseResults:false};
  const reply = solveTargetAware(c.scramble,tables,c.color,opts);
  assert(reply.results.length,JSON.stringify(reply.diagnostics));
  assert.equal(new Set(reply.results.map(r=>S.solutionPlanKey(c.scramble,r))).size,reply.results.length);
  for(const r of reply.results.flatMap(r=>[r,...(r.equivalents||[])])) assert(validateResult(c.scramble,r,{...opts,humanF2L:true}));
  const {combos,...diagnostics}=reply.diagnostics;
  fs.writeFileSync(`docs/validation-${caseId}-strength${effort}.json`,JSON.stringify({case:c,opts,results:reply.results,diagnostics},null,2)+'\n');
  console.log(`${caseId} strength ${effort}: ${reply.results[0].htm} HTM / MCC ${reply.results[0].mcc}, ${diagnostics.ms} ms, ${diagnostics.macroNodes} F2L states, ${diagnostics.llEvaluations} LL`);
}
