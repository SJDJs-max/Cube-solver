// Total-aware ZBLS probe: search for a ZBLS whose complete suffix (ZBLL or
// LL skip) beats the table/current result.  Unlike the shortest-ZBLS probe,
// this scores every candidate through finishLL before accepting it.
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { searchProfile } from '../src/search-profiles.mjs';
import { solvedMask } from '../src/search-task.mjs';
import { COLOR_ROT, reframeState } from '../src/orientation.mjs';
import { correctCenterOrientation } from '../src/centers.mjs';

const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
const tables = S.prepareTables(raw);
S.buildCrossTable();

const f2lDone = st => {
  for (let i = 4; i < 8; i++) if (st.cpos[i] !== i || st.crot[i] !== 0) return false;
  for (let i = 4; i < 12; i++) if (st.epos[i] !== i || st.erot[i] !== 0) return false;
  return true;
};
const eoDone = st => [0, 1, 2, 3].every(e => C.edgeOri(st, e) === 0);
const pairH = (st, slot, dist) => {
  const p = S.SLOTS[slot];
  const d = dist[(st.cpos[p.c] * 24 + st.crot[p.c]) * 288 + st.epos[p.e] * 24 + st.erot[p.e]];
  return d === 255 ? 9 : d;
};
const FACE_TOKENS = S.FACE_TOKENS, FACE_MV = FACE_TOKENS.map(t => C.MOVES.get(t));

const FACE_NORMAL = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] };
const mul = (m, v) => [0, 1, 2].map(i => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const refNormal = faces => { for (const f of ['U', 'D', 'F', 'B', 'R', 'L']) if (faces.includes(f)) return FACE_NORMAL[f]; };
const edgeAt = (st, pos) => {
  const piece = C.edgeAt(st, pos);
  const ref = refNormal(C.EDGE_FACES[pos]);
  const sticker = mul(C.ROT24[st.erot[piece]], refNormal(C.EDGE_FACES[piece]));
  return Math.abs(dot(sticker, ref)) === 1 ? 0 : 1;
};
const eoKey = st => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => edgeAt(st, i)).join('');
const eoSrc = [], eoAdd = [];
for (const token of FACE_TOKENS) {
  const st = C.applyAlg(C.solvedState(), token), src = new Array(12), add = new Array(12);
  for (let p = 0; p < 12; p++) src[st.epos[p]] = p;
  for (let i = 0; i < 12; i++) add[i] = edgeAt(st, i);
  eoSrc.push(src); eoAdd.push(add);
}
const eoDist = new Map([[new Array(12).fill(0).join(''), 0]]);
{
  let frontier = [new Array(12).fill(0)];
  for (let d = 0; d < 12 && frontier.length; d++) {
    const next = [];
    for (const arr of frontier) for (let m = 0; m < FACE_TOKENS.length; m++) {
      const nx = eoSrc[m].map((s, i) => arr[s] ^ eoAdd[m][i]), key = nx.join('');
      if (eoDist.has(key)) continue;
      eoDist.set(key, d + 1); next.push(nx);
    }
    frontier = next;
  }
}
const heuristic = (st, dists) => {
  let h = S.crossDist(st) ?? 9;
  for (let s = 0; s < 4; s++) h = Math.max(h, pairH(st, s, dists[s]));
  return Math.max(h, eoDist.get(eoKey(st)) ?? 9);
};

const baseOptions = { target: 'full', mode: 'zb', objective: 'htm', maxRot: 4, maxHtm: 0,
  preMaxDepth: 12, faces: null, extensions: [], compute: true, humanF2L: true, ergo: true };
const LL_STAGES = new Set(['ZBLL', 'OLL', 'PLL', 'COLL', 'OLLCP', '1LLL']);

function canonicalBefore(scramble, color, result, index) {
  const prefix = [scramble, result.inspection, ...result.steps.slice(0, index).map(s => s.alg)].filter(Boolean).join(' ');
  return reframeState(C.applyAlg(C.solvedState(), correctCenterOrientation(prefix)), COLOR_ROT[color]);
}

