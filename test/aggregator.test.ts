import { expect, test } from "bun:test"
import type { AggregatorApi, AggregatorEvent, GridSnapshot } from "../src/main/aggregator"
import { createAggregator } from "../src/main/aggregator"

async function flush(rounds = 60): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve()
}

function makeScheduler() {
  let now = 0
  let nextId = 1
  const timers = new Map<number, { at: number; fn: () => void }>()
  return {
    schedule: (fn: () => void, ms: number) => {
      const id = nextId++
      timers.set(id, { at: now + Math.max(0, ms), fn })
      return id
    },
    cancelSchedule: (handle: unknown) => {
      timers.delete(handle as number)
    },
    advance(ms: number) {
      const target = now + ms
      for (;;) {
        let bestId: number | undefined
        let bestAt = Number.POSITIVE_INFINITY
        for (const [id, timer] of timers) {
          if (timer.at <= target && timer.at < bestAt) {
            bestAt = timer.at
            bestId = id
          }
        }
        if (bestId === undefined) break
        const timer = timers.get(bestId)!
        timers.delete(bestId)
        now = timer.at
        timer.fn()
      }
      now = target
    },
    pending: () => timers.size,
  }
}

type FakeSubscriber = {
  queue: Array<{ event?: AggregatorEvent; error?: unknown }>
  waiter?: { resolve: (value: any) => void; reject: (error: any) => void }
  closed: boolean
  signal?: AbortSignal
}

function createFakeServer(initial: {
  sessions: any[]
  active: Record<string, unknown>
  messages: Record<string, any[]>
}) {
  const sessions: any[] = initial.sessions.map((s) => ({ ...s, time: { ...s.time } }))
  let active: Record<string, unknown> = { ...initial.active }
  const messagesBySession: Record<string, any[]> = {}
  for (const [key, value] of Object.entries(initial.messages)) messagesBySession[key] = value.slice()

  const listCalls: any[] = []
  const messageListCalls: any[] = []
  const getCalls: string[] = []
  const subscribeSignals: AbortSignal[] = []
  const subscribers: FakeSubscriber[] = []

  function finish(sub: FakeSubscriber) {
    sub.closed = true
    if (sub.waiter) {
      const waiter = sub.waiter
      sub.waiter = undefined
      waiter.resolve({ value: undefined, done: true })
    }
  }

  function emit(event: AggregatorEvent) {
    const sub = [...subscribers].reverse().find((candidate) => !candidate.closed)
    if (!sub) return
    if (sub.waiter) {
      const waiter = sub.waiter
      sub.waiter = undefined
      waiter.resolve({ value: event, done: false })
    } else {
      sub.queue.push({ event })
    }
  }

  function fail(error: unknown) {
    const sub = [...subscribers].reverse().find((candidate) => !candidate.closed)
    if (!sub) return
    if (sub.waiter) {
      const waiter = sub.waiter
      sub.waiter = undefined
      sub.closed = true
      waiter.reject(error)
    } else {
      sub.queue.push({ error })
    }
  }

  const api: AggregatorApi = {
    session: {
      async get(input, options) {
        if (options?.signal?.aborted) throw new Error("aborted")
        getCalls.push(input.sessionID)
        const found = sessions.find((s) => s.id === input.sessionID)
        if (!found) throw new Error(`missing session: ${input.sessionID}`)
        return { ...found, time: { ...found.time } } as any
      },
      async list(input, options) {
        if (options?.signal?.aborted) throw new Error("aborted")
        listCalls.push({ ...input })
        const children = sessions
          .filter((s) => s.parentID === input.parentID)
          .slice()
          .sort((a, b) => (input.order === "asc" ? a.time.created - b.time.created : b.time.created - a.time.created))
        const start = input.cursor ? Number(input.cursor) : 0
        const limit = input.limit ?? 50
        const page = children.slice(start, start + limit)
        const next = start + page.length < children.length ? String(start + page.length) : null
        return { data: page as any, cursor: { next } }
      },
      async active(options) {
        if (options?.signal?.aborted) throw new Error("aborted")
        return { ...active }
      },
    },
    message: {
      async list(input, options) {
        if (options?.signal?.aborted) throw new Error("aborted")
        messageListCalls.push({ ...input })
        const all = (messagesBySession[input.sessionID] ?? []).slice().reverse()
        const start = input.cursor ? Number(input.cursor) : 0
        const limit = input.limit ?? 20
        const page = all.slice(start, start + limit)
        const next = start + page.length < all.length ? String(start + page.length) : null
        return { data: page as any, cursor: { next } }
      },
    },
    event: {
      subscribe(options) {
        const signal = options?.signal
        if (signal) subscribeSignals.push(signal)
        const sub: FakeSubscriber = { queue: [], closed: false, signal }
        subscribers.push(sub)
        if (signal) {
          signal.addEventListener("abort", () => finish(sub))
        }
        return {
          [Symbol.asyncIterator]() {
            return {
              next(): Promise<any> {
                if (sub.queue.length > 0) {
                  const item = sub.queue.shift()!
                  if (item.error !== undefined) {
                    sub.closed = true
                    return Promise.reject(item.error)
                  }
                  return Promise.resolve({ value: item.event, done: false })
                }
                if (sub.closed) return Promise.resolve({ value: undefined, done: true })
                return new Promise((resolve, reject) => {
                  sub.waiter = { resolve, reject }
                })
              },
              return(): Promise<any> {
                finish(sub)
                return Promise.resolve({ value: undefined, done: true })
              },
            }
          },
        }
      },
    },
  }

  return {
    api,
    listCalls,
    messageListCalls,
    getCalls,
    subscribeSignals,
    subscriberCount: () => subscribers.length,
    emit,
    fail,
    setMessages(sessionID: string, messages: any[]) {
      messagesBySession[sessionID] = messages.slice()
    },
    setOutcome(sessionID: string, outcome: "succeeded" | "failed" | "interrupted" | undefined) {
      const found = sessions.find((s) => s.id === sessionID)
      if (found) found.outcome = outcome
    },
    addSession(session: any) {
      sessions.push({ ...session, time: { ...session.time } })
    },
    archiveSession(sessionID: string) {
      const found = sessions.find((s) => s.id === sessionID)
      if (found) found.time = { ...found.time, archived: Date.now() }
    },
    removeSession(sessionID: string) {
      const index = sessions.findIndex((s) => s.id === sessionID)
      if (index !== -1) sessions.splice(index, 1)
    },
    setActive(next: Record<string, unknown>) {
      active = { ...next }
    },
  }
}

