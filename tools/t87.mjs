import fs from "node:fs";
const rows=JSON.parse(fs.readFileSync("data/f2l-rows.json","utf8"));
const pages=Array.isArray(rows)?rows:(rows.pages||[]);
const short=[];
for (const pg of pages) for (const c of (pg.cells||[])) {
  const t=String(c.text||"").trim();
  if (t.length<=3) short.push({page:pg.page,row:c.row,col:c.col,text:JSON.stringify(t)});
}
console.log("short cells:", short.length);
console.log(JSON.stringify(short.slice(0,12)));
