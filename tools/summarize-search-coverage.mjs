import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const read = name => JSON.parse(fs.readFileSync(`docs/search-coverage-${name}.json`, 'utf8'));
const before = read('before'), after = read('after'), holdout = read('holdout');
assert.equal(before.rows.length, 60); assert.equal(after.rows.length, 60); assert.equal(holdout.rows.length, 12);
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sourceHashes = Object.fromEntries(['solver.mjs', 'search-planner.mjs', 'search-task.mjs', 'orientation.mjs'].map(name => [name, {
  before: hash('../cube-backups/cube-backup-20261104-search-coverage/src/' + name), after: hash('src/' + name),
}]));
const dataHashes = Object.fromEntries(['data.json', 'cfop.json', 'wca-cubing.json'].map(name => [name, hash('web/public/' + name)]));
const sum = rows => ({ solved: rows.filter(r => r.htm !== null).length, total: rows.length,
  validatedResults: rows.reduce((n, r) => n + r.returned, 0), rejectedResults: rows.reduce((n, r) => n + r.rejectedResults, 0),
  meanHtm: +(rows.reduce((n, r) => n + r.htm, 0) / rows.length).toFixed(2),
  meanMacroNodes: +(rows.reduce((n, r) => n + r.macroNodes, 0) / rows.length).toFixed(1),
  meanLlEvaluations: +(rows.reduce((n, r) => n + r.llEvaluations, 0) / rows.length).toFixed(1),
  meanMs: Math.round(rows.reduce((n, r) => n + r.ms, 0) / rows.length) });
const summaries = {};
for (const target of ['f2l', 'full']) {
  const rows = after.rows.filter(r => r.target === target), old = before.rows.filter(r => r.target === target);
  const pairs = rows.map(r => { const previous = old.find(b => b.index === r.index); return { index: r.index, before: previous.htm, after: r.htm, oldMcc: previous.mcc, newMcc: r.mcc }; });
  summaries[target] = { before: sum(old), after: sum(rows), improved: pairs.filter(r => r.after < r.before).length,
    equal: pairs.filter(r => r.after === r.before).length, regressed: pairs.filter(r => r.after > r.before),
    equalHtmMccImproved: pairs.filter(r => r.after === r.before && r.newMcc < r.oldMcc).length,
    equalHtmMccRegressed: pairs.filter(r => r.after === r.before && r.newMcc > r.oldMcc),
    holdout: sum(holdout.rows.filter(r => r.target === target)) };
}
const timedFile = 'docs/search-coverage-timed.json';
const timedRows = fs.existsSync(timedFile) ? JSON.parse(fs.readFileSync(timedFile, 'utf8')).rows : [];
const timed = timedRows.length === 6 ? { count: 6,
  beforeMeanHtm: +(timedRows.reduce((n, r) => n + r.before.htm, 0) / 6).toFixed(2),
  afterMeanHtm: +(timedRows.reduce((n, r) => n + r.after.htm, 0) / 6).toFixed(2),
  improved: timedRows.filter(r => r.after.htm < r.before.htm).length,
  equal: timedRows.filter(r => r.after.htm === r.before.htm).length,
  regressed: timedRows.filter(r => r.after.htm > r.before.htm).map(r => ({ index: r.index, before: r.before.htm, after: r.after.htm })),
} : null;
const report = { date: '2026-11-04', note: 'Same budget ceilings, not equal actual CPU work. Concurrent checks make elapsed times observational. Holdout indexes 60-65 were evaluated after the production changes were frozen.', sourceHashes, dataHashes, summaries, timed };
fs.writeFileSync('docs/search-coverage-summary.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(summaries, null, 2));
