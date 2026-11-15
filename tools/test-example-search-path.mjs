import assert from 'node:assert/strict';
import * as C from '../src/cube.mjs';
import { centersAfter } from '../src/centers.mjs';
import { enumerateWidePreSolve, inspectPreSolve } from '../src/presearch.mjs';
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const inspection = "x' z'";
const alg = "U' r' R2 U' R2' D' R2 U R' U' D'";
const validated = inspectPreSolve(scramble, inspection, alg, 'U');
assert(validated.cross && validated.pairs.length === 2 && validated.htm === 11);
// The solver expresses white-bottom states in its D-bottom coordinate frame.
// Conjugate each physical action through x2 to follow the same physical path.
const conjugate = token => {
  const key = C.stateKey(C.reframe(C.applyAlg(C.solvedState(), token.replace(/2'$/, '2')), 'x2'));
  const result = [...C.MOVES.keys()].find(t => C.stateKey(C.applyAlg(C.solvedState(), t)) === key);
  assert(result, token);
  return result;
};
const logicalInspection = inspection.split(' ').map(conjugate).join(' ');
const path = alg.split(' ').map(conjugate);
const queue = [''], frames = [], seen = new Set();
for (let i = 0; i < queue.length; i++) {
  const frame = queue[i], key = JSON.stringify(centersAfter(frame));
  if (seen.has(key)) continue;
  seen.add(key); frames.push(frame);
  for (const token of ['x','x2',"x'",'y','y2',"y'",'z','z2',"z'"]) queue.push([frame, token].filter(Boolean).join(' '));
}
const frameIndex = frames.findIndex(f => JSON.stringify(centersAfter(f)) === JSON.stringify(centersAfter(logicalInspection)));
assert(frameIndex >= 0);
const root = C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2');
const opts = { k: 2, exhaustive: true, maxDepth: 12, frameIndexes: [frameIndex], tracePath: path, faces: new Set(['U','D','R','r']) };
const result = enumerateWidePreSolve(root, opts);
assert(result.roots.some(r => r.htm === 11), JSON.stringify(result.diagnostics));
const legacy = enumerateWidePreSolve(root, { ...opts, exhaustive: false, nodeLimit: 10000, maxResults: 10, maxRot: 4 });
assert(legacy.roots.some(r => r.htm === 11), JSON.stringify(legacy.diagnostics));
const excluded = enumerateWidePreSolve(root, { ...opts, faces: new Set(['U','D','R']) });
assert.equal(excluded.roots.length, 0);
console.log(`Example path followed through actual DFS: ${result.diagnostics.nodes} nodes, result 11 HTM; excluding r prevents it.`);
console.log('This is a directed path check, not an exhaustive 12-HTM search.');
import * as S from '../src/solver.mjs';
import fs from 'node:fs';
import { algSpeed, normalizeAlg } from './mcc.mjs';
S.setMccFn(a => algSpeed(normalizeAlg(a)));
const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
// The public continuation path validates inspection, moves and the root's
// state rather than rejecting the legacy representation's trailing rotation.
const results = S.solveManyWithColor(scramble, tables, 'U', { engine: 'target-aware', xcross: 2, target: 'f2l', maxRot: 0,
  faces: new Set(['U','D','R','L','r']), preSolveInput: { inspection, alg: normalizeAlg(alg) } });
assert(results.length);
assert.equal(results[0].htm, 17);
assert.equal(algSpeed(normalizeAlg(alg)), 13.9);
assert.equal(results[0].inspection, inspection);
assert.equal(results[0].steps.find(s => s.stage === 'XXCross')?.alg, normalizeAlg(alg));
console.log('Verified directed root retains its display frame and continues to 17 HTM. Automatic discovery is tested separately.');
