#!/usr/bin/env python3
# docstool.py — Mini-Hermes v3 document tool (real work, not claims).
# Commands (JSON on stdout, always):
#   create docx|xlsx|pptx|pdf <out> [--title T] [--lines L1 L2 ...]
#   edit   docx <file> --append "line" | --replace OLD NEW
#   edit   xlsx <file> --set CELL VALUE
#   edit   pptx <file> --append "line"
#   info   <file>            -> kind, pages/sheets/slides, size
#   search <file> <query>    -> matching lines/rows with counts
#   convert <file> <out>     -> via LibreOffice headless (soffice);
#                               plain refusal when soffice is missing.
#   make-pdf <out> --title T --lines ...   (pure pypdf-free: reportlab
#                               is NOT a dependency; we write a minimal
#                               PDF by hand — see write_pdf())
# Every command writes the real file first, then reports real counts
# (pages, rows, slides). Nothing is claimed before the file exists.
import json
import os
import subprocess
import sys

def out(obj):
    print(json.dumps(obj, ensure_ascii=False))
    sys.exit(0)

def err(msg):
    out({"ok": False, "error": msg})

def write_pdf(path, title, lines):
    # Minimal valid PDF (Helvetica, A4). Object indices are computed
    # explicitly: 1=Catalog, 2=Pages, 3..2+N=Page objs, 3+N=Font,
    # 4+N..3+2N=content streams. No external dependency.
    def esc(s):
        return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    pages_text = []
    cur = ["BT /F1 20 Tf 50 800 Td (%s) Tj ET" % esc(title)]
    y = 770
    for ln in lines:
        if y < 60:
            pages_text.append("\n".join(cur))
            cur = []
            y = 780
        cur.append("BT /F1 12 Tf 50 %d Td (%s) Tj ET" % (y, esc(ln)))
        y -= 18
    pages_text.append("\n".join(cur))
    n = len(pages_text)
    font_idx = 3 + n
    objs = ["<< /Type /Catalog /Pages 2 0 R >>"]
    kids = " ".join("%d 0 R" % (3 + i) for i in range(n))
    objs.append("<< /Type /Pages /Kids [%s] /Count %d >>" % (kids, n))
    for i in range(n):
        objs.append("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
                    "/Resources << /Font << /F1 %d 0 R >> >> /Contents %d 0 R >>"
                    % (font_idx, 4 + n + i))
    objs.append("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    for i, ptxt in enumerate(pages_text):
        objs.append("<< /Length %d >>\nstream\n%s\nendstream" % (len(ptxt.encode()), ptxt))
    data = b"%PDF-1.4\n"
    offsets = []
    for i, o in enumerate(objs):
        offsets.append(len(data))
        data += ("%d 0 obj\n%s\nendobj\n" % (i + 1, o)).encode()
    xref = len(data)
    data += ("xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)).encode()
    for off in offsets:
        data += ("%010d 00000 n \n" % off).encode()
    data += ("trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n"
             % (len(objs) + 1, xref)).encode()
    with open(path, "wb") as f:
        f.write(data)
    return len(pages_text)

def main():
    if len(sys.argv) < 2:
        err("no command")
    cmd = sys.argv[1]

    if cmd == "create":
        if len(sys.argv) < 4:
            err("create needs kind and out path")
        kind, outp = sys.argv[2], sys.argv[3]
        title = ""
        lines = []
        i = 4
        while i < len(sys.argv):
            if sys.argv[i] == "--title" and i + 1 < len(sys.argv):
                title = sys.argv[i + 1]; i += 2
            elif sys.argv[i] == "--lines":
                lines = sys.argv[i + 1:]; break
            else:
                i += 1
        if kind == "docx":
            from docx import Document
            d = Document()
            if title:
                d.add_heading(title, 0)
            for ln in lines:
                d.add_paragraph(ln)
            d.save(outp)
            out({"ok": True, "kind": "docx", "path": outp, "paragraphs": len(lines) + (1 if title else 0)})
        elif kind == "xlsx":
            from openpyxl import Workbook
            wb = Workbook()
            ws = wb.active
            if title:
                ws.append([title])
            for ln in lines:
                ws.append([ln])
            wb.save(outp)
            out({"ok": True, "kind": "xlsx", "path": outp, "rows": len(lines) + (1 if title else 0), "sheets": 1})
        elif kind == "pptx":
            from pptx import Presentation
            from pptx.util import Inches
            prs = Presentation()
            slide = prs.slides.add_slide(prs.slide_layouts[1])
            slide.shapes.title.text = title or "Mini-Hermes"
            slide.placeholders[1].text = "\n".join(lines)
            prs.save(outp)
            out({"ok": True, "kind": "pptx", "path": outp, "slides": 1})
        elif kind == "pdf":
            pages = write_pdf(outp, title or "Mini-Hermes", lines)
            out({"ok": True, "kind": "pdf", "path": outp, "pages": pages})
        else:
            err("unknown kind: %s" % kind)

    elif cmd == "edit":
        if len(sys.argv) < 4:
            err("edit needs kind and file")
        kind, fp = sys.argv[2], sys.argv[3]
        rest = sys.argv[4:]
        if kind == "docx":
            from docx import Document
            d = Document(fp)
            changed = 0
            if rest and rest[0] == "--append" and len(rest) > 1:
                d.add_paragraph(rest[1]); changed = 1
            elif rest and rest[0] == "--replace" and len(rest) > 2:
                old, new = rest[1], rest[2]
                for p in d.paragraphs:
                    if old in p.text:
                        p.text = p.text.replace(old, new)
                        changed += 1
            else:
                err("docx edit needs --append TEXT or --replace OLD NEW")
            d.save(fp)
            out({"ok": True, "kind": "docx", "path": fp, "paragraphs": len(d.paragraphs), "changed": changed})
        elif kind == "xlsx":
            from openpyxl import load_workbook
            wb = load_workbook(fp)
            ws = wb.active
            if rest and rest[0] == "--set" and len(rest) > 2:
                ws[rest[1]] = rest[2]
            elif rest and rest[0] == "--append" and len(rest) > 1:
                ws.append([rest[1]])
            else:
                err("xlsx edit needs --set CELL VALUE or --append TEXT")
            wb.save(fp)
            out({"ok": True, "kind": "xlsx", "path": fp, "rows": ws.max_row, "sheets": len(wb.sheetnames)})
        elif kind == "pptx":
            from pptx import Presentation
            prs = Presentation(fp)
            if rest and rest[0] == "--append" and len(rest) > 1:
                slide = prs.slides.add_slide(prs.slide_layouts[1])
                slide.shapes.title.text = "ادامه"
                slide.placeholders[1].text = rest[1]
            else:
                err("pptx edit needs --append TEXT")
            prs.save(fp)
            out({"ok": True, "kind": "pptx", "path": fp, "slides": len(prs.slides)})
        else:
            err("unknown edit kind: %s" % kind)

    elif cmd == "info":
        if len(sys.argv) < 3:
            err("info needs a file")
        fp = sys.argv[2]
        if not os.path.exists(fp):
            err("file not found: %s" % fp)
        ext = os.path.splitext(fp)[1].lower()
        size = os.path.getsize(fp)
        if ext == ".docx":
            from docx import Document
            d = Document(fp)
            out({"ok": True, "kind": "docx", "path": fp, "paragraphs": len(d.paragraphs), "bytes": size})
        elif ext == ".xlsx":
            from openpyxl import load_workbook
            wb = load_workbook(fp, data_only=True)
            ws = wb.active
            out({"ok": True, "kind": "xlsx", "path": fp, "sheets": len(wb.sheetnames), "rows": ws.max_row, "cols": ws.max_column, "bytes": size})
        elif ext == ".pptx":
            from pptx import Presentation
            prs = Presentation(fp)
            out({"ok": True, "kind": "pptx", "path": fp, "slides": len(prs.slides), "bytes": size})
        elif ext == ".pdf":
            from pypdf import PdfReader
            r = PdfReader(fp)
            out({"ok": True, "kind": "pdf", "path": fp, "pages": len(r.pages), "bytes": size})
        elif ext in (".txt", ".md"):
            with open(fp, encoding="utf-8", errors="ignore") as f:
                lines = f.readlines()
            out({"ok": True, "kind": "text", "path": fp, "lines": len(lines), "bytes": size})
        else:
            out({"ok": True, "kind": "unknown", "path": fp, "bytes": size})

    elif cmd == "search":
        if len(sys.argv) < 4:
            err("search needs a file and a query")
        fp, q = sys.argv[2], sys.argv[3]
        ext = os.path.splitext(fp)[1].lower()
        hits = []
        if ext == ".docx":
            from docx import Document
            d = Document(fp)
            for i, p in enumerate(d.paragraphs):
                if q in p.text:
                    hits.append({"where": "paragraph %d" % (i + 1), "text": p.text[:200]})
        elif ext == ".xlsx":
            from openpyxl import load_workbook
            wb = load_workbook(fp, data_only=True)
            for ws in wb.worksheets:
                for row in ws.iter_rows(values_only=True):
                    for c in row:
                        if c is not None and q in str(c):
                            hits.append({"where": "sheet %s" % ws.title, "text": str(c)[:200]})
        elif ext == ".pptx":
            from pptx import Presentation
            prs = Presentation(fp)
            for i, s in enumerate(prs.slides):
                for sh in s.shapes:
                    if sh.has_text_frame and q in sh.text:
                        hits.append({"where": "slide %d" % (i + 1), "text": sh.text[:200]})
        elif ext == ".pdf":
            from pypdf import PdfReader
            r = PdfReader(fp)
            for i, pg in enumerate(r.pages):
                t = pg.extract_text() or ""
                if q in t:
                    hits.append({"where": "page %d" % (i + 1), "text": t[:200]})
        elif ext in (".txt", ".md"):
            with open(fp, encoding="utf-8", errors="ignore") as f:
                for i, ln in enumerate(f):
                    if q in ln:
                        hits.append({"where": "line %d" % (i + 1), "text": ln.strip()[:200]})
        else:
            err("search not supported for %s" % ext)
        out({"ok": True, "kind": "search", "path": fp, "query": q, "matches": len(hits), "hits": hits[:10]})

    elif cmd == "extract":
        # Full text extraction (for summarize + verify-after-edit):
        # docx paragraphs (+ table cells), xlsx all sheets, pptx all
        # shapes, pdf pages via pypdf, txt/md lines. Capped at 500 lines.
        if len(sys.argv) < 3:
            err("extract needs a file")
        fp = sys.argv[2]
        if not os.path.exists(fp):
            err("file not found: %s" % fp)
        ext = os.path.splitext(fp)[1].lower()
        lines = []
        if ext == ".docx":
            from docx import Document
            d = Document(fp)
            lines = [p.text for p in d.paragraphs if p.text.strip()]
            for t in d.tables:
                for row in t.rows:
                    for cell in row.cells:
                        if cell.text.strip():
                            lines.append(cell.text)
        elif ext == ".xlsx":
            from openpyxl import load_workbook
            wb = load_workbook(fp, data_only=True)
            for ws in wb.worksheets:
                for row in ws.iter_rows(values_only=True):
                    vals = [str(c) for c in row if c is not None and str(c).strip()]
                    if vals:
                        lines.append(" | ".join(vals))
        elif ext == ".pptx":
            from pptx import Presentation
            prs = Presentation(fp)
            for i, s in enumerate(prs.slides):
                for sh in s.shapes:
                    if sh.has_text_frame and sh.text.strip():
                        lines.append("slide %d: %s" % (i + 1, sh.text))
        elif ext == ".pdf":
            from pypdf import PdfReader
            r = PdfReader(fp)
            for i, pg in enumerate(r.pages):
                t = (pg.extract_text() or "").strip()
                if t:
                    lines.append("page %d: %s" % (i + 1, t))
        elif ext in (".txt", ".md"):
            with open(fp, encoding="utf-8", errors="ignore") as f:
                lines = [ln.rstrip("\n") for ln in f if ln.strip()]
        else:
            err("extract not supported for %s" % ext)
        out({"ok": True, "kind": "extract", "path": fp, "lines": lines[:500], "count": len(lines)})

    elif cmd == "compress":
        # Re-zip an Office file (docx/xlsx/pptx are ZIPs) with
        # deflate level 9 and drop nothing: the result must still open
        # (the caller verifies with `info` afterwards). Reports real
        # before/after bytes — a file that is already maximally
        # compressed reports saved=0 honestly, never a fake saving.
        # PDF is NOT compressed here: it needs Ghostscript/qpdf, which
        # are not installed — that is refused plainly, not faked.
        if len(sys.argv) < 4:
            err("compress needs a file and an out path")
        fp, outp = sys.argv[2], sys.argv[3]
        if not os.path.exists(fp):
            err("file not found: %s" % fp)
        ext = os.path.splitext(fp)[1].lower()
        if ext not in (".docx", ".xlsx", ".pptx"):
            err("compress supports docx/xlsx/pptx only — PDF needs Ghostscript (not installed).")
        import zipfile
        before = os.path.getsize(fp)
        tmp = outp + ".tmp-zip"
        with zipfile.ZipFile(fp, "r") as zin:
            with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zout:
                for item in zin.infolist():
                    zout.writestr(item, zin.read(item.filename))
        os.replace(tmp, outp)
        after = os.path.getsize(outp)
        out({"ok": True, "kind": "compress", "path": outp, "from_bytes": before,
             "to_bytes": after, "saved_bytes": before - after,
             "ratio_pct": round(100.0 * (before - after) / before, 1) if before else 0})

    elif cmd == "convert":
        if len(sys.argv) < 4:
            err("convert needs a file and an out path")
        fp, outp = sys.argv[2], sys.argv[3]
        r = subprocess.run(["which", "soffice"], capture_output=True, text=True)
        if r.returncode != 0:
            err("LibreOffice (soffice) نصب نیست؛ تبدیل ممکن نیست. با setup-media-tools.sh نصبش کن.")
        outdir = os.path.dirname(os.path.abspath(outp)) or "."
        r = subprocess.run(["soffice", "--headless", "--convert-to",
                            os.path.splitext(outp)[1][1:], "--outdir", outdir, fp],
                           capture_output=True, text=True, timeout=120)
        made = os.path.join(outdir, os.path.splitext(os.path.basename(fp))[0] + os.path.splitext(outp)[1])
        if os.path.exists(made):
            if made != outp:
                os.replace(made, outp)
            out({"ok": True, "kind": "convert", "from": fp, "to": outp, "bytes": os.path.getsize(outp)})
        else:
            err("LibreOffice تبدیل نکرد: %s" % (r.stderr.strip()[-300:] or r.stdout.strip()[-300:]))

    else:
        err("unknown command: %s" % cmd)

if __name__ == "__main__":
    main()
