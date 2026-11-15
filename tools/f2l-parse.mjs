// Parse "Full F2L Algs.docx" (dumped by tools/docx-dump.py) into a machine-readable library.
// Cells look like:  [U] R U' R' / [U2] R U'2 R' (BR empty)
// We keep the pre-AUF, drop the "(xx empty)" tag, normalise, and then CLASSIFY every alg by
// inverting it from the solved cube: the slot whose pair is left unsolved is the slot the alg
// is written for.  Anything that disturbs more than one pair is kept but tagged.
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { normalizeAlg } from './mcc.mjs';

const text = fs.readFileSync('data/f2l-raw.txt', 'utf8').split(/\r?\n/);
let group = 'unknown';
const raw = [];
for (const line of text) {
  if (line.startsWith('=== TABLE')) { group = 'table'; continue; }
  if (!line.trim()) continue;
  const cells = line.split(' | ');
  if (cells.length >= 4 && cells[0] === cells[1]) { group = cells[0].trim(); continue; }
  for (const cell of cells) {
    const c = cell.trim();
    if (!c) continue;
    for (const piece of c.split(' / ')) {
      const notes = [...piece.matchAll(/\(([^)]*)\)/g)].map((m) => m[1].trim());
      let alg = piece.replace(/\([^)]*\)/g, ' ').trim();
      let preAuf = '';
      const m = /^\[(U2|U'|U)\]\s*/.exec(alg);
      if (m) { preAuf = m[1]; alg = alg.slice(m[0].length).trim(); }
      alg = normalizeAlg(alg);
      if (!alg) continue;
      raw.push({ group, preAuf, alg, notes: notes.join(';') });
    }
  }
}

const SLOTS = [
  { name: 'FR', c: C.CORNER.DFR, e: C.EDGE.FR },
  { name: 'FL', c: C.CORNER.DLF, e: C.EDGE.FL },
  { name: 'BL', c: C.CORNER.DBL, e: C.EDGE.BL },
  { name: 'BR', c: C.CORNER.DRB, e: C.EDGE.BR },
];
const solvedPair = (st, s) => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0;

let ok = 0, bad = 0, multi = 0;
const bySlot = { FR: 0, FL: 0, BL: 0, BR: 0 };
const out = [];
for (const r of raw) {
  const alg = r.preAuf ? normalizeAlg(`${r.preAuf} ${r.alg}`) : r.alg;
  let st;
  try { st = C.applyAlg(C.solvedState(), C.invertAlg(alg)); } catch { bad++; continue; }
  const unsolved = SLOTS.filter((s) => !solvedPair(st, s));
  ok++;
  if (unsolved.length === 0) { bad++; continue; }
  if (unsolved.length > 1) multi++;
  const slot = unsolved[0].name;
  bySlot[slot]++;
  out.push({ ...r, alg, slot, unsolved: unsolved.map((s) => s.name).join(',') });
}

console.log('parsed algs:', raw.length, '| parsed ok:', ok, '| unparsable:', bad);
console.log('slot split:', JSON.stringify(bySlot), '| algs touching >1 pair:', multi);
const dup = new Map();
for (const o of out) dup.set(o.alg, (dup.get(o.alg) || 0) + 1);
console.log('unique algs:', dup.size);
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/f2l-algs.json', JSON.stringify(out));
console.log('wrote data/f2l-algs.json');
console.log('sample:', out.slice(0, 3).map((o) => `${o.slot} ${o.alg}`).join(' || '));
