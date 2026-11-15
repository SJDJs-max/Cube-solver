import fs from "node:fs";
for (const slot of ["fr","fl"]) {
  const p = `data/zbls-${slot}-merged.json`;
  const d = JSON.parse(fs.readFileSync(p,"utf8"));
  for (const c of d.cases) {
    c.algs = c.algs.map((a) => {
      const out = { auf: a.aufSheet || "", alg: a.core || a.alg, htm: a.htm, mcc: a.mcc, rot: a.rot, source: a.source };
      return out;
    });
  }
  fs.writeFileSync(p, JSON.stringify(d, null, 1));
  const s = d.cases[0];
  console.log(`[${slot}] cases ${d.cases.length}`);
  console.log("  sample case key:", s.key);
  for (const a of s.algs.slice(0,3)) console.log(`   auf=${JSON.stringify(a.auf).padEnd(5)} alg=${a.alg.padEnd(30)} htm ${a.htm} mcc ${a.mcc}`);
}
