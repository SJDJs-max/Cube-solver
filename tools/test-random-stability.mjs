import fs from 'node:fs';
import { randomInt } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { centersSolved } from '../src/centers.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';

S.setMccFn(a => algSpeed(normalizeAlg(a)));
const pool = JSON.parse(fs.readFileSync('web/public/wca-cubing.json', 'utf8')).scrambles;
const count = Math.max(1, Math.min(pool.length, Number(process.argv[2]) || 5));
const indexes = new Set();
while (indexes.size < count) indexes.add(randomInt(pool.length));
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
const tables = S.prepareTables(raw);
// Match the default UI: white, effort 3, at most 4 rotations, balanced, top 10.
const opts = { beam: 20, crossCand: 4, maxRot: 4, maxHtm: 0, xcross: 0, compute: true, genPerState: 3, target: 'full', resultCount: 10, wMcc: 0.5, extensions: [] };
const report = { date: new Date().toISOString(), color: 'U', options: opts, tests: [] };
for (const index of indexes) {
  const scramble = pool[index], test = { poolIndex: index, scramble, modes: {} };
  const found = [];
  for (const mode of ['zb', 'cfop']) {
    const start = performance.now();
    try {
      const results = S.solveManyWithColor(scramble, tables, 'U', { ...opts, mode });
      const elapsedMs = Math.round(performance.now() - start);
      let error = '';
      for (const result of results) {
        const physical = [scramble, result.inspection, ...result.steps.map(s => s.alg), C.invertAlg(result.inspection)].filter(Boolean).join(' ');
        if (!C.isSolved(C.applyAlg(C.solvedState(), physical)) || !centersSolved(physical)) { error = '复原校验失败'; break; }
        if (result.steps.some(s => S.rotCount(s.alg.split(/\s+/).filter(Boolean)) > 1)) { error = '阶段转体超限'; break; }
        if (result.rot > opts.maxRot) { error = '总转体超限'; break; }
      }
      const best = results[0];
      test.modes[mode] = { ok: !!best && !error, error: error || (!best ? '没有找到解' : ''), count: results.length, elapsedMs, htm: best?.htm, mcc: best?.mcc, rotations: best?.rot, score: best?.score };
      if (!error) found.push(...results);
    } catch (e) { test.modes[mode] = { ok: false, elapsedMs: Math.round(performance.now() - start), error: e.message }; }
  }
  const auto = S.deduplicateSolutions(scramble, found, 10)[0];
  test.auto = auto ? { mode: auto.mode, htm: auto.htm, mcc: auto.mcc, score: auto.score } : null;
  report.tests.push(test);
  console.log(JSON.stringify(test));
}
fs.writeFileSync('docs/random-stability-report.json', JSON.stringify(report, null, 2));
if (report.tests.some(t => !t.modes.zb.ok || !t.modes.cfop.ok)) process.exitCode = 1;
