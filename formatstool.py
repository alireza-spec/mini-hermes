#!/usr/bin/env python3
# formatstool.py — Mini-Hermes per-format sweep (2026-12-02).
# JSON on stdout, always. Ops are one per format family; each op
# imports its library lazily and refuses plainly (ok:false) when the
# library is not installed — never a fake result. Mirrors docstool.py.
#   pdf-text <file> | pdf-tables <file> | pdf-docx <file> <out>
#   epub-info <file> | epub-text <file>
#   font-info <file> | font-subset <file> <out> --text T
#   model-info <file> | model-convert <file> <out>
#   xls-read <file> | odf-text <file> | docx-html <file> <out>
#   midi-info <file> | djvu-text <file> | torrent-info <file>
#   apk-info <file> | iso-list <file> | sqlite-info <file>
#   html-pdf <file> <out> | csv-query <file> <sql>
import json
import os
import subprocess
import sys


def out(obj):
    print(json.dumps(obj, ensure_ascii=False))
    sys.exit(0)


def err(msg):
    out({"ok": False, "error": msg})


def need_file(p):
    if not p or not os.path.isfile(p):
        err("file not found: %s" % (p or ""))
    return p


def cap_text(t, n=100000):
    t = (t or "")
    return t if len(t) <= n else t[:n]


def pdf_text(path):
    try:
        import fitz
    except ImportError:
        err("pymupdf is not installed; PDF text cannot be read")
    doc = fitz.open(path)
    pages = []
    for i, page in enumerate(doc):
        pages.append(page.get_text())
    text = "\n".join(pages)
    out({"ok": True, "kind": "pdf-text", "pages": len(doc),
         "chars": len(text), "text": cap_text(text)})


def pdf_tables(path):
    try:
        import camelot
    except ImportError:
        err("camelot-py is not installed; PDF tables cannot be read")
    try:
        tables = camelot.read_pdf(path, pages="1-3", flavor="lattice")
        if not tables:
            tables = camelot.read_pdf(path, pages="1-3", flavor="stream")
    except Exception as e:
        err("table extraction failed: %s" % str(e)[:200])
    rows = []
    for t in tables:
        rows.append({"page": t.page, "rows": len(t.df),
                     "cols": len(t.df.columns),
                     "data": t.df.values.tolist()[:20]})
    out({"ok": True, "kind": "pdf-tables", "tables": len(rows),
         "tables_data": rows})


def pdf_docx(path, outp):
    try:
        from pdf2docx import Converter
    except ImportError:
        err("pdf2docx is not installed; PDF->docx cannot be done")
    cv = Converter(path)
    cv.convert(outp)
    cv.close()
    out({"ok": True, "kind": "pdf-docx", "path": outp,
         "bytes": os.path.getsize(outp)})


def epub_info(path):
    try:
        from ebooklib import epub
    except ImportError:
        err("ebooklib is not installed; EPUB cannot be read")
    book = epub.read_epub(path)
    title = book.get_metadata("DC", "title")
    author = book.get_metadata("DC", "creator")
    lang = book.get_metadata("DC", "language")
    items = list(book.get_items())
    docs = [i for i in items if i.get_type() == 9]
    out({"ok": True, "kind": "epub-info",
         "title": title[0][0] if title else None,
         "author": author[0][0] if author else None,
         "language": lang[0][0] if lang else None,
         "documents": len(docs), "items": len(items)})


def epub_text(path):
    try:
        from ebooklib import epub
    except ImportError:
        err("ebooklib is not installed; EPUB cannot be read")
    book = epub.read_epub(path)
    import re
    parts = []
    for item in book.get_items():
        if item.get_type() != 9:
            continue
        html = item.get_content().decode("utf-8", "ignore")
        text = re.sub(r"<[^>]+>", " ", html)
        text = re.sub(r"\s+", " ", text).strip()
        if text:
            parts.append(text)
    text = "\n\n".join(parts)
    out({"ok": True, "kind": "epub-text", "chapters": len(parts),
         "chars": len(text), "text": cap_text(text)})


def font_info(path):
    try:
        from fontTools.ttLib import TTFont
    except ImportError:
        err("fonttools is not installed; font cannot be read")
    f = TTFont(path)
    name = f["name"]
    out({"ok": True, "kind": "font-info",
         "family": name.getDebugName(1), "subfamily": name.getDebugName(2),
         "full": name.getDebugName(4), "version": name.getDebugName(5),
         "glyphs": f["maxp"].numGlyphs if "maxp" in f else None,
         "tables": sorted(f.keys()),
         "unitsPerEm": f["head"].unitsPerEm if "head" in f else None})


