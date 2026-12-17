import { expect, test } from "bun:test"
import { messages } from "../src/i18n"
import { renderGrid, renderSettings, toolIconName, toolTitle } from "../src/plugin/view"
import { DEFAULT_GRID_SETTINGS } from "../src/shared/settings"

test("en and tr catalogs have identical key sets", () => {
  expect(Object.keys(messages.tr).sort()).toEqual(Object.keys(messages.en).sort())
})

test("every catalog value is a non-empty string", () => {
  for (const catalog of [messages.en, messages.tr]) {
    for (const value of Object.values(catalog)) {
      expect(typeof value).toBe("string")
      expect(value.length).toBeGreaterThan(0)
    }
  }
})

test("view and settings renderers reference only shipped locale keys", () => {
  const used = new Set<string>()
  const t = (key: string) => {
    used.add(key)
    const value = (messages.en as Record<string, string>)[key]
    if (!value) throw new Error(`Missing locale key: ${key}`)
    return value
  }
  const ui = new Proxy(
    {},
    {
      get: (_target, prop: string) => {
        if (prop === "text" || prop === "icon") return (_content: string, props: any = {}) => ({ kind: prop, props })
        if (prop === "settingsRow" || prop === "settingsList") return (props: any, children: any) => ({ kind: prop, props, children })
        return (props: any, children?: any) => ({ kind: prop, props, children })
      },
    },
  )
  const pane = {
    sessionID: "s",
    isMain: false,
    agent: "General",
    title: "Session",
    status: "running" as const,
    items: [
      { kind: "reasoning" as const, id: "r", text: "thinking" },
      { kind: "tool" as const, id: "t", name: "bash", status: "error" as const, input: "in", output: "out", error: "err" },
    ],
    truncated: true,
    olderContentHidden: true,
  }
  renderGrid(ui, {
    snapshot: { connection: "waiting", panes: [pane] },
    settings: { ...DEFAULT_GRID_SETTINGS, verbose: true },
    includeMain: true,
    width: 400,
    t,
  })
  renderGrid(ui, { snapshot: { connection: "connected", panes: [] }, settings: DEFAULT_GRID_SETTINGS, includeMain: true, width: 400, t })
  renderSettings(ui, { Handler: (cb: any) => cb }, DEFAULT_GRID_SETTINGS, () => {}, t)
  expect(used.size).toBeGreaterThan(10)
  for (const key of used) {
    expect((messages.en as Record<string, string>)[key]).toBeTruthy()
    expect((messages.tr as Record<string, string>)[key]).toBeTruthy()
  }
  expect(toolTitle("bash")).toBe("Shell")
  expect(toolIconName("bash")).toBe("terminal")
})
