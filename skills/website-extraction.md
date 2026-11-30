---
name: website-extraction
description: Extract content from a website for Alireza — pull text, links, and lists from a page.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AF, verified 2026-11-25); size matches the box-verified byte count (1292 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Website Extraction

Use when Alireza asks to pull text, links, or a list out of a website page.

## Tools

- curl to fetch the page: `curl --version` (install: `sudo apt install curl`).
- python3 with requests and BeautifulSoup: `python3 -c "import bs4"` (install: `pip install requests beautifulsoup4`).
- jq to read JSON data: `jq --version` (install: `sudo apt install jq`).

## What it can do

- Pull the text of a page into a clean file.
- List all links on a page with their titles.
- Extract a table or a list of items from a page.
- Save the result as a file he can open.
- Check the page again later and report what changed.

## Persian triggers

- «از سایت بکش بیرون» — extract from the site.
- «متن صفحه رو بگیر» — get the page text.
- «لینک‌های صفحه» — page links.
- «استخراج سایت» — site extraction.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never guess a link or a file path — check it exists first.
- Respect the site — fetch each page once and do not hammer it.
