import fs from "node:fs";
let s = fs.readFileSync("tools/build-f2l-cases.mjs","utf8");
s = s.replace(`const norm = (s) => s.replace(/[’‘′]/g, "'").replace(/\\s+/g, ' ').trim();`,
`const norm = (s) => s.replace(/[’‘′]/g, "'").replace(/([URFDLBMESxyzurfdlbw])'2/g, "$12").replace(/([URFDLBMESxyzurfdlbw])2'/g, "$12").replace(/\\s+/g, ' ').trim();`);
fs.writeFileSync("tools/build-f2l-cases.mjs", s);
console.log("patched: X'2 -> X2");
