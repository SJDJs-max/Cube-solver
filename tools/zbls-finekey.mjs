// Block-level ZBLS grouping with the FINE key:
//   pair (corner pos+orient, edge pos+orient)
//   + the FOUR PIECES THAT CARRY THE TOP COLOUR (identity), each with
//     its current position and whether its top-colour sticker faces up.
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { normalizeAlg } from './mcc.mjs';

const TOP_N = [0, 1, 0];
const topUp = (st, p) => { const m = C.ROT24[st.erot[p]]; return m[1][0] * TOP_N[0] + m[1][1] * TOP_N[1] + m[1][2] * TOP_N[2] === 1; };
const SLOT = { FR: { c: C.CORNER.DFR, e: C.EDGE.FR }, FL: { c: C.CORNER.DLF, e: C.EDGE.FL } };
function fineKey(st, slot) {
  const s = SLOT[slot];
  let k = `${st.cpos[s.c]}:${st.crot[s.c]}|${st.epos[s.e]}:${st.erot[s.e]}`;
  // pieces 0..3 are UR/UF/UL/UB = exactly the four edges that carry the top colour
  for (let i = 0; i < 4; i++) k += `|${st.epos[i]}:${topUp(st, i) ? 1 : 0}`;
  return k;
}
const TOKEN = /^[URFDLBMESxyzurfdlbw](2'|'2|2|')?$/;
function cellAlgs(cell) {
  const out = [];
  for (const piece of cell.split(/\s*\/\s*|\n+/)) {
    let s = piece.replace(/[(（][^)）]*[)）]/g, ' ').replace(/=[^\s]+/g, ' ').trim();
    const m = /^\[\s*(U2|U'|U)\s*\]\s*/.exec(s);
    if (m) s = m[1] + ' ' + s.slice(m[0].length);
    const alg = normalizeAlg(s);
    if (!alg) continue;
    const toks = alg.split(' ');
    if (toks.length < 2 || !toks.every((t) => TOKEN.test(t))) continue;
    out.push(alg);
  }
  return out;
}
const SOURCES = [
  { file: 'data/ZBLS_for_FR_Masahiro_docx.txt', slot: 'FR', name: 'masahiro-fr' },
  { file: 'data/ZBLS_FR_V2_docx.txt', slot: 'FR', name: 'fr-v2' },
  { file: 'data/ZBLS_for_FL_Masahiro_docx.txt', slot: 'FL', name: 'masahiro-fl' },
];
for (const src of SOURCES) {
  const text = fs.readFileSync(src.file, 'utf8');
  let blocks = 0, consistent = 0, mixed = 0;
  const keys = new Map();
  const examples = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('=== TABLE')) continue;
    for (const cell of line.split(' | ')) {
      const list = cellAlgs(cell);
      if (!list.length) continue;
      blocks++;
      const ks = new Set();
      for (const a of list) {
        try { ks.add(fineKey(C.applyAlg(C.solvedState(), C.invertAlg(a)), src.slot)); } catch { /* skip */ }
      }
      if (ks.size === 1) consistent++;
      else { mixed++; if (examples.length < 2) examples.push({ n: ks.size, algs: list.slice(0, 3) }); }
      for (const k of ks) keys.set(k, (keys.get(k) || 0) + 1);
    }
  }
  console.log(`${src.name}: blocks ${blocks} | block internally consistent ${consistent} | mixed ${mixed} | distinct fine keys ${keys.size}`);
  if (examples.length) console.log('  mixed example:', JSON.stringify(examples[0]).slice(0, 260));
}
