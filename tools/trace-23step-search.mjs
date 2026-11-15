// Trace an isolated temporary copy; never edit production source files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { algSpeed } from './mcc.mjs';
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-23step-trace-'));
for (const name of fs.readdirSync('src').filter(n => n.endsWith('.mjs'))) fs.copyFileSync(path.join('src', name), path.join(temp, name));
const planner = path.join(temp, 'search-planner.mjs');
let source = fs.readFileSync(planner, 'utf8');
for (const [before, after] of [
  ['root.estimate = rootEstimate(root);', "root.estimate = rootEstimate(root); globalThis.__incidentTrace?.('generated', root);"],
  ['const began = performance.now(); stats.evaluatedRoots++;', "const began = performance.now(); stats.evaluatedRoots++; globalThis.__incidentTrace?.('evaluated', root);"],
  source.includes('if (pending.length > 384) pending.length = 384;')
    ? ['if (pending.length > 384) pending.length = 384;', "if (pending.length > 384) { for (const r of pending.slice(384)) globalThis.__incidentTrace?.('pending-cap', r); pending.length = 384; }"]
    : ['pending.splice(0, pending.length, ...retained);', "const keptForTrace = new Set(retained); for (const r of pending) if (!keptForTrace.has(r)) globalThis.__incidentTrace?.('pending-cap', r); pending.splice(0, pending.length, ...retained);"],
]) {
  if (!source.includes(before)) throw new Error('Trace anchor missing: ' + before);
  source = source.replace(before, after);
}
fs.writeFileSync(planner, source);
const C = await import(pathToFileURL(path.join(temp, 'cube.mjs')).href);
const S = await import(pathToFileURL(path.join(temp, 'solver.mjs')).href);
const O = await import(pathToFileURL(path.join(temp, 'orientation.mjs')).href);
const T = await import(pathToFileURL(path.join(temp, 'search-task.mjs')).href);
const E = await import(pathToFileURL(path.join(temp, 'centers.mjs')).href);
const { solveTargetAware } = await import(pathToFileURL(planner).href);
S.setMccFn(algSpeed);
const scramble = "U L' D2 L2 D' R2 F2 D B2 U2 F2 R2 L' F' L2 F' L R' B2";
const inspection = 'x z', alg = "L2 D2 U' B2 D'", color = 'R';
const canonicalKey = p => C.stateKey(O.reframeState(C.applyAlg(C.solvedState(), E.correctCenterOrientation(p)), O.COLOR_ROT[color]));
const target = canonicalKey([scramble, inspection, alg].join(' '));
const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const runs = [];
for (const macroPerState of [4, 12]) {
  const roots = new Map();
  globalThis.__incidentTrace = (stage, root) => {
    if (root.htm !== 5 || canonicalKey([scramble, root.inspection, root.alg].join(' ')) !== target) return;
    const signature = root.inspection + '|' + root.alg;
    const entry = roots.get(signature) || { inspection: root.inspection, alg: root.alg, origin: root.origin, events: [] };
    entry.events.push(stage); roots.set(signature, entry);
  };
  const opts = { target: 'full', mode: 'zb', xcross: 1, xcrossMarked: true, objective: 'htm', maxRot: 4,
    faces: null, preMaxDepth: 12, reuseResults: false, resultCount: 5, budgetMs: 10000,
    nodeLimit: 20000000, beam: 20, genPerState: 4, macroPerState };
  const reply = solveTargetAware(scramble, tables, color, opts);
  const { combos, ...diagnostics } = reply.diagnostics;
  runs.push({ macroPerState, matchingPhysicalRoots: [...roots.values()], best: reply.results[0],
    valid: reply.results.every(r => T.validateResult(scramble, r, { ...opts, humanF2L: true })), diagnostics });
}
delete globalThis.__incidentTrace;
const report = { note: 'Hooks added only to an isolated copy in a temporary directory; time-budget results are observational, not deterministic quality assertions.', tempDirectory: temp, runs };
fs.writeFileSync('docs/incident-2026-11-04-root-trace-current.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(runs.map(r => ({ macroPerState: r.macroPerState, htm: r.best?.htm, roots: r.matchingPhysicalRoots, valid: r.valid, evaluated: r.diagnostics.evaluatedRoots })), null, 2));
