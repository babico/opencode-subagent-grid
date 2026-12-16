import { expect, test } from "bun:test"
import { discoverFamily, familyKey, flattenFamily, resolveRootID } from "../src/shared/family"

const S = (id: string, parentID: string | undefined, created: number, archived?: number): any => ({
  id,
  parentID,
  time: { created, ...(archived !== undefined ? { archived } : {}) },
})

test("familyKey uses newline separator", () => {
  expect(familyKey("srv", "root")).toBe("srv\nroot")
})

test("flattenFamily: main first, subagents by created asc, nested included", () => {
  const sessions = [S("root", undefined, 10), S("b", "root", 30), S("a", "root", 20), S("c", "a", 40)]
  expect(flattenFamily("root", sessions).map((s) => s.id)).toEqual(["root", "a", "b", "c"])
})

test("flattenFamily: archived session and its subtree excluded; root always included", () => {
  const sessions = [S("root", undefined, 1, 99), S("x", "root", 2, 50), S("y", "x", 3), S("z", "root", 4)]
  expect(flattenFamily("root", sessions).map((s) => s.id)).toEqual(["root", "z"])
  expect(flattenFamily("missing", sessions)).toEqual([])
})

test("resolveRootID walks parents with cycle guard", async () => {
  const infos: Record<string, any> = {
    child: { id: "child", parentID: "mid" },
    mid: { id: "mid", parentID: "root" },
    root: { id: "root" },
    a: { id: "a", parentID: "b" },
    b: { id: "b", parentID: "a" },
  }
  const api = { session: { get: async ({ sessionID }: any) => infos[sessionID] } }
  expect(await resolveRootID(api, "child")).toBe("root")
  const cycle = await resolveRootID(api, "a")
  expect(["a", "b"]).toContain(cycle)
})

function fakeServerApi(sessions: any[], serverPageSize: number) {
  const calls: any[] = []
  const api = {
    session: {
      get: async ({ sessionID }: any, opts?: any) => {
        if (opts?.signal?.aborted) throw new Error("aborted")
        const found = sessions.find((s) => s.id === sessionID)
        if (!found) throw new Error("missing " + sessionID)
        return found
      },
      list: async (input: any, opts?: any) => {
        if (opts?.signal?.aborted) throw new Error("aborted")
        calls.push(input)
        const children = sessions.filter((s) => s.parentID === input.parentID)
        const start = input.cursor ? Number(input.cursor) : 0
        const limit = Math.min(input.limit ?? serverPageSize, serverPageSize)
        const page = children.slice(start, start + limit)
        const next = start + page.length < children.length ? String(start + page.length) : null
        return { data: page, cursor: { next } }
      },
    },
  }
  return { api, calls }
}

test("discoverFamily walks nested tree with pagination and drops archived subtrees", async () => {
  const sessions = [
    S("root", undefined, 1),
    S("a", "root", 20),
    S("b", "root", 30),
    S("c", "a", 40),
    S("d", "root", 5, 50),
    S("x", "d", 6),
  ]
  const { api, calls } = fakeServerApi(sessions, 2)
  const family = await discoverFamily(api as any, "root", { pageSize: 2 })
  expect(family.map((s) => s.id)).toEqual(["root", "a", "b", "c"])
  expect(calls.filter((c) => c.parentID === "root")).toHaveLength(2)
  expect(calls.some((c) => c.parentID === "root" && c.cursor === "2")).toBe(true)
  expect(calls.some((c) => c.parentID === "a")).toBe(true)
})

test("discoverFamily respects abort signal", async () => {
  const { api } = fakeServerApi([S("root", undefined, 1)], 2)
  const controller = new AbortController()
  controller.abort()
  await expect(discoverFamily(api as any, "root", { signal: controller.signal })).rejects.toThrow("aborted")
})

test("discoverFamily stops when the server repeats the same cursor", async () => {
  const controller = new AbortController()
  let calls = 0
  const api = {
    session: {
      get: async () => S("root", undefined, 1),
      list: async () => {
        calls++
        if (calls === 1) return { data: [S("a", "root", 2)], cursor: { next: "same" } }
        if (calls === 2) return { data: [], cursor: { next: "same" } }
        if (calls > 20) controller.abort()
        return { data: [], cursor: { next: "same" } }
      },
    },
  }
  const timer = setTimeout(() => controller.abort(), 500)
  try {
    const family = await discoverFamily(api as any, "root", { signal: controller.signal, pageSize: 2 })
    expect(family.map((s) => s.id)).toEqual(["root", "a"])
    expect(calls).toBeLessThanOrEqual(5)
  } finally {
    clearTimeout(timer)
  }
})

test("discoverFamily does not paginate archived children's subtrees", async () => {
  const sessions = [S("root", undefined, 1), S("arch", "root", 2, 50), S("hidden", "arch", 3)]
  const { api, calls } = fakeServerApi(sessions, 2)
  const family = await discoverFamily(api as any, "root")
  expect(family.map((s) => s.id)).toEqual(["root"])
  expect(calls.some((call) => call.parentID === "arch")).toBe(false)
})

test("resolveRootID stops at the hop ceiling with a warning", async () => {
  const api = {
    session: {
      get: async ({ sessionID }: any) => ({ id: sessionID, parentID: `${sessionID}x` }),
    },
  }
  const warnings: string[] = []
  const original = console.warn
  console.warn = (...args: any[]) => warnings.push(args.join(" "))
  try {
    const root = await resolveRootID(api as any, "s0")
    expect(root.length).toBeGreaterThan(1)
    expect(warnings.some((line) => line.includes("100-hop"))).toBe(true)
  } finally {
    console.warn = original
  }
})