function searchTotal(before, slot, prefixSteps, baselineTotal, opts = {}) {
  const prefixHtm = S.htmOf(prefixSteps.flatMap(s => s.alg.split(/\s+/).filter(Boolean)));
  const maxDepth = Math.min(14, opts.maxDepth ?? 12);
  const budget = opts.nodeBudget ?? 600000;
  const deadline = performance.now() + (opts.ms ?? 2000);
  const dists = [0, 1, 2, 3].map(s => S.pairDistTable(s));
  const path = [], out = { best: null, llSkips: [], nodes: 0, evaluations: 0, timedOut: false };
  let bestTotal = baselineTotal;
  const evaluate = (cur, g, alg) => {
    out.evaluations++;
    const steps = [...prefixSteps.map(s => ({ ...s })), { stage: 'ZBLS', slot: S.SLOTS[slot].name, caseId: 'total-probe', alg }];
    const fin = S.finishLL({ st: cur, steps }, tables, baseOptions);
    if (!fin) return;
    const suffix = fin.steps.slice(steps.length);
    const suffixHtm = S.htmOf(suffix.flatMap(s => s.alg.split(/\s+/).filter(Boolean)));
    const llSkip = !suffix.some(s => LL_STAGES.has(s.stage));
    const record = { zbls: alg, zblsHtm: g, total: fin.htm, suffixHtm, llSkip, suffix: suffix.map(s => `${s.stage}:${s.alg}`) };
    if (llSkip && out.llSkips.length < 3) out.llSkips.push(record);
    if (record.total < bestTotal) { bestTotal = record.total; out.best = record; }
  };
  const dfs = (cur, g, limit, previous) => {
    if (out.nodes >= budget || performance.now() > deadline) { out.timedOut = true; return; }
    out.nodes++;
    // A ZBLS of length g can only improve if prefix + g is already below the
    // current best; a suffix cannot make a solution shorter than its prefix.
    if (prefixHtm + g >= bestTotal) return;
    if (g + heuristic(cur, dists) > limit) return;
    if (g > 0 && f2lDone(cur) && eoDone(cur)) { evaluate(cur, g, path.join(' ')); return; }
    if (g >= limit) return;
    for (let m = 0; m < FACE_TOKENS.length; m++) {
      const token = FACE_TOKENS[m], face = token[0];
      if (face === previous) continue;
      const next = C.cloneState(cur);
      C.applyMove(next, FACE_MV[m]);
      path.push(token);
      dfs(next, g + 1, limit, face);
      path.pop();
      if (out.nodes >= budget || performance.now() > deadline) { out.timedOut = true; return; }
    }
  };
  for (let limit = heuristic(before, dists); limit <= maxDepth; limit++) {
    if (prefixHtm + limit >= bestTotal) break;
    dfs(C.cloneState(before), 0, limit, -1);
    if (out.nodes >= budget || performance.now() > deadline) break;
  }
  return out;
}

function runCase(caseId, scramble, color, baseline) {
  const index = baseline.steps.findIndex(s => s.stage === 'ZBLS');
  if (index < 0) { console.log(caseId, 'no ZBLS'); return null; }
  const before = canonicalBefore(scramble, color, baseline, index);
  const slot = S.SLOTS.findIndex((_, s) => !(solvedMask(before) & (1 << s)));
  const prefixSteps = baseline.steps.slice(0, index);
  const tableZbls = baseline.steps[index];
  const t0 = Date.now();
  const result = searchTotal(before, slot, prefixSteps, baseline.htm, { maxDepth: 12, nodeBudget: 600000, ms: 2000 });
  const ms = Date.now() - t0;
  const improvement = result.best ? baseline.htm - result.best.total : 0;
  console.log(`${caseId.padEnd(22)} base ${String(baseline.htm).padStart(3)}  table ZBLS ${String(S.htmOf(tableZbls.alg.split(/\s+/))).padStart(2)}  ` +
    `best ${result.best ? result.best.total : '--'}  improvement ${improvement > 0 ? '+' + improvement : improvement}  ` +
    `LLskip ${result.llSkips.length}  nodes ${result.nodes}  evals ${result.evaluations}  ${ms}ms`);
  if (result.best) console.log(`  IDA: ${result.best.zbls} | suffix ${result.best.suffixHtm} [${result.best.suffix.join(' | ')}]`);
  return {
    caseId, scramble, color, baselineTotal: baseline.htm,
    tableZbls: { alg: tableZbls.alg, htm: S.htmOf(tableZbls.alg.split(/\s+/)), caseId: tableZbls.caseId || '' },
    best: result.best, improvement, llSkips: result.llSkips,
    nodes: result.nodes, evaluations: result.evaluations, ms, timedOut: result.timedOut,
  };
}

const known = JSON.parse(fs.readFileSync('docs/regression-white-full-22.json', 'utf8'));
const previous = JSON.parse(fs.readFileSync('docs/zbls-ida-probe-2026-11-15.json', 'utf8'));
const rows = [];
const knownRow = runCase('known-white-full-22', "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'", 'U', known.result);
if (knownRow) rows.push(knownRow);

for (const [i, scramble] of previous.randomScrambles.entries()) {
  const opts = { ...searchProfile(3), ...baseOptions, budgetMs: 6000, resultCount: 1, xcross: 0, xcrossMarked: false, effort: 3, directWide: true };
  let reply;
  try { reply = solveTargetAware(scramble, tables, 'U', opts); }
  catch (error) { console.log(`random-${i + 1}`, 'ERR', error.message); continue; }
  const baseline = reply.results[0];
  if (!baseline) { console.log(`random-${i + 1}`, 'NO RESULT'); continue; }
  const row = runCase(`random-${i + 1}`, scramble, 'U', baseline);
  if (row) rows.push(row);
}

fs.writeFileSync('docs/zbls-total-probe-2026-11-15.json', JSON.stringify({
  date: new Date().toISOString(),
  known: 'docs/regression-white-full-22.json',
  randomSeed: previous.randomSeed,
  randomScrambles: previous.randomScrambles,
  rows,
}, null, 2) + '\n');
console.log('wrote docs/zbls-total-probe-2026-11-15.json');
