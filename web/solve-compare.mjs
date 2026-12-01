// "Compare My Solve" analyzer & coaching diagnostics — Feature 3.
// Parses plain move sequences or csTimer reconstructions, auto-detects cross
// color and physical stage boundaries (Cross / F2L 1..4 / OLL / PLL / ZBLL),
// highlights bottlenecks, compares against the solver's best solution, and
// lets the user branch from any bottleneck checkpoint into the solver.
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { centersAfter, correctCenterOrientation } from '../src/centers.mjs';
import { COLOR_ROT, reframeState } from '../src/orientation.mjs';
import { crossSolved, solvedMask, popcount, topOriented } from '../src/search-task.mjs';
import { COLOR_CN } from './cube-view.mjs';

const isRotTok = t => /^[xyz](2|')?$/.test(t);

/**
 * Strips csTimer/alg.cubing.net comments (// ..., /* ... *\/, parentheses) and
 * extracts valid WCA move tokens.
 */
export function parseUserSolveTokens(raw) {
  const cleaned = String(raw || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/[()[\],;]/g, ' ')
    .replace(/’/g, "'")
    .trim();
  const out = [];
  const invalid = [];
  for (const part of cleaned.split(/\s+/).filter(Boolean)) {
    const norm = part.replace(/(?:2'|'2)$/, '2');
    if (C.MOVES.has(norm)) out.push(norm);
    else invalid.push(part);
  }
  return { tokens: out, invalid };
}

// Determine which physical color is on the D face after a move sequence.
function bottomColorAfter(alg) {
  const pos = centersAfter(alg);
  // pos[i] is the 3D vector of center i (U,R,F,D,L,B); D normal is [0,-1,0]
  const idx = pos.findIndex(v => v[0] === 0 && v[1] === -1 && v[2] === 0);
  return idx >= 0 ? C.COLOR_NAMES[idx] : 'D';
}

/**
 * Analyzes a user's solve on `scramble`.
 * Returns `{ ok, error, color, inspection, stages, totalHtm, totalMcc, totalRot, solved, bottleneckIndex }`.
 */
export function analyzeUserSolve(scramble, rawSolve) {
  const { tokens, invalid } = parseUserSolveTokens(rawSolve);
  if (!tokens.length) {
    return { ok: false, error: invalid.length ? `无法识别动作：${invalid.slice(0, 4).join(' ')}` : '请先输入你的复原步骤。' };
  }
  const scrTokens = String(scramble || '').trim().split(/\s+/).filter(Boolean);
  if (!scrTokens.length || scrTokens.some(t => !C.MOVES.has(t))) {
    return { ok: false, error: '当前打乱无效，无法复盘。' };
  }

  // Split leading inspection rotations
  let inspEnd = 0;
  while (inspEnd < tokens.length && isRotTok(tokens[inspEnd])) inspEnd++;
  const inspection = tokens.slice(0, inspEnd).join(' ');
  const execTokens = tokens.slice(inspEnd);
  if (!execTokens.length) {
    return { ok: false, error: '仅包含观察转体，缺少复原动作。' };
  }

  // Auto-detect cross bottom color from the inspection orientation; if no Cross
  // is ever seen on that color (e.g., user rotated mid-Cross instead of leading
  // inspection), fall back to the color that achieves the furthest milestone.
  const primaryColor = bottomColorAfter(inspection);
  const scrAlg = scrTokens.join(' ');
  const evaluateForColor = (color) => {
    const colorRot = COLOR_ROT[color] || '';
    const stateAfterPrefix = prefixToks => {
      const full = [scrAlg, inspection, ...prefixToks].filter(Boolean).join(' ');
      const st = C.applyAlg(C.solvedState(), correctCenterOrientation(full));
      return reframeState(st, colorRot);
    };

    const stages = [];
    let stageStart = 0;
    let sawCross = false;
    let crossEndIdx = Infinity;
    let prevPairs = 0;
    let sawOll = false;

    const initSt = stateAfterPrefix([]);
    if (crossSolved(initSt)) {
      sawCross = true;
      crossEndIdx = 0;
      prevPairs = popcount(solvedMask(initSt));
    }

    const pushStage = (name, start, end, extra = {}) => {
      const slice = execTokens.slice(start, end);
      const alg = slice.join(' ');
      const htm = S.htmOf(slice);
      const rot = S.rotCount(slice);
      const mcc = slice.length ? S.mccOf(alg, slice) : 0;
      stages.push({
        stage: name,
        alg,
        htm,
        mcc,
        rot,
        prefixAlg: execTokens.slice(0, end).join(' '),
        ...extra,
      });
    };

    let curSt = initSt;
    for (let i = 0; i < execTokens.length; i++) {
      curSt = stateAfterPrefix(execTokens.slice(0, i + 1));
      const isCross = crossSolved(curSt);
      const pairs = isCross ? popcount(solvedMask(curSt)) : 0;

      if (!sawCross && isCross) {
        sawCross = true;
        crossEndIdx = i + 1;
        prevPairs = pairs;
        const crossName = pairs ? `${'X'.repeat(Math.min(4, pairs))}Cross` : 'Cross';
        pushStage(crossName, stageStart, i + 1, { canBranch: pairs < 4 || !C.isSolved(curSt), pairs });
        stageStart = i + 1;
        if (pairs === 4 && topOriented(curSt)) sawOll = true;
        continue;
      }
      if (sawCross && isCross && pairs > prevPairs) {
        const gained = pairs - prevPairs;
        const stageName = pairs === 4 && topOriented(curSt) && i + 1 < execTokens.length ? 'F2L/OLS' : `F2L #${pairs}`;
        pushStage(stageName, stageStart, i + 1, { canBranch: pairs < 4 || !C.isSolved(curSt), pairs, gained });
        prevPairs = pairs;
        stageStart = i + 1;
        if (pairs === 4 && topOriented(curSt)) sawOll = true;
        continue;
      }
      if (sawCross && prevPairs === 4 && !sawOll && topOriented(curSt) && !C.isSolved(curSt)) {
        sawOll = true;
        pushStage('OLL', stageStart, i + 1, { canBranch: false });
        stageStart = i + 1;
      }
    }

    if (stageStart < execTokens.length) {
      const solvedEnd = C.isSolved(curSt);
      const remName = !sawCross ? '未完成 Cross'
        : prevPairs < 4 ? 'F2L (未完)'
        : sawOll ? (solvedEnd ? 'PLL / AUF' : '末层')
        : (solvedEnd ? 'LL / ZBLL' : '末层');
      pushStage(remName, stageStart, execTokens.length, { canBranch: false });
    }

    return { color, stages, sawCross, crossEndIdx, prevPairs, solved: C.isSolved(curSt) };
  };

  let picked = evaluateForColor(primaryColor);
  if (!picked.sawCross || (!inspection && picked.stages.length <= 2)) {
    for (const c of C.COLOR_NAMES) {
      if (c === primaryColor) continue;
      const alt = evaluateForColor(c);
      if (!alt.sawCross) continue;
      if (!picked.sawCross || alt.crossEndIdx < picked.crossEndIdx ||
          (alt.crossEndIdx === picked.crossEndIdx && alt.stages.length > picked.stages.length)) {
        picked = alt;
      }
    }
  }
  const { color, stages, solved } = picked;
  const fullAlg = execTokens.join(' ');
  const totalHtm = S.htmOf(execTokens);
  const totalRot = S.rotCount(execTokens);
  const totalMcc = S.mccOf(fullAlg, execTokens);

  // Flag the most impactful bottleneck among Cross / F2L stages (or overall worst HTM stage)
  let bottleneckIndex = -1;
  let worstScore = -1;
  stages.forEach((st, idx) => {
    const expected = st.stage.includes('Cross') ? 7 : st.stage.startsWith('F2L') ? 8 : 13;
    const excess = (st.htm - expected) + st.rot * 2.2;
    if (excess > worstScore) { worstScore = excess; bottleneckIndex = idx; }
  });

  return {
    ok: true,
    invalid,
    color,
    inspection,
    stages,
    totalHtm,
    totalMcc,
    totalRot,
    solved,
    bottleneckIndex,
  };
}

/**
 * Renders the Compare My Solve diagnostic table + solver delta + branch actions.
 */
export function renderCompareReport(container, analysis, bestResult, onBranch, lang = 'zh') {
  container.replaceChildren();
  if (!analysis.ok) {
    const err = document.createElement('div');
    err.className = 'err';
    err.textContent = analysis.error;
    container.appendChild(err);
    return;
  }

  const summary = document.createElement('div');
  summary.className = 'compare-summary';
  const deltaHtm = bestResult ? analysis.totalHtm - bestResult.htm : null;
  const deltaMcc = bestResult && Number.isFinite(bestResult.mcc) ? +(analysis.totalMcc - bestResult.mcc).toFixed(1) : null;
  const solvedBadge = analysis.solved
    ? `<span class="compare-pill ok">${lang === 'en' ? 'Solved' : '已复原'}</span>`
    : `<span class="compare-pill warn">${lang === 'en' ? 'Incomplete' : '未完全复原'}</span>`;
  const deltaHtml = deltaHtm !== null
    ? `<span class="compare-pill ${deltaHtm > 0 ? 'warn' : 'ok'}">${lang === 'en' ? 'vs Solver' : '对比当前解法'}: ${deltaHtm > 0 ? `+${deltaHtm}` : deltaHtm} HTM${deltaMcc !== null ? ` / ${deltaMcc > 0 ? `+${deltaMcc}` : deltaMcc} MCC` : ''}</span>`
    : '';
  summary.innerHTML = `
    <span class="compare-pill">${COLOR_CN[analysis.color]}底 · HTM <b>${analysis.totalHtm}</b> · MCC <b>${analysis.totalMcc}</b> · ${lang === 'en' ? 'Rot' : '转体'} ${analysis.totalRot}</span>
    ${solvedBadge}${deltaHtml}
  `;
  container.appendChild(summary);

  if (analysis.invalid?.length) {
    const note = document.createElement('div');
    note.className = 'legend';
    note.textContent = (lang === 'en' ? 'Ignored tokens: ' : '已忽略非标准记号：') + analysis.invalid.slice(0, 6).join(' ');
    container.appendChild(note);
  }

  const list = document.createElement('div');
  list.className = 'compare-stages';
  analysis.stages.forEach((st, idx) => {
    const row = document.createElement('div');
    const isBottle = idx === analysis.bottleneckIndex && st.htm >= 7;
    row.className = 'compare-row' + (isBottle ? ' bottleneck' : '');
    const bottleTag = isBottle ? `<span class="bottle-badge">${lang === 'en' ? 'Bottleneck' : '可优化'}</span>` : '';
    row.innerHTML = `
      <div class="compare-stage"><b>${st.stage}</b>${bottleTag}</div>
      <div class="compare-alg">${st.alg || '–'}</div>
      <div class="compare-metrics">${st.htm} HTM · ${st.mcc} MCC${st.rot ? ` · ${st.rot}y` : ''}</div>
    `;
    if (st.canBranch && onBranch) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini compare-branch-btn';
      btn.textContent = lang === 'en' ? 'Re-solve after' : '从此改道重算';
      btn.onclick = () => {
        const prefixSteps = analysis.stages.slice(0, idx + 1).map(s => ({
          stage: s.stage.startsWith('F2L') ? 'F2L' : s.stage,
          alg: s.alg,
        }));
        onBranch({
          inspection: analysis.inspection,
          alg: st.prefixAlg,
          steps: prefixSteps,
          color: analysis.color,
          pairs: st.pairs ?? 0,
        });
      };
      row.appendChild(btn);
    }
    list.appendChild(row);
  });
  container.appendChild(list);
}
