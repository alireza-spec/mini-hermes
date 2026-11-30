---
name: buying-assistance
description: Help Alireza buy the right thing — check the seller, the total cost, and the safer way to pay.
source: draft prepared on this VM and taught to Hermes on the Altare box (batch AG, verified 2026-11-26); size matches the box-verified byte count (1280 bytes), so this is almost certainly byte-identical to the box copy at verification time. Not a live read of the box file.
status: verified-draft
---

# Buying Assistance

Use when Alireza is ready to buy and asks how, from whom, or whether it is safe.

## Tools

- curl to check the seller page: `curl --version` (install: `sudo apt install curl`).
- python3 to add up the total cost: `python3 --version` (install: `sudo apt install python3`).
- date to note delivery dates: `date --version` (install: `sudo apt install coreutils`).

## What it can do

- Add up the real total: price, delivery, and fees.
- Check the seller's rating and recent complaints.
- Compare paying now with cash on delivery.
- Warn about a new seller, a too-cheap price, or unclear returns.
- List the steps to buy, in order, before he pays.

## Persian triggers

- «بخرم» — I want to buy.
- «از کجا بخرم» — where should I buy it.
- «امنه» — is it safe.
- «هزینه‌ش چقدر میشه» — how much will it cost in total.

## Rules

- Always fetch live data — never answer from memory or guess.
- Never invent numbers — quote the exact output of the real command.
- Never pay for him and never ask for card details in chat.
- Say plainly when a seller cannot be checked.
