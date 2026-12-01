// Interactive SVG Pareto Scatter Plot (HTM × MCC × Inspection Ease) — Feature 2.
// Supports both compact Top-N lists and dense 500+ saved candidate archives with
// automatic outlier-cropping ("Focus Frontier" vs "Show All"), quick-jump chips,
// clean non-overlapping dots, and full unclipped axis rendering.
import { COLORS, COLOR_CN } from './cube-view.mjs';
import { inspectionEase, resultType, resultNotes } from './result-view.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

const quantile = (sorted, q) => {
  if (!sorted.length) return 0;
  const pos = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)));
  return sorted[pos];
};

/**
 * Computes Pareto-optimal indices (minimizing both HTM and MCC).
 */
export function paretoIndices(points) {
  const front = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    let dominated = false;
    for (let j = 0; j < points.length; j++) {
      if (i === j) continue;
      const b = points[j];
      if (b.htm <= a.htm && b.mcc <= a.mcc && (b.htm < a.htm || b.mcc < a.mcc)) {
        dominated = true;
        break;
      }
    }
    if (!dominated) front.push(i);
  }
  front.sort((i, j) => points[i].htm - points[j].htm || points[i].mcc - points[j].mcc);
  return front;
}

/**
 * Renders the interactive Pareto scatter plot into `container`.
 */
