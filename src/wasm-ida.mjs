// Optional WebAssembly IDA* hot-kernel runner for wide-endgame.mjs.
// Works seamlessly in both Node.js and Web Workers / Browsers with zero
// external dependencies and instant transparent fallback to pure JS.

let compiledModule = null;
let loadPromise = null;
let loadFailed = false;

const WASM_URL = new URL('./wasm/ida-kernel.wasm', import.meta.url);

async function loadWasmBytes() {
  if (typeof process !== 'undefined' && process.versions?.node) {
    const fs = await import('node:fs/promises');
    return fs.readFile(WASM_URL);
  }
  const res = await fetch(WASM_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export function warmupWasmKernel() {
  if (compiledModule || loadFailed) return loadPromise;
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        if (typeof WebAssembly === 'undefined') { loadFailed = true; return null; }
        const bytes = await loadWasmBytes();
        compiledModule = await WebAssembly.compile(bytes);
        return compiledModule;
      } catch {
        loadFailed = true;
        return null;
      }
    })();
  }
  return loadPromise;
}

// Synchronous compile on Node.js so CLI tests & cold starts get WASM immediately.
if (typeof process !== 'undefined' && process.versions?.node && typeof WebAssembly !== 'undefined') {
  try {
    const fs = await import('node:fs');
    const bytes = fs.readFileSync(WASM_URL);
    compiledModule = new WebAssembly.Module(bytes);
  } catch {
    loadFailed = true;
  }
} else {
  warmupWasmKernel();
}

export const isWasmReady = () => compiledModule !== null;

const DEAD_SIZE = 1 << 16;
const HEADER_BYTES = 256;
const align4 = n => (n + 3) & ~3;

// Cache packed linear memory + instantiated WASM module per orbitInfo object.
const INSTANCE_CACHE = new WeakMap();

