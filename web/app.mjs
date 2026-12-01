import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';
import { validateResult, compareResults, isPseudoPreSolve } from '../src/search-task.mjs';
import { searchProfile } from '../src/search-profiles.mjs';
import { formatSolutionText } from './solution-text.mjs';
import { COLORS, COLOR_CN, faceletColors, faceletPieceKeys, viewAt, completedSlots } from './cube-view.mjs';
import { presentResult, rankByColor, resultType, resultNotes, solutionRows, inspectionEase } from './result-view.mjs';
import { computeStageFocus } from './stage-focus.mjs';
import { renderParetoChart } from './pareto-view.mjs';
import { parseUserSolveTokens, analyzeUserSolve, renderCompareReport } from './solve-compare.mjs';
import { buttonContent } from './ui-icons.mjs';
import { english, installLanguageMenu, sourceText } from './i18n.mjs';
import { SearchPool } from './search-pool.mjs';
import { createCandidateArchive } from '../src/candidate-archive.mjs';

// MCC from trangium's algSpeed (MIT), loaded as a classic script before this module.
if (typeof window !== 'undefined' && typeof window.algSpeed === 'function') {
  S.setMccFn((alg) => { try { return window.algSpeed(alg); } catch (e) { return null; } });
}

const $ = (id) => document.getElementById(id);
const FACE_SET = ['U', 'R', 'F', 'D', 'L', 'B', 'r', 'l', 'u', 'd', 'f', 'b', 'M', 'E', 'S'];
const PRE_TARGETS = { cross: 0, 'cross-marked': 0, xc: 1, 'xc-marked': 1, xxc: 2, 'xxc-marked': 2, xxxc: 3, xxxxc: 4 };
const PRE_XCROSS = { '0': 0, '1': 1, marked: 1, marked0: 0, '2': 2, marked2: 2, '3': 3, '4': 4, any: -1 };
const PRE_MARKED = new Set(['marked', 'marked0', 'marked2']);
const SEARCH_ENGINE = new URLSearchParams(location.search).get('engine') === 'legacy' ? 'legacy' : 'target-aware';
const retainedResults = new Map();
const archives = new Map();
let savedArchives = {};
try { savedArchives=JSON.parse(localStorage.getItem('cube-candidate-archives-v1')||'{}') || {}; } catch {}
let groupRoots = false, includeArchive = false, keyholePreOnly = false, candidateChart = false;
let stageFocusOn = false, lastTwistyFocusMask = '';
const HISTORY_STORAGE = 'cube-best-results-v1';
let bestHistory = {};
try { bestHistory = JSON.parse(localStorage.getItem(HISTORY_STORAGE) || '{}'); } catch {}
const seedKey = (scramble, color, o) => JSON.stringify([scramble, color, o.target, o.xcross, !!o.xcrossMarked, o.objective, o.mode || 'zb', o.preMaxDepth, o.extensions || [], o.preSolveInput || null]);
const historyKey = (scramble, color, o) => JSON.stringify([seedKey(scramble, color, o), o.faces ? [...o.faces].sort() : null, o.preFaces ? [...o.preFaces].sort() : null, o.maxRot, o.maxHtm]);
function archiveFor(scramble,color,opts) {
  const key=historyKey(scramble,color,opts);
  if(!archives.has(key)) {
    const bank=createCandidateArchive(Math.max(50,opts.resultCount||1),r=>S.solutionPlanKey(scramble,r));
    const saved=(savedArchives[key]||[]).filter(r=>validateResult(scramble,r,opts));
    for(const r of saved) bank.add(r);
    // Earlier archives contain the physical hands but no promotion rank.
    // Rebuild the leading plan ranks once using this archive's own settings.
    if (saved.length && !saved.some(r=>r.archiveRank)) {
      const ranks=new Map(), limit=Math.max(12,(opts.resultCount||1)*2);
      for (const r of saved.sort((a,b)=>compareResults(a,b,opts.objective))) {
        const plan=S.solutionPlanKey(scramble,r);
        if (!ranks.has(plan) && ranks.size<limit) ranks.set(plan,ranks.size+1);
        if (ranks.has(plan)) bank.promote(r,ranks.get(plan));
      }
    }
    if(archives.size>=12)archives.delete(archives.keys().next().value);
    archives.set(key,bank);
  }
  return archives.get(key);
}
function saveArchive(scramble,color,opts,list) {
  const bank=archiveFor(scramble,color,opts), key=historyKey(scramble,color,opts);
  for(const r of list)if(r.color===color && bank.considers(r) && validateResult(scramble,r,opts))bank.add(r);
  delete savedArchives[key]; savedArchives[key]=bank.results();
  while(Object.keys(savedArchives).length>8)delete savedArchives[Object.keys(savedArchives)[0]];
  while(Object.keys(savedArchives).length)try{
    localStorage.setItem('cube-candidate-archives-v1',JSON.stringify(savedArchives));break;
  }catch{if(Object.keys(savedArchives).length===1)break;delete savedArchives[Object.keys(savedArchives)[0]];}
}
function recordBest(scramble, color, opts, result) {
  if (!result) return;
  const key = historyKey(scramble, color, opts), prior = bestHistory[key];
  if (prior && compareResults(prior.result, result, opts.objective) <= 0) return;
  const { equivalents, ...plain } = result;
  bestHistory[key] = { date: new Date().toISOString(), result: plain };
  const keys = Object.keys(bestHistory);
  if (keys.length > 32) delete bestHistory[keys[0]];
  try { localStorage.setItem(HISTORY_STORAGE, JSON.stringify(bestHistory)); } catch {}
}
function historyForUI() {
  const opts = optsFromUI(), scramble = normalizedScramble();
  const colors=resultColor&&candidates.some(c=>c.result.color===resultColor)?[resultColor]:selectedColors();
  return colors.map(color => bestHistory[historyKey(scramble, color, opts)])
    .filter(entry => entry && validateResult(scramble, entry.result, { ...opts, humanF2L: true }))
    .sort((a, b) => compareResults(a.result, b.result, opts.objective))[0];
}
function refreshHistory() {
  const entry = historyForUI();
  $('restoreBest').hidden = !entry && !historyReturnView;
  setAction('restoreBest', historyReturnView ? '返回' : '历史最佳', historyReturnView ? 'back' : 'history');
  $('restoreBest').disabled = !!activeSearch;
}
function rememberResults(scramble, color, opts, list) {
  const key = seedKey(scramble, color, opts), seen = new Set();
  const valid = [...(retainedResults.get(key) || []), ...list].flatMap(r => [r, ...(r.equivalents || [])]).map(r=>presentResult(scramble,r)).filter(r => {
    const signature = `${r.inspection}|${r.steps.map(s => s.alg).join(' ')}`;
    if (seen.has(signature) || !validateResult(scramble, r, { ...opts, color, humanF2L: true })) return false;
    seen.add(signature); return true;
  });
  const kept = S.deduplicateSolutions(scramble, valid, 64);
  retainedResults.set(key, kept);
  recordBest(scramble, color, opts, kept[0]);
  if (retainedResults.size > 16) retainedResults.delete(retainedResults.keys().next().value);
  return kept;
}

let lastResult = null;
let wcaScramble = null;   // cubing.js randomScrambleForEvent
let wcaPool = [];         // offline fallback
let activeSearch = null;
let retainedSolverWorker = null;
const acquireSolverWorker = () => {
  const worker = retainedSolverWorker || new SearchPool();
  retainedSolverWorker = null; return worker;
};
let candidates = [];
let activeKey = null;
let resultColor = null;
const selectedByColor = new Map();
let historyReturnView = null;
const solutionUndoStack = [];
const solutionRedoStack = [];
let solutionUndoScramble = '';
function refreshUndoSolutionButton() {
  const undoBtn = $('undoSolution');
  const redoBtn = $('redoSolution');
  if (undoBtn) undoBtn.disabled = !(solutionUndoStack.length > 0 && !activeSearch);
  if (redoBtn) redoBtn.disabled = !(solutionRedoStack.length > 0 && !activeSearch);
}
function captureSolutionSnapshot() {
  return {
    scramble: normalizedScramble(),
    candidates: candidates.slice(),
    activeKey,
    result: lastResult,
    step: +$('stepRange').value,
    resultColor,
    selections: [...selectedByColor],
    timestamp: twistyTimestamp,
    move: playbackMove,
    view: twistyView,
    status: sourceText($('status')),
    emptySteps: $('steps').innerHTML,
    solutionsOpen: !$('solutions').hidden,
    scrollTop: $('solutions').scrollTop,
    equivalentsOpen: $('equivalentsWrap').open,
  };
}
function pushSolutionUndo() {
  if (!lastResult) return;
  const sc = normalizedScramble();
  if (solutionUndoScramble && solutionUndoScramble !== sc) solutionUndoStack.length = 0;
  solutionUndoScramble = sc;
  solutionRedoStack.length = 0;
  solutionUndoStack.push(captureSolutionSnapshot());
  if (solutionUndoStack.length > 15) solutionUndoStack.shift();
  refreshUndoSolutionButton();
}
function restoreSolutionSnapshot(saved) {
  candidates = saved.candidates;
  activeKey = saved.activeKey;
  resultColor = saved.resultColor;
  selectedByColor.clear();
  for (const [color, key] of saved.selections) selectedByColor.set(color, key);
  updateCandidates();
  if (saved.result) {
    paint(saved.result, 0);
    showPlaybackMove(saved.move ?? saved.step);
    if (twistyView === '3d') refreshTwisty().then(() => {
      if (lastResult !== saved.result) return;
      if (saved.view === '3d') twisty.timestamp = saved.timestamp;
      else seekTwistyMove(saved.move ?? saved.step);
    });
  } else {
    lastResult = null; $('steps').innerHTML = saved.emptySteps;
    $('sTotal').textContent = '–'; $('sMcc').textContent = '–'; $('sliderWrap').style.display = 'none';
    $('copyResult').disabled = true; $('exportResults').disabled = true;
    renderEquivalents(null); refreshHistory();
    const view = stateAt(normalizedScramble(), [], 0, ''); renderNet(view.st, view.centers);
    $('stageMarkers').replaceChildren();
    if (twisty) refreshTwisty(); updatePlaybackButtons();
    refreshSolutionNavigation();
  }
  collapseSolutions(); if (saved.solutionsOpen) $('solutionsToggle').click();
  $('solutions').scrollTop = saved.scrollTop;
  $('equivalentsWrap').open = saved.equivalentsOpen;
  $('status').textContent = saved.status;
  refreshUndoSolutionButton();
}
let scrambleRevision = 0;
const scrambleHistory = [];
const scrambleRedo = [];
let lastScrambleValue = '';
function pushScrambleHistory(value, clearRedo = true) {
  const s = String(value || '').trim().replace(/\s+/g, ' ');
  if (!s) return;
  if (scrambleHistory.at(-1) !== s) scrambleHistory.push(s);
  if (scrambleHistory.length > 50) scrambleHistory.shift();
  if (clearRedo) scrambleRedo.length = 0;
}
function canUndoScramble() {
  const cur = normalizedScramble();
  for (let i = scrambleHistory.length - 1; i >= 0; i--) if (scrambleHistory[i] !== cur) return true;
  return false;
}
function canRedoScramble() {
  const cur = normalizedScramble();
  for (let i = scrambleRedo.length - 1; i >= 0; i--) if (scrambleRedo[i] !== cur) return true;
  return false;
}
function refreshScrambleTools() {
  const hasScramble = !!normalizedScramble();
  $('copyScramble').disabled = !hasScramble;
  $('clearScramble').disabled = !hasScramble;
  $('undoScramble').disabled = !canUndoScramble();
  if ($('redoScramble')) $('redoScramble').disabled = !canRedoScramble();
}

