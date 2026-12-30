import type { SessionInfo, SessionMessageInfo } from "@opencode/client/promise"
import { isContentEvent, isFamilyEvent } from "../shared/events"
import { discoverFamily } from "../shared/family"
import type { ConnectionState, PaneModel } from "../shared/types"
import {
  agentDisplayName,
  buildPaneModel,
  hasTurnBoundary,
  modelDisplayName,
  type AgentLike,
  type ModelLike,
} from "../shared/viewmodel"

export type AggregatorEvent = { type: string; data?: any }

export type AggregatorApi = {
  session: {
    get(input: { sessionID: string }, options?: { signal?: AbortSignal }): Promise<SessionInfo>
    list(
      input: { parentID: string; order?: "asc"; limit?: number; cursor?: string },
      options?: { signal?: AbortSignal },
    ): Promise<{ data: readonly SessionInfo[]; cursor: { next?: string | null } }>
    active(options?: { signal?: AbortSignal }): Promise<Record<string, unknown>>
  }
  message: {
    list(
      input: { sessionID: string; limit?: number; order?: "desc"; cursor?: string },
      options?: { signal?: AbortSignal },
    ): Promise<{ data: readonly SessionMessageInfo[]; cursor: { next?: string | null } }>
  }
  model?: {
    list(
      input?: { location?: { directory?: string } },
      options?: { signal?: AbortSignal },
    ): Promise<{ data: readonly ModelLike[] }>
  }
  agent?: {
    list(
      input?: { location?: { directory?: string } },
      options?: { signal?: AbortSignal },
    ): Promise<{ data: readonly AgentLike[] }>
  }
  event: { subscribe(options?: { signal?: AbortSignal }): AsyncIterable<AggregatorEvent> }
}

export type GridSnapshot = {
  connection: ConnectionState
  panes: readonly PaneModel[]
}

export type AggregatorOptions = {
  api: AggregatorApi
  rootID: string
  emit(state: GridSnapshot): void
  resolveApi?: () => AggregatorApi | undefined
  verbose?: boolean
  throttleMs?: number
  familyDebounceMs?: number
  reconnectMs?: number
  pageSize?: number
  maxMessagePages?: number
  schedule?: (fn: () => void, ms: number) => unknown
  cancelSchedule?: (handle: unknown) => void
}

export type Aggregator = { start(): Promise<void>; dispose(): void; setVerbose(verbose: boolean): void }

type TurnResult = {
  messages: SessionMessageInfo[]
  olderContentHidden: boolean
}

const MAX_CONCURRENCY = 6
const CATALOG_TTL_MS = 60_000
const MAX_LIVE_REASONING_CHARS = 16_000
const MAX_LIVE_TOOL_INPUT_CHARS = 8_000

type LiveToolInput = {
  name: string
  text: string
}

type LiveState = {
  reasoning: Map<string, string>
  toolInput: Map<string, Map<string, LiveToolInput>>
}

type PaneCacheEntry = {
  pane: PaneModel
  messages: readonly SessionMessageInfo[]
  liveVersion: number
  isMain: boolean
  running: boolean
  title: string | undefined
  agent: string | undefined
  modelProvider: string | undefined
  modelID: string | undefined
  modelVariant: string | undefined
  outcome: SessionInfo["outcome"]
  directory: string | undefined
  verbose: boolean
  modelName: string | undefined
  agentName: string | undefined
  olderHidden: boolean
}

