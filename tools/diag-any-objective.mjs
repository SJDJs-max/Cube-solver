// Compare "no restriction" with explicit Cross/XC/XXC under the UI's two
// objectives (wMcc=0 => HTM-first, wMcc=1 => MCC-first).
// Run: node tools/diag-any-objective.mjs
import fs from 'node:fs';
import * as S from '../src/solver.mjs';

const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
const tables = S.prepareTables(raw);
const pool = JSON.parse(fs.readFileSync('web/public/wca-cubing.json', 'utf8')).scrambles;
const cases = [
  { label: 'user', scramble: "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'" },
  { label: 'wca3', scramble: pool[3] },
];
const base = {
  target: 'full', mode: 'zb', maxRot: 4, maxHtm: 0, beam: 20, crossCand: 4,
  resultCount: 1, preMaxDepth: 12, directWide: true, preSearchNodes: 150000, extensions: [],
};
for (const c of cases) {
  console.log(`\n=== ${c.label}`);
  for (const wMcc of [0, 1]) {
    for (const xcross of [0, 1, 2, -1]) {
      const t0 = Date.now();
      const res = S.solveManyWithColor(c.scramble, tables, 'U', { ...base, xcross, wMcc })[0];
      const ms = Date.now() - t0;
      if (!res) { console.log(`w=${wMcc} x=${String(xcross).padStart(2)}: none (${ms}ms)`); continue; }
      console.log(`w=${wMcc} x=${String(xcross).padStart(2)}: htm=${String(res.htm).padStart(2)} mcc=${String(res.mcc).padStart(5)} score=${String(res.score).padStart(6)} first=${res.steps[0].stage} (${ms}ms)`);
    }
  }
}
