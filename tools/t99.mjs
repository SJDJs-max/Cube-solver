import fs from "node:fs";
const lines = fs.readFileSync("C:/Users/legion/AppData/Local/Temp/s2371.jsonl","utf8").split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
const a = lines.find(l=>l.type==="assistant/message");
console.log("keys:", Object.keys(a).join(","), "| data keys:", Object.keys(a.data||{}).join(","));
console.log(JSON.stringify(a).slice(0,600));
