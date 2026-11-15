import fs from "node:fs";
import * as S from "../src/solver.mjs";
import { verifySolution } from './verify-solution.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';
S.setMccFn(alg => algSpeed(normalizeAlg(alg)));
const tables = S.prepareTables(JSON.parse(fs.readFileSync("web/public/data.json","utf8")));
S.buildCrossTable();
const pool = JSON.parse(fs.readFileSync("web/public/wca-cubing.json","utf8")).scrambles;
const N = Number(process.argv[2] || 10); let ok=0,sum=0,sumMcc=0,invalid=0; const rows=[]; const t0=Date.now();
const offset = Number(process.argv[3] || 0);
const wMcc = Number(process.argv[4] || 0);
if (!Number.isInteger(N) || N < 1 || !Number.isInteger(offset) || offset < 0 || offset + N > pool.length) throw new Error('invalid sample count or offset');
if (!Number.isFinite(wMcc) || wMcc < 0 || wMcc > 1) throw new Error('MCC weight must be between 0 and 1');
const colorSuccess = Object.fromEntries(['D', 'U', 'F', 'B', 'R', 'L'].map(c => [c, 0]));
for (let i=offset;i<offset+N;i++){
  let best=null;
  for (const c of ["D","U","F","B","R","L"]) {
    const r=S.solveWithColor(pool[i],tables,c,{beam:20,crossCand:4,compute:true,genPerState:3,xcross:1,maxRot:4,wMcc});
    if (r) {
      try { verifySolution(pool[i], r, 1); }
      catch (error) { invalid++; throw new Error(`invalid solution: scramble ${i}, color ${c}: ${error.message}`); }
      colorSuccess[c]++;
    }
    if(r&&(!best||r.score<best.score)) best=r;
  }
  if(best){ok++;sum+=best.htm;sumMcc+=best.mcc;rows.push(best.htm);} else rows.push("-");
  console.log(`scramble ${i + 1} (${i - offset + 1}/${N}): ${best ? best.htm : 'no solution'}`);
}
console.log(`WCA pool, best of six colors (MCC weight ${wMcc}): ${ok}/${N} invalid ${invalid} avg moves ${ok ? (sum/ok).toFixed(1) : 'n/a'} avg MCC ${ok ? (sumMcc/ok).toFixed(1) : 'n/a'} | ${((Date.now()-t0)/N).toFixed(0)}ms | ${rows.join(" ")}`);
console.log('solutions by bottom color:', JSON.stringify(colorSuccess));
