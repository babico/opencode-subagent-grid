import { expect, test } from "bun:test"
import { toolIconKind } from "../src/view/tool-icons"

test("toolIconKind maps common tool names to icon kinds", () => {
  expect(toolIconKind("bash")).toBe("terminal")
  expect(toolIconKind("shell")).toBe("terminal")
  expect(toolIconKind("read")).toBe("file")
  expect(toolIconKind("write")).toBe("edit")
  expect(toolIconKind("patch")).toBe("edit")
  expect(toolIconKind("glob")).toBe("search")
  expect(toolIconKind("grep")).toBe("search")
  expect(toolIconKind("webfetch")).toBe("web")
  expect(toolIconKind("task")).toBe("agent")
  expect(toolIconKind("todowrite")).toBe("todo")
  expect(toolIconKind("unknown_tool")).toBe("tool")
})
