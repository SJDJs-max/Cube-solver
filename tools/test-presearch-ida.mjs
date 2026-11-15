import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import { searchPreSolveCombo, preSolveLowerBound } from '../src/presearch-ida.mjs';
import { inspectPreSolve } from '../src/presearch.mjs';
import { correctCenterOrientation } from '../src/centers.mjs';
import { algSpeed } from './mcc.mjs';

const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const root = C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2');
const ALL = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]));
const FACE18 = ALL.filter(t => 'URFDLB'.includes(t[0]) && t.length <= 2);

function toPhysical(tokens) {
  return tokens.map(t => {
    const key = C.stateKey(C.reframe(C.applyAlg(C.solvedState(), t), 'x2'));
    return [...C.MOVES.keys()].find(x => C.stateKey(C.applyAlg(C.solvedState(), x)) === key);
  }).join(' ');
}

// 1. Exact 18-face search: the user example's FL+BR XXCross is 8 moves, unique.
{
  const { results, diagnostics } = searchPreSolveCombo(root, {
    k: 2, slots: [1, 3], moves: FACE18, maxDepth: 12, maxRot: 4,
    objective: 'htm', maxResults: 100, maxCandidates: 1000, deadlineMs: 5000,
    collect: true, stopAtFirstDepth: true,
  });
  assert.equal(diagnostics.htm, 8, 'optimal HTM');
  assert.equal(diagnostics.provedOptimal, true);
  assert.equal(diagnostics.provedDepth, 7);
  assert.equal(diagnostics.solutions, 1);
  assert.equal(results.length, 1);
  const physical = toPhysical(results[0].moves);
  assert.equal(physical, "R B U B2 R2 U' F U'");
  const check = inspectPreSolve(scramble, '', physical, 'U');
  assert(check.cross && check.pairs.includes('FL') && check.pairs.includes('BR'));
  console.log('18-face: 8 HTM unique XXCross, physical', physical);
}

// 2. Full 45-move search: 8 HTM, many solutions, all valid.
{
  const { results, diagnostics } = searchPreSolveCombo(root, {
    k: 2, slots: [1, 3], moves: ALL, maxDepth: 12, maxRot: 4,
    objective: 'htm', maxResults: 1000, maxCandidates: 2000, deadlineMs: 10000,
    collect: true, stopAtFirstDepth: true,
  });
  assert.equal(diagnostics.htm, 8);
  assert.equal(diagnostics.provedOptimal, true);
  assert(results.length >= 600, `expected >=600 solutions, got ${results.length}`);
  const algs = new Set();
  for (const c of results) {
    const physical = toPhysical(c.moves);
    algs.add(physical);
    const check = inspectPreSolve(scramble, '', physical, 'U');
    assert(check.cross && check.pairs.length >= 2, `invalid candidate ${physical}`);
  }
  assert.equal(algs.size, results.length, 'duplicate physical solutions');
  console.log(`45-move: 8 HTM, ${results.length} distinct solutions, nodes ${diagnostics.nodes}, ${diagnostics.ms} ms`);
}

// 3. XCross / Cross.
for (const k of [0, 1]) {
  const { results, diagnostics } = searchPreSolveCombo(root, {
    k, slots: k === 1 ? [0] : [], moves: ALL, maxDepth: 10, maxRot: 4,
    objective: 'htm', maxResults: 20, maxCandidates: 500, deadlineMs: 5000,
    collect: true, stopAtFirstDepth: true,
  });
  assert(results.length > 0, `${'X'.repeat(k)}Cross: no result`);
  const physical = toPhysical(results[0].moves);
  const check = inspectPreSolve(scramble, '', physical, 'U');
  assert(check.cross, `${k}Cross: cross not solved`);
  assert(check.pairs.length >= k, `${k}Cross: not enough pairs`);
  console.log(`${'X'.repeat(k)}Cross: ${diagnostics.htm} HTM, ${results.length} candidates`);
}

// 4. Lower bound is admissible against known short inverses.
for (let i = 0; i < 120; i++) {
  const alg = [ALL[i % 45], ALL[(i * 17 + 3) % 45], ALL[(i * 29 + 7) % 45]].join(' ');
  const corrected = correctCenterOrientation(alg);
  const state = C.applyAlg(C.solvedState(), C.invertAlg(corrected));
  const lb = preSolveLowerBound(state, { k: 2, slots: [1, 3], moves: ALL });
  assert(lb <= 3, `inadmissible lower bound ${lb} for ${corrected}`);
}
console.log('Admissible lower bound checked against 120 known 3-move solutions');

// 5. MCC mode streams solutions; the MCC is computed on the displayed
// (inspection-frame) tokens, matching the full-solve pipeline.
{
  const { results, diagnostics } = searchPreSolveCombo(root, {
    k: 2, slots: [1, 3], moves: ALL, maxDepth: 12, maxRot: 4,
    objective: 'mcc', mode: 'mcc', maxResults: 500, maxCandidates: 500,
    deadlineMs: 2000, collect: true, stopAtFirstDepth: false,
  });
  assert(results.length > 0);
  let best = Infinity, bestAlg = null;
  for (const c of results) {
    const alg = c.moves.join(' ');
    const mcc = algSpeed(alg);
    if (mcc < best) { best = mcc; bestAlg = alg; }
  }
  assert(best <= 13.9, `expected MCC <= 13.9, got ${best} (${bestAlg})`);
  console.log(`MCC mode: ${results.length} candidates, best MCC ${best.toFixed(2)} (${bestAlg}), stop=${diagnostics.stopped}`);
}

// 6. Restricted move set is honored.
{
  const moves = FACE18.filter(t => 'RUFLB'.includes(t[0]));
  const { results } = searchPreSolveCombo(root, {
    k: 1, slots: [0], moves, maxDepth: 8, maxRot: 0,
    objective: 'htm', maxResults: 20, deadlineMs: 2000, collect: true,
  });
  for (const c of results) for (const t of c.moves) assert(moves.includes(t), `move-set violation ${t}`);
  console.log(`Restricted move set: ${results.length} candidates, no violations`);
}

console.log('ALL PRE-SOLVE IDA TESTS PASSED');
