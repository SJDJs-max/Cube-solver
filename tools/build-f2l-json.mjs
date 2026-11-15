// Build a complete F2L JSON from the parsed docx data:
//   - target slot + target pair (corner/edge piece)
//   - affected slots (computed by replaying the alg on a solved cube)
//   - empty-slot variants collected separately
import fs from 'node:fs';
import * as C from '../src/cube.mjs';

const SLOTS = {
  FR: { name: 'FR', c: C.CORNER.DFR, e: C.EDGE.FR },
  FL: { name: 'FL', c: C.CORNER.DLF, e: C.EDGE.FL },
  BL: { name: 'BL', c: C.CORNER.DBL, e: C.EDGE.BL },
  BR: { name: 'BR', c: C.CORNER.DRB, e: C.EDGE.BR },
};
const CORNER_NAME = Object.fromEntries(Object.entries(C.CORNER).map(([k, v]) => [v, k]));
const EDGE_NAME = Object.fromEntries(Object.entries(C.EDGE).map(([k, v]) => [v, k]));
const isRot = (t) => 'xyz'.includes(t[0]);
const WIDE = 'rulbfd';
const htmOf = (toks) => toks.reduce((a, t) => a + (isRot(t) ? 0 : 1), 0);

const raw = JSON.parse(fs.readFileSync('data/f2l-algs.json', 'utf8'));

function affectedSlots(alg) {
  const st = C.applyAlg(C.solvedState(), alg);
  const out = [];
  for (const s of Object.values(SLOTS)) {
    const cMoved = st.cpos[s.c] !== s.c || st.crot[s.c] !== 0;
    const eMoved = st.epos[s.e] !== s.e || st.erot[s.e] !== 0;
    if (cMoved || eMoved) out.push(s.name);
  }
  return out;
}

const all = [];
let bad = 0;
for (const r of raw) {
  const slot = SLOTS[r.slot];
  if (!slot) { bad++; continue; }
  const full = ((r.preAuf ? r.preAuf + ' ' : '') + r.alg).trim();
  const toks = full.split(' ').filter(Boolean);
  let affected = [];
  try { affected = affectedSlots(full); } catch { bad++; continue; }
  const target = slot.name;
  const extra = affected.filter((s) => s !== target);
  // empty-slot variants are annotated in the sheet (e.g. "(FL empty)"); the parsed
  // "unsolved" field carries exactly those annotations.
  const emptySlots = [...new Set(
    (r.unsolved || '').split(',').map((s) => s.trim()).filter((s) => s && s !== target)
  )].sort();
  const isSolved = (() => {
    try {
      const st = C.applyAlg(C.solvedState(), full);
      return C.isSolved(st);
    } catch { return false; }
  })();
  all.push({
    id: all.length,
    page: r.group || '',
    slot: target,
    targetPair: { corner: CORNER_NAME[slot.c], edge: EDGE_NAME[slot.e] },
    preAuf: r.preAuf || '',
    alg: r.alg,
    full,
    htm: htmOf(toks),
    affectedSlots: affected,
    emptySlots,
    isEmptySlotAlg: emptySlots.length > 0,
    notes: r.notes || '',
    _solvesCube: isSolved,
  });
}

const main = all.filter((x) => !x.isEmptySlotAlg);
const empty = all.filter((x) => x.isEmptySlotAlg);

fs.writeFileSync('data/f2l.json', JSON.stringify({
  source: 'D:/Cube/ALGS/Full F2L Algs/Full F2L Algs.docx',
  total: all.length,
  bySlot: Object.fromEntries(Object.keys(SLOTS).map((s) => [s, all.filter((x) => x.slot === s).length])),
  formulas: all,
}, null, 1));

fs.writeFileSync('data/f2l-empty-slot.json', JSON.stringify({
  source: 'D:/Cube/ALGS/Full F2L Algs/Full F2L Algs.docx',
  description: '空槽解法：执行时需要额外槽位为空（affectedSlots 里除目标槽外的那些）',
  total: empty.length,
  formulas: empty,
}, null, 1));

const emptyBySlotCount = {};
for (const e of empty) {
  const k = `${e.slot}<-${e.emptySlots.join('+')}`;
  emptyBySlotCount[k] = (emptyBySlotCount[k] || 0) + 1;
}
console.log(`total ${all.length} | normal ${main.length} | empty-slot ${empty.length} | skipped ${bad}`);
console.log('by slot:', JSON.stringify(Object.fromEntries(Object.keys(SLOTS).map((s) => [s, all.filter((x) => x.slot === s).length]))));
console.log('empty-slot combos:', JSON.stringify(emptyBySlotCount));
const clean = all.filter((x) => x.affectedSlots.length === 1 && x.affectedSlots[0] === x.slot).length;
console.log('algs that touch ONLY their target slot:', clean);
console.log('sample:', JSON.stringify(all[0]));
