import fs from 'node:fs';
import * as S from '../src/solver.mjs';
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
const tables = S.prepareTables(raw);
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const base = { target: 'full', mode: 'zb', maxRot: 4, maxHtm: 0, beam: 20, crossCand: 4, resultCount: 1, preMaxDepth: 12, directWide: true, preSearchNodes: 150000, extensions: [], wMcc: 1 };
for (const xcross of [0, 2]) {
  const res = S.solveManyWithColor(scramble, tables, 'U', { ...base, xcross })[0];
  console.log('x=', xcross, 'htm=', res.htm, 'mcc=', res.mcc, 'score=', res.score, 'humanPenalty=', S.humanPenalty(res.steps).toFixed(2), 'val=', ((1-1)*res.htm + 1*res.mcc).toFixed(2));
  console.log(' steps:', res.steps.map(s => `${s.stage}:${s.alg}`).join(' | '));
}
