import * as C from './cube.mjs';
import { advanceCenterFrame } from './centers.mjs';

const UP = C.ROT24.map(m => 1 + [m[0][1],m[1][1],m[2][1]].findIndex(x => x !== 0) * 2 + Number(m.some(row => row[1] === -1)));
const LOWER_CORNERS = [4,5,6,7], LOWER_EDGES = [4,5,6,7,8,9,10,11];
const patternTables = new Map();

// Orientation in ROT24 already identifies the location of a named cubie.
// Upper-layer pieces of the same type are interchangeable at these goals.
function pattern(goal, slots) {
  if (goal==='solved') return (st,frame)=>String.fromCharCode(frame)+C.stateKey(st);
  const pseudo = goal === 'pseudo';
  const corners = pseudo ? slots.map(s => s + 4) : LOWER_CORNERS;
  const edges = pseudo ? [4,5,6,7,...slots.map(s => s + 8)] : LOWER_EDGES;
  const eo = goal === 'eo' || goal === 'oll', co = goal === 'oll';
  const offset = 1 + corners.length + edges.length;
  const bytes = new Uint8Array(offset + (eo ? 12 : 0) + (co ? 8 : 0));
  return (st, frame) => {
    bytes[0] = frame;
    let i = 1;
    for (const c of corners) bytes[i++] = st.crot[c];
    for (const e of edges) bytes[i++] = st.erot[e];
    if (eo) {
      bytes.fill(0, offset);
      for (let e = 0; e < 4; e++) bytes[offset + st.epos[e]] = UP[st.erot[e]];
      if (co) for (let c = 0; c < 4; c++) bytes[offset + 12 + st.cpos[c]] = UP[st.crot[c]];
    }
    return String.fromCharCode(...bytes);
  };
}

function* walk(start, moves, depth, visit, limit, prune) {
  const states = Array.from({length: depth + 1}, () => C.solvedState());
  states[0] = start;
  const frames = new Uint8Array(depth+1), next = new Uint8Array(depth+1), path = new Uint8Array(depth+1);
  const physical = moves.map(t => C.MOVES.get(t)), radix = moves.length + 1;
  const codes = new Uint32Array(depth+1);
  let g = 0, nodes = 0;
  while (g >= 0 && nodes < limit) {
    if (next[g] === 0) {
      nodes++;
      if (nodes % 256 === 0) yield { nodes: 256 };
      if (prune?.(states[g],g)) { next[g]=0; g--; continue; }
      const hit = visit(states[g], frames[g], codes[g], g);
      if (hit !== undefined) yield { hit };
    }
    if (g === depth || next[g] === moves.length) { next[g] = 0; g--; continue; }
    const m = next[g]++;
    if (g && moves[path[g-1]][0] === moves[m][0]) continue;
    const parent = states[g], child = states[g+1];
    child.cpos.set(parent.cpos); child.crot.set(parent.crot);
    child.epos.set(parent.epos); child.erot.set(parent.erot);
    C.applyMove(child, physical[m]);
    frames[g+1] = advanceCenterFrame(frames[g], moves[m]);
    codes[g+1] = codes[g] * radix + m + 1;
    path[g] = m; g++;
  }
  if (nodes % 256) yield { nodes: nodes % 256 };
}

function decode(code, moves, reverse) {
  const words = [], base = moves.length + 1;
  while (code) {
    const move = moves[code % base - 1];
    words.push(reverse ? C.invertAlg(move) : move);
    code = Math.floor(code / base);
  }
  return reverse ? words : words.reverse();
}

// Both directions can pause inside their current DFS. A partially built table
// can serve short witnesses immediately; it is never a proof of absence.
export function* meetInMiddle(start, { goal, slots = [], correction = '', moves,
    reverseDepth = 4, forwardDepth = 4, minDepth = 0, maxDepth = reverseDepth + forwardDepth, nodeLimit = 90000, maxHits = 12,
    forwardMacros, lowerBound }) {
  if (!moves.length || maxDepth < 0) return;
  const signature = [goal,slots.join(''),correction,moves.join(' '),reverseDepth].join('|');
  let table = patternTables.get(signature);
  if (!table) {
    const key = pattern(goal, slots), map = new Map();
    const target = C.applyAlg(C.solvedState(), C.invertAlg(correction));
    const record = (st, frame, code) => {
      const k = key(st, frame), prior = map.get(k);
      if (prior === undefined || code < prior) map.set(k, code);
    };
    // These entries already have their minimum reverse distance. A matching
    // insertion can finish before the first four-ply table has been built.
    record(target,0,0);
    if (reverseDepth) moves.forEach((move,i)=>{
      record(C.applyAlg(C.cloneState(target),move),advanceCenterFrame(0,move),i+1);
    });
    table = { key, map, builder: walk(target, moves, reverseDepth, record, Infinity) };
    if (patternTables.size >= 12) patternTables.delete(patternTables.keys().next().value);
    patternTables.set(signature, table);
  }
  const seen = new Set();
  function collideKey(key, prefix, shallow = false) {
    const back = table.map.get(key);
    if (back === undefined || (shallow && back > moves.length)) return;
    const a = typeof prefix === 'number' ? decode(prefix,moves,false) : prefix, b = decode(back,moves,true);
    if (a.length && b.length && a.at(-1)[0] === b[0][0]) return;
    if (a.length + b.length < minDepth || a.length + b.length > maxDepth) return;
    const alg = [...a,...b].join(' ');
    if (!seen.has(alg)) { seen.add(alg); return alg; }
  }
  // A human insertion can reach the collision surface in 5–6 moves even
  // when a four-ply forward face enumeration cannot reach it.
  const seeds=[];
  if (table.builder) {
    const direct=collideKey(table.key(start,0),0,true);
    if (direct!==undefined) yield {hit:direct};
  }
  if(forwardMacros) for(const words of forwardMacros()) {
    const st=C.applyAlg(C.cloneState(start),words);
    const key=table.key(st,words.reduce(advanceCenterFrame,0));
    const candidate=collideKey(key,words,!!table.builder);
    if(candidate!==undefined)yield {hit:candidate};
    if(seen.size>=maxHits)return;
    if(table.builder)seeds.push({key,words});
  }
  while (table.builder) {
    const part = table.builder.next();
    if (part.done) table.builder = null;
    else yield part.value;
  }
  for(const {key,words} of seeds) {
    const candidate=collideKey(key,words);
    if(candidate!==undefined)yield {hit:candidate};
    if(seen.size>=maxHits)return;
  }
  const prune=lowerBound ? (st,depth)=>lowerBound(st)>forwardDepth-depth+reverseDepth : null;
  const collide=(st,frame,code)=>collideKey(table.key(st,frame),code);
  for (const event of walk(start, moves, Math.min(forwardDepth,maxDepth), collide, nodeLimit,prune)) {
    yield event;
    if (seen.size >= maxHits) return;
  }
}
