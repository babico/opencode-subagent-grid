import { expect, test } from "bun:test"
import { DEFAULT_GRID_SETTINGS, normalizeSettings, visiblePanes } from "../src/shared/settings"
import type { PaneModel, PaneStatus } from "../src/shared/types"

const pane = (sessionID: string, isMain: boolean, status: PaneStatus): PaneModel => ({
  sessionID,
  isMain,
  agent: "general",
  title: sessionID,
  status,
  items: [],
  truncated: false,
  olderContentHidden: false,
})

test("normalizeSettings clamps/defaults bad values", () => {
  expect(normalizeSettings(undefined)).toEqual(DEFAULT_GRID_SETTINGS)
  expect(normalizeSettings(null)).toEqual(DEFAULT_GRID_SETTINGS)
  expect(normalizeSettings("çöp")).toEqual(DEFAULT_GRID_SETTINGS)
  expect(normalizeSettings({})).toEqual(DEFAULT_GRID_SETTINGS)
  expect(normalizeSettings({ verbose: "yes" }).verbose).toBe(false)
  expect(
    normalizeSettings({
      maxColumns: 9,
      minPaneWidth: 5,
      showIdleSubagents: false,
    }),
  ).toEqual({ showIdleSubagents: false, maxColumns: 4, minPaneWidth: 120, verbose: false })
  expect(normalizeSettings({ maxColumns: 0, minPaneWidth: 999, verbose: true })).toMatchObject({
    maxColumns: 1,
    minPaneWidth: 480,
    verbose: true,
  })
  expect(normalizeSettings({ maxColumns: 2.4 }).maxColumns).toBe(2)
  expect(normalizeSettings({ maxColumns: 2.6, minPaneWidth: "300" })).toEqual({
    showIdleSubagents: true,
    maxColumns: 3,
    minPaneWidth: 300,
    verbose: false,
  })
  expect(normalizeSettings({ minPaneWidth: 119.6 }).minPaneWidth).toBe(120)
  expect(normalizeSettings({ maxColumns: 500 }).maxColumns).toBe(4)
})

test("visiblePanes hides idle subagents only when showIdleSubagents=false; keeps main, running, error", () => {
  const panes = [
    pane("main", true, "idle"),
    pane("run", false, "running"),
    pane("err", false, "error"),
    pane("done", false, "idle"),
  ]
  expect(
    visiblePanes(panes, { ...DEFAULT_GRID_SETTINGS, showIdleSubagents: false }).map((p) => p.sessionID),
  ).toEqual(["main", "run", "err"])
  expect(visiblePanes(panes, DEFAULT_GRID_SETTINGS)).toHaveLength(4)
})
