import fs from "node:fs";
const recs = fs.readFileSync("data/reconz/zb.jsonl","utf8").trim().split("\n").map(JSON.parse);
const n = recs.length;
const withScr = recs.filter(r=>r.scramble).length;
const withZBLS = recs.filter(r=>r.steps.some(s=>/zbls|last slot|4th pair/i.test(s.label))).length;
const withZBLL = recs.filter(r=>r.steps.some(s=>/zbll/i.test(s.label))).length;
const mv = recs.map(r=>Number(r.movecount)).filter(x=>x>0).sort((a,b)=>a-b);
const q=(p)=>mv[Math.min(mv.length-1,Math.floor(p*mv.length))];
const dates = recs.map(r=>r.date).filter(Boolean).sort();
const stepsHist = {};
for (const r of recs) stepsHist[r.steps.length] = (stepsHist[r.steps.length]||0)+1;
const labelCount = {};
for (const r of recs) for (const s of r.steps) {
  const L = (s.label||"").toLowerCase();
  const k = /inspection/.test(L) ? "inspection" : /zbls|last slot|4th pair/.test(L) ? "ZBLS" : /zbll/.test(L) ? "ZBLL" : /pll/.test(L) ? "PLL" : /cross|xc/.test(L) ? "cross/xcross" : /pair/.test(L) ? "F2L pair" : /other/;
  labelCount[k] = (labelCount[k]||0)+1;
}
console.log("records", n, "| with scramble", withScr, "| with ZBLS label", withZBLS, "| with ZBLL label", withZBLL);
console.log("movecount: min", mv[0], "p25", q(.25), "median", q(.5), "p75", q(.75), "max", mv[mv.length-1], "avg", (mv.reduce((a,b)=>a+b,0)/mv.length).toFixed(1));
console.log("date range", dates[0], "->", dates[dates.length-1]);
console.log("steps per solve", JSON.stringify(stepsHist));
console.log("labels", JSON.stringify(labelCount));
