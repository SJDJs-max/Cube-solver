// 2D & 3D Stage Focus Stickering Mask (Feature 4).
// During playback, highlights the pieces relevant to the active stage (Cross,
// solved + active F2L slots, or full cube for LL) across all 6 cross colors.
import * as C from '../src/cube.mjs';
import { COLOR_ROT } from '../src/orientation.mjs';
import { solutionRows } from './result-view.mjs';

// Exact cubing.js 3x3x3 orbit order (verified against cube3x3x3.kpuzzle()):
const CUBING_EDGES = ['UF', 'UR', 'UB', 'UL', 'DF', 'DR', 'DB', 'DL', 'FR', 'FL', 'BR', 'BL']
  .map(s => [...s].sort().join(''));
const CUBING_CORNERS = ['UFR', 'UBR', 'UBL', 'UFL', 'DFR', 'DFL', 'DBL', 'DBR']
  .map(s => [...s].sort().join(''));

const CANON_CROSS = [C.EDGE.DR, C.EDGE.DF, C.EDGE.DL, C.EDGE.DB];
const CANON_SLOTS = [
  { name: 'FR', c: C.CORNER.DFR, e: C.EDGE.FR },
  { name: 'FL', c: C.CORNER.DLF, e: C.EDGE.FL },
  { name: 'BL', c: C.CORNER.DBL, e: C.EDGE.BL },
  { name: 'BR', c: C.CORNER.DRB, e: C.EDGE.BR },
];

// Map canonical piece IDs (with D=bottom) to actual home piece keys on a cube
// whose cross color is `color` (by applying COLOR_ROT[color] to solved state).
const COLOR_PIECE_CACHE = new Map();
function colorPiecesFor(color) {
  if (COLOR_PIECE_CACHE.has(color)) return COLOR_PIECE_CACHE.get(color);
  const st = C.applyAlg(C.solvedState(), COLOR_ROT[color] || '');
  const edgeKey = pos => C.EDGE_FACES[C.edgeAt(st, pos)].slice().sort().join('');
  const cornerKey = pos => C.CORNER_FACES[C.cornerAt(st, pos)].slice().sort().join('');
  const cross = CANON_CROSS.map(edgeKey);
  const slots = Object.fromEntries(CANON_SLOTS.map(s => [s.name, [cornerKey(s.c), edgeKey(s.e)]]));
  const data = { cross, slots, allSlots: Object.values(slots).flat() };
  COLOR_PIECE_CACHE.set(color, data);
  return data;
}

const LL_STAGES = new Set(['ZBLS', 'OLS', 'VLS', 'WV', 'SV', 'CLS', 'ZBLL', 'OLL', 'PLL', 'COLL', 'OLLCP', '1LLL', 'AUF']);

/**
 * Compute focused piece keys (and cubing.js 3D mask string) for the given
 * solution and playback move index.
 * Returns `{ keys: Set<string> | null, orbitMask: string | null, label: string }`.
 * `keys === null` means show the full cube with no dimming.
 */
export function computeStageFocus(result, moveIdx) {
  if (!result || !result.steps?.length) return { keys: null, orbitMask: null, label: '' };
  const rows = solutionRows(result);
  if (!rows.length) return { keys: null, orbitMask: null, label: '' };

  // Find active row at playbackMove (the step currently being executed or just completed)
  let activeIdx = rows.findIndex(r => moveIdx <= r.endMove);
  if (activeIdx < 0) activeIdx = rows.length - 1;
  const active = rows[activeIdx];
  const color = result.color || 'D';
  const cp = colorPiecesFor(color);

  if (LL_STAGES.has(active.stage)) {
    return { keys: null, orbitMask: null, label: active.stage };
  }

  const keys = new Set(C.COLOR_NAMES); // always keep all 6 centers visible
  for (const k of cp.cross) keys.add(k);

  if (active.stage === 'Cross' || active.stage === 'PsCross') {
    return { keys, orbitMask: toOrbitMask(keys), label: 'Cross' };
  }

  // XCross / XXCross / XXXCross / XXXXCross or F2L: include all slots mentioned
  // up through the active row (or all F2L slots if stage is multi-pair/keyhole without named slots).
  let addedSlot = false;
  for (let i = 0; i <= activeIdx; i++) {
    const r = rows[i];
    if (r.slot) {
      for (const name of String(r.slot).split('+')) {
        const pair = cp.slots[name.trim()];
        if (pair) { pair.forEach(k => keys.add(k)); addedSlot = true; }
      }
    }
    if (r.stage === 'XXCross' || r.stage === 'XXXCross' || r.stage === 'XXXXCross' || r.stage === 'XCross' || r.keyhole) {
      // Include all F2L slots for multi-slot presolves where exact slot names may vary by frame
      if (!r.slot) { cp.allSlots.forEach(k => keys.add(k)); addedSlot = true; }
    }
  }
  if (!addedSlot && active.stage === 'F2L') {
    cp.allSlots.forEach(k => keys.add(k));
  }
  return { keys, orbitMask: toOrbitMask(keys), label: active.stage };
}

function toOrbitMask(keys) {
  const edges = CUBING_EDGES.map(k => (keys.has(k) ? '-' : 'I')).join('');
  const corners = CUBING_CORNERS.map(k => (keys.has(k) ? '-' : 'I')).join('');
  return `EDGES:${edges},CORNERS:${corners},CENTERS:------`;
}
