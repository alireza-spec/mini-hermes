---
name: file-memory
description: Remember files Alireza shares — what they are, where they are, and find them again by name or content.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch L, verified 2026-11-24); size matches the box-verified byte count (1325 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# File Memory

Use when Alireza shares a file and wants Hermes to remember it, or asks where a file is.

## Tools

- find to locate a file: `find /root -name "*term*" 2>/dev/null` (install: none).
- grep to search inside text files: `grep -ri "term" /root/notes 2>/dev/null` (install: none).
- ls and du to describe a file: `ls -lh file` (install: none).
- file to identify a file type: `file name` (install: none).

## What it can do

- Remember a file Alireza shared: its name, where it lives, what it is about.
- Find a file again by name, by a word in it, or by when it arrived.
- Summarise what is inside a text file without opening it in chat.
- List the files in a folder with sizes and dates.
- Tell Alireza when a file he asks for is not on the server.

## Rules

- Never invent a file — if it is not found, say it is not found and where was searched.
- Never invent numbers — sizes, dates, and counts come from the real ls and find output.
- Never share a file with anyone except Alireza, and never upload it anywhere without asking.
- Keep the memory short: name, place, one line about what it is.
- If two files share a name, show both and ask which one he means.
