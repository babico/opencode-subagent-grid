export type MdBlock =
  | { readonly kind: "code"; readonly text: string; readonly lang?: string }
  | { readonly kind: "heading"; readonly level: number; readonly text: string }
  | { readonly kind: "list"; readonly ordered: boolean; readonly items: readonly string[] }
  | { readonly kind: "quote"; readonly text: string }
  | { readonly kind: "divider" }
  | { readonly kind: "paragraph"; readonly text: string }

export type InlineToken =
  | { readonly kind: "text" | "code" | "bold" | "italic"; readonly text: string }
  | { readonly kind: "link"; readonly text: string; readonly url: string }

function fenceMarker(line: string): { marker: string; lang?: string } | undefined {
  const match = /^\s*(`{3,}|~{3,})\s*(\S*)\s*$/.exec(line)
  if (!match) return undefined
  const marker = match[1]!
  const lang = match[2]?.trim()
  return lang ? { marker, lang } : { marker }
}

function closesFence(line: string, marker: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.startsWith(marker[0]!)) return false
  return new RegExp(`^${marker[0]}{${marker.length},}\\s*$`).test(trimmed)
}

export function parseMarkdownBlocks(source: string): MdBlock[] {
  const normalized = source.replace(/\r\n/g, "\n")
  if (!normalized.trim()) return []
  const lines = normalized.split("\n")
  const blocks: MdBlock[] = []
  let paragraph: string[] = []
  const flushParagraph = () => {
    if (paragraph.length === 0) return
    const text = paragraph.join("\n").trim()
    if (text) blocks.push({ kind: "paragraph", text })
    paragraph = []
  }

  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    const fence = fenceMarker(line)
    if (fence) {
      flushParagraph()
      const code: string[] = []
      i++
      while (i < lines.length && !closesFence(lines[i]!, fence.marker)) {
        code.push(lines[i]!)
        i++
      }
      if (i < lines.length) i++
      blocks.push({ kind: "code", text: code.join("\n"), ...(fence.lang ? { lang: fence.lang } : {}) })
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      i++
      continue
    }
    const heading = /^\s*(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      flushParagraph()
      blocks.push({ kind: "heading", level: heading[1]!.length, text: heading[2]!.trim() })
      i++
      continue
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushParagraph()
      blocks.push({ kind: "divider" })
      i++
      continue
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      flushParagraph()
      const items: string[] = []
      while (i < lines.length) {
        const item = /^\s*[-*+]\s+(.*)$/.exec(lines[i]!)
        if (!item) break
        items.push(item[1]!)
        i++
      }
      blocks.push({ kind: "list", ordered: false, items })
      continue
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      flushParagraph()
      const items: string[] = []
      while (i < lines.length) {
        const item = /^\s*\d+[.)]\s+(.*)$/.exec(lines[i]!)
        if (!item) break
        items.push(item[1]!)
        i++
      }
      blocks.push({ kind: "list", ordered: true, items })
      continue
    }
    if (/^\s*>\s?/.test(line)) {
      flushParagraph()
      const quote: string[] = []
      while (i < lines.length) {
        const item = /^\s*>\s?(.*)$/.exec(lines[i]!)
        if (!item) break
        quote.push(item[1]!)
        i++
      }
      blocks.push({ kind: "quote", text: quote.join("\n") })
      continue
    }
    paragraph.push(line)
    i++
  }
  flushParagraph()
  return blocks
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[\p{L}\p{N}_]/u.test(ch)
}

function findClosingParen(text: string, openIndex: number): number {
  let depth = 0
  for (let i = openIndex; i < text.length; i++) {
    if (text[i] === "(") depth++
    else if (text[i] === ")") {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

export function parseInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = []
  let buffer = ""
  const flush = () => {
    if (buffer) tokens.push({ kind: "text", text: buffer })
    buffer = ""
  }
  let i = 0
  while (i < text.length) {
    const ch = text[i]!
    if (ch === "\\" && i + 1 < text.length) {
      buffer += text[i + 1]!
      i += 2
      continue
    }
    if (ch === "`") {
      const end = text.indexOf("`", i + 1)
      if (end > i + 1) {
        flush()
        tokens.push({ kind: "code", text: text.slice(i + 1, end) })
        i = end + 1
        continue
      }
    }
    if (text.startsWith("**", i)) {
      const end = text.indexOf("**", i + 2)
      if (end > i + 2) {
        flush()
        tokens.push({ kind: "bold", text: text.slice(i + 2, end) })
        i = end + 2
        continue
      }
    }
    if (ch === "*" || ch === "_") {
      const wordBoundary = ch === "_" && isWordChar(text[i - 1])
      const end = text.indexOf(ch, i + 1)
      if (!wordBoundary && end > i + 1 && !/\s/.test(text[i + 1]!) && (ch !== "_" || !isWordChar(text[end + 1]))) {
        flush()
        tokens.push({ kind: "italic", text: text.slice(i + 1, end) })
        i = end + 1
        continue
      }
    }
    if (ch === "[") {
      const close = text.indexOf("]", i + 1)
      if (close > i + 1 && text[close + 1] === "(") {
        const end = findClosingParen(text, close + 1)
        if (end > close + 1) {
          const label = text.slice(i + 1, close)
          const url = text.slice(close + 2, end).trim()
          if (url) {
            flush()
            tokens.push({ kind: "link", text: label, url })
            i = end + 1
            continue
          }
        }
      }
    }
    buffer += ch
    i++
  }
  flush()
  return tokens.length > 0 ? tokens : [{ kind: "text", text: "" }]
}
