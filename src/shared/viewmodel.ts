import type { SessionMessageInfo } from "@opencode/client/promise"
import type { FamilySession, OutputItem, PaneModel, PaneStatus, ToolStatus } from "./types"

const DEFAULT_MAX_ITEMS = 200
const DEFAULT_MAX_TEXT_CHARS = 16000
const MAX_TOOL_TEXT_CHARS = 8000

function capText(value: string, limit: number): { text: string; cut: boolean } {
  if (value.length <= limit) return { text: value, cut: false }
  return { text: `${value.slice(0, limit - 1)}…`, cut: true }
}

function stringifyValue(value: unknown): string {
  if (typeof value === "string") return value
  if (value === undefined || value === null) return ""
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function toolInputText(input: unknown): string | undefined {
  const text = stringifyValue(input).trim()
  if (!text || text === "{}") return undefined
  return text
}

function toolOutputText(content: unknown, metadata?: unknown): string | undefined {
  if (Array.isArray(content)) {
    const text = content
      .map((part) => {
        if (!part || typeof part !== "object") return ""
        const record = part as { type?: string; text?: unknown; name?: unknown }
        if (record.type === "text" && typeof record.text === "string") return record.text
        if (record.type === "file") {
          const name = typeof record.name === "string" && record.name.trim() ? `: ${record.name.trim()}` : ""
          return `[file${name}]`
        }
        if (record.type === "image") return "[image]"
        return ""
      })
      .filter(Boolean)
      .join("\n")
      .trim()
    if (text) return text
  }
  if (metadata && typeof metadata === "object") {
    const output = (metadata as { output?: unknown }).output
    if (typeof output === "string" && output.trim()) return output.trim()
  }
  return undefined
}

function toolErrorText(error: unknown): string | undefined {
  if (!error) return undefined
  if (typeof error === "string") return error.trim() || undefined
  if (typeof error === "object" && typeof (error as { message?: unknown }).message === "string") {
    return (error as { message: string }).message.trim() || undefined
  }
  return stringifyValue(error).trim() || undefined
}

export type BuildPaneInput = {
  readonly session: FamilySession
  readonly isMain: boolean
  readonly running: boolean
  readonly messages: readonly SessionMessageInfo[]
  readonly modelName?: string
  readonly agentName?: string
  readonly verbose?: boolean
  readonly olderContentHidden?: boolean
  readonly maxItems?: number
  readonly maxTextChars?: number
}

export type ModelLike = {
  readonly id?: string
  readonly modelID?: string
  readonly providerID?: string
  readonly name?: string
}

export type AgentLike = {
  readonly id?: string
  readonly name?: string
}

export function agentDisplayName(agent: string | undefined, agents: readonly AgentLike[] | undefined): string | undefined {
  const cleaned = typeof agent === "string" ? agent.trim() : ""
  if (!cleaned) return undefined
  const found = (agents ?? []).find((entry) => entry.id === cleaned)
  const name = typeof found?.name === "string" ? found.name.trim() : ""
  if (name) return name
  return `${cleaned[0]!.toUpperCase()}${cleaned.slice(1)}`
}

export function hasTurnBoundary(messages: readonly SessionMessageInfo[]): boolean {
  return messages.some((message) => message.type === "user")
}

export function latestTurn(messages: readonly SessionMessageInfo[]): SessionMessageInfo[] {
  let index = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.type === "user") {
      index = i
      break
    }
  }
  return index === -1 ? messages.slice() : messages.slice(index + 1)
}

export function deriveStatus(session: { outcome?: FamilySession["outcome"] }, running: boolean): PaneStatus {
  if (running) return "running"
  return session.outcome === "failed" ? "error" : "idle"
}

export function modelLabel(model: FamilySession["model"] | undefined): string | undefined {
  if (!model) return undefined
  const provider = typeof model.providerID === "string" ? model.providerID.trim() : ""
  const id = typeof model.id === "string" ? model.id.trim() : ""
  const base = provider && id ? `${provider}/${id}` : id || provider
  if (!base) return undefined
  const variant = typeof model.variant === "string" ? model.variant.trim() : ""
  return variant ? `${base} · ${variant}` : base
}

