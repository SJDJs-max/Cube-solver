// Case-based F2L JSON: one entry per docx CELL (a case), with its formulas inside.
// Layout: 16 cells per page (8 left + 8 right, split top/bottom -> 4 groups of 4),
// slot cycles FR,FL,BL,BR down each group => exactly 4 cells per page per slot.
import fs from 'node:fs';
import * as C from '../src/cube.mjs';

const ORDER = ['FR', 'FL', 'BL', 'BR'];
const SLOTS = {
  FR: { c: C.CORNER.DFR, e: C.EDGE.FR },
  FL: { c: C.CORNER.DLF, e: C.EDGE.FL },
  BL: { c: C.CORNER.DBL, e: C.EDGE.BL },
  BR: { c: C.CORNER.DRB, e: C.EDGE.BR },
};
const CN = Object.fromEntries(Object.entries(C.CORNER).map(([k, v]) => [v, k]));
const EN = Object.fromEntries(Object.entries(C.EDGE).map(([k, v]) => [v, k]));
const isRot = (t) => 'xyz'.includes(t[0]);
const TOKEN = /^[URFDLBMESxyzurfdlbw](2'|'2|2|')?$/;

const rows = JSON.parse(fs.readFileSync('data/f2l-rows.json', 'utf8'));
const pages = Array.isArray(rows) ? rows : (rows.pages || []);

const norm = (s) => s.replace(/[’‘′]/g, "'").replace(/([URFDLBMESxyzurfdlbw])'2/g, "$12").replace(/([URFDLBMESxyzurfdlbw])2'/g, "$12").replace(/\s+/g, ' ').trim();
function algsOf(text) {
  const out = [];
  let empty = [];
  for (const line of String(text).split(/\r?\n/)) {
    let s = norm(line);
    if (!s) continue;
    const em = /[(（]\s*([A-Z]{2})\s*empty\s*[)）]/gi;
    let m;
    while ((m = em.exec(s))) empty.push(m[1].toUpperCase());
    s = s.replace(em, ' ');
    let pre = '';
    const am = /^\[\s*([^\]]+)\s*\]\s*/.exec(s);
    if (am) { pre = norm(am[1]); s = s.slice(am[0].length); }
    s = s.replace(/[(（][^)）]*[)）]/g, ' ').replace(/=[^\s]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) continue;
    const toks = s.split(' ').filter(Boolean);
    if (!toks.every((t) => TOKEN.test(t))) continue;
    out.push({ preAuf: pre, alg: s, full: (pre ? pre + ' ' : '') + s });
  }
  return { algs: out, empty: [...new Set(empty.sort())] };
}
function affected(alg) {
  const st = C.applyAlg(C.solvedState(), alg);
  const r = [];
  for (const [n, s] of Object.entries(SLOTS)) {
    if (st.cpos[s.c] !== s.c || st.crot[s.c] !== 0 || st.epos[s.e] !== s.e || st.erot[s.e] !== 0) r.push(n);
  }
  return r;
}

const cases = [];
for (const pg of pages) {
  for (const cell of (pg.cells || [])) {
    const row = Number(cell.row) || 1;
    const col = Number(cell.col) || 1;
    const slot = ORDER[(row - 1) % 4];
    const s = SLOTS[slot];
    const { algs, empty } = algsOf(cell.text || '');
    const blank = !String(cell.text || '').trim();
    cases.push({
      id: cases.length,
      page: pg.title || '', pageNo: pg.page, row, col, slot,
      targetPair: { corner: CN[s.c], edge: EN[s.e] },
      emptySlots: empty,
      isEmptySlotAlg: empty.length > 0,
      pairAlreadySolved: blank,
      algs: algs.map((a) => ({
        ...a,
        htm: a.full.split(' ').reduce((x, t) => x + (isRot(t) ? 0 : 1), 0),
        affectedSlots: affected(a.full),
      })),
    });
  }
}

const bySlot = Object.fromEntries(ORDER.map((x) => [x, cases.filter((c) => c.slot === x).length]));
fs.writeFileSync('data/f2l.json', JSON.stringify({
  source: 'D:/Cube/ALGS/Full F2L Algs/Full F2L Algs.docx',
  layoutRule: 'per page 16 cells: left rows1-4 / left rows5-8 / right rows1-4 / right rows5-8; slot = [FR,FL,BL,BR][(row-1)%4]',
  totalCases: cases.length,
  bySlot,
  cases,
}, null, 1));

const emptyCases = cases.filter((c) => c.isEmptySlotAlg);
fs.writeFileSync('data/f2l-empty-slot.json', JSON.stringify({
  source: 'D:/Cube/ALGS/Full F2L Algs/Full F2L Algs.docx',
  description: 'cases whose formulas require another slot to be empty',
  total: emptyCases.length,
  cases: emptyCases,
}, null, 1));

console.log(`cases ${cases.length} | formulas ${cases.reduce((a, c) => a + c.algs.length, 0)}`);
console.log('bySlot:', JSON.stringify(bySlot));
console.log('empty-slot cases:', emptyCases.length, '| pairAlreadySolved:', cases.filter((c) => c.pairAlreadySolved).length);
