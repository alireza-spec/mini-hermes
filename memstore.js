// memstore.js — Mini-Hermes v5 per-user memory store for skills.
//
// server.js keeps its persistentMemory (facts/summaries/settings/
// grants) inline and skills.js cannot require server.js (circular).
// This module is the same shape, same file (MEMORY_FILE_PATH, default
// memory.local.json), same 256 KB cap — read/written by the
// file-memory and film-taste-memory skills. Facts and taste lists
// are per userId; nothing secret is ever stored here.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const STORE_FILE = process.env.MEMORY_FILE_PATH || path.join(__dirname, 'memory.local.json');
const CAP_BYTES = 256 * 1024;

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
  while (Buffer.byteLength(json) > CAP_BYTES) {
    const fKeys = Object.keys(data.facts);
    if (fKeys.length) { delete data.facts[fKeys[0]]; json = JSON.stringify(data); continue; }
    const tKeys = Object.keys(data.taste);
    if (tKeys.length) { const arr = data.taste[tKeys[0]]; if (Array.isArray(arr) && arr.length > 1) arr.shift(); else delete data.taste[tKeys[0]]; json = JSON.stringify(data); continue; }
    break;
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

module.exports = { load, save, setFact, getFact, listFacts, addTaste, listTaste, removeTaste, STORE_FILE };
