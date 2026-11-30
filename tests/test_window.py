"""ConvoHub in its own window (window.py; DECISIONS #90): the setting, the launcher's choice, the API.

The real window (pywebview + WebView2) and the tray icon are checked by hand on Windows; these tests cover
everything around them and run on every system.
"""

import sys

import pytest
from fastapi.testclient import TestClient

from convohub import __main__ as launcher
from convohub import config, db, window


@pytest.fixture
def database(tmp_path, monkeypatch):
    path = tmp_path / "w.db"
    monkeypatch.setattr(config, "DB_PATH", path)
    db.init_db(path)
    return path


@pytest.fixture
def can_window(monkeypatch):
    monkeypatch.setattr(window, "available", lambda: True)


def test_not_offered_outside_windows(monkeypatch):
    for platform in ("darwin", "linux"):
        monkeypatch.setattr(sys, "platform", platform)
        assert not window.available()
        assert window.mode() == "browser"


def test_stored_never_creates_the_database(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "missing" / "x.db")
    assert window.stored() is None
    assert not (tmp_path / "missing").exists()


def test_window_is_the_default_where_it_works(database, can_window):
    assert window.stored() is None
    assert window.mode() == "window"


def test_choice_is_saved(database, can_window):
    with db.session() as conn:
        window.set_mode(conn, "browser")
    assert window.stored() == "browser" and window.mode() == "browser"
    with db.session() as conn:
        window.set_mode(conn, "window")
    assert window.mode() == "window"
    with db.session() as conn, pytest.raises(ValueError):
        window.set_mode(conn, "tab")


def test_unavailable_always_means_browser(database, monkeypatch):
    with db.session() as conn:
        window.set_mode(conn, "window")
    monkeypatch.setattr(window, "available", lambda: False)
    assert window.mode() == "browser"


def test_launcher_choice(database, can_window, monkeypatch):
    monkeypatch.setattr(config, "MAC_APP", False)
    assert launcher.window_wanted([])
    assert launcher.window_wanted(["--no-browser"])  # start with the computer: hidden in the tray
    assert not launcher.window_wanted(["--serve"])
    assert not launcher.window_wanted(["--browser"])
    with db.session() as conn:
        window.set_mode(conn, "browser")
    assert not launcher.window_wanted([])
    monkeypatch.setattr(config, "MAC_APP", True)
    with db.session() as conn:
        window.set_mode(conn, "window")
    assert not launcher.window_wanted([])  # the Mac app keeps its background server + browser


def test_settings_api(database, can_window):
    from convohub.main import app
    with TestClient(app) as client:
        st = client.get("/api/settings/window").json()
        assert st == {"available": True, "mode": "window", "active": False}
        assert client.put("/api/settings/window", json={"mode": "browser"}).json()["mode"] == "browser"
        assert client.get("/api/settings/window").json()["mode"] == "browser"
        assert client.put("/api/settings/window", json={"mode": "tab"}).status_code == 400


def test_settings_api_refuses_the_window_where_it_cant_work(database, monkeypatch):
    monkeypatch.setattr(window, "available", lambda: False)
    from convohub.main import app
    with TestClient(app) as client:
        assert client.get("/api/settings/window").json()["available"] is False
        r = client.put("/api/settings/window", json={"mode": "window"})
        assert r.status_code == 400 and "WebView2" in r.json()["detail"]
        assert client.put("/api/settings/window", json={"mode": "browser"}).status_code == 200


def test_show_without_a_window(database):
    from convohub.main import app
    with TestClient(app) as client:
        assert client.post("/api/window/show").json() == {"shown": False}


def test_show_is_not_open_to_other_websites(database):
    from convohub.main import app
    with TestClient(app) as client:
        r = client.post("/api/window/show", headers={"Origin": "https://evil.example"})
    assert r.status_code == 403


class FakeServer:
    should_exit = False


class FakeTray:
    def __init__(self):
        self.notes = []

    def notify(self, message, title=None):
        self.notes.append(message)


def test_closing_hides_while_the_tray_can_bring_it_back(monkeypatch):
    server, tray = FakeServer(), FakeTray()
    monkeypatch.setattr(window, "_server", server)
    monkeypatch.setattr(window, "_tray", tray)
    monkeypatch.setattr(window, "_told_tray", False)
    monkeypatch.setattr(window, "_hide_soon", lambda: None)
    assert window._on_closing() is False  # cancel the close; the window is hidden instead
    assert window._on_closing() is False
    assert len(tray.notes) == 1  # "still running here" only once
    assert not server.should_exit


def test_closing_quits_without_a_tray(monkeypatch):
    server = FakeServer()
    monkeypatch.setattr(window, "_server", server)
    monkeypatch.setattr(window, "_tray", None)
    assert window._on_closing() is True and server.should_exit


def test_closing_while_quitting_is_allowed(monkeypatch):
    server = FakeServer()
    server.should_exit = True
    monkeypatch.setattr(window, "_server", server)
    monkeypatch.setattr(window, "_tray", FakeTray())
    assert window._on_closing() is True


def test_placement_fits_and_centres():
    assert window.placement((0, 0, 1920, 1032)) == (1320, 860, 300, 86)
    w, h, x, y = window.placement((0, 0, 1366, 728))  # a small laptop screen
    assert w <= 1366 * 0.92 and h <= 728 * 0.92 and x >= 0 and y >= 0
    assert window.placement((-1920, 0, 1920, 1080))[2] < 0  # a screen on the left
    assert window.placement(None) == (1320, 860, None, None)


def test_title_bar_colours():
    assert window._hex_to_colorref("#0E1218") == 0x18120E
    assert window._hex_to_colorref("ffffff") == 0xFFFFFF
    assert window._hex_to_colorref("") is None and window._hex_to_colorref("#12") is None
    assert window._hex_to_colorref("#zzzzzz") is None
    assert window.JsApi().set_theme(True, "#000000") is False  # no window: nothing to do
    assert window.show() is False
