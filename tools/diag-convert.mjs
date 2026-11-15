import * as C from '../src/cube.mjs';
const COLOR_ROT = { U: 'x2', D: '', F: "x'", B: 'x', R: 'z', L: "z'" };
function convert(token, frame) {
  const key = C.stateKey(C.reframe(C.applyAlg(C.solvedState(), token), frame));
  const converted = [...C.MOVES.keys()].find(t => C.stateKey(C.applyAlg(C.solvedState(), t)) === key);
  if (!converted) throw new Error(`cannot convert ${token} under ${frame}`);
  return converted;
}
const letters = ['U','R','F','D','L','B','r','l','u','d','f','b','M','E','S'];
for (const [color, rot] of Object.entries(COLOR_ROT)) {
  const map = letters.map(f => `${f}->${convert(f, rot)}`).join(' ');
  console.log(color.padEnd(2), rot.padEnd(3), map);
}
