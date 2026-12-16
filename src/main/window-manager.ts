import { app, BrowserWindow, ipcMain } from "electron"
import { appendFileSync, lstatSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { MainContext } from "@opencode/plugin/gui/main"
import standaloneHtml from "../../dist/standalone/index.html?raw"
import standalonePreload from "../../dist/standalone/preload.cjs?raw"
import standaloneRenderer from "../../dist/standalone/renderer.js?raw"
import { familyKey, resolveRootID } from "../shared/family"
import { normalizeSettings } from "../shared/settings"
import type { GridSettings, GridState, ThemeMode } from "../shared/types"
import type { Aggregator, AggregatorApi } from "./aggregator"
import { createAggregator } from "./aggregator"
import { createServerApi } from "./api"
import { createSerial } from "./serial"

const STATE_CHANNEL = "opencode-subagent-grid:state"
const READY_CHANNEL = "opencode-subagent-grid:ready"

export type OpenWindowInput = {
  serverId: string
  sessionId: string
  theme: string
  themeId: string
  themeCss: string
  locale: string
  settings: unknown
}

export type WindowPreferencesInput = {
  theme: string
  themeId: string
  themeCss: string
  locale: string
  settings: unknown
}

type WindowRecord = {
  familyKey: string
  window: BrowserWindow
  api: AggregatorApi
  rootID: string
  aggregator?: Aggregator
  lastState: GridState
  ready: boolean
  theme: ThemeMode
  themeId: string
  themeCss: string
  locale: string
  settings: GridSettings
  ownerWindowId?: number
  webContentsId: number
}

export type WindowManager = {
  open(input: OpenWindowInput, ownerWindowId: number): Promise<void>
  preferences(ownerWindowId: number, input: WindowPreferencesInput): void
  dispose(): void
}

export type WindowManagerContext = Pick<
  MainContext,
  "serverEndpoints" | "windows" | "log"
>

function normalizeTheme(value: unknown): ThemeMode {
  return value === "dark" ? "dark" : "light"
}

function normalizeLocale(value: unknown): string {
  return typeof value === "string" && value ? value : "en"
}

function normalizeThemeId(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, 500) : ""
}

function normalizeThemeCss(value: unknown): string {
  return typeof value === "string" ? value.slice(0, 500_000) : ""
}

function cleanWindowTitle(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback
  const cleaned = value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()
  return cleaned || fallback
}

type RuntimeProcess = {
  readonly env?: Record<string, string | undefined>
  readonly pid?: number
}

function runtimeProcess(): RuntimeProcess | undefined {
  return (globalThis as { process?: RuntimeProcess }).process
}

function debugEnabled(): boolean {
  return runtimeProcess()?.env?.OPENCODE_SUBAGENT_GRID_DEBUG === "1"
}

