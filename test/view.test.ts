import { expect, test } from "bun:test"
import { messages } from "../src/i18n"
import { breakLongRuns, renderGrid, renderSettings, toolIconName, toolTitle } from "../src/plugin/view"
import { DEFAULT_GRID_SETTINGS } from "../src/shared/settings"
import type { GridSettings, PaneModel, OutputItem } from "../src/shared/types"

function makeUi() {
  const node = (kind: string, props: any, children: any[] = []) => ({ kind, props, children })
  const leaf = (kind: string) => (props: any) => node(kind, props)
  return {
    box: (props: any, children?: any[]) => node("box", props, children ?? []),
    row: (props: any, children?: any[]) => node("row", props, children ?? []),
    col: (props: any, children?: any[]) => node("col", props, children ?? []),
    text: (content: string | number, props: any = {}) => node("text", props, [String(content)]),
    icon: (name: string, props: any = {}) => node("icon", { ...props, name }),
    badge: leaf("badge"),
    pill: leaf("pill"),
    switch: leaf("switch"),
    select: leaf("select"),
    markdown: leaf("markdown"),
    divider: leaf("divider"),
    spacer: leaf("spacer"),
    loader: leaf("loader"),
    settingsRow: (props: any, control: any) => node("settingsRow", props, [control]),
    settingsList: (props: any, rows: any[]) => node("settingsList", props, rows),
  }
}

const en = (key: string): string => (messages.en as Record<string, string>)[key] ?? key

function pane(id: string, options: Partial<PaneModel> = {}): PaneModel {
  return {
    sessionID: id,
    isMain: false,
    agent: "General",
    title: `Session ${id}`,
    status: "running",
    items: [{ kind: "text", id: `${id}:0`, text: `hello ${id}` }],
    truncated: false,
    olderContentHidden: false,
    ...options,
  }
}

function collect(node: any, predicate: (item: any) => boolean, out: any[] = []): any[] {
  if (!node || typeof node !== "object") return out
  if (predicate(node)) out.push(node)
  for (const child of Array.isArray(node.children) ? node.children : []) collect(child, predicate, out)
  return out
}

function textValues(node: any): string[] {
  return collect(node, (item) => item.kind === "text").map((item) => item.children.join(""))
}

test("grid tiles panes into balanced rows from props width and settings", () => {
  const ui = makeUi()
  const panes = ["a", "b", "c", "d", "e"].map((id) => pane(id))
  const tree = renderGrid(ui, {
    snapshot: { connection: "connected", panes },
    settings: DEFAULT_GRID_SETTINGS,
    includeMain: true,
    width: 800,
    t: en,
  })
  const rows = collect(tree, (item) => item.kind === "row" && String(item.props.key).startsWith("row-"))
  expect(rows.map((row) => row.children.length)).toEqual([3, 2])
  const bodies = collect(tree, (item) => item.kind === "col" && String(item.props.key).endsWith("-body"))
  expect(bodies).toHaveLength(5)
  expect(bodies.every((body) => body.props.scrollY === true && body.props.stickBottom === true)).toBe(true)
})

test("panel grid hides main panes while the standalone grid includes them", () => {
  const ui = makeUi()
  const panes = [pane("root", { isMain: true }), pane("child-a")]
  const panel = renderGrid(ui, {
    snapshot: { connection: "connected", panes },
    settings: DEFAULT_GRID_SETTINGS,
    includeMain: false,
    width: 800,
    t: en,
  })
  expect(collect(panel, (item) => item.props?.key === "root")).toHaveLength(0)
  expect(collect(panel, (item) => item.props?.key === "child-a")).toHaveLength(1)

  const standalone = renderGrid(ui, {
    snapshot: { connection: "connected", panes },
    settings: DEFAULT_GRID_SETTINGS,
    includeMain: true,
    width: 800,
    t: en,
  })
  expect(collect(standalone, (item) => item.props?.key === "root")).toHaveLength(1)
  expect(collect(standalone, (item) => item.props?.key === "child-a")).toHaveLength(1)
})

