import { expect, test } from "bun:test"
import { messages } from "../src/i18n"
import { setupGridPlugin } from "../src/plugin/setup"
import { DEFAULT_GRID_SETTINGS } from "../src/shared/settings"

async function flush(rounds = 80): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve()
}

function createEventSignal<T extends unknown[] = []>() {
  const callbacks: Array<(...args: T) => void> = []
  const signal = {
    Connect(callback: (...args: T) => void) {
      callbacks.push(callback)
      return {
        Connected: true,
        Disconnect() {
          const index = callbacks.indexOf(callback)
          if (index >= 0) callbacks.splice(index, 1)
        },
      }
    },
    Once(callback: (...args: T) => void) {
      return signal.Connect(callback)
    },
    Wait() {
      return Promise.resolve(undefined as any)
    },
  }
  return {
    signal,
    fire(...args: T) {
      for (const callback of callbacks.slice()) callback(...args)
    },
    count: () => callbacks.length,
  }
}

function createScriptSignal() {
  const events = createEventSignal()
  let version = 0
  return {
    ...events.signal,
    Fire(...args: any[]) {
      version++
      events.fire(...(args as []))
    },
    Version: () => version,
  }
}

function createFakeHost(sessions: Record<string, any>) {
  const sessionEvents = createEventSignal<[any]>()
  const serverEvents = createEventSignal<[any]>()
  const connected = createEventSignal<[boolean]>()
  const requests: string[] = []

  const server = {
    async RequestAsync(method: string, requestPath: string) {
      expect(method).toBe("GET")
      requests.push(requestPath)
      if (requestPath === "/api/session/active") {
        return { ok: true, status: 200, json: { data: {} } }
      }
      if (requestPath.startsWith("/api/session?") || requestPath === "/api/session") {
        const url = new URL(`http://local${requestPath}`)
        const parentID = url.searchParams.get("parentID")
        const children = Object.values(sessions).filter((session: any) => parentID && session.parentID === parentID)
        return { ok: true, status: 200, json: { data: children, cursor: {} } }
      }
      if (requestPath.includes("/message")) {
        return { ok: true, status: 200, json: { data: [], cursor: {} } }
      }
      if (requestPath.startsWith("/api/model") || requestPath.startsWith("/api/agent")) {
        return { ok: true, status: 200, json: { data: [] } }
      }
      const match = requestPath.match(/^\/api\/session\/([^/?]+)$/)
      if (match) {
        const id = decodeURIComponent(match[1]!)
        const session = sessions[id]
        if (!session) return { ok: false, status: 404, error: "missing session" }
        return { ok: true, status: 200, json: { data: session } }
      }
      return { ok: true, status: 200, json: { data: [] } }
    },
    OnEvent(prefix: string) {
      return prefix === "session." ? sessionEvents.signal : serverEvents.signal
    },
    Connected: connected.signal,
  }

  const routeChanged = createEventSignal<[any]>()
  const serversChanged = createEventSignal()
  let routedId = ""
  const layoutCalls: any[] = []
  const windows = new Map<string, { open: boolean; title: string }>()
  const toasts: any[] = []

  const services = new Map<string, any>([
    [
      "I18n",
      {
        T: (key: string) => (messages.en as Record<string, string>)[key] ?? key,
        Locale: () => ({ id: "en" }),
      },
    ],
    ["Server", server],
    [
      "Sessions",
      {
        Get: (id: string) => sessions[id],
        Routed: () => (routedId ? sessions[routedId] : undefined),
        RoutedChanged: routeChanged.signal,
      },
    ],
    ["Servers", { Current: () => "local", Changed: serversChanged.signal }],
    [
      "Store",
      {
        Value: <T,>(name: string, defaultValue: T) => {
          let value = defaultValue
          let version = 0
          const changed = createEventSignal<[T]>()
          return {
            Get: () => value,
            Set: (next: T) => {
              value = next
              version++
              changed.fire(next)
            },
            Version: () => version,
            Changed: changed.signal,
          }
        },
      },
    ],
    [
      "Layout",
      {
        TogglePanel: (id: string) => layoutCalls.push(["toggle", id]),
        OpenPanel: (id: string, options: any) => layoutCalls.push(["open", id, options]),
        PanelState: () => "closed",
      },
    ],
    ["Toast", { Error: (title: string, description?: string) => toasts.push([title, description]) }],
    [
      "Windows",
      {
        Open: (id: string, options?: any) => {
          windows.set(id, { open: true, title: options?.title ?? "" })
        },
        IsOpen: (id: string) => windows.get(id)?.open === true,
        SetTitle: (id: string, title: string) => {
          const existing = windows.get(id)
          if (existing) existing.title = title
        },
      },
    ],
  ])

  const contributions: {
    panel?: any
    window?: any
    settingsPage?: any
    commands: Record<string, any>
    menuItem?: any
  } = { commands: {} }
  const disposing = createEventSignal()
  const ctx = {
    id: "babico-opencode-subagent-grid",
    GetService: (name: string) => services.get(name),
    CreateSignal: () => createScriptSignal(),
    Disposing: disposing.signal,
    AddPanel: (spec: any) => {
      contributions.panel = spec
      return { Withdraw() {}, Refresh() {} }
    },
    AddWindow: (spec: any) => {
      contributions.window = spec
      return { Withdraw() {}, Refresh() {} }
    },
    AddSettingsPage: (spec: any) => {
      contributions.settingsPage = spec
      return { Withdraw() {}, Refresh() {} }
    },
    AddMenuItem: (spec: any) => {
      contributions.menuItem = spec
      return { Withdraw() {}, Refresh() {} }
    },
    AddCommand: (spec: any) => {
      contributions.commands[spec.id] = spec
      return { Withdraw() {}, Refresh() {} }
    },
  }

  return {
    ctx,
    contributions,
    server,
    sessionEvents,
    serverEvents,
    connected,
    routeChanged,
    serversChanged,
    layoutCalls,
    windows,
    toasts,
    requests,
    setRouted(id: string) {
      routedId = id
      routeChanged.fire(sessions[id])
    },
    dispose() {
      disposing.fire()
    },
  }
}

