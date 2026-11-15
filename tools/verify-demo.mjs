import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';

// --- 1. facelet sanity: solved cube must render solid faces ---
const NORMALS = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] };
const AXES = { U: [[1, 0, 0], [0, 0, 1]], D: [[1, 0, 0], [0, 0, 1]], F: [[1, 0, 0], [0, 1, 0]],
  B: [[-1, 0, 0], [0, 1, 0]], R: [[0, 0, -1], [0, 1, 0]], L: [[0, 0, 1], [0, 1, 0]] };
const eqv = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const mulVec = (m, v) => [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]];
function sticker(st, p, normal) {
  const idx = C.CORNER_POS.findIndex((q) => eqv(q, p));
  if (idx >= 0) {
    const piece = C.cornerAt(st, idx);
    const rot = C.ROT24[st.crot[piece]];
    for (const f of C.CORNER_FACES[piece]) if (eqv(mulVec(rot, NORMALS[f]), normal)) return f;
  }
  const eidx = C.EDGE_POS.findIndex((q) => eqv(q, p));
  if (eidx >= 0) {
    const piece = C.edgeAt(st, eidx);
    const rot = C.ROT24[st.erot[piece]];
    for (const f of C.EDGE_FACES[piece]) if (eqv(mulVec(rot, NORMALS[f]), normal)) return f;
  }
  return '?';
}
let bad = 0;
const st0 = C.solvedState();
for (const f of Object.keys(NORMALS)) {
  const n = NORMALS[f], [a1, a2] = AXES[f];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const p = [n[0] + a1[0] * j + a2[0] * i, n[1] + a1[1] * j + a2[1] * i, n[2] + a1[2] * j + a2[2] * i];
    const col = sticker(st0, p, n);
    if (i === 0 && j === 0) continue; // center is drawn from the face itself
    if (col !== f) { bad++; if (bad < 6) console.log('bad cell', f, i, j, col); }
  }
}
console.log('facelet check bad cells:', bad);

// --- 2. batch solve ---
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
const tables = S.prepareTables(raw);
S.buildCrossTable();
const faces = ['U', 'R', 'F', 'D', 'L', 'B'];
const N = Number(process.argv[2] || 20);
let ok = 0, sum = 0, tms = 0;
const results = [];
for (let k = 0; k < N; k++) {
  const sc = [];
  let prev = '';
  for (let i = 0; i < 20; i++) { let f; do { f = faces[(Math.random() * 6) | 0]; } while (f === prev); prev = f; sc.push(f + ['', '2', "'"][(Math.random() * 3) | 0]); }
  const t = Date.now();
  const r = S.solve(sc.join(' '), tables, { beam: 24, crossCand: 4 });
  tms += Date.now() - t;
  if (r) { ok++; sum += r.htm; results.push(r.htm); }
}
console.log(`solved ${ok}/${N}, avg HTM ${ok ? (sum / ok).toFixed(1) : '-'}, avg time ${(tms / N).toFixed(0)} ms`);
console.log('HTMs:', results.sort((a, b) => a - b).join(' '));
