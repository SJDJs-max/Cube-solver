import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { enumerateWidePreSolve } from '../src/presearch.mjs';
import { verifySolution } from './verify-solution.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';

S.setMccFn(a => algSpeed(normalizeAlg(a)));
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const root = C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2');
const parts = [];
for (let i = 0; i < 4; i++) parts.push(enumerateWidePreSolve(root, { k: 2, maxDepth: 12, nodeLimit: 5000000, maxResults: 8, maxRot: 4, frameIndexes: Array.from({ length: 24 }, (_, x) => x).filter(x => x % 4 === i) }));
const roots = parts.flatMap(p => p.roots);
console.log(`Direct example: ${roots.length} roots; budgets ${parts.map(p => `${p.diagnostics.nodes}/${p.diagnostics.lastDepth}`).join(', ')}`);
assert(roots.length, 'direct search produced no roots for the example');
const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const diagnostics = [];
const results = S.solveManyWithColor(scramble, tables, 'U', { xcross: 2, target: 'full', maxRot: 4, beam: 12, crossCand: 4, resultCount: 5, wMcc: 0.5, compute: true, genPerState: 3, directWide: true, preSearchOnly: true, directWidePrepared: { k: 2, roots, diagnostics: parts[0].diagnostics }, diagnostics });
if (!results.length) {
  console.log('sample roots', roots.slice(0, 8).map(r => ({ alg: r.alg, rot: S.rotCount(r.alg.split(' ')), mask: r.mask })));
  const partial = S.solveManyWithColor(scramble, tables, 'U', { xcross: 2, target: 'cross', maxRot: 4, resultCount: 10, directWide: true, preSearchOnly: true, directWidePrepared: { k: 2, roots, diagnostics: parts[0].diagnostics } });
  console.log('partial roots', partial.length, diagnostics);
}
assert(results.length, 'direct roots were not completed');
for (const result of results) verifySolution(scramble, result, 2);
assert(results.some(r => r.steps.some(s => /[rufldbMES]/.test(s.alg))), 'wide/slice moves missing');
console.log(`Direct candidates completed: ${results.length}, best ${results[0].htm} HTM, MCC ${results[0].mcc}`);
console.log(results[0].steps.map(s => `${s.stage}: ${s.alg}`).join(' / '));