function getRunner(info, isWideMove) {
  if (!compiledModule) return null;
  let runner = INSTANCE_CACHE.get(info);
  if (runner) {
    // Update isWideMove flags (same move-set may be queried with/without wide)
    runner.u8.set(isWideMove, runner.ptrs.pIsWide);
    return runner;
  }
  const { NM, orbitCount, eoDist, coDist, pairPdbs, eoMove, coMove, edgeEffectId, edgeNextOrbit, skipTbl, pieceStepFlat } = info;
  const pieceStride = pieceStepFlat[0].length;

  // Compute aligned byte offsets inside linear memory
  let cursor = HEADER_BYTES;
  const alloc = bytes => { const off = cursor; cursor = align4(cursor + bytes); return off; };
  const ptrs = {
    pEoDist: alloc(eoDist.byteLength),
    pCoDist: alloc(coDist.byteLength),
    pPair0: alloc(pairPdbs[0].byteLength),
    pPair1: alloc(pairPdbs[1].byteLength),
    pPair2: alloc(pairPdbs[2].byteLength),
    pPair3: alloc(pairPdbs[3].byteLength),
    pPair4: alloc(pairPdbs[4].byteLength),
    pPair5: alloc(pairPdbs[5].byteLength),
    pEoMove: alloc(eoMove.byteLength),
    pCoMove: alloc(coMove.byteLength),
    pEdgeEffectId: alloc(edgeEffectId.byteLength),
    pEdgeNextOrbit: alloc(edgeNextOrbit.byteLength),
    pSkipTbl: alloc(skipTbl.byteLength),
    pPieceStep: alloc(12 * pieceStride),
    pIsWide: alloc(NM),
    pDeadHash: alloc(DEAD_SIZE * 4),
    pDeadMeta: alloc(DEAD_SIZE * 4),
    pSCoords: alloc(16 * 12),
    pMovePath: alloc(16),
  };

  const pages = Math.max(16, Math.ceil(cursor / 65536) + 1);
  const memory = new WebAssembly.Memory({ initial: pages });
  const u8 = new Uint8Array(memory.buffer);
  const u16 = new Uint16Array(memory.buffer);
  const u32 = new Uint32Array(memory.buffer);

  // Write pointer header (matches H offsets in tools/build-wasm.mjs)
  const headerVals = [
    ptrs.pEoDist, ptrs.pCoDist,
    ptrs.pPair0, ptrs.pPair1, ptrs.pPair2, ptrs.pPair3, ptrs.pPair4, ptrs.pPair5,
    ptrs.pEoMove, ptrs.pCoMove, ptrs.pEdgeEffectId, ptrs.pEdgeNextOrbit,
    ptrs.pSkipTbl, ptrs.pPieceStep, ptrs.pIsWide, ptrs.pDeadHash, ptrs.pDeadMeta,
    ptrs.pSCoords, ptrs.pMovePath,
  ];
  for (let i = 0; i < headerVals.length; i++) u32[i] = headerVals[i];

  // Copy static tables once
  u8.set(eoDist, ptrs.pEoDist);
  u8.set(coDist, ptrs.pCoDist);
  for (let g = 0; g < 6; g++) u8.set(pairPdbs[g], ptrs[`pPair${g}`]);
  u16.set(eoMove, ptrs.pEoMove >> 1);
  u16.set(coMove, ptrs.pCoMove >> 1);
  u16.set(edgeEffectId, ptrs.pEdgeEffectId >> 1);
  u8.set(edgeNextOrbit, ptrs.pEdgeNextOrbit);
  u8.set(skipTbl, ptrs.pSkipTbl);
  for (let p = 0; p < 12; p++) u8.set(pieceStepFlat[p], ptrs.pPieceStep + p * pieceStride);
  u8.set(isWideMove, ptrs.pIsWide);

  let hitHandler = null;
  const instance = new WebAssembly.Instance(compiledModule, {
    env: {
      memory,
      onHit: (g, orb, hasWide) => (hitHandler ? hitHandler(g, orb, hasWide) : 0),
    },
  });

  runner = {
    instance,
    memory,
    u8,
    deadHashView: new Uint32Array(memory.buffer, ptrs.pDeadHash, DEAD_SIZE),
    deadMetaView: new Uint32Array(memory.buffer, ptrs.pDeadMeta, DEAD_SIZE),
    sCoordsView: new Uint8Array(memory.buffer, ptrs.pSCoords, 16 * 12),
    movePathView: new Uint8Array(memory.buffer, ptrs.pMovePath, 16),
    ptrs,
    pieceStride,
    setHitHandler(fn) { hitHandler = fn; },
  };
  INSTANCE_CACHE.set(info, runner);
  return runner;
}

/**
 * Runs the orbit-aware wide-endgame IDA* loop in WebAssembly linear memory.
 * Returns `{ nodes }` or `null` if WASM is not ready (caller falls back to JS).
 */
export function runWideIdaWasm(info, params) {
  const {
    initCoords, initEo, initCo, isWideMove,
    minDepth, maxDepth, nodeLimit, needCo, requireWide,
    verifyHit, deadline,
  } = params;
  const runner = getRunner(info, isWideMove);
  if (!runner) return null;

  runner.deadHashView.fill(0);
  runner.deadMetaView.fill(0);
  for (let p = 0; p < 12; p++) runner.sCoordsView[p] = initCoords[p];

  let stopFlag = false;
  runner.setHitHandler((g, orb, hasWide) => {
    const res = verifyHit(g, orb, hasWide, runner.movePathView);
    if (res & 2) stopFlag = true;
    return res;
  });

  const { reset, dfs, getNodes } = runner.instance.exports;
  reset(
    nodeLimit >>> 0,
    needCo ? 1 : 0,
    requireWide ? 1 : 0,
    info.goalOrbitMask | 0,
    info.NM | 0,
    info.orbitCount | 0,
    runner.pieceStride | 0,
  );

  for (let d = minDepth; d <= maxDepth && !stopFlag; d++) {
    if (deadline < Infinity && performance.now() >= deadline) break;
    dfs(0, d, 0, initEo, initCo, info.NM, 0);
    if (getNodes() >= nodeLimit) break;
  }
  runner.setHitHandler(null);
  return { nodes: getNodes() };
}
