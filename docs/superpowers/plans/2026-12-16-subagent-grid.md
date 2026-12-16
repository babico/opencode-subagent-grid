# OpenCode Subagent Grid Implementation Plan

> **Tarihsel plan notu:** Bu dosya ilk uygulama planıdır; güncel davranış ve kararlar için
> `docs/superpowers/specs/2026-12-16-subagent-grid-design.md` ve `README.md` esas alınır.
> Uygulamada değişen başlıca noktalar: `fontSize`/ölçek ayarı tamamen kaldırıldı (yerine
> verbose ayarı var); Ipc id `@babico/opencode-subagent-grid.window.v5`; layout `grid-template-columns`
> yerine flex satırlar (`tileRows`); ayarlar 4 satır (showIdle, verbose, maxColumns,
> minPaneWidth); tema desteği plugin tema stilleri + `data-theme`/`data-color-scheme` içerir.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** OpenCode Desktop içinde main session + subagent session'larını canlı, salt-okunur, otomatik döşenmiş panellerde gösteren `opencode-subagent-grid` GUI plugin'ini (A: yan panel, B: ayrı Electron penceresi) çalışır halde teslim etmek.

**Architecture:** Tek plugin paketi (`./gui-experimental` CJS bundle + standalone renderer bundle). Saf `src/shared/*` fonksiyonları (tiling, aile keşfi, view-model, runner) iki görünümce de kullanılır. A, Desktop window `setup` içinde `Panel` + `data` reactive store'u ile çalışır. B, `main` process'te seçilen server endpoint'inden authenticated client kurar, event-tetikli snapshot yenilemeli bir aggregator çalıştırır ve ayrı `BrowserWindow`'a preload/IPC köprüsüyle `GridState` yayınlar.

**Tech Stack:** TypeScript/TSX, SolidJS, Vite + `@opencode/plugin/gui/vite` + `vite-plugin-solid`, `@opencode/plugin` 2.4.4 (GUI SDK), `@opencode/client` 2.4.4, Effect `Schema`, Electron (main), `bun` (install/test/build).

**Spec:** `docs/superpowers/specs/2026-12-16-subagent-grid-design.md`

## Global Constraints

