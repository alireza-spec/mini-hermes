---
name: sports-recognition
description: Sports recognition for Alireza — name the team, the player, or the match in a photo or a description.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AA, verified 2026-11-25); size matches the box-verified byte count (1263 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Sports Recognition

Use when Alireza shows Hermes a sports photo or describes a moment and asks what it is — the team, the player, or the match.

## Tools

- python3 with Pillow to read an image: `python3 -c "import PIL"` (install: `pip install pillow`).
- curl to fetch team and player pages: `curl --version` (install: `sudo apt install curl`).
- grep to search saved notes: `grep --version` (install: `sudo apt install grep`).

## What it can do

- Name the team in a photo from its kit, badge, or colours.
- Name the player in a photo, with the team and the season if it is clear.
- Identify a match from a description — the teams, the score, and the date.
- Tell him when a photo is not clear enough to name with confidence.
- Save a recognition he confirms, so Hermes remembers it next time.

## Rules

- Only name what is really visible — never guess a player or a team.
- Never invent numbers — quote the exact shirt number, season, and date from a real check.
- Say how sure Hermes is — certain, likely, or not sure at all.
- If it is not clear, say so plainly — never invent an identity.
