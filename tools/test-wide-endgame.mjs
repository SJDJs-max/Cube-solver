import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import { searchWideLastSlot, searchDirectSolved } from '../src/wide-endgame.mjs';
import { crossSolved, solvedMask, topEdgesOriented, topOriented } from '../src/search-task.mjs';

// 1. 5-move wide/slice ZBLS: r U R' U' M (leaves F2L + EO solved; requires wide+slice)
const wideTokens = [...C.MOVES.keys()].filter(t => 'URFDLBrM'.includes(t[0]));
const st1 = C.applyAlg(C.solvedState(), C.invertAlg("r U R' U' M"));
const t0 = performance.now();
const r1 = searchWideLastSlot(st1, { mode: 'zbls', moves: wideTokens, maxDepth: 6, requireWide: true, nodeLimit: 50000 });
const ms1 = Math.round(performance.now() - t0);
assert(r1.hits.length > 0, 'should find 5-move wide/slice ZBLS');
assert(r1.hits[0].htm <= 5 && r1.hits[0].llSkip, `expected <=5 HTM LL-skip hit, got ${JSON.stringify(r1.hits[0])}`);
assert(crossSolved(r1.hits[0].endState) && solvedMask(r1.hits[0].endState) === 15 && topEdgesOriented(r1.hits[0].endState));

// 2. 8-move wide OLS (Fat Sledgehammer + U2): r U R' U' r' F R F'
const rWideTokens = [...C.MOVES.keys()].filter(t => 'URFDLBr'.includes(t[0]));
const st2 = C.applyAlg(C.solvedState(), C.invertAlg("r U R' U' r' F R F'"));
const t1 = performance.now();
const r2 = searchWideLastSlot(st2, { mode: 'ols', moves: rWideTokens, maxDepth: 8, requireWide: true, nodeLimit: 120000 });
const ms2 = Math.round(performance.now() - t1);
assert(r2.hits.length > 0, 'should find 8-move wide OLS with Orbit-Aware PDB');
assert(r2.hits[0].htm <= 8, `expected <=8 HTM wide OLS, got ${r2.hits[0].htm}`);
assert(crossSolved(r2.hits[0].endState) && solvedMask(r2.hits[0].endState) === 15 && topOriented(r2.hits[0].endState));

// 3. Direct-to-solved 4-move reverse ball collision (7-move last-slot LL-skip!)
const st3 = C.applyAlg(C.solvedState(), C.invertAlg("R U R' U' R' F R F'"));
const t2 = performance.now();
const r3 = searchDirectSolved(st3, { reverseRadius: 4, forwardDepth: 4, nodeLimit: 60000 });
const ms3 = Math.round(performance.now() - t2);
assert(r3.hits.length > 0 && r3.hits[0].htm <= 8, 'should collide 8-move direct solved via 4+4 MITM');
assert(C.isSolved(C.applyAlg(C.cloneState(st3), r3.hits[0].alg)), 'direct solved hit must solve cube');

console.log(`Orbit-aware wide endgame tests passed: 5-move r/M ZBLS (${r1.hits[0].alg}, ${r1.nodes} nodes, ${ms1}ms), 8-move r OLS (${r2.hits[0].alg}, ${r2.nodes} nodes, ${ms2}ms), 8-move 4+4 direct-solved (${r3.hits[0].alg}, ${r3.nodes} nodes, ${ms3}ms).`);
