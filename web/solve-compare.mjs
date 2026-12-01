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
import { buttonContent } from './ui-icons.mjs';

const isRotTok = t => /^[xyz](2|')?$/.test(t);

// Flexible tokenizer for manual user inputs (supports uppercase/lowercase X/Y/Z,
// R2 / R'2 / R2', Chinese/typographic apostrophes ’ ‘ ′ ＇, WCA Rw wide turns,
// and continuous space-less input like "z2RUR'U'R'FR2U'R'U'RUR'F'").
const CONTINUOUS_MOVE_RE = /([URFDLBMSExyzurfdlbXYZ])(w)?(2'|'2|2|')?/g;

function normalizeMoveMatch(face, wide, suffix) {
  let base = face;
  if ('XYZ'.includes(base)) base = base.toLowerCase();
  else if (wide && 'URFDLB'.includes(base)) base = base.toLowerCase();
  else if (wide) return null;
  let suf = suffix || '';
  if (suf === "2'" || suf === "'2") suf = '2';
  const tok = base + suf;
  return C.MOVES.has(tok) ? tok : null;
}

export function parseUserSolveTokens(raw) {
  const cleaned = String(raw || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(?:\/\/|\\\\)[^\n]*/g, ' ')
    .replace(/[()[\],;，；]/g, ' ')
    .replace(/[’‘′＇`]/g, "'")
    .replace(/２/g, '2')
    .trim();
  const out = [];
  const invalid = [];
  for (const part of cleaned.split(/\s+/).filter(Boolean)) {
    const fast = part
      .replace(/^([XYZ])/, m => m.toLowerCase())
      .replace(/^([URFDLB])w/, (_, f) => f.toLowerCase())
      .replace(/(?:2'|'2)$/, '2');
    if (C.MOVES.has(fast)) {
      out.push(fast);
      continue;
    }
    // Try splitting continuous space-less move sequence
    CONTINUOUS_MOVE_RE.lastIndex = 0;
    const sub = [];
    let pos = 0;
    let ok = true;
    let m;
    while ((m = CONTINUOUS_MOVE_RE.exec(part)) !== null) {
      if (m.index !== pos) { ok = false; break; }
      const tok = normalizeMoveMatch(m[1], m[2], m[3]);
      if (!tok) { ok = false; break; }
      sub.push(tok);
      pos = CONTINUOUS_MOVE_RE.lastIndex;
    }
    if (ok && pos === part.length && sub.length) out.push(...sub);
    else invalid.push(part);
  }
  return { tokens: out, invalid };
}

const STAGE_LABEL_HINT_RE = /(?:cross|xcross|f2l|pair|slot|zbls|zbll|oll|pll|coll|ols|vls|wv|sv|cls|ll|auf|insp|keyhole|1st|2nd|3rd|4th|十字|观察|末层|复原|入槽|槽)/i;

// Parses explicit user-annotated stage boundaries using //, \\, /, or \.
// Returns null when the input does not contain any explicit stage delimiters.
function parseAnnotatedSegments(raw) {
  const stripped = String(raw || '').replace(/\/\*[\s\S]*?\*\//g, ' ');
  if (!/(?:\/\/|\\\\|\/|\\)/.test(stripped)) return null;
  const lines = stripped.split(/\r?\n/);
  const hasExplicitCommentLine = lines.some(l => /(?:\/\/|\\\\|\\)/.test(l));
  const segments = [];
  const invalid = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/(?:\/\/|\\\\|\/|\\)/);
    if (!m) {
      const parsed = parseUserSolveTokens(line);
      invalid.push(...parsed.invalid);
      if (parsed.tokens.length) segments.push({ tokens: parsed.tokens, label: '' });
      continue;
    }
    const delim = m[0];
    const left = line.slice(0, m.index).trim();
    const right = line.slice(m.index + delim.length).trim();

    // Single '/' can act as either a comment delimiter ("R U F' / cross") or an
    // inline move-group separator ("U D' L2 / L2 F2 L / U2 L").
    let isInlineSeparator = false;
    if (delim === '/' && !hasExplicitCommentLine && right && !STAGE_LABEL_HINT_RE.test(right)) {
      const parts = line.split('/').map(p => p.trim()).filter(Boolean);
      const parsedParts = parts.map(p => parseUserSolveTokens(p));
      if (parsedParts.length >= 2 && parsedParts.every(p => p.tokens.length > 0 && p.invalid.length === 0)) {
        isInlineSeparator = true;
        for (const p of parsedParts) segments.push({ tokens: p.tokens, label: '' });
      }
    }
    if (isInlineSeparator) continue;

    // Comment-labeled line: left side is moves, right side is the stage label.
    const parsed = parseUserSolveTokens(left);
    invalid.push(...parsed.invalid);
    if (parsed.tokens.length) {
      const cleanLabel = right.replace(/^(?:\/\/|\\\\|\/|\\)+\s*/, '').trim();
      segments.push({ tokens: parsed.tokens, label: cleanLabel });
    }
  }
  return segments.length ? { segments, invalid } : null;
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
  const scrParsed = parseUserSolveTokens(scramble);
  const scrTokens = scrParsed.tokens;
  if (!scrTokens.length || scrParsed.invalid.length) {
    return { ok: false, error: '当前打乱无效，无法复盘。' };
  }
  const scrAlg = scrTokens.join(' ');

  const annotated = parseAnnotatedSegments(rawSolve);
  let tokens, invalid, inspection, execTokens, annotatedExec = null;

  if (annotated) {
    invalid = annotated.invalid;
    const inspToks = [];
    let idx = 0;
    while (idx < annotated.segments.length && annotated.segments[idx].tokens.every(isRotTok)) {
      inspToks.push(...annotated.segments[idx].tokens);
      idx++;
    }
    const rest = annotated.segments.slice(idx);
    // If first execution segment also starts with leading rotations and we had no inspection yet
    if (!inspToks.length && rest.length) {
      const first = rest[0];
      let k = 0;
      while (k < first.tokens.length && isRotTok(first.tokens[k])) k++;
      if (k > 0 && k < first.tokens.length) {
        inspToks.push(...first.tokens.slice(0, k));
        rest[0] = { ...first, tokens: first.tokens.slice(k) };
      }
    }
    inspection = inspToks.join(' ');
    annotatedExec = rest;
    execTokens = rest.flatMap(s => s.tokens);
    tokens = [...inspToks, ...execTokens];
    if (!tokens.length) {
      return { ok: false, error: invalid.length ? `无法识别动作：${invalid.slice(0, 4).join(' ')}` : '请先输入你的复原步骤。' };
    }
    if (!execTokens.length) {
      return { ok: false, error: '仅包含观察转体，缺少复原动作。' };
    }
  } else {
    const parsed = parseUserSolveTokens(rawSolve);
    tokens = parsed.tokens;
    invalid = parsed.invalid;
    if (!tokens.length) {
      return { ok: false, error: invalid.length ? `无法识别动作：${invalid.slice(0, 4).join(' ')}` : '请先输入你的复原步骤。' };
    }
    let inspEnd = 0;
    while (inspEnd < tokens.length && isRotTok(tokens[inspEnd])) inspEnd++;
    inspection = tokens.slice(0, inspEnd).join(' ');
    execTokens = tokens.slice(inspEnd);
    if (!execTokens.length) {
      return { ok: false, error: '仅包含观察转体，缺少复原动作。' };
    }
  }

  let color, stages, solved;

  if (annotatedExec) {
    // Priority 1: Split strictly by user comments/delimiters (//, \\, /, \).
    // Detect the true cross bottom color by checking after the first segment
    // (handles wide moves like `r` during Cross) and inspection.
    const stateFor = (col, prefixToks) => {
      const full = [scrAlg, inspection, ...prefixToks].filter(Boolean).join(' ');
      const st = C.applyAlg(C.solvedState(), correctCenterOrientation(full));
      return reframeState(st, COLOR_ROT[col] || '');
    };
    const afterFirstColor = bottomColorAfter([inspection, ...annotatedExec[0].tokens].filter(Boolean).join(' '));
    const inspColor = bottomColorAfter(inspection);
    const colorOrder = [...new Set([afterFirstColor, inspColor, ...C.COLOR_NAMES])];

    const evalAnnotatedForColor = (col) => {
      const initSt = stateFor(col, []);
      let prevCross = crossSolved(initSt);
      let prevMask = prevCross ? solvedMask(initSt) : 0;
      let prevPairs = prevCross ? popcount(prevMask) : 0;
      let stageBeforeSt = initSt;
      let curSt = initSt;
      let firstCrossSeg = prevCross ? 0 : Infinity;
      const prefixAccum = [];
      const built = [];

      for (let i = 0; i < annotatedExec.length; i++) {
        const seg = annotatedExec[i];
        prefixAccum.push(...seg.tokens);
        curSt = stateFor(col, prefixAccum);
        const isCross = crossSolved(curSt);
        const mask = isCross ? solvedMask(curSt) : 0;
        const pairs = isCross ? popcount(mask) : 0;
        const gained = prevCross && isCross ? Math.max(0, pairs - prevPairs) : 0;
        const alg = seg.tokens.join(' ');
        const htm = S.htmOf(seg.tokens);
        const rot = S.rotCount(seg.tokens);
        const mcc = seg.tokens.length ? S.mccOf(alg, seg.tokens) : 0;
        if (firstCrossSeg === Infinity && isCross) firstCrossSeg = i;

        const solvedNow = C.isSolved(curSt);
        let fallbackName;
        if (!prevCross && isCross) fallbackName = pairs ? `${'X'.repeat(Math.min(4, pairs))}Cross` : 'Cross';
        else if (prevCross && isCross && pairs > prevPairs) fallbackName = `F2L #${pairs}`;
        else if (isCross && pairs === 4 && solvedNow) fallbackName = 'LL';
        else if (isCross && pairs === 4 && topOriented(curSt)) fallbackName = 'OLL';
        else fallbackName = `阶段 #${i + 1}`;

        const branchStage = !prevCross && isCross
          ? (pairs ? `${'X'.repeat(Math.min(4, pairs))}Cross` : 'Cross')
          : 'F2L';

        built.push({
          stage: seg.label || fallbackName,
          branchStage,
          alg,
          htm,
          mcc,
          rot,
          prefixAlg: prefixAccum.join(' '),
          canBranch: isCross && (pairs < 4 || !solvedNow),
          pairs,
          gained,
          _isPlainCross: !prevCross && isCross && pairs === 0,
          _isSinglePairF2l: prevCross && isCross && gained === 1,
          _beforeSt: stageBeforeSt,
          _prevMask: prevMask,
          _newMask: mask,
        });
        prevCross = isCross;
        prevMask = mask;
        prevPairs = pairs;
        stageBeforeSt = curSt;
      }
      return { color: col, stages: built, firstCrossSeg, solved: C.isSolved(curSt) };
    };

    let bestPick = null;
    for (const col of colorOrder) {
      const cand = evalAnnotatedForColor(col);
      if (!bestPick || cand.firstCrossSeg < bestPick.firstCrossSeg) bestPick = cand;
      if (bestPick.firstCrossSeg === 0) break;
    }
    color = bestPick.color;
    stages = bestPick.stages;
    solved = bestPick.solved;
  } else {
    // Priority 2: No comments/delimiters — auto-detect physical milestones.
    const primaryColor = bottomColorAfter(inspection);
    const evaluateForColor = (col) => {
      const colorRot = COLOR_ROT[col] || '';
      const stateAfterPrefix = prefixToks => {
        const full = [scrAlg, inspection, ...prefixToks].filter(Boolean).join(' ');
        const st = C.applyAlg(C.solvedState(), correctCenterOrientation(full));
        return reframeState(st, colorRot);
      };

      const built = [];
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
        built.push({
          stage: name,
          alg,
          htm,
          mcc,
          rot,
          prefixAlg: execTokens.slice(0, end).join(' '),
          ...extra,
        });
      };

      let prevMask = crossSolved(initSt) ? solvedMask(initSt) : 0;
      let stageBeforeSt = initSt;
      let curSt = initSt;
      for (let i = 0; i < execTokens.length; i++) {
        curSt = stateAfterPrefix(execTokens.slice(0, i + 1));
        const isCross = crossSolved(curSt);
        const mask = isCross ? solvedMask(curSt) : 0;
        const pairs = isCross ? popcount(mask) : 0;

        if (!sawCross && isCross) {
          sawCross = true;
          crossEndIdx = i + 1;
          prevPairs = pairs;
          const crossName = pairs ? `${'X'.repeat(Math.min(4, pairs))}Cross` : 'Cross';
          pushStage(crossName, stageStart, i + 1, {
            canBranch: pairs < 4 || !C.isSolved(curSt),
            pairs,
            _isPlainCross: pairs === 0,
            _beforeSt: stageBeforeSt,
            _prevMask: 0,
            _newMask: mask,
          });
          prevMask = mask;
          stageBeforeSt = curSt;
          stageStart = i + 1;
          if (pairs === 4 && topOriented(curSt)) sawOll = true;
          continue;
        }
        if (sawCross && isCross && pairs > prevPairs) {
          const gained = pairs - prevPairs;
          const stageName = pairs === 4 && topOriented(curSt) && i + 1 < execTokens.length ? 'F2L/OLS' : `F2L #${pairs}`;
          pushStage(stageName, stageStart, i + 1, {
            canBranch: pairs < 4 || !C.isSolved(curSt),
            pairs,
            gained,
            _isSinglePairF2l: gained === 1,
            _beforeSt: stageBeforeSt,
            _prevMask: prevMask,
            _newMask: mask,
          });
          prevPairs = pairs;
          prevMask = mask;
          stageBeforeSt = curSt;
          stageStart = i + 1;
          if (pairs === 4 && topOriented(curSt)) sawOll = true;
          continue;
        }
        if (sawCross && prevPairs === 4 && !sawOll && topOriented(curSt) && !C.isSolved(curSt)) {
          sawOll = true;
          pushStage('OLL', stageStart, i + 1, { canBranch: false });
          stageBeforeSt = curSt;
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

      return { color: col, stages: built, sawCross, crossEndIdx, prevPairs, solved: C.isSolved(curSt) };
    };

    let picked = evaluateForColor(primaryColor);
    if (!picked.sawCross || picked.stages.length <= 2 || picked.crossEndIdx > 15) {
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
    color = picked.color;
    stages = picked.stages;
    solved = picked.solved;
  }

  const fullAlg = execTokens.join(' ');
  const totalHtm = S.htmOf(execTokens);
  const totalRot = S.rotCount(execTokens);
  const totalMcc = S.mccOf(fullAlg, execTokens);

  // Constructively verify which stages are genuinely optimizable (no guessing):
  // - Plain Cross (0 pairs): exact mathematical Cross optimum via S.crossDist.
  // - Single-pair F2L: actual shorter legal insertion found by S.genMacros that
  //   preserves Cross and all previously solved pairs.
  let bottleneckIndex = -1;
  let bestSaving = 0;
  stages.forEach((st, idx) => {
    st.optimizable = false;
    st.optMinHtm = null;
    if (st._isPlainCross && st._beforeSt && st.htm > 0) {
      const opt = S.crossDist(st._beforeSt);
      if (opt !== undefined && opt < st.htm) {
        st.optimizable = true;
        st.optMinHtm = opt;
      }
    } else if (st._isSinglePairF2l && st._beforeSt && st.htm > 1) {
      const added = st._newMask & ~st._prevMask;
      const slot = [0, 1, 2, 3].find(s => added === (1 << s));
      if (slot !== undefined) {
        const found = S.genMacros(st._beforeSt, slot, st._prevMask, {
          genNodeLimit: 3000,
          genDepthSlack: 1,
          humanF2L: false,
        }, 1);
        if (found.length && found[0].htm < st.htm) {
          st.optimizable = true;
          st.optMinHtm = found[0].htm;
        }
      }
    }
    delete st._isPlainCross;
    delete st._isSinglePairF2l;
    delete st._beforeSt;
    delete st._prevMask;
    delete st._newMask;
    if (st.optimizable) {
      const saving = st.htm - st.optMinHtm;
      if (saving > bestSaving) { bestSaving = saving; bottleneckIndex = idx; }
    }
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
    const isBottle = Boolean(st.optimizable);
    row.className = 'compare-row' + (isBottle ? ' bottleneck' : '');
    const bottleTag = isBottle
      ? `<span class="bottle-badge" title="${lang === 'en' ? `Verified shorter option exists (<= ${st.optMinHtm} HTM)` : `已验证存在更短解法（最短 ${st.optMinHtm} 步）`}">${lang === 'en' ? `Opt <=${st.optMinHtm}` : `可优化 · 最短${st.optMinHtm}步`}</span>`
      : '';
    row.innerHTML = `
      <div class="compare-stage"><b>${st.stage}</b>${bottleTag}</div>
      <div class="compare-alg">${st.alg || '–'}</div>
      <div class="compare-metrics">${st.htm} HTM · ${st.mcc} MCC${st.rot ? ` · ${st.rot}y` : ''}</div>
    `;
    if (st.canBranch && onBranch) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'icon-button branch-inline compare-branch-btn';
      btn.title = btn.ariaLabel = lang === 'en' ? `Branch solve after ${st.stage}` : `从此步（${st.stage} 后）分支求解`;
      buttonContent(btn, '', 'branch');
      btn.onclick = () => {
        const prefixSteps = analysis.stages.slice(0, idx + 1).map(s => ({
          stage: s.branchStage || (s.stage.startsWith('F2L') ? 'F2L' : s.stage),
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
