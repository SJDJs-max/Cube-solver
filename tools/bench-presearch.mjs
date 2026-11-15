import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { centersSolved } from '../src/centers.mjs';
import { enumerateWidePreSolve } from '../src/presearch.mjs';

const pool = JSON.parse(fs.readFileSync('web/public/wca-cubing.json', 'utf8')).scrambles;
// Reproducible sample from the offline WCA scramble pool.
const indices = [3, 21, 51, 57, 98];
const report = { date: new Date().toISOString(), color: 'U', goal: 'XXCross', cases: [] };
S.buildCrossTable();
for (const index of indices) {
  const scramble = pool[index], root = C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2');
  const started = performance.now(), faceDiagnostics = [];
  const face = S.enumerateXCrosses(root, null, 2, 12, 0, 200000, 12, true, faceDiagnostics);
  const faceMs = Math.round(performance.now() - started), wideStart = performance.now();
  const wide = enumerateWidePreSolve(root, { k: 2, maxDepth: 12, nodeLimit: 1200000, maxResults: 12, maxRot: 4 });
  const wideMs = Math.round(performance.now() - wideStart);
  for (const r of wide.roots) {
    const st = C.applyAlg(C.cloneState(root), r.alg);
    const cross = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB].every(e => st.epos[e] === e && st.erot[e] === 0);
    const pairs = S.SLOTS.filter(s => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0).length;
    if (!cross || pairs < 2 || !centersSolved(r.alg)) throw new Error(`invalid direct candidate: ${index} ${r.alg}`);
  }
  const item = { index, scramble, face: { elapsedMs: faceMs, candidates: face.length, minHtm: face.length ? Math.min(...face.map(r => r.htm)) : null, budgetExhausted: faceDiagnostics.filter(x => x.stopped === 'nodes').length }, direct: { elapsedMs: wideMs, candidates: wide.roots.length, minHtm: wide.roots.length ? Math.min(...wide.roots.map(r => r.htm)) : null, ...wide.diagnostics } };
  report.cases.push(item);
  console.log(JSON.stringify(item));
}
fs.writeFileSync('docs/presearch-benchmark.json', JSON.stringify(report, null, 2));
