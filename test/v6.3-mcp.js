// test/v6.3-mcp.js — Mini-Hermes v6.3 telegram-mcp sidecar tests.
// Standalone: `node test/v6.3-mcp.js`, exit 0 = pass.
// OFFLINE ONLY: no real Telegram calls, no network, no real login.
// Telethon is replaced by a fake package on PYTHONPATH that records
// every client call to a JSON-lines log, so the tests prove each
// action builds the right request — and that the not-logged-in,
// FloodWait, wrong-account and allowlist paths answer honestly.
// The daemon is exercised for real over HTTP on 127.0.0.1:18765
// (test port, never the real 8765) via userbot/mcp-bridge.js.
'use strict';

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const MCP_PY = path.join(ROOT, 'userbot', 'mcp.py');
const SERVER_JS = path.join(ROOT, 'server.js');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v6.3-mcp-'));
const fakeDir = path.join(tmpDir, 'fake-telethon');
const sessionDir = path.join(tmpDir, 'sessions');
fs.mkdirSync(path.join(fakeDir, 'telethon'), { recursive: true });
fs.mkdirSync(sessionDir, { recursive: true });
const logFile = path.join(tmpDir, 'calls.jsonl');

// A fake session file (login.py would have written it, mode 0600).
fs.writeFileSync(path.join(sessionDir, '989121234567.session'), '');
fs.chmodSync(path.join(sessionDir, '989121234567.session'), 0o600);

fs.writeFileSync(path.join(fakeDir, 'telethon', '__init__.py'),
  '__version__ = "1.45.0-fake"\nfrom .client import TelegramClient\n');
fs.writeFileSync(path.join(fakeDir, 'telethon', 'sessions.py'),
  'class StringSession:\n    def __init__(self, s=""):\n        self.s = s\n');
fs.writeFileSync(path.join(fakeDir, 'telethon', 'errors.py'),
  'class FloodWaitError(Exception):\n'
  + '    def __init__(self, seconds=0):\n'
  + '        super().__init__("FloodWaitError")\n'
  + '        self.seconds = seconds\n'
  + 'class AuthKeyDuplicatedError(Exception):\n    pass\n');

