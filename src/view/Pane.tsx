import { createEffect, createMemo, createSignal, Index, Match, Show, Switch } from "solid-js"
import type { Accessor, Component } from "solid-js"
import { Dynamic } from "solid-js/web"
import type { OutputItem, PaneModel, PaneStatus, ViewLabels } from "../shared/types"
import { MarkdownText } from "./MarkdownText"
import { ToolIcon } from "./ToolIcon"

type TextItem = Extract<OutputItem, { kind: "text" }>
type ReasoningItem = Extract<OutputItem, { kind: "reasoning" }>
type ToolItem = Extract<OutputItem, { kind: "tool" }>

function toolLabel(status: ToolItem["status"], labels: ViewLabels): string {
  switch (status) {
    case "streaming":
      return labels.toolStreaming
    case "completed":
      return labels.toolCompleted
    case "error":
      return labels.toolError
    default:
      return labels.toolRunning
  }
}

function statusLabel(status: PaneStatus, labels: ViewLabels): string {
  if (status === "running") return labels.statusRunning
  if (status === "error") return labels.statusError
  return labels.statusIdle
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

function toolTitle(name: string): string {
  const lower = name.toLowerCase()
  if (TOOL_TITLES[lower]) return TOOL_TITLES[lower]!
  return name ? `${name[0]!.toUpperCase()}${name.slice(1)}` : name
}

function TextBlock(props: { item: Accessor<TextItem>; render?: Component<{ text: string }> }) {
  return (
    <div data-component="text-part" data-timeline-part-id={props.item().id}>
      <div data-slot="text-part-body">
        <Show when={props.render} fallback={<MarkdownText text={props.item().text} />}>
          <Dynamic component={props.render!} text={props.item().text} />
        </Show>
      </div>
    </div>
  )
}

function ReasoningBlock(props: {
  item: Accessor<ReasoningItem>
  labels: ViewLabels
  render?: Component<{ text: string }>
}) {
  return (
    <div class="osg-reasoning" data-component="reasoning-part">
      <div class="osg-reasoning-label">{props.labels.reasoning}</div>
      <Show when={props.render} fallback={<MarkdownText text={props.item().text} />}>
        <Dynamic component={props.render!} text={props.item().text} />
      </Show>
    </div>
  )
}

function ToolRow(props: {
  item: Accessor<ToolItem>
  labels: ViewLabels
  iconRenderer?: Component<{ name: string }>
}) {
  const pending = () => props.item().status === "running" || props.item().status === "streaming"
  const failed = () => props.item().status === "error"
  return (
    <div
      class={`osg-tool osg-tool-${props.item().status}`}
      data-component="tool-part-wrapper"
      data-timeline-part-id={props.item().id}
    >
      <div data-component="collapsible" data-variant="normal" class="tool-collapsible" data-compact="true">
        <div data-slot="collapsible-trigger">
          <div data-component="tool-trigger">
            <div data-slot="basic-tool-tool-trigger-content">
              <div data-slot="basic-tool-tool-indicator">
                <Show when={props.iconRenderer} fallback={<ToolIcon name={props.item().name} />}>
                  <Dynamic component={props.iconRenderer!} name={props.item().name} />
                </Show>
              </div>
              <div data-slot="basic-tool-tool-info">
                <div data-slot="basic-tool-tool-info-structured">
                  <div data-slot="basic-tool-tool-info-main">
                    <span data-slot="basic-tool-tool-title" classList={{ "osg-tool-pending": pending() }}>
                      {toolTitle(props.item().name)}
                    </span>
                    <Show when={props.item().detail}>
                      <span data-slot="basic-tool-tool-subtitle" title={props.item().detail}>
                        {props.item().detail}
                      </span>
                    </Show>
                    <Show when={pending() || failed()}>
                      <span class="osg-tool-state" classList={{ "osg-tool-state-error": failed() }}>
                        <Show when={pending()}>
                          <span class="osg-tool-spinner" aria-hidden="true" />
                        </Show>
                        {failed() ? props.labels.toolError : toolLabel(props.item().status, props.labels)}
                      </span>
                    </Show>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <Show when={props.item().input || props.item().output || props.item().error}>
        <div class="osg-tool-details">
          <Show when={props.item().input}>
            <div class="osg-tool-block">
              <div class="osg-tool-block-label">{props.labels.toolInput}</div>
              <pre class="osg-tool-pre" tabIndex={0}>
                {props.item().input}
              </pre>
            </div>
          </Show>
          <Show when={props.item().output}>
            <div class="osg-tool-block">
              <div class="osg-tool-block-label">{props.labels.toolOutput}</div>
              <pre class="osg-tool-pre" tabIndex={0}>
                {props.item().output}
              </pre>
            </div>
          </Show>
          <Show when={props.item().error}>
            <div class="osg-tool-block osg-tool-block-error">
              <div class="osg-tool-block-label">{props.labels.toolErrorLabel}</div>
              <pre class="osg-tool-pre" tabIndex={0}>
                {props.item().error}
              </pre>
            </div>
          </Show>
        </div>
      </Show>
    </div>
  )
}

export function Pane(props: {
  pane: Accessor<PaneModel>
  labels: ViewLabels
  renderText?: Component<{ text: string }>
  renderIcon?: Component<{ name: string }>
}) {
  let body: HTMLDivElement | undefined
  const [stick, setStick] = createSignal(true)
  const items = createMemo(() => props.pane().items)
  const status = createMemo(() => props.pane().status)
  const title = createMemo(() => props.pane().title)
  const model = createMemo(() => props.pane().model)
  const agent = createMemo(() => props.pane().agent)
  const isMain = createMemo(() => props.pane().isMain)
  const olderHidden = createMemo(() => props.pane().olderContentHidden)
  const truncated = createMemo(() => props.pane().truncated)
  const statusText = () => statusLabel(status(), props.labels)

  const onScroll = () => {
    const el = body
    if (!el) return
    setStick(el.scrollHeight - el.scrollTop - el.clientHeight < 24)
  }

  const jumpToBottom = () => {
    setStick(true)
    if (body) body.scrollTop = body.scrollHeight
  }

  createEffect(() => {
    items()
    status()
    olderHidden()
    truncated()
    if (!stick()) return
    queueMicrotask(() => {
      if (body && stick()) body.scrollTop = body.scrollHeight
    })
  })

  return (
    <section
      class={`osg-pane${isMain() ? " osg-pane-main" : ""}`}
      data-status={status()}
      aria-label={`${title()} — ${statusText()}`}
      aria-busy={status() === "running"}
    >
      <header class="osg-pane-header">
        <span class={`osg-dot osg-dot-${status()}`} aria-hidden="true" title={statusText()} />
        <span class="osg-visually-hidden">{statusText()}</span>
        <div class="osg-pane-heading">
          <div class="osg-pane-heading-top">
            <h2 class="osg-title" title={title()}>
              {title()}
            </h2>
          </div>
          <Show when={model()}>
            <div class="osg-model" title={model()}>
              {model()}
            </div>
          </Show>
        </div>
        <div class="osg-pane-aside">
          <span class="osg-badge">{isMain() ? props.labels.main : props.labels.sub}</span>
          <span class="osg-agent" title={agent()}>
            {agent()}
          </span>
        </div>
      </header>
      <div
        class="osg-body"
        ref={body}
        onScroll={onScroll}
        tabIndex={0}
        role="region"
        aria-label={title()}
      >
        <div class="osg-content" data-timeline-row="AssistantPart" data-timeline-spacing="content">
          <Show when={olderHidden()}>
            <div class="osg-marker">{props.labels.olderHidden}</div>
          </Show>
          <Index each={items()}>
            {(item) => (
              <Switch
                fallback={
                  <ToolRow item={item as Accessor<ToolItem>} labels={props.labels} iconRenderer={props.renderIcon} />
                }
              >
                <Match when={item().kind === "text"}>
                  <TextBlock item={item as Accessor<TextItem>} render={props.renderText} />
                </Match>
                <Match when={item().kind === "reasoning"}>
                  <ReasoningBlock
                    item={item as Accessor<ReasoningItem>}
                    labels={props.labels}
                    render={props.renderText}
                  />
                </Match>
              </Switch>
            )}
          </Index>
          <Show when={status() === "running" && items().length === 0}>
            <div class="osg-hint">{props.labels.runningHint}</div>
          </Show>
          <Show when={truncated()}>
            <div class="osg-marker">{props.labels.truncated}</div>
          </Show>
        </div>
      </div>
      <Show when={!stick()}>
        <button
          type="button"
          class="osg-jump"
          aria-label={props.labels.jumpBottom}
          title={props.labels.jumpBottom}
          onClick={jumpToBottom}
        >
          ↓
        </button>
      </Show>
    </section>
  )
}
