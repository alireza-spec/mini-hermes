---
name: qr-codes
description: Make a QR code PNG from any text or link, and read a QR code or barcode back out of a photo.
source: new skill written on this VM 2026-12-02 (Mini-Hermes v6.4 JUDGMENT — user catch-all order 2026-12-02 00:21: teach it whatever comes to mind). No original-box counterpart; the tools (qrencode, zbar-tools) were prepared by the per-format sweep worker in scripts/install-extra-tools.sh.
status: new-judgment
---

# QR Codes

Use when Alireza asks for a QR code, or sends a photo with a QR code / barcode and asks what is in it.

## Tools

- Make: `qrencode -o out.png -s 8 "<text>"` (install: `sudo apt install qrencode`).
- Read: `zbarimg --raw -q photo.jpg` (install: `sudo apt install zbar-tools`).

## What it can do

- Make a QR PNG from any text or link — a URL, a Wi-Fi password, a phone number, plain text.
- Read a QR code or a barcode out of a photo he sends and give back the exact text inside it.

## Rules

- Make the real QR with qrencode — never draw a fake QR or guess what a QR contains.
- If no QR or barcode is found in the photo, say so plainly — never invent the text.
- The QR content is exactly the text he gave; do not add tracking or shorten the link first.
- A QR that holds a secret (a password, a token) is still just an image — never send it anywhere but back to him.
