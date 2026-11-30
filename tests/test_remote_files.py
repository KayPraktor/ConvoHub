"""Gemini on this computer, through the online address: read / change (never delete) / commands, each off by
default; only in chosen folders or the whole computer minus protected places; changes and commands wait for
the user's approval unless automatic mode is on (DECISIONS #81, #82)."""

import asyncio
import http.server
import re
import socket
import sys
import threading
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from convohub import config, db, remote, remote_access
from convohub.agent import settings as agent_cfg


@pytest.fixture(autouse=True)
def clean_state(monkeypatch):
    monkeypatch.setattr(remote_access, "WAIT_S", 0.3)  # don't wait 20 s for a click in tests
    remote_access.set_auto("off")
    remote_access._requests.clear()
    yield
    remote_access.set_auto("off")
    remote_access.stop_all()
    remote_access._procs.clear()


@pytest.fixture
def project(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "rf.db")
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "data")
    db.init_db()
    proj = tmp_path / "MyApp"
    (proj / "src").mkdir(parents=True)
    (proj / "src" / "pay.py").write_text("\n".join(f"line {i}" for i in range(1, 1501)), encoding="utf-8")
    (proj / "README.md").write_text("payment uses Stripe\n", encoding="utf-8")
    (proj / ".env").write_text("OPENROUTER_API_KEY=sk-or-v1-secret", encoding="utf-8")
    (proj / ".ssh").mkdir()
    other = tmp_path / "Private"
    other.mkdir()
    (other / "diary.txt").write_text("private", encoding="utf-8")
    return proj, other


def allow(folders=(), *, read=True, changes=False, commands=False, scope="folders"):
    with db.session() as conn:
        agent_cfg.save(conn, {"remote_folders": [str(f) for f in folders], "remote_files": read,
                              "remote_changes": changes, "remote_commands": commands, "remote_scope": scope})


def run(coro):
    return asyncio.run(coro)


def request_id(text: str) -> str:
    m = re.search(r'request_id "([0-9a-f]+)"', text)
    assert m, text
    return m.group(1)


# ---------- reading ----------

def test_everything_off_by_default(project):
    proj, _ = project
    assert "turned off" in remote.list_project_folders()
    assert "turned off" in remote.read_file(str(proj / "README.md"))
    assert "turned off" in run(remote.write_file(str(proj / "x.txt"), "x"))
    assert "turned off" in run(remote.run_command("echo hi"))
    assert "turned off" in remote.fetch_local_url("http://localhost:9")
    allow([proj], read=False)  # folders set but the switch is off
    assert "turned off" in remote.read_file(str(proj / "README.md"))


def test_reads_only_inside_the_chosen_folders(project):
    proj, other = project
    allow([proj])
    assert proj.resolve().as_posix() in remote.list_project_folders()
    assert "pay.py" in remote.list_directory(str(proj / "src"))
    assert "payment uses Stripe" in remote.read_file(str(proj / "README.md"))
    assert "README.md" in remote.find_files(str(proj), "*.md", "stripe")
    assert "src" in remote.find_folders(str(proj), "sr*")
    assert remote.read_file(str(other / "diary.txt")).startswith("Error:")
    assert remote.read_file(str(proj / ".env")).startswith("Error:")
    assert ".env" not in remote.find_files(str(proj))


def test_agent_folders_are_not_shared(project):
    proj, _ = project
    with db.session() as conn:  # allowed for agent mode, but not for Gemini
        agent_cfg.save(conn, {"allowed_folders": [str(proj)], "remote_files": True})
    assert "No folders are set" in remote.read_file(str(proj / "README.md"))


def test_large_files_come_in_pages(project):
    proj, _ = project
    allow([proj])
    first = remote.read_file(str(proj / "src" / "pay.py"), 1, 5000)  # asks for more than the per-call cap
    assert f"lines 1-{remote.REMOTE_MAX_LINES} of 1500" in first and f"start_line={remote.REMOTE_MAX_LINES + 1}" in first
    last = remote.read_file(str(proj / "src" / "pay.py"), 1201, 600)
    assert "line 1500" in last and "end of file" in last


# ---------- protected places ----------

