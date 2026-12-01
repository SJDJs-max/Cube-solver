// Zero-dependency WebAssembly binary emitter for the Orbit-Aware Wide Endgame
// IDA* hot kernel (src/wasm/ida-kernel.wasm).
//
// Why pure-JS emission?
//   - Keeps the repository 100% zero-dependency (no rustc / clang / npm install).
//   - Emits a clean, deterministic WebAssembly 1.0 binary (~1.5 KB) with
//     unrolled 6-pair PDB lower bounds, unrolled 12-piece transitions, and
//     unrolled FNV-1a dead-end memoization in linear memory.
//
// Run: node tools/build-wasm.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.resolve(__dirname, '../src/wasm/ida-kernel.wasm');

// ---- Minimal LEB128 & WebAssembly Binary Encoder ----
function uleb(v) {
  const out = [];
  v >>>= 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return out;
}
function sleb(v) {
  const out = [];
  let more = true;
  while (more) {
    let b = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (b & 0x40) === 0) || (v === -1 && (b & 0x40) !== 0)) more = false;
    else b |= 0x80;
    out.push(b);
  }
  return out;
}
const str = s => [...uleb(s.length), ...[...s].map(c => c.charCodeAt(0))];
const vec = items => [...uleb(items.length), ...items.flat()];
const section = (id, payload) => [id, ...uleb(payload.length), ...payload];

// Value types
const I32 = 0x7f;
const VOID = 0x40;

// Opcodes
const OP = {
  block: 0x02, loop: 0x03, if: 0x04, else: 0x05, end: 0x0b,
  br: 0x0c, br_if: 0x0d, return: 0x0f, call: 0x10, drop: 0x1a,
  local_get: 0x20, local_set: 0x21, local_tee: 0x22,
  global_get: 0x23, global_set: 0x24,
  i32_load: 0x28, i32_load8_u: 0x2d, i32_load16_u: 0x2f,
  i32_store: 0x36, i32_store8: 0x3a,
  i32_const: 0x41,
  i32_eqz: 0x45, i32_eq: 0x46, i32_ne: 0x47,
  i32_lt_s: 0x48, i32_gt_s: 0x4a, i32_ge_s: 0x4e, i32_ge_u: 0x4f,
  i32_add: 0x6a, i32_sub: 0x6b, i32_mul: 0x6c,
  i32_and: 0x71, i32_or: 0x72, i32_xor: 0x73,
  i32_shl: 0x74,
};

const i32c = n => [OP.i32_const, ...sleb(n | 0)];
const lget = i => [OP.local_get, ...uleb(i)];
const lset = i => [OP.local_set, ...uleb(i)];
const ltee = i => [OP.local_tee, ...uleb(i)];
const gget = i => [OP.global_get, ...uleb(i)];
const gset = i => [OP.global_set, ...uleb(i)];
const load32 = (off = 0) => [OP.i32_load, 2, ...uleb(off)];
const load8u = (off = 0) => [OP.i32_load8_u, 0, ...uleb(off)];
const load16u = (off = 0) => [OP.i32_load16_u, 1, ...uleb(off)];
const store32 = (off = 0) => [OP.i32_store, 2, ...uleb(off)];
const store8 = (off = 0) => [OP.i32_store8, 0, ...uleb(off)];

// ---- Global indices ----
// 0: nodes, 1: stopped, 2: nodeLimit, 3: needCo, 4: requireWide,
// 5: goalOrbitMask, 6: NM, 7: orbitCount, 8: pieceStride
const G = {
  nodes: 0, stopped: 1, nodeLimit: 2, needCo: 3, requireWide: 4,
  goalOrbitMask: 5, NM: 6, orbitCount: 7, pieceStride: 8,
};

// Header pointer offsets in linear memory (starting at byte 0):
const H = {
  pEoDist: 0, pCoDist: 4,
  pPair0: 8, pPair1: 12, pPair2: 16, pPair3: 20, pPair4: 24, pPair5: 28,
  pEoMove: 32, pCoMove: 36, pEdgeEffectId: 40, pEdgeNextOrbit: 44,
  pSkipTbl: 48, pPieceStep: 52, pIsWide: 56, pDeadHash: 60, pDeadMeta: 64,
  pSCoords: 68, pMovePath: 72,
};

// Function indices:
// 0: import env.onHit(g, orb, hasWide) -> i32
// 1: export reset(nodeLimit, needCo, requireWide, goalOrbitMask, NM, orbitCount, pieceStride)
// 2: export getNodes() -> i32
// 3: export dfs(g, limit, orb, eo, co, prevIdx, hasWide) -> i32
const FN = { onHit: 0, reset: 1, getNodes: 2, dfs: 3 };

function emitFunc(localGroups, body) {
  const localsEnc = vec(localGroups.map(([count, type]) => [...uleb(count), type]));
  const bytes = [...localsEnc, ...body.flat(), OP.end];
  return [...uleb(bytes.length), ...bytes];
}

