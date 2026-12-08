"""ConvoHub in its own window instead of a browser tab (Windows; DECISIONS #90).

One process holds everything:
- the server (uvicorn) in a background thread,
- the window (pywebview on Microsoft's WebView2, the engine of Edge) on the main thread,
- an icon in the notification area ("tray", pystray) on its own thread.

Closing the window only hides it: the server keeps running, because MCP clients, the browser extension and
Gemini use it too. The tray icon shows the window again, opens ConvoHub in the browser, or quits.
Starting ConvoHub again while it runs shows the window (POST /api/window/show).
The quit button, the tray's "Quit" and `--stop` all stop the server; the window and the icon then go too.

The setting `open_in` ("window" or "browser") chooses; without pywebview or WebView2 it is always the browser.
"""

from __future__ import annotations

import json
import sys
import threading
import time

from . import config, db

MODES = ("window", "browser")
_SETTING_KEY = "open_in"
TITLE = "ConvoHub"
APP_ID = "ConvoHub"  # Windows taskbar identity: our own button and icon, not pythonw's

_lock = threading.Lock()
_win = None  # the pywebview window while it exists
_tray = None  # the pystray icon
_server = None  # the uvicorn server, to stop it from the tray
_told_tray = False  # the "still running here" notice is shown once per run
_menus_on = False  # right-click menu and browser keys switched on (see _on_loaded)
_hidden = False  # the window is hidden in the tray (closed with x, or started with the computer)


# ---------- can we, and does the user want to ----------

