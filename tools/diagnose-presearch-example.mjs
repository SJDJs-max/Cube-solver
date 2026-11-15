import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { centersAfter, correctCenterOrientation } from '../src/centers.mjs';
import { enumerateWidePreSolve } from '../src/presearch.mjs';

const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const example = "U' r' R2 U' R2 D' R2 U R' U' D'";
const rotations = [], pending = [''], seen = new Set();
for (let i = 0; i < pending.length; i++) {
  const rot = pending[i], key = JSON.stringify(centersAfter(rot));
  if (seen.has(key)) continue;
  seen.add(key); rotations.push(rot);
  for (const m of ['x', 'x2', "x'", 'y', 'y2', "y'", 'z', 'z2', "z'"]) pending.push([rot, m].filter(Boolean).join(' '));
}
const colorRot = { U: 'x2', D: '', F: "x'", B: 'x', R: 'z', L: "z'" };
const cross = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
const matches = [];
for (const rot of rotations) {
  const path = [rot, example].filter(Boolean).join(' ');
  const correction = correctCenterOrientation(path).slice(path.length).trim();
  const st = C.applyAlg(C.applyAlg(C.solvedState(), scramble), [path, correction].filter(Boolean).join(' '));
  for (const [color, frame] of Object.entries(colorRot)) {
    const s = C.reframe(st, frame);
    if (!cross.every(e => s.epos[e] === e && s.erot[e] === 0)) continue;
    const pairs = S.SLOTS.filter(p => s.cpos[p.c] === p.c && s.crot[p.c] === 0 && s.epos[p.e] === p.e && s.erot[p.e] === 0).length;
    if (pairs >= 2) matches.push({ inspection: rot || '(none)', color, pairs });
  }
}
console.log(JSON.stringify({ example, htm: S.htmOf(example.split(' ')), containsWide: /[rufldbMES]/.test(example), matches }, null, 2));
const root = C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2');
const direct = enumerateWidePreSolve(root, { k: 2, maxDepth: 12, nodeLimit: Number(process.argv[2]) || 150000, maxResults: 12, maxRot: 4 });
console.log('Bounded direct search:', JSON.stringify(direct.diagnostics));
console.log('First results:', direct.roots.slice(0, 5).map(r => r.alg));
