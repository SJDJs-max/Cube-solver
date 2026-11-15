import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { enumerateWidePreSolve } from '../src/presearch.mjs';
import { verifySolution } from './verify-solution.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';

S.setMccFn(a => algSpeed(normalizeAlg(a)));
const pool = JSON.parse(fs.readFileSync('web/public/wca-cubing.json', 'utf8')).scrambles;
const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const report = { date: new Date().toISOString(), color: 'U', mode: 'ZB', preSolve: 'XXCross', nodes: 1200000, cases: [] };
for (const index of [3, 21, 51, 57, 98]) {
  const scramble = pool[index], root = C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2');
  const opts = { xcross: 2, maxRot: 4, beam: 8, crossCand: 4, resultCount: 1, wMcc: 0.5, compute: true, genPerState: 3 };
  let start = performance.now();
  const face = S.solveManyWithColor(scramble, tables, 'U', opts)[0];
  const faceMs = Math.round(performance.now() - start);
  start = performance.now();
  const direct = enumerateWidePreSolve(root, { k: 2, maxDepth: 12, nodeLimit: report.nodes, maxResults: 12, maxRot: 4 });
  const searchMs = Math.round(performance.now() - start);
  start = performance.now();
  const combined = direct.roots.length ? S.solveManyWithColor(scramble, tables, 'U', { ...opts, directWide: true, preSearchOnly: true, directWidePrepared: { k: 2, ...direct } })[0] : null;
  const completionMs = Math.round(performance.now() - start);
  if (face) verifySolution(scramble, face, 2);
  if (combined) verifySolution(scramble, combined, 2);
  const compact = r => r ? { htm: r.htm, mcc: r.mcc, score: r.score, steps: r.steps } : null;
  const winner = !face ? combined : !combined || face.score <= combined.score ? face : combined;
  const result = { index, scramble, face: compact(face), direct: compact(combined), best: winner === face ? 'face' : winner ? 'direct' : null, faceMs, searchMs, completionMs, diagnostics: direct.diagnostics };
  report.cases.push(result);
  console.log(JSON.stringify({ index, face: face?.htm, direct: combined?.htm, best: result.best, faceMs, searchMs, completionMs, reason: direct.diagnostics.stopped }));
}
fs.writeFileSync('docs/direct-full-benchmark.json', JSON.stringify(report, null, 2));
if (report.cases.some(r => !r.best)) process.exitCode = 1;
