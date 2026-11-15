// Regression against the five expert ZB solves the user provided (HTM in comments).
import fs from 'node:fs';
import * as S from '../src/solver.mjs';
import * as C from '../src/cube.mjs';
import { correctCenterOrientation } from '../src/centers.mjs';
import { verifySolution } from './verify-solution.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';

S.setMccFn((a) => algSpeed(normalizeAlg(a)));

const CASES = [
  { sc: "F' L U' D2 F2 R' F2 D' U L D B2 D' R' B' U L2 F", expert: 41, reported: 41, expertMcc: 62.8 },
  { sc: "F' R' D' F D' R2 U R2 F2 L' F L2 D B' D2 R F R2", expert: 40, reported: 40, expertMcc: 60.7 },
  { sc: "D R' L' B R' D' R' U2 F' L D' B U' L2 U L' D2 L2", expert: 47, reported: 47, expertMcc: 67 },
  { sc: "B2 D2 U2 F L' B D' U2 B D2 R F2 D B L' D' F' U2", expert: 40, reported: 40, expertMcc: 61.7 },
  { sc: "D' U2 L D L F' U' F' D2 U R D2 U' B F U L'", expert: 43, reported: 43, expertMcc: 55.4 },
];
const wMcc = Number(process.argv[2] || 0);

const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
S.buildCrossTable();

let ours = 0, theirs = 0, wins = 0;
const rows = [];
const colorSuccess = Object.fromEntries(['D', 'U', 'F', 'B', 'R', 'L'].map(c => [c, 0]));
for (const c of CASES) {
  let best = null;
  for (const color of ['D', 'U', 'F', 'B', 'R', 'L']) {
    const r = S.solveWithColor(c.sc, tables, color, { beam: 24, crossCand: 5, xcross: 1, compute: true, genPerState: 3, maxRot: 4, wMcc });
    if (r) {
      colorSuccess[color]++;
      verifySolution(c.sc, r, 1);
      const physical = [c.sc, r.inspection, ...r.steps.map(s => s.alg), C.invertAlg(r.inspection)].filter(Boolean).join(' ');
      if (!C.isSolved(C.applyAlg(C.solvedState(), physical))) throw new Error(`invalid solution for ${color}: ${physical}`);
      const state = C.reframe(C.applyAlg(C.solvedState(), c.sc), r.inspection);
      let path = '';
      let previousPairs = [];
      for (const step of r.steps) {
        C.applyAlg(state, step.alg);
        path = [path, step.alg].filter(Boolean).join(' ');
        const correction = correctCenterOrientation(path).slice(path.length).trim();
        const normalized = C.applyAlg(C.cloneState(state), correction);
        const cross = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB].every(e => normalized.epos[e] === e && normalized.erot[e] === 0);
        if (step.stage.endsWith('Cross') || step.stage === 'F2L' || step.stage === 'ZBLS') {
          if (!cross) throw new Error(`${color} ${step.stage}: cross is not solved`);
          const pairDone = s => normalized.cpos[s.c] === s.c && normalized.crot[s.c] === 0 && normalized.epos[s.e] === s.e && normalized.erot[s.e] === 0;
          if (!previousPairs.every(pairDone)) throw new Error(`${color} ${step.stage}: previously solved pair was disturbed`);
          previousPairs = S.SLOTS.filter(pairDone);
          if (step.stage === 'XCross' && !previousPairs.length) throw new Error(`${color}: XCross has no solved pair`);
        }
        if (step.stage === 'F2L') {
          const s = S.SLOTS.find(s => s.name === step.slot);
          if (!(normalized.cpos[s.c] === s.c && normalized.crot[s.c] === 0 && normalized.epos[s.e] === s.e && normalized.erot[s.e] === 0)) throw new Error(`${color} F2L ${step.slot}: pair is not solved`);
        }
        if (step.stage === 'ZBLS') {
          const pairsDone = S.SLOTS.every(s => normalized.cpos[s.c] === s.c && normalized.crot[s.c] === 0 && normalized.epos[s.e] === s.e && normalized.erot[s.e] === 0);
          if (!pairsDone || [0, 1, 2, 3].some(e => C.edgeOri(normalized, e))) throw new Error(`${color} ZBLS: F2L or edge orientation not solved`);
        }
      }
    }
    if (r && (!best || r.score < best.score)) { best = r; best.color = color; }
  }
  if (!best) { rows.push(`  ${c.expert}  ours=null  ✗`); continue; }
  ours += best.htm; theirs += c.expert;
  if (best.htm <= c.expert) wins++;
  const order = best.steps.filter((s) => s.stage === 'F2L').map((s) => s.slot).join('-');
  rows.push(`  expert ${String(c.expert).padStart(2)} (original ${c.reported}) MCC ${c.expertMcc} | ours ${String(best.htm).padStart(2)} MCC ${best.mcc} | ${best.color}底 rot${best.rot} | ${best.steps[0].stage} | ${order}`);
}
console.log(rows.join('\n'));
console.log(`\ntotal: expert ${theirs} vs ours ${ours}  (win/par: ${wins}/5)`);
console.log('solutions by bottom color:', JSON.stringify(colorSuccess));