export function createWindowManager(ctx: WindowManagerContext): WindowManager {
  const records = new Map<string, WindowRecord>()
  const serial = createSerial()
  let disposed = false

  function ensureStandaloneAssets(): string {
    const userData = path.resolve(app.getPath("userData"))
    const dir = path.join(userData, "opencode-subagent-grid", "standalone")
    const files: readonly [string, string][] = [
      ["index.html", standaloneHtml],
      ["preload.cjs", standalonePreload],
      ["renderer.js", standaloneRenderer],
    ]
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const dirStat = lstatSync(dir)
      if (!dirStat.isDirectory()) throw new Error(`standalone asset path is not a real directory: ${dir}`)
      const resolvedDir = path.resolve(dir)
      if (resolvedDir !== userData && !resolvedDir.startsWith(`${userData}${path.sep}`)) {
        throw new Error(`standalone asset path escapes userData: ${dir}`)
      }
      for (const [name, content] of files) {
        const target = path.join(dir, name)
        let existing: string | undefined
        try {
          const stat = lstatSync(target)
          if (stat.isFile()) existing = readFileSync(target, "utf8")
        } catch {
          existing = undefined
        }
        if (existing !== content) {
          const temp = path.join(dir, `.${name}.${runtimeProcess()?.pid ?? 0}.${Date.now()}.tmp`)
          try {
            writeFileSync(temp, content, { encoding: "utf8", mode: 0o600 })
            renameSync(temp, target)
          } catch (error) {
            try {
              lstatSync(temp)
              unlinkSync(temp)
            } catch {
              // ignore temp cleanup errors
            }
            throw error
          }
        }
        const finalStat = lstatSync(target)
        if (!finalStat.isFile()) throw new Error(`standalone asset is not a regular file: ${name}`)
        if (readFileSync(target, "utf8") !== content) {
          throw new Error(`standalone asset integrity check failed: ${name}`)
        }
      }
      return dir
    } catch (error) {
      ctx.log.write("error", "subagent grid asset extraction failed", { error: String(error) })
      throw error
    }
  }

  function standalonePath(file: string): string {
    return path.join(ensureStandaloneAssets(), file)
  }

  function debug(event: string, data: Record<string, unknown>): void {
    if (!debugEnabled()) return
    try {
      const dir = path.join(app.getPath("userData"), "opencode-subagent-grid")
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const target = path.join(dir, "debug.log")
      try {
        if (statSync(target).size > 1_000_000) return
      } catch {
        // file does not exist yet
      }
      appendFileSync(target, `${new Date().toISOString()} ${event} ${JSON.stringify(data)}\n`, "utf8")
    } catch {
      // diagnostics must never break opening a window
    }
  }

  function inspect(record: WindowRecord): void {
    if (!debugEnabled()) return
    if (record.window.isDestroyed()) return
    record.window.webContents
      .executeJavaScript(
        `(() => {
          const style = document.getElementById("oc-theme-runtime")
          const root = document.querySelector(".osg-root")
          const markdown = document.querySelector('[data-component="markdown"]')
          const accent = document.querySelector(
            '[data-component="markdown"] :is(h1, h2, h3, strong, em, code, blockquote)',
          )
          return {
            runtimeLen: style ? style.textContent.length : -1,
            themeAttr: document.documentElement.dataset.theme ?? null,
            schemeAttr: document.documentElement.dataset.colorScheme ?? null,
            bg: root ? getComputedStyle(root).backgroundColor : null,
            color: root ? getComputedStyle(root).color : null,
            markdownColor: markdown ? getComputedStyle(markdown).color : null,
            accentColor: accent ? getComputedStyle(accent).color : null,
          }
        })()`,
      )
      .then((result) => debug("inspect", result))
      .catch((error) => debug("inspectError", { error: String(error) }))
  }

  function sendState(record: WindowRecord, includeThemeCss = true): void {
    if (!record.ready) return
    if (record.window.isDestroyed()) return
    if (includeThemeCss) {
      record.window.webContents.send(STATE_CHANNEL, record.lastState)
      return
    }
    const state = { ...record.lastState }
    delete state.themeCss
    record.window.webContents.send(STATE_CHANNEL, state)
  }

  function applyPreferences(
    record: WindowRecord,
    theme: ThemeMode,
    themeId: string,
    locale: string,
    settings: GridSettings,
    themeCss: string,
  ): void {
    record.theme = theme
    record.themeId = themeId
    record.themeCss = themeCss
    record.locale = locale
    record.settings = settings
    record.lastState = { ...record.lastState, theme, themeId, themeCss, locale, settings }
    record.aggregator?.setVerbose(settings.verbose)
  }

  const onReady = (event: { sender: { id: number } }): void => {
    const sender = event?.sender
    if (!sender) return
    for (const record of records.values()) {
      const matches =
        record.webContentsId === sender.id ||
        (!record.window.isDestroyed() && record.window.webContents === (sender as any))
      if (!matches) continue
      record.ready = true
      sendState(record)
      setTimeout(() => inspect(record), 900)
    }
  }

  ipcMain.on(READY_CHANNEL, onReady as any)

  const removeWindowListener = ctx.windows.on("close", (win) => {
    for (const record of records.values()) {
      if (record.ownerWindowId === win.id) {
        record.ownerWindowId = undefined
      }
    }
  })

  function cleanupRecord(key: string, record: WindowRecord): void {
    if (records.get(key) === record) records.delete(key)
    const aggregator = record.aggregator
    record.aggregator = undefined
    try {
      aggregator?.dispose()
    } catch {
      // ignore cleanup errors
    }
  }

  function open(input: OpenWindowInput, ownerWindowId: number): Promise<void> {
    const theme = normalizeTheme(input.theme)
    const themeId = normalizeThemeId(input.themeId)
    const themeCss = normalizeThemeCss(input.themeCss)
    const locale = normalizeLocale(input.locale)
    const settings = normalizeSettings(input.settings)
    debug("open", { theme, themeId, themeCssLen: themeCss.length, verbose: settings.verbose })

    return serial.run(async () => {
      if (disposed) throw new Error("window manager disposed")
      const endpoint = ctx.serverEndpoints.get(input.serverId)
      if (!endpoint) throw new Error("server unavailable")
      const api = createServerApi(endpoint)
      const rootID = await resolveRootID(api, input.sessionId)
      if (disposed) throw new Error("window manager disposed")
      const key = familyKey(input.serverId, rootID)

      const existing = records.get(key)
      if (existing) {
        if (!existing.window.isDestroyed()) {
          existing.ownerWindowId = ownerWindowId
          applyPreferences(existing, theme, themeId, locale, settings, themeCss)
          sendState(existing)
          existing.window.show()
          existing.window.focus()
          return
        }
        cleanupRecord(key, existing)
      }

      const info = await api.session.get({ sessionID: rootID })
      if (disposed) throw new Error("window manager disposed")
      const win = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 640,
        minHeight: 480,
        title: `${cleanWindowTitle(info.title, rootID)} — Subagent Grid`,
        show: false,
        backgroundColor: theme === "dark" ? "#161616" : "#ffffff",
        webPreferences: {
          preload: standalonePath("preload.cjs"),
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          webSecurity: true,
          webviewTag: false,
          allowRunningInsecureContent: false,
          spellcheck: false,
        },
      })

      const record: WindowRecord = {
        familyKey: key,
        window: win,
        api,
        rootID,
        lastState: { connection: "waiting", panes: [], theme, themeId, themeCss, locale, settings },
        ready: false,
        theme,
        themeId,
        themeCss,
        locale,
        settings,
        ownerWindowId,
        webContentsId: win.webContents.id,
      }

      win.webContents.on("will-navigate", (event: any) => {
        event?.preventDefault?.()
      })
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
      win.once("ready-to-show", () => {
        if (!win.isDestroyed()) win.show()
      })
      win.on("closed", () => {
        cleanupRecord(key, record)
      })
      win.webContents.on("render-process-gone", () => {
        cleanupRecord(key, record)
        if (!win.isDestroyed()) win.destroy()
      })

      records.set(key, record)

      record.aggregator = createAggregator({
        api,
        rootID,
        verbose: settings.verbose,
        resolveApi: () => {
          const next = ctx.serverEndpoints.get(input.serverId)
          return next ? createServerApi(next) : undefined
        },
        emit: (snapshot) => {
          record.lastState = {
            ...snapshot,
            theme: record.theme,
            themeId: record.themeId,
            themeCss: record.themeCss,
            locale: record.locale,
            settings: record.settings,
          }
          sendState(record, false)
        },
      })

      try {
        await win.loadFile(standalonePath("index.html"))
      } catch (error) {
        cleanupRecord(key, record)
        if (!win.isDestroyed()) win.destroy()
        throw error
      }
      if (disposed) {
        cleanupRecord(key, record)
        if (!win.isDestroyed()) win.destroy()
        throw new Error("window manager disposed")
      }

      const aggregator = record.aggregator
      if (aggregator) {
        void aggregator.start().catch((error) => {
          ctx.log.write("error", "subagent grid aggregator failed", { error: String(error) })
        })
      }
    })
  }

  function preferences(ownerWindowId: number, input: WindowPreferencesInput): void {
    const theme = normalizeTheme(input.theme)
    const themeId = normalizeThemeId(input.themeId)
    const themeCss = normalizeThemeCss(input.themeCss)
    const locale = normalizeLocale(input.locale)
    const settings = normalizeSettings(input.settings)
    debug("preferences", {
      ownerWindowId,
      theme,
      themeId,
      themeCssLen: themeCss.length,
      records: records.size,
    })
    for (const record of records.values()) {
      if (record.ownerWindowId !== ownerWindowId) continue
      applyPreferences(record, theme, themeId, locale, settings, themeCss)
      sendState(record)
      setTimeout(() => inspect(record), 600)
    }
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    ipcMain.removeListener(READY_CHANNEL, onReady as any)
    try {
      removeWindowListener()
    } catch {
      // ignore listener removal errors
    }
    for (const record of records.values()) {
      const aggregator = record.aggregator
      record.aggregator = undefined
      try {
        aggregator?.dispose()
      } catch {
        // ignore cleanup errors
      }
      try {
        if (!record.window.isDestroyed()) record.window.destroy()
      } catch {
        // ignore destroy errors
      }
    }
    records.clear()
  }

  return { open, preferences, dispose }
}
