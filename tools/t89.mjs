import fs from "node:fs";
const rows=JSON.parse(fs.readFileSync("data/f2l-rows.json","utf8"));
const pages=Array.isArray(rows)?rows:(rows.pages||[]);
const order=["FR","FL","BL","BR"];
const MOVE=/^[URFDLBMESxyzurfdlbw](2'|'2|2|')?$/;
const bySlot={}; const samples={};
for (const pg of pages) for (const c of (pg.cells||[])) {
  const slot=order[(Number(c.row)-1)%4];
  for (const line of String(c.text||"").split(/\r?\n/)) {
    const t=line.trim(); if(!t) continue;
    let s=t.replace(/[(（][^)）]*[)）]/g," ").replace(/^\[\s*[^\]]+\s*\]\s*/,"").replace(/=[^\s]+/g," ").trim();
    const toks=s.split(" ").filter(Boolean);
    const ok=toks.length>=2 && toks.every(x=>MOVE.test(x));
    if(!ok){ bySlot[slot]=(bySlot[slot]||0)+1; if(!samples[slot]) samples[slot]=[]; if(samples[slot].length<3) samples[slot].push(t.slice(0,60)); }
  }
}
console.log("rejected by slot:", JSON.stringify(bySlot));
console.log("samples:", JSON.stringify(samples,null,1).slice(0,700));