export function createAggregator(options: AggregatorOptions): Aggregator {
  let api = options.api
  const rootID = options.rootID
  const throttleMs = options.throttleMs ?? 180
  const familyDebounceMs = options.familyDebounceMs ?? 150
  const reconnectMs = options.reconnectMs ?? 1500
  const pageSize = options.pageSize ?? 200
  const maxMessagePages = options.maxMessagePages ?? 5
  let verbose = options.verbose ?? false
  const schedule = options.schedule ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const cancelSchedule = options.cancelSchedule ?? ((handle: unknown) => clearTimeout(handle as any))

  let disposed = false
  let started = false
  let eventsActive = false
  let controller: AbortController | undefined
  let conn: ConnectionState = "waiting"
  let family: SessionInfo[] = []
  let running = new Set<string>()
  const messages = new Map<string, SessionMessageInfo[]>()
  const olderHidden = new Map<string, boolean>()
  const live = new Map<string, LiveState>()
  const liveVersion = new Map<string, number>()
  const paneCache = new Map<string, PaneCacheEntry>()
  const dirty = new Set<string>()
  let throttleHandle: unknown
  let familyHandle: unknown
  let reconnectHandle: unknown
  const inflightPane = new Map<string, Promise<void>>()
  const againPane = new Set<string>()
  let againFamily = false
  let inflightFamily: Promise<void> | undefined
  let inflightRefreshFamily: Promise<void> | undefined
  let familyChain: Promise<void> = Promise.resolve()
  let streamEpoch = 0
  let resyncFailures = 0
  const latestVersion = new Map<string, number>()
  const modelCatalog = new Map<string, readonly ModelLike[]>()
  const agentCatalog = new Map<string, readonly AgentLike[]>()
  const catalogSyncedAt = new Map<string, number>()
  let versionSeq = 0

  function enqueueFamily<T>(fn: () => Promise<T>): Promise<T> {
    const run = familyChain.then(fn, fn)
    familyChain = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  function isFamilySession(sessionID: string): boolean {
    return family.some((session) => session.id === sessionID)
  }

  function isNotFoundError(error: unknown): boolean {
    if (!error || typeof error !== "object") return false
    const record = error as {
      status?: unknown
      statusCode?: unknown
      code?: unknown
      _tag?: unknown
      message?: unknown
      name?: unknown
    }
    if (record.status === 404 || record.statusCode === 404 || record.code === 404) return true
    for (const value of [record._tag, record.name, record.message]) {
      if (typeof value === "string" && /(not[\s_-]?found|missing session|\b404\b)/i.test(value)) return true
    }
    return false
  }

  function bumpLive(sessionID: string): void {
    liveVersion.set(sessionID, (liveVersion.get(sessionID) ?? 0) + 1)
  }

  function pruneCatalogs(): void {
    const directories = new Set<string>()
    for (const session of family) {
      const directory = session.location?.directory
      if (typeof directory === "string" && directory) directories.add(directory)
    }
    for (const directory of [...modelCatalog.keys()]) if (!directories.has(directory)) modelCatalog.delete(directory)
    for (const directory of [...agentCatalog.keys()]) if (!directories.has(directory)) agentCatalog.delete(directory)
    for (const directory of [...catalogSyncedAt.keys()]) if (!directories.has(directory)) catalogSyncedAt.delete(directory)
  }

  async function syncModels(sessions: readonly SessionInfo[], signal?: AbortSignal): Promise<void> {
    const listModels = api.model?.list
    const listAgents = api.agent?.list
    if (!listModels && !listAgents) return
    const directories = new Set<string>()
    for (const session of sessions) {
      const directory = session.location?.directory
      if (typeof directory === "string" && directory) directories.add(directory)
    }
    const now = Date.now()
    const stale = [...directories].filter((directory) => {
      const syncedAt = catalogSyncedAt.get(directory)
      if (syncedAt === undefined || now - syncedAt >= CATALOG_TTL_MS) return true
      if (listModels && !modelCatalog.has(directory)) return true
      if (listAgents && !agentCatalog.has(directory)) return true
      return false
    })
    await Promise.all(
      stale.map(async (directory) => {
        const [models, agents] = await Promise.all([
          listModels
            ? listModels({ location: { directory } }, { signal }).catch(() => undefined)
            : Promise.resolve(undefined),
          listAgents
            ? listAgents({ location: { directory } }, { signal }).catch(() => undefined)
            : Promise.resolve(undefined),
        ])
        if (models?.data) modelCatalog.set(directory, models.data)
        if (agents?.data) agentCatalog.set(directory, agents.data)
        if (models?.data || agents?.data) catalogSyncedAt.set(directory, now)
      }),
    )
  }

  function refreshApi(): boolean {
    if (!options.resolveApi) return true
    const next = options.resolveApi()
    if (!next) return false
    api = next
    return true
  }

  function liveFor(sessionID: string): LiveState {
    let state = live.get(sessionID)
    if (!state) {
      state = { reasoning: new Map(), toolInput: new Map() }
      live.set(sessionID, state)
    }
    return state
  }

  function rememberMessages(sessionID: string, list: SessionMessageInfo[]): void {
    messages.set(sessionID, list)
    const state = live.get(sessionID)
    if (!state) return
    let changed = false
    const byID = new Map(list.map((message) => [message.id, message as any]))
    for (const messageID of [...state.reasoning.keys()]) {
      const message = byID.get(messageID)
      if (!message) {
        state.reasoning.delete(messageID)
        changed = true
        continue
      }
      const liveText = state.reasoning.get(messageID) ?? ""
      const content: readonly any[] = Array.isArray(message.content) ? message.content : []
      const persisted = content.some(
        (part) =>
          part?.type === "reasoning" &&
          part.time?.completed !== undefined &&
          typeof part.text === "string" &&
          part.text.length > 0 &&
          (part.text === liveText || liveText.length === 0),
      )
      if (persisted) {
        state.reasoning.delete(messageID)
        changed = true
      }
    }
    for (const [messageID, tools] of [...state.toolInput.entries()]) {
      const message = byID.get(messageID)
      if (!message) {
        state.toolInput.delete(messageID)
        changed = true
        continue
      }
      const content: readonly any[] = Array.isArray(message.content) ? message.content : []
      for (const [toolID, entry] of [...tools.entries()]) {
        const part = content.find((item) => item?.type === "tool" && item.id === toolID)
        if (!part) continue
        const status = part.state?.status
        if (status === "streaming") {
          const existing = typeof part.state.input === "string" ? part.state.input : ""
          if (existing && existing.length >= entry.text.length) {
            tools.delete(toolID)
            changed = true
          }
        } else if (status === "running" || status === "completed" || status === "error") {
          tools.delete(toolID)
          changed = true
        }
      }
      if (tools.size === 0) state.toolInput.delete(messageID)
    }
    if (state.reasoning.size === 0 && state.toolInput.size === 0) live.delete(sessionID)
    if (changed) bumpLive(sessionID)
  }

  function withLiveOverlay(sessionID: string, list: readonly SessionMessageInfo[]): readonly SessionMessageInfo[] {
    const state = live.get(sessionID)
    if (!state || (state.reasoning.size === 0 && state.toolInput.size === 0)) return list
    let changed = false
    const next = list.map((message) => {
      if (message.type !== "assistant") return message
      const liveReasoning = state.reasoning.get(message.id)
      const liveTools = state.toolInput.get(message.id)
      if (liveReasoning === undefined && !liveTools) return message
      const content = (message as { content?: readonly any[] }).content
      const parts: any[] = Array.isArray(content) ? content.slice() : []
      let messageChanged = false
      if (liveReasoning !== undefined) {
        let index = -1
        for (let i = parts.length - 1; i >= 0; i--) {
          const part = parts[i]
          if (part?.type === "reasoning" && part.time?.completed === undefined) {
            index = i
            break
          }
        }
        if (index !== -1) {
          const part = parts[index]
          const existing = typeof part.text === "string" ? part.text : ""
          const text = liveReasoning || existing
          if (text && text !== existing) {
            parts[index] = { ...part, text }
            messageChanged = true
          }
        } else if (liveReasoning) {
          parts.push({ type: "reasoning", text: liveReasoning, time: { created: 0 } })
          messageChanged = true
        }
      }
      if (liveTools) {
        for (const [toolID, entry] of liveTools) {
          let index = -1
          for (let i = parts.length - 1; i >= 0; i--) {
            const part = parts[i]
            if (part?.type === "tool" && part.id === toolID) {
              index = i
              break
            }
          }
          if (index === -1) {
            if (entry.text) {
              parts.push({
                type: "tool",
                id: toolID,
                name: entry.name || "tool",
                time: { created: 0 },
                state: { status: "streaming", input: entry.text },
              })
              messageChanged = true
            }
            continue
          }
          const part = parts[index]
          if (part.state?.status !== "streaming") continue
          const existing = typeof part.state.input === "string" ? part.state.input : ""
          const text = entry.text.length >= existing.length ? entry.text : existing
          if (!text || text === existing) continue
          parts[index] = { ...part, state: { ...part.state, input: text } }
          messageChanged = true
        }
      }
      if (!messageChanged) return message
      changed = true
      return { ...message, content: parts }
    })
    return changed ? next : list
  }

  function applyLiveEvent(sessionID: string, event: AggregatorEvent): void {
    const data = event.data ?? {}
    const messageID = typeof data.assistantMessageID === "string" ? data.assistantMessageID : undefined
    if (!messageID) return
    switch (event.type) {
      case "session.reasoning.started":
        liveFor(sessionID).reasoning.set(messageID, "")
        return
      case "session.reasoning.delta": {
        if (typeof data.delta !== "string") return
        const state = liveFor(sessionID)
        const next = (state.reasoning.get(messageID) ?? "") + data.delta
        state.reasoning.set(
          messageID,
          next.length > MAX_LIVE_REASONING_CHARS ? next.slice(0, MAX_LIVE_REASONING_CHARS) : next,
        )
        return
      }
      case "session.reasoning.ended": {
        const state = liveFor(sessionID)
        const raw = typeof data.text === "string" ? data.text : (state.reasoning.get(messageID) ?? "")
        state.reasoning.set(
          messageID,
          raw.length > MAX_LIVE_REASONING_CHARS ? raw.slice(0, MAX_LIVE_REASONING_CHARS) : raw,
        )
        return
      }
      case "session.tool.input.started": {
        if (typeof data.id !== "string") return
        const state = liveFor(sessionID)
        let tools = state.toolInput.get(messageID)
        if (!tools) {
          tools = new Map()
          state.toolInput.set(messageID, tools)
        }
        tools.set(data.id, { name: typeof data.name === "string" ? data.name : "tool", text: "" })
        return
      }
      case "session.tool.input.delta": {
        if (typeof data.id !== "string" || typeof data.delta !== "string") return
        const state = liveFor(sessionID)
        let tools = state.toolInput.get(messageID)
        if (!tools) {
          tools = new Map()
          state.toolInput.set(messageID, tools)
        }
        const entry = tools.get(data.id) ?? { name: "tool", text: "" }
        const next = entry.text + data.delta
        entry.text = next.length > MAX_LIVE_TOOL_INPUT_CHARS ? next.slice(0, MAX_LIVE_TOOL_INPUT_CHARS) : next
        tools.set(data.id, entry)
        return
      }
      case "session.tool.input.ended": {
        if (typeof data.id !== "string") return
        const state = liveFor(sessionID)
        let tools = state.toolInput.get(messageID)
        if (!tools) {
          tools = new Map()
          state.toolInput.set(messageID, tools)
        }
        const entry = tools.get(data.id) ?? { name: "tool", text: "" }
        if (typeof data.text === "string") {
          entry.text =
            data.text.length > MAX_LIVE_TOOL_INPUT_CHARS
              ? data.text.slice(0, MAX_LIVE_TOOL_INPUT_CHARS)
              : data.text
        }
        tools.set(data.id, entry)
      }
    }
  }

  function emitNow(): void {
    if (disposed) return
    const liveIds = new Set(family.map((session) => session.id))
    for (const id of [...paneCache.keys()]) if (!liveIds.has(id)) paneCache.delete(id)
    const panes = family.map((session, index) => {
      const directory = session.location?.directory
      const models = directory ? modelCatalog.get(directory) : undefined
      const agents = directory ? agentCatalog.get(directory) : undefined
      const modelName = modelDisplayName(session.model, models)
      const agentName = agentDisplayName(session.agent, agents)
      const isMain = index === 0
      const runningFlag = running.has(session.id)
      const older = olderHidden.get(session.id) ?? false
      const overlay = withLiveOverlay(session.id, messages.get(session.id) ?? [])
      const liveV = liveVersion.get(session.id) ?? 0
      const previous = paneCache.get(session.id)
      if (
        previous &&
        previous.messages === overlay &&
        previous.liveVersion === liveV &&
        previous.isMain === isMain &&
        previous.running === runningFlag &&
        previous.title === session.title &&
        previous.agent === session.agent &&
        previous.modelProvider === session.model?.providerID &&
        previous.modelID === session.model?.id &&
        previous.modelVariant === session.model?.variant &&
        previous.outcome === session.outcome &&
        previous.directory === directory &&
        previous.verbose === verbose &&
        previous.modelName === modelName &&
        previous.agentName === agentName &&
        previous.olderHidden === older
      ) {
        return previous.pane
      }
      const pane = buildPaneModel({
        session,
        isMain,
        running: runningFlag,
        messages: overlay,
        verbose,
        ...(modelName ? { modelName } : {}),
        ...(agentName ? { agentName } : {}),
        olderContentHidden: older,
      })
      paneCache.set(session.id, {
        pane,
        messages: overlay,
        liveVersion: liveV,
        isMain,
        running: runningFlag,
        title: session.title,
        agent: session.agent,
        modelProvider: session.model?.providerID,
        modelID: session.model?.id,
        modelVariant: session.model?.variant,
        outcome: session.outcome,
        directory,
        verbose,
        modelName,
        agentName,
        olderHidden: older,
      })
      return pane
    })
    options.emit({ connection: conn, panes })
  }

  async function fetchLatestTurn(sessionID: string, signal?: AbortSignal): Promise<TurnResult> {
    const collected: SessionMessageInfo[] = []
    let cursor: string | undefined
    let pages = 0
    let olderExists = false
    for (;;) {
      const input: { sessionID: string; limit: number; order?: "desc"; cursor?: string } = {
        sessionID,
        limit: 20,
      }
      // The server rejects cursor + order together; the cursor preserves the order chosen on the first page.
      if (pages === 0) input.order = "desc"
      if (cursor) input.cursor = cursor
      const page = await api.message.list(input, { signal })
      pages++
      for (const message of page.data) collected.push(message)
      const next = page.cursor?.next
      if (hasTurnBoundary(collected)) {
        olderExists = false
        break
      }
      if (!next) {
        olderExists = false
        break
      }
      if (pages >= maxMessagePages) {
        olderExists = true
        break
      }
      cursor = next
    }
    const ordered = collected.slice().reverse()
    return { messages: ordered, olderContentHidden: !hasTurnBoundary(collected) && olderExists }
  }

  async function fetchTurns(
    ids: readonly string[],
    signal?: AbortSignal,
  ): Promise<Map<string, TurnResult>> {
    const results = new Map<string, TurnResult>()
    if (ids.length === 0) return results
    let cursor = 0
    const workerCount = Math.min(MAX_CONCURRENCY, ids.length)
    const workers = Array.from({ length: workerCount }, async () => {
      for (;;) {
        const index = cursor++
        if (index >= ids.length) return
        const id = ids[index]!
        if (signal?.aborted) throw new Error("aborted")
        results.set(id, await fetchLatestTurn(id, signal))
      }
    })
    await Promise.all(workers)
    return results
  }

  function applyActive(active: Record<string, unknown> | undefined): void {
    running = new Set(Object.keys(active ?? {}))
  }

  function resetFamilyState(): void {
    family = []
    messages.clear()
    live.clear()
    liveVersion.clear()
    paneCache.clear()
    olderHidden.clear()
    latestVersion.clear()
    running.clear()
    dirty.clear()
    cancelThrottle()
    pruneCatalogs()
  }

  function pruneCaches(): void {
    const ids = new Set(family.map((session) => session.id))
    for (const id of [...messages.keys()]) if (!ids.has(id)) messages.delete(id)
    for (const id of [...live.keys()]) if (!ids.has(id)) live.delete(id)
    for (const id of [...liveVersion.keys()]) if (!ids.has(id)) liveVersion.delete(id)
    for (const id of [...paneCache.keys()]) if (!ids.has(id)) paneCache.delete(id)
    for (const id of [...olderHidden.keys()]) if (!ids.has(id)) olderHidden.delete(id)
    for (const id of [...latestVersion.keys()]) if (!ids.has(id)) latestVersion.delete(id)
    for (const id of [...running]) if (!ids.has(id)) running.delete(id)
    for (const id of [...dirty]) if (!ids.has(id)) dirty.delete(id)
    pruneCatalogs()
  }

  async function doResync(): Promise<void> {
    const signal = controller?.signal
    const epoch = streamEpoch
    try {
      const [nextFamily, active] = await Promise.all([
        discoverFamily(api as any, rootID, { signal, pageSize }),
        api.session.active({ signal }),
      ])
      if (disposed || epoch !== streamEpoch) return
      family = nextFamily as SessionInfo[]
      applyActive(active)
      pruneCaches()
      const snapshotVersion = versionSeq
      const ids = family.map((session) => session.id)
      const [turns] = await Promise.all([fetchTurns(ids, signal), syncModels(family, signal)])
      if (disposed || epoch !== streamEpoch) return
      for (const id of ids) {
        const turn = turns.get(id)
        if (!turn) continue
        if ((latestVersion.get(id) ?? 0) > snapshotVersion) continue
        rememberMessages(id, turn.messages)
        olderHidden.set(id, turn.olderContentHidden)
      }
      resyncFailures = 0
      conn = "connected"
      emitNow()
    } catch (error) {
      if (disposed || epoch !== streamEpoch) return
      resyncFailures++
      if (isNotFoundError(error)) conn = "unavailable"
      else if (resyncFailures >= 3 || !eventsActive || conn !== "connected") conn = "waiting"
      emitNow()
      scheduleReconnect()
    }
  }

  function resync(): Promise<void> {
    if (disposed) return Promise.resolve()
    if (inflightFamily) return inflightFamily
    let promise: Promise<void>
    promise = enqueueFamily(doResync).finally(() => {
      if (inflightFamily === promise) inflightFamily = undefined
    })
    inflightFamily = promise
    return promise
  }

  async function doRefreshPane(sessionID: string): Promise<void> {
    if (!isFamilySession(sessionID)) return
    const signal = controller?.signal
    const epoch = streamEpoch
    latestVersion.set(sessionID, ++versionSeq)
    try {
      const [info, turn] = await Promise.all([
        api.session.get({ sessionID }, { signal }),
        fetchLatestTurn(sessionID, signal),
      ])
      if (disposed || epoch !== streamEpoch) return
      const index = family.findIndex((session) => session.id === sessionID)
      if (index === -1) return
      family[index] = info
      rememberMessages(sessionID, turn.messages)
      olderHidden.set(sessionID, turn.olderContentHidden)
      const directory = info.location?.directory
      if (directory && !modelCatalog.has(directory)) await syncModels([info], signal)
      if (disposed || epoch !== streamEpoch) return
      emitNow()
    } catch (error) {
      if (disposed || epoch !== streamEpoch) return
      if (isNotFoundError(error)) {
        if (sessionID === rootID) {
          resetFamilyState()
          conn = "unavailable"
          emitNow()
          scheduleReconnect()
          return
        }
        scheduleFamily()
      }
      // Transient pane refresh errors are ignored; the stream lifecycle handles reconnects.
    }
  }

  function refreshPane(sessionID: string): Promise<void> {
    const existing = inflightPane.get(sessionID)
    if (existing) {
      againPane.add(sessionID)
      return existing
    }
    let promise: Promise<void>
    promise = doRefreshPane(sessionID).finally(() => {
      if (inflightPane.get(sessionID) === promise) inflightPane.delete(sessionID)
      if (againPane.delete(sessionID) && !disposed) schedulePane(sessionID)
    })
    inflightPane.set(sessionID, promise)
    return promise
  }

  function schedulePane(sessionID: string): void {
    if (disposed) return
    dirty.add(sessionID)
    if (throttleHandle !== undefined) return
    throttleHandle = schedule(() => {
      throttleHandle = undefined
      if (disposed) return
      const ids = [...dirty]
      dirty.clear()
      if (ids.length === 0) return
      void Promise.all(ids.map((id) => refreshPane(id)))
    }, throttleMs)
  }

  function cancelThrottle(): void {
    if (throttleHandle !== undefined) {
      cancelSchedule(throttleHandle)
      throttleHandle = undefined
    }
    dirty.clear()
  }

  async function doRefreshFamily(): Promise<void> {
    const signal = controller?.signal
    const epoch = streamEpoch
    try {
      const [nextFamily, active] = await Promise.all([
        discoverFamily(api as any, rootID, { signal, pageSize }),
        api.session.active({ signal }),
      ])
      if (disposed || epoch !== streamEpoch) return
      const previousIds = new Set(family.map((session) => session.id))
      const nextIds = new Set(nextFamily.map((session) => session.id))
      for (const id of previousIds) {
        if (nextIds.has(id)) continue
        messages.delete(id)
        live.delete(id)
        liveVersion.delete(id)
        paneCache.delete(id)
        olderHidden.delete(id)
        latestVersion.delete(id)
        running.delete(id)
        dirty.delete(id)
      }
      const added = nextFamily.filter((session) => !previousIds.has(session.id))
      family = nextFamily as SessionInfo[]
      applyActive(active)
      for (const id of [...running]) if (!nextIds.has(id)) running.delete(id)
      pruneCatalogs()
      const snapshotVersion = versionSeq
      const [turns] = await Promise.all([
        added.length > 0
          ? fetchTurns(
              added.map((session) => session.id),
              signal,
            )
          : Promise.resolve(new Map<string, TurnResult>()),
        syncModels(nextFamily as SessionInfo[], signal),
      ])
      if (disposed || epoch !== streamEpoch) return
      for (const session of added) {
        const turn = turns.get(session.id)
        if (!turn) continue
        if ((latestVersion.get(session.id) ?? 0) > snapshotVersion) continue
        rememberMessages(session.id, turn.messages)
        olderHidden.set(session.id, turn.olderContentHidden)
      }
      conn = "connected"
      resyncFailures = 0
      emitNow()
    } catch (error) {
      if (disposed || epoch !== streamEpoch) return
      if (isNotFoundError(error)) {
        resetFamilyState()
        conn = "unavailable"
        emitNow()
        scheduleReconnect()
      }
      // Other family reconciliation failures are retried on the next family event or reconnect.
    }
  }

  function refreshFamily(): Promise<void> {
    if (disposed) return Promise.resolve()
    if (inflightRefreshFamily) {
      againFamily = true
      return inflightRefreshFamily
    }
    let promise: Promise<void>
    promise = enqueueFamily(doRefreshFamily).finally(() => {
      if (inflightRefreshFamily === promise) inflightRefreshFamily = undefined
      if (againFamily) {
        againFamily = false
        if (!disposed) scheduleFamily()
      }
    })
    inflightRefreshFamily = promise
    return promise
  }

  function scheduleFamily(): void {
    if (disposed) return
    if (familyHandle !== undefined) cancelSchedule(familyHandle)
    familyHandle = schedule(() => {
      familyHandle = undefined
      if (disposed) return
      void refreshFamily()
    }, familyDebounceMs)
  }

  function scheduleReconnect(): void {
    if (disposed || reconnectHandle !== undefined) return
    reconnectHandle = schedule(() => {
      reconnectHandle = undefined
      if (disposed) return
      if (!refreshApi()) {
        conn = "unavailable"
        emitNow()
        scheduleReconnect()
        return
      }
      void runEvents()
      void resync().catch(() => {})
    }, reconnectMs)
  }

  function handleEvent(event: AggregatorEvent): void {
    if (disposed) return
    const type = event?.type
    if (typeof type !== "string") return
    const data = event.data ?? {}
    const sessionID: string | undefined =
      typeof data.sessionID === "string"
        ? data.sessionID
        : typeof data.id === "string"
          ? data.id
          : undefined

    if (type === "server.connected") {
      void resync()
      return
    }
    if (isFamilyEvent(type)) {
      scheduleFamily()
      return
    }
    if (type === "session.execution.started") {
      if (sessionID && isFamilySession(sessionID)) {
        running.add(sessionID)
        schedulePane(sessionID)
      }
      return
    }
    if (
      type === "session.execution.succeeded" ||
      type === "session.execution.failed" ||
      type === "session.execution.interrupted"
    ) {
      if (sessionID && isFamilySession(sessionID)) {
        running.delete(sessionID)
        schedulePane(sessionID)
      }
      return
    }
    if (type === "session.status") {
      if (sessionID && isFamilySession(sessionID)) {
        if (data.status?.type === "idle") running.delete(sessionID)
        else running.add(sessionID)
        schedulePane(sessionID)
      }
      return
    }
    if (type === "session.idle") {
      if (sessionID && isFamilySession(sessionID)) {
        running.delete(sessionID)
        schedulePane(sessionID)
      }
      return
    }
    if (
      isContentEvent(type) ||
      type === "session.synthetic" ||
      type === "session.skill.activated"
    ) {
      if (sessionID && isFamilySession(sessionID)) {
        applyLiveEvent(sessionID, event)
        bumpLive(sessionID)
        schedulePane(sessionID)
      }
    }
  }

  async function runEvents(): Promise<void> {
    if (disposed || eventsActive) return
    eventsActive = true
    const local = new AbortController()
    controller = local
    try {
      for await (const event of api.event.subscribe({ signal: local.signal })) {
        if (disposed || local.signal.aborted) break
        handleEvent(event)
      }
    } catch {
      // The stream ended with an error; fall through to waiting + reconnect.
    } finally {
      eventsActive = false
      if (controller === local) controller = undefined
      try {
        local.abort()
      } catch {
        // ignore abort errors
      }
    }
    if (disposed) return
    streamEpoch++
    cancelThrottle()
    family = []
    messages.clear()
    live.clear()
    liveVersion.clear()
    paneCache.clear()
    olderHidden.clear()
    running.clear()
    dirty.clear()
    latestVersion.clear()
    conn = "waiting"
    emitNow()
    scheduleReconnect()
  }

  async function start(): Promise<void> {
    if (disposed || started) return
    started = true
    void runEvents()
    await resync()
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    try {
      controller?.abort()
    } catch {
      // ignore abort errors
    }
    controller = undefined
    if (throttleHandle !== undefined) {
      cancelSchedule(throttleHandle)
      throttleHandle = undefined
    }
    if (familyHandle !== undefined) {
      cancelSchedule(familyHandle)
      familyHandle = undefined
    }
    if (reconnectHandle !== undefined) {
      cancelSchedule(reconnectHandle)
      reconnectHandle = undefined
    }
    dirty.clear()
    live.clear()
    liveVersion.clear()
    paneCache.clear()
    streamEpoch++
    inflightPane.clear()
    againPane.clear()
    againFamily = false
    latestVersion.clear()
    modelCatalog.clear()
    agentCatalog.clear()
    catalogSyncedAt.clear()
    inflightFamily = undefined
    inflightRefreshFamily = undefined
  }

  function setVerbose(next: boolean): void {
    if (disposed || next === verbose) return
    verbose = next
    emitNow()
  }

  return { start, dispose, setVerbose }
}
