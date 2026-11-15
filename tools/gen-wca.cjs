// Generate WCA-style random-state scrambles using the local cube project's cubejs solver.
// Random state -> two-phase solution -> inverse = scramble (same construction as TNoodle).
const fs = require('fs');
const Cube = require('D:/codex/cube/vendor/cube');
require('D:/codex/cube/vendor/solve');

const N = Number(process.argv[2] || 600);
Cube.initSolver();
const out = [];
for (let i = 0; i < N; i++) {
  const c = Cube.random();
  const sol = c.solve();
  const scr = Cube.inverse(sol).trim();
  if (new Cube().move(scr).asString() !== c.asString()) throw new Error('state mismatch at ' + i);
  out.push(scr);
}
fs.writeFileSync('web/public/wca.json', JSON.stringify({ source: 'cubejs random state', scrambles: out }));
const lens = out.map((s) => s.split(' ').length);
console.log(`generated ${out.length} scrambles, length min ${Math.min(...lens)} max ${Math.max(...lens)} avg ${(lens.reduce((a, b) => a + b, 0) / lens.length).toFixed(1)}`);
console.log('sample:', out[0]);
