// contacts.js — Mini-Hermes v6.3 SILCO-PARITY port (2026-12-01, code only).
//
// The bot's OWN contacts list. This is the honest adaptation of the
// Muse-side "device contacts" capability, which CANNOT transfer: the
// device address book lives in the Muse runtime on the user's phone,
// not in this bot, and there is no API from a codespace to read it.
// So the bot keeps its own list, entered by the user in chat, and
// says so plainly — it never claims to see the phone's contacts.
// No new dependencies, no installs (0 MB): node built-ins only.
// State lives in contacts.local.json (gitignored, 0600), same
// pattern as watchlist.js / calendar.js.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const approval = require('./approval');

const STORE_FILE = process.env.CONTACTS_FILE || path.join(__dirname, 'contacts.local.json');
const LIMIT_NOTE = 'فهرست مخاطب‌های خود ربات است — مخاطب‌های گوشی را نمی‌بیند؛ هر مخاطب را خودت اینجا اضافه کن.';

function load() {
  try {
    const j = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (j && typeof j === 'object' && Array.isArray(j.contacts)) return j;
  } catch { /* start empty */ }
  return { contacts: [] };
}

function save(data) {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
    try { fs.chmodSync(STORE_FILE, 0o600); } catch { /* ignore */ }
  } catch (err) { console.log('[mini-hermes] contacts save failed:', err.message); }
}

function addContact(userId, c) {
  const name = String((c && c.name) || '').trim();
  if (!name) return { ok: false, error: 'نام مخاطب را بگو.' };
  const phone = String((c && c.phone) || '').trim();
  const data = load();
  const dup = data.contacts.find((x) => x.userId === userId && x.name.toLowerCase() === name.toLowerCase());
  if (dup) return { ok: false, error: `«${name}» همین حالا در فهرست هست.` };
  const item = {
    id: `ct${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    userId,
    name: name.slice(0, 120),
    phone: phone.slice(0, 40),
    note: String((c && c.note) || '').slice(0, 300),
    createdAt: new Date().toISOString(),
  };
  data.contacts.push(item);
  save(data);
  return { ok: true, contact: item, limitNote: LIMIT_NOTE };
}

function listContacts(userId) {
  const data = load();
  const arr = data.contacts.filter((x) => x.userId === userId)
    .sort((a, b) => a.name.localeCompare(b.name, 'fa'));
  return { ok: true, contacts: arr, count: arr.length, limitNote: LIMIT_NOTE };
}

function searchContacts(userId, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return { ok: false, error: 'نام یا شماره را برای جست‌وجو بگو.' };
  const data = load();
  const arr = data.contacts.filter((x) => x.userId === userId
    && (x.name.toLowerCase().includes(q) || String(x.phone).includes(q)
      || String(x.note).toLowerCase().includes(q)));
  return { ok: true, contacts: arr, count: arr.length, query, limitNote: LIMIT_NOTE };
}

function removeContact(userId, name, opts = {}) {
  const n = String(name || '').trim();
  if (!n) return { ok: false, error: 'نام مخاطب را بگو.' };
  const data = load();
  const i = data.contacts.findIndex((x) => x.userId === userId && x.name.toLowerCase() === n.toLowerCase());
  if (i < 0) return { ok: false, error: `«${n}» در فهرست نیست.` };
  const gone = data.contacts[i];
  // APPROVAL GATE (user 2026-12-02 00:20): remove is irreversible —
  // propose first (تایید/لغو card, 5-min expiry, single use); the
  // server 'skill-confirm' executor re-runs with confirmed:true on
  // تایید, carrying confirmArgs so the action survives the re-run.
  if (!opts || opts.confirmed !== true) {
    return approval.propose('contact-delete',
      `مخاطب «${gone.name}»${gone.phone ? ` (${gone.phone})` : ''} از فهرست ربات حذف شود؟ این کار برگشت ندارد.`,
      { action: 'remove', name: gone.name });
  }
  data.contacts.splice(i, 1);
  save(data);
  return { ok: true, removed: gone };
}

module.exports = { addContact, listContacts, searchContacts, removeContact, LIMIT_NOTE, STORE_FILE };
