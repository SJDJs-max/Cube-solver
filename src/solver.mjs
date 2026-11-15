// ZB solver: cross/xcross enumeration -> F2L macro beam -> ZBLS -> ZBLL.
// Pure ESM, no Node APIs: the same file runs in the browser and in Node.
import * as C from './cube.mjs';
import { centersSolved, correctCenterOrientation, centersAfter } from './centers.mjs';
import { enumerateWidePreSolve } from './presearch.mjs';
import { searchPreSolveCombo } from './presearch-ida.mjs';
import { compareResults, humanInsertion, stageRotationLimited } from './search-task.mjs';
export { stageRotationLimited };
import { solveTargetAware } from './search-planner.mjs';
import { COLOR_ROT as PLAN_COLOR_ROT, reframeState as reframePlanState } from './orientation.mjs';

export const SLOTS = [
  { name: 'FR', c: C.CORNER.DFR, e: C.EDGE.FR },
  { name: 'FL', c: C.CORNER.DLF, e: C.EDGE.FL },
  { name: 'BL', c: C.CORNER.DBL, e: C.EDGE.BL },
  { name: 'BR', c: C.CORNER.DRB, e: C.EDGE.BR },
];
const CROSS_EDGES = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
export const ALL_FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
export const FACE_TOKENS = [];
for (const f of ALL_FACES) for (const s of ['', '2', "'"]) FACE_TOKENS.push(f + s);
const FACE_MV = FACE_TOKENS.map((t) => C.MOVES.get(t));
const ALL_TOKENS = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]));
const U_TOKENS = ['', 'U', "U'", 'U2'];
const isRot = (t) => 'xyz'.includes(t[0]);
export const WIDE = 'rulbfd';
export const htmOf = (toks) => toks.reduce((a, t) => a + (!t || isRot(t) ? 0 : 1), 0);
export const rotCount = (toks) => toks.filter((t) => isRot(t)).length;

let MCC_FN = null;
export function setMccFn(fn) { MCC_FN = fn; }
const estMcc = (toks) => toks.reduce((a, t) => a + (isRot(t) ? 3.5 : (WIDE.includes(t[0]) || 'MES'.includes(t[0]) ? 2.2 : 1.1)), 0);
export function mccOf(alg, toks) {
  if (MCC_FN) { try { const v = MCC_FN(alg); if (Number.isFinite(v)) return +v.toFixed(2); } catch (e) { /* fall through */ } }
  return +estMcc(toks).toFixed(2);
}

export const parseTokens = (alg) => alg.trim().split(/\s+/).filter(Boolean).map((t) => C.MOVES.get(t));
export function applyTokens(st, toks) { for (const mv of toks) C.applyMove(st, mv); return st; }

// A whole-cube rotation is a re-grip, not a change to the cube: the cube can be
// solved while held on another face.  The fixed-frame state model cannot see
// that, so compare against the 24 orientations of the solved state as well.
let SOLVED_ROT_KEYS = null;
export function isSolvedUpToRotation(st) {
  if (C.isSolved(st)) return true;
  if (!SOLVED_ROT_KEYS) {
    SOLVED_ROT_KEYS = new Set();
    const queue = [''], seen = new Set();
    for (let i = 0; i < queue.length; i++) {
      const seq = queue[i], key = C.stateKey(C.applyAlg(C.solvedState(), seq));
      if (seen.has(key)) continue;
      seen.add(key);
      SOLVED_ROT_KEYS.add(key);
      for (const r of ['x', 'x2', "x'", 'y', 'y2', "y'", 'z', 'z2', "z'"]) queue.push([seq, r].filter(Boolean).join(' '));
    }
  }
  return SOLVED_ROT_KEYS.has(C.stateKey(st));
}
// Same test on a displayed physical algorithm: align the centers first, then the
// cubies must be exactly solved.  This accepts a rotated final grip but still
// rejects an inconsistent cube (rotated stickers with wrong centers).
export function solvedUpToRotation(physical) {
  try { return C.isSolved(C.applyAlg(C.solvedState(), correctCenterOrientation(physical))); } catch { return false; }
}



// ---------- cross distance table ----------
let CROSS_DIST = null;
const packCross = (st) => {
  let v = 0;
  for (const e of CROSS_EDGES) v = v * 288 + st.epos[e] * 24 + st.erot[e];
  return v;
};
export function buildCrossTable() {
  if (CROSS_DIST) return CROSS_DIST;
  const dist = new Map();
  const start = packCross(C.solvedState());
  dist.set(start, 0);
  let frontier = [start];
  for (let d = 0; d < 9 && frontier.length; d++) {
    const next = [];
    for (const v of frontier) {
      const vals = [0, 0, 0, 0];
      let x = v;
      for (let i = 3; i >= 0; i--) { vals[i] = x % 288; x = Math.floor(x / 288); }
      for (let m = 0; m < 18; m++) {
        const mv = FACE_MV[m];
        let nv = 0;
        for (let i = 0; i < 4; i++) {
          const pos = (vals[i] / 24) | 0, rot = vals[i] % 24;
          const np = mv.pe[pos];
          nv = nv * 288 + np * 24 + (np === pos ? rot : mv.pr[rot]);
        }
        if (!dist.has(nv)) { dist.set(nv, d + 1); next.push(nv); }
      }
    }
    frontier = next;
  }
  CROSS_DIST = dist;
  return dist;
}
export const crossDist = (st) => CROSS_DIST.get(packCross(st));

// ---------- helpers ----------
const pairSolved = (st, s) => st.cpos[s.c] === s.c && st.crot[s.c] === 0 && st.epos[s.e] === s.e && st.erot[s.e] === 0;
const eoDone = (st) => C.edgeOri(st, 0) === 0 && C.edgeOri(st, 1) === 0 && C.edgeOri(st, 2) === 0 && C.edgeOri(st, 3) === 0;
const f2lDone = (st) => {
  for (let i = 4; i < 8; i++) if (st.cpos[i] !== i || st.crot[i] !== 0) return false;
  for (let i = 4; i < 12; i++) if (st.epos[i] !== i || st.erot[i] !== 0) return false;
  return true;
};
const crossDone = (st) => CROSS_EDGES.every((e) => st.epos[e] === e && st.erot[e] === 0);
const maskOk = (st, mask) => {
  if (!crossDone(st)) return false;
  for (let s = 0; s < 4; s++) if (mask & (1 << s)) if (!pairSolved(st, SLOTS[s])) return false;
  return true;
};
const pairKey = (st, s) => `${st.cpos[s.c]}:${st.crot[s.c]}|${st.epos[s.e]}:${st.erot[s.e]}`;
const CORNER_NAMES = Object.keys(C.CORNER), EDGE_NAMES = Object.keys(C.EDGE);
const pairCase = (st, s) => `角 ${CORNER_NAMES[st.cpos[s.c]]}/${C.cornerOri(st, s.c)} · 棱 ${EDGE_NAMES[st.epos[s.e]]}/${C.edgeOri(st, s.e)}`;
const llKey = (st) => {
  const p = [];
  for (let i = 0; i < 4; i++) { const c = C.cornerAt(st, i); p.push(c, st.crot[c]); }
  for (let i = 0; i < 4; i++) { const e = C.edgeAt(st, i); p.push(e, st.erot[e]); }
  return p.join(',');
};
export const ollKey = st => [0, 1, 2, 3].map(i => C.cornerOri(st, C.cornerAt(st, i))).concat([0, 1, 2, 3].map(i => C.edgeOri(st, C.edgeAt(st, i)))).join(',');
export const cornerLLKey = st => { const a = []; for (let i = 0; i < 4; i++) { const c = C.cornerAt(st, i); a.push(c, st.crot[c]); } for (let i = 0; i < 4; i++) a.push(C.edgeOri(st, C.edgeAt(st, i))); return a.join(','); };

const zblsKey = (st, slot) => {
  const sl = SLOTS[slot];
  return `${st.cpos[sl.c]}:${st.crot[sl.c]}|${st.epos[sl.e]}:${st.erot[sl.e]}|${C.topEdgeStickerKey(st)}`;
};
export const vlsKey = (st, slot) => `${slot}|${pairKey(st, SLOTS[slot])}|${C.topEdgeStickerKey(st)}|${[0, 1, 2, 3].map(i => { const m = C.ROT24[st.crot[i]]; return `${st.cpos[i]}:${m[0][1]},${m[1][1]},${m[2][1]}`; }).sort().join(';')}`;

// ---------- pair distance table (isolated pair; used for lookahead) ----------
const PAIR_DIST = new Map();
export function pairDistTable(slot) {
  if (PAIR_DIST.has(slot)) return PAIR_DIST.get(slot);
  const s = SLOTS[slot];
  const dist = new Uint8Array(55296).fill(255);
  const idx = (cp, cr, ep, er) => (cp * 24 + cr) * 288 + (ep * 24 + er);
  dist[idx(s.c, 0, s.e, 0)] = 0;
  let frontier = [[s.c, 0, s.e, 0]];
  for (let d = 0; d < 12 && frontier.length; d++) {
    const next = [];
    for (const [cp, cr, ep, er] of frontier) {
      for (let m = 0; m < 18; m++) {
        const mv = FACE_MV[m];
        const ncp = mv.pc[cp], ncr = ncp === cp ? cr : mv.pr[cr];
        const nep = mv.pe[ep], ner = nep === ep ? er : mv.pr[er];
        const ni = idx(ncp, ncr, nep, ner);
        if (dist[ni] === 255) { dist[ni] = d + 1; next.push([ncp, ncr, nep, ner]); }
      }
    }
    frontier = next;
  }
  PAIR_DIST.set(slot, dist);
  return dist;
}
function pairH(st, slot, dist) {
  const s = SLOTS[slot];
  const i = (st.cpos[s.c] * 24 + st.crot[s.c]) * 288 + (st.epos[s.e] * 24 + st.erot[s.e]);
  const d = dist[i];
  return d === 255 ? 9 : d;
}

function hasThreeMovePair(st, slot, mask, faces, dist) {
  const dfs = (cur, depth, previous) => {
    if (pairSolved(cur, SLOTS[slot]) && maskOk(cur, mask)) return true;
    if (depth === 3 || pairH(cur, slot, dist) > 3 - depth) return false;
    for (let i = 0; i < FACE_TOKENS.length; i++) {
      const face = FACE_TOKENS[i][0];
      if (face === previous || (faces && !faces.has(face))) continue;
      const next = C.cloneState(cur);
      C.applyMove(next, FACE_MV[i]);
      if (dfs(next, depth + 1, face)) return true;
    }
    return false;
  };
  return dfs(st, 0, '');
}

// Return a concrete insertion which preserves the cross and every solved pair.
export function findMarkedPair(st, faces = null, maxRot = 0, tables = null, avoidDiagonal = false, options = {}) {
  let mask = 0;
  for (let s = 0; s < 4; s++) if (pairSolved(st, SLOTS[s])) mask |= 1 << s;
  const occupied = [0, 1, 2, 3].filter(s => mask & (1 << s));
  const skipSlot = slot => (mask & (1 << slot)) || (options.slots && !options.slots.includes(slot)) || (avoidDiagonal && occupied.length === 1 && (slot + 2) % 4 === occupied[0]);
  const path = [];
  for (const rotateSearch of faces && maxRot >= 2 ? [false, true] : [false]) for (let limit = 1; limit <= 4; limit++) for (let slot = 0; slot < 4; slot++) {
    if (skipSlot(slot)) continue;
    const dist = pairDistTable(slot);
    const dfs = (cur, depth, prev) => {
      if (pairSolved(cur, SLOTS[slot]) && maskOk(cur, mask)) {
        if (!rotateSearch) return true;
        for (const r of [1, 2, 3]) {
          const rotation = ['', 'y', 'y2', "y'"][r], converted = conjAlg(path, (4 - r) % 4);
          if (!converted || converted.some(t => !faces.has(t[0]))) continue;
          const alg = [rotation, ...converted, C.invertAlg(rotation)].join(' ');
          if (C.stateKey(C.applyAlg(C.cloneState(st), alg)) === C.stateKey(cur) && centersSolved(alg)) { path.splice(0, path.length, ...alg.split(' ')); return true; }
        }
        return false;
      }
      if (depth === limit || pairH(cur, slot, dist) > limit - depth) return false;
      for (let i = 0; i < FACE_TOKENS.length; i++) {
        const face = FACE_TOKENS[i][0];
        if (face === prev || (!rotateSearch && faces && !faces.has(face))) continue;
        const next = C.cloneState(cur);
        C.applyMove(next, FACE_MV[i]);
        path.push(FACE_TOKENS[i]);
        if (dfs(next, depth + 1, face)) return true;
        path.pop();
      }
      return false;
    };
    if (dfs(st, 0, '')) return { slot, alg: path.join(' ') };
  }
  if (tables) for (let slot = 0; slot < 4; slot++) {
    if (skipSlot(slot)) continue;
    for (const macro of lookupMacros(st, slot, tables, { faces, maxRot })) {
      if (macro.htm > 4 || macro.rot > maxRot || !centersSolved(macro.alg)) continue;
      const after = applyTokens(C.cloneState(st), macro.toks);
      if (pairSolved(after, SLOTS[slot]) && maskOk(after, mask)) return { slot, alg: macro.alg };
    }
  }
  return null;
}

export function findMarkedPairs(st, faces = null, maxRot = 0, tables = null, limit = 12, objective = 'htm') {
  let mask = 0;
  for (let s = 0; s < 4; s++) if (pairSolved(st, SLOTS[s])) mask |= 1 << s;
  const candidates = [], seen = new Set(), o = { faces, maxRot, objective };
  for (let s = 0; s < 4; s++) {
    if (mask & (1 << s)) continue;
    const first = findMarkedPair(st, faces, maxRot, tables, false, { slots: [s] });
    const variants = tables ? lookupMacros(st, s, tables, o).filter(m => m.htm <= 4) : [];
    for (const item of [first, ...variants].filter(Boolean)) {
      const ts = item.alg.split(/\s+/).filter(Boolean);
      if (seen.has(item.alg) || htmOf(ts) < 1 || htmOf(ts) > 4 || rotCount(ts) > Math.min(1, maxRot)) continue;
      if (faces && ts.some(t => !isRot(t) && !faces.has(t[0]))) continue;
      const next = C.applyAlg(C.cloneState(st), item.alg);
      if (!maskOk(next, mask) || !pairSolved(next, SLOTS[s]) || !centersSolved(item.alg)) continue;
      seen.add(item.alg);
      candidates.push({ slot: s, alg: item.alg, htm: htmOf(ts), mcc: mccOf(item.alg, ts) });
    }
  }
  return candidates.sort((a, b) => objective === 'mcc' ? a.mcc - b.mcc || a.htm - b.htm : a.htm - b.htm || a.mcc - b.mcc).slice(0, limit);
}

// Pattern databases for a pair and two cross edges. Each individual piece has
// 24 reachable position/orientation states; the compact product fits in 324 KiB.
const PIECE_COORD = new Map(), JOINT_DIST = new Map();
function pieceCoord(kind, piece) {
  const key = `${kind}${piece}`;
  if (PIECE_COORD.has(key)) return PIECE_COORD.get(key);
  const corner = kind === 'c', positions = corner ? 'pc' : 'pe';
  const states = [[piece, 0]], indices = new Int16Array((corner ? 8 : 12) * 24).fill(-1);
  indices[piece * 24] = 0;
  const moves = [];
  for (let i = 0; i < states.length; i++) {
    const [pos, rot] = states[i];
    for (let m = 0; m < 18; m++) {
      const mv = FACE_MV[m], np = mv[positions][pos], nr = np === pos ? rot : mv.pr[rot], code = np * 24 + nr;
      if (indices[code] < 0) { indices[code] = states.length; states.push([np, nr]); }
      moves[i * 18 + m] = indices[code];
    }
  }
  if (states.length !== 24) throw new Error(`unexpected coordinate size for ${key}: ${states.length}`);
  const result = { indices, moves: Uint8Array.from(moves) };
  PIECE_COORD.set(key, result);
  return result;
}
function jointTable(slot, group) {
  const key = `${slot}:${group}`;
  if (JOINT_DIST.has(key)) return JOINT_DIST.get(key);
  const s = SLOTS[slot], edges = group ? CROSS_EDGES.slice(2) : CROSS_EDGES.slice(0, 2);
  const coords = [pieceCoord('e', edges[0]), pieceCoord('e', edges[1]), pieceCoord('c', s.c), pieceCoord('e', s.e)];
  const size = 24 ** 4, dist = new Uint8Array(size).fill(255), queue = new Uint32Array(size);
  dist[0] = 0; queue[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const x = queue[head++], d = dist[x] + 1;
    const a = Math.floor(x / 13824), b = Math.floor(x / 576) % 24, c = Math.floor(x / 24) % 24, e = x % 24;
    for (let m = 0; m < 18; m++) {
      const n = ((coords[0].moves[a * 18 + m] * 24 + coords[1].moves[b * 18 + m]) * 24 + coords[2].moves[c * 18 + m]) * 24 + coords[3].moves[e * 18 + m];
      if (dist[n] === 255) { dist[n] = d; queue[tail++] = n; }
    }
  }
  const table = { dist, coords, edges, slot: s };
  JOINT_DIST.set(key, table);
  return table;
}
function jointH(st, table) {
  const [a, b] = table.edges, s = table.slot, c = table.coords;
  const i = ((c[0].indices[st.epos[a] * 24 + st.erot[a]] * 24 + c[1].indices[st.epos[b] * 24 + st.erot[b]]) * 24 + c[2].indices[st.cpos[s.c] * 24 + st.crot[s.c]]) * 24 + c[3].indices[st.epos[s.e] * 24 + st.erot[s.e]];
  return table.dist[i];
}

