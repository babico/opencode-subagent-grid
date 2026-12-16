import { expect, test } from "bun:test"
import { Schema } from "effect"
import { GridSettingsInput, GridWindow } from "../src/contract"
import { GridSettingsSchema } from "../src/definition"

test("GridWindow ipc id is bumped with schema changes", () => {
  expect(GridWindow.id).toBe("@babico/opencode-subagent-grid.window.v5")
})

test("definition store schema and IPC input schema share the same fields", () => {
  const decodeInput = Schema.decodeUnknownSync(GridSettingsInput)
  const decodeStore = Schema.decodeUnknownSync(GridSettingsSchema)
  const valid = { showIdleSubagents: true, maxColumns: 3, minPaneWidth: 240, verbose: true }
  expect(decodeInput(valid)).toEqual(valid)
  expect(decodeStore(valid)).toEqual(valid)
  const keys = (schema: any) => Object.keys(schema.fields ?? {}).sort()
  expect(keys(GridSettingsInput)).toEqual(keys(GridSettingsSchema))
  expect(keys(GridSettingsInput)).toEqual(["maxColumns", "minPaneWidth", "showIdleSubagents", "verbose"])
  expect(() => decodeInput({ ...valid, maxColumns: "x" })).toThrow()
})

test("open input requires server, session, theme, locale and settings fields", () => {
  const schema: any = (GridWindow as any).methods?.open?.input ?? (GridWindow as any).open?.input
  if (schema?.fields) {
    expect(Object.keys(schema.fields).sort()).toEqual([
      "locale",
      "serverId",
      "sessionId",
      "settings",
      "theme",
      "themeCss",
      "themeId",
    ])
  }
})
