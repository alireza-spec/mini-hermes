---
name: livetv
description: Watch live TV — list public live channels, check if a channel is reachable, read its programme guide, and play it.
source: new skill for Mini-Hermes v6.3 (2026-12-01); no original box counterpart. Not in the verified-130 record — new Mini-only skill, wired locally and tested in test/media-social.js.
status: wired-new
---

# Live TV

Use when Alireza asks to watch live TV — find a channel, check it, or play it.

## Tools

- Public M3U lists (iptv-org style): Iran list and the full index, stored in livetv.local.json and refreshed on demand.
- ffmpeg/ffprobe to check a stream; the existing RTMP push (stream.js) to play it — no new streaming code.

## What it can do

- List live channels by name or group (Iran, news, sports, movies).
- Check whether a channel's stream URL actually answers right now, and say so plainly.
- Read the electronic programme guide (XMLTV) for a channel when a public guide answers.
- Play a channel through the RTMP path the bot already uses (never asks for a userbot login on that path).

## Rules

- Public M3U lists change and channels come and go — never promise a channel is there; check it live when asked and report what is actually reachable.
- A channel is picked by name; if several match, list them and ask — never guess.
- If the EPG source does not answer, say so plainly — never invent a programme.
- If the stream does not start, return the stream controller's own error — never claim it is playing.

## Approval gate (user order 2026-12-02 00:20)

Nothing consequential happens without his explicit approval. Playing a
channel (streaming) is gated: the bot first PROPOSES the exact channel
with تایید / لغو buttons (5-minute expiry, single-use — the approval is
consumed before the stream starts, no second confirmation round, and a
replayed or expired approval never starts a stream). Listing channels,
refreshing the list, checking reachability and reading the EPG are
read-only and need no approval.
