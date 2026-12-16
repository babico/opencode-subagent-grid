import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"
import { GridSettingsSchema } from "./shared/settings-schema"

export const GridSettingsInput = GridSettingsSchema

export const GridWindow = Ipc.define({
  // Bumped whenever the input schema changes: the host caches Ipc clients by id across plugin
  // reloads, so an old cached client would keep encoding with the previous schema and drop new fields.
  id: "@babico/opencode-subagent-grid.window.v5",
  methods: {
    open: {
      input: Schema.Struct({
        serverId: Schema.String,
        sessionId: Schema.String,
        theme: Schema.String,
        themeId: Schema.String,
        themeCss: Schema.String,
        locale: Schema.String,
        settings: GridSettingsInput,
      }),
    },
    preferences: {
      input: Schema.Struct({
        theme: Schema.String,
        themeId: Schema.String,
        themeCss: Schema.String,
        locale: Schema.String,
        settings: GridSettingsInput,
      }),
    },
  },
})
