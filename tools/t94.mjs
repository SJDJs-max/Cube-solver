import fs from "node:fs";
const lines = fs.readFileSync("C:/Users/legion/AppData/Local/Temp/s2371.jsonl","utf8").split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
const ts = (t) => new Date(t).toISOString().slice(5,16).replace("T"," ");
const textOf = (d) => (d?.content||[]).filter(c=>c.type==="text").map(c=>c.text).join(" ");
const users = lines.filter(l=>l.type==="user/message" && l.data?.source?.kind!=="user-approval");
console.log("real user messages:", users.length);
for (const u of users) console.log(`[${ts(u.time)}] ${textOf(u.data).replace(/\s+/g," ").slice(0,300)}`);
