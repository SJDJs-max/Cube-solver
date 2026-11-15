// Is the unrestricted mode starved by the global rotation-exchange variant cap?
// Run: node tools/diag-any-variants.mjs
import fs from 'node:fs';
import * as S from '../src/solver.mjs';

const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
const tables = S.prepareTables(raw);
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const ALL = new Set(['U', 'R', 'F', 'D', 'L', 'B', 'r', 'l', 'u', 'd', 'f', 'b', 'M', 'E', 'S']);
const base = {
  target: 'full', mode: 'zb', maxRot: 4, maxHtm: 0, beam: 20, crossCand: 4,
  resultCount: 1, preMaxDepth: 12, directWide: true, preSearchNodes: 150000,
  extensions: [], wMcc: 1,
};
for (const [label, faces] of [['faces=null', null], ['faces=all', ALL]]) {
  for (const xcross of [2, -1]) {
    const t0 = Date.now();
    const res = S.solveManyWithColor(scramble, tables, 'U', { ...base, xcross, faces })[0];
    console.log(`${label} x=${String(xcross).padStart(2)}: htm=${res.htm} mcc=${res.mcc} score=${res.score} first=${res.steps[0].stage} (${Date.now() - t0}ms)`);
  }
}
