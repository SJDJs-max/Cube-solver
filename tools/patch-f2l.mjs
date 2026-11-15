import fs from "node:fs";
let s = fs.readFileSync("tools/build-f2l-json.mjs","utf8");
s = s.replace(`  const emptySlots = [...new Set([
    ...extra,
    ...((r.unsolved || '').split(',').map((s) => s.trim()).filter((s) => s && s !== target)),
  ])].sort();`,
`  // empty-slot variants are annotated in the sheet (e.g. "(FL empty)"); the parsed
  // "unsolved" field carries exactly those annotations.
  const emptySlots = [...new Set(
    (r.unsolved || '').split(',').map((s) => s.trim()).filter((s) => s && s !== target)
  )].sort();`);
fs.writeFileSync("tools/build-f2l-json.mjs", s);
console.log("patched: empty-slot from annotation only");
