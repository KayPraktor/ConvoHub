"""The online address on the user's own domain: a named Cloudflare tunnel run with its token, a fixed secret in the
address (until the user changes it), the token kept in the keystore only (DECISIONS #84). cloudflared isn't run."""

import base64
import io
import json

import pytest
from fastapi.testclient import TestClient

from convohub import config, db, keystore, remote


def make_token(tunnel="6ff42ae2-765d-4adf-8112-31c55c1551ef"):
    raw = json.dumps({"a": "0123456789abcdef", "t": tunnel, "s": "c2VjcmV0LXNlY3JldC1zZWNyZXQ="})
    return base64.b64encode(raw.encode()).decode().rstrip("=")


TOKEN = make_token()


@pytest.fixture
def setup(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "fx.db")
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "data")
    db.init_db()
    return tmp_path


class FakeProc:
    """Stands in for cloudflared: records how it was started and prints the given lines."""
    started = []

    def __init__(self, argv, env=None, **kw):
        self.argv, self.env = argv, env
        FakeProc.started.append(self)
        self.stdout = io.StringIO(FakeProc.output)

    def poll(self): return None
    def terminate(self): pass
    def wait(self, t=None): return 0


@pytest.fixture
def fake_tunnel(monkeypatch):
    FakeProc.started = []
    FakeProc.output = "INF Starting tunnel\nINF Registered tunnel connection connIndex=0 location=fra08\n"
    monkeypatch.setattr(remote, "find_cloudflared", lambda: "cloudflared.exe")
    monkeypatch.setattr(remote, "_kill_stale", lambda exe: None)
    monkeypatch.setattr(remote.subprocess, "Popen", FakeProc)
    r = remote.Remote()
    monkeypatch.setattr(r, "_start_server", lambda: setattr(r, "gate", remote.build_app(r.secret)))
    monkeypatch.setattr(r, "_watch_reachable", lambda url: None)
    yield r
    r.stop()


def test_host_and_token_are_cleaned_and_checked():
    assert remote.clean_host(" https://ConvoHub.Example.com/x/mcp ") == "convohub.example.com"
    assert remote.clean_host("convohub.example.co.uk") == "convohub.example.co.uk"
    for bad in ("", "localhost", "not a host", "abc.trycloudflare.com", "-x.example.com"):
        with pytest.raises(ValueError):
            remote.clean_host(bad)
    assert remote.clean_token(TOKEN) == TOKEN
    # Cloudflare's whole install command works too.
    assert remote.clean_token(f"cloudflared.exe service install {TOKEN}") == TOKEN
    assert remote.clean_token(f'sudo cloudflared service install "{TOKEN}"') == TOKEN
    for bad in ("", "hello", "eyJub3QiOiJhIHRva2VuIn0", base64.b64encode(b"[1,2]").decode()):
        with pytest.raises(ValueError):
            remote.clean_token(bad)
    assert remote.tunnel_id(TOKEN) == "6ff42ae2-765d-4adf-8112-31c55c1551ef"


def test_token_lives_in_the_keystore_never_in_the_database_or_answers(setup):
    f = remote.save_fixed(mode="fixed", host="convohub.example.com", token=TOKEN)
    assert f == {"mode": "fixed", "host": "convohub.example.com", "token_set": True,
                 "tunnel": "6ff42ae2-765d-4adf-8112-31c55c1551ef", "port": remote.PORT,
                 "autostart": False}
    assert keystore.load_key(keystore.TUNNEL_TOKEN) == TOKEN
    assert TOKEN not in (config.DB_PATH).read_bytes().decode("utf-8", "replace")
    assert TOKEN not in json.dumps(remote.fixed_settings())
    remote.save_fixed(clear_token=True)
    assert remote.fixed_settings()["token_set"] is False


def test_fixed_tunnel_runs_with_the_token_in_the_environment(setup, fake_tunnel):
    remote.save_fixed(mode="fixed", host="convohub.example.com", token=TOKEN)
    s = fake_tunnel.start()
    assert s["running"] and s["mode"] == "fixed" and s["error"] is None
    secret = s["url"].split("/")[3]
    assert s["url"] == f"https://convohub.example.com/{secret}/mcp"
    p = FakeProc.started[-1]
    assert p.argv[-3:] == ["--config", str(remote.tunnel_config()), "--no-autoupdate", "run"][-3:]
    assert TOKEN not in " ".join(p.argv) and p.env["TUNNEL_TOKEN"] == TOKEN
    assert remote.is_our_tunnel(" ".join(p.argv))
    # The same address after turning it off and on again (Gemini is connected once).
    fake_tunnel.stop()
    assert fake_tunnel.start()["url"] == s["url"]


