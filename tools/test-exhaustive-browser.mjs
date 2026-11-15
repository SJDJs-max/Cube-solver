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
  assert.equal(await evaluate(`document.querySelectorAll('#preSearchNodes, #preFaceNodes, #preThreads, #directWide, #preContinueToDepth').length`), 0);
  assert.equal(await evaluate(`document.querySelector('#legacyNotice').hidden`), false);
  await evaluate(`document.querySelector('#scramble').value='R'; document.querySelector('#target').value='xxc'; document.querySelector('#target').dispatchEvent(new Event('change')); document.querySelector('#preMaxDepth').value='1'; document.querySelector('#objective').value='1'; document.querySelector('#solve').click(); true`);
  const done = await evaluate(`new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{const status=document.querySelector('#status').textContent;if(document.querySelector('#solve').textContent==='求解'){clearInterval(t);resolve({status, options:[...document.querySelector('#solutions').options].map(x=>x.textContent), alg:document.querySelector('#steps').textContent})}else if(++n>300){clearInterval(t);reject(Error('timeout: '+status))}},100)})`);
  assert(done.status.includes('搜索结束'), JSON.stringify(done));
  assert(done.options.length && done.options[0].includes('HTM') && done.options[0].includes('MCC'), JSON.stringify(done));
  await evaluate(`document.querySelector('#preMaxDepth').value='11'; document.querySelector('#solve').click(); document.querySelector('#solve').click(); true`);
  await sleep(300);
  assert.equal(await evaluate(`document.querySelector('#status').textContent`), '已停止，结果未搜索完整');
  console.log('Browser partial search, ranking display, and cancellation passed');
  ws.close();
} finally { browser.kill(); server.kill(); }