// ---------- tables ----------
function usedFaces(alg) {
  const set = new Set();
  for (const t of alg.split(' ')) if (t && !isRot(t)) set.add(t[0]);
  return set;
}
function zbllClass(caseId) {
  if (!caseId) return { shape: '未知', coll: '未知' };
  if (caseId.startsWith('pll-')) return { shape: 'PLL', coll: 'PLL' };
  const match = /^(as|pi|u|l|t|h|s)(\d+)$/.exec(caseId);
  if (!match) return { shape: '未知', coll: '未知' };
  const n = +match[2];
  const group = match[1] === 'h' ? (n <= 12 ? 1 : n <= 24 ? 2 : n <= 32 ? 3 : 4) : Math.ceil(n / 12);
  return { shape: match[1].toUpperCase(), coll: `COLL ${group}` };
}
function zbllSelection(a) {
  const preferred = a.selectionRule === 'juju' ? 'Juju 1' : `${a.tagCount ?? 0} 个来源标注`;
  return a.preference > 0 ? `${preferred}（受限条件下的备选）` : preferred;
}
// OLS/CLS formulas often end with an AUF or a closing grip.  The OLL lookup
// that follows already matches the AUF, so the stored body drops that tail.
function stripTrailingAdjustment(m) {
  const ts = m.alg.split(' ').filter(Boolean);
  let end = ts.length;
  while (end > 0 && (isRot(ts[end - 1]) || ts[end - 1][0] === 'U')) end--;
  if (end === ts.length) return m;
  const alg = ts.slice(0, end).join(' ');
  if (!alg) return null;
  const toks = parseTokens(alg);
  return { ...m, alg, toks, htm: htmOf(toks), rot: rotCount(toks), faces: usedFaces(alg) };
}

export function prepareTables(raw) {
  const conv = (obj, allowRotated = false) => {
    const m = new Map();
    for (const [k, list] of Object.entries(obj)) {
      // Last-layer formulas may be stored in a re-gripped frame (they are
      // accepted up to a whole-cube rotation); their centers are then rotated.
      const arr = list.filter(a => allowRotated || centersSolved(a.alg)).map((a) => {
        const toks = a.alg.split(' ');
        return { alg: a.alg, toks: parseTokens(a.alg), htm: htmOf(toks), mcc: a.mcc ?? mccOf(a.alg, toks), rot: rotCount(toks), faces: usedFaces(a.alg), caseId: a.caseId, technique: a.technique, rank: a.rank, preference: a.preference, groupRank: a.groupRank, tagCount: a.tagCount, votes: a.votes, jujuRank: a.jujuRank, selectionRule: a.selectionRule };
      });
      // ZBLL entries are already ordered by the Juju/annotation preference.
      m.set(k, arr);
    }
    return m;
  };
  const f2l = [0, 1, 2, 3].map(() => new Map());
  for (const m of raw.f2l) {
    if (!centersSolved(m.alg)) continue;
    const toks = m.alg.split(' ');
    const lib = f2l[m.slot];
    if (!lib.has(m.key)) lib.set(m.key, []);
    lib.get(m.key).push({ alg: m.alg, toks: parseTokens(m.alg), htm: htmOf(toks), mcc: m.mcc ?? mccOf(m.alg, toks), rot: rotCount(toks), req: m.req, emptySlots: m.emptySlots || [], faces: usedFaces(m.alg) });
  }
  for (const lib of f2l) for (const list of lib.values()) list.sort((a, b) => (a.rot - b.rot) || (a.htm - b.htm));
  const zbll = conv(raw.zbll), zbllIndex = new Map(), zbllClasses = new Map();
  for (const [key, list] of zbll) {
    if (!list.length) continue;
    const caseId = list[0].caseId, { shape, coll } = zbllClass(caseId);
    if (!zbllClasses.has(shape)) zbllClasses.set(shape, new Map());
    const shapes = zbllClasses.get(shape);
    if (!shapes.has(coll)) shapes.set(coll, new Map());
    const colls = shapes.get(coll);
    if (!colls.has(caseId)) colls.set(caseId, new Map());
    colls.get(caseId).set(key, list);
    zbllIndex.set(key, { shape, coll, caseId });
  }
  const cfop = raw.cfop ? Object.fromEntries(['oll', 'pll', 'coll', 'ollcp', 'onelll', 'vls']
    .map(k => [k, conv(raw.cfop[k] || {}, k !== 'vls')])) : null;
  if (cfop && Array.isArray(raw.cfop.vlsBase)) {
    // OLS variants are expanded here instead of shipping 4 yaw x 4 AUF entries.
    const AUF = ['', 'U', 'U2', "U'"], YAW = ['', 'y', 'y2', "y'"];
    const vls = new Map();
    for (const b of raw.cfop.vlsBase) for (const y of YAW) for (const pre of AUF) {
      let alg;
      try { alg = correctCenterOrientation([pre, y, b.alg, C.invertAlg(y)].filter(Boolean).join(' ')); } catch { continue; }
      if (!centersSolved(alg)) continue;
      const st = C.applyAlg(C.solvedState(), C.invertAlg(alg));
      if (!CROSS_EDGES.every(e => st.epos[e] === e && st.erot[e] === 0)) continue;
      const unsolved = [0, 1, 2, 3].filter(i => !pairSolved(st, SLOTS[i]));
      if (unsolved.length !== 1) continue;
      const slot = unsolved[0], key = vlsKey(st, slot), toks = alg.split(' ');
      if (!vls.has(key)) vls.set(key, []);
      vls.get(key).push({ alg, toks: parseTokens(alg), htm: htmOf(toks), mcc: mccOf(alg, toks), rot: rotCount(toks), faces: usedFaces(alg), caseId: b.caseId, technique: b.technique });
    }
    cfop.vls = vls;
  }
  if (cfop) for (const [key, list] of cfop.vls) {
    const seen = new Set();
    cfop.vls.set(key, list.map(stripTrailingAdjustment).filter(m => m && !seen.has(m.alg) && seen.add(m.alg)));
  }
  return { zbll, zbllIndex, zbllClasses, zbls: [conv(raw.zbls.fr), conv(raw.zbls.fl)], f2l, cfop };
}
function zbllForState(st, tables) {
  const key = llKey(st), id = tables.zbllIndex.get(key);
  return id && tables.zbllClasses.get(id.shape)?.get(id.coll)?.get(id.caseId)?.get(key);
}

// ---------- rotation-aware macro lookup ----------
const Y_MAPS = [
  { U: 'U', D: 'D', R: 'R', F: 'F', L: 'L', B: 'B' },
  { U: 'U', D: 'D', R: 'F', F: 'L', L: 'B', B: 'R' },
  { U: 'U', D: 'D', R: 'L', F: 'B', L: 'R', B: 'F' },
  { U: 'U', D: 'D', R: 'B', F: 'R', L: 'F', B: 'L' },
];
function conjToken(tok, r) {
  if (r === 0) return tok;
  const base = tok[0], suf = tok.slice(1), up = base.toUpperCase();
  if (!'URFDLB'.includes(up) || isRot(tok)) return null;
  let src = null;
  for (const [k, v] of Object.entries(Y_MAPS[r])) if (v === up) { src = k; break; }
  if (!src) return null;
  return (base !== up ? src.toLowerCase() : src) + suf;
}
function conjAlg(toks, r) {
  const out = [];
  for (const t of toks) { const c = conjToken(t, r); if (c === null) return null; out.push(c); }
  return out;
}
function allowedMacro(m, opts) {
  if (m.rot > opts.maxRot) return false;
  if (opts.faces) for (const f of m.faces) if (!opts.faces.has(f)) return false;
  return true;
}
// These common insertions may place the same pair with a different U-layer
// permutation. They are alternatives, never assumed equivalent: callers must
// check the resulting cube and evaluate the remaining solve.
export function u2InsertionVariants(m, opts) {
  const toks = m.alg.split(/\s+/).filter(Boolean);
  let end = toks.length;
  while (end && isRot(toks[end - 1])) end--;
  if (end < 3) return [];
  const suffix = toks.slice(end - 3, end).join(' ');
  if (!["R U' R'", "L' U L", "R' U R", "L U' L'"].includes(suffix)) return [];
  const [turn, , undo] = toks.slice(end - 3, end), variants = [], seen = new Set();
  for (const pre of ['', 'U', "U'", 'U2']) {
    const alg = cleanAlg([...toks.slice(0, end - 3), ...(pre ? [pre] : []), turn, 'U2', undo, ...toks.slice(end)]).join(' ');
    if (alg === m.alg || seen.has(alg)) continue;
    seen.add(alg);
    const moves = alg.split(' ');
    const candidate = { ...m, alg, toks: parseTokens(alg), htm: htmOf(moves), mcc: mccOf(alg, moves), rot: rotCount(moves), faces: usedFaces(alg), insertionVariant: true };
    if (allowedMacro(candidate, opts)) variants.push(candidate);
  }
  return variants;
}
export function insertionAlternatives(m, opts) {
  const variants = u2InsertionVariants(m, opts);
  const toks = m.alg.split(/\s+/).filter(Boolean);
  let end = toks.length;
  while (end && isRot(toks[end - 1])) end--;
  if (toks.slice(end - 3, end).join(' ') !== "R U' R'") return variants;
  const alg = cleanAlg([...toks.slice(0, end - 3), "U'", "R'", 'F', 'R', "F'", ...toks.slice(end)]).join(' ');
  const moves = alg.split(' ');
  const candidate = { ...m, alg, toks: parseTokens(alg), htm: htmOf(moves), mcc: mccOf(alg, moves), rot: rotCount(moves), faces: usedFaces(alg), insertionVariant: true };
  if (allowedMacro(candidate, opts) && !variants.some(v => v.alg === alg)) variants.push(candidate);
  return variants;
}
// Each rule is an exact identity for cubies and centers, including rotations.
// Some intermediate positions have a different physical bottom face.
export function rotationExchangeVariants(m, opts) {
  const toks = m.alg.split(/\s+/).filter(Boolean), variants = [];
  const rules = [
    [['r', 'F'], ['x2', 'L', 'U', "x'"]],
    [['L', 'U'], ['x2', 'r', 'F', 'x']],
    [["L'", 'U', 'L'], ["r'", 'F', 'r']],
    [["L'", "U'", 'L'], ["r'", "F'", 'r']],
    [["r'", 'F', 'r'], ["L'", 'U', 'L']],
    [["r'", "F'", 'r'], ["L'", "U'", 'L']],
    [['L', 'F', "L'"], ['r', 'U', "r'"]],
    [['L', "F'", "L'"], ['r', "U'", "r'"]],
    [['L', "R'"], ["x'", 'r', "R'"]],
    [["x'", 'r', "R'"], ['L', "R'"]],
    [['L2'], ['x2', 'r2']],
    [['x2', 'r2'], ['L2']],
  ];
  for (let i = 0; i < toks.length; i++) for (const [source, replacement] of rules) {
    if (!source.every((t, j) => toks[i + j] === t)) continue;
    const alg = cleanAlg([...toks.slice(0, i), ...replacement, ...toks.slice(i + source.length)]).join(' ');
    const moves = alg.split(' ');
    const candidate = { ...m, alg, toks: parseTokens(alg), htm: htmOf(moves), mcc: mccOf(alg, moves), rot: rotCount(moves), faces: usedFaces(alg) };
    if (allowedMacro(candidate, opts)) variants.push(candidate);
  }
  return variants;
}
// Regrip around y to turn front/back + U sequences into R/L + U sequences.
// Each inserted rotation is paired with its inverse, so the cubie state and
// frame at the end of the block are unchanged.
export function ergonomicVariants(m, opts) {
  if (!opts.ergo || opts.maxRot < 2) return [];
  const toks = m.alg.split(/\s+/).filter(Boolean), blocks = [];
  const pureSideUp = toks.length > 0 && toks.every(t => 'UuFfBb'.includes(t[0]));
  for (let i = 0; i < toks.length;) {
    if (!'UuFfBb'.includes(toks[i][0])) { i++; continue; }
    let j = i, side = 0, up = false;
    while (j < toks.length && 'UuFfBb'.includes(toks[j][0])) {
      if ('FfBb'.includes(toks[j][0])) side++; else up = true;
      j++;
    }
    if (up && side >= (pureSideUp ? 1 : 2)) blocks.push([i, j]);
    i = j;
  }
  if (!blocks.length) return [];
  const out = [];
  for (const r of [1, 3]) {
    const rotation = r === 1 ? 'y' : "y'", inverse = C.invertAlg(rotation);
    const rewritten = [], spans = new Map(blocks.map(([a, b]) => [a, b]));
    for (let i = 0; i < toks.length;) {
      const end = spans.get(i);
      if (end === undefined) { rewritten.push(toks[i++]); continue; }
      const local = conjAlg(toks.slice(i, end), (4 - r) % 4);
      if (!local) break;
      rewritten.push(rotation, ...local, inverse);
      i = end;
    }
    const alg = cleanAlg(rewritten).join(' '), moves = alg.split(' ');
    const variant = { ...m, alg, toks: parseTokens(alg), htm: htmOf(moves), mcc: mccOf(alg, moves), rot: rotCount(moves), faces: usedFaces(alg) };
    if (allowedMacro(variant, opts)) out.push(variant);
  }
  return out;
}
export function lookupMacros(st, slot, tables, opts) {
  const res = [];
  const AUFS = ['', 'U', "U'", 'U2'];
  for (let r = 0; r < 4; r++) {
    const target = (slot + r) % 4;
    const rotation = ['', 'y', 'y2', "y'"][r];
    const stR = rotation ? C.reframe(st, rotation) : C.cloneState(st);
    for (const auf of AUFS) {
      const stA = C.cloneState(stR);
      if (auf) applyTokens(stA, [C.MOVES.get(auf)]);
      const list = tables.f2l[target].get(pairKey(stA, SLOTS[target]));
      if (!list) continue;
      for (const m of list) {
        const emptySlot = m.emptySlots.length > 0 && m.emptySlots.every(s => !pairSolved(stA, SLOTS[s]));
        if (m.emptySlots.length && !emptySlot) continue;
        let toks = m.toks, alg = m.alg;
        if (auf) { toks = [C.MOVES.get(auf)].concat(toks); alg = auf + ' ' + alg; }
        if (r !== 0) {
          const conj = conjAlg(alg.split(' '), r);
          // A physical turn may be more ergonomic and also handles formulas
          // containing slices or rotations that cannot be relabelled here.
          const turned = `${rotation} ${alg} ${C.invertAlg(rotation)}`;
          const turnedMoves = turned.split(' ');
          const tm = { alg: turned, toks: parseTokens(turned), htm: htmOf(turnedMoves), mcc: mccOf(turned, turnedMoves), rot: rotCount(turnedMoves), req: 0, emptySlot, faces: usedFaces(turned) };
          tm.source = 'f2l-library';
          if (allowedMacro(tm, opts)) res.push(tm);
          res.push(...rotationExchangeVariants(tm, opts));
          if (!conj) continue;
          alg = conj.join(' '); toks = parseTokens(alg);
        }
        const mm = { alg, toks, htm: htmOf(alg.split(' ')), mcc: mccOf(alg, alg.split(' ')), rot: rotCount(alg.split(' ')), req: 0, emptySlot, faces: usedFaces(alg) };
        mm.source = 'f2l-library';
        if (allowedMacro(mm, opts)) res.push(mm);
        res.push(...rotationExchangeVariants(mm, opts));
      }
    }
  }
  return res.map(m => ({ ...m, source: 'f2l-library' }));
}