// 1: reset(...)
const fnReset = emitFunc([], [
  i32c(0), gset(G.nodes),
  i32c(0), gset(G.stopped),
  lget(0), gset(G.nodeLimit),
  lget(1), gset(G.needCo),
  lget(2), gset(G.requireWide),
  lget(3), gset(G.goalOrbitMask),
  lget(4), gset(G.NM),
  lget(5), gset(G.orbitCount),
  lget(6), gset(G.pieceStride),
]);

// 2: getNodes() -> i32
const fnGetNodes = emitFunc([], [gget(G.nodes)]);

// 3: dfs(g:0, limit:1, orb:2, eo:3, co:4, prevIdx:5, hasWide:6) -> i32
// Locals:
//   7: off (pSCoords + g * 12)
//   8: rem (limit - g)
//   9: h
//  10: tmp
//  11: deadSlot (-1 if unused)
//  12: dHash
//  13: dMeta
//  14: foundAny
//  15: i (loop var)
//  16: skipOff (pSkipTbl + prevIdx * NM)
//  17: edgeOff (orb * NM)
//  18: nextOff (off + 12)
//  19: eid
//  20: nextOrb
//  21: nextEo
//  22: nextCo
//  23: eid24 (eid * 24)
//  24: pStepBase (pPieceStep + eid * 24)
//  25: stride (pieceStride)
const L = {
  g: 0, limit: 1, orb: 2, eo: 3, co: 4, prevIdx: 5, hasWide: 6,
  off: 7, rem: 8, h: 9, tmp: 10, deadSlot: 11, dHash: 12, dMeta: 13,
  foundAny: 14, i: 15, skipOff: 16, edgeOff: 17, nextOff: 18,
  eid: 19, nextOrb: 20, nextEo: 21, nextCo: 22, eid24: 23, pStepBase: 24, stride: 25,
};

function emitPairBound(pairIdx) {
  const ptrOff = H.pPair0 + pairIdx * 4;
  const cA = pairIdx * 2, cB = cA + 1;
  return [
    // tmp = pairPdbs[pairIdx][(sCoords[off + cA] * 24 + sCoords[off + cB]) * orbitCount + orb]
    i32c(ptrOff), load32(),
    lget(L.off), load8u(cA), i32c(24), OP.i32_mul,
    lget(L.off), load8u(cB), OP.i32_add,
    gget(G.orbitCount), OP.i32_mul,
    lget(L.orb), OP.i32_add,
    OP.i32_add, load8u(),
    ltee(L.tmp),
    lget(L.rem), OP.i32_gt_s,
    OP.if, VOID, i32c(0), OP.return, OP.end,
    lget(L.tmp), lget(L.h), OP.i32_gt_s,
    OP.if, VOID, lget(L.tmp), lset(L.h), OP.end,
  ];
}

function emitFnvSteps() {
  const code = [];
  for (let p = 0; p < 12; p++) {
    code.push(
      lget(L.dHash), lget(L.off), load8u(p), OP.i32_xor,
      i32c(16777619), OP.i32_mul, lset(L.dHash),
    );
  }
  return code;
}

function emitPieceSteps() {
  // For p = 0..11:
  //   mem[nextOff + p] = mem[pStepBase + p * stride + mem[off + p]]
  const code = [];
  for (let p = 0; p < 12; p++) {
    if (p === 0) {
      code.push(
        lget(L.nextOff),
        lget(L.pStepBase),
        lget(L.off), load8u(0), OP.i32_add, load8u(),
        store8(0),
      );
    } else {
      code.push(
        lget(L.pStepBase), lget(L.stride), OP.i32_add, lset(L.pStepBase),
        lget(L.nextOff),
        lget(L.pStepBase),
        lget(L.off), load8u(p), OP.i32_add, load8u(),
        store8(p),
      );
    }
  }
  return code;
}

