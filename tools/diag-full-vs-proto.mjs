import fs from 'node:fs';
import * as S from '../src/solver.mjs';
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
const tables = S.prepareTables(raw);
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const opts = { target: 'full', maxRot: 4, beam: 8, crossCand: 4, resultCount: 1, wMcc: 0.5, preMaxDepth: 12, directWide: true, preSearchNodes: 1200000 };
for (const xcross of [1, 2]) {
  const t0 = Date.now();
  const res = S.solveManyWithColor(scramble, tables, 'U', { ...opts, xcross });
  console.log('xcross', xcross, 'ms', Date.now() - t0, 'results', res.length);
  if (res[0]) console.log(JSON.stringify(res[0].steps.map(s => ({ stage: s.stage, alg: s.alg })), null, 1), 'htm', res[0].htm, 'mcc', res[0].mcc);
}
