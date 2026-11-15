import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { verifySolution } from './verify-solution.mjs';
import { rankZbllAlgorithms } from './zbll-preference.mjs';

const raw = JSON.parse(fs.readFileSync('data/zbll-raw.json', 'utf8'));
const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const entries = [...tables.zbll.values()].filter(list => list.length);
const find = caseId => entries.find(list => list[0].caseId === caseId)?.[0];
const juju = find('t1');
assert.equal(juju.rank, 3);
assert.equal(juju.jujuRank, 1);
const groupedJuju = find('u27');
assert.equal(groupedJuju.rank, 26);
assert.equal(groupedJuju.groupRank, 1);
assert.equal(groupedJuju.selectionRule, 'juju');
let fallback;
for (const [caseId, list] of Object.entries(raw.cases)) {
  if (rankZbllAlgorithms(list)[0].selectionRule === 'juju') continue;
  const selected = find(caseId);
  if (selected && selected.rank > 1 && selected.tagCount > 1) { fallback = selected; break; }
}
assert(fallback, 'no annotated fallback case found');
for (const entry of [juju, groupedJuju, fallback]) {
  const scramble = C.invertAlg(entry.alg);
  const result = S.solveWithColor(scramble, tables, 'D', { crossCand: 1, crossSlack: 0, maxRot: 99, ergo: false });
  assert(result, entry.caseId);
  verifySolution(scramble, result);
  const step = result.steps.find(s => s.stage === 'ZBLL');
  assert(step, `no ZBLL for ${entry.caseId}`);
  assert.equal(step.caseId, entry.caseId);
  if (entry === juju || entry === groupedJuju) assert.equal(step.selection, 'Juju 1');
  else assert.equal(step.selection, `${entry.tagCount} 个来源标注`);
  console.log(`${step.caseId}: source rank ${entry.rank}, ${step.selection}`);
}

const key = st => {
  const parts = [];
  for (let i = 0; i < 4; i++) { const c = C.cornerAt(st, i); parts.push(c, st.crot[c]); }
  for (let i = 0; i < 4; i++) { const e = C.edgeAt(st, i); parts.push(e, st.erot[e]); }
  return parts.join(',');
};
const allowed = new Set(['U', 'R', 'D', 'L', 'B', 'u', 'r', 'd', 'l', 'b', 'M', 'E', 'S']);
const fits = a => [...a.faces].every(f => allowed.has(f));
let restrictedInput;
for (const list of entries) {
  const alternate = list.find(a => a.preference > 0 && fits(a));
  if (!alternate) continue;
  const scramble = C.invertAlg(alternate.alg), st = C.applyAlg(C.solvedState(), scramble);
  const noPreferred = ['', 'U', "U'", 'U2'].every(pre => {
    const candidates = tables.zbll.get(key(C.applyAlg(C.cloneState(st), pre))) || [];
    return !candidates.some(a => a.preference === 0 && fits(a));
  });
  if (noPreferred) { restrictedInput = scramble; break; }
}
assert(restrictedInput, 'no suitable restricted fallback test case');
const restricted = S.solveWithColor(restrictedInput, tables, 'D', { faces: allowed, crossCand: 1, crossSlack: 0, maxRot: 99, ergo: false });
assert(restricted, 'no restricted fallback solution');
verifySolution(restrictedInput, restricted);
const restrictedZbll = restricted.steps.find(s => s.stage === 'ZBLL');
assert(restrictedZbll?.selection.includes('备选'));
assert(restricted.steps.flatMap(s => s.alg.split(/\s+/)).every(t => 'xyz'.includes(t[0]) || allowed.has(t[0])));
console.log(`Restricted F/Fw: ${restrictedZbll.caseId}, ${restrictedZbll.selection}`);
