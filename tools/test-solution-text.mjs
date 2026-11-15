import assert from 'node:assert/strict';
import { formatSolutionText } from '../web/solution-text.mjs';
const scramble = "D' U2 L D L F' U' F' D2 U R D2 U' B F U L'";
const result = { inspection: "z'", preSolvePairs: 1, steps: [
  { stage: 'XCross', alg: "R' D' r U' D F' D R' u" },
  { stage: 'F2L', alg: "U2 L' U' L" },
  { stage: 'F2L', alg: "R' U' R U D' R U R' D" },
  { stage: 'ZBLS', alg: "U' F' U2 r' F r F" },
  { stage: 'PLL', alg: "U R' U2 R U2 R' F R U R' U' R' F' R2" },
] };
assert.equal(formatSolutionText(scramble, result), `scramble: D' U2 L D L F' U' F' D2 U R D2 U' B F U L'
z'  //inspection
R' D' r U' D F' D R' u  //xcross
U2 L' U' L  //2nd pair
R' U' R U D' R U R' D  //3rd pair
U' F' U2 r' F r F  //zbls
U R' U2 R U2 R' F R U R' U' R' F' R2  //pll`);
const extraPair = { inspection: '', preSolvePairs: 2, steps: [
  {stage:'XXCross', actualPairs:3, alg:'R'}, {stage:'F2L',alg:'U'}, {stage:'AUF',alg:'U2'}] };
assert(formatSolutionText('R',extraPair).includes('U  //4th pair'));
assert(formatSolutionText('R',extraPair).endsWith('U2  //auf'));
console.log('Requested copy format, inspection, stage comments, actual root pair count and AUF passed.');