const fnDfs = emitFunc([[19, I32]], [
  // if (stopped) return 0
  gget(G.stopped), OP.if, VOID, i32c(0), OP.return, OP.end,

  // nodes++; if (nodes >= nodeLimit) { stopped = 1; return 0; }
  gget(G.nodes), i32c(1), OP.i32_add, ltee(L.tmp), gset(G.nodes),
  lget(L.tmp), gget(G.nodeLimit), OP.i32_ge_u,
  OP.if, VOID,
    i32c(1), gset(G.stopped),
    i32c(0), OP.return,
  OP.end,

  // off = pSCoords + g * 12; rem = limit - g
  i32c(H.pSCoords), load32(), lget(L.g), i32c(12), OP.i32_mul, OP.i32_add, lset(L.off),
  lget(L.limit), lget(L.g), OP.i32_sub, lset(L.rem),

  // h = eoDist[eo * orbitCount + orb]; if (h > rem) return 0
  i32c(H.pEoDist), load32(),
  lget(L.eo), gget(G.orbitCount), OP.i32_mul, lget(L.orb), OP.i32_add,
  OP.i32_add, load8u(),
  ltee(L.h), lget(L.rem), OP.i32_gt_s,
  OP.if, VOID, i32c(0), OP.return, OP.end,

  // if (needCo) { tmp = coDist[co * orbitCount + orb]; if (tmp > rem) return 0; if (tmp > h) h = tmp; }
  gget(G.needCo), OP.if, VOID,
    i32c(H.pCoDist), load32(),
    lget(L.co), gget(G.orbitCount), OP.i32_mul, lget(L.orb), OP.i32_add,
    OP.i32_add, load8u(),
    ltee(L.tmp), lget(L.rem), OP.i32_gt_s,
    OP.if, VOID, i32c(0), OP.return, OP.end,
    lget(L.tmp), lget(L.h), OP.i32_gt_s,
    OP.if, VOID, lget(L.tmp), lset(L.h), OP.end,
  OP.end,

  // Unrolled 6 pair PDB lower-bound checks with early return
  ...emitPairBound(0),
  ...emitPairBound(1),
  ...emitPairBound(2),
  ...emitPairBound(3),
  ...emitPairBound(4),
  ...emitPairBound(5),

  // if (g === limit) {
  //   if (h === 0 && (!requireWide || hasWide) && (goalOrbitMask & (1 << orb))) {
  //     if (onHit(g, orb, hasWide)) stopped = 1;
  //     return 1; // Note: JS verifies physical hit and returns true/false via onHit bit 1!
  //   }
  //   return 0;
  // }
  lget(L.rem), OP.i32_eqz,
  OP.if, VOID,
    lget(L.h), OP.i32_eqz,
    OP.if, VOID,
      gget(G.requireWide), OP.i32_eqz, lget(L.hasWide), OP.i32_or,
      OP.if, VOID,
        gget(G.goalOrbitMask), i32c(1), lget(L.orb), OP.i32_shl, OP.i32_and,
        OP.if, VOID,
          // onHit returns bit0 = verifiedHit, bit1 = stopNow
          lget(L.g), lget(L.orb), lget(L.hasWide), OP.call, ...uleb(FN.onHit), lset(L.tmp),
          lget(L.tmp), i32c(2), OP.i32_and,
          OP.if, VOID, i32c(1), gset(G.stopped), OP.end,
          lget(L.tmp), i32c(1), OP.i32_and, OP.return,
        OP.end,
      OP.end,
    OP.end,
    i32c(0), OP.return,
  OP.end,

  // Dead-end memoization check (for rem >= 2 && (!requireWide || hasWide))
  i32c(-1), lset(L.deadSlot),
  lget(L.rem), i32c(2), OP.i32_ge_s,
  gget(G.requireWide), OP.i32_eqz, lget(L.hasWide), OP.i32_or,
  OP.i32_and,
  OP.if, VOID,
    // dHash = (2166136261 ^ orb ^ (eo << 5) ^ (needCo ? co << 16 : 0))
    i32c(2166136261 | 0), lget(L.orb), OP.i32_xor,
    lget(L.eo), i32c(5), OP.i32_shl, OP.i32_xor,
    lset(L.dHash),
    gget(G.needCo), OP.if, VOID,
      lget(L.dHash), lget(L.co), i32c(16), OP.i32_shl, OP.i32_xor, lset(L.dHash),
    OP.end,
    ...emitFnvSteps(),
    // dMeta = ((rem & 15) << 16) | ((orb & 31) << 11) | (eo & 2047)
    lget(L.rem), i32c(15), OP.i32_and, i32c(16), OP.i32_shl,
    lget(L.orb), i32c(31), OP.i32_and, i32c(11), OP.i32_shl, OP.i32_or,
    lget(L.eo), i32c(2047), OP.i32_and, OP.i32_or,
    lset(L.dMeta),
    // deadSlot = ((dHash ^ (dMeta * 31)) & 65535) << 2 (byte offset into u32 arrays)
    lget(L.dHash), lget(L.dMeta), i32c(31), OP.i32_mul, OP.i32_xor,
    i32c(65535), OP.i32_and, i32c(2), OP.i32_shl,
    lset(L.deadSlot),
    // if (deadHash[slot] === dHash && deadMeta[slot] === dMeta) return 0
    i32c(H.pDeadHash), load32(), lget(L.deadSlot), OP.i32_add, load32(), lget(L.dHash), OP.i32_eq,
    OP.if, VOID,
      i32c(H.pDeadMeta), load32(), lget(L.deadSlot), OP.i32_add, load32(), lget(L.dMeta), OP.i32_eq,
      OP.if, VOID, i32c(0), OP.return, OP.end,
    OP.end,
  OP.end,

  // Loop over moves i = 0 .. NM-1
  i32c(0), lset(L.foundAny),
  i32c(0), lset(L.i),
  i32c(H.pSkipTbl), load32(), lget(L.prevIdx), gget(G.NM), OP.i32_mul, OP.i32_add, lset(L.skipOff),
  lget(L.orb), gget(G.NM), OP.i32_mul, lset(L.edgeOff),
  lget(L.off), i32c(12), OP.i32_add, lset(L.nextOff),
  gget(G.pieceStride), lset(L.stride),

  OP.block, VOID,
    OP.loop, VOID,
      lget(L.i), gget(G.NM), OP.i32_ge_s, OP.br_if, 1,
      // if (!skipTbl[skipOff + i]) { ... }
      lget(L.skipOff), lget(L.i), OP.i32_add, load8u(), OP.i32_eqz,
      OP.if, VOID,
        // eid = edgeEffectId[edgeOff + i] (u16 -> *2)
        i32c(H.pEdgeEffectId), load32(), lget(L.edgeOff), lget(L.i), OP.i32_add, i32c(1), OP.i32_shl, OP.i32_add, load16u(),
        lset(L.eid),
        // nextOrb = edgeNextOrbit[edgeOff + i]
        i32c(H.pEdgeNextOrbit), load32(), lget(L.edgeOff), lget(L.i), OP.i32_add, OP.i32_add, load8u(),
        lset(L.nextOrb),
        // nextEo = eoMove[(eid * 2048 + eo) * 2]
        i32c(H.pEoMove), load32(),
        lget(L.eid), i32c(11), OP.i32_shl, lget(L.eo), OP.i32_add, i32c(1), OP.i32_shl,
        OP.i32_add, load16u(), lset(L.nextEo),
        // nextCo = needCo ? coMove[(eid * 2187 + co) * 2] : 0
        gget(G.needCo), OP.if, VOID,
          i32c(H.pCoMove), load32(),
          lget(L.eid), i32c(2187), OP.i32_mul, lget(L.co), OP.i32_add, i32c(1), OP.i32_shl,
          OP.i32_add, load16u(), lset(L.nextCo),
        OP.else,
          i32c(0), lset(L.nextCo),
        OP.end,
        // Unrolled 12-piece transition
        i32c(H.pPieceStep), load32(), lget(L.eid), i32c(24), OP.i32_mul, OP.i32_add, lset(L.pStepBase),
        ...emitPieceSteps(),
        // movePath[g] = i
        i32c(H.pMovePath), load32(), lget(L.g), OP.i32_add, lget(L.i), store8(),
        // Recurse
        lget(L.g), i32c(1), OP.i32_add,
        lget(L.limit),
        lget(L.nextOrb),
        lget(L.nextEo),
        lget(L.nextCo),
        lget(L.i),
        lget(L.hasWide), i32c(H.pIsWide), load32(), lget(L.i), OP.i32_add, load8u(), OP.i32_or,
        OP.call, ...uleb(FN.dfs),
        OP.if, VOID, i32c(1), lset(L.foundAny), OP.end,
        gget(G.stopped), OP.if, VOID, lget(L.foundAny), OP.return, OP.end,
      OP.end,
      lget(L.i), i32c(1), OP.i32_add, lset(L.i),
      OP.br, 0,
    OP.end,
  OP.end,

  // if (!foundAny && deadSlot >= 0) { deadHash[slot] = dHash; deadMeta[slot] = dMeta; }
  lget(L.foundAny), OP.i32_eqz,
  lget(L.deadSlot), i32c(0), OP.i32_ge_s,
  OP.i32_and,
  OP.if, VOID,
    i32c(H.pDeadHash), load32(), lget(L.deadSlot), OP.i32_add, lget(L.dHash), store32(),
    i32c(H.pDeadMeta), load32(), lget(L.deadSlot), OP.i32_add, lget(L.dMeta), store32(),
  OP.end,
  lget(L.foundAny),
]);