def test_new_secret_changes_the_address_at_once(setup, fake_tunnel):
    remote.save_fixed(mode="fixed", host="convohub.example.com", token=TOKEN)
    old = fake_tunnel.start()["url"]
    new = fake_tunnel.new_fixed_secret()["url"]
    assert new != old and new.startswith("https://convohub.example.com/")
    assert fake_tunnel.gate.prefix == "/" + new.split("/")[3]  # the running server already uses the new one
    fake_tunnel.stop()
    assert fake_tunnel.start()["url"] == new


def test_quick_mode_still_gets_a_new_secret_each_time(setup, fake_tunnel):
    FakeProc.output = "INF |  https://abc-def.trycloudflare.com  |\n"
    first = fake_tunnel.start()
    assert first["mode"] == "quick" and first["url"].startswith("https://abc-def.trycloudflare.com/")
    assert "TUNNEL_TOKEN" not in (FakeProc.started[-1].env or {})
    fake_tunnel.stop()
    assert fake_tunnel.start()["url"] != first["url"]


def test_fixed_mode_needs_host_and_token_and_reports_failures(setup, fake_tunnel):
    remote.save_fixed(mode="fixed", host="convohub.example.com")
    s = fake_tunnel.start()
    assert not s["running"] and "token" in s["error"].lower() and not FakeProc.started
    remote.save_fixed(token=TOKEN)
    FakeProc.output = f"ERR Provided Tunnel token is not valid {TOKEN}\n"  # cloudflared quits
    s = fake_tunnel.start()
    assert not s["running"] and "token" in s["error"].lower() and TOKEN not in s["error"]


def test_only_our_own_tunnels_count_as_stale(setup):
    cfg = remote.tunnel_config()
    assert remote.is_our_tunnel(f'"C:/cf/cloudflared.exe" tunnel --config {cfg} --no-autoupdate run')
    assert remote.is_our_tunnel(f"cloudflared tunnel --config {cfg} --no-autoupdate --url http://127.0.0.1:{remote.PORT}")
    assert not remote.is_our_tunnel("cloudflared tunnel run my-site")
    assert not remote.is_our_tunnel("cloudflared tunnel --config C:/Users/me/.cloudflared/config.yml --no-autoupdate run")
    assert not remote.is_our_tunnel(f"notepad {cfg} --no-autoupdate run")


def test_fixed_api(setup, monkeypatch):
    from convohub.main import app
    with TestClient(app) as c:
        assert c.get("/api/remote/fixed").json()["mode"] == "quick"
        assert c.put("/api/remote/fixed", json={"host": "no host"}).status_code == 400
        assert c.put("/api/remote/fixed", json={"token": "hello"}).status_code == 400
        r = c.put("/api/remote/fixed", json={"mode": "fixed", "host": "convohub.example.com", "token": TOKEN})
        assert r.status_code == 200 and TOKEN not in r.text and r.json()["fixed"]["token_set"]
        assert TOKEN not in c.get("/api/remote/fixed").text
        assert c.put("/api/remote/fixed", json={"mode": "other"}).status_code == 422
        # Another website can't change it (origin check).
        assert c.put("/api/remote/fixed", json={"mode": "quick"}, headers={"Origin": "https://evil.example"}).status_code == 403
        assert "url" in c.post("/api/remote/fixed/new-secret").json()


# ---------- always on (DECISIONS #85) ----------

def test_address_turns_on_with_convohub_only_when_asked_and_fixed(setup, monkeypatch):
    assert not remote.autostart_wanted()
    remote.save_fixed(mode="fixed", host="convohub.example.com", token=TOKEN)
    assert not remote.autostart_wanted()  # not asked for
    remote.save_fixed(autostart=True)
    assert remote.autostart_wanted() and remote.fixed_settings()["autostart"] is True
    remote.save_fixed(mode="quick")
    assert not remote.autostart_wanted()  # a temporary address would be a new one nobody connected
    remote.save_fixed(mode="fixed", clear_token=True)
    assert not remote.autostart_wanted()


def test_convohub_start_turns_the_address_on(setup, monkeypatch):
    import threading
    from convohub.main import app
    started = threading.Event()
    monkeypatch.setattr(remote.remote, "start", lambda: started.set())
    remote.save_fixed(mode="fixed", host="convohub.example.com", token=TOKEN, autostart=True)
    with TestClient(app) as c:
        assert started.wait(5)
        assert c.put("/api/remote/fixed", json={"autostart": False}).json()["fixed"]["autostart"] is False
    started.clear()
    with TestClient(app):
        assert not started.wait(0.5)
