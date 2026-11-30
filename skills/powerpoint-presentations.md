---
name: powerpoint-presentations
description: Create, edit, and convert PowerPoint presentations — simple slides with Persian RTL care — using python-pptx and LibreOffice.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch I, verified 2026-11-24); size matches the box-verified byte count (1908 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# PowerPoint Presentations

Use when Alireza asks for a presentation — make slides, edit ones he sends, or convert them to PDF or images.

## Tools

- python-pptx: `python3 -c "import pptx"` (install: `pip install python-pptx`).
- LibreOffice headless for conversion and rendering: `soffice --version` (install: `sudo apt install libreoffice-impress poppler-utils`).
- Pillow for slide images: `pip install pillow`.

## What it can do

- Create a .pptx: title slide, bullet slides, an image slide — keep slides simple (one title, a few bullets, one picture).
- Edit a .pptx he sends: change text, add a slide, swap an image, fix the order.
- Convert: .pptx to PDF (`soffice --headless --convert-to pdf file.pptx`), then PDF pages to PNGs (`pdftoppm -png file.pdf slide`) so he can see each slide as a picture.
- Extract: text and images out of a .pptx he sends.

## Rules

- There is no real MS Office on this Linux box — work goes through libraries (python-pptx + LibreOffice). Text and images stay correct, but fancy complex formatting may not survive perfectly — say so when it matters.
- Persian RTL needs care: set right-to-left text in Persian text boxes, and render the slides to images to check them before sending.
- Work on a copy in /root/dl/ — never overwrite the original he sent.
- Never invent numbers — read the real content (slide count, titles) from the file first and quote the exact output.
- Files from Telegram must be under 20 MB; bigger files come via link — download the link first, edit, then send back the same way (Telegram if under 20 MB, otherwise a download link).
- Send the finished file back in the chat; name it clearly. If he asks for slide pictures, send the rendered PNGs.