const user = (id: string, created = 1) => ({
  id,
  type: "user",
  time: { created },
  text: "prompt",
})

const assistant = (id: string, content: any[], created = 2) => ({
  id,
  type: "assistant",
  agent: "agent",
  time: { created },
  content,
})

function baseFixture() {
  const sessions = [
    { id: "root", agent: "main", title: "Main Session", time: { created: 1 }, outcome: "succeeded" },
    { id: "child-a", parentID: "root", agent: "coder", title: "Child A", time: { created: 2 } },
    { id: "child-b", parentID: "root", agent: "tester", title: "Child B", time: { created: 3 }, outcome: "failed" },
    { id: "grand", parentID: "child-a", agent: "helper", title: "Grandchild", time: { created: 4 } },
    { id: "archived", parentID: "root", agent: "old", title: "Archived", time: { created: 5, archived: 99 } },
  ]
  const messages = {
    root: [
      user("u-root"),
      assistant("a-root", [
        { type: "text", text: "root says hi" },
        { type: "tool", name: "read", state: { status: "completed" } },
      ]),
    ],
    "child-a": [
      user("u-a"),
      assistant("a-a", [
        { type: "text", text: "child a text" },
        { type: "tool", name: "bash", state: { status: "error" } },
      ]),
    ],
    "child-b": [user("u-b"), assistant("a-b", [{ type: "text", text: "failed output" }])],
    grand: [user("u-g"), assistant("a-g", [{ type: "text", text: "grand output" }])],
    archived: [user("u-arch"), assistant("a-arch", [{ type: "text", text: "archived output" }])],
  }
  return { sessions, active: { root: "busy" }, messages }
}

function setup(options?: {
  throttleMs?: number
  familyDebounceMs?: number
  reconnectMs?: number
  fixture?: ReturnType<typeof baseFixture>
  verbose?: boolean
}) {
  const sched = makeScheduler()
  const fake = createFakeServer(options?.fixture ?? baseFixture())
  const states: GridSnapshot[] = []
  const aggregator = createAggregator({
    api: fake.api,
    rootID: "root",
    emit: (state) => states.push(state),
    verbose: options?.verbose,
    throttleMs: options?.throttleMs ?? 180,
    familyDebounceMs: options?.familyDebounceMs ?? 150,
    reconnectMs: options?.reconnectMs ?? 1500,
    schedule: sched.schedule,
    cancelSchedule: sched.cancelSchedule,
  })
  return { sched, fake, states, aggregator, last: () => states[states.length - 1]! }
}

