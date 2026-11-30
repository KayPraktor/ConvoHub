"""Start ConvoHub when the user logs in to the computer (optional, off by default; DECISIONS #85).

- Windows: a "ConvoHub" shortcut in the user's Startup folder that runs ConvoHub without opening the browser
  (pythonw -m convohub --no-browser from the project, or ConvoHub.exe --no-browser in the installed app).
- macOS: a LaunchAgent (~/Library/LaunchAgents/<LABEL>.plist) that runs the server at login.
- Elsewhere: not offered.
Turning it off removes the shortcut / LaunchAgent. Nothing else in the system is changed.
"""

import plistlib
import sys
from pathlib import Path

from . import config

LNK_NAME = "ConvoHub.lnk"
LABEL = "app.convohub.login"


def supported() -> bool:
    return sys.platform in ("win32", "darwin")


def _startup_folder() -> Path:
    """Windows' per-user Startup folder (it can be moved or have a non-ASCII path, so ask Windows)."""
    import subprocess
    out = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command",
                          "[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath('Startup')"],
                         capture_output=True, text=True, encoding="utf-8", timeout=20,
                         creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    path = out.stdout.strip().splitlines()[-1] if out.stdout.strip() else ""
    if not path:
        raise OSError("Windows didn't say where the Startup folder is")
    return Path(path)


def launch_command() -> tuple[str, list[str], Path]:
    """(program, arguments, working folder) that start ConvoHub in the background, without the browser."""
    if config.FROZEN:
        return sys.executable, ["--serve"] if sys.platform == "darwin" else ["--no-browser"], config.APP_DIR
    exe = Path(sys.executable)
    if sys.platform == "win32" and exe.with_name("pythonw.exe").exists():
        exe = exe.with_name("pythonw.exe")  # no console window
    return str(exe), ["-m", "convohub", "--serve" if sys.platform == "darwin" else "--no-browser"], config.ROOT_DIR


def _plist_path(home: Path | None = None) -> Path:
    return (home or Path.home()) / "Library" / "LaunchAgents" / f"{LABEL}.plist"


def plist_bytes() -> bytes:
    exe, args, cwd = launch_command()
    return plistlib.dumps({"Label": LABEL, "ProgramArguments": [exe, *args], "WorkingDirectory": str(cwd),
                           "RunAtLoad": True, "KeepAlive": False, "ProcessType": "Interactive"})


def enabled(folder: Path | None = None, home: Path | None = None) -> bool:
    if sys.platform == "win32":
        try:
            return ((folder or _startup_folder()) / LNK_NAME).exists()
        except (OSError, ValueError):
            return False
    if sys.platform == "darwin":
        return _plist_path(home).exists()
    return False


def set_enabled(on: bool, folder: Path | None = None, home: Path | None = None) -> bool:
    if sys.platform == "win32":
        dest = (folder or _startup_folder()) / LNK_NAME
        if on:
            from .shortcut import ICON, make_link
            exe, args, cwd = launch_command()
            make_link(dest, exe, " ".join(args), cwd, ICON if not config.FROZEN else Path(exe),
                      "Start ConvoHub at login")
        else:
            dest.unlink(missing_ok=True)
    elif sys.platform == "darwin":
        path = _plist_path(home)
        if on:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(plist_bytes())
        else:
            path.unlink(missing_ok=True)
    return enabled(folder, home)
