import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { verifySolution } from './verify-solution.mjs';

const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
assert.equal(Object.keys(raw.cfop.oll).length, 215);
assert.equal(Object.keys(raw.cfop.pll).length, 284);
const tables = S.prepareTables(raw);
const options = { maxRot: 99, maxHtm: 0, faces: null, ergo: false, wMcc: 0 };
const pllFixture = [...tables.cfop.pll.values()].find(list => list.length)?.[0];
const permutation = C.applyAlg(C.solvedState(), C.invertAlg(pllFixture.alg));
for (const [key, list] of tables.cfop.oll) {
  const entry = list[0];
  assert(entry, `OLL ${key} has no usable formula`);
  const st = C.applyAlg(C.cloneState(permutation), C.invertAlg(entry.alg));
  assert.equal(S.ollKey(st), key, 'OLL orientation key changed with LL permutation');
  assert.equal(C.stateKey(C.applyAlg(st, entry.alg)), C.stateKey(permutation), 'OLL failed on another LL permutation');
}
for (const [key, list] of tables.cfop.pll) {
  assert(list.length, `PLL ${key} has no usable formula`);
  const st = C.applyAlg(C.solvedState(), C.invertAlg(list[0].alg));
  assert(C.isSolved(C.applyAlg(st, list[0].alg)), `PLL ${key} failed`);
}
console.log('All 215 indexed OLL orientations and 284 PLL states verified');
for (const kind of ['coll', 'ollcp', 'onelll']) {
  let found = false;
  for (const [key, list] of tables.cfop[kind]) {
    for (const entry of list) {
      const st = C.applyAlg(C.solvedState(), C.invertAlg(entry.alg));
      const isolated = { ...tables, cfop: { ...tables.cfop, oll: new Map(), coll: new Map(), ollcp: new Map(), onelll: new Map(kind === 'onelll' ? [[key, [entry]]] : []) } };
      if (kind !== 'onelll') isolated.cfop[kind].set(S.cornerLLKey(st), [entry]);
      const result = S.finishCFOP({ st, steps: [] }, isolated, { ...options, extensions: [kind] });
      if (result?.steps.some(s => s.stage === ({ coll: 'COLL', ollcp: 'OLLCP', onelll: '1LLL' })[kind])) {
        assert(C.isSolved(C.applyAlg(C.cloneState(st), result.steps.map(s => s.alg).join(' '))));
        found = true; break;
      }
    }
    if (found) break;
  }
  assert(found, `${kind} did not participate in solving`);
  console.log(`${kind} executed and verified`);
}
for (const kind of ['wv', 'sv', 'cls', 'vls']) {
  let found = false;
  for (const [key, list] of tables.cfop.vls) {
    const entry = list.find(a => a.technique === kind && a.rot <= 1);
    if (!entry) continue;
    const st = C.applyAlg(C.solvedState(), C.invertAlg(entry.alg));
    const slot = +key.split('|')[0], mask = 15 ^ (1 << slot);
    const isolated = { ...tables, cfop: { ...tables.cfop, vls: new Map([[key, [entry]]]) } };
    const result = S.finishVLS({ st, mask, steps: [] }, isolated, { ...options, extensions: ['vls'] });
    if (!result) continue;
    assert.equal(result.steps[0].stage, kind.toUpperCase());
    assert(C.isSolved(C.applyAlg(C.cloneState(st), result.steps.map(s => s.alg).join(' '))));
    found = true; break;
  }
  assert(found, `${kind} did not participate in solving`);
  console.log(`${kind} executed and verified`);
}
for (const scramble of ["R U F2 L' D B", "F R U R' U' F'"]) {
  const result = S.solveManyWithColor(scramble, tables, 'D', { mode: 'cfop', resultCount: 3, beam: 16, crossCand: 5 })[0];
  assert(result, `CFOP failed: ${scramble}`);
  verifySolution(scramble, result);
  assert.equal(result.mode, 'cfop');
  assert(!result.steps.some(s => s.stage === 'ZBLS' || s.stage === 'ZBLL'));
  console.log(`${scramble}: ${result.htm} HTM, ${result.steps.map(s => s.stage).join(' → ')}`);
}
for (const color of ['U', 'D', 'R', 'L', 'F', 'B']) {
  const scramble = "R U F2 L' D B";
  const result = S.solveManyWithColor(scramble, tables, color, { mode: 'cfop', resultCount: 1, beam: 12, crossCand: 4, extensions: ['coll', 'ollcp', 'onelll', 'vls'] })[0];
  assert(result, `CFOP failed for ${color}`);
  verifySolution(scramble, result);
  assert(result.steps.every(s => !S.stageRotationLimited(s) || S.rotCount(s.alg.split(/\s+/)) <= 1));
  console.log(`CFOP ${color}: ${result.htm} HTM`);
}
