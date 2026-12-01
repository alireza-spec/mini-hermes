#!/usr/bin/env python3
"""cryptochart.py — draw a crypto price chart PNG from fetched closes.

Usage: python3 cryptochart.py <closes.json> --out <file.png> [--title SYMBOL]
closes.json: [[epoch_ms, price], ...] — written by crypto.js from data
ACTUALLY fetched by getCryptoHistory. Never from invented numbers.

matplotlib is already installed by the DOC-LIBS section of
setup-media-tools.sh (0 MB new for the crypto section). Title/labels
are Latin only (DejaVu has no Persian glyphs; the bot adds the Persian
caption itself). Prints one JSON line: {"ok": true, "out": ...}.
"""
import argparse
import json
import sys
from datetime import datetime, timezone

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data")
    ap.add_argument("--out", required=True)
    ap.add_argument("--title", default="Crypto price")
    args = ap.parse_args()

    try:
        with open(args.data, encoding="utf-8") as f:
            raw = json.load(f)
    except Exception as e:
        print(json.dumps({"ok": False, "error": f"cannot read closes: {e}"}))
        return 1

    pts = []
    for p in raw:
        try:
            if isinstance(p, dict):
                t, v = p["t"], p["price"]
            else:
                t, v = p[0], p[1]
            t = float(t)
            v = float(v)
            if v > 0:
                pts.append((t, v))
        except (TypeError, ValueError, KeyError):
            continue
    pts.sort()
    if len(pts) < 2:
        print(json.dumps({"ok": False, "error": "need at least 2 price points"}))
        return 1

    dates = [datetime.fromtimestamp(t / 1000, tz=timezone.utc) for t, _ in pts]
    vals = [v for _, v in pts]

    fig, ax = plt.subplots(figsize=(10, 5))
    ax.plot(dates, vals, linewidth=1.5)
    ax.fill_between(dates, vals, min(vals) * 0.999, alpha=0.08)
    ax.set_title(args.title, fontsize=13)
    ax.set_ylabel("USD", fontsize=10)
    ax.grid(True, alpha=0.3)
    fig.autofmt_xdate()
    fig.tight_layout()
    fig.savefig(args.out, dpi=120)
    print(json.dumps({"ok": True, "out": args.out, "points": len(pts)}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
