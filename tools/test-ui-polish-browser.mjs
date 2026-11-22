import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-polish-'));
const server = spawn(process.execPath, ['web/serve.mjs', process.cwd(), '18801'], { windowsHide: true });
const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--remote-debugging-port=19241', `--user-data-dir=${profile}`, '--window-size=1360,1000', 'http://127.0.0.1:18801/web/'], { windowsHide: true });
const delay = ms => new Promise(r => setTimeout(r, ms));
let ws;
try {
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    try { page = (await (await fetch('http://127.0.0.1:19241/json')).json()).find(p => p.type === 'page'); } catch {}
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
  const errors=[];ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails)});await call('Runtime.enable');
  const selected=await evaluate(`({colors:[...document.querySelectorAll('#colors input:checked')].map(i=>i.value),faces:[...document.querySelectorAll('#faces input:checked')].map(i=>i.value).join('')})`);
  assert.deepEqual(selected,{colors:['U'],faces:'URFDLBr'});
  assert.equal(await evaluate(`document.querySelectorAll('.settings-section').length`),3);
  await evaluate(`document.querySelector('#target').value='f2l';document.querySelector('#target').dispatchEvent(new Event('change'));document.querySelector('#xc').value='2';document.querySelector('#solve').click();true`);
  await until(`document.querySelector('#status').dataset.state==='searching'`);
  await until(`document.querySelector('#solve').textContent==='求解' && document.querySelectorAll('#solutions .candidate-row').length>=3`);
  assert.equal(await evaluate(`document.querySelector('#status').dataset.state`),'finished');
  assert.equal(await evaluate(`document.querySelectorAll('#solutions .item.active').length`),1);
  assert(await evaluate(`document.querySelector('#solutions .item.active .candidate-metric').textContent===document.querySelector('#sTotal').textContent`),'active candidate must match the displayed solution');
  await evaluate(`document.querySelector('#solutionsToggle').click();document.querySelector('#steps .step:nth-child(2)').click();document.querySelector('#nextMove').click();true`);
  const alignment=await evaluate(`[...document.querySelectorAll('#solutions .candidate-row')].slice(0,3).map(r=>[...r.children].map(c=>c.getBoundingClientRect().left))`);
  assert(alignment.every(row=>row.length===5));
  for(const row of alignment) for(let i=0;i<5;i++) assert(Math.abs(row[i]-alignment[0][i])<1);
  const highlight=await evaluate(`({move:+document.querySelector('#stepRange').value,current:+document.querySelector('.current-move')?.dataset.move,tokens:document.querySelectorAll('.current-move').length,rows:document.querySelectorAll('.current-phase').length,stage:document.querySelector('.current-phase')?.className})`);
  assert.equal(highlight.move,highlight.current);assert.equal(highlight.tokens,1);assert.equal(highlight.rows,1);assert(highlight.stage.includes('F2L'));
  await evaluate(`document.querySelector('[data-view="3d"]').click();true`);await delay(300);
  const from=await evaluate(`+document.querySelector('#stepRange').value`);
  await evaluate(`document.querySelector('#nextMove').click();true`);
  await until(`document.querySelector('twisty-player').experimentalModel.playingInfo.get().then(p=>p.playing)`);
  await delay(80);
  const mid=await evaluate(`({move:+document.querySelector('.current-move')?.dataset.move,count:document.querySelectorAll('.current-move').length})`);
  assert.equal(mid.move,from+1);assert.equal(mid.count,1);
  await evaluate(`document.querySelector('#pauseMoves').click();true`);await delay(100);
  assert.equal(await evaluate(`+document.querySelector('.current-move').dataset.move`),mid.move);
  await evaluate(`document.querySelector('[data-view="2d"]').click();true`);
  const colors = () => evaluate(`(()=>{const rgb=c=>{const a=document.createElement('canvas');a.width=a.height=1;const x=a.getContext('2d');x.fillStyle=c;x.fillRect(0,0,1,1);return [...x.getImageData(0,0,1,1).data].slice(0,3)};const style=s=>getComputedStyle(document.querySelector(s));return {theme:document.documentElement.dataset.theme,bg:rgb(style('body').backgroundColor),panel:rgb(style('.card').backgroundColor),input:rgb(style('#scramble').backgroundColor),muted:rgb(style('.field label').color),text:rgb(style('.card').color),border:rgb(style('.card').borderTopColor),sizes:[...document.querySelectorAll('.stat .k,.step .tag small,.mini,.playback-controls button,#bestHistory')].map(e=>parseFloat(getComputedStyle(e).fontSize))}})()`);
  const lum=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
  const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
  const themes=[];
  for(const theme of ['dark','light']){
    if(await evaluate(`document.documentElement.dataset.theme`)!==theme) await evaluate(`document.querySelector('#theme').click();true`);
    await delay(300);await evaluate(`document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))`);const c=await colors();
    assert(await evaluate(`document.querySelector('#solve').textContent==='求解' && getComputedStyle(document.querySelector('#solve')).opacity==='1'`));
    const primary=await evaluate(`(()=>{const s=getComputedStyle(document.querySelector('#solve'));return {fg:s.color,bg:s.backgroundColor}})()`);
    const channel=s=>s.match(/[0-9.]+/g).slice(0,3).map(Number);
    assert(contrast(channel(primary.fg),channel(primary.bg))>=4.5);
    assert(contrast(c.muted,c.panel)>=4.5);assert(c.sizes.every(n=>n>=12));
    if(theme==='dark'){assert(contrast(c.panel,c.bg)>=1.3);assert(contrast(c.border,c.panel)>=1.8);}
    themes.push({...c,panelContrast:contrast(c.panel,c.bg),mutedContrast:contrast(c.muted,c.panel)});
    const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});fs.writeFileSync(`docs/ui-polish-${theme}-2026-11-05.png`,Buffer.from(shot.data,'base64'));
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await delay(200);
    assert(await evaluate(`document.documentElement.scrollWidth<=innerWidth`),'mobile overflow');
    const mobile=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});fs.writeFileSync(`docs/ui-polish-${theme}-mobile-2026-11-05.png`,Buffer.from(mobile.data,'base64'));
    await call('Emulation.clearDeviceMetricsOverride');
  }
  await evaluate(`document.querySelector('#deep').click();true`);
  await until(`!document.querySelector('#pauseSearch').disabled && document.querySelector('#preDiagnostics').textContent.includes('底')`);
  await evaluate(`document.querySelector('#pauseSearch').click();true`);
  await until(`document.querySelector('#status').dataset.state==='paused'`);
  await evaluate(`document.querySelector('#deep').click();true`);await until(`document.querySelector('#deep').textContent==='极限'`);
  await call('Page.reload');await delay(500);await until(`document.querySelector('#status')?.textContent==='就绪'`);
  assert.equal(await evaluate(`document.documentElement.dataset.theme`),'light');
  assert.deepEqual(errors,[]);
  fs.writeFileSync('docs/ui-polish-verification-2026-11-05.json',JSON.stringify({themes,alignment,highlight,mid,themePersistence:true,pauseStatus:true,runtimeErrors:errors},null,2)+'\n');
  console.log('Dark/light contrast, readable small text, five aligned columns, current move/step highlight, 3D partial-turn highlight, status, theme persistence and mobile layout passed.');
} finally { ws?.close(); browser.kill(); server.kill(); }
