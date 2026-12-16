import { expect, test } from "bun:test"
import { collectPluginStyles, composeThemeCss } from "../src/window/theme"

test("collectPluginStyles keeps active theme plugin styles and skips own, unrelated and blank entries", () => {
  const styles = collectPluginStyles(
    [
      {
        plugin: "opencode-subagent-grid",
        textContent: ':root[data-theme="dracula-vivid:dracula-vivid"] .osg-root { color: red; }',
      },
      { plugin: "dracula-vivid", textContent: ':root[data-theme="dracula-vivid:dracula-vivid"] h1 { color: purple; }' },
      { plugin: "details", textContent: '[data-color-scheme="dark"] .session-summary-card { color: white; }' },
      { plugin: "file", textContent: "[data-theme=dark] file-tree-container { color-scheme: dark; }" },
      { plugin: "empty", textContent: "   " },
      { textContent: ':root[data-theme="other"] .x { color: blue; }' },
    ],
    "opencode-subagent-grid",
    "dracula-vivid:dracula-vivid",
  )
  expect(styles).toEqual([':root[data-theme="dracula-vivid:dracula-vivid"] h1 { color: purple; }'])
})

test("collectPluginStyles does not match a theme id as a substring of another theme selector", () => {
  const styles = collectPluginStyles(
    [
      { plugin: "dracula-vivid", textContent: ':root[data-theme="dracula-vivid:dracula-vivid"] h1 { color: purple; }' },
      { plugin: "dracula", textContent: ':root[data-theme="dracula"] { color: red; }' },
    ],
    "opencode-subagent-grid",
    "dracula",
  )
  expect(styles).toEqual([':root[data-theme="dracula"] { color: red; }'])
})

test("collectPluginStyles skips plugin styles when the active theme id is empty", () => {
  expect(
    collectPluginStyles(
      [{ plugin: "dracula-vivid", textContent: ':root[data-theme="dracula-vivid:dracula-vivid"] h1 { color: purple; }' }],
      "opencode-subagent-grid",
      "",
    ),
  ).toEqual([])
})

test("collectPluginStyles ignores comments mentioning data-theme without a matching selector", () => {
  const styles = collectPluginStyles(
    [
      {
        plugin: "acme",
        textContent: '/* data-theme="acme:midnight" */ [data-color-scheme="dark"] .x { color: white; }',
      },
    ],
    "opencode-subagent-grid",
    "acme:midnight",
  )
  expect(styles).toEqual([])
})

test("composeThemeCss keeps host theme first, computed vars second, plugin theme styles last", () => {
  const css = composeThemeCss({
    theme: ":root { --background-base: #191A21; }",
    declarations: ["--v2-text-text-base: #F8F8F2;"],
    pluginStyles: ['[data-component=markdown] h1 { color: purple; }'],
  })
  expect(css).toBe(
    [
      ":root { --background-base: #191A21; }",
      ":root { --v2-text-text-base: #F8F8F2; }",
      "[data-component=markdown] h1 { color: purple; }",
    ].join("\n"),
  )
})

test("composeThemeCss omits empty sections", () => {
  expect(composeThemeCss({ theme: "", declarations: [], pluginStyles: ["  "] })).toBe("")
})
