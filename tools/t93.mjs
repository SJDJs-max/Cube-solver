import fs from "node:fs";
const lines = fs.readFileSync("C:/Users/legion/AppData/Local/Temp/s2371.jsonl","utf8").split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
const u = lines.find(l=>l.type==="user/message");
console.log("keys:", Object.keys(u).join(","));
console.log(JSON.stringify(u).slice(0,900));
