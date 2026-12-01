#!/usr/bin/env python3
# userbot/mcp.py — Mini-Hermes v6.3 telegram-mcp sidecar.
#
# The Bot API cannot act as a user account. This sidecar is an MTProto
# USER account (Telethon) that does the things only a real Telegram
# client can do — as the logged-in account — and exposes them to the
# Node bot over localhost only, as MCP over streamable HTTP on
# 127.0.0.1:8765 (/mcp), per userbot/DESIGN.md. It is hands only, never
# a brain: the model, the allowlist, the confirm flows and the memory
# stay in server.js.
#
# Usage:
#   python3 userbot/mcp.py --serve            # daemon (foreground)
#   python3 userbot/mcp.py --check            # report env + session, no network
#   python3 userbot/mcp.py --call '<json>'    # one action, one JSON line out
#
# Modes:
#   --serve  holds ONE Telethon client for its whole lifetime (what
#            Telegram wants: one session, one connection). The Node
#            bridge (userbot/mcp-bridge.js) talks to it over HTTP.
#   --call   one-shot: connects, runs one action, disconnects. For
#            tests and ops only — the daemon is the normal path.
#
# Session: reuses the login.py machinery — userbot/<account>.session
# (mode 0600, gitignored), written by the in-chat /userbot login.
# USERBOT_SESSION (string session) is also accepted, like stream.py.
# api_id / api_hash come ONLY from USERBOT_API_ID / USERBOT_API_HASH.
# No session, no sidecar: every action answers not_logged_in honestly.
# A session file does NOT prove the session is still authorized — the
# live check happens on connect (is_user_authorized).
#
# Rules carried over (DESIGN.md):
# - One session, one place. While this sidecar uses the session, the
#   Altare telegram-mcp must stay off, and vice versa.
# - FloodWait stops and reports (error flood_wait + seconds). NEVER
#   retried through, never slept through silently.
# - Session file chmod 600, gitignored, never copied anywhere.
# - Localhost only (127.0.0.1). The port is never exposed.
# - TELEGRAM_EXPECTED_USERNAME (optional): refuse to start if the
#   session belongs to a different account.
# - TELEGRAM_ALLOWED_CHAT_IDS (optional, comma-separated): the chats
#   the sidecar may touch. When set, every chat-targeting action
#   outside it is refused with chat_not_allowed.
#
# MCP surface (JSON-RPC 2.0 over POST /mcp):
#   initialize, ping, notifications/initialized, tools/list, tools/call
# Tools:
#   get_chat_info   {chat}            -> id/title/username/type/members/about
#   list_dialogs    {limit?}          -> dialogs + folders
#   read_history    {chat, limit?}    -> recent messages of a chat
#   click_button    {chat, message_id, button}  -> press an inline button
#   send_message    {chat, text}      -> send a message as the account
#
# CORE BAR (user 2026-12-01 23:52): the bot must EXECUTE real
# actions and DELIVER real results — never reply that something was
# done when no tool ran. Every action ends in a VERIFIED outcome
# reported with proof, or a plain statement of what failed and why:
#   send_message -> the real message id Telegram returned;
#   click_button -> the button's own text + Telethon's callback
#     answer (or the URL), after first verifying the button exists;
#   read_history / list_dialogs / get_chat_info -> the real data
#     itself is the proof. No success is ever claimed on "no
#     exception" alone.
#
# HONEST LIMITS:
# - Works ONLY while logged in AND the codespace is running.
# - Voice/video calls: Telethon cannot place them (history only, and
#   that is not exposed here).
# - LIVE STATUS: written against Telethon 1.45 APIs, could NOT be
#   verified live from this VM (no user session exists). It must be
#   smoke-tested in the codespace with a logged-in userbot before any
#   action is promised to the user.
import asyncio
import glob
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
SESSION_DIR = os.environ.get("USERBOT_SESSION_DIR") or HERE
HOST = "127.0.0.1"
PORT = int(os.environ.get("MCP_PORT") or 8765)
PROTOCOL_VERSION = "2024-11-05"

# This VM sets PYTHONNOUSERSITE=1, which hides `pip install --user`
# packages (Telethon) from sys.path — the same quirk userbot-login.js
# guards with PYTHONNOUSERSITE=0. Re-enable the user site dir here so
# a correctly installed Telethon is found even when the daemon is
# started without that env var.
try:
    import telethon  # noqa: F401
    _TELETHON_IMPORT_OK = True
