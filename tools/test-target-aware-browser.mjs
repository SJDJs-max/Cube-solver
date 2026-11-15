import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { validateResult } from '../src/search-task.mjs';

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cube-target-browser-'));
const server = spawn(process.execPath, ['web/serve.mjs', process.cwd(), '18791'], { windowsHide: true });
const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=19231', `--user-data-dir=${profile}`, 'http://127.0.0.1:18791/web/'], { windowsHide: true });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws;
try {
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    try { target = (await (await fetch('http://127.0.0.1:19231/json')).json()).find(t => t.type === 'page'); } catch {}
    if (!target) await delay(100);
  }
  assert(target); await delay(500);
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let next = 0;
  const evaluate = expression => new Promise((resolve, reject) => {
    const id = ++next;
    const listener = event => {
      const message = JSON.parse(event.data); if (message.id !== id) return;
      ws.removeEventListener('message', listener);
      if (message.error || message.result.exceptionDetails) reject(new Error(JSON.stringify(message)));
      else resolve(message.result.result.value);
    };
    ws.addEventListener('message', listener);
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  await evaluate(`new Promise((r,j)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#status')?.textContent==='就绪'){clearInterval(t);r(true)}else if(++n>300){clearInterval(t);j(Error('boot timeout'))}},100)})`);
  const snapshot = () => evaluate(`import('/web/app.mjs').then(m=>({ ...m.searchSnapshot(), status:document.querySelector('#status').textContent, diagnostics:document.querySelector('#preDiagnostics').textContent }))`);
  const solveUI = async config => {
    await evaluate(`(()=>{const c=${JSON.stringify(config)};for(const [id,v]of Object.entries(c.fields||{}))document.getElementById(id).value=String(v);document.querySelector('#target').dispatchEvent(new Event('change'));for(const i of document.querySelectorAll('#colors input'))i.checked=i.value===c.color;for(const i of document.querySelectorAll('#faces input'))i.checked=!c.faces||c.faces.includes(i.value);document.querySelector('#solve').click();return true})()`);
    await evaluate(`new Promise((r,j)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#solve').textContent==='求解'){clearInterval(t);r(true)}else if(++n>600){clearInterval(t);j(Error('solve timeout'))}},100)})`);
    const result = await snapshot(); assert(result.results.length, JSON.stringify(result)); return result;
  };
  assert.equal(await evaluate(`document.querySelector('#preMaxDepth').min`), '1');
  assert.equal(await evaluate(`document.querySelector('#preMaxDepth').value`), '12');
  assert(await evaluate(`!!document.querySelector('#xc option[value="marked2"]') && !!document.querySelector('#target option[value="xxc-marked"]')`));
  const scramble = "U' L F L2 U' F L2 U R2 D B' F D' U2 R D R'";
  const fields = { scramble, target: 'f2l', xc: '2', objective: 0, effort: 3, resultCount: 5, preMaxDepth: 12, maxrot: 0, mode: 'zb' };
  const faces = ['U', 'D', 'R', 'L', 'r'];
  const restricted = await solveUI({ color: 'U', faces, fields });
  assert(restricted.results[0].htm <= 17, JSON.stringify(restricted));
  for (const r of restricted.results) assert(validateResult(scramble, r, { target: 'f2l', xcross: 2, maxRot: 0, faces: new Set(faces), humanF2L: true }));
  assert.equal(restricted.results[0].inspection, "x' z'");
  assert.equal(restricted.results[0].searchMode, 'automatic');
  console.log('Browser restricted F2L:', restricted.results[0].htm, restricted.results[0].inspection);
  const expanded = await solveUI({ color: 'U', faces: [...faces, 'l'], fields: { ...fields, effort: 1 } });
  assert(expanded.results[0].htm <= restricted.results[0].htm);
  for (const r of expanded.results) assert(validateResult(scramble, r, { target: 'f2l', xcross: 2, maxRot: 0, faces: new Set([...faces, 'l']), humanF2L: true }));
  console.log('Browser +l retains a legal best solution:', expanded.results[0].htm);
  await evaluate(`document.querySelector('#probeInspection').value="x' z'";document.querySelector('#probeAlg').value="U' r' R2 U' R2 D' R2 U R' U' D'";document.querySelector('#continuePreSolve').click();true`);
  await evaluate(`new Promise((r,j)=>{let n=0;const t=setInterval(()=>{if(document.querySelector('#solve').textContent==='求解'){clearInterval(t);r(true)}else if(++n>300){clearInterval(t);j(Error('continuation timeout'))}},100)})`);
  const provided = await snapshot();
  assert(provided.results.length && provided.results[0].htm <= 17);
  assert.equal(provided.results[0].searchMode, 'provided');
  const markedScramble = "R U R' F U F'";
  const marked = await solveUI({ color: 'D', fields: { ...fields, scramble: markedScramble, target: 'xxc-marked', preMaxDepth: 5, effort: 1 } });
  assert(marked.results.some(r => r.steps.some(s => s.marked)));
  for (const r of marked.results) assert(validateResult(markedScramble, r, { target: 'cross', xcross: 2, xcrossMarked: true, maxRot: 0, preMaxDepth: 5 }));
  for (const [target, k] of [['xxxc', 3], ['xxxxc', 4]]) {
    const r = await solveUI({ color: 'D', faces: ['R', 'U'], fields: { ...fields, scramble: 'R U', target, preMaxDepth: 5, effort: 1 } });
    assert(validateResult('R U', r.results[0], { target: 'cross', xcross: k, faces: new Set(['R', 'U']), maxRot: 0, preMaxDepth: 5 }));
    console.log('Browser', target, r.results[0].htm);
  }
  const whole = await solveUI({ color: 'D', fields: { ...fields, scramble: 'R U', target: 'full', xc: 2, preMaxDepth: 5, effort: 1 } });
  assert(validateResult('R U', whole.results[0], { target: 'full', xcross: 2, maxRot: 0, preMaxDepth: 5, humanF2L: true }));
  await evaluate(`document.querySelector('#target').value='f2l';document.querySelector('#scramble').value=${JSON.stringify(scramble)};document.querySelector('#preMaxDepth').value='12';document.querySelector('#target').dispatchEvent(new Event('change'));document.querySelector('#deep').click();true`);
  await delay(500); await evaluate(`document.querySelector('#deep').click();true`); await delay(200);
  assert.equal((await snapshot()).running, false);
  fs.writeFileSync('docs/target-aware-browser-result.json', JSON.stringify({ restricted, expanded, provided, marked, whole, passed: true }, null, 2) + '\n');
  console.log('ALL TARGET-AWARE BROWSER TESTS PASSED');
} finally { ws?.close(); browser.kill(); server.kill(); }
