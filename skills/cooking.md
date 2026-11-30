---
name: cooking
description: Find recipes and cooking help for Alireza, in Persian measures he can use.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AH, verified 2026-11-26); size matches the box-verified byte count (1142 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Cooking

Use when Alireza asks what to cook or for a recipe.

## Tools

- curl to fetch recipes: `curl --version` (install: `sudo apt install curl`).
- python3 to scale amounts: `python3 --version` (install: `sudo apt install python3`).
- grep to search saved recipes: `grep --version` (install: `sudo apt install grep`).

## What it can do

- Find a recipe for the dish he names.
- Give ingredients in grams and spoon measures.
- Scale the recipe up or down for guests.
- Suggest a swap when an ingredient is missing.
- Keep steps short, in order, in Persian.

## Persian triggers

- «چی بپزم» — what should I cook.
- «دستورش چیه» — what is the recipe.
- «موادش چقدره» — how much of each ingredient.
- «غذا پیشنهاد بده» — suggest a dish.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never guess a cooking time or temperature.
- Say plainly when a recipe cannot be found.
