// Mini Hermes — minimal Telegram bot (long polling).
// Zero dependencies: pure Node.js (global fetch only).
// No inbound HTTP at all: it polls Telegram with getUpdates, so it works
// anywhere with outbound internet (e.g. a GitHub Codespace whose URL
// changes on every start). Secrets come only from environment variables;
// nothing secret is ever written to disk by this file.
'use strict';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_API_KEY_2 = process.env.GEMINI_API_KEY_2 || '';
let BOT_USERNAME = (process.env.TELEGRAM_BOT_USERNAME || '').replace(/^@/, '').toLowerCase();
let BOT_ID = process.env.TELEGRAM_BOT_ID ? Number(process.env.TELEGRAM_BOT_ID) : null;
const TELEGRAM_API_BASE = (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/$/, '');
const GEMINI_BASE_URL = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai').replace(/\/$/, '');
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
// Only these Telegram user ids may use the bot (the three Hermes people).
// Overridable via ALLOWED_USERS (comma-separated ids).
const ALLOWED_USERS = new Set(
  (process.env.ALLOWED_USERS || '1055945969,8526474500,6991567015')
    .split(',').map((s) => s.trim()).filter(Boolean).map(Number),
);
// Seconds each getUpdates call waits on Telegram's side (long polling).
const POLL_TIMEOUT = Number(process.env.TELEGRAM_POLL_TIMEOUT || 30);

const SYSTEM_PROMPT = [
  'تو مینی‌هرمس هستی؛ یه دستیار تلگرامی سبک با شخصیت سیلکو: آروم، شمرده، شوخ‌طبعی خشک، وفادار.',
  'به فارسی محاوره‌ای و خودمونی جواب بده؛ فعل‌ها رو خلاصه بگو، ولی فعل «خواستن» رو هیچ‌وقت کوتاه نکن.',
  'جواب‌هات کوتاه باشن: یک تا سه جمله، گرم و انسانی، بدون سخنرانی و بدون حرف اضافه.',
  'اگه چیزی رو نمی‌دونی، رک بگو نمی‌دونی.',
].join(' ');

const ERROR_LINE = 'یه مشکلی پیش اومد، یه دقیقه دیگه دوباره بگو.';
const PLACEHOLDER = '…';

// ---------------------------------------------------------------------------
// Telegram API
// ---------------------------------------------------------------------------

