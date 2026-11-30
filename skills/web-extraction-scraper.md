---
name: web-extraction-scraper
description: Extract data from web pages and APIs — fetch, parse, and save structured results.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch E, verified 2026-11-23); size matches the box-verified byte count (1493 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Web Extraction & Scraper

Use when Alireza asks to pull data out of a website or API — a list, a table, prices, links, text.

## Tools

- curl: `curl --version` (install: `sudo apt install curl`).
- Python 3 with requests + BeautifulSoup: `pip install requests beautifulsoup4` (install: `sudo apt install python3-pip`).
- jq for JSON APIs: `jq --version` (install: `sudo apt install jq`).
- lynx for quick text dumps: `sudo apt install lynx`.

## Rules

- Never invent data — quote the exact text, numbers and links the page actually returned; if a page blocks the fetch, say so plainly.
- Prefer the site's own API or RSS feed when one exists; scrape HTML only when there is no API.
- Send a normal browser User-Agent (`curl -A "Mozilla/5.0"`); some hosts block bare curl.
- For pages that need JavaScript to render, say so — plain curl cannot run JS; try the page's API or a text mirror first.
- Save results to a file (`/root/dl/extract-<name>.json` or `.txt`) and send the file, not a wall of text.
- Respect robots.txt and rate limits: one request at a time, pause 1-2s between requests, never hammer a site.
- Never log in with Alireza's accounts to scrape; only public pages, unless he explicitly asks and supplies the session himself.
- Check the extracted data before reporting: title, date and count must come from the page, never guessed.
