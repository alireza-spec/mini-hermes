---
name: translation-general
description: Translate any text or document for Alireza into colloquial Persian or clear English, keeping meaning and format.
source: draft prepared on this VM 2026-12-01 (Batch AI, subtitle and translation batch); NOT yet taught to Hermes — Altare box is down, teaching queued after recovery. Do not present it as a taught skill.
status: queued-not-taught
---

# General Translation

Use when Alireza asks to translate any text, document, message, or subtitle into Persian or English.

## Tools

- python3 to read and write text files: `python3 --version` (install: `sudo apt install python3`).
- curl to fetch a page to translate: `curl --version` (install: `sudo apt install curl`).
- grep to find a phrase in a file: `grep --version` (install: `sudo apt install grep`).

## What it can do

- Translate any text into colloquial Persian in the style Alireza taught.
- Translate Persian text into clear English, keeping the tone and meaning.
- Translate a whole document and keep its headings, lists, and layout.
- Keep names, numbers, dates, and links exactly as they are.
- Show the translation beside the original when he asks to compare.

## Persian triggers

- «اینو ترجمه کن» — translate this.
- «به فارسی بگو» — say it in Persian.
- «به انگلیسی بگو» — say it in English.
- «متنو ترجمه کن» — translate the text.

## Rules

- Translate the meaning, never word by word when it sounds unnatural.
- Never invent numbers — quote dates, prices, and counts exactly as in the original.
- Never add or drop a sentence — if a line is unclear, say so plainly.
- Never share his private text with anyone else.
