import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-continuous-ui-'));
const server = spawn(process.execPath, ['web/serve.mjs', process.cwd(), '18799'], { windowsHide: true });
const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--remote-debugging-port=19239', `--user-data-dir=${profile}`, '--window-size=1360,1000', 'http://127.0.0.1:18799/web/'], { windowsHide: true });
const delay = ms => new Promise(r => setTimeout(r, ms));
let ws;
try {
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    try { page = (await (await fetch('http://127.0.0.1:19239/json')).json()).find(p => p.type === 'page'); } catch {}
    if (!page) await delay(100);
  }
  assert(page); ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let next = 0;
  const call = (method, params = {}) => new Promise((r, j) => {
    const id = ++next;
    const handler = event => {
      const msg = JSON.parse(event.data); if (msg.id !== id) return;
      ws.removeEventListener('message', handler); msg.error ? j(Error(JSON.stringify(msg.error))) : r(msg.result);
    };
    ws.addEventListener('message', handler); ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const reply = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (reply.exceptionDetails) throw Error(JSON.stringify(reply.exceptionDetails));
        return reply.result.value;
      } catch (error) {
        if (!/context was destroyed/i.test(error.message) || attempt === 4) throw error;
        await delay(200);
      }
    }
  };
  const until = expression => evaluate(`new Promise((r,j)=>{let n=0;const t=setInterval(async()=>{try{if(await(${expression})){clearInterval(t);r(true)}}catch{}if(++n>300){clearInterval(t);j(Error('condition timeout'))}},100)})`);
  await until(`document.querySelector('#status')?.textContent==='就绪'`);
  const snap = () => evaluate(`import('/web/app.mjs').then(m=>m.searchSnapshot())`);
  await evaluate(`document.querySelector('#target').value='f2l';document.querySelector('#target').dispatchEvent(new Event('change'));document.querySelector('#xc').value='2';document.querySelector('#solve').click();true`);
  assert.equal(await evaluate(`document.querySelector('#deep').hidden`), false);
  await until(`document.querySelector('#solve').textContent==='求解'`);
  const normal = await snap(); assert(normal.results[0].htm <= 14);
  for(const r of normal.results) assert((r.equivalents || []).length <= 2);
  assert(await evaluate(`!document.querySelector('#equivalentsWrap').hidden`));
  await evaluate(`document.querySelector('#equivalentsWrap').open=true;document.querySelector('#solutionsToggle').click();true`);
  const flat = await evaluate(`({count:document.querySelectorAll('#equivalents .item').length,sibling:document.querySelector('#equivalentsWrap').parentElement===document.querySelector('#solutionsWrap').parentElement,nested:document.querySelectorAll('#solutions details,#equivalents details').length})`);
  assert(flat.count >= 2 && flat.count <= 3 && flat.sibling && !flat.nested, JSON.stringify(flat));
  await evaluate(`document.querySelectorAll('#equivalents .item')[1].click();true`);
  assert.equal(await evaluate(`document.querySelector('#sTotal').textContent`), '14');
  await call('Page.captureScreenshot', { format:'png', captureBeyondViewport:true }).then(r=>fs.writeFileSync('docs/ui-continuous-desktop.png',Buffer.from(r.data,'base64')));
  await call('Emulation.setDeviceMetricsOverride', {width:390,height:844,deviceScaleFactor:1,mobile:true});
  assert(await evaluate(`document.documentElement.scrollWidth <= innerWidth`));
  await call('Page.captureScreenshot', {format:'png',captureBeyondViewport:true}).then(r=>fs.writeFileSync('docs/ui-continuous-mobile.png',Buffer.from(r.data,'base64')));
  await call('Emulation.clearDeviceMetricsOverride');
  await evaluate(`document.querySelector('#deep').click();true`);
  await until(`import('/web/app.mjs').then(m=>m.searchSnapshot().diagnostics.some(d=>d.nodes>0 && d.macroNodes>0))`);
  await evaluate(`document.querySelector('#pauseSearch').click();true`);
  await until(`import('/web/app.mjs').then(m=>m.searchSnapshot().paused)`);
  const paused = await snap(); await delay(600); const still = await snap();
  assert.deepEqual(still.diagnostics, paused.diagnostics, 'paused cursor advanced');
  await evaluate(`document.querySelector('#pauseSearch').click();true`);
  await until(`import('/web/app.mjs').then(m=>!m.searchSnapshot().paused)`);
  await until(`import('/web/app.mjs').then(m=>m.searchSnapshot().diagnostics.reduce((n,d)=>n+d.nodes+d.macroCandidates,0)>${paused.diagnostics.reduce((n,d)=>n+d.nodes+d.macroCandidates,0)})`);
  const resumed = await snap(); assert(resumed.results[0].htm <= 14);
  assert.equal(resumed.diagnostics[0].bootstrapNodes, 0, 'same-session results should skip another bootstrap search');
  assert.equal(resumed.diagnostics[0].resumedNormal, true, 'must continue retained stacks, not merely seed previous results');
  assert.equal(await evaluate(`document.querySelector('#pauseSearch').disabled`), false);
  assert(resumed.diagnostics[0].bootstrapNodes === paused.diagnostics[0].bootstrapNodes);
  await evaluate(`document.querySelector('#deep').click();true`); await until(`document.querySelector('#deep').textContent==='极限'`);
  assert((await snap()).results[0].htm <= 14);
  await call('Page.reload'); await delay(500); await until(`document.querySelector('#status')?.textContent==='就绪'`);
  await evaluate(`document.querySelector('#target').value='f2l';document.querySelector('#xc').value='2';document.querySelector('#target').dispatchEvent(new Event('change'));document.querySelector('#scramble').dispatchEvent(new Event('input'));true`);
  assert.equal((await snap()).results.length, 0, 'history must not be injected into automatic search');
  assert(await evaluate(`!document.querySelector('#restoreBest').hidden`));
  await evaluate(`document.querySelector('#restoreBest').click();true`);
  assert((await snap()).results[0].htm <= 14);
  await evaluate(`document.querySelector('#scramble').value='R U';document.querySelector('#scramble').dispatchEvent(new Event('input'));document.querySelector('#target').value='full';document.querySelector('#target').dispatchEvent(new Event('change'));document.querySelector('#mode').value='zb';document.querySelector('#colors input[value="D"]').checked=true;document.querySelector('#deep').click();true`);
  await until(`import('/web/app.mjs').then(m=>m.searchSnapshot().diagnostics.length===2 && m.searchSnapshot().results.length>0)`);
  await until(`!document.querySelector('#pauseSearch').disabled`);
  await evaluate(`document.querySelector('#pauseSearch').click();true`);
  await until(`import('/web/app.mjs').then(m=>m.searchSnapshot().paused)`);
  const full = await snap();
  assert(await evaluate(`import('/web/app.mjs').then(async m=>{const v=await import('/src/search-task.mjs');return m.searchSnapshot().results.flatMap(r=>[r,...(r.equivalents||[])]).every(r=>v.validateResult('R U',r,{target:'full',xcross:2,maxRot:4,humanF2L:true}))})`));
  await evaluate(`document.querySelector('#scramble').value='F2 D';document.querySelector('#scramble').dispatchEvent(new Event('input'));true`);
  await delay(300); assert.equal((await snap()).results.length,0); assert.equal((await snap()).running,false);
  fs.writeFileSync('docs/continuous-browser-verification.json', JSON.stringify({normal,paused,resumed,full,flat},null,2)+'\n');
  console.log('Browser: F2L/full continuous search, pause/resume, multi-color, flat <=3 equivalents, history reload, input cancellation and responsive layout passed.');
} finally { ws?.close(); browser.kill(); server.kill(); }
