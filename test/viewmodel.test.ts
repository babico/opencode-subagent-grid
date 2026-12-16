import { expect, test } from "bun:test"
import { buildPaneModel, deriveStatus, latestTurn } from "../src/shared/viewmodel"

test("latestTurn keeps only messages after the last user message (or all if none)", () => {
  const messages: any[] = [
    { id: "a0", type: "assistant" },
    { id: "u1", type: "user" },
    { id: "a1", type: "assistant" },
    { id: "i1", type: "idle" },
  ]
  expect(latestTurn(messages).map((m) => m.id)).toEqual(["a1", "i1"])
  expect(latestTurn([{ id: "a0", type: "assistant" }] as any).map((m) => m.id)).toEqual(["a0"])
})

test("deriveStatus maps running / failed / interrupted", () => {
  expect(deriveStatus({ outcome: "failed" }, true)).toBe("running")
  expect(deriveStatus({ outcome: "failed" }, false)).toBe("error")
  expect(deriveStatus({ outcome: "interrupted" }, false)).toBe("idle")
  expect(deriveStatus({ outcome: "succeeded" }, false)).toBe("idle")
  expect(deriveStatus({}, false)).toBe("idle")
})

test("buildPaneModel maps text/tool items, hides reasoning, maps tool statuses", () => {
  const pane = buildPaneModel({
    session: { id: "s", agent: "general", title: "T", time: { created: 1 } },
    isMain: true,
    running: false,
    messages: [
      { id: "u1", type: "user" },
      {
        id: "a1",
        type: "assistant",
        content: [
          { type: "reasoning", text: "secret" },
          { type: "text", text: "hello" },
          { type: "tool", id: "t1", name: "read", state: { status: "completed" } },
          { type: "tool", id: "t2", name: "bash", state: { status: "error" } },
        ],
      },
    ] as any,
  })
  expect(pane.items).toEqual([
    { kind: "text", id: "a1:1", text: "hello" },
    { kind: "tool", id: "a1:2", name: "read", status: "completed" },
    { kind: "tool", id: "a1:3", name: "bash", status: "error" },
  ])
  expect(pane.status).toBe("idle")
  expect(pane.isMain).toBe(true)
  expect(pane.agent).toBe("General")
  expect(pane.title).toBe("T")
})

test("limits: >200 items keeps last 200 + truncated; text >16000 chars capped + truncated", () => {
  const parts = Array.from({ length: 205 }, (_, i) => ({ type: "text", text: `x${i}` }))
  const pane = buildPaneModel({
    session: { id: "s", time: { created: 1 } },
    isMain: false,
    running: true,
    messages: [{ id: "u1", type: "user" }, { id: "a1", type: "assistant", content: parts }] as any,
  })
  expect(pane.items).toHaveLength(200)
  expect(pane.items[0]).toEqual({ kind: "text", id: "a1:5", text: "x5" })
  expect(pane.truncated).toBe(true)
  expect(pane.status).toBe("running")

  const long = buildPaneModel({
    session: { id: "s", time: { created: 1 } },
    isMain: false,
    running: false,
    messages: [
      { id: "u1", type: "user" },
      { id: "a1", type: "assistant", content: [{ type: "text", text: "a".repeat(16001) }] },
    ] as any,
  })
  expect(long.items).toHaveLength(1)
  expect(long.items[0]!.kind === "text" && long.items[0]!.text.length).toBe(16000)
  expect(long.truncated).toBe(true)
})

test("olderContentHidden passes through independently of truncated", () => {
  const pane = buildPaneModel({
    session: { id: "s", time: { created: 1 } },
    isMain: false,
    running: false,
    olderContentHidden: true,
    messages: [
      { id: "u1", type: "user" },
      { id: "a1", type: "assistant", content: [{ type: "text", text: "short" }] },
    ] as any,
  })
  expect(pane.truncated).toBe(false)
  expect(pane.olderContentHidden).toBe(true)
})

