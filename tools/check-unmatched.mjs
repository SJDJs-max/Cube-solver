import fs from "node:fs";
import * as C from "../src/cube.mjs";
import { normalizeAlg } from "./mcc.mjs";
const TOKEN=/^[URFDLBMESxyzurfdlbw](2'|'2|2|')?$/;
const clean=(t)=>String(t).replace(/=[^\s]*/g," ").replace(/[(（][^)）]*[)）]/g," ").replace(/\s+/g," ").trim();
function valid(alg){try{const pre=C.applyAlg(C.solvedState(),C.invertAlg(alg));const a=C.applyAlg(C.cloneState(pre),alg);
 for(let i=4;i<8;i++) if(a.cpos[i]!==i||a.crot[i]!==0) return false;
 for(let i=4;i<12;i++) if(a.epos[i]!==i||a.erot[i]!==0) return false;
 for(let i=0;i<4;i++) if(C.edgeOri(a,i)!==0) return false; return true;}catch{return false;}}
for (const slot of ["fr","fl"]) {
  const list=JSON.parse(fs.readFileSync(`data/zbls-unmatched-${slot}.json`,"utf8"));
  const ok=[], junk=[];
  for (const u of list) {
    const c=normalizeAlg(clean(u.cell));
    const toks=(c||"").split(" ").filter(Boolean);
    if (!c||toks.length<2||!toks.every(t=>TOKEN.test(t))) { junk.push(u.cell); continue; }
    (valid(c)?ok:junk).push(c);
  }
  console.log(`[${slot}] unmatched ${list.length} -> valid ZBLS alg ${ok.length}, junk/not-ZBLS ${junk.length}`);
  if (junk.length) console.log("  junk:", junk.slice(0,6).join(" | ").slice(0,300));
  if (ok.length) console.log("  valid:", ok.slice(0,6).join(" | ").slice(0,300));
}
