import './vendor/algSpeed.js';
import * as C from '../src/cube.mjs';
import { searchPreSolveCombo, SLOTS } from '../src/presearch-ida.mjs';
import { enumerateWidePreSolve } from '../src/presearch.mjs';
import { inspectPreSolve } from '../src/presearch.mjs';
import { validateResult } from '../src/search-task.mjs';

const COLOR_ROT = { U: 'x2', D: '', F: "x'", B: 'x', R: 'z', L: "z'" };
const ALL_TOKENS = [...C.MOVES.keys()].filter(t => !'xyz'.includes(t[0]));
const COMBO_1 = [[0], [1], [2], [3]];
const COMBO_2 = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];

function convert(token, frame) {
  if (!frame) return token;
  const key = C.stateKey(C.reframe(C.applyAlg(C.solvedState(), token), frame));
  const converted = [...C.MOVES.keys()].find(t => C.stateKey(C.applyAlg(C.solvedState(), t)) === key);
  if (!converted) throw new Error(`无法转换转动 ${token}`);
  return converted;
}

function entryStage(k) { return `${'X'.repeat(k)}Cross`; }
const rank = (a, b, objective) => objective === 'mcc'
  ? (a.mcc - b.mcc) || (a.htm - b.htm) || String(a.inspection).localeCompare(String(b.inspection))
  : (a.htm - b.htm) || (a.mcc - b.mcc) || String(a.inspection).localeCompare(String(b.inspection));

