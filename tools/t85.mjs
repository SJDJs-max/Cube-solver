import fs from "node:fs";
const raw=JSON.parse(fs.readFileSync("data/f2l-algs.json","utf8"));
const c={}; for (const r of raw) c[r.unsolved]=(c[r.unsolved]||0)+1;
const top=Object.entries(c).sort((a,b)=>b[1]-a[1]).slice(0,10);
console.log(JSON.stringify(top));
const withNotes=raw.filter(r=>r.notes).slice(0,5).map(r=>({alg:r.alg,unsolved:r.unsolved,notes:r.notes}));
console.log(JSON.stringify(withNotes,null,1).slice(0,600));
