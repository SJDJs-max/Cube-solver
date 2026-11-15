// Reproduce the 17-HTM F2L example without changing the production solver.
// node tools/diagnose-f2l-17.mjs [--solve]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { centersAfter } from '../src/centers.mjs';
import { inspectPreSolve } from '../src/presearch.mjs';
import { algSpeed } from './mcc.mjs';

const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
const inspection = "x' z'";
const prefix = "U' r' R2 U' R2 D' R2 U R' U' D'";
const pairs = ["R' U' R", "L' U' L"];
const all = [...C.MOVES.keys()];
const face = all.filter(t => 'URFDLB'.includes(t[0]));
const stateKey = alg => C.stateKey(C.applyAlg(C.solvedState(), alg));
const centerKey = alg => JSON.stringify(centersAfter(alg));
const frames = [], seen = new Set(), queue = [''];
for (let i = 0; i < queue.length; i++) {
  const frame = queue[i], key = centerKey(frame);
  if (seen.has(key)) continue;
  seen.add(key); frames.push(frame);
  for (const r of ['x', 'x2', "x'", 'y', 'y2', "y'", 'z', 'z2', "z'"])
    queue.push([frame, r].filter(Boolean).join(' '));
}
const reframeAlg = (alg, frame) => alg.split(/\s+/).filter(Boolean).map(t => {
  let st = C.applyAlg(C.solvedState(), t);
  for (const r of frame.split(/\s+/).filter(Boolean)) st = C.reframe(st, r);
  const key = C.stateKey(st);
  const converted = all.find(m => stateKey(m) === key);
  assert(converted, `cannot conjugate ${t} by ${frame}`);
  return converted;
}).join(' ');

const checks = [prefix, ...pairs.map((_, i) => [prefix, ...pairs.slice(0, i + 1)].join(' '))]
  .map(alg => inspectPreSolve(scramble, inspection, alg, 'U'));
assert.deepEqual(checks.map(c => c.pairs.length), [2, 3, 4]);
assert.deepEqual(checks.map(c => c.htm), [11, 14, 17]);
console.log('Original stages:', JSON.stringify(checks));
console.log('White center after inspection / XXC:', centersAfter(inspection)[0], centersAfter(`${inspection} ${prefix}`)[0]);

// Absorb each wide move's center rotation into its coordinate frame. This
// gives the same physical path using ordinary face turns and a final frame.
let frame = inspection;
const normalized = [];
for (const token of [prefix, ...pairs].join(' ').split(' ')) {
  const next = frames.find(f => centerKey(f) === centerKey(`${frame} ${token}`));
  const key = stateKey(`${frame} ${token} ${C.invertAlg(next)}`);
  const turn = face.find(m => stateKey(m) === key);
  assert(turn, `cannot normalize ${token}`);
  normalized.push(turn); frame = next;
}
const displayInspection = ['', 'y', 'y2', "y'"].map(y => ['x2', y].filter(Boolean).join(' '))
  .find(f => centerKey(f) === centerKey(frame));
assert(displayInspection, 'expected a white-down final frame');
const displayed = reframeAlg(normalized.join(' '), displayInspection).split(' ');
const equivalent = [displayed.slice(0, 11).join(' '), displayed.slice(11, 14).join(' '), displayed.slice(14).join(' ')];
assert.equal(stateKey(`${inspection} ${prefix} ${pairs.join(' ')}`), stateKey(`${displayInspection} ${equivalent.join(' ')}`));
assert.equal(inspectPreSolve(scramble, displayInspection, equivalent.join(' '), 'U').pairs.length, 4);
console.log('Equivalent face-only solution:', JSON.stringify({ inspection: displayInspection, stages: equivalent, htm: 17 }));

if (process.argv.includes('--solve')) {
  S.setMccFn(algSpeed);
  const tables = S.prepareTables(JSON.parse(fs.readFileSync(new URL('../web/public/data.json', import.meta.url), 'utf8')));
  const opts = { target: 'f2l', xcross: 2, mode: 'zb', objective: 'htm', wMcc: 0,
    maxRot: 4, maxHtm: 0, preMaxDepth: 12, beam: 20, crossCand: 4,
    resultCount: 10, compute: true, genPerState: 3, preContinueToDepth: false };
  const summarize = r => ({ htm: r.htm, mcc: r.mcc, inspection: r.inspection, steps: r.steps });
  const diagnostics = [];
  const normal = S.solveManyWithColor(scramble, tables, 'U', { ...opts, directWide: false, diagnostics });
  console.log('Normal early pipeline:', JSON.stringify({ results: normal.slice(0, 2).map(summarize), diagnostics }));
  // Supply only the known root to isolate downstream F2L from root discovery.
  const yaw = displayInspection.split(' ').slice(1).join(' ');
  const alg = reframeAlg(equivalent[0], C.invertAlg(yaw));
  const root = C.reframe(C.applyAlg(C.solvedState(), scramble), 'x2');
  const st = C.applyAlg(C.cloneState(root), alg);
  const enumerated = S.enumerateXCrosses(root, null, 2, 12, 0, null, 12, true);
  const f2lKey = state => [state.cpos.slice(4), state.crot.slice(4), state.epos.slice(4), state.erot.slice(4)]
    .map(a => [...a].join(',')).join('|');
  console.log('Legacy face root discovery:', JSON.stringify({
    count: enumerated.length,
    depths: Object.fromEntries([...new Set(enumerated.map(r => r.htm))].map(d => [d, enumerated.filter(r => r.htm === d).length])),
    includesKnownAlgorithm: enumerated.some(r => r.alg === alg),
    includesKnownF2LState: enumerated.some(r => f2lKey(C.applyAlg(C.cloneState(root), r.alg)) === f2lKey(st)),
  }));
  const mask = S.SLOTS.reduce((bits, s, i) => bits | ((st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0) ? 1 << i : 0), 0);
  assert.equal(inspectPreSolve(scramble, 'x2', alg, 'U').pairs.length, 2);
  const injected = S.solveManyWithColor(scramble, tables, 'U', { ...opts, useExactPreSolve: false,
    directWide: true, preSearchOnly: true, directWidePrepared: { k: 2, roots: [{ alg,
      toks: alg.split(' ').map(t => C.MOVES.get(t)), htm: 11, mask, crossKind: 2, directWide: true }], diagnostics: {} } });
  assert(injected.length, 'known root produced no F2L result');
  assert(injected[0].htm <= 17, `known root continuation regressed to ${injected[0].htm}`);
  console.log('Known root continuation:', JSON.stringify({ root: alg, results: injected.slice(0, 2).map(summarize) }));
}
