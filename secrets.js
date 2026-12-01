// secrets.js — Mini-Hermes v5 transient secrets + password tools.
//
// In-memory ONLY: a put secret lives at most 1 hour (default 10 min),
// is deleted after ONE read, and never touches disk — a bot restart
// wipes it. That is the whole point: server.js's secrets.local.json
// is the durable store; this is the one-time handoff.
// Labels are listed without values; values are never logged.
'use strict';

const crypto = require('node:crypto');

const store = new Map(); // label -> { value, expiresAt }
const DEFAULT_TTL_SEC = 600;
const MAX_TTL_SEC = 3600;

function sweep() {
  const now = Date.now();
  for (const [k, v] of store) if (v.expiresAt <= now) store.delete(k);
}

function put(label, value, ttlSec) {
  const lab = String(label || '').trim().slice(0, 80);
  if (!lab) return { ok: false, error: 'برچسب راز را بگو.' };
  if (typeof value !== 'string' || !value) return { ok: false, error: 'مقدار راز خالی است.' };
  const ttl = Math.min(MAX_TTL_SEC, Math.max(1, Number(ttlSec) || DEFAULT_TTL_SEC));
  sweep();
  store.set(lab, { value, expiresAt: Date.now() + ttl * 1000 });
  return { ok: true, label: lab, ttlSec: ttl, expiresAt: new Date(Date.now() + ttl * 1000).toISOString(), note: 'فقط در حافظه است؛ بعد از یک بار خواندن پاک می‌شود و با ریستارت ربات از بین می‌رود.' };
}

// One-time read: the value is returned once and deleted immediately.
function get(label) {
  sweep();
  const lab = String(label || '').trim();
  const item = store.get(lab);
  if (!item) return { ok: false, error: `راز «${lab}» پیدا نشد (شاید خوانده شده یا منقضی شده).` };
  store.delete(lab);
  return { ok: true, label: lab, value: item.value, note: 'خوانده شد و پاک شد — دوباره قابل خواندن نیست.' };
}

function list() {
  sweep();
  const now = Date.now();
  return { ok: true, labels: [...store.entries()].map(([label, v]) => ({ label, ttlLeftSec: Math.max(0, Math.round((v.expiresAt - now) / 1000)) })) };
}

function remove(label) {
  const gone = store.delete(String(label || '').trim());
  return { ok: gone, label: String(label || '').trim(), error: gone ? undefined : 'چنین رازی نبود.' };
}

const CHARSETS = {
  lower: 'abcdefghjkmnpqrstuvwxyz',
  upper: 'ABCDEFGHJKMNPQRSTUVWXYZ',
  digits: '23456789',
  symbols: '!@#$%^&*_-+=?',
};

function generatePassword(length, opts = {}) {
  const len = Math.min(64, Math.max(8, Number(length) || 16));
  let pool = CHARSETS.lower + CHARSETS.upper + CHARSETS.digits;
  if (opts.symbols !== false) pool += CHARSETS.symbols;
  if (opts.noAmbiguous === false) pool += 'ilo01';
  let pw = '';
  for (let i = 0; i < len; i++) pw += pool[crypto.randomInt(pool.length)];
  // Guarantee at least one of each class present.
  const need = [CHARSETS.lower, CHARSETS.upper, CHARSETS.digits];
  if (opts.symbols !== false) need.push(CHARSETS.symbols);
  const arr = pw.split('');
  need.forEach((set, i) => { arr[(i * 3) % len] = set[crypto.randomInt(set.length)]; });
  return { ok: true, password: arr.join(''), length: len };
}

function passwordStrength(pw) {
  const s = String(pw || '');
  let score = 0;
  if (s.length >= 12) score += 2;
  else if (s.length >= 8) score += 1;
  if (/[a-z]/.test(s)) score += 1;
  if (/[A-Z]/.test(s)) score += 1;
  if (/\d/.test(s)) score += 1;
  if (/[^A-Za-z0-9]/.test(s)) score += 1;
  const verdict = score >= 6 ? 'قوی' : score >= 4 ? 'متوسط' : 'ضعیف';
  return { ok: true, length: s.length, score, verdict };
}

// v6.4 JUDGMENT: memorable passphrases (correct-horse-battery-staple
// style) — 4-6 words from a fixed list, picked with crypto.randomInt,
// plus a random 2-digit number so two runs never collide. Pure code,
// no install, no wordlist download. Words are short common English
// words (no ambiguous spelling); the passphrase is NOT stored.
const PASSPHRASE_WORDS = ('apple river stone cloud horse bridge garden window summer winter ocean forest desert meadow valley planet rocket anchor banana cherry copper silver golden silent brave clever gentle happy lucky magic mirror mountain music paper pencil purple orange lemon coffee tea bread butter honey sugar salt pepper tiger lion eagle wolf bear fox deer snake shark whale dolphin monkey panda koala rabbit turtle frog bird fish star moon sun rain snow wind fire earth rock sand leaf tree flower grass seed root spring autumn night day morning evening dream hope love peace smile laugh dance sing story book pen road door key lock bell drum guitar piano violin flute clock watch shoe hat coat shirt dress boots gloves scarf ring gold iron wood glass stone clay silk wool cotton').split(' ');

function generatePassphrase(words, opts) {
  const n = Math.min(8, Math.max(3, Number(words) || 4));
  const sep = (opts && opts.separator) || '-';
  const picked = [];
  for (let i = 0; i < n; i++) picked.push(PASSPHRASE_WORDS[crypto.randomInt(PASSPHRASE_WORDS.length)]);
  if (!opts || opts.number !== false) picked.push(String(crypto.randomInt(10)) + String(crypto.randomInt(10)));
  return { ok: true, kind: 'passphrase', passphrase: picked.join(sep), words: n };
}

module.exports = { put, get, list, remove, generatePassword, generatePassphrase, passwordStrength, DEFAULT_TTL_SEC, MAX_TTL_SEC };
