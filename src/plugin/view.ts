import { visiblePanes } from "../shared/settings"
import { tileRows } from "../shared/tiling"
import type { ConnectionState, GridSettings, OutputItem, PaneModel, PaneStatus, ToolStatus } from "../shared/types"
import { toolIconKind } from "../view/tool-icons"

export type Translate = (key: string) => string

export type GridRenderOptions = {
  readonly snapshot?: { readonly connection: ConnectionState; readonly panes: readonly PaneModel[] }
  readonly settings: GridSettings
  readonly includeMain: boolean
  readonly width: number
  readonly loading?: boolean
  readonly emptyText?: string
  readonly t: Translate
}

const TOOL_TITLES: Record<string, string> = {
  bash: "Shell",
  shell: "Shell",
  read: "Read",
  write: "Write",
  edit: "Edit",
  multiedit: "Edit",
  patch: "Patch",
  glob: "Glob",
  grep: "Grep",
  list: "List",
  webfetch: "WebFetch",
  websearch: "WebSearch",
  task: "Task",
  subagent: "Task",
  todowrite: "Todo",
  question: "Question",
  skill: "Skill",
  execute: "Execute",
}

const NATIVE_TOOL_ICONS: Record<string, string> = {
  terminal: "terminal",
  file: "file-document",
  edit: "edit",
  search: "magnifying-glass",
  web: "globe",
  agent: "task",
  todo: "checklist",
  tool: "mcp",
}

export function toolTitle(name: string): string {
  const lower = name.toLowerCase()
  if (TOOL_TITLES[lower]) return TOOL_TITLES[lower]!
  return name ? `${name[0]!.toUpperCase()}${name.slice(1)}` : name
}

export function toolIconName(name: string): string {
  return NATIVE_TOOL_ICONS[toolIconKind(name)] ?? "mcp"
}

function statusKey(status: PaneStatus): string {
  if (status === "running") return "view.status.running"
  if (status === "error") return "view.status.error"
  return "view.status.idle"
}

function statusColor(status: PaneStatus): string {
  if (status === "running") return "accent"
  if (status === "error") return "status-danger"
  return "surface-3"
}

function toolStatusKey(status: ToolStatus): string {
  if (status === "streaming") return "view.tool.streaming"
  if (status === "running") return "view.tool.running"
  if (status === "error") return "view.tool.error"
  return "view.tool.completed"
}

function isWhitespaceCode(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13
}

export function breakLongRuns(text: string, maxChars: number): string {
  if (!Number.isFinite(maxChars) || maxChars < 8 || text.length <= maxChars) return text

  let run = 0
  let hasLongRun = false
  for (let i = 0; i < text.length; i++) {
    if (isWhitespaceCode(text.charCodeAt(i))) {
      run = 0
      continue
    }
    run++
    if (run > maxChars) {
      hasLongRun = true
      break
    }
  }
  if (!hasLongRun) return text

  const parts: string[] = []
  let index = 0
  const length = text.length
  while (index < length) {
    if (isWhitespaceCode(text.charCodeAt(index))) {
      let end = index + 1
      while (end < length && isWhitespaceCode(text.charCodeAt(end))) end++
      parts.push(text.slice(index, end))
      index = end
      continue
    }
    let end = index + 1
    while (end < length && !isWhitespaceCode(text.charCodeAt(end))) end++
    const runLength = end - index
    if (runLength > maxChars) {
      let pos = index
      while (pos < end) {
        if (pos > index) parts.push("\u200b")
        const next = Math.min(end, pos + maxChars)
        parts.push(text.slice(pos, next))
        pos = next
      }
    } else {
      parts.push(text.slice(index, end))
    }
    index = end
  }
  return parts.join("")
}

function renderToolBlock(
  ui: any,
  id: string,
  label: string,
  text: string,
  error: boolean,
  maxChars: number,
): any {
  const displayText = breakLongRuns(text, maxChars)
  return ui.col({ key: `${id}-${label}`, w: "full", minW: 0, shrink: true, gap: 3 }, [
    ui.text(label, {
      size: 10,
      weight: "medium",
      color: error ? "status-danger" : "text-weak",
    }),
    ui.box(
      {
        key: `${id}-${label}-body`,
        w: "full",
        minW: 0,
        shrink: true,
        pad: 6,
        radius: 4,
        fill: "bg-weak",
        border: "border-weak",
        clip: true,
      },
      [
        ui.text(displayText, {
          w: "full",
          minW: 0,
          shrink: true,
          size: 11,
          mono: true,
          color: error ? "status-danger" : "text-base",
          selectable: true,
          wrap: true,
        }),
      ],
    ),
  ])
}

