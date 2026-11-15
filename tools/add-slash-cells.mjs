import fs from "node:fs";
const p="data/f2l.json";
const d=JSON.parse(fs.readFileSync(p,"utf8"));
const SLOTS={FR:{c:"DFR",e:"FR"},FL:{c:"DLF",e:"FL"},BL:{c:"DBL",e:"BL"},BR:{c:"DRB",e:"BR"}};
const order=["FR","FL","BL","BR"];
const cells=[[19,1,1],[19,4,3],[19,6,1],[19,7,3]];
for (const [pageNo,row,col] of cells) {
  const slot=order[(row-1)%4];
  d.formulas.push({
    id: d.formulas.length, page:"E Edge & D Corner - Part 1-1", pageNo, row, col, slot,
    targetPair: SLOTS[slot], preAuf:"", alg:"", full:"", htm:0,
    affectedSlots:[], emptySlots:[], isEmptySlotAlg:false, containsPair:true, blue:false,
    pairAlreadySolved:true,
  });
}
d.total=d.formulas.length;
d.bySlot=Object.fromEntries(order.map(s=>[s,d.formulas.filter(f=>f.slot===s).length]));
d.pairAlreadySolved=4;
fs.writeFileSync(p, JSON.stringify(d,null,1));
console.log("total", d.total, "| bySlot", JSON.stringify(d.bySlot));
console.log("pairAlreadySolved:", d.formulas.filter(f=>f.pairAlreadySolved).map(f=>`${f.slot}@p${f.pageNo}r${f.row}`).join(", "));
