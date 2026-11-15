import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { searchProfile } from '../src/search-profiles.mjs';
import { validateResult, solvedMask, popcount } from '../src/search-task.mjs';
import { COLOR_ROT, reframeState } from '../src/orientation.mjs';
import { verifySolution } from './verify-solution.mjs';

const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
const tables = S.prepareTables(raw);

// 1. "Cross + free pair" is a standalone target: the free pair insertion is
//    displayed as a marked F2L step and shares the total HTM cap.
for (const scramble of ["D2 L B' R2 U F'", "U' L F L2 U' F L2 U R2 D B'"]) {
  const opts = { target: 'cross', xcross: 0, xcrossMarked: true, preMaxDepth: 12, maxRot: 4, maxHtm: 12,
    objective: 'htm', mode: 'zb', faces: null, resultCount: 5, deterministic: true, nodeLimit: 800000, reuseResults: false };
  const reply = solveTargetAware(scramble, tables, 'D', opts);
  const marked = reply.results.find(r => r.steps.some(s => s.marked));
  assert(marked, `Cross + free pair found no marked insertion: ${scramble}`);
  assert(validateResult(scramble, marked, opts), `Cross + free pair failed validation: ${scramble}`);
  assert(marked.htm <= 12, 'free pair must share the total HTM cap');
}

// 2. The F2L / full-solve pre-solve selector can start from Cross + free pair.
{
  const scramble = "U' L F L2 U' F L2 U R2 D B'";
  const opts = { ...searchProfile(3), target: 'full', xcross: 0, xcrossMarked: true, preMaxDepth: 8,
    maxRot: 4, maxHtm: 0, objective: 'htm', mode: 'cfop', faces: null, resultCount: 3,
    nodeLimit: 800000, reuseResults: false, extensions: ['vls'], effort: 3, deterministic: true };
  const reply = solveTargetAware(scramble, tables, 'U', opts);
  assert(reply.results.length, 'pre-solve Cross + free pair produced no result');
  const marked = reply.results.find(r => r.steps.some(s => s.marked));
  assert(marked, 'pre-solve Cross + free pair did not insert the free pair');
  assert(validateResult(scramble, marked, opts));
}

// 3. Computed OLS is not limited to the supplied VLS sheet.  On the reported
//    white-cross scramble the last-pair insertion must be found by search and
//    may leave the whole last layer solved (LL skip).
{
  const scramble = "R B2 U B' L' B' L' U' L2 U B2 R U2 R2 L B2 U2 B2 L'";
  const root = reframeState(C.applyAlg(C.solvedState(), scramble), COLOR_ROT.U);
  S.buildCrossTable(); for (let s = 0; s < 4; s++) S.pairDistTable(s);
  const crossAlg = "F' U' D F' L D'";
  const crossState = C.applyAlg(C.cloneState(root), crossAlg);
  assert(S.crossDist(crossState) === 0, 'test root must solve the white cross');
  const stats = { macroNodes: 0, llEvaluations: 0 };
  const results = [];
  const task = { target: 'full', mode: 'cfop', objective: 'htm', maxRot: 4, maxHtm: 0, faces: null,
    extensions: ['vls'], compute: true, humanF2L: true };
  const cursor = S.continueFromPreSolveBeamCursor(crossState,
    { alg: crossAlg, htm: 6, mask: solvedMask(crossState), crossKind: 0, rootSteps: [{ stage: 'Cross', alg: crossAlg }] },
    tables, { ...task, beam: 56, macroPerState: 8, genPerState: 6, searchStats: stats,
      onBeamResult: r => results.push(r), olsSearchLimit: 24, olsNodeBudget: 60000 });
  let item; do { item = cursor.next(); } while (!item.done);
  const best = results.filter(r => r.steps.some(s => s.stage === 'OLS')).sort((a, b) => a.htm - b.htm)[0];
  assert(best, 'computed OLS produced no candidate');
  assert(best.htm <= 28, `expected an OLS solution within 28 HTM, got ${best.htm}`);
  assert(!best.steps.some(s => ['OLL', 'PLL', 'ZBLL', 'COLL', 'OLLCP', '1LLL'].includes(s.stage)),
    'expected the last layer to be skipped after OLS');
  best.inspection = COLOR_ROT.U;
  best.color = 'U';
  verifySolution(scramble, best);
  assert(validateResult(scramble, best, { ...task, color: 'U' }));
  const olsIndex = best.steps.findIndex(s => s.stage === 'OLS');
  const before = C.applyAlg(C.cloneState(root),
    best.steps.slice(0, olsIndex).map(s => s.alg).join(' '));
  assert.equal(popcount(solvedMask(before)), 3, 'OLS must start from three completed pairs');
  assert(C.isSolved(C.applyAlg(C.cloneState(before), best.steps[olsIndex].alg)) ||
    ['', 'U', "U'", 'U2'].some(auf => C.isSolved(C.applyAlg(C.cloneState(before), best.steps[olsIndex].alg + ' ' + auf))),
    'computed OLS must finish the cube up to AUF');
  console.log(`Computed OLS: ${best.htm} HTM, ${best.steps.map(s => `${s.stage} ${s.alg}`).join(' | ')}`);
}

console.log('Cross + free pair target, pre-solve Cross + free pair, and computed OLS with LL skip passed.');
