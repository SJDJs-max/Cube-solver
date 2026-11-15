// Full ZB scrape from reco.nz: iterate pages until empty, then fetch each solve page.
// Writes JSONL incrementally so a partial run is still usable.
// Usage: node tools/scrape-reconz-full.mjs [startPage] [endPage]
import fs from 'node:fs';

const BASE = 'https://reco.nz';
const UA = 'zb-solver-research/0.1 (personal study; local use)';
const DELAY = 600;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, tries = 5) {
  for (let i = 0; i < tries; i++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 20000);
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html' }, signal: ctrl.signal });
      clearTimeout(t);
      if (res.status === 200) return await res.text();
      if (res.status === 404) return null;
      await sleep(1200 * (i + 1));
    } catch { await sleep(1500 * (i + 1)); }
  }
  return null;
}

function parseIndex(html) {
  const rows = [];
  for (const m of html.matchAll(/<tr class='solve-row' data-id='(\d+)'>([\s\S]*?)<\/tr>/g)) {
    const cells = [...m[2].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) =>
      c[1].replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim());
    rows.push({
      id: Number(m[1]), puzzle: cells[1], result: cells[2], solver: cells[3], method: cells[4],
      date: cells[5], competition: cells[6], tags: cells[7], movecount: cells[8], tps: cells[9],
      reconstructedBy: cells[10],
    });
  }
  return rows;
}

const MOVE = /^[URFDLBMESxyzurfdlbw'2\s]+$/;
function parseSolve(html) {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h\d|tr|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  let scramble = null, si = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.includes('/') && MOVE.test(l) && l.split(' ').length >= 8) { scramble = l; si = i; break; }
  }
  const steps = [];
  if (si >= 0) {
    for (let i = si + 1; i < lines.length; i++) {
      const l = lines[i];
      if (/^(view at|Total|Time|Split|STM|ETM|STPS|ETPS)/i.test(l)) break;
      const [movesRaw, ...rest] = l.split('//');
      const moves = movesRaw.trim();
      if (!moves) continue;
      if (!MOVE.test(moves)) { if (steps.length) break; else continue; }
      steps.push({ moves, label: rest.join('//').trim() });
    }
  }
  return { scramble, steps };
}

const startPage = Number(process.argv[2] || 1);
const endPage = Number(process.argv[3] || 0);
fs.mkdirSync('data/reconz', { recursive: true });
const jsonl = 'data/reconz/zb.jsonl';
const seen = new Set();
if (fs.existsSync(jsonl)) {
  for (const line of fs.readFileSync(jsonl, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { seen.add(JSON.parse(line).id); } catch { /* ignore */ }
  }
}
console.log('already have', seen.size, 'records');

const out = fs.createWriteStream(jsonl, { flags: 'a' });
let page = startPage;
let total = 0;
while (true) {
  if (endPage && page > endPage) break;
  const url = `${BASE}/?sort=id_desc&ZB=on${page > 1 ? '&page=' + page : ''}`;
  const html = await get(url);
  if (!html) { console.log('page', page, 'failed, stop'); break; }
  const rows = parseIndex(html);
  if (!rows.length) { console.log('page', page, 'empty, stop'); break; }
  console.log(`page ${page}: ${rows.length} rows`);
  const todo = rows.filter((r) => !seen.has(r.id));
  for (const r of todo) {
    const h = await get(`${BASE}/solve/${r.id}`);
    if (!h) { console.log('  solve', r.id, 'failed'); continue; }
    const rec = { ...r, ...parseSolve(h) };
    out.write(JSON.stringify(rec) + '\n');
    seen.add(r.id);
    total++;
    await sleep(DELAY);
  }
  page++;
  await sleep(DELAY);
}
out.end();
console.log('done, added', total, 'records ->', jsonl);
