import fs from "node:fs";
const lines = fs.readFileSync("C:/Users/legion/AppData/Local/Temp/s2371.jsonl","utf8").split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
const txt = (m) => {
  if (!m) return "";
  if (typeof m === "string") return m;
  if (Array.isArray(m)) return m.map(x=>x.text||x.content||"").join(" ");
  return m.text || m.content || JSON.stringify(m).slice(0,200);
};
const users = lines.filter(l=>l.type==="user/message");
console.log("user messages:", users.length, "| time range:", lines[0].createdAt, "->", lines[lines.length-1].createdAt);
for (const u of users) {
  const t = txt(u.message||u.content||u.text).replace(/\s+/g," ").slice(0,260);
  console.log(`[${(u.createdAt||"").slice(5,16)}] ${t}`);
}
