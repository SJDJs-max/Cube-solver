import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { correctCenterOrientation, centersSolved } from '../src/centers.mjs';
import { normalizeAlg } from './mcc.mjs';

const f2l = st => [4, 5, 6, 7].every(i => st.cpos[i] === i && st.crot[i] === 0) && [4, 5, 6, 7, 8, 9, 10, 11].every(i => st.epos[i] === i && st.erot[i] === 0);
const oriKey = st => [0, 1, 2, 3].map(i => C.cornerOri(st, C.cornerAt(st, i))).concat([0, 1, 2, 3].map(i => C.edgeOri(st, C.edgeAt(st, i)))).join(',');
const llKey = st => { const a = []; for (let i = 0; i < 4; i++) { const c = C.cornerAt(st, i); a.push(c, st.crot[c]); } for (let i = 0; i < 4; i++) { const e = C.edgeAt(st, i); a.push(e, st.erot[e]); } return a.join(','); };
const cornerKey = st => { const a = []; for (let i = 0; i < 4; i++) { const c = C.cornerAt(st, i); a.push(c, st.crot[c]); } for (let i = 0; i < 4; i++) a.push(C.edgeOri(st, C.edgeAt(st, i))); return a.join(','); };
const slots = [{ c: C.CORNER.DFR, e: C.EDGE.FR }, { c: C.CORNER.DLF, e: C.EDGE.FL }, { c: C.CORNER.DBL, e: C.EDGE.BL }, { c: C.CORNER.DRB, e: C.EDGE.BR }];
const pairSolved = (st, s) => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0;
const lsKey = (st, s) => `${st.cpos[s.c]}:${st.crot[s.c]}|${st.epos[s.e]}:${st.erot[s.e]}|${C.topEdgeStickerKey(st)}|${[0, 1, 2, 3].map(i => { const m = C.ROT24[st.crot[i]]; return `${st.cpos[i]}:${m[0][1]},${m[1][1]},${m[2][1]}`; }).sort().join(';')}`;
const auf = ['', 'U', 'U2', "U'"];
const out = { oll: {}, pll: {} };
for (const kind of ['oll', 'pll']) {
  const raw = JSON.parse(fs.readFileSync(`resorce/scdb/scdb_3x3_${kind.toUpperCase()}.json`, 'utf8'));
  let accepted = 0, rejected = 0;
  for (const c of raw.cases) for (const entry of c.algorithms) {
    try {
      const base = correctCenterOrientation(normalizeAlg(entry.algorithm));
      for (const pre of auf) for (const post of kind === 'pll' ? auf : ['']) {
        const alg = [pre, base, post].filter(Boolean).join(' ');
        const state = C.applyAlg(C.solvedState(), C.invertAlg(alg));
        if (!centersSolved(alg) || !f2l(state) || !C.isSolved(C.applyAlg(C.cloneState(state), alg))) continue;
        if (kind === 'pll' && oriKey(state) !== '0,0,0,0,0,0,0,0') continue;
        const key = kind === 'oll' ? oriKey(state) : llKey(state);
        (out[kind][key] ||= []).push({ alg, caseId: c.name, votes: entry.votes || 0 });
        accepted++;
      }
    } catch { rejected++; }
  }
  for (const list of Object.values(out[kind])) list.sort((a, b) => b.votes - a.votes);
  console.log(`${kind}: ${Object.keys(out[kind]).length} states, ${accepted} entries, ${rejected} invalid algorithms`);
}
// Cases whose SCDB setup is wrong or duplicated (e.g. 1LLL 4 63 collided with
// 4 64): the verified replacement formula is supplied here.
const MANUAL = { onelll: { '1LLL 4 63': "U L F U' R U2 R2 U' F' U F R U' F' L'" } };
for (const [kind, filename] of [['coll', 'COLL'], ['ollcp', 'OLLCP'], ['onelll', '1LLL']]) {
  out[kind] = {};
  const raw = JSON.parse(fs.readFileSync(`resorce/scdb/scdb_3x3_${filename}.json`, 'utf8'));
  let accepted = 0, rejected = 0;
  for (const c of raw.cases) {
    const algorithms = (c.algorithms || []).slice();
    const manual = kind === 'onelll' ? MANUAL.onelll[c.name] : null;
    if (!algorithms.length && manual) algorithms.push({ algorithm: manual, votes: 0, manual: true });
    else if (!algorithms.length && c.setup) {
      // SCDB has cases without algorithms (e.g. 1LLL 4 63).  The setup builds
      // the case from solved, so its inverse solves it; drop the setup's
      // trailing grip rotation and invert the remaining moves.
      const tokens = normalizeAlg(c.setup).split(/\s+/).filter(Boolean);
      let end = tokens.length;
      while (end > 0 && /^[xyz]/.test(tokens[end - 1])) end--;
      if (end) algorithms.push({ algorithm: C.invertAlg(tokens.slice(0, end).join(' ')), votes: 0, setupDerived: true });
    }
    for (const entry of algorithms) {
      try {
        const base = correctCenterOrientation(normalizeAlg(entry.algorithm));
        for (const pre of auf) for (const post of kind === 'onelll' ? auf : ['']) {
          const alg = [pre, base, post].filter(Boolean).join(' ');
          const st = C.applyAlg(C.solvedState(), C.invertAlg(alg));
          if (!centersSolved(alg) || !f2l(st) || !C.isSolved(C.applyAlg(C.cloneState(st), alg))) continue;
          if (kind === 'coll' && [0, 1, 2, 3].some(i => C.edgeOri(st, C.edgeAt(st, i)) !== 0)) continue;
          const key = kind === 'onelll' ? llKey(st) : cornerKey(st);
          (out[kind][key] ||= []).push({ alg, caseId: c.name, votes: entry.votes || 0 });
          accepted++;
        }
      } catch { rejected++; }
    }
  }
  for (const list of Object.values(out[kind])) list.sort((a, b) => b.votes - a.votes);
  console.log(`${kind}: ${Object.keys(out[kind]).length} states, ${accepted} entries, ${rejected} invalid algorithms`);
}
// OLS is stored compactly: one entry per source formula.  The 4 yaw x 4 AUF
// variants are expanded when the tables load (prepareTables), which keeps the
// file ~16x smaller.
out.vlsBase = [];
for (const kind of ['WV', 'SV', 'CLS', 'VLS']) {
  const raw = JSON.parse(fs.readFileSync(`resorce/scdb/scdb_3x3_${kind}.json`, 'utf8'));
  let count = 0;
  for (const c of raw.cases) for (const entry of c.algorithms) {
    try {
      // SCDB writes wide turns as Lw/Rw; convert to the l/r notation used here.
      const alg = normalizeAlg(entry.algorithm).replace(/([URFDLB])w/g, (m, f) => f.toLowerCase());
      if (!alg.split(' ').every(t => C.MOVES.has(t))) continue;
      out.vlsBase.push({ alg, caseId: c.name, technique: kind.toLowerCase() });
      count++;
    } catch { /* keep building */ }
  }
  console.log(`${kind}: ${count} base formulas`);
}
fs.writeFileSync('web/public/cfop.json', JSON.stringify(out));
