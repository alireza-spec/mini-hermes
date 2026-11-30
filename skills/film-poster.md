---
name: film-poster
description: Make a film poster — fetch the real poster art, compose title and Family Night branding, Persian text done right.
source: draft found on this VM, but NOT in the verified-130 list — status unclear (prepared but never taught, or taught without being recorded). Treat as untaught until the Altare box returns and the box copy can be checked.
status: draft-unverified-status
---

# Film Poster

Use when Alireza asks for a poster for a film or series — with a cinematic design and Family Night branding.

## Tools

- Poster art: download the official poster from TMDB's website (image.tmdb.org — public image URLs, no key) or use an image link Alireza sends. Never ask for an API key and never store one.
- Pillow + Raqm for Persian text (pre-render as PNG), ImageMagick for composition.
- Generated art (only when no official poster exists): Pollinations, free, no key — `curl "https://image.pollinations.ai/prompt/<prompt>?width=1024&height=1536&nologo=true" -o art.jpg`. Verify the file is a real image before using it.

## What it does

- Fetch the official poster art — never draw a plain box with text and call it a poster.
- Compose: poster art full-bleed, film title (Persian + English where asked), year, Family Night branding small and once, bottom corner — never crowded.
- Persian text: pre-render with Pillow/Raqm (Noto Naskh Arabic Bold, direction='rtl', language='fa'); Latin runs with DejaVu Sans Bold.
- Send the finished poster as an image file in the chat.

## Rules

- A solid-color rectangle with text is NOT a poster — if no art is available, say so plainly and ask for the art or a link instead of faking it.
- Never invent a poster: use the film's real art, or generated art clearly from the prompt he gave.
- Never invent numbers (year, rating) — check the source first and quote exact values.
- Keep Family Night branding small and once; the film is the subject.
- Verify the final image (file size + dimensions) before sending; if it looks wrong, fix it before sending, never send a broken poster.
