import fs from "node:fs";
const a = JSON.parse(fs.readFileSync("data/f2l-algs.json","utf8"));
const htm = (s) => s.trim().split(/\s+/).length;
const lens = a.map((x) => htm(x.alg)).sort((x,y)=>x-y);
const q = (p) => lens[Math.min(lens.length-1, Math.floor(p*lens.length))];
console.log("algs", lens.length, "| HTM min", lens[0], "p25", q(.25), "median", q(.5), "p75", q(.75), "max", lens[lens.length-1], "| mean", (lens.reduce((x,y)=>x+y,0)/lens.length).toFixed(2));
const pre = a.filter(x=>x.preAuf).length;
const notes = {}; for (const x of a) if (x.notes) notes[x.notes]=(notes[x.notes]||0)+1;
console.log("with explicit pre-AUF:", pre, "| note tags:", JSON.stringify(notes).slice(0,200));
