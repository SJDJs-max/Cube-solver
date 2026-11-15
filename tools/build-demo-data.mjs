// Build the demo dataset: ZBLL / ZBLS tables + F2L macro library, all state-keyed.
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { normalizeAlg, algSpeed } from './mcc.mjs';
import { htmOf } from '../src/solver.mjs';

const SLOTS = [
  { name: 'FR', c: C.CORNER.DFR, e: C.EDGE.FR },
  { name: 'FL', c: C.CORNER.DLF, e: C.EDGE.FL },
  { name: 'BL', c: C.CORNER.DBL, e: C.EDGE.BL },
  { name: 'BR', c: C.CORNER.DRB, e: C.EDGE.BR },
];
const CROSS = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
const pairSolved = (st, s) => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0;
const crossDone = (st) => CROSS.every((e) => st.epos[e] === e && st.erot[e] === 0);
const pairKey = (st, s) => `${st.cpos[s.c]}:${st.crot[s.c]}|${st.epos[s.e]}:${st.erot[s.e]}`;
const mcc = (alg) => { try { const v = algSpeed(normalizeAlg(alg)); return Number.isFinite(v) ? +v.toFixed(2) : null; } catch { return null; } };

const out = { zbll: {}, zbls: { fr: {}, fl: {} }, f2l: [] };
const seen = new Set();

let DBG = { calls: 0, cross: 0, pair: 0, dup: 0, ok: 0 };
function addF2L(algRaw, slotIdx, reqMask, source, emptySlots = []) {
  DBG.calls++;
  const alg = normalizeAlg(algRaw);
  if (!alg) return false;
  let pre;
  try { pre = C.applyAlg(C.solvedState(), C.invertAlg(alg)); } catch { return false; }
  if (!crossDone(pre)) { DBG.cross++; return false; }                 // must preserve the cross
  if (pairSolved(pre, SLOTS[slotIdx])) { DBG.pair++; return false; }  // pair must be unsolved before the alg
  const key = pairKey(pre, SLOTS[slotIdx]);
  const mk = `${slotIdx}|${key}|${alg}`;
  if (seen.has(mk)) {
    if (emptySlots.length) { const existing = out.f2l.find(x => x.slot === slotIdx && x.key === key && x.alg === alg); if (existing) existing.emptySlots = emptySlots; }
    DBG.dup++; return false;
  }
  DBG.ok++;
  seen.add(mk);
  let req = 0;
  for (let s = 0; s < 4; s++) if (!pairSolved(pre, SLOTS[s])) req |= 1 << s;
  req &= ~(1 << slotIdx);
  out.f2l.push({ slot: slotIdx, key, alg, htm: htmOf(alg.split(' ')), mcc: mcc(alg), req, source, emptySlots });
  return true;
}

// ---- 1. the 42-page doc ----
const pages = JSON.parse(fs.readFileSync('data/f2l-rows.json', 'utf8'));
const ORDER = [0, 1, 2, 3];
let docCount = 0;
for (const p of pages) {
  for (const cell of p.cells) {
    const slot = ORDER[(cell.row - 1) % 4];
    for (const piece of cell.text.split(/\s*\/\s*|\n+/)) {
      let alg = piece.replace(/\([^)]*\)/g, ' ').trim();
      const m = /^\[(U2|U'|U)\]\s*/.exec(alg);
      if (m) alg = m[1] + ' ' + alg.slice(m[0].length);
      if (addF2L(alg, slot, 0, 'doc')) docCount++;
    }
  }
}
const emptyCases = JSON.parse(fs.readFileSync('data/f2l-empty-slot.json', 'utf8'));
for (const c of emptyCases.cases) {
  const slot = SLOTS.findIndex(s => s.name === c.slot);
  const empty = c.emptySlots.map(name => SLOTS.findIndex(s => s.name === name)).filter(i => i >= 0 && i !== slot);
  if (slot < 0 || !empty.length) continue;
  for (const a of c.algs) addF2L(a.full, slot, 0, 'empty-slot', empty);
}
// ---- 2. multi-slotting sets ----
console.log('DBG', JSON.stringify(DBG));
const multiDir = 'D:/Cube/ALGS/multi slotting';
let multiCount = 0;
for (const [file, slotIdx] of [['2+BR/2+BR.txt', 3], ['2+BL/2+BL.txt', 2], ['2+FL/2+FL.txt', 1]]) {
  const p = `${multiDir}/${file}`;
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const alg = normalizeAlg(line.trim());
    if (!alg) continue;
    try {
      const pre = C.applyAlg(C.solvedState(), C.invertAlg(alg));
      if (!crossDone(pre)) continue;
      // register under every pair it solves (usually two)
      for (let s = 0; s < 4; s++) if (!pairSolved(pre, SLOTS[s]) && pairKey(pre, SLOTS[s])) { if (addF2L(alg, s, 0, 'multi')) multiCount++; }
    } catch { /* skip */ }
  }
}

// ---- 3. LL tables (already state-keyed) ----
for (const [file, key] of [['data/tables/zbll.json', 'zbll']]) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [k, list] of Object.entries(raw)) {
    out[key][k] = list.map((a) => ({ alg: a.alg, htm: htmOf(a.alg.split(' ')), mcc: a.mcc ?? mcc(a.alg), caseId: a.caseId, rank: a.rank, preference: a.preference, memberOrder: a.memberOrder, groupRank: a.groupRank, tagCount: a.tagCount, votes: a.votes, jujuRank: a.jujuRank, selectionRule: a.selectionRule }));
  }
}
for (const [file, key] of [['data/tables/zbls-fr.json', 'fr'], ['data/tables/zbls-fl.json', 'fl']]) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [k, list] of Object.entries(raw)) {
    out.zbls[key][k] = list.map((a) => ({ alg: a.alg, htm: htmOf(a.alg.split(' ')), mcc: a.mcc ?? mcc(a.alg), caseId: a.caseId }));
  }
}

fs.mkdirSync('web/public', { recursive: true });
fs.writeFileSync('web/public/data.json', JSON.stringify(out));
const size = fs.statSync('web/public/data.json').size;
console.log(`f2l macros: ${out.f2l.length} (doc ${docCount}, multi ${multiCount})`);
console.log(`zbll states: ${Object.keys(out.zbll).length}, zbls fr ${Object.keys(out.zbls.fr).length}, fl ${Object.keys(out.zbls.fl).length}`);
console.log(`wrote web/public/data.json (${(size / 1024).toFixed(0)} KB)`);


