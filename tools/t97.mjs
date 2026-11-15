import fs from "node:fs";
const lines = fs.readFileSync("C:/Users/legion/AppData/Local/Temp/s2371.jsonl","utf8").split("\n").filter(Boolean).map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean);
const calls = lines.filter(l=>l.type==="tool/call");
const files = {}; const cmds = [];
for (const c of calls) {
  let a = {}; try { a = JSON.parse(c.data.arguments || "{}"); } catch {}
  if (c.data.name === "write" || c.data.name === "edit") files[a.file_path] = (files[a.file_path]||0)+1;
  if (c.data.name === "pwsh" && a.command) cmds.push(a.command.replace(/\s+/g," ").slice(0,110));
}
console.log("files written/edited:");
for (const [f,n] of Object.entries(files).sort((a,b)=>b[1]-a[1])) console.log(`  ${n}× ${f}`);
console.log("\nrepresentative commands (first 25 unique):");
const seen=new Set(); let k=0;
for (const c of cmds) { const key=c.slice(0,60); if(seen.has(key)) continue; seen.add(key); console.log("  "+c); if(++k>=25) break; }