// When the selected bottom already has a Cross, explore insertions from it
// before rebuilding it. Every boundary preserves all completed pairs. This
// is a bounded extra route, not a claim that its assembled root is optimal.
export function preserveCrossRoots(state, required, tables, opts = {}) {
  if (!crossDone(state)) return [];
  const maskOf = st => SLOTS.reduce((m,s,i)=>m|(pairSolved(st,s)?1<<i:0),0);
  const count = m => SLOTS.reduce((n,_,i)=>n+!!(m&(1<<i)),0);
  const initial=maskOf(state),out=[],seen=new Set();
  if(count(initial)>=required) return [{alg:'',state:C.cloneState(state),htm:0,mask:initial}];
  const o={ergo:true,compute:true,faces:null,maxRot:4,objective:'htm',humanF2L:true,genNodeLimit:5000,genDepthSlack:1,...opts};
  let frontier=[{alg:'',state,mask:initial}];
  for(let depth=count(initial);depth<required&&frontier.length;depth++) {
    const next=[];
    for(const node of frontier) for(let s=0;s<4;s++) {
      if(performance.now()>(o.deadline??Infinity)) return out;
      if(node.mask&(1<<s))continue;
      const library=tables?.f2l?lookupMacros(node.state,s,tables,o):[];
      const computed=genMacros(node.state,s,node.mask,o,4);
      for(const m of [...library,...computed].flatMap(m=>[m,...rotationExchangeVariants(m,o)])) {
        if(!allowedMacro(m,o))continue;
        const alg=cleanAlg([node.alg,m.alg].join(' ').split(/\s+/).filter(Boolean)).join(' '),ts=alg.split(' ');
        const htm=htmOf(ts);
        if(htm>o.preMaxDepth||rotCount(ts)>Math.min(1,o.maxRot)||!centersSolved(alg))continue;
        const st=C.applyAlg(C.cloneState(node.state),m.alg),mask=maskOf(st);
        if(!maskOk(st,node.mask)||mask===node.mask||!pairSolved(st,SLOTS[s]))continue;
        const key=C.stateKey(st)+'|'+htm;
        if(seen.has(key))continue;seen.add(key);
        const root={alg,state:st,htm,mask};
        if(count(mask)>=required)out.push(root);else next.push(root);
      }
    }
    const compare=(a,b)=>htmOf(a.alg.split(' '))-htmOf(b.alg.split(' '))||mccOf(a.alg,a.alg.split(' '))-mccOf(b.alg,b.alg.split(' '));
    out.sort(compare);if(out.length>12)out.length=12;
    frontier=next.sort(compare).slice(0,24);
  }
  return out;
}

// ---------- computed F2L macros (the "change the ending to help the next pair" trick) ----------
const GEN_CACHE = new Map();
export function genMacros(st, slot, mask, opts, limit = 4) {
  const depthSlack = Math.max(0, opts.genDepthSlack ?? 2), nodeBudget = opts.genNodeLimit ?? 100000;
  const ck = `${slot}|${C.stateKey(st)}|${mask}|${limit}|${depthSlack}|${nodeBudget}|${!!opts.humanF2L}|${opts.faces ? [...opts.faces].sort().join('') : '*'}`;
  if (GEN_CACHE.has(ck)) return GEN_CACHE.get(ck);
  const dist = pairDistTable(slot);
  const s = SLOTS[slot];
  const h0 = pairH(st, slot, dist);
  const out = [];
  const seq = [];
  let depthCap = limit, nodes = 0;
  const dfs = (cur, g, lim, prevFace) => {
    if (out.length >= depthCap || ++nodes > nodeBudget) return;
    const h = pairH(cur, slot, dist);
    if (g + h > lim) return;
    if (h === 0 && g > 0) {
      if (g === lim && maskOk(cur, mask) && pairSolved(cur, s)) {
        const toks = seq.slice();
        if (!opts.humanF2L || humanInsertion(toks.join(' '))) out.push({ alg: toks.join(' '), toks: toks.map((t) => C.MOVES.get(t)), htm: htmOf(toks), mcc: mccOf(toks.join(' '), toks), rot: 0, req: 0, faces: new Set(toks.map((t) => t[0])), source: 'computed-trigger' });
      }
      return;
    }
    for (let i = 0; i < 18; i++) {
      const f = FACE_TOKENS[i][0];
      if (opts.faces && !opts.faces.has(f)) continue;
      if (f === prevFace) continue;
      const nx = C.cloneState(cur);
      C.applyMove(nx, FACE_MV[i]);
      seq.push(FACE_TOKENS[i]);
      dfs(nx, g + 1, lim, f);
      seq.pop();
      if (out.length >= depthCap) return;
    }
  };
  for (let lim = h0; lim <= h0 + depthSlack && out.length < limit; lim++) {
    const remainingDepths = h0 + depthSlack + 1 - lim;
    depthCap = out.length + Math.max(1, Math.ceil((limit - out.length) / remainingDepths));
    nodes = 0;
    dfs(C.cloneState(st), 0, lim, -1);
  }
  if (GEN_CACHE.size >= 5000) GEN_CACHE.delete(GEN_CACHE.keys().next().value);
  GEN_CACHE.set(ck, out);
  return out;
}

// Enumerate the recognized grammar directly instead of restarting an IDA*
// prefix at every widening wave. The generator owns its exact tuple cursor;
// each step applies new algorithms, with setup/middle/trailing U variations.
export function createComputedMacroCursor(st, slot, mask, opts = {}) {
  const up = U_TOKENS.filter(t => !t || !opts.faces || opts.faces.has('U'));
  const sides = [...'RLFBrlfb'].filter(f => !opts.faces || opts.faces.has(f));
  const triggers = sides.flatMap(f => ['', '2', "'"].flatMap(p => up.filter(Boolean).map(u => [f + p, u, C.invertAlg(f + p)])));
  const maxDepth = Math.min(9, opts.genMaxDepth ?? 9);
  function* grammar() {
    for (let length = 1; length <= maxDepth; length++) {
      if (length === 1) for (const u of up.filter(Boolean)) yield [u];
      for (const before of up) for (const after of up) {
        const setup = before ? [before] : [], tail = after ? [after] : [], extra = setup.length + tail.length;
        if (length === extra + 3) for (const a of triggers) yield [...setup, ...a, ...tail];
        if (length === extra + 4) for (const a of FACE_TOKENS.filter(t => 'RLFB'.includes(t[0])))
          for (const b of FACE_TOKENS.filter(t => 'URFLB'.includes(t[0]))) {
            if ((!opts.faces || (opts.faces.has(a[0]) && opts.faces.has(b[0]))) && a[0] !== b[0])
              yield [...setup, a, b, C.invertAlg(a), C.invertAlg(b), ...tail];
          }
        for (const middle of up) if (length === extra + 6 + (middle ? 1 : 0))
          for (const a of triggers) for (const b of triggers) yield [...setup, ...a, ...(middle ? [middle] : []), ...b, ...tail];
      }
    }
  }
  const iterator = grammar(), emitted = new Set();
  return { nodes: 0, attempts: 0, done: false,
    step(attemptBudget = 256, candidateLimit = 8) {
      const macros = []; let nodes = 0, attempts = 0;
      while (!this.done && attempts < attemptBudget && macros.length < candidateLimit) {
        const item = iterator.next();
        if (item.done) { this.done = true; break; }
        const ts = item.value;
        if (ts.some((t,i) => i && t[0] === ts[i-1][0])) continue;
        attempts++; const alg = ts.join(' ');
        const next = C.cloneState(st);
        for (const token of ts) { C.applyMove(next, C.MOVES.get(token)); nodes++; }
        if (!pairSolved(next, SLOTS[slot]) || !maskOk(next, mask) || !humanInsertion(alg) || emitted.has(alg)) continue;
        emitted.add(alg);
        macros.push({ alg, toks: parseTokens(alg), htm: ts.length, mcc: mccOf(alg, ts), rot: 0,
          faces: usedFaces(alg), source: 'computed-trigger', req: 0 });
      }
      this.nodes += nodes; this.attempts += attempts;
      return { macros, nodes, attempts, done: this.done };
    },
  };
}
// ---------- cross enumeration ----------
export function enumerateCrosses(root, maxDepth, cap, faces, diagnostics = null, options = {}) {
  const h0 = crossDist(root);
  if (h0 === undefined) return [];
  const out = [];
  const stack = [];
  let depthCap = cap;
  let nodes = 0, lastDepth = 0;
  const tokens = FACE_TOKENS.filter((t) => !faces || faces.has(t[0]));
  const mvs = tokens.map((t) => C.MOVES.get(t));
  const dfs = (st, g, limit, prevFace) => {
    if (nodes >= (options.nodeLimit ?? Infinity) || performance.now() > (options.deadline ?? Infinity)) return;
    nodes++;
    if (out.length >= depthCap) return;
    const h = crossDist(st);
    if (h === undefined || g + h > limit) return;
    if (h === 0 && g > 0) {
      if (g === limit) {
        const candidate = { alg: stack.join(' '), toks: stack.map((t) => C.MOVES.get(t)), htm: stack.length };
        out.push(candidate); options.onCandidate?.(candidate);
      }
      return;
    }
    for (let i = 0; i < tokens.length; i++) {
      const f = tokens[i][0];
      if (f === prevFace) continue;
      const nst = C.cloneState(st);
      C.applyMove(nst, mvs[i]);
      stack.push(tokens[i]);
      dfs(nst, g + 1, limit, f);
      stack.pop();
      if (out.length >= depthCap) return;
    }
  };
  if (h0 === 0 && !(options.minDepth > 0)) { const candidate = { alg: '', toks: [], htm: 0 }; out.push(candidate); options.onCandidate?.(candidate); }
  for (let limit = Math.max(1, h0, options.minDepth || 0); limit <= maxDepth && out.length < cap && nodes < (options.nodeLimit ?? Infinity) && performance.now() < (options.deadline ?? Infinity); limit++) {
    lastDepth = limit;
    depthCap = out.length + Math.ceil((cap - out.length) / (maxDepth - limit + 1));
    dfs(root, 0, limit, -1);
  }
  if (diagnostics) diagnostics.push({ mask: 0, nodes, nodeLimit: options.nodeLimit ?? null, found: out.length, lastDepth, stopped: performance.now() >= (options.deadline ?? Infinity) ? 'time' : nodes >= (options.nodeLimit ?? Infinity) ? 'nodes' : out.length >= cap ? 'candidates' : 'depth' });
  return out;
}