self.onmessage = ({ data }) => {
  try {
    const rotation = COLOR_ROT[data.color], inverse = C.invertAlg(rotation);
    const root = C.reframe(C.applyAlg(C.solvedState(), data.scramble), rotation);
    const tokenMap = new Map();
    for (const t of ALL_TOKENS) tokenMap.set(t, convert(t, inverse));
    const faceConv = new Map();
    for (const f of ['U', 'R', 'F', 'D', 'L', 'B', 'r', 'l', 'u', 'd', 'f', 'b', 'M', 'E', 'S']) faceConv.set(f, convert(f, rotation)[0]);
    const allowedLetters = data.faces === null || data.faces === undefined
      ? null : new Set(data.faces);
    const moves = allowedLetters ? ALL_TOKENS.filter(t => allowedLetters.has(t[0])) : ALL_TOKENS;
    const k = data.k, limit = Math.max(1, Math.min(50, data.resultCount || 10));
    const objective = data.objective === 'mcc' ? 'mcc' : 'htm';
    const maxDepth = data.maxDepth > 0 ? data.maxDepth : 12;
    const maxRot = data.maxRot ?? 4;
    const maxHtm = data.maxHtm ?? 0;
    const totalBudget = Math.max(1000, data.budgetMs ?? 15000);
    const started = performance.now();
    const deadline = started + totalBudget;
    const top = [], byAlg = new Map(), mccCache = new Map();
    let lastDiag = null, lastSent = 0;
    let allProvedOptimal = true, allComplete = true;
    const comboDiags = [];

    const score = r => objective === 'mcc' ? r.mcc : r.htm;
    const post = force => {
      const now = performance.now();
      if (!force && now - lastSent < 200) return;
      self.postMessage({ progress: true, results: top, diagnostics: lastDiag });
      lastSent = now;
    };
    const removeFromTop = entry => {
      const i = top.indexOf(entry);
      if (i >= 0) top.splice(i, 1);
    };
    const insertTop = entry => {
      if (top.length >= limit && rank(entry, top[top.length - 1], objective) >= 0) return;
      let lo = 0, hi = top.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (rank(entry, top[mid], objective) < 0) hi = mid; else lo = mid + 1; }
      top.splice(lo, 0, entry);
      if (top.length > limit) top.length = limit;
    };
    const insert = (entry, physical) => {
      const prev = byAlg.get(physical);
      if (prev) {
        if (prev.htm <= entry.htm && prev.mcc <= entry.mcc) return;
        removeFromTop(prev);
      }
      byAlg.set(physical, entry);
      insertTop(entry);
    };

    const onCandidate = candidate => {
      // The search (and the full-solve pipeline) work in the color frame. The
      // user orients the cube with the inspection rotation first, then executes
      // these tokens; no physical token conversion is applied here.
      const alg = candidate.moves.join(' ');
      const htm = candidate.htm;
      if (maxHtm > 0 && htm > maxHtm) return;
      let mcc = mccCache.get(alg);
      if (mcc === undefined) {
        mcc = alg ? +globalThis.algSpeed(alg).toFixed(2) : 0;
        mccCache.set(alg, mcc);
      }
      const ending = candidate.ending || '';
      const steps = alg ? [{ stage: entryStage(k), alg }] : [];
      if (ending) steps.push({ stage: '转体', alg: ending });
      const inspectionRot = rotation ? rotation.split(/\s+/).filter(Boolean).length : 0;
      const endingRot = ending ? ending.split(/\s+/).filter(Boolean).length : 0;
      const entry = {
        color: data.color, inspection: rotation, htm, mcc,
        rot: endingRot,
        mode: 'zb', steps,
        pairs: (candidate.mask & 15), targetKey: candidate.targetKey,
        provedOptimal: !!candidate.provedOptimal, mccProved: false,
      };
      if (objective === 'htm' && top.length >= limit && htm > top[top.length - 1].htm) return;
      insert(entry, alg);
      post(false);
    };

    const onProgress = d => { lastDiag = d; post(false); };

    const runCombo = (slots, index, count) => {
      const remaining = deadline - performance.now();
      if (remaining <= 50) { allComplete = false; allProvedOptimal = false; return; }
      const comboBudget = Math.max(100, Math.min(remaining, remaining / Math.max(1, count - index)));
      const cap = objective === 'mcc' ? 30000 : Math.max(200, limit * 30);
      const res = searchPreSolveCombo(root, {
        k, slots, moves, maxDepth, maxHtm, objective,
        // The pre-solve must end with the target color on D; a final x/y/z
        // after the cross is not allowed. The start inspection (x2 etc.) is
        // applied outside the engine and is not counted here.
        maxRot: 0,
        mode: objective, maxResults: cap, maxCandidates: cap,
        nodeLimit: 30_000_000, deadlineMs: comboBudget,
        collect: false, stopAtFirstDepth: objective !== 'mcc', onCandidate, onProgress,
      });
      comboDiags.push({ slots, ...res.diagnostics });
      allProvedOptimal = allProvedOptimal && res.diagnostics.provedOptimal;
      allComplete = allComplete && res.diagnostics.complete;
      lastDiag = {
        kind: 'ida', k, objective, nodes: comboDiags.reduce((n, d) => n + d.nodes, 0),
        solutions: comboDiags.reduce((n, d) => n + d.solutions, 0),
        provedDepth: Math.max(...comboDiags.map(d => d.provedDepth)),
        provedOptimal: allProvedOptimal, complete: allComplete,
        stopped: res.diagnostics.stopped, ms: Math.round(performance.now() - started),
        combos: comboDiags,
      };
      post(false);
    };

    if (k <= 2) {
      const combos = k === 0 ? [[]] : k === 1 ? COMBO_1 : COMBO_2;
      for (let i = 0; i < combos.length; i++) {
        if (performance.now() >= deadline) { allComplete = false; break; }
        runCombo(combos[i], i, combos.length);
      }
    } else {
      // XXXCross / XXXXCross: keep the bounded legacy path until the exact
      // engine grows a 6+ piece table.
      const legacy = enumerateWidePreSolve(root, {
        exhaustive: false, k, faces: allowedLetters, maxDepth,
        maxRot, nodeLimit: 2_000_000, maxResults: Math.max(limit, 12), collect: true,
      });
      allProvedOptimal = false; allComplete = false;
      for (const r of legacy.roots) {
        const physical = r.alg.split(/\s+/).filter(t => !'xyz'.includes(t[0])).map(t => tokenMap.get(t) || t).join(' ');
        if (!physical) continue;
        const mcc = +globalThis.algSpeed(physical).toFixed(2);
        insert({ color: data.color, inspection: '', htm: r.htm, mcc, rot: 0, mode: 'zb', steps: [{ stage: entryStage(k), alg: physical }], pairs: r.mask || 0, targetKey: `legacy|${physical}`, provedOptimal: false, mccProved: false }, physical);
      }
      comboDiags.push({ legacy: true, ...legacy.diagnostics });
    }

    // Final semantic validation of the displayed top candidates. Sort all
    // distinct displayed algorithms so dropping an invalid entry can be
    // backfilled by the next best candidate. Always reserve one slot for the
    // HTM-optimal candidate so MCC mode does not hide it.
    const validate = entry => {
      if (!validateResult(data.scramble, entry, { target: 'cross', xcross: k, faces: allowedLetters, maxRot, maxHtm, preMaxDepth: maxDepth })) return false;
      if (!entry.steps.length) return true;
      try {
        const check = inspectPreSolve(data.scramble, entry.inspection, entry.steps[0].alg, data.color);
        return check.cross && check.pairs.length >= k;
      } catch { return false; }
    };
    const finalCandidates = [...byAlg.values()].sort((a, b) => rank(a, b, objective));
    const valid = [];
    for (const entry of finalCandidates) {
      if (!validate(entry)) continue;
      valid.push(entry);
      if (valid.length >= limit) break;
    }
    const htmMin = finalCandidates.length ? Math.min(...finalCandidates.map(e => e.htm)) : -1;
    let htmBest = null;
    for (const entry of finalCandidates) if (entry.htm === htmMin && validate(entry)) { htmBest = entry; break; }
    if (htmBest && !valid.includes(htmBest)) {
      if (valid.length < limit) valid.push(htmBest);
      else valid[valid.length - 1] = htmBest;
      valid.sort((a, b) => rank(a, b, objective));
    }
    if (globalThis.__ZBDEBUG) console.log('top/valid/byAlg', top.length, valid.length, byAlg.size, 'htmMin', htmMin);
    top.length = 0; top.push(...valid.slice(0, limit));
    const htmBestProved = !!htmBest?.provedOptimal;
    for (const entry of top) {
      entry.provedOptimal = false;
      entry.mccProved = objective === 'mcc' && allComplete;
    }
    if (htmBest && top.includes(htmBest)) htmBest.provedOptimal = htmBestProved;
    lastDiag = {
      kind: 'ida', k, objective, nodes: comboDiags.reduce((n, d) => n + d.nodes, 0),
      solutions: comboDiags.reduce((n, d) => n + (d.solutions || 0), 0),
      provedDepth: comboDiags.length ? Math.max(...comboDiags.map(d => d.provedDepth ?? -1)) : -1,
      provedOptimal: !!htmBest?.provedOptimal || allProvedOptimal,
      complete: allComplete,
      stopped: allComplete ? 'depth' : (performance.now() >= deadline ? 'time' : 'nodes'),
      ms: Math.round(performance.now() - started), combos: comboDiags,
    };
    post(true);
    self.postMessage({ results: top, diagnostics: lastDiag, restrictedOrientations: false });
  } catch (error) { self.postMessage({ error: error.message || String(error) }); }
};
