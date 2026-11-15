import fs from "node:fs";
let s = fs.readFileSync("tools/build-f2l-json2.mjs","utf8");
// the four slash cells come through as empty text -> mark them as "pair already solved"
s = s.replace(`    for (const line of rawLines) {`,
`    if (!String(cell.text || '').trim()) {
      const s1 = SLOTS[slot];
      all.push({
        id: all.length, page: pg.title || pg.page || '', pageNo: pg.page, row, col, slot,
        targetPair: { corner: CORNER_NAME[s1.c], edge: EDGE_NAME[s1.e] },
        preAuf: '', alg: '', full: '', htm: 0, affectedSlots: [], emptySlots: [],
        isEmptySlotAlg: false, containsPair: true, blue: !!cell.blue, pairAlreadySolved: true,
      });
      continue;
    }
    for (const line of rawLines) {`);
fs.writeFileSync("tools/build-f2l-json2.mjs", s);
console.log("patched: empty cell = pair already solved");
