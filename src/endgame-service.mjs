// Unified Endgame Service (P0 #2 convergence).
// Provides one cohesive entry point over:
//   - WASM/JS 24-frame orbit-aware wide/slice/face last-slot IDA* (wide-endgame.mjs)
//   - Shared 4-move reverse solved ball direct LL-skip collision (wide-endgame.mjs)
//   - 2-slot multislotting micro-search (wide-endgame.mjs)
//   - General meet-in-the-middle search with forward macro seeds (endgame-search.mjs)
// Ensures normal and extreme modes share tables, reverse solved balls, and caches
// without duplicate builders or divergent search paths.
import { meetInMiddle } from './endgame-search.mjs';
import { searchWideLastSlot, searchDirectSolved, searchMultislot, isWasmReady } from './wide-endgame.mjs';

export {
  meetInMiddle as solveMeetInMiddle,
  searchWideLastSlot as solveLastSlot,
  searchDirectSolved as solveDirect,
  searchMultislot as solveMultislot,
  isWasmReady,
};

/**
 * Fast 1-look direct-to-solved probe using the shared 4-move reverse solved ball.
 * Returns matching algorithms sorted by HTM without disturbing the caller's budget.
 */
export function probeDirectSolved(st, moves, opts = {}) {
  return searchDirectSolved(st, {
    moves,
    reverseRadius: opts.reverseRadius ?? 4,
    forwardDepth: opts.forwardDepth ?? 3,
    nodeLimit: opts.nodeLimit ?? 4000,
    maxHits: opts.maxHits ?? 3,
    deadline: opts.deadline ?? Infinity,
  });
}
