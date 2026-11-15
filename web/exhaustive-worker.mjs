import './vendor/algSpeed.js';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';

S.setMccFn(alg => globalThis.algSpeed(alg));
let tables;
function run(data, dataWarmupMs = 0) {
  const live = [], seen = new Set();
  let lastSent = 0;
  const reply = solveTargetAware(data.scramble, tables, data.color, {
    ...data, target: 'cross', xcross: data.k, preMaxDepth: data.maxDepth,
    onCandidate(result) {
      const key = `${result.inspection}|${result.steps.map(s => s.alg).join(' ')}`;
      if (seen.has(key)) return;
      seen.add(key);
      const distinct = S.deduplicateSolutions(data.scramble, [...live, result], data.resultCount || 10);
      live.splice(0, live.length, ...distinct);
    },
    onProgress(diagnostics) {
      if (performance.now() - lastSent < 100) return;
      self.postMessage({ progress: true, results: live, diagnostics: { ...diagnostics, warmupMs: diagnostics.warmupMs + dataWarmupMs, dataWarmupMs } }); lastSent = performance.now();
    },
  });
  self.postMessage({ results: reply.results, diagnostics: { ...reply.diagnostics, warmupMs: reply.diagnostics.warmupMs + dataWarmupMs, dataWarmupMs }, restrictedOrientations: false });
}
self.onmessage = ({ data }) => {
  try {
    if (data.xcrossMarked && !tables) {
      const loadStarted = performance.now();
      return fetch('./public/data.json').then(r => { if (!r.ok) throw new Error('公式数据加载失败'); return r.json(); })
        .then(raw => { tables = S.prepareTables(raw); run(data, Math.round(performance.now() - loadStarted)); })
        .catch(error => self.postMessage({ error: error.message || String(error) }));
    }
    run(data);
  } catch (error) { self.postMessage({ error: error.message || String(error) }); }
};
