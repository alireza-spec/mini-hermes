---
name: game-coding
description: Game coding for Alireza — write, fix, and explain game code in Godot, Unity C#, and Python pygame.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AB, verified 2026-11-25); size matches the box-verified byte count (1328 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Game Coding

Use when Alireza asks for game code — a mechanic, a fix, or an explanation of how a piece of game code works.

## Tools

- python3 to run and test small game scripts: `python3 --version` (install: `sudo apt install python3`).
- git to fetch example projects: `git --version` (install: `sudo apt install git`).
- Godot engine for GDScript projects: `godot --version` (install from https://godotengine.org/download).

## What it can do

- Write a small mechanic — movement, jumping, shooting, scoring — in the engine he names.
- Fix a broken script and explain what was wrong, line by line.
- Explain a piece of game code in plain words, with no jargon left unexplained.
- Turn an idea into a step-by-step build plan with the code for each step.
- Compare two ways to code the same mechanic and say which is simpler.

## Rules

- Run the code before handing it over when a runner exists — never hand over untested code as working.
- Never invent numbers — quote the exact frame rates, timings, and values from a real test.
- Keep the code short and readable — Alireza reads it on his phone.
- If a library or engine version matters, name the exact version used.
