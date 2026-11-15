// Build the generic F2L JSON from the docx dump (page/row/col preserved).
// slot = [FR,FL,BL,BR][(row-1) % 4]   (vertical order, four per group, per the author)
import fs from 'node:fs';
import * as C from '../src/cube.mjs';

const SLOT_ORDER = ['FR', 'FL', 'BL', 'BR'];
const SLOTS = {
  FR: { c: C.CORNER.DFR, e: C.EDGE.FR },
  FL: { c: C.CORNER.DLF, e: C.EDGE.FL },
  BL: { c: C.CORNER.DBL, e: C.EDGE.BL },
  BR: { c: C.CORNER.DRB, e: C.EDGE.BR },
};
const CORNER_NAME = Object.fromEntries(Object.entries(C.CORNER).map(([k, v]) => [v, k]));
const EDGE_NAME = Object.fromEntries(Object.entries(C.EDGE).map(([k, v]) => [v, k]));
const isRot = (t) => 'xyz'.includes(t[0]);
const MOVE = /^[URFDLBMESxyzurfdlbw](2'|'2|2|')?$/;

const rows = JSON.parse(fs.readFileSync('data/f2l-rows.json', 'utf8'));
const pages = Array.isArray(rows) ? rows : (rows.pages || []);

function splitFormulas(text) {
  return String(text).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}
function parseOne(line) {
  let s = line;
  let empty = [];
  const em = /[(（]\s*([A-Z]{2})\s*empty\s*[)）]/gi;
  let m;
  while ((m = em.exec(s))) empty.push(m[1].toUpperCase());
  s = s.replace(em, ' ');
  let preAuf = '';
  const am = /^\[\s*([^\]]+)\s*\]\s*/.exec(s);
  if (am) { preAuf = am[1].trim(); s = s.slice(am[0].length); }
  s = s.replace(/[(（][^)）]*[)）]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const toks = s.split(' ');
  if (!toks.every((t) => MOVE.test(t))) return null;
  return { preAuf, alg: s, empty: [...new Set(empty.sort())] };
}
function affected(alg) {
  const st = C.applyAlg(C.solvedState(), alg);
  const out = [];
  for (const [name, s] of Object.entries(SLOTS)) {
    if (st.cpos[s.c] !== s.c || st.crot[s.c] !== 0 || st.epos[s.e] !== s.e || st.erot[s.e] !== 0) out.push(name);
  }
  return out;
}

const all = [];
let rejected = 0;
for (const pg of pages) {
  for (const cell of (pg.cells || [])) {
    const row = Number(cell.row) || 1;
    const col = Number(cell.col) || 1;
    const slot = SLOT_ORDER[(row - 1) % 4];
    if (/^[\/／—-]+$/.test(String(cell.text || '').trim())) {
      const s0 = SLOTS[slot];
      all.push({
        id: all.length, page: pg.title || pg.page || '', pageNo: pg.page, row, col, slot,
        targetPair: { corner: CORNER_NAME[s0.c], edge: EDGE_NAME[s0.e] },
        preAuf: '', alg: '', full: '', htm: 0, affectedSlots: [], emptySlots: [],
        isEmptySlotAlg: false, containsPair: true, blue: !!cell.blue, pairAlreadySolved: true,
      });
      continue;
    }
    const rawLines = String(cell.text || '').split(/\r?\n|\s\/\s/);
    if (!String(cell.text || '').trim()) {
      const s1 = SLOTS[slot];
      all.push({
        id: all.length, page: pg.title || pg.page || '', pageNo: pg.page, row, col, slot,
        targetPair: { corner: CORNER_NAME[s1.c], edge: EDGE_NAME[s1.e] },
        preAuf: '', alg: '', full: '', htm: 0, affectedSlots: [], emptySlots: [],
        isEmptySlotAlg: false, containsPair: true, blue: !!cell.blue, pairAlreadySolved: true,
      });
      continue;
    }
    for (const line of rawLines) {
      const p = parseOne(String(line).replace(/=[^\s]+/g, ' '));
      if (!p) { rejected++; continue; }
      const full = ((p.preAuf ? p.preAuf + ' ' : '') + p.alg).trim();
      let aff;
      try { aff = affected(full); } catch { rejected++; continue; }
      const s = SLOTS[slot];
      all.push({
        id: all.length,
        page: pg.title || pg.page || '',
        pageNo: pg.page,
        row, col,
        slot,
        targetPair: { corner: CORNER_NAME[s.c], edge: EDGE_NAME[s.e] },
        preAuf: p.preAuf,
        alg: p.alg,
        full,
        htm: full.split(' ').filter(Boolean).reduce((a, t) => a + (isRot(t) ? 0 : 1), 0),
        affectedSlots: aff,
        emptySlots: p.empty,
        isEmptySlotAlg: p.empty.length > 0,
        containsPair: aff.includes(slot),
        blue: !!cell.blue,
      });
    }
  }
}

const empty = all.filter((x) => x.isEmptySlotAlg);
fs.writeFileSync('data/f2l.json', JSON.stringify({
  source: 'D:/Cube/ALGS/Full F2L Algs/Full F2L Algs.docx',
  layoutRule: 'slot = [FR,FL,BL,BR][(row-1) % 4]',
  total: all.length,
  bySlot: Object.fromEntries(SLOT_ORDER.map((s) => [s, all.filter((x) => x.slot === s).length])),
  formulas: all,
}, null, 1));
fs.writeFileSync('data/f2l-empty-slot.json', JSON.stringify({
  source: 'D:/Cube/ALGS/Full F2L Algs/Full F2L Algs.docx',
  description: '标注了 "(XX empty)" 的解法：执行时 XX 槽必须为空',
  total: empty.length,
  formulas: empty,
}, null, 1));

console.log(`pages ${pages.length} | formulas ${all.length} | rejected ${rejected}`);
console.log('bySlot:', JSON.stringify(Object.fromEntries(SLOT_ORDER.map((s) => [s, all.filter((x) => x.slot === s).length]))));
console.log('empty-slot:', empty.length);
console.log('formulas whose replay touches their own target slot:', all.filter((x) => x.containsPair).length, '/', all.length);
console.log('sample:', JSON.stringify(all[0]));
