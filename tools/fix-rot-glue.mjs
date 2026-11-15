// Handle (a) y-prefixed formulas, (b) glued formulas (two algs merged in one cell).
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { algSpeed, normalizeAlg } from './mcc.mjs';

const TOP_N = [0, 1, 0];
const topUp = (st, p) => { const m = C.ROT24[st.erot[p]]; return m[1][0] * TOP_N[0] + m[1][1] * TOP_N[1] + m[1][2] * TOP_N[2] === 1; };
const SLOT = { FR: { c: C.CORNER.DFR, e: C.EDGE.FR }, FL: { c: C.CORNER.DLF, e: C.EDGE.FL } };
const isRot = (t) => 'xyz'.includes(t[0]);
const htm1 = (toks) => toks.reduce((a, t) => a + (t && !isRot(t) ? 1 : 0), 0);
function keyOf(st, slot) {
  const s = SLOT[slot];
  let k = `${st.cpos[s.c]}:${st.crot[s.c]}|${st.epos[s.e]}:${st.erot[s.e]}`;
  const parts = [];
  for (let i = 0; i < 4; i++) parts.push(`${st.epos[i]}:${topUp(st, i) ? 1 : 0}`);
  parts.sort();
  return k + '|' + parts.join(',');
}
const TOKEN = /^[URFDLBMESxyzurfdlbw](2'|'2|2|')?$/;
const NOTE = /We can use|recently added|EO\s*=|Copied from|★|images|If you want|Puer|Twan|recommend|learning|color|This sheet/i;

function validAlg(tokens) {
  // an alg is "valid" if applying it to its own pre-state gives F2L done + EO done
  const alg = tokens.join(' ');
  try {
    const pre = C.applyAlg(C.solvedState(), C.invertAlg(alg));
    const after = C.applyAlg(C.cloneState(pre), alg);
    for (let i = 4; i < 8; i++) if (after.cpos[i] !== i || after.crot[i] !== 0) return false;
    for (let i = 4; i < 12; i++) if (after.epos[i] !== i || after.erot[i] !== 0) return false;
    for (let i = 0; i < 4; i++) if (C.edgeOri(after, i) !== 0) return false;
    return true;
  } catch { return false; }
}
function parseText(text) {
  if (NOTE.test(text)) return [];
  let t = String(text).replace(/=[^\s]+/g, ' ').replace(/\s+/g, ' ').trim();
  let auf = '', pre = '';
  let m = /^\[\s*(U2|U'|U)\s*\]\s*/.exec(t) || /^[(（]\s*(U2|U'|U)\s*[)）]\s*/.exec(t);
  if (m) { auf = m[1]; t = t.slice(m[0].length); }
  const pm = /^(y2|y'|y)\s+/.exec(t);
  if (pm) { pre = pm[1]; t = t.slice(pm[0].length); }
  t = t.replace(/[(（][^)）]*[)）]/g, ' ').replace(/\s+/g, ' ').trim();
  const core = normalizeAlg(t);
  if (!core) return [];
  let toks = core.split(' ');
  if (toks.length < 2 || !toks.every((x) => TOKEN.test(x))) return [];
  const out = [{ auf, pre, core, tokens: toks }];
  // glued: try to split into two valid algs
  if (!validAlg(toks)) {
    for (let i = 2; i <= toks.length - 2; i++) {
      const a = toks.slice(0, i), b = toks.slice(i);
      if (validAlg(a) && validAlg(b)) {
        out.length = 0;
        out.push({ auf, pre, core: a.join(' '), tokens: a }, { auf, pre, core: b.join(' '), tokens: b });
        break;
      }
    }
  }
  return out;
}

const FILES = { FR: 'data/ZBLS_for_FR_Masahiro_docx.txt', FL: 'data/ZBLS_for_FL_Masahiro_docx.txt' };
for (const slot of ['FR', 'FL']) {
  const path = `data/zbls-${slot.toLowerCase()}-merged.json`;
  const d = JSON.parse(fs.readFileSync(path, 'utf8'));
  const index = new Map(d.data.map((c) => [c.key, c]));
  const have = new Set(d.data.flatMap((c) => c.algs.map((a) => a.alg)));
  let total = 0, matched = 0, unmatched = 0, glued = 0;
  const missed = [];
  for (const line of fs.readFileSync(FILES[slot], 'utf8').split(/\r?\n/)) {
    if (line.startsWith('=== TABLE') || !line.trim()) continue;
    const uniq = [];
    for (const c of line.split(' | ').map((x) => x.trim())) if (c && !uniq.includes(c)) uniq.push(c);
    for (const cell of uniq) for (const piece of cell.split(/\s*\/\s*|\n+/)) {
      for (const rec of parseText(piece)) {
        total++;
        const full = (rec.pre ? rec.pre + ' ' : '') + (rec.auf ? rec.auf + ' ' : '') + rec.core;
        let hit = null, need = 0;
        for (const dd of [0, 1, 2, 3]) {
          const p = C.cloneState(C.applyAlg(C.solvedState(), C.invertAlg(full)));
          for (let j = 0; j < dd; j++) C.applyMove(p, C.MOVES.get('U'));
          const k = keyOf(p, slot);
          if (index.has(k)) { hit = index.get(k); need = dd; break; }
        }
        if (hit) {
          if (!have.has(rec.core)) {
            const v = algSpeed(normalizeAlg(full));
            hit.algs.push({ auf: rec.auf, pre: rec.pre, alg: rec.core, htm: htm1(rec.tokens), mcc: Number.isFinite(v) ? +v.toFixed(2) : null, rot: rec.tokens.filter(isRot).length, source: 'masahiro', needAuf: need });
            have.add(rec.core);
          }
          matched++;
        } else { unmatched++; if (missed.length < 6) missed.push(full); }
      }
    }
  }
  for (const c of d.data) c.algs.sort((a, b) => a.rot - b.rot || (a.mcc ?? 99) - (b.mcc ?? 99) || a.htm - b.htm);
  fs.writeFileSync(path, JSON.stringify(d, null, 1));
  console.log(`[${slot}] parsed ${total} | matched ${matched} | unmatched ${unmatched}`);
  if (missed.length) console.log(`   still: ${missed.join(' ; ')}`);
}