function setAction(id, text, name) { buttonContent($(id), text, name); }
function colorBadge(color, bottom = true) {
  const badge = document.createElement('span'); badge.className = 'color-badge'; badge.dataset.color = color;
  const square = document.createElement('span'); square.className = 'color-swatch'; square.style.setProperty('--cube-color',COLORS[color]); square.setAttribute('aria-hidden','true');
  badge.append(square,document.createTextNode(`${COLOR_CN[color]}${bottom?'底':''}`)); return badge;
}
function orderedResults(scramble, list, count) { return rankByColor(scramble,list,count,selectedColors(),optsFromUI()); }
function storeCandidates(scramble,list,count) {
  candidates=orderedResults(scramble,list,count).map(result=>({key:`${result.color}|${result.inspection}|${result.steps.map(s=>s.alg).join(' ')}`,result}));
}
function visibleCandidates() {
  const ranked=candidates.filter(c=>c.result.color===resultColor);
  if ((!includeArchive && !keyholePreOnly) || !ranked.length) return ranked;
  const opts=optsFromUI(), sc=normalizedScramble(), bank=archiveFor(sc,resultColor,opts);
  const eligible=r=>r.steps[0]?.source==='keyhole-presolve';
  if (keyholePreOnly && !bank.hasKeyholePreSolve() && !ranked.some(c=>eligible(c.result))) keyholePreOnly=false;
  if (!includeArchive && !keyholePreOnly) return ranked;
  const seen=new Map(ranked.filter(c=>!keyholePreOnly||eligible(c.result)).map(c=>[c.key,c]));
  for(const r of bank.results()) {
    if (keyholePreOnly && !eligible(r)) continue;
    const result=presentResult(sc,r), key=[resultColor,result.inspection,result.steps.map(s=>s.alg).join(' ')].join('|');
    if(!seen.has(key))seen.set(key,{key,result});
  }
  return [...seen.values()].sort((a,b)=>compareResults(a.result,b.result,opts.objective));
}
function activeCandidate() { return visibleCandidates().find(c=>c.key===activeKey)||visibleCandidates()[0]; }
function syncResultActionsDock() {
  const actions = document.querySelector('.result-actions');
  const head = document.querySelector('.solution-head');
  const topSlot = document.querySelector('.side-toolbar-top');
  if (!actions || !head || !topSlot) return;
  const target = candidates.length > 0 ? head : topSlot;
  if (actions.parentElement !== target) target.appendChild(actions);
}
function refreshResultColors() {
  const filter=$('resultColorFilter'), box=$('resultColors');
  filter.hidden=!candidates.length;
  syncResultActionsDock();
  const colors=[...new Set([...selectedColors(),...candidates.map(c=>c.result.color)])];
  const signature=JSON.stringify([resultColor,colors.map(color=>[color,candidates.filter(c=>c.result.color===color).length])]);
  if(box.dataset.signature===signature) return;
  box.dataset.signature=signature; box.replaceChildren();
  for(const color of colors) {
    const count=candidates.filter(c=>c.result.color===color).length;
    const button=document.createElement('button'); button.type='button'; button.className='result-color-option'; button.dataset.color=color;
    button.disabled=!count; button.setAttribute('aria-pressed',String(color===resultColor));
    button.setAttribute('aria-label',`${COLOR_CN[color]}底解法`);
    button.appendChild(colorBadge(color));
    button.onclick=()=>switchResultColor(color); box.appendChild(button);
  }
}
function switchResultColor(color) {
  if(color===resultColor) return;
  const group=candidates.filter(c=>c.result.color===color); if(!group.length) return;
  if(resultColor&&activeKey) selectedByColor.set(resultColor,activeKey);
  resultColor=color;
  activeKey=group.find(c=>c.key===selectedByColor.get(color))?.key||group[0].key;
  if(activeSearch) activeSearch.selectionPinned=true;
  updateCandidates(); selectCandidate(activeKey); $('solutions').scrollTop=0;
}
function refreshSolutionNavigation() {
  const group=visibleCandidates(),index=group.findIndex(c=>c.key===activeKey),r=lastResult;
  const position=$('solutionPosition'); position.replaceChildren();
  if(index>=0 && r) {
    position.append(colorBadge(resultColor),document.createTextNode(`· ${index+1}/${group.length}`));
    position.dataset.index=String(index+1); position.dataset.total=String(group.length);
  } else { position.textContent='暂无解法'; delete position.dataset.index; delete position.dataset.total; }
  $('prevSolution').disabled=index<=0;
  $('nextSolution').disabled=index<0||index>=group.length-1;
  refreshResultColors();
}
async function copyText(button,text,iconOnly=false) {
  try {
    await navigator.clipboard.writeText(text);
    buttonContent(button,iconOnly?'':'已复制','check'); button.title='已复制';
    setTimeout(()=>{
      if(!button.isConnected) return;
      buttonContent(button,iconOnly?'':'复制解法','copy'); button.title=button.getAttribute('aria-label')||'复制解法';
    },1200);
  } catch { $('status').textContent='复制失败，请检查剪贴板权限'; }
}
function appendCopy(row,text,label) {
  const b=document.createElement('button'); b.type='button'; b.className='icon-button copy-inline';
  b.title=b.ariaLabel=label; buttonContent(b,'','copy');
  b.onclick=e=>{e.stopPropagation();copyText(b,text,true);}; row.querySelector('.len').appendChild(b);
}
function appendBranch(row, res, rows, rowIndex, stage) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'icon-button branch-inline';
  b.title = b.ariaLabel = `从此步（${stage} 后）分支求解`; buttonContent(b, '', 'branch');
  b.onclick = e => {
    e.stopPropagation();
    if (!['f2l', 'full'].includes($('target').value)) return;
    const prefixRows = rows.slice(0, rowIndex + 1);
    const prefixSteps = prefixRows.map(r => ({
      stage: r.sourceStage || r.stage,
      ...(r.slot ? { slot: r.slot } : {}),
      ...(r.source ? { source: r.source } : {}),
      ...(r.marked ? { marked: true } : {}),
      ...(r.correction ? { correction: r.correction } : {}),
      ...(r.technique ? { technique: r.technique } : {}),
      alg: r.logicalAlg ?? r.alg,
    }));
    const prefixAlg = prefixRows.map(r => r.alg).filter(Boolean).join(' ');
    run(false, { inspection: res.inspection || '', alg: prefixAlg, steps: prefixSteps, color: res.color });
  };
  row.querySelector('.len').appendChild(b);
}

function renderNet(st, centers) {
  const net = $('net');
  net.innerHTML = '';
  const faces = faceletColors(st, centers);
  const focus = stageFocusOn && lastResult ? computeStageFocus(lastResult, playbackMove) : null;
  const pieceKeys = focus?.keys ? faceletPieceKeys(st, centers) : null;
  const layout = [[null, 'U', null, null], ['L', 'F', 'R', 'B'], [null, 'D', null, null]];
  for (const row of layout) {
    for (const f of row) {
      const div = document.createElement('div');
      div.className = 'face' + (f ? '' : ' hidden');
      if (f) {
        div.dataset.face = f;
        faces[f].forEach((color, i) => {
          const cell = document.createElement('div');
          const dimmed = !!(pieceKeys && !focus.keys.has(pieceKeys[f][i]));
          cell.className = 'cell' + (dimmed ? ' dimmed' : '');
          cell.style.background = COLORS[color]; cell.dataset.color = color; cell.dataset.index = i;
          cell.title = `${f}${i + 1} · ${COLOR_CN[color]}`;
          div.appendChild(cell);
        });
      }
      net.appendChild(div);
    }
  }
}
function syncTwistyFocus() {
  if (!twisty) return;
  const focus = stageFocusOn && lastResult ? computeStageFocus(lastResult, playbackMove) : null;
  const mask = focus?.orbitMask || 'EDGES:------------,CORNERS:--------,CENTERS:------';
  if (mask === lastTwistyFocusMask) return;
  lastTwistyFocusMask = mask;
  try { twisty.experimentalStickeringMaskOrbits = mask; } catch {}
}
function stateAt(scramble, steps, upto, inspection) {
  return viewAt([scramble, inspection || '', ...steps.slice(0, upto).map(s => s.alg)].filter(Boolean).join(' '));
}
function slotSummary(color,s) {
  if (!s) return '';
  const items=[['连续入槽',s.chains],['提前归位',s.earlyCloses],['借空槽',s.emptySlots],['PseudoZBLS',s.PseudoZBLS],['PseudoOLS',s.PseudoOLS],['先归角',s.cornerSetups],['表外候选',s.offTable],['末层缓存命中',s.endingCacheHits]];
  const counts=items.filter(([,count])=>count).map(([name,count])=>name+' '+count);
  return counts.length?[COLOR_CN[color]+'底',...counts].join(' · '):'';
}
function stepTag(s) {
  const stage = s.stage;
  if (s.keyhole) return stage+' - '+(s.technique||'keyhole');
  if (stage === 'F2L') return `F2L - ${s.slot}${s.marked ? ' - 标态' : ''}${s.newPairs > 1 ? ' - 多组×' + s.newPairs : ''}`;
  if (stage === 'ZBLS') return `ZBLS - ${s.slot}`;
  if (stage === 'ZBLL') {
    const m = /^([A-Za-z]+)(\d+)$/.exec(s.caseId || '');
    return m ? `ZBLL - ${m[1].toUpperCase()} ${m[2]}` : 'ZBLL';
  }
  if (stage === 'OLL') return `OLL - ${String(s.caseId || '').replace(/^OLL\s*/i, '') || '?'}`;
  if (stage === 'PLL') return `PLL - ${s.caseId || '?'}`;
  if (stage === 'COLL') return `COLL - ${String(s.caseId || '').replace(/^COLL\s*/i, '') || '?'}`;
  if (stage === 'OLLCP') {
    const m = /^OLLCP(\d+)\s+(\d+)$/i.exec(s.caseId || '');
    return m ? `OLLCP ${m[1]}-${m[2]}` : 'OLLCP';
  }
  if (stage === '1LLL') {
    const m = /^1LLL\s+(\d+)\s+(\d+)$/i.exec(s.caseId || '');
    return m ? `1LLL ${m[1]}-${m[2]}` : '1LLL';
  }
  if (['VLS', 'WV', 'SV', 'CLS', 'OLS'].includes(stage)) {
    const rest = String(s.caseId || '').replace(new RegExp('^' + stage + '\\s*', 'i'), '');
    return rest ? `${stage} - ${rest}` : stage;
  }
  return stage;
}
function renderSteps(res) {
  const box = $('steps');
  highlightedMove = -1; highlightedToken = null; highlightedStep = null;
  box.innerHTML = '';
  if (!res) { box.innerHTML = '<div class="empty">没有找到解。</div>'; return; }
  const inspection = document.createElement('div');
  inspection.className = 'step Inspection';
  inspection.innerHTML = `<div class="tag">观察转体</div><div class="alg">${res.inspection || '无需转体'}</div><div class="len">0</div>`;
  inspection.dataset.move = inspectionMoves(res);
  if (res.inspection) renderMoveTokens(inspection.querySelector('.alg'), res.inspection, 0);
  inspection.onclick = () => { inspection.classList.add('revealed'); seekPlaybackMove(+inspection.dataset.move); };
  const ease = inspectionEase(res);
  inspection.title = `观察友好度 ${ease.score}/100（${ease.label}）`;
  if(res.inspection) appendCopy(inspection,res.inspection,'复制观察转体');
  box.appendChild(inspection);
  if (!res.steps.length) {
    const done = document.createElement('div');
    done.className = 'step Cross';
    done.innerHTML = '<div class="tag">目标</div><div class="alg">已完成</div><div class="len">0</div>';
    box.appendChild(done);
  }
  let rootPath=[normalizedScramble(),res.inspection||''].filter(Boolean).join(' ');
  const rows=solutionRows(res);
  rows.forEach((s,rowIndex) => {
    rootPath=[rootPath,s.logicalAlg ?? s.alg].filter(Boolean).join(' ');
    const div = document.createElement('div');
    div.className = 'step ' + s.stage;
    const tag = stepTag(s) + (s.internalRotation ? ' - 内部转体' : '');
    const h = S.htmOf(s.alg.split(' '));
    const extra = !s.keyhole && s.actualPairs > (res.preSolvePairs ?? 4) ? ` - 顺带多解 ${s.actualPairs - res.preSolvePairs} 组` : '';
    const shortTag = s.stage;
    const slots = !s.keyhole && s.stage.endsWith('Cross') ? completedSlots([rootPath,s.correction].filter(Boolean).join(' ')) : [];
    const detail = s.keyhole ? s.technique||'keyhole' : s.stage.endsWith('Cross') ? slots.join('+') : s.stage === 'F2L'
      ? [s.slot||'',s.borrowedSlots?.length?'借空槽 '+s.borrowedSlots.join('+'):'',s.marked ? '标态' : '',s.newPairs>1?`多组×${s.newPairs}`:'',s.internalRotation?'内部转体':''].filter(Boolean).join(' · ')
      : s.source==='slot-search' ? [s.slot,s.caseId].filter(Boolean).join(' · ')
      : tag.replace(shortTag, '').replace(/^\s*[-·]\s*/, '');
    div.innerHTML = `<div class="tag">${shortTag}<small>${[detail,extra.replace(/^\s*-\s*/,'')].filter(Boolean).join(' · ')}</small></div><div class="alg">${s.alg}</div><div class="len">${h}</div>`;
    if(slots.length) div.querySelector('small').title='预解完成后的实际槽位';
    div.dataset.move = s.endMove;
    renderMoveTokens(div.querySelector('.alg'), s.alg, s.startMove, s.underlined, s.displayTokens);
    if (isPseudoPreSolve(s.stage) && s.underlined.length) {
      const next=rows[rowIndex+1];
      if (next?.source==='keyhole-presolve') for (const turn of div.querySelectorAll('.joined-turn'))
        turn.title+='\n原分段 '+s.logicalAlg+' | '+next.logicalAlg;
    }
    const metric=div.querySelector('.len');
    metric.tabIndex=0;
    const showMetric=()=>{
      const d=globalThis.algSpeedDetails?.(s.alg);
      if(!d)return;
      const wide=s.alg.split(/\s+/).filter(t=>/^[rlufbd]/.test(t)).length;
      const label=`MCC ${d.score} · 换手 ${d.regrips} (+${d.regripCost.toFixed(1)}) · 宽层 ${wide} · 动作惩罚 ${S.humanPenalty([s]).toFixed(1)}`;
      metric.title=document.documentElement.lang==='en'?english(label):label;
    };
    metric.onmouseenter=metric.onfocus=showMetric;
    div.onclick = () => { div.classList.add('revealed'); seekPlaybackMove(+div.dataset.move); };
    const canBranch = ['f2l', 'full'].includes($('target').value) && !s.opening &&
      (s.stage.endsWith('Cross') || s.stage === 'F2L') && rowIndex < rows.length - 1;
    if (canBranch) {
      const hasMoves = rows.slice(0, rowIndex + 1).some(r => (r.alg || '').trim());
      if (hasMoves) appendBranch(div, res, rows, rowIndex, s.stage);
    }
    appendCopy(div,s.alg,`复制 ${s.stage} 解法`);
    box.appendChild(div);
  });
  renderStageMarkers(rows);
}
function renderMoveTokens(container, alg, offset, underlined=[], displayTokens=null) {
  container.replaceChildren();
  if (displayTokens && displayTokens.length) {
    displayTokens.forEach((tok, i) => {
      if (i) container.appendChild(document.createTextNode(' '));
      const span = document.createElement('span');
      if (tok.cancelled) {
        span.className = 'move-cancelled';
        span.textContent = tok.text;
        span.title = '跨段完全抵消';
      } else {
        span.className = 'move-token' + (tok.joined ? ' joined-turn' : '');
        span.dataset.move = tok.moveIdx;
        span.textContent = tok.text;
        span.title = `跳到第 ${tok.moveIdx} 步`;
        span.onclick = e => { e.stopPropagation(); seekPlaybackMove(tok.moveIdx); };
      }
      container.appendChild(span);
    });
    return;
  }
  alg.split(/\s+/).filter(Boolean).forEach((token, i) => {
    if (i) container.appendChild(document.createTextNode(' '));
    const span = document.createElement('span'); span.className = 'move-token';
    if (underlined.includes(i)) span.classList.add('joined-turn');
    const moveIdx = offset + i + 1;
    span.dataset.move = moveIdx; span.textContent = token;
    span.title = `跳到第 ${moveIdx} 步`;
    span.onclick = e => { e.stopPropagation(); seekPlaybackMove(moveIdx); };
    container.appendChild(span);
  });
}
function updateMoveHighlight() {
  let move = playbackMove;
  if (twistyView === '3d' && !twistyRefreshing && twistySignature === `${normalizedScramble()}|${twistyAlg()}` &&
      twistyTimestamp > (twistyTimes[twistyMove] ?? 0) + 0.001) move = twistyMove + 1;
  if (highlightedMove === move) return;
  highlightedToken?.classList.remove('current-move'); highlightedToken?.removeAttribute('aria-current');
  highlightedStep?.classList.remove('current-phase');
  highlightedMove = move;
  highlightedToken = $('steps').querySelector(`.move-token[data-move="${move}"]`);
  highlightedStep = highlightedToken?.closest('.step') || null;
  highlightedToken?.classList.add('current-move'); highlightedToken?.setAttribute('aria-current', 'true');
  highlightedStep?.classList.add('current-phase');
}
function replay() {
  seekPlaybackMove(+$('stepRange').value);
}
function seekPlaybackMove(move) {
  if (!lastResult) return;
  const result = lastResult;
  pausePlayback();
  showPlaybackMove(move);
  if (twistyView === '3d') refreshTwisty().then(() => { if (lastResult === result) seekTwistyMove(move); });
}

