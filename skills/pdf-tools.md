---
name: pdf-tools
description: Merge several PDFs into one, split a PDF by page or page range, and compress a PDF — directly with pypdf/qpdf, no browser.
source: new skill written on this VM 2026-12-02 (Mini-Hermes v6.4 JUDGMENT — user catch-all order 2026-12-02 00:21: teach it whatever comes to mind). Merge/split also exist in the JellyKit native leg (jellykit-tools skill, pypdf) and compress only via its browser leg — this skill is the direct, no-browser path with real qpdf compression. pypdf + qpdf were prepared in setup-media-tools.sh / scripts/install-extra-tools.sh.
status: new-judgment
---

# PDF Tools

Use when Alireza sends PDFs and asks to join them, take pages out, or make the file smaller.

## Tools

- Merge/split: pypdf (`PdfWriter.append`, `PdfReader` pages) — install: `pip install pypdf` (already in setup-media-tools.sh).
- Compress: `qpdf --compress-streams=y --object-streams=generate in.pdf out.pdf` (install: `sudo apt install qpdf`).

## What it can do

- Merge several PDFs into one, in the order he gives, and report the real page count.
- Split a PDF: one file per page, or one file for a page range like 3-5.
- Compress a PDF and report the real size before and after — never claim a saving that did not happen.

## Rules

- Merge/split/compress with the real tools — never rebuild a PDF from guessed text.
- Every output is verified on disk (page count for merge/split, byte size for compress) before it is sent.
- If a PDF is encrypted or broken, say so plainly instead of handing back an empty file.
- Compression of an already-compressed PDF may save almost nothing — report the real numbers, even when the saving is zero.
