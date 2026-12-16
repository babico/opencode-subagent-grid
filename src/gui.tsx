import { Plugin } from "@opencode/plugin/gui"
import { definition } from "./definition"
import { main } from "./main/index"
import { setup } from "./window/setup"

export default Plugin.define({ ...definition, setup, main })
