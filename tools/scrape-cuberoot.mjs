// Scrape CubeRoot reconstructions (JSON API) - all ZB-family methods.
import fs from 'node:fs';

const API = 'https://api.cuberoot.me';
const UA = 'zb-solver-research/0.1 (personal study; local use)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' } });
      if (r.status === 200) return await r.json();
      if (r.status === 404) return null;
      await sleep(800 * (i + 1));
    } catch { await sleep(1000 * (i + 1)); }
  }
  return null;
}

const list = await getJson(`${API}/v1/recon/list`);
if (!Array.isArray(list)) { console.log('list failed'); process.exit(1); }
console.log('list records', list.length);

const isZB = (m) => /zb/i.test(m || '');
const targets = list.filter((r) => isZB(r.method) && r.visibility !== 'hidden');
console.log('ZB-family records', targets.length);

fs.mkdirSync('data/cuberoot', { recursive: true });
const out = fs.createWriteStream('data/cuberoot/zb.jsonl');
let ok = 0, fail = 0;
for (let i = 0; i < targets.length; i++) {
  const rec = targets[i];
  const detail = await getJson(`${API}/v1/recon/${rec.id}`);
  if (!detail) { fail++; continue; }
  out.write(JSON.stringify({ ...rec, ...detail }) + '\n');
  ok++;
  if (i % 25 === 0) console.log(`  [${i + 1}/${targets.length}] id ${rec.id} ${rec.person} ${rec.method}`);
  await sleep(250);
}
out.end();
console.log(`wrote data/cuberoot/zb.jsonl: ok ${ok}, fail ${fail}`);
