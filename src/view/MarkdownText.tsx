import { createMemo, For, Index, Match, Switch } from "solid-js"
import type { Accessor } from "solid-js"
import { Dynamic } from "solid-js/web"
import { parseInline, parseMarkdownBlocks, type InlineToken, type MdBlock } from "./richText"

function safeHref(url: string): string | undefined {
  try {
    const parsed = new URL(url)
    if (parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:") {
      return parsed.toString()
    }
  } catch {
    // Relative or malformed URLs are shown as text only.
  }
  return undefined
}

function InlineTokenView(props: { token: Accessor<InlineToken> }) {
  const token = () => props.token()
  const link = () => (token().kind === "link" ? (token() as Extract<InlineToken, { kind: "link" }>) : undefined)
  const href = () => {
    const current = link()
    return current ? safeHref(current.url) : undefined
  }
  return (
    <Switch fallback={<>{token().text}</>}>
      <Match when={token().kind === "code"}>
        <code>{token().text}</code>
      </Match>
      <Match when={token().kind === "bold"}>
        <strong>{token().text}</strong>
      </Match>
      <Match when={token().kind === "italic"}>
        <em>{token().text}</em>
      </Match>
      <Match when={token().kind === "link"}>
        {href() ? (
          <a href={href()} title={link()?.url} rel="noopener noreferrer">
            {token().text}
          </a>
        ) : (
          <span title={link()?.url}>{token().text}</span>
        )}
      </Match>
    </Switch>
  )
}

function Inline(props: { text: string }) {
  const tokens = createMemo(() => parseInline(props.text))
  return (
    <Index each={tokens()}>
      {(token) => <InlineTokenView token={token} />}
    </Index>
  )
}

function ListItem(props: { item: string }) {
  const task = () => /^\[([ xX])\]\s+(.*)$/.exec(props.item)
  return (
    <li>
      {task() ? (
        <>
          <input type="checkbox" disabled checked={task()![1]!.toLowerCase() === "x"} aria-label={task()![2]!} />{" "}
          <Inline text={task()![2]!} />
        </>
      ) : (
        <Inline text={props.item} />
      )}
    </li>
  )
}

function BlockView(props: { block: Accessor<MdBlock> }) {
  const block = () => props.block()
  return (
    <Switch fallback={<p><Inline text={(block() as { text: string }).text} /></p>}>
      <Match when={block().kind === "code"}>
        <pre>
          <code class={(block() as { lang?: string }).lang ? `language-${(block() as { lang?: string }).lang}` : undefined}>
            {(block() as { text: string }).text}
          </code>
        </pre>
      </Match>
      <Match when={block().kind === "heading"}>
        <Dynamic component={`h${(block() as { level: number }).level}`}>
          <Inline text={(block() as { text: string }).text} />
        </Dynamic>
      </Match>
      <Match when={block().kind === "list"}>
        <Dynamic component={(block() as { ordered: boolean }).ordered ? "ol" : "ul"}>
          <For each={(block() as { items: readonly string[] }).items}>{(item) => <ListItem item={item} />}</For>
        </Dynamic>
      </Match>
      <Match when={block().kind === "quote"}>
        <blockquote>
          <Inline text={(block() as { text: string }).text} />
        </blockquote>
      </Match>
      <Match when={block().kind === "divider"}>
        <hr />
      </Match>
    </Switch>
  )
}

export function MarkdownText(props: { text: string }) {
  const blocks = createMemo(() => parseMarkdownBlocks(props.text))
  return (
    <div data-component="markdown" dir="auto">
      <Index each={blocks()}>{(block) => <BlockView block={block} />}</Index>
    </div>
  )
}
