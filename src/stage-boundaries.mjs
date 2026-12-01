// Keep the physically verified checkpoints alongside an executable reduction.
// A checkpoint can fall inside a combined turn, or disappear entirely.
const power = t => t.endsWith('2') ? 2 : t.endsWith("'") ? 3 : 1;
const axis = Object.fromEntries(['RLrlM','UDudE','FBfbS'].flatMap((group,i)=>[...group].map(f=>[f,i])));
export const EMPTY_SIG = 3 << 17; // empty boundary (0 cancellation)
export const ROT_SIG = (3 << 17) | 1; // rotation at boundary (may cancel/commute with adjacent turn)

// Direct ASCII lookup tables for zero-allocation boundary signature scanning.
const AXIS_BY_CODE = new Int8Array(128).fill(-1);
const BIT_BY_CODE = new Uint16Array(128);
{
  const groups = ['RLrlM', 'UDudE', 'FBfbS'];
  let bitIdx = 0;
  for (let g = 0; g < 3; g++) {
    for (const ch of groups[g]) {
      const code = ch.charCodeAt(0);
      AXIS_BY_CODE[code] = g;
      BIT_BY_CODE[code] = 1 << bitIdx++;
    }
  }
}

function packSig(ax, bits, count, singlePow) {
  if (ax === 3 || !bits) return EMPTY_SIG;
  const sp = count === 1 ? singlePow : 0;
  return (ax << 17) | (sp << 15) | bits;
}

// Zero-allocation O(leading same-axis run) boundary signature.
// Encodes (axis: 2b, singleMovePower: 2b, faceBitmask: 15b) into a single SMI integer.
export function boundarySigFirst(alg) {
  if (!alg) return EMPTY_SIG;
  if (typeof alg !== 'string') {
    let ax = 3, bits = 0, count = 0, singlePow = 0;
    for (let i = 0; i < alg.length; i++) {
      const w = alg[i];
      if (!w) continue;
      const code = w.charCodeAt(0);
      const a = code < 128 ? AXIS_BY_CODE[code] : -1;
      if (a < 0) return ax === 3 ? ROT_SIG : packSig(ax, bits, count, singlePow);
      if (ax === 3) ax = a;
      else if (a !== ax) break;
      const b = BIT_BY_CODE[code];
      if (!(bits & b)) {
        bits |= b; count++;
        const last = w.charCodeAt(w.length - 1);
        singlePow = last === 50 ? 2 : last === 39 ? 3 : 1;
      } else { count = 2; singlePow = 0; }
    }
    return packSig(ax, bits, count, singlePow);
  }
  const len = alg.length;
  let i = 0, ax = 3, bits = 0, count = 0, singlePow = 0;
  while (i < len) {
    while (i < len && alg.charCodeAt(i) <= 32) i++;
    if (i >= len) break;
    const start = i;
    while (i < len && alg.charCodeAt(i) > 32) i++;
    const code = alg.charCodeAt(start);
    const a = code < 128 ? AXIS_BY_CODE[code] : -1;
    if (a < 0) return ax === 3 ? ROT_SIG : packSig(ax, bits, count, singlePow);
    if (ax === 3) ax = a;
    else if (a !== ax) break;
    const b = BIT_BY_CODE[code];
    if (!(bits & b)) {
      bits |= b; count++;
      const last = alg.charCodeAt(i - 1);
      singlePow = last === 50 ? 2 : last === 39 ? 3 : 1;
    } else { count = 2; singlePow = 0; }
  }
  return packSig(ax, bits, count, singlePow);
}

