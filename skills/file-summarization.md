---
name: file-summarization
description: Summarize files the user sends — documents, text, audio, video.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch C, verified 2026-11-22); size matches the box-verified byte count (1095 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# File Summarization

## Text & documents

- Extract text first: PDF `pdftotext file.pdf -`, DOCX `python-docx`, plain text direct.
- Summarize the extracted text in Persian (his language), short bullets + one-line verdict.
- Quote the real page/word count from the file, never guessed.

## Audio & video

- Transcribe with Whisper (small model on this box) or ffmpeg-extracted audio, then summarize
  the transcript. Report the real duration from ffprobe first.
- Long files: summarize in chunks, then merge — never claim to have read what was skipped.

## Limits

- Files via Telegram must be under 20 MB; bigger files come via link.
- If a file cannot be read (corrupt, unsupported), say so plainly.

## Accuracy rule

- NEVER invent numbers — counts, durations, page numbers come from the real file.

## Install

- `apt install poppler-utils`; `pip install python-docx openpyxl python-pptx`;
  Whisper: `pip install openai-whisper` (tiny/small model only on this 2 GB box).
