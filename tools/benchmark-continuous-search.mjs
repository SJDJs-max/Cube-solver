import fs from 'node:fs';
import assert from 'node:assert/strict';
import * as S from '../src/solver.mjs';
import { createContinuousSearch } from '../src/continuous-search.mjs';
import { searchProfile } from '../src/search-profiles.mjs';
import { validateResult } from '../src/search-task.mjs';
import '../web/vendor/algSpeed.js';
S.setMccFn(alg => globalThis.algSpeed(alg));
const target = process.argv[2] || 'full', seconds = Number(process.argv[3] || 30);
const c = JSON.parse(fs.readFileSync('data/solver-regression-cases.json', 'utf8')).cases.find(c => c.id === (target === 'full' ? 'white-full-22' : 'white-f2l-14'));
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
const tables = S.prepareTables(raw), opts = { ...searchProfile(5), ...c.options, target, resultCount: 10, faces: null, reuseResults: false, seedResults: [] };
const started = performance.now(), session = createContinuousSearch(c.scramble, tables, c.color, opts), checkpoints = [];
let snapshot, peakRss = process.memoryUsage().rss, next = 0;
do {
  snapshot = session.step(30); peakRss = Math.max(peakRss, process.memoryUsage().rss);
  if (performance.now() >= next || snapshot.finished) {
    const sample = { wallMs: Math.round(performance.now() - started), rssMiB: Math.round(process.memoryUsage().rss / 1048576), diagnostics: snapshot.diagnostics,
      htm: snapshot.results[0]?.htm, mcc: snapshot.results[0]?.mcc };
    checkpoints.push(sample); console.log(JSON.stringify(sample)); next = performance.now() + 5000;
  }
} while (!snapshot.finished && performance.now() - started < seconds * 1000);
for (const r of snapshot.results.flatMap(r => [r, ...(r.equivalents || [])])) assert(validateResult(c.scramble, r, { ...opts, humanF2L: true }));
assert(snapshot.diagnostics.nodes > 0 && snapshot.diagnostics.distinctRoots > 0);
assert(checkpoints.length < 2 || checkpoints.at(-1).diagnostics.nodes > checkpoints[0].diagnostics.nodes || checkpoints.at(-1).diagnostics.macroCandidates > checkpoints[0].diagnostics.macroCandidates);
fs.writeFileSync(`docs/continuous-${target}-strength5.json`, JSON.stringify({ date: new Date().toISOString(), scramble: c.scramble, opts, checkpoints, peakRssMiB: Math.round(peakRss / 1048576), results: snapshot.results, diagnostics: snapshot.diagnostics }, null, 2) + '\n');
