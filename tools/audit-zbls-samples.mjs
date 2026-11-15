import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';

const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const slotIndex = process.argv[2] === 'FL' ? 1 : 0;
const raw = JSON.parse(fs.readFileSync(`data/tables/zbls-${slotIndex ? 'fl' : 'fr'}.json`, 'utf8'));
const insertion = slotIndex ? ["L' U L", "L' U' L", "L' U2 L", "F U F'", "F U' F'", "F U2 F'"] : ["R U R'", "R U' R'", "R U2 R'", "F' U F", "F' U' F", "F' U2 F"];
const algs = ['U', "U'", 'U2', ...insertion, "R U R' U R U2 R'", "R U R' U' R' F R2 U' R' U' R U R' F'"];
const slot = S.SLOTS[slotIndex], key = st => `${st.cpos[slot.c]}:${st.crot[slot.c]}|${st.epos[slot.e]}:${st.erot[slot.e]}|${C.topEdgeStickerKey(st)}`;
const valid = st => S.SLOTS.filter((_, i) => i !== slotIndex).every(s => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0)
  && [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB].every(e => st.epos[e] === e && st.erot[e] === 0);
const done = st => valid(st) && st.cpos[slot.c] === slot.c && st.crot[slot.c] === 0 && st.epos[slot.e] === slot.e && st.erot[slot.e] === 0 && [0, 1, 2, 3].every(e => C.edgeOri(st, e) === 0);
const iterations = Number(process.argv[3] || 2000);
let seed = 1234567, checked = 0, missed = 0, recovered = 0;
const seenKeys = new Set();
let st = C.solvedState();
for (let n = 0; n < iterations; n++) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  C.applyAlg(st, algs[seed % algs.length]);
  if (!valid(st)) throw new Error('sample generator disturbed another slot');
  if (st.cpos[slot.c] === slot.c && st.crot[slot.c] === 0 && st.epos[slot.e] === slot.e && st.erot[slot.e] === 0) continue;
  if (seenKeys.has(key(st))) continue;
  seenKeys.add(key(st));
  checked++;
  let found = false;
  for (const pre of ['', 'U', "U'", 'U2']) {
    const s = C.applyAlg(C.cloneState(st), pre);
    for (const a of tables.zbls[slotIndex].get(key(s)) || []) {
      if (done(C.applyAlg(C.cloneState(s), a.alg))) { found = true; break; }
    }
    if (found) break;
  }
  if (!found) {
    missed++;
    if (missed <= 4) {
      const sizes = ['', 'U', "U'", 'U2'].map(pre => (raw[key(C.applyAlg(C.cloneState(st), pre))] || []).length);
      console.log(`missing sample ${n}: ${key(st)}; raw candidates by AUF: ${sizes.join(',')}`);
    }
    const result = S.solveFromState(st, tables, { crossCand: 1, beam: 8, crossSlack: 0 });
    if (result) {
      const end = C.cloneState(st);
      for (const step of result.steps) C.applyAlg(end, step.alg);
      if (!C.isSolved(end)) throw new Error('computed fallback did not solve the cube');
      recovered++;
    }
  }
}
console.log(`${slot.name} ZBLS sampled distinct cases: ${checked}; no verified table candidate: ${missed}; recovered by search: ${recovered}`);
assert.equal(missed, recovered);