export function renderParetoChart(container, items, opts = {}) {
  const { activeKey, scramble, onSelect, lang = 'zh' } = opts;
  const isEn = lang === 'en';
  container.replaceChildren();

  const points = items
    .map((item, idx) => ({
      item,
      idx,
      htm: Number(item.result.htm),
      mcc: Number(item.result.mcc),
      ease: inspectionEase(item.result),
    }))
    .filter(p => Number.isFinite(p.htm) && Number.isFinite(p.mcc));

  if (!points.length) {
    const empty = document.createElement('div');
    empty.className = 'pareto-empty';
    empty.textContent = isEn ? 'No scored candidates yet.' : '暂无可绘制的候选解法。';
    container.appendChild(empty);
    return;
  }

  const front = paretoIndices(points);
  const frontSet = new Set(front);
  const dense = points.length > 30;

  // Identify 3 key Pareto anchors: Shortest HTM, Fastest MCC, Sweet Spot
  const bestHtmIdx = front[0];
  let bestMccIdx = front[0];
  for (const fi of front) if (points[fi].mcc < points[bestMccIdx].mcc) bestMccIdx = fi;

  const allH = points.map(p => p.htm).sort((a, b) => a - b);
  const allM = points.map(p => p.mcc).sort((a, b) => a - b);
  const fullMinH = allH[0], fullMaxH = allH[allH.length - 1];
  const fullMinM = allM[0], fullMaxM = allM[allM.length - 1];

  const spanH = Math.max(1, fullMaxH - fullMinH);
  const spanM = Math.max(1, fullMaxM - fullMinM);
  let sweetIdx = front[0], bestDist = Infinity;
  for (const fi of front) {
    const p = points[fi];
    const nx = (p.htm - fullMinH) / spanH;
    const ny = (p.mcc - fullMinM) / spanM;
    const d = Math.hypot(nx, ny) - (p.ease.score / 100) * 0.08;
    if (d < bestDist) { bestDist = d; sweetIdx = fi; }
  }

  // Compute smart focused bounds that always include 100% of Pareto frontier + active point
  // while cropping extreme top-right dominated outliers in large archives.
  const activePt = points.find(p => p.item.key === activeKey);
  const frontMaxH = Math.max(...front.map(i => points[i].htm), activePt ? activePt.htm : fullMinH);
  const frontMaxM = Math.max(...front.map(i => points[i].mcc), activePt ? activePt.mcc : fullMinM);
  const focusCapH = Math.min(fullMaxH, Math.max(frontMaxH + 2, quantile(allH, 0.78)));
  const focusCapM = Math.min(fullMaxM, Math.max(frontMaxM + 4, quantile(allM, 0.78)));
  const hasOutliers = dense && (fullMaxH > focusCapH + 1 || fullMaxM > focusCapM + 3);

  let zoomed = opts.zoomed ?? hasOutliers;

  const wrap = document.createElement('div');
  wrap.className = 'pareto-wrap';

  const draw = () => {
    wrap.replaceChildren();

    const visible = zoomed
      ? points.filter((p, i) => frontSet.has(i) || p.item.key === activeKey || (p.htm <= focusCapH && p.mcc <= focusCapM))
      : points;
    const hiddenCount = points.length - visible.length;

    // Top control bar: Quick-jump Pareto anchors + Focus/All zoom switch
    const bar = document.createElement('div');
    bar.className = 'pareto-bar';
    const quick = document.createElement('div');
    quick.className = 'pareto-quick';

    const makeAnchorBtn = (idx, label) => {
      const p = points[idx];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pareto-chip' + (p.item.key === activeKey ? ' active' : '');
      b.textContent = `${label} (${p.htm} / ${p.mcc})`;
      b.onclick = () => onSelect?.(p.item.key);
      return b;
    };
    quick.append(makeAnchorBtn(bestHtmIdx, isEn ? 'Shortest' : '最短步'));
    if (sweetIdx !== bestHtmIdx && sweetIdx !== bestMccIdx) {
      quick.append(makeAnchorBtn(sweetIdx, isEn ? '★ Balanced' : '★ 均衡'));
    }
    if (bestMccIdx !== bestHtmIdx) {
      quick.append(makeAnchorBtn(bestMccIdx, isEn ? 'Fastest MCC' : '最顺手'));
    }
    bar.appendChild(quick);

    if (hasOutliers) {
      const zoomBtn = document.createElement('button');
      zoomBtn.type = 'button';
      zoomBtn.className = 'pareto-zoom';
      zoomBtn.textContent = zoomed
        ? (isEn ? `Show all (${points.length})` : `显示全部 (${points.length})`)
        : (isEn ? 'Focus frontier' : '聚焦前沿');
      zoomBtn.onclick = () => { zoomed = !zoomed; draw(); };
      bar.appendChild(zoomBtn);
    }
    wrap.appendChild(bar);

    let minH = Math.min(...visible.map(p => p.htm));
    let maxH = Math.max(...visible.map(p => p.htm));
    let minM = Math.min(...visible.map(p => p.mcc));
    let maxM = Math.max(...visible.map(p => p.mcc));
    if (maxH === minH) { minH -= 1; maxH += 1; }
    if (maxM === minM) { minM -= 2; maxM += 2; }
    const padH = Math.max(0.6, (maxH - minH) * 0.08);
    const padM = Math.max(1.2, (maxM - minM) * 0.10);
    const loH = minH - padH, hiH = maxH + padH;
    const loM = minM - padM, hiM = maxM + padM;

    const W = 680, H = 264;
    const mL = 56, mR = 20, mT = 14, mB = 42;
    const plotW = W - mL - mR, plotH = H - mT - mB;
    const xOf = h => mL + ((h - loH) / (hiH - loH)) * plotW;
    const yOf = m => mT + plotH - ((m - loM) / (hiM - loM)) * plotH;

    const svg = svgEl('svg', {
      viewBox: `0 0 ${W} ${H}`,
      preserveAspectRatio: 'xMidYMid meet',
      class: 'pareto-svg',
      role: 'img',
      'aria-label': isEn ? 'HTM vs MCC Pareto scatter plot' : 'HTM 与 MCC 帕累托散点图',
    });

    const defs = svgEl('defs');
    const grad = svgEl('linearGradient', { id: 'paretoAurora', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
    grad.append(
      svgEl('stop', { offset: '0%', 'stop-color': '#4285F4' }),
      svgEl('stop', { offset: '55%', 'stop-color': '#8E6FF7' }),
      svgEl('stop', { offset: '100%', 'stop-color': '#D96570' }),
    );
    defs.appendChild(grad);
    svg.appendChild(defs);

    // Subtle plot background frame
    svg.appendChild(svgEl('rect', {
      x: mL, y: mT, width: plotW, height: plotH, rx: 6,
      fill: 'var(--surface-low)', stroke: 'var(--line)', 'stroke-width': 1, opacity: 0.55,
    }));

    // Y-axis grid (4 intervals)
    const grid = svgEl('g', { class: 'pareto-grid' });
    for (let i = 0; i <= 4; i++) {
      const y = mT + (plotH * i) / 4;
      const val = (hiM - ((hiM - loM) * i) / 4).toFixed(1);
      grid.appendChild(svgEl('line', { x1: mL, y1: y, x2: W - mR, y2: y }));
      const lbl = svgEl('text', { x: mL - 8, y: y + 3.5, 'text-anchor': 'end', class: 'pareto-tick' });
      lbl.textContent = val;
      grid.appendChild(lbl);
    }

    // X-axis grid (clean deduplicated integer HTM ticks)
    const intLo = Math.ceil(loH), intHi = Math.floor(hiH);
    const stepH = Math.max(1, Math.ceil((intHi - intLo) / 6));
    const xTicks = [];
    for (let v = intLo; v <= intHi; v += stepH) xTicks.push(v);
    if (!xTicks.length) xTicks.push(Math.round(minH), Math.round(maxH));
    for (const v of xTicks) {
      const x = xOf(v);
      grid.appendChild(svgEl('line', { x1: x, y1: mT, x2: x, y2: mT + plotH }));
      const lbl = svgEl('text', { x, y: mT + plotH + 16, 'text-anchor': 'middle', class: 'pareto-tick' });
      lbl.textContent = String(v);
      grid.appendChild(lbl);
    }

    const axX = svgEl('text', { x: mL + plotW / 2, y: H - 6, 'text-anchor': 'middle', class: 'pareto-axis-label' });
    axX.textContent = isEn ? 'HTM (shorter ←)' : 'HTM 步数（越左越短）';
    const axY = svgEl('text', {
      x: 15, y: mT + plotH / 2, 'text-anchor': 'middle',
      class: 'pareto-axis-label', transform: `rotate(-90 15 ${mT + plotH / 2})`,
    });
    axY.textContent = isEn ? 'MCC (faster ↓)' : 'MCC（越低越顺手）';
    grid.append(axX, axY);
    svg.appendChild(grid);

    // Pareto frontier polyline
    if (front.length >= 2) {
      const d = front.map((fi, k) => `${k ? 'L' : 'M'}${xOf(points[fi].htm).toFixed(1)},${yOf(points[fi].mcc).toFixed(1)}`).join(' ');
      svg.appendChild(svgEl('path', {
        d, fill: 'none', stroke: 'url(#paretoAurora)',
        'stroke-width': 2.2, 'stroke-dasharray': '5 3', opacity: 0.9,
      }));
    }

    const tip = document.createElement('div');
    tip.className = 'pareto-tooltip';
    tip.hidden = true;

    // Render dominated points first, then frontier, sweet spot, and active on top
    const visWithIdx = visible.map(p => ({ p, origIdx: p.idx }));
    visWithIdx.sort((a, b) => {
      const prio = x => (x.p.item.key === activeKey ? 3 : x.origIdx === sweetIdx ? 2 : frontSet.has(x.origIdx) ? 1 : 0);
      return prio(a) - prio(b);
    });

    for (const { p, origIdx } of visWithIdx) {
      const cx = xOf(p.htm), cy = yOf(p.mcc);
      const isFront = frontSet.has(origIdx);
      const isActive = p.item.key === activeKey;
      const isSweet = origIdx === sweetIdx;
      const r = p.item.result;
      const colorHex = COLORS[r.color] || '#4285F4';
      const g = svgEl('g', {
        class: `pareto-node${isActive ? ' active' : ''}${isFront ? ' frontier' : ''}`,
        tabindex: '0', role: 'button',
      });

      // Only draw outer rings on Active, Sweet Spot, or (non-dense / frontier) high-ease points
      if (isActive || isSweet || (isFront && p.ease.score >= 72) || (!dense && p.ease.score >= 72)) {
        g.appendChild(svgEl('circle', {
          cx, cy,
          r: isActive ? 9.5 : isSweet ? 8.5 : 7.5,
          fill: 'none',
          stroke: isActive ? 'var(--accent)' : isSweet ? '#8E6FF7' : 'var(--success)',
          'stroke-width': isActive ? 2.2 : 1.4,
          opacity: isActive ? 0.95 : 0.72,
        }));
      }

      const radius = isActive ? 5.8 : isFront ? 5.2 : dense ? 3.2 : 4.2;
      g.appendChild(svgEl('circle', {
        cx, cy, r: radius,
        fill: colorHex,
        stroke: r.color === 'U' ? '#64748b' : 'var(--panel)',
        'stroke-width': isFront || isActive ? 1.6 : 1,
        opacity: isFront || isActive ? 1 : dense ? 0.38 : 0.68,
      }));

      const showTip = () => {
        const notes = resultNotes(r, scramble);
        const badge = isSweet ? (isEn ? ' · ★ Balanced' : ' · ★ 均衡推荐')
          : isFront ? (isEn ? ' · Pareto' : ' · 帕累托前沿') : '';
        tip.innerHTML = `<strong>#${p.idx + 1} ${COLOR_CN[r.color]}底</strong>${badge}<br>HTM <b>${p.htm}</b> · MCC <b>${p.mcc}</b> · ${resultType(r)}<br>${isEn ? 'Inspection' : '观察友好度'} ${p.ease.score}/100${notes ? ' · ' + notes : ''}`;
        tip.hidden = false;
      };
      const hideTip = () => { tip.hidden = true; };
      g.addEventListener('mouseenter', showTip);
      g.addEventListener('focus', showTip);
      g.addEventListener('mouseleave', hideTip);
      g.addEventListener('blur', hideTip);
      g.addEventListener('click', () => onSelect?.(p.item.key));
      g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(p.item.key); } });
      svg.appendChild(g);
    }

    const legend = document.createElement('div');
    legend.className = 'pareto-legend';
    const zoomNote = hiddenCount > 0
      ? `<span>${isEn ? `Showing ${visible.length}/${points.length} (${hiddenCount} outliers hidden)` : `已聚焦前沿 ${visible.length}/${points.length} 条（隐藏 ${hiddenCount} 条高步数离群解）`}</span>`
      : '';
    legend.innerHTML = isEn
      ? `<span><i class="dot-front"></i>Pareto frontier (${front.length})</span><span><i class="dot-sweet"></i>Balanced pick</span>${zoomNote}<span>Click any point to load</span>`
      : `<span><i class="dot-front"></i>帕累托前沿 (${front.length})</span><span><i class="dot-sweet"></i>均衡推荐</span>${zoomNote}<span>点击圆点切换解法</span>`;

    wrap.append(svg, tip, legend);
  };

  draw();
  container.appendChild(wrap);
}
