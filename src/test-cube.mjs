import * as C from './cube.mjs';

let fails = 0;
function eq(name, a, b) {
  const ok = a === b;
  if (!ok) { console.log('FAIL', name, a, '!=', b); fails++; }
  return ok;
}
const S = () => C.solvedState();
const run = (alg) => C.applyAlg(S(), alg);

// 1. face turns ^4
for (const f of ['U', 'R', 'F', 'D', 'L', 'B']) {
  let st = S();
  for (let i = 0; i < 4; i++) st = C.applyAlg(st, f);
  eq(f + '^4', C.isSolved(st), true);
}
// 2. inverse round trip
for (const alg of ["R U R' U'", "F R U' R' U' R U R' F'", "r U' r' U r U r'", "x y' z2 M E S", "R' D' r U r' D R2 U' R'"]) {
  const st = C.applyAlg(C.applyAlg(S(), alg), C.invertAlg(alg));
  eq('roundtrip ' + alg, C.isSolved(st), true);
}
// 3. order of well-known algs
eq('sexy^6', (() => { let st = S(); for (let i = 0; i < 6; i++) st = C.applyAlg(st, "R U R' U'"); return C.isSolved(st); })(), true);
eq('sune^6', (() => { let st = S(); for (let i = 0; i < 6; i++) st = C.applyAlg(st, "R U R' U R U2 R'"); return C.isSolved(st); })(), true);
eq('x^4', (() => { let st = S(); for (let i = 0; i < 4; i++) st = C.applyAlg(st, 'x'); return C.isSolved(st); })(), true);
eq('M^4', (() => { let st = S(); for (let i = 0; i < 4; i++) st = C.applyAlg(st, 'M'); return C.isSolved(st); })(), true);

// 4. structural identities
const same = (a, b) => {
  const x = C.applyAlg(S(), a), y = C.applyAlg(S(), b);
  return C.stateKey(x) === C.stateKey(y);
};
eq('r = R M\'', same('r', "R M'"), true);
eq('x = r L\'', same('x', "r L'"), true);
eq('y = u D\'', same('y', "u D'"), true);
eq('z = f B\'', same('z', "f B'"), true);
eq('l = L M', same('l', 'L M'), true);
eq('u = U E\'', same('u', "U E'"), true);
eq('S = F\' z B', same('S', "F' z B"), true);

// 5. T perm keeps F2L (D layer corners/edges untouched)
{
  const st = C.applyAlg(S(), "R U R' U' R' F R2 U' R' U' R U R' F'");
  let ok = true;
  for (let i = 0; i < 8; i++) if (i >= 4 && (st.cpos[i] !== i || st.crot[i] !== 0)) ok = false;
  for (let i = 0; i < 12; i++) if (i >= 4 && i < 8 && (st.epos[i] !== i || st.erot[i] !== 0)) ok = false;
  eq('T-perm preserves F2L', ok, true);
}

// 6. (corner-orientation convention is display-only; the solver keys on exact (pos, rot) states)

// 7. scramble + inverse
for (let t = 0; t < 30; t++) {
  const moves = ['U', 'D', 'R', 'L', 'F', 'B', 'M', 'E', 'S', 'r', 'u', 'f', 'x', 'y', 'z'];
  const seq = [];
  for (let i = 0; i < 20; i++) seq.push(moves[(Math.random() * moves.length) | 0] + ["", "2", "'"][(Math.random() * 3) | 0]);
  const alg = seq.join(' ');
  const st = C.applyAlg(C.applyAlg(S(), alg), C.invertAlg(alg));
  if (!C.isSolved(st)) { console.log('FAIL roundtrip random', alg); fails++; break; }
}

console.log(fails === 0 ? 'ALL TESTS PASSED' : fails + ' FAILURES');
console.log('ROT24 size', C.ROT24.length, '| moves', C.MOVES.size);

