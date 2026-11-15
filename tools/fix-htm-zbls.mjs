import fs from "node:fs";
import { algSpeed, normalizeAlg } from "./mcc.mjs";
const isRot = (t) => "xyz".includes(t[0]);
const htm1 = (toks) => toks.reduce((a, t) => a + (t && !isRot(t) ? 1 : 0), 0);
for (const slot of ["fr","fl"]) {
  const p = `data/zbls-${slot}-merged.json`;
  const d = JSON.parse(fs.readFileSync(p,"utf8"));
  let n = 0;
  for (const c of d.data) for (const a of c.algs) {
    const toks = a.alg.split(" ");
    a.htm = htm1(toks);
    const full = (a.auf ? a.auf + " " : "") + a.alg;
    const v = algSpeed(normalizeAlg(full));
    a.mcc = Number.isFinite(v) ? +v.toFixed(2) : a.mcc;
    n++;
  }
  for (const c of d.data) c.algs.sort((x,y)=>x.rot-y.rot || x.mcc-y.mcc || x.htm-y.htm);
  fs.writeFileSync(p, JSON.stringify(d, null, 1));
  console.log(`[${slot}] recomputed ${n} algs`);
}
const d = JSON.parse(fs.readFileSync("data/zbls-fr-merged.json","utf8"));
const ex = d.data.flatMap(c=>c.algs).find(a=>a.alg.startsWith("M' U R U'"));
console.log("example:", JSON.stringify(ex));
