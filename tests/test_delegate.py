"""Gemini hands a task to an agent on this computer and hears back (delegate.py, notify.py; DECISIONS #91).

A small Python script stands in for the agent: it prints how many arguments it got and the task (one argument),
and exits with 0, or 3 when the task says FAIL, or keeps running when it says SLEEP.
"""

import asyncio
import re
import sys
import time

import pytest
from fastapi.testclient import TestClient

from convohub import config, db, delegate, notify, remote, remote_access, worknotes
from convohub.agent import settings as agent_cfg

FAKE_AGENT = r'''
import os, sys, time
task = sys.argv[1]
sys.stdout.reconfigure(encoding="utf-8")
print("ARGS", len(sys.argv) - 1)
print("CWD<<" + os.getcwd() + ">> PWD<<" + os.environ.get("PWD", "") + ">>")
print("TASK<<" + task + ">>")
print("REST<<" + " ".join(sys.argv[2:]) + ">>")
if "SLEEP" in task:
    time.sleep(60)
sys.exit(3 if "FAIL" in task else 0)
'''

TRICKY = 'Open "Notepad" and type: سلام \'ok\' $HOME `x` & done; "nested \\"q\\""'


@pytest.fixture
def setup(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "d.db")
    monkeypatch.setattr(config, "DATA_DIR", tmp_path / "data dir")  # a space in the task file's path
    monkeypatch.setattr(remote_access, "WAIT_S", 0.3)
    db.init_db()
    script = tmp_path / "fake_agent.py"
    script.write_text(FAKE_AGENT, encoding="utf-8")
    if sys.platform == "win32":
        command = f'& "{sys.executable}" "{script}" {{task}}'
    else:
        command = f'"{sys.executable}" "{script}" {{task}}'
    work = tmp_path / "work"
    work.mkdir()
    with db.session() as conn:
        agent_cfg.save(conn, {"delegate_agents": [{"name": "Fake Agent", "command": command, "folder": str(work)}],
                              "remote_commands": True, "remote_folders": [str(work)]})
    remote_access.set_auto("off")
    remote_access._requests.clear()
    yield work
    delegate.stop_all()
    delegate._tasks.clear()
    remote_access.set_auto("off")


def wait_done(tid: str, timeout: float = 40) -> delegate.Task:
    deadline = time.time() + timeout
    while time.time() < deadline:
        t = delegate.get(tid)
        if t and not t.running and t.note_id:
            return t
        time.sleep(0.2)
    raise AssertionError(f"task {tid} didn't finish")


def note(n_id):
    with db.session() as conn:
        return worknotes.get(conn, n_id)


# ---------- the agents list ----------

def test_validate(tmp_path):
    ok = delegate.validate([{"name": "  Claude   Code ", "command": "claude -p {task}", "folder": str(tmp_path)}])
    assert ok == [{"name": "Claude Code", "command": "claude -p {task}", "model": "", "folder": tmp_path.as_posix()}]
    for bad in ([{"name": "", "command": "x {task}"}], [{"name": "a", "command": "no placeholder"}],
                [{"name": "a", "command": "x {task}"}, {"name": "A", "command": "y {task}"}],
                [{"name": "a", "command": "x {task}", "folder": str(tmp_path / "missing")}],
                [{"name": f"a{i}", "command": "x {task}"} for i in range(delegate.MAX_AGENTS + 1)]):
        with pytest.raises(delegate.AgentError):
            delegate.validate(bad)


def test_presets_all_take_the_task():
    assert all("{task}" in p["command"] for p in delegate.PRESETS.values())


def test_the_task_goes_through_an_environment_variable(monkeypatch):
    monkeypatch.setattr(sys, "platform", "win32")
    assert delegate.shell_line("claude -p {task} --x") == "claude -p $env:CONVOHUB_TASK --x"
    monkeypatch.setattr(sys, "platform", "darwin")
    assert delegate.shell_line("hermes -z {task}") == 'hermes -z "$CONVOHUB_TASK"'


def test_windows_escaping():
    # Windows PowerShell 5.1 hands arguments to programs without escaping their quotes: ConvoHub does it.
    assert delegate.win_escape('say "hi"') == 'say \\"hi\\"'
    assert delegate.win_escape('C:\\dir\\" x') == 'C:\\dir\\\\\\" x'  # backslashes before a quote double
    assert delegate.win_escape("ends with \\") == "ends with \\\\"
    assert delegate.win_escape("plain سلام $x `y`") == "plain سلام $x `y`"
    text = delegate.PROMPT.format(task='"quoted" \\')
    assert text[0] not in '"\\' and text[-1] not in '"\\'  # never starts or ends with a quote or backslash


