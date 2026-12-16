import { createEffect, createMemo, createSignal, For, Index, onCleanup, onMount, Show } from "solid-js"
import type { Component } from "solid-js"
import { visiblePanes } from "../shared/settings"
import { tileRows } from "../shared/tiling"
import type { ConnectionState, GridSettings, PaneModel, ViewLabels } from "../shared/types"
import { Pane } from "./Pane"

export function Grid(props: {
  panes: readonly PaneModel[]
  locale: string
  settings: GridSettings
  connection: ConnectionState
  labels: ViewLabels
  loading?: boolean
  includeMain?: boolean
  textRenderer?: Component<{ text: string }>
  iconRenderer?: Component<{ name: string }>
}) {
  const [width, setWidth] = createSignal(600)
  let root: HTMLDivElement | undefined

  onMount(() => {
    const el = root
    if (!el) return
    const measure = () => {
      const current = el.clientWidth
      if (current > 0) setWidth(current)
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width
      if (typeof next === "number") setWidth(next)
    })
    observer.observe(el)
    onCleanup(() => observer.disconnect())
  })

  const base = createMemo(() =>
    props.includeMain === false ? props.panes.filter((pane) => !pane.isMain) : props.panes,
  )
  const shown = createMemo(() => visiblePanes(base(), props.settings))
  const ids = createMemo(() => shown().map((pane) => pane.sessionID))
  const panesById = createMemo(() => {
    const map = new Map<string, PaneModel>()
    for (const pane of shown()) map.set(pane.sessionID, pane)
    return map
  })
  const lastById = new Map<string, PaneModel>()
  const placeholderPane = (id: string): PaneModel => ({
    sessionID: id,
    isMain: false,
    agent: "",
    title: id,
    status: "idle",
    items: [],
    truncated: false,
    olderContentHidden: false,
  })
  const paneFor = (id: string): PaneModel => {
    const pane = panesById().get(id)
    if (pane) lastById.set(id, pane)
    return pane ?? lastById.get(id) ?? placeholderPane(id)
  }
  createEffect(() => {
    const active = new Set(ids())
    for (const id of lastById.keys()) if (!active.has(id)) lastById.delete(id)
  })
  const rows = createMemo(() =>
    tileRows(ids().length, width(), props.settings.minPaneWidth, props.settings.maxColumns),
  )
  const emptyLabel = () => {
    if (props.loading) return props.labels.loading
    if (props.connection === "connected") return props.labels.empty
    if (props.connection === "unavailable") return props.labels.unavailable
    return props.labels.waiting
  }

  return (
    <div ref={root} class="osg-root">
      <Show when={props.connection === "waiting" || props.connection === "unavailable"}>
        <div class="osg-banner">
          {props.connection === "waiting" ? props.labels.waiting : props.labels.unavailable}
        </div>
      </Show>
      <Show when={shown().length > 0} fallback={<div class="osg-empty">{emptyLabel()}</div>}>
        <div class="osg-grid">
          <Index each={rows()}>
            {(rowSize, rowIndex) => {
              const rowIds = createMemo(() => {
                const sizes = rows()
                let start = 0
                for (let i = 0; i < rowIndex; i++) start += sizes[i] ?? 0
                return ids().slice(start, start + rowSize())
              })
              return (
                <div class="osg-row">
                  <For each={rowIds()}>
                    {(id) => (
                      <Pane
                        pane={() => paneFor(id)}
                        labels={props.labels}
                        renderText={props.textRenderer}
                        renderIcon={props.iconRenderer}
                      />
                    )}
                  </For>
                </div>
              )
            }}
          </Index>
        </div>
      </Show>
    </div>
  )
}
