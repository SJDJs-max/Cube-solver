import fs from "node:fs";
let s = fs.readFileSync("tools/build-f2l-json2.mjs","utf8");
// a cell that is just "/" means: the target pair is already solved
s = s.replace(`    const slot = SLOT_ORDER[(row - 1) % 4];`,
`    const slot = SLOT_ORDER[(row - 1) % 4];
    if (/^[\\/／—-]+$/.test(String(cell.text || '').trim())) {
      const s0 = SLOTS[slot];
      all.push({
        id: all.length, page: pg.title || pg.page || '', pageNo: pg.page, row, col, slot,
        targetPair: { corner: CORNER_NAME[s0.c], edge: EDGE_NAME[s0.e] },
        preAuf: '', alg: '', full: '', htm: 0, affectedSlots: [], emptySlots: [],
        isEmptySlotAlg: false, containsPair: true, blue: !!cell.blue, pairAlreadySolved: true,
      });
      continue;
    }`);
fs.writeFileSync("tools/build-f2l-json2.mjs", s);
console.log("patched: '/' cell = pair already solved");
