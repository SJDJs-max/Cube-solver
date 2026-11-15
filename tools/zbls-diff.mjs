import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { normalizeAlg } from './mcc.mjs';

const TOP_N = [0, 1, 0];
const topUp = (st, p) => { const m = C.ROT24[st.erot[p]]; return m[1][0] * TOP_N[0] + m[1][1] * TOP_N[1] + m[1][2] * TOP_N[2] === 1; };
const S = { c: C.CORNER.DFR, e: C.EDGE.FR };
const fine = (st) => {
  let k = `${st.cpos[S.c]}:${st.crot[S.c]}|${st.epos[S.e]}:${st.erot[S.e]}`;
  for (let i = 0; i < 4; i++) k += `|${st.epos[i]}:${topUp(st, i) ? 1 : 0}`;
  return k;
};
const TOKEN = /^[URFDLBMESxyzurfdlbw](2'|'2|2|')?$/;
const toAlg = (t) => {
  let s = String(t).replace(/[(（][^)）]*[)）]/g, ' ').replace(/=[^\s]+/g, ' ').replace(/\s+/g, ' ').trim();
  const m = /^\[\s*(U2|U'|U)\s*\]\s*/.exec(s);
  if (m) s = m[1] + ' ' + s.slice(m[0].length);
  const alg = normalizeAlg(s);
  if (!alg) return null;
  const toks = alg.split(' ');
  return toks.length >= 2 && toks.every((x) => TOKEN.test(x)) ? alg : null;
};
const keyOf = (alg) => fine(C.applyAlg(C.solvedState(), C.invertAlg(alg)));

// base
const base = [];
for (const line of fs.readFileSync('data/ZBLS_FR_V2_docx.txt', 'utf8').split(/\r?\n/)) {
  if (line.startsWith('=== TABLE') || !line.trim()) continue;
  const uniq = [];
  for (const c of line.split(' | ').map((x) => x.trim())) if (c && !uniq.includes(c)) uniq.push(c);
  for (const cell of uniq) {
    const alg = toAlg(cell);
    if (!alg) continue;
    try { base.push({ alg, key: keyOf(alg) }); } catch { /* skip */ }
  }
}
const index = new Map();
for (const b of base) if (!index.has(b.key)) index.set(b.key, b);

const tests = ["U F' U' L' U' L F", "U R U' f R' f' R' F'", "U R B U' B' R'", "R' r U R U R' U' R U' r'"];
for (const alg of tests) {
  let k, st;
  try { st = C.applyAlg(C.solvedState(), C.invertAlg(alg)); k = fine(st); } catch { console.log(alg, '-> parse fail'); continue; }
  if (index.has(k)) { console.log(`${alg}\n  -> MATCHED (${index.get(k).alg})`); continue; }
  // nearest base key by number of differing fields
  let best = null, bestDiff = 99;
  for (const [bk, bv] of index) {
    const fa = k.split('|'), fb = bk.split('|');
    let d = 0;
    for (let i = 0; i < 6; i++) if (fa[i] !== fb[i]) d++;
    if (d < bestDiff) { bestDiff = d; best = { key: bk, ...bv }; }
  }
  console.log(`${alg}\n  -> NO MATCH`);
  console.log(`     mine : ${k}`);
  console.log(`     near : ${best.key}   (diff fields: ${bestDiff})   base alg: ${best.alg}`);
  const fa = k.split('|'), fb = best.key.split('|');
  const names = ['pairCorner(pos:rot)', 'pairEdge(pos:rot)', 'edgeUR(pos:up)', 'edgeUF(pos:up)', 'edgeUL(pos:up)', 'edgeUB(pos:up)'];
  for (let i = 0; i < 6; i++) if (fa[i] !== fb[i]) console.log(`     differs at ${names[i]}: mine ${fa[i]} vs base ${fb[i]}`);
}