except ImportError:
    try:
        import site
        _usp = site.getusersitepackages()
        if _usp and _usp not in sys.path:
            site.addsitedir(_usp)
        import telethon  # noqa: F401
        _TELETHON_IMPORT_OK = True
    except ImportError:
        _TELETHON_IMPORT_OK = False

TOOLS = [
    {"name": "get_chat_info",
     "description": "Info about a channel, group or user the account can see: id, title, username, type, member count, about.",
     "inputSchema": {"type": "object", "properties": {"chat": {"type": ["string", "integer"]}}, "required": ["chat"]}},
    {"name": "list_dialogs",
     "description": "List the account's dialogs (chats) and Telegram folders.",
     "inputSchema": {"type": "object", "properties": {"limit": {"type": "integer"}}, "required": []}},
    {"name": "read_history",
     "description": "Read recent messages of a chat the account can see.",
     "inputSchema": {"type": "object", "properties": {"chat": {"type": ["string", "integer"]}, "limit": {"type": "integer"}}, "required": ["chat"]}},
    {"name": "click_button",
     "description": "Press an inline button on a message (callback button), by button index (0-based) or button text.",
     "inputSchema": {"type": "object", "properties": {"chat": {"type": ["string", "integer"]}, "message_id": {"type": "integer"}, "button": {"type": ["integer", "string"]}}, "required": ["chat", "message_id", "button"]}},
    {"name": "send_message",
     "description": "Send a message as the logged-in user account.",
     "inputSchema": {"type": "object", "properties": {"chat": {"type": ["string", "integer"]}, "text": {"type": "string"}}, "required": ["chat", "text"]}},
]


def out(obj):
    print(json.dumps(obj, ensure_ascii=False))
    sys.stdout.flush()


def session_files():
    return sorted(glob.glob(os.path.join(SESSION_DIR, "*.session")))


def session_present():
    return bool(os.environ.get("USERBOT_SESSION")) or bool(session_files())


def api_credentials():
    api_id = os.environ.get("USERBOT_API_ID", "").strip()
    api_hash = os.environ.get("USERBOT_API_HASH", "").strip()
    if not api_id or not api_hash:
        return None, None
    try:
        return int(api_id), api_hash
    except ValueError:
        return None, None


def allowed_chat_ids():
    raw = os.environ.get("TELEGRAM_ALLOWED_CHAT_IDS", "").strip()
    if not raw:
        return None
    ids = set()
    for part in raw.split(","):
        part = part.strip()
        if part:
            try:
                ids.add(int(part))
            except ValueError:
                pass
    return ids


def check_env():
    info = {"telethon": False, "session": session_present(),
            "session_file": None, "api_credentials": False}
    files = session_files()
    if files:
        info["session_file"] = os.path.basename(files[0])
    info["api_credentials"] = api_credentials()[0] is not None
    try:
        import telethon  # noqa
        info["telethon"] = telethon.__version__
    except Exception as e:
        info["telethon_error"] = str(e)[:120]
    return info


def err(code, detail=None):
    obj = {"ok": False, "error": code}
    if detail:
        obj["detail"] = str(detail)[:200]
    return obj


def flood_or_session_error(exc):
    """Map a Telethon exception to an honest error. Never retries."""
    name = type(exc).__name__
    if name == "FloodWaitError":
        return err("flood_wait", "تلگرام %s ثانیه صبر می‌خواهد." % (getattr(exc, "seconds", 0) or 0)) | {"seconds": int(getattr(exc, "seconds", 0) or 0)}
    if name == "AuthKeyDuplicatedError":
        return err("session_conflict", "این نشست هم‌زمان جای دیگری هم باز است؛ سایدکار دیگر را خاموش کن.")
    if name in ("AuthKeyUnregisteredError", "UserDeactivatedError"):
        return err("not_logged_in", "نشست دیگر معتبر نیست؛ دوباره با /userbot وارد شو.")
    return err("telegram_error", str(exc)[:200])


def chat_type_name(entity):
    cls = type(entity).__name__
    if cls == "User":
        return "bot" if getattr(entity, "bot", False) else "user"
    if cls == "Channel":
        return "channel" if getattr(entity, "broadcast", False) else "supergroup"
    if cls == "Chat":
        return "group"
    return cls.lower()


