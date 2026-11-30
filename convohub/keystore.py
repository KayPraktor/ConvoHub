"""Secrets entered in the UI, stored next to the database but NOT inside it: the OpenRouter key, and (for the
online address's fixed mode, DECISIONS #84) the Cloudflare tunnel token and the secret part of the address.
Each is a "slot" (file name + Keychain service); the functions default to the OpenRouter key.

- Windows: encrypted with DPAPI (CryptProtectData) in a file next to the database, so only this Windows user
  on this machine can read it; copying the file elsewhere is useless.
- macOS: in the user's login Keychain, through Apple's `security` tool. The key is written to the tool's
  stdin (`security -i`), never put on a command line, where other processes could see it.
  If the Keychain can't be used, it falls back to the private file (below).
- Elsewhere (and the macOS fallback): a plain file only this user can read (permissions 0600).
- Backups copy the database only, so the key never ends up in a backup file.
- It is never logged and never sent back to the browser in full (only a masked hint).

macOS order, so a leftover copy never shadows the current key:
  load: the fallback file first (it only exists when the last save could not use the Keychain), then the Keychain.
  save: Keychain; when that works the fallback file is removed. Only if it fails is the file written.
  delete: both.
"""

import os
import re
import subprocess
import sys
from pathlib import Path

from . import config

KEY_FILE_NAME = "openrouter.key"
KEYCHAIN_ACCOUNT = "convohub"
KEYCHAIN_SERVICE = "ConvoHub OpenRouter key"
OPENROUTER = (KEY_FILE_NAME, KEYCHAIN_SERVICE)
TUNNEL_TOKEN = ("tunnel-token.key", "ConvoHub tunnel token")
REMOTE_SECRET = ("remote-secret.key", "ConvoHub online address secret")
SECURITY = "/usr/bin/security"
_TIMEOUT_S = 15
# What may go into a `security -i` command line inside double quotes: printable ASCII without quotes,
# backslashes or spaces (OpenRouter keys are letters, digits and dashes). Anything else uses the file.
_KEYCHAIN_SAFE = re.compile(r"^[!#-&(-\[\]-~]+$")


def _key_path(slot: tuple[str, str] = OPENROUTER) -> Path:
    return config.DB_PATH.parent / slot[0]


if sys.platform == "win32":
    import ctypes
    from ctypes import wintypes

    class _Blob(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    _crypt32 = ctypes.windll.crypt32
    _kernel32 = ctypes.windll.kernel32

    def _call(fn, data: bytes) -> bytes:
        buf = ctypes.create_string_buffer(data, len(data))
        blob_in = _Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
        blob_out = _Blob()
        if not fn(ctypes.byref(blob_in), None, None, None, None, 0, ctypes.byref(blob_out)):
            raise OSError("Windows could not encrypt/decrypt the key (DPAPI)")
        try:
            return ctypes.string_at(blob_out.pbData, blob_out.cbData)
        finally:
            _kernel32.LocalFree(blob_out.pbData)

    def _protect(data: bytes) -> bytes:
        return _call(_crypt32.CryptProtectData, data)

    def _unprotect(data: bytes) -> bytes:
        return _call(_crypt32.CryptUnprotectData, data)
else:  # no DPAPI here; the file is kept private instead (and macOS prefers the Keychain)
    def _protect(data: bytes) -> bytes:
        return data

    def _unprotect(data: bytes) -> bytes:
        return data


# ---------- macOS Keychain ----------

def _use_keychain() -> bool:
    # CONVOHUB_NO_KEYCHAIN=1: tests (and anyone who prefers the file) keep the login Keychain untouched.
    return sys.platform == "darwin" and os.environ.get("CONVOHUB_NO_KEYCHAIN") != "1"


def _security(args: list[str], stdin: str | None = None) -> subprocess.CompletedProcess | None:
    """Run Apple's `security` tool. Its output is never printed or logged (it may contain the key)."""
    try:
        return subprocess.run([SECURITY, *args], input=stdin, capture_output=True, text=True,
                              encoding="utf-8", errors="replace", timeout=_TIMEOUT_S)
    except (OSError, subprocess.SubprocessError):
        return None


def _keychain_add_command(key: str, slot: tuple[str, str] = OPENROUTER) -> str:
    """The `security -i` command line that saves the key (sent on stdin, never as process arguments)."""
    return (f'add-generic-password -U -a "{KEYCHAIN_ACCOUNT}" -s "{slot[1]}" '
            f'-l "{slot[1]}" -w "{key}"\n')


def _keychain_read(slot: tuple[str, str] = OPENROUTER) -> str | None:
    proc = _security(["find-generic-password", "-a", KEYCHAIN_ACCOUNT, "-s", slot[1], "-w"])
    if proc is None or proc.returncode != 0:
        return None
    return proc.stdout.strip() or None


def _keychain_save(key: str, slot: tuple[str, str] = OPENROUTER) -> bool:
    if not _KEYCHAIN_SAFE.match(key):
        return False
    proc = _security(["-i"], stdin=_keychain_add_command(key, slot))
    if proc is None:
        return False
    # `security -i` doesn't reliably report a failed command in its exit code: read it back to be sure.
    return _keychain_read(slot) == key


def _keychain_delete(slot: tuple[str, str] = OPENROUTER) -> None:
    _security(["delete-generic-password", "-a", KEYCHAIN_ACCOUNT, "-s", slot[1]])


# ---------- the file (Windows: DPAPI-encrypted; elsewhere: private) ----------

def _file_save(key: str, slot: tuple[str, str] = OPENROUTER) -> None:
    path = _key_path(slot)
    path.parent.mkdir(parents=True, exist_ok=True)
    if sys.platform != "win32":
        # Create it private from the start, so the key is never readable by others even for a moment.
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as f:
            f.write(_protect(key.encode("utf-8")))
        os.chmod(path, 0o600)
        return
    path.write_bytes(_protect(key.encode("utf-8")))


def _file_load(slot: tuple[str, str] = OPENROUTER) -> str | None:
    path = _key_path(slot)
    if not path.exists():
        return None
    try:
        return _unprotect(path.read_bytes()).decode("utf-8").strip() or None
    except (OSError, UnicodeDecodeError):
        return None  # e.g. the file was copied from another Windows user: treat as "no key"


# ---------- public API ----------

def save_key(key: str, slot: tuple[str, str] = OPENROUTER) -> None:
    key = key.strip()
    if _use_keychain() and _keychain_save(key, slot):
        _key_path(slot).unlink(missing_ok=True)  # an older fallback copy must not shadow the Keychain
        return
    _file_save(key, slot)


def load_key(slot: tuple[str, str] = OPENROUTER) -> str | None:
    found = _file_load(slot)
    if found or not _use_keychain():
        return found
    return _keychain_read(slot)


def delete_key(slot: tuple[str, str] = OPENROUTER) -> None:
    _key_path(slot).unlink(missing_ok=True)
    if _use_keychain():
        _keychain_delete(slot)


def mask(key: str | None) -> str | None:
    """'sk-or-…ab12' style hint, never the key itself."""
    if not key:
        return None
    return f"{key[:6]}…{key[-4:]}" if len(key) > 12 else "…"


def status() -> dict:
    env = os.getenv("OPENROUTER_API_KEY", "").strip()
    stored = load_key()
    source = "env" if env else ("saved" if stored else None)
    return {"set": bool(source), "source": source, "hint": mask(env or stored)}
