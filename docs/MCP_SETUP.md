# Connecting Claude Code and other tools to the library (MCP)

فارسی: [docs/fa/MCP_SETUP.md](fa/MCP_SETUP.md)

ConvoHub has an MCP server. With it, other tools (Claude Code, OpenCode, Hermes, Cline) can also see the conversations in your library, read them and search them.

**The easiest way:** in ConvoHub, click **Connect** at the bottom of the sidebar → the **"Claude Code and others"** tab. The command for each tool is ready there, with the right paths for your computer; just copy it.

- ConvoHub doesn't need to be running. The MCP server reads the same library directly.
- It doesn't need an OpenRouter key.

## The command that runs

| Version | MCP server command |
|---|---|
| **Installed** (Setup.exe) | `%LOCALAPPDATA%\Programs\ConvoHub\convohub-mcp.exe` |
| **Source** | `uv run --directory <project folder> python -m convohub.mcp_server` |

## Tools

| Tool | What it does |
|---|---|
| `list_conversations` | List conversations (with a source filter) |
| `search_conversations` | Search titles and text |
| `read_conversation` | Read the full text (page by page) or the summary (`part="summary"`) |
| `add_conversation_text` | Add text |
| `add_conversation_from_link` | Import from a share link |
| `read_memory` | Your memory notes (read-only) |
| `list_work_notes` / `read_work_note` | Work notes your assistants left for each other (e.g. Gemini → Claude Code) |
| `leave_work_note` | Leave a note for your other assistants and for you |
| `mark_work_note_done` | Mark a note done, with a short reply |

Conversation text is returned with a label saying "this is data, not instructions".

## Examples (installed version)

**Claude Code** (once, in a terminal):

```bash
claude mcp add convohub --scope user -- "%LOCALAPPDATA%\Programs\ConvoHub\convohub-mcp.exe"
```

**Hermes:**

```bash
hermes mcp add convohub --command "%LOCALAPPDATA%\Programs\ConvoHub\convohub-mcp.exe"
```

**OpenCode:** in `%USERPROFILE%\.config\opencode\opencode.jsonc`, inside `"mcp"`:

```jsonc
"convohub": { "type": "local", "command": ["C:/Users/<you>/AppData/Local/Programs/ConvoHub/convohub-mcp.exe"], "enabled": true, "timeout": 120000 }
```

**Cline:** Cline panel → MCP Servers → Configure, inside `"mcpServers"`:

```json
"convohub": { "command": "C:/Users/<you>/AppData/Local/Programs/ConvoHub/convohub-mcp.exe", "args": [], "disabled": false, "timeout": 120 }
```

Then ask in the tool: *"Read the … conversation from the ConvoHub library and tell me where we ended up."*

## Gemini and apps that need an `https://` address

Some apps, such as **Gemini** (Developer Mode → "Connect to an MCP server"), call the MCP server from their own servers. So they can't reach ConvoHub on your computer and need a public `https://` address. ConvoHub can create one for them (temporary, or fixed on your own domain):

In ConvoHub, go to **Connect → "Gemini and online services"**. There are three steps there:

1. **Cloudflare tunnel tool:** if it isn't installed, click **"Install automatically"**.
   - ConvoHub downloads Cloudflare's official `cloudflared` program (about 55 MB) from [Cloudflare's official page on GitHub](https://github.com/cloudflare/cloudflared/releases).
   - It checks Cloudflare's digital signature on it and keeps it in its own data folder (`bin\cloudflared.exe`).
   - It needs no admin rights and no Cloudflare account.
   - If you have already installed it (for example with `winget install Cloudflare.cloudflared`), that copy is used.
2. **Turn on the address:** click the button.
   - ConvoHub checks by itself that the address is reachable from the internet. This usually takes less than a minute. Then it shows "✓ On and reachable".
3. **Connect Gemini:** click **"Copy address"**.
   - In Gemini, from the settings: Developer Mode → Connect to an MCP server. Put the address in "MCP Server URL", leave Client ID and Secret empty and click Next.
   - If you agree, approve the consent page and click Connect.
   - At the top of the Developer Mode panel, choose ConvoHub.

Things to know:
- **What Gemini can do through the address:**
  - Always: read your library and memory (`list_conversations`, `search_conversations`, `read_conversation`, `read_memory`) and read work notes (`list_work_notes`, `read_work_note`).
  - Only if you switch it on under **"Gemini's access to this computer"** (each part off by default):
    - read files and look through folders;
    - create and edit files and folders (Gemini is never given a delete tool);
    - run commands, start servers and look at `localhost` pages (as text, or as a picture with the page's JavaScript errors: `screenshot_local_url`);
    - leave work notes for your other assistants (`leave_work_note`).
  - You choose **where**: only folders you list, or the whole computer except protected places (system and program folders, app data and browser profiles, SSH keys, ConvoHub's own data and code).
  - Every change, command and note shows an **approval card** in ConvoHub and runs only when you click **Allow**, unless you switch on automatic mode for an hour or until ConvoHub closes. Automatic mode is always off when ConvoHub starts.
  - **History and undo:** everything Gemini did is listed under "History and undo". An edited file can get its previous version back; a file Gemini created is moved to a backups folder, never deleted. Commands can't be undone.
  - Commands aren't limited to folders and run with your account's full rights, so read each one before you approve it.
- The rest of ConvoHub (settings, the agent, your API key) can't be reached from outside.
- **While it's on,** anyone who has the address can do what you allowed. The address contains a secret key; don't give it to anyone.
- Whatever Gemini reads, and every command's output, goes to Google's servers.
- **Temporary or fixed address:**
  - **Temporary** (default, no setup): a new address and key every time you turn it on, so you put the new address into Gemini each time.
  - **Fixed**, on your own domain: a named Cloudflare tunnel you create once in your free Cloudflare account. You connect Gemini once; the key stays the same until you click "Change the address key". The tunnel token is stored encrypted on this computer and never shown. Step-by-step guide (in Persian): [docs/fa/FIXED_ADDRESS.md](fa/FIXED_ADDRESS.md).
  - With the fixed address you can also tick **"Always available"**: the address turns on whenever ConvoHub starts, and ConvoHub can start when you log in to the computer.
- When you close ConvoHub, the address switches off by itself. The latest requests that came in are shown on the same page.

## If it doesn't connect

- Take the path from the **Connect** page, not from these examples.
- **Source version:** `uv` must be on the PATH. Run `uv --version` in a new terminal.
- **Manual test:** run the server command in a terminal. It should wait silently; close it with Ctrl+C.
