// Apply the user's corrected leftovers into the merged ZBLS files.
// Rule: the leading rotation is stored in `auf`; the case is matched inside the SAME slot.
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';

const TOP_N = [0, 1, 0];
const topUp = (st, p) => { const m = C.ROT24[st.erot[p]]; return m[1][0] * TOP_N[0] + m[1][1] * TOP_N[1] + m[1][2] * TOP_N[2] === 1; };
const SLOT = { FR: { c: C.CORNER.DFR, e: C.EDGE.FR }, FL: { c: C.CORNER.DLF, e: C.EDGE.FL } };
const isRot = (t) => 'xyz'.includes(t[0]);
const htm1 = (t) => t.reduce((a, x) => a + (x && !isRot(x) ? 1 : 0), 0);
function keyOf(st, slot) {
  const s = SLOT[slot];
  let k = `${st.cpos[s.c]}:${st.crot[s.c]}|${st.epos[s.e]}:${st.erot[s.e]}`;
  const parts = [];
  for (let i = 0; i < 4; i++) parts.push(`${st.epos[i]}:${topUp(st, i) ? 1 : 0}`);
  parts.sort();
  return k + '|' + parts.join(',');
}
const CORRECTIONS = {
  FR: [
    "R' D' R U' R' r U r' D R2 U R'",
    "y U' F R U R' F'",
    "F' U' F U2 R U' R'",
    "U F' U2 L' U L U' L' U2 L F",
    "y' S' R' U' R S",
    "y' R' U2 R U' R' U' R U' R' U R",
    "y' R' U R U2 R' U' R",
    "y' R' U2 R U R' U' R",
    "y' R' U' R U R' U' R",
  ],
  FL: [
    "F U' R U' B U' B' U R' U' F'",
    "U' R' F' r U' r' F2 R U' r' F' r",
    "F U R U R' F' U' F U R U2 R' F'",
    "U r' F r F U R U' R' U' F'",
  ],
};

for (const slot of ['FR', 'FL']) {
  const path = `data/zbls-${slot.toLowerCase()}-merged.json`;
  const d = JSON.parse(fs.readFileSync(path, 'utf8'));
  const index = new Map(d.data.map((c) => [c.key, c]));
  const have = new Set(d.data.flatMap((c) => c.algs.map((a) => a.auf + '|' + a.alg)));
  let ok = 0;
  const bad = [];
  for (const raw of CORRECTIONS[slot]) {
    const m = /^(y2|y'|y)\s+/.exec(raw);
    const rot = m ? m[1] : '';
    const core = normalizeAlg(m ? raw.slice(m[0].length) : raw);
    const toks = core.split(' ');
    let hit = null, auf = 0;
    for (const k of [0, 1, 2, 3]) {
      const p = C.cloneState(C.applyAlg(C.solvedState(), C.invertAlg((rot ? rot + ' ' : '') + core)));
      for (let j = 0; j < k; j++) C.applyMove(p, C.MOVES.get('U'));
      const h = index.get(keyOf(p, slot));
      if (h) { hit = h; auf = k; break; }
    }
    if (!hit) { bad.push(raw); continue; }
    const aufStr = [rot, ['', 'U', 'U2', "U'"][auf]].filter(Boolean).join(' ');
    if (!have.has(aufStr + '|' + core)) {
      const v = algSpeed(normalizeAlg((aufStr ? aufStr + ' ' : '') + core));
      hit.algs.push({ auf: aufStr, alg: core, htm: htm1(toks), mcc: Number.isFinite(v) ? +v.toFixed(2) : null, rot: toks.filter(isRot).length, source: 'masahiro' });
      have.add(aufStr + '|' + core);
    }
    ok++;
  }
  for (const c of d.data) c.algs.sort((a, b) => a.rot - b.rot || (a.mcc ?? 99) - (b.mcc ?? 99) || a.htm - b.htm);
  fs.writeFileSync(path, JSON.stringify(d, null, 1));
  console.log(`[${slot}] applied ${ok}/${CORRECTIONS[slot].length}`, bad.length ? `| still unmatched: ${bad.join(' ; ')}` : '| all matched');
  console.log(`[${slot}] total algs now ${d.data.reduce((a, c) => a + c.algs.length, 0)}`);
}