def test_protected_places(project, monkeypatch):
    proj, _ = project
    home = proj.parent / "home"
    (home / ".ssh").mkdir(parents=True)
    (home / ".ssh" / "config").write_text("Host x", encoding="utf-8")
    (home / "notes.txt").write_text("hello", encoding="utf-8")
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: home))
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    (config.DATA_DIR / "convohub.db.copy").write_text("db", encoding="utf-8")

    allow([home, config.DATA_DIR.parent], changes=True)
    assert "hello" in remote.read_file(str(home / "notes.txt"))
    assert "protected place" in remote.read_file(str(home / ".ssh" / "config"))          # inside an allowed folder
    assert "protected place" in remote.read_file(str(config.DATA_DIR / "convohub.db.copy"))  # ConvoHub's own data
    assert ".ssh" not in remote.find_folders(str(home), "*")

    # A folder the user lists on purpose works even inside a protected place.
    allow([home / ".ssh"])
    assert "Host x" in remote.read_file(str(home / ".ssh" / "config"))


def test_whole_computer_scope(project):
    proj, _ = project
    allow(scope="computer", changes=True)
    listed = remote.list_project_folders()
    assert "whole computer" in listed.lower() and remote_access._drives()[0] in listed
    readme = config.ROOT_DIR / "README.md"  # anywhere outside protected places is readable
    assert "ConvoHub" in remote.read_file(str(readme))
    if sys.platform == "win32":  # the test folder is under AppData\Local\Temp: app data is protected
        assert "protected place" in remote.read_file(str(proj / "README.md"))
    # ConvoHub's own code can be read but never changed (it can't rewrite its own rules).
    code = config.ROOT_DIR / "convohub" / "remote_access.py"
    assert "protected place" in run(remote.edit_file(str(code), "WAIT_S", "X"))


# ---------- changes: approval, automatic mode, never delete ----------

def test_write_waits_for_approval_then_runs(project):
    proj, _ = project
    allow([proj], changes=True)
    target = proj / "notes" / "todo.md"
    answer = run(remote.write_file(str(target), "- ship it\n"))
    assert "Waiting for the user's approval" in answer and not target.exists()
    rid = request_id(answer)
    pending = remote_access.list_requests()["pending"]
    assert pending[0]["kind"] == "write" and "+- ship it" in pending[0]["preview"]["diff"]
    assert "Still waiting" in remote.check_request(rid)

    remote_access.decide(rid, True)
    assert target.read_text(encoding="utf-8") == "- ship it\n"
    assert "Created" in remote.check_request(rid)
    assert remote_access.list_requests()["pending"] == []


def test_denied_change_does_nothing(project):
    proj, _ = project
    allow([proj], changes=True)
    rid = request_id(run(remote.create_folder(str(proj / "newdir"))))
    remote_access.decide(rid, False)
    assert not (proj / "newdir").exists()
    assert "denied" in remote.check_request(rid)


def test_approval_during_the_wait_returns_the_result(project, monkeypatch):
    proj, _ = project
    allow([proj], changes=True)
    monkeypatch.setattr(remote_access, "WAIT_S", 5)

    def approve_soon():
        import time
        for _ in range(50):
            pending = remote_access.list_requests()["pending"]
            if pending:
                remote_access.decide(pending[0]["id"], True)
                return
            time.sleep(0.05)
    threading.Thread(target=approve_soon).start()
    answer = run(remote.edit_file(str(proj / "README.md"), "Stripe", "Stripe and PayPal"))
    assert answer.startswith("Edited")
    assert "PayPal" in (proj / "README.md").read_text(encoding="utf-8")


def test_automatic_mode(project):
    proj, _ = project
    allow([proj], changes=True)
    remote_access.set_auto("1h")
    assert run(remote.create_folder(str(proj / "auto"))).startswith("Created folder")
    assert (proj / "auto").is_dir()
    assert remote_access.list_requests()["recent"][0]["approval"] == "auto"
    remote_access.set_auto("off")
    assert "Waiting" in run(remote.create_folder(str(proj / "asked")))


def test_no_delete_tool(project):
    names = {t.name for t in run(remote.build_mcp().list_tools())}
    assert not any("delete" in n or "remove" in n for n in names)
    assert {"write_file", "edit_file", "create_folder", "run_command", "start_process"} <= names


def test_changes_need_their_own_switch(project):
    proj, _ = project
    allow([proj], changes=False, commands=True)
    assert "turned off" in run(remote.write_file(str(proj / "x.txt"), "x"))


# ---------- commands, background programs, localhost ----------

def test_command_runs_after_approval(project):
    proj, _ = project
    allow([proj], commands=True)
    remote_access.set_auto("1h")
    out = run(remote.run_command("echo convohub-hi", str(proj)))
    assert "convohub-hi" in out and "[exit code 0]" in out


