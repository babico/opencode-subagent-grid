import { Plugin } from "@opencode/plugin/gui"
import { GridWindow } from "../contract"
import { createWindowManager } from "./window-manager"

export const main: Plugin.MainSetup = (ctx) => {
  const manager = createWindowManager(ctx)
  ctx.provide(GridWindow, {
    open: async (input, caller) => {
      try {
        await manager.open(input, caller.window)
      } catch (error) {
        ctx.log.write("error", "subagent grid open failed", { error: String(error) })
        throw error
      }
    },
    preferences: (input, caller) => manager.preferences(caller.window, input),
  })
  ctx.onCleanup(() => manager.dispose())
}
