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
  const startup = await evaluate(`({selected:[...document.querySelectorAll('#colors input:checked')].map(x=>x.value), centers:document.querySelectorAll('.face:not(.hidden) .cell:nth-child(5)').length, xx:!document.querySelector('#xc option[value="2"]').disabled, xxx:!document.querySelector('#xc option[value="3"]').disabled})`);
  assert.deepEqual(startup.selected, ['U']); assert.equal(startup.centers, 6); assert(startup.xx && startup.xxx);
  assert(await evaluate(`!!document.querySelector('#target option[value="xxxxc"]') && !!document.querySelector('#xc option[value="4"]') && !!document.querySelector('#xc option[value="any"]') && !document.querySelector('#objective option[value="0.75"]')`));
  assert(await evaluate(`!document.querySelector('#preSolveField').hidden && document.querySelector('#cfopExtensions').textContent.includes('OLS')`));
  const layout = await evaluate(`({first:document.querySelector('.solution-panel').children[1].className, stats:[...document.querySelectorAll('.stat .k')].map(x=>x.textContent)})`);
  assert.equal(layout.first, 'solution-top');
  assert.deepEqual(layout.stats, ['HTM', 'MCC']);
  await evaluate(`document.querySelector('#scramble').value="U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'"; document.querySelector('#probeInspection').value="x' z'"; document.querySelector('#probeAlg').value="U' r' R2 U' R2' D' R2 U R' U' D'"; document.querySelector('#probePreSolve').click(); true`);
  const probe = await evaluate(`document.querySelector('#probeResult').textContent`);
  assert(probe.includes('11 HTM') && probe.includes('已完成 2 组') && probe.includes("r'"), probe);
  assert.equal(await evaluate(`document.querySelector('#preSearchNodes')`), null);
  await evaluate(`document.querySelector('#resultCount').value='2'; document.querySelector('#preMaxDepth').value='9'; true`);
  await evaluate(`document.querySelector('#random').click(); true`);
  const randomStatus = await evaluate(`new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{const s=document.querySelector('#status').textContent;if(s.includes('打乱')){clearInterval(t);resolve(s)}else if(++n>150){clearInterval(t);reject(Error('scramble timeout: '+s))}},100)})`);
  assert.equal(randomStatus, 'WCA 随机状态打乱（cubing.js）', `cubing.js did not generate a scramble: ${randomStatus}`);
  await evaluate(`document.querySelector('#scramble').value="R U F2 L' D B"; document.querySelector('#solve').click(); true`);
  const result = await evaluate(`new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#solve').textContent==='求解'){clearInterval(t);resolve({status:document.querySelector('#status').textContent, steps:document.querySelectorAll('#steps .step').length, count:document.querySelector('#sTotal').textContent, first:document.querySelector('#steps .step:first-child')?.textContent, max:+document.querySelector('#stepRange').max})}else if(++n>500){clearInterval(t);reject(Error('solve timeout'))}},100)})`);
  assert(result.steps > 0 && Number(result.count) > 0, JSON.stringify(result));
  assert(result.first.includes('观察转体'), JSON.stringify(result));
  assert.equal(result.max, await evaluate(`import('/web/app.mjs').then(m=>{const r=m.searchSnapshot().results[0];return [r.inspection,...r.steps.map(s=>s.alg)].filter(Boolean).join(' ').split(/\\s+/).filter(Boolean).length})`));
  await evaluate(`document.querySelector('#steps .step:nth-child(2)').click(); true`);
  assert.equal(await evaluate(`+document.querySelector('#stepRange').value`), await evaluate(`+document.querySelector('#steps .step:nth-child(2)').dataset.move`));
  await evaluate(`document.querySelector('#steps .step:first-child').click(); true`);
  assert.equal(await evaluate(`+document.querySelector('#stepRange').value`), await evaluate(`+document.querySelector('#steps .step:first-child').dataset.move`));
  await evaluate(`document.querySelector('#colors input[value="U"]').click(); document.querySelector('#colors input[value="D"]').click(); document.querySelector('#solve').click(); true`);
  const noRotation = await evaluate(`new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#solve').textContent==='求解'){clearInterval(t);resolve(document.querySelector('#steps .step:first-child')?.textContent)}else if(++n>500){clearInterval(t);reject(Error('second solve timeout'))}},100)})`);
  assert(noRotation.includes('观察转体'), noRotation);
  await evaluate(`document.querySelector('#scramble').value='R U F2 L2 D B R2'; document.querySelector('#preMaxDepth').value='12'; document.querySelector('#target').value='xxc'; document.querySelector('#target').dispatchEvent(new Event('change')); document.querySelector('#resultCount').value='5'; document.querySelector('#solve').click(); true`);
  const cross = await evaluate(`new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#solve').textContent==='求解'){clearInterval(t);resolve({items:document.querySelectorAll('#solutions .item').length, text:document.querySelector('#steps').textContent, disabled:document.querySelector('#xc').disabled, hidden:document.querySelector('#preSolveField').hidden, diagnostics:document.querySelector('#preDiagnostics').textContent})}else if(++n>500){clearInterval(t);reject(Error('partial solve timeout'))}},100)})`);
  assert(cross.items > 1 && cross.items <= 5 && cross.text.includes('Cross') && cross.disabled && cross.hidden, JSON.stringify(cross));
  assert(cross.diagnostics.includes('节点') && cross.diagnostics.includes('预解'), JSON.stringify(cross));
  const firstAlg = await evaluate(`document.querySelector('#solutions .item.active')?.dataset.key ?? ''`);
  await evaluate(`document.querySelectorAll('#solutions .item')[1]?.click(); true`);
  assert.notEqual(await evaluate(`document.querySelector('#solutions .item.active')?.dataset.key ?? ''`), firstAlg);
  await evaluate(`document.querySelector('#preMaxDepth').value='9'; document.querySelector('#target').value='full'; document.querySelector('#target').dispatchEvent(new Event('change')); document.querySelector('#resultCount').value='1'; true`);
  assert.equal(await evaluate(`document.querySelector('#preSolveField').hidden`), false);
  await evaluate(`document.querySelector('#mode').value='cfop'; document.querySelector('#mode').dispatchEvent(new Event('change')); document.querySelector('#cfopExtensions input[value="vls"]').checked=true; document.querySelector('#xc').value='marked'; document.querySelector('#solve').click(); true`);
  const cfopMarked = await evaluate(`new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#solve').textContent==='求解'){clearInterval(t);resolve({steps:document.querySelector('#steps').textContent, choices:document.querySelector('#solutions').textContent, status:document.querySelector('#status').textContent})}else if(++n>500){clearInterval(t);reject(Error('CFOP marked timeout'))}},100)})`);
  assert(cfopMarked.steps.includes('XCross') && cfopMarked.choices.toLowerCase().includes('cfop'), JSON.stringify(cfopMarked));
  assert(await evaluate(`import('/web/app.mjs').then(async m=>{const v=await import('/src/search-task.mjs');return m.searchSnapshot().results.every(r=>v.validateResult(document.querySelector('#scramble').value,r,{target:'full',xcross:1,xcrossMarked:true,preMaxDepth:9,humanF2L:true}))})`));
  await evaluate(`document.querySelector('#deep').click(); true`);
  await sleep(500);
  assert.equal(await evaluate(`document.querySelector('#deep').textContent`), '停止');
  await evaluate(`document.querySelector('#deep').click(); true`);
  await sleep(300);
  assert.equal(await evaluate(`document.querySelector('#deep').textContent`), '极限');
  await evaluate(`document.querySelector('#solve').click(); true`);
  assert.equal(await evaluate(`document.querySelector('#solve').textContent`), '停止');
  await evaluate(`document.querySelector('#solve').click(); true`);
  await sleep(300);
  assert.equal(await evaluate(`document.querySelector('#solve').textContent`), '求解');
  assert.equal(await evaluate(`document.querySelector('#status').textContent`), '已停止，结果未搜索完整');
  await evaluate(`document.querySelector('#scramble').value="U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'"; document.querySelector('#mode').value='zb'; document.querySelector('#xc').value='any'; document.querySelector('#solve').click(); true`);
  const streaming = await evaluate(`new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{const count=document.querySelectorAll('#solutions .item').length, running=document.querySelector('#solve').textContent==='停止';if(count && running){clearInterval(t);resolve({count,running})}else if(++n>600){clearInterval(t);reject(Error('unrestricted progress timeout'))}},100)})`);
  assert(streaming.count > 0 && streaming.running);
  await evaluate(`document.querySelector('#solve').click(); true`);
  await sleep(300);
  assert.equal(await evaluate(`document.querySelector('#solve').textContent`), '求解');
  assert(await evaluate(`document.querySelectorAll('#solutions .item').length > 0`), 'stopping discarded already found candidates');
  await evaluate(`document.querySelector('#scramble').value="U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'"; document.querySelector('#target').value='xxc'; document.querySelector('#target').dispatchEvent(new Event('change')); document.querySelector('#preMaxDepth').value='12'; document.querySelector('#solve').click(); true`);
  await evaluate(`new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#preDiagnostics').textContent.trim().length>0 && document.querySelector('#solve').textContent==='停止'){clearInterval(t);resolve(true)}else if(++n>600){clearInterval(t);reject(Error('parallel search did not start'))}},100)})`);
  await evaluate(`document.querySelector('#solve').click(); true`);
  await sleep(300);
  assert.equal(await evaluate(`document.querySelector('#solve').textContent`), '求解');
  assert((await evaluate(`document.querySelector('#status').textContent`)).includes('已停止'));
  console.log('Browser boot, white default, center cells, solve worker and stop button passed:', result.status);
  ws.close();
} finally {
  browser.kill(); server.kill();
  // Chrome may still be shutting down; leave its temporary profile to the OS.
}
