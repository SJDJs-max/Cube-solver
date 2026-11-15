import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { rankZbllAlgorithms } from './zbll-preference.mjs';

const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const raw = JSON.parse(fs.readFileSync('data/zbll-raw.json', 'utf8'));
const expected = new Map();
let jujuCases = 0, annotatedCases = 0;
for (const [caseId, list] of Object.entries(raw.cases)) {
  const preferred = rankZbllAlgorithms(list)[0];
  expected.set(caseId, preferred.groupRank);
  if (preferred.selectionRule === 'juju') jujuCases++; else annotatedCases++;
}
const key = st => {
  const p = [];
  for (let i = 0; i < 4; i++) { const c = C.cornerAt(st, i); p.push(c, st.crot[c]); }
  for (let i = 0; i < 4; i++) { const e = C.edgeAt(st, i); p.push(e, st.erot[e]); }
  return p.join(',');
};
const generators = [
  'U', "U'", "R U R' U R U2 R'", "R U2 R' U' R U' R'",
  "R U R' U' R' F R2 U' R' U' R U R' F'",
  "R U' R U R U R U' R' U' R2",
];
const queue = [C.solvedState()], seen = new Set([key(queue[0])]);
let covered = 0, auf = 0;
for (let i = 0; i < queue.length; i++) {
  const st = queue[i];
  const direct = tables.zbll.get(key(st));
  if (direct?.length) {
    assert.equal(direct[0].preference, 0, `preferred formula absent for ${key(st)}`);
    assert.equal(direct[0].groupRank, expected.get(direct[0].caseId), `incorrect source selection for ${direct[0].caseId}`);
    const id = tables.zbllIndex.get(key(st));
    assert.equal(tables.zbllClasses.get(id.shape).get(id.coll).get(id.caseId).get(key(st)), direct);
    covered++;
  }
  else if (['', 'U', "U'", 'U2'].some(a => C.isSolved(C.applyAlg(C.cloneState(st), a)))) auf++;
  for (const alg of generators) {
    const next = C.applyAlg(C.cloneState(st), alg), k = key(next);
    if (!seen.has(k)) { seen.add(k); queue.push(next); }
  }
}
console.log(`reachable EO last layers: ${queue.length}; table: ${covered}; AUF-only: ${auf}; missing: ${queue.length - covered - auf}`);
console.log(`Source cases: Juju 1 in first three: ${jujuCases}; select by annotation count: ${annotatedCases}`);
assert.equal(queue.length, 7776);
assert.equal(queue.length - covered - auf, 0);
