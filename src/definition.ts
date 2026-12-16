import { Plugin, Store } from "@opencode/plugin/gui"
import { messages } from "./i18n"
import grid from "./icons/grid.svg?raw"
import { DEFAULT_GRID_SETTINGS } from "./shared/settings"
import { GridSettingsSchema } from "./shared/settings-schema"

export { GridSettingsSchema }

export const definition = Plugin.define({
  i18n: messages,
  icons: { grid },
  stores: {
    settings: Store.global(GridSettingsSchema, DEFAULT_GRID_SETTINGS),
  },
})
