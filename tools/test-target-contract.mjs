// A real library case with competing insertions: four moves leave a long LL;
// five moves solve the cube. A F2L-only beam of width one must not decide the
// full-solve winner before the last layer is evaluated.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { validateResult } from '../src/search-task.mjs';
import { algSpeed } from './mcc.mjs';

S.setMccFn(algSpeed);
const raw = JSON.parse(fs.readFileSync(new URL('../web/public/data.json', import.meta.url), 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync(new URL('../web/public/cfop.json', import.meta.url), 'utf8'));
const tables = S.prepareTables(raw), scramble = "R' F' U F R";
const state = C.applyAlg(C.solvedState(), scramble);
const algorithms = ["U B U2 B'", "R' F' U' F R"];
for (const alg of algorithms) assert(raw.f2l.some(m => m.alg === alg) || S.lookupMacros(state, 3, tables, { faces: null, maxRot: 0 }).some(m => m.alg === alg), `fixture must use verified library insertions: ${alg}`);
const lib = algorithms.map(alg => ({ alg, toks: S.parseTokens(alg), htm: S.htmOf(alg.split(' ')),
  mcc: algSpeed(alg), rot: 0, faces: new Set(alg.split(' ').map(t => t[0])), req: 0, emptySlots: [] }));
const fixture = { ...tables, f2l: [new Map(), new Map(), new Map(), new Map([['0:7|0:7', lib]])] };
const root = { alg: '', htm: 0, mask: 7, crossKind: 2 };
const opts = { mode: 'cfop', beam: 1, macroPerState: 2, genPerState: 0, compute: false,
  faces: new Set('URFDLB'), maxRot: 0, ergo: false, objective: 'htm', extensions: [] };
const partial = S.continueFromPreSolve(state, root, fixture, { ...opts, target: 'f2l' });
const full = S.continueFromPreSolve(state, root, fixture, { ...opts, target: 'full' });
const truncated = S.continueFromPreSolve(state, root, fixture, { ...opts, target: 'full', targetAwareFeedback: false });
assert.equal(partial.htm, 4);
assert.equal(full.htm, 5);
assert(truncated.htm > full.htm);
const asFull = result => ({ ...result, color: 'D', inspection: '', preSolvePairs: 2, objective:'htm' });
assert.equal(S.deduplicateSolutions(scramble, [asFull(full), asFull(truncated)], 10).length, 2,
  'Different intermediate F2L states must remain different full-solve plans');
const cursorAnswers = [...S.continueFromPreSolveCursor(state, root, fixture, { ...opts, target: 'full' })]
  .map(e => e.candidate).filter(Boolean);
assert(cursorAnswers.some(r => r.htm === 5), 'continuous continuation must inspect the better full-solve branch');
for (const [result, target] of [[partial, 'f2l'], [full, 'full']]) {
  assert(validateResult(scramble, { ...result, color: 'D', inspection: '', preSolvePairs: 2 }, { ...opts, target, xcross: 2, humanF2L: true }));
}
console.log(`F2L selects ${partial.htm}; full solve selects ${full.htm}; prematurely truncated full solve needs ${truncated.htm}.`);