function renderToolRow(
  ui: any,
  item: Extract<OutputItem, { kind: "tool" }>,
  settings: GridSettings,
  t: Translate,
  maxChars: number,
): any {
  const pending = item.status === "running" || item.status === "streaming"
  const failed = item.status === "error"
  const stateLabel = failed ? t("view.tool.error") : t(toolStatusKey(item.status))
  const mainChildren: any[] = [
    ui.icon(toolIconName(item.name), {
      key: `${item.id}-icon`,
      size: 14,
      role: "none",
      color: failed ? "status-danger" : pending ? "accent" : "icon-weak",
    }),
    ui.text(toolTitle(item.name), {
      key: `${item.id}-title`,
      size: 12,
      weight: "medium",
      color: failed ? "status-danger" : "text-base",
      noWrap: true,
      truncate: true,
      shrink: true,
      minW: 0,
    }),
  ]
  if (item.detail) {
    mainChildren.push(
      ui.text(item.detail, {
        key: `${item.id}-detail`,
        size: 11,
        mono: true,
        color: "text-weak",
        truncate: true,
        grow: 1,
        shrink: true,
        minW: 0,
      }),
    )
  } else {
    mainChildren.push(ui.spacer({ key: `${item.id}-spacer` }))
  }
  if (pending || failed) {
    mainChildren.push(
      ui.text(stateLabel, {
        key: `${item.id}-state`,
        size: 11,
        color: failed ? "status-danger" : "text-weak",
        noWrap: true,
        shrink: false,
      }),
    )
  }

  const children: any[] = [
    ui.row(
      {
        key: `${item.id}-row`,
        w: "full",
        minW: 0,
        shrink: true,
        gap: 6,
        align: "center",
      },
      mainChildren,
    ),
  ]
  if (settings.verbose) {
    if (item.input) children.push(renderToolBlock(ui, item.id, t("view.tool.input"), item.input, false, maxChars))
    if (item.output) children.push(renderToolBlock(ui, item.id, t("view.tool.output"), item.output, false, maxChars))
    if (item.error) children.push(renderToolBlock(ui, item.id, t("view.tool.errorLabel"), item.error, true, maxChars))
  }

  return ui.col(
    {
      key: item.id,
      w: "full",
      minW: 0,
      shrink: true,
      gap: 6,
      pad: 8,
      radius: 6,
      fill: "surface-2",
      border: "border-weak",
      clip: true,
    },
    children,
  )
}

