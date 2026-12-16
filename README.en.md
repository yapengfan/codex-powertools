<div align="center">

# Codex Powertools

**Local usage dashboard and visual effects for the Codex desktop app**

[![Latest release](https://img.shields.io/github/v/release/gaoyang/codex-powertools)](https://github.com/gaoyang/codex-powertools/releases/latest) [![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-43853D)](package.json) [![MIT License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[简体中文](README.md) | **English**

</div>

---

## Overview

**Codex Powertools** uses only the Node.js standard library (zero third-party dependencies) and mounts lightly into the Codex desktop app over local loopback CDP (`127.0.0.1`) without uploading any data:

- **Usage Dashboard**: Track local token usage, input cache hit rate, activity heatmap, model and project breakdowns, 31-day request history, and 5-hour / weekly quota snapshots (with an optional toggle to automatically start the next 5-hour window after reset).
- **Composer & Sidebar Beam**: Animated border glow on the composer and active sidebar threads while Codex is working, with built-in palettes, custom color stops, and independent speed controls.
- **Pixel Tide**: An optional composer effect with cursor-following pixels that flow into the send button. Preview composer effects interactively in Appearance Settings.
- **Terminal Buddy**: A pixel companion walks along the top edge of the idle composer, takes a little roadster for a spin, then hops out to wave and nap.
- **Power Slider Particle Effects**: Gradient halo and particle animations on the model picker slider that respond to reasoning effort tiers and fast mode.
- **Software updates**: Powertools checks for updates when Codex starts and shows a notification in the upper-right corner when a release is available. Hover over **New** next to Powertools in the sidebar to see the version, then click to update. You’ll be asked to confirm if Codex needs to restart.
- **Bilingual UI**: Supports English and Simplified Chinese, following the Codex interface language by default.

Built with tribute to and inspired by [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools).

## Preview

### Home Studio (opt-in)

Enable **Powertools → Settings → Home Studio** on this branch. Filter local usage by project and date, inspect the last 26 weeks of activity and quota snapshots, or jump to the full dashboard. Run `npm run home:preview` to generate a standalone mock page at `dist/home-studio.html`.

[Installation and rollback (Chinese)](docs/HOME_STUDIO.md) · [Dark overview mock](docs/assets/home-studio-dark.png)

![Light mode mock with synthetic data. Windows desktop integration still needs verification.](docs/assets/home-studio-light.png)

### Overview Dashboard

![Overview Dashboard](docs/assets/overview.png)

### Composer Effects

| Beam | Pixel Tide |
| :---: | :---: |
| <img src="docs/assets/textbox.gif" alt="Composer beam" width="400" /> | <img src="docs/assets/pixel-tide.gif" alt="Pixel Tide follows the cursor and flows into the send button" width="400" /> |

### Model Picker Power Slider

<p align="center">
  <img src="docs/assets/slider.gif" alt="Model Picker Power Slider" width="560" />
</p>

### Appearance & Language Settings

![Settings Panel](docs/assets/settings.png)

### Sidebar Entry

Click **Powertools** below **More** in the new sidebar. Click again or press `Esc` to return to your workspace. The older narrow sidebar still uses the dashboard icon on the left.

<p align="center">
  <img src="docs/assets/entry.png" alt="Sidebar Entry" width="280" />
</p>

## Quick Start

- **Requirements**: Node.js 22 or newer (22.15+ or 24+ recommended for reading `.jsonl.zst` compressed history).
- **Platform Support**: Seamless background daemon (`npm run setup`) supports **macOS** (`LaunchAgent`) and **Windows** (user-level `HKCU\...\Run` autostart + hidden supervisor, no admin rights needed, supporting MSIX and standard `.exe` installs); standalone preview (`npm run desktop:preview`) currently targets macOS.

### Option 1: Let Your AI Agent Install It (Recommended)

Copy the prompt below to your AI agent (such as Codex, Claude Code, or Antigravity) to handle cloning, environment checks, background daemon registration, and status verification automatically:

```text
Please install Codex Powertools for me:
https://github.com/gaoyang/codex-powertools

Follow these steps:
1. Read README.en.md and docs/INSTALL_AGENT.md first.
2. Clone the repo to a permanent directory
   (default ~/.codex-powertools; do not use a temp directory)
   and check out the latest stable release tag (vX.Y.Z; do not install directly from main).
3. Verify Node.js >= 22, then run `npm run setup`.
4. Do not modify or clear my existing Codex sessions or config,
   and do not force-quit a running Codex / ChatGPT desktop app.
5. Run `npm run status` to verify and report back;
   if the app is already running and needs a restart, let me know.
```

See [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md) for detailed agent installation steps.

### Option 2: Manual Terminal Setup (macOS / Windows Background Daemon)

Clone the repository at the latest stable release tag (currently `v0.5.1`; check [Releases](https://github.com/gaoyang/codex-powertools/releases/latest)) to a permanent location and run setup once to register the background daemon (`LaunchAgent` on macOS, or user-level `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` autostart + hidden supervisor on Windows; no admin rights and no `npm install` needed):

```sh
git clone --branch v0.5.1 https://github.com/gaoyang/codex-powertools.git ~/.codex-powertools
cd ~/.codex-powertools
npm run setup
```

Runtime files are installed to:
- **macOS**: `~/Library/Application Support/Codex Powertools/`
- **Windows**: `%LOCALAPPDATA%\Codex Powertools\`

Keep the cloned directory for status checks, uninstalling, and development.

Once installed, **you do not need to launch a second app, keep a terminal open, or pass debug flags manually**: open Codex normally from Spotlight/Dock (macOS) or the Start Menu/Taskbar (Windows), and the background daemon automatically attaches Powertools over a random local loopback CDP port. If Codex is already open during setup, quit and reopen it once, or run `npm run setup -- --relaunch` to restart immediately.

Common options (passed after `--`):

- `--app <path-or-package>`: Defaults to `/Applications/ChatGPT.app` on macOS; on Windows auto-detects MSIX packages (`OpenAI.Codex` / `OpenAI.ChatGPT`) or standard `.exe` installs, or accepts an `.exe` path or `msix:<PackageFamilyName>`
- `--port <port>`: Pin the CDP port (default `0`, assigns a random free port)
- `--home <dir>`: Specify the Codex log directory (defaults to `CODEX_HOME` or `~/.codex`)
- `--relaunch`: Gracefully restart a running non-CDP instance immediately

Check status or uninstall (note `npm run uninstall`, not `npm uninstall`):

```sh
cd ~/.codex-powertools
npm run status                 # Inspect daemon, app process, and CDP port status
npm run uninstall              # Stop/remove background daemon and unmount entry
```

### Offline Preview Window (macOS)

To try the UI without affecting your daily profile, run an isolated test window from the repo directory:

```sh
npm run desktop:preview -- --offline
```

Offline preview runs a local mock server that returns fixed test replies. You can click Skip on onboarding and confirm opening ChatGPT. Inside Codex, click the dashboard icon in the left sidebar and open Settings to customize the composer beam, sidebar thread beam, and power slider effects. To use OpenAI models, run `npm run desktop:preview` and sign in.

## Data Methodology

- Scans `sessions`, `archived_sessions`, and `session_index.jsonl` inside the Codex data directory in read-only mode. Compressed `.jsonl.zst` history requires Node.js with Zstd support (22.15+ or 24+). Use `--home DIR` to override the data directory. Parsed files are cached and re-read only when modified.
- Modern per-turn records are deduplicated by session and response ID. Legacy logs use positive cumulative deltas; legacy branch snapshots that inherit parent totals are skipped with a notice, so actual usage for some older branches may be higher.
- Input cache hit rate equals cached input tokens divided by total input tokens. Search and date filters reflect local logs only and cannot cover other devices or deleted sessions.
- Quota displays the latest sampled window per rate-limit ID from local logs (which may already have passed its reset time), or an empty state when no samples exist.

## Development & Preview

### Hot Reload

`npm run desktop` and `npm run desktop:preview` enable hot reload by default. Saving workspace JavaScript, HTML, or CSS files re-mounts Powertools in place while preserving the active tab and beam preview. Offline mock reply edits also apply on the next request. Changes to the preview launcher, startup flags, or model config require restarting the preview command.

### Standalone Preview (macOS)

```sh
npm run desktop:preview -- --port 9222           # Online, sign in to use OpenAI models
npm run desktop:preview -- --offline --port 9222 # Offline, uses local mock replies
```

This launches `/Applications/ChatGPT.app` with isolated temporary Electron and Codex directories and mounts Powertools automatically. Passing `--port 9222` pins CDP to `127.0.0.1:9222`; omitting `--port` chooses a random port and prints the address. Use distinct ports when running online and offline windows side by side.

You can also connect to a running local model server that supports the OpenAI Responses API (`/v1/responses`) without credentials:

```sh
npm run desktop:preview -- --local-url http://127.0.0.1:11434/v1 --local-model MODEL
```

Total local usage aggregates daily Codex logs together with still-present temporary preview logs (`--home DIR` overrides the daily log directory), while current preview usage reads only the active preview session. Press Ctrl+C to close the preview and stats process.

## Reference Implementation

- Beam — [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools/tree/7614efa)
- Pixel Tide — [Jakub Antalík’s post on X](https://x.com/Jakubantalik/status/2123457524070273426)

## Verification

```sh
npm test
```

Tests run against fixture data in temporary directories covering per-turn and cumulative usage, branch/archive deduplication, malformed log lines, local date boundaries, search scope, cache hot-reloading, lightweight CDP liveness probing, multi-port fallback, stable Node path resolution, and daemon / LaunchAgent configuration generation.

## License

This project is open-sourced under the [MIT License](LICENSE).
