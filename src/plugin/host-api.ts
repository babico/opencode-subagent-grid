import type { AggregatorApi, AggregatorEvent } from "../main/aggregator"

export type HostSignal<T extends unknown[]> = {
  Connect(callback: (...args: T) => void): { Disconnect(): void } | void
}

export type HostServerEvent = {
  readonly type: string
  readonly data?: any
  readonly serverId?: string
  readonly directory?: string
}

export type HostServerResponse = {
  readonly ok: boolean
  readonly status: number
  readonly json?: any
  readonly text?: string
  readonly error?: string
}

export type HostServer = {
  RequestAsync(
    method: string,
    path: string,
    body?: any,
    options?: { readonly server?: string; readonly directory?: string },
  ): Promise<HostServerResponse>
  OnEvent(prefix: string, options?: { readonly server?: string }): HostSignal<[HostServerEvent]>
  Connected?: HostSignal<[boolean]>
}

type Page<T> = { readonly data: readonly T[]; readonly cursor: { readonly next?: string | null } }

type SubscriptionItem = { readonly event?: AggregatorEvent; readonly error?: unknown }

class HostRequestError extends Error {
  status: number
  statusCode: number
  constructor(status: number, message: string) {
    super(message)
    this.name = "HostRequestError"
    this.status = status
    this.statusCode = status
  }
}

function abortError(): Error {
  const error = new Error("aborted")
  error.name = "AbortError"
  return error
}

function encode(value: string): string {
  return encodeURIComponent(value)
}

function query(params: Record<string, string | number | null | undefined>): string {
  const parts: string[] = []
  for (const key of Object.keys(params)) {
    const value = params[key]
    if (value === undefined || value === null) continue
    parts.push(`${encode(key)}=${encode(String(value))}`)
  }
  return parts.length > 0 ? `?${parts.join("&")}` : ""
}

function locationQuery(input?: { location?: { directory?: string } }): string {
  const directory = input?.location?.directory
  if (typeof directory !== "string" || directory.length === 0) return ""
  return `?location%5Bdirectory%5D=${encode(directory)}`
}

function unwrapData(payload: any): any {
  if (payload && typeof payload === "object" && !Array.isArray(payload) && payload.data !== undefined) {
    return payload.data
  }
  return payload
}

function asPage<T>(payload: any): Page<T> {
  if (Array.isArray(payload)) return { data: payload, cursor: {} }
  if (payload && typeof payload === "object") {
    const data = Array.isArray(payload.data) ? payload.data : []
    const cursor =
      payload.cursor && typeof payload.cursor === "object"
        ? (payload.cursor as { next?: string | null })
        : {}
    return { data, cursor }
  }
  return { data: [], cursor: {} }
}

function asList(payload: any): { data: readonly any[] } {
  if (Array.isArray(payload)) return { data: payload }
  if (payload && typeof payload === "object" && Array.isArray(payload.data)) return payload
  return { data: [] }
}