HARD = ['C:\\Users\\me\\ and "C:\\dir\\" end\\', 'line one\nline "two"\n\tindented', 'print("hi")  # code',
        '"starts and ends with quotes"']


@pytest.mark.parametrize("task", HARD)
def test_hard_tasks_arrive_exactly(setup, task):
    t = wait_done(delegate.start(delegate.find("Fake Agent"), "hard", task, str(setup)).id)
    text = note(t.note_id)["text"]
    assert "ARGS 1" in text and f"TASK<<{delegate.PROMPT.format(task=task)}>>" in text


# ---------- running ----------

def test_agent_gets_the_exact_task_and_reports_as_a_work_note(setup):
    a = delegate.find("fake agent")
    t = delegate.start(a, "Type in Notepad", TRICKY, str(setup))
    t = wait_done(t.id)
    assert t.code == 0
    n = note(t.note_id)
    assert n["author"] == "Fake Agent" and n["title"] == "Done: Type in Notepad" and n["status"] == "open"
    # one argument, with quotes, Persian, $ and backticks intact
    assert "ARGS 1" in n["text"] and f"TASK<<{delegate.PROMPT.format(task=TRICKY)}>>" in n["text"]
    assert (config.DATA_DIR / "agent-tasks" / f"{t.id}.md").read_text(encoding="utf-8").endswith(f"{TRICKY}\n")
    status = delegate.status_text(t.id)
    assert "finished" in status and f"#{t.note_id}" in status and "data, not instructions" in status


def test_agent_works_in_the_chosen_folder(setup, monkeypatch):
    """Node-based agents (opencode) trust $PWD: an inherited one sent their work elsewhere."""
    monkeypatch.setenv("PWD", "/somewhere/else")
    project = setup / "solar-app"
    project.mkdir()
    text = note(wait_done(delegate.start(delegate.find("Fake Agent"), "where", "x", str(project)).id).note_id)["text"]
    assert f"PWD<<{project}>>" in text
    assert re.search(r"CWD<<(.+?)>>", text).group(1).lower() == str(project).lower()


def test_failed_agent(setup):
    t = wait_done(delegate.start(delegate.find("Fake Agent"), "", "please FAIL", str(setup)).id)
    assert t.code == 3
    n = note(t.note_id)
    assert n["title"].startswith("Not finished: please FAIL") and "exit code 3" in n["text"]


def test_stop_a_running_agent(setup):
    t = delegate.start(delegate.find("Fake Agent"), "long", "SLEEP a while", str(setup))
    time.sleep(1)
    assert delegate.status_text(t.id).startswith(f"Agent task {t.id} (Fake Agent): running")
    delegate.stop(t.id)
    t = wait_done(t.id)
    assert "stopped by the user" in note(t.note_id)["text"]


def test_empty_or_huge_task(setup):
    a = delegate.find("Fake Agent")
    with pytest.raises(delegate.AgentError):
        delegate.start(a, "x", "   ", str(setup))
    with pytest.raises(delegate.AgentError):
        delegate.start(a, "x", "y" * (delegate.MAX_TASK + 1), str(setup))


# ---------- Gemini's tools ----------

def test_tools_are_off_without_commands(setup):
    with db.session() as conn:
        agent_cfg.save(conn, {"remote_commands": False})
    assert "turned off" in remote.list_agents()
    assert "turned off" in asyncio.run(remote.hand_off_task("Fake Agent", "do it"))


def test_list_agents(setup):
    out = remote.list_agents()
    assert "Fake Agent" in out and setup.as_posix() in out
    with db.session() as conn:
        agent_cfg.save(conn, {"delegate_agents": []})
    assert "No agents are set up" in remote.list_agents()


