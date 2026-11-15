// Extract plaintext ZBLL algs from the offline zbll-explorer webpack chunk.
// The bundle stores algs as a compact encoding described by its own `encoderData`.
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = 'D:/dsh_workspace/zbll/zbll-explorer-offline/data.js';
const src = fs.readFileSync(SRC, 'utf8');
const ctx = vm.createContext({ self: {}, JSON, console });
vm.runInContext(src, ctx, { filename: 'data.js' });

const chunks = ctx.self.webpackChunkzbll_explorer || [];
let data = null;
for (const ch of chunks) {
  const mods = ch[1] || {};
  for (const id of Object.keys(mods)) {
    const fn = mods[id];
    if (typeof fn !== 'function') continue;
    try {
      const box = {};
      fn(box);
      if (box.exports && box.exports.algsByCase) { data = box.exports; break; }
    } catch { /* not our module */ }
  }
  if (data) break;
}
if (!data) { console.error('no data module found; chunk ids:', chunks.map((c) => c[0])); process.exit(1); }

const { letters, modifiers, offset } = data.encoderData;
function decodeOne(s) {
  const out = [];
  for (const ch of s) {
    const v = ch.charCodeAt(0) - offset;
    if (v < 0 || v >= letters.length * modifiers.length) return null;
    out.push(letters[v % letters.length] + modifiers[Math.floor(v / letters.length)]);
  }
  return out;
}

const cases = Object.keys(data.algsByCase);
console.log('keys:', cases.length, '| sample keys:', cases.slice(0, 12).join(','));
console.log('encoder:', JSON.stringify({ letters, modifiers, offset }));
console.log('top-level fields:', Object.keys(data).join(','));

let ok = 0, bad = 0, total = 0;
const decoded = {};
function decodeTags(ent) {
  const mask = ent[1];
  let index = 2;
  const tags = [];
  for (let i = 0; i < data.tags.length; i++) {
    if (!(mask & (1 << i))) continue;
    const name = data.tags[i], tag = { name };
    if (data.voteTags.includes(name)) tag.votes = ent[index++];
    if (data.rankTags.includes(name)) tag.rank = ent[index++];
    tags.push(tag);
  }
  if (index !== ent.length) throw new Error(`invalid tag metadata: ${index}/${ent.length}`);
  return tags;
}
for (const k of cases) {
  const list = data.algsByCase[k];
  const out = [];
  for (const ent of list) {
    total++;
    const algs = decodeOne(ent[0]);
    if (!algs || algs.some((m) => !m || m[0] === 'undefined')) { bad++; continue; }
    ok++;
    out.push({ alg: algs.join(' '), n: algs.length, tags: decodeTags(ent), meta: ent.slice(1) });
  }
  decoded[k] = out;
}
console.log('encoded algs:', total, '| decoded ok:', ok, '| failed:', bad);

const sample = decoded[cases[0]].slice(0, 3);
console.log('sample case', cases[0], '=>');
for (const s of sample) console.log('   ', s.alg, '| n=', s.n, '| meta=', JSON.stringify(s.meta));

// length distribution sanity check
const lens = [];
for (const k of cases) for (const a of decoded[k]) lens.push(a.n);
lens.sort((a, b) => a - b);
const q = (p) => lens[Math.min(lens.length - 1, Math.floor(p * lens.length))];
console.log('alg length: min', lens[0], 'p25', q(0.25), 'median', q(0.5), 'p75', q(0.75), 'max', lens[lens.length - 1]);

fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/zbll-raw.json', JSON.stringify({ source: SRC, encoder: data.encoderData, cases: decoded }, null, 0));
console.log('wrote data/zbll-raw.json');
