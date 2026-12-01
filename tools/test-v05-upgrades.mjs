// Comprehensive verification for v0.5 upgrades:
// 1. WebAssembly IDA* kernel parity & speedup vs pure JS fallback
// 2. Unified Execution DP (yaw + verified LL variants + boundary cancellation + flow)
// 3. 2-Slot Multislotting micro-search (searchMultislot)
// 4. Full-scramble NISS presolve channel (nissPresolveRoots)
// 5. Frontend feature models (Stage Focus, Pareto Frontier, Compare My Solve)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import '../web/vendor/algSpeed.js';
import { searchWideLastSlot, searchMultislot, isWasmReady } from '../src/wide-endgame.mjs';
import { createPreSolveCursor, isPresearchWasmReady } from '../src/presearch-ida.mjs';
import { executionAutomaton } from '../src/orientation.mjs';
import { nissPresolveRoots } from '../src/niss-presolve.mjs';
import { crossSolved, solvedMask, popcount } from '../src/search-task.mjs';
import { computeStageFocus } from '../web/stage-focus.mjs';
import { paretoIndices } from '../web/pareto-view.mjs';
import { parseUserSolveTokens, analyzeUserSolve } from '../web/solve-compare.mjs';

const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
const tables = S.prepareTables(raw);

// 1. WASM vs JS IDA* exact parity & speed
assert(isWasmReady(), 'WASM IDA* kernel should be loaded in Node');
{
  const moves = [...C.MOVES.keys()].filter(t => 'URFDLBr'.includes(t[0]));
  const st = C.applyAlg(C.solvedState(), C.invertAlg("r U R' U' r' F R F'"));
  // Warm up
  searchWideLastSlot(st, { mode: 'ols', moves, maxDepth: 8, requireWide: true, nodeLimit: 250000, maxHits: 2 });
  searchWideLastSlot(st, { mode: 'ols', moves, maxDepth: 8, requireWide: true, nodeLimit: 250000, maxHits: 2, forceJs: true });

  const tW0 = performance.now();
  const rW = searchWideLastSlot(st, { mode: 'ols', moves, maxDepth: 8, requireWide: true, nodeLimit: 250000, maxHits: 2 });
  const tW = performance.now() - tW0;

  const tJ0 = performance.now();
  const rJ = searchWideLastSlot(st, { mode: 'ols', moves, maxDepth: 8, requireWide: true, nodeLimit: 250000, maxHits: 2, forceJs: true });
  const tJ = performance.now() - tJ0;

  assert.equal(rW.backend, 'wasm');
  assert.equal(rJ.backend, 'js');
  assert.equal(rW.nodes, rJ.nodes, 'WASM and JS must explore identical node count');
  assert.deepEqual(rW.hits.map(h => h.alg), rJ.hits.map(h => h.alg), 'WASM and JS must return identical hits');
  assert(rW.hits.some(h => h.alg === "r U R' U' r' F R F'"));
  console.log(`1. WASM kernel parity OK (${rW.nodes} nodes: WASM ${tW.toFixed(1)}ms vs JS ${tJ.toFixed(1)}ms, ${(tJ / Math.max(0.1, tW)).toFixed(2)}x)`);

  assert(isPresearchWasmReady(), 'Presearch WASM kernel should be loaded in Node');
  const pSt = C.applyAlg(C.solvedState(), "R U F' L2 D B' R2 U' F");
  const auto = executionAutomaton(new Set(['U', 'R', 'F', 'D', 'L', 'B', 'r']));
  const faceM = [...C.MOVES.keys()].filter(t => 'URFDLB'.includes(t[0]));
  const runCur = forceJs => {
    const cur = createPreSolveCursor(pSt, { k: 1, slots: [0], depth: 7, moves: faceM, endDown: false, ...auto, forceJs });
    const out = [];
    while (!cur.done) cur.step(4096, r => out.push(r.moves.join(' ')));
    return { nodes: cur.nodes, out };
  };
  const pw = runCur(false), pj = runCur(true);
  assert.equal(pw.nodes, pj.nodes, 'Presearch WASM and JS node counts must match exactly');
  assert.deepEqual(pw.out, pj.out, 'Presearch WASM and JS hits must match exactly');
  console.log(`1b. Presearch WASM parity OK (${pw.nodes} nodes, ${pw.out.length} hits identical)`);
}