test("aggregator: initial snapshot includes nested family, statuses, tools, and order=desc page requests", async () => {
  const { fake, states, aggregator, last } = setup()
  await aggregator.start()
  await flush()

  const state = last()
  expect(state.connection).toBe("connected")
  expect(state.panes.map((pane) => pane.sessionID)).toEqual(["root", "child-a", "child-b", "grand"])
  expect(state.panes.map((pane) => pane.isMain)).toEqual([true, false, false, false])
  expect(state.panes[0]!.status).toBe("running")
  expect(state.panes[1]!.status).toBe("idle")
  expect(state.panes[2]!.status).toBe("error")
  expect(state.panes[3]!.status).toBe("idle")

  const rootPane = state.panes[0]!
  expect(rootPane.agent).toBe("Main")
  expect(rootPane.title).toBe("Main Session")
  expect(rootPane.items.some((item) => item.kind === "text" && item.text === "root says hi")).toBe(true)
  expect(
    rootPane.items.some((item) => item.kind === "tool" && item.name === "read" && item.status === "completed"),
  ).toBe(true)

  const childAPane = state.panes[1]!
  expect(childAPane.items.some((item) => item.kind === "tool" && item.status === "error")).toBe(true)

  const rootCall = fake.messageListCalls.find((call) => call.sessionID === "root")
  expect(rootCall?.order).toBe("desc")
  expect(fake.messageListCalls.some((call) => call.sessionID === "archived")).toBe(false)
  expect(states.length).toBeGreaterThan(0)

  aggregator.dispose()
})

test("aggregator: burst of deltas coalesces into one trailing refresh and status transitions surface", async () => {
  const { sched, fake, states, aggregator, last } = setup()
  await aggregator.start()
  await flush()

  const callsFor = (id: string) => fake.messageListCalls.filter((call) => call.sessionID === id).length
  const before = callsFor("child-a")

  fake.setMessages("child-a", [user("u-a"), assistant("a-a", [{ type: "text", text: "final answer" }])])
  for (let i = 0; i < 25; i++) {
    fake.emit({ type: "session.text.delta", data: { sessionID: "child-a", delta: `delta-${i}` } })
  }
  await flush()
  expect(callsFor("child-a")).toBe(before)

  sched.advance(180)
  await flush()
  expect(callsFor("child-a")).toBe(before + 1)

  const pane = last().panes.find((p) => p.sessionID === "child-a")!
  const texts = pane.items.filter((item) => item.kind === "text").map((item) => (item as any).text)
  expect(texts).toEqual(["final answer"])
  expect(last().panes).toHaveLength(4)

  fake.setOutcome("child-a", "failed")
  fake.emit({ type: "session.execution.failed", data: { sessionID: "child-a" } })
  await flush()
  sched.advance(180)
  await flush()
  expect(last().panes.find((p) => p.sessionID === "child-a")!.status).toBe("error")

  fake.emit({ type: "session.execution.started", data: { sessionID: "child-a" } })
  await flush()
  sched.advance(180)
  await flush()
  expect(last().panes.find((p) => p.sessionID === "child-a")!.status).toBe("running")

  fake.setOutcome("child-a", "succeeded")
  fake.emit({ type: "session.execution.succeeded", data: { sessionID: "child-a" } })
  await flush()
  sched.advance(180)
  await flush()
  expect(last().panes.find((p) => p.sessionID === "child-a")!.status).toBe("idle")
  expect(states.length).toBeGreaterThan(0)

  aggregator.dispose()
})