def test_background_process_and_output(project):
    proj, _ = project
    allow([proj], commands=True)
    remote_access.set_auto("1h")
    py = Path(sys.executable).as_posix()
    cmd = (f'& "{py}" -c "print(\'server ready\', flush=True); import time; time.sleep(30)"'
           if sys.platform == "win32" else f'"{py}" -c "print(\'server ready\', flush=True); import time; time.sleep(30)"')
    out = run(remote.start_process(cmd, str(proj)))
    assert "server ready" in out and "running" in out
    pid = re.search(r"Started process ([0-9a-f]+)", out).group(1)
    assert "server ready" in remote.process_output(pid)
    assert remote_access.list_processes()[0]["running"]
    assert "Stopped" in remote.stop_process(pid)
    assert not remote_access.list_processes()[0]["running"]


def test_fetch_local_url_only_local_and_not_convohub(project):
    proj, _ = project
    allow([proj], commands=True)

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(b"<h1>Dev server works</h1>")

        def log_message(self, *a):
            pass
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    srv = http.server.HTTPServer(("127.0.0.1", port), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        out = remote.fetch_local_url(f"http://localhost:{port}/")
        assert "HTTP 200" in out and "Dev server works" in out
    finally:
        srv.shutdown()
    assert "Only addresses on this computer" in remote.fetch_local_url("https://example.com/")
    assert "ConvoHub itself" in remote.fetch_local_url(f"http://127.0.0.1:{config.PORT}/api/settings/key")
    assert "ConvoHub itself" in remote.fetch_local_url(f"http://127.0.0.1:{remote.PORT}/")


# ---------- the MCP server and the API ----------

def test_tools_are_listed_and_logged_over_mcp(project):
    from fastmcp import Client
    proj, _ = project
    allow([proj], changes=True)
    remote_access.set_auto("1h")
    calls = []
    server = remote.build_mcp(lambda n, a, *_: calls.append((n, a)))

    async def go():
        async with Client(server) as c:
            r1 = await c.call_tool("read_file", {"path": str(proj / "README.md")})
            r2 = await c.call_tool("create_folder", {"path": str(proj / "via-mcp")})
            return [" ".join(getattr(x, "text", "") for x in r.content) for r in (r1, r2)]
    read, made = run(go())
    assert "payment uses Stripe" in read and made.startswith("Created folder")
    assert [c[0] for c in calls] == ["read_file", "create_folder"]


def test_settings_and_requests_api(project, tmp_path):
    proj, _ = project
    from convohub.main import app
    with TestClient(app) as c:
        s = c.get("/api/remote/files").json()
        assert (s["enabled"], s["changes"], s["commands"], s["scope"], s["folders"]) == (False, False, False, "folders", [])
        assert s["auto"]["on"] is False and s["protected"]
        s = c.put("/api/remote/files", json={"enabled": True, "changes": True, "folders": [str(proj)]}).json()
        assert s["enabled"] and s["changes"] and not s["commands"]
        assert c.put("/api/remote/files", json={"folders": [str(tmp_path / "nope")]}).status_code == 400
        assert c.put("/api/remote/files", json={"scope": "everything"}).status_code == 422

        rid = request_id(run(remote.write_file(str(proj / "api.txt"), "hi")))
        assert c.get("/api/remote/requests").json()["pending"][0]["id"] == rid
        assert c.post(f"/api/remote/requests/{rid}", json={"approve": True}).json()["status"] == "done"
        assert (proj / "api.txt").read_text(encoding="utf-8") == "hi"
        assert c.post("/api/remote/requests/nope", json={"approve": True}).status_code == 404

        assert c.put("/api/remote/auto", json={"mode": "1h"}).json()["on"] is True
        assert c.put("/api/remote/auto", json={"mode": "off"}).json()["on"] is False
        assert c.put("/api/remote/auto", json={"mode": "forever"}).status_code == 422


# ---------- history and undo (DECISIONS #83) ----------

def _last():
    return remote_access.history()[0]


def test_undo_an_edit_brings_the_previous_version_back(project):
    proj, _ = project
    allow([proj], changes=True)
    remote_access.set_auto("1h")
    readme = proj / "README.md"
    assert "Edited" in run(remote.edit_file(str(readme), "Stripe", "Zarinpal"))
    e = _last()
    assert e["kind"] == "edit" and e["approval"] == "auto" and e["can_undo"] and "Zarinpal" in str(e["preview"])
    remote_access.undo(e["id"])
    assert readme.read_text(encoding="utf-8") == "payment uses Stripe\n"
    assert _last()["undone_at"] and not _last()["can_undo"]
    with pytest.raises(remote_access.UndoRefused):
        remote_access.undo(e["id"])  # only once


def test_undo_a_new_file_moves_it_to_the_backups_not_deleted(project):
    proj, _ = project
    allow([proj], changes=True)
    remote_access.set_auto("1h")
    new = proj / "docs" / "deep" / "plan.md"
    run(remote.write_file(str(new), "# plan\n"))
    e = _last()
    assert e["new_file"] and e["can_undo"]
    remote_access.undo(e["id"])
    assert not new.exists() and not (proj / "docs").exists()  # the folders it created are gone too (empty)
    kept = list(remote_access.backup_dir().glob("*plan.md.replaced"))
    assert len(kept) == 1 and kept[0].read_text(encoding="utf-8") == "# plan\n"


def test_undo_asks_first_when_the_file_changed_again(project):
    proj, _ = project
    allow([proj], changes=True)
    remote_access.set_auto("1h")
    readme = proj / "README.md"
    run(remote.write_file(str(readme), "v2\n"))
    e = _last()
    readme.write_text("v3 by the user\n", encoding="utf-8")
    with pytest.raises(remote_access.UndoRefused) as err:
        remote_access.undo(e["id"])
    assert err.value.code == "changed" and readme.read_text(encoding="utf-8") == "v3 by the user\n"
    remote_access.undo(e["id"], force=True)
    assert readme.read_text(encoding="utf-8") == "payment uses Stripe\n"
    assert any(p.read_text(encoding="utf-8") == "v3 by the user\n"
               for p in remote_access.backup_dir().glob("*README.md.replaced"))  # nothing is lost


def test_undo_a_folder_only_while_empty(project):
    proj, _ = project
    allow([proj], changes=True)
    remote_access.set_auto("1h")
    run(remote.create_folder(str(proj / "a" / "b")))
    e = _last()
    (proj / "a" / "b" / "mine.txt").write_text("keep me", encoding="utf-8")
    with pytest.raises(remote_access.UndoRefused) as err:
        remote_access.undo(e["id"])
    assert err.value.code == "not_empty" and (proj / "a" / "b" / "mine.txt").exists()
    (proj / "a" / "b" / "mine.txt").unlink()
    remote_access.undo(e["id"])
    assert not (proj / "a").exists()
    run(remote.create_folder(str(proj / "src")))  # already there: nothing to undo
    assert not _last()["can_undo"]


def test_history_has_denied_and_commands_but_they_cant_be_undone(project):
    proj, _ = project
    allow([proj], changes=True, commands=True)
    rid = request_id(run(remote.write_file(str(proj / "x.txt"), "x")))
    remote_access.decide(rid, False)
    remote_access.set_auto("1h")
    run(remote.run_command("echo hi", str(proj)))
    cmd, denied = remote_access.history()[:2]
    assert denied["status"] == "denied" and not denied["can_undo"] and not (proj / "x.txt").exists()
    assert cmd["kind"] == "command" and cmd["status"] == "done" and not cmd["can_undo"] and "hi" in cmd["result"]


def test_history_keeps_a_limit_and_drops_old_backups(project, monkeypatch):
    proj, _ = project
    allow([proj], changes=True)
    remote_access.set_auto("1h")
    monkeypatch.setattr(remote_access, "KEEP_HISTORY", 3)
    for i in range(5):
        run(remote.write_file(str(proj / "README.md"), f"v{i}\n"))
    assert len(remote_access.history()) == 3
    assert len(list(remote_access.backup_dir().glob("*.before"))) == 3


def test_history_and_undo_api(project):
    from convohub.main import app
    proj, _ = project
    allow([proj], changes=True)
    remote_access.set_auto("1h")
    readme = proj / "README.md"
    run(remote.write_file(str(readme), "v2\n"))
    readme.write_text("v3\n", encoding="utf-8")
    with TestClient(app) as c:
        items = c.get("/api/remote/history").json()["items"]
        assert items[0]["kind"] == "write" and items[0]["can_undo"]
        r = c.post(f"/api/remote/history/{items[0]['id']}/undo", json={}).json()
        assert r["ok"] is False and r["confirm"] and readme.read_text(encoding="utf-8") == "v3\n"
        r = c.post(f"/api/remote/history/{items[0]['id']}/undo", json={"force": True}).json()
        assert r["ok"] and r["entry"]["undone_at"] and readme.read_text(encoding="utf-8") == "payment uses Stripe\n"
        assert c.post(f"/api/remote/history/{items[0]['id']}/undo", json={}).status_code == 400
        assert c.post("/api/remote/history/99999/undo", json={}).status_code == 404