export function modelDisplayName(
  model: FamilySession["model"] | undefined,
  models: readonly ModelLike[] | undefined,
): string | undefined {
  if (!model) return undefined
  const providerID = typeof model.providerID === "string" ? model.providerID.trim().toLowerCase() : ""
  const modelID = typeof model.id === "string" ? model.id.trim() : ""
  const found = (models ?? []).find((entry) => {
    const entryProvider = typeof entry.providerID === "string" ? entry.providerID.trim().toLowerCase() : ""
    if (entryProvider !== providerID) return false
    const entryModelID = typeof entry.modelID === "string" ? entry.modelID.trim() : ""
    const entryID = typeof entry.id === "string" ? entry.id.trim() : ""
    return entryModelID === modelID || entryID === modelID
  })
  const name = typeof found?.name === "string" ? found.name.trim() : ""
  return name || modelLabel(model)
}

function mapToolStatus(status: unknown): ToolStatus {
  if (status === "streaming" || status === "running" || status === "completed" || status === "error") {
    return status
  }
  return "completed"
}

const DETAIL_FIELDS = ["command", "filePath", "path", "pattern", "url", "description", "query", "prompt", "title"]

export function toolDetail(input: unknown): string | undefined {
  let value: string | undefined
  if (typeof input === "string") {
    value = input
  } else if (input && typeof input === "object") {
    const record = input as Record<string, unknown>
    for (const field of DETAIL_FIELDS) {
      const candidate = record[field]
      if (typeof candidate === "string" && candidate.trim()) {
        value = candidate
        break
      }
    }
  }
  if (!value) return undefined
  const cleaned = value.replace(/\s+/g, " ").trim()
  if (!cleaned) return undefined
  return cleaned.length > 80 ? `${cleaned.slice(0, 79)}…` : cleaned
}

export function buildPaneModel(input: BuildPaneInput): PaneModel {
  const maxItems = Math.max(1, Math.floor(input.maxItems ?? DEFAULT_MAX_ITEMS))
  const maxTextChars = Math.max(1, Math.floor(input.maxTextChars ?? DEFAULT_MAX_TEXT_CHARS))
  let truncated = false
  const items: OutputItem[] = []

  for (const message of latestTurn(input.messages)) {
    if (message.type !== "assistant") continue
    const content = (message as { content?: readonly any[] }).content ?? []
    content.forEach((part, index) => {
      if (!part) return
      if (part.type === "text") {
        const text = typeof part.text === "string" ? part.text : ""
        if (!text) return
        const capped = capText(text, maxTextChars)
        if (capped.cut) truncated = true
        items.push({ kind: "text", id: `${message.id}:${index}`, text: capped.text })
      } else if (part.type === "reasoning") {
        if (!input.verbose) return
        const text = typeof part.text === "string" ? part.text : ""
        if (!text.trim()) return
        const capped = capText(text, maxTextChars)
        if (capped.cut) truncated = true
        items.push({ kind: "reasoning", id: `${message.id}:${index}`, text: capped.text })
      } else if (part.type === "tool") {
        const detail = toolDetail(part.state?.input)
        const item: OutputItem = {
          kind: "tool",
          id: `${message.id}:${index}`,
          name: String(part.name ?? "tool"),
          status: mapToolStatus(part.state?.status),
          ...(detail ? { detail } : {}),
        }
        if (input.verbose) {
          const rawInput = toolInputText(part.state?.input)
          const rawOutput = toolOutputText(part.state?.content, part.state?.metadata)
          const rawError = toolErrorText(part.state?.error)
          if (rawInput) {
            const capped = capText(rawInput, MAX_TOOL_TEXT_CHARS)
            if (capped.cut) truncated = true
            ;(item as { input?: string }).input = capped.text
          }
          if (rawOutput) {
            const capped = capText(rawOutput, MAX_TOOL_TEXT_CHARS)
            if (capped.cut) truncated = true
            ;(item as { output?: string }).output = capped.text
          }
          if (rawError) {
            const capped = capText(rawError, MAX_TOOL_TEXT_CHARS)
            if (capped.cut) truncated = true
            ;(item as { error?: string }).error = capped.text
          }
        }
        items.push(item)
      }
    })
  }

  const limited = items.length > maxItems
  const finalItems = limited ? items.slice(-maxItems) : items

  const model = input.modelName?.trim() || modelLabel(input.session.model)
  const agent = input.agentName?.trim() || agentDisplayName(input.session.agent, undefined) || "Agent"
  const title = typeof input.session.title === "string" ? input.session.title.trim() : ""
  return {
    sessionID: input.session.id,
    isMain: input.isMain,
    agent,
    ...(model ? { model } : {}),
    title: title || input.session.id,
    status: deriveStatus(input.session, input.running),
    items: finalItems,
    truncated: truncated || limited,
    olderContentHidden: input.olderContentHidden ?? false,
  }
}
