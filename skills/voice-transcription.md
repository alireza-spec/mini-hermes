---
name: voice-transcription
description: Transcribe a voice note or audio file he sends into plain text, on the box, with faster-whisper — no cloud, no key.
source: new skill written on this VM 2026-12-02 (Mini-Hermes v6.4 JUDGMENT — user catch-all order 2026-12-02 00:21: teach it whatever comes to mind). No original-box counterpart; faster-whisper was prepared by the tool-list worker in scripts/install-extra-tools.sh (small model default, int8 CPU).
status: new-judgment
---

# Voice Transcription

Use when Alireza sends a voice note or an audio file and asks what it says — "این ویس چی می‌گه؟" — or asks for it written out.

## Tools

- faster-whisper (install: `pip install faster-whisper`; models download on first use from Hugging Face — tiny 75 MB, base 145 MB, small 466 MB; default is small, int8 on CPU).

## What it can do

- Turn a voice note (ogg) or any audio/video file into plain Persian or English text, with the detected language and the duration reported.
- Also write the same transcription as an SRT file, so it can feed the subtitle skills.

## Rules

- Transcribe with faster-whisper on the box — never ask the chat AI to guess what the audio says, and never invent a transcript.
- If faster-whisper (or its model) is not installed, say so plainly — "رونویسی نصب نیست، باید نصب بشه" — and never fake a transcript.
- A long voice takes a while on 2 cores; say it is working and give the real result when it lands.
- The transcript is his words — keep them verbatim, do not summarise unless he asks for a summary.
- Voice notes are private: the audio and the transcript go only back to him.