test("showIdleSubagents=false hides idle subagents but keeps running and failed", () => {
  const ui = makeUi()
  const panes = [
    pane("root", { isMain: true, status: "idle" }),
    pane("run", { status: "running" }),
    pane("err", { status: "error" }),
    pane("done", { status: "idle" }),
  ]
  const settings: GridSettings = { ...DEFAULT_GRID_SETTINGS, showIdleSubagents: false }
  const tree = renderGrid(ui, {
    snapshot: { connection: "connected", panes },
    settings,
    includeMain: true,
    width: 800,
    t: en,
  })
  const ids = collect(tree, (item) => item.kind === "col" && typeof item.props.key === "string" && /-body$/.test(item.props.key))
    .map((body) => String(body.props.key).replace("-body", ""))
  expect(ids).toEqual(["root", "run", "err"])
})

test("verbose mode toggles reasoning and tool input/output/error details", () => {
  const ui = makeUi()
  const tool: OutputItem = {
    kind: "tool",
    id: "m:1",
    name: "bash",
    status: "error",
    detail: "ls -la",
    input: '{"command":"ls -la"}',
    output: "files",
    error: "boom",
  }
  const reasoning: OutputItem = { kind: "reasoning", id: "m:2", text: "thinking hard" }
  const snapshot = { connection: "connected" as const, panes: [pane("root", { items: [reasoning, tool] })] }

  const compact = renderGrid(ui, {
    snapshot,
    settings: DEFAULT_GRID_SETTINGS,
    includeMain: true,
    width: 700,
    t: en,
  })
  expect(textValues(compact)).not.toContain(messages.en["view.reasoning"])
  expect(textValues(compact)).not.toContain(messages.en["view.tool.input"])
  expect(textValues(compact)).toContain("Shell")
  expect(textValues(compact)).toContain("ls -la")

  const verbose = renderGrid(ui, {
    snapshot,
    settings: { ...DEFAULT_GRID_SETTINGS, verbose: true },
    includeMain: true,
    width: 700,
    t: en,
  })
  expect(textValues(verbose)).toContain(messages.en["view.reasoning"])
  expect(textValues(verbose)).toContain(messages.en["view.tool.input"])
  expect(textValues(verbose)).toContain(messages.en["view.tool.output"])
  expect(textValues(verbose)).toContain(messages.en["view.tool.errorLabel"])
  expect(textValues(verbose)).toContain("boom")
  const reasoningNodes = collect(
    verbose,
    (item) => item.kind === "text" && item.children.join("") === "thinking hard",
  )
  expect(reasoningNodes).toHaveLength(1)
  expect(reasoningNodes[0]!.props.color).toBe("text-weak")
  const reasoningBoxes = collect(
    verbose,
    (item) => item.kind === "col" && item.children?.some?.((child: any) => child.props?.key === "m:2-thinking"),
  )
  expect(reasoningBoxes).toHaveLength(1)
  expect(reasoningBoxes[0]!.props.fill).toBeUndefined()
  expect(reasoningBoxes[0]!.props.border).toBeUndefined()
  expect(reasoningBoxes[0]!.props.color).toBe("text-weak")
})

test("single pane fills row width and long unbroken tool output gets break opportunities", () => {
  const ui = makeUi()
  const long = "x".repeat(300)
  const tree = renderGrid(ui, {
    snapshot: {
      connection: "connected",
      panes: [
        pane("only", {
          items: [{ kind: "tool", id: "t:1", name: "bash", status: "completed", output: long }],
        }),
      ],
    },
    settings: { ...DEFAULT_GRID_SETTINGS, verbose: true },
    includeMain: true,
    width: 400,
    t: en,
  })
  const paneNode = collect(tree, (item) => item.kind === "col" && item.props.key === "only")[0]
  expect(paneNode.props.w).toBe("full")
  const outputTextNode = collect(
    tree,
    (item) => item.kind === "text" && item.children.join("").includes("xxxx"),
  )[0]
  const outputText = outputTextNode.children.join("")
  expect(outputText).toContain("\u200b")
  const segments = outputText.split("\u200b").filter((segment: string) => segment.length > 0)
  expect(segments.length).toBeGreaterThan(1)
  expect(segments.every((segment: string) => segment.length <= 50)).toBe(true)
})

