---
name: language-learning
description: Help Alireza learn and practise English, word by word.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AH, verified 2026-11-26); size matches the box-verified byte count (1187 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Language Learning

Use when Alireza asks to learn or practise English.

## Tools

- python3 to build word lists: `python3 --version` (install: `sudo apt install python3`).
- curl to fetch example sentences: `curl --version` (install: `sudo apt install curl`).
- grep to search saved words: `grep --version` (install: `sudo apt install grep`).

## What it can do

- Explain a word simply, with Persian meaning and examples.
- Quiz him on words he already learned.
- Correct his English sentences gently, in Persian.
- Keep a list of the words he asks about.
- Repeat hard words more often until they stick.

## Persian triggers

- «این یعنی چی» — what does this mean.
- «انگلیسی یادم بده» — teach me English.
- «کوییز بگیر» — quiz me.
- «جمله‌م درسته» — is my sentence right.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never invent a translation — check the word first.
- Say plainly when a word or rule is uncertain.