// 2. Unified Execution DP (yaw + boundary cancellation + LL variants)
{
  const steps = [
    { stage: 'Cross', alg: "D R' F" },
    { stage: 'F2L', slot: 'FR', alg: "y2 L' U' L" },
    { stage: 'F2L', slot: 'FL', alg: "y2 R U R'" },
  ];
  const base = S.scoreExecution(steps, { maxRot: 4, objective: 'mcc' });
  const vars = S.yawExecutionVariants(base, { maxRot: 4, objective: 'mcc' }, tables);
  assert(vars.length >= 1, 'Execution DP should produce rotation-optimized variants');
  const best = vars.sort((a, b) => a.rot - b.rot || a.mcc - b.mcc)[0];
  assert(best.rot < base.rot, `Expected fewer rotations (${best.rot} < ${base.rot})`);
  // Verify exact physical equivalence modulo rotation
  const s0 = C.applyAlg(C.solvedState(), base.steps.map(s => s.alg).join(' '));
  const s1 = C.applyAlg(C.solvedState(), best.steps.map(s => s.alg).join(' '));
  assert.equal(C.stateKey(s0), C.stateKey(s1), 'Execution DP must preserve exact physical state');
  console.log(`2. Execution DP OK (rot ${base.rot} -> ${best.rot}, MCC ${base.mcc} -> ${best.mcc})`);
}

// 3. 2-Slot Multislotting micro-search
{
  const st = C.applyAlg(C.solvedState(), "R U R' U2 L' U' L");
  const mask = solvedMask(st);
  assert.equal(popcount(mask), 2);
  const res = searchMultislot(st, mask, { maxDepth: 5, readyMax: 3, preferEo: true, nodeLimit: 4000 });
  assert(res.hits.length >= 1, 'searchMultislot should find ready-setup insertion');
  const h = res.hits[0];
  const check = C.applyAlg(C.cloneState(st), h.alg);
  assert(crossSolved(check) && (solvedMask(check) & mask) === mask && popcount(solvedMask(check)) >= 3);
  assert(h.otherH <= 3);
  console.log(`3. 2-Slot Multislotting OK (${h.alg}, otherH=${h.otherH}, badEdges=${h.badEdges}, nodes=${res.nodes})`);
}

// 4. NISS Presolve channel
{
  const st = C.applyAlg(C.solvedState(), "R U R' F' U2 D L D' B2");
  const roots = [];
  for (const ev of nissPresolveRoots(st, 1, { color: 'D', preMaxDepth: 8, maxHtm: 0, faces: null })) {
    if (ev.root) roots.push(ev.root);
  }
  assert(roots.length >= 1, 'NISS presolve should discover valid forward roots');
  for (const r of roots) {
    const end = C.applyAlg(C.cloneState(st), r.alg);
    assert(crossSolved(end), `NISS root must solve cross: ${r.alg}`);
    assert(popcount(solvedMask(end)) >= 1, `NISS root must preserve >=1 pair: ${r.alg}`);
  }
  console.log(`4. NISS Presolve OK (${roots.length} roots, best: ${roots[0].alg}, k=${roots[0].k})`);
}

// 5. Frontend feature models (Stage Focus, Pareto Frontier, Compare My Solve)
{
  const mockResult = {
    color: 'U',
    inspection: 'z2',
    steps: [
      { stage: 'Cross', alg: "D R' F D'" },
      { stage: 'F2L', slot: 'FR', alg: "R U R'" },
      { stage: 'OLL', alg: "F R U R' U' F'" },
    ],
  };
  const fCross = computeStageFocus(mockResult, 2);
  assert(fCross.keys && fCross.orbitMask.startsWith('EDGES:'), 'Cross stage should dim non-cross pieces');
  const fF2l = computeStageFocus(mockResult, 6);
  assert(fF2l.keys.size > fCross.keys.size, 'F2L stage should include solved/active slot pieces');
  const fOll = computeStageFocus(mockResult, 10);
  assert.equal(fOll.keys, null, 'LL stage should show full cube');

  const front = paretoIndices([
    { htm: 30, mcc: 55 },
    { htm: 32, mcc: 48 },
    { htm: 35, mcc: 58 }, // dominated by both
    { htm: 32, mcc: 50 }, // dominated by #1
  ]);
  assert.deepEqual(front, [0, 1], 'Pareto frontier should keep strictly non-dominated points');

  const scr = "R U R' F' U' F";
  const userRecon = `
    // My csTimer recon
    F' U F // undo F trigger
    R U' R' // finish
  `;
  const parsed = parseUserSolveTokens(userRecon);
  assert.deepEqual(parsed.tokens, ["F'", 'U', 'F', 'R', "U'", "R'"]);
  const analysis = analyzeUserSolve(scr, userRecon);
  assert(analysis.ok && analysis.solved, 'Compare My Solve should verify solved state');
  assert.equal(analysis.totalHtm, 6);
  console.log(`5. Frontend feature models OK (Focus masks, Pareto front=[${front}], Compare solved=${analysis.solved})`);
}

console.log('ALL v0.5 UPGRADE TESTS PASSED');
