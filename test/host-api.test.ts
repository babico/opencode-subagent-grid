import { expect, test } from "bun:test"
import { createHostApi, type HostServer, type HostServerResponse } from "../src/plugin/host-api"

function fakeSignal<T extends unknown[]>() {
  const callbacks: Array<(...args: T) => void> = []
  return {
    signal: {
      Connect(callback: (...args: T) => void) {
        callbacks.push(callback)
        return {
          Disconnect() {
            const index = callbacks.indexOf(callback)
            if (index >= 0) callbacks.splice(index, 1)
          },
        }
      },
    },
    fire(...args: T) {
      for (const callback of callbacks.slice()) callback(...args)
    },
    count: () => callbacks.length,
  }
}

type RequestCall = { method: string; path: string; body: any; options: any }

function createFakeServer() {
  const calls: RequestCall[] = []
  const sessionEvents = fakeSignal<[any]>()
  const serverEvents = fakeSignal<[any]>()
  const connected = fakeSignal<[boolean]>()
  const connectedCounts = { event: 0 }
  const responses: Record<string, HostServerResponse> = {
    "/api/session/ses%20x": { ok: true, status: 200, json: { data: { id: "ses x", title: "Root" } } },
    "/api/session/active": { ok: true, status: 200, json: { data: { root: { type: "running" } } } },
    "/api/model?location%5Bdirectory%5D=%2Fwork": {
      ok: true,
      status: 200,
      json: { location: { directory: "/work" }, data: [{ id: "m1" }] },
    },
    "/api/agent?location%5Bdirectory%5D=%2Fwork": {
      ok: true,
      status: 200,
      json: { location: { directory: "/work" }, data: [{ id: "a1" }] },
    },
  }

  const server: HostServer = {
    async RequestAsync(method, requestPath, body, options) {
      calls.push({ method, path: requestPath, body, options })
      const fixed = responses[requestPath]
      if (fixed) return fixed
      if (requestPath.startsWith("/api/session?parentID=")) {
        return {
          ok: true,
          status: 200,
          json: { data: [{ id: "child", parentID: "root", time: { created: 2 } }], cursor: { next: "c1" } },
        }
      }
      if (requestPath.startsWith("/api/session/") && requestPath.includes("/message")) {
        return {
          ok: true,
          status: 200,
          json: { data: [{ id: "msg", type: "assistant" }], cursor: { next: null } },
        }
      }
      if (requestPath === "/api/session/missing") {
        return { ok: false, status: 404, error: "missing session" }
      }
      return { ok: true, status: 200, json: { data: [] } }
    },
    OnEvent(prefix, options) {
      expect(options).toEqual({ server: "local" })
      if (prefix === "session.") {
        connectedCounts.event++
        return sessionEvents.signal
      }
      return serverEvents.signal
    },
    Connected: connected.signal,
  }

  return { server, calls, sessionEvents, serverEvents, connected, connectedCounts, responses }
}

test("host API maps endpoints and unwraps envelopes like the V2 server", async () => {
  const fake = createFakeServer()
  const api = createHostApi(fake.server, "local")

  const session = await api.session.get({ sessionID: "ses x" })
  expect((session as any).id).toBe("ses x")
  expect(fake.calls[0]).toEqual({
    method: "GET",
    path: "/api/session/ses%20x",
    body: undefined,
    options: { server: "local" },
  })

  const list = await api.session.list({ parentID: "root", order: "asc", limit: 200, cursor: "abc" })
  expect(list.data).toHaveLength(1)
  expect(list.cursor.next).toBe("c1")
  const listPath = fake.calls[1]!.path
  expect(listPath).toContain("/api/session?")
  expect(listPath).toContain("parentID=root")
  expect(listPath).toContain("order=asc")
  expect(listPath).toContain("limit=200")
  expect(listPath).toContain("cursor=abc")

  const active = await api.session.active()
  expect(Object.keys(active)).toEqual(["root"])

  const messages = await api.message.list({ sessionID: "root", limit: 20, order: "desc" })
  expect(messages.data).toHaveLength(1)
  expect(messages.cursor.next).toBeNull()
  const messagePath = fake.calls[3]!.path
  expect(messagePath).toBe("/api/session/root/message?limit=20&order=desc")

  const models = await api.model?.list({ location: { directory: "/work" } })
  expect(models?.data).toEqual([{ id: "m1" }])
  const agents = await api.agent?.list({ location: { directory: "/work" } })
  expect(agents?.data).toEqual([{ id: "a1" }])
})

test("host API surfaces HTTP failures with a status the aggregator recognizes", async () => {
  const fake = createFakeServer()
  const api = createHostApi(fake.server, "local")
  let caught: any
  try {
    await api.session.get({ sessionID: "missing" })
  } catch (error) {
    caught = error
  }
  expect(caught).toBeTruthy()
  expect(caught.status).toBe(404)
  expect(caught.message).toContain("missing session")
})

test("host API event subscription forwards session events and closes on disconnect/abort", async () => {
  const fake = createFakeServer()
  const api = createHostApi(fake.server, "local")
  const controller = new AbortController()
  const iterator = api.event.subscribe({ signal: controller.signal })[Symbol.asyncIterator]()

  fake.connected.fire(true)
  await expect(iterator.next()).resolves.toEqual({ value: { type: "server.connected", data: undefined }, done: false })

  fake.sessionEvents.fire({ type: "session.created", data: { id: "child" } })
  await expect(iterator.next()).resolves.toEqual({
    value: { type: "session.created", data: { id: "child" } },
    done: false,
  })

  controller.abort()
  await expect(iterator.next()).resolves.toEqual({ value: undefined, done: true })
  expect(fake.connectedCounts.event).toBeGreaterThan(0)
})

test("host API event subscription ends when the server connection drops", async () => {
  const fake = createFakeServer()
  const api = createHostApi(fake.server, "local")
  const iterator = api.event.subscribe()[Symbol.asyncIterator]()
  fake.connected.fire(false)
  await expect(iterator.next()).resolves.toEqual({ value: undefined, done: true })
})
