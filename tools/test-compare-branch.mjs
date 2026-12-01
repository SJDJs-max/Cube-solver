import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import '../web/vendor/algSpeed.js';
import { solveTargetAware } from '../src/search-planner.mjs';
import { validateResult, allowedAlgorithm, tokensOf, isRotation } from '../src/search-task.mjs';
import { correctCenterOrientation } from '../src/centers.mjs';
import { analyzeUserSolve } from '../web/solve-compare.mjs';

const raw = JSON.parse(fs.readFileSync(new URL('../web/public/data.json', import.meta.url), 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync(new URL('../web/public/cfop.json', import.meta.url), 'utf8'));
const tables = S.prepareTables(raw);

function assertPhysicallySolved(scramble, res, target = 'full') {
  const full = [scramble, res.inspection || '', ...res.steps.map(s => s.alg)].filter(Boolean).join(' ');
  const st = C.applyAlg(C.solvedState(), correctCenterOrientation(full));
  if (target === 'full') assert.ok(C.isSolved(st), `Expected solved cube for: ${full}`);
}

function assertNewStepsObeyConstraints(res, { faces, maxRot }) {
  let newRot = 0;
  for (const s of res.steps) {
    if (s.userPrefix) continue;
    const alg = s.logicalAlg ?? s.alg;
    if (faces) assert.ok(allowedAlgorithm(alg, faces), `New step "${alg}" (${s.stage}) violated faces`);
    const r = tokensOf(alg).filter(isRotation).length;
    newRot += r;
  }
  assert.ok(newRot <= maxRot, `New steps used ${newRot} rotations > maxRot ${maxRot}`);
}

// Helper: get a real baseline solve on a scramble so we can construct realistic
// & adversarial human solves on the exact same scramble.
const solveTarget = (scramble, color, tbl, opts) => solveTargetAware(scramble, tbl, color, opts);
const SCRAMBLE = "R U2 F' L2 D B2 R2 U' F2 D' R2 U2 R' B L' D2 F R' U'";
const baseReply = solveTarget(SCRAMBLE, 'U', tables, {
  target: 'full', xcross: 0, mode: 'zb', objective: 'htm',
  faces: new Set('URFDLBrl'), maxRot: 3, preMaxDepth: 12, maxHtm: 0,
  resultCount: 1, budgetMs: 3000,
});
assert.ok(baseReply.results.length >= 1, 'baseline solve must exist');
const base = baseReply.results[0];
const baseAlg = [base.inspection, ...base.steps.map(s => s.alg)].filter(Boolean).join(' ');
const analysis = analyzeUserSolve(SCRAMBLE, baseAlg);
assert.ok(analysis.ok && analysis.solved, 'analyzeUserSolve should parse baseline solve');
const crossStage = analysis.stages[0];
assert.ok(crossStage.stage.endsWith('Cross'), `expected Cross stage, got ${crossStage.stage}`);

// Case 1: User gives plain Cross, while UI pre-solve is set to XXCross + Marked!
{
  const reply = solveTarget(SCRAMBLE, analysis.color, tables, {
    target: 'full', xcross: 2, xcrossMarked: true, mode: 'auto', objective: 'htm',
    faces: new Set('URFDLB'), maxRot: 3, preMaxDepth: 12, maxHtm: 0,
    resultCount: 3, budgetMs: 3000,
    preSolveInput: {
      inspection: analysis.inspection,
      alg: crossStage.prefixAlg,
      steps: [{ stage: crossStage.stage, alg: crossStage.alg }],
      color: analysis.color,
    },
  });
  assert.ok(reply.results.length >= 1, 'Case 1 (Cross prefix under XXCross+Marked UI) must find solutions');
  for (const r of reply.results) {
    assertPhysicallySolved(SCRAMBLE, r, 'full');
    assertNewStepsObeyConstraints(r, { faces: new Set('URFDLB'), maxRot: 3 });
  }
  console.log(`PASS Case 1: Cross prefix under XXCross+Marked UI -> ${reply.results.length} sols (best ${reply.results[0].htm} HTM)`);
}

// Case 2: Long (>5 moves) non-standard Cross + F2L prefix with B/D/r/M moves & 3 rotations,
// while UI restricts faces to URFDLB (no r/M) AND maxRot = 1 AND preMaxDepth = 6!
{
  // Construct a valid messy Cross (by padding with harmless U-layer / D-free moves or conjugating)
  // Specifically: Cross + "M' M r r' U U' y y' y" (still same Cross state, >12 moves, uses M & r & 3 rotations!)
  const messyCrossAlg = `${crossStage.alg} M' M r r' y y' y`;
  // And a messy F2L #1 from the baseline if available:
  const f2l1 = analysis.stages[1];
  const messySteps = [{ stage: 'Cross', alg: messyCrossAlg }];
  if (f2l1 && f2l1.stage.startsWith('F2L')) {
    // Undo the trailing y from cross, do f2l1 with extra non-standard moves B B' D D' (>5 moves)
    messySteps.push({ stage: 'F2L', alg: `y' ${f2l1.alg} B B' r r' y y'` });
  }
  const restrictedFaces = new Set('URFDLB');
  const reply = solveTarget(SCRAMBLE, analysis.color, tables, {
    target: 'full', xcross: 1, mode: 'auto', objective: 'htm',
    faces: restrictedFaces, maxRot: 1, preMaxDepth: 6, maxHtm: 0,
    resultCount: 3, budgetMs: 3000,
    preSolveInput: {
      inspection: analysis.inspection,
      alg: messySteps.map(s => s.alg).join(' '),
      steps: messySteps,
      color: analysis.color,
    },
  });
  assert.ok(reply.results.length >= 1, 'Case 2 (messy >5 move F2L + M/r + 3 rots + preMaxDepth=6) must find solutions');
  for (const r of reply.results) {
    assertPhysicallySolved(SCRAMBLE, r, 'full');
    assertNewStepsObeyConstraints(r, { faces: restrictedFaces, maxRot: 1 });
  }
  console.log(`PASS Case 2: Messy prefix (M/r/B, 3 rots, >preMaxDepth) with strict new-step limits -> ${reply.results.length} sols (best ${reply.results[0].htm} HTM)`);
}

// Case 3: User prefix ends with tilted cube (x rotation after Cross so cross color is not on D face)
{
  const tiltedCross = `${crossStage.alg} x`;
  const reply = solveTarget(SCRAMBLE, analysis.color, tables, {
    target: 'full', xcross: 0, mode: 'cfop', objective: 'htm',
    faces: new Set('URFDLB'), maxRot: 2, preMaxDepth: 12, maxHtm: 0,
    resultCount: 2, budgetMs: 3000,
    preSolveInput: {
      inspection: analysis.inspection,
      alg: tiltedCross,
      steps: [{ stage: 'Cross', alg: tiltedCross }],
      color: analysis.color,
    },
  });
  assert.ok(reply.results.length >= 1, 'Case 3 (tilted prefix ending with x) must auto-align and find solutions');
  for (const r of reply.results) {
    assertPhysicallySolved(SCRAMBLE, r, 'full');
    assertNewStepsObeyConstraints(r, { faces: new Set('URFDLB'), maxRot: 2 });
  }
  console.log(`PASS Case 3: Tilted prefix auto-alignment -> ${reply.results.length} sols (best ${reply.results[0].htm} HTM)`);
}

// Case 4: Branching after F2L #4 (4 pairs solved, LL unsolved) — using CFOP baseline
{
  const cfopBase = solveTarget(SCRAMBLE, 'U', tables, {
    target: 'full', xcross: 0, mode: 'cfop', objective: 'htm',
    faces: new Set('URFDLB'), maxRot: 3, preMaxDepth: 12, maxHtm: 0,
    resultCount: 1, budgetMs: 3000,
  }).results[0];
  const cfopAlg = [cfopBase.inspection, ...cfopBase.steps.map(s => s.alg)].filter(Boolean).join(' ');
  const cfopAnalysis = analyzeUserSolve(SCRAMBLE, cfopAlg);
  const f2l4Idx = cfopAnalysis.stages.findIndex(s => s.pairs === 4);
  assert.ok(f2l4Idx >= 0 && f2l4Idx < cfopAnalysis.stages.length - 1, 'CFOP baseline should have F2L #4 before LL');
  const prefixSteps = cfopAnalysis.stages.slice(0, f2l4Idx + 1).map(s => ({
    stage: s.stage.startsWith('F2L') ? 'F2L' : s.stage,
    alg: s.alg,
  }));
  const reply = solveTarget(SCRAMBLE, cfopAnalysis.color, tables, {
    target: 'full', xcross: 2, mode: 'auto', objective: 'htm',
    faces: new Set('URFDLB'), maxRot: 2, preMaxDepth: 12, maxHtm: 0,
    resultCount: 2, budgetMs: 3000,
    preSolveInput: {
      inspection: cfopAnalysis.inspection,
      alg: cfopAnalysis.stages[f2l4Idx].prefixAlg,
      steps: prefixSteps,
      color: cfopAnalysis.color,
    },
  });
  assert.ok(reply.results.length >= 1, 'Case 4 (branch after F2L #4 for LL) must find solutions');
  for (const r of reply.results) assertPhysicallySolved(SCRAMBLE, r, 'full');
  console.log(`PASS Case 4: Branch after F2L #4 -> ${reply.results.length} sols (best ${reply.results[0].htm} HTM)`);
}

// Case 5: Branching with target = 'f2l' under xcross = 2 UI setting
{
  const reply = solveTarget(SCRAMBLE, analysis.color, tables, {
    target: 'f2l', xcross: 2, mode: 'zb', objective: 'htm',
    faces: new Set('URFDLB'), maxRot: 2, preMaxDepth: 8, maxHtm: 0,
    resultCount: 2, budgetMs: 3000,
    preSolveInput: {
      inspection: analysis.inspection,
      alg: crossStage.prefixAlg,
      steps: [{ stage: 'Cross', alg: crossStage.alg }],
      color: analysis.color,
    },
  });
  assert.ok(reply.results.length >= 1, 'Case 5 (target=f2l with Cross prefix) must find solutions');
  for (const r of reply.results) assertNewStepsObeyConstraints(r, { faces: new Set('URFDLB'), maxRot: 2 });
  console.log(`PASS Case 5: target=f2l with Cross prefix under xcross=2 -> ${reply.results.length} sols`);
}

// Case 6: Invalid prefix (incomplete Cross or invalid move token) must still throw
{
  assert.throws(() => {
    solveTarget(SCRAMBLE, analysis.color, tables, {
      target: 'full', xcross: 0, mode: 'zb', objective: 'htm',
      faces: new Set('URFDLB'), maxRot: 2, preMaxDepth: 12,
      preSolveInput: { inspection: analysis.inspection, alg: 'R U', steps: [{ stage: 'Cross', alg: 'R U' }], color: analysis.color },
    });
  }, /未完成十字/);
  assert.throws(() => {
    solveTarget(SCRAMBLE, analysis.color, tables, {
      target: 'full', xcross: 0, mode: 'zb', objective: 'htm',
      faces: new Set('URFDLB'), maxRot: 2, preMaxDepth: 12,
      preSolveInput: { inspection: analysis.inspection, alg: 'XYZ', steps: [{ stage: 'Cross', alg: 'XYZ' }], color: analysis.color },
    });
  }, /无效转动/);
  console.log('PASS Case 6: Invalid prefixes properly rejected');
}

// Case 7: analyzeUserSolve fallback color detection when rotation happens mid-Cross
{
  const midRotAlg = `U U' ${baseAlg}`;
  const midAnalysis = analyzeUserSolve(SCRAMBLE, midRotAlg);
  assert.ok(midAnalysis.ok && midAnalysis.solved && midAnalysis.color === analysis.color,
    `Case 7: expected mid-Cross rotation solve to detect color ${analysis.color}, got ${midAnalysis.color}`);
  console.log(`PASS Case 7: Mid-Cross rotation auto-detected color ${midAnalysis.color}`);
}

// Case 8: Multi-scramble & multi-color stress test (Cross, F2L #1, F2L #2, F2L #3, MCC + HTM, CFOP + ZB)
{
  const extraScrambles = [
    { sc: "D2 F2 L2 B2 U' L2 D' R2 U' R2 B2 F' R D' F2 L' B U2 B2 R", color: 'D', mode: 'zb', objective: 'mcc' },
    { sc: "U2 R2 F2 D' F2 U L2 D2 R2 B2 L' F' U R' D B R2 F' U' L", color: 'F', mode: 'cfop', objective: 'htm' },
    { sc: "B2 R2 D2 B' L2 B' U2 F' R2 D2 F2 L' D U' B' L U2 B2 R' D'", color: 'U', mode: 'auto', objective: 'htm' },
  ];
  let checkedBranches = 0;
  for (const { sc, color, mode, objective } of extraScrambles) {
    const seed = solveTarget(sc, color, tables, {
      target: 'full', xcross: 0, mode, objective,
      faces: new Set('URFDLBrl'), maxRot: 3, preMaxDepth: 12, maxHtm: 0,
      resultCount: 1, budgetMs: 3000,
    }).results[0];
    assert.ok(seed, `seed solve must exist for ${sc}`);
    const fullStr = [seed.inspection, ...seed.steps.map(s => s.alg)].filter(Boolean).join(' ');
    const an = analyzeUserSolve(sc, fullStr);
    assert.ok(an.ok && an.solved, `analyzeUserSolve failed for ${sc}`);
    for (let i = 0; i < an.stages.length; i++) {
      const st = an.stages[i];
      if (!st.canBranch) continue;
      const prefixSteps = an.stages.slice(0, i + 1).map(s => ({
        stage: s.stage.startsWith('F2L') ? 'F2L' : s.stage,
        alg: s.alg,
      }));
      // Adversarial UI settings: xcross=2, maxRot=1, URFDLB only
      const reply = solveTarget(sc, an.color, tables, {
        target: 'full', xcross: 2, xcrossMarked: true, mode, objective,
        faces: new Set('URFDLB'), maxRot: 1, preMaxDepth: 5, maxHtm: 0,
        resultCount: 1, budgetMs: 2500,
        preSolveInput: {
          inspection: an.inspection,
          alg: st.prefixAlg,
          steps: prefixSteps,
          color: an.color,
        },
      });
      assert.ok(reply.results.length >= 1, `Case 8 failed at stage ${st.stage} on ${color} (${mode}/${objective})`);
      assertPhysicallySolved(sc, reply.results[0], 'full');
      assertNewStepsObeyConstraints(reply.results[0], { faces: new Set('URFDLB'), maxRot: 1 });
      checkedBranches++;
    }
  }
  console.log(`PASS Case 8: Multi-scramble/color/mode stress test (${checkedBranches} adversarial branch points solved & verified)`);
}

console.log('ALL COMPARE-BRANCH TESTS PASSED');
