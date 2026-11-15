import fs from 'node:fs';
import * as S from '../src/solver.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';
S.setMccFn(a => algSpeed(normalizeAlg(a)));
const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const scramble = process.argv.slice(2).join(' ') || "F' L U' D2 F2 R' F2 D' U L D B2 D' R' B' U L2 F";
const solution = S.solveWithColor(scramble, tables, 'U', { xcross: 1, maxRot: 4, beam: 20, genPerState: 3 });
console.log(JSON.stringify(solution, null, 2));