// ---------- joint cross + pair search (the or18-style "xcross" idea) ----------
export function enumerateXCrosses(root, faces, k = 1, perCombo = 4, maxExtra = 4, budget = null, maxDepth = null, diversifyDepth = true, diagnostics = null, options = {}) {
  if (k === 0) return enumerateCrosses(root, maxDepth ?? 12, perCombo, faces, diagnostics, { ...options, nodeLimit: budget ?? Infinity });
  const out = [];
  const c0 = crossDist(root);
  if (c0 === undefined) return out;
  // slot combinations: k=1 -> each slot; k=2 -> each adjacent/any pair; k>=3 -> all four
  const combos = [];
  if (k <= 1) for (let s = 0; s < 4; s++) combos.push([s]);
  else if (k === 2) {
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) combos.push([a, b]);
  } else if (k === 3) {
    for (let omitted = 0; omitted < 4; omitted++) combos.push([0, 1, 2, 3].filter(s => s !== omitted));
  } else combos.push([0, 1, 2, 3]);
  const dists = [0, 1, 2, 3].map((s) => pairDistTable(s));
  const joint = k >= 2 ? [0, 1, 2, 3].map(s => [jointTable(s, 0), jointTable(s, 1)]) : null;
  for (const combo of combos) {
    if (options.slots && combo.join(',') !== options.slots.join(',')) continue;
    let found = 0, nodes = 0, stoppedByTime = false;
    let depthCap = perCombo;
    const nodeLimit = budget ?? (k >= 3 ? 30000000 : k === 2 ? 1500000 : 160000);
    const seq = [];
    const hOf = (st) => {
      let h = crossDist(st);
      if (h === undefined) return -1;
      for (const sl of combo) {
        h = Math.max(h, pairH(st, sl, dists[sl]));
        if (joint) for (const table of joint[sl]) h = Math.max(h, jointH(st, table));
      }
      return h;
    };
    const solvedAll = (st) => crossDist(st) === 0 && combo.every((sl) => pairH(st, sl, dists[sl]) === 0);
    const dfs = (st, g, limit, prevFace, frameMask = options.initialFrames ?? 0xffffff) => {
      if (stoppedByTime || found >= depthCap || nodes >= nodeLimit) return;
      nodes++;
      if ((nodes & 2047) === 0 && performance.now() > (options.deadline ?? Infinity)) { stoppedByTime = true; return; }
      const h = hOf(st);
      if (h < 0 || g + h > limit) return;
      if (h === 0) {
        if (g === limit && (frameMask & (options.endFrames ?? 0xffffff))) {
          let mask = 0;
          for (let s = 0; s < 4; s++) if (pairSolved(st, SLOTS[s])) mask |= 1 << s;
          const candidate = { alg: seq.join(' '), toks: seq.map((t) => C.MOVES.get(t)), htm: seq.length, mask, requestedMask: combo.reduce((m, s) => m | (1 << s), 0) };
          out.push(candidate);
          options.onCandidate?.(candidate);
          found++;
        }
        if ((frameMask & (options.endFrames ?? 0xffffff)) && !options.continuePastGoal) return;
      }
      if (g >= limit) return;
      for (let i = 0; i < FACE_TOKENS.length; i++) {
        const f = FACE_TOKENS[i][0];
        if (faces && !faces.has(f)) continue;
        if (f === prevFace) continue;
        const nextFrames = options.advanceFrames ? options.advanceFrames(frameMask, FACE_TOKENS[i]) : frameMask;
        if (!nextFrames) continue;
        const nx = C.cloneState(st);
        C.applyMove(nx, FACE_MV[i]);
        seq.push(FACE_TOKENS[i]);
        dfs(nx, g + 1, limit, f, nextFrames);
        seq.pop();
        if (stoppedByTime || found >= depthCap || nodes >= nodeLimit) return;
      }
    };
    let start = c0;
    for (const sl of combo) start = Math.max(start, pairH(root, sl, dists[sl]));
    let lastDepth = start - 1;
    for (let lim = Math.max(start, options.minDepth ?? 0); lim <= (maxDepth ?? start + maxExtra) && found < perCombo && nodes < nodeLimit && !stoppedByTime; lim++) {
      lastDepth = lim;
      depthCap = maxDepth == null || !diversifyDepth ? perCombo : Math.min(perCombo, found + 1);
      dfs(C.cloneState(root), 0, lim, -1);
    }
    if (diagnostics) diagnostics.push({ mask: combo.reduce((m, s) => m | (1 << s), 0), nodes, nodeLimit, found, lastDepth, stopped: stoppedByTime ? 'time' : nodes >= nodeLimit ? 'nodes' : found >= perCombo ? 'candidates' : 'depth' });
  }
  return out;
}
// Fixed-depth counterpart of enumerateXCrosses. Uses the same joint bounds
// and move order so resuming does not trade useful coverage for weaker IDA*.
export function createFacePreSolveCursor(root, opts = {}) {
  const slots = opts.slots || [], depth = opts.depth ?? 0;
  const dists = slots.map(s => pairDistTable(s));
  const joint = slots.length >= 2 ? slots.map(s => [jointTable(s, 0), jointTable(s, 1)]) : [];
  const path = [], stack = [{ st: C.cloneState(root), g: 0, previous: '', mask: opts.initialFrames ?? 0xffffff, entered: false, next: 0 }];
  const cursor = { nodes: 0, solutions: 0, done: false,
    step(nodeBudget = 4096, onCandidate, deadline = Infinity, shouldYield = null) {
      let work = 0;
      const pop = () => { stack.pop(); if (path.length) path.pop(); };
      while (stack.length && work < nodeBudget) {
        if (shouldYield?.() || ((work & 127) === 0 && performance.now() >= deadline)) break;
        const cur = stack.at(-1);
        if (!cur.entered) {
          cur.entered = true; cursor.nodes++; work++;
          let h = crossDist(cur.st);
          for (let i = 0; i < slots.length; i++) {
            h = Math.max(h, pairH(cur.st, slots[i], dists[i]));
            for (const table of joint[i] || []) h = Math.max(h, jointH(cur.st, table));
          }
          if (h == null || h > depth - cur.g) { pop(); continue; }
          if (h === 0) {
            const legal = cur.mask & (opts.endFrames ?? 0xffffff);
            if (cur.g === depth && legal) {
              cursor.solutions++;
              onCandidate?.({ moves: path.slice(), normalizedState: C.cloneState(cur.st), htm: depth });
            }
            if (legal && !opts.continuePastGoal) { pop(); continue; }
          }
          if (cur.g >= depth) { pop(); continue; }
        }
        let advanced = false;
        while (cur.next < FACE_TOKENS.length) {
          const i = cur.next++, token = FACE_TOKENS[i];
          if (token[0] === cur.previous || (opts.faces && !opts.faces.has(token[0]))) continue;
          const mask = opts.advanceFrames ? opts.advanceFrames(cur.mask, token) : cur.mask;
          if (!mask) continue;
          path.push(token);
          stack.push({ st: C.applyMove(C.cloneState(cur.st), FACE_MV[i]), g: cur.g + 1,
            previous: token[0], mask, entered: false, next: 0 });
          advanced = true; break;
        }
        if (!advanced) pop();
      }
      cursor.done = !stack.length;
      return { nodes: work, done: cursor.done };
    },
    get stackDepth() { return stack.length; },
  };
  return cursor;
}
// ---------- finish: ZBLS + ZBLL ----------
const ZB_LL_STAGES = new Set(['ZBLL', 'OLL', 'PLL', 'COLL', 'OLLCP', '1LLL']);
function zblsTotalHeuristic(st, dists) {
  let h = crossDist(st) ?? 9;
  for (let s = 0; s < 4; s++) h = Math.max(h, pairH(st, s, dists[s]));
  return Math.max(h, olsPatterns().eo.get(olsEdgeKey(st)) ?? 9);
}
// Extreme-mode only: score a non-table ZBLS by its complete suffix, so a
// slightly longer/different ZBLS that leads to a short ZBLL or LL skip wins.
// The normal table path is always evaluated first; this only runs in the
// continuous session and only for terminal states whose table suffix is long.
function zblsTotalSearch(st, slot, steps, tables, o) {
  const prefixHtm = htmOf(steps.flatMap(s => s.alg.split(/\s+/).filter(Boolean)));
  const dists = [0, 1, 2, 3].map(s => pairDistTable(s));
  const moves = [];
  for (let i = 0; i < FACE_TOKENS.length; i++) if (!o.faces || o.faces.has(FACE_TOKENS[i][0])) moves.push(i);
  const maxDepth = Math.min(14, o.zbMaxDepth ?? 12);
  const budget = o.zbNodeBudget ?? 300000;
  const deadline = performance.now() + (o.zbMs ?? 800);
  const getBest = o.zbBestHtm || (() => Infinity);
  const path = [];
  let nodes = 0, best = null, timedOut = false;
  const dfs = (cur, g, limit, previous) => {
    if (nodes >= budget) return;
    nodes++;
    if ((nodes & 511) === 0 && performance.now() > deadline) { timedOut = true; nodes = budget; return; }
    if (prefixHtm + g >= (best?.htm ?? getBest())) return;
    if (g + zblsTotalHeuristic(cur, dists) > limit) return;
    if (g > 0 && f2lDone(cur) && eoDone(cur)) {
      const zsteps = steps.concat([{ stage: 'ZBLS', slot: SLOTS[slot].name, caseId: '全场搜索', alg: path.join(' ') }]);
      const fin = finishLL({ st: cur, steps: zsteps }, tables, o);
      if (fin && (!best || fin.htm < best.htm)) best = fin;
      return;
    }
    if (g >= limit) return;
    for (const m of moves) {
      const token = FACE_TOKENS[m], face = token[0];
      if (face === previous) continue;
      const next = C.cloneState(cur);
      C.applyMove(next, C.MOVES.get(token));
      path.push(token);
      dfs(next, g + 1, limit, face);
      path.pop();
      if (nodes >= budget || timedOut) return;
    }
  };
  for (let limit = zblsTotalHeuristic(st, dists); limit <= maxDepth; limit++) {
    if (prefixHtm + limit >= (best?.htm ?? getBest())) break;
    dfs(C.cloneState(st), 0, limit, -1);
    if (nodes >= budget || timedOut) break;
  }
  return { candidate: best, nodes, timedOut };
}
function finish(node, slot, tables, o) {
  if (o.zbTotal && o.zbTop !== false) {
    const base = finish(node, slot, tables, { ...o, zbTotal: false, zbTop: false });
    const stats = o.zbStats;
    if (!stats) return base;
    if (stats.searches >= (o.zbSearchLimit ?? 24) || stats.nodes >= (o.zbTotalNodeLimit ?? 4800000)) return base;
    const zblsIndex = base ? base.steps.findIndex(s => s.stage === 'ZBLS') : -1;
    const suffix = zblsIndex >= 0 ? base.steps.slice(zblsIndex + 1) : [];
    // A table path that already skips the last layer needs no alternate ZBLS.
    if (base && !suffix.some(s => ZB_LL_STAGES.has(s.stage))) return base;
    const suffixHtm = htmOf(suffix.flatMap(s => s.alg.split(/\s+/).filter(Boolean)));
    if (base && suffixHtm < (o.zbSuffixThreshold ?? 6)) return base;
    const prefixHtm = htmOf(node.steps.flatMap(s => s.alg.split(/\s+/).filter(Boolean)));
    if (base && prefixHtm + 1 >= base.htm) return base;
    const key = `${C.stateKey(node.st)}|${slot}`;
    if (o.zbCache?.has(key)) {
      const alg = o.zbCache.get(key);
      if (alg) {
        const st = C.applyAlg(C.cloneState(node.st), alg);
        const fin = finishLL({ st, steps: node.steps.concat([{ stage: 'ZBLS', slot: SLOTS[slot].name, caseId: '全场搜索', alg }]) }, tables, o);
        if (fin && (!base || fin.htm < base.htm)) return fin;
      }
      return base;
    }
    const result = zblsTotalSearch(node.st, slot, node.steps, tables, {
      ...o, zbBestHtm: () => Math.min(o.control?.bestHtm ?? Infinity, base?.htm ?? Infinity),
    });
    stats.searches++;
    stats.nodes += result.nodes;
    const foundZbls = result.candidate?.steps.find(s => s.stage === 'ZBLS')?.alg || null;
    if (o.zbCache) {
      if (o.zbCache.size >= 512) o.zbCache.delete(o.zbCache.keys().next().value);
      o.zbCache.set(key, foundZbls);
    }
    if (result.candidate && (!base || result.candidate.htm < base.htm)) {
      stats.hits++;
      result.candidate.zbTotal = true;
      return result.candidate;
    }
    return base;
  }
  if (slot !== 0 && slot !== 1) {
    // Turn the actual cube to bring a back slot to the front; use the original
    // FR/FL algorithms, without constructing mirrored BL/BR formulas.
    let best = null;
    for (const [r, rotation] of [[1, 'y'], [2, 'y2'], [3, "y'"]]) {
      const target = (slot + r) % 4;
      if (target > 1) continue;
      const local = finish({ st: C.reframe(node.st, rotation), steps: [] }, target, tables, o);
      if (!local || !local.steps.length) continue;
      const ending = local.steps.map(s => ({ ...s }));
      ending[0].alg = `${rotation} ${ending[0].alg}`;
      ending[0].slot = SLOTS[slot].name;
      ending[ending.length - 1].alg += ` ${C.invertAlg(rotation)}`;
      const candidate = assess(node.steps.concat(ending), o);
      if (!candidate) continue;
      const check = C.cloneState(node.st);
      for (const step of ending) C.applyAlg(check, step.alg);
      if (!C.isSolved(check)) continue;
      if (!best || candidate.val < best.val) best = candidate;
    }
    return best;
  }
  const zlib = tables.zbls[slot];
  let best = null;
  for (const pre of U_TOKENS) {
    if (pre && o.faces && !o.faces.has('U')) continue;
    const st1 = C.cloneState(node.st);
    if (pre) applyTokens(st1, [C.MOVES.get(pre)]);
    const cands = [...(zlib.get(zblsKey(st1, slot)) || [])];
    if (o.compute && pairH(st1, slot, pairDistTable(slot)) <= 4) {
      for (const m of genMacros(st1, slot, 15 ^ (1 << slot), o, 12)) {
        if (m.htm <= 4) cands.push({ ...m, caseId: '现场搜索' });
      }
    }
    if (globalThis.__ZBDBG2 && cands) globalThis.__zstats.key++;
    const seen = new Set();
    for (const z of cands.flatMap(m => [m, ...insertionAlternatives(m, o)]).flatMap(m => [m, ...rotationExchangeVariants(m, o)]).flatMap(m => [m, ...ergonomicVariants(m, o)])) {
      if (seen.has(z.alg)) continue;
      seen.add(z.alg);
      if (!allowedMacro(z, o)) continue;
      const st2 = C.cloneState(st1);
      applyTokens(st2, z.toks);
      if (!f2lDone(st2) || !eoDone(st2)) continue;
      if (globalThis.__ZBDBG2) globalThis.__zstats.f2l++;
      if (C.isSolved(st2)) {
        const steps = node.steps.concat([{ stage: 'ZBLS', slot: SLOTS[slot].name, caseId: z.caseId, alg: (pre ? pre + ' ' : '') + z.alg }]);
        const candidate = assess(steps, o);
        if (candidate && (!best || candidate.val < best.val)) best = candidate;
        continue;
      }
      let bestZbll = null, bestZbllPreference = Infinity;
      for (const pre2 of U_TOKENS) {
        if (pre2 && o.faces && !o.faces.has('U')) continue;
        const st3 = C.cloneState(st2);
        if (pre2) applyTokens(st3, [C.MOVES.get(pre2)]);
        if (C.isSolved(st3)) {
          const steps = node.steps.concat([
            { stage: 'ZBLS', slot: SLOTS[slot].name, caseId: z.caseId, alg: (pre ? pre + ' ' : '') + z.alg },
            ...(pre2 ? [{ stage: 'AUF', alg: pre2 }] : []),
          ]);
          const candidate = assess(steps, o);
          if (candidate && (!best || candidate.val < best.val)) best = candidate;
          continue;
        }
        const zl = zbllForState(st3, tables);
        if (zl && globalThis.__ZBDBG2) globalThis.__zstats.zbll++;
        if (!zl) continue;
        let selectedPreference = null;
        for (const l of zl) {
          if (selectedPreference !== null && l.preference !== selectedPreference) break;
          const form = completeFormOrOriginal(l, st3);
          if (!allowedMacro(form, o)) continue;
          const st4 = C.cloneState(st3);
          applyTokens(st4, form.toks);
          if (!isSolvedUpToRotation(st4)) continue;
          const zAlg = pre ? `${pre} ${z.alg}` : z.alg;
          const lAlg = [pre2, form.alg].filter(Boolean).join(' ');
          const steps = node.steps.concat([
            { stage: 'ZBLS', slot: SLOTS[slot].name, caseId: z.caseId, alg: zAlg },
            { stage: 'ZBLL', caseId: l.caseId, ...zbllClass(l.caseId), selection: zbllSelection(l), alg: lAlg },
          ], form.post ? [{ stage: 'AUF', alg: form.post }] : []);
          const candidate = assess(steps, o);
          if (candidate) {
            selectedPreference = l.preference;
            if (l.preference < bestZbllPreference || (l.preference === bestZbllPreference && (!bestZbll || candidate.val < bestZbll.val))) {
              bestZbllPreference = l.preference;
              bestZbll = candidate;
            }
          }
        }
      }
      if (bestZbll && (!best || bestZbll.val < best.val)) best = bestZbll;
    }
  }
  return best || computeZbls(node, slot, tables, o);
}

// Fallback for an uncovered sheet case: insert the last pair without
// disturbing the other slots, then orient the top edges while preserving F2L.
// The concatenated sequence is still a ZBLS step and is verified before use.
function computeZbls(node, slot, tables, o) {
  const mask = 15 ^ (1 << slot);
  const candidates = lookupMacros(node.st, slot, tables, o)
    .concat(genMacros(node.st, slot, mask, o, 6).filter(m => allowedMacro(m, o)))
    .sort((a, b) => a.htm - b.htm).slice(0, 24);
  const orientationAlgs = ["F R U R' U' F'", "F U R U' R' F'"];
  let best = null;
  for (const candidate of candidates) {
    const first = applyTokens(C.cloneState(node.st), candidate.toks);
    if (!f2lDone(first)) continue;
    const queue = [{ st: first, alg: candidate.alg, depth: 0 }], seen = new Set();
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i], k = C.stateKey(cur.st);
      if (seen.has(k)) continue;
      seen.add(k);
      if (eoDone(cur.st)) {
        const steps = node.steps.concat([{ stage: 'ZBLS', slot: SLOTS[slot].name, caseId: '计算', alg: cur.alg }]);
        const result = finishLL({ st: cur.st, steps }, tables, o);
        if (result && (!best || result.val < best.val)) best = result;
        continue;
      }
      if (cur.depth === 2) continue;
      for (const pre of U_TOKENS) for (const orient of orientationAlgs) {
        const alg = [pre, orient].filter(Boolean).join(' ');
        const toks = alg.split(' ');
        if (o.faces && toks.some(t => !o.faces.has(t[0]))) continue;
        const next = C.applyAlg(C.cloneState(cur.st), alg);
        if (f2lDone(next)) queue.push({ st: next, alg: `${cur.alg} ${alg}`.trim(), depth: cur.depth + 1 });
      }
    }
  }
  return best;
}

// ---------- move cancellation ----------
const POW_OF = (t) => (t.endsWith("'") ? 3 : t.endsWith('2') ? 2 : 1);
export function cleanAlg(tokens) {
  const out = [];
  for (const t of tokens) {
    const f = t[0];
    if (out.length && out[out.length - 1][0] === f) {
      const p = (POW_OF(out[out.length - 1]) + POW_OF(t)) % 4;
      out.pop();
      if (p) out.push(f + ['', '', '2', "'"][p]);
    } else out.push(t);
  }
  return out;
}
export function cleanSteps(steps) {
  const out = steps.map(s => ({ ...s, alg: cleanAlg(s.alg.split(' ').filter(Boolean)).join(' ') })).filter(s => s.alg);
  for (let i = 0; i + 1 < out.length; i++) {
    const left = out[i].alg.split(' '), right = out[i + 1].alg.split(' ');
    if (!left.length || !right.length || !isRot(left[left.length - 1]) || left[left.length - 1][0] !== right[0][0]) continue;
    const merged = cleanAlg([left.pop(), right.shift()]);
    out[i].alg = left.join(' ');
    out[i + 1].alg = merged.concat(right).join(' ');
  }
  const result = [];
  for (const step of out.filter(s => s.alg)) {
    const tokens = step.alg.split(' ');
    // A closing regrip can be shown as its own step after the completed stage.
    // This retains ergonomic y ... y' variants without hiding either rotation.
    if (rotCount(tokens) === 2 && isRot(tokens[tokens.length - 1])) {
      const rotation = tokens.pop();
      result.push({ ...step, alg: tokens.join(' ') });
      result.push({ stage: '转体', alg: rotation });
    } else result.push(step);
  }
  return result;
}

