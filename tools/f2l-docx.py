import sys, json
from docx import Document
from docx.shared import RGBColor

path = sys.argv[1]
out = sys.argv[2]
doc = Document(path)

def cell_blue(cell):
    for p in cell.paragraphs:
        for r in p.runs:
            c = r.font.color
            try:
                if c is not None and c.rgb is not None and str(c.rgb) != '000000':
                    r_, g_, b_ = c.rgb[0], c.rgb[1], c.rgb[2]
                    if b_ > 120 and b_ > r_ + 40 and b_ > g_ + 40:
                        return True
            except Exception:
                pass
    return False

pages = []
for ti, table in enumerate(doc.tables):
    rows = table.rows
    if not rows:
        continue
    title = rows[0].cells[0].text.strip()
    data = []
    for ri, row in enumerate(rows[1:], start=1):
        for ci, cell in enumerate(row.cells):
            t = cell.text.strip()
            if not t:
                continue
            data.append({"row": ri, "col": ci, "text": t, "blue": cell_blue(cell)})
    pages.append({"page": ti + 1, "title": title, "cells": data})

json.dump(pages, open(out, "w", encoding="utf-8"), ensure_ascii=False)
print("pages", len(pages), "cells", sum(len(p["cells"]) for p in pages))
