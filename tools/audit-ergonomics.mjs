import fs from 'node:fs';
import * as S from '../src/solver.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';
import { verifySolution } from './verify-solution.mjs';

S.setMccFn(a => algSpeed(normalizeAlg(a)));
const tables = S.prepareTables(JSON.parse(fs.readFileSync('web/public/data.json', 'utf8')));
const pool = JSON.parse(fs.readFileSync('web/public/wca-cubing.json', 'utf8')).scrambles;
let tested = 0, awkward = 0, improvable = 0, sliceHeavy = 0;
for (const scramble of pool.slice(0, Number(process.argv[2] || 5))) {
  for (const color of ['U', 'D', 'F', 'B', 'R', 'L']) {
    const result = S.solveWithColor(scramble, tables, color, { beam: 20, crossCand: 4, xcross: 1, maxRot: 4, genPerState: 3, wMcc: 0.5 });
    if (!result) continue;
    verifySolution(scramble, result, 1);
    tested++;
    const score = steps => {
      const alg = steps.map(s => s.alg).join(' '), toks = alg.split(/\s+/).filter(Boolean);
      return 0.5 * S.htmOf(toks) + 0.5 * algSpeed(normalizeAlg(alg)) + S.humanPenalty(steps);
    };
    for (let i = 0; i < result.steps.length; i++) {
      const step = result.steps[i];
      if (!step.stage.endsWith('Cross') && step.stage !== 'F2L' && step.stage !== 'ZBLS') continue;
      const slices = step.alg.split(/\s+/).filter(t => t && 'MES'.includes(t[0])).length;
      if ((step.stage === 'F2L' || step.stage === 'ZBLS') && slices >= 3) {
        sliceHeavy++;
        console.log(`${color} ${step.stage}: ${slices} slice moves: ${step.alg}`);
      }
      const variants = S.ergonomicVariants({ alg: step.alg }, { ergo: true, maxRot: 4, faces: null });
      if (!variants.length) continue;
      awkward++;
      for (const variant of variants) {
        const steps = result.steps.map((s, j) => j === i ? { ...s, alg: variant.alg } : s);
        if (S.rotCount(steps.flatMap(s => s.alg.split(/\s+/))) > 4) continue;
        if (score(steps) < score(result.steps) - 1e-8) {
          improvable++;
          console.log(`${color} ${step.stage}: ${step.alg} -> ${variant.alg}`);
          break;
        }
      }
    }
  }
}
console.log(`solutions ${tested}; FU/BU segments ${awkward}; lower-cost permitted regrip missed ${improvable}; stages with 3+ slice moves ${sliceHeavy}`);