export function humanPenalty(steps) {
  let cost = 0, lastSlot = null;
  for (const step of steps) {
    if (step.stage === '转体') { cost += 0.3 * rotCount(step.alg.split(/\s+/).filter(Boolean)); continue; }
    if (!step.stage.endsWith('Cross') && step.stage !== 'F2L' && step.stage !== 'ZBLS') continue;
    if (step.stage === 'F2L' || step.stage === 'ZBLS') {
      const slot = SLOTS.findIndex(s => s.name === step.slot);
      if (slot >= 0 && lastSlot != null && (slot + 2) % 4 === lastSlot) cost += 1;
      if (slot >= 0) lastSlot = slot;
    }
    if (step.stage === 'F2L' && step.newPairs > 1) cost -= (step.newPairs - 1) * 1.0;
    const tokens = step.alg.split(/\s+/).filter(Boolean);
    for(let i=0;i+2<tokens.length;i++) if(tokens[i]==='L'&&/^F(?:'|2)?$/.test(tokens[i+1])&&tokens[i+2]==="L'") cost+=4;
    const pureSideUp = tokens.length > 0 && tokens.every(t => 'UuFfBb'.includes(t[0]));
    let side = 0, up = false;
    const flush = () => { if (up && side >= (pureSideUp ? 1 : 2)) cost += side * 4; side = 0; up = false; };
    for (const t of tokens) {
      if ('UuFfBb'.includes(t[0])) { if ('FfBb'.includes(t[0])) side++; else up = true; }
      else flush();
      if ('MES'.includes(t[0])) cost += 3;
      else if ('BD'.includes(t[0])) cost += 0.35;
      else if (isRot(t)) cost += 0.3;
    }
    flush();
  }
  return cost;
}

// Objective-aware score. 'htm' and 'mcc' are strict lexicographic orders
// (penalty is only a tie-breaker); 'ergo' keeps the legacy weighted score.
function scoreOf(o, htm, mcc, penalty = 0) {
  const objective = o.objective || 'ergo';
  if (objective === 'mcc') return mcc * 1e6 + htm * 1e3 + penalty;
  if (objective === 'htm') return htm * 1e6 + mcc * 1e3 + penalty;
  return (1 - (o.wMcc || 0)) * htm + (o.wMcc || 0) * mcc + penalty;
}

function assess(steps, o) {
  steps = cleanSteps(steps);
  if (steps.some(s => stageRotationLimited(s) && rotCount(s.alg.split(/\s+/).filter(Boolean)) > 1)) return null;
  const alg = steps.map(s => s.alg).filter(Boolean).join(' ');
  const toks = alg.split(/\s+/).filter(Boolean);
  const htm = htmOf(toks), rot = rotCount(toks);
  if (rot > o.maxRot || (o.maxHtm && htm > o.maxHtm)) return null;
  if (o.faces && toks.some(t => !isRot(t) && !o.faces.has(t[0]))) return null;
  const mcc = toks.length ? mccOf(alg, toks) : 0;
  const penalty = o.ergo ? humanPenalty(steps) : 0;
  const val = scoreOf(o, htm, mcc, penalty);
  return { steps, htm, rot, mcc, penalty, val, score: val };
}

const PLAN_KEYS = new WeakMap();
// Compare the physical path in a color-fixed frame. Free inspection and slot
// names in the displayed grip are notation, not different solution plans.
// Normalize top AUF at boundaries and ignore standalone regrips so moving an
// AUF/regrip between displayed steps cannot fill the candidate list either.
export function solutionPlanKey(scramble, result) {
  const color = result.color || '';
  const fingerprint = `${color}|${result.inspection || ''}|${result.steps.map(s => `${s.stage}:${s.alg}`).join('|')}`;
  const cached = PLAN_KEYS.get(result);
  if (cached?.scramble === scramble && cached.fingerprint === fingerprint) return cached.key;
  const st = C.applyAlg(C.solvedState(), scramble);
  if (result.inspection) C.applyAlg(st, result.inspection);
  let physical = [scramble, result.inspection].filter(Boolean).join(' ');
  const stages = [];
  for (const step of result.steps) {
    C.applyAlg(st, step.alg);
    physical = [physical, step.alg].filter(Boolean).join(' ');
    if (htmOf(step.alg.split(/\s+/).filter(Boolean)) === 0) continue;
    const correction = correctCenterOrientation(physical).slice(physical.length).trim();
    let normalized = C.applyAlg(C.cloneState(st), correction);
    if (Object.hasOwn(PLAN_COLOR_ROT, color)) normalized = reframePlanState(normalized, PLAN_COLOR_ROT[color]);
    let state = C.stateKey(normalized);
    if (Object.hasOwn(PLAN_COLOR_ROT, color)) for (const auf of ['U', 'U2', "U'"]) {
      const key = C.stateKey(C.applyAlg(C.cloneState(normalized), auf));
      if (key < state) state = key;
    }
    if (step.stage === 'AUF' && stages.length) stages.at(-1).state = state;
    else stages.push({ stage: step.stage, state });
  }
  const key = JSON.stringify([color, stages]);
  PLAN_KEYS.set(result, { scramble, fingerprint, key });
  return key;
}

// Keep different intermediate states, not just different strings or grips.
export function deduplicateSolutions(scramble, results, limit = Infinity) {
  const bare = result => { const { equivalents, ...plain } = result; return plain; };
  const expanded = results.flatMap(r => [r, ...(r.equivalents || []).map(bare)]);
  const sorted = expanded.sort((a, b) => a.objective || b.objective ? compareResults(a, b) : a.score - b.score || a.htm - b.htm);
  const kept = [], signatures = new Map();
  for (const result of sorted) {
    const signature = solutionPlanKey(scramble, result);
    const representative = signatures.get(signature);
    if (!representative) {
      // Keep the original representative object for callers holding it live.
      result.equivalents = [];
      kept.push(result);
      signatures.set(signature, result);
    } else if (representative.equivalents.length < 2) {
      const execution = r => r.steps.map(s => s.alg).join(' ');
      const alg = execution(result);
      if (alg !== execution(representative) && !representative.equivalents.some(r => execution(r) === alg)) representative.equivalents.push(bare(result));
    }
  }
  return kept.slice(0, limit);
}

// ---------- main ----------
const COLOR_ROT = { U: 'x2', D: '', F: "x'", B: 'x', R: 'z', L: "z'" };
// Exact pre-solve roots are deterministic for a given root/options; cache them
// so switching between fixed and automatic pre-solve modes reuses the same set.
const EXACT_ROOT_CACHE = new Map();
export function solveWithColor(scramble, tables, color, opts = {}) {
  return solveManyWithColor(scramble, tables, color, { ...opts, resultCount: 1 })[0] || null;
}
export function solveManyWithColor(scramble, tables, color, opts = {}) {
  if (opts.engine === 'target-aware') return solveTargetAware(scramble, tables, color, opts).results;
  if (!Object.hasOwn(COLOR_ROT, color)) throw new Error('unknown bottom color: ' + color);
  const rot = COLOR_ROT[color];
  let st = C.applyAlg(C.solvedState(), scramble);
  if (rot) st = C.reframe(st, rot);
  const unique = new Map();
  const accept = res => {
    const alg = res.steps.map(s => s.alg).join(' ');
    const state = C.applyAlg(C.cloneState(st), alg);
    const physical = [scramble, rot, alg, C.invertAlg(rot)].filter(Boolean).join(' ');
    if (opts.target === 'cross') {
      if (!centersSolved(physical) || !crossDone(state) || SLOTS.filter(s => pairSolved(state, s)).length < (opts.xcross || 0)) return;
    } else if (opts.target === 'f2l') {
      if (!centersSolved(physical) || !f2lDone(state)) return;
    } else if (!solvedUpToRotation(physical)) return;
    res.inspection = rot;
    const key = `${rot}|${alg}`;
    if (!unique.has(key) || res.score < unique.get(key).score) {
      unique.set(key, res);
      if (opts.onCandidate) opts.onCandidate(res);
    }
  };
  solveFromState(st, tables, { ...opts, onResult: accept });
  return deduplicateSolutions(scramble, [...unique.values()], Math.max(1, opts.resultCount || 1));
}
export function solve(scramble, tables, opts = {}) {
  return solveFromState(C.applyAlg(C.solvedState(), scramble), tables, opts);
}
export function solveFromState(root, tables, opts = {}) {
  const o = {
    beam: 24, macroPerState: 4, crossCand: 4, crossSlack: 1, zblsPerState: 6,
    maxRot: 99, maxHtm: 0, faces: null, ergo: true, lookahead: 0.35, xcross: 0,
    compute: true, genPerState: 3, wMcc: 0, objective: 'ergo', ...opts,
  };
  if (o.resultCount > 1) o.crossCand = Math.max(o.crossCand, Math.min(60, o.resultCount * 3));
  buildCrossTable();
  for (let s0 = 0; s0 < 4; s0++) pairDistTable(s0);
  // Search the face-turn representation as a proxy; completed roots are
  // transformed and checked against the user's actual move set below.
  let searchFaces = o.faces;
  if (o.faces && o.faces.has('r') && (o.maxRot >= 1 || o.faces.has('F'))) {
    searchFaces = new Set(o.faces);
    searchFaces.add('L');
    if (o.faces.has('F')) searchFaces.add('U');
  }
  const directLimit = Math.max(4, Math.min(6, o.crossCand));
  const chooseDirect = (items, limit) => {
    if (!o.preContinueToDepth || items.length <= limit) return items.slice(0, limit);
    const chosen = items.slice(0, Math.ceil(limit / 2));
    const depths = new Set(chosen.map(r => r.htm));
    for (const candidate of [...items].sort((a, b) => b.htm - a.htm)) {
      if (chosen.length >= limit) break;
      if (!depths.has(candidate.htm)) { chosen.push(candidate); depths.add(candidate.htm); }
    }
    for (const candidate of items) if (chosen.length < limit && !chosen.includes(candidate)) chosen.push(candidate);
    return chosen;
  };
  let roots;
  const directSearch = (k, maxDepth) => o.directWidePrepared?.k === k ? o.directWidePrepared : enumerateWidePreSolve(root, { k, faces: o.faces, maxDepth, maxRot: o.maxRot, nodeLimit: o.preSearchNodes || 150000, maxResults: Math.max(o.crossCand, 12), allFrames: true, searchBeyondCandidates: !!o.preContinueToDepth });
  const exactSearch = o.useExactPreSolve !== false;
  const EXACT_COMBOS = [[], [[0], [1], [2], [3]], [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]];
  const exactRoots = k => {
    if (!exactSearch || k > 2) return [];
    const tokens = ALL_TOKENS.filter(t => !o.faces || o.faces.has(t[0]));
    const maxDepth = o.preMaxDepth > 0 ? o.preMaxDepth : 6 + 3 * k;
    const cacheKey = `${C.stateKey(root)}|${k}|${o.faces ? [...o.faces].sort().join('') : '*'}|${maxDepth}|${o.maxRot}|${o.maxHtm}|${o.objective || 'ergo'}`;
    if (EXACT_ROOT_CACHE.has(cacheKey)) return EXACT_ROOT_CACHE.get(cacheKey).map(r => ({ ...r, toks: r.toks.slice(), marked: undefined, markedMode: undefined, rootPriority: undefined }));
    const out = [];
    const exactDeadline = performance.now() + 1200;
    const combos = EXACT_COMBOS[k];
    for (let ci = 0; ci < combos.length; ci++) {
      const remaining = exactDeadline - performance.now();
      if (remaining <= 40) break;
      const budget = Math.max(60, remaining / (combos.length - ci));
      const res = searchPreSolveCombo(root, {
        k, slots: combos[ci], moves: tokens, maxDepth, maxRot: 0, maxHtm: o.maxHtm,
        objective: o.objective === 'mcc' ? 'mcc' : 'htm', mode: 'htm',
        maxResults: 24, maxCandidates: 300, nodeLimit: 2_000_000, deadlineMs: budget,
        collect: true, stopAtFirstDepth: true,
      });
      for (const c of res.results) {
        const ending = c.ending;
        const alg = [c.moves.join(' '), ending].filter(Boolean).join(' ');
        const toks = [...c.moves, ...(ending ? ending.split(/\s+/).filter(Boolean) : [])].map(t => C.MOVES.get(t));
        out.push({ alg, toks, htm: c.htm, mask: c.mask, crossKind: k, exact: true, provedOptimal: res.diagnostics.provedOptimal });
      }
    }
    if (o.diagnostics) o.diagnostics.push({ kind: 'exact', k, roots: out.length });
    EXACT_ROOT_CACHE.set(cacheKey, out);
    if (EXACT_ROOT_CACHE.size > 48) EXACT_ROOT_CACHE.delete(EXACT_ROOT_CACHE.keys().next().value);
    return out;
  };
  const xcrossRoots = (k, markedMode = o.xcrossMarked) => {
    // selecting XC is a promise: every root must already have cross + n pairs solved
    const maxDepth = o.preMaxDepth > 0 ? o.preMaxDepth : 6 + 3 * k;
    const legacyStats = [];
    const faceStarted = performance.now();
    let selected = o.preSearchOnly ? [] : enumerateXCrosses(root, searchFaces, k, o.preContinueToDepth && !markedMode ? maxDepth + 1 : k >= 3 ? 4 : 12, 0, o.preSolveNodeBudgets?.[k] ?? null, maxDepth, !markedMode, legacyStats);
    if (o.diagnostics && !o.preSearchOnly) o.diagnostics.push({ kind: 'face', k, maxDepth, elapsedMs: Math.round(performance.now() - faceStarted), combos: legacyStats });
    if (o.directWide && k <= 2) {
      const result = directSearch(k, maxDepth);
      selected.push(...result.roots);
      if (o.diagnostics) o.diagnostics.push({ kind: 'wide', k, ...result.diagnostics, maxEvaluation: o.preSearchOnly ? directLimit : null });
    }
    if (k <= 2) {
      const exact = exactRoots(k);
      for (const cr of exact) if (!selected.some(x => x.alg === cr.alg)) selected.push(cr);
    }
    if (k <= 2) for (const cr of selected) {
      const st = applyTokens(C.cloneState(root), cr.toks);
      let mask = 0, bonus = 0;
      for (let s = 0; s < 4; s++) if (pairSolved(st, SLOTS[s])) mask |= 1 << s;
      for (let s = 0; s < 4; s++) if (!(mask & (1 << s)) && pairH(st, s, pairDistTable(s)) <= 3 && hasThreeMovePair(st, s, mask, o.faces, pairDistTable(s))) bonus++;
      const handCost = o.ergo ? Math.min(3, humanPenalty([{ stage: `${'X'.repeat(k)}Cross`, alg: cr.alg }]) * 0.4) : 0;
      const diagonalCost = o.ergo && k === 2 && (cr.mask === 0b0101 || cr.mask === 0b1010) ? 1 : 0;
      cr.rootPriority = cr.htm + handCost + diagonalCost - Math.min(3, bonus * 1.5);
    }
    selected.sort((a, b) => (a.rootPriority ?? a.htm) - (b.rootPriority ?? b.htm) || a.htm - b.htm);
    if (!selected.length) return [];
    const offset = ((o.rootOffset || 0) % selected.length + selected.length) % selected.length;
    const ordered = selected.slice(offset).concat(selected.slice(0, offset));
    const limit = o.preSearchOnly ? directLimit : Math.max(o.crossCand, 6) + 6;
    const chosen = o.preSearchOnly ? chooseDirect(ordered, limit) : ordered.slice(0, limit);
    // Reserve some slots for physically different wide/slice search results;
    // otherwise a short face-only prefix can discard the entire new search.
    if (o.directWide && ordered.some(r => r.directWide || r.exact)) {
      const reserved = ordered.filter(r => r.directWide || r.exact).slice(0, Math.max(1, Math.floor(limit / 3)));
      for (const candidate of reserved) if (!chosen.includes(candidate)) {
        const replace = chosen.findLastIndex(r => !r.directWide && !r.exact);
        if (replace < 0) break;
        chosen[replace] = candidate;
      }
    }
    return chosen.map(cr => ({ ...cr, crossKind: k, markedMode }));
  };
  if (o.xcross > 0) {
    roots = xcrossRoots(o.xcross);
    if (!roots.length) return null;
  } else {
    const crossLimit = o.preMaxDepth > 0 ? o.preMaxDepth : crossDist(root) + o.crossSlack;
    const crossStats = [];
    const faceStarted = performance.now();
    const crosses = o.preSearchOnly ? [] : enumerateCrosses(root, crossLimit, 90, searchFaces, crossStats).map((c) => ({ ...c, mask: 0 }));
    if (o.diagnostics && !o.preSearchOnly) o.diagnostics.push({ kind: 'face', k: 0, maxDepth: crossLimit, elapsedMs: Math.round(performance.now() - faceStarted), combos: crossStats });
    crosses.sort((a, b) => a.htm - b.htm);
    const offset = crosses.length ? ((o.rootOffset || 0) % crosses.length + crosses.length) % crosses.length : 0;
    const rotated = crosses.slice(offset).concat(crosses.slice(0, offset));
    roots = rotated.slice(0, o.crossCand);
    if (o.directWide) {
      const result = directSearch(0, o.preMaxDepth > 0 ? o.preMaxDepth : 8);
      const ordered = [...result.roots].sort((a, b) => a.htm - b.htm);
      roots.push(...(o.preSearchOnly ? chooseDirect(ordered, directLimit) : ordered));
      if (o.diagnostics) o.diagnostics.push({ kind: 'wide', k: 0, ...result.diagnostics, maxEvaluation: o.preSearchOnly ? directLimit : null });
    }
    if (!offset && o.crossCand > 1 && roots.length && crosses.some(c => c.htm > roots[0].htm)) {
      const longer = crosses.find(c => c.htm > roots[0].htm);
      if (!roots.includes(longer)) roots[roots.length - 1] = longer;
    }
    if (o.xcross === -1) {
      for (const k of [1, 2]) {
        roots.push(...xcrossRoots(k));
        if (k === 1) roots.push(...xcrossRoots(1, true));
      }
      if (o.includeDeepPreSolve) for (const k of [3, 4]) roots.push(...xcrossRoots(k));
    }
  }
  // The pre-solve must finish with the target color on D; a trailing x/y/z
  // after the cross is not allowed (a leading inspection rotation is fine).
  const endsWithRotation = cr => {
    const toks = cr.alg.split(/\s+/).filter(Boolean);
    return toks.length > 0 && isRot(toks[toks.length - 1]);
  };
  roots = roots.filter(cr => !endsWithRotation(cr));
  if (o.ergo) roots = roots.flatMap(root => root.directWide ? [root] : [root, ...ergonomicVariants(root, o)]);
  const rootVariantBudget = new Map();
  roots = roots.flatMap(cr => {
    if (cr.directWide) return [cr];
    const kind = cr.crossKind ?? 0;
    const used = rootVariantBudget.get(kind) ?? 0;
    if (!o.faces && used >= 2) return [cr];
    const variants = rotationExchangeVariants(cr, o);
    const limit = o.faces ? variants.length : Math.min(variants.length, 2 - used);
    rootVariantBudget.set(kind, used + limit);
    return [cr, ...variants.slice(0, limit)];
  }).filter(cr =>
    !o.faces || cr.alg.split(/\s+/).filter(Boolean).every(t => isRot(t) || o.faces.has(t[0])));
  // Variants may reintroduce a trailing rotation; enforce the rule again.
  roots = roots.filter(cr => !endsWithRotation(cr));
  let best = null;
  for (const cr of roots) {
    const st0 = applyTokens(C.cloneState(root), cr.toks);
    if (o.xcrossMarked || cr.markedMode) {
      if ((cr.crossKind ?? o.xcross) !== 1) continue;
      cr.marked = findMarkedPair(st0, o.faces, o.maxRot - rotCount(cr.alg.split(/\s+/).filter(Boolean)), tables, o.ergo);
      if (!cr.marked) continue;
    }
    const stage = cr.mask ? `${'X'.repeat(cr.crossKind ?? o.xcross)}Cross` : 'Cross';
    if (cr.directWide) {
      const tokens = cr.alg.split(/\s+/).filter(Boolean), before = [], after = [];
      while (tokens.length && isRot(tokens[0])) before.push({ stage: '转体', alg: tokens.shift() });
      while (tokens.length && isRot(tokens[tokens.length - 1])) after.unshift({ stage: '转体', alg: tokens.pop() });
      cr.rootSteps = before.concat(tokens.length ? [{ stage, alg: tokens.join(' ') }] : [], after);
    }
    const completions = [];
    const res = o.target === 'cross' ? assess(cr.rootSteps || [{ stage, alg: cr.alg }], o) : beamF2L(st0, cr, tables, o.resultCount > 1 ? { ...o, onBeamResult: candidate => completions.push(candidate) } : o);
    if (!res && !completions.length) continue;
    if (!completions.length) completions.push(res);
    for (const res of completions) {
    if (o.target === 'cross') {
      let mask = 0;
      for (let s = 0; s < 4; s++) if (pairSolved(st0, SLOTS[s])) mask |= 1 << s;
      res.planningBonus = 0;
      for (let s = 0; s < 4; s++) if (!(mask & (1 << s))) {
        const dist = pairDistTable(s);
        if (pairH(st0, s, dist) <= 3 && hasThreeMovePair(st0, s, mask, o.faces, dist)) res.planningBonus += 1.5;
      }
    }
    res.steps = cleanSteps(res.steps);
    if (res.steps.some(s => stageRotationLimited(s) && rotCount(s.alg.split(/\s+/).filter(Boolean)) > 1)) continue;
    res.htm = res.steps.reduce((a, x) => a + htmOf(x.alg.split(' ')), 0);
    res.rot = res.steps.reduce((a, x) => a + rotCount(x.alg.split(' ')), 0);
    const allMoves = res.steps.map(s => s.alg).join(' ');
    res.mcc = allMoves ? mccOf(allMoves, allMoves.split(' ')) : 0;
    const penalty = o.ergo ? humanPenalty(res.steps) : 0;
    res.penalty = penalty;
    res.score = +(scoreOf(o, res.htm, res.mcc, penalty) - (res.planningBonus || 0)).toFixed(2);
    res.mode = o.mode === 'cfop' ? 'cfop' : 'zb';
    if (res.mode === 'cfop' && !res.steps.some(s => s.stage === 'PLL' || s.stage === '1LLL') && o.target !== 'f2l' && o.target !== 'cross') res.pllSkip = true;
    res.scramble = opts.scramble || '';
    if (o.onResult) o.onResult(res);
    if (!best || res.score < best.score) best = res;
    }
  }
  return best;
}

// Rewrite a *complete* last-layer formula as "preAUF + body": drop the leading
// and trailing whole-cube rotations, replace the leading one by a U turn, and
// finish with a U AUF.  The result is verified against the real state, so a
// formula that cannot be expressed this way returns null and the original
// (rotation-bearing) formula is used instead.  Cached per state because a table
// macro is reused across search nodes.
// `goalKey` names the achieved goal in the cache; `goalFn` decides whether the
// rewritten formula reached it (solved, oriented, corners solved, ...).
function aufFormFor(macro, st, goalKey, goalFn) {
  const ts = macro.alg.split(' ').filter(Boolean);
  const rotIdx = ts.map((t, i) => (isRot(t) ? i : -1)).filter(i => i >= 0);
  if (!rotIdx.length) return null;
  const first = rotIdx[0], last = rotIdx[rotIdx.length - 1];
  const before = ts.slice(0, first), inner = ts.slice(first + 1, last), after = ts.slice(last + 1);
  if (!inner.length) return null;
  if (!macro._aufCache) macro._aufCache = new Map();
  const cacheKey = `${goalKey}|${C.stateKey(st)}`;
  if (macro._aufCache.has(cacheKey)) return macro._aufCache.get(cacheKey);
  const leadRot = ts[first];
  const preOrder = leadRot === 'y2' ? ['U2', 'U', "U'"] : leadRot === 'y' ? ['U', 'U2', "U'"] : leadRot === "y'" ? ["U'", 'U2', 'U'] : ['U2', 'U', "U'"];
  let found = null;
  search: for (const pre of preOrder) for (const post of ['', 'U', 'U2', "U'"]) {
    const head = cleanAlg([...before, pre]);
    const tail = cleanAlg([...after, post]);
    const alg = [...head, ...inner].join(' ');
    const full = [...head, ...inner, ...tail].join(' ');
    const toks = parseTokens(full);
    if (!goalFn(applyTokens(C.cloneState(st), toks))) continue;
    const words = full.split(' ');
    found = { alg, post: tail.join(' '), toks, htm: htmOf(words), rot: rotCount(words), faces: usedFaces(full) };
    break search;
  }
  if (macro._aufCache.size > 16) macro._aufCache.clear();
  macro._aufCache.set(cacheKey, found);
  return found;
}
function completeAufForm(macro, st) { return aufFormFor(macro, st, 'solve', isSolvedUpToRotation); }
function completeFormOrOriginal(macro, st) {
  return completeAufForm(macro, st) || { alg: macro.alg, post: '', toks: macro.toks, htm: macro.htm, rot: macro.rot, faces: macro.faces };
}

export function finishCFOP(node, tables, o) {
  if (!tables.cfop) return null;
  const extensions = o.extensions || [];
  const oriented = ollKey(node.st) === '0,0,0,0,0,0,0,0';
  const oll = (oriented ? [null] : (tables.cfop.oll.get(ollKey(node.st)) || []).map(a => ({ ...a, stage: 'OLL' }))).concat(
    ...['coll', 'ollcp'].filter(k => extensions.includes(k)).map(k => (tables.cfop[k].get(cornerLLKey(node.st)) || []).map(a => ({ ...a, stage: k.toUpperCase() })))
  );
  let best = null;
  if (extensions.includes('onelll')) for (const a of tables.cfop.onelll.get(llKey(node.st)) || []) {
    const form = completeFormOrOriginal(a, node.st);
    if (!allowedMacro(form, o) || !isSolvedUpToRotation(applyTokens(C.cloneState(node.st), form.toks))) continue;
    const steps = node.steps.concat([{ stage: '1LLL', caseId: a.caseId, alg: form.alg }], form.post ? [{ stage: 'AUF', alg: form.post }] : []);
    const candidate = assess(steps, o);
    if (candidate && (!best || candidate.val < best.val)) best = candidate;
  }
  const ORIENTED = '0,0,0,0,0,0,0,0';
  const cornersHome = st => [0, 1, 2, 3].every(i => { const c = C.cornerAt(st, i); return c === i && st.crot[c] === 0; });
  const stageGoal = (stage, st) => stage === 'OLL' ? ollKey(st) === ORIENTED
    : stage === 'COLL' || stage === 'OLLCP' ? cornersHome(st) && ollKey(st) === ORIENTED
    : isSolvedUpToRotation(st);
  for (const a of oll) {
    if (a && !allowedMacro(a, o)) continue;
    // Prefer the AUF form: whole-cube rotations inside the last layer are slow
    // in the hand even though they cost no HTM.  The original is only used when
    // no verified AUF form exists for this state.
    let variants = a ? [a] : [null];
    if (a) {
      const form = aufFormFor(a, node.st, 'stage', st => stageGoal(a.stage, st));
      if (form && form.alg !== a.alg) variants = [{ ...a, ...form }];
    }
    for (const v of variants) {
      if (v && !allowedMacro(v, o)) continue;
      const vStage = v ? v.stage : 'OLL';
      const st = v ? applyTokens(C.cloneState(node.st), v.toks) : node.st;
      if (!f2lDone(st) || !stageGoal(vStage, st)) continue;
      const steps = v ? node.steps.concat([{ stage: v.stage, caseId: v.caseId, alg: v.alg }], v.post ? [{ stage: 'AUF', alg: v.post }] : []) : node.steps;
      for (const auf of U_TOKENS) {
        if (auf && o.faces && !o.faces.has('U')) continue;
        if (!C.isSolved(C.applyAlg(C.cloneState(st), auf))) continue;
        const candidate = assess(auf ? steps.concat([{ stage: 'AUF', alg: auf }]) : steps, o);
        if (candidate && (!best || candidate.val < best.val)) best = candidate;
      }
      const pll = tables.cfop.pll.get(llKey(st)) || [];
      for (const p of pll) {
        if (p && !allowedMacro(p, o)) continue;
        const pform = p ? aufFormFor(p, st, 'solve', isSolvedUpToRotation) : null;
        const pv = pform || (p ? { alg: p.alg, toks: p.toks, post: '', htm: p.htm, rot: p.rot, faces: p.faces } : null);
        if (pv && !isSolvedUpToRotation(applyTokens(C.cloneState(st), pv.toks))) continue;
        const psteps = p ? steps.concat([{ stage: 'PLL', caseId: p.caseId, alg: pv.alg }], pv.post ? [{ stage: 'AUF', alg: pv.post }] : []) : steps;
        const candidate = assess(psteps, o);
        if (candidate && (!best || candidate.val < best.val)) best = candidate;
      }
    }
  }
  return best;
}

// ---------- computed OLS (last slot inserted while orienting the last layer) ----------
// The VLS table only carries the formulas supplied for the project.  This
// bounded IDA* looks for any other OLS algorithm and can therefore also find
// an insertion that happens to leave the last layer solved (an LL skip).
// The orientation pattern tables below are exact distances for corner twist
// and edge flip by position; they only order and prune the bounded search.
// Every hit still passes f2lDone and is re-solved by finishCFOP/assess, so a
// heuristic mistake cannot add an invalid move sequence to the results.
const OLS_ORIENTED = '0,0,0,0,0,0,0,0';
const OLS_FACE_NORMAL = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] };
const olsMul = (m, v) => [0, 1, 2].map(i => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);
const olsCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const olsDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const olsRefNormal = faces => { for (const f of ['U', 'D', 'F', 'B', 'R', 'L']) if (faces.includes(f)) return OLS_FACE_NORMAL[f]; };
function olsCornerAt(st, pos) {
  const piece = C.cornerAt(st, pos);
  const up = olsRefNormal(C.CORNER_FACES[pos]);
  const sticker = olsMul(C.ROT24[st.crot[piece]], olsRefNormal(C.CORNER_FACES[piece]));
  if (Math.abs(olsDot(sticker, up)) === 1) return 0;
  return olsDot(olsCross(up, sticker), C.CORNER_POS[pos]) > 0 ? 1 : 2;
}
function olsEdgeAt(st, pos) {
  const piece = C.edgeAt(st, pos);
  const ref = olsRefNormal(C.EDGE_FACES[pos]);
  const sticker = olsMul(C.ROT24[st.erot[piece]], olsRefNormal(C.EDGE_FACES[piece]));
  return Math.abs(olsDot(sticker, ref)) === 1 ? 0 : 1;
}
const olsCornerKey = st => { const a = []; for (let i = 0; i < 8; i++) a.push(olsCornerAt(st, i)); return a.join(''); };
const olsEdgeKey = st => { const a = []; for (let i = 0; i < 12; i++) a.push(olsEdgeAt(st, i)); return a.join(''); };
let OLS_PATTERNS = null;
function olsPatterns() {
  if (OLS_PATTERNS) return OLS_PATTERNS;
  const cornerAdd = [], cornerSrc = [], edgeAdd = [], edgeSrc = [];
  for (let m = 0; m < FACE_TOKENS.length; m++) {
    const st = C.applyAlg(C.solvedState(), FACE_TOKENS[m]);
    const ca = [], ea = [], cs = new Array(8), es = new Array(12);
    for (let i = 0; i < 8; i++) ca.push(olsCornerAt(st, i));
    for (let i = 0; i < 12; i++) ea.push(olsEdgeAt(st, i));
    for (let p = 0; p < 8; p++) cs[st.cpos[p]] = p;
    for (let p = 0; p < 12; p++) es[st.epos[p]] = p;
    cornerAdd.push(ca); cornerSrc.push(cs); edgeAdd.push(ea); edgeSrc.push(es);
  }
  const build = (start, step) => {
    const dist = new Map([[start.join(''), 0]]);
    let frontier = [start];
    for (let d = 0; d < 12 && frontier.length; d++) {
      const next = [];
      for (const arr of frontier) for (let m = 0; m < FACE_TOKENS.length; m++) {
        const nx = step(arr, m), key = nx.join('');
        if (dist.has(key)) continue;
        dist.set(key, d + 1); next.push(nx);
      }
      frontier = next;
    }
    return dist;
  };
  const co = build(new Array(8).fill(0), (arr, m) => cornerSrc[m].map((s, i) => (arr[s] + cornerAdd[m][i]) % 3));
  const eo = build(new Array(12).fill(0), (arr, m) => edgeSrc[m].map((s, i) => arr[s] ^ edgeAdd[m][i]));
  OLS_PATTERNS = { co, eo };
  return OLS_PATTERNS;
}
function olsHeuristic(st, dists) {
  const patterns = olsPatterns();
  let h = crossDist(st) ?? 9;
  for (let s = 0; s < 4; s++) h = Math.max(h, pairH(st, s, dists[s]));
  return Math.max(h, patterns.co.get(olsCornerKey(st)) ?? 9, patterns.eo.get(olsEdgeKey(st)) ?? 9);
}
const OLS_CACHE = new Map();
// Returns OLS algorithms that reach "F2L complete and last layer oriented".
// The search stops at the first depth with a hit, so the returned list is the
// shortest set found within the node budget.  Empty means the budget or the
// depth cap was reached without one.
function findOlsAlgorithms(st, slot, o) {
  const faceKey = o.faces ? [...o.faces].sort().join('') : '*';
  const maxDepth = Math.max(1, Math.min(12, o.olsMaxDepth ?? 12));
  const cap = Math.max(1, Math.min(4, o.olsAlgs ?? 2));
  const budget = o.olsNodeBudget ?? 20000, deadline = o.deadline ?? Infinity;
  const cacheKey = `${C.stateKey(st)}|${slot}|${faceKey}|${maxDepth}|${budget}|${cap}`;
  if (OLS_CACHE.has(cacheKey)) return OLS_CACHE.get(cacheKey);
  const stats = o.searchStats || o;
  if ((stats.olsSearches ?? 0) >= (o.olsSearchLimit ?? 24)) return [];
  stats.olsSearches = (stats.olsSearches ?? 0) + 1;
  const moves = [];
  for (let i = 0; i < FACE_TOKENS.length; i++) if (!o.faces || o.faces.has(FACE_TOKENS[i][0])) moves.push(i);
  buildCrossTable();
  const dists = [0, 1, 2, 3].map(s => pairDistTable(s));
  const path = [], out = [];
  let nodes = 0, timedOut = false;
  const goal = st => f2lDone(st) && ollKey(st) === OLS_ORIENTED;
  const dfs = (cur, g, limit, previous) => {
    if (out.length >= cap || nodes >= budget) return;
    nodes++;
    if ((nodes & 511) === 0 && performance.now() > deadline) { timedOut = true; nodes = budget; return; }
    if (g + olsHeuristic(cur, dists) > limit) return;
    if (g > 0 && goal(cur)) { out.push(path.join(' ')); return; }
    if (g >= limit) return;
    for (const m of moves) {
      const token = FACE_TOKENS[m], face = token[0];
      if (face === previous) continue;
      const next = C.cloneState(cur);
      C.applyMove(next, C.MOVES.get(token));
      path.push(token);
      dfs(next, g + 1, limit, face);
      path.pop();
      if (out.length >= cap || nodes >= budget) return;
    }
  };
  for (let limit = olsHeuristic(st, dists); limit <= maxDepth && !out.length && nodes < budget; limit++)
    dfs(C.cloneState(st), 0, limit, -1);
  if (stats) stats.olsNodes = (stats.olsNodes ?? 0) + nodes;
  // A deadline-truncated empty result is not cached: a later attempt with a
  // real time slice may still find an algorithm for the same state.
  if (out.length || !timedOut) {
    if (OLS_CACHE.size >= 2048) OLS_CACHE.delete(OLS_CACHE.keys().next().value);
    OLS_CACHE.set(cacheKey, out);
  }
  return out;
}