const fakeClient = `
import json, os
from datetime import datetime, timezone

LOG = os.environ.get("FAKE_TELETHON_LOG", "")
MODE = os.environ.get("FAKE_TELETHON_MODE", "normal")

def _log(event, **kw):
    if not LOG:
        return
    try:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(json.dumps({"event": event, **kw}, ensure_ascii=False) + "\\n")
    except Exception:
        pass

class FloodWaitError(Exception):
    def __init__(self, seconds=0):
        super().__init__("FloodWaitError")
        self.seconds = seconds

class AuthKeyDuplicatedError(Exception):
    pass

class _Button:
    def __init__(self, text):
        self.text = text

class _Row:
    def __init__(self, texts):
        self.buttons = [_Button(t) for t in texts]

class _Markup:
    def __init__(self, rows):
        self.rows = [_Row(r) for r in rows]

class Channel:
    def __init__(self, id, title, username=None, broadcast=True, megagroup=False, participants_count=1234, about="A test channel"):
        self.id = id; self.title = title; self.username = username
        self.broadcast = broadcast; self.megagroup = megagroup
        self.participants_count = participants_count; self.about = about

class Chat:
    def __init__(self, id, title):
        self.id = id; self.title = title

class User:
    def __init__(self, id, username=None, first_name="Test", bot=False):
        self.id = id; self.username = username; self.first_name = first_name; self.bot = bot

class Dialog:
    def __init__(self, entity, name, unread_count=0, is_channel=False, is_group=False, is_user=False):
        self.entity = entity; self.name = name; self.unread_count = unread_count
        self.is_channel = is_channel; self.is_group = is_group; self.is_user = is_user
        self.id = getattr(entity, "id", None)

class _Folder:
    def __init__(self, id, title):
        self.id = id; self.title = title

class DialogFolder:
    def __init__(self, folder, dialogs):
        self.folder = folder; self.dialogs = dialogs

class _CallbackAnswer:
    # What Telethon's Message.click() returns for a callback button:
    # the bot's answer (toast/alert text) — the proof the press landed.
    def __init__(self, message="", alert=False):
        self.message = message; self.alert = alert

class Message:
    def __init__(self, id, text, sender_id=777, buttons=None):
        self.id = id; self.text = text; self.message = text
        self.date = datetime(2026, 12, 1, 20, 0, 0, tzinfo=timezone.utc)
        self.sender_id = sender_id; self.reply_to_msg_id = None
        self.reply_markup = _Markup(buttons) if buttons else None
    async def click(self, i=None, text=None):
        if MODE == "flood":
            raise FloodWaitError(42)
        _log("click", message_id=self.id, index=i, text=text)
        return _CallbackAnswer("\\u062b\\u0628\\u062a \\u0634\\u062f")

class TelegramClient:
    def __init__(self, session, api_id, api_hash):
        self.session = session; self.api_id = api_id; self.api_hash = api_hash
        _log("init", session=str(session))
    async def connect(self):
        _log("connect")
    async def disconnect(self):
        _log("disconnect")
    async def is_user_authorized(self):
        return MODE != "unauthorized"
    async def get_me(self):
        if MODE == "wrong_account":
            return User(555, username="other_account", first_name="Other")
        return User(444, username="soma_test", first_name="Soma")
    async def get_entity(self, chat):
        _log("get_entity", chat=str(chat))
        if MODE == "flood":
            raise FloodWaitError(42)
        if isinstance(chat, int) or (isinstance(chat, str) and chat.lstrip("-").isdigit()):
            return Channel(int(chat), "Test Channel %s" % chat, username="testchannel")
        if chat == "@testchannel":
            return Channel(-1001234567890, "Test Channel", username="testchannel")
        if chat == "@testbot":
            return User(777000, username="testbot", first_name="Test Bot", bot=True)
        return Channel(-100999, "Unknown", username=None)
    async def get_dialogs(self, limit=20):
        _log("get_dialogs", limit=limit)
        if MODE == "flood":
            raise FloodWaitError(42)
        return [
            Dialog(Channel(-1001234567890, "Test Channel", username="testchannel"), "Test Channel", 2, is_channel=True),
            Dialog(User(123, username="friend", first_name="Friend"), "Friend", 0, is_user=True),
            Dialog(Chat(-100555, "Test Group"), "Test Group", 0, is_group=True),
        ][:limit]
    async def get_dialog_folders(self):
        _log("get_dialog_folders")
        if MODE == "flood":
            raise FloodWaitError(42)
        return [DialogFolder(_Folder(1, "Films"), [1, 2])]
    async def get_messages(self, chat, limit=None, ids=None):
        _log("get_messages", chat=str(chat), limit=limit, ids=ids)
        if MODE == "flood":
            raise FloodWaitError(42)
        if ids is not None:
            return Message(int(ids), "Hello from the bot", buttons=[["\\u062a\\u0627\\u06cc\\u06cc\\u062f", "\\u0644\\u063a\\u0648"]] if int(ids) == 101 else None)
        return [
            Message(101, "First message", buttons=[["\\u062a\\u0627\\u06cc\\u06cc\\u062f", "\\u0644\\u063a\\u0648"]]),
            Message(100, "Second message"),
        ][:limit or 10]
    async def send_message(self, chat, text):
        _log("send_message", chat=str(chat), text=text)
        if MODE == "flood":
            raise FloodWaitError(42)
        return Message(999, text)
`;
fs.writeFileSync(path.join(fakeDir, 'telethon', 'client.py'), fakeClient);

let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, extra) {
  if (cond) { passed++; console.log(`  ok: ${name}`); }
  else { failed++; failures.push(name); console.log(`  FAIL: ${name}${extra ? ' — ' + extra : ''}`); }
}

function baseEnv(extra) {
  return {
    ...process.env,
    PYTHONPATH: fakeDir + (process.env.PYTHONPATH ? path.delimiter + process.env.PYTHONPATH : ''),
    USERBOT_SESSION_DIR: sessionDir,
    USERBOT_API_ID: '123',
    USERBOT_API_HASH: 'dummyhash',
    FAKE_TELETHON_LOG: logFile,
    PYTHONNOUSERSITE: '0',
    ...(extra || {}),
  };
}

function runMcp(args, extraEnv) {
  return spawnSync('python3', [MCP_PY, ...args], {
    encoding: 'utf8', timeout: 30000, env: baseEnv(extraEnv),
  });
}

