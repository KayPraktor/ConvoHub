<div align="center">

<img src="convohub/static/icon.png" width="84" alt="ConvoHub logo">

# ConvoHub

**All your AI conversations in one local library — and continue any of them with any model.**

[![Latest release](https://img.shields.io/github/v/release/KayPraktor/ConvoHub?style=for-the-badge&color=0f766e&label=release)](https://github.com/KayPraktor/ConvoHub/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/KayPraktor/ConvoHub/total?style=for-the-badge&color=14b8a6)](https://github.com/KayPraktor/ConvoHub/releases)
[![License: MIT](https://img.shields.io/github/license/KayPraktor/ConvoHub?style=for-the-badge&color=f59e0b)](LICENSE)
[![Windows 11](https://img.shields.io/badge/Windows-11-0078D4?style=for-the-badge&logo=data:image/svg%2Bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHBhdGggZmlsbD0id2hpdGUiIGQ9Ik0wIDBoMTF2MTFIMHpNMTMgMGgxMXYxMUgxM3pNMCAxM2gxMXYxMUgwek0xMyAxM2gxMXYxMUgxM3oiLz48L3N2Zz4=)](#limitations)
[![macOS (Apple Silicon)](https://img.shields.io/badge/macOS-Apple%20Silicon-000000?style=for-the-badge&logo=apple&logoColor=white)](#option-2--macos-app-apple-silicon)

[![Build](https://github.com/KayPraktor/ConvoHub/actions/workflows/build.yml/badge.svg)](https://github.com/KayPraktor/ConvoHub/actions/workflows/build.yml)
[![Python 3.14](https://img.shields.io/badge/Python-3.14-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![SQLite](https://img.shields.io/badge/SQLite-FTS5-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://www.sqlite.org)
[![MCP server](https://img.shields.io/badge/MCP-server-8A2BE2?style=flat-square)](https://modelcontextprotocol.io)
[![OpenRouter](https://img.shields.io/badge/models-OpenRouter-6566F1?style=flat-square)](https://openrouter.ai)
[![Local-first](https://img.shields.io/badge/local--first-no%20cloud%2C%20no%20telemetry-2ea44f?style=flat-square)](#security-and-privacy)

[**Download**](https://github.com/KayPraktor/ConvoHub/releases/latest) · [Features](#features) · [Install](#install) · [Browser extension](#browser-extension) · [MCP](#connect-claude-code-and-other-tools-mcp) · [Privacy](#security-and-privacy)

</div>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/home-dark.png">
  <img src="docs/images/home-light.png" alt="ConvoHub: the library sidebar with conversations from Gemini, ChatGPT, Claude and Grok, and the welcome screen">
</picture>

<br>

## Why

You think things through with Gemini, write with ChatGPT and code with Claude Code — and you end up carrying context between them by hand. ConvoHub removes you as the messenger:

- 📥 **Bring conversations in** from **Gemini, ChatGPT, Claude and Grok** into one library on your own computer.
- 💬 **Chat with any model** (through [OpenRouter](https://openrouter.ai)) and hand it earlier conversations as references: *"given these two chats, what's the next step?"*
- 🔌 **Share the library** with **Claude Code, OpenCode, Hermes and Cline** over MCP.

🌐 **English and Persian (فارسی).** The interface, the browser extension and the guides come in both languages. Switch with the language button in the top bar of the sidebar, next to the theme button. A new install picks the language from your browser, and the extension follows the app's language.

> [!NOTE]
> ConvoHub is a personal, local tool: no server, no account, no telemetry. The interface is in **English or Persian** (Persian is right-to-left). Runs on **Windows 11** (tested by us) and **macOS on Apple Silicon** (built and smoke-tested automatically on GitHub's Apple Silicon machines; not yet tested by a person).

## Features

| | |
|---|---|
| 📥 **Import** | Paste a chat page · official ChatGPT and Claude exports · `.txt` / `.md` files · public share links (Gemini, ChatGPT, Grok) · a **browser extension** that sends the open chat in one click and keeps it in sync |
| 📚 **Library** | Full-text search (Persian and English) · rename and delete · automatic summaries of long conversations to cut cost |
| 💬 **Chat** | Pick any OpenRouter model · tick the conversations to use as references · see the estimated tokens and cost before sending |
| 📤 **Handoff** | Take a chat you continued here back to the original Gemini/ChatGPT/Claude/Grok chat (only the new part), or on to another chatbot (with its background). Full text or a model-written brief · copy, `.md` file, or the extension puts it into the message box and you press Send |
| 🧠 **Memory** | Short notes about you and your work (role, projects, how you like answers) that every model sees, so you don't repeat yourself. Add them yourself, pull candidates from an imported conversation, or approve what a model suggests mid-chat; nothing is saved without you. On/off globally and per chat |
| 📌 **Work notes** | A board your assistants share with you: the advisor in Gemini leaves “we decided X, build Y” (you approve it), Claude Code reads it over MCP, does it and marks it done with a reply, and can leave questions back |
| 🧑‍⚖️ **Multi-model** | Ask several models at once (each one a chip next to the message box), read the answers in tabs or side by side, continue with the one you like, and let another model sum up where they agree and disagree |
| 🛠️ **Agent mode** | The model can browse and read files in folders you allow. Writing, running commands and deleting always ask you first |
| 🔌 **Integrations** | MCP server for Claude Code and others · Gemini can hand tasks to agents on your computer (Claude Code, Hermes, opencode…), with your approval, and a notification next to the clock when they're done · an optional `https://` address for cloud MCP clients such as Gemini (a temporary Cloudflare quick tunnel, or a fixed address on your own domain), through which Gemini can read your library and, if you allow it, work on your computer with your approval · your own MCP servers and skills inside agent mode |
| 💾 **Housekeeping** | Daily automatic backups · light, dark and auto themes |

## Install

### Option 1 — Windows installer (recommended)

No Python or other tools needed.

1. Download **`ConvoHub-Setup.exe`** (~60 MB) from the [latest release](https://github.com/KayPraktor/ConvoHub/releases/latest).
2. Run it. Windows will probably say **"Windows protected your PC"** — that's expected ([why?](#why-does-windows-warn-about-an-unknown-publisher)). Click **More info → Run anyway**.
3. Click through the wizard. It installs for your user only, needs no admin rights, and adds a desktop and Start-menu icon.
4. Open ConvoHub. It opens in its own window and asks for your [OpenRouter key](#openrouter-key) first.
   - Closing the window keeps ConvoHub running next to the Windows clock (MCP, the extension and Gemini still work). Right-click that icon to open it in the browser or quit.
   - Prefer the browser? Settings → *Open ConvoHub in* → *Browser* (it lives at `http://127.0.0.1:28765`).

- **Update:** install the new `ConvoHub-Setup.exe` over the old one. Your library and settings stay.
- **Uninstall:** Settings → Apps → ConvoHub → Uninstall. It asks whether to delete your data too (library, backups, key); the default is *No*.

#### Why does Windows warn about an unknown publisher?

Windows warns about any program that isn't signed with a paid code-signing certificate. ConvoHub is a free, open-source project, so it isn't signed. The warning does not mean the program is harmful:

- All of the code is in this repository.
- The installer is built from this same code with [`packaging/build.ps1`](packaging/build.ps1).
- If you'd rather not run it, use Option 3 and run from source.

Some antivirus tools also flag programs built with PyInstaller by mistake.

### Option 2 — macOS app (Apple Silicon)

For Macs with Apple Silicon (M1 or newer), macOS 12 or later. No Python or other tools needed.

1. Download **`ConvoHub-mac-arm64.dmg`** from the [latest release](https://github.com/KayPraktor/ConvoHub/releases/latest).
2. Open it and drag **ConvoHub** onto the **Applications** folder.
3. Open ConvoHub from Applications. The first time, macOS refuses because it's "not from an identified developer" ([why?](#why-does-macos-say-the-app-cant-be-verified)):
   - **macOS 15 (Sequoia) or newer:** click **Done**, then go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to the ConvoHub message, and confirm.
   - **macOS 12–14:** right-click (or Control-click) ConvoHub in Applications, choose **Open**, then **Open** again.

   You only need to do this once.
4. ConvoHub has no window and no Dock icon: it runs in the background and opens in your browser at `http://127.0.0.1:28765`. It asks for your [OpenRouter key](#openrouter-key) first. Open the app again any time to get back to it, and stop it with the power button in the sidebar.

- **Data:** your library, settings and backups live in `~/Library/Application Support/ConvoHub`. The OpenRouter key is kept in the macOS **Keychain**.
- **Browser extension:** its folder is inside that data folder; **Connect** has an **Open folder** button.
- **Online address for Gemini:** needs Cloudflare's tunnel tool on a Mac: `brew install cloudflared`.
- **Update:** stop ConvoHub, then drag the new version onto Applications and choose **Replace**. Your data stays.
- **Uninstall:** stop ConvoHub and move it from Applications to the Trash. To delete your data too, delete `~/Library/Application Support/ConvoHub`.

#### Why does macOS say the app can't be verified?

For the same reason as the [Windows warning](#why-does-windows-warn-about-an-unknown-publisher): Apple only "verifies" apps signed with a paid Apple developer certificate, and ConvoHub is a free, open-source project. The app is built from this repository's code by [GitHub Actions](https://github.com/KayPraktor/ConvoHub/actions/workflows/build.yml) with [`packaging/build_mac.sh`](packaging/build_mac.sh). If you'd rather not run it, use Option 3 and run from source.

### Option 3 — From source

The only prerequisite is **[uv](https://docs.astral.sh/uv/)**, which downloads the right Python by itself. Install it from PowerShell on Windows:

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

or from Terminal on macOS:

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Then, on Windows:

1. Get the code — **Code → Download ZIP**, or:

   ```bash
   git clone https://github.com/KayPraktor/ConvoHub.git
   ```

2. Double-click **`install.bat`** in the project folder. It installs the packages and puts two shortcuts on your desktop: **ConvoHub** and a **Stop** shortcut.
3. Double-click the **ConvoHub** shortcut. (`start.bat` works too, but keeps a terminal window open.)

On macOS, get the code the same way, then in Terminal, in the project folder:

```bash
bash install.sh   # once: installs the packages
bash start.sh     # starts ConvoHub and opens it in your browser
```

When run from source, data lives in the project's `data` folder. You can also put the key in a `.env` file instead of the UI (see [`.env.example`](.env.example)).

## OpenRouter key

ConvoHub talks to models through [OpenRouter](https://openrouter.ai): one account, hundreds of models (Gemini, Claude, GPT, DeepSeek, …).

1. Create an account on openrouter.ai and add a few dollars of credit. That lasts a long time — ConvoHub shows the estimated cost before every message.
2. Create a key under **Keys**. It starts with `sk-or-`.
3. ConvoHub asks for it on first start. You can change it later with the key button at the bottom of the sidebar.

## Browser extension

In ConvoHub, click **Connect** at the bottom of the sidebar. The page walks you through installing the extension in Chrome or Edge, with a button that opens the extension folder. In short:

1. Go to `chrome://extensions` (or `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and pick the `extension` folder.
4. Open a chat page, then click **Accept** in ConvoHub to pair the extension.

Full guide: [docs/EXTENSION.md](docs/EXTENSION.md) · فارسی: [docs/fa/EXTENSION.md](docs/fa/EXTENSION.md)

## Connect Claude Code and other tools (MCP)

In ConvoHub: **Connect** → **Claude Code and others**. The ready-to-copy command for each tool already has the right paths for your machine. For Claude Code it looks like this:

```bash
claude mcp add convohub --scope user -- "%LOCALAPPDATA%\Programs\ConvoHub\convohub-mcp.exe"
```

On a Mac, with ConvoHub in Applications:

```bash
claude mcp add convohub --scope user -- /Applications/ConvoHub.app/Contents/MacOS/convohub-mcp
```

Then ask Claude Code something like *"Read my advisor conversation from the ConvoHub library and tell me the next step."*

| Tool | What it does |
|---|---|
| `list_conversations` | List conversations, optionally by source |
| `search_conversations` | Search titles and text |
| `read_conversation` | Read the full text page by page, or just the summary |
| `add_conversation_text` | Add a conversation from text |
| `read_memory` | Your memory notes (read-only) |
| `list_work_notes` / `read_work_note` | Work notes your assistants left for each other |
| `leave_work_note` / `mark_work_note_done` | Leave a note, or mark one done with a short reply |
| `add_conversation_from_link` | Import from a share link |

Full guide: [docs/MCP_SETUP.md](docs/MCP_SETUP.md) · فارسی: [docs/fa/MCP_SETUP.md](docs/fa/MCP_SETUP.md)

## Security and privacy

- 🏠 **Everything stays local.**
  - The library, chats, settings and backups are stored only on your computer: in `%LOCALAPPDATA%\ConvoHub` for the installed Windows app, `~/Library/Application Support/ConvoHub` for the Mac app, or the `data` folder when run from source.
  - There is no central server, no account and no telemetry.
  - ConvoHub listens on `127.0.0.1` only, so other machines and websites can't reach it.
- 📤 **Conversations go only to the model you choose.** When you tick a conversation as a reference, its text (or summary) is sent with each message, through OpenRouter, to that model. So are your memory notes, while memory is on for that chat. OpenRouter's and the model provider's privacy policies apply, so think twice about very sensitive material.
- 🔑 **Your OpenRouter key** is stored only on this computer, encrypted with your Windows account (DPAPI), or in the Keychain on a Mac. It is never included in backups and never shown in full in the UI.
- 🛠️ **Agent mode:**
  - Reading is limited to folders you allowed. Files such as `.env` and keys are never read.
  - Writing, editing, deleting (to the Recycle Bin) and running commands happen only after you click **Allow**.
  - MCP tools ask every time too, unless you chose "always allow" for a specific tool.

> [!WARNING]
> A command you approve in agent mode (PowerShell on Windows, your shell — usually zsh — on a Mac) is **not** limited to the allowed folders. It runs with your user account's full permissions on the **whole system**. Read the command before you approve it.

- 🧾 **Imported text is data, not instructions.** If a conversation or file says "do X", the model is told not to act on it, and nothing changes on your system without your approval anyway.
- 🌐 **The online address (off by default).** If you switch on Connect → "Gemini and online services", an MCP server becomes reachable from the internet through a Cloudflare address with a secret key in it. While it's on, anyone with that address can read your library, memory and work notes, and whatever Gemini reads goes to Google. Optionally, under **Gemini's access to this computer** (each part off by default), Gemini can also work on your computer from its own chat: **read** files, **create and edit** files and folders (it is never given a delete tool), **run commands**, start servers and look at `localhost` pages (as text or as a picture, with the page's JavaScript errors), and **leave work notes** for your other assistants. You choose where: only folders you list, or the whole computer minus protected places (system and program folders, app data and browser profiles, SSH keys, ConvoHub's own data and code). Every change, command and note shows an approval card in ConvoHub and runs only when you click **Allow**, unless you switch on automatic mode for an hour or until ConvoHub closes (it is always off when ConvoHub starts). Everything Gemini did is listed under **History and undo**: an edited file can get its previous version back, and a file Gemini created is moved to a backups folder, never deleted. Commands aren't limited to folders and run with your account's full rights, so read them before you approve; everything Gemini reads, and every command's output, goes to Google. The address is **temporary** by default (a new address and key each time), or **fixed** on your own domain through a named Cloudflare tunnel you create once (its token is stored encrypted, like your OpenRouter key; the key in the address stays until you change it). It switches off when ConvoHub closes, unless you chose "always available" for the fixed address, which turns it on again with ConvoHub. If the Cloudflare tunnel tool (cloudflared) is missing, ConvoHub can install it with one click from Cloudflare's official GitHub release, after checking its digital signature.
- 🧩 **The extension** reads only the text of the chat page you have open. It never reads or stores cookies, passwords or tokens, and ConvoHub accepts only the extension you paired.
- 🔗 **Share links** are visible to anyone who has them. Once imported, delete the link on the original site if you don't need it.

## Limitations

- **OS:** Windows 11 (64-bit) is tested by us. macOS builds (Apple Silicon only, macOS 12 or later) are built and smoke-tested automatically on GitHub's Apple Silicon machines, but not yet tested by a person. Intel Macs aren't supported by the app (run from source instead).
- **Language:** the interface is in English or Persian. Conversations can be in any language.
- **Link import** needs Chrome or Microsoft Edge (Edge ships with Windows; on a Mac, install one of them). Claude share links usually block automated browsers; for Claude, paste the text or use the extension.
- **Chat sites change their pages** from time to time. When that happens, the extension or link import may break until it's updated.
- **Network:** some chat sites, and OpenRouter itself, may be unreachable from some networks without a VPN.

## For developers

```bash
uv sync                      # install packages (including test tools)
uv run python -m convohub    # run
uv run pytest                # tests
powershell -ExecutionPolicy Bypass -File packaging\build.ps1   # build ConvoHub-Setup.exe (needs Inno Setup 6)
bash packaging/build_mac.sh  # build ConvoHub-mac-arm64.dmg (on an Apple Silicon Mac)
```

GitHub Actions ([`.github/workflows/build.yml`](.github/workflows/build.yml)) runs the tests on Windows and macOS, builds the DMG and smoke-tests it on every push to `main` and every pull request; for a `v*` tag it attaches the DMG to that release.

- **Architecture and key decisions:** [docs/DESIGN.md](docs/DESIGN.md) (فارسی: [docs/fa/DESIGN.md](docs/fa/DESIGN.md))
- **Persian guides:** every guide in `docs/` has a Persian copy in [`docs/fa/`](docs/fa/).
- **Stack:** Python, FastAPI and SQLite, with a plain HTML/JS interface and no build step.

## License

[MIT](LICENSE). The bundled Vazirmatn font is under the [SIL Open Font License](convohub/static/fonts/OFL.txt).
