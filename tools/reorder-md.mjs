import fs from "node:fs";
const p = "C:/Users/legion/Desktop/ZB求解器改动记录.md";
let t = fs.readFileSync(p, "utf8");
const startMark = "### 11-03 07:37 ~ 09:45";
const endMark = "\n---\n\n## 三、遗留问题";
const i = t.indexOf(startMark);
const j = t.indexOf(endMark);
if (i < 0 || j < 0 || j < i) { console.log("markers not found", i, j); process.exit(1); }
const block = t.slice(i, j).trimEnd();
t = t.slice(0, i) + t.slice(j).replace(/^\n---\n\n/, "\n");
const anchor = "### 11-03 17:35 — ZBLS 数据微调（AUF 拆分）";
const k = t.indexOf(anchor);
if (k < 0) { console.log("anchor missing"); process.exit(1); }
t = t.slice(0, k) + block + "\n\n---\n\n" + t.slice(k);
fs.writeFileSync(p, t);
console.log("moved; headings now:");
for (const line of t.split("\n")) if (/^### /.test(line)) console.log("  " + line);
