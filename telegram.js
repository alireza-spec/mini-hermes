// telegram.js — Mini-Hermes v5 Bot API client for skills use.
//
// server.js has its own tg() but skills.js cannot require server.js
// (server.js requires skills.js — circular). This module is the same
// 15-line call, standalone, with an injectable fetch for tests.
// Token comes ONLY from env TELEGRAM_BOT_TOKEN. No token -> honest
// error, never a fake send.
'use strict';

const API_BASE = (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/$/, '');

function token() {
  return process.env.TELEGRAM_BOT_TOKEN || '';
}

async function tg(method, body, fetchImpl) {
  const tok = token();
  if (!tok) return { ok: false, error: 'توکن ربات تلگرام تنظیم نشده (TELEGRAM_BOT_TOKEN).' };
  const run = fetchImpl || fetch;
  let res;
  try {
    res = await run(`${API_BASE}/bot${tok}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
  } catch (err) {
    return { ok: false, error: `ارتباط با تلگرام برقرار نشد: ${String((err && err.message) || err).slice(0, 150)}` };
  }
  let data = {};
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok || data.ok === false) {
    return { ok: false, error: `تلگرام ${method} را رد کرد (HTTP ${res.status}): ${String(data.description || '').slice(0, 150)}` };
  }
  return { ok: true, result: data.result };
}

async function sendMessage(chatId, text, fetchImpl) {
  if (!chatId) return { ok: false, error: 'شناسه‌ی چت/کانال را بده.' };
  if (!String(text || '').trim()) return { ok: false, error: 'متن پیام خالی است.' };
  const r = await tg('sendMessage', { chat_id: chatId, text: String(text).slice(0, 4000) }, fetchImpl);
  if (!r.ok) return r;
  return { ok: true, messageId: r.result && r.result.message_id, chatId };
}

async function getChat(chatId, fetchImpl) {
  if (!chatId) return { ok: false, error: 'شناسه‌ی کانال/گروه را بده.' };
  const r = await tg('getChat', { chat_id: chatId }, fetchImpl);
  if (!r.ok) return r;
  const c = r.result || {};
  return { ok: true, id: c.id, type: c.type, title: c.title || c.username || '', username: c.username || null, members: c.member_count ?? null, description: (c.description || '').slice(0, 300) };
}

async function getChatAdministrators(chatId, fetchImpl) {
  const r = await tg('getChatAdministrators', { chat_id: chatId }, fetchImpl);
  if (!r.ok) return r;
  return { ok: true, admins: (r.result || []).map((a) => ({ id: a.user && a.user.id, name: [a.user && a.user.first_name, a.user && a.user.last_name].filter(Boolean).join(' '), username: a.user && a.user.username, status: a.status })) };
}

async function getChatMemberCount(chatId, fetchImpl) {
  const r = await tg('getChatMemberCount', { chat_id: chatId }, fetchImpl);
  if (!r.ok) return r;
  return { ok: true, count: r.result };
}

module.exports = { tg, sendMessage, getChat, getChatAdministrators, getChatMemberCount, hasToken: () => !!token() };
