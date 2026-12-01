---
name: payment-preparation
description: Prepare a payment draft for Alireza to review and approve — who, how much, for what. The bot NEVER pays, charges, or moves money.
source: Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01), code-only; no Hermes-box original. New module payments.js + this text.
status: wired-new
---

# Payment Preparation

Use when Alireza asks the bot to pay something, prepare a payment, or check a payment.

## What it can do

- Build a payment draft (recipient, amount, currency, reason, link) for his review.
- A draft needs his explicit confirmation (confirmed) before it is even called approved — and it is still only a draft.

## Rules

- CANNOT-TRANSFER as a real payment: the bot has no wallet, no saved card, and no payment provider account, and a bot must never take card details in chat. Say the cause plainly every time.
- No money ever moves through the bot. He pays from his own account/card.
- Any request for a card number or CVV is refused without storing anything.
- Never claim a payment was made.
