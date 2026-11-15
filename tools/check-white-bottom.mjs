import * as C from '../src/cube.mjs';
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const WHITE = [C.EDGE.UR, C.EDGE.UF, C.EDGE.UL, C.EDGE.UB];
const D_POS = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
const cases = [
  ['P+x2', "R B U B2 R2 U' F U' x2"],
  ['x2+A', "x2 R F D F2 R2 D' B D'"],
  ['x2+P', "x2 R B U B2 R2 U' F U'"],
];
for (const [label, alg] of cases) {
  const st = C.applyAlg(C.solvedState(), scramble + ' ' + alg);
  console.log('\n', label, alg);
  for (const e of WHITE) console.log(' white edge', e, 'pos', st.epos[e], 'rot', st.erot[e]);
  const crossD = D_POS.every(e => st.epos[e] === e && st.erot[e] === 0);
  console.log(' crossD', crossD, 'white edges all on D positions', WHITE.every(e => D_POS.includes(st.epos[e])));
}
