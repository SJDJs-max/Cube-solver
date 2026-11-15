// Regression: a 1LLL formula whose stored form starts with a whole-cube
// rotation must be rewritten as "preAUF + body", enter the candidate pool, and
// produce a verifiable solve (the reported 29-step CFOP case).
// node tools/test-1lll-auf.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import * as P from '../src/search-planner.mjs';
import { algSpeed } from './mcc.mjs';

S.setMccFn(algSpeed);
const scramble = "L2 F D2 R L2 B2 U B' L2 F2 D2 L B2 D2 L2 F2 U2 L D";
const xxc = "F D R r' U F' U' L2 R' r";
const raw = JSON.parse(fs.readFileSync(new URL('../web/public/data.json', import.meta.url), 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync(new URL('../web/public/cfop.json', import.meta.url), 'utf8'));
const tables = S.prepareTables(raw);
const st = C.applyAlg(C.applyAlg(C.solvedState(), scramble), xxc);

// 1. The LL step is considered even though the stored formula carries several
// rotations, and the leading rotation is gone from the displayed algorithm.
const o = { extensions: ['onelll'], maxRot: 4, maxHtm: 0, faces: new Set('URFDLBrl'), ergo: true, objective: 'htm', wMcc: 0 };
const r = S.finishCFOP({ st, steps: [{ stage: 'XXXXCross', alg: xxc }] }, tables, o);
assert(r, 'finishCFOP returned nothing');
const ll = r.steps.find(s => s.stage === '1LLL');
assert(ll, '1LLL stage missing');
assert(!ll.alg.split(' ').includes('y2'), `leading y2 was not replaced: ${ll.alg}`);
assert(r.htm <= 26, `expected <= 26 HTM, got ${r.htm}`);
const physical = [scramble, ...r.steps.map(s => s.alg)].join(' ');
assert(S.solvedUpToRotation(physical), '1LLL solution does not solve');

// 2. The target-aware planner keeps a 1LLL result for the same root.
const out = P.solveTargetAware(scramble, tables, 'D', {
  target: 'full', mode: 'cfop', xcross: 4, extensions: ['onelll'],
  faces: new Set('URFDLBrl'), preSolveInput: { alg: xxc }, resultCount: 2,
});
assert(out.results.length, 'planner returned no result');
const best = out.results[0];
assert(best.steps.some(s => s.stage === '1LLL'), 'planner did not use 1LLL');
assert(best.htm <= 26, `planner HTM ${best.htm} > 26`);
const path = [scramble, best.inspection, ...best.steps.map(s => s.alg)].filter(Boolean).join(' ');
assert(S.solvedUpToRotation(path), 'planner result does not solve');

console.log(JSON.stringify({
  direct: { htm: r.htm, mcc: r.mcc, steps: r.steps.map(s => [s.stage, s.alg]) },
  planner: { htm: best.htm, mcc: best.mcc, steps: best.steps.map(s => [s.stage, s.alg]) },
}));
console.log('1LLL AUF TEST PASSED');
