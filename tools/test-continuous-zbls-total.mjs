// Extreme-mode only: non-table ZBLS candidates are scored by the complete
// ZBLS + ZBLL/LL-skip suffix.  Normal sessions must remain untouched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as S from '../src/solver.mjs';
import { createTargetSearch } from '../src/search-session.mjs';
import { createContinuousSearch } from '../src/continuous-search.mjs';
import { searchProfile } from '../src/search-profiles.mjs';
import { validateResult } from '../src/search-task.mjs';

const raw = JSON.parse(fs.readFileSync('web/public/data.json', 'utf8'));
raw.cfop = JSON.parse(fs.readFileSync('web/public/cfop.json', 'utf8'));
const tables = S.prepareTables(raw);
const scramble = "U R2 U' L2 D L2 F2 D' L2 D' F2 L2 R U2 L B' D' F R' B F' U2";
const opts = { ...searchProfile(3), target: 'full', mode: 'zb', objective: 'htm', maxRot: 4, maxHtm: 0,
  preMaxDepth: 12, faces: null, xcross: 0, xcrossMarked: false, resultCount: 20, effort: 3 };

// A normal session must not pay for the extreme-only search.
{
  const session = createTargetSearch(scramble, tables, 'U', opts);
  const snap = session.step(30);
  assert.equal(snap.diagnostics.zbTotal.enabled, false);
  assert.equal(snap.diagnostics.zbTotal.searches, 0);
  session.dispose();
}

// Extreme mode: the total-aware ZBLS search runs and produces accepted,
// validated candidates marked with zbTotal.
{
  const session = createContinuousSearch(scramble, tables, 'U', { ...opts, bootstrap: false });
  let snap;
  for (let i = 0; i < 600; i++) {
    snap = session.step(30);
    if (snap.results.some(r => r.zbTotal)) break;
    if (snap.finished) break;
  }
  assert.equal(snap.diagnostics.zbTotal.enabled, true);
  assert(snap.diagnostics.zbTotal.searches > 0, 'ZBLS total search did not run');
  assert(snap.diagnostics.zbTotal.hits > 0, 'ZBLS total search found no improvement');
  const totalResults = snap.results.filter(r => r.zbTotal);
  assert(totalResults.length, 'no accepted zbTotal candidate');
  for (const result of snap.results) {
    assert(validateResult(scramble, result, { ...opts, humanF2L: true }), 'invalid continuous result');
  }
  assert(totalResults.every(r => r.steps.some(s => s.stage === 'ZBLS')));
  console.log(`Extreme ZBLS total: ${snap.diagnostics.zbTotal.searches} searches, ` +
    `${snap.diagnostics.zbTotal.nodes} nodes, ${snap.diagnostics.zbTotal.hits} hits, ` +
    `${totalResults.length} zbTotal results (best ${snap.results[0]?.htm} HTM)`);
  session.dispose();
}

console.log('Normal session untouched; extreme ZBLS total search runs and validates.');
