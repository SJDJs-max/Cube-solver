import * as C from '../src/cube.mjs';
import { correctCenterOrientation } from '../src/centers.mjs';
import { inspectPreSolve } from '../src/presearch.mjs';
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const inspection = "x' z'";
const alg = "U' r' R2 U' R2 D' R2 U R' U' D'";
console.log(inspectPreSolve(scramble, inspection, alg, 'U'));
const COLOR_ROT = { U: 'x2', D: '', F: "x'", B: 'x', R: 'z', L: "z'" };
const SLOTS = [
  { name: 'FR', c: C.CORNER.DFR, e: C.EDGE.FR }, { name: 'FL', c: C.CORNER.DLF, e: C.EDGE.FL },
  { name: 'BL', c: C.CORNER.DBL, e: C.EDGE.BL }, { name: 'BR', c: C.CORNER.DRB, e: C.EDGE.BR },
];
const CROSS = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
const path = [scramble, inspection, alg].filter(Boolean).join(' ');
const correction = correctCenterOrientation(path).slice(path.length).trim();
const st0 = C.applyAlg(C.solvedState(), [path, correction].filter(Boolean).join(' '));
console.log('correction:', correction);
for (const [color, rot] of Object.entries(COLOR_ROT)) {
  const st = C.reframe(st0, rot);
  const cross = CROSS.every(e => st.epos[e] === e && st.erot[e] === 0);
  const pairs = SLOTS.filter(s => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0).map(s => s.name);
  console.log(color, 'cross', cross, 'pairs', pairs.join(','));
}
