export type PaneStatus = "running" | "idle" | "error"

export type ToolStatus = "streaming" | "running" | "completed" | "error"

export type OutputItem =
  | { readonly kind: "text"; readonly id: string; readonly text: string }
  | { readonly kind: "reasoning"; readonly id: string; readonly text: string }
  | {
      readonly kind: "tool"
      readonly id: string
      readonly name: string
      readonly status: ToolStatus
      readonly detail?: string
      readonly input?: string
      readonly output?: string
      readonly error?: string
    }

export type PaneModel = {
  readonly sessionID: string
  readonly isMain: boolean
  readonly agent: string
  readonly model?: string
  readonly title: string
  readonly status: PaneStatus
  readonly items: readonly OutputItem[]
  readonly truncated: boolean
  readonly olderContentHidden: boolean
}

export type ConnectionState = "connected" | "waiting" | "unavailable"

export type GridSettings = {
  readonly showIdleSubagents: boolean
  readonly maxColumns: number
  readonly minPaneWidth: number
  readonly verbose: boolean
}

export type SessionModel = {
  readonly id: string
  readonly providerID: string
  readonly variant?: string
}

export type FamilySession = {
  readonly id: string
  readonly parentID?: string
  readonly agent?: string
  readonly model?: SessionModel
  readonly location?: { readonly directory: string }
  readonly title?: string
  readonly outcome?: "succeeded" | "failed" | "interrupted"
  readonly time: { readonly created: number; readonly archived?: number }
}
