import fs from "node:fs";
const d=JSON.parse(fs.readFileSync("data/f2l.json","utf8"));
const byPage={};
for (const c of d.cases) byPage[c.pageNo]=(byPage[c.pageNo]||0)+1;
const bad=Object.entries(byPage).filter(([k,v])=>v!==16);
console.log("pages:", Object.keys(byPage).length, "| non-16 pages:", JSON.stringify(bad));
if (bad.length) {
  const p=Number(bad[0][0]);
  const cs=d.cases.filter(c=>c.pageNo===p).map(c=>`r${c.row}c${c.col}(${c.algs.length}alg)`);
  console.log("page", p, cs.join(" "));
}
