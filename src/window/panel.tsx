import { createEffect, createMemo, createSignal, onCleanup, Show, untrack } from "solid-js"
import { createKeyed, usePlugin } from "@opencode/plugin/gui"
import type { MountedSession, SetupContext } from "@opencode/plugin/gui"
import type { SessionInfo } from "@opencode/client/promise"
import type { definition } from "../definition"
import { viewLabels } from "../i18n"
import { mapLimit } from "../shared/concurrency"
import { isFamilyEvent } from "../shared/events"
import { discoverFamily, resolveRootID } from "../shared/family"
import { createLatestRunner } from "../shared/latest"
import { normalizeSettings } from "../shared/settings"
import type { FamilySession } from "../shared/types"
import { agentDisplayName, buildPaneModel, hasTurnBoundary, modelDisplayName } from "../shared/viewmodel"
import { Grid } from "../view/Grid"
import { toolIconKind } from "../view/tool-icons"

const PANEL_REFRESH_DEBOUNCE_MS = 200
const PANEL_STORE_THROTTLE_MS = 150
const MAX_PANEL_CONCURRENCY = 6

type PanelKey = { readonly serverId: string; readonly sessionId: string }

function NativeMarkdown(props: { text: string }) {
  const ctx = usePlugin<typeof definition>()
  return <ctx.ui.Markdown text={props.text} class="osg-markdown" />
}

const NATIVE_TOOL_ICONS = {
  terminal: "terminal",
  file: "file-document",
  edit: "edit",
  search: "magnifying-glass",
  web: "globe",
  agent: "task",
  todo: "checklist",
  tool: "mcp",
} as const

function NativeToolIcon(props: { name: string }) {
  const ctx = usePlugin<typeof definition>()
  return <ctx.ui.Icon name={NATIVE_TOOL_ICONS[toolIconKind(props.name)]} size="normal" />
}

