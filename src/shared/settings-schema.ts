import { Schema } from "effect"

export const GridSettingsSchema = Schema.Struct({
  showIdleSubagents: Schema.Boolean,
  maxColumns: Schema.Number,
  minPaneWidth: Schema.Number,
  verbose: Schema.Boolean,
})