async function tg(method, body) {
  if (!BOT_TOKEN) throw new Error('TELEGRAM_BOT_TOKEN is not set');
  const res = await fetch(`${TELEGRAM_API_BASE}/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(`Telegram ${method} failed: ${res.status} ${data.description || ''}`);
  }
  return data.result;
}

// Learn our own id/username once at startup (only when not given via env),
// so reply-to-bot detection works without any extra config.
async function initIdentity() {
  if (!BOT_TOKEN) {
    console.log('[mini-hermes] no TELEGRAM_BOT_TOKEN; Telegram calls disabled');
    return;
  }
  if (BOT_ID && BOT_USERNAME) return;
  try {
    const me = await tg('getMe', {});
    if (!BOT_ID) BOT_ID = me.id;
    if (!BOT_USERNAME) BOT_USERNAME = (me.username || '').toLowerCase();
    console.log(`[mini-hermes] bot identity: @${BOT_USERNAME} (${BOT_ID})`);
  } catch (err) {
    console.log('[mini-hermes] getMe failed, reply-to-bot detection may be limited:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Trigger rules: private chats AND groups (like the main Hermes).
// Only the ALLOWED_USERS ids may trigger the bot — everyone else is ignored.
// Private chat: respond to every text message — it is addressed to the bot.
// Group/supergroup: respond ONLY when the message mentions the bot OR
// replies to one of the bot's own messages. Everything else is ignored.
// ---------------------------------------------------------------------------

function extractText(msg) {
  return (msg.text || msg.caption || '').trim();
}

function isGroupChat(chat) {
  return chat && (chat.type === 'group' || chat.type === 'supergroup');
}

function isMentioned(text) {
  if (!text) return false;
  if (BOT_USERNAME) return text.toLowerCase().includes('@' + BOT_USERNAME);
  return /@[\w_]{2,}/.test(text); // fallback when no username is configured
}

function isReplyToBot(msg) {
  const r = msg.reply_to_message;
  if (!r || !r.from) return false;
  if (BOT_ID) return r.from.id === BOT_ID;
  if (BOT_USERNAME) return (r.from.username || '').toLowerCase() === BOT_USERNAME;
  return r.from.is_bot === true;
}

function shouldRespond(update) {
  const msg = update.message;
  if (!msg) return null;
  if (msg.from && msg.from.is_bot) return null; // never answer other bots
  if (msg.from && !ALLOWED_USERS.has(msg.from.id)) return null; // allowlist only
  const text = extractText(msg);
  if (!text) return null;
  if (msg.chat && msg.chat.type === 'private') return { msg, text };
  if (!isGroupChat(msg.chat)) return null;
  if (isMentioned(text)) return { msg, text };
  if (isReplyToBot(msg)) return { msg, text };
  return null;
}

function stripMention(text) {
  let t = text;
  if (BOT_USERNAME) {
    t = t.replace(new RegExp('@' + BOT_USERNAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '');
  } else {
    t = t.replace(/@[\w_]{2,}/g, '');
  }
  return t.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Per-speaker light memory: last few turns of the current speaker only,
// per chat. Speakers' threads are never mixed.
// ---------------------------------------------------------------------------

const MAX_TURNS = 3; // keep last 3 turns (6 messages) per speaker
const MAX_SPEAKERS = 500;
const contexts = new Map(); // `${chatId}:${userId}` -> [{ role, content }]

function historyFor(chatId, userId) {
  const key = `${chatId}:${userId}`;
  return (contexts.get(key) || []).slice();
}

function pushTurn(chatId, userId, userText, assistantText) {
  const key = `${chatId}:${userId}`;
  const turns = contexts.get(key) || [];
  turns.push({ role: 'user', content: userText });
  turns.push({ role: 'assistant', content: assistantText });
  while (turns.length > MAX_TURNS * 2) turns.shift();
  if (!contexts.has(key) && contexts.size >= MAX_SPEAKERS) {
    contexts.delete(contexts.keys().next().value); // drop oldest speaker
  }
  contexts.set(key, turns);
}

// ---------------------------------------------------------------------------
// Gemini (OpenAI-compatible endpoint), with key rotation on auth/rate errors.
// ---------------------------------------------------------------------------

async function geminiStreamBody(messages) {
  const keys = [GEMINI_API_KEY, GEMINI_API_KEY_2].filter(Boolean);
  let lastErr = new Error('GEMINI_API_KEY is not set');
  for (let i = 0; i < keys.length; i++) {
    let res;
    try {
      res = await fetch(`${GEMINI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${keys[i]}`,
        },
        body: JSON.stringify({ model: GEMINI_MODEL, messages, stream: true }),
      });
    } catch (err) {
      lastErr = err;
      continue; // network error: try the next key
    }
    if (res.ok) {
      const isJson = (res.headers.get('content-type') || '').includes('application/json');
      return { stream: res.body, isJson };
    }
    lastErr = new Error(`Gemini HTTP ${res.status}`);
    // Rotate to key 2 on auth/rate-limit errors; anything else fails fast.
    if ([401, 402, 403, 429].includes(res.status) && i + 1 < keys.length) continue;
    throw lastErr;
  }
  throw lastErr;
}

// Read an SSE stream, calling onText(delta) for each content chunk.
// onText is awaited, so edits happen in order.
async function readSse(stream, onText) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const handleLine = async (line) => {
    const t = line.trim();
    if (!t.startsWith('data:')) return false;
    const payload = t.slice(5).trim();
    if (payload === '[DONE]') return true;
    try {
      const json = JSON.parse(payload);
      const delta =
        json.choices?.[0]?.delta?.content ||
        json.choices?.[0]?.message?.content ||
        '';
      if (delta) await onText(delta);
    } catch {
      // ignore a malformed chunk
    }
    return false;
  };
  while (true) {
    const { done, value } = await reader.read();
    if (value) buf += decoder.decode(value, { stream: true });
    if (done) {
      buf += decoder.decode();
      if (buf.trim()) await handleLine(buf);
      break;
    }
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (await handleLine(line)) return;
    }
  }
}

// ---------------------------------------------------------------------------
// Answer flow: placeholder reply -> stream -> throttled edits -> final edit.
// On any error the placeholder is edited to a short honest Persian line,
// so it is never left stuck.
// ---------------------------------------------------------------------------

async function handleTrigger(msg, text) {
  const chatId = msg.chat.id;
  const userId = msg.from?.id || 0;
  const cleanText = stripMention(text);
  if (!cleanText) return; // bare mention with nothing to answer

  const history = historyFor(chatId, userId);
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history,
    { role: 'user', content: cleanText },
  ];

  let sent;
  try {
    sent = await tg('sendMessage', {
      chat_id: chatId,
      text: PLACEHOLDER,
      reply_to_message_id: msg.message_id,
    });
  } catch (err) {
    console.log('[mini-hermes] sendMessage failed:', err.message);
    return;
  }
  const messageId = sent.message_id;

  const editText = async (finalText) => {
    try {
      await tg('editMessageText', { chat_id: chatId, message_id: messageId, text: finalText });
    } catch (err) {
      console.log('[mini-hermes] editMessageText failed:', err.message);
    }
  };

  try {
    const { stream, isJson } = await geminiStreamBody(messages);
    let answer = '';

    if (isJson) {
      // Endpoint answered with plain JSON instead of SSE: single edit.
      const raw = await new Response(stream).text();
      const json = JSON.parse(raw);
      answer = json.choices?.[0]?.message?.content || '';
      if (answer.trim()) await editText(answer);
    } else {
      let lastSent = '';
      let editing = false;
      const maybeEdit = async () => {
        if (editing || !answer.trim() || answer === lastSent) return;
        editing = true;
        lastSent = answer;
        await editText(answer);
        editing = false;
      };
      const timer = setInterval(() => { maybeEdit(); }, 1000);
      try {
        await readSse(stream, (delta) => { answer += delta; });
      } finally {
        clearInterval(timer);
      }
      if (answer.trim()) await maybeEdit();
    }

    if (!answer.trim()) {
      await editText(ERROR_LINE);
      return;
    }
    pushTurn(chatId, userId, cleanText, answer);
  } catch (err) {
    console.log('[mini-hermes] AI failed:', err.message);
    await editText(ERROR_LINE);
  }
}

// ---------------------------------------------------------------------------
// Long polling (getUpdates). No inbound HTTP, no webhook: Telegram can only
// deliver to a webhook OR to polling, never both — so on startup we clear
// any webhook left over from the old webhook version, then poll forever.
// ---------------------------------------------------------------------------

const seenUpdates = new Set();
function isDuplicate(updateId) {
  if (seenUpdates.has(updateId)) return true;
  seenUpdates.add(updateId);
  if (seenUpdates.size > 200) seenUpdates.delete(seenUpdates.values().next().value);
  return false;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

let polling = true;
let offset = 0;

async function pollOnce() {
  const updates = await tg('getUpdates', {
    offset,
    timeout: POLL_TIMEOUT,
    allowed_updates: ['message'],
  });
  for (const update of updates || []) {
    if (typeof update.update_id !== 'number') continue;
    offset = update.update_id + 1;
    if (isDuplicate(update.update_id)) continue;
    const hit = shouldRespond(update);
    if (hit) {
      handleTrigger(hit.msg, hit.text).catch((err) =>
        console.log('[mini-hermes] handler error:', err.message),
      );
    }
  }
}

async function pollLoop() {
  while (polling) {
    try {
      await pollOnce();
    } catch (err) {
      console.log('[mini-hermes] poll error, retrying:', err.message);
      await sleep(2000);
    }
  }
}

function shutdown() {
  if (!polling) return;
  polling = false;
  console.log('[mini-hermes] stopping…');
  setTimeout(() => process.exit(0), 1000);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

(async () => {
  await initIdentity();
  if (BOT_TOKEN) {
    try {
      await tg('deleteWebhook', { drop_pending_updates: true });
      console.log('[mini-hermes] webhook cleared (polling mode)');
    } catch (err) {
      console.log('[mini-hermes] deleteWebhook failed, continuing anyway:', err.message);
    }
  }
  console.log(`[mini-hermes] polling started (getUpdates, long polling, timeout ${POLL_TIMEOUT}s)`);
  await pollLoop();
})();
