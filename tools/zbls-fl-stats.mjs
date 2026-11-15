// Score the ZBLS-FL set parsed out of the docx.
import fs from 'node:fs';
import { algSpeed, normalizeAlg, htm } from './mcc.mjs';

const raw = JSON.parse(fs.readFileSync('data/zbls-fl.json', 'utf8'));
const cases = [];
let bad = 0;
for (const [name, algs] of Object.entries(raw.cases)) {
  const scored = [];
  for (const a of algs) {
    const alg = normalizeAlg(a);
    const h = htm(alg);
    let v;
    try { v = algSpeed(alg); } catch { v = NaN; }
    if (!Number.isFinite(v)) { bad++; continue; }
    scored.push({ alg, htm: h, mcc: +v.toFixed(2) });
  }
  scored.sort((x, y) => x.mcc - y.mcc);
  cases.push({ name, algs: scored });
}
const all = cases.flatMap((c) => c.algs);
const best = cases.map((c) => c.algs[0]);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
console.log('ZBLS-FL groups:', cases.length, 'algs:', all.length, 'unscored:', bad);
console.log('ALL   : avg HTM', mean(all.map((a) => a.htm)).toFixed(2), '| avg MCC', mean(all.map((a) => a.mcc)).toFixed(2));
console.log('BEST  : avg HTM', mean(best.map((a) => a.htm)).toFixed(2), '| avg MCC', mean(best.map((a) => a.mcc)).toFixed(2));
for (const c of cases) console.log('  ', c.name.padEnd(10), 'n=' + String(c.algs.length).padStart(2), 'best', c.algs[0].alg, `(${c.algs[0].htm}/${c.algs[0].mcc})`);
