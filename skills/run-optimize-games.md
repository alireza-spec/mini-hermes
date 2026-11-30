---
name: run-optimize-games
description: Run and optimize games for Alireza — FPS, settings, and hardware tweaks that make a game play smoothly.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AB, verified 2026-11-25); size matches the box-verified byte count (1329 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Run and Optimize Games

Use when Alireza asks how to run a game well — higher FPS, smoother play, or the right settings for his hardware.

## Tools

- nvidia-smi to read GPU load and memory: `nvidia-smi --version` (install with the NVIDIA driver).
- glxinfo to read the graphics setup: `glxinfo -B` (install: `sudo apt install mesa-utils`).
- htop to watch CPU and RAM while a game runs: `htop --version` (install: `sudo apt install htop`).

## What it can do

- Explain which settings matter most for FPS — resolution, shadows, textures — in plain words.
- Suggest settings for a game on the hardware he names, with the trade-off stated.
- Read a real benchmark or spec page and say whether a game will run well.
- Walk through a fix for stutter, lag, or crashes, one step at a time.
- Compare two hardware options for the games he plays.

## Rules

- Check a real benchmark or spec page for every claim — never invent an FPS number.
- Never invent numbers — quote the exact FPS, RAM, and VRAM figures from the real source.
- If a tweak risks stability, say so first — never hide the risk.
- Keep it short and plain — Alireza wants the answer, not a lecture.
