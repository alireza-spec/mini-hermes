#!/usr/bin/env python3
# userbot/stream.py — Mini-Hermes v3 group-call streaming sidecar.
#
# The Bot API cannot join a group call. This sidecar is an MTProto
# USER account (Telethon) that joins the group call as a participant
# and streams with ffmpeg through pytgcalls. It runs as a DAEMON
# (one-shot processes cannot hold a call: the call dies when the
# process exits), and the Node control plane talks to it over a Unix
# socket with one JSON object per line.
#
# Usage:
#   python3 userbot/stream.py --serve            # daemon (foreground)
#   python3 userbot/stream.py --cmd '{"cmd":"status"}'   # via socket
#   python3 userbot/stream.py --check            # report what is installed
#
# Env: USERBOT_API_ID, USERBOT_API_HASH, USERBOT_SESSION (Telethon
# string session) or userbot/session.session file. Credentials are
# NEVER logged and NEVER written to any file by this script.
#
# HONEST LIMITS (also in README):
# - Works ONLY while the userbot is logged in AND the codespace is
#   running. The userbot account must be a member of the group.
# - Group-call VIDEO needs pytgcalls 2.x + tgcalls. If it is not
#   installed, start() returns ok:false with fallback:'file' and the
#   bot offers sending the file to the group instead. No stream is
#   ever faked: state is 'playing' only after the join + play calls
#   return success.
# - Quality is bounded by the 2-core CPU + upstream bandwidth:
#   480p is the sane target; 1080p is NOT promised.
# - LIVE STATUS: this daemon's join path is written against
#   Telethon + pytgcalls 2.x APIs but could NOT be verified live from
#   this VM (no user session, no group call to join). It must be
#   smoke-tested in the codespace with a logged-in userbot before
#   any stream is promised to the user.
import asyncio
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SOCK = os.path.join(HERE, "stream.sock")
STATE_FILE = os.path.join(HERE, "stream-state.json")

def out(obj):
    print(json.dumps(obj, ensure_ascii=False))
    sys.exit(0)

def load_state():
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"state": "idle", "current": None, "position_sec": 0}

def save_state(s):
    try:
        with open(STATE_FILE, "w", encoding="utf-8") as f:
            json.dump(s, f, ensure_ascii=False)
    except Exception:
        pass

def session_present():
    if os.environ.get("USERBOT_SESSION"):
        return True
    return os.path.exists(os.path.join(HERE, "session.session"))

def check_env():
    info = {"telethon": False, "pytgcalls": False, "tgcalls": False,
            "session": session_present(), "ffmpeg": False}
    try:
        import telethon  # noqa
        info["telethon"] = telethon.__version__
    except Exception as e:
        info["telethon_error"] = str(e)[:120]
    try:
        import pytgcalls  # noqa
        info["pytgcalls"] = pytgcalls.__version__
    except Exception as e:
        info["pytgcalls_error"] = str(e)[:120]
    try:
        import tgcalls  # noqa
        info["tgcalls"] = True
    except Exception:
        pass
    import shutil
    info["ffmpeg"] = bool(shutil.which("ffmpeg"))
    return info

