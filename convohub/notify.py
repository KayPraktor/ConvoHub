"""Notifications next to the Windows clock, from the tray icon of ConvoHub's own window (window.py; DECISIONS #91).

- A new work note from another assistant (Claude Code, an agent Gemini handed a task to...), or one of the
  notes marked done by another assistant: so the user knows when to tell Gemini "continue". Notes are checked
  in the database every few seconds, because the local MCP server (Claude Code) is a separate program.
- A change or command Gemini asks for while the window is hidden in the tray.

Nothing is shown for the user's own notes or Gemini's (the user approves those in ConvoHub). Without the tray
(browser mode, macOS) this does nothing: the page has its own browser notifications for Gemini's requests.
"""

from __future__ import annotations

import sys
import threading

from . import db

POLL_S = 5.0
SILENT_AUTHORS = ("user", "gemini")

_seen: dict = {"last_id": None, "open": {}}
_stop = threading.Event()


def send(text: str) -> bool:
    from . import window
    return window.notify(text)


def _t(key: str, **kw) -> str:
    from .i18n import t
    return t(key, **kw)


def check_notes(conn) -> list[str]:
    """New notes and newly finished ones since the last check, as notification texts (the first call only
    takes a snapshot, so starting ConvoHub doesn't announce old notes)."""
    texts = []
    last, open_ = _seen["last_id"], _seen["open"]
    if last is None:
        row = conn.execute("SELECT COALESCE(MAX(id), 0) FROM work_notes").fetchone()
        _seen["last_id"] = row[0]
        _seen["open"] = {r["id"]: r["title"] for r in
                         conn.execute("SELECT id, title FROM work_notes WHERE status = 'open'").fetchall()}
        return texts
    for r in conn.execute("SELECT id, author, title, status FROM work_notes WHERE id > ? ORDER BY id",
                          (last,)).fetchall():
        _seen["last_id"] = max(_seen["last_id"], r["id"])
        if r["status"] == "open":
            open_[r["id"]] = r["title"]
        if r["author"].lower() not in SILENT_AUTHORS:
            texts.append(_t("notify.note", author=r["author"], title=r["title"]))
    if open_:
        ids = list(open_)
        rows = conn.execute(f"SELECT id, title, status, done_by FROM work_notes WHERE id IN ({','.join('?' * len(ids))})",
                            ids).fetchall()
        for gone in set(ids) - {r["id"] for r in rows}:
            open_.pop(gone, None)  # deleted
        for r in rows:
            if r["status"] == "done":
                open_.pop(r["id"], None)
                by = (r["done_by"] or "").strip()
                if by and by.lower() not in SILENT_AUTHORS:
                    texts.append(_t("notify.done", author=by, title=r["title"]))
    return texts


def _loop() -> None:
    while not _stop.wait(POLL_S):
        try:
            with db.session() as conn:
                texts = check_notes(conn)
        except Exception as exc:  # a busy database now and then: try again next time
            print(f"[ConvoHub] checking work notes failed: {exc}", file=sys.stderr)
            continue
        if len(texts) > 3:  # a burst: one summary instead of a stack of pop-ups
            texts = [_t("notify.many", n=len(texts))]
        for text in texts:
            send(text)


def start_watching() -> None:
    _stop.clear()
    _seen["last_id"] = None
    try:
        with db.session() as conn:
            check_notes(conn)  # snapshot
    except Exception:
        pass
    threading.Thread(target=_loop, name="convohub-notify", daemon=True).start()


def stop_watching() -> None:
    _stop.set()


def approval_needed(title: str) -> None:
    """Gemini asked for a change or command: tell the user if the window is hidden in the tray."""
    from . import window
    if window.active() and window.hidden():
        send(_t("notify.approval", title=title[:120]))
