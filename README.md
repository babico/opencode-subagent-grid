# opencode-subagent-grid

[![License: WTFPL](https://img.shields.io/badge/license-WTFPL-brightgreen.svg)](LICENSE)
[![OpenCode Desktop](https://img.shields.io/badge/OpenCode%20Desktop-plugin-8b7cf6.svg)](https://opencode.ai/docs/)
[![Tests](https://img.shields.io/badge/tests-71%20passed-success.svg)](#development)

**English** · [Türkçe](README.tr.md)

A live, read-only **subagent grid** for OpenCode Desktop: watch the main session and all of its subagent sessions side by side as automatically tiled panes — with streaming model output, tool activity, and an optional verbose mode for thinking and tool input/output details.

Both views are strictly read-only: no prompt input, no session navigation, no approval dialogs. Panes follow the active OpenCode theme (built-in or plugin themes, light and dark) and apply OpenCode's own DOM structure and styles.

![Subagent Grid standalone window](assets/screenshot-grid.png)

> Screenshots are captured from the real OpenCode Desktop window using this repository's own session data; the side-panel screenshot is cropped to the right-side panel.

### Features

#### Two coordinated views

- **Side panel (A):** a `Subagent Grid` tab in the session side region. Open it from the command palette with `Subagent Grid: Toggle Panel` (default shortcut `mod+shift+g`) or from the panel `+` menu. Shows only the routed session's unarchived descendant subagents — main is already visible in the main conversation. Text output uses OpenCode's own markdown renderer (`ctx.ui.Markdown`).
- **Standalone window (B):** open it with `Subagent Grid: Open in Window`. A separate Electron `BrowserWindow` shows **main + all subagents** together. The window is pinned to the family root: opening it again from the root or any child focuses the existing window. Theme, language and settings changes propagate live to open windows.

![Subagent Grid side panel](assets/screenshot-panel.png)

#### Live panes and automatic tiling

- Each pane renders the **latest assistant turn** (everything after the last user message) in real time.
- Panes are balanced across rows with no empty cells: 5 panes become `[3, 2]`, 7 become `[3, 2, 2]`, 12 become `[4, 4, 4]`. `maxColumns` and `minPaneWidth` constrain the column count on narrow widths.
- Pane header: status indicator on the left + session title with the resolved model display name (`ModelInfo.name`, falling back to `provider/id`) underneath; on the right, a `MAIN`/`SUB` badge above the agent display name (`AgentInfo.name`, e.g. `General`).
- Session status: `running`, `error` (idle with `outcome === "failed"`), or `idle`; a failed tool call only marks that tool row, not the whole pane.
- Compact tool rows show the tool name, status and a short detail. Reasoning/thinking and tool input/output/error details are hidden unless verbose mode is enabled.

#### Verbose mode

Turn on **Settings → Subagent Grid → Verbose output** to see every stage like OpenCode's own timeline:

- thinking/reasoning blocks,
- tool input, output and error blocks (up to 8,000 characters per block),
- live streaming reasoning and tool input in the standalone window via event overlays between snapshots.

![Verbose output in the standalone grid](assets/screenshot-verbose.png)

#### Theme support

- The side panel inherits OpenCode's live CSS variables directly.
- The standalone window receives the active theme's resolved CSS (`#oc-theme` tokens + computed root variables + plugin theme styles scoped to the active `data-theme` id), its `themeId`, and sets `data-theme`, `data-color-scheme` and `lang` on its root. Built-in themes, plugin themes (e.g. Dracula Vivid markdown colors) and light/dark switches update live.
- Respects `prefers-reduced-motion`, keeps scrollable regions keyboard-focusable, and does not rely on color alone for pane status.

#### Settings

**Settings → Subagent Grid**:

| Setting | Default | Description |
|---|---|---|
| Show idle subagents | on | When off, only main, running and failed panes stay visible. |
| Maximum columns | 4 | Upper limit for the automatic grid columns (1–4). |
| Minimum pane width | 240 px | Fewer columns in narrower containers (UI offers 160/200/240/320/400 px). |
| Verbose output | off | Show thinking, tool inputs/outputs/errors and intermediate steps. |

Typography is OpenCode's own scale (14px body, 13px small); there is no scale/zoom setting. Settings are persisted in the plugin global store (`plugin.opencode-subagent-grid.settings`) and propagate live to both views.

### Installation

The plugin ships with a prebuilt `gui-experimental.cjs`; no build step is needed to use it.

#### 1. npm (recommended)

Install from the npm registry and register it in the global config with OpenCode's package-plugin CLI:

```sh
opencode plugin add @babico/opencode-subagent-grid
```

You can also install straight from GitHub using npm's Git package specifier:

```sh
opencode plugin add github:babico/opencode-subagent-grid
```

Or install the package manually with npm in the global OpenCode config directory:

```sh
cd ~/.config/opencode
npm install @babico/opencode-subagent-grid
```

Then add `"@babico/opencode-subagent-grid"` to the `plugins` array in `~/.config/opencode/opencode.json(c)`:

```jsonc
{
  "plugins": [
    "@babico/opencode-subagent-grid"
  ]
}
```

OpenCode manages package plugins from the global config; Desktop loads the `./gui-experimental` bundle from the same server automatically.

#### 2. Copy into the global plugins folder

```sh
git clone https://github.com/babico/opencode-subagent-grid.git \
  ~/.config/opencode/plugins/opencode-subagent-grid
```

OpenCode Desktop scans the global plugins folder and loads the plugin automatically.

#### 3. Alternative: load from any directory

```sh
git clone https://github.com/babico/opencode-subagent-grid.git \
  ~/Projects/opencode-subagent-grid
```

Add the path to the `plugins` array in `~/.config/opencode/opencode.json`:

```jsonc
{
  "plugins": [
    "/home/USER/Projects/opencode-subagent-grid"
  ]
}
```

Config changes are watched live by OpenCode; a restart is usually not required. The plugin exports `./gui-experimental` → `gui-experimental.cjs`.

#### Requirements

- OpenCode Desktop 2.x (tested with 2.5.1)
- Bun and a Node-compatible environment for development

### Usage

1. Open a session with one or more subagents running.
2. Run `Subagent Grid: Toggle Panel` from the command palette (or press `mod+shift+g`) for the side panel.
3. Run `Subagent Grid: Open in Window` for the standalone main + subagents grid.
4. Open **Settings → Subagent Grid** to adjust visibility, columns, pane width and verbose output.
5. Pane bodies auto-scroll to the newest output while you are at the bottom; a "jump to latest output" button appears after scrolling up.
6. In the standalone window, `Subagent Grid: Pencerede Aç` is the Turkish label for the same command.

#### Limits and behavior

- Each pane keeps only the latest turn and reads back at most 5 message pages (20 messages per page); older content is marked as hidden.
- Limits: 200 items per pane, 16,000 characters per text block, 8,000 characters per verbose tool block, 80 characters in compact tool detail rows.
- Family discovery walks the session tree recursively (page size 200), excludes archived sessions and their subtrees, and guards against repeated cursors.
- A deleted or missing root session switches the window banner to "Server unavailable" while retrying; reconnect performs a full resnapshot.

### How it works

- **Shared core:** `src/shared/` contains pure logic shared by both views — types, tiling, family BFS, view-model derivation, settings normalization, settings schema, latest runner, concurrency and event constants. Both views render the same Solid `view/` components.
- **OpenCode-native look:** `src/view/opencode/` contains CSS copied from OpenCode v2.5.1 (`tokens-colors`, `tokens-theme`, `theme`, `collapsible`, `basic-tool`, `markdown`, `message-part` + markdown SVGs; OpenCode is MIT licensed). Pane DOM uses OpenCode's own structure (`data-component="text-part"`, `data-component="markdown"`, `data-component="tool-part-wrapper"` → `collapsible` → `tool-trigger`). The panel uses the host's live styles; the standalone window injects the vendored copies.
- **Standalone renderer:** a Solid bundle (`dist/standalone/renderer.js`) with a lightweight dependency-free markdown fallback (`heading`, list, quote, divider, code fence, inline code/bold/italic/link, task list checkboxes; tables, nested lists and setext headings are out of scope). `preload.cjs` exposes only `onState` and `ready` over `contextBridge`.
- **Window B data flow:** the `main` process connects to the selected server endpoint with a fresh authenticated client, subscribes to events, and refreshes a throttled (180 ms) snapshot per pane with single-flight and stale-snapshot guards. Family reconciliations are debounced (150 ms) and serialized. While verbose is on, `session.reasoning.*` and `session.tool.input.*` events are overlaid onto the pane model between snapshots and reconciled when persisted data arrives. Reconnect after 1500 ms takes a full resnapshot.
- **Standalone assets:** because the Desktop plugin main bundle is evaluated with `new Function(...)` and has no `__dirname`, `index.html`, `preload.cjs` and `renderer.js` are embedded via `?raw` in the GUI bundle and extracted to `app.getPath("userData")/opencode-subagent-grid/standalone/` using temp-file + rename (symlink-safe), with directory checks and content integrity verification.
- **Security:** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, `webviewTag: false`, `allowRunningInsecureContent: false`; strict CSP (`default-src 'none'`); navigation and new windows denied; only `webContents`-matched IPC senders accepted; server credentials stay in `main`.
- **Ipc contract:** `src/contract.ts` defines `@babico/opencode-subagent-grid.window.v5` (`open` / `preferences`). The id must be bumped whenever the input schema changes because the host caches Ipc clients by id across plugin reloads.

### Project structure

```text
opencode-subagent-grid/
├── assets/                     # README screenshots
├── src/
│   ├── gui.tsx                 # Plugin.define: definition + setup + main
│   ├── definition.ts           # i18n, icon, global settings store
│   ├── contract.ts             # GridWindow Ipc contract (v5)
│   ├── i18n.ts                 # English / Turkish messages
│   ├── shared/                 # pure logic: types, tiling, family, viewmodel, settings, schema, events, concurrency, latest
│   ├── view/                   # shared Solid components + styles + vendored OpenCode CSS
│   ├── window/                 # A: panel, settings UI, setup registrations, theme collection
│   ├── main/                   # B: aggregator, window manager, serial queue, api, index
│   └── standalone/             # B renderer entry, index.html (CSP), preload.cjs
├── scripts/                    # standalone asset copy script
├── test/                       # bun test unit tests (12 files)
├── gui-experimental.cjs        # prebuilt bundle loaded by Desktop (npm/git)
├── dist/standalone/            # generated standalone assets (gitignored; embedded in the bundle)
├── vite.config.ts              # GUI bundle config + standalone asset guard
├── vite.standalone.config.ts   # standalone renderer config
├── package.json
├── LICENSE
├── README.md
├── README.tr.md
└── .github/workflows/ci.yml    # bun install + test + build
```

### Development

```sh
bun install --offline   # or bun install
bun test
bun run build
```

- `bun test` — 71 tests / 1,718 assertions across 12 files (tiling, family, viewmodel, settings, latest, serial, richtext, theme, contract, i18n, toolicon, aggregator).
- `bun run build` — builds the standalone renderer, copies assets, then builds the GUI bundle (`gui-experimental.cjs` at the repository root). A GUI-only build fails with a clear guard error if standalone assets are missing.
- `bun run build:standalone` — builds only the standalone renderer and copies its assets.
- `npm pack --dry-run` — verifies the npm tarball (`gui-experimental.cjs`, `src`, `assets`, both READMEs and `LICENSE`; no tests or `node_modules`).
- After changes, OpenCode Desktop hot-reloads the plugin when the bundle changes.
- Diagnostics: set `OPENCODE_SUBAGENT_GRID_DEBUG=1` to write open/preferences/inspect lines to `userData/opencode-subagent-grid/debug.log` (capped at 1 MB); errors go to `ctx.log`.

### Notes

- This is not an official OpenCode plugin; it uses OpenCode's experimental GUI plugin API (`@opencode/plugin/gui`, tested with `@opencode/plugin@2.4.4` on Desktop 2.5.1).
- Verbose mode renders raw tool inputs, outputs and errors, which may contain sensitive data; keep it off unless you want to inspect intermediate steps.
- The standalone window is read-only and has no network access in its renderer; all server communication happens in the Electron main process.

### License

[WTFPL](LICENSE) — *Do What The Fuck You Want To Public License*.

```text
DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE
Version 2, December 2004

0. You just DO WHAT THE FUCK YOU WANT TO.
```
