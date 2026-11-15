import fs from "node:fs";
const p="data/f2l.json";
const d=JSON.parse(fs.readFileSync(p,"utf8"));
const before=d.cases.length;
d.cases=d.cases.filter(c=>c.col===1||c.col===3);   // col 2 is a separator column
d.cases.forEach((c,i)=>c.id=i);
d.totalCases=d.cases.length;
d.bySlot=Object.fromEntries(["FR","FL","BL","BR"].map(s=>[s,d.cases.filter(c=>c.slot===s).length]));
fs.writeFileSync(p, JSON.stringify(d,null,1));
const e=d.cases.filter(c=>c.isEmptySlotAlg);
fs.writeFileSync("data/f2l-empty-slot.json", JSON.stringify({source:d.source,description:"cases whose formulas require another slot to be empty",total:e.length,cases:e},null,1));
console.log(`removed ${before-d.cases.length} stray cell(s)`);
console.log("totalCases", d.totalCases, "| bySlot", JSON.stringify(d.bySlot));
console.log("formulas", d.cases.reduce((a,c)=>a+c.algs.length,0), "| empty-slot cases", e.length, "| pairAlreadySolved", d.cases.filter(c=>c.pairAlreadySolved).length);