export function boundarySigLast(alg) {
  if (!alg) return EMPTY_SIG;
  if (typeof alg !== 'string') {
    let ax = 3, bits = 0, count = 0, singlePow = 0;
    for (let i = alg.length - 1; i >= 0; i--) {
      const w = alg[i];
      if (!w) continue;
      const code = w.charCodeAt(0);
      const a = code < 128 ? AXIS_BY_CODE[code] : -1;
      if (a < 0) return ax === 3 ? ROT_SIG : packSig(ax, bits, count, singlePow);
      if (ax === 3) ax = a;
      else if (a !== ax) break;
      const b = BIT_BY_CODE[code];
      if (!(bits & b)) {
        bits |= b; count++;
        const last = w.charCodeAt(w.length - 1);
        singlePow = last === 50 ? 2 : last === 39 ? 3 : 1;
      } else { count = 2; singlePow = 0; }
    }
    return packSig(ax, bits, count, singlePow);
  }
  let i = alg.length - 1, ax = 3, bits = 0, count = 0, singlePow = 0;
  while (i >= 0) {
    while (i >= 0 && alg.charCodeAt(i) <= 32) i--;
    if (i < 0) break;
    const end = i;
    while (i >= 0 && alg.charCodeAt(i) > 32) i--;
    const code = alg.charCodeAt(i + 1);
    const a = code < 128 ? AXIS_BY_CODE[code] : -1;
    if (a < 0) return ax === 3 ? ROT_SIG : packSig(ax, bits, count, singlePow);
    if (ax === 3) ax = a;
    else if (a !== ax) break;
    const b = BIT_BY_CODE[code];
    if (!(bits & b)) {
      bits |= b; count++;
      const last = alg.charCodeAt(end);
      singlePow = last === 50 ? 2 : last === 39 ? 3 : 1;
    } else { count = 2; singlePow = 0; }
  }
  return packSig(ax, bits, count, singlePow);
}

// O(1) admissible upper bound on HTM moves saved when joining left + right at one boundary.
// Guaranteed >= actual direct boundary cancellation (0, 1, 2, or 2*overlap for multi-slice runs).
export function maxBoundarySave(leftLastSig, rightFirstSig) {
  if (leftLastSig === ROT_SIG || rightFirstSig === ROT_SIG) return 2;
  const la = leftLastSig >>> 17, ra = rightFirstSig >>> 17;
  if (la === 3 || la !== ra) return 0;
  let overlap = (leftLastSig & 0x7fff) & (rightFirstSig & 0x7fff);
  if (!overlap) return 0;
  const lp = (leftLastSig >>> 15) & 3, rp = (rightFirstSig >>> 15) & 3;
  if (lp && rp) return (lp + rp) % 4 === 0 ? 2 : 1;
  let n = 0;
  while (overlap) { overlap &= overlap - 1; n += 2; }
  return n;
}
export function mayJoin(left,right) {
  if (!left || !right) return false;
  const a=left[left.lastIndexOf(' ')+1], b=right[0];
  return axis[a] !== undefined && axis[a]===axis[b];
}
export function hasJoinableBoundary(steps) {
  let previous='';
  for (const {alg} of steps) {
    if (!alg) continue;
    if (mayJoin(previous,alg)) return true;
    previous=alg;
  }
  return false;
}
export const logicalSteps = steps => steps.map(s => {
  const { logicalAlg, boundary, ...rest } = s;
  return logicalAlg === undefined ? rest : { ...rest, alg: logicalAlg };
});

// When requested by the display, report the source index of each surviving
// move. A surviving turn may be in an earlier row than the boundary it joins.
export function joinStageTurns(steps, onToken, onCancel) {
  if (steps.length < 2 || steps.some(s => s.logicalAlg !== undefined)) return null;
  if (!hasJoinableBoundary(steps)) return null;
  const words = steps.map(s => s.alg.trim().split(/\s+/).filter(Boolean));
  const stack = [], edits = words.map(() => []);
  for (let i = 0; i < words.length; i++) for (let index=0; index<words[i].length; index++) {
    const word=words[i][index];
    let match=stack.length-1;
    const plane=axis[word[0]];
    while(match>=0 && plane!==undefined && axis[stack[match].word[0]]===plane && stack[match].word[0]!==word[0])match--;
    const last = stack[match];
    if (!last || last.stage === i || last.word[0] !== word[0] || plane===undefined) {
      stack.push(onToken || onCancel ? {word,stage:i,index,joined:false} : {word,stage:i});
      continue;
    }
    const n = (power(last.word) + power(word)) % 4;
    const merged = n ? word[0] + ['', '', '2', "'"][n] : '';
    edits[i].push({ left: last.word, right: word, merged, saved: merged ? 1 : 2 });
    if (merged) {
      last.word = merged;
      if (onToken) last.joined=true;
    } else {
      onCancel?.(last.stage, last.index, last.word);
      onCancel?.(i, index, word);
      stack.splice(match,1);
    }
  }
  if(!edits.some(e=>e.length))return null;
  const actual = words.map(() => []);
  for (const item of stack) {
    actual[item.stage].push(item.word);
    onToken?.(item.stage,item.index,item.joined);
  }
  return steps.map((s,i) => ({ ...s, alg: actual[i].join(' '), logicalAlg: s.alg,
    ...(edits[i].length ? { boundary: edits[i] } : {}) }));
}
