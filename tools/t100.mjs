import fs from "node:fs";
const lines = fs.readFileSync("C:/Users/legion/AppData/Local/Temp/s2371.jsonl","utf8").split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
const ts = (t) => new Date(t).toISOString().slice(5,16).replace("T"," ");
const asst = lines.filter(l=>l.type==="assistant/message");
const out = [];
for (const a of asst) {
  const blocks = (a.data?.message?.content||[]).filter(c=>c.type==="text").map(c=>c.text).join(" ");
  if (blocks && blocks.trim().length > 100) out.push({t:a.time, s:blocks.replace(/\s+/g," ")});
}
console.log("assistant text msgs:", out.length);
for (const o of out.slice(-5)) console.log(`\n[${ts(o.t)}] ${o.s.slice(0,600)}`);
