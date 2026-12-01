---
name: crypto-trading
description: Live crypto prices, charts, technical analysis, portfolio tracking and exchange market data for Alireza — real data only, no trading without an exchange API key.
source: new Mini-Hermes skill, built on this VM 2026-12-01 (user order 23:50 «ترید و تحلیل و ابزارهای لازم ارزهای دیجیتال هم نصب کن»); no original-box counterpart — the original Hermes had no crypto skill.
status: new-mini-only
---

# Crypto Trading

Use when Alireza asks about cryptocurrency prices, charts, analysis, his holdings, or exchanges.

## Tools

- Live prices: CoinGecko free API first, CoinPaprika second, Kraken public API third — all keyless (`crypto.js → getCryptoPrice`).
- Price history + indicators: CoinGecko market_chart, RSI / MACD / moving averages computed in pure JS (`crypto.js → analyzeCrypto`).
- Chart image: matplotlib via `cryptochart.py` — drawn only from fetched closes.
- Portfolio: local JSON file `crypto-portfolio.local.json` (`crypto.js → portfolioValue`).
- Exchange market data: ccxt, public endpoints only, no keys (`crypto-ccxt.py`).
- curl to check a price source by hand: `curl --version` (install: `sudo apt install curl`).

## What it can do

- Fetch the live price of a coin (BTC, ETH, …) in USD, with 24h change and the source named.
- Draw a price chart and compute RSI, MACD, moving averages and trend from real fetched history.
- Track a holdings portfolio and value it at live prices only.
- Read public ticker / order-book data from an exchange via ccxt (default Kraken — Binance is geo-blocked from this network, HTTP 451).
- Say plainly when a price or analysis cannot be fetched.

## What it CANNOT do

- Place a trade, buy or sell: that needs an exchange API key, and no key is wired. If he asks to trade, say plainly that no exchange key is connected and ask him to provide one through the bot's secure credential flow — never pretend a trade happened.
- Give buy/sell advice: indicator readings are readings, not recommendations.

## Persian triggers

- «بیت‌کوین چنده» — how much is bitcoin.
- «قیمت اتریوم» — ethereum price.
- «تحلیل بیت‌کوین» — analyse bitcoin.
- «سبد من» — my portfolio.
- «ارز دیجیتال» — cryptocurrency.

## Rules

- HONESTY RULE (user order 2026-12-01 00:08 — «الکی چیزی نگن که کاری انجام داده درحالی که انجام نداده یا ثابت نکرده»): never say something was done when it was not done or not proven. Every price, analysis and portfolio value carries its verification evidence in the reply — what source, at what Tehran time, and exactly what was checked (e.g. «CoinGecko simple/price returned 60,487 USD for bitcoin — live fetch»). A claim without that evidence is not said.
- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact fetched price and name its source and time.
- Never guess a price — if every source fails, say which sources failed and why.
- Binance answers HTTP 451 (geo-block) from this network — it is not a price source here; use CoinGecko / CoinPaprika / Kraken.
- A portfolio total counts only holdings whose live price was fetched; an unpriced holding is listed with its error, never guessed into the total.
