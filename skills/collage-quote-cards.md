---
name: collage-quote-cards
description: Make photo collages and Persian quote cards — grids, square post size, story size — with correct RTL text.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch G, verified 2026-11-24); size matches the box-verified byte count (1975 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Collage + Persian Quote Cards

Use when Alireza asks for a collage of photos, or a quote card — a Persian sentence on a nice background, for a post or a story.

## Tools

- ImageMagick for grids: `convert --version` (install: `sudo apt install imagemagick`).
- Pillow + Raqm for Persian text: `pip install pillow` (install: `sudo apt install libraqm0 fonts-noto-core fonts-vazirmatn`).

## How

- Collage grid (2x2, 1080x1080): `montage photo1.jpg photo2.jpg photo3.jpg photo4.jpg -tile 2x2 -geometry 540x540+4+4 -background white collage.jpg` — adjust tile and geometry for 3x3 or a single row.
- Quote card: build with Pillow — solid or gradient background (1080x1080 for a post, 1080x1920 for a story), Persian text centered with Raqm (Noto Naskh Arabic Bold or Vazirmatn, direction='rtl', language='fa'), wrap long quotes to 2–3 lines, his handle small once at the bottom.
- Quote over a photo: darken the photo first (ImageMagick `-brightness-contrast -20x0` or a semi-transparent black overlay in Pillow) so white text stays readable, then draw the text.
- If he sends the quote as a voice note or a photo of text, transcribe/read it first and confirm the exact words before making the card.

## Rules

- Persian text: NEVER render it with a tool that cannot shape RTL — always Pillow + Raqm. Check the card before sending: letters must join correctly.
- Work on copies in /root/dl/ — never overwrite the originals he sent.
- Never invent numbers — read the photo sizes with `identify` first and quote the exact output.
- Files from Telegram must be under 20 MB; bigger files come via link — download the link first, edit, then send back the same way (Telegram if under 20 MB, otherwise a download link).
- Send the finished image back in the chat; name it clearly (collage or quote + size).