test("aggregator: family events debounce and reconcile added/archived sessions", async () => {
  const { sched, fake, aggregator, last } = setup()
  await aggregator.start()
  await flush()

  const initialIds = ["root", "child-a", "child-b", "grand"]
  expect(last().panes.map((p) => p.sessionID)).toEqual(initialIds)

  fake.addSession({ id: "new-child", parentID: "root", agent: "worker", title: "New Child", time: { created: 6 } })
  fake.setMessages("new-child", [user("u-new"), assistant("a-new", [{ type: "text", text: "new output" }])])

  fake.emit({ type: "session.created", data: { sessionID: "new-child" } })
  fake.emit({ type: "session.renamed", data: { sessionID: "new-child" } })
  await flush()
  expect(last().panes.map((p) => p.sessionID)).toEqual(initialIds)

  sched.advance(150)
  await flush()
  expect(last().panes.map((p) => p.sessionID)).toEqual([...initialIds, "new-child"])
  const newPane = last().panes.find((p) => p.sessionID === "new-child")!
  expect(newPane.items.some((item) => item.kind === "text" && item.text === "new output")).toBe(true)

  fake.archiveSession("new-child")
  fake.emit({ type: "session.archived", data: { sessionID: "new-child" } })
  await flush()
  sched.advance(150)
  await flush()
  expect(last().panes.map((p) => p.sessionID)).toEqual(initialIds)

  aggregator.dispose()
})

test("aggregator: stream failure emits waiting, reconnects, and resnapshots without duplicates", async () => {
  const { sched, fake, states, aggregator, last } = setup()
  await aggregator.start()
  await flush()

  expect(last().connection).toBe("connected")
  expect(fake.subscriberCount()).toBe(1)
  expect(
    last()
      .panes.find((p) => p.sessionID === "child-a")!
      .items.filter((item) => item.kind === "text")
      .map((item) => (item as any).text),
  ).toEqual(["child a text"])

  fake.setMessages("child-a", [user("u-a"), assistant("a-a", [{ type: "text", text: "fresh text" }])])
  fake.emit({ type: "session.text.delta", data: { sessionID: "child-a", delta: "x" } })
  fake.fail(new Error("connection lost"))
  await flush()

  expect(last().connection).toBe("waiting")
  const waitingIndex = states.findIndex((state) => state.connection === "connected")
  expect(waitingIndex).toBeGreaterThanOrEqual(0)
  const lastWaiting = states.map((s) => s.connection).lastIndexOf("waiting")
  expect(lastWaiting).toBeGreaterThan(waitingIndex)

  sched.advance(1500)
  await flush()

  expect(fake.subscriberCount()).toBe(2)
  expect(last().connection).toBe("connected")
  const childPane = last().panes.find((p) => p.sessionID === "child-a")!
  const texts = childPane.items.filter((item) => item.kind === "text").map((item) => (item as any).text)
  expect(texts).toEqual(["fresh text"])
  expect(last().panes.map((p) => p.sessionID)).toEqual(["root", "child-a", "child-b", "grand"])

  aggregator.dispose()
})

test("aggregator: dispose aborts the subscription and prevents further emissions", async () => {
  const { sched, fake, states, aggregator } = setup()
  await aggregator.start()
  await flush()

  const signal = fake.subscribeSignals[0]!
  expect(signal.aborted).toBe(false)
  const count = states.length

  aggregator.dispose()
  expect(signal.aborted).toBe(true)

  sched.advance(5000)
  await flush()
  fake.emit({ type: "session.text.delta", data: { sessionID: "root", delta: "late" } })
  fake.emit({ type: "session.created", data: { sessionID: "root" } })
  sched.advance(5000)
  await flush()

  expect(states.length).toBe(count)
})

test("aggregator: olderContentHidden only when turn boundary not found and more pages remain", async () => {
  const fixture = baseFixture()
  fixture.sessions.push(
    { id: "long", parentID: "root", agent: "writer", title: "Long", time: { created: 6 } },
    { id: "short", parentID: "root", agent: "writer", title: "Short", time: { created: 7 } },
  )
  const messages = fixture.messages as Record<string, any[]>
  messages.long = Array.from({ length: 120 }, (_, i) => assistant(`l${i}`, [{ type: "text", text: `m${i}` }], i + 1))
  messages.short = [assistant("s0", [{ type: "text", text: "only" }], 1)]
  const { aggregator, last } = setup({ fixture })
  await aggregator.start()
  await flush()

  const panes = last().panes
  expect(panes.find((p) => p.sessionID === "long")!.olderContentHidden).toBe(true)
  expect(panes.find((p) => p.sessionID === "short")!.olderContentHidden).toBe(false)
  aggregator.dispose()
})

