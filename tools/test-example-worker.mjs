import assert from 'node:assert/strict';
import { inspectPreSolve } from '../src/presearch.mjs';
const messages=[];
globalThis.self={postMessage:message=>messages.push(message)};
await import('../web/exhaustive-worker.mjs');
const scramble="U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const faces=['U','D','R','L','r'];
await self.onmessage({data:{scramble,color:'U',k:2,maxDepth:12,faces,objective:'htm',resultCount:10,maxRot:0,budgetMs:10000}});
const final=messages.at(-1);
assert(!final.error,final.error);
assert(final.results.length,'no restricted XXC result');
for(const r of final.results){
 assert(r.steps.flatMap(s=>s.alg.split(' ')).every(t=>faces.includes(t[0])));
 const c=inspectPreSolve(scramble,r.inspection,r.steps[0].alg,'U');
 assert(c.cross&&c.pairs.length>=2);
 assert.equal(r.pairs,c.pairs.reduce((mask,name)=>mask|(1<<['FR','FL','BL','BR'].indexOf(name)),0));
 assert.equal(r.rot,0);
}
console.log('Automatic worker uses only selected moves with free inspection:',final.results[0].htm,final.results[0].inspection);
