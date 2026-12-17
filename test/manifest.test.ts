import { expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { messages } from "../src/i18n"

const root = path.resolve(import.meta.dir, "..")
const read = (file: string) => readFileSync(path.join(root, file), "utf8")
const pkg = JSON.parse(read("package.json"))
const manifest = read("gui/plugin.toml")

function tomlString(key: string): string | undefined {
  const match = manifest.match(new RegExp(`^${key}\\s*=\\s*"([^"]*)"`, "m"))
  return match?.[1]
}

test("package exports the Rune 2.6 GUI manifest folder", () => {
  expect(pkg.exports["./gui-experimental"]).toBe("./gui/plugin.toml")
  expect(pkg.files).toContain("gui")
  expect(pkg.devDependencies["@opencode/plugin"]).toBe("2.6.1")
  expect(existsSync(path.join(root, "gui", "plugin.toml"))).toBe(true)
})

test("plugin.toml satisfies the Rune plugin manifest contract", () => {
  expect(pkg.version).toMatch(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/)
  expect(tomlString("id")).toMatch(/^[a-z][a-z0-9-]{0,63}$/)
  expect(tomlString("version")).toBe(pkg.version)
  expect(tomlString("contract")).toMatch(/^\d+\.\d+$/)
  expect(tomlString("name")).toBe("Subagent Grid")
  expect(tomlString("license")).toBe("WTFPL")
  const entry = tomlString("entry") ?? "init.js"
  expect(entry).toMatch(/^[A-Za-z0-9_./-]+\.js$/)
  expect(existsSync(path.join(root, "gui", entry))).toBe(true)
  expect(manifest).toContain('capabilities = ["windows"]')
  expect(manifest).toMatch(/\[\[stores\]\]\s+name = "settings"\s+scope = "global"/)
  expect(manifest).toContain('id = "osg-show-idle"')
  expect(manifest).toContain('id = "osg-verbose"')
  expect(manifest).toContain('id = "osg-max-columns"')
  expect(manifest).toContain('id = "osg-min-pane-width"')
})

test("locale catalogs match src/i18n.ts catalogs", () => {
  for (const lang of ["en", "tr"] as const) {
    const catalog = JSON.parse(read(`gui/locales/${lang}.json`))
    expect(catalog).toEqual(messages[lang])
  }
})

test("built GUI bundle is CommonJS and uses host-provided modules", () => {
  const bundle = read("gui/init.js")
  expect(bundle).toContain('require("@opencode/plugin")')
  expect(bundle).toContain('require("@opencode/ui")')
  expect(bundle).toContain("defineWindow")
  expect(bundle).toContain("module.exports")
  expect(bundle).not.toMatch(/^\s*import\s+/m)
  expect(bundle).not.toMatch(/^\s*export\s+/m)
})
