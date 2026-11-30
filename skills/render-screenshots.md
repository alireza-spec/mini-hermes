---
name: render-screenshots
description: Take clean screenshots of a web page or app screen for Alireza — full page or one element, phone or desktop size.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch N, verified 2026-11-24); size matches the box-verified byte count (1399 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Render Screenshots

Use when Alireza asks for a screenshot of a page, a design, or a result he can see on his phone.

## Tools

- Chromium headless for screenshots: `chromium --version` (install: `sudo apt install chromium-browser`).
- Playwright for full-page and element shots: `npx playwright --version` (install: `npm install -g playwright` then `npx playwright install chromium`).
- ImageMagick to crop or resize: `convert --version` (install: `sudo apt install imagemagick`).
- python3 + Pillow to annotate: `python3 -c "import PIL"` (install: `pip install pillow`).

## What it can do

- Screenshot any URL at desktop size or phone size, full page or just the visible part.
- Capture one element on the page by its selector, cropped tight.
- Wait for the page to finish loading before shooting, so nothing is half-drawn.
- Resize or crop the shot to the size Alireza asked for, and report the exact file.

## Rules

- Shoot the real page — never mock up a screenshot or draw a fake one.
- Wait for network idle before the shot; a half-loaded page is not a result.
- Report the exact file path, size, and dimensions from the real file.
- Never invent numbers — quote the exact dimensions and file size from the real output.
