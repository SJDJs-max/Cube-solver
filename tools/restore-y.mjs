import fs from "node:fs";
import { algSpeed, normalizeAlg } from "./mcc.mjs";
const isRot=(t)=>"xyz".includes(t[0]); const htm1=(t)=>t.reduce((a,x)=>a+(x&&!isRot(x)?1:0),0);
const p="data/zbls-fr-merged.json";
const d=JSON.parse(fs.readFileSync(p,"utf8"));
let n=0;
for (const c of d.data) for (const a of c.algs) {
  if (!a.convertedFrom) continue;
  const raw=a.convertedFrom;               // e.g. "y' R' U' R U R' U' R"
  const m=/^(y2|y'|y)\s+/.exec(raw);
  const rot=m?m[1]:"", core=raw.slice(m?m[0].length:0).trim();
  const toks=core.split(" ");
  const v=algSpeed(normalizeAlg(raw));
  a.auf=rot; a.alg=core; a.htm=htm1(toks); a.mcc=Number.isFinite(v)?+v.toFixed(2):a.mcc;
  a.rot=toks.filter(isRot).length;
  n++;
}
for (const c of d.data) c.algs.sort((a,b)=>a.rot-b.rot||(a.mcc??99)-(b.mcc??99)||a.htm-b.htm);
fs.writeFileSync(p, JSON.stringify(d,null,1));
console.log("restored", n, "entries to original y' form");
const ex=d.data.flatMap(c=>c.algs).filter(a=>a.auf==="y'").slice(0,3);
console.log(JSON.stringify(ex,null,1));
