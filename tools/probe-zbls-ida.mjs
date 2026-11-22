// Offline probe: would a ZBLS IDA (pair + edge orientation) improve on the
// table/current fallback?  This file is a test harness, not part of the app.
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
const ALL_DEPTHS = process.argv.includes('--all-depths');
const NODE_BUDGET = Number(process.argv.find(a => a.startsWith('--budget='))?.split('=')[1] || 60000);
const MAX_ALGS = ALL_DEPTHS ? 8 : 2;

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
const FACE_TOKENS = S.FACE_TOKENS;
const FACE_MV = FACE_TOKENS.map(t => C.MOVES.get(t));

// Exact edge-orientation pattern distance, by position.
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

function heuristic(st, dists) {
  let h = S.crossDist(st) ?? 9;
  for (let s = 0; s < 4; s++) h = Math.max(h, pairH(st, s, dists[s]));
  return Math.max(h, eoDist.get(eoKey(st)) ?? 9);
}

function findZblsAlgs(st, slot, opts = {}) {
  const faces = opts.faces || null;
  const maxDepth = Math.min(12, opts.maxDepth ?? 12);
  const budget = opts.nodeBudget ?? NODE_BUDGET;
  const cap = opts.maxAlgs ?? MAX_ALGS;
  const allDepths = opts.allDepths ?? ALL_DEPTHS;
  const moves = [];
  for (let i = 0; i < FACE_TOKENS.length; i++) if (!faces || faces.has(FACE_TOKENS[i][0])) moves.push(i);
  const dists = [0, 1, 2, 3].map(s => S.pairDistTable(s));
  const path = [], out = [];
  let nodes = 0;
  const dfs = (cur, g, limit, previous) => {
    if (out.length >= cap || nodes >= budget) return;
    nodes++;
    if (g + heuristic(cur, dists) > limit) return;
    if (g > 0 && f2lDone(cur) && eoDone(cur)) { out.push(path.join(' ')); return; }
    if (g >= limit) return;
    for (const m of moves) {
      const token = FACE_TOKENS[m], face = token[0];
      if (face === previous) continue;
      const next = C.cloneState(cur);
      C.applyMove(next, FACE_MV[m]);
      path.push(token);
      dfs(next, g + 1, limit, face);
      path.pop();
      if (out.length >= cap || nodes >= budget) return;
    }
  };
  for (let limit = heuristic(st, dists); limit <= maxDepth && (allDepths || !out.length) && nodes < budget; limit++)
    dfs(C.cloneState(st), 0, limit, -1);
  return { algs: out, nodes };
}

const baseOptions = {
  target: 'full', mode: 'zb', objective: 'htm', maxRot: 4, maxHtm: 0,
  preMaxDepth: 12, faces: null, extensions: [], compute: true, humanF2L: true, ergo: true,
};
function canonicalBefore(scramble, color, result, index) {
  const prefix = [scramble, result.inspection, ...result.steps.slice(0, index).map(s => s.alg)].filter(Boolean).join(' ');
  return reframeState(C.applyAlg(C.solvedState(), correctCenterOrientation(prefix)), COLOR_ROT[color]);
}
function probeResult(scramble, color, result) {
  const index = result.steps.findIndex(s => s.stage === 'ZBLS');
  if (index < 0) return { skip: 'no ZBLS step' };
  const before = canonicalBefore(scramble, color, result, index);
  const slot = S.SLOTS.findIndex((_, s) => !(solvedMask(before) & (1 << s)));
  if (slot < 0) return { skip: 'no unsolved slot' };
  const baselineZbls = result.steps[index];
  const t0 = Date.now();
  const found = findZblsAlgs(before, slot, { faces: null, maxDepth: 12, nodeBudget: NODE_BUDGET, maxAlgs: MAX_ALGS, allDepths: ALL_DEPTHS });
  const idaMs = Date.now() - t0;
  const prefixSteps = result.steps.slice(0, index).map(s => ({ ...s }));
  const candidates = [];
  for (const alg of found.algs) {
    const st = C.applyAlg(C.cloneState(before), alg);
    if (!f2lDone(st) || !eoDone(st)) continue;
    const steps = [...prefixSteps.map(s => ({ ...s })), { stage: 'ZBLS', slot: S.SLOTS[slot].name, caseId: 'probe', alg }];
    const fin = S.finishLL({ st, steps }, tables, baseOptions);
    if (fin) candidates.push({ zbls: alg, zblsHtm: S.htmOf(alg.split(/\s+/)), total: fin.htm, mcc: fin.mcc, steps: fin.steps });
  }
  candidates.sort((a, b) => a.total - b.total);
  return {
    baselineZbls: { alg: baselineZbls.alg, htm: S.htmOf(baselineZbls.alg.split(/\s+/)), caseId: baselineZbls.caseId || '' },
    baselineTotal: result.htm,
    ida: { algs: found.algs, nodes: found.nodes, ms: idaMs },
    best: candidates[0] || null,
    delta: candidates[0] ? candidates[0].total - result.htm : null,
  };
}

