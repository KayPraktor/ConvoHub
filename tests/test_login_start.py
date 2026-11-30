"""Start ConvoHub when the user logs in (Windows Startup folder shortcut / macOS LaunchAgent; DECISIONS #85)."""

import plistlib
import sys

import pytest
from fastapi.testclient import TestClient

from convohub import config, login_start


def test_mac_launch_agent(tmp_path, monkeypatch):
    monkeypatch.setattr(sys, "platform", "darwin")
    assert login_start.supported() and not login_start.enabled(home=tmp_path)
    assert login_start.set_enabled(True, home=tmp_path)
    plist = plistlib.loads((tmp_path / "Library" / "LaunchAgents" / f"{login_start.LABEL}.plist").read_bytes())
    assert plist["RunAtLoad"] is True and plist["ProgramArguments"][-1] == "--serve"
    assert plist["Label"] == login_start.LABEL and plist["WorkingDirectory"]
    assert not login_start.set_enabled(False, home=tmp_path)
    assert not login_start.set_enabled(False, home=tmp_path)  # turning off twice is fine


def test_windows_command_runs_quietly_without_the_browser(monkeypatch):
    monkeypatch.setattr(sys, "platform", "win32")
    exe, args, cwd = login_start.launch_command()
    assert args[-1] == "--no-browser" and cwd == config.ROOT_DIR
    if sys.executable.lower().endswith("python.exe"):
        assert exe.lower().endswith("pythonw.exe")


def test_not_offered_elsewhere(monkeypatch):
    monkeypatch.setattr(sys, "platform", "linux")
    assert not login_start.supported() and not login_start.enabled()


@pytest.mark.skipif(sys.platform != "win32", reason="makes a real Windows shortcut")
def test_windows_startup_shortcut(tmp_path):
    folder = tmp_path / "Startup برنامه"  # a non-ASCII path, like a Persian user name
    assert not login_start.enabled(folder)
    assert login_start.set_enabled(True, folder) and (folder / "ConvoHub.lnk").exists()
    assert not login_start.set_enabled(False, folder) and not (folder / "ConvoHub.lnk").exists()


def test_api(tmp_path, monkeypatch):
    from convohub.main import app
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "ls.db")
    calls = []
    monkeypatch.setattr(login_start, "supported", lambda: True)
    monkeypatch.setattr(login_start, "enabled", lambda *a, **k: bool(calls and calls[-1]))
    monkeypatch.setattr(login_start, "set_enabled", lambda on, *a, **k: calls.append(on) or on)
    with TestClient(app) as c:
        assert c.get("/api/settings/login-start").json() == {"supported": True, "enabled": False}
        assert c.put("/api/settings/login-start", json={"enabled": True}).json()["enabled"] is True
        assert c.put("/api/settings/login-start", json={"enabled": True},
                     headers={"Origin": "https://evil.example"}).status_code == 403
        monkeypatch.setattr(login_start, "supported", lambda: False)
        assert c.put("/api/settings/login-start", json={"enabled": True}).status_code == 400
    assert calls == [True]
