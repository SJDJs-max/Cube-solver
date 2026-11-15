// Group the scraped reco.nz ZB records by solver.
import fs from 'node:fs';

const recs = fs.readFileSync('data/reconz/zb.jsonl', 'utf8').trim().split('\n').map(JSON.parse);

const by = new Map();
for (const r of recs) {
  const name = (r.solver || 'unknown').trim();
  if (!by.has(name)) by.set(name, []);
  by.get(name).push(r);
}

const dir = 'data/reconz/by-solver';
fs.mkdirSync(dir, { recursive: true });

const safe = (s) => s.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
const index = [];
for (const [name, list] of [...by.entries()].sort((a, b) => b[1].length - a[1].length)) {
  list.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const moves = list.map((r) => Number(r.movecount)).filter((x) => x > 0);
  const stm = moves.reduce((a, b) => a + b, 0) / (moves.length || 1);
  const file = `${safe(name)}.json`;
  fs.writeFileSync(`${dir}/${file}`, JSON.stringify({
    solver: name,
    count: list.length,
    bestMoves: moves.length ? Math.min(...moves) : null,
    avgMoves: moves.length ? +stm.toFixed(1) : null,
    firstDate: list[0]?.date || null,
    lastDate: list[list.length - 1]?.date || null,
    solves: list,
  }, null, 1));
  index.push({
    solver: name, count: list.length,
    bestMoves: moves.length ? Math.min(...moves) : null,
    avgMoves: moves.length ? +stm.toFixed(1) : null,
    bestResult: Math.min(...list.map((r) => Number(r.result)).filter((x) => x > 0)),
    firstDate: list[0]?.date || null,
    lastDate: list[list.length - 1]?.date || null,
    file,
  });
}
fs.writeFileSync(`${dir}/_index.json`, JSON.stringify(index, null, 1));

console.log(`solvers: ${index.length}, records: ${recs.length}`);
console.log('top 15 by record count:');
for (const s of index.slice(0, 15)) {
  console.log(`  ${s.solver.padEnd(22)} ${String(s.count).padStart(3)} solves | best ${String(s.bestMoves).padStart(2)} moves | avg ${s.avgMoves} | best time ${s.bestResult}`);
}
const single = index.filter((s) => s.count === 1).length;
console.log(`solvers with only one reconstruction: ${single}`);
