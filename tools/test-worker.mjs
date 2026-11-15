// Node harness for web/exhaustive-worker.mjs (the browser path).
// Run: node tools/test-worker.mjs
import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import { solutionPlanKey } from '../src/solver.mjs';

const WHITE = [C.EDGE.UR, C.EDGE.UF, C.EDGE.UL, C.EDGE.UB];
const D_NORMAL = [0, -1, 0];
function mulVec(m, v) {
  return [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]];
}
function assertWhiteBottom(scramble, result) {
  const path = [scramble, result.inspection, ...result.steps.map(s => s.alg)].filter(Boolean).join(' ');
  const st = C.applyAlg(C.solvedState(), path);
  for (const e of WHITE) {
    const n = mulVec(C.ROT24[st.erot[e]], [0, 1, 0]);
    assert(n.every((v, i) => v === D_NORMAL[i]), `white edge ${e} is not on D: ${n}`);
  }
}

const messages = [];
globalThis.self = {
  onmessage: null,
  postMessage: msg => { messages.push(msg); },
};
await import('../web/exhaustive-worker.mjs');
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const run = data => {
  messages.length = 0;
  self.onmessage({ data });
  const final = messages.filter(m => !m.progress).at(-1);
  assert(final && !final.error, JSON.stringify(final));
  return final;
};

const htm = run({ scramble, color: 'U', k: 2, maxDepth: 12, faces: null, resultCount: 10, objective: 'htm', maxRot: 4, maxHtm: 0, budgetMs: 8000 });
assert(htm.results.length >= 1 && htm.results.length <= 10, `HTM results ${htm.results.length}`);
assert.equal(new Set(htm.results.map(r => solutionPlanKey(scramble, r))).size, htm.results.length);
assert.equal(htm.results[0].htm, 8);
assert(htm.results[0].inspection.split(' ').every(t => /^[xyz](2|')?$/.test(t)), 'inspection must be a cube orientation');
assert.equal(htm.results[0].rot, 0, 'inspection is free and no execution rotations are needed');
assert(htm.results[0].mcc <= 13.9, `unexpected top MCC ${htm.results[0].mcc}`);
assert(htm.results[0].provedOptimal, 'top 8-move result should be proved optimal');
assert(htm.results.every(r => r.steps[0].alg && r.htm >= 8));
assertWhiteBottom(scramble, htm.results[0]);
console.log(`worker HTM: ${htm.results.length} results, first ${htm.results[0].steps[0].alg} (${htm.results[0].htm}/${htm.results[0].mcc}), inspection ${htm.results[0].inspection}, nodes ${htm.diagnostics.nodes}`);

const mcc = run({ scramble, color: 'U', k: 2, maxDepth: 12, faces: null, resultCount: 10, objective: 'mcc', maxRot: 4, maxHtm: 0, budgetMs: 6000 });
assert(mcc.results.length >= 1 && mcc.results.length <= 10, `MCC results ${mcc.results.length}`);
assert.equal(new Set(mcc.results.map(r => solutionPlanKey(scramble, r))).size, mcc.results.length);
for (let i = 1; i < mcc.results.length; i++) assert(mcc.results[i - 1].mcc <= mcc.results[i].mcc, 'MCC order');
assert(mcc.results[0].mcc <= 13.9, `unexpected best MCC ${mcc.results[0].mcc}`);
assertWhiteBottom(scramble, mcc.results[0]);
console.log(`worker MCC: ${mcc.results.length} results, first ${mcc.results[0].steps[0].alg} (${mcc.results[0].htm}/${mcc.results[0].mcc}), nodes ${mcc.diagnostics.nodes}`);

const restricted = run({ scramble, color: 'U', k: 2, maxDepth: 10, faces: ['R', 'U', 'F'], resultCount: 5, objective: 'htm', maxRot: 4, maxHtm: 0, budgetMs: 3000 });
// Restrictions apply to the actual displayed execution after inspection.
for (const r of restricted.results) for (const step of r.steps) for (const t of step.alg.split(' ')) assert('RUF'.includes(t[0]), `move-set violation ${t}`);
console.log(`worker restricted: ${restricted.results.length} results, no move-set violations`);

console.log('ALL WORKER TESTS PASSED');
