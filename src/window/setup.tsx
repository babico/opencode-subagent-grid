import { createEffect, createSignal, onCleanup } from "solid-js"
import { Command, MenuItem, Panel, Plugin, SettingsPage, Style } from "@opencode/plugin/gui"
import type { PanelTab, SessionPanelMenuItem } from "@opencode/plugin/gui"
import css from "../view/styles.css?inline"
import { GridWindow } from "../contract"
import type { definition } from "../definition"
import { normalizeSettings } from "../shared/settings"
import { SubagentGridPanel } from "./panel"
import { SubagentGridSettings } from "./settings"
import { collectPluginStyles, composeThemeCss } from "./theme"

const HOST_THEME_VARS = [
  "--background-base",
  "--background-stronger",
  "--color-background-stronger",
  "--font-family-mono",
  "--font-family-mono--font-feature-settings",
  "--font-family-sans",
  "--font-size-base",
  "--font-size-small",
  "--font-weight-bold",
  "--font-weight-medium",
  "--font-weight-regular",
  "--icon-weak",
  "--icon-weaker",
  "--letter-spacing-normal",
  "--line-height-base",
  "--line-height-compact",
  "--line-height-large",
  "--line-height-normal",
  "--radius-md",
  "--surface-base",
  "--surface-raised-base-hover",
  "--text-base",
  "--text-strong",
  "--v2-background-bg-base",
  "--v2-background-bg-layer-01",
  "--v2-background-bg-layer-02",
  "--v2-background-bg-layer-03",
  "--v2-border-border-base",
  "--v2-border-border-focus",
  "--v2-border-border-muted",
  "--v2-border-border-strong",
  "--v2-elevation-floating",
  "--v2-elevation-raised",
  "--v2-font-family-code",
  "--v2-font-family-sans",
  "--v2-icon-icon-accent",
  "--v2-icon-icon-muted",
  "--v2-state-bg-danger",
  "--v2-state-border-danger",
  "--v2-state-fg-danger",
  "--v2-state-fg-success",
  "--v2-text-text-accent",
  "--v2-text-text-accent-hover",
  "--v2-text-text-base",
  "--v2-text-text-code-path",
  "--v2-text-text-faint",
  "--v2-text-text-muted",
] as const

function readThemeCss(ownPluginId: string, themeId: string): string {
  if (typeof document === "undefined") return ""
  const theme = document.getElementById("oc-theme")?.textContent
  const root = document.documentElement
  const declarations: string[] = []
  const seen = new Set<string>()
  const add = (name: string, value: string) => {
    const clean = value.trim()
    if (!clean || seen.has(name)) return
    seen.add(name)
    declarations.push(`${name}: ${clean};`)
  }
  const computed = getComputedStyle(root)
  for (const name of HOST_THEME_VARS) add(name, computed.getPropertyValue(name))
  for (const name of ["--font-family-sans", "--font-family-mono"]) {
    add(name, computed.getPropertyValue(name))
  }
  for (let i = 0; i < root.style.length; i++) {
    const name = root.style.item(i)
    if (name.startsWith("--")) add(name, root.style.getPropertyValue(name))
  }
  const pluginStyles = collectPluginStyles(
    Array.from(document.querySelectorAll<HTMLStyleElement>("style[data-plugin]")).map((element) => ({
      textContent: element.textContent,
      plugin: element.getAttribute("data-plugin"),
    })),
    ownPluginId,
    themeId,
  )
  return composeThemeCss({ theme, declarations, pluginStyles })
}

function readThemeId(): string {
  if (typeof document === "undefined") return ""
  return document.documentElement.dataset.theme ?? ""
}