// ---------- 2D / 3D view ----------
let twisty = null, twistyLoading = null, twistyIndexer = null, twistyRange = null;
let twistyTotal = 0, twistyView = '2d', twistyMove = 0, twistyTimes = [], twistyTimestamp = 0;
let twistySignature = '', twistyRefresh = null, twistyRevision = 0, twistyPlaying = false;
let playbackMove = 0, twistyRefreshing = false;
let playback2dTimer = null, playbackSpeed = 1;
let highlightedMove = -1, highlightedToken = null, highlightedStep = null;
const twistyAlg = () => !lastResult ? '' : [lastResult.inspection, ...lastResult.steps.map(s => s.alg)].filter(Boolean).join(' ');
const playbackTokens = () => twistyAlg().split(/\s+/).filter(Boolean);
const normalizedScramble = () => {
  const raw = $('scramble').value.trim();
  if (!raw) return '';
  const parsed = parseUserSolveTokens(raw);
  if (parsed.tokens.length && !parsed.invalid.length) return parsed.tokens.join(' ');
  return raw.split(/\s+/).filter(Boolean).map(t => t.replace(/[’‘′＇`]/g, "'").replace(/２/g, '2').replace(/(?:2'|'2)$/, '2')).join(' ');
};
const inspectionMoves = r => (r?.inspection||'').split(/\s+/).filter(Boolean).length;
function renderStageMarkers(rows) {
  const box = $('stageMarkers'); box.replaceChildren();
  if (!lastResult) return;
  const total = playbackTokens().length, nodes = new Map([[0, '起点']]);
  const inspection = inspectionMoves(lastResult);
  if (inspection) nodes.set(inspection, '观察完成');
  rows.forEach(step => nodes.set(step.endMove, `${stepTag(step)} 完成`));
  const list = [...nodes];
  list.forEach(([move, label], i) => {
    const button = document.createElement('button'); button.type = 'button';
    button.className = 'stage-marker'; button.dataset.move = move;
    button.style.left = `${total ? move / total * 100 : 0}%`;
    const gap = Math.min(i ? move - list[i - 1][0] : Infinity, i + 1 < list.length ? list[i + 1][0] - move : Infinity);
    button.style.setProperty('--hit-width', `${total && Number.isFinite(gap) ? gap / total * 100 : 100}%`);
    button.title = `${label} · ${move}/${total}`; button.setAttribute('aria-label', button.title);
    button.onclick = () => seekPlaybackMove(move); box.appendChild(button);
  });
}
function showPlaybackMove(k) {
  const tokens = playbackTokens();
  playbackMove = Math.max(0, Math.min(k, tokens.length));
  const prefix = tokens.slice(0, playbackMove).join(' ');
  const view = stateAt(normalizedScramble(), prefix ? [{ alg: prefix }] : [], prefix ? 1 : 0, '');
  renderNet(view.st, view.centers);
  syncTwistyFocus();
  $('stepRange').value = playbackMove;
  $('stepLabel').textContent = `${playbackMove}/${tokens.length}`;
  $('stepLabel').title = playbackMove <= inspectionMoves(lastResult) ? '观察转体'
    : solutionRows(lastResult).find(s=>s.endMove>=playbackMove)?.stage || 'start';
  $('stepRange').closest('.timeline-track').style.setProperty('--playback-progress', `${tokens.length ? playbackMove / tokens.length * 100 : 0}%`);
  for (const marker of $('stageMarkers').children) {
    marker.classList.toggle('past', +marker.dataset.move < playbackMove);
    marker.classList.toggle('current', +marker.dataset.move === playbackMove);
    if (+marker.dataset.move === playbackMove) marker.setAttribute('aria-current', 'step'); else marker.removeAttribute('aria-current');
  }
  updateMoveHighlight();
  updatePlaybackButtons();
}
function updatePlaybackButtons() {
  const hasMoves = !!twistyAlg();
  const playing = twistyView === '2d' ? playback2dTimer !== null : twistyPlaying;
  $('prevMove').disabled = !hasMoves || playing || (twistyView === '3d' ? twistyTimestamp <= (twistyRange?.start ?? 0) : playbackMove <= 0);
  $('nextMove').disabled = !hasMoves || playing || (twistyView === '3d' ? twistyMove >= twistyTotal : playbackMove >= playbackTokens().length);
  $('playMoves').disabled = !hasMoves || playing;
  $('pauseMoves').disabled = !playing;
}
function pausePlayback() {
  clearTimeout(playback2dTimer); playback2dTimer = null;
  twisty?.pause();
  updatePlaybackButtons();
}
function play2d() {
  pausePlayback();
  const result = lastResult;
  if (!result || !playbackTokens().length) return;
  if (playbackMove >= playbackTokens().length) showPlaybackMove(0);
  const stepMs = () => Math.round(600 / playbackSpeed);
  const advance = () => {
    if (lastResult !== result || twistyView !== '2d') { pausePlayback(); return; }
    showPlaybackMove(playbackMove + 1);
    if (playbackMove >= playbackTokens().length) pausePlayback();
    else playback2dTimer = setTimeout(advance, stepMs());
  };
  playback2dTimer = setTimeout(advance, stepMs());
  updatePlaybackButtons();
}
function moveAtTimestamp(timestamp) {
  let index = 0;
  while (index < twistyTotal && twistyTimes[index + 1] <= timestamp + 0.001) index++;
  return index;
}
async function ensureTwisty() {
  if (twisty) return twisty;
  if (!twistyLoading) twistyLoading = (async () => {
    const m = await import('./vendor/cubing/twisty/index.js');
    twisty = new m.TwistyPlayer({ puzzle: '3x3x3', visualization: '3D', controlPanel: 'none', background: 'none' });
    twisty.indexer = 'simple';
    twisty.tempoScale = playbackSpeed;
    twisty.style.width = '100%'; twisty.style.height = '100%';
    $('twisty').appendChild(twisty);
    twisty.experimentalModel.playingInfo.addFreshListener(info => {
      twistyPlaying = info.playing;
      updatePlaybackButtons();
    });
    twisty.experimentalModel.detailedTimelineInfo.addFreshListener(info => {
      twistyTimestamp = info.timestamp;
      twistyMove = moveAtTimestamp(info.timestamp);
      if (twistyView === '3d' && lastResult && !twistyRefreshing && playbackMove !== twistyMove) showPlaybackMove(twistyMove);
      if (twistyView === '3d' && lastResult) updateMoveHighlight();
      updatePlaybackButtons();
    });
    return twisty;
  })();
  return twistyLoading;
}
async function refreshTwisty() {
  if (!twisty) return;
  const scramble = normalizedScramble(), alg = twistyAlg(), signature = `${scramble}|${alg}`;
  if (scramble.split(' ').filter(Boolean).some(t => !C.MOVES.has(t))) return;
  if (signature === twistySignature && twistyRefresh) return twistyRefresh;
  twistySignature = signature;
  const revision = ++twistyRevision;
  twistyRefreshing = true;
  twisty.pause();
  twisty.experimentalSetupAlg = scramble;
  twisty.experimentalSetupAnchor = 'start';
  twisty.alg = alg;
  twisty.timestamp = 0;
  twistyRefresh = (async () => {
    const [indexer, timeline] = await Promise.all([twisty.experimentalModel.indexer.get(), twisty.experimentalModel.detailedTimelineInfo.get()]);
    if (revision !== twistyRevision) return;
    twistyIndexer = indexer;
    twistyTotal = indexer.numAnimatedLeaves();
    twistyRange = timeline.timeRange;
    twistyTimes = Array.from({ length: twistyTotal + 1 }, (_, i) => i === twistyTotal ? timeline.timeRange.end : indexer.indexToMoveStartTimestamp(i));
    twistyMove = 0; twistyTimestamp = 0;
    twistyRefreshing = false;
    syncTwistyFocus();
    updatePlaybackButtons();
  })();
  return twistyRefresh;
}
function seekTwistyMove(k) {
  if (!twisty || !twistyIndexer) return;
  k = Math.max(0, Math.min(Number.isFinite(k) ? k : 0, twistyTotal));
  twisty.pause();
  twistyMove = k;
  twistyTimestamp = twistyTimes[k] ?? 0;
  twisty.timestamp = twistyTimestamp;
  showPlaybackMove(k);
  updatePlaybackButtons();
}
function stepBy(dir) {
  pausePlayback();
  if (lastResult) showPlaybackMove(playbackMove + dir);
}
async function animateTwistyMove(direction) {
  const result = lastResult;
  await refreshTwisty();
  if (!result || lastResult !== result || twistyView !== '3d') return;
  const info = await twisty.experimentalModel.detailedTimelineInfo.get();
  if ((direction > 0 && info.atEnd) || (direction < 0 && info.atStart)) return;
  twisty.pause();
  await twisty.experimentalModel.playingInfo.get();
  if (lastResult !== result || twistyView !== '3d') return;
  // Use cubing.js's own forward/backward animation and move boundaries.
  twisty.experimentalModel.playingInfo.set({ playing: true, direction, untilBoundary: 'move', loop: false });
}
async function setView(view) {
  const move = playbackMove, result = lastResult;
  pausePlayback();
  twistyView = view;
  for (const b of $('viewToggle').querySelectorAll('button')) b.classList.toggle('on', b.dataset.view === view);
  $('net').style.display = view === '2d' ? 'grid' : 'none';
  $('twisty').style.display = view === '3d' ? 'block' : 'none';
  $('twisty').hidden = view !== '3d';
  if (view === '3d') {
    await ensureTwisty();
    await refreshTwisty();
    if (twistyView === '3d' && lastResult === result) seekTwistyMove(move);
  } else if (lastResult) showPlaybackMove(move);
  updatePlaybackButtons();
}
$('viewToggle').onclick = e => { const b = e.target.closest('button'); if (b) setView(b.dataset.view); };
$('speedToggle').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  const next = Number(b.dataset.speed);
  if (!Number.isFinite(next) || next <= 0) return;
  playbackSpeed = next;
  for (const btn of $('speedToggle').querySelectorAll('button')) btn.classList.toggle('on', btn === b);
  if (twisty) twisty.tempoScale = playbackSpeed;
};
$('playMoves').onclick = async () => {
  if (twistyView === '2d') { play2d(); return; }
  const result = lastResult;
  await ensureTwisty();
  await refreshTwisty();
  if (!twistyTotal || twistyView !== '3d' || lastResult !== result) return;
  if (twistyMove >= twistyTotal) seekTwistyMove(0);
  twisty.play();
};
$('pauseMoves').onclick = pausePlayback;
$('prevMove').onclick = async () => {
  if (twistyView !== '3d') return stepBy(-1);
  await animateTwistyMove(-1);
};
$('nextMove').onclick = async () => {
  if (twistyView !== '3d') return stepBy(1);
  await animateTwistyMove(1);
};
const selectedColors = () => [...document.querySelectorAll('#colors input:checked')].map((x) => x.value);
function facesSet() {
  const all = [...document.querySelectorAll('#faces input')];
  const on = all.filter((x) => x.checked).map((x) => x.value);
  return on.length === all.length ? null : new Set(on);
}
function preFacesSet() {
  if ($('preFacesSame').checked) return null;
  const global = facesSet();
  const on = [...document.querySelectorAll('#preFaces input')].filter(x => x.checked).map(x => x.value);
  const filtered = global ? on.filter(f => global.has(f)) : on;
  const gAll = global ? [...global] : FACE_SET;
  if (filtered.length === gAll.length && gAll.every(f => filtered.includes(f))) return null;
  return new Set(filtered);
}
function readPreMaxDepth() {
  const input = $('preMaxDepth');
  const value = Number(input.value);
  const depth = Number.isFinite(value) && value >= 1 ? Math.min(18, Math.trunc(value)) : 12;
  input.value = String(depth);
  return depth;
}
function readTargetMaxHtm() {
  const input=$('preMaxDepth'),value=Number(input.value);
  const limit=Number.isFinite(value)&&value>=0?Math.min(120,Math.trunc(value)):12;
  input.value=String(limit);return limit;
}
$('preMaxDepth').addEventListener('change',()=>Object.hasOwn(PRE_TARGETS,$('target').value)?readTargetMaxHtm():readPreMaxDepth());
function optsFromUI(scale = 1) {
  const e = +$('effort').value;
  const profile = searchProfile(e);
  const target = $('target').value;
  const crossOnly = Object.hasOwn(PRE_TARGETS, target);
  const marked = target.endsWith('-marked') || (!crossOnly && PRE_MARKED.has($('xc').value));
  const totalHtm=crossOnly?readTargetMaxHtm():+$('maxhtm').value;
  return {
    ...profile, beam: Math.round(profile.beam * scale), crossCand: [2, 3, 4, 6, 10][e - 1],
    maxRot: +$('maxrot').value, maxHtm: totalHtm,
    faces: facesSet(), preFaces: crossOnly ? null : preFacesSet(), xcross: crossOnly ? PRE_TARGETS[target] : (PRE_XCROSS[$('xc').value] ?? 0), xcrossMarked: marked, compute: true,
    target: crossOnly ? 'cross' : target, resultCount: Math.max(1, Math.min(50, +$('resultCount').value || 1)),
    mode: crossOnly ? 'zb' : $('mode').value,
    directWide: true,
    preContinueToDepth: false,
    preMaxDepth: crossOnly?Math.min(18,totalHtm||18):readPreMaxDepth(),
    preThreads: 4,
    engine: SEARCH_ENGINE,
    extensions: crossOnly ? [] : [...document.querySelectorAll('#cfopExtensions input:checked')].map(x => x.value),
    wMcc: +$('objective').value,
    objective: +$('objective').value === 1 ? 'mcc' : 'htm',
  };
}
function paint(res, dt) {
  pausePlayback();
  playbackMove = 0;
  lastResult = res;
  const displayed = candidates.find(c => c.result === res || (c.result.equivalents || []).includes(res));
  if (displayed) {
    resultColor=displayed.result.color;
    activeKey = displayed.key;
    selectedByColor.set(resultColor,activeKey);
    for (const row of $('solutions').querySelectorAll('.item')) row.classList.toggle('active', row.dataset.key === activeKey);
  }
  $('copyResult').disabled = !res; $('exportResults').disabled = !res;
  renderEquivalents(res); refreshHistory();
  refreshSolutionNavigation();
  syncResultActionsDock();
  if (!res) {
    $('status').innerHTML = '<span class="err">没找到符合条件的解（可加底色、提高强度或放宽限制）。</span>';
    $('sTotal').textContent = '–'; $('sMcc').textContent = '–';
    renderSteps(null); $('stageMarkers').replaceChildren(); $('sliderWrap').style.display = 'none';
    if (twisty) refreshTwisty();
    updatePlaybackButtons();
    return;
  }
  $('sTotal').textContent = res.htm;
  $('sMcc').textContent = res.mcc != null ? res.mcc : '–';
  $('status').textContent = `${activeSearch ? '搜索中 · ' : ''}${dt ? dt + ' ms · ' : ''}${res.color ? COLOR_CN[res.color] + '底 · ' : ''}${solutionRows(res).length} 段 · 转体 ${res.rot}`;
  renderSteps(res);
  const r = $('stepRange');
  r.max = playbackTokens().length; r.value = inspectionMoves(res);
  $('sliderWrap').style.display = 'flex';
  replay();
}
async function runPreSolve() {
  const scramble = $('scramble').value.trim().replace(/\s+/g, ' '), colors = selectedColors();
  if (!scramble || !colors.length) { $('status').textContent = '请输入打乱并选择底色。'; return; }
  const k = PRE_TARGETS[$('target').value];
  const xcrossMarked = $('target').value.endsWith('-marked');
  const {preMaxDepth:maxDepth,maxHtm}=optsFromUI();
  const resultCount = Math.max(1, Math.min(50, +$('resultCount').value || 1));
  const objective = +$('objective').value === 1 ? 'mcc' : 'htm';
  const maxRot = Math.max(0, Math.min(12, +$('maxrot').value || 0));
  const effort = +$('effort').value || 3;
  const budgetMs = [2000, 5000, 10000, 20000, 40000][effort - 1];
  pausePlayback(); historyReturnView = null;
  const search = { worker: new Worker(SEARCH_ENGINE === 'legacy' ? './legacy-presearch-worker.mjs' : './exhaustive-worker.mjs', { type: 'module' }), deep: false, cancelled: false, resolve: null };
  activeSearch = search; candidates = [];
  setAction('solve','停止','stop'); $('deep').disabled = true;
  activeKey = null; $('solutions').replaceChildren(); $('solutionsWrap').style.display = 'none'; collapseSolutions();
  updateCandidates();
  $('status').textContent = '搜索中'; $('preDiagnostics').textContent = '';
  $('searchProgress').textContent = '';
  let error = null;
  try {
    for (const color of colors) {
      if (search.cancelled) break;
      const preOpts = { target: 'cross', xcross: k, xcrossMarked, objective, mode: 'zb', preMaxDepth: maxDepth, maxRot, maxHtm, faces: facesSet() };
      const reply = await new Promise(resolve => {
        search.resolve = resolve;
        search.worker.onmessage = ({ data }) => {
          if (search.cancelled) return;
          if (!data.progress) { search.resolve = null; resolve(data); return; }
          const incoming=(data.results||[]).map(r=>({...r,color,target:'cross',objective}));
          rememberResults(scramble, color, preOpts, incoming);
          const other = candidates.filter(c => c.result.color !== color);
          storeCandidates(scramble,[...other.map(c=>c.result),...incoming],resultCount);
          updateCandidates();
          if (activeCandidate()&&!search.selectionPinned) paint(activeCandidate().result, 0);
          if (data.diagnostics) {
            const d = data.diagnostics;
            const ok = d.provedOptimal ? `已证明 ≤${Math.max(0, d.provedDepth)} 步无解` : `已搜至 ${Math.max(0, d.provedDepth)} 步（未证完）`;
            $('preDiagnostics').textContent = d.kind === 'target-aware' ? `${d.provedOptimal ? '预解步数最优已证' : '当前最佳，未证明最优'} · 上限 ${d.maxDepth} 步 · ${d.nodes} 节点 · ${d.framesTried} 个观察朝向 · ${d.generatedRoots} 个预解 · 建表 ${d.warmupMs} ms` : `${ok} · 正在搜索第 ${Math.max(0, d.lastDepth)} 步 · ${d.nodes} 节点 · ${d.ms} ms · ${d.solutions} 个候选`;
          }
          $('status').textContent = '搜索中';
        };
        search.worker.onerror = event => { search.resolve = null; resolve({ error: event.message || '搜索线程出错' }); };
        search.worker.postMessage({ scramble, color, k, xcrossMarked, maxDepth, faces: facesSet() ? [...facesSet()] : null, resultCount, objective, maxRot, maxHtm, budgetMs, ...searchProfile(effort), seedResults: rememberResults(scramble, color, preOpts, []) });
      });
      if (reply.error) { error = reply.error; break; }
      if (reply.results) {
        rememberResults(scramble, color, preOpts, reply.results);
        storeCandidates(scramble,[...candidates.filter(c=>c.result.color!==color).map(c=>c.result),...reply.results.map(r=>({...r,color,target:'cross',objective}))],resultCount);
        updateCandidates(); if (activeCandidate()&&!search.selectionPinned) paint(activeCandidate().result, 0);
      }
      if (reply.diagnostics) {
        const d = reply.diagnostics;
        $('preDiagnostics').textContent = `${d.provedOptimal ? '步数最优已证' : '未证明最优'} · 证明深度 ${Math.max(0, d.provedDepth)} 步 · ${d.nodes} 节点 · ${d.ms} ms · ${d.generatedRoots ?? d.solutions} 个预解 · 建表 ${d.warmupMs ?? 0} ms${d.complete ? ' · 搜索范围完成' : ' · 未覆盖部分仍受预算限制'}`;
      }
    }
  } finally {
    search.worker.terminate(); activeSearch = null;
    setAction('solve','求解','search'); $('deep').disabled = false;
    refreshHistory();
  }
  if ($('scramble').value.trim().replace(/\s+/g, ' ') !== scramble) return;
  if (error) $('status').textContent = `搜索出错：${error}`;
  else if (search.cancelled) $('status').textContent = '已停止，结果未搜索完整';
  else $('status').textContent = '搜索结束（按所选目标与动作集合；初始观察转体不计分）';
}

async function run(deep, preSolveInput = null) {
  if (activeSearch) {
    if (deep === activeSearch.deep) {
      activeSearch.cancelled = true;
      activeSearch.worker.terminate();
      if (activeSearch.resolve) activeSearch.resolve({ cancelled: true });
    }
    return;
  }
  if (deep) return runContinuous();
  if (SEARCH_ENGINE==='legacy' && Object.hasOwn(PRE_TARGETS, $('target').value)) return runPreSolve();
  const sc = normalizedScramble();
  if (!sc) return;
  const colors = preSolveInput?.color ? [preSolveInput.color] : selectedColors();
  if (!colors.length) { $('status').textContent = '请选择至少一个底色。'; return; }
  pushSolutionUndo();
  pausePlayback(); historyReturnView = null;
  const search = { worker: acquireSolverWorker(), deep, cancelled: false, resolve: null };
  activeSearch = search;
  refreshUndoSolutionButton();
  $('solve').disabled = deep;
  setAction('solve',deep?'求解':'停止',deep?'search':'stop');
  $('deep').disabled = !deep;
  setAction('deep',deep?'停止':'极限',deep?'stop':'spark');
  $('status').textContent = deep ? '持续搜索中' : '搜索中';
  const t0 = performance.now();
  candidates = [];
  activeKey = null; $('solutions').replaceChildren();
  $('solutionsWrap').style.display = 'none'; collapseSolutions();
  updateCandidates();
  $('preDiagnostics').textContent = '';
  $('searchProgress').textContent = '';
  let best = null;
  let error = null;
  const diagnosticLines = [];
  const showDiagnostics = (items, color) => {
    for (const d of items || []) {
      const kind = d.k < 0 ? '自动比较' : d.k ? `${'X'.repeat(d.k)}Cross` : 'Cross';
      if (d.zbTotal?.searches) diagnosticLines.push(`${COLOR_CN[color]}底 ZBLS 全场：${d.zbTotal.searches} 状态 · ${d.zbTotal.nodes} 节点 · ${d.zbTotal.hits} 命中 · 缓存 ${d.zbTotal.cached}`);
      const slotDetails=slotSummary(color,d.slotSearch);
      if (slotDetails) diagnosticLines.push(slotDetails);
      if (d.kind === 'target-aware') {
        const name = d.target === 'f2l' ? 'F2L' : d.target === 'full' ? '完整复原' : kind;
        diagnosticLines.push(`${COLOR_CN[color]}底 ${name}：${d.nodes} 节点 · ${d.framesTried} 个观察朝向 · 生成 ${d.generatedRoots} / 评估 ${d.evaluatedRoots} 个预解 · F2L展开 ${d.macroNodes} / 末层评估 ${d.llEvaluations} · 搜索 ${d.ms} ms / 建表 ${d.warmupMs} ms · ${d.provedOptimal?'当前最短 HTM 已证；候选采样另计':'当前最佳，未证明全局最优'}`);
      } else if (d.kind === 'wide') {
        const reason = { nodes: '达到节点预算', candidates: '达到候选上限', depth: '完成设定深度' }[d.stopped] || d.stopped;
        const complete = d.completedDepth < 0 ? '无' : `${d.completedDepth} 步`;
        diagnosticLines.push(`${COLOR_CN[color]}底 ${kind} 宽层搜索（${d.threads || 1} 线程，${d.elapsedMs ?? '–'} ms）：${d.nodes} 节点，尝试至 ${d.lastDepth} 步，本策略完成至 ${complete}；${reason}，${d.solutions} 个预解${d.maxEvaluation ? `（最多继续评估 ${d.maxEvaluation} 个）` : ''}`);
      } else if (d.kind === 'face') {
        const capped = d.combos.filter(c => c.stopped === 'nodes').length;
        const candidateCapped = d.combos.filter(c => c.stopped === 'candidates').length;
        const depth = Math.max(0, ...d.combos.map(c => c.lastDepth));
        diagnosticLines.push(`${COLOR_CN[color]}底 ${kind} 面转搜索（${d.elapsedMs ?? '–'} ms）：${d.combos.reduce((n, c) => n + c.nodes, 0)} 节点，尝试至 ${depth} 步；${capped} 组触及节点上限，${candidateCapped} 组触及候选上限`);
      }
    }
    $('preDiagnostics').textContent = diagnosticLines.slice(-12).join('\n');
  };
  const incorporate = (results, color, opts) => {
    if (search.cancelled || normalizedScramble() !== sc) return;
    rememberResults(sc, color, opts, results || []);
    const incoming=(results||[]).map(r=>({...r,color,target:opts.target,objective:opts.objective}));
    // A later message can add equivalent executions to an unchanged primary
    // algorithm. Merge the whole group rather than skipping its repeated key.
    storeCandidates(sc,[...candidates.map(c=>c.result),...incoming],opts.resultCount);
    updateCandidates();
    best = activeCandidate()?.result || null;
    if (best && !search.selectionPinned) paint(best, Math.round(performance.now() - t0));
  };
  const opts = optsFromUI();
  if (preSolveInput) opts.preSolveInput = preSolveInput;
  try {
    await search.worker.solveColors(sc,colors,opts,color => {
      const seeds = rememberResults(sc,color,opts,[]);
      if (seeds.length) incorporate(seeds,color,opts);
      return seeds;
    },(color,reply) => {
      if (search.cancelled) return;
      if(reply.archive)saveArchive(sc,color,opts,reply.archive);
      showDiagnostics(reply.diagnostics,color);
      if (reply.results?.length) incorporate(reply.results,color,opts);
    });
  } catch (cause) {
    error = cause.message;
    search.cancelled = true;
  } finally {
    if (!search.cancelled && !error) {
      search.worker.onmessage = search.worker.onerror = null;
      retainedSolverWorker = search.worker;
    } else search.worker.terminate();
    activeSearch = null;
    $('solve').disabled = false;
    setAction('solve','求解','search');
    $('deep').disabled = false;
    setAction('deep','极限','spark');
    refreshHistory();
    refreshUndoSolutionButton();
  }
  if (normalizedScramble() !== sc) return;
  if ((best || !search.cancelled) && !search.selectionPinned) paint(best, Math.round(performance.now() - t0));
  else $('status').textContent = search.cancelled?'已停止':'搜索结束';
  if (search.cancelled && !error) {
    $('status').textContent = '已停止，结果未搜索完整';
    diagnosticLines.push('搜索由用户停止；当前分支可能尚未完成。');
    $('preDiagnostics').textContent = diagnosticLines.slice(-12).join('\n');
  }
  if (error) $('status').textContent = `求解出错：${error}`;
  else if(!search.cancelled&&Object.hasOwn(PRE_TARGETS,$('target').value)) $('status').textContent='搜索结束（按所选目标与动作集合；初始观察转体不计分）';
}
async function runContinuous() {
  const scramble = normalizedScramble(), colors = selectedColors(), opts = optsFromUI();
  if (!scramble || !colors.length) { $('status').textContent = '请输入打乱并选择底色。'; return; }
  pushSolutionUndo();
  pausePlayback(); historyReturnView = null;
  const search = { worker: acquireSolverWorker(), deep: true,
    cancelled: false, paused: false, resolve: null, diagnostics: [], elapsedMs: 0 };
  activeSearch = search;
  refreshUndoSolutionButton(); candidates = []; activeKey = null; lastResult = null;
  updateCandidates(); collapseSolutions();
  $('solve').disabled = true; setAction('deep','停止','stop');
  $('continuousControls').hidden = false; $('pauseSearch').disabled = false; setAction('pauseSearch','暂停','pause');
  $('status').textContent = '持续搜索初始化中'; $('preDiagnostics').textContent = '';
  $('searchProgress').textContent = '建立搜索任务，保留各分支进度';
  let error = null, finalReply = null;
  try {
    await new Promise(resolve => {
      search.resolve = resolve;
      search.worker.onmessage = ({ data }) => {
        if (search.cancelled || activeSearch !== search) return;
        if (data.error) { error = data.error; resolve(); return; }
        search.paused = !!data.paused; search.diagnostics = data.diagnostics || [];
        $('pauseSearch').disabled = !!data.initializing; setAction('pauseSearch',search.paused?'继续':'暂停',search.paused?'play':'pause');
        const incoming=data.results||[];
        const layout=r=>r && [r.inspection,...r.steps.map(s=>[s.stage,s.alg,s.logicalAlg,...(s.insertions||[])].join(':'))].join('|');
        const fingerprint=incoming.flatMap(r=>[r,...r.equivalents||[]]).map(r=>
          [r.color,r.htm,r.mcc,layout(r)].join('|')).join('\n');
        const changed=search.lastRanking!==fingerprint;
        if(changed){
          search.lastRanking=fingerprint;
          storeCandidates(scramble,[...candidates.map(c=>c.result),...incoming],opts.resultCount);
          updateCandidates();
        }
        const combined=candidates.map(c=>c.result);
        if(changed)for (const color of colors) rememberResults(scramble, color, opts, combined.filter(r => r.color === color));
        const best = visibleCandidates()[0]?.result;
        if (best && changed) {
          if (!search.selectionPinned) {
            // Do not reset playback every time a progress counter arrives.
            const execution = r => r && [r.inspection, ...r.steps.map(s => s.alg)].join('|');
            if (execution(lastResult) !== execution(best)) paint(best, 0);
            else {
              const changedRows=layout(lastResult)!==layout(best);
              lastResult=best;
              if (changedRows) { renderSteps(best); showPlaybackMove(playbackMove); }
              renderEquivalents(best);
            }
          }
        }
        if(changed){refreshSolutionNavigation();refreshHistory();}
        const ds = search.diagnostics, sum = name => ds.reduce((n, d) => n + (d[name] || 0), 0);
        search.elapsedMs = data.elapsedMs ?? sum('ms');
        const secs = Math.max(0.1, search.elapsedMs / 1000);
        const nodesK = Math.round(sum('nodes') / 1000);
        const hits = sum('llCacheHits');
        search.cpuGuard = data.cpuGuard || search.cpuGuard;
        const guardTag = data.cpuGuard
          ? ` · ${data.cpuGuard.workers} 线程${data.cpuGuard.mode === 'throttled' ? '（负载保护）' : data.cpuGuard.mode === 'background' ? '（后台节能）' : ''}`
          : '';
        $('searchProgress').textContent = `有效搜索 ${Math.round(search.elapsedMs / 1000)} 秒 · 预解 ${sum('distinctRoots')} · 末层 ${sum('llEvaluations')}${hits ? ` (+${hits} 命中)` : ''}${nodesK ? ` · ${nodesK}k 节点 (${Math.round(nodesK / secs)}k/s)` : ''}${guardTag}`;
        $('status').textContent = data.initializing ? `建立${COLOR_CN[data.initializing]}底首批候选，可随时停止` : `${search.paused ? '已暂停，进度保留' : '搜索中'} · ${best ? `最佳 ${best.htm} HTM · ` : ''}未证明最优`;
        $('preDiagnostics').textContent = ds.map(d => `${COLOR_CN[d.color]}底：新增预解节点 ${d.nodes} · 不同预解 ${d.distinctRoots} · 已续解预解 ${d.evaluatedRoots} · 等价预解合并 ${d.equivalentRoots}\nF2L 状态 ${d.macroNodes} · 插入尝试 ${d.macroCandidates} · 末层评估 ${d.llEvaluations} · 完成续解任务 ${d.tasksCompleted} · 分支轮换 ${d.continuationSwitches}\n待处理 ${d.queuedRoots} · 活动 ${d.activeRoots} · 保留 ${d.retainedRootContexts}/${d.rootCapacity} · 状态记录 ${d.retainedLabels}/${d.labelCapacity} · 保留 DFS 栈 ${d.retainedStacks} · 完成枚举任务 ${d.completedRootJobs}/${d.rootJobs}\n初始搜索 ${d.bootstrapMs} ms / ${d.bootstrapNodes} 节点（同会话有结果时复用，否则只运行一次） · 停止原因 ${d.stopped || '继续中'}`).join('\n\n');
        if(data.archive)search.archive=data.archive;
        const creative=ds.filter(d=>d.creative).map(d=>`${COLOR_CN[d.color]}底 · 新分支 ${d.creative.probes} · Keyhole ${d.creative.pseudoRoots} · 联合命中 ${d.creative.jointHits} · 宽层 ${d.creative.wideHits} · 淘汰分支 ${d.retiredRoots||0}`);
        if(creative.length)$('preDiagnostics').append(document.createTextNode('\n'+creative.join('\n')));
        const slotDetails=ds.map(d=>slotSummary(d.color,d.slotSearch)).filter(Boolean);
        if(slotDetails.length)$('preDiagnostics').append(document.createTextNode('\n'+slotDetails.join('\n')));
        if (data.paused || data.finished) for(const color of colors)saveArchive(scramble,color,opts,[...(search.archive||[]),...combined]);
        if (data.finished) { finalReply = data; resolve(); }
      };
      search.worker.onerror = e => { error = e.message; resolve(); };
      const seeds = colors.flatMap(color => rememberResults(scramble, color, opts, []));
      search.worker.postMessage({ command: 'continuous-start', scramble, colors, opts: { ...opts, seedResults: seeds } });
    });
  } finally {
    search.worker.terminate();
    for(const color of colors)saveArchive(scramble,color,opts,[...(search.archive||[]),...candidates.map(c=>c.result)]);
    if (activeSearch === search) activeSearch = null;
    $('solve').disabled = false; setAction('deep','极限','spark'); $('continuousControls').hidden = true;
    refreshHistory();
    refreshUndoSolutionButton();
  }
  if (normalizedScramble() !== scramble) return;
  if (error) $('status').textContent = `搜索出错：${error}`;
  else if (finalReply?.diagnostics.some(d => d.stopped === 'memory')) $('status').textContent = '达到内存记录上限，已保留当前最佳；未证明最优';
  else if(finalReply?.diagnostics.some(d=>d.stopped==='bounded'||d.retiredRoots)) $('status').textContent='搜索预算已用尽，保留已找到的解法';
  else $('status').textContent = search.cancelled ? '已停止，保留当前最佳；未证明最优' : '设定的预解与宏搜索范围已完成；未证明全局最优';
}
$('pauseSearch').onclick = () => {
  if (!activeSearch?.deep) return;
  $('pauseSearch').disabled = true;
  activeSearch.worker.postMessage({ command: activeSearch.paused ? 'continuous-resume' : 'continuous-pause' });
};
function renderEquivalents(res) {
  const group = candidates.find(c => c.result === res || (c.result.equivalents || []).includes(res))?.result || res;
  const variants = group ? [group, ...(group.equivalents || [])].slice(0, 3) : [];
  const box = $('equivalents'); box.replaceChildren();
  $('equivalentsWrap').hidden = variants.length < 2;
  if (variants.length < 2) { $('equivalentsWrap').open = false; return; }
  $('equivalentsSummary').textContent = `等价手法 · ${variants.length} 种（同一方案）`;
  variants.forEach((variant, i) => {
    const button = document.createElement('button'); button.type = 'button';
    button.className = 'item' + (variant === res ? ' active' : '');
    const rows=solutionRows(variant), multiline=variant.steps.some(s=>s.insertions?.length>1);
    button.classList.toggle('keyhole-variant',multiline);
    button.append(`${i === 0 ? '主手法' : '手法 ' + (i + 1)} · ${variant.htm} HTM · MCC ${variant.mcc}`);
    if (variant.inspection) button.append((multiline?'\n':' · ')+variant.inspection);
    let hasAlg=!!variant.inspection;
    for (const row of rows) {
      if (!row.alg) continue;
      button.append(multiline?'\n'+row.stage+(row.keyhole?' · '+(row.technique||'keyhole'):'')+'   ':hasAlg?' / ':' · ');
      if (!row.underlined.length) button.append(row.alg);
      else row.alg.split(' ').forEach((token,j)=>{
        if (j) button.append(' ');
        if (!row.underlined.includes(j)) { button.append(token); return; }
        const turn=document.createElement('span'); turn.className='joined-turn'; turn.textContent=token; button.append(turn);
      });
      hasAlg=true;
    }
    button.title = button.textContent; button.onclick = () => { if (activeSearch) activeSearch.selectionPinned = true; paint(variant, 0); }; box.appendChild(button);
  });
}
$('copyResult').onclick = async () => {
  if (!lastResult) return;
  copyText($('copyResult'),formatSolutionText(normalizedScramble(),lastResult));
};
$('exportResults').onclick = () => {
  if (!lastResult) return;
  const opts = optsFromUI();
  const withRows = r => ({...r,displaySteps:solutionRows(r).map(s=>({stage:s.stage,alg:s.alg,
    ...(s.keyhole?{note:'keyhole'}:{}),...(s.underlined.length?{underlined:s.underlined}:{})})),
    ...(r.equivalents?{equivalents:r.equivalents.map(withRows)}:{})});
  const blob = new Blob([JSON.stringify({ scramble: normalizedScramble(), options: { ...opts, faces: opts.faces ? [...opts.faces] : null },
    selected: withRows(lastResult), results: candidates.map(c => withRows(c.result)), diagnostics: $('preDiagnostics').textContent, exportedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = 'cube-solutions.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('restoreBest').onclick = () => {
  if (activeSearch) return;
  pausePlayback();
  if (historyReturnView) {
    const saved = historyReturnView; historyReturnView = null;
    candidates = saved.candidates; activeKey = saved.activeKey;
    resultColor=saved.resultColor; selectedByColor.clear();
    for(const [color,key] of saved.selections) selectedByColor.set(color,key);
    updateCandidates();
    if (saved.result) {
      paint(saved.result, 0); showPlaybackMove(saved.move ?? saved.step);
      if (twistyView === '3d') refreshTwisty().then(() => {
        if (lastResult !== saved.result) return;
        if (saved.view === '3d') twisty.timestamp = saved.timestamp;
        else seekTwistyMove(saved.move ?? saved.step);
      });
    } else {
      lastResult = null; $('steps').innerHTML = saved.emptySteps;
      $('sTotal').textContent = '–'; $('sMcc').textContent = '–'; $('sliderWrap').style.display = 'none';
      $('copyResult').disabled = true; $('exportResults').disabled = true;
      renderEquivalents(null); refreshHistory();
      const view = stateAt(normalizedScramble(), [], 0, ''); renderNet(view.st, view.centers);
      $('stageMarkers').replaceChildren();
      if (twisty) refreshTwisty(); updatePlaybackButtons();
      refreshSolutionNavigation();
    }
    collapseSolutions(); if (saved.solutionsOpen) $('solutionsToggle').click();
    $('solutions').scrollTop = saved.scrollTop;
    $('equivalentsWrap').open = saved.equivalentsOpen;
    $('status').textContent = saved.status;
    return;
  }
  const entry = historyForUI(); if (!entry) return;
  historyReturnView = { candidates, activeKey, result: lastResult, step: +$('stepRange').value,
    resultColor,selections:[...selectedByColor],
    timestamp: twistyTimestamp, move: playbackMove, view: twistyView, status: sourceText($('status')), emptySteps: $('steps').innerHTML,
    solutionsOpen: !$('solutions').hidden, scrollTop: $('solutions').scrollTop,
    equivalentsOpen: $('equivalentsWrap').open };
  const historical=presentResult(normalizedScramble(),entry.result);
  candidates = [{ key: `history|${entry.date}`, result: historical }]; activeKey = candidates[0].key;
  updateCandidates(); paint(historical, 0); $('status').textContent = '已载入此配置的历史最佳';
};
function candidateLabel(item, i) {
  const r = item.result;
  const extra = r.steps.map(s => ({ COLL: 'coll', OLLCP: 'ollcp', '1LLL': '1lll', WV: 'wv', SV: 'sv', CLS: 'cls', VLS: 'vls' }[s.stage])).filter(Boolean);
  const notes=resultNotes(r,normalizedScramble());
  const techniques = ` · ${resultType(r)}${r.target==='full'?extra.map(x=>' · '+x).join(''):''}${notes?' · '+notes:''}`;
  const flags = r.provedOptimal ? ' · 步数最优' : r.mccProved ? ' · MCC已证' : '';
  const rootIndex=r.steps.findIndex(s=>s.stage.endsWith('Cross'));
  const pairNames=rootIndex>=0?completedSlots([normalizedScramble(),r.inspection,...r.steps.slice(0,rootIndex+1).map(s=>s.alg)].filter(Boolean).join(' ')).join('+'):'';
  return `${i + 1}. ${COLOR_CN[r.color]}底 · HTM ${r.htm} · MCC ${r.mcc}${pairNames ? ' · ' + pairNames : ''}${flags}${techniques}`;
}
function selectCandidate(key) {
  const item = visibleCandidates().find(c => c.key === key);
  if (!item||item.result.color!==resultColor) return;
  if (activeSearch) activeSearch.selectionPinned = true;
  activeKey = key;
  const status = sourceText($('status'));
  paint(item.result, 0);
  if(activeSearch?.paused) $('status').textContent=`已暂停，进度保留 · ${COLOR_CN[item.result.color]}底 · ${item.result.htm} HTM`;
  else if (/^(已停止|搜索结束)/.test(status)) $('status').textContent = status;
  for (const el of $('solutions').querySelectorAll('.item')) el.classList.toggle('active', el.dataset.key === key);
}
function updateCandidates() {
  const box = $('solutions');
  box.replaceChildren();
  box.classList.toggle('chart-mode', candidateChart && candidates.length > 0);
  if(!candidates.some(c=>c.result.color===resultColor)) resultColor=candidates[0]?.result.color||null;
  const items=visibleCandidates();
  if(activeSearch&&!activeSearch.selectionPinned) activeKey=items[0]?.key||null;
  else if(!items.some(c=>c.key===activeKey)) activeKey=items.find(c=>c.key===selectedByColor.get(resultColor))?.key||items[0]?.key||null;
  if(resultColor&&activeKey) selectedByColor.set(resultColor,activeKey);
  if(items.length) {
    const color=resultColor;
    const group=document.createElement('div'); group.className='candidate-group'; group.dataset.color=color;
    group.setAttribute('role','group'); group.setAttribute('aria-label',`${COLOR_CN[color]}底 TOP 排行`);
    const heading=document.createElement('div'); heading.className='candidate-group-heading'; heading.appendChild(colorBadge(color));
    const total=document.createElement('span'); total.className='group-total'; total.textContent=`${keyholePreOnly?'Keyhole 预解':includeArchive?'已保留解法':'TOP'} ${items.length}`; heading.appendChild(total);
    const views=[
      ['按预解分组',groupRoots,()=>{groupRoots=!groupRoots;candidateChart=false;}],
      ['已保留解法',includeArchive,()=>{keyholePreOnly=false;includeArchive=!includeArchive;}],
      ['散点图',candidateChart,()=>{candidateChart=!candidateChart;}]
    ];
    if (archiveFor(normalizedScramble(),color,optsFromUI()).hasKeyholePreSolve() ||
        items.some(c=>c.result.steps[0]?.source==='keyhole-presolve'))
      views.splice(2,0,['Keyhole 预解',keyholePreOnly,()=>{keyholePreOnly=!keyholePreOnly;includeArchive=false;}]);
    const viewBar=document.createElement('div'); viewBar.className='candidate-views';
    for(const [label,pressed,toggle] of views){
      const button=document.createElement('button');button.type='button';button.className='candidate-view';
      button.textContent=label;button.setAttribute('aria-pressed',String(pressed));
      button.onclick=()=>{toggle();updateCandidates();if(label==='Keyhole 预解')selectCandidate(activeKey);};viewBar.append(button);
    }
    heading.append(viewBar);
    group.appendChild(heading);
    if (candidateChart) {
      const chartBox = document.createElement('div');
      renderParetoChart(chartBox, items, {
        activeKey,
        scramble: normalizedScramble(),
        onSelect: key => { selectCandidate(key); updateCandidates(); },
        lang: document.documentElement.lang || 'zh',
      });
      group.appendChild(chartBox);
    } else {
    const columns=document.createElement('div'); columns.className='candidate-columns'; columns.setAttribute('aria-hidden','true');
    ['#','HTM','MCC','方法','备注'].forEach((text,i)=>{
      const span=document.createElement('span'); span.textContent=text;
      span.className=['candidate-rank','candidate-metric','candidate-metric','candidate-method','candidate-notes'][i]; columns.appendChild(span);
    }); group.appendChild(columns);
    const rootGroups=new Map();
    items.forEach((item, i) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'item candidate-row' + (item.key === activeKey ? ' active' : '');
    row.dataset.key = item.key;
    const label = candidateLabel(item, i);
    const r = item.result;
    [i + 1, r.htm, r.mcc ?? '–', r.target==='full'?resultType(r):'–', resultNotes(r,normalizedScramble())].forEach((value, col) => {
      const span = document.createElement('span'); span.textContent = String(value);
      span.className = ['candidate-rank', 'candidate-metric', 'candidate-metric', 'candidate-method', 'candidate-notes'][col];
      row.appendChild(span);
    });
    row.title = label;
    row.setAttribute('aria-label', label);
    row.onclick = () => selectCandidate(item.key);
    if(groupRoots) {
      const r=item.result, idx=r.steps.findIndex(s=>s.stage.endsWith('Cross') && !isPseudoPreSolve(s.stage));
      const root=idx<0?[]:r.steps.slice(0,idx+1);
      const key=S.solutionPlanKey(normalizedScramble(),{...r,steps:root});
      if(!rootGroups.has(key)){
        const block=document.createElement('details');block.open=true;
        const rootAlg=isPseudoPreSolve(root[0]?.stage)?root.map(s=>s.alg).filter(Boolean).join(' / '):root.at(-1)?.logicalAlg??root.at(-1)?.alg;
        const head=document.createElement('summary');head.textContent=[r.inspection,rootAlg].filter(Boolean).join(' · ')||'Cross skip';
        block.append(head);group.append(block);rootGroups.set(key,block);
      }
      rootGroups.get(key).append(row);
    }else group.appendChild(row);
  });
    }
    box.appendChild(group);
  }
  $('solutionCount').textContent = items.length ? String(items.length) : '';
  $('solutionCount').title = keyholePreOnly ? `Keyhole 预解 ${items.length}` : includeArchive ? `已保留解法 ${items.length}` : `已找到 ${items.length} 条独立解法，最多显示 ${optsFromUI().resultCount} 条；数量受约束和搜索预算影响`;
  $('solutionsWrap').style.display = items.length ? 'block' : 'none';
  refreshSolutionNavigation();
  // A pinned row may leave TOP as better answers arrive. Keep the displayed
  // solution and navigation consistent by falling back within this color.
  if(activeSearch?.selectionPinned&&lastResult?.color===resultColor&&items.length) {
    const execution=r=>[r.inspection,...r.steps.map(s=>s.alg)].join('|');
    if(!items.some(c=>[c.result,...c.result.equivalents||[]].some(r=>execution(r)===execution(lastResult)))) paint(activeCandidate().result,0);
  }
}
function collapseSolutions() {
  $('solutions').hidden = true;
  $('solutionsToggle').classList.remove('open');
  $('solutionsToggle').setAttribute('aria-expanded', 'false');
  $('solutionsArrow').textContent = '▸';
}
$('solutionsToggle').onclick = () => {
  const open = $('solutions').hidden;
  $('solutions').hidden = !open;
  $('solutionsToggle').classList.toggle('open', open);
  $('solutionsToggle').setAttribute('aria-expanded', String(open));
  $('solutionsArrow').textContent = open ? '▾' : '▸';
};
function chips(box, items, defaults) {
  for (const it of items) {
    const label = document.createElement('label');
    label.className = 'chip' + (defaults.includes(it.v) ? ' on' : '');
    if (box.id === 'faces' || box.id === 'preFaces') {
      label.dataset.kind = 'URFDLB'.includes(it.v) ? 'face' : 'MES'.includes(it.v) ? 'slice' : 'wide';
    }
    label.innerHTML = `<input type="checkbox" ${defaults.includes(it.v) ? 'checked' : ''} value="${it.v}">`;
    label.append(box.id==='colors'?colorBadge(it.v,false):document.createTextNode(it.label));
    label.querySelector('input').onchange = (e) => {
      label.classList.toggle('on', e.target.checked);
      if (box.id === 'colors') syncColorSelection();
      if (box.id === 'faces') syncFaceSelection();
      if (box.id === 'preFaces') syncPreFaceSelection('chip');
    };
    box.appendChild(label);
  }
}
async function newScramble() {
  const revision=++scrambleRevision;
  let s = null;
  let source = '';
  if (wcaScramble) {
    try { s = String(await wcaScramble('333')).trim(); if (s) source = 'WCA 随机状态打乱（cubing.js）'; } catch (e) { console.warn('cubing.js scramble failed', e); }
  }
  if (!s && wcaPool.length) { s = wcaPool[(Math.random() * wcaPool.length) | 0]; source = 'WCA 随机状态打乱（cubing.js 离线池）'; }
  if (!s) {
    $('status').textContent = 'WCA 打乱生成器和离线打乱池均不可用。';
    return;
  }
  if(revision!==scrambleRevision) return;
  const prev = normalizedScramble();
  if (prev && prev !== s) pushScrambleHistory(prev);
  $('scramble').value = s;
  lastScrambleValue = s;
  syncScramblePreview();
  $('status').textContent = source;
}
function syncScramblePreview() {
  scrambleRevision++;
  retainedSolverWorker?.terminate(); retainedSolverWorker = null;
  if (activeSearch) {
    activeSearch.cancelled = true;
    activeSearch.worker.terminate();
    activeSearch.resolve?.({ cancelled: true });
  }
  pausePlayback();
  historyReturnView = null; lastResult = null; candidates = []; activeKey = null; playbackMove = 0;
  resultColor=null; selectedByColor.clear();
  $('solutions').replaceChildren(); $('solutionsWrap').style.display = 'none'; collapseSolutions();
  $('solutionCount').textContent='';
  $('steps').innerHTML = '<div class="empty">点「求解」开始。</div>';
  $('sTotal').textContent = '–'; $('sMcc').textContent = '–';
  $('stepRange').value = 0; $('sliderWrap').style.display = 'none';
  $('stageMarkers').replaceChildren(); $('stepLabel').textContent = '0/0';
  $('preDiagnostics').textContent = '';
  $('searchProgress').textContent = ''; $('equivalentsWrap').hidden = true;
  $('copyResult').disabled = true; $('exportResults').disabled = true; refreshHistory();
  refreshScrambleTools(); refreshSolutionNavigation(); syncResultActionsDock();
  const scramble = normalizedScramble();
  if (solutionUndoScramble && solutionUndoScramble !== scramble) {
    solutionUndoStack.length = 0;
    solutionRedoStack.length = 0;
    solutionUndoScramble = '';
  }
  refreshUndoSolutionButton();
  const valid = scramble.split(' ').filter(Boolean).every(t => C.MOVES.has(t));
  if (valid) $('scramble').removeAttribute('aria-invalid');
  else $('scramble').setAttribute('aria-invalid', 'true');
  if (valid) {
    const view = stateAt(scramble, [], 0, '');
    renderNet(view.st, view.centers);
  syncTwistyFocus();
    if (twisty) refreshTwisty();
  }
  updatePlaybackButtons();
  $('status').textContent = '就绪';
}
async function boot() {
  try {
    // WCA scramble: official cubing.js implementation (vendored, offline)
    try {
      const mod = await import('../web/vendor/cubing-scramble.mjs');
      wcaScramble = mod.randomScrambleForEvent;
    } catch (e) { console.warn('cubing.js unavailable, using local pool', e); }
    try { wcaPool = (await (await fetch('./public/wca-cubing.json')).json()).scrambles || []; } catch (e) { wcaPool = []; }
    await new Promise((r) => setTimeout(r, 20));
    $('status').textContent = '就绪';
    syncScramblePreview();
  } catch (e) {
    if ($('badge')) $('badge').textContent = '数据加载失败';
    $('status').innerHTML = '<span class="err">' + e.message + '</span>';
  }
}
const DEFAULT_FACES = ['U', 'R', 'F', 'D', 'L', 'B', 'r'];
chips($('colors'), ['U', 'D', 'F', 'B', 'R', 'L'].map((v) => ({ v, label: COLOR_CN[v] })), ['U']);
chips($('faces'), FACE_SET.map((v) => ({ v, label: v })), DEFAULT_FACES);
chips($('preFaces'), FACE_SET.map((v) => ({ v, label: v })), DEFAULT_FACES);
function syncColorSelection() {
  const inputs=[...$('colors').querySelectorAll('input')], count=inputs.filter(i=>i.checked).length;
  $('colorsAll').checked=count===inputs.length; $('colorsAll').indeterminate=count>0&&count<inputs.length;
  inputs.forEach(i=>i.closest('.chip').classList.toggle('on',i.checked));
}
$('colorsAll').onchange=()=>{
  $('colors').querySelectorAll('input').forEach(i=>{i.checked=$('colorsAll').checked;});
  syncColorSelection(); refreshHistory();
};
syncColorSelection();
function syncPreFaceSelection(mode = 'sync') {
  const globalChecked = new Set([...$('faces').querySelectorAll('input:checked')].map(i => i.value));
  const inputs = [...$('preFaces').querySelectorAll('input')];
  if (mode === 'sync' && $('preFacesSame').checked) {
    for (const i of inputs) i.checked = globalChecked.has(i.value);
  }
  for (const i of inputs) {
    const allowedGlobally = globalChecked.has(i.value);
    if (!allowedGlobally) i.checked = false;
    i.disabled = !allowedGlobally;
    i.closest('.chip').classList.toggle('on', i.checked);
    i.closest('.chip').style.opacity = allowedGlobally ? '' : '0.35';
  }
  const excluded = [...globalChecked].filter(f => !inputs.find(i => i.value === f)?.checked);
  if (mode === 'chip') $('preFacesSame').checked = excluded.length === 0;
  const badge = $('preFacesBadge');
  if (badge) {
    if ($('preFacesSame').checked || excluded.length === 0) badge.textContent = '同全局';
    else if (excluded.length <= 3) badge.textContent = `禁用 ${excluded.join(' ')}`;
    else badge.textContent = `仅 ${globalChecked.size - excluded.length} 项`;
  }
}
function syncFaceSelection() {
  const inputs=[...$('faces').querySelectorAll('input')], count=inputs.filter(i=>i.checked).length;
  $('facesAll').checked=count===inputs.length; $('facesAll').indeterminate=count>0&&count<inputs.length;
  inputs.forEach(i=>i.closest('.chip').classList.toggle('on',i.checked));
  syncPreFaceSelection('sync');
}
$('preFacesSame').onchange = () => {
  if ($('preFacesSame').checked) syncPreFaceSelection('sync');
  else syncPreFaceSelection('manual');
  refreshHistory();
};
$('facesAll').onchange=()=>{
  const all=$('facesAll').checked;
  $('faces').querySelectorAll('input').forEach(i=>{i.checked=all||DEFAULT_FACES.includes(i.value);});
  syncFaceSelection(); refreshHistory();
};
syncFaceSelection();
const saved = localStorage.getItem('zb-theme');
document.documentElement.dataset.theme = saved==='dark'?'dark':'light';
function refreshThemeButton() {
  const dark=document.documentElement.dataset.theme==='dark';
  buttonContent($('theme'),'',dark?'sun':'moon'); $('theme').title=$('theme').ariaLabel=dark?'切换到浅色':'切换到深色';
}
refreshThemeButton();
$('theme').onclick = () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  localStorage.setItem('zb-theme', t);
  refreshThemeButton();
};
for(const [id,name] of Object.entries({random:'random',solve:'search',deep:'spark',pauseSearch:'pause',copyResult:'copy',exportResults:'export',restoreBest:'history',clearTask:'clear',blindPractice:'practice',stageFocus:'focus',openCompare:'compare'})) {
  setAction(id,$(id).textContent.trim(),name);
}
setAction('undoSolution','','undo');
setAction('redoSolution','','redo');
setAction('prevSolution','','previous'); setAction('nextSolution','','next');
buttonContent($('undoScramble'),'','undo');
buttonContent($('redoScramble'),'','redo');
buttonContent($('clearScramble'),'','close');
buttonContent($('copyScramble'),'','copy');
lastScrambleValue = normalizedScramble();
refreshScrambleTools();
$('undoScramble').onclick=()=>{
  const cur = normalizedScramble();
  let target = '';
  while (scrambleHistory.length) {
    const candidate = scrambleHistory.pop();
    if (candidate && candidate !== cur) { target = candidate; break; }
  }
  if (!target) { refreshScrambleTools(); return; }
  if (cur && scrambleRedo.at(-1) !== cur) scrambleRedo.push(cur);
  if (scrambleRedo.length > 50) scrambleRedo.shift();
  $('scramble').value = target;
  lastScrambleValue = target;
  syncScramblePreview();
  $('scramble').focus();
};
$('redoScramble').onclick=()=>{
  const cur = normalizedScramble();
  let target = '';
  while (scrambleRedo.length) {
    const candidate = scrambleRedo.pop();
    if (candidate && candidate !== cur) { target = candidate; break; }
  }
  if (!target) { refreshScrambleTools(); return; }
  if (cur) pushScrambleHistory(cur, false);
  $('scramble').value = target;
  lastScrambleValue = target;
  syncScramblePreview();
  $('scramble').focus();
};
$('clearScramble').onclick=()=>{
  const cur = normalizedScramble();
  if (cur) pushScrambleHistory(cur);
  $('scramble').value = '';
  syncScramblePreview();
  $('scramble').focus();
};
$('copyScramble').onclick=()=>copyText($('copyScramble'),normalizedScramble(),true);
$('clearTask').onclick=()=>{
  pushSolutionUndo();
  retainedResults.clear(); syncScramblePreview(); $('status').textContent='已清空结果';
};
$('undoSolution').onclick=()=>{
  if (activeSearch || !solutionUndoStack.length) return;
  pausePlayback();
  historyReturnView = null;
  const saved = solutionUndoStack.pop();
  if (!saved) return;
  solutionRedoStack.push(captureSolutionSnapshot());
  if (solutionRedoStack.length > 15) solutionRedoStack.shift();
  restoreSolutionSnapshot(saved);
};
$('redoSolution').onclick=()=>{
  if (activeSearch || !solutionRedoStack.length) return;
  pausePlayback();
  historyReturnView = null;
  const saved = solutionRedoStack.pop();
  if (!saved) return;
  solutionUndoStack.push(captureSolutionSnapshot());
  if (solutionUndoStack.length > 15) solutionUndoStack.shift();
  restoreSolutionSnapshot(saved);
};
function navigateSolution(direction) {
  const group=visibleCandidates(),index=group.findIndex(c=>c.key===activeKey),next=group[index+direction];
  if(next) selectCandidate(next.key);
}
$('prevSolution').onclick=()=>navigateSolution(-1);
$('nextSolution').onclick=()=>navigateSolution(1);
$('blindPractice').onclick=()=>{
  const on=$('steps').classList.toggle('blind-mode');
  $('blindPractice').classList.toggle('on',on);
  $('blindPractice').setAttribute('aria-pressed',String(on));
  if(on) for(const s of $('steps').querySelectorAll('.step')) s.classList.remove('revealed');
};
$('stageFocus').onclick=()=>{
  stageFocusOn=!stageFocusOn;
  $('stageFocus').classList.toggle('on',stageFocusOn);
  $('stageFocus').setAttribute('aria-pressed',String(stageFocusOn));
  showPlaybackMove(playbackMove);
};
$('openCompare').onclick=()=>{
  const wrap=$('compareSolveWrap');
  wrap.open=!wrap.open;
  $('openCompare').classList.toggle('on',wrap.open);
  $('openCompare').setAttribute('aria-pressed',String(wrap.open));
  if(wrap.open){ wrap.scrollIntoView({behavior:'smooth',block:'nearest'}); $('compareInput').focus(); }
};
$('compareSolveWrap').addEventListener('toggle',()=>{
  const open=$('compareSolveWrap').open;
  $('openCompare').classList.toggle('on',open);
  $('openCompare').setAttribute('aria-pressed',String(open));
});
const runCompareAnalysis=()=>{
  const analysis=analyzeUserSolve(normalizedScramble(),$('compareInput').value);
  renderCompareReport($('compareReport'),analysis,lastResult,branchInput=>{
    if(!['f2l','full'].includes($('target').value) || (branchInput.pairs >= 4 && $('target').value === 'f2l')){
      $('target').value='full'; $('target').dispatchEvent(new Event('change'));
    }
    run(false,branchInput);
  },document.documentElement.lang||'zh');
};
$('analyzeCompare').onclick=runCompareAnalysis;
$('clearCompare').onclick=()=>{$('compareInput').value='';$('compareReport').replaceChildren();};
$('solve').onclick = () => run(false);
$('deep').onclick = () => run(true);
$('random').onclick = () => newScramble();
$('scramble').addEventListener('input', syncScramblePreview);
$('scramble').addEventListener('change', () => {
  const cur = normalizedScramble();
  if (lastScrambleValue && lastScrambleValue !== cur) pushScrambleHistory(lastScrambleValue);
  if (cur) lastScrambleValue = cur;
  refreshScrambleTools();
});
$('effort').oninput = () => { $('effortLabel').textContent = $('effort').value; };
document.addEventListener('keydown', e => {
  if (e.target.closest('input, textarea, select, [contenteditable]')) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('solve').click(); }
    return;
  }
  if (!lastResult) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); $('prevMove').click(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); $('nextMove').click(); }
  else if (e.key === ' ') {
    e.preventDefault();
    const playing = twistyView === '2d' ? playback2dTimer !== null : twistyPlaying;
    (playing ? $('pauseMoves') : $('playMoves')).click();
  }
});
$('stepRange').oninput = replay;
const objectiveHome=$('objective').closest('.field').parentElement;
const objectiveField=$('objective').closest('.field');
let mergedCrossLimit=false;
let fullPreDepth=12,fullTotalHtm=0;
function refreshTargetControls() {
  const target=$('target').value,partial=Object.hasOwn(PRE_TARGETS,target),plain=partial;
  // Every Cross target, including a free pair, uses one total HTM cap.
  // Root enumeration may reach that cap; the insertion shares the same cap.
  if(plain&&!mergedCrossLimit) {
    const total=+$('maxhtm').value;
    fullPreDepth=readPreMaxDepth();fullTotalHtm=total;
    if(total>0) $('preMaxDepth').value=String(total);
    $('maxhtm').value='0';
  } else if(!partial&&mergedCrossLimit) {
    $('preMaxDepth').value=String(fullPreDepth);$('maxhtm').value=String(fullTotalHtm);
  }
  mergedCrossLimit=plain;
  $('preSolveField').hidden=partial; $('xc').disabled=partial;
  $('mode').closest('.field').hidden=target!=='full';
  $('maxrot').closest('.field').hidden=partial;
  $('maxhtm').closest('.field').hidden=plain;
  $('preSolveCheck').hidden=partial;
  $('preFacesWrap').hidden=partial;
  $('deep').hidden=false;
  $('cfopExtensions').hidden=target!=='full'||$('mode').value==='zb';
  $('preMaxDepth').previousElementSibling.textContent=plain?'总 HTM 上限':'预解段 HTM 上限';
  $('preMaxDepth').min=partial?'0':'1';$('preMaxDepth').max=partial?'120':'18';
  $('preMaxDepth').previousElementSibling.title=plain?'目标完成时的总 HTM 上限，包含标态插入；0 表示不限总步数，仍受搜索范围与预算限制':'从打乱到预解结束的 HTM 上限，不含后续 F2L 和末层';
  $('limitOptions').classList.toggle('cross-limits',partial);
  $('limitOptions').style.gridTemplateColumns=plain?'repeat(2,minmax(0,1fr))':'';
  if(partial) $('limitOptions').prepend(objectiveField); else objectiveHome.append(objectiveField);
  $('preSolveOptions').hidden=partial;
}
$('target').onchange=refreshTargetControls;
$('target').onchange();
document.querySelector('main > .card').addEventListener('change', () => {syncColorSelection();syncFaceSelection();refreshHistory();});
$('mode').onchange = () => { $('cfopExtensions').hidden = $('target').value!=='full' || $('mode').value === 'zb'; };
export function searchSnapshot() { return { engine: SEARCH_ENGINE, running: !!activeSearch, paused: !!activeSearch?.paused, diagnostics: activeSearch?.diagnostics || [], cpuGuard: activeSearch?.cpuGuard || null, results: candidates.map(c => c.result), viewColor:resultColor,visibleResults:visibleCandidates().map(c=>c.result),selected:lastResult }; }
function refreshStatusTone() {
  const text = sourceText($('status'));
  $('status').dataset.state = /出错|失败|没找到|请输入|请选择/.test(text) ? 'error'
    : /暂停|已停止|达到.*上限/.test(text) ? 'paused'
    : /搜索中|初始化|建立.*首批/.test(text) ? 'searching'
    : text === '就绪' ? 'ready' : lastResult ? 'finished' : 'ready';
}
function decorateColorText(container) {
  const walker=document.createTreeWalker(container,NodeFilter.SHOW_TEXT), nodes=[];
  while(walker.nextNode()) if(!walker.currentNode.parentElement.closest('.color-badge')) nodes.push(walker.currentNode);
  for(const node of nodes) {
    const matches=[...node.textContent.matchAll(/[白黄红橙绿蓝]底/g)]; if(!matches.length) continue;
    const fragment=document.createDocumentFragment(); let offset=0;
    for(const m of matches) {
      fragment.appendChild(document.createTextNode(node.textContent.slice(offset,m.index)));
      const color=Object.keys(COLOR_CN).find(c=>COLOR_CN[c]===m[0][0]); fragment.appendChild(colorBadge(color)); offset=m.index+2;
    }
    fragment.appendChild(document.createTextNode(node.textContent.slice(offset))); node.replaceWith(fragment);
  }
}
for(const id of ['status','preDiagnostics']) new MutationObserver(()=>{
  if(id==='status') refreshStatusTone(); decorateColorText($(id));
}).observe($(id),{childList:true,characterData:true,subtree:true});
updatePlaybackButtons();
installLanguageMenu();
boot();
