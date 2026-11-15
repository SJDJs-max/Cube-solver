// MCC (Movecount Coefficient) via trangium's algSpeed.js (MIT, (c) 2021 trangium).
// Source: D:\Cube\batchsolver\rawcode\algSpeed.js
// The function is deterministic and self-contained, so we just load it in a VM.
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = new URL('../web/vendor/algSpeed.js', import.meta.url);

let fn = null;
function load() {
  const src = fs.readFileSync(SRC, 'utf8');
  const ctx = vm.createContext({ Math, console });
  vm.runInContext(src + '\n;globalThis.__algSpeed = algSpeed;', ctx, { filename: 'algSpeed.js' });
  fn = ctx.__algSpeed;
  return fn;
}

export function algSpeed(alg, opts = {}) {
  if (!fn) load();
  const o = {
    ignoreErrors: false,
    ignoreAUF: false,
    wrist: 0.8, push: 1.3, ring: 1.4, destabilize: 0.5, regrip: 1,
    half: 1.65, se: 1.25, overwork: 2.25, moveblock: 0.8, rotation: 3.5,
    ...opts,
  };
  return fn(alg, o.ignoreErrors, o.ignoreAUF, o.wrist, o.push, o.ring,
    o.destabilize, o.regrip, o.half, o.se, o.overwork, o.moveblock, o.rotation);
}

// Normalise an alg string from alg sheets:
//  - drop "(U)"-style annotations
//  - X3 -> X', X3' -> X   (the ZBLL explorer uses 3 / 3' modifiers)
//  - 2' / '2 -> 2
export function normalizeAlg(s) {
  const cleaned = String(s).replace(/[()\[\]{}]/g, ' ');
  const out = [];
  for (const tok of cleaned.trim().split(/\s+/)) {
    if (!tok) continue;
    const m = /^([URFDLBMESxyzrufdlb])(3'|3|2'|'2|2|')?$/.exec(tok);
    if (!m) { out.push(tok); continue; }
    let suf = m[2] || '';
    if (suf === '3') suf = "'";
    else if (suf === "3'") suf = '';
    else if (suf === "2'" || suf === "'2") suf = '2';
    out.push(m[1] + suf);
  }
  return out.join(' ');
}

export function htm(alg) {
  const t = normalizeAlg(alg).split(' ').filter(Boolean);
  return t.length;
}