test("aggregator: event during in-flight pane refresh triggers a trailing refresh", async () => {
  const { sched, fake, aggregator, last } = setup()
  await aggregator.start()
  await flush()

  const original = fake.api.message.list
  let release: (() => void) | undefined
  let delayed = false
  ;(fake.api as any).message.list = async (input: any, options?: any) => {
    if (!delayed && input.sessionID === "child-a") {
      delayed = true
      const snapshot = await original(input, options)
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return snapshot
    }
    return original(input, options)
  }

  fake.setMessages("child-a", [user("u-a"), assistant("a-a", [{ type: "text", text: "v1" }])])
  fake.emit({ type: "session.text.delta", data: { sessionID: "child-a", delta: "x" } })
  await flush()
  sched.advance(200)
  await flush()
  expect(delayed).toBe(true)
  expect(release).toBeDefined()

  fake.setMessages("child-a", [user("u-a"), assistant("a-a", [{ type: "text", text: "v2" }])])
  fake.emit({ type: "session.text.delta", data: { sessionID: "child-a", delta: "y" } })
  await flush()
  sched.advance(200)
  await flush()

  release!()
  await flush(140)
  sched.advance(200)
  await flush(140)

  const pane = last().panes.find((p) => p.sessionID === "child-a")!
  expect(pane.items.some((item) => item.kind === "text" && item.text === "v2")).toBe(true)
  aggregator.dispose()
})

test("aggregator: delayed snapshot does not overwrite a newer pane refresh", async () => {
  const sched = makeScheduler()
  const fake = createFakeServer(baseFixture())
  const states: GridSnapshot[] = []
  const original = fake.api.message.list
  let releaseRoot: (() => void) | undefined
  let delayedRoot = false
  ;(fake.api as any).message.list = async (input: any, options?: any) => {
    if (!delayedRoot && input.sessionID === "root") {
      delayedRoot = true
      const snapshot = await original(input, options)
      await new Promise<void>((resolve) => {
        releaseRoot = resolve
      })
      return snapshot
    }
    return original(input, options)
  }
  const aggregator = createAggregator({
    api: fake.api,
    rootID: "root",
    emit: (state) => states.push(state),
    throttleMs: 180,
    familyDebounceMs: 150,
    reconnectMs: 1500,
    schedule: sched.schedule,
    cancelSchedule: sched.cancelSchedule,
  })
  const start = aggregator.start()
  await flush()
  expect(delayedRoot).toBe(true)

  fake.setMessages("child-a", [user("u-a"), assistant("a-a", [{ type: "text", text: "newer" }])])
  fake.emit({ type: "session.text.delta", data: { sessionID: "child-a", delta: "x" } })
  await flush()
  sched.advance(200)
  await flush(140)

  releaseRoot!()
  await start
  await flush(140)
  const state = states[states.length - 1]!
  const childA = state.panes.find((p) => p.sessionID === "child-a")!
  expect(childA.items.some((item) => item.kind === "text" && item.text === "newer")).toBe(true)
  aggregator.dispose()
})

test("aggregator: missing endpoint on reconnect shows unavailable and recovers", async () => {
  const sched = makeScheduler()
  const fake = createFakeServer(baseFixture())
  const states: GridSnapshot[] = []
  let available = true
  const aggregator = createAggregator({
    api: fake.api,
    rootID: "root",
    emit: (state) => states.push(state),
    resolveApi: () => (available ? fake.api : undefined),
    reconnectMs: 100,
    schedule: sched.schedule,
    cancelSchedule: sched.cancelSchedule,
  })
  await aggregator.start()
  await flush()
  expect(states[states.length - 1]!.connection).toBe("connected")

  fake.fail(new Error("boom"))
  await flush()
  expect(states[states.length - 1]!.connection).toBe("waiting")
  expect(states[states.length - 1]!.panes).toEqual([])

  available = false
  sched.advance(100)
  await flush()
  expect(states[states.length - 1]!.connection).toBe("unavailable")

  available = true
  sched.advance(100)
  await flush(140)
  expect(states[states.length - 1]!.connection).toBe("connected")
  expect(states[states.length - 1]!.panes.length).toBe(4)
  aggregator.dispose()
})

