import fs from "node:fs";
const lines = fs.readFileSync("C:/Users/legion/AppData/Local/Temp/s2371.jsonl","utf8").split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
const calls = lines.filter(l=>l.type==="tool/call");
const c0 = calls.find(c=>c.data && Object.keys(c.data).length) ;
console.log("sample call:", JSON.stringify(c0).slice(0,500));