export const setup: Plugin.Setup<typeof definition> = (ctx) => {
  ctx.add(Style, css)

  const [themeRevision, setThemeRevision] = createSignal(0)
  let themeObserver: MutationObserver | undefined
  let observedThemeStyle: HTMLStyleElement | undefined
  const observeThemeStyle = () => {
    if (typeof document === "undefined" || !themeObserver) return
    const style = document.getElementById("oc-theme")
    if (style instanceof HTMLStyleElement && style !== observedThemeStyle) {
      observedThemeStyle = style
      themeObserver.observe(style, { characterData: true, childList: true, subtree: true })
    }
  }
  if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
    themeObserver = new MutationObserver(() => {
      observeThemeStyle()
      setThemeRevision((value) => value + 1)
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-color-scheme", "style"],
    })
    if (document.head) themeObserver.observe(document.head, { childList: true })
    observeThemeStyle()
    onCleanup(() => themeObserver?.disconnect())
  }

  const gridTab: PanelTab = {
    id: "grid",
    get title() {
      return ctx.t("panel.title")
    },
    closable: "compact",
  }

  ctx.add(Panel, {
    id: "grid",
    region: "side",
    width: 560,
    list: (input) => (input.open.includes("grid") ? [gridTab] : []),
    render: (props) => <SubagentGridPanel session={props.session} />,
  })

  ctx.add(MenuItem, (): SessionPanelMenuItem => ({
    menu: "session.panel",
    id: "grid",
    title: ctx.t("menu.open"),
    icon: ctx.icons.grid,
    keybind: `${ctx.id}.toggle-grid`,
    opened: !!ctx.sessions.current() && ctx.layout.state(`${ctx.id}:grid`, ctx.sessions.current()!) !== "closed",
    run: () => {
      const s = ctx.sessions.current()
      if (s) ctx.layout.open(`${ctx.id}:grid`, s, { tab: "select", background: true })
    },
  }))

  ctx.add(SettingsPage, {
    id: "subagent-grid",
    icon: ctx.icons.grid,
    get title() {
      return ctx.t("settings.title")
    },
    get entries() {
      return [
        {
          id: "osg-show-idle",
          title: ctx.t("settings.showIdle.title"),
          description: ctx.t("settings.showIdle.description"),
          keywords: "subagent grid idle show hide",
        },
        {
          id: "osg-verbose",
          title: ctx.t("settings.verbose.title"),
          description: ctx.t("settings.verbose.description"),
          keywords: "subagent grid verbose details thinking tool input output",
        },
        {
          id: "osg-max-columns",
          title: ctx.t("settings.maxColumns.title"),
          description: ctx.t("settings.maxColumns.description"),
          keywords: "subagent grid columns layout tile",
        },
        {
          id: "osg-min-pane-width",
          title: ctx.t("settings.minPaneWidth.title"),
          description: ctx.t("settings.minPaneWidth.description"),
          keywords: "subagent grid pane width layout tile",
        },
      ]
    },
    render: () => <SubagentGridSettings ctx={ctx} />,
  })

  ctx.add(Command, (): Command => ({
    id: "toggle-grid",
    title: ctx.t("command.toggleGrid"),
    section: "session",
    bind: "mod+shift+g",
    enabled: !!ctx.sessions.current(),
    run: () => {
      const s = ctx.sessions.current()
      if (s) ctx.layout.toggle(`${ctx.id}:grid`, s)
    },
  }))

  ctx.add(Command, (): Command => ({
    id: "open-grid-window",
    title: ctx.t("command.openWindow"),
    section: "session",
    enabled: !!ctx.sessions.current() && ctx.app.platform === "desktop",
    run: async () => {
      const s = ctx.sessions.current()
      if (!s) return
      const themeId = readThemeId()
      try {
        await ctx.main(GridWindow).open(
          {
            serverId: s.server.id,
            sessionId: s.id,
            theme: ctx.appearance.mode(),
            themeId,
            themeCss: readThemeCss(ctx.id, themeId),
            locale: ctx.locale.locale(),
            settings: normalizeSettings(ctx.stores.settings.value),
          },
          { signal: ctx.signal },
        )
      } catch (error) {
        console.error("[opencode-subagent-grid] open window failed", error)
        ctx.toast.show({
          variant: "error",
          title: ctx.t("window.error"),
          description: error instanceof Error ? error.message : String(error),
        })
      }
    },
  }))

  let lastPreferencesKey: string | undefined
  createEffect(() => {
    if (ctx.app.platform !== "desktop") return
    themeRevision()
    const theme = ctx.appearance.mode()
    const themeId = readThemeId()
    const themeCss = readThemeCss(ctx.id, themeId)
    const locale = ctx.locale.locale()
    const settings = normalizeSettings(ctx.stores.settings.value)
    const key = [theme, themeId, locale, JSON.stringify(settings), themeCss].join("\u0000")
    if (key === lastPreferencesKey) return
    lastPreferencesKey = key
    void ctx
      .main(GridWindow)
      .preferences({ theme, themeId, themeCss, locale, settings })
      .catch((error) => console.warn("[opencode-subagent-grid] preferences failed", error))
  })
}
