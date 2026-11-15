import fs from "node:fs";
const rows=JSON.parse(fs.readFileSync("data/f2l-rows.json","utf8"));
const pages=Array.isArray(rows)?rows:(rows.pages||[]);
const ORDER=["FR","FL","BL","BR"];
const SLOTS={FR:{c:"DFR",e:"FR"},FL:{c:"DLF",e:"FL"},BL:{c:"DBL",e:"BL"},BR:{c:"DRB",e:"BR"}};
const d=JSON.parse(fs.readFileSync("data/f2l.json","utf8"));
const have=new Set(d.cases.map(c=>`${c.pageNo}:${c.row}:${c.col}`));
const missing=[];
for (const pg of pages) {
  const cells=pg.cells||[];
  const byPos=new Map(cells.map(c=>[`${c.row}:${c.col}`,c]));
  for (let r=1;r<=8;r++) for (const col of [1,3]) {
    const k=`${pg.page}:${r}:${col}`;
    if (!have.has(k)) missing.push({pageNo:pg.page,title:pg.title||"",row:r,col,hasCell:byPos.has(`${r}:${col}`)});
  }
}
console.log("missing cells:", missing.length, JSON.stringify(missing.slice(0,6)));
for (const m of missing) {
  const slot=ORDER[(m.row-1)%4];
  d.cases.push({id:d.cases.length,page:m.title,pageNo:m.pageNo,row:m.row,col:m.col,slot,
    targetPair:SLOTS[slot],emptySlots:[],isEmptySlotAlg:false,pairAlreadySolved:true,algs:[]});
}
d.totalCases=d.cases.length;
d.bySlot=Object.fromEntries(ORDER.map(s=>[s,d.cases.filter(c=>c.slot===s).length]));
fs.writeFileSync("data/f2l.json", JSON.stringify(d,null,1));
console.log("totalCases", d.totalCases, "| bySlot", JSON.stringify(d.bySlot), "| pairAlreadySolved", d.cases.filter(c=>c.pairAlreadySolved).length);
