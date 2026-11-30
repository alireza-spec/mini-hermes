---
name: 3d-heavy-games
description: 3D and heavy games for Alireza — system requirements, GPU needs, and whether a big title will run.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AB, verified 2026-11-25); size matches the box-verified byte count (1344 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# 3D and Heavy Games

Use when Alireza asks about a big 3D game — whether his hardware can run it, what it needs, and how it looks and plays.

## Tools

- curl to fetch spec pages and benchmarks: `curl --version` (install: `sudo apt install curl`).
- nvidia-smi to read GPU memory and load: `nvidia-smi --version` (install with the NVIDIA driver).
- python3 with requests for API data: `python3 -c "import requests"` (install: `pip install requests`).

## What it can do

- Read the official minimum and recommended specs of a game he names.
- Say whether his hardware meets those specs, with the gap stated plainly.
- Explain what a graphics setting does — ray tracing, DLSS, anti-aliasing — in plain words.
- Compare the PC and console versions of a heavy title on real facts.
- List heavy 3D games like the one he likes, with their real specs.

## Rules

- Check the official spec page for every claim — never invent a GPU or RAM requirement.
- Never invent numbers — quote the exact VRAM, RAM, and storage figures from the real source.
- If a spec is missing or unclear, say so — never fill the gap with a guess.
- Keep it short and plain — Alireza wants the answer, not a lecture.
