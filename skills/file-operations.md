---
name: file-operations
description: Rename files (single + batch patterns), save a link as a file, share a file as a link, take frames/screenshots from videos, and extract archives, embedded files and images from PDFs and documents.
source: Mini-Hermes v6.3 (2026-12-02); no original box counterpart. New module file-ops.js + this text.
status: wired-new
---

# File Operations

Use when Alireza asks to change a file's format or name, save a link as a file, share a file as a link, take a screenshot/frame from a video, or extract something from a file (archive, PDF, Office document).

## Honesty rule (user 2026-12-02 00:08)

Never say a file job is done when it was not done or not proven. Every
operation below returns ok:true ONLY after a real tool ran AND its output
was verified on disk (file exists, non-empty, listed from the directory).
The success message comes only after that verification step, and the
verification evidence (what ran, what was checked) is part of the reply.

## What it can do

- **Rename one file** — new name, no path tricks; verifies the new file exists and the old one is gone.
- **Rename a batch** — inside one folder, by template: `{n}` (numbered), `{name}` (old name), `{ext}`, `{date}`; or find/replace text. `dryRun` shows the plan and changes nothing. Every rename is verified before ok.
- **Change format, any format** — video/audio/image via transform.js (ffmpeg + Pillow), documents via docs.js (LibreOffice). Format always comes from the output filename.
- **Link → file** — save any link as a file (downloads.js: yt-dlp / spotdl / gallery-dl). Returns the verified file on disk.
- **File → link** — routes, in order: (1) rclone remote (Drive, needs his OAuth — prepared by the tool-list worker); (2) anonymous host attempt (0x0.st) — from this server every anonymous host timed out on 2026-12-02, so this route currently fails honestly with the host's own error, never a fake link; (3) sending the file in Telegram itself (sendDocument) is the working delivery path — the bot sends the verified file, it does not invent a URL.
- **Video frames / screenshots** — one frame at a timestamp, several frames, or a contact sheet of thumbnails (ffmpeg). Every frame verified on disk.
- **Extraction** — zip (python zipfile) and tar/tar.gz (system tar) need no new install; 7z/rar need the 7z binary (p7zip-full, setup script, ~5.4 MB); images from PDFs via pdfimages, text via pdftotext (poppler-utils, already installed); embedded media from docx/pptx/xlsx via python zipfile. Extraction ok:true only when the output directory lists real extracted files.

## Approval gate (user order 2026-12-02 00:20)

Nothing consequential happens without his explicit approval. Renaming
(single or batch) and sharing a file as a link are gated: the bot first
PROPOSES the exact change with تایید / لغو buttons (5-minute expiry,
single-use — the approval is consumed before the work runs, no second
confirmation round, and a replayed or expired approval never renames or
uploads anything). Format conversion, extraction, frames and link→file
downloads are drafts/downloads and need no approval.

## Live activity

Long jobs (batch rename, archive extraction, many frames) accept a progress
callback — the presentation layer updates the SAME message in place
(Thinking/Searching/Working + Stop button). This skill does not build its
own progress UI; it only emits progress events for it. Buttons shown with
a result are contextual and do their real function (open the file, retry,
share) — no fixed grid, no dead buttons.
