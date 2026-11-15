import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { createPreSolveCursor, searchPreSolveCombo } from '../src/presearch-ida.mjs';
import { createContinuousSearch } from '../src/continuous-search.mjs';
import { searchProfile } from '../src/search-profiles.mjs';
import { validateResult } from '../src/search-task.mjs';
import '../web/vendor/algSpeed.js';
S.setMccFn(alg => globalThis.algSpeed(alg));
const root = C.applyAlg(C.solvedState(), 'R U'), options = { k: 1, slots: [1], moves: S.FACE_TOKENS, depth: 2 };
const one = createPreSolveCursor(root, options), split = createPreSolveCursor(root, options);
const first = [], second = [];
one.step(Infinity, r => first.push(r.moves.join(' ')));
while (!split.done) split.step(3, r => second.push(r.moves.join(' ')));
assert.equal(one.nodes, split.nodes); assert.deepEqual(first, second);
const reference = searchPreSolveCombo(root, { ...options, minDepth: 2, maxDepth: 2, deadlineMs: 10000,
  maxCandidates: Infinity, maxResults: Infinity, stopAtFirstDepth: false });
assert.deepEqual(first, reference.results.map(r => r.moves.join(' ')));
assert.equal(one.nodes, reference.diagnostics.nodes);
const longer = createPreSolveCursor(root, { ...options, k: 0, slots: [], depth: 3, continuePastGoal: true }), longerPaths = [];
while (!longer.done) longer.step(7, r => longerPaths.push(r.moves.join(' ')));
const longerRef = searchPreSolveCombo(root, { ...options, k: 0, slots: [], minDepth: 3, maxDepth: 3,
  continuePastGoal: true, deadlineMs: 10000, maxCandidates: Infinity, maxResults: Infinity, stopAtFirstDepth: false });
assert.deepEqual(longerPaths, longerRef.results.map(r => r.moves.join(' ')));
console.log('Exact pre-solve cursor: split and uninterrupted DFS visit identical nodes and candidates.');
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
const tables = S.prepareTables(raw);
for (const target of ['f2l', 'full']) {
  const opts = { target, xcross: 1, mode: 'zb', maxRot: 4, preMaxDepth: 5, resultCount: 5,
    bootstrap: false, rootQuantum: 64, continuousRootCapacity: 16, continuousActiveRoots: 3 };
  const session = createContinuousSearch('R U', tables, 'D', opts);
  const a = session.step(40), saved = session.snapshot();
  assert.equal(session.snapshot().diagnostics.nodes, saved.diagnostics.nodes);
  let reply = a;
  for (let i = 0; i < 250 && (!reply.results.length || reply.diagnostics.nodes === a.diagnostics.nodes); i++) reply = session.step(20);
  assert(reply.results.length, JSON.stringify(reply.diagnostics));
  assert(reply.diagnostics.nodes > 0);
  for (const r of reply.results) assert(validateResult('R U', r, { ...opts, humanF2L: true }));
  const before = reply.diagnostics.nodes; reply = session.step(40);
  assert(reply.diagnostics.nodes >= before);
  assert(reply.diagnostics.retainedRootContexts <= opts.continuousRootCapacity + 24);
  assert(reply.diagnostics.retainedLabels <= reply.diagnostics.labelCapacity);
  console.log('Continuous', target, reply.results[0].htm, 'HTM, roots', reply.diagnostics.distinctRoots, 'nodes', reply.diagnostics.nodes);
}
const restrictedOpts = { target: 'full', xcross: 1, mode: 'zb', preMaxDepth: 4, maxRot: 0,
  faces: ['U', 'R', 'r'], bootstrap: false, rootQuantum: 128 };
const restricted = createContinuousSearch("R U R'", tables, 'D', restrictedOpts);
let legal;
for (let n = 0; n < 200; n++) { legal = restricted.step(20); if (legal.results.length) break; }
assert(legal.results.length);
for (const r of legal.results.flatMap(r => [r, ...(r.equivalents || [])])) assert(validateResult("R U R'", r, restrictedOpts));
const bounded = createContinuousSearch("R U R'", tables, 'D', { ...restrictedOpts, target: 'f2l', continuousTotalLabelCapacity: 1 });
let stopped;
for (let n = 0; n < 200; n++) { stopped = bounded.step(20); if (stopped.finished) break; }
assert.equal(stopped.diagnostics.stopped, 'memory'); assert(stopped.diagnostics.retainedLabels <= 1);
console.log('Restricted moves/zero rotation and explicit retained-state memory stop verified.');
const high = searchProfile(5), normal = searchProfile(3);
assert.equal(high.budgetMs, 40000);
assert(high.pendingRootCapacity > normal.pendingRootCapacity && high.pendingRootCapacity <= normal.pendingRootCapacity * 1.5);
assert(high.resultPoolCapacity > normal.resultPoolCapacity && high.resultPoolCapacity <= normal.resultPoolCapacity * 1.5);
console.log('Strength 5: bounded extra capacity and evaluation work verified.');