test("aggregator: resolves model display names from the model catalog", async () => {
  const fixture = baseFixture()
  ;(fixture.sessions[0] as any).model = { id: "m1", providerID: "p" }
  ;(fixture.sessions[0] as any).location = { directory: "/work" }
  const { fake, aggregator, last } = setup({ fixture })
  ;(fake.api as any).model = {
    list: async () => ({
      data: [{ id: "m1", modelID: "m1", providerID: "p", name: "Model One" }],
    }),
  }
  ;(fake.api as any).agent = {
    list: async () => ({
      data: [{ id: "main", name: "Main Agent" }],
    }),
  }
  await aggregator.start()
  await flush()
  expect(last().panes[0]!.model).toBe("Model One")
  expect(last().panes[0]!.agent).toBe("Main Agent")
  aggregator.dispose()
})

test("aggregator: verbose mode overlays live reasoning and streaming tool input from events", async () => {
  const fixture = baseFixture()
  fixture.messages["child-a"] = [
    user("u-a"),
    assistant("a-a", [
      { type: "reasoning", text: "", time: { created: 1 } },
      {
        type: "tool",
        id: "call-1",
        name: "shell",
        time: { created: 1 },
        state: { status: "streaming", input: "" },
      },
    ]),
  ]
  const { sched, fake, states, aggregator, last } = setup({ fixture, verbose: true })
  await aggregator.start()
  await flush()

  const initial = last().panes.find((pane) => pane.sessionID === "child-a")!
  expect(initial.items.some((item) => item.kind === "reasoning")).toBe(false)

  fake.emit({ type: "session.reasoning.started", data: { sessionID: "child-a", assistantMessageID: "a-a", ordinal: 0 } })
  fake.emit({
    type: "session.reasoning.delta",
    data: { sessionID: "child-a", assistantMessageID: "a-a", ordinal: 0, delta: "Thinking " },
  })
  fake.emit({
    type: "session.reasoning.delta",
    data: { sessionID: "child-a", assistantMessageID: "a-a", ordinal: 0, delta: "live" },
  })
  fake.emit({
    type: "session.tool.input.started",
    data: { sessionID: "child-a", assistantMessageID: "a-a", id: "call-1", name: "shell" },
  })
  fake.emit({
    type: "session.tool.input.delta",
    data: { sessionID: "child-a", assistantMessageID: "a-a", id: "call-1", delta: '{"command":"ec' },
  })
  fake.emit({
    type: "session.tool.input.delta",
    data: { sessionID: "child-a", assistantMessageID: "a-a", id: "call-1", delta: 'ho hi"}' },
  })
  await flush()
  sched.advance(180)
  await flush()

  const live = last().panes.find((pane) => pane.sessionID === "child-a")!
  expect(live.items.find((item) => item.kind === "reasoning")).toEqual({
    kind: "reasoning",
    id: "a-a:0",
    text: "Thinking live",
  })
  const liveTool = live.items.find((item) => item.kind === "tool")!
  expect(liveTool.kind === "tool" && liveTool.detail).toBe('{"command":"echo hi"}')
  expect(liveTool.kind === "tool" && liveTool.input).toBe('{"command":"echo hi"}')

  fake.setMessages("child-a", [
    user("u-a"),
    assistant("a-a", [
      { type: "reasoning", text: "Thinking live", time: { created: 1, completed: 2 } },
      {
        type: "tool",
        id: "call-1",
        name: "shell",
        time: { created: 1 },
        state: {
          status: "completed",
          input: { command: "echo hi" },
          content: [{ type: "text", text: "hi\n" }],
        },
      },
    ]),
  ])
  fake.emit({
    type: "session.reasoning.ended",
    data: { sessionID: "child-a", assistantMessageID: "a-a", ordinal: 0, text: "Thinking live" },
  })
  fake.emit({
    type: "session.tool.input.ended",
    data: { sessionID: "child-a", assistantMessageID: "a-a", id: "call-1", text: '{"command":"echo hi"}' },
  })
  fake.emit({
    type: "session.tool.success",
    data: {
      sessionID: "child-a",
      assistantMessageID: "a-a",
      id: "call-1",
      content: [{ type: "text", text: "hi\n" }],
      metadata: { exit: 0 },
      executed: true,
    },
  })
  await flush()
  sched.advance(180)
  await flush()

  const done = last().panes.find((pane) => pane.sessionID === "child-a")!
  expect(done.items.filter((item) => item.kind === "reasoning")).toEqual([
    { kind: "reasoning", id: "a-a:0", text: "Thinking live" },
  ])
  const doneTool = done.items.find((item) => item.kind === "tool")!
  expect(doneTool.kind === "tool" && doneTool.output).toBe("hi")
  expect(states.length).toBeGreaterThan(0)
  aggregator.dispose()
})

