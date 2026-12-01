// Geometric 3x3x3 cubie model.  Every move (face / wide / slice / whole-cube rotation) is a
// rotation of the affected pieces about an axis, so there is no hand-written move table that
// can be subtly wrong: the geometry is the definition.
//
// State: for each of the 8 corners and 12 edges, a position index and an orientation index
// (index into ROT24).  Applying a move only needs two lookup tables per move.

export const CORNER = { URF: 0, UFL: 1, ULB: 2, UBR: 3, DFR: 4, DLF: 5, DBL: 6, DRB: 7 };
export const EDGE = { UR: 0, UF: 1, UL: 2, UB: 3, DR: 4, DF: 5, DL: 6, DB: 7, FR: 8, FL: 9, BL: 10, BR: 11 };

export const U = 0, D = 1, R = 2, L = 3, F = 4, B = 5;
export const COLOR_NAMES = ['U', 'D', 'R', 'L', 'F', 'B'];

export const CORNER_POS = [
  [1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1],     // URF UFL ULB UBR
  [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1], // DFR DLF DBL DRB
];
export const EDGE_POS = [
  [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1],       // UR UF UL UB
  [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1],   // DR DF DL DB
  [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1],     // FR FL BL BR
];
export const CORNER_FACES = [
  ['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'],
  ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B'],
];
export const EDGE_FACES = [
  ['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'],
  ['D', 'R'], ['D', 'F'], ['D', 'L'], ['D', 'B'],
  ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R'],
];
const FACE_NORMAL = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] };

