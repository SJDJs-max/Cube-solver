import sys, json, re
from docx import Document

path = sys.argv[1]
out = sys.argv[2]
doc = Document(path)

cases = {}
order = []
for table in doc.tables:
    rows = table.rows
    if not rows:
        continue
    name = rows[0].cells[0].text.strip()
    if not name:
        continue
    algs = []
    for row in rows[1:]:
        cells = [c.text.strip() for c in row.cells]
        # layout: ['', alg, '', alg] or ['', alg, alg, ''] etc.
        for c in cells:
            if not c or c == name:
                continue
            # an alg cell: starts with a move letter/rotation and has spaces
            if re.match(r"^[URFDLBMESxyzrufdlb]['2]?", c):
                algs.append(c)
    if algs:
        if name not in cases:
            cases[name] = []
            order.append(name)
        for a in algs:
            if a not in cases[name]:
                cases[name].append(a)

print("cases", len(cases), "algs", sum(len(v) for v in cases.values()))
for n in order[:60]:
    print(" ", n, len(cases[n]))
json.dump({"source": path, "cases": cases}, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
print("wrote", out)
