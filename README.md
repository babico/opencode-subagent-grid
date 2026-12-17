# opencode-subagent-grid

[![License: WTFPL](https://img.shields.io/badge/license-WTFPL-brightgreen.svg)](LICENSE)
[![OpenCode Desktop](https://img.shields.io/badge/OpenCode%20Desktop-plugin-8b7cf6.svg)](https://opencode.ai/docs/)
[![Tests](https://img.shields.io/badge/tests-74%20passed-success.svg)](#development)

**English** · [Türkçe](README.tr.md)

A live, read-only **subagent grid** for OpenCode Desktop (Rune 2.6.1 V2): watch the main session and all of its subagent sessions side by side as automatically tiled panes — with streaming model output, tool activity, and an optional verbose mode for thinking and tool input/output details.

Both views are strictly read-only: no prompt input, no session navigation, no approval dialogs. They are built from OpenCode's native `@opencode/ui` nodes, so they follow the active OpenCode theme (built-in or plugin themes, light and dark) and settings automatically, and their rendered text uses the host language catalogs.

![Subagent Grid standalone window](assets/screenshot-grid.png)

> Screenshots are captured from the real OpenCode Desktop window using this repository's own session data; the side-panel screenshot is cropped to the right-side panel.

### Features

#### Two coordinated views

- **Side panel (A):** a `Subagent Grid` tab in the session side region. Open it from the command palette with `Subagent Grid: Toggle Panel` (default shortcut `mod+shift+g`) or from the panel `+` menu. Shows only the routed session's unarchived descendant subagents — main is already visible in the main conversation. Text output uses OpenCode's native markdown node (`ui.markdown`).
- **Standalone window (B):** open it with `Subagent Grid: Open in Window`. A separate Rune auxiliary window (`AddWindow` + `Windows.Open`) shows **main + all subagents** together. There is one auxiliary grid window: opening it again from a session in the same family focuses/updates the existing window, and opening it from another family switches it to that family's root. Theme and settings changes propagate live through the host's semantic tokens and shared plugin store; pane and settings content re-renders with the host locale (static contribution titles refresh on plugin reload).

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
- live streaming reasoning and tool input via event overlays between snapshots in both views.

![Verbose output in the standalone grid](assets/screenshot-verbose.png)

#### Theme support

- Both views use semantic tokens (`bg-base`, `surface-1`, `text-strong`, `status-danger`, …) rendered natively by Rune, so built-in themes, plugin themes (e.g. Dracula Vivid markdown colors), light/dark switches and reduced-motion/time preferences apply automatically.
- Status is conveyed with text/labels as well as color; pane bodies are vertically scrollable and stick to the newest output while at the bottom.

#### Settings

**Settings → Subagent Grid**:

| Setting | Default | Description |
|---|---|---|
| Show idle subagents | on | When off, only main, running and failed panes stay visible. |
| Maximum columns | 4 | Upper limit for the automatic grid columns (1–4). |
| Minimum pane width | 240 px | Fewer columns in narrower containers (UI offers 160/200/240/320/400 px). |
| Verbose output | off | Show thinking, tool inputs/outputs/errors and intermediate steps. |

Typography is OpenCode's own scale; there is no scale/zoom setting. Settings are persisted in the plugin global store (`settings`, backed by the host's plugin store) and propagate live to both views.

### Installation

The plugin ships as a Rune 2.6.1 Psychoscript GUI plugin folder (`gui/plugin.toml` + `gui/init.js` + `gui/locales/*.json` + `gui/icons/grid.svg`); no build step is needed to use it.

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

OpenCode manages package plugins from the global config. The package exports `./gui-experimental` → `./gui/plugin.toml`, which OpenCode Desktop loads as its Rune 2.6.1 GUI part.

#### 2. Copy into the global plugins folder

```sh
git clone https://github.com/babico/opencode-subagent-grid.git \
  ~/.config/opencode/plugins/opencode-subagent-grid
```

OpenCode Desktop scans global plugin folders and loads the plugin automatically.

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

Config changes are watched live by OpenCode; a restart is usually not required. The plugin exports `./gui-experimental` → `./gui/plugin.toml`.

#### Requirements

- OpenCode Desktop Rune 2.6.1 (V2) with GUI plugin contract 1.14+
- Bun for development and building

### Usage

1. Open a session with one or more subagents running.
2. Run `Subagent Grid: Toggle Panel` from the command palette (or press `mod+shift+g`) for the side panel.
3. Run `Subagent Grid: Open in Window` for the separate main + subagents grid.
4. Open **Settings → Subagent Grid** to adjust visibility, columns, pane width and verbose output.
5. Pane bodies stick to the newest output while you remain at the bottom; scrolling up lets you read earlier output.
6. `Subagent Grid: Pencerede Aç` is the Turkish label for the same command.

#### Limits and behavior

- Each pane keeps only the latest turn and reads back at most 5 message pages (20 messages per page); older content is marked as hidden.
- Limits: 200 items per pane, 16,000 characters per text block, 8,000 characters per verbose tool block, 80 characters in compact tool detail rows.
- Family discovery walks the session tree recursively (page size 200), excludes archived sessions and their subtrees, and guards against repeated cursors.
- A deleted or missing root session switches the view to "Server unavailable" while retrying; reconnect performs a full resnapshot.

### How it works

- **Shared core:** `src/shared/` contains pure logic shared by both views — types, tiling, family BFS, view-model derivation, settings normalization and event constants. `src/main/aggregator.ts` implements the throttled snapshot/event-overlay state machine used by both panel and window.
- **V2 GUI entry:** `src/plugin/init.ts` is bundled into `gui/init.js` (a CommonJS module loaded by the host; `require("@opencode/plugin")` and `require("@opencode/ui")` are provided by Rune). It calls `plugin.defineWindow` and registers a panel, an auxiliary window, commands, a session-panel menu item and a settings page. `gui/plugin.toml` declares id `babico-opencode-subagent-grid`, contract `1.14`, the global `settings` store and the `windows` capability.
- **Host data adapter:** `src/plugin/host-api.ts` maps `Server.RequestAsync` (`GET /api/session`, `/api/session/active`, `/api/session/:id/message`, `/api/model`, `/api/agent`) and `Server.OnEvent` session event signals to the aggregator's API, including retries/reconnects and abort handling when the plugin is disposed.
- **Native view layer:** `src/plugin/view.ts` builds `ui.*` trees (`ui.row`/`ui.col`, `ui.markdown`, `ui.icon`, `ui.badge`, `ui.settingsList`/`ui.settingsRow`, `ui.switch`, `ui.select`). Theme colors are semantic tokens; text strings come from `gui/locales/en.json` and `tr.json` through the host `I18n` service.
- **Window B data flow:** both views share one aggregator per `(server, root session)`, resolving child sessions to their family root. The aggregator refreshes snapshots with a 180 ms throttle, single-flight pane requests, 150 ms debounced family reconciliation, live overlays for `session.reasoning.*` / `session.tool.input.*` events, and full resnapshot after 1500 ms reconnect.
- **Store / locale / theme propagation:** settings use the host `Store.Value` global store; both view renders include the store version, redraw signal version, width and locale id in `view.Memo` keys, so live changes redraw without timers.
- **Security & capabilities:** the plugin is read-only (GET requests and event subscriptions only), uses host-native panels/dialogs/windows (no custom Electron `BrowserWindow`, preload or IPC), and declares only `capabilities = ["windows"]`. Rune asks the user to enable the plugin and lists the requested capability.

### Project structure

```text
opencode-subagent-grid/
├── assets/                     # README screenshots
├── gui/
│   ├── plugin.toml             # Rune GUI plugin manifest (id, contract 1.14, stores, capabilities)
│   ├── init.js                 # built CommonJS GUI bundle loaded by OpenCode Desktop
│   ├── icons/grid.svg          # panel/settings/menu icon
│   └── locales/en.json, tr.json
├── src/
│   ├── plugin/
│   │   ├── init.ts             # plugin.defineWindow entry (bundled to gui/init.js)
│   │   ├── setup.ts            # contributions, controller registry/ref-counting, window/panel wiring
│   │   ├── host-api.ts         # Server.RequestAsync / Server.OnEvent adapter
│   │   └── view.ts             # native ui.* builders for grid, panes and settings
│   ├── main/aggregator.ts      # throttled snapshot + live overlay state machine
│   ├── shared/                 # pure logic: types, tiling, family, viewmodel, settings, events
│   ├── view/tool-icons.ts      # tool icon mapping
│   └── i18n.ts                 # English / Turkish message catalogs (mirrored in gui/locales)
├── test/                       # bun test unit tests (11 files)
├── package.json                # exports ./gui-experimental -> ./gui/plugin.toml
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

- `bun test` — 74 tests / 1,847 assertions across 11 files (aggregator, family, viewmodel, settings, tiling, host-api, setup, view, manifest, i18n, toolicon).
- `bun run build:standalone` — bundles `src/plugin/init.ts` into `gui/init.js` (CommonJS; host modules `@opencode/plugin` and `@opencode/ui` stay external). The standalone/auxiliary window is rendered by this same bundle via `AddWindow`, so there is no separate Electron renderer build.
- `bun run build` — alias of `build:standalone`.
- `npm pack --dry-run` — verifies the npm tarball (includes `gui`, `src`, `assets`, both READMEs and `LICENSE`; no tests or `node_modules`).
- OpenCode Desktop hot-reloads the plugin when `gui/` files change (or use **Settings → Extensions → Plugins → Reload**).
- Manifest checks: `gui/plugin.toml` version matches `package.json`, and `gui/locales/*.json` match `src/i18n.ts` (covered by `test/manifest.test.ts`).

### Notes

- This is not an official OpenCode plugin; it uses OpenCode Desktop's experimental GUI plugin API for Rune 2.6.1 (`@opencode/plugin@2.6.1`, contract 1.14). The earlier `@opencode/plugin/gui` prebuilt `.cjs` bundle API is no longer supported by Rune 2.6.
- Verbose mode renders raw tool inputs, outputs and errors, which may contain sensitive data; keep it off unless you want to inspect intermediate steps.
- Both views are read-only and have no prompt/session mutation controls; the auxiliary window inherits the host's theme, locale and settings.

### License

[WTFPL](LICENSE) — *Do What The Fuck You Want To Public License*.

```text
DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE
Version 2, December 2004

0. You just DO WHAT THE FUCK YOU WANT TO.
```
