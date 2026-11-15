// Ingest the local ZBLS-FR set (302 cases) and score every alg with MCC + HTM.
import fs from 'node:fs';
import { algSpeed, normalizeAlg, htm } from './mcc.mjs';

const SRC = 'D:/Cube/program/3x3-ZBLS-Trainer/algs_info.json';
const raw = JSON.parse(fs.readFileSync(SRC, 'utf8'));

const cases = [];
for (const [id, c] of Object.entries(raw)) {
  const algs = [...new Set([c.s, ...(c.a || [])].filter(Boolean))].map((a) => {
    const alg = normalizeAlg(a);
    let mcc;
    try { mcc = algSpeed(alg); } catch { mcc = NaN; }
    return { alg, htm: htm(alg), mcc: Number.isFinite(mcc) ? +mcc.toFixed(2) : null };
  }).filter((x) => x.mcc !== null);
  algs.sort((a, b) => a.mcc - b.mcc);
  cases.push({ id, name: c.name, group: c.group, algs });
}

const all = cases.flatMap((c) => c.algs);
const best = cases.map((c) => ({ name: c.name, group: c.group, ...c.algs[0] }));

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[(s.length / 2) | 0]; };

console.log('ZBLS-FR cases:', cases.length, 'algs:', all.length);
console.log('avg algs/case:', (all.length / cases.length).toFixed(2));
console.log('ALL algs   : avg HTM', mean(all.map((a) => a.htm)).toFixed(2), '| avg MCC', mean(all.map((a) => a.mcc)).toFixed(2));
console.log('BEST per case: avg HTM', mean(best.map((a) => a.htm)).toFixed(2), '| avg MCC', mean(best.map((a) => a.mcc)).toFixed(2));
console.log('BEST MCC: median', med(best.map((a) => a.mcc)).toFixed(2), 'min', Math.min(...best.map((a) => a.mcc)).toFixed(2), 'max', Math.max(...best.map((a) => a.mcc)).toFixed(2));

const byHtm = [...best].sort((a, b) => a.htm - b.htm);
console.log('easiest-by-HTM cases:', byHtm.slice(0, 5).map((c) => `${c.name}:${c.htm}`).join(' '));
const hard = [...best].sort((a, b) => b.mcc - a.mcc).slice(0, 5);
console.log('hardest-by-MCC cases:', hard.map((c) => `${c.name}:${c.mcc}`).join(' '));

fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/zbls-fr.json', JSON.stringify({ source: SRC, cases }, null, 0));
console.log('wrote data/zbls-fr.json');

