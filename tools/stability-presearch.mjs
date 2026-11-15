// Stability check for the new pre-solve engine on the 5-case WCA sample.
// Run: node tools/stability-presearch.mjs
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { searchPreSolveCombo } from '../src/presearch-ida.mjs';
import { inspectPreSolve } from '../src/presearch.mjs';

const pool = JSON.parse(fs.readFileSync('web/public/wca-cubing.json', 'utf8')).scrambles;
const indices = [3, 21, 51, 57, 98];
const ALL = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]));
const COMBOS = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];
function toPhysical(tokens) {
  return tokens.map(t => {
    const key = C.stateKey(C.reframe(C.applyAlg(C.solvedState(), t), 'x2'));
    return [...C.MOVES.keys()].find(x => C.stateKey(C.applyAlg(C.solvedState(), x)) === key);
  }).join(' ');
}
const rows = [];
for (const index of indices) {
  const scramble = pool[index];
  const root = C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2');
  let best = null, bestCombo = null, totalNodes = 0, totalMs = 0, proved = false;
  for (const slots of COMBOS) {
    const t0 = Date.now();
    const { results, diagnostics } = searchPreSolveCombo(root, {
      k: 2, slots, moves: ALL, maxDepth: 12, maxRot: 4,
      objective: 'htm', mode: 'htm', maxResults: 200, maxCandidates: 400,
      deadlineMs: +(process.env.DEADLINE || 900), collect: true, stopAtFirstDepth: true,
    });
    totalNodes += diagnostics.nodes; totalMs += diagnostics.ms;
    for (const c of results) {
      if (!best || c.htm < best.htm) { best = c; bestCombo = slots; proved = diagnostics.provedOptimal; }
    }
    void t0;
  }
  if (!best) { rows.push({ index, scramble, htm: null, ok: false }); continue; }
  const physical = toPhysical(best.moves);
  const check = inspectPreSolve(scramble, '', physical, 'U');
  rows.push({
    index, scramble, htm: best.htm, combo: bestCombo,
    physical, cross: check.cross, pairs: check.pairs,
    proved, nodes: totalNodes, ms: totalMs,
    ok: check.cross && check.pairs.length >= 2,
  });
}
for (const r of rows) console.log(JSON.stringify(r));
const failed = rows.filter(r => !r.ok);
console.log(`\n${rows.length - failed.length}/${rows.length} valid; HTM: ${rows.map(r => r.htm ?? '-').join(', ')}`);
if (failed.length) process.exitCode = 1;

