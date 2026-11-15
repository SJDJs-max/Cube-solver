// Scrape ZB reconstructions from reco.nz (public pages, polite rate limit).
// Usage: node tools/scrape-reconz.mjs <maxPages> <maxRecords> [outFile]
import fs from 'node:fs';

const BASE = 'https://reco.nz';
const UA = 'zb-solver-research/0.1 (personal study; local use)';
const DELAY = 450;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html' } });
      if (res.status === 200) return await res.text();
      if (res.status === 404) return null;
      if (res.status === 429 || res.status >= 500) { await sleep(1500 * (i + 1)); continue; }
      return null;
    } catch { await sleep(1200 * (i + 1)); }
  }
  return null;
}

// index rows: <tr class='solve-row' data-id='14240'><td>14240</td><td>3x3</td><td>2.51</td>...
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

function parseSolve(html, id) {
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
      if (!MOVE.test(moves) || /[0-9]/.test(moves.replace(/2/g, ''))) { if (steps.length) break; else continue; }
      steps.push({ moves, label: rest.join('//').trim() });
    }
  }
  const grab = (name) => {
    const m = text.match(new RegExp('\\|\\s*' + name + '\\s*\\|([^\\n]*)', 'i'));
    return m ? m[1].trim().replace(/\s+/g, ' ') : null;
  };
  return { id, scramble, steps, stm: grab('STM'), etm: grab('ETM') };
}

const maxPages = Number(process.argv[2] || 1);
const maxRecords = Number(process.argv[3] || 0);
const outFile = process.argv[4] || 'data/reconz/sample.json';

const rows = [];
for (let p = 1; p <= maxPages; p++) {
  const url = `${BASE}/?sort=id_desc&ZB=on${p > 1 ? '&page=' + p : ''}`;
  const html = await get(url);
  if (!html) { console.log('index page', p, 'failed'); break; }
  const pageRows = parseIndex(html);
  console.log('page', p, '->', pageRows.length, 'rows');
  rows.push(...pageRows);
  await sleep(DELAY);
  if (!pageRows.length) break;
}
const seen = new Set();
const unique = rows.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
console.log('total rows', unique.length);

const limit = maxRecords > 0 ? Math.min(maxRecords, unique.length) : unique.length;
const out = [];
for (let i = 0; i < limit; i++) {
  const r = unique[i];
  const html = await get(`${BASE}/solve/${r.id}`);
  if (!html) { console.log('  solve', r.id, 'failed'); continue; }
  const rec = { ...r, ...parseSolve(html, r.id) };
  out.push(rec);
  if (i % 20 === 0) console.log(`  [${i + 1}/${limit}] id ${r.id} steps ${rec.steps.length} stm ${rec.stm}`);
  await sleep(DELAY);
}

fs.mkdirSync('data/reconz', { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
console.log(`wrote ${outFile}: ${out.length} records, with scramble ${out.filter((r) => r.scramble).length}`);
