// Move a leading U / U' / U2 into the `auf` field for Masahiro formulas.
// Nothing else is touched (alg body, htm, mcc, ordering, case keys).
import fs from 'node:fs';

for (const slot of ['fr', 'fl']) {
  const p = `data/zbls-${slot}-merged.json`;
  const d = JSON.parse(fs.readFileSync(p, 'utf8'));
  let moved = 0;
  const samples = [];
  for (const c of d.data) {
    for (const a of c.algs) {
      if (a.source !== 'masahiro') continue;
      const m = /^(U2|U'|U)\s+(.*)$/.exec(a.alg);
      if (!m) continue;
      const [, auf, rest] = m;
      if (!rest) continue;
      if (samples.length < 5) samples.push(`${a.auf ? a.auf + ' ' : ''}${a.alg}  ->  auf="${(a.auf ? a.auf + ' ' : '') + auf}" alg="${rest}"`);
      a.auf = (a.auf ? a.auf + ' ' : '') + auf;
      a.alg = rest;
      moved++;
    }
  }
  fs.writeFileSync(p, JSON.stringify(d, null, 1));
  const bad = d.data.flatMap((c) => c.algs).filter((a) => a.source === 'masahiro' && /^(U2|U'|U)\s/.test(a.alg)).length;
  console.log(`[${slot}] moved ${moved} leading AUF(s) | remaining masahiro algs starting with U: ${bad}`);
  for (const s of samples) console.log('   ', s);
}
