export function tileColumns(count: number, width: number, minPaneWidth = 240, maxColumns = 4): number {
  if (!Number.isFinite(count) || count <= 1) return 1
  const base = Math.ceil(Math.sqrt(count))
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 0
  const safeMinWidth = Number.isFinite(minPaneWidth) && minPaneWidth > 0 ? minPaneWidth : 240
  const safeMaxColumns = Number.isFinite(maxColumns) && maxColumns >= 1 ? Math.floor(maxColumns) : 4
  const room = Math.max(1, Math.floor(safeWidth / safeMinWidth))
  return Math.max(1, Math.min(base, room, safeMaxColumns))
}

/**
 * Balances panes across rows so no row leaves an empty cell. Each row's panes share that row's
 * width equally, so e.g. 5 panes become [3, 2] (three on top, two wider panes below).
 */
export function tileRows(count: number, width: number, minPaneWidth = 240, maxColumns = 4): number[] {
  if (!Number.isFinite(count) || count <= 0) return []
  if (count === 1) return [1]
  const cols = tileColumns(count, width, minPaneWidth, maxColumns)
  const rowCount = Math.ceil(count / cols)
  const base = Math.floor(count / rowCount)
  const remainder = count % rowCount
  const rows: number[] = []
  for (let i = 0; i < rowCount; i++) rows.push(base + (i < remainder ? 1 : 0))
  return rows
}
