import { expect, test } from "bun:test"
import { parseInline, parseMarkdownBlocks } from "../src/view/richText"

test("parseMarkdownBlocks handles headings, lists, quotes, dividers and code fences", () => {
  const blocks = parseMarkdownBlocks("## Title\n\n- one\n- two\n\n1. first\n2. second\n\n> quote\n\n---\n\n```ts\nconst x = 1\n```\n\npara **bold**")
  expect(blocks).toEqual([
    { kind: "heading", level: 2, text: "Title" },
    { kind: "list", ordered: false, items: ["one", "two"] },
    { kind: "list", ordered: true, items: ["first", "second"] },
    { kind: "quote", text: "quote" },
    { kind: "divider" },
    { kind: "code", text: "const x = 1", lang: "ts" },
    { kind: "paragraph", text: "para **bold**" },
  ])
})

test("parseMarkdownBlocks handles empty/whitespace input without producing an empty paragraph", () => {
  expect(parseMarkdownBlocks("")).toEqual([])
  expect(parseMarkdownBlocks("  \n\n ")).toEqual([])
})

test("parseMarkdownBlocks supports tilde fences and unclosed fences to the end", () => {
  expect(parseMarkdownBlocks("~~~json\n{\"a\":1}\n~~~")).toEqual([{ kind: "code", text: '{"a":1}', lang: "json" }])
  expect(parseMarkdownBlocks("before\n```\ncode")).toEqual([
    { kind: "paragraph", text: "before" },
    { kind: "code", text: "code" },
  ])
})

test("parseInline handles code, bold, italic and links with URLs preserved", () => {
  expect(parseInline("a `b` **c** *d* [e](http://x)")).toEqual([
    { kind: "text", text: "a " },
    { kind: "code", text: "b" },
    { kind: "text", text: " " },
    { kind: "bold", text: "c" },
    { kind: "text", text: " " },
    { kind: "italic", text: "d" },
    { kind: "text", text: " " },
    { kind: "link", text: "e", url: "http://x" },
  ])
})

test("parseInline keeps balanced parentheses in link URLs", () => {
  expect(parseInline("[wiki](https://en.wikipedia.org/wiki/Foo_(bar))")).toEqual([
    { kind: "link", text: "wiki", url: "https://en.wikipedia.org/wiki/Foo_(bar)" },
  ])
})

test("parseInline does not italicize underscores inside words and keeps escapes literal", () => {
  expect(parseInline("snake_case_value")).toEqual([{ kind: "text", text: "snake_case_value" }])
  expect(parseInline("\\*not bold\\*")).toEqual([{ kind: "text", text: "*not bold*" }])
  expect(parseInline("_italic_")).toEqual([{ kind: "italic", text: "italic" }])
})
