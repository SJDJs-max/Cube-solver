import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { solveTargetAware, preSolveBranches } from '../src/search-planner.mjs';
import { COLOR_ROT, ORIENTATIONS, executionVariants, reframeState, simplifyRotation } from '../src/orientation.mjs';
import { normalizeTask, validateResult, humanInsertion, compareResults } from '../src/search-task.mjs';
import { algSpeed } from './mcc.mjs';

S.setMccFn(algSpeed);
const raw = JSON.parse(fs.readFileSync(new URL('../web/public/data.json', import.meta.url), 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync(new URL('../web/public/cfop.json', import.meta.url), 'utf8'));
const tables = S.prepareTables(raw);
const solve = (scramble, color, opts) => solveTargetAware(scramble, tables, color, {
  deterministic: true, reuseResults: false, nodeLimit: 200000, preMaxDepth: 5, ...opts,
});
const check = (scramble, opts, reply) => {
  assert(reply.results.length, JSON.stringify(reply.diagnostics));
  for (const r of reply.results) assert(validateResult(scramble, r, { ...opts, humanF2L: true }), JSON.stringify(r));
};

assert.equal(normalizeTask({ preMaxDepth: 0 }).preMaxDepth, 12);
assert.equal(ORIENTATIONS.length, 24);
assert(humanInsertion("U' R' U' R L' U' L"));
assert(!humanInsertion("R2 D' B2 U F"));
assert(preSolveBranches(normalizeTask({ xcross: -1 })).every(b => b.k <= 2));
const a = { htm: 17, mcc: 30, steps: [] }, b = { htm: 19, mcc: 20, steps: [] };
assert(compareResults(a, b, 'htm') < 0);
assert(compareResults(a, b, 'mcc') > 0);

// Full ROT24 transforms are checked against cubies, not just strings.
for (const frame of ORIENTATIONS) {
  const st = C.applyAlg(C.solvedState(), 'R U F');
  assert.equal(C.stateKey(reframeState(reframeState(st, frame), C.invertAlg(frame))), C.stateKey(st));
}
const restricted = new Set(['U', 'D', 'R', 'L', 'r']);
const normalized = "R' F' B2 U' B2 D' B2 U B' U' D'";
const variants = executionVariants(normalized, restricted, 100);
assert(variants.some(v => v.alg === "U' r' R2 U' R2 D' R2 U R' U' D'"));
for (const v of variants) {
  assert(v.alg.split(' ').every(t => restricted.has(t[0])));
  const action = [ORIENTATIONS[v.initialFrame], v.alg, C.invertAlg(ORIENTATIONS[v.endFrame])].filter(Boolean).join(' ');
  assert.equal(C.stateKey(C.applyAlg(C.solvedState(), action)), C.stateKey(C.applyAlg(C.solvedState(), normalized)));
}
console.log('Task, comparator, human macro grammar and 24-frame physical transforms passed');

for (const k of [0, 1, 2, 3, 4]) {
  const opts = { target: 'cross', xcross: k, faces: ['R', 'U', 'r'], maxRot: 0, resultCount: 3 };
  const reply = solve('R U', 'D', opts);
  check('R U', opts, reply);
  assert(reply.diagnostics.nodes <= 200000);
  assert(reply.results.every(r => r.rot === 0));
}
assert.equal(solve('R', 'D', { target: 'full', faces: [] }).results.length, 0);
assert.equal(solve('', 'D', { target: 'f2l', xcross: 4, faces: [] }).results[0].htm, 0);
console.log('Cross through XXXXCross, strict/empty move sets and free inspection passed');

for (const k of [1, 2]) {
  const scramble = k === 1 ? "R U R' L' U L B U B'" : "R U R' F U F'";
  const opts = { target: 'cross', xcross: k, xcrossMarked: true, resultCount: 4 };
  const reply = solve(scramble, 'D', opts);
  check(scramble, opts, reply);
  assert(reply.results.some(r => r.steps.some(s => s.marked)));
}
console.log('XC + marked and XXC + marked execute legal short insertions');

// F2L ignores the last layer; full solve must actually finish it.
const sune = "R U R' U R U2 R'";
const partial = solve(sune, 'D', { target: 'f2l', xcross: 2 });
const full = solve(sune, 'D', { target: 'full', xcross: 2 });
check(sune, { target: 'f2l', xcross: 2 }, partial);
check(sune, { target: 'full', xcross: 2 }, full);
assert.equal(partial.results[0].htm, 0);
assert(full.results[0].htm > 0);
console.log('F2L and complete solve use separate terminal predicates and cost scopes');

// Automatic discovery, no injected root or tracePath. Inspection x' z' and
// the width restriction are consequences of the execution automaton.
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const opts = { target: 'f2l', xcross: 2, faces: restricted, maxRot: 0, preMaxDepth: 12, resultCount: 5, beam: 8 };
const original = solve(scramble, 'U', { ...opts, nodeLimit: 20000000 });
check(scramble, opts, original);
assert(original.results[0].htm <= 17, JSON.stringify(original.results[0]));
assert.equal(original.results[0].searchMode, 'automatic');
assert.equal(original.results[0].inspection, "x' z'");
assert(original.results.every(r => !r.steps.some(s => /\bB/.test(s.alg))));
console.log('Automatic restricted example:', original.results[0].htm, original.results[0].inspection, original.results[0].steps.map(s => s.alg).join(' / '));

const expandedOpts = { ...opts, faces: new Set([...restricted, 'l']) };
const expanded = solve(scramble, 'U', { ...expandedOpts, nodeLimit: 20000000 });
check(scramble, expandedOpts, expanded);
assert(expanded.results[0].htm <= 17, JSON.stringify(expanded.results[0]));
const seeded = solve(scramble, 'U', { ...expandedOpts, nodeLimit: 0, seedResults: original.results });
assert(seeded.results[0].htm <= original.results[0].htm);
assert.equal(solve(scramble, 'U', { ...opts, faces: ['U'], nodeLimit: 0, seedResults: original.results }).results.length, 0);
console.log('Cold +l discovery, widening seed retention and tightening seed validation passed');

// Display count does not alter sampling/continuation work or the best result.
const one = solve('R U', 'D', { target: 'full', xcross: 2, resultCount: 1 });
const many = solve('R U', 'D', { target: 'full', xcross: 2, resultCount: 10 });
assert.equal(one.diagnostics.nodes, many.diagnostics.nodes);
assert.equal(one.results[0].htm, many.results[0].htm);
assert.equal(one.results[0].mcc, many.results[0].mcc);
console.log('ALL TARGET-AWARE TESTS PASSED');