export function finishVLS(node, tables, o) {
  if (!tables.cfop || !(o.extensions || []).includes('vls')) return null;
  const slot = [0, 1, 2, 3].find(s => !(node.mask & (1 << s)));
  if (slot === undefined) return null;
  let best = null;
  for (const alg of tables.cfop.vls.get(vlsKey(node.st, slot)) || []) {
    if (!allowedMacro(alg, o)) continue;
    const st = applyTokens(C.cloneState(node.st), alg.toks);
    if (!maskOk(st, node.mask) || !f2lDone(st)) continue;
    const steps = node.steps.concat([{ stage: alg.technique.toUpperCase(), slot: SLOTS[slot].name, caseId: alg.caseId, alg: alg.alg, internalRotation: alg.rot > 1 }]);
    const candidate = finishCFOP({ st, steps }, tables, o);
    if (candidate && (!best || candidate.val < best.val)) best = candidate;
  }
  if (o.compute) for (const alg of findOlsAlgorithms(node.st, slot, o)) {
    const st = applyTokens(C.cloneState(node.st), parseTokens(alg));
    if (!f2lDone(st) || ollKey(st) !== OLS_ORIENTED) continue;
    const steps = node.steps.concat([{ stage: 'OLS', slot: SLOTS[slot].name, caseId: '自动', alg }]);
    const candidate = finishCFOP({ st, steps }, tables, o);
    if (candidate && (!best || candidate.val < best.val)) best = candidate;
  }
  return best;
}

