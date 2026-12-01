#!/usr/bin/env python3
"""crypto-ccxt.py — public market data via ccxt. NO KEYS, ever.

Usage:
  python3 crypto-ccxt.py ticker    --exchange kraken --symbol BTC/USD
  python3 crypto-ccxt.py orderbook --exchange kraken --symbol BTC/USD
  python3 crypto-ccxt.py exchanges

This script takes NO api-key / secret / password argument — by
construction it cannot authenticate, so it can never place an order
or touch an account. It only reads public market data (ticker,
order book, exchange list). Any exchange that geo-blocks this
network (Binance answers HTTP 451 from this VM) fails with its
real error text, never a guessed price.

Prints one JSON line: {"ok": true, ...} or {"ok": false, "error": ...}.
"""
import argparse
import json
import sys

try:
    import ccxt
except ImportError:
    print(json.dumps({"ok": False, "error": "ccxt is not installed (pip install ccxt)"}))
    sys.exit(0)


def fail(msg):
    print(json.dumps({"ok": False, "error": str(msg)[:500]}))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("op", choices=["ticker", "orderbook", "exchanges"])
    ap.add_argument("--exchange", default="kraken")
    ap.add_argument("--symbol", default="BTC/USD")
    args = ap.parse_args()

    if args.op == "exchanges":
        print(json.dumps({"ok": True, "exchanges": sorted(ccxt.exchanges)}))
        return 0

    ex_id = args.exchange.lower()
    if ex_id not in ccxt.exchanges:
        fail(f"unknown exchange '{args.exchange}' (see `exchanges` op)")
        return 0
    try:
        ex = getattr(ccxt, ex_id)({"enableRateLimit": True})
    except Exception as e:
        fail(f"cannot build exchange '{ex_id}': {e}")
        return 0

    try:
        if args.op == "ticker":
            t = ex.fetch_ticker(args.symbol)
            print(json.dumps({
                "ok": True, "kind": "ticker", "exchange": ex_id,
                "symbol": t.get("symbol"), "last": t.get("last"),
                "bid": t.get("bid"), "ask": t.get("ask"),
                "high": t.get("high"), "low": t.get("low"),
                "volume": t.get("baseVolume"),
                "changePct": t.get("percentage"),
                "timestamp": t.get("timestamp"),
            }))
        else:
            ob = ex.fetch_order_book(args.symbol, 10)
            print(json.dumps({
                "ok": True, "kind": "orderbook", "exchange": ex_id,
                "symbol": args.symbol,
                "bids": [[float(p), float(a)] for p, a in (ob.get("bids") or [])[:5]],
                "asks": [[float(p), float(a)] for p, a in (ob.get("asks") or [])[:5]],
                "timestamp": ob.get("timestamp"),
            }))
    except Exception as e:
        fail(f"{ex_id} {args.op} {args.symbol}: {e}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
