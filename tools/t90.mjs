import fs from "node:fs";
const rows=JSON.parse(fs.readFileSync("data/f2l-rows.json","utf8"));
const pages=Array.isArray(rows)?rows:(rows.pages||[]);
const order=["FR","FL","BL","BR"];
const MOVE=/^[URFDLBMESxyzurfdlbw](2'|'2|2|')?$/;
const rej={}, samp={};
for (const pg of pages) for (const c of (pg.cells||[])) {
  const slot=order[(Number(c.row)-1)%4];
  for (const line of String(c.text||"").split(/\r?\n/)) {
    const t=line.trim(); if(!t) continue;
    let s=t.replace(/[(（][^)）]*[)）]/g," ").replace(/^\[\s*[^\]]+\s*\]\s*/,"").replace(/=[^\s]+/g," ").trim();
    const toks=s.split(" ").filter(Boolean);
    const bad=toks.filter(x=>!MOVE.test(x));
    if(bad.length){ rej[slot]=(rej[slot]||0)+1; samp[slot]??=[]; if(samp[slot].length<4) samp[slot].push(t.slice(0,50)); }
  }
}
for (const s of order) console.log(s, "rejected", rej[s]||0, "|", (samp[s]||[]).join(" || "));