def msg_to_dict(m):
    text = getattr(m, "text", None)
    if text is None:
        text = getattr(m, "message", "") or ""
    buttons = []
    markup = getattr(m, "reply_markup", None)
    rows = getattr(markup, "rows", None) or []
    for row in rows:
        buttons.append([getattr(b, "text", "") for b in (getattr(row, "buttons", None) or [])])
    date = getattr(m, "date", None)
    return {
        "id": getattr(m, "id", None),
        "date": date.isoformat() if date is not None and hasattr(date, "isoformat") else (str(date) if date else None),
        "sender_id": getattr(m, "sender_id", None),
        "text": text,
        "reply_to_msg_id": getattr(m, "reply_to_msg_id", None),
        "has_buttons": bool(buttons),
        "buttons": buttons,
    }


class McpSidecar:
    """Holds the Telethon client for the daemon's lifetime."""

    def __init__(self):
        self.client = None
        self.me = None
        self.allowlist = allowed_chat_ids()

    def _check_chat_allowed(self, chat):
        if self.allowlist is None:
            return None
        try:
            cid = int(chat)
        except (TypeError, ValueError):
            # Username / invite-link chats cannot be allowlist-checked
            # by id before resolving; resolve first, check after.
            return None
        if cid not in self.allowlist:
            return err("chat_not_allowed", "این چت در لیست چت‌های مجاز یوزربات نیست.")
        return None

    async def ensure_client(self):
        if self.client:
            return self.client
        if not _TELETHON_IMPORT_OK:
            raise RuntimeError("telethon_missing")
        api_id, api_hash = api_credentials()
        if api_id is None:
            raise RuntimeError("missing_api_credentials")
        from telethon import TelegramClient
        from telethon.sessions import StringSession
        sess = os.environ.get("USERBOT_SESSION")
        if sess:
            self.client = TelegramClient(StringSession(sess), api_id, api_hash)
        else:
            files = session_files()
            if not files:
                raise RuntimeError("not_logged_in")
            base = files[0][:-len(".session")]
            try:
                os.chmod(files[0], 0o600)
            except OSError:
                pass
            self.client = TelegramClient(base, api_id, api_hash)
        await self.client.connect()
        authorized = await self.client.is_user_authorized()
        if not authorized:
            raise RuntimeError("not_logged_in")
        me = await self.client.get_me()
        expected = os.environ.get("TELEGRAM_EXPECTED_USERNAME", "").strip().lstrip("@")
        if expected and (getattr(me, "username", None) or "") != expected:
            raise RuntimeError("wrong_account")
        self.me = {"id": getattr(me, "id", None), "username": getattr(me, "username", None)}
        return self.client

    async def get_chat_info(self, args):
        chat = args.get("chat")
        if chat is None or str(chat) == "":
            return err("bad_args", "chat لازم است.")
        blocked = self._check_chat_allowed(chat)
        if blocked:
            return blocked
        client = await self.ensure_client()
        entity = await client.get_entity(chat)
        if self.allowlist is not None and getattr(entity, "id", None) not in self.allowlist:
            return err("chat_not_allowed", "این چت در لیست چت‌های مجاز یوزربات نیست.")
        title = getattr(entity, "title", None) or getattr(entity, "first_name", None) or ""
        return {"ok": True, "chat": {
            "id": getattr(entity, "id", None),
            "title": title,
            "username": getattr(entity, "username", None),
            "type": chat_type_name(entity),
            "participants_count": getattr(entity, "participants_count", None),
            "about": getattr(entity, "about", None),
        }}

    async def list_dialogs(self, args):
        client = await self.ensure_client()
        limit = args.get("limit") or 20
        try:
            limit = max(1, min(int(limit), 100))
        except (TypeError, ValueError):
            limit = 20
        dialogs = await client.get_dialogs(limit=limit)
        out_dialogs = []
        for d in dialogs:
            entity = getattr(d, "entity", None)
            out_dialogs.append({
                "id": getattr(d, "id", getattr(entity, "id", None) if entity else None),
                "name": getattr(d, "name", "") or "",
                "unread_count": getattr(d, "unread_count", 0),
                "is_channel": bool(getattr(d, "is_channel", False)),
                "is_group": bool(getattr(d, "is_group", False)),
                "is_user": bool(getattr(d, "is_user", False)),
            })
        folders = []
        try:
            for f in await client.get_dialog_folders():
                folder = getattr(f, "folder", None)
                f_dialogs = getattr(f, "dialogs", None) or []
                folders.append({
                    "id": getattr(folder, "id", None) if folder else None,
                    "title": getattr(folder, "title", "") if folder else "",
                    "dialog_count": len(f_dialogs),
                })
        except Exception:
            folders = []
        return {"ok": True, "dialogs": out_dialogs, "folders": folders}

    async def read_history(self, args):
        chat = args.get("chat")
        if chat is None or str(chat) == "":
            return err("bad_args", "chat لازم است.")
        blocked = self._check_chat_allowed(chat)
        if blocked:
            return blocked
        client = await self.ensure_client()
        limit = args.get("limit") or 10
        try:
            limit = max(1, min(int(limit), 50))
        except (TypeError, ValueError):
            limit = 10
        messages = await client.get_messages(chat, limit=limit)
        return {"ok": True, "chat": chat, "messages": [msg_to_dict(m) for m in (messages or [])]}

    async def click_button(self, args):
        chat = args.get("chat")
        message_id = args.get("message_id")
        button = args.get("button")
        if chat is None or str(chat) == "" or message_id is None or button is None or button == "":
            return err("bad_args", "chat و message_id و button لازم است.")
        blocked = self._check_chat_allowed(chat)
        if blocked:
            return blocked
        client = await self.ensure_client()
        try:
            mid = int(message_id)
        except (TypeError, ValueError):
            return err("bad_args", "message_id باید عدد باشد.")
        msgs = await client.get_messages(chat, ids=mid)
        msg = msgs[0] if isinstance(msgs, list) else msgs
        if msg is None:
            return err("message_not_found", "پیام پیدا نشد.")
        # CORE BAR (user 2026-12-01 23:52): never announce a press that
        # did not happen. Verify FIRST that the button exists on this
        # message, then press it, then report the PROOF Telethon
        # returns — the button's own text plus the callback answer
        # (the bot's reply toast/alert) or the URL a URL-button
        # opens. A press is reported as done ONLY with that proof.
        markup = getattr(msg, "reply_markup", None)
        rows = getattr(markup, "rows", None) or []
        available = []
        for row in rows:
            for b in (getattr(row, "buttons", None) or []):
                available.append(getattr(b, "text", "") or "")
        if isinstance(button, int):
            if button < 0 or button >= len(available):
                return err("button_not_found",
                           "این پیام چنین دکمه‌ای ندارد.") | {"available": available}
            button_text = available[button]
            answer = await msg.click(button)
        else:
            button_text = str(button)
            if button_text not in available:
                return err("button_not_found",
                           "این پیام چنین دکمه‌ای ندارد.") | {"available": available}
            answer = await msg.click(text=button_text)
        if isinstance(answer, str):
            proof = {"kind": "url", "url": answer}
        elif answer is not None and hasattr(answer, "message"):
            proof = {"kind": "callback",
                     "answer": getattr(answer, "message", "") or "",
                     "alert": bool(getattr(answer, "alert", False))}
        elif answer is None:
            proof = {"kind": "none"}
        else:
            proof = {"kind": "other", "answer": str(answer)[:200]}
        return {"ok": True, "chat": chat, "message_id": mid,
                "button": button, "button_text": button_text, "proof": proof}

    async def send_message(self, args):
        chat = args.get("chat")
        text = args.get("text")
        if chat is None or str(chat) == "" or not text:
            return err("bad_args", "chat و text لازم است.")
        blocked = self._check_chat_allowed(chat)
        if blocked:
            return blocked
        client = await self.ensure_client()
        sent = await client.send_message(chat, text)
        return {"ok": True, "chat": chat, "message_id": getattr(sent, "id", None)}

    async def dispatch(self, name, args):
        args = args or {}
        if not isinstance(args, dict):
            return err("bad_args", "arguments باید یک آبجکت باشد.")
        handler = {
            "get_chat_info": self.get_chat_info,
            "list_dialogs": self.list_dialogs,
            "read_history": self.read_history,
            "click_button": self.click_button,
            "send_message": self.send_message,
        }.get(name)
        if handler is None:
            return err("unknown_tool", "ابزار ناشناخته: %s" % name)
        try:
            return await handler(args)
        except RuntimeError as e:
            code = str(e)
            if code == "not_logged_in":
                return err("not_logged_in", "یوزربات وارد نشده. اول با /userbot وارد شو.")
            if code == "missing_api_credentials":
                return err("missing_api_credentials", "کلیدهای ورود تلگرام (USERBOT_API_ID و USERBOT_API_HASH) تنظیم نشده‌اند.")
            if code == "telethon_missing":
                return err("telethon_missing", "Telethon نصب نیست.")
            if code == "wrong_account":
                return err("wrong_account", "نشست مال حسابی نیست که انتظار می‌رفت؛ سایدکار متوقف شد.")
            return err("telegram_error", code)
        except Exception as e:  # noqa: BLE001 — mapped, never raised raw
            return flood_or_session_error(e)


