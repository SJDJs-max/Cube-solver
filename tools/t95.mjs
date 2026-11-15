import fs from "node:fs";
const lines = fs.readFileSync("C:/Users/legion/AppData/Local/Temp/s2371.jsonl","utf8").split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
const ts = (t) => new Date(t).toISOString().slice(5,16).replace("T"," ");
const calls = lines.filter(l=>l.type==="tool/call");
const names = {}; const files = {};
for (const c of calls) {
  const d = c.data || {};
  const n = d.name || d.tool || "?";
  names[n] = (names[n]||0)+1;
  const p = d.args?.file_path || d.input?.file_path || d.arguments?.file_path;
  if (p) files[p] = (files[p]||0)+1;
}
console.log("tool calls:", calls.length, "| by name:", JSON.stringify(names).slice(0,300));
console.log("edited files:");
for (const [f,n] of Object.entries(files).sort((a,b)=>b[1]-a[1]).slice(0,25)) console.log(`  ${n}× ${f}`);
