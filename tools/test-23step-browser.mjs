// Exercise the actual UI and its production worker, twice across a reload.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { validateResult } from '../src/search-task.mjs';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-23step-browser-'));
const server = spawn(process.execPath, ['web/serve.mjs', process.cwd(), '18797'], { windowsHide: true });
const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=19237', `--user-data-dir=${profile}`, 'http://127.0.0.1:18797/web/'], { windowsHide: true });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const scramble = "U L' D2 L2 D' R2 F2 D B2 U2 F2 R2 L' F' L2 F' L R' B2";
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
    await evaluate(`(()=>{const fields={scramble:${JSON.stringify(scramble)},target:'full',xc:'marked',objective:0,effort:3,resultCount:5,preMaxDepth:12,maxrot:4,maxhtm:0,mode:'zb'};for(const[id,value]of Object.entries(fields))document.getElementById(id).value=String(value);document.querySelector('#target').dispatchEvent(new Event('change'));for(const i of document.querySelectorAll('#colors input'))i.checked=i.value==='R';for(const i of document.querySelectorAll('#faces input'))i.checked=true;document.querySelector('#solve').click();return true})()`);
    await evaluate(`new Promise((r,j)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#solve').textContent==='求解'){clearInterval(t);r(true)}else if(++n>600){clearInterval(t);j(Error('solve timeout'))}},100)})`);
    const snapshot = await evaluate(`import('/web/app.mjs').then(m=>({...m.searchSnapshot(),status:document.querySelector('#status').textContent,diagnostics:document.querySelector('#preDiagnostics').textContent}))`);
    fs.writeFileSync('docs/search-coverage-browser.json', JSON.stringify({ scramble, runs: [...runs, snapshot] }, null, 2) + '\n');
    assert(snapshot.results.length && snapshot.results[0].htm <= 23, JSON.stringify(snapshot));
    for (const result of snapshot.results) {
      assert.equal(result.searchMode, 'automatic');
      assert.notEqual(result.preSolveSource, 'verified-input');
      assert(validateResult(scramble, result, { target: 'full', xcross: 1, xcrossMarked: true, maxRot: 4, preMaxDepth: 12, humanF2L: true }));
    }
    runs.push(snapshot); console.log(`Browser ${run ? 'after reload' : 'fresh page'}: ${snapshot.results[0].htm} HTM, ${snapshot.status}`);
  }
} finally { ws?.close(); browser.kill(); server.kill(); }
