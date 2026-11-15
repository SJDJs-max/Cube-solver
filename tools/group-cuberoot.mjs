// Group CubeRoot ZB records by person + basic stats.
import fs from 'node:fs';

const recs = fs.readFileSync('data/cuberoot/zb.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
const dir = 'data/cuberoot/by-solver';
fs.mkdirSync(dir, { recursive: true });

const by = new Map();
for (const r of recs) {
  const name = (r.person || 'unknown').trim();
  if (!by.has(name)) by.set(name, []);
  by.get(name).push(r);
}
const safe = (s) => s.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
const index = [];
for (const [name, list] of [...by.entries()].sort((a, b) => b[1].length - a[1].length)) {
  list.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const stm = list.map((r) => Number(r.stm)).filter((x) => x > 0);
  const file = `${safe(name)}.json`;
  fs.writeFileSync(`${dir}/${file}`, JSON.stringify({ person: name, count: list.length, solves: list }, null, 1));
  index.push({ person: name, count: list.length, bestStm: stm.length ? Math.min(...stm) : null, avgStm: stm.length ? +(stm.reduce((a, b) => a + b, 0) / stm.length).toFixed(1) : null, file });
}
fs.writeFileSync(`${dir}/_index.json`, JSON.stringify(index, null, 1));

const withSolution = recs.filter((r) => r.solution && r.solution.length > 20).length;
const stm = recs.map((r) => Number(r.stm)).filter((x) => x > 0).sort((a, b) => a - b);
const q = (p) => stm[Math.min(stm.length - 1, Math.floor(p * stm.length))];
console.log(`records ${recs.length}, with solution text ${withSolution}, people ${index.length}`);
console.log(`stm: min ${stm[0]} p25 ${q(0.25)} median ${q(0.5)} p75 ${q(0.75)} max ${stm[stm.length - 1]}`);
console.log('top people:');
for (const p of index.slice(0, 12)) console.log(`  ${p.person.padEnd(28)} ${String(p.count).padStart(3)} | best ${p.bestStm} | avg ${p.avgStm}`);
console.log('\nsolution sample:\n' + (recs.find((r) => r.solution)?.solution || '').slice(0, 400));
