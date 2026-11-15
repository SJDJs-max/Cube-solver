import fs from "node:fs";
const d=JSON.parse(fs.readFileSync("data/f2l.json","utf8"));
const seen=new Map(); const dup=[];
for (const c of d.cases) { const k=`${c.pageNo}:${c.row}:${c.col}`; if (seen.has(k)) dup.push(k); else seen.set(k,c); }
console.log("duplicates:", dup.length, JSON.stringify(dup));
if (dup.length) {
  const keep=new Set(dup);
  const dropped=new Set();
  d.cases=d.cases.filter(c=>{ const k=`${c.pageNo}:${c.row}:${c.col}`; if (keep.has(k) && !dropped.has(k)) { dropped.add(k); return true; } return !keep.has(k); });
  d.totalCases=d.cases.length;
  d.bySlot=Object.fromEntries(["FR","FL","BL","BR"].map(s=>[s,d.cases.filter(c=>c.slot===s).length]));
  fs.writeFileSync("data/f2l.json", JSON.stringify(d,null,1));
}
console.log("totalCases", d.totalCases, "| bySlot", JSON.stringify(d.bySlot));
console.log("formulas", d.cases.reduce((a,c)=>a+c.algs.length,0), "| pairAlreadySolved", d.cases.filter(c=>c.pairAlreadySolved).length, "| empty-slot cases", d.cases.filter(c=>c.isEmptySlotAlg).length);
