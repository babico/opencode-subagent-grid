import { OpenCode } from "@opencode/client"
import type { AggregatorApi } from "./aggregator"

export type ServerEndpoint = {
  readonly url: string
  readonly headers?: Readonly<Record<string, string>>
}

export function createServerApi(endpoint: ServerEndpoint): AggregatorApi {
  const headers = endpoint.headers ? { ...endpoint.headers } : undefined
  const client = OpenCode.make({ baseUrl: endpoint.url, headers })
  return client as unknown as AggregatorApi
}
