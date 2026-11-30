"""Who calls the online address: each call is labelled (Google / Google Cloud / this computer / unknown) from
Cloudflare's CF-Connecting-IP and Google's published ranges; unknown callers raise a warning (DECISIONS #87)."""

import ipaddress
import json
import socket
import threading
import time

import httpx
import pytest
import uvicorn
from fastapi.testclient import TestClient

from convohub import config, db, remote

GOOG = ["8.8.8.0/24", "34.0.0.0/8", "2001:4860::/32"]
CLOUD = ["34.0.0.0/8"]


@pytest.fixture
def ranges(monkeypatch):
    monkeypatch.setitem(remote._ranges, "goog", [ipaddress.ip_network(x) for x in GOOG])
    monkeypatch.setitem(remote._ranges, "cloud", [ipaddress.ip_network(x) for x in CLOUD])


def test_classify(ranges):
    assert remote.classify_ip("8.8.8.8") == "google"
    assert remote.classify_ip("2001:4860::1") == "google"
    assert remote.classify_ip("34.1.2.3") == "google_cloud"  # anyone's server on Google Cloud
    assert remote.classify_ip("203.0.113.5") == "unknown"
    assert remote.classify_ip("127.0.0.1") == remote.classify_ip(None) == "local"
    assert remote.classify_ip("not an ip") == "unknown"


def test_unchecked_without_googles_list(monkeypatch):
    monkeypatch.setitem(remote._ranges, "goog", [])
    assert remote.classify_ip("203.0.113.5") == "unchecked"  # no false alarm when the list couldn't be loaded


@pytest.mark.real_ranges_loader
def test_ranges_are_downloaded_kept_and_refreshed(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    monkeypatch.setitem(remote._ranges, "goog", [])
    got = []
    me = threading.current_thread()

    def fake_get(url, timeout=None):
        if threading.current_thread() is me:  # a loader thread left by another test's server isn't ours
            got.append(url)
        prefixes = GOOG if url.endswith("goog.json") else CLOUD
        return httpx.Response(200, json={"prefixes": [{"ipv6Prefix" if ":" in p else "ipv4Prefix": p} for p in prefixes]})
    monkeypatch.setattr(httpx, "get", fake_get)
    assert remote.load_google_ranges() and len(got) == 2
    assert remote.classify_ip("8.8.8.8") == "google"
    assert remote.load_google_ranges() and len(got) == 2  # a fresh saved copy: no new download

    def offline(url, timeout=None):
        raise httpx.ConnectError("offline")
    monkeypatch.setattr(httpx, "get", offline)
    saved = json.loads(remote.ranges_file().read_text(encoding="utf-8"))
    saved["fetched"] = time.time() - remote.RANGES_MAX_AGE_S - 10
    remote.ranges_file().write_text(json.dumps(saved), encoding="utf-8")
    assert remote.load_google_ranges()  # can't refresh: the old copy still works
    assert remote.classify_ip("203.0.113.5") == "unknown"


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture
def served(tmp_path, monkeypatch, ranges):
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "callers.db")
    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    # The server's start-up loads Google's real list in the background; it must not replace the test ranges
    # halfway through (that raced on macOS CI), nor write to the real data folder.
    monkeypatch.setattr(remote, "load_google_ranges", lambda fetch=True: True)
    db.init_db()
    r = remote.Remote()
    port = free_port()
    server = uvicorn.Server(uvicorn.Config(remote.build_app("k3y", r._log_call), host="127.0.0.1", port=port,
                                          log_level="warning", lifespan="on"))
    th = threading.Thread(target=server.run, daemon=True)
    th.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}/k3y/mcp", r
    server.should_exit = True
    th.join(5)


def call(url, headers=None):
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "read_memory", "arguments": {}}}
    h = {"Accept": "application/json, text/event-stream", **(headers or {})}
    assert httpx.post(url, json=body, headers=h, timeout=20).status_code == 200


def test_calls_are_labelled_and_unknown_ones_warn(served):
    url, r = served
    call(url, {"CF-Connecting-IP": "8.8.8.8", "CF-IPCountry": "US"})
    assert r.calls[0]["from"] == "google" and r.calls[0]["country"] == "US" and not r.alerts
    call(url)  # straight from this computer (no tunnel header)
    assert r.calls[0]["from"] == "local" and not r.alerts
    call(url, {"CF-Connecting-IP": "34.5.6.7"})
    assert r.calls[0]["from"] == "google_cloud" and r.alerts[0]["ip"] == "34.5.6.7"  # anyone's server warns too
    r.dismiss_alerts()
    for _ in range(2):
        call(url, {"CF-Connecting-IP": "203.0.113.5", "CF-IPCountry": "DE"})
    (a,) = r.alerts
    assert a["ip"] == "203.0.113.5" and a["country"] == "DE" and a["count"] == 2 and a["tool"] == "read_memory"
    assert r.status()["alerts"] == r.alerts
    r.dismiss_alerts()
    assert not r.alerts


def test_alerts_api(tmp_path, monkeypatch):
    from convohub.main import app
    from convohub.remote import remote as tunnel
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "a.db")
    monkeypatch.setattr(tunnel, "alerts", [])
    tunnel._alert("read_file", {"ip": "203.0.113.9", "country": "NL", "agent": "x"})
    with TestClient(app) as c:
        assert c.get("/api/remote/requests").json()["alerts"][0]["ip"] == "203.0.113.9"
        assert c.post("/api/remote/alerts/dismiss", headers={"Origin": "https://evil.example"}).status_code == 403
        assert c.post("/api/remote/alerts/dismiss").json()["alerts"] == []
        assert c.get("/api/remote/requests").json()["alerts"] == []
