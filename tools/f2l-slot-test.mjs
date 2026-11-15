import fs from "node:fs";
import * as C from "../src/cube.mjs";
import { normalizeAlg } from "./mcc.mjs";
const a = JSON.parse(fs.readFileSync("data/f2l-algs.json","utf8"));
const byGroup = new Map();
for (const x of a) { if (!byGroup.has(x.group)) byGroup.set(x.group, []); byGroup.get(x.group).push(x); }
const SLOTS = [["FR",C.CORNER.DFR,C.EDGE.FR],["FL",C.CORNER.DLF,C.EDGE.FL],["BL",C.CORNER.DBL,C.EDGE.BL],["BR",C.CORNER.DRB,C.EDGE.BR]];
const sp = (st,c,e) => st.cpos[c]===c && st.crot[c]===0 && st.epos[e]===e && st.erot[e]===0;
let pages = 0;
for (const [g, list] of [...byGroup.entries()].slice(0, 8)) {
  const tally = new Map();
  for (const x of list) {
    const st = C.applyAlg(C.solvedState(), C.invertAlg(x.alg));
    const uns = SLOTS.filter(([n,c,e]) => !sp(st,c,e)).map(s=>s[0]).join("+") || "ALL";
    tally.set(uns, (tally.get(uns)||0)+1);
  }
  console.log(String(++pages).padStart(2), (g||"?").slice(0,32).padEnd(32), JSON.stringify([...tally.entries()]));
}
