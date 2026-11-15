import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'zb-browser-test-'));
const server = spawn(process.execPath, ['web/serve.mjs', process.cwd(), '18787'], { windowsHide: true });
const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=19227', `--user-data-dir=${profile}`, 'http://127.0.0.1:18787/web/'], { windowsHide: true });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    try { target = (await (await fetch('http://127.0.0.1:19227/json')).json()).find(t => t.type === 'page'); } catch {}
    if (!target) await sleep(100);
  }
  assert(target, 'Chrome did not start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let next = 0;
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++next;
    const listener = e => { const msg = JSON.parse(e.data); if (msg.id !== id) return; ws.removeEventListener('message', listener); msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result); };
    ws.addEventListener('message', listener);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
        return result.result.value;
      } catch (error) {
        if (!/context was destroyed/i.test(error.message) || attempt === 9) throw error;
        await sleep(200);
      }
    }
  };
  await evaluate(`new Promise((resolve, reject) => { let n=0; const t=setInterval(() => { if(document.querySelector('#status')?.textContent==='就绪'){clearInterval(t); resolve(true)} else if(++n>200){clearInterval(t); reject(Error('boot timeout: '+document.querySelector('#status')?.textContent))} },100) })`);
  await evaluate(`document.querySelector('#scramble').value="U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'"; document.querySelector('#target').value='xxc'; document.querySelector('#target').dispatchEvent(new Event('change')); document.querySelector('#preMaxDepth').value='11'; document.querySelector('#objective').value='1'; document.querySelector('#solve').click(); true`);
  await sleep(8000);
  const snap=await evaluate(`({status:document.querySelector('#status').textContent, progress:document.querySelector('#preDiagnostics').textContent, results:document.querySelector('#solutions').options.length})`);
  console.log(JSON.stringify(snap));
  await evaluate(`document.querySelector('#solve').click(); true`); await sleep(300);
  console.log('after stop:',await evaluate(`document.querySelector('#status').textContent`));
  ws.close();
} finally { browser.kill(); server.kill(); }