import { toolDetail } from "../src/shared/viewmodel"

test("toolDetail extracts common input fields and truncates long values", () => {
  expect(toolDetail({ command: "ls   -la  /tmp" })).toBe("ls -la /tmp")
  expect(toolDetail({ filePath: "src/a.ts" })).toBe("src/a.ts")
  expect(toolDetail({ unknown: 1 })).toBeUndefined()
  expect(toolDetail("  echo  hi ")).toBe("echo hi")
  const long = toolDetail({ command: "x".repeat(200) })!
  expect(long.length).toBe(80)
  expect(long.endsWith("…")).toBe(true)
})

import { modelLabel } from "../src/shared/viewmodel"

test("modelLabel formats provider/model with optional variant", () => {
  expect(modelLabel(undefined)).toBeUndefined()
  expect(modelLabel({ providerID: "openai", id: "gpt-5" })).toBe("openai/gpt-5")
  expect(modelLabel({ providerID: "openai", id: "gpt-5", variant: "high" })).toBe("openai/gpt-5 · high")
  expect(modelLabel({ providerID: "", id: "local" })).toBe("local")
})

test("buildPaneModel exposes session model on the pane", () => {
  const pane = buildPaneModel({
    session: { id: "s", agent: "general", model: { providerID: "openai", id: "gpt-5" }, time: { created: 1 } },
    isMain: false,
    running: false,
    messages: [],
  })
  expect(pane.model).toBe("openai/gpt-5")
})

import { modelDisplayName } from "../src/shared/viewmodel"

test("modelDisplayName resolves name from model catalog and falls back to ref", () => {
  const model = { providerID: "openai", id: "gpt-5" }
  expect(
    modelDisplayName(model, [
      { id: "gpt-5", modelID: "gpt-5", providerID: "openai", name: "GPT-5 Display" },
    ]),
  ).toBe("GPT-5 Display")
  expect(modelDisplayName(model, [{ id: "other", modelID: "other", providerID: "openai", name: "Other" }])).toBe(
    "openai/gpt-5",
  )
  expect(modelDisplayName(undefined, [])).toBeUndefined()
})

test("buildPaneModel prefers explicit modelName over the ref fallback", () => {
  const pane = buildPaneModel({
    session: { id: "s", model: { providerID: "openai", id: "gpt-5" }, time: { created: 1 } },
    isMain: false,
    running: false,
    messages: [],
    modelName: "GPT-5 Display",
  })
  expect(pane.model).toBe("GPT-5 Display")
})

import { agentDisplayName } from "../src/shared/viewmodel"

test("agentDisplayName resolves AgentInfo.name and falls back to capitalized id", () => {
  expect(agentDisplayName("general", [{ id: "general", name: "General" }])).toBe("General")
  expect(agentDisplayName("explore", [{ id: "build", name: "Build" }])).toBe("Explore")
  expect(agentDisplayName(undefined, [])).toBeUndefined()
})

test("verbose mode includes reasoning and tool input/output/error details; default hides them", () => {
  const messages = [
    { id: "u1", type: "user" },
    {
      id: "a1",
      type: "assistant",
      content: [
        { type: "reasoning", text: "thinking step" },
        { type: "text", text: "answer" },
        {
          type: "tool",
          id: "t1",
          name: "bash",
          state: {
            status: "completed",
            input: { command: "echo hi" },
            content: [{ type: "text", text: "hi\n" }],
          },
        },
        {
          type: "tool",
          id: "t2",
          name: "read",
          state: { status: "error", input: { filePath: "a.ts" }, error: { message: "not found" } },
        },
      ],
    },
  ] as any
  const session = { id: "s", agent: "general", time: { created: 1 } }
  const compact = buildPaneModel({ session, isMain: false, running: false, messages })
  expect(compact.items.map((item) => item.kind)).toEqual(["text", "tool", "tool"])
  expect(compact.items.some((item) => item.kind === "tool" && item.input !== undefined)).toBe(false)

  const verbose = buildPaneModel({ session, isMain: false, running: false, messages, verbose: true })
  expect(verbose.items.map((item) => item.kind)).toEqual(["reasoning", "text", "tool", "tool"])
  expect(verbose.items[0]).toEqual({ kind: "reasoning", id: "a1:0", text: "thinking step" })
  const bash = verbose.items[2]!
  expect(bash.kind === "tool" && bash.input).toContain("echo hi")
  expect(bash.kind === "tool" && bash.output).toBe("hi")
  const read = verbose.items[3]!
  expect(read.kind === "tool" && read.error).toBe("not found")
})