// 1. Known 22-step case, using the automatic regression result already on disk.
const known = JSON.parse(fs.readFileSync('docs/regression-white-full-22.json', 'utf8'));
const knownCase = {
  id: 'known-white-full-22',
  scramble: "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'",
  color: 'U',
  baseline: known.result,
};
// 2. Ten seeded random scrambles from the offline WCA pool.
const pool = JSON.parse(fs.readFileSync('web/public/wca.json', 'utf8')).scrambles;
let seed = 20261115;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const scrambles = [];
while (scrambles.length < 10) {
  const s = pool[Math.floor(rnd() * pool.length)];
  if (!scrambles.includes(s)) scrambles.push(s);
}

const rows = [];
function runCase(caseId, scramble, color, baseline) {
  const probe = probeResult(scramble, color, baseline);
  rows.push({ caseId, scramble, color, baselineHtm: baseline.htm, baselineZbls: probe.baselineZbls, ida: probe.ida, best: probe.best && {
    zbls: probe.best.zbls, zblsHtm: probe.best.zblsHtm, total: probe.best.total,
    stages: probe.best.steps.map(s => `${s.stage}:${s.alg}`),
  }, delta: probe.delta, skip: probe.skip || null });
  const b = probe.best;
  console.log(`${caseId.padEnd(22)} base ${String(baseline.htm).padStart(3)}  ZBLS ${String(probe.baselineZbls?.htm).padStart(2)}${probe.baselineZbls?.caseId ? '(' + probe.baselineZbls.caseId + ')' : ''}  ` +
    `IDA ${b ? String(b.zblsHtm).padStart(2) : '--'}  total ${b ? String(b.total).padStart(3) : '--'}  delta ${b ? (b.total - baseline.htm >= 0 ? '+' : '') + (b.total - baseline.htm) : '--'}  ` +
    `nodes ${probe.ida.nodes}  ${probe.ida.ms}ms`);
  if (b) console.log(`  IDA: ${b.steps.map(s => `${s.stage}[${s.alg}]`).join(' | ')}`);
}

runCase(knownCase.id, knownCase.scramble, knownCase.color, knownCase.baseline);

for (const [i, scramble] of scrambles.entries()) {
  const t0 = Date.now();
  const opts = { ...searchProfile(3), ...baseOptions, budgetMs: 6000, resultCount: 1, xcross: 0, xcrossMarked: false, effort: 3, directWide: true };
  let reply;
  try { reply = solveTargetAware(scramble, tables, 'U', opts); }
  catch (error) { console.log(`random-${i + 1}`.padEnd(22), 'ERR', error.message); continue; }
  const baseline = reply.results[0];
  if (!baseline) { console.log(`random-${i + 1}`.padEnd(22), 'NO RESULT', Date.now() - t0, 'ms'); continue; }
  runCase(`random-${i + 1}`, scramble, 'U', baseline);
}

fs.writeFileSync(`docs/zbls-ida-probe-2026-11-15${ALL_DEPTHS ? '-all' : ''}.json`, JSON.stringify({
  date: new Date().toISOString(),
  known: 'docs/regression-white-full-22.json',
  randomSeed: 20261115,
  allDepths: ALL_DEPTHS,
  nodeBudget: NODE_BUDGET,
  maxAlgs: MAX_ALGS,
  randomScrambles: scrambles,
  rows,
}, null, 2) + '\n');
console.log(`wrote docs/zbls-ida-probe-2026-11-15${ALL_DEPTHS ? '-all' : ''}.json`);