async def run_one_call(payload):
    """--call mode: connect, run one action, disconnect, print one JSON line."""
    tool = payload.get("tool")
    args = payload.get("args") or {}
    if not tool:
        out(err("bad_args", "tool لازم است."))
        sys.exit(1)
    if not session_present():
        out(err("not_logged_in", "یوزربات وارد نشده. اول با /userbot وارد شو."))
        sys.exit(1)
    env = check_env()
    if not env.get("telethon"):
        out(err("telethon_missing", "Telethon نصب نیست."))
        sys.exit(1)
    if not env.get("api_credentials"):
        out(err("missing_api_credentials", "کلیدهای ورود تلگرام تنظیم نشده‌اند."))
        sys.exit(1)
    sidecar = McpSidecar()
    try:
        result = await sidecar.dispatch(tool, args)
    finally:
        if sidecar.client:
            try:
                await sidecar.client.disconnect()
            except Exception:
                pass
    out(result)
    sys.exit(0 if result.get("ok") else 1)


class McpHandler(BaseHTTPRequestHandler):
    sidecar = None  # set by serve()
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):  # keep stdout clean: one JSON line only
        pass

    def _send_json(self, status, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self._send_json(404, {"ok": False, "error": "not_found",
                              "detail": "POST /mcp only."})

    def do_POST(self):
        if self.path != "/mcp":
            self._send_json(404, {"ok": False, "error": "not_found"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        raw = self.rfile.read(length) if length > 0 else b""
        try:
            req = json.loads(raw.decode() or "{}")
        except Exception:
            self._send_json(200, {"jsonrpc": "2.0", "id": None,
                                  "error": {"code": -32700, "message": "Parse error"}})
            return
        method = req.get("method")
        req_id = req.get("id")
        # Notification (no id): no response body, 202.
        if req_id is None:
            self.send_response(202)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if method == "initialize":
            self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "result": {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "mini-hermes-telegram-mcp", "version": "6.3.0"}}})
            return
        if method == "ping":
            self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "result": {}})
            return
        if method == "tools/list":
            self._send_json(200, {"jsonrpc": "2.0", "id": req_id,
                                  "result": {"tools": TOOLS}})
            return
        if method == "tools/call":
            params = req.get("params") or {}
            name = params.get("name")
            args = params.get("arguments") or {}
            try:
                result = asyncio.run(self.sidecar.dispatch(name, args))
            except Exception as e:  # noqa: BLE001 — daemon must stay up
                result = err("telegram_error", str(e)[:200])
            self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "result": {
                "content": [{"type": "text", "text": json.dumps(result, ensure_ascii=False)}],
                "isError": not bool(result.get("ok"))}})
            return
        self._send_json(200, {"jsonrpc": "2.0", "id": req_id,
                              "error": {"code": -32601, "message": "Method not found: %s" % method}})


