import fs from 'node:fs';
import * as S from '../src/solver.mjs';
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
const tables = S.prepareTables(raw);
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const base = { target: 'full', mode: 'zb', maxRot: 4, maxHtm: 0, beam: 20, crossCand: 4, resultCount: 1, preMaxDepth: 12, directWide: true, preSearchNodes: 150000, extensions: [] };
for (const [objective, wMcc] of [['htm', 0], ['mcc', 1]]) {
  for (const xcross of [0, 2, -1]) {
    const t0 = Date.now();
    const r = S.solveManyWithColor(scramble, tables, 'U', { ...base, xcross, objective, wMcc })[0];
    console.log(objective, 'x=', xcross, 'ms=', Date.now() - t0, 'htm=', r?.htm, 'mcc=', r?.mcc, 'score=', r?.score, 'penalty=', r?.penalty, 'first=', r?.steps[0]?.stage);
  }
}
