// Read-only replay of the 2026-11-04 incident. Production modules stay unchanged.
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { COLOR_ROT, reframeState, ORIENTATIONS, orientationIndex } from '../src/orientation.mjs';
import { correctCenterOrientation } from '../src/centers.mjs';
import { humanInsertion, solvedMask, crossSolved, validateResult, popcount } from '../src/search-task.mjs';
import { algSpeed } from './mcc.mjs';

S.setMccFn(algSpeed);
const scramble = "U L' D2 L2 D' R2 F2 D B2 U2 F2 R2 L' F' L2 F' L R' B2";
const inspection = 'x z', color = 'R';
const algorithms = ["L2 D2 U' B2 D'", "L F' L' F", 'R U R2 U R', "U R U2 R' U F' U' F", 'U2'];
const stages = ['XCross', 'F2L', 'F2L', 'ZBLS', 'AUF'];
const opts = { target: 'full', mode: 'zb', xcross: 1, xcrossMarked: true, objective: 'htm',
  maxRot: 4, maxHtm: 0, faces: null, preMaxDepth: 12, reuseResults: false, resultCount: 5 };
const witness = { color, inspection, preSolvePairs: 1, steps: algorithms.map((alg, i) => ({ stage: stages[i], alg, ...(i === 1 ? { marked: true } : {}) })) };
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
const tables = S.prepareTables(raw);
const brief = r => r && ({ htm: r.htm, mcc: r.mcc, inspection: r.inspection, steps: r.steps });
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const report = { scramble, opts, witness: { ...witness, htm: 23 }, sourceHashes: {}, validation: {}, grammar: {}, trace: [], continuations: [] };
const backupValidatorPath = new URL('../../cube-backups/cube-backup-20261104-1900/src/search-task.mjs', import.meta.url);
const backupValidator = fs.existsSync(backupValidatorPath) ? (await import(backupValidatorPath.href)).validateResult : null;
report.validation.backupWitnessWithoutSources = backupValidator ? backupValidator(scramble, witness, { ...opts, humanF2L: true }) : null;
for (const f of ['solver.mjs', 'search-task.mjs', 'search-planner.mjs', 'cube.mjs', 'orientation.mjs']) {
  const current = hash('src/' + f), backupPath = '../cube-backups/cube-backup-20261104-1900/src/' + f;
  report.sourceHashes[f] = { current, backup: fs.existsSync(backupPath) ? hash(backupPath) : null };
}
for (const humanF2L of [false, true]) report.validation[humanF2L] = validateResult(scramble, witness, { ...opts, humanF2L });
for (const alg of ['R U R\' R\' U R', algorithms[2], algorithms[1]]) report.grammar[alg] = { accepted: humanInsertion(alg), clean: S.cleanAlg(alg.split(' ')).join(' ') };
let path = [scramble, inspection].join(' ');
const stateFor = path => {
  const normalized = reframeState(C.applyAlg(C.solvedState(), correctCenterOrientation(path)), COLOR_ROT[color]);
  const endFrame = orientationIndex([C.invertAlg(COLOR_ROT[color]), path.slice(scramble.length).trim()].join(' '));
  return reframeState(normalized, ORIENTATIONS[endFrame]);
};
for (let i = 0; i < algorithms.length; i++) {
  path += ' ' + algorithms[i];
  const state = stateFor(path), mask = solvedMask(state);
  const normalized = reframeState(C.applyAlg(C.solvedState(), correctCenterOrientation(path)), COLOR_ROT[color]);
  const entry = { after: i, alg: algorithms[i], cross: crossSolved(state), mask, canonicalMask: solvedMask(normalized), pairs: popcount(mask), stateKey: C.stateKey(state), macros: [] };
  if (i < 3) for (let slot = 0; slot < 4; slot++) if (!(mask & (1 << slot))) {
    const lib = S.lookupMacros(state, slot, tables, opts);
    const generated = S.genMacros(state, slot, mask, { ...opts, humanF2L: true }, 12);
    const unrestricted = S.genMacros(state, slot, mask, { ...opts, humanF2L: false }, 12);
    entry.macros.push({ slot, library: lib.map(m => m.alg), generated: generated.map(m => m.alg), unrestricted: unrestricted.map(m => m.alg) });
  }
  if (i === 0) entry.marks = S.findMarkedPairs(state, null, 4, tables, 12, 'htm');
  if (i === 1) {
    const gen = S.genMacros(state, 3, mask, { ...opts, humanF2L: true }, 4);
    const lib = S.lookupMacros(state, 3, tables, opts);
    const seen = new Set();
    const ranked = gen.flatMap(m => [m, ...S.rotationExchangeVariants(m, opts)]).concat(lib)
      .flatMap(m => [m, ...S.ergonomicVariants(m, opts)])
      .sort((a, b) => Number(!!b.emptySlot) - Number(!!a.emptySlot))
      .filter(m => !seen.has(m.alg) && seen.add(m.alg))
      .sort((a, b) => a.htm - b.htm || a.mcc - b.mcc);
    entry.localRanking = ranked.map((m, index) => ({ rank: index + 1, alg: m.alg, cleaned: S.cleanAlg(m.alg.split(' ')).join(' '), htm: m.htm, mcc: m.mcc }));
    entry.sweep = [];
    for (const macroPerState of [4, 5, 6, 8, 12]) {
      const cr = { alg: algorithms[0], htm: 5, mask: 4, crossKind: 1, rootSteps: [witness.steps[0]], marked: { slot: 1, alg: algorithms[1] } };
      const rootState = stateFor([scramble, inspection, algorithms[0]].join(' '));
      const stats = { macroNodes: 0, llEvaluations: 0 };
      const result = S.continueFromPreSolve(rootState, cr, tables, { ...opts, humanF2L: true, beam: 20, genPerState: 4, macroPerState, searchStats: stats });
      entry.sweep.push({ macroPerState, result: brief(result), stats, valid: !!result && validateResult(scramble, { ...result, color, inspection, preSolvePairs: 1 }, { ...opts, humanF2L: true }) });
    }
  }
  report.trace.push(entry);
  if (i < 3) for (const humanF2L of [true, false]) {
    const stats = { macroNodes: 0, llEvaluations: 0 };
    const cr = { alg: algorithms.slice(0, i + 1).join(' '), htm: algorithms.slice(0, i + 1).reduce((n, a) => n + a.split(' ').length, 0), mask, crossKind: 1, rootSteps: witness.steps.slice(0, i + 1) };
    const result = S.continueFromPreSolve(state, cr, tables, { ...opts, humanF2L, beam: 60, genPerState: 12, macroPerState: 12, searchStats: stats });
    report.continuations.push({ after: i, humanF2L, result: brief(result), stats, valid: result ? validateResult(scramble, { ...result, color, inspection, preSolvePairs: 1 }, { ...opts, xcrossMarked: i > 0, humanF2L: true }) : null });
    if (i === 1 && humanF2L && result && backupValidator) report.validation.backupGeneratedWithSources = backupValidator(scramble, { ...result, color, inspection, preSolvePairs: 1 }, { ...opts, humanF2L: true });
  }
}
if (process.argv.includes('--search')) {
  const searches = [
    { name: 'provided-root', preSolveInput: { inspection, alg: algorithms[0] } },
    { name: 'provided-root-macro12', macroPerState: 12, preSolveInput: { inspection, alg: algorithms[0] } },
    { name: 'automatic', budgetMs: 10000, preSearchNodes: 20000000, beam: 20 },
    { name: 'automatic-macro12', macroPerState: 12, budgetMs: 10000, preSearchNodes: 20000000, beam: 20 },
  ];
  report.searches = searches.map(({ name, ...extra }) => {
    const r = solveTargetAware(scramble, tables, color, { ...opts, ...extra });
    return { name, results: r.results.map(brief), diagnostics: r.diagnostics };
  });
}
report.finalSolved = C.isSolved(C.applyAlg(C.solvedState(), correctCenterOrientation(path)));
// Preserve the original pre-fix incident measurements.
fs.writeFileSync('docs/incident-2026-11-04-diagnostic-current.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ validation: report.validation, grammar: report.grammar, masks: report.trace.map(t => t.mask), continuations: report.continuations.map(c => ({ after: c.after, humanF2L: c.humanF2L, htm: c.result?.htm, valid: c.valid })), searches: report.searches?.map(s => ({ name: s.name, bestHtm: s.results[0]?.htm, generated: s.diagnostics.generatedRoots, evaluated: s.diagnostics.evaluatedRoots })), finalSolved: report.finalSolved }, null, 2));
