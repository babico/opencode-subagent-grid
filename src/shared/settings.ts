import type { GridSettings, PaneModel } from "./types"

export const DEFAULT_GRID_SETTINGS: GridSettings = {
  showIdleSubagents: true,
  maxColumns: 4,
  minPaneWidth: 240,
  verbose: false,
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed =
    typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(min, Math.min(max, Math.round(parsed)))
}

export function normalizeSettings(raw: unknown): GridSettings {
  const record = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  return {
    showIdleSubagents:
      typeof record.showIdleSubagents === "boolean"
        ? record.showIdleSubagents
        : DEFAULT_GRID_SETTINGS.showIdleSubagents,
    maxColumns: clampInt(record.maxColumns, 1, 4, DEFAULT_GRID_SETTINGS.maxColumns),
    minPaneWidth: clampInt(record.minPaneWidth, 120, 480, DEFAULT_GRID_SETTINGS.minPaneWidth),
    verbose: typeof record.verbose === "boolean" ? record.verbose : DEFAULT_GRID_SETTINGS.verbose,
  }
}

export function visiblePanes(panes: readonly PaneModel[], settings: GridSettings): readonly PaneModel[] {
  if (settings.showIdleSubagents) return panes
  return panes.filter((pane) => pane.isMain || pane.status !== "idle")
}
