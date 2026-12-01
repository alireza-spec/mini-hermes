// finance.js — Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01, code only).
//
// Financial planning (the Muse-side financial-planning capability,
// adapted to a Telegram bot). Pure arithmetic on numbers the user
// provides — no network, no prices fetched, no figures invented.
// No new dependencies, no installs (0 MB): node built-ins only.
//
// What it does:
//   - planBudget: monthly income + expense lines -> per-category
//     totals, remaining money, savings rate (all computed, all shown)
//   - checkAffordability: price + down payment + monthly income +
//     other monthly costs -> verdict (affordable / tight / not yet)
//     + the maximum affordable price at the same terms
//   - loanPayment: price, down payment, annual rate, months ->
//     monthly installment (standard amortisation formula)
//   - tripCost: add up ticket + stay + food + other lines
// Every result echoes the input numbers back, so the user can see
// exactly what the verdict was computed from. Amounts are plain
// numbers in the user's own currency (toman/rial — the caller says
// which); the module never converts currencies (that is currency.js).
'use strict';

function num(v, name) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return { ok: false, error: `«${name}» باید عدد مثبت باشد.` };
  return { ok: true, value: n };
}

function round2(n) { return Math.round(n * 100) / 100; }

function planBudget(input) {
  const income = num(input && input.income, 'درآمد ماهانه');
  if (!income.ok) return income;
  const lines = Array.isArray(input.expenses) ? input.expenses : [];
  if (!lines.length) return { ok: false, error: 'دست‌کم یک هزینه بده (نام + مبلغ).' };
  const items = [];
  let total = 0;
  for (const l of lines) {
    const amount = num(l && l.amount, `مبلغ «${(l && l.name) || 'هزینه'}'`);
    if (!amount.ok) return amount;
    const name = String((l && l.name) || 'هزینه').slice(0, 100);
    items.push({ name, amount: amount.value, sharePct: 0 });
    total += amount.value;
  }
  for (const it of items) it.sharePct = income.value ? round2((it.amount / income.value) * 100) : 0;
  const remaining = round2(income.value - total);
  const savingsRate = income.value ? round2((remaining / income.value) * 100) : 0;
  return {
    ok: true, kind: 'budget',
    income: income.value, expenses: items, totalExpenses: round2(total),
    remaining, savingsRatePct: savingsRate,
    verdict: remaining < 0
      ? 'هزینه‌ها از درآمد بیشتر است — باید چیزی کم شود.'
      : remaining === 0
        ? 'دخل و خرج دقیقاً برابر است — پس‌اندازی نمی‌ماند.'
        : 'بودجه می‌خواند.',
  };
}

function loanPayment(input) {
  const price = num(input && input.price, 'قیمت');
  if (!price.ok) return price;
  const down = num(input && (input.downPayment ?? 0), 'پیش‌پرداخت');
  if (!down.ok) return down;
  if (down.value > price.value) return { ok: false, error: 'پیش‌پرداخت نمی‌تواند از قیمت بیشتر باشد.' };
  const months = Number(input && input.months);
  if (!Number.isFinite(months) || months <= 0 || months > 600) {
    return { ok: false, error: 'تعداد ماه‌ها باید بین ۱ تا ۶۰۰ باشد.' };
  }
  const annualRate = Number(input && (input.annualRatePct ?? 0));
  if (!Number.isFinite(annualRate) || annualRate < 0 || annualRate > 100) {
    return { ok: false, error: 'نرخ سود سالانه باید بین ۰ تا ۱۰۰ درصد باشد.' };
  }
  const principal = price.value - down.value;
  const r = annualRate / 100 / 12;
  const monthly = r === 0
    ? principal / months
    : (principal * r * Math.pow(1 + r, months)) / (Math.pow(1 + r, months) - 1);
  return {
    ok: true, kind: 'loan',
    price: price.value, downPayment: down.value, principal: round2(principal),
    months, annualRatePct: annualRate,
    monthlyPayment: round2(monthly),
    totalPaid: round2(monthly * months + down.value),
    totalInterest: round2(monthly * months - principal),
  };
}

// Affordability rule (stated, not hidden): a purchase is
// "affordable" when price + 3 months of other costs fits in
// (savings + 3 months of free monthly cash), "tight" when it fits
// only within 6 months of free cash, otherwise "not yet" with the
// months needed. The user supplies savings, income and costs.
function checkAffordability(input) {
  const price = num(input && input.price, 'قیمت');
  if (!price.ok) return price;
  const savings = num(input && (input.savings ?? 0), 'پس‌انداز');
  if (!savings.ok) return savings;
  const income = num(input && input.income, 'درآمد ماهانه');
  if (!income.ok) return income;
  const costs = num(input && (input.monthlyCosts ?? 0), 'هزینه‌های ماهانه');
  if (!costs.ok) return costs;
  const freeMonthly = round2(income.value - costs.value);
  const down = num(input && (input.downPayment ?? 0), 'پیش‌پرداخت');
  if (!down.ok) return down;
  const needNow = price.value - down.value;
  const threeMonthBuffer = round2(freeMonthly * 3);
  const sixMonthBuffer = round2(freeMonthly * 6);
  let verdict;
  let monthsNeeded = 0;
  if (freeMonthly <= 0) {
    verdict = 'not-yet';
    monthsNeeded = -1; // no free cash at all: no month count is honest
  } else if (needNow <= savings.value + threeMonthBuffer) {
    verdict = 'affordable';
  } else if (needNow <= savings.value + sixMonthBuffer) {
    verdict = 'tight';
  } else {
    verdict = 'not-yet';
    monthsNeeded = Math.ceil((needNow - savings.value) / freeMonthly);
  }
  const maxAffordable = round2(savings.value + threeMonthBuffer + down.value);
  return {
    ok: true, kind: 'affordability',
    price: price.value, downPayment: down.value, savings: savings.value,
    income: income.value, monthlyCosts: costs.value, freeMonthly,
    verdict,
    verdictFa: verdict === 'affordable' ? 'می‌ارزد — با پس‌انداز و سه ماه پول آزاد جور است.'
      : verdict === 'tight' ? 'لب مرز است — فقط با شش ماه پول آزاد جور می‌شود؛ ریسک دارد.'
        : monthsNeeded === -1 ? 'فعلاً نه — ماهانه پول آزادی نمی‌ماند.'
          : `فعلاً نه — با همین روند حدود ${monthsNeeded} ماه دیگر جور می‌شود.`,
    maxAffordablePrice: maxAffordable,
    monthsNeeded,
    rule: 'affordable = price fits in savings + 3 months of free cash; tight = within 6 months; else not-yet.',
  };
}

function tripCost(input) {
  const lines = Array.isArray(input && input.lines) ? input.lines : [];
  if (!lines.length) return { ok: false, error: 'دست‌کم یک هزینه‌ی سفر بده (نام + مبلغ).' };
  const items = [];
  let total = 0;
  for (const l of lines) {
    const amount = num(l && l.amount, `مبلغ «${(l && l.name) || 'هزینه'}'`);
    if (!amount.ok) return amount;
    items.push({ name: String((l && l.name) || 'هزینه').slice(0, 100), amount: amount.value });
    total += amount.value;
  }
  const people = Number(input && (input.people || 1));
  const perPerson = Number.isFinite(people) && people > 0 ? round2(total / people) : null;
  return { ok: true, kind: 'trip-cost', items, total: round2(total), people: people || 1, perPerson };
}

module.exports = { planBudget, checkAffordability, loanPayment, tripCost };