def font_subset(path, outp, text):
    try:
        from fontTools import subset
        from fontTools.ttLib import TTFont
    except ImportError:
        err("fonttools is not installed; font cannot be subset")
    opts = subset.Options()
    opts.text = text or "ABCabc0123"
    f = TTFont(path)
    before = f["maxp"].numGlyphs
    s = subset.Subsetter(options=opts)
    s.populate(text=opts.text)
    s.subset(f)
    f.save(outp)
    out({"ok": True, "kind": "font-subset", "path": outp,
         "glyphsBefore": before,
         "glyphsAfter": f["maxp"].numGlyphs,
         "bytes": os.path.getsize(outp)})


def model_info(path):
    try:
        import trimesh
    except ImportError:
        err("trimesh is not installed; 3D model cannot be read")
    scene = trimesh.load(path, force="scene")
    geoms = list(scene.geometry.values()) if hasattr(scene, "geometry") else [scene]
    verts = sum(len(g.vertices) for g in geoms if hasattr(g, "vertices"))
    faces = sum(len(g.faces) for g in geoms if hasattr(g, "faces"))
    bounds = None
    try:
        b = scene.bounds
        bounds = [[round(float(x), 3) for x in b[0]],
                  [round(float(x), 3) for x in b[1]]]
    except Exception:
        bounds = None
    out({"ok": True, "kind": "model-info", "meshes": len(geoms),
         "vertices": verts, "faces": faces, "bounds": bounds,
         "watertight": [bool(getattr(g, "is_watertight", None)) for g in geoms]})


def model_convert(path, outp):
    try:
        import trimesh
    except ImportError:
        err("trimesh is not installed; 3D model cannot be converted")
    scene = trimesh.load(path, force="scene")
    scene.export(outp)
    out({"ok": True, "kind": "model-convert", "path": outp,
         "bytes": os.path.getsize(outp)})


def xls_read(path):
    try:
        import xlrd
    except ImportError:
        err("xlrd is not installed; legacy .xls cannot be read")
    wb = xlrd.open_workbook(path)
    sheets = []
    for sh in wb.sheets():
        rows = []
        for r in range(min(sh.nrows, 50)):
            rows.append([str(c.value) for c in sh.row(r)][:20])
        sheets.append({"name": sh.name, "rows": sh.nrows,
                       "cols": sh.ncols, "sample": rows})
    out({"ok": True, "kind": "xls-read", "sheets": sheets})


def odf_text(path):
    try:
        from odf.opendocument import load
        from odf.text import P, H
    except ImportError:
        err("odfpy is not installed; ODF cannot be read")
    doc = load(path)
    lines = []
    for el in doc.getElementsByType(P) + doc.getElementsByType(H):
        t = "".join(str(n) for n in el.childNodes
                    if n.nodeType == n.TEXT_NODE)
        if t.strip():
            lines.append(t)
    text = "\n".join(lines)
    out({"ok": True, "kind": "odf-text", "paragraphs": len(lines),
         "chars": len(text), "text": cap_text(text)})


def docx_html(path, outp):
    try:
        import mammoth
    except ImportError:
        err("mammoth is not installed; docx->HTML cannot be done")
    with open(path, "rb") as f:
        res = mammoth.convert_to_html(f)
    html = res.value
    with open(outp, "w", encoding="utf-8") as f:
        f.write(html)
    out({"ok": True, "kind": "docx-html", "path": outp,
         "chars": len(html), "bytes": os.path.getsize(outp),
         "warnings": [str(m) for m in res.messages][:5]})


def midi_info(path):
    try:
        import mido
    except ImportError:
        err("mido is not installed; MIDI cannot be read")
    mid = mido.MidiFile(path)
    tracks = []
    for i, tr in enumerate(mid.tracks[:10]):
        notes = sum(1 for m in tr if m.type == "note_on" and m.velocity > 0)
        tracks.append({"track": i, "name": getattr(tr, "name", ""),
                       "messages": len(tr), "notes": notes})
    out({"ok": True, "kind": "midi-info", "type": mid.type,
         "ticksPerBeat": mid.ticks_per_beat, "tracks": len(mid.tracks),
         "lengthSec": round(mid.length, 1), "detail": tracks})


def djvu_text(path):
    r = subprocess.run(["djvutxt", path], capture_output=True,
                       text=True, timeout=120)
    if r.returncode != 0:
        err("djvutxt failed: %s" % (r.stderr or "unknown")[:200])
    text = r.stdout or ""
    out({"ok": True, "kind": "djvu-text", "chars": len(text),
         "text": cap_text(text)})


def torrent_info(path):
    r = subprocess.run(["transmission-show", path], capture_output=True,
                       text=True, timeout=60)
    if r.returncode != 0:
        err("transmission-show failed: %s" % (r.stderr or "unknown")[:200])
    out({"ok": True, "kind": "torrent-info", "text": cap_text(r.stdout, 5000)})


