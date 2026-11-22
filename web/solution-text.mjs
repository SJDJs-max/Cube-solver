import { presentResult, solutionRows } from './result-view.mjs';
const ordinal = n => `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n] || 'th'}`;
const tidy = alg => String(alg || '').trim().split(/\s+/).filter(Boolean).join(' ');

// Copy the displayed execution unchanged, with portable reconstruction comments.
export function formatSolutionText(scramble, result) {
  result = presentResult(scramble, result);
  const lines = [`scramble: ${tidy(scramble)}`, `${tidy(result.inspection)}  //inspection`.trimStart()];
  let pairs = result.actualRootMask == null ? Math.max(0, result.preSolvePairs || 0)
    : [0, 1, 2, 3].filter(s => result.actualRootMask & (1 << s)).length;
  for (const step of solutionRows(result)) {
    const alg = tidy(step.alg);
    if (!alg) continue;
    let label = step.stage.toLowerCase();
    if (step.source==='keyhole-presolve') {
      if (step.stage==='XCross'||step.stage==='XXCross') {
        label+=' ('+step.technique+')';pairs=step.actualPairs??pairs;
      }
    } else if (step.keyhole) {
      label=step.stage==='F2L'?'keyhole':label+' (keyhole)';
      if (step.opening && !step.partial) pairs=4;
      else if (step.sourceStage==='Keyhole') pairs=Math.min(4,pairs+(step.newPairs||0));
    } else if (step.stage.endsWith('Cross')) {
      pairs = step.actualPairs ?? (result.actualRootMask == null ? (step.stage.match(/^X*/)[0].length) : pairs);
    } else if (step.stage === 'F2L') {
      const end = Math.min(4, pairs + (step.newPairs || 1));
      const names = Array.from({ length: Math.max(1, end - pairs) }, (_, i) => ordinal(Math.min(4, pairs + i + 1)));
      label = `${names.join(' + ')} ${names.length > 1 ? 'pairs' : 'pair'}`;
      pairs = end;
    } else if (step.stage === '转体') label = 'rotation';
    if (!step.keyhole && step.borrowedSlots?.length) label+=' (empty '+step.borrowedSlots.join('+')+')';
    lines.push(`${alg}  //${label}`);
  }
  return lines.join('\n');
}
