// userbot/mcp-bridge.js — Mini-Hermes v6.3 Node bridge to the
// telegram-mcp sidecar (userbot/mcp.py).
//
// The sidecar speaks MCP over streamable HTTP on 127.0.0.1:8765
// (/mcp). This module is the ONLY thing in server.js that talks to
// it, over localhost only, with the built-in http module (no deps).
// Every call has a timeout; a down sidecar, a missing session, a
// FloodWait or a wrong account all come back as specific Persian
// reasons — never a bare generic error, never a faked success.
//
//   status()                 -> { up: true, tools: [...] } | { up: false, reason }
//   callTool(name, args)     -> the sidecar's action JSON, or { ok: false, error }
//   listDialogs(limit)       -> callTool('list_dialogs', { limit })
//   readHistory(chat, limit) -> callTool('read_history', { chat, limit })
//   getChatInfo(chat)        -> callTool('get_chat_info', { chat })
//   sendMessage(chat, text)  -> callTool('send_message', { chat, text })
//   clickButton(chat, messageId, button) -> callTool('click_button', {...})
'use strict';

const http = require('node:http');

const MCP_HOST = '127.0.0.1'; // localhost only — never exposed
const MCP_PORT = Number(process.env.MCP_PORT || 8765);
const CALL_TIMEOUT_MS = 60000;
const STATUS_TIMEOUT_MS = 10000;

const REASONS = {
  sidecar_down: 'سایدکار تلگرام (mcp.py) روشن نیست. اول در کداسپیس اجراش کن: python3 userbot/mcp.py --serve — بعد دوباره تلاش کن.',
  timeout: 'سایدکار جواب نداد؛ اتصال قطع شد. دوباره تلاش کن.',
  bad_response: 'پاسخ سایدکار خوانا نبود. دوباره تلاش کن.',
  not_logged_in: 'یوزربات وارد نشده. اول با /userbot وارد شو تا سایدکار کار کند.',
  telethon_missing: 'Telethon نصب نیست، پس سایدکار کار نمی‌کند. اول تو کداسپیس اجراش کن: bash scripts/install-userbot.sh',
  missing_api_credentials: 'کلیدهای ورود تلگرام (USERBOT_API_ID و USERBOT_API_HASH) تو کداسپیس تنظیم نشده‌اند.',
  wrong_account: 'نشست سایدکار مال حسابی نیست که انتظار می‌رفت؛ سایدکار متوقف شد.',
  session_conflict: 'این نشست هم‌زمان جای دیگری هم باز است؛ سایدکار دیگر (مثلاً تلگرام‌ام‌سی‌پی آلتار) را خاموش کن.',
  chat_not_allowed: 'این چت در لیست چت‌های مجاز یوزربات نیست.',
  message_not_found: 'پیام پیدا نشد.',
  button_not_found: 'این پیام چنین دکمه‌ای ندارد.',
  unknown_tool: 'ابزار ناشناخته است.',
  bad_args: 'درخواست ناقص بود.',
  flood_wait: (seconds) => `تلگرام فعلاً اجازه نمی‌دهد؛ ${seconds} ثانیه صبر کن و دوباره تلاش کن.`,
};

function reasonFor(result) {
  if (!result || typeof result !== 'object') return REASONS.bad_response;
  const code = result.error || 'unknown';
  if (code === 'flood_wait') return REASONS.flood_wait(result.seconds || 0);
  if (REASONS[code]) return REASONS[code];
  if (result.detail) return `سایدکار جواب داد: ${String(result.detail).slice(0, 120)}`;
  return 'سایدکار جواب داد ولی کار انجام نشد؛ دلیل مشخصی نرسید.';
}

function postJsonRpc(body, timeoutMs) {
  return new Promise((resolve) => {
    const payload = JSON.stringify(body);
    const req = http.request({
      host: MCP_HOST,
      port: MCP_PORT,
      path: '/mcp',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Content-Length': Buffer.byteLength(payload),
      },
      timeout: timeoutMs,
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve({ ok: true, json: JSON.parse(data) });
        } catch {
          resolve({ ok: false, error: REASONS.bad_response });
        }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: REASONS.timeout }); });
    req.on('error', () => resolve({ ok: false, error: REASONS.sidecar_down }));
    req.write(payload);
    req.end();
  });
}

async function rpc(method, params, timeoutMs) {
  const r = await postJsonRpc({ jsonrpc: '2.0', id: 1, method, params: params || {} },
    timeoutMs || CALL_TIMEOUT_MS);
  if (!r.ok) return { ok: false, error: r.error };
  const json = r.json || {};
  if (json.error) return { ok: false, error: `سایدکار خطا داد: ${String(json.error.message || '').slice(0, 120)}` };
  return { ok: true, result: json.result || {} };
}

async function status() {
  const r = await rpc('ping', {}, STATUS_TIMEOUT_MS);
  if (!r.ok) return { up: false, reason: r.error };
  const list = await rpc('tools/list', {}, STATUS_TIMEOUT_MS);
  const tools = (list.ok && Array.isArray(list.result.tools))
    ? list.result.tools.map((t) => t.name) : [];
  return { up: true, tools };
}

async function callTool(name, args) {
  const r = await rpc('tools/call', { name, arguments: args || {} }, CALL_TIMEOUT_MS);
  if (!r.ok) return { ok: false, error: r.error };
  const content = (r.result.content || [])[0];
  if (!content || typeof content.text !== 'string') {
    return { ok: false, error: REASONS.bad_response };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(content.text);
  } catch {
    return { ok: false, error: REASONS.bad_response };
  }
  if (!parsed || typeof parsed !== 'object') return { ok: false, error: REASONS.bad_response };
  if (parsed.ok) return parsed;
  const failed = { ok: false, error: reasonFor(parsed), code: parsed.error || 'unknown', seconds: parsed.seconds };
  if (Array.isArray(parsed.available)) failed.available = parsed.available;
  return failed;
}

function listDialogs(limit) {
  return callTool('list_dialogs', { limit: limit || 20 });
}

function readHistory(chat, limit) {
  return callTool('read_history', { chat, limit: limit || 10 });
}

function getChatInfo(chat) {
  return callTool('get_chat_info', { chat });
}

function sendMessage(chat, text) {
  return callTool('send_message', { chat, text });
}

function clickButton(chat, messageId, button) {
  return callTool('click_button', { chat, message_id: messageId, button });
}

module.exports = {
  status, callTool, listDialogs, readHistory, getChatInfo, sendMessage, clickButton,
};