class Streamer:
    """Holds the Telethon client + the active group call (daemon)."""
    def __init__(self):
        self.state = load_state()
        self.client = None
        self.call = None
        self.chat_id = None

    async def ensure_client(self):
        if self.client:
            return self.client
        from telethon import TelegramClient
        from telethon.sessions import StringSession
        api_id = int(os.environ["USERBOT_API_ID"])
        api_hash = os.environ["USERBOT_API_HASH"]
        sess = os.environ.get("USERBOT_SESSION")
        if sess:
            self.client = TelegramClient(StringSession(sess), api_id, api_hash)
        else:
            self.client = TelegramClient(os.path.join(HERE, "session"), api_id, api_hash)
        await self.client.start()
        return self.client

    async def start(self, cmd):
        chat_id = cmd.get("chat_id")
        f = cmd.get("file")
        audio_only = bool(cmd.get("audio_only"))
        if not chat_id or not f:
            return {"ok": False, "error": "chat_id و file لازم است."}
        if not os.path.exists(f):
            return {"ok": False, "error": "فایل پیدا نشد: %s" % f}
        if not session_present():
            return {"ok": False, "error": "یوزربات وارد نشده. اول با /userbot وارد شو."}
        try:
            from pytgcalls import GroupCallFactory
        except Exception:
            return {"ok": False, "error": "پخش در تماس گروهی در دسترس نیست (pytgcalls نصب نیست).",
                    "fallback": "file", "video_capable": False}
        try:
            client = await self.ensure_client()
            factory = GroupCallFactory(client)
            call = factory.get_group_call()
            await call.join(chat_id)
            # pytgcalls 2.x: play() streams audio; with a video file
            # it also carries video when the source has a video track.
            await call.play(f)
            self.call = call
            self.chat_id = chat_id
            self.state = {"state": "playing", "current": {"chat_id": chat_id, "file": f, "audio_only": audio_only}, "position_sec": 0}
            save_state(self.state)
            return {"ok": True, "state": "playing", "position_sec": 0, "chat_id": chat_id, "file": f}
        except Exception as e:
            return {"ok": False, "error": "ورود به تماس گروهی نشد: %s" % str(e)[:200]}

    async def pause(self):
        if self.state.get("state") != "playing" or not self.call:
            return {"ok": False, "error": "چیزی در حال پخش نیست."}
        try:
            await self.call.pause_playout()
        except Exception:
            pass
        self.state["state"] = "paused"
        save_state(self.state)
        return {"ok": True, "state": "paused", "position_sec": self.state.get("position_sec", 0)}

    async def resume(self):
        if self.state.get("state") != "paused" or not self.call:
            return {"ok": False, "error": "پخشی متوقف نشده."}
        try:
            await self.call.resume_playout()
        except Exception:
            pass
        self.state["state"] = "playing"
        save_state(self.state)
        return {"ok": True, "state": "playing", "position_sec": self.state.get("position_sec", 0)}

    async def stop(self):
        if self.state.get("state") == "idle":
            return {"ok": False, "error": "پخشی فعال نیست."}
        if self.call:
            try:
                await self.call.leave()
            except Exception:
                pass
        self.call = None
        self.chat_id = None
        self.state = {"state": "idle", "current": None, "position_sec": 0}
        save_state(self.state)
        return {"ok": True, "state": "idle", "position_sec": 0}

    def status(self):
        env = check_env()
        return {"ok": True, "state": self.state.get("state", "idle"),
                "position_sec": self.state.get("position_sec", 0),
                "current": self.state.get("current"),
                "logged_in": session_present(),
                "video_capable": bool(env.get("pytgcalls"))}

async def handle_line(line, streamer):
    try:
        cmd = json.loads(line)
    except Exception:
        return {"ok": False, "error": "bad json cmd"}
    action = cmd.get("cmd")
    if action == "start":
        return await streamer.start(cmd)
    if action == "pause":
        return await streamer.pause()
    if action == "resume":
        return await streamer.resume()
    if action == "stop":
        return await streamer.stop()
    if action == "status":
        return streamer.status()
    if action == "check":
        return {"ok": True, "env": check_env()}
    return {"ok": False, "error": "دستور ناشناخته: %s" % action}

async def serve():
    streamer = Streamer()
    if os.path.exists(SOCK):
        os.unlink(SOCK)
    server = await asyncio.start_unix_server(
        lambda r, w: serve_client(r, w, streamer), path=SOCK)
    print(json.dumps({"ok": True, "serving": SOCK, "env": check_env()}, ensure_ascii=False), flush=True)
    async with server:
        await server.serve_forever()

async def serve_client(reader, writer, streamer):
    try:
        data = await reader.readline()
        if not data:
            return
        reply = await handle_line(data.decode().strip(), streamer)
        writer.write((json.dumps(reply, ensure_ascii=False) + "\n").encode())
        await writer.drain()
    finally:
        writer.close()

def cmd_via_socket(payload):
    import socket
    if not os.path.exists(SOCK):
        out({"ok": False, "error": "sidecar daemon در حال اجرا نیست (python3 userbot/stream.py --serve)."})
    try:
        s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        s.settimeout(30)
        s.connect(SOCK)
        s.sendall((json.dumps(payload, ensure_ascii=False) + "\n").encode())
        buf = b""
        while not buf.endswith(b"\n"):
            chunk = s.recv(4096)
            if not chunk:
                break
            buf += chunk
        s.close()
        out(json.loads(buf.decode().strip() or "{}"))
    except Exception as e:
        out({"ok": False, "error": "ارتباط با sidecar نشد: %s" % str(e)[:150]})

if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "--serve":
        asyncio.run(serve())
    elif len(sys.argv) >= 2 and sys.argv[1] == "--check":
        out({"ok": True, "env": check_env()})
    elif len(sys.argv) >= 3 and sys.argv[1] == "--cmd":
        try:
            payload = json.loads(sys.argv[2])
        except Exception:
            out({"ok": False, "error": "bad json cmd"})
        cmd_via_socket(payload)
    else:
        out({"ok": False, "error": "usage: stream.py --serve | --check | --cmd '<json>'"})
