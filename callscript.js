// callscript.js — Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01, code only).
//
// Phone calls to official businesses: CANNOT-TRANSFER as a call.
// The cause is structural: a Telegram bot on a codespace has no
// telephony — no phone line, no dialler, no voice call to a real
// number. So the bot does the half it CAN do: prepare a short,
// ready-to-read Persian call script (who to call, what to say, what
// to ask, what to write down), and says plainly that the user makes
// the call himself.
// No new dependencies, no installs (0 MB): node built-ins only.
// With the AI brain available the script is polished by the AI;
// without it, a clean template is built from the user's own words —
// never with invented account numbers, order numbers, or promises
// about the business.
'use strict';

const CANNOT_CAUSE = 'ربات تلفن ندارد و نمی‌تواند تماس بگیرد — تماس با کسب‌وکار را خودت از گوشی‌ات می‌گیری؛ اینجا فقط متن آماده‌ی تماس است.';

function buildTemplate(input) {
  const business = String((input && (input.business || input.to)) || '').trim();
  const purpose = String((input && (input.purpose || input.reason)) || '').trim();
  const questions = Array.isArray(input && input.questions) ? input.questions : [];
  const details = String((input && input.details) || '').trim();
  const lines = [
    `تماس با: ${business || '—'}`,
    `موضوع: ${purpose || '—'}`,
    '',
    'سلام، وقت بخیر. من علیرضا احمدی هستم.',
    purpose ? `زنگ زدم درباره‌ی «${purpose}».` : 'زنگ زدم درباره‌ی موضوعی که می‌خواستم بپرسم.',
  ];
  if (details) lines.push(`جزئیات: ${details}`);
  if (questions.length) {
    lines.push('', 'سوال‌ها:');
    questions.slice(0, 10).forEach((q, i) => lines.push(`${i + 1}. ${String(q).slice(0, 200)}`));
  }
  lines.push('', 'یادداشت موقع تماس: نام کسی که جواب می‌دهد + شماره‌ی پیگیری/ارجاع را بنویس؛ اگر گفتند تماس می‌گیرند، ساعت و روز را بپرس.');
  return lines.join('\n');
}

async function buildCallScript(input, opts = {}) {
  const business = String((input && (input.business || input.to)) || '').trim();
  if (!business) return { ok: false, error: 'نام کسب‌وکار/شرکت را بگو.' };
  const purpose = String((input && (input.purpose || input.reason)) || '').trim();
  if (!purpose) return { ok: false, error: 'موضوع تماس را بگو (برای چی زنگ می‌زنی؟).' };
  const template = buildTemplate(input);
  if (opts.ai) {
    const r = await opts.ai([{
      role: 'user',
      content: `این متن خام یک تماس تلفنی با «${business}» است؛ آن را به یک متن تماس کوتاه، مودبانه و آماده‌ی خواندن به فارسی محاوره‌ای تبدیل کن. چیزی اضافه نکن (شماره‌ی حساب، شماره‌ی سفارش یا قول نساز) و ساختار «سلام / موضوع / سوال‌ها / یادداشت» را نگه دار:\n\n${template}`,
    }], { maxTokens: 1200 });
    if (r.ok) {
      return { ok: true, kind: 'call-script', method: 'ai', script: r.text, model: r.model, cannotTransfer: true, cause: CANNOT_CAUSE };
    }
    return { ok: true, kind: 'call-script', method: 'template-ai-failed', script: template, cannotTransfer: true, cause: CANNOT_CAUSE, aiError: r.error };
  }
  return { ok: true, kind: 'call-script', method: 'template', script: template, cannotTransfer: true, cause: CANNOT_CAUSE };
}

module.exports = { buildCallScript, buildTemplate, CANNOT_CAUSE };