const view = {
  Memo: (_key: string, _version: string, build: () => any) => build(),
  Handler: (callback: any) => callback,
}

test("setup registers Rune 2.6 V2 contributions and renders panel/window/settings", async () => {
  const sessions = {
    root: { id: "root", title: "Main", serverId: "local", location: { directory: "/work" }, time: { created: 1 } },
  }
  const host = createFakeHost(sessions)
  host.setRouted("root")
  setupGridPlugin(host.ctx, new Proxy({}, { get: () => () => ({ kind: "node", props: {}, children: [] }) }))
  await flush()

  expect(host.contributions.panel?.id).toBe("grid")
  expect(host.contributions.panel?.launcher).toBe(false)
  expect(host.contributions.window?.id).toBe("grid")
  expect(host.contributions.settingsPage?.id).toBe("subagent-grid")
  expect(Object.keys(host.contributions.commands).sort()).toEqual(["open-grid-window", "toggle-grid"])
  expect(host.contributions.menuItem?.id).toBe("grid")
  expect(host.contributions.menuItem?.keybind).toBe("babico-opencode-subagent-grid.toggle-grid")

  const panelTree = host.contributions.panel.render(view, { sessionId: "root", width: 700, height: 800 })
  expect(panelTree.kind).toBe("node")
  const windowTree = host.contributions.window.render(view, { width: 1200, height: 800 })
  expect(windowTree.kind).toBe("node")
  const settingsTree = host.contributions.settingsPage.render(view, {})
  expect(settingsTree.kind).toBe("node")
  host.dispose()
})

test("setup releases controllers on routed session change and window close", async () => {
  const sessions = {
    root: { id: "root", title: "Main", serverId: "local", time: { created: 1 } },
    other: { id: "other", title: "Other", serverId: "local", time: { created: 2 } },
  }
  const host = createFakeHost(sessions)
  host.setRouted("root")
  setupGridPlugin(host.ctx, { text: () => ({}), icon: () => ({}), col: () => ({}), row: () => ({}), box: () => ({}), badge: () => ({}), divider: () => ({}), markdown: () => ({}), spacer: () => ({}), settingsList: () => ({}), settingsRow: () => ({}), switch: () => ({}), select: () => ({}) })
  await flush()
  expect(host.sessionEvents.count()).toBe(1)
  expect(host.serverEvents.count()).toBe(1)

  // Open the auxiliary window on root (shares the same controller/consumer set).
  await host.contributions.commands["open-grid-window"].run()
  await flush()
  expect(host.windows.get("grid")?.open).toBe(true)

  // Switching routed session releases root panel; root remains alive only for the window,
  // while the new family gets its own controller.
  host.setRouted("other")
  await flush()
  expect(host.sessionEvents.count()).toBe(2)
  expect(host.serverEvents.count()).toBe(2)

  // Closing the window releases the old family controller.
  host.contributions.window.onClose()
  await flush()
  expect(host.sessionEvents.count()).toBe(1)
  expect(host.serverEvents.count()).toBe(1)

  host.dispose()
  await flush()
  expect(host.sessionEvents.count()).toBe(0)
})

test("setup does not leak an aggregator when disposed during initial resolution", async () => {
  const sessions = {
    root: { id: "root", title: "Main", serverId: "local", time: { created: 1 } },
  }
  const host = createFakeHost(sessions)
  host.setRouted("root")
  setupGridPlugin(host.ctx, {})
  host.dispose()
  await flush()
  expect(host.sessionEvents.count()).toBe(0)
  expect(host.serverEvents.count()).toBe(0)
  expect(host.windows.size).toBe(0)
})