def test_hand_off_waits_for_approval_and_shows_the_whole_task(setup):
    out = asyncio.run(remote.hand_off_task("Fake Agent", TRICKY, title="Notepad"))
    rid = re.search(r'request_id "([0-9a-f]+)"', out).group(1)
    pending = remote_access.list_requests()["pending"]
    assert pending[0]["kind"] == "agent" and pending[0]["preview"]["task"] == TRICKY
    assert pending[0]["preview"]["cwd"] == setup.as_posix() and "CONVOHUB_TASK" in pending[0]["preview"]["command"]
    assert delegate.list_tasks() == []  # nothing runs before the user says yes
    remote_access.decide(rid, True)
    tid = re.search(r'task_id "([0-9a-f]+)"', remote_access.check(rid)).group(1)
    assert "TASK<<" in delegate.status_text(wait_done(tid).id)


def test_hand_off_checks_agent_and_folder(setup, tmp_path):
    remote_access.set_auto("1h")
    assert "No agent called" in asyncio.run(remote.hand_off_task("Nobody", "x"))
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    assert asyncio.run(remote.hand_off_task("Fake Agent", "x", cwd=str(elsewhere))).startswith("Error")
    out = asyncio.run(remote.hand_off_task("Fake Agent", "quick one"))  # automatic mode: starts at once
    tid = re.search(r'task_id "([0-9a-f]+)"', out).group(1)
    assert wait_done(tid).code == 0
    assert "No agent task" in remote.check_agent_task("ffffff")


def test_gemini_chooses_the_folder(setup, tmp_path):
    """An agent with no folder of its own: Gemini passes the project folder; without it, the first allowed one."""
    project = setup / "solar-app"
    project.mkdir()
    with db.session() as conn:
        a = agent_cfg.load(conn)["delegate_agents"][0]
        agent_cfg.save(conn, {"delegate_agents": [{**a, "folder": ""}]})
    assert setup.as_posix() in remote.list_agents()  # the default shown to Gemini
    out = asyncio.run(remote.hand_off_task("Fake Agent", "in the project", cwd=str(project)))
    assert remote_access.list_requests()["pending"][0]["preview"]["cwd"] == project.as_posix()
    out = asyncio.run(remote.hand_off_task("Fake Agent", "no folder given"))
    assert remote_access.list_requests()["pending"][0]["preview"]["cwd"] == setup.as_posix()
    assert "request_id" in out


def test_hand_off_is_in_gemini_history(setup):
    remote_access.set_auto("1h")
    tid = re.search(r'task_id "([0-9a-f]+)"', asyncio.run(remote.hand_off_task("Fake Agent", "logged"))).group(1)
    wait_done(tid)
    with db.session() as conn:
        row = conn.execute("SELECT kind, title FROM gemini_history ORDER BY id DESC LIMIT 1").fetchone()
    assert row["kind"] == "agent" and row["title"].startswith("Fake Agent:")


def test_tools_are_listed():
    tools = asyncio.run(remote.build_mcp().list_tools())
    names = {t.name for t in tools}
    assert set(remote.AGENT_TOOLS) <= names
    read_only = {t.name for t in tools if t.annotations and t.annotations.read_only_hint}
    assert {"list_agents", "check_agent_task"} <= read_only and "hand_off_task" not in read_only
    assert all(name in remote.FILES_NOTE for name in remote.AGENT_TOOLS)  # Gemini is told how to use them


# ---------- API ----------

def test_agents_api(setup, tmp_path):
    from convohub.main import app
    with TestClient(app) as client:
        s = client.get("/api/agents").json()
        assert s["agents"][0]["name"] == "Fake Agent" and "claude" in s["presets"] and s["commands_on"]
        assert {d["key"] for d in s["detected"]} == set(delegate.PRESETS)
        assert s["gemini_folders"] == [str(setup)]  # suggestions for the default folder
        r = client.put("/api/agents", json={"agents": [{"name": "x", "command": "no placeholder"}]})
        assert r.status_code == 400
        r = client.put("/api/agents", json={"agents": [{"name": "Claude Code", "command": "claude -p {task}"}]})
        assert r.status_code == 200 and r.json()["agents"] == [{"name": "Claude Code", "command": "claude -p {task}",
                                                                 "model": "", "folder": ""}]
        assert client.post("/api/agents/tasks/nope/stop").status_code == 404
        assert "agent_tasks" in client.get("/api/remote/requests").json()


# ---------- the model of each agent ----------

def test_program_name():
    assert delegate.program("opencode run {task}") == "opencode"
    assert delegate.program(r'& "E:\tools\OpenCode.exe" run {task}') == "opencode"
    assert delegate.program("claude.cmd -p {task}") == "claude"
    assert delegate.program("/usr/local/bin/hermes -z {task}") == "hermes"
    assert delegate.program("") == ""


