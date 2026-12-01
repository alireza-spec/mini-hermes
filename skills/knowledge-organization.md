---
name: knowledge-organization
description: Read Alireza's Google Drive files and Google Docs — list, search, and read documents. NEEDS HIS ACCOUNT: no token, no access.
source: Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01), code-only; no Hermes-box original. New module drive.js + this text.
status: wired-new
---

# Knowledge Organization

Use when Alireza asks for a file in his Google Drive or a Google Doc.

## What it can do

- List recent Drive files, search Drive by name, read a Google Doc as plain text (Docs API, Drive export fallback).

## Rules

- NEEDS-ACCOUNT: all of it needs GOOGLE_DRIVE_TOKEN (OAuth access token, scope drive.readonly, from Google Cloud Console, handed over through the secure credential flow). No token -> refuse with the exact step missing, never with a guessed file list.
- Read-only: list/search/read only — nothing is created, moved, or deleted.
- No token, key, or file content is ever stored by this module.
- The backup plan's rclone Drive leg (docs/extra-tools.md) is separate — that is backup, this is reading his notes.