test("aggregator: unchanged panes keep the same model reference across a single-pane refresh", async () => {
  const { sched, fake, states, aggregator, last } = setup()
  await aggregator.start()
  await flush()

  const before = last()
  const rootBefore = before.panes.find((pane) => pane.sessionID === "root")!
  const childBefore = before.panes.find((pane) => pane.sessionID === "child-a")!

  fake.setMessages("child-a", [user("u-a"), assistant("a-a", [{ type: "text", text: "updated" }])])
  fake.emit({ type: "session.text.delta", data: { sessionID: "child-a", delta: "x" } })
  await flush()
  states.length = 0
  sched.advance(180)
  await flush()
  const after = last()
  const rootAfter = after.panes.find((pane) => pane.sessionID === "root")!
  const childAfter = after.panes.find((pane) => pane.sessionID === "child-a")!
  expect(rootAfter).toBe(rootBefore)
  expect(childAfter.items.some((item) => item.kind === "text" && item.text === "updated")).toBe(true)
  expect(childBefore).not.toBe(childAfter)
  aggregator.dispose()
})

test("aggregator: missing root session turns into unavailable instead of waiting forever", async () => {
  const fixture = { sessions: [], active: {}, messages: {} }
  const { fake, aggregator, last } = setup({ fixture })
  await aggregator.start()
  await flush()
  expect(last().connection).toBe("unavailable")
  expect(last().panes).toEqual([])
  aggregator.dispose()
})

test("aggregator: deleted root turns unavailable and recovers when the root returns", async () => {
  const fixture = baseFixture()
  const rootSession = fixture.sessions[0]!
  const { sched, fake, aggregator, last } = setup({ fixture })
  await aggregator.start()
  await flush()
  expect(last().connection).toBe("connected")
  expect(last().panes.length).toBeGreaterThan(0)

  fake.removeSession("root")
  fake.emit({ type: "session.deleted", data: { sessionID: "root" } })
  await flush()
  sched.advance(150)
  await flush()
  expect(last().connection).toBe("unavailable")
  expect(last().panes).toEqual([])

  fake.addSession(rootSession)
  fake.emit({ type: "session.created", data: { sessionID: "root" } })
  await flush()
  sched.advance(150)
  await flush()
  expect(last().connection).toBe("connected")
  expect(last().panes.map((pane) => pane.sessionID)).toContain("root")
  aggregator.dispose()
})

test("aggregator: events for sessions outside the family are ignored", async () => {
  const { sched, fake, aggregator, last } = setup()
  await aggregator.start()
  await flush()
  const beforeCalls = fake.messageListCalls.length
  fake.emit({ type: "session.text.delta", data: { sessionID: "foreign", delta: "x" } })
  fake.emit({ type: "session.execution.started", data: { sessionID: "foreign" } })
  fake.emit({ type: "session.status", data: { sessionID: "foreign", status: { type: "busy" } } })
  await flush()
  sched.advance(180)
  await flush()
  expect(fake.messageListCalls.length).toBe(beforeCalls)
  expect(last().panes.some((pane) => pane.sessionID === "foreign")).toBe(false)
  aggregator.dispose()
})

test("aggregator: setVerbose emits details and is a no-op for the same value or after dispose", async () => {
  const fixture = baseFixture()
  fixture.messages["root"] = [
    user("u-root"),
    assistant("a-root", [
      { type: "reasoning", text: "thinking" },
      { type: "text", text: "answer" },
      { type: "tool", id: "t1", name: "shell", state: { status: "completed", input: { command: "echo hi" }, content: [{ type: "text", text: "hi" }] } },
    ]),
  ]
  const { states, aggregator, last } = setup({ fixture })
  await aggregator.start()
  await flush()
  expect(last().panes[0]!.items.some((item) => item.kind === "reasoning")).toBe(false)
  const count = states.length
  aggregator.setVerbose(true)
  expect(states.length).toBe(count + 1)
  expect(last().panes[0]!.items.some((item) => item.kind === "reasoning")).toBe(true)
  expect(last().panes[0]!.items.some((item) => item.kind === "tool" && item.input !== undefined)).toBe(true)
  aggregator.setVerbose(true)
  expect(states.length).toBe(count + 1)
  aggregator.dispose()
  aggregator.setVerbose(false)
  expect(states.length).toBe(count + 1)
})
