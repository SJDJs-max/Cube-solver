import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import { correctCenterOrientation } from '../src/centers.mjs';
import { normalizeAlg } from './mcc.mjs';

const raw = JSON.parse(fs.readFileSync('data/zbll-raw.json', 'utf8'));
function cornerPattern(state) {
  const variants = [];
  for (const r of ['', 'y', 'y2', "y'"]) for (const u of ['', 'U', 'U2', "U'"]) {
    const st = C.applyAlg(C.reframe(state, r), u);
    const parts = [];
    for (let i = 0; i < 4; i++) { const c = C.cornerAt(st, i); parts.push(c, st.crot[c]); }
    variants.push(parts.map(x => String(x).padStart(2, '0')).join(':'));
  }
  return variants.sort()[0];
}
const hGroups = new Map();
for (let i = 1; i <= 40; i++) {
  const a = correctCenterOrientation(normalizeAlg(raw.cases[`h${i}`][0].alg));
  const k = cornerPattern(C.applyAlg(C.solvedState(), C.invertAlg(a)));
  if (!hGroups.has(k)) hGroups.set(k, []);
  hGroups.get(k).push(i);
}
console.log('h COLL case ranges:', [...hGroups.values()].map(g => `${g[0]}-${g[g.length - 1]} (${g.length})`).join(', '));
assert.deepEqual([...hGroups.values()].map(g => g.length), [12, 12, 8, 8]);
for (const shape of ['u', 'l', 't', 'pi', 's', 'as']) {
  const groups = Array.from({ length: 6 }, () => new Set());
  const counts = new Map();
  for (let i = 1; i <= 72; i++) {
    const a = correctCenterOrientation(normalizeAlg(raw.cases[`${shape}${i}`][0].alg));
    const k = cornerPattern(C.applyAlg(C.solvedState(), C.invertAlg(a)));
    groups[Math.floor((i - 1) / 12)].add(k);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  console.log(shape, 'patterns per 12 cases:', groups.map(g => g.size).join(','), 'total patterns:', counts.size);
  assert.deepEqual(groups.map(g => g.size), [1, 1, 1, 1, 1, 1]);
  assert.equal(counts.size, 6);
}
