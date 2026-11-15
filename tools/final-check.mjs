import fs from "node:fs";
for (const slot of ["fr","fl"]) {
  const d=JSON.parse(fs.readFileSync(`data/zbls-${slot}-merged.json`,"utf8"));
  const algs=d.data.flatMap(c=>c.algs);
  const dup=algs.length-new Set(algs.map(a=>a.auf+"|"+a.alg)).size;
  const missing=algs.filter(a=>!a.alg||a.htm==null||a.mcc==null).length;
  const dist={}; for(const c of d.data) dist[c.algs.length]=(dist[c.algs.length]||0)+1;
  const casesWith1=dist[1]||0;
  console.log(`[${slot.toUpperCase()}] cases ${d.data.length} | algs ${algs.length} | dup ${dup} | incomplete ${missing} | single-alg cases ${casesWith1}`);
  const yc=algs.filter(a=>/y/.test(a.auf||"")).length;
  console.log(`   with rotation in auf: ${yc} | sources: ${JSON.stringify(algs.reduce((m,a)=>(m[a.source]=(m[a.source]||0)+1,m),{}))}`);
}
