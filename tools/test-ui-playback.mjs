import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-ui-playback-'));
const server = spawn(process.execPath, ['web/serve.mjs', process.cwd(), '18798'], { windowsHide: true });
const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--remote-debugging-port=19238', `--user-data-dir=${profile}`, '--window-size=1360,1000', 'http://127.0.0.1:18798/web/'], { windowsHide: true });
const delay = ms => new Promise(r => setTimeout(r, ms));
let ws;
try {
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    try { page = (await (await fetch('http://127.0.0.1:19238/json')).json()).find(p => p.type === 'page'); } catch {}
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
  const layout = await evaluate(`(()=>{const top=id=>document.getElementById(id).getBoundingClientRect().top;return {goal:['target','resultCount','mode'].map(top),limits:['maxrot','maxhtm','preMaxDepth'].map(top),faces:[...document.querySelectorAll('#faces .chip')].map(n=>n.getBoundingClientRect().top),probeBelow:top('preSolveCheck')>top('preSolveOptions'),buttons:[...document.querySelectorAll('.playback-controls button')].map(n=>n.getAttribute('aria-label'))}})()`);
  assert(layout.goal.every(y => Math.abs(y - layout.goal[0]) < 1));
  assert(layout.limits.every(y => Math.abs(y - layout.limits[0]) < 1));
  assert.equal(layout.faces.filter(y => y === layout.faces[0]).length, 8);
  assert.equal(layout.faces.filter(y => y !== layout.faces[0]).length, 7);
  assert(layout.probeBelow); assert.deepEqual(layout.buttons, ['前一步', '后一步', '播放', '暂停']);
  await evaluate(`document.querySelector('#scramble').value='R U2';document.querySelector('#scramble').dispatchEvent(new Event('input'));document.querySelector('[data-view="3d"]').click();true`);
  await until(`document.querySelector('twisty-player')?.experimentalGet.setupAlg().then(a=>a.toString()==='R U2')`);
  assert(await evaluate(`(async()=>{const m=document.querySelector('twisty-player').experimentalModel;const p=await m.currentPattern.get(),k=await m.kpuzzle.get();return JSON.stringify(p.patternData)===JSON.stringify(k.defaultPattern().applyAlg('R U2').patternData)})()`));
  await delay(500);
  const shot = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync('docs/ui-layout-2026-11-05-playback.png', Buffer.from(shot.data, 'base64'));
  await evaluate(`document.querySelector('#effort').value='1';document.querySelector('#mode').value='zb';document.querySelector('#xc').value='0';document.querySelector('#resultCount').value='1';for(const i of document.querySelectorAll('#colors input'))i.checked=i.value==='D';document.querySelector('#solve').click();true`);
  await until(`document.querySelector('#solve').textContent==='求解' && document.querySelector('#sTotal').textContent!=='–'`);
  await delay(200);
  const timestamp = () => evaluate(`document.querySelector('twisty-player').experimentalGet.timestamp()`);
  const position = () => evaluate(`document.querySelector('#stepLabel').textContent`);
  await evaluate(`document.querySelector('[data-view="2d"]').click();true`);
  const initial2d = await evaluate(`document.querySelector('#net').innerHTML`);
  const firstPosition = await position(), count = text => Number(/^(\d+)\//.exec(text)[1]);
  await evaluate(`document.querySelector('#nextMove').click();true`);
  assert.equal(count(await position()), count(firstPosition) + 1, '2D must advance exactly one token');
  assert.notEqual(await evaluate(`document.querySelector('#net').innerHTML`), initial2d);
  await evaluate(`document.querySelector('#prevMove').click();true`);
  assert.equal(await evaluate(`document.querySelector('#net').innerHTML`), initial2d);
  await evaluate(`(()=>{const r=document.querySelector('#stepRange');r.value='0';r.dispatchEvent(new Event('input'));document.querySelector('#playMoves').click();return true})()`);
  assert.equal(await evaluate(`document.querySelector('#viewToggle .on').dataset.view`),'2d','2D play must not switch to 3D');
  assert.equal(await evaluate(`document.querySelector('#pauseMoves').disabled`),false);
  await until(`Number(document.querySelector('#stepLabel').textContent.split('/')[0])>0`);
  await evaluate(`document.querySelector('#pauseMoves').click();true`);
  const paused2d=await position(), pausedNet=await evaluate(`document.querySelector('#net').innerHTML`);
  await delay(750);
  assert.equal(await position(),paused2d); assert.equal(await evaluate(`document.querySelector('#net').innerHTML`),pausedNet);
  await evaluate(`document.querySelector('#playMoves').click();true`);
  await until(`document.querySelector('#stepRange').value===document.querySelector('#stepRange').max && document.querySelector('#pauseMoves').disabled`);
  assert.equal(await evaluate(`document.querySelector('#viewToggle .on').dataset.view`),'2d');
  const end2d=await position();
  await evaluate(`document.querySelector('#playMoves').click();true`);
  assert.equal(count(await position()),0,'2D replay at end must restart at the beginning');
  await evaluate(`document.querySelector('#stageMarkers button').click();true`);
  await delay(750); assert.equal(count(await position()),0,'stage seek must stop the 2D timer');
  await evaluate(`document.querySelector('#playMoves').click();true`);
  await evaluate(`document.querySelector('[data-view="3d"]').click();true`); await delay(100);
  await delay(650); assert.equal(count(await position()),0,'switching view must cancel 2D autoplay');
  const start = await timestamp();
  const boundaries = await evaluate(`(async()=>{const m=document.querySelector('twisty-player').experimentalModel,i=await m.indexer.get(),t=await m.detailedTimelineInfo.get();return Array.from({length:i.numAnimatedLeaves()+1},(_,k)=>k===i.numAnimatedLeaves()?t.timeRange.end:i.indexToMoveStartTimestamp(k))})()`);
  const nextBoundary = boundaries.find(t => t > start + 0.001);
  await evaluate(`document.querySelector('#nextMove').click();true`);
  await until(`document.querySelector('twisty-player').experimentalModel.playingInfo.get().then(p=>p.playing)`);
  await delay(80); const forwardMid = await timestamp();
  assert(forwardMid > start && forwardMid < nextBoundary, '3D forward must have visible intermediate frames');
  await until(`document.querySelector('twisty-player').experimentalModel.playingInfo.get().then(p=>!p.playing)`);
  assert.equal(await timestamp(), nextBoundary);
  await evaluate(`document.querySelector('#prevMove').click();true`);
  await until(`document.querySelector('twisty-player').experimentalModel.playingInfo.get().then(p=>p.playing)`);
  await delay(80); const backwardMid = await timestamp();
  assert(backwardMid > start && backwardMid < nextBoundary, '3D reverse must animate rather than jump');
  await until(`document.querySelector('twisty-player').experimentalModel.playingInfo.get().then(p=>!p.playing)`);
  assert.equal(await timestamp(), start);
  await evaluate(`(()=>{const r=document.querySelector('#stepRange');r.value=r.max;r.dispatchEvent(new Event('input'));return true})()`);
  await until(`document.querySelector('twisty-player').experimentalGet.timestamp().then(t=>t===${boundaries.at(-1)})`);
  assert.equal(await evaluate(`document.querySelector('#nextMove').disabled`),true);
  await evaluate(`document.querySelector('#prevMove').click();true`);
  await until(`document.querySelector('twisty-player').experimentalGet.timestamp().then(t=>t===${boundaries.at(-2)})`);
  await evaluate(`document.querySelector('#nextMove').click();true`);
  await until(`document.querySelector('twisty-player').experimentalGet.timestamp().then(t=>t===${boundaries.at(-1)})`);
  await evaluate(`(()=>{const r=document.querySelector('#stepRange');r.value='0';r.dispatchEvent(new Event('input'));return true})()`);
  await evaluate(`document.querySelector('#playMoves').click();true`);
  await until(`document.querySelector('twisty-player').experimentalModel.playingInfo.get().then(p=>p.playing)`);
  await delay(200); await evaluate(`document.querySelector('#pauseMoves').click();true`);
  await until(`document.querySelector('twisty-player').experimentalModel.playingInfo.get().then(p=>!p.playing)`);
  const paused = await timestamp(); await delay(200); assert.equal(await timestamp(), paused);
  await evaluate(`document.querySelector('#playMoves').click();true`); await delay(200);
  assert((await timestamp()) > paused);
  await evaluate(`document.querySelector('#pauseMoves').click();document.querySelector('[data-view="2d"]').click();document.querySelector('#playMoves').click();document.querySelector('#scramble').value='F2 D';document.querySelector('#scramble').dispatchEvent(new Event('input'));true`);
  await delay(750); assert.equal(await position(),'0/0','new scramble must cancel 2D autoplay');
  await until(`document.querySelector('twisty-player').experimentalGet.setupAlg().then(a=>a.toString()==='F2 D')`);
  assert.equal(await evaluate(`document.querySelector('twisty-player').experimentalGet.alg().then(a=>a.toString())`), '');
  assert.equal(await evaluate(`document.querySelector('#sTotal').textContent`), '–');
  await evaluate(`document.querySelector('#random').click();true`);
  await until(`document.querySelector('#status').textContent.includes('打乱')`);
  assert(await evaluate(`document.querySelector('twisty-player').experimentalGet.setupAlg().then(a=>a.toString()===document.querySelector('#scramble').value.trim().replace(/2'/g,'2'))`));
  fs.writeFileSync('docs/playback-verification-2026-11-05.json',JSON.stringify({start,nextBoundary,forwardMid,backwardMid,boundaries,paused2d,end2d,oneMove2d:true,autoplay2d:true,pauseResume2d:true,viewPreserved2d:true,animatedForwardAndReverse:true,finalBoundary:true},null,2)+'\n');
  console.log('2D autoplay stays in 2D, pause/resume/replay, cancellation, single steps, 3D animation and scramble sync passed.');
} finally { ws?.close(); browser.kill(); server.kill(); }