function createEventSubscription(
  server: HostServer,
  serverKey: string,
  signal?: AbortSignal,
): AsyncIterable<AggregatorEvent> {
  const queue: SubscriptionItem[] = []
  const connections: Array<{ Disconnect(): void }> = []
  let waiter:
    | {
        resolve: (result: IteratorResult<AggregatorEvent>) => void
        reject: (error: unknown) => void
      }
    | undefined
  let closed = false
  let abortListenerAttached = false

  function onAbort(): void {
    close()
  }

  function disconnectAll(): void {
    while (connections.length > 0) {
      const connection = connections.pop()
      try {
        connection?.Disconnect()
      } catch {
        // ignore disconnect errors
      }
    }
  }

  function close(): void {
    if (closed) return
    closed = true
    if (abortListenerAttached && signal) {
      signal.removeEventListener("abort", onAbort)
      abortListenerAttached = false
    }
    disconnectAll()
    if (waiter) {
      const pending = waiter
      waiter = undefined
      pending.resolve({ value: undefined as any, done: true })
    }
  }

  function push(item: SubscriptionItem): void {
    if (closed) return
    if (waiter) {
      const pending = waiter
      waiter = undefined
      if (item.error !== undefined) {
        closed = true
        disconnectAll()
        pending.reject(item.error)
        return
      }
      pending.resolve({ value: item.event as AggregatorEvent, done: false })
      return
    }
    queue.push(item)
  }

  function emit(event: AggregatorEvent): void {
    push({ event })
  }

  function connect<T extends unknown[]>(source: HostSignal<T> | undefined, callback: (...args: T) => void): void {
    if (!source || typeof source.Connect !== "function") return
    const connection = source.Connect(callback)
    if (connection && typeof connection.Disconnect === "function") connections.push(connection)
  }

  connect(server.OnEvent("session.", { server: serverKey }), (event: HostServerEvent) => {
    if (!event || typeof event.type !== "string") return
    emit({ type: event.type, data: event.data })
  })
  connect(server.OnEvent("server.", { server: serverKey }), (event: HostServerEvent) => {
    if (!event || typeof event.type !== "string") return
    emit({ type: event.type, data: event.data })
  })
  connect(server.Connected, (connected: boolean) => {
    if (connected) emit({ type: "server.connected" })
    else close()
  })

  if (signal) {
    if (signal.aborted) close()
    else {
      signal.addEventListener("abort", onAbort, { once: true })
      abortListenerAttached = true
    }
  }

  return {
    [Symbol.asyncIterator]() {
      return {
        next(): Promise<IteratorResult<AggregatorEvent>> {
          if (queue.length > 0) {
            const item = queue.shift()!
            if (item.error !== undefined) {
              closed = true
              disconnectAll()
              return Promise.reject(item.error)
            }
            return Promise.resolve({ value: item.event as AggregatorEvent, done: false })
          }
          if (closed) return Promise.resolve({ value: undefined as any, done: true })
          return new Promise((resolve, reject) => {
            waiter = { resolve, reject }
          })
        },
        return(): Promise<IteratorResult<AggregatorEvent>> {
          close()
          return Promise.resolve({ value: undefined as any, done: true })
        },
      }
    },
  }
}

export function createHostApi(server: HostServer, serverKey: string): AggregatorApi {
  const options = serverKey ? { server: serverKey } : undefined

  async function requestJson(path: string, signal?: AbortSignal): Promise<any> {
    if (signal?.aborted) throw abortError()
    const response = await server.RequestAsync("GET", path, undefined, options)
    if (signal?.aborted) throw abortError()
    if (!response || response.ok !== true) {
      const status = response?.status ?? 0
      const message = response?.error || response?.text || `HTTP ${status}`
      throw new HostRequestError(status, message)
    }
    if (response.json !== undefined) return response.json
    if (typeof response.text === "string" && response.text.trim()) {
      try {
        return JSON.parse(response.text)
      } catch {
        throw new HostRequestError(response.status || 0, "Invalid JSON response")
      }
    }
    throw new HostRequestError(response.status || 0, "Empty response")
  }

  return {
    session: {
      async get(input, requestOptions) {
        const payload = await requestJson(`/api/session/${encode(input.sessionID)}`, requestOptions?.signal)
        return unwrapData(payload)
      },
      async list(input, requestOptions) {
        const path = `/api/session${query({
          parentID: input.parentID,
          order: input.order,
          limit: input.limit,
          cursor: input.cursor,
        })}`
        return asPage(await requestJson(path, requestOptions?.signal))
      },
      async active(requestOptions) {
        const payload = await requestJson("/api/session/active", requestOptions?.signal)
        return (unwrapData(payload) as Record<string, unknown>) ?? {}
      },
    },
    message: {
      async list(input, requestOptions) {
        const path = `/api/session/${encode(input.sessionID)}/message${query({
          limit: input.limit,
          order: input.order,
          cursor: input.cursor,
        })}`
        return asPage(await requestJson(path, requestOptions?.signal))
      },
    },
    model: {
      async list(input, requestOptions) {
        return asList(await requestJson(`/api/model${locationQuery(input)}`, requestOptions?.signal))
      },
    },
    agent: {
      async list(input, requestOptions) {
        return asList(await requestJson(`/api/agent${locationQuery(input)}`, requestOptions?.signal))
      },
    },
    event: {
      subscribe(subscribeOptions) {
        return createEventSubscription(server, serverKey, subscribeOptions?.signal)
      },
    },
  }
}
