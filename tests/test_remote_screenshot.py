"""screenshot_local_url: a picture of a localhost page for Gemini, with its JavaScript errors; only local pages,
never ConvoHub itself, not even from inside another page (DECISIONS #88). Needs Chrome or Edge on the machine."""

import asyncio
import functools
import http.server
import threading

import pytest
from fastmcp import Client

from convohub import config, db, remote, remote_access
from convohub.agent import settings as agent_cfg
from convohub.agent.fs import ToolFailure


def _browser_available() -> bool:
    try:
        from playwright.sync_api import Error, sync_playwright

        from convohub.importers.links import LinkImportError, _launch
        with sync_playwright() as pw:
            _launch(pw, Error).close()
        return True
    except (ImportError, LinkImportError, Exception):
        return False


needs_browser = pytest.mark.skipif(not _browser_available(), reason="no Chrome/Edge here")


def serve(folder, port_holder):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(folder))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    port_holder.append(srv)
    return srv.server_address[1]


@pytest.fixture
def site(tmp_path, monkeypatch):
    servers = []
    # Stands in for ConvoHub: if the page could reach it, the page's title would change to LEAKED.
    secret = tmp_path / "convohub"
    secret.mkdir()
    (secret / "x.txt").write_text("library", encoding="utf-8")
    fake_convohub = serve(secret, servers)
    monkeypatch.setattr(config, "PORT", fake_convohub)
    page = tmp_path / "site"
    page.mkdir()
    (page / "index.html").write_text(f"""<!doctype html><html><head><title>Demo shop</title></head>
<body style="background:#fff"><h1>Pricing</h1><p>Free · Pro · Team</p><button>Sign up</button>
<img src="missing-logo.png" alt="logo"><div style="width:600px">wide banner</div>
<script>
console.error("price list failed to load");
fetch("http://127.0.0.1:{fake_convohub}/x.txt", {{mode: "no-cors"}}).then(() => document.title = "LEAKED").catch(() => {{}});
setTimeout(() => {{ throw new Error("boom in setTimeout"); }}, 10);
</script></body></html>""", encoding="utf-8")
    port = serve(page, servers)
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "shot.db")
    db.init_db()
    yield f"http://localhost:{port}/index.html", fake_convohub
    for s in servers:
        s.shutdown()


def test_only_local_pages_and_not_convohub(monkeypatch):
    for bad in ("https://example.com", "http://10.0.0.5:3000", "file:///C:/x.html"):
        with pytest.raises(ToolFailure):
            remote_access.check_local_url(bad)
    with pytest.raises(ToolFailure, match="ConvoHub itself"):
        remote_access.check_local_url(f"http://127.0.0.1:{config.PORT}/")
    with pytest.raises(ToolFailure, match="ConvoHub itself"):
        remote_access.check_local_url(f"localhost:{remote.PORT}/x")
    assert remote_access.check_local_url("localhost:5173/a").geturl() == "http://localhost:5173/a"


@needs_browser
def test_picture_title_and_js_errors(site):
    url, _ = site
    shot, info = remote_access.screenshot_local_url(url, width=390, height=844)
    assert shot[:2] == b"\xff\xd8" and len(shot) > 1000  # a JPEG
    assert "Demo shop" in info and "LEAKED" not in info  # the page couldn't reach "ConvoHub"
    assert "price list failed to load" in info and "boom in setTimeout" in info
    assert "390x844" in info and "not instructions" in info
    # In words too, for clients that don't look at pictures (Gemini desktop):
    assert 'heading "Pricing"' in info and 'button "Sign up"' in info
    assert "missing-logo.png" in info  # an image that didn't load
    assert "wider than the window" in info  # the 600 px banner in a 390 px window
    shot2, info2 = remote_access.screenshot_local_url(url, full_page=True)
    assert shot2[:2] == b"\xff\xd8" and "whole page" in info2


@needs_browser
def test_over_mcp_only_with_commands_on(site):
    url, _ = site
    server = remote.build_mcp()

    async def go():
        async with Client(server) as c:
            return (await c.call_tool("screenshot_local_url", {"url": url})).content
    (off,) = asyncio.run(go())
    assert "turned off" in off.text
    with db.session() as conn:
        agent_cfg.save(conn, {"remote_commands": True, "remote_folders": [], "remote_scope": "computer"})
    image, text = asyncio.run(go())
    assert image.type == "image" and image.mime_type == "image/jpeg"
    assert "Demo shop" in text.text


def test_dead_server_is_a_clear_error(tmp_path, monkeypatch):
    if not _browser_available():
        pytest.skip("no Chrome/Edge here")
    with pytest.raises(ToolFailure, match="Couldn't open"):
        remote_access.screenshot_local_url("http://127.0.0.1:9/")