function parseLastJson(stdout) {
  const lines = String(stdout || '').trim().split('\n').filter(Boolean);
  if (!lines.length) return null;
  try { return JSON.parse(lines[lines.length - 1]); } catch { return { _badJson: true, _raw: lines[lines.length - 1] }; }
}

function readLog() {
  try {
    return String(fs.readFileSync(logFile, 'utf8')).trim().split('\n')
      .filter(Boolean).map((l) => JSON.parse(l));
  } catch { return []; }
}

function clearLog() {
  try { fs.unlinkSync(logFile); } catch { /* no log yet */ }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log('== mcp.py --check (fake telethon, no session needed) ==');
  const chk = runMcp(['--check']);
  const chkJson = parseLastJson(chk.stdout);
  check('--check reports fake telethon + session present',
    chk.status === 0 && chkJson.ok === true && chkJson.env.telethon === '1.45.0-fake' && chkJson.env.session === true,
    `exit=${chk.status} out=${JSON.stringify(chk.stdout)} err=${chk.stderr}`);
  check('--check prints exactly one JSON line, nothing on stderr',
    String(chk.stdout || '').trim().split('\n').length === 1 && !String(chk.stderr || '').trim());

  console.log('== --call: not logged in ==');
  const emptyDir = path.join(tmpDir, 'empty-sessions');
  fs.mkdirSync(emptyDir, { recursive: true });
  const nl = runMcp(['--call', JSON.stringify({ tool: 'list_dialogs', args: {} })],
    { USERBOT_SESSION_DIR: emptyDir });
  const nlJson = parseLastJson(nl.stdout);
  check('no session file -> not_logged_in, exit non-zero, names /userbot',
    nl.status !== 0 && nlJson.ok === false && nlJson.error === 'not_logged_in'
    && /\/userbot/.test(nlJson.detail || ''),
    `exit=${nl.status} out=${JSON.stringify(nl.stdout)}`);
  check('not-logged-in path never touches the network (no connect logged)',
    !readLog().some((e) => e.event === 'connect'));
  const nl2 = runMcp(['--call', JSON.stringify({ tool: 'send_message', args: { chat: '@testchannel', text: 'hi' } })],
    { USERBOT_SESSION_DIR: emptyDir });
  check('send without a session -> not_logged_in too (no fake send)',
    parseLastJson(nl2.stdout).error === 'not_logged_in');

  console.log('== --call: list_dialogs builds the right request ==');
  clearLog();
  const dl = runMcp(['--call', JSON.stringify({ tool: 'list_dialogs', args: { limit: 5 } })]);
  const dlJson = parseLastJson(dl.stdout);
  check('list_dialogs ok, 3 dialogs + 1 folder "Films"',
    dl.status === 0 && dlJson.ok === true && (dlJson.dialogs || []).length === 3
    && (dlJson.folders || []).length === 1 && dlJson.folders[0].title === 'Films'
    && dlJson.folders[0].dialog_count === 2,
    JSON.stringify(dlJson));
  const log = readLog();
  check('client connected, get_dialogs called with limit 5, folders fetched',
    log.some((e) => e.event === 'connect')
    && log.some((e) => e.event === 'get_dialogs' && e.limit === 5)
    && log.some((e) => e.event === 'get_dialog_folders'),
    JSON.stringify(log));
  check('dialog rows carry id/name/unread/type flags',
    dlJson.dialogs[0].id === -1001234567890 && dlJson.dialogs[0].name === 'Test Channel'
    && dlJson.dialogs[0].unread_count === 2 && dlJson.dialogs[0].is_channel === true
    && dlJson.dialogs[1].is_user === true && dlJson.dialogs[2].is_group === true,
    JSON.stringify(dlJson.dialogs));

  console.log('== --call: get_chat_info ==');
  clearLog();
  const info = runMcp(['--call', JSON.stringify({ tool: 'get_chat_info', args: { chat: '@testchannel' } })]);
  const infoJson = parseLastJson(info.stdout);
  check('get_chat_info ok: channel, title, username, members, about',
    info.status === 0 && infoJson.ok === true && infoJson.chat.id === -1001234567890
    && infoJson.chat.title === 'Test Channel' && infoJson.chat.username === 'testchannel'
    && infoJson.chat.type === 'channel' && infoJson.chat.participants_count === 1234
    && infoJson.chat.about === 'A test channel',
    JSON.stringify(infoJson));
  check('get_entity was called with @testchannel',
    readLog().some((e) => e.event === 'get_entity' && e.chat === '@testchannel'));
  const botInfo = runMcp(['--call', JSON.stringify({ tool: 'get_chat_info', args: { chat: '@testbot' } })]);
  check('a bot resolves as type bot',
    parseLastJson(botInfo.stdout).chat.type === 'bot', JSON.stringify(botInfo.stdout));

  console.log('== --call: read_history ==');
  clearLog();
  const hist = runMcp(['--call', JSON.stringify({ tool: 'read_history', args: { chat: '@testchannel', limit: 2 } })]);
  const histJson = parseLastJson(hist.stdout);
  check('read_history ok, 2 messages, buttons serialised',
    hist.status === 0 && histJson.ok === true && (histJson.messages || []).length === 2
    && histJson.messages[0].id === 101 && histJson.messages[0].text === 'First message'
    && histJson.messages[0].has_buttons === true
    && JSON.stringify(histJson.messages[0].buttons) === JSON.stringify([['تایید', 'لغو']])
    && histJson.messages[1].has_buttons === false,
    JSON.stringify(histJson));
  check('get_messages called with the chat and limit 2',
    readLog().some((e) => e.event === 'get_messages' && e.chat === '@testchannel' && e.limit === 2));

  console.log('== --call: click_button (index + text) ==');
  clearLog();
  const clickIdx = runMcp(['--call', JSON.stringify({ tool: 'click_button', args: { chat: '@testchannel', message_id: 101, button: 0 } })]);
  const clickIdxJson = parseLastJson(clickIdx.stdout);
  check('click by index ok, echoes chat/message/button',
    clickIdx.status === 0 && clickIdxJson.ok === true && clickIdxJson.message_id === 101 && clickIdxJson.button === 0,
    JSON.stringify(clickIdxJson));
  check('fake client recorded click with index 0 on message 101',
    readLog().some((e) => e.event === 'click' && e.message_id === 101 && e.index === 0),
    JSON.stringify(readLog()));
  check('click returns PROOF: the button text + the callback answer (core bar)',
    clickIdxJson.button_text === 'تایید' && clickIdxJson.proof
    && clickIdxJson.proof.kind === 'callback' && clickIdxJson.proof.answer === 'ثبت شد',
    JSON.stringify(clickIdxJson));
  clearLog();
  const clickTxt = runMcp(['--call', JSON.stringify({ tool: 'click_button', args: { chat: '@testchannel', message_id: 101, button: 'تایید' } })]);
  check('click by text ok',
    parseLastJson(clickTxt.stdout).ok === true, JSON.stringify(clickTxt.stdout));
  check('fake client recorded click with text تایید',
    readLog().some((e) => e.event === 'click' && e.text === 'تایید'));

  console.log('== --call: click_button proof failures (core bar: no fake press) ==');
  clearLog();
  const clickBadIdx = runMcp(['--call', JSON.stringify({ tool: 'click_button', args: { chat: '@testchannel', message_id: 101, button: 5 } })]);
  const clickBadIdxJson = parseLastJson(clickBadIdx.stdout);
  check('click with an out-of-range index -> button_not_found, lists the real buttons, NO click logged',
    clickBadIdxJson.ok === false && clickBadIdxJson.error === 'button_not_found'
    && JSON.stringify(clickBadIdxJson.available) === JSON.stringify(['تایید', 'لغو'])
    && !readLog().some((e) => e.event === 'click'),
    JSON.stringify(clickBadIdxJson));
  clearLog();
  const clickBadTxt = runMcp(['--call', JSON.stringify({ tool: 'click_button', args: { chat: '@testchannel', message_id: 101, button: 'ناموجود' } })]);
  const clickBadTxtJson = parseLastJson(clickBadTxt.stdout);
  check('click with unknown button text -> button_not_found with the available list',
    clickBadTxtJson.ok === false && clickBadTxtJson.error === 'button_not_found'
    && JSON.stringify(clickBadTxtJson.available) === JSON.stringify(['تایید', 'لغو']),
    JSON.stringify(clickBadTxtJson));
  const clickNoBtn = runMcp(['--call', JSON.stringify({ tool: 'click_button', args: { chat: '@testchannel', message_id: 100, button: 0 } })]);
  const clickNoBtnJson = parseLastJson(clickNoBtn.stdout);
  check('click on a message with no buttons -> button_not_found, available is empty',
    clickNoBtnJson.ok === false && clickNoBtnJson.error === 'button_not_found'
    && Array.isArray(clickNoBtnJson.available) && clickNoBtnJson.available.length === 0,
    JSON.stringify(clickNoBtnJson));
  // NOTE: message_not_found cannot be exercised with this fake — it
  // returns a message for any id. The live path (get_messages -> None)
  // is covered by code review only; see the report.

  console.log('== --call: send_message ==');
  clearLog();
  const send = runMcp(['--call', JSON.stringify({ tool: 'send_message', args: { chat: '@testchannel', text: 'سلام تست' } })]);
  const sendJson = parseLastJson(send.stdout);
  check('send_message ok, returns message_id 999',
    send.status === 0 && sendJson.ok === true && sendJson.message_id === 999,
    JSON.stringify(sendJson));
  check('fake client recorded send_message with the exact text',
    readLog().some((e) => e.event === 'send_message' && e.chat === '@testchannel' && e.text === 'سلام تست'));

  console.log('== --call: bad args / unknown tool ==');
  const bad = runMcp(['--call', JSON.stringify({ tool: 'click_button', args: { chat: '@testchannel', message_id: 101 } })]);
  check('click without button -> bad_args',
    parseLastJson(bad.stdout).error === 'bad_args', JSON.stringify(bad.stdout));
  const unk = runMcp(['--call', JSON.stringify({ tool: 'no_such_tool', args: {} })]);
  check('unknown tool -> unknown_tool, never a crash',
    parseLastJson(unk.stdout).error === 'unknown_tool', JSON.stringify(unk.stdout));
  const noTool = runMcp(['--call', JSON.stringify({ args: {} })]);
  check('call without tool -> bad_args',
    parseLastJson(noTool.stdout).error === 'bad_args', JSON.stringify(noTool.stdout));

  console.log('== --call: FloodWait stops and reports, never retries ==');
  clearLog();
  const flood = runMcp(['--call', JSON.stringify({ tool: 'send_message', args: { chat: '@testchannel', text: 'hi' } })],
    { FAKE_TELETHON_MODE: 'flood' });
  const floodJson = parseLastJson(flood.stdout);
  check('flood -> error flood_wait with seconds 42',
    floodJson.ok === false && floodJson.error === 'flood_wait' && floodJson.seconds === 42,
    JSON.stringify(floodJson));
  check('flood attempted exactly once (no retry through)',
    readLog().filter((e) => e.event === 'send_message').length === 1,
    JSON.stringify(readLog()));

  console.log('== --call: unauthorized session + wrong account ==');
  const unauth = runMcp(['--call', JSON.stringify({ tool: 'list_dialogs', args: {} })],
    { FAKE_TELETHON_MODE: 'unauthorized' });
  check('unauthorized session -> not_logged_in (session file is not proof)',
    parseLastJson(unauth.stdout).error === 'not_logged_in', JSON.stringify(unauth.stdout));
  const wrong = runMcp(['--call', JSON.stringify({ tool: 'list_dialogs', args: {} })],
    { TELEGRAM_EXPECTED_USERNAME: 'someone_else' });
  check('session of another account -> wrong_account',
    parseLastJson(wrong.stdout).error === 'wrong_account', JSON.stringify(wrong.stdout));
  const right = runMcp(['--call', JSON.stringify({ tool: 'list_dialogs', args: {} })],
    { TELEGRAM_EXPECTED_USERNAME: 'soma_test' });
  check('expected username matching the session -> ok',
    parseLastJson(right.stdout).ok === true, JSON.stringify(right.stdout));

  console.log('== --call: chat allowlist ==');
  const denied = runMcp(['--call', JSON.stringify({ tool: 'send_message', args: { chat: 999, text: 'hi' } })],
    { TELEGRAM_ALLOWED_CHAT_IDS: '111' });
  check('chat outside the allowlist -> chat_not_allowed, no send logged',
    parseLastJson(denied.stdout).error === 'chat_not_allowed'
    && !readLog().some((e) => e.event === 'send_message' && e.chat === '999'),
    JSON.stringify(denied.stdout));
  clearLog();
  const allowed = runMcp(['--call', JSON.stringify({ tool: 'send_message', args: { chat: 111, text: 'hi' } })],
    { TELEGRAM_ALLOWED_CHAT_IDS: '111' });
  check('chat inside the allowlist -> send goes through',
    parseLastJson(allowed.stdout).ok === true
    && readLog().some((e) => e.event === 'send_message' && e.chat === '111'),
    JSON.stringify(allowed.stdout));
  const deniedInfo = runMcp(['--call', JSON.stringify({ tool: 'get_chat_info', args: { chat: '@testchannel' } })],
    { TELEGRAM_ALLOWED_CHAT_IDS: '111' });
  check('username chat resolving outside the allowlist -> chat_not_allowed',
    parseLastJson(deniedInfo.stdout).error === 'chat_not_allowed', JSON.stringify(deniedInfo.stdout));

  console.log('== --serve without a session refuses honestly ==');
  const noSessServe = spawnSync('python3', [MCP_PY, '--serve'], {
    encoding: 'utf8', timeout: 15000,
    env: baseEnv({ USERBOT_SESSION_DIR: path.join(tmpDir, 'empty-sessions') }),
  });
  const noSessJson = parseLastJson(noSessServe.stdout);
  check('--serve with no session exits 1 with not_logged_in, binds nothing',
    noSessServe.status !== 0 && noSessJson.ok === false && noSessJson.error === 'not_logged_in',
    `exit=${noSessServe.status} out=${JSON.stringify(noSessServe.stdout)}`);

  console.log('== daemon over HTTP + mcp-bridge.js ==');
  process.env.MCP_PORT = '18765';
  const bridge = require(path.join(ROOT, 'userbot', 'mcp-bridge.js'));
  const daemon = spawn('python3', [MCP_PY, '--serve'], {
    env: baseEnv({ MCP_PORT: '18765' }),
  });
  let daemonOut = '';
  daemon.stdout.setEncoding('utf8');
  daemon.stdout.on('data', (d) => { daemonOut += d; });
  daemon.stderr.setEncoding('utf8');
  daemon.stderr.on('data', () => { /* ignore */ });
  let serving = false;
  for (let i = 0; i < 40 && !serving; i++) {
    await sleep(250);
    serving = daemonOut.includes('"serving"');
  }
  check('daemon prints a serving line on 127.0.0.1:18765', serving, daemonOut.slice(0, 300));
  if (serving) {
    clearLog();
    const st = await bridge.status();
    check('bridge status() -> up, 5 tools listed',
      st.up === true && (st.tools || []).length === 5
      && ['get_chat_info', 'list_dialogs', 'read_history', 'click_button', 'send_message']
        .every((t) => st.tools.includes(t)),
      JSON.stringify(st));
    const dl2 = await bridge.listDialogs(5);
    check('bridge listDialogs -> ok, dialogs through real HTTP',
      dl2.ok === true && (dl2.dialogs || []).length === 3, JSON.stringify(dl2));
    const h2 = await bridge.readHistory('@testchannel', 2);
    check('bridge readHistory -> ok, 2 messages',
      h2.ok === true && (h2.messages || []).length === 2, JSON.stringify(h2));
    const c2 = await bridge.clickButton('@testchannel', 101, 0);
    check('bridge clickButton -> ok, with the callback-answer proof',
      c2.ok === true && c2.message_id === 101 && c2.button_text === 'تایید'
      && c2.proof && c2.proof.kind === 'callback' && c2.proof.answer === 'ثبت شد',
      JSON.stringify(c2));
    const cBad = await bridge.clickButton('@testchannel', 101, 5);
    check('bridge clickButton with a bad index -> ok:false, reason + available buttons passed through',
      cBad.ok === false && /دکمه/.test(cBad.error || '')
      && JSON.stringify(cBad.available) === JSON.stringify(['تایید', 'لغو']),
      JSON.stringify(cBad));
    const s2 = await bridge.sendMessage('@testchannel', 'bridge test');
    check('bridge sendMessage -> ok, message_id 999',
      s2.ok === true && s2.message_id === 999, JSON.stringify(s2));
    const badTool = await bridge.callTool('no_such_tool', {});
    check('bridge unknown tool -> ok:false with a specific reason',
      badTool.ok === false && typeof badTool.error === 'string' && badTool.error.length > 5,
      JSON.stringify(badTool));
    const raw = await new Promise((resolve) => {
      http.request({ host: '127.0.0.1', port: 18765, path: '/mcp', method: 'POST',
        headers: { 'Content-Type': 'application/json' } },
      (res) => {
        let d = '';
        res.on('data', (dChunk) => { d += dChunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: d }));
      }).end(JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'bogus/method', params: {} }));
    });
    let rawJson = null;
    try { rawJson = JSON.parse(raw.body); } catch { /* checked below */ }
    check('unknown JSON-RPC method -> -32601 Method not found',
      raw.status === 200 && rawJson && rawJson.error && rawJson.error.code === -32601,
      JSON.stringify(raw));
  }
  daemon.kill('SIGTERM');
  await sleep(300);

  console.log('== bridge when the sidecar is down ==');
  const downChild = path.join(tmpDir, 'bridge-down.js');
  fs.writeFileSync(downChild,
    "const b = require(process.argv[2]);\n"
    + "b.status().then((r) => console.log(JSON.stringify(r)));\n");
  const down = spawnSync(process.execPath, [downChild, path.join(ROOT, 'userbot', 'mcp-bridge.js')], {
    encoding: 'utf8', timeout: 30000, env: { ...process.env, MCP_PORT: '18766' },
  });
  let downJson = null;
  try { downJson = JSON.parse(String(down.stdout || '').trim()); } catch { /* checked below */ }
  check('bridge status() with no daemon -> up:false, reason names the sidecar',
    downJson && downJson.up === false && /سایدکار/.test(downJson.reason || ''),
    `out=${JSON.stringify(down.stdout)} err=${down.stderr}`);

  console.log('== server.js wiring (static) ==');
  const serverSrc = fs.readFileSync(SERVER_JS, 'utf8');
  check('server.js requires mcp-bridge',
    /require\('\.\/userbot\/mcp-bridge'\)/.test(serverSrc));
  check('server.js has a /mcp command (COMMANDS entry + case + handler)',
    /\{\s*name:\s*'mcp'/.test(serverSrc) && /case 'mcp':/.test(serverSrc)
    && /handleMcpCommand/.test(serverSrc));
  check('server.js /userbot panel has mcp:status + mcp:dialogs buttons',
    /'mcp:status'/.test(serverSrc) && /'mcp:dialogs'/.test(serverSrc));
  check('server.js handles the mcp callback branch',
    /parts\[0\] === 'mcp'/.test(serverSrc));
  check('server.js does not route /mcp through the AI (command case, not free text)',
    /case 'mcp':\s*\n\s*await handleMcpCommand/.test(serverSrc));
  check('server.js click reply reports the proof (button text + bot answer), not just "pressed"',
    /proof\.answer/.test(serverSrc) && /button_text/.test(serverSrc));

  console.log('== session hygiene ==');
  check('no real session file was created in userbot/',
    !fs.existsSync(path.join(ROOT, 'userbot', '989121234567.session')));
  const sessStat = fs.statSync(path.join(sessionDir, '989121234567.session'));
  check('fake session file stayed mode 0600 after the calls',
    (sessStat.mode & 0o777) === 0o600, `mode=${(sessStat.mode & 0o777).toString(8)}`);
  const mcpSrc = fs.readFileSync(MCP_PY, 'utf8');
  check('mcp.py binds 127.0.0.1 only (never 0.0.0.0)',
    /HOST = "127\.0\.0\.1"/.test(mcpSrc) && !/0\.0\.0\.0/.test(mcpSrc));
  check('mcp.py never retries a FloodWait (no sleep/retry on flood)',
    !/time\.sleep|asyncio\.sleep/.test(mcpSrc));

  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  console.log(`\n${passed} passed, ${failed} failed${failed ? ' — ' + failures.join('; ') : ''}`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error('test crashed:', e && e.message ? e.message : e);
  process.exit(1);
});