function renderPane(
  ui: any,
  pane: PaneModel,
  settings: GridSettings,
  t: Translate,
  fillRow: boolean,
  maxTextChars: number,
): any {
  const statusLabel = t(statusKey(pane.status))
  const header: any[] = [
    ui.box({
      key: `${pane.sessionID}-status`,
      w: 8,
      h: 8,
      radius: 4,
      role: "status",
      fill: statusColor(pane.status),
      label: statusLabel,
      help: statusLabel,
    }),
    ui.col({ key: `${pane.sessionID}-heading`, grow: 1, minW: 0, gap: 1 }, [
      ui.text(pane.title, {
        key: `${pane.sessionID}-title`,
        role: "heading",
        size: 13,
        weight: "semibold",
        color: "text-strong",
        truncate: true,
        noWrap: true,
        minW: 0,
        shrink: true,
      }),
      ...(pane.model
        ? [
            ui.text(pane.model, {
              key: `${pane.sessionID}-model`,
              size: 11,
              color: "text-weak",
              truncate: true,
              noWrap: true,
              minW: 0,
              shrink: true,
            }),
          ]
        : []),
    ]),
    ui.row({ key: `${pane.sessionID}-aside`, shrink: true, gap: 6, align: "center" }, [
      ui.badge({
        key: `${pane.sessionID}-badge`,
        text: pane.isMain ? t("view.main") : t("view.sub"),
      }),
      ui.text(pane.agent, {
        key: `${pane.sessionID}-agent`,
        size: 11,
        color: "text-weak",
        truncate: true,
        noWrap: true,
        maxW: 140,
      }),
    ]),
  ]

  const bodyChildren: any[] = []
  if (pane.olderContentHidden) {
    bodyChildren.push(
      ui.text(t("view.olderHidden"), {
        key: `${pane.sessionID}-older-hidden`,
        size: 11,
        color: "text-weak",
        textAlign: "center",
      }),
    )
  }
  pane.items.forEach((item, index) => {
    const streaming = pane.status === "running" && index === pane.items.length - 1
    if (item.kind === "text") {
      bodyChildren.push(
        ui.markdown({
          key: item.id,
          w: "full",
          minW: 0,
          shrink: true,
          source: item.text,
          size: 13,
          lineHeight: 20,
          selectable: true,
          streaming,
        }),
      )
      return
    }
    if (item.kind === "reasoning") {
      if (!settings.verbose) return
      bodyChildren.push(
        ui.col(
          {
            key: item.id,
            w: "full",
            minW: 0,
            shrink: true,
            gap: 3,
            color: "text-weak",
          },
          [
            ui.text(t("view.reasoning"), {
              key: `${item.id}-label`,
              size: 11,
              weight: "medium",
              color: "text-weaker",
            }),
            ui.text(breakLongRuns(item.text, maxTextChars), {
              key: `${item.id}-thinking`,
              w: "full",
              minW: 0,
              shrink: true,
              size: 12,
              lineHeight: 18,
              color: "text-weak",
              selectable: true,
              wrap: true,
            }),
          ],
        ),
      )
      return
    }
    bodyChildren.push(renderToolRow(ui, item, settings, t, maxTextChars))
  })
  if (pane.status === "running" && pane.items.length === 0) {
    bodyChildren.push(
      ui.text(t("view.runningHint"), {
        key: `${pane.sessionID}-running`,
        size: 12,
        color: "text-weak",
      }),
    )
  }
  if (pane.truncated) {
    bodyChildren.push(
      ui.text(t("view.truncated"), {
        key: `${pane.sessionID}-truncated`,
        size: 11,
        color: "text-weak",
        textAlign: "center",
      }),
    )
  }

  const paneProps: Record<string, unknown> = {
    key: pane.sessionID,
    grow: 1,
    minW: 0,
    minH: 0,
    h: "full",
    shrink: true,
    fill: "surface-1",
    border: "border-weak",
    radius: 6,
    clip: 6,
    label: `${pane.title} — ${statusLabel}`,
  }
  if (fillRow) paneProps.w = "full"

  return ui.col(paneProps, [
    ui.row(
      {
        key: `${pane.sessionID}-header`,
        w: "full",
        minW: 0,
        shrink: true,
        px: 10,
        py: 8,
        gap: 8,
        align: "center",
      },
      header,
    ),
    ui.divider({ key: `${pane.sessionID}-divider` }),
    ui.col(
      {
        key: `${pane.sessionID}-body`,
        w: "full",
        grow: 1,
        minW: 0,
        minH: 0,
        shrink: true,
        gap: 10,
        pad: 10,
        scrollY: true,
        stickBottom: true,
        clip: true,
      },
      bodyChildren,
    ),
  ])
}

export function renderGrid(ui: any, options: GridRenderOptions): any {
  const { t, settings } = options
  const snapshot = options.snapshot
  const connection: ConnectionState = snapshot ? snapshot.connection : "waiting"
  const loading = options.loading === true || !snapshot
  const panes = snapshot ? snapshot.panes : []
  const base = options.includeMain ? panes : panes.filter((pane) => !pane.isMain)
  const shown = visiblePanes(base, settings)
  const width = Number.isFinite(options.width) && options.width > 0 ? options.width : 600
  const innerWidth = Math.max(0, width - 16)
  const rows = tileRows(shown.length, innerWidth, settings.minPaneWidth, settings.maxColumns, 8)

  const emptyLabel =
    options.emptyText ??
    (loading
      ? t("view.loading")
      : connection === "connected"
        ? t("view.empty")
        : connection === "unavailable"
          ? t("view.unavailable")
          : t("view.waiting"))

  const children: any[] = []
  const hasConnectionBanner = !loading && (connection === "waiting" || connection === "unavailable")
  if (hasConnectionBanner && shown.length > 0) {
    children.push(
      ui.box(
        {
          key: "connection-banner",
          role: connection === "unavailable" ? "alert" : "status",
          w: "full",
          px: 10,
          py: 6,
          radius: 6,
          fill: connection === "unavailable" ? "status-danger-bg" : "status-warning-bg",
          border: "border-weak",
        },
        [
          ui.text(connection === "unavailable" ? t("view.unavailable") : t("view.waiting"), {
            size: 12,
            color: "text-weak",
          }),
        ],
      ),
    )
  }

  if (shown.length === 0) {
    children.push(
      ui.col({ key: "empty", role: "status", w: "full", grow: 1, center: true, gap: 6 }, [
        ui.text(emptyLabel, { size: 13, color: "text-weak" }),
      ]),
    )
  } else {
    const rowNodes: any[] = []
    let offset = 0
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
      const size = rows[rowIndex] ?? 0
      const rowPanes = shown.slice(offset, offset + size)
      offset += size
      const paneCount = Math.max(1, rowPanes.length)
      const paneWidth = Math.max(1, (innerWidth - 8 * (paneCount - 1)) / paneCount)
      // 11pt mono averages ~6.6pt per glyph; keep some room for nested padding/borders.
      const maxTextChars = Math.max(16, Math.floor((paneWidth - 48) / 6.6))
      rowNodes.push(
        ui.row(
          {
            key: `row-${rowIndex}`,
            w: "full",
            grow: 1,
            gap: 8,
            minW: 0,
            minH: 0,
            shrink: true,
            align: "stretch",
          },
          rowPanes.map((pane) =>
            renderPane(ui, pane, settings, t, rowPanes.length === 1, maxTextChars),
          ),
        ),
      )
    }
    children.push(
      ui.col(
        {
          key: "grid",
          w: "full",
          grow: 1,
          gap: 8,
          minW: 0,
          minH: 0,
          shrink: true,
          clip: true,
        },
        rowNodes,
      ),
    )
  }

  return ui.col(
    {
      key: "subagent-grid-root",
      w: "full",
      h: "full",
      minW: 0,
      minH: 0,
      shrink: true,
      clip: true,
      fill: "bg-base",
      color: "text-base",
      pad: 8,
      gap: 8,
    },
    children,
  )
}