def _webview2_installed() -> bool:
    """WebView2 runtime present (Windows 11 always has it; Windows 10 nearly always)."""
    import winreg
    keys = ("{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",)  # the Evergreen runtime
    places = [(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients"),
              (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\EdgeUpdate\Clients"),
              (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\EdgeUpdate\Clients")]
    for root, path in places:
        for key in keys:
            try:
                with winreg.OpenKey(root, rf"{path}\{key}") as k:
                    version, _ = winreg.QueryValueEx(k, "pv")
                    if version and version != "0.0.0.0":
                        return True
            except OSError:
                continue
    return False


def available() -> bool:
    """True when this computer can show ConvoHub in its own window."""
    if sys.platform != "win32":
        return False  # macOS: still the browser (needs testing on a real Mac first)
    try:
        import importlib.util
        if importlib.util.find_spec("webview") is None or importlib.util.find_spec("pystray") is None:
            return False
    except (ImportError, ValueError):
        return False
    return _webview2_installed()


def stored(conn=None) -> str | None:
    """The saved choice, or None. Like i18n.stored: never creates the database (the launcher runs first)."""
    own = conn is None
    if own:
        if not config.DB_PATH.is_file():
            return None
        try:
            conn = db.connect()
        except Exception:
            return None
    try:
        row = conn.execute("SELECT value FROM settings WHERE key = ?", (_SETTING_KEY,)).fetchone()
        value = json.loads(row["value"]) if row else None
        return value if value in MODES else None
    except Exception:
        return None
    finally:
        if own:
            conn.close()


def mode(conn=None) -> str:
    """'window' or 'browser': what starting ConvoHub opens on this computer."""
    if not available():
        return "browser"
    return stored(conn) or "window"


def set_mode(conn, value: str) -> str:
    if value not in MODES:
        raise ValueError(f"unknown mode {value!r}")
    conn.execute("INSERT INTO settings (key, value) VALUES (?, ?) "
                 "ON CONFLICT(key) DO UPDATE SET value = excluded.value", (_SETTING_KEY, json.dumps(value)))
    return value


def active() -> bool:
    """True while this process shows (or hides) ConvoHub's window."""
    return _win is not None


def hidden() -> bool:
    return _hidden


def notify(text: str) -> bool:
    """A notification next to the Windows clock (notify.py). False without a tray icon."""
    tray = _tray
    if tray is None:
        return False
    try:
        tray.notify(text, "ConvoHub")
        return True
    except Exception:
        return False


# ---------- the running window ----------

def pick_folder(start: str) -> str | None:
    """The system's folder dialog over the window (folder_picker.py). None if cancelled or there is no window."""
    win = _win
    if win is None:
        return None
    import webview
    from pathlib import Path
    result = win.create_file_dialog(webview.FileDialog.FOLDER, directory=start)
    if not result:
        return None
    path = result[0] if isinstance(result, (list, tuple)) else result
    return str(Path(path)) if path and Path(path).is_dir() else None


def show() -> bool:
    """Bring the window back (from the tray, or after ConvoHub was started again). False: there is none."""
    global _hidden
    win = _win
    if win is None:
        return False
    try:
        win.show()
        _hidden = False
        win.restore()  # if it was minimized
        _to_front(win)
    except Exception as exc:  # the window is closing
        print(f"[ConvoHub] showing the window failed: {exc}", file=sys.stderr)
        return False
    return True


def _hwnd(win) -> int | None:
    try:
        return int(win.native.Handle.ToInt64())
    except Exception:
        return None


def _to_front(win) -> None:
    hwnd = _hwnd(win)
    if hwnd:
        import ctypes
        ctypes.windll.user32.SetForegroundWindow(hwnd)


def allow_foreground(pid: int | None) -> None:
    """Called by a second launcher before it asks the running one to show its window: Windows only lets a
    process that the user just started bring a window to the front, so it passes that right on."""
    if pid and sys.platform == "win32":
        import ctypes
        ctypes.windll.user32.AllowSetForegroundWindow(int(pid))


def _hex_to_colorref(color: str) -> int | None:
    c = (color or "").strip().lstrip("#")
    if len(c) != 6:
        return None
    try:
        r, g, b = int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)
    except ValueError:
        return None
    return r | (g << 8) | (b << 16)  # COLORREF is 0x00BBGGRR


class JsApi:
    """What the page inside the window may call (window.pywebview.api). Only cosmetic things."""

    def set_theme(self, dark: bool, caption: str = "", text: str = "") -> bool:
        """Match the title bar to the app's theme: dark or light, and (Windows 11) the rail's colour."""
        win = _win
        hwnd = _hwnd(win) if win else None
        if not hwnd:
            return False
        import ctypes
        dwm = ctypes.windll.dwmapi

        def put(attr: int, value: int) -> None:
            v = ctypes.c_int(value)
            dwm.DwmSetWindowAttribute(ctypes.c_void_p(hwnd), attr, ctypes.byref(v), ctypes.sizeof(v))

        put(20, 1 if dark else 0)  # DWMWA_USE_IMMERSIVE_DARK_MODE
        for attr, color in ((35, caption), (36, text)):  # DWMWA_CAPTION_COLOR / DWMWA_TEXT_COLOR (Win 11)
            ref = _hex_to_colorref(color)
            if ref is not None:
                put(attr, ref)
        return True


def _on_closing() -> bool:
    """The user closed the window: hide it instead (returning False cancels the close)."""
    global _told_tray
    if _server is None or _server.should_exit:
        return True  # quitting: let it close
    if _tray is None:  # nothing could bring a hidden window back: closing it quits, like a normal program
        quit_app()
        return True
    threading.Thread(target=_hide_soon, daemon=True).start()
    if not _told_tray and _tray is not None:
        _told_tray = True
        from .i18n import t
        try:
            _tray.notify(t("tray.still_running"), "ConvoHub")
        except Exception:
            pass
    return False


def _on_loaded() -> None:
    """pywebview turns off the right-click menu and the browser keys unless debugging. A chat app needs them:
    right-click copy/paste and spelling, Ctrl+F to find, Ctrl +/- to zoom. Developer tools stay off.
    WebView2 only uses the new settings after the page loads again, so the first load is followed by a reload
    (a blink at start-up; nothing is lost, the page has just opened)."""
    global _menus_on
    win = _win
    if win is None or _menus_on:
        return
    _menus_on = True
    try:
        from System import Action
        form = win.native
        webview2 = form.webview

        def apply():
            s = webview2.CoreWebView2.Settings
            s.AreDefaultContextMenusEnabled = True
            s.AreBrowserAcceleratorKeysEnabled = True
            webview2.CoreWebView2.Reload()

        form.Invoke(Action(apply))
    except Exception as exc:
        print(f"[ConvoHub] enabling the window's menus failed: {exc}", file=sys.stderr)


def _hide_soon() -> None:
    global _hidden
    win = _win
    if win is not None:
        try:
            win.hide()
            _hidden = True
        except Exception:
            pass


# ---------- the tray icon ----------

def _make_tray():
    import pystray
    from PIL import Image

    from .i18n import t

    image = Image.open(config.STATIC_DIR / "icon.ico")
    menu = pystray.Menu(
        pystray.MenuItem(lambda _item: t("tray.open"), lambda: show(), default=True),
        pystray.MenuItem(lambda _item: t("tray.browser"), lambda: _open_browser()),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem(lambda _item: t("tray.quit"), lambda: quit_app()),
    )
    return pystray.Icon("ConvoHub", image, "ConvoHub", menu)


def refresh_tray() -> None:
    """The interface language changed: rebuild the tray menu's texts."""
    if _tray is not None:
        try:
            _tray.update_menu()
        except Exception:
            pass


def _open_browser() -> None:
    import webbrowser
    webbrowser.open(f"http://{config.HOST}:{config.PORT}")


def quit_app() -> None:
    """Stop the server; run() then closes the window and the icon."""
    if _server is not None:
        _server.should_exit = True


# ---------- running it ----------

def _set_app_id() -> None:
    try:
        import ctypes
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_ID)
    except Exception:
        pass


def _work_area() -> tuple[int, int, int, int] | None:
    """(left, top, width, height) of the main screen without the taskbar, or None."""
    try:
        import ctypes
        from ctypes import wintypes
        rect = wintypes.RECT()
        user32 = ctypes.windll.user32
        if user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(rect), 0):  # SPI_GETWORKAREA
            # pywebview wants logical pixels; a DPI-aware process gets physical ones (96 = 100%).
            k = (user32.GetDpiForSystem() or 96) / 96
            return (int(rect.left / k), int(rect.top / k),
                    int((rect.right - rect.left) / k), int((rect.bottom - rect.top) / k))
    except Exception:
        pass
    return None


def placement(area: tuple[int, int, int, int] | None, want=(1320, 860)) -> tuple[int, int, int | None, int | None]:
    """Window size and position: up to 1320x860, never larger than 92% of the screen, centred on it."""
    if not area:
        return want[0], want[1], None, None
    left, top, aw, ah = area
    w, h = min(want[0], int(aw * 0.92)), min(want[1], int(ah * 0.92))
    return w, h, left + (aw - w) // 2, top + (ah - h) // 2


def _placement():
    return placement(_work_area())


def run(server, url: str, visible: bool = True, ready=None, timeout: float = 30.0, on_fail=None) -> None:
    """Run the server in a thread and the window on this (main) thread until the server stops.

    ready(): True once the server answers. on_fail(): called if it never did (the reason is in the log).
    visible=False starts hidden in the tray (ConvoHub started with the computer).
    """
    global _win, _tray, _server, _hidden
    import webview

    _server = server
    _set_app_id()
    thread = threading.Thread(target=server.run, name="convohub-server", daemon=True)
    thread.start()
    if ready is not None:
        wait_until(lambda: not thread.is_alive() or ready(), timeout)
        if not thread.is_alive() or not ready():
            server.should_exit = True
            thread.join(10)
            if on_fail is not None:
                on_fail()
            return

    webview.settings["ALLOW_DOWNLOADS"] = True  # backups and the .md handoff file
    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True  # source links, openrouter.ai: the real browser
    storage = config.DATA_DIR / "window"  # the window's own localStorage (theme, drafts), kept between runs
    storage.mkdir(parents=True, exist_ok=True)

    width, height, x, y = _placement()
    win = webview.create_window(TITLE, url, width=width, height=height, x=x, y=y, min_size=(420, 560),
                                hidden=not visible, text_select=True, zoomable=True,  # Ctrl + wheel zooms
                                background_color="#0B0E13", js_api=JsApi())
    win.events.closing += _on_closing
    win.events.loaded += _on_loaded
    with _lock:
        _win = win
    _hidden = not visible

    try:
        _tray = _make_tray()
        _tray.run_detached()
    except Exception as exc:  # no tray: closing the window then quits (see _on_closing), nothing is lost
        print(f"[ConvoHub] tray icon failed: {exc}", file=sys.stderr)
        _tray = None

    def watch_server():
        thread.join()  # the server stopped (quit button, tray, --stop): close everything
        try:
            win.destroy()
        except Exception:
            pass

    threading.Thread(target=watch_server, name="convohub-watch", daemon=True).start()
    if _tray is not None:
        from . import notify as notify_mod
        notify_mod.start_watching()  # new work notes / finished tasks -> a notification next to the clock
    icon = config.STATIC_DIR / "icon.ico"
    try:
        webview.start(gui="edgechromium", private_mode=False, storage_path=str(storage), icon=str(icon))
    finally:
        with _lock:
            _win = None
        from . import notify as notify_mod
        notify_mod.stop_watching()
        if _tray is not None:
            try:
                _tray.stop()
            except Exception:
                pass
        server.should_exit = True  # the window went away on its own (it shouldn't): don't leave a ghost
        thread.join(15)


def wait_until(predicate, timeout: float, step: float = 0.3) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if predicate():
            return True
        time.sleep(step)
    return False
