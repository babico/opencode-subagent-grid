declare const task: {
  delay(seconds: number, callback: () => void): any
  cancel(handle: any): void
}

import { createAggregator, type Aggregator, type GridSnapshot } from "../main/aggregator"
import { resolveRootID } from "../shared/family"
import { DEFAULT_GRID_SETTINGS, normalizeSettings } from "../shared/settings"
import type { GridSettings } from "../shared/types"
import { createHostApi, type HostServer, type HostSignal } from "./host-api"
import { renderGrid, renderSettings } from "./view"

type StoreValue<T> = {
  Get(): T
  Set(value: T): void
  Version(): number
  Changed?: HostSignal<[T]>
}

type SessionLike = {
  readonly id: string
  readonly title?: string
  readonly directory?: string
  readonly serverId?: string
}

type SessionService = {
  Get(id: string, server?: string): SessionLike | null | undefined
  Routed(): SessionLike | null | undefined
  RoutedChanged?: HostSignal<[SessionLike | undefined]>
}

type ServersService = {
  Current(): string | null
  Changed?: HostSignal<[]>
}

type LayoutService = {
  TogglePanel(id: string): void
  OpenPanel(id: string, options?: { sessionId?: string; background?: boolean }): void
  PanelState(id: string, sessionId?: string): string
}

type WindowsService = {
  Open(id: string, options?: { title?: string }): void
  IsOpen(id: string): boolean
  SetTitle(id: string, title: string): void
}

type ToastService = {
  Error(title: string, description?: string): void
}

type I18nService = {
  T(key: string): string
  Locale(): { readonly id: string }
}

type StoreService = {
  Value<T>(name: string, defaultValue: T): StoreValue<T>
}

type GridController = {
  readonly serverKey: string
  readonly rootID: string
  snapshot: GridSnapshot
  ready: boolean
  readonly aggregator: Aggregator
  readonly consumers: Set<string>
  readonly sessionKeys: Set<string>
  readonly requestKeys: Set<string>
  dispose(): void
}

