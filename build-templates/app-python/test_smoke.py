"""Smoke test for the {{NAME}} app — run: python3 test_smoke.py.

Starts the real server on a free port, checks /api/health,
POSTs one note, checks it comes back in GET /api/notes,
then stops the server. Exit 0 = pass, exit 1 = fail.
"""
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

PORT = 18712
BASE = Path(__file__).resolve().parent


def req(method, path, payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    r = urllib.request.Request(
        f"http://127.0.0.1:{PORT}{path}",
        data=data,
        method=method,
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(r, timeout=5) as resp:
            return resp.status, resp.read().decode()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode()


def main():
    env = dict(os.environ)
    env["PORT"] = str(PORT)
    env["DATA_DIR"] = str(BASE / ".smoke-data")
    proc = subprocess.Popen(
        [sys.executable, "app.py"],
        cwd=BASE,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    try:
        health = None
        for _ in range(30):
            try:
                health = req("GET", "/api/health")
                break
            except OSError:
                time.sleep(0.5)
        if not health or health[0] != 200:
            print("SMOKE FAIL: health check did not answer 200")
            return 1
        status, body = req("POST", "/api/notes", {"title": "smoke-note", "body": "smoke"})
        if status != 201:
            print(f"SMOKE FAIL: POST /api/notes returned {status}: {body}")
            return 1
        status, body = req("GET", "/api/notes")
        if status != 200 or "smoke-note" not in body:
            print("SMOKE FAIL: GET /api/notes did not contain the created note")
            return 1
        status, body = req("GET", "/")
        if status != 200 or "{{TITLE}}" not in body:
            print("SMOKE FAIL: GET / did not return the app page")
            return 1
        print("smoke test passed: health 200, note created + listed, page 200")
        return 0
    finally:
        proc.kill()
        proc.wait()


if __name__ == "__main__":
    raise SystemExit(main())
