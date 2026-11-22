import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-history-return-ui-'));
const server = spawn(process.execPath, ['web/serve.mjs', process.cwd(), '18800'], { windowsHide: true });
const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--remote-debugging-port=19240', `--user-data-dir=${profile}`, '--window-size=1360,1000', 'http://127.0.0.1:18800/web/'], { windowsHide: true });
const delay = ms => new Promise(r => setTimeout(r, ms));
let ws;
try {
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    try { page = (await (await fetch('http://127.0.0.1:19240/json')).json()).find(p => p.type === 'page'); } catch {}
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
        if (!/context was destroyed|Cannot find default execution context/i.test(error.message) || attempt === 4) throw error;
        await delay(200);
      }
    }
  };
  const until = expression => evaluate(`new Promise((r,j)=>{let n=0;const t=setInterval(async()=>{try{if(await(${expression})){clearInterval(t);r(true)}}catch{}if(++n>300){clearInterval(t);j(Error('condition timeout'))}},100)})`);
  await until(`document.querySelector('#status')?.textContent==='就绪'`);
  const snap = () => evaluate(`import('/web/app.mjs').then(m=>m.searchSnapshot())`);
  await evaluate(`document.querySelector('#target').value='f2l';document.querySelector('#target').dispatchEvent(new Event('change'));document.querySelector('#xc').value='2';document.querySelector('#solve').click();true`);
  await until(`document.querySelector('#solve').textContent==='求解' && +document.querySelector('#sTotal').textContent===14`);
  assert((await snap()).results.length>1);
  const markerMoves=await evaluate(`(()=>{const b=document.querySelectorAll('#stageMarkers button')[2],r=b.getBoundingClientRect();return {moves:[...document.querySelectorAll('#stageMarkers button')].map(b=>+b.dataset.move),x:r.left+r.width/2,y:r.top+r.height/2,target:+b.dataset.move}})()`);
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x:markerMoves.x,y:markerMoves.y,button:'left',clickCount:1});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:markerMoves.x,y:markerMoves.y,button:'left',clickCount:1});
  assert.equal(await evaluate(`+document.querySelector('#stepRange').value`),markerMoves.target,'stage node must seek to its action boundary');
  await evaluate(`document.querySelector('#solutionsToggle').click();document.querySelectorAll('#solutions .item')[1].click();document.querySelector('#steps .step:nth-child(2)').click();document.querySelector('#solutions').scrollTop=60;true`);
  const rootBoundary=await evaluate(`+document.querySelector('#stepRange').value`);
  await evaluate(`document.querySelector('#nextMove').click();true`);
  assert.equal(await evaluate(`+document.querySelector('#stepRange').value`),rootBoundary+1,'slider must follow each action inside F2L');
  const view = () => evaluate(`import('/web/app.mjs').then(m=>({results:m.searchSnapshot().results,steps:document.querySelector('#steps').textContent,htm:document.querySelector('#sTotal').textContent,step:document.querySelector('#stepRange').value,move:document.querySelector('#stepLabel').textContent,active:document.querySelector('#solutions .item.active')?.dataset.key,open:!document.querySelector('#solutions').hidden,status:document.querySelector('#status').textContent,scroll:document.querySelector('#solutions').scrollTop}))`);
  const before = await view();
  await evaluate(`document.querySelector('#restoreBest').click();true`);
  assert.equal(await evaluate(`document.querySelector('#restoreBest').textContent`),'返回');
  assert.equal((await snap()).results.length,1);
  assert.equal(await evaluate(`document.querySelector('#sTotal').textContent`),'14');
  await evaluate(`document.querySelector('#restoreBest').click();true`);
  assert.deepEqual(await view(),before,'return must restore results, selection, replay step, disclosure and status');
  assert.equal(await evaluate(`document.querySelector('#restoreBest').textContent`),'查看历史最佳');
  await evaluate(`Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedSolution=text}}});document.querySelector('#copyResult').click();true`);
  await until(`typeof window.copiedSolution==='string'`);
  const copied=await evaluate(`window.copiedSolution`), lines=copied.split('\n'), selected=before.results[1];
  assert(lines[0].startsWith('scramble: ')); assert(lines[1].endsWith('//inspection')); assert(!copied.includes('MCC'));
  assert(lines.slice(1).every(line=>line.includes('//')));
  assert.equal(lines.slice(1).map(line=>line.split('//')[0].trim()).filter(Boolean).join(' '),[selected.inspection,...selected.steps.map(s=>s.alg)].filter(Boolean).join(' '));
  const geometry=await evaluate(`(()=>{const r=id=>document.querySelector(id).getBoundingClientRect();return {netTop:r('#net').top,netWidth:r('#net').width,netHeight:r('#net').height,viewportTop:r('.cube-viewport').top,viewportHeight:r('.cube-viewport').height,historyNoteRemoved:!document.querySelector('#bestHistory'),width:innerWidth,scrollWidth:document.documentElement.scrollWidth,font:getComputedStyle(document.body).fontFamily,buttonFont:getComputedStyle(document.querySelector('#copyResult')).fontFamily,progress:document.querySelector('#stepLabel').textContent}})()`);
  assert(geometry.netWidth>260 && geometry.netHeight>195 && geometry.viewportHeight===280,JSON.stringify(geometry));
  assert(Math.abs(geometry.netTop+geometry.netHeight/2-(geometry.viewportTop+geometry.viewportHeight/2))<2,'2D net must stay vertically centred');
  assert(geometry.netTop+geometry.netHeight<geometry.viewportTop+geometry.viewportHeight,'lowered net must remain inside its viewport');
  assert(geometry.font.startsWith('"Microsoft YaHei"') && geometry.buttonFont.includes('Microsoft YaHei'));
  assert(/^\d+\/\d+$/.test(geometry.progress));
  assert(geometry.historyNoteRemoved);
  const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});fs.writeFileSync('docs/ui-stage-timeline-2026-11-05.png',Buffer.from(shot.data,'base64'));
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await delay(200);assert(await evaluate(`document.documentElement.scrollWidth<=innerWidth`));
  await call('Emulation.clearDeviceMetricsOverride');
  await evaluate(`document.querySelector('#equivalentsWrap').open=true;document.querySelectorAll('#equivalents .item')[1].click();document.querySelector('[data-view="3d"]').click();true`);
  await until(`document.querySelector('twisty-player')?.experimentalGet.timestamp().then(t=>t>=0)`);
  await evaluate(`document.querySelector('#nextMove').click();true`);
  await until(`document.querySelector('twisty-player').experimentalModel.playingInfo.get().then(p=>!p.playing)`);await delay(100);
  const saved3d=await evaluate(`document.querySelector('twisty-player').experimentalGet.timestamp()`);
  const savedVariant=await evaluate(`document.querySelector('#steps').textContent`);
  await evaluate(`document.querySelector('#restoreBest').click();true`);await delay(200);
  await evaluate(`document.querySelector('#restoreBest').click();true`);
  await until(`document.querySelector('twisty-player').experimentalGet.timestamp().then(t=>Math.abs(t-${saved3d})<0.01)`);
  assert.equal(await evaluate(`document.querySelector('#steps').textContent`),savedVariant);
  assert.equal(await evaluate(`document.querySelector('#equivalentsWrap').open`),true);
  await call('Page.reload');await delay(500);await until(`document.querySelector('#status')?.textContent==='就绪'`);
  await evaluate(`document.querySelector('#target').value='f2l';document.querySelector('#xc').value='2';document.querySelector('#target').dispatchEvent(new Event('change'));document.querySelector('#scramble').dispatchEvent(new Event('input'));true`);
  assert.equal((await snap()).results.length,0);
  const empty=await evaluate(`document.querySelector('#steps').textContent`);
  await evaluate(`document.querySelector('#restoreBest').click();document.querySelector('#restoreBest').click();true`);
  assert.equal((await snap()).results.length,0);assert.equal(await evaluate(`document.querySelector('#steps').textContent`),empty);
  await evaluate(`document.querySelector('#restoreBest').click();document.querySelector('#scramble').value='R U';document.querySelector('#scramble').dispatchEvent(new Event('input'));true`);
  assert.equal((await snap()).results.length,0);assert.equal(await evaluate(`document.querySelector('#restoreBest').textContent`),'查看历史最佳');
  fs.writeFileSync('docs/ui-stage-timeline-verification-2026-11-05.json',JSON.stringify({geometry,markerMoves,copied,candidatesRestored:before.results.length,emptyReturn:true,scrambleReset:true,variantAnd3dReturn:true},null,2)+'\n');
  console.log('Stage-node clicks, numeric progress, lowered 2D net, YaHei, history return, clipboard, 3D and mobile layout passed.');
} finally { ws?.close(); browser.kill(); server.kill(); }