// ---- Assemble WebAssembly 1.0 Module ----
const typeSec = section(1, vec([
  // type 0: (i32, i32, i32) -> i32  (onHit)
  [0x60, ...vec([I32, I32, I32]), ...vec([I32])],
  // type 1: (i32 x 7) -> void       (reset)
  [0x60, ...vec([I32, I32, I32, I32, I32, I32, I32]), ...vec([])],
  // type 2: () -> i32               (getNodes)
  [0x60, ...vec([]), ...vec([I32])],
  // type 3: (i32 x 7) -> i32        (dfs)
  [0x60, ...vec([I32, I32, I32, I32, I32, I32, I32]), ...vec([I32])],
]));

const importSec = section(2, vec([
  [...str('env'), ...str('onHit'), 0x00, 0], // func type 0
  [...str('env'), ...str('memory'), 0x02, 0x00, ...uleb(16)], // min 16 pages (1 MB), growable
]));

const funcSec = section(3, vec([1, 2, 3]));

const globalSec = section(6, vec(
  Array.from({ length: 9 }, () => [I32, 0x01, ...i32c(0), OP.end])
));

const exportSec = section(7, vec([
  [...str('reset'), 0x00, FN.reset],
  [...str('getNodes'), 0x00, FN.getNodes],
  [...str('dfs'), 0x00, FN.dfs],
]));

const codeSec = section(10, vec([fnReset, fnGetNodes, fnDfs]));

const wasmBytes = Uint8Array.from([
  0x00, 0x61, 0x73, 0x6d, // \0asm
  0x01, 0x00, 0x00, 0x00, // version 1
  ...typeSec,
  ...importSec,
  ...funcSec,
  ...globalSec,
  ...exportSec,
  ...codeSec,
]);

