import fs from 'node:fs';
import { randomScrambleForEvent } from '../web/vendor/cubing-scramble.mjs';

const count = Number(process.argv[2] || 100);
const scrambles = [];
for (let i = 0; i < count; i++) scrambles.push(String(await randomScrambleForEvent('333')).trim());
fs.writeFileSync('web/public/wca-cubing.json', JSON.stringify({ source: 'cubing.js randomScrambleForEvent(333)', scrambles }));
console.log(`generated ${scrambles.length} offline cubing.js scrambles`);
