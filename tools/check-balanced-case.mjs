import fs from 'node:fs';
import * as S from '../src/solver.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';
import { verifySolution } from './verify-solution.mjs';

S.setMccFn(a => algSpeed(normalizeAlg(a)));
const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const scramble = "B2 D2 U2 F L' B D' U2 B D2 R F2 D B L' D' F' U2";
for (const color of ['U', 'D', 'F', 'B', 'R', 'L']) {
  const result = S.solveWithColor(scramble, tables, color, { beam: 44, crossCand: 8, xcross: 1, compute: true, genPerState: 3, maxRot: 4, wMcc: 0.5 });
  if (result) {
    verifySolution(scramble, result, 1);
    console.log(`${color}: HTM ${result.htm}, MCC ${result.mcc}, score ${result.score}`);
  } else console.log(`${color}: no solution`);
}