test("breakLongRuns splits long unbroken runs linearly and leaves short text untouched", () => {
  const short = "hello world"
  expect(breakLongRuns(short, 80)).toBe(short)
  const spaceRuns = "a".repeat(30) + " " + "b".repeat(80)
  expect(breakLongRuns(spaceRuns, 20)).toBe("a".repeat(20) + "\u200b" + "a".repeat(10) + " " + "b".repeat(20) + "\u200b" + "b".repeat(20) + "\u200b" + "b".repeat(20) + "\u200b" + "b".repeat(20))
  const huge = "x".repeat(16000)
  const broken = breakLongRuns(huge, 80)
  const segments = broken.split("\u200b")
  expect(segments).toHaveLength(200)
  expect(segments.every((segment) => segment.length === 80)).toBe(true)
  expect(broken.replaceAll("\u200b", "")).toBe(huge)
})

test("empty and connection states render labels without relying on color", () => {
  const ui = makeUi()
  const loading = renderGrid(ui, {
    settings: DEFAULT_GRID_SETTINGS,
    includeMain: true,
    width: 600,
    loading: true,
    t: en,
  })
  expect(textValues(loading)).toEqual([messages.en["view.loading"]])

  const empty = renderGrid(ui, {
    snapshot: { connection: "connected", panes: [] },
    settings: DEFAULT_GRID_SETTINGS,
    includeMain: false,
    width: 600,
    t: en,
  })
  expect(textValues(empty)).toEqual([messages.en["view.empty"]])

  const unavailable = renderGrid(ui, {
    snapshot: { connection: "unavailable", panes: [] },
    settings: DEFAULT_GRID_SETTINGS,
    includeMain: true,
    width: 600,
    t: en,
  })
  expect(textValues(unavailable)).toEqual([messages.en["view.unavailable"]])

  const noSession = renderGrid(ui, {
    snapshot: { connection: "connected", panes: [] },
    settings: DEFAULT_GRID_SETTINGS,
    includeMain: true,
    width: 600,
    emptyText: messages.en["view.noSession"],
    t: en,
  })
  expect(textValues(noSession)).toEqual([messages.en["view.noSession"]])
})

test("pane markers and running hint render for edge pane states", () => {
  const ui = makeUi()
  const tree = renderGrid(ui, {
    snapshot: {
      connection: "connected",
      panes: [
        pane("root", {
          items: [],
          olderContentHidden: true,
          truncated: true,
        }),
      ],
    },
    settings: DEFAULT_GRID_SETTINGS,
    includeMain: true,
    width: 600,
    t: en,
  })
  const texts = textValues(tree)
  expect(texts).toContain(messages.en["view.olderHidden"])
  expect(texts).toContain(messages.en["view.runningHint"])
  expect(texts).toContain(messages.en["view.truncated"])
})

test("tool icon and title helpers map core tools", () => {
  expect(toolTitle("bash")).toBe("Shell")
  expect(toolTitle("webfetch")).toBe("WebFetch")
  expect(toolTitle("custom_tool")).toBe("Custom_tool")
  expect(toolIconName("bash")).toBe("terminal")
  expect(toolIconName("read")).toBe("file-document")
  expect(toolIconName("unknown")).toBe("mcp")
})

test("settings UI renders rows and forwards switch/select changes", () => {
  const ui = makeUi()
  const updates: Partial<GridSettings>[] = []
  const view = { Handler: (callback: any) => callback }
  const tree = renderSettings(
    ui,
    view,
    { ...DEFAULT_GRID_SETTINGS, minPaneWidth: 280 },
    (patch) => updates.push(patch),
    en,
  )
  const lists = collect(tree, (item) => item.kind === "settingsList")
  expect(lists).toHaveLength(2)
  expect(lists[0].props.title).toBe(messages.en["settings.section.content"])
  expect(lists[1].props.title).toBe(messages.en["settings.section.layout"])
  const rows = collect(tree, (item) => item.kind === "settingsRow")
  expect(rows.map((row) => row.props.id)).toEqual([
    "osg-show-idle",
    "osg-verbose",
    "osg-max-columns",
    "osg-min-pane-width",
  ])
  const switches = collect(tree, (item) => item.kind === "switch")
  switches[0].props.onChange({ checked: false })
  switches[1].props.onChange({ checked: true })
  const selects = collect(tree, (item) => item.kind === "select")
  expect(selects[1].props.options.map((option: any) => option.value)).toEqual([
    "160",
    "200",
    "240",
    "280",
    "320",
    "400",
  ])
  selects[0].props.onChange({ value: "2" })
  selects[1].props.onChange({ value: "320" })
  expect(updates).toEqual([
    { showIdleSubagents: false },
    { verbose: true },
    { maxColumns: 2 },
    { minPaneWidth: 320 },
  ])
})
