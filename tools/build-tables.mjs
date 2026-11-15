// Build state-keyed tables for ZBLL and ZBLS (FR + FL), validating every alg against its own
// pre-state.  Keys are exact cubie states, so case names / alg-sheet groupings are irrelevant.
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { normalizeAlg } from './mcc.mjs';
import { correctCenterOrientation } from '../src/centers.mjs';
import { rankZbllAlgorithms } from './zbll-preference.mjs';
import { htmOf } from '../src/solver.mjs';

function llKey(st) {
  const p = [];
  for (let i = 0; i < 4; i++) { const c = C.cornerAt(st, i); p.push(c, st.crot[c]); }
  for (let i = 0; i < 4; i++) { const e = C.edgeAt(st, i); p.push(e, st.erot[e]); }
  return p.join(',');
}
// Pair position/orientation and the location/direction of each U-colored edge sticker.
function pairKey(st, cPiece, ePiece) {
  return `${st.cpos[cPiece]}:${st.crot[cPiece]}|${st.epos[ePiece]}:${st.erot[ePiece]}|${C.topEdgeStickerKey(st)}`;
}
function f2lDone(st) {
  for (let i = 4; i < 8; i++) if (st.cpos[i] !== i || st.crot[i] !== 0) return false;
  for (let i = 4; i < 12; i++) if (st.epos[i] !== i || st.erot[i] !== 0) return false;
  return true;
}
function eoDone(st) {
  for (let i = 0; i < 4; i++) if (C.edgeOri(st, i) !== 0) return false;
  return true;
}

function buildSet(items, keyFn, verify, filter) {
  const map = new Map();
  let ok = 0, bad = 0, filtered = 0;
  for (const it of items) {
    let alg, st;
    try { alg = correctCenterOrientation(normalizeAlg(it.alg)); st = C.applyAlg(C.solvedState(), C.invertAlg(alg)); } catch { bad++; continue; }
    if (!verify(st, alg)) { bad++; continue; }
    if (filter && !filter(st)) { filtered++; continue; }
    // AUF expansion: state' = U^k(state) is solved by  U^{-k} + alg
    for (let k = 0; k < 4; k++) {
      const stk = C.cloneState(st);
      for (let j = 0; j < k; j++) C.applyMove(stk, C.MOVES.get('U'));
      const pre = ['', "U'", 'U2', 'U'][k];
      const algk = pre ? pre + ' ' + alg : alg;
      const kk = keyFn(stk);
      if (!map.has(kk)) map.set(kk, []);
      map.get(kk).push({ alg: algk, htm: htmOf(algk.split(' ')), caseId: it.caseId, rank: it.rank, preference: it.preference, memberOrder: it.memberOrder, groupRank: it.groupRank, tagCount: it.tagCount, votes: it.votes, jujuRank: it.jujuRank, selectionRule: it.selectionRule });
    }
    ok++;
  }
  return { map, ok, bad, filtered };
}

// ---------- ZBLL (EO solved, corners free) ----------
const zbllRaw = JSON.parse(fs.readFileSync('data/zbll-raw.json', 'utf8'));
const zbllItems = [];
for (const [caseId, list] of Object.entries(zbllRaw.cases)) {
  for (const a of rankZbllAlgorithms(list)) for (const rotation of ['', 'y', 'y2', "y'"]) {
    const alg = rotation ? `${rotation} ${a.alg} ${C.invertAlg(rotation)}` : a.alg;
    zbllItems.push({ alg, htm: a.n, caseId, rank: a.rank, preference: a.preference, memberOrder: a.memberOrder, groupRank: a.groupRank, tagCount: a.tagCount, votes: a.votes, jujuRank: a.jujuRank, selectionRule: a.selectionRule });
  }
}
const zbll = buildSet(
  zbllItems,
  (st) => llKey(st),
  (st, alg) => f2lDone(st) && C.isSolved(C.applyAlg(C.cloneState(st), alg)),
  (st) => eoDone(st),
);
for (const list of zbll.map.values()) list.sort((a, b) => a.preference - b.preference || a.memberOrder - b.memberOrder || a.rank - b.rank);

// ---------- ZBLS FR / FL ----------
function zblsSet(items, cPiece, ePiece) {
  return buildSet(
    items,
    (st) => pairKey(st, cPiece, ePiece),
    (st, alg) => { const a = C.applyAlg(C.cloneState(st), alg); return f2lDone(a) && eoDone(a); },
  );
}
const frRaw = JSON.parse(fs.readFileSync('data/zbls-fr.json', 'utf8'));
const frItems = [];
for (const c of frRaw.cases) for (const a of c.algs) frItems.push({ alg: a.alg, htm: a.htm, mcc: a.mcc, caseId: c.name || c.id });
const frMerged = JSON.parse(fs.readFileSync('data/zbls-fr-merged.json', 'utf8'));
for (const c of frMerged.data) for (const a of c.algs) frItems.push({ alg: [a.auf, a.alg].filter(Boolean).join(' '), caseId: `merged-FR-${c.key}` });
const fr = zblsSet(frItems, C.CORNER.DFR, C.EDGE.FR);

const flRaw = JSON.parse(fs.readFileSync('data/zbls-fl.json', 'utf8'));
const flItems = [];
for (const [caseId, algs] of Object.entries(flRaw.cases)) for (const a of algs) flItems.push({ alg: a, htm: null, caseId });
const flMerged = JSON.parse(fs.readFileSync('data/zbls-fl-merged.json', 'utf8'));
for (const c of flMerged.data) for (const a of c.algs) flItems.push({ alg: [a.auf, a.alg].filter(Boolean).join(' '), caseId: `merged-FL-${c.key}` });
const fl = zblsSet(flItems, C.CORNER.DLF, C.EDGE.FL);

const q = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(p * arr.length))];
function report(name, r) {
  const keys = [...r.map.keys()];
  const counts = keys.map((k) => r.map.get(k).length).sort((a, b) => a - b);
  const total = keys.reduce((s, k) => s + r.map.get(k).length, 0);
  console.log(`${name}: ok ${r.ok}, reject ${r.bad}, filtered ${r.filtered}, keys ${keys.length}, algs/key med ${q(counts, 0.5)}, max ${counts[counts.length - 1]}, total ${total}`);
}
report('ZBLL   ', zbll);
report('ZBLS-FR', fr);
report('ZBLS-FL', fl);

fs.mkdirSync('data/tables', { recursive: true });
const dump = (o) => Object.fromEntries(o.map.entries());
fs.writeFileSync('data/tables/zbll.json', JSON.stringify(dump(zbll)));
fs.writeFileSync('data/tables/zbls-fr.json', JSON.stringify(dump(fr)));
fs.writeFileSync('data/tables/zbls-fl.json', JSON.stringify(dump(fl)));
console.log('wrote data/tables/*.json');


