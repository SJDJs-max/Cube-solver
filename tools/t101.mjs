import fs from "node:fs";
const lines = fs.readFileSync("C:/Users/legion/AppData/Local/Temp/s2371.jsonl","utf8").split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
const asst = lines.filter(l=>l.type==="assistant/message");
const out=[];
for (const a of asst){ const b=(a.data?.message?.content||[]).filter(c=>c.type==="text").map(c=>c.text).join(" "); if(b&&b.trim().length>100) out.push({t:a.time,s:b.replace(/\s+/g," ")}); }
const last = out[out.length-1];
console.log("len:", last.s.length);
console.log(last.s.slice(600, 2200));
