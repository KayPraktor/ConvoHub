"""Agent settings stored in the SQLite settings table."""

import json
from pathlib import Path

from ..i18n import t, tp

DEFAULTS = {
    "allowed_folders": [],   # absolute paths the agent may read (and, with approval, change)
    "skill_folders": [],     # folders that contain skills (<skill>/SKILL.md); read-only for the agent
    "mcp_servers": {},       # same shape as "mcpServers" in Claude Code / Cline configs
    "mcp_always_allow": [],  # "server/tool" names the user chose to "always allow" (no approval card)
    # The online address (remote.py) may let Gemini read project files: off by default, and only in these
    # folders (separate from allowed_folders: what goes to Google is chosen on its own). DECISIONS #81.
    "remote_files": False,     # read files
    "remote_folders": [],
    "remote_scope": "folders", # "folders" (remote_folders only) or "computer" (all drives minus protected places)
    "remote_changes": False,   # create / edit files and folders (never delete)
    "remote_commands": False,  # run commands, start servers, fetch localhost pages (DECISIONS #82)
    "remote_notes": False,     # leave work notes for the other assistants, each approved (DECISIONS #86)
    # The online address itself: "quick" (a new trycloudflare.com address each time) or "fixed" (a named
    # Cloudflare tunnel on the user's own domain; its token is in the keystore, not here). DECISIONS #84.
    "remote_mode": "quick",
    "remote_host": "",         # e.g. convohub.example.com
    "remote_autostart": False, # fixed mode: turn the address on whenever ConvoHub starts (DECISIONS #85)
    # Agents Gemini may hand a task to (delegate.py, DECISIONS #91): [{"name", "command" with {task}, "folder"}].
    "delegate_agents": [],
}


class SettingsError(ValueError):
    pass


def load(conn) -> dict:
    out = {k: (v.copy() if isinstance(v, (list, dict)) else v) for k, v in DEFAULTS.items()}
    for row in conn.execute("SELECT key, value FROM settings"):
        if row["key"] in DEFAULTS:
            out[row["key"]] = json.loads(row["value"])
    return out


def save(conn, new: dict) -> dict:
    clean = validate(new)
    for key, value in clean.items():
        conn.execute(
            "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, json.dumps(value, ensure_ascii=False)),
        )
    return load(conn)


def _folders(values, label: str) -> list[str]:
    if not isinstance(values, list):
        raise SettingsError(t("settings.not_list", label=label))
    out = []
    for raw in values:
        raw = str(raw).strip().strip('"')
        if not raw:
            continue
        p = Path(raw).expanduser()
        if not p.is_absolute():
            raise SettingsError(tp("settings.path_not_absolute", path=raw))
        if not p.is_dir():
            raise SettingsError(t("settings.folder_missing", path=raw))
        if len(p.resolve().parts) <= 1:
            raise SettingsError(tp("settings.whole_drive", path=raw))
        s = str(p.resolve())
        if s not in out:
            out.append(s)
    return out


def validate(new: dict) -> dict:
    clean = {}
    if "allowed_folders" in new:
        clean["allowed_folders"] = _folders(new["allowed_folders"], t("settings.label_allowed"))
    if "skill_folders" in new:
        clean["skill_folders"] = _folders(new["skill_folders"], t("settings.label_skills"))
    if "mcp_servers" in new:
        servers = new["mcp_servers"] or {}
        if isinstance(servers, dict) and "mcpServers" in servers:
            servers = servers["mcpServers"]  # accept a pasted whole config file
        if not isinstance(servers, dict):
            raise SettingsError(t("settings.mcp_not_object"))
        for name, cfg in servers.items():
            if not isinstance(cfg, dict) or not (cfg.get("command") or cfg.get("url")):
                raise SettingsError(t("settings.mcp_no_command", name=name))
            if "args" in cfg and not isinstance(cfg["args"], list):
                raise SettingsError(t("settings.mcp_bad_args", name=name))
        clean["mcp_servers"] = servers
    if "remote_folders" in new:
        clean["remote_folders"] = _folders(new["remote_folders"], t("settings.label_remote"))
    for key in ("remote_files", "remote_changes", "remote_commands", "remote_notes"):
        if key in new:
            clean[key] = bool(new[key])
    if "remote_scope" in new:
        if new["remote_scope"] not in ("folders", "computer"):
            raise SettingsError("remote_scope must be 'folders' or 'computer'")
        clean["remote_scope"] = new["remote_scope"]
    if "remote_mode" in new:
        if new["remote_mode"] not in ("quick", "fixed"):
            raise SettingsError("remote_mode must be 'quick' or 'fixed'")
        clean["remote_mode"] = new["remote_mode"]
    if "remote_autostart" in new:
        clean["remote_autostart"] = bool(new["remote_autostart"])
    if "remote_host" in new:
        clean["remote_host"] = str(new["remote_host"] or "")
    if "mcp_always_allow" in new:
        items = new["mcp_always_allow"] or []
        if not isinstance(items, list) or not all(isinstance(x, str) and "/" in x for x in items):
            raise SettingsError(t("settings.always_allow_broken"))
        clean["mcp_always_allow"] = list(dict.fromkeys(items))
    if "delegate_agents" in new:
        from .. import delegate
        try:
            clean["delegate_agents"] = delegate.validate(new["delegate_agents"] or [])
        except delegate.AgentError as exc:
            raise SettingsError(str(exc)) from exc
    return clean