// 90-degree clockwise turns, written as v' = M v
const MAT = {
  U: [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  R: [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
  F: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]],
  D: [[0, 0, 1], [0, 1, 0], [-1, 0, 0]],
  L: [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  B: [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
};

function mulMat(a, b) {
  return [
    [a[0][0] * b[0][0] + a[0][1] * b[1][0] + a[0][2] * b[2][0], a[0][0] * b[0][1] + a[0][1] * b[1][1] + a[0][2] * b[2][1], a[0][0] * b[0][2] + a[0][1] * b[1][2] + a[0][2] * b[2][2]],
    [a[1][0] * b[0][0] + a[1][1] * b[1][0] + a[1][2] * b[2][0], a[1][0] * b[0][1] + a[1][1] * b[1][1] + a[1][2] * b[2][1], a[1][0] * b[0][2] + a[1][1] * b[1][2] + a[1][2] * b[2][2]],
    [a[2][0] * b[0][0] + a[2][1] * b[1][0] + a[2][2] * b[2][0], a[2][0] * b[0][1] + a[2][1] * b[1][1] + a[2][2] * b[2][1], a[2][0] * b[0][2] + a[2][1] * b[1][2] + a[2][2] * b[2][2]],
  ];
}
function mulVec(m, v) {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
}
function matPow(m, k) {
  let r = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let i = 0; i < k; i++) r = mulMat(m, r);
  return r;
}
const key3 = (m) => m.flat().join(',');

// all 24 orientation matrices
export const ROT24 = (() => {
  const out = [];
  const seen = new Set();
  const push = (m) => { const k = key3(m); if (!seen.has(k)) { seen.add(k); out.push(m); } };
  push([[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  for (let round = 0; round < 2; round++) {
    for (const base of Object.values(MAT)) {
      for (const m of out.slice()) {
        for (let k = 1; k <= 3; k++) push(mulMat(matPow(base, k), m));
      }
    }
  }
  return out;
})();
const ROT_IDX = new Map(ROT24.map((m, i) => [key3(m), i]));

const AXIS = { x: 0, y: 1, z: 2 };

// build the per-move lookup tables
function buildMove(axis, layerTest, baseFace, turns) {
  const mat = matPow(MAT[baseFace], turns);
  const pc = new Int8Array(8), pe = new Int8Array(12), pr = new Int8Array(24);
  for (let i = 0; i < 8; i++) {
    const p = CORNER_POS[i];
    if (layerTest(p)) {
      const np = mulVec(mat, p);
      pc[i] = CORNER_POS.findIndex((q) => q[0] === np[0] && q[1] === np[1] && q[2] === np[2]);
      if (pc[i] < 0) throw new Error('corner mapping failed');
    } else pc[i] = i;
  }
  for (let i = 0; i < 12; i++) {
    const p = EDGE_POS[i];
    if (layerTest(p)) {
      const np = mulVec(mat, p);
      pe[i] = EDGE_POS.findIndex((q) => q[0] === np[0] && q[1] === np[1] && q[2] === np[2]);
      if (pe[i] < 0) throw new Error('edge mapping failed');
    } else pe[i] = i;
  }
  for (let r = 0; r < 24; r++) pr[r] = ROT_IDX.get(key3(mulMat(mat, ROT24[r])));
  return { pc, pe, pr, name: '' };
}

function moveFor(faceChar) {
  const up = faceChar.toUpperCase();
  const k = faceChar === faceChar.toLowerCase() && 'mse'.includes(faceChar) ? 1 : 0;
  return { up, k };
}

// token -> move tables
export const MOVES = (() => {
  const out = new Map();
  const add = (name, axis, test, base, turns) => out.set(name, buildMove(axis, test, base, turns));
  const faces = { U: ['y', 1], D: ['y', -1], R: ['x', 1], L: ['x', -1], F: ['z', 1], B: ['z', -1] };
  const suffixes = ['', '2', "'"];
  for (const [f, [ax, lv]] of Object.entries(faces)) {
    for (const s of suffixes) {
      const turns = s === '' ? 1 : s === '2' ? 2 : 3;
      const axis = AXIS[ax];
      add(f + s, axis, (p) => p[axis] === lv, f, turns);                 // face
      add(f.toLowerCase() + s, axis, (p) => p[axis] === lv || p[axis] === 0, f, turns); // wide
    }
  }
  for (const s of suffixes) {
    const turns = s === '' ? 1 : s === '2' ? 2 : 3;
    add('M' + s, 0, (p) => p[0] === 0, 'L', turns);
    add('E' + s, 1, (p) => p[1] === 0, 'D', turns);
    add('S' + s, 2, (p) => p[2] === 0, 'F', turns);
    add('x' + s, 0, () => true, 'R', turns);
    add('y' + s, 1, () => true, 'U', turns);
    add('z' + s, 2, () => true, 'F', turns);
  }
  return out;
})();

export function solvedState() {
  const st = {
    cpos: new Int8Array(8), crot: new Int8Array(8),
    epos: new Int8Array(12), erot: new Int8Array(12),
  };
  for (let i = 0; i < 8; i++) { st.cpos[i] = i; st.crot[i] = 0; }
  for (let i = 0; i < 12; i++) { st.epos[i] = i; st.erot[i] = 0; }
  return st;
}

export function cloneState(st) {
  return { cpos: st.cpos.slice(), crot: st.crot.slice(), epos: st.epos.slice(), erot: st.erot.slice() };
}

const rotationProduct = ROT24.map(left => Uint8Array.from(ROT24, right => ROT_IDX.get(key3(mulMat(left,right)))));
const rotationInverse = Uint8Array.from(ROT24, mat => ROT_IDX.get(key3(mat[0].map((_, col) => mat.map(row => row[col])))));
export function invertState(st) {
  const out = solvedState();
  for (let i = 0; i < 8; i++) {
    const j = st.cpos[i];
    out.cpos[j] = i;
    out.crot[j] = rotationInverse[st.crot[i]];
  }
  for (let i = 0; i < 12; i++) {
    const j = st.epos[i];
    out.epos[j] = i;
    out.erot[j] = rotationInverse[st.erot[i]];
  }
  return out;
}
// The position reached by executing the two transformations in this order.
// Prepending an inverse D offset relabels the target pieces of a pseudo pair.
export function composeStates(first, second) {
  const out=solvedState();
  for (let i=0;i<8;i++) {
    const j=first.cpos[i];
    out.cpos[i]=second.cpos[j];
    out.crot[i]=rotationProduct[second.crot[j]][first.crot[i]];
  }
  for (let i=0;i<12;i++) {
    const j=first.epos[i];
    out.epos[i]=second.epos[j];
    out.erot[i]=rotationProduct[second.erot[j]][first.erot[i]];
  }
  return out;
}

const frameOrientations = ROT24.map(mat => {
  const inverse = mat[0].map((_, col) => mat.map(row => row[col]));
  return Uint8Array.from(ROT24, value => ROT_IDX.get(key3(mulMat(mulMat(mat, value), inverse))));
});

// Express a state in a rotated coordinate frame. Both the piece identities and
// their positions rotate; rotating positions alone changes the solved target.
export function reframe(st, rotation) {
  if (!rotation) return cloneState(st);
  if (!/^[xyz](2|')?$/.test(rotation)) throw new Error('expected a cube rotation: ' + rotation);
  const mv = MOVES.get(rotation);
  const orientations = frameOrientations[mv.pr[0]];
  const out = solvedState();
  for (let i = 0; i < 8; i++) {
    const j = mv.pc[i];
    out.cpos[j] = mv.pc[st.cpos[i]];
    out.crot[j] = orientations[st.crot[i]];
  }
  for (let i = 0; i < 12; i++) {
    const j = mv.pe[i];
    out.epos[j] = mv.pe[st.epos[i]];
    out.erot[j] = orientations[st.erot[i]];
  }
  return out;
}

export function applyMove(st, mv) {
  for (let i = 0; i < 8; i++) {
    const p = st.cpos[i];
    const np = mv.pc[p];
    st.cpos[i] = np;
    if (np !== p) st.crot[i] = mv.pr[st.crot[i]];
  }
  for (let i = 0; i < 12; i++) {
    const p = st.epos[i];
    const np = mv.pe[p];
    st.epos[i] = np;
    if (np !== p) st.erot[i] = mv.pr[st.erot[i]];
  }
  return st;
}

export function parseAlg(str) {
  const toks = str.trim().split(/\s+/).filter(Boolean);
  return toks.map((t) => {
    const mv = MOVES.get(t);
    if (!mv) throw new Error('unknown move: ' + t);
    return t;
  });
}

export function applyAlg(st, alg) {
  const toks = typeof alg === 'string' ? parseAlg(alg) : alg;
  for (const t of toks) applyMove(st, MOVES.get(t));
  return st;
}

const INV = (t) => (t.endsWith('2') ? t : t.endsWith("'") ? t.slice(0, -1) : t + "'");
export const invertAlg = (s) => s.trim().split(/\s+/).filter(Boolean).reverse().map(INV).join(' ');
export const invertTokens = (toks) => toks.slice().reverse().map(INV);

export function isSolved(st) {
  for (let i = 0; i < 8; i++) if (st.cpos[i] !== i || st.crot[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (st.epos[i] !== i || st.erot[i] !== 0) return false;
  return true;
}

// orientation of a piece's reference sticker, as a vector in the world frame
function refNormal(pieceFaces, homePos) {
  // the reference face is U/D if the piece has one, else F/B
  const priority = ['U', 'D', 'F', 'B', 'R', 'L'];
  for (const f of priority) if (pieceFaces.includes(f)) return FACE_NORMAL[f];
  return FACE_NORMAL[pieceFaces[0]];
}

// Precomputed O(1) lookup tables for cornerOri (8*24) and edgeOri (12*24)
// avoiding per-call array allocations on hot search paths.
const CORNER_ORI_LUT = new Uint8Array(8 * 24);
const EDGE_ORI_LUT = new Uint8Array(12 * 24);
for (let p = 0; p < 8; p++) {
  const n = refNormal(CORNER_FACES[p], CORNER_POS[p]);
  for (let r = 0; r < 24; r++) {
    const rn = mulVec(ROT24[r], n);
    CORNER_ORI_LUT[p * 24 + r] = rn[1] !== 0 ? 0 : (rn[0] !== 0 ? 1 : 2);
  }
}
for (let p = 0; p < 12; p++) {
  const n = refNormal(EDGE_FACES[p], EDGE_POS[p]);
  const wantY = Math.abs(n[1]) === 1;
  for (let r = 0; r < 24; r++) {
    const rn = mulVec(ROT24[r], n);
    EDGE_ORI_LUT[p * 24 + r] = (wantY ? Math.abs(rn[1]) === 1 : Math.abs(rn[2]) === 1) ? 0 : 1;
  }
}

// 0/1/2 for corners, 0/1 for edges
export function cornerOri(st, piece) {
  return CORNER_ORI_LUT[piece * 24 + st.crot[piece]];
}
export function edgeOri(st, piece) {
  return EDGE_ORI_LUT[piece * 24 + st.erot[piece]];
}

// Track the four U-colored edge stickers by location and direction. Their
// identities are interchangeable for ZBLS, but their locations are not.
export function topEdgeStickerKey(st) {
  return [0, 1, 2, 3].map(piece => {
    const m = ROT24[st.erot[piece]];
    return `${st.epos[piece]}:${m[0][1]},${m[1][1]},${m[2][1]}`;
  }).sort((a, b) => parseInt(a, 10) - parseInt(b, 10)).join(';');
}

export function stateKey(st) {
  const cp = st.cpos, cr = st.crot, ep = st.epos, er = st.erot;
  return String.fromCharCode(
    48 + cp[0], 48 + cp[1], 48 + cp[2], 48 + cp[3], 48 + cp[4], 48 + cp[5], 48 + cp[6], 48 + cp[7],
    48 + cr[0], 48 + cr[1], 48 + cr[2], 48 + cr[3], 48 + cr[4], 48 + cr[5], 48 + cr[6], 48 + cr[7],
    48 + ep[0], 48 + ep[1], 48 + ep[2], 48 + ep[3], 48 + ep[4], 48 + ep[5], 48 + ep[6], 48 + ep[7],
    48 + ep[8], 48 + ep[9], 48 + ep[10], 48 + ep[11],
    48 + er[0], 48 + er[1], 48 + er[2], 48 + er[3], 48 + er[4], 48 + er[5], 48 + er[6], 48 + er[7],
    48 + er[8], 48 + er[9], 48 + er[10], 48 + er[11],
  );
}

// which piece sits at position p
export function cornerAt(st, pos) {
  for (let i = 0; i < 8; i++) if (st.cpos[i] === pos) return i;
  return -1;
}
export function edgeAt(st, pos) {
  for (let i = 0; i < 12; i++) if (st.epos[i] === pos) return i;
  return -1;
}
