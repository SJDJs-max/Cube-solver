// Convert `y'`-prefixed algs into the fixed frame (the sheet's y' equals the engine's y):
//   R->F, F->L, L->B, B->R   (wide: r->f, f->l, l->b, b->r; slices M<->S, E stays)
// then match the result inside the FR table.
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';

const MAP = { R: 'F', F: 'L', L: 'B', B: 'R', U: 'U', D: 'D', r: 'f', f: 'l', l: 'b', b: 'r', u: 'u', d: 'd', M: 'S', S: 'M', E: 'E' };
const convert = (alg) => alg.split(' ').map((t) => {
  const base = t[0];
  const suffix = t.slice(1);
  return (MAP[base] || base) + suffix;
}).join(' ');

const TOP_N = [0, 1, 0];
const topUp = (st, p) => { const m = C.ROT24[st.erot[p]]; return m[1][0] * TOP_N[0] + m[1][1] * TOP_N[1] + m[1][2] * TOP_N[2] === 1; };
const S = { c: C.CORNER.DFR, e: C.EDGE.FR };
const keyOf = (st) => {
  let k = `${st.cpos[S.c]}:${st.crot[S.c]}|${st.epos[S.e]}:${st.erot[S.e]}`;
  const parts = [];
  for (let i = 0; i < 4; i++) parts.push(`${st.epos[i]}:${topUp(st, i) ? 1 : 0}`);
  parts.sort();
  return k + '|' + parts.join(',');
};
const isRot = (t) => 'xyz'.includes(t[0]);
const htm1 = (t) => t.reduce((a, x) => a + (x && !isRot(x) ? 1 : 0), 0);

const LIST = ["y' S' R' U' R S", "y' R' U2 R U' R' U' R U' R' U R", "y' R' U R U2 R' U' R", "y' R' U2 R U R' U' R", "y' R' U' R U R' U' R"];

const path = 'data/zbls-fr-merged.json';
const d = JSON.parse(fs.readFileSync(path, 'utf8'));
const index = new Map(d.data.map((c) => [c.key, c]));

for (const raw of LIST) {
  const core = normalizeAlg(raw.replace(/^y'\s+/, ''));
  const conv = convert(core);
  let hit = null, auf = 0;
  for (const k of [0, 1, 2, 3]) {
    const p = C.cloneState(C.applyAlg(C.solvedState(), C.invertAlg(conv)));
    for (let j = 0; j < k; j++) C.applyMove(p, C.MOVES.get('U'));
    const h = index.get(keyOf(p));
    if (h) { hit = h; auf = k; break; }
  }
  if (!hit) { console.log(`NO MATCH  ${raw}  ->  ${conv}`); continue; }
  const aufStr = ['', 'U', 'U2', "U'"][auf];
  if (!hit.algs.some((a) => a.alg === conv && a.auf === aufStr)) {
    const toks = conv.split(' ');
    const v = algSpeed(normalizeAlg((aufStr ? aufStr + ' ' : '') + conv));
    hit.algs.push({ auf: aufStr, alg: conv, htm: htm1(toks), mcc: Number.isFinite(v) ? +v.toFixed(2) : null, rot: toks.filter(isRot).length, source: 'masahiro', convertedFrom: raw });
  }
  console.log(`OK  ${raw}\n    -> ${conv}  (auf ${JSON.stringify(aufStr)})  key ${hit.key}`);
}
for (const c of d.data) c.algs.sort((a, b) => a.rot - b.rot || (a.mcc ?? 99) - (b.mcc ?? 99) || a.htm - b.htm);
fs.writeFileSync(path, JSON.stringify(d, null, 1));
console.log('FR cases', d.data.length, 'algs', d.data.reduce((a, c) => a + c.algs.length, 0));
