import type { FamilySession } from "./types"

export type RootApi = {
  session: {
    get(input: { sessionID: string }, options?: { signal?: AbortSignal }): Promise<FamilySession>
  }
}

export type ListApi = {
  session: RootApi["session"] & {
    list(
      input: { parentID: string; order?: "asc" | "desc"; limit?: number; cursor?: string },
      options?: { signal?: AbortSignal },
    ): Promise<{ data: readonly FamilySession[]; cursor: { next?: string | null } }>
  }
}

export function familyKey(serverId: string, rootId: string): string {
  return `${serverId}\n${rootId}`
}

export function flattenFamily(rootId: string, sessions: readonly FamilySession[]): FamilySession[] {
  const byId = new Map<string, FamilySession>()
  for (const session of sessions) {
    if (!byId.has(session.id)) byId.set(session.id, session)
  }
  const root = byId.get(rootId)
  if (!root) return []

  const children = new Map<string, FamilySession[]>()
  for (const session of sessions) {
    if (!session.parentID) continue
    const list = children.get(session.parentID) ?? []
    list.push(session)
    children.set(session.parentID, list)
  }

  const others: FamilySession[] = []
  const visited = new Set<string>([rootId])
  const queue: string[] = [rootId]
  while (queue.length > 0) {
    const id = queue.shift()!
    for (const child of children.get(id) ?? []) {
      if (visited.has(child.id)) continue
      visited.add(child.id)
      if (child.time.archived !== undefined) continue
      others.push(child)
      queue.push(child.id)
    }
  }
  others.sort((a, b) => a.time.created - b.time.created || a.id.localeCompare(b.id))
  return [root, ...others]
}

export async function resolveRootID(api: RootApi, sessionId: string, signal?: AbortSignal): Promise<string> {
  let current = sessionId
  const seen = new Set<string>()
  for (let hop = 0; hop < 100; hop++) {
    if (seen.has(current)) return current
    seen.add(current)
    const info = await api.session.get({ sessionID: current }, { signal })
    if (!info.parentID || seen.has(info.parentID)) return current
    current = info.parentID
  }
  console.warn(`[opencode-subagent-grid] resolveRootID reached 100-hop limit for ${sessionId}`)
  return current
}

export async function discoverFamily(
  api: ListApi,
  rootId: string,
  options?: { signal?: AbortSignal; pageSize?: number; maxPages?: number },
): Promise<FamilySession[]> {
  const signal = options?.signal
  const pageSize = Math.max(1, Math.floor(options?.pageSize ?? 200))
  const maxPages = Math.max(1, Math.floor(options?.maxPages ?? 1000))
  const root = await api.session.get({ sessionID: rootId }, { signal })
  const collected: FamilySession[] = []
  const visited = new Set<string>([rootId])
  const queue: string[] = [rootId]

  while (queue.length > 0) {
    const id = queue.shift()!
    let cursor: string | undefined
    const seenCursors = new Set<string>()
    let pages = 0
    for (;;) {
      const page = await api.session.list(
        { parentID: id, order: "asc", limit: pageSize, ...(cursor ? { cursor } : {}) },
        { signal },
      )
      pages++
      for (const child of page.data) {
        collected.push(child)
        if (visited.has(child.id)) continue
        visited.add(child.id)
        // Archived sessions and their subtrees are excluded from the flattened family.
        if (child.time.archived !== undefined) continue
        queue.push(child.id)
      }
      const next = page.cursor?.next
      if (!next) break
      if (seenCursors.has(next) || pages >= maxPages) {
        console.warn(
          `[opencode-subagent-grid] discoverFamily stopped paginating parent ${id} after ${pages} page(s)`,
        )
        break
      }
      seenCursors.add(next)
      cursor = next
    }
  }
  return flattenFamily(rootId, [root, ...collected])
}
