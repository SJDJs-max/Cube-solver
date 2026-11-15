// Split the FL sheet (19 groups x 16 algs) into per-case entries:
// case key = 4th pair (corner pos+orient, edge pos+orient) + the four TOP-COLOUR edges
// (piece identity) each with "is its top colour facing up".
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';

const WIDE = 'rulbfd';
const isRot = (t) => 'xyz'.includes(t[0]);
const htmOf = (toks) => toks.reduce((a, t) => a + (isRot(t) ? 0 : (WIDE.includes(t[0]) || 'MES'.includes(t[0]) ? 2 : 1)), 0);

const TOP_N = [0, 1, 0];
function topUp(st, piece) {
  const m = C.ROT24[st.erot[piece]];
  return m[1][0] * TOP_N[0] + m[1][1] * TOP_N[1] + m[1][2] * TOP_N[2] === 1;
}
const cornerTopUp = (st, piece) => {
  const m = C.ROT24[st.crot[piece]];
  // corner orientation: where does its U/D coloured sticker point
  const faces = C.CORNER_FACES[piece];
  const idx = faces.findIndex((f) => f === 'U' || f === 'D');
  const home = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] }[faces[idx]];
  const rn = [0, 1, 2].map((i) => m[i][0] * home[0] + m[i][1] * home[1] + m[i][2] * home[2]);
  return rn[1];
};
function caseKey(st, slot) {
  const s = slot === 'FR' ? { c: C.CORNER.DFR, e: C.EDGE.FR } : { c: C.CORNER.DLF, e: C.EDGE.FL };
  let k = `${st.cpos[s.c]}:${st.crot[s.c]}|${st.epos[s.e]}:${st.erot[s.e]}`;
  for (let i = 0; i < 4; i++) k += `|${topUp(st, i) ? 1 : 0}`;
  return k;
}
function pairName(st, slot) {
  const s = slot === 'FR' ? { c: C.CORNER.DFR, e: C.EDGE.FR } : { c: C.CORNER.DLF, e: C.EDGE.FL };
  return { cpos: st.cpos[s.c], crot: cornerTopUp(st, s.c), epos: st.epos[s.e], eo: C.edgeOri(st, s.e) };
}

const raw = JSON.parse(fs.readFileSync('data/zbls-fl.json', 'utf8'));
const cases = new Map();
let total = 0, rejected = 0;
const rejectedList = [];

for (const [group, algs] of Object.entries(raw.cases)) {
  for (const a of algs) {
    const alg = normalizeAlg(a);
    if (!alg) continue;
    let pre;
    try { pre = C.applyAlg(C.solvedState(), C.invertAlg(alg)); } catch { rejected++; rejectedList.push({ group, alg, why: 'parse' }); continue; }
    // validate: applying it to its own pre-state must give F2L + EO
    const after = C.applyAlg(C.cloneState(pre), alg);
    let f2lOk = true;
    for (let i = 4; i < 8; i++) if (after.cpos[i] !== i || after.crot[i] !== 0) f2lOk = false;
    for (let i = 4; i < 12; i++) if (after.epos[i] !== i || after.erot[i] !== 0) f2lOk = false;
    const eoOk = [0, 1, 2, 3].every((i) => C.edgeOri(after, i) === 0);
    if (!f2lOk || !eoOk) { rejected++; rejectedList.push({ group, alg, why: f2lOk ? 'eo' : 'f2l' }); continue; }
    const key = caseKey(pre, 'FL');
    if (!cases.has(key)) cases.set(key, { slot: 'FL', key, groups: new Set(), algs: [] });
    const entry = cases.get(key);
    entry.groups.add(group);
    const toks = alg.split(' ');
    entry.algs.push({ alg, htm: htmOf(toks), mcc: +algSpeed(alg).toFixed(2), rot: toks.filter(isRot).length, source: 'docx' });
    total++;
  }
}

const out = [...cases.values()].map((c) => ({
  slot: c.slot,
  key: c.key,
  groups: [...c.groups],
  algs: c.algs.sort((a, b) => a.rot - b.rot || a.mcc - b.mcc || a.htm - b.htm),
}));

fs.writeFileSync('data/zbls-fl-cases.json', JSON.stringify({ generatedFrom: 'ZBLS-FL.docx', cases: out }, null, 1));

const dist = {};
for (const c of out) dist[c.algs.length] = (dist[c.algs.length] || 0) + 1;
console.log(`input algs ${total + rejected} | accepted ${total} | rejected ${rejected}`);
console.log(`distinct FL cases: ${out.length}`);
console.log('algs-per-case distribution:', JSON.stringify(dist));
console.log('group overlap: cases built from >1 docx group:', out.filter((c) => c.groups.length > 1).length);
console.log('sample case:', JSON.stringify(out[0], null, 1).slice(0, 400));
if (rejected) console.log('rejected sample:', JSON.stringify(rejectedList.slice(0, 3)));