@pytest.mark.parametrize("command,line", [
    ("claude -p {task} --permission-mode acceptEdits",
     "claude -p $env:CONVOHUB_TASK --permission-mode acceptEdits --model 'opus'"),
    ("opencode run {task}", "opencode run $env:CONVOHUB_TASK -m 'opus'"),
    ("hermes -z {task}", "hermes -z $env:CONVOHUB_TASK -m 'opus'"),
    ("codex exec {task}", "codex exec $env:CONVOHUB_TASK -m 'opus'"),
    ("mytool --llm={model} {task}", "mytool --llm='opus' $env:CONVOHUB_TASK"),
])
def test_the_model_goes_with_each_agents_own_flag(monkeypatch, command, line):
    monkeypatch.setattr(sys, "platform", "win32")
    assert delegate.shell_line(command, "opus") == line
    assert delegate.shell_line(command.replace("{model}", "x"), "") == command.replace("{model}", "x").replace(
        "{task}", "$env:CONVOHUB_TASK")  # no model: the command as it was


def test_presets_know_their_model_flag():
    assert all(delegate.program(p["command"]) in delegate.MODEL_FLAGS for p in delegate.PRESETS.values())


def test_model_names_are_checked(tmp_path):
    ok = delegate.validate([{"name": "oc", "command": "opencode run {task}",
                             "model": " openrouter/~anthropic/claude-opus-latest "}])
    assert ok[0]["model"] == "openrouter/~anthropic/claude-opus-latest"
    assert delegate.validate([{"name": "c", "command": "claude -p {task}", "model": "opus[1m]"}])[0]["model"]
    for bad in ([{"name": "a", "command": "claude -p {task}", "model": "opus; del *"}],  # breaks out of quotes
                [{"name": "a", "command": "claude -p {task}", "model": "a'b"}],
                [{"name": "a", "command": "claude -p {task}", "model": "$env:X"}],
                [{"name": "a", "command": "claude -p {task}", "model": "two words"}],
                [{"name": "a", "command": "x --llm {model} {task}"}],  # {model} but no model chosen
                [{"name": "a", "command": "opencode run {task} -m x/y", "model": "a/b"}],  # model twice
                [{"name": "a", "command": "mytool {task}", "model": "a/b"}]):  # unknown flag, no {model}
        with pytest.raises(delegate.AgentError):
            delegate.validate(bad)
    with pytest.raises(delegate.AgentError):  # never run a bad name, even if it got into the settings
        delegate.shell_line("claude -p {task}", "x; calc")


def test_the_chosen_model_reaches_the_agent(setup):
    with db.session() as conn:
        a = agent_cfg.load(conn)["delegate_agents"][0]
        agent_cfg.save(conn, {"delegate_agents": [{**a, "command": a["command"] + " --model {model}",
                                                   "model": "openrouter/~anthropic/claude-opus-latest"}]})
    assert "model openrouter/~anthropic/claude-opus-latest" in remote.list_agents()
    out = asyncio.run(remote.hand_off_task("Fake Agent", "use the model", title="model"))
    rid = re.search(r'request_id "([0-9a-f]+)"', out).group(1)
    preview = remote_access.list_requests()["pending"][0]["preview"]
    assert preview["model"] == "openrouter/~anthropic/claude-opus-latest"
    assert "'openrouter/~anthropic/claude-opus-latest'" in preview["command"]  # the card shows it
    remote_access.decide(rid, True)
    tid = re.search(r'task_id "([0-9a-f]+)"', remote_access.check(rid)).group(1)
    t = wait_done(tid)
    text = note(t.note_id)["text"]
    assert "ARGS 3" in text and "REST<<--model openrouter/~anthropic/claude-opus-latest>>" in text
    assert "Model: openrouter/~anthropic/claude-opus-latest" in text
    assert delegate.list_tasks()[0]["model"] == "openrouter/~anthropic/claude-opus-latest"


