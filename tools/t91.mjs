import fs from "node:fs";
import zlib from "node:zlib";
const src = "C:/Users/legion/.dsh/sessions/--D-dsh_workspace-cube--/session-2371c253-e340-4f81-bf3e-8958cb997247/session.v4.jsonl.zstd";
const buf = fs.readFileSync(src);
const out = zlib.zstdDecompressSync(buf);
fs.writeFileSync("C:/Users/legion/AppData/Local/Temp/s2371.jsonl", out);
const lines = out.toString("utf8").split("\n").filter(Boolean);
console.log("decompressed MB:", (out.length/1048576).toFixed(1), "| lines:", lines.length);
const types = {};
for (const l of lines) { try { const o = JSON.parse(l); const k = o.type || o.kind || Object.keys(o).slice(0,3).join(","); types[k]=(types[k]||0)+1; } catch {} }
console.log("types:", JSON.stringify(types).slice(0,400));
console.log("first line keys:", Object.keys(JSON.parse(lines[0])).join(","));