// F2L is already complete: solve the last layer directly (ZBLL, or nothing if solved).
// Exported so the offline ZBLS IDA probe can score its own candidates with the
// same ZBLL/LL-skip path; normal solving still calls it internally.
export function finishLL(node, tables, o) {
  let best = null;
  let bestZbll = null, bestZbllPreference = Infinity;
  for (const pre of U_TOKENS) {
    if (pre && o.faces && !o.faces.has('U')) continue;
    const st = C.cloneState(node.st);
    if (pre) applyTokens(st, [C.MOVES.get(pre)]);
    if (C.isSolved(st)) {
      const steps = node.steps.concat(pre ? [{ stage: 'AUF', alg: pre }] : []);
      const candidate = assess(steps, o);
      if (candidate && (!best || candidate.val < best.val)) best = candidate;
      continue;
    }
    if (!eoDone(st)) continue;
    const zl = zbllForState(st, tables);
    if (!zl) continue;
    let selectedPreference = null;
    for (const l of zl) {
      if (selectedPreference !== null && l.preference !== selectedPreference) break;
      const form = completeFormOrOriginal(l, st);
      if (!allowedMacro(form, o)) continue;
      const st2 = C.cloneState(st);
      applyTokens(st2, form.toks);
      if (!isSolvedUpToRotation(st2)) continue;
      const steps = node.steps.concat([{ stage: 'ZBLL', caseId: l.caseId, ...zbllClass(l.caseId), selection: zbllSelection(l), alg: (pre ? pre + ' ' : '') + form.alg }], form.post ? [{ stage: 'AUF', alg: form.post }] : []);
      const candidate = assess(steps, o);
      if (candidate) {
        selectedPreference = l.preference;
        if (l.preference < bestZbllPreference || (l.preference === bestZbllPreference && (!bestZbll || candidate.val < bestZbll.val))) {
          bestZbllPreference = l.preference;
          bestZbll = candidate;
        }
      }
    }
  }
  if (bestZbll && (!best || bestZbll.val < best.val)) best = bestZbll;
  if (!best && !eoDone(node.st)) {
    const orientationAlgs = ["F R U R' U' F'", "F U R U' R' F'"];
    const queue = [{ st: node.st, alg: '', depth: 0 }], seen = new Set();
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i], k = C.stateKey(cur.st);
      if (seen.has(k)) continue;
      seen.add(k);
      if (cur.depth && eoDone(cur.st)) {
        const steps = node.steps.concat([{ stage: 'ZBLS', slot: '已完成', caseId: '控棱', alg: cur.alg }]);
        const result = finishLL({ st: cur.st, steps }, tables, o);
        if (result && (!best || result.val < best.val)) best = result;
        continue;
      }
      if (cur.depth === 2) continue;
      for (const pre of U_TOKENS) for (const orient of orientationAlgs) {
        const alg = [pre, orient].filter(Boolean).join(' ');
        if (o.faces && alg.split(' ').some(t => !o.faces.has(t[0]))) continue;
        const next = C.applyAlg(C.cloneState(cur.st), alg);
        if (f2lDone(next)) queue.push({ st: next, alg: [cur.alg, alg].filter(Boolean).join(' '), depth: cur.depth + 1 });
      }
    }
  }
  return best;
}

function beamF2L(st0, cr, tables, o) {
  const iterator = beamF2LSearch(st0, cr, tables, o);
  let item; do { item = iterator.next(); } while (!item.done);
  return item.value;
}
const llMemoKey = (node, kind) => `${kind}|${C.stateKey(node.st)}|${JSON.stringify(node.steps.map(s => [s.stage,s.slot,!!s.marked,s.alg]))}`;
function rememberLL(o, key, candidate) {
  if (!o.llCache) return;
  if (o.llCache.size >= (o.llCacheCapacity ?? 4096)) o.llCache.delete(o.llCache.keys().next().value);
  o.llCache.set(key, candidate);
}
function* beamF2LSearch(st0, cr, tables, o) {
  const crMcc = mccOf(cr.alg, cr.alg.split(' '));
  const crossStage = cr.mask ? `${'X'.repeat(cr.crossKind ?? o.xcross)}Cross` : 'Cross';
  const start = { st: st0, mask: cr.mask || 0, htm: cr.htm, mcc: crMcc, rot: rotCount(cr.alg.split(' ').filter(Boolean)), steps: cr.rootSteps || [{ stage: crossStage, alg: cr.alg }] };
  for (let s = 0; s < 4; s++) if (pairSolved(start.st, SLOTS[s])) start.mask |= 1 << s;
  if (cr.marked) {
    const mark = cr.marked, before = start.mask;
    const caseId = pairCase(start.st, SLOTS[mark.slot]);
    start.st = C.applyAlg(C.cloneState(start.st), mark.alg);
    for (let s = 0; s < 4; s++) if (pairSolved(start.st, SLOTS[s])) start.mask |= 1 << s;
    start.steps.push({ stage: 'F2L', slot: SLOTS[mark.slot].name, caseId, marked: true, newPairs: SLOTS.filter((_, s) => !(before & (1 << s)) && (start.mask & (1 << s))).length, alg: mark.alg });
    start.htm += htmOf(mark.alg.split(' '));
    start.mcc += mccOf(mark.alg, mark.alg.split(' '));
    start.steps = cleanSteps(start.steps);
    start.rot = start.steps.reduce((a, s) => a + rotCount(s.alg.split(' ')), 0);
  }
  const initialSlots = [0, 1, 2, 3].filter(s => start.mask & (1 << s));
  start.lastSlot = cr.marked ? cr.marked.slot : initialSlots.length === 1 ? initialSlots[0] : null;
  const dists = [0, 1, 2, 3].map((s) => pairDistTable(s));
  const lookahead = (st, mask) => {
    let h = 0;
    for (let s = 0; s < 4; s++) if (!(mask & (1 << s))) h += pairH(st, s, dists[s]);
    return h;
  };
  const ergoPenalty = (mask) => {
    if (!o.ergo) return 0;
    const front = (mask & 1) || (mask & 2);
    const back = (mask & 4) || (mask & 8);
    if (front && !back) return 8;
    if (back && !front) return -3;
    return 0;
  };
  const w = o.wMcc || 0;
  const pc = (m) => ((m & 1) ? 1 : 0) + ((m & 2) ? 1 : 0) + ((m & 4) ? 1 : 0) + ((m & 8) ? 1 : 0);
  const goalPairs = o.target === 'f2l' || o.mode === 'cfop' ? 4 : 3;
  const need = Math.max(0, goalPairs - pc(start.mask));
  let frontier = [start];
  const ready = [], lastSlotResults = [];
  let best = null;
  const evaluateTerminal = function* (node) {
    if (!o.resumable && performance.now() > (o.deadline ?? Infinity)) return;
    if (o.target === 'f2l') {
      if (pc(node.mask) !== 4) return;
      const candidate = assess(node.steps, o);
      if (candidate && o.onBeamResult) o.onBeamResult(candidate);
      if (candidate && (!best || candidate.val < best.val)) best = candidate;
      return;
    }
    if (!o.resumable && o.searchStats && o.searchStats.llEvaluations >= (o.maxLlEvaluations ?? Infinity)) {
      o.searchStats.deferredLlStates = (o.searchStats.deferredLlStates || 0) + 1; return;
    }
    const memoKey = llMemoKey(node, o.mode), cached = o.llCache?.has(memoKey);
    if (!cached && o.resumable) yield { kind: 'll-request', state: node.st, mask: node.mask };
    if (!cached && o.searchStats) o.searchStats.llEvaluations++;
    const llStarted = performance.now();
    const slot = [0, 1, 2, 3].find(x => !(node.mask & (1 << x)));
    const fin = cached ? o.llCache.get(memoKey) : o.mode === 'cfop' ? (pc(node.mask) === 4 ? finishCFOP(node, tables, o) : null) : slot === undefined ? finishLL(node, tables, o) : finish(node, slot, tables, o);
    if (!cached) rememberLL(o, memoKey, fin);
    else { if (o.searchStats) o.searchStats.llCacheHits = (o.searchStats.llCacheHits || 0) + 1; if (o.resumable) yield { kind: 'll-cache-hit' }; }
    if (o.searchStats) o.searchStats.llMs = (o.searchStats.llMs || 0) + performance.now() - llStarted;
    if (fin && o.onBeamResult) o.onBeamResult(fin);
    if (fin && (!best || fin.val < best.val)) best = fin;
  };
  for (let depth = 0; depth < need; depth++) {
    if (!o.resumable && performance.now() > (o.deadline ?? Infinity)) break;
    const next = new Map();
    for (const node of frontier) {
      if (!o.resumable && performance.now() > (o.deadline ?? Infinity)) break;
      if (!o.resumable && o.searchStats && o.searchStats.macroNodes >= (o.maxMacroNodes ?? Infinity)) break;
      if (o.resumable) yield { kind: 'macro-request', state: node.st, mask: node.mask };
      if (o.searchStats) o.searchStats.macroNodes++;
      if (pc(node.mask) >= goalPairs) { ready.push(node); continue; }
      if (o.mode === 'cfop' && o.target !== 'f2l' && pc(node.mask) === 3 && !node.vlsEvaluated && (o.extensions || []).includes('vls')) {
        if (o.resumable) yield { kind: 'll-request', state: node.st, mask: node.mask };
        if (o.searchStats) o.searchStats.llEvaluations++;
        const vls = finishVLS(node, tables, o);
        if (vls) { lastSlotResults.push(vls); if (o.onBeamResult) o.onBeamResult(vls); }
      }
      for (let s = 0; s < 4; s++) {
        if (node.mask & (1 << s)) continue;
        const libC = lookupMacros(node.st, s, tables, o).filter((m) => !(node.mask & m.req));
        const genC = o.compute ? genMacros(node.st, s, node.mask, o, o.genPerState).filter((m) => allowedMacro(m, o)) : [];
        const seenAlg = new Set();
        const cands = genC.flatMap(m => [m, ...rotationExchangeVariants(m, o)].map(v => ({ ...v, source: v.alg === m.alg ? m.source : 'recognized-variant' }))).concat(libC).flatMap(m => [m, ...ergonomicVariants(m, o)].map(v => ({ ...v, source: v.alg === m.alg ? m.source : m.source === 'f2l-library' ? m.source : 'recognized-variant' })))
          .map(m => {
            const moves = cleanAlg(m.alg.split(/\s+/).filter(Boolean)), alg = moves.join(' ');
            if (o.searchStats && alg !== m.alg) o.searchStats.normalizedMacros = (o.searchStats.normalizedMacros || 0) + 1;
            return alg === m.alg ? m : { ...m, alg, toks: parseTokens(alg), htm: htmOf(moves), mcc: mccOf(alg, moves), rot: rotCount(moves), faces: usedFaces(alg) };
          })
          .filter(m => allowedMacro(m, o))
          .sort((a, b) => Number(!!b.emptySlot) - Number(!!a.emptySlot)).filter((m) => (seenAlg.has(m.alg) ? false : (seenAlg.add(m.alg), true)))
          .sort((a, b) => o.objective === 'ergo'
            ? (Number(!!b.emptySlot) - Number(!!a.emptySlot)) || ((1 - w) * a.htm + w * a.mcc + (o.ergo ? humanPenalty([{ stage: 'F2L', alg: a.alg }]) : 0)) - ((1 - w) * b.htm + w * b.mcc + (o.ergo ? humanPenalty([{ stage: 'F2L', alg: b.alg }]) : 0))
            : scoreOf(o, a.htm, a.mcc) - scoreOf(o, b.htm, b.mcc));
        if (!cands.length) continue;
        let used = 0;
        const countedStates = new Set();
        for (const m of cands.flatMap(base => [base, ...insertionAlternatives(base, o)])) {
          if (!m.insertionVariant && used >= o.macroPerState) break;
          const st2 = C.cloneState(node.st);
          applyTokens(st2, m.toks);
          if (!pairSolved(st2, SLOTS[s])) continue;
          if (!maskOk(st2, node.mask)) continue;
          let mask2 = node.mask;
          for (let t = 0; t < 4; t++) if (pairSolved(st2, SLOTS[t])) mask2 |= 1 << t;
          const newPairs = pc(mask2) - pc(node.mask);
          const nextSteps = cleanSteps(node.steps.concat([{ stage: 'F2L', slot: SLOTS[s].name, caseId: pairCase(node.st, SLOTS[s]), newPairs, emptySlot: !!m.emptySlot, source: m.insertionVariant ? 'recognized-variant' : m.source, alg: m.alg }]));
          const rot = nextSteps.reduce((sum, step) => sum + rotCount(step.alg.split(' ')), 0);
          if (rot > o.maxRot) continue;
          // Equivalent notation must not consume several insertion slots.
          // Keep the execution frame and rotation resource in the identity;
          // cubies alone do not describe centers after wide/slice moves.
          const htm = nextSteps.reduce((n, step) => n + htmOf(step.alg.split(' ')), 0);
          const completeAlg = nextSteps.map(s => s.alg).join(' ');
          const handContext = o.objective === 'mcc' ? completeAlg.split(' ').slice(-2).join(' ') : '';
          const k2 = C.stateKey(st2) + '#' + mask2 + '#' + s + '#' + rot + '#' + JSON.stringify(centersAfter(completeAlg)) + '#' + handContext;
          if (!m.insertionVariant) {
            if (!countedStates.has(k2)) { countedStates.add(k2); used++; }
            else if (o.searchStats) o.searchStats.equivalentMacros = (o.searchStats.equivalentMacros || 0) + 1;
          }
          const mcc = mccOf(completeAlg, completeAlg.split(' '));
          const v = scoreOf(o, htm, mcc, o.ergo ? humanPenalty(nextSteps) : 0);
          const prev = next.get(k2);
          if (!prev || v < prev.v) next.set(k2, { st: st2, mask: mask2, lastSlot: s, htm, mcc, rot, v, steps: nextSteps });
        }
      }
    }
    if (o.targetAwareFeedback) for (const [key, nd] of next) {
      if (pc(nd.mask) >= goalPairs) {
        // Evaluate the actual selected endpoint BEFORE a F2L-only beam can
        // discard it. Full-solve ranking includes the last layer here.
        yield* evaluateTerminal(nd); next.delete(key);
      } else if (o.mode === 'cfop' && o.target !== 'f2l' && pc(nd.mask) === 3 && (o.extensions || []).includes('vls')) {
        nd.vlsEvaluated = true;
        if (!o.resumable && o.searchStats && o.searchStats.llEvaluations >= (o.maxLlEvaluations ?? Infinity)) continue;
        if (o.resumable) yield { kind: 'll-request', state: nd.st, mask: nd.mask };
        if (o.searchStats) o.searchStats.llEvaluations++;
        const began = performance.now(), candidate = finishVLS(nd, tables, o);
        if (o.searchStats) o.searchStats.llMs = (o.searchStats.llMs || 0) + performance.now() - began;
        if (candidate && o.onBeamResult) o.onBeamResult(candidate);
        if (candidate && (!best || candidate.val < best.val)) best = candidate;
      }
    }
    if (globalThis.__ZBDEBUG) console.log('  depth', depth, 'frontier', frontier.length, 'next', next.size, 'masks', [...new Set([...next.values()].map(n=>n.mask))].join(','));
    if (!next.size) { frontier = []; break; }
    const score = (nd) => {
      if (o.objective !== 'ergo') return nd.v;
      let sc = nd.v + o.lookahead * lookahead(nd.st, nd.mask) + ergoPenalty(nd.mask);
      if (pc(nd.mask) === 3) {
        const rem = [0, 1, 2, 3].find((x) => !(nd.mask & (1 << x)));
        if (rem !== 0 && rem !== 1) sc += 3; // a y rotation can bring it forward
      }
      return sc;
    };
    const shortlist = [...next.values()].sort((a, b) => score(a) - score(b)).slice(0, o.beam * 2);
    for (const nd of shortlist) {
      nd.markBonus = 0;
      if (o.objective !== 'ergo') continue;
      for (let s = 0; s < 4; s++) {
        if (!(nd.mask & (1 << s)) && pairH(nd.st, s, dists[s]) <= 3 && hasThreeMovePair(nd.st, s, nd.mask, o.faces, dists[s])) nd.markBonus += 1.5;
      }
    }
    const ordered = shortlist.sort((a, b) => (score(a) - a.markBonus) - (score(b) - b.markBonus));
    frontier = ordered.slice(0, o.beam);
    if (o.target === 'full' && o.objective === 'htm' && o.beam >= 4) {
      // A locally longer insertion may make the next pair/LL much shorter.
      // Reserve a quarter of the existing beam for different slot/cost bands,
      // without increasing the beam or evaluating speculative machine moves.
      const cheapest = new Map();
      for (const nd of ordered) cheapest.set(nd.lastSlot, Math.min(cheapest.get(nd.lastSlot) ?? Infinity, nd.htm));
      const band = nd => `${nd.lastSlot}/${Math.min(2, nd.htm - cheapest.get(nd.lastSlot))}`;
      const keep = ordered.slice(0, o.beam - Math.floor(o.beam / 4));
      const selected = new Set(keep), represented = new Set(keep.map(band));
      for (const nd of ordered) {
        if (keep.length >= o.beam) break;
        if (represented.has(band(nd))) continue;
        represented.add(band(nd)); selected.add(nd); keep.push(nd);
        if (o.searchStats) o.searchStats.diverseFrontierNodes = (o.searchStats.diverseFrontierNodes || 0) + 1;
      }
      for (const nd of ordered) {
        if (keep.length >= o.beam) break;
        if (!selected.has(nd)) { selected.add(nd); keep.push(nd); }
      }
      frontier = keep;
    }
  }
  if (globalThis.__ZBDEBUG) console.log('  final frontier', frontier.length, 'masks', [...new Set(frontier.map(n=>n.mask))].join(','), 'need', need);
  best = lastSlotResults.reduce((a, b) => !a || b.val < a.val ? b : a, best);
  for (const node of ready.concat(frontier)) {
    yield* evaluateTerminal(node);
  }
  return best;
}

