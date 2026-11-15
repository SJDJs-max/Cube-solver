import * as C from '../src/cube.mjs';
import { inspectPreSolve } from '../src/presearch.mjs';
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const alg = "R B U B2 R2 U' F U'";
const WHITE = [C.EDGE.UR, C.EDGE.UF, C.EDGE.UL, C.EDGE.UB];
const U_POS = [C.EDGE.UR, C.EDGE.UF, C.EDGE.UL, C.EDGE.UB];
const D_POS = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
for (const inspection of ['', 'x2', "x2'"]) {
  const st = C.applyAlg(C.solvedState(), [scramble, inspection, alg].filter(Boolean).join(' '));
  const whitePos = WHITE.map(p => ({ piece: p, pos: st.epos[p] }));
  const onU = WHITE.every(p => U_POS.includes(st.epos[p]));
  const onD = WHITE.every(p => D_POS.includes(st.epos[p]));
  const crossU = U_POS.every(e => st.epos[e] === e && st.erot[e] === 0);
  const crossD = D_POS.every(e => st.epos[e] === e && st.erot[e] === 0);
  console.log('inspection', JSON.stringify(inspection), 'white edges on U positions', onU, 'on D positions', onD, 'crossU', crossU, 'crossD', crossD);
  console.log(whitePos);
  try { console.log('inspect', inspectPreSolve(scramble, inspection, alg, 'U')); } catch(e) { console.log('err', e.message); }
}
