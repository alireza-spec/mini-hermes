#!/usr/bin/env python3
# chartstool.py — Mini-Hermes v3 data analysis + charts.
# Commands (JSON on stdout, always):
#   stats <csv-file> [--col NAME]   -> rows, columns, numeric summary
#                                     (count, min, max, mean, median)
#   chart <csv-file> --col NAME --out <png> [--title T] [--kind bar|line]
#                                     -> matplotlib chart (real PNG)
#   top <csv-file> --col NAME [--n 10] -> most frequent values
# Uses Python stdlib for stats; matplotlib only for the chart itself
# (installed by setup-media-tools.sh). Nothing is claimed before the
# PNG exists on disk.
import csv
import json
import sys

def out(obj):
    print(json.dumps(obj, ensure_ascii=False))
    sys.exit(0)

def err(msg):
    out({"ok": False, "error": msg})

def read_csv(path):
    with open(path, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    return rows

def nums(rows, col):
    vals = []
    for r in rows:
        v = (r.get(col) or "").strip().replace(",", "")
        try:
            vals.append(float(v))
        except ValueError:
            pass
    return vals

def main():
    if len(sys.argv) < 3:
        err("usage: chartstool.py stats|chart|top <csv> ...")
    cmd, fp = sys.argv[1], sys.argv[2]
    args = sys.argv[3:]
    opts = {}
    i = 0
    while i < len(args):
        if args[i].startswith("--") and i + 1 < len(args):
            opts[args[i][2:]] = args[i + 1]
            i += 2
        else:
            i += 1
    try:
        rows = read_csv(fp)
    except Exception as e:
        err("CSV خوانده نشد: %s" % e)
    if not rows:
        err("CSV خالی است.")

    if cmd == "stats":
        # Default column: the first column with numeric values (not
        # blindly the first column — a name column has no mean).
        col = opts.get("col")
        if not col:
            col = next((c for c in rows[0].keys() if nums(rows, c)), list(rows[0].keys())[0])
        vals = nums(rows, col)
        if not vals:
            out({"ok": True, "kind": "stats", "rows": len(rows), "columns": list(rows[0].keys()), "col": col, "numeric": 0})
        vals.sort()
        n = len(vals)
        mean = sum(vals) / n
        median = vals[n // 2] if n % 2 else (vals[n // 2 - 1] + vals[n // 2]) / 2
        out({"ok": True, "kind": "stats", "rows": len(rows), "columns": list(rows[0].keys()),
             "col": col, "numeric": n, "min": vals[0], "max": vals[-1],
             "mean": round(mean, 2), "median": median})
    elif cmd == "top":
        col = opts.get("col") or list(rows[0].keys())[0]
        n = int(opts.get("n", 10))
        counts = {}
        for r in rows:
            v = (r.get(col) or "").strip()
            if v:
                counts[v] = counts.get(v, 0) + 1
        top = sorted(counts.items(), key=lambda kv: -kv[1])[:n]
        out({"ok": True, "kind": "top", "col": col, "top": [{"value": k, "count": v} for k, v in top]})
    elif cmd == "chart":
        col = opts.get("col")
        outp = opts.get("out")
        if not col or not outp:
            err("chart needs --col NAME --out FILE.png")
        try:
            import matplotlib
            matplotlib.use("Agg")
            import matplotlib.pyplot as plt
        except Exception as e:
            err("matplotlib نصب نیست: %s" % e)
        vals = nums(rows, col)
        kind = opts.get("kind", "bar")
        title = opts.get("title") or col
        plt.figure(figsize=(10, 6))
        if kind == "line":
            plt.plot(vals, marker="o")
        else:
            plt.bar(range(len(vals)), vals)
        plt.title(title)
        plt.xlabel("row")
        plt.ylabel(col)
        plt.tight_layout()
        plt.savefig(outp, dpi=120)
        import os
        if not os.path.exists(outp):
            err("نمودار ساخته نشد.")
        out({"ok": True, "kind": "chart", "path": outp, "points": len(vals), "bytes": os.path.getsize(outp)})
    else:
        err("unknown command: %s" % cmd)

if __name__ == "__main__":
    main()
