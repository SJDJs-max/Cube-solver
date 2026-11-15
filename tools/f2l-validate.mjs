import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import { normalizeAlg } from './mcc.mjs';

const pages = JSON.parse(fs.readFileSync('data/f2l-rows.json', 'utf8'));
const SL = [['FR', C.CORNER.DFR, C.EDGE.FR], ['FL', C.CORNER.DLF, C.EDGE.FL], ['BL', C.CORNER.DBL, C.EDGE.BL], ['BR', C.CORNER.DRB, C.EDGE.BR]];
const ORDER = ['FR', 'FL', 'BL', 'BR'];
const sp = (st, c, e) => st.cpos[c] === c && st.crot[c] === 0 && st.epos[e] === e && st.erot[e] === 0;

function algsOf(cell) {
  return cell.text.split(/\s*\/\s*|\n+/).map((x) => x.trim()).filter(Boolean)
    .map((piece) => {
      let alg = piece.replace(/\([^)]*\)/g, ' ').trim();
      const m = /^\[(U2|U'|U)\]\s*/.exec(alg);
      if (m) alg = m[1] + ' ' + alg.slice(m[0].length);
      return normalizeAlg(alg);
    }).filter(Boolean);
}

let total = 0, blue = 0, nb = 0, nbAgree = 0, nbOther = 0, blueMulti = 0, parseErr = 0;
const examples = [];
for (const p of pages.slice(0, 6)) {
  for (const cell of p.cells) {
    const predicted = ORDER[(cell.row - 1) % 4];
    for (const alg of algsOf(cell)) {
      total++;
      if (cell.blue) blue++; else nb++;
      let st;
      try { st = C.applyAlg(C.solvedState(), C.invertAlg(alg)); } catch { parseErr++; continue; }
      const uns = SL.filter(([n, c, e]) => !sp(st, c, e)).map((s) => s[0]);
      if (cell.blue) { if (uns.length > 1) blueMulti++; continue; }
      if (uns.length === 1 && uns[0] === predicted) nbAgree++;
      else { nbOther++; if (examples.length < 5) examples.push([p.page, cell.row, predicted, uns.join('+'), alg]); }
    }
  }
}
console.log(`pages 1-6: algs ${total} (blue ${blue}, non-blue ${nb}, parseErr ${parseErr})`);
console.log(`non-blue: single-slot & row-order match ${nbAgree}, otherwise ${nbOther}`);
console.log(`blue: disturbs >1 slot ${blueMulti} / ${blue}`);
console.log('mismatch examples:', JSON.stringify(examples));
