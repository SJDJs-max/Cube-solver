import fs from "node:fs";
const lines = fs.readFileSync("C:/Users/legion/AppData/Local/Temp/s2371.jsonl","utf8").split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
const ts = (t) => new Date(t).toISOString().slice(5,16).replace("T"," ");
const textOf = (d) => (d?.content||[]).filter(c=>c.type==="text").map(c=>c.text).join(" ");
const asst = lines.filter(l=>l.type==="assistant/message").map(l=>({t:l.time, s:textOf(l.data)})).filter(x=>x.s && x.s.length>80);
console.log("assistant msgs with text:", asst.length);
for (const a of asst.slice(-7)) console.log(`\n[${ts(a.t)}] ${a.s.replace(/\s+/g," ").slice(0,520)}`);
