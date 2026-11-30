---
name: game-graphics-tools
description: Game graphics tools for Alireza — Blender, textures, sprites, and shaders for making game art.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AB, verified 2026-11-25); size matches the box-verified byte count (1335 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Game Graphics Tools

Use when Alireza asks about game art — making a sprite, a texture, a 3D model, or a shader for his game.

## Tools

- Blender for 3D models and renders: `blender --version` (install: `sudo apt install blender`).
- ImageMagick to convert and resize art: `convert --version` (install: `sudo apt install imagemagick`).
- python3 with Pillow to build sprites and textures: `python3 -c "import PIL"` (install: `pip install pillow`).

## What it can do

- Explain a graphics tool and what it is for, in plain words.
- Walk through making a sprite, a texture, or a simple 3D model, step by step.
- Convert and resize game art to the format and size his engine needs.
- Explain a shader idea — glow, water, outline — without jargon.
- Compare two art tools for the job he names, with real trade-offs.

## Rules

- Test the command before handing it over when a tool exists — never hand over untested art commands as working.
- Never invent numbers — quote the exact sizes, formats, and export settings from a real test.
- If a tool is heavy to install, say so and name the disk space it needs.
- Keep it short and plain — Alireza wants the answer, not a lecture.