export function renderSettings(
  ui: any,
  view: any,
  settings: GridSettings,
  update: (patch: Partial<GridSettings>) => void,
  t: Translate,
): any {
  const maxColumnOptions = ["1", "2", "3", "4"].map((value) => ({ value, label: value }))
  const baseMinPaneWidths = [160, 200, 240, 320, 400]
  const minPaneWidths = baseMinPaneWidths.includes(settings.minPaneWidth)
    ? baseMinPaneWidths
    : [...baseMinPaneWidths, settings.minPaneWidth].sort((a, b) => a - b)
  const minPaneOptions = minPaneWidths.map((value) => ({ value: String(value), label: `${value} px` }))

  return ui.col({ key: "subagent-grid-settings", w: "full", gap: 16 }, [
    ui.settingsList({ key: "settings-content", title: t("settings.section.content") }, [
      ui.settingsRow(
        {
          id: "osg-show-idle",
          title: t("settings.showIdle.title"),
          description: t("settings.showIdle.description"),
        },
        ui.switch({
          key: "osg-show-idle-switch",
          label: t("settings.showIdle.title"),
          checked: settings.showIdleSubagents,
          onChange: view.Handler((event: any) => {
            update({ showIdleSubagents: event?.checked === true })
          }),
        }),
      ),
      ui.settingsRow(
        {
          id: "osg-verbose",
          title: t("settings.verbose.title"),
          description: t("settings.verbose.description"),
        },
        ui.switch({
          key: "osg-verbose-switch",
          label: t("settings.verbose.title"),
          checked: settings.verbose,
          onChange: view.Handler((event: any) => {
            update({ verbose: event?.checked === true })
          }),
        }),
      ),
    ]),
    ui.settingsList({ key: "settings-layout", title: t("settings.section.layout") }, [
      ui.settingsRow(
        {
          id: "osg-max-columns",
          title: t("settings.maxColumns.title"),
          description: t("settings.maxColumns.description"),
        },
        ui.select({
          key: "osg-max-columns-select",
          label: t("settings.maxColumns.title"),
          options: maxColumnOptions,
          value: String(settings.maxColumns),
          onChange: view.Handler((event: any) => {
            const value = Number(event?.value)
            if (Number.isFinite(value)) update({ maxColumns: value })
          }),
        }),
      ),
      ui.settingsRow(
        {
          id: "osg-min-pane-width",
          title: t("settings.minPaneWidth.title"),
          description: t("settings.minPaneWidth.description"),
        },
        ui.select({
          key: "osg-min-pane-width-select",
          label: t("settings.minPaneWidth.title"),
          options: minPaneOptions,
          value: String(settings.minPaneWidth),
          onChange: view.Handler((event: any) => {
            const value = Number(event?.value)
            if (Number.isFinite(value)) update({ minPaneWidth: value })
          }),
        }),
      ),
    ]),
  ])
}