if (!WebAssembly.validate(wasmBytes)) {
  throw new Error('Generated WASM failed WebAssembly.validate()!');
}

fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
fs.writeFileSync(OUT_PATH, wasmBytes);
console.log(`Built ${path.relative(process.cwd(), OUT_PATH)} (${wasmBytes.length} bytes, validated OK)`);

// ============================================================================
// Module 2: Presearch Cursor IDA* Kernel (src/wasm/presearch-kernel.wasm)
// Exact node-for-node parity with src/presearch-ida.mjs createPreSolveCursor.
// ============================================================================
const PRESEARCH_OUT = path.resolve(__dirname, '../src/wasm/presearch-kernel.wasm');

const OP_CTZ = 0x68;
const i32_ctz = OP_CTZ;

// Globals for presearch cursor:
// 0: sp, 1: depth, 2: np, 3: NM, 4: nPairs, 5: nOrbits, 6: endDown,
// 7: downMask, 8: endFrames, 9: continuePastGoal, 10: hasAuto, 11: rawStride (24*NM)
const PG = {
  sp: 0, depth: 1, np: 2, NM: 3, nPairs: 4, nOrbits: 5,
  endDown: 6, downMask: 7, endFrames: 8, continuePastGoal: 9,
  hasAuto: 10, rawStride: 11,
};

// Header pointers at mem[0..76] (u32):
const PH = {
  pCrossDist: 0,
  pNorms: 4,         // u8[np * 576]
  pRawMoves: 8,      // u8[np * 24 * NM]
  pNextFrame: 12,    // u8[24 * NM]
  pSkipTbl: 16,      // u8[(NM + 1) * NM]
  pPairSpecs: 20,    // i32[nPairs * 6]: (distPtr, len(2|4), i0, i1, i2, i3)
  pOrbitSpecs: 24,   // i32[nOrbits * 3]: (distPtr, i0, i1)
  pFrameEdges: 28,   // u32[NM * 24]
  pSCoords: 32,      // u8[maxS * np]
  pSFrame: 36,       // u8[maxS]
  pSMask: 40,        // u32[maxS]
  pSPrev: 44,        // u8[maxS]
  pSNext: 48,        // u8[maxS]
  pSEntered: 52,     // u8[maxS]
  pSMove: 56,        // u8[maxS]
};

// Functions:
// 0: import env.onHit(frame: i32) -> i32  (returns 1 if caller wants to yield/stop)
// 1: export configure(sp, depth, np, NM, nPairs, nOrbits, endDown, downMask, endFrames, continuePastGoal, hasAuto)
// 2: export getSp() -> i32
// 3: export stepCursor(nodeBudget: i32) -> i32 (returns nodes processed in this step)
const PFN = { onHit: 0, configure: 1, getSp: 2, stepCursor: 3 };

const pFnConfigure = emitFunc([], [
  lget(0), gset(PG.sp),
  lget(1), gset(PG.depth),
  lget(2), gset(PG.np),
  lget(3), gset(PG.NM),
  lget(4), gset(PG.nPairs),
  lget(5), gset(PG.nOrbits),
  lget(6), gset(PG.endDown),
  lget(7), gset(PG.downMask),
  lget(8), gset(PG.endFrames),
  lget(9), gset(PG.continuePastGoal),
  lget(10), gset(PG.hasAuto),
  lget(3), i32c(24), OP.i32_mul, gset(PG.rawStride),
]);

const pFnGetSp = emitFunc([], [gget(PG.sp)]);

// stepCursor(nodeBudget: 0) -> work (i32)
// Locals:
//  1: work
//  2: g
//  3: frame
//  4: off (pSCoords + g * np)
//  5: rem (depth - g)
//  6: h
//  7: fOff (frame * 24)
//  8: tmp
//  9: s (spec loop var / piece loop var)
// 10: specPtr
// 11: v (computed PDB index)
// 12: legalEnd
// 13: skipOff (pSkipTbl + sPrev[g] * NM)
// 14: next
// 15: advanced
// 16: curMask
// 17: nextMask
// 18: mRem (bit loop temp)
// 19: edgeBase (pFrameEdges + i * 96)
// 20: moveIdx (i)
// 21: nextOff (off + np)
// 22: normsBase (pNorms)
// 23: fBase (frame * 576)
const PL = {
  nodeBudget: 0, work: 1, g: 2, frame: 3, off: 4, rem: 5, h: 6, fOff: 7,
  tmp: 8, s: 9, specPtr: 10, v: 11, legalEnd: 12, skipOff: 13, next: 14,
  advanced: 15, curMask: 16, nextMask: 17, mRem: 18, edgeBase: 19,
  moveIdx: 20, nextOff: 21, normsBase: 22, fBase: 23,
};

// Helper: compute norm[pieceIdx][fOff + mem[off + pieceIdx]]
const emitNorm = (pieceIdxExpr) => [
  lget(PL.normsBase),
  ...pieceIdxExpr, i32c(576), OP.i32_mul, OP.i32_add,
  lget(PL.fOff), OP.i32_add,
  lget(PL.off), ...pieceIdxExpr, OP.i32_add, load8u(),
  OP.i32_add, load8u(),
];

