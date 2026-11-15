globalThis.self = { onmessage: null, postMessage: msg => { if (msg.progress) return; console.log('FINAL', JSON.stringify({ n: msg.results?.length, top: (msg.results||[]).slice(0,10).map(r => ({ htm: r.htm, mcc: r.mcc, inspection: r.inspection, alg: r.steps[0]?.alg, rot: r.rot })), diag: { proved: msg.diagnostics?.provedOptimal, stopped: msg.diagnostics?.stopped } }, null, 1)); } };
await import('../web/exhaustive-worker.mjs');
const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
for (const objective of ['htm', 'mcc']) {
  console.log('===', objective);
  self.onmessage({ data: { scramble, color: 'U', k: 2, maxDepth: 12, faces: null, resultCount: 10, objective, maxRot: 4, maxHtm: 0, budgetMs: 6000 } });
}
