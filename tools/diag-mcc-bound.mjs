import { algSpeed } from './mcc.mjs';
const faces = ['U','D','R','L','F','B'];
let bad = 0, minInc = Infinity, samples = 0;
function randAlg(n) { const out=[]; let prev=''; for(let i=0;i<n;i++){ let f; do { f=faces[(Math.random()*6)|0]; } while(f===prev); prev=f; out.push(f + ['','2',"'"][(Math.random()*3)|0]); } return out; }
for (let t=0;t<300;t++) {
  const n = 6 + ((Math.random()*7)|0);
  const toks = randAlg(n);
  const full = algSpeed(toks.join(' '));
  for (let k=1;k<n;k++) {
    const pre = algSpeed(toks.slice(0,k).join(' '));
    samples++;
    if (pre > full + 0.05) { bad++; if (bad<5) console.log('VIOLATION', k, n, pre, full, toks.join(' ')); }
    if (full - pre < minInc) minInc = full - pre;
  }
}
console.log({ samples, bad, minInc });
