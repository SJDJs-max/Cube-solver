import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';

const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
const t0 = Date.now();
const tables = S.prepareTables(raw);
console.log('tables', Date.now() - t0, 'ms');
const t1 = Date.now();
S.buildCrossTable();
console.log('cross table', Date.now() - t1, 'ms');

const scrambles = process.argv[2] ? [process.argv[2]] : [
  "R U R' F2 D L2 B' U2 F' D2 R2 B2 U F2 D' L B",
  "F' L U' D2 F2 R' F2 D' U L D B2 D' R' B' U L2 F",
  "B2 D2 U2 F L' B D' U2 B D2 R F2 D B L' D' F' U2",
];
for (const sc of scrambles) {
  const t = Date.now();
  const res = S.solve(sc, tables);
  const dt = Date.now() - t;
  console.log('\nscramble:', sc);
  if (!res) { console.log('  NO SOLUTION', dt + 'ms'); continue; }
  for (const s of res.steps) console.log(`  ${s.stage.padEnd(5)} ${String(s.htm).padStart(2)}  ${s.alg}`);
  console.log(`  total ${res.htm} moves, ${dt} ms`);
}
