---
name: supabase
description: Work with Supabase — tables, queries, storage, and edge functions — for Alireza's projects, only on the project he names.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch H, verified 2026-11-24); size matches the box-verified byte count (1708 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Supabase

Use when Alireza asks to work with Supabase — look at a table, run a query, upload a file, or check an edge function.

## Tools

- supabase CLI: `supabase --version` (install: `npm install -g supabase`).
- psql for direct SQL: `psql --version` (install: `sudo apt install postgresql-client`).
- curl for the Supabase REST API: `curl --version`.

## What it can do

- Tables: list tables, describe columns, read rows (`select` with a limit first — never dump a whole table blindly).
- Queries: run a read query he asks for and report the exact rows; write queries only when he asks, and show him the SQL first for anything that changes data.
- Storage: list buckets, upload/download a file, check a file is reachable.
- Edge functions: list functions, check logs, deploy a function he wrote (only to the project he names).
- Before any write: say what will change (table, rows, values) and wait for his OK.

## Rules

- Keys and connection strings go into the server ONLY by him, pasted in the console himself — never in chat, never in a file I write, never in a message.
- Only work on the project he names. Never touch a production database without his explicit OK.
- Never delete a table, row, bucket, or file without asking him first — and never run a DELETE/UPDATE without a WHERE he approved.
- Never invent numbers — quote the exact query output (row counts, values, errors).
- If a query fails, report the exact error and stop — do not retry a write that already partially ran without checking what changed first.