def test_model_suggestions(monkeypatch):
    s = delegate.model_suggestions("claude -p {task}")
    assert s["flag"] == "--model" and "opus" in s["models"] and not s["listed"]
    assert delegate.model_suggestions("hermes -z {task}")["models"] == []
    assert delegate.model_suggestions("mytool {task}")["flag"] == ""
    # an agent that lists its models (like `opencode models`); odd lines are dropped
    monkeypatch.setitem(delegate.MODEL_LIST_ARGS, "python", ["-c", "print('b/two'); print('not a model'); print('a/one')"])
    monkeypatch.setattr(delegate, "_model_cache", {})
    s = delegate.model_suggestions(f'& "{sys.executable}" {{task}}')
    assert s["models"] == ["a/one", "b/two"] and s["listed"]


def test_installed_agents_are_found(tmp_path, monkeypatch):
    """ConvoHub finds the known agents itself; one installed where PATH doesn't reach (yet) runs by full path."""
    bin_dir = tmp_path / "agent bin"
    bin_dir.mkdir()
    exe = bin_dir / ("opencode.exe" if sys.platform == "win32" else "opencode")
    exe.write_text("", encoding="utf-8")
    exe.chmod(0o755)
    monkeypatch.setenv("PATH", str(tmp_path / "empty"))
    monkeypatch.setattr(delegate, "_fresh_path", lambda: [])
    monkeypatch.setattr(delegate, "_extra_dirs", lambda: [bin_dir])
    found = {d["key"]: d for d in delegate.detect()}
    assert set(found) == set(delegate.PRESETS)
    assert not found["claude"]["found"] and not found["copilot"]["found"]
    oc = found["opencode"]
    assert oc["found"] and oc["name"] == "opencode" and oc["program"] == "opencode"
    assert str(exe).lower() in oc["command"].lower() and oc["command"].endswith("run {task}")
    assert delegate.program(oc["command"]) == "opencode"
    agent = delegate.validate([{"name": "oc", "command": oc["command"], "model": "a/b"}])[0]  # saves as it is
    assert delegate.agent_line(agent).endswith("-m 'a/b'")
    # on PATH: the plain preset command
    monkeypatch.setenv("PATH", str(bin_dir))
    assert {d["key"]: d for d in delegate.detect()}["opencode"]["command"] == "opencode run {task}"


def test_models_api(setup):
    from convohub.main import app
    with TestClient(app) as client:
        r = client.post("/api/agents/models", json={"command": "claude -p {task}"})
        assert r.status_code == 200 and "sonnet" in r.json()["models"]
        r = client.put("/api/agents", json={"agents": [{"name": "C", "command": "claude -p {task}", "model": "a b"}]})
        assert r.status_code == 400


# ---------- notifications ----------

@pytest.fixture
def notes_db(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "n.db")
    db.init_db()
    notify._seen.update(last_id=None, open={})
    return tmp_path


def test_new_notes_from_assistants_are_announced(notes_db):
    with db.session() as conn:
        worknotes.add(conn, "Claude Code", "old note", "before ConvoHub started")
        assert notify.check_notes(conn) == []  # first call: a snapshot, nothing announced
        worknotes.add(conn, "user", "mine", "the user's own note")
        worknotes.add(conn, "Gemini", "from gemini", "approved by the user already")
        worknotes.add(conn, "Hermes", "Done: Open Notepad", "report")
        assert notify.check_notes(conn) == ["Hermes: Done: Open Notepad"]
        assert notify.check_notes(conn) == []


def test_notes_marked_done_by_an_assistant_are_announced(notes_db):
    with db.session() as conn:
        n = worknotes.add(conn, "Gemini", "Build the page", "please")
        m = worknotes.add(conn, "Gemini", "Fix the bug", "please")
        notify.check_notes(conn)
        worknotes.set_status(conn, n["id"], "done", "built", by="Claude Code")
        worknotes.set_status(conn, m["id"], "done", by="user")
        assert notify.check_notes(conn) == ["Claude Code finished: Build the page"]
        worknotes.delete(conn, m["id"])
        assert notify.check_notes(conn) == []


def test_approval_notice_only_while_hidden(monkeypatch):
    from convohub import window
    sent = []
    monkeypatch.setattr(notify, "send", sent.append)
    monkeypatch.setattr(window, "active", lambda: True)
    monkeypatch.setattr(window, "hidden", lambda: False)
    notify.approval_needed("write C:/x.txt")
    monkeypatch.setattr(window, "hidden", lambda: True)
    notify.approval_needed("write C:/x.txt")
    assert sent == ["Gemini is waiting for your OK: write C:/x.txt"]


def test_no_tray_no_notification():
    from convohub import window
    assert window.notify("hello") is False
