// Permanent unseen blind holdout benchmark (36 scrambles: 24 HTM + 12 MCC).
// Strictly disjoint from all regression, retention and 0.3.x audit indices.
// Usage:
//   node tools/bench-blind-holdout.mjs [--quick] [--budget=2000] [--save=docs/blind-baseline.json]
//   node tools/bench-blind-holdout.mjs --compare before.json after.json
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as S from '../src/solver.mjs';
import { solveTargetAware } from '../src/search-planner.mjs';
import { searchProfile } from '../src/search-profiles.mjs';
import { validateResult } from '../src/search-task.mjs';
import '../web/vendor/algSpeed.js';

const HTM_INDICES = [0, 1, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20, 22, 24, 26, 27, 28, 29];
const MCC_INDICES = [31, 32, 33, 34, 35, 36, 38, 39, 40, 41, 42, 43];
const COLORS = ['U', 'D', 'R', 'F', 'L', 'B'];

function buildSuite(quick, budgetMs) {
  const pool = JSON.parse(fs.readFileSync(new URL('../web/public/wca-cubing.json', import.meta.url))).scrambles;
  const htmList = (quick ? HTM_INDICES.slice(0, 8) : HTM_INDICES).map((index, i) => {
    const mode = i % 2 === 0 ? 'zb' : 'cfop';
    return {
      id: `htm-${index}`,
      index,
      scramble: pool[index],
      color: COLORS[i % COLORS.length],
      objective: 'htm',
      mode,
      xcross: i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 2,
      extensions: mode === 'cfop' ? ['vls'] : [],
      faces: i % 4 === 3 ? null : [...'URFDLBr'],
      budgetMs,
    };
  });
  const mccList = (quick ? MCC_INDICES.slice(0, 4) : MCC_INDICES).map((index, i) => {
    const mode = i % 2 === 0 ? 'zb' : 'cfop';
    return {
      id: `mcc-${index}`,
      index,
      scramble: pool[index],
      color: COLORS[i % COLORS.length],
      objective: 'mcc',
      mode,
      xcross: i % 2 === 0 ? 1 : 2,
      extensions: mode === 'cfop' ? ['vls'] : [],
      faces: [...'URFDLBr'],
      budgetMs,
    };
  });
  return [...htmList, ...mccList];
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function summarize(rows) {
  const byObj = obj => {
    const list = rows.filter(r => r.objective === obj);
    const htms = list.map(r => r.bestHtm);
    const mccs = list.map(r => r.bestMcc);
    const ms = list.map(r => r.wallMs);
    return {
      count: list.length,
      avgHtm: list.length ? +(htms.reduce((a, b) => a + b, 0) / list.length).toFixed(2) : 0,
      p50Htm: percentile(htms, 50),
      p90Htm: percentile(htms, 90),
      avgMcc: list.length ? +(mccs.reduce((a, b) => a + b, 0) / list.length).toFixed(2) : 0,
      p50Mcc: percentile(mccs, 50),
      p90Mcc: percentile(mccs, 90),
      avgWallMs: list.length ? Math.round(ms.reduce((a, b) => a + b, 0) / list.length) : 0,
      keyholeHits: list.filter(r => r.keyholeFull).length,
      keyholeTop10: list.filter(r => r.keyholeTop10).length,
    };
  };
  return {
    totalCases: rows.length,
    verifiedExecutions: rows.reduce((n, r) => n + r.verifiedExecutions, 0),
    htm: byObj('htm'),
    mcc: byObj('mcc'),
  };
}

function compareReports(beforeFile, afterFile) {
  const before = JSON.parse(fs.readFileSync(beforeFile, 'utf8'));
  const after = JSON.parse(fs.readFileSync(afterFile, 'utf8'));
  const afterById = new Map(after.cases.map(c => [c.id, c]));
  const stats = { htm: { better: 0, tied: 0, worse: 0, delta: 0 }, mcc: { better: 0, tied: 0, worse: 0, delta: 0 } };
  const regressions = [];
  for (const b of before.cases) {
    const a = afterById.get(b.id);
    if (!a) continue;
    if (b.objective === 'htm') {
      const diff = a.bestHtm - b.bestHtm;
      stats.htm.delta += diff;
      if (diff < 0 || (diff === 0 && a.bestMcc < b.bestMcc)) stats.htm.better++;
      else if (diff > 0) { stats.htm.worse++; regressions.push(`${b.id}: ${b.bestHtm} -> ${a.bestHtm} HTM`); }
      else stats.htm.tied++;
    } else {
      const diff = +(a.bestMcc - b.bestMcc).toFixed(2);
      stats.mcc.delta = +(stats.mcc.delta + diff).toFixed(2);
      if (diff < -0.01) stats.mcc.better++;
      else if (diff > 0.01) { stats.mcc.worse++; regressions.push(`${b.id}: ${b.bestMcc} -> ${a.bestMcc} MCC`); }
      else stats.mcc.tied++;
    }
  }
  console.log(JSON.stringify({ before: before.summary, after: after.summary, paired: stats, regressions }, null, 2));
}

const args = process.argv.slice(2);
const cmpIdx = args.indexOf('--compare');
if (cmpIdx >= 0) {
  compareReports(args[cmpIdx + 1], args[cmpIdx + 2]);
  process.exit(0);
}

const quick = args.includes('--quick');
const budgetArg = args.find(a => a.startsWith('--budget='));
const budgetMs = budgetArg ? Number(budgetArg.split('=')[1]) : 2000;
const saveArg = args.find(a => a.startsWith('--save='));
const savePath = saveArg ? saveArg.split('=')[1] : null;

S.setMccFn(globalThis.algSpeed);
const raw = JSON.parse(fs.readFileSync(new URL('../web/public/data.json', import.meta.url)));
raw.cfop = JSON.parse(fs.readFileSync(new URL('../web/public/cfop.json', import.meta.url)));
const tables = S.prepareTables(raw);
const suite = buildSuite(quick, budgetMs);
const rows = [];

for (const item of suite) {
  const opts = {
    ...searchProfile(2),
    budgetMs: item.budgetMs,
    color: item.color,
    target: 'full',
    xcross: item.xcross,
    mode: item.mode,
    objective: item.objective,
    maxRot: 4,
    preMaxDepth: 12,
    maxHtm: 0,
    faces: item.faces ? new Set(item.faces) : null,
    extensions: item.extensions,
    compute: true,
    resultCount: 10,
    reuseResults: false,
    seedResults: [],
  };
  const t0 = performance.now();
  const reply = solveTargetAware(item.scramble, tables, item.color, opts);
  const wallMs = Math.round(performance.now() - t0);
  const all = [...reply.results, ...reply.archive].flatMap(r => [r, ...(r.equivalents || [])]);
  let verifiedExecutions = 0;
  for (const r of all) {
    assert(validateResult(item.scramble, r, { ...opts, humanF2L: true }), `Physical validation failed on ${item.id}`);
    verifiedExecutions++;
  }
  const best = reply.results[0];
  assert(best, `No solution found on ${item.id}`);
  const keyholeFull = all.some(r => r.steps[0]?.source === 'keyhole-presolve');
  const keyholeTop10 = reply.results.some(r => r.steps[0]?.source === 'keyhole-presolve');
  rows.push({
    id: item.id,
    index: item.index,
    color: item.color,
    objective: item.objective,
    mode: item.mode,
    xcross: item.xcross,
    bestHtm: best.htm,
    bestMcc: best.mcc,
    wallMs,
    searchMs: reply.diagnostics.ms,
    llEvaluations: reply.diagnostics.llEvaluations,
    keyholeFull,
    keyholeTop10,
    verifiedExecutions,
  });
}

const report = {
  schemaVersion: 1,
  date: new Date().toISOString(),
  quick,
  budgetMs,
  summary: summarize(rows),
  cases: rows,
};

if (savePath) {
  fs.writeFileSync(savePath, JSON.stringify(report, null, 2) + '\n', 'utf8');
}
console.log(JSON.stringify(report.summary, null, 2));