const pFnStepCursor = emitFunc([[23, I32]], [
  i32c(0), lset(PL.work),
  i32c(PH.pNorms), load32(), lset(PL.normsBase),

  OP.block, VOID, // break 1 = exit main while
    OP.loop, VOID, // br 0 = continue main while
      // while (sp > 0 && work < nodeBudget)
      gget(PG.sp), OP.i32_eqz, OP.br_if, 1,
      lget(PL.work), lget(PL.nodeBudget), OP.i32_ge_s, OP.br_if, 1,

      // g = sp - 1; off = pSCoords + g * np
      gget(PG.sp), i32c(1), OP.i32_sub, ltee(PL.g),
      gget(PG.np), OP.i32_mul, i32c(PH.pSCoords), load32(), OP.i32_add, lset(PL.off),

      // if (!sEntered[g]) {
      i32c(PH.pSEntered), load32(), lget(PL.g), OP.i32_add, load8u(), OP.i32_eqz,
      OP.if, VOID,
        // sEntered[g] = 1; work++;
        i32c(PH.pSEntered), load32(), lget(PL.g), OP.i32_add, i32c(1), store8(),
        lget(PL.work), i32c(1), OP.i32_add, lset(PL.work),

        // frame = sFrame[g]; rem = depth - g; fOff = frame * 24
        i32c(PH.pSFrame), load32(), lget(PL.g), OP.i32_add, load8u(), ltee(PL.frame),
        i32c(24), OP.i32_mul, lset(PL.fOff),
        gget(PG.depth), lget(PL.g), OP.i32_sub, lset(PL.rem),

        // --- hFromCoords with early prune against rem ---
        // v = ((n0*24 + n1)*24 + n2)*24 + n3
        ...emitNorm([i32c(0)]), i32c(24), OP.i32_mul,
        ...emitNorm([i32c(1)]), OP.i32_add, i32c(24), OP.i32_mul,
        ...emitNorm([i32c(2)]), OP.i32_add, i32c(24), OP.i32_mul,
        ...emitNorm([i32c(3)]), OP.i32_add,
        i32c(PH.pCrossDist), load32(), OP.i32_add, load8u(),
        ltee(PL.h), lget(PL.rem), OP.i32_gt_s,
        OP.if, VOID,
          gget(PG.sp), i32c(1), OP.i32_sub, gset(PG.sp),
          OP.br, 2, // continue main while (depth: if=0, if_entered=1, loop=2)
        OP.end,

        // pairSpecs loop (s = 0 .. nPairs - 1)
        i32c(0), lset(PL.s),
        i32c(PH.pPairSpecs), load32(), lset(PL.specPtr),
        OP.block, VOID,
          OP.loop, VOID,
            lget(PL.s), gget(PG.nPairs), OP.i32_ge_s, OP.br_if, 1,
            // len = specPtr[4]
            lget(PL.specPtr), load32(4), i32c(2), OP.i32_eq,
            OP.if, VOID,
              ...emitNorm([lget(PL.specPtr), load32(8)]), i32c(24), OP.i32_mul,
              ...emitNorm([lget(PL.specPtr), load32(12)]), OP.i32_add,
              lset(PL.v),
            OP.else,
              ...emitNorm([lget(PL.specPtr), load32(8)]), i32c(24), OP.i32_mul,
              ...emitNorm([lget(PL.specPtr), load32(12)]), OP.i32_add, i32c(24), OP.i32_mul,
              ...emitNorm([lget(PL.specPtr), load32(16)]), OP.i32_add, i32c(24), OP.i32_mul,
              ...emitNorm([lget(PL.specPtr), load32(20)]), OP.i32_add,
              lset(PL.v),
            OP.end,
            lget(PL.specPtr), load32(0), lget(PL.v), OP.i32_add, load8u(),
            ltee(PL.tmp), lget(PL.h), OP.i32_gt_s,
            OP.if, VOID,
              lget(PL.tmp), ltee(PL.h), lget(PL.rem), OP.i32_gt_s,
              OP.if, VOID,
                gget(PG.sp), i32c(1), OP.i32_sub, gset(PG.sp),
                OP.br, 5, // exit pair block/loop & entered-if -> continue main while
              OP.end,
            OP.end,
            lget(PL.specPtr), i32c(24), OP.i32_add, lset(PL.specPtr),
            lget(PL.s), i32c(1), OP.i32_add, lset(PL.s),
            OP.br, 0,
          OP.end,
        OP.end,

        // orbitSpecs loop (if nOrbits > 0)
        gget(PG.nOrbits),
        OP.if, VOID,
          lget(PL.frame), i32c(576), OP.i32_mul, lset(PL.fBase),
          i32c(0), lset(PL.s),
          i32c(PH.pOrbitSpecs), load32(), lset(PL.specPtr),
          OP.block, VOID,
            OP.loop, VOID,
              lget(PL.s), gget(PG.nOrbits), OP.i32_ge_s, OP.br_if, 1,
              lget(PL.specPtr), load32(0),
              lget(PL.fBase),
              lget(PL.off), lget(PL.specPtr), load32(4), OP.i32_add, load8u(), i32c(24), OP.i32_mul, OP.i32_add,
              lget(PL.off), lget(PL.specPtr), load32(8), OP.i32_add, load8u(), OP.i32_add,
              OP.i32_add, load8u(),
              ltee(PL.tmp), lget(PL.h), OP.i32_gt_s,
              OP.if, VOID,
                lget(PL.tmp), ltee(PL.h), lget(PL.rem), OP.i32_gt_s,
                OP.if, VOID,
                  gget(PG.sp), i32c(1), OP.i32_sub, gset(PG.sp),
                  OP.br, 6, // exit orbit if/block/loop & entered-if -> continue main while
                OP.end,
              OP.end,
              lget(PL.specPtr), i32c(12), OP.i32_add, lset(PL.specPtr),
              lget(PL.s), i32c(1), OP.i32_add, lset(PL.s),
              OP.br, 0,
            OP.end,
          OP.end,
        OP.end,

        // if (h === 0) {
        lget(PL.h), OP.i32_eqz,
        OP.if, VOID,
          // legalEnd = (!endDown || (downMask & (1 << frame))) && (sMask[g] & endFrames)
          gget(PG.endDown), OP.i32_eqz,
          gget(PG.downMask), i32c(1), lget(PL.frame), OP.i32_shl, OP.i32_and, i32c(0), OP.i32_ne,
          OP.i32_or,
          i32c(PH.pSMask), load32(), lget(PL.g), i32c(2), OP.i32_shl, OP.i32_add, load32(),
          gget(PG.endFrames), OP.i32_and, i32c(0), OP.i32_ne,
          OP.i32_and,
          ltee(PL.legalEnd),
          OP.if, VOID,
            lget(PL.rem), OP.i32_eqz,
            OP.if, VOID,
              // emit hit to JS! If onHit returns 1 (shouldYield), exit loop after popping
              lget(PL.frame), OP.call, ...uleb(PFN.onHit), lset(PL.tmp),
              gget(PG.sp), i32c(1), OP.i32_sub, gset(PG.sp),
              lget(PL.tmp), OP.if, VOID, lget(PL.work), OP.return, OP.end,
              OP.br, 4, // continue main while
            OP.end,
            gget(PG.continuePastGoal), OP.i32_eqz,
            OP.if, VOID,
              gget(PG.sp), i32c(1), OP.i32_sub, gset(PG.sp),
              OP.br, 4, // continue main while
            OP.end,
          OP.end,
        OP.end,

        // if (g >= depth) { sp--; continue; }
        lget(PL.rem), OP.i32_eqz,
        OP.if, VOID,
          gget(PG.sp), i32c(1), OP.i32_sub, gset(PG.sp),
          OP.br, 2, // continue main while
        OP.end,
      OP.end, // end if (!sEntered[g])

      // Advance child loop:
      // skipOff = pSkipTbl + sPrev[g] * NM; next = sNext[g]; curMask = sMask[g]; advanced = 0
      i32c(PH.pSkipTbl), load32(),
      i32c(PH.pSPrev), load32(), lget(PL.g), OP.i32_add, load8u(), gget(PG.NM), OP.i32_mul,
      OP.i32_add, lset(PL.skipOff),
      i32c(PH.pSNext), load32(), lget(PL.g), OP.i32_add, load8u(), lset(PL.next),
      i32c(PH.pSMask), load32(), lget(PL.g), i32c(2), OP.i32_shl, OP.i32_add, load32(), lset(PL.curMask),
      i32c(0), lset(PL.advanced),

      OP.block, VOID, // break 1 = exit child loop
        OP.loop, VOID,
          lget(PL.next), gget(PG.NM), OP.i32_ge_s, OP.br_if, 1,
          lget(PL.next), ltee(PL.moveIdx), i32c(1), OP.i32_add, lset(PL.next),

          // if (skipTbl[skipOff + moveIdx]) continue
          lget(PL.skipOff), lget(PL.moveIdx), OP.i32_add, load8u(), OP.br_if, 0,

          // Compute nextMask via register bit-loop if hasAuto, else curMask
          gget(PG.hasAuto),
          OP.if, VOID,
            i32c(0), lset(PL.nextMask),
            lget(PL.curMask), lset(PL.mRem),
            i32c(PH.pFrameEdges), load32(), lget(PL.moveIdx), i32c(96), OP.i32_mul, OP.i32_add, lset(PL.edgeBase),
            OP.block, VOID,
              OP.loop, VOID,
                lget(PL.mRem), OP.i32_eqz, OP.br_if, 1,
                lget(PL.nextMask),
                lget(PL.edgeBase), lget(PL.mRem), i32_ctz, i32c(2), OP.i32_shl, OP.i32_add, load32(),
                OP.i32_or, lset(PL.nextMask),
                lget(PL.mRem), lget(PL.mRem), i32c(1), OP.i32_sub, OP.i32_and, lset(PL.mRem),
                OP.br, 0,
              OP.end,
            OP.end,
            lget(PL.nextMask), OP.i32_eqz, OP.br_if, 1, // if (!nextMask) continue child loop (depth: if=0, loop=1)
          OP.else,
            lget(PL.curMask), lset(PL.nextMask),
          OP.end,

          // Push child onto stack!
          i32c(PH.pSNext), load32(), lget(PL.g), OP.i32_add, lget(PL.next), store8(),
          i32c(PH.pSMove), load32(), lget(PL.g), OP.i32_add, lget(PL.moveIdx), store8(),

          // Transition all np piece coordinates:
          // sCoords[nextOff + p] = rawMoves[p * rawStride + sCoords[off + p] * NM + moveIdx]
          lget(PL.off), gget(PG.np), OP.i32_add, lset(PL.nextOff),
          i32c(0), lset(PL.s),
          i32c(PH.pRawMoves), load32(), lget(PL.moveIdx), OP.i32_add, lset(PL.specPtr),
          OP.block, VOID,
            OP.loop, VOID,
              lget(PL.s), gget(PG.np), OP.i32_ge_s, OP.br_if, 1,
              lget(PL.nextOff), lget(PL.s), OP.i32_add,
              lget(PL.specPtr),
              lget(PL.off), lget(PL.s), OP.i32_add, load8u(), gget(PG.NM), OP.i32_mul,
              OP.i32_add, load8u(),
              store8(),
              lget(PL.specPtr), gget(PG.rawStride), OP.i32_add, lset(PL.specPtr),
              lget(PL.s), i32c(1), OP.i32_add, lset(PL.s),
              OP.br, 0,
            OP.end,
          OP.end,

          // sFrame[sp] = nextFrameTbl[sFrame[g] * NM + moveIdx]
          i32c(PH.pSFrame), load32(), gget(PG.sp), OP.i32_add,
          i32c(PH.pNextFrame), load32(),
          i32c(PH.pSFrame), load32(), lget(PL.g), OP.i32_add, load8u(), gget(PG.NM), OP.i32_mul, OP.i32_add,
          lget(PL.moveIdx), OP.i32_add, load8u(),
          store8(),
          // sMask[sp] = nextMask; sPrev[sp] = moveIdx; sNext[sp] = 0; sEntered[sp] = 0; sp++
          i32c(PH.pSMask), load32(), gget(PG.sp), i32c(2), OP.i32_shl, OP.i32_add, lget(PL.nextMask), store32(),
          i32c(PH.pSPrev), load32(), gget(PG.sp), OP.i32_add, lget(PL.moveIdx), store8(),
          i32c(PH.pSNext), load32(), gget(PG.sp), OP.i32_add, i32c(0), store8(),
          i32c(PH.pSEntered), load32(), gget(PG.sp), OP.i32_add, i32c(0), store8(),
          gget(PG.sp), i32c(1), OP.i32_add, gset(PG.sp),
          i32c(1), lset(PL.advanced),
          OP.br, 1, // break child loop
        OP.end,
      OP.end,

      // if (!advanced) sp--;
      lget(PL.advanced), OP.i32_eqz,
      OP.if, VOID, gget(PG.sp), i32c(1), OP.i32_sub, gset(PG.sp), OP.end,
      OP.br, 0, // continue main while
    OP.end,
  OP.end,
  lget(PL.work),
]);

