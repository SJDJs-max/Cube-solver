import * as C from '../src/cube.mjs';
let finalMsg = null;
globalThis.self = { onmessage: null, postMessage: msg => { if (!msg.progress) finalMsg = msg; } };
await import('../web/exhaustive-worker.mjs');
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
self.onmessage({ data: { scramble, color: 'U', k: 2, maxDepth: 12, faces: null, resultCount: 10, objective: 'mcc', maxRot: 4, maxHtm: 0, budgetMs: 5000 } });
const WHITE = [C.EDGE.UR, C.EDGE.UF, C.EDGE.UL, C.EDGE.UB];
const NORMALS = { U:[0,1,0], D:[0,-1,0], F:[0,0,1], B:[0,0,-1], R:[1,0,0], L:[-1,0,0] };
function mulVec(m,v){return [m[0][0]*v[0]+m[0][1]*v[1]+m[0][2]*v[2],m[1][0]*v[0]+m[1][1]*v[1]+m[1][2]*v[2],m[2][0]*v[0]+m[2][1]*v[1]+m[2][2]*v[2]];}
const nameOf = n => Object.keys(NORMALS).find(f => NORMALS[f].every((v,i)=>v===n[i]));
for (const r of (finalMsg.results||[]).slice(0,3)) {
  const path = [scramble, r.inspection, ...r.steps.map(s=>s.alg)].filter(Boolean).join(' ');
  const st = C.applyAlg(C.solvedState(), path);
  const faces = WHITE.map(e => nameOf(mulVec(C.ROT24[st.erot[e]], [0,1,0])));
  console.log(JSON.stringify({ htm: r.htm, mcc: r.mcc, inspection: r.inspection, steps: r.steps.map(s=>s.stage+':'+s.alg), whiteStickerFaces: faces }));
}
