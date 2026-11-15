// Frozen cases and identical strength-5 work limits; one fresh process/case.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const planFile = 'data/search-refactor-validation-2026-11-05.json';
const backup = 'D:/dsh_workspace/cube-backups/cube-backup-20261105-145628-before-search-refactor';
const phase = process.argv[2], id = process.argv[3];
const sourceHash = base => createHash('sha256').update(['solver.mjs','search-planner.mjs','continuous-search.mjs','search-session.mjs','search-profiles.mjs','search-task.mjs']
  .filter(f=>fs.existsSync(base+'/src/'+f)).map(f=>f+'\n'+fs.readFileSync(base+'/src/'+f,'utf8')).join('\n')).digest('hex');
if (phase === 'freeze') {
  assert(!fs.existsSync(planFile), 'frozen plan already exists');
  const poolBytes = fs.readFileSync('web/public/wca-cubing.json');
  const pool = JSON.parse(poolBytes).scrambles;
  let seed = 20261105;
  const random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  const indices = Array.from({length: Math.min(38, pool.length - 62)}, (_,i) => i+62);
  for (let i=indices.length-1;i>0;i--) { const j=Math.floor(random()*(i+1)); [indices[i],indices[j]]=[indices[j],indices[i]]; }
  assert(indices.length >= 12);
  const cases = indices.slice(0,12).map((index,i) => ({ id: `random-${i+1}`, poolIndex:index,
    scramble:pool[index], color:'UDRLFB'[i%6], target:i%3===0?'f2l':'full', mode:['zb','cfop','auto'][i%3],
    faces:i%2? [...'URFDLBr']:null, maxRot:i===0||i===6?0:4 }));
  fs.writeFileSync(planFile,JSON.stringify({ date:'2026-11-05',seed:20261105,
    sample:'Seeded shuffle selects previously unused offline WCA pool indices 62..99; these are not newly generated uniform random states.',
    poolSha256:createHash('sha256').update(poolBytes).digest('hex'),backup,effort:5,deterministic:true,cases },null,2)+'\n');
  console.log('Frozen 12 cases before paired comparison.');
} else {
  assert(['before','after'].includes(phase));
  const plan=JSON.parse(fs.readFileSync(planFile));
  if (!id) {
    const rows=[];
    const sourceSha256=sourceHash(phase==='before'?backup:process.cwd());
    for (const c of plan.cases) {
      const run=spawnSync(process.execPath,[fileURLToPath(import.meta.url),phase,c.id],{encoding:'utf8',windowsHide:true});
      assert.equal(run.status,0,run.stderr||run.stdout);
      const row=JSON.parse(run.stdout.trim()); rows.push(row); console.log(JSON.stringify(row));
      assert.equal(row.sourceSha256,sourceSha256,'source changed during the batch; rerun whole phase');
      fs.writeFileSync(`docs/search-refactor-random-${phase}-2026-11-05.json`,JSON.stringify({ ...plan,sourceSha256,rows },null,2)+'\n');
    }
  } else {
    const c=plan.cases.find(c=>c.id===id); assert(c);
    const base=phase==='before'?backup:process.cwd();
    const S=await import(pathToFileURL(base+'/src/solver.mjs'));
    const {solveTargetAware}=await import(pathToFileURL(base+'/src/search-planner.mjs'));
    const {searchProfile}=await import(pathToFileURL(base+'/src/search-profiles.mjs'));
    const {validateResult}=await import(pathToFileURL(process.cwd()+'/src/search-task.mjs'));
    await import('../web/vendor/algSpeed.js'); S.setMccFn(globalThis.algSpeed);
    const raw=JSON.parse(fs.readFileSync('web/public/data.json')); raw.cfop=JSON.parse(fs.readFileSync('web/public/cfop.json'));
    const tables=S.prepareTables(raw),opts={...searchProfile(5),...c,xcross:2,preMaxDepth:12,objective:'htm',
      deterministic:true,reuseResults:false,seedResults:[],resultCount:10,extensions:[]};
    const started=performance.now(),reply=solveTargetAware(c.scramble,tables,c.color,opts);
    const elapsedMs=Math.round(performance.now()-started);
    for(const r of reply.results.flatMap(r=>[r,...r.equivalents||[]])) assert(validateResult(c.scramble,r,{...opts,humanF2L:true}));
    assert.equal(new Set(reply.results.map(r=>S.solutionPlanKey(c.scramble,r))).size,reply.results.length);
    assert(reply.results.every(r=>(r.equivalents||[]).length<=2));
    const d=reply.diagnostics;
    fs.writeFileSync(`docs/search-refactor-${phase}-${id}-2026-11-05.json`,JSON.stringify({c,opts,results:reply.results,diagnostics:d},null,2)+'\n');
    console.log(JSON.stringify({id,poolIndex:c.poolIndex,color:c.color,target:c.target,mode:c.mode,
      htm:reply.results[0]?.htm??null,mcc:reply.results[0]?.mcc??null,nodes:d.nodes,ll:d.llEvaluations,
      macro:d.macroNodes,evaluated:d.evaluatedRoots,resumed:d.resumedContinuations||0,elapsedMs,
      peakRssMb:Math.round(process.resourceUsage().maxRSS/1024),valid:true,distinctPlans:reply.results.length,sourceSha256:sourceHash(base)}));
  }
}
