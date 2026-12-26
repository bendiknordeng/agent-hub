<div align="center">

<img src="assets/icon-512.png" width="96" height="96" alt="Agent Hub icon" />

# Agent Hub

**Mission control for your coding agents — in your terminal and in your pocket.**

*Run Claude Code, Codex, and Antigravity inside seamless `tmux` sessions on your Mac, and steer them from your phone over private Tailscale HTTPS.*

[![Node >= 22.5](https://img.shields.io/badge/node-%3E%3D22.5-30d158?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![macOS + tmux](https://img.shields.io/badge/macOS-tmux-0a84ff?style=flat-square&logo=tmux&logoColor=white)](https://github.com/tmux/tmux)
[![Tailscale Serve](https://img.shields.io/badge/network-Tailscale%20HTTPS-18181c?style=flat-square&logo=tailscale&logoColor=white)](https://tailscale.com)
[![License: MIT](https://img.shields.io/badge/license-MIT-a1a1aa?style=flat-square)](LICENSE)

</div>

---

## Why This Exists

You kick off a deep refactor in Claude Code or Codex, grab a coffee, and five minutes later you're wondering: *Did it finish? Is it waiting on a confirmation prompt? Did it burn through my 5-hour quota?*

Most workarounds either lock you into a cloud IDE, expose sketchy tunnels to the open internet, or force you to squint at an SSH terminal on a 6-inch screen.

**Agent Hub** takes a different approach:
- Your agents keep running **natively on your Mac** inside ordinary `tmux` sessions.
- **No cloud relay. No open ports.** Access is private to your Tailnet via `tailscale serve` HTTPS.
- On your phone, you get a **native-feeling dark PWA** with formatted markdown chat, live tool-call folds, subagent tracking, push notifications, file/image uploads, voice dictation, and a one-tap switch to the raw ANSI terminal whenever you want it.
- Back at your desk, type `a` and drop right back into the **exact same live session**.

---

## A Day in the Life

> **10:02** — At your desk, you launch `c opus high` in your repo. Zsh silently wraps it in a tracked `tmux` session and links its session ID in the background.
>
> **10:18** — You head out for lunch. Your Mac stays awake on AC power (`caffeinate -s`), screen locked.
>
> **10:24** — Your iPhone buzzes: **Claude · Refactor checkout pipeline** just finished.
>
> **10:25** — You tap the notification. Agent Hub opens straight into the thread. You read the summary, hold the mic button to dictate *"Ship it and open a draft PR"*, and flick up to send.
>
> **11:10** — Back at your keyboard, you type `a`, hit Enter, and you're looking at the live terminal pane right where you left off.

---

## Architecture

```
  ┌──────────────────────────────────┐
  │  iPhone / iPad / Laptop (PWA)    │
  │  • Formatted chat + Markdown     │
  │  • Raw ANSI tmux stream (SSE)    │
  │  • Web Push completion alerts    │
  │  • Hold-to-dictate + file drops  │
  │  • Live multi-provider quotas    │
  └────────────────┬─────────────────┘
                   │  Tailscale HTTPS (private Tailnet only)
                   │  Zero-trust Tailscale identity + 256-bit token
                   ▼
  ┌──────────────────────────────────┐
  │  tailscale serve → 127.0.0.1:4848│
  └────────────────┬─────────────────┘
                   ▼
  ┌─────────────────────────────────────────────────────────────────┐
  │  Your Mac — Agent Hub Control Plane                             │
  │                                                                 │
  │  src/server.mjs ──┬── src/discovery.mjs  (Claude / Codex / agy) │
  │                   ├── src/tmux.mjs       (panes, keys, queues)  │
  │                   ├── src/usage.mjs      (live quota telemetry) │
  │                   ├── src/push.mjs       (VAPID Web Push)       │
  │                   └── src/transcribe.mjs (local whisper.cpp)    │
  │                                                                 │
  │  Terminal Cockpit:  a · c/x/z · cr/xr/zr · hub · model-usage    │
  └─────────────────────────────────────────────────────────────────┘
```

---

## What's Inside

| Capability | Details |
| :--- | :--- |
| **Unified Multi-Agent Discovery** | Automatically discovers active and historical threads from **Claude Code** (`~/.claude`), **OpenAI Codex** (`~/.codex`), and **Antigravity** (`~/.gemini/antigravity-cli`), including nested subagents and background tasks. |
| **Chat View + Raw Terminal** | Read clean markdown bubbles with collapsible tool-call steps — or tap the terminal icon to stream the live ANSI `tmux` pane with quick-key chips (`Enter`, `Esc`, `Ctrl+C`, `↑/↓`, `Tab`, `y/n`). |
| **Search in Every Thread** | Search titles and messages across all saved Claude, Codex, and Antigravity threads. The text index stays on your Mac in `~/.local/share/agent-hub/search.sqlite`. |
| **Zero-Duplicate Guard** | Tracks live PIDs across tmux panes and external terminals so you never accidentally open two conflicting processes on the same session ID. |
| **Private Tailscale HTTPS + QR** | `hub start` binds strictly to `127.0.0.1:4848`, activates `tailscale serve --bg`, starts a power-aware wake lock (`caffeinate -s`), and prints a scannable QR code. |
| **iOS Home Screen PWA + Push** | Install to your iPhone Home Screen and enable VAPID Web Push notifications to get pinged when an agent finishes a turn or stops to ask you something. A thread open on the Mac still notifies the phone when nobody is using the Mac. |
| **The App Next to the Agent** | Tap the phone icon in a thread to open the web app it works on, full screen inside Agent Hub. A floating button you can move opens the message field over the app, with dictation, and closes the app. Your message brings the page you are on and a picture of it. Dev servers start by themselves and stop after 30 minutes without use. |
| **Interactive Terminal Cockpit (`a`)** | Fuzzy-search every thread across all three agents with `fzf`, live pane/chat previews, one-key session closing (`Ctrl-X`), and shorthand launchers (`c opus high`, `x`, `z`). |
| **Live Quota Radar** | Check 5-hour and weekly usage limits across Claude, Codex (including banked resets), and Antigravity — both in the mobile UI and via `model-usage` / `a u`. |
| **Model & Reasoning Switcher** | Switch models or reasoning effort (`low` / `medium` / `high` / `xhigh` / `max`) directly from the mobile header without touching your desk. |
| **Hold-to-Dictate Voice Input** | Tap or hold the mic (flick up to send immediately, flick left to cancel). Transcribes privately on-device with local `whisper-cli` + `ffmpeg`, with browser speech fallback. |
| **Follow-Up Queueing** | Send follow-up prompts while an agent is mid-turn — Agent Hub tracks queued messages across CLI, pane, and mobile. |

---

## Quick Start

### Prerequisites

- **macOS** (Apple Silicon or Intel)
- **Node.js >= 22.5** (uses built-in `node:sqlite`)
- **tmux** (`brew install tmux`)
- **Tailscale** ([tailscale.com](https://tailscale.com)) signed in on both your Mac and your phone, with HTTPS Certificates enabled in your Tailnet admin console
- At least one supported agent CLI: `claude`, `codex`, or `agy`
- *(Optional)* `fzf` (`brew install fzf`) for the interactive `a` menu
- *(Optional)* `ffmpeg` + `whisper-cpp` (`brew install ffmpeg whisper-cpp`) for local voice dictation

### 1. Clone & Install

```bash
git clone https://github.com/bendiknordeng/agent-hub.git
cd agent-hub
./install.sh
```

`install.sh` installs the two lightweight npm dependencies (`qrcode-terminal`, `web-push`), links `hub`, `a`, and `model-usage` into `~/.local/bin`, and installs a minimal `tmux.conf` (if you don't already have one).

### 2. Enable Shell Integration

Add this line to your `~/.zshrc`:

```zsh
source "/path/to/agent-hub/shell/agent-hub.zsh"
```

Reload your shell (`exec zsh`). From now on, running `claude`, `codex`, or `agy` interactively automatically runs inside a tracked `tmux` session, and the `a` / `c` / `x` / `z` shortcuts are ready to go.

### 3. Launch & Connect Your Phone

```bash
hub start
```

Scan the QR code with your phone (while connected to your Tailnet). On iOS Safari, tap **Share → Add to Home Screen** for the full-screen PWA experience and push notifications.

---

## Command Reference

### `hub` — Server & Tailscale Control

```bash
hub start                                   # Start server, enable Tailscale Serve HTTPS, print QR
hub stop                                    # Stop server, disable Tailscale Serve & wake lock
hub restart                                 # Restart server cleanly
hub status [--qr]                           # Show server, wake lock, Tailscale URL & active tmux sessions
hub new <name> [claude|opus|codex|agy|shell] [dir] [--attach]
hub attach <name>                           # Attach current terminal to a tmux session
hub list                                    # List active tmux sessions
```

### `a` — Terminal Cockpit

```bash
a                           # Interactive fzf picker (Enter = attach/resume, Ctrl-X = kill session)
a ls [c|x|z]                # Plain list of threads (active tmux sessions first)
a <#|id|tmux>               # Jump straight into a thread by list number, ID prefix, or tmux name
a last [c|x|z]              # Jump straight into the latest thread

c [model] [effort]          # New Claude session in tmux   (e.g. `c opus high`)
x [model] [effort]          # New Codex session in tmux    (e.g. `x gpt-5.4 high`)
z [model] [effort]          # New Antigravity session      (e.g. `z gemini-4-neon high`)

cr / xr / zr [id|#|--last]  # Resume a Claude / Codex / Antigravity thread inside tmux
faner                       # Open every running agent session in its own Ghostty tab

a next                      # Go to the next agent that is waiting for you (Option+N)
a restore [--all]           # Reopen agents lost when the Mac or Ghostty restarted

a tmux (t)                  # Active tmux sessions with titles and subagents
a kill [#|id|tmux|.]        # Kill a tmux session (omit arg for interactive picker)
a d                         # Detach from current tmux session (keeps running in background)
a hub [start|stop|status]   # Shortcut to `hub`
a awake [on|off|lid]        # Manage AC wake lock (`caffeinate -s`) or closed-lid lock (`pmset`)
a usage (u)                 # Live quota table across all providers
```

### `model-usage` — Quota Telemetry

```bash
model-usage                 # Colored progress bars + reset countdowns
model-usage --refresh       # Bypass 60s cache
model-usage --json          # Machine-readable JSON output
```

---

## Configuration

All runtime state and secrets are stored outside the repo in `~/.local/share/agent-hub` with `0700`/`0600` permissions. Everything is configurable via environment variables:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `AGENT_HUB_HOME` | `~/.local/share/agent-hub` | Directory for `.token`, `.vapid.json`, uploads, logs, and state files |
| `AGENT_HUB_PORT` | `4848` | Local loopback port proxied by Tailscale Serve |
| `AGENT_HUB_DEFAULT_CWD` | `$HOME` | Default working directory for new sessions started from mobile |
| `AGENT_HUB_VAPID_SUBJECT` | `mailto:agent-hub@localhost` | Contact URI for Web Push VAPID headers |
| `AGENT_HUB_TMUX` | auto-detected | Override path to `tmux` binary |
| `AGENT_HUB_TAILSCALE` | auto-detected | Override path to `tailscale` CLI |
| `AGENT_HUB_CLAUDE` / `_CODEX` / `_AGY` | auto-detected | Override paths to agent CLIs |
| `AGENT_HUB_WHISPER_MODEL` | auto-detected | Path to a local `ggml-*.bin` Whisper model |
| `AGENT_HUB_WHISPER_LANG` | `auto` | Whisper language code (e.g. `en`, `no`, `auto`) |
| `AGENT_HUB_WHISPER_PROMPT` | built-in dev vocab | Custom vocabulary prompt for Whisper accuracy |

### The App Next to the Agent

Agent Hub shows the dev server that already runs in the thread's worktree. If none runs, it starts the `dev` script in `package.json`. The app gets a private address (Tailscale ports 8445 to 8460) that only answers your own Tailscale login. A project that needs something else gets an entry in `~/.config/agent-hub/servers.json`:

```json
{
  "projects": [
    { "path": "~/code/shop", "command": "pnpm dev --light", "setup": "pnpm allow-sign-in \"$AGENT_HUB_PUBLIC_URL\"", "process": "vite" }
  ]
}
```

- `command` starts the server, in the worktree.
- `setup` runs once per address, for example to allow it as a sign-in callback.
- `process` is part of the command line of the process that serves the app. Use it when the project also starts tools with their own web pages.

Sign-in pages often refuse to be shown inside another page. Agent Hub then opens them on the whole screen and brings you back afterwards.

### Setting Up Local Voice Dictation (Optional)

```bash
brew install ffmpeg whisper-cpp
mkdir -p ~/.local/share/whisper
curl -L -o ~/.local/share/whisper/ggml-large-v3-turbo.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin
```

Agent Hub will automatically detect the model on the next recording.

---

## Security Model

Agent Hub is designed to be **private by default**:

1. **Loopback-only binding:** The HTTP server binds strictly to `127.0.0.1` — it is never directly reachable on your LAN or public IP.
2. **Tailscale Serve only (never Funnel):** Traffic stays encrypted end-to-end inside your private Tailnet.
3. **Dual authentication:**
   - Requests arriving via Tailscale Serve are verified against the `Tailscale-User-Login` identity header matching the logged-in user on the host Mac.
   - Localhost or cookie-based sessions require a 256-bit cryptographically random token (`~/.local/share/agent-hub/.token`, mode `0600`), exchanged for an `HttpOnly; SameSite=Strict` cookie via the QR code link.
4. **Local-only storage:** Transcripts, uploads, VAPID keys, and tokens never leave your machine.

---

## Repository Map

```text
agent-hub/
├── bin/
│   ├── hub.mjs             # Daemon, Tailscale Serve, caffeinate & QR CLI
│   ├── agents.mjs          # Terminal cockpit (`a`) with fzf picker
│   ├── agent-tmux.mjs      # tmux session launcher & background ID linker
│   ├── model-usage.mjs     # CLI quota viewer
│   └── tailscale           # macOS Tailscale.app CLI shim
├── src/
│   ├── paths.mjs           # Portable binary & runtime data path resolution
│   ├── server.mjs          # HTTP API, SSE raw stream, auth & static assets
│   ├── ui.mjs              # Single-file dark PWA (HTML + CSS + JS + SW)
│   ├── discovery.mjs       # Multi-agent transcript & live process discovery
│   ├── tmux.mjs            # tmux lifecycle, pane capture & queue extraction
│   ├── sessions.mjs        # Live session-holder & duplicate-guard index
│   ├── apps.mjs            # Finds & opens the web app a thread works on
│   ├── app-runner.mjs      # One process per app: private address, start, idle stop
│   ├── app-door.mjs        # The private address: encryption & owner check
│   ├── app-page.mjs        # Script in the app: which page is open, picture of it
│   ├── app-proxy.mjs       # Header changes that let the app run inside Agent Hub
│   ├── app-view.mjs        # The full-screen app & the button back
│   ├── push.mjs            # VAPID Web Push & turn-completion watcher
│   ├── thread-activity.mjs # Read/unread & notification state machine
│   ├── transcribe.mjs      # Local ffmpeg + whisper-cli audio transcription
│   └── usage.mjs           # Quota collector for Claude, Codex & Antigravity
├── shell/
│   └── agent-hub.zsh       # Zsh auto-tmux wrappers & shortcuts
├── assets/                 # PWA icons & provider logos
├── tmux.conf               # Minimal tmux config (`window-size latest`)
└── install.sh              # One-command installer
```

---

## License

[MIT](LICENSE) — built by [Bendik Nordeng](https://github.com/bendiknordeng).
