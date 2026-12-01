// payments.js — Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01, code only).
//
// Payments and wallet: CANNOT-TRANSFER as real payments. The cause
// is structural, not a missing library: the bot runs on a codespace
// with no wallet, no saved card, no payment provider account and no
// way to charge anything — and a Telegram bot must never take card
// details in chat. So this module does the only honest half:
// prepare a payment draft (who, how much, for what, which link) that
// the user reviews and approves, and NOTHING moves money.
// No new dependencies, no installs (0 MB): node built-ins only.
//
//   - preparePaymentDraft: builds the draft; needs confirmed=true
//     (the user's explicit approval) or it returns needsConfirm
//   - refusePayment: the plain-language refusal for any request to
//     actually pay/charge/transfer, naming the cause
// Any call asking for a card number, CVV, or a charge is refused
// without storing anything.
'use strict';

const CANNOT_CAUSE = 'ربات کیف پول و کارت ندارد و از کداسپیس نمی‌تواند پول پرداخت یا جابه‌جا کند؛ پرداخت واقعی فقط از حساب/کارت خودت انجام می‌شود.';

function refusePayment(what) {
  return {
    ok: false,
    cannotTransfer: true,
    error: `پرداخت «${String(what || 'درخواستی')}» انجام نشد — ${CANNOT_CAUSE}`,
    cause: CANNOT_CAUSE,
  };
}

function preparePaymentDraft(input) {
  const to = String((input && (input.to || input.recipient)) || '').trim();
  if (!to) return { ok: false, error: 'گیرنده‌ی پرداخت را بگو (نام یا شماره حساب/لینک).' };
  const amount = Number(input && input.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'مبلغ پرداخت باید عدد مثبت باشد.' };
  const currency = String((input && input.currency) || 'تومان').slice(0, 20);
  const reason = String((input && (input.reason || input.purpose)) || '').slice(0, 300);
  if (!reason) return { ok: false, error: 'بابت چی؟ (دلیل پرداخت را بگو).' };
  if (!input.confirmed) {
    return {
      ok: false,
      needsConfirm: true,
      draft: { to, amount, currency, reason, link: String((input && input.link) || '').slice(0, 300) },
      error: 'پیش‌نویس پرداخت آماده است ولی تایید نشده — برای تایید، دوباره با confirmed بگو. هیچ پولی جابه‌جا نمی‌شود؛ این فقط یک پیش‌نویس است.',
      cause: CANNOT_CAUSE,
    };
  }
  return {
    ok: true,
    kind: 'payment-draft',
    draft: {
      to, amount, currency, reason,
      link: String((input && input.link) || '').slice(0, 300),
      preparedAt: new Date().toISOString(),
    },
    note: 'پیش‌نویس تایید شد — ولی این پرداخت نیست: پول را خودت از حساب/کارتت بفرست؛ ربات پولی جابه‌جا نمی‌کند.',
    cause: CANNOT_CAUSE,
  };
}

module.exports = { preparePaymentDraft, refusePayment, CANNOT_CAUSE };
