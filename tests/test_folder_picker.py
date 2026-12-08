"""Choosing a folder with the system's own dialog instead of pasting its path (folder_picker.py, DECISIONS #94).

The real dialogs need a person; these tests replace them and check what ConvoHub does around them.
"""

import subprocess
import sys
import threading

import pytest
from fastapi.testclient import TestClient

from convohub import folder_picker, window


@pytest.fixture
def no_window(monkeypatch):
    monkeypatch.setattr(window, "_win", None)


def test_in_the_window_its_own_dialog_is_used(monkeypatch, tmp_path):
    monkeypatch.setattr(window, "_win", object())
    monkeypatch.setattr(window, "_hidden", False)
    seen = {}
    monkeypatch.setattr(window, "pick_folder", lambda start: seen.setdefault("start", start) and str(tmp_path))
    assert folder_picker.pick("t", str(tmp_path)) == str(tmp_path)
    assert seen["start"] == str(tmp_path)


def test_windows_dialog_gets_its_values_outside_the_script(monkeypatch, no_window, tmp_path):
    monkeypatch.setattr(sys, "platform", "win32")
    calls = []

    def fake_run(args, **kw):
        calls.append((args, kw["env"]))
        return subprocess.CompletedProcess(args, 0, stdout=(str(tmp_path) + "\r\n").encode("utf-8"), stderr=b"")
    monkeypatch.setattr(subprocess, "run", fake_run)
    title = 'Folder "x"; Remove-Item *'
    assert folder_picker.pick(title, "") == str(tmp_path)
    args, env = calls[0]
    assert title not in " ".join(args)  # the title is data in an environment variable, not script text
    assert env["CONVOHUB_PICK_TITLE"] == title and env["CONVOHUB_PICK_START"]  # start: home when none given


@pytest.mark.parametrize("out", [b"", b"C:\\does\\not\\exist\r\n"])
def test_cancel_or_nonsense_gives_nothing(monkeypatch, no_window, out):
    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setattr(subprocess, "run", lambda args, **kw: subprocess.CompletedProcess(args, 0, stdout=out))
    assert folder_picker.pick() is None


def test_mac_dialog(monkeypatch, no_window, tmp_path):
    monkeypatch.setattr(sys, "platform", "darwin")
    seen = []

    def fake_run(args, **kw):
        seen.append(args)
        return subprocess.CompletedProcess(args, 0, stdout=(str(tmp_path) + "/\n").encode())
    monkeypatch.setattr(subprocess, "run", fake_run)
    assert folder_picker.pick("Choose", str(tmp_path)) == str(tmp_path)
    assert seen[0][0] == "osascript" and seen[0][-2:] == ["Choose", str(tmp_path)]
    monkeypatch.setattr(subprocess, "run", lambda args, **kw: subprocess.CompletedProcess(args, 1, stdout=b""))
    assert folder_picker.pick() is None  # cancelled


def test_one_dialog_at_a_time(monkeypatch, no_window, tmp_path):
    monkeypatch.setattr(sys, "platform", "win32")
    entered, release = threading.Event(), threading.Event()

    def slow_run(args, **kw):
        entered.set()
        release.wait(5)
        return subprocess.CompletedProcess(args, 0, stdout=str(tmp_path).encode())
    monkeypatch.setattr(subprocess, "run", slow_run)
    th = threading.Thread(target=folder_picker.pick)
    th.start()
    assert entered.wait(5)
    with pytest.raises(folder_picker.Busy):
        folder_picker.pick()
    release.set()
    th.join(5)


def test_api(monkeypatch, tmp_path):
    from convohub.main import app
    monkeypatch.setattr(folder_picker, "supported", lambda: True)
    monkeypatch.setattr(folder_picker, "pick", lambda title, start: str(tmp_path))
    with TestClient(app) as client:
        r = client.post("/api/pick-folder", json={"title": "x"})
        assert r.json() == {"supported": True, "path": str(tmp_path)}
        # another web page can't make ConvoHub open dialogs
        r = client.post("/api/pick-folder", json={}, headers={"Origin": "https://evil.example"})
        assert r.status_code == 403
        monkeypatch.setattr(folder_picker, "supported", lambda: False)
        assert client.post("/api/pick-folder", json={}).json() == {"supported": False, "path": None}