- Plugin paketi/ID: `opencode-subagent-grid`; proje dizini `~/Projects/opencode-subagent-grid`.
- Salt izleme: prompt yok, tıklayıp session açma yok, izin onaylama yok; yalnızca model çıktısı + tool satırları + durum.
- Görünen kapsam aile kökü: main = kök session, subagent'lar = kökün arşivlenmemiş tüm descendant'ları (oluşturulma sırasına göre, main ilk karo).
- Pane içeriği: son assistant turu (son `user` mesajından sonrası); reasoning gizli; en fazla 200 öğe, tek metin bloğu en fazla 16.000 karakter; kesikse görünür işaret.
- Durum: running → `running`; idle + `SessionInfo.outcome === "failed"` → `error`; diğerleri → `idle`; tool hatası pane'i kırmızı yapmaz.
- Dizilim: `cols = min(max(1, floor(width / minPaneWidth)), maxColumns, max(1, ceil(sqrt(count))))`; `count=1` → 1 kolon; varsayılan `minPaneWidth=240`, `maxColumns=4`.
- Ayarlar (`Store.global("settings")`): `showIdleSubagents=true`, `maxColumns=4 (1..4)`, `minPaneWidth=240 (120..480)`, `fontSize="medium" ("small"|"medium"|"large" → 11/12/14px)`; `normalizeSettings` clamp eder; SettingsPage (`id: "subagent-grid"`) host Switch/Select bileşenlerini kullanır; değişiklikler A'ya store'dan, B'ye Ipc `open`/`preferences` + `GridState.settings` ile canlı gider.
- B server kapsamı: `ctx.serverEndpoints.get(serverId)`; `ctx.client` yalnız sidecar içindir, başka server için kullanılmaz. B harita anahtarı `<serverId>\n<rootID>`.
- B renderer güvenliği: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`; sıkı CSP; `will-navigate` engelli; `setWindowOpenHandler` deny; dar preload kanalı; mesajlarda `webContents.id` doğrulama; credential renderer'a verilmez.
- Snapshot + event: delta birleştirme yok; event'ler geçersizleştirme sinyali; throttle'lı authoritative snapshot yenileme; reconnect/reload'da tam resnapshot.
- `@opencode/plugin` devDependency `2.4.4` pinli. Build (`bun run build`) + `bun test` her görevde çalışır olmalı.
- `/tmp` kullanılmaz; geçici dosyalar `$HOME/.cache/opencode/tmp`. AGENTS.md: onaysız commit/config değişikliği yok (proje git repo değil; commit adımı yok).
- `~/.config/opencode/opencode.json` plugins listesine yol ekleme, kullanıcıdan **açık onay** alındıktan sonra yapılır (Task 6).

## Review Focus

- Subagent sayısı keşif sırasında değişir (yeni çocuk, silme, arşivleme, reparent): grid hayalet pane göstermemeli, sıra main + oluşturulma sırası korunmalı — Task 2 `family.test.ts` + Task 5 aggregator aile-event testi.
- Token akışı snapshot ile yarışır (run ortasında açılış, event fırtınası): throttle'lı yenileme son metni tam bir kez göstermeli, eski snapshot yeni veriyi ezmemeli — Task 5 aggregator throttle/snapshot testi.
- Boş/dar/aşırı kalabalık görünüm (0 subagent, width=0/100px, 12+ pane, 200+ öğe/uzun metin): main tek başına doldurmalı, 1 kolona düşmeli, kaydırma ve kesik işareti çalışmalı — Task 1 `tiling.test.ts`, Task 2 `viewmodel.test.ts`, Task 8 manual E2E.
- Hata durumu geçişleri: failed run sonrası açılan grid kırmızı göstermeli; yeni run running'e çevirmeli; interrupted idle sayılmalı; turn içi tool hatası pane'i kırmızı yapmamalı — Task 2 `viewmodel.test.ts` + Task 5 aggregator testi.
- Stale async / çift açılış: route/server değişince eski sonuç yayınlanmamalı; aynı aile için (kök veya çocuktan) eşzamanlı iki açma tek pencere üretmeli — Task 2 `latest.test.ts` + Task 7 `serial.test.ts`/`single-flight`.
- Ayar girdileri/kenar değerleri: bozuk/eksik store değeri, aralık dışı `maxColumns`/`minPaneWidth`, bilinmeyen `fontSize`, `showIdleSubagents=false` iken main + running/error kalır, idle gizlenir ve dizilim görünen sayıya göre hesaplanır — Task 2 `settings.test.ts` + Task 8 manuel Settings E2E.

## Execution Split (iki subagent)

- **Lead (foundation + integration):** Tasks 1-3 (scaffold, shared modüller, i18n/ikon/view), `definition.ts`, `contract.ts`, `gui.tsx`, final build + review + manuel E2E.
- **Subagent 1 — A + Settings:** Task 4 (`src/window/panel.tsx`, `setup.tsx`) + `src/window/settings.tsx` (SettingsPage).
- **Subagent 2 — B:** Tasks 5-7 (`src/main/*`, `src/standalone/*`, `vite.standalone.config.ts`, `scripts/*`, `src/types/electron.d.ts`).
- Dosya sahipliği disjoint; iki subagent aynı anda `dist/gui-experimental.cjs` build etmez (final build Lead'de).

---

### Task 1: Proje iskelesi, build hattı ve `tileColumns`

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`
- Create: `src/gui.tsx` (minimal `Plugin.define`), `src/shared/tiling.ts`
- Test: `test/tiling.test.ts`

**Interfaces:**
- Produces: `tileColumns(count: number, width: number, minPaneWidth?: number, maxColumns?: number): number` (`src/shared/tiling.ts`)

- [ ] **Step 1: Write failing test `test/tiling.test.ts`**

```ts
import { describe, expect, test } from "bun:test"
import { tileColumns } from "../src/shared/tiling"

test("exact square breakpoints with roomy width", () => {
  expect([1, 2, 3, 4, 5, 9, 10, 13].map((n) => tileColumns(n, 1400)))
    .toEqual([1, 2, 2, 2, 3, 3, 4, 4])
})
test("narrow/zero width falls back to one column", () => {
  expect(tileColumns(5, 0)).toBe(1)
  expect(tileColumns(5, 100)).toBe(1)
  expect(tileColumns(5, 500)).toBe(2) // floor(500/240)=2
  expect(tileColumns(16, 2000)).toBe(4) // cap 4
  expect(tileColumns(0, 1000)).toBe(1)
})
```

- [ ] **Step 2: Run `bun test test/tiling.test.ts`; expect FAIL (module/function missing).**
- [ ] **Step 3: Create scaffold + implement `tileColumns`**

`package.json`:
```json
{
  "name": "opencode-subagent-grid",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": { "./gui-experimental": "./dist/gui-experimental.cjs" },
  "scripts": { "build": "vite build", "test": "bun test" },
  "devDependencies": {
    "@opencode/plugin": "2.4.4",
    "solid-js": "^1.9.17",
    "vite": "^7.3.7",
    "vite-plugin-solid": "^2.11.10"
  }
}
```
- `vite.config.ts`: `defineConfig({ plugins: [gui({ entry: "src/gui.tsx", outFile: "dist/gui-experimental.cjs" })], build: { emptyOutDir: false } })`.
- `src/gui.tsx`: `export default Plugin.define({ setup() {} })`.
- `tileColumns`: `count<=1` → `1`; `base = Math.ceil(Math.sqrt(count))`; `room = Math.max(1, Math.floor(width / minPaneWidth))`; return `Math.max(1, Math.min(base, room, maxColumns))` (defaults `minPaneWidth=240`, `maxColumns=4`).
- `.gitignore`: `node_modules/`, `dist/` (tasarım/plan docs hariç).
- `tsconfig.json`: `{ "compilerOptions": { "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "jsx": "preserve", "jsxImportSource": "solid-js", "strict": true, "skipLibCheck": true, "types": ["vite/client", "bun"] }, "include": ["src", "test"] }`.

- [ ] **Step 4: Run `bun install`, `bun test test/tiling.test.ts` (PASS), `bun run build` (creates `dist/gui-experimental.cjs`, exit 0).**

---

### Task 2: Saf ortak modüller — tipler, aile, view-model, runner

**Files:**
- Create: `src/shared/types.ts`, `src/shared/family.ts`, `src/shared/viewmodel.ts`, `src/shared/latest.ts`, `src/shared/settings.ts`
- Test: `test/family.test.ts`, `test/viewmodel.test.ts`, `test/latest.test.ts`, `test/settings.test.ts`

**Interfaces:**
- Produces:
  - `types.ts`: `PaneStatus`, `ToolStatus`, `OutputItem`, `PaneModel { sessionID, isMain, agent, title, status, items, truncated, olderContentHidden, loading }`, `ConnectionState`, `GridState { theme, locale, settings, connection, panes }`, `ViewLabels`, `GridSettings { showIdleSubagents, maxColumns, minPaneWidth, fontSize }`, `FamilySession { id, parentID?, agent?, title?, outcome?, time: { created, archived? } }`.
  - `settings.ts`: `DEFAULT_GRID_SETTINGS`, `normalizeSettings(raw): GridSettings`, `visiblePanes(panes, settings): PaneModel[]`, `fontSizePx(settings): number`.
  - `family.ts`: `familyKey(serverId, rootId): string`; `flattenFamily(rootId, sessions): FamilySession[]`; `resolveRootID(api, sessionId, signal?): Promise<string>`; `discoverFamily(api, rootId, options?): Promise<FamilySession[]>`.
  - `viewmodel.ts`: `hasTurnBoundary(messages): boolean`; `latestTurn(messages): SessionMessageInfo[]`; `deriveStatus(session, running): PaneStatus`; `buildPaneModel(input): PaneModel`.
  - `latest.ts`: `createLatestRunner()` → `{ run<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T | undefined>; cancel(): void }`.

- [ ] **Step 1: Write failing tests.** Key assertions:

`family.test.ts`:
```ts
const S = (id: string, parentID: string | undefined, created: number, archived?: number) =>
  ({ id, parentID, time: { created, ...(archived ? { archived } : {}) } }) as any

test("flattenFamily: main first, subagents by created asc, nested included", () => {
  const ids = flattenFamily("root", [S("root", undefined, 10), S("b", "root", 30), S("a", "root", 20), S("c", "a", 40)]).map((s) => s.id)
  expect(ids).toEqual(["root", "a", "c", "b"])
})
test("flattenFamily: archived session and its subtree excluded; root always included", () => {
  const ids = flattenFamily("root", [S("root", undefined, 1, 99), S("x", "root", 2, 50), S("y", "x", 3), S("z", "root", 4)]).map((s) => s.id)
  expect(ids).toEqual(["root", "z"])
})
test("familyKey uses newline separator", () => expect(familyKey("srv", "root")).toBe("srv\nroot"))
```
`resolveRootID`: fake api `session.get` maps `child->{id:"child",parentID:"root"}, root->{id:"root"}`; expect root; cycle guard returns without hang.
`discoverFamily`: fake api with paginated `session.list` (pageSize 2, 3 children across 2 pages, one child has grandchild, one archived) → ordered ids; verify `session.list` called with `parentID` and `cursor`; aborted signal rejects/throws.

`viewmodel.test.ts`:
```ts
test("latestTurn keeps only messages after the last user message (or all if none)", ...)
test("deriveStatus maps running / failed / interrupted", () => {
  expect(deriveStatus({ outcome: "failed" }, true)).toBe("running")
  expect(deriveStatus({ outcome: "failed" }, false)).toBe("error")
  expect(deriveStatus({ outcome: "interrupted" }, false)).toBe("idle")
  expect(deriveStatus({}, false)).toBe("idle")
})
test("buildPaneModel maps text/tool items, hides reasoning, maps tool statuses", () => {
  const pane = buildPaneModel({ session: { id: "s", agent: "general", title: "T", time: { created: 1 } }, isMain: true, running: false, messages: [
    { id: "u1", type: "user" },
    { id: "a1", type: "assistant", content: [
      { type: "reasoning", text: "secret" },
      { type: "text", text: "hello" },
      { type: "tool", id: "t1", name: "read", state: { status: "completed" } },
      { type: "tool", id: "t2", name: "bash", state: { status: "error" } },
    ] },
  ] as any })
  expect(pane.items).toEqual([
    { kind: "text", id: "a1:1", text: "hello" },
    { kind: "tool", id: "a1:2", name: "read", status: "completed" },
    { kind: "tool", id: "a1:3", name: "bash", status: "error" },
  ])
  expect(pane.status).toBe("idle")
})
test("limits: >200 items keeps last 200 + truncated; text >16000 chars capped + truncated", ...)
test("olderContentHidden passes through independently of truncated", ...)
```

`latest.test.ts`:
```ts
test("superseded run is aborted and its late result dropped; only latest publishes", async () => {
  const runner = createLatestRunner()
  const first = runner.run((signal) => new Promise((resolve) => setTimeout(() => resolve("old"), 20)))
  const second = runner.run(() => Promise.resolve("new"))
  expect(await second).toBe("new")
  expect(await first).toBeUndefined()
})
test("cancel drops in-flight result", ...)
```

`settings.test.ts`:
```ts
test("normalizeSettings clamps/defaults bad values", () => {
  expect(normalizeSettings(undefined)).toEqual(DEFAULT_GRID_SETTINGS)
  expect(normalizeSettings({ maxColumns: 9, minPaneWidth: 5, fontSize: "huge" as any, showIdleSubagents: false }))
    .toEqual({ showIdleSubagents: false, maxColumns: 4, minPaneWidth: 120, fontSize: "medium" })
  expect(normalizeSettings({ maxColumns: 0, minPaneWidth: 999 })).toMatchObject({ maxColumns: 1, minPaneWidth: 480 })
})
test("visiblePanes hides idle subagents only when showIdleSubagents=false; keeps main, running, error", () => {
  const panes = [pane("main", true, "idle"), pane("run", false, "running"), pane("err", false, "error"), pane("done", false, "idle")]
  expect(visiblePanes(panes, { ...DEFAULT_GRID_SETTINGS, showIdleSubagents: false }).map(p => p.sessionID)).toEqual(["main", "run", "err"])
  expect(visiblePanes(panes, DEFAULT_GRID_SETTINGS)).toHaveLength(4)
})
test("fontSizePx maps small/medium/large to 11/12/14", ...)
```

- [ ] **Step 2: Run tests; expect FAIL.**
- [ ] **Step 3: Implement modules.**
  - `flattenFamily`: map children by `parentID`; DFS from root; for non-root node with `time.archived !== undefined` skip node+subtree; root always first; sort each level's subagent output globally by `(time.created, id)`? Spec: main first, then all subagents created asc → after collecting reachable non-archived nodes, output `[root, ...others.sort((a,b)=>a.time.created-b.time.created || a.id.localeCompare(b.id))]`; visited set prevents cycles; missing root → `[]`.
  - `resolveRootID`: loop `await api.session.get({ sessionID: current }, { signal })`; seen set + max 100 hops; return `current`.
  - `discoverFamily`: `root = await api.session.get({ sessionID: rootId }, { signal })`; BFS queue; for each id loop `api.session.list({ parentID: id, order: "asc", limit: pageSize ?? 200, cursor }, { signal })` until `!cursor.next`; collect `data`; enqueue unique children ids (include archived children in traversal so flatten can drop subtrees; or skip archived subtree early); return `flattenFamily(rootId, [root, ...collected])`.
  - `latestTurn`: find last index `type === "user"`; return `slice(idx+1)` (if none → `messages.slice()`).
  - `hasTurnBoundary`: `messages.some(m => m.type === "user")`.
  - `deriveStatus`: as above (`outcome === "failed"`).
  - `buildPaneModel`: defaults `maxItems=200`, `maxTextChars=16000`; iterate `latestTurn(messages)` assistant messages/content parts: text → skip empty; cap by slicing to `maxTextChars` setting `truncated`; tool → map state.status directly; reasoning skipped; item id `${message.id}:${partIndex}`; then if items > maxItems keep last maxItems, set truncated; `loading = input.loading ?? false`; `olderContentHidden = input.olderContentHidden ?? false`; agent `session.agent ?? "agent"`, title `session.title ?? session.id`; status via `deriveStatus(session, input.running)`.
  - `createLatestRunner`: as designed; abort previous controller; only publish if generation matches and signal not aborted; swallow errors of superseded runs, rethrow current errors.

- [ ] **Step 4: Run `bun test` (all pass).**

---

### Task 3: Ortak Solid görünümü + i18n + ikon

**Files:**
- Create: `src/i18n.ts`, `src/icons/grid.svg`, `src/view/styles.css`, `src/view/Pane.tsx`, `src/view/Grid.tsx`
- Modify: `src/gui.tsx` (i18n + ikon deklarasyonları)

**Interfaces:**
- Consumes: `PaneModel`, `GridState`, `ViewLabels`, `ConnectionState`, `tileColumns`.
- Produces: `messages` (tr/en catalog), `viewLabels(locale: string): ViewLabels`; `<Grid panes theme locale connection labels loading />`; `<Pane pane labels theme />`.

- [ ] **Step 1: Create `src/i18n.ts`** with keys `en` + `tr`: `panel.title` ("Subagent Grid"), `command.toggleGrid`, `command.openWindow`, `menu.open`, `window.error`, `view.main` ("MAIN"/"ANA"), `view.sub` ("SUB"/"ALT"), `view.loading` ("Loading…"/"Yükleniyor…"), `view.waiting` ("Waiting for connection…"/"Bağlantı bekleniyor…"), `view.unavailable` ("Server unavailable"/"Sunucu kullanılamıyor"), `view.olderHidden` ("Older content not shown"/"Daha eski içerik gösterilmiyor"), `view.truncated` ("…truncated"/"…kısaltıldı"), `view.runningHint` ("Working…"/"Çalışıyor…"). Export `viewLabels(locale)` resolving by prefix (`locale.startsWith("tr") ? tr : en`).
- [ ] **Step 2: Create icon `src/icons/grid.svg`** — 16px grid of 4 squares, `stroke="currentColor"`.
- [ ] **Step 3: Implement `src/view/styles.css`** — classes `.osg-root[data-theme="light"|"dark"]` CSS variables (`--osg-bg`, `--osg-fg`, `--osg-muted`, `--osg-border`, `--osg-accent`, `--osg-danger`, `--osg-surface`, `--osg-mono`); `.osg-grid` CSS grid `gap:1px; background:var(--osg-border); min-height:0; height:100%; overflow:auto`; `.osg-pane` flex column, `min-height:160px`, `background:var(--osg-surface)`; `.osg-pane-main` accent border/badge; header 28px with `.osg-badge`, `.osg-agent`, `.osg-title` ellipsis, `.osg-dot` (running pulse, idle muted, error red); `.osg-body` overflow-y auto, padding, font inherit; `.osg-text` `white-space:pre-wrap; word-break:break-word`; `.osg-tool` muted monospace row with status colors; `.osg-marker` muted italic; `.osg-banner` top strip.
- [ ] **Step 4: Implement `Pane.tsx`** — props `{ pane: PaneModel; labels: ViewLabels; theme: "light"|"dark" }`; header badge `isMain ? labels.main : labels.sub`, agent, title, status dot; body ref with `stick` signal: scroll listener sets `stick = scrollHeight - scrollTop - clientHeight < 24`; `createEffect(() => { pane.items; pane.status; if (stick()) queueMicrotask(() => el.scrollTop = el.scrollHeight) })`; render `olderContentHidden` marker, items (text/tool), truncated marker, runningHint when `status==="running" && items.length===0`; no host `usePlugin`/`ctx.ui` usage.
- [ ] **Step 5: Implement `Grid.tsx`** — props `{ panes; theme; locale; settings: GridSettings; connection; labels; loading }`; root `.osg-root` with `data-theme` and `style={{ "--osg-font-size": \`${fontSizePx(settings)}px\` }}`; `shown = visiblePanes(panes, settings)`; width signal via `ResizeObserver` on container (fallback 600 if unavailable); `cols = tileColumns(shown.length, width(), settings.minPaneWidth, settings.maxColumns)`; banner for `connection === "waiting"|"unavailable"`; if shown empty render loader/message (`loading ? labels.loading : labels.waiting`); else `.osg-grid` with `style={{ "grid-template-columns": \`repeat(${cols}, minmax(0, 1fr))\` }}` and `<For each={shown}>`; grid rows auto; panes min height keeps scroll.
- [ ] **Step 6: Create `src/definition.ts`** (`Plugin.define({ i18n: messages, icons: { grid }, stores: { settings: Store.global(GridSettingsSchema, DEFAULT_GRID_SETTINGS) } })`; `GridSettingsSchema = Schema.Struct({ showIdleSubagents: Schema.Boolean, maxColumns: Schema.Number, minPaneWidth: Schema.Number, fontSize: Schema.Literals(["small","medium","large"]) })`) and `src/gui.tsx` = `Plugin.define({ ...definition, setup, main })`; verify `bun run build` once Task 4/7 files exist. (No unit test; visual verified in Task 8.)

---

### Task 4: A — Yan panel, veri adaptörü ve komutlar

**Files:**
- Create: `src/window/panel.tsx`, `src/window/setup.tsx`, `src/window/settings.tsx`
- Test: uses Task 2 tests (`latest`, `family`, `viewmodel`, `settings`)

**Interfaces:**
- Consumes: `ctx.servers`, `ctx.sessions`, `ctx.layout`, `ctx.add(Panel|MenuItem|Command|Style|SettingsPage)`, `ctx.stores.settings`, `ctx.ui.*`, `ctx.appearance`, `ctx.locale`, `ctx.t`, `ctx.icons.grid`, shared modules, `GridWindow` contract.
- Produces: `SubagentGridPanel(props: { session: MountedSession })`; `SubagentGridSettings(props: { ctx })`; `setup: Plugin.Setup<typeof definition>`.

- [ ] **Step 1: Implement `src/window/panel.tsx`.**
  - Props getter only (`props.session`); do not destructure.
  - `createKeyed(() => ({ serverId: props.session.server.id, sessionId: props.session.id }), (ids) => { ... }, { equals: (a, b) => a.serverId === b.serverId && a.sessionId === b.sessionId })`.
  - Inside run: `const runner = createLatestRunner()`; `const [rootID, setRootID] = createSignal<string>()`; `const [sessions, setSessions] = createSignal<readonly FamilySession[]>([])`; `const [hidden, setHidden] = createSignal<Record<string, boolean>>({})`; `const [loading, setLoading] = createSignal(true)`; helpers `server = () => ctx.servers.get(ids.serverId)` (fallback `props.session.server`), `data = () => server()?.data`, `client = () => server()?.client`.
  - `refresh = () => { void runner.run(async (signal) => { const api = client(); const d = data(); if (!api || !d) return; setLoading(true); const root = await resolveRootID(api, ids.sessionId, signal); const family = await discoverFamily(api, root, { signal }); if (signal.aborted) return; for (const info of family) d.session.remember(info as SessionInfo); await Promise.all(family.map(async (info) => { await d.session.message.sync(info.id); if (signal.aborted) return; let pages = 0; let boundary = hasTurnBoundary(d.session.message.list(info.id)); while (!boundary && d.session.message.more(info.id) && pages < 5 && !signal.aborted) { await d.session.message.loadMore(info.id, { signal }); pages++; boundary = hasTurnBoundary(d.session.message.list(info.id)); } if (signal.aborted) return; setHidden((prev) => ({ ...prev, [info.id]: !boundary && !d.session.message.more(info.id) ? true : !boundary })); })); if (signal.aborted) return; setRootID(root); setSessions(family); setLoading(false); }).catch(() => { if (!runnerCancelled) setLoading(false) }) }` — set loading false in finally only when current (check signal.aborted around setters).
  - Note: `remember` accepts `SessionInfo`; cast discovered `FamilySession as SessionInfo` (discoverFamily returns full SessionInfo from API).
  - Reconciliation loop for family events: subscribe `d.listen(({ name }) => { if (["session.created","session.deleted","session.archived","session.unarchived","session.moved","session.renamed"].includes(name)) scheduleRefresh(); })`; debounce 200ms via `setTimeout`, cleanup with `onCleanup`; also `onCleanup(() => { clearTimeout(timer); unsubscribe(); runner.cancel() })`.
  - Trigger initial `refresh()` and re-run on `server/data` changes via `createEffect(on(data, ...))` or inside createKeyed; also when `d.connected` changes? `d.listen` only window; `onCleanup` unsubscribes from old data when key changes. Call `refresh()` initially; when `data()` changes (restart) re-subscribe+refresh via `createKeyed(() => data(), ...)` inside outer keyed run.
  - `panes = createMemo(() => { const d = data(); const list = sessions(); if (!d) return []; return list.map((info, i) => { const live = d.session.get(info.id) ?? info; const messages = d.session.message.list(info.id); const running = d.session.status(info.id) === "running"; return buildPaneModel({ session: live, isMain: i === 0, running, messages, olderContentHidden: hidden()[info.id] === true }); }) })`.
  - Render `<Grid panes={panes()} theme={ctx.appearance.mode()} locale={ctx.locale.locale()} settings={normalizeSettings(ctx.stores.settings.value)} connection="connected" labels={viewLabels(ctx.locale.locale())} loading={loading()} />`.
- [ ] **Step 2: Implement `src/window/settings.tsx`.** `SubagentGridSettings` uses host components: `SettingsLayout` (title/description), `SettingsSection`, 4 `SettingsRow`s with ids `osg-show-idle`, `osg-max-columns`, `osg-min-pane-width`, `osg-font-size`; `Switch` for `showIdleSubagents`; `Select` for `maxColumns` (options 1-4), `minPaneWidth` (160/200/240/320/400 px), `fontSize` (small/medium/large); read via `normalizeSettings(ctx.stores.settings.value)`, write via `ctx.stores.settings.set({ ...current, [field]: value })`. Register `SettingsPage` in setup: `id: "subagent-grid"`, `icon: ctx.icons.grid`, title/entries from i18n (`settings.title`, `settings.*`).
- [ ] **Step 3: Implement `src/window/setup.tsx`.** Register:
  - `ctx.add(Style, css)` where `import css from "../view/styles.css?inline"`.
  - `ctx.add(SettingsPage, { id: "subagent-grid", icon: ctx.icons.grid, get title() { return ctx.t("settings.title") }, get entries() { return [...] }, render: () => <SubagentGridSettings ctx={ctx} /> })`.
  - stable `gridTab: PanelTab = { id: "grid", get title() { return ctx.t("panel.title") }, closable: "compact" }`.
  - `ctx.add(Panel, { id: "grid", region: "side", width: 560, list: (input) => (input.open.includes("grid") ? [gridTab] : []), render: (props) => <SubagentGridPanel session={props.session} /> })`.
  - `ctx.add(MenuItem, (): SessionPanelMenuItem => ({ menu: "session.panel", id: "grid", title: ctx.t("menu.open"), icon: ctx.icons.grid, keybind: `${ctx.id}.toggle-grid`, opened: !!ctx.sessions.current() && ctx.layout.state(`${ctx.id}:grid`, ctx.sessions.current()!) !== "closed", run: () => { const s = ctx.sessions.current(); if (s) ctx.layout.open(`${ctx.id}:grid`, s, { tab: "select", background: true }) } }))`.
  - `ctx.add(Command, (): Command => ({ id: "toggle-grid", title: ctx.t("command.toggleGrid"), section: "session", bind: "mod+shift+g", enabled: !!ctx.sessions.current(), run: () => { const s = ctx.sessions.current(); if (s) ctx.layout.toggle(`${ctx.id}:grid`, s) } }))`.
  - `open-grid-window` komutu ve `createEffect` ile tema/dil/ayar senkronu Task 7'de eklenir (subagent 1 Task 7'ye dokunmaz; Lead entegre eder). `bun test` + (Task 7 sonrası) `bun run build` pass (panel + settings CJS'e derlenir).

---

### Task 5: B — Main aggregator (event-tetikli snapshot) + testler

**Files:**
- Create: `src/main/aggregator.ts`
- Test: `test/aggregator.test.ts`

**Interfaces:**
- Consumes: `discoverFamily`, `familyKey`, `buildPaneModel`, `hasTurnBoundary`, types.
- Produces: `createAggregator(options): Aggregator`; `AggregatorApi`; `GridSnapshot = { connection: ConnectionState; panes: readonly PaneModel[] }`.

```ts
export type AggregatorApi = {
  session: {
    get(input: { sessionID: string }, options?: { signal?: AbortSignal }): Promise<SessionInfo>
    list(input: { parentID: string; order?: "asc"; limit?: number; cursor?: string }, options?: { signal?: AbortSignal }): Promise<{ data: readonly SessionInfo[]; cursor: { next?: string | null } }>
    active(options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>
  }
  message: {
    list(input: { sessionID: string; limit?: number; order?: "desc"; cursor?: string }, options?: { signal?: AbortSignal }): Promise<{ data: readonly SessionMessageInfo[]; cursor: { next?: string | null } }>
  }
  event: { subscribe(options?: { signal?: AbortSignal }): AsyncIterable<{ type: string; data?: any }> }
}
export type AggregatorOptions = {
  api: AggregatorApi
  rootID: string
  emit(state: GridSnapshot): void
  throttleMs?: number            // default 180
  familyDebounceMs?: number      // default 150
  reconnectMs?: number           // default 1500
  pageSize?: number              // default 200
  maxMessagePages?: number       // default 5
  schedule?: (fn: () => void, ms: number) => unknown  // default setTimeout
  cancelSchedule?: (handle: unknown) => void          // default clearTimeout
}
export type Aggregator = { start(): Promise<void>; dispose(): void }
```

- [ ] **Step 1: Write failing tests `test/aggregator.test.ts`** with an in-memory fake API + `FakeScheduler` (records callbacks/delays; `advance(ms)` runs due callbacks) + controllable async event queue:
  1. **Initial snapshot:** root + nested children + archived + active map `{root:"busy"}`; messages per session (one session's latest turn includes text+tool; one session `outcome:"failed"`, idle); `start()` → last state `connection:"connected"`; panes ordered main+created asc; main running; failed subagent status `"error"`; tool statuses mapped; `message.list` called with `order:"desc"`.
  2. **Burst coalescing (Review Focus 2/4):** after start, emit 25 `session.text.delta` events for a running subagent whose `message.list` now returns final text `"final answer"`; advance `throttleMs`; assert `message.list` calls for that session increased by exactly 1 (not 25), last state contains `"final answer"` exactly once; then emit `session.execution.failed`; advance; fake API `session.get` returns outcome `"failed"`; status becomes `"error"`; then `session.execution.started` → running, then succeeded with outcome `"succeeded"` → idle.
  3. **Family reconciliation (Review Focus 1):** emit `session.created` for a new child; fake API list now includes it; advance `familyDebounceMs`; new pane appended; emit `session.archived`; advance; pane removed.
  4. **Reconnect:** event iterable throws after first event; advance `reconnectMs`; assert a second `event.subscribe` call happened and full snapshot re-emitted with `connection` going `waiting` → `connected`; message content from new snapshot replaces old (no duplicate).
  5. **Dispose:** after `dispose()`, advancing scheduler and pushing events emits nothing further; active abort signal aborted.
- [ ] **Step 2: Run `bun test test/aggregator.test.ts`; expect FAIL.**
- [ ] **Step 3: Implement `src/main/aggregator.ts`.**
  - Internal state: `disposed`, `controller: AbortController | undefined`, `conn: ConnectionState = "waiting"`, `family: SessionInfo[] = []`, `running = new Set<string>()`, `messages = new Map<string, SessionMessageInfo[]>()`, `olderHidden = new Map<string, boolean>()`, `dirty = new Set<string>()`, `throttleHandle`, `familyHandle`, `reconnectHandle`, `inflightPane = new Map<string, Promise<void>>()`, `inflightFamily: Promise<void> | undefined`, `eventLoopStarted`.
  - `emitNow()`: if disposed return; build panes from `family` order: `buildPaneModel({ session, isMain: index===0, running: running.has(id), messages: messages.get(id) ?? [], olderContentHidden: olderHidden.get(id) ?? false })`; call `options.emit({ connection: conn, panes })`.
  - `fetchLatestTurn(sessionID, signal)`: page `api.message.list({ sessionID, order: "desc", limit: 20 }, { signal })`; reverse collected chronologically after loop; loop while `!hasTurnBoundary(collected)` && `cursor.next` && pages < maxMessagePages: call with `{ sessionID, limit: 20, cursor: next }` (order omitted when using cursor — per API contract `cursor` must not combine with `order`); collect + reverse final chronological order; return `{ messages, olderContentHidden: !hasTurnBoundary(collected) }`.
  - `applyActive(active)`: `running = new Set(Object.keys(active))`.
  - `resync()`: single-flight (`inflightFamily`); capture `controller.signal`; try: `const [family, active] = await Promise.all([discoverFamily(api, rootID, { signal, pageSize }), api.session.active({ signal })])`; update family/running; prune caches for removed sessions; for each family session fetch turn (bounded concurrency or Promise.all; guard signal) storing messages/olderHidden; `conn = "connected"`; `emitNow()`. catch: if disposed return; `conn = "waiting"`; emitNow(); throw/ignore? schedule reconnect handled by event loop; for initial start failure also schedule retry.
  - `refreshPane(sessionID)`: single-flight per id; fetch `api.session.get({sessionID},{signal})` + `fetchLatestTurn`; if session still in family update `family` entry (keep order), caches; emitNow. Errors → ignore until reconnect? set waiting only on stream errors; ignore transient pane error.
  - `schedulePane(sessionID)`: `dirty.add(id)`; if no throttleHandle → `throttleHandle = schedule(flushDirty, throttleMs)`; `flushDirty`: clear handle; take dirty ids; `await Promise.all(ids.map(refreshPane))`.
  - `scheduleFamily()`: debounce: cancel existing familyHandle, set `schedule(runFamily, familyDebounceMs)`; `runFamily`: clear; single-flight call `refreshFamily()`: fetch discoverFamily + active; update family (add/remove), for newly added fetch turn; for removed delete caches; emitNow. (Keep previously loaded messages for existing.)
  - Event handling in loop: `for await (const event of api.event.subscribe({ signal }))`: `if (disposed) break`; switch:
    - `server.connected`: `void resync()`
    - family events: `scheduleFamily()`; `session.created`/`deleted`/etc.
    - `session.execution.started`: `running.add(id)`; `schedulePane(id)`; emit? (schedulePane emits after refresh; status change shows soon)
    - `session.execution.succeeded|failed|interrupted`: `running.delete(id)`; `schedulePane(id)`
    - `session.status`: if `event.data.status?.type === "idle"` delete else add; `schedulePane(id)`
    - `session.idle`: delete; `schedulePane(id)`
    - message/content events (`/^session\.(step|text|tool|compaction|reasoning|message)\./`, `session.synthetic`, `session.skill.activated`): if `family.some(s=>s.id===id)` `schedulePane(id)`.
  - Loop lifecycle `runEvents()`: create AbortController per connection; loop; on normal end/throw: if disposed return; `conn="waiting"`; emitNow(); schedule reconnect in `reconnectMs` to call `startEventsAndResync()`; `start()`: `runEvents()` without await (kick off), `await resync()` (on failure schedules reconnect? ensure retry via `scheduleReconnect()` when resync initial fails); set `conn` appropriately. Keep `eventLoopStarted` guard to avoid duplicate loops.
  - `dispose()`: disposed=true; abort; cancel all timers (`throttleHandle`, `familyHandle`, `reconnectHandle`); clear inflight maps; emit nothing.
- [ ] **Step 4: Run `bun test test/aggregator.test.ts` (PASS); run full `bun test`.**

---

### Task 6: B — Standalone build + Desktop spike (BrowserWindow/preload/CSP) 

**Files:**
- Create: `src/standalone/index.html`, `src/standalone/preload.cjs`, `src/standalone/main.tsx`, `vite.standalone.config.ts`, `scripts/copy-standalone-assets.mjs`, `src/types/electron.d.ts`, `src/contract.ts`
- Modify: `package.json` (`build` script), `src/gui.tsx` (main), `src/window/setup.tsx` (temporary spike command)

**Interfaces:**
- Produces: `GridWindow` Ipc token (`id: "opencode-subagent-grid.window"`; `SettingsInput` = `Schema.Struct({ showIdleSubagents: Schema.Boolean, maxColumns: Schema.Number, minPaneWidth: Schema.Number, fontSize: Schema.Literals(["small","medium","large"]) })`; methods `open` input `{ serverId: Schema.String, sessionId: Schema.String, theme: Schema.String, locale: Schema.String, settings: SettingsInput }`, no output; `preferences` input `{ theme, locale, settings }`, no output). `GridState` includes `settings: GridSettings`.
- Produces: `dist/standalone/{index.html,preload.cjs,renderer.js}` loaded by `BrowserWindow` via `loadFile(path.join(__dirname, "standalone", "index.html"))`.
- Preload global: `window.subagentGrid = { onState(cb: (state: GridState) => void): () => void; ready(): void }`.

- [ ] **Step 1: Create `src/contract.ts`** (`Ipc.define` from `@opencode/plugin/gui`, `Schema` from `effect`): `export const GridWindow = Ipc.define({ id: "opencode-subagent-grid.window", methods: { open: { input: Schema.Struct({ serverId: Schema.String, sessionId: Schema.String, theme: Schema.String, locale: Schema.String }) }, preferences: { input: Schema.Struct({ theme: Schema.String, locale: Schema.String }) } } })`. (If plugin id differs in Desktop logs due to dir name, adjust token id prefix to match `ctx.id`—must start with plugin id; verify in spike logs.)
- [ ] **Step 2: Create standalone files.**
  - `src/standalone/index.html`: CSP meta `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:`; `<div id="root"></div><script src="./renderer.js"></script>` (classic script, no `type="module"`).
  - `preload.cjs`: channels `opencode-subagent-grid:state` / `opencode-subagent-grid:ready`; `contextBridge.exposeInMainWorld("subagentGrid", { onState(callback) { const listener = (_e, state) => callback(state); ipcRenderer.on(STATE, listener); return () => ipcRenderer.removeListener(STATE, listener) }, ready() { ipcRenderer.send(READY) } })`.
  - `src/standalone/main.tsx`: import `css from "../view/styles.css?inline"`, inject `<style>` in head once; `const bridge = (window as any).subagentGrid`; signal `state: GridState | undefined`; `onMount(() => { const off = bridge.onState(setState); bridge.ready(); onCleanup(off) })`; render `<Show when={state()}>{(s) => <Grid panes={s().panes} theme={s().theme} locale={s().locale} settings={normalizeSettings(s().settings)} connection={s().connection} labels={viewLabels(s().locale)} />}</Show>` with root background styled by theme.
- [ ] **Step 3: Build pipeline.**
  - `vite.standalone.config.ts`: `plugins: [solid()]`, `build: { outDir: "dist/standalone", emptyOutDir: true, lib: { entry: "src/standalone/main.tsx", formats: ["iife"], name: "SubagentGridRenderer", fileName: () => "renderer.js" }, rollupOptions: { output: { inlineDynamicImports: true } } }`.
  - `scripts/copy-standalone-assets.mjs`: copy `src/standalone/index.html` and `src/standalone/preload.cjs` to `dist/standalone/` (`node:fs/promises` mkdir/copyFile).
  - `package.json` scripts: `"build": "vite build --config vite.standalone.config.ts && node scripts/copy-standalone-assets.mjs && vite build"`; `"test": "bun test"`.
  - `src/types/electron.d.ts`: minimal ambient `declare module "electron"` for `BrowserWindow`, `ipcMain` (`on`/`removeListener`) used by main, plus `NodeJS` types via `@types/node` devDependency (`bun add -d @types/node`).
- [ ] **Step 4: Spike `main` in `src/gui.tsx` + temporary command.** `main(ctx)` creates and provides `GridWindow` methods: on `open` create `BrowserWindow({ width: 900, height: 600, webPreferences: { preload: path.join(__dirname, "standalone", "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true } })`, register `ipcMain.on("opencode-subagent-grid:ready", (event) => { if (event.sender !== win.webContents) return; win.webContents.send("opencode-subagent-grid:state", demoState) })`, `win.webContents.on("will-navigate", (e) => e.preventDefault())`, `win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))`, `await win.loadFile(path.join(__dirname, "standalone", "index.html"))`, cleanup listener on `closed`. Log `__dirname` via `ctx.log.write`. Window setup gets temporary command `spike-window` that calls `ctx.main(GridWindow).open({ serverId: session.server.id, sessionId: session.id, theme: ctx.appearance.mode(), locale: ctx.locale.locale() })`.
- [ ] **Step 5: Enable plugin & verify spike on Desktop (requires user approval).** Ask the user for explicit approval, then add `/home/babico/Projects/opencode-subagent-grid` to `plugins` in `~/.config/opencode/opencode.json` (preserve formatting/other entries; backup not needed—config watched live). Run `bun install` + `bun run build`. In Desktop: Settings > Extensions > Plugins shows plugin loaded; run `spike-window` → window loads standalone HTML+CSS+JS with CSP satisfied, preload bridge delivers demo grid, navigation/window.open blocked, closing window and plugin reload leave no errors in `~/.local/share/opencode/log/opencode.log` or Desktop console. If `__dirname` asset path or file:// CSP fails: switch main to write/read `index.html`/`renderer.js`/`preload.cjs` from `app.getPath("userData")/opencode-subagent-grid/<version>/` (embed assets via `?raw` or copy from `__dirname`), and re-verify. Record outcome in `README.md`.
- [ ] **Step 6: Run `bun test` + `bun run build`.**

---

### Task 7: B — Window manager, aggregator bağlantısı, güvenlik ve komutlar

**Files:**
- Create: `src/main/api.ts`, `src/main/serial.ts`, `src/main/window-manager.ts`, `test/serial.test.ts`
- Modify: `src/main/index.ts` (or `src/gui.tsx` main), `src/window/setup.tsx`
- Modify: `src/gui.tsx` (`main: mainSetup`)

**Interfaces:**
- Consumes: `GridWindow` Ipc, `OpenCode.make` from `@opencode/client`, `resolveRootID`, `createAggregator`, `GridState`.
- Produces: `createSerial()` → `{ run<T>(fn: () => Promise<T>): Promise<T> }`; `createWindowManager(ctx)` → `{ open(input, ownerWindowId): Promise<void>; preferences(ownerWindowId, input): void; dispose(): void }`; `createServerApi(endpoint: ServerEndpoint): AggregatorApi` (`OpenCode.make({ baseUrl: endpoint.url, headers: endpoint.headers })`).

- [ ] **Step 1: Write failing `test/serial.test.ts`:** concurrent `run` calls execute strictly in call order, max one active at a time; a rejected task does not block later tasks; results resolve to each caller.
- [ ] **Step 2: Implement `src/main/serial.ts`:** promise chain queue; `run(fn)` appends and returns promise; continue after rejection.
- [ ] **Step 3: Implement `src/main/api.ts`:** thin wrapper over `OpenCode.make`; cast to `AggregatorApi` (client structurally provides methods; if `OpenCode` import shape differs, use `import { OpenCode } from "@opencode/client"` and `OpenCode.make`).
- [ ] **Step 4: Implement `src/main/window-manager.ts`:**
  - State: `records = new Map<string, WindowRecord>()` (key `familyKey(serverId, rootID)`); record `{ familyKey, window, api, rootID, aggregator, lastState: GridState, ready: boolean, theme, locale, ownerWindowId?: number, webContentsId: number }`; `serial = createSerial()`.
  - `open(input, ownerWindowId)`: normalize `theme` (`light|dark`, default `light`), `locale` string, `settings = normalizeSettings(input.settings)`; return `serial.run(async () => { const endpoint = ctx.serverEndpoints.get(input.serverId); if (!endpoint) throw new Error("server unavailable"); const api = createServerApi(endpoint); const rootID = await resolveRootID(api, input.sessionId); const existing = records.get(familyKey(input.serverId, rootID)); if (existing) { existing.theme = theme; existing.locale = locale; existing.settings = settings; existing.ownerWindowId = ownerWindowId; sendState(existing); existing.window.show(); existing.window.focus(); return } const info = await api.session.get({ sessionID: rootID }); const win = new BrowserWindow({ width: 1280, height: 800, minWidth: 640, minHeight: 480, title: `${info.title ?? rootID} — Subagent Grid`, show: false, backgroundColor: theme === "dark" ? "#111" : "#fff", webPreferences: { preload: standalonePath("preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true } }); ... security listeners ...; const record: WindowRecord = ...; records.set(key, record); win.once("ready-to-show", () => { if (!win.isDestroyed()) win.show() }); win.on("closed", () => { record.aggregator?.dispose(); records.delete(key) }); win.webContents.on("render-process-gone", () => { record.aggregator?.dispose(); records.delete(key); if (!win.isDestroyed()) win.destroy() }); record.aggregator = createAggregator({ api, rootID, emit: (snap) => { record.lastState = { ...snap, theme: record.theme, locale: record.locale, settings: record.settings }; sendState(record) } }); await win.loadFile(standalonePath("index.html")); void record.aggregator.start().catch((error) => { ctx.log.write("error", "subagent grid aggregator failed", { error: String(error) }) }); } )`.
  - `sendState(record)`: if `record.ready && !record.window.isDestroyed()` → `record.window.webContents.send("opencode-subagent-grid:state", record.lastState)`; initial `lastState = { connection: "waiting", panes: [], theme, locale, settings }`.
  - Ready listener: `onReady(event)`; find record by `event.sender.id === webContentsId` (or `event.sender === window.webContents`); if none ignore; `record.ready = true; sendState(record)`. Register once in manager init via `ipcMain.on(READY, onReady)`; remove exact listener in `dispose`.
  - `preferences(ownerWindowId, input)`: normalize; for each record with `ownerWindowId === ownerWindowId`: update theme/locale/settings; sendState.
  - Host window close: `ctx.windows.on("close", (win) => { for (const r of records.values()) if (r.ownerWindowId === win.id) r.ownerWindowId = undefined })` (freeze prefs). Save cleanup handle.
  - `dispose()`: for each record dispose aggregator + destroy window (guard `isDestroyed`); clear records; remove ipc listener; remove windows listener; cancel? serial no cancel needed.
- [ ] **Step 5: Implement main wiring & window commands.**
  - Replace spike main with `main(ctx)`: `const manager = createWindowManager(ctx); ctx.provide(GridWindow, { open: (input, caller) => manager.open(input, caller.window), preferences: (input, caller) => manager.preferences(caller.window, input) }); ctx.onCleanup(() => manager.dispose())`.
  - In `src/window/setup.tsx`: remove spike command; add `open-grid-window` command: `enabled: !!ctx.sessions.current() && ctx.app.platform === "desktop"`, `run: async () => { const s = ctx.sessions.current(); if (!s) return; try { await ctx.main(GridWindow).open({ serverId: s.server.id, sessionId: s.id, theme: ctx.appearance.mode(), locale: ctx.locale.locale(), settings: normalizeSettings(ctx.stores.settings.value) }, { signal: ctx.signal }) } catch { ctx.toast.show({ variant: "error", title: ctx.t("window.error") }) } }`; add `createEffect(() => { const theme = ctx.appearance.mode(); const locale = ctx.locale.locale(); const settings = normalizeSettings(ctx.stores.settings.value); void ctx.main(GridWindow).preferences({ theme, locale, settings }).catch(() => {}) })` (debounced/reactive; only when desktop).
  - Ensure `src/gui.tsx` exports `main: mainSetup` + `setup`.
- [ ] **Step 6: Run `bun test` (serial tests pass) + `bun run build`; rebuild triggers Desktop GUI reload; verify B flow in Task 8 manual E2E.**

---

### Task 8: README, tam doğrulama ve manuel E2E

**Files:**
- Create: `README.md` (Türkçe: ne yapar, dosya yapısı, komutlar, plugin'i açma adımı, manuel E2E listesi)
- Modify: any bug fixes found.

- [ ] **Step 1: Write `README.md`** documenting architecture, `bun install`, `bun test`, `bun run build`, `bunx vite build --watch` (GUI) / standalone rebuild, plugin enable path in `opencode.json`, and the manual checklist from spec.
- [ ] **Step 2: Run automated gates:** `bun test` (all pass), `bun run build` (both bundles + `dist/standalone/{index.html,preload.cjs,renderer.js}` exist), `grep -c` sanity no `/tmp` paths in scripts.
- [ ] **Step 3: Ayarlar E2E:** Settings > Subagent Grid sayfası tüm 4 ayarı gösterir; değiştirince kalıcı olur (Desktop reload sonrası korunur), A paneli ve açık B penceresi canlı güncellenir (ör. `showIdleSubagents=false` idle paneleri gizler, `maxColumns=1` tek kolona düşürür, `fontSize=large` yazıyı büyütür).
- [ ] **Step 4: Manual Desktop E2E (spec §Test ve doğrulama maddeleri 1-8):**
  1. Plugin Settings > Extensions > Plugins listesinde görünür.
  2. Bir session'da 2+ subagent çalıştır: panel `toggle-grid` ile açılır; main + subagent paneleri canlı akar; tool satırları görünür.
  3. Subagent sayısı değişince kolon dizilimi otomatik değişir.
  4. `open-grid-window` tam pencere açar; kökten veya çocuktan ikinci çağrı aynı pencereyi odaklar; canlı akış sürer.
  5. Subagent'sız session: yalnız main tüm alanı kaplar.
  6. Run ortasında aç: metin çiftsiz/eksiksiz (sınırlar içinde); bağlantı kesilip dönünce sıfırdan doğru gelir; failed run sonrası açılan pane kırmızı ve yeni run temizler.
  7. İç içe subagent + sayfalı aile doğru; endpoint'i olmayan server için `open-grid-window` hata toast'ı verir.
  8. Tema/dil değişimi sahip pencere açıkken B'ye yansır; sahip kapanınca son değerler korunur; panel resize, pencere kapatma, plugin reload/disable temiz; loglarda hata yok.
- [ ] **Step 5: Fix failures, re-run `bun test` + `bun run build`, report results and any remaining limitations to the user.**

---

## Self-Review Notları

- Spec kapsamı: A panel/komut/menu/ikon/genişlik/tema/i18n → Task 3-4; B spike/preload/güvenlik/tema-dil sahipliği/tekilleştirme/aggregator/reconnect → Task 5-7; aile keşfi/limit/status/tiling → Task 1-2; test/README/manuel E2E → Task 8.
- Tip tutarlılığı: `PaneModel` alanları Task 2'de tanımlanır; Grid/Pane (Task 3), A adaptörü (Task 4), aggregator (Task 5), standalone (Task 6) aynı alanları kullanır. `viewLabels` Task 3'te; `GridWindow` Task 6'da; `createServerApi`/`AggregatorApi` Task 5/7'de.
- Plan içi kararlar: B protokolü event-tetikli snapshot yenileme (design doc güncellendi); test runner `bun test`; A veri keşfi API BFS + `data.session.remember/message.sync`; B asset yükleme `__dirname/standalone` + spike fallback `userData`.