test("verbose mode falls back to running tool metadata.output when content is not available yet", () => {
  const messages = [
    { id: "u1", type: "user" },
    {
      id: "a1",
      type: "assistant",
      content: [
        {
          type: "tool",
          id: "t1",
          name: "shell",
          state: {
            status: "running",
            input: { command: "sleep 2" },
            metadata: { output: "partial output" },
          },
        },
      ],
    },
  ] as any
  const pane = buildPaneModel({
    session: { id: "s", agent: "general", time: { created: 1 } },
    isMain: false,
    running: true,
    messages,
    verbose: true,
  })
  const tool = pane.items[0]!
  expect(tool.kind === "tool" && tool.output).toBe("partial output")
})

test("viewmodel trims titles, variants, agents and normalizes model provider lookup", () => {
  const pane = buildPaneModel({
    session: {
      id: "s1",
      title: "   ",
      agent: " general ",
      model: { providerID: " OpenAI ", id: "gpt-5", variant: "  " },
      time: { created: 1 },
    },
    isMain: false,
    running: false,
    messages: [],
    modelName: modelDisplayName(
      { providerID: " openai", id: "gpt-5" },
      [{ providerID: "OpenAI", modelID: "gpt-5", name: "GPT-5" }],
    ),
    agentName: agentDisplayName(" general ", [{ id: "general", name: "General" }]),
  })
  expect(pane.title).toBe("s1")
  expect(pane.agent).toBe("General")
  expect(pane.model).toBe("GPT-5")
  expect(modelLabel({ providerID: "p", id: "m", variant: "  " })).toBe("p/m")
})

test("viewmodel maps missing/unknown tool statuses to completed and adds image/file placeholders", () => {
  const messages = [
    { id: "u1", type: "user" },
    {
      id: "a1",
      type: "assistant",
      content: [
        { type: "tool", id: "t1", name: "read" },
        {
          type: "tool",
          id: "t2",
          name: "read",
          state: {
            status: "completed",
            input: { path: "a.png" },
            content: [{ type: "image" }, { type: "file", name: "x.txt" }],
          },
        },
      ],
    },
  ] as any
  const pane = buildPaneModel({
    session: { id: "s", agent: "general", time: { created: 1 } },
    isMain: false,
    running: false,
    messages,
    verbose: true,
  })
  const first = pane.items[0]!
  expect(first.kind === "tool" && first.status).toBe("completed")
  const second = pane.items[1]!
  expect(second.kind === "tool" && second.output).toBe("[image]\n[file: x.txt]")
})

test("buildPaneModel skips whitespace-only reasoning in verbose mode and respects maxTextChars limit", () => {
  const messages = [
    { id: "u1", type: "user" },
    {
      id: "a1",
      type: "assistant",
      content: [
        { type: "reasoning", text: "   " },
        { type: "text", text: "a".repeat(16000) },
      ],
    },
  ] as any
  const pane = buildPaneModel({
    session: { id: "s", agent: "general", time: { created: 1 } },
    isMain: false,
    running: false,
    messages,
    verbose: true,
  })
  expect(pane.items.map((item) => item.kind)).toEqual(["text"])
  expect(pane.truncated).toBe(false)
  expect(pane.items[0]!.kind === "text" && pane.items[0]!.text.length).toBe(16000)
})
