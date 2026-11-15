import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { centersSolved, correctCenterOrientation } from '../src/centers.mjs';
import { enumerateWidePreSolve, widePreSolveLowerBound, inspectPreSolve } from '../src/presearch.mjs';
import fs from 'node:fs';

const cross = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
const moves = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]));
for (const move of moves) {
  const state = C.applyAlg(C.solvedState(), C.invertAlg(correctCenterOrientation(move)));
  const result = enumerateWidePreSolve(state, { k: 4, faces: new Set([move[0]]), maxDepth: 1, nodeLimit: 10000, maxResults: 1, maxRot: 4, allFrames: false });
  assert(result.roots.length, `one-move search missed ${move}`);
}
console.log('All 45 face/wide/slice tokens recovered in one move');
for (let i = 0; i < 120; i++) {
  const alg = [moves[i % moves.length], moves[(i * 17 + 3) % moves.length], moves[(i * 29 + 7) % moves.length]].join(' ');
  const state = C.applyAlg(C.solvedState(), C.invertAlg(correctCenterOrientation(alg)));
  assert(widePreSolveLowerBound(state, 15) <= 3, `inadmissible wide-move bound: ${alg}`);
}
console.log('Wide/slice pruning lower bound checked against 120 known three-move solutions');
for (const [alg, k, faces] of [["r F r'", 1, new Set(['r', 'F'])], ["M U M'", 1, new Set(['M', 'U'])], ['r2 F2', 2, new Set(['r', 'F'])]]) {
  const state = C.applyAlg(C.solvedState(), C.invertAlg(correctCenterOrientation(alg)));
  const { roots, diagnostics } = enumerateWidePreSolve(state, { k, faces, maxDepth: 4, nodeLimit: 150000, maxResults: 5, maxRot: 4 });
  assert(roots.length, `no direct wide/slice solution: ${alg} (${JSON.stringify(diagnostics)})`);
  for (const root of roots) {
    const st = C.applyAlg(C.cloneState(state), root.alg);
    assert(cross.every(e => st.epos[e] === e && st.erot[e] === 0));
    assert(S.SLOTS.filter(s => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0).length >= k);
    assert(centersSolved(root.alg));
    assert(root.alg.split(/\s+/).every(t => 'xyz'.includes(t[0]) || faces.has(t[0])));
  }
  console.log(`${alg}: ${roots.length} validated results, ${diagnostics.nodes} nodes, ${diagnostics.stopped}`);
}
const limited = enumerateWidePreSolve(C.applyAlg(C.solvedState(), "R U F"), { k: 2, maxDepth: 9, nodeLimit: 10 });
assert.equal(limited.diagnostics.stopped, 'nodes');
console.log('Node budget exhaustion is reported');
const continued = enumerateWidePreSolve(C.solvedState(), { k: 0, faces: new Set(['U']), maxDepth: 2, nodeLimit: 10000, maxResults: 1, maxRot: 0, allFrames: false, searchBeyondCandidates: true });
assert.equal(continued.diagnostics.stopped, 'depth');
assert.equal(continued.diagnostics.completedDepth, 2);
assert.equal(continued.roots.length, 1);
assert(continued.diagnostics.candidatesSeen > 1);
console.log('Search continues past the candidate cap without growing the candidate list');
const example = inspectPreSolve("U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'", "x' z'", "U' r' R2 U' R2' D' R2 U R' U' D'", 'U');
assert(example.cross && example.pairs.length === 2 && example.htm === 11 && example.wideOrSlice.includes("r'"));
assert.throws(() => inspectPreSolve('R U', 'R', 'U', 'U'), /观察转体/);
console.log(`User example verified: ${example.htm} HTM, ${example.pairs.join('/')} pairs, includes r'`);
const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const restrictedDepth = S.solveManyWithColor("R U F2 L' D B", tables, 'D', { target: 'cross', xcross: 0, preMaxDepth: 1, directWide: false });
assert.equal(restrictedDepth.length, 0, 'custom pre-solve depth was not applied to Cross');
const scramble = C.invertAlg("M U M'");
const diagnostics = [];
const streamed = [];
const integrated = S.solveManyWithColor(scramble, tables, 'D', { target: 'cross', xcross: 1, faces: new Set(['M', 'U']), maxRot: 4, directWide: true, preMaxDepth: 4, preSearchNodes: 150000, resultCount: 5, diagnostics, onCandidate: r => streamed.push(r) });
assert(integrated.length, 'wide/slice results did not reach the solver');
assert(integrated.every(result => result.steps.flatMap(s => s.alg.split(/\s+/)).every(t => 'xyzMU'.includes(t[0]))));
assert(diagnostics.some(d => d.kind === 'wide' && d.solutions > 0), 'missing direct-search diagnostics');
assert(streamed.length, 'validated candidates were not streamed');
for (const candidate of streamed) {
  const st = C.applyAlg(C.solvedState(), [scramble, ...candidate.steps.map(s => s.alg)].join(' '));
  assert(cross.every(e => st.epos[e] === e && st.erot[e] === 0));
}
console.log(`Integrated slice XCross: ${integrated.length} results, diagnostics present`);
