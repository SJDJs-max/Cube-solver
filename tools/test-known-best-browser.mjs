// Exercise the actual UI and its production worker, twice across a reload.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { validateResult } from '../src/search-task.mjs';
import { solutionPlanKey } from '../src/solver.mjs';
const cases = JSON.parse(fs.readFileSync('data/solver-regression-cases.json', 'utf8')).cases;
const c = cases.find(c => c.id === (process.argv[2] || 'white-f2l-14'));
assert(c, 'Unknown known-best case');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-23step-browser-'));
const server = spawn(process.execPath, ['web/serve.mjs', process.cwd(), '18797'], { windowsHide: true });
const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=19237', `--user-data-dir=${profile}`, 'http://127.0.0.1:18797/web/'], { windowsHide: true });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const scramble = c.scramble;
let ws;
try {
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    try { target = (await (await fetch('http://127.0.0.1:19237/json')).json()).find(t => t.type === 'page'); } catch {}
    if (!target) await delay(100);
  }
  assert(target); await delay(500);
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let next = 0;
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++next;
    const listener = event => {
      const message = JSON.parse(event.data); if (message.id !== id) return;
      ws.removeEventListener('message', listener);
      message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result);
    };
    ws.addEventListener('message', listener); ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const reply = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (reply.exceptionDetails) throw new Error(JSON.stringify(reply.exceptionDetails));
    return reply.result.value;
  };
  const ready = () => evaluate(`new Promise((r,j)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#status')?.textContent==='就绪'){clearInterval(t);r(true)}else if(++n>300){clearInterval(t);j(Error('boot timeout'))}},100)})`);
  const runs = [];
  for (let run = 0; run < 2; run++) {
    if (run) { await call('Page.reload'); await delay(500); }
    await ready();
    if (c.color === 'U') assert.equal(await evaluate(`document.querySelector('#scramble').value.trim()`), scramble,
      'White regressions must use the actual default scramble');
    const fields = { scramble, target: c.options.target === 'cross' ? 'xxc' : c.options.target,
      xc: c.options.xcrossMarked ? 'marked' : String(c.options.xcross), objective: 0, effort: 3,
      resultCount: c.requireDistinctPlans ? 20 : 5, preMaxDepth: 12, maxrot: 4, maxhtm: 0, mode: c.options.mode };
    await evaluate(`(()=>{const fields=${JSON.stringify(fields)};for(const[id,value]of Object.entries(fields))document.getElementById(id).value=String(value);document.querySelector('#target').dispatchEvent(new Event('change'));for(const i of document.querySelectorAll('#colors input'))i.checked=i.value===${JSON.stringify(c.color)};for(const i of document.querySelectorAll('#faces input'))i.checked=true;document.querySelector('#solve').click();return true})()`);
    await evaluate(`new Promise((r,j)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#solve').textContent==='求解'){clearInterval(t);r(true)}else if(++n>600){clearInterval(t);j(Error('solve timeout'))}},100)})`);
    const snapshot = await evaluate(`import('/web/app.mjs').then(m=>({...m.searchSnapshot(),status:document.querySelector('#status').textContent,diagnostics:document.querySelector('#preDiagnostics').textContent}))`);
    fs.writeFileSync(`docs/regression-${c.id}-browser.json`, JSON.stringify({ caseId: c.id, scramble, runs: [...runs, snapshot] }, null, 2) + '\n');
    assert(snapshot.results.length && snapshot.results[0].htm <= c.reference.htm, JSON.stringify(snapshot));
    for (const result of snapshot.results) {
      assert.equal(result.searchMode, 'automatic');
      assert.notEqual(result.preSolveSource, 'verified-input');
      assert(validateResult(scramble, result, { ...c.options, humanF2L: true }));
    }
    assert.equal(new Set(snapshot.results.map(r => solutionPlanKey(scramble, r))).size, snapshot.results.length,
      'Equivalent plans still occupy browser candidate slots');
    if (c.requireLastLayerSkip) assert(snapshot.results.some(r => r.htm <= c.reference.htm && !r.steps.some(s => ['ZBLL', 'OLL', 'PLL', 'COLL', 'OLLCP', '1LLL'].includes(s.stage))));
    if (c.requireDistinctPlans && run === 0) {
      await evaluate(`if(document.querySelector('#solutions').hidden)document.querySelector('#solutionsToggle').click();true`);
      const screenshot = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      fs.writeFileSync('docs/candidate-diversity-2026-11-04.png', Buffer.from(screenshot.data, 'base64'));
    }
    runs.push(snapshot); console.log(`${c.id}, browser ${run ? 'after reload' : 'fresh page'}: ${snapshot.results[0].htm} HTM, ${snapshot.results.length} distinct plans`);
  }
} finally { ws?.close(); browser.kill(); server.kill(); }
