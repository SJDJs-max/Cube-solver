import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/cube.mjs';
import * as S from '../src/solver.mjs';

const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
const tables = S.prepareTables(raw);
let matched = false;
for (const entry of raw.f2l.filter(x => x.emptySlots?.length)) {
  const st = C.applyAlg(C.solvedState(), C.invertAlg(entry.alg));
  const candidates = S.lookupMacros(st, entry.slot, tables, { maxRot: 99, faces: null });
  const result = candidates.find(x => x.emptySlot && x.alg === entry.alg);
  if (!result) continue;
  const after = C.applyAlg(C.cloneState(st), result.alg), slot = S.SLOTS[entry.slot];
  assert.equal(after.cpos[slot.c], slot.c);
  assert.equal(after.epos[slot.e], slot.e);
  matched = true;
  console.log(`Empty-slot macro matched: ${entry.alg}`);
  break;
}
assert(matched, 'no eligible empty-slot formula was matched');
