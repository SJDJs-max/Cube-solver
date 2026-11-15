// Merge three new ZBLS sheets into per-case datasets (FR and FL).
// Inputs: text dumps produced by tools/docx-dump.py
//   data/ZBLS_for_FR_Masahiro_docx.txt  (FR)
//   data/ZBLS_FR_V2_docx.txt            (FR)
//   data/ZBLS_for_FL_Masahiro_docx.txt  (FL)
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';

const WIDE = 'rulbfd';
const isRot = (t) => 'xyz'.includes(t[0]);
const htmOf = (toks) => toks.reduce((a, t) => a + (isRot(t) ? 0 : (WIDE.includes(t[0]) || 'MES'.includes(t[0]) ? 2 : 1)), 0);

const TOP_N = [0, 1, 0];
const topUp = (st, piece) => {
  const m = C.ROT24[st.erot[piece]];
  return m[1][0] * TOP_N[0] + m[1][1] * TOP_N[1] + m[1][2] * TOP_N[2] === 1;
};
const SLOT = { FR: { c: C.CORNER.DFR, e: C.EDGE.FR }, FL: { c: C.CORNER.DLF, e: C.EDGE.FL } };
function caseKey(st, slot) {
  const s = SLOT[slot];
  let k = `${st.cpos[s.c]}:${st.crot[s.c]}|${st.epos[s.e]}:${st.erot[s.e]}`;
  for (let i = 0; i < 4; i++) k += `|${topUp(st, i) ? 1 : 0}`;
  return k;
}

const TOKEN = /^[URFDLBMESxyzurfdlbw](2'|'2|2|')?$/;
function extractAlgs(text) {
  const out = [];
  for (const rawLine of text.split(/\r?\n/)) {
    if (rawLine.startsWith('=== TABLE')) continue;
    for (const cell of rawLine.split(' | ')) {
      for (const piece of cell.split(/\s*\/\s*|\n+/)) {
        let s = piece.trim();
        if (!s) continue;
        // drop annotations like "=vhls", "※...", parenthesised notes
        s = s.replace(/[(（][^)）]*[)）]/g, ' ').replace(/=[^\s]+/g, ' ').replace(/[★☆※#].*/g, ' ');
        // leading AUF marker like [U] [U'] [U2]
        let pre = '';
        const m = /^\[\s*(U2|U'|U)\s*\]\s*/.exec(s);
        if (m) { pre = m[1]; s = s.slice(m[0].length); }
        s = s.replace(/\s+/g, ' ').trim();
        if (!s) continue;
        const toks = s.split(' ');
        if (toks.length < 2) continue;
        if (!toks.every((t) => TOKEN.test(t))) continue;
        const alg = normalizeAlg((pre ? pre + ' ' : '') + s);
        if (alg.split(' ').length < 2) continue;
        out.push(alg);
      }
    }
  }
  return out;
}

const SOURCES = [
  { file: 'data/ZBLS_for_FR_Masahiro_docx.txt', slot: 'FR', name: 'masahiro-fr' },
  { file: 'data/ZBLS_FR_V2_docx.txt', slot: 'FR', name: 'fr-v2' },
  { file: 'data/ZBLS_for_FL_Masahiro_docx.txt', slot: 'FL', name: 'masahiro-fl' },
];

const store = { FR: new Map(), FL: new Map() };
const stats = { FR: { raw: 0, ok: 0, bad: 0 }, FL: { raw: 0, ok: 0, bad: 0 } };
const badSamples = [];

for (const src of SOURCES) {
  if (!fs.existsSync(src.file)) { console.log('missing', src.file); continue; }
  const algs = extractAlgs(fs.readFileSync(src.file, 'utf8'));
  console.log(`${src.name}: extracted ${algs.length} algs`);
  for (const alg of algs) {
    stats[src.slot].raw++;
    let pre;
    try { pre = C.applyAlg(C.solvedState(), C.invertAlg(alg)); } catch { stats[src.slot].bad++; continue; }
    const after = C.applyAlg(C.cloneState(pre), alg);
    let ok = true;
    for (let i = 4; i < 8; i++) if (after.cpos[i] !== i || after.crot[i] !== 0) ok = false;
    for (let i = 4; i < 12; i++) if (after.epos[i] !== i || after.erot[i] !== 0) ok = false;
    for (let i = 0; i < 4; i++) if (C.edgeOri(after, i) !== 0) ok = false;
    if (!ok) { stats[src.slot].bad++; if (badSamples.length < 5) badSamples.push({ src: src.name, alg }); continue; }
    // AUF-canonical case key: rotate the U layer so the key is the smallest of the 4
    let bestKey = null, bestAuf = 0;
    for (let k = 0; k < 4; k++) {
      const pk = C.cloneState(pre);
      for (let j = 0; j < k; j++) C.applyMove(pk, C.MOVES.get('U'));
      const kk = caseKey(pk, src.slot);
      if (bestKey === null || kk < bestKey) { bestKey = kk; bestAuf = k; }
    }
    const map = store[src.slot];
    if (!map.has(bestKey)) map.set(bestKey, { slot: src.slot, key: bestKey, algs: [], sources: new Set() });
    const entry = map.get(bestKey);
    entry.sources.add(src.name);
    if (!entry.algs.some((a) => a.alg === alg)) {
      const toks = alg.split(' ');
      entry.algs.push({ alg, auf: bestAuf, htm: htmOf(toks), mcc: +algSpeed(alg).toFixed(2), rot: toks.filter(isRot).length, source: src.name });
    }
    stats[src.slot].ok++;
  }
}

for (const slot of ['FR', 'FL']) {
  const cases = [...store[slot].values()].map((c) => ({
    slot: c.slot, key: c.key, sources: [...c.sources],
    algs: c.algs.sort((a, b) => a.rot - b.rot || a.mcc - b.mcc || a.htm - b.htm),
  }));
  const dist = {};
  for (const c of cases) dist[c.algs.length] = (dist[c.algs.length] || 0) + 1;
  const out = `data/zbls-${slot.toLowerCase()}-merged.json`;
  fs.writeFileSync(out, JSON.stringify({ generatedFrom: SOURCES.filter((s) => s.slot === slot).map((s) => s.name), cases }, null, 1));
  console.log(`\n[${slot}] raw ${stats[slot].raw}, valid ${stats[slot].ok}, rejected ${stats[slot].bad}`);
  console.log(`[${slot}] distinct cases: ${cases.length}, algs: ${cases.reduce((a, c) => a + c.algs.length, 0)}`);
  console.log(`[${slot}] algs-per-case:`, JSON.stringify(dist));
  console.log(`[${slot}] -> ${out}`);
}
if (badSamples.length) console.log('\nrejected samples:', JSON.stringify(badSamples, null, 1));
