# vendor/ — vendored Python wheels (v6)

## Why these wheels are here

The GitHub Codespace egress proxy breaks `pypi.org` (ReadTimeoutError /
SSLEOFError — proven 2026-11-30 / 2026-12-01: `python-pptx` and Telethon
both failed to `pip install` in the live box while the same commands work
from this VM). Plain `pip install telethon` therefore fails in the box
every time, and the old `install-userbot.sh` silenced pip (`2>/dev/null`,
`--quiet`) so the failure was invisible until the bot reported
`Command failed: bash /workspaces/mini-hermes/scripts/install-userbot.sh`.

The fix: install from LOCAL wheel files with `pip install --no-index
--find-links vendor/`. No network is touched for these packages at all.
`scripts/install-userbot.sh` and `.devcontainer/setup-media-tools.sh`
both use this route first and only fall back to network pip (loudly) when
a wheel is missing from this directory.

## Contents (22 wheels, ~57 MB — verified 2026-12-01)

Downloaded on this VM from PyPI (reachable here) and verified by an
offline install into a clean venv
(`pip install --no-index --find-links vendor/ telethon==1.45.0
py-tgcalls==2.3.3 python-pptx==1.0.2` → imports OK: telethon 1.45.0,
pytgcalls 2.3.3, pptx 1.0.2, ntgcalls import OK,
`userbot/stream.py --check` → `{"ok": true, ...}`).

| Package | Version | Wheel | Why |
|---|---|---|---|
| telethon | 1.45.0 | telethon-1.45.0-py3-none-any.whl | Required. Pinned to match `userbot/requirements.txt`. |
| pyaes | 1.6.1 | pyaes-1.6.1-py3-none-any.whl | Telethon dep. Ships as sdist only on PyPI — wheel built on this VM (`pip wheel`), so the box never needs a build. |
| rsa | 4.9.1 | rsa-4.9.1-py3-none-any.whl | Telethon dep. |
| pyasn1 | 0.6.5 | pyasn1-0.6.5-py3-none-any.whl | rsa dep. |
| py-tgcalls | 2.3.3 | py_tgcalls-2.3.3-py3-none-any.whl | Latest 2.x. 3.x was NOT vendored: `stream.py` is written against the pytgcalls 2.x API. |
| ntgcalls | 2.2.5 | ntgcalls-2.2.5-cp312-cp312-manylinux_2_28_x86_64.whl | py-tgcalls native lib (41 MB — most of this directory). cp312 / x86_64 = the codespace Python. |
| aiohttp | 3.14.5 | aiohttp-3.14.5-cp312-...whl | py-tgcalls dep (+ its deps below). |
| aiohappyeyeballs | 2.7.1 | ... | aiohttp dep. |
| aiosignal | 1.4.0 | ... | aiohttp dep. |
| attrs | 26.1.0 | ... | aiohttp dep. |
| frozenlist | 1.8.0 | ... | aiohttp dep. |
| multidict | 7.2.1 | ... | aiohttp dep. |
| propcache | 0.5.4 | ... | aiohttp dep. |
| yarl | 1.25.1 | ... | aiohttp dep. |
| idna | 3.20 | ... | yarl dep. |
| packaging | 26.4 | ... | aiohttp dep. |
| deprecation | 2.1.0 | ... | py-tgcalls dep. |
| python-pptx | 1.0.2 | python_pptx-1.0.2-py3-none-any.whl | The v5-missing doc lib; same broken-pip root cause. |
| lxml | 6.2.1 | lxml-6.2.1-cp312-...whl | python-pptx dep (compiled; no build needed in the box). |
| Pillow | 13.0.0 | pillow-13.0.0-cp312-...whl | python-pptx dep (already installed in the box; vendored so the offline resolve never breaks). |
| XlsxWriter | 3.3.5 | ... | python-pptx dep. |
| typing-extensions | 4.16.0 | ... | python-pptx dep. |

`SHA256SUMS` holds the sha256 of every wheel (verify with
`sha256sum -c SHA256SUMS` from this directory).

## What is deliberately NOT vendored

- **torch / torchaudio / demucs** — the CPU torch wheel alone is
  ~190 MB and the full demucs stack ~700 MB on disk. Vendoring that
  into the repo is not sane, and there is no apt package for it.
  Demucs therefore stays a best-effort network install from the
  PyTorch CPU index in `setup-media-tools.sh`; when the proxy breaks
  that too, the bot refuses vocal isolation plainly (see `install.js`:
  demucs is an `unavailable` route with the exact reason, never a
  fake install). Do not fake it.

## Regenerating

On a machine where PyPI works:

```bash
rm -rf /tmp/v6wheels && mkdir -p /tmp/v6wheels/src /tmp/v6wheels/built
cd /tmp/v6wheels/src
python3 -m pip download -d . telethon==1.45.0 py-tgcalls==2.3.3 python-pptx==1.0.2
python3 -m pip wheel --no-deps -w /tmp/v6wheels/built /tmp/v6wheels/src/*.tar.gz  # pyaes sdist -> wheel
cp /tmp/v6wheels/src/*.whl /tmp/v6wheels/built/*.whl vendor/
sha256sum vendor/*.whl > vendor/SHA256SUMS
python3 -m venv /tmp/v6venv && /tmp/v6venv/bin/python -m pip install --no-index \
  --find-links vendor/ telethon==1.45.0 py-tgcalls==2.3.3 python-pptx==1.0.2
/tmp/v6venv/bin/python userbot/stream.py --check   # must print {"ok": true, ...}
```

Bump a version only together with its wheel + this table + the pin in
`userbot/requirements.txt` (py-tgcalls) / `install.js` (specs).
