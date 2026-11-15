// Time one expert case with the current full-solve pipeline.
// Run: node tools/one-expert-check.mjs
import fs from 'node:fs';
import * as S from '../src/solver.mjs';
const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
const tables = S.prepareTables(raw);
const sc = "F' L U' D2 F2 R' F2 D' U L D B2 D' R' B' U L2 F";
const t0 = Date.now();
const r = S.solveWithColor(sc, tables, 'U', { beam: 8, crossCand: 4, xcross: 1, maxRot: 4, objective: 'htm', resultCount: 1 });
console.log('ms', Date.now() - t0, 'htm', r?.htm, 'mcc', r?.mcc, 'score', r?.score, 'penalty', r?.penalty);
console.log(r?.steps.map(s => `${s.stage}: ${s.alg}`).join('\n'));
