// Read-only search-policy experiment: no production defaults are changed.
// Separate child processes keep each case free of candidate/cache seeds.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { validateResult } from '../src/search-task.mjs';
import '../web/vendor/algSpeed.js';
const policies = { current: { maxLlEvaluations:600, llPerContinuation:32 },
  smallerSlice: { maxLlEvaluations:600, llPerContinuation:8 },
  moreLl: { maxLlEvaluations:1200, llPerContinuation:32 } };
const index = Number(process.argv[2]), policy = process.argv[3];
if (!policy) {
  const rows=[];
  for(const i of [21,25]) for(const p of Object.keys(policies)) {
    const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),String(i),p],{encoding:'utf8',windowsHide:true});
    assert.equal(child.status,0,child.stderr || child.stdout);
    const row=JSON.parse(child.stdout.trim()); rows.push(row); console.log(JSON.stringify(row));
    fs.writeFileSync('docs/ll-allocation-diagnostic-2026-11-05.json',JSON.stringify({date:'2026-11-05',productionDefaultsChanged:false,rows},null,2)+'\n');
  }
} else {
  assert(policies[policy]); S.setMccFn(alg=>globalThis.algSpeed(alg));
  const raw=JSON.parse(fs.readFileSync('web/public/data.json','utf8'));
  raw.cfop=JSON.parse(fs.readFileSync('web/public/cfop.json','utf8'));
  const tables=S.prepareTables(raw), scramble=JSON.parse(fs.readFileSync('web/public/wca-cubing.json','utf8')).scrambles[index];
  const color=['U','D','R','L','F','B'][index%6];
  const opts={target:'full',mode:'cfop',xcross:2,objective:'htm',maxRot:4,preMaxDepth:12,faces:null,
    beam:8,genPerState:4,resultCount:3,deterministic:true,reuseResults:false,seedResults:[],
    nodeLimit:2000000,maxMacroNodes:6000,...policies[policy]};
  const reply=solveTargetAware(scramble,tables,color,opts);
  for(const r of reply.results.flatMap(r=>[r,...(r.equivalents||[])])) assert(validateResult(scramble,r,{...opts,humanF2L:true}));
  const {combos,...diagnostics}=reply.diagnostics;
  fs.writeFileSync(`docs/ll-diagnostic-${index}-${policy}-2026-11-05.json`,JSON.stringify({scramble,color,opts,diagnostics,results:reply.results},null,2)+'\n');
  console.log(JSON.stringify({index,policy,htm:reply.results[0]?.htm,mcc:reply.results[0]?.mcc,
    nodes:diagnostics.nodes,generated:diagnostics.generatedRoots,evaluated:diagnostics.evaluatedRoots,
    ll:diagnostics.llEvaluations,cacheHits:diagnostics.continuationCacheHits,ms:diagnostics.ms,
    evaluationsByDepth:diagnostics.evaluationsByDepth,llByDepth:diagnostics.llEvaluationsByDepth}));
}
