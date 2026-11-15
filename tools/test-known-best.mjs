// Run a case in a fresh process: node tools/test-known-best.mjs [case-id] [--timed]
// With no case id, spawn separate processes so every automatic search is cold.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { validateResult, compareResults } from '../src/search-task.mjs';
// Match the production worker's native MCC module. A VM-wrapped evaluator
// adds unrelated overhead to a wall-clock search regression.
import '../web/vendor/algSpeed.js';
const cases = JSON.parse(fs.readFileSync('data/solver-regression-cases.json', 'utf8')).cases;
const caseId = process.argv.slice(2).find(a => !a.startsWith('--'));
const timed = process.argv.includes('--timed');
const effort = Number(process.argv.find(a => a.startsWith('--effort='))?.split('=')[1] || 3);
const verificationDate = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
if (!caseId) {
  for (const c of cases) {
    const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), c.id, `--effort=${effort}`, ...(timed ? ['--timed'] : [])], { stdio: 'inherit', windowsHide: true });
    assert.equal(run.status, 0, `known-best regression failed: ${c.id}`);
  }
} else {
  const c = cases.find(c => c.id === caseId); assert(c, 'Unknown regression case: ' + caseId);
  S.setMccFn(alg => globalThis.algSpeed(alg));
  const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
  raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
  const tables = S.prepareTables(raw);
  const opts = { ...c.options, color: c.color, faces: null, beam: 20, genPerState: 4, resultCount: 10,
    reuseResults: false, seedResults: [], deterministic: !timed, budgetMs: 10000, nodeLimit: 20000000, extensions: [] };
  if (effort === 5) Object.assign(opts, (await import('../src/search-profiles.mjs')).searchProfile(5));
  const file = 'data/solver-best-known-results.json';
  const ledger = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { schemaVersion: 1, cases: {} };
  const prior = ledger.cases[c.id];
  const bound = Math.min(c.reference.htm, prior?.best?.htm ?? Infinity);
  const LL = new Set(['ZBLL', 'OLL', 'PLL', 'COLL', 'OLLCP', '1LLL']);
  const skip = r => !r.steps.some(s => LL.has(s.stage));
  const skipCandidates = [];
  // Deliberately do not validate/apply a witness before automatic discovery.
  const reply = solveTargetAware(c.scramble, tables, c.color, { ...opts, onCandidate: r => {
    if (c.requireLastLayerSkip && r.htm <= c.reference.htm && skip(r)) skipCandidates.push(r);
  } });
  const { combos, ...diagnostics } = reply.diagnostics;
  const best = reply.results[0];
  fs.writeFileSync(`docs/regression-${c.id}${effort === 5 ? '-strength5' : ''}${timed ? '-timed' : ''}.json`, JSON.stringify({ caseId, opts, bound, result: best, skipCandidate: skipCandidates[0], diagnostics }, null, 2) + '\n');
  assert(best && best.htm <= bound, `${c.label}: expected <=${bound}, got ${best?.htm}`);
  for (const r of [...reply.results, ...skipCandidates]) {
    assert.equal(r.searchMode, 'automatic'); assert.notEqual(r.preSolveSource, 'verified-input');
    assert(validateResult(c.scramble, r, { ...opts, humanF2L: true }));
  }
  if (c.requireDistinctPlans) assert.equal(new Set(reply.results.map(r => S.solutionPlanKey(c.scramble, r))).size, reply.results.length,
    `${c.label}: equivalent plans still occupy result slots`);
  if (c.requireLastLayerSkip) assert(skipCandidates.length, `${c.label}: no automatic last-layer skip <=${c.reference.htm}`);
  const reference = { ...c.reference, color: c.color, preSolvePairs: c.options.xcross };
  assert(validateResult(c.scramble, reference, { ...opts, humanF2L: true }), 'invalid user witness');
  assert.equal(S.htmOf(reference.steps.flatMap(s => s.alg.split(' '))), c.reference.htm);
  // A failed/slower run never rewrites the known-best bar or loses its moves.
  const sourceHashes = Object.fromEntries(['solver.mjs', 'search-planner.mjs', 'search-session.mjs', 'search-task.mjs'].map(f => [f, createHash('sha256').update(fs.readFileSync('src/' + f)).digest('hex')]));
  const choose = (old, next) => !old || compareResults(next, old, 'htm') < 0 ? next : old;
  const referenceScored = { ...reference, mcc: S.mccOf(reference.steps.map(s => s.alg).join(' ')), objective: 'htm' };
  const recordedBest = choose(prior?.best || referenceScored, best);
  const recordedSkip = c.requireLastLayerSkip ? skipCandidates.reduce((a, b) => choose(a, b), prior?.bestSkip || referenceScored) : undefined;
  ledger.cases[c.id] = { label: c.label, scramble: c.scramble, color: c.color, options: c.options,
    userReference: c.reference, best: recordedBest, bestSkip: recordedSkip,
    lastVerification: { date: verificationDate, timed, htm: best.htm, bound, sourceHashes } };
  fs.writeFileSync(file, JSON.stringify(ledger, null, 2) + '\n');
  console.log(`${c.id}: automatic ${best.htm} HTM (known-best bar ${bound})${c.requireLastLayerSkip ? ', last-layer skip verified' : ''}`);
}
