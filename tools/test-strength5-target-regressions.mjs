// Replays six already-used WCA pool samples in fresh processes. This is a
// regression sample, not a new blind evaluation or an optimality claim.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const plan=JSON.parse(fs.readFileSync('data/search-refactor-validation-2026-11-05.json'));
const cases=plan.cases.slice(0,6),id=process.argv[2];
const hash=()=>createHash('sha256').update(fs.readdirSync('src').filter(f=>f.endsWith('.mjs')).sort().map(f=>f+'\n'+fs.readFileSync('src/'+f,'utf8')).join('\n')).digest('hex');
if(!id) {
  const prior=JSON.parse(fs.readFileSync('docs/search-refactor-random-after-2026-11-05.json'));
  const rows=[],sourceSha256=hash();
  for(const c of cases) {
    const run=spawnSync(process.execPath,[fileURLToPath(import.meta.url),c.id],{encoding:'utf8',windowsHide:true});
    assert.equal(run.status,0,run.stderr||run.stdout);const row=JSON.parse(run.stdout);
    assert.equal(row.sourceSha256,sourceSha256,'production source changed during run');
    const old=prior.rows.find(r=>r.id===c.id);row.priorHtm=old?.htm;row.priorMcc=old?.mcc;
    rows.push(row);console.log(JSON.stringify(row));
    fs.writeFileSync('docs/target-strength5-random-2026-11-06.json',JSON.stringify({date:'2026-11-06',sourceSha256,effort:5,deterministic:true,seedResults:false,
      sample:'Six already-used WCA pool samples from the frozen 2026-11-05 plan; not a new blind sample',rows},null,2)+'\n');
  }
}else {
  const c=cases.find(c=>c.id===id);assert(c);
  const S=await import('../src/solver.mjs'),{solveTargetAware}=await import('../src/search-planner.mjs');
  const {searchProfile}=await import('../src/search-profiles.mjs'),{validateResult}=await import('../src/search-task.mjs');
  await import('../web/vendor/algSpeed.js');S.setMccFn(globalThis.algSpeed);
  const raw=JSON.parse(fs.readFileSync('web/public/data.json'));raw.cfop=JSON.parse(fs.readFileSync('web/public/cfop.json'));
  const opts={...searchProfile(5),...c,xcross:2,preMaxDepth:12,objective:'htm',deterministic:true,reuseResults:false,seedResults:[],resultCount:10,extensions:[]};
  const began=performance.now(),reply=solveTargetAware(c.scramble,S.prepareTables(raw),c.color,opts);
  assert(reply.results.length,c.id);
  for(const r of reply.results.flatMap(r=>[r,...r.equivalents||[]]))assert(validateResult(c.scramble,r,opts));
  assert.equal(new Set(reply.results.map(r=>S.solutionPlanKey(c.scramble,r))).size,reply.results.length);
  assert(reply.results.every(r=>(r.equivalents||[]).length<=2));
  assert(reply.diagnostics.nodes<=opts.preSearchNodes);assert(reply.diagnostics.llEvaluations<=opts.maxLlEvaluations);
  const d=reply.diagnostics;
  fs.writeFileSync(`docs/target-strength5-${c.id}-2026-11-06.json`,JSON.stringify({case:c,opts,reply},null,2)+'\n');
  console.log(JSON.stringify({id,color:c.color,target:c.target,mode:c.mode,scramble:c.scramble,htm:reply.results[0].htm,mcc:reply.results[0].mcc,
    nodes:d.nodes,ll:d.llEvaluations,subsetScoutNodes:d.subsetScoutNodes||0,elapsedMs:Math.round(performance.now()-began),peakRssMb:Math.round(process.resourceUsage().maxRSS/1024),valid:true,distinct:reply.results.length,sourceSha256:hash()}));
}
