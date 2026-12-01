// Optional WebAssembly IDA* cursor runner for src/presearch-ida.mjs.
// Guarantees 100% identical node-for-node traversal and candidate emission
// while running in zero-GC linear memory (transparent JS fallback if unavailable).

let compiledModule = null;
let loadPromise = null;
let loadFailed = false;

const WASM_URL = new URL('./wasm/presearch-kernel.wasm', import.meta.url);

async function loadWasmBytes() {
  if (typeof process !== 'undefined' && process.versions?.node) {
    const fs = await import('node:fs/promises');
    return fs.readFile(WASM_URL);
  }
  const res = await fetch(WASM_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export function warmupPresearchWasm() {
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

if (typeof process !== 'undefined' && process.versions?.node && typeof WebAssembly !== 'undefined') {
  try {
    const fs = await import('node:fs');
    compiledModule = new WebAssembly.Module(fs.readFileSync(WASM_URL));
  } catch {
    loadFailed = true;
  }
} else {
  warmupPresearchWasm();
}

export const isPresearchWasmReady = () => compiledModule !== null;

const HEADER_BYTES = 128;
const MAX_STACK = 24;
const align4 = n => (n + 3) & ~3;

// Cache one WASM instance + packed static PDB tables per (plan, skipTbl) pair.
const PLAN_CACHE = new WeakMap();

function getPlanRunner(plan, info, skipTbl) {
  if (!compiledModule) return null;
  let bySkip = PLAN_CACHE.get(plan);
  if (!bySkip) { bySkip = new WeakMap(); PLAN_CACHE.set(plan, bySkip); }
  const cached = bySkip.get(skipTbl);
  if (cached) return cached;

  const np = plan.np;
  const NM = info.tokens.length;
  const pairSpecs = plan.pairSpecs;
  const orbitSpecs = plan.orbitSpecs;

  // Deduplicate shared dist buffers inside this plan's linear memory
  const distOffsets = new Map();
  let cursor = HEADER_BYTES;
  const alloc = bytes => { const off = cursor; cursor = align4(cursor + bytes); return off; };
  const allocDist = dist => {
    if (distOffsets.has(dist)) return distOffsets.get(dist);
    const off = alloc(dist.byteLength);
    distOffsets.set(dist, off);
    return off;
  };

  const pCrossDist = allocDist(plan.crossDist);
  const pairPtrs = pairSpecs.map(sp => allocDist(sp.dist));
  const orbitPtrs = orbitSpecs.map(ob => allocDist(ob.dist));

  const pNorms = alloc(np * 576);
  const pRawMoves = alloc(np * 24 * NM);
  const pNextFrame = alloc(info.nextFrame.byteLength);
  const pSkipTbl = alloc(skipTbl.byteLength);
  const pPairSpecs = alloc(Math.max(1, pairSpecs.length) * 24);
  const pOrbitSpecs = alloc(Math.max(1, orbitSpecs.length) * 12);
  const pFrameEdges = alloc(NM * 24 * 4);

  const pSCoords = alloc(MAX_STACK * np);
  const pSFrame = alloc(MAX_STACK);
  const pSMask = alloc(MAX_STACK * 4);
  const pSPrev = alloc(MAX_STACK);
  const pSNext = alloc(MAX_STACK);
  const pSEntered = alloc(MAX_STACK);
  const pSMove = alloc(MAX_STACK);

  const pages = Math.max(16, Math.ceil(cursor / 65536) + 1);
  const memory = new WebAssembly.Memory({ initial: pages });
  const u8 = new Uint8Array(memory.buffer);
  const u32 = new Uint32Array(memory.buffer);

  // Header pointers (matches PH offsets in tools/build-wasm.mjs)
  const header = [
    pCrossDist, pNorms, pRawMoves, pNextFrame, pSkipTbl, pPairSpecs, pOrbitSpecs, pFrameEdges,
    pSCoords, pSFrame, pSMask, pSPrev, pSNext, pSEntered, pSMove,
  ];
  for (let i = 0; i < header.length; i++) u32[i] = header[i];

  // Copy static PDB & transition tables once
  for (const [dist, off] of distOffsets) u8.set(dist, off);
  for (let p = 0; p < np; p++) u8.set(plan.norms[p], pNorms + p * 576);
  const rawStride = 24 * NM;
  for (let p = 0; p < np; p++) u8.set(plan.rawMoves[p], pRawMoves + p * rawStride);
  u8.set(info.nextFrame, pNextFrame);
  u8.set(skipTbl, pSkipTbl);

  for (let s = 0; s < pairSpecs.length; s++) {
    const sp = pairSpecs[s], base = (pPairSpecs >> 2) + s * 6;
    u32[base] = pairPtrs[s];
    u32[base + 1] = sp.idx.length;
    u32[base + 2] = sp.idx[0] ?? 0;
    u32[base + 3] = sp.idx[1] ?? 0;
    u32[base + 4] = sp.idx[2] ?? 0;
    u32[base + 5] = sp.idx[3] ?? 0;
  }
  for (let o = 0; o < orbitSpecs.length; o++) {
    const ob = orbitSpecs[o], base = (pOrbitSpecs >> 2) + o * 3;
    u32[base] = orbitPtrs[o];
    u32[base + 1] = ob.i0;
    u32[base + 2] = ob.i1;
  }

  let hitHandler = null;
  const instance = new WebAssembly.Instance(compiledModule, {
    env: {
      memory,
      onHit: frame => (hitHandler ? hitHandler(frame) : 0),
    },
  });

  const runner = {
    instance,
    np,
    NM,
    nPairs: pairSpecs.length,
    nOrbits: orbitSpecs.length,
    frameEdgesView: new Uint32Array(memory.buffer, pFrameEdges, NM * 24),
    sCoordsView: new Uint8Array(memory.buffer, pSCoords, MAX_STACK * np),
    sFrameView: new Uint8Array(memory.buffer, pSFrame, MAX_STACK),
    sMaskView: new Uint32Array(memory.buffer, pSMask, MAX_STACK),
    sPrevView: new Uint8Array(memory.buffer, pSPrev, MAX_STACK),
    sNextView: new Uint8Array(memory.buffer, pSNext, MAX_STACK),
    sEnteredView: new Uint8Array(memory.buffer, pSEntered, MAX_STACK),
    sMoveView: new Uint8Array(memory.buffer, pSMove, MAX_STACK),
    lastEdgesTag: null,
    setHitHandler(fn) { hitHandler = fn; },
  };
  bySkip.set(skipTbl, runner);
  return runner;
}

/**
 * Steps a `createPreSolveCursor` state in WebAssembly linear memory.
 * Returns `{ work, sp }` or `null` if WASM cannot handle this cursor (fallback to JS).
 */
export function stepPresearchWasm(plan, info, skipTbl, state) {
  const {
    sp, depth, endDown, downMask, endFrames, continuePastGoal,
    sCoords, sFrame, sMask, sPrev, sNext, sEntered, sMove,
    frameEdgesFlat, nodeBudget, onHit,
  } = state;
  if (depth + 2 > MAX_STACK) return null;
  const runner = getPlanRunner(plan, info, skipTbl);
  if (!runner) return null;

  const hasAuto = frameEdgesFlat ? 1 : 0;
  if (hasAuto && runner.lastEdgesTag !== frameEdgesFlat) {
    runner.frameEdgesView.set(frameEdgesFlat);
    runner.lastEdgesTag = frameEdgesFlat;
  }

  // Copy active stack slice in (<= ~350 bytes)
  const len = Math.min(sp + 1, depth + 2);
  runner.sCoordsView.set(sCoords.subarray(0, len * runner.np));
  runner.sFrameView.set(sFrame.subarray(0, len));
  runner.sMaskView.set(sMask.subarray(0, len));
  runner.sPrevView.set(sPrev.subarray(0, len));
  runner.sNextView.set(sNext.subarray(0, len));
  runner.sEnteredView.set(sEntered.subarray(0, len));
  runner.sMoveView.set(sMove.subarray(0, depth + 1));

  runner.setHitHandler(frame => onHit(frame, runner.sMoveView));
  const { configure, stepCursor, getSp } = runner.instance.exports;
  configure(
    sp, depth, runner.np, runner.NM, runner.nPairs, runner.nOrbits,
    endDown ? 1 : 0, downMask | 0, endFrames | 0, continuePastGoal ? 1 : 0, hasAuto,
  );
  const budget = Number.isFinite(nodeBudget) ? Math.min(0x3fffffff, Math.max(0, nodeBudget | 0)) : 0x3fffffff;
  const work = stepCursor(budget);
  const newSp = getSp();
  runner.setHitHandler(null);

  // Copy updated stack slice back out
  if (newSp > 0) {
    const outLen = Math.min(newSp + 1, depth + 2);
    sCoords.set(runner.sCoordsView.subarray(0, outLen * runner.np));
    sFrame.set(runner.sFrameView.subarray(0, outLen));
    sMask.set(runner.sMaskView.subarray(0, outLen));
    sPrev.set(runner.sPrevView.subarray(0, outLen));
    sNext.set(runner.sNextView.subarray(0, outLen));
    sEntered.set(runner.sEnteredView.subarray(0, outLen));
    sMove.set(runner.sMoveView.subarray(0, depth + 1));
  }
  return { work, sp: newSp };
}
