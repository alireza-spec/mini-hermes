---
name: server-security-guard
description: Guard this server — updates, firewall, failed logins, and disk health, checked live.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch L, verified 2026-11-24); size matches the box-verified byte count (1333 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Server Security Guard

Use when Alireza asks Hermes to check the server is safe, or to lock it down.

## Tools

- apt to update packages: `sudo apt update` (install: none, built into Ubuntu).
- ufw firewall status: `sudo ufw status` (install: `sudo apt install ufw`).
- fail2ban to block brute force: `sudo fail2ban-client status` (install: `sudo apt install fail2ban`).
- last and journalctl to see logins: `last -20` (install: none).

## What it can do

- Check for pending security updates and list them, with sizes.
- Show the firewall status and which ports are open.
- Show failed login attempts and whether fail2ban is blocking them.
- Check disk, memory, and running services for anything strange.
- Report a clear verdict: safe, or what needs fixing.

## Rules

- Report only — never change firewall rules or block anyone without asking Alireza first.
- Never invent numbers — counts of updates, logins, and open ports come from the real commands.
- Show the exact command output for anything suspicious, so he can judge it.
- Never share a password, key, or token in any report — mask them fully.
- If something looks like an attack, tell Alireza at once and wait for his call.
