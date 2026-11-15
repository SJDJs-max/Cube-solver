// Match the user's manually-cleaned lists.  Rules given by the user:
//   FR slot: a y  rotation turns the case into an FL-slot case
//   FL slot: a y' rotation turns the case into a BR-slot case (no BR data yet)
// Lines the user marked 无效 are dropped.
import fs from 'node:fs';
import * as C from '../src/cube.mjs';

const TOP_N = [0, 1, 0];
const topUp = (st, p) => { const m = C.ROT24[st.erot[p]]; return m[1][0] * TOP_N[0] + m[1][1] * TOP_N[1] + m[1][2] * TOP_N[2] === 1; };
const SLOT = { FR: { c: C.CORNER.DFR, e: C.EDGE.FR }, FL: { c: C.CORNER.DLF, e: C.EDGE.FL } };
function keyOf(st, slot) {
  const s = SLOT[slot];
  let k = `${st.cpos[s.c]}:${st.crot[s.c]}|${st.epos[s.e]}:${st.erot[s.e]}`;
  const parts = [];
  for (let i = 0; i < 4; i++) parts.push(`${st.epos[i]}:${topUp(st, i) ? 1 : 0}`);
  parts.sort();
  return k + '|' + parts.join(',');
}
const FR = [
  "y R' F' R U2 M' U' M", "y' S' R' U' R S", "y' R' U2 R U' R' U' R U' R' U R",
  "R' D' R U' R' r U r' D R2 U R'", "U' R U R' U S R U R' U' S'", "U f R' F' R S' U2 R U' R'",
  "d' F R U R' F'", "y' R' U R U2 R' U' R", "r U' r' U2 r U r'", "F' L' U2 L F",
  "r U' R' U2 R U r'", "R f R2 f' R'", "R' F R F' R U' R' U R U' R'", "y' R' U2 R U R' U' R",
  "R U R2 D' r U' r' D R", "y L' U L2 F' L' F", "R U R' U' R' D' r U r' D R2 U R'",
  "y' R' U' R U R' U' R", "F U' F' U2 R U' R'", "U' R U' R2 r U' M U2 r U' r'",
  "U' R S R' U R U' S' R2 F R F'", "U2 R f U R U' R2 f' R'", "r U R' U2 R U' R' U' R U2 r'",
  "R' U' R F' R' U R F", "U2 S R S' R' U' R S R' S'", "U2 F' U2 L' U2 L U2 F",
  "U' R' F R F' R U' R' U R U' R' U2 R U' R'", "U' R' F R F' R' U2 R2 U R2 U R",
  "U' R S R' U R U' R' U R U' S' R'", "U2 R S R' U R U' R' U R U' S' R'",
  "U F' U2 L U L' U' L' U2 L F",
];
const FL = [
  "U r' F r F R U R' U2 F'", "F U2 R U' R' F' r' F' r", "R2 D' R U' R' D F R U F' R",
  "U F U R' F R F' R' F R F2", "U' R U R2 U' R' F R U R F'", "L' U' L U r' U' F' U F' r",
  "F R U2 R' U2 R U2 R' F'", "F U R U R' U' R U' R' U' F'", "F U' R U' B U' B U R' U' F'",
  "F U' R U' R' U2 R U R' U F'", "U r' F2 r U' F R U R' U2 F'", "U R B U2 B' R' U F'",
  "U' R' F' r U' r F2 R U' r' F' r", "U' r' F r U' R' F R U R' F' R",
  "r' F' r U' F U R U R' U2 F'", "U l' U' L U M", "F' r U r2 F' r U2' r' F r",
  "U' l' U' L U L' U L U' L' U' l", "U' F U' R U R' U2 R U' R' F'",
  "U' F U R U' R' U2 R U2 R' F'", "U F R2 U2 R' U' R U' R2 F'", "F R U R' U2 F' r' F' r",
  "r' F' r U' F R U R' U F'", "U2 r U' r' F U r U' r' F", "U F U' R U2 R' F' r' F2 r",
  "U' F U R U R' U R U' R' U F'", "U' F R U2 R' U2 R U R' U' F'",
  "U2 r' F2 r U R' F R U R' F' R", "L' U L F' L F L2 U' L",
  "U' r' F r U' R' F r U r' F' R", "r' F' U' F2 U r", "U' r' F r F U R R' U' R' U F'",
  "r' F r F U R U' R' U'", "U' F R U R' U R U R' F' r' F r",
  "U r' F' R r' U r U' R' F r", "U' f U2 R U' R' U2 f'", "U2 F r U' R' U2 R U r' F'",
  "U2 R' F R r' F r U R' F R", "U' R' F' R U' r' U' M' U' R",
  "R' F2 r U r' F R r' F r U' r' F r", "L' U2 L l' U L U L' U' l",
  "U F U2 R U' R' U R U2 R' F'", "U2 F U2 R U' R' U R U' R' U' F'",
  "F U r U R' U R U2 r' U F'", "U2 r' F r U' F U2 R U' R' U F'",
  "U2 F U' R U R' U2 F' U r' F' r", "r' F2 r R' F R U' M' U2 r' F' R",
  "F U R U R' F' U' F U R U2 F'", "r' F' U' R' F R F' R' F R U r",
];

const base = {};
for (const slot of ['FR', 'FL']) {
  const d = JSON.parse(fs.readFileSync(`data/zbls-${slot.toLowerCase()}-merged.json`, 'utf8'));
  base[slot] = new Map(d.data.map((c) => [c.key, c]));
}
function tryMatch(alg, slot) {
  let pre;
  try { pre = C.applyAlg(C.solvedState(), C.invertAlg(alg)); } catch { return null; }
  const idx = base[slot];
  if (!idx) return null;
  for (let k = 0; k < 4; k++) {
    const p = C.cloneState(pre);
    for (let j = 0; j < k; j++) C.applyMove(p, C.MOVES.get('U'));
    const hit = idx.get(keyOf(p, slot));
    if (hit) return { slot, auf: k, key: hit.key };
  }
  return null;
}
let a = 0, b = 0, c = 0, d = 0;
const rest = [];
const stripY = (alg) => { const m = /^(y2|y'|y)\s+/.exec(alg); return m ? { pre: m[1], core: alg.slice(m[0].length) } : null; };
const br = [];
for (const alg of FR) {
  if (tryMatch(alg, 'FR')) { a++; continue; }
  const sy = stripY(alg);
  // a leading y in an FR alg means the rest of it is an FL-slot alg
  if (sy && tryMatch(sy.core, 'FL')) { b++; continue; }
  if (!sy && tryMatch('y ' + alg, 'FL')) { b++; continue; }
  rest.push(['FR', alg]);
}
for (const alg of FL) {
  const m = tryMatch(alg, 'FL');
  if (m) { c++; continue; }
  const d2 = tryMatch("y' " + alg, 'FL');          // (no BR table yet)
  if (d2) { d++; continue; }
  rest.push(['FL', alg]);
}
console.log(`FR list: ${FR.length} -> FR ${a}, via y->FL ${b}, left ${FR.length - a - b}`);
console.log(`FL list: ${FL.length} -> FL ${c}, left ${FL.length - c}`);
console.log('FL->BR (deferred):', br.length);
fs.writeFileSync('data/zbls-br-deferred.json', JSON.stringify(br, null, 1));
console.log('still unmatched:', rest.length);
for (const [s, x] of rest) console.log('  ', s, x);
