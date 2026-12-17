declare const require: (name: string) => any
declare const module: { exports: any }

import { setupGridPlugin } from "./setup"

const hostPlugin = require("@opencode/plugin")
const ui = require("@opencode/ui")

module.exports = hostPlugin.defineWindow((ctx: any) => setupGridPlugin(ctx, ui))