// Continue a generated root without searching for a different pre-solve.
// The caller supplies the state in the displayed ending frame. Thus free
// inspection, actual move letters and the remaining F2L share one frame.
export function continueFromPreSolve(state, cr, tables, opts = {}) {
  const o = { beam: 12, macroPerState: 6, zblsPerState: 6, genPerState: 4,
    maxRot: 4, maxHtm: 0, faces: null, ergo: true, lookahead: 0.35,
    compute: true, wMcc: 0, objective: 'htm', humanF2L: true, targetAwareFeedback: true, mode: 'zb', ...opts };
  if (o.target === 'cross') {
    const steps = cr.rootSteps || [{ stage: `${'X'.repeat(cr.crossKind || 0)}Cross`, alg: cr.alg }];
    if (cr.marked) steps.push({ stage: 'F2L', slot: SLOTS[cr.marked.slot].name, marked: true, alg: cr.marked.alg });
    return assess(steps, o);
  }
  return beamF2L(state, cr, tables, o);
}

export function* continueFromPreSolveBeamCursor(state, cr, tables, opts = {}) {
  if (opts.target === 'cross') return continueFromPreSolve(state, cr, tables, opts);
  const o = { beam: 12, macroPerState: 6, zblsPerState: 6, genPerState: 4,
    maxRot: 4, maxHtm: 0, faces: null, ergo: true, lookahead: 0.35,
    compute: true, wMcc: 0, objective: 'htm', humanF2L: true,
    targetAwareFeedback: true, mode: 'zb', ...opts, resumable: true };
  return yield* beamF2LSearch(state, { ...cr, rootSteps: cr.rootSteps?.map(s => ({ ...s })) }, tables, o);
}

// Continuous mode owns this iterator until its branch is exhausted. Unlike
// beamF2L, a pause never discards the remaining macros or restarts the prefix.
export function* continueFromPreSolveCursor(state, cr, tables, opts = {}) {
  const o = { mode: 'zb', target: 'full', objective: 'htm', faces: null, maxRot: 4,
    maxHtm: 0, ergo: true, humanF2L: true, compute: true, genPerState: 4, ...opts };
  const steps = (cr.rootSteps || [{ stage: `${'X'.repeat(cr.crossKind || 0)}Cross`, alg: cr.alg }]).map(s => ({ ...s }));
  let st = C.cloneState(state), mask = 0;
  for (let s = 0; s < 4; s++) if (pairSolved(st, SLOTS[s])) mask |= 1 << s;
  if (cr.marked) {
    const mark = cr.marked, next = C.applyAlg(C.cloneState(st), mark.alg);
    if (!maskOk(next, mask) || !pairSolved(next, SLOTS[mark.slot])) return;
    steps.push({ stage: 'F2L', slot: SLOTS[mark.slot].name, marked: true,
      caseId: pairCase(st, SLOTS[mark.slot]), alg: mark.alg });
    st = next;
    for (let s = 0; s < 4; s++) if (pairSolved(st, SLOTS[s])) mask |= 1 << s;
  }
  const goal = o.target === 'f2l' || o.mode === 'cfop' ? 4 : 3;
  const count = m => SLOTS.reduce((n, _, s) => n + !!(m & (1 << s)), 0);
  const nodeOf = (st, mask, steps) => {
    steps = cleanSteps(steps);
    const alg = steps.map(s => s.alg).join(' '), ts = alg.split(/\s+/).filter(Boolean);
    return { st, mask, steps, alg, htm: htmOf(ts), rot: rotCount(ts), mcc: mccOf(alg, ts) };
  };
  const labels = new Map();
  const memory = o.memoryControl || o.control;
  let retainedLabels = 0;
  const normalize = m => {
    const ts = cleanAlg(m.alg.split(/\s+/).filter(Boolean)), alg = ts.join(' ');
    return { ...m, alg, toks: parseTokens(alg), htm: htmOf(ts), mcc: mccOf(alg, ts), rot: rotCount(ts), faces: usedFaces(alg) };
  };
  function* visit(node) {
    if (node.rot > o.maxRot || (o.maxHtm > 0 && node.htm > o.maxHtm)) return;
    const bound = o.objective === 'htm' ? o.control?.bestHtm ?? Infinity : Infinity;
    if (node.htm > bound || (count(node.mask) < goal && node.htm + 1 > bound)) return;
    const key = `${C.stateKey(node.st)}|${node.mask}|${node.rot}|${JSON.stringify(centersAfter(node.alg))}`;
    const previous = labels.get(key);
    if (o.objective === 'htm' && previous && previous.htm < node.htm) {
      yield { kind: 'dominated' }; return;
    }
    if (previous?.algs.has(node.alg) || (o.objective === 'htm' && previous?.htm === node.htm && previous.algs.size >= 3)) {
      yield { kind: 'equivalent' }; return;
    }
    // Reaching the capacity suspends this branch rather than evicting states
    // and silently revisiting them. The session reports the memory stop.
    if (retainedLabels >= (o.continuousLabelCapacity ?? 12000) ||
        (memory?.labelRecords ?? 0) >= (memory?.labelCapacity ?? Infinity)) { yield { kind: 'memory-limit' }; return; }
    if (!previous || node.htm < previous.htm) {
      const released = previous?.algs.size || 0;
      retainedLabels -= released;
      if (memory) memory.labelRecords = (memory.labelRecords || 0) - released;
      labels.set(key, { htm: node.htm, algs: new Set([node.alg]) });
    } else previous.algs.add(node.alg);
    retainedLabels++;
    if (memory) memory.labelRecords = (memory.labelRecords || 0) + 1;
    yield { kind: 'macro-node', labels: labels.size, newState: !previous, state: node.st };
    if (count(node.mask) >= goal) {
      if (o.target === 'f2l') {
        const candidate = assess(node.steps, o);
        yield { kind: 'terminal', candidate }; return;
      }
      const slot = SLOTS.findIndex((_, s) => !(node.mask & (1 << s)));
      const key = llMemoKey(node, o.mode), cached = o.llCache?.has(key);
      const candidate = cached ? o.llCache.get(key) : o.mode === 'cfop' ? finishCFOP(node, tables, o)
        : slot < 0 ? finishLL(node, tables, o) : finish(node, slot, tables, o);
      if (!cached) rememberLL(o,key,candidate);
      yield { kind: cached ? 'll-cache-hit' : 'll-evaluated', candidate }; return;
    }
    if (o.mode === 'cfop' && count(node.mask) === 3 && (o.extensions || []).includes('vls')) {
      yield { kind: 'll-evaluated', candidate: finishVLS(node, tables, o) };
    }
    const emitted = new Set();
    // All verified library candidates are eventually visited. Later waves
    // deepen only the recognized computed grammar, never arbitrary F2L moves.
    const computedCursors = new Map();
    if (o.compute && o.genPerState > 0) for (let slot = 0; slot < 4; slot++)
      if (!(node.mask & (1 << slot))) computedCursors.set(slot, createComputedMacroCursor(node.st, slot, node.mask,
        { ...o, genMaxDepth: Math.min(o.genMaxDepth ?? 9, bound - node.htm, o.maxHtm > 0 ? o.maxHtm - node.htm : Infinity) }));
    for (let wave = 0; wave === 0 || [...computedCursors.values()].some(c => !c.done); wave++) {
      const perSlot = [];
      for (let slot = 0; slot < 4; slot++) {
        if (node.mask & (1 << slot)) continue;
        const part = computedCursors.get(slot)?.step(256, Math.max(4, o.genPerState));
        const computed = part?.macros || [];
        if (part) yield { kind: 'computed-progress', nodes: part.nodes, attempts: part.attempts };
        const library = wave ? [] : lookupMacros(node.st, slot, tables, o).filter(m => !(node.mask & m.req));
        const unique = new Map();
        for (const base of computed.concat(library)) for (const changed of [base, ...rotationExchangeVariants(base, o)]) {
          for (const macro of [changed, ...ergonomicVariants(changed, o)]) {
            const source = base.source === 'f2l-library' ? base.source : macro.alg === base.alg ? base.source : 'recognized-variant';
            for (const variant of [{ ...macro, source }, ...insertionAlternatives({ ...macro, source }, o)]) {
              const m = normalize({ ...variant, source: variant.insertionVariant ? 'recognized-variant' : source });
              if (allowedMacro(m, o) && !unique.has(m.alg)) unique.set(m.alg, m);
            }
          }
        }
        const list = [...unique.values()].sort((a, b) => scoreOf(o, a.htm, a.mcc) - scoreOf(o, b.htm, b.mcc));
        perSlot.push({ slot, list, cursor: 0 });
        yield { kind: 'macro-list', size: list.length, wave };
      }
      // Interleave slots rather than exhausting one slot's entire library.
      while (perSlot.some(p => p.cursor < p.list.length)) for (const p of perSlot) {
        if (p.cursor >= p.list.length) continue;
        const m = p.list[p.cursor++], signature = `${p.slot}|${m.alg}`;
        if (emitted.has(signature)) continue;
        emitted.add(signature);
        const next = applyTokens(C.cloneState(node.st), m.toks);
        const valid = pairSolved(next, SLOTS[p.slot]) && maskOk(next, node.mask);
        let mask = node.mask;
        for (let s = 0; s < 4; s++) if (pairSolved(next, SLOTS[s])) mask |= 1 << s;
        yield { kind: 'macro-candidate', source: m.source, emptySlot: !!m.emptySlot,
          multiSlot: valid && count(mask) - count(node.mask) > 1 };
        if (!valid) continue;
        const nextSteps = node.steps.concat([{ stage: 'F2L', slot: SLOTS[p.slot].name,
          caseId: pairCase(node.st, SLOTS[p.slot]), newPairs: count(mask) - count(node.mask),
          emptySlot: !!m.emptySlot, source: m.source, alg: m.alg }]);
        yield* visit(nodeOf(next, mask, nextSteps));
      }
    }
  }
  try { yield* visit(nodeOf(st, mask, steps)); }
  finally { if (memory) memory.labelRecords = (memory.labelRecords || 0) - retainedLabels; }
}
