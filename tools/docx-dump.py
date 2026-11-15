import sys, json
from docx import Document

path = sys.argv[1]
out = sys.argv[2]
doc = Document(path)

lines = []
# paragraphs
for p in doc.paragraphs:
    t = p.text.strip()
    if t:
        lines.append(t)
# tables
for ti, table in enumerate(doc.tables):
    lines.append(f"=== TABLE {ti} rows={len(table.rows)} cols={len(table.columns)} ===")
    for row in table.rows:
        cells = [c.text.strip().replace("\n", " / ") for c in row.cells]
        lines.append(" | ".join(cells))

with open(out, "w", encoding="utf-8") as f:
    f.write("\n".join(lines))
print("paragraphs", len(doc.paragraphs), "tables", len(doc.tables), "lines", len(lines))