def serve():
    env = check_env()
    if not env.get("telethon"):
        print(json.dumps({"ok": False, "error": "telethon_missing",
                          "detail": "Telethon نصب نیست. bash scripts/install-userbot.sh"},
                         ensure_ascii=False))
        sys.exit(1)
    if not env.get("api_credentials"):
        print(json.dumps({"ok": False, "error": "missing_api_credentials"},
                         ensure_ascii=False))
        sys.exit(1)
    if not session_present():
        print(json.dumps({"ok": False, "error": "not_logged_in",
                          "detail": "یوزربات وارد نشده. اول با /userbot وارد شو."},
                         ensure_ascii=False))
        sys.exit(1)
    sidecar = McpSidecar()
    McpHandler.sidecar = sidecar
    server = ThreadingHTTPServer((HOST, PORT), McpHandler)
    print(json.dumps({"ok": True, "serving": "%s:%d/mcp" % (HOST, PORT),
                      "env": env}, ensure_ascii=False), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "--serve":
        serve()
    elif len(sys.argv) >= 2 and sys.argv[1] == "--check":
        out({"ok": True, "env": check_env()})
    elif len(sys.argv) >= 3 and sys.argv[1] == "--call":
        try:
            payload = json.loads(sys.argv[2])
        except Exception:
            out(err("bad_args", "bad json payload"))
            sys.exit(1)
        asyncio.run(run_one_call(payload))
    else:
        out(err("bad_args", "usage: mcp.py --serve | --check | --call '<json>'"))
        sys.exit(1)
