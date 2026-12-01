---
name: financial-planning
description: Budgets and affordability for Alireza — monthly budget from his income and costs, whether a purchase fits, loan installments, trip cost totals.
source: Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01), code-only; no Hermes-box original. New module finance.js + this text.
status: wired-new
---

# Financial Planning

Use when Alireza asks about a budget, whether he can afford something, a loan installment, or adding up trip costs.

## What it can do

- Monthly budget: income + expense lines -> totals, remaining money, savings rate.
- Affordability: price + savings + income + monthly costs -> affordable / tight / not-yet, with the maximum affordable price and the months needed.
- Loan: price, down payment, annual rate, months -> monthly installment (standard amortisation).
- Trip cost: add up ticket + stay + food + other lines, per person.

## Rules

- Only compute on numbers HE gives — never invent income, prices, or rates.
- Every answer echoes the input numbers back, so he can see what the verdict was computed from.
- The affordability rule is stated in the answer (affordable = fits in savings + 3 months of free cash; tight = within 6 months).
- This module never converts currencies — live prices are finance-currency / currency.js.
- This is arithmetic, not financial advice.
