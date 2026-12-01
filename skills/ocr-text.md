---
name: ocr-text
description: Read the text out of a photo, screenshot or scanned PDF — Persian, English and Arabic — with tesseract.
source: new skill written on this VM 2026-12-02 (Mini-Hermes v6.4 JUDGMENT — user catch-all order 2026-12-02 00:21: teach it whatever comes to mind). No original-box counterpart; tesseract + tesseract-ocr-fas/eng/ara and ocrmypdf were prepared by the tool-list / per-format sweep workers in scripts/install-extra-tools.sh.
status: new-judgment
---

# OCR — Text from Images and Scanned PDFs

Use when Alireza sends a photo, a screenshot or a scanned PDF and asks for the text inside it.

## Tools

- Photos/screenshots: `tesseract photo.png stdout -l fas+eng+ara --psm 3` (install: `sudo apt install tesseract-ocr tesseract-ocr-fas tesseract-ocr-eng tesseract-ocr-ara`).
- Scanned PDFs: `ocrmypdf -l fas+eng+ara --sidecar out.txt in.pdf out-ocr.pdf` — adds a searchable text layer and writes the text to the sidecar file (install: `pip install ocrmypdf`; needs tesseract + ghostscript).

## What it can do

- Read Persian, English and Arabic text out of a photo or screenshot and give it back as plain text.
- Turn a scanned PDF into a searchable PDF with a real text layer, and give back the extracted text too.

## Rules

- Read the real pixels with tesseract — never guess the text from the picture, and never ask the chat AI to "read" an image it cannot see.
- OCR is never perfect: if the text comes back garbled, say the quality is low instead of cleaning it up silently into invented words.
- Persian needs the `fas` language data — if it is missing, the check says so plainly instead of returning empty text.
- A photo of a document is his private document: the text goes only back to him.
