// memstore.js — Mini-Hermes v5 per-user memory store for skills.
//
// server.js keeps its persistentMemory (facts/summaries/settings/
// grants) inline and skills.js cannot require server.js (circular).
// This module is the same shape, same file (MEMORY_FILE_PATH, default
// memory.local.json), same 2 MB cap — read/written by the
// file-memory and film-taste-memory skills. Facts and taste lists
// are per userId; nothing secret is ever stored here.
//
// v6.3 rolling summarisation: when the cap forces a trim, the
// dropped fact/taste entry is NOT just deleted — a short form of it
// (key + first 120 chars) is appended to summaries['__rolled__'],
// so old memory degrades into a compact summary instead of
// vanishing. The rollup itself is capped at 200 entries and is the
// last thing trimmed.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const STORE_FILE = process.env.MEMORY_FILE_PATH || path.join(__dirname, 'memory.local.json');
const CAP_BYTES = Number(process.env.MEMORY_CAP_BYTES) || 2 * 1024 * 1024;
const ROLLED_KEY = '__rolled__';
const ROLLED_MAX = 200;

function rollup(data, text) {
  if (!Array.isArray(data.summaries[ROLLED_KEY])) data.summaries[ROLLED_KEY] = [];
  const arr = data.summaries[ROLLED_KEY];
  arr.push({ text: String(text).slice(0, 200), at: new Date().toISOString() });
  if (arr.length > ROLLED_MAX) arr.shift();
}

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object') {
      return { version: 1, facts: j.facts || {}, summaries: j.summaries || {}, settings: j.settings || {}, grants: j.grants || {}, taste: j.taste || {} };
    }
  } catch { /* start empty */ }
  return { version: 1, facts: {}, summaries: {}, settings: {}, grants: {}, taste: {} };
}

function save(data) {
  let json = JSON.stringify(data);
  let prevLen = Buffer.byteLength(json);
  while (Buffer.byteLength(json) > CAP_BYTES) {
    const fKeys = Object.keys(data.facts);
    if (fKeys.length) {
      const uk = fKeys[0];
      const keys = Object.keys(data.facts[uk] || {});
      if (keys.length) {
        const k = keys[0];
        const v = data.facts[uk][k];
        rollup(data, `حافظه: ${k} = ${String((v && v.value) || '').slice(0, 120)}`);
        delete data.facts[uk][k];
        if (!Object.keys(data.facts[uk]).length) delete data.facts[uk];
      } else {
        delete data.facts[uk];
      }
      json = JSON.stringify(data);
    } else {
      const tKeys = Object.keys(data.taste);
      if (tKeys.length) {
        const arr = data.taste[tKeys[0]];
        if (Array.isArray(arr) && arr.length) {
          const gone = arr.shift();
          rollup(data, `سلیقه: ${gone.title} (${gone.liked ? 'دوست داشت' : 'دوست نداشت'})${gone.note ? ' — ' + String(gone.note).slice(0, 80) : ''}`);
          if (!arr.length) delete data.taste[tKeys[0]];
        } else delete data.taste[tKeys[0]];
        json = JSON.stringify(data);
      } else {
        const rolled = data.summaries[ROLLED_KEY];
        if (Array.isArray(rolled) && rolled.length > 1) { rolled.shift(); json = JSON.stringify(data); }
        else break;
      }
    }
    // A rollup entry must never make the file grow: if this trim did
    // not shrink the file, drop from the rollup itself instead.
    const newLen = Buffer.byteLength(json);
    if (newLen >= prevLen) {
      const rolled = data.summaries[ROLLED_KEY];
      if (Array.isArray(rolled) && rolled.length) { rolled.shift(); json = JSON.stringify(data); }
      if (Buffer.byteLength(json) >= prevLen) break;
    }
    prevLen = Buffer.byteLength(json);
  }
  try {
    fs.writeFileSync(STORE_FILE, json, { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] memstore save failed:', err.message); }
}

function setFact(userId, key, value) {
  const k = String(key || '').trim().slice(0, 120);
  if (!k) return { ok: false, error: 'کلید حافظه را بگو.' };
  const data = load();
  const uk = String(userId);
  if (!data.facts[uk]) data.facts[uk] = {};
  data.facts[uk][k] = { value: String(value ?? '').slice(0, 1000), at: new Date().toISOString() };
  save(data);
  return { ok: true, key: k, value: String(value ?? '') };
}

function getFact(userId, key) {
  const data = load();
  const item = (data.facts[String(userId)] || {})[String(key || '').trim()];
  if (!item) return { ok: false, error: `چیزی با کلید «${key}» در حافظه نیست.` };
  return { ok: true, key: String(key).trim(), value: item.value, at: item.at };
}

function listFacts(userId) {
  const data = load();
  const facts = data.facts[String(userId)] || {};
  return { ok: true, facts: Object.entries(facts).map(([key, v]) => ({ key, value: v.value, at: v.at })) };
}

function addTaste(userId, item) {
  const title = String((item && item.title) || '').trim();
  if (!title) return { ok: false, error: 'نام فیلم یا سریال را بگو.' };
  const data = load();
  const uk = String(userId);
  if (!data.taste[uk]) data.taste[uk] = [];
  const existing = data.taste[uk].find((t) => t.title.toLowerCase() === title.toLowerCase());
  const entry = { title, liked: item.liked !== false, note: String(item.note || '').slice(0, 500), at: new Date().toISOString() };
  if (existing) { existing.liked = entry.liked; existing.note = entry.note; existing.at = entry.at; }
  else data.taste[uk].push(entry);
  save(data);
  return { ok: true, entry, count: data.taste[uk].length };
}

function listTaste(userId) {
  const data = load();
  return { ok: true, items: data.taste[String(userId)] || [] };
}

function removeTaste(userId, title) {
  const data = load();
  const uk = String(userId);
  const arr = data.taste[uk] || [];
  const i = arr.findIndex((t) => t.title.toLowerCase() === String(title || '').trim().toLowerCase());
  if (i < 0) return { ok: false, error: `«${title}» در سلیقه‌ی فیلم نیست.` };
  const [gone] = arr.splice(i, 1);
  save(data);
  return { ok: true, removed: gone, count: arr.length };
}

module.exports = { load, save, setFact, getFact, listFacts, addTaste, listTaste, removeTaste, STORE_FILE, CAP_BYTES, ROLLED_KEY };
