import fs from "node:fs";
const rows=JSON.parse(fs.readFileSync("data/f2l-rows.json","utf8"));
const pages=Array.isArray(rows)?rows:(rows.pages||[]);
let empties=[];
for (const pg of pages) {
  const cells=pg.cells||[];
  const byPos=new Map(cells.map(c=>[c.row+":"+c.col,c]));
  // formula columns are 1 and 3, rows 1..8
  for (let r=1;r<=8;r++) for (const col of [1,3]) {
    const c=byPos.get(r+":"+col);
    if (!c || !String(c.text||"").trim()) empties.push({page:pg.page,row:r,col});
  }
}
console.log("empty formula cells:", empties.length);
console.log(JSON.stringify(empties.slice(0,10)));