def apk_info(path):
    try:
        from androguard.misc import AnalyzeAPK
    except ImportError:
        err("androguard is not installed; APK cannot be parsed")
    a, d, dx = AnalyzeAPK(path)
    perms = a.get_permissions()
    out({"ok": True, "kind": "apk-info",
         "package": a.get_package(), "version": a.get_androidversion_name(),
         "versionCode": a.get_androidversion_code(),
         "minSdk": a.get_min_sdk_version(),
         "targetSdk": a.get_target_sdk_version(),
         "permissions": perms[:50], "permissionCount": len(perms),
         "activities": a.get_activities()[:20],
         "services": a.get_services()[:10]})


def iso_list(path):
    r = subprocess.run(["xorriso", "-osirrox", "off", "-indev", path,
                        "-find", "/", "-type", "f"],
                       capture_output=True, text=True, timeout=120)
    if r.returncode != 0:
        err("xorriso failed: %s" % (r.stderr or "unknown")[:200])
    files = [ln.strip() for ln in r.stdout.splitlines() if ln.strip()]
    out({"ok": True, "kind": "iso-list", "files": len(files),
         "sample": files[:50]})


def sqlite_info(path):
    import sqlite3
    con = sqlite3.connect("file:%s?mode=ro" % path, uri=True)
    cur = con.cursor()
    tables = []
    for (name,) in cur.execute(
            "SELECT name FROM sqlite_master WHERE type='table'"):
        try:
            n = cur.execute('SELECT COUNT(*) FROM "%s"' % name).fetchone()[0]
        except Exception:
            n = None
        tables.append({"table": name, "rows": n})
    con.close()
    out({"ok": True, "kind": "sqlite-info", "tables": tables})


def html_pdf(path, outp):
    try:
        from weasyprint import HTML
    except ImportError:
        err("weasyprint is not installed; HTML->PDF cannot be done")
    HTML(filename=path).write_pdf(outp)
    out({"ok": True, "kind": "html-pdf", "path": outp,
         "bytes": os.path.getsize(outp)})


def csv_query(path, sql):
    try:
        import duckdb
    except ImportError:
        err("duckdb is not installed; SQL over CSV cannot run")
    con = duckdb.connect()
    try:
        q = sql or "SELECT COUNT(*) AS rows FROM read_csv_auto(?)"
        if "?" in q:
            cur = con.execute(q, [path])
        else:
            cur = con.execute(q.replace("{file}", "'%s'" % path))
        cols = [d[0] for d in cur.description]
        rows = cur.fetchmany(100)
    finally:
        con.close()
    out({"ok": True, "kind": "csv-query", "columns": cols,
         "rows": [[str(v) for v in r] for r in rows],
         "rowCount": len(rows)})


def main():
    if len(sys.argv) < 2:
        err("no command")
    cmd, a = sys.argv[1], sys.argv[2:]
    if cmd == "pdf-text":
        pdf_text(need_file(a[0] if a else ""))
    elif cmd == "pdf-tables":
        pdf_tables(need_file(a[0] if a else ""))
    elif cmd == "pdf-docx":
        pdf_docx(need_file(a[0] if a else ""), a[1])
    elif cmd == "epub-info":
        epub_info(need_file(a[0] if a else ""))
    elif cmd == "epub-text":
        epub_text(need_file(a[0] if a else ""))
    elif cmd == "font-info":
        font_info(need_file(a[0] if a else ""))
    elif cmd == "font-subset":
        text = ""
        if "--text" in a:
            text = a[a.index("--text") + 1]
        font_subset(need_file(a[0] if a else ""), a[1], text)
    elif cmd == "model-info":
        model_info(need_file(a[0] if a else ""))
    elif cmd == "model-convert":
        model_convert(need_file(a[0] if a else ""), a[1])
    elif cmd == "xls-read":
        xls_read(need_file(a[0] if a else ""))
    elif cmd == "odf-text":
        odf_text(need_file(a[0] if a else ""))
    elif cmd == "docx-html":
        docx_html(need_file(a[0] if a else ""), a[1])
    elif cmd == "midi-info":
        midi_info(need_file(a[0] if a else ""))
    elif cmd == "djvu-text":
        djvu_text(need_file(a[0] if a else ""))
    elif cmd == "torrent-info":
        torrent_info(need_file(a[0] if a else ""))
    elif cmd == "apk-info":
        apk_info(need_file(a[0] if a else ""))
    elif cmd == "iso-list":
        iso_list(need_file(a[0] if a else ""))
    elif cmd == "sqlite-info":
        sqlite_info(need_file(a[0] if a else ""))
    elif cmd == "html-pdf":
        html_pdf(need_file(a[0] if a else ""), a[1])
    elif cmd == "csv-query":
        csv_query(need_file(a[0] if a else ""), a[1] if len(a) > 1 else "")
    else:
        err("unknown command: %s" % cmd)


if __name__ == "__main__":
    main()
