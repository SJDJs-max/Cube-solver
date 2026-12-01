import * as C from '../src/cube.mjs';
import { centersAfter } from '../src/centers.mjs';

export const COLORS = { U: '#f7f8fa', D: '#ffd93b', R: '#e5484d', L: '#ff9f43', F: '#46c07a', B: '#3b82f6' };
export const COLOR_CN = { U: '白', D: '黄', R: '红', L: '橙', F: '绿', B: '蓝' };
export const NORMALS = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] };
// Each face is viewed from outside. U's back edge belongs at the top; D's
// front edge belongs at the top of the standard U / L-F-R-B / D unfolded net.
const AXES = { U: [[1, 0, 0], [0, 0, -1]], D: [[1, 0, 0], [0, 0, 1]], F: [[1, 0, 0], [0, 1, 0]],
  B: [[-1, 0, 0], [0, 1, 0]], R: [[0, 0, -1], [0, 1, 0]], L: [[0, 0, 1], [0, 1, 0]] };
const eq = (a,b) => a.every((v,i) => v === b[i]);
const mul = (m,v) => m.map(row => row.reduce((n,x,i) => n+x*v[i],0));
export function faceletColors(st, centers = Object.fromEntries(C.COLOR_NAMES.map(f=>[f,f]))) {
  const out = {};
  for (const [face,n] of Object.entries(NORMALS)) {
    const [right,up] = AXES[face], cells = [];
    for (let i=1;i>=-1;i--) for(let j=-1;j<=1;j++) {
      if (!i && !j) { cells.push(centers[face]); continue; }
      const p=n.map((v,k)=>v+right[k]*j+up[k]*i);
      const ci=C.CORNER_POS.findIndex(q=>eq(q,p)), ei=C.EDGE_POS.findIndex(q=>eq(q,p));
      const piece=ci>=0?C.cornerAt(st,ci):C.edgeAt(st,ei);
      const rot=C.ROT24[(ci>=0?st.crot:st.erot)[piece]], faces=(ci>=0?C.CORNER_FACES:C.EDGE_FACES)[piece];
      const color=faces.find(f=>eq(mul(rot,NORMALS[f]),n));
      if(!color) throw new Error(`Missing sticker ${face}:${i},${j}`);
      cells.push(color);
    }
    out[face]=cells;
  }
  return out;
}
// Returns per-face array of 9 canonical piece keys (sorted home face letters,
// e.g. 'DF', 'DFR', or single center color 'D') matching faceletColors order.
export function faceletPieceKeys(st, centers = Object.fromEntries(C.COLOR_NAMES.map(f=>[f,f]))) {
  const out = {};
  for (const [face, n] of Object.entries(NORMALS)) {
    const [right, up] = AXES[face], keys = [];
    for (let i = 1; i >= -1; i--) for (let j = -1; j <= 1; j++) {
      if (!i && !j) { keys.push(centers[face]); continue; }
      const p = n.map((v, k) => v + right[k] * j + up[k] * i);
      const ci = C.CORNER_POS.findIndex(q => eq(q, p)), ei = C.EDGE_POS.findIndex(q => eq(q, p));
      const piece = ci >= 0 ? C.cornerAt(st, ci) : C.edgeAt(st, ei);
      const faces = (ci >= 0 ? C.CORNER_FACES : C.EDGE_FACES)[piece];
      keys.push(faces.slice().sort().join(''));
    }
    out[face] = keys;
  }
  return out;
}
export function viewAt(alg) {
  const st=C.applyAlg(C.solvedState(),alg), positions=centersAfter(alg), centers={};
  C.COLOR_NAMES.forEach((color,i)=>{ centers[Object.keys(NORMALS).find(f=>eq(NORMALS[f],positions[i]))]=color; });
  return {st,centers};
}

// Identify the completed slots by the physical colors at the END of a root.
// This avoids using canonical search-slot names after inspection/wide moves.
export function completedSlots(alg) {
  const {st,centers}=viewAt(alg), faces=faceletColors(st,centers);
  const slots=[['FR','F',8,'R',6,2],['FL','F',6,'L',8,0],['BL','B',8,'L',6,6],['BR','B',6,'R',8,8]];
  return slots.filter(([,a,cornerA,b,cornerB,d])=>
    faces[a][cornerA]===centers[a] && faces[b][cornerB]===centers[b] && faces.D[d]===centers.D &&
    faces[a][cornerA<7?3:5]===centers[a] && faces[b][cornerB<7?3:5]===centers[b])
    .map(([slot])=>slot);
}