const pTypeSec = section(1, vec([
  [0x60, ...vec([I32]), ...vec([I32])],                                              // type 0: onHit(frame)->i32
  [0x60, ...vec(Array(11).fill(I32)), ...vec([])],                                   // type 1: configure(11 x i32)
  [0x60, ...vec([]), ...vec([I32])],                                                 // type 2: getSp()->i32
  [0x60, ...vec([I32]), ...vec([I32])],                                              // type 3: stepCursor(budget)->i32
]));
const pImportSec = section(2, vec([
  [...str('env'), ...str('onHit'), 0x00, 0],
  [...str('env'), ...str('memory'), 0x02, 0x00, ...uleb(16)],
]));
const pFuncSec = section(3, vec([1, 2, 3]));
const pGlobalSec = section(6, vec(Array.from({ length: 12 }, () => [I32, 0x01, ...i32c(0), OP.end])));
const pExportSec = section(7, vec([
  [...str('configure'), 0x00, PFN.configure],
  [...str('getSp'), 0x00, PFN.getSp],
  [...str('stepCursor'), 0x00, PFN.stepCursor],
]));
const pCodeSec = section(10, vec([pFnConfigure, pFnGetSp, pFnStepCursor]));

const presearchBytes = Uint8Array.from([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  ...pTypeSec, ...pImportSec, ...pFuncSec, ...pGlobalSec, ...pExportSec, ...pCodeSec,
]);
if (!WebAssembly.validate(presearchBytes)) {
  throw new Error('Generated presearch-kernel.wasm failed WebAssembly.validate()!');
}
fs.writeFileSync(PRESEARCH_OUT, presearchBytes);
console.log(`Built ${path.relative(process.cwd(), PRESEARCH_OUT)} (${presearchBytes.length} bytes, validated OK)`);
