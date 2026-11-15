import fs from "node:fs";
let s = fs.readFileSync("tools/build-f2l-json2.mjs","utf8");
s = s.replace(`  for (const line of splitFormulas(cell.text || '')) {`,
`  const rawLines = String(cell.text || '').split(/\\r?\\n|\\s\\/\\s/);
    for (const line of rawLines) {`);
s = s.replace(`      const p = parseOne(line);`, `      const p = parseOne(String(line).replace(/=[^\\s]+/g, ' '));`);
fs.writeFileSync("tools/build-f2l-json2.mjs", s);
console.log("patched: also split on ' / ' and drop '=' annotations");
