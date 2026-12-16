import { createEffect, createMemo, createSignal, onCleanup, onMount, Show } from "solid-js"
import { render } from "solid-js/web"
import { viewLabels } from "../i18n"
import { normalizeSettings } from "../shared/settings"
import type { GridState, ThemeMode } from "../shared/types"
import css from "../view/styles.css?inline"
import tokenColors from "../view/opencode/tokens-colors.css?inline"
import tokenTheme from "../view/opencode/tokens-theme.css?inline"
import baseTheme from "../view/opencode/theme.css?inline"
import collapsible from "../view/opencode/collapsible.css?inline"
import basicTool from "../view/opencode/basic-tool.css?inline"
import markdown from "../view/opencode/markdown.css?inline"
import messagePart from "../view/opencode/message-part.css?inline"
import { Grid } from "../view/Grid"

const style = document.createElement("style")
style.textContent = [
  tokenColors,
  tokenTheme,
  baseTheme,
  collapsible,
  basicTool,
  messagePart,
  markdown,
  css,
].join("\n")
document.head.appendChild(style)

const runtimeThemeStyle = document.createElement("style")
runtimeThemeStyle.id = "oc-theme-runtime"
document.head.appendChild(runtimeThemeStyle)

type GridBridge = {
  onState(callback: (state: GridState) => void): () => void
  ready(): void
}

const bridge = (window as any).subagentGrid as GridBridge | undefined

const fallbackTheme: ThemeMode =
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light"

document.documentElement.dataset.colorScheme = fallbackTheme

const motionMedia =
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : undefined
const syncMotionPreference = () => {
  if (motionMedia?.matches) document.documentElement.dataset.motion = "reduce"
  else delete document.documentElement.dataset.motion
}
syncMotionPreference()
motionMedia?.addEventListener?.("change", syncMotionPreference)

function App() {
  const [state, setState] = createSignal<GridState | undefined>(undefined)
  const [themeCss, setThemeCss] = createSignal("")

  const settings = createMemo<GridState["settings"] | undefined>((prev) => {
    const current = state()
    if (!current) return prev
    const next = normalizeSettings(current.settings)
    if (
      prev &&
      prev.showIdleSubagents === next.showIdleSubagents &&
      prev.maxColumns === next.maxColumns &&
      prev.minPaneWidth === next.minPaneWidth &&
      prev.verbose === next.verbose
    ) {
      return prev
    }
    return next
  })

  const labels = createMemo(() => viewLabels(state()?.locale ?? "en"))

  createEffect(() => {
    runtimeThemeStyle.textContent = themeCss()
  })

  createEffect(() => {
    const current = state()
    if (!current) return
    const root = document.documentElement
    if (current.themeId) root.dataset.theme = current.themeId
    else delete root.dataset.theme
    root.dataset.colorScheme = current.theme
    root.lang = current.locale || "en"
  })

  onMount(() => {
    if (!bridge) return
    const off = bridge.onState((next) => {
      if (typeof next.themeCss === "string") setThemeCss(next.themeCss)
      setState(next)
    })
    bridge.ready()
    onCleanup(off)
  })

  return (
    <Show
      when={state()}
      fallback={
        <div
          style={{
            height: "100%",
            background: fallbackTheme === "dark" ? "#161616" : "#ffffff",
          }}
        />
      }
    >
      {(s) => (
        <Grid
          panes={s().panes}
          locale={s().locale}
          settings={settings() ?? normalizeSettings(s().settings)}
          connection={s().connection}
          labels={labels()}
        />
      )}
    </Show>
  )
}

const root = document.getElementById("root")
if (root) render(() => <App />, root)
