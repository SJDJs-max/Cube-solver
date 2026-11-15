import fs from "node:fs";
const rows=JSON.parse(fs.readFileSync("data/f2l-rows.json","utf8"));
const pages=Array.isArray(rows)?rows:(rows.pages||[]);
const byCol={}; let emptyByCol={};
for (const pg of pages) for (const c of (pg.cells||[])) {
  byCol[c.col]=(byCol[c.col]||0)+1;
  if (!String(c.text||"").trim()) emptyByCol[c.col]=(emptyByCol[c.col]||0)+1;
}
console.log("cells by col:", JSON.stringify(byCol));
console.log("empty by col:", JSON.stringify(emptyByCol));
const p1=pages[0].cells.slice(0,6).map(c=>`c${c.col}:${JSON.stringify(String(c.text||"").slice(0,24))}`);
console.log("page1 first cells:", p1.join(" | "));