export function setupGridPlugin(ctx: any, ui: any): void {
  const I18n = ctx.GetService("I18n") as I18nService
  const Server = ctx.GetService("Server") as HostServer
  const Sessions = ctx.GetService("Sessions") as SessionService
  const Servers = ctx.GetService("Servers") as ServersService
  const Store = ctx.GetService("Store") as StoreService
  const Layout = ctx.GetService("Layout") as LayoutService
  const Toast = ctx.GetService("Toast") as ToastService
  const Windows = ctx.GetService("Windows") as WindowsService

  const redraw = ctx.CreateSignal()
  const settingsStore = Store.Value<GridSettings>("settings", DEFAULT_GRID_SETTINGS)

  const t = (key: string): string => I18n.T(key)
  const translate = (key: string): string => I18n.T(key)

  function currentSettings(): GridSettings {
    return normalizeSettings(settingsStore.Get())
  }

  function localeId(): string {
    try {
      const locale = I18n.Locale()
      return locale && typeof locale.id === "string" ? locale.id : ""
    } catch {
      return ""
    }
  }

  const controllers = new Map<string, GridController>()
  const requestedControllers = new Map<string, Promise<GridController>>()
  const controllersBySession = new Map<string, GridController>()
  let windowController: GridController | undefined
  let routedPanelController: GridController | undefined
  let routedPanelConsumer = ""
  let routedFailedKey = ""
  let routedRetryHandle: any
  let disposed = false
  let lastWindowTitle = ""

  function serverKeyFor(session: SessionLike): string {
    if (typeof session.serverId === "string" && session.serverId) return session.serverId
    try {
      const current = Servers && typeof Servers.Current === "function" ? Servers.Current() : null
      if (typeof current === "string" && current) return current
    } catch {
      // fall through
    }
    return "local"
  }

  function windowTitleFor(controller: GridController): string {
    const main =
      controller.snapshot.panes.find((pane) => pane.isMain) ?? controller.snapshot.panes[0]
    if (main && main.title) return `${main.title} — ${t("panel.title")}`
    return t("panel.title")
  }

  function syncWindowTitle(): void {
    if (!windowController) return
    const title = windowTitleFor(windowController)
    if (title === lastWindowTitle) return
    try {
      if (Windows.IsOpen("grid")) {
        Windows.SetTitle("grid", title)
        lastWindowTitle = title
      }
    } catch {
      // window may not be open yet
    }
  }

  function retainConsumer(controller: GridController, consumer: string): void {
    if (disposed) return
    controller.consumers.add(consumer)
  }

  function releaseConsumer(controller: GridController | undefined, consumer: string): void {
    if (!controller || !controller.consumers.has(consumer)) return
    controller.consumers.delete(consumer)
    if (controller.consumers.size > 0) return
    const rootKey = `${controller.serverKey}\n${controller.rootID}`
    if (controllers.get(rootKey) === controller) controllers.delete(rootKey)
    for (const key of controller.sessionKeys) {
      if (controllersBySession.get(key) === controller) controllersBySession.delete(key)
    }
    for (const key of controller.requestKeys) {
      requestedControllers.delete(key)
    }
    try {
      controller.dispose()
    } catch {
      // ignore dispose errors
    }
  }

  function createController(serverKey: string, rootID: string, api: ReturnType<typeof createHostApi>): GridController {
    const controller: GridController = {
      serverKey,
      rootID,
      snapshot: { connection: "waiting", panes: [] },
      ready: false,
      aggregator: undefined as unknown as Aggregator,
      consumers: new Set<string>(),
      sessionKeys: new Set<string>(),
      requestKeys: new Set<string>(),
      dispose() {},
    }
    const aggregator = createAggregator({
      api,
      rootID,
      verbose: currentSettings().verbose,
      resolveApi: () => createHostApi(Server, serverKey),
      emit(snapshot) {
        controller.snapshot = snapshot
        controller.ready = true
        redraw.Fire()
        syncWindowTitle()
      },
    })
    ;(controller as { aggregator: Aggregator }).aggregator = aggregator
    controller.dispose = () => aggregator.dispose()
    void aggregator.start().catch((error) => {
      console.error("[opencode-subagent-grid] aggregator failed", error)
    })
    return controller
  }

  function ensureController(serverKey: string, sessionId: string): Promise<GridController> {
    const requestKey = `${serverKey}\n${sessionId}`
    const existing = requestedControllers.get(requestKey)
    if (existing) return existing

    const promise = (async () => {
      if (disposed) throw new Error("plugin disposed")
      const api = createHostApi(Server, serverKey)
      const rootID = await resolveRootID(api, sessionId)
      if (disposed) throw new Error("plugin disposed")
      const rootKey = `${serverKey}\n${rootID}`
      let controller = controllers.get(rootKey)
      if (!controller) {
        controller = createController(serverKey, rootID, api)
        controllers.set(rootKey, controller)
      }
      controllersBySession.set(requestKey, controller)
      controllersBySession.set(rootKey, controller)
      controller.sessionKeys.add(requestKey)
      controller.sessionKeys.add(rootKey)
      controller.requestKeys.add(requestKey)
      return controller
    })()

    requestedControllers.set(requestKey, promise)
    if (requestedControllers.size > 128) {
      const oldest = requestedControllers.keys().next()
      if (!oldest.done && oldest.value !== requestKey) requestedControllers.delete(oldest.value)
    }
    promise.catch((error) => {
      requestedControllers.delete(requestKey)
      if (!disposed) console.warn("[opencode-subagent-grid] resolve family failed", error)
    })
    return promise
  }

  function sessionRequestKey(sessionId: string): string {
    const session = Sessions.Get(sessionId)
    if (session) return `${serverKeyFor(session)}\n${sessionId}`
    const routed = Sessions.Routed()
    if (routed && routed.id === sessionId) return `${serverKeyFor(routed)}\n${sessionId}`
    return ""
  }



  function applySettings(): void {
    const verbose = currentSettings().verbose
    for (const controller of controllers.values()) {
      try {
        controller.aggregator.setVerbose(verbose)
      } catch {
        // ignore disposed aggregators
      }
    }
  }

  if (settingsStore.Changed) {
    settingsStore.Changed.Connect(() => {
      applySettings()
      redraw.Fire()
    })
  }

  let routedRequestKey = ""

  function cancelRoutedRetry(): void {
    if (routedRetryHandle == null) return
    try {
      if (typeof task !== "undefined" && typeof task.cancel === "function") task.cancel(routedRetryHandle)
    } catch {
      // ignore cancel errors
    }
    routedRetryHandle = null
  }

  function scheduleRoutedRetry(): void {
    if (disposed || routedRetryHandle != null) return
    if (typeof task === "undefined" || typeof task.delay !== "function") return
    routedRetryHandle = task.delay(2, () => {
      routedRetryHandle = null
      if (disposed) return
      if (routedFailedKey && routedRequestKey) syncRouted(true)
    })
  }

  function releaseRoutedPanel(): void {
    if (routedPanelController) {
      releaseConsumer(routedPanelController, routedPanelConsumer)
    }
    routedPanelController = undefined
    routedPanelConsumer = ""
  }

  function syncRouted(retry = false): void {
    const session = Sessions.Routed()
    if (!session) {
      cancelRoutedRetry()
      releaseRoutedPanel()
      routedRequestKey = ""
      routedFailedKey = ""
      redraw.Fire()
      return
    }
    const serverKey = serverKeyFor(session)
    const requestKey = `${serverKey}\n${session.id}`
    if (requestKey === routedRequestKey && !retry) {
      redraw.Fire()
      return
    }
    if (requestKey !== routedRequestKey) {
      cancelRoutedRetry()
      releaseRoutedPanel()
      routedRequestKey = requestKey
      routedFailedKey = ""
    } else {
      cancelRoutedRetry()
      routedFailedKey = ""
    }
    redraw.Fire()
    void ensureController(serverKey, session.id)
      .then((controller) => {
        if (disposed) {
          try {
            controller.dispose()
          } catch {
            // ignore dispose errors
          }
          return
        }
        const consumer = `panel:${requestKey}`
        retainConsumer(controller, consumer)
        if (routedRequestKey !== requestKey) {
          releaseConsumer(controller, consumer)
          return
        }
        if (
          routedPanelController &&
          (routedPanelController !== controller || routedPanelConsumer !== consumer)
        ) {
          const oldController = routedPanelController
          const oldConsumer = routedPanelConsumer
          routedPanelController = undefined
          routedPanelConsumer = ""
          releaseConsumer(oldController, oldConsumer)
        }
        routedPanelController = controller
        routedPanelConsumer = consumer
        routedFailedKey = ""
        redraw.Fire()
      })
      .catch(() => {
        if (!disposed && routedRequestKey === requestKey) {
          routedFailedKey = requestKey
          redraw.Fire()
          scheduleRoutedRetry()
        }
      })
  }

  if (Sessions.RoutedChanged) {
    Sessions.RoutedChanged.Connect(() => syncRouted())
  }
  if (Servers && Servers.Changed) {
    Servers.Changed.Connect(() => {
      if (routedFailedKey) syncRouted(true)
      else redraw.Fire()
    })
  }
  if (Server.Connected) {
    Server.Connected.Connect((connected) => {
      if (connected && routedFailedKey) syncRouted(true)
    })
  }
  syncRouted()

  ctx.Disposing.Connect(() => {
    disposed = true
    cancelRoutedRetry()
    releaseRoutedPanel()
    if (windowController) releaseConsumer(windowController, "window")
    for (const controller of controllers.values()) {
      try {
        controller.dispose()
      } catch {
        // ignore dispose errors
      }
    }
    controllers.clear()
    requestedControllers.clear()
    controllersBySession.clear()
    windowController = undefined
    lastWindowTitle = ""
  })

  function updateSettings(patch: Partial<GridSettings>): void {
    const next = normalizeSettings({ ...currentSettings(), ...patch })
    settingsStore.Set(next)
  }

  const settingsEntries = [
    {
      id: "osg-show-idle",
      title: t("settings.showIdle.title"),
      description: t("settings.showIdle.description"),
      keywords: "subagent grid idle show hide",
    },
    {
      id: "osg-verbose",
      title: t("settings.verbose.title"),
      description: t("settings.verbose.description"),
      keywords: "subagent grid verbose details thinking tool input output",
    },
    {
      id: "osg-max-columns",
      title: t("settings.maxColumns.title"),
      description: t("settings.maxColumns.description"),
      keywords: "subagent grid columns layout tile",
    },
    {
      id: "osg-min-pane-width",
      title: t("settings.minPaneWidth.title"),
      description: t("settings.minPaneWidth.description"),
      keywords: "subagent grid pane width layout tile",
    },
  ]

  ctx.AddPanel({
    id: "grid",
    title: t("panel.title"),
    icon: "grid",
    order: 30,
    width: 560,
    launcher: false,
    render: (view: any, props: any) => {
      const version = [
        redraw.Version(),
        props.sessionId,
        props.width,
        settingsStore.Version(),
        localeId(),
      ].join(":")
      return view.Memo("subagent-grid-panel", version, () => {
        const requestKey = sessionRequestKey(props.sessionId)
        const controller = requestKey ? controllersBySession.get(requestKey) : undefined
        const failed = !controller && routedFailedKey !== "" && routedFailedKey === requestKey
        const settings = currentSettings()
        const snapshot = controller
          ? controller.ready
            ? controller.snapshot
            : undefined
          : failed
            ? { connection: "unavailable" as const, panes: [] }
            : undefined
        const loading = controller ? !controller.ready : !failed
        return renderGrid(ui, {
          snapshot,
          settings,
          includeMain: false,
          width: props.width,
          loading,
          t: translate,
        })
      })
    },
    onClose: (props: any) => {
      const requestKey = sessionRequestKey(props.sessionId)
      if (!requestKey || requestKey === routedRequestKey) return
      const controller = controllersBySession.get(requestKey)
      if (controller) releaseConsumer(controller, `panel:${requestKey}`)
    },
  })

  ctx.AddWindow({
    id: "grid",
    title: t("panel.title"),
    width: 1280,
    height: 800,
    minWidth: 640,
    minHeight: 480,
    onClose: () => {
      if (windowController) releaseConsumer(windowController, "window")
      windowController = undefined
      lastWindowTitle = ""
    },
    render: (view: any, props: any) => {
      const version = [
        redraw.Version(),
        windowController ? windowController.rootID : "",
        props.width,
        props.height,
        settingsStore.Version(),
        localeId(),
      ].join(":")
      return view.Memo("subagent-grid-window", version, () => {
        const controller = windowController
        const settings = currentSettings()
        if (!controller) {
          return renderGrid(ui, {
            snapshot: { connection: "connected", panes: [] },
            settings,
            includeMain: true,
            width: props.width,
            emptyText: t("view.noSession"),
            t: translate,
          })
        }
        return renderGrid(ui, {
          snapshot: controller.snapshot,
          settings,
          includeMain: true,
          width: props.width,
          loading: !controller.ready,
          t: translate,
        })
      })
    },
  })

  ctx.AddMenuItem({
    menu: "session.panel",
    id: "grid",
    title: t("menu.open"),
    icon: "grid",
    keybind: `${ctx.id}.toggle-grid`,
    order: 30,
    when: (sessionId: string) => Sessions.Get(sessionId) != null,
    opened: (sessionId: string) => Layout.PanelState("grid", sessionId) !== "closed",
    run: (sessionId?: string) => {
      if (sessionId) {
        const session = Sessions.Get(sessionId)
        if (session) {
          const serverKey = serverKeyFor(session)
          const requestKey = `${serverKey}\n${sessionId}`
          void ensureController(serverKey, sessionId)
            .then((controller) => {
              if (disposed) {
                try {
                  controller.dispose()
                } catch {
                  // ignore dispose errors
                }
                return
              }
              retainConsumer(controller, `panel:${requestKey}`)
              redraw.Fire()
            })
            .catch(() => {})
        }
      }
      Layout.OpenPanel("grid", {
        ...(sessionId ? { sessionId } : {}),
        background: true,
      })
    },
  })

  ctx.AddSettingsPage({
    id: "subagent-grid",
    title: t("settings.title"),
    description: t("settings.description"),
    icon: "grid",
    entries: settingsEntries,
    render: (view: any) => {
      const version = [settingsStore.Version(), redraw.Version(), localeId()].join(":")
      return view.Memo("subagent-grid-settings", version, () => {
        return renderSettings(ui, view, currentSettings(), updateSettings, translate)
      })
    },
  })

  ctx.AddCommand({
    id: "toggle-grid",
    title: t("command.toggleGrid"),
    section: "session",
    bind: "mod+shift+g",
    requiresSession: true,
    run: () => {
      Layout.TogglePanel("grid")
    },
  })

  ctx.AddCommand({
    id: "open-grid-window",
    title: t("command.openWindow"),
    section: "session",
    requiresSession: true,
    run: async () => {
      const session = Sessions.Routed()
      if (!session) return
      const serverKey = serverKeyFor(session)
      try {
        const controller = await ensureController(serverKey, session.id)
        if (disposed) {
          try {
            controller.dispose()
          } catch {
            // ignore dispose errors
          }
          return
        }
        retainConsumer(controller, "window")
        if (windowController && windowController !== controller) {
          releaseConsumer(windowController, "window")
        }
        const title = windowTitleFor(controller)
        windowController = controller
        lastWindowTitle = title
        redraw.Fire()
        Windows.Open("grid", { title })
      } catch (error) {
        if (disposed) return
        const message = error instanceof Error ? error.message : String(error)
        console.error("[opencode-subagent-grid] open window failed", error)
        try {
          Toast.Error(t("window.error"), message)
        } catch {
          // toast is best-effort
        }
      }
    },
  })
}
