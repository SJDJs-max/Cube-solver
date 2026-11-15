// FINAL ZBLS merge.
//  base  = user's strict-cell sheets (one cell = one formula)
//  extra = Masahiro FR / FL sheets, matched by case key
//  key   = pair (corner/edge pos+orient) + SORTED list of (pos, up) of the four
//          top-colour edges  (their permutation is irrelevant)
//  AUF   = captured from a leading [U]/[U2]/[U'] or (U)/(U2)/(U') and stored separately
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';

const WIDE = 'rulbfd';
const isRot = (t) => 'xyz'.includes(t[0]);
const htmOf = (toks) => toks.reduce((a, t) => a + (isRot(t) ? 0 : (WIDE.includes(t[0]) || 'MES'.includes(t[0]) ? 2 : 1)), 0);
const TOP_N = [0, 1, 0];
const topUp = (st, p) => { const m = C.ROT24[st.erot[p]]; return m[1][0] * TOP_N[0] + m[1][1] * TOP_N[1] + m[1][2] * TOP_N[2] === 1; };
const SLOT = { FR: { c: C.CORNER.DFR, e: C.EDGE.FR }, FL: { c: C.CORNER.DLF, e: C.EDGE.FL } };
function caseKey(st, slot) {
  const s = SLOT[slot];
  let k = `${st.cpos[s.c]}:${st.crot[s.c]}|${st.epos[s.e]}:${st.erot[s.e]}`;
  const parts = [];
  for (let i = 0; i < 4; i++) parts.push(`${st.epos[i]}:${topUp(st, i) ? 1 : 0}`);
  parts.sort();
  return k + '|' + parts.join(',');
}
const TOKEN = /^[URFDLBMESxyzurfdlbw](2'|'2|2|')?$/;
const NOTE = /We can use|recently added|EO\s*=|[Cc]opied from|★|images|If you want|Puer|Twan|learning|recommend|color|This sheet/i;
function toAlg(text) {
  if (NOTE.test(String(text))) return null;
  let t = String(text).replace(/=[^\s]+/g, ' ').replace(/\s+/g, ' ').trim();
  // 1) leading AUF in [] or ()  2) then strip the remaining parenthesised notes
  let auf = '';
  let m = /^\[\s*(U2|U'|U)\s*\]\s*/.exec(t) || /^[(（]\s*(U2|U'|U)\s*[)）]\s*/.exec(t);
  if (m) { auf = m[1]; t = t.slice(m[0].length); }
  t = t.replace(/[(（][^)）]*[)）]/g, ' ').replace(/\s+/g, ' ').trim();
  const core = normalizeAlg(t);
  if (!core) return null;
  const toks = core.split(' ');
  if (toks.length < 2 || !toks.every((x) => TOKEN.test(x))) return null;
  return { auf, core, full: (auf ? auf + ' ' : '') + core };
}
const preOf = (alg) => C.applyAlg(C.solvedState(), C.invertAlg(alg));
const mk = (rec, source, extra) => {
  const toks = rec.core.split(' ');
  return { auf: rec.auf, alg: rec.core, htm: htmOf(toks), mcc: +algSpeed(rec.full).toFixed(2), rot: toks.filter(isRot).length, source, ...extra };
};
function rowsOf(file) {
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.startsWith('=== TABLE') || !line.trim()) continue;
    const uniq = [];
    for (const c of line.split(' | ').map((x) => x.trim())) if (c && !uniq.includes(c)) uniq.push(c);
    out.push(uniq);
  }
  return out;
}

const BASES = { FR: 'data/ZBLS_FR_V2_docx.txt', FL: 'data/zbls-fl-raw.txt' };
const MASA = { FR: 'data/ZBLS_for_FR_Masahiro_docx.txt', FL: 'data/ZBLS_for_FL_Masahiro_docx.txt' };

for (const slot of ['FR', 'FL']) {
  const cases = new Map();
  let cells = 0;
  for (const row of rowsOf(BASES[slot])) for (const cell of row) {
    const rec = toAlg(cell);
    if (!rec) continue;
    cells++;
    let key;
    try { key = caseKey(preOf(rec.full), slot); } catch { continue; }
    if (!cases.has(key)) cases.set(key, { slot, key, algs: [] });
    const c = cases.get(key);
    if (!c.algs.some((a) => a.alg === rec.core && a.auf === rec.auf)) c.algs.push(mk(rec, 'user'));
  }
  const index = new Map([...cases.values()].map((c) => [c.key, c]));

  let total = 0, matched = 0, unmatched = 0;
  const missed = [];
  const allMissed = [];
  for (const row of rowsOf(MASA[slot])) for (const cell of row) {
    for (const piece of cell.split(/\s*\/\s*|\n+/)) {
      const rec = toAlg(piece);
      if (!rec) continue;
      total++;
      let hit = null, needAuf = 0;
      for (const d of [0, 1, 2, 3]) {
        const p = C.cloneState(preOf(rec.full));
        for (let j = 0; j < d; j++) C.applyMove(p, C.MOVES.get('U'));
        const k = caseKey(p, slot);
        if (index.has(k)) { hit = index.get(k); needAuf = d; break; }
      }
      if (hit) {
        if (!hit.algs.some((a) => a.alg === rec.core && a.auf === rec.auf)) hit.algs.push(mk(rec, 'masahiro', { needAuf }));
        matched++;
      } else { unmatched++; if (missed.length < 4) missed.push(rec.full); allMissed.push({ slot, cell: rec.full, core: rec.core, auf: rec.auf }); }
    }
  }
  const out = [...index.values()].map((c) => ({ ...c, algs: c.algs.sort((a, b) => a.rot - b.rot || a.mcc - b.mcc || a.htm - b.htm) }));
  const dist = {};
  for (const c of out) dist[c.algs.length] = (dist[c.algs.length] || 0) + 1;
  fs.writeFileSync(`data/zbls-${slot.toLowerCase()}-merged.json`, JSON.stringify({ cells, cases: out.length, merged: { total, matched, unmatched }, data: out }, null, 1));
  console.log(`[${slot}] cells ${cells} -> cases ${out.length} | Masahiro ${total}: matched ${matched} (${(100 * matched / total).toFixed(1)}%), unmatched ${unmatched}`);
  console.log(`[${slot}] per-case algs ${JSON.stringify(dist)}`);
  fs.writeFileSync(`data/zbls-unmatched-${slot.toLowerCase()}.json`, JSON.stringify(allMissed, null, 1));
  if (missed.length) console.log(`[${slot}] missed e.g.: ${missed.join(' ; ')}`);
}
