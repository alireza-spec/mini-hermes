#!/usr/bin/env python3
# userbot/login.py — Mini-Hermes v4 in-chat userbot login (Telethon CLI).
#
# The Node bot (userbot-login.js) spawns this script per login step.
# Every invocation prints exactly ONE line of JSON to stdout and exits:
#   {"ok": true, ...} on success, {"ok": false, "error": "<code>", ...} on failure.
# Nothing else is printed to stdout. Diagnostics go to stderr (never
# containing secrets) and are ignored by the wrapper.
#
# Subcommands:
#   start --phone +98...                 send the login code, print phone_code_hash
#   complete --phone ... --hash ... --code 12345 [--password ...]
#                                        sign in, write the session file
#   --status                            session-file based login status
#
# Secrets (phone code, 2FA password, api_id, api_hash) are NEVER printed,
# NEVER written to any file, and NEVER logged. They pass through memory
# only — exactly like the awaitingLogin flow in server.js. api_id and
# api_hash come ONLY from env vars USERBOT_API_ID / USERBOT_API_HASH.
#
# Session file: userbot/<phone-digits>.session (mode 0600), e.g.
# userbot/989121234567.session. The digits are the phone number with
# the leading "+" stripped — the filename is the account key, per
# userbot/DESIGN.md ("userbot/<account>.session", one account active
# at a time). USERBOT_SESSION_DIR overrides the directory (tests only).
#
# --status is file-based on purpose: it never imports Telethon and
# never touches the network. A session file means "a login happened
# here"; it does NOT prove the session is still authorized — the live
# check happens when the sidecar connects.
import argparse
import glob
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SESSION_DIR = os.environ.get("USERBOT_SESSION_DIR") or HERE


def out(obj):
    """Print one JSON line to stdout and exit 0/1."""
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()
    sys.exit(0 if obj.get("ok") else 1)


def fail(code, **extra):
    obj = {"ok": False, "error": code}
    obj.update(extra)
    out(obj)


def session_path(phone):
    digits = re.sub(r"\D", "", phone or "")
    return os.path.join(SESSION_DIR, digits + ".session")


def validate_phone(phone):
    """Return a normalized phone (+digits) or None. No logging of the value."""
    if not phone:
        return None
    p = re.sub(r"[\s\-()]", "", str(phone))
    if not re.fullmatch(r"\+\d{7,15}", p):
        return None
    return p


def api_credentials():
    api_id = os.environ.get("USERBOT_API_ID", "").strip()
    api_hash = os.environ.get("USERBOT_API_HASH", "").strip()
    if not api_id or not api_hash:
        return None, None
    try:
        return int(api_id), api_hash
    except ValueError:
        return None, None


def load_telethon():
    try:
        from telethon import TelegramClient
        from telethon.errors import (
            FloodWaitError,
            PhoneCodeExpiredError,
            PhoneCodeInvalidError,
            PhoneNumberInvalidError,
            SessionPasswordNeededError,
        )
    except ImportError:
        fail("telethon_missing")
    return TelegramClient, {
        "flood": FloodWaitError,
        "code_expired": PhoneCodeExpiredError,
        "code_invalid": PhoneCodeInvalidError,
        "phone_invalid": PhoneNumberInvalidError,
        "password_needed": SessionPasswordNeededError,
    }


def map_error(exc, errors):
    """Map a Telethon exception to a specific JSON error. Never leaks values."""
    if isinstance(exc, errors["flood"]):
        seconds = getattr(exc, "seconds", 0) or 0
        fail("flood_wait", seconds=int(seconds))
    if isinstance(exc, errors["password_needed"]):
        fail("password_needed")
    if isinstance(exc, errors["code_invalid"]):
        fail("code_invalid")
    if isinstance(exc, errors["code_expired"]):
        fail("code_expired")
    if isinstance(exc, errors["phone_invalid"]):
        fail("phone_invalid")
    fail("telegram_error", detail=str(exc)[:120])


def cmd_status(_args):
    files = sorted(glob.glob(os.path.join(SESSION_DIR, "*.session")))
    if not files:
        out({"ok": True, "logged_in": False, "account": None})
    account = os.path.splitext(os.path.basename(files[0]))[0]
    out({"ok": True, "logged_in": True, "account": account})


def cmd_start(args):
    phone = validate_phone(args.phone)
    if not phone:
        fail("phone_invalid")
    api_id, api_hash = api_credentials()
    if api_id is None:
        fail("missing_api_credentials")
    TelegramClient, errors = load_telethon()
    import asyncio

    async def run():
        client = TelegramClient(session_path(phone), api_id, api_hash)
        try:
            await client.connect()
            sent = await client.send_code_request(phone)
            return sent.phone_code_hash
        finally:
            try:
                await client.disconnect()
            except Exception:
                pass

    try:
        phone_code_hash = asyncio.run(run())
    except Exception as exc:  # noqa: BLE001 — mapped below, never printed raw
        map_error(exc, errors)
    out({"ok": True, "phone_code_hash": phone_code_hash})


def cmd_complete(args):
    phone = validate_phone(args.phone)
    if not phone:
        fail("phone_invalid")
    if not args.hash or not args.code:
        fail("bad_args", detail="hash and code are required")
    api_id, api_hash = api_credentials()
    if api_id is None:
        fail("missing_api_credentials")
    TelegramClient, errors = load_telethon()
    import asyncio

    async def run():
        client = TelegramClient(session_path(phone), api_id, api_hash)
        try:
            await client.connect()
            try:
                await client.sign_in(phone, args.code, phone_code_hash=args.hash)
            except errors["password_needed"]:
                if not args.password:
                    raise
                await client.sign_in(password=args.password)
            me = await client.get_me()
            return me
        finally:
            try:
                await client.disconnect()
            except Exception:
                pass

    try:
        me = asyncio.run(run())
    except Exception as exc:  # noqa: BLE001 — mapped below, never printed raw
        map_error(exc, errors)
    # Telethon writes the session file on disconnect; lock it down.
    try:
        os.chmod(session_path(phone), 0o600)
    except OSError:
        pass
    out({
        "ok": True,
        "user_id": getattr(me, "id", None),
        "username": getattr(me, "username", None),
    })


class JsonArgumentParser(argparse.ArgumentParser):
    """argparse that answers bad usage with one JSON line, not a usage dump."""

    def error(self, message):
        sys.stdout.write(json.dumps(
            {"ok": False, "error": "bad_args", "detail": message},
            ensure_ascii=False) + "\n")
        sys.stdout.flush()
        sys.exit(1)


def main(argv):
    parser = JsonArgumentParser(description="Mini-Hermes userbot login (Telethon)")
    parser.add_argument("--status", action="store_true",
                        help="report session-file login status")
    sub = parser.add_subparsers(dest="cmd")
    p_start = sub.add_parser("start", help="send the login code to a phone number")
    p_start.add_argument("--phone", required=True)
    p_complete = sub.add_parser("complete", help="sign in with the SMS code")
    p_complete.add_argument("--phone", required=True)
    p_complete.add_argument("--hash", required=True, help="phone_code_hash from start")
    p_complete.add_argument("--code", required=True, help="SMS login code")
    p_complete.add_argument("--password", default=None,
                            help="2FA password, only if the account has one")
    args = parser.parse_args(argv)
    if args.status:
        cmd_status(args)
    elif args.cmd == "start":
        cmd_start(args)
    elif args.cmd == "complete":
        cmd_complete(args)
    else:
        fail("bad_args", detail="usage: login.py --status | start --phone ... | "
                                "complete --phone ... --hash ... --code ...")


if __name__ == "__main__":
    main(sys.argv[1:])
