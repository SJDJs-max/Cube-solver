import fs from "node:fs";
const d=JSON.parse(fs.readFileSync("data/f2l.json","utf8"));
const e=JSON.parse(fs.readFileSync("data/f2l-empty-slot.json","utf8"));
console.log("f2l.json:", d.total, "formulas | bySlot", JSON.stringify(d.bySlot));
console.log("f2l-empty-slot.json:", e.total);
const s=d.formulas.find(x=>x.isEmptySlotAlg);
console.log("sample normal:", JSON.stringify(d.formulas.find(x=>!x.isEmptySlotAlg)));
console.log("sample empty :", JSON.stringify({slot:s.slot,alg:s.alg,emptySlots:s.emptySlots,notes:s.notes,affected:s.affectedSlots}));