function PanelForIds(props: { ctx: SetupContext<typeof definition>; ids: PanelKey }) {
  const ctx = props.ctx
  const [rootID, setRootID] = createSignal<string>()
  const [sessions, setSessions] = createSignal<readonly FamilySession[]>([])
  const [hidden, setHidden] = createSignal<Record<string, boolean>>({})
  const [loading, setLoading] = createSignal(true)
  const [storeVersion, setStoreVersion] = createSignal(0)

  const server = () => ctx.servers.get(props.ids.serverId)
  const data = () => server()?.data
  const client = () => server()?.client
  const gridSettings = createMemo(() => normalizeSettings(ctx.stores.settings.value))
  const labels = createMemo(() => viewLabels(ctx.locale.locale()))

  createKeyed(data, (store) => {
    const runner = createLatestRunner()
    let timer: ReturnType<typeof setTimeout> | undefined
    let disposed = false

    const refresh = () => {
      void runner.run(async (signal) => {
        const api = client()
        const current = data()
        if (!api || !current || signal.aborted) return
        setLoading(true)
        try {
          const root = await resolveRootID(api, props.ids.sessionId, signal)
          const family = await discoverFamily(api, root, { signal })
          if (signal.aborted) return

          for (const info of family) {
            current.session.remember(info as unknown as SessionInfo)
          }
          if (signal.aborted) return

          setRootID(root)
          setSessions(family)
          setHidden({})
          setLoading(false)

          const nextHidden: Record<string, boolean> = {}
          await mapLimit(family, MAX_PANEL_CONCURRENCY, async (info) => {
            if (signal.aborted) return
            try {
              await current.session.message.sync(info.id)
              if (signal.aborted) return

              // message.sync already loaded the initial page; allow at most 4 more pages (5 total).
              let pages = 0
              let boundary = hasTurnBoundary(current.session.message.list(info.id))
              while (!boundary && current.session.message.more(info.id) && pages < 4 && !signal.aborted) {
                await current.session.message.loadMore(info.id, { signal })
                pages++
                boundary = hasTurnBoundary(current.session.message.list(info.id))
              }
              if (signal.aborted) return
              nextHidden[info.id] = !boundary && current.session.message.more(info.id)
            } catch (error) {
              if (!signal.aborted) {
                console.warn("[opencode-subagent-grid] panel session sync failed", info.id, error)
              }
            }
          })
          if (signal.aborted) return

          const locations = new Map<string, { directory: string }>()
          for (const info of family) {
            if (info.location?.directory) locations.set(info.location.directory, info.location)
          }
          for (const location of locations.values()) {
            void current.location.model.sync(location).catch(() => {})
            void current.location.agent.sync(location).catch(() => {})
          }

          setHidden(nextHidden)
          setLoading(false)
        } catch (error) {
          if (!signal.aborted) {
            setLoading(false)
            console.warn("[opencode-subagent-grid] panel refresh failed", error)
          }
        }
      }).catch(() => {})
    }

    const scheduleRefresh = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = undefined
        if (!disposed) refresh()
      }, PANEL_REFRESH_DEBOUNCE_MS)
    }

    const unsubscribe = store.listen(({ name }) => {
      if (isFamilyEvent(name)) scheduleRefresh()
    })

    refresh()

    onCleanup(() => {
      disposed = true
      if (timer !== undefined) clearTimeout(timer)
      unsubscribe()
      runner.cancel()
    })
  })

  let storeTimer: ReturnType<typeof setTimeout> | undefined
  let panelDisposed = false
  createEffect(() => {
    const store = data()
    const list = sessions()
    if (!store) return
    // Track every store slice used by buildPaneModel; streaming deltas can fire many times per
    // second, so the expensive rebuild is throttled to a trailing update below.
    for (const info of list) {
      const live = store.session.get(info.id) ?? info
      store.session.get(info.id)
      store.session.status(info.id)
      const messages = store.session.message.list(info.id)
      messages.length
      for (const message of messages) {
        message.id
        message.type
        const content = (message as { content?: readonly any[] }).content
        if (!Array.isArray(content)) continue
        content.length
        for (const part of content) {
          if (!part) continue
          part.type
          part.text
          part.name
          part.state?.status
          part.state?.input
          part.state?.content
          part.state?.error
          part.state?.metadata
        }
      }
      live.title
      live.agent
      live.outcome
      live.model?.providerID
      live.model?.id
      live.model?.variant
      const directory = live.location?.directory
      if (directory) {
        store.location.model.list(live.location!)
        store.location.agent.list(live.location!)
      }
    }
    if (storeTimer !== undefined) return
    storeTimer = setTimeout(() => {
      storeTimer = undefined
      if (!panelDisposed) setStoreVersion((value) => value + 1)
    }, PANEL_STORE_THROTTLE_MS)
  })
  onCleanup(() => {
    panelDisposed = true
    if (storeTimer !== undefined) clearTimeout(storeTimer)
  })

  const panes = createMemo(() => {
    storeVersion()
    const store = data()
    const list = sessions()
    const hiddenMap = hidden()
    const verbose = gridSettings().verbose
    if (!store) return []
    return untrack(() =>
      list.map((info, index) => {
        const live = store.session.get(info.id) ?? info
        const messages = store.session.message.list(info.id)
        const running = store.session.status(info.id) === "running"
        const models = live.location ? store.location.model.list(live.location) : undefined
        const modelName = modelDisplayName(live.model, models)
        const agents = live.location ? store.location.agent.list(live.location) : undefined
        const agentName = agentDisplayName(live.agent, agents)
        return buildPaneModel({
          session: live,
          isMain: index === 0,
          running,
          messages,
          verbose,
          ...(modelName ? { modelName } : {}),
          ...(agentName ? { agentName } : {}),
          olderContentHidden: hiddenMap[info.id] === true,
        })
      }),
    )
  })

  return (
    <Grid
      panes={panes()}
      locale={ctx.locale.locale()}
      settings={gridSettings()}
      connection="connected"
      labels={labels()}
      loading={loading()}
      includeMain={false}
      textRenderer={NativeMarkdown}
      iconRenderer={NativeToolIcon}
    />
  )
}

export function SubagentGridPanel(props: { session: MountedSession }) {
  const ctx = usePlugin<typeof definition>()
  const [ids, setIds] = createSignal<PanelKey | undefined>()

  createKeyed(
    () => ({ serverId: props.session.server.id, sessionId: props.session.id }),
    (next) => setIds(() => next),
    { equals: (a, b) => a.serverId === b.serverId && a.sessionId === b.sessionId },
  )

  return (
    <Show when={ids()} keyed>
      {(current) => <PanelForIds ctx={ctx} ids={current} />}
    </Show>
  )
}
